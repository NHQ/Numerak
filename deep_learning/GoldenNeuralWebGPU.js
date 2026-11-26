/**
 * Pure-Integer WebGPU Compute Engine v3 for Numerak Golden Neural Graphs
 *
 * Executes 100% integer (`i32` / `u32`, zero `f32`) training and inference directly on WebGPU
 * inside a unified 7-binding compute heap with dynamic uniform batching, persistent GPU dataset
 * caching, and 1-shot Boltzmann Bus caching:
 *   1. `tape_1d`    - Shared Overlapping 1D Dirty Dorf Tape (+ learnable offsets, KAN-QKV, 1-5 MLP layers)
 *   2. `global_mlp` - Disjoint Full-Connected Dirty Dorf MLP (+ inter-layer KAN-QKV stack, 1-5 MLP layers)
 *   3. `deform_2d`  - 2D Deformable Spatial KAN-QKV (16 learnable `(cx, cy, stride)` tokens, optional
 *                     pre-deform dynamic KAN-QKV attention, and 1-5 MLP FFN layers)
 *   4. `unified_bm` - 1-Shot Deconflicted Golden Boltzmann Bus (cached imprint + GPU batch inference)
 *
 * Key v3 capabilities:
 *   - Optional Golay-24 ECC Output Head vs Direct 10-Class Integer Logits (`outputHeadMode`).
 *   - Optional `None (Linear)` MLP hidden activation (`ACT_ID.none = 3`) so signed pre-activations
 *     flow symmetrically into all 9 knots of downstream KAN-QKV splines.
 *   - Inter-layer 16-token 9-knot `KAN-QKV` between every adjacent MLP layer (`kanBetweenLayers`,
 *     plus optional `kanAfterFinal`) with per-layer GPU spline backprop and zero VRAM bloat.
 *   - Hybrid FWHT Combo schedule (`fwht_hybrid`: early Standalone agility transitioning into late
 *     Spectral Fine-Tuner locking) plus GPU-to-GPU Best-Val checkpoint snapshot/restore.
 *   - Exact matched linear forward/backward scaling across deep MLP layers and restored V1 Parseval
 *     FWHT hysteresis thresholds for 97.8%+ / 98%+ full-MNIST accuracy.
 */

import { FIB_I32 } from './GoldenBoltzmann.js';
import {
  createGolayClassCodebook,
  computeGolay24Syndrome
} from './GoldenECC.js';
import { GOLDEN_KAN_KNOTS_X, OCTAVE_KAN_SPLINES_Y } from './GoldenKAN.js';
import { computeWeightlessSelfAttention } from './GoldenSelfAttention.js';
import {
  extractGrayscaleOctaveFeatures,
  buildOneShotUnifiedBM
} from './GoldenUnifiedBus.js';
import { WGSL_MWN_GOLDEN_ARITH } from '../engine/wgsl_libs/mwn_golden_arith.js';

export const ACT_ID = {
  relu_cone: 0,
  golden_softmax: 1,
  golden_sigmoid: 2,
  none: 3
};

export const ARCH_ID = {
  tape_1d: 0,
  global_mlp: 1,
  deform_2d: 2,
  unified_bm: 3
};

export const OUTPUT_HEAD_ID = {
  golay24: 0,
  direct10: 1
};

export const SCHEDULE_ID = {
  three_stage: 0,
  constant: 1,
  fwht_finetune: 2,
  fwht_standalone: 3,
  fwht_hybrid: 4
};

export const DEFAULT_GPU_CONFIG = {
  arch: 'global_mlp',              // 'tape_1d' | 'global_mlp' | 'deform_2d' | 'unified_bm'
  dataset: 'mnist',                // 'mnist' | 'fashion'
  useCurvature: false,             // Optional Torus Q=K=V curvature plane (off by default per M1 benchmarks)
  useOctaveSeam: false,            // Optional Fashion-MNIST multi-octave grayscale seam plane
  // Activation selectors everywhere an activation lives (hidden layers also support 'none' linear pass-through)
  featureActivation: 'relu_cone',
  hiddenActivation: 'relu_cone',
  hiddenActivation2: 'relu_cone',
  hiddenActivation3: 'relu_cone',
  hiddenActivation4: 'relu_cone',
  hiddenActivation5: 'relu_cone',
  attnActivation: 'golden_softmax',
  outputActivation: 'relu_cone',
  // Output head mode: 'golay24' (24-bit ECC codeword) | 'direct10' (Direct 10-class integer logits)
  outputHeadMode: 'direct10',
  // Golden ReLU Cone ceiling (F_8=21 .. F_16=987, default F_13=233) + optional learnable PACT cap
  reluCapOrd: 13,
  learnReluCap: false,
  // MLP & Architecture params
  hiddenDim: 256,                  // Layer 0 width (64..512; for deform_2d: 16 * tokenChannels)
  numLayers: 2,                    // 1..5 hidden layers (supported on tape_1d, global_mlp, AND deform_2d)
  hiddenDim2: 192,                 // Layer 1 width (32..512)
  hiddenDim3: 128,                 // Layer 2 width
  hiddenDim4: 96,                  // Layer 3 width
  hiddenDim5: 64,                  // Layer 4 width
  tapeStride: 392,                 // Shared 1D tape stride (128..784)
  learnOffsets: false,             // Learnable 1D tape offsets
  maxOffsetDisp: 16,
  tokenChannels: 16,               // For deform_2d (16 tokens * C: 8, 12, 16, 24, 32, 48)
  enableKanQkv: true,              // 16-token 9-knot KAN-QKV self-attention (with GPU spline backprop)
  kanBetweenLayers: true,          // Insert an independent KAN-QKV node between every adjacent MLP layer
  kanAfterFinal: false,            // Optional KAN-QKV after the final hidden layer (ideal when final act='none')
  kanBeforeDeform: false,          // Pre-deform dynamic KAN-QKV spatial offset attention (deform_2d)
  kanMultiHeadRope: true,          // Zero-latency 4-head parallelism + Pure-Integer Pisano-RoPE inside KAN-QKV
  learnGeometry: true,             // Learnable 2D (cx, cy, stride)
  maxCenterDisp: 6,                // 1..14 (14 = full untethered 28x28 canvas)
  bmHiddenSize: 3136,              // 1568 | 3136 | 6272 for unified_bm
  bmTrainable: false,              // Enable Mode 1 GPU Contrastive Prototype + Octave KAN Sculpting
  bmMarginOrd: 16,                 // F_16 = 987 per-bank large-margin contrastive trigger
  bmGradDivWOrd: 6,                // F_6 = 8 tap sculpting divisor (anneals F_6 -> F_7 -> F_8)
  bmGradDivGainOrd: 9,             // F_9 = 34 per-slot [phi^-1, phi] gain divisor
  bmGradDivKanOrd: 15,             // F_15 = 610 Octave KAN 3x9 spline sculpting divisor
  bmTrainKan: true,                // Sculpt 3x9 Octave KAN spline knots on GPU
  bmQuantumConserve: true,         // Enforce soft Fibonacci quantum conservation (F_19=4181)
  // Weight size & Dirty Dorf params
  dirtySlots: 8,                   // 2, 4, 6, 8, 12, or 16 Fibonacci limbs per Dirty Dorf cell
  maxWeightOrd: 10,                // 6..24 (F_6=8 .. F_24=46368; low F_8..F_10 acts as L_inf regularization)
  initDensity: 2,                  // Non-zero init fraction denominator: 2 (50%), 4 (25%), 8 (12.5%)
  initMode: 'murmur',              // 'murmur' | 'golden_kronecker'
  stepCapL1: 3,                    // 2..5 starting partial morphing cap at Layer 0 (F_3=2 default)
  stepCapL2: 2,                    // 2..5 output head cap (F_2=1 default)
  stepCapTaper: true,              // Auto-taper partial step cap N -> N-1 -> ... -> 2 across deeper layers
  stepCapKan: 2,                   // 2..3 for 9-knot KAN splines
  // Golden Numerology & FWHT Spectral params
  targetMarginOrd: 15,             // F_15 = 610
  gradDivL1Ord: 15,                // F_15 = 610
  gradDivL2Ord: 15,                // F_15 = 610
  gradDivKanOrd: 22,               // F_22 = 17711 for smooth GPU KAN spline updates
  gradDivPosOrd: 27,               // F_27 = 196418
  gradDivStrideOrd: 28,            // F_28 = 317811
  activationTauOrd: 8,             // F_3=2 .. F_15=610 temperature scale for Golden Softmax / Sigmoid
  enableFwhtSpectral: true,
  weightBrakeThreshold: 36,
  weightAccelThreshold: 20,
  maxDeltaOrd: 1,                  // 1 or 2
  geomAutoBrake: true,             // Automatic FWHT braking on 2D geometry (deform_2d)
  golayEccEnabled: true,
  // Training, Batch & Epoch params
  epochs: 12,
  batchSize: 64,                   // 32, 64, 128, 256, 512, 1024, 2048
  maxTrainSamples: 5000,           // Up to 60000 when full IDX is loaded
  valSplitPct: 10,
  scheduleMode: 'fwht_hybrid',     // 'fwht_hybrid' | 'fwht_standalone' | 'fwht_finetune' | 'three_stage' | 'constant'
  autoKeepBestVal: true,           // GPU-to-GPU best-Val weight snapshot & automatic restore
  seed: 1597
};

// ============================================================================
// PURE-INTEGER FEATURE EXTRACTION (SHARED BY BROWSER UI & NODE GPU TESTS)
// ============================================================================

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
 * When `useCurvature` is false, curvature computation is skipped completely on both MNIST and Fashion-MNIST.
 */
export function prepareSamplePlanes(rawImg784, {
  isFashion = false,
  useCurvature = false,
  useOctaveSeam = false,
  featureActivation = 'relu_cone'
} = {}) {
  if (isFashion) {
    const f = extractGrayscaleOctaveFeatures(rawImg784, {
      includeCurvature: useCurvature && featureActivation === 'relu_cone'
    });
    const curv = useCurvature
      ? (featureActivation === 'relu_cone' ? f.curv784 : extractCurvaturePlane784(f.silhouette784, featureActivation))
      : null;
    const planes = [f.silhouette784];
    if (curv) planes.push(curv);
    if (useOctaveSeam) planes.push(f.octaveSeam784);
    return {
      img: f.silhouette784,
      curv: curv || null,
      aux: useOctaveSeam ? f.octaveSeam784 : null,
      planes
    };
  }
  const bin = new Uint8Array(784);
  for (let i = 0; i < 784; i++) bin[i] = rawImg784[i] > 0 ? 1 : 0;
  const curv = useCurvature ? extractCurvaturePlane784(bin, featureActivation) : null;
  const planes = curv ? [bin, curv] : [bin];
  return {
    img: bin,
    curv: curv || null,
    aux: null,
    planes
  };
}

export function buildBmAuxBits78(bmShotsFlat, bmMetaFlat, sampleIdx) {
  const aux = new Uint8Array(78);
  const sBase = sampleIdx * 24;
  for (let e = 0; e < 24; e++) {
    if (bmShotsFlat[sBase + e] > 0) aux[e] = 1;
    else aux[24 + e] = 1;
  }
  const mBase = sampleIdx * 8;
  const eccCls = bmMetaFlat[mBase + 1];
  const hadCls = bmMetaFlat[mBase + 2];
  if (hadCls >= 0 && hadCls < 10) {
    aux[48 + hadCls] = 1;
    aux[58 + hadCls] = 1;
  }
  if (eccCls >= 0 && eccCls < 10) {
    aux[68 + eccCls] = 1;
  }
  return aux;
}

export function packSamplesForGPU(preparedSamples, arch) {
  const N = preparedSamples.length;
  const numPlanes = preparedSamples[0].planes.length;
  const auxLen = (arch !== 'deform_2d' && preparedSamples[0].aux) ? preparedSamples[0].aux.length : 0;
  const inDim = numPlanes * 784 + auxLen;
  const wordsPerPlane = 25; // ceil(784 / 32)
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
          if (pl[i]) packed[pBase + (i >> 5)] |= (1 << (i & 31));
        }
      }
    } else {
      let bitPos = 0;
      for (let p = 0; p < numPlanes; p++) {
        const pl = samp.planes[p];
        for (let i = 0; i < 784; i++, bitPos++) {
          if (pl[i]) packed[base + (bitPos >> 5)] |= (1 << (bitPos & 31));
        }
      }
      if (auxLen > 0 && samp.aux) {
        const ax = samp.aux;
        for (let i = 0; i < auxLen; i++, bitPos++) {
          if (ax[i]) packed[base + (bitPos >> 5)] |= (1 << (bitPos & 31));
        }
      }
    }
  }
  return { packed, labels, inDim, numPlanes, auxLen, wordsPerSample };
}

function packDirtyWord0JS(signVal, ord) {
  if (!signVal || ord < 2) return 0;
  const sc = signVal > 0 ? 1 : 2;
  return ((ord & 31) | (sc << 20)) >>> 0;
}

function evalDirtyWord0JS(p) {
  const sc = (p >>> 20) & 3;
  if (sc === 0) return 0;
  const o0 = p & 31;
  const mag = o0 >= 2 ? FIB_I32[o0] : 0;
  return sc === 2 ? -mag : mag;
}

function computeDatasetFingerprint(trainPrepared, valPrepared, testPrepared) {
  const n0 = trainPrepared.length;
  const n1 = valPrepared.length;
  const n2 = testPrepared.length;
  const pl = trainPrepared[0]?.planes?.length || 1;
  const axLen = trainPrepared[0]?.aux?.length || 0;
  let h = (n0 * 2654435761 ^ n1 * 40503 ^ n2 * 131 ^ pl * 17 ^ axLen * 257) >>> 0;
  const probeCount = Math.min(8, n0);
  for (let i = 0; i < probeCount; i++) {
    const samp = trainPrepared[(i * 97) % n0];
    h = Math.imul(h ^ (samp.label + 1), 0x85ebca6b) >>> 0;
    for (let p = 0; p < samp.planes.length; p++) {
      const arr = samp.planes[p];
      h = Math.imul(h ^ (arr[200] | (arr[392] << 1) | (arr[500] << 2)), 0xc2b2ae35) >>> 0;
    }
    if (axLen > 0 && samp.aux) {
      h = Math.imul(h ^ (samp.aux[0] | (samp.aux[axLen >> 1] << 1) | (samp.aux[axLen - 1] << 2)), 0x27d4eb2d) >>> 0;
    }
  }
  return `${n0}_${n1}_${n2}_${pl}_${axLen}_${h.toString(16)}`;
}

// ============================================================================
// WGSL COMMON LIBRARY (100% PURE INTEGER i32 / u32, ZERO f32)
// ============================================================================

const PARAMS_STRUCT_WORDS = 136; // 544 bytes
const PARAMS_SLOT_BYTES = 768;   // 3 * 256-byte uniform dynamic alignment

const WGSL_COMMON = /* wgsl */ `
${WGSL_MWN_GOLDEN_ARITH}

struct Params {
  // Words 0..47 (48 words = 192 bytes)
  arch: u32,                // 0=tape_1d, 1=global_mlp, 2=deform_2d
  in_dim: u32,              // 784, 1568, or 2352
  words_per_sample: u32,    // packed u32 words per sample
  num_planes: u32,          // 1, 2, or 3

  hidden_dim: u32,          // H0 (Layer 0 width)
  top_dim: u32,             // H_{num_layers - 1} (feeds output head)
  num_layers: u32,          // 1..5 hidden layers
  max_b: u32,               // allocated batch stride in act_buf

  batch_size: u32,          // active samples in this minibatch
  batch_offset: u32,        // start index in shuffled sample order
  total_samples: u32,       // N
  coprime_step: u32,        // coprime stride for deterministic shuffle

  epoch_seed: u32,          // ep * 37
  tape1_len: u32,           // W0 cell count
  tape2_len: u32,           // W_out cell count (out_dims * top_dim)
  taps_per_ch: u32,         // 49 + 36 * extraBlocks for deform_2d

  num_tokens: u32,          // 16
  token_channels: u32,      // C = H0 / 16
  enable_kan_qkv: u32,      // 0 or 1
  kan_before_deform: u32,   // 0 or 1 (pre-deform dynamic attention)

  learn_geom: u32,          // 0 or 1
  freeze_geom: u32,         // 0 or 1
  max_disp: u32,            // maxOffsetDisp or maxCenterDisp (1..14)
  max_offset: u32,          // max valid 1D tape offset

  hidden_act: u32,          // Layer 0 activation: 0=relu_cone, 1=golden_softmax, 2=golden_sigmoid, 3=none
  attn_act: u32,            // KAN-QKV attention activation
  output_act: u32,          // Output head activation
  dirty_slots: u32,         // 2..16 Fibonacci limbs per Dirty Dorf cell

  target_margin: i32,       // F_{targetMarginOrd}
  act_tau: i32,             // F_{activationTauOrd}
  max_weight_ord: i32,      // 6..24
  relu_cap_init: i32,       // F_{reluCapOrd} (e.g., F_13 = 233)

  base_ord_l1: i32,         // Current epoch Fibonacci ordinal for L1 divisor
  base_ord_l2: i32,         // Current epoch Fibonacci ordinal for L2 divisor
  base_ord_kan: i32,        // Current epoch Fibonacci ordinal for KAN spline divisor
  base_cap_l1: i32,         // Layer 0 step cap

  base_cap_l2: i32,         // Output head step cap
  base_cap_kan: i32,        // KAN spline step cap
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

  // Words 48..63 (16 words = 64 bytes)
  off_w1: u32,
  off_b1: u32,
  off_w2: u32,
  off_b2: u32,

  off_kan: u32,             // Layer 0 KAN splines offset in w_val/w_packed/rem_buf
  off_offsets: u32,         // in w_val (initOffsets at +H0)
  off_geom: u32,            // in w_val: cx[16], cy[16], stride[16], initCx[16], initCy[16]
  off_layer_caps: u32,      // in w_val: 5 learnable Golden ReLU ceilings

  off_rem_geom: u32,        // in rem_buf
  off_rem_caps: u32,        // in rem_buf: 5 cap remainders
  off_labels: u32,          // in ds_buf
  off_golay: u32,           // in ds_buf (240 i32 as u32)

  off_dq: u32,              // in act_buf (shared KAN backprop dQ scratch)
  off_dk: u32,              // in act_buf (shared KAN backprop dK scratch)
  off_dv: u32,              // in act_buf (shared KAN backprop dV scratch)
  learn_relu_cap: u32,      // 0 or 1

  // Words 64..111 (12 x vec4<u32> = 48 words = 192 bytes, 16-byte aligned)
  mid_dims: vec4<u32>,      // [H1, H2, H3, H4]
  mid_acts: vec4<u32>,      // [act1, act2, act3, act4]
  mid_caps: vec4<u32>,      // [stepCap1, stepCap2, stepCap3, stepCap4]
  off_w_mid: vec4<u32>,     // [offW1, offW2, offW3, offW4]
  off_b_mid: vec4<u32>,     // [offB1, offB2, offB3, offB4]
  off_z_mid: vec4<u32>,     // [offZ1, offZ2, offZ3, offZ4]
  off_h_mid: vec4<u32>,     // [offH1, offH2, offH3, offH4]
  off_g_mid: vec4<u32>,     // [offG1, offG2, offG3, offG4]
  off_kan_mid: vec4<u32>,   // [offKan1, offKan2, offKan3, offKan4]
  off_hpre_mid: vec4<u32>,  // [offHPre1, offHPre2, offHPre3, offHPre4]
  off_attn_mid: vec4<u32>,  // [offAttn1, offAttn2, offAttn3, offAttn4]
  spec_mid_base: vec4<u32>, // [specMid1, specMid2, specMid3, specMid4]

  // Words 112..135 (24 words = 96 bytes)
  off_z0: u32,
  off_h0: u32,
  off_h_pre: u32,           // pre-KAN-QKV h0 saved for KAN spline backprop
  off_g0: u32,

  off_q: u32,
  off_k: u32,
  off_v: u32,
  off_attn: u32,

  off_dyn_xy: u32,          // per-sample dynamic 2D offsets [maxB * 32] (dx[16], dy[16])
  off_shot24: u32,
  off_err2: u32,
  off_missed: u32,

  off_cap_grad: u32,        // [5 * maxB] PACT ReLU cap gradient accumulator
  off_stats: u32,           // [16] telemetry counters
  eval_mode: u32,           // 0=train, 1=eval
  spec_groups_total: u32,

  spec_l1_base: u32,
  spec_kan_base: u32,
  spec_geom_base: u32,
  spec_write_ptr: u32,

  spec_samples_seen: u32,
  out_dims: u32,            // 24 (golay24) or 10 (direct10)
  out_head_mode: u32,       // 0=golay24, 1=direct10
  kan_layer_mask: u32,      // 5-bit mask: bit l = layer l runs 16-token KAN-QKV
};

@group(0) @binding(0) var<uniform> P: Params;
@group(0) @binding(1) var<storage, read> ds_buf: array<u32>;
@group(0) @binding(2) var<storage, read_write> w_packed: array<vec4<u32>>;
@group(0) @binding(3) var<storage, read_write> w_val: array<i32>;
@group(0) @binding(4) var<storage, read_write> rem_buf: array<i32>;
@group(0) @binding(5) var<storage, read_write> act_buf: array<i32>;
@group(0) @binding(6) var<storage, read_write> spec_buf: array<i32>;

var<private> FIB_TBL: array<i32, 35> = array<i32, 35>(
  0, 1, 1, 2, 3, 5, 8, 13, 21, 34, 55, 89, 144, 233, 377, 610, 987, 1597,
  2584, 4181, 6765, 10946, 17711, 28657, 46368, 75025, 121393, 196418,
  317811, 514229, 832040, 1346269, 2178309, 3524578, 5702887
);

var<private> KAN_KNOTS_X: array<i32, 9> = array<i32, 9>(
  -256, -144, -89, -34, 0, 34, 89, 144, 256
);

fn vec4_u32_at(v: vec4<u32>, idx: u32) -> u32 {
  if (idx == 0u) { return v.x; }
  if (idx == 1u) { return v.y; }
  if (idx == 2u) { return v.z; }
  return v.w;
}

fn layer_dim(l: u32) -> u32 {
  if (l == 0u) { return P.hidden_dim; }
  return vec4_u32_at(P.mid_dims, l - 1u);
}

fn layer_act_mode(l: u32) -> u32 {
  if (l == 0u) { return P.hidden_act; }
  return vec4_u32_at(P.mid_acts, l - 1u);
}

fn layer_z_off(l: u32) -> u32 {
  if (l == 0u) { return P.off_z0; }
  return vec4_u32_at(P.off_z_mid, l - 1u);
}

fn layer_h_off(l: u32) -> u32 {
  if (l == 0u) { return P.off_h0; }
  return vec4_u32_at(P.off_h_mid, l - 1u);
}

fn layer_hpre_off(l: u32) -> u32 {
  if (l == 0u) { return P.off_h_pre; }
  return vec4_u32_at(P.off_hpre_mid, l - 1u);
}

fn layer_g_off(l: u32) -> u32 {
  if (l == 0u) { return P.off_g0; }
  return vec4_u32_at(P.off_g_mid, l - 1u);
}

fn layer_kan_off(l: u32) -> u32 {
  if (l == 0u) { return P.off_kan; }
  return vec4_u32_at(P.off_kan_mid, l - 1u);
}

fn layer_attn_off(l: u32) -> u32 {
  if (l == 0u) { return P.off_attn; }
  return vec4_u32_at(P.off_attn_mid, l - 1u);
}

fn layer_spec_base(l: u32) -> u32 {
  if (l == 0u) { return P.spec_l1_base; }
  return vec4_u32_at(P.spec_mid_base, l - 1u);
}

fn layer_has_kan(l: u32) -> bool {
  return (P.kan_layer_mask & (1u << l)) != 0u;
}

fn layer_token_ch(l: u32) -> u32 {
  if (l == 0u) { return P.token_channels; }
  return max(1u, layer_dim(l) >> 4u);
}

// Monotone Lucas proximity weights for non-self Manhattan distances (dist=0 clustered non-self gets +11; a==b self stays 0)
var<private> LUCAS_PROX: array<i32, 7> = array<i32, 7>(11, 11, 7, 4, 3, 1, 0);

// Pure-integer SO(2) 2x2 Planar Pisano-RoPE table scaled by 16 (theta in -3..+3 -> index 0..6):
//   0 deg: (16, 0), +-15 deg: (15, +-4) [241~256], +-30 deg: (14, +-8) [260~256], +-45 deg: (11, +-11) [242~256]
// Keeps >=69% aligned feature correlation even at max corner-to-corner distance while encoding signed direction & chirality.
var<private> ROPE_COS16: array<i32, 7> = array<i32, 7>(11, 14, 15, 16, 15, 14, 11);
var<private> ROPE_SIN16: array<i32, 7> = array<i32, 7>(-11, -8, -4, 0, 4, 8, 11);

fn use_kan_mh_rope() -> bool {
  return (P.kan_layer_mask & 256u) != 0u;
}

// Channel partition [c0, c1) for head in 0..3 covering 100% of C channels even if C % 4 != 0
fn kan_head_c0(head: u32, C: u32) -> u32 {
  return (head * C) >> 2u;
}

fn kan_head_c1(head: u32, C: u32) -> u32 {
  return ((head + 1u) * C) >> 2u;
}

fn kan_head_of_c(c: u32, C: u32) -> u32 {
  if (c < kan_head_c1(0u, C)) { return 0u; }
  if (c < kan_head_c1(1u, C)) { return 1u; }
  if (c < kan_head_c1(2u, C)) { return 2u; }
  return 3u;
}

// Branchless O(1) bit-exact rounded division by 7 clamped to [-3..+3] (strictly odd-symmetric)
fn kan_div7_round3(d_px: i32) -> i32 {
  let a = abs(d_px);
  let mag = select(0, select(1, select(2, 3, a >= 18), a >= 11), a >= 4);
  return select(-mag, mag, d_px >= 0);
}

// Branchless O(1) bit-exact rounded division by 5 clamped to [-3..+3] (strictly odd-symmetric)
fn kan_div5_round3(d_px: i32) -> i32 {
  let a = abs(d_px);
  let mag = select(0, select(1, select(2, 3, a >= 13), a >= 8), a >= 3);
  return select(-mag, mag, d_px >= 0);
}

// Relative 2D token displacement vec4(dx_grid, dy_grid, dx_pisano5, dy_pisano7).
// Strictly odd-symmetric: d(b, a) == -d(a, b) for exact forward/backward Pisano-RoPE adjoint.
fn kan_tok_dx_dy(a: u32, b: u32) -> vec4<i32> {
  if (P.arch == 2u) {
    let dx_px = w_val[P.off_geom + a] - w_val[P.off_geom + b];
    let dy_px = w_val[P.off_geom + 16u + a] - w_val[P.off_geom + 16u + b];
    let dx_g = kan_div7_round3(dx_px);
    let dy_g = kan_div7_round3(dy_px);
    let dx_p5 = kan_div5_round3(dx_px);
    return vec4<i32>(dx_g, dy_g, dx_p5, dy_g);
  }
  let dx = i32(a & 3u) - i32(b & 3u);
  let dy = i32(a >> 2u) - i32(b >> 2u);
  return vec4<i32>(dx, dy, dx, dy);
}

// Planar Pisano-RoPE angle index in 0..6 (representing theta in -3..+3) for head in 0..3:
//   Head 0: theta = 0 (aligned foveal content + neighbor Lucas loop-closure bias)
//   Head 1: theta = dx_p5 (horizontal Pisano-5 planar RoPE)
//   Head 2: theta = dy_p7 (vertical Pisano-7 planar RoPE)
//   Head 3: theta = +-2 (+-30 deg) by sgn(dx * dy) ('\' vs '/' chirality, axis=0)
fn kan_head_rope_idx(head: u32, d: vec4<i32>) -> u32 {
  if (head == 1u) { return u32(clamp(d.z, -3, 3) + 3); }
  if (head == 2u) { return u32(clamp(d.w, -3, 3) + 3); }
  if (head == 3u) {
    let prod = d.x * d.y;
    if (prod > 0) { return 5u; }
    if (prod < 0) { return 1u; }
    return 3u;
  }
  return 3u;
}

// Non-self-collapsing Lucas directional / foveal proximity bias for head in 0..3
fn kan_head_pos_bias(head: u32, a: u32, b: u32, d: vec4<i32>) -> i32 {
  if (a == b) { return 0; }
  if (head == 0u) {
    // Head 0: Foveal Loop-Closure favoring 1-hop / clustered junctions (+11, +11, +7, +4, +3, +1, 0)
    return LUCAS_PROX[min(6u, u32(abs(d.x) + abs(d.y)))];
  }
  if (head == 1u) {
    // Head 1: Horizontal bar corridor (same row dy==0 across non-self horizontal dx)
    return select(0, 7, d.y == 0);
  }
  if (head == 2u) {
    // Head 2: Vertical stem corridor (same column dx==0 across non-self vertical dy)
    return select(0, 7, d.x == 0);
  }
  // Head 3: Global diagonal / long-range cross-token bias
  return select(0, 4, d.x != 0 && d.y != 0);
}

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

// Exact Fibonacci Sigmoid knots floor((F_{10+k} << 8) / (F_{10+k} + F_{10-k})) for k = -8..+8
var<private> GOLDEN_SIG_KNOTS: array<i32, 17> = array<i32, 17>(
  0, 0, 0, 2, 5, 13, 32, 70, 128, 185, 223, 242, 250, 253, 255, 255, 255
);

// Smooth piecewise-linear pure-integer Fibonacci Sigmoid in [0..255] via Golden gExp + gDiv + gMul
fn golden_sigmoid_256(x: i32, tau: i32) -> i32 {
  let t = max(2, tau);
  let x_clamped = clamp(x, -(t << 3u), t << 3u);
  let qr = mwn_golden_divrem_i32(x_clamped, t);
  var k = qr.x;
  var r = qr.y;
  if (r < 0) {
    k -= 1;
    r += t;
  }
  k = clamp(k, -8, 7);
  let y0 = GOLDEN_SIG_KNOTS[u32(8 + k)];
  let y1 = GOLDEN_SIG_KNOTS[u32(9 + k)];
  return clamp(y0 + mwn_golden_div_i32(mwn_golden_mul_lucas_i32(y1 - y0, r), t), 0, 255);
}

// Smooth pure-integer Base-Phi exponential decay in [1..987] via Golden gExp + gDiv + gMul
fn golden_exp_decay(diff_nonneg: i32, tau: i32) -> i32 {
  let t = max(2, tau);
  let d = clamp(diff_nonneg, 0, mwn_golden_mul_lucas_i32(t, 14));
  let qr = mwn_golden_divrem_u32(u32(d), u32(t));
  let k = min(qr.x, 13u);
  let r = select(qr.y, u32(t), qr.x > 13u);
  let f0 = i32(mwn_golden_gexp_u32(14u - k));
  let f1 = i32(mwn_golden_gexp_u32(13u - k));
  return max(1, f0 - i32(mwn_golden_div_u32(mwn_golden_mul_lucas_u32(u32(f0 - f1), r), u32(t))));
}

// Multi-word vec4<u32> Dirty Dorf cell helpers (up to 16 Fibonacci limbs per cell)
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
    loop {
      if (fv > rem || slot >= slots) { break; }
      set_slot(&c, slot, u32(k));
      rem -= fv;
      slot++;
      break;
    }
  }
  return finalize_dirty_cell(c, sign_val, slots);
}

// Generalized Matrix-Grammar Dirty Dorf cell reshape (2..16 limbs, max_ord F_6..F_24)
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
    // 1. Direct Golden-factor derivative up-shift: F_{r+1} - F_r = F_{r-1}
    let ideal_leaf = u32(step_ord + 1);
    for (var j: u32 = 0u; j < slots; j++) {
      let oj = get_slot(c, j);
      if (oj == ideal_leaf && i32(oj) + 1 <= m_ord) {
        set_slot(&c, j, oj + 1u);
        return finalize_dirty_cell(c, s, slots);
      }
    }
    // 2. Subduct G_n -> [n-1, n-2] to expose finer leaf if free slot exists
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
      // 3. Direct dirty insert into free slot
      for (var j: u32 = 0u; j < slots; j++) {
        if (get_slot(c, j) == 0u) {
          set_slot(&c, j, u32(step_ord));
          return finalize_dirty_cell(c, s, slots);
        }
      }
    }
    // 4. Superduct a consecutive pair [r, r+1] -> r+2 to free a slot while preserving dirty leaves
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
    // 5. Fallback bounded magnitude repack
    let cur_mag = abs(eval_dirty_cell(cell_in, slots));
    let next_mag = cur_mag + FIB_TBL[u32(step_ord)];
    return pack_dirty_magnitude(s, next_mag, m_ord, slots);
  } else {
    // Opposite polarity: down-shift or cancel exact leaf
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

fn eval_kan_spline_at(kan_base: u32, C: u32, role: u32, ch: u32, u_in: i32) -> i32 {
  let base = kan_base + (role * C + ch) * 9u;
  let u = clamp(u_in, -256, 256);
  var k: u32 = 0u;
  for (var j: u32 = 0u; j < 7u; j++) {
    if (u > KAN_KNOTS_X[j + 1u]) { k = j + 1u; }
  }
  let x0 = KAN_KNOTS_X[k];
  let x1 = KAN_KNOTS_X[k + 1u];
  let span = max(1, x1 - x0);
  let alpha = mwn_golden_div_i32((u - x0) << 8u, span);
  let y0 = w_val[base + k];
  let y1 = w_val[base + k + 1u];
  return y0 + (mwn_golden_mul_lucas_i32(y1 - y0, alpha) >> 8u);
}

fn eval_kan_slope256_at(kan_base: u32, C: u32, role: u32, ch: u32, u_in: i32) -> i32 {
  let base = kan_base + (role * C + ch) * 9u;
  let u = clamp(u_in, -256, 256);
  var k: u32 = 0u;
  for (var j: u32 = 0u; j < 7u; j++) {
    if (u > KAN_KNOTS_X[j + 1u]) { k = j + 1u; }
  }
  let span = max(1, KAN_KNOTS_X[k + 1u] - KAN_KNOTS_X[k]);
  let dy = w_val[base + k + 1u] - w_val[base + k];
  return mwn_golden_div_i32(dy << 8u, span);
}

fn eval_kan_spline(role: u32, ch: u32, u_in: i32) -> i32 {
  return eval_kan_spline_at(P.off_kan, P.token_channels, role, ch, u_in);
}

fn eval_kan_slope256(role: u32, ch: u32, u_in: i32) -> i32 {
  return eval_kan_slope256_at(P.off_kan, P.token_channels, role, ch, u_in);
}

// Computes one 16-entry attention row (head, token a) into act_buf[layer_attn_off(l) + s*1024 + head*256 + a*16].
// When use_mh == true, all 64 workgroup threads execute 4 independent heads simultaneously (0 idle threads):
//   Head 0: Foveal Loop-Closure (aligned dot + radial Lucas proximity L_{6 - |dx| - |dy|})
//   Head 1: Horizontal Pisano-5 Planar RoPE (SO(2) rotation by dx_p5 + horizontal row Lucas corridor)
//   Head 2: Vertical Pisano-7 Planar RoPE   (SO(2) rotation by dy_p7 + vertical column Lucas corridor)
//   Head 3: Global Saddle / Chirality RoPE  (SO(2) chiral rotation by clamp(dx * dy, -2, 2))
fn kan_compute_attn_row(
  l: u32,
  s: u32,
  C: u32,
  q_base: u32,
  k_base: u32,
  head: u32,
  a: u32,
  use_mh: bool
) {
  let c0 = select(0u, kan_head_c0(head, C), use_mh);
  let c1 = select(C, kan_head_c1(head, C), use_mh);
  let c_h = max(1u, c1 - c0);
  let a_off = a * C + c0;
  let score_sh = select(8u, 6u, use_mh);

  var sc: array<i32, 16>;
  var s_max: i32 = -2147483647;
  for (var b: u32 = 0u; b < 16u; b++) {
    let b_off = b * C + c0;
    var dot: i32 = 0;
    var bias: i32 = 0;
    if (!use_mh || head == 0u) {
      for (var c_sub: u32 = 0u; c_sub < c_h; c_sub++) {
        dot += act_buf[q_base + a_off + c_sub] * act_buf[k_base + b_off + c_sub];
      }
      if (use_mh) {
        let d = kan_tok_dx_dy(a, b);
        bias = kan_head_pos_bias(0u, a, b, d);
      }
    } else {
      let d = kan_tok_dx_dy(a, b);
      let r_idx = kan_head_rope_idx(head, d);
      let cs = ROPE_COS16[r_idx];
      let sn = ROPE_SIN16[r_idx];
      for (var p: u32 = 0u; p + 1u < c_h; p += 2u) {
        let q0 = act_buf[q_base + a_off + p];
        let q1 = act_buf[q_base + a_off + p + 1u];
        let k0 = act_buf[k_base + b_off + p];
        let k1 = act_buf[k_base + b_off + p + 1u];
        let rk0 = (cs * k0 + sn * k1) >> 4u;
        let rk1 = (-sn * k0 + cs * k1) >> 4u;
        dot += q0 * rk0 + q1 * rk1;
      }
      if ((c_h & 1u) != 0u) {
        let last = c_h - 1u;
        dot += act_buf[q_base + a_off + last] * act_buf[k_base + b_off + last];
      }
      bias = kan_head_pos_bias(head, a, b, d);
    }
    let val = clamp((dot >> score_sh) + bias, -4096, 4096);
    sc[b] = val;
    if (val > s_max) { s_max = val; }
  }

  var w_arr: array<i32, 16>;
  var z_sum: i32 = 0;
  let tau_a = max(2, P.act_tau);
  for (var b: u32 = 0u; b < 16u; b++) {
    var wb: i32 = 0;
    if (P.attn_act == 1u) { wb = golden_exp_decay(s_max - sc[b], tau_a); }
    else if (P.attn_act == 2u) { wb = golden_sigmoid_256(sc[b], tau_a); }
    else { wb = max(0, sc[b]); }
    w_arr[b] = wb;
    z_sum += wb;
  }

  let attn_base = layer_attn_off(l) + s * 1024u + head * 256u + a * 16u;
  if (z_sum <= 0) {
    for (var b: u32 = 0u; b < 16u; b++) {
      act_buf[attn_base + b] = select(0, 256, b == a);
    }
  } else {
    for (var b: u32 = 0u; b < 16u; b++) {
      act_buf[attn_base + b] = mwn_golden_div_i32(w_arr[b] << 8u, z_sum);
    }
  }
}

fn sample_index(s: u32) -> u32 {
  if (P.eval_mode != 0u) { return P.batch_offset + s; }
  let k = P.batch_offset + s;
  return mwn_golden_mod_u32(mwn_golden_mul_lucas_u32(k, P.coprime_step) + P.epoch_seed, P.total_samples);
}

fn read_sample_bit(samp_idx: u32, bit_idx: u32) -> i32 {
  let w = ds_buf[samp_idx * P.words_per_sample + (bit_idx >> 5u)];
  return i32((w >> (bit_idx & 31u)) & 1u);
}

fn read_plane_bit(samp_idx: u32, plane: u32, pix: u32) -> i32 {
  let w = ds_buf[samp_idx * P.words_per_sample + plane * 25u + (pix >> 5u)];
  return i32((w >> (pix & 31u)) & 1u);
}

const SPEC_STRIDE: u32 = 42u;

// Fibonacci sqrt-batch scaling keeps gradient SNR and update sparsity stable from B=32 up to B=2048
fn batch_div_scale() -> i32 {
  if (P.batch_size >= 1536u) { return 8; }
  if (P.batch_size >= 768u) { return 5; }
  if (P.batch_size >= 384u) { return 3; }
  if (P.batch_size >= 192u) { return 2; }
  return 1;
}

fn spec_div(g: u32, base_ord: i32, use_standalone: bool) -> i32 {
  let bs = batch_div_scale();
  if (P.enable_fwht == 0u) { return fib_at(base_ord) * bs; }
  let base = g * SPEC_STRIDE;
  if (use_standalone) { return fib_at(spec_buf[base + 33u]) * bs; }
  let ord = clamp(base_ord + spec_buf[base + 32u], 10, 33);
  return fib_at(ord) * bs;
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

// ============================================================================
// PASS 0: OPTIONAL PRE-DEFORM KAN-QKV DYNAMIC OFFSET ATTENTION (deform_2d)
// ============================================================================

const WGSL_PASS0_PRE_KAN = /* wgsl */ `
${WGSL_COMMON}

var<workgroup> wg_feat: array<i32, 64>; // 16 tokens x 4 quadrant summaries
var<workgroup> wg_q0: array<i32, 64>;
var<workgroup> wg_k0: array<i32, 64>;

@compute @workgroup_size(64)
fn main(
  @builtin(workgroup_id) wid: vec3<u32>,
  @builtin(local_invocation_id) lid: vec3<u32>
) {
  let s = wid.x;
  let tid = lid.x;
  if (s >= P.batch_size || P.arch != 2u || P.kan_before_deform == 0u) { return; }

  let samp_idx = sample_index(s);
  let t = tid >> 2u;       // token 0..15
  let qd = tid & 3u;       // quadrant 0..3
  let cx = w_val[P.off_geom + t];
  let cy = w_val[P.off_geom + 16u + t];
  let qx0 = select(-3, 0, (qd & 1u) != 0u);
  let qy0 = select(-3, 0, (qd & 2u) != 0u);
  var cnt: i32 = 0;
  for (var dy: i32 = 0; dy < 4; dy++) {
    let y = cy + qy0 + dy;
    for (var dx: i32 = 0; dx < 4; dx++) {
      let x = cx + qx0 + dx;
      if (x >= 0 && x < 28 && y >= 0 && y < 28) {
        cnt += read_plane_bit(samp_idx, 0u, u32(y * 28 + x));
      }
    }
  }
  let u = (cnt << 4u) - 64; // [-64..192]
  wg_feat[tid] = u;
  let ch = qd % P.token_channels;
  wg_q0[tid] = eval_kan_spline(0u, ch, u);
  wg_k0[tid] = eval_kan_spline(1u, ch, u);
  workgroupBarrier();

  if (tid < 16u) {
    let a = tid;
    let a_cx = w_val[P.off_geom + a];
    let a_cy = w_val[P.off_geom + 16u + a];
    var sc: array<i32, 16>;
    var s_max: i32 = -2147483647;
    for (var b: u32 = 0u; b < 16u; b++) {
      var dot: i32 = 0;
      for (var q: u32 = 0u; q < 4u; q++) {
        dot += wg_q0[a * 4u + q] * wg_k0[b * 4u + q];
      }
      let v = dot >> 5u;
      sc[b] = v;
      if (v > s_max) { s_max = v; }
    }
    var z_sum: i32 = 0;
    var acc_dx: i32 = 0;
    var acc_dy: i32 = 0;
    let tau_a = max(2, P.act_tau);
    for (var b: u32 = 0u; b < 16u; b++) {
      var wb: i32 = 0;
      if (P.attn_act == 1u) { wb = golden_exp_decay(s_max - sc[b], tau_a); }
      else if (P.attn_act == 2u) { wb = golden_sigmoid_256(sc[b], tau_a); }
      else { wb = max(0, sc[b]); }
      z_sum += wb;
      acc_dx += wb * (w_val[P.off_geom + b] - a_cx);
      acc_dy += wb * (w_val[P.off_geom + 16u + b] - a_cy);
    }
    let dyn_base = P.off_dyn_xy + s * 32u;
    if (z_sum > 0) {
      act_buf[dyn_base + a] = clamp(mwn_golden_div_i32(acc_dx, z_sum) >> 1u, -4, 4);
      act_buf[dyn_base + 16u + a] = clamp(mwn_golden_div_i32(acc_dy, z_sum) >> 1u, -4, 4);
    } else {
      act_buf[dyn_base + a] = 0;
      act_buf[dyn_base + 16u + a] = 0;
    }
  }
}
`;

// ============================================================================
// PASS 1: LAYER 0 FORWARD PROJECTION (tape_1d / global_mlp / deform_2d)
// ============================================================================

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
    let t = h / P.token_channels;
    var cx_t = w_val[P.off_geom + t];
    var cy_t = w_val[P.off_geom + 16u + t];
    if (P.kan_before_deform != 0u) {
      let dyn_base = P.off_dyn_xy + s * 32u;
      cx_t = clamp(cx_t + act_buf[dyn_base + t], 2, 25);
      cy_t = clamp(cy_t + act_buf[dyn_base + 16u + t], 2, 25);
    }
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

  let z = mwn_golden_div_i32(acc << 4u, norm_div);
  act_buf[P.off_z0 + s * P.hidden_dim + h] = z;
}
`;

// ============================================================================
// PASS 2: LAYER 0 ACTIVATION (RELU / G-SOFTMAX / G-SIGMOID / NONE) + KAN-QKV_0
// ============================================================================

const WGSL_PASS2_ACT_ATTN = /* wgsl */ `
${WGSL_COMMON}

var<workgroup> wg_vals: array<i32, 1024>;
var<workgroup> wg_aux: array<i32, 1024>;
var<workgroup> wg_reduce: array<i32, 64>;

@compute @workgroup_size(64)
fn main(
  @builtin(workgroup_id) wid: vec3<u32>,
  @builtin(local_invocation_id) lid: vec3<u32>
) {
  let s = wid.x;
  let tid = lid.x;
  if (s >= P.batch_size) { return; }

  let H = P.hidden_dim;
  let z_base = P.off_z0 + s * H;
  let h_base = P.off_h0 + s * H;
  let h_pre_base = P.off_h_pre + s * H;
  let cap0 = max(21, w_val[P.off_layer_caps]);

  for (var h = tid; h < H; h += 64u) {
    wg_vals[h] = act_buf[z_base + h];
  }
  workgroupBarrier();

  if (P.hidden_act == 1u) {
    var lmax: i32 = -2147483647;
    var lmin: i32 = 2147483647;
    for (var h = tid; h < H; h += 64u) {
      let v = wg_vals[h];
      lmax = max(lmax, v);
      lmin = min(lmin, v);
    }
    wg_reduce[tid] = lmax;
    workgroupBarrier();
    for (var stride = 32u; stride > 0u; stride >>= 1u) {
      if (tid < stride) { wg_reduce[tid] = max(wg_reduce[tid], wg_reduce[tid + stride]); }
      workgroupBarrier();
    }
    let z_max = wg_reduce[0];
    workgroupBarrier();
    wg_reduce[tid] = lmin;
    workgroupBarrier();
    for (var stride = 32u; stride > 0u; stride >>= 1u) {
      if (tid < stride) { wg_reduce[tid] = min(wg_reduce[tid], wg_reduce[tid + stride]); }
      workgroupBarrier();
    }
    let z_min = wg_reduce[0];
    workgroupBarrier();
    let tau_sm = clamp((z_max - z_min) >> 3u, 2, max(4, P.act_tau));
    var lsum: i32 = 0;
    for (var h = tid; h < H; h += 64u) {
      let w = golden_exp_decay(z_max - wg_vals[h], tau_sm);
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
    workgroupBarrier();
    let scale = 256 * clamp(i32(H) >> 3u, 8, 64);
    let unif_base = mwn_golden_div_i32(scale, max(1, i32(H)));
    for (var h = tid; h < H; h += 64u) {
      let act = clamp(mwn_golden_div_i32(mwn_golden_mul_lucas_i32(wg_aux[h], scale), w_sum), 0, 256) - unif_base;
      wg_aux[h] = act;
      act_buf[h_base + h] = act;
      act_buf[h_pre_base + h] = act;
    }
  } else if (P.hidden_act == 2u) {
    let tau_s = max(4, P.act_tau);
    for (var h = tid; h < H; h += 64u) {
      let act = golden_sigmoid_256(wg_vals[h], tau_s) - 128;
      wg_aux[h] = act;
      act_buf[h_base + h] = act;
      act_buf[h_pre_base + h] = act;
    }
  } else if (P.hidden_act == 3u) {
    // None (Linear): signed pass-through preserving full [-cap0..+cap0] dynamic range for KAN-QKV
    for (var h = tid; h < H; h += 64u) {
      let act = clamp(wg_vals[h], -cap0, cap0);
      wg_aux[h] = act;
      act_buf[h_base + h] = act;
      act_buf[h_pre_base + h] = act;
    }
  } else {
    for (var h = tid; h < H; h += 64u) {
      let act = clamp(wg_vals[h], 0, cap0);
      wg_aux[h] = act;
      act_buf[h_base + h] = act;
      act_buf[h_pre_base + h] = act;
    }
  }
  workgroupBarrier();

  if (layer_has_kan(0u) && P.num_tokens == 16u && P.token_channels >= 1u) {
    let C = P.token_channels;
    let kan_base = layer_kan_off(0u);
    let q_base = P.off_q + s * H;
    let k_base = P.off_k + s * H;
    let v_base = P.off_v + s * H;
    for (var h = tid; h < H; h += 64u) {
      let c = h % C;
      let u = wg_aux[h];
      act_buf[q_base + h] = eval_kan_spline_at(kan_base, C, 0u, c, u);
      act_buf[k_base + h] = eval_kan_spline_at(kan_base, C, 1u, c, u);
      act_buf[v_base + h] = eval_kan_spline_at(kan_base, C, 2u, c, u);
    }
    workgroupBarrier();

    let use_mh = use_kan_mh_rope() && C >= 4u;
    if (use_mh) {
      kan_compute_attn_row(0u, s, C, q_base, k_base, tid >> 4u, tid & 15u, true);
    } else if (tid < 16u) {
      kan_compute_attn_row(0u, s, C, q_base, k_base, 0u, tid, false);
    }
    workgroupBarrier();

    let mix_sh = select(10u, 9u, P.hidden_act == 3u);
    for (var h = tid; h < H; h += 64u) {
      let a = h / C;
      let c = h % C;
      let head = select(0u, kan_head_of_c(c, C), use_mh);
      let attn_base = layer_attn_off(0u) + s * 1024u + head * 256u + a * 16u;
      var mix: i32 = 0;
      for (var b: u32 = 0u; b < 16u; b++) {
        mix += act_buf[attn_base + b] * act_buf[v_base + b * C + c];
      }
      act_buf[h_base + h] = clamp(wg_aux[h] + (mix >> mix_sh), -cap0, cap0);
    }
  }
}
`;

// ============================================================================
// GENERIC MULTI-LAYER DENSE + INTER-LAYER KAN-QKV MODULE (LAYERS 1..4)
// ============================================================================

const WGSL_DENSE_MID = /* wgsl */ `
${WGSL_COMMON}

var<workgroup> wg_vals: array<i32, 1024>;
var<workgroup> wg_aux: array<i32, 1024>;
var<workgroup> wg_reduce: array<i32, 64>;
var<workgroup> wg_red2: array<i32, 64>;
var<workgroup> wg_missed: i32;

fn run_dense_fwd(l: u32, wid: vec3<u32>, lid: vec3<u32>) {
  let s = wid.x;
  let tid = lid.x;
  if (s >= P.batch_size || l >= P.num_layers) { return; }

  let H_in = layer_dim(l - 1u);
  let H_out = layer_dim(l);
  let h_in_base = layer_h_off(l - 1u) + s * H_in;
  let z_out_base = layer_z_off(l) + s * H_out;
  let h_out_base = layer_h_off(l) + s * H_out;
  let h_pre_base = layer_hpre_off(l) + s * H_out;
  let w_off0 = vec4_u32_at(P.off_w_mid, l - 1u);
  let b_off0 = vec4_u32_at(P.off_b_mid, l - 1u);
  let act_m = layer_act_mode(l);
  let cap_l = max(21, w_val[P.off_layer_caps + l]);
  let has_kan = layer_has_kan(l);
  let base_sh = select(select(5u, 4u, H_in <= 112u), 6u, H_in > 256u);
  // Dense signed linear upstream (act==3) has ~7x more active inputs than sparse ReLU; shift +2 keeps unit variance
  let shift_l = base_sh + select(0u, 2u, layer_act_mode(l - 1u) == 3u);

  for (var i = tid; i < H_in; i += 64u) {
    wg_aux[i] = act_buf[h_in_base + i];
  }
  workgroupBarrier();

  for (var j = tid; j < H_out; j += 64u) {
    var acc: i32 = w_val[b_off0 + j] << shift_l;
    let w_row = w_off0 + j * H_in;
    for (var i: u32 = 0u; i < H_in; i++) {
      let ai = wg_aux[i];
      if (ai != 0) { acc += ai * w_val[w_row + i]; }
    }
    let z = acc >> shift_l;
    act_buf[z_out_base + j] = z;
    wg_vals[j] = z;
  }
  workgroupBarrier();

  if (act_m == 1u) {
    var lmax: i32 = -2147483647;
    var lmin: i32 = 2147483647;
    for (var j = tid; j < H_out; j += 64u) {
      let v = wg_vals[j];
      lmax = max(lmax, v);
      lmin = min(lmin, v);
    }
    wg_reduce[tid] = lmax;
    workgroupBarrier();
    for (var stride = 32u; stride > 0u; stride >>= 1u) {
      if (tid < stride) { wg_reduce[tid] = max(wg_reduce[tid], wg_reduce[tid + stride]); }
      workgroupBarrier();
    }
    let z_max = wg_reduce[0];
    workgroupBarrier();
    wg_reduce[tid] = lmin;
    workgroupBarrier();
    for (var stride = 32u; stride > 0u; stride >>= 1u) {
      if (tid < stride) { wg_reduce[tid] = min(wg_reduce[tid], wg_reduce[tid + stride]); }
      workgroupBarrier();
    }
    let z_min = wg_reduce[0];
    workgroupBarrier();
    let tau_sm = clamp((z_max - z_min) >> 3u, 2, max(4, P.act_tau));
    var lsum: i32 = 0;
    for (var j = tid; j < H_out; j += 64u) {
      let w = golden_exp_decay(z_max - wg_vals[j], tau_sm);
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
    workgroupBarrier();
    let scale = 256 * clamp(i32(H_out) >> 3u, 8, 64);
    let unif_base = mwn_golden_div_i32(scale, max(1, i32(H_out)));
    for (var j = tid; j < H_out; j += 64u) {
      let act = clamp(mwn_golden_div_i32(mwn_golden_mul_lucas_i32(wg_aux[j], scale), w_sum), 0, 256) - unif_base;
      wg_aux[j] = act;
      act_buf[h_out_base + j] = act;
      if (has_kan) { act_buf[h_pre_base + j] = act; }
    }
  } else if (act_m == 2u) {
    let tau_s = max(4, P.act_tau);
    for (var j = tid; j < H_out; j += 64u) {
      let act = golden_sigmoid_256(wg_vals[j], tau_s) - 128;
      wg_aux[j] = act;
      act_buf[h_out_base + j] = act;
      if (has_kan) { act_buf[h_pre_base + j] = act; }
    }
  } else if (act_m == 3u) {
    // None (Linear): signed pass-through feeding symmetric KAN-QKV splines
    for (var j = tid; j < H_out; j += 64u) {
      let act = clamp(wg_vals[j], -cap_l, cap_l);
      wg_aux[j] = act;
      act_buf[h_out_base + j] = act;
      if (has_kan) { act_buf[h_pre_base + j] = act; }
    }
  } else {
    for (var j = tid; j < H_out; j += 64u) {
      let act = clamp(wg_vals[j], 0, cap_l);
      wg_aux[j] = act;
      act_buf[h_out_base + j] = act;
      if (has_kan) { act_buf[h_pre_base + j] = act; }
    }
  }
  workgroupBarrier();

  // Optional Inter-Layer 16-Token 9-Knot KAN-QKV Self-Attention at layer l
  if (has_kan && P.num_tokens == 16u) {
    let C = layer_token_ch(l);
    let kan_base = layer_kan_off(l);
    let q_base = P.off_q + s * H_out;
    let k_base = P.off_k + s * H_out;
    let v_base = P.off_v + s * H_out;
    for (var j = tid; j < H_out; j += 64u) {
      let c = j % C;
      let u = wg_aux[j];
      act_buf[q_base + j] = eval_kan_spline_at(kan_base, C, 0u, c, u);
      act_buf[k_base + j] = eval_kan_spline_at(kan_base, C, 1u, c, u);
      act_buf[v_base + j] = eval_kan_spline_at(kan_base, C, 2u, c, u);
    }
    workgroupBarrier();

    let use_mh = use_kan_mh_rope() && C >= 4u;
    if (use_mh) {
      kan_compute_attn_row(l, s, C, q_base, k_base, tid >> 4u, tid & 15u, true);
    } else if (tid < 16u) {
      kan_compute_attn_row(l, s, C, q_base, k_base, 0u, tid, false);
    }
    workgroupBarrier();

    let mix_sh = select(10u, 9u, act_m == 3u);
    for (var j = tid; j < H_out; j += 64u) {
      let a = j / C;
      let c = j % C;
      let head = select(0u, kan_head_of_c(c, C), use_mh);
      let attn_base = layer_attn_off(l) + s * 1024u + head * 256u + a * 16u;
      var mix: i32 = 0;
      for (var b: u32 = 0u; b < 16u; b++) {
        mix += act_buf[attn_base + b] * act_buf[v_base + b * C + c];
      }
      act_buf[h_out_base + j] = clamp(wg_aux[j] + (mix >> mix_sh), -cap_l, cap_l);
    }
  }
}

fn run_dense_bwd(l: u32, wid: vec3<u32>, lid: vec3<u32>) {
  let s = wid.x;
  let tid = lid.x;
  if (s >= P.batch_size || l >= P.num_layers || P.eval_mode != 0u) { return; }

  let H_in = layer_dim(l - 1u);
  let H_out = layer_dim(l);
  let z_out_base = layer_z_off(l) + s * H_out;
  let h_ref_base = select(layer_h_off(l), layer_hpre_off(l), layer_has_kan(l)) + s * H_out;
  let g_out_base = layer_g_off(l) + s * H_out;
  let g_in_base = layer_g_off(l - 1u) + s * H_in;
  let w_off0 = vec4_u32_at(P.off_w_mid, l - 1u);
  let act_m = layer_act_mode(l);
  let cap_l = max(21, w_val[P.off_layer_caps + l]);
  let base_sh = select(select(5u, 4u, H_out <= 112u), 6u, H_out > 256u);
  let shift_l = base_sh + select(0u, 2u, act_m == 3u);

  if (tid == 0u) { wg_missed = act_buf[P.off_missed + s]; }
  let missed_u = workgroupUniformLoad(&wg_missed);
  if (missed_u == 0) {
    for (var i = tid; i < H_in; i += 64u) { act_buf[g_in_base + i] = 0; }
    if (tid == 0u) { act_buf[P.off_cap_grad + l * P.max_b + s] = 0; }
    return;
  }

  for (var j = tid; j < H_out; j += 64u) {
    wg_vals[j] = act_buf[g_out_base + j];
  }
  workgroupBarrier();

  let unif = mwn_golden_div_i32(256 * clamp(i32(H_out) >> 3u, 8, 64), max(1, i32(H_out)));
  var avg_g: i32 = 0;
  if (act_m == 1u) {
    var lnum: i32 = 0;
    var lden: i32 = 0;
    for (var j = tid; j < H_out; j += 64u) {
      let y = clamp(act_buf[h_ref_base + j] + unif, 0, 256);
      lnum += y * (wg_vals[j] >> 2u);
      lden += y;
    }
    wg_reduce[tid] = lnum;
    wg_red2[tid] = lden;
    workgroupBarrier();
    for (var stride = 32u; stride > 0u; stride >>= 1u) {
      if (tid < stride) {
        wg_reduce[tid] += wg_reduce[tid + stride];
        wg_red2[tid] += wg_red2[tid + stride];
      }
      workgroupBarrier();
    }
    avg_g = mwn_golden_div_i32(wg_reduce[0], max(1, wg_red2[0])) << 2u;
    workgroupBarrier();
  }

  var l_cap_g: i32 = 0;
  for (var j = tid; j < H_out; j += 64u) {
    var g = wg_vals[j];
    if (act_m == 1u) {
      let y = clamp(act_buf[h_ref_base + j] + unif, 0, 256);
      g = ((g - avg_g) * max(16, y)) >> 5u;
    } else if (act_m == 2u) {
      let y_raw = clamp(act_buf[h_ref_base + j] + 128, 0, 256);
      let dv = max(12, (y_raw * (256 - y_raw)) >> 8u);
      g = (g * dv) >> 6u;
    } else if (act_m == 3u) {
      // None (Linear): one-sided anti-saturation guard allows recovery while blocking outward overflow
      let z = act_buf[z_out_base + j];
      if ((z >= cap_l && g > 0) || (z <= -cap_l && g < 0)) { g = 0; }
    } else {
      let z = act_buf[z_out_base + j];
      if (z >= cap_l) {
        l_cap_g += g >> 3u;
        g = 0;
      } else if (z <= 0) {
        g = 0;
      }
    }
    wg_aux[j] = g;
    act_buf[g_out_base + j] = g;
  }
  if (P.learn_relu_cap != 0u && act_m == 0u) {
    wg_reduce[tid] = l_cap_g;
    workgroupBarrier();
    for (var stride = 32u; stride > 0u; stride >>= 1u) {
      if (tid < stride) { wg_reduce[tid] += wg_reduce[tid + stride]; }
      workgroupBarrier();
    }
    if (tid == 0u) { act_buf[P.off_cap_grad + l * P.max_b + s] = wg_reduce[0]; }
  }
  workgroupBarrier();

  for (var i = tid; i < H_in; i += 64u) {
    var acc: i32 = 0;
    for (var j: u32 = 0u; j < H_out; j++) {
      let gj = wg_aux[j];
      if (gj != 0) { acc += gj * w_val[w_off0 + j * H_in + i]; }
    }
    act_buf[g_in_base + i] = clamp(acc >> shift_l, -8192, 8192);
  }
}

fn run_dense_upd(l: u32, gid: vec3<u32>) {
  if (l >= P.num_layers) { return; }
  let H_in = layer_dim(l - 1u);
  let H_out = layer_dim(l);
  let idx = gid.x;
  if (idx >= H_in * H_out) { return; }

  let j = idx / H_in;
  let i = idx % H_in;
  let h_in_off0 = layer_h_off(l - 1u);
  let g_out_off0 = layer_g_off(l);
  let upd_sh = select(5u, 6u, H_in > 256u) + select(0u, 2u, layer_act_mode(l - 1u) == 3u);
  var acc: i32 = 0;
  for (var s: u32 = 0u; s < P.batch_size; s++) {
    if (act_buf[P.off_missed + s] == 0) { continue; }
    let gj = act_buf[g_out_off0 + s * H_out + j];
    if (gj != 0) {
      let ai = act_buf[h_in_off0 + s * H_in + i];
      if (ai != 0) { acc += (gj * ai) >> upd_sh; }
    }
  }
  if (acc == 0) { return; }

  let w_idx = vec4_u32_at(P.off_w_mid, l - 1u) + idx;
  let rem = rem_buf[w_idx] + acc;
  let spec_g = layer_spec_base(l) + j;
  let div_l = spec_div(spec_g, P.base_ord_l1, false);
  let qr = mwn_golden_divrem_i32(rem, max(1, div_l));
  let q = qr.x;
  if (q != 0) {
    rem_buf[w_idx] = qr.y;
    let base_c = i32(vec4_u32_at(P.mid_caps, l - 1u));
    let cap_l = spec_cap(spec_g, base_c, max(2, base_c));
    let step_ord = clamp(fib_ord_floor(abs(q)), 2, cap_l);
    let dir = select(-1, 1, q > 0);
    let np = reshape_dirty_cell(w_packed[w_idx], dir, step_ord, P.max_weight_ord, P.dirty_slots);
    w_packed[w_idx] = np;
    w_val[w_idx] = eval_dirty_cell(np, P.dirty_slots);
  } else {
    rem_buf[w_idx] = rem;
  }
}

@compute @workgroup_size(64) fn dense_fwd_1(@builtin(workgroup_id) wid: vec3<u32>, @builtin(local_invocation_id) lid: vec3<u32>) { run_dense_fwd(1u, wid, lid); }
@compute @workgroup_size(64) fn dense_fwd_2(@builtin(workgroup_id) wid: vec3<u32>, @builtin(local_invocation_id) lid: vec3<u32>) { run_dense_fwd(2u, wid, lid); }
@compute @workgroup_size(64) fn dense_fwd_3(@builtin(workgroup_id) wid: vec3<u32>, @builtin(local_invocation_id) lid: vec3<u32>) { run_dense_fwd(3u, wid, lid); }
@compute @workgroup_size(64) fn dense_fwd_4(@builtin(workgroup_id) wid: vec3<u32>, @builtin(local_invocation_id) lid: vec3<u32>) { run_dense_fwd(4u, wid, lid); }

@compute @workgroup_size(64) fn dense_bwd_1(@builtin(workgroup_id) wid: vec3<u32>, @builtin(local_invocation_id) lid: vec3<u32>) { run_dense_bwd(1u, wid, lid); }
@compute @workgroup_size(64) fn dense_bwd_2(@builtin(workgroup_id) wid: vec3<u32>, @builtin(local_invocation_id) lid: vec3<u32>) { run_dense_bwd(2u, wid, lid); }
@compute @workgroup_size(64) fn dense_bwd_3(@builtin(workgroup_id) wid: vec3<u32>, @builtin(local_invocation_id) lid: vec3<u32>) { run_dense_bwd(3u, wid, lid); }
@compute @workgroup_size(64) fn dense_bwd_4(@builtin(workgroup_id) wid: vec3<u32>, @builtin(local_invocation_id) lid: vec3<u32>) { run_dense_bwd(4u, wid, lid); }

@compute @workgroup_size(256) fn dense_upd_1(@builtin(global_invocation_id) gid: vec3<u32>) { run_dense_upd(1u, gid); }
@compute @workgroup_size(256) fn dense_upd_2(@builtin(global_invocation_id) gid: vec3<u32>) { run_dense_upd(2u, gid); }
@compute @workgroup_size(256) fn dense_upd_3(@builtin(global_invocation_id) gid: vec3<u32>) { run_dense_upd(3u, gid); }
@compute @workgroup_size(256) fn dense_upd_4(@builtin(global_invocation_id) gid: vec3<u32>) { run_dense_upd(4u, gid); }
`;

// ============================================================================
// PASS 3: OUTPUT HEAD (OPTIONAL GOLAY-24 ECC OR DIRECT 10-CLASS LOGITS)
// ============================================================================

const WGSL_PASS3_OUT_HEAD = /* wgsl */ `
${WGSL_COMMON}

var<workgroup> wg_shot: array<i32, 24>;
var<workgroup> wg_err: array<i32, 24>;
var<workgroup> wg_h: array<i32, 1024>;
var<workgroup> wg_missed: i32;

@compute @workgroup_size(64)
fn main(
  @builtin(workgroup_id) wid: vec3<u32>,
  @builtin(local_invocation_id) lid: vec3<u32>
) {
  let s = wid.x;
  let tid = lid.x;
  if (s >= P.batch_size) { return; }

  let top_l = P.num_layers - 1u;
  let H_top = P.top_dim;
  let D = P.out_dims;
  let h_top_base = layer_h_off(top_l) + s * H_top;
  let g_top_base = layer_g_off(top_l) + s * H_top;

  for (var h = tid; h < H_top; h += 64u) {
    wg_h[h] = act_buf[h_top_base + h];
  }
  workgroupBarrier();

  if (tid < 24u) {
    wg_err[tid] = 0;
    if (tid < D) {
      let d = tid;
      var acc: i32 = w_val[P.off_b2 + d];
      let w2_off = P.off_w2 + d * H_top;
      for (var h: u32 = 0u; h < H_top; h++) {
        let ah = wg_h[h];
        if (ah != 0) { acc += ah * w_val[w2_off + h]; }
      }
      wg_shot[d] = acc;
      act_buf[P.off_shot24 + s * 24u + d] = acc;
    } else {
      wg_shot[tid] = 0;
      act_buf[P.off_shot24 + s * 24u + tid] = 0;
    }
  }
  workgroupBarrier();

  if (P.output_act == 1u) {
    if (tid == 0u) {
      var s_sum: i32 = 0;
      for (var d: u32 = 0u; d < D; d++) { s_sum += wg_shot[d]; }
      let mean_s = mwn_golden_div_i32(s_sum, max(1, i32(D)));
      for (var d: u32 = 0u; d < D; d++) {
        let centered = wg_shot[d] - mean_s;
        wg_shot[d] = centered;
        act_buf[P.off_shot24 + s * 24u + d] = centered;
      }
    }
    workgroupBarrier();
  }

  let samp_idx = sample_index(s);
  let raw_lbl = ds_buf[P.off_labels + samp_idx];
  let label = raw_lbl & 0xFFu;
  let raw_boost = raw_lbl >> 8u;
  let sample_boost: i32 = select(1, i32(raw_boost), raw_boost > 0u);

  if (tid == 0u) {
    let margin = P.target_margin;

    if (P.out_head_mode == 1u) {
      // Direct 10-Class Integer Logits (Golay-24 bypassed)
      var best_c: u32 = 0u;
      var best_s: i32 = -2147483647;
      var min_s: i32 = 2147483647;
      for (var c: u32 = 0u; c < 10u; c++) {
        let v = wg_shot[c];
        if (v > best_s) { best_s = v; best_c = c; }
        if (v < min_s) { min_s = v; }
      }

      if (P.eval_mode != 0u) {
        act_buf[P.off_err2 + s] = i32(best_c);
        wg_missed = 0;
      } else {
        var missed: i32 = 0;
        if (P.output_act == 1u) {
          let spread = best_s - min_s;
          let tau_out = clamp(spread >> 3u, max(8, P.act_tau), margin * 2);
          var w_c: array<i32, 10>;
          var sum_w: i32 = 0;
          for (var c: u32 = 0u; c < 10u; c++) {
            let wc = golden_exp_decay(best_s - wg_shot[c], tau_out);
            w_c[c] = wc;
            sum_w += wc;
          }
          sum_w = max(1, sum_w);
          for (var c: u32 = 0u; c < 10u; c++) {
            let p256 = mwn_golden_div_i32(w_c[c] << 8u, sum_w);
            let diff = select(-p256, 256 - p256, c == label);
            if (abs(diff) > 6) {
              var err = clamp(diff >> 2u, -64, 64);
              if (err == 0) { err = select(-1, 1, diff > 0); }
              wg_err[c] = err;
              missed++;
            }
          }
        } else if (P.output_act == 2u) {
          let tau_sig = max(32, margin >> 2u);
          for (var c: u32 = 0u; c < 10u; c++) {
            let p256 = golden_sigmoid_256(wg_shot[c], tau_sig);
            let t256 = select(0, 256, c == label);
            let diff = t256 - p256;
            if (abs(diff) > 8) {
              var err = clamp(diff >> 2u, -64, 64);
              if (err == 0) { err = select(-1, 1, diff > 0); }
              wg_err[c] = err;
              missed++;
            }
          }
        } else {
          // Direct 10-Class Margin Cone Hinge (+margin for target, -margin for competitors)
          for (var c: u32 = 0u; c < 10u; c++) {
            let dir: i32 = select(-1, 1, c == label);
            let signed_s = dir * wg_shot[c];
            if (signed_s < margin) {
              let def = min(margin * 2, margin - signed_s);
              wg_err[c] = dir * max(1, def >> 5u);
              missed++;
            }
          }
        }
        wg_missed = missed;
        act_buf[P.off_missed + s] = missed;
      }
    } else {
      // Golay-24 (24, 12, d=8) Error-Correcting Codeword Head
      var aligns: array<i32, 10>;
      var best_c: u32 = 0u;
      var best_a: i32 = -2147483647;
      var min_a: i32 = 2147483647;
      for (var c: u32 = 0u; c < 10u; c++) {
        var al: i32 = 0;
        let t_off = P.off_golay + c * 24u;
        for (var d: u32 = 0u; d < 24u; d++) {
          let dir = bitcast<i32>(ds_buf[t_off + d]);
          al += dir * wg_shot[d];
        }
        aligns[c] = al;
        if (al > best_a) { best_a = al; best_c = c; }
        if (al < min_a) { min_a = al; }
      }

      if (P.eval_mode != 0u) {
        act_buf[P.off_err2 + s] = i32(best_c);
        wg_missed = 0;
      } else {
        var missed: i32 = 0;
        let t_off = P.off_golay + label * 24u;

        if (P.output_act == 1u) {
          let spread = best_a - min_a;
          let tau_out = clamp(spread >> 3u, 32, margin * 2);
          var w_c: array<i32, 10>;
          var sum_w: i32 = 0;
          for (var c: u32 = 0u; c < 10u; c++) {
            let wc = golden_exp_decay(best_a - aligns[c], tau_out);
            w_c[c] = wc;
            sum_w += wc;
          }
          sum_w = max(1, sum_w);
          for (var d: u32 = 0u; d < 24u; d++) {
            var e_acc: i32 = 0;
            for (var c: u32 = 0u; c < 10u; c++) {
              let p256 = mwn_golden_div_i32(w_c[c] << 8u, sum_w);
              let diff = select(-p256, 256 - p256, c == label);
              let dir = bitcast<i32>(ds_buf[P.off_golay + c * 24u + d]);
              e_acc += diff * dir;
            }
            let dir_y = bitcast<i32>(ds_buf[t_off + d]);
            let tether = select(0, dir_y * 2, dir_y * wg_shot[d] < (margin >> 2u));
            let e_tot = (e_acc >> 3u) + tether;
            if (abs(e_acc) > 12 || tether != 0) {
              var err = clamp(e_tot, -64, 64);
              if (err == 0) { err = select(-1, 1, e_acc > 0); }
              wg_err[d] = err;
              missed++;
            }
          }
        } else if (P.output_act == 2u) {
          let tau_sig = max(32, margin >> 2u);
          for (var d: u32 = 0u; d < 24u; d++) {
            let dir = bitcast<i32>(ds_buf[t_off + d]);
            let p256 = golden_sigmoid_256(wg_shot[d], tau_sig);
            let t256 = select(0, 256, dir > 0);
            let diff = t256 - p256;
            if (abs(diff) > 8) {
              var err = clamp(diff >> 2u, -64, 64);
              if (err == 0) { err = select(-1, 1, diff > 0); }
              wg_err[d] = err;
              missed++;
            }
          }
        } else {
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
  }
  let missed_u = workgroupUniformLoad(&wg_missed);
  if (P.eval_mode != 0u) { return; }

  if (tid < 24u) {
    var ev = wg_err[tid];
    if (sample_boost > 1 && ev != 0) {
      ev = clamp(mwn_golden_mul_lucas_i32(ev, sample_boost), -128, 128);
      wg_err[tid] = ev;
    }
    act_buf[P.off_err2 + s * 24u + tid] = ev;
  }
  workgroupBarrier();

  if (missed_u == 0) {
    for (var h = tid; h < H_top; h += 64u) { act_buf[g_top_base + h] = 0; }
    return;
  }

  for (var h = tid; h < H_top; h += 64u) {
    var gh: i32 = 0;
    for (var d: u32 = 0u; d < D; d++) {
      let e = wg_err[d];
      if (e != 0) { gh += e * w_val[P.off_w2 + d * H_top + h]; }
    }
    // Scale 10-class gradient by 2x to match Golay-24's 24-channel L1 energy under shared divisors
    let g_scaled = select(gh, gh << 1u, P.out_head_mode == 1u);
    act_buf[g_top_base + h] = clamp(g_scaled, -8192, 8192);
  }
}
`;

// ============================================================================
// PASS 3B: MODULAR PER-LAYER KAN-QKV BACKPROP & SPLINE UPDATE + ACT0 BWD
// ============================================================================

const WGSL_KAN_BWD_UPD = /* wgsl */ `
${WGSL_COMMON}

var<workgroup> wg_g: array<i32, 1024>;
var<workgroup> wg_dattn: array<i32, 1024>;
var<workgroup> wg_red1: array<i32, 64>;
var<workgroup> wg_red2: array<i32, 64>;
var<workgroup> wg_missed: i32;

fn run_kan_bwd(l: u32, wid: vec3<u32>, lid: vec3<u32>) {
  let s = wid.x;
  let tid = lid.x;
  if (s >= P.batch_size || P.eval_mode != 0u || l >= P.num_layers || !layer_has_kan(l)) { return; }

  let H = layer_dim(l);
  let C = layer_token_ch(l);
  let g_base = layer_g_off(l) + s * H;

  if (tid == 0u) { wg_missed = act_buf[P.off_missed + s]; }
  let missed_u = workgroupUniformLoad(&wg_missed);
  if (missed_u == 0) { return; }

  let kan_base = layer_kan_off(l);
  let h_pre_base = layer_hpre_off(l) + s * H;
  let attn_base = layer_attn_off(l) + s * 1024u;
  let q_base = P.off_q + s * H;
  let k_base = P.off_k + s * H;
  let v_base = P.off_v + s * H;
  let dq_base = P.off_dq + s * H;
  let dk_base = P.off_dk + s * H;
  let dv_base = P.off_dv + s * H;
  let act_m = layer_act_mode(l);
  let mix_sh = select(10u, 9u, act_m == 3u);
  let use_mh = use_kan_mh_rope() && C >= 4u;
  let num_heads_u = select(1u, 4u, use_mh);

  for (var h = tid; h < H; h += 64u) {
    wg_g[h] = act_buf[g_base + h];
    let c = h % C;
    let u = act_buf[h_pre_base + h];
    act_buf[q_base + h] = eval_kan_spline_at(kan_base, C, 0u, c, u);
    act_buf[k_base + h] = eval_kan_spline_at(kan_base, C, 1u, c, u);
    act_buf[v_base + h] = eval_kan_spline_at(kan_base, C, 2u, c, u);
  }
  workgroupBarrier();

  // 1. Compute dAttn[head, a, b] across all active heads (total work = 256 * C)
  let total_hab = num_heads_u * 256u;
  for (var hab = tid; hab < total_hab; hab += 64u) {
    let head = hab >> 8u;
    let a = (hab >> 4u) & 15u;
    let b = hab & 15u;
    let c0 = select(0u, kan_head_c0(head, C), use_mh);
    let c1 = select(C, kan_head_c1(head, C), use_mh);
    var da: i32 = 0;
    for (var c: u32 = c0; c < c1; c++) {
      da += wg_g[a * C + c] * act_buf[v_base + b * C + c];
    }
    wg_dattn[hab] = clamp(da >> mix_sh, -4096, 4096);
  }
  workgroupBarrier();

  // Apply attention activation Jacobian across all 64 threads simultaneously when 4-head is active
  if (use_mh || tid < 16u) {
    let head = select(0u, tid >> 4u, use_mh);
    let a = tid & 15u;
    let row = head * 256u + a * 16u;
    if (P.attn_act == 1u) {
      var avg: i32 = 0;
      for (var b: u32 = 0u; b < 16u; b++) {
        avg += act_buf[attn_base + row + b] * wg_dattn[row + b];
      }
      avg = avg >> 8u;
      for (var b: u32 = 0u; b < 16u; b++) {
        let w = act_buf[attn_base + row + b];
        wg_dattn[row + b] = (w * (wg_dattn[row + b] - avg)) >> 8u;
      }
    } else if (P.attn_act == 2u) {
      for (var b: u32 = 0u; b < 16u; b++) {
        let w = act_buf[attn_base + row + b];
        let dv = max(16, (w * (256 - w)) >> 8u);
        wg_dattn[row + b] = (wg_dattn[row + b] * dv) >> 6u;
      }
    } else {
      for (var b: u32 = 0u; b < 16u; b++) {
        if (act_buf[attn_base + row + b] <= 0) { wg_dattn[row + b] = 0; }
      }
    }
  }
  workgroupBarrier();

  // 2. Compute exact adjoint dV, dQ, dK (2x2 SO(2) planar Pisano-RoPE adjoint) and chain into g
  let qk_sh = select(8u, 6u, use_mh);
  for (var h = tid; h < H; h += 64u) {
    let tok = h / C;
    let c = h % C;
    let head = select(0u, kan_head_of_c(c, C), use_mh);
    let c0 = select(0u, kan_head_c0(head, C), use_mh);
    let c1 = select(C, kan_head_c1(head, C), use_mh);
    let c_h = max(1u, c1 - c0);
    let c_sub = c - c0;
    let h_off = head * 256u;
    let has_pair = (c_sub | 1u) < c_h;
    let is_odd = (c_sub & 1u) != 0u;
    let peer_c = select(c + 1u, c - 1u, is_odd);

    var dv_acc: i32 = 0;
    var dq_acc: i32 = 0;
    var dk_acc: i32 = 0;
    for (var other: u32 = 0u; other < 16u; other++) {
      dv_acc += act_buf[attn_base + h_off + other * 16u + tok] * wg_g[other * C + c];
      let dsc_q = wg_dattn[h_off + tok * 16u + other];
      let dsc_k = wg_dattn[h_off + other * 16u + tok];
      if (!use_mh || head == 0u || !has_pair) {
        dq_acc += dsc_q * act_buf[k_base + other * C + c];
        dk_acc += dsc_k * act_buf[q_base + other * C + c];
      } else {
        let d_ab = kan_tok_dx_dy(tok, other);
        let r_idx = kan_head_rope_idx(head, d_ab);
        let cs = ROPE_COS16[r_idx];
        let sn = ROPE_SIN16[r_idx];
        let s_k = select(-sn, sn, head == 3u);
        let k_self = act_buf[k_base + other * C + c];
        let k_peer = act_buf[k_base + other * C + peer_c];
        let q_self = act_buf[q_base + other * C + c];
        let q_peer = act_buf[q_base + other * C + peer_c];
        let rk = (cs * k_self + select(sn, -sn, is_odd) * k_peer) >> 4u;
        let rq = (cs * q_self + select(-s_k, s_k, is_odd) * q_peer) >> 4u;
        dq_acc += dsc_q * rk;
        dk_acc += dsc_k * rq;
      }
    }
    let dv_v = clamp(dv_acc >> mix_sh, -2048, 2048);
    let dq_v = clamp(dq_acc >> qk_sh, -2048, 2048);
    let dk_v = clamp(dk_acc >> qk_sh, -2048, 2048);
    act_buf[dv_base + h] = dv_v;
    act_buf[dq_base + h] = dq_v;
    act_buf[dk_base + h] = dk_v;

    let u = act_buf[h_pre_base + h];
    let du_sh = select(10u, 9u, act_m == 3u);
    let du_attn = (dv_v * eval_kan_slope256_at(kan_base, C, 2u, c, u)
                 + dq_v * eval_kan_slope256_at(kan_base, C, 0u, c, u)
                 + dk_v * eval_kan_slope256_at(kan_base, C, 1u, c, u)) >> du_sh;
    act_buf[g_base + h] = clamp(wg_g[h] + du_attn, -8192, 8192);
  }
}

fn run_kan_upd(l: u32, gid: vec3<u32>) {
  if (l >= P.num_layers || !layer_has_kan(l) || P.num_tokens != 16u) { return; }
  let H = layer_dim(l);
  let C = layer_token_ch(l);
  let total_knots = 3u * C * 9u;
  let idx = gid.x;
  if (idx >= total_knots) { return; }

  let knot = idx % 9u;
  if (knot == 4u) { return; } // Anchor center knot u=0 at 0 to keep Q/K/V zero-centered
  let sp = idx / 9u;
  let role = sp / C;
  let ch = sp % C;
  let h_pre_off0 = layer_hpre_off(l);
  let d_base0 = select(select(P.off_dq, P.off_dk, role == 1u), P.off_dv, role == 2u);

  var acc: i32 = 0;
  for (var s: u32 = 0u; s < P.batch_size; s++) {
    if (act_buf[P.off_missed + s] == 0) { continue; }
    let u_base = h_pre_off0 + s * H;
    let d_base = d_base0 + s * H;
    for (var tok: u32 = 0u; tok < 16u; tok++) {
      let h = tok * C + ch;
      let dval = act_buf[d_base + h];
      if (dval == 0) { continue; }
      let u = clamp(act_buf[u_base + h], -256, 256);
      var k: u32 = 0u;
      for (var j: u32 = 0u; j < 7u; j++) {
        if (u > KAN_KNOTS_X[j + 1u]) { k = j + 1u; }
      }
      if (k == knot || k + 1u == knot) {
        let x0 = KAN_KNOTS_X[k];
        let span = max(1, KAN_KNOTS_X[k + 1u] - x0);
        let alpha = mwn_golden_div_i32((u - x0) << 8u, span);
        let w_k = select(256 - alpha, alpha, knot == k + 1u);
        acc += (dval * w_k) >> 10u;
      }
    }
  }
  if (acc == 0) { return; }

  let w_idx = layer_kan_off(l) + idx;
  let rem = rem_buf[w_idx] + acc;
  let div_k = max(32, fib_at(P.base_ord_kan) * batch_div_scale());
  let qr = mwn_golden_divrem_i32(rem, div_k);
  let q = qr.x;
  if (q != 0) {
    rem_buf[w_idx] = qr.y;
    let step_ord = clamp(fib_ord_floor(abs(q)), 2, P.base_cap_kan);
    let dir = select(-1, 1, q > 0);
    let kan_max_ord = clamp(max(P.max_weight_ord, 10), 10, 14);
    let np = reshape_dirty_cell(w_packed[w_idx], dir, step_ord, kan_max_ord, P.dirty_slots);
    w_packed[w_idx] = np;
    w_val[w_idx] = eval_dirty_cell(np, P.dirty_slots);
  } else {
    rem_buf[w_idx] = rem;
  }
}

@compute @workgroup_size(64)
fn act0_bwd(
  @builtin(workgroup_id) wid: vec3<u32>,
  @builtin(local_invocation_id) lid: vec3<u32>
) {
  let s = wid.x;
  let tid = lid.x;
  if (s >= P.batch_size || P.eval_mode != 0u) { return; }

  let H = P.hidden_dim;
  let g0_base = P.off_g0 + s * H;

  if (tid == 0u) { wg_missed = act_buf[P.off_missed + s]; }
  let missed_u = workgroupUniformLoad(&wg_missed);
  if (missed_u == 0) {
    for (var h = tid; h < H; h += 64u) { act_buf[g0_base + h] = 0; }
    if (tid == 0u) { act_buf[P.off_cap_grad + s] = 0; }
    return;
  }

  for (var h = tid; h < H; h += 64u) {
    wg_g[h] = act_buf[g0_base + h];
  }
  workgroupBarrier();

  let z0_base = P.off_z0 + s * H;
  let h_pre_base = P.off_h_pre + s * H;
  let cap0 = max(21, w_val[P.off_layer_caps]);
  let unif0 = mwn_golden_div_i32(256 * clamp(i32(H) >> 3u, 8, 64), max(1, i32(H)));

  var avg_g0: i32 = 0;
  if (P.hidden_act == 1u) {
    var lnum: i32 = 0;
    var lden: i32 = 0;
    for (var h = tid; h < H; h += 64u) {
      let y = clamp(act_buf[h_pre_base + h] + unif0, 0, 256);
      lnum += y * (wg_g[h] >> 2u);
      lden += y;
    }
    wg_red1[tid] = lnum;
    wg_red2[tid] = lden;
    workgroupBarrier();
    for (var stride = 32u; stride > 0u; stride >>= 1u) {
      if (tid < stride) {
        wg_red1[tid] += wg_red1[tid + stride];
        wg_red2[tid] += wg_red2[tid + stride];
      }
      workgroupBarrier();
    }
    avg_g0 = mwn_golden_div_i32(wg_red1[0], max(1, wg_red2[0])) << 2u;
    workgroupBarrier();
  }

  var l_cap_g: i32 = 0;
  let div_scale = select(128, 32, P.arch == 2u);
  for (var h = tid; h < H; h += 64u) {
    var gx = wg_g[h];
    if (P.hidden_act == 1u) {
      let y = clamp(act_buf[h_pre_base + h] + unif0, 0, 256);
      gx = ((gx - avg_g0) * max(16, y)) >> 5u;
    } else if (P.hidden_act == 2u) {
      let y_raw = clamp(act_buf[h_pre_base + h] + 128, 0, 256);
      let dv = max(12, (y_raw * (256 - y_raw)) >> 8u);
      gx = (gx * dv) >> 6u;
    } else if (P.hidden_act == 3u) {
      // None (Linear): one-sided anti-saturation guard allows recovery while blocking outward overflow
      let z = act_buf[z0_base + h];
      if ((z >= cap0 && gx > 0) || (z <= -cap0 && gx < 0)) { gx = 0; }
    } else {
      let z = act_buf[z0_base + h];
      if (z >= cap0) {
        l_cap_g += gx >> 3u;
        if (P.learn_relu_cap != 0u) { gx = 0; }
      } else if (z <= 0) {
        gx = 0;
      }
    }
    act_buf[g0_base + h] = mwn_golden_div_i32(gx << 4u, div_scale);
  }

  if (P.learn_relu_cap != 0u && P.hidden_act == 0u) {
    wg_red1[tid] = l_cap_g;
    workgroupBarrier();
    for (var stride = 32u; stride > 0u; stride >>= 1u) {
      if (tid < stride) { wg_red1[tid] += wg_red1[tid + stride]; }
      workgroupBarrier();
    }
    if (tid == 0u) { act_buf[P.off_cap_grad + s] = wg_red1[0]; }
  }
}

@compute @workgroup_size(64) fn kan_bwd_0(@builtin(workgroup_id) wid: vec3<u32>, @builtin(local_invocation_id) lid: vec3<u32>) { run_kan_bwd(0u, wid, lid); }
@compute @workgroup_size(64) fn kan_bwd_1(@builtin(workgroup_id) wid: vec3<u32>, @builtin(local_invocation_id) lid: vec3<u32>) { run_kan_bwd(1u, wid, lid); }
@compute @workgroup_size(64) fn kan_bwd_2(@builtin(workgroup_id) wid: vec3<u32>, @builtin(local_invocation_id) lid: vec3<u32>) { run_kan_bwd(2u, wid, lid); }
@compute @workgroup_size(64) fn kan_bwd_3(@builtin(workgroup_id) wid: vec3<u32>, @builtin(local_invocation_id) lid: vec3<u32>) { run_kan_bwd(3u, wid, lid); }
@compute @workgroup_size(64) fn kan_bwd_4(@builtin(workgroup_id) wid: vec3<u32>, @builtin(local_invocation_id) lid: vec3<u32>) { run_kan_bwd(4u, wid, lid); }

@compute @workgroup_size(64) fn kan_upd_0(@builtin(global_invocation_id) gid: vec3<u32>) { run_kan_upd(0u, gid); }
@compute @workgroup_size(64) fn kan_upd_1(@builtin(global_invocation_id) gid: vec3<u32>) { run_kan_upd(1u, gid); }
@compute @workgroup_size(64) fn kan_upd_2(@builtin(global_invocation_id) gid: vec3<u32>) { run_kan_upd(2u, gid); }
@compute @workgroup_size(64) fn kan_upd_3(@builtin(global_invocation_id) gid: vec3<u32>) { run_kan_upd(3u, gid); }
@compute @workgroup_size(64) fn kan_upd_4(@builtin(global_invocation_id) gid: vec3<u32>) { run_kan_upd(4u, gid); }
`;

// ============================================================================
// PASS 4 & PASS 5: OUTPUT LAYER W2 & LAYER 0 W1 DIRTY DORF WEIGHT UPDATES
// ============================================================================

const WGSL_PASS4_UPD_L2 = /* wgsl */ `
${WGSL_COMMON}

@compute @workgroup_size(256)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
  let idx = gid.x;
  let H_top = P.top_dim;
  let D = P.out_dims;
  if (idx >= D * H_top) { return; }

  let d = idx / H_top;
  let h = idx % H_top;
  let h_top_base0 = layer_h_off(P.num_layers - 1u);

  var acc: i32 = 0;
  for (var s: u32 = 0u; s < P.batch_size; s++) {
    if (act_buf[P.off_missed + s] == 0) { continue; }
    let e = act_buf[P.off_err2 + s * 24u + d];
    if (e != 0) {
      let ah = act_buf[h_top_base0 + s * H_top + h];
      if (ah != 0) { acc += e * ah; }
    }
  }
  if (acc == 0) { return; }

  let w_idx = P.off_w2 + idx;
  let rem = rem_buf[w_idx] + acc;
  let div2 = spec_div(d, P.base_ord_l2, false);
  let qr = mwn_golden_divrem_i32(rem, max(1, div2));
  let q = qr.x;
  if (q != 0) {
    rem_buf[w_idx] = qr.y;
    let cap2 = spec_cap(d, P.base_cap_l2, 4);
    let step_ord = clamp(fib_ord_floor(abs(q)), 2, cap2);
    let dir = select(-1, 1, q > 0);
    let np = reshape_dirty_cell(w_packed[w_idx], dir, step_ord, P.max_weight_ord, P.dirty_slots);
    w_packed[w_idx] = np;
    w_val[w_idx] = eval_dirty_cell(np, P.dirty_slots);
  } else {
    rem_buf[w_idx] = rem;
  }
}
`;

const WGSL_PASS5_UPD_L1 = /* wgsl */ `
${WGSL_COMMON}

var<workgroup> wg_samp: array<u32, 256>;

@compute @workgroup_size(256)
fn main(
  @builtin(global_invocation_id) gid: vec3<u32>,
  @builtin(local_invocation_id) lid: vec3<u32>
) {
  let tid = lid.x;
  if (tid < min(P.batch_size, 256u)) {
    wg_samp[tid] = sample_index(tid);
  }
  workgroupBarrier();

  let idx = gid.x;
  if (idx >= P.tape1_len) { return; }

  var acc: i32 = 0;
  var div1: i32 = fib_at(P.base_ord_l1) * batch_div_scale();
  var cap1: i32 = P.base_cap_l1;

  if (P.arch == 0u) {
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
        let gx = act_buf[P.off_g0 + s * P.hidden_dim + h];
        if (gx == 0) { continue; }
        let samp_idx = select(sample_index(s), wg_samp[s], s < 256u);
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
    div1 = fib_at(P.base_ord_l1) * 13 * batch_div_scale();
    cap1 = select(P.base_cap_l1, 2, wig_vote > 0);
  } else if (P.arch == 1u) {
    let h = idx / P.in_dim;
    let m = idx % P.in_dim;
    for (var s: u32 = 0u; s < P.batch_size; s++) {
      if (act_buf[P.off_missed + s] == 0) { continue; }
      let gx = act_buf[P.off_g0 + s * P.hidden_dim + h];
      if (gx == 0) { continue; }
      let samp_idx = select(sample_index(s), wg_samp[s], s < 256u);
      if (read_sample_bit(samp_idx, m) != 0) { acc += gx; }
    }
    div1 = spec_div(P.spec_l1_base + h, P.base_ord_l1, false);
    cap1 = spec_cap(P.spec_l1_base + h, P.base_cap_l1, max(3, P.base_cap_l1));
  } else {
    let h = idx / P.taps_per_ch;
    let tap = idx % P.taps_per_ch;
    let t = h / P.token_channels;
    let cx_base = w_val[P.off_geom + t];
    let cy_base = w_val[P.off_geom + 16u + t];
    let st = w_val[P.off_geom + 32u + t];

    for (var s: u32 = 0u; s < P.batch_size; s++) {
      if (act_buf[P.off_missed + s] == 0) { continue; }
      let gx = act_buf[P.off_g0 + s * P.hidden_dim + h];
      if (gx == 0) { continue; }
      var cx_t = cx_base;
      var cy_t = cy_base;
      if (P.kan_before_deform != 0u) {
        let dyn_base = P.off_dyn_xy + s * 32u;
        cx_t = clamp(cx_t + act_buf[dyn_base + t], 2, 25);
        cy_t = clamp(cy_t + act_buf[dyn_base + 16u + t], 2, 25);
      }
      let samp_idx = select(sample_index(s), wg_samp[s], s < 256u);
      if (tap < 49u) {
        let oy = i32(tap / 7u) - 3;
        let ox = i32(tap % 7u) - 3;
        let x = cx_t + ox * st;
        let y = cy_t + oy * st;
        if (x >= 0 && x < 28 && y >= 0 && y < 28) {
          if (read_plane_bit(samp_idx, 0u, u32(y * 28 + x)) != 0) { acc += gx; }
        }
      } else {
        let rel = tap - 49u;
        let plane = 1u + (rel / 36u);
        let rem_t = rel % 36u;
        let ch = rem_t / 9u;
        let k9 = rem_t % 9u;
        let oy = i32(k9 / 3u) - 1;
        let ox = i32(k9 % 3u) - 1;
        let st14 = select(1, 2, st > 1);
        let x14 = (cx_t >> 1u) + ox * st14;
        let y14 = (cy_t >> 1u) + oy * st14;
        if (plane < P.num_planes && x14 >= 0 && x14 < 14 && y14 >= 0 && y14 < 14) {
          if (read_plane_bit(samp_idx, plane, ch * 196u + u32(y14 * 14 + x14)) != 0) { acc += gx; }
        }
      }
    }
    div1 = spec_div(P.spec_l1_base + h, P.base_ord_l1, false);
    cap1 = spec_cap(P.spec_l1_base + h, P.base_cap_l1, max(3, P.base_cap_l1));
  }

  if (acc == 0) { return; }

  let w_idx = P.off_w1 + idx;
  let rem = rem_buf[w_idx] + acc;
  let qr = mwn_golden_divrem_i32(rem, max(1, div1));
  let q = qr.x;
  if (q != 0) {
    rem_buf[w_idx] = qr.y;
    let step_ord = clamp(fib_ord_floor(abs(q)), 2, cap1);
    let dir = select(-1, 1, q > 0);
    let np = reshape_dirty_cell(w_packed[w_idx], dir, step_ord, P.max_weight_ord, P.dirty_slots);
    w_packed[w_idx] = np;
    w_val[w_idx] = eval_dirty_cell(np, P.dirty_slots);
  } else {
    rem_buf[w_idx] = rem;
  }
}
`;

// ============================================================================
// PASS 6: BIASES, LEARNABLE GOLDEN CAPS, GEOMETRY, & 16-PT FWHT SPECTRAL
// ============================================================================

const WGSL_PASS6_BIASES_GEOM_SPECTRAL = /* wgsl */ `
${WGSL_COMMON}

var<workgroup> wg_c_sh: array<i32, 64>;
var<workgroup> wg_s_sh: array<i32, 64>;
var<workgroup> wg_g_br: array<i32, 64>;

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
  var arr: array<i32, 16>;
  var max_abs: i32 = 0;
  for (var t: u32 = 0u; t < 16u; t++) {
    let v = spec_buf[base + ch_off + ((start_slot + t) & 15u)];
    arr[t] = v;
    let av = abs(v);
    if (av > max_abs) { max_abs = av; }
  }
  if (max_abs == 0) { return vec4<i32>(0, 0, 0, 0); }

  var pre_shift: u32 = 0u;
  loop {
    if ((u32(max_abs) >> pre_shift) < 8388608u || pre_shift >= 16u) { break; }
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
  return vec4<i32>(abs_var, dc_abs, e_low, e_high);
}

@compute @workgroup_size(64)
fn update_biases_and_geom(@builtin(global_invocation_id) gid: vec3<u32>) {
  let tid = gid.x;
  let H_top = P.top_dim;
  let h_top_base = layer_h_off(P.num_layers - 1u);

  var loc_c_sh: i32 = 0;
  var loc_s_sh: i32 = 0;
  var loc_g_br: i32 = 0;

  // 1. Update b2[0..out_dims-1] and record dual-sketch Walsh-Rademacher output gradients
  if (tid < P.out_dims) {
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
      let qr = mwn_golden_divrem_i32(rem, b_div);
      let q = qr.x;
      if (q != 0) {
        rem_buf[b_idx] = qr.y;
        let cap2 = spec_cap(d, P.base_cap_l2, 4);
        let ord_b = clamp(fib_ord_floor(abs(q)), 2, cap2 + 1);
        let np = reshape_dirty_cell(w_packed[b_idx], select(-1, 1, q > 0), ord_b, P.max_weight_ord, P.dirty_slots);
        w_packed[b_idx] = np;
        w_val[b_idx] = eval_dirty_cell(np, P.dirty_slots);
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

  // 2. Update b1[0..H0-1], optional learnable 1D tape offsets, and record L1 spectral gradients
  for (var h = tid; h < P.hidden_dim; h += 64u) {
    var acc_b1: i32 = 0;
    for (var s: u32 = 0u; s < P.batch_size; s++) {
      if (act_buf[P.off_missed + s] == 0) { continue; }
      acc_b1 += act_buf[P.off_g0 + s * P.hidden_dim + h];
    }
    if (acc_b1 != 0) {
      let b_idx = P.off_b1 + h;
      let rem = rem_buf[b_idx] + acc_b1;
      let div1 = spec_div(P.spec_l1_base + h, P.base_ord_l1, false);
      let qr = mwn_golden_divrem_i32(rem, max(1, div1));
      let q = qr.x;
      if (q != 0) {
        rem_buf[b_idx] = qr.y;
        let cap1 = spec_cap(P.spec_l1_base + h, P.base_cap_l1, max(3, P.base_cap_l1));
        let ord_b = clamp(fib_ord_floor(abs(q)), 2, cap1);
        let np = reshape_dirty_cell(w_packed[b_idx], select(-1, 1, q > 0), ord_b, P.max_weight_ord, P.dirty_slots);
        w_packed[b_idx] = np;
        w_val[b_idx] = eval_dirty_cell(np, P.dirty_slots);
      } else {
        rem_buf[b_idx] = rem;
      }
    }
    if (P.enable_fwht != 0u) {
      let sb = (P.spec_l1_base + h) * SPEC_STRIDE;
      spec_buf[sb + P.spec_write_ptr] = acc_b1;
    }

    if (P.arch == 0u && P.learn_geom != 0u && P.freeze_geom == 0u) {
      let off = w_val[P.off_offsets + h];
      var acc_off: i32 = 0;
      for (var s: u32 = 0u; s < P.batch_size; s++) {
        if (act_buf[P.off_missed + s] == 0) { continue; }
        let gx = act_buf[P.off_g0 + s * P.hidden_dim + h];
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
      let qr_o = mwn_golden_divrem_i32(rem_o, max(1, P.div_pos));
      let q_o = qr_o.x;
      if (q_o != 0) {
        rem_buf[r_idx] = qr_o.y;
        let init_o = w_val[P.off_offsets + P.hidden_dim + h];
        let lo = max(1, init_o - i32(P.max_disp));
        let hi = min(i32(P.max_offset), init_o + i32(P.max_disp));
        let next_o = clamp(off + select(-1, 1, q_o > 0), lo, hi);
        if (next_o != off) {
          w_val[P.off_offsets + h] = next_o;
          loc_c_sh += 1;
        }
      } else {
        rem_buf[r_idx] = rem_o;
      }
    }
  }

  // 2b. Update mid-layer biases b_mid[1..num_layers-1] and record per-layer spectral histories
  for (var l: u32 = 1u; l < P.num_layers; l++) {
    let H_l = layer_dim(l);
    let b_off0 = vec4_u32_at(P.off_b_mid, l - 1u);
    let g_off0 = layer_g_off(l);
    let c_l = i32(vec4_u32_at(P.mid_caps, l - 1u));
    let spec_base_l = layer_spec_base(l);
    for (var j = tid; j < H_l; j += 64u) {
      var acc_bl: i32 = 0;
      for (var s: u32 = 0u; s < P.batch_size; s++) {
        if (act_buf[P.off_missed + s] == 0) { continue; }
        acc_bl += act_buf[g_off0 + s * H_l + j];
      }
      let sg = spec_base_l + j;
      if (acc_bl != 0) {
        let b_idx = b_off0 + j;
        let rem = rem_buf[b_idx] + acc_bl;
        let div_b = max(16, spec_div(sg, P.base_ord_l1, false));
        let qr = mwn_golden_divrem_i32(rem, div_b);
        let q = qr.x;
        if (q != 0) {
          rem_buf[b_idx] = qr.y;
          let cap_b = spec_cap(sg, max(2, c_l), max(2, c_l));
          let ord_b = clamp(fib_ord_floor(abs(q)), 2, cap_b);
          let np = reshape_dirty_cell(w_packed[b_idx], select(-1, 1, q > 0), ord_b, P.max_weight_ord, P.dirty_slots);
          w_packed[b_idx] = np;
          w_val[b_idx] = eval_dirty_cell(np, P.dirty_slots);
        } else {
          rem_buf[b_idx] = rem;
        }
      }
      if (P.enable_fwht != 0u) {
        spec_buf[sg * SPEC_STRIDE + P.spec_write_ptr] = acc_bl;
      }
    }
  }

  // 2c. Optional Learnable Per-Layer Golden ReLU Cap (PACT)
  if (P.learn_relu_cap != 0u && tid < P.num_layers) {
    let l = tid;
    var acc_c: i32 = 0;
    for (var s: u32 = 0u; s < P.batch_size; s++) {
      acc_c += act_buf[P.off_cap_grad + l * P.max_b + s];
    }
    if (acc_c != 0) {
      let r_idx = P.off_rem_caps + l;
      let rem_c = rem_buf[r_idx] + acc_c;
      let div_c = max(16384, fib_at(P.base_ord_l1) * i32(P.batch_size));
      let qr_c = mwn_golden_divrem_i32(rem_c, div_c);
      let q_c = qr_c.x;
      if (q_c != 0) {
        rem_buf[r_idx] = qr_c.y;
        let cur = w_val[P.off_layer_caps + l];
        let step_c = clamp(q_c, -2, 2);
        w_val[P.off_layer_caps + l] = clamp(cur + step_c, 34, 987);
      } else {
        rem_buf[r_idx] = rem_c;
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
      var cx_eff = cx_t;
      var cy_eff = cy_t;
      if (P.kan_before_deform != 0u) {
        let dyn_base = P.off_dyn_xy + s * 32u;
        cx_eff = clamp(cx_eff + act_buf[dyn_base + t], 2, 25);
        cy_eff = clamp(cy_eff + act_buf[dyn_base + 16u + t], 2, 25);
      }
      var acc_cx: i32 = 0;
      var acc_cy: i32 = 0;
      var acc_st: i32 = 0;
      var tap_idx: u32 = 0u;
      for (var oy: i32 = -3; oy <= 3; oy++) {
        let y = cy_eff + oy * st;
        for (var ox: i32 = -3; ox <= 3; ox++) {
          let x = cx_eff + ox * st;
          if (x >= 1 && x < 27 && y >= 1 && y < 27) {
            let dx_i = read_plane_bit(samp_idx, 0u, u32(y * 28 + x + 1)) - read_plane_bit(samp_idx, 0u, u32(y * 28 + x - 1));
            let dy_i = read_plane_bit(samp_idx, 0u, u32((y + 1) * 28 + x)) - read_plane_bit(samp_idx, 0u, u32((y - 1) * 28 + x));
            if (dx_i != 0 || dy_i != 0) {
              var wg_sum: i32 = 0;
              for (var c: u32 = 0u; c < C; c++) {
                let h = t_off + c;
                let gx = act_buf[P.off_g0 + s * P.hidden_dim + h];
                if (gx != 0) { wg_sum += gx * w_val[P.off_w1 + h * P.taps_per_ch + tap_idx]; }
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

    let rx_i = P.off_rem_geom + t;
    let rem_x = rem_buf[rx_i] + g_cx_b;
    if (P.enable_fwht != 0u && P.geom_auto_brake != 0u && spec_buf[gx_idx * SPEC_STRIDE + 35u] != 0) {
      rem_buf[rx_i] = rem_x >> 1u;
      loc_g_br += 1;
    } else {
      let div_x = select(P.div_pos, spec_div(gx_idx, 27, true), P.enable_fwht != 0u && P.geom_auto_brake != 0u);
      let qrx = mwn_golden_divrem_i32(rem_x, max(1, div_x));
      let qx = qrx.x;
      if (qx != 0) {
        rem_buf[rx_i] = qrx.y;
        let ix = w_val[P.off_geom + 48u + t];
        let lo_x = select(max(3, ix - i32(P.max_disp)), 2, P.max_disp >= 14u);
        let hi_x = select(min(24, ix + i32(P.max_disp)), 25, P.max_disp >= 14u);
        let nx = clamp(cx_t + select(-1, 1, qx > 0), lo_x, hi_x);
        if (nx != cx_t) {
          w_val[P.off_geom + t] = nx;
          loc_c_sh += 1;
        }
      } else {
        rem_buf[rx_i] = rem_x;
      }
    }

    let ry_i = P.off_rem_geom + 16u + t;
    let rem_y = rem_buf[ry_i] + g_cy_b;
    if (P.enable_fwht != 0u && P.geom_auto_brake != 0u && spec_buf[gy_idx * SPEC_STRIDE + 35u] != 0) {
      rem_buf[ry_i] = rem_y >> 1u;
      loc_g_br += 1;
    } else {
      let div_y = select(P.div_pos, spec_div(gy_idx, 27, true), P.enable_fwht != 0u && P.geom_auto_brake != 0u);
      let qry = mwn_golden_divrem_i32(rem_y, max(1, div_y));
      let qy = qry.x;
      if (qy != 0) {
        rem_buf[ry_i] = qry.y;
        let iy = w_val[P.off_geom + 64u + t];
        let lo_y = select(max(3, iy - i32(P.max_disp)), 2, P.max_disp >= 14u);
        let hi_y = select(min(24, iy + i32(P.max_disp)), 25, P.max_disp >= 14u);
        let ny = clamp(cy_t + select(-1, 1, qy > 0), lo_y, hi_y);
        if (ny != cy_t) {
          w_val[P.off_geom + 16u + t] = ny;
          loc_c_sh += 1;
        }
      } else {
        rem_buf[ry_i] = rem_y;
      }
    }

    let rs_i = P.off_rem_geom + 32u + t;
    let rem_s = rem_buf[rs_i] + g_st_b;
    let s_wig = spec_buf[gs_idx * SPEC_STRIDE + 35u] != 0 || spec_buf[gs_idx * SPEC_STRIDE + 38u] < 72;
    if (P.enable_fwht != 0u && P.geom_auto_brake != 0u && s_wig) {
      rem_buf[rs_i] = rem_s >> 1u;
      loc_g_br += 1;
    } else {
      let div_s = select(P.div_stride, spec_div(gs_idx, 28, true), P.enable_fwht != 0u && P.geom_auto_brake != 0u);
      let qrs = mwn_golden_divrem_i32(rem_s, max(1, div_s));
      let qs = qrs.x;
      if (qs != 0) {
        rem_buf[rs_i] = qrs.y;
        let ns = clamp(st + select(-1, 1, qs > 0), 1, 3);
        if (ns != st) {
          w_val[P.off_geom + 32u + t] = ns;
          loc_s_sh += 1;
        }
      } else {
        rem_buf[rs_i] = rem_s;
      }
    }
  }

  wg_c_sh[tid] = loc_c_sh;
  wg_s_sh[tid] = loc_s_sh;
  wg_g_br[tid] = loc_g_br;
  workgroupBarrier();
  if (tid == 0u) {
    var sc: i32 = 0;
    var ss: i32 = 0;
    var sb: i32 = 0;
    for (var i: u32 = 0u; i < 64u; i++) {
      sc += wg_c_sh[i];
      ss += wg_s_sh[i];
      sb += wg_g_br[i];
    }
    act_buf[P.off_stats + 4u] += sc;
    act_buf[P.off_stats + 5u] += ss;
    act_buf[P.off_stats + 6u] += sb;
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

  if (g < P.out_dims) {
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
  let coh256 = min(256, i32(mwn_golden_div_u32(u32(s_dc) << 8u, u32(max(1, s_abs)))));
  let tot_lh = e_low2 + s_high;
  let wig256 = select(128, min(256, i32(mwn_golden_div_u32(u32(s_high) << 8u, u32(tot_lh)))), tot_lh > 0);
  spec_buf[base + 38u] = coh256;
  spec_buf[base + 39u] = wig256;

  let is_geom = g >= P.spec_geom_base;
  let b_th = select(P.brake_th, P.geom_brake_th, is_geom);
  let a_th = select(P.accel_th, P.geom_accel_th, is_geom);
  let min_d = select(P.min_delta, -2, is_geom);
  let max_d = select(P.max_delta, 3, is_geom);

  // Restored canonical Parseval hysteresis (strong high-freq wiggle vs coherent low-freq descent)
  let strong_wig = s_high > (e_low2 + (e_low2 >> 1u));
  let is_wig = strong_wig || (s_high > e_low2 && coh256 < 64);
  let is_coh = (e_low2 > (s_high + (s_high >> 2u))) && (coh256 >= 104);

  var vote = spec_buf[base + 37u];
  var delta = spec_buf[base + 32u];
  var div_ord = spec_buf[base + 33u];

  if (is_wig) {
    spec_buf[base + 35u] = 1;
    spec_buf[base + 36u] = 0;
    spec_buf[base + 34u] = 2;
    vote += select(1, 2, strong_wig);
    if (vote >= b_th) {
      vote = 0;
      if (delta < max_d && div_ord < 31) {
        delta += 1;
        div_ord += 1;
      }
    }
  } else if (is_coh) {
    spec_buf[base + 35u] = 0;
    spec_buf[base + 36u] = 1;
    spec_buf[base + 34u] = min(4, max(3, spec_buf[base + 34u] + 1));
    vote -= select(1, 2, coh256 >= 160);
    if (vote <= -a_th) {
      vote = 0;
      if (delta > min_d && div_ord > 13) {
        delta -= 1;
        div_ord -= 1;
      }
    }
  } else {
    spec_buf[base + 35u] = 0;
    spec_buf[base + 36u] = 0;
    spec_buf[base + 34u] = 3;
  }

  spec_buf[base + 32u] = delta;
  spec_buf[base + 33u] = div_ord;
  spec_buf[base + 37u] = vote;
}
`;

// ============================================================================
// AUTHENTIC GPU BOLTZMANN BUS (MODE 1: 3-PASS OCTAVE KAN + GOLAY-24 ECC +
// CONTRASTIVE PROTOTYPE SCULPTING) & DUAL-BRAIN GOLAY-24 FUSION (MODE 2)
// ============================================================================

const BM_PARAMS_WORDS = 36;      // 144 bytes
const BM_PARAMS_SLOT_BYTES = 256;

const WGSL_GOLAY24_FUNCS = /* wgsl */ `
var<private> GOLAY_PARITY_ROWS_GPU: array<u32, 12> = array<u32, 12>(
  0xDC5u, 0xB8Bu, 0x717u, 0xE2Du, 0xC5Bu, 0x8B7u,
  0x16Fu, 0x2DDu, 0x5B9u, 0xB71u, 0x6E3u, 0xFFEu
);

fn golay24_syndrome_u32(word24: u32) -> u32 {
  let m_rx = (word24 >> 12u) & 0xFFFu;
  let p_rx = word24 & 0xFFFu;
  var syn: u32 = 0u;
  for (var r: u32 = 0u; r < 12u; r++) {
    let exp_b = countOneBits(m_rx & GOLAY_PARITY_ROWS_GPU[r]) & 1u;
    let act_b = (p_rx >> r) & 1u;
    if ((exp_b ^ act_b) != 0u) { syn |= (1u << r); }
  }
  return syn;
}
`;

const WGSL_BM_COMMON = /* wgsl */ `
${WGSL_MWN_GOLDEN_ARITH}
${WGSL_GOLAY24_FUNCS}

struct BmParams {
  // Words 0..15
  n_samples: u32,
  batch_offset: u32,
  total_samples: u32,
  coprime_step: u32,

  epoch_seed: u32,
  num_wins: u32,
  words_per_sample: u32,
  in_dim: u32,

  eval_mode: u32,          // 1 = eval/infer, 0 = train minibatch
  out_head_mode: u32,      // 0 = golay24, 1 = direct10
  total_slots: u32,
  owners_off: u32,

  counts_off: u32,
  golay_cb_off: u32,
  golay_syn_off: u32,
  golay_msg_off: u32,

  // Words 16..35
  off_labels: u32,         // in ds_buf
  weight_rem_off: u32,     // in bm_weights
  off_ecc: u32,            // in bm_readout
  off_gain: u32,           // in bm_readout

  off_kan_y: u32,          // in bm_readout (27 i32)
  off_kan_rem: u32,        // in bm_readout (27 i32)
  off_gain_rem: u32,       // in bm_readout (total_slots i32)
  off_out_meta: u32,       // in bm_out (eval: N*8, train: B*16 -> kanTrace)

  off_out_scores: u32,     // in bm_out (eval: N*10)
  margin_target: i32,      // F_14 = 377 or F_15 = 610
  grad_div_w: i32,         // F_8 = 21 .. F_11 = 89
  grad_div_gain: i32,      // F_11 = 89

  grad_div_kan: i32,       // F_14 = 377
  train_slots: u32,        // 0 or 1
  train_kan: u32,          // 0 or 1
  quantum_conserve: u32,   // 0 or 1

  quantum_pos: i32,        // F_19 = 4181
  quantum_curv: i32,       // F_17 = 1597
  pad0: u32,
  pad1: u32,
};

@group(0) @binding(0) var<uniform> BP: BmParams;
@group(0) @binding(1) var<storage, read> ds_buf: array<u32>;
@group(0) @binding(2) var<storage, read> bm_meta: array<u32>;
@group(0) @binding(3) var<storage, read> bm_taps: array<u32>;
@group(0) @binding(4) var<storage, read_write> bm_weights: array<i32>;
@group(0) @binding(5) var<storage, read_write> bm_readout: array<i32>;
@group(0) @binding(6) var<storage, read_write> bm_out: array<i32>;

var<private> BM_KAN_KNOTS_X: array<i32, 9> = array<i32, 9>(
  0, 377, 610, 800, 987, 1220, 1597, 2000, 2584
);

var<private> BM_RANK_W: array<i32, 4> = array<i32, 4>(34, 13, 5, 2);

fn bm_sample_index(s: u32) -> u32 {
  if (BP.eval_mode != 0u) { return BP.batch_offset + s; }
  let k = BP.batch_offset + s;
  return mwn_golden_mod_u32(mwn_golden_mul_lucas_u32(k, BP.coprime_step) + BP.epoch_seed, BP.total_samples);
}

fn bm_eval_octave_kan(pass_idx: u32, u: i32) -> i32 {
  let kbase = BP.off_kan_y + min(pass_idx, 2u) * 9u;
  if (u <= BM_KAN_KNOTS_X[0]) { return bm_readout[kbase]; }
  if (u >= BM_KAN_KNOTS_X[8]) { return bm_readout[kbase + 8u]; }
  for (var k: u32 = 0u; k < 8u; k++) {
    let x0 = BM_KAN_KNOTS_X[k];
    let x1 = BM_KAN_KNOTS_X[k + 1u];
    if (u >= x0 && u <= x1) {
      let span = x1 - x0;
      if (span <= 0) { return bm_readout[kbase + k]; }
      let y0 = bm_readout[kbase + k];
      let dy = bm_readout[kbase + k + 1u] - y0;
      return y0 + mwn_golden_div_i32(mwn_golden_mul_lucas_i32(u - x0, dy), span);
    }
  }
  return 1;
}

// Returns vec3<i32>(class_id, status, errs): status 0=EXACT, 1=CORRECTED, 2=UNREGISTERED, 3=UNCORRECTABLE
fn bm_golay24_decode(word24: u32) -> vec3<i32> {
  let syn = golay24_syndrome_u32(word24);
  let err_mask = bitcast<i32>(bm_taps[BP.golay_syn_off + syn]);
  if (err_mask < 0) {
    return vec3<i32>(-1, 3, -1);
  }
  let corr_word = word24 ^ u32(err_mask);
  let errs = i32(countOneBits(u32(err_mask)));
  let msg12 = (corr_word >> 12u) & 0xFFFu;
  let cls = bitcast<i32>(bm_taps[BP.golay_msg_off + msg12]);
  if (cls < 0) {
    return vec3<i32>(-1, 2, errs);
  }
  let status = select(1, 0, errs == 0);
  return vec3<i32>(cls, status, errs);
}
`;

const WGSL_BM_PEEL_INFER = /* wgsl */ `
${WGSL_BM_COMMON}

var<workgroup> wg_prob: array<i32, 1600>;
var<workgroup> wg_act_k: array<u32, 1600>;
var<workgroup> wg_used: array<u32, 50>;
var<workgroup> wg_blocked: array<u32, 50>;
var<workgroup> wg_win_sig: array<i32, 16>;
var<workgroup> wg_ecc_acc: array<i32, 24>;
var<workgroup> wg_class_scores: array<i32, 10>;
var<workgroup> wg_red_val: array<i32, 64>;
var<workgroup> wg_red_idx: array<u32, 64>;
var<workgroup> wg_red_val2: array<i32, 64>;
var<workgroup> wg_red_idx2: array<u32, 64>;
var<workgroup> wg_u_val: i32;
var<workgroup> wg_u_idx: u32;
var<workgroup> wg_u_gain: i32;
var<workgroup> wg_bank_pos_jj: array<u32, 4>;
var<workgroup> wg_bank_neg_jj: array<u32, 4>;
var<workgroup> wg_bank_pos_sc: array<i32, 4>;
var<workgroup> wg_bank_neg_sc: array<i32, 4>;
var<workgroup> wg_trace_p: array<i32, 36>;
var<workgroup> wg_trace_u: array<i32, 36>;
var<workgroup> wg_trace_own: array<i32, 36>;

fn bit_is_set(arr_w: u32, bit: u32) -> bool {
  return ((arr_w >> (bit & 31u)) & 1u) != 0u;
}

@compute @workgroup_size(64)
fn main(
  @builtin(workgroup_id) wid: vec3<u32>,
  @builtin(local_invocation_id) lid: vec3<u32>
) {
  let s = wid.x;
  let tid = lid.x;
  if (s >= BP.n_samples) { return; }

  let samp_idx = bm_sample_index(s);
  let ds_base = samp_idx * BP.words_per_sample;
  let raw_lbl = select(0u, ds_buf[BP.off_labels + samp_idx], BP.eval_mode == 0u);
  let label = raw_lbl & 0xFFu;
  let raw_boost = raw_lbl >> 8u;
  let sample_boost: i32 = select(1, i32(raw_boost), raw_boost > 0u);

  if (tid < 24u) { wg_ecc_acc[tid] = 0; }
  if (tid < 10u) { wg_class_scores[tid] = 0; }
  if (tid < 4u) {
    wg_bank_pos_jj[tid] = 0xFFFFFFFFu;
    wg_bank_neg_jj[tid] = 0xFFFFFFFFu;
    wg_bank_pos_sc[tid] = -2147483647;
    wg_bank_neg_sc[tid] = -2147483647;
  }
  if (tid < 36u) {
    wg_trace_p[tid] = -1;
    wg_trace_u[tid] = 0;
    wg_trace_own[tid] = -1;
  }
  workgroupBarrier();

  var active_banks: i32 = 0;

  for (var w: u32 = 0u; w < BP.num_wins; w++) {
    let tap_off = bm_meta[w * 8u + 0u];
    let tap_len = min(bm_meta[w * 8u + 1u], 1600u);
    let slot_off = bm_meta[w * 8u + 2u];
    let bank_w = min(bm_meta[w * 8u + 3u], 1600u);
    let w_off = bm_meta[w * 8u + 4u];

    if (tid < 50u) { wg_used[tid] = 0u; }
    if (tid < 16u) { wg_win_sig[tid] = 0; }

    // Pre-filter active taps for this sample into wg_act_k once per bank (~85% sparsity skip + coalesced slot reads)
    if (tid == 0u) {
      var n_a: u32 = 0u;
      for (var k: u32 = 0u; k < tap_len; k++) {
        let bit_idx = bm_taps[tap_off + k];
        let word = ds_buf[ds_base + (bit_idx >> 5u)];
        if (((word >> (bit_idx & 31u)) & 1u) != 0u) {
          wg_act_k[n_a] = k;
          n_a += 1u;
        }
      }
      wg_u_idx = n_a;
    }
    let n_act = workgroupUniformLoad(&wg_u_idx);

    var loc_pos_sc: i32 = -2147483647;
    var loc_pos_jj: u32 = 0xFFFFFFFFu;
    var loc_neg_sc: i32 = -2147483647;
    var loc_neg_jj: u32 = 0xFFFFFFFFu;

    for (var jj = tid; jj < bank_w; jj += 64u) {
      let g_slot = slot_off + jj;
      let cnt = bm_taps[BP.counts_off + g_slot];
      if (cnt == 0u) {
        wg_prob[jj] = -2147483647;
        continue;
      }
      var score: i32 = 0;
      for (var ai: u32 = 0u; ai < n_act; ai++) {
        let k = wg_act_k[ai];
        score += bm_weights[w_off + k * bank_w + jj];
      }
      let gain = bm_readout[BP.off_gain + g_slot];
      if (gain != 144) {
        score = mwn_golden_div_i32(mwn_golden_mul_lucas_i32(score, gain), 144);
      }
      wg_prob[jj] = score;

      if (BP.eval_mode == 0u) {
        let owner = bm_taps[BP.owners_off + g_slot];
        if (owner == label) {
          if (score > loc_pos_sc || (score == loc_pos_sc && jj < loc_pos_jj)) {
            loc_pos_sc = score;
            loc_pos_jj = jj;
          }
        } else if (owner < 10u) {
          if (score > loc_neg_sc || (score == loc_neg_sc && jj < loc_neg_jj)) {
            loc_neg_sc = score;
            loc_neg_jj = jj;
          }
        }
      }
    }

    if (BP.eval_mode == 0u) {
      wg_red_val[tid] = loc_pos_sc;
      wg_red_idx[tid] = loc_pos_jj;
      wg_red_val2[tid] = loc_neg_sc;
      wg_red_idx2[tid] = loc_neg_jj;
    }
    workgroupBarrier();

    if (BP.eval_mode == 0u && tid == 0u && w < 4u) {
      var bp_sc: i32 = -2147483647;
      var bp_jj: u32 = 0xFFFFFFFFu;
      var bn_sc: i32 = -2147483647;
      var bn_jj: u32 = 0xFFFFFFFFu;
      for (var t: u32 = 0u; t < 64u; t++) {
        let vp = wg_red_val[t];
        let ip = wg_red_idx[t];
        if (ip != 0xFFFFFFFFu && (vp > bp_sc || (vp == bp_sc && ip < bp_jj))) {
          bp_sc = vp; bp_jj = ip;
        }
        let vn = wg_red_val2[t];
        let ineg = wg_red_idx2[t];
        if (ineg != 0xFFFFFFFFu && (vn > bn_sc || (vn == bn_sc && ineg < bn_jj))) {
          bn_sc = vn; bn_jj = ineg;
        }
      }
      wg_bank_pos_jj[w] = bp_jj;
      wg_bank_pos_sc[w] = bp_sc;
      wg_bank_neg_jj[w] = bn_jj;
      wg_bank_neg_sc[w] = bn_sc;
    }

    var bank_fired = false;

    // Authentic 3-Pass Disjoint Zeckendorf Octave KAN Peeling (modesPerPass = 3)
    for (var pass_i: u32 = 0u; pass_i < 3u; pass_i++) {
      var lmax: i32 = 0;
      for (var jj = tid; jj < bank_w; jj += 64u) {
        if (!bit_is_set(wg_used[jj >> 5u], jj)) {
          let pv = wg_prob[jj];
          if (pv > lmax) { lmax = pv; }
        }
      }
      wg_red_val[tid] = lmax;
      workgroupBarrier();
      if (tid == 0u) {
        var mp: i32 = 0;
        for (var t: u32 = 0u; t < 64u; t++) {
          if (wg_red_val[t] > mp) { mp = wg_red_val[t]; }
        }
        wg_u_val = mp;
      }
      let max_p = workgroupUniformLoad(&wg_u_val);
      if (max_p <= 0) { break; }
      bank_fired = true;

      // Exact Golden lateral gate: (max_p * F_11) / F_12 = (max_p * 89) / 144
      let gate = mwn_golden_scale_fib_ratio_i32(max_p, 11u, 12u);
      if (tid < 50u) { wg_blocked[tid] = 0u; }
      workgroupBarrier();

      for (var taken: u32 = 0u; taken < 3u; taken++) {
        var b_val: i32 = -2147483647;
        var b_jj: u32 = 0xFFFFFFFFu;
        for (var jj = tid; jj < bank_w; jj += 64u) {
          let w_idx = jj >> 5u;
          if (!bit_is_set(wg_used[w_idx], jj) && !bit_is_set(wg_blocked[w_idx], jj)) {
            let pv = wg_prob[jj];
            if (pv >= gate && (pv > b_val || (pv == b_val && jj < b_jj))) {
              b_val = pv;
              b_jj = jj;
            }
          }
        }
        wg_red_val[tid] = b_val;
        wg_red_idx[tid] = b_jj;
        workgroupBarrier();

        if (tid == 0u) {
          var best_v: i32 = -2147483647;
          var best_j: u32 = 0xFFFFFFFFu;
          for (var t: u32 = 0u; t < 64u; t++) {
            let vj = wg_red_idx[t];
            let vv = wg_red_val[t];
            if (vj != 0xFFFFFFFFu && (vv > best_v || (vv == best_v && vj < best_j))) {
              best_v = vv;
              best_j = vj;
            }
          }
          wg_u_idx = best_j;
          if (best_j != 0xFFFFFFFFu) {
            wg_used[best_j >> 5u] |= (1u << (best_j & 31u));
            wg_blocked[best_j >> 5u] |= (1u << (best_j & 31u));
            if (best_j > 0u) {
              let jl = best_j - 1u;
              wg_blocked[jl >> 5u] |= (1u << (jl & 31u));
            }
            if (best_j + 1u < bank_w) {
              let jr = best_j + 1u;
              wg_blocked[jr >> 5u] |= (1u << (jr & 31u));
            }
            let scaled_u = mwn_golden_scale_fib_ratio_i32(best_v, 17u, 18u);
            wg_u_gain = max(1, bm_eval_octave_kan(pass_i, scaled_u));
            if (BP.eval_mode == 0u && w < 4u) {
              let tr_i = w * 9u + pass_i * 3u + taken;
              wg_trace_p[tr_i] = i32(pass_i);
              wg_trace_u[tr_i] = scaled_u;
              wg_trace_own[tr_i] = i32(bm_taps[BP.owners_off + slot_off + best_j]);
            }
          }
        }
        let chosen_jj = workgroupUniformLoad(&wg_u_idx);
        if (chosen_jj == 0xFFFFFFFFu) { break; }
        let mg = workgroupUniformLoad(&wg_u_gain);
        let g_slot = slot_off + chosen_jj;

        if (tid < 16u) {
          let wv = bm_readout[g_slot * 16u + tid];
          wg_win_sig[tid] += mwn_golden_mul_lucas_i32(wv, mg);
        } else if (tid < 40u) {
          let e = tid - 16u;
          let ev = bm_readout[BP.off_ecc + g_slot * 24u + e];
          // Fast-path F_10 = 55 via 2-Term Lucas Butterfly mwn_golden_mul_fib_i32
          var contrib: i32 = 0;
          if (ev == 55) { contrib = mwn_golden_mul_fib_i32(10u, mg); }
          else if (ev == -55) { contrib = -mwn_golden_mul_fib_i32(10u, mg); }
          else { contrib = mwn_golden_mul_lucas_i32(ev, mg); }
          wg_ecc_acc[e] += contrib;
        }
        workgroupBarrier();
      }
    }

    // 16-pt Order-4 Fibonacci-Hadamard (a=F_5=5, b=F_4=3) + Golden Window Softmax
    if (bank_fired && tid == 0u) {
      active_banks += 1;
      var spec: array<i32, 16>;
      for (var t: u32 = 0u; t < 16u; t++) {
        spec[t] = wg_win_sig[t] >> 7u;
      }
      for (var len: u32 = 1u; len < 16u; len <<= 1u) {
        let step = len << 1u;
        for (var i: u32 = 0u; i < 16u; i += step) {
          for (var j: u32 = 0u; j < len; j++) {
            let u = spec[i + j];
            let v = spec[i + j + len];
            // Exact Fibonacci-Hadamard order-4 butterfly: 5u + 3v and 3u - 5v via Lucas shifts
            spec[i + j] = ((u << 2u) + u) + ((v << 1u) + v);
            spec[i + j + len] = ((u << 1u) + u) - ((v << 2u) + v);
          }
        }
      }
      // Rank top-4 positive classes among spec[1..10] -> [34, 13, 5, 2]
      var used_c: u32 = 0u;
      for (var r: u32 = 0u; r < 4u; r++) {
        var best_c: i32 = -1;
        var best_m: i32 = 0;
        for (var c: u32 = 0u; c < 10u; c++) {
          if (((used_c >> c) & 1u) == 0u) {
            let m = spec[c + 1u];
            if (m > best_m) { best_m = m; best_c = i32(c); }
          }
        }
        if (best_c >= 0) {
          used_c |= (1u << u32(best_c));
          wg_class_scores[u32(best_c)] += BM_RANK_W[r];
        }
      }
    }
    workgroupBarrier();
  }

  if (tid == 0u) {
    var had_best: i32 = 0;
    var had_peak: i32 = -1;
    var had_second: i32 = -1;
    for (var c: u32 = 0u; c < 10u; c++) {
      let sc = wg_class_scores[c];
      if (sc > had_peak) {
        had_second = had_peak;
        had_peak = sc;
        had_best = i32(c);
      } else if (sc > had_second) {
        had_second = sc;
      }
    }
    let had_margin = had_peak - max(0, had_second);

    // Pack 24-bit word from superposed eccAccum > 0 and run O(1) GPU Golay-24 Syndrome Decode
    var rx_word: u32 = 0u;
    for (var e: u32 = 0u; e < 24u; e++) {
      if (wg_ecc_acc[e] > 0) { rx_word |= (1u << (23u - e)); }
    }
    let gres = bm_golay24_decode(rx_word);
    let ecc_class = gres.x;
    let ecc_status = gres.y;
    let ecc_errs = gres.z;
    let ecc_ok = ecc_class >= 0;
    let good_enough = ecc_ok && had_peak > 0 && ecc_class == had_best;
    let pred_class = select(had_best, ecc_class, ecc_ok);

    if (BP.eval_mode != 0u) {
      let e_base = s * 24u;
      if (BP.out_head_mode == 1u) {
        for (var d: u32 = 0u; d < 24u; d++) {
          bm_out[e_base + d] = select(0, wg_class_scores[d], d < 10u);
        }
      } else {
        for (var e: u32 = 0u; e < 24u; e++) {
          bm_out[e_base + e] = wg_ecc_acc[e];
        }
      }
      let m_base = BP.off_out_meta + s * 8u;
      bm_out[m_base + 0u] = pred_class;
      bm_out[m_base + 1u] = ecc_class;
      bm_out[m_base + 2u] = had_best;
      bm_out[m_base + 3u] = ecc_status;
      bm_out[m_base + 4u] = ecc_errs;
      bm_out[m_base + 5u] = select(0, 1, good_enough);
      bm_out[m_base + 6u] = had_margin;
      bm_out[m_base + 7u] = active_banks;

      let sc_base = BP.off_out_scores + s * 10u;
      for (var c: u32 = 0u; c < 10u; c++) {
        bm_out[sc_base + c] = wg_class_scores[c];
      }
    } else {
      // Train mode: write per-bank large-margin peeling-gate contrastive pairs + balanced KAN trace
      let wrong_or_weak = (pred_class != i32(label)) || !good_enough || (had_margin <= 21);
      let p_base = s * 16u;
      for (var w: u32 = 0u; w < 4u; w++) {
        let jp = wg_bank_pos_jj[w];
        let jn = wg_bank_neg_jj[w];
        let p_pos = wg_bank_pos_sc[w];
        let p_neg = wg_bank_neg_sc[w];
        let gap = p_pos - p_neg;
        // Exact lateral peeling gate F_11 / F_12 = 89 / 144 of the true-class slot
        let gate_p = mwn_golden_scale_fib_ratio_i32(max(0, p_pos), 11u, 12u);
        let gate_intrusion = p_neg >= gate_p;
        var sev: i32 = 0;
        if (jp != 0xFFFFFFFFu && jn != 0xFFFFFFFFu && (wrong_or_weak || gap < BP.margin_target || gate_intrusion)) {
          let deficit = max(64, max(BP.margin_target - gap, p_neg - gate_p + 233));
          let base_sev = clamp(deficit >> 6u, 1, 21);
          sev = min(34, mwn_golden_mul_lucas_i32(base_sev, sample_boost));
        }
        bm_out[p_base + w * 4u + 0u] = bitcast<i32>(jp);
        bm_out[p_base + w * 4u + 1u] = bitcast<i32>(jn);
        bm_out[p_base + w * 4u + 2u] = sev;
        bm_out[p_base + w * 4u + 3u] = gap;
      }

      // Zero-sum balanced KAN trace: only sculpt Octave KAN when BOTH true and rival modes peeled
      var has_true_m = false;
      var has_rival_m = false;
      for (var k: u32 = 0u; k < 36u; k++) {
        if (wg_trace_p[k] >= 0) {
          if (wg_trace_own[k] == i32(label)) { has_true_m = true; }
          else { has_rival_m = true; }
        }
      }
      let kan_sev = select(
        0,
        min(21, mwn_golden_mul_lucas_i32(select(3, 8, pred_class != i32(label)), sample_boost)),
        has_true_m && has_rival_m && ((pred_class != i32(label)) || !good_enough || (had_margin <= 21))
      );
      let tr_base = BP.off_out_meta + s * 144u; // 36 entries * 4 i32
      for (var k: u32 = 0u; k < 36u; k++) {
        let p_k = wg_trace_p[k];
        let own_k = wg_trace_own[k];
        bm_out[tr_base + k * 4u + 0u] = p_k;
        bm_out[tr_base + k * 4u + 1u] = wg_trace_u[k];
        bm_out[tr_base + k * 4u + 2u] = select(0, 1, own_k == i32(label));
        bm_out[tr_base + k * 4u + 3u] = select(0, kan_sev, p_k >= 0);
      }
    }
  }
}
`;

const WGSL_BM_SCULPT = /* wgsl */ `
${WGSL_BM_COMMON}

var<workgroup> wg_hits_s: array<u32, 256>;
var<workgroup> wg_hits_sig: array<i32, 256>;
var<workgroup> wg_hit_cnt: u32;
var<workgroup> wg_gain_grad: i32;
var<workgroup> wg_red_sum: array<i32, 64>;
var<workgroup> wg_u_sum: i32;

var<private> BM_KAN_INIT_Y: array<i32, 27> = array<i32, 27>(
  0, 1, 3, 8, 21, 55, 144, 377, 987,
  0, 1, 2, 5, 13, 34, 89, 233, 610,
  0, 0, 1, 3, 8, 21, 55, 144, 377
);

@compute @workgroup_size(64)
fn bm_sculpt_slots(
  @builtin(workgroup_id) wid: vec3<u32>,
  @builtin(local_invocation_id) lid: vec3<u32>
) {
  let g_slot = wid.x;
  let tid = lid.x;
  if (BP.train_slots == 0u || g_slot >= BP.total_slots) { return; }
  if (bm_taps[BP.counts_off + g_slot] == 0u) { return; }

  // Locate bank w and local slot jj uniformly across the workgroup
  var w_found: u32 = 0u;
  var jj: u32 = 0u;
  var bank_w: u32 = 1u;
  for (var w: u32 = 0u; w < BP.num_wins; w++) {
    let so = bm_meta[w * 8u + 2u];
    let bw = bm_meta[w * 8u + 3u];
    if (g_slot >= so && g_slot < so + bw) {
      w_found = w;
      jj = g_slot - so;
      bank_w = bw;
      break;
    }
  }

  let tap_off = bm_meta[w_found * 8u + 0u];
  let tap_len = bm_meta[w_found * 8u + 1u];
  let w_off = bm_meta[w_found * 8u + 4u];
  let p_len = bm_meta[w_found * 8u + 5u];
  let c_len = bm_meta[w_found * 8u + 6u];

  if (tid == 0u) {
    var cnt: u32 = 0u;
    var g_grad: i32 = 0;
    for (var s: u32 = 0u; s < BP.n_samples; s++) {
      let pb = s * 16u + w_found * 4u;
      let sev = bm_out[pb + 2u];
      if (sev <= 0) { continue; }
      let jp = bitcast<u32>(bm_out[pb + 0u]);
      let jn = bitcast<u32>(bm_out[pb + 1u]);
      if (jp == jj && cnt < 256u) {
        wg_hits_s[cnt] = bm_sample_index(s);
        wg_hits_sig[cnt] = sev;
        cnt += 1u;
        g_grad += sev;
      } else if (jn == jj && cnt < 256u) {
        wg_hits_s[cnt] = bm_sample_index(s);
        wg_hits_sig[cnt] = -sev;
        cnt += 1u;
        g_grad -= sev;
      }
    }
    wg_hit_cnt = cnt;
    wg_gain_grad = g_grad;
  }

  let hit_cnt = workgroupUniformLoad(&wg_hit_cnt);
  if (hit_cnt == 0u) { return; }

  let div_w = max(3, BP.grad_div_w);

  for (var k = tid; k < tap_len; k += 64u) {
    let bit_idx = bm_taps[tap_off + k];
    let word_off = bit_idx >> 5u;
    let bit_sh = bit_idx & 31u;
    var grad: i32 = 0;
    for (var hi: u32 = 0u; hi < hit_cnt; hi++) {
      let samp_idx = wg_hits_s[hi];
      let sig = wg_hits_sig[hi];
      let bit_on = ((ds_buf[samp_idx * BP.words_per_sample + word_off] >> bit_sh) & 1u) != 0u;
      if (sig > 0) {
        if (bit_on) { grad += sig; }
        else { grad -= max(1, sig >> 3u); }
      } else {
        if (bit_on) { grad += sig; }
        else { grad += max(1, (-sig) >> 3u); }
      }
    }
    if (grad != 0) {
      let w_idx = w_off + k * bank_w + jj;
      let rem_idx = BP.weight_rem_off + w_idx;
      let tot = bm_weights[rem_idx] + grad;
      let qr = mwn_golden_divrem_i32(tot, div_w);
      bm_weights[rem_idx] = qr.y;
      if (qr.x != 0) {
        let step = clamp(qr.x, -5, 5);
        let is_px = k < p_len;
        let lo_cap = select(-89, -144, is_px);
        let hi_cap = select(377, 610, is_px);
        bm_weights[w_idx] = clamp(bm_weights[w_idx] + step, lo_cap, hi_cap);
      }
    }
  }
  workgroupBarrier();

  // Soft Fibonacci Quantum Conservation on pixel weights (F_19 = 4181)
  if (BP.quantum_conserve != 0u && p_len > 0u) {
    var lsum: i32 = 0;
    for (var k = tid; k < p_len; k += 64u) {
      let wv = bm_weights[w_off + k * bank_w + jj];
      if (wv > 0) { lsum += wv; }
    }
    wg_red_sum[tid] = lsum;
    workgroupBarrier();
    if (tid == 0u) {
      var psum: i32 = 0;
      for (var t: u32 = 0u; t < 64u; t++) { psum += wg_red_sum[t]; }
      wg_u_sum = psum;
    }
    let pos_sum = workgroupUniformLoad(&wg_u_sum);
    if (pos_sum > 0 && (pos_sum > BP.quantum_pos + 377 || pos_sum < BP.quantum_pos - 377)) {
      for (var k = tid; k < p_len; k += 64u) {
        let w_idx = w_off + k * bank_w + jj;
        let wv = bm_weights[w_idx];
        if (wv > 0) {
          let scaled = i32(mwn_golden_div_u32(mwn_golden_mul_fib_u32(19u, u32(wv)), u32(pos_sum)));
          bm_weights[w_idx] = clamp(max(1, scaled), 1, 610);
        }
      }
    }
    workgroupBarrier();
  }

  // Soft Fibonacci Quantum Conservation on curvature weights (F_17 = 1597)
  if (BP.quantum_conserve != 0u && c_len > 0u) {
    var lsum_c: i32 = 0;
    for (var k = tid; k < c_len; k += 64u) {
      let wv = bm_weights[w_off + (p_len + k) * bank_w + jj];
      if (wv > 0) { lsum_c += wv; }
    }
    wg_red_sum[tid] = lsum_c;
    workgroupBarrier();
    if (tid == 0u) {
      var csum: i32 = 0;
      for (var t: u32 = 0u; t < 64u; t++) { csum += wg_red_sum[t]; }
      wg_u_sum = csum;
    }
    let pos_csum = workgroupUniformLoad(&wg_u_sum);
    if (pos_csum > 0 && (pos_csum > BP.quantum_curv + 233 || pos_csum < BP.quantum_curv - 233)) {
      for (var k = tid; k < c_len; k += 64u) {
        let w_idx = w_off + (p_len + k) * bank_w + jj;
        let wv = bm_weights[w_idx];
        if (wv > 0) {
          let scaled = i32(mwn_golden_div_u32(mwn_golden_mul_fib_u32(17u, u32(wv)), u32(pos_csum)));
          bm_weights[w_idx] = clamp(max(1, scaled), 1, 377);
        }
      }
    }
    workgroupBarrier();
  }

  // Per-Slot Golden Resonance Gain Update in [F_11 = 89 .. F_13 = 233] around F_12 = 144
  if (tid == 0u && wg_gain_grad != 0) {
    let gr_idx = BP.off_gain_rem + g_slot;
    let tot_g = bm_readout[gr_idx] + wg_gain_grad;
    let qr_g = mwn_golden_divrem_i32(tot_g, max(8, BP.grad_div_gain));
    bm_readout[gr_idx] = qr_g.y;
    if (qr_g.x != 0) {
      let cur_g = bm_readout[BP.off_gain + g_slot];
      bm_readout[BP.off_gain + g_slot] = clamp(cur_g + clamp(qr_g.x, -5, 5), 89, 233);
    }
  }
}

@compute @workgroup_size(32)
fn bm_sculpt_kan(@builtin(local_invocation_id) lid: vec3<u32>) {
  let tid = lid.x;
  if (BP.train_kan == 0u) { return; }

  if (tid < 27u) {
    let qr_tk = mwn_golden_divrem_u32(tid, 9u);
    let pass_i = qr_tk.x;
    let knot = qr_tk.y;
    if (knot > 0u) {
      var acc: i32 = 0;
      for (var s: u32 = 0u; s < BP.n_samples; s++) {
        let tr_base = BP.off_out_meta + s * 144u;
        // Count true vs rival modes on this pass_i for exact per-sample zero-sum balance
        var n_true: i32 = 0;
        var n_rival: i32 = 0;
        for (var m: u32 = 0u; m < 36u; m++) {
          let sev = bm_out[tr_base + m * 4u + 3u];
          if (sev <= 0) { continue; }
          if (u32(bm_out[tr_base + m * 4u + 0u]) != pass_i) { continue; }
          if (bm_out[tr_base + m * 4u + 2u] != 0) { n_true += 1; }
          else { n_rival += 1; }
        }
        if (n_true == 0 || n_rival == 0) { continue; }

        for (var m: u32 = 0u; m < 36u; m++) {
          let sev = bm_out[tr_base + m * 4u + 3u];
          if (sev <= 0) { continue; }
          if (u32(bm_out[tr_base + m * 4u + 0u]) != pass_i) { continue; }
          let u = clamp(bm_out[tr_base + m * 4u + 1u], 0, 2584);
          let is_true = bm_out[tr_base + m * 4u + 2u];
          var br: u32 = 0u;
          for (var j: u32 = 0u; j < 7u; j++) {
            if (u > BM_KAN_KNOTS_X[j + 1u]) { br = j + 1u; }
          }
          if (br == knot || br + 1u == knot) {
            let x0 = BM_KAN_KNOTS_X[br];
            let span = max(1, BM_KAN_KNOTS_X[br + 1u] - x0);
            let alpha = mwn_golden_div_i32((u - x0) << 6u, span);
            let hw = select(64 - alpha, alpha, knot == br + 1u);
            let bal_w = select(-n_true, n_rival, is_true != 0);
            let delta = mwn_golden_mul_lucas_i32(mwn_golden_mul_lucas_i32(sev, hw), bal_w) >> 5u;
            acc += delta;
          }
        }
      }
      if (acc != 0) {
        let r_idx = BP.off_kan_rem + tid;
        let tot = bm_readout[r_idx] + acc;
        let qr = mwn_golden_divrem_i32(tot, max(34, BP.grad_div_kan));
        bm_readout[r_idx] = qr.y;
        if (qr.x != 0) {
          let y_init = BM_KAN_INIT_Y[tid];
          let lo_y = max(select(1, 0, y_init == 0), y_init >> 1u);
          let hi_y = min(1597, y_init + (y_init >> 1u) + 3);
          let cur = bm_readout[BP.off_kan_y + tid];
          bm_readout[BP.off_kan_y + tid] = clamp(cur + clamp(qr.x, -5, 5), lo_y, hi_y);
        }
      }
    }
  }
  workgroupBarrier();

  // Enforce monotonic non-decreasing Octave KAN curves per pass (y[0]=0 <= y[1] <= ... <= y[8])
  if (tid == 0u) {
    for (var p: u32 = 0u; p < 3u; p++) {
      let kb = BP.off_kan_y + p * 9u;
      bm_readout[kb] = 0;
      for (var k: u32 = 1u; k < 9u; k++) {
        let prev = bm_readout[kb + k - 1u];
        let cur = bm_readout[kb + k];
        if (cur < prev) { bm_readout[kb + k] = prev; }
      }
    }
  }
}
`;

// ============================================================================
// MODE 2: GPU PARALLEL DUAL-BRAIN GOLAY-24 SUPERPOSITION & ARBITER SHADER
// ============================================================================

const WGSL_DUAL_GOLAY_FUSE = /* wgsl */ `
${WGSL_MWN_GOLDEN_ARITH}
${WGSL_GOLAY24_FUNCS}

struct FuseParams {
  n_samples: u32,
  bm_weight_ord: u32,      // e.g. 17 -> F_17 = 1597
  mlp_weight_ord: u32,     // e.g. 16 -> F_16 = 987
  margin_thresh: i32,      // e.g. 8 -> F_6
  golay_cb_off: u32,
  golay_syn_off: u32,
  golay_msg_off: u32,
  disagree_boost: i32,     // e.g. 2 (F_3) or 3 (F_4)
};

@group(0) @binding(0) var<uniform> FP: FuseParams;
@group(0) @binding(1) var<storage, read> bm_ecc: array<i32>;
@group(0) @binding(2) var<storage, read> bm_meta: array<i32>;
@group(0) @binding(3) var<storage, read> mlp_shot: array<i32>;
@group(0) @binding(4) var<storage, read> golay_tbl: array<u32>;
@group(0) @binding(5) var<storage, read_write> out_fused: array<i32>;
@group(0) @binding(6) var<storage, read_write> out_meta: array<i32>;

var<workgroup> wg_b: array<i32, 24>;
var<workgroup> wg_m: array<i32, 24>;
var<workgroup> wg_sup: array<i32, 24>;
var<workgroup> wg_max_bm: i32;
var<workgroup> wg_max_mlp: i32;

fn fuse_golay24_decode(word24: u32) -> vec3<i32> {
  let syn = golay24_syndrome_u32(word24);
  let err_mask = bitcast<i32>(golay_tbl[FP.golay_syn_off + syn]);
  if (err_mask < 0) { return vec3<i32>(-1, 3, -1); }
  let corr_word = word24 ^ u32(err_mask);
  let errs = i32(countOneBits(u32(err_mask)));
  let msg12 = (corr_word >> 12u) & 0xFFFu;
  let cls = bitcast<i32>(golay_tbl[FP.golay_msg_off + msg12]);
  if (cls < 0) { return vec3<i32>(-1, 2, errs); }
  return vec3<i32>(cls, select(1, 0, errs == 0), errs);
}

fn fuse_nearest_class(vec_src: ptr<function, array<i32, 24>>) -> i32 {
  var best_c: i32 = 0;
  var best_a: i32 = -2147483647;
  for (var c: u32 = 0u; c < 10u; c++) {
    var al: i32 = 0;
    let cb_base = FP.golay_cb_off + c * 24u;
    for (var d: u32 = 0u; d < 24u; d++) {
      let dir = bitcast<i32>(golay_tbl[cb_base + d]);
      al += select(-(*vec_src)[d], (*vec_src)[d], dir > 0);
    }
    if (al > best_a) { best_a = al; best_c = i32(c); }
  }
  return best_c;
}

@compute @workgroup_size(32)
fn main(
  @builtin(workgroup_id) wid: vec3<u32>,
  @builtin(local_invocation_id) lid: vec3<u32>
) {
  let s = wid.x;
  let tid = lid.x;
  if (s >= FP.n_samples) { return; }

  if (tid < 24u) {
    wg_b[tid] = bm_ecc[s * 24u + tid];
    wg_m[tid] = mlp_shot[s * 24u + tid];
  }
  workgroupBarrier();

  if (tid == 0u) {
    var mb: i32 = 1;
    var mm: i32 = 1;
    for (var d: u32 = 0u; d < 24u; d++) {
      let ab = abs(wg_b[d]);
      let am = abs(wg_m[d]);
      if (ab > mb) { mb = ab; }
      if (am > mm) { mm = am; }
    }
    wg_max_bm = mb;
    wg_max_mlp = mm;
  }
  workgroupBarrier();

  if (tid < 24u) {
    let mb = wg_max_bm;
    let mm = wg_max_mlp;
    var b_sh: u32 = 0u;
    while ((mb >> b_sh) > 65536) { b_sh += 1u; }
    var m_sh: u32 = 0u;
    while ((mm >> m_sh) > 65536) { m_sh += 1u; }
    let mb_s = max(1, mb >> b_sh);
    let mm_s = max(1, mm >> m_sh);
    // Golden-weighted superposition via Lucas Butterfly F_k multiply + Zeckendorf division (overflow-safe)
    let b_scaled = mwn_golden_div_i32(mwn_golden_mul_fib_i32(FP.bm_weight_ord, wg_b[tid] >> b_sh), mb_s);
    let m_scaled = mwn_golden_div_i32(mwn_golden_mul_fib_i32(FP.mlp_weight_ord, wg_m[tid] >> m_sh), mm_s);
    let sup = b_scaled + m_scaled;
    wg_sup[tid] = sup;
    out_fused[s * 24u + tid] = sup;
  }
  workgroupBarrier();

  if (tid == 0u) {
    let bm_pred = bm_meta[s * 8u + 0u];
    let bm_good = bm_meta[s * 8u + 5u];
    let bm_margin = bm_meta[s * 8u + 6u];

    var mlp_arr: array<i32, 24>;
    var sup_arr: array<i32, 24>;
    var mlp_w: u32 = 0u;
    var sup_w: u32 = 0u;
    for (var d: u32 = 0u; d < 24u; d++) {
      mlp_arr[d] = wg_m[d];
      sup_arr[d] = wg_sup[d];
      if (wg_m[d] >= 0) { mlp_w |= (1u << (23u - d)); }
      if (wg_sup[d] >= 0) { sup_w |= (1u << (23u - d)); }
    }

    let m_res = fuse_golay24_decode(mlp_w);
    let mlp_pred = select(fuse_nearest_class(&mlp_arr), m_res.x, m_res.x >= 0);
    let mlp_status = m_res.y;

    let f_res = fuse_golay24_decode(sup_w);
    let fused_pred = select(fuse_nearest_class(&sup_arr), f_res.x, f_res.x >= 0);
    let fused_status = f_res.y;
    let fused_errs = f_res.z;

    let dual_agree = (bm_pred == mlp_pred) && (bm_good != 0) && (mlp_status <= 1);
    let sel_pred = select(fused_pred, bm_pred, (bm_good != 0) && (bm_margin > FP.margin_thresh));
    let boost_val = select(FP.disagree_boost, 1, dual_agree);

    let mo = s * 8u;
    out_meta[mo + 0u] = fused_pred;
    out_meta[mo + 1u] = fused_status;
    out_meta[mo + 2u] = fused_errs;
    out_meta[mo + 3u] = select(0, 1, dual_agree);
    out_meta[mo + 4u] = sel_pred;
    out_meta[mo + 5u] = mlp_pred;
    out_meta[mo + 6u] = mlp_status;
    out_meta[mo + 7u] = boost_val;
  }
}
`;

// ============================================================================
// WEBGPU ENGINE CLASS (PERSISTENT DATASETS, MULTI-BATCH RING, BM CACHE)
// ============================================================================

export class GoldenNeuralWebGPUEngine {
  constructor(device, config = {}, sharedHost = null) {
    this.device = device;
    this.config = { ...DEFAULT_GPU_CONFIG, ...config };
    this._ownsShared = !sharedHost;
    this._buffers = {};
    this._layout = null;
    this._specWritePtr = 0;
    this._specSamplesSeen = 0;

    if (sharedHost) {
      this.codebook = sharedHost.codebook;
      this._compiled = sharedHost._compiled;
      this._pipelines = sharedHost._pipelines;
      this._bmPipelines = sharedHost._bmPipelines;
      this._fusePipeline = sharedHost._fusePipeline;
      this._bgl = sharedHost._bgl;
      this._bmBgl = sharedHost._bmBgl;
      this._fuseBgl = sharedHost._fuseBgl;
      this._dsCache = sharedHost._dsCache;
      this._bmCache = sharedHost._bmCache;
      this._golayU32 = sharedHost._golayU32;
      this._golaySynLutU32 = sharedHost._golaySynLutU32;
      this._golayMsgToClassU32 = sharedHost._golayMsgToClassU32;
      this._golayTblGpuBuf = sharedHost._golayTblGpuBuf;
      return;
    }

    this.codebook = createGolayClassCodebook(10);
    this._compiled = false;
    this._pipelines = null;
    this._bgl = null;
    this._dsCache = new Map();
    this._bmCache = new Map();
    this._golayU32 = (() => {
      const g = new Int32Array(240);
      for (let c = 0; c < 10; c++) {
        const bits = this.codebook.encodeClass(c);
        for (let d = 0; d < 24; d++) g[c * 24 + d] = bits[d] === 1 ? 1 : -1;
      }
      return new Uint32Array(g.buffer);
    })();
    this._golaySynLutU32 = (() => {
      const lut = new Int32Array(4096).fill(-1);
      lut[0] = 0;
      for (let i = 0; i < 24; i++) {
        const e1 = 1 << i;
        lut[computeGolay24Syndrome(e1)] = e1;
        for (let j = i + 1; j < 24; j++) {
          const e2 = e1 | (1 << j);
          lut[computeGolay24Syndrome(e2)] = e2;
          for (let k = j + 1; k < 24; k++) {
            const e3 = e2 | (1 << k);
            lut[computeGolay24Syndrome(e3)] = e3;
          }
        }
      }
      return new Uint32Array(lut.buffer);
    })();
    this._golayMsgToClassU32 = (() => {
      const lut = new Int32Array(4096).fill(-1);
      for (let c = 0; c < this.codebook.classMessages.length; c++) {
        lut[this.codebook.classMessages[c] & 0xFFF] = c;
      }
      return new Uint32Array(lut.buffer);
    })();
    this._golayTblGpuBuf = null;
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
        { binding: 5, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
        { binding: 6, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } }
      ]
    });
    const layout = dev.createPipelineLayout({ bindGroupLayouts: [bgl] });

    const bmBgl = dev.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'uniform', hasDynamicOffset: true } },
        { binding: 1, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'read-only-storage' } },
        { binding: 2, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'read-only-storage' } },
        { binding: 3, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'read-only-storage' } },
        { binding: 4, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
        { binding: 5, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
        { binding: 6, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } }
      ]
    });
    const bmLayout = dev.createPipelineLayout({ bindGroupLayouts: [bmBgl] });

    const fuseBgl = dev.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'uniform' } },
        { binding: 1, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'read-only-storage' } },
        { binding: 2, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'read-only-storage' } },
        { binding: 3, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'read-only-storage' } },
        { binding: 4, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'read-only-storage' } },
        { binding: 5, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
        { binding: 6, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } }
      ]
    });
    const fuseLayout = dev.createPipelineLayout({ bindGroupLayouts: [fuseBgl] });

    const compileMod = async (code, label) => {
      const mod = dev.createShaderModule({ code });
      if (mod.getCompilationInfo) {
        const info = await mod.getCompilationInfo();
        const errs = info.messages.filter((m) => m.type === 'error');
        if (errs.length > 0) {
          throw new Error(`WGSL compile error (${label}): ${errs.map((e) => `L${e.lineNum}: ${e.message}`).join(' | ')}`);
        }
      }
      return mod;
    };

    const [m0, m1, m2, mMid, m3, mKan, m4, m5, m6, mBmPeel, mBmSculpt, mFuse] = await Promise.all([
      compileMod(WGSL_PASS0_PRE_KAN, 'pass0_pre_kan'),
      compileMod(WGSL_PASS1_FWD_L1, 'pass1_fwd_l1'),
      compileMod(WGSL_PASS2_ACT_ATTN, 'pass2_act_attn'),
      compileMod(WGSL_DENSE_MID, 'dense_mid'),
      compileMod(WGSL_PASS3_OUT_HEAD, 'pass3_out_head'),
      compileMod(WGSL_KAN_BWD_UPD, 'kan_bwd_upd'),
      compileMod(WGSL_PASS4_UPD_L2, 'pass4_upd_l2'),
      compileMod(WGSL_PASS5_UPD_L1, 'pass5_upd_l1'),
      compileMod(WGSL_PASS6_BIASES_GEOM_SPECTRAL, 'pass6_bias_geom_spec'),
      compileMod(WGSL_BM_PEEL_INFER, 'bm_peel_infer'),
      compileMod(WGSL_BM_SCULPT, 'bm_sculpt'),
      compileMod(WGSL_DUAL_GOLAY_FUSE, 'dual_golay_fuse')
    ]);

    const pipe = (module, entryPoint = 'main') =>
      dev.createComputePipeline({ layout, compute: { module, entryPoint } });

    this._bgl = bgl;
    this._bmBgl = bmBgl;
    this._fuseBgl = fuseBgl;
    this._pipelines = {
      preKan: pipe(m0),
      fwdL1: pipe(m1),
      actAttn: pipe(m2),
      denseFwd: [null, pipe(mMid, 'dense_fwd_1'), pipe(mMid, 'dense_fwd_2'), pipe(mMid, 'dense_fwd_3'), pipe(mMid, 'dense_fwd_4')],
      denseBwd: [null, pipe(mMid, 'dense_bwd_1'), pipe(mMid, 'dense_bwd_2'), pipe(mMid, 'dense_bwd_3'), pipe(mMid, 'dense_bwd_4')],
      denseUpd: [null, pipe(mMid, 'dense_upd_1'), pipe(mMid, 'dense_upd_2'), pipe(mMid, 'dense_upd_3'), pipe(mMid, 'dense_upd_4')],
      outHead: pipe(m3),
      act0Bwd: pipe(mKan, 'act0_bwd'),
      kanBwd: [
        pipe(mKan, 'kan_bwd_0'),
        pipe(mKan, 'kan_bwd_1'),
        pipe(mKan, 'kan_bwd_2'),
        pipe(mKan, 'kan_bwd_3'),
        pipe(mKan, 'kan_bwd_4')
      ],
      kanUpd: [
        pipe(mKan, 'kan_upd_0'),
        pipe(mKan, 'kan_upd_1'),
        pipe(mKan, 'kan_upd_2'),
        pipe(mKan, 'kan_upd_3'),
        pipe(mKan, 'kan_upd_4')
      ],
      updL2: pipe(m4),
      updL1: pipe(m5),
      updBiasGeom: pipe(m6, 'update_biases_and_geom'),
      fwhtSpec: pipe(m6, 'analyze_fwht_spectrum')
    };

    this._bmPipelines = {
      peelInfer: dev.createComputePipeline({ layout: bmLayout, compute: { module: mBmPeel, entryPoint: 'main' } }),
      sculptSlots: dev.createComputePipeline({ layout: bmLayout, compute: { module: mBmSculpt, entryPoint: 'bm_sculpt_slots' } }),
      sculptKan: dev.createComputePipeline({ layout: bmLayout, compute: { module: mBmSculpt, entryPoint: 'bm_sculpt_kan' } })
    };
    this._fusePipeline = dev.createComputePipeline({
      layout: fuseLayout,
      compute: { module: mFuse, entryPoint: 'main' }
    });

    // Persistent GPU Golay-24 tables (240 cb + 4096 synLut + 4096 msgToClass)
    const golayTblU32 = new Uint32Array(240 + 4096 + 4096);
    golayTblU32.set(this._golayU32, 0);
    golayTblU32.set(this._golaySynLutU32, 240);
    golayTblU32.set(this._golayMsgToClassU32, 240 + 4096);
    this._golayTblGpuBuf = dev.createBuffer({
      size: golayTblU32.byteLength,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST
    });
    dev.queue.writeBuffer(this._golayTblGpuBuf, 0, golayTblU32);
    this._compiled = true;
  }

  _getOrUploadDatasetSplits(trainPrepared, valPrepared, testPrepared, arch) {
    const family = arch === 'deform_2d' ? 'deform_2d' : 'flat';
    const fp = computeDatasetFingerprint(trainPrepared, valPrepared, testPrepared);
    const cacheKey = `${fp}|${family}`;
    const existing = this._dsCache.get(cacheKey);
    if (existing) {
      // Ensure train labels are clean (boost=0 -> 1x) when reusing cached dataset
      if (existing.dsTrain.hasBoost) {
        const clean = new Uint32Array(trainPrepared.length);
        for (let i = 0; i < trainPrepared.length; i++) clean[i] = trainPrepared[i].label & 0xFF;
        this.device.queue.writeBuffer(existing.dsTrain.gpuBuf, existing.dsTrain.offLabels * 4, clean);
        existing.dsTrain.hasBoost = false;
      }
      return existing;
    }

    const dev = this.device;
    const makeDatasetBuf = (prep) => {
      const pack = packSamplesForGPU(prep, arch);
      const offLabels = pack.packed.length;
      const offGolay = offLabels + pack.labels.length;
      const bufData = new Uint32Array(offGolay + 240);
      bufData.set(pack.packed, 0);
      bufData.set(pack.labels, offLabels);
      bufData.set(this._golayU32, offGolay);
      const gpuBuf = dev.createBuffer({
        size: Math.max(16, bufData.byteLength),
        usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST
      });
      dev.queue.writeBuffer(gpuBuf, 0, bufData);
      return {
        gpuBuf, offLabels, offGolay,
        count: pack.labels.length,
        wordsPerSample: pack.wordsPerSample,
        inDim: pack.inDim,
        numPlanes: pack.numPlanes,
        hasBoost: false
      };
    };

    const entry = {
      cacheKey,
      dsTrain: makeDatasetBuf(trainPrepared),
      dsVal: makeDatasetBuf(valPrepared),
      dsTest: makeDatasetBuf(testPrepared)
    };
    if (this._dsCache.size >= 16) {
      const oldestKey = this._dsCache.keys().next().value;
      const old = this._dsCache.get(oldestKey);
      old.dsTrain.gpuBuf.destroy();
      old.dsVal.gpuBuf.destroy();
      old.dsTest.gpuBuf.destroy();
      this._dsCache.delete(oldestKey);
    }
    this._dsCache.set(cacheKey, entry);
    return entry;
  }

  /**
   * Packs per-sample integer training boosts (e.g., 1 for Dual-ECC agreement, 2 or 3 for
   * disagreement) into the upper bits of the training label words directly on GPU.
   */
  setTrainSampleBoosts(boostArray) {
    const ds = this._buffers?.dsTrain;
    const prep = this._trainPrepared;
    if (!ds || !prep) return;
    const N = prep.length;
    const packed = new Uint32Array(N);
    for (let i = 0; i < N; i++) {
      const b = boostArray ? Math.max(1, Math.min(8, boostArray[i] | 0)) : 1;
      packed[i] = ((prep[i].label & 0xFF) | ((b > 1 ? b : 0) << 8)) >>> 0;
    }
    this.device.queue.writeBuffer(ds.gpuBuf, ds.offLabels * 4, packed);
    ds.hasBoost = Boolean(boostArray);
  }

  setup(trainPrepared, valPrepared, testPrepared, configOverride = {}) {
    this.config = { ...this.config, ...configOverride };
    const cfg = this.config;
    const arch = cfg.arch;
    this.releaseWeightBuffers();

    this._trainPrepared = trainPrepared;
    this._valPrepared = valPrepared;
    this._testPrepared = testPrepared;

    if (arch === 'unified_bm') {
      return this._setupBoltzmannBus(trainPrepared, valPrepared, testPrepared);
    }

    const dev = this.device;
    const dsEntry = this._getOrUploadDatasetSplits(trainPrepared, valPrepared, testPrepared, arch);
    const { dsTrain, dsVal, dsTest } = dsEntry;

    const snap16 = (v, lo = 32, hi = 1024) => Math.max(lo, Math.min(hi, ((v | 0) >> 4) << 4));
    const H0 = arch === 'deform_2d' ? (16 * cfg.tokenChannels) : snap16(cfg.hiddenDim, 64, 1024);
    const numLayers = Math.max(1, Math.min(5, cfg.numLayers | 0));
    const widths = [
      H0,
      snap16(cfg.hiddenDim2, 32, 1024),
      snap16(cfg.hiddenDim3, 32, 1024),
      snap16(cfg.hiddenDim4, 32, 1024),
      snap16(cfg.hiddenDim5, 32, 1024)
    ];
    const topDim = widths[numLayers - 1];
    const inDim = dsTrain.inDim;
    const numPlanes = dsTrain.numPlanes;
    const extraBlocks = Math.max(0, numPlanes - 1);
    const tapsPerCh = 49 + 36 * extraBlocks;
    const outHeadMode = cfg.outputHeadMode === 'direct10' ? 1 : 0;
    const outDims = outHeadMode === 1 ? 10 : 24;

    let tape1Len = 0;
    let maxOffset = 0;
    if (arch === 'tape_1d') {
      const stride = Math.max(64, Math.min(inDim, cfg.tapeStride | 0));
      tape1Len = inDim + (H0 - 1) * stride + 64;
      maxOffset = tape1Len - inDim - 2;
    } else if (arch === 'global_mlp') {
      tape1Len = H0 * inDim;
    } else {
      tape1Len = H0 * tapsPerCh;
    }

    const midWLen = [1, 1, 1, 1];
    const midBLen = [1, 1, 1, 1];
    for (let l = 1; l < numLayers; l++) {
      midWLen[l - 1] = widths[l] * widths[l - 1];
      midBLen[l - 1] = widths[l];
    }
    const tape2Len = outDims * topDim;
    const tokenChannels = arch === 'deform_2d' ? cfg.tokenChannels : Math.max(1, (H0 / 16) | 0);

    // Build 5-bit mask of layers carrying 16-token 9-knot KAN-QKV self-attention
    let kanLayerMask = 0;
    if (cfg.enableKanQkv) {
      kanLayerMask |= 1;
      for (let l = 1; l < numLayers; l++) {
        const isFinal = l === numLayers - 1;
        if (!isFinal && cfg.kanBetweenLayers) kanLayerMask |= (1 << l);
        if (isFinal && cfg.kanAfterFinal) kanLayerMask |= (1 << l);
      }
    }
    const kanChPerLayer = widths.map((w, l) => (l === 0 ? tokenChannels : Math.max(1, (w / 16) | 0)));
    const kanCounts = [1, 1, 1, 1, 1];
    const wgUpdKan = [1, 1, 1, 1, 1];
    for (let l = 0; l < numLayers; l++) {
      const need = ((kanLayerMask & (1 << l)) !== 0) || (l === 0 && arch === 'deform_2d' && cfg.kanBeforeDeform);
      if (need) {
        kanCounts[l] = 3 * kanChPerLayer[l] * 9;
        wgUpdKan[l] = Math.ceil(kanCounts[l] / 64);
      }
    }
    const anyKan = kanLayerMask !== 0 || (arch === 'deform_2d' && cfg.kanBeforeDeform);

    // Unified weight buffer offsets
    let wOff = 0;
    const offW1 = wOff; wOff += tape1Len;
    const offB1 = wOff; wOff += H0;
    const offWMid = [0, 0, 0, 0];
    const offBMid = [0, 0, 0, 0];
    for (let k = 0; k < 4; k++) {
      offWMid[k] = wOff; wOff += midWLen[k];
      offBMid[k] = wOff; wOff += midBLen[k];
    }
    const offW2 = wOff; wOff += tape2Len;
    const offB2 = wOff; wOff += outDims;
    const offKanAll = [0, 0, 0, 0, 0];
    for (let l = 0; l < 5; l++) {
      offKanAll[l] = wOff;
      wOff += kanCounts[l];
    }
    const offKan = offKanAll[0];
    const offKanMid = [offKanAll[1], offKanAll[2], offKanAll[3], offKanAll[4]];
    const totalWeightCells = wOff;

    const offOffsets = totalWeightCells;
    const offGeom = offOffsets + H0 * 2;
    const offLayerCaps = offGeom + 80;
    const totalValLen = offLayerCaps + 8;

    const offRemGeom = totalWeightCells;
    const offRemCaps = offRemGeom + Math.max(H0, 48);
    const totalRemLen = offRemCaps + 8;

    // Deterministic pure-integer Dirty Dorf initialization (Murmur3 or Kronecker-Phi)
    const wPackedInit = new Uint32Array(totalWeightCells * 4);
    const wValInit = new Int32Array(totalValLen);
    let rng = ((cfg.seed | 0) * 2654435761) >>> 0;
    let kronA = ((cfg.seed | 0) * 1597) >>> 0;
    let kronB = ((cfg.seed | 0) * 2584 + 0x517cc1b7) >>> 0;
    const useKron = cfg.initMode === 'golden_kronecker';
    const nextBucket = (buckets) => {
      if (useKron) {
        kronA = (kronA + 0x9E3779B9) >>> 0;
        kronB = (kronB + 0xBB67AE85) >>> 0;
        const frac16 = ((kronA ^ (kronB >>> 3)) >>> 16) & 0xFFFF;
        return (frac16 * buckets) >>> 16;
      }
      rng = (rng + 0x9E3779B9) | 0;
      let z = rng;
      z = Math.imul(z ^ (z >>> 16), 0x85ebca6b);
      z = Math.imul(z ^ (z >>> 13), 0xc2b2ae35);
      return ((z ^ (z >>> 16)) >>> 0) % buckets;
    };

    const densBuckets = Math.max(4, (cfg.initDensity | 0) * 4);
    const fillWeights = (base, len, ordHi = 4, ordLo = 3) => {
      for (let i = 0; i < len; i++) {
        const r = nextBucket(densBuckets);
        let p = 0;
        if (r === 0) p = packDirtyWord0JS(1, ordHi);
        else if (r === 1) p = packDirtyWord0JS(-1, ordHi);
        else if (r === 2) p = packDirtyWord0JS(1, ordLo);
        else if (r === 3) p = packDirtyWord0JS(-1, ordLo);
        wPackedInit[(base + i) * 4] = p;
        wValInit[base + i] = evalDirtyWord0JS(p);
      }
    };

    fillWeights(offW1, tape1Len, 4, 3);
    for (let l = 1; l < numLayers; l++) {
      // Kaiming-Fibonacci unit-gain init ({+-5, +-3}) preserves forward & backward variance through 5 layers
      fillWeights(offWMid[l - 1], midWLen[l - 1], 5, 4);
    }
    fillWeights(offW2, tape2Len, 4, 3);

    // KAN spline near-identity init across every active KAN layer (center knot k=4 anchored at 0)
    const kanInitOrds = [10, 8, 7, 5, 0, 5, 7, 8, 10];
    for (let l = 0; l < numLayers; l++) {
      if (kanCounts[l] > 1) {
        const nSplines = (kanCounts[l] / 9) | 0;
        for (let sp = 0; sp < nSplines; sp++) {
          for (let k = 0; k < 9; k++) {
            const idx = offKanAll[l] + sp * 9 + k;
            if (k === 4) { wPackedInit[idx * 4] = 0; wValInit[idx] = 0; continue; }
            const p = packDirtyWord0JS(k < 4 ? -1 : 1, kanInitOrds[k]);
            wPackedInit[idx * 4] = p;
            wValInit[idx] = evalDirtyWord0JS(p);
          }
        }
      }
    }

    // 1D tape initial offsets
    const stride = Math.max(64, Math.min(inDim, cfg.tapeStride | 0));
    for (let h = 0; h < H0; h++) {
      const off = Math.min(maxOffset, 32 + h * stride);
      wValInit[offOffsets + h] = off;
      wValInit[offOffsets + H0 + h] = off;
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
    // Per-layer Golden ReLU Cone ceilings (default F_13 = 233)
    const capInitVal = FIB_I32[Math.max(8, Math.min(17, cfg.reluCapOrd | 0))] || 233;
    for (let l = 0; l < 5; l++) wValInit[offLayerCaps + l] = capInitVal;

    // Activation scratch buffer sized cleanly for dynamic batchSize up to 2048
    const maxB = Math.max(512, Math.min(2048, cfg.batchSize | 0));
    const maxH = Math.max(...widths.slice(0, numLayers));
    let aOff = 0;
    const offZ0 = aOff; aOff += maxB * H0;
    const offH0 = aOff; aOff += maxB * H0;
    const offHPre = aOff; aOff += maxB * H0;
    const offG0 = aOff; aOff += maxB * H0;
    const offZMid = [0, 0, 0, 0];
    const offHMid = [0, 0, 0, 0];
    const offHPreMid = [0, 0, 0, 0];
    const offGMid = [0, 0, 0, 0];
    const offAttnMid = [0, 0, 0, 0];
    for (let k = 0; k < 4; k++) {
      const active = (k + 1) < numLayers;
      const sz = active ? (maxB * widths[k + 1]) : 16;
      const hasK = active && ((kanLayerMask & (1 << (k + 1))) !== 0);
      offZMid[k] = aOff; aOff += sz;
      offHMid[k] = aOff; aOff += sz;
      offHPreMid[k] = aOff; aOff += hasK ? sz : 16;
      offGMid[k] = aOff; aOff += sz;
      offAttnMid[k] = aOff; aOff += hasK ? (maxB * 1024) : 16;
    }
    const kanScratch = anyKan ? (maxB * maxH) : 16;
    const offQ = aOff; aOff += kanScratch;
    const offK = aOff; aOff += kanScratch;
    const offV = aOff; aOff += kanScratch;
    const offDQ = aOff; aOff += kanScratch;
    const offDK = aOff; aOff += kanScratch;
    const offDV = aOff; aOff += kanScratch;
    const offAttn = aOff; aOff += anyKan ? (maxB * 1024) : 16;
    const offDynXY = aOff; aOff += (arch === 'deform_2d' && cfg.kanBeforeDeform) ? (maxB * 32) : 16;
    const offShot24 = aOff; aOff += maxB * 24;
    const offErr2 = aOff; aOff += maxB * 24;
    const offMissed = aOff; aOff += maxB;
    const offCapGrad = aOff; aOff += 5 * maxB;
    const offStats = aOff; aOff += 16;
    const totalActLen = aOff;

    // Spectral FWHT buffer with independent channels for output head + every hidden layer 0..numLayers-1
    let spOff = 24; // [0..23] output head channels (0..outDims-1 active)
    const specL1Base = spOff; spOff += H0;
    const specMidBase = [0, 0, 0, 0];
    for (let k = 0; k < 4; k++) {
      specMidBase[k] = spOff;
      spOff += (k + 1 < numLayers) ? widths[k + 1] : 1;
    }
    const specKanBase = spOff; spOff += 48;
    const specGeomBase = spOff; spOff += 48;
    const specGroupsTotal = spOff;
    const specInit = new Int32Array(specGroupsTotal * 42);
    for (let g = 0; g < specGroupsTotal; g++) {
      const sb = g * 42;
      specInit[sb + 33] = g >= specGeomBase + 32 ? cfg.gradDivStrideOrd
        : g >= specGeomBase ? cfg.gradDivPosOrd
          : g < 24 ? cfg.gradDivL2Ord : cfg.gradDivL1Ord;
      specInit[sb + 34] = g < 24 ? cfg.stepCapL2 : cfg.stepCapL1;
      specInit[sb + 38] = 128;
      specInit[sb + 39] = 128;
    }

    // Dynamic uniform ring buffer (up to 64 batches encoded per GPU submit)
    const maxChunkBatches = 64;
    const paramsRingBuf = dev.createBuffer({
      size: maxChunkBatches * PARAMS_SLOT_BYTES,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST
    });
    const wPackedBuf = dev.createBuffer({
      size: totalWeightCells * 16,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC
    });
    const wValBuf = dev.createBuffer({
      size: totalValLen * 4,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC
    });
    const remBuf = dev.createBuffer({
      size: totalRemLen * 4,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC
    });
    const actBuf = dev.createBuffer({
      size: totalActLen * 4,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC
    });
    const specBuf = dev.createBuffer({
      size: specInit.byteLength,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC
    });

    dev.queue.writeBuffer(wPackedBuf, 0, wPackedInit);
    dev.queue.writeBuffer(wValBuf, 0, wValInit);
    dev.queue.writeBuffer(specBuf, 0, specInit);

    const makeBindGroup = (dsGpuBuf) => dev.createBindGroup({
      layout: this._bgl,
      entries: [
        { binding: 0, resource: { buffer: paramsRingBuf, offset: 0, size: PARAMS_STRUCT_WORDS * 4 } },
        { binding: 1, resource: { buffer: dsGpuBuf } },
        { binding: 2, resource: { buffer: wPackedBuf } },
        { binding: 3, resource: { buffer: wValBuf } },
        { binding: 4, resource: { buffer: remBuf } },
        { binding: 5, resource: { buffer: actBuf } },
        { binding: 6, resource: { buffer: specBuf } }
      ]
    });

    const vramBytes =
      dsTrain.gpuBuf.size + dsVal.gpuBuf.size + dsTest.gpuBuf.size +
      paramsRingBuf.size + wPackedBuf.size + wValBuf.size + remBuf.size + actBuf.size + specBuf.size;

    this._layout = {
      H0, H1: H0, H2: topDim, widths, topDim, numLayers, inDim, numPlanes, tapsPerCh,
      tokenChannels, anyKan, kanLayerMask, kanCounts, wgUpdKan,
      outHeadMode, outDims,
      tape1Len, midWLen, tape2Len, totalWeightCells, maxOffset,
      offW1, offB1, offWMid, offBMid, offW2, offB2, offKan, offKanMid,
      offOffsets, offGeom, offLayerCaps, offRemGeom, offRemCaps,
      offZ0, offH0, offHPre, offG0, offZMid, offHMid, offHPreMid, offGMid, offAttnMid,
      offQ, offK, offV, offDQ, offDK, offDV, offAttn, offDynXY,
      offShot24, offErr2, offMissed, offCapGrad, offStats,
      specL1Base, specMidBase, specKanBase, specGeomBase, specGroupsTotal,
      maxB, maxChunkBatches, vramBytes
    };

    this._buffers = {
      paramsRingBuf, wPackedBuf, wValBuf, remBuf, actBuf, specBuf,
      snapPackedBuf: null, snapValBuf: null,
      dsTrain, dsVal, dsTest,
      bgTrain: makeBindGroup(dsTrain.gpuBuf),
      bgVal: makeBindGroup(dsVal.gpuBuf),
      bgTest: makeBindGroup(dsTest.gpuBuf)
    };
    this._specWritePtr = 0;
    this._specSamplesSeen = 0;
    this._hasSnapshot = false;

    return {
      totalCells: totalWeightCells,
      vramBytes,
      inDim,
      H1: H0,
      H2: topDim,
      widths: widths.slice(0, numLayers),
      outDims,
      kanLayerMask
    };
  }

  _setupBoltzmannBus(trainPrepared, valPrepared, testPrepared) {
    const cfg = this.config;
    const dev = this.device;
    const dsEntry = this._getOrUploadDatasetSplits(trainPrepared, valPrepared, testPrepared, 'global_mlp');
    const { dsTrain, dsVal, dsTest } = dsEntry;

    const fp = computeDatasetFingerprint(trainPrepared, valPrepared, testPrepared);
    const bmKey = `${fp}|${cfg.bmHiddenSize}|${cfg.useCurvature ? 1 : 0}`;
    let cached = this._bmCache.get(bmKey);
    let cachedHit = Boolean(cached);
    let imprintMs = 0;

    if (!cached) {
      const isFashion = cfg.dataset === 'fashion';
      const hasCurv = Boolean(cfg.useCurvature && trainPrepared[0]?.curv);
      const trainImgs = Array.from({ length: 10 }, () => []);
      const trainCurv = hasCurv ? Array.from({ length: 10 }, () => []) : null;
      const trainAux = isFashion && cfg.useOctaveSeam ? Array.from({ length: 10 }, () => []) : null;

      for (let i = 0; i < trainPrepared.length; i++) {
        const s = trainPrepared[i];
        trainImgs[s.label].push(s.img);
        if (trainCurv) trainCurv[s.label].push(s.curv);
        if (trainAux) trainAux[s.label].push(s.aux);
      }

      const t0 = performance.now();
      const bmOpts = {
        useCurv: hasCurv,
        totalH: cfg.bmHiddenSize,
        ...(trainAux ? { auxBatchesByClass: trainAux, auxLen: 784, auxQuantum: FIB_I32[17] } : {})
      };
      const bus = buildOneShotUnifiedBM(trainImgs, trainCurv, bmOpts);
      imprintMs = performance.now() - t0;

      const inDim = trainPrepared[0].planes.length * 784;
      const numWins = bus.banks.length;
      const metaArr = new Uint32Array(numWins * 8);
      const tapList = [];
      const ownerList = [];
      const countList = [];
      const weightChunks = [];
      const waveChunks = [];
      const eccChunks = [];
      let totalWeights = 0;
      let totalSlots = 0;

      for (let w = 0; w < numWins; w++) {
        const bank = bus.banks[w];
        const rf = bus.receptiveFields[w];
        const cRf = bus.curvRfIndices[w];
        const pLen = rf.length;
        const cLen = (bus.hasCurv && inDim >= 1568) ? cRf.length : 0;
        const aLen = (bus.hasAux && inDim >= (cLen > 0 ? 2352 : 1568)) ? bus.auxLen : 0;
        const tapLen = pLen + cLen + aLen;
        const bankW = bank.bankW;

        metaArr[w * 8 + 0] = tapList.length;
        metaArr[w * 8 + 1] = tapLen;
        metaArr[w * 8 + 2] = totalSlots;
        metaArr[w * 8 + 3] = bankW;
        metaArr[w * 8 + 4] = totalWeights;
        metaArr[w * 8 + 5] = pLen;
        metaArr[w * 8 + 6] = cLen;
        metaArr[w * 8 + 7] = aLen;

        for (let i = 0; i < pLen; i++) tapList.push(rf[i]);
        const curvBase = 784;
        for (let i = 0; i < cLen; i++) tapList.push(curvBase + cRf[i]);
        const auxBase = cLen > 0 ? 1568 : 784;
        for (let i = 0; i < aLen; i++) tapList.push(auxBase + i);

        // Tap-major [k * bankW + jj] for 100% coalesced GPU SIMD loads across slots
        const wFlat = new Int32Array(bankW * tapLen);
        wFlat.set(bank.slotPatch.subarray(0, pLen * bankW), 0);
        if (cLen > 0 && bank.slotCurv) {
          wFlat.set(bank.slotCurv.subarray(0, cLen * bankW), pLen * bankW);
        }
        if (aLen > 0 && bank.slotAux) {
          wFlat.set(bank.slotAux.subarray(0, aLen * bankW), (pLen + cLen) * bankW);
        }
        const waveFlat = new Int32Array(bankW * 16);
        const eccFlat = new Int32Array(bankW * 24);
        for (let jj = 0; jj < bankW; jj++) {
          const cnt = bank.slotCount[jj] | 0;
          countList.push(cnt > 0 ? cnt : 0);
          ownerList.push(cnt > 0 ? (bank.slotOwner[jj] | 0) : 10);
          for (let t = 0; t < 16; t++) waveFlat[jj * 16 + t] = bank.slotWave[t * bankW + jj];
          for (let e = 0; e < 24; e++) eccFlat[jj * 24 + e] = bank.slotEcc[e * bankW + jj];
        }
        weightChunks.push(wFlat);
        waveChunks.push(waveFlat);
        eccChunks.push(eccFlat);
        totalWeights += wFlat.length;
        totalSlots += bankW;
      }

      // Pack bmTaps: taps | owners | counts | golayCb(240) | golaySynLut(4096) | golayMsgToClass(4096)
      const ownersOff = tapList.length;
      const countsOff = ownersOff + totalSlots;
      const golayCbOff = countsOff + totalSlots;
      const golaySynOff = golayCbOff + 240;
      const golayMsgOff = golaySynOff + 4096;
      const tapsU32 = new Uint32Array(golayMsgOff + 4096);
      for (let i = 0; i < ownersOff; i++) tapsU32[i] = tapList[i];
      for (let i = 0; i < totalSlots; i++) {
        tapsU32[ownersOff + i] = ownerList[i];
        tapsU32[countsOff + i] = countList[i];
      }
      tapsU32.set(this._golayU32, golayCbOff);
      tapsU32.set(this._golaySynLutU32, golaySynOff);
      tapsU32.set(this._golayMsgToClassU32, golayMsgOff);

      // Pack bmWeightsInit: [weights[0..totalWeights-1] | rem[0..totalWeights-1] = 0]
      const weightRemOff = totalWeights;
      const weightsI32 = new Int32Array(totalWeights * 2);
      let wPos = 0;
      for (let w = 0; w < weightChunks.length; w++) {
        weightsI32.set(weightChunks[w], wPos);
        wPos += weightChunks[w].length;
      }

      // Pack bmReadoutInit: slotWave | slotEcc | slotGain(144) | kanSplinesY(27) | kanRemY(27) | slotGainRem(totalSlots)
      const offEcc = totalSlots * 16;
      const offGain = offEcc + totalSlots * 24;
      const offKanY = offGain + totalSlots;
      const offKanRem = offKanY + 27;
      const offGainRem = offKanRem + 27;
      const readoutLen = offGainRem + totalSlots;
      const readoutI32 = new Int32Array(readoutLen);
      let sPos = 0;
      for (let w = 0; w < waveChunks.length; w++) {
        readoutI32.set(waveChunks[w], sPos * 16);
        readoutI32.set(eccChunks[w], offEcc + sPos * 24);
        sPos += bus.banks[w].bankW;
      }
      for (let i = 0; i < totalSlots; i++) readoutI32[offGain + i] = 144; // F_12 = 1.0x identity
      for (let p = 0; p < 3; p++) {
        const ky = OCTAVE_KAN_SPLINES_Y[p];
        for (let k = 0; k < 9; k++) readoutI32[offKanY + p * 9 + k] = ky[k];
      }

      const bmMetaBuf = dev.createBuffer({ size: Math.max(32, metaArr.byteLength), usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });
      const bmTapsBuf = dev.createBuffer({ size: Math.max(16, tapsU32.byteLength), usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });
      const bmWeightInitBuf = dev.createBuffer({ size: Math.max(16, weightsI32.byteLength), usage: GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST });
      const bmReadoutInitBuf = dev.createBuffer({ size: Math.max(16, readoutI32.byteLength), usage: GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST });
      dev.queue.writeBuffer(bmMetaBuf, 0, metaArr);
      dev.queue.writeBuffer(bmTapsBuf, 0, tapsU32);
      dev.queue.writeBuffer(bmWeightInitBuf, 0, weightsI32);
      dev.queue.writeBuffer(bmReadoutInitBuf, 0, readoutI32);

      const baseLayout = {
        inDim, numWins, totalSlots, totalWeightCells: totalWeights,
        ownersOff, countsOff, golayCbOff, golaySynOff, golayMsgOff,
        weightRemOff, offEcc, offGain, offKanY, offKanRem, offGainRem, readoutLen
      };

      if (this._bmCache.size >= 8) {
        const oldKey = this._bmCache.keys().next().value;
        const old = this._bmCache.get(oldKey);
        old.bmMetaBuf.destroy();
        old.bmTapsBuf.destroy();
        old.bmWeightInitBuf.destroy();
        old.bmReadoutInitBuf.destroy();
        this._bmCache.delete(oldKey);
      }
      cached = {
        bus, bmMetaBuf, bmTapsBuf, bmWeightInitBuf, bmReadoutInitBuf,
        baseLayout, totalCells: totalWeights, totalSlots, imprintMs
      };
      this._bmCache.set(bmKey, cached);
    }

    // Create fresh writable working buffers initialized from the cached 1-shot open state on GPU
    const L0 = cached.baseLayout;
    const maxEvalChunk = 1024;
    const maxTrainB = 256;
    const maxChunkBatches = 16;

    const evalOutWords = maxEvalChunk * (24 + 8 + 10);
    const trainOutWords = maxTrainB * (16 + 144);
    const bmOutWords = Math.max(evalOutWords, trainOutWords);

    const bmWeightBuf = dev.createBuffer({
      size: cached.bmWeightInitBuf.size,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC
    });
    const bmReadoutBuf = dev.createBuffer({
      size: cached.bmReadoutInitBuf.size,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC
    });
    const bmParamsRingBuf = dev.createBuffer({
      size: maxChunkBatches * BM_PARAMS_SLOT_BYTES,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST
    });
    const bmOutBuf = dev.createBuffer({
      size: bmOutWords * 4,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST
    });

    const enc = dev.createCommandEncoder();
    enc.copyBufferToBuffer(cached.bmWeightInitBuf, 0, bmWeightBuf, 0, cached.bmWeightInitBuf.size);
    enc.copyBufferToBuffer(cached.bmReadoutInitBuf, 0, bmReadoutBuf, 0, cached.bmReadoutInitBuf.size);
    dev.queue.submit([enc.finish()]);

    const makeBmBg = (dsGpuBuf) => dev.createBindGroup({
      layout: this._bmBgl,
      entries: [
        { binding: 0, resource: { buffer: bmParamsRingBuf, offset: 0, size: BM_PARAMS_WORDS * 4 } },
        { binding: 1, resource: { buffer: dsGpuBuf } },
        { binding: 2, resource: { buffer: cached.bmMetaBuf } },
        { binding: 3, resource: { buffer: cached.bmTapsBuf } },
        { binding: 4, resource: { buffer: bmWeightBuf } },
        { binding: 5, resource: { buffer: bmReadoutBuf } },
        { binding: 6, resource: { buffer: bmOutBuf } }
      ]
    });

    const vramBytes = cached.bmMetaBuf.size + cached.bmTapsBuf.size + bmWeightBuf.size + bmReadoutBuf.size + bmOutBuf.size;
    this._bmBus = cached.bus;
    this._layout = {
      ...L0,
      maxEvalChunk,
      maxTrainB,
      maxChunkBatches,
      vramBytes
    };
    this._buffers = {
      bmMetaBuf: cached.bmMetaBuf,
      bmTapsBuf: cached.bmTapsBuf,
      bmWeightBuf,
      bmReadoutBuf,
      bmParamsRingBuf,
      bmOutBuf,
      snapBmWeightBuf: null,
      snapBmReadoutBuf: null,
      dsTrain, dsVal, dsTest,
      bgTrain: makeBmBg(dsTrain.gpuBuf),
      bgVal: makeBmBg(dsVal.gpuBuf),
      bgTest: makeBmBg(dsTest.gpuBuf)
    };
    this._hasSnapshot = false;

    return {
      totalCells: cached.totalCells,
      vramBytes,
      imprintMs: cachedHit ? 0 : imprintMs,
      cachedHit,
      inDim: L0.inDim,
      H1: cached.totalSlots,
      H2: cfg.outputHeadMode === 'direct10' ? 10 : 24
    };
  }

  _packBmParamsSlot(targetU32, slotWordOffset, {
    ds, nSamples, batchOffset, epoch, evalMode,
    marginTarget, gradDivW, gradDivGain, gradDivKan,
    trainSlots, trainKan, quantumConserve
  }) {
    const cfg = this.config;
    const L = this._layout;
    const u32 = new Uint32Array(targetU32.buffer, slotWordOffset * 4, BM_PARAMS_WORDS);
    const i32 = new Int32Array(targetU32.buffer, slotWordOffset * 4, BM_PARAMS_WORDS);
    const N = ds.count;
    const coprimeStep = (N % 997 === 0) ? 1009 : 997;
    const offOutMeta = evalMode ? (nSamples * 24) : (nSamples * 16);
    const offOutScores = evalMode ? (offOutMeta + nSamples * 8) : 0;

    u32[0] = nSamples;
    u32[1] = batchOffset;
    u32[2] = N;
    u32[3] = coprimeStep;

    u32[4] = (epoch * 37) >>> 0;
    u32[5] = L.numWins;
    u32[6] = ds.wordsPerSample;
    u32[7] = L.inDim;

    u32[8] = evalMode ? 1 : 0;
    u32[9] = cfg.outputHeadMode === 'direct10' ? 1 : 0;
    u32[10] = L.totalSlots;
    u32[11] = L.ownersOff;

    u32[12] = L.countsOff;
    u32[13] = L.golayCbOff;
    u32[14] = L.golaySynOff;
    u32[15] = L.golayMsgOff;

    u32[16] = ds.offLabels;
    u32[17] = L.weightRemOff;
    u32[18] = L.offEcc;
    u32[19] = L.offGain;

    u32[20] = L.offKanY;
    u32[21] = L.offKanRem;
    u32[22] = L.offGainRem;
    u32[23] = offOutMeta;

    u32[24] = offOutScores;
    i32[25] = marginTarget;
    i32[26] = gradDivW;
    i32[27] = gradDivGain;

    i32[28] = gradDivKan;
    u32[29] = trainSlots ? 1 : 0;
    u32[30] = trainKan ? 1 : 0;
    u32[31] = quantumConserve ? 1 : 0;

    i32[32] = FIB_I32[19]; // 4181
    i32[33] = FIB_I32[17]; // 1597
    u32[34] = 0;
    u32[35] = 0;
  }

  _packParamsSlot(targetU32, slotWordOffset, {
    ds, batchSize, batchOffset, epoch, evalMode,
    baseOrdL1, baseOrdL2, baseOrdKan, baseCapL1, baseCapL2, baseCapKan,
    freezeGeom, specWritePtr, specSamplesSeen
  }) {
    const cfg = this.config;
    const L = this._layout;
    const u32 = new Uint32Array(targetU32.buffer, slotWordOffset * 4, PARAMS_STRUCT_WORDS);
    const i32 = new Int32Array(targetU32.buffer, slotWordOffset * 4, PARAMS_STRUCT_WORDS);
    const N = ds.count;
    const coprimeStep = (N % 997 === 0) ? 1009 : 997;

    u32[0] = ARCH_ID[cfg.arch] ?? 0;
    u32[1] = L.inDim;
    u32[2] = ds.wordsPerSample;
    u32[3] = L.numPlanes;

    u32[4] = L.H0;
    u32[5] = L.topDim;
    u32[6] = L.numLayers;
    u32[7] = L.maxB;

    u32[8] = batchSize;
    u32[9] = batchOffset;
    u32[10] = N;
    u32[11] = coprimeStep;

    u32[12] = (epoch * 37) >>> 0;
    u32[13] = L.tape1Len;
    u32[14] = L.tape2Len;
    u32[15] = L.tapsPerCh;

    u32[16] = 16;
    u32[17] = L.tokenChannels;
    u32[18] = cfg.enableKanQkv ? 1 : 0;
    u32[19] = (cfg.arch === 'deform_2d' && cfg.kanBeforeDeform) ? 1 : 0;

    u32[20] = (cfg.arch === 'deform_2d' ? cfg.learnGeometry : cfg.learnOffsets) ? 1 : 0;
    u32[21] = freezeGeom ? 1 : 0;
    u32[22] = cfg.arch === 'deform_2d' ? cfg.maxCenterDisp : cfg.maxOffsetDisp;
    u32[23] = L.maxOffset;

    u32[24] = ACT_ID[cfg.hiddenActivation] ?? 0;
    u32[25] = ACT_ID[cfg.attnActivation] ?? 0;
    u32[26] = ACT_ID[cfg.outputActivation] ?? 0;
    u32[27] = Math.max(2, Math.min(16, cfg.dirtySlots | 0));

    i32[28] = FIB_I32[Math.max(10, Math.min(22, cfg.targetMarginOrd))];
    i32[29] = FIB_I32[Math.max(3, Math.min(18, cfg.activationTauOrd))];
    i32[30] = Math.max(6, Math.min(26, cfg.maxWeightOrd));
    i32[31] = FIB_I32[Math.max(8, Math.min(17, cfg.reluCapOrd))];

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

    // Words 48..63
    u32[48] = L.offW1;
    u32[49] = L.offB1;
    u32[50] = L.offW2;
    u32[51] = L.offB2;

    u32[52] = L.offKan;
    u32[53] = L.offOffsets;
    u32[54] = L.offGeom;
    u32[55] = L.offLayerCaps;

    u32[56] = L.offRemGeom;
    u32[57] = L.offRemCaps;
    u32[58] = ds.offLabels;
    u32[59] = ds.offGolay;

    u32[60] = L.offDQ;
    u32[61] = L.offDK;
    u32[62] = L.offDV;
    u32[63] = cfg.learnReluCap ? 1 : 0;

    // Words 64..111 (12 x vec4<u32>)
    const midActs = [
      ACT_ID[cfg.hiddenActivation2] ?? 0,
      ACT_ID[cfg.hiddenActivation3] ?? 0,
      ACT_ID[cfg.hiddenActivation4] ?? 0,
      ACT_ID[cfg.hiddenActivation5] ?? 0
    ];
    for (let k = 0; k < 4; k++) {
      u32[64 + k] = L.widths[k + 1];
      u32[68 + k] = midActs[k];
      u32[72 + k] = cfg.stepCapTaper ? Math.max(2, baseCapL1 - (k + 1)) : baseCapL1;
      u32[76 + k] = L.offWMid[k];
      u32[80 + k] = L.offBMid[k];
      u32[84 + k] = L.offZMid[k];
      u32[88 + k] = L.offHMid[k];
      u32[92 + k] = L.offGMid[k];
      u32[96 + k] = L.offKanMid[k];
      u32[100 + k] = L.offHPreMid[k];
      u32[104 + k] = L.offAttnMid[k];
      u32[108 + k] = L.specMidBase[k];
    }

    // Words 112..135
    u32[112] = L.offZ0;
    u32[113] = L.offH0;
    u32[114] = L.offHPre;
    u32[115] = L.offG0;

    u32[116] = L.offQ;
    u32[117] = L.offK;
    u32[118] = L.offV;
    u32[119] = L.offAttn;

    u32[120] = L.offDynXY;
    u32[121] = L.offShot24;
    u32[122] = L.offErr2;
    u32[123] = L.offMissed;

    u32[124] = L.offCapGrad;
    u32[125] = L.offStats;
    u32[126] = evalMode ? 1 : 0;
    u32[127] = L.specGroupsTotal;

    u32[128] = L.specL1Base;
    u32[129] = L.specKanBase;
    u32[130] = L.specGeomBase;
    u32[131] = specWritePtr & 15;

    u32[132] = specSamplesSeen >>> 0;
    u32[133] = L.outDims;
    u32[134] = L.outHeadMode;
    u32[135] = L.kanLayerMask | (cfg.kanMultiHeadRope !== false ? 256 : 0);
  }

  /**
   * Saves a fast GPU-to-GPU checkpoint of the current Dirty Dorf weight & value buffers
   * for zero-leakage Best-Val model selection.
   */
  async snapshotWeights() {
    const dev = this.device;
    const b = this._buffers;
    if (this.config.arch === 'unified_bm') {
      if (!b?.bmWeightBuf || !b?.bmReadoutBuf) return;
      if (!b.snapBmWeightBuf) {
        b.snapBmWeightBuf = dev.createBuffer({
          size: b.bmWeightBuf.size,
          usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC
        });
        b.snapBmReadoutBuf = dev.createBuffer({
          size: b.bmReadoutBuf.size,
          usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC
        });
      }
      const enc = dev.createCommandEncoder();
      enc.copyBufferToBuffer(b.bmWeightBuf, 0, b.snapBmWeightBuf, 0, b.bmWeightBuf.size);
      enc.copyBufferToBuffer(b.bmReadoutBuf, 0, b.snapBmReadoutBuf, 0, b.bmReadoutBuf.size);
      dev.queue.submit([enc.finish()]);
      await dev.queue.onSubmittedWorkDone();
      this._hasSnapshot = true;
      return;
    }
    if (!b?.wPackedBuf) return;
    if (!b.snapPackedBuf) {
      b.snapPackedBuf = dev.createBuffer({
        size: b.wPackedBuf.size,
        usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC
      });
      b.snapValBuf = dev.createBuffer({
        size: b.wValBuf.size,
        usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC
      });
    }
    const enc = dev.createCommandEncoder();
    enc.copyBufferToBuffer(b.wPackedBuf, 0, b.snapPackedBuf, 0, b.wPackedBuf.size);
    enc.copyBufferToBuffer(b.wValBuf, 0, b.snapValBuf, 0, b.wValBuf.size);
    dev.queue.submit([enc.finish()]);
    await dev.queue.onSubmittedWorkDone();
    this._hasSnapshot = true;
  }

  /**
   * Restores the previously saved GPU weight snapshot (best-Val checkpoint).
   */
  async restoreWeights() {
    if (!this._hasSnapshot) return false;
    const dev = this.device;
    const b = this._buffers;
    if (this.config.arch === 'unified_bm') {
      if (!b?.snapBmWeightBuf) return false;
      const enc = dev.createCommandEncoder();
      enc.copyBufferToBuffer(b.snapBmWeightBuf, 0, b.bmWeightBuf, 0, b.bmWeightBuf.size);
      enc.copyBufferToBuffer(b.snapBmReadoutBuf, 0, b.bmReadoutBuf, 0, b.bmReadoutBuf.size);
      dev.queue.submit([enc.finish()]);
      await dev.queue.onSubmittedWorkDone();
      return true;
    }
    if (!b?.snapPackedBuf) return false;
    const enc = dev.createCommandEncoder();
    enc.copyBufferToBuffer(b.snapPackedBuf, 0, b.wPackedBuf, 0, b.wPackedBuf.size);
    enc.copyBufferToBuffer(b.snapValBuf, 0, b.wValBuf, 0, b.wValBuf.size);
    dev.queue.submit([enc.finish()]);
    await dev.queue.onSubmittedWorkDone();
    return true;
  }

  async _trainBoltzmannEpochGPU(epoch, { totalEpochs = null, shouldStop = null } = {}) {
    const cfg = this.config;
    if (!cfg.bmTrainable) {
      return { epoch, epochMs: 0, throughput: 0 };
    }
    const dev = this.device;
    const L = this._layout;
    const ds = this._buffers.dsTrain;
    const N = ds.count;
    const B = Math.max(16, Math.min(L.maxTrainB, cfg.batchSize | 0));
    const totEp = Math.max(1, totalEpochs || cfg.epochs || 8);

    // Gentle Fibonacci annealing across epochs so contrastive sculpting sharpens without overshooting
    const p1 = Math.max(2, Math.floor(totEp * 0.5));
    const p2 = Math.max(p1 + 1, Math.floor(totEp * 0.8));
    const ordBump = epoch > p2 ? 2 : epoch > p1 ? 1 : 0;
    const marginTarget = FIB_I32[Math.max(10, Math.min(18, cfg.bmMarginOrd | 0))];
    const gradDivW = FIB_I32[Math.max(6, Math.min(18, (cfg.bmGradDivWOrd | 0) + ordBump))];
    const gradDivGain = FIB_I32[Math.max(8, Math.min(20, (cfg.bmGradDivGainOrd | 0) + ordBump))];
    const gradDivKan = FIB_I32[Math.max(10, Math.min(22, (cfg.bmGradDivKanOrd | 0) + ordBump))];

    const t0 = performance.now();
    const bg = this._buffers.bgTrain;
    const p = this._bmPipelines;
    const chunkLimit = L.maxChunkBatches;
    const slotWords = BM_PARAMS_SLOT_BYTES / 4;
    const ringHost = new Uint32Array(chunkLimit * slotWords);

    let start = 0;
    while (start < N) {
      if (shouldStop && shouldStop()) break;
      let chunkCount = 0;
      const batchSizes = [];
      while (start < N && chunkCount < chunkLimit) {
        const curB = Math.min(B, N - start);
        this._packBmParamsSlot(ringHost, chunkCount * slotWords, {
          ds, nSamples: curB, batchOffset: start, epoch, evalMode: false,
          marginTarget, gradDivW, gradDivGain, gradDivKan,
          trainSlots: true,
          trainKan: Boolean(cfg.bmTrainKan),
          quantumConserve: Boolean(cfg.bmQuantumConserve)
        });
        batchSizes.push(curB);
        start += curB;
        chunkCount++;
      }

      dev.queue.writeBuffer(this._buffers.bmParamsRingBuf, 0, ringHost, 0, chunkCount * slotWords);
      const enc = dev.createCommandEncoder();
      const pass = enc.beginComputePass();
      for (let bi = 0; bi < chunkCount; bi++) {
        const curB = batchSizes[bi];
        pass.setBindGroup(0, bg, [bi * BM_PARAMS_SLOT_BYTES]);
        pass.setPipeline(p.peelInfer);
        pass.dispatchWorkgroups(curB);
        pass.setPipeline(p.sculptSlots);
        pass.dispatchWorkgroups(L.totalSlots);
        if (cfg.bmTrainKan) {
          pass.setPipeline(p.sculptKan);
          pass.dispatchWorkgroups(1);
        }
      }
      pass.end();
      dev.queue.submit([enc.finish()]);
      await dev.queue.onSubmittedWorkDone();
    }

    const epochMs = performance.now() - t0;
    return { epoch, epochMs, throughput: (N * 1000) / Math.max(0.1, epochMs) };
  }

  /**
   * Trains one full epoch on WebGPU using multi-batch dynamic-uniform ring encoding
   * (up to 64 batches per single GPU command buffer submission for high M1 utilization).
   */
  async trainEpoch(epoch, { totalEpochs = null, shouldStop = null } = {}) {
    // Parametric Maze Solution Replay: apply the latest discovered waypoint for this epoch
    if (Array.isArray(this.config.mazeSchedule) && this.config.mazeSchedule.length > 0) {
      let activeWp = null;
      for (const wp of this.config.mazeSchedule) {
        if ((wp.epoch | 0) <= epoch) activeWp = wp;
        else break;
      }
      if (activeWp && activeWp.params) {
        this.updateTrajectoryConfig(activeWp.params);
      }
    }
    if (this.config.arch === 'unified_bm') {
      return this._trainBoltzmannEpochGPU(epoch, { totalEpochs, shouldStop });
    }
    const cfg = this.config;
    const dev = this.device;
    const L = this._layout;
    const ds = this._buffers.dsTrain;
    const N = ds.count;
    const B = Math.max(8, Math.min(L.maxB, cfg.batchSize | 0));
    const totEp = Math.max(1, totalEpochs || cfg.epochs || 12);

    let baseOrdL1 = cfg.gradDivL1Ord;
    let baseOrdL2 = cfg.gradDivL2Ord;
    let baseOrdKan = cfg.gradDivKanOrd;
    let baseCapL1 = cfg.stepCapL1;
    let baseCapL2 = cfg.stepCapL2;
    let baseCapKan = cfg.stepCapKan;

    if (cfg.scheduleMode === 'fwht_hybrid') {
      // Phase 1 (first 50%): FWHT Standalone agility (un-annealed base divisors, per-channel FWHT +-1)
      // Phase 2a (50%..78%): Golden +1 lock & step cap taper
      // Phase 2b (final 22%): Golden +2 & leaf-only cap=2 (F_2=1) polish preventing late drop-off
      const p1End = Math.max(2, Math.floor(totEp * 0.5));
      const p2End = Math.max(p1End + 1, Math.floor(totEp * 0.78));
      if (epoch > p2End) {
        baseOrdL1 = cfg.gradDivL1Ord + 2;
        baseOrdL2 = cfg.gradDivL2Ord + 2;
        baseOrdKan = cfg.gradDivKanOrd + 1;
        baseCapL1 = 2;
        baseCapL2 = 2;
        baseCapKan = 2;
      } else if (epoch > p1End) {
        baseOrdL1 = cfg.gradDivL1Ord + 1;
        baseOrdL2 = cfg.gradDivL2Ord + 1;
        baseOrdKan = cfg.gradDivKanOrd + 1;
        baseCapL1 = Math.max(2, cfg.stepCapL1 - 1);
        baseCapL2 = 2;
      }
    } else if (cfg.scheduleMode === 'three_stage' || cfg.scheduleMode === 'fwht_finetune') {
      baseOrdL2 = epoch <= 2 ? cfg.gradDivL2Ord : epoch <= 5 ? cfg.gradDivL2Ord + 1 : cfg.gradDivL2Ord + 2;
      baseOrdL1 = epoch <= 2 ? cfg.gradDivL1Ord : epoch <= 5 ? cfg.gradDivL1Ord + 1 : cfg.gradDivL1Ord + 2;
      baseOrdKan = epoch <= 3 ? cfg.gradDivKanOrd : cfg.gradDivKanOrd + 1;
      baseCapL2 = epoch <= 2 ? cfg.stepCapL2 : epoch <= 5 ? Math.max(2, cfg.stepCapL2 - 1) : 2;
      baseCapL1 = epoch <= 3 ? cfg.stepCapL1 : 2;
    }

    const freezeGeom = (cfg.enableFwhtSpectral && cfg.geomAutoBrake) ? false : (epoch > 3);

    const t0 = performance.now();
    const bg = this._buffers.bgTrain;
    const p = this._pipelines;
    const wgL1X = Math.ceil(L.H0 / 64);
    const wgUpdL2 = Math.ceil((L.outDims * L.topDim) / 256);
    const wgUpdL1 = Math.ceil(L.tape1Len / 256);
    const wgSpec = Math.ceil(L.specGroupsTotal / 64);

    const chunkLimit = L.maxChunkBatches;
    const slotWords = PARAMS_SLOT_BYTES / 4;
    const ringHost = new Uint32Array(chunkLimit * slotWords);

    let start = 0;
    while (start < N) {
      if (shouldStop && shouldStop()) break;
      let chunkCount = 0;
      const batchSizes = [];
      const runSpecFlags = [];

      while (start < N && chunkCount < chunkLimit) {
        const curB = Math.min(B, N - start);
        this._packParamsSlot(ringHost, chunkCount * slotWords, {
          ds, batchSize: curB, batchOffset: start, epoch, evalMode: false,
          baseOrdL1, baseOrdL2, baseOrdKan, baseCapL1, baseCapL2, baseCapKan,
          freezeGeom,
          specWritePtr: this._specWritePtr,
          specSamplesSeen: this._specSamplesSeen
        });
        this._specWritePtr = (this._specWritePtr + 1) & 15;
        this._specSamplesSeen++;
        const doSpec = Boolean(cfg.enableFwhtSpectral && this._specSamplesSeen >= 16 && (this._specSamplesSeen % 8) === 0);
        batchSizes.push(curB);
        runSpecFlags.push(doSpec);
        start += curB;
        chunkCount++;
      }

      dev.queue.writeBuffer(this._buffers.paramsRingBuf, 0, ringHost, 0, chunkCount * slotWords);

      const enc = dev.createCommandEncoder();
      const pass = enc.beginComputePass();

      for (let bi = 0; bi < chunkCount; bi++) {
        const curB = batchSizes[bi];
        pass.setBindGroup(0, bg, [bi * PARAMS_SLOT_BYTES]);

        if (cfg.arch === 'deform_2d' && cfg.kanBeforeDeform) {
          pass.setPipeline(p.preKan);
          pass.dispatchWorkgroups(curB);
        }

        pass.setPipeline(p.fwdL1);
        pass.dispatchWorkgroups(wgL1X, curB);

        pass.setPipeline(p.actAttn);
        pass.dispatchWorkgroups(curB);

        for (let l = 1; l < L.numLayers; l++) {
          pass.setPipeline(p.denseFwd[l]);
          pass.dispatchWorkgroups(curB);
        }

        pass.setPipeline(p.outHead);
        pass.dispatchWorkgroups(curB);

        // Interleaved backward sweep with per-layer KAN-QKV backprop & immediate spline update
        for (let l = L.numLayers - 1; l >= 1; l--) {
          if ((L.kanLayerMask & (1 << l)) !== 0) {
            pass.setPipeline(p.kanBwd[l]);
            pass.dispatchWorkgroups(curB);
            pass.setPipeline(p.kanUpd[l]);
            pass.dispatchWorkgroups(L.wgUpdKan[l]);
          }
          pass.setPipeline(p.denseBwd[l]);
          pass.dispatchWorkgroups(curB);
        }

        if ((L.kanLayerMask & 1) !== 0) {
          pass.setPipeline(p.kanBwd[0]);
          pass.dispatchWorkgroups(curB);
          pass.setPipeline(p.kanUpd[0]);
          pass.dispatchWorkgroups(L.wgUpdKan[0]);
        }

        pass.setPipeline(p.act0Bwd);
        pass.dispatchWorkgroups(curB);

        pass.setPipeline(p.updL2);
        pass.dispatchWorkgroups(wgUpdL2);

        for (let l = 1; l < L.numLayers; l++) {
          pass.setPipeline(p.denseUpd[l]);
          pass.dispatchWorkgroups(Math.ceil(L.midWLen[l - 1] / 256));
        }

        pass.setPipeline(p.updL1);
        pass.dispatchWorkgroups(wgUpdL1);

        pass.setPipeline(p.updBiasGeom);
        pass.dispatchWorkgroups(1);

        if (runSpecFlags[bi]) {
          pass.setPipeline(p.fwhtSpec);
          pass.dispatchWorkgroups(wgSpec);
        }
      }

      pass.end();
      dev.queue.submit([enc.finish()]);
      await dev.queue.onSubmittedWorkDone();
    }

    const epochMs = performance.now() - t0;
    return { epoch, epochMs, throughput: (N * 1000) / Math.max(0.1, epochMs) };
  }

  async evaluate(split = 'test') {
    if (this.config.arch === 'unified_bm') {
      return this._evaluateBoltzmannGPU(split);
    }
    const dev = this.device;
    const cfg = this.config;
    const L = this._layout;
    const ds = split === 'train' ? this._buffers.dsTrain : (split === 'val' ? this._buffers.dsVal : this._buffers.dsTest);
    const bg = split === 'train' ? this._buffers.bgTrain : (split === 'val' ? this._buffers.bgVal : this._buffers.bgTest);
    const prepared = split === 'train' ? this._trainPrepared : (split === 'val' ? this._valPrepared : this._testPrepared);
    const N = ds.count;
    const B = L.maxB;

    const shotsOut = new Int32Array(N * 24);
    const readBuf = dev.createBuffer({
      size: B * 24 * 4,
      usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ
    });
    const slotHost = new Uint32Array(PARAMS_SLOT_BYTES / 4);

    const t0 = performance.now();
    const p = this._pipelines;
    const wgL1X = Math.ceil(L.H0 / 64);

    for (let start = 0; start < N; start += B) {
      const curB = Math.min(B, N - start);
      this._packParamsSlot(slotHost, 0, {
        ds, batchSize: curB, batchOffset: start, epoch: 1, evalMode: true,
        baseOrdL1: cfg.gradDivL1Ord, baseOrdL2: cfg.gradDivL2Ord, baseOrdKan: cfg.gradDivKanOrd,
        baseCapL1: 2, baseCapL2: 2, baseCapKan: 2, freezeGeom: true,
        specWritePtr: 0, specSamplesSeen: 0
      });
      dev.queue.writeBuffer(this._buffers.paramsRingBuf, 0, slotHost);

      const enc = dev.createCommandEncoder();
      const pass = enc.beginComputePass();
      pass.setBindGroup(0, bg, [0]);
      if (cfg.arch === 'deform_2d' && cfg.kanBeforeDeform) {
        pass.setPipeline(p.preKan);
        pass.dispatchWorkgroups(curB);
      }
      pass.setPipeline(p.fwdL1);
      pass.dispatchWorkgroups(wgL1X, curB);
      pass.setPipeline(p.actAttn);
      pass.dispatchWorkgroups(curB);
      for (let l = 1; l < L.numLayers; l++) {
        pass.setPipeline(p.denseFwd[l]);
        pass.dispatchWorkgroups(curB);
      }
      pass.setPipeline(p.outHead);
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

  async _evaluateBoltzmannGPU(split = 'test', customPrepared = null) {
    const dev = this.device;
    const L = this._layout;
    const prepared = customPrepared
      || (split === 'train' ? this._trainPrepared : (split === 'val' ? this._valPrepared : this._testPrepared));
    const N = prepared.length;
    const chunkMax = L.maxEvalChunk;

    let ds;
    let bg;
    let tempDsBuf = null;
    if (customPrepared) {
      const pack = packSamplesForGPU(customPrepared, 'global_mlp');
      const offLabels = pack.packed.length;
      const bufData = new Uint32Array(offLabels + pack.labels.length);
      bufData.set(pack.packed, 0);
      bufData.set(pack.labels, offLabels);
      tempDsBuf = dev.createBuffer({
        size: Math.max(16, bufData.byteLength),
        usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST
      });
      dev.queue.writeBuffer(tempDsBuf, 0, bufData);
      ds = { gpuBuf: tempDsBuf, offLabels, count: N, wordsPerSample: pack.wordsPerSample };
      bg = dev.createBindGroup({
        layout: this._bmBgl,
        entries: [
          { binding: 0, resource: { buffer: this._buffers.bmParamsRingBuf, offset: 0, size: BM_PARAMS_WORDS * 4 } },
          { binding: 1, resource: { buffer: tempDsBuf } },
          { binding: 2, resource: { buffer: this._buffers.bmMetaBuf } },
          { binding: 3, resource: { buffer: this._buffers.bmTapsBuf } },
          { binding: 4, resource: { buffer: this._buffers.bmWeightBuf } },
          { binding: 5, resource: { buffer: this._buffers.bmReadoutBuf } },
          { binding: 6, resource: { buffer: this._buffers.bmOutBuf } }
        ]
      });
    } else {
      ds = split === 'train' ? this._buffers.dsTrain : (split === 'val' ? this._buffers.dsVal : this._buffers.dsTest);
      bg = split === 'train' ? this._buffers.bgTrain : (split === 'val' ? this._buffers.bgVal : this._buffers.bgTest);
    }

    const shotsFlat = new Int32Array(N * 24);
    const metaFlat = new Int32Array(N * 8);
    const scoresFlat = new Int32Array(N * 10);
    const readBuf = dev.createBuffer({
      size: chunkMax * 42 * 4,
      usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ
    });
    const slotHost = new Uint32Array(BM_PARAMS_SLOT_BYTES / 4);

    const t0 = performance.now();
    for (let start = 0; start < N; start += chunkMax) {
      const curB = Math.min(chunkMax, N - start);
      this._packBmParamsSlot(slotHost, 0, {
        ds, nSamples: curB, batchOffset: start, epoch: 1, evalMode: true,
        marginTarget: 377, gradDivW: 21, gradDivGain: 89, gradDivKan: 377,
        trainSlots: false, trainKan: false, quantumConserve: false
      });
      dev.queue.writeBuffer(this._buffers.bmParamsRingBuf, 0, slotHost);

      const copyBytes = curB * 42 * 4;
      const enc = dev.createCommandEncoder();
      const pass = enc.beginComputePass();
      pass.setBindGroup(0, bg, [0]);
      pass.setPipeline(this._bmPipelines.peelInfer);
      pass.dispatchWorkgroups(curB);
      pass.end();
      enc.copyBufferToBuffer(this._buffers.bmOutBuf, 0, readBuf, 0, copyBytes);
      dev.queue.submit([enc.finish()]);

      await readBuf.mapAsync(GPUMapMode.READ);
      const chunk = new Int32Array(readBuf.getMappedRange(0, copyBytes));
      const offM = curB * 24;
      const offS = offM + curB * 8;
      shotsFlat.set(chunk.subarray(0, offM), start * 24);
      metaFlat.set(chunk.subarray(offM, offS), start * 8);
      scoresFlat.set(chunk.subarray(offS, offS + curB * 10), start * 10);
      readBuf.unmap();
    }
    const evalMs = performance.now() - t0;
    readBuf.destroy();
    if (tempDsBuf) tempDsBuf.destroy();

    const isDirect10 = this.config.outputHeadMode === 'direct10';
    let correct = 0;
    let hadCorrect = 0;
    let eccTot = 0;
    let eccOk = 0;
    let eccExact = 0;
    let eccCorrected = 0;
    let eccUncorr = 0;
    let goodTot = 0;
    let goodOk = 0;
    const predictions = new Int32Array(N);

    for (let i = 0; i < N; i++) {
      const mb = i * 8;
      const label = prepared[i].label;
      const predFromEcc = metaFlat[mb + 0];
      const eccClass = metaFlat[mb + 1];
      const hadBest = metaFlat[mb + 2];
      const status = metaFlat[mb + 3]; // 0=EXACT, 1=CORRECTED, 2=UNREG, 3=UNCORR
      const goodEnough = metaFlat[mb + 5] !== 0;

      const pred = isDirect10 ? hadBest : predFromEcc;
      predictions[i] = pred;
      if (pred === label) correct++;
      if (hadBest === label) hadCorrect++;

      if (status === 0) eccExact++;
      else if (status === 1) eccCorrected++;
      else eccUncorr++;

      if (eccClass >= 0 && (status === 0 || status === 1)) {
        eccTot++;
        if (eccClass === label) eccOk++;
      }
      if (goodEnough) {
        goodTot++;
        if (predFromEcc === label) goodOk++;
      }
    }

    const denom = Math.max(1, N);
    return {
      acc: (correct * 100) / denom,
      hadAcc: (hadCorrect * 100) / denom,
      eccAcc: isDirect10 ? null : (eccTot > 0 ? (eccOk * 100) / eccTot : 0),
      eccCoverage: isDirect10 ? 0 : (eccTot * 100) / denom,
      eccExactCount: eccExact,
      eccCorrectedCount: eccCorrected,
      eccUncorrectableCount: eccUncorr,
      goodEnoughAcc: goodTot > 0 ? (goodOk * 100) / goodTot : 0,
      goodEnoughCoverage: (goodTot * 100) / denom,
      goodEnoughCount: goodTot,
      isDirect10,
      correct,
      total: N,
      evalMs,
      usPerSample: (evalMs * 1000) / denom,
      predictions,
      shotsFlat,
      metaFlat,
      scoresFlat
    };
  }

  /**
   * Mode 2: Executes GPU Parallel Dual-Brain Golay-24 Superposition & Dual-ECC Arbiter
   * directly on WebGPU using Golden Lucas-Butterfly weighting + O(1) GPU Golay-24 Syndrome LUT.
   */
  async fuseDualBrainGolayGPU(bmEval, mlpEval, prepared, {
    bmWeightOrd = 17,     // F_17 = 1597
    mlpWeightOrd = 16,    // F_16 = 987
    marginThresh = 8,     // F_6 = 8
    disagreeBoost = 2     // F_3 = 2 (or 3 = F_4)
  } = {}) {
    const dev = this.device;
    const N = prepared.length;
    const bmEcc = bmEval.shotsFlat;
    const bmMeta = bmEval.metaFlat;
    const mlpShots = mlpEval.shotsFlat;

    const paramsU32 = new Uint32Array(8);
    const paramsI32 = new Int32Array(paramsU32.buffer);
    paramsU32[0] = N;
    paramsU32[1] = bmWeightOrd;
    paramsU32[2] = mlpWeightOrd;
    paramsI32[3] = marginThresh;
    paramsU32[4] = 0;           // golay_cb_off
    paramsU32[5] = 240;         // golay_syn_off
    paramsU32[6] = 240 + 4096;  // golay_msg_off
    paramsI32[7] = disagreeBoost;

    const paramsBuf = dev.createBuffer({ size: 32, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    const bmEccBuf = dev.createBuffer({ size: Math.max(16, bmEcc.byteLength), usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });
    const bmMetaBuf = dev.createBuffer({ size: Math.max(16, bmMeta.byteLength), usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });
    const mlpBuf = dev.createBuffer({ size: Math.max(16, mlpShots.byteLength), usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });
    const outFusedBuf = dev.createBuffer({ size: N * 24 * 4, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC });
    const outMetaBuf = dev.createBuffer({ size: N * 8 * 4, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC });
    const readFused = dev.createBuffer({ size: N * 24 * 4, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
    const readMeta = dev.createBuffer({ size: N * 8 * 4, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });

    dev.queue.writeBuffer(paramsBuf, 0, paramsU32);
    dev.queue.writeBuffer(bmEccBuf, 0, bmEcc);
    dev.queue.writeBuffer(bmMetaBuf, 0, bmMeta);
    dev.queue.writeBuffer(mlpBuf, 0, mlpShots);

    const bg = dev.createBindGroup({
      layout: this._fuseBgl,
      entries: [
        { binding: 0, resource: { buffer: paramsBuf } },
        { binding: 1, resource: { buffer: bmEccBuf } },
        { binding: 2, resource: { buffer: bmMetaBuf } },
        { binding: 3, resource: { buffer: mlpBuf } },
        { binding: 4, resource: { buffer: this._golayTblGpuBuf } },
        { binding: 5, resource: { buffer: outFusedBuf } },
        { binding: 6, resource: { buffer: outMetaBuf } }
      ]
    });

    const t0 = performance.now();
    const enc = dev.createCommandEncoder();
    const pass = enc.beginComputePass();
    pass.setPipeline(this._fusePipeline);
    pass.setBindGroup(0, bg);
    pass.dispatchWorkgroups(N);
    pass.end();
    enc.copyBufferToBuffer(outFusedBuf, 0, readFused, 0, N * 24 * 4);
    enc.copyBufferToBuffer(outMetaBuf, 0, readMeta, 0, N * 8 * 4);
    dev.queue.submit([enc.finish()]);

    await Promise.all([readFused.mapAsync(GPUMapMode.READ), readMeta.mapAsync(GPUMapMode.READ)]);
    const fusedShotsFlat = new Int32Array(readFused.getMappedRange().slice(0));
    const fusedMetaFlat = new Int32Array(readMeta.getMappedRange().slice(0));
    readFused.unmap();
    readMeta.unmap();
    const fuseMs = performance.now() - t0;

    paramsBuf.destroy(); bmEccBuf.destroy(); bmMetaBuf.destroy(); mlpBuf.destroy();
    outFusedBuf.destroy(); outMetaBuf.destroy(); readFused.destroy(); readMeta.destroy();

    let fusedCorrect = 0;
    let fusedEccTot = 0;
    let fusedEccOk = 0;
    let fusedCorrectedCount = 0;
    let selectiveCorrect = 0;
    let errorsCaught = 0;
    let agreeTot = 0;
    let agreeOk = 0;
    let dualEccTot = 0;
    let dualEccOk = 0;
    const disagreeBoosts = new Int32Array(N);

    for (let i = 0; i < N; i++) {
      const label = prepared[i].label;
      const mo = i * 8;
      const fusedPred = fusedMetaFlat[mo + 0];
      const fusedStatus = fusedMetaFlat[mo + 1];
      const dualAgree = fusedMetaFlat[mo + 3] !== 0;
      const selPred = fusedMetaFlat[mo + 4];
      const mlpPred = fusedMetaFlat[mo + 5];
      const bmPred = bmMeta[i * 8 + 0];
      disagreeBoosts[i] = fusedMetaFlat[mo + 7];

      if (fusedPred === label) fusedCorrect++;
      if (fusedStatus === 1) fusedCorrectedCount++;
      if (fusedStatus === 0 || fusedStatus === 1) {
        fusedEccTot++;
        if (fusedPred === label) fusedEccOk++;
      }
      if (selPred === label) {
        selectiveCorrect++;
        if (bmPred !== label) errorsCaught++;
      }
      if (bmPred === mlpPred) {
        agreeTot++;
        if (bmPred === label) agreeOk++;
      }
      if (dualAgree) {
        dualEccTot++;
        if (bmPred === label) dualEccOk++;
      }
    }

    const denom = Math.max(1, N);
    return {
      fusedAcc: (fusedCorrect * 100) / denom,
      fusedCorrect,
      fusedEccAcc: fusedEccTot > 0 ? (fusedEccOk * 100) / fusedEccTot : 0,
      fusedEccCoverage: (fusedEccTot * 100) / denom,
      fusedCorrectedCount,
      selectiveAcc: (selectiveCorrect * 100) / denom,
      errorsCaught,
      agreeAcc: agreeTot > 0 ? (agreeOk * 100) / agreeTot : 0,
      agreeCoverage: (agreeTot * 100) / denom,
      dualEccAcc: dualEccTot > 0 ? (dualEccOk * 100) / dualEccTot : 0,
      dualEccCoverage: (dualEccTot * 100) / denom,
      dualEccCount: dualEccTot,
      disagreeCount: N - dualEccTot,
      disagreeBoosts,
      fusedShotsFlat,
      fusedMetaFlat,
      fuseMs
    };
  }

  _scoreShots24(shotsFlat, prepared, evalMs) {
    const N = prepared.length;
    const isDirect10 = this.config.outputHeadMode === 'direct10';
    const useEcc = !isDirect10 && this.config.golayEccEnabled;
    let correct = 0;
    let eccTot = 0;
    let eccOk = 0;
    const predictions = new Int32Array(N);
    const eccStatus = new Uint8Array(N);
    const bits24 = new Uint8Array(24);

    for (let i = 0; i < N; i++) {
      const base = i * 24;
      let predClass = -1;
      let status = isDirect10 ? 'DIRECT_10' : 'NEAREST_ZONE';

      if (isDirect10) {
        let bestC = 0;
        let bestS = -2147483648;
        for (let c = 0; c < 10; c++) {
          const v = shotsFlat[base + c];
          if (v > bestS) { bestS = v; bestC = c; }
        }
        predClass = bestC;
      } else {
        for (let d = 0; d < 24; d++) bits24[d] = shotsFlat[base + d] >= 0 ? 1 : 0;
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
      }

      predictions[i] = predClass;
      eccStatus[i] = status === 'EXACT' ? 0 : (status === 'CORRECTED' ? 1 : 2);
      const isOk = predClass === prepared[i].label;
      if (isOk) correct++;
      if (!isDirect10 && (status === 'EXACT' || status === 'CORRECTED')) {
        eccTot++;
        if (isOk) eccOk++;
      }
    }

    const acc = (correct * 100) / Math.max(1, N);
    return {
      acc,
      eccAcc: isDirect10 ? null : (eccTot > 0 ? (eccOk * 100) / eccTot : 0),
      eccCoverage: isDirect10 ? 0 : (eccTot * 100) / Math.max(1, N),
      isDirect10,
      correct,
      total: N,
      evalMs,
      usPerSample: (evalMs * 1000) / Math.max(1, N),
      predictions,
      eccStatus,
      shotsFlat
    };
  }

  async readTelemetry() {
    if (this.config.arch === 'unified_bm') {
      const dev = this.device;
      const L = this._layout;
      const b = this._buffers;
      if (!b?.bmReadoutBuf) {
        return { spectral: null, geom: null, slotHist: null, layerCaps: null, stats: null, bmKanSplines: null };
      }
      const rKan = dev.createBuffer({ size: 27 * 4, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
      const rGain = dev.createBuffer({ size: L.totalSlots * 4, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
      const enc = dev.createCommandEncoder();
      enc.copyBufferToBuffer(b.bmReadoutBuf, L.offKanY * 4, rKan, 0, 27 * 4);
      enc.copyBufferToBuffer(b.bmReadoutBuf, L.offGain * 4, rGain, 0, L.totalSlots * 4);
      dev.queue.submit([enc.finish()]);
      await Promise.all([rKan.mapAsync(GPUMapMode.READ), rGain.mapAsync(GPUMapMode.READ)]);
      const kanArr = new Int32Array(rKan.getMappedRange().slice(0));
      const gainArr = new Int32Array(rGain.getMappedRange().slice(0));
      rKan.unmap(); rGain.unmap();
      rKan.destroy(); rGain.destroy();
      let gMin = 9999; let gMax = 0; let gSum = 0; let gMoved = 0;
      for (let i = 0; i < gainArr.length; i++) {
        const g = gainArr[i];
        if (g < gMin) gMin = g;
        if (g > gMax) gMax = g;
        gSum += g;
        if (g !== 144) gMoved++;
      }
      return {
        spectral: null, geom: null, slotHist: null, layerCaps: null, stats: null,
        bmKanSplines: [Array.from(kanArr.subarray(0, 9)), Array.from(kanArr.subarray(9, 18)), Array.from(kanArr.subarray(18, 27))],
        bmGainStats: { min: gMin, max: gMax, mean: +(gSum / Math.max(1, gainArr.length)).toFixed(1), movedSlots: gMoved }
      };
    }
    const dev = this.device;
    const L = this._layout;
    const sampleWCount = Math.min(L.totalWeightCells, 4096);

    const rSpec = dev.createBuffer({ size: this._buffers.specBuf.size, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
    const rGeom = dev.createBuffer({ size: 88 * 4, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
    const rStats = dev.createBuffer({ size: 16 * 4, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
    const rW = dev.createBuffer({ size: sampleWCount * 16, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });

    const enc = dev.createCommandEncoder();
    enc.copyBufferToBuffer(this._buffers.specBuf, 0, rSpec, 0, this._buffers.specBuf.size);
    enc.copyBufferToBuffer(this._buffers.wValBuf, L.offGeom * 4, rGeom, 0, 88 * 4);
    enc.copyBufferToBuffer(this._buffers.actBuf, L.offStats * 4, rStats, 0, 16 * 4);
    enc.copyBufferToBuffer(this._buffers.wPackedBuf, 0, rW, 0, sampleWCount * 16);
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
      let sumD = 0; let sumCoh = 0; let sumWig = 0; let wigCnt = 0;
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

    const layerCaps = [];
    for (let l = 0; l < L.numLayers; l++) layerCaps.push(geomArr[80 + l]);

    const slotHist = [0, 0, 0, 0, 0, 0];
    const maxSlots = Math.max(2, Math.min(16, this.config.dirtySlots | 0));
    for (let i = 0; i < sampleWCount; i++) {
      const base = i * 4;
      const w0 = wArr[base];
      if (((w0 >>> 20) & 3) === 0) { slotHist[0]++; continue; }
      let cnt = 0;
      for (let j = 0; j < maxSlots; j++) {
        const word = wArr[base + (j >> 2)];
        if (((word >>> ((j & 3) * 5)) & 31) >= 2) cnt++;
      }
      if (cnt === 0) slotHist[0]++;
      else if (cnt === 1) slotHist[1]++;
      else if (cnt === 2) slotHist[2]++;
      else if (cnt <= 4) slotHist[3]++;
      else if (cnt <= 8) slotHist[4]++;
      else slotHist[5]++;
    }

    return {
      spectral: {
        l2: summarizeRange(0, L.outDims),
        l1: summarizeRange(L.specL1Base, L.H0),
        geomS: summarizeRange(L.specGeomBase + 32, 16)
      },
      geom: tokens,
      layerCaps,
      slotHist,
      stats: {
        centerShifts: statsArr[4],
        strideShifts: statsArr[5],
        geomBrakes: statsArr[6]
      }
    };
  }

  async inferSingle(rawImg784) {
    const cfg = this.config;
    const isDirect10 = cfg.outputHeadMode === 'direct10';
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
      const res = await this._evaluateBoltzmannGPU('val', [prep]);
      shot24 = res.shotsFlat.slice(0, 24);
    } else {
      const dev = this.device;
      const L = this._layout;
      const pack = packSamplesForGPU([prep], cfg.arch);
      const offLabels = pack.packed.length;
      const offGolay = offLabels + 1;
      const bufData = new Uint32Array(offGolay + 240);
      bufData.set(pack.packed, 0);
      bufData[offLabels] = 0;
      bufData.set(this._golayU32, offGolay);

      const singleDsBuf = dev.createBuffer({ size: Math.max(16, bufData.byteLength), usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });
      dev.queue.writeBuffer(singleDsBuf, 0, bufData);
      const singleBg = dev.createBindGroup({
        layout: this._bgl,
        entries: [
          { binding: 0, resource: { buffer: this._buffers.paramsRingBuf, offset: 0, size: PARAMS_STRUCT_WORDS * 4 } },
          { binding: 1, resource: { buffer: singleDsBuf } },
          { binding: 2, resource: { buffer: this._buffers.wPackedBuf } },
          { binding: 3, resource: { buffer: this._buffers.wValBuf } },
          { binding: 4, resource: { buffer: this._buffers.remBuf } },
          { binding: 5, resource: { buffer: this._buffers.actBuf } },
          { binding: 6, resource: { buffer: this._buffers.specBuf } }
        ]
      });

      const slotHost = new Uint32Array(PARAMS_SLOT_BYTES / 4);
      this._packParamsSlot(slotHost, 0, {
        ds: { count: 1, wordsPerSample: pack.wordsPerSample, offLabels, offGolay },
        batchSize: 1, batchOffset: 0, epoch: 1, evalMode: true,
        baseOrdL1: cfg.gradDivL1Ord, baseOrdL2: cfg.gradDivL2Ord, baseOrdKan: cfg.gradDivKanOrd,
        baseCapL1: 2, baseCapL2: 2, baseCapKan: 2, freezeGeom: true,
        specWritePtr: 0, specSamplesSeen: 0
      });
      dev.queue.writeBuffer(this._buffers.paramsRingBuf, 0, slotHost);

      const rShot = dev.createBuffer({ size: 24 * 4, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
      const rHid = dev.createBuffer({ size: L.H0 * 4, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
      const enc = dev.createCommandEncoder();
      const pass = enc.beginComputePass();
      pass.setBindGroup(0, singleBg, [0]);
      if (cfg.arch === 'deform_2d' && cfg.kanBeforeDeform) {
        pass.setPipeline(this._pipelines.preKan);
        pass.dispatchWorkgroups(1);
      }
      pass.setPipeline(this._pipelines.fwdL1);
      pass.dispatchWorkgroups(Math.ceil(L.H0 / 64), 1);
      pass.setPipeline(this._pipelines.actAttn);
      pass.dispatchWorkgroups(1);
      for (let l = 1; l < L.numLayers; l++) {
        pass.setPipeline(this._pipelines.denseFwd[l]);
        pass.dispatchWorkgroups(1);
      }
      pass.setPipeline(this._pipelines.outHead);
      pass.dispatchWorkgroups(1);
      pass.end();
      enc.copyBufferToBuffer(this._buffers.actBuf, L.offShot24 * 4, rShot, 0, 24 * 4);
      enc.copyBufferToBuffer(this._buffers.actBuf, L.offH0 * 4, rHid, 0, L.H0 * 4);
      dev.queue.submit([enc.finish()]);

      await Promise.all([rShot.mapAsync(GPUMapMode.READ), rHid.mapAsync(GPUMapMode.READ)]);
      shot24 = new Int32Array(rShot.getMappedRange().slice(0));
      hiddenAct = new Int32Array(rHid.getMappedRange().slice(0));
      rShot.unmap(); rHid.unmap();
      rShot.destroy(); rHid.destroy(); singleDsBuf.destroy();
    }

    const inferMs = performance.now() - t0;
    const aligns = new Int32Array(10);
    const bits24 = new Uint8Array(24);

    if (isDirect10) {
      let bestC = 0;
      let bestS = -2147483648;
      for (let c = 0; c < 10; c++) {
        aligns[c] = shot24[c];
        if (shot24[c] > bestS) { bestS = shot24[c]; bestC = c; }
      }
      return {
        predictedClass: bestC,
        golayStatus: 'DIRECT_10',
        errorsCorrected: 0,
        isDirect10: true,
        shot24,
        bits24,
        aligns,
        hiddenAct,
        curvPlane: prep.curv,
        inferMs
      };
    }

    for (let d = 0; d < 24; d++) bits24[d] = shot24[d] >= 0 ? 1 : 0;
    const golay = this.codebook.decodeBits(bits24);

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
      isDirect10: false,
      shot24,
      bits24,
      aligns,
      hiddenAct,
      curvPlane: prep.curv,
      inferMs
    };
  }

  /**
   * Returns true if two engines share an identical GPU structural weight layout
   * so weights, remainders, and spectral states can be cloned directly on GPU.
   */
  hasCompatibleLayout(other) {
    if (!other || !this._layout || !other._layout) return false;
    if (this.config.arch !== other.config.arch) return false;
    const a = this._layout;
    const b = other._layout;
    if (this.config.arch === 'unified_bm') {
      return a.totalSlots === b.totalSlots && a.totalWeightCells === b.totalWeightCells && a.readoutLen === b.readoutLen;
    }
    return (
      a.inDim === b.inDim &&
      a.numLayers === b.numLayers &&
      a.outHeadMode === b.outHeadMode &&
      a.totalWeightCells === b.totalWeightCells &&
      a.kanLayerMask === b.kanLayerMask &&
      a.specGroupsTotal === b.specGroupsTotal &&
      this._buffers.wValBuf?.size === other._buffers.wValBuf?.size &&
      this._buffers.remBuf?.size === other._buffers.remBuf?.size
    );
  }

  /**
   * Updates mutable F_25 trajectory hyperparameters mid-flight without resetting GPU weights.
   */
  updateTrajectoryConfig(patch = {}) {
    const allowed = [
      'batchSize', 'stepCapL1', 'stepCapL2', 'stepCapKan', 'stepCapTaper',
      'gradDivL1Ord', 'gradDivL2Ord', 'gradDivKanOrd', 'gradDivPosOrd', 'gradDivStrideOrd',
      'targetMarginOrd', 'marginOrd', 'activationTauOrd',
      'scheduleMode', 'enableFwhtSpectral', 'weightBrakeThreshold', 'weightAccelThreshold',
      'maxDeltaOrd', 'geomAutoBrake',
      'learnReluCap', 'reluCapOrd', 'hiddenActivation', 'attnActivation',
      'dirtySlots', 'maxWeightOrd', 'epochs', 'kanMultiHeadRope', 'mazeSchedule',
      'bmTrainable', 'bmMarginOrd', 'bmGradDivWOrd', 'bmGradDivGainOrd', 'bmGradDivKanOrd',
      'bmTrainKan', 'bmQuantumConserve'
    ];
    for (const k of allowed) {
      if (patch[k] !== undefined) this.config[k] = patch[k];
    }
    if (patch.targetMarginOrd === undefined && patch.marginOrd !== undefined) {
      this.config.targetMarginOrd = patch.marginOrd;
    }
  }

  /**
   * Clones all mutable GPU state buffers from a structurally compatible peer engine
   * via a single GPU copyBufferToBuffer pass (< 0.5 ms on M1 unified memory), then
   * optionally applies trajectory hyperparameter mutations.
   */
  async cloneStateFrom(srcEngine, configPatch = {}) {
    if (!this.hasCompatibleLayout(srcEngine)) {
      throw new Error('Cannot GPU-clone state between structurally incompatible engine layouts');
    }
    const dev = this.device;
    const enc = dev.createCommandEncoder();
    if (this.config.arch === 'unified_bm') {
      enc.copyBufferToBuffer(srcEngine._buffers.bmWeightBuf, 0, this._buffers.bmWeightBuf, 0, this._buffers.bmWeightBuf.size);
      enc.copyBufferToBuffer(srcEngine._buffers.bmReadoutBuf, 0, this._buffers.bmReadoutBuf, 0, this._buffers.bmReadoutBuf.size);
    } else {
      enc.copyBufferToBuffer(srcEngine._buffers.wPackedBuf, 0, this._buffers.wPackedBuf, 0, this._buffers.wPackedBuf.size);
      enc.copyBufferToBuffer(srcEngine._buffers.wValBuf, 0, this._buffers.wValBuf, 0, this._buffers.wValBuf.size);
      enc.copyBufferToBuffer(srcEngine._buffers.remBuf, 0, this._buffers.remBuf, 0, this._buffers.remBuf.size);
      enc.copyBufferToBuffer(srcEngine._buffers.specBuf, 0, this._buffers.specBuf, 0, this._buffers.specBuf.size);
      this._specWritePtr = srcEngine._specWritePtr;
      this._specSamplesSeen = srcEngine._specSamplesSeen;
    }
    dev.queue.submit([enc.finish()]);
    await dev.queue.onSubmittedWorkDone();
    this.updateTrajectoryConfig(configPatch);
  }

  /**
   * Withdraws this engine's entire mutable GPU state into a compact parked arena bundle
   * so more candidate networks than active GPU slots can time-share in parallel.
   */
  async withdrawStateToArena() {
    const dev = this.device;
    const b = this._buffers;
    const enc = dev.createCommandEncoder();
    const mkPark = (src) => {
      const dst = dev.createBuffer({
        size: src.size,
        usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC
      });
      enc.copyBufferToBuffer(src, 0, dst, 0, src.size);
      return dst;
    };

    if (this.config.arch === 'unified_bm') {
      const bmWeightBuf = mkPark(b.bmWeightBuf);
      const bmReadoutBuf = mkPark(b.bmReadoutBuf);
      dev.queue.submit([enc.finish()]);
      await dev.queue.onSubmittedWorkDone();
      return {
        arch: 'unified_bm',
        config: { ...this.config },
        layoutSig: `bm_${this._layout.totalSlots}_${this._layout.totalWeightCells}_${this._layout.readoutLen}`,
        buffers: { bmWeightBuf, bmReadoutBuf },
        destroy() {
          bmWeightBuf.destroy();
          bmReadoutBuf.destroy();
        }
      };
    }

    const wPackedBuf = mkPark(b.wPackedBuf);
    const wValBuf = mkPark(b.wValBuf);
    const remBuf = mkPark(b.remBuf);
    const specBuf = mkPark(b.specBuf);
    dev.queue.submit([enc.finish()]);
    await dev.queue.onSubmittedWorkDone();
    return {
      arch: this.config.arch,
      config: { ...this.config },
      layoutSig: `${this.config.arch}_${this._layout.H0}_${this._layout.tokenChannels}_${this._layout.tape1Len}_${this._layout.tapsPerCh}_${this._layout.inDim}_${this._layout.numLayers}_${this._layout.totalWeightCells}_${this._layout.outHeadMode}_${this._layout.kanLayerMask}_${b.wValBuf.size}`,
      specWritePtr: this._specWritePtr,
      specSamplesSeen: this._specSamplesSeen,
      buffers: { wPackedBuf, wValBuf, remBuf, specBuf },
      destroy() {
        wPackedBuf.destroy();
        wValBuf.destroy();
        remBuf.destroy();
        specBuf.destroy();
      }
    };
  }

  /**
   * Inserts a previously withdrawn GPU arena state bundle back into this active engine slot.
   */
  async insertStateFromArena(parked, configPatch = {}) {
    if (!parked || !parked.buffers) throw new Error('Invalid parked GPU state bundle');
    const dev = this.device;
    const b = this._buffers;
    const enc = dev.createCommandEncoder();
    if (this.config.arch === 'unified_bm') {
      if (parked.arch !== 'unified_bm' || parked.buffers.bmWeightBuf.size !== b.bmWeightBuf.size) {
        throw new Error('Incompatible BM state bundle for active GPU slot');
      }
      enc.copyBufferToBuffer(parked.buffers.bmWeightBuf, 0, b.bmWeightBuf, 0, b.bmWeightBuf.size);
      enc.copyBufferToBuffer(parked.buffers.bmReadoutBuf, 0, b.bmReadoutBuf, 0, b.bmReadoutBuf.size);
    } else {
      if (parked.arch !== this.config.arch || parked.buffers.wPackedBuf.size !== b.wPackedBuf.size) {
        throw new Error('Incompatible neural state bundle for active GPU slot');
      }
      enc.copyBufferToBuffer(parked.buffers.wPackedBuf, 0, b.wPackedBuf, 0, b.wPackedBuf.size);
      enc.copyBufferToBuffer(parked.buffers.wValBuf, 0, b.wValBuf, 0, b.wValBuf.size);
      enc.copyBufferToBuffer(parked.buffers.remBuf, 0, b.remBuf, 0, b.remBuf.size);
      enc.copyBufferToBuffer(parked.buffers.specBuf, 0, b.specBuf, 0, b.specBuf.size);
      this._specWritePtr = parked.specWritePtr || 0;
      this._specSamplesSeen = parked.specSamplesSeen || 0;
    }
    dev.queue.submit([enc.finish()]);
    await dev.queue.onSubmittedWorkDone();
    this.updateTrajectoryConfig({ ...parked.config, ...configPatch });
  }

  /**
   * Expanding-Board Continuation: swaps the active GPU dataset tile (e.g., 5k -> 15k -> 60k)
   * while keeping 100% of live trained weights, remainders, and spectral history intact on GPU.
   */
  swapDatasetTile(trainPrepared, valPrepared, testPrepared) {
    const dev = this.device;
    const arch = this.config.arch;
    const { dsTrain, dsVal, dsTest } = this._getOrUploadDatasetSplits(trainPrepared, valPrepared, testPrepared, arch);
    if (dsTrain.inDim !== this._layout.inDim) {
      throw new Error(`Cannot swap dataset tile with mismatched input dimension (${dsTrain.inDim} vs ${this._layout.inDim})`);
    }
    this._trainPrepared = trainPrepared;
    this._valPrepared = valPrepared;
    this._testPrepared = testPrepared;

    const b = this._buffers;
    b.dsTrain = dsTrain;
    b.dsVal = dsVal;
    b.dsTest = dsTest;

    if (arch === 'unified_bm') {
      const makeBmBg = (dsGpuBuf) => dev.createBindGroup({
        layout: this._bmBgl,
        entries: [
          { binding: 0, resource: { buffer: b.bmParamsRingBuf, offset: 0, size: BM_PARAMS_WORDS * 4 } },
          { binding: 1, resource: { buffer: dsGpuBuf } },
          { binding: 2, resource: { buffer: b.bmMetaBuf } },
          { binding: 3, resource: { buffer: b.bmTapsBuf } },
          { binding: 4, resource: { buffer: b.bmWeightBuf } },
          { binding: 5, resource: { buffer: b.bmReadoutBuf } },
          { binding: 6, resource: { buffer: b.bmOutBuf } }
        ]
      });
      b.bgTrain = makeBmBg(dsTrain.gpuBuf);
      b.bgVal = makeBmBg(dsVal.gpuBuf);
      b.bgTest = makeBmBg(dsTest.gpuBuf);
    } else {
      const makeBindGroup = (dsGpuBuf) => dev.createBindGroup({
        layout: this._bgl,
        entries: [
          { binding: 0, resource: { buffer: b.paramsRingBuf, offset: 0, size: PARAMS_STRUCT_WORDS * 4 } },
          { binding: 1, resource: { buffer: dsGpuBuf } },
          { binding: 2, resource: { buffer: b.wPackedBuf } },
          { binding: 3, resource: { buffer: b.wValBuf } },
          { binding: 4, resource: { buffer: b.remBuf } },
          { binding: 5, resource: { buffer: b.actBuf } },
          { binding: 6, resource: { buffer: b.specBuf } }
        ]
      });
      b.bgTrain = makeBindGroup(dsTrain.gpuBuf);
      b.bgVal = makeBindGroup(dsVal.gpuBuf);
      b.bgTest = makeBindGroup(dsTest.gpuBuf);
    }

    return {
      trainCount: dsTrain.count,
      valCount: dsVal.count,
      testCount: dsTest.count
    };
  }

  releaseWeightBuffers() {
    const b = this._buffers;
    if (!b) return;
    for (const key of [
      'paramsRingBuf', 'wPackedBuf', 'wValBuf', 'remBuf', 'actBuf', 'specBuf',
      'snapPackedBuf', 'snapValBuf',
      'bmWeightBuf', 'bmReadoutBuf', 'bmParamsRingBuf', 'bmOutBuf',
      'snapBmWeightBuf', 'snapBmReadoutBuf'
    ]) {
      if (b[key] && b[key].destroy) b[key].destroy();
    }
    this._buffers = {};
    this._hasSnapshot = false;
  }

  destroy() {
    this.releaseWeightBuffers();
    if (!this._ownsShared) return;
    if (this._golayTblGpuBuf) {
      this._golayTblGpuBuf.destroy();
      this._golayTblGpuBuf = null;
    }
    for (const entry of this._dsCache.values()) {
      entry.dsTrain.gpuBuf.destroy();
      entry.dsVal.gpuBuf.destroy();
      entry.dsTest.gpuBuf.destroy();
    }
    this._dsCache.clear();
    for (const bm of this._bmCache.values()) {
      bm.bmMetaBuf.destroy();
      bm.bmTapsBuf.destroy();
      if (bm.bmWeightInitBuf) bm.bmWeightInitBuf.destroy();
      if (bm.bmReadoutInitBuf) bm.bmReadoutInitBuf.destroy();
    }
    this._bmCache.clear();
  }
}
