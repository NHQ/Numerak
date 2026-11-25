// Numerak/engine/wgsl_libs/mwn_golden_arith.wgsl
// Canonical Register-Resident Golden Numerics WGSL Library.
//
// Implements the exact scalar/register algorithms matching Numerak's GPU processes:
//   - MWNGoldenMultiplyProcess:  2-Term Lucas Butterfly F_r * L_k = F_{r+k} + (-1)^k F_{r-k}
//   - MWNGoldenDivideProcess:    Shifted-Divisor T[m] = D * F_m + Reversible Zeckendorf Division/Mod
//   - MWNPisanoModProcess:       Zero-Multiplication Pisano Reflection F_n mod F_m
//   - MWNSquareIdentitySProcess: Pure-Bitshift Identity S Squaring x^2 = sum 2^(2i) + sum 2^(i+j+1)
//   - Golden Power Identities:   gExp(n) = F_{n+2}, F_{2k} = F_k * L_k, F_{2k+1} = F_k^2 + F_{k+1}^2
//
// Zero floating-point ops, zero hardware '/', zero hardware '%', and zero hardware '*' inside
// these Golden arithmetic primitives.

var<private> GOLDEN_FIB_U32: array<u32, 48> = array<u32, 48>(
  0u, 1u, 1u, 2u, 3u, 5u, 8u, 13u, 21u, 34u, 55u, 89u, 144u, 233u, 377u, 610u,
  987u, 1597u, 2584u, 4181u, 6765u, 10946u, 17711u, 28657u, 46368u, 75025u,
  121393u, 196418u, 317811u, 514229u, 832040u, 1346269u, 2178309u, 3524578u,
  5702887u, 9227465u, 14930352u, 24157817u, 39088169u, 63245986u, 102334155u,
  165580141u, 267914296u, 433494437u, 701408733u, 1134903170u, 1836311903u, 2971215073u
);

var<private> GOLDEN_LUCAS_U32: array<u32, 46> = array<u32, 46>(
  2u, 1u, 3u, 4u, 7u, 11u, 18u, 29u, 47u, 76u, 123u, 199u, 322u, 521u, 843u, 1364u,
  2207u, 3571u, 5778u, 9349u, 15127u, 24476u, 39603u, 64079u, 103682u, 167761u,
  271443u, 439204u, 710647u, 1149851u, 1860498u, 3010349u, 4870847u, 7881196u,
  12752043u, 20633239u, 33385282u, 54018521u, 87403803u, 141422324u, 228826127u,
  370248451u, 599074578u, 969323029u, 1568397607u, 2537720636u
);

// MSB-jump estimator: ceil(log_phi(2) * (bits + 1)) via (x * 1475) >> 10 with shift-add only.
fn mwn_golden_msb_jump(v: u32) -> u32 {
  let bp1 = firstLeadingBit(v) + 1u;
  return ((bp1 << 10u) + (bp1 << 8u) + (bp1 << 7u) + (bp1 << 6u) + (bp1 << 1u) + bp1) >> 10u;
}

// -----------------------------------------------------------------------------
// 1. GOLDEN SHIFT MULTIPLY (MWNGoldenMultiplyProcess: 2-Term Lucas Butterfly)
//    Exact Identity: F_r * L_k = F_{r+k} + (-1)^k F_{r-k}
// -----------------------------------------------------------------------------

fn mwn_golden_mul_butterfly_u32(r: u32, k: u32) -> u32 {
  if (r == 0u) { return 0u; }
  if (k == 0u) { return GOLDEN_FIB_U32[r] << 1u; }
  if (k == 1u) { return GOLDEN_FIB_U32[r]; }
  if (r <= 2u) { return GOLDEN_LUCAS_U32[k]; }
  let sum_rk = GOLDEN_FIB_U32[r + k];
  if (r > k) {
    let diff = GOLDEN_FIB_U32[r - k];
    return select(sum_rk - diff, sum_rk + diff, (k & 1u) == 0u);
  }
  if (r == k) {
    return sum_rk;
  }
  let diff = GOLDEN_FIB_U32[k - r];
  return select(sum_rk - diff, sum_rk + diff, (r & 1u) != 0u);
}

// Multiply a single Fibonacci ordinal F_r by arbitrary unsigned b via Lucas decomposition.
fn mwn_golden_mul_fib_u32(r: u32, b_in: u32) -> u32 {
  if (r == 0u || b_in == 0u) { return 0u; }
  if (r <= 2u) { return b_in; }
  var rem = b_in;
  var acc: u32 = 0u;
  if (rem >= 3u) {
    var k = min(mwn_golden_msb_jump(rem) + 1u, 45u);
    loop {
      if (rem < 3u || k < 2u) { break; }
      let lk = GOLDEN_LUCAS_U32[k];
      if (lk <= rem) {
        rem -= lk;
        acc += mwn_golden_mul_butterfly_u32(r, k);
      }
      k -= 1u;
    }
  }
  if (rem == 2u) {
    acc += GOLDEN_FIB_U32[r] << 1u;
  } else if (rem == 1u) {
    acc += GOLDEN_FIB_U32[r];
  }
  return acc;
}

fn mwn_golden_mul_fib_i32(r: u32, b_in: i32) -> i32 {
  if (r == 0u || b_in == 0) { return 0; }
  let neg = b_in < 0;
  let abs_b = select(u32(b_in), 0u - u32(b_in), neg);
  let prod = mwn_golden_mul_fib_u32(r, abs_b);
  return select(i32(prod), -i32(prod), neg);
}

// General u32 Golden Shift Multiplication via Zeckendorf(a) x Lucas(b) 2-Term Butterfly.
fn mwn_golden_mul_lucas_u32(a_in: u32, b_in: u32) -> u32 {
  if (a_in == 0u || b_in == 0u) { return 0u; }
  if (a_in == 1u) { return b_in; }
  if (b_in == 1u) { return a_in; }
  if (a_in == 2u) { return b_in << 1u; }
  if (b_in == 2u) { return a_in << 1u; }

  // Decompose b_in into Lucas ordinals once
  var l_ords: array<u32, 24>;
  var l_cnt: u32 = 0u;
  var rem_b = b_in;
  if (rem_b >= 3u) {
    var k = min(mwn_golden_msb_jump(rem_b) + 1u, 45u);
    loop {
      if (rem_b < 3u || k < 2u) { break; }
      let lk = GOLDEN_LUCAS_U32[k];
      if (lk <= rem_b) {
        rem_b -= lk;
        l_ords[l_cnt] = k;
        l_cnt += 1u;
      }
      k -= 1u;
    }
  }
  if (rem_b == 2u) {
    l_ords[l_cnt] = 0u; // L_0 = 2
    l_cnt += 1u;
  } else if (rem_b == 1u) {
    l_ords[l_cnt] = 1u; // L_1 = 1
    l_cnt += 1u;
  }

  // Stream Fibonacci ordinals of a_in and apply 2-Term Lucas Butterfly against l_ords
  var acc: u32 = 0u;
  var rem_a = a_in;
  var r = min(mwn_golden_msb_jump(rem_a) + 3u, 47u);
  loop {
    if (rem_a == 0u || r < 2u) { break; }
    let fr = GOLDEN_FIB_U32[r];
    if (fr <= rem_a) {
      rem_a -= fr;
      for (var j: u32 = 0u; j < l_cnt; j += 1u) {
        acc += mwn_golden_mul_butterfly_u32(r, l_ords[j]);
      }
      if (r >= 2u) { r -= 1u; } // Zeckendorf non-adjacency skip
    }
    if (r == 0u) { break; }
    r -= 1u;
  }
  return acc;
}

fn mwn_golden_mul_lucas_i32(a_in: i32, b_in: i32) -> i32 {
  if (a_in == 0 || b_in == 0) { return 0; }
  let neg = (a_in < 0) != (b_in < 0);
  let abs_a = select(u32(a_in), 0u - u32(a_in), a_in < 0);
  let abs_b = select(u32(b_in), 0u - u32(b_in), b_in < 0);
  let prod = mwn_golden_mul_lucas_u32(abs_a, abs_b);
  return select(i32(prod), -i32(prod), neg);
}

// Multiply a Dirty Dorf vec4<u32> Fibonacci-ordinal cell directly by signed integer b_in
// without converting the cell back to binary first.
fn mwn_golden_mul_dirty_cell_i32(c: vec4<u32>, max_slots: u32, b_in: i32) -> i32 {
  let sc = (c.x >> 20u) & 3u;
  if (sc == 0u || b_in == 0) { return 0; }
  let neg = (sc == 2u) != (b_in < 0);
  let abs_b = select(u32(b_in), 0u - u32(b_in), b_in < 0);
  let slots = clamp(max_slots, 2u, 16u);

  var l_ords: array<u32, 24>;
  var l_cnt: u32 = 0u;
  var rem_b = abs_b;
  if (rem_b >= 3u) {
    var k = min(mwn_golden_msb_jump(rem_b) + 1u, 45u);
    loop {
      if (rem_b < 3u || k < 2u) { break; }
      let lk = GOLDEN_LUCAS_U32[k];
      if (lk <= rem_b) {
        rem_b -= lk;
        l_ords[l_cnt] = k;
        l_cnt += 1u;
      }
      k -= 1u;
    }
  }
  if (rem_b == 2u) { l_ords[l_cnt] = 0u; l_cnt += 1u; }
  else if (rem_b == 1u) { l_ords[l_cnt] = 1u; l_cnt += 1u; }

  var acc: u32 = 0u;
  for (var s: u32 = 0u; s < slots; s += 1u) {
    let w = select(select(select(c.x, c.y, s >= 4u), c.z, s >= 8u), c.w, s >= 12u);
    let r = (w >> ((s & 3u) * 5u)) & 31u;
    if (r >= 2u) {
      for (var j: u32 = 0u; j < l_cnt; j += 1u) {
        acc += mwn_golden_mul_butterfly_u32(r, l_ords[j]);
      }
    }
  }
  return select(i32(acc), -i32(acc), neg);
}

// -----------------------------------------------------------------------------
// 2. GOLDEN SHIFT DIVISION & MODULO (MWNGoldenDivideProcess)
//    Shifted-Divisor ladder T[m] = D * F_m + Reversible Zeckendorf Shift-Subtract.
//    Returns vec2<u32>(quotient, remainder) with 0 '/', 0 '%', 0 '*'.
// -----------------------------------------------------------------------------

fn mwn_golden_divrem_u32(num: u32, den: u32) -> vec2<u32> {
  if (den == 0u || num < den) { return vec2<u32>(0u, num); }
  if (den == 1u) { return vec2<u32>(num, 0u); }
  if ((den & (den - 1u)) == 0u) {
    let sh = countTrailingZeros(den);
    return vec2<u32>(num >> sh, num & (den - 1u));
  }

  var rem = num;
  var t_a = den;     // D * F_1
  var t_b = den;     // D * F_2
  var f_a: u32 = 1u; // F_1
  var f_b: u32 = 1u; // F_2

  loop {
    if (t_b > rem - t_a) { break; }
    let t_c = t_a + t_b;
    t_a = t_b;
    t_b = t_c;
    let f_c = f_a + f_b;
    f_a = f_b;
    f_b = f_c;
  }

  var q: u32 = 0u;
  loop {
    if (rem >= t_b) {
      rem -= t_b;
      q += f_b;
    }
    if (f_b == 1u) { break; }
    let t_prev = t_b - t_a;
    t_b = t_a;
    t_a = t_prev;
    let f_prev = f_b - f_a;
    f_b = f_a;
    f_a = f_prev;
  }
  return vec2<u32>(q, rem);
}

fn mwn_golden_div_u32(num: u32, den: u32) -> u32 {
  return mwn_golden_divrem_u32(num, den).x;
}

fn mwn_golden_mod_u32(num: u32, den: u32) -> u32 {
  return mwn_golden_divrem_u32(num, den).y;
}

// Signed truncated-toward-zero Golden division + exact remainder:
// returns vec2<i32>(q, r) such that num == q * den + r.
fn mwn_golden_divrem_i32(num: i32, den: i32) -> vec2<i32> {
  if (den == 0) { return vec2<i32>(0, num); }
  let neg_n = num < 0;
  let neg_d = den < 0;
  let abs_n = select(u32(num), 0u - u32(num), neg_n);
  let abs_d = select(u32(den), 0u - u32(den), neg_d);
  let qr = mwn_golden_divrem_u32(abs_n, abs_d);
  let q_i = select(i32(qr.x), -i32(qr.x), neg_n != neg_d);
  let r_i = select(i32(qr.y), -i32(qr.y), neg_n);
  return vec2<i32>(q_i, r_i);
}

fn mwn_golden_div_i32(num: i32, den: i32) -> i32 {
  return mwn_golden_divrem_i32(num, den).x;
}

// -----------------------------------------------------------------------------
// 3. GOLDEN PISANO MODULO (MWNPisanoModProcess / mwn_adic.wgsl)
//    Zero-multiplication closed-form F_n mod F_m via Pisano reflection.
// -----------------------------------------------------------------------------

fn mwn_golden_pisano_reflect_z(z: u32, m_base: u32) -> vec2<u32> {
  let qr = mwn_golden_divrem_u32(z, m_base);
  let rank = qr.x;
  let i = qr.y;
  if (i == 0u) { return vec2<u32>(0u, 1u); }

  let is_odd = (m_base & 1u) == 1u;
  if (is_odd) {
    if (rank == 0u) { return vec2<u32>(i, 1u); }
    if (rank == 2u) { return vec2<u32>(i, 0u); }
    let j = m_base - i;
    let i_odd = (i & 1u) == 1u;
    if (rank == 1u) { return vec2<u32>(j, select(0u, 1u, i_odd)); }
    return vec2<u32>(j, select(1u, 0u, i_odd));
  }
  if (rank == 0u) { return vec2<u32>(i, 1u); }
  let j = m_base - i;
  let j_odd = (j & 1u) == 1u;
  return vec2<u32>(j, select(0u, 1u, j_odd));
}

fn mwn_golden_pisano_mod_fib_u32(n: u32, m_ord: u32) -> u32 {
  if (m_ord <= 2u) { return 0u; }
  let is_odd = (m_ord & 1u) == 1u;
  let period = select(m_ord << 1u, m_ord << 2u, is_odd);
  let z = mwn_golden_mod_u32(n, period);
  let refl = mwn_golden_pisano_reflect_z(z, m_ord);
  if (refl.x == 0u) { return 0u; }
  let fr = GOLDEN_FIB_U32[refl.x];
  if (refl.y == 1u) { return fr; }
  return GOLDEN_FIB_U32[m_ord] - fr;
}

// -----------------------------------------------------------------------------
// 4. IDENTITY S SQUARING & GOLDEN POWER IDENTITIES (MWNSquareIdentitySProcess, gExp)
//    x^2 = sum_{b_i=1} 2^(2i) + sum_{i<j} 2^(i+j+1)
// -----------------------------------------------------------------------------

fn mwn_identity_s_square_u32(x: u32) -> u32 {
  var rem = x;
  var acc: u32 = 0u;
  loop {
    if (rem == 0u) { break; }
    let i = countTrailingZeros(rem);
    rem &= rem - 1u;
    acc += (1u << (i << 1u)) + (rem << (i + 1u));
  }
  return acc;
}

fn mwn_identity_s_square_u64(x: u32) -> vec2<u32> {
  var rem = x;
  var lo: u32 = 0u;
  var hi: u32 = 0u;
  loop {
    if (rem == 0u) { break; }
    let i = countTrailingZeros(rem);
    rem &= rem - 1u;
    let two_i = i << 1u;
    if (two_i < 32u) {
      let b_lo = 1u << two_i;
      let n_lo = lo + b_lo;
      hi += select(0u, 1u, n_lo < lo);
      lo = n_lo;
    } else {
      hi += 1u << (two_i - 32u);
    }
    if (rem != 0u) {
      let sh = i + 1u;
      let c_lo = rem << sh;
      let c_hi = rem >> (32u - sh);
      let n_lo = lo + c_lo;
      hi += c_hi + select(0u, 1u, n_lo < lo);
      lo = n_lo;
    }
  }
  return vec2<u32>(lo, hi);
}

// Integer exponentiation base^exp via Identity S squaring + Lucas Butterfly multiplication.
fn mwn_golden_pow_u32(base_in: u32, exp_in: u32) -> u32 {
  var res: u32 = 1u;
  var b = base_in;
  var e = exp_in;
  loop {
    if (e == 0u) { break; }
    if ((e & 1u) != 0u) {
      res = mwn_golden_mul_lucas_u32(res, b);
    }
    e >>= 1u;
    if (e != 0u) {
      b = mwn_identity_s_square_u32(b);
    }
  }
  return res;
}

// Exact Golden Exponential Identity: gExp(n) = round(phi^(n+2) / sqrt(5)) = F_{n+2}.
fn mwn_golden_gexp_u32(n: u32) -> u32 {
  return GOLDEN_FIB_U32[min(n + 2u, 47u)];
}

// Exact Fibonacci Doubling Power Identity:
//   F_{2k}   = F_k * L_k  (via 2-Term Lucas Butterfly)
//   F_{2k+1} = F_k^2 + F_{k+1}^2 (via Identity S Squaring)
fn mwn_golden_fib_double_u32(k: u32) -> vec2<u32> {
  let fk = GOLDEN_FIB_U32[min(k, 23u)];
  let fkp1 = GOLDEN_FIB_U32[min(k + 1u, 24u)];
  let f2k = mwn_golden_mul_butterfly_u32(min(k, 23u), min(k, 23u));
  let f2kp1 = mwn_identity_s_square_u32(fk) + mwn_identity_s_square_u32(fkp1);
  return vec2<u32>(f2k, f2kp1);
}

// Overflow-safe exact Golden ratio scaling: trunc(x * F_{num_ord} / F_{den_ord})
// Uses 2-Term Lucas Butterfly multiply + Zeckendorf shifted-divisor divide.
fn mwn_golden_scale_fib_ratio_i32(x: i32, num_ord: u32, den_ord: u32) -> i32 {
  if (x == 0 || num_ord == 0u) { return 0; }
  let neg = x < 0;
  let abs_x = select(u32(x), 0u - u32(x), neg);
  let den = GOLDEN_FIB_U32[min(den_ord, 47u)];
  if (den == 0u) { return 0; }
  var out_u: u32 = 0u;
  if (abs_x < 1048576u && num_ord <= 20u) {
    out_u = mwn_golden_div_u32(mwn_golden_mul_fib_u32(num_ord, abs_x), den);
  } else {
    let qr = mwn_golden_divrem_u32(abs_x, den);
    let hi_part = mwn_golden_mul_fib_u32(num_ord, qr.x);
    let lo_part = mwn_golden_div_u32(mwn_golden_mul_fib_u32(num_ord, qr.y), den);
    out_u = hi_part + lo_part;
  }
  return select(i32(out_u), -i32(out_u), neg);
}
