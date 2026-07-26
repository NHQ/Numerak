// srm_check_detached.wgsl
// Checks if a PBA contains any terms within a specified exponent range.
// This is used to verify if a candidate pyramid is "detached" from lower-order terms.

struct Uniforms {
    threshold_exponent: u32,
    gap_size: u32,
};

@group(0) @binding(0) var<storage, read> input_exponents: array<u32>;
@group(0) @binding(1) var<uniform> uniforms: Uniforms;
@group(0) @binding(2) var<storage, read_write> result_flag: atomic<u32>; // Output: 1 if not detached, 0 if detached

@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) global_id: vec3<u32>) {
    let i = global_id.x;
    let num_exponents = arrayLength(&input_exponents);
    if (i >= num_exponents) { return; }

    let E = input_exponents[i];
    let lower_bound = uniforms.threshold_exponent - uniforms.gap_size;
    let upper_bound = uniforms.threshold_exponent;

    // Check if the exponent falls within the "gap" range just below the threshold.
    if (E >= lower_bound && E < upper_bound) {
        // A term was found in the gap, so the pyramid is NOT detached.
        // Set the flag to 1.
        atomicStore(&result_flag, 1u);
    }
}
