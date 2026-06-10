// Numerak WGSL Standard Library Loader
// This module dynamically loads all .wgsl files from the wgsl_libs directory.
// It assumes a file-loading mechanism is available (e.g., Node.js's fs, or a browser's fetch).
// For this environment, we will hardcode the list and use fetch.

const libraryFiles = [
    'csa.wgsl',
    'mwn_add.wgsl',
    'mwn_bitwise_and.wgsl',
    'mwn_bitwise_not.wgsl',
    'mwn_bitwise_or.wgsl',
    'mwn_bitwise_xor.wgsl',
    'mwn_clear_bit.wgsl',
    'mwn_compare.wgsl',
    'mwn_copy.wgsl',
    'mwn_count_leading_zeros.wgsl',
    'mwn_divide.wgsl',
    'mwn_double_multiply.wgsl',
    'mwn_exp.wgsl',
    'mwn_fma_word.wgsl',
    'mwn_fp_ceil.wgsl',
    'mwn_fp_divide.wgsl',
    'mwn_fp_dynamic_exp_scale.wgsl',
    'mwn_fp_exp2.wgsl',
    'mwn_fp_log2.wgsl',
    'mwn_fp_floor.wgsl',
    'mwn_fp_fract.wgsl',
    'mwn_fp_multiply.wgsl',
    'mwn_fp_normalize.wgsl',
    'mwn_fp_round.wgsl',
    'mwn_fp_to_int.wgsl',
    'mwn_identity.wgsl',
    'mwn_int_to_fp.wgsl',
    'mwn_is_zero.wgsl',
    'mwn_log2_fixed_point.wgsl',
    'mwn_mod_add.wgsl',
    'mwn_mod_exp.wgsl',
    'mwn_mod_multiply.wgsl',
    'mwn_mod_subtract.wgsl',
    'mwn_mod.wgsl',
    'mwn_msb.wgsl',
    'mwn_multiply_word.wgsl',
    'mwn_multiply.wgsl',
    'mwn_matMul.wgsl',
    'mwn_min.wgsl',
    'mwn_max.wgsl',
    'mwn_lsb_ptr.wgsl',
    'mwn_msb_ptr.wgsl',
    'mwn_nand.wgsl',
    'mwn_nor.wgsl',
    'mwn_normalize.wgsl',
    'mwn_return_one.wgsl',
    'mwn_return_self.wgsl',
    'mwn_return_zero.wgsl',
    'mwn_set_bit.wgsl',
    'mwn_shift_left.wgsl',
    'mwn_shift_right.wgsl',
    'mwn_subtract.wgsl',
    'mwn_test_bit.wgsl',
    'mwn_xnor.wgsl',
    'mwn_zero.wgsl'
];

export const wgsl_stdlib = {};

export async function load_wgsl_stdlib() {
    const promises = libraryFiles.map(async (file) => {
        try {
            const response = await fetch(`./engine/wgsl_libs/${file}`);
            if (!response.ok) {
                throw new Error(`HTTP error! status: ${response.status}`);
            }
            const text = await response.text();
            wgsl_stdlib[file] = text;
        } catch (e) {
            console.error(`Failed to load WGSL library file: ${file}`, e);
        }
    });

    await Promise.all(promises);
    console.log('WGSL Standard Library loaded successfully.');
    return wgsl_stdlib;
}
