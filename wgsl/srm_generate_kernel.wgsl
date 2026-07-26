// srm_generate_kernel.wgsl
// Generates the SRM kernel K = 2^0 + 2^2 + 2^4 + ...
// The PBA representation is a series of terms {coeff: 1, expo: 2*i}.

struct PbaTerm {
    coeff: u32,
    expo: u32,
};

@group(0) @binding(0) var<storage, read_write> out_pba: array<PbaTerm>;

@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) global_id: vec3<u32>) {
    let i = global_id.x;
    let num_elements = arrayLength(&out_pba);

    if (i >= num_elements) {
        return;
    }

    // For the kernel K, every coefficient is 1.
    out_pba[i].coeff = 1u;
    
    // The exponent is 2*i.
    out_pba[i].expo = 2u * i;
}
