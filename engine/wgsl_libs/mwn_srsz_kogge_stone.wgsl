// Numerak WGSL Library - Carry-Free SRSZ {-1, 0, +1} Adder & 10-Stage Kogge-Stone Canonicalizer
// Operates over multi-word u32 bitplanes (pos, neg) where bit `b` of word `w` represents F_{32*w + b + 2}.

fn srsz_get_bit(plane_ptr: u32, word_count: u32, bit_idx: u32) -> u32 {
    let w = bit_idx >> 5u;
    if (w >= word_count) { return 0u; }
    return (HEAP[plane_ptr + w] >> (bit_idx & 31u)) & 1u;
}

// O(1) constant-depth local expansion of +-2*F_k -> +-(F_{k+1} + F_{k-2})
// Boundary laws: 2*F_2 = F_3 (bit 0 -> bit 1); 2*F_3 = F_4 + F_2 (bit 1 -> bit 2 + bit 0).
fn mwn_srsz_add_word_lane(
    pos_a_ptr: u32,
    neg_a_ptr: u32,
    pos_b_ptr: u32,
    neg_b_ptr: u32,
    out_pos_ptr: u32,
    out_neg_ptr: u32,
    word_idx: u32,
    word_count: u32
) {
    if (word_idx >= word_count) { return; }
    let pa = HEAP[pos_a_ptr + word_idx];
    let na = HEAP[neg_a_ptr + word_idx];
    let pb = HEAP[pos_b_ptr + word_idx];
    let nb = HEAP[neg_b_ptr + word_idx];

    // Cancel opposite signs locally
    let ca = pa & na;
    let ppa = pa ^ ca;
    let nna = na ^ ca;
    let cb = pb & nb;
    let ppb = pb ^ cb;
    let nnb = nb ^ cb;

    let cross1 = ppa & nnb;
    let cross2 = ppb & nna;
    let rem_pa = ppa ^ cross1;
    let rem_nb = nnb ^ cross1;
    let rem_pb = ppb ^ cross2;
    let rem_na = nna ^ cross2;

    let sum_pos = rem_pa ^ rem_pb;
    let dbl_pos = rem_pa & rem_pb;
    let sum_neg = rem_na ^ rem_nb;
    let dbl_neg = rem_na & rem_nb;

    var prev_dbl_pos: u32 = 0u;
    var prev_dbl_neg: u32 = 0u;
    if (word_idx > 0u) {
        let l_pa = HEAP[pos_a_ptr + word_idx - 1u] & (~HEAP[neg_a_ptr + word_idx - 1u]);
        let l_pb = HEAP[pos_b_ptr + word_idx - 1u] & (~HEAP[neg_b_ptr + word_idx - 1u]);
        let l_na = HEAP[neg_a_ptr + word_idx - 1u] & (~HEAP[pos_a_ptr + word_idx - 1u]);
        let l_nb = HEAP[neg_b_ptr + word_idx - 1u] & (~HEAP[pos_b_ptr + word_idx - 1u]);
        prev_dbl_pos = (l_pa & (~l_nb)) & (l_pb & (~l_na));
        prev_dbl_neg = (l_na & (~l_pb)) & (l_nb & (~l_pa));
    }
    var next_dbl_pos: u32 = 0u;
    var next_dbl_neg: u32 = 0u;
    if (word_idx + 1u < word_count) {
        let r_pa = HEAP[pos_a_ptr + word_idx + 1u] & (~HEAP[neg_a_ptr + word_idx + 1u]);
        let r_pb = HEAP[pos_b_ptr + word_idx + 1u] & (~HEAP[neg_b_ptr + word_idx + 1u]);
        let r_na = HEAP[neg_a_ptr + word_idx + 1u] & (~HEAP[pos_a_ptr + word_idx + 1u]);
        let r_nb = HEAP[neg_b_ptr + word_idx + 1u] & (~HEAP[pos_b_ptr + word_idx + 1u]);
        next_dbl_pos = (r_pa & (~r_nb)) & (r_pb & (~r_na));
        next_dbl_neg = (r_na & (~r_pb)) & (r_nb & (~r_pa));
    }

    // Up-shift F_{k+1} (<< 1) and down-shift F_{k-2} (>> 2) contributions
    let up_pos = (dbl_pos << 1u) | (prev_dbl_pos >> 31u);
    var dn_pos = (dbl_pos >> 2u) | (next_dbl_pos << 30u);
    if (word_idx == 0u && ((dbl_pos & 2u) != 0u)) {
        // 2*F_3 = F_4 + F_2 -> bit 1 also injects into bit 0!
        dn_pos = dn_pos ^ 1u;
    }

    let up_neg = (dbl_neg << 1u) | (prev_dbl_neg >> 31u);
    var dn_neg = (dbl_neg >> 2u) | (next_dbl_neg << 30u);
    if (word_idx == 0u && ((dbl_neg & 2u) != 0u)) {
        dn_neg = dn_neg ^ 1u;
    }

    let raw_p = sum_pos ^ up_pos ^ dn_pos;
    let raw_n = sum_neg ^ up_neg ^ dn_neg;
    let cancel = raw_p & raw_n;
    HEAP[out_pos_ptr + word_idx] = raw_p ^ cancel;
    HEAP[out_neg_ptr + word_idx] = raw_n ^ cancel;
}

// Windowed / 10-pass local canonicalizer sweep over HEAP[canon_ptr .. canon_ptr + word_count]
fn srsz_kogge_stone_canonicalize_sweep(canon_ptr: u32, word_count: u32) {
    for (var stage: u32 = 0u; stage < 10u; stage = stage + 1u) {
        var changed: u32 = 0u;
        let total_bits = word_count * 32u;
        var b: u32 = 0u;
        loop {
            if (b + 2u >= total_bits) { break; }
            let w0 = b >> 5u;
            let o0 = b & 31u;
            let w1 = (b + 1u) >> 5u;
            let o1 = (b + 1u) & 31u;
            let w2 = (b + 2u) >> 5u;
            let o2 = (b + 2u) & 31u;
            let b0 = (HEAP[canon_ptr + w0] >> o0) & 1u;
            let b1 = (HEAP[canon_ptr + w1] >> o1) & 1u;
            let b2 = (HEAP[canon_ptr + w2] >> o2) & 1u;
            if (b0 == 1u && b1 == 1u && b2 == 0u) {
                HEAP[canon_ptr + w0] = HEAP[canon_ptr + w0] & (~(1u << o0));
                HEAP[canon_ptr + w1] = HEAP[canon_ptr + w1] & (~(1u << o1));
                HEAP[canon_ptr + w2] = HEAP[canon_ptr + w2] | (1u << o2);
                changed = 1u;
            }
            b = b + 1u;
        }
        if (changed == 0u) { break; }
    }
}
    
