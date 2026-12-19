//! Full End-to-End Pure-Integer `core::simd` FHE Kernels (Zero `BigInt`, Zero `u128` Division).
//!
//! Moves 100% of BFV base-extension, negacyclic NTT tensor multiplication, Garner CRT scaling,
//! gadget decomposition, relinearization, and Galois key-switching into compiled Rust `core::simd`
//! for both:
//!   - Native Multi-Core ARM64 NEON / x86-64 AVX2 (`std` + P-core work-stealing pool)
//!   - Universal `#![no_std]` WASM `simd128` (`0`-byte static BSS workspace + cached NTT plans)
//!
//! Bit-exact (`0-ULP`) parity with:
//!   - `GoldenFHEMinimal.js::minFheMul` (`N = 256`, 60-bit 2-limb RNS, 5-prime tensor, 6-digit base-1024 relin)
//!   - `GoldenHE128.js::he128MulCPU` (`N = 4096` & `N = 8192`, 90-bit 3-limb RNS, 7-prime tensor, RNS-6 relin)
//!   - `GoldenHE128.js::he128ApplyGalois` (`N = 4096` & `N = 8192`, RNS-6 Galois key-switching)

use core::simd::cmp::SimdPartialOrd;
use core::simd::num::{SimdInt, SimdUint};
use core::simd::{LaneCount, Simd, SupportedLaneCount};

use crate::rns_ntt::{
    barrett_mu30, he_ntt_forward_cached_simd, he_ntt_inverse_cached_simd, min_fhe_bfv_tensor5_simd,
    min_fhe_ntt_forward_inplace, min_fhe_ntt_inverse_inplace, mul_mod_simd_general,
    pow_mod_u32, shoup_mul_scalar, shoup_mul_simd, shoup_precomp, MIN_FHE_PRIMES, RNS7_PRIMES_4096,
    RNS7_PRIMES_8192,
};
use crate::DEFAULT_U32_LANES;

// ============================================================================
// 1. GoldenFHEMinimal (N = 256) Full BFV Multiply + 6-Digit Relin (`0-ULP`)
// ============================================================================

const MIN_Q0: u32 = MIN_FHE_PRIMES[0]; // 1073479681
const MIN_Q1: u32 = MIN_FHE_PRIMES[1]; // 1073643521
const MIN_P0: u32 = MIN_FHE_PRIMES[2]; // 1073430529
const MIN_P1: u32 = MIN_FHE_PRIMES[3]; // 1073233921
const MIN_P2: u32 = MIN_FHE_PRIMES[4]; // 1073184769

const MIN_Q: u64 = (MIN_Q0 as u64) * (MIN_Q1 as u64);
const MIN_Q_HALF: u64 = MIN_Q >> 1;
const MIN_T: u64 = 65537;
const MIN_P0_P1: u64 = (MIN_P0 as u64) * (MIN_P1 as u64);
const MIN_M_AUX: u128 = (MIN_P0 as u128) * (MIN_P1 as u128) * (MIN_P2 as u128);
const MIN_M_AUX_HALF: u128 = MIN_M_AUX >> 1;
const MIN_M_AUX_MOD_Q: u64 = (MIN_M_AUX % (MIN_Q as u128)) as u64;
const MIN_RECIP_Q: u64 = ((1u128 << 118) / (MIN_Q as u128)) as u64;

const MIN_MU0: u64 = barrett_mu30(MIN_Q0);
const MIN_MU1: u64 = barrett_mu30(MIN_Q1);

struct MinFheCrt5Plan {
    inv: [[u32; 5]; 5],
    inv_wp: [[u32; 5]; 5],
    q0_mod_aux: [u32; 3],
    q0_mod_aux_wp: [u32; 3],
    q_mod_aux: [u32; 3],
}

impl MinFheCrt5Plan {
    const fn new() -> Self {
        let mut inv = [[0u32; 5]; 5];
        let mut inv_wp = [[0u32; 5]; 5];
        let mut i = 0;
        while i < 5 {
            let pi = MIN_FHE_PRIMES[i];
            let mut j = i + 1;
            while j < 5 {
                let pj = MIN_FHE_PRIMES[j];
                let iv = pow_mod_u32(pi % pj, pj - 2, pj);
                inv[i][j] = iv;
                inv_wp[i][j] = shoup_precomp(iv, pj);
                j += 1;
            }
            i += 1;
        }
        let mut q0_mod_aux = [0u32; 3];
        let mut q0_mod_aux_wp = [0u32; 3];
        let mut q_mod_aux = [0u32; 3];
        let mut a = 0;
        while a < 3 {
            let pa = MIN_FHE_PRIMES[2 + a];
            let q0m = MIN_Q0 % pa;
            q0_mod_aux[a] = q0m;
            q0_mod_aux_wp[a] = shoup_precomp(q0m, pa);
            q_mod_aux[a] = (MIN_Q % (pa as u64)) as u32;
            a += 1;
        }
        Self {
            inv,
            inv_wp,
            q0_mod_aux,
            q0_mod_aux_wp,
            q_mod_aux,
        }
    }
}

const MIN_CRT5: MinFheCrt5Plan = MinFheCrt5Plan::new();

/// Exact quotient and remainder of `a / MIN_Q` for any `a < 2^90` (zero 128-bit division).
#[inline(always)]
fn divmod_min_q(a: u128) -> (u64, u64) {
    let hi = (a >> 54) as u64;
    let q_est = (((hi as u128) * (MIN_RECIP_Q as u128)) >> 64) as u64;
    let rem = a - (q_est as u128) * (MIN_Q as u128);
    if rem >= (MIN_Q as u128) {
        (q_est + 1, (rem - (MIN_Q as u128)) as u64)
    } else {
        (q_est, rem as u64)
    }
}

/// Exact Barrett reduction `x mod p` for `x < 2^60` and 30-bit prime `p`.
#[inline(always)]
fn barrett_mod30_u64(x: u64, p: u32, mu: u64) -> u32 {
    let q = ((x >> 29) * mu) >> 31;
    let mut r = x - q * (p as u64);
    let p64 = p as u64;
    if r >= p64 {
        r -= p64;
    }
    if r >= p64 {
        r -= p64;
    }
    r as u32
}

/// Exact 5-prime Garner CRT + BFV scaling `bigModPos(round((T/Q)*z), Q)` for `GoldenFHEMinimal`.
#[inline(always)]
fn min_fhe_crt5_scale_coeff(r0: u32, r1: u32, r2: u32, r3: u32, r4: u32) -> u64 {
    let mut d = [r0, r1, r2, r3, r4];
    for i in 0..5 {
        let di = d[i];
        for j in (i + 1)..5 {
            let pj = MIN_FHE_PRIMES[j];
            let di_m = if di >= pj { di - pj } else { di };
            let diff = if d[j] >= di_m { d[j] - di_m } else { d[j] + pj - di_m };
            d[j] = shoup_mul_scalar(diff, MIN_CRT5.inv[i][j], MIN_CRT5.inv_wp[i][j], pj);
        }
    }

    let low_l: u64 = (d[0] as u64) + (d[1] as u64) * (MIN_Q0 as u64);
    let u_val: u128 = (d[2] as u128)
        + (d[3] as u128) * (MIN_P0 as u128)
        + (d[4] as u128) * (MIN_P0_P1 as u128);
    let is_neg = u_val > MIN_M_AUX_HALF || (u_val == MIN_M_AUX_HALF && low_l > MIN_Q_HALF);

    // Exact U mod MIN_Q without 128-bit division
    let t01 = (d[2] as u64) + (d[3] as u64) * (MIN_P0 as u64); // strictly < P0*P1 < MIN_Q
    let (_, t2) = divmod_min_q((d[4] as u128) * (MIN_P0_P1 as u128));
    let mut u_mod_q = t01 + t2;
    if u_mod_q >= MIN_Q {
        u_mod_q -= MIN_Q;
    }

    if !is_neg {
        let (q_rem, _) = divmod_min_q((MIN_T as u128) * (low_l as u128) + (MIN_Q_HALF as u128));
        let (_, raw) = divmod_min_q((MIN_T as u128) * (u_mod_q as u128) + (q_rem as u128));
        raw
    } else {
        let v_mod_q = if MIN_M_AUX_MOD_Q >= u_mod_q {
            MIN_M_AUX_MOD_Q - u_mod_q
        } else {
            MIN_M_AUX_MOD_Q + MIN_Q - u_mod_q
        };
        let mag_mod_q = if low_l == 0 {
            let (_, m) = divmod_min_q((MIN_T as u128) * (v_mod_q as u128));
            m
        } else {
            let v_eff_mod_q = if v_mod_q == 0 { MIN_Q - 1 } else { v_mod_q - 1 };
            let l_eff = MIN_Q - low_l;
            let (q_rem, _) = divmod_min_q((MIN_T as u128) * (l_eff as u128) + (MIN_Q_HALF as u128));
            let (_, m) = divmod_min_q((MIN_T as u128) * (v_eff_mod_q as u128) + (q_rem as u128));
            m
        };
        if mag_mod_q == 0 { 0 } else { MIN_Q - mag_mod_q }
    }
}

/// Full end-to-end `GoldenFHEMinimal` (`N = 256`) Depth-1 BFV Multiply + 6-Digit Base-1024 Relinearization.
///
/// Flat layouts:
///  - `ct_a`, `ct_b`, `ct_out`: `4 * 256 = 1,024` `u32`s = `[a0(256), a1(256), b0(256), b1(256)]`
///  - `rlk_flat`: `24 * 256 = 6,144` `u32`s = `[aHat[l=0..2][d=0..6], bHat[l=0..2][d=0..6]]`
///    where `aHat[d][l]` sits at `(l * 6 + d) * 256` and `bHat[d][l]` sits at `(12 + l * 6 + d) * 256`.
pub fn min_fhe_mul_full_simd(
    ct_a: &[u32],
    ct_b: &[u32],
    rlk_flat: &[u32],
    ct_out: &mut [u32],
) {
    debug_assert!(ct_a.len() >= 1024 && ct_b.len() >= 1024 && rlk_flat.len() >= 6144 && ct_out.len() >= 1024);

    // Step 1: 2-to-5 exact signed base extension into `tensor_in` (4 * 5 * 256)
    let mut tensor_in = [0u32; 4 * 5 * 256];
    let inv01 = MIN_CRT5.inv[0][1];
    let inv01_wp = MIN_CRT5.inv_wp[0][1];

    let polys: [(&[u32], &[u32]); 4] = [
        (&ct_a[0..256], &ct_a[256..512]),
        (&ct_a[512..768], &ct_a[768..1024]),
        (&ct_b[0..256], &ct_b[256..512]),
        (&ct_b[512..768], &ct_b[768..1024]),
    ];

    for (k, (p0, p1)) in polys.iter().enumerate() {
        let base_k = k * 5 * 256;
        tensor_in[base_k..base_k + 256].copy_from_slice(p0);
        tensor_in[base_k + 256..base_k + 512].copy_from_slice(p1);
        for i in 0..256 {
            let r0 = p0[i];
            let r1 = p1[i];
            // MIN_Q0 < MIN_Q1 so r0 < MIN_Q1 always
            let diff = if r1 >= r0 { r1 - r0 } else { r1 + MIN_Q1 - r0 };
            let u = shoup_mul_scalar(diff, inv01, inv01_wp, MIN_Q1);
            let x = (r0 as u64) + (u as u64) * (MIN_Q0 as u64);
            let is_neg = x > MIN_Q_HALF;
            for a in 0..3 {
                let pa = MIN_FHE_PRIMES[2 + a];
                let d0 = if r0 >= pa { r0 - pa } else { r0 };
                let term = shoup_mul_scalar(u, MIN_CRT5.q0_mod_aux[a], MIN_CRT5.q0_mod_aux_wp[a], pa);
                let mut res = d0 + term;
                if res >= pa {
                    res -= pa;
                }
                if is_neg {
                    let qm = MIN_CRT5.q_mod_aux[a];
                    res = if res >= qm { res - qm } else { res + pa - qm };
                }
                tensor_in[base_k + (2 + a) * 256 + i] = res;
            }
        }
    }

    // Step 2: 5-prime SIMD negacyclic BFV tensor product (20 fwd + tensor + 15 inv NTTs)
    let mut tensor_out = [0u32; 3 * 5 * 256];
    min_fhe_bfv_tensor5_simd(&tensor_in, &mut tensor_out);

    // Step 3: 5-prime exact division-free Garner CRT + BFV scaling + 6-digit base-1024 split of c2
    let mut c0 = [[0u32; 256]; 2];
    let mut c1 = [[0u32; 256]; 2];
    let mut c2_digits = [[0u32; 256]; 6];

    for i in 0..256 {
        let raw0 = min_fhe_crt5_scale_coeff(
            tensor_out[0 * 256 + i],
            tensor_out[1 * 256 + i],
            tensor_out[2 * 256 + i],
            tensor_out[3 * 256 + i],
            tensor_out[4 * 256 + i],
        );
        c0[0][i] = barrett_mod30_u64(raw0, MIN_Q0, MIN_MU0);
        c0[1][i] = barrett_mod30_u64(raw0, MIN_Q1, MIN_MU1);

        let raw1 = min_fhe_crt5_scale_coeff(
            tensor_out[5 * 256 + i],
            tensor_out[6 * 256 + i],
            tensor_out[7 * 256 + i],
            tensor_out[8 * 256 + i],
            tensor_out[9 * 256 + i],
        );
        c1[0][i] = barrett_mod30_u64(raw1, MIN_Q0, MIN_MU0);
        c1[1][i] = barrett_mod30_u64(raw1, MIN_Q1, MIN_MU1);

        let mut rem2 = min_fhe_crt5_scale_coeff(
            tensor_out[10 * 256 + i],
            tensor_out[11 * 256 + i],
            tensor_out[12 * 256 + i],
            tensor_out[13 * 256 + i],
            tensor_out[14 * 256 + i],
        );
        for d in 0..6 {
            c2_digits[d][i] = (rem2 & 0x3FF) as u32;
            rem2 >>= 10;
        }
    }

    // Step 4: 6-digit base-1024 NTT inner product relinearization -> ct_out.a = c1 + relA, ct_out.b = c0 + relB
    for l in 0..2 {
        let p = MIN_FHE_PRIMES[l];
        let mu = if l == 0 { MIN_MU0 } else { MIN_MU1 };
        let p_vec = Simd::<u32, 4>::splat(p);
        let mut acc_a = [0u32; 256];
        let mut acc_b = [0u32; 256];
        let mut dig_hat = [0u32; 256];

        for d in 0..6 {
            dig_hat.copy_from_slice(&c2_digits[d]);
            min_fhe_ntt_forward_inplace(&mut dig_hat, l);

            let ka_off = (l * 6 + d) * 256;
            let kb_off = (12 + l * 6 + d) * 256;
            let ka = &rlk_flat[ka_off..ka_off + 256];
            let kb = &rlk_flat[kb_off..kb_off + 256];

            let mut i = 0usize;
            while i < 256 {
                let dh = Simd::<u32, 4>::from_slice(&dig_hat[i..i + 4]);
                let va = Simd::<u32, 4>::from_slice(&ka[i..i + 4]);
                let vb = Simd::<u32, 4>::from_slice(&kb[i..i + 4]);

                let aa = Simd::<u32, 4>::from_slice(&acc_a[i..i + 4]);
                let sa = aa + mul_mod_simd_general::<4>(dh, va, p, mu);
                sa.simd_ge(p_vec).select(sa - p_vec, sa).copy_to_slice(&mut acc_a[i..i + 4]);

                let ab = Simd::<u32, 4>::from_slice(&acc_b[i..i + 4]);
                let sb = ab + mul_mod_simd_general::<4>(dh, vb, p, mu);
                sb.simd_ge(p_vec).select(sb - p_vec, sb).copy_to_slice(&mut acc_b[i..i + 4]);
                i += 4;
            }
        }

        min_fhe_ntt_inverse_inplace(&mut acc_a, l);
        min_fhe_ntt_inverse_inplace(&mut acc_b, l);

        let out_a = &mut ct_out[l * 256..(l + 1) * 256];
        let mut i = 0usize;
        while i < 256 {
            let v1 = Simd::<u32, 4>::from_slice(&c1[l][i..i + 4]);
            let ra = Simd::<u32, 4>::from_slice(&acc_a[i..i + 4]);
            let s = v1 + ra;
            s.simd_ge(p_vec).select(s - p_vec, s).copy_to_slice(&mut out_a[i..i + 4]);
            i += 4;
        }

        let out_b = &mut ct_out[(2 + l) * 256..(3 + l) * 256];
        let mut j = 0usize;
        while j < 256 {
            let v0 = Simd::<u32, 4>::from_slice(&c0[l][j..j + 4]);
            let rb = Simd::<u32, 4>::from_slice(&acc_b[j..j + 4]);
            let s = v0 + rb;
            s.simd_ge(p_vec).select(s - p_vec, s).copy_to_slice(&mut out_b[j..j + 4]);
            j += 4;
        }
    }
}

// ============================================================================
// 2. GoldenHE128 (N = 4096) & GoldenHE256 (N = 8192) Compile-Time 7-Prime CRT
// ============================================================================

const Q90_0: u32 = RNS7_PRIMES_4096[0].0; // 1073479681
const Q90_1: u32 = RNS7_PRIMES_4096[1].0; // 1073643521
const Q90_2: u32 = RNS7_PRIMES_4096[2].0; // 1073430529
const Q90_01: u128 = (Q90_0 as u128) * (Q90_1 as u128);
const Q90: u128 = Q90_01 * (Q90_2 as u128);
const Q90_HALF: u128 = Q90 >> 1;
const Q90_RECIP_127: u64 = ((1u128 << 127) / Q90) as u64;

struct HeCrt7Plan {
    q: [u32; 7],
    mu: [u64; 7],
    inv: [[u32; 7]; 7],
    inv_wp: [[u32; 7]; 7],
    // 3-to-7 base extension constants for aux primes 3..7
    q0_mod_aux: [u32; 4],
    q0_mod_aux_wp: [u32; 4],
    q01_mod_aux: [u32; 4],
    q01_mod_aux_wp: [u32; 4],
    q90_mod_aux: [u32; 4],
    // 7-prime split constants (M_aux = q[3] * q[4] * q[5] * q[6])
    q3: u128,
    q34: u128,
    q345: u128,
    m_aux_half: u128,
    // Pure 30-bit U mod q[l] (l = 0, 1, 2) constants
    q3_mod_l: [u32; 3],
    q3_mod_l_wp: [u32; 3],
    q34_mod_l: [u32; 3],
    q34_mod_l_wp: [u32; 3],
    q345_mod_l: [u32; 3],
    q345_mod_l_wp: [u32; 3],
    m_aux_mod_l: [u32; 3],
}

impl HeCrt7Plan {
    const fn from_pairs(pairs: [(u32, u32); 7]) -> Self {
        let q = [
            pairs[0].0, pairs[1].0, pairs[2].0, pairs[3].0, pairs[4].0, pairs[5].0, pairs[6].0,
        ];
        let mut mu = [0u64; 7];
        let mut inv = [[0u32; 7]; 7];
        let mut inv_wp = [[0u32; 7]; 7];
        let mut i = 0;
        while i < 7 {
            mu[i] = barrett_mu30(q[i]);
            let mut j = i + 1;
            while j < 7 {
                let iv = pow_mod_u32(q[i] % q[j], q[j] - 2, q[j]);
                inv[i][j] = iv;
                inv_wp[i][j] = shoup_precomp(iv, q[j]);
                j += 1;
            }
            i += 1;
        }

        let mut q0_mod_aux = [0u32; 4];
        let mut q0_mod_aux_wp = [0u32; 4];
        let mut q01_mod_aux = [0u32; 4];
        let mut q01_mod_aux_wp = [0u32; 4];
        let mut q90_mod_aux = [0u32; 4];
        let mut a = 0;
        while a < 4 {
            let qa = q[3 + a];
            let c0 = Q90_0 % qa;
            let c01 = (Q90_01 % (qa as u128)) as u32;
            let c90 = (Q90 % (qa as u128)) as u32;
            q0_mod_aux[a] = c0;
            q0_mod_aux_wp[a] = shoup_precomp(c0, qa);
            q01_mod_aux[a] = c01;
            q01_mod_aux_wp[a] = shoup_precomp(c01, qa);
            q90_mod_aux[a] = c90;
            a += 1;
        }

        let q3 = q[3] as u128;
        let q34 = q3 * (q[4] as u128);
        let q345 = q34 * (q[5] as u128);
        let m_aux = q345 * (q[6] as u128);
        let m_aux_half = m_aux >> 1;

        let mut q3_mod_l = [0u32; 3];
        let mut q3_mod_l_wp = [0u32; 3];
        let mut q34_mod_l = [0u32; 3];
        let mut q34_mod_l_wp = [0u32; 3];
        let mut q345_mod_l = [0u32; 3];
        let mut q345_mod_l_wp = [0u32; 3];
        let mut m_aux_mod_l = [0u32; 3];

        let mut l = 0;
        while l < 3 {
            let ql = q[l];
            let ql128 = ql as u128;
            let c3 = (q3 % ql128) as u32;
            let c34 = (q34 % ql128) as u32;
            let c345 = (q345 % ql128) as u32;
            let cm = (m_aux % ql128) as u32;
            q3_mod_l[l] = c3;
            q3_mod_l_wp[l] = shoup_precomp(c3, ql);
            q34_mod_l[l] = c34;
            q34_mod_l_wp[l] = shoup_precomp(c34, ql);
            q345_mod_l[l] = c345;
            q345_mod_l_wp[l] = shoup_precomp(c345, ql);
            m_aux_mod_l[l] = cm;
            l += 1;
        }

        Self {
            q,
            mu,
            inv,
            inv_wp,
            q0_mod_aux,
            q0_mod_aux_wp,
            q01_mod_aux,
            q01_mod_aux_wp,
            q90_mod_aux,
            q3,
            q34,
            q345,
            m_aux_half,
            q3_mod_l,
            q3_mod_l_wp,
            q34_mod_l,
            q34_mod_l_wp,
            q345_mod_l,
            q345_mod_l_wp,
            m_aux_mod_l,
        }
    }
}

const HE_CRT_4096: HeCrt7Plan = HeCrt7Plan::from_pairs(RNS7_PRIMES_4096);
const HE_CRT_8192: HeCrt7Plan = HeCrt7Plan::from_pairs(RNS7_PRIMES_8192);

#[inline(always)]
const fn crt_plan_for_n(n: usize) -> &'static HeCrt7Plan {
    if n > 4096 { &HE_CRT_8192 } else { &HE_CRT_4096 }
}

/// Exact quotient `floor(a / Q90)` for any `a < 2^120` (zero 128-bit software division).
#[inline(always)]
fn div_q90_u128(a: u128) -> u32 {
    let a_hi = (a >> 64) as u64;
    let q_est = (((a_hi as u128) * (Q90_RECIP_127 as u128)) >> 63) as u64;
    let rem = a - (q_est as u128) * Q90;
    if rem >= Q90 { (q_est + 1) as u32 } else { q_est as u32 }
}

/// Exact 3-to-7 signed base extension over exact disjoint coefficient slices (`len = p0.len()`).
fn lift_rns3_to_aux4_slice(
    p0: &[u32],
    p1: &[u32],
    p2: &[u32],
    aux0: &mut [u32],
    aux1: &mut [u32],
    aux2: &mut [u32],
    aux3: &mut [u32],
    plan: &HeCrt7Plan,
) {
    let len = p0.len();
    let inv01 = plan.inv[0][1];
    let inv01_wp = plan.inv_wp[0][1];
    let inv02 = plan.inv[0][2];
    let inv02_wp = plan.inv_wp[0][2];
    let inv12 = plan.inv[1][2];
    let inv12_wp = plan.inv_wp[1][2];

    let qa = [plan.q[3], plan.q[4], plan.q[5], plan.q[6]];
    let out_refs: [&mut [u32]; 4] = [aux0, aux1, aux2, aux3];

    for i in 0..len {
        let r0 = p0[i];
        let r1 = p1[i];
        let r2 = p2[i];

        // 3-prime Garner digits (d0, d1, d2)
        let d0 = r0;
        // Q90_0 < Q90_1 so d0 < Q90_1 always
        let diff1 = if r1 >= d0 { r1 - d0 } else { r1 + Q90_1 - d0 };
        let d1 = shoup_mul_scalar(diff1, inv01, inv01_wp, Q90_1);

        let d0_m2 = if d0 >= Q90_2 { d0 - Q90_2 } else { d0 };
        let diff2a = if r2 >= d0_m2 { r2 - d0_m2 } else { r2 + Q90_2 - d0_m2 };
        let t2 = shoup_mul_scalar(diff2a, inv02, inv02_wp, Q90_2);
        let d1_m2 = if d1 >= Q90_2 { d1 - Q90_2 } else { d1 };
        let diff2b = if t2 >= d1_m2 { t2 - d1_m2 } else { t2 + Q90_2 - d1_m2 };
        let d2 = shoup_mul_scalar(diff2b, inv12, inv12_wp, Q90_2);

        let x = (d0 as u128) + (d1 as u128) * (Q90_0 as u128) + (d2 as u128) * Q90_01;
        let is_neg = x > Q90_HALF;

        for a in 0..4 {
            let qp = qa[a];
            let mut v = if d0 >= qp { d0 - qp } else { d0 };
            v += shoup_mul_scalar(d1, plan.q0_mod_aux[a], plan.q0_mod_aux_wp[a], qp);
            if v >= qp {
                v -= qp;
            }
            v += shoup_mul_scalar(d2, plan.q01_mod_aux[a], plan.q01_mod_aux_wp[a], qp);
            if v >= qp {
                v -= qp;
            }
            if is_neg {
                let c90 = plan.q90_mod_aux[a];
                v = if v >= c90 { v - c90 } else { v + qp - c90 };
            }
            out_refs[a][i] = v;
        }
    }
}

/// Exact division-free 7-prime Garner CRT + BFV scaling `round((t / Q90) * val) mod Q90_LIMBS`
/// over exact disjoint slices (`0-ULP` match with `GoldenHE128.js::reconstruct7AndScaleBfv90`).
fn reconstruct7_and_scale_slice(
    res7: [&[u32]; 7],
    out0: &mut [u32],
    out1: &mut [u32],
    out2: &mut [u32],
    t_mod: u32,
    plan: &HeCrt7Plan,
) {
    let len = out0.len();
    let q = plan.q;
    let t_mod_l = [t_mod % q[0], t_mod % q[1], t_mod % q[2]];
    let t_shoup = [
        shoup_precomp(t_mod_l[0], q[0]),
        shoup_precomp(t_mod_l[1], q[1]),
        shoup_precomp(t_mod_l[2], q[2]),
    ];
    let t128 = t_mod as u128;

    let mut i = 0usize;
    while i + 4 <= len {
        // Compute 7 Garner digits across 4 coefficients in parallel (`Simd<u32, 4>`)
        let mut dv: [Simd<u32, 4>; 7] = [
            Simd::from_slice(&res7[0][i..i + 4]),
            Simd::from_slice(&res7[1][i..i + 4]),
            Simd::from_slice(&res7[2][i..i + 4]),
            Simd::from_slice(&res7[3][i..i + 4]),
            Simd::from_slice(&res7[4][i..i + 4]),
            Simd::from_slice(&res7[5][i..i + 4]),
            Simd::from_slice(&res7[6][i..i + 4]),
        ];
        for r in 0..7 {
            let dr = dv[r];
            for c in (r + 1)..7 {
                let pc = Simd::<u32, 4>::splat(q[c]);
                let dr_m = dr.simd_ge(pc).select(dr - pc, dr);
                let dc = dv[c];
                let diff = dc.simd_ge(dr_m).select(dc - dr_m, dc + pc - dr_m);
                dv[c] = shoup_mul_simd::<4>(
                    diff,
                    Simd::splat(plan.inv[r][c]),
                    Simd::splat(plan.inv_wp[r][c]),
                    pc,
                );
            }
        }

        // Pure 30-bit SIMD reduction of U = d3 + d4*q3 + d5*q34 + d6*q345 modulo Q0, Q1, Q2
        let mut u_mod_lanes = [[0u32; 4]; 3];
        for l in 0..3 {
            let ql = Simd::<u32, 4>::splat(q[l]);
            let mut u_l = dv[3].simd_ge(ql).select(dv[3] - ql, dv[3]);
            u_l += shoup_mul_simd::<4>(dv[4], Simd::splat(plan.q3_mod_l[l]), Simd::splat(plan.q3_mod_l_wp[l]), ql);
            u_l = u_l.simd_ge(ql).select(u_l - ql, u_l);
            u_l += shoup_mul_simd::<4>(dv[5], Simd::splat(plan.q34_mod_l[l]), Simd::splat(plan.q34_mod_l_wp[l]), ql);
            u_l = u_l.simd_ge(ql).select(u_l - ql, u_l);
            u_l += shoup_mul_simd::<4>(dv[6], Simd::splat(plan.q345_mod_l[l]), Simd::splat(plan.q345_mod_l_wp[l]), ql);
            u_l = u_l.simd_ge(ql).select(u_l - ql, u_l);
            u_mod_lanes[l] = u_l.to_array();
        }

        let d0a = dv[0].to_array();
        let d1a = dv[1].to_array();
        let d2a = dv[2].to_array();
        let d3a = dv[3].to_array();
        let d4a = dv[4].to_array();
        let d5a = dv[5].to_array();
        let d6a = dv[6].to_array();

        for lane in 0..4 {
            let low_l = (d0a[lane] as u128)
                + (d1a[lane] as u128) * (Q90_0 as u128)
                + (d2a[lane] as u128) * Q90_01;
            let u_val = (d3a[lane] as u128)
                + (d4a[lane] as u128) * plan.q3
                + (d5a[lane] as u128) * plan.q34
                + (d6a[lane] as u128) * plan.q345;
            let is_neg = u_val > plan.m_aux_half || (u_val == plan.m_aux_half && low_l > Q90_HALF);

            let idx = i + lane;
            if !is_neg {
                let q_rem = div_q90_u128(t128 * low_l + Q90_HALF);
                let out_targets: [&mut u32; 3] = [&mut out0[idx], &mut out1[idx], &mut out2[idx]];
                for l in 0..3 {
                    let ql = q[l];
                    let tu = shoup_mul_scalar(u_mod_lanes[l][lane], t_mod_l[l], t_shoup[l], ql);
                    let qr = if q_rem >= ql { q_rem % ql } else { q_rem };
                    let s = tu + qr;
                    *out_targets[l] = if s >= ql { s - ql } else { s };
                }
            } else {
                let l_nonzero = low_l != 0;
                let q_rem = if l_nonzero {
                    div_q90_u128(t128 * (Q90 - low_l) + Q90_HALF)
                } else {
                    0
                };
                let out_targets: [&mut u32; 3] = [&mut out0[idx], &mut out1[idx], &mut out2[idx]];
                for l in 0..3 {
                    let ql = q[l];
                    let ul = u_mod_lanes[l][lane];
                    let ma = plan.m_aux_mod_l[l];
                    let mut vl = if ma >= ul { ma - ul } else { ma + ql - ul };
                    if l_nonzero {
                        vl = if vl == 0 { ql - 1 } else { vl - 1 };
                    }
                    let tv = shoup_mul_scalar(vl, t_mod_l[l], t_shoup[l], ql);
                    let qr = if q_rem >= ql { q_rem % ql } else { q_rem };
                    let mut mag = tv + qr;
                    if mag >= ql {
                        mag -= ql;
                    }
                    *out_targets[l] = if mag == 0 { 0 } else { ql - mag };
                }
            }
        }
        i += 4;
    }

    // Scalar tail (if len is not a multiple of 4)
    while i < len {
        let mut d = [
            res7[0][i], res7[1][i], res7[2][i], res7[3][i], res7[4][i], res7[5][i], res7[6][i],
        ];
        for r in 0..7 {
            let dr = d[r];
            for c in (r + 1)..7 {
                let pc = q[c];
                let dr_m = if dr >= pc { dr - pc } else { dr };
                let diff = if d[c] >= dr_m { d[c] - dr_m } else { d[c] + pc - dr_m };
                d[c] = shoup_mul_scalar(diff, plan.inv[r][c], plan.inv_wp[r][c], pc);
            }
        }
        let low_l = (d[0] as u128) + (d[1] as u128) * (Q90_0 as u128) + (d[2] as u128) * Q90_01;
        let u_val = (d[3] as u128)
            + (d[4] as u128) * plan.q3
            + (d[5] as u128) * plan.q34
            + (d[6] as u128) * plan.q345;
        let is_neg = u_val > plan.m_aux_half || (u_val == plan.m_aux_half && low_l > Q90_HALF);
        let out_targets: [&mut u32; 3] = [&mut out0[i], &mut out1[i], &mut out2[i]];
        for l in 0..3 {
            let ql = q[l];
            let mut ul = if d[3] >= ql { d[3] - ql } else { d[3] };
            ul += shoup_mul_scalar(d[4], plan.q3_mod_l[l], plan.q3_mod_l_wp[l], ql);
            if ul >= ql { ul -= ql; }
            ul += shoup_mul_scalar(d[5], plan.q34_mod_l[l], plan.q34_mod_l_wp[l], ql);
            if ul >= ql { ul -= ql; }
            ul += shoup_mul_scalar(d[6], plan.q345_mod_l[l], plan.q345_mod_l_wp[l], ql);
            if ul >= ql { ul -= ql; }
            if !is_neg {
                let q_rem = div_q90_u128(t128 * low_l + Q90_HALF);
                let tu = shoup_mul_scalar(ul, t_mod_l[l], t_shoup[l], ql);
                let qr = if q_rem >= ql { q_rem % ql } else { q_rem };
                let s = tu + qr;
                *out_targets[l] = if s >= ql { s - ql } else { s };
            } else {
                let l_nonzero = low_l != 0;
                let q_rem = if l_nonzero {
                    div_q90_u128(t128 * (Q90 - low_l) + Q90_HALF)
                } else {
                    0
                };
                let ma = plan.m_aux_mod_l[l];
                let mut vl = if ma >= ul { ma - ul } else { ma + ql - ul };
                if l_nonzero {
                    vl = if vl == 0 { ql - 1 } else { vl - 1 };
                }
                let tv = shoup_mul_scalar(vl, t_mod_l[l], t_shoup[l], ql);
                let qr = if q_rem >= ql { q_rem % ql } else { q_rem };
                let mut mag = tv + qr;
                if mag >= ql { mag -= ql; }
                *out_targets[l] = if mag == 0 { 0 } else { ql - mag };
            }
        }
        i += 1;
    }
}

/// SIMD RNS-6 15-bit balanced limb-split decomposition matching `GoldenHE128.js::decomposeRns3LimbSplit6`.
fn decompose_rns3_limb_split6_simd(
    limb0: &[u32],
    limb1: &[u32],
    limb2: &[u32],
    digits_out: &mut [i32],
    n: usize,
) {
    let limbs = [limb0, limb1, limb2];
    let qs = [Q90_0, Q90_1, Q90_2];
    let mask15 = Simd::<i32, 4>::splat(0x7FFF);
    let c16384 = Simd::<i32, 4>::splat(16384);
    let c32768 = Simd::<i32, 4>::splat(32768);
    let sh15 = Simd::<i32, 4>::splat(15);

    for l in 0..3 {
        let q = qs[l];
        let half_q = q >> 1;
        let q_i = Simd::<i32, 4>::splat(q as i32);
        let hq_u = Simd::<u32, 4>::splat(half_q);
        let src = limbs[l];
        let lo_off = (l * 2) * n;
        let hi_off = (l * 2 + 1) * n;
        let mut i = 0usize;
        while i + 4 <= n {
            let r = Simd::<u32, 4>::from_slice(&src[i..i + 4]);
            let r_i: Simd<i32, 4> = r.cast();
            let s = r.simd_gt(hq_u).select(r_i - q_i, r_i);
            let u = s & mask15;
            let d_lo = u.simd_ge(c16384).select(u - c32768, u);
            let d_hi = (s - d_lo) >> sh15;
            d_lo.copy_to_slice(&mut digits_out[lo_off + i..lo_off + i + 4]);
            d_hi.copy_to_slice(&mut digits_out[hi_off + i..hi_off + i + 4]);
            i += 4;
        }
    }
}

/// Converts signed `i32` digit polynomial into unsigned `[0, q)` residues in SIMD.
#[inline]
fn signed_digit_to_mod_q_simd<const LANES: usize>(src: &[i32], dst: &mut [u32], q: u32)
where
    LaneCount<LANES>: SupportedLaneCount,
{
    let n = src.len();
    let zero = Simd::<i32, LANES>::splat(0);
    let q_i = Simd::<i32, LANES>::splat(q as i32);
    let mut i = 0usize;
    while i + LANES <= n {
        let v = Simd::<i32, LANES>::from_slice(&src[i..i + LANES]);
        let adj = v.simd_lt(zero).select(v + q_i, v);
        let out_u: Simd<u32, LANES> = adj.cast();
        out_u.copy_to_slice(&mut dst[i..i + LANES]);
        i += LANES;
    }
}

/// Pointwise SIMD BFV tensor component (`t_idx = 0: bA*bB`, `1: aA*bB + bA*aB`, `2: aA*aB`).
#[inline]
fn bfv_tensor_component_simd<const LANES: usize>(
    t_idx: usize,
    ha_a: &[u32],
    hb_a: &[u32],
    ha_b: &[u32],
    hb_b: &[u32],
    out: &mut [u32],
    q: u32,
    mu: u64,
) where
    LaneCount<LANES>: SupportedLaneCount,
{
    let n = out.len();
    let q_vec = Simd::<u32, LANES>::splat(q);
    let mut i = 0usize;
    match t_idx {
        0 => {
            while i < n {
                let va = Simd::<u32, LANES>::from_slice(&hb_a[i..i + LANES]);
                let vb = Simd::<u32, LANES>::from_slice(&hb_b[i..i + LANES]);
                mul_mod_simd_general::<LANES>(va, vb, q, mu).copy_to_slice(&mut out[i..i + LANES]);
                i += LANES;
            }
        }
        1 => {
            while i < n {
                let aa = Simd::<u32, LANES>::from_slice(&ha_a[i..i + LANES]);
                let ba = Simd::<u32, LANES>::from_slice(&hb_a[i..i + LANES]);
                let ab = Simd::<u32, LANES>::from_slice(&ha_b[i..i + LANES]);
                let bb = Simd::<u32, LANES>::from_slice(&hb_b[i..i + LANES]);
                let p1 = mul_mod_simd_general::<LANES>(aa, bb, q, mu);
                let p2 = mul_mod_simd_general::<LANES>(ba, ab, q, mu);
                let s = p1 + p2;
                s.simd_ge(q_vec).select(s - q_vec, s).copy_to_slice(&mut out[i..i + LANES]);
                i += LANES;
            }
        }
        _ => {
            while i < n {
                let va = Simd::<u32, LANES>::from_slice(&ha_a[i..i + LANES]);
                let vb = Simd::<u32, LANES>::from_slice(&ha_b[i..i + LANES]);
                mul_mod_simd_general::<LANES>(va, vb, q, mu).copy_to_slice(&mut out[i..i + LANES]);
                i += LANES;
            }
        }
    }
}

/// Accumulates the 6-digit NTT-domain key-switching dot product for one `(limb, A/B)` component.
#[inline]
fn ksk_dot6_simd<const LANES: usize>(
    d_hat_6n: &[u32],
    ksk_6n: &[u32],
    acc_out: &mut [u32],
    n: usize,
    q: u32,
    mu: u64,
) where
    LaneCount<LANES>: SupportedLaneCount,
{
    let q_vec = Simd::<u32, LANES>::splat(q);
    // Digit 0 initializes acc_out directly (no zero-fill pass needed)
    let mut i = 0usize;
    while i < n {
        let dh = Simd::<u32, LANES>::from_slice(&d_hat_6n[i..i + LANES]);
        let kh = Simd::<u32, LANES>::from_slice(&ksk_6n[i..i + LANES]);
        mul_mod_simd_general::<LANES>(dh, kh, q, mu).copy_to_slice(&mut acc_out[i..i + LANES]);
        i += LANES;
    }
    for d in 1..6 {
        let d_sl = &d_hat_6n[d * n..(d + 1) * n];
        let k_sl = &ksk_6n[d * n..(d + 1) * n];
        let mut j = 0usize;
        while j < n {
            let acc = Simd::<u32, LANES>::from_slice(&acc_out[j..j + LANES]);
            let dh = Simd::<u32, LANES>::from_slice(&d_sl[j..j + LANES]);
            let kh = Simd::<u32, LANES>::from_slice(&k_sl[j..j + LANES]);
            let s = acc + mul_mod_simd_general::<LANES>(dh, kh, q, mu);
            s.simd_ge(q_vec).select(s - q_vec, s).copy_to_slice(&mut acc_out[j..j + LANES]);
            j += LANES;
        }
    }
}

/// Negacyclic Galois automorphism `X -> X^g (mod X^N + 1)` matching `GoldenHE128.js::applyGaloisPolyP`.
#[inline]
fn apply_galois_poly_p(poly: &[u32], out: &mut [u32], g_elem: u32, p: u32) {
    let n = poly.len();
    let two_n_mask = (n << 1) - 1;
    let g_mod = (g_elem as usize) & two_n_mask;
    let mut r = 0usize;
    for i in 0..n {
        let v = poly[i];
        if r < n {
            out[r] = v;
        } else {
            out[r - n] = if v == 0 { 0 } else { p - v };
        }
        r = (r + g_mod) & two_n_mask;
    }
}

#[inline]
fn poly_add_mod_simd<const LANES: usize>(a: &[u32], b: &[u32], out: &mut [u32], q: u32)
where
    LaneCount<LANES>: SupportedLaneCount,
{
    let n = out.len();
    let q_vec = Simd::<u32, LANES>::splat(q);
    let mut i = 0usize;
    while i < n {
        let va = Simd::<u32, LANES>::from_slice(&a[i..i + LANES]);
        let vb = Simd::<u32, LANES>::from_slice(&b[i..i + LANES]);
        let s = va + vb;
        s.simd_ge(q_vec).select(s - q_vec, s).copy_to_slice(&mut out[i..i + LANES]);
        i += LANES;
    }
}

#[inline]
fn poly_sub_mod_simd<const LANES: usize>(a: &[u32], b: &[u32], out: &mut [u32], q: u32)
where
    LaneCount<LANES>: SupportedLaneCount,
{
    let n = out.len();
    let q_vec = Simd::<u32, LANES>::splat(q);
    let mut i = 0usize;
    while i < n {
        let va = Simd::<u32, LANES>::from_slice(&a[i..i + LANES]);
        let vb = Simd::<u32, LANES>::from_slice(&b[i..i + LANES]);
        va.simd_ge(vb).select(va - vb, va + q_vec - vb).copy_to_slice(&mut out[i..i + LANES]);
        i += LANES;
    }
}

#[inline]
fn poly_neg_mod_simd<const LANES: usize>(a: &[u32], out: &mut [u32], q: u32)
where
    LaneCount<LANES>: SupportedLaneCount,
{
    let n = out.len();
    let zero = Simd::<u32, LANES>::splat(0);
    let q_vec = Simd::<u32, LANES>::splat(q);
    let mut i = 0usize;
    while i < n {
        let va = Simd::<u32, LANES>::from_slice(&a[i..i + LANES]);
        va.simd_gt(zero).select(q_vec - va, zero).copy_to_slice(&mut out[i..i + LANES]);
        i += LANES;
    }
}

// ============================================================================
// 3. Multi-Core (`std`) Zero-Allocation Workspace & Parallel FHE Dispatch
// ============================================================================

#[cfg(feature = "std")]
mod std_impl {
    use super::*;
    use crate::pool::global_pool;
    use std::sync::{Mutex, OnceLock};

    struct HeWorkspace {
        aux4: Vec<u32>,     // 16 * 8192
        hat_in: Vec<u32>,   // 28 * 8192
        tmp_poly: Vec<u32>, // 21 * 8192
        c_res7: Vec<u32>,   // 21 * 8192
        c_scaled: Vec<u32>, // 9 * 8192
        digits: Vec<i32>,   // 6 * 8192
        d_hat: Vec<u32>,    // 18 * 8192
    }

    impl HeWorkspace {
        fn new() -> Self {
            Self {
                aux4: vec![0u32; 16 * 8192],
                hat_in: vec![0u32; 28 * 8192],
                tmp_poly: vec![0u32; 21 * 8192],
                c_res7: vec![0u32; 21 * 8192],
                c_scaled: vec![0u32; 9 * 8192],
                digits: vec![0i32; 6 * 8192],
                d_hat: vec![0u32; 18 * 8192],
            }
        }
    }

    static HE_WS: OnceLock<Mutex<HeWorkspace>> = OnceLock::new();

    /// Full multi-core P-core + `core::simd` BFV `Mul + RNS-6 Relin` for `N = 4096` or `N = 8192`.
    pub fn he_bfv_mul_rns6_full(
        ct_a: &[u32],
        ct_b: &[u32],
        rlk6: &[u32],
        ct_out: &mut [u32],
        n: usize,
        t_mod: u32,
    ) {
        debug_assert!((n == 4096 || n == 8192) && ct_a.len() >= 6 * n && ct_b.len() >= 6 * n && rlk6.len() >= 36 * n && ct_out.len() >= 6 * n);
        let plan = crt_plan_for_n(n);
        let pool = global_pool();
        let mut ws_guard = HE_WS.get_or_init(|| Mutex::new(HeWorkspace::new())).lock().unwrap();
        let ws: &mut HeWorkspace = &mut *ws_guard;

        let ct_a_ptr = ct_a.as_ptr() as usize;
        let ct_b_ptr = ct_b.as_ptr() as usize;
        let rlk_ptr = rlk6.as_ptr() as usize;
        let out_ptr = ct_out.as_mut_ptr() as usize;

        let aux4_ptr = ws.aux4.as_mut_ptr() as usize;
        let hat_in_ptr = ws.hat_in.as_mut_ptr() as usize;
        let tmp_ptr = ws.tmp_poly.as_mut_ptr() as usize;
        let cres7_ptr = ws.c_res7.as_mut_ptr() as usize;
        let cscaled_ptr = ws.c_scaled.as_mut_ptr() as usize;
        let digits_ptr = ws.digits.as_mut_ptr() as usize;
        let dhat_ptr = ws.d_hat.as_mut_ptr() as usize;

        // Phase 1: 3-to-7 exact base extension (4 polys x 4 chunks = 16 parallel tasks)
        let chunk = n / 4;
        pool.parallel_for(16, |task| {
            let k = task / 4;
            let ch = task % 4;
            let start = ch * chunk;
            let base_src = match k {
                0 => ct_a_ptr,
                1 => ct_a_ptr + 3 * n * 4,
                2 => ct_b_ptr,
                _ => ct_b_ptr + 3 * n * 4,
            };
            unsafe {
                let p0 = core::slice::from_raw_parts((base_src as *const u32).add(0 + start), chunk);
                let p1 = core::slice::from_raw_parts((base_src as *const u32).add(n + start), chunk);
                let p2 = core::slice::from_raw_parts((base_src as *const u32).add(2 * n + start), chunk);
                let base_aux = (aux4_ptr as *mut u32).add(k * 4 * n);
                let a0 = core::slice::from_raw_parts_mut(base_aux.add(0 + start), chunk);
                let a1 = core::slice::from_raw_parts_mut(base_aux.add(n + start), chunk);
                let a2 = core::slice::from_raw_parts_mut(base_aux.add(2 * n + start), chunk);
                let a3 = core::slice::from_raw_parts_mut(base_aux.add(3 * n + start), chunk);
                lift_rns3_to_aux4_slice(p0, p1, p2, a0, a1, a2, a3, plan);
            }
        });

        // Phase 2a: 28 parallel cached-plan forward NTTs (4 polys x 7 primes)
        pool.parallel_for(28, |job| {
            let k = job / 7;
            let pi = job % 7;
            unsafe {
                let src = if pi < 3 {
                    let base = match k {
                        0 => ct_a_ptr,
                        1 => ct_a_ptr + 3 * n * 4,
                        2 => ct_b_ptr,
                        _ => ct_b_ptr + 3 * n * 4,
                    };
                    core::slice::from_raw_parts((base as *const u32).add(pi * n), n)
                } else {
                    core::slice::from_raw_parts((aux4_ptr as *const u32).add((k * 4 + (pi - 3)) * n), n)
                };
                let dst = core::slice::from_raw_parts_mut((hat_in_ptr as *mut u32).add(job * n), n);
                he_ntt_forward_cached_simd::<DEFAULT_U32_LANES>(src, dst, n, pi);
            }
        });

        // Phase 2b: 21 parallel fused BFV tensor + cached-plan inverse NTTs (7 primes x 3 outputs)
        pool.parallel_for(21, |job| {
            let pi = job / 3;
            let t_idx = job % 3;
            let q = plan.q[pi];
            let mu = plan.mu[pi];
            unsafe {
                let ha_a = core::slice::from_raw_parts((hat_in_ptr as *const u32).add((0 * 7 + pi) * n), n);
                let hb_a = core::slice::from_raw_parts((hat_in_ptr as *const u32).add((1 * 7 + pi) * n), n);
                let ha_b = core::slice::from_raw_parts((hat_in_ptr as *const u32).add((2 * 7 + pi) * n), n);
                let hb_b = core::slice::from_raw_parts((hat_in_ptr as *const u32).add((3 * 7 + pi) * n), n);
                let tmp = core::slice::from_raw_parts_mut((tmp_ptr as *mut u32).add(job * n), n);
                bfv_tensor_component_simd::<DEFAULT_U32_LANES>(t_idx, ha_a, hb_a, ha_b, hb_b, tmp, q, mu);
                let dst = core::slice::from_raw_parts_mut((cres7_ptr as *mut u32).add((t_idx * 7 + pi) * n), n);
                he_ntt_inverse_cached_simd::<DEFAULT_U32_LANES>(tmp, dst, n, pi);
            }
        });

        // Phase 3: 7-prime exact division-free Garner CRT + BFV scaling (3 polys x 4 chunks = 12 tasks = 2 waves on 6 P-cores)
        pool.parallel_for(12, |task| {
            let t_idx = task / 4;
            let ch = task % 4;
            let start = ch * chunk;
            unsafe {
                let base_in = (cres7_ptr as *const u32).add(t_idx * 7 * n + start);
                let res7 = [
                    core::slice::from_raw_parts(base_in.add(0 * n), chunk),
                    core::slice::from_raw_parts(base_in.add(1 * n), chunk),
                    core::slice::from_raw_parts(base_in.add(2 * n), chunk),
                    core::slice::from_raw_parts(base_in.add(3 * n), chunk),
                    core::slice::from_raw_parts(base_in.add(4 * n), chunk),
                    core::slice::from_raw_parts(base_in.add(5 * n), chunk),
                    core::slice::from_raw_parts(base_in.add(6 * n), chunk),
                ];
                let base_out = (cscaled_ptr as *mut u32).add(t_idx * 3 * n + start);
                let o0 = core::slice::from_raw_parts_mut(base_out.add(0), chunk);
                let o1 = core::slice::from_raw_parts_mut(base_out.add(n), chunk);
                let o2 = core::slice::from_raw_parts_mut(base_out.add(2 * n), chunk);
                reconstruct7_and_scale_slice(res7, o0, o1, o2, t_mod, plan);
            }
        });

        // Phase 4a: RNS-6 limb-split decomposition of c2 -> 6 signed digits, then 18 parallel forward NTTs (3 exact waves on 6 P-cores)
        {
            let c2_l0 = &ws.c_scaled[6 * n..7 * n];
            let c2_l1 = &ws.c_scaled[7 * n..8 * n];
            let c2_l2 = &ws.c_scaled[8 * n..9 * n];
            decompose_rns3_limb_split6_simd(c2_l0, c2_l1, c2_l2, &mut ws.digits[..6 * n], n);
        }

        pool.parallel_for(18, |job| {
            let l = job / 6;
            let d = job % 6;
            let ql = plan.q[l];
            unsafe {
                let dig = core::slice::from_raw_parts((digits_ptr as *const i32).add(d * n), n);
                let tmp = core::slice::from_raw_parts_mut((tmp_ptr as *mut u32).add(job * n), n);
                signed_digit_to_mod_q_simd::<DEFAULT_U32_LANES>(dig, tmp, ql);
                let dst = core::slice::from_raw_parts_mut((dhat_ptr as *mut u32).add(job * n), n);
                he_ntt_forward_cached_simd::<DEFAULT_U32_LANES>(tmp, dst, n, l);
            }
        });

        // Phase 4b: 6 parallel fused key-switch dot6 + inverse NTT + final add (1 exact wave on 6 P-cores)
        pool.parallel_for(6, |job| {
            let l = job / 2;
            let ab = job % 2; // 0 => a = c1 + sumA, 1 => b = c0 + sumB
            let ql = plan.q[l];
            let mu = plan.mu[l];
            unsafe {
                let d_hat_l = core::slice::from_raw_parts((dhat_ptr as *const u32).add(l * 6 * n), 6 * n);
                let ksk_l = core::slice::from_raw_parts((rlk_ptr as *const u32).add((ab * 18 + l * 6) * n), 6 * n);
                let acc = core::slice::from_raw_parts_mut((tmp_ptr as *mut u32).add(job * n), n);
                ksk_dot6_simd::<DEFAULT_U32_LANES>(d_hat_l, ksk_l, acc, n, ql, mu);
                let sum_ab = core::slice::from_raw_parts_mut((hat_in_ptr as *mut u32).add(job * n), n);
                he_ntt_inverse_cached_simd::<DEFAULT_U32_LANES>(acc, sum_ab, n, l);

                // ab == 0 -> add c1[l] (`c_scaled[(1*3 + l)*n..]`); ab == 1 -> add c0[l] (`c_scaled[l*n..]`)
                let base_c = if ab == 0 { (3 + l) * n } else { l * n };
                let c_base = core::slice::from_raw_parts((cscaled_ptr as *const u32).add(base_c), n);
                let dst = core::slice::from_raw_parts_mut((out_ptr as *mut u32).add((ab * 3 + l) * n), n);
                poly_add_mod_simd::<DEFAULT_U32_LANES>(c_base, sum_ab, dst, ql);
            }
        });
    }

    /// Full multi-core P-core + `core::simd` Galois rotation + RNS-6 key-switching (`N = 4096` or `8192`).
    pub fn he_galois_rns6_full(
        ct_in: &[u32],
        gsk6: &[u32],
        ct_out: &mut [u32],
        n: usize,
        g_elem: u32,
    ) {
        debug_assert!((n == 4096 || n == 8192) && ct_in.len() >= 6 * n && gsk6.len() >= 36 * n && ct_out.len() >= 6 * n);
        let plan = crt_plan_for_n(n);
        let pool = global_pool();
        let mut ws_guard = HE_WS.get_or_init(|| Mutex::new(HeWorkspace::new())).lock().unwrap();
        let ws: &mut HeWorkspace = &mut *ws_guard;

        let in_ptr = ct_in.as_ptr() as usize;
        let gsk_ptr = gsk6.as_ptr() as usize;
        let out_ptr = ct_out.as_mut_ptr() as usize;
        let rot_ptr = ws.c_scaled.as_mut_ptr() as usize; // 6 * n: [aRot(3), bRot(3)]
        let digits_ptr = ws.digits.as_mut_ptr() as usize;
        let tmp_ptr = ws.tmp_poly.as_mut_ptr() as usize;
        let dhat_ptr = ws.d_hat.as_mut_ptr() as usize;
        let hat_in_ptr = ws.hat_in.as_mut_ptr() as usize;

        // Phase 1: 6 parallel Galois automorphisms (`aRot[0..3]`, `bRot[0..3]`)
        pool.parallel_for(6, |job| {
            let l = job % 3;
            let ql = plan.q[l];
            unsafe {
                let src = core::slice::from_raw_parts((in_ptr as *const u32).add(job * n), n);
                let dst = core::slice::from_raw_parts_mut((rot_ptr as *mut u32).add(job * n), n);
                apply_galois_poly_p(src, dst, g_elem, ql);
            }
        });

        // Phase 2: Decompose `aRot` into 6 RNS-6 signed digits -> 18 parallel forward NTTs (3 exact waves on 6 P-cores)
        {
            let a0 = &ws.c_scaled[0..n];
            let a1 = &ws.c_scaled[n..2 * n];
            let a2 = &ws.c_scaled[2 * n..3 * n];
            decompose_rns3_limb_split6_simd(a0, a1, a2, &mut ws.digits[..6 * n], n);
        }

        pool.parallel_for(18, |job| {
            let l = job / 6;
            let d = job % 6;
            let ql = plan.q[l];
            unsafe {
                let dig = core::slice::from_raw_parts((digits_ptr as *const i32).add(d * n), n);
                let tmp = core::slice::from_raw_parts_mut((tmp_ptr as *mut u32).add(job * n), n);
                signed_digit_to_mod_q_simd::<DEFAULT_U32_LANES>(dig, tmp, ql);
                let dst = core::slice::from_raw_parts_mut((dhat_ptr as *mut u32).add(job * n), n);
                he_ntt_forward_cached_simd::<DEFAULT_U32_LANES>(tmp, dst, n, l);
            }
        });

        // Phase 3: 6 parallel fused key-switch dot6 + inverse NTT + final neg/sub (`a = -sumA`, `b = bRot - sumB`)
        pool.parallel_for(6, |job| {
            let l = job / 2;
            let ab = job % 2;
            let ql = plan.q[l];
            let mu = plan.mu[l];
            unsafe {
                let d_hat_l = core::slice::from_raw_parts((dhat_ptr as *const u32).add(l * 6 * n), 6 * n);
                let ksk_l = core::slice::from_raw_parts((gsk_ptr as *const u32).add((ab * 18 + l * 6) * n), 6 * n);
                let acc = core::slice::from_raw_parts_mut((tmp_ptr as *mut u32).add(job * n), n);
                ksk_dot6_simd::<DEFAULT_U32_LANES>(d_hat_l, ksk_l, acc, n, ql, mu);
                let sum_ab = core::slice::from_raw_parts_mut((hat_in_ptr as *mut u32).add(job * n), n);
                he_ntt_inverse_cached_simd::<DEFAULT_U32_LANES>(acc, sum_ab, n, l);

                let dst = core::slice::from_raw_parts_mut((out_ptr as *mut u32).add((ab * 3 + l) * n), n);
                if ab == 0 {
                    poly_neg_mod_simd::<DEFAULT_U32_LANES>(sum_ab, dst, ql);
                } else {
                    let b_rot = core::slice::from_raw_parts((rot_ptr as *const u32).add((3 + l) * n), n);
                    poly_sub_mod_simd::<DEFAULT_U32_LANES>(b_rot, sum_ab, dst, ql);
                }
            }
        });
    }
}

// ============================================================================
// 4. `#![no_std]` (WASM `simd128`) Static-BSS Workspace & Single-Core Dispatch
// ============================================================================

#[cfg(not(feature = "std"))]
mod nostd_impl {
    use super::*;

    struct WasmHeWorkspace {
        aux4: [u32; 16 * 8192],
        c_res7: [u32; 21 * 8192],
        c_scaled: [u32; 9 * 8192],
        digits: [i32; 6 * 8192],
        ha_a: [u32; 8192],
        hb_a: [u32; 8192],
        ha_b: [u32; 8192],
        hb_b: [u32; 8192],
        tmp_a: [u32; 8192],
        tmp_b: [u32; 8192],
        d_hat_l: [u32; 6 * 8192],
    }

    // Zero-initialized static BSS: occupies 0 bytes inside `numerak_cpu_simd.wasm`.
    static mut WASM_HE_WS: WasmHeWorkspace = WasmHeWorkspace {
        aux4: [0; 16 * 8192],
        c_res7: [0; 21 * 8192],
        c_scaled: [0; 9 * 8192],
        digits: [0; 6 * 8192],
        ha_a: [0; 8192],
        hb_a: [0; 8192],
        ha_b: [0; 8192],
        hb_b: [0; 8192],
        tmp_a: [0; 8192],
        tmp_b: [0; 8192],
        d_hat_l: [0; 6 * 8192],
    };

    pub fn he_bfv_mul_rns6_full(
        ct_a: &[u32],
        ct_b: &[u32],
        rlk6: &[u32],
        ct_out: &mut [u32],
        n: usize,
        t_mod: u32,
    ) {
        let plan = crt_plan_for_n(n);
        let ws = unsafe { &mut *core::ptr::addr_of_mut!(WASM_HE_WS) };

        // Step 1: 3-to-7 base extension for all 4 input polynomials
        let inputs: [(&[u32], &[u32], &[u32]); 4] = [
            (&ct_a[0..n], &ct_a[n..2 * n], &ct_a[2 * n..3 * n]),
            (&ct_a[3 * n..4 * n], &ct_a[4 * n..5 * n], &ct_a[5 * n..6 * n]),
            (&ct_b[0..n], &ct_b[n..2 * n], &ct_b[2 * n..3 * n]),
            (&ct_b[3 * n..4 * n], &ct_b[4 * n..5 * n], &ct_b[5 * n..6 * n]),
        ];
        for (k, (p0, p1, p2)) in inputs.iter().enumerate() {
            let base = k * 4 * n;
            let (s0, rest) = ws.aux4[base..base + 4 * n].split_at_mut(n);
            let (s1, rest) = rest.split_at_mut(n);
            let (s2, s3) = rest.split_at_mut(n);
            lift_rns3_to_aux4_slice(p0, p1, p2, s0, s1, s2, s3, plan);
        }

        // Step 2: Prime-by-prime cached-plan NTT + BFV tensor + INTT (optimal L1 locality)
        for pi in 0..7 {
            let q = plan.q[pi];
            let mu = plan.mu[pi];
            let (sa_a, sb_a, sa_b, sb_b) = if pi < 3 {
                (
                    &ct_a[pi * n..(pi + 1) * n],
                    &ct_a[(3 + pi) * n..(4 + pi) * n],
                    &ct_b[pi * n..(pi + 1) * n],
                    &ct_b[(3 + pi) * n..(4 + pi) * n],
                )
            } else {
                let a = pi - 3;
                (
                    &ws.aux4[(0 * 4 + a) * n..(0 * 4 + a + 1) * n],
                    &ws.aux4[(1 * 4 + a) * n..(1 * 4 + a + 1) * n],
                    &ws.aux4[(2 * 4 + a) * n..(2 * 4 + a + 1) * n],
                    &ws.aux4[(3 * 4 + a) * n..(3 * 4 + a + 1) * n],
                )
            };
            he_ntt_forward_cached_simd::<DEFAULT_U32_LANES>(sa_a, &mut ws.ha_a[..n], n, pi);
            he_ntt_forward_cached_simd::<DEFAULT_U32_LANES>(sb_a, &mut ws.hb_a[..n], n, pi);
            he_ntt_forward_cached_simd::<DEFAULT_U32_LANES>(sa_b, &mut ws.ha_b[..n], n, pi);
            he_ntt_forward_cached_simd::<DEFAULT_U32_LANES>(sb_b, &mut ws.hb_b[..n], n, pi);

            for t_idx in 0..3 {
                bfv_tensor_component_simd::<DEFAULT_U32_LANES>(
                    t_idx,
                    &ws.ha_a[..n],
                    &ws.hb_a[..n],
                    &ws.ha_b[..n],
                    &ws.hb_b[..n],
                    &mut ws.tmp_a[..n],
                    q,
                    mu,
                );
                let out_off = (t_idx * 7 + pi) * n;
                he_ntt_inverse_cached_simd::<DEFAULT_U32_LANES>(
                    &ws.tmp_a[..n],
                    &mut ws.c_res7[out_off..out_off + n],
                    n,
                    pi,
                );
            }
        }

        // Step 3: 7-prime exact division-free Garner CRT + BFV scaling for c0, c1, c2
        for t_idx in 0..3 {
            let base_in = t_idx * 7 * n;
            let res7 = [
                &ws.c_res7[base_in + 0 * n..base_in + 1 * n],
                &ws.c_res7[base_in + 1 * n..base_in + 2 * n],
                &ws.c_res7[base_in + 2 * n..base_in + 3 * n],
                &ws.c_res7[base_in + 3 * n..base_in + 4 * n],
                &ws.c_res7[base_in + 4 * n..base_in + 5 * n],
                &ws.c_res7[base_in + 5 * n..base_in + 6 * n],
                &ws.c_res7[base_in + 6 * n..base_in + 7 * n],
            ];
            let base_out = t_idx * 3 * n;
            let (o0, rest) = ws.c_scaled[base_out..base_out + 3 * n].split_at_mut(n);
            let (o1, o2) = rest.split_at_mut(n);
            reconstruct7_and_scale_slice(res7, o0, o1, o2, t_mod, plan);
        }

        // Step 4: RNS-6 limb-split decomposition of c2 + limb-by-limb key-switching
        decompose_rns3_limb_split6_simd(
            &ws.c_scaled[6 * n..7 * n],
            &ws.c_scaled[7 * n..8 * n],
            &ws.c_scaled[8 * n..9 * n],
            &mut ws.digits[..6 * n],
            n,
        );

        for l in 0..3 {
            let ql = plan.q[l];
            let mu = plan.mu[l];
            for d in 0..6 {
                signed_digit_to_mod_q_simd::<DEFAULT_U32_LANES>(
                    &ws.digits[d * n..(d + 1) * n],
                    &mut ws.tmp_a[..n],
                    ql,
                );
                he_ntt_forward_cached_simd::<DEFAULT_U32_LANES>(
                    &ws.tmp_a[..n],
                    &mut ws.d_hat_l[d * n..(d + 1) * n],
                    n,
                    l,
                );
            }
            // A component: ct_out.a[l] = c1[l] + sumA[l]
            ksk_dot6_simd::<DEFAULT_U32_LANES>(
                &ws.d_hat_l[..6 * n],
                &rlk6[l * 6 * n..(l + 1) * 6 * n],
                &mut ws.tmp_a[..n],
                n,
                ql,
                mu,
            );
            he_ntt_inverse_cached_simd::<DEFAULT_U32_LANES>(&ws.tmp_a[..n], &mut ws.tmp_b[..n], n, l);
            poly_add_mod_simd::<DEFAULT_U32_LANES>(
                &ws.c_scaled[(3 + l) * n..(4 + l) * n],
                &ws.tmp_b[..n],
                &mut ct_out[l * n..(l + 1) * n],
                ql,
            );

            // B component: ct_out.b[l] = c0[l] + sumB[l]
            ksk_dot6_simd::<DEFAULT_U32_LANES>(
                &ws.d_hat_l[..6 * n],
                &rlk6[(18 + l * 6) * n..(18 + (l + 1) * 6) * n],
                &mut ws.tmp_a[..n],
                n,
                ql,
                mu,
            );
            he_ntt_inverse_cached_simd::<DEFAULT_U32_LANES>(&ws.tmp_a[..n], &mut ws.tmp_b[..n], n, l);
            poly_add_mod_simd::<DEFAULT_U32_LANES>(
                &ws.c_scaled[l * n..(l + 1) * n],
                &ws.tmp_b[..n],
                &mut ct_out[(3 + l) * n..(4 + l) * n],
                ql,
            );
        }
    }

    pub fn he_galois_rns6_full(
        ct_in: &[u32],
        gsk6: &[u32],
        ct_out: &mut [u32],
        n: usize,
        g_elem: u32,
    ) {
        let plan = crt_plan_for_n(n);
        let ws = unsafe { &mut *core::ptr::addr_of_mut!(WASM_HE_WS) };

        for job in 0..6 {
            let l = job % 3;
            apply_galois_poly_p(
                &ct_in[job * n..(job + 1) * n],
                &mut ws.c_scaled[job * n..(job + 1) * n],
                g_elem,
                plan.q[l],
            );
        }

        decompose_rns3_limb_split6_simd(
            &ws.c_scaled[0..n],
            &ws.c_scaled[n..2 * n],
            &ws.c_scaled[2 * n..3 * n],
            &mut ws.digits[..6 * n],
            n,
        );

        for l in 0..3 {
            let ql = plan.q[l];
            let mu = plan.mu[l];
            for d in 0..6 {
                signed_digit_to_mod_q_simd::<DEFAULT_U32_LANES>(
                    &ws.digits[d * n..(d + 1) * n],
                    &mut ws.tmp_a[..n],
                    ql,
                );
                he_ntt_forward_cached_simd::<DEFAULT_U32_LANES>(
                    &ws.tmp_a[..n],
                    &mut ws.d_hat_l[d * n..(d + 1) * n],
                    n,
                    l,
                );
            }
            // ct_out.a[l] = -sumA[l]
            ksk_dot6_simd::<DEFAULT_U32_LANES>(
                &ws.d_hat_l[..6 * n],
                &gsk6[l * 6 * n..(l + 1) * 6 * n],
                &mut ws.tmp_a[..n],
                n,
                ql,
                mu,
            );
            he_ntt_inverse_cached_simd::<DEFAULT_U32_LANES>(&ws.tmp_a[..n], &mut ws.tmp_b[..n], n, l);
            poly_neg_mod_simd::<DEFAULT_U32_LANES>(&ws.tmp_b[..n], &mut ct_out[l * n..(l + 1) * n], ql);

            // ct_out.b[l] = bRot[l] - sumB[l]
            ksk_dot6_simd::<DEFAULT_U32_LANES>(
                &ws.d_hat_l[..6 * n],
                &gsk6[(18 + l * 6) * n..(18 + (l + 1) * 6) * n],
                &mut ws.tmp_a[..n],
                n,
                ql,
                mu,
            );
            he_ntt_inverse_cached_simd::<DEFAULT_U32_LANES>(&ws.tmp_a[..n], &mut ws.tmp_b[..n], n, l);
            poly_sub_mod_simd::<DEFAULT_U32_LANES>(
                &ws.c_scaled[(3 + l) * n..(4 + l) * n],
                &ws.tmp_b[..n],
                &mut ct_out[(3 + l) * n..(4 + l) * n],
                ql,
            );
        }
    }
}

/// Full end-to-end `GoldenHE128` (`N = 4096`) / `GoldenHE256` (`N = 8192`) BFV `Mul + RNS-6 Relin`.
///
/// Flat layouts:
///  - `ct_a`, `ct_b`, `ct_out`: `6 * N` `u32`s = `[a0, a1, a2, b0, b1, b2]`
///  - `rlk6`: `36 * N` `u32`s = `[aHat[l=0..3][d=0..6], bHat[l=0..3][d=0..6]]`
///    where `aHatRows[d][l]` sits at `(l * 6 + d) * N` and `bHatRows[d][l]` sits at `(18 + l * 6 + d) * N`.
pub fn he_bfv_mul_rns6_full(
    ct_a: &[u32],
    ct_b: &[u32],
    rlk6: &[u32],
    ct_out: &mut [u32],
    n: usize,
    t_mod: u32,
) {
    #[cfg(feature = "std")]
    std_impl::he_bfv_mul_rns6_full(ct_a, ct_b, rlk6, ct_out, n, t_mod);
    #[cfg(not(feature = "std"))]
    nostd_impl::he_bfv_mul_rns6_full(ct_a, ct_b, rlk6, ct_out, n, t_mod);
}

/// Full end-to-end `GoldenHE128` (`N = 4096`) / `GoldenHE256` (`N = 8192`) Galois Rotation + RNS-6 Key-Switch.
///
/// Flat layouts:
///  - `ct_in`, `ct_out`: `6 * N` `u32`s = `[a0, a1, a2, b0, b1, b2]`
///  - `gsk6`: `36 * N` `u32`s = `[aHat[l=0..3][d=0..6], bHat[l=0..3][d=0..6]]`
pub fn he_galois_rns6_full(
    ct_in: &[u32],
    gsk6: &[u32],
    ct_out: &mut [u32],
    n: usize,
    g_elem: u32,
) {
    #[cfg(feature = "std")]
    std_impl::he_galois_rns6_full(ct_in, gsk6, ct_out, n, g_elem);
    #[cfg(not(feature = "std"))]
    nostd_impl::he_galois_rns6_full(ct_in, gsk6, ct_out, n, g_elem);
}
