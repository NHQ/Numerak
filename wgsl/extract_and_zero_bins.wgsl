// extract_and_zero_bins.wgsl
// Extracts a shape from a PBA and zeroes out the original bins.

@group(0) @binding(0) var<storage, read_write> pba_in_exponents: array<u32>;
@group(0) @binding(1) var<storage, read_write> pba_in_coeffs: array<u32>;
@group(0) @binding(2) var<storage, read_write> pba_shape_exponents: array<u32>;
@group(0) @binding(3) var<storage, read_write> pba_shape_coeffs: array<u32>;
struct ShapeInfo {
    start_idx: u32,
    len: u32,
};
@group(0) @binding(4) var<uniform> shape_info: ShapeInfo;

@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) global_id: vec3<u32>) {
    let start_idx = shape_info.start_idx;
    let len = shape_info.len;
    let i = global_id.x;

    if (i < len) {
        // 'in_idx' is the index into the sparse exponents array.
        let in_idx = start_idx + i;
        
        // 'exponent_val' is the actual exponent (the limb index) we need to work with.
        let exponent_val = pba_in_exponents[in_idx];

        // Copy the shape data out using the correct exponent value to index the coefficients.
        pba_shape_exponents[i] = exponent_val;
        pba_shape_coeffs[i] = pba_in_coeffs[exponent_val];
        
        // Zero out the original bin in the dense coefficient array using the correct exponent.
        pba_in_coeffs[exponent_val] = 0u;
    }
}
