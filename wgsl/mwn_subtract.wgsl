// mwn_subtract.wgsl

struct MultiWordNumber {
    limbs: array<u32>,
};

@group(0) @binding(0) var<storage, read> a: MultiWordNumber;
@group(0) @binding(1) var<storage, read> b: MultiWordNumber;
@group(0) @binding(2) var<storage, read_write> result: MultiWordNumber;

@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) global_id: vec3<u32>) {
    let i = global_id.x;
    let num_limbs = arrayLength(&a.limbs);
    if (i >= num_limbs) {
        return;
    }

    var borrow = 0u;
    if (i > 0u) {
        for (var j = 0u; j < i; j = j + 1u) {
            if (a.limbs[j] < b.limbs[j]) {
                borrow = borrow + 1u;
            }
        }
    }

    result.limbs[i] = a.limbs[i] - b.limbs[i] - borrow;
}
