// Numerak Standard Library - Set Bit
// Sets the bit at a specific index in a MWN to 1.
// Assumes the GraphCompiler provides:
// const LIMB_COUNT: u32 = ...;
// struct MWN { limbs: array<u32, LIMB_COUNT> }

fn mwn_set_bit(val: MWN, bit_index: u32) -> MWN {
    var result = val;
    let word_index = bit_index / 32u;
    let bit_in_word = bit_index % 32u;
    if (word_index < LIMB_COUNT) {
        result.limbs[word_index] = result.limbs[word_index] | (1u << bit_in_word);
    }
    return result;
}
