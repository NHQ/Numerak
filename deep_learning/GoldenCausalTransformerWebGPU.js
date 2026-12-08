/**
 * Pure-Integer Multi-Layer Causal Golden Transformer + DeepCrossAttention (DCA) + Cassini-Rotor SSM on WebGPU.
 *
 * Every weight and bias (W_emb, W_Q, W_K, W_V, W_O, b_rel, b_grn, w_grn, W_FF1, W_FF2, W_SSM, W_out + biases)
 * is stored as a packed Dirty-Dorf cell (`vec4<u32>` = 2..12 Fibonacci ordinals `+- sum F_{r_j}`)
 * with lossless Euclidean remainder accumulation (`rem_buf`) and Golden L1-adaptive updates
 * (`mwn_golden_divrem_i32` + `reshape_dirty_cell`: up-shift, subduction, superduction).
 *
 * Implements Pure-Integer Golden DeepCrossAttention (`enableDCA: true`, Heddes et al. ICML 2025):
 *   - Un-diluted depth stack G_{l+1} = [g_0, g_1, ..., g_l] stored in `off_h_layer(0..L)`
 *   - Independent Dirty-Dorf GRN-v3 depth-and-channel mixers + zero-init ReLU gates for Q, K, V, FFN, and Readout.
 */

import { FIB_I32 } from './GoldenBoltzmann.js';
import { WGSL_MWN_GOLDEN_ARITH } from '../engine/wgsl_libs/mwn_golden_arith.js';
import { WGSL_MWN_GLOG_ARITH } from '../engine/wgsl_libs/mwn_glog_arith.js';
import { WGSL_GOLDEN_GLOAT } from '../codec/GoldenGloat.js';

export const CAUSAL_MAX_VOCAB_POSITIVE = 256;
export const CAUSAL_MAX_SEQ_POSITIVE = 512;

export const DEFAULT_CAUSAL_TF_CONFIG = {
  inMode: 'patch49',        // 'patch49' (16 disjoint 7x7 slots from 28x28) | 'tokens' (discrete IDs <= 256)
  vocabSize: 32,            // Token vocab size when inMode === 'tokens' (positive ceiling <= 256)
  patchDim: 49,             // Used when inMode === 'patch49'
  seqLen: 16,               // Causal sequence length T (GPU attention & RoPE up to CAUSAL_MAX_SEQ_POSITIVE = 512)
  dModel: 48,               // Residual stream width D (multiple of numHeads * 2; <= 256)
  numHeads: 4,              // Attention heads H (headDim = dModel / numHeads)
  ffnDim: 96,               // Position-wise Golden FFN inner width F
  numLayers: 2,             // Stacked causal Transformer blocks L (1..4)
  numClasses: 10,           // Output classes K (2..512 on GPU, including 256 AST vocab & 385/386 factored gloat16 heads)
  enableAttention: true,    // Toggle causal MH-Attention sub-block
  enableFFN: true,          // Toggle position-wise Golden FFN sub-block
  enablePisanoRoPE: true,   // Toggle sequence Pisano-RoPE + causal lag bias
  enableCassiniSSM: false,  // Toggle 5-channel symplectic Cassini-Rotor SSM side-channel
  enableDCA: true,          // Toggle Golden DeepCrossAttention (GRN-v3 un-diluted depth stack vs standard additive ResNet)
  mimeticInit: true,        // Domain-general Mimetic Self-Attention init
  mulMode: 'i32_mac',       // 'i32_mac' | 'lucas_butterfly' | 'gloat16_uniform' (Pure-Golden Q12/GLOAT16 rung scaling)
  dirtySlots: 6,            // 2..12 Fibonacci limbs per Dirty-Dorf weight cell
  maxWeightOrd: 13,         // F_13 = 233 ceiling per weight cell
  actCap: 1597,             // Fibonacci F_17 symmetric activation clamp
  attnTau: 28,              // Golden phi-exponential attention temperature
  outTau: 21,               // Output Golden phi-softmax temperature
  batchSize: 128,
  lrMultEmb: 8,             // Integer L1-RMSProp divisor multiplier (W_emb)
  lrMultAttn: 14,           // Integer L1-RMSProp divisor multiplier (Q/K/V/O/GRN)
  lrMultFfn: 6,             // Integer L1-RMSProp divisor multiplier (FFN/SSM)
  lrMultOut: 2,             // Integer L1-RMSProp divisor multiplier (W_out)
  stepCap: 3,               // Max single-step Fibonacci ordinal jump (F_3 = 2)
  seed: 1597
};

const TF_PARAMS_WORDS = 64;
const MAX_DCA_LAYERS = 4;

function makeRNG(seed = 1597) {
  let s = (seed >>> 0) || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return s >>> 0;
  };
}

function packDirtyWord0JS(signVal, ord) {
  if (!signVal || ord < 2) return 0;
  const sc = signVal > 0 ? 1 : 2;
  return ((ord & 31) | (sc << 20)) >>> 0;
}

function log2FloorPow2(v) {
  let sh = 0;
  let n = Math.max(1, v | 0);
  while ((1 << (sh + 1)) <= n) sh++;
  return sh;
}

const WGSL_TF_COMMON = /* wgsl */ `
${WGSL_MWN_GOLDEN_ARITH}
${WGSL_MWN_GLOG_ARITH}
${WGSL_GOLDEN_GLOAT}

const FIB_F22_CAP: i32 = 17711;

struct TfParams {
  in_mode: u32,
  vocab_or_patch: u32,
  seq_len: u32,
  d_model: u32,

  num_heads: u32,
  head_dim: u32,
  ffn_dim: u32,
  num_layers: u32,

  num_classes: u32,
  batch_size: u32,
  batch_offset: u32,
  total_samples: u32,

  words_per_sample: u32,
  off_labels: u32,
  eval_mode: u32,
  cur_layer: u32,

  enable_attn: u32,
  enable_ffn: u32,
  enable_rope: u32,
  enable_ssm: u32,

  mul_mode: u32,
  dirty_slots: u32,
  max_weight_ord: i32,
  act_cap: i32,

  attn_tau: i32,
  out_tau: i32,
  proj_shift: u32,
  qk_shift: u32,

  ff2_shift: u32,
  head_shift: u32,
  div_emb: i32,
  div_attn: i32,

  div_ffn: i32,
  div_out: i32,
  step_cap: i32,
  epoch_seed: u32,

  off_w_emb: u32,
  off_b_emb: u32,
  off_layers_w: u32,
  layer_w_stride: u32,

  off_w_out: u32,
  off_b_out: u32,
  off_h_all: u32,
  off_layer_act: u32,

  layer_act_stride: u32,
  off_g_h_all: u32,
  off_bwd_scratch: u32,
  off_logits: u32,

  off_err_out: u32,
  max_b: u32,
  coprime_step: u32,
  total_w_cells: u32,

  enable_dca: u32,
  head_stride: u32,
  pad1: u32,
  pad2: u32,
};

@group(0) @binding(0) var<uniform> P: TfParams;
@group(0) @binding(1) var<storage, read> ds_buf: array<u32>;
@group(0) @binding(2) var<storage, read_write> w_packed: array<vec4<u32>>;
@group(0) @binding(3) var<storage, read_write> w_val: array<i32>;
@group(0) @binding(4) var<storage, read_write> rem_buf: array<i32>;
@group(0) @binding(5) var<storage, read_write> act_buf: array<i32>;

var<private> FIB_TBL: array<i32, 35> = array<i32, 35>(
  0, 1, 1, 2, 3, 5, 8, 13, 21, 34, 55, 89, 144, 233, 377, 610, 987, 1597,
  2584, 4181, 6765, 10946, 17711, 28657, 46368, 75025, 121393, 196418,
  317811, 514229, 832040, 1346269, 2178309, 3524578, 5702887
);

var<private> PHI_EXP256: array<i32, 17> = array<i32, 17>(
  256, 158, 98, 60, 37, 23, 14, 9, 5, 3, 2, 1, 1, 0, 0, 0, 0
);

var<private> ROPE_C128: array<i32, 16> = array<i32, 16>(
  128, 118, 91, 49, 0, -49, -91, -118, -128, -118, -91, -49, 0, 49, 91, 118
);
var<private> ROPE_S128: array<i32, 16> = array<i32, 16>(
  0, 49, 91, 118, 128, 118, 91, 49, 0, -49, -91, -118, -128, -118, -91, -49
);

var<private> CASSINI_MODS: array<i32, 5> = array<i32, 5>(47, 25, 13, 89, 233);

fn golden_exp_phi256(diff: i32, tau: i32) -> i32 {
  if (diff <= 0) { return 256; }
  let t = max(4, tau);
  let qr = mwn_golden_divrem_i32(diff, t);
  let k = qr.x;
  if (k >= 15) { return 0; }
  let y0 = PHI_EXP256[u32(k)];
  let y1 = PHI_EXP256[u32(k + 1)];
  let interp = mwn_golden_div_i32(mul_dyn(y0 - y1, qr.y), t);
  return max(0, y0 - interp);
}

fn get_slot(c: vec4<u32>, idx: u32) -> u32 {
  let w = select(select(select(c.x, c.y, idx >= 4u), c.z, idx >= 8u), c.w, idx >= 12u);
  return (w >> ((idx & 3u) * 5u)) & 31u;
}

fn set_slot(c: ptr<function, vec4<u32>>, idx: u32, val: u32) {
  let sh = (idx & 3u) * 5u;
  let mask = ~(31u << sh);
  let v = (val & 31u) << sh;
  if (idx < 4u) { (*c).x = ((*c).x & mask) | v; }
  else if (idx < 8u) { (*c).y = ((*c).y & mask) | v; }
  else if (idx < 12u) { (*c).z = ((*c).z & mask) | v; }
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
    for (var j: u32 = 0u; j < slots; j++) {
      if (get_slot(c, j) == 0u) {
        set_slot(&c, j, u32(step_ord));
        return finalize_dirty_cell(c, s, slots);
      }
    }
    for (var i: u32 = 0u; i < slots; i++) {
      let ri = get_slot(c, i);
      if (ri < 2u || i32(ri) + 2 > m_ord) { continue; }
      for (var j: u32 = i + 1u; j < slots; j++) {
        if (get_slot(c, j) == ri + 1u) {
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
    if (cur_mag > step_v) { return pack_dirty_magnitude(s, cur_mag - step_v, m_ord, slots); }
    if (cur_mag == step_v) { return vec4<u32>(0u); }
    return pack_dirty_magnitude(-s, step_v - cur_mag, m_ord, slots);
  }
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

fn apply_dirty_update(w_idx: u32, delta_acc: i32, lr_mult: i32, min_div: i32) {
  if (delta_acc == 0) { return; }
  let ema_idx = P.total_w_cells + w_idx;
  let g = abs(delta_acc);
  var ema = rem_buf[ema_idx];
  if (ema <= 0) {
    ema = g;
  } else {
    ema = max(1, ema - ((ema + 4) >> 3u) + ((g + 4) >> 3u));
  }
  rem_buf[ema_idx] = ema;

  let m_lr = max(1, lr_mult);
  let eff_div = max(min_div, ema * m_lr);
  let rem = rem_buf[w_idx] + delta_acc;
  let qr = mwn_golden_divrem_i32(rem, eff_div);
  let q = qr.x;
  if (q != 0) {
    rem_buf[w_idx] = qr.y;
    let step_ord = clamp(fib_ord_floor(abs(q)), 2, P.step_cap);
    let dir = select(-1, 1, q > 0);
    let np = reshape_dirty_cell(w_packed[w_idx], dir, step_ord, P.max_weight_ord, P.dirty_slots);
    w_packed[w_idx] = np;
    w_val[w_idx] = eval_dirty_cell(np, P.dirty_slots);
  } else {
    rem_buf[w_idx] = rem;
  }
}

fn mul_weight_act(w_idx: u32, act_val: i32) -> i32 {
  if (act_val == 0) { return 0; }
  if (P.mul_mode == 1u) {
    return mwn_golden_mul_dirty_cell_i32(w_packed[w_idx], P.dirty_slots, act_val);
  }
  return act_val * w_val[w_idx];
}

fn mul_dyn(a: i32, b: i32) -> i32 {
  if (a == 0 || b == 0) { return 0; }
  if (P.mul_mode == 1u) {
    return mwn_golden_mul_lucas_i32(a, b);
  }
  return a * b;
}

fn scale_accum(acc: i32, sh_bits: u32) -> i32 {
  if (acc == 0) { return 0; }
  if (P.mul_mode == 2u) {
    return glog_div_i32_pre(acc, i32(sh_bits) * GLOG_Q12_TWO);
  }
  return acc >> sh_bits;
}

fn sample_idx_at(s: u32) -> u32 {
  if (P.eval_mode != 0u) { return P.batch_offset + s; }
  let k = P.batch_offset + s;
  return mwn_golden_mod_u32(mwn_golden_mul_lucas_u32(k, P.coprime_step) + P.epoch_seed, P.total_samples);
}

// Per-layer weight sub-offsets:
// W_Q(D*D), b_Q(D), W_K(D*D), b_K(D), W_V(D*D), b_V(D), W_O(D*D), b_O(D), b_rel(H*16),
// W_FF1(F*D), b_FF1(F), W_FF2(D*F), b_FF2(D), W_SSM(D*10), b_grn(16*D), w_grn(4*D)
fn lw_base(l: u32) -> u32 { return P.off_layers_w + l * P.layer_w_stride; }
fn off_wq(l: u32) -> u32 { return lw_base(l); }
fn off_bq(l: u32) -> u32 { return off_wq(l) + P.d_model * P.d_model; }
fn off_wk(l: u32) -> u32 { return off_bq(l) + P.d_model; }
fn off_bk(l: u32) -> u32 { return off_wk(l) + P.d_model * P.d_model; }
fn off_wv(l: u32) -> u32 { return off_bk(l) + P.d_model; }
fn off_bv(l: u32) -> u32 { return off_wv(l) + P.d_model * P.d_model; }
fn off_wo(l: u32) -> u32 { return off_bv(l) + P.d_model; }
fn off_bo(l: u32) -> u32 { return off_wo(l) + P.d_model * P.d_model; }
fn off_brel(l: u32) -> u32 { return off_bo(l) + P.d_model; }
fn off_wff1(l: u32) -> u32 { return off_brel(l) + P.num_heads * 16u; }
fn off_bff1(l: u32) -> u32 { return off_wff1(l) + P.ffn_dim * P.d_model; }
fn off_wff2(l: u32) -> u32 { return off_bff1(l) + P.ffn_dim; }
fn off_bff2(l: u32) -> u32 { return off_wff2(l) + P.d_model * P.ffn_dim; }
fn off_wssm(l: u32) -> u32 { return off_bff2(l) + P.d_model; }
fn off_bgrn(l: u32) -> u32 { return off_wssm(l) + P.d_model * 10u; } // [role(4) * depth(4) + m] * D + d
fn off_wgrn(l: u32) -> u32 { return off_bgrn(l) + 16u * P.d_model; }  // [role(4)] * D + d

fn la_base(l: u32) -> u32 { return P.off_layer_act + l * P.layer_act_stride; }
fn btd_sz() -> u32 { return P.max_b * P.seq_len * P.d_model; }
fn btf_sz() -> u32 { return P.max_b * P.seq_len * P.ffn_dim; }
fn bhtt_sz() -> u32 { return P.max_b * P.num_heads * P.seq_len * P.seq_len; }

fn off_h_layer(l: u32) -> u32 { return P.off_h_all + l * btd_sz(); }
fn off_g_layer(l: u32) -> u32 { return P.off_g_h_all + l * btd_sz(); }

fn off_xq(l: u32) -> u32 { return la_base(l); }
fn off_xk(l: u32) -> u32 { return off_xq(l) + btd_sz(); }
fn off_xv(l: u32) -> u32 { return off_xk(l) + btd_sz(); }
fn off_q_raw(l: u32) -> u32 { return off_xv(l) + btd_sz(); }
fn off_k_raw(l: u32) -> u32 { return off_q_raw(l) + btd_sz(); }
fn off_v_raw(l: u32) -> u32 { return off_k_raw(l) + btd_sz(); }
fn off_q_rope(l: u32) -> u32 { return off_v_raw(l) + btd_sz(); }
fn off_k_rope(l: u32) -> u32 { return off_q_rope(l) + btd_sz(); }
fn off_m_ctx(l: u32) -> u32 { return off_k_rope(l) + btd_sz(); }
fn off_attn_delta(l: u32) -> u32 { return off_m_ctx(l) + btd_sz(); }
fn off_h_mid(l: u32) -> u32 { return off_attn_delta(l) + btd_sz(); }
fn off_attn(l: u32) -> u32 { return off_h_mid(l) + btd_sz(); }
fn off_ff_pre(l: u32) -> u32 { return off_attn(l) + bhtt_sz(); }
fn off_ff_act(l: u32) -> u32 { return off_ff_pre(l) + btf_sz(); }
fn off_ssm(l: u32) -> u32 { return off_ff_act(l) + btf_sz(); }

fn off_b_gmid() -> u32 { return P.off_bwd_scratch; }
fn off_b_dm() -> u32 { return off_b_gmid() + btd_sz(); }
fn off_b_dqhat() -> u32 { return off_b_dm() + btd_sz(); }
fn off_b_dkhat() -> u32 { return off_b_dqhat() + btd_sz(); }
fn off_b_dq() -> u32 { return off_b_dkhat() + btd_sz(); }
fn off_b_dk() -> u32 { return off_b_dq() + btd_sz(); }
fn off_b_dv() -> u32 { return off_b_dk() + btd_sz(); }
fn off_b_dff() -> u32 { return off_b_dv() + btd_sz(); }
fn off_b_dscore() -> u32 { return off_b_dff() + btf_sz(); }

fn rope_phase16(pos: u32, pair_idx: u32) -> u32 {
  if (pair_idx == 0u) { return (pos * 4u) & 15u; }
  if (pair_idx == 1u) { return (pos * 2u) & 15u; }
  if (pair_idx == 2u) { return pos & 15u; }
  let p28 = pos % 28u;
  return (p28 * 9u) & 15u;
}
`;

const WGSL_TF_FWD = /* wgsl */ `
${WGSL_TF_COMMON}

@compute @workgroup_size(64)
fn embed_fwd(@builtin(global_invocation_id) gid: vec3<u32>) {
  let idx = gid.x;
  let total = P.batch_size * P.seq_len * P.d_model;
  if (idx >= total) { return; }

  let D = P.d_model;
  let T = P.seq_len;
  let d = idx % D;
  let tmp = idx / D;
  let t = tmp % T;
  let s = tmp / T;
  let samp = sample_idx_at(s);
  let ds_base = samp * P.words_per_sample;

  var acc: i32 = w_val[P.off_b_emb + d];
  if (P.in_mode == 0u) {
    let tok = min(P.vocab_or_patch - 1u, ds_buf[ds_base + t]);
    acc += w_val[P.off_w_emb + tok * D + d];
  } else {
    let slot_c = t & 3u;
    let slot_r = t >> 2u;
    let bx = slot_c * 7u;
    let by = slot_r * 7u;
    let w_row = P.off_w_emb + d * 49u;
    var n_act: i32 = 0;
    for (var r: u32 = 0u; r < 7u; r++) {
      for (var c: u32 = 0u; c < 7u; c++) {
        let pix = (by + r) * 28u + (bx + c);
        let bit = (ds_buf[ds_base + (pix >> 5u)] >> (pix & 31u)) & 1u;
        if (bit != 0u) {
          acc += w_val[w_row + r * 7u + c];
          n_act++;
        }
      }
    }
    acc = mwn_golden_div_i32(acc << 3u, max(8, n_act));
  }
  act_buf[off_h_layer(0u) + idx] = clamp(acc, -P.act_cap, P.act_cap);
}

@compute @workgroup_size(64)
fn grn_fwd(@builtin(global_invocation_id) gid: vec3<u32>) {
  let st = gid.x;
  if (st >= P.batch_size * P.seq_len) { return; }
  let l = P.cur_layer;
  let D = P.d_model;
  let xq_b = off_xq(l) + st * D;
  let xk_b = off_xk(l) + st * D;
  let xv_b = off_xv(l) + st * D;

  if (P.enable_dca == 0u) {
    let hin_b = off_h_layer(l) + st * D;
    for (var d: u32 = 0u; d < D; d++) {
      let v = act_buf[hin_b + d];
      act_buf[xq_b + d] = v;
      act_buf[xk_b + d] = v;
      act_buf[xv_b + d] = v;
    }
    return;
  }

  let bgrn_b = off_bgrn(l);
  let wgrn_b = off_wgrn(l);
  let gate_sh = P.proj_shift + 3u;
  var wbar_q: array<i32, 4>;
  var wbar_k: array<i32, 4>;
  var wbar_v: array<i32, 4>;
  for (var m: u32 = 0u; m <= l; m++) {
    let gm_b = off_h_layer(m) + st * D;
    var gq: i32 = 0;
    var gk: i32 = 0;
    var gv: i32 = 0;
    for (var d: u32 = 0u; d < D; d++) {
      let gv_d = act_buf[gm_b + d];
      if (gv_d != 0) {
        gq += mul_weight_act(wgrn_b + 0u * D + d, gv_d);
        gk += mul_weight_act(wgrn_b + 1u * D + d, gv_d);
        gv += mul_weight_act(wgrn_b + 2u * D + d, gv_d);
      }
    }
    wbar_q[m] = clamp(gq >> gate_sh, 0, 64);
    wbar_k[m] = clamp(gk >> gate_sh, 0, 64);
    wbar_v[m] = clamp(gv >> gate_sh, 0, 64);
  }

  for (var d: u32 = 0u; d < D; d++) {
    var aq: i32 = 0;
    var ak: i32 = 0;
    var av: i32 = 0;
    for (var m: u32 = 0u; m <= l; m++) {
      let x_m = act_buf[off_h_layer(m) + st * D + d];
      if (x_m != 0) {
        let wq_m = w_val[bgrn_b + (0u * 4u + m) * D + d] + wbar_q[m];
        let wk_m = w_val[bgrn_b + (1u * 4u + m) * D + d] + wbar_k[m];
        let wv_m = w_val[bgrn_b + (2u * 4u + m) * D + d] + wbar_v[m];
        aq += mul_dyn(wq_m, x_m);
        ak += mul_dyn(wk_m, x_m);
        av += mul_dyn(wv_m, x_m);
      }
    }
    act_buf[xq_b + d] = clamp(aq >> 6u, -P.act_cap, P.act_cap);
    act_buf[xk_b + d] = clamp(ak >> 6u, -P.act_cap, P.act_cap);
    act_buf[xv_b + d] = clamp(av >> 6u, -P.act_cap, P.act_cap);
  }
}

@compute @workgroup_size(64)
fn ssm_fwd(@builtin(global_invocation_id) gid: vec3<u32>) {
  let s = gid.x;
  if (s >= P.batch_size || P.enable_ssm == 0u) { return; }
  let l = P.cur_layer;
  let T = P.seq_len;
  let D = P.d_model;
  let h_base = off_xq(l) + s * T * D;
  let ssm_base = off_ssm(l) + s * T * 10u;

  var st0: array<i32, 5> = array<i32, 5>(0, 0, 0, 0, 0);
  var st1: array<i32, 5> = array<i32, 5>(1, 1, 1, 1, 1);
  for (var t: u32 = 0u; t < T; t++) {
    let drive_raw = act_buf[h_base + t * D] + act_buf[h_base + t * D + 1u];
    for (var c: u32 = 0u; c < 5u; c++) {
      let m_val = CASSINI_MODS[c];
      var dr = mwn_golden_divrem_i32(drive_raw, m_val).y;
      if (dr < 0) { dr += m_val; }
      let nx0 = mwn_golden_divrem_i32(st0[c] + st1[c] + dr, m_val).y;
      let nx1 = st0[c];
      st0[c] = nx0;
      st1[c] = nx1;
      act_buf[ssm_base + t * 10u + 2u * c] = (nx0 * 2 - m_val) * 2;
      act_buf[ssm_base + t * 10u + 2u * c + 1u] = (nx1 * 2 - m_val) * 2;
    }
  }
}

@compute @workgroup_size(64)
fn qkv_fwd(@builtin(global_invocation_id) gid: vec3<u32>) {
  let idx = gid.x;
  let total = P.batch_size * P.seq_len * P.d_model;
  if (idx >= total) { return; }
  let l = P.cur_layer;
  let D = P.d_model;
  let d = idx % D;
  let st = idx / D;

  if (P.enable_attn == 0u) {
    act_buf[off_q_raw(l) + idx] = 0;
    act_buf[off_k_raw(l) + idx] = 0;
    act_buf[off_v_raw(l) + idx] = 0;
    return;
  }

  let xq_off = off_xq(l) + st * D;
  let xk_off = off_xk(l) + st * D;
  let xv_off = off_xv(l) + st * D;

  var sum_q: i32 = 0;
  var sum_k: i32 = 0;
  var sum_v: i32 = 0;
  for (var i: u32 = 0u; i < D; i++) {
    sum_q += abs(act_buf[xq_off + i]);
    sum_k += abs(act_buf[xk_off + i]);
    sum_v += abs(act_buf[xv_off + i]);
  }
  let mean_q = max(16, sum_q >> P.proj_shift);
  let mean_k = max(16, sum_k >> P.proj_shift);
  let mean_v = max(16, sum_v >> P.proj_shift);

  let wq_row = off_wq(l) + d * D;
  let wk_row = off_wk(l) + d * D;
  let wv_row = off_wv(l) + d * D;
  var acc_q: i32 = 0;
  var acc_k: i32 = 0;
  var acc_v: i32 = 0;
  for (var i: u32 = 0u; i < D; i++) {
    let xqi = act_buf[xq_off + i];
    let xki = act_buf[xk_off + i];
    let xvi = act_buf[xv_off + i];
    if (xqi != 0) { acc_q += mul_weight_act(wq_row + i, xqi); }
    if (xki != 0) { acc_k += mul_weight_act(wk_row + i, xki); }
    if (xvi != 0) { acc_v += mul_weight_act(wv_row + i, xvi); }
  }
  let sh_n = select(0u, P.proj_shift - 6u, P.proj_shift > 6u);
  let q_n = mwn_golden_div_i32(acc_q >> sh_n, mean_q);
  let k_n = mwn_golden_div_i32(acc_k >> sh_n, mean_k);
  let v_n = mwn_golden_div_i32(acc_v >> sh_n, mean_v);
  act_buf[off_q_raw(l) + idx] = clamp(q_n + w_val[off_bq(l) + d], -P.act_cap, P.act_cap);
  act_buf[off_k_raw(l) + idx] = clamp(k_n + w_val[off_bk(l) + d], -P.act_cap, P.act_cap);
  act_buf[off_v_raw(l) + idx] = clamp(v_n + w_val[off_bv(l) + d], -P.act_cap, P.act_cap);
}

@compute @workgroup_size(64)
fn rope_fwd(@builtin(global_invocation_id) gid: vec3<u32>) {
  let pair_global = gid.x;
  let half_d = P.d_model >> 1u;
  let total_pairs = P.batch_size * P.seq_len * half_d;
  if (pair_global >= total_pairs) { return; }
  let l = P.cur_layer;
  let p_in_d = pair_global % half_d;
  let st = pair_global / half_d;
  let t = st % P.seq_len;

  let idx0 = st * P.d_model + p_in_d * 2u;
  let idx1 = idx0 + 1u;
  let q0 = act_buf[off_q_raw(l) + idx0];
  let q1 = act_buf[off_q_raw(l) + idx1];
  let k0 = act_buf[off_k_raw(l) + idx0];
  let k1 = act_buf[off_k_raw(l) + idx1];

  let pairs_per_head = P.head_dim >> 1u;
  let h = p_in_d / pairs_per_head;
  let p_in_head = p_in_d % pairs_per_head;
  let rot_pairs = max(1u, pairs_per_head >> 1u);

  if (P.enable_rope != 0u && l == 0u && h >= (P.num_heads >> 1u) && p_in_head < rot_pairs) {
    let ph = rope_phase16(t, p_in_head);
    let cs = ROPE_C128[ph];
    let sn = ROPE_S128[ph];
    act_buf[off_q_rope(l) + idx0] = (mul_dyn(cs, q0) - mul_dyn(sn, q1)) >> 7u;
    act_buf[off_q_rope(l) + idx1] = (mul_dyn(sn, q0) + mul_dyn(cs, q1)) >> 7u;
    act_buf[off_k_rope(l) + idx0] = (mul_dyn(cs, k0) - mul_dyn(sn, k1)) >> 7u;
    act_buf[off_k_rope(l) + idx1] = (mul_dyn(sn, k0) + mul_dyn(cs, k1)) >> 7u;
  } else {
    act_buf[off_q_rope(l) + idx0] = q0;
    act_buf[off_q_rope(l) + idx1] = q1;
    act_buf[off_k_rope(l) + idx0] = k0;
    act_buf[off_k_rope(l) + idx1] = k1;
  }
}

@compute @workgroup_size(64)
fn attn_fwd(@builtin(global_invocation_id) gid: vec3<u32>) {
  let row_id = gid.x;
  let T = P.seq_len;
  let H = P.num_heads;
  let Dh = P.head_dim;
  let D = P.d_model;
  if (row_id >= P.batch_size * H * T) { return; }
  let l = P.cur_layer;

  let t = row_id % T;
  let tmp = row_id / T;
  let h = tmp % H;
  let s = tmp / H;

  let m_off = off_m_ctx(l) + (s * T + t) * D + h * Dh;
  let a_off = off_attn(l) + ((s * H + h) * T + t) * T;

  if (P.enable_attn == 0u) {
    for (var c: u32 = 0u; c < Dh; c++) { act_buf[m_off + c] = 0; }
    for (var u: u32 = 0u; u <= t; u++) { act_buf[a_off + u] = 0; }
    return;
  }

  let q_off = off_q_rope(l) + (s * T + t) * D + h * Dh;
  let brel_base = off_brel(l) + h * 16u;
  var s_max: i32 = -2147483647;
  for (var u: u32 = 0u; u <= t; u++) {
    let k_off = off_k_rope(l) + (s * T + u) * D + h * Dh;
    var dot: i32 = 0;
    for (var c: u32 = 0u; c < Dh; c++) {
      dot += mul_dyn(act_buf[q_off + c], act_buf[k_off + c]);
    }
    var lag_b: i32 = 0;
    if (P.enable_rope != 0u) {
      lag_b = w_val[brel_base + min(15u, t - u)] * 4;
    }
    let sc = scale_accum(dot, P.qk_shift) + lag_b;
    act_buf[a_off + u] = sc;
    if (sc > s_max) { s_max = sc; }
  }

  var w_sum: i32 = 0;
  for (var u: u32 = 0u; u <= t; u++) {
    let wu = golden_exp_phi256(s_max - act_buf[a_off + u], P.attn_tau);
    act_buf[a_off + u] = wu;
    w_sum += wu;
  }

  for (var u: u32 = 0u; u <= t; u++) {
    var au: i32 = 0;
    if (w_sum > 0) {
      au = mwn_golden_div_i32(act_buf[a_off + u] << 8u, w_sum);
    } else if (u == t) {
      au = 256;
    }
    act_buf[a_off + u] = au;
  }

  for (var c: u32 = 0u; c < Dh; c++) {
    var mix: i32 = 0;
    for (var u: u32 = 0u; u <= t; u++) {
      let au = act_buf[a_off + u];
      if (au != 0) {
        let vu = act_buf[off_v_raw(l) + (s * T + u) * D + h * Dh + c];
        mix += mul_dyn(au, vu);
      }
    }
    act_buf[m_off + c] = scale_accum(mix, 8u);
  }
}

@compute @workgroup_size(64)
fn wo_res_fwd(@builtin(global_invocation_id) gid: vec3<u32>) {
  let idx = gid.x;
  let total = P.batch_size * P.seq_len * P.d_model;
  if (idx >= total) { return; }
  let l = P.cur_layer;
  let D = P.d_model;
  let d = idx % D;
  let st = idx / D;

  var delta: i32 = 0;
  if (P.enable_attn != 0u) {
    let m_base = off_m_ctx(l) + st * D;
    let wo_row = off_wo(l) + d * D;
    var acc: i32 = 0;
    for (var i: u32 = 0u; i < D; i++) {
      acc += mul_weight_act(wo_row + i, act_buf[m_base + i]);
    }
    delta += scale_accum(acc, P.proj_shift) + w_val[off_bo(l) + d];
  }
  if (P.enable_ssm != 0u) {
    let ssm_base = off_ssm(l) + st * 10u;
    let ws_row = off_wssm(l) + d * 10u;
    var s_acc: i32 = 0;
    for (var c: u32 = 0u; c < 10u; c++) {
      s_acc += mul_weight_act(ws_row + c, act_buf[ssm_base + c]);
    }
    delta += scale_accum(s_acc, 5u);
  }
  let c_delta = clamp(delta, -P.act_cap, P.act_cap);
  act_buf[off_attn_delta(l) + idx] = c_delta;

  if (P.enable_dca == 0u) {
    act_buf[off_h_mid(l) + idx] = clamp(act_buf[off_h_layer(l) + idx] + c_delta, -P.act_cap, P.act_cap);
  } else {
    let bgrn_b = off_bgrn(l);
    var ffn_skip: i32 = 0;
    for (var m: u32 = 0u; m <= l; m++) {
      let xm = act_buf[off_h_layer(m) + st * D + d];
      if (xm != 0) {
        ffn_skip += mul_dyn(w_val[bgrn_b + (3u * 4u + m) * D + d], xm);
      }
    }
    act_buf[off_h_mid(l) + idx] = clamp((ffn_skip >> 6u) + c_delta, -P.act_cap, P.act_cap);
  }
}

@compute @workgroup_size(64)
fn ffn1_fwd(@builtin(global_invocation_id) gid: vec3<u32>) {
  let idx = gid.x;
  let F = P.ffn_dim;
  let D = P.d_model;
  let total = P.batch_size * P.seq_len * F;
  if (idx >= total) { return; }
  let l = P.cur_layer;
  if (P.enable_ffn == 0u) {
    act_buf[off_ff_pre(l) + idx] = 0;
    act_buf[off_ff_act(l) + idx] = 0;
    return;
  }
  let f = idx % F;
  let st = idx / F;
  let hm_base = off_h_mid(l) + st * D;
  var sum_abs: i32 = 0;
  for (var i: u32 = 0u; i < D; i++) { sum_abs += abs(act_buf[hm_base + i]); }
  let mean_abs = max(16, scale_accum(sum_abs, P.proj_shift));
  let wf1_row = off_wff1(l) + f * D;
  var acc: i32 = 0;
  for (var i: u32 = 0u; i < D; i++) {
    let raw_x = act_buf[hm_base + i];
    if (raw_x != 0) {
      acc += mul_weight_act(wf1_row + i, raw_x);
    }
  }
  let sh_n = select(0u, P.proj_shift - 6u, P.proj_shift > 6u);
  let pre = mwn_golden_div_i32(scale_accum(acc, sh_n), mean_abs) + w_val[off_bff1(l) + f];
  act_buf[off_ff_pre(l) + idx] = pre;
  act_buf[off_ff_act(l) + idx] = clamp(pre, 0, P.act_cap);
}

@compute @workgroup_size(64)
fn ffn2_fwd(@builtin(global_invocation_id) gid: vec3<u32>) {
  let idx = gid.x;
  let D = P.d_model;
  let F = P.ffn_dim;
  let total = P.batch_size * P.seq_len * D;
  if (idx >= total) { return; }
  let l = P.cur_layer;
  let base_v = select(act_buf[off_h_mid(l) + idx], act_buf[off_attn_delta(l) + idx], P.enable_dca != 0u);
  if (P.enable_ffn == 0u) {
    act_buf[off_h_layer(l + 1u) + idx] = base_v;
    return;
  }
  let d = idx % D;
  let st = idx / D;
  let fa_base = off_ff_act(l) + st * F;
  let wf2_row = off_wff2(l) + d * F;
  var acc: i32 = 0;
  for (var f: u32 = 0u; f < F; f++) {
    acc += mul_weight_act(wf2_row + f, act_buf[fa_base + f]);
  }
  let delta = scale_accum(acc, P.ff2_shift) + w_val[off_bff2(l) + d];
  act_buf[off_h_layer(l + 1u) + idx] = clamp(base_v + delta, -P.act_cap, P.act_cap);
}

@compute @workgroup_size(64)
fn head_fwd_bwd(@builtin(global_invocation_id) gid: vec3<u32>) {
  let s = gid.x;
  if (s >= P.batch_size) { return; }
  let L = P.num_layers;
  let T = P.seq_len;
  let D = P.d_model;
  let K = P.num_classes;
  let HS = P.head_stride;
  let log_base = P.off_logits + s * HS;
  let err_base = P.off_err_out + s * HS;

  let m_start = select(L, 0u, P.enable_dca != 0u);
  for (var k: u32 = 0u; k < K; k++) { act_buf[log_base + k] = w_val[P.off_b_out + k]; }

  for (var m: u32 = m_start; m <= L; m++) {
    let hm_base = off_h_layer(m) + (s * T + (T - 1u)) * D;
    var sum_abs: i32 = 0;
    for (var d: u32 = 0u; d < D; d++) { sum_abs += abs(act_buf[hm_base + d]); }
    let mean_abs = max(16, scale_accum(sum_abs, P.proj_shift));
    var h_norm: array<i32, 256>;
    for (var d: u32 = 0u; d < D; d++) {
      h_norm[d] = mwn_golden_div_i32(act_buf[hm_base + d] << 6u, mean_abs);
    }
    let w_m_base = P.off_w_out + m * K * D;
    for (var k: u32 = 0u; k < K; k++) {
      let w_row = w_m_base + k * D;
      var acc: i32 = 0;
      for (var d: u32 = 0u; d < D; d++) {
        acc += mul_weight_act(w_row + d, h_norm[d]);
      }
      act_buf[log_base + k] += scale_accum(acc, P.head_shift);
    }
  }

  var l_max: i32 = -2147483647;
  for (var k: u32 = 0u; k < K; k++) {
    let lv = act_buf[log_base + k];
    if (lv > l_max) { l_max = lv; }
  }

  if (P.eval_mode != 0u) { return; }

  let samp = sample_idx_at(s);
  let label = ds_buf[P.off_labels + samp] & 0xFFFFu;

  var sum_w: i32 = 0;
  for (var k: u32 = 0u; k < K; k++) {
    let wk = golden_exp_phi256(l_max - act_buf[log_base + k], P.out_tau);
    act_buf[err_base + k] = wk;
    sum_w += wk;
  }
  sum_w = max(1, sum_w);

  for (var k: u32 = 0u; k < K; k++) {
    let p256 = mwn_golden_div_i32(act_buf[err_base + k] << 8u, sum_w);
    let target256 = select(0, 256, k == label);
    act_buf[err_base + k] = target256 - p256;
  }

  for (var m: u32 = 0u; m <= L; m++) {
    let gm_top = off_g_layer(m) + s * T * D;
    for (var t: u32 = 0u; t + 1u < T; t++) {
      for (var d: u32 = 0u; d < D; d++) {
        act_buf[gm_top + t * D + d] = 0;
      }
    }
    let gm_last = gm_top + (T - 1u) * D;
    if (m < m_start) {
      for (var d: u32 = 0u; d < D; d++) { act_buf[gm_last + d] = 0; }
    } else {
      let w_m_base = P.off_w_out + m * K * D;
      for (var d: u32 = 0u; d < D; d++) {
        var g_acc: i32 = 0;
        for (var k: u32 = 0u; k < K; k++) {
          g_acc += mul_weight_act(w_m_base + k * D + d, act_buf[err_base + k]);
        }
        act_buf[gm_last + d] = clamp(g_acc * 2, -FIB_F22_CAP, FIB_F22_CAP);
      }
    }
  }
}
`;

const WGSL_TF_BWD_UPD = /* wgsl */ `
${WGSL_TF_COMMON.replace("if (P.mul_mode == 1u) {\n    return mwn_golden_mul_dirty_cell_i32(w_packed[w_idx], P.dirty_slots, act_val);\n  }", "").replace("if (P.mul_mode == 1u) {\n    return mwn_golden_mul_lucas_i32(a, b);\n  }", "")}

@compute @workgroup_size(64)
fn ffn1_bwd(@builtin(global_invocation_id) gid: vec3<u32>) {
  let idx = gid.x;
  let F = P.ffn_dim;
  let D = P.d_model;
  if (idx >= P.batch_size * P.seq_len * F) { return; }
  let l = P.cur_layer;
  if (P.enable_ffn == 0u) {
    act_buf[off_b_dff() + idx] = 0;
    return;
  }
  let pre = act_buf[off_ff_pre(l) + idx];
  if (pre <= 0 || pre >= P.act_cap) {
    act_buf[off_b_dff() + idx] = 0;
    return;
  }
  let f = idx % F;
  let st = idx / F;
  let g_next_base = off_g_layer(l + 1u) + st * D;
  let wf2_base = off_wff2(l);
  var acc: i32 = 0;
  for (var d: u32 = 0u; d < D; d++) {
    acc += mul_weight_act(wf2_base + d * F + f, act_buf[g_next_base + d]);
  }
  act_buf[off_b_dff() + idx] = clamp(acc >> P.ff2_shift, -FIB_F22_CAP, FIB_F22_CAP);
}

@compute @workgroup_size(64)
fn ffn2_bwd_and_wo_in(@builtin(global_invocation_id) gid: vec3<u32>) {
  let idx = gid.x;
  let D = P.d_model;
  let F = P.ffn_dim;
  if (idx >= P.batch_size * P.seq_len * D) { return; }
  let l = P.cur_layer;
  let d = idx % D;
  let st = idx / D;

  var gm: i32 = act_buf[off_g_layer(l + 1u) + idx];
  if (P.enable_ffn != 0u) {
    let dff_base = off_b_dff() + st * F;
    let wf1_base = off_wff1(l);
    var acc: i32 = 0;
    for (var f: u32 = 0u; f < F; f++) {
      acc += mul_weight_act(wf1_base + f * D + d, act_buf[dff_base + f]);
    }
    gm = clamp(gm + (acc >> P.proj_shift), -FIB_F22_CAP, FIB_F22_CAP);
  }
  act_buf[off_b_gmid() + idx] = gm;
}

@compute @workgroup_size(64)
fn wo_bwd(@builtin(global_invocation_id) gid: vec3<u32>) {
  let idx = gid.x;
  let D = P.d_model;
  if (idx >= P.batch_size * P.seq_len * D) { return; }
  let l = P.cur_layer;
  if (P.enable_attn == 0u) {
    act_buf[off_b_dm() + idx] = 0;
    return;
  }
  let d = idx % D;
  let st = idx / D;
  let gm_base = off_b_gmid() + st * D;
  let wo_base = off_wo(l);
  var acc: i32 = 0;
  for (var j: u32 = 0u; j < D; j++) {
    acc += mul_weight_act(wo_base + j * D + d, act_buf[gm_base + j]);
  }
  act_buf[off_b_dm() + idx] = clamp(acc >> P.proj_shift, -FIB_F22_CAP, FIB_F22_CAP);
}

@compute @workgroup_size(64)
fn attn_bwd_q(@builtin(global_invocation_id) gid: vec3<u32>) {
  let row_id = gid.x;
  let T = P.seq_len;
  let H = P.num_heads;
  let Dh = P.head_dim;
  let D = P.d_model;
  if (row_id >= P.batch_size * H * T) { return; }
  let l = P.cur_layer;

  let t = row_id % T;
  let tmp = row_id / T;
  let h = tmp % H;
  let s = tmp / H;

  let dqh_off = off_b_dqhat() + (s * T + t) * D + h * Dh;
  let dsc_off = off_b_dscore() + ((s * H + h) * T + t) * T;
  if (P.enable_attn == 0u) {
    for (var c: u32 = 0u; c < Dh; c++) { act_buf[dqh_off + c] = 0; }
    for (var u: u32 = 0u; u <= t; u++) { act_buf[dsc_off + u] = 0; }
    return;
  }

  let dm_off = off_b_dm() + (s * T + t) * D + h * Dh;
  let a_off = off_attn(l) + ((s * H + h) * T + t) * T;
  var mean_da: i32 = 0;
  for (var u: u32 = 0u; u <= t; u++) {
    let v_off = off_v_raw(l) + (s * T + u) * D + h * Dh;
    var dot: i32 = 0;
    for (var c: u32 = 0u; c < Dh; c++) {
      dot += mul_dyn(act_buf[dm_off + c] >> 2u, act_buf[v_off + c]);
    }
    let d_scaled = dot >> 4u;
    act_buf[dsc_off + u] = d_scaled;
    mean_da += mul_dyn(act_buf[a_off + u], d_scaled) >> 8u;
  }

  let tau_div = max(8, P.attn_tau);
  for (var u: u32 = 0u; u <= t; u++) {
    let au = act_buf[a_off + u];
    let centered = clamp(act_buf[dsc_off + u] - mean_da, -262144, 262144);
    let ds = mwn_golden_div_i32(mul_dyn(au, centered >> 2u) >> 2u, tau_div);
    act_buf[dsc_off + u] = clamp(ds, -FIB_F22_CAP, FIB_F22_CAP);
  }

  let qk_bwd_sh: u32 = 6u;
  for (var c: u32 = 0u; c < Dh; c++) {
    var acc_q: i32 = 0;
    for (var u: u32 = 0u; u <= t; u++) {
      let kr = act_buf[off_k_rope(l) + (s * T + u) * D + h * Dh + c];
      acc_q += mul_dyn(act_buf[dsc_off + u], kr);
    }
    act_buf[dqh_off + c] = clamp(acc_q >> qk_bwd_sh, -FIB_F22_CAP, FIB_F22_CAP);
  }
}

@compute @workgroup_size(64)
fn attn_bwd_kv(@builtin(global_invocation_id) gid: vec3<u32>) {
  let col_id = gid.x;
  let T = P.seq_len;
  let H = P.num_heads;
  let Dh = P.head_dim;
  let D = P.d_model;
  if (col_id >= P.batch_size * H * T) { return; }
  let l = P.cur_layer;

  let u = col_id % T;
  let tmp = col_id / T;
  let h = tmp % H;
  let s = tmp / H;

  let dkh_off = off_b_dkhat() + (s * T + u) * D + h * Dh;
  let dv_off = off_b_dv() + (s * T + u) * D + h * Dh;
  if (P.enable_attn == 0u) {
    for (var c: u32 = 0u; c < Dh; c++) {
      act_buf[dkh_off + c] = 0;
      act_buf[dv_off + c] = 0;
    }
    return;
  }

  let qk_bwd_sh: u32 = 6u;
  for (var c: u32 = 0u; c < Dh; c++) {
    var acc_k: i32 = 0;
    var acc_v: i32 = 0;
    for (var t: u32 = u; t < T; t++) {
      let dsc = act_buf[off_b_dscore() + ((s * H + h) * T + t) * T + u];
      let qr = act_buf[off_q_rope(l) + (s * T + t) * D + h * Dh + c];
      let au = act_buf[off_attn(l) + ((s * H + h) * T + t) * T + u];
      let dmc = act_buf[off_b_dm() + (s * T + t) * D + h * Dh + c];
      acc_k += mul_dyn(dsc, qr);
      acc_v += mul_dyn(au, dmc);
    }
    act_buf[dkh_off + c] = clamp(acc_k >> qk_bwd_sh, -FIB_F22_CAP, FIB_F22_CAP);
    act_buf[dv_off + c] = clamp(acc_v >> 8u, -FIB_F22_CAP, FIB_F22_CAP);
  }
}

@compute @workgroup_size(64)
fn rope_bwd(@builtin(global_invocation_id) gid: vec3<u32>) {
  let pair_global = gid.x;
  let half_d = P.d_model >> 1u;
  if (pair_global >= P.batch_size * P.seq_len * half_d) { return; }
  let l = P.cur_layer;
  let p_in_d = pair_global % half_d;
  let st = pair_global / half_d;
  let t = st % P.seq_len;

  let idx0 = st * P.d_model + p_in_d * 2u;
  let idx1 = idx0 + 1u;
  let dq0 = act_buf[off_b_dqhat() + idx0];
  let dq1 = act_buf[off_b_dqhat() + idx1];
  let dk0 = act_buf[off_b_dkhat() + idx0];
  let dk1 = act_buf[off_b_dkhat() + idx1];

  let pairs_per_head = P.head_dim >> 1u;
  let h = p_in_d / pairs_per_head;
  let p_in_head = p_in_d % pairs_per_head;
  let rot_pairs = max(1u, pairs_per_head >> 1u);

  if (P.enable_rope != 0u && l == 0u && h >= (P.num_heads >> 1u) && p_in_head < rot_pairs) {
    let ph = rope_phase16(t, p_in_head);
    let cs = ROPE_C128[ph];
    let sn = ROPE_S128[ph];
    act_buf[off_b_dq() + idx0] = (mul_dyn(cs, dq0) + mul_dyn(sn, dq1)) >> 7u;
    act_buf[off_b_dq() + idx1] = (-mul_dyn(sn, dq0) + mul_dyn(cs, dq1)) >> 7u;
    act_buf[off_b_dk() + idx0] = (mul_dyn(cs, dk0) + mul_dyn(sn, dk1)) >> 7u;
    act_buf[off_b_dk() + idx1] = (-mul_dyn(sn, dk0) + mul_dyn(cs, dk1)) >> 7u;
  } else {
    act_buf[off_b_dq() + idx0] = dq0;
    act_buf[off_b_dq() + idx1] = dq1;
    act_buf[off_b_dk() + idx0] = dk0;
    act_buf[off_b_dk() + idx1] = dk1;
  }
}

@compute @workgroup_size(64)
fn qkv_bwd(@builtin(global_invocation_id) gid: vec3<u32>) {
  let idx = gid.x;
  let D = P.d_model;
  if (idx >= P.batch_size * P.seq_len * D) { return; }
  let l = P.cur_layer;
  let d = idx % D;
  let st = idx / D;

  var dx_q: i32 = 0;
  var dx_k: i32 = 0;
  var dx_v: i32 = 0;
  if (P.enable_attn != 0u) {
    let dq_base = off_b_dq() + st * D;
    let dk_base = off_b_dk() + st * D;
    let dv_base = off_b_dv() + st * D;
    let wq_b = off_wq(l);
    let wk_b = off_wk(l);
    let wv_b = off_wv(l);
    var aq: i32 = 0;
    var ak: i32 = 0;
    var av: i32 = 0;
    for (var j: u32 = 0u; j < D; j++) {
      aq += mul_weight_act(wq_b + j * D + d, act_buf[dq_base + j]);
      ak += mul_weight_act(wk_b + j * D + d, act_buf[dk_base + j]);
      av += mul_weight_act(wv_b + j * D + d, act_buf[dv_base + j]);
    }
    dx_q = aq >> P.proj_shift;
    dx_k = ak >> P.proj_shift;
    dx_v = av >> P.proj_shift;
  }

  let gmid = act_buf[off_b_gmid() + idx];
  if (P.enable_dca == 0u) {
    act_buf[off_g_layer(l) + idx] = clamp(gmid + dx_q + dx_k + dx_v, -FIB_F22_CAP, FIB_F22_CAP);
  } else {
    let g_next = act_buf[off_g_layer(l + 1u) + idx];
    let d_ffn_in = gmid - g_next;
    let bgrn_b = off_bgrn(l);
    for (var m: u32 = 0u; m <= l; m++) {
      let wq_m = w_val[bgrn_b + (0u * 4u + m) * D + d];
      let wk_m = w_val[bgrn_b + (1u * 4u + m) * D + d];
      let wv_m = w_val[bgrn_b + (2u * 4u + m) * D + d];
      let wf_m = w_val[bgrn_b + (3u * 4u + m) * D + d];
      let dm = (mul_dyn(wq_m, dx_q) + mul_dyn(wk_m, dx_k) + mul_dyn(wv_m, dx_v) + mul_dyn(wf_m, d_ffn_in)) >> 6u;
      let gm_off = off_g_layer(m) + idx;
      act_buf[gm_off] = clamp(act_buf[gm_off] + dm, -FIB_F22_CAP, FIB_F22_CAP);
    }
  }
}

@compute @workgroup_size(128)
fn upd_attn_weights(@builtin(global_invocation_id) gid: vec3<u32>) {
  if (P.enable_attn == 0u) { return; }
  let idx = gid.x;
  let D = P.d_model;
  let DD = D * D;
  let l = P.cur_layer;
  let BT = P.batch_size * P.seq_len;

  if (idx < DD) {
    let row = idx / D;
    let col = idx % D;
    var acc_q: i32 = 0;
    var acc_k: i32 = 0;
    var acc_v: i32 = 0;
    var acc_o: i32 = 0;
    let xq_b = off_xq(l);
    let xk_b = off_xk(l);
    let xv_b = off_xv(l);
    let m_b = off_m_ctx(l);
    for (var st: u32 = 0u; st < BT; st++) {
      let xqi = act_buf[xq_b + st * D + col];
      let xki = act_buf[xk_b + st * D + col];
      let xvi = act_buf[xv_b + st * D + col];
      if (xqi != 0) { acc_q += mul_dyn(act_buf[off_b_dq() + st * D + row], xqi) >> 8u; }
      if (xki != 0) { acc_k += mul_dyn(act_buf[off_b_dk() + st * D + row], xki) >> 8u; }
      if (xvi != 0) { acc_v += mul_dyn(act_buf[off_b_dv() + st * D + row], xvi) >> 8u; }
      let min_v = act_buf[m_b + st * D + col];
      if (min_v != 0) {
        acc_o += mul_dyn(act_buf[off_b_gmid() + st * D + row], min_v) >> 8u;
      }
    }
    apply_dirty_update(off_wq(l) + idx, acc_q, P.div_attn, 46368);
    apply_dirty_update(off_wk(l) + idx, acc_k, P.div_attn, 46368);
    apply_dirty_update(off_wv(l) + idx, acc_v, P.div_attn, 46368);
    apply_dirty_update(off_wo(l) + idx, acc_o, P.div_attn, 46368);
    return;
  }
  if (idx < DD + D) {
    let d = idx - DD;
    var bq: i32 = 0;
    var bk: i32 = 0;
    var bv: i32 = 0;
    var bo: i32 = 0;
    for (var st: u32 = 0u; st < BT; st++) {
      bq += act_buf[off_b_dq() + st * D + d] >> 6u;
      bk += act_buf[off_b_dk() + st * D + d] >> 6u;
      bv += act_buf[off_b_dv() + st * D + d] >> 6u;
      bo += act_buf[off_b_gmid() + st * D + d] >> 6u;
    }
    apply_dirty_update(off_bq(l) + d, bq, P.div_attn, 46368);
    apply_dirty_update(off_bk(l) + d, bk, P.div_attn, 46368);
    apply_dirty_update(off_bv(l) + d, bv, P.div_attn, 46368);
    apply_dirty_update(off_bo(l) + d, bo, P.div_attn, 46368);
    return;
  }
  let rel_start = DD + D;
  let rel_end = rel_start + P.num_heads * 16u;
  if (P.enable_rope != 0u && idx >= rel_start && idx < rel_end) {
    let sub = idx - rel_start;
    let h = sub >> 4u;
    let lag = sub & 15u;
    let T = P.seq_len;
    let H = P.num_heads;
    var acc_r: i32 = 0;
    for (var s: u32 = 0u; s < P.batch_size; s++) {
      let s_base = off_b_dscore() + (s * H + h) * T * T;
      for (var t: u32 = 0u; t < T; t++) {
        for (var u: u32 = 0u; u <= t; u++) {
          if (min(15u, t - u) == lag) {
            acc_r += act_buf[s_base + t * T + u] >> 4u;
          }
        }
      }
    }
    apply_dirty_update(off_brel(l) + sub, acc_r, P.div_attn + 2, 46368);
    return;
  }
  let grn_start = rel_end;
  if (P.enable_dca != 0u && idx >= grn_start && idx < grn_start + 16u * D) {
    let sub = idx - grn_start;
    let rm = sub / D;
    let d = sub % D;
    let role = rm >> 2u;
    let m = rm & 3u;
    if (m > l) { return; }
    var acc_g: i32 = 0;
    for (var st: u32 = 0u; st < BT; st++) {
      let xm = act_buf[off_h_layer(m) + st * D + d];
      if (xm != 0) {
        var grad_r: i32 = 0;
        if (role == 0u) { grad_r = act_buf[off_b_dq() + st * D + d]; }
        else if (role == 1u) { grad_r = act_buf[off_b_dk() + st * D + d]; }
        else if (role == 2u) { grad_r = act_buf[off_b_dv() + st * D + d]; }
        else { grad_r = act_buf[off_b_gmid() + st * D + d] - act_buf[off_g_layer(l + 1u) + st * D + d]; }
        acc_g += mul_dyn(grad_r, xm) >> 9u;
      }
    }
    apply_dirty_update(off_bgrn(l) + sub, acc_g, P.div_attn + 2, 46368);
  }
}

@compute @workgroup_size(128)
fn upd_ffn_ssm_weights(@builtin(global_invocation_id) gid: vec3<u32>) {
  let idx = gid.x;
  let D = P.d_model;
  let F = P.ffn_dim;
  let FD = F * D;
  let l = P.cur_layer;
  let BT = P.batch_size * P.seq_len;

  if (P.enable_ffn != 0u) {
    if (idx < FD) {
      let f = idx / D;
      let d = idx % D;
      var acc1: i32 = 0;
      var acc2: i32 = 0;
      for (var st: u32 = 0u; st < BT; st++) {
        let dff_v = act_buf[off_b_dff() + st * F + f];
        let hm_v = act_buf[off_h_mid(l) + st * D + d];
        if (dff_v != 0 && hm_v != 0) { acc1 += mul_dyn(dff_v, hm_v) >> 8u; }
        let gn_v = act_buf[off_g_layer(l + 1u) + st * D + d];
        let fa_v = act_buf[off_ff_act(l) + st * F + f];
        if (gn_v != 0 && fa_v != 0) { acc2 += mul_dyn(gn_v, fa_v) >> 8u; }
      }
      apply_dirty_update(off_wff1(l) + f * D + d, acc1, P.div_ffn, 6765);
      apply_dirty_update(off_wff2(l) + d * F + f, acc2, P.div_ffn, 6765);
      return;
    }
    if (idx < FD + F) {
      let f = idx - FD;
      var bf1: i32 = 0;
      for (var st: u32 = 0u; st < BT; st++) { bf1 += act_buf[off_b_dff() + st * F + f] >> 6u; }
      apply_dirty_update(off_bff1(l) + f, bf1, P.div_ffn, 6765);
      return;
    }
    if (idx < FD + F + D) {
      let d = idx - (FD + F);
      var bf2: i32 = 0;
      for (var st: u32 = 0u; st < BT; st++) { bf2 += act_buf[off_g_layer(l + 1u) + st * D + d] >> 6u; }
      apply_dirty_update(off_bff2(l) + d, bf2, P.div_ffn, 6765);
      return;
    }
  }
  let ssm_start = FD + F + D;
  if (P.enable_ssm != 0u && idx >= ssm_start && idx < ssm_start + D * 10u) {
    let sub = idx - ssm_start;
    let d = sub / 10u;
    let c = sub % 10u;
    var acc_s: i32 = 0;
    for (var st: u32 = 0u; st < BT; st++) {
      acc_s += mul_dyn(act_buf[off_b_gmid() + st * D + d], act_buf[off_ssm(l) + st * 10u + c]) >> 9u;
    }
    apply_dirty_update(off_wssm(l) + sub, acc_s, P.div_attn, 10946);
  }
}

@compute @workgroup_size(128)
fn upd_head_and_emb(@builtin(global_invocation_id) gid: vec3<u32>) {
  let idx = gid.x;
  let D = P.d_model;
  let K = P.num_classes;
  let T = P.seq_len;
  let L = P.num_layers;
  let out_w_cells = (L + 1u) * K * D;

  if (idx < out_w_cells) {
    let m = idx / (K * D);
    if (P.enable_dca == 0u && m < L) { return; }
    let rem_idx = idx % (K * D);
    let k = rem_idx / D;
    let d = rem_idx % D;
    var acc: i32 = 0;
    for (var s: u32 = 0u; s < P.batch_size; s++) {
      let e = act_buf[P.off_err_out + s * P.head_stride + k];
      let h_last = act_buf[off_h_layer(m) + (s * T + (T - 1u)) * D + d];
      acc += mul_dyn(e, h_last) >> 5u;
    }
    apply_dirty_update(P.off_w_out + idx, acc, P.div_out, 610);
    return;
  }
  if (idx < out_w_cells + K) {
    let k = idx - out_w_cells;
    var b_acc: i32 = 0;
    for (var s: u32 = 0u; s < P.batch_size; s++) {
      b_acc += act_buf[P.off_err_out + s * P.head_stride + k] >> 2u;
    }
    apply_dirty_update(P.off_b_out + k, b_acc, P.div_out, 610);
    return;
  }

  let emb_base_idx = out_w_cells + K;
  let emb_cells = P.vocab_or_patch * D;
  if (idx < emb_base_idx + emb_cells) {
    let sub = idx - emb_base_idx;
    if (P.in_mode == 0u) {
      let tok_id = sub / D;
      let d = sub % D;
      var acc_e: i32 = 0;
      for (var s: u32 = 0u; s < P.batch_size; s++) {
        let samp = sample_idx_at(s);
        let ds_b = samp * P.words_per_sample;
        for (var t: u32 = 0u; t < T; t++) {
          if (ds_buf[ds_b + t] == tok_id) {
            acc_e += act_buf[off_g_layer(0u) + (s * T + t) * D + d] >> 5u;
          }
        }
      }
      apply_dirty_update(P.off_w_emb + sub, acc_e, P.div_emb, 10946);
    } else {
      let d = sub / 49u;
      let p = sub % 49u;
      let pr = p / 7u;
      let pc = p % 7u;
      var acc_p: i32 = 0;
      for (var s: u32 = 0u; s < P.batch_size; s++) {
        let samp = sample_idx_at(s);
        let ds_b = samp * P.words_per_sample;
        for (var t: u32 = 0u; t < T; t++) {
          let pix = ((t >> 2u) * 7u + pr) * 28u + ((t & 3u) * 7u + pc);
          let bit = (ds_buf[ds_b + (pix >> 5u)] >> (pix & 31u)) & 1u;
          if (bit != 0u) {
            acc_p += act_buf[off_g_layer(0u) + (s * T + t) * D + d] >> 7u;
          }
        }
      }
      apply_dirty_update(P.off_w_emb + sub, acc_p, P.div_emb, 10946);
    }
    return;
  }
  if (idx < emb_base_idx + emb_cells + D) {
    let d = idx - (emb_base_idx + emb_cells);
    var be: i32 = 0;
    for (var st: u32 = 0u; st < P.batch_size * T; st++) {
      be += act_buf[off_g_layer(0u) + st * D + d] >> 7u;
    }
    apply_dirty_update(P.off_b_emb + d, be, P.div_emb, 10946);
  }
}
`;

export class GoldenCausalTransformerWebGPU {
  constructor(device, config = {}, sharedHost = null) {
    this.device = device;
    this.config = { ...DEFAULT_CAUSAL_TF_CONFIG, ...config };
    this._buffers = null;
    this._layout = null;
    this._hasSnapshot = false;

    if (sharedHost && sharedHost._compiled) {
      this._compiled = true;
      this._bgl = sharedHost._bgl;
      this._pipelines = sharedHost._pipelines;
    } else {
      this._compiled = false;
      this._bgl = null;
      this._pipelines = null;
    }
  }

  async initPipelines() {
    if (this._compiled) return;
    const dev = this.device;
    const bgl = dev.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'uniform', hasDynamicOffset: true } },
        { binding: 1, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'read-only-storage' } },
        { binding: 2, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
        { binding: 3, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
        { binding: 4, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
        { binding: 5, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } }
      ]
    });
    const layout = dev.createPipelineLayout({ bindGroupLayouts: [bgl] });

    const compileMod = async (code, label) => {
      const mod = dev.createShaderModule({ code });
      if (mod.getCompilationInfo) {
        const info = await mod.getCompilationInfo();
        const errs = info.messages.filter((m) => m.type === 'error');
        if (errs.length > 0) {
          throw new Error(`WGSL error (${label}): ${errs.map((e) => `L${e.lineNum}: ${e.message}`).join(' | ')}`);
        }
      }
      return mod;
    };

    const [mFwd, mBwd] = await Promise.all([
      compileMod(WGSL_TF_FWD, 'tf_fwd'),
      compileMod(WGSL_TF_BWD_UPD, 'tf_bwd_upd')
    ]);
    const pipe = (module, entryPoint) => dev.createComputePipeline({ layout, compute: { module, entryPoint } });

    this._bgl = bgl;
    this._pipelines = {
      embedFwd: pipe(mFwd, 'embed_fwd'),
      grnFwd: pipe(mFwd, 'grn_fwd'),
      ssmFwd: pipe(mFwd, 'ssm_fwd'),
      qkvFwd: pipe(mFwd, 'qkv_fwd'),
      ropeFwd: pipe(mFwd, 'rope_fwd'),
      attnFwd: pipe(mFwd, 'attn_fwd'),
      woResFwd: pipe(mFwd, 'wo_res_fwd'),
      ffn1Fwd: pipe(mFwd, 'ffn1_fwd'),
      ffn2Fwd: pipe(mFwd, 'ffn2_fwd'),
      headFwdBwd: pipe(mFwd, 'head_fwd_bwd'),
      ffn1Bwd: pipe(mBwd, 'ffn1_bwd'),
      ffn2Bwd: pipe(mBwd, 'ffn2_bwd_and_wo_in'),
      woBwd: pipe(mBwd, 'wo_bwd'),
      attnBwdQ: pipe(mBwd, 'attn_bwd_q'),
      attnBwdKV: pipe(mBwd, 'attn_bwd_kv'),
      ropeBwd: pipe(mBwd, 'rope_bwd'),
      qkvBwd: pipe(mBwd, 'qkv_bwd'),
      updAttn: pipe(mBwd, 'upd_attn_weights'),
      updFfnSsm: pipe(mBwd, 'upd_ffn_ssm_weights'),
      updHeadEmb: pipe(mBwd, 'upd_head_and_emb')
    };
    this._compiled = true;
  }

  _uploadSplit(samples) {
    const cfg = this.config;
    const N = samples.length;
    const inMode = cfg.inMode === 'tokens' ? 0 : 1;
    const wordsPerSample = inMode === 0 ? cfg.seqLen : 25;
    const offLabels = N * wordsPerSample;
    const buf = new Uint32Array(offLabels + N);
    for (let s = 0; s < N; s++) {
      const samp = samples[s];
      buf[offLabels + s] = (samp.label | 0) >>> 0;
      const base = s * wordsPerSample;
      if (inMode === 0) {
        const toks = samp.tokens;
        for (let t = 0; t < cfg.seqLen; t++) buf[base + t] = (toks[t] | 0) >>> 0;
      } else {
        const pl = samp.planes[0];
        for (let i = 0; i < 784; i++) {
          if (pl[i]) buf[base + (i >> 5)] |= (1 << (i & 31));
        }
      }
    }
    const gpuBuf = this.device.createBuffer({
      size: Math.max(16, buf.byteLength),
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST
    });
    this.device.queue.writeBuffer(gpuBuf, 0, buf);
    return { gpuBuf, count: N, wordsPerSample, offLabels };
  }

  setup(trainSamples, valSamples, testSamples, cfgOverride = {}) {
    this.destroy();
    this.config = { ...this.config, ...cfgOverride };
    const cfg = this.config;
    const dev = this.device;

    const inMode = cfg.inMode === 'tokens' ? 0 : 1;
    const vocabOrPatch = inMode === 0 ? cfg.vocabSize : 49;
    const T = cfg.seqLen | 0;
    const D = cfg.dModel | 0;
    const H = cfg.numHeads | 0;
    const Dh = (D / H) | 0;
    const F = cfg.ffnDim | 0;
    const L = cfg.numLayers | 0;
    const K = cfg.numClasses | 0;
    const headStride = Math.max(32, Math.ceil(K / 32) * 32);
    const maxB = T > 128
      ? Math.max(4, Math.min(16, cfg.batchSize | 0))
      : Math.max(32, cfg.batchSize | 0);

    if (D % (H * 2) !== 0) throw new RangeError(`dModel (${D}) must be divisible by 2 * numHeads (${2 * H})`);
    if (D > 256) throw new RangeError(`dModel (${D}) exceeds 256`);
    if (T > CAUSAL_MAX_SEQ_POSITIVE) throw new RangeError(`seqLen (${T}) exceeds ${CAUSAL_MAX_SEQ_POSITIVE}`);
    if (K > 512) throw new RangeError(`numClasses (${K}) exceeds 512`);
    if (L > MAX_DCA_LAYERS) throw new RangeError(`numLayers (${L}) exceeds ${MAX_DCA_LAYERS}`);

    let wOff = 0;
    const offWEmb = wOff; wOff += vocabOrPatch * D;
    const offBEmb = wOff; wOff += D;
    const offLayersW = wOff;
    const layerWStride = 4 * (D * D + D) + H * 16 + (F * D + F) + (D * F + D) + D * 10 + 20 * D;
    wOff += L * layerWStride;
    const offWOut = wOff; wOff += (L + 1) * K * D;
    const offBOut = wOff; wOff += K;
    const totalWeightCells = wOff;

    const btd = maxB * T * D;
    const btf = maxB * T * F;
    const bhtt = maxB * H * T * T;
    const bt10 = maxB * T * 10;
    const layerActStride = 11 * btd + bhtt + 2 * btf + bt10;

    let aOff = 0;
    const offHAll = aOff; aOff += (L + 1) * btd;
    const offLayerAct = aOff; aOff += L * layerActStride;
    const offGHAll = aOff; aOff += (L + 1) * btd;
    const offBwdScratch = aOff; aOff += 7 * btd + btf + bhtt;
    const offLogits = aOff; aOff += maxB * headStride;
    const offErrOut = aOff; aOff += maxB * headStride;
    const totalActWords = aOff;

    const wPackedInit = new Uint32Array(totalWeightCells * 4);
    const wValInit = new Int32Array(totalWeightCells);
    const rng = makeRNG(cfg.seed);

    const setDirtyCell = (idx, sign, ord) => {
      const clampedOrd = Math.min(cfg.maxWeightOrd | 0, ord);
      wPackedInit[idx * 4] = packDirtyWord0JS(sign, clampedOrd);
      wValInit[idx] = sign * FIB_I32[clampedOrd];
    };

    const fillDirty = (start, len, ordHi, ordLo, density = 1) => {
      for (let i = 0; i < len; i++) {
        if (density > 1 && (rng() % density) !== 0) continue;
        const sign = (rng() & 1) === 0 ? 1 : -1;
        const ord = (rng() & 1) === 0 ? ordHi : ordLo;
        setDirtyCell(start + i, sign, ord);
      }
    };

    // Full-width Dirty-Dorf token embedding across ALL D channels (DCA eliminates lane dilution!)
    if (inMode === 0) {
      fillDirty(offWEmb, vocabOrPatch * D, 11, 10, 1);
    } else {
      fillDirty(offWEmb, vocabOrPatch * D, 10, 9, 1);
    }

    const halfH = Math.max(1, H >> 1);
    for (let l = 0; l < L; l++) {
      const lb = offLayersW + l * layerWStride;
      const wq = lb;
      const bq = wq + D * D;
      const wk = bq + D;
      const bk = wk + D * D;
      const wv = bk + D;
      const bv = wv + D * D;
      const wo = bv + D;
      const bo = wo + D * D;
      const brel = bo + D;
      const wff1 = brel + H * 16;
      const bff1 = wff1 + F * D;
      const wff2 = bff1 + F;
      const bff2 = wff2 + D * F;
      const wssm = bff2 + D;
      const bgrn = wssm + D * 10;
      // wgrn = bgrn + 16 * D stays zero-initialized per Heddes et al. (ICML 2025, Sec 3.1 GRN-v3)

      fillDirty(wq, D * D, 4, 3, 1);   // +-3 / +-2 Dirty-Dorf background
      fillDirty(wk, D * D, 4, 3, 1);
      fillDirty(wv, D * D, 4, 3, 1);
      fillDirty(wo, D * D, 4, 3, 1);

      if (cfg.mimeticInit !== false && cfg.enableAttention && H >= 4) {
        // Identical Mimetic Head Matrices across all layers l = 0..L-1:
        //   Head 0 (0..Dh-1):     Direct content head (0..Dh-1 -> g_{l+1}[0..Dh-1])
        //   Head 1 (Dh..2Dh-1):   Cross-depth content head (Dh..2Dh-1 -> g_{l+1}[2Dh..3Dh-1])
        //   Head 2 (2Dh..3Dh-1):  Shift / Cross-depth head A (Dh..2Dh-1 -> g_{l+1}[Dh..2Dh-1])
        //   Head 3 (3Dh..4Dh-1):  Shift / Cross-depth head B (0..Dh-1 -> g_{l+1}[3Dh..4Dh-1])
        for (let j = 0; j < Dh; j++) {
          // Head 0
          setDirtyCell(wq + j * D + j, 1, 11);
          setDirtyCell(wk + j * D + j, 1, 11);
          setDirtyCell(wv + j * D + j, 1, 11);
          setDirtyCell(wo + j * D + j, 1, 11);
          // Head 1
          setDirtyCell(wq + (Dh + j) * D + (Dh + j), 1, 11);
          setDirtyCell(wk + (Dh + j) * D + (Dh + j), 1, 11);
          setDirtyCell(wv + (Dh + j) * D + (Dh + j), 1, 11);
          setDirtyCell(wo + (2 * Dh + j) * D + (Dh + j), 1, 11);
          // Head 2
          setDirtyCell(wq + (2 * Dh + j) * D + (Dh + j), 1, 11);
          setDirtyCell(wk + (2 * Dh + j) * D + (Dh + j), 1, 11);
          setDirtyCell(wv + (2 * Dh + j) * D + (Dh + j), 1, 11);
          setDirtyCell(wo + (Dh + j) * D + (2 * Dh + j), 1, 11);
          // Head 3
          setDirtyCell(wq + (3 * Dh + j) * D + j, 1, 11);
          setDirtyCell(wk + (3 * Dh + j) * D + (3 * Dh + j), 1, 11);
          setDirtyCell(wv + (3 * Dh + j) * D + j, 1, 11);
          setDirtyCell(wo + (3 * Dh + j) * D + (3 * Dh + j), 1, 11);
        }
      } else if (cfg.mimeticInit !== false && cfg.enableAttention) {
        for (let d = 0; d < D; d++) {
          setDirtyCell(wq + d * D + d, 1, 11);
          setDirtyCell(wk + d * D + d, 1, 11);
          setDirtyCell(wv + d * D + d, 1, 11);
          setDirtyCell(wo + d * D + d, 1, 11);
        }
      }

      if (cfg.enablePisanoRoPE) {
        for (let h = 0; h < H; h++) {
          if (l === 0 && h >= halfH) {
            // Layer 0 causal lag-1 shift heads
            for (let lag = 0; lag < 16; lag++) {
              setDirtyCell(brel + h * 16 + lag, lag === 1 ? 1 : -1, 11); // +89 at lag=1, -89 elsewhere
            }
          } else {
            // Non-self context retrieval prior (lag=0 suppressed; uniform 0 across causal context u < t)
            setDirtyCell(brel + h * 16 + 0, -1, 11);
          }
        }
      }

      // DCA GRN-v3 depth-mixing weights b_grn[role, depth_m, d] (F_10 = 55 ~ 0.86 in Q6)
      if (cfg.enableDCA !== false) {
        for (let d = 0; d < D; d++) {
          // Q and V anchor on un-diluted model input g_0 (Fig. 10 & Table 9 of Heddes et al. ICML 2025)
          setDirtyCell(bgrn + (0 * 4 + 0) * D + d, 1, 10); // GRN_Q <- g_0
          setDirtyCell(bgrn + (2 * 4 + 0) * D + d, 1, 10); // GRN_V <- g_0
          setDirtyCell(bgrn + (3 * 4 + l) * D + d, 1, 9);  // GRN_FFN <- g_l
          if (l === 0) {
            setDirtyCell(bgrn + (1 * 4 + 0) * D + d, 1, 10); // Layer 0 GRN_K <- g_0
          } else {
            // Deeper layers: Head 0 (d < Dh) keys on g_0; Cross-depth heads (d >= Dh) key on previous block output g_l
            if (d < Dh) {
              setDirtyCell(bgrn + (1 * 4 + 0) * D + d, 1, 10);
            } else {
              setDirtyCell(bgrn + (1 * 4 + l) * D + d, 1, 10);
            }
          }
        }
      }

      fillDirty(wff1, F * D, 6, 5, 1);
      fillDirty(wff2, D * F, 4, 3, 2);
      fillDirty(wssm, D * 10, 6, 5, 2);
    }
    // muP zero-initialized readout W_out = 0

    const dsTrain = this._uploadSplit(trainSamples);
    const dsVal = this._uploadSplit(valSamples);
    const dsTest = this._uploadSplit(testSamples);

    const maxSlots = 1024;
    const paramsBuf = dev.createBuffer({
      size: maxSlots * 256,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST
    });
    const wPackedBuf = dev.createBuffer({
      size: totalWeightCells * 16,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC
    });
    const wValBuf = dev.createBuffer({
      size: totalWeightCells * 4,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC
    });
    const remBuf = dev.createBuffer({
      size: totalWeightCells * 2 * 4,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC
    });
    const actBuf = dev.createBuffer({
      size: totalActWords * 4,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC
    });

    dev.queue.writeBuffer(wPackedBuf, 0, wPackedInit);
    dev.queue.writeBuffer(wValBuf, 0, wValInit);

    const makeBg = (dsGpuBuf) => dev.createBindGroup({
      layout: this._bgl,
      entries: [
        { binding: 0, resource: { buffer: paramsBuf, offset: 0, size: 256 } },
        { binding: 1, resource: { buffer: dsGpuBuf } },
        { binding: 2, resource: { buffer: wPackedBuf } },
        { binding: 3, resource: { buffer: wValBuf } },
        { binding: 4, resource: { buffer: remBuf } },
        { binding: 5, resource: { buffer: actBuf } }
      ]
    });

    this._makeBg = makeBg;
    this._trainSamples = trainSamples;
    this._valSamples = valSamples;
    this._testSamples = testSamples;
    this._layout = {
      inMode, vocabOrPatch, T, D, H, Dh, F, L, K, headStride, maxB,
      projShift: Math.max(4, log2FloorPow2(D)),
      qkShift: Math.max(7, log2FloorPow2(Dh) + 5),
      ff2Shift: Math.max(5, log2FloorPow2(F)),
      headShift: Math.max(4, log2FloorPow2(D) - 1),
      offWEmb, offBEmb, offLayersW, layerWStride, offWOut, offBOut, totalWeightCells,
      offHAll, offLayerAct, layerActStride, offGHAll, offBwdScratch, offLogits, offErrOut
    };
    this._buffers = {
      paramsBuf, wPackedBuf, wValBuf, remBuf, actBuf,
      snapPackedBuf: null, snapValBuf: null,
      dsTrain, dsVal, dsTest,
      bgTrain: makeBg(dsTrain.gpuBuf),
      bgVal: makeBg(dsVal.gpuBuf),
      bgTest: makeBg(dsTest.gpuBuf)
    };
    this._hasSnapshot = false;
  }

  _packParamsSlot(targetBuf, byteOffset, { ds, curB, batchOffset, evalMode, curLayer = 0, epoch = 1 }) {
    const cfg = this.config;
    const L = this._layout;
    const u32 = new Uint32Array(targetBuf, byteOffset, TF_PARAMS_WORDS);
    const i32 = new Int32Array(targetBuf, byteOffset, TF_PARAMS_WORDS);

    let coprime = 997;
    const gcd = (a, b) => (b === 0 ? a : gcd(b, a % b));
    while (gcd(coprime, ds.count) !== 1) coprime += 2;

    u32[0] = L.inMode;
    u32[1] = L.vocabOrPatch;
    u32[2] = L.T;
    u32[3] = L.D;
    u32[4] = L.H;
    u32[5] = L.Dh;
    u32[6] = L.F;
    u32[7] = L.L;
    u32[8] = L.K;
    u32[9] = curB;
    u32[10] = batchOffset;
    u32[11] = ds.count;
    u32[12] = ds.wordsPerSample;
    u32[13] = ds.offLabels;
    u32[14] = evalMode ? 1 : 0;
    u32[15] = curLayer;

    u32[16] = cfg.enableAttention ? 1 : 0;
    u32[17] = cfg.enableFFN ? 1 : 0;
    u32[18] = cfg.enablePisanoRoPE ? 1 : 0;
    u32[19] = cfg.enableCassiniSSM ? 1 : 0;

    u32[20] = cfg.mulMode === 'gloat16_uniform' ? 2 : (cfg.mulMode === 'lucas_butterfly' ? 1 : 0);
    u32[21] = cfg.dirtySlots | 0;
    i32[22] = cfg.maxWeightOrd | 0;
    i32[23] = cfg.actCap | 0;

    i32[24] = cfg.attnTau | 0;
    i32[25] = cfg.outTau | 0;
    u32[26] = L.projShift;
    u32[27] = L.qkShift;

    u32[28] = L.ff2Shift;
    u32[29] = L.headShift;
    i32[30] = (cfg.lrMultEmb ?? 8) | 0;
    i32[31] = (cfg.lrMultAttn ?? 14) | 0;

    i32[32] = (cfg.lrMultFfn ?? 6) | 0;
    i32[33] = (cfg.lrMultOut ?? 2) | 0;
    i32[34] = cfg.stepCap | 0;
    u32[35] = ((epoch * 2654435761) >>> 0) % Math.max(1, ds.count);

    u32[36] = L.offWEmb;
    u32[37] = L.offBEmb;
    u32[38] = L.offLayersW;
    u32[39] = L.layerWStride;

    u32[40] = L.offWOut;
    u32[41] = L.offBOut;
    u32[42] = L.offHAll;
    u32[43] = L.offLayerAct;

    u32[44] = L.layerActStride;
    u32[45] = L.offGHAll;
    u32[46] = L.offBwdScratch;
    u32[47] = L.offLogits;

    u32[48] = L.offErrOut;
    u32[49] = L.maxB;
    u32[50] = coprime;
    u32[51] = L.totalWeightCells;

    u32[52] = cfg.enableDCA !== false ? 1 : 0;
    u32[53] = L.headStride;
    u32[54] = 0;
    u32[55] = 0;
  }

  _encodeBatchPass(enc, bg, curB, ds, batchOffset, evalMode, epoch, baseSlot = 0, hostRing = null) {
    const L = this._layout;
    const p = this._pipelines;
    const ring = hostRing || new ArrayBuffer(16 * 256);
    let slot = baseSlot;
    for (let l = 0; l < L.L; l++, slot++) {
      this._packParamsSlot(ring, (hostRing ? slot : (slot - baseSlot)) * 256, { ds, curB, batchOffset, evalMode, curLayer: l, epoch });
    }
    if (!evalMode) {
      for (let l = L.L - 1; l >= 0; l--, slot++) {
        this._packParamsSlot(ring, (hostRing ? slot : (slot - baseSlot)) * 256, { ds, curB, batchOffset, evalMode: false, curLayer: l, epoch });
      }
    }
    if (!hostRing) {
      this.device.queue.writeBuffer(this._buffers.paramsBuf, baseSlot * 256, ring, 0, (slot - baseSlot) * 256);
    }

    const pass = enc.beginComputePass();
    let sIdx = baseSlot;
    for (let l = 0; l < L.L; l++, sIdx++) {
      pass.setBindGroup(0, bg, [sIdx * 256]);
      if (l === 0) {
        pass.setPipeline(p.embedFwd);
        pass.dispatchWorkgroups(Math.ceil((curB * L.T * L.D) / 64));
      }
      pass.setPipeline(p.grnFwd);
      pass.dispatchWorkgroups(Math.ceil((curB * L.T) / 64));
      if (this.config.enableCassiniSSM) {
        pass.setPipeline(p.ssmFwd);
        pass.dispatchWorkgroups(Math.ceil(curB / 64));
      }
      pass.setPipeline(p.qkvFwd);
      pass.dispatchWorkgroups(Math.ceil((curB * L.T * L.D) / 64));
      pass.setPipeline(p.ropeFwd);
      pass.dispatchWorkgroups(Math.ceil((curB * L.T * (L.D >> 1)) / 64));
      pass.setPipeline(p.attnFwd);
      pass.dispatchWorkgroups(Math.ceil((curB * L.H * L.T) / 64));
      pass.setPipeline(p.woResFwd);
      pass.dispatchWorkgroups(Math.ceil((curB * L.T * L.D) / 64));
      pass.setPipeline(p.ffn1Fwd);
      pass.dispatchWorkgroups(Math.ceil((curB * L.T * L.F) / 64));
      pass.setPipeline(p.ffn2Fwd);
      pass.dispatchWorkgroups(Math.ceil((curB * L.T * L.D) / 64));
      if (l === L.L - 1) {
        pass.setPipeline(p.headFwdBwd);
        pass.dispatchWorkgroups(Math.ceil(curB / 64));
      }
    }
    if (!evalMode) {
      for (let l = L.L - 1; l >= 0; l--, sIdx++) {
        pass.setBindGroup(0, bg, [sIdx * 256]);
        pass.setPipeline(p.ffn1Bwd);
        pass.dispatchWorkgroups(Math.ceil((curB * L.T * L.F) / 64));
        pass.setPipeline(p.ffn2Bwd);
        pass.dispatchWorkgroups(Math.ceil((curB * L.T * L.D) / 64));
        pass.setPipeline(p.woBwd);
        pass.dispatchWorkgroups(Math.ceil((curB * L.T * L.D) / 64));
        pass.setPipeline(p.attnBwdQ);
        pass.dispatchWorkgroups(Math.ceil((curB * L.H * L.T) / 64));
        pass.setPipeline(p.attnBwdKV);
        pass.dispatchWorkgroups(Math.ceil((curB * L.H * L.T) / 64));
        pass.setPipeline(p.ropeBwd);
        pass.dispatchWorkgroups(Math.ceil((curB * L.T * (L.D >> 1)) / 64));
        pass.setPipeline(p.qkvBwd);
        pass.dispatchWorkgroups(Math.ceil((curB * L.T * L.D) / 64));

        pass.setPipeline(p.updAttn);
        pass.dispatchWorkgroups(Math.ceil((L.D * L.D + L.D + L.H * 16 + 16 * L.D) / 128));
        pass.setPipeline(p.updFfnSsm);
        pass.dispatchWorkgroups(Math.ceil((L.F * L.D + L.F + L.D + L.D * 10) / 128));
        if (l === 0) {
          const headEmbCells = (L.L + 1) * L.K * L.D + L.K + L.vocabOrPatch * L.D + L.D;
          pass.setPipeline(p.updHeadEmb);
          pass.dispatchWorkgroups(Math.ceil(headEmbCells / 128));
        }
      }
    }
    pass.end();
  }

  async trainEpoch(epoch = 1) {
    const ds = this._buffers.dsTrain;
    const bg = this._buffers.bgTrain;
    const L = this._layout;
    const B = L.maxB;
    const t0 = performance.now();

    const slotsPerBatch = 2 * L.L;
    const chunkCap = this.config.mulMode === 'lucas_butterfly' ? 1 : 4;
    const maxBatchesPerChunk = Math.min(chunkCap, Math.max(1, Math.floor(1024 / slotsPerBatch)));
    const hostRing = new ArrayBuffer(1024 * 256);
    let start = 0;
    while (start < ds.count) {
      const enc = this.device.createCommandEncoder();
      let slotCursor = 0;
      let batchesInChunk = 0;
      const starts = [];
      while (start < ds.count && batchesInChunk < maxBatchesPerChunk) {
        const curB = Math.min(B, ds.count - start);
        starts.push({ start, curB, baseSlot: slotCursor });
        for (let l = 0; l < L.L; l++, slotCursor++) {
          this._packParamsSlot(hostRing, slotCursor * 256, { ds, curB, batchOffset: start, evalMode: false, curLayer: l, epoch });
        }
        for (let l = L.L - 1; l >= 0; l--, slotCursor++) {
          this._packParamsSlot(hostRing, slotCursor * 256, { ds, curB, batchOffset: start, evalMode: false, curLayer: l, epoch });
        }
        start += curB;
        batchesInChunk++;
      }
      this.device.queue.writeBuffer(this._buffers.paramsBuf, 0, hostRing, 0, slotCursor * 256);
      for (const item of starts) {
        this._encodeBatchPass(enc, bg, item.curB, ds, item.start, false, epoch, item.baseSlot, hostRing);
      }
      this.device.queue.submit([enc.finish()]);
      await this.device.queue.onSubmittedWorkDone();
    }
    return { epoch, epochMs: performance.now() - t0 };
  }

  async evaluate(split = 'test') {
    const ds = split === 'train' ? this._buffers.dsTrain : (split === 'val' ? this._buffers.dsVal : this._buffers.dsTest);
    const bg = split === 'train' ? this._buffers.bgTrain : (split === 'val' ? this._buffers.bgVal : this._buffers.bgTest);
    const samples = split === 'train' ? this._trainSamples : (split === 'val' ? this._valSamples : this._testSamples);
    const L = this._layout;
    const B = L.maxB;

    const readBuf = this.device.createBuffer({
      size: B * L.headStride * 4,
      usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ
    });

    let correct = 0;
    for (let start = 0; start < ds.count; start += B) {
      const curB = Math.min(B, ds.count - start);
      const enc = this.device.createCommandEncoder();
      this._encodeBatchPass(enc, bg, curB, ds, start, true, 1);
      enc.copyBufferToBuffer(this._buffers.actBuf, L.offLogits * 4, readBuf, 0, curB * L.headStride * 4);
      this.device.queue.submit([enc.finish()]);
      await readBuf.mapAsync(GPUMapMode.READ);
      const logits = new Int32Array(readBuf.getMappedRange().slice(0));
      readBuf.unmap();

      for (let s = 0; s < curB; s++) {
        let bestK = 0;
        let bestV = -2147483648;
        const base = s * L.headStride;
        for (let k = 0; k < L.K; k++) {
          const v = logits[base + k];
          if (v > bestV) { bestV = v; bestK = k; }
        }
        if (bestK === samples[start + s].label) correct++;
      }
    }
    readBuf.destroy();
    return { acc: (correct / Math.max(1, ds.count)) * 100, correct, total: ds.count };
  }

  /**
   * Replaces GPU training/val/test datasets in-place while preserving all learned Dirty-Dorf weights
   * and remainders, enabling continuous closed-loop neural <-> qCSP reinforcement.
   */
  swapDatasetsGPU(trainSamples, valSamples = trainSamples, testSamples = valSamples) {
    if (!this._buffers || !this._makeBg) {
      throw new Error('GoldenCausalTransformerWebGPU must be initialized via initPipelines()+setup() before swapDatasetsGPU()');
    }
    for (const k of ['dsTrain', 'dsVal', 'dsTest']) {
      if (this._buffers[k]?.gpuBuf) this._buffers[k].gpuBuf.destroy();
    }
    const dsTrain = this._uploadSplit(trainSamples);
    const dsVal = this._uploadSplit(valSamples);
    const dsTest = this._uploadSplit(testSamples);
    this._trainSamples = trainSamples;
    this._valSamples = valSamples;
    this._testSamples = testSamples;
    this._buffers.dsTrain = dsTrain;
    this._buffers.dsVal = dsVal;
    this._buffers.dsTest = dsTest;
    this._buffers.bgTrain = this._makeBg(dsTrain.gpuBuf);
    this._buffers.bgVal = this._makeBg(dsVal.gpuBuf);
    this._buffers.bgTest = this._makeBg(dsTest.gpuBuf);
  }

  /**
   * Runs forward inference directly on Dawn WebGPU for token sequence batch(es), returning
   * exact i32 logits [batch x K] plus optional A+(G+) bitmask-constrained best token selections.
   */
  async forwardNextLogitsGPU(tokenSequences, { mask8WordsBatch = null } = {}) {
    if (!this._buffers || !this._makeBg || !this._layout) {
      throw new Error('GoldenCausalTransformerWebGPU must be initialized before forwardNextLogitsGPU()');
    }
    const L = this._layout;
    const B = L.maxB;
    const total = tokenSequences.length;
    if (total === 0) return { logitsBatch: [], maskedBestTokens: new Uint32Array(0) };

    const samples = tokenSequences.map((seq) => {
      const toks = new Uint32Array(L.T);
      const src = seq.tokens ?? seq;
      const len = Math.min(L.T, src.length);
      for (let j = 0; j < len; j++) {
        toks[L.T - len + j] = (src[src.length - len + j] | 0) >>> 0;
      }
      return { tokens: toks, label: 0 };
    });

    const dsQuery = this._uploadSplit(samples);
    const bgQuery = this._makeBg(dsQuery.gpuBuf);
    const readBuf = this.device.createBuffer({
      size: B * L.headStride * 4,
      usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ
    });

    const logitsBatch = new Array(total);
    const maskedBestTokens = new Uint32Array(total);

    try {
      for (let start = 0; start < total; start += B) {
        const curB = Math.min(B, total - start);
        const enc = this.device.createCommandEncoder();
        this._encodeBatchPass(enc, bgQuery, curB, dsQuery, start, true, 1);
        enc.copyBufferToBuffer(this._buffers.actBuf, L.offLogits * 4, readBuf, 0, curB * L.headStride * 4);
        this.device.queue.submit([enc.finish()]);
        await readBuf.mapAsync(GPUMapMode.READ);
        const flat = new Int32Array(readBuf.getMappedRange().slice(0));
        readBuf.unmap();

        for (let s = 0; s < curB; s++) {
          const idx = start + s;
          const row = flat.slice(s * L.headStride, s * L.headStride + L.K);
          logitsBatch[idx] = row;
          const mask = mask8WordsBatch ? mask8WordsBatch[idx] : null;
          let bestK = 0;
          let bestV = -2147483648;
          for (let k = 0; k < L.K; k++) {
            if (mask && ((mask[k >>> 5] >>> (k & 31)) & 1) === 0) continue;
            if (row[k] > bestV) {
              bestV = row[k];
              bestK = k;
            }
          }
          maskedBestTokens[idx] = bestK;
        }
      }
    } finally {
      readBuf.destroy();
      dsQuery.gpuBuf.destroy();
    }

    return { logitsBatch, maskedBestTokens };
  }

  async snapshotWeights() {
    const dev = this.device;
    const b = this._buffers;
    if (!b?.wPackedBuf) return;
    if (!b.snapPackedBuf) {
      b.snapPackedBuf = dev.createBuffer({ size: b.wPackedBuf.size, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC });
      b.snapValBuf = dev.createBuffer({ size: b.wValBuf.size, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC });
    }
    const enc = dev.createCommandEncoder();
    enc.copyBufferToBuffer(b.wPackedBuf, 0, b.snapPackedBuf, 0, b.wPackedBuf.size);
    enc.copyBufferToBuffer(b.wValBuf, 0, b.snapValBuf, 0, b.wValBuf.size);
    dev.queue.submit([enc.finish()]);
    await dev.queue.onSubmittedWorkDone();
    this._hasSnapshot = true;
  }

  async restoreWeights() {
    if (!this._hasSnapshot) return false;
    const dev = this.device;
    const b = this._buffers;
    const enc = dev.createCommandEncoder();
    enc.copyBufferToBuffer(b.snapPackedBuf, 0, b.wPackedBuf, 0, b.wPackedBuf.size);
    enc.copyBufferToBuffer(b.snapValBuf, 0, b.wValBuf, 0, b.wValBuf.size);
    dev.queue.submit([enc.finish()]);
    await dev.queue.onSubmittedWorkDone();
    return true;
  }

  async exportCheckpoint(meta = {}) {
    if (!this._buffers?.wPackedBuf || !this._layout) {
      throw new Error('GoldenCausalTransformerWebGPU must be initialized before exportCheckpoint()');
    }
    const dev = this.device;
    const b = this._buffers;
    const L = this._layout;
    const cfg = this.config;

    const readPacked = dev.createBuffer({ size: b.wPackedBuf.size, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
    const readVal = dev.createBuffer({ size: b.wValBuf.size, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
    const readRem = dev.createBuffer({ size: b.remBuf.size, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
    const enc = dev.createCommandEncoder();
    enc.copyBufferToBuffer(b.wPackedBuf, 0, readPacked, 0, b.wPackedBuf.size);
    enc.copyBufferToBuffer(b.wValBuf, 0, readVal, 0, b.wValBuf.size);
    enc.copyBufferToBuffer(b.remBuf, 0, readRem, 0, b.remBuf.size);
    dev.queue.submit([enc.finish()]);

    await Promise.all([
      readPacked.mapAsync(GPUMapMode.READ),
      readVal.mapAsync(GPUMapMode.READ),
      readRem.mapAsync(GPUMapMode.READ)
    ]);
    const wPacked = new Uint32Array(readPacked.getMappedRange(0, L.totalWeightCells * 16).slice(0));
    const wVal = new Int32Array(readVal.getMappedRange(0, L.totalWeightCells * 4).slice(0));
    const wRem = new Int32Array(readRem.getMappedRange(0, L.totalWeightCells * 8).slice(0));
    readPacked.unmap();
    readVal.unmap();
    readRem.unmap();
    readPacked.destroy();
    readVal.destroy();
    readRem.destroy();

    const checksum = computeCausalWeightChecksum(wPacked, wVal, wRem);
    let nonZeroCount = 0;
    let maxAbsWeight = 0;
    for (let i = 0; i < L.totalWeightCells; i++) {
      const v = wVal[i];
      if (v !== 0) {
        nonZeroCount += 1;
        const av = Math.abs(v);
        if (av > maxAbsWeight) maxAbsWeight = av;
      }
    }

    return {
      format: GOLDEN_CAUSAL_TF_CHECKPOINT_FORMAT,
      version: 1,
      createdAt: new Date().toISOString(),
      endianness: 'little',
      checksum,
      architecture: {
        inMode: cfg.inMode,
        vocabOrPatch: L.vocabOrPatch,
        seqLen: L.T,
        dModel: L.D,
        numHeads: L.H,
        ffnDim: L.F,
        numLayers: L.L,
        numClasses: L.K,
        mulMode: cfg.mulMode,
        enablePisanoRoPE: Boolean(cfg.enablePisanoRoPE),
        enableCassiniSSM: Boolean(cfg.enableCassiniSSM),
        enableDCA: cfg.enableDCA !== false,
        dirtySlots: cfg.dirtySlots | 0,
        maxWeightOrd: cfg.maxWeightOrd | 0,
        actCap: cfg.actCap | 0,
        totalWeightCells: L.totalWeightCells
      },
      weightStats: {
        totalWeightCells: L.totalWeightCells,
        nonZeroWeights: nonZeroCount,
        sparsityPct: +((1 - nonZeroCount / Math.max(1, L.totalWeightCells)) * 100).toFixed(2),
        maxAbsWeight
      },
      meta: { ...meta },
      weights: {
        wPackedBase64: bytesToBase64Causal(new Uint8Array(wPacked.buffer)),
        wValBase64: bytesToBase64Causal(new Uint8Array(wVal.buffer)),
        wRemBase64: bytesToBase64Causal(new Uint8Array(wRem.buffer))
      }
    };
  }

  loadCheckpoint(checkpoint) {
    if (!checkpoint || checkpoint.format !== GOLDEN_CAUSAL_TF_CHECKPOINT_FORMAT) {
      throw new Error(`Invalid GoldenCausalTransformer checkpoint format: ${checkpoint?.format}`);
    }
    if (!this._buffers?.wPackedBuf || !this._layout) {
      throw new Error('GoldenCausalTransformerWebGPU must be initialized via setup() before loadCheckpoint()');
    }
    const arch = checkpoint.architecture ?? {};
    const L = this._layout;
    if (arch.totalWeightCells !== L.totalWeightCells || arch.dModel !== L.D || arch.numLayers !== L.L || arch.numClasses !== L.K) {
      throw new RangeError(`Causal checkpoint architecture mismatch: expected (${L.L}L,${L.D}D,${L.K}K,${L.totalWeightCells}W), got (${arch.numLayers}L,${arch.dModel}D,${arch.numClasses}K,${arch.totalWeightCells}W)`);
    }
    const pBytes = base64ToBytesCausal(checkpoint.weights.wPackedBase64);
    const vBytes = base64ToBytesCausal(checkpoint.weights.wValBase64);
    const rBytes = base64ToBytesCausal(checkpoint.weights.wRemBase64);
    const wPacked = new Uint32Array(pBytes.buffer, pBytes.byteOffset, pBytes.byteLength >>> 2).slice();
    const wVal = new Int32Array(vBytes.buffer, vBytes.byteOffset, vBytes.byteLength >>> 2).slice();
    const wRem = new Int32Array(rBytes.buffer, rBytes.byteOffset, rBytes.byteLength >>> 2).slice();
    const chk = computeCausalWeightChecksum(wPacked, wVal, wRem);
    if (checkpoint.checksum && chk !== checkpoint.checksum) {
      throw new Error(`Causal checkpoint checksum mismatch: expected ${checkpoint.checksum}, computed ${chk}`);
    }
    this.device.queue.writeBuffer(this._buffers.wPackedBuf, 0, wPacked);
    this.device.queue.writeBuffer(this._buffers.wValBuf, 0, wVal);
    this.device.queue.writeBuffer(this._buffers.remBuf, 0, wRem);
    return { restoredWeights: L.totalWeightCells, checksum: chk };
  }

  destroy() {
    const b = this._buffers;
    if (!b) return;
    for (const k of ['paramsBuf', 'wPackedBuf', 'wValBuf', 'remBuf', 'actBuf', 'snapPackedBuf', 'snapValBuf']) {
      if (b[k]) b[k].destroy();
    }
    for (const k of ['dsTrain', 'dsVal', 'dsTest']) {
      if (b[k]?.gpuBuf) b[k].gpuBuf.destroy();
    }
    this._buffers = null;
  }
}

export const GOLDEN_CAUSAL_TF_CHECKPOINT_FORMAT = 'numerak-golden-causal-tf-v1';

const B64_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

function bytesToBase64Causal(bytes) {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString('base64');
  }
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i];
    const b = i + 1 < bytes.length ? bytes[i + 1] : 0;
    const c = i + 2 < bytes.length ? bytes[i + 2] : 0;
    const tri = (a << 16) | (b << 8) | c;
    out += B64_ALPHABET[(tri >>> 18) & 63];
    out += B64_ALPHABET[(tri >>> 12) & 63];
    out += i + 1 < bytes.length ? B64_ALPHABET[(tri >>> 6) & 63] : '=';
    out += i + 2 < bytes.length ? B64_ALPHABET[tri & 63] : '=';
  }
  return out;
}

function base64ToBytesCausal(b64) {
  if (typeof Buffer !== 'undefined') {
    const buf = Buffer.from(b64, 'base64');
    return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
  }
  const clean = b64.replace(/=+$/, '');
  const out = new Uint8Array((clean.length * 3) >>> 2);
  let p = 0;
  for (let i = 0; i < clean.length; i += 4) {
    const c0 = B64_ALPHABET.indexOf(clean[i]);
    const c1 = B64_ALPHABET.indexOf(clean[i + 1]);
    const c2 = i + 2 < clean.length ? B64_ALPHABET.indexOf(clean[i + 2]) : 0;
    const c3 = i + 3 < clean.length ? B64_ALPHABET.indexOf(clean[i + 3]) : 0;
    const tri = (c0 << 18) | (c1 << 12) | (c2 << 6) | c3;
    out[p++] = (tri >>> 16) & 255;
    if (i + 2 < clean.length) out[p++] = (tri >>> 8) & 255;
    if (i + 3 < clean.length) out[p++] = tri & 255;
  }
  return out.subarray(0, p);
}

function fnv1aCausal(h, u32Val) {
  let x = (h ^ (u32Val & 0xff)) >>> 0;
  x = Math.imul(x, 16777619) >>> 0;
  x = Math.imul(x ^ ((u32Val >>> 8) & 0xff), 16777619) >>> 0;
  x = Math.imul(x ^ ((u32Val >>> 16) & 0xff), 16777619) >>> 0;
  x = Math.imul(x ^ ((u32Val >>> 24) & 0xff), 16777619) >>> 0;
  return x;
}

function computeCausalWeightChecksum(wPacked, wVal, wRem) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < wPacked.length; i++) h = fnv1aCausal(h, wPacked[i]);
  for (let i = 0; i < wVal.length; i++) h = fnv1aCausal(h, wVal[i] >>> 0);
  if (wRem) {
    for (let i = 0; i < wRem.length; i++) h = fnv1aCausal(h, wRem[i] >>> 0);
  }
  return h.toString(16).padStart(8, '0');
}
