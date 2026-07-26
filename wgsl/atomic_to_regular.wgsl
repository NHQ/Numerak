// atomic_to_regular.wgsl
// Converts fat limb buffers from atomic<u32> to regular u32.

@group(0) @binding(0) var<storage, read_write> atomic_in_low: array<atomic<u32>>;
@group(0) @binding(1) var<storage, read_write> atomic_in_high: array<atomic<u32>>;
@group(0) @binding(2) var<storage, read_write> regular_out_low: array<u32>;
@group(0) @binding(3) var<storage, read_write> regular_out_high: array<u32>;

@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) global_id: vec3<u32>) {
    let i = global_id.x;
    if (i >= arrayLength(&atomic_in_low)) {
        return;
    }
    regular_out_low[i] = atomicLoad(&atomic_in_low[i]);
    regular_out_high[i] = atomicLoad(&atomic_in_high[i]);
}