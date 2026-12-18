// Numerak Standard Library - O(L^2) CIOS Montgomery Modular Exponentiation
// Ported from Pure-Golden Crypto L1-SRAM Montgomery kernels:
// Uses O(L^2) branchless CIOS Montgomery multiplication across the entire exponentiation loop
// for all odd moduli (primes, RSA, Lucas L_p, secp256k1), with branchless shift-reduce fallback
// for even moduli. Self-contained symbol names avoid collisions with mwn_mod_multiply.wgsl.

fn mwn_modexp_mac32(a: u32, b: u32, c: u32, d: u32) -> vec2<u32> {
    let a0 = a & 0xFFFFu;
    let a1 = a >> 16u;
    let b0 = b & 0xFFFFu;
    let b1 = b >> 16u;
    let p00 = a0 * b0;
    let p01 = a0 * b1;
    let p10 = a1 * b0;
    let p11 = a1 * b1;
    let mid = (p00 >> 16u) + (p01 & 0xFFFFu) + (p10 & 0xFFFFu);
    let lo0 = (p00 & 0xFFFFu) | ((mid & 0xFFFFu) << 16u);
    let hi0 = p11 + (p01 >> 16u) + (p10 >> 16u) + (mid >> 16u);

    let s1 = lo0 + c;
    let c1 = select(0u, 1u, s1 < lo0);
    let s2 = s1 + d;
    let c2 = select(0u, 1u, s2 < s1);
    return vec2<u32>(s2, hi0 + c1 + c2);
}

fn mwn_modexp_double_mod(x: MWN, modulus: MWN) -> MWN {
    var sum: MWN;
    var carry: u32 = 0u;
    for (var i: u32 = 0u; i < LIMB_COUNT; i = i + 1u) {
        let xi = x.limbs[i];
        let s1 = xi + xi;
        let c1 = select(0u, 1u, s1 < xi);
        let s2 = s1 + carry;
        let c2 = select(0u, 1u, s2 < s1);
        sum.limbs[i] = s2;
        carry = c1 + c2;
    }
    var diff: MWN;
    var borrow: u32 = 0u;
    for (var i: u32 = 0u; i < LIMB_COUNT; i = i + 1u) {
        let si = sum.limbs[i];
        let mi = modulus.limbs[i];
        let d1 = si - mi;
        let b1 = select(0u, 1u, si < mi);
        let d2 = d1 - borrow;
        let b2 = select(0u, 1u, d1 < borrow);
        diff.limbs[i] = d2;
        borrow = b1 + b2;
    }
    let take_diff = (carry != 0u) || (borrow == 0u);
    var out: MWN;
    for (var i: u32 = 0u; i < LIMB_COUNT; i = i + 1u) {
        out.limbs[i] = select(sum.limbs[i], diff.limbs[i], take_diff);
    }
    return out;
}

fn mwn_modexp_reduce_single(x: MWN, modulus: MWN) -> MWN {
    var rem: MWN;
    for (var i: u32 = 0u; i < LIMB_COUNT; i = i + 1u) {
        rem.limbs[i] = 0u;
    }
    let total_bits = LIMB_COUNT * 32u;
    for (var step: u32 = 0u; step < total_bits; step = step + 1u) {
        rem = mwn_modexp_double_mod(rem, modulus);
        let bit_idx = total_bits - 1u - step;
        let bit_val = (x.limbs[bit_idx >> 5u] >> (bit_idx & 31u)) & 1u;
        if (bit_val == 1u) {
            var s_carry: u32 = 1u;
            for (var j: u32 = 0u; j < LIMB_COUNT; j = j + 1u) {
                let rj = rem.limbs[j];
                let sj = rj + s_carry;
                s_carry = select(0u, 1u, sj < rj);
                rem.limbs[j] = sj;
            }
            var diff: MWN;
            var borrow: u32 = 0u;
            for (var j: u32 = 0u; j < LIMB_COUNT; j = j + 1u) {
                let rj = rem.limbs[j];
                let mj = modulus.limbs[j];
                let d1 = rj - mj;
                let b1 = select(0u, 1u, rj < mj);
                let d2 = d1 - borrow;
                let b2 = select(0u, 1u, d1 < borrow);
                diff.limbs[j] = d2;
                borrow = b1 + b2;
            }
            let take_diff = (s_carry != 0u) || (borrow == 0u);
            for (var j: u32 = 0u; j < LIMB_COUNT; j = j + 1u) {
                rem.limbs[j] = select(rem.limbs[j], diff.limbs[j], take_diff);
            }
        }
    }
    return rem;
}

fn mwn_modexp_cios_mul(a: MWN, b: MWN, modulus: MWN, p_inv32: u32) -> MWN {
    var t: MWN;
    for (var k: u32 = 0u; k < LIMB_COUNT; k = k + 1u) {
        t.limbs[k] = 0u;
    }
    var t_top: u32 = 0u;

    for (var i: u32 = 0u; i < LIMB_COUNT; i = i + 1u) {
        let ai = a.limbs[i];
        var c: u32 = 0u;
        for (var j: u32 = 0u; j < LIMB_COUNT; j = j + 1u) {
            let r = mwn_modexp_mac32(ai, b.limbs[j], t.limbs[j], c);
            t.limbs[j] = r.x;
            c = r.y;
        }
        let t_hi0 = t_top + c;
        let t_hi1 = select(0u, 1u, t_hi0 < t_top);

        let m = t.limbs[0] * p_inv32;
        c = mwn_modexp_mac32(m, modulus.limbs[0], t.limbs[0], 0u).y;
        for (var j: u32 = 1u; j < LIMB_COUNT; j = j + 1u) {
            let r = mwn_modexp_mac32(m, modulus.limbs[j], t.limbs[j], c);
            t.limbs[j - 1u] = r.x;
            c = r.y;
        }
        let s_hi0 = t_hi0 + c;
        let c_hi = select(0u, 1u, s_hi0 < t_hi0);
        t.limbs[LIMB_COUNT - 1u] = s_hi0;
        t_top = t_hi1 + c_hi;
    }

    var diff: MWN;
    var borrow: u32 = 0u;
    for (var j: u32 = 0u; j < LIMB_COUNT; j = j + 1u) {
        let tj = t.limbs[j];
        let mj = modulus.limbs[j];
        let d1 = tj - mj;
        let b1 = select(0u, 1u, tj < mj);
        let d2 = d1 - borrow;
        let b2 = select(0u, 1u, d1 < borrow);
        diff.limbs[j] = d2;
        borrow = b1 + b2;
    }

    let take_diff = (t_top != 0u) || (borrow == 0u);
    var out: MWN;
    for (var j: u32 = 0u; j < LIMB_COUNT; j = j + 1u) {
        out.limbs[j] = select(t.limbs[j], diff.limbs[j], take_diff);
    }
    return out;
}

fn mwn_modexp_fallback_mul(a_in: MWN, b_in: MWN, mod_in: MWN) -> MWN {
    var full_product: array<u32, DOUBLE_LIMB_COUNT>;
    for (var i: u32 = 0u; i < DOUBLE_LIMB_COUNT; i = i + 1u) {
        full_product[i] = 0u;
    }
    for (var i: u32 = 0u; i < LIMB_COUNT; i = i + 1u) {
        var carry: u32 = 0u;
        let bi = b_in.limbs[i];
        for (var j: u32 = 0u; j < LIMB_COUNT; j = j + 1u) {
            let r = mwn_modexp_mac32(a_in.limbs[j], bi, full_product[i + j], carry);
            full_product[i + j] = r.x;
            carry = r.y;
        }
        full_product[i + LIMB_COUNT] = carry;
    }
    var remainder: MWN;
    for (var i: u32 = 0u; i < LIMB_COUNT; i = i + 1u) {
        remainder.limbs[i] = 0u;
    }
    let total_bits = DOUBLE_LIMB_COUNT * 32u;
    for (var step: u32 = 0u; step < total_bits; step = step + 1u) {
        var rem_carry: u32 = 0u;
        for (var j: u32 = 0u; j < LIMB_COUNT; j = j + 1u) {
            let next_c = (remainder.limbs[j] >> 31u) & 1u;
            remainder.limbs[j] = (remainder.limbs[j] << 1u) | rem_carry;
            rem_carry = next_c;
        }
        let bit_idx = total_bits - 1u - step;
        let bit_in_word = (full_product[bit_idx >> 5u] >> (bit_idx & 31u)) & 1u;
        remainder.limbs[0] = remainder.limbs[0] | bit_in_word;

        var diff: MWN;
        var borrow: u32 = 0u;
        for (var j: u32 = 0u; j < LIMB_COUNT; j = j + 1u) {
            let rj = remainder.limbs[j];
            let mj = mod_in.limbs[j];
            let d1 = rj - mj;
            let b1 = select(0u, 1u, rj < mj);
            let d2 = d1 - borrow;
            let b2 = select(0u, 1u, d1 < borrow);
            diff.limbs[j] = d2;
            borrow = b1 + b2;
        }
        let take_diff = (rem_carry != 0u) || (borrow == 0u);
        for (var j: u32 = 0u; j < LIMB_COUNT; j = j + 1u) {
            remainder.limbs[j] = select(remainder.limbs[j], diff.limbs[j], take_diff);
        }
    }
    return remainder;
}

fn mwn_mod_exp(base: MWN, exponent: MWN, modulus: MWN) -> MWN {
    var zero_mwn: MWN;
    for (var k: u32 = 0u; k < LIMB_COUNT; k = k + 1u) {
        zero_mwn.limbs[k] = 0u;
    }
    var upper_mod_or: u32 = 0u;
    for (var k: u32 = 1u; k < LIMB_COUNT; k = k + 1u) {
        upper_mod_or = upper_mod_or | modulus.limbs[k];
    }
    if (upper_mod_or == 0u && modulus.limbs[0] <= 1u) {
        return zero_mwn;
    }

    var one_mwn = zero_mwn;
    one_mwn.limbs[0] = 1u;
    var b_red = mwn_modexp_reduce_single(base, modulus);
    var exp = exponent;

    // Fast Path: Odd modulus -> O(L^2) CIOS Montgomery Exponentiation
    if ((modulus.limbs[0] & 1u) == 1u) {
        var inv: u32 = 1u;
        let m0 = modulus.limbs[0];
        inv = inv * (2u - m0 * inv);
        inv = inv * (2u - m0 * inv);
        inv = inv * (2u - m0 * inv);
        inv = inv * (2u - m0 * inv);
        inv = inv * (2u - m0 * inv);
        let p_inv32 = 0u - inv;

        // Compute R^2 = 2^(64 * LIMB_COUNT) mod modulus via 64 * LIMB_COUNT branchless doublings
        var r2 = one_mwn;
        let r2_steps = DOUBLE_LIMB_COUNT * 32u;
        for (var s: u32 = 0u; s < r2_steps; s = s + 1u) {
            r2 = mwn_modexp_double_mod(r2, modulus);
        }

        var res_mont = mwn_modexp_cios_mul(one_mwn, r2, modulus, p_inv32);
        var b_mont = mwn_modexp_cios_mul(b_red, r2, modulus, p_inv32);

        // Find highest non-zero exponent bit to avoid trailing useless squarings
        var top_bit: i32 = -1;
        for (var w: i32 = i32(LIMB_COUNT) - 1; w >= 0; w = w - 1) {
            let ew = exp.limbs[u32(w)];
            if (ew != 0u) {
                let lead = 31u - countLeadingZeros(ew);
                top_bit = w * 32 + i32(lead);
                break;
            }
        }
        if (top_bit < 0) {
            return one_mwn;
        }
        for (var bit: i32 = 0; bit <= top_bit; bit = bit + 1) {
            let w_idx = u32(bit) >> 5u;
            let b_idx = u32(bit) & 31u;
            if (((exp.limbs[w_idx] >> b_idx) & 1u) == 1u) {
                res_mont = mwn_modexp_cios_mul(res_mont, b_mont, modulus, p_inv32);
            }
            if (bit < top_bit) {
                b_mont = mwn_modexp_cios_mul(b_mont, b_mont, modulus, p_inv32);
            }
        }
        return mwn_modexp_cios_mul(res_mont, one_mwn, modulus, p_inv32);
    }

    // Even modulus fallback
    var res = one_mwn;
    var exp_is_zero = true;
    for (var i: u32 = 0u; i < LIMB_COUNT; i = i + 1u) {
        if (exp.limbs[i] != 0u) {
            exp_is_zero = false;
            break;
        }
    }
    while (!exp_is_zero) {
        if ((exp.limbs[0] & 1u) == 1u) {
            res = mwn_modexp_fallback_mul(res, b_red, modulus);
        }
        for (var i: u32 = 0u; i < LIMB_COUNT - 1u; i = i + 1u) {
            exp.limbs[i] = (exp.limbs[i] >> 1u) | (exp.limbs[i + 1u] << 31u);
        }
        exp.limbs[LIMB_COUNT - 1u] = exp.limbs[LIMB_COUNT - 1u] >> 1u;
        exp_is_zero = true;
        for (var i: u32 = 0u; i < LIMB_COUNT; i = i + 1u) {
            if (exp.limbs[i] != 0u) {
                exp_is_zero = false;
                break;
            }
        }
        if (!exp_is_zero) {
            b_red = mwn_modexp_fallback_mul(b_red, b_red, modulus);
        }
    }
    return res;
}
