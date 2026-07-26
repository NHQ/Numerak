
struct Params {
    size: u32,
};

@group(0) @binding(0) var<storage, read> low_parts: array<u32>;
@group(0) @binding(1) var<storage, read> high_parts: array<u32>;
@group(0) @binding(2) var<storage, read_write> result_pba: array<u32>;
@group(0) @binding(3) var<uniform> params: Params;

@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) global_id: vec3<u32>) {
    let idx = global_id.x;
    if (idx >= params.size) { return; }

    var borrow_in = 0u;
    if (idx > 0u) {
        borrow_in = high_parts[idx - 1u];
    }

    result_pba[idx] = low_parts[idx] - borrow_in;
}

