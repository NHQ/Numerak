// even_odd_master.wgsl
// A monolithic compute shader that performs a full Even/Odd Decomposition
// multiplication of two large numbers, A and B.

// --- I/O Buffers ---
@group(0) @binding(0) var<storage, read> limbs_a: array<u32>;
@group(0) @binding(1) var<storage, read> limbs_b: array<u32>;
@group(0) @binding(2) var<storage, read_write> result: array<u32>;

// --- Internal Workgroup Memory ---
var<workgroup> p_ee_low: array<atomic<u32>, 512>;
var<workgroup> p_ee_high: array<atomic<u32>, 512>;
var<workgroup> p_eo_low: array<atomic<u32>, 512>;
var<workgroup> p_eo_high: array<atomic<u32>, 512>;
var<workgroup> p_oe_low: array<atomic<u32>, 512>;
var<workgroup> p_oe_high: array<atomic<u32>, 512>;
var<workgroup> p_oo_low: array<atomic<u32>, 512>;
var<workgroup> p_oo_high: array<atomic<u32>, 512>;

var<workgroup> carry_a: array<atomic<u32>, 512>;
var<workgroup> carry_b: array<atomic<u32>, 512>;


// --- Helper Functions ---
fn mul32x32_64(a: u32, b: u32) -> vec2<u32> {
    let a_low = a & 0xFFFFu; let a_high = a >> 16u;
    let b_low = b & 0xFFFFu; let b_high = b >> 16u;
    let p00 = a_low * b_low; let p01 = a_low * b_high;
    let p10 = a_high * b_low; let p11 = a_high * b_high;
    let mid_sum = (p00 >> 16u) + (p01 & 0xFFFFu) + (p10 & 0xFFFFu);
    let low32 = (mid_sum << 16u) | (p00 & 0xFFFFu);
    let high32 = p11 + (mid_sum >> 16u) + (p01 >> 16u) + (p10 >> 16u);
    return vec2<u32>(low32, high32);
}

fn add_to_workgroup_fat_limb(
    target_low: ptr<workgroup, array<atomic<u32>, 512>>,
    target_high: ptr<workgroup, array<atomic<u32>, 512>>,
    index: u32, val_low: u32, val_high: u32
) {
    if (index >= 512u) { return; }
    let old_low = atomicAdd(&((*(target_low))[index]), val_low);
    var carry = 0u;
    if (old_low + val_low < old_low) { carry = 1u; }
    atomicAdd(&((*(target_high))[index]), val_high + carry);
}

// --- Main Kernel ---
@compute @workgroup_size(256, 1, 1)
fn main(@builtin(local_invocation_id) local_id: vec3<u32>) {
    let thread_idx = local_id.x;
    let num_limbs = arrayLength(&limbs_a);
    let num_limbs_half = num_limbs / 2u;
    let product_len = num_limbs * 2u;

    // --- STAGE 0: Initialization ---
    for (var i = thread_idx; i < 512u; i = i + 256u) {
        atomicStore(&p_ee_low[i], 0u); atomicStore(&p_ee_high[i], 0u);
        atomicStore(&p_eo_low[i], 0u); atomicStore(&p_eo_high[i], 0u);
        atomicStore(&p_oe_low[i], 0u); atomicStore(&p_oe_high[i], 0u);
        atomicStore(&p_oo_low[i], 0u); atomicStore(&p_oo_high[i], 0u);
        atomicStore(&carry_a[i], 0u); atomicStore(&carry_b[i], 0u);
    }
    workgroupBarrier();

    // --- STAGE 2: Parallel Quadrant Multiplication ---
    // The 256 threads are mapped to a 16x16 grid to work on each
    // quadrant multiplication in series. This ensures correct parallelism.
    let i = thread_idx % 16u;
    let j = thread_idx / 16u;

    // P_ee = a_even * b_even
    if (i < num_limbs_half && j < num_limbs_half) {
        let product = mul32x32_64(limbs_a[i * 2u], limbs_b[j * 2u]);
        add_to_workgroup_fat_limb(&p_ee_low, &p_ee_high, i + j, product.x, product.y);
    }
    workgroupBarrier();

    // P_eo = a_even * b_odd
    if (i < num_limbs_half && j < num_limbs_half) {
        let product = mul32x32_64(limbs_a[i * 2u], limbs_b[j * 2u + 1u]);
        add_to_workgroup_fat_limb(&p_eo_low, &p_eo_high, i + j, product.x, product.y);
    }
    workgroupBarrier();

    // P_oe = a_odd * b_even
    if (i < num_limbs_half && j < num_limbs_half) {
        let product = mul32x32_64(limbs_a[i * 2u + 1u], limbs_b[j * 2u]);
        add_to_workgroup_fat_limb(&p_oe_low, &p_oe_high, i + j, product.x, product.y);
    }
    workgroupBarrier();

    // P_oo = a_odd * b_odd
    if (i < num_limbs_half && j < num_limbs_half) {
        let product = mul32x32_64(limbs_a[i * 2u + 1u], limbs_b[j * 2u + 1u]);
        add_to_workgroup_fat_limb(&p_oo_low, &p_oo_high, i + j, product.x, product.y);
    }
    workgroupBarrier();

    // --- STAGE 3: Summation ---
    // The middle products must be combined *before* adding to the accumulator
    // to ensure correct carry propagation. This logic mirrors the fix from
    // the final version of interleave_and_add.wgsl.
    for (var idx = thread_idx; idx < product_len; idx = idx + 256u) {
        let p_eo_l = atomicLoad(&p_eo_low[idx]);
        let p_eo_h = atomicLoad(&p_eo_high[idx]);
        let p_oe_l = atomicLoad(&p_oe_low[idx]);
        let p_oe_h = atomicLoad(&p_oe_high[idx]);

        // Manually add the two middle products with correct carry propagation
        let combined_low = p_eo_l + p_oe_l;
        var carry1: u32 = 0u;
        if (combined_low < p_eo_l) {
            carry1 = 1u;
        }
        
        let temp_high = p_eo_h + p_oe_h;
        var carry2: u32 = 0u;
        if (temp_high < p_eo_h) {
            carry2 = 1u;
        }
        let combined_high = temp_high + carry1;
        if (combined_high < temp_high) {
            carry2 = carry2 + 1u;
        }

        // Add the combined middle product to the accumulator
        add_to_workgroup_fat_limb(&p_ee_low, &p_ee_high, idx + 1u, combined_low, combined_high);
        if (carry2 > 0u) {
            add_to_workgroup_fat_limb(&p_ee_low, &p_ee_high, idx + 2u, 0u, carry2);
        }
    }
    workgroupBarrier();

    // Add the final partial product (P_oo)
    for (var idx = thread_idx; idx < product_len; idx = idx + 256u) {
        let p_oo_l = atomicLoad(&p_oo_low[idx]);
        let p_oo_h = atomicLoad(&p_oo_high[idx]);
        if (p_oo_l > 0u || p_oo_h > 0u) {
            add_to_workgroup_fat_limb(&p_ee_low, &p_ee_high, idx + 2u, p_oo_l, p_oo_h);
        }
    }
    workgroupBarrier();

    // --- STAGE 4: Final Normalization ---
    // 4a: Fold high parts into low parts, storing initial carries in carry_a
    for (var idx = thread_idx; idx < product_len; idx = idx + 256u) {
        let high_val = atomicLoad(&p_ee_high[idx]);
        if (high_val > 0u) {
            let target_index = idx + 1u;
            if (target_index < product_len) {
                let old_low = atomicAdd(&p_ee_low[target_index], high_val);
                if (old_low + high_val < old_low) {
                    atomicAdd(&carry_a[target_index], 1u);
                }
            }
        }
    }
    workgroupBarrier();

    // 4b: Ripple-carry normalization loop
    for (var k: u32 = 0u; k < product_len; k = k + 1u) {
        workgroupBarrier();
        for (var idx = thread_idx; idx < product_len; idx = idx + 256u) {
            var carry_from_prev: u32 = 0u;
            if (idx > 0u) {
                if (k % 2u == 0u) {
                    carry_from_prev = atomicLoad(&carry_a[idx - 1u]);
                } else {
                    carry_from_prev = atomicLoad(&carry_b[idx - 1u]);
                }
            }
            
            let limb_val = atomicLoad(&p_ee_low[idx]);
            let sum = limb_val + carry_from_prev;
            atomicStore(&p_ee_low[idx], sum);

            var new_carry: u32 = 0u;
            if (sum < limb_val) {
                new_carry = 1u;
            }

            if (k % 2u == 0u) {
                atomicStore(&carry_b[idx], new_carry);
            } else {
                atomicStore(&carry_a[idx], new_carry);
            }
        }
    }

    // --- STAGE 5: Write to Output ---
    for (var idx = thread_idx; idx < product_len; idx = idx + 256u) {
        result[idx] = atomicLoad(&p_ee_low[idx]);
    }
}
