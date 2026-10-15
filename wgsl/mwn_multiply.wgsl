fn mwn_multiply(a: MWN, b: MWN) -> MWN {
    var result: MWN;
    for (var i = 0u; i < LIMB_COUNT; i++) {
        result.limbs[i] = 0u;
    }
    
    for (var i = 0u; i < LIMB_COUNT; i++) {
        var carry: u32 = 0u;
        for (var j = 0u; i + j < LIMB_COUNT; j++) {
            let p = u64(a.limbs[i]) * u64(b.limbs[j]) + u64(result.limbs[i + j]) + u64(carry);
            result.limbs[i + j] = u32(p & 0xFFFFFFFFu);
            carry = u32(p >> 32u);
        }
    }
    return result;
}
