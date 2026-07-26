
// csa_add.wgsl
// Performs a single carry-save addition step.
// Given an accumulator A and a new number B, it produces:
// - result_sum: A XOR B
// - result_carry: A AND B

// This shader operates on single u32 words, forming the basis
// of the "Accumulator and Carry-List" architecture.

@group(0) @binding(0) var<storage, read> a: u32;
@group(0) @binding(1) var<storage, read> b: u32;
@group(0) @binding(2) var<storage, read_write> result_sum: u32;
@group(0) @binding(3) var<storage, read_write> result_carry: u32;

@compute @workgroup_size(1)
fn main() {
    // The carry-free sum is the bitwise XOR.
    result_sum = a ^ b;

    // The generated carries are the bitwise AND.
    // These will be shifted and added in a later stage.
    result_carry = a & b;
}
