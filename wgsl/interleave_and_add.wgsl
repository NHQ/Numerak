// interleave_and_add.wgsl
// Takes the four partial products from an evens/odds multiplication
// and adds them together into a final fat-limb buffer, applying the
// necessary shifts. This version reads from atomic buffers.

@group(0) @binding(0) var<storage, read_write> p_ee_low: array<atomic<u32>>;
@group(0) @binding(1) var<storage, read_write> p_ee_high: array<atomic<u32>>;

@group(0) @binding(2) var<storage, read_write> p_eo_low: array<atomic<u32>>;
@group(0) @binding(3) var<storage, read_write> p_eo_high: array<atomic<u32>>;

@group(0) @binding(4) var<storage, read_write> p_oe_low: array<atomic<u32>>;
@group(0) @binding(5) var<storage, read_write> p_oe_high: array<atomic<u32>>;

@group(0) @binding(6) var<storage, read_write> p_oo_low: array<atomic<u32>>;
@group(0) @binding(7) var<storage, read_write> p_oo_high: array<atomic<u32>>;

@group(0) @binding(8) var<storage, read_write> result_low: array<atomic<u32>>;
@group(0) @binding(9) var<storage, read_write> result_high: array<atomic<u32>>;

// B = 2^32, so a shift of B is a limb shift of 1.
// B^2 is a limb shift of 2.
const SHIFT_B: u32 = 1u;
const SHIFT_B2: u32 = 2u;

fn add_fat_limb(index: u32, val_low: u32, val_high: u32) {
    if (index >= arrayLength(&result_low)) {
        return;
    }
    let old_low = atomicAdd(&result_low[index], val_low);
    var carry = 0u;
    if (old_low + val_low < old_low) {
        carry = 1u;
    }
    atomicAdd(&result_high[index], val_high + carry);
}

@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) global_id: vec3<u32>) {
    let i = global_id.x;

    // Add P_ee (no shift)
    if (i < arrayLength(&p_ee_low)) {
        add_fat_limb(i, atomicLoad(&p_ee_low[i]), atomicLoad(&p_ee_high[i]));
    }

    // Combine P_eo and P_oe before adding to avoid incorrect carry calculation.
    if (i < arrayLength(&p_eo_low)) {
        let eo_low = atomicLoad(&p_eo_low[i]);
        let eo_high = atomicLoad(&p_eo_high[i]);
        let oe_low = atomicLoad(&p_oe_low[i]);
        let oe_high = atomicLoad(&p_oe_high[i]);

        // Manually add the two middle products with correct carry propagation
        let combined_low = eo_low + oe_low;
        var carry1: u32 = 0u;
        if (combined_low < eo_low) {
            carry1 = 1u;
        }
        
        let temp_high = eo_high + oe_high;
        var carry2: u32 = 0u;
        if (temp_high < eo_high) {
            carry2 = 1u;
        }
        let combined_high = temp_high + carry1;
        if (combined_high < temp_high) {
            carry2 = carry2 + 1u;
        }

        add_fat_limb(i + 1u, combined_low, combined_high);
        if (carry2 > 0u) {
            add_fat_limb(i + 2u, 0u, carry2);
        }
    }

    // Add P_oo (shifted by B^2)
    if (i < arrayLength(&p_oo_low)) {
        add_fat_limb(i + 2u, atomicLoad(&p_oo_low[i]), atomicLoad(&p_oo_high[i]));
    }
}

