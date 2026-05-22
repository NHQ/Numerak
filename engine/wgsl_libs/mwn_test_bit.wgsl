// Numerak Standard Library - Test Bit
// Returns true if the bit at a specific index in a MWN is 1, otherwise false.
// Assumes the GraphCompiler provides:
// const LIMB_COUNT: u32 = ...;
// struct MWN { limbs: array<u32, LIMB_COUNT> }

fn mwn_test_bit(val: MWN, bit_index: u32) -> bool {
    let word_index = bit_index / 32u;
    let bit_in_word = bit_index % 32u;
    if (word_index >= LIMB_COUNT) {
        return false;
    }
    return ((val.limbs[word_index] >> bit_in_word) & 1u) == 1u;
}
