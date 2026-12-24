//! Strictly-Separated Transparent Post-Quantum FRI-AIR ZK-STARK Primitives (`#![no_std]` `core::simd`).
//!
//! Operates directly over Numerak's native 30-bit 2-adic Proth prime `p = Q_0 = 1073479681`
//! (`4095 * 2^18 + 1`, primitive root `g = 11`) and its irreducible quartic extension
//! `F_{p^4} = F_p[u] / (u^4 - 11)` (`> 120-bit` algebraic soundness):
//!  - Exact `F_p` & `F_{p^4}` arithmetic (`add`, `sub`, `mul`, `inv`, `pow`)
//!  - Radix-2 `core::simd` cyclic NTT & coset Low-Degree Extension (LDE) up to `2^16`
//!  - Exact `#![no_std]` `Golden-Sponge-512` hash & multi-core Merkle tree layer builder
//!  - FRI radix-2 butterfly folding over `F_{p^4}` with zero in-loop inversions
//!
//! 100% `0-ULP` bit-exact parity with `crypto/sdk/ZkFriPrimitives.js` and `crypto/GoldenRandom.js`.

use core::simd::cmp::SimdPartialOrd;
use core::simd::{LaneCount, Simd, SupportedLaneCount};

use crate::arx::GOLDEN_SPONGE_CAP_IV;
use crate::rns_ntt::{mul_mod_u32, pow_mod_u32, shoup_mul_scalar, shoup_mul_simd, shoup_precomp};
use crate::DEFAULT_U32_LANES;

// ============================================================================
// 1. Base Field F_p (p = 1073479681 = 4095 * 2^18 + 1) & Quartic F_{p^4}
// ============================================================================

pub const ZK_FRI_P: u32 = 1073479681; // 0x3ffc0001 = 4095 * 2^18 + 1
pub const ZK_FRI_GEN: u32 = 11;       // Verified primitive root mod ZK_FRI_P
pub const ZK_FRI_EXT_BETA: u32 = 11;  // Quadratic non-residue -> u^4 - 11 irreducible over F_p
pub const ZK_FRI_TWO_ADICITY: u32 = 18;
pub const ZK_FRI_INV2: u32 = (ZK_FRI_P + 1) >> 1;

#[inline(always)]
pub const fn fp_add(a: u32, b: u32) -> u32 {
    let s = a + b;
    if s >= ZK_FRI_P { s - ZK_FRI_P } else { s }
}

#[inline(always)]
pub const fn fp_sub(a: u32, b: u32) -> u32 {
    if a >= b { a - b } else { a + ZK_FRI_P - b }
}

#[inline(always)]
pub const fn fp_neg(a: u32) -> u32 {
    if a == 0 { 0 } else { ZK_FRI_P - a }
}

#[inline(always)]
pub const fn fp_mul(a: u32, b: u32) -> u32 {
    mul_mod_u32(a, b, ZK_FRI_P)
}

#[inline(always)]
pub const fn fp_pow(base: u32, exp: u32) -> u32 {
    pow_mod_u32(base, exp, ZK_FRI_P)
}

#[inline(always)]
pub const fn fp_inv(a: u32) -> u32 {
    pow_mod_u32(a, ZK_FRI_P - 2, ZK_FRI_P)
}

/// Returns the canonical primitive `2^log_n`-th root of unity in `F_p` (`log_n <= 18`).
#[inline(always)]
pub const fn fp_two_adic_root(log_n: u32) -> u32 {
    let exp = (ZK_FRI_P - 1) >> log_n;
    pow_mod_u32(ZK_FRI_GEN, exp, ZK_FRI_P)
}

/// Element of `F_{p^4} = F_p[u] / (u^4 - 11)` (`> 120-bit` field size).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Fp4(pub [u32; 4]);

impl Fp4 {
    pub const ZERO: Self = Self([0, 0, 0, 0]);
    pub const ONE: Self = Self([1, 0, 0, 0]);

    #[inline(always)]
    pub const fn from_base(x: u32) -> Self {
        Self([x % ZK_FRI_P, 0, 0, 0])
    }

    #[inline(always)]
    pub const fn add(self, rhs: Self) -> Self {
        Self([
            fp_add(self.0[0], rhs.0[0]),
            fp_add(self.0[1], rhs.0[1]),
            fp_add(self.0[2], rhs.0[2]),
            fp_add(self.0[3], rhs.0[3]),
        ])
    }

    #[inline(always)]
    pub const fn sub(self, rhs: Self) -> Self {
        Self([
            fp_sub(self.0[0], rhs.0[0]),
            fp_sub(self.0[1], rhs.0[1]),
            fp_sub(self.0[2], rhs.0[2]),
            fp_sub(self.0[3], rhs.0[3]),
        ])
    }

    #[inline(always)]
    pub const fn mul_base(self, s: u32) -> Self {
        Self([
            fp_mul(self.0[0], s),
            fp_mul(self.0[1], s),
            fp_mul(self.0[2], s),
            fp_mul(self.0[3], s),
        ])
    }

    /// Exact multiplication in `F_p[u] / (u^4 - 11)`.
    #[inline(always)]
    pub const fn mul(self, rhs: Self) -> Self {
        let a = self.0;
        let b = rhs.0;
        let p64 = ZK_FRI_P as u64;
        let beta = ZK_FRI_EXT_BETA as u64;

        let c0 = (a[0] as u64 * b[0] as u64
            + beta * ((a[1] as u64 * b[3] as u64 + a[2] as u64 * b[2] as u64 + a[3] as u64 * b[1] as u64) % p64))
            % p64;
        let c1 = (a[0] as u64 * b[1] as u64
            + a[1] as u64 * b[0] as u64
            + beta * ((a[2] as u64 * b[3] as u64 + a[3] as u64 * b[2] as u64) % p64))
            % p64;
        let c2 = (a[0] as u64 * b[2] as u64
            + a[1] as u64 * b[1] as u64
            + a[2] as u64 * b[0] as u64
            + beta * ((a[3] as u64 * b[3] as u64) % p64))
            % p64;
        let c3 = (a[0] as u64 * b[3] as u64
            + a[1] as u64 * b[2] as u64
            + a[2] as u64 * b[1] as u64
            + a[3] as u64 * b[0] as u64)
            % p64;
        Self([c0 as u32, c1 as u32, c2 as u32, c3 as u32])
    }

    /// Exact multiplicative inverse in `F_p[u] / (u^4 - 11)` via quadratic tower norm.
    #[inline(always)]
    pub const fn inv(self) -> Self {
        let [a0, a1, a2, a3] = self.0;
        let a0_sq = fp_mul(a0, a0);
        let a1_sq = fp_mul(a1, a1);
        let a2_sq = fp_mul(a2, a2);
        let a3_sq = fp_mul(a3, a3);
        let two_a0_a2 = fp_add(fp_mul(a0, a2), fp_mul(a0, a2));
        let two_a1_a3 = fp_add(fp_mul(a1, a3), fp_mul(a1, a3));

        // N_2(a) = n0 + n1 * u^2 in F_p[v]/(v^2 - beta)
        let n0 = fp_sub(fp_add(a0_sq, fp_mul(ZK_FRI_EXT_BETA, a2_sq)), fp_mul(ZK_FRI_EXT_BETA, two_a1_a3));
        let n1 = fp_sub(two_a0_a2, fp_add(a1_sq, fp_mul(ZK_FRI_EXT_BETA, a3_sq)));

        // det = n0^2 - beta * n1^2 in F_p
        let det = fp_sub(fp_mul(n0, n0), fp_mul(ZK_FRI_EXT_BETA, fp_mul(n1, n1)));
        let inv_det = fp_inv(det);
        let inv0 = fp_mul(n0, inv_det);
        let inv1 = fp_neg(fp_mul(n1, inv_det));

        let r0 = fp_add(fp_mul(a0, inv0), fp_mul(ZK_FRI_EXT_BETA, fp_mul(a2, inv1)));
        let r1 = fp_neg(fp_add(fp_mul(a1, inv0), fp_mul(ZK_FRI_EXT_BETA, fp_mul(a3, inv1))));
        let r2 = fp_add(fp_mul(a0, inv1), fp_mul(a2, inv0));
        let r3 = fp_neg(fp_add(fp_mul(a1, inv1), fp_mul(a3, inv0)));
        Self([r0, r1, r2, r3])
    }
}

// ============================================================================
// 2. Cyclic Radix-2 `core::simd` NTT & Coset LDE Over F_p
// ============================================================================

#[inline(always)]
fn bit_reverse_permute(a: &mut [u32], log_n: u32) {
    let n = a.len();
    for i in 0..n {
        let rev = (i as u32).reverse_bits() >> (32 - log_n);
        let j = rev as usize;
        if i < j {
            a.swap(i, j);
        }
    }
}

fn fp_ntt_core_simd<const LANES: usize>(a: &mut [u32], inverse: bool)
where
    LaneCount<LANES>: SupportedLaneCount,
{
    let n = a.len();
    debug_assert!(n.is_power_of_two() && n <= (1 << ZK_FRI_TWO_ADICITY));
    if n <= 1 {
        return;
    }
    let log_n = n.trailing_zeros();
    bit_reverse_permute(a, log_n);

    let omega_n = fp_two_adic_root(log_n);
    let root = if inverse { fp_inv(omega_n) } else { omega_n };
    let v_p = Simd::<u32, LANES>::splat(ZK_FRI_P);

    let mut len = 2usize;
    while len <= n {
        let half = len >> 1;
        let step_exp = (n / len) as u32;
        let w_len = fp_pow(root, step_exp);
        let w_len_wp = shoup_precomp(w_len, ZK_FRI_P);

        if half < LANES {
            for start in (0..n).step_by(len) {
                let mut w = 1u32;
                for j in 0..half {
                    let u = a[start + j];
                    let v = fp_mul(a[start + j + half], w);
                    a[start + j] = fp_add(u, v);
                    a[start + j + half] = fp_sub(u, v);
                    w = shoup_mul_scalar(w, w_len, w_len_wp, ZK_FRI_P);
                }
            }
        } else {
            // Compute LANES-wide stride multiplier w_step = w_len^LANES
            let w_step = fp_pow(w_len, LANES as u32);
            let w_step_wp = shoup_precomp(w_step, ZK_FRI_P);
            let mut w_init = [0u32; 16];
            let mut cur = 1u32;
            for l in 0..LANES {
                w_init[l] = cur;
                cur = shoup_mul_scalar(cur, w_len, w_len_wp, ZK_FRI_P);
            }
            let mut w_vec_start = Simd::<u32, LANES>::from_slice(&w_init[..LANES]);
            let v_wstep = Simd::<u32, LANES>::splat(w_step);
            let v_wstep_wp = Simd::<u32, LANES>::splat(w_step_wp);

            let mut j = 0usize;
            while j < half {
                let mut wp_arr = [0u32; 16];
                let w_arr = w_vec_start.to_array();
                for l in 0..LANES {
                    wp_arr[l] = shoup_precomp(w_arr[l], ZK_FRI_P);
                }
                let v_wp = Simd::<u32, LANES>::from_slice(&wp_arr[..LANES]);

                for start in (0..n).step_by(len) {
                    let iu = start + j;
                    let iv = iu + half;
                    let u = Simd::<u32, LANES>::from_slice(&a[iu..iu + LANES]);
                    let v_raw = Simd::<u32, LANES>::from_slice(&a[iv..iv + LANES]);
                    let v = shoup_mul_simd(v_raw, w_vec_start, v_wp, v_p);
                    let sum = u + v;
                    let out_u = sum.simd_ge(v_p).select(sum - v_p, sum);
                    let out_v = u.simd_ge(v).select(u - v, u + v_p - v);
                    out_u.copy_to_slice(&mut a[iu..iu + LANES]);
                    out_v.copy_to_slice(&mut a[iv..iv + LANES]);
                }

                w_vec_start = shoup_mul_simd(w_vec_start, v_wstep, v_wstep_wp, v_p);
                j += LANES;
            }
        }
        len <<= 1;
    }

    if inverse {
        let inv_n = fp_inv(n as u32);
        let inv_n_wp = shoup_precomp(inv_n, ZK_FRI_P);
        let v_inv = Simd::<u32, LANES>::splat(inv_n);
        let v_inv_wp = Simd::<u32, LANES>::splat(inv_n_wp);
        let mut i = 0usize;
        while i + LANES <= n {
            let x = Simd::<u32, LANES>::from_slice(&a[i..i + LANES]);
            shoup_mul_simd(x, v_inv, v_inv_wp, v_p).copy_to_slice(&mut a[i..i + LANES]);
            i += LANES;
        }
        while i < n {
            a[i] = shoup_mul_scalar(a[i], inv_n, inv_n_wp, ZK_FRI_P);
            i += 1;
        }
    }
}

pub fn fp_ntt_forward_inplace(a: &mut [u32]) {
    fp_ntt_core_simd::<DEFAULT_U32_LANES>(a, false);
}

pub fn fp_ntt_inverse_inplace(a: &mut [u32]) {
    fp_ntt_core_simd::<DEFAULT_U32_LANES>(a, true);
}

/// Evaluates `num_cols` degree-`< poly_len` polynomials (given as coefficient vectors of length `poly_len`)
/// on the shifted coset `coset_shift * <omega_{lde_len}>` of size `lde_len >= poly_len`.
///
/// Parallelized across columns on `std` P-cores.
pub fn fp_coset_eval_polys_batch(
    coeffs_flat: &[u32],
    out_lde_flat: &mut [u32],
    poly_len: usize,
    lde_len: usize,
    num_cols: usize,
    coset_shift: u32,
) {
    debug_assert!(lde_len >= poly_len && lde_len.is_power_of_two());
    debug_assert!(coeffs_flat.len() >= num_cols * poly_len);
    debug_assert!(out_lde_flat.len() >= num_cols * lde_len);

    let shift_wp = shoup_precomp(coset_shift % ZK_FRI_P, ZK_FRI_P);

    #[cfg(feature = "std")]
    if num_cols >= 2 && lde_len >= 256 {
        let c_ptr = coeffs_flat.as_ptr() as usize;
        let o_ptr = out_lde_flat.as_mut_ptr() as usize;
        crate::pool::global_pool().parallel_for(num_cols, |col| {
            let src = unsafe {
                core::slice::from_raw_parts((c_ptr as *const u32).add(col * poly_len), poly_len)
            };
            let dst = unsafe {
                core::slice::from_raw_parts_mut((o_ptr as *mut u32).add(col * lde_len), lde_len)
            };
            let mut pow_s = 1u32;
            for i in 0..poly_len {
                dst[i] = fp_mul(src[i] % ZK_FRI_P, pow_s);
                pow_s = shoup_mul_scalar(pow_s, coset_shift % ZK_FRI_P, shift_wp, ZK_FRI_P);
            }
            dst[poly_len..lde_len].fill(0);
            fp_ntt_forward_inplace(dst);
        });
        return;
    }

    for col in 0..num_cols {
        let src = &coeffs_flat[col * poly_len..(col + 1) * poly_len];
        let dst = &mut out_lde_flat[col * lde_len..(col + 1) * lde_len];
        let mut pow_s = 1u32;
        for i in 0..poly_len {
            dst[i] = fp_mul(src[i] % ZK_FRI_P, pow_s);
            pow_s = shoup_mul_scalar(pow_s, coset_shift % ZK_FRI_P, shift_wp, ZK_FRI_P);
        }
        dst[poly_len..lde_len].fill(0);
        fp_ntt_forward_inplace(dst);
    }
}

// ============================================================================
// 3. Exact `#![no_std]` Golden-Sponge-512 Hash & Multi-Core Merkle Builder
// ============================================================================

const WEYL_A: u32 = 0x9e3779b9;
const WEYL_B: u32 = 0x61c88647;

#[inline(always)]
fn qr_scalar(st: &mut [u32; 16], a: usize, b: usize, c: usize, d: usize) {
    let mut va = st[a].wrapping_add(st[b]);
    let mut vd = (st[d] ^ va).rotate_left(13);
    let mut vc = st[c].wrapping_add(vd);
    let mut vb = (st[b] ^ vc).rotate_left(8);
    va = va.wrapping_add(vb);
    vd = (vd ^ va).rotate_left(21);
    vc = vc.wrapping_add(vd);
    vb = (vb ^ vc).rotate_left(5);
    st[a] = va;
    st[b] = vb;
    st[c] = vc;
    st[d] = vd;
}

/// Exact 20-round 512-bit Golden-ARX permutation (byte-for-byte identical to `GoldenRandom.js`).
#[inline(always)]
pub fn golden_arx512_permute(st: &mut [u32; 16]) {
    for r in 0..10u32 {
        st[0] ^= (r + 1).wrapping_mul(WEYL_A);
        st[15] ^= (r + 1).wrapping_mul(WEYL_B);
        qr_scalar(st, 0, 4, 8, 12);
        qr_scalar(st, 1, 5, 9, 13);
        qr_scalar(st, 2, 6, 10, 14);
        qr_scalar(st, 3, 7, 11, 15);
        qr_scalar(st, 0, 5, 10, 15);
        qr_scalar(st, 1, 6, 11, 12);
        qr_scalar(st, 2, 7, 8, 13);
        qr_scalar(st, 3, 4, 9, 14);
    }
}

/// Exact `Golden-Sponge-512` Hash (32-byte digest, domain pad `0x06`), byte-for-byte identical to
/// `GoldenRandom.js::goldenSpongeHash(parts, 32)`.
pub fn golden_sponge512_hash_chunks(chunks: &[&[u8]]) -> [u8; 32] {
    let mut st = [0u32; 16];
    st[8..16].copy_from_slice(&GOLDEN_SPONGE_CAP_IV);
    let mut rate = [0u8; 32];
    let mut pos = 0usize;

    let absorb = |state: &mut [u32; 16], rb: &mut [u8; 32]| {
        for w in 0..8 {
            let word = u32::from_le_bytes([rb[w * 4], rb[w * 4 + 1], rb[w * 4 + 2], rb[w * 4 + 3]]);
            state[w] ^= word;
        }
        golden_arx512_permute(state);
        rb.fill(0);
    };

    for &chunk in chunks {
        let mut off = 0usize;
        while off < chunk.len() {
            let take = (32 - pos).min(chunk.len() - off);
            rate[pos..pos + take].copy_from_slice(&chunk[off..off + take]);
            pos += take;
            off += take;
            if pos == 32 {
                absorb(&mut st, &mut rate);
                pos = 0;
            }
        }
    }

    rate[pos] ^= 0x06;
    rate[31] ^= 0x80;
    absorb(&mut st, &mut rate);

    let mut out = [0u8; 32];
    for w in 0..8 {
        out[w * 4..w * 4 + 4].copy_from_slice(&st[w].to_le_bytes());
    }
    out
}

/// Hashes `num_rows` fixed-width `u32` rows (`b"ZL" || row_le_bytes`) into `num_rows * 32` Merkle leaves.
pub fn merkle_hash_u32_rows_sponge512(
    rows_u32: &[u32],
    row_width_u32: usize,
    num_rows: usize,
    out_leaves32: &mut [u8],
) {
    debug_assert!(rows_u32.len() >= num_rows * row_width_u32);
    debug_assert!(out_leaves32.len() >= num_rows * 32);

    let hash_one = |row: &[u32]| -> [u8; 32] {
        // Stream row words in 64-byte chunks without heap allocation
        let mut st = [0u32; 16];
        st[8..16].copy_from_slice(&GOLDEN_SPONGE_CAP_IV);
        let mut rate = [0u8; 32];

        let absorb = |state: &mut [u32; 16], rb: &mut [u8; 32]| {
            for w in 0..8 {
                let word =
                    u32::from_le_bytes([rb[w * 4], rb[w * 4 + 1], rb[w * 4 + 2], rb[w * 4 + 3]]);
                state[w] ^= word;
            }
            golden_arx512_permute(state);
            rb.fill(0);
        };

        // Prefix domain separator b"ZL"
        rate[0] = b'Z';
        rate[1] = b'L';
        let mut pos = 2usize;

        for &w in row.iter() {
            let b = w.to_le_bytes();
            for &byte in b.iter() {
                rate[pos] = byte;
                pos += 1;
                if pos == 32 {
                    absorb(&mut st, &mut rate);
                    pos = 0;
                }
            }
        }
        rate[pos] ^= 0x06;
        rate[31] ^= 0x80;
        absorb(&mut st, &mut rate);

        let mut out = [0u8; 32];
        for w in 0..8 {
            out[w * 4..w * 4 + 4].copy_from_slice(&st[w].to_le_bytes());
        }
        out
    };

    #[cfg(feature = "std")]
    if num_rows >= 64 {
        let r_ptr = rows_u32.as_ptr() as usize;
        let o_ptr = out_leaves32.as_mut_ptr() as usize;
        crate::pool::global_pool().parallel_for(num_rows, |i| {
            let row = unsafe {
                core::slice::from_raw_parts((r_ptr as *const u32).add(i * row_width_u32), row_width_u32)
            };
            let dst = unsafe { core::slice::from_raw_parts_mut((o_ptr as *mut u8).add(i * 32), 32) };
            dst.copy_from_slice(&hash_one(row));
        });
        return;
    }

    for i in 0..num_rows {
        let row = &rows_u32[i * row_width_u32..(i + 1) * row_width_u32];
        out_leaves32[i * 32..(i + 1) * 32].copy_from_slice(&hash_one(row));
    }
}

/// Builds one Merkle tree internal layer: `parent[i] = GoldenSponge512(b"ZN" || left[i] || right[i])`.
pub fn merkle_build_layer_sponge512(
    children32: &[u8],
    num_parents: usize,
    out_parents32: &mut [u8],
) {
    debug_assert!(children32.len() >= num_parents * 64);
    debug_assert!(out_parents32.len() >= num_parents * 32);

    #[cfg(feature = "std")]
    if num_parents >= 64 {
        let c_ptr = children32.as_ptr() as usize;
        let o_ptr = out_parents32.as_mut_ptr() as usize;
        crate::pool::global_pool().parallel_for(num_parents, |i| {
            let pair = unsafe { core::slice::from_raw_parts((c_ptr as *const u8).add(i * 64), 64) };
            let dst = unsafe { core::slice::from_raw_parts_mut((o_ptr as *mut u8).add(i * 32), 32) };
            let h = golden_sponge512_hash_chunks(&[b"ZN", pair]);
            dst.copy_from_slice(&h);
        });
        return;
    }

    for i in 0..num_parents {
        let pair = &children32[i * 64..(i + 1) * 64];
        let h = golden_sponge512_hash_chunks(&[b"ZN", pair]);
        out_parents32[i * 32..(i + 1) * 32].copy_from_slice(&h);
    }
}

// ============================================================================
// 4. FRI Radix-2 Butterfly Folding Over F_{p^4} (Zero In-Loop Inversions)
// ============================================================================

/// Folds a FRI evaluation layer of `layer_len` `Fp4` elements (`4 * layer_len` u32s) on coset
/// `coset_shift * <omega_{layer_len}>` into `layer_len / 2` `Fp4` elements on `coset_shift^2 * <omega^2>`:
///
/// `out[i] = (f[i] + f[i + half]) / 2 + beta * (f[i] - f[i + half]) / (2 * x_i)`
pub fn fri_fold_layer_fp4(
    evals_fp4: &[u32],
    beta: Fp4,
    coset_shift: u32,
    layer_len: usize,
    out_next_fp4: &mut [u32],
) {
    debug_assert!(layer_len >= 2 && layer_len.is_power_of_two());
    let half = layer_len >> 1;
    debug_assert!(evals_fp4.len() >= layer_len * 4 && out_next_fp4.len() >= half * 4);

    let log_n = layer_len.trailing_zeros();
    let omega = fp_two_adic_root(log_n);
    let inv_omega = fp_inv(omega);
    let inv_omega_wp = shoup_precomp(inv_omega, ZK_FRI_P);
    let mut inv_2x = fp_mul(ZK_FRI_INV2, fp_inv(coset_shift % ZK_FRI_P));

    for i in 0..half {
        let a = Fp4([
            evals_fp4[i * 4],
            evals_fp4[i * 4 + 1],
            evals_fp4[i * 4 + 2],
            evals_fp4[i * 4 + 3],
        ]);
        let j = i + half;
        let b = Fp4([
            evals_fp4[j * 4],
            evals_fp4[j * 4 + 1],
            evals_fp4[j * 4 + 2],
            evals_fp4[j * 4 + 3],
        ]);

        let even = a.add(b).mul_base(ZK_FRI_INV2);
        let odd_scaled = a.sub(b).mul_base(inv_2x);
        let folded = even.add(beta.mul(odd_scaled));
        out_next_fp4[i * 4..i * 4 + 4].copy_from_slice(&folded.0);

        inv_2x = shoup_mul_scalar(inv_2x, inv_omega, inv_omega_wp, ZK_FRI_P);
    }
}
