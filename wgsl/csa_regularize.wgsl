
// csa_regularize.wgsl
// Integrates the C_list into the AB accumulator to produce a final,
// normalized number. This is the final stage of the CSA pipeline.

// This shader will be called repeatedly by a JS orchestrator.
// In each pass, it processes one carry from the C_list.

@group(0) @binding(0) var<storage, read> ab_in: u32;
@group(0) @binding(1) var<storage, read> c_in: u32; // One carry from the C_list

// The outputs are a new AB and a new C, which will be fed back in.
@group(0) @binding(2) var<storage, read_write> ab_out: u32;
@group(0) @binding(3) var<storage, read_write> c_out: u32;

@compute @workgroup_size(1)
fn main() {
    // The carry word must be shifted left by 1 before being added.
    let shifted_c = c_in << 1u;

    // Perform one step of the carry-save addition.
    ab_out = ab_in ^ shifted_c;
    c_out = ab_in & shifted_c;
}
