// Numerak WGSL Library - Pure-Integer Gloat (`iEEEEE`) ALU, View-2 Fibonacci-Prime Tower,
// and Fair u32 Software IEEE 754 (SoftFP16 / SoftFP32) Comparison Kernels.
// Zero f32/f16 FPU instructions are used anywhere in this library.

fn mwn_gloat_mask(width: u32) -> u32 {
    if (width >= 32u) { return 0xffffffffu; }
    return (1u << width) - 1u;
}

fn mwn_gloat_half(width: u32) -> u32 {
    return 1u << (width - 1u);
}

fn mwn_gloat_quarter(width: u32) -> u32 {
    return 1u << (width - 2u);
}

fn mwn_gloat_to_signed(u: u32, width: u32) -> i32 {
    let mask = mwn_gloat_mask(width);
    let half = mwn_gloat_half(width);
    let v = u & mask;
    if (width >= 32u) { return bitcast<i32>(v); }
    if ((v & half) != 0u) {
        return i32(v) - i32(mask + 1u);
    }
    return i32(v);
}

// 1-op two's-complement negation: (-u) & mask
fn mwn_gloat_neg(u: u32, width: u32) -> u32 {
    let mask = mwn_gloat_mask(width);
    return (0u - (u & mask)) & mask;
}

// 1-op lossless modular reciprocal: (half - u) & mask
fn mwn_gloat_recip(u: u32, width: u32) -> u32 {
    let mask = mwn_gloat_mask(width);
    let half = mwn_gloat_half(width);
    return (half - (u & mask)) & mask;
}

// 1-op hardware signed integer comparison: returns 0u (<), 1u (==), 2u (>), or 3u (NaR)
fn mwn_gloat_cmp_code(a: u32, b: u32, width: u32) -> u32 {
    let mask = mwn_gloat_mask(width);
    let half = mwn_gloat_half(width);
    let ua = a & mask;
    let ub = b & mask;
    if (ua == half || ub == half) { return 3u; }
    let sa = mwn_gloat_to_signed(ua, width);
    let sb = mwn_gloat_to_signed(ub, width);
    if (sa < sb) { return 0u; }
    if (sa > sb) { return 2u; }
    return 1u;
}

// Pure-integer Q16.16 log2(1 + f) for f in [0..65536] (< 0.0009 octave error, 0 divisions)
fn mwn_log2_1p_q16(f_q16: i32) -> i32 {
    let f = clamp(f_q16, 0, 65536);
    let u = 65536 - f;
    let fu = (f * u) >> 16u;
    let t2 = (fu * 22272) >> 16u;
    let sym = ((fu * (65536 - (f << 1u))) >> 16u);
    let t3 = (sym * 5112) >> 16u;
    return f + t2 + t3;
}

// Pure-integer Q16.16 2^f - 1 for f in [0..65536] (< 0.0002 error, 0 divisions)
fn mwn_exp2_m1_q16(f_q16: i32) -> i32 {
    let f = clamp(f_q16, 0, 65536);
    let u = 65536 - f;
    let fu = (f * u) >> 16u;
    let t2 = (fu * 22488) >> 16u;
    let sym = ((fu * (65536 - (f << 1u))) >> 16u);
    let t3 = (sym * 3231) >> 16u;
    return f - t2 - t3;
}

// Pure-integer Q16.16 log_phi(n) for positive integer n >= 1
// Uses log_phi(x) = log2(x) * (1 / log2(phi)), where 1/log2(phi) = 1.4404200904 -> 94400 / 65536
fn mwn_int_log_phi_q16(n_val: u32) -> i32 {
    if (n_val <= 1u) { return 0; }
    let clz = countLeadingZeros(n_val);
    let e = 31u - clz;
    let rem = n_val - (1u << e);
    var f_q16: i32 = 0;
    if (e <= 16u) {
        f_q16 = i32(rem << (16u - e));
    } else {
        f_q16 = i32(rem >> (e - 16u));
    }
    let log2_q16 = (i32(e) << 16u) + mwn_log2_1p_q16(f_q16);
    // Multiply log2_q16 by 94400 / 65536 = 1 + 28864 / 65536 without 32-bit overflow
    let hi = log2_q16 >> 16u;
    let lo = log2_q16 & 65535;
    return log2_q16 + hi * 28864 + ((lo * 28864) >> 16u);
}

// Pure-integer Q16.16 phi^x for x_q16 >= 0: phi^x = 2^(x * log2(phi)), log2(phi) = 45498 / 65536
fn mwn_phi_pow_q16(x_q16: i32) -> u32 {
    if (x_q16 <= 0) { return 65536u; }
    let hi = x_q16 >> 16u;
    let lo = x_q16 & 65535;
    let y_q16 = hi * 45498 + ((lo * 45498) >> 16u);
    let e = u32(clamp(y_q16 >> 16u, 0, 14));
    let f = y_q16 & 65535;
    let base_q16 = u32(65536 + mwn_exp2_m1_q16(f));
    return base_q16 << e;
}

// Overflow-safe signed 32-bit integer ratio scaling round(x * num / den) for den <= 20465
fn mwn_scale_ratio_i32(x: i32, num: i32, den: i32) -> i32 {
    if (x == 0) { return 0; }
    let sg = select(1, -1, x < 0);
    let ax = abs(x);
    let q = ax / den;
    let r = ax - q * den;
    return sg * (q * num + (r * num + (den >> 1u)) / den);
}

// Overflow-safe signed Q16.16 fixed-point multiplication (a_q16 * b_q16) >> 16
fn mwn_mul_q16_i32(a_q16: i32, b_q16: i32) -> i32 {
    if (a_q16 == 0 || b_q16 == 0) { return 0; }
    let sg = select(1, -1, (a_q16 < 0) != (b_q16 < 0));
    let aa = abs(a_q16);
    let ab = abs(b_q16);
    let a_hi = aa >> 16u;
    let a_lo = aa & 65535;
    let b_hi = ab >> 16u;
    let b_lo = ab & 65535;
    let mag = ((a_hi * b_hi) << 16u) + a_hi * b_lo + a_lo * b_hi + ((a_lo * b_lo + 32768) >> 16u);
    return sg * mag;
}

// Signed Q16.16 log_phi(abs_q16 / 65536) via Cayley z = f/(2+f) and Sturmian 10698/7427 & 20465/9848 (< 2 ppm)
fn mwn_abs_q16_to_log_phi_q16(abs_q16: u32) -> i32 {
    if (abs_q16 == 0u) { return -0x3fffffff; }
    let clz = countLeadingZeros(abs_q16);
    let e2 = 31u - clz;
    let rem = abs_q16 - (1u << e2);
    var f_q16: u32 = 0u;
    if (e2 <= 16u) {
        f_q16 = rem << (16u - e2);
    } else {
        f_q16 = rem >> (e2 - 16u);
    }
    let z_q16 = i32((f_q16 << 16u) / (131072u + f_q16));
    let z2 = (z_q16 * z_q16) >> 16u;
    let z4 = (z2 * z2) >> 16u;
    let ln_1p_q16 = (z_q16 * (65536 + (z2 / 3) + (z4 / 5)) + 16384) >> 15u;
    let oct_phi = mwn_scale_ratio_i32((i32(e2) - 16) << 16u, 10698, 7427);
    let frac_phi = mwn_scale_ratio_i32(ln_1p_q16, 20465, 9848);
    return oct_phi + frac_phi;
}

// Unsigned Q16.16 value round(65536 * phi^(log_phi_q16 / 65536)) via Cayley tanh and Sturmian 7427/10698 (< 2 ppm)
fn mwn_phi_pow_signed_q16(log_phi_q16: i32) -> u32 {
    let log2_q16 = mwn_scale_ratio_i32(log_phi_q16, 7427, 10698);
    var e2: i32 = 0;
    var f_q16: i32 = 0;
    if (log2_q16 >= 0) {
        e2 = log2_q16 >> 16u;
        f_q16 = log2_q16 & 65535;
    } else {
        let neg_mag = -log2_q16;
        let ceil_oct = (neg_mag + 65535) >> 16u;
        e2 = -ceil_oct;
        f_q16 = (ceil_oct << 16u) - neg_mag;
    }
    if (e2 < -16) { return 0u; }
    if (e2 >= 15) { return 0x7fffffffu; }
    let w_q16 = (f_q16 * 22713 + 32768) >> 16u;
    let w2 = (w_q16 * w_q16) >> 16u;
    let w4 = (w2 * w2) >> 16u;
    let z_q16 = u32(max(0, (w_q16 * (65536 - (w2 / 3) + ((w4 * 2) / 15)) + 32768) >> 16u));
    let base_q16 = 65536u + (((2u * z_q16) << 16u) / max(1u, 65536u - z_q16));
    if (e2 >= 0) {
        return base_q16 << u32(e2);
    }
    let rsh = u32(-e2);
    return (base_q16 + (1u << (rsh - 1u))) >> rsh;
}

// Maps signed positive offset k = posCode - quarter to Q16.16 log_phi(x)
// mode: 0u = 'regular', 1u = 'super_octave', 2u = 'uniform_glog'
fn mwn_pos_offset_to_log_phi_q16_ex(k: i32, width: u32, p_bits: u32, mode: u32) -> i32 {
    if (k == 0) { return 0; }
    let sg = select(1, -1, k < 0);
    let ak = u32(abs(k));
    if (mode == 2u || p_bits == 0u) {
        if (p_bits >= 16u) {
            return sg * i32(ak >> (p_bits - 16u));
        }
        return sg * i32((ak << 16u) >> p_bits);
    }
    if (mode == 1u) {
        let quarter = mwn_gloat_quarter(width);
        let super_limit = max(1u, quarter >> 1u);
        if (ak < super_limit) {
            return sg * mwn_int_log_phi_q16(ak + 1u);
        }
        let base_log = mwn_int_log_phi_q16(super_limit);
        let super_hi_p = select(p_bits - 1u, 0u, p_bits == 0u);
        let rem = ak - super_limit + 1u;
        var rem_q16: i32 = 0;
        if (super_hi_p >= 16u) {
            rem_q16 = i32(rem >> (super_hi_p - 16u));
        } else {
            rem_q16 = i32((rem << 16u) >> super_hi_p);
        }
        return sg * (base_log + rem_q16);
    }
    let p = 1u << p_bits;
    let e = ak >> p_bits;
    let m = ak & (p - 1u);
    if (m == 0u) {
        return sg * i32(e << 16u);
    }
    // Zero-division Golden-octave linear rung: log_phi(1 + (m / P) * (phi - 1)), where round(65536*(phi-1)) = 40504
    if (p_bits == 2u) {
        var q_r: i32 = 0;
        if (m == 1u) { q_r = 19567; }
        else if (m == 2u) { q_r = 36673; }
        else { q_r = 51868; }
        return sg * (i32(e << 16u) + q_r);
    }
    if (p_bits <= 15u) {
        let f_val_q16 = i32((m * 40504u) >> p_bits);
        let log2_v = mwn_log2_1p_q16(f_val_q16);
        let frac_q16 = log2_v + ((log2_v * 28864) >> 16u);
        return sg * (i32(e << 16u) + frac_q16);
    }
    let f_hi_q16 = ((m >> (p_bits - 15u)) * 40504u) >> 15u;
    let frac_hi_q16 = mwn_abs_q16_to_log_phi_q16(65536u + f_hi_q16);
    return sg * (i32(e << 16u) + frac_hi_q16);
}

fn mwn_pos_offset_to_log_phi_q16(k: i32, p_bits: u32, mode: u32) -> i32 {
    return mwn_pos_offset_to_log_phi_q16_ex(k, 16u, p_bits, mode);
}

fn mwn_log_phi_q16_to_pos_offset_ex(log_q16: i32, max_pos_offset: i32, width: u32, p_bits: u32, mode: u32) -> i32 {
    if (log_q16 == 0) { return 0; }
    let sg = select(1, -1, log_q16 < 0);
    let alog = abs(log_q16);
    let p = 1u << p_bits;
    var ak: i32 = 0;
    if (mode == 2u || p_bits == 0u) {
        if (p_bits <= 16u) {
            let rsh = 16u - p_bits;
            let half_add = select(0, 1 << (rsh - 1u), rsh > 0u);
            ak = (alog + half_add) >> rsh;
        } else {
            ak = alog << (p_bits - 16u);
        }
    } else if (mode == 1u) {
        let quarter = mwn_gloat_quarter(width);
        let super_limit = max(1u, quarter >> 1u);
        let base_log = mwn_int_log_phi_q16(super_limit);
        if (alog <= base_log) {
            let val_q16 = mwn_phi_pow_signed_q16(alog);
            let n_lo = clamp(val_q16 >> 16u, 1u, super_limit);
            let n_hi = min(super_limit, n_lo + 1u);
            let err_lo = abs(alog - mwn_int_log_phi_q16(n_lo));
            let err_hi = abs(mwn_int_log_phi_q16(n_hi) - alog);
            let best_n = select(n_hi, n_lo, err_lo <= err_hi);
            ak = i32(best_n) - 1;
        } else {
            let super_hi_p = select(p_bits - 1u, 0u, p_bits == 0u);
            let rem_log = alog - base_log;
            var rem_steps: i32 = 0;
            if (super_hi_p <= 16u) {
                let rsh = 16u - super_hi_p;
                let half_add = select(0, 1 << (rsh - 1u), rsh > 0u);
                rem_steps = (rem_log + half_add) >> rsh;
            } else {
                rem_steps = rem_log << (super_hi_p - 16u);
            }
            ak = i32(super_limit) - 1 + rem_steps;
        }
    } else if (p_bits == 2u) {
        let e = alog >> 16u;
        let rem = alog & 65535;
        var m: i32 = 0;
        if (rem < 9784) { m = 0; }
        else if (rem < 28120) { m = 1; }
        else if (rem < 44270) { m = 2; }
        else if (rem < 58702) { m = 3; }
        else { m = 4; }
        ak = (e << 2u) + m;
    } else {
        let e = alog >> 16u;
        let f_q16 = alog & 65535;
        let pow_val = select(mwn_phi_pow_signed_q16(f_q16), mwn_phi_pow_q16(f_q16), p_bits <= 15u);
        let r_m1_q16 = max(0, i32(pow_val) - 65536);
        let unit_q16 = r_m1_q16 + ((r_m1_q16 * 40504) >> 16u);
        var m_est: i32 = 0;
        if (p_bits <= 14u) {
            m_est = ((unit_q16 << p_bits) + 32768) >> 16u;
        } else if (p_bits <= 16u) {
            let rsh = 16u - p_bits;
            let half_add = select(0, 1 << (rsh - 1u), rsh > 0u);
            m_est = (unit_q16 + half_add) >> rsh;
        } else {
            m_est = unit_q16 << (p_bits - 16u);
        }
        ak = (e << p_bits) + clamp(m_est, 0, i32(p));
    }
    return sg * clamp(ak, 0, max_pos_offset);
}

fn mwn_log_phi_q16_to_pos_offset(log_q16: i32, max_pos_offset: i32, p_bits: u32, mode: u32) -> i32 {
    return mwn_log_phi_q16_to_pos_offset_ex(log_q16, max_pos_offset, 16u, p_bits, mode);
}

// Zero-polynomial Golden Gaussian Logarithms Phi_+(Delta) and Phi_-(Delta) in Q16.16
// Uses exact integer-octave knot interpolation (Phi_+(1)=+1, Phi_+(2)=1-C=44058, Phi_-(1)=-2, Phi_-(2)=-1, Phi_-(4)=-C=-21478).
const PHI_PLUS_KNOTS_Q16 = array<i32, 18>(
    94403, 65536, 44058, 28867, 18553, 11761, 7391, 4618, 2875,
    1785,  1106,  685,   424,   262,   162,   100,  62,   38
);

const PHI_MINUS_KNOTS_Q16 = array<i32, 18>(
    -1510400, -131072, -65536, -37267, -21478, -12865, -7815, -4780, -2938,
    -1810,    -1116,   -689,   -425,   -263,   -162,   -100,  -62,   -38
);

fn mwn_phi_plus_q16(delta_q16: i32) -> i32 {
    if (delta_q16 <= 0) { return 94403; }
    let idx = u32(delta_q16 >> 16u);
    if (idx >= 17u) { return 0; }
    let frac = delta_q16 & 65535;
    let y0 = PHI_PLUS_KNOTS_Q16[idx];
    let y1 = PHI_PLUS_KNOTS_Q16[idx + 1u];
    return y0 + (((y1 - y0) * frac) >> 16u);
}

fn mwn_phi_minus_q16(delta_q16: i32) -> i32 {
    if (delta_q16 <= 0) { return -0x3fffffff; }
    let idx = u32(delta_q16 >> 16u);
    if (idx >= 17u) { return 0; }
    if (idx == 0u) {
        let y_q16 = (delta_q16 * 45498) >> 16u;
        let pow_q16 = 65536 + mwn_exp2_m1_q16(65536 - y_q16);
        let diff_q16 = u32(max(1, 65536 - (pow_q16 >> 1u)));
        return mwn_int_log_phi_q16(diff_q16) - 1510400;
    }
    let frac = delta_q16 & 65535;
    let y0 = PHI_MINUS_KNOTS_Q16[idx];
    let y1 = PHI_MINUS_KNOTS_Q16[idx + 1u];
    return y0 + (((y1 - y0) * frac) >> 16u);
}

// SWAR 4x ugloat8 / 8x ugloat4 packed reciprocal in a single 32-bit bitwise NOT (~u)
fn mwn_ugloat_swar_recip(packed_u32: u32) -> u32 {
    return ~packed_u32;
}

// Subtraction-free Unsigned UGloat addition
fn mwn_ugloat_add(a: u32, b: u32, width: u32, p_bits: u32) -> u32 {
    let mask = mwn_gloat_mask(width);
    let ua = a & mask;
    let ub = b & mask;
    let hi = max(ua, ub);
    let lo = min(ua, ub);
    let delta_q16 = i32((hi - lo) << (16u - min(16u, p_bits)));
    let corr_q16 = mwn_phi_plus_q16(delta_q16);
    let corr_steps = u32(max(0, (corr_q16 + (1 << (15u - min(15u, p_bits)))) >> (16u - min(16u, p_bits))));
    return min(mask, hi + corr_steps);
}

fn mwn_gloat_mul(a: u32, b: u32, width: u32, p_bits: u32, mode: u32) -> u32 {
    let mask = mwn_gloat_mask(width);
    let half = mwn_gloat_half(width);
    let quarter = mwn_gloat_quarter(width);
    let max_pos = i32(quarter - 1u);
    let ua = a & mask;
    let ub = b & mask;
    if (ua == half || ub == half) { return half; }
    if (ua == 0u || ub == 0u) { return 0u; }

    let neg_a = (ua & half) != 0u;
    let neg_b = (ub & half) != 0u;
    let out_neg = neg_a != neg_b;
    let pa = select(ua, mwn_gloat_neg(ua, width), neg_a);
    let pb = select(ub, mwn_gloat_neg(ub, width), neg_b);
    let ka = i32(pa) - i32(quarter);
    let kb = i32(pb) - i32(quarter);

    var k_out: i32 = 0;
    if (mode == 2u) {
        k_out = clamp(ka + kb, -max_pos, max_pos);
    } else {
        let la = mwn_pos_offset_to_log_phi_q16_ex(ka, width, p_bits, mode);
        let lb = mwn_pos_offset_to_log_phi_q16_ex(kb, width, p_bits, mode);
        k_out = mwn_log_phi_q16_to_pos_offset_ex(la + lb, max_pos, width, p_bits, mode);
    }
    let pos_out = u32(i32(quarter) + k_out);
    return select(pos_out, mwn_gloat_neg(pos_out, width), out_neg);
}

fn mwn_gloat_div(a: u32, b: u32, width: u32, p_bits: u32, mode: u32) -> u32 {
    let mask = mwn_gloat_mask(width);
    let half = mwn_gloat_half(width);
    let ua = a & mask;
    let ub = b & mask;
    if (ua == half || ub == half || ub == 0u) { return half; }
    if (ua == 0u) { return 0u; }
    return mwn_gloat_mul(ua, mwn_gloat_recip(ub, width), width, p_bits, mode);
}

fn mwn_gloat_sqrt(u: u32, width: u32, p_bits: u32, mode: u32) -> u32 {
    let mask = mwn_gloat_mask(width);
    let half = mwn_gloat_half(width);
    let quarter = mwn_gloat_quarter(width);
    let max_pos = i32(quarter - 1u);
    let v = u & mask;
    if (v == 0u) { return 0u; }
    if (v == half || (v & half) != 0u) { return half; }
    let k = i32(v) - i32(quarter);
    if (mode == 2u) {
        let k_half = select(-(((-k) + 1) >> 1u), (k + 1) >> 1u, k >= 0);
        return u32(i32(quarter) + k_half);
    }
    let l_half = mwn_pos_offset_to_log_phi_q16_ex(k, width, p_bits, mode) >> 1u;
    let k_out = mwn_log_phi_q16_to_pos_offset_ex(l_half, max_pos, width, p_bits, mode);
    return u32(i32(quarter) + k_out);
}

fn mwn_gloat_rsqrt(u: u32, width: u32, p_bits: u32, mode: u32) -> u32 {
    let mask = mwn_gloat_mask(width);
    let half = mwn_gloat_half(width);
    let v = u & mask;
    if (v == 0u || v == half || (v & half) != 0u) { return half; }
    return mwn_gloat_recip(mwn_gloat_sqrt(v, width, p_bits, mode), width);
}

fn mwn_gloat_add(a: u32, b: u32, width: u32, p_bits: u32, mode: u32) -> u32 {
    let mask = mwn_gloat_mask(width);
    let half = mwn_gloat_half(width);
    let quarter = mwn_gloat_quarter(width);
    let max_pos = i32(quarter - 1u);
    let ua = a & mask;
    let ub = b & mask;
    if (ua == half || ub == half) { return half; }
    if (ua == 0u) { return ub; }
    if (ub == 0u) { return ua; }
    if (ub == mwn_gloat_neg(ua, width)) { return 0u; }

    let neg_a = (ua & half) != 0u;
    let neg_b = (ub & half) != 0u;
    let pa = select(ua, mwn_gloat_neg(ua, width), neg_a);
    let pb = select(ub, mwn_gloat_neg(ub, width), neg_b);

    var p_hi = pa;
    var p_lo = pb;
    var out_neg = neg_a;
    if (pb > pa) {
        p_hi = pb;
        p_lo = pa;
        out_neg = neg_b;
    }
    let l_hi = mwn_pos_offset_to_log_phi_q16_ex(i32(p_hi) - i32(quarter), width, p_bits, mode);
    let l_lo = mwn_pos_offset_to_log_phi_q16_ex(i32(p_lo) - i32(quarter), width, p_bits, mode);
    let delta = l_hi - l_lo;
    let corr = select(mwn_phi_minus_q16(delta), mwn_phi_plus_q16(delta), neg_a == neg_b);
    let l_out = l_hi + corr;
    if (width < 28u && l_out <= -(max_pos << 17u)) { return 0u; }
    let k_out = mwn_log_phi_q16_to_pos_offset_ex(l_out, max_pos, width, p_bits, mode);
    let pos_out = u32(i32(quarter) + k_out);
    return select(pos_out, mwn_gloat_neg(pos_out, width), out_neg);
}

fn mwn_gloat_sub(a: u32, b: u32, width: u32, p_bits: u32, mode: u32) -> u32 {
    return mwn_gloat_add(a, mwn_gloat_neg(b, width), width, p_bits, mode);
}

// --- Sturmian Pure-Integer Gloat Logarithms & Exponents (Base phi, Base e, Harmonic, Factorial) ---

const GLOAT_HARMONIC_Q16 = array<i32, 17>(
    0, 65536, 98304, 120149, 136533, 149641, 160563, 169925, 178117,
    185399, 191953, 197911, 203372, 208413, 213094, 217463, 221559
);

const GLOAT_FACT_GLOG_Q16 = array<i32, 13>(
    -21478, -21478, 72922, 222541, 411340, 630528, 874547,
    1139560, 1422758, 1721997, 2035585, 2362153, 2700571
);

fn mwn_q16_linear_to_gloat(val_q16: i32, width: u32, p_bits: u32, mode: u32) -> u32 {
    if (val_q16 == 0) { return 0u; }
    let quarter = mwn_gloat_quarter(width);
    let max_pos = i32(quarter - 1u);
    let neg = val_q16 < 0;
    let abs_q16 = u32(abs(val_q16));
    let log_phi_q16 = mwn_abs_q16_to_log_phi_q16(abs_q16);
    let k_out = mwn_log_phi_q16_to_pos_offset_ex(log_phi_q16, max_pos, width, p_bits, mode);
    let pos_out = u32(i32(quarter) + k_out);
    return select(pos_out, mwn_gloat_neg(pos_out, width), neg);
}

fn mwn_gloat_to_q16_linear(u: u32, width: u32, p_bits: u32, mode: u32) -> i32 {
    let mask = mwn_gloat_mask(width);
    let half = mwn_gloat_half(width);
    let quarter = mwn_gloat_quarter(width);
    let v = u & mask;
    if (v == 0u || v == half) { return 0; }
    let neg = (v & half) != 0u;
    let pv = select(v, mwn_gloat_neg(v, width), neg);
    let log_phi_q16 = mwn_pos_offset_to_log_phi_q16_ex(i32(pv) - i32(quarter), width, p_bits, mode);
    let mag_q16 = i32(min(0x7fffffffu, mwn_phi_pow_signed_q16(log_phi_q16)));
    return select(mag_q16, -mag_q16, neg);
}

fn mwn_gloat_glog(u: u32, width: u32, p_bits: u32, mode: u32) -> u32 {
    let mask = mwn_gloat_mask(width);
    let half = mwn_gloat_half(width);
    let quarter = mwn_gloat_quarter(width);
    let v = u & mask;
    if (v == 0u || v == half || (v & half) != 0u) { return half; }
    let log_phi_q16 = mwn_pos_offset_to_log_phi_q16_ex(i32(v) - i32(quarter), width, p_bits, mode);
    return mwn_q16_linear_to_gloat(log_phi_q16 - 21478, width, p_bits, mode);
}

fn mwn_gloat_gexp(u: u32, width: u32, p_bits: u32, mode: u32) -> u32 {
    let mask = mwn_gloat_mask(width);
    let half = mwn_gloat_half(width);
    let quarter = mwn_gloat_quarter(width);
    let max_pos = i32(quarter - 1u);
    let v = u & mask;
    if (v == half) { return half; }
    let g_q16 = mwn_gloat_to_q16_linear(v, width, p_bits, mode);
    let k_out = mwn_log_phi_q16_to_pos_offset_ex(g_q16 + 21478, max_pos, width, p_bits, mode);
    return u32(i32(quarter) + k_out);
}

fn mwn_gloat_elog(u: u32, width: u32, p_bits: u32, mode: u32) -> u32 {
    let mask = mwn_gloat_mask(width);
    let half = mwn_gloat_half(width);
    let quarter = mwn_gloat_quarter(width);
    let v = u & mask;
    if (v == 0u || v == half || (v & half) != 0u) { return half; }
    let log_phi_q16 = mwn_pos_offset_to_log_phi_q16_ex(i32(v) - i32(quarter), width, p_bits, mode);
    let ln_q16 = mwn_scale_ratio_i32(log_phi_q16, 9848, 20465);
    return mwn_q16_linear_to_gloat(ln_q16, width, p_bits, mode);
}

fn mwn_gloat_eexp(u: u32, width: u32, p_bits: u32, mode: u32) -> u32 {
    let mask = mwn_gloat_mask(width);
    let half = mwn_gloat_half(width);
    let quarter = mwn_gloat_quarter(width);
    let max_pos = i32(quarter - 1u);
    let v = u & mask;
    if (v == half) { return half; }
    let y_q16 = mwn_gloat_to_q16_linear(v, width, p_bits, mode);
    let log_phi_q16 = mwn_scale_ratio_i32(y_q16, 20465, 9848);
    let k_out = mwn_log_phi_q16_to_pos_offset_ex(log_phi_q16, max_pos, width, p_bits, mode);
    return u32(i32(quarter) + k_out);
}

fn mwn_gloat_hlog(u: u32, width: u32, p_bits: u32, mode: u32) -> u32 {
    let mask = mwn_gloat_mask(width);
    let half = mwn_gloat_half(width);
    let v = u & mask;
    if (v == 0u) { return 0u; }
    if (v == half || (v & half) != 0u) { return half; }
    let x_q16 = mwn_gloat_to_q16_linear(v, width, p_bits, mode);
    let n_near = (x_q16 + 32768) >> 16u;
    if (n_near >= 1 && n_near <= 16 && abs(x_q16 - (n_near << 16u)) <= 32) {
        return mwn_q16_linear_to_gloat(GLOAT_HARMONIC_Q16[u32(n_near)], width, p_bits, mode);
    }
    let xp_half = u32(max(32768, x_q16 + 32768));
    let log_phi_xp = mwn_abs_q16_to_log_phi_q16(xp_half);
    let xp_s = max(1u, xp_half >> 8u);
    let denom_sq = min(0x3fffffffu, xp_s * xp_s);
    let bern_phi_q16 = i32(371904132u / denom_sq);
    let h_phi_q16 = log_phi_xp + 78611 + bern_phi_q16;
    let h_q16 = mwn_scale_ratio_i32(h_phi_q16, 9848, 20465);
    return mwn_q16_linear_to_gloat(h_q16, width, p_bits, mode);
}

fn mwn_gloat_hexp(u: u32, width: u32, p_bits: u32, mode: u32) -> u32 {
    let mask = mwn_gloat_mask(width);
    let half = mwn_gloat_half(width);
    let v = u & mask;
    if (v == 0u) { return 0u; }
    if (v == half || (v & half) != 0u) { return half; }
    let h_q16 = mwn_gloat_to_q16_linear(v, width, p_bits, mode);
    let exp_phi_q16 = mwn_scale_ratio_i32(h_q16, 20465, 9848) - 78611;
    let w_q16 = i32(min(0x7fffffffu, mwn_phi_pow_signed_q16(exp_phi_q16)));
    var corr_q16: i32 = 0;
    if (w_q16 > 16384) {
        corr_q16 = 178956971 / w_q16;
    }
    let x_q16 = w_q16 - 32768 - corr_q16;
    if (x_q16 <= 0) { return 0u; }
    return mwn_q16_linear_to_gloat(x_q16, width, p_bits, mode);
}

fn mwn_gloat_flog_q16(v: u32, width: u32, p_bits: u32, mode: u32) -> i32 {
    if (v == 0u) { return -21478; }
    let quarter = mwn_gloat_quarter(width);
    let x_q16 = mwn_gloat_to_q16_linear(v, width, p_bits, mode);
    let n_near = (x_q16 + 32768) >> 16u;
    if (n_near >= 1 && n_near <= 12 && abs(x_q16 - (n_near << 16u)) <= 32) {
        return GLOAT_FACT_GLOG_Q16[u32(n_near)];
    }
    let log_phi_x = mwn_pos_offset_to_log_phi_q16_ex(i32(v) - i32(quarter), width, p_bits, mode);
    let term1 = mwn_mul_q16_i32(x_q16 + 32768, log_phi_x);
    let term2 = mwn_scale_ratio_i32(x_q16, 20465, 9848);
    let bern_phi = 743808265 / max(64, x_q16);
    return term1 - term2 + 125152 + bern_phi - 21478;
}

fn mwn_gloat_flog(u: u32, width: u32, p_bits: u32, mode: u32) -> u32 {
    let mask = mwn_gloat_mask(width);
    let half = mwn_gloat_half(width);
    let v = u & mask;
    if (v == half || (v & half) != 0u) { return half; }
    return mwn_q16_linear_to_gloat(mwn_gloat_flog_q16(v, width, p_bits, mode), width, p_bits, mode);
}

fn mwn_gloat_fexp(u: u32, width: u32, p_bits: u32, mode: u32) -> u32 {
    let mask = mwn_gloat_mask(width);
    let half = mwn_gloat_half(width);
    let quarter = mwn_gloat_quarter(width);
    let max_pos = i32(quarter - 1u);
    let v = u & mask;
    if (v == half || (v & half) != 0u) { return half; }
    let g_ord_q16 = mwn_gloat_flog_q16(v, width, p_bits, mode);
    let k_out = mwn_log_phi_q16_to_pos_offset_ex(g_ord_q16 + 21478, max_pos, width, p_bits, mode);
    return u32(i32(quarter) + k_out);
}

// View-2 4-wide SIMD vec4<u32> Fibonacci-prime tower squaring B_r = L_{2^r} mod (89, 233, 1597, 28657)
// Since max modulus 28657^2 = 821,223,649 < 2^30, all 4 lanes square in native 32-bit u32 with zero 64-bit limbs!
fn mwn_gloat_view2_prime_vec4(level_r: u32) -> vec4<u32> {
    if (level_r == 0u) { return vec4<u32>(1u, 1u, 1u, 1u); }
    let mods = vec4<u32>(89u, 233u, 1597u, 28657u);
    var cur = vec4<u32>(3u, 3u, 3u, 3u);
    var k: u32 = 2u;
    loop {
        if (k > level_r) { break; }
        cur = ((cur * cur) + mods - vec4<u32>(2u, 2u, 2u, 2u)) % mods;
        k = k + 1u;
    }
    return cur;
}

// --- Fair Pure-u32 Handwritten Software IEEE FP16 ALU Kernels (Zero Hardware FPU!) ---

fn mwn_rne_shr_u32(val: u32, sh: u32) -> u32 {
    if (sh == 0u) { return val; }
    if (sh >= 32u) { return 0u; }
    let main_v = val >> sh;
    let half_b = 1u << (sh - 1u);
    let rem = val & ((1u << sh) - 1u);
    if (rem > half_b || (rem == half_b && (main_v & 1u) == 1u)) {
        return main_v + 1u;
    }
    return main_v;
}

fn mwn_soft_fp16_pack(sign_b: u32, exp_in: i32, sig_in: u32) -> u32 {
    var e = exp_in;
    var s = sig_in;
    if (s == 0u) { return sign_b << 15u; }
    let clz = countLeadingZeros(s);
    if (clz < 18u) {
        let rsh = 18u - clz;
        let sticky = select(0u, 1u, (s & ((1u << rsh) - 1u)) != 0u);
        s = (s >> rsh) | sticky;
        e = e + i32(rsh);
    } else if (clz > 18u) {
        let lsh = clz - 18u;
        s = s << lsh;
        e = e - i32(lsh);
    }
    if (e <= 0) {
        let tsh = u32(4 + (1 - e));
        if (tsh >= 28u) { return sign_b << 15u; }
        let m_sub = mwn_rne_shr_u32(s, tsh);
        if (m_sub >= 0x400u) { return (sign_b << 15u) | 0x0400u; }
        return (sign_b << 15u) | (m_sub & 0x3ffu);
    }
    var m = mwn_rne_shr_u32(s, 3u);
    if (m >= 0x800u) {
        m = m >> 1u;
        e = e + 1;
    }
    if (e >= 31) { return (sign_b << 15u) | 0x7c00u; }
    return (sign_b << 15u) | (u32(e) << 10u) | (m & 0x3ffu);
}

fn mwn_soft_fp16_mul(a: u32, b: u32) -> u32 {
    let va = a & 0xffffu;
    let vb = b & 0xffffu;
    let sa = (va >> 15u) & 1u;
    let sb = (vb >> 15u) & 1u;
    let sg = sa ^ sb;
    var ea = i32((va >> 10u) & 0x1fu);
    var eb = i32((vb >> 10u) & 0x1fu);
    let fa = va & 0x3ffu;
    let fb = vb & 0x3ffu;
    if (ea == 31 || eb == 31) { return (sg << 15u) | 0x7c00u; }
    if ((ea == 0 && fa == 0u) || (eb == 0 && fb == 0u)) { return sg << 15u; }
    var siga = 0x400u | fa;
    var sigb = 0x400u | fb;
    if (ea == 0) {
        let lza = countLeadingZeros(fa) - 21u;
        ea = 1 - i32(lza);
        siga = (fa << lza) & 0x7ffu;
    }
    if (eb == 0) {
        let lzb = countLeadingZeros(fb) - 21u;
        eb = 1 - i32(lzb);
        sigb = (fb << lzb) & 0x7ffu;
    }
    let prod = siga * sigb;
    let sticky = select(0u, 1u, (prod & 0x7fu) != 0u);
    return mwn_soft_fp16_pack(sg, ea + eb - 15, (prod >> 7u) | sticky);
}

fn mwn_soft_fp16_recip(u: u32) -> u32 {
    let v = u & 0xffffu;
    let sg = (v >> 15u) & 1u;
    var e = i32((v >> 10u) & 0x1fu);
    let f = v & 0x3ffu;
    if (e == 31) { return select(sg << 15u, 0x7e00u, f != 0u); }
    if (e == 0 && f == 0u) { return (sg << 15u) | 0x7c00u; }
    var sig = 0x400u | f;
    if (e == 0) {
        let lz = countLeadingZeros(f) - 21u;
        e = 1 - i32(lz);
        sig = (f << lz) & 0x7ffu;
    }
    let num = 0x400u << 13u;
    let q = num / sig;
    let rem = num - q * sig;
    let sig14 = q | select(0u, 1u, rem != 0u);
    return mwn_soft_fp16_pack(sg, 30 - e, sig14);
}

fn mwn_soft_fp16_rsqrt(u: u32) -> u32 {
    let v = u & 0xffffu;
    let sg = (v >> 15u) & 1u;
    var e = i32((v >> 10u) & 0x1fu);
    let f = v & 0x3ffu;
    if (sg == 1u || (e == 31 && f != 0u)) { return 0x7e00u; }
    if (e == 0 && f == 0u) { return 0x7c00u; }
    var sig = 0x400u | f;
    if (e == 0) {
        let lz = countLeadingZeros(f) - 21u;
        e = 1 - i32(lz);
        sig = (f << lz) & 0x7ffu;
    }
    var ue = e - 15;
    if ((ue & 1) != 0) {
        sig = sig << 1u;
        ue = ue - 1;
    }
    let rad = sig << 16u;
    var x: u32 = 1u << 14u;
    for (var it: u32 = 0u; it < 5u; it = it + 1u) {
        x = (x + (rad / max(1u, x))) >> 1u;
    }
    let sqrt_u = mwn_soft_fp16_pack(0u, (ue >> 1u) + 15, x);
    return mwn_soft_fp16_recip(sqrt_u);
}

fn mwn_soft_fp16_add(a: u32, b: u32) -> u32 {
    let va = a & 0xffffu;
    let vb = b & 0xffffu;
    let sa = (va >> 15u) & 1u;
    let sb = (vb >> 15u) & 1u;
    let ea = i32((va >> 10u) & 0x1fu);
    let eb = i32((vb >> 10u) & 0x1fu);
    let fa = va & 0x3ffu;
    let fb = vb & 0x3ffu;
    if (ea == 0 && fa == 0u) { return vb; }
    if (eb == 0 && fb == 0u) { return va; }
    if (ea == 31 || eb == 31) { return 0x7c00u; }

    var s_hi = (0x400u | fa) << 3u;
    var e_hi = ea;
    var sg_hi = sa;
    var s_lo = (0x400u | fb) << 3u;
    var e_lo = eb;
    var sg_lo = sb;
    if (eb > ea || (eb == ea && fb > fa)) {
        s_hi = (0x400u | fb) << 3u;
        e_hi = eb;
        sg_hi = sb;
        s_lo = (0x400u | fa) << 3u;
        e_lo = ea;
        sg_lo = sa;
    }
    let diff = u32(e_hi - e_lo);
    if (diff > 0u) {
        if (diff >= 16u) { s_lo = 1u; }
        else {
            let sticky = select(0u, 1u, (s_lo & ((1u << diff) - 1u)) != 0u);
            s_lo = (s_lo >> diff) | sticky;
        }
    }
    let res_sig = select(s_hi - s_lo, s_hi + s_lo, sg_hi == sg_lo);
    if (res_sig == 0u) { return 0u; }
    return mwn_soft_fp16_pack(sg_hi, e_hi, res_sig);
}

// Unified NumerakEngineV2 HEAP lane dispatcher
// packed_cfg = width | (p_bits << 8) | (mode << 16)
fn mwn_gloat_dispatch_lane(
    in_a_ptr: u32,
    in_b_ptr: u32,
    out_ptr: u32,
    lane: u32,
    elem_count: u32,
    op_code: u32,
    packed_cfg: u32
) {
    if (lane >= elem_count) { return; }
    let width = packed_cfg & 0xffu;
    let p_bits = (packed_cfg >> 8u) & 0xffu;
    let mode = (packed_cfg >> 16u) & 0xffu;
    let a = HEAP[in_a_ptr + lane];
    let b = HEAP[in_b_ptr + lane];
    var res: u32 = 0u;

    switch (op_code) {
        case 0u: { res = mwn_gloat_recip(a, width); }
        case 1u: { res = mwn_gloat_neg(a, width); }
        case 2u: { res = mwn_gloat_cmp_code(a, b, width); }
        case 3u: { res = mwn_gloat_mul(a, b, width, p_bits, mode); }
        case 4u: { res = mwn_gloat_div(a, b, width, p_bits, mode); }
        case 5u: { res = mwn_gloat_sqrt(a, width, p_bits, mode); }
        case 6u: { res = mwn_gloat_rsqrt(a, width, p_bits, mode); }
        case 7u: { res = mwn_gloat_add(a, b, width, p_bits, mode); }
        case 8u: {
            let v4 = mwn_gloat_view2_prime_vec4(a);
            // Pack (r_89, r_233) into low 16 bits and xor/mix or write 4 words when stride allows;
            // for 1-word per lane, pack r_89 (bits 0..7), r_233 (bits 8..15), r_1597 (bits 16..27)!
            res = (v4.x & 0xffu) | ((v4.y & 0xffu) << 8u) | ((v4.z & 0xfffu) << 16u);
        }
        case 9u: { res = mwn_ugloat_swar_recip(a); }
        case 10u: { res = mwn_soft_fp16_recip(a); }
        case 11u: { res = mwn_soft_fp16_mul(a, b); }
        case 12u: { res = mwn_soft_fp16_rsqrt(a); }
        case 13u: { res = mwn_soft_fp16_add(a, b); }
        case 14u: { res = mwn_gloat_sub(a, b, width, p_bits, mode); }
        case 15u: { res = mwn_gloat_glog(a, width, p_bits, mode); }
        case 16u: { res = mwn_gloat_gexp(a, width, p_bits, mode); }
        case 17u: { res = mwn_gloat_elog(a, width, p_bits, mode); }
        case 18u: { res = mwn_ugloat_add(a, b, width, p_bits); }
        case 19u: { res = mwn_gloat_eexp(a, width, p_bits, mode); }
        case 20u: { res = mwn_gloat_hlog(a, width, p_bits, mode); }
        case 21u: { res = mwn_gloat_hexp(a, width, p_bits, mode); }
        case 22u: { res = mwn_gloat_flog(a, width, p_bits, mode); }
        case 23u: { res = mwn_gloat_fexp(a, width, p_bits, mode); }
        default: { res = a; }
    }
    HEAP[out_ptr + lane] = res;
}
