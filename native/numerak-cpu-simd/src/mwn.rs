//! Pure-integer `core::simd` Multi-Word Number (MWN `LIMB_COUNT x u32`) SoA Batch Arithmetic.
//!
//! Operates on `LANES` independent arbitrary-precision `L`-limb unsigned integers simultaneously
//! in Structure-of-Arrays (SoA) layout (zero floats, zero branches, widening `u32 x u32 -> u64`),
//! including branchless CIOS Montgomery modular multiplication matching Numerak Core `0-ULP`.

use core::simd::cmp::SimdPartialOrd;
use core::simd::num::SimdUint;
use core::simd::{LaneCount, Simd, SupportedLaneCount};

/// Computes `-m[0]^(-1) mod 2^32` via Newton-Raphson Hensel lifting (5 iterations, exact for any odd `m0`).
#[inline(always)]
pub const fn compute_mont_n0_inv(m0: u32) -> u32 {
    let mut inv = 1u32;
    inv = inv.wrapping_mul(2u32.wrapping_sub(m0.wrapping_mul(inv)));
    inv = inv.wrapping_mul(2u32.wrapping_sub(m0.wrapping_mul(inv)));
    inv = inv.wrapping_mul(2u32.wrapping_sub(m0.wrapping_mul(inv)));
    inv = inv.wrapping_mul(2u32.wrapping_sub(m0.wrapping_mul(inv)));
    inv = inv.wrapping_mul(2u32.wrapping_sub(m0.wrapping_mul(inv)));
    inv.wrapping_neg()
}

/// Batch `L`-limb addition across `batch_count` MWN numbers stored in standard AoS layout
/// (`a[idx * L + limb]`, `b[idx * L + limb]`, `out[idx * L + limb]`).
/// Transposes `LANES` numbers on the fly into SIMD registers, adds branchlessly, and stores back.
pub fn mwn_add_batch_simd<const LANES: usize>(
    a: &[u32],
    b: &[u32],
    out: &mut [u32],
    limb_count: usize,
    batch_count: usize,
) where
    LaneCount<LANES>: SupportedLaneCount,
{
    let mut idx = 0usize;
    while idx + LANES <= batch_count {
        let mut carry = Simd::<u64, LANES>::splat(0);
        for l in 0..limb_count {
            let mut aa = [0u32; LANES];
            let mut ba = [0u32; LANES];
            for k in 0..LANES {
                aa[k] = a[(idx + k) * limb_count + l];
                ba[k] = b[(idx + k) * limb_count + l];
            }
            let va: Simd<u64, LANES> = Simd::from_array(aa).cast();
            let vb: Simd<u64, LANES> = Simd::from_array(ba).cast();
            let sum = va + vb + carry;
            let lo = (sum & Simd::splat(0xFFFF_FFFF)).cast::<u32>().to_array();
            carry = sum >> Simd::splat(32);
            for k in 0..LANES {
                out[(idx + k) * limb_count + l] = lo[k];
            }
        }
        idx += LANES;
    }
    while idx < batch_count {
        let mut carry = 0u64;
        for l in 0..limb_count {
            let s = (a[idx * limb_count + l] as u64) + (b[idx * limb_count + l] as u64) + carry;
            out[idx * limb_count + l] = s as u32;
            carry = s >> 32;
        }
        idx += 1;
    }
}

/// Exact widening `L`-limb x `L`-limb -> `2L`-limb schoolbook multiplication across `LANES` MWN integers.
pub fn mwn_mul_batch_simd<const LANES: usize>(
    a: &[u32],
    b: &[u32],
    out: &mut [u32],
    limb_count: usize,
    batch_count: usize,
) where
    LaneCount<LANES>: SupportedLaneCount,
{
    let out_limbs = limb_count * 2;
    assert!(limb_count <= 32, "mwn_mul_batch_simd supports up to 32 limbs (1024-bit)");
    let mut idx = 0usize;
    while idx + LANES <= batch_count {
        let mut t = [Simd::<u32, LANES>::splat(0); 64];
        let mut a_soa = [Simd::<u32, LANES>::splat(0); 32];
        let mut b_soa = [Simd::<u32, LANES>::splat(0); 32];
        for l in 0..limb_count {
            let mut aa = [0u32; LANES];
            let mut ba = [0u32; LANES];
            for k in 0..LANES {
                aa[k] = a[(idx + k) * limb_count + l];
                ba[k] = b[(idx + k) * limb_count + l];
            }
            a_soa[l] = Simd::from_array(aa);
            b_soa[l] = Simd::from_array(ba);
        }

        for i in 0..limb_count {
            let ai: Simd<u64, LANES> = a_soa[i].cast();
            let mut carry = Simd::<u64, LANES>::splat(0);
            for j in 0..limb_count {
                let bj: Simd<u64, LANES> = b_soa[j].cast();
                let cur: Simd<u64, LANES> = t[i + j].cast();
                let prod = cur + ai * bj + carry;
                t[i + j] = (prod & Simd::splat(0xFFFF_FFFF)).cast();
                carry = prod >> Simd::splat(32);
            }
            t[i + limb_count] = carry.cast();
        }

        for l in 0..out_limbs {
            let arr = t[l].to_array();
            for k in 0..LANES {
                out[(idx + k) * out_limbs + l] = arr[k];
            }
        }
        idx += LANES;
    }

    while idx < batch_count {
        let mut t = [0u32; 64];
        for i in 0..limb_count {
            let ai = a[idx * limb_count + i] as u64;
            let mut carry = 0u64;
            for j in 0..limb_count {
                let prod = (t[i + j] as u64) + ai * (b[idx * limb_count + j] as u64) + carry;
                t[i + j] = prod as u32;
                carry = prod >> 32;
            }
            t[i + limb_count] = carry as u32;
        }
        out[idx * out_limbs..idx * out_limbs + out_limbs].copy_from_slice(&t[..out_limbs]);
        idx += 1;
    }
}

/// Branchless CIOS Montgomery modular multiplication `a * b * R^(-1) mod m` (`R = 2^(32 * L)`)
/// across `LANES` independent `L`-limb integers simultaneously (`L <= 24`, up to 768-bit moduli
/// such as 218-bit `L_313`, 256-bit `secp256k1`, and 600-bit `L_863`).
pub fn mwn_mont_mul_cios_batch_simd<const LANES: usize>(
    a: &[u32],
    b: &[u32],
    modulus: &[u32],
    out: &mut [u32],
    limb_count: usize,
    batch_count: usize,
) where
    LaneCount<LANES>: SupportedLaneCount,
{
    assert!(limb_count >= 1 && limb_count <= 24);
    assert!((modulus[0] & 1) == 1, "CIOS Montgomery requires an odd modulus");
    let n0_inv = compute_mont_n0_inv(modulus[0]);
    let n0_inv_vec = Simd::<u32, LANES>::splat(n0_inv);
    let mask32 = Simd::<u64, LANES>::splat(0xFFFF_FFFF);

    let mut m_vec = [Simd::<u64, LANES>::splat(0); 24];
    let mut m_u32 = [Simd::<u32, LANES>::splat(0); 24];
    for l in 0..limb_count {
        m_vec[l] = Simd::splat(modulus[l] as u64);
        m_u32[l] = Simd::splat(modulus[l]);
    }

    let mut idx = 0usize;
    while idx + LANES <= batch_count {
        let mut a_soa = [Simd::<u64, LANES>::splat(0); 24];
        let mut b_soa = [Simd::<u64, LANES>::splat(0); 24];
        for l in 0..limb_count {
            let mut aa = [0u32; LANES];
            let mut ba = [0u32; LANES];
            for k in 0..LANES {
                aa[k] = a[(idx + k) * limb_count + l];
                ba[k] = b[(idx + k) * limb_count + l];
            }
            a_soa[l] = Simd::from_array(aa).cast();
            b_soa[l] = Simd::from_array(ba).cast();
        }

        let mut t = [Simd::<u64, LANES>::splat(0); 26];

        for i in 0..limb_count {
            // 1. Multiply-accumulate t += a[i] * b
            let ai = a_soa[i];
            let mut carry = Simd::<u64, LANES>::splat(0);
            for j in 0..limb_count {
                let s = t[j] + ai * b_soa[j] + carry;
                t[j] = s & mask32;
                carry = s >> Simd::splat(32);
            }
            let s_hi = t[limb_count] + carry;
            t[limb_count] = s_hi & mask32;
            t[limb_count + 1] = s_hi >> Simd::splat(32);

            // 2. Montgomery reduction step: u = (t[0] * n0_inv) mod 2^32
            let u_u32: Simd<u32, LANES> = t[0].cast::<u32>() * n0_inv_vec;
            let u: Simd<u64, LANES> = u_u32.cast();
            let s0 = t[0] + u * m_vec[0];
            let mut c = s0 >> Simd::splat(32);
            for j in 1..limb_count {
                let sj = t[j] + u * m_vec[j] + c;
                t[j - 1] = sj & mask32;
                c = sj >> Simd::splat(32);
            }
            let s_top = t[limb_count] + c;
            t[limb_count - 1] = s_top & mask32;
            t[limb_count] = t[limb_count + 1] + (s_top >> Simd::splat(32));
        }

        // 3. Branchless final conditional subtraction: if t >= m then t - m else t
        let mut diff = [Simd::<u32, LANES>::splat(0); 24];
        let mut borrow = Simd::<u64, LANES>::splat(0);
        for l in 0..limb_count {
            let sub_rhs = m_vec[l] + borrow;
            let under = t[l].simd_lt(sub_rhs);
            let res_l = under.select((t[l] + Simd::splat(1u64 << 32)) - sub_rhs, t[l] - sub_rhs);
            diff[l] = res_l.cast();
            borrow = under.select(Simd::splat(1), Simd::splat(0));
        }
        // Final carry `t[limb_count]` cancels borrow; select diff iff `t[limb_count] >= borrow`
        let do_sub = t[limb_count].simd_ge(borrow);
        let do_sub32 = do_sub.cast::<i32>();
        for l in 0..limb_count {
            let tl32: Simd<u32, LANES> = t[l].cast();
            let final_l = do_sub32.select(diff[l], tl32).to_array();
            for k in 0..LANES {
                out[(idx + k) * limb_count + l] = final_l[k];
            }
        }
        idx += LANES;
    }

    // Scalar tail for remaining < LANES items
    while idx < batch_count {
        let mut t = [0u64; 26];
        for i in 0..limb_count {
            let ai = a[idx * limb_count + i] as u64;
            let mut carry = 0u64;
            for j in 0..limb_count {
                let s = t[j] + ai * (b[idx * limb_count + j] as u64) + carry;
                t[j] = s & 0xFFFF_FFFF;
                carry = s >> 32;
            }
            let s_hi = t[limb_count] + carry;
            t[limb_count] = s_hi & 0xFFFF_FFFF;
            t[limb_count + 1] = s_hi >> 32;

            let u = ((t[0] as u32).wrapping_mul(n0_inv)) as u64;
            let mut c = (t[0] + u * (modulus[0] as u64)) >> 32;
            for j in 1..limb_count {
                let sj = t[j] + u * (modulus[j] as u64) + c;
                t[j - 1] = sj & 0xFFFF_FFFF;
                c = sj >> 32;
            }
            let s_top = t[limb_count] + c;
            t[limb_count - 1] = s_top & 0xFFFF_FFFF;
            t[limb_count] = t[limb_count + 1] + (s_top >> 32);
        }
        let mut diff = [0u32; 24];
        let mut borrow = 0u64;
        for l in 0..limb_count {
            let rhs = (modulus[l] as u64) + borrow;
            if t[l] < rhs {
                diff[l] = ((t[l] + (1u64 << 32)) - rhs) as u32;
                borrow = 1;
            } else {
                diff[l] = (t[l] - rhs) as u32;
                borrow = 0;
            }
        }
        let do_sub = t[limb_count] >= borrow;
        for l in 0..limb_count {
            out[idx * limb_count + l] = if do_sub { diff[l] } else { t[l] as u32 };
        }
        idx += 1;
    }
}
