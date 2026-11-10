// Numerak/engine/wgsl_libs/mwn_adic.wgsl
// Multi-threaded WGSL helper functions for G-adic (F_k-adic), p-adic, and Pisano Modulo GPU processes.

// Computes (limb_val * (2^32)^limb_idx) % modulus without u32 overflow.
fn mwn_limb_mod_u32(limb_val: u32, limb_idx: u32, modulus: u32) -> u32 {
    if (limb_val == 0u || modulus <= 1u) {
        return 0u;
    }
    var rem = limb_val % modulus;
    var bits_left = limb_idx * 32u;
    let max_shift = select(1u, 8u, modulus < 16777216u);
    while (bits_left > 0u && rem != 0u) {
        let shift = min(bits_left, max_shift);
        rem = (rem * (1u << shift)) % modulus;
        bits_left = bits_left - shift;
    }
    return rem;
}

// Zero-multiplication Pisano reflection law for z = n % p (where p = 4*m for odd m, 2*m for even m).
// Returns vec2<u32>(r, sign_pos) where:
//   - r in [0, m_base - 1] is the reduced Fibonacci index (0u if residue is 0)
//   - sign_pos is 1u if F_z === +F_r (mod F_m), or 0u if F_z === F_m - F_r (mod F_m).
fn mwn_pisano_reflect_z(z: u32, m_base: u32) -> vec2<u32> {
    let rank = z / m_base;
    let i = z % m_base;
    if (i == 0u) {
        return vec2<u32>(0u, 1u);
    }

    let is_odd = (m_base & 1u) == 1u;
    if (is_odd) {
        if (rank == 0u) {
            return vec2<u32>(i, 1u);
        }
        if (rank == 2u) {
            return vec2<u32>(i, 0u);
        }
        let j = m_base - i;
        let i_odd = (i & 1u) == 1u;
        if (rank == 1u) {
            return vec2<u32>(j, select(0u, 1u, i_odd));
        }
        return vec2<u32>(j, select(1u, 0u, i_odd));
    } else {
        if (rank == 0u) {
            return vec2<u32>(i, 1u);
        }
        let j = m_base - i;
        let j_odd = (j & 1u) == 1u;
        return vec2<u32>(j, select(0u, 1u, j_odd));
    }
}
