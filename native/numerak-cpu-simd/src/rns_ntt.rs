//! Pure-integer `core::simd` 30-bit Proth RNS Negacyclic NTT & BFV Tensor Engine.
//!
//! Bit-exact (`0-ULP`) parity with:
//!  - `GoldenFHEMinimal.js` (`N = 256`, 5-prime RNS `MIN_FHE_PRIMES`, Harvey/CT forward + GS inverse)
//!  - `GoldenHE128.js` (`N = 4096` & `N = 8192`, 7-prime RNS `RNS7_GOLDEN_PRIMES[_8192]`)
//!
//! Uses exact Shoup 32-bit precomputed twiddles inside `Simd<u32, LANES>` widening to `Simd<u64, LANES>`
//! (lowers directly to ARM64 NEON `vmull.u32`, x86-64 AVX2/AVX-512 `vpmuludq`, and WASM `u64x2.extmul`).

use core::simd::cmp::SimdPartialOrd;
use core::simd::num::SimdUint;
use core::simd::{simd_swizzle, LaneCount, Simd, SupportedLaneCount};

/// 5-prime 30-bit Golden-split Proth RNS basis for `GoldenFHEMinimal` (`N = 256`).
pub const MIN_FHE_PRIMES: [u32; 5] = [
    1073479681, // Q_0 = 0x3ffc0001
    1073643521, // Q_1 = 0x3ffe8001
    1073430529, // P_0 = 0x3ffb4001
    1073233921, // P_1 = 0x3ff84001
    1073184769, // P_2 = 0x3ff78001
];

/// 7-prime 30-bit Golden-split Proth RNS basis for `GoldenHE128` (`N = 4096`).
pub const RNS7_PRIMES_4096: [(u32, u32); 7] = [
    (1073479681, 11),
    (1073643521, 6),
    (1073430529, 7),
    (1073233921, 13),
    (1073184769, 11),
    (1073029121, 6),
    (1072857089, 3),
];

/// 7-prime 30-bit Golden-split Proth RNS basis for `GoldenHE256` (`N = 8192`).
pub const RNS7_PRIMES_8192: [(u32, u32); 7] = [
    (1073479681, 11),
    (1073643521, 6),
    (1073430529, 7),
    (1073233921, 13),
    (1073184769, 11),
    (1072611329, 3), // Q6_8192 = 0x3feec001 (16384 | q-1)
    (1072857089, 3),
];

#[inline(always)]
pub const fn mul_mod_u32(a: u32, b: u32, p: u32) -> u32 {
    (((a as u64) * (b as u64)) % (p as u64)) as u32
}

#[inline(always)]
pub const fn pow_mod_u32(mut base: u32, mut exp: u32, p: u32) -> u32 {
    let mut res = 1u32;
    base %= p;
    while exp > 0 {
        if (exp & 1) != 0 {
            res = mul_mod_u32(res, base, p);
        }
        base = mul_mod_u32(base, base, p);
        exp >>= 1;
    }
    res
}

#[inline(always)]
pub const fn shoup_precomp(w: u32, p: u32) -> u32 {
    (((w as u64) << 32) / (p as u64)) as u32
}

#[inline(always)]
pub const fn shoup_mul_scalar(a: u32, w: u32, wp: u32, p: u32) -> u32 {
    let q = (((a as u64) * (wp as u64)) >> 32) as u32;
    let r = a.wrapping_mul(w).wrapping_sub(q.wrapping_mul(p));
    if r >= p { r - p } else { r }
}

/// Exact widening Shoup modular multiplication `(a * w) mod p` across `LANES` 30-bit lanes.
///
/// Proven exact for all `a, w in [0, p)` and `p < 2^31`: `q` is within `1` of the true quotient,
/// so `a*w - q*p` lies strictly in `[0, 2p) < 2^32` and reduces via one branchless `select`.
#[inline(always)]
pub fn shoup_mul_simd<const LANES: usize>(
    a: Simd<u32, LANES>,
    w: Simd<u32, LANES>,
    wp: Simd<u32, LANES>,
    p: Simd<u32, LANES>,
) -> Simd<u32, LANES>
where
    LaneCount<LANES>: SupportedLaneCount,
{
    let a64: Simd<u64, LANES> = a.cast();
    let wp64: Simd<u64, LANES> = wp.cast();
    let q: Simd<u32, LANES> = ((a64 * wp64) >> Simd::splat(32)).cast();
    let r = a * w - q * p;
    r.simd_ge(p).select(r - p, r)
}

#[inline(always)]
pub fn mul_mod_simd_general<const LANES: usize>(
    a: Simd<u32, LANES>,
    b: Simd<u32, LANES>,
    p: u32,
    barrett_mu: u64,
) -> Simd<u32, LANES>
where
    LaneCount<LANES>: SupportedLaneCount,
{
    // Exact Barrett reduction for 30-bit prime `p < 2^30`:
    // prod = a * b < p^2 < 2^60; mu = floor(2^60 / p) < 2^31
    // q_est = ((prod >> 29) * mu) >> 31 -> at most 2 below true quotient; 2 branchless subtracts.
    let a64: Simd<u64, LANES> = a.cast();
    let b64: Simd<u64, LANES> = b.cast();
    let prod = a64 * b64;
    let p64 = Simd::splat(p as u64);
    let mu = Simd::splat(barrett_mu);
    let q_est = ((prod >> Simd::splat(29)) * mu) >> Simd::splat(31);
    let mut r = prod - q_est * p64;
    r = r.simd_ge(p64).select(r - p64, r);
    r = r.simd_ge(p64).select(r - p64, r);
    r.cast()
}

#[inline(always)]
pub const fn barrett_mu30(p: u32) -> u64 {
    (1u64 << 60) / (p as u64)
}

#[inline(always)]
pub fn bit_reverse(mut v: usize, bits: u32) -> usize {
    let mut r = 0usize;
    let mut i = 0;
    while i < bits {
        r = (r << 1) | (v & 1);
        v >>= 1;
        i += 1;
    }
    r
}

/// Finds the smallest primitive 2N-th root matching `GoldenFHEMinimal.js::findPrimitive2NRoot`.
pub const fn find_primitive_2n_root_min_fhe(p: u32, n: usize) -> u32 {
    let two_n = (2 * n) as u32;
    let exp = (p - 1) / two_n;
    let half = (p - 1) / 2;
    let mut g = 3u32;
    while g < 100 {
        if pow_mod_u32(g, half, p) == p - 1 {
            let psi = pow_mod_u32(g, exp, p);
            if pow_mod_u32(psi, n as u32, p) == p - 1 {
                return psi;
            }
        }
        g += 1;
    }
    0
}

// ============================================================================
// 1. GoldenFHEMinimal N = 256 5-Prime Negacyclic NTT + Tensor + 2-Limb Add/Sub
// ============================================================================

pub struct MinFheNttPlan {
    pub p: u32,
    pub n_inv: u32,
    pub n_inv_shoup: u32,
    pub fwd_w: [u32; 256],
    pub fwd_wp: [u32; 256],
    pub inv_w: [u32; 256],
    pub inv_wp: [u32; 256],
}

impl MinFheNttPlan {
    pub const fn new(prime_idx: usize) -> Self {
        let p = MIN_FHE_PRIMES[prime_idx];
        let psi = find_primitive_2n_root_min_fhe(p, 256);
        let psi_inv = pow_mod_u32(psi, p - 2, p);
        let n_inv = pow_mod_u32(256, p - 2, p);
        let n_inv_shoup = shoup_precomp(n_inv, p);

        let mut psi_pow = [0u32; 256];
        let mut psi_inv_pow = [0u32; 256];
        psi_pow[0] = 1;
        psi_inv_pow[0] = 1;
        let mut i = 1;
        while i < 256 {
            psi_pow[i] = mul_mod_u32(psi_pow[i - 1], psi, p);
            psi_inv_pow[i] = mul_mod_u32(psi_inv_pow[i - 1], psi_inv, p);
            i += 1;
        }

        let mut fwd_w = [0u32; 256];
        let mut fwd_wp = [0u32; 256];
        let mut inv_w = [0u32; 256];
        let mut inv_wp = [0u32; 256];
        let mut k = 0;
        while k < 256 {
            // bit-reverse 8-bit index `k`
            let mut br = 0usize;
            let mut v = k;
            let mut b = 0;
            while b < 8 {
                br = (br << 1) | (v & 1);
                v >>= 1;
                b += 1;
            }
            fwd_w[k] = psi_pow[br];
            fwd_wp[k] = shoup_precomp(fwd_w[k], p);
            inv_w[k] = psi_inv_pow[br];
            inv_wp[k] = shoup_precomp(inv_w[k], p);
            k += 1;
        }

        Self {
            p,
            n_inv,
            n_inv_shoup,
            fwd_w,
            fwd_wp,
            inv_w,
            inv_wp,
        }
    }
}

pub const MIN_FHE_PLANS: [MinFheNttPlan; 5] = [
    MinFheNttPlan::new(0),
    MinFheNttPlan::new(1),
    MinFheNttPlan::new(2),
    MinFheNttPlan::new(3),
    MinFheNttPlan::new(4),
];

/// In-place 256-point Harvey/Cooley-Tukey forward negacyclic NTT using `Simd<u32, 4>`.
/// 0-ULP bit-identical to `GoldenFHEMinimal.js::minFheNttForward`.
pub fn min_fhe_ntt_forward_inplace(a: &mut [u32; 256], prime_idx: usize) {
    let plan = &MIN_FHE_PLANS[prime_idx];
    let p = plan.p;
    let p_vec = Simd::<u32, 4>::splat(p);

    // Stages m = 1, 2, 4, 8, 16, 32 (t = 128, 64, 32, 16, 8, 4): full 4-wide SIMD butterflies
    let mut t = 256usize;
    let mut m = 1usize;
    while m <= 32 {
        t >>= 1;
        for i in 0..m {
            let j1 = 2 * i * t;
            let s_vec = Simd::splat(plan.fwd_w[m + i]);
            let sp_vec = Simd::splat(plan.fwd_wp[m + i]);
            let mut j = j1;
            while j < j1 + t {
                let u = Simd::<u32, 4>::from_slice(&a[j..j + 4]);
                let raw_v = Simd::<u32, 4>::from_slice(&a[j + t..j + t + 4]);
                let v = shoup_mul_simd(raw_v, s_vec, sp_vec, p_vec);
                let sum = u + v;
                let out_u = sum.simd_ge(p_vec).select(sum - p_vec, sum);
                let out_v = u.simd_ge(v).select(u - v, u + p_vec - v);
                out_u.copy_to_slice(&mut a[j..j + 4]);
                out_v.copy_to_slice(&mut a[j + t..j + t + 4]);
                j += 4;
            }
        }
        m <<= 1;
    }

    // Stage m = 64, t = 2: pair 2 consecutive groups of 4 elements via 4-wide SIMD swizzle
    {
        let m = 64usize;
        let mut i = 0usize;
        while i < m {
            let base = i * 4;
            let lo = Simd::<u32, 4>::from_slice(&a[base..base + 4]);
            let hi = Simd::<u32, 4>::from_slice(&a[base + 4..base + 8]);
            let u = simd_swizzle!(lo, hi, [0, 1, 4, 5]);
            let raw_v = simd_swizzle!(lo, hi, [2, 3, 6, 7]);
            let w0 = plan.fwd_w[m + i];
            let w1 = plan.fwd_w[m + i + 1];
            let wp0 = plan.fwd_wp[m + i];
            let wp1 = plan.fwd_wp[m + i + 1];
            let v = shoup_mul_simd(
                raw_v,
                Simd::from_array([w0, w0, w1, w1]),
                Simd::from_array([wp0, wp0, wp1, wp1]),
                p_vec,
            );
            let sum = u + v;
            let out_u = sum.simd_ge(p_vec).select(sum - p_vec, sum);
            let out_v = u.simd_ge(v).select(u - v, u + p_vec - v);
            simd_swizzle!(out_u, out_v, [0, 1, 4, 5]).copy_to_slice(&mut a[base..base + 4]);
            simd_swizzle!(out_u, out_v, [2, 3, 6, 7]).copy_to_slice(&mut a[base + 4..base + 8]);
            i += 2;
        }
    }

    // Stage m = 128, t = 1: pack 4 consecutive 2-element butterflies via 4-wide SIMD swizzle
    {
        let m = 128usize;
        let mut i = 0usize;
        while i < m {
            let base = i * 2;
            let lo = Simd::<u32, 4>::from_slice(&a[base..base + 4]);
            let hi = Simd::<u32, 4>::from_slice(&a[base + 4..base + 8]);
            let u = simd_swizzle!(lo, hi, [0, 2, 4, 6]);
            let raw_v = simd_swizzle!(lo, hi, [1, 3, 5, 7]);
            let s_vec = Simd::<u32, 4>::from_slice(&plan.fwd_w[m + i..m + i + 4]);
            let sp_vec = Simd::<u32, 4>::from_slice(&plan.fwd_wp[m + i..m + i + 4]);
            let v = shoup_mul_simd(raw_v, s_vec, sp_vec, p_vec);
            let sum = u + v;
            let out_u = sum.simd_ge(p_vec).select(sum - p_vec, sum);
            let out_v = u.simd_ge(v).select(u - v, u + p_vec - v);
            simd_swizzle!(out_u, out_v, [0, 4, 1, 5]).copy_to_slice(&mut a[base..base + 4]);
            simd_swizzle!(out_u, out_v, [2, 6, 3, 7]).copy_to_slice(&mut a[base + 4..base + 8]);
            i += 4;
        }
    }
}

/// In-place 256-point Gentleman-Sande inverse negacyclic NTT using `Simd<u32, 4>`.
/// 0-ULP bit-identical to `GoldenFHEMinimal.js::minFheNttInverse`.
pub fn min_fhe_ntt_inverse_inplace(a: &mut [u32; 256], prime_idx: usize) {
    let plan = &MIN_FHE_PLANS[prime_idx];
    let p = plan.p;
    let p_vec = Simd::<u32, 4>::splat(p);

    // Stage m = 128, t = 1: 4 butterflies per SIMD vector
    {
        let m = 128usize;
        let mut i = 0usize;
        while i < m {
            let base = i * 2;
            let lo = Simd::<u32, 4>::from_slice(&a[base..base + 4]);
            let hi = Simd::<u32, 4>::from_slice(&a[base + 4..base + 8]);
            let u = simd_swizzle!(lo, hi, [0, 2, 4, 6]);
            let v = simd_swizzle!(lo, hi, [1, 3, 5, 7]);
            let s_vec = Simd::<u32, 4>::from_slice(&plan.inv_w[m + i..m + i + 4]);
            let sp_vec = Simd::<u32, 4>::from_slice(&plan.inv_wp[m + i..m + i + 4]);
            let sum = u + v;
            let out_u = sum.simd_ge(p_vec).select(sum - p_vec, sum);
            let diff = u.simd_ge(v).select(u - v, u + p_vec - v);
            let out_v = shoup_mul_simd(diff, s_vec, sp_vec, p_vec);
            simd_swizzle!(out_u, out_v, [0, 4, 1, 5]).copy_to_slice(&mut a[base..base + 4]);
            simd_swizzle!(out_u, out_v, [2, 6, 3, 7]).copy_to_slice(&mut a[base + 4..base + 8]);
            i += 4;
        }
    }

    // Stage m = 64, t = 2: 2 groups per SIMD vector
    {
        let m = 64usize;
        let mut i = 0usize;
        while i < m {
            let base = i * 4;
            let lo = Simd::<u32, 4>::from_slice(&a[base..base + 4]);
            let hi = Simd::<u32, 4>::from_slice(&a[base + 4..base + 8]);
            let u = simd_swizzle!(lo, hi, [0, 1, 4, 5]);
            let v = simd_swizzle!(lo, hi, [2, 3, 6, 7]);
            let w0 = plan.inv_w[m + i];
            let w1 = plan.inv_w[m + i + 1];
            let wp0 = plan.inv_wp[m + i];
            let wp1 = plan.inv_wp[m + i + 1];
            let sum = u + v;
            let out_u = sum.simd_ge(p_vec).select(sum - p_vec, sum);
            let diff = u.simd_ge(v).select(u - v, u + p_vec - v);
            let out_v = shoup_mul_simd(
                diff,
                Simd::from_array([w0, w0, w1, w1]),
                Simd::from_array([wp0, wp0, wp1, wp1]),
                p_vec,
            );
            simd_swizzle!(out_u, out_v, [0, 1, 4, 5]).copy_to_slice(&mut a[base..base + 4]);
            simd_swizzle!(out_u, out_v, [2, 3, 6, 7]).copy_to_slice(&mut a[base + 4..base + 8]);
            i += 2;
        }
    }

    // Stages m = 32, 16, 8, 4, 2, 1 (t = 4, 8, 16, 32, 64, 128)
    let mut t = 4usize;
    let mut m = 32usize;
    while m >= 1 {
        let mut j1 = 0usize;
        for i in 0..m {
            let s_vec = Simd::splat(plan.inv_w[m + i]);
            let sp_vec = Simd::splat(plan.inv_wp[m + i]);
            let mut j = j1;
            while j < j1 + t {
                let u = Simd::<u32, 4>::from_slice(&a[j..j + 4]);
                let v = Simd::<u32, 4>::from_slice(&a[j + t..j + t + 4]);
                let sum = u + v;
                let out_u = sum.simd_ge(p_vec).select(sum - p_vec, sum);
                let diff = u.simd_ge(v).select(u - v, u + p_vec - v);
                let out_v = shoup_mul_simd(diff, s_vec, sp_vec, p_vec);
                out_u.copy_to_slice(&mut a[j..j + 4]);
                out_v.copy_to_slice(&mut a[j + t..j + t + 4]);
                j += 4;
            }
            j1 += 2 * t;
        }
        t <<= 1;
        m >>= 1;
    }

    // Final SIMD scale by N^-1 mod p
    let n_inv_v = Simd::splat(plan.n_inv);
    let n_inv_p = Simd::splat(plan.n_inv_shoup);
    let mut i = 0usize;
    while i < 256 {
        let v = Simd::<u32, 4>::from_slice(&a[i..i + 4]);
        let scaled = shoup_mul_simd(v, n_inv_v, n_inv_p, p_vec);
        scaled.copy_to_slice(&mut a[i..i + 4]);
        i += 4;
    }
}

/// Fused 5-prime `N = 256` BFV tensor multiply:
/// Input `flat_in`: `4 * 5 * 256 = 5,120` u32s (`[a1, b1, a2, b2]` across 5 primes).
/// Output `flat_out`: `3 * 5 * 256 = 3,840` u32s (`[c0, c1, c2]` inverse-NTT across 5 primes).
/// 0-ULP bit-identical to `GoldenFHEMinimal.js::minFheMul` + `GoldenFHEMinimalWebGPU::mulGPU`.
pub fn min_fhe_bfv_tensor5_simd(flat_in: &[u32], flat_out: &mut [u32]) {
    debug_assert!(flat_in.len() >= 4 * 5 * 256);
    debug_assert!(flat_out.len() >= 3 * 5 * 256);

    for l in 0..5usize {
        let p = MIN_FHE_PRIMES[l];
        let mu = barrett_mu30(p);
        let p_vec = Simd::<u32, 4>::splat(p);

        let mut a1 = [0u32; 256];
        let mut b1 = [0u32; 256];
        let mut a2 = [0u32; 256];
        let mut b2 = [0u32; 256];
        a1.copy_from_slice(&flat_in[(0 * 5 + l) * 256..(0 * 5 + l + 1) * 256]);
        b1.copy_from_slice(&flat_in[(1 * 5 + l) * 256..(1 * 5 + l + 1) * 256]);
        a2.copy_from_slice(&flat_in[(2 * 5 + l) * 256..(2 * 5 + l + 1) * 256]);
        b2.copy_from_slice(&flat_in[(3 * 5 + l) * 256..(3 * 5 + l + 1) * 256]);

        min_fhe_ntt_forward_inplace(&mut a1, l);
        min_fhe_ntt_forward_inplace(&mut b1, l);
        min_fhe_ntt_forward_inplace(&mut a2, l);
        min_fhe_ntt_forward_inplace(&mut b2, l);

        let mut c0 = [0u32; 256];
        let mut c1 = [0u32; 256];
        let mut c2 = [0u32; 256];

        let mut i = 0usize;
        while i < 256 {
            let va1 = Simd::<u32, 4>::from_slice(&a1[i..i + 4]);
            let vb1 = Simd::<u32, 4>::from_slice(&b1[i..i + 4]);
            let va2 = Simd::<u32, 4>::from_slice(&a2[i..i + 4]);
            let vb2 = Simd::<u32, 4>::from_slice(&b2[i..i + 4]);

            let vc0 = mul_mod_simd_general(vb1, vb2, p, mu);
            let t1 = mul_mod_simd_general(va1, vb2, p, mu);
            let t2 = mul_mod_simd_general(vb1, va2, p, mu);
            let cross = t1 + t2;
            let vc1 = cross.simd_ge(p_vec).select(cross - p_vec, cross);
            let vc2 = mul_mod_simd_general(va1, va2, p, mu);

            vc0.copy_to_slice(&mut c0[i..i + 4]);
            vc1.copy_to_slice(&mut c1[i..i + 4]);
            vc2.copy_to_slice(&mut c2[i..i + 4]);
            i += 4;
        }

        min_fhe_ntt_inverse_inplace(&mut c0, l);
        min_fhe_ntt_inverse_inplace(&mut c1, l);
        min_fhe_ntt_inverse_inplace(&mut c2, l);

        flat_out[(0 * 5 + l) * 256..(0 * 5 + l + 1) * 256].copy_from_slice(&c0);
        flat_out[(1 * 5 + l) * 256..(1 * 5 + l + 1) * 256].copy_from_slice(&c1);
        flat_out[(2 * 5 + l) * 256..(2 * 5 + l + 1) * 256].copy_from_slice(&c2);
    }
}

// ============================================================================
// 2. GoldenHE128 (N = 4096) & GoldenHE256 (N = 8192) 7-Prime Negacyclic NTT
// ============================================================================

#[inline(always)]
fn ntt_stage_half1_simd4(output: &mut [u32], p: u32) {
    let n = output.len();
    let p4 = Simd::<u32, 4>::splat(p);
    let mut s = 0usize;
    while s + 8 <= n {
        let lo = Simd::<u32, 4>::from_slice(&output[s..s + 4]);
        let hi = Simd::<u32, 4>::from_slice(&output[s + 4..s + 8]);
        let u = simd_swizzle!(lo, hi, [0, 2, 4, 6]);
        let v = simd_swizzle!(lo, hi, [1, 3, 5, 7]);
        let sum = u + v;
        let out_u = sum.simd_ge(p4).select(sum - p4, sum);
        let out_v = u.simd_ge(v).select(u - v, u + p4 - v);
        simd_swizzle!(out_u, out_v, [0, 4, 1, 5]).copy_to_slice(&mut output[s..s + 4]);
        simd_swizzle!(out_u, out_v, [2, 6, 3, 7]).copy_to_slice(&mut output[s + 4..s + 8]);
        s += 8;
    }
}

#[inline(always)]
fn ntt_stage_half2_simd4(output: &mut [u32], p: u32, w0: u32, w1: u32, wp0: u32, wp1: u32) {
    let n = output.len();
    let p4 = Simd::<u32, 4>::splat(p);
    let wv = Simd::<u32, 4>::from_array([w0, w1, w0, w1]);
    let wpv = Simd::<u32, 4>::from_array([wp0, wp1, wp0, wp1]);
    let mut s = 0usize;
    while s + 8 <= n {
        let lo = Simd::<u32, 4>::from_slice(&output[s..s + 4]);
        let hi = Simd::<u32, 4>::from_slice(&output[s + 4..s + 8]);
        let u = simd_swizzle!(lo, hi, [0, 1, 4, 5]);
        let raw_v = simd_swizzle!(lo, hi, [2, 3, 6, 7]);
        let v = shoup_mul_simd::<4>(raw_v, wv, wpv, p4);
        let sum = u + v;
        let out_u = sum.simd_ge(p4).select(sum - p4, sum);
        let out_v = u.simd_ge(v).select(u - v, u + p4 - v);
        simd_swizzle!(out_u, out_v, [0, 1, 4, 5]).copy_to_slice(&mut output[s..s + 4]);
        simd_swizzle!(out_u, out_v, [2, 3, 6, 7]).copy_to_slice(&mut output[s + 4..s + 8]);
        s += 8;
    }
}

/// Generic `core::simd` (`LANES = 4` on NEON/WASM, `8` on AVX2) negacyclic forward NTT
/// matching `GoldenHE128.js::he128NttForwardCPU` bit-for-bit (`0-ULP`) for any power-of-2 `N <= 8192`.
pub fn he_ntt_forward_single_simd<const LANES: usize>(
    input: &[u32],
    output: &mut [u32],
    p: u32,
    g: u32,
) where
    LaneCount<LANES>: SupportedLaneCount,
{
    let n = input.len();
    debug_assert!(n.is_power_of_two() && n >= 8 && n <= 8192 && output.len() >= n);
    let log_n = n.trailing_zeros();

    let psi = pow_mod_u32(g, (p - 1) / (2 * n as u32), p);
    let omega = mul_mod_u32(psi, psi, p);

    // Step 1: Psi twist + bit-reversal scatter into `output`
    let mut cur_psi = 1u32;
    let psi_shoup = shoup_precomp(psi, p);
    for i in 0..n {
        let v = if input[i] < p { input[i] } else { input[i] % p };
        let twisted = mul_mod_u32(v, cur_psi, p);
        output[bit_reverse(i, log_n)] = twisted;
        cur_psi = shoup_mul_scalar(cur_psi, psi, psi_shoup, p);
    }

    // Step 2: Cooley-Tukey butterfly stages (len = 2 ..= N)
    let p_vec = Simd::<u32, LANES>::splat(p);
    let mut tw_w = [0u32; 4096];
    let mut tw_wp = [0u32; 4096];

    let mut len = 2usize;
    while len <= n {
        let half = len >> 1;
        if half == 1 {
            ntt_stage_half1_simd4(&mut output[..n], p);
            len <<= 1;
            continue;
        }

        let step_exp = (n / len) as u32;
        let w_len = pow_mod_u32(omega, step_exp, p);
        let w_len_shoup = shoup_precomp(w_len, p);

        tw_w[0] = 1;
        tw_wp[0] = shoup_precomp(1, p);
        for j in 1..half {
            let w = shoup_mul_scalar(tw_w[j - 1], w_len, w_len_shoup, p);
            tw_w[j] = w;
            tw_wp[j] = shoup_precomp(w, p);
        }

        if half == 2 {
            ntt_stage_half2_simd4(&mut output[..n], p, tw_w[0], tw_w[1], tw_wp[0], tw_wp[1]);
        } else if half < LANES {
            let p4 = Simd::<u32, 4>::splat(p);
            let wv = Simd::<u32, 4>::from_slice(&tw_w[0..4]);
            let wpv = Simd::<u32, 4>::from_slice(&tw_wp[0..4]);
            let mut start = 0usize;
            while start < n {
                let u = Simd::<u32, 4>::from_slice(&output[start..start + 4]);
                let raw_v = Simd::<u32, 4>::from_slice(&output[start + 4..start + 8]);
                let v = shoup_mul_simd::<4>(raw_v, wv, wpv, p4);
                let sum = u + v;
                let out_u = sum.simd_ge(p4).select(sum - p4, sum);
                let out_v = u.simd_ge(v).select(u - v, u + p4 - v);
                out_u.copy_to_slice(&mut output[start..start + 4]);
                out_v.copy_to_slice(&mut output[start + 4..start + 8]);
                start += 8;
            }
        } else {
            // Full `LANES`-wide contiguous SIMD butterflies (10-11 stages of 12-13)
            let mut start = 0usize;
            while start < n {
                let mut j = 0usize;
                while j < half {
                    let iu = start + j;
                    let iv = iu + half;
                    let u = Simd::<u32, LANES>::from_slice(&output[iu..iu + LANES]);
                    let raw_v = Simd::<u32, LANES>::from_slice(&output[iv..iv + LANES]);
                    let wv = Simd::<u32, LANES>::from_slice(&tw_w[j..j + LANES]);
                    let wpv = Simd::<u32, LANES>::from_slice(&tw_wp[j..j + LANES]);
                    let v = shoup_mul_simd::<LANES>(raw_v, wv, wpv, p_vec);
                    let sum = u + v;
                    let out_u = sum.simd_ge(p_vec).select(sum - p_vec, sum);
                    let out_v = u.simd_ge(v).select(u - v, u + p_vec - v);
                    out_u.copy_to_slice(&mut output[iu..iu + LANES]);
                    out_v.copy_to_slice(&mut output[iv..iv + LANES]);
                    j += LANES;
                }
                start += len;
            }
        }
        len <<= 1;
    }
}

/// Generic `core::simd` negacyclic inverse NTT matching `GoldenHE128.js::he128NttInverseCPU` (`0-ULP`).
pub fn he_ntt_inverse_single_simd<const LANES: usize>(
    input: &[u32],
    output: &mut [u32],
    p: u32,
    g: u32,
) where
    LaneCount<LANES>: SupportedLaneCount,
{
    let n = input.len();
    debug_assert!(n.is_power_of_two() && n >= 8 && n <= 8192 && output.len() >= n);
    let log_n = n.trailing_zeros();

    let psi = pow_mod_u32(g, (p - 1) / (2 * n as u32), p);
    let inv_psi = pow_mod_u32(psi, p - 2, p);
    let omega = mul_mod_u32(psi, psi, p);
    let inv_omega = pow_mod_u32(omega, p - 2, p);
    let inv_n = pow_mod_u32(n as u32, p - 2, p);

    // Step 1: Bit-reversal scatter into `output`
    for i in 0..n {
        let v = if input[i] < p { input[i] } else { input[i] % p };
        output[bit_reverse(i, log_n)] = v;
    }

    // Step 2: Inverse butterfly stages
    let p_vec = Simd::<u32, LANES>::splat(p);
    let mut tw_w = [0u32; 4096];
    let mut tw_wp = [0u32; 4096];

    let mut len = 2usize;
    while len <= n {
        let half = len >> 1;
        if half == 1 {
            ntt_stage_half1_simd4(&mut output[..n], p);
            len <<= 1;
            continue;
        }

        let step_exp = (n / len) as u32;
        let inv_w_len = pow_mod_u32(inv_omega, step_exp, p);
        let inv_w_len_shoup = shoup_precomp(inv_w_len, p);

        tw_w[0] = 1;
        tw_wp[0] = shoup_precomp(1, p);
        for j in 1..half {
            let w = shoup_mul_scalar(tw_w[j - 1], inv_w_len, inv_w_len_shoup, p);
            tw_w[j] = w;
            tw_wp[j] = shoup_precomp(w, p);
        }

        if half == 2 {
            ntt_stage_half2_simd4(&mut output[..n], p, tw_w[0], tw_w[1], tw_wp[0], tw_wp[1]);
        } else if half < LANES {
            let p4 = Simd::<u32, 4>::splat(p);
            let wv = Simd::<u32, 4>::from_slice(&tw_w[0..4]);
            let wpv = Simd::<u32, 4>::from_slice(&tw_wp[0..4]);
            let mut start = 0usize;
            while start < n {
                let u = Simd::<u32, 4>::from_slice(&output[start..start + 4]);
                let raw_v = Simd::<u32, 4>::from_slice(&output[start + 4..start + 8]);
                let v = shoup_mul_simd::<4>(raw_v, wv, wpv, p4);
                let sum = u + v;
                let out_u = sum.simd_ge(p4).select(sum - p4, sum);
                let out_v = u.simd_ge(v).select(u - v, u + p4 - v);
                out_u.copy_to_slice(&mut output[start..start + 4]);
                out_v.copy_to_slice(&mut output[start + 4..start + 8]);
                start += 8;
            }
        } else {
            let mut start = 0usize;
            while start < n {
                let mut j = 0usize;
                while j < half {
                    let iu = start + j;
                    let iv = iu + half;
                    let u = Simd::<u32, LANES>::from_slice(&output[iu..iu + LANES]);
                    let raw_v = Simd::<u32, LANES>::from_slice(&output[iv..iv + LANES]);
                    let wv = Simd::<u32, LANES>::from_slice(&tw_w[j..j + LANES]);
                    let wpv = Simd::<u32, LANES>::from_slice(&tw_wp[j..j + LANES]);
                    let v = shoup_mul_simd::<LANES>(raw_v, wv, wpv, p_vec);
                    let sum = u + v;
                    let out_u = sum.simd_ge(p_vec).select(sum - p_vec, sum);
                    let out_v = u.simd_ge(v).select(u - v, u + p_vec - v);
                    out_u.copy_to_slice(&mut output[iu..iu + LANES]);
                    out_v.copy_to_slice(&mut output[iv..iv + LANES]);
                    j += LANES;
                }
                start += len;
            }
        }
        len <<= 1;
    }

    // Step 3: SIMD un-twist by invN * invPsi^i mod p
    let inv_psi_shoup = shoup_precomp(inv_psi, p);
    let mut cur_scale = inv_n;
    let mut w_chunk = [0u32; LANES];
    let mut wp_chunk = [0u32; LANES];
    let mut i = 0usize;
    while i < n {
        for lane in 0..LANES {
            w_chunk[lane] = cur_scale;
            wp_chunk[lane] = shoup_precomp(cur_scale, p);
            cur_scale = shoup_mul_scalar(cur_scale, inv_psi, inv_psi_shoup, p);
        }
        let v = Simd::<u32, LANES>::from_slice(&output[i..i + LANES]);
        let res = shoup_mul_simd::<LANES>(v, Simd::from_array(w_chunk), Simd::from_array(wp_chunk), p_vec);
        res.copy_to_slice(&mut output[i..i + LANES]);
        i += LANES;
    }
}

/// Helper returning `(q, g)` for `GoldenHE128` (`N <= 4096`) or `GoldenHE256` (`N == 8192`).
#[inline(always)]
pub const fn he_prime_and_root(n: usize, prime_idx: usize) -> (u32, u32) {
    if n > 4096 {
        RNS7_PRIMES_8192[prime_idx]
    } else {
        RNS7_PRIMES_4096[prime_idx]
    }
}

/// Borrowed view of a precomputed negacyclic NTT plan for `(n, p, g)`.
#[derive(Clone, Copy)]
pub struct HeNttPlanRef<'a> {
    pub n: usize,
    pub p: u32,
    pub bit_rev: &'a [u16],
    pub psi_pows: &'a [u32],
    pub psi_shoup: &'a [u32],
    pub inv_psi_scaled: &'a [u32],
    pub inv_psi_scaled_shoup: &'a [u32],
    pub fwd_w: &'a [u32],
    pub fwd_wp: &'a [u32],
    pub inv_w: &'a [u32],
    pub inv_wp: &'a [u32],
}

fn fill_he_ntt_plan_tables(
    n: usize,
    p: u32,
    g: u32,
    psi_pows: &mut [u32],
    psi_shoup: &mut [u32],
    inv_psi_scaled: &mut [u32],
    inv_psi_scaled_shoup: &mut [u32],
    fwd_w: &mut [u32],
    fwd_wp: &mut [u32],
    inv_w: &mut [u32],
    inv_wp: &mut [u32],
) {
    let psi = pow_mod_u32(g, (p - 1) / (2 * n as u32), p);
    let inv_psi = pow_mod_u32(psi, p - 2, p);
    let omega = mul_mod_u32(psi, psi, p);
    let inv_omega = pow_mod_u32(omega, p - 2, p);
    let inv_n = pow_mod_u32(n as u32, p - 2, p);

    let psi_sh = shoup_precomp(psi, p);
    let inv_psi_sh = shoup_precomp(inv_psi, p);
    let mut cur_psi = 1u32;
    let mut cur_inv_scaled = inv_n;
    for i in 0..n {
        psi_pows[i] = cur_psi;
        psi_shoup[i] = shoup_precomp(cur_psi, p);
        inv_psi_scaled[i] = cur_inv_scaled;
        inv_psi_scaled_shoup[i] = shoup_precomp(cur_inv_scaled, p);
        cur_psi = shoup_mul_scalar(cur_psi, psi, psi_sh, p);
        cur_inv_scaled = shoup_mul_scalar(cur_inv_scaled, inv_psi, inv_psi_sh, p);
    }

    fwd_w[0] = 0;
    fwd_wp[0] = 0;
    inv_w[0] = 0;
    inv_wp[0] = 0;
    let mut len = 2usize;
    while len <= n {
        let half = len >> 1;
        let step_exp = (n / len) as u32;
        let w_len = pow_mod_u32(omega, step_exp, p);
        let w_len_sh = shoup_precomp(w_len, p);
        let iw_len = pow_mod_u32(inv_omega, step_exp, p);
        let iw_len_sh = shoup_precomp(iw_len, p);

        let mut cur_w = 1u32;
        let mut cur_iw = 1u32;
        for j in 0..half {
            fwd_w[half + j] = cur_w;
            fwd_wp[half + j] = shoup_precomp(cur_w, p);
            inv_w[half + j] = cur_iw;
            inv_wp[half + j] = shoup_precomp(cur_iw, p);
            cur_w = shoup_mul_scalar(cur_w, w_len, w_len_sh, p);
            cur_iw = shoup_mul_scalar(cur_iw, iw_len, iw_len_sh, p);
        }
        len <<= 1;
    }
}

/// Core cached-plan SIMD forward negacyclic NTT (`0-ULP` parity with `he128NttForwardCPU`).
pub fn he_ntt_forward_with_plan_simd<const LANES: usize>(
    input: &[u32],
    output: &mut [u32],
    plan: HeNttPlanRef<'_>,
) where
    LaneCount<LANES>: SupportedLaneCount,
{
    let n = plan.n;
    let p = plan.p;
    debug_assert!(input.len() >= n && output.len() >= n);
    let p_vec = Simd::<u32, LANES>::splat(p);

    // Step 1: SIMD psi twist (Shoup exact for all u32 inputs) + bit-reversal scatter
    let mut i = 0usize;
    while i < n {
        let v = Simd::<u32, LANES>::from_slice(&input[i..i + LANES]);
        let w = Simd::<u32, LANES>::from_slice(&plan.psi_pows[i..i + LANES]);
        let wp = Simd::<u32, LANES>::from_slice(&plan.psi_shoup[i..i + LANES]);
        let twisted = shoup_mul_simd::<LANES>(v, w, wp, p_vec).to_array();
        for lane in 0..LANES {
            output[plan.bit_rev[i + lane] as usize] = twisted[lane];
        }
        i += LANES;
    }

    // Step 2: Precomputed Cooley-Tukey butterfly stages
    he_ntt_butterflies_simd::<LANES>(&mut output[..n], p, plan.fwd_w, plan.fwd_wp);
}

/// Core cached-plan SIMD inverse negacyclic NTT (`0-ULP` parity with `he128NttInverseCPU`).
pub fn he_ntt_inverse_with_plan_simd<const LANES: usize>(
    input: &[u32],
    output: &mut [u32],
    plan: HeNttPlanRef<'_>,
) where
    LaneCount<LANES>: SupportedLaneCount,
{
    let n = plan.n;
    let p = plan.p;
    debug_assert!(input.len() >= n && output.len() >= n);
    let p_vec = Simd::<u32, LANES>::splat(p);

    // Step 1: Bit-reversal scatter
    for i in 0..n {
        let v = input[i];
        output[plan.bit_rev[i] as usize] = if v < p { v } else { v % p };
    }

    // Step 2: Precomputed inverse butterfly stages
    he_ntt_butterflies_simd::<LANES>(&mut output[..n], p, plan.inv_w, plan.inv_wp);

    // Step 3: Contiguous SIMD un-twist by invN * invPsi^i mod p
    let mut i = 0usize;
    while i < n {
        let v = Simd::<u32, LANES>::from_slice(&output[i..i + LANES]);
        let w = Simd::<u32, LANES>::from_slice(&plan.inv_psi_scaled[i..i + LANES]);
        let wp = Simd::<u32, LANES>::from_slice(&plan.inv_psi_scaled_shoup[i..i + LANES]);
        shoup_mul_simd::<LANES>(v, w, wp, p_vec).copy_to_slice(&mut output[i..i + LANES]);
        i += LANES;
    }
}

#[inline(always)]
fn he_ntt_butterflies_simd<const LANES: usize>(
    output: &mut [u32],
    p: u32,
    tw_all_w: &[u32],
    tw_all_wp: &[u32],
) where
    LaneCount<LANES>: SupportedLaneCount,
{
    let n = output.len();
    let p_vec = Simd::<u32, LANES>::splat(p);

    ntt_stage_half1_simd4(output, p);
    if n >= 4 {
        ntt_stage_half2_simd4(output, p, tw_all_w[2], tw_all_w[3], tw_all_wp[2], tw_all_wp[3]);
    }

    let mut len = 8usize;
    while len <= n {
        let half = len >> 1;
        let tw_w = &tw_all_w[half..half + half];
        let tw_wp = &tw_all_wp[half..half + half];

        if half < LANES {
            let p4 = Simd::<u32, 4>::splat(p);
            let wv = Simd::<u32, 4>::from_slice(&tw_w[0..4]);
            let wpv = Simd::<u32, 4>::from_slice(&tw_wp[0..4]);
            let mut start = 0usize;
            while start < n {
                let u = Simd::<u32, 4>::from_slice(&output[start..start + 4]);
                let raw_v = Simd::<u32, 4>::from_slice(&output[start + 4..start + 8]);
                let v = shoup_mul_simd::<4>(raw_v, wv, wpv, p4);
                let sum = u + v;
                let out_u = sum.simd_ge(p4).select(sum - p4, sum);
                let out_v = u.simd_ge(v).select(u - v, u + p4 - v);
                out_u.copy_to_slice(&mut output[start..start + 4]);
                out_v.copy_to_slice(&mut output[start + 4..start + 8]);
                start += 8;
            }
        } else {
            let mut start = 0usize;
            while start < n {
                let mut j = 0usize;
                while j < half {
                    let iu = start + j;
                    let iv = iu + half;
                    let u = Simd::<u32, LANES>::from_slice(&output[iu..iu + LANES]);
                    let raw_v = Simd::<u32, LANES>::from_slice(&output[iv..iv + LANES]);
                    let wv = Simd::<u32, LANES>::from_slice(&tw_w[j..j + LANES]);
                    let wpv = Simd::<u32, LANES>::from_slice(&tw_wp[j..j + LANES]);
                    let v = shoup_mul_simd::<LANES>(raw_v, wv, wpv, p_vec);
                    let sum = u + v;
                    let out_u = sum.simd_ge(p_vec).select(sum - p_vec, sum);
                    let out_v = u.simd_ge(v).select(u - v, u + p_vec - v);
                    out_u.copy_to_slice(&mut output[iu..iu + LANES]);
                    out_v.copy_to_slice(&mut output[iv..iv + LANES]);
                    j += LANES;
                }
                start += len;
            }
        }
        len <<= 1;
    }
}

#[cfg(feature = "std")]
mod plan_cache {
    use super::*;
    use std::sync::OnceLock;

    struct OwnedPrimePlan {
        p: u32,
        psi_pows: Vec<u32>,
        psi_shoup: Vec<u32>,
        inv_psi_scaled: Vec<u32>,
        inv_psi_scaled_shoup: Vec<u32>,
        fwd_w: Vec<u32>,
        fwd_wp: Vec<u32>,
        inv_w: Vec<u32>,
        inv_wp: Vec<u32>,
    }

    struct OwnedPlanBank {
        n: usize,
        bit_rev: Vec<u16>,
        primes: [OwnedPrimePlan; 7],
    }

    impl OwnedPlanBank {
        fn build(n: usize) -> Self {
            let log_n = n.trailing_zeros();
            let bit_rev: Vec<u16> = (0..n).map(|i| bit_reverse(i, log_n) as u16).collect();
            let primes = core::array::from_fn(|pi| {
                let (p, g) = he_prime_and_root(n, pi);
                let mut psi_pows = vec![0u32; n];
                let mut psi_shoup = vec![0u32; n];
                let mut inv_psi_scaled = vec![0u32; n];
                let mut inv_psi_scaled_shoup = vec![0u32; n];
                let mut fwd_w = vec![0u32; n];
                let mut fwd_wp = vec![0u32; n];
                let mut inv_w = vec![0u32; n];
                let mut inv_wp = vec![0u32; n];
                fill_he_ntt_plan_tables(
                    n,
                    p,
                    g,
                    &mut psi_pows,
                    &mut psi_shoup,
                    &mut inv_psi_scaled,
                    &mut inv_psi_scaled_shoup,
                    &mut fwd_w,
                    &mut fwd_wp,
                    &mut inv_w,
                    &mut inv_wp,
                );
                OwnedPrimePlan {
                    p,
                    psi_pows,
                    psi_shoup,
                    inv_psi_scaled,
                    inv_psi_scaled_shoup,
                    fwd_w,
                    fwd_wp,
                    inv_w,
                    inv_wp,
                }
            });
            Self { n, bit_rev, primes }
        }

        fn as_ref(&self, prime_idx: usize) -> HeNttPlanRef<'_> {
            let pr = &self.primes[prime_idx];
            HeNttPlanRef {
                n: self.n,
                p: pr.p,
                bit_rev: &self.bit_rev,
                psi_pows: &pr.psi_pows,
                psi_shoup: &pr.psi_shoup,
                inv_psi_scaled: &pr.inv_psi_scaled,
                inv_psi_scaled_shoup: &pr.inv_psi_scaled_shoup,
                fwd_w: &pr.fwd_w,
                fwd_wp: &pr.fwd_wp,
                inv_w: &pr.inv_w,
                inv_wp: &pr.inv_wp,
            }
        }
    }

    static BANK_4096: OnceLock<OwnedPlanBank> = OnceLock::new();
    static BANK_8192: OnceLock<OwnedPlanBank> = OnceLock::new();

    #[inline]
    pub fn get_plan(n: usize, prime_idx: usize) -> Option<HeNttPlanRef<'static>> {
        match n {
            4096 => Some(BANK_4096.get_or_init(|| OwnedPlanBank::build(4096)).as_ref(prime_idx)),
            8192 => Some(BANK_8192.get_or_init(|| OwnedPlanBank::build(8192)).as_ref(prime_idx)),
            _ => None,
        }
    }
}

#[cfg(not(feature = "std"))]
mod plan_cache {
    use super::*;

    struct FixedPrimePlan {
        p: u32,
        psi_pows: [u32; 8192],
        psi_shoup: [u32; 8192],
        inv_psi_scaled: [u32; 8192],
        inv_psi_scaled_shoup: [u32; 8192],
        fwd_w: [u32; 8192],
        fwd_wp: [u32; 8192],
        inv_w: [u32; 8192],
        inv_wp: [u32; 8192],
    }

    impl FixedPrimePlan {
        const fn zeroed() -> Self {
            Self {
                p: 0,
                psi_pows: [0; 8192],
                psi_shoup: [0; 8192],
                inv_psi_scaled: [0; 8192],
                inv_psi_scaled_shoup: [0; 8192],
                fwd_w: [0; 8192],
                fwd_wp: [0; 8192],
                inv_w: [0; 8192],
                inv_wp: [0; 8192],
            }
        }
    }

    struct StaticPlanBank {
        cached_n: usize,
        ready: [bool; 7],
        bit_rev: [u16; 8192],
        primes: [FixedPrimePlan; 7],
    }

    // Zero-initialized BSS: occupies 0 bytes inside the compiled `.wasm` binary.
    static mut WASM_PLAN_BANK: StaticPlanBank = StaticPlanBank {
        cached_n: 0,
        ready: [false; 7],
        bit_rev: [0; 8192],
        primes: [
            FixedPrimePlan::zeroed(),
            FixedPrimePlan::zeroed(),
            FixedPrimePlan::zeroed(),
            FixedPrimePlan::zeroed(),
            FixedPrimePlan::zeroed(),
            FixedPrimePlan::zeroed(),
            FixedPrimePlan::zeroed(),
        ],
    };

    #[inline]
    pub fn get_plan(n: usize, prime_idx: usize) -> Option<HeNttPlanRef<'static>> {
        if (n != 4096 && n != 8192) || prime_idx >= 7 {
            return None;
        }
        unsafe {
            let bank = &mut *core::ptr::addr_of_mut!(WASM_PLAN_BANK);
            if bank.cached_n != n {
                bank.cached_n = n;
                bank.ready = [false; 7];
                let log_n = n.trailing_zeros();
                for i in 0..n {
                    bank.bit_rev[i] = bit_reverse(i, log_n) as u16;
                }
            }
            if !bank.ready[prime_idx] {
                let (p, g) = he_prime_and_root(n, prime_idx);
                let pr = &mut bank.primes[prime_idx];
                pr.p = p;
                fill_he_ntt_plan_tables(
                    n,
                    p,
                    g,
                    &mut pr.psi_pows[..n],
                    &mut pr.psi_shoup[..n],
                    &mut pr.inv_psi_scaled[..n],
                    &mut pr.inv_psi_scaled_shoup[..n],
                    &mut pr.fwd_w[..n],
                    &mut pr.fwd_wp[..n],
                    &mut pr.inv_w[..n],
                    &mut pr.inv_wp[..n],
                );
                bank.ready[prime_idx] = true;
            }
            let bank_ro = &*core::ptr::addr_of!(WASM_PLAN_BANK);
            let pr = &bank_ro.primes[prime_idx];
            Some(HeNttPlanRef {
                n,
                p: pr.p,
                bit_rev: &bank_ro.bit_rev[..n],
                psi_pows: &pr.psi_pows[..n],
                psi_shoup: &pr.psi_shoup[..n],
                inv_psi_scaled: &pr.inv_psi_scaled[..n],
                inv_psi_scaled_shoup: &pr.inv_psi_scaled_shoup[..n],
                fwd_w: &pr.fwd_w[..n],
                fwd_wp: &pr.fwd_wp[..n],
                inv_w: &pr.inv_w[..n],
                inv_wp: &pr.inv_wp[..n],
            })
        }
    }
}

/// Returns a cached precomputed `HeNttPlanRef` for `N = 4096` or `N = 8192` and `prime_idx in 0..7`.
#[inline]
pub fn cached_he_ntt_plan(n: usize, prime_idx: usize) -> Option<HeNttPlanRef<'static>> {
    plan_cache::get_plan(n, prime_idx)
}

/// Cached-plan forward NTT with automatic fallback to on-the-fly twiddles for non-standard `N`.
#[inline]
pub fn he_ntt_forward_cached_simd<const LANES: usize>(
    input: &[u32],
    output: &mut [u32],
    n: usize,
    prime_idx: usize,
) where
    LaneCount<LANES>: SupportedLaneCount,
{
    if let Some(plan) = cached_he_ntt_plan(n, prime_idx) {
        he_ntt_forward_with_plan_simd::<LANES>(input, output, plan);
    } else {
        let (p, g) = he_prime_and_root(n, prime_idx);
        he_ntt_forward_single_simd::<LANES>(&input[..n], &mut output[..n], p, g);
    }
}

/// Cached-plan inverse NTT with automatic fallback to on-the-fly twiddles for non-standard `N`.
#[inline]
pub fn he_ntt_inverse_cached_simd<const LANES: usize>(
    input: &[u32],
    output: &mut [u32],
    n: usize,
    prime_idx: usize,
) where
    LaneCount<LANES>: SupportedLaneCount,
{
    if let Some(plan) = cached_he_ntt_plan(n, prime_idx) {
        he_ntt_inverse_with_plan_simd::<LANES>(input, output, plan);
    } else {
        let (p, g) = he_prime_and_root(n, prime_idx);
        he_ntt_inverse_single_simd::<LANES>(&input[..n], &mut output[..n], p, g);
    }
}

