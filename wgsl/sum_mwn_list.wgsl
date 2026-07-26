// sum_mwn_list.wgsl
// Sums a list of Multi-Word Numbers.

// This is a simplified, single-threaded implementation for correctness.
// A fully parallel version would use a reduction tree.

@group(0) @binding(0) var<storage, read> input_list: array<u32>;
@group(0) @binding(1) var<storage, read_write> output_sum: array<u32>;

struct SumInfo {
    num_addends: u32,
    addend_len: u32, // in u32s
};
@group(0) @binding(2) var<uniform> sum_info: SumInfo;

@compute @workgroup_size(1)
fn main() {
    let out_len = arrayLength(&output_sum);

    // Iterate through each addend in the list
    for (var i = 0u; i < sum_info.num_addends; i = i + 1u) {
        let addend_offset = i * sum_info.addend_len;
        var carry = 0u;

        // Add the current addend to the running sum
        for (var j = 0u; j < sum_info.addend_len; j = j + 1u) {
            if (j >= out_len) { break; }

            let current_sum = output_sum[j];
            let addend_limb = input_list[addend_offset + j];

            let new_sum = current_sum + addend_limb + carry;
            
            // Check for carry
            if (addend_limb > 0u && new_sum <= current_sum) {
                carry = 1u;
            } else if (carry > 0u && new_sum <= addend_limb) {
                carry = 1u;
            } else {
                carry = 0u;
            }

            output_sum[j] = new_sum;
        }
    }
}
