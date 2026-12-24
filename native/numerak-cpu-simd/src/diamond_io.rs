//! Numerak Tier-1 Diamond iO Proof-of-Concept Compiler & Evaluator.
//!
//! Implements the exact matrix-branching + BGG+14 + LWE-FHE + PROM/Smudging Diamond iO
//! construction (`eprint 2025/236` / Vitalik Part II) over `q = 2^124` (`B = 16`, `ell = 31`)
//! using:
//!   - Exact Micciancio-Peikert (`MP12`) sparse gadget trapdoor generation (`TrapGen`) and
//!     parallel multi-core Discrete Gaussian preimage sampling (`SamplePre`) seeded by
//!     Numerak's `Golden-ARX-512` CSPRNG (`crate::arx`).
//!   - Embedded Post-Quantum Conditional `ISIS` Lattice Signer (`A_pub * z === h(x) mod 65536`)
//!     with hidden trapdoor `R_sig` and hidden kernel-blinding matrix `V_blind` encrypted
//!     under hidden FHE key `t` (never exposed in `Obf(P)`).
//!   - Secret-keyed Golden smudging `H_1(x, z_2)` + public Golden Weyl PROM mask `H_2(x)`.
//!   - Self-contained `.dio` artifact serialization (zero secrets, zero trapdoors) consumable
//!     by an independent zero-dependency standard `mod q` matrix `Eval` script.

use std::fs::File;
use std::io::{BufReader, BufWriter, Read, Write};
use std::path::Path;
use std::time::Instant;

use crate::arx::{golden_arx512_blocks_simd, GOLDEN_ARX_IV};
use crate::pool;

pub const DIO_MAGIC: &[u8; 8] = b"DMND0001";

pub const Q_BITS: u32 = 124;
pub const Q_MASK: u128 = (1u128 << Q_BITS) - 1;
pub const BASE_BITS: usize = 4;
pub const BASE: u128 = 1u128 << BASE_BITS; // 16
pub const BASE_MASK: u128 = BASE - 1;      // 0xF
pub const ELL: usize = (Q_BITS as usize) / BASE_BITS; // 31 limbs: 16^31 = 2^124

pub const T_PLAIN: u32 = 2048; // 2^11 signed slots in [-1024, +1023]
pub const DELTA: u128 = 1u128 << 113;      // q / T_PLAIN = 2^113
pub const HALF_DELTA: u128 = 1u128 << 112; // 2^112

pub const P_SIG: u32 = 65536; // 4^8
pub const K_SIG: usize = 2;
pub const M_BAR_SIG: usize = 8;
pub const R_CHAL: usize = 16; // K_SIG * 8 base-4 digits
pub const U_SMUDGE: usize = 8;
pub const W_OUT: usize = M_BAR_SIG + R_CHAL; // 24 signed integers per signature
pub const NUM_ACTIVE_WIRES: usize = 1 + R_CHAL + U_SMUDGE + U_SMUDGE; // 33

#[inline(always)]
pub fn add_q(a: u128, b: u128) -> u128 {
    a.wrapping_add(b) & Q_MASK
}

#[inline(always)]
pub fn sub_q(a: u128, b: u128) -> u128 {
    a.wrapping_sub(b) & Q_MASK
}

#[inline(always)]
pub fn mul_q(a: u128, b: u128) -> u128 {
    a.wrapping_mul(b) & Q_MASK
}

#[inline(always)]
pub fn i64_to_q(v: i64) -> u128 {
    (v as i128 as u128) & Q_MASK
}

#[inline(always)]
pub fn i128_to_q(v: i128) -> u128 {
    (v as u128) & Q_MASK
}

#[inline(always)]
pub fn q_to_centered_i128(v: u128) -> i128 {
    let x = v & Q_MASK;
    if x >= (1u128 << (Q_BITS - 1)) {
        -(((1u128 << Q_BITS) - x) as i128)
    } else {
        x as i128
    }
}

/// Deterministic Numerak `Golden-ARX-512` CSPRNG (zero external crates).
#[derive(Clone)]
pub struct GoldenPrng {
    key: [u8; 32],
    nonce: [u8; 12],
    counter: u32,
    buf: [u8; 256],
    pos: usize,
}

impl GoldenPrng {
    pub fn from_seed(seed: &[u8; 32], domain_tag: u64) -> Self {
        let mut nonce = [0u8; 12];
        nonce[0..8].copy_from_slice(&domain_tag.to_le_bytes());
        nonce[8..12].copy_from_slice(&GOLDEN_ARX_IV[0].to_le_bytes());
        Self {
            key: *seed,
            nonce,
            counter: 0,
            buf: [0u8; 256],
            pos: 256,
        }
    }

    fn refill(&mut self) {
        let mut blocks = [[0u8; 64]; 4];
        golden_arx512_blocks_simd::<4>(&self.key, &self.nonce, self.counter, &mut blocks);
        self.counter = self.counter.wrapping_add(4);
        for lane in 0..4 {
            self.buf[lane * 64..(lane + 1) * 64].copy_from_slice(&blocks[lane]);
        }
        self.pos = 0;
    }

    #[inline(always)]
    pub fn next_u32(&mut self) -> u32 {
        if self.pos + 4 > self.buf.len() {
            self.refill();
        }
        let v = u32::from_le_bytes([
            self.buf[self.pos],
            self.buf[self.pos + 1],
            self.buf[self.pos + 2],
            self.buf[self.pos + 3],
        ]);
        self.pos += 4;
        v
    }

    #[inline(always)]
    pub fn next_u64(&mut self) -> u64 {
        let lo = self.next_u32() as u64;
        let hi = self.next_u32() as u64;
        lo | (hi << 32)
    }

    #[inline(always)]
    pub fn next_u128_q(&mut self) -> u128 {
        let lo = self.next_u64() as u128;
        let hi = self.next_u64() as u128;
        (lo | (hi << 64)) & Q_MASK
    }

    /// Uniform float in [0, 1).
    #[inline(always)]
    pub fn next_f64(&mut self) -> f64 {
        let u = self.next_u64() >> 11; // 53 random bits
        (u as f64) * (1.0 / ((1u64 << 53) as f64))
    }

    /// Ternary in {-1, 0, +1}.
    #[inline(always)]
    pub fn next_ternary(&mut self) -> i32 {
        match self.next_u32() % 3 {
            0 => -1,
            1 => 0,
            _ => 1,
        }
    }

    /// Centered binomial noise CBD_eta in [-eta, +eta].
    #[inline(always)]
    pub fn next_cbd(&mut self, eta: usize) -> i32 {
        let r = self.next_u32();
        let a = (r & ((1u32 << eta) - 1)).count_ones() as i32;
        let b = ((r >> eta) & ((1u32 << eta) - 1)).count_ones() as i32;
        a - b
    }

    /// Exact discrete Gaussian on coset `rem + 16*Z` with width `sigma = 6.5`.
    #[inline(always)]
    pub fn sample_gaussian_coset16(&mut self, rem: u32) -> i32 {
        let r0 = if rem <= 8 { rem as i32 } else { (rem as i32) - 16 };
        const INV_TWO_SIGMA2: f64 = 1.0 / (2.0 * 6.5 * 6.5);
        let mut weights = [0.0f64; 5];
        let mut total = 0.0f64;
        for (idx, k) in (-2i32..=2i32).enumerate() {
            let x = (r0 + 16 * k) as f64;
            let w = (-x * x * INV_TWO_SIGMA2).exp();
            weights[idx] = w;
            total += w;
        }
        let mut target = self.next_f64() * total;
        for (idx, k) in (-2i32..=2i32).enumerate() {
            target -= weights[idx];
            if target <= 0.0 {
                return r0 + 16 * k;
            }
        }
        r0
    }
}

/// Configuration for Diamond iO Tier-1 (and scalable higher tiers).
#[derive(Clone, Debug)]
pub struct DiamondIoConfig {
    pub l_bits: usize,
    pub d_s: usize,
    pub n_fhe: usize,
    pub m_bar: usize,
    pub sparse_r_weight: usize,
    pub seed: [u8; 32],
}

impl DiamondIoConfig {
    pub fn tier1_default(l_bits: usize) -> Self {
        assert!(l_bits >= 4 && l_bits <= 16, "l_bits must be in 4..=16");
        let d_s = 4;
        let n_fhe = 4;
        let w_msg = 1 + l_bits + n_fhe;
        let d_p = w_msg * d_s;
        let mut seed = [0u8; 32];
        for i in 0..8 {
            let w = GOLDEN_ARX_IV[i & 3].wrapping_mul((i as u32) + 1);
            seed[i * 4..(i + 1) * 4].copy_from_slice(&w.to_le_bytes());
        }
        Self {
            l_bits,
            d_s,
            n_fhe,
            m_bar: d_p,
            sparse_r_weight: 4,
            seed,
        }
    }

    #[inline]
    pub fn w_msg(&self) -> usize {
        1 + self.l_bits + self.n_fhe
    }

    #[inline]
    pub fn d_p(&self) -> usize {
        self.w_msg() * self.d_s
    }

    #[inline]
    pub fn m_p(&self) -> usize {
        self.m_bar + self.d_p() * ELL
    }

    #[inline]
    pub fn m_b(&self) -> usize {
        self.d_s * ELL
    }
}

/// Sparse Micciancio-Peikert trapdoor `R` of shape `(m_bar, d_p * ELL)`.
/// Each column `c` has at most `weight` nonzero entries `(row, sign in {-1, +1})`.
struct SparseTrapdoorR {
    col_entries: Vec<Vec<(usize, i32)>>,
}

struct Mp12Node {
    d_p: usize,
    m_bar: usize,
    m_p: usize,
    /// Full public matrix `P = [P_bar | P_bar * R + G_{d_p}]` stored row-major `(d_p, m_p)`.
    p_mat: Vec<u128>,
    /// Secret sparse trapdoor `R`.
    r_trap: SparseTrapdoorR,
}

impl Mp12Node {
    fn generate(d_p: usize, m_bar: usize, weight: usize, prng: &mut GoldenPrng) -> Self {
        let g_cols = d_p * ELL;
        let m_p = m_bar + g_cols;

        // 1. Random P_bar in Z_q^{d_p x m_bar}
        let mut p_bar = vec![0u128; d_p * m_bar];
        for v in &mut p_bar {
            *v = prng.next_u128_q();
        }

        // 2. Sparse trapdoor R in {-1, 0, +1}^{m_bar x (d_p * ELL)}
        let mut col_entries = Vec::with_capacity(g_cols);
        for _ in 0..g_cols {
            let mut entries = Vec::with_capacity(weight);
            for _ in 0..weight {
                let row = (prng.next_u32() as usize) % m_bar;
                let sign = if (prng.next_u32() & 1) == 0 { 1i32 } else { -1i32 };
                // Merge duplicate rows if any
                if let Some(pos) = entries.iter().position(|&(r, _)| r == row) {
                    entries[pos].1 += sign;
                } else {
                    entries.push((row, sign));
                }
            }
            entries.retain(|&(_, s)| s != 0);
            col_entries.push(entries);
        }

        // 3. Assemble P = [P_bar | P_bar * R + G_{d_p}] row-major (d_p x m_p)
        let mut p_mat = vec![0u128; d_p * m_p];
        for r in 0..d_p {
            let row_off = r * m_p;
            let bar_off = r * m_bar;
            for c in 0..m_bar {
                p_mat[row_off + c] = p_bar[bar_off + c];
            }
            for c in 0..g_cols {
                let mut acc = 0u128;
                for &(k_row, s) in &col_entries[c] {
                    let term = mul_q(p_bar[bar_off + k_row], i64_to_q(s as i64));
                    acc = add_q(acc, term);
                }
                // Add G_{d_p}[r, c] = 16^b if c == r * ELL + b
                if c / ELL == r {
                    let b = c % ELL;
                    acc = add_q(acc, 1u128 << (BASE_BITS * b));
                }
                p_mat[row_off + m_bar + c] = acc;
            }
        }

        Self {
            d_p,
            m_bar,
            m_p,
            p_mat,
            r_trap: SparseTrapdoorR { col_entries },
        }
    }

    /// Exact parallel `MP12` preimage sampler: samples low-norm `K` of shape `(m_p, target_cols)`
    /// (stored row-major `(m_p, target_cols)` as `i32`) such that `P * K === target (mod q)`.
    fn sample_preimage_matrix(
        &self,
        target_row_major: &[u128],
        target_cols: usize,
        seed: &[u8; 32],
        domain_base: u64,
    ) -> Vec<i32> {
        assert_eq!(target_row_major.len(), self.d_p * target_cols);
        let d_p = self.d_p;
        let m_bar = self.m_bar;
        let m_p = self.m_p;
        let g_cols = d_p * ELL;

        // Sample column-by-column in parallel across Apple Silicon P-cores, then transpose into row-major
        let mut k_col_major = vec![0i32; target_cols * m_p];
        let k_ptr = k_col_major.as_mut_ptr() as usize;
        let p_mat = &self.p_mat;
        let col_entries = &self.r_trap.col_entries;

        pool::global_pool().parallel_for(target_cols, |col| {
            let mut prng = GoldenPrng::from_seed(seed, domain_base.wrapping_add(col as u64));
            let out_col = unsafe {
                core::slice::from_raw_parts_mut((k_ptr as *mut i32).add(col * m_p), m_p)
            };

            // 1. Sample small perturbation p = [p_1; p_2] in {-1, 0, +1}^{m_p}
            let mut p_pert = vec![0i32; m_p];
            for v in &mut p_pert {
                *v = prng.next_cbd(1); // {-1, 0, 1}
            }

            // 2. Compute residual syndrome v = target[:, col] - P * p_pert (mod q)
            let mut v = vec![0u128; d_p];
            for r in 0..d_p {
                let mut acc = target_row_major[r * target_cols + col] & Q_MASK;
                let row_off = r * m_p;
                for j in 0..m_p {
                    let pj = p_pert[j];
                    if pj == 1 {
                        acc = sub_q(acc, p_mat[row_off + j]);
                    } else if pj == -1 {
                        acc = add_q(acc, p_mat[row_off + j]);
                    }
                }
                v[r] = acc;
            }

            // 3. Exact O(ELL) gadget preimage SampleG(v): G_{d_p} * z === v (mod q)
            let mut z = vec![0i32; g_cols];
            for r in 0..d_p {
                let mut cur = v[r];
                for b in 0..ELL {
                    let rem_bits = BASE_BITS * (ELL - b);
                    let rem_mask = if rem_bits >= 128 {
                        u128::MAX
                    } else {
                        (1u128 << rem_bits) - 1
                    };
                    let rem = (cur & BASE_MASK) as u32;
                    let zj = prng.sample_gaussian_coset16(rem);
                    z[r * ELL + b] = zj;
                    let diff = cur.wrapping_sub(zj as i128 as u128) & rem_mask;
                    debug_assert_eq!(diff & BASE_MASK, 0);
                    cur = diff >> BASE_BITS;
                }
            }

            // 4. Assemble k = [p_1 - R * z; p_2 + z]
            for r in 0..m_bar {
                out_col[r] = p_pert[r];
            }
            for c in 0..g_cols {
                let zc = z[c];
                out_col[m_bar + c] = p_pert[m_bar + c] + zc;
                if zc != 0 {
                    for &(r_row, s) in &col_entries[c] {
                        out_col[r_row] -= s * zc;
                    }
                }
            }
        });

        // Transpose column-major (target_cols, m_p) -> row-major (m_p, target_cols)
        let mut k_row_major = vec![0i32; m_p * target_cols];
        for col in 0..target_cols {
            let src_off = col * m_p;
            for r in 0..m_p {
                k_row_major[r * target_cols + col] = k_col_major[src_off + r];
            }
        }
        k_row_major
    }
}

/// Exact zero-mean signed base-16 decomposition `[-8, +7]` of a single scalar `val mod 2^124`.
#[inline(always)]
pub fn decompose_scalar_base16_signed(val: u128) -> [i8; ELL] {
    let mut digits = [0i8; ELL];
    let mut carry: i32 = 0;
    for b in 0..ELL {
        let nib = ((val >> (BASE_BITS * b)) & BASE_MASK) as i32 + carry;
        if nib >= 8 {
            digits[b] = (nib - 16) as i8;
            carry = 1;
        } else {
            digits[b] = nib as i8;
            carry = 0;
        }
    }
    digits
}

/// Zero-mean signed base-16 decomposition `G^{-1}(B)` for a matrix `B` of shape `(d_s, m_b)`.
/// Output shape is `(m_b, m_b)` where `m_b = d_s * ELL`, entries in `[-8, +7]`.
#[inline]
pub fn gadget_decompose_mat(b_mat: &[u128], d_s: usize) -> Vec<i8> {
    let m_b = d_s * ELL;
    let mut out = vec![0i8; m_b * m_b];
    for r in 0..d_s {
        for c in 0..m_b {
            let digits = decompose_scalar_base16_signed(b_mat[r * m_b + c] & Q_MASK);
            for b in 0..ELL {
                out[(r * ELL + b) * m_b + c] = digits[b];
            }
        }
    }
    out
}

/// Exact matrix product `A * D mod q` where `A` is `(rows, m_b)` in `Z_q` and `D` is `(m_b, m_b)` in `[-8, +7]`.
pub fn mat_mul_u128_i8(a: &[u128], d: &[i8], rows: usize, m_b: usize) -> Vec<u128> {
    let mut out = vec![0u128; rows * m_b];
    for r in 0..rows {
        let a_row = &a[r * m_b..(r + 1) * m_b];
        let o_row = &mut out[r * m_b..(r + 1) * m_b];
        for k in 0..m_b {
            let av = a_row[k];
            if av == 0 {
                continue;
            }
            let d_row = &d[k * m_b..(k + 1) * m_b];
            for c in 0..m_b {
                let dv = d_row[c];
                if dv != 0 {
                    o_row[c] = o_row[c].wrapping_add(av.wrapping_mul(dv as i128 as u128));
                }
            }
        }
        for c in 0..m_b {
            o_row[c] &= Q_MASK;
        }
    }
    out
}

/// Exact row-vector times `i32` matrix mod `q`: `(1, rows) * (rows, cols) -> (1, cols)`.
pub fn vec_mul_i32_mat(v: &[u128], mat: &[i32], rows: usize, cols: usize) -> Vec<u128> {
    let mut out = vec![0u128; cols];
    for r in 0..rows {
        let vr = v[r];
        if vr == 0 {
            continue;
        }
        let m_row = &mat[r * cols..(r + 1) * cols];
        for c in 0..cols {
            let mv = m_row[c];
            if mv != 0 {
                out[c] = out[c].wrapping_add(vr.wrapping_mul(mv as i128 as u128));
            }
        }
    }
    for c in 0..cols {
        out[c] &= Q_MASK;
    }
    out
}

/// Public BGG+14 wire holding `(B_wire, optionally c_wire and cleartext bit val)`.
#[derive(Clone)]
struct BggWire {
    b_mat: Vec<u128>,     // (d_s, m_b)
    c_vec: Option<Vec<u128>>, // (m_b) when evaluating on a concrete input x
    val: u8,              // cleartext bit in {0, 1} when evaluating
}

fn bgg_add(a: &BggWire, b: &BggWire) -> BggWire {
    let b_mat = a
        .b_mat
        .iter()
        .zip(&b.b_mat)
        .map(|(&x, &y)| add_q(x, y))
        .collect();
    let c_vec = match (&a.c_vec, &b.c_vec) {
        (Some(ca), Some(cb)) => Some(ca.iter().zip(cb).map(|(&x, &y)| add_q(x, y)).collect()),
        _ => None,
    };
    BggWire {
        b_mat,
        c_vec,
        val: a.val.wrapping_add(b.val),
    }
}

fn bgg_sub(a: &BggWire, b: &BggWire) -> BggWire {
    let b_mat = a
        .b_mat
        .iter()
        .zip(&b.b_mat)
        .map(|(&x, &y)| sub_q(x, y))
        .collect();
    let c_vec = match (&a.c_vec, &b.c_vec) {
        (Some(ca), Some(cb)) => Some(ca.iter().zip(cb).map(|(&x, &y)| sub_q(x, y)).collect()),
        _ => None,
    };
    BggWire {
        b_mat,
        c_vec,
        val: a.val.wrapping_sub(b.val),
    }
}

/// `BGG.Mul(a, b)`: requires `b.val` known in `{0, 1}`. `a.val` may be unknown (e.g. secret key `t_j`).
/// Computes `B_out = B_b * G^{-1}(B_a)`, `c_out = b.val * c_a + c_b * G^{-1}(B_a) mod q`.
fn bgg_mul(a: &BggWire, b: &BggWire, d_s: usize) -> BggWire {
    let m_b = d_s * ELL;
    let g_inv_ba = gadget_decompose_mat(&a.b_mat, d_s);
    let b_mat = mat_mul_u128_i8(&b.b_mat, &g_inv_ba, d_s, m_b);
    let c_vec = match (&a.c_vec, &b.c_vec) {
        (Some(ca), Some(cb)) => {
            let mut out = mat_mul_u128_i8(cb, &g_inv_ba, 1, m_b);
            if b.val == 1 {
                for i in 0..m_b {
                    out[i] = add_q(out[i], ca[i]);
                }
            }
            Some(out)
        }
        _ => None,
    };
    BggWire {
        b_mat,
        c_vec,
        val: a.val.wrapping_mul(b.val),
    }
}

/// `XOR(a, b) = a + b - 2*(a * b)` on `{0, 1}` wires.
fn bgg_xor(a: &BggWire, b: &BggWire, d_s: usize) -> BggWire {
    let ab = bgg_mul(a, b, d_s);
    let two_ab = bgg_add(&ab, &ab);
    let sum = bgg_add(a, b);
    bgg_sub(&sum, &two_ab)
}

/// Evaluates the deterministic public nonlinear circuit wires:
///   - `active[0] = one`
///   - `active[1..17] = phi(x) & d[0..16]`
///   - `active[17..25] = phi(x) & psi[0..8]`
///   - `active[25..33] = psi[0..8]`
/// Works identically for public-only matrix propagation (`c_vec = None`) and live `Eval`.
fn eval_public_circuit_wires(
    one: &BggWire,
    x_wires: &[BggWire],
    d_s: usize,
) -> (Vec<BggWire>, Vec<u8>, Vec<u8>, u8) {
    let l = x_wires.len();
    let not_x: Vec<BggWire> = (0..l).map(|i| bgg_sub(one, &x_wires[i])).collect();

    // Pairwise ANDs of x[0..4] (depth 1)
    let x01 = bgg_mul(&x_wires[0], &x_wires[1], d_s);
    let x02 = bgg_mul(&x_wires[0], &x_wires[2], d_s);
    let x03 = bgg_mul(&x_wires[0], &x_wires[3], d_s);
    let x12 = bgg_mul(&x_wires[1], &x_wires[2], d_s);
    let x13 = bgg_mul(&x_wires[1], &x_wires[3], d_s);
    let x23 = bgg_mul(&x_wires[2], &x_wires[3], d_s);

    // Public nonlinear trigger: phi(x) = (x[0] XOR x[1]) AND (1 - (x[2] AND x[3])) (depth 2)
    let two_x01 = bgg_add(&x01, &x01);
    let xor01 = bgg_sub(&bgg_add(&x_wires[0], &x_wires[1]), &two_x01);
    let nand23 = bgg_sub(one, &x23);
    let phi = bgg_mul(&xor01, &nand23, d_s);

    // 16 challenge wires d[0..16] (depth <= 1, touches all L bits)
    let mut d_wires: Vec<BggWire> = Vec::with_capacity(R_CHAL);
    d_wires.push(x_wires[0].clone());
    d_wires.push(x_wires[1].clone());
    d_wires.push(x_wires[2].clone());
    d_wires.push(x_wires[3].clone());
    for k in 0..4 {
        let a = (4 + k) % l;
        let b = (5 + k) % l;
        if a == 0 && b == 1 {
            d_wires.push(xor01.clone());
        } else {
            d_wires.push(bgg_xor(&x_wires[a], &x_wires[b], d_s));
        }
    }
    d_wires.push(x01.clone());
    d_wires.push(x02.clone());
    d_wires.push(x03);
    d_wires.push(x12);
    d_wires.push(x13);
    d_wires.push(x23);
    let d14 = bgg_mul(&not_x[0], &not_x[l - 1], d_s);
    let d15 = bgg_mul(&x_wires[0], &not_x[l - 2], d_s);
    d_wires.push(d14.clone());
    d_wires.push(d15.clone());

    // 8 smudging + kernel-blinding wires psi[0..8] (depth <= 1)
    let psi_wires: Vec<BggWire> = vec![
        not_x[0].clone(),
        not_x[1].clone(),
        not_x[2].clone(),
        not_x[3].clone(),
        x01,
        x02,
        d14,
        d15,
    ];

    // Assemble 33 active wires
    let mut active = Vec::with_capacity(NUM_ACTIVE_WIRES);
    active.push(one.clone());
    for r in 0..R_CHAL {
        active.push(bgg_mul(&phi, &d_wires[r], d_s));
    }
    for u in 0..U_SMUDGE {
        active.push(bgg_mul(&phi, &psi_wires[u], d_s));
    }
    for u in 0..U_SMUDGE {
        active.push(psi_wires[u].clone());
    }

    let d_bits = d_wires.iter().map(|w| w.val).collect();
    let psi_bits = psi_wires.iter().map(|w| w.val).collect();
    (active, d_bits, psi_bits, phi.val)
}

/// Cleartext public challenge & trigger function matching `eval_public_circuit_wires` bit-for-bit.
pub fn public_challenge_and_trigger(x_bits: &[u8]) -> (u8, [u8; R_CHAL], [u8; U_SMUDGE], [u32; K_SIG]) {
    let l = x_bits.len();
    let not_x: Vec<u8> = x_bits.iter().map(|&b| 1 - b).collect();
    let x01 = x_bits[0] & x_bits[1];
    let x02 = x_bits[0] & x_bits[2];
    let x03 = x_bits[0] & x_bits[3];
    let x12 = x_bits[1] & x_bits[2];
    let x13 = x_bits[1] & x_bits[3];
    let x23 = x_bits[2] & x_bits[3];
    let xor01 = x_bits[0] ^ x_bits[1];
    let phi = xor01 & (1 - x23);

    let mut d = [0u8; R_CHAL];
    d[0] = x_bits[0];
    d[1] = x_bits[1];
    d[2] = x_bits[2];
    d[3] = x_bits[3];
    for k in 0..4 {
        d[4 + k] = x_bits[(4 + k) % l] ^ x_bits[(5 + k) % l];
    }
    d[8] = x01;
    d[9] = x02;
    d[10] = x03;
    d[11] = x12;
    d[12] = x13;
    d[13] = x23;
    d[14] = not_x[0] & not_x[l - 1];
    d[15] = x_bits[0] & not_x[l - 2];

    let psi = [
        not_x[0],
        not_x[1],
        not_x[2],
        not_x[3],
        x01,
        x02,
        d[14],
        d[15],
    ];

    // Public target hash h(x) = G_sig * d(x) mod 65536 (base-4 gadget G_sig = I_2 (x) [1, 4, 16, ..., 4^7])
    let mut h = [0u32; K_SIG];
    for row in 0..K_SIG {
        let mut acc = 0u32;
        for dig in 0..8 {
            acc = (acc + (d[row * 8 + dig] as u32) * (1u32 << (2 * dig))) % P_SIG;
        }
        h[row] = acc;
    }
    (phi, d, psi, h)
}

/// Complete public Diamond iO artifact `Obf(P)` (contains ZERO secret keys or trapdoors).
pub struct DiamondIoArtifact {
    pub l_bits: usize,
    pub d_s: usize,
    pub n_fhe: usize,
    pub m_bar: usize,
    /// Public ISIS signature verification key `A_pub = [A_bar | A_bar * R_sig + G_sig]` mod 65536, shape `(2, 24)`.
    pub a_pub: Vec<u32>,
    /// Public Golden Weyl PROM mask constants `omega_prom[o][0..9]` in `Z_{T_PLAIN}`, shape `(24, 9)`.
    pub omega_prom: Vec<u32>,
    /// Encrypted secret payload `E[z]` under hidden FHE key `t`: shape `(W_OUT, NUM_ACTIVE_WIRES, n_fhe)`.
    pub e_ct: Vec<u128>,
    /// Root GGH15/Diamond walk vector `p_0 = (m_0 (x) s_0) * P_0 + e_0`, length `m_p`.
    pub p_0: Vec<u128>,
    /// `2 * L` low-norm input-step preimage matrices `K_{i, b}`, each `(m_p, m_p)` as `i32`.
    pub k_steps: Vec<Vec<i32>>,
    /// Bridge preimage matrix `K_f`, shape `(m_p, w_msg * m_b)` as `i32`.
    pub k_f: Vec<i32>,
    /// Public BGG+ base wire matrices `B_full`, shape `(w_msg, d_s, m_b)`.
    pub b_full: Vec<u128>,
    /// Terminal unmasking matrix `K_G`, shape `(m_p, W_OUT)` as `i32`.
    pub k_g: Vec<i32>,
}

/// Statistics & telemetry collected during `Obfuscate(P)` (secrets already dropped on return).
pub struct ObfuscateReport {
    pub artifact: DiamondIoArtifact,
    pub obfuscate_ms: f64,
    pub serialized_bytes: usize,
    pub max_k_entry: i32,
}

/// Evaluation diagnostics for a single input `x`.
pub struct EvalResult {
    pub x_bits: Vec<u8>,
    pub phi_expected: u8,
    pub h_target: [u32; K_SIG],
    pub z_sig: [i32; W_OUT],
    pub sig_max_abs: i32,
    pub isis_verified: bool,
    pub refused_cleanly: bool,
    pub max_raw_residual_bits: f64,
    pub eval_ms: f64,
}

impl DiamondIoArtifact {
    #[inline]
    pub fn w_msg(&self) -> usize {
        1 + self.l_bits + self.n_fhe
    }

    #[inline]
    pub fn d_p(&self) -> usize {
        self.w_msg() * self.d_s
    }

    #[inline]
    pub fn m_p(&self) -> usize {
        self.m_bar + self.d_p() * ELL
    }

    #[inline]
    pub fn m_b(&self) -> usize {
        self.d_s * ELL
    }

    /// Compiles a hidden Conditional PQ `ISIS` Lattice Signer into a public Diamond iO artifact `Obf(P)`.
    pub fn obfuscate(cfg: &DiamondIoConfig) -> ObfuscateReport {
        let t_start = Instant::now();
        let l = cfg.l_bits;
        let d_s = cfg.d_s;
        let n_fhe = cfg.n_fhe;
        let w_msg = cfg.w_msg();
        let d_p = cfg.d_p();
        let m_p = cfg.m_p();
        let m_b = cfg.m_b();

        let mut prng = GoldenPrng::from_seed(&cfg.seed, 0x4449_4F5F_3031u64);

        // ------------------------------------------------------------------
        // 1. Sample hidden Conditional PQ ISIS Signing Trapdoor (R_sig, V_blind)
        //    and build Public Verification Key A_pub = [A_bar | A_bar*R_sig + G_sig] mod 65536
        // ------------------------------------------------------------------
        let mut a_bar = vec![0u32; K_SIG * M_BAR_SIG];
        for v in &mut a_bar {
            *v = prng.next_u32() % P_SIG;
        }
        // Secret trapdoor R_sig in {-1, 0, +1}^{8 x 16}
        let mut r_sig = vec![0i32; M_BAR_SIG * R_CHAL];
        for v in &mut r_sig {
            *v = prng.next_ternary();
        }
        // Secret kernel blinder V_blind in {-1, 0, +1}^{16 x 8}
        let mut v_blind = vec![0i32; R_CHAL * U_SMUDGE];
        for v in &mut v_blind {
            *v = prng.next_ternary();
        }

        // Bidiagonal basis S_sig of Lambda^perp(G_sig) for G_sig = I_2 (x) [1, 4, ..., 4^7] mod 4^8
        // S_sig * v_blind: for each 8-row block, (S_sig * x)[0] = 4*x[0], (S_sig * x)[i] = 4*x[i] - x[i-1]
        let mut sv_blind = vec![0i32; R_CHAL * U_SMUDGE];
        for blk in 0..K_SIG {
            let base = blk * 8;
            for u in 0..U_SMUDGE {
                sv_blind[base * U_SMUDGE + u] = 4 * v_blind[base * U_SMUDGE + u];
                for i in 1..8 {
                    sv_blind[(base + i) * U_SMUDGE + u] =
                        4 * v_blind[(base + i) * U_SMUDGE + u] - v_blind[(base + i - 1) * U_SMUDGE + u];
                }
            }
        }
        // Product R_sig * (S_sig * V_blind) of shape (8 x 8)
        let mut r_sv_blind = vec![0i32; M_BAR_SIG * U_SMUDGE];
        for k in 0..M_BAR_SIG {
            for u in 0..U_SMUDGE {
                let mut acc = 0i32;
                for i in 0..R_CHAL {
                    acc += r_sig[k * R_CHAL + i] * sv_blind[i * U_SMUDGE + u];
                }
                r_sv_blind[k * U_SMUDGE + u] = acc;
            }
        }

        // Public verification key A_pub (2 x 24) mod 65536
        let mut a_pub = vec![0u32; K_SIG * W_OUT];
        for row in 0..K_SIG {
            for c in 0..M_BAR_SIG {
                a_pub[row * W_OUT + c] = a_bar[row * M_BAR_SIG + c];
            }
            for i in 0..R_CHAL {
                let mut acc: i64 = 0;
                for c in 0..M_BAR_SIG {
                    acc += (a_bar[row * M_BAR_SIG + c] as i64) * (r_sig[c * R_CHAL + i] as i64);
                }
                if i / 8 == row {
                    acc += 1i64 << (2 * (i % 8));
                }
                a_pub[row * W_OUT + M_BAR_SIG + i] = acc.rem_euclid(P_SIG as i64) as u32;
            }
        }

        // ------------------------------------------------------------------
        // 2. Sample hidden inner FHE secret key t = [t_0, ..., t_{n_fhe-2}, -1]
        //    and encrypt the entire secret signing + smudging + PROM table into E[z]
        // ------------------------------------------------------------------
        let mut t_key = vec![0i32; n_fhe];
        for j in 0..(n_fhe - 1) {
            t_key[j] = prng.next_ternary();
        }
        t_key[n_fhe - 1] = -1;

        // Public Golden Weyl PROM constants omega_prom[o][0..9] in Z_{T_PLAIN}
        let mut omega_prom = vec![0u32; W_OUT * (1 + U_SMUDGE)];
        for o in 0..W_OUT {
            for u in 0..(1 + U_SMUDGE) {
                let mix = GOLDEN_ARX_IV[(o + u) & 3]
                    .wrapping_mul(((o * 17 + u * 31 + 7) as u32) | 1);
                omega_prom[o * (1 + U_SMUDGE) + u] = (mix >> 12) % T_PLAIN;
            }
        }

        // Helper: LWE-encrypt scalar `msg_q` in Z_q under hidden key `t_key`
        // Satisfies: sum_j t_key[j] * ct[j] === msg_q + e_enc (mod q)
        let lwe_encrypt = |msg_q: u128, prng: &mut GoldenPrng| -> Vec<u128> {
            let mut ct = vec![0u128; n_fhe];
            let mut dot = 0u128;
            for j in 0..(n_fhe - 1) {
                let aj = prng.next_u128_q();
                ct[j] = aj;
                if t_key[j] == 1 {
                    dot = add_q(dot, aj);
                } else if t_key[j] == -1 {
                    dot = sub_q(dot, aj);
                }
            }
            let e_enc = prng.next_cbd(2) as i64;
            let rhs = add_q(msg_q, i64_to_q(e_enc));
            // Since t_key[n_fhe - 1] == -1, setting b = dot - rhs gives dot - b = rhs
            ct[n_fhe - 1] = sub_q(dot, rhs);
            ct
        };

        // Smudging margin: e_max = 2^106 (leaves 63/64 = 98.4% of DELTA = 2^113 bin for secret H_1)
        let e_max_smudge: u128 = 1u128 << 106;
        let smudge_span: u128 = DELTA - 2 * e_max_smudge;
        // Split smudge_span across 9 additive secret PRF terms (base + 8 psi wires) so sum < smudge_span always
        let per_term_bound: u128 = smudge_span / 9;

        let mut e_ct = vec![0u128; W_OUT * NUM_ACTIVE_WIRES * n_fhe];
        for o in 0..W_OUT {
            for a in 0..NUM_ACTIVE_WIRES {
                let msg_q = if a == 0 {
                    // Constant wire `1`: base PROM + centered -(Delta/2 - e_max) + secret base smudging H_1
                    let prom_base = (omega_prom[o * (1 + U_SMUDGE)] as u128).wrapping_mul(DELTA);
                    let center_neg = sub_q(0, HALF_DELTA - e_max_smudge);
                    let h1_base = prng.next_u128_q() % per_term_bound;
                    add_q(add_q(prom_base, center_neg), h1_base)
                } else if a <= R_CHAL {
                    // Gated challenge wire `phi & d[r]`
                    let r = a - 1;
                    let coeff: i64 = if o < M_BAR_SIG {
                        -(r_sig[o * R_CHAL + r] as i64)
                    } else if o - M_BAR_SIG == r {
                        1
                    } else {
                        0
                    };
                    let coeff_mod = coeff.rem_euclid(T_PLAIN as i64) as u128;
                    coeff_mod.wrapping_mul(DELTA) & Q_MASK
                } else if a <= R_CHAL + U_SMUDGE {
                    // Gated kernel-blinding wire `phi & psi[u]`
                    let u = a - 1 - R_CHAL;
                    let coeff: i64 = if o < M_BAR_SIG {
                        -(r_sv_blind[o * U_SMUDGE + u] as i64)
                    } else {
                        sv_blind[(o - M_BAR_SIG) * U_SMUDGE + u] as i64
                    };
                    let coeff_mod = coeff.rem_euclid(T_PLAIN as i64) as u128;
                    coeff_mod.wrapping_mul(DELTA) & Q_MASK
                } else {
                    // Ungated smudging + PROM wire `psi[u]`
                    let u = a - 1 - R_CHAL - U_SMUDGE;
                    let prom_u = (omega_prom[o * (1 + U_SMUDGE) + 1 + u] as u128).wrapping_mul(DELTA);
                    let h1_u = prng.next_u128_q() % per_term_bound;
                    add_q(prom_u, h1_u)
                };

                let ct = lwe_encrypt(msg_q, &mut prng);
                let off = (o * NUM_ACTIVE_WIRES + a) * n_fhe;
                e_ct[off..off + n_fhe].copy_from_slice(&ct);
            }
        }

        // ------------------------------------------------------------------
        // 3. Build MP12 Trapdoor Chain (P_0, ..., P_L), base state p_0,
        //    and 2*L input-step matrices K_{i, b} (P_{i-1} * K_{i,b} = Q_{i,b} * P_i + E_{i,b})
        // ------------------------------------------------------------------
        let nodes: Vec<Mp12Node> = (0..=l)
            .map(|_| Mp12Node::generate(d_p, cfg.m_bar, cfg.sparse_r_weight, &mut prng))
            .collect();

        // Base secret s_0 in {-1, 0, +1}^{d_s} with s_0[d_s - 1] = -1
        let mut s_0 = vec![0i32; d_s];
        for j in 0..(d_s - 1) {
            s_0[j] = prng.next_ternary();
        }
        s_0[d_s - 1] = -1;

        // Base ensemble vector m_0 = [1, 0..0 (L input slots), t_0..t_{n_fhe-1}]
        let mut m_0 = vec![0i32; w_msg];
        m_0[0] = 1;
        for j in 0..n_fhe {
            m_0[1 + l + j] = t_key[j];
        }

        // q_0 = m_0 (x) s_0 (length d_p)
        let mut q_0 = vec![0i32; d_p];
        for w in 0..w_msg {
            for k in 0..d_s {
                q_0[w * d_s + k] = m_0[w] * s_0[k];
            }
        }

        // p_0 = q_0 * P_0 + e_0 (mod q)
        let mut p_0 = vec![0u128; m_p];
        for r in 0..d_p {
            let qr = q_0[r];
            if qr == 0 {
                continue;
            }
            let row_off = r * m_p;
            for c in 0..m_p {
                let term = mul_q(nodes[0].p_mat[row_off + c], i64_to_q(qr as i64));
                p_0[c] = add_q(p_0[c], term);
            }
        }
        for c in 0..m_p {
            let e0 = prng.next_cbd(1) as i64;
            p_0[c] = add_q(p_0[c], i64_to_q(e0));
        }

        // Sample 2*L low-norm unimodular secret-transition matrices S_{i, b} preserving s_last = -1,
        // and sample preimage matrices K_{i, b} satisfying P_{i-1} * K_{i, b} = (M_{i,b} (x) S_{i,b}) * P_i + E_{i,b}
        let mut k_steps: Vec<Vec<i32>> = Vec::with_capacity(2 * l);
        let mut max_k_entry: i32 = 0;

        for i in 0..l {
            for bit in 0..2usize {
                // Sparse signed permutation on 0..(d_s - 1), fixing last row/col to [0..0, 1]
                let mut s_mat = vec![0i32; d_s * d_s];
                let active_d = d_s - 1;
                let mut perm: Vec<usize> = (0..active_d).collect();
                for j in (1..active_d).rev() {
                    let swap_idx = (prng.next_u32() as usize) % (j + 1);
                    perm.swap(j, swap_idx);
                }
                for r in 0..active_d {
                    let sign = if (prng.next_u32() & 1) == 0 { 1 } else { -1 };
                    s_mat[r * d_s + perm[r]] = sign;
                }
                // Add one off-diagonal shear +/-1 between two distinct active rows so S_{i,0}, S_{i,1} don't commute
                if active_d >= 2 {
                    let r_src = (prng.next_u32() as usize) % active_d;
                    let c_dst = (perm[r_src] + 1) % active_d;
                    s_mat[r_src * d_s + c_dst] = if (prng.next_u32() & 1) == 0 { 1 } else { -1 };
                }
                s_mat[(d_s - 1) * d_s + (d_s - 1)] = 1;

                // Compute target = (M_{i, bit} (x) S_{i, bit}) * P_{i+1} + E_{i, bit} (shape d_p x m_p)
                let mut target = vec![0u128; d_p * m_p];
                let p_next = &nodes[i + 1].p_mat;
                let input_slot = 1 + i;

                for w in 0..w_msg {
                    // For row block w: M_{i, bit}[w, w] = 1, and if w == 0 && bit == 1, M_{i, 1}[0, input_slot] = 1
                    for r_s in 0..d_s {
                        let out_row = w * d_s + r_s;
                        let out_off = out_row * m_p;
                        for c_s in 0..d_s {
                            let sv = s_mat[r_s * d_s + c_s];
                            if sv == 0 {
                                continue;
                            }
                            let sv_q = i64_to_q(sv as i64);
                            // Diagonal block (w -> w)
                            let src_off = (w * d_s + c_s) * m_p;
                            for col in 0..m_p {
                                target[out_off + col] =
                                    add_q(target[out_off + col], mul_q(sv_q, p_next[src_off + col]));
                            }
                            // Extra off-diagonal injection when bit == 1 at row block w == 0
                            if w == 0 && bit == 1 {
                                let inj_off = (input_slot * d_s + c_s) * m_p;
                                for col in 0..m_p {
                                    target[out_off + col] = add_q(
                                        target[out_off + col],
                                        mul_q(sv_q, p_next[inj_off + col]),
                                    );
                                }
                            }
                        }
                        // Add LWE error E_{i, bit}
                        for col in 0..m_p {
                            let err = prng.next_cbd(1) as i64;
                            target[out_off + col] = add_q(target[out_off + col], i64_to_q(err));
                        }
                    }
                }

                let domain = 0x1000_0000u64 + ((2 * i + bit) as u64) * 0x0010_0000u64;
                let k_mat = nodes[i].sample_preimage_matrix(&target, m_p, &cfg.seed, domain);
                for &v in &k_mat {
                    let av = v.abs();
                    if av > max_k_entry {
                        max_k_entry = av;
                    }
                }
                k_steps.push(k_mat);
            }
        }

        // ------------------------------------------------------------------
        // 4. Generate Public B_full and Bridge Preimage Matrix K_f
        //    P_L * K_f = u_1 (x) B_full - I_{w_msg} (x) G_{d_s} (mod q)
        // ------------------------------------------------------------------
        let total_b_cols = w_msg * m_b;
        let mut b_full = vec![0u128; w_msg * d_s * m_b];
        for v in &mut b_full {
            *v = prng.next_u128_q();
        }

        let mut target_f = vec![0u128; d_p * total_b_cols];
        // Top d_s rows: u_1 (x) B_full
        for w in 0..w_msg {
            let b_off = w * d_s * m_b;
            for r in 0..d_s {
                for c in 0..m_b {
                    target_f[r * total_b_cols + w * m_b + c] = b_full[b_off + r * m_b + c];
                }
            }
        }
        // Subtract I_{w_msg} (x) G_{d_s} along diagonal blocks
        for w in 0..w_msg {
            for r in 0..d_s {
                let row = w * d_s + r;
                for b in 0..ELL {
                    let col = w * m_b + r * ELL + b;
                    let g_val = 1u128 << (BASE_BITS * b);
                    target_f[row * total_b_cols + col] = sub_q(target_f[row * total_b_cols + col], g_val);
                }
            }
        }

        let k_f = nodes[l].sample_preimage_matrix(&target_f, total_b_cols, &cfg.seed, 0x2000_0000u64);
        for &v in &k_f {
            let av = v.abs();
            if av > max_k_entry {
                max_k_entry = av;
            }
        }

        // ------------------------------------------------------------------
        // 5. Propagate Public BGG+ Matrices Through the Circuit to Derive B_final[:, col*]
        //    and Sample Terminal Unmasking Preimage K_G (P_L * K_G = u_1 (x) [b_0 | ... | b_{W_OUT-1}])
        // ------------------------------------------------------------------
        let bgg_inputs: Vec<BggWire> = (0..w_msg)
            .map(|w| {
                let off = w * d_s * m_b;
                BggWire {
                    b_mat: b_full[off..off + d_s * m_b].to_vec(),
                    c_vec: None,
                    val: 0,
                }
            })
            .collect();

        let (active_wires, _, _, _) =
            eval_public_circuit_wires(&bgg_inputs[0], &bgg_inputs[1..1 + l], d_s);
        let t_wires = &bgg_inputs[1 + l..1 + l + n_fhe];

        // Compute B_tw[a, j] = B_{active[a]} * G^{-1}(B_{t_j}) in parallel across (a, j)
        let num_tw = NUM_ACTIVE_WIRES * n_fhe;
        let mut b_tw_last_ell = vec![0u128; num_tw * d_s * ELL];
        let g_inv_bt: Vec<Vec<i8>> = (0..n_fhe)
            .map(|j| gadget_decompose_mat(&t_wires[j].b_mat, d_s))
            .collect();

        let last_col_start = (d_s - 1) * ELL;
        let out_tw_ptr = b_tw_last_ell.as_mut_ptr() as usize;
        pool::global_pool().parallel_for(num_tw, |idx| {
            let a = idx / n_fhe;
            let j = idx % n_fhe;
            let full_prod = mat_mul_u128_i8(&active_wires[a].b_mat, &g_inv_bt[j], d_s, m_b);
            let dst = unsafe {
                core::slice::from_raw_parts_mut(
                    (out_tw_ptr as *mut u128).add(idx * d_s * ELL),
                    d_s * ELL,
                )
            };
            // Store ONLY the last ELL columns needed for column col* = (d_s - 1) * ELL
            for r in 0..d_s {
                for b in 0..ELL {
                    dst[r * ELL + b] = full_prod[r * m_b + last_col_start + b];
                }
            }
        });

        // Build target M = u_1 (x) [b_0 | ... | b_{W_OUT - 1}] of shape (d_p x W_OUT)
        let mut target_g = vec![0u128; d_p * W_OUT];
        for o in 0..W_OUT {
            for a in 0..NUM_ACTIVE_WIRES {
                for j in 0..n_fhe {
                    let ct_val = e_ct[(o * NUM_ACTIVE_WIRES + a) * n_fhe + j] & Q_MASK;
                    let digits = decompose_scalar_base16_signed(ct_val);
                    let tw_off = (a * n_fhe + j) * d_s * ELL;
                    for b in 0..ELL {
                        let dig = digits[b];
                        if dig == 0 {
                            continue;
                        }
                        let dig_q = (dig as i128 as u128) & Q_MASK;
                        for r in 0..d_s {
                            let b_entry = b_tw_last_ell[tw_off + r * ELL + b];
                            target_g[r * W_OUT + o] =
                                add_q(target_g[r * W_OUT + o], mul_q(b_entry, dig_q));
                        }
                    }
                }
            }
        }

        let k_g = nodes[l].sample_preimage_matrix(&target_g, W_OUT, &cfg.seed, 0x3000_0000u64);
        for &v in &k_g {
            let av = v.abs();
            if av > max_k_entry {
                max_k_entry = av;
            }
        }

        // All secrets (nodes, r_sig, v_blind, t_key, s_0, m_0, q_0) drop here
        let artifact = DiamondIoArtifact {
            l_bits: l,
            d_s,
            n_fhe,
            m_bar: cfg.m_bar,
            a_pub,
            omega_prom,
            e_ct,
            p_0,
            k_steps,
            k_f,
            b_full,
            k_g,
        };
        let serialized_bytes = artifact.estimated_serialized_bytes();
        let obfuscate_ms = t_start.elapsed().as_secs_f64() * 1000.0;

        ObfuscateReport {
            artifact,
            obfuscate_ms,
            serialized_bytes,
            max_k_entry,
        }
    }

    pub fn estimated_serialized_bytes(&self) -> usize {
        let m_p = self.m_p();
        let m_b = self.m_b();
        let w_msg = self.w_msg();
        64 + self.a_pub.len() * 4
            + self.omega_prom.len() * 4
            + self.e_ct.len() * 16
            + m_p * 16
            + (2 * self.l_bits) * (m_p * m_p * 4)
            + (m_p * w_msg * m_b * 4)
            + (w_msg * self.d_s * m_b * 16)
            + (m_p * W_OUT * 4)
    }

    /// Public keyless evaluation `Eval(Obf(P), x)` using ONLY public matrices in `self`.
    pub fn evaluate(&self, x_bits: &[u8]) -> EvalResult {
        assert_eq!(x_bits.len(), self.l_bits);
        let t_start = Instant::now();
        let l = self.l_bits;
        let d_s = self.d_s;
        let n_fhe = self.n_fhe;
        let w_msg = self.w_msg();
        let m_p = self.m_p();
        let m_b = self.m_b();

        // 1. Input matrix walk: p_L = p_0 * K_{0, x[0]} * ... * K_{L-1, x[L-1]} (mod q)
        let mut p_cur = self.p_0.clone();
        for i in 0..l {
            let bit = (x_bits[i] & 1) as usize;
            p_cur = vec_mul_i32_mat(&p_cur, &self.k_steps[2 * i + bit], m_p, m_p);
        }

        // 2. Bridge multiplication: c_wires = p_L * K_f (mod q), sliced into w_msg blocks of length m_b
        let c_all = vec_mul_i32_mat(&p_cur, &self.k_f, m_p, w_msg * m_b);

        let bgg_inputs: Vec<BggWire> = (0..w_msg)
            .map(|w| {
                let b_off = w * d_s * m_b;
                let c_off = w * m_b;
                let val = if w == 0 {
                    1
                } else if w <= l {
                    x_bits[w - 1] & 1
                } else {
                    0 // secret key t_j is unknown to Eval
                };
                BggWire {
                    b_mat: self.b_full[b_off..b_off + d_s * m_b].to_vec(),
                    c_vec: Some(c_all[c_off..c_off + m_b].to_vec()),
                    val,
                }
            })
            .collect();

        // 3. Evaluate BGG+ public circuit wires
        let (active_wires, _d_bits, psi_bits, phi_val) =
            eval_public_circuit_wires(&bgg_inputs[0], &bgg_inputs[1..1 + l], d_s);
        let t_wires = &bgg_inputs[1 + l..1 + l + n_fhe];

        // 4. Multiply c_{t_j} by active_wires[a] via BGG.Mul and keep last ELL entries of c_tw
        let g_inv_bt: Vec<Vec<i8>> = (0..n_fhe)
            .map(|j| gadget_decompose_mat(&t_wires[j].b_mat, d_s))
            .collect();
        let last_col_start = (d_s - 1) * ELL;

        let mut c_tw_last_ell = vec![0u128; NUM_ACTIVE_WIRES * n_fhe * ELL];
        for a in 0..NUM_ACTIVE_WIRES {
            let wa = &active_wires[a];
            let ca = wa.c_vec.as_ref().unwrap();
            for j in 0..n_fhe {
                let ctj = t_wires[j].c_vec.as_ref().unwrap();
                let mut prod = mat_mul_u128_i8(ca, &g_inv_bt[j], 1, m_b);
                if wa.val == 1 {
                    for c in 0..m_b {
                        prod[c] = add_q(prod[c], ctj[c]);
                    }
                }
                let dst_off = (a * n_fhe + j) * ELL;
                c_tw_last_ell[dst_off..dst_off + ELL]
                    .copy_from_slice(&prod[last_col_start..last_col_start + ELL]);
            }
        }

        // 5. Combine against E[z] signed base-16 digits to obtain val_o = s_L * b_o + (t * Y_o) + e_o
        let mut val_out = vec![0u128; W_OUT];
        for o in 0..W_OUT {
            let mut acc = 0u128;
            for a in 0..NUM_ACTIVE_WIRES {
                for j in 0..n_fhe {
                    let ct_val = self.e_ct[(o * NUM_ACTIVE_WIRES + a) * n_fhe + j] & Q_MASK;
                    let digits = decompose_scalar_base16_signed(ct_val);
                    let tw_off = (a * n_fhe + j) * ELL;
                    for b in 0..ELL {
                        let dig = digits[b];
                        if dig != 0 {
                            let dig_q = (dig as i128 as u128) & Q_MASK;
                            acc = add_q(acc, mul_q(c_tw_last_ell[tw_off + b], dig_q));
                        }
                    }
                }
            }
            val_out[o] = acc;
        }

        // 6. Terminal keyless unmasking: u_mask = p_L * K_G (mod q), raw = val_out - u_mask
        let u_mask = vec_mul_i32_mat(&p_cur, &self.k_g, m_p, W_OUT);

        let (phi_expected, _d_ref, psi_ref, h_target) = public_challenge_and_trigger(x_bits);
        debug_assert_eq!(phi_val, phi_expected);
        debug_assert_eq!(psi_bits.as_slice(), &psi_ref);

        let mut z_sig = [0i32; W_OUT];
        let mut sig_max_abs = 0i32;
        let mut max_frac_dist: f64 = 0.0;

        for o in 0..W_OUT {
            let raw = sub_q(val_out[o], u_mask[o]);
            // Round raw / DELTA mod T_PLAIN (DELTA = 2^113)
            let shifted = add_q(raw, HALF_DELTA);
            let slot_masked = (shifted >> 113) as u32 % T_PLAIN;

            // Measure distance from bin boundary (H_1 smudges uniformly inside bin)
            let in_bin_off = shifted & (DELTA - 1);
            let dist_to_edge = in_bin_off.min(DELTA - in_bin_off);
            let ratio = (dist_to_edge as f64) / (DELTA as f64);
            if ratio > max_frac_dist {
                max_frac_dist = ratio;
            }

            // Subtract public Golden Weyl PROM mask H_2(x)
            let mut h2 = self.omega_prom[o * (1 + U_SMUDGE)];
            for u in 0..U_SMUDGE {
                if psi_ref[u] == 1 {
                    h2 = (h2 + self.omega_prom[o * (1 + U_SMUDGE) + 1 + u]) % T_PLAIN;
                }
            }
            let unmasked = (slot_masked + T_PLAIN - h2) % T_PLAIN;
            let signed_val = if unmasked >= T_PLAIN / 2 {
                (unmasked as i32) - (T_PLAIN as i32)
            } else {
                unmasked as i32
            };
            z_sig[o] = signed_val;
            if signed_val.abs() > sig_max_abs {
                sig_max_abs = signed_val.abs();
            }
        }

        // Verify public ISIS signature equation A_pub * z_sig === h(x) (mod 65536) and shortness
        let sig_bound = (T_PLAIN as i32) / 2;
        let isis_verified = if phi_expected == 1 {
            let mut eq_ok = sig_max_abs < sig_bound && sig_max_abs > 0;
            for row in 0..K_SIG {
                let mut acc: i64 = 0;
                for c in 0..W_OUT {
                    acc += (self.a_pub[row * W_OUT + c] as i64) * (z_sig[c] as i64);
                }
                if acc.rem_euclid(P_SIG as i64) as u32 != h_target[row] {
                    eq_ok = false;
                }
            }
            eq_ok
        } else {
            false
        };

        let refused_cleanly = phi_expected == 0 && z_sig.iter().all(|&v| v == 0);
        let eval_ms = t_start.elapsed().as_secs_f64() * 1000.0;

        EvalResult {
            x_bits: x_bits.to_vec(),
            phi_expected,
            h_target,
            z_sig,
            sig_max_abs,
            isis_verified,
            refused_cleanly,
            max_raw_residual_bits: (max_frac_dist * (DELTA as f64)).max(1.0).log2(),
            eval_ms,
        }
    }

    /// Adversarial check 1: attempts to cheat by forcing `phi = 1` on an unauthorized input `x`
    /// (so `Eval` uses a mismatched bit in `BGG.Mul`), verifying `K_G` fails to cancel `s_L * b_o`.
    pub fn adversarial_forgery_check(&self, unauth_x: &[u8]) -> bool {
        let l = self.l_bits;
        let d_s = self.d_s;
        let n_fhe = self.n_fhe;
        let w_msg = self.w_msg();
        let m_p = self.m_p();
        let m_b = self.m_b();

        let (phi_expected, _, psi_ref, h_target) = public_challenge_and_trigger(unauth_x);
        assert_eq!(phi_expected, 0, "adversarial check expects an unauthorized input");

        let mut p_cur = self.p_0.clone();
        for i in 0..l {
            p_cur = vec_mul_i32_mat(&p_cur, &self.k_steps[2 * i + (unauth_x[i] as usize)], m_p, m_p);
        }
        let c_all = vec_mul_i32_mat(&p_cur, &self.k_f, m_p, w_msg * m_b);
        let bgg_inputs: Vec<BggWire> = (0..w_msg)
            .map(|w| BggWire {
                b_mat: self.b_full[w * d_s * m_b..(w + 1) * d_s * m_b].to_vec(),
                c_vec: Some(c_all[w * m_b..(w + 1) * m_b].to_vec()),
                val: if w == 0 { 1 } else if w <= l { unauth_x[w - 1] } else { 0 },
            })
            .collect();
        let (mut active_wires, _, _, _) =
            eval_public_circuit_wires(&bgg_inputs[0], &bgg_inputs[1..1 + l], d_s);

        // CHEAT: attacker flips all gated wires' claimed cleartext bits to 1 to force signing
        for a in 1..=(R_CHAL + U_SMUDGE) {
            active_wires[a].val = 1;
        }
        let t_wires = &bgg_inputs[1 + l..1 + l + n_fhe];
        let g_inv_bt: Vec<Vec<i8>> = (0..n_fhe)
            .map(|j| gadget_decompose_mat(&t_wires[j].b_mat, d_s))
            .collect();
        let last_col_start = (d_s - 1) * ELL;

        let mut c_tw_last_ell = vec![0u128; NUM_ACTIVE_WIRES * n_fhe * ELL];
        for a in 0..NUM_ACTIVE_WIRES {
            let wa = &active_wires[a];
            let ca = wa.c_vec.as_ref().unwrap();
            for j in 0..n_fhe {
                let ctj = t_wires[j].c_vec.as_ref().unwrap();
                let mut prod = mat_mul_u128_i8(ca, &g_inv_bt[j], 1, m_b);
                if wa.val == 1 {
                    for c in 0..m_b {
                        prod[c] = add_q(prod[c], ctj[c]);
                    }
                }
                let dst_off = (a * n_fhe + j) * ELL;
                c_tw_last_ell[dst_off..dst_off + ELL]
                    .copy_from_slice(&prod[last_col_start..last_col_start + ELL]);
            }
        }
        let mut val_out = vec![0u128; W_OUT];
        for o in 0..W_OUT {
            let mut acc = 0u128;
            for a in 0..NUM_ACTIVE_WIRES {
                for j in 0..n_fhe {
                    let ct_val = self.e_ct[(o * NUM_ACTIVE_WIRES + a) * n_fhe + j] & Q_MASK;
                    let digits = decompose_scalar_base16_signed(ct_val);
                    let tw_off = (a * n_fhe + j) * ELL;
                    for b in 0..ELL {
                        let dig = digits[b];
                        if dig != 0 {
                            let dig_q = (dig as i128 as u128) & Q_MASK;
                            acc = add_q(acc, mul_q(c_tw_last_ell[tw_off + b], dig_q));
                        }
                    }
                }
            }
            val_out[o] = acc;
        }
        let u_mask = vec_mul_i32_mat(&p_cur, &self.k_g, m_p, W_OUT);
        let mut forged_sig = [0i32; W_OUT];
        for o in 0..W_OUT {
            let raw = sub_q(val_out[o], u_mask[o]);
            let slot_masked = (add_q(raw, HALF_DELTA) >> 113) as u32 % T_PLAIN;
            let mut h2 = self.omega_prom[o * (1 + U_SMUDGE)];
            for u in 0..U_SMUDGE {
                if psi_ref[u] == 1 {
                    h2 = (h2 + self.omega_prom[o * (1 + U_SMUDGE) + 1 + u]) % T_PLAIN;
                }
            }
            let unmasked = (slot_masked + T_PLAIN - h2) % T_PLAIN;
            forged_sig[o] = if unmasked >= T_PLAIN / 2 {
                (unmasked as i32) - (T_PLAIN as i32)
            } else {
                unmasked as i32
            };
        }

        // Check that the forged signature FAILS verification (returns true if attack was defeated)
        let mut matches_eq = true;
        for row in 0..K_SIG {
            let mut acc: i64 = 0;
            for c in 0..W_OUT {
                acc += (self.a_pub[row * W_OUT + c] as i64) * (forged_sig[c] as i64);
            }
            if acc.rem_euclid(P_SIG as i64) as u32 != h_target[row] {
                matches_eq = false;
            }
        }
        let max_abs = forged_sig.iter().map(|v| v.abs()).max().unwrap_or(0);
        !(matches_eq && max_abs < (T_PLAIN as i32) / 2)
    }

    /// Adversarial check 2: Direct `E[z]` Ciphertext Extraction attack.
    /// Attempts to bypass `FHE.eval` and directly decrypt the hidden signing trapdoor column
    /// encrypted in wire `a = 1` (`E_ct[o][1]`, encrypting `-R_sig[o, 0]` for `o < 8`, `+1` at `o == 8`,
    /// and `0` for `o >= 9`) using `c_{1 * t_j}` with and without `K_G` unmasking.
    /// Returns `true` if `K_G` binding defeats extraction and leaves uniform mod-`T_PLAIN` noise.
    pub fn adversarial_direct_ciphertext_attack(&self, probe_x: &[u8]) -> bool {
        let l = self.l_bits;
        let d_s = self.d_s;
        let n_fhe = self.n_fhe;
        let w_msg = self.w_msg();
        let m_p = self.m_p();
        let m_b = self.m_b();

        let mut p_cur = self.p_0.clone();
        for i in 0..l {
            p_cur = vec_mul_i32_mat(&p_cur, &self.k_steps[2 * i + (probe_x[i] as usize)], m_p, m_p);
        }
        let c_all = vec_mul_i32_mat(&p_cur, &self.k_f, m_p, w_msg * m_b);
        let c_one = &c_all[0..m_b];

        // Compute BGG+ encoding of `1 * t_j` for each secret FHE key slot j
        let last_col_start = (d_s - 1) * ELL;
        let mut c_one_t = vec![0u128; n_fhe * ELL];
        for j in 0..n_fhe {
            let w_idx = 1 + l + j;
            let b_tj = &self.b_full[w_idx * d_s * m_b..(w_idx + 1) * d_s * m_b];
            let c_tj = &c_all[w_idx * m_b..(w_idx + 1) * m_b];
            let g_inv_bt = gadget_decompose_mat(b_tj, d_s);
            let mut prod = mat_mul_u128_i8(c_one, &g_inv_bt, 1, m_b);
            for c in 0..m_b {
                prod[c] = add_q(prod[c], c_tj[c]);
            }
            c_one_t[j * ELL..(j + 1) * ELL]
                .copy_from_slice(&prod[last_col_start..last_col_start + ELL]);
        }

        // Attempt to isolate and decrypt wire a = 1 (secret column -R_sig[:, 0] || [1, 0..0])
        let u_mask = vec_mul_i32_mat(&p_cur, &self.k_g, m_p, W_OUT);
        let mut raw_decoded = [0i32; W_OUT];
        let mut unmasked_decoded = [0i32; W_OUT];

        let decode_slot = |v: u128| -> i32 {
            let slot = (add_q(v, HALF_DELTA) >> 113) as u32 % T_PLAIN;
            if slot >= T_PLAIN / 2 {
                (slot as i32) - (T_PLAIN as i32)
            } else {
                slot as i32
            }
        };

        for o in 0..W_OUT {
            let mut acc = 0u128;
            for j in 0..n_fhe {
                let ct_val = self.e_ct[(o * NUM_ACTIVE_WIRES + 1) * n_fhe + j] & Q_MASK;
                let digits = decompose_scalar_base16_signed(ct_val);
                for b in 0..ELL {
                    let dig = digits[b];
                    if dig != 0 {
                        let dig_q = (dig as i128 as u128) & Q_MASK;
                        acc = add_q(acc, mul_q(c_one_t[j * ELL + b], dig_q));
                    }
                }
            }
            raw_decoded[o] = decode_slot(acc);
            unmasked_decoded[o] = decode_slot(sub_q(acc, u_mask[o]));
        }

        let looks_like_trapdoor = |arr: &[i32; W_OUT]| -> bool {
            let head_ternary = arr[0..M_BAR_SIG].iter().all(|&v| v.abs() <= 1);
            let pivot_one = arr[M_BAR_SIG] == 1;
            let tail_zero = arr[M_BAR_SIG + 1..W_OUT].iter().all(|&v| v == 0);
            head_ternary && pivot_one && tail_zero
        };

        let raw_noise_spread = raw_decoded[M_BAR_SIG + 1..W_OUT]
            .iter()
            .map(|v| v.abs())
            .max()
            .unwrap_or(0);
        let unmasked_noise_spread = unmasked_decoded[M_BAR_SIG + 1..W_OUT]
            .iter()
            .map(|v| v.abs())
            .max()
            .unwrap_or(0);

        !looks_like_trapdoor(&raw_decoded)
            && !looks_like_trapdoor(&unmasked_decoded)
            && raw_noise_spread > 10
            && unmasked_noise_spread > 10
    }

    /// Writes `Obf(P)` to a self-contained binary `.dio` file (strictly public matrices only).
    pub fn write_to_file<P: AsRef<Path>>(&self, path: P) -> std::io::Result<usize> {
        if let Some(parent) = path.as_ref().parent() {
            if !parent.as_os_str().is_empty() {
                std::fs::create_dir_all(parent)?;
            }
        }
        let file = File::create(path)?;
        let mut w = BufWriter::new(file);
        let mut bytes = 0usize;

        let write_u32 = |w: &mut BufWriter<File>, v: u32, cnt: &mut usize| -> std::io::Result<()> {
            w.write_all(&v.to_le_bytes())?;
            *cnt += 4;
            Ok(())
        };
        let write_u128 = |w: &mut BufWriter<File>, v: u128, cnt: &mut usize| -> std::io::Result<()> {
            w.write_all(&v.to_le_bytes())?;
            *cnt += 16;
            Ok(())
        };

        // 64-byte header
        w.write_all(DIO_MAGIC)?;
        bytes += 8;
        write_u32(&mut w, self.l_bits as u32, &mut bytes)?;
        write_u32(&mut w, self.d_s as u32, &mut bytes)?;
        write_u32(&mut w, self.n_fhe as u32, &mut bytes)?;
        write_u32(&mut w, BASE_BITS as u32, &mut bytes)?;
        write_u32(&mut w, ELL as u32, &mut bytes)?;
        write_u32(&mut w, self.m_bar as u32, &mut bytes)?;
        write_u32(&mut w, T_PLAIN, &mut bytes)?;
        write_u32(&mut w, P_SIG, &mut bytes)?;
        write_u32(&mut w, K_SIG as u32, &mut bytes)?;
        write_u32(&mut w, M_BAR_SIG as u32, &mut bytes)?;
        write_u32(&mut w, R_CHAL as u32, &mut bytes)?;
        write_u32(&mut w, U_SMUDGE as u32, &mut bytes)?;
        write_u32(&mut w, W_OUT as u32, &mut bytes)?;
        write_u32(&mut w, 0u32, &mut bytes)?;

        for &v in &self.a_pub {
            write_u32(&mut w, v, &mut bytes)?;
        }
        for &v in &self.omega_prom {
            write_u32(&mut w, v, &mut bytes)?;
        }
        for &v in &self.e_ct {
            write_u128(&mut w, v, &mut bytes)?;
        }
        for &v in &self.p_0 {
            write_u128(&mut w, v, &mut bytes)?;
        }
        for k_mat in &self.k_steps {
            for &v in k_mat {
                w.write_all(&v.to_le_bytes())?;
                bytes += 4;
            }
        }
        for &v in &self.k_f {
            w.write_all(&v.to_le_bytes())?;
            bytes += 4;
        }
        for &v in &self.b_full {
            write_u128(&mut w, v, &mut bytes)?;
        }
        for &v in &self.k_g {
            w.write_all(&v.to_le_bytes())?;
            bytes += 4;
        }
        w.flush()?;
        Ok(bytes)
    }

    /// Reads a `.dio` artifact back from disk for independent Rust verification.
    pub fn read_from_file<P: AsRef<Path>>(path: P) -> std::io::Result<Self> {
        let file = File::open(path)?;
        let mut r = BufReader::new(file);

        let mut magic = [0u8; 8];
        r.read_exact(&mut magic)?;
        if &magic != DIO_MAGIC {
            return Err(std::io::Error::new(
                std::io::ErrorKind::InvalidData,
                "invalid DMND0001 magic",
            ));
        }

        let read_u32 = |r: &mut BufReader<File>| -> std::io::Result<u32> {
            let mut b = [0u8; 4];
            r.read_exact(&mut b)?;
            Ok(u32::from_le_bytes(b))
        };
        let read_i32 = |r: &mut BufReader<File>| -> std::io::Result<i32> {
            let mut b = [0u8; 4];
            r.read_exact(&mut b)?;
            Ok(i32::from_le_bytes(b))
        };
        let read_u128 = |r: &mut BufReader<File>| -> std::io::Result<u128> {
            let mut b = [0u8; 16];
            r.read_exact(&mut b)?;
            Ok(u128::from_le_bytes(b))
        };

        let l_bits = read_u32(&mut r)? as usize;
        let d_s = read_u32(&mut r)? as usize;
        let n_fhe = read_u32(&mut r)? as usize;
        let _base_bits = read_u32(&mut r)? as usize;
        let _ell = read_u32(&mut r)? as usize;
        let m_bar = read_u32(&mut r)? as usize;
        let _t_plain = read_u32(&mut r)?;
        let _p_sig = read_u32(&mut r)?;
        let _k_sig = read_u32(&mut r)?;
        let _m_bar_sig = read_u32(&mut r)?;
        let _r_chal = read_u32(&mut r)?;
        let _u_smudge = read_u32(&mut r)?;
        let _w_out = read_u32(&mut r)?;
        let _reserved = read_u32(&mut r)?;

        let w_msg = 1 + l_bits + n_fhe;
        let d_p = w_msg * d_s;
        let m_p = m_bar + d_p * ELL;
        let m_b = d_s * ELL;

        let mut a_pub = vec![0u32; K_SIG * W_OUT];
        for v in &mut a_pub {
            *v = read_u32(&mut r)?;
        }
        let mut omega_prom = vec![0u32; W_OUT * (1 + U_SMUDGE)];
        for v in &mut omega_prom {
            *v = read_u32(&mut r)?;
        }
        let mut e_ct = vec![0u128; W_OUT * NUM_ACTIVE_WIRES * n_fhe];
        for v in &mut e_ct {
            *v = read_u128(&mut r)?;
        }
        let mut p_0 = vec![0u128; m_p];
        for v in &mut p_0 {
            *v = read_u128(&mut r)?;
        }
        let mut k_steps = Vec::with_capacity(2 * l_bits);
        for _ in 0..(2 * l_bits) {
            let mut mat = vec![0i32; m_p * m_p];
            for v in &mut mat {
                *v = read_i32(&mut r)?;
            }
            k_steps.push(mat);
        }
        let mut k_f = vec![0i32; m_p * w_msg * m_b];
        for v in &mut k_f {
            *v = read_i32(&mut r)?;
        }
        let mut b_full = vec![0u128; w_msg * d_s * m_b];
        for v in &mut b_full {
            *v = read_u128(&mut r)?;
        }
        let mut k_g = vec![0i32; m_p * W_OUT];
        for v in &mut k_g {
            *v = read_i32(&mut r)?;
        }

        Ok(Self {
            l_bits,
            d_s,
            n_fhe,
            m_bar,
            a_pub,
            omega_prom,
            e_ct,
            p_0,
            k_steps,
            k_f,
            b_full,
            k_g,
        })
    }
}
