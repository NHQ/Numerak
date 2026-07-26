// log2_initialize.wgsl

struct Config {
    num_limbs: u32,
    fractional_bits: u32,
};

@group(0) @binding(0) var<storage, read> input_mwn: array<u32>;
@group(0) @binding(1) var<storage, read_write> integer_part_mwn: array<u32>;
@group(0) @binding(2) var<storage, read_write> normalized_mwn: array<u32>; // This will be 'x'
@group(0) @binding(3) var<uniform> config: Config;

const BITS_PER_LIMB: u32 = 32u;

fn msb_u32(n: u32) -> i32 {
    if (n == 0u) { return -1; }
    var bit = 0;
    var val = n;
    if (val >= 0x10000) { val >>= 16; bit += 16; }
    if (val >= 0x100)   { val >>= 8;  bit += 8; }
    if (val >= 0x10)    { val >>= 4;  bit += 4; }
    if (val >= 0x4)     { val >>= 2;  bit += 2; }
    if (val >= 0x2)     { val >>= 1;  bit += 1; }
    return i32(bit);
}

@compute @workgroup_size(1)
fn main() {
    var total_msb: i32 = -1;
    for (var i = config.num_limbs; i > 0u; i = i - 1u) {
        let idx = i - 1u;
        if (input_mwn[idx] > 0u) {
            total_msb = i32(idx * BITS_PER_LIMB) + msb_u32(input_mwn[idx]);
            break;
        }
    }

    if (total_msb < 0) {
        for (var i = 0u; i < config.num_limbs; i = i + 1u) {
            integer_part_mwn[i] = 0u;
            normalized_mwn[i] = 0u;
        }
        return;
    }

    let integer_part_val = total_msb - i32(config.fractional_bits);
    
    // Store integer part as a fixed-point MWN
    if (integer_part_val >= 0) {
        let val = u32(integer_part_val);
        let shift = config.fractional_bits;
        let limb_shift = shift / BITS_PER_LIMB;
        let bit_shift = shift % BITS_PER_LIMB;

        for (var i = 0u; i < config.num_limbs; i = i+1u) {
            integer_part_mwn[i] = 0u;
        }

        if (limb_shift < config.num_limbs) {
            integer_part_mwn[limb_shift] = val << bit_shift;
        }
        if (bit_shift > 0u && limb_shift + 1u < config.num_limbs) {
            integer_part_mwn[limb_shift + 1u] = val >> (BITS_PER_LIMB - bit_shift);
        }
    } else {
        // Negative logs not supported
        for (var i = 0u; i < config.num_limbs; i = i+1u) {
            integer_part_mwn[i] = 0u;
        }
    }

    // Normalize the input to the range [1.0, 2.0)
    // The amount to shift is the integer part of the log.
    let shift_amount = u32(integer_part_val);
    let limb_shift = shift_amount / BITS_PER_LIMB;
    let bit_shift = shift_amount % BITS_PER_LIMB;

    for (var i = 0u; i < config.num_limbs; i = i + 1u) {
        let read_idx = i + limb_shift;
        var result: u32 = 0u;

        if (read_idx < config.num_limbs) {
            result = result | (input_mwn[read_idx] >> bit_shift);
        }
        if (bit_shift > 0u && (read_idx + 1u) < config.num_limbs) {
            result = result | (input_mwn[read_idx + 1u] << (BITS_PER_LIMB - bit_shift));
        }
        normalized_mwn[i] = result;
    }
}

