// pba_add.wgsl

// This kernel performs a bitwise-isomorphic addition on two homologous PBAs.
// Because the PBAs have the same length and the same exponents in the same
// order, addition is a simple, element-wise operation.

struct Bin {
    coeff: u32,
    expo: u32,
};

@group(0) @binding(0) var<storage, read> pba_a: array<Bin>;
@group(0) @binding(1) var<storage, read> pba_b: array<Bin>;
@group(0) @binding(2) var<uniform> pba_len: u32;
@group(0) @binding(3) var<storage, read_write> pba_out: array<Bin>;

@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) global_id: vec3<u32>) {
    let idx = global_id.x;

    if (idx >= pba_len) {
        return;
    }

    let sum = pba_a[idx].coeff + pba_b[idx].coeff;
    
    // Output is twice the size of input to handle carries
    let out_idx = idx * 2u;

    pba_out[out_idx].expo = pba_a[idx].expo;
    pba_out[out_idx].coeff = sum & 1u; // Sum bit (A ^ B)

    pba_out[out_idx + 1u].expo = pba_a[idx].expo + 1u;
    pba_out[out_idx + 1u].coeff = (sum >> 1u) & 1u; // Carry bit (A & B) << 1
}
