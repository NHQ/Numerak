const MAX_BINS: u32 = 256u;
const WORKGROUP_SIZE: u32 = 256u;

// Input is a normalized Zeckendorf PBA (0 or 1 per bin)
@group(0) @binding(0) var<storage, read> input_pba: array<u32>;

// Output is a sparse list of indices representing the shifted grammar.
// Size should be MAX_BINS * 2 (each input root creates up to 2 output roots).
// This output is designed to be fed directly into `initial_coeffs` of `pba_orchestrator_v2.wgsl`.
@group(0) @binding(1) var<storage, read_write> output_coeffs: array<u32>;

// The Lucas shift offset (e.g. 4 for base-7 multiplication)
@group(0) @binding(2) var<uniform> lucas_offset: u32;

@compute @workgroup_size(WORKGROUP_SIZE, 1, 1)
fn main(@builtin(global_invocation_id) global_id: vec3<u32>) {
    let thread_idx = global_id.x;
    
    // Each thread inspects one bin of the input PBA
    if (thread_idx >= MAX_BINS) {
        return;
    }
    
    let is_active = input_pba[thread_idx];
    
    // Initialize outputs to 0 (which means empty slot for the orchestrator)
    output_coeffs[thread_idx * 2u] = 0u;
    output_coeffs[thread_idx * 2u + 1u] = 0u;
    
    if (is_active > 0u) {
        let i = thread_idx;
        let k = lucas_offset;
        
        // 1. Upward Shift: F_{i+k}
        let up_index = i + k;
        output_coeffs[thread_idx * 2u] = up_index;
        
        // 2. Downward Shift: F_{i-k}
        if (i > k) {
            output_coeffs[thread_idx * 2u + 1u] = i - k;
        } else if (i == k) {
            // F_0 is 0, outputs 0
            output_coeffs[thread_idx * 2u + 1u] = 0u;
        } else {
            // Negative Fibonacci indices: F_{-n} = (-1)^{n+1} F_n
            let abs_val = k - i;
            let term_sign = abs_val % 2u; // 0 if even, 1 if odd
            
            if (term_sign == 1u) {
                // Positive term, just push the absolute value
                output_coeffs[thread_idx * 2u + 1u] = abs_val;
            } else {
                // Negative term.
                // WGSL integers don't have signs in the orchestrator array (it expects u32 indices).
                // Wait! The orchestrator v2 only performs ADDITION. It cannot subtract.
                // If the term is negative, we need a subtraction phase or a subtract_parallel kernel.
                // But wait, the CPU GoldenDorf uses `X.sub(tailDorf)`.
                // The GPU megakernel uses `pba_orchestrator_v2.wgsl` for addition and 
                // `pba_subtract_parallel.wgsl` for subtraction!
                // For now, let's flag the highest bit to indicate negative to a pre-processor,
                // OR we just leave it as 0 if we assume astrolarge numbers won't hit the negative tail often?
                // Actually, since $k$ is very small (e.g., 4 for base-7), this only affects the 4 lowest bits!
                // If it's negative, we mark it with a special flag bit (e.g. 1<<31).
                output_coeffs[thread_idx * 2u + 1u] = abs_val | (1u << 31u);
            }
        }
    }
}
