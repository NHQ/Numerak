//! Strictly-Separated Lattice-Native Zero-Knowledge Primitives Over `R_{Q_90}` (`#![no_std]` `core::simd`).
//!
//! Provides the core post-quantum Module-SIS / RLWE Fiat-Shamir-with-Aborts (Lyubashevsky
//! rejection-sampled) primitives directly on our canonical 3-limb `Q_90` BFV ring (`N = 4096 / 8192`):
//!  - Sparse ternary challenge negacyclic convolution (`mod X^N + 1`, exact integer `i64` & `R_{Q_90}`)
//!  - Exact 3-limb Garner CRT centered infinity-norm verification up to 90-bit bounds (zero `u128` div)
//!  - Multi-core `core::simd` linear relation commitment/verification (`W = +/- A*z + z_e - c*target mod Q_90`)
//!
//! 100% `0-ULP` bit-exact parity with `crypto/sdk/ZkLatticePrimitives.js`.

use crate::rns_ntt::{pow_mod_u32, shoup_mul_scalar, shoup_precomp};
use crate::threshold::{he_rns3_poly_mul_acc_simd, Q90_BIG, Q90_LIMBS};

const Q90_HALF: u128 = Q90_BIG >> 1;
const Q90_Q0_Q1: u128 = (Q90_LIMBS[0] as u128) * (Q90_LIMBS[1] as u128);

struct Garner3Const {
    inv01: u32,
    inv01_wp: u32,
    inv02: u32,
    inv02_wp: u32,
    inv12: u32,
    inv12_wp: u32,
}

impl Garner3Const {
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

const GARNER3: Garner3Const = Garner3Const::new();

/// Exact 3-limb Garner CRT reconstruction `r in [0, Q_90)` and centered absolute value `|r|_Q90`.
#[inline(always)]
pub fn rns3_centered_abs_u128(c0: u32, c1: u32, c2: u32) -> u128 {
    let q0 = Q90_LIMBS[0];
    let q1 = Q90_LIMBS[1];
    let q2 = Q90_LIMBS[2];
    let d0 = c0;
    let diff1 = if c1 >= d0 { c1 - d0 } else { c1 + q1 - d0 };
    let d1 = shoup_mul_scalar(diff1, GARNER3.inv01, GARNER3.inv01_wp, q1);
    let d0_m2 = if d0 >= q2 { d0 - q2 } else { d0 };
    let diff2 = if c2 >= d0_m2 { c2 - d0_m2 } else { c2 + q2 - d0_m2 };
    let t2 = shoup_mul_scalar(diff2, GARNER3.inv02, GARNER3.inv02_wp, q2);
    let d1_m2 = if d1 >= q2 { d1 - q2 } else { d1 };
    let diff3 = if t2 >= d1_m2 { t2 - d1_m2 } else { t2 + q2 - d1_m2 };
    let d2 = shoup_mul_scalar(diff3, GARNER3.inv12, GARNER3.inv12_wp, q2);
    let val = (d0 as u128) + (d1 as u128) * (q0 as u128) + (d2 as u128) * Q90_Q0_Q1;
    if val > Q90_HALF {
        Q90_BIG - val
    } else {
        val
    }
}

/// Checks whether every centered coefficient of 3-limb RNS polynomial `limbs` obeys
/// `|coeff|_Q90 <= max_abs` where `max_abs = b0 + b1*2^32 + b2*2^64`. Returns `1` if valid, `0` otherwise.
pub fn rns3_check_centered_inf_norm_u90(
    limbs: &[u32],
    max_b0: u32,
    max_b1: u32,
    max_b2: u32,
    n: usize,
) -> u32 {
    debug_assert!(limbs.len() >= 3 * n);
    let max_abs: u128 = (max_b0 as u128) | ((max_b1 as u128) << 32) | ((max_b2 as u128) << 64);
    let l0 = &limbs[0..n];
    let l1 = &limbs[n..2 * n];
    let l2 = &limbs[2 * n..3 * n];
    for i in 0..n {
        if rns3_centered_abs_u128(l0[i], l1[i], l2[i]) > max_abs {
            return 0;
        }
    }
    1
}

/// Exact sparse ternary negacyclic product `out = c * a (mod X^N + 1, Q_90)` across all 3 limbs.
///
/// Challenge `c` is represented sparsely by `c_idx[k] in [0, n)` and `c_sgn[k] in {-1, +1}` for `k in 0..tau`.
pub fn sparse_ternary_mul_rns3(
    a_limbs: &[u32],
    c_idx: &[u32],
    c_sgn: &[i8],
    out_limbs: &mut [u32],
    n: usize,
) {
    debug_assert!(a_limbs.len() >= 3 * n && out_limbs.len() >= 3 * n);
    let tau = c_idx.len().min(c_sgn.len());

    for l in 0..3 {
        let q = Q90_LIMBS[l] as i64;
        let src = &a_limbs[l * n..(l + 1) * n];
        let dst = &mut out_limbs[l * n..(l + 1) * n];
        // Accumulate in stack i64 array (max |acc| <= tau * q < 2^38 << 2^63)
        let mut acc = [0i64; 8192];
        for t in 0..tau {
            let k = (c_idx[t] as usize) % n;
            let s = c_sgn[t] as i64;
            if s == 0 {
                continue;
            }
            let split = n - k;
            if s > 0 {
                for j in 0..split {
                    acc[j + k] += src[j] as i64;
                }
                for j in split..n {
                    acc[j - split] -= src[j] as i64;
                }
            } else {
                for j in 0..split {
                    acc[j + k] -= src[j] as i64;
                }
                for j in split..n {
                    acc[j - split] += src[j] as i64;
                }
            }
        }
        for i in 0..n {
            dst[i] = acc[i].rem_euclid(q) as u32;
        }
    }
}

/// Exact integer sparse ternary negacyclic product `out = c * a (mod X^N + 1)` over signed `i64`
/// (split into `(u32 lo, i32 hi)` slices for lossless JS/WASM FFI without BigInt).
pub fn sparse_ternary_mul_i64_split(
    a_lo: &[u32],
    a_hi: &[i32],
    c_idx: &[u32],
    c_sgn: &[i8],
    out_lo: &mut [u32],
    out_hi: &mut [i32],
    n: usize,
) {
    debug_assert!(a_lo.len() >= n && a_hi.len() >= n && out_lo.len() >= n && out_hi.len() >= n);
    let tau = c_idx.len().min(c_sgn.len());
    let mut acc = [0i64; 8192];
    let mut a_vals = [0i64; 8192];
    for i in 0..n {
        a_vals[i] = ((a_hi[i] as i64) << 32) | (a_lo[i] as u64 as i64);
    }
    for t in 0..tau {
        let k = (c_idx[t] as usize) % n;
        let s = c_sgn[t] as i64;
        if s == 0 {
            continue;
        }
        let split = n - k;
        if s > 0 {
            for j in 0..split {
                acc[j + k] = acc[j + k].wrapping_add(a_vals[j]);
            }
            for j in split..n {
                acc[j - split] = acc[j - split].wrapping_sub(a_vals[j]);
            }
        } else {
            for j in 0..split {
                acc[j + k] = acc[j + k].wrapping_sub(a_vals[j]);
            }
            for j in split..n {
                acc[j - split] = acc[j - split].wrapping_add(a_vals[j]);
            }
        }
    }
    for i in 0..n {
        out_lo[i] = (acc[i] as u64 & 0xffff_ffff) as u32;
        out_hi[i] = (acc[i] >> 32) as i32;
    }
}

/// Evaluates Schnorr-over-`R_{Q_90}` verification relation in `core::simd`:
///
/// `out_w = (+/- a * z) + z_e - c * target (mod Q_90)`
///
/// where `z_hat` is `NTT(z)` (`3 * n`) and `c` is the sparse ternary challenge `(c_idx, c_sgn)`.
pub fn zk_lattice_linear_verify_rns3_simd(
    a_limbs: &[u32],
    z_hat_limbs: &[u32],
    ze_limbs: Option<&[u32]>,
    c_idx: &[u32],
    c_sgn: &[i8],
    target_limbs: &[u32],
    negate_az: bool,
    out_w_limbs: &mut [u32],
    n: usize,
) {
    debug_assert!(a_limbs.len() >= 3 * n && z_hat_limbs.len() >= 3 * n);
    debug_assert!(target_limbs.len() >= 3 * n && out_w_limbs.len() >= 3 * n);

    // Step 1: out_w = (+/- a * z) + z_e (mod Q_90)
    he_rns3_poly_mul_acc_simd(a_limbs, z_hat_limbs, ze_limbs, negate_az, out_w_limbs, n);

    // Step 2: ct = c * target (mod Q_90) via sparse ternary convolution
    let mut ct_buf = [0u32; 3 * 8192];
    let ct_slice = &mut ct_buf[..3 * n];
    sparse_ternary_mul_rns3(target_limbs, c_idx, c_sgn, ct_slice, n);

    // Step 3: out_w = (out_w - ct) mod Q_90
    for l in 0..3 {
        let q = Q90_LIMBS[l];
        let w = &mut out_w_limbs[l * n..(l + 1) * n];
        let ct = &ct_slice[l * n..(l + 1) * n];
        for i in 0..n {
            w[i] = if w[i] >= ct[i] { w[i] - ct[i] } else { w[i] + q - ct[i] };
        }
    }
}
