/**
 * Pure-Integer FWHT Spectral Partial-Derivative Optimizer
 *
 * Uses Numerak's zero-float Fast Walsh-Hadamard Transform (`fwhtInt32`) over a sliding
 * 16-batch gradient ring buffer per parameter group to separate:
 *   - Low-sequency coherent descent (sequencies 0..3: Sylvester indices 0, 4, 8, 12)
 *   - Mid-sequency transition curvature (sequencies 4..7: Sylvester indices 2, 6, 10, 14)
 *   - High-sequency pass-to-pass wiggling (sequencies 8..15: all odd Sylvester indices 1,3,5,7,9,11,13,15)
 *
 * Combines spectral energy ratios (`E_low` vs `E_high`) with exact discrete loss-integral
 * coherence (`|I| / V = |sum g| / sum |g|`) to dynamically adapt per-group:
 *   1. Fibonacci gradient divisor ordinal `divOrd[g]` (`F_k -> F_{k+1}` brake on wiggling,
 *      `F_k -> F_{k-1}` acceleration on coherent steep slopes)
 *   2. Dirty Dorf partial morphing tier `stepCap[g]` (`2` = fine subducted F_2=1 leaf only when
 *      wiggling, `3..4` = coarse higher-ordinal trunk shifts on smooth slopes)
 *   3. Automatic per-token geometry braking (`wiggling[g]`) for learnable 2D centers/strides
 *      and 1D tape offsets — replacing hand-tuned global epoch schedules with zero floats.
 */

import { FIB_I32 } from './GoldenBoltzmann.js';
import { fwhtInt32 } from './GoldenHadamard.js';

export const SPECTRAL_WINDOW = 16;

// Exact Sylvester-ordered FWHT indices partitioned by Walsh sequency (zero-crossing count):
//   Sequencies 0..3  (0..3 zero-crossings): Sylvester indices {0, 8, 12, 4}
//   Sequencies 4..7  (4..7 zero-crossings): Sylvester indices {6, 14, 10, 2}
//   Sequencies 8..15 (8..15 zero-crossings): Sylvester indices {1, 3, 5, 7, 9, 11, 13, 15}
export const LOW_SEQ_INDICES = new Uint8Array([0, 4, 8, 12]);
export const MID_SEQ_INDICES = new Uint8Array([2, 6, 10, 14]);
export const HIGH_SEQ_INDICES = new Uint8Array([1, 3, 5, 7, 9, 11, 13, 15]);

/**
 * Computes exact zero-crossing count (sequency) of row `k` in the length-N Sylvester Hadamard matrix.
 * Exported for unit verification of the Sylvester-to-sequency partition.
 */
export function sylvesterRowSequency(k, n = 16) {
  let crossings = 0;
  let prevSign = 1;
  for (let t = 0; t < n; t++) {
    let bits = k & t;
    let parity = 0;
    while (bits !== 0) {
      parity ^= (bits & 1);
      bits >>>= 1;
    }
    const sign = parity === 0 ? 1 : -1;
    if (t > 0 && sign !== prevSign) crossings++;
    prevSign = sign;
  }
  return crossings;
}

/**
 * Per-group pure-integer FWHT spectral tracker and adaptive Fibonacci step controller.
 */
export class GoldenSpectralBank {
  constructor(numGroups, {
    initOrd = 15,         // F_15 = 610 (standalone base ordinal)
    minOrd = 14,          // Minimum standalone ordinal
    maxOrd = 17,          // Maximum standalone ordinal
    minDelta = -1,        // Fastest relative spectral offset (F_{base - 1})
    maxDelta = 2,         // Strongest relative spectral brake (F_{base + 2})
    initStepCap = 3,
    maxStepCap = 4,
    updatePeriod = 8,     // Half-window overlapping 16-point FWHT every 8 batches
    brakeThreshold = 32,  // Hysteresis vote threshold to brake (+1 Fibonacci ordinal)
    accelThreshold = 20,  // Hysteresis vote threshold to accelerate (-1 Fibonacci ordinal)
    dualSketch = false    // Enable 2-sketch orthogonal Parseval spectral energy aggregation
  } = {}) {
    this.numGroups = numGroups | 0;
    this.initOrd = initOrd | 0;
    this.minOrd = minOrd | 0;
    this.maxOrd = maxOrd | 0;
    this.minDelta = minDelta | 0;
    this.maxDelta = maxDelta | 0;
    this.maxStepCap = maxStepCap | 0;
    this.updatePeriod = updatePeriod | 0;
    this.brakeThreshold = brakeThreshold | 0;
    this.accelThreshold = accelThreshold | 0;
    this.dualSketch = Boolean(dualSketch);

    // 16-batch chronological ring buffer(s) per group
    this.hist = new Int32Array(numGroups * SPECTRAL_WINDOW);
    this.histB = this.dualSketch ? new Int32Array(numGroups * SPECTRAL_WINDOW) : null;
    this.divOrd = new Uint8Array(numGroups).fill(initOrd);
    this.deltaOrd = new Int8Array(numGroups);
    this.stepCap = new Uint8Array(numGroups).fill(initStepCap);
    this.wiggling = new Uint8Array(numGroups);
    this.coherent = new Uint8Array(numGroups);
    this.coherence256 = new Uint16Array(numGroups).fill(128);
    this.wiggleRatio256 = new Uint16Array(numGroups).fill(128);
    this._ordVote = new Int16Array(numGroups);

    this._writePtr = 0;
    this._samplesSeen = 0;
    this._scratch = new Int32Array(SPECTRAL_WINDOW);

    this.stats = {
      fwhtEvaluations: 0,
      brakeEvents: 0,
      accelEvents: 0,
      leafOnlyTicks: 0,
      coarseTicks: 0,
      wiggleTicks: 0
    };
  }

  /**
   * Returns current Fibonacci divisor for group `g`.
   * When `baseOrd >= 0` is provided, fine-tunes around the base schedule (`baseOrd + deltaOrd[g]`).
   * Otherwise returns standalone `F_{divOrd[g]}`.
   */
  getDivisor(g, baseOrd = -1) {
    if (baseOrd >= 0) {
      const ord = Math.max(12, Math.min(34, baseOrd + this.deltaOrd[g]));
      return FIB_I32[ord];
    }
    return FIB_I32[this.divOrd[g]];
  }

  /**
   * Returns current Dirty Dorf morphing cap for group `g`.
   * Forces leaf-only partial morphing (`2`, F_2 = 1) whenever high-frequency wiggling is active.
   */
  getStepCap(g, baseCap = -1) {
    if (this.wiggling[g]) return 2;
    if (baseCap >= 0) {
      if (this.coherent[g]) return Math.min(this.maxStepCap, Math.max(baseCap, 3));
      return baseCap;
    }
    return this.stepCap[g];
  }

  /**
   * Returns pure-integer per-group gradient gain numerator relative to nominal (`deltaOrd === 0`)
   * scaled by denominator `F_7 = 13` (for shared overlapping tapes without truncation):
   *   deltaOrd === -1 -> 21 / 13 (~1.62x accelerate)
   *   deltaOrd ===  0 -> 13 / 13 (1.00x)
   *   deltaOrd === +1 ->  8 / 13 (~0.62x brake)
   *   deltaOrd === +2 ->  5 / 13 (~0.38x strong brake)
   */
  getSharedTapeGainNum(g) {
    const delta = -this.deltaOrd[g]; // positive => faster, negative => braked
    const ord = Math.max(2, Math.min(11, 7 + delta));
    return FIB_I32[ord];
  }

  /**
   * Records one batch's per-group signed gradient summary vector (`Int32Array(numGroups)`),
   * with an optional orthogonal second sketch `groupGradsB` when `dualSketch` is enabled.
   */
  recordBatch(groupGrads, groupGradsB = null) {
    const G = this.numGroups;
    const slot = this._writePtr;
    for (let g = 0; g < G; g++) {
      this.hist[g * SPECTRAL_WINDOW + slot] = groupGrads[g] | 0;
    }
    if (this.histB && groupGradsB) {
      for (let g = 0; g < G; g++) {
        this.histB[g * SPECTRAL_WINDOW + slot] = groupGradsB[g] | 0;
      }
    }
    this._writePtr = (slot + 1) & (SPECTRAL_WINDOW - 1);
    this._samplesSeen++;

    if (this._samplesSeen >= SPECTRAL_WINDOW && (this._samplesSeen % this.updatePeriod) === 0) {
      this._analyzeSpectrum();
    }
  }

  _evalChannelSpectrum(buf, base, startSlot) {
    const spec = this._scratch;
    let maxAbs = 0;
    let nonZero = 0;
    for (let t = 0; t < SPECTRAL_WINDOW; t++) {
      const v = buf[base + ((startSlot + t) & (SPECTRAL_WINDOW - 1))];
      spec[t] = v;
      if (v !== 0) {
        const av = v < 0 ? -v : v;
        if (av > maxAbs) maxAbs = av;
        nonZero++;
      }
    }
    if (maxAbs === 0) return { absVar: 0, nonZero: 0, dcAbs: 0, eLow: 0, eHigh: 0 };

    // Prevent signed 32-bit overflow during 16-point FWHT and 2-channel 8-bin summation
    let preShift = 0;
    while ((maxAbs >>> preShift) >= 8388608) preShift++;
    let absVar = 0;
    if (preShift > 0) {
      for (let t = 0; t < SPECTRAL_WINDOW; t++) {
        const v = spec[t] >> preShift;
        spec[t] = v;
        absVar += v < 0 ? -v : v;
      }
    } else {
      for (let t = 0; t < SPECTRAL_WINDOW; t++) {
        const v = spec[t];
        absVar += v < 0 ? -v : v;
      }
    }
    if (absVar === 0) return { absVar: 0, nonZero: 0, dcAbs: 0, eLow: 0, eHigh: 0 };

    // Exact zero-float 16-point Walsh-Hadamard Transform (64 integer adds/subs)
    fwhtInt32(spec);
    this.stats.fwhtEvaluations++;

    const dcAbs = spec[0] < 0 ? -spec[0] : spec[0];
    const eLow =
      dcAbs +
      (spec[4] < 0 ? -spec[4] : spec[4]) +
      (spec[8] < 0 ? -spec[8] : spec[8]) +
      (spec[12] < 0 ? -spec[12] : spec[12]);
    const eHigh =
      (spec[1] < 0 ? -spec[1] : spec[1]) +
      (spec[3] < 0 ? -spec[3] : spec[3]) +
      (spec[5] < 0 ? -spec[5] : spec[5]) +
      (spec[7] < 0 ? -spec[7] : spec[7]) +
      (spec[9] < 0 ? -spec[9] : spec[9]) +
      (spec[11] < 0 ? -spec[11] : spec[11]) +
      (spec[13] < 0 ? -spec[13] : spec[13]) +
      (spec[15] < 0 ? -spec[15] : spec[15]);
    return { absVar, nonZero, dcAbs, eLow, eHigh };
  }

  _analyzeSpectrum() {
    const G = this.numGroups;
    const hist = this.hist;
    const histB = this.histB;
    const startSlot = this._writePtr; // Oldest entry in circular ring buffer
    const brakeTh = this.brakeThreshold;
    const accelTh = this.accelThreshold;

    for (let g = 0; g < G; g++) {
      const base = g * SPECTRAL_WINDOW;
      const chA = this._evalChannelSpectrum(hist, base, startSlot);
      let absVar = chA.absVar;
      let nonZero = chA.nonZero;
      let dcAbs = chA.dcAbs;
      let eLow = chA.eLow;
      let eHigh = chA.eHigh;

      if (histB) {
        const chB = this._evalChannelSpectrum(histB, base, startSlot);
        absVar += chB.absVar;
        if (chB.nonZero > nonZero) nonZero = chB.nonZero;
        dcAbs += chB.dcAbs;
        eLow += chB.eLow;
        eHigh += chB.eHigh;
      }

      if (absVar === 0) {
        this.wiggling[g] = 0;
        this.coherent[g] = 0;
        continue;
      }

      // Scale down via pure-integer bitwise right shifts before << 8 so Int32 never wraps negative
      let sDc = dcAbs;
      let sAbs = absVar;
      let sLow = eLow;
      let sHigh = eHigh;
      while (sAbs >= 4194304 || sHigh >= 4194304 || sLow >= 2097152) {
        sDc >>= 1;
        sAbs >>= 1;
        sLow >>= 1;
        sHigh >>= 1;
      }

      // Bandwidth-normalized comparison: 4 low bins * 2 vs 8 high bins
      const eLow2 = sLow << 1;

      // Exact discrete loss-integral coherence: |sum g| / sum |g| in [0..256]
      const coh256 = sAbs > 0 ? Math.min(256, ((sDc << 8) / sAbs) | 0) : 0;
      const totLH = eLow2 + sHigh;
      const wig256 = totLH > 0 ? Math.min(256, ((sHigh << 8) / totLH) | 0) : 128;
      this.coherence256[g] = coh256;
      this.wiggleRatio256[g] = wig256;

      // Spectral control law:
      //   - Strong overshoot: sHigh > 1.5 * eLow2 (active batch-to-batch sign oscillation)
      //   - Noise-floor wiggle: sHigh > eLow2 AND weak integral coherence (coh256 < 64)
      //   - Coherent steep descent: >= 4 active batches, eLow2 > 1.25 * sHigh, coh256 >= 104
      const strongWiggle = sHigh > (eLow2 + (eLow2 >> 1));
      const isWiggling = strongWiggle || (sHigh > eLow2 && coh256 < 64);
      const isCoherent = (nonZero >= 4) && (eLow2 > (sHigh + (sHigh >> 2))) && (coh256 >= 104);

      if (isWiggling) {
        this.wiggling[g] = 1;
        this.coherent[g] = 0;
        this.stepCap[g] = 2; // Partial leaf-only Dirty Dorf morphing (F_2 = 1)
        this.stats.leafOnlyTicks++;
        this.stats.wiggleTicks++;
        this._ordVote[g] += strongWiggle ? 2 : 1;
        if (this._ordVote[g] >= brakeTh) {
          this._ordVote[g] = 0;
          if (this.deltaOrd[g] < this.maxDelta && this.divOrd[g] < this.maxOrd) {
            this.deltaOrd[g]++;
            this.divOrd[g]++;
            this.stats.brakeEvents++;
          }
        }
      } else if (isCoherent) {
        this.wiggling[g] = 0;
        this.coherent[g] = 1;
        this.stepCap[g] = Math.min(this.maxStepCap, Math.max(3, this.stepCap[g] + 1));
        this.stats.coarseTicks++;
        this._ordVote[g] -= (coh256 >= 160 ? 2 : 1);
        if (this._ordVote[g] <= -accelTh) {
          this._ordVote[g] = 0;
          if (this.deltaOrd[g] > this.minDelta && this.divOrd[g] > this.minOrd) {
            this.deltaOrd[g]--;
            this.divOrd[g]--;
            this.stats.accelEvents++;
          }
        }
      } else {
        this.wiggling[g] = 0;
        this.coherent[g] = 0;
        this.stepCap[g] = Math.min(3, this.maxStepCap);
      }
    }
  }

  /**
   * Returns summary telemetry of learned spectral divisors/offsets, coherence, and brake/accel counts.
   */
  summarize() {
    let minO = 99;
    let maxO = 0;
    let sumO = 0;
    let sumD = 0;
    let wigCount = 0;
    let sumCoh = 0;
    let sumWig = 0;
    for (let g = 0; g < this.numGroups; g++) {
      const o = this.divOrd[g];
      if (o < minO) minO = o;
      if (o > maxO) maxO = o;
      sumO += o;
      sumD += this.deltaOrd[g];
      if (this.wiggling[g]) wigCount++;
      sumCoh += this.coherence256[g];
      sumWig += this.wiggleRatio256[g];
    }
    return {
      numGroups: this.numGroups,
      ordRange: [minO, maxO],
      meanOrd: +(sumO / this.numGroups).toFixed(2),
      meanDelta: +(sumD / this.numGroups).toFixed(2),
      activeWiggling: wigCount,
      meanCoherencePct: +(((sumCoh * 100) / (this.numGroups * 256))).toFixed(1),
      meanHighFreqPct: +(((sumWig * 100) / (this.numGroups * 256))).toFixed(1),
      ...this.stats
    };
  }
}

/**
 * Convenience container bundling per-layer `GoldenSpectralBank` instances for a full Dirty Dorf
 * network (dual-sketch unbiased output Golay dims, hidden filters, optional KAN splines,
 * and optional standalone 2D/1D geometry auto-braking).
 */
export class GoldenSpectralOptimizer {
  constructor({
    outDims = 24,
    hiddenGroups = 192,
    kanGroups = 0,
    geomGroups = 0,
    // Relative spectral fine-tuning bounds around the base schedule for weights (+-1 Golden ratio)
    l2InitOrd = 15,
    l2MinOrd = 14,
    l2MaxOrd = 17,
    l1InitOrd = 14,
    l1MinOrd = 13,
    l1MaxOrd = 16,
    kanInitOrd = 23,
    kanMinOrd = 22,
    kanMaxOrd = 24,
    // Standalone geometry divisor ordinals for deformable 2D centers/strides (zero manual freeze)
    geomPosInitOrd = 27,    // F_27 = 196418
    geomPosMinOrd = 25,     // F_25 = 75025
    geomPosMaxOrd = 30,     // F_30 = 832040
    geomStrideInitOrd = 28, // F_28 = 317811
    geomStrideMinOrd = 27,  // F_27 = 196418
    geomStrideMaxOrd = 31,  // F_31 = 1346269
    updatePeriod = 8,
    weightBrakeThreshold = 36,
    weightAccelThreshold = 20,
    geomBrakeThreshold = 5,
    geomAccelThreshold = 6
  } = {}) {
    this.layer2 = new GoldenSpectralBank(outDims, {
      initOrd: l2InitOrd,
      minOrd: l2MinOrd,
      maxOrd: l2MaxOrd,
      minDelta: -1,
      maxDelta: 1,
      initStepCap: 4,
      maxStepCap: 4,
      updatePeriod,
      brakeThreshold: weightBrakeThreshold,
      accelThreshold: weightAccelThreshold,
      dualSketch: true
    });
    this.layer1 = new GoldenSpectralBank(hiddenGroups, {
      initOrd: l1InitOrd,
      minOrd: l1MinOrd,
      maxOrd: l1MaxOrd,
      minDelta: -1,
      maxDelta: 1,
      initStepCap: 3,
      maxStepCap: 3,
      updatePeriod,
      brakeThreshold: weightBrakeThreshold,
      accelThreshold: weightAccelThreshold
    });
    this.kan = kanGroups > 0
      ? new GoldenSpectralBank(kanGroups, {
        initOrd: kanInitOrd,
        minOrd: kanMinOrd,
        maxOrd: kanMaxOrd,
        minDelta: -1,
        maxDelta: 1,
        initStepCap: 2,
        maxStepCap: 2,
        updatePeriod,
        brakeThreshold: weightBrakeThreshold,
        accelThreshold: weightAccelThreshold
      })
      : null;
    this.geomX = geomGroups > 0
      ? new GoldenSpectralBank(geomGroups, {
        initOrd: geomPosInitOrd,
        minOrd: geomPosMinOrd,
        maxOrd: geomPosMaxOrd,
        minDelta: geomPosMinOrd - geomPosInitOrd,
        maxDelta: geomPosMaxOrd - geomPosInitOrd,
        initStepCap: 2,
        maxStepCap: 2,
        updatePeriod,
        brakeThreshold: geomBrakeThreshold,
        accelThreshold: geomAccelThreshold
      })
      : null;
    this.geomY = geomGroups > 0
      ? new GoldenSpectralBank(geomGroups, {
        initOrd: geomPosInitOrd,
        minOrd: geomPosMinOrd,
        maxOrd: geomPosMaxOrd,
        minDelta: geomPosMinOrd - geomPosInitOrd,
        maxDelta: geomPosMaxOrd - geomPosInitOrd,
        initStepCap: 2,
        maxStepCap: 2,
        updatePeriod,
        brakeThreshold: geomBrakeThreshold,
        accelThreshold: geomAccelThreshold
      })
      : null;
    this.geomStride = geomGroups > 0
      ? new GoldenSpectralBank(geomGroups, {
        initOrd: geomStrideInitOrd,
        minOrd: geomStrideMinOrd,
        maxOrd: geomStrideMaxOrd,
        minDelta: geomStrideMinOrd - geomStrideInitOrd,
        maxDelta: geomStrideMaxOrd - geomStrideInitOrd,
        initStepCap: 2,
        maxStepCap: 2,
        updatePeriod,
        brakeThreshold: geomBrakeThreshold,
        accelThreshold: geomAccelThreshold
      })
      : null;
  }

  summarize() {
    return {
      layer2: this.layer2.summarize(),
      layer1: this.layer1.summarize(),
      kan: this.kan ? this.kan.summarize() : null,
      geomX: this.geomX ? this.geomX.summarize() : null,
      geomY: this.geomY ? this.geomY.summarize() : null,
      geomStride: this.geomStride ? this.geomStride.summarize() : null
    };
  }
}
