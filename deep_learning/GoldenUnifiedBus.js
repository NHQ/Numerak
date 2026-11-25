/**
 * Pure-Integer 1-Shot Deconflicted Fixed-Width Unified Golden Boltzmann Bus
 *
 * Composes Numerak's existing deep_learning primitives into a reusable 1-shot
 * associative memory engine (zero floats, zero softmax):
 *   - GoldenBoltzmann (`FIB_I32`)
 *   - GoldenHadamard (`buildMultiScaleReceptiveFields`, `encodeFibonacciHadamardWaveform`, `fwhtFibonacciInt32`)
 *   - GoldenKAN (`GOLDEN_KAN_KNOTS_X`, `OCTAVE_KAN_SPLINES_Y`, `evalGoldenKanSpline`, `goldenWindowSoftmax`)
 *   - GoldenECC (`createGolayClassCodebook`)
 *   - GoldenSelfAttention (`computeWeightlessSelfAttention`)
 *
 * Supports:
 *   - Pure 1-shot imprinting over `[ 784 raw pixels | 784 Stage-1 curvature | optional auxiliary binary strip ]`
 *   - Pluggable Stage-1 torus curvature (weightless Q=K=V or learned KAN-Spline Q, K, V)
 *   - 3-tier deconflicted fixed-width compilation (Even Weyl -> Rival Odd -> Quantum-Conserved Coalescing)
 *   - 3-pass Zeckendorf Octave KAN peeling + FWHT + Golay-24 ECC decoding
 *   - Generative class-conditioned pixel prototype reconstruction
 *   - Dual-ECC Cross-Validation Gate and pure-integer Golay bus fusion helpers
 */

import { FIB_I32 } from './GoldenBoltzmann.js';
import {
  fwhtFibonacciInt32,
  encodeFibonacciHadamardWaveform,
  buildMultiScaleReceptiveFields
} from './GoldenHadamard.js';
import {
  GOLDEN_KAN_KNOTS_X,
  OCTAVE_KAN_SPLINES_Y,
  evalGoldenKanSpline,
  goldenWindowSoftmax
} from './GoldenKAN.js';
import { createGolayClassCodebook } from './GoldenECC.js';
import { computeWeightlessSelfAttention } from './GoldenSelfAttention.js';

export const DEFAULT_GOLAY_10 = createGolayClassCodebook(10);
export const DEFAULT_RECEPTIVE_FIELDS = buildMultiScaleReceptiveFields(28);
export const DEFAULT_NUM_WINS = DEFAULT_RECEPTIVE_FIELDS.length; // 4
export const DEFAULT_WIN_LEN = 16;

// 4 x 14 x 14 pooled curvature receptive fields matching boltzmann-viz
export const DEFAULT_CURV_RF_INDICES = (() => {
  const out = [];
  for (let w = 0; w < DEFAULT_NUM_WINS; w++) {
    const seen = new Set();
    const rf = DEFAULT_RECEPTIVE_FIELDS[w];
    for (let i = 0; i < rf.length; i++) {
      const idx = rf[i];
      const y = (idx / 28) | 0;
      const x = idx % 28;
      seen.add((y >> 1) * 14 + (x >> 1));
    }
    const base14 = Array.from(seen).sort((a, b) => a - b);
    const all4 = [];
    for (let p = 0; p < 4; p++) {
      for (let k = 0; k < base14.length; k++) all4.push(p * 196 + base14[k]);
    }
    out.push(Int32Array.from(all4));
  }
  return out;
})();

function gcdInt(a, b) {
  let x = Math.abs(a | 0);
  let y = Math.abs(b | 0);
  while (y !== 0) {
    const t = x % y;
    x = y;
    y = t;
  }
  return x || 1;
}

/**
 * Pure-integer coprime step near n / phi using F_17 / F_18 = 1597 / 2584.
 */
export function coprimeFibStep(n) {
  const target = Math.max(1, ((n * FIB_I32[17] + (FIB_I32[18] >> 1)) / FIB_I32[18]) | 0);
  for (let d = 0; d < n; d++) {
    if (target + d < n && gcdInt(target + d, n) === 1) return target + d;
    if (target - d >= 1 && gcdInt(target - d, n) === 1) return target - d;
  }
  return 1;
}

/**
 * Pools 4 x 28 x 28 topological curvature planes into a compact 4 x 14 x 14 = 784-bit vector.
 */
export function poolCurvaturePlanes784(featureBits4x784) {
  const pooled = new Uint8Array(784);
  for (let p = 0; p < 4; p++) {
    const pOff = p * 784;
    const outOff = p * 196;
    for (let y = 0; y < 14; y++) {
      const r0 = (y * 2) * 28;
      const r1 = (y * 2 + 1) * 28;
      for (let x = 0; x < 14; x++) {
        const c0 = x * 2;
        if (
          featureBits4x784[pOff + r0 + c0] ||
          featureBits4x784[pOff + r0 + c0 + 1] ||
          featureBits4x784[pOff + r1 + c0] ||
          featureBits4x784[pOff + r1 + c0 + 1]
        ) {
          pooled[outOff + y * 14 + x] = 1;
        }
      }
    }
  }
  return pooled;
}

/**
 * Extracts 784-bit pooled Stage-1 torus curvature from a 28 x 28 digit image.
 * Supports either standard weightless Q=K=V torus attention or a trained `kanTorus` spline module.
 */
export function extractPooledCurvature784(img28, {
  activation = 'relu_cone',
  passes = 1,
  kanTorus = null
} = {}) {
  if (kanTorus && typeof kanTorus.extractCurvature784 === 'function') {
    return kanTorus.extractCurvature784(img28);
  }
  const { featureBits } = computeWeightlessSelfAttention(img28, {
    activation,
    passes
  });
  return poolCurvaturePlanes784(featureBits);
}

/**
 * Encodes a 24-D integer Golay shot into a 48-bit dual-rail binary vector (24 positive + 24 negative).
 */
export function encodeGolayDualRail48(shot24) {
  const bits = new Uint8Array(48);
  for (let d = 0; d < 24; d++) {
    if (shot24[d] >= 0) bits[d] = 1;
    else bits[24 + d] = 1;
  }
  return bits;
}

/**
 * Builds a 1-Shot Deconflicted Fixed-Width Unified Boltzmann Bus (`H = totalH`, `bankW = totalH / 4`).
 *
 * Accepts:
 *   - `classBatches[c][b]`: 784-bit raw digit image
 *   - `curvBatches[c][b]`: optional 784-bit pooled curvature map (set `useCurv: false` to omit)
 *   - `auxBatchesByClass[c][b]`: optional `auxLen`-bit auxiliary binary strip (e.g. 48b Golay code
 *     or 256b/512b Spatial KAN-QKV hidden feature bits)
 */
export function buildOneShotUnifiedBM(classBatches, curvBatches = null, {
  auxBatchesByClass = null,
  auxLen = 0,
  auxQuantum = FIB_I32[16], // F_16 = 987
  auxNeg = 0,               // 0 => automatic balanced pure-integer inhibition
  useCurv = true,
  curvQuantum = FIB_I32[17], // F_17 = 1597
  pixelQuantum = FIB_I32[19], // F_19 = 4181
  totalH = 3136,
  seed = 1000,
  codebook = DEFAULT_GOLAY_10,
  receptiveFields = DEFAULT_RECEPTIVE_FIELDS,
  curvRfIndices = DEFAULT_CURV_RF_INDICES
} = {}) {
  const numWins = receptiveFields.length;
  const winLen = DEFAULT_WIN_LEN;
  const bankW = (totalH / numWins) | 0;
  const numClasses = classBatches.length;
  const inhibBase = FIB_I32[8]; // 21
  const wNegCurv = FIB_I32[6];  // 8
  const kOrd = 4;

  const hasCurv = Boolean(useCurv && curvBatches);
  const hasAux = Boolean(auxBatchesByClass);
  const resolvedAuxLen = hasAux
    ? (auxLen > 0 ? auxLen : auxBatchesByClass[0][0].length)
    : 0;

  // 1. Independently imprint each digit specialist (1-shot)
  const tracks = new Array(numClasses);
  for (let c = 0; c < numClasses; c++) {
    const wave16 = encodeFibonacciHadamardWaveform(c + 1, winLen, kOrd);
    const ecc24 = codebook.encodeClass(c);
    const imgs = classBatches[c];
    const curvs = hasCurv ? curvBatches[c] : null;
    const auxs = hasAux ? auxBatchesByClass[c] : null;
    const banks = new Array(numWins);

    for (let w = 0; w < numWins; w++) {
      const rf = receptiveFields[w];
      const cRf = curvRfIndices[w];
      const wNegPx = Math.max(13, ((inhibBase * 784) / rf.length) | 0);
      const cols = [];
      let rngState = ((seed | 0) + c * FIB_I32[12] + w * 987) | 0;
      const claimed = new Uint8Array(bankW);

      for (let b = 0; b < imgs.length; b++) {
        const img = imgs[b];
        let inkPx = 0;
        for (let i = 0; i < rf.length; i++) if (img[rf[i]] > 0) inkPx++;
        if (inkPx < 5) continue;

        rngState = (rngState + 0x9E3779B9) | 0;
        let z = rngState;
        z = Math.imul(z ^ (z >>> 16), 0x85ebca6b);
        let rawCol = (z >>> 0) % bankW;
        for (let t = 0; t < bankW; t++) {
          const cand = (rawCol + t * 89) % bankW;
          if (!claimed[cand]) { rawCol = cand; claimed[cand] = 1; break; }
        }

        const patchW = new Int16Array(rf.length);
        const wPosPx = (pixelQuantum / inkPx) | 0;
        for (let i = 0; i < rf.length; i++) patchW[i] = img[rf[i]] > 0 ? wPosPx : -wNegPx;

        let curvW = null;
        if (hasCurv) {
          const curv = curvs[b];
          let inkCurv = 0;
          for (let i = 0; i < cRf.length; i++) if (curv[cRf[i]] > 0) inkCurv++;
          const wPosCurv = inkCurv >= 3 ? ((curvQuantum / inkCurv) | 0) : 0;
          curvW = new Int16Array(cRf.length);
          for (let i = 0; i < cRf.length; i++) curvW[i] = curv[cRf[i]] > 0 ? wPosCurv : -wNegCurv;
        }

        let auxW = null;
        if (hasAux) {
          const aBits = auxs[b];
          let inkAux = 0;
          for (let i = 0; i < resolvedAuxLen; i++) if (aBits[i] > 0) inkAux++;
          const wPosA = inkAux >= 1 ? ((auxQuantum / inkAux) | 0) : 0;
          const wNegA = auxNeg > 0
            ? auxNeg
            : (resolvedAuxLen <= 64
              ? ((wPosA >> 1) || 1)
              : Math.max(1, ((auxQuantum * 3) / (resolvedAuxLen * 2)) | 0));
          auxW = new Int16Array(resolvedAuxLen);
          for (let i = 0; i < resolvedAuxLen; i++) auxW[i] = aBits[i] > 0 ? wPosA : -wNegA;
        }

        cols.push({ rawCol, patchW, curvW, auxW });
      }
      banks[w] = { cols, wave16, waveScale: 1, ecc24 };
    }
    tracks[c] = { classId: c, banks };
  }

  // 2. Compile 3-tier Deconflicted Fixed-Width Bus (Even Weyl -> Rival Odd -> Quantum-Conserved Coalescing)
  const compiledBanks = new Array(numWins);
  for (let w = 0; w < numWins; w++) {
    const rf = receptiveFields[w];
    const cRf = curvRfIndices[w];
    const pLen = rf.length;
    const cLen = cRf.length;
    const wNegPx = Math.max(13, ((inhibBase * 784) / pLen) | 0);

    const slotPatch = new Int16Array(pLen * bankW);
    const slotCurv = hasCurv ? new Int16Array(cLen * bankW) : null;
    const slotAux = hasAux ? new Int16Array(resolvedAuxLen * bankW) : null;
    const slotWave = new Int16Array(winLen * bankW);
    const slotEcc = new Int16Array(24 * bankW);
    const slotCount = new Int16Array(bankW);
    const slotOwner = new Int16Array(bankW).fill(-1);

    const accumPatch = new Int32Array(pLen * bankW);
    const accumCurv = hasCurv ? new Int32Array(cLen * bankW) : null;
    const accumAux = hasAux ? new Int32Array(resolvedAuxLen * bankW) : null;
    const accumWave = new Int32Array(winLen * bankW);
    const accumEcc = new Int32Array(24 * bankW);

    // Row-contiguous cached integer slot means `[jj * len + i]` for fast Tier-3 coalescing
    const meanPatch = new Int16Array(bankW * pLen);
    const meanCurv = hasCurv ? new Int16Array(bankW * cLen) : null;
    const meanAux = (!hasCurv && hasAux) ? new Int16Array(bankW * resolvedAuxLen) : null;
    const classSlots = Array.from({ length: numClasses }, () => []);
    let classSlotsSorted = false;

    const halfSlots = (bankW / 2) | 0;
    const stepHalf = coprimeFibStep(halfSlots);
    const interleaved = [];
    let maxL = 0;
    for (let c = 0; c < numClasses; c++) maxL = Math.max(maxL, tracks[c].banks[w].cols.length);
    for (let idx = 0; idx < maxL; idx++) {
      for (let c = 0; c < numClasses; c++) {
        const cols = tracks[c].banks[w].cols;
        if (idx < cols.length) interleaved.push({ c, bank: tracks[c].banks[w], col: cols[idx] });
      }
    }

    let occupied = 0;
    for (let m = 0; m < interleaved.length; m++) {
      const { c, bank, col } = interleaved[m];
      let targetJ = -1;

      if (occupied < halfSlots) {
        let s = ((col.rawCol >> 1) + c * stepHalf) % halfSlots;
        while (slotCount[s << 1] > 0) s = (s + stepHalf) % halfSlots;
        targetJ = s << 1;
        occupied++;
        slotOwner[targetJ] = c;
        classSlots[c].push(targetJ);
      } else if (occupied < bankW) {
        let s = ((col.rawCol >> 1) + (c + 5) * stepHalf) % halfSlots;
        let fallback = -1;
        for (let pr = 0; pr < halfSlots; pr++) {
          const oddJ = (s << 1) + 1;
          if (oddJ < bankW && slotCount[oddJ] === 0) {
            if (fallback < 0) fallback = oddJ;
            const lCls = slotOwner[oddJ - 1];
            const rCls = oddJ + 1 < bankW ? slotOwner[oddJ + 1] : -1;
            if (lCls !== c && rCls !== c) { targetJ = oddJ; break; }
          }
          s = (s + stepHalf) % halfSlots;
        }
        if (targetJ < 0) targetJ = fallback;
        occupied++;
        slotOwner[targetJ] = c;
        classSlots[c].push(targetJ);
      } else {
        if (!classSlotsSorted) {
          for (let cls = 0; cls < numClasses; cls++) classSlots[cls].sort((a, b) => a - b);
          classSlotsSorted = true;
        }
        const owned = classSlots[c];
        const colP = col.patchW;
        const colC = col.curvW;
        const colA = col.auxW;
        let bestDot = -2147483648;
        targetJ = 0;
        for (let k = 0; k < owned.length; k++) {
          const jj = owned[k];
          let dot = 0;
          const pOff = jj * pLen;
          for (let i = 0; i < pLen; i++) dot += Math.imul(colP[i], meanPatch[pOff + i]);
          if (hasCurv) {
            const cOff = jj * cLen;
            for (let i = 0; i < cLen; i++) dot += Math.imul(colC[i], meanCurv[cOff + i]);
          } else if (hasAux) {
            const aOff = jj * resolvedAuxLen;
            for (let i = 0; i < resolvedAuxLen; i++) dot += Math.imul(colA[i], meanAux[aOff + i]);
          }
          if (dot > bestDot) { bestDot = dot; targetJ = jj; }
        }
      }

      const newCnt = ++slotCount[targetJ];
      const pOffT = targetJ * pLen;
      for (let i = 0; i < pLen; i++) {
        const v = accumPatch[i * bankW + targetJ] + col.patchW[i];
        accumPatch[i * bankW + targetJ] = v;
        meanPatch[pOffT + i] = newCnt === 1 ? v : ((v / newCnt) | 0);
      }
      if (hasCurv) {
        const cOffT = targetJ * cLen;
        for (let i = 0; i < cLen; i++) {
          const v = accumCurv[i * bankW + targetJ] + col.curvW[i];
          accumCurv[i * bankW + targetJ] = v;
          meanCurv[cOffT + i] = newCnt === 1 ? v : ((v / newCnt) | 0);
        }
      }
      if (hasAux) {
        const aOffT = targetJ * resolvedAuxLen;
        for (let i = 0; i < resolvedAuxLen; i++) {
          const v = accumAux[i * bankW + targetJ] + col.auxW[i];
          accumAux[i * bankW + targetJ] = v;
          if (meanAux) meanAux[aOffT + i] = newCnt === 1 ? v : ((v / newCnt) | 0);
        }
      }
      for (let t = 0; t < winLen; t++) accumWave[t * bankW + targetJ] += bank.wave16[t];
      for (let e = 0; e < 24; e++) accumEcc[e * bankW + targetJ] += bank.ecc24[e] > 0 ? 55 : -55;
    }

    for (let jj = 0; jj < bankW; jj++) {
      const cnt = slotCount[jj];
      if (cnt === 0) continue;
      if (cnt === 1) {
        for (let i = 0; i < pLen; i++) slotPatch[i * bankW + jj] = accumPatch[i * bankW + jj];
        if (hasCurv) for (let i = 0; i < cLen; i++) slotCurv[i * bankW + jj] = accumCurv[i * bankW + jj];
        if (hasAux) for (let i = 0; i < resolvedAuxLen; i++) slotAux[i * bankW + jj] = accumAux[i * bankW + jj];
        for (let t = 0; t < winLen; t++) slotWave[t * bankW + jj] = accumWave[t * bankW + jj];
        for (let e = 0; e < 24; e++) slotEcc[e * bankW + jj] = accumEcc[e * bankW + jj];
      } else {
        let posPx = 0;
        for (let i = 0; i < pLen; i++) {
          const avg = (accumPatch[i * bankW + jj] / cnt) | 0;
          if (avg > 0) posPx += avg;
        }
        for (let i = 0; i < pLen; i++) {
          const avg = (accumPatch[i * bankW + jj] / cnt) | 0;
          slotPatch[i * bankW + jj] = (avg > 0 && posPx > 0)
            ? Math.max(1, ((avg * pixelQuantum) / posPx) | 0)
            : (avg < 0 ? Math.max(-wNegPx, avg) : -((wNegPx >> 1) || 1));
        }
        if (hasCurv) {
          let posC = 0;
          for (let i = 0; i < cLen; i++) {
            const avg = (accumCurv[i * bankW + jj] / cnt) | 0;
            if (avg > 0) posC += avg;
          }
          for (let i = 0; i < cLen; i++) {
            const avg = (accumCurv[i * bankW + jj] / cnt) | 0;
            slotCurv[i * bankW + jj] = (avg > 0 && posC > 0)
              ? Math.max(1, ((avg * curvQuantum) / posC) | 0)
              : (avg < 0 ? Math.max(-wNegCurv, avg) : -((wNegCurv >> 1) || 1));
          }
        }
        if (hasAux) {
          let posA = 0;
          for (let i = 0; i < resolvedAuxLen; i++) {
            const avg = (accumAux[i * bankW + jj] / cnt) | 0;
            if (avg > 0) posA += avg;
          }
          for (let i = 0; i < resolvedAuxLen; i++) {
            const avg = (accumAux[i * bankW + jj] / cnt) | 0;
            slotAux[i * bankW + jj] = (avg > 0 && posA > 0)
              ? Math.max(1, ((avg * auxQuantum) / posA) | 0)
              : avg;
          }
        }
        for (let t = 0; t < winLen; t++) slotWave[t * bankW + jj] = (accumWave[t * bankW + jj] / cnt) | 0;
        for (let e = 0; e < 24; e++) slotEcc[e * bankW + jj] = (accumEcc[e * bankW + jj] / cnt) | 0;
      }
    }

    compiledBanks[w] = { bankW, slotPatch, slotCurv, slotAux, slotWave, slotEcc, slotCount, slotOwner };
  }

  return {
    banks: compiledBanks,
    hasCurv,
    hasAux,
    auxLen: resolvedAuxLen,
    numClasses,
    codebook,
    receptiveFields,
    curvRfIndices
  };
}

/**
 * Evaluates a compiled 1-shot Deconflicted Unified Boltzmann Bus (3-pass Octave KAN peeling + FWHT + Golay-24).
 */
export function inferOneShotUnifiedBM(bus, img28, curv784 = null, auxBits = null) {
  const numPasses = 3;
  const modesPerPass = 3;
  const kOrd = 4;
  const preShift = 7;
  const numWins = bus.banks.length;
  const winLen = DEFAULT_WIN_LEN;
  const numClasses = bus.numClasses;

  const classScores = new Int32Array(numClasses);
  const eccAccum = new Int32Array(24);
  let activeBanks = 0;
  let totalPeakEnergy = 0;

  for (let w = 0; w < numWins; w++) {
    const rf = bus.receptiveFields[w];
    const cRf = bus.curvRfIndices[w];
    const { bankW, slotPatch, slotCurv, slotAux, slotWave, slotEcc, slotCount } = bus.banks[w];

    const prob = new Int32Array(bankW);
    for (let i = 0; i < rf.length; i++) {
      if (img28[rf[i]] > 0) {
        const row = i * bankW;
        for (let jj = 0; jj < bankW; jj++) prob[jj] += slotPatch[row + jj];
      }
    }
    if (bus.hasCurv && curv784 && slotCurv) {
      for (let i = 0; i < cRf.length; i++) {
        if (curv784[cRf[i]] > 0) {
          const row = i * bankW;
          for (let jj = 0; jj < bankW; jj++) prob[jj] += slotCurv[row + jj];
        }
      }
    }
    if (bus.hasAux && auxBits && slotAux) {
      const aLen = bus.auxLen;
      for (let i = 0; i < aLen; i++) {
        if (auxBits[i] > 0) {
          const row = i * bankW;
          for (let jj = 0; jj < bankW; jj++) prob[jj] += slotAux[row + jj];
        }
      }
    }

    const usedAcrossPasses = new Uint8Array(bankW);
    const winSig = new Int32Array(winLen);
    let bankFired = false;

    for (let pass = 0; pass < numPasses; pass++) {
      let maxP = 0;
      for (let jj = 0; jj < bankW; jj++) {
        if (slotCount[jj] > 0 && !usedAcrossPasses[jj] && prob[jj] > maxP) maxP = prob[jj];
      }
      if (maxP <= 0) break;
      if (pass === 0) totalPeakEnergy += maxP;
      bankFired = true;

      const gate = ((maxP * FIB_I32[11]) / FIB_I32[12]) | 0;
      const cands = [];
      for (let jj = 0; jj < bankW; jj++) {
        if (slotCount[jj] > 0 && !usedAcrossPasses[jj] && prob[jj] >= gate) cands.push(jj);
      }
      cands.sort((a, b) => prob[b] - prob[a]);

      const blocked = new Uint8Array(bankW);
      const knotsY = OCTAVE_KAN_SPLINES_Y[Math.min(pass, OCTAVE_KAN_SPLINES_Y.length - 1)];
      let taken = 0;

      for (let k = 0; k < cands.length && taken < modesPerPass; k++) {
        const jj = cands[k];
        if (!blocked[jj]) {
          blocked[jj] = 1;
          if (jj > 0) blocked[jj - 1] = 1;
          if (jj + 1 < bankW) blocked[jj + 1] = 1;
          usedAcrossPasses[jj] = 1;
          taken++;

          const scaledU = ((prob[jj] * FIB_I32[17]) / FIB_I32[18]) | 0;
          const modeGain = Math.max(1, evalGoldenKanSpline(scaledU, GOLDEN_KAN_KNOTS_X, knotsY));
          for (let t = 0; t < winLen; t++) winSig[t] = (winSig[t] + Math.imul(slotWave[t * bankW + jj], modeGain)) | 0;
          for (let e = 0; e < 24; e++) eccAccum[e] = (eccAccum[e] + Math.imul(slotEcc[e * bankW + jj], modeGain)) | 0;
        }
      }
    }

    if (!bankFired) continue;
    activeBanks++;

    const winSpectrum = new Int32Array(winLen);
    for (let t = 0; t < winLen; t++) winSpectrum[t] = winSig[t] >> preShift;
    fwhtFibonacciInt32(winSpectrum, kOrd);

    const mags = new Int32Array(numClasses);
    for (let c = 0; c < numClasses; c++) mags[c] = winSpectrum[c + 1];
    const soft = goldenWindowSoftmax(mags);
    for (let c = 0; c < numClasses; c++) classScores[c] = (classScores[c] + soft[c]) | 0;
  }

  let hadBest = 0;
  let hadPeak = -1;
  let hadSecond = -1;
  for (let c = 0; c < numClasses; c++) {
    if (classScores[c] > hadPeak) {
      hadSecond = hadPeak;
      hadPeak = classScores[c];
      hadBest = c;
    } else if (classScores[c] > hadSecond) {
      hadSecond = classScores[c];
    }
  }

  const rawEccBits = new Uint8Array(24);
  for (let e = 0; e < 24; e++) rawEccBits[e] = eccAccum[e] > 0 ? 1 : 0;
  const ecc = bus.codebook.decodeBits(rawEccBits);
  const goodEnough = ecc.ok && hadPeak > 0 && ecc.classId === hadBest;
  const predictedClass = ecc.ok ? ecc.classId : hadBest;

  return {
    predictedClass,
    goodEnough,
    ecc,
    eccAccum,
    hadBest,
    hadPeak,
    hadMargin: hadPeak - Math.max(0, hadSecond),
    classScores,
    activeBanks,
    totalPeakEnergy
  };
}

/**
 * Class-conditioned generative prototype reconstruction directly from the 1-shot BM slots.
 * Projects the top-k matching prototypes owned by `targetClass` back onto 28 x 28 pixel space
 * and returns both the reconstructed pixel buffer and pure-integer IoU / match consistency scores.
 */
export function reconstructClassPrototypePixels(bus, img28, curv784, targetClass, { topK = 3 } = {}) {
  const numWins = bus.banks.length;
  const reconAcc = new Int32Array(784);
  let totalSlotEnergy = 0;
  let matchedBanks = 0;

  for (let w = 0; w < numWins; w++) {
    const rf = bus.receptiveFields[w];
    const cRf = bus.curvRfIndices[w];
    const { bankW, slotPatch, slotCurv, slotCount, slotOwner } = bus.banks[w];

    const bestSlots = [];
    for (let jj = 0; jj < bankW; jj++) {
      if (slotCount[jj] <= 0 || slotOwner[jj] !== targetClass) continue;
      let score = 0;
      for (let i = 0; i < rf.length; i++) {
        if (img28[rf[i]] > 0) score += slotPatch[i * bankW + jj];
      }
      if (bus.hasCurv && curv784 && slotCurv) {
        for (let i = 0; i < cRf.length; i++) {
          if (curv784[cRf[i]] > 0) score += slotCurv[i * bankW + jj];
        }
      }
      if (score > 0) bestSlots.push({ jj, score });
    }
    if (bestSlots.length === 0) continue;
    bestSlots.sort((a, b) => b.score - a.score);
    matchedBanks++;

    const limit = Math.min(topK, bestSlots.length);
    for (let k = 0; k < limit; k++) {
      const { jj, score } = bestSlots[k];
      totalSlotEnergy += score;
      const weight = limit - k;
      for (let i = 0; i < rf.length; i++) {
        const wVal = slotPatch[i * bankW + jj];
        if (wVal > 0) reconAcc[rf[i]] += wVal * weight;
      }
    }
  }

  let maxPix = 0;
  for (let p = 0; p < 784; p++) if (reconAcc[p] > maxPix) maxPix = reconAcc[p];
  const thresh = maxPix > 0 ? ((maxPix * FIB_I32[8]) / FIB_I32[11]) | 0 : 1; // ~21/89 = 23.6%

  const reconBits = new Uint8Array(784);
  let inter = 0;
  let union = 0;
  for (let p = 0; p < 784; p++) {
    const rOn = reconAcc[p] >= thresh ? 1 : 0;
    const xOn = img28[p] > 0 ? 1 : 0;
    reconBits[p] = rOn;
    if (rOn && xOn) inter++;
    if (rOn || xOn) union++;
  }
  const iouPermille = union > 0 ? (((inter * 1000) / union) | 0) : 0;

  return {
    reconBits,
    reconAcc,
    totalSlotEnergy,
    matchedBanks,
    iouPermille
  };
}

/**
 * Dual-ECC Cross-Validation Gate: returns true only when 1-shot BM and Dirty Dorf predict
 * the same class and both independently pass their 24-bit Golay ECC checks.
 */
export function isDualEccAgreement(bmRes, dorfPred) {
  return (
    bmRes.predictedClass === dorfPred.classId &&
    bmRes.goodEnough &&
    (dorfPred.status === 'EXACT' || dorfPred.status === 'CORRECTED')
  );
}

/**
 * Pure-integer weighted superposition of BM 24-D Golay accumulator and Dirty Dorf 24-D shot.
 */
export function fuseGolayVectorsInt32(bmEccAccum, dorfShot24, {
  bmWeight = FIB_I32[17],   // F_17 = 1597
  dorfWeight = FIB_I32[16]  // F_16 = 987
} = {}) {
  let maxBm = 1;
  let maxD = 1;
  for (let e = 0; e < 24; e++) {
    const ab = Math.abs(bmEccAccum[e]);
    const ad = Math.abs(dorfShot24[e]);
    if (ab > maxBm) maxBm = ab;
    if (ad > maxD) maxD = ad;
  }
  const super24 = new Int32Array(24);
  for (let e = 0; e < 24; e++) {
    const bNorm = ((bmEccAccum[e] * bmWeight) / maxBm) | 0;
    const dNorm = ((dorfShot24[e] * dorfWeight) / maxD) | 0;
    super24[e] = (bNorm + dNorm) | 0;
  }
  return super24;
}

/**
 * Pure-integer multi-octave grayscale and contour-edge extractor for dense 28 x 28
 * grayscale datasets such as Fashion-MNIST (zero floats).
 *
 * Extracts:
 *   - `silhouette784`: primary garment body mask (`raw >= F_10 = 55`)
 *   - `contour784`:    sparse Manhattan intensity-jump contour (`|gx| + |gy| >= F_11 = 89`,
 *                      fallback `F_9 = 34`), focusing Stage-1 torus self-attention on collars,
 *                      seams, heels, straps, and hems instead of solid fabric interiors
 *   - `curv784`:       4 x 14 x 14 Stage-1 ReLU-cone torus curvature over `contour784`
 *   - `octaveSeam784`: 4 x 14 x 14 pooled auxiliary bank:
 *                        Plane 0: low-intensity presence (`max(2x2) >= 34`)
 *                        Plane 1: bright fabric intensity (`mean(2x2) >= 144`)
 *                        Plane 2: vertical seam / edge energy (`max(2x2 gx) >= 55`)
 *                        Plane 3: horizontal hem / collar / sole energy (`max(2x2 gy) >= 55`)
 */
export function extractGrayscaleOctaveFeatures(rawGray784, { includeCurvature = true } = {}) {
  const silhouette784 = new Uint8Array(784);
  const contour784 = new Uint8Array(784);
  const gxMap = new Uint16Array(784);
  const gyMap = new Uint16Array(784);

  let contourCount = 0;
  for (let y = 0; y < 28; y++) {
    const yUp = y > 0 ? y - 1 : 0;
    const yDn = y < 27 ? y + 1 : 27;
    const row = y * 28;
    const rowUp = yUp * 28;
    const rowDn = yDn * 28;
    for (let x = 0; x < 28; x++) {
      const idx = row + x;
      const v = rawGray784[idx];
      if (v >= FIB_I32[10]) silhouette784[idx] = 1; // >= 55

      const xL = x > 0 ? x - 1 : 0;
      const xR = x < 27 ? x + 1 : 27;
      const gx = Math.abs(rawGray784[row + xR] - rawGray784[row + xL]);
      const gy = Math.abs(rawGray784[rowDn + x] - rawGray784[rowUp + x]);
      gxMap[idx] = gx;
      gyMap[idx] = gy;
      if (includeCurvature && gx + gy >= FIB_I32[11]) { // >= 89
        contour784[idx] = 1;
        contourCount++;
      }
    }
  }

  // Fallback for very low-contrast garments so Stage-1 contour curvature is never empty
  if (includeCurvature && contourCount < 20) {
    for (let i = 0; i < 784; i++) {
      if (gxMap[i] + gyMap[i] >= FIB_I32[9]) contour784[i] = 1; // >= 34
    }
  }

  const curv784 = includeCurvature ? extractPooledCurvature784(contour784) : null;
  const octaveSeam784 = new Uint8Array(784);
  const lowThresh = FIB_I32[9];       // 34
  const brightSumThresh = FIB_I32[12] * 4; // 144 * 4 = 576
  const edgeThresh = FIB_I32[10];     // 55

  for (let y = 0; y < 14; y++) {
    const r0 = (y * 2) * 28;
    const r1 = (y * 2 + 1) * 28;
    for (let x = 0; x < 14; x++) {
      const c0 = x * 2;
      const i00 = r0 + c0;
      const i01 = r0 + c0 + 1;
      const i10 = r1 + c0;
      const i11 = r1 + c0 + 1;
      const cell = y * 14 + x;

      const v00 = rawGray784[i00];
      const v01 = rawGray784[i01];
      const v10 = rawGray784[i10];
      const v11 = rawGray784[i11];

      if (v00 >= lowThresh || v01 >= lowThresh || v10 >= lowThresh || v11 >= lowThresh) {
        octaveSeam784[cell] = 1;
      }
      if (v00 + v01 + v10 + v11 >= brightSumThresh) {
        octaveSeam784[196 + cell] = 1;
      }
      if (
        gxMap[i00] >= edgeThresh || gxMap[i01] >= edgeThresh ||
        gxMap[i10] >= edgeThresh || gxMap[i11] >= edgeThresh
      ) {
        octaveSeam784[392 + cell] = 1;
      }
      if (
        gyMap[i00] >= edgeThresh || gyMap[i01] >= edgeThresh ||
        gyMap[i10] >= edgeThresh || gyMap[i11] >= edgeThresh
      ) {
        octaveSeam784[588 + cell] = 1;
      }
    }
  }

  return { silhouette784, contour784, curv784, octaveSeam784 };
}

