// srm_collect_exponents.wgsl

// This kernel takes two PBAs (decomposed binary representations of numbers)
// and collects all of their exponents into a single output buffer.
// The host (JavaScript) will then be responsible for sorting this buffer
// and removing duplicates to create the final "skeleton".

struct Bin {
    coeff: u32,
    expo: u32,
};

@group(0) @binding(0) var<storage, read> pba_a: array<Bin>;
@group(0) @binding(1) var<storage, read> pba_b: array<Bin>;
@group(0) @binding(2) var<storage, read> pba_a_count: u32;
@group(0) @binding(3) var<storage, read> pba_b_count: u32;
@group(0) @binding(4) var<storage, read_write> out_exponents: array<u32>;

@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) global_id: vec3<u32>) {
    let idx = global_id.x;

    // Copy exponents from the first PBA
    if (idx < pba_a_count) {
        out_exponents[idx] = pba_a[idx].expo;
    }

    // Copy exponents from the second PBA, offset by the size of the first
    if (idx < pba_b_count) {
        out_exponents[pba_a_count + idx] = pba_b[idx].expo;
    }
}
