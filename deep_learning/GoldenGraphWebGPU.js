/**
 * GoldenGraphWebGPU: General Pure-Integer WebGPU Message-Passing Graph Network (Golden GNN)
 *
 * 100% pure-integer (`i32` / `u32`, zero `f32`) training and batched inference directly on WebGPU
 * using Dirty Dorf Fibonacci-ordinal weights (`mwn_golden_divrem_i32` + `reshape_dirty_cell`).
 *
 * Completely domain-agnostic & readout-agnostic (zero MNIST / Golay-24 coupling):
 *   - Accepts ANY graph `(numNodes, edgesType0, edgesType1)` with up to 32 binary features/node.
 *   - Runs T residual message-passing hops (either distinct per-hop weights OR weight-tied
 *     recurrent pondering weights via `weightTied: true`) aggregating type-0 neighbors,
 *     type-1 neighbors, and global graph context.
 *   - Emits BOTH:
 *       1. Per-Node Action Policy Logits `polLogits[0..N]` (every node + global/pass action)
 *          trained via pure-integer legal-action multi-class margin hinge loss.
 *       2. Global Signed Value + Margin `valPred` (via dual avg + max graph pooling)
 *          trained via pure-integer signed score + win/loss margin loss.
 */

import { FIB_I32 } from './GoldenBoltzmann.js';
import { WGSL_MWN_GOLDEN_ARITH } from '../engine/wgsl_libs/mwn_golden_arith.js';
import {
    WGSL_MWN_GLOG_ARITH,
    glogDivI32PreJS,
    GLOG_Q12_TWO
} from '../engine/wgsl_libs/mwn_glog_arith.js';

export const DEFAULT_GNN_CONFIG = {
    hiddenDim: 64,         // Channel width D (fixed 64 to align with @workgroup_size(64))
    numHops: 4,            // Message-passing pondering hops (1..8)
    weightTied: false,     // true = shared recurrent pondering weights across all hops
    numNodeFeatures: 16,   // Binary node feature count F_in (<= 32)
    dirtySlots: 8,         // 2..16 Fibonacci limbs per Dirty Dorf cell
    maxWeightOrd: 10,      // Max Fibonacci ordinal (F_10 = 55; up to 8*55 = 440)
    batchSize: 64,
    polMargin: 233,        // F_13 = 233 legal-move ranking margin
    valWeight: 2,          // Relative integer multiplier on value gradient
    gradDivHeadOrd: 15,    // F_15 = 610 head update divisor
    gradDivMpOrd: 16,      // F_16 = 987 message-passing update divisor
    gradDivInOrd: 15,      // F_15 = 610 input encoder update divisor
    stepCapHead: 3,        // Max Dirty Dorf step ordinal on heads
    stepCapMp: 3,          // Max Dirty Dorf step ordinal on MP hops
    stepCapIn: 3,          // Max Dirty Dorf step ordinal on encoder
    mulMode: 'i32_mac',    // 'i32_mac' | 'gloat16_uniform' (Pure-Golden GLOAT16_UNIFORM_252 scaling)
    seed: 1597
};

const PARAMS_WORDS = 37;
const PARAMS_SLOT_BYTES = 256; // WebGPU minUniformBufferOffsetAlignment

const WGSL_GNN_COMMON = /* wgsl */ `
${WGSL_MWN_GOLDEN_ARITH}
${WGSL_MWN_GLOG_ARITH}

var<private> FIB_TBL: array<i32, 35> = array<i32, 35>(
  0, 1, 1, 2, 3, 5, 8, 13, 21, 34, 55, 89, 144, 233, 377, 610, 987, 1597,
  2584, 4181, 6765, 10946, 17711, 28657, 46368, 75025, 121393, 196418,
  317811, 514229, 832040, 1346269, 2178309, 3524578, 5702887
);

fn fib_at(k: i32) -> i32 {
  return FIB_TBL[u32(clamp(k, 0, 34))];
}

fn fib_ord_floor(abs_v: i32) -> i32 {
  if (abs_v <= 0) { return 0; }
  var lo: i32 = 2;
  var hi: i32 = 30;
  loop {
    if (lo >= hi) { break; }
    let mid = (lo + hi + 1) >> 1u;
    if (FIB_TBL[u32(mid)] <= abs_v) { lo = mid; } else { hi = mid - 1; }
  }
  return lo;
}

fn get_slot(c: vec4<u32>, j: u32) -> u32 {
  let w = select(select(select(c.x, c.y, j >= 4u), c.z, j >= 8u), c.w, j >= 12u);
  return (w >> ((j & 3u) * 5u)) & 31u;
}

fn set_slot(c: ptr<function, vec4<u32>>, j: u32, val: u32) {
  let sh = (j & 3u) * 5u;
  let mask = ~(31u << sh);
  let v = (val & 31u) << sh;
  let wi = j >> 2u;
  if (wi == 0u) { (*c).x = ((*c).x & mask) | v; }
  else if (wi == 1u) { (*c).y = ((*c).y & mask) | v; }
  else if (wi == 2u) { (*c).z = ((*c).z & mask) | v; }
  else { (*c).w = ((*c).w & mask) | v; }
}

fn finalize_dirty_cell(c_in: vec4<u32>, sign_val: i32, slots: u32) -> vec4<u32> {
  if (sign_val == 0) { return vec4<u32>(0u); }
  var any_nz = false;
  for (var j: u32 = 0u; j < slots; j++) {
    if (get_slot(c_in, j) >= 2u) { any_nz = true; break; }
  }
  if (!any_nz) { return vec4<u32>(0u); }
  var c = c_in;
  let sc: u32 = select(2u, 1u, sign_val > 0);
  c.x = (c.x & 0x000FFFFFu) | (sc << 20u);
  return c;
}

fn eval_dirty_cell(c: vec4<u32>, max_slots: u32) -> i32 {
  let sc = (c.x >> 20u) & 3u;
  if (sc == 0u) { return 0; }
  let slots = clamp(max_slots, 2u, 16u);
  var mag: i32 = 0;
  for (var j: u32 = 0u; j < slots; j++) {
    let o = get_slot(c, j);
    if (o >= 2u) { mag += FIB_TBL[o]; }
  }
  return select(mag, -mag, sc == 2u);
}

fn pack_dirty_magnitude(sign_val: i32, mag_in: i32, max_ord: i32, max_slots: u32) -> vec4<u32> {
  let m_ord = clamp(max_ord, 6, 28);
  var rem = min(mag_in, FIB_TBL[u32(m_ord)]);
  if (rem <= 0 || sign_val == 0) { return vec4<u32>(0u); }
  var c = vec4<u32>(0u);
  let slots = clamp(max_slots, 2u, 16u);
  var slot: u32 = 0u;
  for (var k: i32 = m_ord; k >= 2; k--) {
    if (slot >= slots) { break; }
    let fv = FIB_TBL[u32(k)];
    if (fv <= rem) {
      set_slot(&c, slot, u32(k));
      rem -= fv;
      slot++;
    }
  }
  return finalize_dirty_cell(c, sign_val, slots);
}

fn reshape_dirty_cell(cell_in: vec4<u32>, dir: i32, step_ord_in: i32, max_ord: i32, max_slots: u32) -> vec4<u32> {
  let slots = clamp(max_slots, 2u, 16u);
  let m_ord = clamp(max_ord, 6, 28);
  let step_ord = clamp(step_ord_in, 2, max(2, m_ord - 2));
  let sc = (cell_in.x >> 20u) & 3u;
  let s: i32 = select(select(0, -1, sc == 2u), 1, sc == 1u);

  if (s == 0) {
    var fresh = vec4<u32>(0u);
    set_slot(&fresh, 0u, u32(step_ord));
    return finalize_dirty_cell(fresh, dir, slots);
  }

  var c = cell_in;
  if (s == dir) {
    let ideal_leaf = u32(step_ord + 1);
    for (var j: u32 = 0u; j < slots; j++) {
      let oj = get_slot(c, j);
      if (oj == ideal_leaf && i32(oj) + 1 <= m_ord) {
        set_slot(&c, j, oj + 1u);
        return finalize_dirty_cell(c, s, slots);
      }
    }
    var empty_idx: i32 = -1;
    for (var j: u32 = 0u; j < slots; j++) {
      if (get_slot(c, j) == 0u) { empty_idx = i32(j); break; }
    }
    if (empty_idx >= 0) {
      for (var j: u32 = 0u; j < slots; j++) {
        let r = i32(get_slot(c, j));
        if (r >= step_ord + 2 && r >= 4) {
          set_slot(&c, j, u32(r - 1));
          set_slot(&c, u32(empty_idx), u32(r - 2));
          if (u32(r - 2) == ideal_leaf && (r - 1) <= m_ord) {
            set_slot(&c, u32(empty_idx), u32(r - 1));
            return finalize_dirty_cell(c, s, slots);
          }
          break;
        }
      }
      for (var j: u32 = 0u; j < slots; j++) {
        if (get_slot(c, j) == 0u) {
          set_slot(&c, j, u32(step_ord));
          return finalize_dirty_cell(c, s, slots);
        }
      }
    }
    for (var i: u32 = 0u; i < slots; i++) {
      let ri = get_slot(c, i);
      if (ri < 2u || i32(ri) + 2 > m_ord) { continue; }
      for (var j: u32 = i + 1u; j < slots; j++) {
        let rj = get_slot(c, j);
        if (rj == ri + 1u) {
          set_slot(&c, i, ri + 2u);
          set_slot(&c, j, u32(step_ord));
          return finalize_dirty_cell(c, s, slots);
        }
      }
    }
    let cur_mag = abs(eval_dirty_cell(cell_in, slots));
    return pack_dirty_magnitude(s, cur_mag + FIB_TBL[u32(step_ord)], m_ord, slots);
  } else {
    let ideal_leaf = u32(step_ord + 2);
    for (var j: u32 = 0u; j < slots; j++) {
      let oj = get_slot(c, j);
      if (oj == ideal_leaf && oj >= 3u) {
        set_slot(&c, j, oj - 1u);
        return finalize_dirty_cell(c, s, slots);
      }
      if (oj == u32(step_ord)) {
        set_slot(&c, j, 0u);
        return finalize_dirty_cell(c, s, slots);
      }
    }
    let cur_mag = abs(eval_dirty_cell(cell_in, slots));
    let step_v = FIB_TBL[u32(step_ord)];
    if (cur_mag > step_v) {
      return pack_dirty_magnitude(s, cur_mag - step_v, m_ord, slots);
    } else if (cur_mag == step_v) {
      return vec4<u32>(0u);
    } else {
      return pack_dirty_magnitude(-s, step_v - cur_mag, m_ord, slots);
    }
  }
}

struct GnnParams {
  N: u32,
  F_in: u32,
  D: u32,
  num_hops: u32,
  weight_tied: u32,
  batch_size: u32,
  batch_offset: u32,
  ds_count: u32,
  epoch: u32,
  eval_mode: u32,
  cur_hop: u32,
  pol_margin: i32,
  val_weight: i32,
  dirty_slots: u32,
  max_weight_ord: i32,
  div_head: i32,
  div_mp: i32,
  div_in: i32,
  cap_head: i32,
  cap_mp: i32,
  cap_in: i32,
  // Weight offsets (in cells)
  off_w_in: u32,
  off_b_in: u32,
  off_w_mp: u32,
  mp_stride: u32,
  off_w_pol: u32,
  off_b_pol: u32,
  off_w_pass: u32,
  off_b_pass: u32,
  off_w_val_avg: u32,
  off_w_val_max: u32,
  off_b_val: u32,
  // Activation buffer offsets (in i32 words)
  off_h: u32,       // [(HOPS+1) * B * N * D]
  off_dpre: u32,    // [HOPS * B * N * D]
  off_pool: u32,    // [B * 2 * D] (mg + mx or g_mg)
  off_rest: u32,    // packed: pol_logits, val_pred, g_pol, g_val, gh, g_delta
  mul_mode: u32     // 0u = i32_mac, 2u = gloat16_uniform (GLOAT16_UNIFORM_252 glog scaling)
};

@group(0) @binding(0) var<uniform> P: GnnParams;
@group(0) @binding(1) var<storage, read> topo: array<u32>;
@group(0) @binding(2) var<storage, read> ds_buf: array<u32>;
@group(0) @binding(3) var<storage, read_write> w_packed: array<vec4<u32>>;
@group(0) @binding(4) var<storage, read_write> w_val: array<i32>;
@group(0) @binding(5) var<storage, read_write> rem_buf: array<i32>;
@group(0) @binding(6) var<storage, read_write> act_buf: array<i32>;

fn scale_accum(acc: i32, sh_bits: u32) -> i32 {
  if (acc == 0) { return 0; }
  if (P.mul_mode == 2u) {
    return glog_div_i32_pre(acc, i32(sh_bits) * GLOG_Q12_TWO);
  }
  return acc >> sh_bits;
}

// Topology layout inside topo[]:
//   0: off_e0_off, 1: off_e0_dst, 2: off_e1_off, 3: off_e1_dst,
//   4: off_re0_off, 5: off_re0_dst, 6: off_re1_off, 7: off_re1_dst
// Dataset layout per sample (sample_stride = N + 14 words, supports N <= 383):
//   0..N-1     : featMask[u]
//   N..N+11    : legalWords[0..11] (384-bit legal action mask: bit u = node u, bit N = pass)
//   N+12       : bestMove (0..N, or 0xFFFFFFFFu if unlabeled)
//   N+13       : bitcast<u32>(valTarget)

fn sample_idx_perm(s: u32) -> u32 {
  if (P.eval_mode != 0u) {
    return P.batch_offset + s;
  }
  let idx = P.batch_offset + s;
  // Prime Golden coprime strides guarantee 100% bijection over training splits
  let p_step = select(select(1597u, 28657u, (P.epoch % 3u) == 1u), 7919u, (P.epoch % 3u) == 2u);
  return (idx * p_step + P.epoch * 987u) % max(1u, P.ds_count);
}

fn ds_sample_base(samp_idx: u32) -> u32 {
  return samp_idx * (P.N + 14u);
}

fn ds_is_legal(sb: u32, m: u32) -> bool {
  let w_i = m >> 5u;
  if (w_i >= 12u) { return false; }
  return ((ds_buf[sb + P.N + w_i] >> (m & 31u)) & 1u) != 0u;
}

fn hop_w_base(hop_zero: u32) -> u32 {
  let layer = select(hop_zero, 0u, P.weight_tied != 0u);
  return P.off_w_mp + layer * P.mp_stride;
}

// Tail offsets inside act_buf starting at P.off_rest
fn off_pol_logits() -> u32 { return P.off_rest; }
fn off_val_pred() -> u32   { return P.off_rest + P.batch_size * (P.N + 1u); }
fn off_g_pol() -> u32      { return off_val_pred() + P.batch_size; }
fn off_g_val() -> u32      { return off_g_pol() + P.batch_size * (P.N + 1u); }
fn off_argmax() -> u32     { return off_g_val() + P.batch_size; }
fn off_gh() -> u32         { return off_argmax() + P.batch_size * P.D; }
fn off_g_delta() -> u32    { return off_gh() + (P.num_hops + 1u) * P.batch_size * P.N * P.D; }

fn h_idx(hop: u32, s: u32, u: u32, d: u32) -> u32 {
  return P.off_h + (((hop * P.batch_size + s) * P.N + u) * P.D + d);
}

fn dpre_idx(hop_zero: u32, s: u32, u: u32, d: u32) -> u32 {
  return P.off_dpre + (((hop_zero * P.batch_size + s) * P.N + u) * P.D + d);
}

fn gh_idx(hop: u32, s: u32, u: u32, d: u32) -> u32 {
  return off_gh() + (((hop * P.batch_size + s) * P.N + u) * P.D + d);
}

fn gdelta_idx(hop_zero: u32, s: u32, u: u32, d: u32) -> u32 {
  return off_g_delta() + (((hop_zero * P.batch_size + s) * P.N + u) * P.D + d);
}

fn apply_dirty_update(w_idx: u32, acc: i32, div_v: i32, cap_ord: i32) {
  if (acc == 0) { return; }
  let rem = rem_buf[w_idx] + acc;
  let qr = mwn_golden_divrem_i32(rem, max(1, div_v));
  let q = qr.x;
  if (q != 0) {
    rem_buf[w_idx] = qr.y;
    let step_ord = clamp(fib_ord_floor(abs(q)), 2, cap_ord);
    let dir = select(-1, 1, q > 0);
    let np = reshape_dirty_cell(w_packed[w_idx], dir, step_ord, P.max_weight_ord, P.dirty_slots);
    w_packed[w_idx] = np;
    w_val[w_idx] = eval_dirty_cell(np, P.dirty_slots);
  } else {
    rem_buf[w_idx] = rem;
  }
}
`;

// PASS 1: Node Encoder (t = 0)
const WGSL_GNN_FWD_ENC = /* wgsl */ `
${WGSL_GNN_COMMON}

@compute @workgroup_size(64)
fn gnn_fwd_enc(@builtin(workgroup_id) wid: vec3<u32>, @builtin(local_invocation_id) lid: vec3<u32>) {
  let s = wid.x;
  let u = wid.y;
  let d = lid.x;
  if (s >= P.batch_size || u >= P.N || d >= P.D) { return; }

  let samp = sample_idx_perm(s);
  let feat = ds_buf[ds_sample_base(samp) + u];
  var acc: i32 = w_val[P.off_b_in + d];
  let w_base = P.off_w_in + d * P.F_in;
  for (var f: u32 = 0u; f < P.F_in; f++) {
    if (((feat >> f) & 1u) != 0u) {
      acc += w_val[w_base + f];
    }
  }
  act_buf[h_idx(0u, s, u, d)] = clamp(acc, 0, 512);
}
`;

// PASS 2: Graph Mean + Max Pool at cur_hop (writes mg[s, d] and mx[s, d] into off_pool)
const WGSL_GNN_POOL = /* wgsl */ `
${WGSL_GNN_COMMON}

@compute @workgroup_size(64)
fn gnn_pool(@builtin(workgroup_id) wid: vec3<u32>, @builtin(local_invocation_id) lid: vec3<u32>) {
  let s = wid.x;
  let d = lid.x;
  if (s >= P.batch_size || d >= P.D) { return; }

  var sum_v: i32 = 0;
  var max_v: i32 = -1;
  var arg_u: u32 = 0u;
  for (var u: u32 = 0u; u < P.N; u++) {
    let v = act_buf[h_idx(P.cur_hop, s, u, d)];
    sum_v += v;
    if (v > max_v) {
      max_v = v;
      arg_u = u;
    }
  }
  let p_base = P.off_pool + s * (2u * P.D);
  act_buf[p_base + d] = sum_v / i32(max(1u, P.N));
  act_buf[p_base + P.D + d] = max(0, max_v);
  if (P.cur_hop == P.num_hops) {
    act_buf[off_argmax() + s * P.D + d] = i32(arg_u);
  }
}
`;

// PASS 3: Message-Passing Hop Forward (cur_hop in 0..num_hops-1 -> writes h[cur_hop+1])
// Coalesced 32-node x 64-channel register-blocked pure-integer GEMM (32x weight reuse, hoisted W_glob*mg)
const WGSL_GNN_FWD_HOP = /* wgsl */ `
${WGSL_GNN_COMMON}

var<workgroup> wg_mg: array<i32, 64>;
var<workgroup> wg_glob: array<i32, 64>;
var<workgroup> wg_h: array<i32, 512>;   // 32 nodes x 16 k-tile
var<workgroup> wg_m0: array<i32, 512>;  // 32 nodes x 16 k-tile
var<workgroup> wg_m1: array<i32, 512>;  // 32 nodes x 16 k-tile
var<workgroup> wg_w: array<i32, 1024>;  // 64 out-ch x 16 k-tile

@compute @workgroup_size(16, 16)
fn gnn_fwd_hop(@builtin(workgroup_id) wid: vec3<u32>, @builtin(local_invocation_id) lid: vec3<u32>) {
  let s = wid.x;
  let u_base = wid.y * 32u;
  let lx = lid.x; // 0..15
  let ly = lid.y; // 0..15
  let tid = ly * 16u + lx;
  if (s >= P.batch_size || u_base >= P.N) { return; }

  let hop0 = P.cur_hop;
  let D = P.D;
  let wb = hop_w_base(hop0);
  let dd = D * D;

  // 1. Load mg[s, 0..D-1] and compute W_glob * mg ONCE for all 32 nodes in this tile
  if (tid < D) {
    wg_mg[tid] = act_buf[P.off_pool + s * (2u * D) + tid];
  }
  workgroupBarrier();

  if (tid < D) {
    let w_glob_row = wb + 3u * dd + tid * D;
    var g_acc: i32 = 0;
    for (var k: u32 = 0u; k < D; k++) {
      g_acc += w_val[w_glob_row + k] * wg_mg[k];
    }
    wg_glob[tid] = g_acc;
  }
  workgroupBarrier();

  let d0 = lx;
  let d1 = lx + 16u;
  let d2 = lx + 32u;
  let d3 = lx + 48u;
  var a00: i32 = wg_glob[d0];
  var a01: i32 = wg_glob[d1];
  var a02: i32 = wg_glob[d2];
  var a03: i32 = wg_glob[d3];
  var a10: i32 = a00;
  var a11: i32 = a01;
  var a12: i32 = a02;
  var a13: i32 = a03;

  let e0_off_base = topo[0];
  let e0_dst_base = topo[1];
  let e1_off_base = topo[2];
  let e1_dst_base = topo[3];

  let u_a = u_base + ly;
  let u_b = u_base + ly + 16u;
  let valid_a = u_a < P.N;
  let valid_b = u_b < P.N;

  let e0_sa = select(0u, topo[e0_off_base + u_a], valid_a);
  let e0_ea = select(0u, topo[e0_off_base + u_a + 1u], valid_a);
  let e1_sa = select(0u, topo[e1_off_base + u_a], valid_a);
  let e1_ea = select(0u, topo[e1_off_base + u_a + 1u], valid_a);

  let e0_sb = select(0u, topo[e0_off_base + u_b], valid_b);
  let e0_eb = select(0u, topo[e0_off_base + u_b + 1u], valid_b);
  let e1_sb = select(0u, topo[e1_off_base + u_b], valid_b);
  let e1_eb = select(0u, topo[e1_off_base + u_b + 1u], valid_b);

  let row_a = ly * 16u;
  let row_b = (ly + 16u) * 16u;
  let wr0 = d0 * 16u;
  let wr1 = d1 * 16u;
  let wr2 = d2 * 16u;
  let wr3 = d3 * 16u;

  for (var k0: u32 = 0u; k0 < D; k0 += 16u) {
    let kk = k0 + lx;
    // Coalesced gather of h, m0, m1 for 32 nodes x 16 channels (adjacent lx read consecutive kk)
    if (valid_a) {
      wg_h[row_a + lx] = act_buf[h_idx(hop0, s, u_a, kk)];
      var s0a: i32 = 0;
      for (var e: u32 = e0_sa; e < e0_ea; e++) {
        s0a += act_buf[h_idx(hop0, s, topo[e0_dst_base + e], kk)];
      }
      wg_m0[row_a + lx] = s0a >> 1u;
      var s1a: i32 = 0;
      for (var e: u32 = e1_sa; e < e1_ea; e++) {
        s1a += act_buf[h_idx(hop0, s, topo[e1_dst_base + e], kk)];
      }
      wg_m1[row_a + lx] = s1a >> 1u;
    } else {
      wg_h[row_a + lx] = 0;
      wg_m0[row_a + lx] = 0;
      wg_m1[row_a + lx] = 0;
    }

    if (valid_b) {
      wg_h[row_b + lx] = act_buf[h_idx(hop0, s, u_b, kk)];
      var s0b: i32 = 0;
      for (var e: u32 = e0_sb; e < e0_eb; e++) {
        s0b += act_buf[h_idx(hop0, s, topo[e0_dst_base + e], kk)];
      }
      wg_m0[row_b + lx] = s0b >> 1u;
      var s1b: i32 = 0;
      for (var e: u32 = e1_sb; e < e1_eb; e++) {
        s1b += act_buf[h_idx(hop0, s, topo[e1_dst_base + e], kk)];
      }
      wg_m1[row_b + lx] = s1b >> 1u;
    } else {
      wg_h[row_b + lx] = 0;
      wg_m0[row_b + lx] = 0;
      wg_m1[row_b + lx] = 0;
    }

    // Sub-tile 1: W_self * h
    let ws_base = wb + kk;
    wg_w[ly * 16u + lx] = w_val[ws_base + ly * D];
    wg_w[(ly + 16u) * 16u + lx] = w_val[ws_base + (ly + 16u) * D];
    wg_w[(ly + 32u) * 16u + lx] = w_val[ws_base + (ly + 32u) * D];
    wg_w[(ly + 48u) * 16u + lx] = w_val[ws_base + (ly + 48u) * D];
    workgroupBarrier();

    for (var k: u32 = 0u; k < 16u; k++) {
      let xa = wg_h[row_a + k];
      let xb = wg_h[row_b + k];
      let w0 = wg_w[wr0 + k];
      let w1 = wg_w[wr1 + k];
      let w2 = wg_w[wr2 + k];
      let w3 = wg_w[wr3 + k];
      a00 += w0 * xa; a01 += w1 * xa; a02 += w2 * xa; a03 += w3 * xa;
      a10 += w0 * xb; a11 += w1 * xb; a12 += w2 * xb; a13 += w3 * xb;
    }
    workgroupBarrier();

    // Sub-tile 2: W_e0 * m0
    let we0_base = wb + dd + kk;
    wg_w[ly * 16u + lx] = w_val[we0_base + ly * D];
    wg_w[(ly + 16u) * 16u + lx] = w_val[we0_base + (ly + 16u) * D];
    wg_w[(ly + 32u) * 16u + lx] = w_val[we0_base + (ly + 32u) * D];
    wg_w[(ly + 48u) * 16u + lx] = w_val[we0_base + (ly + 48u) * D];
    workgroupBarrier();

    for (var k: u32 = 0u; k < 16u; k++) {
      let xa = wg_m0[row_a + k];
      let xb = wg_m0[row_b + k];
      let w0 = wg_w[wr0 + k];
      let w1 = wg_w[wr1 + k];
      let w2 = wg_w[wr2 + k];
      let w3 = wg_w[wr3 + k];
      a00 += w0 * xa; a01 += w1 * xa; a02 += w2 * xa; a03 += w3 * xa;
      a10 += w0 * xb; a11 += w1 * xb; a12 += w2 * xb; a13 += w3 * xb;
    }
    workgroupBarrier();

    // Sub-tile 3: W_e1 * m1
    let we1_base = wb + 2u * dd + kk;
    wg_w[ly * 16u + lx] = w_val[we1_base + ly * D];
    wg_w[(ly + 16u) * 16u + lx] = w_val[we1_base + (ly + 16u) * D];
    wg_w[(ly + 32u) * 16u + lx] = w_val[we1_base + (ly + 32u) * D];
    wg_w[(ly + 48u) * 16u + lx] = w_val[we1_base + (ly + 48u) * D];
    workgroupBarrier();

    for (var k: u32 = 0u; k < 16u; k++) {
      let xa = wg_m1[row_a + k];
      let xb = wg_m1[row_b + k];
      let w0 = wg_w[wr0 + k];
      let w1 = wg_w[wr1 + k];
      let w2 = wg_w[wr2 + k];
      let w3 = wg_w[wr3 + k];
      a00 += w0 * xa; a01 += w1 * xa; a02 += w2 * xa; a03 += w3 * xa;
      a10 += w0 * xb; a11 += w1 * xb; a12 += w2 * xb; a13 += w3 * xb;
    }
    workgroupBarrier();
  }

  let b_base = wb + 4u * dd;
  let b0 = w_val[b_base + d0];
  let b1 = w_val[b_base + d1];
  let b2 = w_val[b_base + d2];
  let b3 = w_val[b_base + d3];

  if (valid_a) {
    let dl0 = scale_accum(a00, 8u) + b0;
    let dl1 = scale_accum(a01, 8u) + b1;
    let dl2 = scale_accum(a02, 8u) + b2;
    let dl3 = scale_accum(a03, 8u) + b3;
    act_buf[dpre_idx(hop0, s, u_a, d0)] = dl0;
    act_buf[dpre_idx(hop0, s, u_a, d1)] = dl1;
    act_buf[dpre_idx(hop0, s, u_a, d2)] = dl2;
    act_buf[dpre_idx(hop0, s, u_a, d3)] = dl3;
    act_buf[h_idx(hop0 + 1u, s, u_a, d0)] = clamp(act_buf[h_idx(hop0, s, u_a, d0)] + clamp(dl0, -256, 256), 0, 512);
    act_buf[h_idx(hop0 + 1u, s, u_a, d1)] = clamp(act_buf[h_idx(hop0, s, u_a, d1)] + clamp(dl1, -256, 256), 0, 512);
    act_buf[h_idx(hop0 + 1u, s, u_a, d2)] = clamp(act_buf[h_idx(hop0, s, u_a, d2)] + clamp(dl2, -256, 256), 0, 512);
    act_buf[h_idx(hop0 + 1u, s, u_a, d3)] = clamp(act_buf[h_idx(hop0, s, u_a, d3)] + clamp(dl3, -256, 256), 0, 512);
  }
  if (valid_b) {
    let dl0 = scale_accum(a10, 8u) + b0;
    let dl1 = scale_accum(a11, 8u) + b1;
    let dl2 = scale_accum(a12, 8u) + b2;
    let dl3 = scale_accum(a13, 8u) + b3;
    act_buf[dpre_idx(hop0, s, u_b, d0)] = dl0;
    act_buf[dpre_idx(hop0, s, u_b, d1)] = dl1;
    act_buf[dpre_idx(hop0, s, u_b, d2)] = dl2;
    act_buf[dpre_idx(hop0, s, u_b, d3)] = dl3;
    act_buf[h_idx(hop0 + 1u, s, u_b, d0)] = clamp(act_buf[h_idx(hop0, s, u_b, d0)] + clamp(dl0, -256, 256), 0, 512);
    act_buf[h_idx(hop0 + 1u, s, u_b, d1)] = clamp(act_buf[h_idx(hop0, s, u_b, d1)] + clamp(dl1, -256, 256), 0, 512);
    act_buf[h_idx(hop0 + 1u, s, u_b, d2)] = clamp(act_buf[h_idx(hop0, s, u_b, d2)] + clamp(dl2, -256, 256), 0, 512);
    act_buf[h_idx(hop0 + 1u, s, u_b, d3)] = clamp(act_buf[h_idx(hop0, s, u_b, d3)] + clamp(dl3, -256, 256), 0, 512);
  }
}
`;

// PASS 4: Dual Head Forward (Per-Node Policy + Global Value) & Pure-Integer Margin Loss
const WGSL_GNN_HEAD_LOSS = /* wgsl */ `
${WGSL_GNN_COMMON}

var<workgroup> wg_red: array<i32, 64>;
var<workgroup> wg_wpol: array<i32, 64>;
var<workgroup> wg_pol: array<i32, 384>;
var<workgroup> wg_gpol: array<i32, 384>;
var<workgroup> wg_gval: i32;

@compute @workgroup_size(64)
fn gnn_head_loss(@builtin(workgroup_id) wid: vec3<u32>, @builtin(local_invocation_id) lid: vec3<u32>) {
  let s = wid.x;
  let d = lid.x;
  if (s >= P.batch_size) { return; }

  let T = P.num_hops;
  let D = P.D;
  let p_base = P.off_pool + s * (2u * D);
  let mg_d = act_buf[p_base + d];
  let mx_d = act_buf[p_base + D + d];
  wg_wpol[d] = w_val[P.off_w_pol + d];
  workgroupBarrier();

  // 1. Per-node policy logits in parallel over u (eliminates 361 x 7 serial barriers)
  let b_pol = w_val[P.off_b_pol];
  let pol_s = off_pol_logits() + s * (P.N + 1u);
  for (var u: u32 = d; u < P.N; u += 64u) {
    let hu_base = h_idx(T, s, u, 0u);
    var acc: i32 = 0;
    for (var k: u32 = 0u; k < D; k++) {
      acc += wg_wpol[k] * act_buf[hu_base + k];
    }
    let logit = scale_accum(acc, 7u) + b_pol;
    wg_pol[u] = logit;
    act_buf[pol_s + u] = logit;
  }

  // 2. Global Pass logit (action N)
  wg_red[d] = w_val[P.off_w_pass + d] * mg_d;
  workgroupBarrier();
  for (var st: u32 = 32u; st > 0u; st >>= 1u) {
    if (d < st) { wg_red[d] += wg_red[d + st]; }
    workgroupBarrier();
  }
  if (d == 0u) {
    let pass_l = scale_accum(wg_red[0], 7u) + w_val[P.off_b_pass];
    wg_pol[P.N] = pass_l;
    act_buf[pol_s + P.N] = pass_l;
  }
  workgroupBarrier();

  // 3. Global Value prediction (avg + max pool)
  wg_red[d] = w_val[P.off_w_val_avg + d] * mg_d + w_val[P.off_w_val_max + d] * mx_d;
  workgroupBarrier();
  for (var st: u32 = 32u; st > 0u; st >>= 1u) {
    if (d < st) { wg_red[d] += wg_red[d + st]; }
    workgroupBarrier();
  }
  if (d == 0u) {
    let v_pred = scale_accum(wg_red[0], 7u) + w_val[P.off_b_val];
    act_buf[off_val_pred() + s] = v_pred;

    if (P.eval_mode == 0u) {
      let samp = sample_idx_perm(s);
      let sb = ds_sample_base(samp);
      let best_m = ds_buf[sb + P.N + 12u];
      let v_tgt = bitcast<i32>(ds_buf[sb + P.N + 13u]);

      for (var m: u32 = 0u; m <= P.N; m++) {
        wg_gpol[m] = 0;
      }

      // Zero-Sum Top-16 Hard-Negative Legal Hinge Loss (scale-invariant from 5x5 to 19x19)
      if (best_m <= P.N) {
        let l_tgt = wg_pol[best_m];
        var top_m: array<u32, 16>;
        var top_v: array<i32, 16>;
        var top_cnt: u32 = 0u;

        for (var m: u32 = 0u; m <= P.N; m++) {
          if (m == best_m || !ds_is_legal(sb, m)) { continue; }
          let viol = wg_pol[m] - (l_tgt - P.pol_margin);
          if (viol <= 0) { continue; }
          let push = clamp(viol, 1, 96);
          if (top_cnt < 16u) {
            top_m[top_cnt] = m;
            top_v[top_cnt] = push;
            top_cnt++;
          } else {
            var min_i: u32 = 0u;
            var min_v: i32 = top_v[0];
            for (var j: u32 = 1u; j < 16u; j++) {
              if (top_v[j] < min_v) { min_v = top_v[j]; min_i = j; }
            }
            if (push > min_v) {
              top_m[min_i] = m;
              top_v[min_i] = push;
            }
          }
        }

        var sum_push: i32 = 0;
        for (var j: u32 = 0u; j < top_cnt; j++) {
          let p_scaled = max(1, (top_v[j] * 4) / i32(max(4u, top_cnt)));
          wg_gpol[top_m[j]] = -p_scaled;
          sum_push += p_scaled;
        }
        wg_gpol[best_m] = sum_push;
      }

      for (var m: u32 = 0u; m <= P.N; m++) {
        act_buf[off_g_pol() + s * (P.N + 1u) + m] = wg_gpol[m];
      }

      // Signed score + Win/Loss margin loss
      let diff = v_tgt - v_pred;
      let wrong_sign = (v_tgt > 0 && v_pred <= 0) || (v_tgt < 0 && v_pred >= 0);
      var gv: i32 = 0;
      if (wrong_sign) {
        gv = clamp(diff * 2, -384, 384);
        if (gv == 0) { gv = select(-64, 64, v_tgt > 0); }
      } else if (abs(diff) > 16) {
        gv = clamp(diff, -256, 256);
      }
      gv = clamp(gv * P.val_weight, -512, 512);
      wg_gval = gv;
      act_buf[off_g_val() + s] = gv;
    }
  }
  workgroupBarrier();

  // 4. Seed top hidden gradient gh[T, s, u, d] across all N nodes
  if (P.eval_mode == 0u) {
    let w_pol_d = w_val[P.off_w_pol + d];
    let w_pass_d = w_val[P.off_w_pass + d];
    let w_va_d = w_val[P.off_w_val_avg + d];
    let w_vm_d = w_val[P.off_w_val_max + d];
    let g_pass = wg_gpol[P.N];
    let gv = wg_gval;
    let arg_u = u32(act_buf[off_argmax() + s * P.D + d]);
    let n_i = i32(max(1u, P.N));
    let shared_term = (g_pass * w_pass_d + gv * w_va_d) / n_i;

    for (var u: u32 = 0u; u < P.N; u++) {
      let gp = wg_gpol[u] * w_pol_d;
      let gm = select(0, gv * w_vm_d, u == arg_u);
      act_buf[gh_idx(T, s, u, d)] = clamp((gp + shared_term + gm) >> 6u, -512, 512);
    }
  }
}
`;

// PASS 5a: Compute g_delta[hop0] and global pool of g_delta into off_pool
const WGSL_GNN_BWD_PREP = /* wgsl */ `
${WGSL_GNN_COMMON}

@compute @workgroup_size(64)
fn gnn_bwd_prep(@builtin(workgroup_id) wid: vec3<u32>, @builtin(local_invocation_id) lid: vec3<u32>) {
  let s = wid.x;
  let d = lid.x;
  if (s >= P.batch_size || d >= P.D) { return; }

  let hop0 = P.cur_hop;
  var sum_gd: i32 = 0;
  for (var u: u32 = 0u; u < P.N; u++) {
    let h_out = act_buf[h_idx(hop0 + 1u, s, u, d)];
    let gh_in = act_buf[gh_idx(hop0 + 1u, s, u, d)];
    let gh_gate = select(0, gh_in, h_out > 0 && h_out < 512);
    let dp = act_buf[dpre_idx(hop0, s, u, d)];
    let gd = select(0, gh_gate, dp > -256 && dp < 256);
    act_buf[gdelta_idx(hop0, s, u, d)] = gd;
    sum_gd += gd;
  }
  act_buf[P.off_pool + s * (2u * P.D) + d] = sum_gd / i32(max(1u, P.N));
}
`;

// PASS 5b: Backprop gh[hop0 + 1] -> gh[hop0] through residual skip + graph transpose
const WGSL_GNN_BWD_HOP = /* wgsl */ `
${WGSL_GNN_COMMON}

var<workgroup> wg_gd: array<i32, 64>;
var<workgroup> wg_ge0: array<i32, 64>;
var<workgroup> wg_ge1: array<i32, 64>;
var<workgroup> wg_gg: array<i32, 64>;

@compute @workgroup_size(64)
fn gnn_bwd_hop(@builtin(workgroup_id) wid: vec3<u32>, @builtin(local_invocation_id) lid: vec3<u32>) {
  let s = wid.x;
  let u = wid.y;
  let k = lid.x;
  if (s >= P.batch_size || u >= P.N) { return; }

  let hop0 = P.cur_hop;
  if (k < P.D) {
    wg_gd[k] = act_buf[gdelta_idx(hop0, s, u, k)];
    wg_gg[k] = act_buf[P.off_pool + s * (2u * P.D) + k];

    // Reverse type-0 edges
    let re0_off_base = topo[4];
    let re0_dst_base = topo[5];
    let re0_s = topo[re0_off_base + u];
    let re0_e = topo[re0_off_base + u + 1u];
    var s0: i32 = 0;
    for (var e: u32 = re0_s; e < re0_e; e++) {
      s0 += act_buf[gdelta_idx(hop0, s, topo[re0_dst_base + e], k)];
    }
    wg_ge0[k] = s0 >> 1u;

    // Reverse type-1 edges
    let re1_off_base = topo[6];
    let re1_dst_base = topo[7];
    let re1_s = topo[re1_off_base + u];
    let re1_e = topo[re1_off_base + u + 1u];
    var s1: i32 = 0;
    for (var e: u32 = re1_s; e < re1_e; e++) {
      s1 += act_buf[gdelta_idx(hop0, s, topo[re1_dst_base + e], k)];
    }
    wg_ge1[k] = s1 >> 1u;
  }

  workgroupBarrier();

  if (k < P.D) {
    let wb = hop_w_base(hop0);
    let dd = P.D * P.D;
    var acc: i32 = 0;
    for (var d: u32 = 0u; d < P.D; d++) {
      acc += w_val[wb + d * P.D + k] * wg_gd[d];
      acc += w_val[wb + dd + d * P.D + k] * wg_ge0[d];
      acc += w_val[wb + 2u * dd + d * P.D + k] * wg_ge1[d];
      acc += w_val[wb + 3u * dd + d * P.D + k] * wg_gg[d];
    }

    let h_out = act_buf[h_idx(hop0 + 1u, s, u, k)];
    let gh_skip = select(0, act_buf[gh_idx(hop0 + 1u, s, u, k)], h_out > 0 && h_out < 512);
    act_buf[gh_idx(hop0, s, u, k)] = clamp(gh_skip + (acc >> 8u), -512, 512);
  }
}
`;

// PASS 6: Dirty Dorf Weight Updates for Heads & Input Encoder
const WGSL_GNN_UPD_HEADS_IN = /* wgsl */ `
${WGSL_GNN_COMMON}

@compute @workgroup_size(64)
fn gnn_upd_heads_in(@builtin(global_invocation_id) gid: vec3<u32>) {
  let tid = gid.x;
  let T = P.num_hops;

  // 1. Update 4 head weight vectors [0..D-1]: W_pol, W_pass, W_val_avg, W_val_max
  if (tid < P.D) {
    let d = tid;
    var acc_pol: i32 = 0;
    var acc_pass: i32 = 0;
    var acc_va: i32 = 0;
    var acc_vm: i32 = 0;
    let n_i = i32(max(1u, P.N));

    for (var s: u32 = 0u; s < P.batch_size; s++) {
      var sum_h: i32 = 0;
      var max_h: i32 = -1;
      for (var u: u32 = 0u; u < P.N; u++) {
        let hv = act_buf[h_idx(T, s, u, d)];
        sum_h += hv;
        if (hv > max_h) { max_h = hv; }
        let gp = act_buf[off_g_pol() + s * (P.N + 1u) + u];
        if (gp != 0) {
          acc_pol += (gp * hv) >> 4u;
        }
      }
      let mg_d = sum_h / n_i;
      let mx_d = max(0, max_h);
      let g_pass = act_buf[off_g_pol() + s * (P.N + 1u) + P.N];
      let gv = act_buf[off_g_val() + s];
      if (g_pass != 0) { acc_pass += (g_pass * mg_d) >> 4u; }
      if (gv != 0) {
        acc_va += (gv * mg_d) >> 4u;
        acc_vm += (gv * mx_d) >> 4u;
      }
    }

    apply_dirty_update(P.off_w_pol + d, acc_pol, P.div_head, P.cap_head);
    apply_dirty_update(P.off_w_pass + d, acc_pass, P.div_head, P.cap_head);
    apply_dirty_update(P.off_w_val_avg + d, acc_va, P.div_head, P.cap_head);
    apply_dirty_update(P.off_w_val_max + d, acc_vm, P.div_head, P.cap_head);

    // 2. Update Input Encoder W_in[d, f] and b_in[d]
    var acc_bin: i32 = 0;
    for (var f: u32 = 0u; f < P.F_in; f++) {
      var acc_win: i32 = 0;
      for (var s: u32 = 0u; s < P.batch_size; s++) {
        let samp = sample_idx_perm(s);
        let sb = ds_sample_base(samp);
        for (var u: u32 = 0u; u < P.N; u++) {
          let h0 = act_buf[h_idx(0u, s, u, d)];
          if (h0 <= 0 || h0 >= 512) { continue; }
          let g0 = act_buf[gh_idx(0u, s, u, d)];
          if (g0 == 0) { continue; }
          if (f == 0u) { acc_bin += g0; }
          if (((ds_buf[sb + u] >> f) & 1u) != 0u) {
            acc_win += g0;
          }
        }
      }
      apply_dirty_update(P.off_w_in + d * P.F_in + f, acc_win, P.div_in, P.cap_in);
    }
    apply_dirty_update(P.off_b_in + d, acc_bin, max(8, P.div_in), P.cap_in);
  }

  // 3. Head scalar biases (b_pol, b_pass, b_val) on thread 0
  if (tid == 0u) {
    var acc_bpol: i32 = 0;
    var acc_bpass: i32 = 0;
    var acc_bval: i32 = 0;
    for (var s: u32 = 0u; s < P.batch_size; s++) {
      for (var u: u32 = 0u; u < P.N; u++) {
        acc_bpol += act_buf[off_g_pol() + s * (P.N + 1u) + u];
      }
      acc_bpass += act_buf[off_g_pol() + s * (P.N + 1u) + P.N];
      acc_bval += act_buf[off_g_val() + s];
    }
    apply_dirty_update(P.off_b_pol, acc_bpol, max(8, P.div_head >> 2u), P.cap_head);
    apply_dirty_update(P.off_b_pass, acc_bpass, max(8, P.div_head >> 2u), P.cap_head);
    apply_dirty_update(P.off_b_val, acc_bval, max(8, P.div_head >> 2u), P.cap_head);
  }
}
`;

// PASS 7: Dirty Dorf Weight Updates for Message-Passing Layers (supports weight-tied & untied)
const WGSL_GNN_UPD_MP = /* wgsl */ `
${WGSL_GNN_COMMON}

@compute @workgroup_size(64)
fn gnn_upd_mp(@builtin(global_invocation_id) gid: vec3<u32>) {
  let idx = gid.x;
  let dd = P.D * P.D;
  let num_layers = select(P.num_hops, 1u, P.weight_tied != 0u);
  let total_cells = num_layers * P.mp_stride;
  if (idx >= total_cells) { return; }

  let layer = idx / P.mp_stride;
  let local_i = idx % P.mp_stride;
  let w_idx = P.off_w_mp + idx;

  let h_start = select(layer, 0u, P.weight_tied != 0u);
  let h_end = select(layer + 1u, P.num_hops, P.weight_tied != 0u);
  let n_i = i32(max(1u, P.N));
  let e0_off_base = topo[0];
  let e0_dst_base = topo[1];
  let e1_off_base = topo[2];
  let e1_dst_base = topo[3];

  var acc: i32 = 0;

  if (local_i >= 4u * dd) {
    // Bias b_mp[d]
    let d = local_i - 4u * dd;
    for (var hop0: u32 = h_start; hop0 < h_end; hop0++) {
      for (var s: u32 = 0u; s < P.batch_size; s++) {
        for (var u: u32 = 0u; u < P.N; u++) {
          acc += act_buf[gdelta_idx(hop0, s, u, d)];
        }
      }
    }
    apply_dirty_update(w_idx, acc, max(8, P.div_mp >> 2u), P.cap_mp);
    return;
  }

  let mat_kind = local_i / dd; // 0 = self, 1 = e0, 2 = e1, 3 = glob
  let rem_m = local_i % dd;
  let d = rem_m / P.D;
  let k = rem_m % P.D;

  for (var hop0: u32 = h_start; hop0 < h_end; hop0++) {
    for (var s: u32 = 0u; s < P.batch_size; s++) {
      if (mat_kind == 3u) {
        var sum_hk: i32 = 0;
        var sum_gd: i32 = 0;
        for (var u: u32 = 0u; u < P.N; u++) {
          sum_hk += act_buf[h_idx(hop0, s, u, k)];
          sum_gd += act_buf[gdelta_idx(hop0, s, u, d)];
        }
        let mg_k = sum_hk / n_i;
        acc += (sum_gd * mg_k) >> 5u;
      } else {
        for (var u: u32 = 0u; u < P.N; u++) {
          let gd = act_buf[gdelta_idx(hop0, s, u, d)];
          if (gd == 0) { continue; }
          var xk: i32 = 0;
          if (mat_kind == 0u) {
            xk = act_buf[h_idx(hop0, s, u, k)];
          } else if (mat_kind == 1u) {
            let e_s = topo[e0_off_base + u];
            let e_e = topo[e0_off_base + u + 1u];
            var sm: i32 = 0;
            for (var e: u32 = e_s; e < e_e; e++) {
              sm += act_buf[h_idx(hop0, s, topo[e0_dst_base + e], k)];
            }
            xk = sm >> 1u;
          } else {
            let e_s = topo[e1_off_base + u];
            let e_e = topo[e1_off_base + u + 1u];
            var sm: i32 = 0;
            for (var e: u32 = e_s; e < e_e; e++) {
              sm += act_buf[h_idx(hop0, s, topo[e1_dst_base + e], k)];
            }
            xk = sm >> 1u;
          }
          acc += (gd * xk) >> 5u;
        }
      }
    }
  }

  let eff_div = select(P.div_mp, P.div_mp * i32(P.num_hops), P.weight_tied != 0u);
  apply_dirty_update(w_idx, acc, eff_div, P.cap_mp);
}
`;

function packTopologyCSR(numNodes, edgesType0, edgesType1) {
    const buildCSR = (edges, reverse = false) => {
        const lists = Array.from({ length: numNodes }, () => []);
        for (const [u, v] of edges) {
            if (reverse) lists[v].push(u);
            else lists[u].push(v);
        }
        const off = new Uint32Array(numNodes + 1);
        let ptr = 0;
        for (let i = 0; i < numNodes; i++) {
            off[i] = ptr;
            ptr += lists[i].length;
        }
        off[numNodes] = ptr;
        const dst = new Uint32Array(ptr);
        let k = 0;
        for (let i = 0; i < numNodes; i++) {
            for (const v of lists[i]) dst[k++] = v >>> 0;
        }
        return { off, dst };
    };

    const e0 = buildCSR(edgesType0, false);
    const e1 = buildCSR(edgesType1, false);
    const re0 = buildCSR(edgesType0, true);
    const re1 = buildCSR(edgesType1, true);

    const total = 8 + e0.off.length + e0.dst.length + e1.off.length + e1.dst.length
        + re0.off.length + re0.dst.length + re1.off.length + re1.dst.length;
    const buf = new Uint32Array(Math.max(16, total));
    let cur = 8;
    buf[0] = cur; buf.set(e0.off, cur); cur += e0.off.length;
    buf[1] = cur; buf.set(e0.dst, cur); cur += e0.dst.length;
    buf[2] = cur; buf.set(e1.off, cur); cur += e1.off.length;
    buf[3] = cur; buf.set(e1.dst, cur); cur += e1.dst.length;
    buf[4] = cur; buf.set(re0.off, cur); cur += re0.off.length;
    buf[5] = cur; buf.set(re0.dst, cur); cur += re0.dst.length;
    buf[6] = cur; buf.set(re1.off, cur); cur += re1.off.length;
    buf[7] = cur; buf.set(re1.dst, cur); cur += re1.dst.length;
    return buf;
}

function packGraphDataset(samples, numNodes) {
    const stride = numNodes + 14;
    const buf = new Uint32Array(Math.max(4, samples.length * stride));
    const i32View = new Int32Array(buf.buffer);
    for (let s = 0; s < samples.length; s++) {
        const samp = samples[s];
        const base = s * stride;
        for (let u = 0; u < numNodes; u++) {
            buf[base + u] = samp.featMasks[u] >>> 0;
        }
        if (samp.legalWords && samp.legalWords.length > 0) {
            const nW = Math.min(12, samp.legalWords.length);
            for (let w = 0; w < nW; w++) buf[base + numNodes + w] = samp.legalWords[w] >>> 0;
        } else if (samp.legalMask !== undefined) {
            buf[base + numNodes] = samp.legalMask >>> 0;
        } else {
            // Default: mark all actions 0..numNodes legal
            for (let m = 0; m <= numNodes && m < 384; m++) {
                buf[base + numNodes + (m >> 5)] = (buf[base + numNodes + (m >> 5)] | (1 << (m & 31))) >>> 0;
            }
        }
        buf[base + numNodes + 12] = (samp.bestMove !== undefined ? samp.bestMove : 0xFFFFFFFF) >>> 0;
        i32View[base + numNodes + 13] = (samp.valTarget ?? 0) | 0;
    }
    return buf;
}

function isSampleMoveLegal(samp, m) {
    if (samp.legalWords) {
        const wi = m >> 5;
        if (wi >= samp.legalWords.length) return false;
        return ((samp.legalWords[wi] >>> (m & 31)) & 1) !== 0;
    }
    if (samp.legalMask !== undefined) {
        return m >= 32 || ((samp.legalMask >>> m) & 1) !== 0;
    }
    return true;
}

export class GoldenGraphWebGPUEngine {
    constructor(device, config = {}) {
        this.device = device;
        this.config = { ...DEFAULT_GNN_CONFIG, ...config };
        this._pipelines = null;
        this._bgl = null;
        this._buffers = {};
        this._layout = null;
        this._snapPacked = null;
        this._snapVal = null;
    }

    async initPipelines() {
        if (this._pipelines) return;
        const dev = this.device;

        this._bgl = dev.createBindGroupLayout({
            entries: [
                { binding: 0, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'uniform', hasDynamicOffset: true } },
                { binding: 1, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'read-only-storage' } },
                { binding: 2, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'read-only-storage' } },
                { binding: 3, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
                { binding: 4, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
                { binding: 5, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
                { binding: 6, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } }
            ]
        });
        const plLayout = dev.createPipelineLayout({ bindGroupLayouts: [this._bgl] });

        const mk = async (code, entryPoint) => {
            const mod = dev.createShaderModule({ code });
            const info = await mod.getCompilationInfo();
            const errs = info.messages.filter((m) => m.type === 'error');
            if (errs.length > 0) {
                throw new Error(`GoldenGraphWebGPU WGSL (${entryPoint}) failed:\n${errs.map((e) => `L${e.lineNum}: ${e.message}`).join('\n')}`);
            }
            return dev.createComputePipelineAsync({
                layout: plLayout,
                compute: { module: mod, entryPoint }
            });
        };

        const [fwdEnc, pool, fwdHop, headLoss, bwdPrep, bwdHop, updHeadsIn, updMp] = await Promise.all([
            mk(WGSL_GNN_FWD_ENC, 'gnn_fwd_enc'),
            mk(WGSL_GNN_POOL, 'gnn_pool'),
            mk(WGSL_GNN_FWD_HOP, 'gnn_fwd_hop'),
            mk(WGSL_GNN_HEAD_LOSS, 'gnn_head_loss'),
            mk(WGSL_GNN_BWD_PREP, 'gnn_bwd_prep'),
            mk(WGSL_GNN_BWD_HOP, 'gnn_bwd_hop'),
            mk(WGSL_GNN_UPD_HEADS_IN, 'gnn_upd_heads_in'),
            mk(WGSL_GNN_UPD_MP, 'gnn_upd_mp')
        ]);

        this._pipelines = { fwdEnc, pool, fwdHop, headLoss, bwdPrep, bwdHop, updHeadsIn, updMp };
    }

    _computeActLayout(N, D, numHops, B, maxEvalChunkOverride = null) {
        // Scale activation storage buffer dynamically with WebGPU device limits (up to 1 GiB)
        const maxBinding = this.device?.limits?.maxStorageBufferBindingSize || (128 * 1024 * 1024);
        const actCapBytes = Math.min(Math.floor(maxBinding * 0.65), 1024 * 1024 * 1024);
        const wordsPerSample = ((4 * numHops + 2) * N * D) + 2 * (N + 1) + 3 * D + 2;
        const maxSafeChunk = Math.max(B, Math.floor(actCapBytes / (wordsPerSample * 4)));
        const defaultTarget = N > 120 ? 128 : 256;
        const evalChunk = Math.max(B, Math.min(maxSafeChunk, maxEvalChunkOverride ?? defaultTarget));

        const maxB = evalChunk;
        let aOff = 0;
        const offH = aOff; aOff += (numHops + 1) * maxB * N * D;
        const offDpre = aOff; aOff += numHops * maxB * N * D;
        const offPool = aOff; aOff += maxB * 2 * D;
        const offRest = aOff;
        const restWords = maxB * (N + 1) + maxB + maxB * (N + 1) + maxB + maxB * D
            + (numHops + 1) * maxB * N * D + numHops * maxB * N * D;
        const totalActWords = offRest + restWords;
        return { evalChunk, offH, offDpre, offPool, offRest, totalActWords };
    }

    setup(topology, trainSamples, valSamples, testSamples, configOverride = {}) {
        this.config = { ...this.config, ...configOverride };
        this.releaseBuffers();
        const dev = this.device;
        const cfg = this.config;

        const N = topology.numNodes | 0;
        if (N > 383) throw new Error(`GoldenGraphWebGPU: numNodes=${N} exceeds 383-node workgroup head capacity`);
        const F_in = cfg.numNodeFeatures | 0;
        const D = 64;
        const numHops = Math.max(1, Math.min(8, cfg.numHops | 0));
        const weightTied = cfg.weightTied ? 1 : 0;
        const numLayers = weightTied ? 1 : numHops;
        const B = Math.max(1, cfg.batchSize | 0);

        // Unified Dirty Dorf weight layout (100% independent of board size N)
        let wOff = 0;
        const offWIn = wOff; wOff += D * F_in;
        const offBIn = wOff; wOff += D;
        const mpStride = 4 * D * D + D; // W_self, W_e0, W_e1, W_glob, b_mp
        const offWMp = wOff; wOff += numLayers * mpStride;
        const offWPol = wOff; wOff += D;
        const offBPol = wOff; wOff += 1;
        const offWPass = wOff; wOff += D;
        const offBPass = wOff; wOff += 1;
        const offWValAvg = wOff; wOff += D;
        const offWValMax = wOff; wOff += D;
        const offBVal = wOff; wOff += 1;
        const totalWeights = wOff;

        const actL = this._computeActLayout(N, D, numHops, B, cfg.maxEvalChunk ?? null);

        this._layout = {
            N, F_in, D, numHops, weightTied, numLayers, B,
            offWIn, offBIn, offWMp, mpStride,
            offWPol, offBPol, offWPass, offBPass, offWValAvg, offWValMax, offBVal,
            totalWeights, ...actL
        };

        // Pure-integer deterministic Dirty Dorf weight initialization (Murmur3)
        const wPacked = new Uint32Array(totalWeights * 4);
        const wVal = new Int32Array(totalWeights);
        let rng = ((cfg.seed | 0) * 2654435761) >>> 0;
        const nextU32 = () => {
            rng = (rng + 0x9E3779B9) >>> 0;
            let z = rng;
            z = Math.imul(z ^ (z >>> 16), 0x85ebca6b) >>> 0;
            z = Math.imul(z ^ (z >>> 13), 0xc2b2ae35) >>> 0;
            return (z ^ (z >>> 16)) >>> 0;
        };
        const initCell = (idx, ordChoices, densityDenom = 2) => {
            if ((nextU32() % densityDenom) !== 0) return;
            const ord = ordChoices[nextU32() % ordChoices.length];
            const sign = (nextU32() & 1) === 0 ? 1 : -1;
            const sc = sign > 0 ? 1 : 2;
            wPacked[idx * 4] = ((sc << 20) | (ord & 31)) >>> 0;
            wVal[idx] = sign * FIB_I32[ord];
        };

        for (let i = offWIn; i < offBIn; i++) initCell(i, [5, 6, 7], 2);
        for (let l = 0; l < numLayers; l++) {
            const base = offWMp + l * mpStride;
            for (let i = 0; i < 4 * D * D; i++) initCell(base + i, [3, 4, 5], 3);
        }
        for (let i = offWPol; i < offWPol + D; i++) initCell(i, [4, 5, 6], 2);
        for (let i = offWPass; i < offWPass + D; i++) initCell(i, [4, 5, 6], 2);
        for (let i = offWValAvg; i < offWValAvg + D; i++) initCell(i, [4, 5, 6], 2);
        for (let i = offWValMax; i < offWValMax + D; i++) initCell(i, [4, 5, 6], 2);

        const topoData = packTopologyCSR(N, topology.edgesType0, topology.edgesType1);
        const mkBuf = (arr, usage) => {
            const b = dev.createBuffer({ size: Math.max(16, arr.byteLength), usage });
            dev.queue.writeBuffer(b, 0, arr);
            return b;
        };

        const topoBuf = mkBuf(topoData, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST);
        const wPackedBuf = mkBuf(wPacked, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC);
        const wValBuf = mkBuf(wVal, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC);
        const remBuf = dev.createBuffer({ size: Math.max(16, totalWeights * 4), usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });
        const actBuf = dev.createBuffer({ size: Math.max(16, actL.totalActWords * 4), usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST });

        const maxSlots = 40;
        const paramsRingBuf = dev.createBuffer({
            size: maxSlots * PARAMS_SLOT_BYTES,
            usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST
        });

        const dsTrainBuf = mkBuf(packGraphDataset(trainSamples, N), GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST);
        const dsValBuf = mkBuf(packGraphDataset(valSamples, N), GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST);
        const dsTestBuf = mkBuf(packGraphDataset(testSamples, N), GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST);

        const makeBg = (dsBuf) => dev.createBindGroup({
            layout: this._bgl,
            entries: [
                { binding: 0, resource: { buffer: paramsRingBuf, offset: 0, size: PARAMS_WORDS * 4 } },
                { binding: 1, resource: { buffer: topoBuf } },
                { binding: 2, resource: { buffer: dsBuf } },
                { binding: 3, resource: { buffer: wPackedBuf } },
                { binding: 4, resource: { buffer: wValBuf } },
                { binding: 5, resource: { buffer: remBuf } },
                { binding: 6, resource: { buffer: actBuf } }
            ]
        });

        this._trainSamples = trainSamples;
        this._valSamples = valSamples;
        this._testSamples = testSamples;

        this._buffers = {
            topoBuf, wPackedBuf, wValBuf, remBuf, actBuf, paramsRingBuf,
            dsTrainBuf, dsValBuf, dsTestBuf,
            bgTrain: makeBg(dsTrainBuf),
            bgVal: makeBg(dsValBuf),
            bgTest: makeBg(dsTestBuf),
            makeBg
        };
    }

    /**
     * Zero-shot multi-scale transfer (e.g., 5x5 -> 9x9 -> 13x13 -> 19x19):
     * Keeps 100% of live trained GPU Dirty Dorf weights intact while hot-swapping
     * the graph topology, activation buffer, and datasets to a new board/graph size N.
     */
    swapTopologyAndDatasets(topology, trainSamples, valSamples, testSamples, configOverride = {}) {
        if (!this._buffers?.wPackedBuf || !this._layout) {
            return this.setup(topology, trainSamples, valSamples, testSamples, configOverride);
        }
        const dev = this.device;
        this.config = { ...this.config, ...configOverride };
        const cfg = this.config;
        const N = topology.numNodes | 0;
        if (N > 383) throw new Error(`GoldenGraphWebGPU: numNodes=${N} exceeds 383-node capacity`);

        const L = this._layout;
        const numHops = cfg.weightTied ? Math.max(1, Math.min(8, cfg.numHops | 0)) : L.numHops;
        const B = Math.max(1, cfg.batchSize | 0);
        const actL = this._computeActLayout(N, L.D, numHops, B, cfg.maxEvalChunk ?? null);

        const b = this._buffers;
        for (const k of ['topoBuf', 'actBuf', 'dsTrainBuf', 'dsValBuf', 'dsTestBuf', 'inferDsBuf', 'readPolBuf', 'readValBuf']) {
            if (b[k]?.destroy) b[k].destroy();
            b[k] = null;
        }
        b.bgInfer = null;
        // Zero remainders cleanly when switching board scale
        dev.queue.writeBuffer(b.remBuf, 0, new Int32Array(L.totalWeights));

        const mkBuf = (arr, usage) => {
            const buf = dev.createBuffer({ size: Math.max(16, arr.byteLength), usage });
            dev.queue.writeBuffer(buf, 0, arr);
            return buf;
        };

        const topoData = packTopologyCSR(N, topology.edgesType0, topology.edgesType1);
        const topoBuf = mkBuf(topoData, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST);
        const actBuf = dev.createBuffer({ size: Math.max(16, actL.totalActWords * 4), usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST });
        const dsTrainBuf = mkBuf(packGraphDataset(trainSamples, N), GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST);
        const dsValBuf = mkBuf(packGraphDataset(valSamples, N), GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST);
        const dsTestBuf = mkBuf(packGraphDataset(testSamples, N), GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST);

        const makeBg = (dsBuf) => dev.createBindGroup({
            layout: this._bgl,
            entries: [
                { binding: 0, resource: { buffer: b.paramsRingBuf, offset: 0, size: PARAMS_WORDS * 4 } },
                { binding: 1, resource: { buffer: topoBuf } },
                { binding: 2, resource: { buffer: dsBuf } },
                { binding: 3, resource: { buffer: b.wPackedBuf } },
                { binding: 4, resource: { buffer: b.wValBuf } },
                { binding: 5, resource: { buffer: b.remBuf } },
                { binding: 6, resource: { buffer: actBuf } }
            ]
        });

        this._layout = { ...L, N, numHops, B, ...actL };
        this._trainSamples = trainSamples;
        this._valSamples = valSamples;
        this._testSamples = testSamples;

        this._buffers = {
            ...b,
            topoBuf, actBuf, dsTrainBuf, dsValBuf, dsTestBuf,
            inferDsBuf: null,
            bgInfer: null,
            readPolBuf: null,
            readValBuf: null,
            bgTrain: makeBg(dsTrainBuf),
            bgVal: makeBg(dsValBuf),
            bgTest: makeBg(dsTestBuf),
            makeBg
        };
    }

    _writeParamsSlot(ringU32, slotIdx, opts) {
        const L = this._layout;
        const cfg = this.config;
        const off = (slotIdx * PARAMS_SLOT_BYTES) / 4;
        const ringI32 = new Int32Array(ringU32.buffer);

        ringU32[off + 0] = L.N;
        ringU32[off + 1] = L.F_in;
        ringU32[off + 2] = L.D;
        ringU32[off + 3] = L.numHops;
        ringU32[off + 4] = L.weightTied;
        ringU32[off + 5] = opts.batchSize;
        ringU32[off + 6] = opts.batchOffset;
        ringU32[off + 7] = opts.dsCount;
        ringU32[off + 8] = opts.epoch;
        ringU32[off + 9] = opts.evalMode ? 1 : 0;
        ringU32[off + 10] = opts.curHop ?? 0;
        ringI32[off + 11] = cfg.polMargin | 0;
        ringI32[off + 12] = cfg.valWeight | 0;
        ringU32[off + 13] = cfg.dirtySlots | 0;
        ringI32[off + 14] = cfg.maxWeightOrd | 0;
        ringI32[off + 15] = opts.divHead;
        ringI32[off + 16] = opts.divMp;
        ringI32[off + 17] = opts.divIn;
        ringI32[off + 18] = opts.capHead;
        ringI32[off + 19] = opts.capMp;
        ringI32[off + 20] = opts.capIn;
        ringU32[off + 21] = L.offWIn;
        ringU32[off + 22] = L.offBIn;
        ringU32[off + 23] = L.offWMp;
        ringU32[off + 24] = L.mpStride;
        ringU32[off + 25] = L.offWPol;
        ringU32[off + 26] = L.offBPol;
        ringU32[off + 27] = L.offWPass;
        ringU32[off + 28] = L.offBPass;
        ringU32[off + 29] = L.offWValAvg;
        ringU32[off + 30] = L.offWValMax;
        ringU32[off + 31] = L.offBVal;
        ringU32[off + 32] = L.offH;
        ringU32[off + 33] = L.offDpre;
        ringU32[off + 34] = L.offPool;
        ringU32[off + 35] = L.offRest;
        ringU32[off + 36] = cfg.mulMode === 'gloat16_uniform' ? 2 : 0;
    }

    async trainEpoch(epoch, { totalEpochs = 20 } = {}) {
        const dev = this.device;
        const L = this._layout;
        const cfg = this.config;
        const p = this._pipelines;
        const b = this._buffers;
        const N_train = this._trainSamples.length;

        const stage = epoch > Math.floor((totalEpochs * 2) / 3) ? 2 : (epoch > Math.floor(totalEpochs / 3) ? 1 : 0);
        // Scale MP and encoder divisors cleanly with (B * N) so step size stays invariant from 5x5 to 19x19
        const nodeScale = Math.max(1, Math.round((L.B * L.N) / 1600));
        const divHead = FIB_I32[Math.min(28, cfg.gradDivHeadOrd + stage)];
        const divMp = FIB_I32[Math.min(28, cfg.gradDivMpOrd + stage)] * nodeScale;
        const divIn = FIB_I32[Math.min(28, cfg.gradDivInOrd + stage)] * nodeScale;
        const capHead = Math.max(2, cfg.stepCapHead - (stage === 2 ? 1 : 0));
        const capMp = Math.max(2, cfg.stepCapMp - (stage === 2 ? 1 : 0));
        const capIn = Math.max(2, cfg.stepCapIn - (stage === 2 ? 1 : 0));

        const totalMpCells = L.numLayers * L.mpStride;
        const wgUpdMp = Math.ceil(totalMpCells / 64);

        const numBatches = Math.ceil(N_train / L.B);
        const ringHost = new Uint32Array((40 * PARAMS_SLOT_BYTES) / 4);

        for (let bi = 0; bi < numBatches; bi++) {
            const batchOffset = bi * L.B;
            const curB = Math.min(L.B, N_train - batchOffset);
            let slot = 0;

            const baseOpts = {
                batchSize: curB, batchOffset, dsCount: N_train, epoch, evalMode: false,
                divHead, divMp, divIn, capHead, capMp, capIn
            };

            const slotEnc = slot++; this._writeParamsSlot(ringHost, slotEnc, { ...baseOpts, curHop: 0 });
            const slotFwdPool = [];
            const slotFwdHop = [];
            for (let t = 0; t < L.numHops; t++) {
                const sp = slot++; this._writeParamsSlot(ringHost, sp, { ...baseOpts, curHop: t });
                slotFwdPool.push(sp);
                slotFwdHop.push(sp);
            }
            const slotFinalPool = slot++; this._writeParamsSlot(ringHost, slotFinalPool, { ...baseOpts, curHop: L.numHops });
            const slotBwd = [];
            for (let t = L.numHops - 1; t >= 0; t--) {
                const sb = slot++; this._writeParamsSlot(ringHost, sb, { ...baseOpts, curHop: t });
                slotBwd.push({ hop0: t, slot: sb });
            }

            dev.queue.writeBuffer(b.paramsRingBuf, 0, ringHost.subarray(0, (slot * PARAMS_SLOT_BYTES) / 4));

            const enc = dev.createCommandEncoder();
            const pass = enc.beginComputePass();

            pass.setBindGroup(0, b.bgTrain, [slotEnc * PARAMS_SLOT_BYTES]);
            pass.setPipeline(p.fwdEnc);
            pass.dispatchWorkgroups(curB, L.N);

            const nodeTiles = Math.ceil(L.N / 32);
            for (let t = 0; t < L.numHops; t++) {
                pass.setBindGroup(0, b.bgTrain, [slotFwdPool[t] * PARAMS_SLOT_BYTES]);
                pass.setPipeline(p.pool);
                pass.dispatchWorkgroups(curB);
                pass.setPipeline(p.fwdHop);
                pass.dispatchWorkgroups(curB, nodeTiles);
            }

            pass.setBindGroup(0, b.bgTrain, [slotFinalPool * PARAMS_SLOT_BYTES]);
            pass.setPipeline(p.pool);
            pass.dispatchWorkgroups(curB);
            pass.setPipeline(p.headLoss);
            pass.dispatchWorkgroups(curB);

            for (const entry of slotBwd) {
                pass.setBindGroup(0, b.bgTrain, [entry.slot * PARAMS_SLOT_BYTES]);
                pass.setPipeline(p.bwdPrep);
                pass.dispatchWorkgroups(curB);
                pass.setPipeline(p.bwdHop);
                pass.dispatchWorkgroups(curB, L.N);
            }

            pass.setBindGroup(0, b.bgTrain, [slotEnc * PARAMS_SLOT_BYTES]);
            pass.setPipeline(p.updHeadsIn);
            pass.dispatchWorkgroups(1);
            pass.setPipeline(p.updMp);
            pass.dispatchWorkgroups(wgUpdMp);

            pass.end();
            dev.queue.submit([enc.finish()]);
        }
        await dev.queue.onSubmittedWorkDone();
    }

    applyHyperparams(patch = {}) {
        const mutableKeys = [
            'polMargin', 'valWeight', 'gradDivHeadOrd', 'gradDivMpOrd', 'gradDivInOrd',
            'stepCapHead', 'stepCapMp', 'stepCapIn', 'dirtySlots', 'maxWeightOrd'
        ];
        for (const k of mutableKeys) {
            if (patch[k] !== undefined) this.config[k] = patch[k];
        }
    }

    async inferBatch(customSamples) {
        const dev = this.device;
        const L = this._layout;
        const b = this._buffers;
        const M = customSamples.length;
        if (M === 0) return { polLogitsFlat: new Int32Array(0), valPreds: new Int32Array(0), inferMs: 0 };

        const dsData = packGraphDataset(customSamples, L.N);
        const needBytes = Math.max(16, (dsData.byteLength + 15) & ~15);
        if (!b.inferDsBuf || b.inferDsBuf.size < needBytes) {
            if (b.inferDsBuf?.destroy) b.inferDsBuf.destroy();
            b.inferDsBuf = dev.createBuffer({
                size: needBytes,
                usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST
            });
            b.bgInfer = b.makeBg(b.inferDsBuf);
        }
        dev.queue.writeBuffer(b.inferDsBuf, 0, dsData);
        return this._runEvalPass(b.bgInfer, M);
    }

    async evaluateBatch(customSamples) {
        return this.inferBatch(customSamples);
    }

    async evaluate(split = 'test') {
        const samples = split === 'train' ? this._trainSamples : (split === 'val' ? this._valSamples : this._testSamples);
        const bg = split === 'train' ? this._buffers.bgTrain : (split === 'val' ? this._buffers.bgVal : this._buffers.bgTest);
        const { polLogitsFlat, valPreds, inferMs } = await this._runEvalPass(bg, samples.length);

        const N = this._layout.N;
        const A = N + 1;
        let winOk = 0;
        let scoreAbsErr = 0;
        let top1Ok = 0;
        let top3Ok = 0;
        let top5Ok = 0;
        let polCount = 0;

        for (let i = 0; i < samples.length; i++) {
            const s = samples[i];
            const vp = valPreds[i];
            if ((vp > 0) === s.blackWins) winOk++;
            const predHalf = Math.round(vp / 28);
            scoreAbsErr += Math.abs(predHalf - s.scoreHalfPts);

            if (s.bestMove <= N) {
                polCount++;
                const base = i * A;
                const legalMoves = [];
                for (let m = 0; m <= N; m++) {
                    if (isSampleMoveLegal(s, m)) {
                        legalMoves.push({ m, sc: polLogitsFlat[base + m] });
                    }
                }
                legalMoves.sort((a, b2) => (b2.sc - a.sc) || (a.m - b2.m));
                if (legalMoves[0]?.m === s.bestMove) top1Ok++;
                if (legalMoves.slice(0, 3).some((x) => x.m === s.bestMove)) top3Ok++;
                if (legalMoves.slice(0, 5).some((x) => x.m === s.bestMove)) top5Ok++;
            }
        }

        const denom = Math.max(1, samples.length);
        const pDenom = Math.max(1, polCount);
        return {
            winAcc: +((winOk * 100) / denom).toFixed(2),
            scoreMaeHalfPts: +(scoreAbsErr / denom).toFixed(2),
            top1Acc: +((top1Ok * 100) / pDenom).toFixed(2),
            top3Acc: +((top3Ok * 100) / pDenom).toFixed(2),
            top5Acc: +((top5Ok * 100) / pDenom).toFixed(2),
            polLogitsFlat,
            valPreds,
            inferMs
        };
    }

    async _runEvalPass(bg, totalSamples) {
        const dev = this.device;
        const L = this._layout;
        const p = this._pipelines;
        const b = this._buffers;
        const A = L.N + 1;
        const chunkMax = L.evalChunk;

        const polLogitsFlat = new Int32Array(totalSamples * A);
        const valPreds = new Int32Array(totalSamples);
        const needReadBytes = Math.max(16, chunkMax * (A + 1) * 4);
        if (!b.readPolBuf || b.readPolBuf.size < needReadBytes) {
            if (b.readPolBuf?.destroy) b.readPolBuf.destroy();
            b.readPolBuf = dev.createBuffer({ size: needReadBytes, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
        }
        const readAll = b.readPolBuf;
        if (!this._evalRingHost) this._evalRingHost = new Uint32Array((32 * PARAMS_SLOT_BYTES) / 4);
        const ringHost = this._evalRingHost;
        const nodeTiles = Math.ceil(L.N / 32);

        const t0 = performance.now();
        for (let start = 0; start < totalSamples; start += chunkMax) {
            const curB = Math.min(chunkMax, totalSamples - start);
            let slot = 0;
            const baseOpts = {
                batchSize: curB, batchOffset: start, dsCount: totalSamples, epoch: 1, evalMode: true,
                divHead: 610, divMp: 987, divIn: 610, capHead: 2, capMp: 2, capIn: 2
            };
            const slotEnc = slot++; this._writeParamsSlot(ringHost, slotEnc, { ...baseOpts, curHop: 0 });
            const slotHops = [];
            for (let t = 0; t < L.numHops; t++) {
                const st = slot++; this._writeParamsSlot(ringHost, st, { ...baseOpts, curHop: t });
                slotHops.push(st);
            }
            const slotFinal = slot++; this._writeParamsSlot(ringHost, slotFinal, { ...baseOpts, curHop: L.numHops });
            dev.queue.writeBuffer(b.paramsRingBuf, 0, ringHost.subarray(0, (slot * PARAMS_SLOT_BYTES) / 4));

            const enc = dev.createCommandEncoder();
            const pass = enc.beginComputePass();
            pass.setBindGroup(0, bg, [slotEnc * PARAMS_SLOT_BYTES]);
            pass.setPipeline(p.fwdEnc);
            pass.dispatchWorkgroups(curB, L.N);
            for (let t = 0; t < L.numHops; t++) {
                pass.setBindGroup(0, bg, [slotHops[t] * PARAMS_SLOT_BYTES]);
                pass.setPipeline(p.pool);
                pass.dispatchWorkgroups(curB);
                pass.setPipeline(p.fwdHop);
                pass.dispatchWorkgroups(curB, nodeTiles);
            }
            pass.setBindGroup(0, bg, [slotFinal * PARAMS_SLOT_BYTES]);
            pass.setPipeline(p.pool);
            pass.dispatchWorkgroups(curB);
            pass.setPipeline(p.headLoss);
            pass.dispatchWorkgroups(curB);
            pass.end();

            const polOffBytes = L.offRest * 4;
            const totalCopyBytes = curB * (A + 1) * 4;
            enc.copyBufferToBuffer(b.actBuf, polOffBytes, readAll, 0, totalCopyBytes);
            dev.queue.submit([enc.finish()]);

            await readAll.mapAsync(GPUMapMode.READ, 0, totalCopyBytes);
            const mapped = new Int32Array(readAll.getMappedRange(0, totalCopyBytes));
            const polLen = curB * A;
            polLogitsFlat.set(mapped.subarray(0, polLen), start * A);
            valPreds.set(mapped.subarray(polLen, polLen + curB), start);
            readAll.unmap();
        }
        const inferMs = performance.now() - t0;
        return { polLogitsFlat, valPreds, inferMs };
    }

    async swapTopologyInference(topology, configOverride = {}) {
        return this.swapTopologyAndDatasets(topology, [], [], [], {
            batchSize: Math.min(this.config.batchSize ?? 16, 16),
            ...configOverride
        });
    }

    async snapshotBestWeights() {
        const dev = this.device;
        const b = this._buffers;
        if (!this._snapPacked) {
            this._snapPacked = dev.createBuffer({ size: b.wPackedBuf.size, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC });
            this._snapVal = dev.createBuffer({ size: b.wValBuf.size, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC });
        }
        const enc = dev.createCommandEncoder();
        enc.copyBufferToBuffer(b.wPackedBuf, 0, this._snapPacked, 0, b.wPackedBuf.size);
        enc.copyBufferToBuffer(b.wValBuf, 0, this._snapVal, 0, b.wValBuf.size);
        dev.queue.submit([enc.finish()]);
        await dev.queue.onSubmittedWorkDone();
    }

    async restoreBestWeights() {
        if (!this._snapPacked || !this._snapVal) return;
        const dev = this.device;
        const b = this._buffers;
        const enc = dev.createCommandEncoder();
        enc.copyBufferToBuffer(this._snapPacked, 0, b.wPackedBuf, 0, b.wPackedBuf.size);
        enc.copyBufferToBuffer(this._snapVal, 0, b.wValBuf, 0, b.wValBuf.size);
        dev.queue.submit([enc.finish()]);
        await dev.queue.onSubmittedWorkDone();
    }

    /**
     * Reads back the exact live GPU Dirty Dorf packed weights (`wPacked`) and decoded integer
     * weights (`wVal`), returning a self-contained JSON-serializable checkpoint ready for
     * browser WebGPU or pure-integer CPU loading.
     */
    async exportCheckpoint(meta = {}) {
        if (!this._buffers?.wPackedBuf || !this._layout) {
            throw new Error('GoldenGraphWebGPU.exportCheckpoint: engine is not initialized');
        }
        const dev = this.device;
        const b = this._buffers;
        const L = this._layout;
        const cfg = this.config;

        const readPacked = dev.createBuffer({
            size: b.wPackedBuf.size,
            usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ
        });
        const readVal = dev.createBuffer({
            size: b.wValBuf.size,
            usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ
        });

        const enc = dev.createCommandEncoder();
        enc.copyBufferToBuffer(b.wPackedBuf, 0, readPacked, 0, b.wPackedBuf.size);
        enc.copyBufferToBuffer(b.wValBuf, 0, readVal, 0, b.wValBuf.size);
        dev.queue.submit([enc.finish()]);

        await Promise.all([readPacked.mapAsync(GPUMapMode.READ), readVal.mapAsync(GPUMapMode.READ)]);
        const wPacked = new Uint32Array(readPacked.getMappedRange(0, L.totalWeights * 16).slice(0));
        const wVal = new Int32Array(readVal.getMappedRange(0, L.totalWeights * 4).slice(0));
        readPacked.unmap();
        readVal.unmap();
        readPacked.destroy();
        readVal.destroy();

        let nonZeroCount = 0;
        let maxAbsVal = 0;
        let totalActiveSlots = 0;
        const slotsCap = Math.max(2, Math.min(16, cfg.dirtySlots | 0));
        for (let i = 0; i < L.totalWeights; i++) {
            const v = wVal[i];
            if (v !== 0) {
                nonZeroCount++;
                const av = Math.abs(v);
                if (av > maxAbsVal) maxAbsVal = av;
            }
            const base = i * 4;
            for (let j = 0; j < slotsCap; j++) {
                const w = wPacked[base + (j >> 2)];
                const ord = (w >>> ((j & 3) * 5)) & 31;
                if (ord >= 2) totalActiveSlots++;
            }
        }

        const checksum = computeWeightChecksum(wPacked, wVal);
        return {
            format: GOLDEN_GNN_CHECKPOINT_FORMAT,
            version: 1,
            createdAt: new Date().toISOString(),
            endianness: 'little',
            checksum,
            architecture: {
                hiddenDim: L.D,
                numNodeFeatures: L.F_in,
                numHops: L.numHops,
                weightTied: L.weightTied !== 0,
                numLayers: L.numLayers,
                dirtySlots: cfg.dirtySlots | 0,
                maxWeightOrd: cfg.maxWeightOrd | 0,
                polMargin: cfg.polMargin | 0,
                valWeight: cfg.valWeight | 0,
                mulMode: cfg.mulMode || 'i32_mac',
                totalWeights: L.totalWeights,
                offsets: {
                    offWIn: L.offWIn,
                    offBIn: L.offBIn,
                    offWMp: L.offWMp,
                    mpStride: L.mpStride,
                    offWPol: L.offWPol,
                    offBPol: L.offBPol,
                    offWPass: L.offWPass,
                    offBPass: L.offBPass,
                    offWValAvg: L.offWValAvg,
                    offWValMax: L.offWValMax,
                    offBVal: L.offBVal
                }
            },
            weightStats: {
                totalWeights: L.totalWeights,
                nonZeroWeights: nonZeroCount,
                sparsityPct: +(((L.totalWeights - nonZeroCount) * 100) / Math.max(1, L.totalWeights)).toFixed(2),
                maxAbsWeight: maxAbsVal,
                avgActiveFibSlots: +(totalActiveSlots / Math.max(1, nonZeroCount)).toFixed(2)
            },
            meta,
            weights: {
                wPackedEncoding: 'base64-u32le',
                wValEncoding: 'base64-i32le',
                wPackedBase64: encodeUint32LEBase64(wPacked),
                wValBase64: encodeInt32LEBase64(wVal)
            }
        };
    }

    /**
     * Loads a previously exported checkpoint directly onto WebGPU for immediate inference
     * or continued fine-tuning on any target graph topology (5x5..19x19).
     */
    loadCheckpoint(checkpoint, topology, configOverride = {}) {
        const parsed = decodeCheckpointWeights(checkpoint);
        const arch = parsed.architecture;
        const loadCfg = {
            hiddenDim: arch.hiddenDim,
            numNodeFeatures: arch.numNodeFeatures,
            numHops: configOverride.numHops ?? arch.numHops,
            weightTied: arch.weightTied,
            dirtySlots: arch.dirtySlots,
            maxWeightOrd: arch.maxWeightOrd,
            polMargin: arch.polMargin,
            valWeight: arch.valWeight,
            mulMode: arch.mulMode || 'i32_mac',
            batchSize: configOverride.batchSize ?? (topology.numNodes > 120 ? 16 : 32),
            maxEvalChunk: configOverride.maxEvalChunk ?? (topology.numNodes > 120 ? 32 : 128),
            ...configOverride
        };

        this.setup(topology, [], [], [], loadCfg);
        if (this._layout.totalWeights !== arch.totalWeights) {
            throw new Error(
                `GoldenGraphWebGPU.loadCheckpoint: layout mismatch (${this._layout.totalWeights} vs ${arch.totalWeights})`
            );
        }
        this.device.queue.writeBuffer(this._buffers.wPackedBuf, 0, parsed.wPacked);
        this.device.queue.writeBuffer(this._buffers.wValBuf, 0, parsed.wVal);
        this.device.queue.writeBuffer(this._buffers.remBuf, 0, new Int32Array(arch.totalWeights));
        return this;
    }

    static async fromCheckpoint(device, checkpoint, topology, configOverride = {}) {
        const engine = new GoldenGraphWebGPUEngine(device);
        await engine.initPipelines();
        engine.loadCheckpoint(checkpoint, topology, configOverride);
        return engine;
    }

    releaseBuffers() {
        const b = this._buffers;
        if (b) {
            for (const k of [
                'topoBuf', 'wPackedBuf', 'wValBuf', 'remBuf', 'actBuf', 'paramsRingBuf',
                'dsTrainBuf', 'dsValBuf', 'dsTestBuf', 'inferDsBuf', 'readPolBuf', 'readValBuf'
            ]) {
                if (b[k]?.destroy) b[k].destroy();
            }
        }
        if (this._snapPacked) { this._snapPacked.destroy(); this._snapPacked = null; }
        if (this._snapVal) { this._snapVal.destroy(); this._snapVal = null; }
        this._buffers = {};
    }

    destroy() {
        this.releaseBuffers();
    }
}

export const GOLDEN_GNN_CHECKPOINT_FORMAT = 'numerak-golden-go-gnn-v1';
export const GOLDEN_GNN_CHECKPOINT_V2_FORMAT = 'numerak-golden-gnn-v2';

const B64_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const B64_LOOKUP = (() => {
    const t = new Int16Array(128).fill(-1);
    for (let i = 0; i < B64_ALPHABET.length; i++) t[B64_ALPHABET.charCodeAt(i)] = i;
    return t;
})();

export function encodeBytesBase64(bytes) {
    let out = '';
    const n = bytes.length;
    for (let i = 0; i < n; i += 3) {
        const b0 = bytes[i];
        const b1 = i + 1 < n ? bytes[i + 1] : 0;
        const b2 = i + 2 < n ? bytes[i + 2] : 0;
        const trip = (b0 << 16) | (b1 << 8) | b2;
        out += B64_ALPHABET[(trip >>> 18) & 63];
        out += B64_ALPHABET[(trip >>> 12) & 63];
        out += (i + 1 < n) ? B64_ALPHABET[(trip >>> 6) & 63] : '=';
        out += (i + 2 < n) ? B64_ALPHABET[trip & 63] : '=';
    }
    return out;
}

export function decodeBase64Bytes(str) {
    const clean = str.replace(/\s+/g, '');
    const len = clean.length;
    if ((len & 3) !== 0) throw new Error('Invalid base64 checkpoint payload length');
    let pad = 0;
    if (len >= 2 && clean[len - 1] === '=') pad++;
    if (len >= 2 && clean[len - 2] === '=') pad++;
    const out = new Uint8Array(((len >>> 2) * 3) - pad);
    let p = 0;
    for (let i = 0; i < len; i += 4) {
        const c0 = B64_LOOKUP[clean.charCodeAt(i)];
        const c1 = B64_LOOKUP[clean.charCodeAt(i + 1)];
        const c2 = clean[i + 2] === '=' ? 0 : B64_LOOKUP[clean.charCodeAt(i + 2)];
        const c3 = clean[i + 3] === '=' ? 0 : B64_LOOKUP[clean.charCodeAt(i + 3)];
        const trip = (c0 << 18) | (c1 << 12) | (c2 << 6) | c3;
        out[p++] = (trip >>> 16) & 255;
        if (clean[i + 2] !== '=') out[p++] = (trip >>> 8) & 255;
        if (clean[i + 3] !== '=') out[p++] = trip & 255;
    }
    return out;
}

function encodeUint32LEBase64(u32Arr) {
    const bytes = new Uint8Array(u32Arr.length * 4);
    const dv = new DataView(bytes.buffer);
    for (let i = 0; i < u32Arr.length; i++) dv.setUint32(i * 4, u32Arr[i], true);
    return encodeBytesBase64(bytes);
}

function encodeInt32LEBase64(i32Arr) {
    const bytes = new Uint8Array(i32Arr.length * 4);
    const dv = new DataView(bytes.buffer);
    for (let i = 0; i < i32Arr.length; i++) dv.setInt32(i * 4, i32Arr[i], true);
    return encodeBytesBase64(bytes);
}

function decodeUint32LEBase64(b64) {
    const bytes = decodeBase64Bytes(b64);
    const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const out = new Uint32Array(bytes.byteLength >>> 2);
    for (let i = 0; i < out.length; i++) out[i] = dv.getUint32(i * 4, true);
    return out;
}

function decodeInt32LEBase64(b64) {
    const bytes = decodeBase64Bytes(b64);
    const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const out = new Int32Array(bytes.byteLength >>> 2);
    for (let i = 0; i < out.length; i++) out[i] = dv.getInt32(i * 4, true);
    return out;
}

export function computeWeightChecksum(wPacked, wVal) {
    let h = 2166136261 >>> 0;
    for (let i = 0; i < wPacked.length; i++) {
        h = Math.imul(h ^ wPacked[i], 16777619) >>> 0;
    }
    for (let i = 0; i < wVal.length; i++) {
        h = Math.imul(h ^ (wVal[i] >>> 0), 16777619) >>> 0;
    }
    return h.toString(16).padStart(8, '0');
}

export function decodeCheckpointWeights(checkpoint) {
    if (!checkpoint || (checkpoint.format !== GOLDEN_GNN_CHECKPOINT_FORMAT && checkpoint.format !== GOLDEN_GNN_CHECKPOINT_V2_FORMAT)) {
        throw new Error(`Unsupported Golden GNN checkpoint format: ${checkpoint?.format}`);
    }
    const arch = checkpoint.architecture;
    const wPacked = decodeUint32LEBase64(checkpoint.weights.wPackedBase64);
    const wVal = decodeInt32LEBase64(checkpoint.weights.wValBase64);
    if (wVal.length !== arch.totalWeights || wPacked.length !== arch.totalWeights * 4) {
        throw new Error('Checkpoint weight array length mismatch');
    }
    if (checkpoint.checksum) {
        const got = computeWeightChecksum(wPacked, wVal);
        if (got !== checkpoint.checksum) {
            throw new Error(`Checkpoint checksum mismatch: expected ${checkpoint.checksum}, got ${got}`);
        }
    }
    return { architecture: arch, wPacked, wVal };
}

/**
 * Pure-Integer (`i32`) CPU Inference Twin for GoldenGraphWebGPU.
 *
 * Executes the exact bit-for-bit integer arithmetic of `WGSL_GNN_FWD_ENC`, `WGSL_GNN_POOL`,
 * `WGSL_GNN_FWD_HOP`, and `WGSL_GNN_HEAD_LOSS` directly from a saved checkpoint JSON.
 * Enables zero-WebGPU browser or Node playback with zero floating-point drift.
 */
export class GoldenGraphCPUInference {
    constructor(checkpoint, topology, configOverride = {}) {
        const parsed = decodeCheckpointWeights(checkpoint);
        this.architecture = parsed.architecture;
        this.wVal = parsed.wVal;
        this.wPacked = parsed.wPacked;
        this.offsets = parsed.architecture.offsets;
        this.D = parsed.architecture.hiddenDim | 0;
        this.F_in = parsed.architecture.numNodeFeatures | 0;
        this.weightTied = !!parsed.architecture.weightTied;
        this.numHops = configOverride.numHops ?? parsed.architecture.numHops;
        this.mulMode = configOverride.mulMode ?? parsed.architecture.mulMode ?? 'i32_mac';
        this.swapTopology(topology, { numHops: this.numHops });
    }

    static fromCheckpoint(checkpoint, topology, configOverride = {}) {
        return new GoldenGraphCPUInference(checkpoint, topology, configOverride);
    }

    swapTopology(topology, { numHops = null } = {}) {
        this.N = topology.numNodes | 0;
        if (numHops !== null && this.weightTied) {
            this.numHops = Math.max(1, Math.min(8, numHops | 0));
        }
        const N = this.N;
        this._e0 = Array.from({ length: N }, () => []);
        this._e1 = Array.from({ length: N }, () => []);
        for (const [u, v] of topology.edgesType0) this._e0[u].push(v);
        for (const [u, v] of topology.edgesType1) this._e1[u].push(v);
    }

    async inferBatch(samples) {
        const t0 = performance.now();
        const M = samples.length;
        const N = this.N;
        const D = this.D;
        const F_in = this.F_in;
        const T = this.numHops;
        const A = N + 1;
        const w = this.wVal;
        const off = this.offsets;
        const dd = D * D;
        const useGloat252 = this.mulMode === 'gloat16_uniform';
        const scaleAcc = (acc, shBits) => {
            if (acc === 0) return 0;
            return useGloat252 ? glogDivI32PreJS(acc, shBits * GLOG_Q12_TWO) : (acc >> shBits);
        };

        const polLogitsFlat = new Int32Array(M * A);
        const valPreds = new Int32Array(M);
        const hCur = new Int32Array(N * D);
        const hNext = new Int32Array(N * D);
        const mg = new Int32Array(D);
        const mx = new Int32Array(D);
        const m0 = new Int32Array(D);
        const m1 = new Int32Array(D);
        const e0 = this._e0;
        const e1 = this._e1;

        for (let s = 0; s < M; s++) {
            const feats = samples[s].featMasks;

            // 1. Input Node Encoder (exact match to gnn_fwd_enc)
            for (let u = 0; u < N; u++) {
                const feat = feats[u] >>> 0;
                const uOff = u * D;
                for (let d = 0; d < D; d++) {
                    let acc = w[off.offBIn + d];
                    const wBase = off.offWIn + d * F_in;
                    for (let f = 0; f < F_in; f++) {
                        if (((feat >>> f) & 1) !== 0) acc = (acc + w[wBase + f]) | 0;
                    }
                    hCur[uOff + d] = acc < 0 ? 0 : (acc > 512 ? 512 : acc);
                }
            }

            // 2. T Message-Passing Hops (exact match to gnn_pool + gnn_fwd_hop)
            for (let hop = 0; hop < T; hop++) {
                for (let d = 0; d < D; d++) {
                    let sumV = 0;
                    for (let u = 0; u < N; u++) sumV = (sumV + hCur[u * D + d]) | 0;
                    mg[d] = Math.trunc(sumV / Math.max(1, N)) | 0;
                }

                const layer = this.weightTied ? 0 : hop;
                const wb = off.offWMp + layer * off.mpStride;

                for (let u = 0; u < N; u++) {
                    const uOff = u * D;
                    const nb0 = e0[u];
                    const nb1 = e1[u];
                    for (let d = 0; d < D; d++) {
                        let s0 = 0;
                        for (let e = 0; e < nb0.length; e++) s0 = (s0 + hCur[nb0[e] * D + d]) | 0;
                        m0[d] = s0 >> 1;
                        let s1 = 0;
                        for (let e = 0; e < nb1.length; e++) s1 = (s1 + hCur[nb1[e] * D + d]) | 0;
                        m1[d] = s1 >> 1;
                    }

                    for (let d = 0; d < D; d++) {
                        const wSelfRow = wb + d * D;
                        const wE0Row = wb + dd + d * D;
                        const wE1Row = wb + 2 * dd + d * D;
                        const wGlobRow = wb + 3 * dd + d * D;
                        const bIdx = wb + 4 * dd + d;

                        let acc = 0;
                        for (let k = 0; k < D; k++) {
                            acc = (acc + Math.imul(w[wSelfRow + k], hCur[uOff + k])) | 0;
                            acc = (acc + Math.imul(w[wE0Row + k], m0[k])) | 0;
                            acc = (acc + Math.imul(w[wE1Row + k], m1[k])) | 0;
                            acc = (acc + Math.imul(w[wGlobRow + k], mg[k])) | 0;
                        }
                        const delta = (scaleAcc(acc, 8) + w[bIdx]) | 0;
                        const cDelta = delta < -256 ? -256 : (delta > 256 ? 256 : delta);
                        const nxt = (hCur[uOff + d] + cDelta) | 0;
                        hNext[uOff + d] = nxt < 0 ? 0 : (nxt > 512 ? 512 : nxt);
                    }
                }
                hCur.set(hNext);
            }

            // 3. Final Pool + Policy & Value Heads (exact match to gnn_pool + gnn_head_loss)
            for (let d = 0; d < D; d++) {
                let sumV = 0;
                let maxV = -1;
                for (let u = 0; u < N; u++) {
                    const v = hCur[u * D + d];
                    sumV = (sumV + v) | 0;
                    if (v > maxV) maxV = v;
                }
                mg[d] = Math.trunc(sumV / Math.max(1, N)) | 0;
                mx[d] = maxV < 0 ? 0 : maxV;
            }

            const pBase = s * A;
            for (let u = 0; u < N; u++) {
                const uOff = u * D;
                let acc = 0;
                for (let d = 0; d < D; d++) acc = (acc + Math.imul(w[off.offWPol + d], hCur[uOff + d])) | 0;
                polLogitsFlat[pBase + u] = (scaleAcc(acc, 7) + w[off.offBPol]) | 0;
            }

            let accPass = 0;
            let accVal = 0;
            for (let d = 0; d < D; d++) {
                accPass = (accPass + Math.imul(w[off.offWPass + d], mg[d])) | 0;
                accVal = (accVal + Math.imul(w[off.offWValAvg + d], mg[d]) + Math.imul(w[off.offWValMax + d], mx[d])) | 0;
            }
            polLogitsFlat[pBase + N] = (scaleAcc(accPass, 7) + w[off.offBPass]) | 0;
            valPreds[s] = (scaleAcc(accVal, 7) + w[off.offBVal]) | 0;
        }

        return { polLogitsFlat, valPreds, inferMs: performance.now() - t0 };
    }

    destroy() {}
}

