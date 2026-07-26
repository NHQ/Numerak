// srm_pyramid_transform.wgsl
// Finds the term with the minimum exponent in a PBA.
// This effectively performs the deconvolution V/K = m for the simple case where m is a single term.

@group(0) @binding(0) var<storage, read> input_exponents: array<u32>;

// output_min_info[0]: stores the minimum exponent found so far.
// output_min_info[1]: stores the index of that minimum exponent.
@group(0) @binding(1) var<storage, read_write> output_min_info: array<atomic<u32>, 2>;

@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) global_id: vec3<u32>) {
    let i = global_id.x;
    let num_exponents = arrayLength(&input_exponents);
    if (i >= num_exponents) { return; }

    let exponent = input_exponents[i];
    
    var current_min_expo = atomicLoad(&output_min_info[0]);

    // Loop to ensure that if a new minimum is found by another thread,
    // this thread re-evaluates.
    while (exponent < current_min_expo) {
        // Attempt to set the new minimum exponent.
        let original_min = atomicCompareExchangeWeak(&output_min_info[0], current_min_expo, exponent);
        
        // If our exchange was successful, we have the new minimum.
        // Now we can set the index.
        if (original_min.old_value == current_min_expo) {
            atomicStore(&output_min_info[1], i);
            break; // Our job is done.
        }
        
        // If we failed, another thread set a new minimum.
        // Update our local current_min_expo and try again.
        current_min_expo = original_min.old_value;
    }
}
