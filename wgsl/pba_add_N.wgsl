// pba_add_N.wgsl

// This kernel performs a specialized addition of two homologous PBAs, A and B,
// under the constraint that their coefficients are identical for each exponent.
// The operation A + B is therefore equivalent to 2 * A.
// In a PBA representation, this is a simple shift, implemented by
// incrementing the exponent of every non-zero bin by 1.

struct Bin {
    coeff: u32,
    expo: u32,
};

@group(0) @binding(0) var<storage, read> pba_in: array<Bin>;
@group(0) @binding(1) var<storage, read_write> pba_out: array<Bin>;
@group(0) @binding(2) var<uniform> pba_len: u32;

@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) global_id: vec3<u32>) {
    let idx = global_id.x;

    if (idx >= pba_len) {
        return;
    }

    let bin_in = pba_in[idx];

    // If the coefficient is non-zero ("hot"), then we perform the 2*A operation.
    if (bin_in.coeff > 0u) {
        // The new coefficient is the same as the original.
        pba_out[idx].coeff = bin_in.coeff;
        // The new exponent is shifted by 1 (multiplied by 2).
        pba_out[idx].expo = bin_in.expo + 1u;
    } else {
        // If the bin is not hot, it remains not hot.
        pba_out[idx].coeff = 0u;
        pba_out[idx].expo = bin_in.expo;
    }
}
