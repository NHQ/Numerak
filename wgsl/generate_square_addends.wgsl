// generate_square_addends.wgsl
// Generates the list of Multi-Word Numbers to be summed for the square algorithm.

// Helper function to perform a multi-word left shift.
// n: input array, bits: shift amount, output: output array
fn shiftLeft(n: ptr<storage, array<u32>, read>, n_len: u32, bits: u32, output: ptr<storage, array<u32>, read_write>, out_offset: u32) {
    let limb_shift = bits / 32u;
    let bit_shift = bits % 32u;
    let out_len = n_len * 2u;

    for (var i = 0u; i < out_len; i = i + 1u) {
        let out_idx = out_offset + i;
        var new_limb = 0u;
        
        if (i >= limb_shift) {
            let current_n_idx = i - limb_shift;
            if (current_n_idx < n_len) {
                new_limb = new_limb | ((*n)[current_n_idx] << bit_shift);
            }
        }

        if (i > limb_shift) {
            let prev_n_idx = i - limb_shift - 1;
            if (bit_shift > 0u && prev_n_idx < n_len) {
                 new_limb = new_limb | ((*n)[prev_n_idx] >> (32u - bit_shift));
            }
        }
        
        (*output)[out_idx] = new_limb;
    }
}

@group(0) @binding(0) var<storage, read> n: array<u32>;
@group(0) @binding(1) var<uniform> p: u32;
@group(0) @binding(2) var<storage, read_write> output_list: array<u32>;

@compute @workgroup_size(1)
fn main() {
    let n_len = arrayLength(&n);
    let addend_len = n_len * 2u; // Each addend is double the limbs of n
    var output_offset = 0u;

    // First, add n << p to the list
    shiftLeft(&n, n_len, p, &output_list, output_offset);
    output_offset = output_offset + addend_len;

    // Next, iterate through the bits of n and add n << i for each set bit
    for (var i = 0u; i < p; i = i + 1u) {
        let limb_idx = i / 32u;
        let bit_idx = i % 32u;

        if (limb_idx < n_len) {
            let limb = n[limb_idx];
            if ((limb >> bit_idx) & 1u) == 1u {
                shiftLeft(&n, n_len, i, &output_list, output_offset);
                output_offset = output_offset + addend_len;
            }
        }
    }
}
