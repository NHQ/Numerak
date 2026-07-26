// multiply.wgsl
// Performs a parallel multiplication of two numbers, A and B, into a result buffer C.
// Each invocation calculates one partial product and atomically adds it to the result.
// The result C is an un-normalized "fat limb" buffer.

@group(0) @binding(0) var<storage, read> limbs_a: array<u32>;
@group(0) @binding(1) var<storage, read> limbs_b: array<u32>;
@group(0) @binding(2) var<storage, read_write> result_low: array<atomic<u32>>;
@group(0) @binding(3) var<storage, read_write> result_high: array<atomic<u32>>;

// Multiplies two u32s to a u64, returning the low and high 32-bit parts.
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
    let i = global_id.x; // Index for limbs_a
    let j = global_id.y; // Index for limbs_b

    let len_a = arrayLength(&limbs_a);
    let len_b = arrayLength(&limbs_b);
    let len_c = arrayLength(&result_low);

    if (i >= len_a || j >= len_b) {
        return;
    }

    let product = mul32x32_64(limbs_a[i], limbs_b[j]);
    let product_low = product.x;
    let product_high = product.y;
    
    let output_index = i + j;
    if (output_index < len_c) {
        // Atomically add the 64-bit product to the correct "fat limb" in the result buffer.
        // First, add the low 32 bits.
        let old_low = atomicAdd(&result_low[output_index], product_low);
        
        // If the addition of the low parts overflowed, we have a carry.
        var carry: u32 = 0u;
        if (old_low + product_low < old_low) {
            carry = 1u;
        }
        
        // Add the high 32 bits of the product, plus the carry from the low part.
        let high_part_to_add = product_high + carry;
        if (high_part_to_add > 0u) {
            atomicAdd(&result_high[output_index], high_part_to_add);
        }
    }
}
