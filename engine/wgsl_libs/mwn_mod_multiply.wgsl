// Numerak Standard Library - Branchless Carry-Safe Modular Multiplication & CIOS Montgomery Kernel
// Ported from Pure-Golden Crypto L1-SRAM CIOS Montgomery kernels (Opts #2, #14).

fn mwn_modmul_mac32(a: u32, b: u32, c: u32, d: u32) -> vec2<u32> {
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

fn mwn_cios_neg_inv32(m0: u32) -> u32 {
    var inv: u32 = 1u;
    inv = inv * (2u - m0 * inv);
    inv = inv * (2u - m0 * inv);
    inv = inv * (2u - m0 * inv);
    inv = inv * (2u - m0 * inv);
    inv = inv * (2u - m0 * inv);
    return 0u - inv;
}

fn mwn_cios_mont_mul(a: MWN, b: MWN, modulus: MWN, p_inv32: u32) -> MWN {
    var t: MWN;
    for (var k: u32 = 0u; k < LIMB_COUNT; k = k + 1u) {
        t.limbs[k] = 0u;
    }
    var t_top: u32 = 0u;

    for (var i: u32 = 0u; i < LIMB_COUNT; i = i + 1u) {
        let ai = a.limbs[i];
        var c: u32 = 0u;
        for (var j: u32 = 0u; j < LIMB_COUNT; j = j + 1u) {
            let r = mwn_modmul_mac32(ai, b.limbs[j], t.limbs[j], c);
            t.limbs[j] = r.x;
            c = r.y;
        }
        let t_hi0 = t_top + c;
        let t_hi1 = select(0u, 1u, t_hi0 < t_top);

        let m = t.limbs[0] * p_inv32;
        c = mwn_modmul_mac32(m, modulus.limbs[0], t.limbs[0], 0u).y;
        for (var j: u32 = 1u; j < LIMB_COUNT; j = j + 1u) {
            let r = mwn_modmul_mac32(m, modulus.limbs[j], t.limbs[j], c);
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

fn mwn_mod_multiply(a: MWN, b: MWN, modulus: MWN) -> MWN {
    var mod_or: u32 = 0u;
    for (var k: u32 = 0u; k < LIMB_COUNT; k = k + 1u) {
        mod_or = mod_or | modulus.limbs[k];
    }
    var zero_mwn: MWN;
    for (var k: u32 = 0u; k < LIMB_COUNT; k = k + 1u) {
        zero_mwn.limbs[k] = 0u;
    }
    if (mod_or == 0u) {
        return zero_mwn;
    }

    var full_product: array<u32, DOUBLE_LIMB_COUNT>;
    for (var i: u32 = 0u; i < DOUBLE_LIMB_COUNT; i = i + 1u) {
        full_product[i] = 0u;
    }

    for (var i: u32 = 0u; i < LIMB_COUNT; i = i + 1u) {
        var carry: u32 = 0u;
        let bi = b.limbs[i];
        for (var j: u32 = 0u; j < LIMB_COUNT; j = j + 1u) {
            let r = mwn_modmul_mac32(a.limbs[j], bi, full_product[i + j], carry);
            full_product[i + j] = r.x;
            carry = r.y;
        }
        full_product[i + LIMB_COUNT] = carry;
    }

    var remainder = zero_mwn;
    let total_bits = DOUBLE_LIMB_COUNT * 32u;
    for (var step: u32 = 0u; step < total_bits; step = step + 1u) {
        var rem_carry: u32 = 0u;
        for (var j: u32 = 0u; j < LIMB_COUNT; j = j + 1u) {
            let next_c = (remainder.limbs[j] >> 31u) & 1u;
            remainder.limbs[j] = (remainder.limbs[j] << 1u) | rem_carry;
            rem_carry = next_c;
        }
        let bit_idx = total_bits - 1u - step;
        let word_idx = bit_idx >> 5u;
        let bit_in_word = (full_product[word_idx] >> (bit_idx & 31u)) & 1u;
        remainder.limbs[0] = remainder.limbs[0] | bit_in_word;

        var diff: MWN;
        var borrow: u32 = 0u;
        for (var j: u32 = 0u; j < LIMB_COUNT; j = j + 1u) {
            let rj = remainder.limbs[j];
            let mj = modulus.limbs[j];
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
