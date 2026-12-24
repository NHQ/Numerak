//! Strictly-Separated Threshold FHE, Interactive 1-Round Noise Refresh, Proxy Key-Switch,
//! and IPv6-MTU-Safe Frequency-Band Hex-Lattice Transport Primitives (`#![no_std]` `core::simd`).
//!
//! Strictly additive and isolated from single-party local PBS / TFHE bootstrapping:
//!  - Operates directly on canonical `Q_90` 3-limb RNS-BFV ciphertexts (`N = 4096` / `N = 8192`)
//!    with 100% `0-ULP` wire compatibility across `FheClientCore.js`, `FheHost.js`, WebGPU,
//!    Native Rust SIMD, and WASM `simd128`.
//!  - Designed as a zero-dependency `#![no_std]` primitive library ready to drop directly into
//!    a Rust UDP-over-IPv6 frequency-band hex-lattice network daemon with dynamic ephemeral routers.

use core::simd::cmp::SimdPartialOrd;
use core::simd::{LaneCount, Simd, SupportedLaneCount};

use crate::arx::{compute_golden_lucas_mac_l313, golden_arx512_xor_stream_simd};
use crate::rns_ntt::{
    barrett_mu30, he_ntt_forward_cached_simd, he_ntt_inverse_cached_simd, mul_mod_simd_general,
    mul_mod_u32, pow_mod_u32, shoup_mul_scalar, shoup_mul_simd, shoup_precomp, RNS7_PRIMES_4096,
};
use crate::{cached_phi_mod_l313, DEFAULT_U32_LANES};

// ============================================================================
// 1. Canonical Q_90 Constants & Division-Free Garner CRT Plan
// ============================================================================

pub const Q90_LIMBS: [u32; 3] = [
    RNS7_PRIMES_4096[0].0, // 1073479681
    RNS7_PRIMES_4096[1].0, // 1073643521
    RNS7_PRIMES_4096[2].0, // 1073430529
];

const Q90_MU: [u64; 3] = [
    barrett_mu30(Q90_LIMBS[0]),
    barrett_mu30(Q90_LIMBS[1]),
    barrett_mu30(Q90_LIMBS[2]),
];

pub const Q90_BIG: u128 =
    (Q90_LIMBS[0] as u128) * (Q90_LIMBS[1] as u128) * (Q90_LIMBS[2] as u128);
const Q90_Q0_Q1: u128 = (Q90_LIMBS[0] as u128) * (Q90_LIMBS[1] as u128);
const TWO_Q90: u128 = Q90_BIG << 1;
// Floor(TWO_Q90 / 2^64) + 1 for exact division-free quotient estimation of (2*phase*t + Q90) / (2*Q90).
const TWO_Q90_HI_PLUS_1: u64 = ((TWO_Q90 >> 64) as u64) + 1;

struct Q90Garner3Plan {
    inv01: u32,
    inv01_wp: u32,
    inv02: u32,
    inv02_wp: u32,
    inv12: u32,
    inv12_wp: u32,
}

impl Q90Garner3Plan {
    const fn new() -> Self {
        let q0 = Q90_LIMBS[0];
        let q1 = Q90_LIMBS[1];
        let q2 = Q90_LIMBS[2];
        let inv01 = pow_mod_u32(q0 % q1, q1 - 2, q1);
        let inv02 = pow_mod_u32(q0 % q2, q2 - 2, q2);
        let inv12 = pow_mod_u32(q1 % q2, q2 - 2, q2);
        Self {
            inv01,
            inv01_wp: shoup_precomp(inv01, q1),
            inv02,
            inv02_wp: shoup_precomp(inv02, q2),
            inv12,
            inv12_wp: shoup_precomp(inv12, q2),
        }
    }
}

const GARNER3_Q90: Q90Garner3Plan = Q90Garner3Plan::new();

/// Exact `val / d` and `val % d` using four `u64` steps (zero `__udivti3` on `wasm32` `no_std`).
#[inline(always)]
const fn divmod_u128_by_u32(val: u128, d: u32) -> (u128, u32) {
    let d64 = d as u64;
    let w3 = ((val >> 96) & 0xffff_ffff) as u64;
    let w2 = ((val >> 64) & 0xffff_ffff) as u64;
    let w1 = ((val >> 32) & 0xffff_ffff) as u64;
    let w0 = (val & 0xffff_ffff) as u64;

    let q3 = w3 / d64;
    let r3 = w3 % d64;

    let n2 = (r3 << 32) | w2;
    let q2 = n2 / d64;
    let r2 = n2 % d64;

    let n1 = (r2 << 32) | w1;
    let q1 = n1 / d64;
    let r1 = n1 % d64;

    let n0 = (r1 << 32) | w0;
    let q0 = n0 / d64;
    let r0 = n0 % d64;

    let q = ((q3 as u128) << 96) | ((q2 as u128) << 64) | ((q1 as u128) << 32) | (q0 as u128);
    (q, r0 as u32)
}

/// Computes `round(Q_90 / t_mod) mod q_l` for `l in 0..3` without `u128` division.
#[inline(always)]
pub const fn delta90_limbs_for_t(t_mod: u32) -> [u32; 3] {
    let num = Q90_BIG + ((t_mod as u128) >> 1);
    let (delta, _) = divmod_u128_by_u32(num, t_mod);
    let (_, d0) = divmod_u128_by_u32(delta, Q90_LIMBS[0]);
    let (_, d1) = divmod_u128_by_u32(delta, Q90_LIMBS[1]);
    let (_, d2) = divmod_u128_by_u32(delta, Q90_LIMBS[2]);
    [d0, d1, d2]
}

// ============================================================================
// 2. IPv6-MTU-Safe Frequency-Band Hex-Lattice UDP Frame & Onion Relay Primitives
// ============================================================================

/// Maximum IPv6 minimum-MTU (1280 B) UDP payload (1280 - 40 IPv6 - 8 UDP = 1232 B).
pub const NUMERAK_IPV6_UDP_SAFE_PAYLOAD: usize = 1232;

/// Uniform fixed datagram size (safely beneath IPv6 1232 B UDP payload MTU) so ephemeral
/// routers and passive observers cannot distinguish frame types or payload sizes.
pub const NUMERAK_BAND_FRAME_BYTES: usize = 1200;
pub const NUMERAK_BAND_HEADER_BYTES: usize = 48;
pub const NUMERAK_BAND_BODY_BYTES: usize = NUMERAK_BAND_FRAME_BYTES - NUMERAK_BAND_HEADER_BYTES; // 1152

pub const BAND_FRAME_MAGIC: [u8; 4] = *b"NMB1";
pub const RELAY_HOP_MAGIC: [u8; 4] = *b"NRH1";
pub const RELAY_HOP_OVERHEAD_BYTES: usize = 48 + 24; // 48B outer envelope + 24B inner route header

pub const BAND_FLAG_OPAQUE_RELAY: u16 = 1 << 0;
pub const BAND_FLAG_SEALED: u16 = 1 << 1;
pub const BAND_FLAG_COVER_TRAFFIC: u16 = 1 << 2;

pub const NODE_ROLE_COMPUTE: u8 = 1 << 0;
pub const NODE_ROLE_COMMITTEE: u8 = 1 << 1;
pub const NODE_ROLE_EPHEMERAL_ROUTER: u8 = 1 << 2;

pub const BAND_MSG_PK_SHARE: u16 = 1;
pub const BAND_MSG_RLK_R1: u16 = 2;
pub const BAND_MSG_RLK_R2: u16 = 3;
pub const BAND_MSG_GSK_SHARE: u16 = 4;
pub const BAND_MSG_REFRESH_REQ: u16 = 5;
pub const BAND_MSG_REFRESH_SHARE: u16 = 6;
pub const BAND_MSG_KEYSWITCH_SHARE: u16 = 7;
pub const BAND_MSG_BLIND_TAPE: u16 = 8;
pub const BAND_MSG_BLIND_STATE: u16 = 9;
pub const BAND_MSG_RECEIPT: u16 = 10;
pub const BAND_MSG_RELAY_ENVELOPE: u16 = 11;
pub const BAND_MSG_COVER_TRAFFIC: u16 = 12;
pub const BAND_MSG_ZK_LATTICE_PROOF: u16 = 13;
pub const BAND_MSG_ZK_FRI_PROOF: u16 = 14;

pub const ERR_INVALID_MAGIC: u32 = 1;
pub const ERR_INVALID_LEN: u32 = 2;
pub const ERR_AUTH_FAILED: u32 = 3;
pub const ERR_BUFFER_TOO_SMALL: u32 = 4;

/// 48-byte canonical little-endian header for fixed-size 1200-byte IPv6 UDP frequency-band frames.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct BandFrameHeader {
    pub version_flags: u16,
    pub msg_kind: u16,
    pub band_id: u64,
    pub epoch_id: u64,
    pub session_id: u64,
    pub frag_index: u16,
    pub frag_count: u16,
    pub payload_len: u16,
    pub hop_ttl: u8,
    pub role_hint: u8,
    pub lattice_route_tag: [u8; 8],
}

#[inline(always)]
fn put_u16_le(buf: &mut [u8], off: usize, v: u16) {
    let b = v.to_le_bytes();
    buf[off] = b[0];
    buf[off + 1] = b[1];
}

#[inline(always)]
fn put_u32_le(buf: &mut [u8], off: usize, v: u32) {
    let b = v.to_le_bytes();
    buf[off..off + 4].copy_from_slice(&b);
}

#[inline(always)]
fn put_u64_le(buf: &mut [u8], off: usize, v: u64) {
    let b = v.to_le_bytes();
    buf[off..off + 8].copy_from_slice(&b);
}

#[inline(always)]
fn get_u16_le(buf: &[u8], off: usize) -> u16 {
    u16::from_le_bytes([buf[off], buf[off + 1]])
}

#[inline(always)]
fn get_u32_le(buf: &[u8], off: usize) -> u32 {
    u32::from_le_bytes([buf[off], buf[off + 1], buf[off + 2], buf[off + 3]])
}

#[inline(always)]
fn get_u64_le(buf: &[u8], off: usize) -> u64 {
    u64::from_le_bytes([
        buf[off],
        buf[off + 1],
        buf[off + 2],
        buf[off + 3],
        buf[off + 4],
        buf[off + 5],
        buf[off + 6],
        buf[off + 7],
    ])
}

/// Encodes a fixed-size 1200-byte IPv6-MTU-safe frequency-band UDP frame (`#![no_std]`, zero alloc).
///
/// Any unused tail bytes in the 1152-byte body are filled with Golden-ARX-512 deterministic
/// padding derived from `pad_seed32` (when non-zero) so frames stay uniform length and opaque.
pub fn encode_band_frame(
    header: &BandFrameHeader,
    payload: &[u8],
    pad_seed32: &[u8; 32],
    out_frame: &mut [u8; NUMERAK_BAND_FRAME_BYTES],
) -> Result<(), u32> {
    if payload.len() > NUMERAK_BAND_BODY_BYTES {
        return Err(ERR_INVALID_LEN);
    }
    let payload_len = payload.len() as u16;
    out_frame[0..4].copy_from_slice(&BAND_FRAME_MAGIC);
    put_u16_le(out_frame, 4, (header.version_flags & 0x0fff) | 0x1000);
    put_u16_le(out_frame, 6, header.msg_kind);
    put_u64_le(out_frame, 8, header.band_id);
    put_u64_le(out_frame, 16, header.epoch_id);
    put_u64_le(out_frame, 24, header.session_id);
    put_u16_le(out_frame, 32, header.frag_index);
    put_u16_le(out_frame, 34, header.frag_count);
    put_u16_le(out_frame, 36, payload_len);
    out_frame[38] = header.hop_ttl;
    out_frame[39] = header.role_hint;
    out_frame[40..48].copy_from_slice(&header.lattice_route_tag);

    let body_start = NUMERAK_BAND_HEADER_BYTES;
    let body_end = body_start + payload.len();
    out_frame[body_start..body_end].copy_from_slice(payload);

    let rem = NUMERAK_BAND_BODY_BYTES - payload.len();
    if rem > 0 {
        let mut any_nz = 0u8;
        for &b in pad_seed32.iter() {
            any_nz |= b;
        }
        let zeros = [0u8; NUMERAK_BAND_BODY_BYTES];
        if any_nz != 0 {
            let mut nonce12 = [0u8; 12];
            nonce12[0..8].copy_from_slice(&header.session_id.to_le_bytes());
            nonce12[8..10].copy_from_slice(&header.frag_index.to_le_bytes());
            nonce12[10..12].copy_from_slice(&header.msg_kind.to_le_bytes());
            golden_arx512_xor_stream_simd::<DEFAULT_U32_LANES>(
                pad_seed32,
                &nonce12,
                1,
                &zeros[..rem],
                &mut out_frame[body_end..NUMERAK_BAND_FRAME_BYTES],
            );
        } else {
            out_frame[body_end..NUMERAK_BAND_FRAME_BYTES].fill(0);
        }
    }
    Ok(())
}

/// Decodes a fixed-size 1200-byte IPv6-MTU-safe frequency-band UDP frame (`#![no_std]`, zero copy).
pub fn decode_band_frame<'a>(frame: &'a [u8]) -> Result<(BandFrameHeader, &'a [u8]), u32> {
    if frame.len() < NUMERAK_BAND_FRAME_BYTES {
        return Err(ERR_INVALID_LEN);
    }
    if frame[0..4] != BAND_FRAME_MAGIC {
        return Err(ERR_INVALID_MAGIC);
    }
    let vf = get_u16_le(frame, 4);
    if (vf >> 12) != 1 {
        return Err(ERR_INVALID_MAGIC);
    }
    let payload_len = get_u16_le(frame, 36) as usize;
    if payload_len > NUMERAK_BAND_BODY_BYTES {
        return Err(ERR_INVALID_LEN);
    }
    let mut route_tag = [0u8; 8];
    route_tag.copy_from_slice(&frame[40..48]);
    let header = BandFrameHeader {
        version_flags: vf & 0x0fff,
        msg_kind: get_u16_le(frame, 6),
        band_id: get_u64_le(frame, 8),
        epoch_id: get_u64_le(frame, 16),
        session_id: get_u64_le(frame, 24),
        frag_index: get_u16_le(frame, 32),
        frag_count: get_u16_le(frame, 34),
        payload_len: payload_len as u16,
        hop_ttl: frame[38],
        role_hint: frame[39],
        lattice_route_tag: route_tag,
    };
    let body_start = NUMERAK_BAND_HEADER_BYTES;
    Ok((header, &frame[body_start..body_start + payload_len]))
}

/// Decoded single-hop routing instructions peeled by an ephemeral router node.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct PeeledRelayHop {
    pub next_band_id: u64,
    pub next_lattice_route_tag: [u8; 8],
    pub inner_flags: u32,
    pub inner_len: usize,
}

#[inline(always)]
fn ct_eq_28(a: &[u8; 28], b: &[u8]) -> bool {
    if b.len() != 28 {
        return false;
    }
    let mut diff = 0u8;
    for i in 0..28 {
        diff |= a[i] ^ b[i];
    }
    diff == 0
}

/// Wraps one ephemeral onion relay hop using `Golden-ARX-512` CTR + `F_{L_313}` Poly-MAC.
///
/// Byte-for-byte identical to `FheThresholdPrimitives.js::wrapEphemeralRelayHop`.
/// Output layout: `[NRH1 (4B) | nonce12 (12B) | tag28 (28B) | ct_len_le (4B) | ciphertext]`.
/// Plaintext inside ciphertext: `[next_band_id (8B) | next_route_tag (8B) | inner_flags (4B) | inner_len (4B) | inner_payload]`.
pub fn wrap_relay_hop_arx512(
    next_band_id: u64,
    next_lattice_route_tag: &[u8; 8],
    inner_flags: u32,
    inner_payload: &[u8],
    hop_key32: &[u8; 32],
    nonce12: &[u8; 12],
    out_envelope: &mut [u8],
) -> Result<usize, u32> {
    let pt_len = 24 + inner_payload.len();
    let total_len = 48 + pt_len;
    if out_envelope.len() < total_len {
        return Err(ERR_BUFFER_TOO_SMALL);
    }

    // Build plaintext temporarily in out_envelope[48..total_len], then encrypt in-place via stream XOR.
    // To stay strictly `#![no_std]` zero-alloc, compute the header into a 24B stack array and stream chunked.
    out_envelope[0..4].copy_from_slice(&RELAY_HOP_MAGIC);
    out_envelope[4..16].copy_from_slice(nonce12);
    put_u32_le(out_envelope, 44, pt_len as u32);

    // Build AAD = magic(4) || nonce12(12) || ct_len_le(4) (20 bytes)
    let mut aad20 = [0u8; 20];
    aad20[0..4].copy_from_slice(&RELAY_HOP_MAGIC);
    aad20[4..16].copy_from_slice(nonce12);
    aad20[16..20].copy_from_slice(&(pt_len as u32).to_le_bytes());

    // Derive OTK64 from ARX-512 counter 0 (exact match with goldenAeadEncrypt)
    let zeros64 = [0u8; 64];
    let mut otk64 = [0u8; 64];
    golden_arx512_xor_stream_simd::<DEFAULT_U32_LANES>(hop_key32, nonce12, 0, &zeros64, &mut otk64);

    // Stage plaintext directly in out_envelope[48..total_len] then XOR with keystream in 256B chunks
    // (avoids aliasing input/output slices).
    let mut hdr24 = [0u8; 24];
    put_u64_le(&mut hdr24, 0, next_band_id);
    hdr24[8..16].copy_from_slice(next_lattice_route_tag);
    put_u32_le(&mut hdr24, 16, inner_flags);
    put_u32_le(&mut hdr24, 20, inner_payload.len() as u32);

    let mut ks_buf = [0u8; 256];
    let zeros256 = [0u8; 256];
    let mut off = 0usize;
    let mut ctr = 1u32;
    while off < pt_len {
        let chunk = (pt_len - off).min(256);
        golden_arx512_xor_stream_simd::<DEFAULT_U32_LANES>(
            hop_key32,
            nonce12,
            ctr,
            &zeros256[..chunk],
            &mut ks_buf[..chunk],
        );
        for i in 0..chunk {
            let p_idx = off + i;
            let p_byte = if p_idx < 24 {
                hdr24[p_idx]
            } else {
                inner_payload[p_idx - 24]
            };
            out_envelope[48 + p_idx] = p_byte ^ ks_buf[i];
        }
        off += chunk;
        ctr = ctr.wrapping_add(((chunk + 63) / 64) as u32);
    }

    let phi = cached_phi_mod_l313();
    let tag = compute_golden_lucas_mac_l313(&otk64, &aad20, &out_envelope[48..total_len], &phi);
    out_envelope[16..44].copy_from_slice(&tag);
    Ok(total_len)
}

/// Peels one ephemeral onion relay hop with strict constant-time `F_{L_313}` MAC verification.
///
/// Byte-for-byte identical to `FheThresholdPrimitives.js::peelEphemeralRelayHop`.
pub fn peel_relay_hop_arx512(
    envelope: &[u8],
    hop_key32: &[u8; 32],
    out_inner_payload: &mut [u8],
) -> Result<PeeledRelayHop, u32> {
    if envelope.len() < 48 + 24 {
        return Err(ERR_INVALID_LEN);
    }
    if envelope[0..4] != RELAY_HOP_MAGIC {
        return Err(ERR_INVALID_MAGIC);
    }
    let mut nonce12 = [0u8; 12];
    nonce12.copy_from_slice(&envelope[4..16]);
    let ct_len = get_u32_le(envelope, 44) as usize;
    if ct_len < 24 || 48 + ct_len > envelope.len() {
        return Err(ERR_INVALID_LEN);
    }
    let inner_cap_needed = ct_len - 24;
    if out_inner_payload.len() < inner_cap_needed {
        return Err(ERR_BUFFER_TOO_SMALL);
    }

    let mut aad20 = [0u8; 20];
    aad20[0..4].copy_from_slice(&RELAY_HOP_MAGIC);
    aad20[4..16].copy_from_slice(&nonce12);
    aad20[16..20].copy_from_slice(&(ct_len as u32).to_le_bytes());

    let zeros64 = [0u8; 64];
    let mut otk64 = [0u8; 64];
    golden_arx512_xor_stream_simd::<DEFAULT_U32_LANES>(hop_key32, &nonce12, 0, &zeros64, &mut otk64);

    let ct = &envelope[48..48 + ct_len];
    let phi = cached_phi_mod_l313();
    let expected_tag = compute_golden_lucas_mac_l313(&otk64, &aad20, ct, &phi);
    if !ct_eq_28(&expected_tag, &envelope[16..44]) {
        return Err(ERR_AUTH_FAILED);
    }

    let mut hdr24 = [0u8; 24];
    let mut ks_buf = [0u8; 256];
    let zeros256 = [0u8; 256];
    let mut off = 0usize;
    let mut ctr = 1u32;
    while off < ct_len {
        let chunk = (ct_len - off).min(256);
        golden_arx512_xor_stream_simd::<DEFAULT_U32_LANES>(
            hop_key32,
            &nonce12,
            ctr,
            &zeros256[..chunk],
            &mut ks_buf[..chunk],
        );
        for i in 0..chunk {
            let p_idx = off + i;
            let b = ct[p_idx] ^ ks_buf[i];
            if p_idx < 24 {
                hdr24[p_idx] = b;
            } else {
                out_inner_payload[p_idx - 24] = b;
            }
        }
        off += chunk;
        ctr = ctr.wrapping_add(((chunk + 63) / 64) as u32);
    }

    let next_band_id = get_u64_le(&hdr24, 0);
    let mut next_lattice_route_tag = [0u8; 8];
    next_lattice_route_tag.copy_from_slice(&hdr24[8..16]);
    let inner_flags = get_u32_le(&hdr24, 16);
    let inner_len = get_u32_le(&hdr24, 20) as usize;
    if inner_len != inner_cap_needed {
        return Err(ERR_INVALID_LEN);
    }

    Ok(PeeledRelayHop {
        next_band_id,
        next_lattice_route_tag,
        inner_flags,
        inner_len,
    })
}

// ============================================================================
// 3. Pure `core::simd` RNS-3 Threshold BFV Primitives (`0-ULP` Parity with JS)
// ============================================================================

/// Computes exact 3-limb Lagrange interpolation coefficient `lambda_j mod q_l` (`l = 0..3`)
/// for `target_peer_id` inside active Shamir subset `peer_ids` (all IDs must be distinct and > 0).
pub fn rns3_lagrange_coeffs(peer_ids: &[u32], target_peer_id: u32) -> [u32; 3] {
    let mut out = [1u32; 3];
    for l in 0..3 {
        let q = Q90_LIMBS[l];
        let mut num = 1u32;
        let mut den = 1u32;
        let xj = target_peer_id % q;
        for &pid in peer_ids.iter() {
            if pid == target_peer_id {
                continue;
            }
            let xm = pid % q;
            // numerator *= (0 - xm) mod q = (q - xm) mod q
            let neg_xm = if xm == 0 { 0 } else { q - xm };
            num = mul_mod_u32(num, neg_xm, q);
            // denominator *= (xj - xm) mod q
            let diff = if xj >= xm { xj - xm } else { xj + q - xm };
            den = mul_mod_u32(den, diff, q);
        }
        let inv_den = pow_mod_u32(den, q - 2, q);
        out[l] = mul_mod_u32(num, inv_den, q);
    }
    out
}

/// Scales a peer's 3-limb Shamir share polynomial by `(lambda[0], lambda[1], lambda[2])` in `core::simd`.
pub fn he_rns3_lagrange_scale_share_simd(
    share_limbs: &[u32],
    lambda: [u32; 3],
    out_limbs: &mut [u32],
    n: usize,
) {
    debug_assert!(share_limbs.len() >= 3 * n && out_limbs.len() >= 3 * n);
    he_rns3_lagrange_scale_impl::<DEFAULT_U32_LANES>(share_limbs, lambda, out_limbs, n);
}

fn he_rns3_lagrange_scale_impl<const LANES: usize>(
    share_limbs: &[u32],
    lambda: [u32; 3],
    out_limbs: &mut [u32],
    n: usize,
) where
    LaneCount<LANES>: SupportedLaneCount,
{
    for l in 0..3 {
        let q = Q90_LIMBS[l];
        let lam = lambda[l] % q;
        let lam_wp = shoup_precomp(lam, q);
        let v_lam = Simd::<u32, LANES>::splat(lam);
        let v_wp = Simd::<u32, LANES>::splat(lam_wp);
        let v_q = Simd::<u32, LANES>::splat(q);
        let src = &share_limbs[l * n..(l + 1) * n];
        let dst = &mut out_limbs[l * n..(l + 1) * n];
        let mut i = 0usize;
        while i + LANES <= n {
            let a = Simd::<u32, LANES>::from_slice(&src[i..i + LANES]);
            shoup_mul_simd(a, v_lam, v_wp, v_q).copy_to_slice(&mut dst[i..i + LANES]);
            i += LANES;
        }
        while i < n {
            dst[i] = shoup_mul_scalar(src[i], lam, lam_wp, q);
            i += 1;
        }
    }
}

/// Evaluates one limb of `out = (add_opt +/- NTT^-1(NTT(a) * b_hat)) mod q_l` in `core::simd`.
fn rns_limb_mul_acc_core<const LANES: usize>(
    a_limb: &[u32],
    b_hat_limb: &[u32],
    add_limb: Option<&[u32]>,
    negate_prod: bool,
    out_limb: &mut [u32],
    scratch: &mut [u32],
    n: usize,
    limb_idx: usize,
) where
    LaneCount<LANES>: SupportedLaneCount,
{
    let q = Q90_LIMBS[limb_idx];
    let mu = Q90_MU[limb_idx];
    he_ntt_forward_cached_simd::<LANES>(a_limb, scratch, n, limb_idx);
    let mut i = 0usize;
    while i + LANES <= n {
        let ah = Simd::<u32, LANES>::from_slice(&scratch[i..i + LANES]);
        let bh = Simd::<u32, LANES>::from_slice(&b_hat_limb[i..i + LANES]);
        mul_mod_simd_general(ah, bh, q, mu).copy_to_slice(&mut scratch[i..i + LANES]);
        i += LANES;
    }
    he_ntt_inverse_cached_simd::<LANES>(scratch, out_limb, n, limb_idx);

    let v_q = Simd::<u32, LANES>::splat(q);
    let v_zero = Simd::<u32, LANES>::splat(0);
    if negate_prod {
        let mut j = 0usize;
        while j + LANES <= n {
            let p = Simd::<u32, LANES>::from_slice(&out_limb[j..j + LANES]);
            let is_zero = p.simd_le(v_zero);
            let neg_p = is_zero.select(v_zero, v_q - p);
            if let Some(add_s) = add_limb {
                let a = Simd::<u32, LANES>::from_slice(&add_s[j..j + LANES]);
                let sum = a + neg_p;
                sum.simd_ge(v_q).select(sum - v_q, sum).copy_to_slice(&mut out_limb[j..j + LANES]);
            } else {
                neg_p.copy_to_slice(&mut out_limb[j..j + LANES]);
            }
            j += LANES;
        }
    } else if let Some(add_s) = add_limb {
        let mut j = 0usize;
        while j + LANES <= n {
            let p = Simd::<u32, LANES>::from_slice(&out_limb[j..j + LANES]);
            let a = Simd::<u32, LANES>::from_slice(&add_s[j..j + LANES]);
            let sum = a + p;
            sum.simd_ge(v_q).select(sum - v_q, sum).copy_to_slice(&mut out_limb[j..j + LANES]);
            j += LANES;
        }
    }
}

/// 3-limb RNS negacyclic polynomial multiply-accumulate (`out = add +/- a * b`) in `core::simd`,
/// parallelized across the 3 limbs on `std` P-cores.
pub fn he_rns3_poly_mul_acc_simd(
    a_limbs: &[u32],
    b_hat_limbs: &[u32],
    add_limbs: Option<&[u32]>,
    negate_prod: bool,
    out_limbs: &mut [u32],
    n: usize,
) {
    debug_assert!(a_limbs.len() >= 3 * n && b_hat_limbs.len() >= 3 * n && out_limbs.len() >= 3 * n);
    debug_assert!(n == 4096 || n == 8192);

    #[cfg(feature = "std")]
    {
        let a_ptr = a_limbs.as_ptr() as usize;
        let bh_ptr = b_hat_limbs.as_ptr() as usize;
        let add_ptr = add_limbs.map(|s| s.as_ptr() as usize).unwrap_or(0);
        let out_ptr = out_limbs.as_mut_ptr() as usize;
        crate::pool::global_pool().parallel_for(3, |l| {
            let mut scratch = [0u32; 8192];
            let a_s = unsafe { core::slice::from_raw_parts((a_ptr as *const u32).add(l * n), n) };
            let bh_s = unsafe { core::slice::from_raw_parts((bh_ptr as *const u32).add(l * n), n) };
            let add_opt = if add_ptr != 0 {
                Some(unsafe { core::slice::from_raw_parts((add_ptr as *const u32).add(l * n), n) })
            } else {
                None
            };
            let out_s =
                unsafe { core::slice::from_raw_parts_mut((out_ptr as *mut u32).add(l * n), n) };
            rns_limb_mul_acc_core::<DEFAULT_U32_LANES>(
                a_s,
                bh_s,
                add_opt,
                negate_prod,
                out_s,
                &mut scratch[..n],
                n,
                l,
            );
        });
        return;
    }

    #[cfg(not(feature = "std"))]
    {
        let mut scratch = [0u32; 8192];
        for l in 0..3 {
            let add_opt = add_limbs.map(|s| &s[l * n..(l + 1) * n]);
            rns_limb_mul_acc_core::<DEFAULT_U32_LANES>(
                &a_limbs[l * n..(l + 1) * n],
                &b_hat_limbs[l * n..(l + 1) * n],
                add_opt,
                negate_prod,
                &mut out_limbs[l * n..(l + 1) * n],
                &mut scratch[..n],
                n,
                l,
            );
        }
    }
}

/// Computes one committee peer's 1-round Threshold Refresh / Proxy Key-Switch share:
///
/// `out_h[l][i] = (-ct_a * s_tilde + e_smudge - Delta * r_mask) mod q_l` (`l = 0..3`).
///
/// - `ct_a`: `3 * n` ciphertext `a` limbs
/// - `s_tilde_hat`: `3 * n` NTT-domain Lagrange-weighted secret share `NTT(lambda_j * s_j)`
/// - `smudge_lo` & `smudge_hi_signed`: `n`-element split signed 64-bit smudging noise `e_smudge[i]`
/// - `mask_r_signed`: `n`-element centered random plaintext mask `r_j[i] in [-t/2, t/2]`
/// - `out_h`: `3 * n` output partial share `h_j` limbs
///
/// Exact `0-ULP` parity with `FheThresholdPrimitives.js::thresholdRefreshShare`.
pub fn he_threshold_refresh_share_simd(
    ct_a: &[u32],
    s_tilde_hat: &[u32],
    smudge_lo: &[u32],
    smudge_hi_signed: &[i32],
    mask_r_signed: &[i32],
    out_h: &mut [u32],
    n: usize,
    t_mod: u32,
) {
    debug_assert!(ct_a.len() >= 3 * n && s_tilde_hat.len() >= 3 * n && out_h.len() >= 3 * n);
    debug_assert!(smudge_lo.len() >= n && smudge_hi_signed.len() >= n && mask_r_signed.len() >= n);
    debug_assert!(n == 4096 || n == 8192);

    let delta_limbs = delta90_limbs_for_t(t_mod);

    // Step 1: out_h = -ct_a * s_tilde (mod Q_90) across all 3 limbs via P-core NTT SIMD
    he_rns3_poly_mul_acc_simd(ct_a, s_tilde_hat, None, true, out_h, n);

    // Step 2: out_h[l][i] = (out_h[l][i] + e_smudge[i] - Delta_l * mask_r[i]) mod q_l
    #[cfg(feature = "std")]
    {
        let slo_ptr = smudge_lo.as_ptr() as usize;
        let shi_ptr = smudge_hi_signed.as_ptr() as usize;
        let r_ptr = mask_r_signed.as_ptr() as usize;
        let out_ptr = out_h.as_mut_ptr() as usize;
        crate::pool::global_pool().parallel_for(3, |l| {
            let slo = unsafe { core::slice::from_raw_parts(slo_ptr as *const u32, n) };
            let shi = unsafe { core::slice::from_raw_parts(shi_ptr as *const i32, n) };
            let rm = unsafe { core::slice::from_raw_parts(r_ptr as *const i32, n) };
            let out_s =
                unsafe { core::slice::from_raw_parts_mut((out_ptr as *mut u32).add(l * n), n) };
            add_smudge_sub_delta_mask_limb(out_s, slo, shi, rm, Q90_LIMBS[l], delta_limbs[l]);
        });
        return;
    }

    #[cfg(not(feature = "std"))]
    {
        for l in 0..3 {
            add_smudge_sub_delta_mask_limb(
                &mut out_h[l * n..(l + 1) * n],
                smudge_lo,
                smudge_hi_signed,
                mask_r_signed,
                Q90_LIMBS[l],
                delta_limbs[l],
            );
        }
    }
}

#[inline(always)]
fn add_smudge_sub_delta_mask_limb(
    out_limb: &mut [u32],
    smudge_lo: &[u32],
    smudge_hi_signed: &[i32],
    mask_r_signed: &[i32],
    q: u32,
    delta_l: u32,
) {
    let q64 = q as i64;
    let delta_wp = shoup_precomp(delta_l, q);
    let n = out_limb.len();
    for i in 0..n {
        let e_i64 = ((smudge_hi_signed[i] as i64) << 32) | (smudge_lo[i] as u64 as i64);
        let e_mod = e_i64.rem_euclid(q64) as u32;

        let r_val = mask_r_signed[i];
        let dm_mod = if r_val >= 0 {
            shoup_mul_scalar(r_val as u32, delta_l, delta_wp, q)
        } else {
            let p = shoup_mul_scalar((-r_val) as u32, delta_l, delta_wp, q);
            if p == 0 { 0 } else { q - p }
        };

        let mut v = out_limb[i] + e_mod;
        if v >= q {
            v -= q;
        }
        out_limb[i] = if v >= dm_mod { v - dm_mod } else { v + q - dm_mod };
    }
}

/// Exact division-free BFV rounding `((2 * phase * t_mod + Q_90) / (2 * Q_90)) % t_mod`.
#[inline(always)]
fn bfv_round_q90_phase(phase: u128, t_mod: u32) -> u32 {
    let x = (phase << 1) * (t_mod as u128) + Q90_BIG;
    // q_est <= floor(x / TWO_Q90) with exact error in {0, 1, 2} (zero u128 division)
    let hi = (x >> 64) as u64;
    let mut q_est = hi / TWO_Q90_HI_PLUS_1;
    let mut rem = x - (q_est as u128) * TWO_Q90;
    while rem >= TWO_Q90 {
        rem -= TWO_Q90;
        q_est += 1;
    }
    (q_est % (t_mod as u64)) as u32
}

/// Aggregates `ct_b + sum_j share_h[j] (mod Q_90)` and decodes the blinded plaintext polynomial
/// `m_tilde = round(t * phase / Q_90) mod t` via exact 3-limb Garner CRT (`0-ULP` parity with JS).
///
/// Zero `u128` divisions; safe on untrusted aggregators because every coefficient is blinded by
/// `sum_j r_j mod t`.
pub fn he_threshold_aggregate_blinded_decode(
    ct_b: &[u32],
    share_h_flat: &[u32],
    share_count: usize,
    out_m_tilde: &mut [u32],
    n: usize,
    t_mod: u32,
) {
    debug_assert!(ct_b.len() >= 3 * n && out_m_tilde.len() >= n);
    debug_assert!(share_h_flat.len() >= share_count * 3 * n);

    let q0 = Q90_LIMBS[0];
    let q1 = Q90_LIMBS[1];
    let q2 = Q90_LIMBS[2];
    let q0_u128 = q0 as u128;

    for i in 0..n {
        let mut r0 = ct_b[i] as u64;
        let mut r1 = ct_b[n + i] as u64;
        let mut r2 = ct_b[2 * n + i] as u64;
        for s in 0..share_count {
            let base = s * 3 * n;
            r0 += share_h_flat[base + i] as u64;
            r1 += share_h_flat[base + n + i] as u64;
            r2 += share_h_flat[base + 2 * n + i] as u64;
        }
        let c0 = (r0 % (q0 as u64)) as u32;
        let c1 = (r1 % (q1 as u64)) as u32;
        let c2 = (r2 % (q2 as u64)) as u32;

        // 3-limb exact Garner CRT reconstruction mod Q_90
        let d0 = c0;
        let diff1 = if c1 >= d0 { c1 - d0 } else { c1 + q1 - d0 };
        let d1 = shoup_mul_scalar(diff1, GARNER3_Q90.inv01, GARNER3_Q90.inv01_wp, q1);
        let d0_mod_q2 = if d0 >= q2 { d0 - q2 } else { d0 };
        let diff2 = if c2 >= d0_mod_q2 { c2 - d0_mod_q2 } else { c2 + q2 - d0_mod_q2 };
        let t2 = shoup_mul_scalar(diff2, GARNER3_Q90.inv02, GARNER3_Q90.inv02_wp, q2);
        let d1_mod_q2 = if d1 >= q2 { d1 - q2 } else { d1 };
        let diff3 = if t2 >= d1_mod_q2 { t2 - d1_mod_q2 } else { t2 + q2 - d1_mod_q2 };
        let d2 = shoup_mul_scalar(diff3, GARNER3_Q90.inv12, GARNER3_Q90.inv12_wp, q2);

        let phase = (d0 as u128) + (d1 as u128) * q0_u128 + (d2 as u128) * Q90_Q0_Q1;
        out_m_tilde[i] = bfv_round_q90_phase(phase, t_mod);
    }
}
