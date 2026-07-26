// domino_to_mwn.wgsl - v2, with bounds checking

struct Domino {
    c: u32,
    e: u32,
};

@group(0) @binding(0) var<storage, read> dominos: array<Domino>;
@group(0) @binding(1) var<storage, read_write> mwn_out: array<atomic<u32>>;

const BITS = 32u;

@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) global_id: vec3<u32>) {
    let i = global_id.x;
    if (i >= arrayLength(&dominos)) {
        return;
    }

    let domino = dominos[i];
    let limb_index = domino.e / BITS;
    
    // Safety Check: Ensure we do not write out of bounds.
    if (limb_index >= arrayLength(&mwn_out)) {
        return;
    }

    let bit_in_limb = domino.e % BITS;

    if (domino.c == 1u) {
        atomicOr(&mwn_out[limb_index], 1u << bit_in_limb);
    }
}