/**
 * Pure-Integer Golden Latent Space & Conditional Dirty-Dorf Autoencoder
 *
 * Models a disentangled, zero-float, zero-softmax Golden Latent Space:
 *
 *   z = (z_id, z_style)
 *
 *   1. Macro Identity Attractor `z_id` (24-D Extended Binary Golay (24, 12, d=8), +/- F_12 = +/-144):
 *      Discrete topological class attractors separated by minimum Hamming distance 8.
 *   2. Micro Style Residual `z_style` (K = 16 signed Dirty-Dorf coordinates in [-F_11, +F_11] = [-89, +89]):
 *      Encodes writer-specific within-class geometry (slant, stroke thickness, loop openness, shift),
 *      regularized by a pure-integer Golden Prior (ordinal decay toward 0) and a deterministic
 *      20% zero-style canonical anchor so `decodeClass(c, null)` always renders a clean archetype.
 *
 * Composes strictly from existing Numerak deep_learning primitives:
 *   - GoldenBoltzmann (`FIB_I32`)
 *   - GoldenECC (`createGolayClassCodebook`)
 *   - GoldenDirtyDorfBackprop (`DIRTY_SLOTS`, `fibOrdinalFloor`, `evalDirtyCell`,
 *     `reshapeDirtyCell`, `packDirtyMagnitude`)
 */

import { FIB_I32 } from './GoldenBoltzmann.js';
import { createGolayClassCodebook } from './GoldenECC.js';
import {
  DIRTY_SLOTS,
  fibOrdinalFloor,
  evalDirtyCell,
  reshapeDirtyCell,
  packDirtyMagnitude
} from './GoldenDirtyDorfBackprop.js';

export class GoldenLatentAutoencoder {
  constructor({
    pixelDim = 784,
    encHidden = 96,
    styleDim = 24,
    decHidden = 144,
    numClasses = 10,
    idScale = FIB_I32[12],    // F_12 = 144 (macro Golay identity amplitude)
    styleMax = FIB_I32[12],   // F_12 = 144 (micro style residual cap)
    pixelMargin = FIB_I32[16],// F_16 = 987 (pure-integer pixel hinge margin)
    inkBoost = FIB_I32[3],    // F_3  = 2   (foreground ink balance maximizing pixel IoU)
    seed = 2027
  } = {}) {
    this.pixelDim = pixelDim;
    this.encHidden = encHidden;
    this.styleDim = styleDim;
    this.idDim = 24;
    this.latentDim = this.idDim + styleDim;
    this.decHidden = decHidden;
    this.numClasses = numClasses;
    this.idScale = idScale;
    this.styleMax = styleMax;
    this.pixelMargin = pixelMargin;
    this.inkBoost = inkBoost;
    this.codebook = createGolayClassCodebook(numClasses);

    // Dirty Dorf Tape E1: pixelDim -> encHidden
    this.e1Len = encHidden * pixelDim;
    this.e1Signs = new Int8Array(this.e1Len);
    this.e1Ords = new Uint8Array(this.e1Len * DIRTY_SLOTS);
    this.e1Val = new Int32Array(this.e1Len);
    this.be1Signs = new Int8Array(encHidden);
    this.be1Ords = new Uint8Array(encHidden * DIRTY_SLOTS);
    this.be1Val = new Int32Array(encHidden);

    // Dirty Dorf Tape E2: encHidden -> styleDim
    this.e2Len = styleDim * encHidden;
    this.e2Signs = new Int8Array(this.e2Len);
    this.e2Ords = new Uint8Array(this.e2Len * DIRTY_SLOTS);
    this.e2Val = new Int32Array(this.e2Len);
    this.be2Signs = new Int8Array(styleDim);
    this.be2Ords = new Uint8Array(styleDim * DIRTY_SLOTS);
    this.be2Val = new Int32Array(styleDim);

    // Dirty Dorf Tape D1: (24 + styleDim) -> decHidden
    this.d1Len = decHidden * this.latentDim;
    this.d1Signs = new Int8Array(this.d1Len);
    this.d1Ords = new Uint8Array(this.d1Len * DIRTY_SLOTS);
    this.d1Val = new Int32Array(this.d1Len);
    this.bd1Signs = new Int8Array(decHidden);
    this.bd1Ords = new Uint8Array(decHidden * DIRTY_SLOTS);
    this.bd1Val = new Int32Array(decHidden);

    // Dirty Dorf Tape D2: decHidden -> pixelDim (stored row-major [h * pixelDim + p] for cache locality)
    this.d2Len = decHidden * pixelDim;
    this.d2Signs = new Int8Array(this.d2Len);
    this.d2Ords = new Uint8Array(this.d2Len * DIRTY_SLOTS);
    this.d2Val = new Int32Array(this.d2Len);
    this.bd2Signs = new Int8Array(pixelDim);
    this.bd2Ords = new Uint8Array(pixelDim * DIRTY_SLOTS);
    this.bd2Val = new Int32Array(pixelDim);

    // Exact Euclidean quotient-remainder gradient accumulators
    this._remE1 = new Int32Array(this.e1Len);
    this._remBE1 = new Int32Array(encHidden);
    this._remE2 = new Int32Array(this.e2Len);
    this._remBE2 = new Int32Array(styleDim);
    this._remD1 = new Int32Array(this.d1Len);
    this._remBD1 = new Int32Array(decHidden);
    this._remD2 = new Int32Array(this.d2Len);
    this._remBD2 = new Int32Array(pixelDim);

    this._sampleCounter = 0;
    this.stats = {
      seedOps: 0,
      upShiftOps: 0,
      downShiftOps: 0,
      subductOps: 0,
      superductOps: 0,
      dirtyInsertOps: 0
    };

    let rng = (seed | 0) || 1;
    const nextU32 = () => {
      rng = (rng + 0x9E3779B9) | 0;
      let z = rng;
      z = Math.imul(z ^ (z >>> 16), 0x85ebca6b);
      z = Math.imul(z ^ (z >>> 13), 0xc2b2ae35);
      return (z ^ (z >>> 16)) >>> 0;
    };

    const initSparse = (signs, ords, val, len, mask, ordA, valA, ordB, valB) => {
      for (let i = 0; i < len; i++) {
        const r = nextU32() & mask;
        if (r === 0) {
          signs[i] = 1; ords[i * DIRTY_SLOTS] = ordA; val[i] = valA;
        } else if (r === 1) {
          signs[i] = -1; ords[i * DIRTY_SLOTS] = ordA; val[i] = -valA;
        } else if (r === 2) {
          signs[i] = 1; ords[i * DIRTY_SLOTS] = ordB; val[i] = valB;
        } else if (r === 3) {
          signs[i] = -1; ords[i * DIRTY_SLOTS] = ordB; val[i] = -valB;
        }
      }
    };

    // Balanced Matrix-Grammar Dirty Dorf initialization so style gradients flow from Batch 1
    initSparse(this.e1Signs, this.e1Ords, this.e1Val, this.e1Len, 7, 5, 5, 4, 3);
    initSparse(this.e2Signs, this.e2Ords, this.e2Val, this.e2Len, 3, 5, 5, 4, 3);
    initSparse(this.d1Signs, this.d1Ords, this.d1Val, this.d1Len, 3, 5, 5, 4, 3);
    initSparse(this.d2Signs, this.d2Ords, this.d2Val, this.d2Len, 15, 4, 3, 3, 2);

    // Initialize pixel biases slightly negative (-34 = -F_9) matching sparse ~13% MNIST ink prior
    for (let p = 0; p < pixelDim; p++) {
      packDirtyMagnitude(this.bd2Signs, this.bd2Ords, p, -1, FIB_I32[9]);
      this.bd2Val[p] = evalDirtyCell(this.bd2Signs, this.bd2Ords, p);
    }
  }

  /**
   * Builds bipolar Golay identity attractor `zId24` in `{-idScale, +idScale}^24` for a class.
   * Uses a fixed alternating coset mask `(d & 1)` that preserves exact Golay distance d >= 8
   * while guaranteeing Class 0 is balanced (12 positive / 12 negative) instead of all-negative.
   */
  encodeClassIdentity(classId) {
    const bits = this.codebook.encodeClass(classId);
    const zId = new Int32Array(24);
    for (let d = 0; d < 24; d++) {
      const balancedBit = bits[d] ^ (d & 1);
      zId[d] = balancedBit === 1 ? this.idScale : -this.idScale;
    }
    return zId;
  }

  /**
   * Encodes a 784-pixel digit into its compact K-D Golden style vector `zStyle`
   * plus its exact Matrix-Grammar Dirty Dorf factor packing (`dirtySigns`, `dirtyOrds`).
   */
  encodeStyle(img784) {
    const P = this.pixelDim;
    const EH = this.encHidden;
    const K = this.styleDim;

    const activePx = [];
    for (let p = 0; p < P; p++) if (img784[p] > 0) activePx.push(p);
    const nAct = activePx.length;
    const actNorm = Math.max(64, nAct);

    const zE1 = new Int32Array(EH);
    const hE1 = new Int32Array(EH);
    const e1Val = this.e1Val;
    const be1Val = this.be1Val;

    for (let h = 0; h < EH; h++) {
      let acc = be1Val[h];
      const base = h * P;
      for (let i = 0; i < nAct; i++) acc += e1Val[base + activePx[i]];
      zE1[h] = acc;
      const a = ((acc << 4) / actNorm) | 0;
      if (a >= 0) {
        hE1[h] = a > 256 ? 256 : a;
      } else {
        const neg = a >> 3;
        hE1[h] = neg < -32 ? -32 : neg;
      }
    }

    const zStyleRaw = new Int32Array(K);
    const zStyle = new Int32Array(K);
    const dirtySigns = new Int8Array(K);
    const dirtyOrds = new Uint8Array(K * DIRTY_SLOTS);
    const e2Val = this.e2Val;
    const be2Val = this.be2Val;
    const cap = this.styleMax;

    for (let k = 0; k < K; k++) {
      let acc = be2Val[k];
      const base = k * EH;
      for (let h = 0; h < EH; h++) {
        const ah = hE1[h];
        if (ah !== 0) acc += ah * e2Val[base + h];
      }
      zStyleRaw[k] = acc;
      const sVal = acc >> 5;
      const clamped = sVal > cap ? cap : sVal < -cap ? -cap : sVal;
      zStyle[k] = clamped;
      packDirtyMagnitude(dirtySigns, dirtyOrds, k, clamped >= 0 ? 1 : -1, Math.abs(clamped));
    }

    return { activePx, actNorm, zE1, hE1, zStyleRaw, zStyle, dirtySigns, dirtyOrds };
  }

  /**
   * Decodes any joint Golden latent vector `(zId24, zStyle)` into 784 pixel logits and binary pixels.
   */
  decodeFromLatent(zId24, zStyle = null) {
    const L = this.latentDim;
    const DH = this.decHidden;
    const P = this.pixelDim;
    const K = this.styleDim;

    const zBus = new Int32Array(L);
    for (let d = 0; d < 24; d++) zBus[d] = zId24[d];
    if (zStyle) {
      for (let k = 0; k < K; k++) zBus[24 + k] = zStyle[k];
    }

    const zD1 = new Int32Array(DH);
    const hD1 = new Int32Array(DH);
    const d1Val = this.d1Val;
    const bd1Val = this.bd1Val;

    for (let h = 0; h < DH; h++) {
      let acc = bd1Val[h];
      const base = h * L;
      for (let j = 0; j < L; j++) {
        const zj = zBus[j];
        if (zj !== 0) acc += zj * d1Val[base + j];
      }
      zD1[h] = acc;
      if (acc >= 0) {
        const a = acc >> 7;
        hD1[h] = a > 256 ? 256 : a;
      } else {
        const neg = acc >> 10;
        hD1[h] = neg < -32 ? -32 : neg;
      }
    }

    const logits784 = new Int32Array(P);
    const d2Val = this.d2Val;
    for (let h = 0; h < DH; h++) {
      const ah = hD1[h];
      if (ah === 0) continue;
      const row = h * P;
      for (let p = 0; p < P; p++) {
        logits784[p] += ah * d2Val[row + p];
      }
    }

    const bd2Val = this.bd2Val;
    const reconBits = new Uint8Array(P);
    for (let p = 0; p < P; p++) {
      const lg = (bd2Val[p] + (logits784[p] >> 4)) | 0;
      logits784[p] = lg;
      if (lg > 0) reconBits[p] = 1;
    }

    return { zBus, zD1, hD1, logits784, reconBits };
  }

  /**
   * Decodes a canonical or style-conditioned digit for class `classId`.
   */
  decodeClass(classId, zStyle = null) {
    return this.decodeFromLatent(this.encodeClassIdentity(classId), zStyle);
  }

  /**
   * Pure-integer Fibonacci-ratio latent interpolation between `(zIdA, zStyleA)` and `(zIdB, zStyleB)`.
   */
  morphLatents(zIdA, zStyleA, zIdB, zStyleB, fibNum, fibDen) {
    const wA = fibDen - fibNum;
    const wB = fibNum;
    const zId = new Int32Array(24);
    for (let d = 0; d < 24; d++) {
      zId[d] = ((zIdA[d] * wA + zIdB[d] * wB) / fibDen) | 0;
    }
    const zStyle = new Int32Array(this.styleDim);
    for (let k = 0; k < this.styleDim; k++) {
      const sA = zStyleA ? zStyleA[k] : 0;
      const sB = zStyleB ? zStyleB[k] : 0;
      zStyle[k] = ((sA * wA + sB * wB) / fibDen) | 0;
    }
    return { zId, zStyle, ...this.decodeFromLatent(zId, zStyle) };
  }

  /**
   * Shifts a single style coordinate up or down in Matrix-Grammar Dirty Dorf space
   * (multiplying that deformation axis by approximately phi^(dir)).
   */
  shiftStyleAxis(zStyle, axisIdx, dir = 1, stepOrd = 5) {
    const out = new Int32Array(zStyle);
    const signs = new Int8Array(1);
    const ords = new Uint8Array(DIRTY_SLOTS);
    const v = out[axisIdx];
    packDirtyMagnitude(signs, ords, 0, v >= 0 ? 1 : -1, Math.abs(v));
    reshapeDirtyCell(signs, ords, 0, dir >= 0 ? 1 : -1, stepOrd);
    const shifted = evalDirtyCell(signs, ords, 0);
    const cap = this.styleMax;
    out[axisIdx] = shifted > cap ? cap : shifted < -cap ? -cap : shifted;
    return out;
  }

  /**
   * Deterministic Weyl golden-ratio quasirandom sampler over Fibonacci style magnitudes (zero floats).
   */
  sampleWeylStyle(stepIndex, maxOrd = 10) {
    const zStyle = new Int32Array(this.styleDim);
    const cap = this.styleMax;
    // Weyl stride using coprime Fibonacci multipliers F_17=1597, F_18=2584
    for (let k = 0; k < this.styleDim; k++) {
      const u = ((stepIndex + 1) * 1597 + (k + 1) * 987) % 2584;
      // Sparse Fibonacci-Laplace distribution: ~40% exact zero, rest Fibonacci ordinals
      const centered = u - 1292; // [-1292, +1291]
      const absC = Math.abs(centered);
      if (absC < 512) {
        zStyle[k] = 0;
      } else {
        const ord = Math.min(maxOrd, 3 + (((absC - 512) * (maxOrd - 3)) / 780) | 0);
        const mag = Math.min(cap, FIB_I32[ord]);
        zStyle[k] = centered >= 0 ? mag : -mag;
      }
    }
    return zStyle;
  }

  /**
   * Analysis-by-Synthesis counterfactual scoring: renders hypothesis `classId` in the digit's
   * exact extracted handwriting style `zStyle` and computes pure-integer generative pixel
   * likelihood (`genEnergy`) and foreground IoU (`iouPermille`) against `rawImg784`.
   */
  scoreHypothesis(rawImg784, classId, zStyle) {
    const dec = this.decodeClass(classId, zStyle);
    const logits = dec.logits784;
    const recon = dec.reconBits;
    const cap = this.pixelMargin;
    const boost = this.inkBoost;

    let genEnergy = 0;
    let inter = 0;
    let union = 0;
    for (let p = 0; p < this.pixelDim; p++) {
      const xOn = rawImg784[p] > 0;
      const rOn = recon[p] > 0;
      if (xOn && rOn) inter++;
      if (xOn || rOn) union++;

      let lg = logits[p];
      if (lg > cap) lg = cap;
      else if (lg < -cap) lg = -cap;
      genEnergy += xOn ? (lg * boost) : -lg;
    }
    const iouPermille = union > 0 ? (((inter * 1000) / union) | 0) : 0;

    return {
      classId,
      genEnergy,
      iouPermille,
      reconBits: recon,
      logits784: logits
    };
  }

  /**
   * All-class multi-sample least-anomaly search: evaluates `numProbes` deterministic Weyl
   * style perturbations around `E_style(rawImg784)` (plus the canonical zero-style anchor)
   * across every class `0..numClasses-1` and returns the least-anomaly class, minimum
   * unexplained anomaly (`1000 - bestIouPermille`), and per-class anomaly vector.
   */
  scoreAllClassesMultiSampleAnomaly(rawImg784, {
    numProbes = 5,
    probeMag = FIB_I32[8] // F_8 = 21 local Golden perturbation radius
  } = {}) {
    const K = this.styleDim;
    const cap = this.styleMax;
    const baseStyle = this.encodeStyle(rawImg784).zStyle;

    // Build probe bank: 0 = exact E_style(x), 1 = canonical zero-style, 2..M-1 = Weyl probes
    const probes = new Array(numProbes);
    probes[0] = baseStyle;
    if (numProbes >= 2) probes[1] = null;
    for (let m = 2; m < numProbes; m++) {
      const pStyle = new Int32Array(K);
      for (let k = 0; k < K; k++) {
        const u = ((m * 1597 + (k + 1) * 987) % 2584) - 1292;
        const delta = u > 430 ? probeMag : u < -430 ? -probeMag : 0;
        const v = baseStyle[k] + delta;
        pStyle[k] = v > cap ? cap : v < -cap ? -cap : v;
      }
      probes[m] = pStyle;
    }

    const perClassAnomaly = new Int32Array(this.numClasses);
    const perClassEnergy = new Int32Array(this.numClasses);
    let bestAnomClass = 0;
    let minAnomaly = 2147483647;
    let secondAnomaly = 2147483647;
    let bestEnergyClass = 0;
    let maxEnergy = -2147483648;

    for (let c = 0; c < this.numClasses; c++) {
      let cMinAnom = 1000;
      let cMaxEnergy = -2147483648;
      for (let m = 0; m < numProbes; m++) {
        const sc = this.scoreHypothesis(rawImg784, c, probes[m]);
        const anom = 1000 - sc.iouPermille;
        if (anom < cMinAnom) cMinAnom = anom;
        if (sc.genEnergy > cMaxEnergy) cMaxEnergy = sc.genEnergy;
      }
      perClassAnomaly[c] = cMinAnom;
      perClassEnergy[c] = cMaxEnergy;

      if (cMinAnom < minAnomaly) {
        secondAnomaly = minAnomaly;
        minAnomaly = cMinAnom;
        bestAnomClass = c;
      } else if (cMinAnom < secondAnomaly) {
        secondAnomaly = cMinAnom;
      }

      if (cMaxEnergy > maxEnergy) {
        maxEnergy = cMaxEnergy;
        bestEnergyClass = c;
      }
    }

    return {
      bestAnomClass,
      bestEnergyClass,
      minAnomaly,
      secondAnomaly,
      anomalyMargin: secondAnomaly - minAnomaly,
      maxEnergy,
      perClassAnomaly,
      perClassEnergy
    };
  }

  /**
   * Produces a manifold-denoised 28 x 28 binary digit by combining `rawImg784` with latent
   * decoder logits: drops spurious ink pixels strongly rejected by the manifold (`< -dropMargin`)
   * and completes broken strokes strongly supported by the manifold (`>= addMargin`).
   */
  blendDenoisedPixels(rawImg784, logits784, {
    dropMargin = FIB_I32[13], // F_13 = 233
    addMargin = FIB_I32[13]   // F_13 = 233
  } = {}) {
    const out = new Uint8Array(this.pixelDim);
    for (let p = 0; p < this.pixelDim; p++) {
      const lg = logits784[p];
      if (rawImg784[p] > 0) {
        out[p] = lg > -dropMargin ? 1 : 0;
      } else {
        out[p] = lg >= addMargin ? 1 : 0;
      }
    }
    return out;
  }

  /**
   * Pure-integer Fibonacci mini-batch training step with exact Euclidean quotient-remainder
   * Dirty Dorf tape reshaping, 20% deterministic zero-style canonical anchor, and Golden Prior
   * regularization on `zStyle`.
   */
  trainBatch(batchSamples, {
    stepCapD2 = 3,
    stepCapD1 = 3,
    stepCapE = 2,
    gradDivD2 = FIB_I32[17], // 1597
    gradDivD1 = FIB_I32[16], // 987
    gradDivE2 = FIB_I32[15], // 610
    gradDivE1 = FIB_I32[15], // 610
    priorShift = 4           // Golden Prior L1/ordinal pull (1/16)
  } = {}) {
    const P = this.pixelDim;
    const EH = this.encHidden;
    const K = this.styleDim;
    const L = this.latentDim;
    const DH = this.decHidden;
    const margin = this.pixelMargin;
    const boost = this.inkBoost;

    const remE1 = this._remE1;
    const remBE1 = this._remBE1;
    const remE2 = this._remE2;
    const remBE2 = this._remBE2;
    const remD1 = this._remD1;
    const remBD1 = this._remBD1;
    const remD2 = this._remD2;
    const remBD2 = this._remBD2;

    const d2Val = this.d2Val;
    const d1Val = this.d1Val;
    const e2Val = this.e2Val;

    const errPx = new Int32Array(P);
    const gD1 = new Int32Array(DH);
    const gStyle = new Int32Array(K);
    const gE1 = new Int32Array(EH);

    const touchedD2H = new Uint8Array(DH);
    const touchedD2P = new Uint8Array(P);
    const touchedE1P = new Uint8Array(P);

    let batchIouSum = 0;
    let batchMissedPx = 0;

    for (let s = 0; s < batchSamples.length; s++) {
      const sample = batchSamples[s];
      const img = sample.img;
      const target = sample.targetImg || img;
      const label = sample.label;
      const zeroStyle = (this._sampleCounter++ % 5) === 0;

      const enc = this.encodeStyle(img);
      const zId24 = this.encodeClassIdentity(label);
      const dec = this.decodeFromLatent(zId24, zeroStyle ? null : enc.zStyle);
      const { zBus, zD1, hD1, logits784, reconBits } = dec;

      // Track batch reconstruction IoU + collect margin-violating pixels
      let inter = 0;
      let union = 0;
      const missedPixels = [];
      for (let p = 0; p < P; p++) {
        const tOn = target[p] > 0;
        const rOn = reconBits[p] > 0;
        if (tOn && rOn) inter++;
        if (tOn || rOn) union++;

        const dir = tOn ? 1 : -1;
        const signed = dir * logits784[p];
        if (signed >= margin) continue;
        const def = Math.min(margin * 2, margin - signed);
        const baseErr = Math.max(1, def >> 5);
        const err = tOn ? (baseErr * boost) : -baseErr;
        errPx[p] = err;
        remBD2[p] += err;
        missedPixels.push(p);
        touchedD2P[p] = 1;
      }
      if (union > 0) batchIouSum += ((inter * 1000) / union) | 0;
      if (missedPixels.length === 0) continue;
      batchMissedPx += missedPixels.length;

      // Backprop D2 -> hD1 (Golden Leaky ReLU: positive >> 7, negative >> 10)
      gD1.fill(0);
      const nMiss = missedPixels.length;
      for (let h = 0; h < DH; h++) {
        const ah = hD1[h];
        const zd = zD1[h];
        if (ah !== 0) touchedD2H[h] = 1;
        const row = h * P;
        let gh = 0;
        for (let m = 0; m < nMiss; m++) {
          const p = missedPixels[m];
          const ep = errPx[p];
          if (ah !== 0) remD2[row + p] += ep * ah;
          gh += ep * d2Val[row + p];
        }
        if (zd >= 0) {
          if (ah < 256 || gh < 0) gD1[h] = gh >> 6;
        } else {
          if (ah > -32 || gh > 0) gD1[h] = gh >> 9;
        }
      }

      // Backprop D1 -> zBus (and style residual)
      gStyle.fill(0);
      for (let h = 0; h < DH; h++) {
        const gd = gD1[h];
        if (gd === 0) continue;
        remBD1[h] += gd;
        const row = h * L;
        for (let j = 0; j < L; j++) {
          const zj = zBus[j];
          if (zj !== 0) remD1[row + j] += gd * zj;
        }
        if (!zeroStyle) {
          for (let k = 0; k < K; k++) {
            gStyle[k] += gd * d1Val[row + 24 + k];
          }
        }
      }

      // Backprop into Encoder E2 & E1 when style was active
      if (!zeroStyle) {
        gE1.fill(0);
        const cap = this.styleMax;
        for (let k = 0; k < K; k++) {
          const sv = enc.zStyle[k];
          let gs = gStyle[k] >> 4;
          if ((sv >= cap && gs > 0) || (sv <= -cap && gs < 0)) gs = 0;
          // Pure-integer Golden Prior decay gently pulling unused/large style axes toward 0
          if (sv >= 16) gs -= (sv >> priorShift);
          else if (sv <= -16) gs += ((-sv) >> priorShift);
          if (gs === 0) continue;
          remBE2[k] += gs;
          const row2 = k * EH;
          for (let h = 0; h < EH; h++) {
            const ah = enc.hE1[h];
            if (ah !== 0) remE2[row2 + h] += gs * ah;
            const prod = gs * e2Val[row2 + h];
            if (enc.zE1[h] >= 0) {
              if (ah < 256 || prod < 0) gE1[h] += prod;
            } else {
              if (ah > -32 || prod > 0) gE1[h] += prod >> 3;
            }
          }
        }

        const activePx = enc.activePx;
        const nAct = activePx.length;
        const actNorm = enc.actNorm;
        for (let i = 0; i < nAct; i++) touchedE1P[activePx[i]] = 1;
        for (let h = 0; h < EH; h++) {
          const ge = gE1[h];
          if (ge === 0) continue;
          const geScaled = ((ge << 4) / actNorm) | 0;
          if (geScaled === 0) continue;
          remBE1[h] += geScaled;
          const row1 = h * P;
          for (let i = 0; i < nAct; i++) {
            remE1[row1 + activePx[i]] += geScaled;
          }
        }
      }
    }

    if (batchMissedPx === 0) {
      return { avgIouPermille: (batchIouSum / Math.max(1, batchSamples.length)) | 0, batchMissedPx: 0 };
    }

    const applyTape = (rem, signs, ords, val, len, div, cap) => {
      for (let i = 0; i < len; i++) {
        const q = (rem[i] / div) | 0;
        if (q !== 0) {
          rem[i] -= q * div;
          const ord = Math.min(cap, Math.max(2, fibOrdinalFloor(Math.abs(q))));
          reshapeDirtyCell(signs, ords, i, q > 0 ? 1 : -1, ord, this.stats);
          val[i] = evalDirtyCell(signs, ords, i);
        }
      }
    };

    // Reshape D2 biases & touched D2 rows/cols
    const bD2Div = Math.max(8, gradDivD2 >> 5);
    applyTape(remBD2, this.bd2Signs, this.bd2Ords, this.bd2Val, P, bD2Div, stepCapD2);
    const activeMissP = [];
    for (let p = 0; p < P; p++) if (touchedD2P[p]) activeMissP.push(p);
    for (let h = 0; h < DH; h++) {
      if (!touchedD2H[h]) continue;
      const row = h * P;
      for (let m = 0; m < activeMissP.length; m++) {
        const idx = row + activeMissP[m];
        const q = (remD2[idx] / gradDivD2) | 0;
        if (q !== 0) {
          remD2[idx] -= q * gradDivD2;
          const ord = Math.min(stepCapD2, Math.max(2, fibOrdinalFloor(Math.abs(q))));
          reshapeDirtyCell(this.d2Signs, this.d2Ords, idx, q > 0 ? 1 : -1, ord, this.stats);
          this.d2Val[idx] = evalDirtyCell(this.d2Signs, this.d2Ords, idx);
        }
      }
    }

    // Reshape D1 (style columns j >= 24 use half divisor to match lower average style amplitude)
    applyTape(remBD1, this.bd1Signs, this.bd1Ords, this.bd1Val, DH, Math.max(8, gradDivD1 >> 4), stepCapD1);
    const styleD1Div = Math.max(64, gradDivD1 >> 1);
    for (let h = 0; h < DH; h++) {
      const row = h * L;
      for (let j = 0; j < L; j++) {
        const div = j < 24 ? gradDivD1 : styleD1Div;
        const idx = row + j;
        const q = (remD1[idx] / div) | 0;
        if (q !== 0) {
          remD1[idx] -= q * div;
          const ord = Math.min(stepCapD1, Math.max(2, fibOrdinalFloor(Math.abs(q))));
          reshapeDirtyCell(this.d1Signs, this.d1Ords, idx, q > 0 ? 1 : -1, ord, this.stats);
          this.d1Val[idx] = evalDirtyCell(this.d1Signs, this.d1Ords, idx);
        }
      }
    }

    applyTape(remBE2, this.be2Signs, this.be2Ords, this.be2Val, K, Math.max(8, gradDivE2 >> 4), stepCapE);
    applyTape(remE2, this.e2Signs, this.e2Ords, this.e2Val, this.e2Len, gradDivE2, stepCapE);

    applyTape(remBE1, this.be1Signs, this.be1Ords, this.be1Val, EH, Math.max(8, gradDivE1 >> 3), stepCapE);
    const activeE1P = [];
    for (let p = 0; p < P; p++) if (touchedE1P[p]) activeE1P.push(p);
    for (let h = 0; h < EH; h++) {
      const row = h * P;
      for (let i = 0; i < activeE1P.length; i++) {
        const idx = row + activeE1P[i];
        const q = (remE1[idx] / gradDivE1) | 0;
        if (q !== 0) {
          remE1[idx] -= q * gradDivE1;
          const ord = Math.min(stepCapE, Math.max(2, fibOrdinalFloor(Math.abs(q))));
          reshapeDirtyCell(this.e1Signs, this.e1Ords, idx, q > 0 ? 1 : -1, ord, this.stats);
          this.e1Val[idx] = evalDirtyCell(this.e1Signs, this.e1Ords, idx);
        }
      }
    }

    return {
      avgIouPermille: (batchIouSum / Math.max(1, batchSamples.length)) | 0,
      batchMissedPx
    };
  }

  /**
   * Verifies zero shadow drift across every Dirty Dorf tape cell in encoder and decoder.
   */
  verifyZeroDrift() {
    const check = (name, signs, ords, val, len) => {
      for (let i = 0; i < len; i++) {
        if (evalDirtyCell(signs, ords, i) !== val[i]) {
          throw new Error(`GoldenLatentAutoencoder drift in ${name} at ${i}`);
        }
      }
    };
    check('E1', this.e1Signs, this.e1Ords, this.e1Val, this.e1Len);
    check('E2', this.e2Signs, this.e2Ords, this.e2Val, this.e2Len);
    check('D1', this.d1Signs, this.d1Ords, this.d1Val, this.d1Len);
    check('D2', this.d2Signs, this.d2Ords, this.d2Val, this.d2Len);
    const st = this.stats;
    return {
      totalCells: this.e1Len + this.e2Len + this.d1Len + this.d2Len,
      reshapes: st.seedOps + st.upShiftOps + st.downShiftOps + st.dirtyInsertOps,
      subductions: st.subductOps,
      superductions: st.superductOps
    };
  }
}

/**
 * Renders an array of 28 x 28 binary digit images side-by-side using compact 14-row Unicode half-blocks.
 */
export function renderDigitsStrip(labeledDigits) {
  const rows = [];
  const header = labeledDigits.map(({ title }) => title.slice(0, 28).padEnd(28, ' ')).join('  ');
  rows.push(header);
  for (let y = 0; y < 28; y += 2) {
    const segs = labeledDigits.map(({ bits }) => {
      let line = '';
      const r0 = y * 28;
      const r1 = (y + 1) * 28;
      for (let x = 0; x < 28; x++) {
        const top = bits[r0 + x] > 0;
        const bot = bits[r1 + x] > 0;
        line += top && bot ? '█' : top ? '▀' : bot ? '▄' : ' ';
      }
      return line;
    });
    rows.push(segs.join('  '));
  }
  return rows.join('\n');
}
