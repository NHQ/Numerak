// srm_analyze_shape.wgsl

struct PBA {
    coeff: u32,
    expo: u32,
};

@group(0) @binding(0) var<storage, read> pba_m: array<PBA>;
@group(0) @binding(1) var<storage, read_write> result: atomic<u32>;
@group(0) @binding(2) var<uniform> m_len: u32;

@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) global_id: vec3<u32>) {
    let i = global_id.x;
    if (i >= m_len) {
        return;
    }

    let bin = pba_m[i];
    if (bin.coeff > 0u) {
        // Atomically find the maximum exponent among all bins with non-zero coefficients.
        // This is a common pattern for reduction operations on the GPU.
        atomicMax(&result, bin.expo);
    }
}

// The result buffer should be initialized to 0 before dispatching this kernel.
// The atomicMax operation will then correctly find the maximum exponent across all threads.
