
struct Params {
    size: u32,
};

struct WideInt {
    low: u32,
    mid: u32,
    high: u32,
};

@group(0) @binding(0) var<storage, read> pba_a: array<u32>;
@group(0) @binding(1) var<storage, read> pba_b: array<u32>;
@group(0) @binding(2) var<storage, read_write> wide_out: array<WideInt>;
@group(0) @binding(3) var<uniform> params: Params;

fn add_wide(a: vec3<u32>, b: vec3<u32>) -> vec3<u32> {
    var result: vec3<u32>;
    var carry: u32 = 0u;

    result.x = a.x + b.x;
    carry = u32(result.x < a.x);

    result.y = a.y + b.y + carry;
    carry = u32(result.y < a.y);

    result.z = a.z + b.z + carry;
    return result;
}

fn multiply_u32(a: u32, b: u32) -> vec3<u32> {
    let product = u64(a) * u64(b);
    return vec3<u32>(u32(product & 0xFFFFFFFFu), u32((product >> 32u) & 0xFFFFFFFFu), 0u);
}

@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) global_id: vec3<u32>) {
    let m = global_id.x;
    if (m >= params.size) { return; }

    var accumulator: vec3<u32> = vec3<u32>(0u, 0u, 0u);

    for (var k: u32 = 0u; k <= m; k = k + 1u) {
        if (k < params.size && (m - k) < params.size) {
            let product = multiply_u32(pba_a[k], pba_b[m - k]);
            accumulator = add_wide(accumulator, product);
        }
    }

    wide_out[m] = WideInt(accumulator.x, accumulator.y, accumulator.z);
}

