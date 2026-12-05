// Pure-Integer Manifold Factory (PNMF) Compute Shader — Codebook VII
// Pure integer 32-bit WGSL 1.0 over M18 = 2584 (35 x vec4<u32> = 140 words per voice)

const M18_U: u32 = 2584u;
const M18_I: i32 = 2584i;
const CASSINI_PERIOD_U: u32 = 800800u;
const VOICE_VEC4_STRIDE: u32 = 35u;
const HURWITZ_MAX_SQ: i32 = 6677056i;
const BIBO_MAX_L1: i32 = 10336i;
const BIHARMONIC_ETA_I: i32 = 610i;
const FNV_OFFSET_BASIS: u32 = 2166136261u;
const FNV_PRIME: u32 = 16777619u;

@group(0) @binding(0) var<storage, read_write> voices: array<vec4<u32>>;
@group(0) @binding(1) var<storage, read_write> csp_lanes: array<atomic<u32>, 4>;
@group(0) @binding(2) var<uniform> dispatch_params: vec4<u32>;
@group(0) @binding(3) var<storage, read> cos_q16_lut: array<i32, 647>;

fn read_u32(base_v4: u32, word_idx: u32) -> u32 {
    let v4: vec4<u32> = voices[base_v4 + (word_idx >> 2u)];
    switch (word_idx & 3u) {
        case 0u: { return v4.x; }
        case 1u: { return v4.y; }
        case 2u: { return v4.z; }
        default: { return v4.w; }
    }
}

fn write_u32(base_v4: u32, word_idx: u32, val: u32) {
    let slot_idx: u32 = base_v4 + (word_idx >> 2u);
    switch (word_idx & 3u) {
        case 0u: { voices[slot_idx].x = val; }
        case 1u: { voices[slot_idx].y = val; }
        case 2u: { voices[slot_idx].z = val; }
        default: { voices[slot_idx].w = val; }
    }
}

fn read_i32(base_v4: u32, word_idx: u32) -> i32 {
    return bitcast<i32>(read_u32(base_v4, word_idx));
}

fn write_i32(base_v4: u32, word_idx: u32, val: i32) {
    write_u32(base_v4, word_idx, bitcast<u32>(val));
}

fn sym_div_2584(x_in: i32) -> i32 {
    var x0: i32 = x_in;
    if (x0 == bitcast<i32>(0x80000000u)) {
        x0 = -2147483647i;
    }
    let is_neg: bool = x0 < 0i;
    let a: u32 = select(u32(x0), u32(-x0), is_neg);
    let a_lo: u32 = a & 0xFFFFu;
    let a_hi: u32 = a >> 16u;
    let p0: u32 = a_lo * 0xD860u;
    let p1: u32 = a_lo * 0xCAE5u;
    let p2: u32 = a_hi * 0xD860u;
    let p3: u32 = a_hi * 0xCAE5u;
    let mid: u32 = (p0 >> 16u) + (p1 & 0xFFFFu) + (p2 & 0xFFFFu);
    let hi32: u32 = p3 + (p1 >> 16u) + (p2 >> 16u) + (mid >> 16u);
    let q_mag: i32 = i32(hi32 >> 11u);
    return select(q_mag, -q_mag, is_neg);
}

fn divmod89_u64(lo_in: u32, hi_in: u32) -> vec3<u32> {
    let q_hi: u32 = hi_in / 89u;
    let r_hi: u32 = hi_in - q_hi * 89u;
    let t1: u32 = (r_hi << 16u) | (lo_in >> 16u);
    let q_mid: u32 = t1 / 89u;
    let r_mid: u32 = t1 - q_mid * 89u;
    let t0: u32 = (r_mid << 16u) | (lo_in & 0xFFFFu);
    let q_lo_part: u32 = t0 / 89u;
    let rem_val: u32 = t0 - q_lo_part * 89u;
    let q_lo: u32 = (q_mid << 16u) | q_lo_part;
    return vec3<u32>(q_lo, q_hi, rem_val);
}

fn bitrev4(v_in: u32) -> u32 {
    let v: u32 = v_in & 15u;
    let b0: u32 = (v & 1u) << 3u;
    let b1: u32 = (v & 2u) << 1u;
    let b2: u32 = (v & 4u) >> 1u;
    let b3: u32 = (v & 8u) >> 3u;
    return b0 | b1 | b2 | b3;
}

fn seq_to_had4(s_in: u32) -> u32 {
    let s: u32 = s_in & 15u;
    return bitrev4(s ^ (s >> 1u));
}

fn fwht16_natural(vec_in: array<i32, 16>) -> array<i32, 16> {
    var buf: array<i32, 16> = vec_in;
    var half_span: u32 = 1u;
    loop {
        if (half_span >= 16u) {
            break;
        }
        let full_span: u32 = half_span << 1u;
        var base_i: u32 = 0u;
        loop {
            if (base_i >= 16u) {
                break;
            }
            for (var j_i: u32 = 0u; j_i < half_span; j_i = j_i + 1u) {
                let u_val: i32 = buf[base_i + j_i];
                let v_val: i32 = buf[base_i + j_i + half_span];
                buf[base_i + j_i] = u_val + v_val;
                buf[base_i + j_i + half_span] = u_val - v_val;
            }
            base_i = base_i + full_span;
        }
        half_span = full_span;
    }
    return buf;
}

fn fwht16_sequency(vec_in: array<i32, 16>) -> array<i32, 16> {
    let nat: array<i32, 16> = fwht16_natural(vec_in);
    var seq_res: array<i32, 16>;
    for (var s_idx: u32 = 0u; s_idx < 16u; s_idx = s_idx + 1u) {
        seq_res[s_idx] = nat[seq_to_had4(s_idx)];
    }
    return seq_res;
}

fn ifwht16_sequency(seq_in: array<i32, 16>) -> array<i32, 16> {
    var nat: array<i32, 16>;
    for (var s_idx: u32 = 0u; s_idx < 16u; s_idx = s_idx + 1u) {
        nat[seq_to_had4(s_idx)] = seq_in[s_idx];
    }
    return fwht16_natural(nat);
}

fn zeck_weight(idx: u32) -> i32 {
    switch (idx) {
        case 0u: { return 1i; }
        case 1u: { return 2i; }
        case 2u: { return 3i; }
        case 3u: { return 5i; }
        case 4u: { return 8i; }
        case 5u: { return 13i; }
        case 6u: { return 21i; }
        case 7u: { return 34i; }
        case 8u: { return 55i; }
        case 9u: { return 89i; }
        case 10u: { return 144i; }
        default: { return 233i; }
    }
}

fn balanced_div_rem(acc_in: i32, denom_in: i32) -> vec2<i32> {
    var q: i32 = acc_in / denom_in;
    var r: i32 = acc_in - q * denom_in;
    if (r < 0i) {
        r = r + denom_in;
        q = q - 1i;
    }
    let upper: i32 = (denom_in - 1i) >> 1u;
    if (r > upper) {
        r = r - denom_in;
        q = q + 1i;
    }
    return vec2<i32>(q, r);
}

fn lookup_cos_sin_q16(phase_in: i32) -> vec2<i32> {
    var p: i32 = phase_in % M18_I;
    if (p < 0i) {
        p = p + M18_I;
    }
    var c0: i32 = 0i;
    var s0: i32 = 0i;
    if (p <= 646i) {
        let q_idx: u32 = u32(p);
        c0 = cos_q16_lut[q_idx];
        s0 = cos_q16_lut[646u - q_idx];
    } else if (p <= 1292i) {
        let q_idx: u32 = u32(p - 646i);
        c0 = -cos_q16_lut[646u - q_idx];
        s0 = cos_q16_lut[q_idx];
    } else if (p <= 1938i) {
        let q_idx: u32 = u32(p - 1292i);
        c0 = -cos_q16_lut[q_idx];
        s0 = -cos_q16_lut[646u - q_idx];
    } else {
        let q_idx: u32 = u32(p - 1938i);
        c0 = cos_q16_lut[646u - q_idx];
        s0 = -cos_q16_lut[q_idx];
    }
    return vec2<i32>(c0, s0);
}

fn quantize_coupled(phase_in: i32, rad_in: i32) -> vec2<i32> {
    let r: i32 = clamp(rad_in, 0i, 2583i);
    let cs: vec2<i32> = lookup_cos_sin_q16(phase_in);
    var c_q: i32 = sym_div_2584(r * cs.x);
    var s_q: i32 = sym_div_2584(r * cs.y);
    let r2: i32 = r * r;
    for (var it: u32 = 0u; it < 2u; it = it + 1u) {
        if (c_q * c_q + s_q * s_q <= r2) {
            break;
        }
        if (abs(c_q) >= abs(s_q)) {
            c_q = select(c_q + 1i, c_q - 1i, c_q > 0i);
        } else {
            s_q = select(s_q + 1i, s_q - 1i, s_q > 0i);
        }
    }
    return vec2<i32>(c_q, s_q);
}

fn clamp_hurwitz(c_in: i32, s_in: i32) -> vec2<i32> {
    var c_q: i32 = clamp(c_in, -M18_I, M18_I);
    var s_q: i32 = clamp(s_in, -M18_I, M18_I);
    for (var it: u32 = 0u; it < 2u; it = it + 1u) {
        if (c_q * c_q + s_q * s_q <= HURWITZ_MAX_SQ) {
            break;
        }
        if (abs(c_q) >= abs(s_q)) {
            c_q = select(c_q + 1i, c_q - 1i, c_q > 0i);
        } else {
            s_q = select(s_q + 1i, s_q - 1i, s_q > 0i);
        }
    }
    return vec2<i32>(c_q, s_q);
}

@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
    let voice_idx: u32 = gid.x;
    if (voice_idx >= dispatch_params.x) {
        return;
    }

    let base_v4: u32 = voice_idx * VOICE_VEC4_STRIDE;
    let total_ticks: u32 = max(1u, dispatch_params.y);
    let voice_bit: u32 = 1u << (voice_idx & 31u);

    for (var tick_iter: u32 = 0u; tick_iter < total_ticks; tick_iter = tick_iter + 1u) {
        // Step 1: Lock W2 dormancy check
        let v_flags: u32 = read_u32(base_v4, 2u);
        if ((v_flags & 1u) != 0u) {
            let skip_cnt: u32 = read_u32(base_v4, 135u) + 1u;
            write_u32(base_v4, 135u, skip_cnt);
            continue;
        }

        // Step 2: Advance Cassini 800,800 clock w[5] and residues [47, 25, 13, 89, 233] into w[11..15]
        let next_tick: u32 = (read_u32(base_v4, 5u) + 1u) % CASSINI_PERIOD_U;
        write_u32(base_v4, 5u, next_tick);
        write_u32(base_v4, 11u, next_tick % 47u);
        write_u32(base_v4, 12u, next_tick % 25u);
        write_u32(base_v4, 13u, next_tick % 13u);
        write_u32(base_v4, 14u, next_tick % 89u);
        write_u32(base_v4, 15u, next_tick % 233u);

        // Step 3: Tier-1 depth <= 9 vec2<u32> fold via divmod89_u64 -> w[133]
        let depth_u: u32 = min(9u, read_u32(base_v4, 10u) & 0xFFFFu);
        var cur_lo: u32 = read_u32(base_v4, 8u);
        var cur_hi: u32 = read_u32(base_v4, 9u);
        var folded_sym: u32 = 0u;
        for (var d_idx: u32 = 0u; d_idx < depth_u; d_idx = d_idx + 1u) {
            let dm: vec3<u32> = divmod89_u64(cur_lo, cur_hi);
            folded_sym = (folded_sym * 33u) ^ dm.z;
            cur_lo = dm.x;
            cur_hi = dm.y;
        }
        write_u32(base_v4, 133u, folded_sym);

        // Step 4: FH_16^(k) sequency filter with Pass-1 sym_div_2584 + Pass-2 323/5168 scaling
        var cur_seq: array<i32, 16>;
        var mask_seq: array<i32, 16>;
        var rem_fwd: array<i32, 16>;
        var rem_inv: array<i32, 16>;
        cur_seq[0] = read_i32(base_v4, 7u);
        for (var o_s: u32 = 0u; o_s < 12u; o_s = o_s + 1u) {
            cur_seq[1u + o_s] = read_i32(base_v4, 48u + o_s) - read_i32(base_v4, 60u + o_s);
        }
        cur_seq[13] = read_i32(base_v4, 84u);
        cur_seq[14] = read_i32(base_v4, 90u);
        cur_seq[15] = read_i32(base_v4, 96u);
        for (var s_i: u32 = 0u; s_i < 16u; s_i = s_i + 1u) {
            mask_seq[s_i] = read_i32(base_v4, 16u + s_i);
            rem_fwd[s_i] = read_i32(base_v4, 32u + s_i);
            rem_inv[s_i] = 0i;
        }

        let order_k: u32 = clamp(read_u32(base_v4, 6u) & 0xFFu, 1u, 4u);
        for (var k_iter: u32 = 0u; k_iter < order_k; k_iter = k_iter + 1u) {
            let seq_vals: array<i32, 16> = fwht16_sequency(cur_seq);
            var masked_seq: array<i32, 16>;
            for (var s_j: u32 = 0u; s_j < 16u; s_j = s_j + 1u) {
                let acc1: i32 = seq_vals[s_j] * mask_seq[s_j] + rem_fwd[s_j];
                let q1: i32 = sym_div_2584(acc1);
                rem_fwd[s_j] = acc1 - q1 * M18_I;
                masked_seq[s_j] = q1;
            }
            let y_raw: array<i32, 16> = ifwht16_sequency(masked_seq);
            for (var i_j: u32 = 0u; i_j < 16u; i_j = i_j + 1u) {
                let acc2: i32 = y_raw[i_j] * 323i + rem_inv[i_j];
                let q2_double: i32 = sym_div_2584(acc2);
                let q2_neg: bool = q2_double < 0i;
                let q2_abs: u32 = select(u32(q2_double), u32(-q2_double), q2_neg);
                let q2_half: i32 = i32(q2_abs >> 1u);
                let q2: i32 = select(q2_half, -q2_half, q2_neg);
                rem_inv[i_j] = acc2 - q2 * 5168i;
                cur_seq[i_j] = q2;
            }
        }
        for (var s_w: u32 = 0u; s_w < 16u; s_w = s_w + 1u) {
            write_i32(base_v4, 32u + s_w, rem_fwd[s_w]);
        }
        let u_filt: i32 = cur_seq[0];

        // Step 5: 12-octave Zeck_12 telescopic crossover with balanced_div_rem & bipolar re-zeroing
        var pos_rails: array<i32, 12>;
        var neg_rails: array<i32, 12>;
        var rem_oct: array<i32, 12>;
        var b_old: array<i32, 12>;
        for (var o_i: u32 = 0u; o_i < 12u; o_i = o_i + 1u) {
            pos_rails[o_i] = read_i32(base_v4, 48u + o_i);
            neg_rails[o_i] = read_i32(base_v4, 60u + o_i);
            rem_oct[o_i] = read_i32(base_v4, 72u + o_i);
            b_old[o_i] = pos_rails[o_i] - neg_rails[o_i];
        }

        var l_prev: array<i32, 12>;
        l_prev[11] = b_old[11];
        for (var rev_i: u32 = 0u; rev_i < 11u; rev_i = rev_i + 1u) {
            let o_idx: u32 = 10u - rev_i;
            l_prev[o_idx] = l_prev[o_idx + 1u] + b_old[o_idx];
        }

        var l_new: array<i32, 12>;
        var b_new: array<i32, 12>;
        l_new[0] = u_filt;
        for (var o_j: u32 = 0u; o_j < 11u; o_j = o_j + 1u) {
            let denom_o: i32 = zeck_weight(o_j + 1u);
            let diff_o: i32 = l_new[o_j] - l_prev[o_j + 1u];
            let acc_o: i32 = diff_o + rem_oct[o_j];
            let qr_o: vec2<i32> = balanced_div_rem(acc_o, denom_o);
            rem_oct[o_j] = qr_o.y;
            l_new[o_j + 1u] = l_prev[o_j + 1u] + qr_o.x;
            b_new[o_j] = l_new[o_j] - l_new[o_j + 1u];
        }
        b_new[11] = l_new[11];
        let qr_last: vec2<i32> = balanced_div_rem(b_new[11] + rem_oct[11], zeck_weight(11u));
        rem_oct[11] = qr_last.y;

        for (var o_k: u32 = 0u; o_k < 12u; o_k = o_k + 1u) {
            let db: i32 = b_new[o_k] - b_old[o_k];
            var p_rail: i32 = pos_rails[o_k];
            var n_rail: i32 = neg_rails[o_k];
            if (db >= 0i) {
                p_rail = p_rail + db;
            } else {
                n_rail = n_rail - db;
            }
            if (p_rail < 0i) {
                n_rail = n_rail - p_rail;
                p_rail = 0i;
            }
            if (n_rail < 0i) {
                p_rail = p_rail - n_rail;
                n_rail = 0i;
            }
            let cm_rail: i32 = min(p_rail, n_rail);
            write_i32(base_v4, 48u + o_k, p_rail - cm_rail);
            write_i32(base_v4, 60u + o_k, n_rail - cm_rail);
            write_i32(base_v4, 72u + o_k, rem_oct[o_k]);
        }

        // Step 6: LTV Liouville-Webster horn sweep if (flags & 4u) != 0u
        if ((v_flags & 4u) != 0u) {
            let raw_alpha: i32 = read_i32(base_v4, 114u) + read_i32(base_v4, 115u);
            let next_alpha: i32 = clamp(raw_alpha, 0i, 2583i);
            let base_phase: i32 = i32((next_tick * 3u) % M18_U);
            let phase_off: i32 = sym_div_2584(next_alpha * 646i);
            var phase_eff: i32 = (base_phase + phase_off) % M18_I;
            if (phase_eff < 0i) {
                phase_eff = phase_eff + M18_I;
            }
            let r_cap: i32 = 2583i - sym_div_2584(next_alpha * 64i);
            let r_pos: i32 = max(read_i32(base_v4, 119u), 0i);
            let r_eff: i32 = min(r_pos, r_cap);
            let ltv_cs: vec2<i32> = quantize_coupled(phase_eff, r_eff);
            write_i32(base_v4, 114u, next_alpha);
            write_i32(base_v4, 86u, ltv_cs.x);
            write_i32(base_v4, 87u, ltv_cs.y);
        }

        // Step 7: 4 Res_SS resonators j=0..3 at w[84 + j*6] fed by 3-band octave sums
        var res_x: array<i32, 4>;
        for (var j_r: u32 = 0u; j_r < 4u; j_r = j_r + 1u) {
            let band_sum: i32 = b_new[j_r * 3u] + b_new[j_r * 3u + 1u] + b_new[j_r * 3u + 2u];
            let r_off: u32 = 84u + j_r * 6u;
            let x_old: i32 = read_i32(base_v4, r_off);
            let y_old: i32 = read_i32(base_v4, r_off + 1u);
            let c_q: i32 = read_i32(base_v4, r_off + 2u);
            let s_q: i32 = read_i32(base_v4, r_off + 3u);
            let x_prev1: i32 = read_i32(base_v4, r_off + 4u);
            let x_next: i32 = sym_div_2584(c_q * x_old - s_q * y_old) + band_sum;
            let y_next: i32 = sym_div_2584(s_q * x_old + c_q * y_old);
            write_i32(base_v4, r_off, x_next);
            write_i32(base_v4, r_off + 1u, y_next);
            write_i32(base_v4, r_off + 4u, x_old);
            write_i32(base_v4, r_off + 5u, x_prev1);
            res_x[j_r] = x_next;
        }

        // Step 8: Dual coupler (Topology A Walsh if w[111] == 0u else Topology B Hurwitz R_u)
        var cpl: array<i32, 4>;
        let topo_sel: u32 = read_u32(base_v4, 111u);
        if (topo_sel == 0u) {
            cpl[0] = sym_div_2584(1292i * (res_x[0] + res_x[1] + res_x[2] + res_x[3]));
            cpl[1] = sym_div_2584(1292i * (res_x[0] - res_x[1] + res_x[2] - res_x[3]));
            cpl[2] = sym_div_2584(1292i * (res_x[0] + res_x[1] - res_x[2] - res_x[3]));
            cpl[3] = sym_div_2584(1292i * (res_x[0] - res_x[1] - res_x[2] + res_x[3]));
        } else {
            let ru_cs: vec2<i32> = clamp_hurwitz(read_i32(base_v4, 112u), read_i32(base_v4, 113u));
            cpl[0] = sym_div_2584(ru_cs.x * res_x[0] - ru_cs.y * res_x[1]);
            cpl[1] = sym_div_2584(ru_cs.y * res_x[0] + ru_cs.x * res_x[1]);
            cpl[2] = sym_div_2584(ru_cs.x * res_x[2] - ru_cs.y * res_x[3]);
            cpl[3] = sym_div_2584(ru_cs.y * res_x[2] + ru_cs.x * res_x[3]);
        }

        // Step 9: Guarded 2-zero biquad / deterministic 3-tap input-FIR fallback
        let tap_b0: i32 = read_i32(base_v4, 108u);
        let tap_b1: i32 = read_i32(base_v4, 109u);
        let tap_b2: i32 = read_i32(base_v4, 110u);
        let rad_val: i32 = read_i32(base_v4, 119u);
        let bibo_exceeded: bool = (abs(tap_b0) + abs(tap_b1) + abs(tap_b2)) > BIBO_MAX_L1;
        let rad_zero: bool = rad_val <= 0i;
        let force_fir: bool = (v_flags & 8u) != 0u;
        let guard_flags: u32 = select(0u, 1u, bibo_exceeded) | select(0u, 2u, rad_zero || force_fir);
        let u_prev1: i32 = read_i32(base_v4, 117u);
        let u_prev2: i32 = read_i32(base_v4, 118u);
        var bq_out: i32 = 0i;
        if (bibo_exceeded || rad_zero || force_fir) {
            let fb0: i32 = clamp(tap_b0, -M18_I, M18_I);
            let fb1: i32 = clamp(tap_b1, -M18_I, M18_I);
            let fb2: i32 = clamp(tap_b2, -M18_I, M18_I);
            bq_out = sym_div_2584(fb0 * u_filt + fb1 * u_prev1 + fb2 * u_prev2);
        } else {
            let r0_prev1: i32 = read_i32(base_v4, 88u);
            let r0_prev2: i32 = read_i32(base_v4, 89u);
            bq_out = sym_div_2584(tap_b0 * cpl[0] + tap_b1 * r0_prev1 + tap_b2 * r0_prev2);
        }
        write_u32(base_v4, 116u, guard_flags);
        write_i32(base_v4, 118u, u_prev1);
        write_i32(base_v4, 117u, u_filt);

        // Step 10: Symmetrized biharmonic eta=610/2584 reverb bus -> w[124..127], w[128..131], w[132]
        let rs0: i32 = read_i32(base_v4, 124u);
        let rs1: i32 = read_i32(base_v4, 125u);
        let rs2: i32 = read_i32(base_v4, 126u);
        let rs3: i32 = read_i32(base_v4, 127u);
        let rn0: i32 = sym_div_2584(BIHARMONIC_ETA_I * (2i * rs0 + rs3 + rs1)) + bq_out;
        let rn1: i32 = sym_div_2584(BIHARMONIC_ETA_I * (2i * rs1 + rs0 + rs2)) + cpl[1];
        let rn2: i32 = sym_div_2584(BIHARMONIC_ETA_I * (2i * rs2 + rs1 + rs3)) + cpl[2];
        let rn3: i32 = sym_div_2584(BIHARMONIC_ETA_I * (2i * rs3 + rs2 + rs0)) + cpl[3];
        write_i32(base_v4, 124u, rn0);
        write_i32(base_v4, 125u, rn1);
        write_i32(base_v4, 126u, rn2);
        write_i32(base_v4, 127u, rn3);
        write_i32(base_v4, 128u, rn0);
        write_i32(base_v4, 129u, rn1);
        write_i32(base_v4, 130u, rn2);
        write_i32(base_v4, 131u, rn3);
        let mono_out: i32 = (rn0 + rn1 + rn2 + rn3) >> 2u;
        write_i32(base_v4, 132u, mono_out);

        // Step 11: 3-lane atomic GoldenCSP
        let abs_out: i32 = abs(mono_out);
        let inc50: u32 = select(0u, 1u, abs_out >= 610i);
        let inc25: u32 = select(0u, 1u, abs_out < 610i && abs_out >= 89i);
        let inc2: u32 = 1u;
        write_u32(base_v4, 120u, read_u32(base_v4, 120u) + inc50);
        write_u32(base_v4, 121u, read_u32(base_v4, 121u) + inc25);
        write_u32(base_v4, 122u, read_u32(base_v4, 122u) + inc2);
        write_u32(base_v4, 123u, read_u32(base_v4, 123u) | voice_bit);
        if (inc50 != 0u) {
            atomicAdd(&csp_lanes[0], inc50);
        }
        if (inc25 != 0u) {
            atomicAdd(&csp_lanes[1], inc25);
        }
        atomicAdd(&csp_lanes[2], inc2);
        atomicOr(&csp_lanes[3], voice_bit);

        // Step 12: FNV-1a 32-bit digest over w[0..133] -> w[134]
        var fnv_hash: u32 = FNV_OFFSET_BASIS;
        for (var wi: u32 = 0u; wi <= 133u; wi = wi + 1u) {
            fnv_hash = (fnv_hash ^ read_u32(base_v4, wi)) * FNV_PRIME;
        }
        write_u32(base_v4, 134u, fnv_hash);
    }
}
