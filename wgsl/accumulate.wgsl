// accumulate.wgsl
// Accumulates an array of multi-word numbers into a single set of 64-bit "fat" limbs.
// The 64-bit limb is represented by two u32s: a low part and a high part.

@group(0) @binding(0) var<storage, read> numbers: array<u32>;
@group(0) @binding(1) var<storage, read_write> fat_limbs_low: array<u32>;
@group(0) @binding(2) var<storage, read_write> fat_limbs_high: array<u32>;
@group(0) @binding(3) var<storage, read> config: vec2<u32>; // { num_numbers, num_limbs_per_number }

@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) global_id: vec3<u32>) {
    let limb_index = global_id.x;
    let num_numbers = config.x;
    let num_limbs = config.y;

    if (limb_index >= num_limbs) {
        return;
    }

    var sum_low: u32 = 0u;
    var sum_high: u32 = 0u;

    for (var i = 0u; i < num_numbers; i = i + 1u) {
        let number_offset = i * num_limbs;
        let value_to_add = numbers[number_offset + limb_index];
        
        let new_sum_low = sum_low + value_to_add;
        
        // Manually detect and propagate the carry to the high part.
        // If the new sum is less than the original sum, it means a u32 overflow occurred.
        if (new_sum_low < sum_low) {
            sum_high = sum_high + 1u;
        }
        sum_low = new_sum_low;
    }

    fat_limbs_low[limb_index] = sum_low;
    fat_limbs_high[limb_index] = sum_high;
}