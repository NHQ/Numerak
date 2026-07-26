// srm_log2_loop.wgsl (Corrected for Fat Limb Overflow)

@group(0) @binding(0) var<storage, read> x_in: array<u32>;
@group(0) @binding(1) var<storage, read_write> x_sq_low: array<atomic<u32>>;
@group(0) @binding(2) var<storage, read_write> x_sq_high: array<atomic<u32>>;
@group(0) @binding(3) var<uniform> config: vec2<u32>; // num_limbs, fractional_bits

const MAX_LIMBS = 16u;
var<workgroup> x_local: array<u32, MAX_LIMBS>;

fn mul32x32_64(a: u32, b: u32) -> vec2<u32> {
    let a_low = a & 0xFFFFu;
    let a_high = a >> 16u;
    let b_low = b & 0xFFFFu;
    let b_high = b >> 16u;

    let p00 = a_low * b_low;
    let p01 = a_low * b_high;
    let p10 = a_high * b_low;
    let p11 = a_high * b_high;

    let mid_sum = (p00 >> 16u) + (p01 & 0xFFFFu) + (p10 & 0xFFFFu);
    
    let low32 = (mid_sum << 16u) | (p00 & 0xFFFFu);
    let high32 = p11 + (mid_sum >> 16u) + (p01 >> 16u) + (p10 >> 16u);

    return vec2<u32>(low32, high32);
}

@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) global_id: vec3<u32>) {
    let i = global_id.x;
    let j = global_id.y;
    let num_limbs = config[0];

    if (i >= num_limbs || j >= num_limbs) {
        return;
    }

    // Each thread calculates one partial product and adds it to the fat-limb result buffers
    let product = mul32x32_64(x_in[i], x_in[j]);
    let product_low = product.x;
    let product_high = product.y;
    
    let output_index = i + j;
    
    // Atomically add the 64-bit product to the correct "fat limb"
    let old_low = atomicAdd(&x_sq_low[output_index], product_low);
    
    var carry: u32 = 0u;
    if (old_low + product_low < old_low) { // Check for overflow from the low part
        carry = 1u;
    }
    
    let high_part_to_add = product_high + carry;
    if (high_part_to_add > 0u) {
        atomicAdd(&x_sq_high[output_index], high_part_to_add);
    }
}
