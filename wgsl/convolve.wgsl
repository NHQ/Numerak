// Implements direct (schoolbook) convolution for PBA multiplication.
// R_m = sum_k (A_k * B_{m-k})
struct Params {
    size_a: u32,
    size_b: u32,
    size_out: u32,
};

@group(0) @binding(0) var<storage, read> pba_a: array<u32>;
@group(0) @binding(1) var<storage, read> pba_b: array<u32>;
@group(0) @binding(2) var<storage, read_write> pba_out: array<u32>;
@group(0) @binding(3) var<uniform> params: Params;

// Function to multiply two u32s into a 64-bit result represented by two u32s.
fn mul64(a: u32, b: u32) -> vec2<u32> {
    let a_low = a & 0xFFFFu;
    let a_high = a >> 16u;
    let b_low = b & 0xFFFFu;
    let b_high = b >> 16u;

    let p0 = a_low * b_low;
    let p1 = a_low * b_high;
    let p2 = a_high * b_low;
    let p3 = a_high * b_high;

    let p1_low = p1 & 0xFFFFu;
    let p1_high = p1 >> 16u;
    let p2_low = p2 & 0xFFFFu;
    let p2_high = p2 >> 16u;

    let mid_sum = p1_low + p2_low + (p0 >> 16u);
    let low32 = (mid_sum << 16u) | (p0 & 0xFFFFu);
    let high32 = p3 + p1_high + p2_high + (mid_sum >> 16u);

    return vec2<u32>(low32, high32);
}

@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) global_id: vec3<u32>) {
    let m = global_id.x;
    if (m >= params.size_out) {
        return;
    }

    var accum_low: u32 = 0u;
    var accum_high: u32 = 0u;

    for (var k: u32 = 0u; k <= m; k = k + 1u) {
        let j = m - k;
        if (k < params.size_a && j < params.size_b) {
            let product = mul64(pba_a[k], pba_b[j]);
            let new_low = accum_low + product.x;
            let carry = select(0u, 1u, new_low < accum_low);
            accum_low = new_low;
            accum_high = accum_high + product.y + carry;
        }
    }

    pba_out[m] = accum_low;
}
