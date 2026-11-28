import { GoldenAST } from '../engine/CalculusParser.js';
import { GoldenDorf } from '../engine/GoldenDorf.js';

/**
 * Exact 32-bit signed Fibonacci table F_0 .. F_45 (F_45 = 1,134,903,170 < 2^31 - 1).
 */
export const FIB_I32 = (() => {
  const f = new Int32Array(46);
  f[0] = 0;
  f[1] = 1;
  for (let i = 2; i < 46; i++) f[i] = (f[i - 1] + f[i - 2]) | 0;
  return f;
})();

/**
 * Pure 32-bit Integer Golden Weyl PRNG.
 * Uses 0x9E3779B9 = floor(2^32 / phi) for maximal equidistribution on Z / 2^32 Z.
 * Zero floating-point operations.
 */
export class GoldenIntRNG {
  constructor(seed = 1) {
    this.state = (seed | 0) || 1;
  }

  nextU32() {
    this.state = (this.state + 0x9E3779B9) | 0;
    let z = this.state;
    z = Math.imul(z ^ (z >>> 16), 0x85ebca6b);
    z = Math.imul(z ^ (z >>> 13), 0xc2b2ae35);
    return (z ^ (z >>> 16)) >>> 0;
  }

  nextMod(modulus) {
    return this.nextU32() % (modulus >>> 0);
  }
}

/**
 * Pure-integer Golden Sigmoid rational fraction:
 *   sigma_phi(k) = F_{M + k} / (F_M + F_{M + k}),  with anchor M = 20 (F_20 = 6765).
 *
 * Replaces `tf.sigmoid(x) = 1 / (1 + exp(-x))` using base-phi discrete integers:
 *   k = 0  => 6765 / (6765 + 6765) = 1 / 2
 *   k = +1 => F_21 / F_22          = 10946 / 17711 ≈ phi^-1 (0.618034)
 *   k = -1 => F_19 / F_21          = 4181 / 10946  ≈ phi^-2 (0.381966)
 *
 * @param {number} actInt - Integer pre-activation
 * @param {number} [scaleDiv=233] - Integer temperature divisor (default F_13 = 233)
 * @returns {{ numer: number, denom: number, stepK: number }}
 */
export function goldenSigmoidFraction(actInt, scaleDiv = FIB_I32[13]) {
  const M = 20;
  const div = scaleDiv > 0 ? (scaleDiv | 0) : 1;
  let k = (actInt / div) | 0;
  if (k > 20) k = 20;
  if (k < -19) k = -19;
  const numer = FIB_I32[M + k];
  const denom = (FIB_I32[M] + numer) | 0;
  return { numer, denom, stepK: k };
}

/**
 * Stochastic binary draw from the pure-integer Golden Sigmoid using GoldenIntRNG.
 */
export function goldenSigmoidSample(actInt, scaleDiv, rng) {
  const { numer, denom } = goldenSigmoidFraction(actInt, scaleDiv);
  if (numer <= 0) return 0;
  if (numer >= denom) return 1;
  return rng.nextMod(denom) < (numer >>> 0) ? 1 : 0;
}

/**
 * Pure-Integer Golden Boltzmann Machine (`GoldenBoltzmann`).
 *
 * Adapts `boltzmann.js` into 100% discrete Golden numerology:
 *  1. Pure `Int32Array` synaptic weights `W` of shape `[inputSize, hiddenSize]` (zero floats).
 *  2. Zeckendorf Hard-Core Lateral Inhibition (`h[j] * h[j+1] === 0`), making every hidden
 *     configuration `h` bijectively isomorphic to a canonical `GoldenDorf` astrolarge integer
 *     `G_hidden = sum_{j: h[j]=1} F_{j+2}`.
 *  3. One-Shot Conserved-Quantum Memory Imprinting (`trainOneShot`) + Multi-Epoch Euclidean
 *     Quotient-Remainder Contrastive Divergence (`trainCD`).
 *  4. Audio-Bus Linear Superposition (`GoldenBoltzmann.superpose`): 10 distinct digit BMs
 *     trained independently on digits `0..9` sum element-by-element (`W_master = sum_c W_c`)
 *     into a SINGLE Boltzmann Machine that simultaneously stores and reconstructs all 10 states.
 */
export class GoldenBoltzmann {
  /**
   * @param {number} [inputSize=784] - Visible units V (e.g., 28x28 = 784)
   * @param {number} [hiddenSize=3136] - Hidden units H (e.g., 784 * 4 = 3136, matching boltzmann.js)
   * @param {object} [opts]
   * @param {number} [opts.seed=1] - Integer seed for Golden Weyl carrier initialization
   * @param {number} [opts.resonantModes=8] - Default active Zeckendorf modes per query (F_6 = 8)
   * @param {boolean} [opts.zeroInit=false] - Skip ternary carrier probe initialization (used for superposed bus)
   * @param {'cpu'|'webgpu'} [opts.backend='cpu'] - Execution backend ('cpu' active; 'webgpu' reserved for MWN megakernel)
   */
  constructor(inputSize = 784, hiddenSize = 3136, {
    seed = 1,
    resonantModes = FIB_I32[6],
    zeroInit = false,
    backend = 'cpu'
  } = {}) {
    if (backend !== 'cpu' && backend !== 'webgpu') {
      throw new Error(`GoldenBoltzmann backend '${backend}' is not supported; use 'cpu' or 'webgpu'.`);
    }
    this.backend = backend;
    this.inputSize = inputSize | 0;
    this.hiddenSize = hiddenSize | 0;
    this.resonantModes = resonantModes | 0;
    this.rng = new GoldenIntRNG(seed);

    this.weights = new Int32Array(this.inputSize * this.hiddenSize);
    this.vbias = new Int32Array(this.inputSize);
    this.hbias = new Int32Array(this.hiddenSize);
    // Euclidean remainder accumulator (allocated lazily if `trainCD` is called)
    this.remainderW = null;
    this._connected = null;

    if (!zeroInit) {
      this._initGoldenCarrier();
    }
  }

  /**
   * Initializes sparse balanced ternary Golden carrier probes in {-1, 0, +1}
   * so distinct brains given distinct seeds naturally lock onto quasi-orthogonal
   * Zeckendorf hidden columns without central coordination.
   */
  _initGoldenCarrier() {
    const total = this.weights.length;
    for (let idx = 0; idx < total; idx++) {
      const r = this.rng.nextMod(8);
      this.weights[idx] = r === 0 ? 1 : (r === 1 ? -1 : 0);
    }
    this._connected = null;
  }

  /**
   * Lazily computes and caches which hidden columns have non-zero synaptic mass.
   */
  _getConnectedMask() {
    if (this._connected) return this._connected;
    const V = this.inputSize;
    const H = this.hiddenSize;
    const W = this.weights;
    const connected = new Uint8Array(H);
    for (let i = 0; i < V; i++) {
      const rowOffset = i * H;
      for (let j = 0; j < H; j++) {
        if (W[rowOffset + j] !== 0) connected[j] = 1;
      }
    }
    this._connected = connected;
    return connected;
  }

  /**
   * Forward pass `v -> h` (discrete integer analog of `Boltzman.query` in boltzmann.js:32-36).
   *
   * Enforces the Zeckendorf non-adjacency exclusion rule (`h[j] * h[j+1] === 0`) so that
   * adjacent Fibonacci modes never co-fire.
   *
   * @param {Uint8Array|Int32Array|number[]} vBinary - Binary visible vector of length `inputSize`
   * @param {object} [opts]
   * @param {number} [opts.topK] - Max non-adjacent Zeckendorf modes to excite (defaults to `this.resonantModes`)
   * @param {boolean} [opts.stochastic=false] - Use stochastic Golden Sigmoid sampling instead of resonant lock
   * @param {number} [opts.scaleDiv=233] - Integer temperature scale for stochastic mode
   * @param {boolean} [opts.allowNegativePeak=false] - Allow locking onto top modes even under heavy noise inhibition
   * @returns {{ result: Uint8Array, prob: Int32Array, activeIndices: number[] }}
   */
  query(vBinary, {
    topK = this.resonantModes,
    stochastic = false,
    scaleDiv = FIB_I32[13],
    allowNegativePeak = false
  } = {}) {
    const V = this.inputSize;
    const H = this.hiddenSize;
    const W = this.weights;
    const prob = new Int32Array(this.hbias);

    for (let i = 0; i < V; i++) {
      if (vBinary[i] > 0) {
        const rowOffset = i * H;
        for (let j = 0; j < H; j++) {
          prob[j] = (prob[j] + W[rowOffset + j]) | 0;
        }
      }
    }

    const result = new Uint8Array(H);
    const activeIndices = [];

    if (stochastic) {
      let prevFired = 0;
      for (let j = 0; j < H; j++) {
        if (prevFired) {
          prevFired = 0;
          continue; // Hard-core Zeckendorf exclusion
        }
        const bit = goldenSigmoidSample(prob[j], scaleDiv, this.rng);
        if (bit) {
          result[j] = 1;
          activeIndices.push(j);
          prevFired = 1;
        }
      }
      return { result, prob, activeIndices };
    }

    // Resonant Zeckendorf mode selection (hard-core lattice gas ground state)
    // Only connected hidden neurons (columns with non-zero synaptic mass) can resonate!
    const connected = this._getConnectedMask();

    let maxP = -2147483648;
    let anyConnected = false;
    for (let j = 0; j < H; j++) {
      if (connected[j]) {
        anyConnected = true;
        if (prob[j] > maxP) maxP = prob[j];
      }
    }
    if (!anyConnected || (!allowNegativePeak && maxP <= 0)) {
      return { result, prob, activeIndices };
    }

    // Golden ratio gate: F_11 / F_12 = 89 / 144 ≈ phi^-1 when maxP > 0
    const gateThresh = maxP > 0 ? (((maxP * FIB_I32[11]) / FIB_I32[12]) | 0) : -2147483648;

    const candidates = [];
    for (let j = 0; j < H; j++) {
      if (connected[j] && prob[j] >= gateThresh) candidates.push(j);
    }
    candidates.sort((a, b) => prob[b] - prob[a]);

    const blocked = new Uint8Array(H);
    let count = 0;
    for (let c = 0; c < candidates.length && count < topK; c++) {
      const j = candidates[c];
      if (!blocked[j]) {
        result[j] = 1;
        activeIndices.push(j);
        blocked[j] = 1;
        if (j > 0) blocked[j - 1] = 1;
        if (j + 1 < H) blocked[j + 1] = 1;
        count++;
      }
    }

    activeIndices.sort((a, b) => a - b);
    return { result, prob, activeIndices };
  }

  /**
   * Backward reconstruction pass `h -> v` (discrete integer analog of `Boltzman.activate` in boltzmann.js:37-42).
   *
   * @param {Uint8Array|Int32Array|number[]} hBinary - Binary hidden state of length `hiddenSize`
   * @param {object} [opts]
   * @param {boolean} [opts.stochastic=false] - Sample via pure-integer Golden Sigmoid instead of 0-threshold
   * @param {number} [opts.scaleDiv=89] - Integer temperature divisor for stochastic visible draw
   * @param {Int32Array|number[]|null} [opts.modeGains=null] - Optional integer gain per hidden column (e.g. Golden-KAN spline)
   * @returns {{ result: Uint8Array, prob: Int32Array }}
   */
  activate(hBinary, { stochastic = false, scaleDiv = FIB_I32[11], modeGains = null } = {}) {
    const V = this.inputSize;
    const H = this.hiddenSize;
    const W = this.weights;
    const prob = new Int32Array(this.vbias);

    const activeCols = [];
    for (let j = 0; j < H; j++) {
      if (hBinary[j] > 0) activeCols.push(j);
    }

    const numActive = activeCols.length;
    if (modeGains) {
      for (let i = 0; i < V; i++) {
        const rowOffset = i * H;
        let sum = prob[i];
        for (let k = 0; k < numActive; k++) {
          const j = activeCols[k];
          sum = (sum + Math.imul(W[rowOffset + j], modeGains[j])) | 0;
        }
        prob[i] = sum;
      }
    } else {
      for (let i = 0; i < V; i++) {
        const rowOffset = i * H;
        let sum = prob[i];
        for (let k = 0; k < numActive; k++) {
          sum = (sum + W[rowOffset + activeCols[k]]) | 0;
        }
        prob[i] = sum;
      }
    }

    const result = new Uint8Array(V);
    if (stochastic) {
      for (let i = 0; i < V; i++) {
        result[i] = goldenSigmoidSample(prob[i], scaleDiv, this.rng);
      }
    } else {
      for (let i = 0; i < V; i++) {
        result[i] = prob[i] > 0 ? 1 : 0;
      }
    }
    return { result, prob };
  }

  /**
   * Iteratively settles a corrupted/partial visible state into its nearest integer energy attractor
   * (`v_0 -> h_0 -> v_1 -> ... -> v_steps`).
   */
  settle(vBinary, steps = 1, queryOpts = {}) {
    let currentV = vBinary;
    let lastHidden = null;
    let lastVisProb = null;
    for (let s = 0; s < steps; s++) {
      const q = this.query(currentV, {
        ...queryOpts,
        allowNegativePeak: s === 0 ? true : Boolean(queryOpts.allowNegativePeak)
      });
      const a = this.activate(q.result);
      currentV = a.result;
      lastHidden = q;
      lastVisProb = a.prob;
    }
    return {
      result: currentV,
      prob: lastVisProb,
      hidden: lastHidden.result,
      activeIndices: lastHidden.activeIndices
    };
  }

  /**
   * One-Shot Conserved-Quantum Memory Imprinting (pure-integer 1-pass attractor encoding).
   *
   * Each variant locks onto its strongest unclaimed non-adjacent Zeckendorf carrier columns,
   * distributing a conserved positive Fibonacci quantum (`F_18 = 2584`) across active ink pixels
   * (`wPos = floor(2584 / ink)`) paired with uniform Golden background inhibition (`-F_8 = -21`).
   *
   * @param {Array<Uint8Array|number[]>} batch - Array of binary visible vectors for a single class
   * @param {object} [opts]
   * @param {number} [opts.quantumPos=2584] - Positive Fibonacci excitation mass per column (F_18 = 2584)
   * @param {number} [opts.inhibQuantum=21] - Background inhibition per non-ink pixel (F_8 = 21)
   * @param {number} [opts.modesPerSample=8] - Resonant Zeckendorf modes locked per sample (F_6 = 8)
   */
  trainOneShot(batch, {
    quantumPos = FIB_I32[18],
    inhibQuantum = FIB_I32[8],
    modesPerSample = FIB_I32[6]
  } = {}) {
    const B = batch.length;
    if (B === 0) return { imprintedColumns: 0 };

    const V = this.inputSize;
    const H = this.hiddenSize;
    const W = this.weights;

    // Competitive Zeckendorf carrier lock: each distinct handwriting variant claims its top
    // resonant non-adjacent columns so shifted strokes never blur onto the same column.
    const claimed = new Uint8Array(H);
    const colOwner = new Int32Array(H).fill(-1);
    const colCount = new Int32Array(H);
    const deltaW = new Int32Array(V * H);

    for (let b = 0; b < B; b++) {
      const v = batch[b];
      let ink = 0;
      for (let i = 0; i < V; i++) if (v[i] > 0) ink++;
      if (ink === 0) continue;

      // Score against initial Golden ternary carrier
      const prob = new Int32Array(H);
      for (let i = 0; i < V; i++) {
        if (v[i] > 0) {
          const row = i * H;
          for (let j = 0; j < H; j++) prob[j] = (prob[j] + W[row + j]) | 0;
        }
      }

      const order = Array.from({ length: H }, (_, j) => j).sort((x, y) => prob[y] - prob[x]);
      const localBlocked = new Uint8Array(H);
      const selected = [];
      // First pass: prefer unclaimed columns so distinct variants stay razor-sharp
      for (let k = 0; k < H && selected.length < modesPerSample; k++) {
        const j = order[k];
        if (!claimed[j] && !localBlocked[j]) {
          selected.push(j);
          claimed[j] = 1;
          localBlocked[j] = 1;
          if (j > 0) localBlocked[j - 1] = 1;
          if (j + 1 < H) localBlocked[j + 1] = 1;
        }
      }
      // Fallback for huge batches (B * modesPerSample > H / 2): share best resonant columns
      if (selected.length < modesPerSample) {
        for (let k = 0; k < H && selected.length < modesPerSample; k++) {
          const j = order[k];
          if (!localBlocked[j]) {
            selected.push(j);
            localBlocked[j] = 1;
            if (j > 0) localBlocked[j - 1] = 1;
            if (j + 1 < H) localBlocked[j + 1] = 1;
          }
        }
      }

      const wPos = (quantumPos / ink) | 0;
      const wNeg = inhibQuantum | 0;
      for (let s = 0; s < selected.length; s++) {
        const j = selected[s];
        colOwner[j] = b;
        colCount[j]++;
        for (let i = 0; i < V; i++) {
          deltaW[i * H + j] += v[i] > 0 ? wPos : -wNeg;
        }
      }
    }

    let imprintedColumns = 0;
    for (let j = 0; j < H; j++) {
      if (colCount[j] > 0) imprintedColumns++;
    }

    for (let idx = 0; idx < V * H; idx++) {
      const j = idx % H;
      const fires = colCount[j];
      W[idx] = fires > 0 ? ((deltaW[idx] / fires) | 0) : 0;
    }
    this._connected = null;

    return { imprintedColumns };
  }

  /**
   * One-Shot Joint Visible + Signature Associative Imprinting for Unified Brain Inference.
   *
   * Trains a specialist brain of visible length `primarySize + signatureBits.length` where:
   *  - Slice `[0 .. primarySize - 1]` holds the sensory/reconstructed image `v` (conserved
   *    Fibonacci quantum `quantumPos / ink` + `-inhibQuantum` background inhibition).
   *  - Slice `[primarySize .. V - 1]` holds a balanced binary code `signatureBits` (e.g. a
   *    Walsh–Hadamard bit signature), imprinted with symmetric bipolar integer quanta
   *    `+tagQuantum / -tagQuantum`.
   *
   * Carrier selection projects strictly over `primarySize` so querying `[v || 000...0]`
   * (with an empty zero-filled signature buffer at inference time) excites the exact same
   * Zeckendorf hidden modes and reconstructs `signatureBits` into the empty buffer!
   *
   * @param {Array<Uint8Array|number[]>} primaryBatch - Training vectors of length `primarySize`
   * @param {Uint8Array|number[]} signatureBits - Binary {0,1} signature of length `L`
   * @param {object} [opts]
   * @param {number} [opts.primarySize] - Defaults to `this.inputSize - signatureBits.length`
   * @param {number} [opts.quantumPos=2584] - Positive Fibonacci quantum for primary slice (F_18)
   * @param {number} [opts.inhibQuantum=21] - Background inhibition for primary slice (F_8)
   * @param {number} [opts.tagQuantum=55] - Symmetric bipolar quantum for signature bits (F_10)
   * @param {number} [opts.modesPerSample=1] - Non-adjacent Zeckendorf modes claimed per sample
   */
  trainJointOneShot(primaryBatch, signatureBits, {
    primarySize = this.inputSize - signatureBits.length,
    quantumPos = FIB_I32[18],
    inhibQuantum = FIB_I32[8],
    tagQuantum = FIB_I32[10],
    modesPerSample = 1
  } = {}) {
    const B = primaryBatch.length;
    const L = signatureBits.length;
    const V = this.inputSize;
    if (primarySize + L !== V) {
      throw new Error(`trainJointOneShot length mismatch: primarySize (${primarySize}) + signature (${L}) !== inputSize (${V})`);
    }
    if (B === 0) return { imprintedColumns: 0 };

    const H = this.hiddenSize;
    const W = this.weights;
    const claimed = new Uint8Array(H);
    const colCount = new Int32Array(H);
    const deltaW = new Int32Array(V * H);

    for (let b = 0; b < B; b++) {
      const v = primaryBatch[b];
      let ink = 0;
      for (let i = 0; i < primarySize; i++) if (v[i] > 0) ink++;
      if (ink === 0) continue;

      const prob = new Int32Array(H);
      for (let i = 0; i < primarySize; i++) {
        if (v[i] > 0) {
          const row = i * H;
          for (let j = 0; j < H; j++) prob[j] = (prob[j] + W[row + j]) | 0;
        }
      }

      const order = Array.from({ length: H }, (_, j) => j).sort((x, y) => prob[y] - prob[x]);
      const localBlocked = new Uint8Array(H);
      const selected = [];
      for (let k = 0; k < H && selected.length < modesPerSample; k++) {
        const j = order[k];
        if (!claimed[j] && !localBlocked[j]) {
          selected.push(j);
          claimed[j] = 1;
          localBlocked[j] = 1;
          if (j > 0) localBlocked[j - 1] = 1;
          if (j + 1 < H) localBlocked[j + 1] = 1;
        }
      }
      if (selected.length < modesPerSample) {
        for (let k = 0; k < H && selected.length < modesPerSample; k++) {
          const j = order[k];
          if (!localBlocked[j]) {
            selected.push(j);
            localBlocked[j] = 1;
            if (j > 0) localBlocked[j - 1] = 1;
            if (j + 1 < H) localBlocked[j + 1] = 1;
          }
        }
      }

      const wPos = (quantumPos / ink) | 0;
      const wNeg = inhibQuantum | 0;
      const wTag = tagQuantum | 0;
      for (let s = 0; s < selected.length; s++) {
        const j = selected[s];
        colCount[j]++;
        for (let i = 0; i < primarySize; i++) {
          deltaW[i * H + j] += v[i] > 0 ? wPos : -wNeg;
        }
        for (let t = 0; t < L; t++) {
          deltaW[(primarySize + t) * H + j] += signatureBits[t] > 0 ? wTag : -wTag;
        }
      }
    }

    let imprintedColumns = 0;
    for (let j = 0; j < H; j++) {
      if (colCount[j] > 0) imprintedColumns++;
    }

    for (let idx = 0; idx < V * H; idx++) {
      const j = idx % H;
      const fires = colCount[j];
      W[idx] = fires > 0 ? ((deltaW[idx] / fires) | 0) : 0;
    }
    this._connected = null;

    return { imprintedColumns };
  }

  /**
   * One-Shot Multi-Receptive-Field Windowed Hadamard Imprinting.
   *
   * Partitions `hiddenSize` into `numWindows = receptiveFields.length` banks (`hiddenPerBank = H / numWindows`).
   * Hidden bank `w` connects strictly to:
   *  1. Spatial pixel indices `receptiveFields[w]` inside `[0 .. primarySize - 1]`, and
   *  2. Window `w` of the Hadamard strip (`[primarySize + w * winLen .. + winLen - 1]`),
   * leaving all cross-bank synapses at `0`.
   *
   * Uses scale-invariant background inhibition `wNeg = max(13, (inhibQuantum * primarySize / rf.length) | 0)`
   * so partial-view receptive fields maintain balanced differential contrast against `+quantumPos`.
   * Because the result is a standard `GoldenBoltzmann` matrix, arbitrary subsets of specialist brains
   * compose directly via `GoldenBoltzmann.superpose`!
   *
   * @param {Array<Uint8Array|number[]>} primaryBatch
   * @param {Uint8Array|number[]} windowSignatureBits - Single window Hadamard code (e.g. length `16`)
   * @param {Array<Int32Array|number[]>} receptiveFields - Array of `numWindows` pixel index lists
   * @param {object} [opts]
   * @param {number} [opts.primarySize=784]
   * @param {number} [opts.quantumPos=2584]
   * @param {number} [opts.inhibQuantum=21]
   * @param {number} [opts.tagQuantum=55]
   */
  trainMultiReceptiveOneShot(primaryBatch, windowSignatureBits, receptiveFields, {
    primarySize = 784,
    quantumPos = FIB_I32[18],
    inhibQuantum = FIB_I32[8],
    tagQuantum = FIB_I32[10]
  } = {}) {
    const numWindows = receptiveFields.length;
    const winLen = windowSignatureBits.length;
    const expectedV = primarySize + numWindows * winLen;
    if (this.inputSize !== expectedV) {
      throw new Error(`trainMultiReceptiveOneShot expected inputSize=${expectedV}, got ${this.inputSize}`);
    }
    if (this.hiddenSize % numWindows !== 0) {
      throw new Error(`hiddenSize (${this.hiddenSize}) must be divisible by numWindows (${numWindows})`);
    }

    const H = this.hiddenSize;
    const hiddenPerBank = (H / numWindows) | 0;
    const W = this.weights;
    W.fill(0);

    let imprintedColumns = 0;

    for (let w = 0; w < numWindows; w++) {
      const rf = receptiveFields[w];
      const col0 = w * hiddenPerBank;

      // Initialize sparse ternary carrier strictly within receptive field `w`
      for (let p = 0; p < rf.length; p++) {
        const row = rf[p] * H;
        for (let j = col0; j < col0 + hiddenPerBank; j++) {
          const r = this.rng.nextMod(8);
          W[row + j] = r === 0 ? 1 : (r === 1 ? -1 : 0);
        }
      }

      const claimed = new Uint8Array(hiddenPerBank);
      const colCount = new Int32Array(hiddenPerBank);
      const deltaPatch = new Int32Array(rf.length * hiddenPerBank);
      const deltaSig = new Int32Array(winLen * hiddenPerBank);
      const wNeg = Math.max(FIB_I32[7], ((inhibQuantum * primarySize) / rf.length) | 0);
      const wTag = tagQuantum | 0;

      for (let b = 0; b < primaryBatch.length; b++) {
        const img = primaryBatch[b];
        let ink = 0;
        for (let p = 0; p < rf.length; p++) {
          if (img[rf[p]] > 0) ink++;
        }
        if (ink < 5) continue;

        const prob = new Int32Array(hiddenPerBank);
        for (let p = 0; p < rf.length; p++) {
          if (img[rf[p]] > 0) {
            const row = rf[p] * H + col0;
            for (let jj = 0; jj < hiddenPerBank; jj++) {
              prob[jj] = (prob[jj] + W[row + jj]) | 0;
            }
          }
        }

        const order = Array.from({ length: hiddenPerBank }, (_, jj) => jj).sort(
          (a, b2) => prob[b2] - prob[a]
        );
        let picked = -1;
        for (let k = 0; k < hiddenPerBank; k++) {
          if (!claimed[order[k]]) {
            picked = order[k];
            claimed[picked] = 1;
            break;
          }
        }
        if (picked < 0) picked = order[0];

        colCount[picked]++;
        const wPos = (quantumPos / ink) | 0;
        for (let p = 0; p < rf.length; p++) {
          deltaPatch[p * hiddenPerBank + picked] += img[rf[p]] > 0 ? wPos : -wNeg;
        }
        for (let t = 0; t < winLen; t++) {
          deltaSig[t * hiddenPerBank + picked] += windowSignatureBits[t] > 0 ? wTag : -wTag;
        }
      }

      for (let jj = 0; jj < hiddenPerBank; jj++) {
        if (colCount[jj] > 0) imprintedColumns++;
      }

      for (let p = 0; p < rf.length; p++) {
        const row = rf[p] * H + col0;
        for (let jj = 0; jj < hiddenPerBank; jj++) {
          const fires = colCount[jj];
          W[row + jj] = fires > 0 ? ((deltaPatch[p * hiddenPerBank + jj] / fires) | 0) : 0;
        }
      }
      const sigRow0 = primarySize + w * winLen;
      for (let t = 0; t < winLen; t++) {
        const row = (sigRow0 + t) * H + col0;
        for (let jj = 0; jj < hiddenPerBank; jj++) {
          const fires = colCount[jj];
          W[row + jj] = fires > 0 ? ((deltaSig[t * hiddenPerBank + jj] / fires) | 0) : 0;
        }
      }
    }

    this._connected = null;
    return { imprintedColumns };
  }

  /**
   * Multi-epoch Pure-Integer Contrastive Divergence (`pas - nas`), directly adapting
   * `Boltzman.trainp` (boltzmann.js:43-62) without floats:
   *  - Replaces `tf.sigmoid` with `goldenSigmoidSample`
   *  - Replaces `this.weights.add(grad).round()` (line 57) with lossless Euclidean
   *    Quotient-Remainder accumulation (`remainderW`).
   *
   * @param {Array<Uint8Array|number[]>} batch
   * @param {object} [opts]
   * @param {number} [opts.stepGain=8] - Integer numerator gain (F_6 = 8)
   * @param {number} [opts.topK] - Zeckendorf hidden sparsity
   * @returns {{ hammingError: number, meanAbsStep: number }}
   */
  trainCD(batch, { stepGain = FIB_I32[6], topK = this.resonantModes } = {}) {
    const B = batch.length;
    if (B === 0) return { hammingError: 0, meanAbsStep: 0 };

    const V = this.inputSize;
    const H = this.hiddenSize;
    const W = this.weights;
    if (!this.remainderW) {
      this.remainderW = new Int32Array(V * H);
    }
    const rem = this.remainderW;

    const pas = new Int32Array(V * H);
    const nas = new Int32Array(V * H);
    let hammingError = 0;

    for (let b = 0; b < B; b++) {
      const v0 = batch[b];
      const h0 = this.query(v0, { topK, allowNegativePeak: true }).result;
      const v1 = this.activate(h0).result;
      const h1 = this.query(v1, { topK, allowNegativePeak: true }).result;

      for (let i = 0; i < V; i++) {
        if ((v0[i] > 0 ? 1 : 0) !== v1[i]) hammingError++;
        const row = i * H;
        if (v0[i] > 0) {
          for (let j = 0; j < H; j++) if (h0[j]) pas[row + j]++;
        }
        if (v1[i] > 0) {
          for (let j = 0; j < H; j++) if (h1[j]) nas[row + j]++;
        }
      }
    }

    let totalAbsStep = 0;
    for (let idx = 0; idx < V * H; idx++) {
      const num = Math.imul(pas[idx] - nas[idx], stepGain) + rem[idx];
      const step = (num / B) | 0;
      rem[idx] = num - Math.imul(step, B);
      W[idx] = (W[idx] + step) | 0;
      totalAbsStep += step < 0 ? -step : step;
    }
    this._connected = null;

    return {
      hammingError,
      meanAbsStep: (totalAbsStep / (V * H)) | 0
    };
  }

  /**
   * Pure-integer Resonance / Harmony score (discrete analog of `boltzmann.js:117`).
   * Sums the top `topK` non-adjacent hidden mode activations regardless of common-mode DC shift,
   * giving balanced differential noise rejection across brains.
   */
  resonanceScore(vBinary, topK = this.resonantModes) {
    const { activeIndices, prob } = this.query(vBinary, { topK, allowNegativePeak: true });
    let score = 0;
    for (let k = 0; k < activeIndices.length; k++) {
      score = (score + prob[activeIndices[k]]) | 0;
    }
    return score;
  }

  /**
   * Converts a Zeckendorf hidden state `hBinary` (where `h[j] * h[j+1] === 0`)
   * into a canonical `GoldenDorf` astrolarge number `sum_{j: h[j]=1} F_{j+2}`.
   *
   * @param {Uint8Array|number[]} hBinary
   * @returns {GoldenDorf}
   */
  static hiddenToGoldenDorf(hBinary) {
    const roots = [];
    for (let j = hBinary.length - 1; j >= 0; j--) {
      if (hBinary[j] > 0) roots.push(j + 2);
    }
    const reduced = GoldenDorf.reduceZeckendorf(roots);
    const nomials = reduced.map((n) => {
      const ast = new GoldenAST();
      ast.set(1, n);
      return ast;
    });
    return new GoldenDorf(nomials, 1);
  }

  /**
   * Inverse of `hiddenToGoldenDorf`: unpacks a `GoldenDorf` state back into a binary
   * hidden vector `Uint8Array(hiddenSize)`.
   */
  static goldenDorfToHidden(dorf, hiddenSize = 3136) {
    const h = new Uint8Array(hiddenSize);
    const roots = dorf.getRoots();
    for (let k = 0; k < roots.length; k++) {
      const j = roots[k] - 2;
      if (j >= 0 && j < hiddenSize) h[j] = 1;
    }
    return h;
  }

  /**
   * Evaluates the exact arbitrary-precision `BigInt` value `G_hidden = sum_{j: h[j]=1} F_{j+2}`
   * of a hidden state vector (up to `F_3137` ≈ 2^2177 ≈ 655 decimal digits!).
   */
  static hiddenToBigInt(hBinary) {
    let maxJ = -1;
    for (let j = hBinary.length - 1; j >= 0; j--) {
      if (hBinary[j] > 0) {
        maxJ = j;
        break;
      }
    }
    if (maxJ < 0) return 0n;

    let fPrev = 1n; // F_1
    let fCurr = 1n; // F_2 (corresponds to j = 0)
    let sum = hBinary[0] > 0 ? 1n : 0n;

    for (let j = 1; j <= maxJ; j++) {
      const fNext = fPrev + fCurr; // F_{j+2}
      fPrev = fCurr;
      fCurr = fNext;
      if (hBinary[j] > 0) sum += fCurr;
    }
    return sum;
  }

  /**
   * Audio-Bus Linear Superposition (`boltzmann.js:123` in pure discrete integers):
   *   `bm.weights = brainz.slice(1).reduce((a, e) => a.add(e.weights), brainz[0].weights)`
   *
   * Sums `N` distinct `GoldenBoltzmann` weight matrices element-by-element into a SINGLE
   * `GoldenBoltzmann` instance, with optional integer track gains (`0` = mute, `1` = unity,
   * `F_k` = Fibonacci boost).
   *
   * @param {GoldenBoltzmann[]} brains - Array of trained `GoldenBoltzmann` instances of equal shape
   * @param {number[]|Int32Array|null} [trackGains=null] - Optional integer fader gain per brain (default all 1s)
   * @returns {GoldenBoltzmann} A single `GoldenBoltzmann` whose `weights` encode all unmuted states
   */
  static superpose(brains, trackGains = null) {
    if (!brains || brains.length === 0) {
      throw new Error('GoldenBoltzmann.superpose requires at least one brain.');
    }
    const V = brains[0].inputSize;
    const H = brains[0].hiddenSize;
    const master = new GoldenBoltzmann(V, H, {
      seed: 9999,
      resonantModes: brains[0].resonantModes,
      zeroInit: true
    });

    const outW = master.weights;
    const outVBias = master.vbias;
    const outHBias = master.hbias;

    for (let c = 0; c < brains.length; c++) {
      const b = brains[c];
      if (b.inputSize !== V || b.hiddenSize !== H) {
        throw new Error(`Shape mismatch at track ${c}: expected [${V}, ${H}], got [${b.inputSize}, ${b.hiddenSize}]`);
      }
      const gain = trackGains ? (trackGains[c] | 0) : 1;
      if (gain === 0) continue;

      const srcW = b.weights;
      for (let idx = 0; idx < outW.length; idx++) {
        outW[idx] = (outW[idx] + Math.imul(srcW[idx], gain)) | 0;
      }
      for (let i = 0; i < V; i++) {
        outVBias[i] = (outVBias[i] + Math.imul(b.vbias[i], gain)) | 0;
      }
      for (let j = 0; j < H; j++) {
        outHBias[j] = (outHBias[j] + Math.imul(b.hbias[j], gain)) | 0;
      }
    }

    return master;
  }

  /**
   * Collision-Repaired Fixed-Width Superposition (`GoldenBoltzmann.superposeDeconflicted`).
   *
   * Combines `N` independently trained `[V, H]` specialist brains into a SINGLE fixed-width `[V, H]`
   * `GoldenBoltzmann` matrix without growing `H`, repairing uncoordinated column collisions in 3 tiers:
   *  1. **Even Zeckendorf Relocation (`0, 2, 4, ...`)**: Relocates colliding columns via coprime
   *     Golden-Weyl open addressing onto unoccupied even slots (zero neighbor inhibition).
   *  2. **Rival-Interleaved Odd Packing (`1, 3, 5, ...`)**: Once even slots fill (`> H / 2` columns),
   *     packs remaining columns onto odd slots strictly between DIFFERENT specialist brains
   *     (`leftOwner !== c && rightOwner !== c`), doubling lossless capacity to full `H` while turning
   *     Zeckendorf `h[j]*h[j+1]=0` inhibition into cross-class competition.
   *  3. **Quantum-Conserved Prototype Coalescing (`> H` overload)**: When total active columns exceed
   *     `H` (e.g. `5,000` samples in `H = 3,136`), merges each overflow column into its highest
   *     integer dot-product twin and re-scales positive sensory weights back to `quantumPos` (`F_18`)
   *     so multi-writer cluster prototypes retain equal resonance gain alongside singletons.
   *
   * @param {GoldenBoltzmann[]} brains - Specialist brains of identical `[V, H]` shape
   * @param {object} [opts]
   * @param {number[]|Int32Array|null} [opts.trackGains=null] - Optional per-brain integer gain (`0` = mute)
   * @param {Array<Int32Array|number[]>|null} [opts.receptiveFields=null] - Optional per-bank pixel index lists
   * @param {number} [opts.numBanks] - Defaults to `receptiveFields ? receptiveFields.length : 1`
   * @param {number} [opts.primarySize] - Sensory row count (`<= V`); defaults to `784` if `V > 784` else `V`
   * @param {number} [opts.quantumPos=2584] - Conserved positive Fibonacci quantum (`F_18 = 2584`)
   * @param {number} [opts.inhibQuantum=21] - Base negative inhibition quantum (`F_8 = 21`)
   * @param {boolean} [opts.useOddSlots=true] - Enable rival-interleaved odd-column packing up to full `H`
   * @param {boolean} [opts.conserveQuantum=true] - Re-normalize positive sensory mass on coalesced prototypes
   * @returns {GoldenBoltzmann} Repaired `[V, H]` master Boltzmann machine
   */
  static superposeDeconflicted(brains, {
    trackGains = null,
    receptiveFields = null,
    numBanks = receptiveFields ? receptiveFields.length : 1,
    primarySize = brains?.[0]?.inputSize > 784 ? 784 : (brains?.[0]?.inputSize ?? 784),
    quantumPos = FIB_I32[18],
    inhibQuantum = FIB_I32[8],
    useOddSlots = true,
    conserveQuantum = true
  } = {}) {
    if (!brains || brains.length === 0) {
      throw new Error('GoldenBoltzmann.superposeDeconflicted requires at least one brain.');
    }
    const V = brains[0].inputSize;
    const H = brains[0].hiddenSize;
    if (H % numBanks !== 0) {
      throw new Error(`hiddenSize (${H}) must be divisible by numBanks (${numBanks})`);
    }

    const gcd = (a, b) => (b === 0 ? a : gcd(b, a % b));
    const coprimeStep = (mod) => {
      if (mod <= 1) return 1;
      for (let cand = FIB_I32[11]; cand >= 1; cand--) {
        const s = cand % mod;
        if (s > 0 && gcd(s, mod) === 1) return s;
      }
      return 1;
    };

    const master = new GoldenBoltzmann(V, H, {
      seed: 9999,
      resonantModes: brains[0].resonantModes,
      zeroInit: true
    });
    const outW = master.weights;
    const bankW = (H / numBanks) | 0;
    const fullPrimaryRf = !receptiveFields
      ? Int32Array.from({ length: primarySize }, (_, i) => i)
      : null;

    for (let b = 0; b < numBanks; b++) {
      const rf = receptiveFields ? receptiveFields[b] : fullPrimaryRf;
      const col0 = b * bankW;
      const halfSlots = (bankW / 2) | 0;
      const maxSlots = useOddSlots ? bankW : halfSlots;

      const slotSum = new Int32Array(V * bankW);
      const slotCount = new Int32Array(bankW);
      const slotOwner = new Int16Array(bankW).fill(-1);

      // Round-robin across unmuted brains so every active specialist gets equal slot priority
      const perBrain = brains.map((bm, c) => {
        if (bm.inputSize !== V || bm.hiddenSize !== H) {
          throw new Error(`Shape mismatch at track ${c}: expected [${V}, ${H}], got [${bm.inputSize}, ${bm.hiddenSize}]`);
        }
        const gain = trackGains ? (trackGains[c] | 0) : 1;
        if (gain <= 0) return [];
        const conn = bm._getConnectedMask();
        const list = [];
        for (let jj = 0; jj < bankW; jj++) {
          if (conn[col0 + jj]) list.push({ c, srcCol: col0 + jj, gain });
        }
        return list;
      });

      const bankCols = [];
      let maxLen = 0;
      for (let c = 0; c < perBrain.length; c++) {
        if (perBrain[c].length > maxLen) maxLen = perBrain[c].length;
      }
      for (let idx = 0; idx < maxLen; idx++) {
        for (let c = 0; c < perBrain.length; c++) {
          if (idx < perBrain[c].length) bankCols.push(perBrain[c][idx]);
        }
      }

      const stepHalf = coprimeStep(Math.max(1, halfSlots));
      let occupied = 0;
      const srcVec = new Int32Array(V);

      for (let m = 0; m < bankCols.length; m++) {
        const { c, srcCol, gain } = bankCols[m];
        const srcW = brains[c].weights;
        for (let i = 0; i < V; i++) srcVec[i] = Math.imul(srcW[i * H + srcCol], gain);

        if (occupied < halfSlots) {
          let s = (((srcCol - col0) >> 1) + c * stepHalf) % halfSlots;
          while (slotCount[s << 1] > 0) s = (s + stepHalf) % halfSlots;
          const jj = s << 1;
          slotCount[jj] = 1;
          slotOwner[jj] = c;
          occupied++;
          for (let i = 0; i < V; i++) slotSum[i * bankW + jj] = srcVec[i];
        } else if (useOddSlots && occupied < maxSlots) {
          let s = (((srcCol - col0) >> 1) + (c + 5) * stepHalf) % halfSlots;
          let chosen = -1;
          let fallback = -1;
          for (let probe = 0; probe < halfSlots; probe++) {
            const oddJ = (s << 1) + 1;
            if (oddJ < bankW && slotCount[oddJ] === 0) {
              if (fallback < 0) fallback = oddJ;
              const leftCls = slotOwner[oddJ - 1];
              const rightCls = oddJ + 1 < bankW ? slotOwner[oddJ + 1] : -1;
              if (leftCls !== c && rightCls !== c) {
                chosen = oddJ;
                break;
              }
            }
            s = (s + stepHalf) % halfSlots;
          }
          const jj = chosen >= 0 ? chosen : fallback;
          slotCount[jj] = 1;
          slotOwner[jj] = c;
          occupied++;
          for (let i = 0; i < V; i++) slotSum[i * bankW + jj] = srcVec[i];
        } else {
          let bestJ = 0;
          let bestDot = -2147483648;
          for (let jj = 0; jj < bankW; jj++) {
            const cnt = slotCount[jj];
            if (cnt === 0) continue;
            let dot = 0;
            for (let r = primarySize; r < V; r++) {
              const cur = (slotSum[r * bankW + jj] / cnt) | 0;
              dot = (dot + Math.imul(srcVec[r], cur)) | 0;
            }
            for (let p = 0; p < rf.length; p++) {
              const row = rf[p];
              const cur = (slotSum[row * bankW + jj] / cnt) | 0;
              dot = (dot + Math.imul(srcVec[row], cur)) | 0;
            }
            if (dot > bestDot) {
              bestDot = dot;
              bestJ = jj;
            }
          }
          slotCount[bestJ]++;
          for (let i = 0; i < V; i++) slotSum[i * bankW + bestJ] += srcVec[i];
        }
      }

      const wNegTarget = Math.max(FIB_I32[7], ((inhibQuantum * primarySize) / Math.max(1, rf.length)) | 0);

      for (let jj = 0; jj < bankW; jj++) {
        const cnt = slotCount[jj];
        if (cnt === 0) continue;
        const dstCol = col0 + jj;

        if (!conserveQuantum || cnt === 1) {
          for (let i = 0; i < V; i++) {
            outW[i * H + dstCol] = (slotSum[i * bankW + jj] / cnt) | 0;
          }
        } else {
          let posSum = 0;
          for (let p = 0; p < rf.length; p++) {
            const avg = (slotSum[rf[p] * bankW + jj] / cnt) | 0;
            if (avg > 0) posSum += avg;
          }
          const targetQ = quantumPos;
          for (let p = 0; p < rf.length; p++) {
            const idx = rf[p];
            const avg = (slotSum[idx * bankW + jj] / cnt) | 0;
            if (avg > 0 && posSum > 0) {
              outW[idx * H + dstCol] = Math.max(1, ((avg * targetQ) / posSum) | 0);
            } else {
              outW[idx * H + dstCol] = avg < 0 ? Math.max(-wNegTarget, avg) : -((wNegTarget >> 1) || 1);
            }
          }
          for (let r = primarySize; r < V; r++) {
            outW[r * H + dstCol] = (slotSum[r * bankW + jj] / cnt) | 0;
          }
        }
      }
    }

    master._connected = null;
    return master;
  }

  /**
   * Classifies a binary visible sample across an array of class brains via maximum integer resonance.
   *
   * @param {GoldenBoltzmann[]} brains
   * @param {Uint8Array|number[]} vBinary
   * @returns {{ predictedClass: number, scores: Int32Array }}
   */
  static classify(brains, vBinary) {
    const scores = new Int32Array(brains.length);
    let bestClass = 0;
    let bestScore = -2147483648;
    for (let c = 0; c < brains.length; c++) {
      const s = brains[c].resonanceScore(vBinary);
      scores[c] = s;
      if (s > bestScore) {
        bestScore = s;
        bestClass = c;
      }
    }
    return { predictedClass: bestClass, scores };
  }

  /**
   * Applies Codebook I asymmetric local-peak Zeckendorf inhibition (`h[j] * h[j+1] === 0`)
   * matching `mwn_boltzmann_kan_ecc.wgsl` across hidden potentials induced by `vBinary`.
   */
  inhibitLocalPeaks(vBinary, { gateThresh = 1 } = {}) {
    const H = this.hiddenSize;
    const V = this.inputSize;
    const conn = this._getConnectedMask();
    const potentials = new Int32Array(H);
    for (let j = 0; j < H; j++) {
      potentials[j] = this.hbias[j];
    }
    for (let i = 0; i < V; i++) {
      if (vBinary[i]) {
        const rowOff = i * H;
        for (let j = 0; j < H; j++) potentials[j] += this.weights[rowOff + j];
      }
    }
    const h = new Uint8Array(H);
    const gains = new Int32Array(H);
    for (let j = 0; j < H; j++) {
      const pj = potentials[j];
      if (!conn[j] || pj < gateThresh) continue;
      const pLeft = j > 0 && conn[j - 1] ? potentials[j - 1] : -2147483648;
      const pRight = j + 1 < H && conn[j + 1] ? potentials[j + 1] : -2147483648;
      if (pj > pLeft && pj >= pRight) {
        h[j] = 1;
        gains[j] = pj >= gateThresh * 2 ? FIB_I32[8] : FIB_I32[7];
      }
    }
    return { h, gains, potentials };
  }
}
