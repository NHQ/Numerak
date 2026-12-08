import { FIB_I32 } from './GoldenBoltzmann.js';
import { createGolayClassCodebook, popcount32 } from './GoldenECC.js';
import { goldenWindowSoftmax } from './GoldenKAN.js';

/**
 * GoldenPisanoTransformerSSM (RF-06 Pure-Integer Unimodular Foundation):
 *  1. Multi-Head Pisano-RoPE + Subductive Residual `2017` Transformer Block.
 *  2. Zero-Drift Causal Cassini-Rotor SSM over canonical pairwise-coprime moduli
 *     `CASSINI_ROTOR_MODULI = [47, 25, 13, 89, 233]` (`L_8=47`, `5^2=25`, `F_7=13`, `F_11=89`, `F_13=233`):
 *       - Fundamental Fibonacci rotor `Q = [[1, 1], [1, 0]]` (`det(Q^t) = (-1)^t mod m_c`):
 *         `lcm(pi(47)=32, pi(25)=100, pi(13)=28, pi(89)=44, pi(233)=52) === 800,800`
 *         (`2^5 * 5^2 * 7 * 11 * 13 = 800 * 1001 = CASSINI_ROTOR_LCM_PERIOD`).
 *       - Even-step symplectic rotor `R = Q^2 = [[2, 1], [1, 1]]` in `SL(2, Z/m_c Z)`
 *         (`det(R) = 2*1 - 1*1 === +1 mod m_c` identically, INV-N4):
 *         `lcm(16, 50, 14, 22, 26) === 400,400` (`= 800,800 / 2 = CASSINI_ROTOR_R_LCM_PERIOD`).
 *     (Note: historical `L_16 = 2207` had `pi(2207) = 64`, giving `1,601,600` for `Q` and `800,800` for `Q^2`;
 *     canonical `[47, 25, 13, 89, 233]` gives `800,800` for `Q` and `400,400` for `R = Q^2`.)
 *  3. Rival-Masked Extended Golay-[24, 12, 8] Contrastive Hinge Loss (reusing GoldenECC.js).
 *  4. `3,523,065`-Chord Pisano-CRT Astrolarge Associative Memory:
 *     `3 * 5 * 7 * 13 * 29 * 89 === 3,523,065` stored in only `3+5+7+13+29+89 = 146` additive slots.
 *
 * All compute paths execute strictly in exact Int32 / BigInt integer arithmetic (zero `Math.*`, zero Float64 `/`).
 */

export const PRIME_2017 = 2017;
export const CASSINI_ROTOR_MODULI = Object.freeze([47, 25, 13, 89, 233]); // L_8=47 (pi=32), 25 (pi=100), F_7=13 (pi=28), F_11=89 (pi=44), F_13=233 (pi=52)
export const CASSINI_ROTOR_LCM_PERIOD = 800800; // Joint period of Q = [[1,1],[1,0]], det(Q^t) = (-1)^t mod m_c
export const CASSINI_ROTOR_R_LCM_PERIOD = 400400; // Joint period of R = Q^2 = [[2,1],[1,1]] in SL(2, Z/m_c Z), det(R^t) = +1 mod m_c
export const ASTRO_CRT_MODULI = Object.freeze([3, 5, 7, 13, 29, 89]);
export const ASTRO_CRT_CHORD_COUNT = 3523065;

/**
 * Exact truncating conversion to BigInt integer (zero `Math.trunc`).
 */
function toExactInt(x) {
  if (typeof x === 'bigint') return x;
  if (Number.isSafeInteger(x)) return BigInt(x);
  if (!Number.isFinite(x)) {
    throw new RangeError(`Expected finite integer operand, got ${x}`);
  }
  const rem = x % 1;
  const truncated = x - rem;
  return BigInt(truncated === 0 ? 0 : truncated);
}

/**
 * Exact truncating integer quotient `trunc(num / den)` via BigInt (zero Float64 `/`).
 */
function intDivTrunc(num, den) {
  const d = toExactInt(den);
  if (d === 0n) throw new RangeError('Integer division by zero');
  return Number(toExactInt(num) / d);
}

/**
 * Exact canonical non-negative Euclidean residue `a mod m` in `[0, m - 1]`.
 */
function intModPos(a, m) {
  const mb = toExactInt(m);
  if (mb <= 0n) throw new RangeError(`Modulus must be positive, got ${m}`);
  const r = toExactInt(a) % mb;
  return Number(r < 0n ? r + mb : r);
}

/**
 * Computes the exact Pisano period `pi(m)` of `F_n mod m`.
 */
export function pisanoPeriod(m) {
  const mod = Number(toExactInt(m));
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
 * Centers an integer modulo `PRIME_2017 = 2017` into the symmetric interval `[-1008, +1008]`.
 */
export function centerMod2017(x) {
  const r = intModPos(x, PRIME_2017);
  return r > 1008 ? r - PRIME_2017 : r;
}

/**
 * Subductive Residual `2017` Highway:
 * Combines stream `x` and block delta `delta` using exact Golden subductive integer weighting mod 2017.
 */
export function subductiveResidual2017(xVec, deltaVec, { fibGainIdx = 6 } = {}) {
  const n = xVec.length;
  const out = new Int32Array(n);
  const gNum = BigInt(FIB_I32[fibGainIdx]);     // e.g. F_6 = 8
  const gDen = BigInt(FIB_I32[fibGainIdx + 1]); // e.g. F_7 = 13
  for (let i = 0; i < n; i++) {
    const scaledDelta = (toExactInt(deltaVec[i]) * gNum) / gDen;
    out[i] = centerMod2017(toExactInt(xVec[i]) + scaledDelta);
  }
  return out;
}

/**
 * Multi-Head Pisano-RoPE: exact periodic integer rotary positional embedding.
 * Each head uses a distinct Fibonacci/Lucas modulus `m_h` so head phases cycle cleanly
 * with exact period `pi(m_h)` and zero floating-point drift.
 */
export function applyPisanoRoPE(vec, position, {
  numHeads = 4,
  headModuli = [13, 29, 89, 233]
} = {}) {
  const D = vec.length;
  const twoHeads = 2 * numHeads;
  if (numHeads <= 0 || D % twoHeads !== 0) {
    throw new RangeError(`Vector dim ${D} must be divisible by 2 * numHeads (${twoHeads})`);
  }
  const headDim = intDivTrunc(D, numHeads);
  const numPairs = intDivTrunc(headDim, 2);
  const posB = toExactInt(position);
  const out = new Int32Array(D);

  for (let h = 0; h < numHeads; h++) {
    const mod = Number(toExactInt(headModuli[h % headModuli.length]));
    const period = pisanoPeriod(mod);
    const modSafe = mod > 1 ? BigInt(mod) : 1n;
    for (let pair = 0; pair < numPairs; pair++) {
      const step = intModPos(posB * BigInt(pair + 1), period);
      // Compute (F_step, F_{step+1}) mod `mod` centered around 0
      let f0 = 0;
      let f1 = 1;
      for (let t = 0; t < step; t++) {
        const fn = (f0 + f1) % mod;
        f0 = f1;
        f1 = fn;
      }
      const cB = BigInt(f1 * 2 - mod);
      const sB = BigInt(f0 * 2 - mod);
      const idx0 = h * headDim + 2 * pair;
      const idx1 = idx0 + 1;
      const uB = toExactInt(vec[idx0]);
      const vB = toExactInt(vec[idx1]);
      out[idx0] = centerMod2017((uB * cB - vB * sB) / modSafe);
      out[idx1] = centerMod2017((uB * sB + vB * cB) / modSafe);
    }
  }
  return out;
}

/**
 * Single step of the Cassini-Rotor SSM (`Q = [[1, 1], [1, 0]]`) over canonical 5-channel torus
 * moduli `[47, 25, 13, 89, 233]` (`lcm(32, 100, 28, 44, 52) = 800,800`).
 * Preserves `|det(Q^t)| = 1` (Cassini identity `det(Q^t) = (-1)^t mod m_c`) and exact period `800,800`.
 * For the strictly unimodular `SL(2, Z/m_c Z)` rotor `R = Q^2 = [[2, 1], [1, 1]]` (`det(R) = +1 mod m_c`,
 * exact joint period `400,400`), use `cassiniRotorRStep` / `advanceCassiniRotorRExact`.
 */
export function cassiniRotorStep(state, tokenDrive = 0, moduli = CASSINI_ROTOR_MODULI) {
  const C = moduli.length;
  const next = new Int32Array(C * 2);
  const driveB = toExactInt(tokenDrive);
  for (let c = 0; c < C; c++) {
    const m = moduli[c];
    const s0 = toExactInt(state[2 * c]);
    const s1 = toExactInt(state[2 * c + 1]);
    // Exact Fibonacci Q-rotor: [s0', s1'] = [s0 + s1 + drive, s0] mod m
    next[2 * c] = intModPos(s0 + s1 + driveB, m);
    next[2 * c + 1] = intModPos(s0, m);
  }
  return next;
}

/**
 * Single even-step strictly unimodular `SL(2, Z/m_c Z)` Cassini-Rotor SSM step (`R = Q^2 = [[2, 1], [1, 1]]`)
 * over canonical moduli `[47, 25, 13, 89, 233]` (`det(R) === +1 mod m_c`, exact joint period `400,400`, INV-N4).
 */
export function cassiniRotorRStep(state, tokenDrive = 0, moduli = CASSINI_ROTOR_MODULI) {
  const C = moduli.length;
  const next = new Int32Array(C * 2);
  const driveB = toExactInt(tokenDrive);
  for (let c = 0; c < C; c++) {
    const m = moduli[c];
    const s0 = toExactInt(state[2 * c]);
    const s1 = toExactInt(state[2 * c + 1]);
    // Exact symplectic R = Q^2 rotor: [s0', s1'] = [2*s0 + s1 + drive, s0 + s1] mod m
    next[2 * c] = intModPos(2n * s0 + s1 + driveB, m);
    next[2 * c + 1] = intModPos(s0 + s1, m);
  }
  return next;
}

function matMul2x2Mod(A, B, m) {
  const mB = BigInt(m);
  const a0 = BigInt(A[0]);
  const a1 = BigInt(A[1]);
  const a2 = BigInt(A[2]);
  const a3 = BigInt(A[3]);
  const b0 = BigInt(B[0]);
  const b1 = BigInt(B[1]);
  const b2 = BigInt(B[2]);
  const b3 = BigInt(B[3]);
  return [
    Number((a0 * b0 + a1 * b2) % mB),
    Number((a0 * b1 + a1 * b3) % mB),
    Number((a2 * b0 + a3 * b2) % mB),
    Number((a2 * b1 + a3 * b3) % mB)
  ];
}

/** @pg4 CODEC_PACK binary exponentiation bit decomposition */
function matPow2x2Mod(base, exp, m) {
  let res = [1 % m, 0, 0, 1 % m];
  let cur = [
    intModPos(base[0], m),
    intModPos(base[1], m),
    intModPos(base[2], m),
    intModPos(base[3], m)
  ];
  let e = toExactInt(exp);
  while (e > 0n) {
    if ((e & 1n) !== 0n) res = matMul2x2Mod(res, cur, m);
    cur = matMul2x2Mod(cur, cur, m);
    e >>= 1n;
  }
  return res;
}

/**
 * Advances the 5-channel `Q`-rotor SSM by an arbitrary `numSteps` (e.g. `800,800`)
 * via `O(log numSteps)` exact modular `Q = [[1, 1], [1, 0]]` exponentiation,
 * verifying Cassini determinant `(-1)^numSteps mod m_c` on every channel.
 */
export function advanceCassiniRotorExact(initialState, numSteps, moduli = CASSINI_ROTOR_MODULI) {
  const C = moduli.length;
  const out = new Int32Array(C * 2);
  const cassiniDeterminants = new Int32Array(C);
  const stepsB = toExactInt(numSteps);
  const expectedSign = (stepsB & 1n) === 0n ? 1 : -1; // @pg4 CODEC_PACK: parity bit

  for (let c = 0; c < C; c++) {
    const m = moduli[c];
    const Qn = matPow2x2Mod([1, 1, 1, 0], stepsB, m);
    const s0 = BigInt(intModPos(initialState[2 * c], m));
    const s1 = BigInt(intModPos(initialState[2 * c + 1], m));
    const mB = BigInt(m);
    out[2 * c] = Number((BigInt(Qn[0]) * s0 + BigInt(Qn[1]) * s1) % mB);
    out[2 * c + 1] = Number((BigInt(Qn[2]) * s0 + BigInt(Qn[3]) * s1) % mB);

    const det = intModPos(BigInt(Qn[0]) * BigInt(Qn[3]) - BigInt(Qn[1]) * BigInt(Qn[2]), m);
    const expectedMod = intModPos(expectedSign, m);
    cassiniDeterminants[c] = det === expectedMod ? expectedSign : 0;
  }
  return { state: out, cassiniDeterminants };
}

/**
 * Advances the 5-channel symplectic `R = Q^2 = [[2, 1], [1, 1]]` rotor SSM in `SL(2, Z/m_c Z)`
 * by an arbitrary `numSteps` (exact full cycle `400,400`), verifying `det(R^numSteps) === +1 mod m_c` (INV-N4).
 */
export function advanceCassiniRotorRExact(initialState, numSteps, moduli = CASSINI_ROTOR_MODULI) {
  const C = moduli.length;
  const out = new Int32Array(C * 2);
  const cassiniDeterminants = new Int32Array(C);
  const stepsB = toExactInt(numSteps);

  for (let c = 0; c < C; c++) {
    const m = moduli[c];
    const Rn = matPow2x2Mod([2, 1, 1, 1], stepsB, m);
    const s0 = BigInt(intModPos(initialState[2 * c], m));
    const s1 = BigInt(intModPos(initialState[2 * c + 1], m));
    const mB = BigInt(m);
    out[2 * c] = Number((BigInt(Rn[0]) * s0 + BigInt(Rn[1]) * s1) % mB);
    out[2 * c + 1] = Number((BigInt(Rn[2]) * s0 + BigInt(Rn[3]) * s1) % mB);

    const det = intModPos(BigInt(Rn[0]) * BigInt(Rn[3]) - BigInt(Rn[1]) * BigInt(Rn[2]), m);
    const expectedMod = intModPos(1, m);
    cassiniDeterminants[c] = det === expectedMod ? 1 : 0;
  }
  return { state: out, cassiniDeterminants };
}

/**
 * Rival-Masked Extended Golay-[24, 12, 8] Contrastive Hinge Loss & Integer Gradient.
 * Masks supervision strictly onto the active disagreement bits `M = { b : target[b] != rival[b] }`
 * (Hamming distance `d >= 8`, `d = 12` for `<= 64` classes via `GoldenECC.createGolayClassCodebook`).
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
  // @pg4 CODEC_PACK: Golay-24 codeword XOR Hamming distance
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
  const mN = Number(toExactInt(m));
  const a0 = intModPos(a, mN);
  for (let x = 1; x < mN; x++) {
    if ((a0 * x) % mN === 1) return x;
  }
  throw new Error(`No modular inverse for ${a} mod ${m}`);
}

/**
 * Creates a `3,523,065`-Chord Pisano-CRT Astrolarge Associative Memory.
 * Stores values across 6 pairwise-coprime Fibonacci/Lucas residue tables `[3, 5, 7, 13, 29, 89]`
 * (only 146 table rows total instead of 3,523,065 dense rows).
 */
export function createPisanoCRTMemory({ valueDim = 8, moduli = ASTRO_CRT_MODULI } = {}) {
  const totalChordsB = moduli.reduce((acc, m) => acc * toExactInt(m), 1n);
  const totalChords = Number(totalChordsB);
  const totalRows = moduli.reduce((acc, m) => acc + Number(toExactInt(m)), 0);
  const offsets = [];
  let cur = 0;
  for (const m of moduli) {
    offsets.push(cur);
    cur += m;
  }
  const crtWeightsB = moduli.map((m) => {
    const mB = toExactInt(m);
    const MiB = totalChordsB / mB;
    const inv = BigInt(modInverseSmall(MiB, mB));
    return MiB * inv;
  });

  const table = new Int32Array(totalRows * valueDim);

  function chordToResidues(chordKey) {
    const k = intModPos(chordKey, totalChordsB);
    return moduli.map((m) => k % m);
  }

  function residuesToChord(residues) {
    let sum = 0n;
    for (let i = 0; i < moduli.length; i++) {
      const r = BigInt(intModPos(residues[i], moduli[i]));
      sum = (sum + r * crtWeightsB[i]) % totalChordsB;
    }
    return Number(sum);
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
  const dSafe = D > 1 ? BigInt(D) : 1n;

  const ropeKeys = tokenEmbeddings.map((emb, t) => applyPisanoRoPE(emb, t + 1, { numHeads }));
  let rotorState = new Int32Array(CASSINI_ROTOR_MODULI.length * 2);
  for (let c = 0; c < CASSINI_ROTOR_MODULI.length; c++) rotorState[2 * c + 1] = 1;

  const hiddenStates = [];
  for (let t = 0; t < T; t++) {
    const q = ropeKeys[t];
    // Causal integer attention over [0 .. t] weighted by GoldenKAN softmax
    const scores = new Int32Array(t + 1);
    for (let s = 0; s <= t; s++) {
      let dot = 0n;
      for (let d = 0; d < D; d++) {
        dot += toExactInt(q[d]) * toExactInt(ropeKeys[s][d]);
      }
      scores[s] = Number(dot / dSafe) | 0;
    }
    const weights = goldenWindowSoftmax(scores);
    let weightSum = 0n;
    for (let s = 0; s <= t; s++) {
      const w = weights[s] > 1 ? weights[s] : 1;
      weightSum += BigInt(w);
    }

    const attnDelta = new Int32Array(D);
    for (let d = 0; d < D; d++) {
      let acc = 0n;
      for (let s = 0; s <= t; s++) {
        const w = weights[s] > 1 ? weights[s] : 1;
        acc += BigInt(w) * toExactInt(tokenEmbeddings[s][d]);
      }
      attnDelta[d] = Number(acc / weightSum) | 0;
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
    logits24[b] = centerMod2017(toExactInt(finalH[b % D]) * BigInt(FIB_I32[(b % 6) + 3]));
  }
  const codebook = createGolayClassCodebook(numClasses);

  return { hiddenStates, finalRotorState: rotorState, logits24, codebook };
}
