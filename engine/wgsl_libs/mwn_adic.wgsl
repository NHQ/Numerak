// Numerak/engine/wgsl_libs/mwn_adic.wgsl
// Register-resident WGSL helper library for G-adic (F_k-adic), p-adic, and Pisano Modulo GPU processes.
// Uses super-digit radix packing (S = B^m <= 65535), single-site inlining, and O(log r) fast-doubling
// with exact 64-bit overflow protection for all u32 bases B >= 2.

struct AdicDigits {
    d: array<u32, 32>
};

// Exact 32x32 -> 64-bit unsigned product returning vec2<u32>(lo, hi).
fn adic_mul_u32_wide(a: u32, b: u32) -> vec2<u32> {
    let a_lo = a & 0xFFFFu;
    let a_hi = a >> 16u;
    let b_lo = b & 0xFFFFu;
    let b_hi = b >> 16u;

    let p0 = a_lo * b_lo;
    let p1 = a_lo * b_hi;
    let p2 = a_hi * b_lo;
    let p3 = a_hi * b_hi;

    let mid = (p0 >> 16u) + (p1 & 0xFFFFu) + (p2 & 0xFFFFu);
    let lo = (p0 & 0xFFFFu) | (mid << 16u);
    let hi = p3 + (p1 >> 16u) + (p2 >> 16u) + (mid >> 16u);
    return vec2<u32>(lo, hi);
}

// Exact 64-bit unsigned addition returning vec2<u32>(lo, hi).
fn adic_add_u64(x: vec2<u32>, y: vec2<u32>) -> vec2<u32> {
    let lo = x.x + y.x;
    let c = select(0u, 1u, lo < x.x);
    let hi = x.y + y.y + c;
    return vec2<u32>(lo, hi);
}

// Exact 64-by-32 unsigned division when val.y < d, returning vec2<u32>(quot, rem).
fn adic_divrem_u64_u32(val: vec2<u32>, d: u32) -> vec2<u32> {
    if (val.y == 0u) {
        return vec2<u32>(val.x / d, val.x % d);
    }
    var rem = val.y;
    var numer = val.x;
    var quot = 0u;
    for (var step = 0u; step < 32u; step = step + 1u) {
        let high_bit = (rem >> 31u) != 0u;
        rem = (rem << 1u) | ((numer >> 31u) & 1u);
        numer = numer << 1u;
        if (high_bit || rem >= d) {
            rem = rem - d;
            quot = quot | (1u << (31u - step));
        }
    }
    return vec2<u32>(quot, rem);
}

// Overflow-safe (a * b) % m for arbitrary u32 modulus m >= 2.
fn adic_mul_mod_u32(a: u32, b: u32, m: u32) -> u32 {
    let ar = a % m;
    let br = b % m;
    if (m <= 65535u) {
        return (ar * br) % m;
    }
    return adic_divrem_u64_u32(adic_mul_u32_wide(ar, br), m).y;
}

fn adic_add_mod_u32(a: u32, b: u32, m: u32) -> u32 {
    if (a >= m - b) {
        return a - (m - b);
    }
    return a + b;
}

fn adic_sub_mod_u32(a: u32, b: u32, m: u32) -> u32 {
    if (a < b) {
        return (m - b) + a;
    }
    return a - b;
}

// Computes (limb_val * (2^32)^limb_idx) % modulus in O(log(limb_idx)) without u32 overflow.
fn mwn_limb_mod_u32(limb_val: u32, limb_idx: u32, modulus: u32) -> u32 {
    if (limb_val == 0u || modulus <= 1u) {
        return 0u;
    }
    var res = limb_val % modulus;
    if (limb_idx == 0u || res == 0u) {
        return res;
    }
    var base_pow = adic_divrem_u64_u32(vec2<u32>(0u, 1u), modulus).y;
    var exp = limb_idx;
    while (exp > 0u) {
        if ((exp & 1u) == 1u) {
            res = adic_mul_mod_u32(res, base_pow, modulus);
        }
        exp = exp >> 1u;
        if (exp > 0u) {
            base_pow = adic_mul_mod_u32(base_pow, base_pow, modulus);
        }
    }
    return res;
}

// Zero-multiplication Pisano reflection law for z = n % p (where p = 4*m for odd m, 2*m for even m).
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

// Analytical O(1) Matijasevic / Lengyel lower bound on v_{F_k}(F_r).
fn adic_fk_valuation_lb(r: u32, k_base: u32, base_fk: u32) -> u32 {
    if (r == 0u) {
        return 999u;
    }
    if (k_base < 3u) {
        return 0u;
    }
    if (k_base == 3u) {
        if ((r % 3u) != 0u) {
            return 0u;
        }
        if ((r % 6u) == 3u) {
            return 1u;
        }
        return 2u + countTrailingZeros(r);
    }
    if ((r % k_base) != 0u) {
        return 0u;
    }
    var q = r / k_base;
    var v = 1u;
    if (base_fk >= 2u) {
        while (q > 0u && (q % base_fk) == 0u) {
            v = v + 1u;
            q = q / base_fk;
        }
    }
    return v;
}

// Returns exact Pisano period pi(F_k^D) = pi(F_k) * F_k^(D-1) if it fits in u32, else 0u.
fn adic_pisano_period_fk_u32(k_base: u32, base_fk: u32, num_digits: u32) -> u32 {
    if (k_base < 3u || num_digits == 0u) {
        return 0u;
    }
    var p = select(4u * k_base, 2u * k_base, (k_base & 1u) == 0u);
    if (k_base == 3u) {
        p = 3u;
    }
    for (var d = 1u; d < num_digits; d = d + 1u) {
        let wide = adic_mul_u32_wide(p, base_fk);
        if (wide.y != 0u) {
            return 0u;
        }
        p = wide.x;
    }
    return p;
}

// Returns B^D if it fits in u32 (<= 0xFFFFFFFFu), else 0u.
fn adic_pow_fits_u32(B: u32, D: u32) -> u32 {
    var p = 1u;
    for (var i = 0u; i < D; i = i + 1u) {
        let wide = adic_mul_u32_wide(p, B);
        if (wide.y != 0u) {
            return 0u;
        }
        p = wide.x;
    }
    return p;
}

// Computes optimal super-digit packing vec2<u32>(super_base, pack_m) where super_base = B^pack_m <= 65535
// when B <= 255 (collapsing register loops by up to 15x), or (B, 1) when B > 255.
fn adic_compute_super_radix(B: u32, D: u32) -> vec2<u32> {
    if (B > 255u || D <= 1u) {
        return vec2<u32>(B, 1u);
    }
    var s = B;
    var m = 1u;
    while (m < D && s <= (65535u / B)) {
        s = s * B;
        m = m + 1u;
    }
    return vec2<u32>(s, m);
}

// Scalar O(log r) fast-doubling F_r mod m for m >= 2 fitting in u32.
fn adic_fib_mod_u32(r: u32, m: u32) -> u32 {
    if (r == 0u || m <= 1u) {
        return 0u;
    }
    if (r <= 2u) {
        return 1u % m;
    }
    var a = 1u % m;
    var b = 1u % m;
    var bit_idx = 31u - countLeadingZeros(r);
    while (bit_idx > 0u) {
        bit_idx = bit_idx - 1u;
        let two_b = adic_add_mod_u32(b, b, m);
        let t = adic_sub_mod_u32(two_b, a, m);
        let c = adic_mul_mod_u32(a, t, m);
        let a2 = adic_mul_mod_u32(a, a, m);
        let b2 = adic_mul_mod_u32(b, b, m);
        let d = adic_add_mod_u32(a2, b2, m);
        if (((r >> bit_idx) & 1u) == 1u) {
            a = d;
            b = adic_add_mod_u32(c, d, m);
        } else {
            a = c;
            b = d;
        }
    }
    return a;
}

fn adic_zero() -> AdicDigits {
    var out: AdicDigits;
    return out;
}

fn adic_from_u32(val: u32, S: u32, SD: u32) -> AdicDigits {
    var out: AdicDigits;
    var v = val;
    for (var i = 0u; i < SD; i = i + 1u) {
        if (v == 0u) {
            break;
        }
        out.d[i] = v % S;
        v = v / S;
    }
    return out;
}

fn adic_add(x: AdicDigits, y: AdicDigits, S: u32, SD: u32) -> AdicDigits {
    var out: AdicDigits;
    var c = 0u;
    for (var i = 0u; i < SD; i = i + 1u) {
        let xi = x.d[i];
        let yi = y.d[i] + c;
        if (xi >= S - yi) {
            out.d[i] = xi - (S - yi);
            c = 1u;
        } else {
            out.d[i] = xi + yi;
            c = 0u;
        }
    }
    return out;
}

fn adic_sub(x: AdicDigits, y: AdicDigits, S: u32, SD: u32) -> AdicDigits {
    var out: AdicDigits;
    var borrow = 0u;
    for (var i = 0u; i < SD; i = i + 1u) {
        let xi = x.d[i];
        let yi = y.d[i] + borrow;
        if (xi < yi) {
            out.d[i] = (S - yi) + xi;
            borrow = 1u;
        } else {
            out.d[i] = xi - yi;
            borrow = 0u;
        }
    }
    return out;
}

fn adic_neg(x: AdicDigits, S: u32, SD: u32) -> AdicDigits {
    return adic_sub(adic_zero(), x, S, SD);
}

// Single-body truncated super-digit product (x * y) mod S^SD in registers.
fn adic_mul(x: AdicDigits, y: AdicDigits, S: u32, SD: u32) -> AdicDigits {
    var z: AdicDigits;
    let fast_u32 = S <= 65535u;
    for (var i = 0u; i < SD; i = i + 1u) {
        let xi = x.d[i];
        if (xi == 0u) {
            continue;
        }
        var c = 0u;
        let max_j = SD - i;
        for (var j = 0u; j < max_j; j = j + 1u) {
            if (fast_u32) {
                let prod = xi * y.d[j] + z.d[i + j] + c;
                z.d[i + j] = prod % S;
                c = prod / S;
            } else {
                let sum1 = adic_add_u64(adic_mul_u32_wide(xi, y.d[j]), vec2<u32>(z.d[i + j], 0u));
                let sum2 = adic_add_u64(sum1, vec2<u32>(c, 0u));
                let qr = adic_divrem_u64_u32(sum2, S);
                z.d[i + j] = qr.y;
                c = qr.x;
            }
        }
    }
    return z;
}

// Computes F_r mod S^SD in super-base S in O(log r) register steps.
fn adic_fib_super_digits(r_in: u32, S: u32, SD: u32, mod_s_u32: u32, pi_fk_u32: u32) -> AdicDigits {
    var r = r_in;
    if (pi_fk_u32 > 0u) {
        r = r % pi_fk_u32;
    }
    if (r == 0u) {
        return adic_zero();
    }
    if (r <= 2u) {
        return adic_from_u32(1u, S, SD);
    }
    if (mod_s_u32 > 0u) {
        return adic_from_u32(adic_fib_mod_u32(r, mod_s_u32), S, SD);
    }

    var a = adic_from_u32(1u, S, SD);
    var b = adic_from_u32(1u, S, SD);
    var bit_idx = 31u - countLeadingZeros(r);
    while (bit_idx > 0u) {
        bit_idx = bit_idx - 1u;
        let two_b = adic_add(b, b, S, SD);
        let t = adic_sub(two_b, a, S, SD);
        let c = adic_mul(a, t, S, SD);
        let a2 = adic_mul(a, a, S, SD);
        let b2 = adic_mul(b, b, S, SD);
        let d = adic_add(a2, b2, S, SD);
        if (((r >> bit_idx) & 1u) == 1u) {
            a = d;
            b = adic_add(c, d, S, SD);
        } else {
            a = c;
            b = d;
        }
    }
    return a;
}

// Computes w_t * (2^32)^limb_idx mod S^SD in super-base S in O(log(limb_idx)) steps.
fn adic_limb_super_digits(w_t: u32, limb_idx: u32, S: u32, SD: u32, mod_s_u32: u32) -> AdicDigits {
    if (w_t == 0u) {
        return adic_zero();
    }
    if (limb_idx == 0u) {
        return adic_from_u32(w_t, S, SD);
    }
    if (mod_s_u32 > 0u) {
        return adic_from_u32(mwn_limb_mod_u32(w_t, limb_idx, mod_s_u32), S, SD);
    }

    var r1: AdicDigits;
    let qr0 = adic_divrem_u64_u32(vec2<u32>(0u, 1u), S);
    r1.d[0] = qr0.y;
    var quot = qr0.x;
    for (var i = 1u; i < SD; i = i + 1u) {
        if (quot == 0u) {
            break;
        }
        r1.d[i] = quot % S;
        quot = quot / S;
    }

    var res = adic_from_u32(w_t, S, SD);
    var base_pow = r1;
    var exp = limb_idx;
    while (exp > 0u) {
        if ((exp & 1u) == 1u) {
            res = adic_mul(res, base_pow, S, SD);
        }
        exp = exp >> 1u;
        if (exp > 0u) {
            base_pow = adic_mul(base_pow, base_pow, S, SD);
        }
    }
    return res;
}
