// find_contiguous_blocks.wgsl
// Finds the most significant (highest exponent) contiguous block of bins.
// This is a simplified, robust version.

@group(0) @binding(0) var<storage, read> exponents: array<u32>;
@group(0) @binding(1) var<storage, read_write> output: array<u32>; // [start_index, length, coefficient_is_one]

@compute @workgroup_size(1)
fn main() {
    let n = arrayLength(&exponents);
    if (n == 0u) {
        output[0] = 0u;
        output[1] = 0u;
        output[2] = 1u;
        return;
    }

    var last_block_start_idx = 0u;
    var last_block_len = 0u;

    if (n > 0u) {
        last_block_start_idx = n - 1u;
        last_block_len = 1u;
        for (var i = n - 1u; i > 0u; i = i - 1u) {
            if (exponents[i] == exponents[i - 1u] + 1u) {
                last_block_start_idx = i - 1u;
                last_block_len = last_block_len + 1u;
            } else {
                break; // Found the start of the most significant block
            }
        }
    }
    
    // Check if the PBA is effectively zero. If the highest exponent is 0,
    // and the block length is 1, it's the number 1. If the highest is 0
    // and length is 0, it's empty.
    if (n == 1u && exponents[0] == 0u) {
        output[0] = 0u;
        output[1] = 1u;
    } else if (last_block_len > 0u) {
        var is_zero = true;
        for (var i = 0u; i < last_block_start_idx; i=i+1u) {
            if (exponents[i] != 0u) {
                is_zero = false;
                break;
            }
        }
        if (is_zero && last_block_start_idx == 0u && exponents[0] == 0u) {
             output[0] = 0u;
             output[1] = 0u;
        } else {
            output[0] = last_block_start_idx;
            output[1] = last_block_len;
        }
    } else {
        output[0] = 0u;
        output[1] = 0u;
    }


    output[2] = 1u; // Assume coefficient is 1 for now
}