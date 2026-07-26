// srm_generate_conv_kernel.wgsl

@group(0) @binding(0) var<storage, read_write> kernel_pba: array<vec2<u32>>;
@group(0) @binding(1) var<uniform> size: u32;

// This shader generates a kernel for the SRM convolution.
// The kernel is a series of powers of 2, which is used to isolate bits in the input value.
@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) global_id: vec3<u32>) {
    let i = global_id.x;
    if (i >= size) {
        return;
    }

    // The coefficient is always 1 for the kernel.
    // The exponent is 2^i.
    kernel_pba[i] = vec2<u32>(1u, 1u << i);
}
