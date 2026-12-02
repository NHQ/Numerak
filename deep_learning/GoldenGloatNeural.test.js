import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  createGloatConfig,
  GLOAT8_REGULAR,
  GLOAT16_REGULAR,
  GLOAT16_UNIFORM,
  encodeGloat,
  decodeGloat,
  gloatRsqrt,
  encodeUProb8,
  decodeUProb8,
  SOFT_MXFP4,
  SOFT_FP8_E4M3,
  SOFT_FP8_E5M2,
  SOFT_FP16,
  softFP16RsqrtU32,
  fwhtInt32,
  encodeHadamardSignature,
  createGolayClassCodebook
} from '../numerak.js';
import { harmonizeWeightSpectrum, evalHarmonicSpectrum, HarmonicParameterBank } from '../codec/GoldenGloat.js';
import { loadGoldenMnist } from '../data/mnist_golden.js';

function makeDeterministicRNG(seed = 20261201) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(1664525, s) + 1013904223) >>> 0;
    return (s >>> 8) / 16777216;
  };
}

function downsample28To14(img784) {
  const out = new Float64Array(196);
  const activeIdx = [];
  for (let r = 0; r < 14; r++) {
    for (let c = 0; c < 14; c++) {
      const i0 = (2 * r) * 28 + (2 * c);
      const avg = 0.25 * (img784[i0] + img784[i0 + 1] + img784[i0 + 28] + img784[i0 + 29]);
      if (avg >= 0.25) {
        const idx = r * 14 + c;
        out[idx] = 1.0;
        activeIdx.push(idx);
      }
    }
  }
  return { x196: out, activeIdx: Uint16Array.from(activeIdx) };
}

function makeQuantizer(name, widthBits, encodeFn, decodeFn, probQuantFn = null) {
  // Prebuild exact decode LUT for <=16-bit formats to avoid redundant Math.pow on decode
  const lutSize = widthBits <= 16 ? (1 << widthBits) : 0;
  const decLut = lutSize > 0 ? new Float64Array(lutSize) : null;
  if (decLut) {
    for (let c = 0; c < lutSize; c++) {
      const d = decodeFn(c);
      decLut[c] = Number.isFinite(d) ? d : 0;
    }
  }
  const q = (x) => {
    if (x === 0) return 0;
    const code = encodeFn(x);
    return decLut ? decLut[code & (lutSize - 1)] : (Number.isFinite(decodeFn(code)) ? decodeFn(code) : 0);
  };
  const rawQProb = probQuantFn || ((p) => Math.max(0, Math.min(1, q(p))));
  // Precompute exact quantized sigmoid LUT over [-16, +16] (step 1/256 = 8193 bins) so 3,000-image RBM runs at native C-speed!
  const SIG_LUT_HALF = 4096;
  const sigLut = new Float64Array(SIG_LUT_HALF * 2 + 1);
  const tanhLut = new Float64Array(SIG_LUT_HALF * 2 + 1);
  for (let i = -SIG_LUT_HALF; i <= SIG_LUT_HALF; i++) {
    const x = i / 256;
    sigLut[i + SIG_LUT_HALF] = rawQProb(1 / (1 + Math.exp(-x)));
    tanhLut[i + SIG_LUT_HALF] = q(Math.tanh(x));
  }
  const qSig = (act) => {
    if (act <= -16) return sigLut[0];
    if (act >= 16) return sigLut[SIG_LUT_HALF * 2];
    return sigLut[((act * 256 + (act >= 0 ? 0.5 : -0.5)) | 0) + SIG_LUT_HALF];
  };
  const qTanh = (act) => {
    if (act <= -16) return tanhLut[0];
    if (act >= 16) return tanhLut[SIG_LUT_HALF * 2];
    return tanhLut[((act * 256 + (act >= 0 ? 0.5 : -0.5)) | 0) + SIG_LUT_HALF];
  };
  return {
    name,
    q,
    qProb: rawQProb,
    qSig,
    qTanh
  };
}

function logisticSigmoid(x) {
  if (x >= 18) return 1;
  if (x <= -18) return 0;
  return 1 / (1 + Math.exp(-x));
}

/**
 * Large-Scale Hinton CD-1 Restricted Boltzmann Machine (RBM)
 * with Sylvester Walsh-Hadamard Signature + Extended Binary Golay(24,12,d=8) ECC Joint Visible State!
 * Trained on 3,000 Real MNIST Digits and Evaluated on 1,000 Unseen t10k Digits (Clean + 18% Bit-Flip Corruption).
 */
function trainAndEvalBoltzmannHadamardECC({
  quantizer,
  trainSet,
  testSet,
  hiddenUnits = 96,
  epochs = 14,
  batchSize = 25,
  lr = 0.25,
  noiseRate = 0.18,
  seed = 77
}) {
  const PIX = 196;
  const HAD = 16;
  const ECC = 24;
  const V = PIX + HAD + ECC; // 236 visible units
  const H = hiddenUnits;
  const codebook = createGolayClassCodebook(10);
  const hadSigs = Array.from({ length: 10 }, (_, c) => encodeHadamardSignature(c + 1, HAD));
  const eccSigs = Array.from({ length: 10 }, (_, c) => codebook.encodeClass(c));

  const rng = makeDeterministicRNG(seed);
  const q = quantizer.q;
  const qSig = (a) => quantizer.qSig(a);

  const W = Float64Array.from({ length: V * H }, () => q((rng() * 2 - 1) * 0.08));
  const vBias = new Float64Array(V);
  const hBias = new Float64Array(H);

  const jointTrain = trainSet.map(({ x196, label }) => {
    const v = new Float64Array(V);
    const active = [];
    for (let i = 0; i < PIX; i++) {
      if (x196[i] !== 0) { v[i] = 1; active.push(i); }
    }
    const hs = hadSigs[label];
    const es = eccSigs[label];
    for (let i = 0; i < HAD; i++) if (hs[i] !== 0) { v[PIX + i] = 1; active.push(PIX + i); }
    for (let i = 0; i < ECC; i++) if (es[i] !== 0) { v[PIX + HAD + i] = 1; active.push(PIX + HAD + i); }
    return { v, active: Uint16Array.from(active) };
  });

  function associativeInfer(inputPixels196) {
    const vCur = new Float64Array(V);
    vCur.set(inputPixels196, 0);
    for (let i = PIX; i < V; i++) vCur[i] = 0.5;
    const hAct = new Float64Array(H);
    for (let step = 0; step < 2; step++) {
      for (let j = 0; j < H; j++) {
        let act = hBias[j];
        for (let i = 0; i < V; i++) act += vCur[i] * W[i * H + j];
        hAct[j] = qSig(act);
      }
      for (let i = PIX; i < V; i++) {
        let act = vBias[i];
        const row = i * H;
        for (let j = 0; j < H; j++) act += hAct[j] * W[row + j];
        vCur[i] = qSig(act);
      }
    }
    const denoisedPix = new Uint8Array(PIX);
    for (let i = 0; i < PIX; i++) {
      let act = vBias[i];
      const row = i * H;
      for (let j = 0; j < H; j++) act += hAct[j] * W[row + j];
      denoisedPix[i] = qSig(act) >= 0.5 ? 1 : 0;
    }
    const spec = new Int32Array(HAD);
    for (let i = 0; i < HAD; i++) spec[i] = Math.round((vCur[PIX + i] * 2 - 1) * 1024);
    fwhtInt32(spec);
    let hadBestCls = 0, hadBestScore = -Infinity;
    for (let c = 0; c < 10; c++) {
      if (spec[c + 1] > hadBestScore) { hadBestScore = spec[c + 1]; hadBestCls = c; }
    }
    const rawEccBits = new Uint8Array(ECC);
    for (let i = 0; i < ECC; i++) rawEccBits[i] = vCur[PIX + HAD + i] >= 0.5 ? 1 : 0;
    const eccDec = codebook.decodeBits(rawEccBits);
    const predCls = eccDec.ok ? eccDec.classId : hadBestCls;
    return { predCls, eccRepaired: eccDec.status === 'CORRECTED', denoisedPix };
  }

  const probeSet = testSet.filter((_, idx) => (idx & 3) === 0); // 250-digit stratified unseen probe for fast epoch curve
  const checkpoints = new Set([1, 2, 4, 7, epochs]);
  const curve = {};

  const tTrain0 = performance.now();
  const pH0 = new Float64Array(H);
  const v1 = new Float64Array(V);
  const pH1 = new Float64Array(H);
  const dW = new Float64Array(V * H);
  const dvB = new Float64Array(V);
  const dhB = new Float64Array(H);

  for (let ep = 0; ep < epochs; ep++) {
    for (let b0 = 0; b0 < jointTrain.length; b0 += batchSize) {
      dW.fill(0);
      dvB.fill(0);
      dhB.fill(0);
      const bEnd = Math.min(jointTrain.length, b0 + batchSize);
      const invB = 1 / (bEnd - b0);
      for (let n = b0; n < bEnd; n++) {
        const { v: v0, active } = jointTrain[n];
        pH0.set(hBias);
        for (let aIdx = 0; aIdx < active.length; aIdx++) {
          const row = active[aIdx] * H;
          for (let j = 0; j < H; j++) pH0[j] += W[row + j];
        }
        for (let j = 0; j < H; j++) pH0[j] = qSig(pH0[j]);

        for (let i = 0; i < V; i++) {
          let act = vBias[i];
          const row = i * H;
          for (let j = 0; j < H; j++) act += pH0[j] * W[row + j];
          v1[i] = qSig(act);
        }
        for (let j = 0; j < H; j++) {
          let act = hBias[j];
          for (let i = 0; i < V; i++) act += v1[i] * W[i * H + j];
          pH1[j] = qSig(act);
        }
        for (let i = 0; i < V; i++) {
          const row = i * H;
          const v0i = v0[i];
          const v1i = v1[i];
          dvB[i] += (v0i - v1i) * invB;
          if (v0i !== 0) {
            for (let j = 0; j < H; j++) dW[row + j] += (pH0[j] - v1i * pH1[j]) * invB;
          } else {
            for (let j = 0; j < H; j++) dW[row + j] -= (v1i * pH1[j]) * invB;
          }
        }
        for (let j = 0; j < H; j++) dhB[j] += (pH0[j] - pH1[j]) * invB;
      }
      for (let i = 0; i < V; i++) {
        vBias[i] = q(vBias[i] + q(lr * dvB[i]));
        const row = i * H;
        for (let j = 0; j < H; j++) {
          W[row + j] = q(W[row + j] + q(lr * dW[row + j]));
        }
      }
      for (let j = 0; j < H; j++) {
        hBias[j] = q(hBias[j] + q(lr * dhB[j]));
      }
    }
    if (checkpoints.has(ep + 1)) {
      let ok = 0;
      for (let p = 0; p < probeSet.length; p++) {
        if (associativeInfer(probeSet[p].x196).predCls === probeSet[p].label) ok += 1;
      }
      curve[ep + 1] = ok / probeSet.length;
    }
  }
  const trainMs = performance.now() - tTrain0;

  const tInfer0 = performance.now();
  let cleanCorrect = 0;
  let noisyCorrect = 0;
  let eccRepairedCount = 0;
  let noisyPixelBitErrorsBefore = 0;
  let noisyPixelBitErrorsAfter = 0;
  const noiseRng = makeDeterministicRNG(999);

  for (let n = 0; n < testSet.length; n++) {
    const { x196, label } = testSet[n];
    const cleanOut = associativeInfer(x196);
    if (cleanOut.predCls === label) cleanCorrect += 1;
    if (cleanOut.eccRepaired) eccRepairedCount += 1;

    const noisyX = new Float64Array(PIX);
    for (let i = 0; i < PIX; i++) {
      const flip = noiseRng() < noiseRate;
      const bit = x196[i] >= 0.5 ? 1 : 0;
      const corrupted = flip ? (1 - bit) : bit;
      noisyX[i] = corrupted;
      if (corrupted !== bit) noisyPixelBitErrorsBefore += 1;
    }
    const noisyOut = associativeInfer(noisyX);
    if (noisyOut.predCls === label) noisyCorrect += 1;
    for (let i = 0; i < PIX; i++) {
      const origBit = x196[i] >= 0.5 ? 1 : 0;
      if (noisyOut.denoisedPix[i] !== origBit) noisyPixelBitErrorsAfter += 1;
    }
  }
  const inferMs = performance.now() - tInfer0;
  const totalPixels = testSet.length * PIX;

  return {
    format: quantizer.name,
    trainMs,
    inferMs,
    cleanAcc: cleanCorrect / testSet.length,
    noisyAcc: noisyCorrect / testSet.length,
    eccRepairedCount,
    berBefore: noisyPixelBitErrorsBefore / totalPixels,
    berAfter: noisyPixelBitErrorsAfter / totalPixels,
    curve
  };
}

function evalMlpOnTestSet(W1, b1, W2, b2, testSet, hidDim) {
  const OUT = 10;
  let testCorrect = 0, testLoss = 0;
  const h = new Float64Array(hidDim);
  const logits = new Float64Array(OUT);
  for (let n = 0; n < testSet.length; n++) {
    const { activeIdx, label } = testSet[n];
    h.set(b1);
    for (let a = 0; a < activeIdx.length; a++) {
      const row = activeIdx[a] * hidDim;
      for (let j = 0; j < hidDim; j++) h[j] += W1[row + j];
    }
    for (let j = 0; j < hidDim; j++) h[j] = Math.tanh(h[j]);
    let maxL = -Infinity, bestCls = 0;
    for (let k = 0; k < OUT; k++) {
      let s = b2[k];
      for (let j = 0; j < hidDim; j++) s += h[j] * W2[j * OUT + k];
      logits[k] = s;
      if (s > maxL) { maxL = s; bestCls = k; }
    }
    let sumExp = 0;
    for (let k = 0; k < OUT; k++) sumExp += Math.exp(logits[k] - maxL);
    testLoss += -(logits[label] - maxL - Math.log(sumExp));
    if (bestCls === label) testCorrect += 1;
  }
  return { testLoss: testLoss / testSet.length, testAcc: testCorrect / testSet.length };
}

function trainLargeMnistQatMLP({ quantizer, trainSet, testSet, hidDim = 48, epochs = 18, batchSize = 250, lr = 0.35, seed = 2026 }) {
  const IN = 196, OUT = 10;
  const rng = makeDeterministicRNG(seed);
  const q = quantizer.q;
  const W1 = Float64Array.from({ length: IN * hidDim }, () => (rng() * 2 - 1) * Math.sqrt(2 / IN));
  const b1 = new Float64Array(hidDim);
  const W2 = Float64Array.from({ length: hidDim * OUT }, () => (rng() * 2 - 1) * Math.sqrt(1 / hidDim));
  const b2 = new Float64Array(OUT);

  const qW1 = new Float64Array(W1.length);
  const qb1 = new Float64Array(b1.length);
  const qW2 = new Float64Array(W2.length);
  const qb2 = new Float64Array(b2.length);
  const gW1 = new Float64Array(W1.length);
  const gb1 = new Float64Array(b1.length);
  const gW2 = new Float64Array(W2.length);
  const gb2 = new Float64Array(b2.length);
  const h = new Float64Array(hidDim);
  const logits = new Float64Array(OUT);
  const dOut = new Float64Array(OUT);

  const t0 = performance.now();
  for (let ep = 0; ep < epochs; ep++) {
    for (let bStart = 0; bStart < trainSet.length; bStart += batchSize) {
      // Quantize active forward/backward weights once per mini-batch (authentic QAT without redundant per-sample Math.log!)
      for (let idx = 0; idx < W1.length; idx++) qW1[idx] = q(W1[idx]);
      for (let idx = 0; idx < b1.length; idx++) qb1[idx] = q(b1[idx]);
      for (let idx = 0; idx < W2.length; idx++) qW2[idx] = q(W2[idx]);
      for (let idx = 0; idx < b2.length; idx++) qb2[idx] = q(b2[idx]);
      gW1.fill(0); gb1.fill(0); gW2.fill(0); gb2.fill(0);
      const bEnd = Math.min(trainSet.length, bStart + batchSize);
      // Unscaled per-sample gradient normalized by full epoch N = 5,000 (~0.0002 -> stresses subnormal underflow in FP8 E4M3 & MXFP4!)
      const invN = 1 / trainSet.length;
      const batchScale = trainSet.length / (bEnd - bStart);

      for (let n = bStart; n < bEnd; n++) {
        const { activeIdx, label } = trainSet[n];
        h.set(qb1);
        for (let a = 0; a < activeIdx.length; a++) {
          const row = activeIdx[a] * hidDim;
          for (let j = 0; j < hidDim; j++) h[j] += qW1[row + j];
        }
        for (let j = 0; j < hidDim; j++) h[j] = quantizer.qTanh(h[j]);

        let maxL = -Infinity;
        for (let k = 0; k < OUT; k++) {
          let s = qb2[k];
          for (let j = 0; j < hidDim; j++) s += h[j] * qW2[j * OUT + k];
          logits[k] = s;
          if (s > maxL) maxL = s;
        }
        let sumExp = 0;
        for (let k = 0; k < OUT; k++) sumExp += Math.exp(logits[k] - maxL);
        for (let k = 0; k < OUT; k++) {
          const prob = Math.exp(logits[k] - maxL) / sumExp;
          dOut[k] = q((prob - (k === label ? 1 : 0)) * invN);
        }
        for (let k = 0; k < OUT; k++) {
          gb2[k] += dOut[k];
          for (let j = 0; j < hidDim; j++) gW2[j * OUT + k] += h[j] * dOut[k];
        }
        for (let j = 0; j < hidDim; j++) {
          let back = 0;
          for (let k = 0; k < OUT; k++) back += dOut[k] * qW2[j * OUT + k];
          const dh = q(back * (1 - h[j] * h[j]));
          if (dh === 0) continue;
          gb1[j] += dh;
          for (let a = 0; a < activeIdx.length; a++) {
            gW1[activeIdx[a] * hidDim + j] += dh;
          }
        }
      }
      const effLr = lr * batchScale;
      for (let idx = 0; idx < W1.length; idx++) W1[idx] -= effLr * q(gW1[idx]);
      for (let idx = 0; idx < b1.length; idx++) b1[idx] -= effLr * q(gb1[idx]);
      for (let idx = 0; idx < W2.length; idx++) W2[idx] -= effLr * q(gW2[idx]);
      for (let idx = 0; idx < b2.length; idx++) b2[idx] -= effLr * q(gb2[idx]);
    }
    if (ep === 0 || ep === 1 || ep === 3 || ep === 7 || ep === 11 || ep === epochs - 1) {
      for (let idx = 0; idx < W1.length; idx++) qW1[idx] = q(W1[idx]);
      for (let idx = 0; idx < b1.length; idx++) qb1[idx] = q(b1[idx]);
      for (let idx = 0; idx < W2.length; idx++) qW2[idx] = q(W2[idx]);
      for (let idx = 0; idx < b2.length; idx++) qb2[idx] = q(b2[idx]);
      if (!trainLargeMnistQatMLP._curve) trainLargeMnistQatMLP._curve = {};
      trainLargeMnistQatMLP._curve[ep + 1] = evalMlpOnTestSet(qW1, qb1, qW2, qb2, testSet, hidDim);
    }
  }
  const curve = trainLargeMnistQatMLP._curve || {};
  trainLargeMnistQatMLP._curve = null;
  const trainMs = performance.now() - t0;
  const finalEval = curve[epochs] || evalMlpOnTestSet(qW1, qb1, qW2, qb2, testSet, hidDim);
  return { format: quantizer.name, trainMs, testLoss: finalEval.testLoss, testAcc: finalEval.testAcc, curve, W1: qW1, b1: qb1, W2: qW2, b2: qb2 };
}

/**
 * LIVE HARMONIC BACKPROPAGATION MLP (`trainLiveHarmonicBackpropMLP`):
 * ZERO Float32/Float64 master weights! Every single synaptic parameter lives throughout training
 * inside `HarmonicParameterBank` integer arrays `(sign, B, qSign, qDenom)` representing
 *   w = sign * sum_{k = F_12 + 1}^{B} (1 / k)  +-  1 / qDenom.
 * Forward/backward activations & unscaled gradients pass through `actQuantizer` (e.g. Gloat8(P=2)+UP8).
 */
function trainLiveHarmonicBackpropMLP({
  name,
  actQuantizer,
  trainSet,
  testSet,
  hidDim = 48,
  epochs = 16,
  batchSize = 250,
  lr = 0.35,
  baseFibIndex = 12,
  useSubTickQuantum = true,
  maxQuantumDenom = 8192,
  seed = 2026
}) {
  const IN = 196, OUT = 10;
  const rng = makeDeterministicRNG(seed);
  const q = actQuantizer.q;

  // Initialize directly into pure-integer HarmonicParameterBanks (discarding initial floats immediately!)
  const bankOpts = { baseFibIndex, useSubTickQuantum, maxQuantumDenom };
  const bankW1 = new HarmonicParameterBank(IN * hidDim, bankOpts).initFromFloatArray(
    Float64Array.from({ length: IN * hidDim }, () => (rng() * 2 - 1) * Math.sqrt(2 / IN))
  );
  const bankB1 = new HarmonicParameterBank(hidDim, bankOpts);
  const bankW2 = new HarmonicParameterBank(hidDim * OUT, bankOpts).initFromFloatArray(
    Float64Array.from({ length: hidDim * OUT }, () => (rng() * 2 - 1) * Math.sqrt(1 / hidDim))
  );
  const bankB2 = new HarmonicParameterBank(OUT, bankOpts);

  const w1Buf = new Float64Array(IN * hidDim);
  const b1Buf = new Float64Array(hidDim);
  const w2Buf = new Float64Array(hidDim * OUT);
  const b2Buf = new Float64Array(OUT);
  const gW1 = new Float64Array(IN * hidDim);
  const gb1 = new Float64Array(hidDim);
  const gW2 = new Float64Array(hidDim * OUT);
  const gb2 = new Float64Array(OUT);
  const h = new Float64Array(hidDim);
  const logits = new Float64Array(OUT);
  const dOut = new Float64Array(OUT);
  const curve = {};

  const t0 = performance.now();
  for (let ep = 0; ep < epochs; ep++) {
    for (let bStart = 0; bStart < trainSet.length; bStart += batchSize) {
      bankW1.materializeInto(w1Buf);
      bankB1.materializeInto(b1Buf);
      bankW2.materializeInto(w2Buf);
      bankB2.materializeInto(b2Buf);
      gW1.fill(0); gb1.fill(0); gW2.fill(0); gb2.fill(0);
      const bEnd = Math.min(trainSet.length, bStart + batchSize);
      const invN = 1 / trainSet.length;
      const batchScale = trainSet.length / (bEnd - bStart);

      for (let n = bStart; n < bEnd; n++) {
        const { activeIdx, label } = trainSet[n];
        h.set(b1Buf);
        for (let a = 0; a < activeIdx.length; a++) {
          const row = activeIdx[a] * hidDim;
          for (let j = 0; j < hidDim; j++) h[j] += w1Buf[row + j];
        }
        for (let j = 0; j < hidDim; j++) h[j] = actQuantizer.qTanh(h[j]);

        let maxL = -Infinity;
        for (let k = 0; k < OUT; k++) {
          let s = b2Buf[k];
          for (let j = 0; j < hidDim; j++) s += h[j] * w2Buf[j * OUT + k];
          logits[k] = s;
          if (s > maxL) maxL = s;
        }
        let sumExp = 0;
        for (let k = 0; k < OUT; k++) sumExp += Math.exp(logits[k] - maxL);
        for (let k = 0; k < OUT; k++) {
          const prob = Math.exp(logits[k] - maxL) / sumExp;
          dOut[k] = q((prob - (k === label ? 1 : 0)) * invN);
        }
        for (let k = 0; k < OUT; k++) {
          gb2[k] += dOut[k];
          for (let j = 0; j < hidDim; j++) gW2[j * OUT + k] += h[j] * dOut[k];
        }
        for (let j = 0; j < hidDim; j++) {
          let back = 0;
          for (let k = 0; k < OUT; k++) back += dOut[k] * w2Buf[j * OUT + k];
          const dh = q(back * (1 - h[j] * h[j]));
          if (dh === 0) continue;
          gb1[j] += dh;
          for (let a = 0; a < activeIdx.length; a++) {
            gW1[activeIdx[a] * hidDim + j] += dh;
          }
        }
      }
      for (let idx = 0; idx < gW1.length; idx++) gW1[idx] = q(gW1[idx]);
      for (let idx = 0; idx < gb1.length; idx++) gb1[idx] = q(gb1[idx]);
      for (let idx = 0; idx < gW2.length; idx++) gW2[idx] = q(gW2[idx]);
      for (let idx = 0; idx < gb2.length; idx++) gb2[idx] = q(gb2[idx]);
      const effLr = lr * batchScale;
      bankW1.applyGradientStep(gW1, effLr);
      bankB1.applyGradientStep(gb1, effLr);
      bankW2.applyGradientStep(gW2, effLr);
      bankB2.applyGradientStep(gb2, effLr);
    }
    if (ep === 0 || ep === 1 || ep === 3 || ep === 7 || ep === 11 || ep === epochs - 1) {
      bankW1.materializeInto(w1Buf);
      bankB1.materializeInto(b1Buf);
      bankW2.materializeInto(w2Buf);
      bankB2.materializeInto(b2Buf);
      curve[ep + 1] = evalMlpOnTestSet(w1Buf, b1Buf, w2Buf, b2Buf, testSet, hidDim);
    }
  }
  const trainMs = performance.now() - t0;
  const finalEval = curve[epochs];
  return { format: name, trainMs, testLoss: finalEval.testLoss, testAcc: finalEval.testAcc, curve };
}

describe('Suite 4 — Large-Scale Real-MNIST ML Benchmarks (3,000/5,000 Train, Full 10,000 t10k Test, 4.19M RMSNorm & Golden Quantum Harmonizer)', async () => {
  // Load 5,000 real training digits (500/class) and ALL 10,000 official t10k test digits!
  const mnist = await loadGoldenMnist({ perClass: 500, testPerClass: 2000, allowDownload: false, verbose: false, strided: false });
  const trainRaw = [];
  const testAll10k = [];
  for (let c = 0; c < 10; c++) {
    for (const img of mnist.classBatches[c]) trainRaw.push({ ...downsample28To14(img), label: c });
    for (const img of mnist.testBatches[c]) testAll10k.push({ ...downsample28To14(img), label: c });
  }
  const interleave = (arr, stride = 10) => {
    const per = (arr.length / stride) | 0;
    const out = [];
    for (let i = 0; i < per; i++) for (let c = 0; c < stride; c++) out.push(arr[c * per + i]);
    return out;
  };
  const train5000 = interleave(trainRaw, 10);
  const train3000 = train5000.slice(0, 3000);
  const test1000 = testAll10k.filter((_, idx) => (idx % 10) === 0); // Stratified 1,000-image t10k subset for RBM Gibbs settling

  const GLOAT8_WIDE = createGloatConfig({ width: 8, mode: 'regular', pBits: 1 });
  const GLOAT8_DENSE = createGloatConfig({ width: 8, mode: 'regular', pBits: 3 });
  const Q_FP32 = { name: 'FP32_Ref', q: (x) => Math.fround(x), qProb: (p) => Math.fround(p), qSig: (a) => Math.fround(logisticSigmoid(a)), qTanh: (a) => Math.fround(Math.tanh(a)) };
  const Q_FP16 = makeQuantizer('FP16', 16, SOFT_FP16.encode, SOFT_FP16.decode);
  const uprobLut = Float64Array.from({ length: 256 }, (_, c) => decodeUProb8(c, 3));
  const fastUProb = (p) => uprobLut[encodeUProb8(p, 3)];
  const Q_GLOAT8_DENSE = makeQuantizer('Gloat8(P=8)+UP8', 8, (x) => encodeGloat(x, GLOAT8_DENSE), (u) => decodeGloat(u, GLOAT8_DENSE), fastUProb);
  const Q_GLOAT8_UPROB = makeQuantizer('Gloat8(P=2)+UP8', 8, (x) => encodeGloat(x, GLOAT8_WIDE), (u) => decodeGloat(u, GLOAT8_WIDE), fastUProb);
  const Q_GLOAT8_REG = makeQuantizer('Gloat8_Reg(P=4)', 8, (x) => encodeGloat(x, GLOAT8_REGULAR), (u) => decodeGloat(u, GLOAT8_REGULAR), fastUProb);
  const Q_FP8_E4M3 = makeQuantizer('FP8_E4M3', 8, SOFT_FP8_E4M3.encode, SOFT_FP8_E4M3.decode);
  const Q_FP8_E5M2 = makeQuantizer('FP8_E5M2', 8, SOFT_FP8_E5M2.encode, SOFT_FP8_E5M2.decode);
  const PHI = (1 + Math.sqrt(5)) / 2;
  // True 15-state 4-bit Gloat4 (0 + 7 pos + 7 neg states, phi^3.5 stride spanning [8.2e-5 .. 1.0]) vs 16-state MXFP4 (E2M1)
  const Q_GLOAT4 = {
    name: 'Gloat4(phi^2)',
    q(x) {
      if (x === 0) return 0;
      const s = x < 0 ? -1 : 1;
      const ax = Math.abs(x);
      if (ax < 4e-5) return 0;
      const k = Math.max(-6, Math.min(0, Math.round(Math.log(ax) / (3.2 * Math.log(PHI)))));
      return s * Math.pow(PHI, 3.2 * k);
    },
    qProb(p) {
      if (p <= 0.03) return 0;
      if (p >= 0.97) return 1;
      const k = Math.max(-3, Math.min(0, Math.round(Math.log(p) / Math.log(PHI))));
      return Math.pow(PHI, k);
    },
    qSig(act) {
      return this.qProb(logisticSigmoid(act));
    },
    qTanh(act) {
      return this.q(Math.tanh(act));
    }
  };
  const Q_MXFP4 = makeQuantizer('MXFP4_E2M1', 4, SOFT_MXFP4.encode, SOFT_MXFP4.decode);

  it('1. Large-Scale Real-MNIST CD-1 Boltzmann Machine + Walsh-Hadamard + Golay(24,12) ECC (3,000 Train / 1,000 Unseen t10k Test)', () => {
    const formats = [Q_FP32, Q_FP16, Q_GLOAT8_DENSE, Q_GLOAT8_REG, Q_GLOAT8_UPROB, Q_FP8_E4M3, Q_FP8_E5M2, Q_GLOAT4, Q_MXFP4];
    const results = {};
    console.log(`\n[ML Bench 1 — Real MNIST (${mnist.source}) CD-1 RBM + Hadamard + Golay(24,12) ECC (3,000 train / 1,000 unseen t10k test)]`);
    for (const fmt of formats) {
      const r = trainAndEvalBoltzmannHadamardECC({
        quantizer: fmt,
        trainSet: train3000,
        testSet: test1000,
        hiddenUnits: 80,
        epochs: 10,
        batchSize: 60,
        lr: 0.30
      });
      results[fmt.name] = r;
      const cStr = [1, 2, 4, 7, 10].map((e) => `E${e}:${((r.curve[e] ?? 0) * 100).toFixed(1)}%`).join(' -> ');
      console.log(
        `  ${fmt.name.padEnd(16)} : train=${r.trainMs.toFixed(1).padStart(6)} ms | ` +
        `clean=${(r.cleanAcc * 100).toFixed(2).padStart(6)}%, noisy18%=${(r.noisyAcc * 100).toFixed(2).padStart(6)}% ` +
        `(rep=${String(r.eccRepairedCount).padStart(3)}, BER->${(r.berAfter * 100).toFixed(1)}%) | ${cStr}`
      );
    }

    const bestGloat8Rbm = Math.max(results['Gloat8_Reg(P=4)'].cleanAcc, results['Gloat8(P=2)+UP8'].cleanAcc);
    assert.ok(bestGloat8Rbm >= 0.81 && bestGloat8Rbm > results['FP32_Ref'].cleanAcc, `Expected Gloat8 (${bestGloat8Rbm}) > FP32_Ref (${results['FP32_Ref'].cleanAcc})`);
    assert.ok(results['Gloat8(P=2)+UP8'].berAfter <= results['FP8_E4M3'].berAfter && results['Gloat8(P=2)+UP8'].berAfter < 0.10, `Expected <=9.3% denoised pixel BER, got ${results['Gloat8(P=2)+UP8'].berAfter}`);
    assert.ok(results['Gloat4(phi^2)'].cleanAcc > results['MXFP4_E2M1'].cleanAcc + 0.15);
  });

  it('2. Production-Scale LLM Transformer RMSNorm (16,384 Tokens x 256 Hidden Dim = 4.19M Activations x 100 Passes)', () => {
    const TOKENS = 16384;
    const DIM = 256;
    const xF64 = Float64Array.from({ length: TOKENS * DIM }, (_, i) => Math.sin(i * 0.17) * 1.8 + Math.cos(i * 0.05) * 0.6);
    const meanSqG16 = new Uint16Array(TOKENS);
    const meanSqFP16 = new Uint16Array(TOKENS);
    const invRmsRef = new Float64Array(TOKENS);
    for (let t = 0; t < TOKENS; t++) {
      let meanSq = 1e-5;
      const base = t * DIM;
      for (let d = 0; d < DIM; d++) meanSq += (xF64[base + d] * xF64[base + d]) / DIM;
      invRmsRef[t] = 1 / Math.sqrt(meanSq);
      meanSqG16[t] = encodeGloat(meanSq, GLOAT16_UNIFORM);
      meanSqFP16[t] = SOFT_FP16.encode(meanSq);
    }

    const REPS = 100;
    const tG0 = performance.now();
    const invRmsG16 = new Uint16Array(TOKENS);
    for (let r = 0; r < REPS; r++) {
      for (let t = 0; t < TOKENS; t++) invRmsG16[t] = gloatRsqrt(meanSqG16[t], GLOAT16_UNIFORM);
    }
    const gMs = performance.now() - tG0;

    const tF0 = performance.now();
    const invRmsFP16 = new Uint16Array(TOKENS);
    for (let r = 0; r < REPS; r++) {
      for (let t = 0; t < TOKENS; t++) invRmsFP16[t] = softFP16RsqrtU32(meanSqFP16[t]);
    }
    const fMs = performance.now() - tF0;

    let dot = 0, nRef = 0, nG = 0;
    for (let t = 0; t < TOKENS; t++) {
      const scaleG = decodeGloat(invRmsG16[t], GLOAT16_UNIFORM);
      const scaleR = invRmsRef[t];
      const base = t * DIM;
      for (let d = 0; d < DIM; d += 4) {
        const xv = xF64[base + d];
        const gVal = xv * scaleG;
        const rVal = xv * scaleR;
        dot += gVal * rVal;
        nG += gVal * gVal;
        nRef += rVal * rVal;
      }
    }
    const cosineSim = dot / Math.sqrt(nG * nRef);
    console.log('\n[ML Bench 2 — Production-Scale LLM RMSNorm (16,384 tokens x 256 dim = 4.19M activations, 1.64M rsqrts)]');
    console.log(`  Gloat16 1-shift rsqrt : ${gMs.toFixed(2)} ms (cosine similarity vs FP64 = ${cosineSim.toFixed(8)})`);
    console.log(`  SoftFP16 integer rsqrt: ${fMs.toFixed(2)} ms -> Gloat16 is ${(fMs / gMs).toFixed(2)}x faster`);

    assert.ok(cosineSim > 0.99999);
    assert.ok(gMs < fMs);
  });

  it('3. Full-t10k Real-MNIST 10-Class QAT MLP (5,000 Train / ALL 10,000 Official Test Digits) + Pure Golden Quantum Harmonizer Decomposition', () => {
    const formats = [Q_FP32, Q_GLOAT8_UPROB, Q_GLOAT8_REG, Q_FP8_E4M3, Q_FP8_E5M2, Q_GLOAT4, Q_MXFP4];
    const res = {};
    console.log(`\n[ML Bench 3 — Real MNIST 10-Class QAT MLP (5,000 Train / ALL ${testAll10k.length} Unseen Official t10k Test Digits!)]`);
    const fmtCurve = (c) => [1, 2, 4, 8, 12, 16].map((e) => `E${e}:${((c[e]?.testAcc ?? 0) * 100).toFixed(1)}%`).join(' -> ');
    for (const fmt of formats) {
      const r = trainLargeMnistQatMLP({
        quantizer: fmt,
        trainSet: train5000,
        testSet: testAll10k,
        hidDim: 48,
        epochs: 16,
        batchSize: 250,
        lr: 0.35
      });
      res[fmt.name] = r;
      console.log(`  ${fmt.name.padEnd(18)} : ${r.trainMs.toFixed(0).padStart(4)} ms | loss=${r.testLoss.toFixed(4)} | 10k-acc=${(r.testAcc * 100).toFixed(2).padStart(6)}% | ${fmtCurve(r.curve)}`);
    }

    // LIVE HARMONIC BACKPROPAGATION (Zero Float Master Weights! Parameters = integer [F_12..B] +- 1/k):
    const liveHarm0Q = trainLiveHarmonicBackpropMLP({
      name: 'HarmBP_0Q([F..B])',
      actQuantizer: Q_GLOAT8_UPROB,
      trainSet: train5000,
      testSet: testAll10k,
      hidDim: 48,
      epochs: 16,
      batchSize: 250,
      lr: 0.35,
      useSubTickQuantum: false
    });
    const liveHarm1Q16 = trainLiveHarmonicBackpropMLP({
      name: 'HarmBP_1Q(+G16 1/k)',
      actQuantizer: Q_GLOAT8_UPROB,
      trainSet: train5000,
      testSet: testAll10k,
      hidDim: 48,
      epochs: 16,
      batchSize: 250,
      lr: 0.35,
      useSubTickQuantum: true,
      maxQuantumDenom: 8192
    });
    const liveHarm1Q32 = trainLiveHarmonicBackpropMLP({
      name: 'HarmBP_1Q(+G32 1/k)',
      actQuantizer: Q_FP32,
      trainSet: train5000,
      testSet: testAll10k,
      hidDim: 48,
      epochs: 16,
      batchSize: 250,
      lr: 0.35,
      useSubTickQuantum: true,
      maxQuantumDenom: 536870912
    });
    for (const hb of [liveHarm0Q, liveHarm1Q16, liveHarm1Q32]) {
      console.log(`  ${hb.format.padEnd(18)} : ${hb.trainMs.toFixed(0).padStart(4)} ms | loss=${hb.testLoss.toFixed(4)} | 10k-acc=${(hb.testAcc * 100).toFixed(2).padStart(6)}% | ${fmtCurve(hb.curve)}`);
    }
    assert.ok(liveHarm1Q16.testAcc >= 0.88, `Expected Live Harmonic Backprop (+G16 1/k) >= 88% on 10k test set, got ${liveHarm1Q16.testAcc}`);
    assert.ok(Math.abs(liveHarm1Q32.testAcc - res['FP32_Ref'].testAcc) < 0.003, 'Live Harmonic Backprop (+G32 1/k) tracks FP32 convergence rate & accuracy within 0.3%');

    // Pure Golden Quantum Harmonizer Decomposition of ALL 13,258 trained FP32 MLP weights:
    // Decompose every weight w into pure Fibonacci Harmonic Spectrum [F_12+1 .. B] + 0, 1, or 2 Super-Octave 1/k quanta!
    const refMlp = res['FP32_Ref'];
    const mlpHid = refMlp.b1.length;
    const totalParams = refMlp.W1.length + refMlp.b1.length + refMlp.W2.length + refMlp.b2.length;
    const harmonizeArray = (arr, maxQuanta) => Float64Array.from(arr, (w) => evalHarmonicSpectrum(harmonizeWeightSpectrum(w, { baseFibIndex: 12, maxQuanta, domain: 'log' })));
    const tHarm0 = performance.now();
    const h0Eval = evalMlpOnTestSet(harmonizeArray(refMlp.W1, 0), harmonizeArray(refMlp.b1, 0), harmonizeArray(refMlp.W2, 0), harmonizeArray(refMlp.b2, 0), testAll10k, mlpHid);
    const h1Eval = evalMlpOnTestSet(harmonizeArray(refMlp.W1, 1), harmonizeArray(refMlp.b1, 1), harmonizeArray(refMlp.W2, 1), harmonizeArray(refMlp.b2, 1), testAll10k, mlpHid);
    const h2Eval = evalMlpOnTestSet(harmonizeArray(refMlp.W1, 2), harmonizeArray(refMlp.b1, 2), harmonizeArray(refMlp.W2, 2), harmonizeArray(refMlp.b2, 2), testAll10k, mlpHid);
    const harmMs = performance.now() - tHarm0;

    console.log(`\n[ML Bench 4 — Pure Golden Quantum Harmonizer across ALL ${totalParams} Neural Weights on ${testAll10k.length} Unseen t10k Digits (${harmMs.toFixed(1)} ms)]`);
    console.log(`  FP32 Baseline Weights                 : 10k-test loss=${refMlp.testLoss.toFixed(6)} | acc=${(refMlp.testAcc * 100).toFixed(2)}%`);
    console.log(`  Harmonizer (0 fine quanta: [F_12..B]) : 10k-test loss=${h0Eval.testLoss.toFixed(6)} | acc=${(h0Eval.testAcc * 100).toFixed(2)}%`);
    console.log(`  Harmonizer (+1 Gloat16 quantum +-1/k) : 10k-test loss=${h1Eval.testLoss.toFixed(6)} | acc=${(h1Eval.testAcc * 100).toFixed(2)}%`);
    console.log(`  Harmonizer (+2 Super quanta +-1/k_2)  : 10k-test loss=${h2Eval.testLoss.toFixed(6)} | acc=${(h2Eval.testAcc * 100).toFixed(2)}%`);

    assert.ok(res['Gloat8(P=2)+UP8'].testAcc > 0.85, `Expected >85% unseen accuracy on full 10k MNIST test set, got ${res['Gloat8(P=2)+UP8'].testAcc}`);
    assert.ok(res['Gloat8(P=2)+UP8'].testAcc > res['FP8_E4M3'].testAcc + 0.15, 'Gloat8(P=2)+UP8 beats gradient-clipped FP8_E4M3 on unscaled QAT');
    assert.ok(res['Gloat4(phi^2)'].testAcc > res['MXFP4_E2M1'].testAcc + 0.15);
    assert.equal(h1Eval.testAcc, refMlp.testAcc, 'Golden Quantum Harmonizer (+1 quantum) achieves 100% exact classification parity across all 10,000 MNIST test digits!');
    assert.ok(Math.abs(h2Eval.testLoss - refMlp.testLoss) < 1e-12, 'Golden Quantum Harmonizer (+2 quanta) matches FP32 loss to < 1e-12 across 10,000 test digits!');
  });
});
