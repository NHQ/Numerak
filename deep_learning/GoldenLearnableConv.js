/**
 * Pure-Integer Learnable Convolution & Numerically Valid Golden Ensemble Combiners
 *
 * Implements three 100% pure-integer (zero floats, zero softmax) modules composing directly
 * from `GoldenBoltzmann.js`, `GoldenECC.js`, and `GoldenDirtyDorfBackprop.js`:
 *
 *   1. `GoldenLearnableTapeNet`:
 *      2-layer Input-as-Kernel over ONE shared overlapping astrolarge 1D Dirty Dorf tape,
 *      with learnable integer filter offsets `offsets[h]` updated via exact discrete spatial
 *      tape derivatives `W[pos + 1] - W[pos - 1]` and Euclidean quotient-remainder registers.
 *
 *   2. `GoldenDeformableKanNet`:
 *      2D Deformable Spatial Patch Convolution + Learned KAN-Spline Q, K, V Attention.
 *      Each of the 16 spatial tokens owns a learnable 2D integer center `(cx[t], cy[t])`
 *      and learnable integer stride `stride[t] in {1, 2, 3}`, updated via exact discrete
 *      2D spatial derivatives of the image grid. Uses compact 7x7 primary taps + 3x3 extra
 *      plane taps (~14x-19x fewer Layer-1 Dirty Dorf cells than dense masked models).
 *
 *   3. `normalizeGolay24`, `computeGoldenLogOddsWeights`, `combineNormalizedGolay`,
 *      and `GoldenMetaStacker`:
 *      Eliminates hidden-unit amplitude bias across models via peak-normalization (`F_16 = 987`),
 *      computes Base-Phi integer log-odds weights from OOF validation accuracy, and trains a
 *      pure-integer `(24 * M) -> 24` Dirty Dorf meta-stacker capturing inter-model correlation
 *      and per-class trust.
 */

import { FIB_I32 } from './GoldenBoltzmann.js';
import { createGolayClassCodebook, popcount32, bitsToGolayWord } from './GoldenECC.js';
import {
  DIRTY_SLOTS,
  KAN_QKV_KNOTS_X,
  fibOrdinalFloor,
  evalDirtyCell,
  reshapeDirtyCell,
  packDirtyMagnitude
} from './GoldenDirtyDorfBackprop.js';

const NUM_KAN_KNOTS = KAN_QKV_KNOTS_X.length; // 9

function classifyGolayShot(codebook, numClasses, shot24) {
  const bits24 = new Uint8Array(24);
  for (let d = 0; d < 24; d++) bits24[d] = shot24[d] >= 0 ? 1 : 0;

  const golay = codebook.decodeBits(bits24);
  if (golay.ok && golay.classId >= 0) {
    return {
      classId: golay.classId,
      status: golay.status,
      errorsCorrected: golay.errorsCorrected,
      bits24
    };
  }

  const rxWord = bitsToGolayWord(bits24);
  let bestClass = 0;
  let bestScore = -2147483648;
  let bestHamming = 24;
  for (let c = 0; c < numClasses; c++) {
    const cBits = codebook.encodeClass(c);
    let align = 0;
    for (let d = 0; d < 24; d++) align += cBits[d] === 1 ? shot24[d] : -shot24[d];
    if (align > bestScore) {
      bestScore = align;
      bestClass = c;
      bestHamming = popcount32(rxWord ^ codebook.classWords[c]);
    }
  }
  return {
    classId: bestClass,
    status: 'NEAREST_ZONE',
    errorsCorrected: bestHamming,
    bits24
  };
}

// ============================================================================
// 1. LEARNABLE-OFFSET 1D SHARED DIRTY DORF TAPE NETWORK
// ============================================================================

export class GoldenLearnableTapeNet {
  constructor({
    inputDim = 1568,
    hiddenDim = 192,
    initStride = 392,
    pad = 128,
    outDims = 24,
    numClasses = 10,
    marginOrd = 16,
    learnOffsets = true,
    seed = 2026
  } = {}) {
    this.inputDim = inputDim | 0;
    this.hiddenDim = hiddenDim | 0;
    this.initStride = initStride | 0;
    this.pad = pad | 0;
    this.outDims = outDims | 0;
    this.numClasses = numClasses | 0;
    this.targetMargin = FIB_I32[marginOrd];
    this.learnOffsets = Boolean(learnOffsets);
    this.codebook = createGolayClassCodebook(numClasses);

    // Single continuous overlapping astrolarge Dirty Dorf tape shared by all hidden filters
    this.tape1Len = ((hiddenDim - 1) * initStride + inputDim + 2 * pad + 2) | 0;
    this.maxOffset = (this.tape1Len - inputDim - 2) | 0;
    this.initOffsets = new Int32Array(hiddenDim);
    this.offsets = new Int32Array(hiddenDim);
    for (let h = 0; h < hiddenDim; h++) {
      const o = pad + h * initStride;
      this.initOffsets[h] = o;
      this.offsets[h] = o;
    }

    this.w1Signs = new Int8Array(this.tape1Len);
    this.w1Ords = new Uint8Array(this.tape1Len * DIRTY_SLOTS);
    this.w1Val = new Int32Array(this.tape1Len);

    this.b1Signs = new Int8Array(hiddenDim);
    this.b1Ords = new Uint8Array(hiddenDim * DIRTY_SLOTS);
    this.b1Val = new Int32Array(hiddenDim);

    this.tape2Len = (outDims * hiddenDim) | 0;
    this.w2Signs = new Int8Array(this.tape2Len);
    this.w2Ords = new Uint8Array(this.tape2Len * DIRTY_SLOTS);
    this.w2Val = new Int32Array(this.tape2Len);

    this.b2Signs = new Int8Array(outDims);
    this.b2Ords = new Uint8Array(outDims * DIRTY_SLOTS);
    this.b2Val = new Int32Array(outDims);

    this._remW1 = new Int32Array(this.tape1Len);
    this._remB1 = new Int32Array(hiddenDim);
    this._remW2 = new Int32Array(this.tape2Len);
    this._remB2 = new Int32Array(outDims);
    this._remOffset = new Int32Array(hiddenDim);
    this._touchedW1 = new Uint8Array(this.tape1Len);

    this.stats = {
      seedOps: 0,
      upShiftOps: 0,
      downShiftOps: 0,
      subductOps: 0,
      superductOps: 0,
      dirtyInsertOps: 0,
      offsetShifts: 0
    };

    let rng = (seed | 0) || 1;
    const nextU32 = () => {
      rng = (rng + 0x9E3779B9) | 0;
      let z = rng;
      z = Math.imul(z ^ (z >>> 16), 0x85ebca6b);
      z = Math.imul(z ^ (z >>> 13), 0xc2b2ae35);
      return (z ^ (z >>> 16)) >>> 0;
    };

    for (let i = 0; i < this.tape1Len; i++) {
      const r = nextU32() & 15;
      if (r === 0) { this.w1Signs[i] = 1; this.w1Ords[i * DIRTY_SLOTS] = 4; this.w1Val[i] = 3; }
      else if (r === 1) { this.w1Signs[i] = -1; this.w1Ords[i * DIRTY_SLOTS] = 4; this.w1Val[i] = -3; }
      else if (r === 2) { this.w1Signs[i] = 1; this.w1Ords[i * DIRTY_SLOTS] = 3; this.w1Val[i] = 2; }
      else if (r === 3) { this.w1Signs[i] = -1; this.w1Ords[i * DIRTY_SLOTS] = 3; this.w1Val[i] = -2; }
    }
    for (let i = 0; i < this.tape2Len; i++) {
      const r = nextU32() & 7;
      if (r === 0) { this.w2Signs[i] = 1; this.w2Ords[i * DIRTY_SLOTS] = 4; this.w2Val[i] = 3; }
      else if (r === 1) { this.w2Signs[i] = -1; this.w2Ords[i * DIRTY_SLOTS] = 4; this.w2Val[i] = -3; }
      else if (r === 2) { this.w2Signs[i] = 1; this.w2Ords[i * DIRTY_SLOTS] = 3; this.w2Val[i] = 2; }
      else if (r === 3) { this.w2Signs[i] = -1; this.w2Ords[i * DIRTY_SLOTS] = 3; this.w2Val[i] = -2; }
    }
  }

  forward(activeIndices) {
    const H = this.hiddenDim;
    const D = this.outDims;
    const nAct = activeIndices.length;
    const actNorm = Math.max(64, nAct);

    const z1 = new Int32Array(H);
    const hAct = new Int32Array(H);
    const w1Val = this.w1Val;
    const b1Val = this.b1Val;
    const offsets = this.offsets;

    for (let h = 0; h < H; h++) {
      let acc = b1Val[h];
      const off = offsets[h];
      for (let i = 0; i < nAct; i++) acc += w1Val[off + activeIndices[i]];
      z1[h] = acc;
      if (acc > 0) {
        const a = ((acc << 4) / actNorm) | 0;
        hAct[h] = a > 512 ? 512 : a;
      }
    }

    const shot24 = new Int32Array(D);
    const w2Val = this.w2Val;
    const b2Val = this.b2Val;
    for (let d = 0; d < D; d++) {
      let acc = b2Val[d];
      const base = d * H;
      for (let h = 0; h < H; h++) {
        const ah = hAct[h];
        if (ah > 0) acc += ah * w2Val[base + h];
      }
      shot24[d] = acc;
    }

    return { z1, hAct, shot24 };
  }

  classifyZone(shot24) {
    return classifyGolayShot(this.codebook, this.numClasses, shot24);
  }

  trainBatch(batchSamples, {
    stepCap2 = 4,
    stepCap1 = 3,
    gradDiv2 = FIB_I32[15],       // 610
    gradDiv1 = FIB_I32[14],       // 377
    gradDivOffset = FIB_I32[25],  // 75025 (calm surgical shifts)
    maxOffsetDisp = 16,
    freezeOffsets = false,
    spectralOpt = null
  } = {}) {
    const H = this.hiddenDim;
    const D = this.outDims;
    const margin = this.targetMargin;
    const w1Val = this.w1Val;
    const w2Val = this.w2Val;
    const offsets = this.offsets;

    const remW1 = this._remW1;
    const remB1 = this._remB1;
    const remW2 = this._remW2;
    const remB2 = this._remB2;
    const remOffset = this._remOffset;
    const touchedW1 = this._touchedW1;
    const gH = new Int32Array(H);

    let specG2A = null;
    let specG2B = null;
    let specG1 = null;
    let specOff = null;
    let touchedWigVote = null;
    const baseOrd2 = spectralOpt ? fibOrdinalFloor(gradDiv2) : -1;
    const baseOrd1 = spectralOpt ? fibOrdinalFloor(gradDiv1) : -1;
    if (spectralOpt) {
      if (!this._specG2A) {
        this._specG2A = new Int32Array(D);
        this._specG2B = new Int32Array(D);
        this._specG1 = new Int32Array(H);
        this._specOff = new Int32Array(H);
        this._touchedWigVote = new Int16Array(this.tape1Len);
      }
      specG2A = this._specG2A;
      specG2B = this._specG2B;
      specG1 = this._specG1;
      specOff = this._specOff;
      touchedWigVote = this._touchedWigVote;
      specG2A.fill(0);
      specG2B.fill(0);
      specG1.fill(0);
      if (this.learnOffsets) specOff.fill(0);
    }

    let batchMissed = 0;
    let batchCorrect = 0;
    const touchedIndices = [];

    for (let s = 0; s < batchSamples.length; s++) {
      const { activeIndices, label } = batchSamples[s];
      const sampleWeight = batchSamples[s].weight > 0 ? (batchSamples[s].weight | 0) : 1;
      const { z1, hAct, shot24 } = this.forward(activeIndices);

      if (this.classifyZone(shot24).classId === label) batchCorrect++;

      let hProjA = 0;
      let hProjB = 0;
      if (specG2A) {
        for (let h = 0; h < H; h++) {
          const ah = hAct[h];
          if (ah === 0) continue;
          hProjA += ((h ^ (h >> 3)) & 1) ? ah : -ah;
          hProjB += (((h >> 1) ^ (h >> 4)) & 1) ? ah : -ah;
        }
      }

      const targetBits = this.codebook.encodeClass(label);
      gH.fill(0);
      let sampleMissed = 0;

      for (let d = 0; d < D; d++) {
        const dir = targetBits[d] === 1 ? 1 : -1;
        const signedScore = dir * shot24[d];
        if (signedScore >= margin) continue;
        sampleMissed++;

        const def = Math.min(margin * 2, margin - signedScore);
        const err = dir * Math.max(1, (def >> 5) * sampleWeight);
        remB2[d] += err;
        if (specG2A) {
          specG2A[d] += (err * hProjA) >> 6;
          specG2B[d] += (err * hProjB) >> 6;
        }

        const base2 = d * H;
        for (let h = 0; h < H; h++) {
          const ah = hAct[h];
          if (ah > 0) remW2[base2 + h] += err * ah;
          if (z1[h] > 0) gH[h] += err * w2Val[base2 + h];
        }
      }

      if (sampleMissed === 0) continue;
      batchMissed += sampleMissed;

      const nAct = activeIndices.length;
      const actNorm = Math.max(64, nAct);
      for (let h = 0; h < H; h++) {
        const gh = gH[h];
        if (gh === 0) continue;
        const ghScaled = ((gh << 4) / actNorm) | 0;
        if (ghScaled === 0) continue;
        remB1[h] += ghScaled;
        if (specG1) specG1[h] += ghScaled;
        const off = offsets[h];
        const tapeStep = spectralOpt ? (ghScaled * spectralOpt.layer1.getSharedTapeGainNum(h)) : ghScaled;
        const hWigVote = spectralOpt ? (spectralOpt.layer1.wiggling[h] ? 1 : -1) : 0;
        let dTape = 0;
        for (let i = 0; i < nAct; i++) {
          const pos = off + activeIndices[i];
          remW1[pos] += tapeStep;
          if (!touchedW1[pos]) {
            touchedW1[pos] = 1;
            touchedIndices.push(pos);
            if (touchedWigVote) touchedWigVote[pos] = hWigVote;
          } else if (touchedWigVote) {
            touchedWigVote[pos] += hWigVote;
          }
          if (this.learnOffsets) {
            dTape += w1Val[pos + 1] - w1Val[pos - 1];
          }
        }
        if (this.learnOffsets && dTape !== 0) {
          const offStep = (ghScaled * dTape) >> 4;
          remOffset[h] += offStep;
          if (specOff) specOff[h] += offStep;
        }
      }
    }

    if (spectralOpt) {
      spectralOpt.layer2.recordBatch(specG2A, specG2B);
      spectralOpt.layer1.recordBatch(specG1);
      if (this.learnOffsets && !freezeOffsets && spectralOpt.geomX) {
        spectralOpt.geomX.recordBatch(specOff);
      }
    }

    if (batchMissed === 0) return { batchMissed: 0, batchCorrect };

    for (let d = 0; d < D; d++) {
      const div2 = spectralOpt ? spectralOpt.layer2.getDivisor(d, baseOrd2) : gradDiv2;
      const cap2 = spectralOpt ? spectralOpt.layer2.getStepCap(d, stepCap2) : stepCap2;
      const b2Div = Math.max(4, div2 >> 5);
      const qb = (remB2[d] / b2Div) | 0;
      if (qb !== 0) {
        remB2[d] -= qb * b2Div;
        const ordB = Math.min(cap2 + 1, Math.max(2, fibOrdinalFloor(Math.abs(qb))));
        reshapeDirtyCell(this.b2Signs, this.b2Ords, d, qb > 0 ? 1 : -1, ordB, this.stats);
        this.b2Val[d] = evalDirtyCell(this.b2Signs, this.b2Ords, d);
      }
      const base2 = d * H;
      for (let h = 0; h < H; h++) {
        const idx2 = base2 + h;
        const q = (remW2[idx2] / div2) | 0;
        if (q !== 0) {
          remW2[idx2] -= q * div2;
          const ord2 = Math.min(cap2, Math.max(2, fibOrdinalFloor(Math.abs(q))));
          reshapeDirtyCell(this.w2Signs, this.w2Ords, idx2, q > 0 ? 1 : -1, ord2, this.stats);
          this.w2Val[idx2] = evalDirtyCell(this.w2Signs, this.w2Ords, idx2);
        }
      }
    }
    for (let h = 0; h < H; h++) {
      const div1 = spectralOpt ? spectralOpt.layer1.getDivisor(h, baseOrd1) : gradDiv1;
      const cap1 = spectralOpt ? spectralOpt.layer1.getStepCap(h, stepCap1) : stepCap1;
      const q = (remB1[h] / div1) | 0;
      if (q !== 0) {
        remB1[h] -= q * div1;
        const ordB = Math.min(cap1, Math.max(2, fibOrdinalFloor(Math.abs(q))));
        reshapeDirtyCell(this.b1Signs, this.b1Ords, h, q > 0 ? 1 : -1, ordB, this.stats);
        this.b1Val[h] = evalDirtyCell(this.b1Signs, this.b1Ords, h);
      }
    }
    const tapeDiv1 = spectralOpt ? (gradDiv1 * 13) : gradDiv1;
    for (let m = 0; m < touchedIndices.length; m++) {
      const pos = touchedIndices[m];
      touchedW1[pos] = 0;
      const capPos = (touchedWigVote && touchedWigVote[pos] > 0) ? 2 : stepCap1;
      const q = (remW1[pos] / tapeDiv1) | 0;
      if (q !== 0) {
        remW1[pos] -= q * tapeDiv1;
        const ord1 = Math.min(capPos, Math.max(2, fibOrdinalFloor(Math.abs(q))));
        reshapeDirtyCell(this.w1Signs, this.w1Ords, pos, q > 0 ? 1 : -1, ord1, this.stats);
        this.w1Val[pos] = evalDirtyCell(this.w1Signs, this.w1Ords, pos);
      }
    }

    if (this.learnOffsets && !freezeOffsets) {
      const maxO = this.maxOffset;
      for (let h = 0; h < H; h++) {
        if (spectralOpt && spectralOpt.geomX && spectralOpt.geomX.wiggling[h]) {
          remOffset[h] >>= 1;
          continue;
        }
        const divOff = (spectralOpt && spectralOpt.geomX) ? spectralOpt.geomX.getDivisor(h) : gradDivOffset;
        const q = (remOffset[h] / divOff) | 0;
        if (q !== 0) {
          remOffset[h] -= q * divOff;
          const step = q > 0 ? 1 : -1;
          const lo = Math.max(1, this.initOffsets[h] - maxOffsetDisp);
          const hi = Math.min(maxO, this.initOffsets[h] + maxOffsetDisp);
          const next = Math.max(lo, Math.min(hi, offsets[h] + step));
          if (next !== offsets[h]) {
            offsets[h] = next;
            this.stats.offsetShifts++;
          }
        }
      }
    }

    return { batchMissed, batchCorrect };
  }

  inspectOffsets() {
    let dispSum = 0;
    let maxDisp = 0;
    let movedCount = 0;
    for (let h = 0; h < this.hiddenDim; h++) {
      const d = Math.abs(this.offsets[h] - this.initOffsets[h]);
      dispSum += d;
      if (d > maxDisp) maxDisp = d;
      if (d > 0) movedCount++;
    }
    return {
      totalCells: this.tape1Len + this.tape2Len,
      offsetShifts: this.stats.offsetShifts,
      movedFilters: movedCount,
      meanDisplacement: dispSum / this.hiddenDim,
      maxDisplacement: maxDisp
    };
  }
}

// ============================================================================
// 2. DEFORMABLE 2D LEARNABLE-CENTER & LEARNABLE-STRIDE KAN-QKV PATCH NET
// ============================================================================

export class GoldenDeformableKanNet {
  constructor({
    numExtraBlocks = 1, // 1 for MNIST (curv784), 2 for Fashion-MNIST (curv784 + octaveSeam784)
    numTokens = 16,
    tokenChannels = 16,
    outDims = 24,
    numClasses = 10,
    marginOrd = 16,
    enableKanQkv = true,
    learnGeometry = true,
    seed = 2026
  } = {}) {
    this.numExtraBlocks = numExtraBlocks | 0;
    this.numTokens = numTokens | 0;
    this.tokenChannels = tokenChannels | 0;
    this.hiddenDim = (numTokens * tokenChannels) | 0;
    this.outDims = outDims | 0;
    this.numClasses = numClasses | 0;
    this.targetMargin = FIB_I32[marginOrd];
    this.enableKanQkv = Boolean(enableKanQkv);
    this.learnGeometry = Boolean(learnGeometry);
    this.codebook = createGolayClassCodebook(numClasses);

    // Compact 7x7 primary taps (49) + 4 x (3x3 = 9) taps per 14x14 extra block (36 each)
    this.primaryTaps = 49;
    this.extraTapsPerBlock = 36;
    this.tapsPerCh = this.primaryTaps + this.numExtraBlocks * this.extraTapsPerBlock;

    // Learnable integer 2D centers (cx, cy) and strides (1..3) for each of the 16 spatial tokens
    const gridG = Math.max(1, Math.round(Math.sqrt(numTokens)));
    this.initCx = new Int32Array(numTokens);
    this.initCy = new Int32Array(numTokens);
    this.cx = new Int32Array(numTokens);
    this.cy = new Int32Array(numTokens);
    this.stride = new Int32Array(numTokens);
    for (let t = 0; t < numTokens; t++) {
      const py = (t / gridG) | 0;
      const px = t % gridG;
      const x0 = Math.min(24, Math.max(3, Math.round(((px + 0.5) * 28) / gridG)));
      const y0 = Math.min(24, Math.max(3, Math.round(((py + 0.5) * 28) / gridG)));
      this.initCx[t] = x0;
      this.initCy[t] = y0;
      this.cx[t] = x0;
      this.cy[t] = y0;
      this.stride[t] = 2; // 7x7 at stride 2 covers 13x13 local window
    }

    // Layer 1 compact Dirty Dorf patch tape: hiddenDim x tapsPerCh
    this.tape1Len = (this.hiddenDim * this.tapsPerCh) | 0;
    this.w1Signs = new Int8Array(this.tape1Len);
    this.w1Ords = new Uint8Array(this.tape1Len * DIRTY_SLOTS);
    this.w1Val = new Int32Array(this.tape1Len);

    this.b1Signs = new Int8Array(this.hiddenDim);
    this.b1Ords = new Uint8Array(this.hiddenDim * DIRTY_SLOTS);
    this.b1Val = new Int32Array(this.hiddenDim);

    // KAN Spline Q, K, V knots (3 roles x C channels x 9 knots)
    this.kanKnotCount = (3 * tokenChannels * NUM_KAN_KNOTS) | 0;
    this.kanSigns = new Int8Array(this.kanKnotCount);
    this.kanOrds = new Uint8Array(this.kanKnotCount * DIRTY_SLOTS);
    this.kanVal = new Int32Array(this.kanKnotCount);

    // Layer 2 Golay projection: outDims x hiddenDim
    this.tape2Len = (outDims * this.hiddenDim) | 0;
    this.w2Signs = new Int8Array(this.tape2Len);
    this.w2Ords = new Uint8Array(this.tape2Len * DIRTY_SLOTS);
    this.w2Val = new Int32Array(this.tape2Len);

    this.b2Signs = new Int8Array(outDims);
    this.b2Ords = new Uint8Array(outDims * DIRTY_SLOTS);
    this.b2Val = new Int32Array(outDims);

    this._remW1 = new Int32Array(this.tape1Len);
    this._remB1 = new Int32Array(this.hiddenDim);
    this._remW2 = new Int32Array(this.tape2Len);
    this._remB2 = new Int32Array(outDims);
    this._remKan = new Int32Array(this.kanKnotCount);
    this._remCx = new Int32Array(numTokens);
    this._remCy = new Int32Array(numTokens);
    this._remStride = new Int32Array(numTokens);

    this.stats = {
      seedOps: 0,
      upShiftOps: 0,
      downShiftOps: 0,
      subductOps: 0,
      superductOps: 0,
      dirtyInsertOps: 0,
      kanKnotReshapes: 0,
      centerShifts: 0,
      strideShifts: 0
    };

    let rng = (seed | 0) || 1;
    const nextU32 = () => {
      rng = (rng + 0x9E3779B9) | 0;
      let z = rng;
      z = Math.imul(z ^ (z >>> 16), 0x85ebca6b);
      z = Math.imul(z ^ (z >>> 13), 0xc2b2ae35);
      return (z ^ (z >>> 16)) >>> 0;
    };

    for (let i = 0; i < this.tape1Len; i++) {
      const r = nextU32() & 7;
      if (r === 0) { this.w1Signs[i] = 1; this.w1Ords[i * DIRTY_SLOTS] = 4; this.w1Val[i] = 3; }
      else if (r === 1) { this.w1Signs[i] = -1; this.w1Ords[i * DIRTY_SLOTS] = 4; this.w1Val[i] = -3; }
      else if (r === 2) { this.w1Signs[i] = 1; this.w1Ords[i * DIRTY_SLOTS] = 3; this.w1Val[i] = 2; }
      else if (r === 3) { this.w1Signs[i] = -1; this.w1Ords[i * DIRTY_SLOTS] = 3; this.w1Val[i] = -2; }
    }
    for (let i = 0; i < this.tape2Len; i++) {
      const r = nextU32() & 7;
      if (r === 0) { this.w2Signs[i] = 1; this.w2Ords[i * DIRTY_SLOTS] = 4; this.w2Val[i] = 3; }
      else if (r === 1) { this.w2Signs[i] = -1; this.w2Ords[i * DIRTY_SLOTS] = 4; this.w2Val[i] = -3; }
      else if (r === 2) { this.w2Signs[i] = 1; this.w2Ords[i * DIRTY_SLOTS] = 3; this.w2Val[i] = 2; }
      else if (r === 3) { this.w2Signs[i] = -1; this.w2Ords[i * DIRTY_SLOTS] = 3; this.w2Val[i] = -2; }
    }

    // Zero-anchored Fibonacci KAN spline initialization for Q, K, V
    const templates = [
      [-144, -89, -55, -21, 0, 21, 55, 89, 144],
      [-55, -21, 13, 34, 0, 55, 89, 144, 89],
      [-13, -8, -3, 0, 0, 21, 55, 89, 144]
    ];
    for (let role = 0; role < 3; role++) {
      for (let c = 0; c < tokenChannels; c++) {
        const flip = ((c & 1) === 1 && role === 1) ? -1 : 1;
        for (let k = 0; k < NUM_KAN_KNOTS; k++) {
          const idx = (role * tokenChannels + c) * NUM_KAN_KNOTS + k;
          const v = templates[role][k] * flip;
          packDirtyMagnitude(this.kanSigns, this.kanOrds, idx, v >= 0 ? 1 : -1, Math.abs(v));
          this.kanVal[idx] = evalDirtyCell(this.kanSigns, this.kanOrds, idx);
        }
      }
    }
  }

  _evalKanSpline(role, ch, u) {
    const base = (role * this.tokenChannels + ch) * NUM_KAN_KNOTS;
    const clamped = u < -256 ? -256 : u > 256 ? 256 : u;
    let k = 0;
    while (k < NUM_KAN_KNOTS - 2 && clamped > KAN_QKV_KNOTS_X[k + 1]) k++;
    const x0 = KAN_QKV_KNOTS_X[k];
    const x1 = KAN_QKV_KNOTS_X[k + 1];
    const span = x1 - x0;
    const alpha256 = (((clamped - x0) << 8) / span) | 0;
    const y0 = this.kanVal[base + k];
    const y1 = this.kanVal[base + k + 1];
    const y = (y0 + (((y1 - y0) * alpha256) >> 8)) | 0;
    return { y, k, alpha256, span };
  }

  /**
   * Forward pass over `img28` (`Uint8Array(784)`) and `extraBlocks` (array of `Uint8Array(784)`
   * 4x14x14 spatial planes such as curvature and Fashion-MNIST multi-octave/seams).
   */
  forward(img28, extraBlocks = []) {
    const T = this.numTokens;
    const C = this.tokenChannels;
    const H = this.hiddenDim;
    const D = this.outDims;
    const taps = this.tapsPerCh;
    const nExtra = this.numExtraBlocks;

    const xTok = new Int32Array(H);
    const hAct = new Int32Array(H);
    const w1Val = this.w1Val;
    const b1Val = this.b1Val;
    const tokenActiveTaps = new Array(T);
    const tokenNorms = new Int32Array(T);

    for (let t = 0; t < T; t++) {
      const cxT = this.cx[t];
      const cyT = this.cy[t];
      const st = this.stride[t];
      const actTaps = [];

      // 7x7 primary taps centered at (cxT, cyT) with stride st
      let tapIdx = 0;
      for (let oy = -3; oy <= 3; oy++) {
        const y = cyT + oy * st;
        for (let ox = -3; ox <= 3; ox++) {
          const x = cxT + ox * st;
          if (x >= 0 && x < 28 && y >= 0 && y < 28 && img28[y * 28 + x] > 0) {
            actTaps.push(tapIdx);
          }
          tapIdx++;
        }
      }

      // 4 x (3x3) taps on each 4x14x14 extra spatial block
      const cx14 = cxT >> 1;
      const cy14 = cyT >> 1;
      const st14 = st > 1 ? 2 : 1;
      for (let b = 0; b < nExtra; b++) {
        const blk = extraBlocks[b];
        if (!blk) { tapIdx += 36; continue; }
        for (let p = 0; p < 4; p++) {
          const pOff = p * 196;
          for (let oy = -1; oy <= 1; oy++) {
            const y = cy14 + oy * st14;
            for (let ox = -1; ox <= 1; ox++) {
              const x = cx14 + ox * st14;
              if (x >= 0 && x < 14 && y >= 0 && y < 14 && blk[pOff + y * 14 + x] > 0) {
                actTaps.push(tapIdx);
              }
              tapIdx++;
            }
          }
        }
      }

      tokenActiveTaps[t] = actTaps;
      const nA = actTaps.length;
      const normDiv = Math.max(12, nA);
      tokenNorms[t] = normDiv;

      const tOff = t * C;
      for (let c = 0; c < C; c++) {
        const h = tOff + c;
        let acc = b1Val[h];
        const base = h * taps;
        for (let i = 0; i < nA; i++) acc += w1Val[base + actTaps[i]];
        const xScaled = ((acc << 4) / normDiv) | 0;
        xTok[h] = xScaled < -256 ? -256 : xScaled > 256 ? 256 : xScaled;
      }
    }

    let Q = null;
    let K = null;
    let V = null;
    let scores = null;
    let attn = null;
    let attnSum = null;

    if (this.enableKanQkv) {
      Q = new Int32Array(H);
      K = new Int32Array(H);
      V = new Int32Array(H);
      for (let t = 0; t < T; t++) {
        const tOff = t * C;
        for (let c = 0; c < C; c++) {
          const u = xTok[tOff + c];
          Q[tOff + c] = this._evalKanSpline(0, c, u).y;
          K[tOff + c] = this._evalKanSpline(1, c, u).y;
          V[tOff + c] = this._evalKanSpline(2, c, u).y;
        }
      }

      scores = new Int32Array(T * T);
      attn = new Int32Array(T * T);
      attnSum = new Int32Array(T);
      for (let a = 0; a < T; a++) {
        const aOff = a * C;
        let zSum = 128;
        for (let b = 0; b < T; b++) {
          const bOff = b * C;
          let dot = 0;
          for (let c = 0; c < C; c++) dot += Q[aOff + c] * K[bOff + c];
          const sVal = dot >> 8;
          scores[a * T + b] = sVal;
          if (sVal > 0) zSum += sVal;
        }
        attnSum[a] = zSum;
        for (let b = 0; b < T; b++) {
          const sVal = scores[a * T + b];
          attn[a * T + b] = sVal > 0 ? (((sVal << 8) / zSum) | 0) : 0;
        }
      }

      for (let a = 0; a < T; a++) {
        const aOff = a * C;
        for (let c = 0; c < C; c++) {
          let ctx = 0;
          for (let b = 0; b < T; b++) {
            const w = attn[a * T + b];
            if (w > 0) ctx += w * V[b * C + c];
          }
          const skip = xTok[aOff + c] > 0 ? xTok[aOff + c] : 0;
          const mixed = skip + (ctx >> 10);
          hAct[aOff + c] = mixed > 512 ? 512 : mixed < -256 ? -256 : mixed;
        }
      }
    } else {
      for (let h = 0; h < H; h++) hAct[h] = xTok[h] > 0 ? xTok[h] : 0;
    }

    const shot24 = new Int32Array(D);
    const w2Val = this.w2Val;
    const b2Val = this.b2Val;
    for (let d = 0; d < D; d++) {
      let acc = b2Val[d];
      const base = d * H;
      for (let h = 0; h < H; h++) {
        const ah = hAct[h];
        if (ah !== 0) acc += ah * w2Val[base + h];
      }
      shot24[d] = acc;
    }

    return { tokenActiveTaps, tokenNorms, xTok, hAct, Q, K, V, scores, attn, attnSum, shot24 };
  }

  classifyZone(shot24) {
    return classifyGolayShot(this.codebook, this.numClasses, shot24);
  }

  trainBatch(batchSamples, {
    stepCap2 = 4,
    stepCap1 = 3,
    stepCapKan = 2,
    gradDiv2 = FIB_I32[15],
    gradDiv1 = FIB_I32[14],
    gradDivKan = FIB_I32[23],
    gradDivPos = FIB_I32[27],    // 196418 for calm surgical (cx, cy) shifts
    gradDivStride = FIB_I32[28], // 317811 for calm stride shifts
    maxCenterDisp = 3,
    freezeGeometry = false,
    spectralOpt = null
  } = {}) {
    const T = this.numTokens;
    const C = this.tokenChannels;
    const H = this.hiddenDim;
    const D = this.outDims;
    const taps = this.tapsPerCh;
    const margin = this.targetMargin;
    const w1Val = this.w1Val;
    const w2Val = this.w2Val;

    const remW1 = this._remW1;
    const remB1 = this._remB1;
    const remW2 = this._remW2;
    const remB2 = this._remB2;
    const remKan = this._remKan;
    const remCx = this._remCx;
    const remCy = this._remCy;
    const remStride = this._remStride;

    const gH = new Int32Array(H);
    const gX = new Int32Array(H);
    const gQ = new Int32Array(H);
    const gK = new Int32Array(H);
    const gV = new Int32Array(H);
    const gS = new Int32Array(T * T);

    let specG2A = null;
    let specG2B = null;
    let specG1 = null;
    let specKan = null;
    let specGx = null;
    let specGy = null;
    let specGs = null;
    const baseOrd2 = spectralOpt ? fibOrdinalFloor(gradDiv2) : -1;
    const baseOrd1 = spectralOpt ? fibOrdinalFloor(gradDiv1) : -1;
    const baseOrdKan = spectralOpt ? fibOrdinalFloor(gradDivKan) : -1;
    if (spectralOpt) {
      if (!this._specG2A) {
        this._specG2A = new Int32Array(D);
        this._specG2B = new Int32Array(D);
        this._specG1 = new Int32Array(H);
        this._specKan = new Int32Array(3 * C);
        this._specGx = new Int32Array(T);
        this._specGy = new Int32Array(T);
        this._specGs = new Int32Array(T);
      }
      specG2A = this._specG2A;
      specG2B = this._specG2B;
      specG1 = this._specG1;
      specKan = this._specKan;
      specGx = this._specGx;
      specGy = this._specGy;
      specGs = this._specGs;
      specG2A.fill(0);
      specG2B.fill(0);
      specG1.fill(0);
      if (this.enableKanQkv) specKan.fill(0);
      if (this.learnGeometry && !freezeGeometry) {
        specGx.fill(0);
        specGy.fill(0);
        specGs.fill(0);
      }
    }

    let batchMissed = 0;
    let batchCorrect = 0;

    for (let s = 0; s < batchSamples.length; s++) {
      const sample = batchSamples[s];
      const { img, extraBlocks, label } = sample;
      const sampleWeight = sample.weight > 0 ? (sample.weight | 0) : 1;

      const fwd = this.forward(img, extraBlocks);
      const { tokenActiveTaps, tokenNorms, xTok, hAct, Q, K, V, scores, attn, attnSum, shot24 } = fwd;

      if (this.classifyZone(shot24).classId === label) batchCorrect++;

      let hProjA = 0;
      let hProjB = 0;
      if (specG2A) {
        for (let h = 0; h < H; h++) {
          const ah = hAct[h];
          if (ah === 0) continue;
          hProjA += ((h ^ (h >> 3)) & 1) ? ah : -ah;
          hProjB += (((h >> 1) ^ (h >> 4)) & 1) ? ah : -ah;
        }
      }

      const targetBits = this.codebook.encodeClass(label);
      gH.fill(0);
      let sampleMissed = 0;

      for (let d = 0; d < D; d++) {
        const dir = targetBits[d] === 1 ? 1 : -1;
        const signedScore = dir * shot24[d];
        if (signedScore >= margin) continue;
        sampleMissed++;

        const def = Math.min(margin * 2, margin - signedScore);
        const err = dir * Math.max(1, (def >> 5) * sampleWeight);
        remB2[d] += err;
        if (specG2A) {
          specG2A[d] += (err * hProjA) >> 6;
          specG2B[d] += (err * hProjB) >> 6;
        }

        const base2 = d * H;
        for (let h = 0; h < H; h++) {
          const ah = hAct[h];
          if (ah !== 0) remW2[base2 + h] += err * ah;
          gH[h] += err * w2Val[base2 + h];
        }
      }

      if (sampleMissed === 0) continue;
      batchMissed += sampleMissed;

      for (let h = 0; h < H; h++) {
        if (gH[h] > 8192) gH[h] = 8192;
        else if (gH[h] < -8192) gH[h] = -8192;
        gX[h] = xTok[h] > 0 ? gH[h] : 0;
      }

      if (this.enableKanQkv) {
        gQ.fill(0);
        gK.fill(0);
        gV.fill(0);

        for (let a = 0; a < T; a++) {
          const aOff = a * C;
          const zSum = attnSum[a];
          let sumWgA = 0;
          const gA = new Int32Array(T);
          for (let b = 0; b < T; b++) {
            const bOff = b * C;
            let dotGV = 0;
            for (let c = 0; c < C; c++) dotGV += gH[aOff + c] * V[bOff + c];
            const ga = dotGV >> 10;
            gA[b] = ga;
            sumWgA += attn[a * T + b] * ga;
            const w = attn[a * T + b];
            if (w > 0) {
              for (let c = 0; c < C; c++) gV[bOff + c] += (gH[aOff + c] * w) >> 10;
            }
          }
          const avgGA = sumWgA >> 8;
          for (let b = 0; b < T; b++) {
            if (scores[a * T + b] > 0) {
              gS[a * T + b] = (((gA[b] - avgGA) << 8) / zSum) | 0;
            } else {
              gS[a * T + b] = 0;
            }
          }
        }

        for (let a = 0; a < T; a++) {
          const aOff = a * C;
          for (let b = 0; b < T; b++) {
            const gs = gS[a * T + b];
            if (gs === 0) continue;
            const bOff = b * C;
            for (let c = 0; c < C; c++) {
              gQ[aOff + c] += (gs * K[bOff + c]) >> 8;
              gK[bOff + c] += (gs * Q[aOff + c]) >> 8;
            }
          }
        }

        for (let t = 0; t < T; t++) {
          const tOff = t * C;
          for (let c = 0; c < C; c++) {
            const h = tOff + c;
            const u = xTok[h];
            const ev0 = this._evalKanSpline(0, c, u);
            const k0 = ev0.k;
            const a256 = ev0.alpha256;
            const w0 = 256 - a256;
            const span = ev0.span;
            const rolesG = [gQ[h], gK[h], gV[h]];
            for (let role = 0; role < 3; role++) {
              const gr = rolesG[role];
              if (gr === 0) continue;
              const kBase = (role * C + c) * NUM_KAN_KNOTS;
              if (k0 !== 4) remKan[kBase + k0] += (gr * w0) >> 8;
              if (k0 + 1 !== 4) remKan[kBase + k0 + 1] += (gr * a256) >> 8;
              if (specKan) specKan[role * C + c] += gr;
              const dy = this.kanVal[kBase + k0 + 1] - this.kanVal[kBase + k0];
              if (dy !== 0) gX[h] += ((gr * dy) / span) | 0;
            }
          }
        }
      }

      // Backprop into Layer 1 compact taps + exact discrete 2D geometry gradients (cx, cy, stride)
      for (let t = 0; t < T; t++) {
        const actTaps = tokenActiveTaps[t];
        const nA = actTaps.length;
        const normDiv = tokenNorms[t];
        const tOff = t * C;

        for (let c = 0; c < C; c++) {
          const h = tOff + c;
          const gx = gX[h];
          if (gx === 0) continue;
          const gxScaled = ((gx << 4) / normDiv) | 0;
          if (gxScaled === 0) continue;
          remB1[h] += gxScaled;
          if (specG1) specG1[h] += gxScaled;
          const base = h * taps;
          for (let i = 0; i < nA; i++) remW1[base + actTaps[i]] += gxScaled;
        }

        if (this.learnGeometry && !freezeGeometry) {
          const cxT = this.cx[t];
          const cyT = this.cy[t];
          const st = this.stride[t];
          let accCx = 0;
          let accCy = 0;
          let accSt = 0;

          let tapIdx = 0;
          for (let oy = -3; oy <= 3; oy++) {
            const y = cyT + oy * st;
            for (let ox = -3; ox <= 3; ox++) {
              const x = cxT + ox * st;
              if (x >= 1 && x < 27 && y >= 1 && y < 27) {
                const dxImg = img[y * 28 + x + 1] - img[y * 28 + x - 1];
                const dyImg = img[(y + 1) * 28 + x] - img[(y - 1) * 28 + x];
                if (dxImg !== 0 || dyImg !== 0) {
                  let wGradSum = 0;
                  for (let c = 0; c < C; c++) {
                    const h = tOff + c;
                    const gx = gX[h];
                    if (gx !== 0) wGradSum += (((gx << 4) / normDiv) | 0) * w1Val[h * taps + tapIdx];
                  }
                  if (wGradSum !== 0) {
                    accCx += wGradSum * dxImg;
                    accCy += wGradSum * dyImg;
                    accSt += wGradSum * (ox * dxImg + oy * dyImg);
                  }
                }
              }
              tapIdx++;
            }
          }
          const gCx = accCx >> 4;
          const gCy = accCy >> 4;
          const gSt = accSt >> 5;
          remCx[t] += gCx;
          remCy[t] += gCy;
          remStride[t] += gSt;
          if (specGx) {
            specGx[t] += gCx;
            specGy[t] += gCy;
            specGs[t] += gSt;
          }
        }
      }
    }

    if (spectralOpt) {
      spectralOpt.layer2.recordBatch(specG2A, specG2B);
      spectralOpt.layer1.recordBatch(specG1);
      if (this.enableKanQkv && spectralOpt.kan) spectralOpt.kan.recordBatch(specKan);
      if (this.learnGeometry && !freezeGeometry && spectralOpt.geomX) {
        spectralOpt.geomX.recordBatch(specGx);
        spectralOpt.geomY.recordBatch(specGy);
        spectralOpt.geomStride.recordBatch(specGs);
      }
    }

    if (batchMissed === 0) return { batchMissed: 0, batchCorrect };

    for (let d = 0; d < D; d++) {
      const div2 = spectralOpt ? spectralOpt.layer2.getDivisor(d, baseOrd2) : gradDiv2;
      const cap2 = spectralOpt ? spectralOpt.layer2.getStepCap(d, stepCap2) : stepCap2;
      const b2Div = Math.max(4, div2 >> 5);
      const qb = (remB2[d] / b2Div) | 0;
      if (qb !== 0) {
        remB2[d] -= qb * b2Div;
        const ordB = Math.min(cap2 + 1, Math.max(2, fibOrdinalFloor(Math.abs(qb))));
        reshapeDirtyCell(this.b2Signs, this.b2Ords, d, qb > 0 ? 1 : -1, ordB, this.stats);
        this.b2Val[d] = evalDirtyCell(this.b2Signs, this.b2Ords, d);
      }
      const base2 = d * H;
      for (let h = 0; h < H; h++) {
        const idx2 = base2 + h;
        const q = (remW2[idx2] / div2) | 0;
        if (q !== 0) {
          remW2[idx2] -= q * div2;
          const ord2 = Math.min(cap2, Math.max(2, fibOrdinalFloor(Math.abs(q))));
          reshapeDirtyCell(this.w2Signs, this.w2Ords, idx2, q > 0 ? 1 : -1, ord2, this.stats);
          this.w2Val[idx2] = evalDirtyCell(this.w2Signs, this.w2Ords, idx2);
        }
      }
    }

    if (this.enableKanQkv) {
      for (let idxK = 0; idxK < this.kanKnotCount; idxK++) {
        if ((idxK % NUM_KAN_KNOTS) === 4) { remKan[idxK] = 0; continue; }
        const spIdx = (idxK / NUM_KAN_KNOTS) | 0;
        const divK = (spectralOpt && spectralOpt.kan) ? spectralOpt.kan.getDivisor(spIdx, baseOrdKan) : gradDivKan;
        const capK = (spectralOpt && spectralOpt.kan) ? spectralOpt.kan.getStepCap(spIdx, stepCapKan) : stepCapKan;
        const q = (remKan[idxK] / divK) | 0;
        if (q !== 0) {
          remKan[idxK] -= q * divK;
          const ordK = Math.min(capK, Math.max(2, fibOrdinalFloor(Math.abs(q))));
          reshapeDirtyCell(this.kanSigns, this.kanOrds, idxK, q > 0 ? 1 : -1, ordK, this.stats);
          this.kanVal[idxK] = evalDirtyCell(this.kanSigns, this.kanOrds, idxK);
          this.stats.kanKnotReshapes++;
        }
      }
    }

    for (let h = 0; h < H; h++) {
      const div1 = spectralOpt ? spectralOpt.layer1.getDivisor(h, baseOrd1) : gradDiv1;
      const cap1 = spectralOpt ? spectralOpt.layer1.getStepCap(h, stepCap1) : stepCap1;
      const qb = (remB1[h] / div1) | 0;
      if (qb !== 0) {
        remB1[h] -= qb * div1;
        const ordB = Math.min(cap1, Math.max(2, fibOrdinalFloor(Math.abs(qb))));
        reshapeDirtyCell(this.b1Signs, this.b1Ords, h, qb > 0 ? 1 : -1, ordB, this.stats);
        this.b1Val[h] = evalDirtyCell(this.b1Signs, this.b1Ords, h);
      }
      const base1 = h * taps;
      for (let k = 0; k < taps; k++) {
        const idx1 = base1 + k;
        const q = (remW1[idx1] / div1) | 0;
        if (q !== 0) {
          remW1[idx1] -= q * div1;
          const ord1 = Math.min(cap1, Math.max(2, fibOrdinalFloor(Math.abs(q))));
          reshapeDirtyCell(this.w1Signs, this.w1Ords, idx1, q > 0 ? 1 : -1, ord1, this.stats);
          this.w1Val[idx1] = evalDirtyCell(this.w1Signs, this.w1Ords, idx1);
        }
      }
    }

    if (this.learnGeometry && !freezeGeometry) {
      for (let t = 0; t < T; t++) {
        if (spectralOpt && spectralOpt.geomX && spectralOpt.geomX.wiggling[t]) {
          remCx[t] >>= 1;
          this.stats.spectralGeomBrakes = (this.stats.spectralGeomBrakes || 0) + 1;
        } else {
          const divX = (spectralOpt && spectralOpt.geomX) ? spectralOpt.geomX.getDivisor(t) : gradDivPos;
          const qx = (remCx[t] / divX) | 0;
          if (qx !== 0) {
            remCx[t] -= qx * divX;
            const loX = Math.max(3, this.initCx[t] - maxCenterDisp);
            const hiX = Math.min(24, this.initCx[t] + maxCenterDisp);
            const nx = Math.max(loX, Math.min(hiX, this.cx[t] + (qx > 0 ? 1 : -1)));
            if (nx !== this.cx[t]) { this.cx[t] = nx; this.stats.centerShifts++; }
          }
        }

        if (spectralOpt && spectralOpt.geomY && spectralOpt.geomY.wiggling[t]) {
          remCy[t] >>= 1;
          this.stats.spectralGeomBrakes = (this.stats.spectralGeomBrakes || 0) + 1;
        } else {
          const divY = (spectralOpt && spectralOpt.geomY) ? spectralOpt.geomY.getDivisor(t) : gradDivPos;
          const qy = (remCy[t] / divY) | 0;
          if (qy !== 0) {
            remCy[t] -= qy * divY;
            const loY = Math.max(3, this.initCy[t] - maxCenterDisp);
            const hiY = Math.min(24, this.initCy[t] + maxCenterDisp);
            const ny = Math.max(loY, Math.min(hiY, this.cy[t] + (qy > 0 ? 1 : -1)));
            if (ny !== this.cy[t]) { this.cy[t] = ny; this.stats.centerShifts++; }
          }
        }

        if (spectralOpt && spectralOpt.geomStride &&
            (spectralOpt.geomStride.wiggling[t] || spectralOpt.geomStride.coherence256[t] < 72)) {
          remStride[t] >>= 1;
          this.stats.spectralGeomBrakes = (this.stats.spectralGeomBrakes || 0) + 1;
        } else {
          const divS = (spectralOpt && spectralOpt.geomStride) ? spectralOpt.geomStride.getDivisor(t) : gradDivStride;
          const qs = (remStride[t] / divS) | 0;
          if (qs !== 0) {
            remStride[t] -= qs * divS;
            const ns = Math.max(1, Math.min(3, this.stride[t] + (qs > 0 ? 1 : -1)));
            if (ns !== this.stride[t]) { this.stride[t] = ns; this.stats.strideShifts++; }
          }
        }
      }
    }

    return { batchMissed, batchCorrect };
  }

  inspectGeometry() {
    const tokens = [];
    let moved = 0;
    let dispSum = 0;
    for (let t = 0; t < this.numTokens; t++) {
      const dx = this.cx[t] - this.initCx[t];
      const dy = this.cy[t] - this.initCy[t];
      const d = Math.abs(dx) + Math.abs(dy);
      if (d > 0) moved++;
      dispSum += d;
      tokens.push({ t, cx: this.cx[t], cy: this.cy[t], stride: this.stride[t], dx, dy });
    }
    return {
      totalCells: this.tape1Len + this.tape2Len + this.kanKnotCount,
      movedTokens: moved,
      meanL1Disp: dispSum / this.numTokens,
      centerShifts: this.stats.centerShifts,
      strideShifts: this.stats.strideShifts,
      tokens
    };
  }
}

// ============================================================================
// 3. NUMERICALLY VALID PURE-INTEGER ENSEMBLE COMBINERS & META-STACKER
// ============================================================================

/**
 * Peak-normalizes a 24-D integer Golay vector to exact scale `targetPeak` (`F_16 = 987`),
 * removing hidden-dimension amplitude bias across heterogeneous models.
 */
export function normalizeGolay24(vec24, targetPeak = FIB_I32[16]) {
  let peak = 1;
  for (let d = 0; d < 24; d++) {
    const av = Math.abs(vec24[d]);
    if (av > peak) peak = av;
  }
  const out = new Int32Array(24);
  for (let d = 0; d < 24; d++) out[d] = ((vec24[d] * targetPeak) / peak) | 0;
  return out;
}

/**
 * Computes pure-integer Base-Phi Golden-Log-Odds weights from out-of-fold validation hits:
 *   w_m = fibOrdinalFloor(floor(C_m * F_10 / (E_m + 1)))
 * Strictly monotonically increases with OOF Bayes log-odds `ln(p_m / (1 - p_m))`.
 */
export function computeGoldenLogOddsWeights(correctCounts, totalCount) {
  return correctCounts.map((c) => {
    const err = Math.max(0, totalCount - c);
    const scaledOdds = ((c * FIB_I32[10]) / (err + 1)) | 0; // F_10 = 55 resolution
    return Math.max(2, fibOrdinalFloor(scaledOdds));
  });
}

/**
 * Superposes peak-normalized 24-D Golay vectors using exact integer weights.
 */
export function combineNormalizedGolay(vectors24, weights, targetPeak = FIB_I32[16]) {
  const fused = new Int32Array(24);
  for (let m = 0; m < vectors24.length; m++) {
    const norm = normalizeGolay24(vectors24[m], targetPeak);
    const w = weights[m] | 0;
    for (let d = 0; d < 24; d++) fused[d] = (fused[d] + norm[d] * w) | 0;
  }
  return fused;
}

/**
 * Pure-Integer `(24 * M) -> 24` Dirty Dorf Meta-Stacker trained strictly on out-of-fold
 * validation predictions. Accounts for both model reliability and inter-model correlation,
 * and learns per-bit / per-class Golay trust in microseconds per sample.
 */
export class GoldenMetaStacker {
  constructor({
    numModels = 3,
    numClasses = 10,
    marginOrd = 17, // F_17 = 1597
    seed = 9001
  } = {}) {
    this.numModels = numModels | 0;
    this.inDim = (numModels * 24) | 0;
    this.outDims = 24;
    this.numClasses = numClasses | 0;
    this.targetMargin = FIB_I32[marginOrd];
    this.codebook = createGolayClassCodebook(numClasses);

    this.tapeLen = this.outDims * this.inDim;
    this.wSigns = new Int8Array(this.tapeLen);
    this.wOrds = new Uint8Array(this.tapeLen * DIRTY_SLOTS);
    this.wVal = new Int32Array(this.tapeLen);

    this.bSigns = new Int8Array(this.outDims);
    this.bOrds = new Uint8Array(this.outDims * DIRTY_SLOTS);
    this.bVal = new Int32Array(this.outDims);

    this._remW = new Int32Array(this.tapeLen);
    this._remB = new Int32Array(this.outDims);
    this.stats = { seedOps: 0, upShiftOps: 0, downShiftOps: 0, subductOps: 0, superductOps: 0, dirtyInsertOps: 0 };

    // Initialize diagonal identity across all M models (+F_6 = +8 on bit d of each model)
    for (let d = 0; d < 24; d++) {
      for (let m = 0; m < numModels; m++) {
        const idx = d * this.inDim + m * 24 + d;
        packDirtyMagnitude(this.wSigns, this.wOrds, idx, 1, FIB_I32[6]);
        this.wVal[idx] = evalDirtyCell(this.wSigns, this.wOrds, idx);
      }
    }
    this._seed = seed;
  }

  buildFeatureVec(modelVectors24) {
    const x = new Int32Array(this.inDim);
    for (let m = 0; m < this.numModels; m++) {
      const norm = normalizeGolay24(modelVectors24[m], FIB_I32[11]); // Peak = F_11 = 89
      x.set(norm, m * 24);
    }
    return x;
  }

  forward(featVec) {
    const D = this.outDims;
    const inDim = this.inDim;
    const shot24 = new Int32Array(D);
    const wVal = this.wVal;
    const bVal = this.bVal;
    for (let d = 0; d < D; d++) {
      let acc = bVal[d];
      const base = d * inDim;
      for (let j = 0; j < inDim; j++) {
        const xj = featVec[j];
        if (xj !== 0) acc += xj * wVal[base + j];
      }
      shot24[d] = acc;
    }
    return shot24;
  }

  classifyZone(shot24) {
    return classifyGolayShot(this.codebook, this.numClasses, shot24);
  }

  train(oofSamples, { epochs = 12, batchSize = 21 } = {}) {
    const n = oofSamples.length;
    const D = this.outDims;
    const inDim = this.inDim;
    const margin = this.targetMargin;
    const remW = this._remW;
    const remB = this._remB;
    const coprimeStep = n % 997 === 0 ? 1009 : 997;

    for (let ep = 1; ep <= epochs; ep++) {
      const stepCap = ep <= 4 ? 3 : 2;
      const gradDiv = ep <= 4 ? FIB_I32[17] : ep <= 8 ? FIB_I32[18] : FIB_I32[19]; // 1597 -> 2584 -> 4181
      const bDiv = Math.max(8, gradDiv >> 5);

      for (let start = 0; start < n; start += batchSize) {
        const end = Math.min(n, start + batchSize);
        let missed = 0;
        for (let k = start; k < end; k++) {
          const { feat, label } = oofSamples[(k * coprimeStep + ep * 17) % n];
          const shot = this.forward(feat);
          const targetBits = this.codebook.encodeClass(label);
          for (let d = 0; d < D; d++) {
            const dir = targetBits[d] === 1 ? 1 : -1;
            const signed = dir * shot[d];
            if (signed >= margin) continue;
            missed++;
            const def = Math.min(margin * 2, margin - signed);
            const err = dir * Math.max(1, def >> 5);
            remB[d] += err;
            const base = d * inDim;
            for (let j = 0; j < inDim; j++) {
              const xj = feat[j];
              if (xj !== 0) remW[base + j] += err * xj;
            }
          }
        }
        if (missed === 0) continue;
        for (let d = 0; d < D; d++) {
          const qb = (remB[d] / bDiv) | 0;
          if (qb !== 0) {
            remB[d] -= qb * bDiv;
            const ordB = Math.min(stepCap, Math.max(2, fibOrdinalFloor(Math.abs(qb))));
            reshapeDirtyCell(this.bSigns, this.bOrds, d, qb > 0 ? 1 : -1, ordB, this.stats);
            this.bVal[d] = evalDirtyCell(this.bSigns, this.bOrds, d);
          }
        }
        for (let i = 0; i < this.tapeLen; i++) {
          const q = (remW[i] / gradDiv) | 0;
          if (q !== 0) {
            remW[i] -= q * gradDiv;
            const ord = Math.min(stepCap, Math.max(2, fibOrdinalFloor(Math.abs(q))));
            reshapeDirtyCell(this.wSigns, this.wOrds, i, q > 0 ? 1 : -1, ord, this.stats);
            this.wVal[i] = evalDirtyCell(this.wSigns, this.wOrds, i);
          }
        }
      }
    }
    return this;
  }

  /**
   * Returns mean absolute diagonal trust weight learned for each constituent model `m`.
   */
  inspectModelTrust() {
    const out = [];
    for (let m = 0; m < this.numModels; m++) {
      let diagSum = 0;
      for (let d = 0; d < 24; d++) diagSum += this.wVal[d * this.inDim + m * 24 + d];
      out.push(+(diagSum / 24).toFixed(1));
    }
    return out;
  }
}
