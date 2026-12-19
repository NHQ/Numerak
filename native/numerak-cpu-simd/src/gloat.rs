//! Pure-integer `core::simd` Gloat16 (`uniform_glog`) & Gloat8 (`swizzle_dyn`) ALU.
//!
//! Strictly zero IEEE-754 floating-point instructions in any SIMD kernel:
//!  - `gloat16_mul_uniform_simd`: 8-wide saturating integer add + sign XOR + zero/NaR select
//!  - `gloat16_div_uniform_simd`: 8-wide integer subtract + sign XOR (zero hardware division)
//!  - `gloat16_sqrt_uniform_simd` / `gloat16_rsqrt_uniform_simd`: 8-wide 1-cycle shift
//!  - `gloat16_add_uniform_lut_simd`: 8-wide Q16.16 Golden Gaussian Logarithm (`0-ULP` match with `GoldenGloat.js`)
//!  - `gloat8_mul_uniform_simd`: 16-wide `Simd<u8, 16>` multiply
//!  - `gloat8_add_pos_swizzle_simd`: 16-wide in-register `Simd::<u8, 16>::swizzle_dyn` (`tbl` / `vpshufb` / `i8x16.swizzle`)

use core::simd::cmp::{SimdOrd, SimdPartialEq, SimdPartialOrd};
use core::simd::num::{SimdInt, SimdUint};
use core::simd::Simd;

pub const GLOAT16_HALF: u16 = 0x8000;
pub const GLOAT16_QUARTER: u16 = 0x4000;
pub const GLOAT16_MAX_OFFSET: i32 = 0x3FFF;

pub const GLOAT8_HALF: u8 = 0x80;
pub const GLOAT8_QUARTER: u8 = 0x40;
pub const GLOAT8_MAX_OFFSET: i16 = 0x3F;

pub const Q16_ONE: i32 = 65536;
pub const C_Q16: i32 = 21478;
pub const DELTA_Q16: i32 = 44058;
pub const LOG2_Q16: i32 = 94400;

/// Exact 16-entry `Gloat8` (`P = 4` rungs/octave) positive Golden Gaussian Logarithm table:
/// `GLOAT8_PHI_PLUS_RUNGS[d] = round(4 * log_phi(1 + phi^(-d/4)))` for `d in 0..16`.
/// For `d >= 16` (`>= 4` octaves), `4 * log_phi(1 + phi^-4) = 1.13 -> 1`, and for `d >= 20` it is `0`.
/// Fits in a single 16-byte SIMD register for 1-instruction `swizzle_dyn` (`NEON tbl` / `AVX2 vpshufb` / `WASM i8x16.swizzle`).
pub const GLOAT8_PHI_PLUS_SWIZZLE16: [u8; 16] = [
    6, // d=0:  4 * log_phi(2)          = 5.76 -> 6
    5, // d=1:  4 * log_phi(1+phi^-0.25)= 5.29 -> 5
    5, // d=2:  4 * log_phi(1+phi^-0.50)= 4.83 -> 5
    4, // d=3:  4 * log_phi(1+phi^-0.75)= 4.41 -> 4
    4, // d=4:  4 * log_phi(1+phi^-1)   = 4.00 -> 4 (exact Phi_+(1) = 1 octave)
    4, // d=5:  4 * log_phi(1+phi^-1.25)= 3.63 -> 4
    3, // d=6:  4 * log_phi(1+phi^-1.50)= 3.28 -> 3
    3, // d=7:  4 * log_phi(1+phi^-1.75)= 2.97 -> 3
    3, // d=8:  4 * log_phi(1+phi^-2)   = 2.69 -> 3 (exact Phi_+(2) = 1 - C)
    2, // d=9:  4 * log_phi(1+phi^-2.25)= 2.43 -> 2
    2, // d=10: 4 * log_phi(1+phi^-2.50)= 2.20 -> 2
    2, // d=11: 4 * log_phi(1+phi^-2.75)= 1.98 -> 2
    2, // d=12: 4 * log_phi(1+phi^-3)   = 1.79 -> 2
    2, // d=13: 4 * log_phi(1+phi^-3.25)= 1.61 -> 2
    1, // d=14: 4 * log_phi(1+phi^-3.50)= 1.45 -> 1
    1, // d=15: 4 * log_phi(1+phi^-3.75)= 1.31 -> 1
];

#[inline(always)]
fn gloat16_neg_simd8(u: Simd<u16, 8>) -> Simd<u16, 8> {
    Simd::splat(0u16) - u
}

/// 8-wide pure-integer `Gloat16` (`uniform_glog`) multiplication.
/// 0-ULP bit-identical to `GoldenGloat.js::gloatMul(a, b, { width: 16, mode: 'uniform_glog' })`.
#[inline(always)]
pub fn gloat16_mul_vec8(a: Simd<u16, 8>, b: Simd<u16, 8>) -> Simd<u16, 8> {
    let zero = Simd::splat(0u16);
    let half = Simd::splat(GLOAT16_HALF);
    let quarter = Simd::splat(GLOAT16_QUARTER as i32);
    let max_off = Simd::splat(GLOAT16_MAX_OFFSET);
    let min_off = Simd::splat(-GLOAT16_MAX_OFFSET);

    let is_nar = a.simd_eq(half) | b.simd_eq(half);
    let is_zero = a.simd_eq(zero) | b.simd_eq(zero);

    let neg_a = (a & half).simd_ne(zero);
    let neg_b = (b & half).simd_ne(zero);
    let out_neg = neg_a ^ neg_b;

    let pa = neg_a.select(gloat16_neg_simd8(a), a);
    let pb = neg_b.select(gloat16_neg_simd8(b), b);

    let ka: Simd<i32, 8> = pa.cast::<i32>() - quarter;
    let kb: Simd<i32, 8> = pb.cast::<i32>() - quarter;
    let k_out = (ka + kb).simd_clamp(min_off, max_off);

    let pos_out: Simd<u16, 8> = (quarter + k_out).cast();
    let signed_out = out_neg.select(gloat16_neg_simd8(pos_out), pos_out);

    let with_zero = is_zero.select(zero, signed_out);
    is_nar.select(half, with_zero)
}

/// 8-wide pure-integer `Gloat16` (`uniform_glog`) lossless reciprocal `gloatRecip(u) = (0x8000 - u) & 0xFFFF`.
#[inline(always)]
pub fn gloat16_recip_vec8(u: Simd<u16, 8>) -> Simd<u16, 8> {
    Simd::splat(GLOAT16_HALF) - u
}

/// 8-wide pure-integer `Gloat16` (`uniform_glog`) division (`0` hardware division instructions).
/// 0-ULP bit-identical to `GoldenGloat.js::gloatDiv(a, b, { width: 16, mode: 'uniform_glog' })`.
#[inline(always)]
pub fn gloat16_div_vec8(a: Simd<u16, 8>, b: Simd<u16, 8>) -> Simd<u16, 8> {
    let zero = Simd::splat(0u16);
    let half = Simd::splat(GLOAT16_HALF);
    let is_nar = a.simd_eq(half) | b.simd_eq(half) | b.simd_eq(zero);
    let is_zero = a.simd_eq(zero);
    let prod = gloat16_mul_vec8(a, gloat16_recip_vec8(b));
    let with_zero = is_zero.select(zero, prod);
    is_nar.select(half, with_zero)
}

/// 8-wide pure-integer `Gloat16` (`uniform_glog`) square root (1 right-shift, 0 Newton steps).
/// 0-ULP bit-identical to `GoldenGloat.js::gloatSqrt(u, { width: 16, mode: 'uniform_glog' })`.
#[inline(always)]
pub fn gloat16_sqrt_vec8(u: Simd<u16, 8>) -> Simd<u16, 8> {
    let zero = Simd::splat(0u16);
    let half = Simd::splat(GLOAT16_HALF);
    let quarter = Simd::splat(GLOAT16_QUARTER as i32);

    let is_zero = u.simd_eq(zero);
    let is_nar_or_neg = (u & half).simd_ne(zero);

    let k: Simd<i32, 8> = u.cast::<i32>() - quarter;
    let neg_k = k.simd_lt(Simd::splat(0));
    let pos_half = (k + Simd::splat(1)) >> Simd::splat(1);
    let neg_half = -((-k + Simd::splat(1)) >> Simd::splat(1));
    let k_half = neg_k.select(neg_half, pos_half);
    let res: Simd<u16, 8> = (quarter + k_half).cast();

    let with_nar = is_nar_or_neg.select(half, res);
    is_zero.select(zero, with_nar)
}

/// 8-wide pure-integer `Gloat16` (`uniform_glog`) reciprocal square root (`1/sqrt(x)`).
/// 0-ULP bit-identical to `GoldenGloat.js::gloatRsqrt(u, { width: 16, mode: 'uniform_glog' })`.
#[inline(always)]
pub fn gloat16_rsqrt_vec8(u: Simd<u16, 8>) -> Simd<u16, 8> {
    let zero = Simd::splat(0u16);
    let half = Simd::splat(GLOAT16_HALF);
    let quarter = Simd::splat(GLOAT16_QUARTER as i32);

    let is_invalid = u.simd_eq(zero) | (u & half).simd_ne(zero);
    let neg_k: Simd<i32, 8> = quarter - u.cast::<i32>();
    let is_neg = neg_k.simd_lt(Simd::splat(0));
    let pos_half = (neg_k + Simd::splat(1)) >> Simd::splat(1);
    let neg_half = -((-neg_k + Simd::splat(1)) >> Simd::splat(1));
    let half_neg = is_neg.select(neg_half, pos_half);
    let res: Simd<u16, 8> = (quarter + half_neg).cast();

    is_invalid.select(half, res)
}

/// Batch slice wrappers for `Gloat16` (`uniform_glog`) `mul`, `div`, `sqrt`, `rsqrt`.
pub fn gloat16_mul_slice_simd(a: &[u16], b: &[u16], out: &mut [u16]) {
    let n = a.len().min(b.len()).min(out.len());
    let mut i = 0usize;
    while i + 8 <= n {
        let va = Simd::<u16, 8>::from_slice(&a[i..i + 8]);
        let vb = Simd::<u16, 8>::from_slice(&b[i..i + 8]);
        gloat16_mul_vec8(va, vb).copy_to_slice(&mut out[i..i + 8]);
        i += 8;
    }
    if i < n {
        let mut ta = [0u16; 8];
        let mut tb = [0u16; 8];
        let rem = n - i;
        ta[..rem].copy_from_slice(&a[i..n]);
        tb[..rem].copy_from_slice(&b[i..n]);
        let res = gloat16_mul_vec8(Simd::from_array(ta), Simd::from_array(tb)).to_array();
        out[i..n].copy_from_slice(&res[..rem]);
    }
}

pub fn gloat16_div_slice_simd(a: &[u16], b: &[u16], out: &mut [u16]) {
    let n = a.len().min(b.len()).min(out.len());
    let mut i = 0usize;
    while i + 8 <= n {
        let va = Simd::<u16, 8>::from_slice(&a[i..i + 8]);
        let vb = Simd::<u16, 8>::from_slice(&b[i..i + 8]);
        gloat16_div_vec8(va, vb).copy_to_slice(&mut out[i..i + 8]);
        i += 8;
    }
    if i < n {
        let mut ta = [0u16; 8];
        let mut tb = [0u16; 8];
        let rem = n - i;
        ta[..rem].copy_from_slice(&a[i..n]);
        tb[..rem].copy_from_slice(&b[i..n]);
        let res = gloat16_div_vec8(Simd::from_array(ta), Simd::from_array(tb)).to_array();
        out[i..n].copy_from_slice(&res[..rem]);
    }
}

pub fn gloat16_sqrt_slice_simd(a: &[u16], out: &mut [u16]) {
    let n = a.len().min(out.len());
    let mut i = 0usize;
    while i + 8 <= n {
        let va = Simd::<u16, 8>::from_slice(&a[i..i + 8]);
        gloat16_sqrt_vec8(va).copy_to_slice(&mut out[i..i + 8]);
        i += 8;
    }
    if i < n {
        let mut ta = [0u16; 8];
        let rem = n - i;
        ta[..rem].copy_from_slice(&a[i..n]);
        let res = gloat16_sqrt_vec8(Simd::from_array(ta)).to_array();
        out[i..n].copy_from_slice(&res[..rem]);
    }
}

pub fn gloat16_rsqrt_slice_simd(a: &[u16], out: &mut [u16]) {
    let n = a.len().min(out.len());
    let mut i = 0usize;
    while i + 8 <= n {
        let va = Simd::<u16, 8>::from_slice(&a[i..i + 8]);
        gloat16_rsqrt_vec8(va).copy_to_slice(&mut out[i..i + 8]);
        i += 8;
    }
    if i < n {
        let mut ta = [0u16; 8];
        let rem = n - i;
        ta[..rem].copy_from_slice(&a[i..n]);
        let res = gloat16_rsqrt_vec8(Simd::from_array(ta)).to_array();
        out[i..n].copy_from_slice(&res[..rem]);
    }
}

/// 8-wide pure-integer `Gloat16` (`uniform_glog`, `P = 256` or `P = 252`) addition using
/// Q16.16 Golden Gaussian Logarithm tables (`phi_plus_lut`, `phi_minus_lut`, length `9217`).
/// Uses pure integer `Simd<i32, 8>` interpolation and `Simd::gather_or_default`, matching
/// `GoldenGloat.js::gloatAdd` (`0-ULP`) across all finite inputs, zeros, cancellations, and `NaR`.
pub fn gloat16_add_uniform_slice_simd(
    a: &[u16],
    b: &[u16],
    out: &mut [u16],
    p_subrungs: u32,
    phi_plus_lut: &[i32],
    phi_minus_lut: &[i32],
) {
    let n = a.len().min(b.len()).min(out.len());
    let zero = Simd::<u16, 8>::splat(0);
    let half = Simd::<u16, 8>::splat(GLOAT16_HALF);
    let quarter = Simd::<i32, 8>::splat(GLOAT16_QUARTER as i32);
    let max_off = Simd::<i32, 8>::splat(GLOAT16_MAX_OFFSET);
    let max_q16 = Simd::<i32, 8>::splat(36 << 16);
    let min_l_out = Simd::<i32, 8>::splat(-(GLOAT16_MAX_OFFSET << 16) * 2);
    let is_p256 = p_subrungs == 256;

    let mut i = 0usize;
    while i < n {
        let rem = (n - i).min(8);
        let mut ta = [0u16; 8];
        let mut tb = [0u16; 8];
        ta[..rem].copy_from_slice(&a[i..i + rem]);
        tb[..rem].copy_from_slice(&b[i..i + rem]);
        let va = Simd::from_array(ta);
        let vb = Simd::from_array(tb);

        let is_nar = va.simd_eq(half) | vb.simd_eq(half);
        let a_zero = va.simd_eq(zero);
        let b_zero = vb.simd_eq(zero);
        let is_cancel = vb.simd_eq(gloat16_neg_simd8(va));

        let neg_a = (va & half).simd_ne(zero);
        let neg_b = (vb & half).simd_ne(zero);
        let pa = neg_a.select(gloat16_neg_simd8(va), va);
        let pb = neg_b.select(gloat16_neg_simd8(vb), vb);

        let b_gt_a = pb.simd_gt(pa);
        let p_hi = b_gt_a.select(pb, pa);
        let p_lo = b_gt_a.select(pa, pb);
        let out_neg = (b_gt_a & neg_b) | (!b_gt_a & neg_a);
        let same_sign32 = (!(neg_a ^ neg_b)).cast::<i32>();

        let k_hi: Simd<i32, 8> = p_hi.cast::<i32>() - quarter;
        let k_lo: Simd<i32, 8> = p_lo.cast::<i32>() - quarter;

        // Convert offset k -> Q16.16 log_phi (exact shift for P = 256, integer round-half-up for general P)
        let (l_hi, l_lo) = if is_p256 {
            (k_hi << Simd::splat(8), k_lo << Simd::splat(8))
        } else {
            let p64 = p_subrungs as i64;
            let half_p = p64 >> 1;
            let mut hi_arr = [0i32; 8];
            let mut lo_arr = [0i32; 8];
            let kha = k_hi.to_array();
            let kla = k_lo.to_array();
            for lane in 0..8 {
                let sh = if kha[lane] < 0 { -1 } else { 1 };
                let ah = (kha[lane] as i64).abs();
                hi_arr[lane] = (sh * ((ah * 65536 + half_p) / p64)) as i32;
                let sl = if kla[lane] < 0 { -1 } else { 1 };
                let al = (kla[lane] as i64).abs();
                lo_arr[lane] = (sl * ((al * 65536 + half_p) / p64)) as i32;
            }
            (Simd::from_array(hi_arr), Simd::from_array(lo_arr))
        };

        let delta = (l_hi - l_lo).simd_max(Simd::splat(0));
        let in_range = delta.simd_lt(max_q16);
        let scaled_i32 = (delta >> Simd::splat(8)).simd_clamp(Simd::splat(0), Simd::splat(9215));
        let idx0: Simd<usize, 8> = scaled_i32.cast();
        let idx1: Simd<usize, 8> = idx0 + Simd::splat(1);
        let frac = delta & Simd::splat(0xFF);

        // Gather + linear interpolation in `Simd<i32, 8>` for both Phi_+ and Phi_-
        let yp0 = Simd::gather_or_default(phi_plus_lut, idx0);
        let yp1 = Simd::gather_or_default(phi_plus_lut, idx1);
        let phi_p_interp = yp0 + (((yp1 - yp0) * frac + Simd::splat(128)) >> Simd::splat(8));
        let phi_p = delta.simd_eq(Simd::splat(0)).select(
            Simd::splat(LOG2_Q16),
            delta.simd_eq(Simd::splat(Q16_ONE)).select(
                Simd::splat(Q16_ONE),
                delta.simd_eq(Simd::splat(2 * Q16_ONE)).select(
                    Simd::splat(DELTA_Q16),
                    in_range.select(phi_p_interp, Simd::splat(0)),
                ),
            ),
        );

        let ym0 = Simd::gather_or_default(phi_minus_lut, idx0);
        let ym1 = Simd::gather_or_default(phi_minus_lut, idx1);
        let phi_m_interp = ym0 + (((ym1 - ym0) * frac + Simd::splat(128)) >> Simd::splat(8));
        let phi_m = delta.simd_eq(Simd::splat(Q16_ONE)).select(
            Simd::splat(-2 * Q16_ONE),
            delta.simd_eq(Simd::splat(2 * Q16_ONE)).select(
                Simd::splat(-Q16_ONE),
                delta.simd_eq(Simd::splat(4 * Q16_ONE)).select(
                    Simd::splat(-C_Q16),
                    in_range.select(phi_m_interp, Simd::splat(0)),
                ),
            ),
        );

        let corr = same_sign32.select(phi_p, phi_m);
        let l_out = l_hi + corr;
        let underflow = l_out.simd_le(min_l_out).cast::<i16>();

        // Convert Q16.16 l_out -> offset k_out
        let abs_l: Simd<u64, 8> = l_out.abs().cast();
        let raw_ak: Simd<i32, 8> = ((abs_l * Simd::splat(p_subrungs as u64) + Simd::splat(32768))
            >> Simd::splat(16))
            .cast();
        let ak = raw_ak.simd_min(max_off);
        let k_out = l_out.simd_lt(Simd::splat(0)).select(-ak, ak);
        let pos_out: Simd<u16, 8> = (quarter + k_out).cast();
        let signed_out = out_neg.select(gloat16_neg_simd8(pos_out), pos_out);

        let mut res = underflow.select(zero, signed_out);
        res = is_cancel.select(zero, res);
        res = b_zero.select(va, res);
        res = a_zero.select(vb, res);
        res = is_nar.select(half, res);

        let arr = res.to_array();
        out[i..i + rem].copy_from_slice(&arr[..rem]);
        i += rem;
    }
}

// ============================================================================
// 16-Wide Pure-Integer Gloat8 SIMD ALU (`Simd<u8, 16>` + `swizzle_dyn` LUT)
// ============================================================================

/// 16-wide pure-integer `Gloat8` (`uniform_glog`, `P = 4` rungs/octave) multiplication.
#[inline(always)]
pub fn gloat8_mul_vec16(a: Simd<u8, 16>, b: Simd<u8, 16>) -> Simd<u8, 16> {
    let zero = Simd::splat(0u8);
    let half = Simd::splat(GLOAT8_HALF);
    let quarter = Simd::splat(GLOAT8_QUARTER as i16);
    let max_off = Simd::splat(GLOAT8_MAX_OFFSET);
    let min_off = Simd::splat(-GLOAT8_MAX_OFFSET);

    let is_nar = a.simd_eq(half) | b.simd_eq(half);
    let is_zero = a.simd_eq(zero) | b.simd_eq(zero);
    let neg_a = (a & half).simd_ne(zero);
    let neg_b = (b & half).simd_ne(zero);
    let out_neg = neg_a ^ neg_b;

    let pa = neg_a.select(zero - a, a);
    let pb = neg_b.select(zero - b, b);

    let ka: Simd<i16, 16> = pa.cast::<i16>() - quarter;
    let kb: Simd<i16, 16> = pb.cast::<i16>() - quarter;
    let k_out = (ka + kb).simd_clamp(min_off, max_off);

    let pos_out: Simd<u8, 16> = (quarter + k_out).cast();
    let signed_out = out_neg.select(zero - pos_out, pos_out);
    is_nar.select(half, is_zero.select(zero, signed_out))
}

pub fn gloat8_mul_slice_simd(a: &[u8], b: &[u8], out: &mut [u8]) {
    let n = a.len().min(b.len()).min(out.len());
    let mut i = 0usize;
    while i + 16 <= n {
        let va = Simd::<u8, 16>::from_slice(&a[i..i + 16]);
        let vb = Simd::<u8, 16>::from_slice(&b[i..i + 16]);
        gloat8_mul_vec16(va, vb).copy_to_slice(&mut out[i..i + 16]);
        i += 16;
    }
    if i < n {
        let mut ta = [0u8; 16];
        let mut tb = [0u8; 16];
        let rem = n - i;
        ta[..rem].copy_from_slice(&a[i..n]);
        tb[..rem].copy_from_slice(&b[i..n]);
        let res = gloat8_mul_vec16(Simd::from_array(ta), Simd::from_array(tb)).to_array();
        out[i..n].copy_from_slice(&res[..rem]);
    }
}

/// 16-wide zero-memory-gather `Gloat8` positive addition using `Simd::<u8, 16>::swizzle_dyn`.
/// Lowers to a single hardware `tbl` (ARM64 NEON), `vpshufb` (AVX2), or `i8x16.swizzle` (WASM `simd128`).
#[inline(always)]
pub fn gloat8_add_pos_swizzle_vec16(a: Simd<u8, 16>, b: Simd<u8, 16>) -> Simd<u8, 16> {
    let zero = Simd::splat(0u8);
    let max_pos = Simd::splat(0x7Fu8);
    let lut = Simd::from_array(GLOAT8_PHI_PLUS_SWIZZLE16);

    let hi = a.simd_max(b);
    let lo = a.simd_min(b);
    let delta = hi - lo;
    // swizzle_dyn returns 0 for any index >= 16 on every target (exact for delta >= 16 except 16..19 = 1)
    let corr_lut = lut.swizzle_dyn(delta);
    let tail_one = (delta.simd_ge(Simd::splat(16)) & delta.simd_lt(Simd::splat(20)))
        .select(Simd::splat(1u8), zero);
    let corr = corr_lut | tail_one;
    let sum = hi.saturating_add(corr).simd_min(max_pos);

    let res = b.simd_eq(zero).select(a, sum);
    a.simd_eq(zero).select(b, res)
}

pub fn gloat8_add_pos_swizzle_slice_simd(a: &[u8], b: &[u8], out: &mut [u8]) {
    let n = a.len().min(b.len()).min(out.len());
    let mut i = 0usize;
    while i + 16 <= n {
        let va = Simd::<u8, 16>::from_slice(&a[i..i + 16]);
        let vb = Simd::<u8, 16>::from_slice(&b[i..i + 16]);
        gloat8_add_pos_swizzle_vec16(va, vb).copy_to_slice(&mut out[i..i + 16]);
        i += 16;
    }
    if i < n {
        let mut ta = [0u8; 16];
        let mut tb = [0u8; 16];
        let rem = n - i;
        ta[..rem].copy_from_slice(&a[i..n]);
        tb[..rem].copy_from_slice(&b[i..n]);
        let res = gloat8_add_pos_swizzle_vec16(Simd::from_array(ta), Simd::from_array(tb)).to_array();
        out[i..n].copy_from_slice(&res[..rem]);
    }
}
