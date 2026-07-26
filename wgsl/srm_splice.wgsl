// srm_splice.wgsl

// This shader performs a parallel "splice" operation on two numbers, A and B.
// It assumes the inputs have been pre-processed into dense arrays based on
// the union of their exponents.

// A PBA Element for writing sparse results.
struct PBA_Element {
    coeff: u32,
    expo: u32,
};

// Input buffers
@group(0) @binding(0) var<storage, read> exponents: array<u32>; // The union of exponents from A and B
@group(0) @binding(1) var<storage, read> coeffs_A: array<u32>;  // Coefficients of A, aligned with `exponents`
@group(0) @binding(2) var<storage, read> coeffs_B: array<u32>;  // Coefficients of B, aligned with `exponents`

// Output buffers
@group(0) @binding(3) var<storage, read_write> pba_common: array<PBA_Element>;
@group(0) @binding(4) var<storage, read_write> pba_rem_A: array<PBA_Element>;
@group(0) @binding(5) var<storage, read_write> pba_rem_B: array<PBA_Element>;

@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) global_id: vec3<u32>) {
    let i = global_id.x;
    let len = arrayLength(&exponents);
    if (i >= len) {
        return;
    }

    let expo = exponents[i];
    let coeff_A = coeffs_A[i];
    let coeff_B = coeffs_B[i];

    // Determine the common coefficient (the minimum)
    let common_coeff = min(coeff_A, coeff_B);

    // Calculate the remainder coefficients
    let rem_A_coeff = coeff_A - common_coeff;
    let rem_B_coeff = coeff_B - common_coeff;

    // Write the results to the output buffers at the same index.
    // The JS orchestrator will be responsible for filtering out zero-coefficient elements later.
    pba_common[i] = PBA_Element(common_coeff, expo);
    pba_rem_A[i] = PBA_Element(rem_A_coeff, expo);
    pba_rem_B[i] = PBA_Element(rem_B_coeff, expo);
}
