
struct Params {
    size: u32,
};

@group(0) @binding(0) var<storage, read> pba_a: array<u32>;
@group(0) @binding(1) var<storage, read> pba_b: array<u32>;
@group(0) @binding(2) var<storage, read_write> pba_a_next: array<u32>;
@group(0) @binding(3) var<storage, read_write> pba_b_next: array<u32>;
@group(0) @binding(4) var<uniform> params: Params;

@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) global_id: vec3<u32>) {
    let idx = global_id.x;
    if (idx >= params.size) { return; }

    let val_a = pba_a[idx];
    let val_b = pba_b[idx];

    pba_a_next[idx] = val_a ^ val_b;
    pba_b_next[idx] = (~val_a) & val_b;
}

