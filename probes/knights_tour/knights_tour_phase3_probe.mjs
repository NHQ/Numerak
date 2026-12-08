#!/usr/bin/env node
/**
 * Stage-0 R&D Study 1 Extension (Phase 3) Verification Probe:
 *   Pillar 1A: Naive Uniform Random Stop Placement Sweep (m in {1,2,3,4,6,8,12,16,24,32,48,64} on 8x8)
 *              + Parity-Aligned Random Sweep + Exact BigInt Combinatorial Probability Analysis
 *   Pillar 1B: Tour-Consistent Pre-Placed Stop Density Sweep (0%..100% on 8x8 closed & 13x13 open)
 *              across random sparse, uniform-interval, and contiguous-cluster subsampling,
 *              comparing Standard Warnsdorff vs Bidirectional Corridor + Short-BFS Solver.
 *   Pillar 2:  Board-Encircling Macro Elliptical Gearing Modulo M in {13,21,34,55,64,89,144}
 *              over Giant Fibonacci Stators Z_R in {233,377,610,987,1597},
 *              Single Global 2-Harmonic Failure Proof vs Full DFT vs Discrete Phase-Switched Macro Arcs,
 *              and Short-Chordal vs Macro-Elliptical Comparative Telemetry + SVG Generator.
 */

import assert from 'node:assert/strict';

const KNIGHT_DELTAS = [
  [1, 2], [1, -2], [-1, 2], [-1, -2],
  [2, 1], [2, -1], [-2, 1], [-2, -1],
];

const PHI = (1 + Math.sqrt(5)) / 2;
const INV_PHI = 1 / PHI;
const SQRT5 = Math.sqrt(5);
const P_TOOTH = 1.0 / SQRT5;

// ============================================================================
// Deterministic PRNG (strictly modulo-safe nextInt without Math.imul aliasing)
// ============================================================================
class SeededRng {
  constructor(seed = 0x9e3779b9) {
    this.state = seed >>> 0;
  }
  nextU32() {
    let x = this.state;
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    this.state = x >>> 0;
    return this.state;
  }
  nextInt(n) {
    if (n <= 1) return 0;
    return this.nextU32() % n;
  }
  shuffle(arr) {
    for (let i = arr.length - 1; i > 0; i--) {
      const j = this.nextInt(i + 1);
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr;
  }
}

// ============================================================================
// Multi-Word Bitboard Helpers
// ============================================================================
function makeBitboardAdj(N) {
  const V = N * N;
  const W = Math.ceil(V / 32);
  const adj = Array.from({ length: V }, () => new Uint32Array(W));
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const u = y * N + x;
      for (const [dx, dy] of KNIGHT_DELTAS) {
        const nx = x + dx;
        const ny = y + dy;
        if (nx >= 0 && nx < N && ny >= 0 && ny < N) {
          const v = ny * N + nx;
          adj[u][v >>> 5] |= (1 << (v & 31)) >>> 0;
        }
      }
    }
  }
  return { V, W, adj };
}

function popcount32(x) {
  x = x >>> 0;
  x = x - ((x >>> 1) & 0x55555555);
  x = (x & 0x33333333) + ((x >>> 2) & 0x33333333);
  return (((x + (x >>> 4)) & 0x0f0f0f0f) * 0x01010101) >>> 24;
}

function countIntersection(a, b, W) {
  let s = 0;
  for (let i = 0; i < W; i++) s += popcount32(a[i] & b[i]);
  return s;
}

function hasBit(arr, idx) {
  return ((arr[idx >>> 5] >>> (idx & 31)) & 1) !== 0;
}

function setBit(arr, idx) {
  arr[idx >>> 5] |= (1 << (idx & 31)) >>> 0;
}

function clearBit(arr, idx) {
  arr[idx >>> 5] &= ~((1 << (idx & 31)) >>> 0);
}

// ============================================================================
// Analytical Pre-Search Refutation + Bidirectional Bitboard Knight's Tour Solver
// ============================================================================
function analyzePinnedConstraints(N, closed, pinned, board) {
  const { V, W, adj } = board;
  if (closed && V % 2 === 1) {
    return { ok: false, reason: 'ODD_BOARD_PARITY_OBSTRUCTION', parityOk: false, adjOk: false };
  }

  const pinMap = new Map();
  const pinnedSquares = new Set();
  if (pinned && pinned.length > 0) {
    for (const [step, sq] of pinned) {
      if (step < 0 || step >= V || sq < 0 || sq >= V) {
        return { ok: false, reason: 'PIN_OUT_OF_RANGE', parityOk: false, adjOk: false };
      }
      if (pinMap.has(step) && pinMap.get(step) !== sq) {
        return { ok: false, reason: 'PIN_STEP_CONFLICT', parityOk: false, adjOk: false };
      }
      if (pinnedSquares.has(sq) && pinMap.get(step) !== sq) {
        return { ok: false, reason: 'DUPLICATE_PINNED_SQUARE', parityOk: false, adjOk: false };
      }
      pinMap.set(step, sq);
      pinnedSquares.add(sq);
    }
  }

  const sortedPins = [...pinMap.entries()].sort((a, b) => a[0] - b[0]);

  // Check exact parity survival (both free phase s0 in {0,1} and fixed phase s0 = 0)
  let parityFreePhaseOk = true;
  let parityFixed0Ok = true;
  for (let i = 0; i < sortedPins.length; i++) {
    const [t, q] = sortedPins[i];
    const color = ((q % N) + Math.floor(q / N)) & 1;
    if ((color ^ (t & 1)) !== 0) parityFixed0Ok = false;
  }
  if (sortedPins.length > 0) {
    const [tFirst, qFirst] = sortedPins[0];
    const firstColor = ((qFirst % N) + Math.floor(qFirst / N)) & 1;
    if (V % 2 === 1 && (firstColor ^ (tFirst & 1)) !== 0) {
      return {
        ok: false,
        reason: 'ODD_BOARD_MINORITY_PARITY',
        parityOk: false,
        parityFixed0Ok,
        adjOk: true,
        adjPairs: 0,
      };
    }
    for (let i = 0; i + 1 < sortedPins.length; i++) {
      const [ta, qa] = sortedPins[i];
      const [tb, qb] = sortedPins[i + 1];
      const dt = tb - ta;
      const xa = qa % N, ya = Math.floor(qa / N);
      const xb = qb % N, yb = Math.floor(qb / N);
      if ((((Math.abs(xb - xa) + Math.abs(yb - ya)) & 1) !== (dt & 1))) {
        parityFreePhaseOk = false;
        break;
      }
    }
  }

  // Check consecutive adjacency pairs (dt == 1 or wrap dt == 1)
  let adjPairs = 0;
  let adjOk = true;
  for (let i = 0; i + 1 < sortedPins.length; i++) {
    const [ta, qa] = sortedPins[i];
    const [tb, qb] = sortedPins[i + 1];
    if (tb - ta === 1) {
      adjPairs++;
      if (!hasBit(adj[qa], qb)) adjOk = false;
    }
  }
  if (closed && sortedPins.length >= 2) {
    const [t0, q0] = sortedPins[0];
    const [tLast, qLast] = sortedPins[sortedPins.length - 1];
    if (t0 === 0 && tLast === V - 1) {
      adjPairs++;
      if (!hasBit(adj[qLast], q0)) adjOk = false;
    }
  }

  if (!parityFreePhaseOk) {
    return {
      ok: false,
      reason: 'BIPARTITE_PARITY_MISMATCH',
      parityOk: false,
      parityFixed0Ok,
      adjOk,
      adjPairs,
    };
  }

  function minKnightDist(src, dst, maxSteps) {
    if (src === dst) return 0;
    const vis = new Uint32Array(W);
    setBit(vis, src);
    let frontier = [src];
    for (let d = 1; d <= maxSteps; d++) {
      const next = [];
      for (const u of frontier) {
        for (let w = 0; w < W; w++) {
          let word = adj[u][w] & ~vis[w];
          while (word) {
            const lsb = word & -word;
            const v = (w << 5) + (31 - Math.clz32(lsb));
            if (v === dst) return d;
            setBit(vis, v);
            next.push(v);
            word ^= lsb;
          }
        }
      }
      if (next.length === 0) return Infinity;
      frontier = next;
    }
    return maxSteps + 1;
  }

  for (let i = 0; i + 1 < sortedPins.length; i++) {
    const [ta, qa] = sortedPins[i];
    const [tb, qb] = sortedPins[i + 1];
    const dt = tb - ta;
    const xa = qa % N, ya = Math.floor(qa / N);
    const xb = qb % N, yb = Math.floor(qb / N);
    const dx = Math.abs(xb - xa);
    const dy = Math.abs(yb - ya);
    if (Math.max(dx, dy) > 2 * dt || dx + dy > 3 * dt) {
      return {
        ok: false,
        reason: 'CHEBYSHEV_MANHATTAN_LOWER_BOUND',
        parityOk: true,
        parityFixed0Ok,
        adjOk,
        adjPairs,
      };
    }
    if (dt === 1 && !hasBit(adj[qa], qb)) {
      return {
        ok: false,
        reason: 'NON_ADJACENT_CONSECUTIVE_PIN',
        parityOk: true,
        parityFixed0Ok,
        adjOk: false,
        adjPairs,
      };
    }
    if (dt <= 6 && minKnightDist(qa, qb, dt) > dt) {
      return {
        ok: false,
        reason: 'EXACT_SHORT_DISTANCE_UNREACHABLE',
        parityOk: true,
        parityFixed0Ok,
        adjOk,
        adjPairs,
      };
    }
  }

  if (closed && sortedPins.length >= 2) {
    const [t0p, q0p] = sortedPins[0];
    const [tLast, qLast] = sortedPins[sortedPins.length - 1];
    const dtWrap = V - tLast + t0p;
    if (dtWrap === 1 && !hasBit(adj[qLast], q0p)) {
      return {
        ok: false,
        reason: 'CLOSED_ENDPOINT_NOT_ADJACENT',
        parityOk: true,
        parityFixed0Ok,
        adjOk: false,
        adjPairs,
      };
    }
    if (dtWrap <= 6 && minKnightDist(qLast, q0p, dtWrap) > dtWrap) {
      return {
        ok: false,
        reason: 'EXACT_WRAP_UNREACHABLE',
        parityOk: true,
        parityFixed0Ok,
        adjOk,
        adjPairs,
      };
    }
  }

  return {
    ok: true,
    reason: 'PRECHECK_PASSED',
    parityOk: true,
    parityFixed0Ok,
    adjOk: true,
    adjPairs,
    pinMap,
    pinnedSquares,
    sortedPins,
  };
}

function solveKnightsTour(N, {
  closed = true,
  pinned = null,
  maxNodes = 50000,
  bb = null,
  reachHorizon = 6,
  useCorridor = true,
  rng = null,
} = {}) {
  const t0 = performance.now();
  const board = bb || makeBitboardAdj(N);
  const { V, W, adj } = board;
  const chk = analyzePinnedConstraints(N, closed, pinned, board);
  if (!chk.ok) {
    return {
      solved: false,
      precheckFailed: true,
      reason: chk.reason,
      analysis: chk,
      nodes: 0,
      elapsedMs: +(performance.now() - t0).toFixed(3),
      tour: null,
    };
  }
  const { pinMap, pinnedSquares, sortedPins } = chk;

  const tour = new Int32Array(V).fill(-1);
  const unvisitedFree = new Uint32Array(W);
  const allUnvisited = new Uint32Array(W);
  for (let sq = 0; sq < V; sq++) {
    if (!pinnedSquares.has(sq)) setBit(unvisitedFree, sq);
  }
  for (const [step, sq] of pinMap) {
    tour[step] = sq;
    if (step > 0) setBit(allUnvisited, sq);
  }
  for (let i = 0; i < W; i++) allUnvisited[i] |= unvisitedFree[i];

  const center = (N - 1) / 2;
  const dist2Center = new Float64Array(V);
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      dist2Center[y * N + x] = (x - center) ** 2 + (y - center) ** 2;
    }
  }
  const randJitter = rng ? Float64Array.from({ length: V }, () => rng.nextU32() / 4294967296) : null;

  const nextPinStep = new Int32Array(V).fill(-1);
  let nxt = -1;
  for (let t = V - 1; t >= 0; t--) {
    if (pinMap.has(t)) nxt = t;
    nextPinStep[t] = nxt;
  }

  function backwardReachMask(targetSq, steps, allowedMask) {
    let curMask = new Uint32Array(W);
    setBit(curMask, targetSq);
    for (let s = 0; s < steps; s++) {
      const nextMask = new Uint32Array(W);
      for (let w = 0; w < W; w++) {
        let word = curMask[w];
        while (word) {
          const lsb = word & -word;
          const u = (w << 5) + (31 - Math.clz32(lsb));
          word ^= lsb;
          for (let k = 0; k < W; k++) {
            nextMask[k] |= adj[u][k] & allowedMask[k];
          }
        }
      }
      curMask = nextMask;
    }
    return curMask;
  }

  const corridorPool = new Uint32Array(W);
  const futurePool = new Uint32Array(W);
  let nodes = 0;

  function dfs(t, cur) {
    if (nodes >= maxNodes) return false;
    nodes++;
    if (t === V) {
      return !closed || hasBit(adj[cur], tour[0]);
    }

    if (pinMap.has(t)) {
      const target = tour[t];
      if (!hasBit(adj[cur], target)) return false;
      clearBit(allUnvisited, target);
      const ok = dfs(t + 1, target);
      setBit(allUnvisited, target);
      return ok;
    }

    const pStep = nextPinStep[t];
    const pSq = pStep >= 0 ? tour[pStep] : -1;
    const remToPin = pStep >= 0 ? (pStep - t) : -1;

    let forbiddenAsNonFinal = -1;
    if (closed && !pinMap.has(V - 1) && t < V - 1) {
      const startDeg = countIntersection(adj[tour[0]], allUnvisited, W);
      if (startDeg === 0) return false;
      if (startDeg === 1) {
        for (let w = 0; w < W; w++) {
          const word = adj[tour[0]][w] & allUnvisited[w];
          if (word) {
            forbiddenAsNonFinal = (w << 5) + (31 - Math.clz32(word & -word));
            break;
          }
        }
      }
    }

    if (useCorridor) {
      for (let i = 0; i < W; i++) corridorPool[i] = allUnvisited[i];
      setBit(corridorPool, cur);
      if (closed && !pinMap.has(V - 1)) setBit(corridorPool, tour[0]);
      const minDegNeeded = (closed || pinMap.has(V - 1)) ? 2 : 1;
      for (let w = 0; w < W; w++) {
        let word = unvisitedFree[w];
        while (word) {
          const lsb = word & -word;
          const u = (w << 5) + (31 - Math.clz32(lsb));
          word ^= lsb;
          if (countIntersection(adj[u], corridorPool, W) < minDegNeeded) return false;
        }
      }
    }

    let reachFilter = null;
    if (pSq >= 0 && remToPin >= 1 && remToPin <= reachHorizon) {
      reachFilter = backwardReachMask(pSq, remToPin, unvisitedFree);
    }

    for (let i = 0; i < W; i++) futurePool[i] = allUnvisited[i];
    const cands = [];
    const forced = [];

    for (let w = 0; w < W; w++) {
      let word = adj[cur][w] & unvisitedFree[w];
      if (reachFilter) word &= reachFilter[w];
      while (word) {
        const lsb = word & -word;
        const v = (w << 5) + (31 - Math.clz32(lsb));
        word ^= lsb;
        if (v === forbiddenAsNonFinal) continue;

        if (pSq >= 0) {
          const vx = v % N, vy = Math.floor(v / N);
          const px = pSq % N, py = Math.floor(pSq / N);
          const dx = Math.abs(vx - px), dy = Math.abs(vy - py);
          if (Math.max(dx, dy) > 2 * remToPin || dx + dy > 3 * remToPin) continue;
          if (((dx + dy) & 1) !== (remToPin & 1)) continue;
        }

        const degAll = countIntersection(adj[v], futurePool, W);
        if (t < V - 1 && degAll === 0) continue;
        if (useCorridor && (closed || pinMap.has(V - 1))) {
          if (t < V - 1 && degAll === 1 && remToPin !== 1 && !(closed && !pinMap.has(V - 1) && hasBit(adj[v], tour[0]))) {
            forced.push(v);
          }
        }
        cands.push({ v, deg: degAll, d2c: dist2Center[v] });
      }
    }

    if (cands.length === 0) return false;
    if (useCorridor && forced.length > 1) return false;
    if (useCorridor && forced.length === 1) {
      const v = forced[0];
      tour[t] = v;
      clearBit(unvisitedFree, v);
      clearBit(allUnvisited, v);
      const ok = dfs(t + 1, v);
      setBit(allUnvisited, v);
      setBit(unvisitedFree, v);
      if (ok) return true;
      tour[t] = -1;
      return false;
    }

    cands.sort((a, b) => {
      if (a.deg !== b.deg) return a.deg - b.deg;
      if (randJitter) return randJitter[a.v] - randJitter[b.v];
      return (b.d2c - a.d2c) || (a.v - b.v);
    });

    for (const c of cands) {
      const v = c.v;
      tour[t] = v;
      clearBit(unvisitedFree, v);
      clearBit(allUnvisited, v);
      if (dfs(t + 1, v)) return true;
      setBit(allUnvisited, v);
      setBit(unvisitedFree, v);
      tour[t] = -1;
      if (nodes >= maxNodes) return false;
    }
    return false;
  }

  let solved = false;
  if (pinMap.has(0)) {
    solved = dfs(1, tour[0]);
  } else {
    let reqParity = V % 2 === 1 ? 0 : -1;
    if (sortedPins.length > 0) {
      const [t0p, q0p] = sortedPins[0];
      reqParity = (((q0p % N) + Math.floor(q0p / N)) ^ t0p) & 1;
    }
    const startCands = [];
    for (let sq = 0; sq < V; sq++) {
      if (pinnedSquares.has(sq)) continue;
      if (reqParity >= 0 && ((((sq % N) + Math.floor(sq / N)) & 1) !== reqParity)) continue;
      if (closed && pinMap.has(V - 1) && !hasBit(adj[sq], tour[V - 1])) continue;
      startCands.push(sq);
    }
    startCands.sort((a, b) => dist2Center[b] - dist2Center[a]);
    for (const s0 of startCands) {
      tour[0] = s0;
      clearBit(unvisitedFree, s0);
      clearBit(allUnvisited, s0);
      if (dfs(1, s0)) {
        solved = true;
        break;
      }
      setBit(allUnvisited, s0);
      setBit(unvisitedFree, s0);
      tour[0] = -1;
      if (nodes >= maxNodes) break;
    }
  }

  if (solved) {
    assert.equal(new Set(tour).size, V, 'Duplicate square in tour');
    for (let t = 0; t < V - 1; t++) {
      assert.ok(hasBit(adj[tour[t]], tour[t + 1]), `Invalid move at ${t}`);
    }
    if (closed) assert.ok(hasBit(adj[tour[V - 1]], tour[0]), 'Tour failed to close');
    for (const [step, sq] of pinMap) {
      assert.equal(tour[step], sq, `Pinned mismatch at step ${step}`);
    }
  }

  return {
    solved,
    precheckFailed: false,
    reason: solved ? 'SOLVED' : (nodes >= maxNodes ? 'NODE_BUDGET_EXCEEDED' : 'SEARCH_EXHAUSTED_UNSAT'),
    analysis: chk,
    nodes,
    hitBudget: nodes >= maxNodes,
    elapsedMs: +(performance.now() - t0).toFixed(3),
    tour: solved ? Array.from(tour) : null,
  };
}

// ============================================================================
// Pillar 1A: Naive Uniform Random Stop Placement & Combinatorial Analysis
// ============================================================================
function factorialBig(n) {
  let r = 1n;
  for (let i = 2n; i <= BigInt(n); i++) r *= i;
  return r;
}

function bigToSci(b, sig = 6) {
  const s = b.toString();
  const exp = s.length - 1;
  const mant = Number(s.slice(0, sig + 2)) / 10 ** Math.min(sig + 1, s.length - 1);
  return `${mant.toFixed(sig - 1)}e+${exp}`;
}

function runPillar1A(bb8) {
  const rng = new SeededRng(0x51a3f201);
  const fact64 = factorialBig(64);
  const fact32 = factorialBig(32);
  const fact32Sq = fact32 * fact32;
  const parityAlignedFrac = Number(fact32Sq * 10n ** 24n / fact64) / 1e24;
  // Exact undirected closed 8x8 knight tours (McKay 1997 / OEIS A165134): 13,267,364,410,532
  // Directed unrooted = 2 * 13,267,364,410,532 = 26,534,728,821,064 (also Lobbing-Wegener ~1.96e13 milestone)
  // Directed rooted (specifying t=0..63 stops) = 64 * 26,534,728,821,064 = 1,698,222,644,548,096
  const undirectedClosedTours = 13267364410532n;
  const directedUnrootedTours = 2n * undirectedClosedTours;
  const directedRootedTours = 64n * directedUnrootedTours;
  const probUnrootedApprox = Number(directedUnrootedTours) / Number(fact64);
  const probRootedApprox = Number(directedRootedTours) / Number(fact64);
  const probParityAlignedRooted = Number(directedRootedTours) / Number(fact32Sq);

  // Average degree on 8x8 knight graph: total directed edges = 336, d_avg = 336/64 = 5.25
  let totalEdges = 0;
  for (let sq = 0; sq < 64; sq++) totalEdges += countIntersection(bb8.adj[sq], new Uint32Array([0xffffffff, 0xffffffff]), 2);
  const dAvg = totalEdges / 64;
  assert.equal(dAvg, 5.25);

  const mValues = [1, 2, 3, 4, 6, 8, 12, 16, 24, 32, 48, 64];
  const trials = 1000;
  const allSteps = Array.from({ length: 64 }, (_, i) => i);
  const allSquares = Array.from({ length: 64 }, (_, i) => i);

  const uniformSweep = [];
  for (const m of mValues) {
    let parityFreeCount = 0;
    let parityFixed0Count = 0;
    let adjPairSum = 0;
    let adjTrials = 0;
    let adjSurviveCount = 0;
    let precheckPassCount = 0;
    let solvedCount = 0;
    let budgetExceedCount = 0;
    const rejectReasons = {};

    for (let tr = 0; tr < trials; tr++) {
      const steps = allSteps.slice();
      rng.shuffle(steps);
      const chosenSteps = steps.slice(0, m).sort((a, b) => a - b);

      const sqs = allSquares.slice();
      rng.shuffle(sqs);
      const chosenSqs = sqs.slice(0, m);

      const pinned = chosenSteps.map((st, idx) => [st, chosenSqs[idx]]);
      const chk = analyzePinnedConstraints(8, true, pinned, bb8);
      if (chk.parityOk) parityFreePhaseCountOrInc();
      function parityFreePhaseCountOrInc() { parityFreeCount++; }
      if (chk.parityFixed0Ok) parityFixed0Count++;
      if (chk.adjPairs > 0) {
        adjTrials++;
        adjPairSum += chk.adjPairs;
        if (chk.adjOk) adjSurviveCount++;
      }

      if (!chk.ok) {
        rejectReasons[chk.reason] = (rejectReasons[chk.reason] || 0) + 1;
      } else {
        precheckPassCount++;
        const res = solveKnightsTour(8, { closed: true, pinned, bb: bb8, maxNodes: 15000 });
        if (res.solved) solvedCount++;
        else if (res.hitBudget) budgetExceedCount++;
      }
    }

    const meanAdjPairs = adjTrials > 0 ? adjPairSum / trials : 0;
    const expectedAdjRate = adjTrials > 0 ? Math.pow(dAvg / 63, adjPairSum / adjTrials) : 1.0;

    uniformSweep.push({
      m,
      densityPct: +((m / 64) * 100).toFixed(1),
      trials,
      parityFixed0Rate: +(parityFixed0Count / trials).toFixed(4),
      theoryFixed0Bound: +Math.pow(0.5, m).toFixed(6),
      parityFreePhaseRate: +(parityFreeCount / trials).toFixed(4),
      theoryFreePhaseBound: +Math.pow(0.5, Math.max(0, m - 1)).toFixed(6),
      meanAdjPairs: +meanAdjPairs.toFixed(3),
      adjSurvivalAmongPairs: adjTrials > 0 ? +(adjSurviveCount / adjTrials).toFixed(4) : 1.0,
      theoryAdjSurvivalApprox: +expectedAdjRate.toFixed(6),
      analyticalUnsatRate: +((trials - precheckPassCount) / trials).toFixed(4),
      precheckPassRate: +(precheckPassCount / trials).toFixed(4),
      solvedCount,
      feasibleRate: +(solvedCount / trials).toFixed(4),
      budgetExceedCount,
      rejectReasons,
    });
  }

  // Parity-aligned naive random placement (Black squares on even steps, White squares on odd steps)
  const blackSqs = allSquares.filter((sq) => (((sq % 8) + Math.floor(sq / 8)) & 1) === 0);
  const whiteSqs = allSquares.filter((sq) => (((sq % 8) + Math.floor(sq / 8)) & 1) === 1);
  const parityAlignedSweep = [];
  for (const m of [8, 16, 32, 48, 64]) {
    let parityOk = 0, precheckPass = 0, solved = 0, adjPairsTotal = 0, adjTrials = 0, adjOk = 0;
    const pTrials = 500;
    for (let tr = 0; tr < pTrials; tr++) {
      const steps = allSteps.slice();
      rng.shuffle(steps);
      const chosenSteps = steps.slice(0, m).sort((a, b) => a - b);
      const bPool = blackSqs.slice();
      const wPool = whiteSqs.slice();
      rng.shuffle(bPool);
      rng.shuffle(wPool);
      let bi = 0, wi = 0;
      const pinned = chosenSteps.map((st) => [st, (st & 1) === 0 ? bPool[bi++] : wPool[wi++]]);
      const chk = analyzePinnedConstraints(8, true, pinned, bb8);
      if (chk.parityOk) parityOk++;
      if (chk.adjPairs > 0) {
        adjTrials++;
        adjPairsTotal += chk.adjPairs;
        if (chk.adjOk) adjOk++;
      }
      if (chk.ok) {
        precheckPass++;
        const res = solveKnightsTour(8, { closed: true, pinned, bb: bb8, maxNodes: 15000 });
        if (res.solved) solved++;
      }
    }
    parityAlignedSweep.push({
      m,
      trials: pTrials,
      paritySurvivalRate: +(parityOk / pTrials).toFixed(4),
      meanAdjPairs: +(adjPairsTotal / pTrials).toFixed(3),
      adjSurvivalAmongPairs: adjTrials > 0 ? +(adjOk / adjTrials).toFixed(4) : 1.0,
      analyticalUnsatRate: +((pTrials - precheckPass) / pTrials).toFixed(4),
      feasibleRate: +(solved / pTrials).toFixed(4),
    });
  }

  return {
    combinatorics: {
      permutations_64_factorial: bigToSci(fact64, 6),
      parityAligned_32_factorial_sq: bigToSci(fact32Sq, 6),
      parityAlignedFraction_32sq_over_64: parityAlignedFrac.toExponential(4),
      undirectedClosedTours_8x8: undirectedClosedTours.toString(),
      directedUnrootedTours_8x8: directedUnrootedTours.toString(),
      directedRootedTours_8x8: directedRootedTours.toString(),
      randomTourProb_unrootedRef: probUnrootedApprox.toExponential(3),
      randomTourProb_rootedExact: probRootedApprox.toExponential(3),
      randomTourProb_parityAlignedRooted: probParityAlignedRooted.toExponential(3),
      avgKnightDegree_8x8: dAvg,
      singleConsecutiveEdgeChance_dAvg_over_63: +(dAvg / 63).toFixed(6),
    },
    uniformSweep,
    parityAlignedSweep,
  };
}

// ============================================================================
// Pillar 1B: Tour-Consistent Pre-Placed Stop Density Sweep (0%..100%)
// ============================================================================
function sampleSubsets(V, m, mode, rng) {
  if (m === 0) return [];
  if (m === V) return Array.from({ length: V }, (_, i) => i);
  if (mode === 'random') {
    const idxs = Array.from({ length: V }, (_, i) => i);
    rng.shuffle(idxs);
    return idxs.slice(0, m).sort((a, b) => a - b);
  }
  if (mode === 'uniform') {
    if (m === 1) return [0];
    const set = new Set();
    for (let i = 0; i < m; i++) {
      set.add(Math.round((i * (V - 1)) / (m - 1)));
    }
    return [...set].sort((a, b) => a - b);
  }
  if (mode === 'contiguous') {
    const start = rng.nextInt(V);
    const arr = [];
    for (let i = 0; i < m; i++) arr.push((start + i) % V);
    return arr.sort((a, b) => a - b);
  }
  throw new Error(`Unknown mode ${mode}`);
}

function summarizeStats(runs) {
  const n = runs.length;
  const solved = runs.filter((r) => r.solved).length;
  const budgetHits = runs.filter((r) => r.hitBudget).length;
  const nodesArr = runs.map((r) => r.nodes).sort((a, b) => a - b);
  const msArr = runs.map((r) => r.elapsedMs).sort((a, b) => a - b);
  const sumNodes = nodesArr.reduce((a, b) => a + b, 0);
  const sumMs = msArr.reduce((a, b) => a + b, 0);
  const p95Idx = Math.min(n - 1, Math.floor(0.95 * (n - 1)));
  const medIdx = Math.floor(n / 2);
  return {
    trials: n,
    solved,
    solveRate: +(solved / n).toFixed(4),
    budgetHits,
    meanNodes: +(sumNodes / n).toFixed(1),
    medianNodes: nodesArr[medIdx],
    p95Nodes: nodesArr[p95Idx],
    maxNodes: nodesArr[n - 1],
    meanMs: +(sumMs / n).toFixed(3),
    maxMs: msArr[n - 1],
  };
}

function runPillar1B(bb8, bb13) {
  const rng = new SeededRng(0x27182818);

  // Build diverse hidden 8x8 closed tours
  const hidden8 = [];
  const starts8 = [0, 9, 18, 27, 36, 45, 54, 63];
  for (let i = 0; i < starts8.length; i++) {
    const s0 = starts8[i];
    const r = solveKnightsTour(8, { closed: true, pinned: [[0, s0]], bb: bb8, maxNodes: 50000 });
    assert.ok(r.solved, `Failed generating hidden 8x8 tour from ${s0}`);
    hidden8.push(r.tour);
  }

  // Build diverse hidden 13x13 open tours
  const hidden13 = [];
  const starts13 = [0, 2, 4, 26, 28];
  for (const s0 of starts13) {
    const r = solveKnightsTour(13, { closed: false, pinned: [[0, s0]], bb: bb13, maxNodes: 50000 });
    assert.ok(r.solved, `Failed generating hidden 13x13 tour from ${s0}`);
    hidden13.push(r.tour);
  }

  const mList8 = [0, 2, 4, 8, 13, 21, 32, 40, 48, 55, 60, 63, 64];
  const mList13 = [0, 13, 34, 55, 89, 120, 144, 168, 169];

  // Compare Baseline Warnsdorff (no corridor pruning, dt<=1 reach) vs Bidirectional Corridor (dt<=6)
  // across random, uniform, and contiguous subsampling
  const sweep8 = [];
  for (const m of mList8) {
    const runsBiRandom = [];
    const runsBaseRandom = [];
    const runsBiUniform = [];
    const runsBiContig = [];

    for (let tr = 0; tr < 24; tr++) {
      const ht = hidden8[tr % hidden8.length];
      const chosen = sampleSubsets(64, m, 'random', rng);
      const pinned = chosen.map((t) => [t, ht[t]]);
      runsBiRandom.push(solveKnightsTour(8, { closed: true, pinned, bb: bb8, reachHorizon: 6, useCorridor: true, maxNodes: 30000 }));
      runsBaseRandom.push(solveKnightsTour(8, { closed: true, pinned, bb: bb8, reachHorizon: 1, useCorridor: false, maxNodes: 30000 }));
    }
    for (let tr = 0; tr < 8; tr++) {
      const ht = hidden8[tr % hidden8.length];
      const pinnedU = sampleSubsets(64, m, 'uniform', rng).map((t) => [t, ht[t]]);
      runsBiUniform.push(solveKnightsTour(8, { closed: true, pinned: pinnedU, bb: bb8, reachHorizon: 6, useCorridor: true, maxNodes: 30000 }));
      const pinnedC = sampleSubsets(64, m, 'contiguous', rng).map((t) => [t, ht[t]]);
      runsBiContig.push(solveKnightsTour(8, { closed: true, pinned: pinnedC, bb: bb8, reachHorizon: 6, useCorridor: true, maxNodes: 30000 }));
    }

    sweep8.push({
      m,
      densityPct: +((m / 64) * 100).toFixed(1),
      bidirectionalRandom: summarizeStats(runsBiRandom),
      baselineWarnsdorffRandom: summarizeStats(runsBaseRandom),
      bidirectionalUniform: summarizeStats(runsBiUniform),
      bidirectionalContiguous: summarizeStats(runsBiContig),
    });
  }

  const sweep13 = [];
  for (const m of mList13) {
    const runsBiRandom = [];
    const runsBiUniform = [];
    const runsBiContig = [];

    for (let tr = 0; tr < 10; tr++) {
      const ht = hidden13[tr % hidden13.length];
      const pinned = sampleSubsets(169, m, 'random', rng).map((t) => [t, ht[t]]);
      runsBiRandom.push(solveKnightsTour(13, { closed: false, pinned, bb: bb13, reachHorizon: 6, useCorridor: true, maxNodes: 30000 }));
    }
    for (let tr = 0; tr < 5; tr++) {
      const ht = hidden13[tr % hidden13.length];
      const pinnedU = sampleSubsets(169, m, 'uniform', rng).map((t) => [t, ht[t]]);
      runsBiUniform.push(solveKnightsTour(13, { closed: false, pinned: pinnedU, bb: bb13, reachHorizon: 6, useCorridor: true, maxNodes: 30000 }));
      const pinnedC = sampleSubsets(169, m, 'contiguous', rng).map((t) => [t, ht[t]]);
      runsBiContig.push(solveKnightsTour(13, { closed: false, pinned: pinnedC, bb: bb13, reachHorizon: 6, useCorridor: true, maxNodes: 30000 }));
    }

    sweep13.push({
      m,
      densityPct: +((m / 169) * 100).toFixed(1),
      bidirectionalRandom: summarizeStats(runsBiRandom),
      bidirectionalUniform: summarizeStats(runsBiUniform),
      bidirectionalContiguous: summarizeStats(runsBiContig),
    });
  }

  return { sweep8, sweep13, sampleTour8: hidden8[0] };
}

// ============================================================================
// Pillar 2: Macro Board-Encircling Elliptical Gearing Modulo M
// ============================================================================
function gcd(a, b) {
  return b === 0 ? a : gcd(b, a % b);
}

function nearestCoprime(M, target) {
  for (let d = 0; d < M; d++) {
    for (const cand of [target + d, target - d]) {
      if (cand >= 1 && cand < M && gcd(M, cand) === 1) return cand;
    }
  }
  return 1;
}

// 2A: Compare Single Global Low-Frequency 2-Harmonic Curve vs 64-Harmonic DFT
function testSingleGlobalHarmonicCurves(tour8) {
  const N = 8;
  const center = (N - 1) / 2;
  const pts = tour8.map((sq) => [sq % N - center, Math.floor(sq / N) - center]);

  // Solve complex least squares for z(th) = A * e^{i th} + B * e^{-i kappa th}
  // where B = d * e^{i phi}, across discrete phase schedules th_t = 2*pi * L * t / 64 or 2*pi * k * t / M
  function fitTwoHarmonicLS(thetas, kappa) {
    // Normal matrix M^H M (2x2 Hermitian) and M^H y (2x1 complex)
    let m00 = 0, m11 = 0;
    let m01r = 0, m01i = 0;
    let r0r = 0, r0i = 0, r1r = 0, r1i = 0;
    for (let t = 0; t < pts.length; t++) {
      const th = thetas[t];
      const u0r = Math.cos(th), u0i = Math.sin(th);
      const u1r = Math.cos(-kappa * th), u1i = Math.sin(-kappa * th);
      const yr = pts[t][0], yi = pts[t][1];
      m00 += u0r * u0r + u0i * u0i;
      m11 += u1r * u1r + u1i * u1i;
      // conj(u0) * u1
      m01r += u0r * u1r + u0i * u1i;
      m01i += u0r * u1i - u0i * u1r;
      // conj(u0) * y
      r0r += u0r * yr + u0i * yi;
      r0i += u0r * yi - u0i * yr;
      // conj(u1) * y
      r1r += u1r * yr + u1i * yi;
      r1i += u1r * yi - u1i * yr;
    }
    // Solve 2x2 Hermitian [[m00, m01], [conj(m01), m11]] [A, B]^T = [r0, r1]^T
    const det = m00 * m11 - (m01r * m01r + m01i * m01i);
    if (Math.abs(det) < 1e-12) return null;
    // A = (m11 * r0 - m01 * r1) / det
    const numAr = m11 * r0r - (m01r * r1r - m01i * r1i);
    const numAi = m11 * r0i - (m01r * r1i + m01i * r1r);
    // B = (-conj(m01) * r0 + m00 * r1) / det
    const numBr = m00 * r1r - (m01r * r0r + m01i * r0i);
    const numBi = m00 * r1i - (m01r * r0i - m01i * r0r);
    const Ar = numAr / det, Ai = numAi / det;
    const Br = numBr / det, Bi = numBi / det;

    let sse = 0, maxErr = 0, hitsWithin01 = 0;
    const fitted = [];
    for (let t = 0; t < pts.length; t++) {
      const th = thetas[t];
      const u0r = Math.cos(th), u0i = Math.sin(th);
      const u1r = Math.cos(-kappa * th), u1i = Math.sin(-kappa * th);
      const zx = Ar * u0r - Ai * u0i + Br * u1r - Bi * u1i;
      const zy = Ar * u0i + Ai * u0r + Br * u1i + Bi * u1r;
      fitted.push([zx, zy]);
      const err = Math.hypot(zx - pts[t][0], zy - pts[t][1]);
      sse += err * err;
      if (err > maxErr) maxErr = err;
      if (err < 0.1) hitsWithin01++;
    }
    return {
      rmsErr: +Math.sqrt(sse / pts.length).toFixed(6),
      maxErr: +maxErr.toFixed(6),
      hitsWithin01,
      A_mag: +Math.hypot(Ar, Ai).toFixed(4),
      d_mag: +Math.hypot(Br, Bi).toFixed(4),
      Ar, Ai, Br, Bi,
      fitted,
    };
  }

  const singleCurveTrials = [];
  // 1) Pure Single Centered Ellipse (kappa = 1) over L revolutions
  let bestGlobalFit = null;
  for (const L of [1, 2, 3, 5, 8, 13]) {
    const thetas = Array.from({ length: 64 }, (_, t) => (2 * Math.PI * L * t) / 64);
    for (const kappa of [1, 2, 3, 5, PHI, INV_PHI]) {
      const fit = fitTwoHarmonicLS(thetas, kappa);
      if (!fit) continue;
      if (!bestGlobalFit || fit.rmsErr < bestGlobalFit.rmsErr) {
        bestGlobalFit = { mode: 'uniform_64_sweep', L, kappa: +kappa.toFixed(4), ...fit };
      }
      if (kappa === 1 || Math.abs(kappa - PHI) < 1e-4) {
        singleCurveTrials.push({
          regime: kappa === 1 ? 'Single Ellipse (kappa=1)' : 'Single Golden Hypotrochoid (kappa=phi)',
          L,
          kappa: +kappa.toFixed(4),
          M: 64,
          rmsErr: fit.rmsErr,
          maxErr: fit.maxErr,
          hitsWithin01: fit.hitsWithin01,
        });
      }
    }
  }

  // 2) Modulo-M phase sampling of a single global 2-harmonic curve
  for (const M of [13, 21, 34, 55, 64, 89, 144]) {
    const kStride = nearestCoprime(M, Math.round(M / PHI));
    const thetas = Array.from({ length: 64 }, (_, t) => (2 * Math.PI * kStride * t) / M);
    const fit = fitTwoHarmonicLS(thetas, 610 / 377);
    singleCurveTrials.push({
      regime: `Modulo-M Single 2-Harmonic (k=${kStride}/${M})`,
      L: +((64 * kStride) / M).toFixed(2),
      kappa: +(610 / 377).toFixed(4),
      M,
      rmsErr: fit.rmsErr,
      maxErr: fit.maxErr,
      hitsWithin01: fit.hitsWithin01,
    });
  }

  // 3) Full 64-harmonic DFT baseline (requires all 64 complex modes = 128 real DOF)
  const dftCoeffs = Array.from({ length: 64 }, (_, f) => {
    let sr = 0, si = 0;
    for (let t = 0; t < 64; t++) {
      const ang = (-2 * Math.PI * f * t) / 64;
      sr += pts[t][0] * Math.cos(ang) - pts[t][1] * Math.sin(ang);
      si += pts[t][0] * Math.sin(ang) + pts[t][1] * Math.cos(ang);
    }
    return [sr / 64, si / 64];
  });
  let dftMaxErr = 0;
  for (let t = 0; t < 64; t++) {
    let rx = 0, ry = 0;
    for (let f = 0; f < 64; f++) {
      const ang = (2 * Math.PI * f * t) / 64;
      rx += dftCoeffs[f][0] * Math.cos(ang) - dftCoeffs[f][1] * Math.sin(ang);
      ry += dftCoeffs[f][0] * Math.sin(ang) + dftCoeffs[f][1] * Math.cos(ang);
    }
    const err = Math.hypot(rx - pts[t][0], ry - pts[t][1]);
    if (err > dftMaxErr) dftMaxErr = err;
  }

  // Also test unconstrained closest-point distance from all 64 grid centers to a single optimal ellipse
  // (sampling 512 angles on the best L=1, kappa=1 ellipse)
  const thetas1 = Array.from({ length: 64 }, (_, t) => (2 * Math.PI * t) / 64);
  const ellipse1 = fitTwoHarmonicLS(thetas1, 1);
  let ellipseClosestSse = 0, ellipseClosestHits = 0;
  for (let t = 0; t < 64; t++) {
    let bestD = Infinity;
    for (let s = 0; s < 512; s++) {
      const th = (2 * Math.PI * s) / 512;
      const u0r = Math.cos(th), u0i = Math.sin(th);
      const u1r = Math.cos(-th), u1i = Math.sin(-th);
      const zx = ellipse1.Ar * u0r - ellipse1.Ai * u0i + ellipse1.Br * u1r - ellipse1.Bi * u1i;
      const zy = ellipse1.Ar * u0i + ellipse1.Ai * u0r + ellipse1.Br * u1i + ellipse1.Bi * u1r;
      const d = Math.hypot(zx - pts[t][0], zy - pts[t][1]);
      if (d < bestD) bestD = d;
    }
    ellipseClosestSse += bestD * bestD;
    if (bestD < 0.1) ellipseClosestHits++;
  }

  return {
    singleCurveTrials,
    bestTwoHarmonicUniform: {
      L: bestGlobalFit.L,
      kappa: bestGlobalFit.kappa,
      rmsErr: bestGlobalFit.rmsErr,
      maxErr: bestGlobalFit.maxErr,
      hitsWithin01: bestGlobalFit.hitsWithin01,
    },
    singleEllipseUnorderedClosest: {
      rmsDist: +Math.sqrt(ellipseClosestSse / 64).toFixed(6),
      hitsWithin01: ellipseClosestHits,
      Ar: ellipse1.Ar, Ai: ellipse1.Ai, Br: ellipse1.Br, Bi: ellipse1.Bi,
    },
    full64HarmonicDFT: {
      harmonicsUsed: 64,
      realDOF: 128,
      maxErr: dftMaxErr,
    },
  };
}

// 2B: Short-Chordal Study 1 Spirograph (for direct comparison)
function solveFixedStatorShortArc(w0x, w0y, w1x, w1y, R, r) {
  const A = R - r;
  const kappa = A / r;
  const dwx = w1x - w0x, dwy = w1y - w0y;
  const ell = Math.hypot(dwx, dwy);
  const ex = dwx / ell, ey = dwy / ell;
  const evalF = (th0, th1) => {
    const u0x = w0x - A * Math.cos(th0), u0y = w0y - A * Math.sin(th0);
    const u1x = w1x - A * Math.cos(th1), u1y = w1y - A * Math.sin(th1);
    const ck0 = Math.cos(kappa * th0), sk0 = Math.sin(kappa * th0);
    const ck1 = Math.cos(kappa * th1), sk1 = Math.sin(kappa * th1);
    const g0x = ck0 * u0x - sk0 * u0y, g0y = sk0 * u0x + ck0 * u0y;
    const g1x = ck1 * u1x - sk1 * u1y, g1y = sk1 * u1x + ck1 * u1y;
    return { fx: g1x - g0x, fy: g1y - g0y, g0x, g0y, g1x, g1y };
  };
  const wmx = 0.5 * (w0x + w1x), wmy = 0.5 * (w0y + w1y);
  const L = (1 + kappa) * A;
  const ux = ey, uy = -ex;
  const kx = kappa * wmx, ky = kappa * wmy;
  const b = kx * ux + ky * uy;
  const c = kx * kx + ky * ky - L * L;
  const disc = b * b - c;
  const s = -b + Math.sqrt(disc);
  const thMid = Math.atan2(ky + s * uy, kx + s * ux);
  const dthGuess = ell / s;
  let th0 = thMid - 0.5 * dthGuess, th1 = thMid + 0.5 * dthGuess;
  for (let iter = 0; iter < 30; iter++) {
    const res = evalF(th0, th1);
    const norm = Math.hypot(res.fx, res.fy);
    if (norm < 1e-13) break;
    const dg0x = -kappa * res.g0y + A * Math.sin((kappa + 1) * th0);
    const dg0y = kappa * res.g0x - A * Math.cos((kappa + 1) * th0);
    const dg1x = -kappa * res.g1y + A * Math.sin((kappa + 1) * th1);
    const dg1y = kappa * res.g1x - A * Math.cos((kappa + 1) * th1);
    const det = dg1x * (-dg0y) - (-dg0x) * dg1y;
    if (Math.abs(det) < 1e-18) break;
    const dth1 = (-res.fx * (-dg0y) + res.fy * (-dg0x)) / det;
    const dth0 = (-dg1x * res.fy + dg1y * res.fx) / det;
    let step = 1.0;
    while (step > 1e-4) {
      const nf = evalF(th0 + step * dth0, th1 + step * dth1);
      if (Math.hypot(nf.fx, nf.fy) < norm) break;
      step *= 0.5;
    }
    th0 += step * dth0;
    th1 += step * dth1;
  }
  const { g0x, g0y } = evalF(th0, th1);
  const d = Math.hypot(g0x, g0y);
  const phi = Math.atan2(g0y, g0x);
  const evalZ = (th) => [
    A * Math.cos(th) + d * Math.cos(-kappa * th + phi),
    A * Math.sin(th) + d * Math.sin(-kappa * th + phi),
  ];
  const e0 = evalZ(th0), e1 = evalZ(th1);
  const err = Math.max(Math.hypot(e0[0] - w0x, e0[1] - w0y), Math.hypot(e1[0] - w1x, e1[1] - w1y));
  const samples = 24;
  let arcLen = 0, prev = e0;
  for (let j = 1; j <= samples; j++) {
    const p = evalZ(th0 + ((th1 - th0) * j) / samples);
    arcLen += Math.hypot(p[0] - prev[0], p[1] - prev[1]);
    prev = p;
  }
  return { err, arcLen, dTh: th1 - th0, stretch: arcLen / ell, th0, th1, d, phi, A, kappa, evalZ };
}

// 2C: Board-Encircling Macro Elliptical Modulo-M Gear Solver
const MACRO_BANKS = {
  233: [34, 55, 89],
  377: [55, 89, 144],
  610: [55, 89, 144, 233],
  987: [89, 144, 233, 377],
  1597: [144, 233, 377, 610],
};

function solveMacroEllipticalArc(w0x, w0y, w1x, w1y, { Z_R, pinionBank, aEll, bEll, alpha = 0, M, kTarget }) {
  const R = (Z_R * P_TOOTH) / (2 * Math.PI);
  const ca = Math.cos(alpha), sa = Math.sin(alpha);
  const carrier = (th) => {
    const cx = aEll * Math.cos(th);
    const cy = bEll * Math.sin(th);
    return [ca * cx - sa * cy, sa * cx + ca * cy];
  };
  const dCarrier = (th) => {
    const cx = -aEll * Math.sin(th);
    const cy = bEll * Math.cos(th);
    return [ca * cx - sa * cy, sa * cx + ca * cy];
  };

  const dThTarget = (2 * Math.PI * kTarget) / M;
  let best = null;

  for (const Z_r of pinionBank) {
    const r = (Z_r * P_TOOTH) / (2 * Math.PI);
    const kappa = (Z_R - Z_r) / Z_r;
    const evalF = (th0, th1) => {
      const [c0x, c0y] = carrier(th0);
      const [c1x, c1y] = carrier(th1);
      const u0x = w0x - c0x, u0y = w0y - c0y;
      const u1x = w1x - c1x, u1y = w1y - c1y;
      const ck0 = Math.cos(kappa * th0), sk0 = Math.sin(kappa * th0);
      const ck1 = Math.cos(kappa * th1), sk1 = Math.sin(kappa * th1);
      const g0x = ck0 * u0x - sk0 * u0y, g0y = sk0 * u0x + ck0 * u0y;
      const g1x = ck1 * u1x - sk1 * u1y, g1y = sk1 * u1x + ck1 * u1y;
      return { fx: g1x - g0x, fy: g1y - g0y, g0x, g0y, g1x, g1y, ck0, sk0, ck1, sk1 };
    };

    const seeds = [];
    const NTH0 = 48;
    const mBase = Math.max(1, Math.round(((kappa + 1) * dThTarget) / (2 * Math.PI)));
    for (const mOff of [0, -1, 1, -2, 2]) {
      const mW = mBase + mOff;
      if (mW <= 0) continue;
      const dThApprox = (2 * Math.PI * mW) / (kappa + 1);
      const vals = [];
      for (let i = 0; i <= NTH0; i++) {
        const th0 = (2 * Math.PI * i) / NTH0;
        const [c0x, c0y] = carrier(th0);
        const [c1x, c1y] = carrier(th0 + dThApprox);
        vals.push(Math.hypot(w1x - c1x, w1y - c1y) - Math.hypot(w0x - c0x, w0y - c0y));
      }
      for (let i = 0; i < NTH0; i++) {
        if (vals[i] === 0 || vals[i] * vals[i + 1] <= 0) {
          const frac = vals[i] === vals[i + 1] ? 0.5 : Math.abs(vals[i]) / (Math.abs(vals[i]) + Math.abs(vals[i + 1]));
          const th0 = (2 * Math.PI * (i + frac)) / NTH0;
          const res0 = evalF(th0, th0 + dThApprox);
          const ang0 = Math.atan2(res0.g0y, res0.g0x);
          const [c1x, c1y] = carrier(th0 + dThApprox);
          const angU1 = Math.atan2(w1y - c1y, w1x - c1x);
          let dPhase = (ang0 - (kappa * (th0 + dThApprox) + angU1)) % (2 * Math.PI);
          if (dPhase > Math.PI) dPhase -= 2 * Math.PI;
          if (dPhase < -Math.PI) dPhase += 2 * Math.PI;
          seeds.push([th0, th0 + dThApprox + dPhase / (kappa + 1)]);
        }
      }
    }

    for (let [th0, th1] of seeds) {
      for (let iter = 0; iter < 35; iter++) {
        const res = evalF(th0, th1);
        const norm = Math.hypot(res.fx, res.fy);
        if (norm < 1e-13) break;
        const [dc0x, dc0y] = dCarrier(th0);
        const [dc1x, dc1y] = dCarrier(th1);
        const dg0x = -kappa * res.g0y - (res.ck0 * dc0x - res.sk0 * dc0y);
        const dg0y = kappa * res.g0x - (res.sk0 * dc0x + res.ck0 * dc0y);
        const dg1x = -kappa * res.g1y - (res.ck1 * dc1x - res.sk1 * dc1y);
        const dg1y = kappa * res.g1x - (res.sk1 * dc1x + res.ck1 * dc1y);
        const j00 = dg1x, j01 = -dg0x, j10 = dg1y, j11 = -dg0y;
        const det = j00 * j11 - j01 * j10;
        if (Math.abs(det) < 1e-18) break;
        const dth1 = (-res.fx * j11 + res.fy * j01) / det;
        const dth0 = (-j00 * res.fy + j10 * res.fx) / det;
        let step = 1.0;
        while (step > 1e-5) {
          const nf = evalF(th0 + step * dth0, th1 + step * dth1);
          if (Math.hypot(nf.fx, nf.fy) < norm) break;
          step *= 0.5;
        }
        th0 += step * dth0;
        th1 += step * dth1;
      }
      const res = evalF(th0, th1);
      const d = Math.hypot(res.g0x, res.g0y);
      const phi = Math.atan2(res.g0y, res.g0x);
      const evalZ = (th) => {
        const [cx, cy] = carrier(th);
        return [cx + d * Math.cos(-kappa * th + phi), cy + d * Math.sin(-kappa * th + phi)];
      };
      const e0 = evalZ(th0), e1 = evalZ(th1);
      const err = Math.max(Math.hypot(e0[0] - w0x, e0[1] - w0y), Math.hypot(e1[0] - w1x, e1[1] - w1y));
      const dTh = th1 - th0;
      const deltaTh = dTh - dThTarget;
      if (err < 1e-12 && dTh > 0.2) {
        if (!best || Math.abs(deltaTh) < Math.abs(best.deltaTh)) {
          best = { err, th0, th1, dTh, deltaTh, d, phi, Z_R, Z_r, R, r, kappa, evalZ };
        }
      }
    }
  }
  assert.ok(best, `Macro elliptical arc failed for Z_R=${Z_R}, M=${M}`);
  return best;
}

function fitMacroTour(tour8, Z_R, M, { collectArcs = false } = {}) {
  const N = 8;
  const center = (N - 1) / 2;
  const R = (Z_R * P_TOOTH) / (2 * Math.PI);
  const aEll = 0.45 * R;
  const bEll = (0.45 / PHI) * R;
  const kTarget = nearestCoprime(M, Math.round(M / PHI));

  let maxErr = 0;
  let sumArcLen = 0;
  let sumDTh = 0;
  let sumDeltaTh = 0;
  let maxDeltaTh = 0;
  let maxExcursion = 0;
  let sumTeethRolled = 0;
  const pinionHist = {};
  const arcs = [];

  for (let t = 0; t < tour8.length; t++) {
    const sq0 = tour8[t];
    const sq1 = tour8[(t + 1) % tour8.length];
    const w0x = (sq0 % N) - center, w0y = Math.floor(sq0 / N) - center;
    const w1x = (sq1 % N) - center, w1y = Math.floor(sq1 / N) - center;

    const bank = MACRO_BANKS[Z_R];
    const prefPinion = bank[t % bank.length];
    const sol = solveMacroEllipticalArc(w0x, w0y, w1x, w1y, {
      Z_R,
      pinionBank: [prefPinion],
      aEll,
      bEll,
      alpha: 0,
      M,
      kTarget,
    });

    if (sol.err > maxErr) maxErr = sol.err;
    sumDTh += sol.dTh;
    sumDeltaTh += Math.abs(sol.deltaTh);
    if (Math.abs(sol.deltaTh) > maxDeltaTh) maxDeltaTh = Math.abs(sol.deltaTh);
    sumTeethRolled += (Z_R * sol.dTh) / (2 * Math.PI);
    pinionHist[sol.Z_r] = (pinionHist[sol.Z_r] || 0) + 1;

    const samples = collectArcs ? 96 : 36;
    let arcLen = 0;
    let prev = sol.evalZ(sol.th0);
    let rMaxArc = Math.hypot(prev[0], prev[1]);
    const pts = collectArcs ? [prev] : null;
    for (let j = 1; j <= samples; j++) {
      const p = sol.evalZ(sol.th0 + ((sol.th1 - sol.th0) * j) / samples);
      arcLen += Math.hypot(p[0] - prev[0], p[1] - prev[1]);
      const rad = Math.hypot(p[0], p[1]);
      if (rad > rMaxArc) rMaxArc = rad;
      if (collectArcs) pts.push(p);
      prev = p;
    }
    if (rMaxArc > maxExcursion) maxExcursion = rMaxArc;
    sumArcLen += arcLen;
    if (collectArcs) {
      arcs.push({ ...sol, arcLen, rMaxArc, pts, w0: [w0x, w0y], w1: [w1x, w1y] });
    }
  }

  const rCorner8 = (7 / Math.SQRT2);
  const edgeCount = tour8.length;
  return {
    Z_R,
    R: +R.toFixed(6),
    rBoardRatio: +(R / rCorner8).toFixed(3),
    aEll: +aEll.toFixed(4),
    bEll: +bEll.toFixed(4),
    carrierClearsBoard: bEll > 8 / Math.SQRT2,
    M,
    kTarget,
    zRModM: Z_R % M,
    maxEndpointErr: maxErr,
    meanArcLen: +(sumArcLen / edgeCount).toFixed(4),
    meanStretch: +(sumArcLen / (edgeCount * SQRT5)).toFixed(4),
    meanWindingTurnsPerEdge: +(sumDTh / (edgeCount * 2 * Math.PI)).toFixed(4),
    totalWindingTurns: +(sumDTh / (2 * Math.PI)).toFixed(3),
    meanDeltaDeg: +((sumDeltaTh / edgeCount) * (180 / Math.PI)).toFixed(3),
    maxDeltaDeg: +(maxDeltaTh * (180 / Math.PI)).toFixed(3),
    meanTeethRolledPerEdge: +(sumTeethRolled / edgeCount).toFixed(3),
    maxExcursion: +maxExcursion.toFixed(4),
    insideOuterStator: maxExcursion < R,
    pinionHist,
    arcs: collectArcs ? arcs : undefined,
  };
}

function fitShortChordalBaseline(tour8) {
  const N = 8;
  const center = (N - 1) / 2;
  const Z_R = 89;
  const R = (Z_R * P_TOOTH) / (2 * Math.PI);
  const pinions = [13, 21, 34];
  let maxErr = 0, sumArcLen = 0, sumDTh = 0, sumStretch = 0;
  const arcs = [];
  for (let t = 0; t < tour8.length; t++) {
    const sq0 = tour8[t], sq1 = tour8[(t + 1) % tour8.length];
    const w0x = (sq0 % N) - center, w0y = Math.floor(sq0 / N) - center;
    const w1x = (sq1 % N) - center, w1y = Math.floor(sq1 / N) - center;
    let best = null;
    for (const Z_r of pinions) {
      const r = (Z_r * P_TOOTH) / (2 * Math.PI);
      const sol = solveFixedStatorShortArc(w0x, w0y, w1x, w1y, R, r);
      if (!best || sol.stretch < best.stretch) best = { ...sol, Z_r };
    }
    if (best.err > maxErr) maxErr = best.err;
    sumArcLen += best.arcLen;
    sumDTh += best.dTh;
    sumStretch += best.stretch;
    arcs.push(best);
  }
  return {
    Z_R,
    R: +R.toFixed(6),
    maxEndpointErr: maxErr,
    meanArcLen: +(sumArcLen / tour8.length).toFixed(6),
    meanStretch: +(sumStretch / tour8.length).toFixed(6),
    meanWindingTurnsPerEdge: +(sumDTh / (tour8.length * 2 * Math.PI)).toFixed(6),
    totalWindingTurns: +(sumDTh / (2 * Math.PI)).toFixed(4),
    arcs,
  };
}

// ============================================================================
// SVG Generator: Macro Board-Encircling Elliptical Modulo-M Spirograph
// ============================================================================
function buildMacroSvg(tour8, macro64, macro89, shortBaseline, singleEllipse) {
  const W = 1520, H = 840;
  const cx1 = 420, cy1 = 425;
  const R1 = macro64.R; // 70.250
  const scale1 = 336 / R1; // 1s = 4.783 px
  const toSvg1 = (x, y) => [cx1 + x * scale1, cy1 - y * scale1];

  const palette = {
    89: '#f59e0b',
    144: '#22d3ee',
    233: '#fb7185',
    377: '#a78bfa',
  };

  let out = [];
  out.push(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}">`);
  out.push(`<rect width="${W}" height="${H}" fill="#020617"/>`);

  // Header
  out.push(`<text x="${cx1}" y="38" text-anchor="middle" fill="#f8fafc" font-size="19" font-weight="700" font-family="ui-sans-serif, system-ui, sans-serif">Macro Board-Encircling Elliptical Gearing (Z_R = 987, M = 64)</text>`);
  out.push(`<text x="${cx1}" y="60" text-anchor="middle" fill="#94a3b8" font-size="12" font-family="ui-monospace, SFMono-Regular, monospace">R_macro = ${macro64.R.toFixed(2)}s (${macro64.rBoardRatio}x R_board) | Golden Ellipse (${macro64.aEll.toFixed(1)}s x ${macro64.bEll.toFixed(1)}s) | maxErr = ${macro64.maxEndpointErr.toExponential(2)}</text>`);

  // Giant outer stator circle Z_R = 987
  const r1Px = R1 * scale1;
  out.push(`<circle cx="${cx1}" cy="${cy1}" r="${r1Px.toFixed(1)}" fill="#0b1222" stroke="#38bdf8" stroke-width="1.6" stroke-opacity="0.65"/>`);
  out.push(`<circle cx="${cx1}" cy="${cy1}" r="${(r1Px + 8).toFixed(1)}" fill="none" stroke="#1e293b" stroke-width="1"/>`);

  // Modulo M = 64 radial phase ticks around giant stator
  let mTicks = [];
  for (let i = 0; i < 64; i++) {
    const th = (2 * Math.PI * i) / 64;
    const inner = i % 8 === 0 ? r1Px - 9 : r1Px - 4;
    const outer = i % 8 === 0 ? r1Px + 9 : r1Px + 4;
    mTicks.push(`M${(cx1 + inner * Math.cos(th)).toFixed(1)},${(cy1 - inner * Math.sin(th)).toFixed(1)}L${(cx1 + outer * Math.cos(th)).toFixed(1)},${(cy1 - outer * Math.sin(th)).toFixed(1)}`);
  }
  out.push(`<path d="${mTicks.join('')}" stroke="#38bdf8" stroke-width="1" stroke-opacity="0.55"/>`);

  // Golden Elliptical Carrier Orbit (completely outside the 8x8 board)
  const aPx = macro64.aEll * scale1;
  const bPx = macro64.bEll * scale1;
  out.push(`<ellipse cx="${cx1}" cy="${cy1}" rx="${aPx.toFixed(1)}" ry="${bPx.toFixed(1)}" fill="none" stroke="#34d399" stroke-width="1.4" stroke-dasharray="6 4" stroke-opacity="0.72"/>`);

  // Background macro orbits (every 3rd edge from t=10..63 at stride 4 for visual clarity)
  for (let t = 10; t < macro64.arcs.length; t += 3) {
    const pts = macro64.arcs[t].pts;
    const dStr = pts.filter((_, idx) => idx % 4 === 0 || idx === pts.length - 1).map((p, idx) => {
      const [sx, sy] = toSvg1(p[0], p[1]);
      return `${idx === 0 ? 'M' : 'L'}${sx.toFixed(1)},${sy.toFixed(1)}`;
    }).join('');
    out.push(`<path d="${dStr}" fill="none" stroke="#475569" stroke-width="0.7" stroke-opacity="0.32"/>`);
  }

  // Highlighted first 10 sweeping board-encircling arcs (colored by Fibonacci pinion Z_r)
  for (let t = 0; t < 10; t++) {
    const pts = macro64.arcs[t].pts;
    const dStr = pts.filter((_, idx) => idx % 2 === 0 || idx === pts.length - 1).map((p, idx) => {
      const [sx, sy] = toSvg1(p[0], p[1]);
      return `${idx === 0 ? 'M' : 'L'}${sx.toFixed(1)},${sy.toFixed(1)}`;
    }).join('');
    const col = palette[macro64.arcs[t].Z_r] || '#38bdf8';
    out.push(`<path d="${dStr}" fill="none" stroke="${col}" stroke-width="1.65" stroke-opacity="0.88" stroke-linecap="round"/>`);
  }

  // Central 8x8 chessboard inside macro stator
  const cellPx1 = 1 * scale1;
  const boardHalf1 = 4 * cellPx1;
  out.push(`<rect x="${(cx1 - boardHalf1).toFixed(1)}" y="${(cy1 - boardHalf1).toFixed(1)}" width="${(8 * cellPx1).toFixed(1)}" height="${(8 * cellPx1).toFixed(1)}" fill="#1e293b" stroke="#f8fafc" stroke-width="1.2"/>`);
  let boardChecks1 = [];
  for (let y = 0; y < 8; y++) {
    for (let x = 0; x < 8; x++) {
      if (((x + y) & 1) === 0) {
        const px = cx1 + (x - 4) * cellPx1;
        const py = cy1 - (y - 3) * cellPx1;
        boardChecks1.push(`M${px.toFixed(1)},${py.toFixed(1)}h${cellPx1.toFixed(1)}v${cellPx1.toFixed(1)}h-${cellPx1.toFixed(1)}z`);
      }
    }
  }
  out.push(`<path d="${boardChecks1.join('')}" fill="#334155"/>`);
  // Zoom callout box around center
  const zoomBoxR = 32;
  out.push(`<rect x="${cx1 - zoomBoxR}" y="${cy1 - zoomBoxR}" width="${zoomBoxR * 2}" height="${zoomBoxR * 2}" fill="none" stroke="#facc15" stroke-width="1.2" stroke-dasharray="3 2"/>`);

  // Right Panel: Zoomed 8x8 Board Center + Single Global Ellipse Comparison
  const cx2 = 1140, cy2 = 275;
  const cellPx2 = 42;
  const scale2 = cellPx2; // 1s = 42 px
  const toSvg2 = (x, y) => [cx2 + x * scale2, cy2 - y * scale2];

  out.push(`<text x="${cx2}" y="38" text-anchor="middle" fill="#f8fafc" font-size="19" font-weight="700" font-family="ui-sans-serif, system-ui, sans-serif">Zoomed 8x8 Board Center: Macro Arcs vs Single Global Curve</text>`);
  out.push(`<text x="${cx2}" y="60" text-anchor="middle" fill="#94a3b8" font-size="12" font-family="ui-monospace, SFMono-Regular, monospace">Short Chordal (Z_R=89) vs Macro Elliptical Entry/Exit (Z_R=987) vs Single 2-Harmonic Ellipse</text>`);

  // Zoomed chessboard
  const bSize2 = 8 * cellPx2;
  out.push(`<rect x="${cx2 - bSize2 / 2}" y="${cy2 - bSize2 / 2}" width="${bSize2}" height="${bSize2}" fill="#0f172a" stroke="#475569" stroke-width="1.5"/>`);
  let checks2 = [];
  for (let y = 0; y < 8; y++) {
    for (let x = 0; x < 8; x++) {
      if (((x + y) & 1) === 0) {
        const px = cx2 + (x - 4) * cellPx2;
        const py = cy2 - (y - 3) * cellPx2;
        checks2.push(`M${px.toFixed(1)},${py.toFixed(1)}h${cellPx2}v${cellPx2}h-${cellPx2}z`);
      }
    }
  }
  out.push(`<path d="${checks2.join('')}" fill="#1e293b"/>`);

  // Connector lines from callout box to zoomed board
  out.push(`<line x1="${cx1 + zoomBoxR}" y1="${cy1 - zoomBoxR}" x2="${cx2 - bSize2 / 2}" y2="${cy2 - bSize2 / 2}" stroke="#facc15" stroke-width="0.9" stroke-dasharray="4 4" stroke-opacity="0.45"/>`);
  out.push(`<line x1="${cx1 + zoomBoxR}" y1="${cy1 + zoomBoxR}" x2="${cx2 - bSize2 / 2}" y2="${cy2 + bSize2 / 2}" stroke="#facc15" stroke-width="0.9" stroke-dasharray="4 4" stroke-opacity="0.45"/>`);

  // Short-chordal Study 1 Spirograph path (subtle gold dashed reference)
  let shortPath = [];
  for (const arc of shortBaseline.arcs) {
    for (let j = 0; j <= 6; j++) {
      const p = arc.evalZ(arc.th0 + ((arc.th1 - arc.th0) * j) / 6);
      const [sx, sy] = toSvg2(p[0], p[1]);
      shortPath.push(`${j === 0 ? 'M' : 'L'}${sx.toFixed(1)},${sy.toFixed(1)}`);
    }
  }
  out.push(`<path d="${shortPath.join('')}" fill="none" stroke="#94a3b8" stroke-width="1.15" stroke-opacity="0.55" stroke-dasharray="3 3"/>`);

  // Single global best-fit 2-harmonic ellipse (proving visually why a single low-freq curve cannot hit 64 stops!)
  let singlePts = [];
  for (let s = 0; s <= 180; s++) {
    const th = (2 * Math.PI * s) / 180;
    const u0r = Math.cos(th), u0i = Math.sin(th);
    const u1r = Math.cos(-th), u1i = Math.sin(-th);
    const zx = singleEllipse.Ar * u0r - singleEllipse.Ai * u0i + singleEllipse.Br * u1r - singleEllipse.Bi * u1i;
    const zy = singleEllipse.Ar * u0i + singleEllipse.Ai * u0r + singleEllipse.Br * u1i + singleEllipse.Bi * u1r;
    const [sx, sy] = toSvg2(zx, zy);
    singlePts.push(`${s === 0 ? 'M' : 'L'}${sx.toFixed(1)},${sy.toFixed(1)}`);
  }
  out.push(`<path d="${singlePts.join('')}Z" fill="none" stroke="#ef4444" stroke-width="2.1" stroke-dasharray="7 4" stroke-opacity="0.9"/>`);

  // Clipped zoomed view of the first 10 macro elliptical arcs entering/leaving exact square centers!
  out.push(`<defs><clipPath id="zoomClip"><rect x="${cx2 - bSize2 / 2 - 22}" y="${cy2 - bSize2 / 2 - 22}" width="${bSize2 + 44}" height="${bSize2 + 44}" rx="6"/></clipPath></defs>`);
  out.push(`<g clip-path="url(#zoomClip)">`);
  for (let t = 0; t < 10; t++) {
    const arc = macro64.arcs[t];
    const col = palette[arc.Z_r] || '#38bdf8';
    const sub = 1200;
    let dSeg = [];
    for (let j = 0; j <= sub; j++) {
      const p = arc.evalZ(arc.th0 + ((arc.th1 - arc.th0) * j) / sub);
      if (Math.max(Math.abs(p[0]), Math.abs(p[1])) <= 4.65) {
        const [sx, sy] = toSvg2(p[0], p[1]);
        dSeg.push(`${dSeg.length === 0 ? 'M' : 'L'}${sx.toFixed(1)},${sy.toFixed(1)}`);
      } else {
        if (dSeg.length >= 2) {
          out.push(`<path d="${dSeg.join('')}" fill="none" stroke="${col}" stroke-width="2.2" stroke-opacity="0.92" stroke-linecap="round"/>`);
        }
        dSeg = [];
      }
    }
    if (dSeg.length >= 2) {
      out.push(`<path d="${dSeg.join('')}" fill="none" stroke="${col}" stroke-width="2.2" stroke-opacity="0.92" stroke-linecap="round"/>`);
    }
  }
  out.push(`</g>`);

  // Tour stops on zoomed board
  for (let t = 0; t < tour8.length; t++) {
    const sq = tour8[t];
    const [sx, sy] = toSvg2((sq % 8) - 3.5, Math.floor(sq / 8) - 3.5);
    if (t <= 10) {
      const col = t === 0 ? '#4ade80' : '#facc15';
      out.push(`<circle cx="${sx.toFixed(1)}" cy="${sy.toFixed(1)}" r="8" fill="#020617" stroke="${col}" stroke-width="2"/>`);
      out.push(`<text x="${sx.toFixed(1)}" y="${(sy + 3.2).toFixed(1)}" text-anchor="middle" fill="${col}" font-size="8.5" font-weight="700" font-family="ui-monospace, SFMono-Regular, monospace">${t}</text>`);
    } else {
      out.push(`<circle cx="${sx.toFixed(1)}" cy="${sy.toFixed(1)}" r="2.5" fill="#e2e8f0" fill-opacity="0.8"/>`);
    }
  }

  // Bottom-Right Telemetry & Comparison Card
  const cardX = 815, cardY = 485, cardW = 650, cardH = 310;
  out.push(`<rect x="${cardX}" y="${cardY}" width="${cardW}" height="${cardH}" rx="12" fill="#0f172a" stroke="#1e293b" stroke-width="1.4"/>`);
  out.push(`<text x="${cardX + 24}" y="${cardY + 32}" fill="#f8fafc" font-size="15" font-weight="700" font-family="ui-sans-serif, system-ui, sans-serif">Macro Elliptical Modulo-M Comparison &amp; Legend</text>`);

  const lines = [
    [`Short Chordal (Z_R=89):`, `arc=${shortBaseline.meanArcLen.toFixed(3)}s | stretch=${shortBaseline.meanStretch.toFixed(4)} | turns=${shortBaseline.totalWindingTurns.toFixed(2)} | err=${shortBaseline.maxEndpointErr.toExponential(1)}`, '#94a3b8'],
    [`Macro Elliptical (Z_R=987, M=64):`, `arc=${macro64.meanArcLen.toFixed(1)}s | stretch=${macro64.meanStretch.toFixed(1)} | turns=${macro64.totalWindingTurns.toFixed(1)} | err=${macro64.maxEndpointErr.toExponential(1)}`, '#38bdf8'],
    [`Macro Elliptical (Z_R=987, M=89):`, `arc=${macro89.meanArcLen.toFixed(1)}s | stretch=${macro89.meanStretch.toFixed(1)} | turns=${macro89.totalWindingTurns.toFixed(1)} | err=${macro89.maxEndpointErr.toExponential(1)}`, '#22d3ee'],
    [`Single Global 2-Harmonic Ellipse:`, `hits=${singleEllipse.hitsWithin01}/64 | closestRMS=${singleEllipse.rmsDist.toFixed(3)}s (3 complex DOF < 64 stops)`, '#ef4444'],
  ];
  lines.forEach(([label, val, col], idx) => {
    const yy = cardY + 64 + idx * 34;
    out.push(`<circle cx="${cardX + 28}" cy="${yy - 4}" r="5" fill="${col}"/>`);
    out.push(`<text x="${cardX + 42}" y="${yy}" fill="#e2e8f0" font-size="12" font-weight="600" font-family="ui-sans-serif, system-ui, sans-serif">${label}</text>`);
    out.push(`<text x="${cardX + 265}" y="${yy}" fill="#cbd5e1" font-size="11.5" font-family="ui-monospace, SFMono-Regular, monospace">${val}</text>`);
  });

  // Pinion bank legend
  out.push(`<line x1="${cardX + 24}" y1="${cardY + 195}" x2="${cardX + cardW - 24}" y2="${cardY + 195}" stroke="#1e293b" stroke-width="1"/>`);
  const bankItems = [
    ['Z_r=89 (kappa=10.09)', '#f59e0b'],
    ['Z_r=144 (kappa=5.85)', '#22d3ee'],
    ['Z_r=233 (kappa=3.24)', '#fb7185'],
    ['Z_r=377 (kappa=1.62 ~ phi)', '#a78bfa'],
    ['Golden Ellipse Carrier', '#34d399'],
    ['Zoomed Stops t=0..10', '#facc15'],
  ];
  bankItems.forEach(([lbl, col], idx) => {
    const colIdx = idx % 2;
    const rowIdx = Math.floor(idx / 2);
    const lx = cardX + 28 + colIdx * 310;
    const ly = cardY + 225 + rowIdx * 28;
    out.push(`<circle cx="${lx}" cy="${ly - 4}" r="5" fill="${col}"/>`);
    out.push(`<text x="${lx + 14}" y="${ly}" fill="#cbd5e1" font-size="12" font-family="ui-sans-serif, system-ui, sans-serif">${lbl}</text>`);
  });

  out.push(`</svg>`);
  return out.join('\n');
}

// ============================================================================
// Main Runner
// ============================================================================
function main() {
  const tStart = performance.now();
  const bb8 = makeBitboardAdj(8);
  const bb13 = makeBitboardAdj(13);

  const pillar1A = runPillar1A(bb8);
  const pillar1B = runPillar1B(bb8, bb13);
  const tour8 = pillar1B.sampleTour8;

  // Pillar 2A: Single Global Harmonic Curve vs 64-Harmonic DFT
  const singleGlobalCheck = testSingleGlobalHarmonicCurves(tour8);

  // Pillar 2B: Short-Chordal Study 1 Baseline
  const shortBaseline = fitShortChordalBaseline(tour8);
  assert.ok(shortBaseline.maxEndpointErr < 1e-12);

  // Pillar 2C: Giant Fibonacci Stator Scale Table
  const rCorner8 = 7 / Math.SQRT2;
  const rCell8 = 8 / Math.SQRT2;
  const statorScaleTable = [233, 377, 610, 987, 1597].map((Z_R) => {
    const R = (Z_R * P_TOOTH) / (2 * Math.PI);
    const aEll = 0.45 * R;
    const bEll = (0.45 / PHI) * R;
    return {
      Z_R,
      R_s: +R.toFixed(4),
      kScale_R_over_Rcorner: +(R / rCorner8).toFixed(3),
      aEll_s: +aEll.toFixed(4),
      bEll_s: +bEll.toFixed(4),
      bEll_over_Rcell: +(bEll / rCell8).toFixed(3),
      pinionBank: MACRO_BANKS[Z_R],
    };
  });

  // Pillar 2D: Board-Encircling Macro Elliptical Modulo-M Sweep
  const macroMatrix = [];
  let svgMacro64 = null;
  let svgMacro89 = null;
  for (const Z_R of [610, 987, 1597]) {
    for (const M of [13, 21, 34, 55, 64, 89, 144]) {
      const needArcs = Z_R === 987 && (M === 64 || M === 89);
      const res = fitMacroTour(tour8, Z_R, M, { collectArcs: needArcs });
      assert.ok(res.maxEndpointErr < 1e-12, `Endpoint err too large for Z_R=${Z_R}, M=${M}: ${res.maxEndpointErr}`);
      if (Z_R === 987 && M === 64) svgMacro64 = res;
      if (Z_R === 987 && M === 89) svgMacro89 = res;
      const { arcs: _omit, ...summary } = res;
      macroMatrix.push(summary);
    }
  }

  if (process.argv.includes('--emit-svg')) {
    const svg = buildMacroSvg(tour8, svgMacro64, svgMacro89, shortBaseline, singleGlobalCheck.singleEllipseUnorderedClosest);
    process.stdout.write(svg);
    return;
  }

  const telemetry = {
    totalElapsedMs: +(performance.now() - tStart).toFixed(1),
    pillar1A_naiveRandomPlacement: pillar1A,
    pillar1B_stopDensitySweep: {
      board8x8: pillar1B.sweep8,
      board13x13: pillar1B.sweep13,
    },
    pillar2_macroEllipticalModuloGearing: {
      statorScaleTable,
      singleGlobalHarmonicComparison: singleGlobalCheck,
      shortChordalBaseline: {
        Z_R: shortBaseline.Z_R,
        R: shortBaseline.R,
        maxEndpointErr: shortBaseline.maxEndpointErr,
        meanArcLen: shortBaseline.meanArcLen,
        meanStretch: shortBaseline.meanStretch,
        meanWindingTurnsPerEdge: shortBaseline.meanWindingTurnsPerEdge,
        totalWindingTurns: shortBaseline.totalWindingTurns,
      },
      macroModuloMatrix: macroMatrix,
    },
  };

  console.log(JSON.stringify(telemetry, null, 2));
  console.log('ALL_PHASE_3_CHECKS_PASSED');
}

main();
