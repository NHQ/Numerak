fn mwn_add_struct(a: MWN, b: MWN) -> MWN {
    var result: MWN;
    var carry: u32 = 0u;
    for (var i = 0u; i < LIMB_COUNT; i++) {
        let sum = u64(a.limbs[i]) + u64(b.limbs[i]) + u64(carry);
        result.limbs[i] = u32(sum & 0xFFFFFFFFu);
        carry = u32(sum >> 32u);
    }
    return result;
}
