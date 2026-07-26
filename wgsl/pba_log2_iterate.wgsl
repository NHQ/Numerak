// pba_log2_iterate.wgsl
// This shader implements the full iterative log2 algorithm on a Power-Bin Array (PBA).
// It is designed to be called once, performing the entire loop on the GPU.

struct Bin {
    exponent: u32,
    coefficient: u32,
};

// Input PBA. Coefficients will be zeroed out as blocks are processed.
@group(0) @binding(0) var<storage, read_write> pba: array<Bin>;
// Output buffer for the final calculated log2 value.
@group(0) @binding(1) var<storage, read_write> output_log: array<f32>;
// Uniforms for control.
@group(0) @binding(2) var<uniform> max_iterations: u32;

// --- Helper Functions ---

// Finds if a bin with a specific exponent and coefficient of 1 exists.
// This is a simplified check; a more robust version might use a sorted PBA and binary search.
fn exists(exp: u32) -> bool {
    for (var i = 0u; i < arrayLength(&pba); i = i + 1u) {
        if (pba[i].exponent == exp && pba[i].coefficient == 1u) {
            return true;
        }
    }
    return false;
}

// Zeros the coefficient of a bin for a given exponent.
fn zero_out_bin(exp: u32) {
    for (var i = 0u; i < arrayLength(&pba); i = i + 1u) {
        if (pba[i].exponent == exp) {
            pba[i].coefficient = 0u;
            break;
        }
    }
}

// Approximates log2(1 - 2^-k) for the log2(2^k - 1) calculation.
// Uses the first term of the Mercator series: ln(1+x) approx x.
// log2(1 - 2^-k) = ln(1 - 2^-k) / ln(2) approx (-2^-k) / ln(2)
fn log2_approx(k: f32) -> f32 {
    let term = pow(2.0, -k);
    return -term / 0.69314718056; // ln(2)
}


@compute @workgroup_size(1)
fn main() {
    var total_log: f32 = 0.0;

    for (var iter = 0u; iter < max_iterations; iter = iter + 1u) {
        // 1. Find the maximum exponent in the current PBA.
        var max_exponent = 0u;
        var found_max = false;
        for (var i = 0u; i < arrayLength(&pba); i = i + 1u) {
            if (pba[i].coefficient == 1u) {
                if !found_max || pba[i].exponent > max_exponent {
                    max_exponent = pba[i].exponent;
                    found_max = true;
                }
            }
        }

        // If no bins with coefficient 1 are left, we're done.
        if !found_max {
            break;
        }

        // 2. Find the length of the contiguous block ending at max_exponent.
        var len: u32 = 0u;
        var current_exponent = max_exponent;
        loop {
            if (exists(current_exponent)) {
                len = len + 1u;
                if (current_exponent == 0u) {
                    break; // Prevent u32 underflow
                }
                current_exponent = current_exponent - 1u;
            } else {
                break;
            }
        }

        if (len == 0u) {
            // Should not happen if found_max is true, but as a safeguard.
            break;
        }

        // 3. Calculate the partial log for this shape.
        // The shape is (2^len - 1) * 2^start_exponent.
        let start_exponent = f32(max_exponent - len + 1u);
        let k = f32(len);
        
        // log2(shape) = log2(2^k - 1) + E
        // log2(2^k - 1) = log2(2^k * (1 - 2^-k)) = k + log2(1 - 2^-k)
        let log2_2k_minus_1 = k + log2_approx(k);
        total_log = total_log + start_exponent + log2_2k_minus_1;

        // 4. Zero out the bins that were part of the processed block.
        for (var i = 0u; i < len; i = i + 1u) {
            zero_out_bin(max_exponent - i);
        }
    }

    output_log[0] = total_log;
}
