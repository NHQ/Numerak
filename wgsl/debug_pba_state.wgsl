// debug_pba_state.wgsl
// A simple shader to copy the state of the PBA workspace and counts
// to output buffers for CPU-side inspection.

@group(0) @binding(0) var<storage, read_write> pba_workspace_in: array<atomic<u32>>;
@group(0) @binding(1) var<storage, read_write> pba_counts_in: array<atomic<u32>>;
@group(0) @binding(2) var<storage, read_write> pba_workspace_out: array<u32>;
@group(0) @binding(3) var<storage, read_write> pba_counts_out: array<u32>;

@compute @workgroup_size(256, 1, 1)
fn main(@builtin(global_invocation_id) global_id: vec3<u32>) {
    let idx = global_id.x;

    // Copy counts if within bounds
    let counts_size = arrayLength(&pba_counts_out);
    if (idx < counts_size) {
        pba_counts_out[idx] = atomicLoad(&pba_counts_in[idx]);
    }

    // Copy workspace if within bounds
    let workspace_size = arrayLength(&pba_workspace_out);
    if (idx < workspace_size) {
         pba_workspace_out[idx] = atomicLoad(&pba_workspace_in[idx]);
    }
}