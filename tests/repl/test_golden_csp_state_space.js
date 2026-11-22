/**
 * Unified Multi-Dimensional Golden State-Space CSP Solver
 *
 * Demonstrates:
 *  1. Factored Golden State Words S(p, c) = Fixed * F_a + Sampled * F_b + Ray * F_c
 *     with exact ordinal derivative extraction and zero-false-positive bilinear
 *     collision detection C(p, c) = P(p, c) * R(p, c).
 *  2. Zero-backprop Relational Co-Occurrence Induction: discovers hard exclusion
 *     kernels from valid examples alone and transfers zero-shot across sizes
 *     (8x8 -> 10x10 N-Queens, 8-vertex -> 10-vertex Graph Coloring, 9x9 Sudoku).
 *  3. One unified pure-integer Golden Boltzmann solver (Fibonacci Boltzmann
 *     transitions + Parallel Tempering replica exchange + exact E = 0 halting)
 *     running identically across all three domains.
 */

import assert from 'node:assert/strict';
import {
  FIB_I32,
  GoldenIntRNG,
  goldenSigmoidSample,
} from '../../deep_learning/GoldenBoltzmann.js';

// ---------------------------------------------------------------------------
// 1. Exact BigInt Fibonacci Table & Multi-Dimensional Golden State Word
// ---------------------------------------------------------------------------

const FIB_BIG = (() => {
  const f = [0n, 1n];
  for (let i = 2; i <= 80; i++) f.push(f[i - 1] + f[i - 2]);
  return f;
})();

/**
 * Separated Fibonacci ordinal bands for a single (node, channel) state word:
 *   F_c = F_2  = 1            (projected move / attack ray pressure)
 *   F_b = F_25 = 75,025       (mutable sampled piece; strictly > max ray count * F_c)
 *   F_a = F_50 = 12,586,269,025 (clamped fixed piece; strictly >> F_b)
 */
const F_C = FIB_BIG[2];
const F_B = FIB_BIG[25];
const F_A = FIB_BIG[50];

const COLLISION_FIXED_UNIT = F_A * F_C;
const COLLISION_SAMPLED_UNIT = F_B * F_C;

function packStateWord(fixed, sampled, ray) {
  return BigInt(fixed) * F_A + BigInt(sampled) * F_B + BigInt(ray) * F_C;
}

function extractFixed(word) {
  return Number(word / F_A);
}

function extractSampled(word) {
  return Number((word % F_A) / F_B);
}

function extractRay(word) {
  return Number(word % F_B);
}

/**
 * Exact bilinear collision product C(p, c) = P(p, c) * R(p, c).
 *   - Empty cell (P = 0) with any number of rays (0, 1, 2, ...): 0n
 *   - Unattacked piece (R = 0): 0n
 *   - Sampled piece hit by m rays: m * F_b * F_c
 *   - Fixed piece hit by m rays:   m * F_a * F_c  (dominates sampled by ~1.67e5x)
 */
function cellCollisionEnergy(word) {
  const ray = word % F_B;
  if (ray === 0n) return 0n;
  const pieceWeight = word - ray; // Fixed * F_a + Sampled * F_b
  if (pieceWeight === 0n) return 0n;
  return pieceWeight * ray;
}

// ---------------------------------------------------------------------------
// 2. Zero-Backprop Relational Co-Occurrence Inducer
// ---------------------------------------------------------------------------

function gcd(a, b) {
  a = Math.abs(a);
  b = Math.abs(b);
  while (b !== 0) {
    const t = a % b;
    a = b;
    b = t;
  }
  return a;
}

/**
 * Primitive integer ray direction between two 2D board coordinates.
 * Size-invariant: does not hard-code "row", "col", or "diagonal".
 */
function boardRayKey(r1, c1, r2, c2) {
  const dr = r2 - r1;
  const dc = c2 - c1;
  if (dr === 0 && dc === 0) return 'self';
  const g = gcd(dr, dc);
  return `${dr / g},${dc / g}`;
}

/**
 * Discovers forbidden relational keys via exact integer zero co-occurrence
 * across valid solution examples (zero backpropagation).
 *
 * Each example provides:
 *   - activeSlots: Array<{ node, ch }>
 *   - allNodes: number
 *   - relKey(nodeA, nodeB): string | null
 */
function induceForbiddenRelations(examples, minOpportunities = 12) {
  const pairOpportunities = new Map();
  const cooccurCounts = new Map();

  for (const ex of examples) {
    // Count how often each relational key appears in the domain geometry
    for (let a = 0; a < ex.allNodes; a++) {
      for (let b = 0; b < ex.allNodes; b++) {
        if (a === b) continue;
        const k = ex.relKey(a, b);
        if (k !== null) {
          pairOpportunities.set(k, (pairOpportunities.get(k) || 0) + 1);
        }
      }
    }
    // Count exact same-channel co-occurrences among active pieces
    for (let i = 0; i < ex.activeSlots.length; i++) {
      const s1 = ex.activeSlots[i];
      for (let j = i + 1; j < ex.activeSlots.length; j++) {
        const s2 = ex.activeSlots[j];
        if (s1.ch !== s2.ch) continue;
        const k1 = ex.relKey(s1.node, s2.node);
        const k2 = ex.relKey(s2.node, s1.node);
        if (k1 !== null) cooccurCounts.set(k1, (cooccurCounts.get(k1) || 0) + 1);
        if (k2 !== null) cooccurCounts.set(k2, (cooccurCounts.get(k2) || 0) + 1);
      }
    }
  }

  const forbidden = new Set();
  for (const [k, opp] of pairOpportunities.entries()) {
    if (opp >= minOpportunities && (cooccurCounts.get(k) || 0) === 0) {
      forbidden.add(k);
    }
  }
  return { forbidden, seenCount: pairOpportunities.size };
}

/**
 * Compiles an induced set of forbidden relational keys into a sparse
 * projection operator M(node) -> Int32Array of peer nodes for ANY problem size.
 */
function compileProjectionOperator(numNodes, relKeyFn, forbiddenKeys) {
  const peers = new Array(numNodes);
  for (let a = 0; a < numNodes; a++) {
    const list = [];
    for (let b = 0; b < numNodes; b++) {
      if (a === b) continue;
      const k = relKeyFn(a, b);
      if (k !== null && forbiddenKeys.has(k)) {
        list.push(b);
      }
    }
    peers[a] = Int32Array.from(list);
  }
  return peers;
}

// ---------------------------------------------------------------------------
// 3. Unified Pure-Integer Golden Boltzmann CSP Solver
// ---------------------------------------------------------------------------

class GoldenBoltzmannReplica {
  constructor(problem, betaStep, seed) {
    this.problem = problem;
    this.numNodes = problem.numNodes;
    this.numChannels = problem.numChannels;
    this.peers = problem.peers;
    this.betaStep = betaStep; // Integer Fibonacci exponent step per conflict unit
    this.rng = new GoldenIntRNG(seed);

    const totalSlots = this.numNodes * this.numChannels;
    this.stateWords = new BigUint64Array(totalSlots);
    this.totalEnergy = 0n;

    // 1. Clamp Fixed pieces into F_a band and cast their projected rays (+F_c)
    for (const { node, ch } of problem.fixedSlots) {
      this._addPiece(node, ch, F_A);
    }

    // 2. Initialize mutable groups (1 sampled piece per group in F_b band)
    this.groups = problem.mutableGroups;
    this.activeSlotIdx = new Int32Array(this.groups.length);

    for (let g = 0; g < this.groups.length; g++) {
      const slots = this.groups[g];
      // Greedy-randomized initialization reading live Ray pressure from state words
      let bestIdx = 0;
      let bestCost = 1n << 62n;
      const start = this.rng.nextMod(slots.length);
      for (let k = 0; k < slots.length; k++) {
        const idx = (start + k) % slots.length;
        const { node, ch } = slots[idx];
        const w = this.stateWords[node * this.numChannels + ch];
        const cost = this._placementPenalty(node, ch, w);
        if (cost < bestCost) {
          bestCost = cost;
          bestIdx = idx;
          if (cost === 0n) break;
        }
      }
      this.activeSlotIdx[g] = bestIdx;
      const chosen = slots[bestIdx];
      this._addPiece(chosen.node, chosen.ch, F_B);
    }

    this.totalEnergy = this.computeTotalEnergy();
  }

  _addPiece(node, ch, bandWeight) {
    const C = this.numChannels;
    const idx = node * C + ch;
    this.stateWords[idx] += bandWeight;
    const nbrs = this.peers[node];
    for (let i = 0; i < nbrs.length; i++) {
      this.stateWords[nbrs[i] * C + ch] += F_C;
    }
  }

  _removePiece(node, ch, bandWeight) {
    const C = this.numChannels;
    const idx = node * C + ch;
    this.stateWords[idx] -= bandWeight;
    const nbrs = this.peers[node];
    for (let i = 0; i < nbrs.length; i++) {
      this.stateWords[nbrs[i] * C + ch] -= F_C;
    }
  }

  /**
   * Exact integer penalty of placing a sampled piece at (node, ch), read directly
   * from the live Golden state word S(node, ch) and peer Fixed bands.
   */
  _placementPenalty(node, ch, word) {
    const ray = word % F_B;
    const fixedHere = word / F_A;
    // Penalty from hitting an existing ray + hitting a fixed piece on this slot
    let pen = ray * COLLISION_SAMPLED_UNIT + fixedHere * COLLISION_FIXED_UNIT;
    // Also check if placing here casts a ray onto any Fixed piece in peers
    const C = this.numChannels;
    const nbrs = this.peers[node];
    for (let i = 0; i < nbrs.length; i++) {
      const peerWord = this.stateWords[nbrs[i] * C + ch];
      if (peerWord >= F_A) {
        pen += COLLISION_FIXED_UNIT;
      }
    }
    return pen;
  }

  computeTotalEnergy() {
    let sum = 0n;
    for (let i = 0; i < this.stateWords.length; i++) {
      sum += cellCollisionEnergy(this.stateWords[i]);
    }
    return sum;
  }

  /**
   * Single pure-integer conflict-directed Fibonacci Boltzmann step.
   */
  step() {
    if (this.totalEnergy === 0n) return true;

    const G = this.groups.length;
    if (G === 0) return true;

    // Collect conflicted groups directly from state words (ray(S) > 0)
    const conflicted = [];
    const C = this.numChannels;
    for (let g = 0; g < G; g++) {
      const slot = this.groups[g][this.activeSlotIdx[g]];
      const w = this.stateWords[slot.node * C + slot.ch];
      if ((w % F_B) > 0n) {
        conflicted.push(g);
      }
    }

    // 90% conflict-directed, 10% ergodic random group selection (pure integer)
    let gIdx;
    if (conflicted.length > 0 && this.rng.nextMod(10) < 9) {
      gIdx = conflicted[this.rng.nextMod(conflicted.length)];
    } else {
      gIdx = this.rng.nextMod(G);
    }

    const slots = this.groups[gIdx];
    const oldSlotIdx = this.activeSlotIdx[gIdx];
    const oldSlot = slots[oldSlotIdx];

    // Temporarily remove old sampled piece so candidate rays exclude self
    this._removePiece(oldSlot.node, oldSlot.ch, F_B);

    // Evaluate candidate integer conflict counts directly from live state words
    const nSlots = slots.length;
    const conflictCounts = new Int32Array(nSlots);
    let minConf = 1 << 30;

    for (let s = 0; s < nSlots; s++) {
      const { node, ch } = slots[s];
      const w = this.stateWords[node * C + ch];
      const rayCount = Number(w % F_B);
      let cCount = rayCount;
      // Fixed-band violations carry heavy integer penalty (16 conflict units)
      if (w >= F_A) cCount += 16;
      const nbrs = this.peers[node];
      for (let i = 0; i < nbrs.length; i++) {
        if (this.stateWords[nbrs[i] * C + ch] >= F_A) {
          cCount += 16;
        }
      }
      conflictCounts[s] = cCount;
      if (cCount < minConf) minConf = cCount;
    }

    // Pure-integer Fibonacci Boltzmann softmax over candidate slots:
    //   weight(s) = F_{clamp(ANCHOR - (cCount - minConf) * betaStep, 1, 35)}
    const ANCHOR = 26;
    const weights = new Int32Array(nSlots);
    let totalW = 0;
    for (let s = 0; s < nSlots; s++) {
      const delta = conflictCounts[s] - minConf;
      let fibIdx = ANCHOR - delta * this.betaStep;
      if (fibIdx < 1) fibIdx = 1;
      if (fibIdx > 35) fibIdx = 35;
      const wInt = FIB_I32[fibIdx];
      weights[s] = wInt;
      totalW += wInt;
    }

    let r = this.rng.nextMod(totalW);
    let chosenIdx = nSlots - 1;
    for (let s = 0; s < nSlots; s++) {
      if (r < weights[s]) {
        chosenIdx = s;
        break;
      }
      r -= weights[s];
    }

    this.activeSlotIdx[gIdx] = chosenIdx;
    const newSlot = slots[chosenIdx];
    this._addPiece(newSlot.node, newSlot.ch, F_B);

    this.totalEnergy = this.computeTotalEnergy();
    return this.totalEnergy === 0n;
  }

  getSolutionSlots() {
    const out = [...this.problem.fixedSlots];
    for (let g = 0; g < this.groups.length; g++) {
      out.push(this.groups[g][this.activeSlotIdx[g]]);
    }
    return out;
  }
}

/**
 * Parallel Tempering Golden Boltzmann Solver.
 * Runs R replicas across a Fibonacci inverse-temperature ladder and performs
 * pure-integer replica exchange until any replica hits exact E = 0n.
 */
function solveGoldenCSP(problem, options = {}) {
  const {
    maxSteps = 4000,
    swapInterval = 25,
    seed = 42,
    betaLadder = [2, 3, 5, 8, 13], // Fibonacci temperature ladder
  } = options;

  const replicas = betaLadder.map(
    (beta, idx) => new GoldenBoltzmannReplica(problem, beta, seed + idx * 7919)
  );
  const swapRng = new GoldenIntRNG(seed + 104729);

  // Check if initialization already hit E = 0n
  for (let r = 0; r < replicas.length; r++) {
    if (replicas[r].totalEnergy === 0n) {
      return {
        solved: true,
        steps: 0,
        replicaIdx: r,
        energy: 0n,
        slots: replicas[r].getSolutionSlots(),
        stateWords: replicas[r].stateWords,
      };
    }
  }

  for (let step = 1; step <= maxSteps; step++) {
    for (let r = 0; r < replicas.length; r++) {
      if (replicas[r].step()) {
        return {
          solved: true,
          steps: step,
          replicaIdx: r,
          energy: 0n,
          slots: replicas[r].getSolutionSlots(),
          stateWords: replicas[r].stateWords,
        };
      }
    }

    // Parallel Tempering replica exchange (pure-integer Golden Sigmoid acceptance)
    if (step % swapInterval === 0) {
      for (let r = 0; r < replicas.length - 1; r++) {
        const lowBeta = replicas[r];
        const highBeta = replicas[r + 1];
        // Energy in sampled-conflict units
        const eLow = Number(lowBeta.totalEnergy / COLLISION_SAMPLED_UNIT);
        const eHigh = Number(highBeta.totalEnergy / COLLISION_SAMPLED_UNIT);
        const deltaBeta = highBeta.betaStep - lowBeta.betaStep;
        const acceptAct = (eHigh - eLow) * deltaBeta * FIB_I32[10];
        if (eLow <= eHigh || goldenSigmoidSample(acceptAct, FIB_I32[13], swapRng)) {
          // Swap temperature roles (betaStep)
          const tmp = lowBeta.betaStep;
          lowBeta.betaStep = highBeta.betaStep;
          highBeta.betaStep = tmp;
        }
      }
    }
  }

  let best = replicas[0];
  for (let r = 1; r < replicas.length; r++) {
    if (replicas[r].totalEnergy < best.totalEnergy) best = replicas[r];
  }
  return {
    solved: false,
    steps: maxSteps,
    replicaIdx: -1,
    energy: best.totalEnergy,
    slots: best.getSolutionSlots(),
    stateWords: best.stateWords,
  };
}

// ---------------------------------------------------------------------------
// 4. Domain Builders & Exact Verifiers (N-Queens, Graph Coloring, Sudoku)
// ---------------------------------------------------------------------------

// Enumerate valid N-Queens solutions (used only to produce training examples & test givens)
function enumerateNQueens(N, limit = 100) {
  const sols = [];
  const cols = new Int32Array(N);
  const usedCol = new Uint8Array(N);
  const usedD1 = new Uint8Array(2 * N);
  const usedD2 = new Uint8Array(2 * N);

  function bt(r) {
    if (sols.length >= limit) return;
    if (r === N) {
      sols.push(Array.from(cols));
      return;
    }
    for (let c = 0; c < N; c++) {
      const d1 = r - c + N;
      const d2 = r + c;
      if (usedCol[c] || usedD1[d1] || usedD2[d2]) continue;
      cols[r] = c;
      usedCol[c] = usedD1[d1] = usedD2[d2] = 1;
      bt(r + 1);
      usedCol[c] = usedD1[d1] = usedD2[d2] = 0;
    }
  }
  bt(0);
  return sols;
}

function buildNQueensProblem(N, fixedQueens, forbiddenRayKeys) {
  const relKeyFn = (a, b) => boardRayKey((a / N) | 0, a % N, (b / N) | 0, b % N);
  const peers = compileProjectionOperator(N * N, relKeyFn, forbiddenRayKeys);
  const fixedRows = new Set(fixedQueens.map(([r]) => r));
  const fixedSlots = fixedQueens.map(([r, c]) => ({ node: r * N + c, ch: 0 }));

  const mutableGroups = [];
  for (let r = 0; r < N; r++) {
    if (fixedRows.has(r)) continue;
    const group = [];
    for (let c = 0; c < N; c++) {
      group.push({ node: r * N + c, ch: 0 });
    }
    mutableGroups.push(group);
  }

  return { numNodes: N * N, numChannels: 1, peers, fixedSlots, mutableGroups };
}

function verifyNQueens(N, slots, fixedQueens) {
  assert.equal(slots.length, N, 'Must place N queens');
  const queens = slots.map(({ node }) => [(node / N) | 0, node % N]);
  for (const [fr, fc] of fixedQueens) {
    assert.ok(
      queens.some(([r, c]) => r === fr && c === fc),
      `Fixed queen (${fr},${fc}) must be preserved`
    );
  }
  for (let i = 0; i < N; i++) {
    for (let j = i + 1; j < N; j++) {
      const [r1, c1] = queens[i];
      const [r2, c2] = queens[j];
      assert.notEqual(r1, r2, 'Row conflict');
      assert.notEqual(c1, c2, 'Col conflict');
      assert.notEqual(Math.abs(r1 - r2), Math.abs(c1 - c2), 'Diagonal conflict');
    }
  }
}

function buildGraphColoringProblem(numVertices, edges, fixedColors, forbiddenKeys, numColors = 3) {
  const adj = Array.from({ length: numVertices }, () => new Set());
  for (const [u, v] of edges) {
    adj[u].add(v);
    adj[v].add(u);
  }
  const relKeyFn = (a, b) => (adj[a].has(b) ? 'edge' : 'non_edge');
  const peers = compileProjectionOperator(numVertices, relKeyFn, forbiddenKeys);

  const fixedSet = new Set(fixedColors.map(([v]) => v));
  const fixedSlots = fixedColors.map(([v, c]) => ({ node: v, ch: c }));
  const mutableGroups = [];
  for (let v = 0; v < numVertices; v++) {
    if (fixedSet.has(v)) continue;
    const group = [];
    for (let c = 0; c < numColors; c++) group.push({ node: v, ch: c });
    mutableGroups.push(group);
  }
  return { numNodes: numVertices, numChannels: numColors, peers, fixedSlots, mutableGroups };
}

function verifyGraphColoring(numVertices, edges, slots, fixedColors) {
  const colorOf = new Int32Array(numVertices).fill(-1);
  for (const { node, ch } of slots) colorOf[node] = ch;
  for (let v = 0; v < numVertices; v++) assert.ok(colorOf[v] >= 0, 'Every vertex colored');
  for (const [fv, fc] of fixedColors) assert.equal(colorOf[fv], fc, 'Fixed color preserved');
  for (const [u, v] of edges) {
    assert.notEqual(colorOf[u], colorOf[v], `Edge conflict (${u},${v})`);
  }
}

function sudokuRelKey(a, b) {
  const r1 = (a / 9) | 0, c1 = a % 9, b1 = ((r1 / 3) | 0) * 3 + ((c1 / 3) | 0);
  const r2 = (b / 9) | 0, c2 = b % 9, b2 = ((r2 / 3) | 0) * 3 + ((c2 / 3) | 0);
  return `${r1 === r2 ? 1 : 0}${c1 === c2 ? 1 : 0}${b1 === b2 ? 1 : 0}`;
}

function buildSudokuProblem(grid81, forbiddenKeys) {
  const peers = compileProjectionOperator(81, sudokuRelKey, forbiddenKeys);
  const fixedSlots = [];
  const mutableGroups = [];
  for (let i = 0; i < 81; i++) {
    const val = grid81[i];
    if (val > 0) {
      fixedSlots.push({ node: i, ch: val - 1 });
    } else {
      const group = [];
      for (let d = 0; d < 9; d++) group.push({ node: i, ch: d });
      mutableGroups.push(group);
    }
  }
  return { numNodes: 81, numChannels: 9, peers, fixedSlots, mutableGroups };
}

function verifySudoku(grid81, slots) {
  const board = new Int32Array(81);
  for (const { node, ch } of slots) board[node] = ch + 1;
  for (let i = 0; i < 81; i++) {
    assert.ok(board[i] >= 1 && board[i] <= 9, 'Valid digit');
    if (grid81[i] > 0) assert.equal(board[i], grid81[i], 'Clue preserved');
  }
  for (let r = 0; r < 9; r++) {
    const seen = new Set();
    for (let c = 0; c < 9; c++) seen.add(board[r * 9 + c]);
    assert.equal(seen.size, 9, `Row ${r} valid`);
  }
  for (let c = 0; c < 9; c++) {
    const seen = new Set();
    for (let r = 0; r < 9; r++) seen.add(board[r * 9 + c]);
    assert.equal(seen.size, 9, `Col ${c} valid`);
  }
  for (let br = 0; br < 3; br++) {
    for (let bc = 0; bc < 3; bc++) {
      const seen = new Set();
      for (let dr = 0; dr < 3; dr++) {
        for (let dc = 0; dc < 3; dc++) {
          seen.add(board[(br * 3 + dr) * 9 + (bc * 3 + dc)]);
        }
      }
      assert.equal(seen.size, 9, `Box (${br},${bc}) valid`);
    }
  }
}

// ---------------------------------------------------------------------------
// 5. Run Verification Suite
// ---------------------------------------------------------------------------

console.log('=== Golden Multi-Dimensional CSP State-Space Verification ===\n');

// --- TEST 1: Ordinal Factoring & Zero-False-Positive Collision Algebra ---
{
  // Empty cell crossed by 5 attack rays -> must have 0n collision energy
  const emptyMultiRay = packStateWord(0, 0, 5);
  assert.equal(extractFixed(emptyMultiRay), 0);
  assert.equal(extractSampled(emptyMultiRay), 0);
  assert.equal(extractRay(emptyMultiRay), 5);
  assert.equal(cellCollisionEnergy(emptyMultiRay), 0n);

  // Unattacked sampled piece -> 0n collision energy
  const safeSampled = packStateWord(0, 1, 0);
  assert.equal(cellCollisionEnergy(safeSampled), 0n);

  // Sampled piece hit by 2 rays -> exact 2 * F_b * F_c
  const hitSampled = packStateWord(0, 1, 2);
  assert.equal(extractSampled(hitSampled), 1);
  assert.equal(extractRay(hitSampled), 2);
  assert.equal(cellCollisionEnergy(hitSampled), 2n * COLLISION_SAMPLED_UNIT);

  // Fixed piece hit by 1 ray -> exact F_a * F_c >> sampled conflict
  const hitFixed = packStateWord(1, 0, 1);
  assert.equal(extractFixed(hitFixed), 1);
  assert.equal(cellCollisionEnergy(hitFixed), COLLISION_FIXED_UNIT);
  assert.ok(cellCollisionEnergy(hitFixed) > 80000n * cellCollisionEnergy(hitSampled));

  console.log('PASS 1: Ordinal factoring (F_a=F_50, F_b=F_25, F_c=F_2) & exact bilinear collision algebra verified.');
}

// --- TEST 2: N-Queens (Induce on 8x8 -> Zero-Shot Transfer to 10x10) ---
{
  const sols8 = enumerateNQueens(8, 92);
  // Even-indexed solutions for induction, odd-indexed held out for testing
  const trainExamples8 = sols8.filter((_, i) => i % 2 === 0).map((cols) => ({
    allNodes: 64,
    activeSlots: cols.map((c, r) => ({ node: r * 8 + c, ch: 0 })),
    relKey: (a, b) => boardRayKey((a / 8) | 0, a % 8, (b / 8) | 0, b % 8),
  }));

  // Require >= 200 total pair opportunities across the 46 boards (~4+ per board)
  const { forbidden, seenCount } = induceForbiddenRelations(trainExamples8, 200);
  // Expect exactly the 8 primitive queen ray directions: (0,+-1), (+-1,0), (+-1,+-1)
  const expectedRays = ['0,1', '0,-1', '1,0', '-1,0', '1,1', '1,-1', '-1,1', '-1,-1'];
  assert.equal(forbidden.size, 8, `Expected 8 forbidden ray directions, got ${forbidden.size}: ${[...forbidden].join(' ')}`);
  for (const r of expectedRays) assert.ok(forbidden.has(r), `Missing induced ray ${r}`);

  // Solve 20 held-out 8x8 partial-board instances (2 fixed queens clamped in F_a)
  const testSols8 = sols8.filter((_, i) => i % 2 === 1);
  let solved8 = 0;
  let totalSteps8 = 0;
  for (let t = 0; t < 20; t++) {
    const sol = testSols8[t];
    const fixed = [[0, sol[0]], [3, sol[3]]];
    const prob = buildNQueensProblem(8, fixed, forbidden);
    const res = solveGoldenCSP(prob, { maxSteps: 1500, seed: 1000 + t * 37 });
    assert.ok(res.solved, `8x8 N-Queens instance ${t} failed`);
    verifyNQueens(8, res.slots, fixed);
    solved8++;
    totalSteps8 += res.steps;
  }

  // Zero-shot transfer to 10x10 N-Queens (NEVER seen during induction)
  const sols10 = enumerateNQueens(10, 30);
  let solved10 = 0;
  let totalSteps10 = 0;
  for (let t = 0; t < 20; t++) {
    const sol = sols10[t];
    const fixed = [[0, sol[0]], [4, sol[4]], [7, sol[7]]];
    const prob = buildNQueensProblem(10, fixed, forbidden);
    const res = solveGoldenCSP(prob, { maxSteps: 2000, seed: 5000 + t * 53 });
    assert.ok(res.solved, `10x10 N-Queens zero-shot instance ${t} failed`);
    verifyNQueens(10, res.slots, fixed);
    solved10++;
    totalSteps10 += res.steps;
  }

  // Multi-solution diversity check on 8x8 with 1 fixed queen
  const fixedOne = [[0, 0]];
  const probDiv = buildNQueensProblem(8, fixedOne, forbidden);
  const distinct = new Set();
  for (let s = 0; s < 16; s++) {
    const res = solveGoldenCSP(probDiv, { maxSteps: 1500, seed: 9000 + s * 101 });
    assert.ok(res.solved);
    verifyNQueens(8, res.slots, fixedOne);
    const key = res.slots.map((x) => x.node).sort((a, b) => a - b).join(',');
    distinct.add(key);
  }
  assert.ok(distinct.size >= 3, `Expected multi-solution diversity, got ${distinct.size}`);

  console.log(
    `PASS 2: N-Queens — induced ${forbidden.size}/${seenCount} ray directions from 8x8 (0 backprop); ` +
    `8x8: ${solved8}/20 (avg ${(totalSteps8 / 20).toFixed(1)} steps), ` +
    `10x10 zero-shot: ${solved10}/20 (avg ${(totalSteps10 / 20).toFixed(1)} steps), ` +
    `diversity: ${distinct.size} distinct solutions for fixed (0,0).`
  );
}

// --- TEST 3: Graph 3-Coloring (Induce on 8-Vertex -> Zero-Shot Transfer to 10-Vertex) ---
{
  // 8-vertex 3-colorable training examples (cube / prism-like graphs)
  const edges8 = [
    [0, 1], [1, 2], [2, 3], [3, 0],
    [4, 5], [5, 6], [6, 7], [7, 4],
    [0, 4], [1, 5], [2, 6], [3, 7],
    [0, 2], [4, 6],
  ];
  const validColorings8 = [
    [0, 1, 2, 1, 1, 2, 0, 2],
    [1, 2, 0, 2, 2, 0, 1, 0],
    [2, 0, 1, 0, 0, 1, 2, 1],
    [0, 2, 1, 2, 2, 1, 0, 1],
  ];
  const adj8 = Array.from({ length: 8 }, () => new Set());
  for (const [u, v] of edges8) { adj8[u].add(v); adj8[v].add(u); }

  const trainGC = validColorings8.map((cols) => ({
    allNodes: 8,
    activeSlots: cols.map((c, v) => ({ node: v, ch: c })),
    relKey: (a, b) => (adj8[a].has(b) ? 'edge' : 'non_edge'),
  }));

  const { forbidden } = induceForbiddenRelations(trainGC);
  assert.equal(forbidden.size, 1);
  assert.ok(forbidden.has('edge'), 'Must induce edge exclusion');

  // Zero-shot transfer to 10-vertex Petersen graph (chromatic number = 3, 15 edges)
  const petersenEdges = [
    [0, 1], [1, 2], [2, 3], [3, 4], [4, 0], // outer 5-cycle
    [5, 7], [7, 9], [9, 6], [6, 8], [8, 5], // inner 5-star
    [0, 5], [1, 6], [2, 7], [3, 8], [4, 9], // spokes
  ];

  // Plus a dense 10-vertex 3-partite graph (27 edges)
  const dense10Edges = [];
  const part = [0, 0, 0, 1, 1, 1, 2, 2, 2, 2];
  for (let u = 0; u < 10; u++) {
    for (let v = u + 1; v < 10; v++) {
      if (part[u] !== part[v]) dense10Edges.push([u, v]);
    }
  }

  let gcSolved = 0;
  let gcSteps = 0;
  const gcInstances = [
    { name: 'Petersen-10', V: 10, edges: petersenEdges, fixed: [[0, 0], [1, 1]] },
    { name: 'Petersen-10b', V: 10, edges: petersenEdges, fixed: [[0, 2], [5, 0]] },
    { name: 'Dense3Partite-10', V: 10, edges: dense10Edges, fixed: [[0, 0], [3, 1]] },
    { name: 'Dense3Partite-10b', V: 10, edges: dense10Edges, fixed: [[2, 2], [6, 0]] },
  ];

  for (let i = 0; i < gcInstances.length; i++) {
    const inst = gcInstances[i];
    const prob = buildGraphColoringProblem(inst.V, inst.edges, inst.fixed, forbidden, 3);
    const res = solveGoldenCSP(prob, { maxSteps: 1000, seed: 3000 + i * 71 });
    assert.ok(res.solved, `${inst.name} failed`);
    verifyGraphColoring(inst.V, inst.edges, res.slots, inst.fixed);
    gcSolved++;
    gcSteps += res.steps;
  }

  console.log(
    `PASS 3: Graph 3-Coloring — induced 'edge' exclusion from 8-vertex graphs; ` +
    `10-vertex zero-shot (Petersen + dense 27-edge): ${gcSolved}/${gcInstances.length} solved ` +
    `(avg ${(gcSteps / gcInstances.length).toFixed(1)} steps, 0 conflicts).`
  );
}

// --- TEST 4: 9x9 Sudoku (Induced 3-Bit Group Kernel + Same Unified Solver) ---
{
  // Valid solved Sudoku boards for zero-backprop relational induction
  const solvedBoardA = [
    5,3,4,6,7,8,9,1,2,
    6,7,2,1,9,5,3,4,8,
    1,9,8,3,4,2,5,6,7,
    8,5,9,7,6,1,4,2,3,
    4,2,6,8,5,3,7,9,1,
    7,1,3,9,2,4,8,5,6,
    9,6,1,5,3,7,2,8,4,
    2,8,7,4,1,9,6,3,5,
    3,4,5,2,8,6,1,7,9,
  ];
  const trainSudoku = [{
    allNodes: 81,
    activeSlots: solvedBoardA.map((d, i) => ({ node: i, ch: d - 1 })),
    relKey: sudokuRelKey,
  }];

  const { forbidden } = induceForbiddenRelations(trainSudoku);
  // All non-'000' 3-bit keys (sameRow, sameCol, sameBox) must be induced as forbidden
  assert.ok(!forbidden.has('000'), 'Unrelated cells must not be forbidden');
  assert.ok(forbidden.has('100') && forbidden.has('010') && forbidden.has('001'));

  const puzzles = [
    // Classic 30-clue Sudoku
    [
      5,3,0,0,7,0,0,0,0,
      6,0,0,1,9,5,0,0,0,
      0,9,8,0,0,0,0,6,0,
      8,0,0,0,6,0,0,0,3,
      4,0,0,8,0,3,0,0,1,
      7,0,0,0,2,0,0,0,6,
      0,6,0,0,0,0,2,8,0,
      0,0,0,4,1,9,0,0,5,
      0,0,0,0,8,0,0,7,9,
    ],
    // Harder 24-clue Sudoku
    [
      0,0,0,2,6,0,7,0,1,
      6,8,0,0,7,0,0,9,0,
      1,9,0,0,0,4,5,0,0,
      8,2,0,1,0,0,0,4,0,
      0,0,4,6,0,2,9,0,0,
      0,5,0,0,0,3,0,2,8,
      0,0,9,3,0,0,0,7,4,
      0,4,0,0,5,0,0,3,6,
      7,0,3,0,1,8,0,0,0,
    ],
  ];

  let sudSolved = 0;
  let sudSteps = 0;
  for (let p = 0; p < puzzles.length; p++) {
    const prob = buildSudokuProblem(puzzles[p], forbidden);
    const res = solveGoldenCSP(prob, {
      maxSteps: 12000,
      swapInterval: 30,
      betaLadder: [2, 3, 5, 8, 13, 21],
      seed: 7000 + p * 131,
    });
    assert.ok(res.solved, `Sudoku puzzle ${p} failed (best energy=${res.energy})`);
    verifySudoku(puzzles[p], res.slots);
    sudSolved++;
    sudSteps += res.steps;
  }

  console.log(
    `PASS 4: 9x9 Sudoku — induced ${forbidden.size} row/col/box exclusion keys from 1 valid board; ` +
    `${sudSolved}/${puzzles.length} puzzles solved to exact E=0 (avg ${(sudSteps / puzzles.length).toFixed(1)} steps).`
  );
}

console.log('\nALL GOLDEN CSP STATE-SPACE TESTS PASSED.');
