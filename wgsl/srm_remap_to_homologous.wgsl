// srm_remap_to_homologous.wgsl

// This kernel takes a decomposed input PBA and the "skeleton" list of
// sorted, unique exponents. It produces a new PBA that is homologous
// to the skeleton.

// For each exponent in the skeleton, it looks up if that exponent exists
// in the input PBA.
// - If it exists, it copies the corresponding coefficient (which will be 1).
// - If it does not exist, it writes a coefficient of 0.

struct Bin {
    coeff: u32,
    expo: u32,
};

@group(0) @binding(0) var<storage, read> input_pba: array<Bin>;
@group(0) @binding(1) var<storage, read> input_pba_count: u32;
@group(0) @binding(2) var<storage, read> skeleton_exponents: array<u32>;
@group(0) @binding(3) var<storage, read> skeleton_len: u32;
@group(0) @binding(4) var<storage, read_write> output_homologous_pba: array<Bin>;

// Performs a binary search to find the target_expo in the input_pba.
// Returns the coefficient if found, otherwise returns 0.
fn find_coefficient(target_expo: u32) -> u32 {
    var low = 0u;
    var high = input_pba_count;

    while (low < high) {
        let mid = (low + high) / 2u;
        let mid_expo = input_pba[mid].expo;

        if (mid_expo == target_expo) {
            return input_pba[mid].coeff; // Should be 1
        } else if (mid_expo < target_expo) {
            low = mid + 1u;
        } else {
            high = mid;
        }
    }

    return 0u; // Not found
}

@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) global_id: vec3<u32>) {
    let idx = global_id.x;

    if (idx >= skeleton_len) {
        return;
    }

    let target_exponent = skeleton_exponents[idx];

    // Find the coefficient for this exponent in the original PBA.
    // This assumes the input_pba is sorted by exponent, which the
    // binary decomposition and a subsequent sort step would ensure.
    let coefficient = find_coefficient(target_exponent);

    // Write the new bin to the output PBA.
    output_homologous_pba[idx].expo = target_exponent;
    output_homologous_pba[idx].coeff = coefficient;
}
