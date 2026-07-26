
struct Params {
    size: u32,
};

struct WideInt {
    low: u32,
    mid: u32,
    high: u32,
};

@group(0) @binding(0) var<storage, read_write> wide_pba: array<WideInt>;
@group(0) @binding(1) var<uniform> params: Params;

@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) global_id: vec3<u32>) {
    let idx = global_id.x;
    if (idx >= params.size) { return; }

    let wide_val = wide_pba[idx];

    let val_low = wide_val.low;
    let val_mid = wide_val.mid;
    let val_high = wide_val.high;

    let carry_to_1 = val_mid;
    let carry_to_2 = val_high;

    wide_pba[idx].low = val_low;
    wide_pba[idx].mid = 0u;
    wide_pba[idx].high = 0u;

    if ((idx + 1u) < params.size) {
        atomicAdd(&wide_pba[idx + 1u].low, carry_to_1);
    }
    if ((idx + 2u) < params.size) {
        atomicAdd(&wide_pba[idx + 2u].low, carry_to_2);
    }
}

