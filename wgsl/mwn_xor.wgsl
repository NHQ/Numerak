
// mwn_xor.wgsl
// Performs a bitwise XOR operation on two multi-word numbers, A and B.

@group(0) @binding(0) var<storage, read> a: array<u32>;
@group(0) @binding(1) var<storage, read> b: array<u32>;
@group(0) @binding(2) var<storage, read_write> result: array<u32>;

@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) global_id: vec3<u32>) {
    let i = global_id.x;
    let len_a = arrayLength(&a);
    let len_b = arrayLength(&b);
    let N = max(len_a, len_b);

    if (i >= N) {
        return;
    }

    let val_a = select(0u, a[i], i < len_a);
    let val_b = select(0u, b[i], i < len_b);

    result[i] = val_a ^ val_b;
}
