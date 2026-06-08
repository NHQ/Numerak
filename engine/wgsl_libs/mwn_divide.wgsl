// Numerak Standard Library - Multi-Word Number Division (Corrected)
// Performs division and returns both quotient and remainder.
// Implements a raw, unchecked bit-by-bit restoring long division using u32.
// Assumes the GraphCompiler provides:
// const LIMB_COUNT: u32 = ...;
// struct MWN { limbs: array<u32, LIMB_COUNT> }

fn mwn_divide(num_ptr: u32, den_ptr: u32, quot_ptr: u32, rem_ptr: u32) {
    for (var i: u32 = 0u; i < LIMB_COUNT; i = i + 1u) {
        HEAP[quot_ptr + i] = 0u;
        HEAP[rem_ptr + i] = 0u;
    }

    let total_bits = LIMB_COUNT * 32u;
    for (var i: u32 = 0u; i < total_bits; i = i + 1u) {
        var carry: u32 = 0u;
        for (var j: u32 = 0u; j < LIMB_COUNT; j = j + 1u) {
            let next_carry = (HEAP[rem_ptr + j] >> 31u) & 1u;
            HEAP[rem_ptr + j] = (HEAP[rem_ptr + j] << 1u) | carry;
            carry = next_carry;
        }

        let num_bit_index = total_bits - 1u - i;
        let num_word = num_bit_index / 32u;
        let num_bit = (HEAP[num_ptr + num_word] >> (num_bit_index % 32u)) & 1u;
        HEAP[rem_ptr + 0u] = HEAP[rem_ptr + 0u] | num_bit;

        var remainder_ge_den = true;
        for (var j: i32 = i32(LIMB_COUNT) - 1; j >= 0; j = j - 1) {
            let r_val = HEAP[rem_ptr + u32(j)];
            let d_val = HEAP[den_ptr + u32(j)];
            if (r_val < d_val) {
                remainder_ge_den = false;
                break;
            }
            if (r_val > d_val) {
                break;
            }
        }

        if (remainder_ge_den) {
            var borrow: u32 = 0u;
            for (var j: u32 = 0u; j < LIMB_COUNT; j = j + 1u) {
                let r_val = HEAP[rem_ptr + j];
                let d_val = HEAP[den_ptr + j];
                let d1 = r_val - d_val;
                let b1 = select(0u, 1u, d1 > r_val);
                let d2 = d1 - borrow;
                let b2 = select(0u, 1u, d2 > d1);
                HEAP[rem_ptr + j] = d2;
                borrow = b1 + b2;
            }
            HEAP[quot_ptr + num_word] = HEAP[quot_ptr + num_word] | (1u << (num_bit_index % 32u));
        }
    }
}