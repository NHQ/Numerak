// add_to_fat_limbs.wgsl
// Adds a single, regular multi-word number to an existing fat-limb buffer.

@group(0) @binding(0) var<storage, read> number_to_add: array<u32>;
@group(0) @binding(1) var<storage, read_write> fat_limbs_low: array<atomic<u32>>;
@group(0) @binding(2) var<storage, read_write> fat_limbs_high: array<atomic<u32>>;

@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) global_id: vec3<u32>) {
    let i = global_id.x;

    // Perform a dummy read on fat_limbs_high to prevent the compiler from
    // optimizing away this binding, which is required by the pipeline structure.
    if (i == 0u) {
        let dummy_read = atomicLoad(&fat_limbs_high[0]);
    }

    if (i >= arrayLength(&number_to_add)) {
        return;
    }

    let value_to_add = number_to_add[i];
    if (value_to_add == 0u) {
        return;
    }

    atomicAdd(&fat_limbs_low[i], value_to_add);
    // The subsequent runNormalization step will handle all carry propagation.
    // The faulty carry logic that was here has been removed.
}


