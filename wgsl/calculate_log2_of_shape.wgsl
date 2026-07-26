// calculate_log2_of_shape.wgsl
// Calculates log2(C) + E + log2(2^k - 1)

@group(0) @binding(0) var<uniform> shape_params: vec3<f32>; // [log2(C), E, k]
@group(0) @binding(1) var<storage, read_write> output: array<f32>;

// log2(1 - 2^-k) approximation using the first term of the Mercator series
fn log2_approx(k: f32) -> f32 {
    let term = pow(2.0, -k);
    return -term / log(2.0); // log2(x) = ln(x) / ln(2)
}

@compute @workgroup_size(1)
fn main() {
    let log2_C = shape_params.x;
    let E = shape_params.y;
    let k = shape_params.z;

    // For large k, log2(2^k - 1) is very close to k.
    // The approximation adds a small correction.
    let log2_2k_minus_1 = k + log2_approx(k);
    
    output[0] = log2_C + E + log2_2k_minus_1;
}