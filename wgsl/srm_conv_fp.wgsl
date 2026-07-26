// srm_conv_fp.wgsl

struct PBA {
    coeff: u32,
    expo: u32,
};

@group(0) @binding(0) var<storage, read> pba_V: array<PBA>;
@group(0) @binding(1) var<storage, read> pba_K: array<PBA>;
@group(0) @binding(2) var<storage, read_write> pba_m: array<PBA>;

@group(0) @binding(3) var<uniform> v_len: u32;
@group(0) @binding(4) var<uniform> k_len: u32;
@group(0) @binding(5) var<uniform> m_len: u32;
@group(0) @binding(6) var<uniform> fractional_bits: u32;

// Binary search to find the coefficient of a given exponent in a sorted PBA.
fn find_coeff(pba: ptr<storage, array<PBA>, read>, len: u32, target_expo: u32) -> u32 {
    var low = 0u;
    var high = len - 1u;

    while (low <= high) {
        let mid = low + (high - low) / 2u;
        let mid_expo = (*pba)[mid].expo;

        if (mid_expo == target_expo) {
            return (*pba)[mid].coeff;
        } else if (mid_expo < target_expo) {
            low = mid + 1u;
        } else {
            if (mid == 0u) { // Prevent underflow
                break;
            }
            high = mid - 1u;
        }
    }
    return 0u;
}

@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) global_id: vec3<u32>) {
    let m_expo = global_id.x;
    if (m_expo >= m_len) {
        return;
    }

    var min_m_coeff = 1000000u; // A large number, acts as infinity
    var found_all_bins = true;

    // For each bin in the kernel K...
    for (var i = 0u; i < k_len; i = i + 1u) {
        let k_bin = pba_K[i];
        
        // Calculate the target exponent in V that corresponds to this K bin
        // when the whole kernel is shifted by m_expo.
        // This is the key change for fixed-point awareness.
        let target_v_expo = k_bin.expo + m_expo;

        // Find the corresponding bin in V.
        let v_coeff = find_coeff(&pba_V, v_len, target_v_expo);

        if (v_coeff == 0u) {
            // If V doesn't have a bin where K needs one, then K doesn't fit at all.
            found_all_bins = false;
            break;
        }

        // The number of times this K bin "fits" into the V bin.
        let m_coeff_candidate = v_coeff / k_bin.coeff;

        // We are limited by the smallest ratio. If one part of the K shape
        // only fits 3 times, the whole shape can only fit 3 times.
        min_m_coeff = min(min_m_coeff, m_coeff_candidate);
    }

    pba_m[m_expo].expo = m_expo;
    if (found_all_bins) {
        pba_m[m_expo].coeff = min_m_coeff;
    } else {
        pba_m[m_expo].coeff = 0u;
    }
}
