// Numerak Standard Library - Multi-Word Number Division (Register-Backed MSB-Jump Optimized)
// Performs integer division and writes both quotient and remainder to HEAP.
// Uses private register MWN arrays, active-limb tracking, and hardware firstLeadingBit()
// MSB-jump shifting (leaping directly across zero quotient bits instead of 1-bit restoring scans).
// Assumes the GraphCompiler provides:
// const LIMB_COUNT: u32 = ...;
// struct MWN { limbs: array<u32, LIMB_COUNT> }

fn mwn_divide(num_ptr: u32, den_ptr: u32, quot_ptr: u32, rem_ptr: u32) {
    var rem: MWN;
    var den: MWN;
    var quot: MWN;
    var sh_den: MWN;

    var r_limbs: u32 = 0u;
    var d_limbs: u32 = 0u;

    for (var i: u32 = 0u; i < LIMB_COUNT; i = i + 1u) {
        let rw = HEAP[num_ptr + i];
        let dw = HEAP[den_ptr + i];
        rem.limbs[i] = rw;
        den.limbs[i] = dw;
        quot.limbs[i] = 0u;
        if (rw != 0u) { r_limbs = i + 1u; }
        if (dw != 0u) { d_limbs = i + 1u; }
    }

    if (d_limbs > 0u && r_limbs >= d_limbs) {
        let bit_len_d = (d_limbs - 1u) * 32u + firstLeadingBit(den.limbs[d_limbs - 1u]) + 1u;
        let max_iters = r_limbs * 32u;

        for (var iter: u32 = 0u; iter < max_iters; iter = iter + 1u) {
            while (r_limbs > 0u && rem.limbs[r_limbs - 1u] == 0u) {
                r_limbs = r_limbs - 1u;
            }
            if (r_limbs < d_limbs) { break; }

            let bit_len_r = (r_limbs - 1u) * 32u + firstLeadingBit(rem.limbs[r_limbs - 1u]) + 1u;
            if (bit_len_r < bit_len_d) { break; }

            var shift = bit_len_r - bit_len_d;

            // Construct sh_den = den << shift across active limbs
            var word_shift = shift / 32u;
            var bit_shift = shift % 32u;
            var sh_limbs = d_limbs + word_shift + select(0u, 1u, bit_shift > 0u);
            if (sh_limbs > LIMB_COUNT) { sh_limbs = LIMB_COUNT; }

            for (var l: u32 = 0u; l < word_shift; l = l + 1u) {
                sh_den.limbs[l] = 0u;
            }
            if (bit_shift == 0u) {
                for (var l: u32 = 0u; l < d_limbs; l = l + 1u) {
                    if (l + word_shift < LIMB_COUNT) {
                        sh_den.limbs[l + word_shift] = den.limbs[l];
                    }
                }
            } else {
                let r_shift = 32u - bit_shift;
                var carry_sh: u32 = 0u;
                for (var l: u32 = 0u; l < d_limbs; l = l + 1u) {
                    let w = den.limbs[l];
                    if (l + word_shift < LIMB_COUNT) {
                        sh_den.limbs[l + word_shift] = (w << bit_shift) | carry_sh;
                    }
                    carry_sh = w >> r_shift;
                }
                if (d_limbs + word_shift < LIMB_COUNT) {
                    sh_den.limbs[d_limbs + word_shift] = carry_sh;
                }
            }

            // Compare rem >= sh_den from top active limb down
            var rem_ge_sh = true;
            let cmp_top = max(r_limbs, sh_limbs);
            for (var idx: u32 = 0u; idx < cmp_top; idx = idx + 1u) {
                let l = cmp_top - 1u - idx;
                let rv = select(0u, rem.limbs[l], l < r_limbs);
                let sv = select(0u, sh_den.limbs[l], l < sh_limbs);
                if (rv < sv) {
                    rem_ge_sh = false;
                    break;
                }
                if (rv > sv) {
                    break;
                }
            }

            // If den << shift overshot rem by 1 bit, step down shift by 1 (shift - 1 is guaranteed <= rem)
            if (!rem_ge_sh) {
                if (shift == 0u) { break; }
                shift = shift - 1u;

                // Shift sh_den right by 1 bit in-place across sh_limbs
                var carry_dn: u32 = 0u;
                for (var idx: u32 = 0u; idx < sh_limbs; idx = idx + 1u) {
                    let l = sh_limbs - 1u - idx;
                    let w = sh_den.limbs[l];
                    sh_den.limbs[l] = (w >> 1u) | (carry_dn << 31u);
                    carry_dn = w & 1u;
                }
            }

            // Subtract rem -= sh_den across r_limbs
            var borrow: u32 = 0u;
            for (var l: u32 = 0u; l < r_limbs; l = l + 1u) {
                let rv = rem.limbs[l];
                let sv = select(0u, sh_den.limbs[l], l < sh_limbs);
                let d1 = rv - sv;
                let b1 = select(0u, 1u, d1 > rv);
                let d2 = d1 - borrow;
                let b2 = select(0u, 1u, d2 > d1);
                rem.limbs[l] = d2;
                borrow = b1 + b2;
            }

            // Set bit `shift` in quotient
            let q_word = shift / 32u;
            let q_bit = shift % 32u;
            if (q_word < LIMB_COUNT) {
                quot.limbs[q_word] = quot.limbs[q_word] | (1u << q_bit);
            }
        }
    }

    for (var i: u32 = 0u; i < LIMB_COUNT; i = i + 1u) {
        HEAP[quot_ptr + i] = quot.limbs[i];
        HEAP[rem_ptr + i] = rem.limbs[i];
    }
}