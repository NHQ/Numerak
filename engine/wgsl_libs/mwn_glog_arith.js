/**
 * Numerak Pure-Integer Base-Phi Golden Logarithm Arithmetic (Q12) — WGSL + Bit-Exact JS Mirror.
 *
 * Replaces O(25..30)-iteration Zeckendorf shifted-divisor loops and fixed-size LUTs with
 * scale-invariant Base-Phi gLog subtraction (`glog_q12(x) - glog_q12(d) -> gexp_q12`)
 * across the entire positive 32-bit integer range [1 .. 2^31 - 1]:
 *   - Uses Fibonacci anchor band F_23 = 28657, F_24 = 46368 (Binet error < 1e-10)
 *   - Applies Numerak's canonical 5/21 rational parabolic curvature on [F_k, F_{k+1})
 *   - Uses log_phi(2) * 4096 = 5900 (6.6 ppm exact) so power-of-2 octave shifts never overflow
 *   - Zero floating-point ops, zero hardware '/', zero hardware '%', zero value LUTs
 */

export const GLOG_Q12_TWO = 5900;     // round(log_phi(2) * 4096) = 5899.961
export const GLOG_Q12_256 = 47200;    // 8 * 5900 = glog_q12(256)
export const GLOG_Q12_4096 = 70800;   // 12 * 5900 = glog_q12(4096)

export const WGSL_MWN_GLOG_ARITH = /* wgsl */ `
// Pure-Integer Base-Phi Golden Logarithm (Q12 = 4096 units per phi step)
const GLOG_Q12_TWO: i32 = 5900;
const GLOG_Q12_256: i32 = 47200;
const GLOG_Q12_4096: i32 = 70800;

fn glog_q12(x: u32) -> i32 {
    if (x == 0u) { return -1000000; }
    let msb: u32 = 31u - countLeadingZeros(x);
    let xn: u32 = select(x >> (msb - 15u), x << (15u - msb), msb < 15u);
    var base_q: i32 = -1140;
    var u: u32 = 0u;
    if (xn < 46368u) {
        u = ((xn - 28657u) * 30313u) >> 17u;
    } else {
        base_q = 2956;
        u = ((xn - 46368u) * 18734u) >> 17u;
    }
    let parab: u32 = (u * (4096u - u)) >> 12u;
    let u_glog: u32 = u + ((parab * 975u) >> 12u);
    return i32(msb) * GLOG_Q12_TWO + base_q + i32(u_glog);
}

fn gexp_q12(q: i32) -> u32 {
    if (q < 0) { return 0u; }
    if (q == 0) { return 1u; }
    let qu: u32 = u32(q);
    var oct: u32 = (qu * 2844u) >> 24u;
    if ((oct + 1u) * 5900u <= qu) { oct += 1u; }
    if (oct * 5900u > qu) { oct -= 1u; }
    if (oct > 30u) { oct = 30u; }
    let rem: u32 = qu - oct * 5900u;
    var m: u32 = 32768u;
    if (rem < 4096u) {
        let parab: u32 = (rem * (4096u - rem)) >> 12u;
        let t_adj: u32 = rem - ((parab * 981u) >> 12u);
        m = 32768u + ((20252u * t_adj) >> 12u);
    } else {
        let w: u32 = rem - 4096u;
        let parab: u32 = (w * (4096u - w)) >> 12u;
        let t_adj: u32 = w - ((parab * 981u) >> 12u);
        m = 53020u + ((32768u * t_adj) >> 12u);
    }
    if (oct >= 15u) {
        return m << (oct - 15u);
    }
    return (m + (1u << (14u - oct))) >> (15u - oct);
}

fn glog_div_i32_pre(num: i32, glog_den: i32) -> i32 {
    if (num == 0) { return 0; }
    let neg = num < 0;
    let abs_n = select(u32(num), 0u - u32(num), neg);
    let mag = gexp_q12(glog_q12(abs_n) - glog_den);
    return select(i32(mag), -i32(mag), neg);
}

fn glog_div_shl_i32_pre(num: i32, shl_octaves: i32, glog_den: i32) -> i32 {
    if (num == 0) { return 0; }
    let neg = num < 0;
    let abs_n = select(u32(num), 0u - u32(num), neg);
    let mag = gexp_q12(glog_q12(abs_n) + shl_octaves * GLOG_Q12_TWO - glog_den);
    return select(i32(mag), -i32(mag), neg);
}

fn glog_div_i32(num: i32, den: i32) -> i32 {
    if (num == 0 || den == 0) { return 0; }
    let neg = (num < 0) != (den < 0);
    let abs_n = select(u32(num), 0u - u32(num), num < 0);
    let abs_d = select(u32(den), 0u - u32(den), den < 0);
    let mag = gexp_q12(glog_q12(abs_n) - glog_q12(abs_d));
    return select(i32(mag), -i32(mag), neg);
}

// LUT-free Base-Phi exponential decay: round(256 * phi^(-delta / tau)) for arbitrary delta, tau > 0
fn golden_exp_phi256_glog(delta: i32, tau: i32, glog_tau: i32) -> i32 {
    if (delta <= 0) { return 256; }
    let t = max(1, tau);
    if (t < 160000000 && delta >= t * 13) { return 0; }
    let decay_q12 = gexp_q12(glog_q12(u32(delta)) + GLOG_Q12_4096 - glog_tau);
    if (decay_q12 >= u32(GLOG_Q12_256)) { return 0; }
    return min(256, i32(gexp_q12(GLOG_Q12_256 - i32(decay_q12))));
}

// Precompute uniform Base-Phi reciprocal scaling parameters for golden_exp_phi256_fast.
// Zero hardware '/', zero LUTs, valid for arbitrary tau in [1 .. 2^27].
// Returns vec4<u32>(tau_limit, inv_tau, pre_sh, post_sh).
fn golden_exp_phi256_prep(tau: i32) -> vec4<u32> {
    let tu: u32 = u32(max(1, tau));
    let msb: u32 = 31u - countLeadingZeros(tu);
    let glog_t: i32 = glog_q12(tu);
    let inv_tau: u32 = gexp_q12(i32(msb + 16u) * GLOG_Q12_TWO - glog_t);
    let pre_sh: u32 = select(0u, msb - 10u, msb > 10u);
    let post_sh: u32 = (msb + 4u) - pre_sh;
    let tau_limit: u32 = select(2147483647u, tu * 12u, tu < 170000000u);
    return vec4<u32>(tau_limit, inv_tau, pre_sh, post_sh);
}

// Fast LUT-free Base-Phi exponential decay using precomputed Base-Phi reciprocal scaling (1 mul + 1 gexp).
fn golden_exp_phi256_fast(delta: i32, prep: vec4<u32>) -> i32 {
    if (delta <= 0) { return 256; }
    let du: u32 = u32(delta);
    if (du >= prep.x) { return 0; }
    let decay_q12: u32 = ((du >> prep.z) * prep.y) >> prep.w;
    if (decay_q12 >= u32(GLOG_Q12_256)) { return 0; }
    return min(256, i32(gexp_q12(GLOG_Q12_256 - i32(decay_q12))));
}
`;

export function glogQ12JS(xIn) {
    const x = xIn >>> 0;
    if (x === 0) return -1000000;
    const msb = 31 - Math.clz32(x);
    const xn = msb < 15 ? ((x << (15 - msb)) >>> 0) : ((x >>> (msb - 15)) >>> 0);
    let baseQ = -1140;
    let u = 0;
    if (xn < 46368) {
        u = Math.imul(xn - 28657, 30313) >>> 17;
    } else {
        baseQ = 2956;
        u = Math.imul(xn - 46368, 18734) >>> 17;
    }
    const parab = Math.imul(u, 4096 - u) >>> 12;
    const uGlog = (u + (Math.imul(parab, 975) >>> 12)) >>> 0;
    return (msb * GLOG_Q12_TWO + baseQ + uGlog) | 0;
}

export function gexpQ12JS(qIn) {
    const q = qIn | 0;
    if (q < 0) return 0;
    if (q === 0) return 1;
    const qu = q >>> 0;
    let oct = Math.imul(qu, 2844) >>> 24;
    if (((oct + 1) * 5900) <= qu) oct++;
    if ((oct * 5900) > qu) oct--;
    if (oct > 30) oct = 30;
    const rem = (qu - oct * 5900) >>> 0;
    let m = 32768;
    if (rem < 4096) {
        const parab = Math.imul(rem, 4096 - rem) >>> 12;
        const tAdj = (rem - (Math.imul(parab, 981) >>> 12)) >>> 0;
        m = (32768 + (Math.imul(20252, tAdj) >>> 12)) >>> 0;
    } else {
        const w = (rem - 4096) >>> 0;
        const parab = Math.imul(w, 4096 - w) >>> 12;
        const tAdj = (w - (Math.imul(parab, 981) >>> 12)) >>> 0;
        m = (53020 + (Math.imul(32768, tAdj) >>> 12)) >>> 0;
    }
    if (oct >= 15) return (m << (oct - 15)) >>> 0;
    return ((m + (1 << (14 - oct))) >>> (15 - oct)) >>> 0;
}

export function glogDivI32PreJS(numIn, glogDen) {
    const num = numIn | 0;
    if (num === 0) return 0;
    const neg = num < 0;
    const absN = (neg ? -num : num) >>> 0;
    const mag = gexpQ12JS(glogQ12JS(absN) - (glogDen | 0));
    return (neg ? -(mag | 0) : (mag | 0)) | 0;
}

export function glogDivShlI32PreJS(numIn, shlOctaves, glogDen) {
    const num = numIn | 0;
    if (num === 0) return 0;
    const neg = num < 0;
    const absN = (neg ? -num : num) >>> 0;
    const mag = gexpQ12JS(glogQ12JS(absN) + Math.imul(shlOctaves | 0, GLOG_Q12_TWO) - (glogDen | 0));
    return (neg ? -(mag | 0) : (mag | 0)) | 0;
}

export function glogDivI32JS(numIn, denIn) {
    const num = numIn | 0;
    const den = denIn | 0;
    if (num === 0 || den === 0) return 0;
    const neg = (num < 0) !== (den < 0);
    const absN = (num < 0 ? -num : num) >>> 0;
    const absD = (den < 0 ? -den : den) >>> 0;
    const mag = gexpQ12JS(glogQ12JS(absN) - glogQ12JS(absD));
    return (neg ? -(mag | 0) : (mag | 0)) | 0;
}

export function goldenExpPhi256GlogJS(deltaIn, tauIn, glogTau) {
    const delta = deltaIn | 0;
    if (delta <= 0) return 256;
    const t = Math.max(1, tauIn | 0);
    if (t < 160000000 && delta >= t * 13) return 0;
    const decayQ12 = gexpQ12JS(glogQ12JS(delta >>> 0) + GLOG_Q12_4096 - (glogTau | 0));
    if (decayQ12 >= GLOG_Q12_256) return 0;
    return Math.min(256, gexpQ12JS(GLOG_Q12_256 - (decayQ12 | 0)) | 0);
}

export function goldenExpPhi256PrepJS(tauIn) {
    const tu = Math.max(1, tauIn | 0) >>> 0;
    const msb = (31 - Math.clz32(tu)) >>> 0;
    const glogT = glogQ12JS(tu);
    const invTau = gexpQ12JS(((msb + 16) * GLOG_Q12_TWO - glogT) | 0);
    const preSh = msb > 10 ? (msb - 10) : 0;
    const postSh = (msb + 4) - preSh;
    const tauLimit = tu < 170000000 ? ((tu * 12) >>> 0) : 2147483647;
    return { tauLimit, invTau, preSh, postSh };
}

export function goldenExpPhi256FastJS(deltaIn, prep) {
    const delta = deltaIn | 0;
    if (delta <= 0) return 256;
    const du = delta >>> 0;
    if (du >= prep.tauLimit) return 0;
    const decayQ12 = (Math.imul(du >>> prep.preSh, prep.invTau) >>> prep.postSh) >>> 0;
    if (decayQ12 >= GLOG_Q12_256) return 0;
    return Math.min(256, gexpQ12JS(GLOG_Q12_256 - (decayQ12 | 0)) | 0);
}
