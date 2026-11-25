import { GoldenAST } from '../engine/CalculusParser.js';
import { GoldenDorf } from '../engine/GoldenDorf.js';
import { GoldenBoltzmann, FIB_I32 } from './GoldenBoltzmann.js';
import { createGolayClassCodebook, popcount32, bitsToGolayWord } from './GoldenECC.js';
import {
  computeWeightlessSelfAttention,
  TORUS_COS_28,
  TORUS_SIN_28,
  isqrt32
} from './GoldenSelfAttention.js';

/**
 * Pure-Integer Dirty Dorf Backprop & Dimensional-Zone Classifier
 *
 * Implements symbolic backprop over Matrix-Grammar Dirty Dorfs:
 *   - Unlike canonical Zeckendorf arrays (which forbid consecutive Fibonacci
 *     ordinals), a Dirty Dorf is composed of subducted `G_n -> [n-2, n-1]`
 *     `GoldenAST` trees whose leaves ARE consecutive and overlapping, giving
 *     higher information density and multi-scale local derivatives.
 *   - Static input vectors (e.g., 784-pixel MNIST digits or 1568-bit
 *     pixel+curvature vectors) act as compact kernels convolved over a single
 *     astrolarge Dirty Dorf tape (zero padding eliminated).
 *   - Instead of `[0, 1]` softmax probabilities, the forward pass shoots each
 *     input vector into prescribed 24-D Extended Binary Golay `(24, 12, d=8)`
 *     dimensional zones in Golden-factored space.
 *   - Backward updates reshape participating Dirty Dorf cells via exact
 *     subduction (`G_n -> [n-2, n-1]`), Golden-factor derivative shifts
 *     (`r -> r ± k`), and superduction (`[n-2, n-1] -> G_n`).
 *   - Output shots can be verified directly by Golay syndrome decoding or
 *     encoded into Dirty Dorf run-length / octave codes for 1-shot
 *     `GoldenBoltzmann` associative memory classification.
 */

const MAX_ORD = 30; // F_30 = 832,040 (well inside signed Int32)
export const DIRTY_SLOTS = 4; // Up to 4 signed/dirty Golden factors per cell

/**
 * Pure-integer Base-Phi ordinal floor: largest k in [2..MAX_ORD] with F_k <= absVal.
 */
export function fibOrdinalFloor(absVal) {
  const v = absVal | 0;
  if (v <= 0) return 0;
  let lo = 2;
  let hi = MAX_ORD;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (FIB_I32[mid] <= v) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

/**
 * Evaluates a single Dirty Dorf cell stored in flat Int8Arrays:
 *   sign[idx] in {-1, 0, +1}
 *   ords[idx * 4 + 0..3] in {0, 2..MAX_ORD} (consecutive & duplicate ordinals allowed)
 *
 * Returns exact integer sum: sign * sum_j F_{ord_j}.
 */
export function evalDirtyCell(signs, ords, cellIdx) {
  const s = signs[cellIdx];
  if (s === 0) return 0;
  const off = cellIdx * DIRTY_SLOTS;
  let sum = 0;
  for (let j = 0; j < DIRTY_SLOTS; j++) {
    const r = ords[off + j];
    if (r >= 2) sum += FIB_I32[r];
  }
  return s < 0 ? -sum : sum;
}

/**
 * Superducts consecutive dirty pairs `[n-2, n-1] -> G_n` inside a single cell
 * without changing its exact algebraic sum (exact inverse of `GoldenAST.subduct`).
 * Only compresses when called explicitly (e.g., to free a dirty slot).
 */
export function superductCell(ords, off) {
  let merged = true;
  while (merged) {
    merged = false;
    // Sort active ordinals descending inside the 4-slot register
    for (let a = 0; a < DIRTY_SLOTS - 1; a++) {
      for (let b = a + 1; b < DIRTY_SLOTS; b++) {
        if (ords[off + b] > ords[off + a]) {
          const tmp = ords[off + a];
          ords[off + a] = ords[off + b];
          ords[off + b] = tmp;
        }
      }
    }
    for (let j = 0; j < DIRTY_SLOTS - 1; j++) {
      const hi = ords[off + j];
      const lo = ords[off + j + 1];
      if (hi >= 3 && lo >= 2 && hi === lo + 1 && hi + 1 <= MAX_ORD) {
        // Superduct [n-2, n-1] -> G_n (exact F_{hi} + F_{lo} = F_{hi + 1})
        ords[off + j] = hi + 1;
        ords[off + j + 1] = 0;
        merged = true;
        break;
      }
    }
  }
}

/**
 * Subducts a root ordinal `G_n -> [n-2, n-1]` inside a Dirty Dorf cell,
 * preserving the exact value while producing consecutive dirty leaves
 * for finer partial-derivative shifts.
 *
 * Returns true if subduction occurred.
 */
export function subductCell(ords, off, slotIdx = 0) {
  const n = ords[off + slotIdx];
  if (n < 4) return false;
  // Find an empty slot
  let empty = -1;
  for (let j = 0; j < DIRTY_SLOTS; j++) {
    if (ords[off + j] === 0) {
      empty = j;
      break;
    }
  }
  if (empty === -1) return false;
  // G_n -> [n-2, n-1] (consecutive dirty pair)
  ords[off + slotIdx] = n - 1;
  ords[off + empty] = n - 2;
  return true;
}

/**
 * Reshapes a Dirty Dorf cell in direction `dir` (-1 or +1) at Fibonacci shift
 * scale `stepOrd` (2 -> F_2 = 1, 3 -> F_3 = 2, 4 -> F_4 = 3, etc.) using:
 *   1. Direct Golden-factor derivative up-shift / down-shift (`r -> r ± 1`) when
 *      an existing leaf aligns with the required step derivative.
 *   2. Exact `G_n -> [n-2, n-1]` subduction to fracture a coarse root into
 *      consecutive dirty leaves before shifting the lower branch.
 *   3. Exact `[n-2, n-1] -> G_n` superduction when all 4 dirty slots are full.
 *
 * Zero floating-point operations; strictly preserves exact integer sums.
 */
export function reshapeDirtyCell(signs, ords, cellIdx, dir, stepOrd, stats = null) {
  const off = cellIdx * DIRTY_SLOTS;
  const s = signs[cellIdx];
  const stepVal = FIB_I32[Math.max(2, Math.min(MAX_ORD - 2, stepOrd))];

  // Case 1: Empty cell -> seed with a single Golden factor at stepOrd
  if (s === 0) {
    signs[cellIdx] = dir;
    ords[off] = Math.max(2, Math.min(MAX_ORD - 2, stepOrd));
    ords[off + 1] = 0;
    ords[off + 2] = 0;
    ords[off + 3] = 0;
    if (stats) stats.seedOps++;
    return;
  }

  // Case 2: Pushing in the SAME polarity (derivative increase / boost)
  if (s === dir) {
    // 2a. Check if any leaf has F_{r+1} - F_r = F_{r-1} matching stepOrd (exact 1st-derivative up-shift!)
    // Since F_{r+1} = F_r + F_{r-1}, shifting leaf r -> r+1 adds exact F_{r-1}.
    const idealLeaf = stepOrd + 1;
    for (let j = 0; j < DIRTY_SLOTS; j++) {
      const r = ords[off + j];
      if (r === idealLeaf && r + 1 <= MAX_ORD) {
        ords[off + j] = r + 1;
        if (stats) stats.upShiftOps++;
        return;
      }
    }

    // 2b. If a root is larger than stepOrd + 1 and a free slot exists, subduct G_n -> [n-2, n-1]
    // to expose consecutive lower-order leaves for finer partial shaping.
    for (let j = 0; j < DIRTY_SLOTS; j++) {
      const r = ords[off + j];
      if (r >= stepOrd + 2 && r >= 4) {
        if (subductCell(ords, off, j)) {
          if (stats) stats.subductOps++;
          // Check if the newly created lower leaf n-2 matches idealLeaf for an immediate shift
          for (let k = 0; k < DIRTY_SLOTS; k++) {
            if (ords[off + k] === idealLeaf && ords[off + k] + 1 <= MAX_ORD) {
              ords[off + k] += 1;
              if (stats) stats.upShiftOps++;
              return;
            }
          }
          break;
        }
      }
    }

    // 2c. Insert the new dirty factor directly into a free slot (allowing consecutive/duplicate leaves!)
    for (let j = 0; j < DIRTY_SLOTS; j++) {
      if (ords[off + j] === 0) {
        ords[off + j] = Math.max(2, Math.min(MAX_ORD - 2, stepOrd));
        if (stats) stats.dirtyInsertOps++;
        return;
      }
    }

    // 2d. All 4 dirty slots full: superduct consecutive pairs [n-2, n-1] -> G_n to free space
    superductCell(ords, off);
    if (stats) stats.superductOps++;
    for (let j = 0; j < DIRTY_SLOTS; j++) {
      if (ords[off + j] === 0) {
        ords[off + j] = Math.max(2, Math.min(MAX_ORD - 2, stepOrd));
        if (stats) stats.dirtyInsertOps++;
        return;
      }
    }

    // 2e. Fallback exact re-factoring into dirty slots if all 4 slots are non-consecutive
    const nextMag = Math.abs(evalDirtyCell(signs, ords, cellIdx)) + stepVal;
    packDirtyMagnitude(signs, ords, cellIdx, dir, nextMag);
    if (stats) stats.superductOps++;
    return;
  }

  // Case 3: Pushing in the OPPOSITE polarity (derivative decrease / down-shift)
  // 3a. Direct exact leaf cancellation if stepOrd is already present
  for (let j = 0; j < DIRTY_SLOTS; j++) {
    if (ords[off + j] === stepOrd) {
      ords[off + j] = 0;
      if (ords[off] === 0 && ords[off + 1] === 0 && ords[off + 2] === 0 && ords[off + 3] === 0) {
        signs[cellIdx] = 0;
      }
      if (stats) stats.downShiftOps++;
      return;
    }
  }

  // 3b. Direct 1st-derivative down-shift: F_{r} - F_{r-2} = F_{r-1}, so r -> r-1 subtracts exact F_{r-2}!
  const idealDownLeaf = stepOrd + 2;
  for (let j = 0; j < DIRTY_SLOTS; j++) {
    const r = ords[off + j];
    if (r === idealDownLeaf && r >= 4) {
      ords[off + j] = r - 1;
      if (stats) stats.downShiftOps++;
      return;
    }
  }

  // 3c. Subduct a larger leaf G_n -> [n-2, n-1] and cancel/down-shift the matching branch
  for (let j = 0; j < DIRTY_SLOTS; j++) {
    const r = ords[off + j];
    if (r >= stepOrd + 1 && r >= 4) {
      if (subductCell(ords, off, j)) {
        if (stats) stats.subductOps++;
        for (let k = 0; k < DIRTY_SLOTS; k++) {
          if (ords[off + k] === stepOrd) {
            ords[off + k] = 0;
            if (stats) stats.downShiftOps++;
            return;
          }
        }
        break;
      }
    }
  }

  // 3d. General exact subtraction (including sign crossing through 0)
  const currSigned = evalDirtyCell(signs, ords, cellIdx);
  const nextSigned = currSigned + dir * stepVal;
  if (nextSigned === 0) {
    signs[cellIdx] = 0;
    ords[off] = ords[off + 1] = ords[off + 2] = ords[off + 3] = 0;
  } else {
    packDirtyMagnitude(signs, ords, cellIdx, nextSigned > 0 ? 1 : -1, Math.abs(nextSigned));
  }
  if (stats) stats.downShiftOps++;
}

/**
 * Packs a positive integer magnitude into a 4-slot Dirty Dorf cell, deliberately
 * applying a `G_n -> [n-2, n-1]` subduction on the leading factor when slots
 * remain so the weight stays in dense consecutive dirty-tree form.
 */
export function packDirtyMagnitude(signs, ords, cellIdx, sign, mag) {
  const off = cellIdx * DIRTY_SLOTS;
  ords[off] = 0;
  ords[off + 1] = 0;
  ords[off + 2] = 0;
  ords[off + 3] = 0;
  if (mag <= 0) {
    signs[cellIdx] = 0;
    return;
  }
  signs[cellIdx] = sign;
  let rem = Math.min(mag, FIB_I32[MAX_ORD] * 2);
  let slot = 0;
  while (rem > 0 && slot < DIRTY_SLOTS) {
    const k = fibOrdinalFloor(rem);
    if (k < 2) break;
    ords[off + slot++] = k;
    rem -= FIB_I32[k];
  }
  // If only 1 root and >= 4, subduct G_n -> [n-2, n-1] so it remains a dirty tree
  if (slot === 1 && ords[off] >= 4) {
    subductCell(ords, off, 0);
  }
}

/**
 * Exports any cell from the Dirty Dorf tape into a genuine validated `GoldenAST`
 * / `GoldenDorf` matrix grammar object (verifying exact integral conservation).
 */
export function exportCellToMatrixGrammar(signs, ords, cellIdx) {
  const off = cellIdx * DIRTY_SLOTS;
  const s = signs[cellIdx];
  const leaves = [];
  for (let j = 0; j < DIRTY_SLOTS; j++) {
    if (ords[off + j] >= 2) leaves.push(ords[off + j]);
  }
  leaves.sort((a, b) => a - b);

  // If the cell holds a consecutive dirty pair [n-2, n-1] (or two pairs), construct a real subducted GoldenAST
  const asts = [];
  let i = 0;
  while (i < leaves.length) {
    if (i + 1 < leaves.length && leaves[i + 1] === leaves[i] + 1 && leaves[i] >= 2) {
      const parentN = leaves[i + 1] + 1;
      const ast = new GoldenAST();
      ast.set(1, parentN);
      ast.subduct(''); // Exact G_n -> [n-2, n-1] matrix grammar tree
      ast.validate();
      asts.push(ast);
      i += 2;
    } else {
      const ast = new GoldenAST();
      ast.set(1, leaves[i]);
      ast.validate();
      asts.push(ast);
      i += 1;
    }
  }

  const dorf = new GoldenDorf(asts, s === 0 ? 1 : s);
  const steps = [];
  let stepSum = 0n;
  for (const ast of asts) {
    for (const st of ast.toSteps()) {
      steps.push(st);
      stepSum += BigInt(FIB_I32[st.value]) * st.repeats;
    }
  }
  const signedStepSum = s < 0 ? -stepSum : stepSum;
  return {
    sign: s,
    dirtyLeaves: leaves,
    asts,
    dorf,
    matrixStrings: asts.map((a) => a.toMatrixString()),
    steps,
    exactEval: BigInt(evalDirtyCell(signs, ords, cellIdx)),
    stepIntegral: signedStepSum,
    isConsecutiveDirty: leaves.some((v, idx) => idx > 0 && (v === leaves[idx - 1] || v === leaves[idx - 1] + 1))
  };
}

/**
 * Extracts a compact binary feature kernel from a 28x28 binary MNIST image:
 *   - Raw 784 pixels (28x28)
 *   - Optional 784 weightless Q=K=V Torus Self-Attention curvature bits (4 x 14x14)
 */
export function buildMnistInputKernel(rawImg784, { useCurvature = true } = {}) {
  if (!useCurvature) {
    const active = [];
    for (let i = 0; i < 784; i++) {
      if (rawImg784[i] > 0) active.push(i);
    }
    return {
      dim: 784,
      activeIndices: Int32Array.from(active)
    };
  }
  const { featureBits } = computeWeightlessSelfAttention(rawImg784, {
    activation: 'relu_cone',
    passes: 1
  });
  const active = [];
  for (let i = 0; i < 784; i++) {
    if (rawImg784[i] > 0) active.push(i);
  }
  // 2x2 pool each of the 4 28x28 curvature planes into 4 x 14x14 = 784 bits
  for (let p = 0; p < 4; p++) {
    const pOff = p * 784;
    const outOff = 784 + p * 196;
    for (let y = 0; y < 14; y++) {
      const r0 = (y * 2) * 28;
      const r1 = (y * 2 + 1) * 28;
      for (let x = 0; x < 14; x++) {
        const c0 = x * 2;
        if (
          featureBits[pOff + r0 + c0] ||
          featureBits[pOff + r0 + c0 + 1] ||
          featureBits[pOff + r1 + c0] ||
          featureBits[pOff + r1 + c0 + 1]
        ) {
          active.push(outOff + y * 14 + x);
        }
      }
    }
  }
  return {
    dim: 1568,
    activeIndices: Int32Array.from(active)
  };
}

/**
 * Encodes a 24-D Golden shot vector `Y` into a binary Dirty Dorf Run-Length &
 * Octave Band code suitable as a visible pattern for a 1-shot `GoldenBoltzmann`
 * associative memory (zero floats, zero softmax):
 *   - 48 bits: Dual-rail sign polarity (24 positive + 24 negative orthant bits)
 *   - 48 bits: Run-length transition & streak-length code of sign runs across d=0..23
 *   - 96 bits: 4-band Fibonacci octave quantization (gLog(|Y[d]|)) per dimension
 * Total: 192 pure binary visible features.
 */
export function encodeDorfRunLengthCode(shot24, marginRef = FIB_I32[12]) {
  const vis = new Uint8Array(192);
  // 1. Dual-rail orthant bits (0..47)
  for (let d = 0; d < 24; d++) {
    if (shot24[d] >= 0) vis[d] = 1;
    else vis[24 + d] = 1;
  }
  // 2. Run-length / streak encoding along the 24-D Dirty Dorf trajectory (48..95)
  let runLen = 1;
  for (let d = 0; d < 24; d++) {
    const curSign = shot24[d] >= 0 ? 1 : 0;
    const prevSign = d > 0 ? (shot24[d - 1] >= 0 ? 1 : 0) : curSign;
    if (d > 0 && curSign === prevSign) {
      runLen++;
    } else if (d > 0) {
      vis[48 + d] = 1; // Sign transition edge marker
      runLen = 1;
    }
    // Encode streak length >= 2 (consecutive matching orthants)
    if (runLen >= 2) vis[72 + d] = 1;
  }
  // 3. Fibonacci octave-band energy profile (96..191: 4 bands per coordinate)
  const q1 = (marginRef >> 2) || 1;
  const q2 = (marginRef >> 1) || 2;
  const q3 = marginRef || 4;
  for (let d = 0; d < 24; d++) {
    const mag = Math.abs(shot24[d]);
    const band = mag >= q3 ? 3 : mag >= q2 ? 2 : mag >= q1 ? 1 : 0;
    vis[96 + d * 4 + band] = 1;
  }
  return vis;
}

/**
 * Pure-Integer Astrolarge Dirty Dorf Backprop Layer (`GoldenDirtyDorfLayer`).
 *
 * Stores ONE continuous astrolarge Dirty Dorf tape `W` of length:
 *   `tapeLength = (outDims - 1) * stride + inputDim`
 *
 * Forward pass convolves the static input kernel `K_X` directly over `W`
 * (zero padding eliminated) to shoot `X` into 24-D Golay dimensional zones.
 *
 * Backward pass reshapes participating Dirty Dorf cells via exact subduction
 * (`G_n -> [n-2, n-1]`), derivative index shifting (`r -> r ± k`), and
 * superduction (`[n-2, n-1] -> G_n`) — zero floats, zero softmax.
 */
export class GoldenDirtyDorfLayer {
  /**
   * @param {object} [opts]
   * @param {number} [opts.inputDim=1568] - Static kernel size (784 pixels or 1568 pixel+curvature)
   * @param {number} [opts.outDims=24] - Dimensional zone coordinates (24 = Extended Binary Golay)
   * @param {number} [opts.stride=1568] - Convolution stride over the astrolarge Dirty Dorf tape
   * @param {number} [opts.numClasses=10] - Number of prescribed Golay target zones
   * @param {number} [opts.marginOrd=13] - Target zone Fibonacci margin F_{marginOrd} (F_13 = 233)
   */
  constructor({
    inputDim = 1568,
    outDims = 24,
    stride = 1568,
    numClasses = 10,
    marginOrd = 13
  } = {}) {
    this.inputDim = inputDim | 0;
    this.outDims = outDims | 0;
    this.stride = stride | 0;
    this.numClasses = numClasses | 0;
    this.marginOrd = marginOrd | 0;
    this.targetMargin = FIB_I32[this.marginOrd];

    // Single continuous Astrolarge Dirty Dorf tape (NO zero padding of inputs!)
    this.tapeLength = ((this.outDims - 1) * this.stride + this.inputDim) | 0;
    this.signs = new Int8Array(this.tapeLength);
    this.ords = new Uint8Array(this.tapeLength * DIRTY_SLOTS);

    // Per-dimension Dirty Dorf bias cells (24 cells)
    this.biasSigns = new Int8Array(this.outDims);
    this.biasOrds = new Uint8Array(this.outDims * DIRTY_SLOTS);

    // Prescribed 24-bit Extended Binary Golay (24, 12, d=8) target dimensional zones
    this.codebook = createGolayClassCodebook(this.numClasses);

    // Telemetry counters for Matrix Grammar operations
    this.stats = {
      seedOps: 0,
      upShiftOps: 0,
      downShiftOps: 0,
      subductOps: 0,
      superductOps: 0,
      dirtyInsertOps: 0
    };
  }

  /**
   * Forward pass: slides the static input kernel `activeIndices` across the
   * astrolarge Dirty Dorf tape `W` at stride `this.stride`, returning the
   * 24-D Golden shot vector `Int32Array(outDims)`.
   */
  forward(activeIndices) {
    const out = new Int32Array(this.outDims);
    const signs = this.signs;
    const ords = this.ords;
    const stride = this.stride;
    const nAct = activeIndices.length;

    for (let d = 0; d < this.outDims; d++) {
      let acc = evalDirtyCell(this.biasSigns, this.biasOrds, d);
      const base = d * stride;
      for (let i = 0; i < nAct; i++) {
        const cellIdx = base + activeIndices[i];
        const s = signs[cellIdx];
        if (s === 0) continue;
        const off = cellIdx * DIRTY_SLOTS;
        let v = 0;
        const r0 = ords[off];
        if (r0 >= 2) v += FIB_I32[r0];
        const r1 = ords[off + 1];
        if (r1 >= 2) v += FIB_I32[r1];
        const r2 = ords[off + 2];
        if (r2 >= 2) v += FIB_I32[r2];
        const r3 = ords[off + 3];
        if (r3 >= 2) v += FIB_I32[r3];
        acc += s < 0 ? -v : v;
      }
      out[d] = acc;
    }
    return out;
  }

  /**
   * Backward pass: reshapes participating Dirty Dorf cells along the tape via
   * Golden-factor derivative shifts & subduction/superduction whenever the
   * shot vector misses the prescribed Golay dimensional zone `Z_c`.
   *
   * Returns `{ missedDims, totalZoneDeficit }`.
   */
  backward(activeIndices, shot24, classId, { stepCapOrd = 4 } = {}) {
    const targetBits = this.codebook.encodeClass(classId);
    const margin = this.targetMargin;
    const stride = this.stride;
    const nAct = activeIndices.length;
    const denom = Math.max(1, nAct);

    let missedDims = 0;
    let totalZoneDeficit = 0;

    for (let d = 0; d < this.outDims; d++) {
      const dir = targetBits[d] === 1 ? 1 : -1;
      const signedScore = dir * shot24[d];
      if (signedScore >= margin) continue; // Already cleanly inside dimensional zone!

      missedDims++;
      const deficit = margin - signedScore;
      totalZoneDeficit += deficit;

      // Choose pure-integer Fibonacci derivative shift order from per-tap deficit
      const perTap = Math.max(1, (deficit / denom) | 0);
      const stepOrd = Math.min(stepCapOrd, Math.max(2, fibOrdinalFloor(perTap)));

      // Reshape bias cell
      reshapeDirtyCell(this.biasSigns, this.biasOrds, d, dir, Math.min(stepCapOrd + 1, stepOrd + 1), this.stats);

      // Reshape participating Dirty Dorf weight cells covered by the static input kernel
      const base = d * stride;
      for (let i = 0; i < nAct; i++) {
        reshapeDirtyCell(this.signs, this.ords, base + activeIndices[i], dir, stepOrd, this.stats);
      }
    }

    return { missedDims, totalZoneDeficit };
  }

  /**
   * Classifies a 24-D shot vector strictly by its dimensional zone & Golay
   * `(24, 12, d=8)` pattern verification (zero softmax!).
   *
   * Also supports margin-weighted Hamming tie-breaking when >3 bits flip.
   */
  classifyZone(shot24) {
    const bits24 = new Uint8Array(24);
    for (let d = 0; d < 24; d++) {
      bits24[d] = shot24[d] >= 0 ? 1 : 0;
    }

    // 1. Exact algebraic Golay (24, 12, d=8) syndrome verification
    const golay = this.codebook.decodeBits(bits24);
    if (golay.ok && golay.classId >= 0) {
      return {
        classId: golay.classId,
        status: golay.status, // 'EXACT' or 'CORRECTED'
        errorsCorrected: golay.errorsCorrected,
        bits24
      };
    }

    // 2. Fallback: nearest dimensional zone by integer margin alignment (still zero softmax / zero floats)
    const rxWord = bitsToGolayWord(bits24);
    let bestClass = 0;
    let bestScore = -2147483648;
    let bestHamming = 24;

    for (let c = 0; c < this.numClasses; c++) {
      const cBits = this.codebook.encodeClass(c);
      let align = 0;
      for (let d = 0; d < 24; d++) {
        align += cBits[d] === 1 ? shot24[d] : -shot24[d];
      }
      if (align > bestScore) {
        bestScore = align;
        bestClass = c;
        bestHamming = popcount32(rxWord ^ this.codebook.classWords[c]);
      }
    }

    return {
      classId: bestClass,
      status: 'NEAREST_ZONE',
      errorsCorrected: bestHamming,
      bits24
    };
  }

  /**
   * Measures Dirty Dorf density statistics across the astrolarge weight tape,
   * comparing active dirty consecutive/duplicate cells vs canonical Zeckendorf.
   */
  inspectTapeDensity() {
    let activeCells = 0;
    let dirtyConsecutiveCells = 0;
    let totalFactors = 0;
    let maxOrdSeen = 0;

    for (let c = 0; c < this.tapeLength; c++) {
      if (this.signs[c] === 0) continue;
      activeCells++;
      const off = c * DIRTY_SLOTS;
      const leaves = [];
      for (let j = 0; j < DIRTY_SLOTS; j++) {
        const r = this.ords[off + j];
        if (r >= 2) {
          leaves.push(r);
          totalFactors++;
          if (r > maxOrdSeen) maxOrdSeen = r;
        }
      }
      leaves.sort((a, b) => a - b);
      for (let j = 1; j < leaves.length; j++) {
        if (leaves[j] === leaves[j - 1] || leaves[j] === leaves[j - 1] + 1) {
          dirtyConsecutiveCells++;
          break;
        }
      }
    }

    return {
      tapeLength: this.tapeLength,
      activeCells,
      dirtyConsecutiveCells,
      dirtyFractionPct: activeCells > 0 ? Number(((dirtyConsecutiveCells * 100) / activeCells).toFixed(1)) : 0,
      avgFactorsPerActiveCell: activeCells > 0 ? Number((totalFactors / activeCells).toFixed(2)) : 0,
      maxOrdSeen
    };
  }
}

/**
 * Trains a 1-shot `GoldenBoltzmann` associative memory directly on the Dirty
 * Dorf Run-Length & Octave codes produced by `GoldenDirtyDorfLayer` (appended
 * with 24-bit Golay open state space for zero-backprop associative readout).
 */
export function trainDorfCodeBoltzmannBrain(layer, trainSamples, { hiddenPerClass = 64 } = {}) {
  const CODE_LEN = 192;
  const TOTAL_VIS = CODE_LEN + 24;
  const numClasses = layer.numClasses;
  const totalHidden = numClasses * hiddenPerClass;

  // Build one unified deconflicted associative matrix over the 192-bit Dorf codes + 24-bit Golay open space
  const bm = new GoldenBoltzmann(TOTAL_VIS, totalHidden, {
    seed: 137,
    resonantModes: FIB_I32[5], // F_5 = 5
    zeroInit: true
  });

  const W = bm.weights;
  const classCounts = new Int32Array(numClasses);

  // Coalesce per-class Dirty Dorf run-length prototypes directly into disjoint class columns
  for (let i = 0; i < trainSamples.length; i++) {
    const { activeIndices, label } = trainSamples[i];
    const shot24 = layer.forward(activeIndices);
    const code192 = encodeDorfRunLengthCode(shot24, layer.targetMargin);
    const golay24 = layer.codebook.encodeClass(label);

    const slot = classCounts[label] % hiddenPerClass;
    classCounts[label]++;
    const hCol = label * hiddenPerClass + slot;

    // Pure-integer conserved excitation imprint (+F_9 = +34 on active bits, -F_4 = -3 on inactive)
    for (let v = 0; v < CODE_LEN; v++) {
      W[v * totalHidden + hCol] += code192[v] ? FIB_I32[9] : -FIB_I32[4];
    }
    for (let g = 0; g < 24; g++) {
      W[(CODE_LEN + g) * totalHidden + hCol] += golay24[g] ? FIB_I32[11] : -FIB_I32[11];
    }
  }

  return {
    bm,
    codeLen: CODE_LEN,
    totalVis: TOTAL_VIS,
    totalHidden,
    infer(activeIndices) {
      const shot24 = layer.forward(activeIndices);
      const code192 = encodeDorfRunLengthCode(shot24, layer.targetMargin);

      // Forward projection from 192-bit Dorf Run-Length Code into hidden columns (24 Golay slots left open = 0)
      const hScores = new Int32Array(totalHidden);
      for (let h = 0; h < totalHidden; h++) {
        let acc = 0;
        for (let v = 0; v < CODE_LEN; v++) {
          if (code192[v]) acc += W[v * totalHidden + h];
        }
        hScores[h] = acc;
      }

      // Top-K Zeckendorf lateral-inhibited chord selection (h_j * h_{j+1} = 0)
      const chosen = [];
      const blocked = new Uint8Array(totalHidden);
      for (let k = 0; k < 8; k++) {
        let bestH = -1;
        let bestS = 0;
        for (let h = 0; h < totalHidden; h++) {
          if (!blocked[h] && hScores[h] > bestS) {
            bestS = hScores[h];
            bestH = h;
          }
        }
        if (bestH < 0) break;
        chosen.push({ h: bestH, score: bestS });
        blocked[bestH] = 1;
        if (bestH > 0) blocked[bestH - 1] = 1;
        if (bestH + 1 < totalHidden) blocked[bestH + 1] = 1;
      }

      // Backward projection into the 24 appended open Golay slots
      const golayVotes = new Int32Array(24);
      for (let i = 0; i < chosen.length; i++) {
        const { h, score } = chosen[i];
        const weight = Math.max(1, score >> 8);
        for (let g = 0; g < 24; g++) {
          golayVotes[g] += W[(CODE_LEN + g) * totalHidden + h] * weight;
        }
      }

      return layer.classifyZone(golayVotes);
    }
  };
}

/**
 * 2-Layer Pure-Integer Dirty Dorf Neural Network (`GoldenDirtyDorfMLP`):
 *   `Static Input Kernel (1568) -> Dirty Dorf Tape 1 (H = 144 = F_12) -> Pure-Int ReLU -> Dirty Dorf Tape 2 (24 Golay Zones)`
 *
 * - Both layers store weights exclusively as dense 4-slot Matrix-Grammar Dirty
 *   Dorf cells (`G_n -> [n-2, n-1]` trees), initialized via deterministic
 *   Golden Weyl PRNG (`0x9E3779B9`) for zero-float symmetry breaking.
 * - Backward pass propagates exact integer zone residuals through Layer 2 back
 *   to Layer 1 via the ReLU chain rule, reshaping BOTH tapes strictly with
 *   subduction, derivative shifting, and superduction (zero floats, zero softmax).
 */
export class GoldenDirtyDorfMLP {
  /**
   * @param {object} [opts]
   * @param {number} [opts.inputDim=1568] - Input kernel size (784 pixels or 1568 pixel+curvature)
   * @param {number} [opts.hiddenDim=144] - Hidden Dirty Dorf units (default F_12 = 144)
   * @param {number} [opts.outDims=24] - Prescribed Extended Binary Golay dimensional zones
   * @param {number} [opts.numClasses=10] - Number of digit classes
   * @param {number} [opts.marginOrd=16] - Target Golay zone margin F_{marginOrd} (F_16 = 987)
   * @param {number} [opts.seed=2026] - Integer Weyl initialization seed
   */
  constructor({
    inputDim = 1568,
    hiddenDim = 144,
    outDims = 24,
    numClasses = 10,
    marginOrd = 16,
    seed = 2026
  } = {}) {
    this.inputDim = inputDim | 0;
    this.hiddenDim = hiddenDim | 0;
    this.outDims = outDims | 0;
    this.numClasses = numClasses | 0;
    this.marginOrd = marginOrd | 0;
    this.targetMargin = FIB_I32[this.marginOrd];
    this.codebook = createGolayClassCodebook(this.numClasses);

    // Layer 1: Astrolarge Dirty Dorf Tape 1 (hiddenDim x inputDim)
    this.tape1Len = (this.hiddenDim * this.inputDim) | 0;
    this.w1Signs = new Int8Array(this.tape1Len);
    this.w1Ords = new Uint8Array(this.tape1Len * DIRTY_SLOTS);
    this.b1Signs = new Int8Array(this.hiddenDim);
    this.b1Ords = new Uint8Array(this.hiddenDim * DIRTY_SLOTS);

    // Layer 2: Astrolarge Dirty Dorf Tape 2 (outDims x hiddenDim)
    this.tape2Len = (this.outDims * this.hiddenDim) | 0;
    this.w2Signs = new Int8Array(this.tape2Len);
    this.w2Ords = new Uint8Array(this.tape2Len * DIRTY_SLOTS);
    this.b2Signs = new Int8Array(this.outDims);
    this.b2Ords = new Uint8Array(this.outDims * DIRTY_SLOTS);

    // Cached integer numeric shadow for fast O(1) dot products (kept 100% synced with Dirty Dorf cells!)
    this.w1Val = new Int32Array(this.tape1Len);
    this.b1Val = new Int32Array(this.hiddenDim);
    this.w2Val = new Int32Array(this.tape2Len);
    this.b2Val = new Int32Array(this.outDims);

    this.stats = {
      seedOps: 0,
      upShiftOps: 0,
      downShiftOps: 0,
      subductOps: 0,
      superductOps: 0,
      dirtyInsertOps: 0
    };

    this._initWeylDirtyTapes(seed | 0);
  }

  _initWeylDirtyTapes(seed) {
    let state = seed || 1;
    const nextU32 = () => {
      state = (state + 0x9E3779B9) | 0;
      let z = state;
      z = Math.imul(z ^ (z >>> 16), 0x85ebca6b);
      z = Math.imul(z ^ (z >>> 13), 0xc2b2ae35);
      return (z ^ (z >>> 16)) >>> 0;
    };

    // Layer 1 sparse balanced Golden Weyl init (~25% active at ±F_3 = ±2 / ±F_2 = ±1)
    for (let i = 0; i < this.tape1Len; i++) {
      const r = nextU32() & 15;
      if (r === 0) {
        this.w1Signs[i] = 1; this.w1Ords[i * DIRTY_SLOTS] = 3; this.w1Val[i] = 2;
      } else if (r === 1) {
        this.w1Signs[i] = -1; this.w1Ords[i * DIRTY_SLOTS] = 3; this.w1Val[i] = -2;
      } else if (r === 2) {
        this.w1Signs[i] = 1; this.w1Ords[i * DIRTY_SLOTS] = 2; this.w1Val[i] = 1;
      } else if (r === 3) {
        this.w1Signs[i] = -1; this.w1Ords[i * DIRTY_SLOTS] = 2; this.w1Val[i] = -1;
      }
    }

    // Layer 2 balanced Golden Weyl init (~50% active at ±F_4 = ±3 / ±F_3 = ±2)
    for (let i = 0; i < this.tape2Len; i++) {
      const r = nextU32() & 7;
      if (r === 0) {
        this.w2Signs[i] = 1; this.w2Ords[i * DIRTY_SLOTS] = 4; this.w2Val[i] = 3;
      } else if (r === 1) {
        this.w2Signs[i] = -1; this.w2Ords[i * DIRTY_SLOTS] = 4; this.w2Val[i] = -3;
      } else if (r === 2) {
        this.w2Signs[i] = 1; this.w2Ords[i * DIRTY_SLOTS] = 3; this.w2Val[i] = 2;
      } else if (r === 3) {
        this.w2Signs[i] = -1; this.w2Ords[i * DIRTY_SLOTS] = 3; this.w2Val[i] = -2;
      }
    }
  }

  /**
   * Forward pass:
   *   1. Slide static input kernel `activeIndices` across Dirty Dorf Tape 1 -> hidden pre-activations `z1`
   *   2. Pure-integer density-normalized ReLU: `hAct[h] = z1[h] > 0 ? ((z1[h] * 16) / actNorm) : 0`
   *   3. Project active hidden units across Dirty Dorf Tape 2 -> 24-D Golay shot `shot24`
   */
  forward(activeIndices) {
    const H = this.hiddenDim;
    const D = this.outDims;
    const inDim = this.inputDim;
    const nAct = activeIndices.length;
    // Normalize hidden scale by active kernel density so 784 raw px and 1568 curvature stay in identical range
    const actNorm = Math.max(64, nAct);

    const z1 = new Int32Array(H);
    const hAct = new Int32Array(H);
    const w1Val = this.w1Val;
    const b1Val = this.b1Val;

    for (let h = 0; h < H; h++) {
      let acc = b1Val[h];
      const base = h * inDim;
      for (let i = 0; i < nAct; i++) {
        acc += w1Val[base + activeIndices[i]];
      }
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

  /**
   * Pure-integer Fibonacci Mini-Batch Dirty Dorf Backprop with Exact Euclidean
   * Quotient-Remainder Gradient Accumulation (`remW1`, `remW2`):
   *   - Sub-quantum integer gradients accumulate cleanly across batches without
   *     dropping signal; opposing noise cancels in exact `Int32` arithmetic.
   *   - Whenever `|rem| >= gradDiv`, the quotient `q = trunc(rem / gradDiv)`
   *     reshapes the Dirty Dorf cell via subduction (`G_n -> [n-2, n-1]`),
   *     derivative shifting (`r -> r ± 1`), and superduction (`[n-2, n-1] -> G_n`).
   */
  trainBatch(batchSamples, {
    stepCap2 = 4,
    stepCap1 = 3,
    gradDiv2 = 256,
    gradDiv1 = 512
  } = {}) {
    const H = this.hiddenDim;
    const D = this.outDims;
    const inDim = this.inputDim;
    const margin = this.targetMargin;
    const w2Val = this.w2Val;

    if (!this._remW1 || this._remW1.length !== this.tape1Len) {
      this._remW1 = new Int32Array(this.tape1Len);
      this._remB1 = new Int32Array(H);
      this._remW2 = new Int32Array(this.tape2Len);
      this._remB2 = new Int32Array(D);
      this._touchedW1 = new Uint8Array(this.tape1Len);
    }

    const remW1 = this._remW1;
    const remB1 = this._remB1;
    const remW2 = this._remW2;
    const remB2 = this._remB2;
    const touchedW1 = this._touchedW1;
    const gH = new Int32Array(H);

    let batchMissed = 0;
    let batchCorrect = 0;
    const touchedIndices = [];

    for (let s = 0; s < batchSamples.length; s++) {
      const { activeIndices, label } = batchSamples[s];
      const fwd = this.forward(activeIndices);
      const { z1, hAct, shot24 } = fwd;

      const pred = this.classifyZone(shot24);
      if (pred.classId === label) batchCorrect++;

      const targetBits = this.codebook.encodeClass(label);
      gH.fill(0);
      let sampleMissed = 0;

      for (let d = 0; d < D; d++) {
        const dir = targetBits[d] === 1 ? 1 : -1;
        const signedScore = dir * shot24[d];
        if (signedScore >= margin) continue;
        sampleMissed++;

        const def = Math.min(margin * 2, margin - signedScore);
        // Scale output residual cleanly into Int32 range (~1..64)
        const err = dir * Math.max(1, def >> 5);
        remB2[d] += err;

        const base2 = d * H;
        for (let h = 0; h < H; h++) {
          const ah = hAct[h];
          if (ah > 0) {
            remW2[base2 + h] += err * ah;
          }
          if (z1[h] > 0) {
            gH[h] += err * w2Val[base2 + h];
          }
        }
      }

      if (sampleMissed === 0) continue;
      batchMissed += sampleMissed;

      const nAct = activeIndices.length;
      const actNorm = Math.max(64, nAct);
      for (let h = 0; h < H; h++) {
        const gh = gH[h];
        if (gh === 0) continue;
        // Exact chain-rule scaling matching forward `(z1 << 4) / actNorm`
        const ghScaled = ((gh << 4) / actNorm) | 0;
        if (ghScaled === 0) continue;
        remB1[h] += ghScaled;
        const base1 = h * inDim;
        for (let i = 0; i < nAct; i++) {
          const idx1 = base1 + activeIndices[i];
          remW1[idx1] += ghScaled;
          if (!touchedW1[idx1]) {
            touchedW1[idx1] = 1;
            touchedIndices.push(idx1);
          }
        }
      }
    }

    if (batchMissed === 0) {
      return { batchMissed: 0, batchCorrect };
    }

    // Apply Euclidean quotient-remainder Dirty Dorf reshaping to Layer 2 (W2, b2)
    const b2Div = Math.max(4, gradDiv2 >> 5);
    for (let d = 0; d < D; d++) {
      const q = (remB2[d] / b2Div) | 0;
      if (q !== 0) {
        remB2[d] -= q * b2Div;
        const ordB = Math.min(stepCap2 + 1, Math.max(2, fibOrdinalFloor(Math.abs(q))));
        reshapeDirtyCell(this.b2Signs, this.b2Ords, d, q > 0 ? 1 : -1, ordB, this.stats);
        this.b2Val[d] = evalDirtyCell(this.b2Signs, this.b2Ords, d);
      }
    }
    for (let idx2 = 0; idx2 < this.tape2Len; idx2++) {
      const q = (remW2[idx2] / gradDiv2) | 0;
      if (q !== 0) {
        remW2[idx2] -= q * gradDiv2;
        const ord2 = Math.min(stepCap2, Math.max(2, fibOrdinalFloor(Math.abs(q))));
        reshapeDirtyCell(this.w2Signs, this.w2Ords, idx2, q > 0 ? 1 : -1, ord2, this.stats);
        this.w2Val[idx2] = evalDirtyCell(this.w2Signs, this.w2Ords, idx2);
      }
    }

    // Apply Euclidean quotient-remainder Dirty Dorf reshaping to Layer 1 (W1, b1)
    for (let h = 0; h < H; h++) {
      const q = (remB1[h] / gradDiv1) | 0;
      if (q !== 0) {
        remB1[h] -= q * gradDiv1;
        const ordB = Math.min(stepCap1, Math.max(2, fibOrdinalFloor(Math.abs(q))));
        reshapeDirtyCell(this.b1Signs, this.b1Ords, h, q > 0 ? 1 : -1, ordB, this.stats);
        this.b1Val[h] = evalDirtyCell(this.b1Signs, this.b1Ords, h);
      }
    }
    for (let t = 0; t < touchedIndices.length; t++) {
      const idx1 = touchedIndices[t];
      touchedW1[idx1] = 0;
      const q = (remW1[idx1] / gradDiv1) | 0;
      if (q !== 0) {
        remW1[idx1] -= q * gradDiv1;
        const ord1 = Math.min(stepCap1, Math.max(2, fibOrdinalFloor(Math.abs(q))));
        reshapeDirtyCell(this.w1Signs, this.w1Ords, idx1, q > 0 ? 1 : -1, ord1, this.stats);
        this.w1Val[idx1] = evalDirtyCell(this.w1Signs, this.w1Ords, idx1);
      }
    }

    return { batchMissed, batchCorrect };
  }

  /**
   * Classifies a 24-D shot vector via prescribed Golay (24, 12, d=8) dimensional zones (zero softmax).
   */
  classifyZone(shot24) {
    const bits24 = new Uint8Array(24);
    for (let d = 0; d < 24; d++) {
      bits24[d] = shot24[d] >= 0 ? 1 : 0;
    }

    const golay = this.codebook.decodeBits(bits24);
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
    for (let c = 0; c < this.numClasses; c++) {
      const cBits = this.codebook.encodeClass(c);
      let align = 0;
      for (let d = 0; d < 24; d++) {
        align += cBits[d] === 1 ? shot24[d] : -shot24[d];
      }
      if (align > bestScore) {
        bestScore = align;
        bestClass = c;
        bestHamming = popcount32(rxWord ^ this.codebook.classWords[c]);
      }
    }

    return {
      classId: bestClass,
      status: 'NEAREST_ZONE',
      errorsCorrected: bestHamming,
      bits24
    };
  }

  /**
   * Verifies that cached integer shadows match exact `evalDirtyCell` sums across
   * both tapes and reports Dirty Dorf cell density statistics.
   */
  verifyAndInspect() {
    let l1Active = 0;
    let l1Dirty = 0;
    let l2Active = 0;
    let l2Dirty = 0;

    for (let i = 0; i < this.tape1Len; i++) {
      const exact = evalDirtyCell(this.w1Signs, this.w1Ords, i);
      if (exact !== this.w1Val[i]) {
        throw new Error(`Layer 1 shadow drift at cell ${i}: ${exact} !== ${this.w1Val[i]}`);
      }
      if (this.w1Signs[i] !== 0) {
        l1Active++;
        const off = i * DIRTY_SLOTS;
        const a = [this.w1Ords[off], this.w1Ords[off + 1], this.w1Ords[off + 2], this.w1Ords[off + 3]]
          .filter((v) => v >= 2)
          .sort((x, y) => x - y);
        for (let j = 1; j < a.length; j++) {
          if (a[j] === a[j - 1] || a[j] === a[j - 1] + 1) { l1Dirty++; break; }
        }
      }
    }

    for (let i = 0; i < this.tape2Len; i++) {
      const exact = evalDirtyCell(this.w2Signs, this.w2Ords, i);
      if (exact !== this.w2Val[i]) {
        throw new Error(`Layer 2 shadow drift at cell ${i}: ${exact} !== ${this.w2Val[i]}`);
      }
      if (this.w2Signs[i] !== 0) {
        l2Active++;
        const off = i * DIRTY_SLOTS;
        const a = [this.w2Ords[off], this.w2Ords[off + 1], this.w2Ords[off + 2], this.w2Ords[off + 3]]
          .filter((v) => v >= 2)
          .sort((x, y) => x - y);
        for (let j = 1; j < a.length; j++) {
          if (a[j] === a[j - 1] || a[j] === a[j - 1] + 1) { l2Dirty++; break; }
        }
      }
    }

    return {
      totalCells: this.tape1Len + this.tape2Len,
      l1Active,
      l1DirtyPct: l1Active ? Number(((l1Dirty * 100) / l1Active).toFixed(1)) : 0,
      l2Active,
      l2DirtyPct: l2Active ? Number(((l2Dirty * 100) / l2Active).toFixed(1)) : 0
    };
  }
}

// Signed symmetric Fibonacci spline knots for Q, K, V KAN activations:
// [-256, -F_12 (-144), -F_11 (-89), -F_9 (-34), 0, +F_9 (+34), +F_11 (+89), +F_12 (+144), +256]
export const KAN_QKV_KNOTS_X = new Int32Array([-256, -144, -89, -34, 0, 34, 89, 144, 256]);
const NUM_KAN_KNOTS = 9;

/**
 * Pure-Integer 2-Layer Dirty Dorf Network with Learnable Golden-KAN Splines on Q, K, V
 * (`GoldenKanQKVDirtyDorfNet`):
 *
 *   Input Kernel (784 or 1568)
 *     -> Dirty Dorf Tape 1 -> Reshape into T tokens x C channels (H = T * C)
 *     -> Distinct Learnable 1D Golden-KAN Splines on the SAME input X:
 *          Q_{t,c} = Phi_{Q,c}(X_{t,c})
 *          K_{t,c} = Phi_{K,c}(X_{t,c})
 *          V_{t,c} = Phi_{V,c}(X_{t,c})
 *     -> Pure-Integer Asymmetric Self-Attention:
 *          H_{a,c} = ReLU(X_{a,c}) + sum_b A_{a,b} * V_{b,c}   (zero floats, zero softmax)
 *     -> Dirty Dorf Tape 2 -> 24-D Prescribed Golay (24, 12, d=8) Dimensional Zones
 *
 * Every parameter — Tape 1 weights, Tape 2 weights, AND all 3 * C * 9 KAN spline knots
 * for Phi_Q, Phi_K, Phi_V — is stored as a Matrix-Grammar Dirty Dorf cell reshaped via
 * exact subduction (`G_n -> [n-2, n-1]`), derivative shifting (`r -> r ± 1`), and
 * superduction (`[n-2, n-1] -> G_n`) using Euclidean quotient-remainder accumulation.
 */
export class GoldenKanQKVDirtyDorfNet {
  /**
   * @param {object} [opts]
   * @param {number} [opts.inputDim=1568] - Static input kernel dimension
   * @param {number} [opts.numTokens=12] - Number of latent tokens T (T * C = hiddenDim)
   * @param {number} [opts.tokenChannels=12] - Channels per token C (default 12x12 = 144 = F_12)
   * @param {number} [opts.outDims=24] - Prescribed Extended Binary Golay dimensional zones
   * @param {number} [opts.numClasses=10] - Number of digit classes
   * @param {number} [opts.marginOrd=16] - Target Golay zone margin F_{marginOrd} (F_16 = 987)
   * @param {boolean} [opts.enableKanQkv=true] - Ablation toggle (false = plain ReLU 2-layer baseline)
   * @param {number} [opts.seed=2026] - Integer Weyl initialization seed
   */
  constructor({
    inputDim = 1568,
    numTokens = 12,
    tokenChannels = 12,
    outDims = 24,
    numClasses = 10,
    marginOrd = 16,
    enableKanQkv = true,
    spatialPatches = false,
    seed = 2026
  } = {}) {
    this.inputDim = inputDim | 0;
    this.numTokens = numTokens | 0;
    this.tokenChannels = tokenChannels | 0;
    this.hiddenDim = (this.numTokens * this.tokenChannels) | 0;
    this.outDims = outDims | 0;
    this.numClasses = numClasses | 0;
    this.marginOrd = marginOrd | 0;
    this.targetMargin = FIB_I32[this.marginOrd];
    this.enableKanQkv = Boolean(enableKanQkv);
    this.spatialPatches = spatialPatches;
    this.codebook = createGolayClassCodebook(this.numClasses);

    // Optional spatial patch mask:
    //   true     -> all tokens mapped to local overlapping 2D spatial patches
    //   'hybrid' -> first 16 tokens are 4x4 local spatial patches; remaining tokens are global register tokens
    this.patchMask = this.spatialPatches ? this._buildSpatialPatchMask() : null;

    // Layer 1: Astrolarge Dirty Dorf Tape 1 (hiddenDim x inputDim)
    this.tape1Len = (this.hiddenDim * this.inputDim) | 0;
    this.w1Signs = new Int8Array(this.tape1Len);
    this.w1Ords = new Uint8Array(this.tape1Len * DIRTY_SLOTS);
    this.b1Signs = new Int8Array(this.hiddenDim);
    this.b1Ords = new Uint8Array(this.hiddenDim * DIRTY_SLOTS);
    this.w1Val = new Int32Array(this.tape1Len);
    this.b1Val = new Int32Array(this.hiddenDim);

    // KAN Spline Q, K, V knots (3 roles x C channels x 9 Fibonacci knots) stored as Dirty Dorf cells!
    this.kanKnotCount = (3 * this.tokenChannels * NUM_KAN_KNOTS) | 0;
    this.kanSigns = new Int8Array(this.kanKnotCount);
    this.kanOrds = new Uint8Array(this.kanKnotCount * DIRTY_SLOTS);
    this.kanVal = new Int32Array(this.kanKnotCount);

    // Layer 2: Astrolarge Dirty Dorf Tape 2 (outDims x hiddenDim)
    this.tape2Len = (this.outDims * this.hiddenDim) | 0;
    this.w2Signs = new Int8Array(this.tape2Len);
    this.w2Ords = new Uint8Array(this.tape2Len * DIRTY_SLOTS);
    this.b2Signs = new Int8Array(this.outDims);
    this.b2Ords = new Uint8Array(this.outDims * DIRTY_SLOTS);
    this.w2Val = new Int32Array(this.tape2Len);
    this.b2Val = new Int32Array(this.outDims);

    this.stats = {
      seedOps: 0,
      upShiftOps: 0,
      downShiftOps: 0,
      subductOps: 0,
      superductOps: 0,
      dirtyInsertOps: 0,
      kanKnotReshapes: 0
    };

    this._initWeightsAndSplines(seed | 0);
  }

  _buildSpatialPatchMask() {
    const T = this.numTokens;
    const isHybrid = this.spatialPatches === 'hybrid';
    const numSpatial = isHybrid ? Math.min(16, T) : T;
    const gridG = Math.max(1, Math.round(Math.sqrt(numSpatial)));
    const mask = new Uint8Array(T * this.inputDim);
    for (let t = 0; t < T; t++) {
      const rowOff = t * this.inputDim;
      if (isHybrid && t >= numSpatial) {
        // Global register token sees entire 28x28 image + curvature and attends to all spatial patches
        mask.fill(1, rowOff, rowOff + this.inputDim);
        continue;
      }
      const py = (t / gridG) | 0;
      const px = t % gridG;
      const cx28 = Math.round(((px + 0.5) * 28) / gridG);
      const cy28 = Math.round(((py + 0.5) * 28) / gridG);
      const half28 = 8;

      for (let y = Math.max(0, cy28 - half28); y < Math.min(28, cy28 + half28); y++) {
        for (let x = Math.max(0, cx28 - half28); x < Math.min(28, cx28 + half28); x++) {
          mask[rowOff + y * 28 + x] = 1;
        }
      }
      for (let blk = 784; blk + 784 <= this.inputDim; blk += 784) {
        const cx14 = cx28 >> 1;
        const cy14 = cy28 >> 1;
        const half14 = 4;
        for (let p = 0; p < 4; p++) {
          const pOff = blk + p * 196;
          for (let y = Math.max(0, cy14 - half14); y < Math.min(14, cy14 + half14); y++) {
            for (let x = Math.max(0, cx14 - half14); x < Math.min(14, cx14 + half14); x++) {
              mask[rowOff + pOff + y * 14 + x] = 1;
            }
          }
        }
      }
    }
    return mask;
  }

  _initWeightsAndSplines(seed) {
    let state = seed || 1;
    const nextU32 = () => {
      state = (state + 0x9E3779B9) | 0;
      let z = state;
      z = Math.imul(z ^ (z >>> 16), 0x85ebca6b);
      z = Math.imul(z ^ (z >>> 13), 0xc2b2ae35);
      return (z ^ (z >>> 16)) >>> 0;
    };

    // Layer 1 sparse balanced Weyl Dirty Dorf init (respecting spatialPatch mask if enabled)
    for (let h = 0; h < this.hiddenDim; h++) {
      const tok = (h / this.tokenChannels) | 0;
      const maskOff = tok * this.inputDim;
      const base = h * this.inputDim;
      for (let m = 0; m < this.inputDim; m++) {
        const r = nextU32() & 15;
        if (this.patchMask && !this.patchMask[maskOff + m]) continue;
        const i = base + m;
        if (r === 0) {
          this.w1Signs[i] = 1; this.w1Ords[i * DIRTY_SLOTS] = 3; this.w1Val[i] = 2;
        } else if (r === 1) {
          this.w1Signs[i] = -1; this.w1Ords[i * DIRTY_SLOTS] = 3; this.w1Val[i] = -2;
        } else if (r === 2) {
          this.w1Signs[i] = 1; this.w1Ords[i * DIRTY_SLOTS] = 2; this.w1Val[i] = 1;
        } else if (r === 3) {
          this.w1Signs[i] = -1; this.w1Ords[i * DIRTY_SLOTS] = 2; this.w1Val[i] = -1;
        }
      }
    }

    // Layer 2 balanced Weyl Dirty Dorf init
    for (let i = 0; i < this.tape2Len; i++) {
      const r = nextU32() & 7;
      if (r === 0) {
        this.w2Signs[i] = 1; this.w2Ords[i * DIRTY_SLOTS] = 4; this.w2Val[i] = 3;
      } else if (r === 1) {
        this.w2Signs[i] = -1; this.w2Ords[i * DIRTY_SLOTS] = 4; this.w2Val[i] = -3;
      } else if (r === 2) {
        this.w2Signs[i] = 1; this.w2Ords[i * DIRTY_SLOTS] = 3; this.w2Val[i] = 2;
      } else if (r === 3) {
        this.w2Signs[i] = -1; this.w2Ords[i * DIRTY_SLOTS] = 3; this.w2Val[i] = -2;
      }
    }

    // Initialize Phi_Q, Phi_K, Phi_V with 3 DISTINCT zero-anchored Fibonacci spline curves:
    //   role 0 (Phi_Q): Odd monotonic Golden slope (queries polarity)
    //   role 1 (Phi_K): Asymmetric shifted/harmonic Golden curve (breaks Q=K symmetry)
    //   role 2 (Phi_V): Zero-anchored Golden ReLU-like value curve (silent at x=0)
    const initQ = [-144, -89, -55, -21, 0, 21, 55, 89, 144];
    const initK = [-55, -21, 13, 34, 0, 55, 89, 144, 89];
    const initV = [-13, -8, -3, 0, 0, 21, 55, 89, 144];
    const templates = [initQ, initK, initV];

    for (let role = 0; role < 3; role++) {
      for (let c = 0; c < this.tokenChannels; c++) {
        const flip = ((c & 1) === 1 && role === 1) ? -1 : 1;
        for (let k = 0; k < NUM_KAN_KNOTS; k++) {
          const idx = (role * this.tokenChannels + c) * NUM_KAN_KNOTS + k;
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

  forward(activeIndices) {
    const T = this.numTokens;
    const C = this.tokenChannels;
    const H = this.hiddenDim;
    const D = this.outDims;
    const inDim = this.inputDim;
    const nAct = activeIndices.length;
    const actNorm = this.spatialPatches ? Math.max(24, nAct >> 2) : Math.max(64, nAct);

    const z1 = new Int32Array(H);
    const xTok = new Int32Array(H);
    const hAct = new Int32Array(H);
    const w1Val = this.w1Val;
    const b1Val = this.b1Val;
    const isHybrid = this.spatialPatches === 'hybrid';
    const actNormSpatial = Math.max(24, nAct >> 2);
    const actNormGlobal = Math.max(64, nAct);

    for (let h = 0; h < H; h++) {
      let acc = b1Val[h];
      const base = h * inDim;
      for (let i = 0; i < nAct; i++) {
        acc += w1Val[base + activeIndices[i]];
      }
      z1[h] = acc;
      const tok = (h / C) | 0;
      const normDiv = (this.spatialPatches === true || (isHybrid && tok < 16)) ? actNormSpatial : actNormGlobal;
      const xScaled = ((acc << 4) / normDiv) | 0;
      xTok[h] = xScaled < -256 ? -256 : xScaled > 256 ? 256 : xScaled;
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
        let zSum = 128; // Integer floor denominator prevents noisy division spikes
        for (let b = 0; b < T; b++) {
          const bOff = b * C;
          let dot = 0;
          for (let c = 0; c < C; c++) {
            dot += Q[aOff + c] * K[bOff + c];
          }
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

      // Residual skip + gently scaled asymmetric KAN-QKV attended context (ctx >> 10 = 1/4 residual gain)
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
      for (let h = 0; h < H; h++) {
        hAct[h] = xTok[h] > 0 ? xTok[h] : 0;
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
        if (ah !== 0) acc += ah * w2Val[base + h];
      }
      shot24[d] = acc;
    }

    return { z1, xTok, hAct, Q, K, V, scores, attn, attnSum, shot24 };
  }

  trainBatch(batchSamples, {
    stepCap2 = 4,
    stepCap1 = 3,
    stepCapKan = 2,
    gradDiv2 = 377,
    gradDiv1 = 233,
    gradDivKan = 2584,
    spectralOpt = null
  } = {}) {
    const T = this.numTokens;
    const C = this.tokenChannels;
    const H = this.hiddenDim;
    const D = this.outDims;
    const inDim = this.inputDim;
    const margin = this.targetMargin;
    const w2Val = this.w2Val;
    const patchMask = this.patchMask;
    const isHybrid = this.spatialPatches === 'hybrid';

    if (!this._remW1 || this._remW1.length !== this.tape1Len) {
      this._remW1 = new Int32Array(this.tape1Len);
      this._remB1 = new Int32Array(H);
      this._remW2 = new Int32Array(this.tape2Len);
      this._remB2 = new Int32Array(D);
      this._remKan = new Int32Array(this.kanKnotCount);
      this._touchedW1 = new Uint8Array(this.tape1Len);
      this._touchedIdx = new Int32Array(this.tape1Len);
      this._touchedH = new Uint16Array(this.tape1Len);
    }

    const remW1 = this._remW1;
    const remB1 = this._remB1;
    const remW2 = this._remW2;
    const remB2 = this._remB2;
    const remKan = this._remKan;
    const touchedW1 = this._touchedW1;
    const touchedIdx = this._touchedIdx;
    const touchedH = this._touchedH;

    const gH = new Int32Array(H);
    const gX = new Int32Array(H);
    const gQ = new Int32Array(H);
    const gK = new Int32Array(H);
    const gV = new Int32Array(H);
    const gA = new Int32Array(T * T);
    const gS = new Int32Array(T * T);

    let specG2A = null;
    let specG2B = null;
    let specG1 = null;
    let specKan = null;
    const baseOrd2 = spectralOpt ? fibOrdinalFloor(gradDiv2) : -1;
    const baseOrd1 = spectralOpt ? fibOrdinalFloor(gradDiv1) : -1;
    const baseOrdKan = spectralOpt ? fibOrdinalFloor(gradDivKan) : -1;
    if (spectralOpt) {
      if (!this._specG2A) {
        this._specG2A = new Int32Array(D);
        this._specG2B = new Int32Array(D);
        this._specG1 = new Int32Array(H);
        this._specKan = new Int32Array(3 * C);
      }
      specG2A = this._specG2A;
      specG2B = this._specG2B;
      specG1 = this._specG1;
      specKan = this._specKan;
      specG2A.fill(0);
      specG2B.fill(0);
      specG1.fill(0);
      if (this.enableKanQkv) specKan.fill(0);
    }

    let batchMissed = 0;
    let batchCorrect = 0;
    let touchedCount = 0;

    for (let s = 0; s < batchSamples.length; s++) {
      const { activeIndices, label } = batchSamples[s];
      const sampleWeight = batchSamples[s].weight > 0 ? (batchSamples[s].weight | 0) : 1;
      const fwd = this.forward(activeIndices);
      const { xTok, hAct, Q, K, V, scores, attn, attnSum, shot24 } = fwd;

      const pred = this.classifyZone(shot24);
      if (pred.classId === label) batchCorrect++;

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
          for (let b = 0; b < T; b++) {
            const bOff = b * C;
            const w = attn[a * T + b];
            let dotGV = 0;
            for (let c = 0; c < C; c++) {
              const gh = gH[aOff + c];
              if (w > 0) gV[bOff + c] += (gh * w) >> 10;
              dotGV += gh * V[bOff + c];
            }
            gA[a * T + b] = dotGV >> 10;
          }
        }

        for (let a = 0; a < T; a++) {
          let gBar = 0;
          for (let b = 0; b < T; b++) {
            gBar += (attn[a * T + b] * gA[a * T + b]) >> 8;
          }
          const zSum = attnSum[a];
          for (let b = 0; b < T; b++) {
            if (scores[a * T + b] > 0) {
              const num = (gA[a * T + b] - gBar) << 8;
              let gs = (num / zSum) | 0;
              if (gs > 4096) gs = 4096;
              else if (gs < -4096) gs = -4096;
              gS[a * T + b] = gs;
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

        const roleGrads = [gQ, gK, gV];
        for (let role = 0; role < 3; role++) {
          const gOutArr = roleGrads[role];
          for (let t = 0; t < T; t++) {
            const tOff = t * C;
            for (let c = 0; c < C; c++) {
              const gOut = gOutArr[tOff + c];
              if (gOut === 0) continue;
              const u = xTok[tOff + c];
              const { k, alpha256, span } = this._evalKanSpline(role, c, u);
              const kBase = (role * C + c) * NUM_KAN_KNOTS;

              remKan[kBase + k] += (gOut * (256 - alpha256)) >> 8;
              remKan[kBase + k + 1] += (gOut * alpha256) >> 8;
              if (specKan) specKan[role * C + c] += gOut;

              const dy = this.kanVal[kBase + k + 1] - this.kanVal[kBase + k];
              gX[tOff + c] += ((gOut * dy) / span) | 0;
            }
          }
        }
      }

      const nAct = activeIndices.length;
      const actNormSpatial = Math.max(24, nAct >> 2);
      const actNormGlobal = Math.max(64, nAct);
      for (let h = 0; h < H; h++) {
        const gx = gX[h];
        if (gx === 0) continue;
        const tok = (h / C) | 0;
        const normDiv = (this.spatialPatches === true || (isHybrid && tok < 16)) ? actNormSpatial : actNormGlobal;
        const gxScaled = ((gx << 4) / normDiv) | 0;
        if (gxScaled === 0) continue;
        remB1[h] += gxScaled;
        if (specG1) specG1[h] += gxScaled;
        const maskOff = tok * inDim;
        const base1 = h * inDim;
        for (let i = 0; i < nAct; i++) {
          const m = activeIndices[i];
          if (patchMask && !patchMask[maskOff + m]) continue;
          const idx1 = base1 + m;
          remW1[idx1] += gxScaled;
          if (!touchedW1[idx1]) {
            touchedW1[idx1] = 1;
            touchedIdx[touchedCount] = idx1;
            touchedH[touchedCount] = h;
            touchedCount++;
          }
        }
      }
    }

    if (spectralOpt) {
      spectralOpt.layer2.recordBatch(specG2A, specG2B);
      spectralOpt.layer1.recordBatch(specG1);
      if (this.enableKanQkv && spectralOpt.kan) spectralOpt.kan.recordBatch(specKan);
    }

    if (batchMissed === 0) {
      return { batchMissed: 0, batchCorrect };
    }

    // Reshape Layer 2 Dirty Dorf cells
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

    // Reshape Phi_Q, Phi_K, Phi_V Dirty Dorf KAN Spline knots (keep center knot k=4 anchored at 0)
    if (this.enableKanQkv) {
      for (let ki = 0; ki < this.kanKnotCount; ki++) {
        if ((ki % NUM_KAN_KNOTS) === 4) {
          remKan[ki] = 0;
          continue; // Keep Phi(0) = 0 anchored so silent tokens emit zero noise
        }
        const spIdx = (ki / NUM_KAN_KNOTS) | 0;
        const divK = (spectralOpt && spectralOpt.kan) ? spectralOpt.kan.getDivisor(spIdx, baseOrdKan) : gradDivKan;
        const capK = (spectralOpt && spectralOpt.kan) ? spectralOpt.kan.getStepCap(spIdx, stepCapKan) : stepCapKan;
        const q = (remKan[ki] / divK) | 0;
        if (q !== 0) {
          remKan[ki] -= q * divK;
          const ordK = Math.min(capK, Math.max(2, fibOrdinalFloor(Math.abs(q))));
          reshapeDirtyCell(this.kanSigns, this.kanOrds, ki, q > 0 ? 1 : -1, ordK, this.stats);
          const v = evalDirtyCell(this.kanSigns, this.kanOrds, ki);
          if (v > 256 || v < -256) {
            packDirtyMagnitude(this.kanSigns, this.kanOrds, ki, v > 0 ? 1 : -1, 256);
            this.kanVal[ki] = v > 0 ? 256 : -256;
          } else {
            this.kanVal[ki] = v;
          }
          this.stats.kanKnotReshapes++;
        }
      }
    }

    // Reshape Layer 1 Dirty Dorf cells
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
    for (let t = 0; t < touchedCount; t++) {
      const idx1 = touchedIdx[t];
      touchedW1[idx1] = 0;
      const h = touchedH[t];
      const div1 = spectralOpt ? spectralOpt.layer1.getDivisor(h, baseOrd1) : gradDiv1;
      const cap1 = spectralOpt ? spectralOpt.layer1.getStepCap(h, stepCap1) : stepCap1;
      const q = (remW1[idx1] / div1) | 0;
      if (q !== 0) {
        remW1[idx1] -= q * div1;
        const ord1 = Math.min(cap1, Math.max(2, fibOrdinalFloor(Math.abs(q))));
        reshapeDirtyCell(this.w1Signs, this.w1Ords, idx1, q > 0 ? 1 : -1, ord1, this.stats);
        this.w1Val[idx1] = evalDirtyCell(this.w1Signs, this.w1Ords, idx1);
      }
    }

    return { batchMissed, batchCorrect };
  }

  classifyZone(shot24) {
    const bits24 = new Uint8Array(24);
    for (let d = 0; d < 24; d++) {
      bits24[d] = shot24[d] >= 0 ? 1 : 0;
    }

    const golay = this.codebook.decodeBits(bits24);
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
    for (let c = 0; c < this.numClasses; c++) {
      const cBits = this.codebook.encodeClass(c);
      let align = 0;
      for (let d = 0; d < 24; d++) {
        align += cBits[d] === 1 ? shot24[d] : -shot24[d];
      }
      if (align > bestScore) {
        bestScore = align;
        bestClass = c;
        bestHamming = popcount32(rxWord ^ this.codebook.classWords[c]);
      }
    }

    return {
      classId: bestClass,
      status: 'NEAREST_ZONE',
      errorsCorrected: bestHamming,
      bits24
    };
  }

  /**
   * Returns the learned Dirty Dorf KAN spline knot tables for channel `ch` (Q, K, V)
   * and verifies zero shadow drift across all Dirty Dorf tapes and spline knots.
   */
  inspectSplinesAndVerify(ch = 0) {
    for (let i = 0; i < this.tape1Len; i++) {
      if (evalDirtyCell(this.w1Signs, this.w1Ords, i) !== this.w1Val[i]) {
        throw new Error(`L1 drift at ${i}`);
      }
    }
    for (let i = 0; i < this.tape2Len; i++) {
      if (evalDirtyCell(this.w2Signs, this.w2Ords, i) !== this.w2Val[i]) {
        throw new Error(`L2 drift at ${i}`);
      }
    }
    for (let i = 0; i < this.kanKnotCount; i++) {
      if (evalDirtyCell(this.kanSigns, this.kanOrds, i) !== this.kanVal[i]) {
        throw new Error(`KAN knot drift at ${i}`);
      }
    }

    const getCurve = (role) => {
      const base = (role * this.tokenChannels + ch) * NUM_KAN_KNOTS;
      return Array.from({ length: NUM_KAN_KNOTS }, (_, k) => this.kanVal[base + k]);
    };
    return {
      knotsX: Array.from(KAN_QKV_KNOTS_X),
      phiQ: getCurve(0),
      phiK: getCurve(1),
      phiV: getCurve(2),
      kanKnotReshapes: this.stats.kanKnotReshapes
    };
  }
}

/**
 * Encodes a spatial KAN-QKV hidden state (`hAct`, length H = 256) into a pure-integer
 * 2-octave Fibonacci thermometer binary feature bank (`2 * H = 512` bits) suitable for
 * direct 1-shot Boltzmann imprinting (zero Layer-2 class projection).
 */
export function encodeSpatialKanQkvBits(hAct, {
  lowThresh = FIB_I32[7],   // F_7 = 13 (feature presence)
  highThresh = FIB_I32[10]  // F_10 = 55 (strong spatial resonance)
} = {}) {
  const H = hAct.length;
  const bits = new Uint8Array(H * 2);
  for (let i = 0; i < H; i++) {
    const v = hAct[i];
    if (v >= lowThresh) bits[i] = 1;
    if (v >= highThresh) bits[H + i] = 1;
  }
  return bits;
}

export const TORUS_KAN_KNOTS_X = new Int32Array([-1024, -610, -377, -144, 0, 144, 377, 610, 1024]);
const NUM_TORUS_KNOTS = TORUS_KAN_KNOTS_X.length; // 9

/**
 * Pure-Integer Stage-1 Torus Self-Attention with Learned Dirty-Dorf KAN-Spline Q, K, V
 *
 * Replaces the fixed symmetric `Q = K = V = X` torus geometry in `computeWeightlessSelfAttention`
 * with 12 learned 1D Dirty-Dorf splines (3 roles Q, K, V x 4 torus coordinate channels x 9 knots
 * = 108 Dirty Dorf cells total, zero conv layers at inference):
 *
 *   Q_a[k] = X_a[k] + Phi_{Q,k}(X_a[k])
 *   K_b[k] = X_b[k] + Phi_{K,k}(X_b[k])
 *   V_b[k] = X_b[k] + Phi_{V,k}(X_b[k])
 *   d_G(a, b) = 1/2 * sum_k (Q_a[k] - K_b[k])^2
 *
 * At initialization (`Phi_Q = Phi_K = Phi_V = 0`), `d_G(a, b)` equals `gSelf - X_a . X_b`
 * identically because `||X_a||^2 = 2 * 1024^2` is constant on the torus.
 *
 * During training, a temporary linear Dirty-Dorf Golay probe (`784 -> 24`) supplies
 * exact pure-integer Golay zone gradients back through `(dx, dy) -> attn -> (Q, K, V) -> splines`.
 * At inference for the 1-shot BM alone, the probe is completely discarded and only the
 * 108 learned Dirty-Dorf spline knots run inside `extractCurvature784(img28)`.
 */
export class GoldenTorusKanQKV {
  constructor({
    tau = 40960,
    dim = 28,
    numClasses = 10,
    marginOrd = 15,
    maxQkShift = FIB_I32[12], // F_12 = 144 (~14% of torus radius 1024)
    maxVShift = FIB_I32[13],  // F_13 = 233 (~23% of torus radius 1024)
    seed = 4099
  } = {}) {
    this.tau = tau;
    this.cutoff = Math.imul(tau, 3);
    this.dim = dim;
    this.gridSize = dim * dim;
    this.numClasses = numClasses;
    this.codebook = createGolayClassCodebook(numClasses);
    this.targetMargin = FIB_I32[marginOrd];
    this.maxQkShift = maxQkShift;
    this.maxVShift = maxVShift;

    // 3 roles (0=Q, 1=K, 2=V) x 4 torus channels x 9 knots = 108 Dirty Dorf cells
    this.kanKnotCount = 3 * 4 * NUM_TORUS_KNOTS;
    this.kanSigns = new Int8Array(this.kanKnotCount);
    this.kanOrds = new Uint8Array(this.kanKnotCount * DIRTY_SLOTS);
    this.kanVal = new Int32Array(this.kanKnotCount); // Starts at exact 0 (Q=K=V=X identity)

    // Temporary linear Dirty-Dorf Golay probe (24 x 784) used ONLY during spline training
    this.probeInDim = 784;
    this.outDims = 24;
    this.probeLen = this.outDims * this.probeInDim;
    this.probeSigns = new Int8Array(this.probeLen);
    this.probeOrds = new Uint8Array(this.probeLen * DIRTY_SLOTS);
    this.probeVal = new Int32Array(this.probeLen);

    this.probeBSigns = new Int8Array(this.outDims);
    this.probeBOrds = new Uint8Array(this.outDims * DIRTY_SLOTS);
    this.probeBVal = new Int32Array(this.outDims);

    this.stats = {
      subductions: 0,
      superductions: 0,
      shifts: 0,
      reshapes: 0,
      kanKnotReshapes: 0
    };

    let rng = (seed | 0) || 1;
    const nextU32 = () => {
      rng = (rng + 0x9E3779B9) | 0;
      let z = rng;
      z = Math.imul(z ^ (z >>> 16), 0x85ebca6b);
      z = Math.imul(z ^ (z >>> 13), 0xc2b2ae35);
      return (z ^ (z >>> 16)) >>> 0;
    };

    // Light sparse Dirty-Dorf initialization for the temporary probe
    for (let i = 0; i < this.probeLen; i++) {
      const r = nextU32() & 15;
      if (r === 0) {
        this.probeSigns[i] = 1;
        this.probeOrds[i * DIRTY_SLOTS] = 3;
        this.probeVal[i] = 2;
      } else if (r === 1) {
        this.probeSigns[i] = -1;
        this.probeOrds[i * DIRTY_SLOTS] = 3;
        this.probeVal[i] = -2;
      }
    }

    this._remKan = new Int32Array(this.kanKnotCount);
    this._remProbeW = new Int32Array(this.probeLen);
    this._remProbeB = new Int32Array(this.outDims);
  }

  _evalSpline(role, ch, u) {
    const base = (role * 4 + ch) * NUM_TORUS_KNOTS;
    const clamped = u < -1024 ? -1024 : u > 1024 ? 1024 : u;
    let k = 0;
    while (k < NUM_TORUS_KNOTS - 2 && clamped > TORUS_KAN_KNOTS_X[k + 1]) k++;
    const x0 = TORUS_KAN_KNOTS_X[k];
    const x1 = TORUS_KAN_KNOTS_X[k + 1];
    const span = x1 - x0;
    const alpha256 = (((clamped - x0) << 8) / span) | 0;
    const y0 = this.kanVal[base + k];
    const y1 = this.kanVal[base + k + 1];
    const y = (y0 + (((y1 - y0) * alpha256) >> 8)) | 0;
    return { y, k, alpha256 };
  }

  /**
   * Forward pass over active pixels on the 4D integer torus using learned (Phi_Q, Phi_K, Phi_V).
   */
  forwardTorus(img28) {
    const dim = this.dim;
    const gridSize = this.gridSize;
    const cutoff = this.cutoff;

    const coordsIdx = [];
    for (let i = 0; i < gridSize; i++) {
      if (img28[i] > 0) coordsIdx.push(i);
    }
    const N = coordsIdx.length;
    const dxArr = new Int32Array(N);
    const dyArr = new Int32Array(N);
    const magArr = new Int32Array(N);

    if (N <= 1) {
      return { N, coordsIdx, X: null, Q: null, K: null, V: null, W: null, Z: null, attn: null, dxArr, dyArr, magArr };
    }

    const X = new Int32Array(N * 4);
    const Q = new Int32Array(N * 4);
    const K = new Int32Array(N * 4);
    const V = new Int32Array(N * 4);

    for (let a = 0; a < N; a++) {
      const idx = coordsIdx[a];
      const c = idx % dim;
      const r = (idx / dim) | 0;
      const x0 = TORUS_COS_28[c];
      const x1 = TORUS_SIN_28[c];
      const x2 = TORUS_COS_28[r];
      const x3 = TORUS_SIN_28[r];
      const off = a * 4;
      X[off + 0] = x0;
      X[off + 1] = x1;
      X[off + 2] = x2;
      X[off + 3] = x3;

      Q[off + 0] = (x0 + this._evalSpline(0, 0, x0).y) | 0;
      Q[off + 1] = (x1 + this._evalSpline(0, 1, x1).y) | 0;
      Q[off + 2] = (x2 + this._evalSpline(0, 2, x2).y) | 0;
      Q[off + 3] = (x3 + this._evalSpline(0, 3, x3).y) | 0;

      K[off + 0] = (x0 + this._evalSpline(1, 0, x0).y) | 0;
      K[off + 1] = (x1 + this._evalSpline(1, 1, x1).y) | 0;
      K[off + 2] = (x2 + this._evalSpline(1, 2, x2).y) | 0;
      K[off + 3] = (x3 + this._evalSpline(1, 3, x3).y) | 0;

      V[off + 0] = (x0 + this._evalSpline(2, 0, x0).y) | 0;
      V[off + 1] = (x1 + this._evalSpline(2, 1, x1).y) | 0;
      V[off + 2] = (x2 + this._evalSpline(2, 2, x2).y) | 0;
      V[off + 3] = (x3 + this._evalSpline(2, 3, x3).y) | 0;
    }

    const W = new Int32Array(N * N);
    const Z = new Int32Array(N);
    const attn = new Int32Array(N * 4);

    for (let a = 0; a < N; a++) {
      const aOff = a * 4;
      const q0 = Q[aOff + 0];
      const q1 = Q[aOff + 1];
      const q2 = Q[aOff + 2];
      const q3 = Q[aOff + 3];
      const rowOff = a * N;
      let wSum = 0;
      let acc0 = 0;
      let acc1 = 0;
      let acc2 = 0;
      let acc3 = 0;

      for (let b = 0; b < N; b++) {
        const bOff = b * 4;
        const d0 = (q0 - K[bOff + 0]) | 0;
        const d1 = (q1 - K[bOff + 1]) | 0;
        const d2 = (q2 - K[bOff + 2]) | 0;
        const d3 = (q3 - K[bOff + 3]) | 0;
        const dG = (Math.imul(d0, d0) + Math.imul(d1, d1) + Math.imul(d2, d2) + Math.imul(d3, d3)) >> 1;
        if (dG < cutoff) {
          const w = (cutoff - dG) >> 6;
          if (w > 0) {
            W[rowOff + b] = w;
            wSum = (wSum + w) | 0;
            acc0 = (acc0 + Math.imul(w, V[bOff + 0])) | 0;
            acc1 = (acc1 + Math.imul(w, V[bOff + 1])) | 0;
            acc2 = (acc2 + Math.imul(w, V[bOff + 2])) | 0;
            acc3 = (acc3 + Math.imul(w, V[bOff + 3])) | 0;
          }
        }
      }

      Z[a] = wSum;
      let del0 = 0;
      let del1 = 0;
      let del2 = 0;
      let del3 = 0;
      if (wSum > 0) {
        const at0 = (acc0 / wSum) | 0;
        const at1 = (acc1 / wSum) | 0;
        const at2 = (acc2 / wSum) | 0;
        const at3 = (acc3 / wSum) | 0;
        attn[aOff + 0] = at0;
        attn[aOff + 1] = at1;
        attn[aOff + 2] = at2;
        attn[aOff + 3] = at3;
        del0 = (at0 - V[aOff + 0]) | 0;
        del1 = (at1 - V[aOff + 1]) | 0;
        del2 = (at2 - V[aOff + 2]) | 0;
        del3 = (at3 - V[aOff + 3]) | 0;
      } else {
        attn[aOff + 0] = V[aOff + 0];
        attn[aOff + 1] = V[aOff + 1];
        attn[aOff + 2] = V[aOff + 2];
        attn[aOff + 3] = V[aOff + 3];
      }

      const idx = coordsIdx[a];
      const c = idx % dim;
      const r = (idx / dim) | 0;
      const dx = ((-Math.imul(TORUS_SIN_28[c], del0) + Math.imul(TORUS_COS_28[c], del1)) / 1024) | 0;
      const dy = ((-Math.imul(TORUS_SIN_28[r], del2) + Math.imul(TORUS_COS_28[r], del3)) / 1024) | 0;
      dxArr[a] = dx;
      dyArr[a] = dy;
      magArr[a] = isqrt32(Math.imul(dx, dx) + Math.imul(dy, dy));
    }

    return { N, coordsIdx, X, Q, K, V, W, Z, attn, dxArr, dyArr, magArr };
  }

  /**
   * Drops the temporary training probe completely and extracts the 784-bit pooled curvature
   * map (`4 x 14 x 14`) using ONLY the 108 trained Dirty-Dorf KAN-Spline Q, K, V knots.
   * When all spline knots are 0, output is bit-for-bit identical to weightless `computeWeightlessSelfAttention`.
   */
  extractCurvature784(img28) {
    const dim = this.dim;
    const gridSize = this.gridSize;
    const { N, coordsIdx, dxArr, dyArr, magArr } = this.forwardTorus(img28);
    const featureBits = new Uint8Array(gridSize * 4);

    if (N > 1) {
      const magsSorted = Array.from(magArr).sort((x, y) => y - x);
      const topThresh = Math.max(18, magsSorted[Math.min(N - 1, ((N * 35) / 100) | 0)]);
      const dirThresh = 14;

      const splat3x3 = (plane, idx) => {
        const cx = idx % dim;
        const cy = (idx / dim) | 0;
        const off = plane * gridSize;
        for (let oy = -1; oy <= 1; oy++) {
          const y = cy + oy;
          if (y < 0 || y >= dim) continue;
          for (let ox = -1; ox <= 1; ox++) {
            const x = cx + ox;
            if (x >= 0 && x < dim) featureBits[off + y * dim + x] = 1;
          }
        }
      };

      for (let a = 0; a < N; a++) {
        const idx = coordsIdx[a];
        if (magArr[a] >= topThresh) splat3x3(0, idx);
        if (dxArr[a] >= dirThresh) splat3x3(1, idx);
        if (dxArr[a] <= -dirThresh) splat3x3(2, idx);
        if (dyArr[a] >= dirThresh) splat3x3(3, idx);
      }
    }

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
            featureBits[pOff + r0 + c0] ||
            featureBits[pOff + r0 + c0 + 1] ||
            featureBits[pOff + r1 + c0] ||
            featureBits[pOff + r1 + c0 + 1]
          ) {
            pooled[outOff + y * 14 + x] = 1;
          }
        }
      }
    }
    return pooled;
  }

  /**
   * Trains the 108 Dirty-Dorf KAN-Spline Q, K, V knots (and temporary Golay probe)
   * on a pure-integer Fibonacci mini-batch of `{ img, label }` digit samples.
   */
  trainBatch(batchSamples, {
    stepCapProbe = 3,
    stepCapKan = 2,
    gradDivProbe = FIB_I32[16], // 987
    gradDivKan = FIB_I32[22]    // 17711
  } = {}) {
    const D = this.outDims;
    const P = this.probeInDim;
    const dim = this.dim;
    const margin = this.targetMargin;
    const probeVal = this.probeVal;
    const probeBVal = this.probeBVal;
    const remProbeW = this._remProbeW;
    const remProbeB = this._remProbeB;
    const remKan = this._remKan;

    let batchMissed = 0;
    let batchCorrect = 0;

    for (let s = 0; s < batchSamples.length; s++) {
      const { img, label } = batchSamples[s];
      const fwd = this.forwardTorus(img);
      const { N, coordsIdx, X, Q, K, V, W, Z, attn, dxArr, dyArr } = fwd;
      if (N <= 1) continue;

      // Differentiable integer 4 x 14 x 14 pooled tangent curvature matching the 4 binary planes
      const rawFeat = new Int32Array(P);
      for (let a = 0; a < N; a++) {
        const idx = coordsIdx[a];
        const cell = ((idx / dim) >> 1) * 14 + ((idx % dim) >> 1);
        const dx = dxArr[a];
        const dy = dyArr[a];
        rawFeat[cell] += Math.abs(dx) + Math.abs(dy);
        if (dx > 0) rawFeat[196 + cell] += dx;
        if (dx < 0) rawFeat[392 + cell] += -dx;
        if (dy > 0) rawFeat[588 + cell] += dy;
      }

      const fIn = new Int32Array(P);
      const activeFeat = [];
      for (let i = 0; i < P; i++) {
        const v = rawFeat[i] >> 2;
        if (v > 0) {
          fIn[i] = v > 256 ? 256 : v;
          activeFeat.push(i);
        }
      }

      // Temporary linear Golay probe forward
      const shot24 = new Int32Array(D);
      for (let d = 0; d < D; d++) {
        let acc = probeBVal[d];
        const base = d * P;
        for (let k = 0; k < activeFeat.length; k++) {
          const i = activeFeat[k];
          acc += fIn[i] * probeVal[base + i];
        }
        shot24[d] = acc;
      }

      // Quick accuracy check via Golay zone alignment
      let bestClass = 0;
      let bestAlign = -2147483648;
      for (let c = 0; c < this.numClasses; c++) {
        const cb = this.codebook.encodeClass(c);
        let al = 0;
        for (let d = 0; d < D; d++) al += cb[d] === 1 ? shot24[d] : -shot24[d];
        if (al > bestAlign) { bestAlign = al; bestClass = c; }
      }
      if (bestClass === label) batchCorrect++;

      // Golay margin loss + backprop into probe & pooled features
      const targetBits = this.codebook.encodeClass(label);
      const gFeat = new Int32Array(P);
      let sampleMissed = 0;

      for (let d = 0; d < D; d++) {
        const dir = targetBits[d] === 1 ? 1 : -1;
        const signedScore = dir * shot24[d];
        if (signedScore >= margin) continue;
        sampleMissed++;

        const def = Math.min(margin * 2, margin - signedScore);
        const err = dir * Math.max(1, def >> 5);
        remProbeB[d] += err;

        const base = d * P;
        for (let k = 0; k < activeFeat.length; k++) {
          const i = activeFeat[k];
          remProbeW[base + i] += err * fIn[i];
          if (fIn[i] < 256) {
            gFeat[i] += err * probeVal[base + i];
          }
        }
      }

      if (sampleMissed === 0) continue;
      batchMissed += sampleMissed;

      // Backprop through tangent projection -> delta1 -> (attn, V)
      const gAttn = new Int32Array(N * 4);
      const gV = new Int32Array(N * 4);
      const gQ = new Int32Array(N * 4);
      const gK = new Int32Array(N * 4);

      for (let a = 0; a < N; a++) {
        const idx = coordsIdx[a];
        const c = idx % dim;
        const r = (idx / dim) | 0;
        const cell = (r >> 1) * 14 + (c >> 1);
        const dx = dxArr[a];
        const dy = dyArr[a];

        const g0 = gFeat[cell] >> 4;
        const g1 = gFeat[196 + cell] >> 4;
        const g2 = gFeat[392 + cell] >> 4;
        const g3 = gFeat[588 + cell] >> 4;

        const gDx = (dx >= 0 ? g0 + g1 : -g0 - g2) | 0;
        const gDy = (dy >= 0 ? g0 + g3 : -g0) | 0;

        const gd0 = (-Math.imul(TORUS_SIN_28[c], gDx)) >> 10;
        const gd1 = (Math.imul(TORUS_COS_28[c], gDx)) >> 10;
        const gd2 = (-Math.imul(TORUS_SIN_28[r], gDy)) >> 10;
        const gd3 = (Math.imul(TORUS_COS_28[r], gDy)) >> 10;

        const off = a * 4;
        gAttn[off + 0] = gd0;
        gAttn[off + 1] = gd1;
        gAttn[off + 2] = gd2;
        gAttn[off + 3] = gd3;

        gV[off + 0] -= gd0;
        gV[off + 1] -= gd1;
        gV[off + 2] -= gd2;
        gV[off + 3] -= gd3;
      }

      // Backprop through ReLU-cone weighted attention over active torus pairs
      for (let a = 0; a < N; a++) {
        const Za = Z[a];
        if (Za <= 0) continue;
        const aOff = a * 4;
        const ga0 = gAttn[aOff + 0];
        const ga1 = gAttn[aOff + 1];
        const ga2 = gAttn[aOff + 2];
        const ga3 = gAttn[aOff + 3];
        if ((ga0 | ga1 | ga2 | ga3) === 0) continue;

        const at0 = attn[aOff + 0];
        const at1 = attn[aOff + 1];
        const at2 = attn[aOff + 2];
        const at3 = attn[aOff + 3];
        const q0 = Q[aOff + 0];
        const q1 = Q[aOff + 1];
        const q2 = Q[aOff + 2];
        const q3 = Q[aOff + 3];
        const rowOff = a * N;

        for (let b = 0; b < N; b++) {
          const w = W[rowOff + b];
          if (w <= 0) continue;
          const bOff = b * 4;

          const p256 = ((w << 8) / Za) | 0;
          gV[bOff + 0] += (p256 * ga0) >> 8;
          gV[bOff + 1] += (p256 * ga1) >> 8;
          gV[bOff + 2] += (p256 * ga2) >> 8;
          gV[bOff + 3] += (p256 * ga3) >> 8;

          const dotV = (
            ga0 * (V[bOff + 0] - at0) +
            ga1 * (V[bOff + 1] - at1) +
            ga2 * (V[bOff + 2] - at2) +
            ga3 * (V[bOff + 3] - at3)
          ) | 0;
          const gW = ((dotV << 4) / Za) | 0;
          if (gW === 0) continue;

          const dq0 = (gW * (q0 - K[bOff + 0])) >> 10;
          const dq1 = (gW * (q1 - K[bOff + 1])) >> 10;
          const dq2 = (gW * (q2 - K[bOff + 2])) >> 10;
          const dq3 = (gW * (q3 - K[bOff + 3])) >> 10;

          gQ[aOff + 0] -= dq0;
          gQ[aOff + 1] -= dq1;
          gQ[aOff + 2] -= dq2;
          gQ[aOff + 3] -= dq3;

          gK[bOff + 0] += dq0;
          gK[bOff + 1] += dq1;
          gK[bOff + 2] += dq2;
          gK[bOff + 3] += dq3;
        }
      }

      // Accumulate into the 108 Dirty-Dorf KAN-Spline knot remainders
      for (let a = 0; a < N; a++) {
        const off = a * 4;
        for (let ch = 0; ch < 4; ch++) {
          const u = X[off + ch];
          const ev = this._evalSpline(0, ch, u);
          const k0 = ev.k;
          const a256 = ev.alpha256;
          const w0 = 256 - a256;

          const gq = gQ[off + ch];
          if (gq !== 0) {
            const bQ = (0 * 4 + ch) * NUM_TORUS_KNOTS;
            remKan[bQ + k0] += (gq * w0) >> 8;
            remKan[bQ + k0 + 1] += (gq * a256) >> 8;
          }
          const gk = gK[off + ch];
          if (gk !== 0) {
            const bK = (1 * 4 + ch) * NUM_TORUS_KNOTS;
            remKan[bK + k0] += (gk * w0) >> 8;
            remKan[bK + k0 + 1] += (gk * a256) >> 8;
          }
          const gv = gV[off + ch];
          if (gv !== 0) {
            const bV = (2 * 4 + ch) * NUM_TORUS_KNOTS;
            remKan[bV + k0] += (gv * w0) >> 8;
            remKan[bV + k0 + 1] += (gv * a256) >> 8;
          }
        }
      }
    }

    if (batchMissed === 0) return { batchMissed: 0, batchCorrect };

    // Reshape temporary probe Dirty Dorf cells
    const bDiv = Math.max(8, gradDivProbe >> 4);
    for (let d = 0; d < D; d++) {
      const q = (remProbeB[d] / bDiv) | 0;
      if (q !== 0) {
        remProbeB[d] -= q * bDiv;
        const ord = Math.min(stepCapProbe + 1, Math.max(2, fibOrdinalFloor(Math.abs(q))));
        reshapeDirtyCell(this.probeBSigns, this.probeBOrds, d, q > 0 ? 1 : -1, ord, this.stats);
        this.probeBVal[d] = evalDirtyCell(this.probeBSigns, this.probeBOrds, d);
      }
    }
    for (let i = 0; i < this.probeLen; i++) {
      const q = (remProbeW[i] / gradDivProbe) | 0;
      if (q !== 0) {
        remProbeW[i] -= q * gradDivProbe;
        const ord = Math.min(stepCapProbe, Math.max(2, fibOrdinalFloor(Math.abs(q))));
        reshapeDirtyCell(this.probeSigns, this.probeOrds, i, q > 0 ? 1 : -1, ord, this.stats);
        this.probeVal[i] = evalDirtyCell(this.probeSigns, this.probeOrds, i);
      }
    }

    // Reshape the 108 Torus KAN-Spline Dirty Dorf knots (with bounded shift to keep torus local)
    for (let idxK = 0; idxK < this.kanKnotCount; idxK++) {
      const q = (remKan[idxK] / gradDivKan) | 0;
      if (q !== 0) {
        remKan[idxK] -= q * gradDivKan;
        const role = (idxK / (4 * NUM_TORUS_KNOTS)) | 0;
        const maxShift = role < 2 ? this.maxQkShift : this.maxVShift;
        const curV = this.kanVal[idxK];
        if ((q > 0 && curV >= maxShift) || (q < 0 && curV <= -maxShift)) continue;

        const ordK = Math.min(stepCapKan, Math.max(2, fibOrdinalFloor(Math.abs(q))));
        reshapeDirtyCell(this.kanSigns, this.kanOrds, idxK, q > 0 ? 1 : -1, ordK, this.stats);
        let nv = evalDirtyCell(this.kanSigns, this.kanOrds, idxK);
        if (nv > maxShift || nv < -maxShift) {
          nv = nv > maxShift ? maxShift : -maxShift;
          packDirtyMagnitude(this.kanSigns, this.kanOrds, idxK, nv >= 0 ? 1 : -1, Math.abs(nv));
          nv = evalDirtyCell(this.kanSigns, this.kanOrds, idxK);
        }
        this.kanVal[idxK] = nv;
        this.stats.kanKnotReshapes++;
      }
    }

    return { batchMissed, batchCorrect };
  }

  /**
   * Returns learned spline tables for torus channel `ch` (0=cos c, 1=sin c, 2=cos r, 3=sin r)
   * and verifies zero shadow drift across all 108 Dirty Dorf spline knots.
   */
  inspectSplinesAndVerify(ch = 0) {
    for (let i = 0; i < this.kanKnotCount; i++) {
      if (evalDirtyCell(this.kanSigns, this.kanOrds, i) !== this.kanVal[i]) {
        throw new Error(`Torus KAN knot drift at ${i}`);
      }
    }
    const getCurve = (role) => {
      const base = (role * 4 + ch) * NUM_TORUS_KNOTS;
      return Array.from({ length: NUM_TORUS_KNOTS }, (_, k) => this.kanVal[base + k]);
    };
    return {
      knotsX: Array.from(TORUS_KAN_KNOTS_X),
      phiQ: getCurve(0),
      phiK: getCurve(1),
      phiV: getCurve(2),
      kanKnotReshapes: this.stats.kanKnotReshapes
    };
  }
}



