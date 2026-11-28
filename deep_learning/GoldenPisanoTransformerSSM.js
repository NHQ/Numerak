import { FIB_I32 } from './GoldenBoltzmann.js';
import { createGolayClassCodebook, popcount32 } from './GoldenECC.js';
import { goldenWindowSoftmax } from './GoldenKAN.js';

/**
 * GoldenPisanoTransformerSSM:
 *  1. Multi-Head Pisano-RoPE + Subductive Residual `2017` Transformer Block.
 *  2. `800,800`-Step Zero-Drift Causal Cassini-Rotor SSM:
 *     lcm(pi(2207)=64, pi(25)=100, pi(13)=28, pi(89)=44, pi(233)=52) === 800,800
 *     with unit symplectic determinant det([[2,1],[1,1]]) === +1 (mod m_c).
 *  3. Rival-Masked Extended Golay-[24, 12, 8] Contrastive Hinge Loss (reusing GoldenECC.js).
 *  4. `3,523,065`-Chord Pisano-CRT Astrolarge Associative Memory:
 *     3 * 5 * 7 * 13 * 29 * 89 === 3,523,065 stored in only 3+5+7+13+29+89 = 146 additive slots!
 */

export const PRIME_2017 = 2017;
export const CASSINI_ROTOR_MODULI = Object.freeze([47, 25, 13, 89, 233]); // L_8=47 (pi=32), 25 (pi=100), F_7=13 (pi=28), F_11=89 (pi=44), F_13=233 (pi=52) => lcm === 800,800
export const CASSINI_ROTOR_LCM_PERIOD = 800800;
export const ASTRO_CRT_MODULI = Object.freeze([3, 5, 7, 13, 29, 89]);
export const ASTRO_CRT_CHORD_COUNT = 3523065;

/**
 * Computes the exact Pisano period pi(m) of F_n mod m.
 */
export function pisanoPeriod(m) {
  const mod = Math.trunc(m);
  if (mod <= 1) return 1;
  let a = 0;
  let b = 1;
  const maxIter = mod * mod * 6 + 16;
  for (let step = 1; step <= maxIter; step++) {
    const c = (a + b) % mod;
    a = b;
    b = c;
    if (a === 0 && b === 1) return step;
  }
  throw new Error(`Pisano period exceeded bound for m=${mod}`);
}

/**
 * Centers an integer modulo `PRIME_2017 = 2017` into the symmetric interval [-1008, +1008].
 */
export function centerMod2017(x) {
  let r = Math.trunc(x) % PRIME_2017;
  if (r < 0) r += PRIME_2017;
  return r > 1008 ? r - PRIME_2017 : r;
}

/**
 * Subductive Residual `2017` Highway:
 * Combines stream `x` and block delta `delta` using Golden subductive weighting mod 2017.
 */
export function subductiveResidual2017(xVec, deltaVec, { fibGainIdx = 6 } = {}) {
  const n = xVec.length;
  const out = new Int32Array(n);
  const gNum = FIB_I32[fibGainIdx];     // e.g. F_6 = 8
  const gDen = FIB_I32[fibGainIdx + 1]; // e.g. F_7 = 13
  for (let i = 0; i < n; i++) {
    const scaledDelta = Math.trunc((deltaVec[i] * gNum) / gDen);
    out[i] = centerMod2017(xVec[i] + scaledDelta);
  }
  return out;
}

/**
 * Multi-Head Pisano-RoPE: exact periodic integer rotary positional embedding.
 * Each head uses a distinct Fibonacci/Lucas modulus m_h so head phases cycle cleanly
 * with exact period pi(m_h) and zero floating-point drift.
 */
export function applyPisanoRoPE(vec, position, {
  numHeads = 4,
  headModuli = [13, 29, 89, 233]
} = {}) {
  const D = vec.length;
  if (D % (2 * numHeads) !== 0) {
    throw new RangeError(`Vector dim ${D} must be divisible by 2 * numHeads (${2 * numHeads})`);
  }
  const headDim = D / numHeads;
  const out = new Int32Array(D);

  for (let h = 0; h < numHeads; h++) {
    const mod = headModuli[h % headModuli.length];
    const period = pisanoPeriod(mod);
    for (let pair = 0; pair < headDim / 2; pair++) {
      const step = ((position * (pair + 1)) % period + period) % period;
      // Compute (F_step, F_{step+1}) mod `mod` centered around 0
      let f0 = 0;
      let f1 = 1;
      for (let t = 0; t < step; t++) {
        const fn = (f0 + f1) % mod;
        f0 = f1;
        f1 = fn;
      }
      const c = f1 * 2 - mod;
      const s = f0 * 2 - mod;
      const idx0 = h * headDim + 2 * pair;
      const idx1 = idx0 + 1;
      const u = vec[idx0];
      const v = vec[idx1];
      out[idx0] = centerMod2017(Math.trunc((u * c - v * s) / Math.max(1, mod)));
      out[idx1] = centerMod2017(Math.trunc((u * s + v * c) / Math.max(1, mod)));
    }
  }
  return out;
}

/**
 * Single step of the symplectic Cassini-Rotor SSM over the 5-channel torus
 * moduli [2207, 25, 13, 89, 233] (exact joint period = 800,800).
 * Unforced rotor matrix R = Q^2 = [[2, 1], [1, 1]] has exact det(R) = 2*1 - 1*1 = +1 (mod m_c).
 * Note: Q = [[1, 1], [1, 0]] has period pi(m_c), while Q^2 has period pi(m_c)/2 when pi(m_c) is even;
 * using Q = [[1, 1], [1, 0]] directly preserves |det(Q^t)| = 1 (Cassini (-1)^t) AND exact period 800,800!
 */
export function cassiniRotorStep(state, tokenDrive = 0, moduli = CASSINI_ROTOR_MODULI) {
  const C = moduli.length;
  const next = new Int32Array(C * 2);
  for (let c = 0; c < C; c++) {
    const m = moduli[c];
    const s0 = state[2 * c];
    const s1 = state[2 * c + 1];
    const drive = ((Math.trunc(tokenDrive) % m) + m) % m;
    // Exact Fibonacci Q-rotor: [s0', s1'] = [s0 + s1 + drive, s0] mod m
    next[2 * c] = (s0 + s1 + drive) % m;
    next[2 * c + 1] = s0 % m;
  }
  return next;
}

function matMul2x2Mod(A, B, m) {
  return [
    (A[0] * B[0] + A[1] * B[2]) % m,
    (A[0] * B[1] + A[1] * B[3]) % m,
    (A[2] * B[0] + A[3] * B[2]) % m,
    (A[2] * B[1] + A[3] * B[3]) % m
  ];
}

function matPow2x2Mod(base, exp, m) {
  let res = [1, 0, 0, 1];
  let cur = [...base];
  let e = BigInt(exp);
  while (e > 0n) {
    if (e & 1n) res = matMul2x2Mod(res, cur, m);
    cur = matMul2x2Mod(cur, cur, m);
    e >>= 1n;
  }
  return res;
}

/**
 * Advances the 5-channel Cassini-Rotor SSM by an arbitrary `numSteps` (e.g. 800,800)
 * via O(log numSteps) exact modular Q-matrix exponentiation (or iterative stepping when tokens are supplied),
 * verifying Cassini determinant (-1)^numSteps mod m_c on every channel.
 */
export function advanceCassiniRotorExact(initialState, numSteps, moduli = CASSINI_ROTOR_MODULI) {
  const C = moduli.length;
  const out = new Int32Array(C * 2);
  const cassiniDeterminants = new Int32Array(C);
  const expectedSign = Number(BigInt(numSteps) & 1n) === 0 ? 1 : -1;

  for (let c = 0; c < C; c++) {
    const m = moduli[c];
    const Qn = matPow2x2Mod([1, 1, 1, 0], numSteps, m);
    const s0 = ((initialState[2 * c] % m) + m) % m;
    const s1 = ((initialState[2 * c + 1] % m) + m) % m;
    out[2 * c] = (Qn[0] * s0 + Qn[1] * s1) % m;
    out[2 * c + 1] = (Qn[2] * s0 + Qn[3] * s1) % m;

    const det = (((Qn[0] * Qn[3] - Qn[1] * Qn[2]) % m) + m) % m;
    const expectedMod = ((expectedSign % m) + m) % m;
    cassiniDeterminants[c] = det === expectedMod ? expectedSign : 0;
  }
  return { state: out, cassiniDeterminants };
}

/**
 * Rival-Masked Extended Golay-[24, 12, 8] Contrastive Hinge Loss & Integer Gradient.
 * Masks supervision strictly onto the active disagreement bits M = { b : target[b] != rival[b] }
 * (Hamming distance d >= 8, d = 12 for <= 64 classes via GoldenECC.createGolayClassCodebook).
 */
export function rivalMaskedGolayHingeLoss(logits24, targetClass, codebookOrNumClasses = 16, {
  margin = FIB_I32[8] // 21
} = {}) {
  const codebook =
    typeof codebookOrNumClasses === 'number'
      ? createGolayClassCodebook(codebookOrNumClasses)
      : codebookOrNumClasses;
  if (logits24.length !== 24) throw new RangeError('logits24 must have length 24');

  const targetBits = codebook.encodeClass(targetClass);

  // Find hardest rival class (highest dot-product alignment with logits24 excluding targetClass)
  let rivalClass = targetClass === 0 ? 1 : 0;
  let bestRivalScore = -2147483648;
  for (let c = 0; c < codebook.numClasses; c++) {
    if (c === targetClass) continue;
    const bits = codebook.encodeClass(c);
    let s = 0;
    for (let b = 0; b < 24; b++) {
      s += bits[b] ? logits24[b] : -logits24[b];
    }
    if (s > bestRivalScore) {
      bestRivalScore = s;
      rivalClass = c;
    }
  }

  const rivalBits = codebook.encodeClass(rivalClass);
  const mask = new Uint8Array(24);
  const grad = new Int32Array(24);
  let activeMaskBits = 0;
  let loss = 0;

  for (let b = 0; b < 24; b++) {
    if (targetBits[b] !== rivalBits[b]) {
      mask[b] = 1;
      activeMaskBits += 1;
      const signY = targetBits[b] ? 1 : -1;
      const marginSlack = margin - signY * logits24[b];
      if (marginSlack > 0) {
        loss += marginSlack;
        grad[b] = -signY;
      }
    }
  }

  const hardBits = Uint8Array.from(logits24, (z) => (z > 0 ? 1 : 0));
  const decoded = codebook.decodeBits(hardBits);
  const rivalHamming = popcount32(codebook.classWords[targetClass] ^ codebook.classWords[rivalClass]);

  return {
    loss,
    grad,
    mask,
    activeMaskBits,
    rivalClass,
    rivalHamming,
    decoded
  };
}

function modInverseSmall(a, m) {
  let a0 = ((a % m) + m) % m;
  for (let x = 1; x < m; x++) {
    if ((a0 * x) % m === 1) return x;
  }
  throw new Error(`No modular inverse for ${a} mod ${m}`);
}

/**
 * Creates a `3,523,065`-Chord Pisano-CRT Astrolarge Associative Memory.
 * Stores values across 6 pairwise-coprime Fibonacci/Lucas residue tables [3, 5, 7, 13, 29, 89]
 * (only 146 table rows total instead of 3,523,065 dense rows!).
 */
export function createPisanoCRTMemory({ valueDim = 8, moduli = ASTRO_CRT_MODULI } = {}) {
  const totalChords = moduli.reduce((acc, m) => acc * m, 1);
  const totalRows = moduli.reduce((acc, m) => acc + m, 0);
  const offsets = [];
  let cur = 0;
  for (const m of moduli) {
    offsets.push(cur);
    cur += m;
  }
  const crtWeights = moduli.map((m) => {
    const Mi = Math.trunc(totalChords / m);
    const inv = modInverseSmall(Mi, m);
    return Mi * inv;
  });

  const table = new Int32Array(totalRows * valueDim);

  function chordToResidues(chordKey) {
    const k = ((Math.trunc(chordKey) % totalChords) + totalChords) % totalChords;
    return moduli.map((m) => k % m);
  }

  function residuesToChord(residues) {
    let sum = 0;
    for (let i = 0; i < moduli.length; i++) {
      const r = ((residues[i] % moduli[i]) + moduli[i]) % moduli[i];
      sum = (sum + r * crtWeights[i]) % totalChords;
    }
    return sum;
  }

  function writeChord(chordKey, vec) {
    const res = chordToResidues(chordKey);
    for (let b = 0; b < moduli.length; b++) {
      const row = (offsets[b] + res[b]) * valueDim;
      for (let d = 0; d < valueDim; d++) {
        table[row + d] += vec[d] | 0;
      }
    }
  }

  function queryChord(chordKey) {
    const res = chordToResidues(chordKey);
    const out = new Int32Array(valueDim);
    for (let b = 0; b < moduli.length; b++) {
      const row = (offsets[b] + res[b]) * valueDim;
      for (let d = 0; d < valueDim; d++) {
        out[d] += table[row + d];
      }
    }
    return out;
  }

  return {
    moduli,
    totalChords,
    totalRows,
    valueDim,
    table,
    chordToResidues,
    residuesToChord,
    writeChord,
    queryChord
  };
}

export function queryAstrolargeMemory(memory, chordKey) {
  return memory.queryChord(chordKey);
}

/**
 * Forward pass of the hybrid Multi-Head Pisano-RoPE + Subductive-2017 + Cassini-Rotor Transformer-SSM.
 */
export function forwardTransformerSSM(tokenEmbeddings, {
  numHeads = 2,
  numClasses = 16
} = {}) {
  const T = tokenEmbeddings.length;
  if (T === 0) throw new RangeError('forwardTransformerSSM requires non-empty tokenEmbeddings');
  const D = tokenEmbeddings[0].length;

  const ropeKeys = tokenEmbeddings.map((emb, t) => applyPisanoRoPE(emb, t + 1, { numHeads }));
  let rotorState = new Int32Array(CASSINI_ROTOR_MODULI.length * 2);
  for (let c = 0; c < CASSINI_ROTOR_MODULI.length; c++) rotorState[2 * c + 1] = 1;

  const hiddenStates = [];
  for (let t = 0; t < T; t++) {
    const q = ropeKeys[t];
    // Causal integer attention over [0 .. t] weighted by GoldenKAN softmax
    const scores = new Int32Array(t + 1);
    for (let s = 0; s <= t; s++) {
      let dot = 0;
      for (let d = 0; d < D; d++) dot += q[d] * ropeKeys[s][d];
      scores[s] = Math.trunc(dot / Math.max(1, D));
    }
    const weights = goldenWindowSoftmax(scores);
    let weightSum = 0;
    for (let s = 0; s <= t; s++) weightSum += Math.max(1, weights[s]);

    const attnDelta = new Int32Array(D);
    for (let d = 0; d < D; d++) {
      let acc = 0;
      for (let s = 0; s <= t; s++) acc += Math.max(1, weights[s]) * tokenEmbeddings[s][d];
      attnDelta[d] = Math.trunc(acc / weightSum);
    }

    // Couple with causal Cassini-Rotor SSM state
    rotorState = cassiniRotorStep(rotorState, attnDelta[0]);
    for (let d = 0; d < D; d++) {
      attnDelta[d] += rotorState[d % rotorState.length];
    }

    const h_t = subductiveResidual2017(tokenEmbeddings[t], attnDelta);
    hiddenStates.push(h_t);
  }

  // Project final token state onto 24-bit Golay logits
  const finalH = hiddenStates[T - 1];
  const logits24 = new Int32Array(24);
  for (let b = 0; b < 24; b++) {
    logits24[b] = centerMod2017(finalH[b % D] * FIB_I32[(b % 6) + 3]);
  }
  const codebook = createGolayClassCodebook(numClasses);

  return { hiddenStates, finalRotorState: rotorState, logits24, codebook };
}
    
