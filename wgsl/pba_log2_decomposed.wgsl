// pba_log2_decomposed.wgsl
// A monolithic shader that computes the decomposed logarithm of a normalized PBA.
// It takes one input PBA (pba_in) and outputs two PBAs:
// 1. pba_log_int: Contains a single '1' at the bin corresponding to the integer log.
// 2. pba_log_frac: Contains the normalized remainder (the fractional part).

@group(0) @binding(0) var<storage, read_write> pba_in: array<atomic<u32>>;
@group(0) @binding(1) var<storage, read_write> pba_log_int: array<atomic<u32>>;
@group(0) @binding(2) var<storage, read_write> pba_log_frac: array<atomic<u32>>;

const WORKGROUP_SIZE: u32 = 256u;

var<workgroup> wg_log_int: atomic<i32>;

@compute @workgroup_size(WORKGROUP_SIZE)
fn main(@builtin(global_invocation_id) global_id: vec3<u32>) {
    let thread_idx = global_id.x;
    let pba_len = arrayLength(&pba_in);

    if (thread_idx == 0) {
        atomicStore(&wg_log_int, -1);
    }
    workgroupBarrier();

    if (thread_idx == 0) {
        for (var i = i32(pba_len) - 1; i >= 0; i = i - 1) {
            if (atomicLoad(&pba_in[u32(i)]) > 0u) {
                atomicStore(&wg_log_int, i);
                break;
            }
        }
    }
    workgroupBarrier();

    let final_log_int = atomicLoad(&wg_log_int);

    if (final_log_int != -1) {
        // Integer part PBA
        if (thread_idx == u32(final_log_int)) {
            atomicStore(&pba_log_int[thread_idx], 1u);
        } else {
            atomicStore(&pba_log_int[thread_idx], 0u);
        }

        // Fractional part PBA (copy everything except the MSB)
        if (thread_idx != u32(final_log_int)) {
            let val = atomicLoad(&pba_in[thread_idx]);
            atomicStore(&pba_log_frac[thread_idx], val);
        } else {
            atomicStore(&pba_log_frac[thread_idx], 0u);
        }
    }
}

