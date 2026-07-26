// pba_full_subtractor.wgsl
// Performs a single, full borrow-save subtraction for one bin.
// D = A - B - Br_in
// is equivalent to:
// Difference = A ^ B ^ Br_in
// Borrow_Out = (~A & B) | (~(A ^ B) & Br_in)

const MAX_COEFFS_PER_BIN: u32 = 255u;

@group(0) @binding(0) var<uniform> bin_to_process: u32;
@group(0) @binding(1) var<uniform> incoming_borrow: u32;

@group(0) @binding(2) var<storage, read> pba_a: array<u32>;
@group(0) @binding(3) var<storage, read> pba_b: array<u32>;
@group(0) @binding(4) var<storage, read_write> pba_result: array<u32>;
@group(0) @binding(5) var<storage, read_write> new_borrow_out: u32;

@compute @workgroup_size(1)
fn main() {
    let bin_offset = bin_to_process * MAX_COEFFS_PER_BIN;

    // Since the input PBAs are normalized, we assume one coefficient per bin.
    // For simplicity, we just read from the base offset of the bin.
    let a = pba_a[bin_offset];
    let b = pba_b[bin_offset];

    // Perform subtraction with borrow correctly on whole integers.
    // The bitwise logic (XOR) was incorrect for this high-level operation.
    
    // First, subtract the incoming borrow from A.
    // This may itself generate a borrow if the incoming borrow is larger than A.
    let borrow1 = u32(incoming_borrow > a);
    let diff1 = a - incoming_borrow;

    // Next, subtract B from the result.
    // This may generate a second borrow.
    let borrow2 = u32(b > diff1);
    let diff2 = diff1 - b;

    // The final difference is the result for this bin.
    pba_result[bin_offset] = diff2;
    // The total borrow to propagate to the next (higher) bin is the sum of the borrows.
    new_borrow_out = borrow1 + borrow2;
}
