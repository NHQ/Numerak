/**
 * Pure-Integer WebGPU Compute Engine for Numerak Golden Neural Graphs
 *
 * Executes 100% integer (`i32` / `u32`, zero `f32`) training and inference directly on WebGPU
 * for all four Numerak test architectures inside a unified 7-binding compute heap:
 *   1. `tape_1d`    - Shared Overlapping 1D Dirty Dorf Tape (+ optional learnable offsets & Layer 1b)
 *   2. `global_mlp` - Disjoint Full-Connected Dirty Dorf MLP (+ optional Layer 1b & KAN-QKV)
 *   3. `deform_2d`  - Compact 2D Deformable Spatial KAN-QKV (16 learnable `(cx, cy, stride)` tokens)
 *   4. `unified_bm` - 1-Shot Deconflicted Golden Boltzmann Bus (GPU-accelerated batch inference)
 *
 * Every activation site (`featureActivation`, `hiddenActivation`, `hiddenActivation2`,
 * `attnActivation`, `outputActivation`) supports all three pure-integer activations:
 *   - `relu_cone`      (0): Clamped positive cone / bipolar Golay margin hinge
 *   - `golden_softmax` (1): Exact Base-Phi Fibonacci decay `F_{16 - step} / sum`
 *   - `golden_sigmoid` (2): Exact Fibonacci rational `256 * F_{10 + k} / (F_{10 + k} + F_{10 - k})`
 *
 * Works identically in browser WebGPU (`navigator.gpu`) and Node WebGPU test runners.
 */

import { FIB_I32 } from './GoldenBoltzmann.js';
import { createGolayClassCodebook } from './GoldenECC.js';
import { computeWeightlessSelfAttention } from './GoldenSelfAttention.js';
import {
  extractGrayscaleOctaveFeatures,
  buildOneShotUnifiedBM
} from './GoldenUnifiedBus.js';

export const ACT_ID = {
  relu_cone: 0,
  golden_softmax: 1,
  golden_sigmoid: 2
};

export const ARCH_ID = {
  tape_1d: 0,
  global_mlp: 1,
  deform_2d: 2,
  unified_bm: 3
};

export const SCHEDULE_ID = {
  three_stage: 0,
  constant: 1,
  fwht_finetune: 2,
  fwht_standalone: 3
};

export const DEFAULT_GPU_CONFIG = {
  arch: 'tape_1d',                 // 'tape_1d' | 'global_mlp' | 'deform_2d' | 'unified_bm'
  dataset: 'mnist',                // 'mnist' | 'fashion'
  useCurvature: true,
  useOctaveSeam: false,            // Auto-enabled for Fashion-MNIST
  // Activation selectors everywhere an activation lives
  featureActivation: 'relu_cone',
  hiddenActivation: 'relu_cone',
  hiddenActivation2: 'relu_cone',
  attnActivation: 'relu_cone',
  outputActivation: 'relu_cone',
  // MLP & Architecture params
  hiddenDim: 192,                  // 64..512 (for deform_2d: 16 * tokenChannels)
  numLayers: 1,                    // 1 or 2 hidden layers (tape_1d / global_mlp)
  hiddenDim2: 96,                  // Second hidden layer width when numLayers === 2
  tapeStride: 392,                 // Shared 1D tape stride (128..784)
  learnOffsets: false,             // Learnable 1D tape offsets
  maxOffsetDisp: 16,
  tokenChannels: 16,               // For deform_2d (16 tokens * C)
  enableKanQkv: true,              // KAN-QKV self-attention (deform_2d / optional global_mlp)
  learnGeometry: true,             // Learnable 2D (cx, cy, stride)
  maxCenterDisp: 3,
  bmHiddenSize: 3136,              // 1568 | 3136 | 6272 for unified_bm
  // Weight size & Dirty Dorf params
  dirtySlots: 4,                   // 2, 3, or 4 Fibonacci slots per Dirty Dorf cell
  maxWeightOrd: 20,                // 10..24 max Fibonacci ordinal per limb
  initDensity: 4,                  // Non-zero init fraction: 1/4, 1/8, 1/2 (denominator 2, 4, 8)
  stepCapL1: 3,                    // 2..4
  stepCapL2: 4,                    // 2..5
  stepCapKan: 2,                   // 2..3
  // Golden Numerology & FWHT Spectral params
  targetMarginOrd: 16,             // F_16 = 987
  gradDivL1Ord: 14,                // F_14 = 377
  gradDivL2Ord: 15,                // F_15 = 610
  gradDivKanOrd: 23,               // F_23 = 28657
  gradDivPosOrd: 27,               // F_27 = 196418
  gradDivStrideOrd: 28,            // F_28 = 317811
  activationTauOrd: 10,            // F_10 = 55 temperature scale for Golden Softmax / Sigmoid
  enableFwhtSpectral: true,
  weightBrakeThreshold: 36,
  weightAccelThreshold: 20,
  maxDeltaOrd: 1,                  // 1 or 2
  geomAutoBrake: true,             // Automatic FWHT braking on 2D geometry (no manual epoch freeze)
  golayEccEnabled: true,
  // Training, Batch & Epoch params
  epochs: 8,
  batchSize: 64,                   // 21, 32, 34, 55, 64, 89, 128, 256
  maxTrainSamples: 5000,           // Up to 50000 when full IDX is loaded
  valSplitPct: 10,
  scheduleMode: 'fwht_finetune',   // 'three_stage' | 'constant' | 'fwht_finetune' | 'fwht_standalone'
  seed: 2026
};

// ============================================================================
// PURE-INTEGER FEATURE EXTRACTION (SHARED BY BROWSER UI & NODE GPU TESTS)
// ============================================================================

/**
 * Extracts 4x14x14 pooled 2nd-derivative curvature bits using selectable pure-integer
 * Torus Q=K=V activation (`relu_cone` | `golden_softmax` | `golden_sigmoid`).
 */
export function extractCurvaturePlane784(img28, featureActivation = 'relu_cone') {
  const act = featureActivation === 'golden_softmax' || featureActivation === 'golden_sigmoid'
    ? featureActivation
    : 'relu_cone';
  const sa = computeWeightlessSelfAttention(img28, {
    activation: act,
    tau: 40960,
    passes: 2,
    dim: 28
  });
  const out = new Uint8Array(784);
  const fb = sa.featureBits;
  for (let ch = 0; ch < 4; ch++) {
    const srcOff = ch * 784;
    const dstOff = ch * 196;
    for (let py = 0; py < 14; py++) {
      const r0 = py * 2;
      for (let px = 0; px < 14; px++) {
        const c0 = px * 2;
        if (
          fb[srcOff + r0 * 28 + c0] ||
          fb[srcOff + r0 * 28 + c0 + 1] ||
          fb[srcOff + (r0 + 1) * 28 + c0] ||
          fb[srcOff + (r0 + 1) * 28 + c0 + 1]
        ) {
          out[dstOff + py * 14 + px] = 1;
        }
      }
    }
  }
  return out;
}

/**
 * Prepares binary/grayscale feature planes for one 28x28 sample.
 */
export function prepareSamplePlanes(rawImg784, {
  isFashion = false,
  useCurvature = true,
  useOctaveSeam = false,
  featureActivation = 'relu_cone'
} = {}) {
  if (isFashion) {
    const f = extractGrayscaleOctaveFeatures(rawImg784);
    const curv = useCurvature
      ? (featureActivation === 'relu_cone' ? f.curv784 : extractCurvaturePlane784(f.silhouette784, featureActivation))
      : null;
    const planes = [f.silhouette784];
    if (curv) planes.push(curv);
    if (useOctaveSeam) planes.push(f.octaveSeam784);
    return {
      img: f.silhouette784,
      curv: curv || new Uint8Array(784),
      aux: useOctaveSeam ? f.octaveSeam784 : null,
      planes
    };
  }
  // Digit MNIST binary image (normalize > 0 to 1)
  const bin = new Uint8Array(784);
  for (let i = 0; i < 784; i++) bin[i] = rawImg784[i] > 0 ? 1 : 0;
  const curv = useCurvature ? extractCurvaturePlane784(bin, featureActivation) : null;
  const planes = curv ? [bin, curv] : [bin];
  return {
    img: bin,
    curv: curv || new Uint8Array(784),
    aux: null,
    planes
  };
}

/**
 * Packs an array of prepared samples into compact GPU `Uint32Array` buffers:
 *   - For `tape_1d` / `global_mlp`: 1-bit-per-pixel packed `wordsPerSample = ceil(inDim / 32)` u32s
 *   - For `deform_2d`: 1-bit-per-pixel packed 784-bit blocks (25 u32s per 784-plane) so both
 *     2D tap lookups and finite-difference `(x+1) - (x-1)` run in O(1) bit extraction on GPU.
 */
export function packSamplesForGPU(preparedSamples, arch) {
  const N = preparedSamples.length;
  const numPlanes = preparedSamples[0].planes.length;
  const inDim = numPlanes * 784;
  const wordsPerPlane = 25; // ceil(784 / 32) = 25 u32s per 784-bit plane
  const wordsPerSample = arch === 'deform_2d'
    ? (numPlanes * wordsPerPlane)
    : Math.ceil(inDim / 32);

  const packed = new Uint32Array(N * wordsPerSample);
  const labels = new Uint32Array(N);

  for (let s = 0; s < N; s++) {
    const samp = preparedSamples[s];
    labels[s] = samp.label >>> 0;
    const base = s * wordsPerSample;
    if (arch === 'deform_2d') {
      for (let p = 0; p < numPlanes; p++) {
        const pl = samp.planes[p];
        const pBase = base + p * wordsPerPlane;
        for (let i = 0; i < 784; i++) {
          if (pl[i] > 0) packed[pBase + (i >>> 5)] |= (1 << (i & 31));
        }
      }
    } else {
      let bitPos = 0;
      for (let p = 0; p < numPlanes; p++) {
        const pl = samp.planes[p];
        for (let i = 0; i < 784; i++) {
          if (pl[i] > 0) packed[base + (bitPos >>> 5)] |= (1 << (bitPos & 31));
          bitPos++;
        }
      }
    }
  }
  return { packed, labels, inDim, numPlanes, wordsPerSample };
}

// ============================================================================
// PURE-INTEGER WGSL COMPUTE SHADER SUITE (ZERO F32, STRICT TINT/NAGA COMPLIANT)
// ============================================================================

const WGSL_COMMON = /* wgsl */ `
struct Params {
  arch: u32,                // 0=tape_1d, 1=global_mlp, 2=deform_2d
  in_dim: u32,              // 784, 1568, or 2352
  words_per_sample: u32,    // packed u32 words per sample
  num_planes: u32,          // 1, 2, or 3 (784-bit planes)

  hidden_dim: u32,          // H1 (64..512)
  hidden_dim2: u32,         // H2 when num_layers==2, else H1
  num_layers: u32,          // 1 or 2
  out_dims: u32,            // 24 (Golay)

  batch_size: u32,          // active samples in this minibatch
  batch_offset: u32,        // start index in shuffled sample order
  total_samples: u32,       // N
  coprime_step: u32,        // coprime stride for deterministic shuffle

  epoch_seed: u32,          // ep * 37
  tape1_len: u32,           // W1 cell count
  tape1b_len: u32,          // W1b cell count (H2 * H1)
  tape2_len: u32,           // W2 cell count (24 * H_out)

  taps_per_ch: u32,         // 49 + 36 * extraBlocks for deform_2d
  num_tokens: u32,          // 16
  token_channels: u32,      // C = H1 / 16
  enable_kan_qkv: u32,      // 0 or 1

  learn_geom: u32,          // 0 or 1 (1D offsets or 2D cx/cy/stride)
  freeze_geom: u32,         // 0 or 1
  max_disp: u32,            // maxOffsetDisp or maxCenterDisp
  max_offset: u32,          // max valid tape offset

  hidden_act: u32,          // 0=relu_cone, 1=golden_softmax, 2=golden_sigmoid
  hidden_act2: u32,         // 0=relu_cone, 1=golden_softmax, 2=golden_sigmoid
  attn_act: u32,            // 0=relu_cone, 1=golden_softmax, 2=golden_sigmoid
  output_act: u32,          // 0=relu_cone, 1=golden_softmax, 2=golden_sigmoid

  target_margin: i32,       // F_{targetMarginOrd}
  act_tau: i32,             // F_{activationTauOrd}
  dirty_slots: u32,         // 2, 3, or 4
  max_weight_ord: i32,      // 10..24

  base_ord_l1: i32,         // Current epoch Fibonacci ordinal for L1 divisor
  base_ord_l2: i32,         // Current epoch Fibonacci ordinal for L2 divisor
  base_ord_kan: i32,        // Current epoch Fibonacci ordinal for KAN divisor
  base_cap_l1: i32,         // Current epoch stepCap for L1

  base_cap_l2: i32,         // Current epoch stepCap for L2
  base_cap_kan: i32,        // Current epoch stepCap for KAN
  div_pos: i32,             // Base divisor for 2D cx/cy or 1D offsets
  div_stride: i32,          // Base divisor for 2D stride

  enable_fwht: u32,         // 0 or 1
  geom_auto_brake: u32,     // 0 or 1
  brake_th: i32,            // FWHT brake hysteresis threshold
  accel_th: i32,            // FWHT accel hysteresis threshold

  min_delta: i32,           // -1
  max_delta: i32,           // +1 or +2
  geom_brake_th: i32,       // 5
  geom_accel_th: i32,       // 6

  // Word offsets inside unified buffers
  off_w1: u32,
  off_b1: u32,
  off_w1b: u32,
  off_b1b: u32,

  off_w2: u32,
  off_b2: u32,
  off_kan: u32,
  off_offsets: u32,         // in weightsVal (initOffsets follows at +H1)

  off_geom: u32,            // in weightsVal: cx[16], cy[16], stride[16], initCx[16], initCy[16]
  off_rem_geom: u32,        // in remBuf: remOffsets[H1] or remCx/Cy/Stride[48]
  off_labels: u32,          // in datasetPacked
  off_golay: u32,           // in datasetPacked (240 i32 encoded as u32)

  // Offsets inside actBuf
  off_z1: u32,
  off_h1: u32,
  off_z1b: u32,
  off_h2: u32,

  off_q: u32,
  off_k: u32,
  off_v: u32,
  off_attn: u32,

  off_attn_sum: u32,
  off_shot24: u32,
  off_err2: u32,
  off_gh: u32,

  off_gx: u32,
  off_missed: u32,
  off_stats: u32,           // [0]=correct, [1]=missed, [2]=eccTot, [3]=eccOk, [4]=centerShifts, [5]=strideShifts, [6]=geomBrakes, [7]=reshapeOps
  eval_mode: u32,           // 0=train, 1=eval (writes predictions to actBuf[off_err2])

  // Spectral buffer layout offsets (in spectralBuf)
  spec_groups_total: u32,   // 24 (L2) + H1 (L1) + 48 (KAN) + 48 (GeomX/Y/S)
  spec_l1_base: u32,        // 24
  spec_kan_base: u32,       // 24 + H1
  spec_geom_base: u32,      // 24 + H1 + 48

  spec_write_ptr: u32,      // 0..15 circular slot
  spec_samples_seen: u32,   // total batches recorded
  spec_pad0: u32,
  spec_pad1: u32,
};

@group(0) @binding(0) var<uniform> P: Params;
@group(0) @binding(1) var<storage, read> ds_buf: array<u32>;
@group(0) @binding(2) var<storage, read_write> w_packed: array<u32>;
@group(0) @binding(3) var<storage, read_write> w_val: array<i32>;
@group(0) @binding(4) var<storage, read_write> rem_buf: array<i32>;
@group(0) @binding(5) var<storage, read_write> act_buf: array<i32>;
@group(0) @binding(6) var<storage, read_write> spec_buf: array<i32>;

var<private> FIB_TBL: array<i32, 35> = array<i32, 35>(
  0, 1, 1, 2, 3, 5, 8, 13, 21, 34, 55, 89, 144, 233, 377, 610,
  987, 1597, 2584, 4181, 6765, 10946, 17711, 28657, 46368, 75025,
  121393, 196418, 317811, 514229, 832040, 1346269, 2178309, 3524578, 5702887
);

var<private> KAN_KNOTS_X: array<i32, 9> = array<i32, 9>(
  -256, -144, -89, -34, 0, 34, 89, 144, 256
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
    if (FIB_TBL[u32(mid)] <= abs_v) {
      lo = mid;
    } else {
      hi = mid - 1;
    }
  }
  return lo;
}

// Pure-integer Fibonacci Sigmoid in [0..255]: 256 * F_{10 + k} / (F_{10 + k} + F_{10 - k})
fn golden_sigmoid_256(x: i32, tau: i32) -> i32 {
  let t = max(1, tau);
  let k = clamp(x / t, -8, 8);
  let fp = FIB_TBL[u32(10 + k)];
  let fn_ = FIB_TBL[u32(10 - k)];
  return (fp << 8u) / max(1, fp + fn_);
}

fn eval_dirty_u32(p: u32) -> i32 {
  let sc = (p >> 20u) & 3u;
  if (sc == 0u) { return 0; }
  let o0 = p & 31u;
  let o1 = (p >> 5u) & 31u;
  let o2 = (p >> 10u) & 31u;
  let o3 = (p >> 15u) & 31u;
  var mag: i32 = 0;
  if (o0 >= 2u) { mag += FIB_TBL[o0]; }
  if (o1 >= 2u) { mag += FIB_TBL[o1]; }
  if (o2 >= 2u) { mag += FIB_TBL[o2]; }
  if (o3 >= 2u) { mag += FIB_TBL[o3]; }
  if (sc == 2u) { return -mag; }
  return mag;
}

fn pack_dirty_u32(sign_val: i32, o0: u32, o1: u32, o2: u32, o3: u32) -> u32 {
  if (sign_val == 0 || (o0 == 0u && o1 == 0u && o2 == 0u && o3 == 0u)) {
    return 0u;
  }
  let sc: u32 = select(2u, 1u, sign_val > 0);
  return (o0 & 31u) | ((o1 & 31u) << 5u) | ((o2 & 31u) << 10u) | ((o3 & 31u) << 15u) | (sc << 20u);
}

fn pack_dirty_magnitude(sign_val: i32, mag_in: i32, max_ord: i32, max_slots: u32) -> u32 {
  var rem = min(mag_in, FIB_TBL[u32(clamp(max_ord, 4, 28))]);
  if (rem <= 0 || sign_val == 0) { return 0u; }
  var ords: array<u32, 4> = array<u32, 4>(0u, 0u, 0u, 0u);
  let slots = clamp(max_slots, 2u, 4u);
  var slot: u32 = 0u;
  for (var k: i32 = clamp(max_ord, 4, 28); k >= 2; k--) {
    if (slot >= slots) { break; }
    let fv = FIB_TBL[u32(k)];
    if (fv <= rem) {
      ords[slot] = u32(k);
      rem -= fv;
      slot++;
    }
  }
  return pack_dirty_u32(sign_val, ords[0], ords[1], ords[2], ords[3]);
}

// Exact Matrix-Grammar Dirty Dorf cell reshape (upShift, downShift, subduction, superduction)
fn reshape_dirty_u32(packed_in: u32, dir: i32, step_ord_in: i32, max_ord: i32, max_slots: u32) -> u32 {
  let slots = clamp(max_slots, 2u, 4u);
  let m_ord = clamp(max_ord, 6, 28);
  let step_ord = clamp(step_ord_in, 2, m_ord - 2);
  let sc = (packed_in >> 20u) & 3u;
  let s: i32 = select(select(0, -1, sc == 2u), 1, sc == 1u);

  if (s == 0) {
    return pack_dirty_u32(dir, u32(step_ord), 0u, 0u, 0u);
  }

  var o: array<u32, 4> = array<u32, 4>(
    packed_in & 31u,
    (packed_in >> 5u) & 31u,
    (packed_in >> 10u) & 31u,
    (packed_in >> 15u) & 31u
  );
  // Zero slots beyond configured dirty_slots
  for (var z: u32 = slots; z < 4u; z++) { o[z] = 0u; }

  if (s == dir) {
    // 1. Direct Golden-factor derivative up-shift: F_{r+1} - F_r = F_{r-1}
    let ideal_leaf = u32(step_ord + 1);
    for (var j: u32 = 0u; j < slots; j++) {
      if (o[j] == ideal_leaf && i32(o[j]) + 1 <= m_ord) {
        o[j] = o[j] + 1u;
        return pack_dirty_u32(s, o[0], o[1], o[2], o[3]);
      }
    }
    // 2. Subduct G_n -> [n-2, n-1] to expose finer leaf if free slot exists
    var empty_idx: i32 = -1;
    for (var j: u32 = 0u; j < slots; j++) {
      if (o[j] == 0u) { empty_idx = i32(j); break; }
    }
    if (empty_idx >= 0) {
      for (var j: u32 = 0u; j < slots; j++) {
        let r = i32(o[j]);
        if (r >= step_ord + 2 && r >= 4) {
          o[j] = u32(r - 1);
          o[u32(empty_idx)] = u32(r - 2);
          if (u32(r - 2) == ideal_leaf && (r - 1) <= m_ord) {
            o[u32(empty_idx)] = u32(r - 1);
            return pack_dirty_u32(s, o[0], o[1], o[2], o[3]);
          }
          break;
        }
      }
    }
    // 3. Direct dirty insert into free slot
    for (var j: u32 = 0u; j < slots; j++) {
      if (o[j] == 0u) {
        o[j] = u32(step_ord);
        return pack_dirty_u32(s, o[0], o[1], o[2], o[3]);
      }
    }
    // 4. Superduct consecutive [n-2, n-1] -> G_n to free a slot, else exact magnitude repack
    let cur_mag = abs(eval_dirty_u32(packed_in));
    let next_mag = cur_mag + FIB_TBL[u32(step_ord)];
    return pack_dirty_magnitude(s, next_mag, m_ord, slots);
  } else {
    // Opposite polarity: down-shift or cancel
    let ideal_leaf = u32(step_ord + 2);
    for (var j: u32 = 0u; j < slots; j++) {
      if (o[j] == ideal_leaf && o[j] >= 3u) {
        o[j] = o[j] - 1u;
        return pack_dirty_u32(s, o[0], o[1], o[2], o[3]);
      }
      if (o[j] == u32(step_ord)) {
        o[j] = 0u;
        return pack_dirty_u32(s, o[0], o[1], o[2], o[3]);
      }
    }
    let cur_mag = abs(eval_dirty_u32(packed_in));
    let step_v = FIB_TBL[u32(step_ord)];
    if (cur_mag > step_v) {
      return pack_dirty_magnitude(s, cur_mag - step_v, m_ord, slots);
    } else if (cur_mag == step_v) {
      return 0u;
    } else {
      return pack_dirty_magnitude(-s, step_v - cur_mag, m_ord, slots);
    }
  }
}

fn sample_index(s: u32) -> u32 {
  if (P.eval_mode != 0u) {
    return P.batch_offset + s;
  }
  let k = P.batch_offset + s;
  return (k * P.coprime_step + P.epoch_seed) % P.total_samples;
}

fn read_sample_bit(samp_idx: u32, bit_idx: u32) -> i32 {
  let w = ds_buf[samp_idx * P.words_per_sample + (bit_idx >> 5u)];
  return i32((w >> (bit_idx & 31u)) & 1u);
}

fn read_plane_bit(samp_idx: u32, plane: u32, pix: u32) -> i32 {
  let w = ds_buf[samp_idx * P.words_per_sample + plane * 25u + (pix >> 5u)];
  return i32((w >> (pix & 31u)) & 1u);
}

// Spectral bank layout in spec_buf (stride = 38 i32s per group):
//   [0..15]:  histA (16 batches)
//   [16..31]: histB (16 batches, used for L2 dual-sketch)
//   [32]: deltaOrd
//   [33]: divOrd (standalone)
//   [34]: stepCap
//   [35]: wiggling (0/1)
//   [36]: coherent (0/1)
//   [37]: ordVote
//   [38]: coh256
//   [39]: wig256
//   [40]: batchGradA
//   [41]: batchGradB
const SPEC_STRIDE: u32 = 42u;

fn spec_div(g: u32, base_ord: i32, use_standalone: bool) -> i32 {
  if (P.enable_fwht == 0u) { return fib_at(base_ord); }
  let base = g * SPEC_STRIDE;
  if (use_standalone) {
    return fib_at(spec_buf[base + 33u]);
  }
  let ord = clamp(base_ord + spec_buf[base + 32u], 12, 33);
  return fib_at(ord);
}

fn spec_cap(g: u32, base_cap: i32, max_cap: i32) -> i32 {
  if (P.enable_fwht == 0u) { return base_cap; }
  let base = g * SPEC_STRIDE;
  if (spec_buf[base + 35u] != 0) { return 2; }
  if (spec_buf[base + 36u] != 0) { return min(max_cap, max(base_cap, 3)); }
  return base_cap;
}

fn spec_tape_gain_num(g: u32) -> i32 {
  if (P.enable_fwht == 0u) { return 13; }
  let delta = -spec_buf[g * SPEC_STRIDE + 32u];
  return fib_at(clamp(7 + delta, 2, 11));
}
`;

const WGSL_PASS1_FWD_L1 = /* wgsl */ `
${WGSL_COMMON}

@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
  let h = gid.x;
  let s = gid.y;
  if (h >= P.hidden_dim || s >= P.batch_size) { return; }

  let samp_idx = sample_index(s);
  var acc: i32 = w_val[P.off_b1 + h];
  var norm_div: i32 = 64;

  if (P.arch == 2u) {
    // 2D Deformable KAN-QKV: 7x7 primary taps + 4*(3x3) per extra block
    let t = h / P.token_channels;
    let cx_t = w_val[P.off_geom + t];
    let cy_t = w_val[P.off_geom + 16u + t];
    let st = w_val[P.off_geom + 32u + t];
    let w_base = P.off_w1 + h * P.taps_per_ch;
    var tap_idx: u32 = 0u;
    var n_act: i32 = 0;

    for (var oy: i32 = -3; oy <= 3; oy++) {
      let y = cy_t + oy * st;
      for (var ox: i32 = -3; ox <= 3; ox++) {
        let x = cx_t + ox * st;
        if (x >= 0 && x < 28 && y >= 0 && y < 28) {
          if (read_plane_bit(samp_idx, 0u, u32(y * 28 + x)) != 0) {
            acc += w_val[w_base + tap_idx];
            n_act++;
          }
        }
        tap_idx++;
      }
    }

    let cx14 = cx_t >> 1u;
    let cy14 = cy_t >> 1u;
    let st14 = select(1, 2, st > 1);
    for (var pl: u32 = 1u; pl < P.num_planes; pl++) {
      for (var ch: i32 = 0; ch < 4; ch++) {
        let ch_off = u32(ch * 196);
        for (var oy: i32 = -1; oy <= 1; oy++) {
          let y14 = cy14 + oy * st14;
          for (var ox: i32 = -1; ox <= 1; ox++) {
            let x14 = cx14 + ox * st14;
            if (x14 >= 0 && x14 < 14 && y14 >= 0 && y14 < 14) {
              if (read_plane_bit(samp_idx, pl, ch_off + u32(y14 * 14 + x14)) != 0) {
                acc += w_val[w_base + tap_idx];
                n_act++;
              }
            }
            tap_idx++;
          }
        }
      }
    }
    norm_div = max(12, n_act);
  } else {
    // 1D Overlap Tape (arch=0) or Global MLP (arch=1): bit-scan active pixels via tzcnt
    let w_base = select(P.off_w1 + h * P.in_dim, P.off_w1 + u32(w_val[P.off_offsets + h]), P.arch == 0u);
    let ds_base = samp_idx * P.words_per_sample;
    var n_act: i32 = 0;
    for (var wi: u32 = 0u; wi < P.words_per_sample; wi++) {
      var word = ds_buf[ds_base + wi];
      let bit_base = wi << 5u;
      loop {
        if (word == 0u) { break; }
        let b = countTrailingZeros(word);
        word &= (word - 1u);
        let idx = bit_base + b;
        if (idx < P.in_dim) {
          acc += w_val[w_base + idx];
          n_act++;
        }
      }
    }
    norm_div = max(64, n_act);
  }

  let z = (acc << 4u) / norm_div;
  act_buf[P.off_z1 + s * P.hidden_dim + h] = z;
}
`;

const WGSL_PASS2_ACT_ATTN = /* wgsl */ `
${WGSL_COMMON}

var<workgroup> wg_vals: array<i32, 512>;
var<workgroup> wg_aux: array<i32, 512>;
var<workgroup> wg_reduce: array<i32, 256>;

fn eval_kan_spline(role: u32, ch: u32, u_in: i32) -> i32 {
  let base = P.off_kan + (role * P.token_channels + ch) * 9u;
  let u = clamp(u_in, -256, 256);
  var k: u32 = 0u;
  for (var j: u32 = 0u; j < 7u; j++) {
    if (u > KAN_KNOTS_X[j + 1u]) { k = j + 1u; }
  }
  let x0 = KAN_KNOTS_X[k];
  let x1 = KAN_KNOTS_X[k + 1u];
  let span = max(1, x1 - x0);
  let alpha = ((u - x0) << 8u) / span;
  let y0 = w_val[base + k];
  let y1 = w_val[base + k + 1u];
  return y0 + (((y1 - y0) * alpha) >> 8u);
}

@compute @workgroup_size(64)
fn main(
  @builtin(workgroup_id) wid: vec3<u32>,
  @builtin(local_invocation_id) lid: vec3<u32>
) {
  let s = wid.x;
  let tid = lid.x;
  if (s >= P.batch_size) { return; }

  let H = P.hidden_dim;
  let z_base = P.off_z1 + s * H;
  let h_base = P.off_h1 + s * H;

  // Load z1 into workgroup memory
  for (var h = tid; h < H; h += 64u) {
    wg_vals[h] = act_buf[z_base + h];
  }
  workgroupBarrier();

  // Apply Layer 1 Activation (0=relu_cone, 1=golden_softmax, 2=golden_sigmoid)
  if (P.hidden_act == 1u) {
    // Pure-integer Base-Phi Golden Softmax across H1
    var lmax: i32 = -2147483647;
    for (var h = tid; h < H; h += 64u) {
      lmax = max(lmax, wg_vals[h]);
    }
    wg_reduce[tid] = lmax;
    workgroupBarrier();
    for (var stride = 32u; stride > 0u; stride >>= 1u) {
      if (tid < stride) { wg_reduce[tid] = max(wg_reduce[tid], wg_reduce[tid + stride]); }
      workgroupBarrier();
    }
    let z_max = wg_reduce[0];
    let tau = max(4, P.act_tau);
    var lsum: i32 = 0;
    for (var h = tid; h < H; h += 64u) {
      let step = clamp((z_max - wg_vals[h]) / tau, 0, 14);
      let w = FIB_TBL[u32(16 - step)];
      wg_aux[h] = w;
      lsum += w;
    }
    wg_reduce[tid] = lsum;
    workgroupBarrier();
    for (var stride = 32u; stride > 0u; stride >>= 1u) {
      if (tid < stride) { wg_reduce[tid] += wg_reduce[tid + stride]; }
      workgroupBarrier();
    }
    let w_sum = max(1, wg_reduce[0]);
    let scale = 256 * min(i32(H), 16);
    for (var h = tid; h < H; h += 64u) {
      let act = clamp((wg_aux[h] * scale) / w_sum, 0, 256);
      wg_aux[h] = act;
      act_buf[h_base + h] = act;
    }
  } else if (P.hidden_act == 2u) {
    // Pure-integer Golden Sigmoid in [0..255]
    let tau = max(4, P.act_tau);
    for (var h = tid; h < H; h += 64u) {
      let act = golden_sigmoid_256(wg_vals[h], tau);
      wg_aux[h] = act;
      act_buf[h_base + h] = act;
    }
  } else {
    // Clamped Golden ReLU Cone [0..256]
    for (var h = tid; h < H; h += 64u) {
      let act = clamp(wg_vals[h], 0, 256);
      wg_aux[h] = act;
      act_buf[h_base + h] = act;
    }
  }
  workgroupBarrier();

  // Optional KAN-QKV Self-Attention (16 tokens x C channels)
  if (P.enable_kan_qkv != 0u && P.num_tokens == 16u) {
    let C = P.token_channels;
    let q_base = P.off_q + s * H;
    let k_base = P.off_k + s * H;
    let v_base = P.off_v + s * H;
    for (var h = tid; h < H; h += 64u) {
      let c = h % C;
      let u = wg_aux[h];
      act_buf[q_base + h] = eval_kan_spline(0u, c, u);
      act_buf[k_base + h] = eval_kan_spline(1u, c, u);
      act_buf[v_base + h] = eval_kan_spline(2u, c, u);
    }
    workgroupBarrier();

    // Compute 16x16 attention scores & selectable attention activation
    if (tid < 16u) {
      let a = tid;
      let a_off = a * C;
      var sc: array<i32, 16>;
      var s_max: i32 = -2147483647;
      for (var b: u32 = 0u; b < 16u; b++) {
        let b_off = b * C;
        var dot: i32 = 0;
        for (var c: u32 = 0u; c < C; c++) {
          dot += act_buf[q_base + a_off + c] * act_buf[k_base + b_off + c];
        }
        let val = dot >> 8u;
        sc[b] = val;
        if (val > s_max) { s_max = val; }
      }

      var w_arr: array<i32, 16>;
      var z_sum: i32 = 0;
      let tau = max(4, P.act_tau);
      for (var b: u32 = 0u; b < 16u; b++) {
        var wb: i32 = 0;
        if (P.attn_act == 1u) {
          let step = clamp((s_max - sc[b]) / tau, 0, 14);
          wb = FIB_TBL[u32(16 - step)];
        } else if (P.attn_act == 2u) {
          wb = golden_sigmoid_256(sc[b], tau);
        } else {
          wb = max(0, sc[b]);
        }
        w_arr[b] = wb;
        z_sum += wb;
      }

      let attn_base = P.off_attn + s * 256u + a * 16u;
      if (z_sum <= 0) {
        for (var b: u32 = 0u; b < 16u; b++) {
          act_buf[attn_base + b] = select(0, 256, b == a);
        }
        act_buf[P.off_attn_sum + s * 16u + a] = 256;
      } else {
        for (var b: u32 = 0u; b < 16u; b++) {
          act_buf[attn_base + b] = (w_arr[b] << 8u) / z_sum;
        }
        act_buf[P.off_attn_sum + s * 16u + a] = z_sum;
      }
    }
    workgroupBarrier();

    // Residual blend: hAct = xTok + (Attn * V) >> 10
    for (var h = tid; h < H; h += 64u) {
      let a = h / C;
      let c = h % C;
      let attn_base = P.off_attn + s * 256u + a * 16u;
      var mix: i32 = 0;
      for (var b: u32 = 0u; b < 16u; b++) {
        mix += act_buf[attn_base + b] * act_buf[v_base + b * C + c];
      }
      act_buf[h_base + h] = clamp(wg_aux[h] + (mix >> 10u), -256, 256);
    }
    workgroupBarrier();
  }

  // Optional Layer 1b (2-Layer MLP: H1 -> H2 + hidden_act2)
  if (P.num_layers == 2u && P.arch != 2u) {
    let H2 = P.hidden_dim2;
    let z1b_base = P.off_z1b + s * H2;
    let h2_base = P.off_h2 + s * H2;

    for (var j = tid; j < H2; j += 64u) {
      var acc: i32 = w_val[P.off_b1b + j];
      let w_off = P.off_w1b + j * H;
      for (var h: u32 = 0u; h < H; h++) {
        let ah = act_buf[h_base + h];
        if (ah != 0) { acc += ah * w_val[w_off + h]; }
      }
      let z2 = acc >> 6u;
      act_buf[z1b_base + j] = z2;
      wg_vals[j] = z2;
    }
    workgroupBarrier();

    if (P.hidden_act2 == 1u) {
      var lmax: i32 = -2147483647;
      for (var j = tid; j < H2; j += 64u) { lmax = max(lmax, wg_vals[j]); }
      wg_reduce[tid] = lmax;
      workgroupBarrier();
      for (var stride = 32u; stride > 0u; stride >>= 1u) {
        if (tid < stride) { wg_reduce[tid] = max(wg_reduce[tid], wg_reduce[tid + stride]); }
        workgroupBarrier();
      }
      let z_max = wg_reduce[0];
      let tau = max(4, P.act_tau);
      var lsum: i32 = 0;
      for (var j = tid; j < H2; j += 64u) {
        let step = clamp((z_max - wg_vals[j]) / tau, 0, 14);
        let w = FIB_TBL[u32(16 - step)];
        wg_aux[j] = w;
        lsum += w;
      }
      wg_reduce[tid] = lsum;
      workgroupBarrier();
      for (var stride = 32u; stride > 0u; stride >>= 1u) {
        if (tid < stride) { wg_reduce[tid] += wg_reduce[tid + stride]; }
        workgroupBarrier();
      }
      let w_sum = max(1, wg_reduce[0]);
      let scale = 256 * min(i32(H2), 16);
      for (var j = tid; j < H2; j += 64u) {
        act_buf[h2_base + j] = clamp((wg_aux[j] * scale) / w_sum, 0, 256);
      }
    } else if (P.hidden_act2 == 2u) {
      let tau = max(4, P.act_tau);
      for (var j = tid; j < H2; j += 64u) {
        act_buf[h2_base + j] = golden_sigmoid_256(wg_vals[j], tau);
      }
    } else {
      for (var j = tid; j < H2; j += 64u) {
        act_buf[h2_base + j] = clamp(wg_vals[j], 0, 256);
      }
    }
  }
}
`;

const WGSL_PASS3_L2_AND_BWD = /* wgsl */ `
${WGSL_COMMON}

var<workgroup> wg_shot: array<i32, 24>;
var<workgroup> wg_err: array<i32, 24>;
var<workgroup> wg_gh: array<i32, 512>;
var<workgroup> wg_h: array<i32, 512>;
var<workgroup> wg_missed: i32;

@compute @workgroup_size(64)
fn main(
  @builtin(workgroup_id) wid: vec3<u32>,
  @builtin(local_invocation_id) lid: vec3<u32>
) {
  let s = wid.x;
  let tid = lid.x;
  if (s >= P.batch_size) { return; }

  let use_l2_in = (P.num_layers == 2u && P.arch != 2u);
  let H_top = select(P.hidden_dim, P.hidden_dim2, use_l2_in);
  let h_top_base = select(P.off_h1 + s * P.hidden_dim, P.off_h2 + s * P.hidden_dim2, use_l2_in);

  for (var h = tid; h < H_top; h += 64u) {
    wg_h[h] = act_buf[h_top_base + h];
  }
  workgroupBarrier();

  // Compute 24-D Golay shot24
  if (tid < 24u) {
    let d = tid;
    var acc: i32 = w_val[P.off_b2 + d];
    let w2_off = P.off_w2 + d * H_top;
    for (var h: u32 = 0u; h < H_top; h++) {
      let ah = wg_h[h];
      if (ah != 0) { acc += ah * w_val[w2_off + h]; }
    }
    wg_shot[d] = acc;
    act_buf[P.off_shot24 + s * 24u + d] = acc;
    wg_err[d] = 0;
  }
  workgroupBarrier();

  let samp_idx = sample_index(s);
  let label = ds_buf[P.off_labels + samp_idx];

  // Thread 0 evaluates 10-class alignment, accuracy, and output-head activation errors
  if (tid == 0u) {
    var aligns: array<i32, 10>;
    var best_c: u32 = 0u;
    var best_a: i32 = -2147483647;
    for (var c: u32 = 0u; c < 10u; c++) {
      var al: i32 = 0;
      let t_off = P.off_golay + c * 24u;
      for (var d: u32 = 0u; d < 24u; d++) {
        let dir = bitcast<i32>(ds_buf[t_off + d]);
        al += dir * wg_shot[d];
      }
      aligns[c] = al;
      if (al > best_a) {
        best_a = al;
        best_c = c;
      }
    }

    if (P.eval_mode != 0u) {
      act_buf[P.off_err2 + s] = i32(best_c);
      if (best_c == label) { act_buf[P.off_stats + 0u] += 1; }
      wg_missed = 0;
    } else {
      var missed: i32 = 0;
      let t_off = P.off_golay + label * 24u;
      let margin = P.target_margin;

      if (P.output_act == 1u) {
        // Pure-integer 10-class Golden Softmax over Golay alignments
        let tau_out = max(64, margin * 3);
        var w_c: array<i32, 10>;
        var sum_w: i32 = 0;
        for (var c: u32 = 0u; c < 10u; c++) {
          let step = clamp((best_a - aligns[c]) / tau_out, 0, 14);
          let wc = FIB_TBL[u32(16 - step)];
          w_c[c] = wc;
          sum_w += wc;
        }
        sum_w = max(1, sum_w);
        for (var d: u32 = 0u; d < 24u; d++) {
          var e_acc: i32 = 0;
          for (var c: u32 = 0u; c < 10u; c++) {
            let p256 = (w_c[c] << 8u) / sum_w;
            let diff = select(-p256, 256 - p256, c == label);
            let dir = bitcast<i32>(ds_buf[P.off_golay + c * 24u + d]);
            e_acc += diff * dir;
          }
          let err = e_acc >> 5u;
          if (err != 0) {
            wg_err[d] = clamp(err, -64, 64);
            missed++;
          }
        }
      } else if (P.output_act == 2u) {
        // Per-bit pure-integer Golden Sigmoid on 24 Golay bits
        let tau_sig = max(32, margin >> 2u);
        for (var d: u32 = 0u; d < 24u; d++) {
          let dir = bitcast<i32>(ds_buf[t_off + d]);
          let p256 = golden_sigmoid_256(wg_shot[d], tau_sig);
          let t256 = select(0, 256, dir > 0);
          let diff = t256 - p256;
          if (abs(diff) > 12) {
            let err = clamp(diff >> 3u, -64, 64);
            wg_err[d] = select(select(err, 1, diff > 0), -1, err == 0 && diff < 0);
            missed++;
          }
        }
      } else {
        // Canonical Golay Margin Cone Hinge (relu_cone)
        for (var d: u32 = 0u; d < 24u; d++) {
          let dir = bitcast<i32>(ds_buf[t_off + d]);
          let signed_s = dir * wg_shot[d];
          if (signed_s < margin) {
            let def = min(margin * 2, margin - signed_s);
            wg_err[d] = dir * max(1, def >> 5u);
            missed++;
          }
        }
      }

      wg_missed = missed;
      act_buf[P.off_missed + s] = missed;
    }
  }
  workgroupBarrier();

  if (P.eval_mode != 0u) { return; }

  // Store err2
  if (tid < 24u) {
    act_buf[P.off_err2 + s * 24u + tid] = wg_err[tid];
  }

  if (wg_missed == 0) {
    for (var h = tid; h < P.hidden_dim; h += 64u) {
      act_buf[P.off_gx + s * P.hidden_dim + h] = 0;
    }
    if (use_l2_in) {
      for (var j = tid; j < P.hidden_dim2; j += 64u) {
        act_buf[P.off_gh + s * P.hidden_dim2 + j] = 0;
      }
    }
    return;
  }

  // Backprop from L2 -> top hidden layer
  for (var h = tid; h < H_top; h += 64u) {
    var gh: i32 = 0;
    for (var d: u32 = 0u; d < 24u; d++) {
      let e = wg_err[d];
      if (e != 0) {
        gh += e * w_val[P.off_w2 + d * H_top + h];
      }
    }
    wg_gh[h] = clamp(gh, -8192, 8192);
  }
  workgroupBarrier();

  // Backprop through Layer 1b if 2-layer MLP
  if (use_l2_in) {
    let H2 = P.hidden_dim2;
    let H1 = P.hidden_dim;
    let z1b_base = P.off_z1b + s * H2;
    let h2_base = P.off_h2 + s * H2;

    // Apply hidden_act2 derivative
    for (var j = tid; j < H2; j += 64u) {
      var g2 = wg_gh[j];
      if (P.hidden_act2 == 2u) {
        let y = act_buf[h2_base + j];
        let dv = max(12, (y * (256 - y)) >> 8u);
        g2 = (g2 * dv) >> 6u;
      } else if (P.hidden_act2 == 0u) {
        let z2 = act_buf[z1b_base + j];
        if (z2 <= 0 || z2 >= 256) { g2 = 0; }
      }
      wg_gh[j] = g2;
      act_buf[P.off_gh + s * H2 + j] = g2;
    }
    workgroupBarrier();

    // Project g2 through W1b^T into H1
    for (var h = tid; h < H1; h += 64u) {
      var acc: i32 = 0;
      for (var j: u32 = 0u; j < H2; j++) {
        let g2 = wg_gh[j];
        if (g2 != 0) { acc += g2 * w_val[P.off_w1b + j * H1 + h]; }
      }
      wg_h[h] = clamp(acc >> 6u, -8192, 8192);
    }
    workgroupBarrier();
    for (var h = tid; h < H1; h += 64u) {
      wg_gh[h] = wg_h[h];
    }
    workgroupBarrier();
  }

  // Apply Layer 1 activation derivative -> store scaled gX for L1 weight & geometry updates
  let H1 = P.hidden_dim;
  let z1_base = P.off_z1 + s * H1;
  let h1_base = P.off_h1 + s * H1;
  for (var h = tid; h < H1; h += 64u) {
    var gx = wg_gh[h];
    if (P.hidden_act == 2u) {
      let y = act_buf[h1_base + h];
      let dv = max(12, (y * (256 - y)) >> 8u);
      gx = (gx * dv) >> 6u;
    } else if (P.hidden_act == 0u) {
      let z = act_buf[z1_base + h];
      if (z <= 0) { gx = 0; }
    }
    // Scale by inverse activity norm (compact constant approximation matched to CPU)
    let div_scale = select(128, 32, P.arch == 2u);
    act_buf[P.off_gx + s * H1 + h] = (gx << 4u) / div_scale;
  }
}
`;

const WGSL_PASS4_UPD_L2 = /* wgsl */ `
${WGSL_COMMON}

@compute @workgroup_size(256)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
  let idx = gid.x;
  let use_l2_in = (P.num_layers == 2u && P.arch != 2u);
  let H_top = select(P.hidden_dim, P.hidden_dim2, use_l2_in);
  let total = 24u * H_top;
  if (idx >= total) { return; }

  let d = idx / H_top;
  let h = idx % H_top;
  let h_top_base_0 = select(P.off_h1, P.off_h2, use_l2_in);

  var acc: i32 = 0;
  for (var s: u32 = 0u; s < P.batch_size; s++) {
    if (act_buf[P.off_missed + s] == 0) { continue; }
    let e = act_buf[P.off_err2 + s * 24u + d];
    if (e != 0) {
      let ah = act_buf[h_top_base_0 + s * H_top + h];
      if (ah != 0) { acc += e * ah; }
    }
  }
  if (acc == 0) { return; }

  let w_idx = P.off_w2 + idx;
  let rem = rem_buf[w_idx] + acc;
  let div2 = spec_div(d, P.base_ord_l2, false);
  let q = rem / div2;
  if (q != 0) {
    rem_buf[w_idx] = rem - q * div2;
    let cap2 = spec_cap(d, P.base_cap_l2, 4);
    let step_ord = clamp(fib_ord_floor(abs(q)), 2, cap2);
    let dir = select(-1, 1, q > 0);
    let np = reshape_dirty_u32(w_packed[w_idx], dir, step_ord, P.max_weight_ord, P.dirty_slots);
    w_packed[w_idx] = np;
    w_val[w_idx] = eval_dirty_u32(np);
  } else {
    rem_buf[w_idx] = rem;
  }
}
`;

const WGSL_PASS4B_UPD_L1B = /* wgsl */ `
${WGSL_COMMON}

@compute @workgroup_size(256)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
  if (P.num_layers != 2u || P.arch == 2u) { return; }
  let idx = gid.x;
  let H1 = P.hidden_dim;
  let H2 = P.hidden_dim2;
  if (idx >= H1 * H2) { return; }

  let j = idx / H1;
  let h = idx % H1;
  var acc: i32 = 0;
  for (var s: u32 = 0u; s < P.batch_size; s++) {
    if (act_buf[P.off_missed + s] == 0) { continue; }
    let g2 = act_buf[P.off_gh + s * H2 + j];
    if (g2 != 0) {
      let ah = act_buf[P.off_h1 + s * H1 + h];
      if (ah != 0) { acc += (g2 * ah) >> 4u; }
    }
  }
  if (acc == 0) { return; }

  let w_idx = P.off_w1b + idx;
  let rem = rem_buf[w_idx] + acc;
  let div1 = spec_div(P.spec_l1_base + h, P.base_ord_l1, false);
  let q = rem / div1;
  if (q != 0) {
    rem_buf[w_idx] = rem - q * div1;
    let cap1 = spec_cap(P.spec_l1_base + h, P.base_cap_l1, 3);
    let step_ord = clamp(fib_ord_floor(abs(q)), 2, cap1);
    let dir = select(-1, 1, q > 0);
    let np = reshape_dirty_u32(w_packed[w_idx], dir, step_ord, P.max_weight_ord, P.dirty_slots);
    w_packed[w_idx] = np;
    w_val[w_idx] = eval_dirty_u32(np);
  } else {
    rem_buf[w_idx] = rem;
  }
}
`;

const WGSL_PASS5_UPD_L1 = /* wgsl */ `
${WGSL_COMMON}

@compute @workgroup_size(256)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
  let idx = gid.x;
  if (idx >= P.tape1_len) { return; }

  var acc: i32 = 0;
  var div1: i32 = fib_at(P.base_ord_l1);
  var cap1: i32 = P.base_cap_l1;

  if (P.arch == 0u) {
    // 1D Overlap Tape: only filters h whose [offsets[h], offsets[h]+in_dim) covers pos=idx
    let pos = i32(idx);
    var wig_vote: i32 = 0;
    for (var h: u32 = 0u; h < P.hidden_dim; h++) {
      let off = w_val[P.off_offsets + h];
      let rel = pos - off;
      if (rel < 0 || u32(rel) >= P.in_dim) { continue; }
      let gain_num = spec_tape_gain_num(P.spec_l1_base + h);
      var h_touched = false;
      for (var s: u32 = 0u; s < P.batch_size; s++) {
        if (act_buf[P.off_missed + s] == 0) { continue; }
        let gx = act_buf[P.off_gx + s * P.hidden_dim + h];
        if (gx == 0) { continue; }
        let samp_idx = sample_index(s);
        if (read_sample_bit(samp_idx, u32(rel)) != 0) {
          acc += gx * gain_num;
          h_touched = true;
        }
      }
      if (h_touched && P.enable_fwht != 0u) {
        let is_w = spec_buf[(P.spec_l1_base + h) * SPEC_STRIDE + 35u];
        wig_vote += select(-1, 1, is_w != 0);
      }
    }
    div1 = fib_at(P.base_ord_l1) * 13;
    cap1 = select(P.base_cap_l1, 2, wig_vote > 0);
  } else if (P.arch == 1u) {
    // Disjoint Global MLP: idx = h * in_dim + m
    let h = idx / P.in_dim;
    let m = idx % P.in_dim;
    for (var s: u32 = 0u; s < P.batch_size; s++) {
      if (act_buf[P.off_missed + s] == 0) { continue; }
      let gx = act_buf[P.off_gx + s * P.hidden_dim + h];
      if (gx == 0) { continue; }
      let samp_idx = sample_index(s);
      if (read_sample_bit(samp_idx, m) != 0) {
        acc += gx;
      }
    }
    div1 = spec_div(P.spec_l1_base + h, P.base_ord_l1, false);
    cap1 = spec_cap(P.spec_l1_base + h, P.base_cap_l1, 3);
  } else {
    // 2D Deformable KAN-QKV: idx = h * taps_per_ch + tap
    let h = idx / P.taps_per_ch;
    let tap = idx % P.taps_per_ch;
    let t = h / P.token_channels;
    let cx_t = w_val[P.off_geom + t];
    let cy_t = w_val[P.off_geom + 16u + t];
    let st = w_val[P.off_geom + 32u + t];

    var valid = false;
    var plane: u32 = 0u;
    var pix: u32 = 0u;
    if (tap < 49u) {
      let oy = i32(tap / 7u) - 3;
      let ox = i32(tap % 7u) - 3;
      let x = cx_t + ox * st;
      let y = cy_t + oy * st;
      if (x >= 0 && x < 28 && y >= 0 && y < 28) {
        valid = true;
        plane = 0u;
        pix = u32(y * 28 + x);
      }
    } else {
      let rel = tap - 49u;
      plane = 1u + (rel / 36u);
      let rem_t = rel % 36u;
      let ch = rem_t / 9u;
      let k9 = rem_t % 9u;
      let oy = i32(k9 / 3u) - 1;
      let ox = i32(k9 % 3u) - 1;
      let st14 = select(1, 2, st > 1);
      let x14 = (cx_t >> 1u) + ox * st14;
      let y14 = (cy_t >> 1u) + oy * st14;
      if (plane < P.num_planes && x14 >= 0 && x14 < 14 && y14 >= 0 && y14 < 14) {
        valid = true;
        pix = ch * 196u + u32(y14 * 14 + x14);
      }
    }

    if (valid) {
      for (var s: u32 = 0u; s < P.batch_size; s++) {
        if (act_buf[P.off_missed + s] == 0) { continue; }
        let gx = act_buf[P.off_gx + s * P.hidden_dim + h];
        if (gx == 0) { continue; }
        let samp_idx = sample_index(s);
        if (read_plane_bit(samp_idx, plane, pix) != 0) {
          acc += gx;
        }
      }
    }
    div1 = spec_div(P.spec_l1_base + h, P.base_ord_l1, false);
    cap1 = spec_cap(P.spec_l1_base + h, P.base_cap_l1, 3);
  }

  if (acc == 0) { return; }

  let w_idx = P.off_w1 + idx;
  let rem = rem_buf[w_idx] + acc;
  let q = rem / max(1, div1);
  if (q != 0) {
    rem_buf[w_idx] = rem - q * div1;
    let step_ord = clamp(fib_ord_floor(abs(q)), 2, cap1);
    let dir = select(-1, 1, q > 0);
    let np = reshape_dirty_u32(w_packed[w_idx], dir, step_ord, P.max_weight_ord, P.dirty_slots);
    w_packed[w_idx] = np;
    w_val[w_idx] = eval_dirty_u32(np);
  } else {
    rem_buf[w_idx] = rem;
  }
}
`;

const WGSL_PASS6_BIASES_GEOM_SPECTRAL = /* wgsl */ `
${WGSL_COMMON}

fn fwht16_in_place(v: ptr<function, array<i32, 16>>) {
  for (var len: u32 = 1u; len < 16u; len <<= 1u) {
    let step = len << 1u;
    for (var i: u32 = 0u; i < 16u; i += step) {
      for (var j: u32 = 0u; j < len; j++) {
        let a = (*v)[i + j];
        let b = (*v)[i + j + len];
        (*v)[i + j] = a + b;
        (*v)[i + j + len] = a - b;
      }
    }
  }
}

fn eval_fwht_channel(base: u32, start_slot: u32, ch_off: u32) -> vec4<i32> {
  // Returns (absVar, dcAbs, eLow, eHigh) with overflow-safe preShift (< 2^23)
  var arr: array<i32, 16>;
  var max_abs: i32 = 0;
  var non_zero: i32 = 0;
  for (var t: u32 = 0u; t < 16u; t++) {
    let v = spec_buf[base + ch_off + ((start_slot + t) & 15u)];
    arr[t] = v;
    let av = abs(v);
    if (av > max_abs) { max_abs = av; }
    if (v != 0) { non_zero++; }
  }
  if (max_abs == 0) { return vec4<i32>(0, 0, 0, 0); }

  var pre_shift: u32 = 0u;
  loop {
    if ((u32(max_abs) >> pre_shift) < 8388608u) { break; }
    pre_shift++;
  }
  var abs_var: i32 = 0;
  if (pre_shift > 0u) {
    for (var t: u32 = 0u; t < 16u; t++) {
      arr[t] = arr[t] >> pre_shift;
      abs_var += abs(arr[t]);
    }
  } else {
    for (var t: u32 = 0u; t < 16u; t++) { abs_var += abs(arr[t]); }
  }
  if (abs_var == 0) { return vec4<i32>(0, 0, 0, 0); }

  fwht16_in_place(&arr);
  let dc_abs = abs(arr[0]);
  let e_low = dc_abs + abs(arr[4]) + abs(arr[8]) + abs(arr[12]);
  let e_high = abs(arr[1]) + abs(arr[3]) + abs(arr[5]) + abs(arr[7])
             + abs(arr[9]) + abs(arr[11]) + abs(arr[13]) + abs(arr[15]);
  // Pack non_zero in sign/high? Simpler: return abs_var, dc_abs, e_low, e_high
  return vec4<i32>(abs_var, dc_abs, e_low, e_high);
}

@compute @workgroup_size(64)
fn update_biases_and_geom(@builtin(global_invocation_id) gid: vec3<u32>) {
  let tid = gid.x;
  let use_l2_in = (P.num_layers == 2u && P.arch != 2u);
  let H_top = select(P.hidden_dim, P.hidden_dim2, use_l2_in);
  let h_top_base = select(P.off_h1, P.off_h2, use_l2_in);

  // 1. Update b2[0..23] and record dual-sketch Walsh-Rademacher L2 gradients
  if (tid < 24u) {
    let d = tid;
    var acc_b: i32 = 0;
    var g2_a: i32 = 0;
    var g2_b: i32 = 0;
    for (var s: u32 = 0u; s < P.batch_size; s++) {
      if (act_buf[P.off_missed + s] == 0) { continue; }
      let e = act_buf[P.off_err2 + s * 24u + d];
      if (e == 0) { continue; }
      acc_b += e;
      if (P.enable_fwht != 0u) {
        var pa: i32 = 0;
        var pb: i32 = 0;
        for (var h: u32 = 0u; h < H_top; h++) {
          let ah = act_buf[h_top_base + s * H_top + h];
          if (ah == 0) { continue; }
          pa += select(-ah, ah, ((h ^ (h >> 3u)) & 1u) != 0u);
          pb += select(-ah, ah, (((h >> 1u) ^ (h >> 4u)) & 1u) != 0u);
        }
        g2_a += (e * pa) >> 6u;
        g2_b += (e * pb) >> 6u;
      }
    }
    if (acc_b != 0) {
      let b_idx = P.off_b2 + d;
      let rem = rem_buf[b_idx] + acc_b;
      let div2 = spec_div(d, P.base_ord_l2, false);
      let b_div = max(4, div2 >> 5u);
      let q = rem / b_div;
      if (q != 0) {
        rem_buf[b_idx] = rem - q * b_div;
        let cap2 = spec_cap(d, P.base_cap_l2, 4);
        let ord_b = clamp(fib_ord_floor(abs(q)), 2, cap2 + 1);
        let np = reshape_dirty_u32(w_packed[b_idx], select(-1, 1, q > 0), ord_b, P.max_weight_ord, P.dirty_slots);
        w_packed[b_idx] = np;
        w_val[b_idx] = eval_dirty_u32(np);
      } else {
        rem_buf[b_idx] = rem;
      }
    }
    if (P.enable_fwht != 0u) {
      let sb = d * SPEC_STRIDE;
      spec_buf[sb + P.spec_write_ptr] = g2_a;
      spec_buf[sb + 16u + P.spec_write_ptr] = g2_b;
    }
  }

  // 2. Update b1[0..H1-1], optional learnable 1D tape offsets, and record L1 spectral gradients
  for (var h = tid; h < P.hidden_dim; h += 64u) {
    var acc_b1: i32 = 0;
    for (var s: u32 = 0u; s < P.batch_size; s++) {
      if (act_buf[P.off_missed + s] == 0) { continue; }
      acc_b1 += act_buf[P.off_gx + s * P.hidden_dim + h];
    }
    if (acc_b1 != 0) {
      let b_idx = P.off_b1 + h;
      let rem = rem_buf[b_idx] + acc_b1;
      let div1 = spec_div(P.spec_l1_base + h, P.base_ord_l1, false);
      let q = rem / max(1, div1);
      if (q != 0) {
        rem_buf[b_idx] = rem - q * div1;
        let cap1 = spec_cap(P.spec_l1_base + h, P.base_cap_l1, 3);
        let ord_b = clamp(fib_ord_floor(abs(q)), 2, cap1);
        let np = reshape_dirty_u32(w_packed[b_idx], select(-1, 1, q > 0), ord_b, P.max_weight_ord, P.dirty_slots);
        w_packed[b_idx] = np;
        w_val[b_idx] = eval_dirty_u32(np);
      } else {
        rem_buf[b_idx] = rem;
      }
    }
    if (P.enable_fwht != 0u) {
      let sb = (P.spec_l1_base + h) * SPEC_STRIDE;
      spec_buf[sb + P.spec_write_ptr] = acc_b1;
    }

    // Optional learnable 1D tape offsets
    if (P.arch == 0u && P.learn_geom != 0u && P.freeze_geom == 0u) {
      let off = w_val[P.off_offsets + h];
      var acc_off: i32 = 0;
      for (var s: u32 = 0u; s < P.batch_size; s++) {
        if (act_buf[P.off_missed + s] == 0) { continue; }
        let gx = act_buf[P.off_gx + s * P.hidden_dim + h];
        if (gx == 0) { continue; }
        let samp_idx = sample_index(s);
        let ds_base = samp_idx * P.words_per_sample;
        var dtape: i32 = 0;
        for (var wi: u32 = 0u; wi < P.words_per_sample; wi++) {
          var word = ds_buf[ds_base + wi];
          let b_base = wi << 5u;
          loop {
            if (word == 0u) { break; }
            let b = countTrailingZeros(word);
            word &= (word - 1u);
            let idx = b_base + b;
            if (idx < P.in_dim) {
              let pos = u32(off) + idx;
              if (pos > 0u && pos + 1u < P.tape1_len) {
                dtape += w_val[P.off_w1 + pos + 1u] - w_val[P.off_w1 + pos - 1u];
              }
            }
          }
        }
        acc_off += (gx * dtape) >> 4u;
      }
      let r_idx = P.off_rem_geom + h;
      let rem_o = rem_buf[r_idx] + acc_off;
      let q_o = rem_o / max(1, P.div_pos);
      if (q_o != 0) {
        rem_buf[r_idx] = rem_o - q_o * P.div_pos;
        let init_o = w_val[P.off_offsets + P.hidden_dim + h];
        let lo = max(1, init_o - i32(P.max_disp));
        let hi = min(i32(P.max_offset), init_o + i32(P.max_disp));
        let next_o = clamp(off + select(-1, 1, q_o > 0), lo, hi);
        if (next_o != off) {
          w_val[P.off_offsets + h] = next_o;
          act_buf[P.off_stats + 4u] += 1;
        }
      } else {
        rem_buf[r_idx] = rem_o;
      }
    }
  }

  // 3. Update 2D Deformable Geometry (cx, cy, stride) for 16 tokens with FWHT auto-braking
  if (P.arch == 2u && P.learn_geom != 0u && P.freeze_geom == 0u && tid < 16u) {
    let t = tid;
    let cx_t = w_val[P.off_geom + t];
    let cy_t = w_val[P.off_geom + 16u + t];
    let st = w_val[P.off_geom + 32u + t];
    let C = P.token_channels;
    let t_off = t * C;

    var g_cx_b: i32 = 0;
    var g_cy_b: i32 = 0;
    var g_st_b: i32 = 0;

    for (var s: u32 = 0u; s < P.batch_size; s++) {
      if (act_buf[P.off_missed + s] == 0) { continue; }
      let samp_idx = sample_index(s);
      var acc_cx: i32 = 0;
      var acc_cy: i32 = 0;
      var acc_st: i32 = 0;
      var tap_idx: u32 = 0u;
      for (var oy: i32 = -3; oy <= 3; oy++) {
        let y = cy_t + oy * st;
        for (var ox: i32 = -3; ox <= 3; ox++) {
          let x = cx_t + ox * st;
          if (x >= 1 && x < 27 && y >= 1 && y < 27) {
            let dx_i = read_plane_bit(samp_idx, 0u, u32(y * 28 + x + 1)) - read_plane_bit(samp_idx, 0u, u32(y * 28 + x - 1));
            let dy_i = read_plane_bit(samp_idx, 0u, u32((y + 1) * 28 + x)) - read_plane_bit(samp_idx, 0u, u32((y - 1) * 28 + x));
            if (dx_i != 0 || dy_i != 0) {
              var wg_sum: i32 = 0;
              for (var c: u32 = 0u; c < C; c++) {
                let h = t_off + c;
                let gx = act_buf[P.off_gx + s * P.hidden_dim + h];
                if (gx != 0) {
                  wg_sum += gx * w_val[P.off_w1 + h * P.taps_per_ch + tap_idx];
                }
              }
              if (wg_sum != 0) {
                acc_cx += wg_sum * dx_i;
                acc_cy += wg_sum * dy_i;
                acc_st += wg_sum * (ox * dx_i + oy * dy_i);
              }
            }
          }
          tap_idx++;
        }
      }
      g_cx_b += acc_cx >> 4u;
      g_cy_b += acc_cy >> 4u;
      g_st_b += acc_st >> 5u;
    }

    let gx_idx = P.spec_geom_base + t;
    let gy_idx = P.spec_geom_base + 16u + t;
    let gs_idx = P.spec_geom_base + 32u + t;

    if (P.enable_fwht != 0u) {
      spec_buf[gx_idx * SPEC_STRIDE + P.spec_write_ptr] = g_cx_b;
      spec_buf[gy_idx * SPEC_STRIDE + P.spec_write_ptr] = g_cy_b;
      spec_buf[gs_idx * SPEC_STRIDE + P.spec_write_ptr] = g_st_b;
    }

    // Apply cx shift (or FWHT auto-brake)
    let rx_i = P.off_rem_geom + t;
    let rem_x = rem_buf[rx_i] + g_cx_b;
    if (P.enable_fwht != 0u && P.geom_auto_brake != 0u && spec_buf[gx_idx * SPEC_STRIDE + 35u] != 0) {
      rem_buf[rx_i] = rem_x >> 1u;
      act_buf[P.off_stats + 6u] += 1;
    } else {
      let div_x = select(P.div_pos, spec_div(gx_idx, 27, true), P.enable_fwht != 0u && P.geom_auto_brake != 0u);
      let qx = rem_x / max(1, div_x);
      if (qx != 0) {
        rem_buf[rx_i] = rem_x - qx * div_x;
        let ix = w_val[P.off_geom + 48u + t];
        let nx = clamp(cx_t + select(-1, 1, qx > 0), max(3, ix - i32(P.max_disp)), min(24, ix + i32(P.max_disp)));
        if (nx != cx_t) {
          w_val[P.off_geom + t] = nx;
          act_buf[P.off_stats + 4u] += 1;
        }
      } else {
        rem_buf[rx_i] = rem_x;
      }
    }

    // Apply cy shift (or FWHT auto-brake)
    let ry_i = P.off_rem_geom + 16u + t;
    let rem_y = rem_buf[ry_i] + g_cy_b;
    if (P.enable_fwht != 0u && P.geom_auto_brake != 0u && spec_buf[gy_idx * SPEC_STRIDE + 35u] != 0) {
      rem_buf[ry_i] = rem_y >> 1u;
      act_buf[P.off_stats + 6u] += 1;
    } else {
      let div_y = select(P.div_pos, spec_div(gy_idx, 27, true), P.enable_fwht != 0u && P.geom_auto_brake != 0u);
      let qy = rem_y / max(1, div_y);
      if (qy != 0) {
        rem_buf[ry_i] = rem_y - qy * div_y;
        let iy = w_val[P.off_geom + 64u + t];
        let ny = clamp(cy_t + select(-1, 1, qy > 0), max(3, iy - i32(P.max_disp)), min(24, iy + i32(P.max_disp)));
        if (ny != cy_t) {
          w_val[P.off_geom + 16u + t] = ny;
          act_buf[P.off_stats + 4u] += 1;
        }
      } else {
        rem_buf[ry_i] = rem_y;
      }
    }

    // Apply stride shift (or FWHT coherence + wiggle brake)
    let rs_i = P.off_rem_geom + 32u + t;
    let rem_s = rem_buf[rs_i] + g_st_b;
    let s_wig = spec_buf[gs_idx * SPEC_STRIDE + 35u] != 0 || spec_buf[gs_idx * SPEC_STRIDE + 38u] < 72;
    if (P.enable_fwht != 0u && P.geom_auto_brake != 0u && s_wig) {
      rem_buf[rs_i] = rem_s >> 1u;
      act_buf[P.off_stats + 6u] += 1;
    } else {
      let div_s = select(P.div_stride, spec_div(gs_idx, 28, true), P.enable_fwht != 0u && P.geom_auto_brake != 0u);
      let qs = rem_s / max(1, div_s);
      if (qs != 0) {
        rem_buf[rs_i] = rem_s - qs * div_s;
        let ns = clamp(st + select(-1, 1, qs > 0), 1, 3);
        if (ns != st) {
          w_val[P.off_geom + 32u + t] = ns;
          act_buf[P.off_stats + 5u] += 1;
        }
      } else {
        rem_buf[rs_i] = rem_s;
      }
    }
  }
}

@compute @workgroup_size(64)
fn analyze_fwht_spectrum(@builtin(global_invocation_id) gid: vec3<u32>) {
  let g = gid.x;
  if (P.enable_fwht == 0u || g >= P.spec_groups_total) { return; }

  let base = g * SPEC_STRIDE;
  let start_slot = (P.spec_write_ptr + 1u) & 15u;
  let ch_a = eval_fwht_channel(base, start_slot, 0u);
  var abs_var = ch_a.x;
  var dc_abs = ch_a.y;
  var e_low = ch_a.z;
  var e_high = ch_a.w;

  // Dual-sketch Parseval aggregation for Layer 2 (g < 24)
  if (g < 24u) {
    let ch_b = eval_fwht_channel(base, start_slot, 16u);
    abs_var += ch_b.x;
    dc_abs += ch_b.y;
    e_low += ch_b.z;
    e_high += ch_b.w;
  }

  if (abs_var <= 0) {
    spec_buf[base + 35u] = 0;
    spec_buf[base + 36u] = 0;
    return;
  }

  // Overflow-safe pure-integer right shifts before << 8
  var s_dc = dc_abs;
  var s_abs = abs_var;
  var s_low = e_low;
  var s_high = e_high;
  loop {
    if (s_abs < 4194304 && s_high < 4194304 && s_low < 2097152) { break; }
    s_dc >>= 1u;
    s_abs >>= 1u;
    s_low >>= 1u;
    s_high >>= 1u;
  }

  let e_low2 = s_low << 1u;
  let coh256 = min(256, (s_dc << 8u) / max(1, s_abs));
  let tot_lh = e_low2 + s_high;
  let wig256 = select(128, min(256, (s_high << 8u) / tot_lh), tot_lh > 0);
  spec_buf[base + 38u] = coh256;
  spec_buf[base + 39u] = wig256;

  let is_geom = g >= P.spec_geom_base;
  let b_th = select(P.brake_th, P.geom_brake_th, is_geom);
  let a_th = select(P.accel_th, P.geom_accel_th, is_geom);
  let min_d = select(P.min_delta, -2, is_geom);
  let max_d = select(P.max_delta, 3, is_geom);

  let strong_wig = s_high > (e_low2 + (e_low2 >> 1u));
  let is_wig = strong_wig || (s_high > e_low2 && coh256 < 64);
  let is_coh = (e_low2 > (s_high + (s_high >> 2u))) && (coh256 >= 104);

  var vote = spec_buf[base + 37u];
  var d_ord = spec_buf[base + 32u];
  var div_ord = spec_buf[base + 33u];

  if (is_wig) {
    spec_buf[base + 35u] = 1;
    spec_buf[base + 36u] = 0;
    spec_buf[base + 34u] = 2;
    vote += select(1, 2, strong_wig);
    if (vote >= b_th) {
      vote = 0;
      if (d_ord < max_d && div_ord < 31) {
        d_ord++;
        div_ord++;
      }
    }
  } else if (is_coh) {
    spec_buf[base + 35u] = 0;
    spec_buf[base + 36u] = 1;
    spec_buf[base + 34u] = min(4, max(3, spec_buf[base + 34u] + 1));
    vote -= select(1, 2, coh256 >= 160);
    if (vote <= -a_th) {
      vote = 0;
      if (d_ord > min_d && div_ord > 13) {
        d_ord--;
        div_ord--;
      }
    }
  } else {
    spec_buf[base + 35u] = 0;
    spec_buf[base + 36u] = 0;
    spec_buf[base + 34u] = 3;
  }

  spec_buf[base + 37u] = vote;
  spec_buf[base + 32u] = d_ord;
  spec_buf[base + 33u] = div_ord;
}
`;

// Dedicated GPU 1-Shot Boltzmann Bus Batch Inference Shader (100% pure integer i32/u32)
const WGSL_BM_INFER = /* wgsl */ `
struct BmParams {
  num_samples: u32,
  num_classes: u32,
  in_dim: u32,
  words_per_sample: u32,
  hidden_per_class: u32,
  out_act: u32,
  act_tau: i32,
  pad: u32,
};

@group(0) @binding(0) var<uniform> BP: BmParams;
@group(0) @binding(1) var<storage, read> ds_bits: array<u32>;
@group(0) @binding(2) var<storage, read> bm_weights: array<i32>; // [10 * in_dim] class prototype sums
@group(0) @binding(3) var<storage, read> golay_bits: array<i32>; // [10 * 24]
@group(0) @binding(4) var<storage, read_write> out_shots: array<i32>; // [N * 24]
@group(0) @binding(5) var<storage, read_write> out_preds: array<i32>; // [N]

@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
  let s = gid.x;
  if (s >= BP.num_samples) { return; }

  let ds_base = s * BP.words_per_sample;
  var scores: array<i32, 10>;
  var best_c: u32 = 0u;
  var best_s: i32 = -2147483647;

  for (var c: u32 = 0u; c < 10u; c++) {
    let w_base = c * BP.in_dim;
    var acc: i32 = 0;
    for (var wi: u32 = 0u; wi < BP.words_per_sample; wi++) {
      var word = ds_bits[ds_base + wi];
      let b_base = wi << 5u;
      loop {
        if (word == 0u) { break; }
        let b = countTrailingZeros(word);
        word &= (word - 1u);
        let idx = b_base + b;
        if (idx < BP.in_dim) {
          acc += bm_weights[w_base + idx];
        }
      }
    }
    scores[c] = acc;
    if (acc > best_s) {
      best_s = acc;
      best_c = c;
    }
  }

  // Project class energies into 24-D Golay coordinates
  for (var d: u32 = 0u; d < 24u; d++) {
    var g_acc: i32 = 0;
    for (var c: u32 = 0u; c < 10u; c++) {
      let dir = golay_bits[c * 24u + d];
      g_acc += (scores[c] >> 4u) * dir;
    }
    out_shots[s * 24u + d] = g_acc;
  }
  out_preds[s] = i32(best_c);
}
`;

export const SHADER_SOURCES = {
  pass1FwdL1: WGSL_PASS1_FWD_L1,
  pass2ActAttn: WGSL_PASS2_ACT_ATTN,
  pass3L2Bwd: WGSL_PASS3_L2_AND_BWD,
  pass4UpdL2: WGSL_PASS4_UPD_L2,
  pass4bUpdL1b: WGSL_PASS4B_UPD_L1B,
  pass5UpdL1: WGSL_PASS5_UPD_L1,
  pass6BiasGeomSpec: WGSL_PASS6_BIASES_GEOM_SPECTRAL,
  bmInfer: WGSL_BM_INFER
};

// ============================================================================
// HOST-SIDE WEBGPU RUNNER CLASS
// ============================================================================

function packDirtyJS(signVal, o0, o1 = 0, o2 = 0, o3 = 0) {
  if (!signVal || (o0 === 0 && o1 === 0 && o2 === 0 && o3 === 0)) return 0;
  const sc = signVal > 0 ? 1 : 2;
  return ((o0 & 31) | ((o1 & 31) << 5) | ((o2 & 31) << 10) | ((o3 & 31) << 15) | (sc << 20)) >>> 0;
}

function evalDirtyJS(p) {
  const sc = (p >>> 20) & 3;
  if (sc === 0) return 0;
  let mag = 0;
  const o0 = p & 31;
  const o1 = (p >>> 5) & 31;
  const o2 = (p >>> 10) & 31;
  const o3 = (p >>> 15) & 31;
  if (o0 >= 2) mag += FIB_I32[o0];
  if (o1 >= 2) mag += FIB_I32[o1];
  if (o2 >= 2) mag += FIB_I32[o2];
  if (o3 >= 2) mag += FIB_I32[o3];
  return sc === 2 ? -mag : mag;
}

export class GoldenNeuralWebGPUEngine {
  constructor(device, config = {}) {
    this.device = device;
    this.config = { ...DEFAULT_GPU_CONFIG, ...config };
    this.codebook = createGolayClassCodebook(10);
    this._pipelines = null;
    this._bmPipeline = null;
    this._buffers = {};
    this._bmBus = null;
    this._compiled = false;
    this._destroyed = false;
  }

  /**
   * Compiles all pure-integer WGSL compute pipelines once per WebGPU device.
   */
  async initPipelines() {
    if (this._compiled) return;
    const dev = this.device;

    const bgl = dev.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'uniform' } },
        { binding: 1, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'read-only-storage' } },
        { binding: 2, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
        { binding: 3, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
        { binding: 4, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
        { binding: 5, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
        { binding: 6, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } }
      ]
    });
    const layout = dev.createPipelineLayout({ bindGroupLayouts: [bgl] });

    const makePipe = async (code, entryPoint = 'main') => {
      const mod = dev.createShaderModule({ code });
      if (mod.getCompilationInfo) {
        const info = await mod.getCompilationInfo();
        const errs = info.messages.filter((m) => m.type === 'error');
        if (errs.length > 0) {
          throw new Error(`WGSL compile error (${entryPoint}): ${errs.map((e) => `L${e.lineNum}: ${e.message}`).join(' | ')}`);
        }
      }
      return dev.createComputePipeline({ layout, compute: { module: mod, entryPoint } });
    };

    const m6 = dev.createShaderModule({ code: WGSL_PASS6_BIASES_GEOM_SPECTRAL });
    if (m6.getCompilationInfo) {
      const info = await m6.getCompilationInfo();
      const errs = info.messages.filter((m) => m.type === 'error');
      if (errs.length > 0) {
        throw new Error(`WGSL compile error (pass6): ${errs.map((e) => `L${e.lineNum}: ${e.message}`).join(' | ')}`);
      }
    }

    this._bgl = bgl;
    this._pipelines = {
      fwdL1: await makePipe(WGSL_PASS1_FWD_L1),
      actAttn: await makePipe(WGSL_PASS2_ACT_ATTN),
      l2Bwd: await makePipe(WGSL_PASS3_L2_AND_BWD),
      updL2: await makePipe(WGSL_PASS4_UPD_L2),
      updL1b: await makePipe(WGSL_PASS4B_UPD_L1B),
      updL1: await makePipe(WGSL_PASS5_UPD_L1),
      updBiasGeom: dev.createComputePipeline({ layout, compute: { module: m6, entryPoint: 'update_biases_and_geom' } }),
      fwhtSpec: dev.createComputePipeline({ layout, compute: { module: m6, entryPoint: 'analyze_fwht_spectrum' } })
    };

    const bmMod = dev.createShaderModule({ code: WGSL_BM_INFER });
    this._bmPipeline = dev.createComputePipeline({
      layout: 'auto',
      compute: { module: bmMod, entryPoint: 'main' }
    });

    this._compiled = true;
  }

  /**
   * Uploads dataset and initializes all GPU-resident Dirty Dorf weights, offsets/geometries,
   * remainders, activation scratchpads, and FWHT spectral banks for `config`.
   */
  setup(trainPrepared, valPrepared, testPrepared, configOverride = {}) {
    this.config = { ...this.config, ...configOverride };
    const cfg = this.config;
    const arch = cfg.arch;
    this.releaseBuffers();

    this._trainPrepared = trainPrepared;
    this._valPrepared = valPrepared;
    this._testPrepared = testPrepared;

    // Special 1-Shot Unified Boltzmann Bus path
    if (arch === 'unified_bm') {
      return this._setupBoltzmannBus(trainPrepared, valPrepared, testPrepared);
    }

    const dev = this.device;
    const trPack = packSamplesForGPU(trainPrepared, arch);
    const valPack = packSamplesForGPU(valPrepared, arch);
    const tePack = packSamplesForGPU(testPrepared, arch);

    const H1 = arch === 'deform_2d' ? (16 * cfg.tokenChannels) : cfg.hiddenDim;
    const numLayers = arch === 'deform_2d' ? 1 : (cfg.numLayers === 2 ? 2 : 1);
    const H2 = numLayers === 2 ? cfg.hiddenDim2 : H1;
    const inDim = trPack.inDim;
    const numPlanes = trPack.numPlanes;
    const extraBlocks = Math.max(0, numPlanes - 1);
    const tapsPerCh = 49 + 36 * extraBlocks;
    const D = 24;

    let tape1Len = 0;
    let maxOffset = 0;
    if (arch === 'tape_1d') {
      const stride = Math.max(64, Math.min(inDim, cfg.tapeStride | 0));
      tape1Len = inDim + (H1 - 1) * stride + 64;
      maxOffset = tape1Len - inDim - 2;
    } else if (arch === 'global_mlp') {
      tape1Len = H1 * inDim;
    } else {
      tape1Len = H1 * tapsPerCh;
    }
    const tape1bLen = numLayers === 2 ? (H2 * H1) : 1;
    const tape2Len = D * H2;
    const kanCount = (arch === 'deform_2d' || cfg.enableKanQkv) ? (3 * (arch === 'deform_2d' ? cfg.tokenChannels : Math.max(1, (H1 / 16) | 0)) * 9) : 1;

    // Unified weight buffer offsets
    let wOff = 0;
    const offW1 = wOff; wOff += tape1Len;
    const offB1 = wOff; wOff += H1;
    const offW1b = wOff; wOff += tape1bLen;
    const offB1b = wOff; wOff += H2;
    const offW2 = wOff; wOff += tape2Len;
    const offB2 = wOff; wOff += D;
    const offKan = wOff; wOff += kanCount;
    const totalWeightCells = wOff;

    const offOffsets = totalWeightCells;
    const offGeom = offOffsets + H1 * 2;
    const totalValLen = offGeom + 80; // cx[16], cy[16], stride[16], initCx[16], initCy[16]

    const offRemGeom = totalWeightCells;
    const totalRemLen = offRemGeom + Math.max(H1, 48);

    // Deterministic pure-integer Dirty Dorf initialization
    const wPackedInit = new Uint32Array(totalWeightCells);
    const wValInit = new Int32Array(totalValLen);
    let rng = (cfg.seed | 0) || 1;
    const nextU32 = () => {
      rng = (rng + 0x9E3779B9) | 0;
      let z = rng;
      z = Math.imul(z ^ (z >>> 16), 0x85ebca6b);
      z = Math.imul(z ^ (z >>> 13), 0xc2b2ae35);
      return (z ^ (z >>> 16)) >>> 0;
    };
    const densMask = Math.max(3, (cfg.initDensity * 4) - 1);
    for (let i = 0; i < tape1Len; i++) {
      const r = nextU32() & densMask;
      let p = 0;
      if (r === 0) p = packDirtyJS(1, 4);
      else if (r === 1) p = packDirtyJS(-1, 4);
      else if (r === 2) p = packDirtyJS(1, 3);
      else if (r === 3) p = packDirtyJS(-1, 3);
      wPackedInit[offW1 + i] = p;
      wValInit[offW1 + i] = evalDirtyJS(p);
    }
    if (numLayers === 2) {
      for (let i = 0; i < tape1bLen; i++) {
        const r = nextU32() & 7;
        let p = 0;
        if (r === 0) p = packDirtyJS(1, 4);
        else if (r === 1) p = packDirtyJS(-1, 4);
        else if (r === 2) p = packDirtyJS(1, 3);
        else if (r === 3) p = packDirtyJS(-1, 3);
        wPackedInit[offW1b + i] = p;
        wValInit[offW1b + i] = evalDirtyJS(p);
      }
    }
    for (let i = 0; i < tape2Len; i++) {
      const r = nextU32() & 7;
      let p = 0;
      if (r === 0) p = packDirtyJS(1, 4);
      else if (r === 1) p = packDirtyJS(-1, 4);
      else if (r === 2) p = packDirtyJS(1, 3);
      else if (r === 3) p = packDirtyJS(-1, 3);
      wPackedInit[offW2 + i] = p;
      wValInit[offW2 + i] = evalDirtyJS(p);
    }
    // KAN spline near-identity init (center knot k=4 anchored at 0)
    const kanInitOrds = [10, 8, 7, 5, 0, 5, 7, 8, 10]; // [-55,-21,-13,-5,0,5,13,21,55]
    if (kanCount > 1) {
      const nSplines = (kanCount / 9) | 0;
      for (let sp = 0; sp < nSplines; sp++) {
        for (let k = 0; k < 9; k++) {
          const idx = offKan + sp * 9 + k;
          if (k === 4) { wPackedInit[idx] = 0; wValInit[idx] = 0; continue; }
          const p = packDirtyJS(k < 4 ? -1 : 1, kanInitOrds[k]);
          wPackedInit[idx] = p;
          wValInit[idx] = evalDirtyJS(p);
        }
      }
    }
    // 1D tape initial offsets
    const stride = Math.max(64, Math.min(inDim, cfg.tapeStride | 0));
    for (let h = 0; h < H1; h++) {
      const off = Math.min(maxOffset, 32 + h * stride);
      wValInit[offOffsets + h] = off;
      wValInit[offOffsets + H1 + h] = off;
    }
    // 2D Deformable 4x4 grid centers & initial stride=2
    const gridCoords = [4, 11, 18, 24];
    for (let t = 0; t < 16; t++) {
      const gx = gridCoords[t % 4];
      const gy = gridCoords[(t / 4) | 0];
      wValInit[offGeom + t] = gx;
      wValInit[offGeom + 16 + t] = gy;
      wValInit[offGeom + 32 + t] = 2;
      wValInit[offGeom + 48 + t] = gx;
      wValInit[offGeom + 64 + t] = gy;
    }

    // Build Golay target codeword table [10 * 24] (+1 or -1)
    const golayI32 = new Int32Array(240);
    for (let c = 0; c < 10; c++) {
      const bits = this.codebook.encodeClass(c);
      for (let d = 0; d < 24; d++) golayI32[c * 24 + d] = bits[d] === 1 ? 1 : -1;
    }
    const golayU32 = new Uint32Array(golayI32.buffer);

    const makeDatasetBuf = (pack) => {
      const offLabels = pack.packed.length;
      const offGolay = offLabels + pack.labels.length;
      const bufData = new Uint32Array(offGolay + 240);
      bufData.set(pack.packed, 0);
      bufData.set(pack.labels, offLabels);
      bufData.set(golayU32, offGolay);
      const gpuBuf = dev.createBuffer({
        size: Math.max(16, bufData.byteLength),
        usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST
      });
      dev.queue.writeBuffer(gpuBuf, 0, bufData);
      return { gpuBuf, offLabels, offGolay, count: pack.labels.length, wordsPerSample: pack.wordsPerSample };
    };

    const dsTrain = makeDatasetBuf(trPack);
    const dsVal = makeDatasetBuf(valPack);
    const dsTest = makeDatasetBuf(tePack);

    // Activation scratch buffer sized for max(batchSize, 256)
    const maxB = Math.max(cfg.batchSize, 256);
    let aOff = 0;
    const offZ1 = aOff; aOff += maxB * H1;
    const offH1 = aOff; aOff += maxB * H1;
    const offZ1b = aOff; aOff += maxB * H2;
    const offH2 = aOff; aOff += maxB * H2;
    const offQ = aOff; aOff += maxB * H1;
    const offK = aOff; aOff += maxB * H1;
    const offV = aOff; aOff += maxB * H1;
    const offAttn = aOff; aOff += maxB * 256;
    const offAttnSum = aOff; aOff += maxB * 16;
    const offShot24 = aOff; aOff += maxB * 24;
    const offErr2 = aOff; aOff += maxB * 24;
    const offGh = aOff; aOff += maxB * Math.max(H1, H2);
    const offGx = aOff; aOff += maxB * H1;
    const offMissed = aOff; aOff += maxB;
    const offStats = aOff; aOff += 16;
    const totalActLen = aOff;

    // Spectral buffer: 24 (L2) + H1 (L1) + 48 (KAN) + 48 (GeomX/Y/S)
    const specL1Base = 24;
    const specKanBase = specL1Base + H1;
    const specGeomBase = specKanBase + 48;
    const specGroupsTotal = specGeomBase + 48;
    const specInit = new Int32Array(specGroupsTotal * 42);
    for (let g = 0; g < specGroupsTotal; g++) {
      const sb = g * 42;
      let initO = cfg.gradDivL1Ord;
      let initCap = cfg.stepCapL1;
      if (g < 24) { initO = cfg.gradDivL2Ord; initCap = cfg.stepCapL2; }
      else if (g >= specGeomBase + 32) { initO = cfg.gradDivStrideOrd; initCap = 2; }
      else if (g >= specGeomBase) { initO = cfg.gradDivPosOrd; initCap = 2; }
      else if (g >= specKanBase) { initO = cfg.gradDivKanOrd; initCap = cfg.stepCapKan; }
      specInit[sb + 32] = 0;       // deltaOrd
      specInit[sb + 33] = initO;   // divOrd
      specInit[sb + 34] = initCap; // stepCap
      specInit[sb + 35] = 0;       // wiggling
      specInit[sb + 36] = 0;       // coherent
      specInit[sb + 37] = 0;       // ordVote
      specInit[sb + 38] = 128;     // coh256
      specInit[sb + 39] = 128;     // wig256
    }

    const paramsBuf = dev.createBuffer({ size: 80 * 4, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    const wPackedBuf = dev.createBuffer({ size: totalWeightCells * 4, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC });
    const wValBuf = dev.createBuffer({ size: totalValLen * 4, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC });
    const remBuf = dev.createBuffer({ size: totalRemLen * 4, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });
    const actBuf = dev.createBuffer({ size: totalActLen * 4, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC });
    const specBuf = dev.createBuffer({ size: specInit.byteLength, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC });

    dev.queue.writeBuffer(wPackedBuf, 0, wPackedInit);
    dev.queue.writeBuffer(wValBuf, 0, wValInit);
    dev.queue.writeBuffer(specBuf, 0, specInit);

    const makeBindGroup = (dsGpuBuf) => dev.createBindGroup({
      layout: this._bgl,
      entries: [
        { binding: 0, resource: { buffer: paramsBuf } },
        { binding: 1, resource: { buffer: dsGpuBuf } },
        { binding: 2, resource: { buffer: wPackedBuf } },
        { binding: 3, resource: { buffer: wValBuf } },
        { binding: 4, resource: { buffer: remBuf } },
        { binding: 5, resource: { buffer: actBuf } },
        { binding: 6, resource: { buffer: specBuf } }
      ]
    });

    this._layout = {
      H1, H2, numLayers, inDim, numPlanes, tapsPerCh,
      tape1Len, tape1bLen, tape2Len, kanCount, totalWeightCells, maxOffset,
      offW1, offB1, offW1b, offB1b, offW2, offB2, offKan, offOffsets, offGeom, offRemGeom,
      offZ1, offH1, offZ1b, offH2, offQ, offK, offV, offAttn, offAttnSum,
      offShot24, offErr2, offGh, offGx, offMissed, offStats,
      specL1Base, specKanBase, specGeomBase, specGroupsTotal,
      maxB,
      vramBytes:
        dsTrain.gpuBuf.size + dsVal.gpuBuf.size + dsTest.gpuBuf.size +
        wPackedBuf.size + wValBuf.size + remBuf.size + actBuf.size + specBuf.size
    };

    this._buffers = {
      paramsBuf, wPackedBuf, wValBuf, remBuf, actBuf, specBuf,
      dsTrain, dsVal, dsTest,
      bgTrain: makeBindGroup(dsTrain.gpuBuf),
      bgVal: makeBindGroup(dsVal.gpuBuf),
      bgTest: makeBindGroup(dsTest.gpuBuf)
    };
    this._specWritePtr = 0;
    this._specSamplesSeen = 0;

    return {
      totalCells: totalWeightCells,
      vramBytes: this._layout.vramBytes,
      inDim,
      H1,
      H2
    };
  }

  _setupBoltzmannBus(trainPrepared, valPrepared, testPrepared) {
    const cfg = this.config;
    const isFashion = cfg.dataset === 'fashion';
    const trainImgs = Array.from({ length: 10 }, () => []);
    const trainCurv = Array.from({ length: 10 }, () => []);
    const trainAux = isFashion && cfg.useOctaveSeam ? Array.from({ length: 10 }, () => []) : null;

    for (let i = 0; i < trainPrepared.length; i++) {
      const s = trainPrepared[i];
      trainImgs[s.label].push(s.img);
      trainCurv[s.label].push(s.curv);
      if (trainAux) trainAux[s.label].push(s.aux);
    }

    const t0 = performance.now();
    const bmOpts = trainAux ? { auxBatchesByClass: trainAux, auxLen: 784, auxQuantum: FIB_I32[17] } : {};
    const bus = buildOneShotUnifiedBM(trainImgs, trainCurv, { ...bmOpts, totalH: cfg.bmHiddenSize });
    const imprintMs = performance.now() - t0;
    this._bmBus = bus;

    // Extract prototype weight vectors [10 x inDim] for GPU batch inference
    const inDim = trainPrepared[0].planes.length * 784;
    const bmWeights = new Int32Array(10 * inDim);
    for (let c = 0; c < 10; c++) {
      const bank = bus.banks[c];
      const base = c * inDim;
      for (let i = 0; i < 784; i++) bmWeights[base + i] = bank.slotPatch[i] || 0;
      if (inDim >= 1568 && bank.slotCurv) {
        for (let i = 0; i < 784; i++) bmWeights[base + 784 + i] = bank.slotCurv[i] || 0;
      }
      if (inDim >= 2352 && bank.slotAux) {
        for (let i = 0; i < 784; i++) bmWeights[base + 1568 + i] = bank.slotAux[i] || 0;
      }
    }

    const golayI32 = new Int32Array(240);
    for (let c = 0; c < 10; c++) {
      const bits = this.codebook.encodeClass(c);
      for (let d = 0; d < 24; d++) golayI32[c * 24 + d] = bits[d] === 1 ? 1 : -1;
    }

    const dev = this.device;
    const bmWeightBuf = dev.createBuffer({ size: bmWeights.byteLength, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });
    const bmGolayBuf = dev.createBuffer({ size: golayI32.byteLength, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });
    dev.queue.writeBuffer(bmWeightBuf, 0, bmWeights);
    dev.queue.writeBuffer(bmGolayBuf, 0, golayI32);

    this._buffers = { bmWeightBuf, bmGolayBuf };
    const totalCells = bus.banks.reduce(
      (s, b) => s + b.slotPatch.length + (b.slotCurv ? b.slotCurv.length : 0) + (b.slotAux ? b.slotAux.length : 0),
      0
    );
    this._layout = { inDim, totalWeightCells: totalCells, vramBytes: bmWeightBuf.size };
    return { totalCells, vramBytes: bmWeightBuf.size, imprintMs, inDim, H1: cfg.bmHiddenSize, H2: 24 };
  }

  _writeParams({
    ds, batchSize, batchOffset, epoch, evalMode,
    baseOrdL1, baseOrdL2, baseOrdKan, baseCapL1, baseCapL2, baseCapKan, freezeGeom
  }) {
    const cfg = this.config;
    const L = this._layout;
    const u32 = new Uint32Array(80);
    const i32 = new Int32Array(u32.buffer);
    const N = ds.count;
    const coprimeStep = (N % 997 === 0) ? 1009 : 997;

    u32[0] = ARCH_ID[cfg.arch] ?? 0;
    u32[1] = L.inDim;
    u32[2] = ds.wordsPerSample;
    u32[3] = L.numPlanes;

    u32[4] = L.H1;
    u32[5] = L.H2;
    u32[6] = L.numLayers;
    u32[7] = 24;

    u32[8] = batchSize;
    u32[9] = batchOffset;
    u32[10] = N;
    u32[11] = coprimeStep;

    u32[12] = (epoch * 37) >>> 0;
    u32[13] = L.tape1Len;
    u32[14] = L.tape1bLen;
    u32[15] = L.tape2Len;

    u32[16] = L.tapsPerCh;
    u32[17] = 16;
    u32[18] = cfg.arch === 'deform_2d' ? cfg.tokenChannels : Math.max(1, (L.H1 / 16) | 0);
    u32[19] = (cfg.arch === 'deform_2d' || (cfg.arch === 'global_mlp' && cfg.enableKanQkv)) ? 1 : 0;

    u32[20] = (cfg.arch === 'deform_2d' ? cfg.learnGeometry : cfg.learnOffsets) ? 1 : 0;
    u32[21] = freezeGeom ? 1 : 0;
    u32[22] = cfg.arch === 'deform_2d' ? cfg.maxCenterDisp : cfg.maxOffsetDisp;
    u32[23] = L.maxOffset;

    u32[24] = ACT_ID[cfg.hiddenActivation] ?? 0;
    u32[25] = ACT_ID[cfg.hiddenActivation2] ?? 0;
    u32[26] = ACT_ID[cfg.attnActivation] ?? 0;
    u32[27] = ACT_ID[cfg.outputActivation] ?? 0;

    i32[28] = FIB_I32[Math.max(10, Math.min(22, cfg.targetMarginOrd))];
    i32[29] = FIB_I32[Math.max(5, Math.min(18, cfg.activationTauOrd))];
    u32[30] = Math.max(2, Math.min(4, cfg.dirtySlots));
    i32[31] = Math.max(8, Math.min(26, cfg.maxWeightOrd));

    i32[32] = baseOrdL1;
    i32[33] = baseOrdL2;
    i32[34] = baseOrdKan;
    i32[35] = baseCapL1;

    i32[36] = baseCapL2;
    i32[37] = baseCapKan;
    i32[38] = FIB_I32[Math.max(20, Math.min(31, cfg.gradDivPosOrd))];
    i32[39] = FIB_I32[Math.max(22, Math.min(31, cfg.gradDivStrideOrd))];

    u32[40] = cfg.enableFwhtSpectral ? 1 : 0;
    u32[41] = cfg.geomAutoBrake ? 1 : 0;
    i32[42] = cfg.weightBrakeThreshold;
    i32[43] = cfg.weightAccelThreshold;

    i32[44] = -1;
    i32[45] = Math.max(1, Math.min(2, cfg.maxDeltaOrd));
    i32[46] = 5;
    i32[47] = 6;

    u32[48] = L.offW1;
    u32[49] = L.offB1;
    u32[50] = L.offW1b;
    u32[51] = L.offB1b;

    u32[52] = L.offW2;
    u32[53] = L.offB2;
    u32[54] = L.offKan;
    u32[55] = L.offOffsets;

    u32[56] = L.offGeom;
    u32[57] = L.offRemGeom;
    u32[58] = ds.offLabels;
    u32[59] = ds.offGolay;

    u32[60] = L.offZ1;
    u32[61] = L.offH1;
    u32[62] = L.offZ1b;
    u32[63] = L.offH2;

    u32[64] = L.offQ;
    u32[65] = L.offK;
    u32[66] = L.offV;
    u32[67] = L.offAttn;

    u32[68] = L.offAttnSum;
    u32[69] = L.offShot24;
    u32[70] = L.offErr2;
    u32[71] = L.offGh;

    u32[72] = L.offGx;
    u32[73] = L.offMissed;
    u32[74] = L.offStats;
    u32[75] = evalMode ? 1 : 0;

    u32[76] = L.specGroupsTotal;
    u32[77] = L.specL1Base;
    u32[78] = L.specKanBase;
    u32[79] = L.specGeomBase;

    // Wait: Params struct has 84 u32s (writePtr/samplesSeen at 80..83)
    const full = new Uint32Array(84);
    full.set(u32, 0);
    full[80] = this._specWritePtr & 15;
    full[81] = this._specSamplesSeen >>> 0;
    full[82] = 0;
    full[83] = 0;

    if (this._buffers.paramsBuf.size < full.byteLength) {
      this._buffers.paramsBuf.destroy();
      this._buffers.paramsBuf = this.device.createBuffer({
        size: full.byteLength,
        usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST
      });
      this._rebuildBindGroups();
    }
    this.device.queue.writeBuffer(this._buffers.paramsBuf, 0, full);
  }

  _rebuildBindGroups() {
    const dev = this.device;
    const b = this._buffers;
    const makeBG = (dsBuf) => dev.createBindGroup({
      layout: this._bgl,
      entries: [
        { binding: 0, resource: { buffer: b.paramsBuf } },
        { binding: 1, resource: { buffer: dsBuf } },
        { binding: 2, resource: { buffer: b.wPackedBuf } },
        { binding: 3, resource: { buffer: b.wValBuf } },
        { binding: 4, resource: { buffer: b.remBuf } },
        { binding: 5, resource: { buffer: b.actBuf } },
        { binding: 6, resource: { buffer: b.specBuf } }
      ]
    });
    b.bgTrain = makeBG(b.dsTrain.gpuBuf);
    b.bgVal = makeBG(b.dsVal.gpuBuf);
    b.bgTest = makeBG(b.dsTest.gpuBuf);
  }

  /**
   * Trains one full epoch directly on the WebGPU device, batch-parallel with zero
   * per-batch CPU stalls.
   */
  async trainEpoch(epoch, { shouldStop = null } = {}) {
    if (this.config.arch === 'unified_bm') {
      return { epoch, epochMs: 0, throughput: 0 };
    }
    const cfg = this.config;
    const dev = this.device;
    const L = this._layout;
    const ds = this._buffers.dsTrain;
    const N = ds.count;
    const B = Math.max(8, Math.min(256, cfg.batchSize | 0));
    const useSchedule = cfg.scheduleMode === 'three_stage' || cfg.scheduleMode === 'fwht_finetune';

    const baseOrdL2 = useSchedule
      ? (epoch <= 2 ? cfg.gradDivL2Ord : epoch <= 5 ? cfg.gradDivL2Ord + 1 : cfg.gradDivL2Ord + 2)
      : cfg.gradDivL2Ord;
    const baseOrdL1 = useSchedule
      ? (epoch <= 2 ? cfg.gradDivL1Ord : epoch <= 5 ? cfg.gradDivL1Ord + 1 : cfg.gradDivL1Ord + 2)
      : cfg.gradDivL1Ord;
    const baseOrdKan = useSchedule
      ? (epoch <= 3 ? cfg.gradDivKanOrd : cfg.gradDivKanOrd + 1)
      : cfg.gradDivKanOrd;
    const baseCapL2 = useSchedule
      ? (epoch <= 2 ? cfg.stepCapL2 : epoch <= 5 ? Math.max(2, cfg.stepCapL2 - 1) : 2)
      : cfg.stepCapL2;
    const baseCapL1 = useSchedule
      ? (epoch <= 3 ? cfg.stepCapL1 : 2)
      : cfg.stepCapL1;
    const freezeGeom = (cfg.enableFwhtSpectral && cfg.geomAutoBrake) ? false : (epoch > 3);

    const t0 = performance.now();
    // Ensure paramsBuf is 84 * 4 bytes before encoding
    if (this._buffers.paramsBuf.size < 84 * 4) {
      this._writeParams({
        ds, batchSize: B, batchOffset: 0, epoch, evalMode: false,
        baseOrdL1, baseOrdL2, baseOrdKan, baseCapL1, baseCapL2, baseCapKan: cfg.stepCapKan, freezeGeom
      });
    }

    const bg = this._buffers.bgTrain;
    const p = this._pipelines;
    const wgL1X = Math.ceil(L.H1 / 64);
    const wgUpdL2 = Math.ceil((24 * L.H2) / 256);
    const wgUpdL1b = Math.ceil((L.H1 * L.H2) / 256);
    const wgUpdL1 = Math.ceil(L.tape1Len / 256);
    const wgSpec = Math.ceil(L.specGroupsTotal / 64);

    let batchesSinceYield = 0;
    for (let start = 0; start < N; start += B) {
      if (shouldStop && shouldStop()) break;
      const curB = Math.min(B, N - start);

      this._writeParams({
        ds, batchSize: curB, batchOffset: start, epoch, evalMode: false,
        baseOrdL1, baseOrdL2, baseOrdKan, baseCapL1, baseCapL2, baseCapKan: cfg.stepCapKan, freezeGeom
      });

      const enc = dev.createCommandEncoder();
      const pass = enc.beginComputePass();
      pass.setBindGroup(0, bg);

      pass.setPipeline(p.fwdL1);
      pass.dispatchWorkgroups(wgL1X, curB);

      pass.setPipeline(p.actAttn);
      pass.dispatchWorkgroups(curB);

      pass.setPipeline(p.l2Bwd);
      pass.dispatchWorkgroups(curB);

      pass.setPipeline(p.updL2);
      pass.dispatchWorkgroups(wgUpdL2);

      if (L.numLayers === 2 && cfg.arch !== 'deform_2d') {
        pass.setPipeline(p.updL1b);
        pass.dispatchWorkgroups(wgUpdL1b);
      }

      pass.setPipeline(p.updL1);
      pass.dispatchWorkgroups(wgUpdL1);

      pass.setPipeline(p.updBiasGeom);
      pass.dispatchWorkgroups(1);

      this._specWritePtr = (this._specWritePtr + 1) & 15;
      this._specSamplesSeen++;
      if (cfg.enableFwhtSpectral && this._specSamplesSeen >= 16 && (this._specSamplesSeen % 8) === 0) {
        pass.setPipeline(p.fwhtSpec);
        pass.dispatchWorkgroups(wgSpec);
      }

      pass.end();
      dev.queue.submit([enc.finish()]);

      batchesSinceYield++;
      if (batchesSinceYield >= 32) {
        await dev.queue.onSubmittedWorkDone();
        batchesSinceYield = 0;
      }
    }
    await dev.queue.onSubmittedWorkDone();
    const epochMs = performance.now() - t0;
    return { epoch, epochMs, throughput: (N * 1000) / Math.max(0.1, epochMs) };
  }

  /**
   * Evaluates a dataset split (`'val'` or `'test'`) on GPU and runs exact 24-bit Golay ECC
   * syndrome decoding on the returned 24-D integer shots.
   */
  async evaluate(split = 'test') {
    if (this.config.arch === 'unified_bm') {
      return this._evaluateBoltzmannGPU(split);
    }
    const dev = this.device;
    const cfg = this.config;
    const L = this._layout;
    const ds = split === 'val' ? this._buffers.dsVal : this._buffers.dsTest;
    const bg = split === 'val' ? this._buffers.bgVal : this._buffers.bgTest;
    const prepared = split === 'val' ? this._valPrepared : this._testPrepared;
    const N = ds.count;
    const B = L.maxB;

    const shotsOut = new Int32Array(N * 24);
    const readBuf = dev.createBuffer({
      size: B * 24 * 4,
      usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ
    });

    const t0 = performance.now();
    const p = this._pipelines;
    const wgL1X = Math.ceil(L.H1 / 64);

    for (let start = 0; start < N; start += B) {
      const curB = Math.min(B, N - start);
      this._writeParams({
        ds, batchSize: curB, batchOffset: start, epoch: 1, evalMode: true,
        baseOrdL1: cfg.gradDivL1Ord, baseOrdL2: cfg.gradDivL2Ord, baseOrdKan: cfg.gradDivKanOrd,
        baseCapL1: 2, baseCapL2: 2, baseCapKan: 2, freezeGeom: true
      });
      const enc = dev.createCommandEncoder();
      const pass = enc.beginComputePass();
      pass.setBindGroup(0, bg);
      pass.setPipeline(p.fwdL1);
      pass.dispatchWorkgroups(wgL1X, curB);
      pass.setPipeline(p.actAttn);
      pass.dispatchWorkgroups(curB);
      pass.setPipeline(p.l2Bwd);
      pass.dispatchWorkgroups(curB);
      pass.end();
      enc.copyBufferToBuffer(this._buffers.actBuf, L.offShot24 * 4, readBuf, 0, curB * 24 * 4);
      dev.queue.submit([enc.finish()]);

      await readBuf.mapAsync(GPUMapMode.READ);
      const chunk = new Int32Array(readBuf.getMappedRange(0, curB * 24 * 4));
      shotsOut.set(chunk, start * 24);
      readBuf.unmap();
    }
    const evalMs = performance.now() - t0;
    readBuf.destroy();

    return this._scoreShots24(shotsOut, prepared, evalMs);
  }

  async _evaluateBoltzmannGPU(split = 'test') {
    const dev = this.device;
    const prepared = split === 'val' ? this._valPrepared : this._testPrepared;
    const pack = packSamplesForGPU(prepared, 'global_mlp');
    const N = prepared.length;

    const dsBuf = dev.createBuffer({ size: Math.max(16, pack.packed.byteLength), usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });
    const shotsBuf = dev.createBuffer({ size: N * 24 * 4, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC });
    const predsBuf = dev.createBuffer({ size: N * 4, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC });
    const paramsBuf = dev.createBuffer({ size: 32, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    const readShots = dev.createBuffer({ size: N * 24 * 4, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });

    dev.queue.writeBuffer(dsBuf, 0, pack.packed);
    dev.queue.writeBuffer(paramsBuf, 0, new Uint32Array([
      N, 10, pack.inDim, pack.wordsPerSample,
      (this.config.bmHiddenSize / 10) | 0,
      ACT_ID[this.config.outputActivation] ?? 0,
      FIB_I32[this.config.activationTauOrd], 0
    ]));

    const bg = dev.createBindGroup({
      layout: this._bmPipeline.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: { buffer: paramsBuf } },
        { binding: 1, resource: { buffer: dsBuf } },
        { binding: 2, resource: { buffer: this._buffers.bmWeightBuf } },
        { binding: 3, resource: { buffer: this._buffers.bmGolayBuf } },
        { binding: 4, resource: { buffer: shotsBuf } },
        { binding: 5, resource: { buffer: predsBuf } }
      ]
    });

    const t0 = performance.now();
    const enc = dev.createCommandEncoder();
    const pass = enc.beginComputePass();
    pass.setPipeline(this._bmPipeline);
    pass.setBindGroup(0, bg);
    pass.dispatchWorkgroups(Math.ceil(N / 64));
    pass.end();
    enc.copyBufferToBuffer(shotsBuf, 0, readShots, 0, N * 24 * 4);
    dev.queue.submit([enc.finish()]);

    await readShots.mapAsync(GPUMapMode.READ);
    const shotsOut = new Int32Array(readShots.getMappedRange().slice(0));
    readShots.unmap();
    const evalMs = performance.now() - t0;

    dsBuf.destroy();
    shotsBuf.destroy();
    predsBuf.destroy();
    paramsBuf.destroy();
    readShots.destroy();

    return this._scoreShots24(shotsOut, prepared, evalMs);
  }

  _scoreShots24(shotsFlat, prepared, evalMs) {
    const N = prepared.length;
    const useEcc = this.config.golayEccEnabled;
    let correct = 0;
    let eccTot = 0;
    let eccOk = 0;
    const predictions = new Int32Array(N);
    const bits24 = new Uint8Array(24);

    for (let i = 0; i < N; i++) {
      const base = i * 24;
      for (let d = 0; d < 24; d++) bits24[d] = shotsFlat[base + d] >= 0 ? 1 : 0;

      let predClass = -1;
      let status = 'NEAREST_ZONE';
      if (useEcc) {
        const g = this.codebook.decodeBits(bits24);
        if (g.ok && g.classId >= 0) {
          predClass = g.classId;
          status = g.status;
        }
      }
      if (predClass < 0) {
        let bestC = 0;
        let bestA = -2147483648;
        for (let c = 0; c < 10; c++) {
          const cb = this.codebook.encodeClass(c);
          let al = 0;
          for (let d = 0; d < 24; d++) al += cb[d] === 1 ? shotsFlat[base + d] : -shotsFlat[base + d];
          if (al > bestA) { bestA = al; bestC = c; }
        }
        predClass = bestC;
      }

      predictions[i] = predClass;
      const ok = predClass === prepared[i].label;
      if (ok) correct++;
      if (status === 'EXACT' || status === 'CORRECTED') {
        eccTot++;
        if (ok) eccOk++;
      }
    }

    return {
      acc: (correct * 100) / Math.max(1, N),
      eccAcc: eccTot > 0 ? (eccOk * 100) / eccTot : 0,
      eccCov: (eccTot * 100) / Math.max(1, N),
      correct,
      total: N,
      evalMs,
      usPerSample: (evalMs * 1000) / Math.max(1, N),
      predictions,
      shotsFlat
    };
  }

  /**
   * Reads live GPU telemetry: spectral coherence/wiggle stats, 2D deformable token geometries,
   * Dirty Dorf slot utilization histogram, and geometry shift counts.
   */
  async readTelemetry() {
    if (this.config.arch === 'unified_bm') {
      return {
        spectral: null,
        geom: null,
        slotHist: [0, 0, 0, 0, 0],
        stats: { centerShifts: 0, strideShifts: 0, geomBrakes: 0 }
      };
    }
    const dev = this.device;
    const L = this._layout;

    const rSpec = dev.createBuffer({ size: this._buffers.specBuf.size, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
    const rGeom = dev.createBuffer({ size: 80 * 4, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
    const rStats = dev.createBuffer({ size: 16 * 4, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
    const sampleWCount = Math.min(4096, L.totalWeightCells);
    const rW = dev.createBuffer({ size: sampleWCount * 4, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });

    const enc = dev.createCommandEncoder();
    enc.copyBufferToBuffer(this._buffers.specBuf, 0, rSpec, 0, this._buffers.specBuf.size);
    enc.copyBufferToBuffer(this._buffers.wValBuf, L.offGeom * 4, rGeom, 0, 80 * 4);
    enc.copyBufferToBuffer(this._buffers.actBuf, L.offStats * 4, rStats, 0, 16 * 4);
    enc.copyBufferToBuffer(this._buffers.wPackedBuf, 0, rW, 0, sampleWCount * 4);
    dev.queue.submit([enc.finish()]);

    await Promise.all([
      rSpec.mapAsync(GPUMapMode.READ),
      rGeom.mapAsync(GPUMapMode.READ),
      rStats.mapAsync(GPUMapMode.READ),
      rW.mapAsync(GPUMapMode.READ)
    ]);

    const specArr = new Int32Array(rSpec.getMappedRange().slice(0));
    const geomArr = new Int32Array(rGeom.getMappedRange().slice(0));
    const statsArr = new Int32Array(rStats.getMappedRange().slice(0));
    const wArr = new Uint32Array(rW.getMappedRange().slice(0));

    rSpec.unmap(); rGeom.unmap(); rStats.unmap(); rW.unmap();
    rSpec.destroy(); rGeom.destroy(); rStats.destroy(); rW.destroy();

    const summarizeRange = (start, count) => {
      let sumD = 0;
      let sumCoh = 0;
      let sumWig = 0;
      let wigCnt = 0;
      for (let g = start; g < start + count; g++) {
        const sb = g * 42;
        sumD += specArr[sb + 32];
        if (specArr[sb + 35] !== 0) wigCnt++;
        sumCoh += specArr[sb + 38];
        sumWig += specArr[sb + 39];
      }
      return {
        meanDelta: +(sumD / count).toFixed(2),
        wiggling: wigCnt,
        meanCohPct: +((sumCoh * 100) / (count * 256)).toFixed(1),
        meanHfPct: +((sumWig * 100) / (count * 256)).toFixed(1)
      };
    };

    const tokens = [];
    for (let t = 0; t < 16; t++) {
      tokens.push({
        t,
        cx: geomArr[t],
        cy: geomArr[16 + t],
        stride: geomArr[32 + t],
        dx: geomArr[t] - geomArr[48 + t],
        dy: geomArr[16 + t] - geomArr[64 + t]
      });
    }

    const slotHist = [0, 0, 0, 0, 0];
    for (let i = 0; i < sampleWCount; i++) {
      const p = wArr[i];
      if (((p >>> 20) & 3) === 0) { slotHist[0]++; continue; }
      let cnt = 0;
      if ((p & 31) >= 2) cnt++;
      if (((p >>> 5) & 31) >= 2) cnt++;
      if (((p >>> 10) & 31) >= 2) cnt++;
      if (((p >>> 15) & 31) >= 2) cnt++;
      slotHist[cnt]++;
    }

    return {
      spectral: {
        l2: summarizeRange(0, 24),
        l1: summarizeRange(L.specL1Base, L.H1),
        geomS: summarizeRange(L.specGeomBase + 32, 16)
      },
      geom: tokens,
      slotHist,
      stats: {
        centerShifts: statsArr[4],
        strideShifts: statsArr[5],
        geomBrakes: statsArr[6]
      }
    };
  }

  /**
   * Runs single-sample live GPU inference for the interactive drawing pad & node visualizer,
   * returning exact per-node activations, 24-bit Golay shot, class scores, and ECC decode status.
   */
  async inferSingle(rawImg784) {
    const cfg = this.config;
    const prep = prepareSamplePlanes(rawImg784, {
      isFashion: cfg.dataset === 'fashion',
      useCurvature: cfg.useCurvature,
      useOctaveSeam: cfg.dataset === 'fashion' && cfg.useOctaveSeam,
      featureActivation: cfg.featureActivation
    });
    prep.label = 0;

    let shot24 = new Int32Array(24);
    let hiddenAct = new Int32Array(0);
    const t0 = performance.now();

    if (cfg.arch === 'unified_bm') {
      const tmpVal = this._valPrepared;
      this._valPrepared = [prep];
      const res = await this._evaluateBoltzmannGPU('val');
      this._valPrepared = tmpVal;
      shot24 = res.shotsFlat.slice(0, 24);
    } else {
      const dev = this.device;
      const L = this._layout;
      const pack = packSamplesForGPU([prep], cfg.arch);
      const offLabels = pack.packed.length;
      const offGolay = offLabels + 1;
      const golayI32 = new Int32Array(240);
      for (let c = 0; c < 10; c++) {
        const bits = this.codebook.encodeClass(c);
        for (let d = 0; d < 24; d++) golayI32[c * 24 + d] = bits[d] === 1 ? 1 : -1;
      }
      const bufData = new Uint32Array(offGolay + 240);
      bufData.set(pack.packed, 0);
      bufData[offLabels] = 0;
      bufData.set(new Uint32Array(golayI32.buffer), offGolay);

      const singleDsBuf = dev.createBuffer({ size: Math.max(16, bufData.byteLength), usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });
      dev.queue.writeBuffer(singleDsBuf, 0, bufData);
      const singleBg = dev.createBindGroup({
        layout: this._bgl,
        entries: [
          { binding: 0, resource: { buffer: this._buffers.paramsBuf } },
          { binding: 1, resource: { buffer: singleDsBuf } },
          { binding: 2, resource: { buffer: this._buffers.wPackedBuf } },
          { binding: 3, resource: { buffer: this._buffers.wValBuf } },
          { binding: 4, resource: { buffer: this._buffers.remBuf } },
          { binding: 5, resource: { buffer: this._buffers.actBuf } },
          { binding: 6, resource: { buffer: this._buffers.specBuf } }
        ]
      });

      this._writeParams({
        ds: { count: 1, wordsPerSample: pack.wordsPerSample, offLabels, offGolay },
        batchSize: 1, batchOffset: 0, epoch: 1, evalMode: true,
        baseOrdL1: cfg.gradDivL1Ord, baseOrdL2: cfg.gradDivL2Ord, baseOrdKan: cfg.gradDivKanOrd,
        baseCapL1: 2, baseCapL2: 2, baseCapKan: 2, freezeGeom: true
      });

      const rShot = dev.createBuffer({ size: 24 * 4, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
      const rHid = dev.createBuffer({ size: L.H1 * 4, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
      const enc = dev.createCommandEncoder();
      const pass = enc.beginComputePass();
      pass.setBindGroup(0, singleBg);
      pass.setPipeline(this._pipelines.fwdL1);
      pass.dispatchWorkgroups(Math.ceil(L.H1 / 64), 1);
      pass.setPipeline(this._pipelines.actAttn);
      pass.dispatchWorkgroups(1);
      pass.setPipeline(this._pipelines.l2Bwd);
      pass.dispatchWorkgroups(1);
      pass.end();
      enc.copyBufferToBuffer(this._buffers.actBuf, L.offShot24 * 4, rShot, 0, 24 * 4);
      enc.copyBufferToBuffer(this._buffers.actBuf, L.offH1 * 4, rHid, 0, L.H1 * 4);
      dev.queue.submit([enc.finish()]);

      await Promise.all([rShot.mapAsync(GPUMapMode.READ), rHid.mapAsync(GPUMapMode.READ)]);
      shot24 = new Int32Array(rShot.getMappedRange().slice(0));
      hiddenAct = new Int32Array(rHid.getMappedRange().slice(0));
      rShot.unmap(); rHid.unmap();
      rShot.destroy(); rHid.destroy(); singleDsBuf.destroy();
    }

    const inferMs = performance.now() - t0;
    const bits24 = new Uint8Array(24);
    for (let d = 0; d < 24; d++) bits24[d] = shot24[d] >= 0 ? 1 : 0;
    const golay = this.codebook.decodeBits(bits24);

    const aligns = new Int32Array(10);
    let bestC = 0;
    let bestA = -2147483648;
    for (let c = 0; c < 10; c++) {
      const cb = this.codebook.encodeClass(c);
      let al = 0;
      for (let d = 0; d < 24; d++) al += cb[d] === 1 ? shot24[d] : -shot24[d];
      aligns[c] = al;
      if (al > bestA) { bestA = al; bestC = c; }
    }
    const predictedClass = (cfg.golayEccEnabled && golay.ok && golay.classId >= 0) ? golay.classId : bestC;

    return {
      predictedClass,
      golayStatus: golay.ok ? golay.status : 'NEAREST_ZONE',
      errorsCorrected: golay.ok ? golay.errorsCorrected : 0,
      shot24,
      bits24,
      aligns,
      hiddenAct,
      curvPlane: prep.curv,
      inferMs
    };
  }

  releaseBuffers() {
    const b = this._buffers;
    if (!b) return;
    for (const key of ['paramsBuf', 'wPackedBuf', 'wValBuf', 'remBuf', 'actBuf', 'specBuf', 'bmWeightBuf', 'bmGolayBuf']) {
      if (b[key] && b[key].destroy) b[key].destroy();
    }
    for (const key of ['dsTrain', 'dsVal', 'dsTest']) {
      if (b[key] && b[key].gpuBuf && b[key].gpuBuf.destroy) b[key].gpuBuf.destroy();
    }
    this._buffers = {};
  }

  destroy() {
    this.releaseBuffers();
    this._destroyed = true;
  }
}
