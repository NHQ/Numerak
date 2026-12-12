/**
 * Pure-Integer Golden State-Space Constraint Solver & Loop Synthesizer (`GoldenCSP`)
 *
 * Canonical library module implementing:
 *  1. Factored Fibonacci State-Word Algebra:
 *       S(p, c) = Fixed(p, c) * F_50 + Sampled(p, c) * F_25 + Ray(p, c) * F_2
 *     with exact bilinear collision energy C(p, c) = P(p, c) * R(p, c).
 *  2. Zero-Backprop Constraint Induction:
 *     - Blind flat-token zero co-occurrence (`induceBlindExclusionGraph`, `extractCliquesOfSize`)
 *     - Relational zero co-occurrence (`induceForbiddenRelations`, `compileProjectionOperator`, `boardRayKey`)
 *  3. Unified Pure-Integer Solvers:
 *     - `solveGoldenStateWordCSP`: primal-dual equilibrium cooling, primal-dual MRV,
 *       zero-allocation undo trail on `BigUint64Array` state words, and Fibonacci restarts.
 *     - `solveMazeGoldenCooling`: degree-2 dead-end cooling + linear shortest-path wave.
 *     - `synthesizeLogicLoopModel` & `evaluateLogicLoopTrace`: 2-level Gate-Coloring +
 *       Loop State Board synthesis (8/16/32-bit Adder, Subtractor, Comparator).
 */

import { GoldenIntRNG } from '../codec/GoldenGolay24.js';

export { GoldenIntRNG };

// ---------------------------------------------------------------------------
// 1. Exact Fibonacci Ordinal Bands & State-Word Algebra
// ---------------------------------------------------------------------------

export const FIB_BIG = (() => {
  const f = [0n, 1n];
  for (let i = 2; i <= 80; i++) f.push(f[i - 1] + f[i - 2]);
  return f;
})();

export const F_C = FIB_BIG[2];  // 1n (Ray / projected constraint field)
export const F_B = FIB_BIG[25]; // 75,025n (Sampled mutable piece)
export const F_A = FIB_BIG[50]; // 12,586,269,025n (Fixed clamped piece)

export function packStateWord(fixed = 0, sampled = 0, ray = 0) {
  return BigInt(fixed) * F_A + BigInt(sampled) * F_B + BigInt(ray) * F_C;
}

export function extractFixed(word) {
  return Number(word / F_A);
}

export function extractSampled(word) {
  return Number((word % F_A) / F_B);
}

export function extractRay(word) {
  return Number(word % F_B);
}

export function cellCollisionEnergy(word) {
  const ray = word % F_B;
  if (ray === 0n) return 0n;
  const pieceWeight = word - ray;
  if (pieceWeight === 0n) return 0n;
  return pieceWeight * ray;
}

export function addFixedWord(words, peers, C, node, ch) {
  words[node * C + ch] += F_A;
  const nbrs = peers[node];
  for (let i = 0; i < nbrs.length; i++) {
    words[nbrs[i] * C + ch] += F_C;
  }
}

export function removeFixedWord(words, peers, C, node, ch) {
  words[node * C + ch] -= F_A;
  const nbrs = peers[node];
  for (let i = 0; i < nbrs.length; i++) {
    words[nbrs[i] * C + ch] -= F_C;
  }
}

/**
 * Evaluates live Golden State Words for a board's fixed slots, returning exact
 * state words, per-node cool candidate counts, ray sums, and collision nodes.
 */
export function evaluateBoardStateWords(numNodes, C, peers, fixedSlots) {
  const words = new BigUint64Array(numNodes * C);
  for (let i = 0; i < fixedSlots.length; i++) {
    addFixedWord(words, peers, C, fixedSlots[i].node, fixedSlots[i].ch);
  }

  const coolCounts = new Int32Array(numNodes);
  const raySums = new Int32Array(numNodes);
  const nodeCollisions = new Uint8Array(numNodes);
  let totalCollisionEnergy = 0n;
  let conflictNodes = 0;

  for (let n = 0; n < numNodes; n++) {
    let cool = 0;
    let rays = 0;
    let hasFixedHere = false;
    let collided = false;
    for (let ch = 0; ch < C; ch++) {
      const w = words[n * C + ch];
      const r = Number(w % F_B);
      rays += r;
      if (w >= F_A) {
        hasFixedHere = true;
        if (r > 0) collided = true;
      } else if (w === 0n) {
        cool++;
      }
      totalCollisionEnergy += cellCollisionEnergy(w);
    }
    coolCounts[n] = hasFixedHere ? 1 : cool;
    raySums[n] = rays;
    if (collided || (C > 1 && !hasFixedHere && cool === 0)) {
      nodeCollisions[n] = 1;
      conflictNodes++;
    }
  }

  return {
    words,
    coolCounts,
    raySums,
    nodeCollisions,
    totalCollisionEnergy,
    conflictNodes,
  };
}

// ---------------------------------------------------------------------------
// 2. Zero-Backprop Constraint Induction (Blind Flat-Token & Relational)
// ---------------------------------------------------------------------------

/**
 * Blind flat-token zero-co-occurrence inducer (zero geometric prior).
 * Two positions (a, b) receive an inhibitory ray iff they never hold the same
 * channel value across all observed valid sequences.
 */
export function induceBlindExclusionGraph(numNodes, validSequences) {
  const cooccurred = new Uint8Array(numNodes * numNodes);

  for (let s = 0; s < validSequences.length; s++) {
    const seq = validSequences[s];
    const buckets = new Map();
    for (let i = 0; i < numNodes; i++) {
      const v = seq[i];
      let list = buckets.get(v);
      if (!list) {
        list = [];
        buckets.set(v, list);
      }
      list.push(i);
    }
    for (const list of buckets.values()) {
      for (let i = 0; i < list.length; i++) {
        const a = list[i];
        const rowOff = a * numNodes;
        for (let j = i + 1; j < list.length; j++) {
          const b = list[j];
          cooccurred[rowOff + b] = 1;
          cooccurred[b * numNodes + a] = 1;
        }
      }
    }
  }

  const peers = new Array(numNodes);
  let totalEdges = 0;
  for (let a = 0; a < numNodes; a++) {
    const rowOff = a * numNodes;
    const list = [];
    for (let b = 0; b < numNodes; b++) {
      if (a !== b && cooccurred[rowOff + b] === 0) list.push(b);
    }
    peers[a] = Int32Array.from(list);
    totalEdges += list.length;
  }
  return { peers, totalEdges };
}

/**
 * Blindly extracts all exact cliques of size `targetSize` from `peers`.
 */
export function extractCliquesOfSize(numNodes, peers, targetSize) {
  const peerSets = peers.map((arr) => new Set(arr));
  const seenKeys = new Set();
  const cliques = [];

  for (let a = 0; a < numNodes; a++) {
    const nbrsA = peers[a];
    for (let i = 0; i < nbrsA.length; i++) {
      const b = nbrsA[i];
      if (b <= a) continue;
      const common = [];
      for (let j = 0; j < nbrsA.length; j++) {
        const c = nbrsA[j];
        if (c !== b && peerSets[b].has(c)) common.push(c);
      }
      if (common.length + 2 < targetSize) continue;

      if (common.length + 2 === targetSize) {
        const members = [a, b, ...common].sort((x, y) => x - y);
        const key = members.join(',');
        if (!seenKeys.has(key)) {
          seenKeys.add(key);
          cliques.push(Int32Array.from(members));
        }
      } else {
        const boxMembers = [a, b];
        for (let m = 0; m < common.length; m++) {
          const u = common[m];
          let deg = 0;
          for (let n = 0; n < common.length; n++) {
            if (m !== n && peerSets[u].has(common[n])) deg++;
          }
          if (deg >= targetSize - 3) boxMembers.push(u);
        }
        if (boxMembers.length === targetSize) {
          boxMembers.sort((x, y) => x - y);
          const key = boxMembers.join(',');
          if (!seenKeys.has(key)) {
            seenKeys.add(key);
            cliques.push(Int32Array.from(boxMembers));
          }
        }
      }
    }
  }
  return cliques;
}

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

export function boardRayKey(r1, c1, r2, c2) {
  const dr = r2 - r1;
  const dc = c2 - c1;
  if (dr === 0 && dc === 0) return 'self';
  const g = gcd(dr, dc);
  return `${dr / g},${dc / g}`;
}

export function induceForbiddenRelations(examples, minOpportunities = 12) {
  const pairOpportunities = new Map();
  const cooccurCounts = new Map();
  for (const ex of examples) {
    for (let a = 0; a < ex.allNodes; a++) {
      for (let b = 0; b < ex.allNodes; b++) {
        if (a === b) continue;
        const k = ex.relKey(a, b);
        if (k !== null) pairOpportunities.set(k, (pairOpportunities.get(k) || 0) + 1);
      }
    }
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
    if (opp >= minOpportunities && (cooccurCounts.get(k) || 0) === 0) forbidden.add(k);
  }
  return { forbidden, seenCount: pairOpportunities.size };
}

export function compileProjectionOperator(numNodes, relKeyFn, forbiddenKeys) {
  const peers = new Array(numNodes);
  let totalEdges = 0;
  for (let a = 0; a < numNodes; a++) {
    const list = [];
    for (let b = 0; b < numNodes; b++) {
      if (a === b) continue;
      const k = relKeyFn(a, b);
      if (k !== null && forbiddenKeys.has(k)) list.push(b);
    }
    peers[a] = Int32Array.from(list);
    totalEdges += list.length;
  }
  return { peers, totalEdges };
}

// ---------------------------------------------------------------------------
// 3. Unified Pure-Integer Golden State-Word CSP Solver
// ---------------------------------------------------------------------------

/**
 * Domain-agnostic Golden State-Word CSP solver with primal-dual equilibrium
 * cooling, primal-dual MRV branching, zero-allocation undo trail on exact
 * (F_50, F_2) BigUint64Array state words, and Fibonacci restart schedule.
 */
export function solveGoldenStateWordCSP(problem, options = {}) {
  const { maxProbes = 20000, seed = 42 } = options;
  const { numNodes, numChannels: C, peers, cliques = null } = problem;
  const rng = new GoldenIntRNG(seed);
  const budget = { probes: 0, maxProbes };
  const t0 = performance.now();

  const words = new BigUint64Array(numNodes * C);
  const assignedNode = new Uint8Array(numNodes);
  for (let i = 0; i < problem.fixedSlots.length; i++) {
    const s = problem.fixedSlots[i];
    addFixedWord(words, peers, C, s.node, s.ch);
    assignedNode[s.node] = 1;
  }

  for (let i = 0; i < problem.fixedSlots.length; i++) {
    const s = problem.fixedSlots[i];
    if ((words[s.node * C + s.ch] % F_B) > 0n) {
      return {
        solved: false,
        reason: 'fixed_collision',
        probes: 0,
        cooledRoot: 0,
        ms: performance.now() - t0,
        slots: [],
      };
    }
  }

  const trailNodes = new Int32Array(numNodes);
  const trailChs = new Int32Array(numNodes);
  let trailLen = 0;

  function pushSlot(node, ch) {
    addFixedWord(words, peers, C, node, ch);
    assignedNode[node] = 1;
    trailNodes[trailLen] = node;
    trailChs[trailLen] = ch;
    trailLen++;
  }

  function undoTo(mark) {
    while (trailLen > mark) {
      trailLen--;
      const node = trailNodes[trailLen];
      const ch = trailChs[trailLen];
      removeFixedWord(words, peers, C, node, ch);
      assignedNode[node] = 0;
    }
  }

  const allGroups = problem.mutableGroups;
  const totalGroups = allGroups.length;
  const groupIsSingleNode = new Uint8Array(totalGroups);
  for (let g = 0; g < totalGroups; g++) {
    const firstNode = allGroups[g][0].node;
    let same = true;
    for (let s = 1; s < allGroups[g].length; s++) {
      if (allGroups[g][s].node !== firstNode) { same = false; break; }
    }
    groupIsSingleNode[g] = same ? 1 : 0;
  }

  function propagate(activeGroupIdxs) {
    let cur = activeGroupIdxs;
    let cooled = 0;
    let changed = true;

    while (changed) {
      changed = false;
      const next = [];

      for (let i = 0; i < cur.length; i++) {
        const gIdx = cur[i];
        const slots = allGroups[gIdx];
        if (groupIsSingleNode[gIdx] && assignedNode[slots[0].node]) continue;

        let coolCount = 0;
        let lastCool = null;
        for (let s = 0; s < slots.length; s++) {
          const slot = slots[s];
          if (words[slot.node * C + slot.ch] === 0n) {
            coolCount++;
            lastCool = slot;
            if (coolCount > 1) break;
          }
        }
        if (coolCount === 0) return { contradiction: true, cooled };
        if (coolCount === 1) {
          pushSlot(lastCool.node, lastCool.ch);
          cooled++;
          changed = true;
        } else {
          next.push(gIdx);
        }
      }
      cur = next;

      if (!changed && cur.length > 0 && cliques && cliques.length > 0) {
        for (let q = 0; q < cliques.length; q++) {
          const clique = cliques[q];
          for (let ch = 0; ch < C; ch++) {
            let alreadyFixed = false;
            let coolCount = 0;
            let onlyNode = -1;
            for (let k = 0; k < clique.length; k++) {
              const node = clique[k];
              const w = words[node * C + ch];
              if (w >= F_A) { alreadyFixed = true; break; }
              if (w === 0n && !assignedNode[node]) {
                coolCount++;
                onlyNode = node;
                if (coolCount > 1) break;
              }
            }
            if (alreadyFixed) continue;
            if (coolCount === 0) return { contradiction: true, cooled };
            if (coolCount === 1) {
              pushSlot(onlyNode, ch);
              cooled++;
              changed = true;
            }
          }
        }
      }
    }

    return { contradiction: false, active: cur, cooled };
  }

  let cooledRoot = 0;
  function recurse(activeGroupIdxs, isRoot) {
    const prop = propagate(activeGroupIdxs);
    if (isRoot) cooledRoot = prop.cooled;
    if (prop.contradiction) return false;
    const active = prop.active;
    if (active.length === 0) return true;
    if (budget.probes >= budget.maxProbes) return false;

    let bestType = 'cell';
    let bestPos = 0;
    let bestLen = 1 << 30;
    let bestSlots = null;

    for (let i = 0; i < active.length; i++) {
      const slots = allGroups[active[i]];
      const cool = [];
      for (let s = 0; s < slots.length; s++) {
        if (words[slots[s].node * C + slots[s].ch] === 0n) {
          cool.push(slots[s]);
          if (cool.length >= bestLen) break;
        }
      }
      if (cool.length === 0) return false;
      if (cool.length < bestLen) {
        bestLen = cool.length;
        bestPos = i;
        bestSlots = cool;
        if (bestLen === 2) break;
      }
    }

    if (bestLen > 2 && cliques && cliques.length > 0) {
      outer: for (let q = 0; q < cliques.length; q++) {
        const clique = cliques[q];
        for (let ch = 0; ch < C; ch++) {
          let alreadyFixed = false;
          const cand = [];
          for (let k = 0; k < clique.length; k++) {
            const node = clique[k];
            const w = words[node * C + ch];
            if (w >= F_A) { alreadyFixed = true; break; }
            if (w === 0n && !assignedNode[node]) {
              cand.push({ node, ch });
              if (cand.length >= bestLen) break;
            }
          }
          if (!alreadyFixed && cand.length >= 2 && cand.length < bestLen) {
            bestLen = cand.length;
            bestType = 'clique';
            bestSlots = cand;
            if (bestLen === 2) break outer;
          }
        }
      }
    }

    for (let i = bestSlots.length - 1; i > 0; i--) {
      const j = rng.nextMod(i + 1);
      const tmp = bestSlots[i];
      bestSlots[i] = bestSlots[j];
      bestSlots[j] = tmp;
    }

    let nextActive = active;
    if (bestType === 'cell') {
      nextActive = new Array(active.length - 1);
      for (let i = 0, out = 0; i < active.length; i++) {
        if (i !== bestPos) nextActive[out++] = active[i];
      }
    }

    for (let s = 0; s < bestSlots.length; s++) {
      budget.probes++;
      const mark = trailLen;
      pushSlot(bestSlots[s].node, bestSlots[s].ch);
      if (recurse(nextActive, false)) return true;
      undoTo(mark);
      if (budget.probes >= budget.maxProbes) return false;
    }
    return false;
  }

  const rootActive = Array.from({ length: totalGroups }, (_, i) => i);
  let totalProbesUsed = 0;
  let fibIdx = 11;
  let unsat = false;

  while (totalProbesUsed < maxProbes) {
    const slice = Math.min(Number(FIB_BIG[fibIdx]), maxProbes - totalProbesUsed);
    budget.probes = 0;
    budget.maxProbes = slice;
    undoTo(0);
    const ok = recurse(rootActive, totalProbesUsed === 0);
    totalProbesUsed += budget.probes;
    if (ok) {
      const slots = [...problem.fixedSlots];
      for (let i = 0; i < trailLen; i++) {
        slots.push({ node: trailNodes[i], ch: trailChs[i] });
      }
      return {
        solved: true,
        reason: 'exact_zero_energy',
        probes: totalProbesUsed,
        cooledRoot,
        ms: performance.now() - t0,
        slots,
      };
    }
    if (budget.probes < slice) {
      unsat = true;
      break;
    }
    if (fibIdx < 30) fibIdx++;
  }

  return {
    solved: false,
    reason: unsat ? 'unsat' : 'probe_budget',
    probes: totalProbesUsed,
    cooledRoot,
    ms: performance.now() - t0,
    slots: [],
  };
}

// ---------------------------------------------------------------------------
// 4. Grid Maze Golden Dead-End Cooling + Linear Length Potential
// ---------------------------------------------------------------------------

export function solveMazeGoldenCooling(gridArr, size) {
  const t0 = performance.now();
  const total = size * size;
  const words = new BigUint64Array(total);
  let startIdx = -1;
  let goalIdx = -1;

  for (let i = 0; i < total; i++) {
    const ch = gridArr[i];
    if (ch === 'S') { startIdx = i; words[i] = F_A + F_B; }
    else if (ch === 'G') { goalIdx = i; words[i] = F_A + F_B; }
    else if (ch === ' ') { words[i] = F_B; }
  }

  if (startIdx < 0 || goalIdx < 0) {
    return { solved: false, reason: 'missing_endpoints', path: new Set(), cooledSet: new Set(), words, ms: 0 };
  }

  const dirs = [-size, size, -1, 1];
  for (let i = 0; i < total; i++) {
    if ((words[i] % F_A) < F_B) continue;
    const c = i % size;
    for (let d = 0; d < 4; d++) {
      if (d === 2 && c === 0) continue;
      if (d === 3 && c === size - 1) continue;
      const nb = i + dirs[d];
      if (nb >= 0 && nb < total && (words[nb] % F_A) >= F_B) words[i] += F_C;
    }
  }

  const cooledSet = new Set();
  const hotQueue = [];
  for (let i = 0; i < total; i++) {
    if (words[i] < F_A && (words[i] % F_A) >= F_B && (words[i] % F_B) < 2n) hotQueue.push(i);
  }

  let head = 0;
  while (head < hotQueue.length) {
    const i = hotQueue[head++];
    if (words[i] >= F_A || (words[i] % F_A) < F_B || (words[i] % F_B) >= 2n) continue;
    words[i] -= F_B;
    cooledSet.add(i);
    const c = i % size;
    for (let d = 0; d < 4; d++) {
      if (d === 2 && c === 0) continue;
      if (d === 3 && c === size - 1) continue;
      const nb = i + dirs[d];
      if (nb >= 0 && nb < total && (words[nb] % F_A) >= F_B) {
        words[nb] -= F_C;
        if (words[nb] < F_A && (words[nb] % F_B) < 2n) hotQueue.push(nb);
      }
    }
  }

  const dist = new Int32Array(total).fill(-1);
  const parent = new Int32Array(total).fill(-1);
  const q = [startIdx];
  dist[startIdx] = 0;
  const prioDirs = [size, -1, 1, -size];
  let qh = 0;
  while (qh < q.length) {
    const u = q[qh++];
    if (u === goalIdx) break;
    const c = u % size;
    for (let d = 0; d < 4; d++) {
      const off = prioDirs[d];
      if (off === -1 && c === 0) continue;
      if (off === 1 && c === size - 1) continue;
      const v = u + off;
      if (v >= 0 && v < total && dist[v] === -1 && (words[v] % F_A) >= F_B) {
        dist[v] = dist[u] + 1;
        parent[v] = u;
        q.push(v);
      }
    }
  }

  const path = new Set();
  if (dist[goalIdx] === -1) {
    return { solved: false, reason: 'no_path', path, cooledSet, words, ms: performance.now() - t0 };
  }
  let cur = parent[goalIdx];
  while (cur !== -1 && cur !== startIdx) {
    path.add(cur);
    cur = parent[cur];
  }
  return {
    solved: true,
    reason: 'exact_shortest_path',
    pathLength: dist[goalIdx],
    cooledCells: cooledSet.size,
    path,
    cooledSet,
    words,
    ms: performance.now() - t0,
  };
}

// ---------------------------------------------------------------------------
// 5. Two-Level Logic Pathway + Loop State-Space Synthesizer
// ---------------------------------------------------------------------------

const TV_A = 0b10101010;
const TV_B = 0b11001100;
const TV_S = 0b11110000;

const LOGIC_GATE_OPS = {
  XOR: (u, v) => (u ^ v) & 0xff,
  AND: (u, v) => (u & v) & 0xff,
  OR: (u, v) => (u | v) & 0xff,
  NAND: (u, v) => (~(u & v)) & 0xff,
  NOT: (u) => (~u) & 0xff,
};

export function evalLogicTruthBit(tv, aBit, bBit, sBit) {
  const idx = (aBit & 1) | ((bBit & 1) << 1) | ((sBit & 1) << 2);
  return (tv >>> idx) & 1;
}

function formatLogicCircuit(gates, outWire, stateWire) {
  const names = ['a', 'b', 's'];
  const parts = [];
  for (let i = 0; i < gates.length; i++) {
    const g = gates[i];
    const wName = `g${i}`;
    names.push(wName);
    if (g.op === 'NOT') parts.push(`${wName}=NOT(${names[g.u]})`);
    else parts.push(`${wName}=${g.op}(${names[g.u]},${names[g.v]})`);
  }
  const outStr = outWire !== null ? `out=${names[outWire]}, ` : '';
  return `${parts.join('; ')} -> [${outStr}s_next=${names[stateWire]}]`;
}

function hasNoDeadLogicGates(gates, outputWires) {
  const used = new Uint8Array(3 + gates.length);
  for (const w of outputWires) {
    if (w !== null && w >= 0) used[w] = 1;
  }
  for (let g = gates.length - 1; g >= 0; g--) {
    if (!used[3 + g]) return false;
    const gate = gates[g];
    used[gate.u] = 1;
    if (gate.op !== 'NOT') used[gate.v] = 1;
  }
  return true;
}

export function evaluateLogicLoopTrace(pathway, A, B, bitWidth = 8, task = 'adder') {
  const steps = [];
  let s = pathway.s0;
  let outVal = 0n;
  let totalCollision = 0n;
  let conflictSteps = 0;

  const aBig = BigInt(A >>> 0);
  const bBig = BigInt(B >>> 0);
  const mask = (1n << BigInt(bitWidth)) - 1n;
  let expectedOut = 0n;
  let expectedTerm = 0;

  if (task === 'adder') {
    const sum = aBig + bBig;
    expectedOut = sum & mask;
    expectedTerm = Number((sum >> BigInt(bitWidth)) & 1n);
  } else if (task === 'subtractor') {
    expectedOut = (aBig - bBig) & mask;
    expectedTerm = aBig < bBig ? 1 : 0;
  } else if (task === 'comparator') {
    expectedOut = 0n;
    expectedTerm = aBig > bBig ? 1 : 0;
  }

  for (let t = 0; t < bitWidth; t++) {
    const aBit = Number((aBig >> BigInt(t)) & 1n);
    const bBit = Number((bBig >> BigInt(t)) & 1n);
    const sIn = s;
    const predOut = pathway.outTV !== null ? evalLogicTruthBit(pathway.outTV, aBit, bBit, sIn) : null;
    const expBit = task === 'comparator' ? null : Number((expectedOut >> BigInt(t)) & 1n);
    const mismatch = expBit !== null && predOut !== expBit;
    const word = F_A + (predOut === 1 ? F_B : 0n) + (mismatch ? F_C : 0n);
    const col = cellCollisionEnergy(word);
    if (col > 0n) {
      totalCollision += col;
      conflictSteps++;
    }
    if (predOut === 1) outVal |= (1n << BigInt(t));
    s = evalLogicTruthBit(pathway.stateTV, aBit, bBit, sIn);
    steps.push({ t, aBit, bBit, sIn, predOut, expBit, sOut: s, mismatch, word, col });
  }

  const termMismatch = s !== expectedTerm;
  const termWord = F_A + (s === 1 ? F_B : 0n) + (termMismatch ? F_C : 0n);
  const termCol = cellCollisionEnergy(termWord);
  if (termCol > 0n) {
    totalCollision += termCol;
    conflictSteps++;
  }

  return {
    steps,
    outVal,
    expectedOut,
    terminus: s,
    expectedTerm,
    termMismatch,
    termWord,
    termCol,
    totalCollision,
    conflictSteps,
  };
}

export function getBadDemoPathway() {
  const g0 = LOGIC_GATE_OPS.XOR(TV_A, TV_B);
  const g1 = LOGIC_GATE_OPS.NAND(g0, TV_S);
  return {
    s0: 0,
    outTV: g0,
    stateTV: g1,
    gates: [
      { op: 'XOR', u: 0, v: 1 },
      { op: 'NAND', u: 3, v: 2 },
    ],
    outWire: 3,
    stateWire: 4,
    description: 'g0=XOR(a,b); g1=NAND(g0,s) -> [out=g0, s_next=g1] (Non-Exit Collision Demo)',
  };
}

export function synthesizeLogicLoopModel(task = 'adder', maxSolutions = 4) {
  const t0 = performance.now();
  const rng = new GoldenIntRNG(20261120);
  const basePairs = [
    [0, 0], [1, 1], [5, 3], [13, 7],
    [15, 1], [85, 170], [255, 1], [255, 255],
    [128, 128], [42, 99], [200, 100], [19, 237],
    [3, 0], [0, 3], [129, 128], [128, 129],
    ...Array.from({ length: 16 }, () => [rng.nextMod(256), rng.nextMod(256)]),
  ];

  const examples = basePairs.map(([A, B]) => {
    if (task === 'adder') {
      return { A, B, targetOut: (A + B) & 0xff, targetTerm: (A + B) >>> 8, clampStep: true };
    }
    if (task === 'subtractor') {
      return { A, B, targetOut: (A - B) & 0xff, targetTerm: A < B ? 1 : 0, clampStep: true };
    }
    return { A, B, targetOut: 0, targetTerm: A > B ? 1 : 0, clampStep: false };
  });

  const gateTypes = task === 'adder' ? ['XOR', 'AND', 'OR'] : ['XOR', 'AND', 'OR', 'NOT'];
  const numGates = task === 'subtractor' ? 6 : 5;
  const needStepOutput = task !== 'comparator';

  const solutions = [];
  const seen = new Set();
  let tested = 0;

  const wires = new Int32Array(3 + numGates);
  wires[0] = TV_A;
  wires[1] = TV_B;
  wires[2] = TV_S;
  const gates = [];

  function collidesEntrance(outTV) {
    for (let i = 0; i < examples.length; i++) {
      const ex = examples[i];
      if (evalLogicTruthBit(outTV, ex.A & 1, ex.B & 1, 0) !== (ex.targetOut & 1)) return true;
    }
    return false;
  }

  function evalExamplesZero(outTV, stateTV) {
    for (let i = 0; i < examples.length; i++) {
      const ex = examples[i];
      let s = 0;
      for (let t = 0; t < 8; t++) {
        const aBit = (ex.A >>> t) & 1;
        const bBit = (ex.B >>> t) & 1;
        if (ex.clampStep && evalLogicTruthBit(outTV, aBit, bBit, s) !== ((ex.targetOut >>> t) & 1)) {
          return false;
        }
        s = evalLogicTruthBit(stateTV, aBit, bBit, s);
      }
      if (s !== ex.targetTerm) return false;
    }
    return true;
  }

  function expand(depth) {
    if (solutions.length >= maxSolutions) return;
    if (depth === numGates) {
      const lastW = 3 + numGates - 1;
      if (!needStepOutput) {
        if (!hasNoDeadLogicGates(gates, [lastW])) return;
        tested++;
        if (evalExamplesZero(null, wires[lastW])) {
          const desc = formatLogicCircuit(gates, null, lastW);
          if (!seen.has(desc)) {
            seen.add(desc);
            solutions.push({
              s0: 0,
              outTV: null,
              stateTV: wires[lastW],
              gates: gates.map((g) => ({ ...g })),
              outWire: null,
              stateWire: lastW,
              description: desc,
            });
          }
        }
        return;
      }

      for (let otherW = 3; otherW < lastW; otherW++) {
        for (const [outW, stateW] of [[otherW, lastW], [lastW, otherW]]) {
          if (!hasNoDeadLogicGates(gates, [outW, stateW])) continue;
          const outTV = wires[outW];
          if (collidesEntrance(outTV)) continue;
          tested++;
          if (evalExamplesZero(outTV, wires[stateW])) {
            const desc = formatLogicCircuit(gates, outW, stateW);
            if (!seen.has(desc)) {
              seen.add(desc);
              solutions.push({
                s0: 0,
                outTV,
                stateTV: wires[stateW],
                gates: gates.map((g) => ({ ...g })),
                outWire: outW,
                stateWire: stateW,
                description: desc,
              });
              if (solutions.length >= maxSolutions) return;
            }
          }
        }
      }
      return;
    }

    const avail = 3 + depth;
    for (let opIdx = 0; opIdx < gateTypes.length; opIdx++) {
      const op = gateTypes[opIdx];
      const fn = LOGIC_GATE_OPS[op];
      if (op === 'NOT') {
        for (let u = 0; u < avail; u++) {
          if (u >= 3 && gates[u - 3].op === 'NOT') continue;
          const tv = fn(wires[u]);
          if (tv === 0 || tv === 0xff) continue;
          let dup = false;
          for (let k = 0; k < avail; k++) if (wires[k] === tv) { dup = true; break; }
          if (dup) continue;
          wires[avail] = tv;
          gates.push({ op, u, v: -1 });
          expand(depth + 1);
          gates.pop();
          if (solutions.length >= maxSolutions) return;
        }
      } else {
        for (let u = 0; u < avail; u++) {
          for (let v = u + 1; v < avail; v++) {
            const tv = fn(wires[u], wires[v]);
            if (tv === 0 || tv === 0xff) continue;
            let dup = false;
            for (let k = 0; k < avail; k++) if (wires[k] === tv) { dup = true; break; }
            if (dup) continue;
            wires[avail] = tv;
            gates.push({ op, u, v });
            expand(depth + 1);
            gates.pop();
            if (solutions.length >= maxSolutions) return;
          }
        }
      }
    }
  }

  expand(0);
  return {
    task,
    numGates,
    solutions,
    tested,
    ms: performance.now() - t0,
  };
}
