// pba_exp2_reconstruct.wgsl (v6 - Tautological Reconstruction)
// This shader correctly reconstructs a number A from its MSB and its Remainder.
// A = MSB + Remainder
// The "log_int" PBA contains the MSB, and the "log_frac" PBA contains the Remainder.

@group(0) @binding(0) var<storage, read_write> pba_msb: array<atomic<u32>>;
@group(0) @binding(1) var<storage, read_write> pba_remainder: array<atomic<u32>>;
@group(0) @binding(2) var<storage, read_write> pba_result: array<atomic<u32>>;

const PBA_SIZE: u32 = 256u;

@compute @workgroup_size(PBA_SIZE)
fn main(@builtin(global_invocation_id) global_id: vec3<u32>) {
    let thread_idx = global_id.x;

    // The reconstruction is a simple parallel addition of the two input PBAs.
    let val_msb = atomicLoad(&pba_msb[thread_idx]);
    let val_rem = atomicLoad(&pba_remainder[thread_idx]);

    atomicStore(&pba_result[thread_idx], val_msb + val_rem);
}
