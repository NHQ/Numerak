// Numerak/wgsl/pba_identity_s_generator.wgsl
// Generates a Positional Bit Array (PBA) representing X^2 using pure additive bit-shifts.
// No multiplication ALUs are used.

struct PBA {
    bins: array<atomic<u32>, 256>
}

@group(0) @binding(0) var<storage, read> input_X: array<u32>;
@group(0) @binding(1) var<storage, read_write> pba: PBA;

@compute @workgroup_size(256)
fn main(@builtin(global_invocation_id) global_id: vec3<u32>) {
    let i = global_id.x;
    
    // We only support 256-bit numbers for this proof
    if (i >= 256u) { return; }
    
    // Extract bit i from the input MWN (8 limbs of 32 bits = 256 bits)
    let limb_i = i / 32u;
    let bit_idx_i = i % 32u;
    let b_i = (input_X[limb_i] >> bit_idx_i) & 1u;
    
    // If bit i is 0, this thread has no work to do
    if (b_i == 0u) { return; }
    
    // ----------------------------------------------------
    // BASE TERM (i == j)
    // Coeff = 1. Value = 2^(2i).
    // Action: Atomic Add 1 to PBA bin 2i
    // ----------------------------------------------------
    if (2u * i < 256u) {
        atomicAdd(&pba.bins[2u * i], 1u);
    }
    
    // ----------------------------------------------------
    // CROSS TERMS (i > j)
    // Coeff = 2. Value = 2^(i+j) * 2 = 2^(i+j+1).
    // Action: Loop over j < i. If bit j == 1, Atomic Add 1 to PBA bin i+j+1
    // ----------------------------------------------------
    for (var j = 0u; j < i; j = j + 1u) {
        let limb_j = j / 32u;
        let bit_idx_j = j % 32u;
        let b_j = (input_X[limb_j] >> bit_idx_j) & 1u;
        
        if (b_j == 1u) {
            let shift_val = i + j + 1u;
            if (shift_val < 256u) {
                atomicAdd(&pba.bins[shift_val], 1u);
            }
        }
    }
}
