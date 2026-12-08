#!/usr/bin/env node
/**
 * Stage-0 R&D Extension Study 1 Verification Probe:
 *   Pillar 1: Exact Gear-Square Metric Isomorphism (board unit s, knight chord sqrt(5)*s = (phi + 1/phi)*s,
 *             Golden tooth pitch p_tooth = s/sqrt(5), circumscribed outer stator R_N >= (N-1)/sqrt(2)*s + delta).
 *   Pillar 2: Multi-Board Scaling & Parity Obstruction (5x5 open, 8x8 closed+open, 12x12 closed+open,
 *             13x13 open, 16x16 closed) with Cardano + Fixed-Stator Fibonacci Pinion Bank Spirographs.
 *   Pillar 3: Waypoint / Pinpoint Mark Conditioning (bidirectional / milestone-constrained solver +
 *             bipartite parity & Chebyshev/Manhattan UNSAT refutation + pinned-mark Spirograph synthesis).
 *   Pillar 4: Cryptographic Curve Lifting & Security Analysis (Numerak Golden primes {769, 3329, 12289},
 *             4-point Prony/ODE differential curvature attack on R^2 hypotrochoids, Pell-Golden conic C_5(F_p),
 *             and Complex Torus (Z/pZ)[i] discrete gear walk).
 */

import assert from 'node:assert/strict';

const KNIGHT_DELTAS = [
  [1, 2], [1, -2], [-1, 2], [-1, -2],
  [2, 1], [2, -1], [-2, 1], [-2, -1],
];

const PHI = (1 + Math.sqrt(5)) / 2;
const INV_PHI = 1 / PHI;
const SQRT5 = Math.sqrt(5);

// Golden-harmonic tooth pitch: 5 tooth pitches per knight chord sqrt(5)*s => p_tooth = s / sqrt(5)
const P_TOOTH = 1.0 / SQRT5;
const M_TOOTH = P_TOOTH / Math.PI;

const STATOR_BANKS = {
  5:  { Z_R: 55,  pinions: [13, 21, 34] },
  8:  { Z_R: 89,  pinions: [13, 21, 34] },
  12: { Z_R: 144, pinions: [34, 55, 89] },
  13: { Z_R: 144, pinions: [21, 34, 55] },
  16: { Z_R: 233, pinions: [55, 89, 144] },
};

// ============================================================================
// Multi-Word Bitboard Helpers (generalizes extended64 to arbitrary N x N)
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
// Transferable QCSP Bitboard + Pinned-Mark Bidirectional Knight's Tour Solver
// ============================================================================
function solveKnightsTour(N, { closed = true, pinned = null, maxNodes = 200000 } = {}) {
  const t0 = performance.now();
  const { V, W, adj } = makeBitboardAdj(N);

  if (closed && V % 2 === 1) {
    return {
      solved: false,
      N,
      closed,
      reason: 'ODD_BOARD_PARITY_OBSTRUCTION',
      detail: `N^2=${V} is odd (|B|-|W|=1); only open-ended Hamiltonian paths exist`,
      elapsedMs: +(performance.now() - t0).toFixed(3),
    };
  }

  const pinMap = new Map();
  const pinnedSquares = new Set();
  if (pinned && pinned.length > 0) {
    for (const [step, sq] of pinned) {
      if (step < 0 || step >= V || sq < 0 || sq >= V) {
        return { solved: false, N, closed, reason: 'PIN_OUT_OF_RANGE', elapsedMs: +(performance.now() - t0).toFixed(3) };
      }
      if (pinMap.has(step) && pinMap.get(step) !== sq) {
        return { solved: false, N, closed, reason: 'PIN_STEP_CONFLICT', elapsedMs: +(performance.now() - t0).toFixed(3) };
      }
      if (pinnedSquares.has(sq) && pinMap.get(step) !== sq) {
        return { solved: false, N, closed, reason: 'DUPLICATE_PINNED_SQUARE', elapsedMs: +(performance.now() - t0).toFixed(3) };
      }
      pinMap.set(step, sq);
      pinnedSquares.add(sq);
    }
  } else {
    pinMap.set(0, 0);
    pinnedSquares.add(0);
    if (closed) {
      pinMap.set(1, 2 * N + 1);
      pinnedSquares.add(2 * N + 1);
      pinMap.set(V - 1, 1 * N + 2);
      pinnedSquares.add(1 * N + 2);
    }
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
            const b = 31 - Math.clz32(lsb);
            const v = (w << 5) + b;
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

  const sortedPins = [...pinMap.entries()].sort((a, b) => a[0] - b[0]);
  if (sortedPins.length > 0) {
    const [tFirst, qFirst] = sortedPins[0];
    const firstColor = ((qFirst % N) + Math.floor(qFirst / N)) & 1;
    if (V % 2 === 1 && (firstColor ^ (tFirst & 1)) !== 0) {
      return {
        solved: false,
        N,
        closed,
        reason: 'ODD_BOARD_MINORITY_PARITY',
        detail: `Step ${tFirst} at (${qFirst % N},${Math.floor(qFirst / N)}) forces minority color at step 0`,
        elapsedMs: +(performance.now() - t0).toFixed(3),
      };
    }

    for (let i = 0; i + 1 < sortedPins.length; i++) {
      const [ta, qa] = sortedPins[i];
      const [tb, qb] = sortedPins[i + 1];
      const dt = tb - ta;
      const xa = qa % N, ya = Math.floor(qa / N);
      const xb = qb % N, yb = Math.floor(qb / N);
      const dx = Math.abs(xb - xa);
      const dy = Math.abs(yb - ya);
      if (((dx + dy) & 1) !== (dt & 1)) {
        return {
          solved: false,
          N,
          closed,
          reason: 'BIPARTITE_PARITY_MISMATCH',
          detail: `Steps ${ta}->${tb} (dt=${dt}): |dx|+|dy|=${dx + dy} violates parity`,
          elapsedMs: +(performance.now() - t0).toFixed(3),
        };
      }
      if (Math.max(dx, dy) > 2 * dt || dx + dy > 3 * dt) {
        return {
          solved: false,
          N,
          closed,
          reason: 'CHEBYSHEV_MANHATTAN_LOWER_BOUND',
          detail: `Steps ${ta}->${tb} (dt=${dt}): max(|dx|,|dy|)=${Math.max(dx, dy)}, |dx|+|dy|=${dx + dy}`,
          elapsedMs: +(performance.now() - t0).toFixed(3),
        };
      }
      if (dt === 1 && !hasBit(adj[qa], qb)) {
        return {
          solved: false,
          N,
          closed,
          reason: 'NON_ADJACENT_CONSECUTIVE_PIN',
          detail: `Steps ${ta}->${tb} (dt=1): (${xa},${ya})->(${xb},${yb}) is not a knight move`,
          elapsedMs: +(performance.now() - t0).toFixed(3),
        };
      }
      if (dt <= 6) {
        const dMin = minKnightDist(qa, qb, dt);
        if (dMin > dt) {
          return {
            solved: false,
            N,
            closed,
            reason: 'EXACT_SHORT_DISTANCE_UNREACHABLE',
            detail: `Steps ${ta}->${tb} (dt=${dt}): exact knight distance ${dMin} > ${dt}`,
            elapsedMs: +(performance.now() - t0).toFixed(3),
          };
        }
      }
    }

    if (closed && sortedPins[0][0] === 0 && sortedPins[sortedPins.length - 1][0] === V - 1) {
      const q0 = sortedPins[0][1];
      const qLast = sortedPins[sortedPins.length - 1][1];
      if (!hasBit(adj[qLast], q0)) {
        return {
          solved: false,
          N,
          closed,
          reason: 'CLOSED_ENDPOINT_NOT_ADJACENT',
          elapsedMs: +(performance.now() - t0).toFixed(3),
        };
      }
    }
  }

  if (!pinMap.has(0)) {
    let startSq = 0;
    if (sortedPins.length > 0) {
      const [t0p, q0p] = sortedPins[0];
      const c0p = ((q0p % N) + Math.floor(q0p / N)) & 1;
      if ((c0p ^ (t0p & 1)) !== 0) startSq = 1;
    }
    pinMap.set(0, startSq);
    pinnedSquares.add(startSq);
  }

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
          const b = 31 - Math.clz32(lsb);
          const u = (w << 5) + b;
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
  const endPinSq = pinMap.has(V - 1) ? tour[V - 1] : -1;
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

    if (endPinSq >= 0) {
      for (let i = 0; i < W; i++) corridorPool[i] = allUnvisited[i];
      setBit(corridorPool, cur);
      for (let w = 0; w < W; w++) {
        let word = unvisitedFree[w];
        while (word) {
          const lsb = word & -word;
          const b = 31 - Math.clz32(lsb);
          const u = (w << 5) + b;
          word ^= lsb;
          if (countIntersection(adj[u], corridorPool, W) < 2) return false;
        }
      }
      if (countIntersection(adj[endPinSq], allUnvisited, W) === 0 && !hasBit(adj[cur], endPinSq)) {
        return false;
      }
    }

    let reachFilter = null;
    if (pSq >= 0 && remToPin >= 1 && remToPin <= 5) {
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
        const b = 31 - Math.clz32(lsb);
        const v = (w << 5) + b;
        word ^= lsb;

        if (pSq >= 0) {
          const vx = v % N, vy = Math.floor(v / N);
          const px = pSq % N, py = Math.floor(pSq / N);
          const dx = Math.abs(vx - px), dy = Math.abs(vy - py);
          if (Math.max(dx, dy) > 2 * remToPin || dx + dy > 3 * remToPin) continue;
          if (((dx + dy) & 1) !== (remToPin & 1)) continue;
        }

        const degAll = countIntersection(adj[v], futurePool, W);
        if (endPinSq >= 0) {
          if (degAll === 0) continue;
          if (degAll === 1 && remToPin !== 1) forced.push(v);
        } else {
          if (t < V - 1 && degAll === 0 && !pinMap.has(t + 1)) continue;
        }

        cands.push({ v, deg: degAll, d2c: dist2Center[v] });
      }
    }

    if (cands.length === 0) return false;
    if (forced.length > 1) return false;
    if (forced.length === 1) {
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

    cands.sort((a, b) => (a.deg - b.deg) || (b.d2c - a.d2c) || (a.v - b.v));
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

  const solved = dfs(1, tour[0]);
  if (solved) {
    assert.equal(new Set(tour).size, V, 'Duplicate square in tour');
    for (let t = 0; t < V - 1; t++) {
      assert.ok(hasBit(adj[tour[t]], tour[t + 1]), `Invalid knight move at step ${t}`);
    }
    if (closed) {
      assert.ok(hasBit(adj[tour[V - 1]], tour[0]), 'Tour does not close');
    }
    for (const [step, sq] of pinMap) {
      assert.equal(tour[step], sq, `Pinned mark mismatch at step ${step}`);
    }
  }

  return {
    solved,
    N,
    closed,
    steps: V,
    nodes,
    elapsedMs: +(performance.now() - t0).toFixed(3),
    tour: solved ? Array.from(tour) : null,
  };
}

// ============================================================================
// Spirograph Gear-Arc Solvers (Fixed Stator + Cardano Pencil-of-Conics)
// ============================================================================
function solveFixedStatorArc(w0x, w0y, w1x, w1y, R, r) {
  const A = R - r;
  const kappa = A / r;
  const dwx = w1x - w0x;
  const dwy = w1y - w0y;
  const ell = Math.hypot(dwx, dwy);
  const ex = dwx / ell;
  const ey = dwy / ell;

  const evalF = (th0, th1) => {
    const c0 = Math.cos(th0), s0 = Math.sin(th0);
    const c1 = Math.cos(th1), s1 = Math.sin(th1);
    const ck0 = Math.cos(kappa * th0), sk0 = Math.sin(kappa * th0);
    const ck1 = Math.cos(kappa * th1), sk1 = Math.sin(kappa * th1);
    const u0x = w0x - A * c0, u0y = w0y - A * s0;
    const u1x = w1x - A * c1, u1y = w1y - A * s1;
    const g0x = ck0 * u0x - sk0 * u0y;
    const g0y = sk0 * u0x + ck0 * u0y;
    const g1x = ck1 * u1x - sk1 * u1y;
    const g1y = sk1 * u1x + ck1 * u1y;
    return { fx: g1x - g0x, fy: g1y - g0y, g0x, g0y };
  };

  const wmx = 0.5 * (w0x + w1x), wmy = 0.5 * (w0y + w1y);
  const L = (1 + kappa) * A;
  const ux = ey, uy = -ex;
  const kx = kappa * wmx, ky = kappa * wmy;
  const b = kx * ux + ky * uy;
  const c = kx * kx + ky * ky - L * L;
  const disc = b * b - c;
  assert.ok(disc >= 0, 'Stator radius must enclose midpoint velocity circle');

  let best = null;
  for (const sign of [1, -1]) {
    let th0, th1;
    if (sign === 1) {
      const s = -b + Math.sqrt(disc);
      const thMid = Math.atan2(ky + s * uy, kx + s * ux);
      const dthGuess = ell / s;
      th0 = thMid - 0.5 * dthGuess;
      th1 = thMid + 0.5 * dthGuess;
    } else {
      const s2 = b + Math.sqrt(disc);
      if (s2 <= 0) continue;
      const thM2 = Math.atan2(ky - s2 * uy, kx - s2 * ux);
      const dthGuess = ell / s2;
      th0 = thM2 + 0.5 * dthGuess;
      th1 = thM2 - 0.5 * dthGuess;
    }

    for (let iter = 0; iter < 30; iter++) {
      const { fx, fy } = evalF(th0, th1);
      const norm = Math.hypot(fx, fy);
      if (norm < 1e-13) break;

      const ck0 = Math.cos(kappa * th0), sk0 = Math.sin(kappa * th0);
      const ck1 = Math.cos(kappa * th1), sk1 = Math.sin(kappa * th1);
      const u0x = w0x - A * Math.cos(th0), u0y = w0y - A * Math.sin(th0);
      const u1x = w1x - A * Math.cos(th1), u1y = w1y - A * Math.sin(th1);
      const g0x = ck0 * u0x - sk0 * u0y, g0y = sk0 * u0x + ck0 * u0y;
      const g1x = ck1 * u1x - sk1 * u1y, g1y = sk1 * u1x + ck1 * u1y;

      const ck1p0 = Math.cos((kappa + 1) * th0), sk1p0 = Math.sin((kappa + 1) * th0);
      const ck1p1 = Math.cos((kappa + 1) * th1), sk1p1 = Math.sin((kappa + 1) * th1);
      const dg0x = -kappa * g0y + A * sk1p0;
      const dg0y = kappa * g0x - A * ck1p0;
      const dg1x = -kappa * g1y + A * sk1p1;
      const dg1y = kappa * g1x - A * ck1p1;

      const j00 = dg1x, j01 = -dg0x;
      const j10 = dg1y, j11 = -dg0y;
      const det = j00 * j11 - j01 * j10;
      if (Math.abs(det) < 1e-18) break;
      const dth1 = (-fx * j11 + fy * j01) / det;
      const dth0 = (-j00 * fy + j10 * fx) / det;

      let alpha = 1.0;
      while (alpha > 1e-4) {
        const nf = evalF(th0 + alpha * dth0, th1 + alpha * dth1);
        if (Math.hypot(nf.fx, nf.fy) < norm) break;
        alpha *= 0.5;
      }
      th0 += alpha * dth0;
      th1 += alpha * dth1;
    }

    const { g0x, g0y } = evalF(th0, th1);
    const d = Math.hypot(g0x, g0y);
    const phi = Math.atan2(g0y, g0x);
    const evalZ = (th) => [
      A * Math.cos(th) + d * Math.cos(-kappa * th + phi),
      A * Math.sin(th) + d * Math.sin(-kappa * th + phi),
    ];
    const e0 = evalZ(th0);
    const e1 = evalZ(th1);
    const endpointErr = Math.max(Math.hypot(e0[0] - w0x, e0[1] - w0y), Math.hypot(e1[0] - w1x, e1[1] - w1y));

    if (!best || endpointErr < best.endpointErr) {
      const samples = 32;
      const dt = (th1 - th0) / samples;
      let arcLen = 0;
      let prev = e0;
      let maxChordDev = 0;
      const dv2 = dwx * dwx + dwy * dwy;
      for (let j = 1; j <= samples; j++) {
        const p = evalZ(th0 + j * dt);
        arcLen += Math.hypot(p[0] - prev[0], p[1] - prev[1]);
        prev = p;
        const rx = p[0] - w0x, ry = p[1] - w0y;
        const sProj = Math.max(0, Math.min(1, (rx * dwx + ry * dwy) / dv2));
        const dev = Math.hypot(p[0] - (w0x + sProj * dwx), p[1] - (w0y + sProj * dwy));
        if (dev > maxChordDev) maxChordDev = dev;
      }
      best = {
        R, r, A, kappa, d, phi, th0, th1,
        endpointErr,
        arcLen,
        rollingArc: R * Math.abs(th1 - th0),
        teethRolled: (R * Math.abs(th1 - th0)) / P_TOOTH,
        stretch: arcLen / ell,
        maxChordDev,
      };
    }
    if (best.endpointErr < 1e-12) break;
  }
  return best;
}

function solveCardanoConicArc(w0x, w0y, w1x, w1y, eps = 5e-8) {
  const dwx = w1x - w0x, dwy = w1y - w0y;
  const ell = Math.hypot(dwx, dwy);
  const cp = dwx / ell, sp = dwy / ell;
  // e_par = (cp, sp), e_perp = (-sp, cp)
  const x0 = w0x * cp + w0y * sp;
  const x1 = w1x * cp + w1y * sp;
  const y0 = -w0x * sp + w0y * cp;

  // On odd boards, edges passing collinearly through c0 (y0 == 0) realize the Tusi-couple limit (b=0)
  if (Math.abs(y0) < 1e-12) {
    const a = Math.max(Math.abs(x0), Math.abs(x1)) + 1.0;
    const r = a / 2;
    const R = a;
    const alpha = Math.atan2(sp, cp);
    const t0 = Math.acos(Math.max(-1, Math.min(1, x0 / a)));
    const t1 = Math.acos(Math.max(-1, Math.min(1, x1 / a)));
    const th0 = alpha + t0, th1 = alpha + t1;
    const phi = 2 * alpha;
    const evalZ = (th) => [r * Math.cos(th) + r * Math.cos(-th + phi), r * Math.sin(th) + r * Math.sin(-th + phi)];
    const e0 = evalZ(th0), e1 = evalZ(th1);
    return {
      mode: 'TUSI_COUPLE_DEGENERATE',
      R, r, d: r, phi, th0, th1,
      endpointErr: Math.max(Math.hypot(e0[0] - w0x, e0[1] - w0y), Math.hypot(e1[0] - w1x, e1[1] - w1y)),
      maxChordDev: 0,
      stretch: 1.0,
    };
  }

  const q00 = eps;
  const q01 = -eps * (x0 + x1) / (2 * y0);
  const q11 = (1 + eps * x0 * x1) / (y0 * y0);
  const A = cp * cp * q00 - 2 * cp * sp * q01 + sp * sp * q11;
  const B = cp * sp * (q00 - q11) + (cp * cp - sp * sp) * q01;
  const C = sp * sp * q00 + 2 * cp * sp * q01 + cp * cp * q11;

  const tr = A + C;
  const det = A * C - B * B;
  const disc = Math.hypot(0.5 * (A - C), B);
  const lam2 = 0.5 * tr + disc;
  const lam1 = det / lam2;
  const a = 1 / Math.sqrt(lam1);
  const b = 1 / Math.sqrt(lam2);
  const alpha = 0.5 * Math.atan2(2 * B, A - C) + 0.5 * Math.PI;

  const r = 0.5 * (a + b);
  const d = 0.5 * (a - b);
  const R = 2 * r;
  const phi = 2 * alpha;

  const ca = Math.cos(-alpha), sa = Math.sin(-alpha);
  const rot0x = w0x * ca - w0y * sa, rot0y = w0x * sa + w0y * ca;
  const rot1x = w1x * ca - w1y * sa, rot1y = w1x * sa + w1y * ca;
  const xi0 = Math.atan2(rot0y / b, rot0x / a);
  const xi1 = Math.atan2(rot1y / b, rot1x / a);
  let dxi = (xi1 - xi0 + Math.PI) % (2 * Math.PI) - Math.PI;
  if (dxi < -Math.PI) dxi += 2 * Math.PI;
  const th0 = alpha + xi0;
  const th1 = th0 + dxi;

  const evalZ = (th) => [r * Math.cos(th) + d * Math.cos(-th + phi), r * Math.sin(th) + d * Math.sin(-th + phi)];
  const e0 = evalZ(th0), e1 = evalZ(th1);
  const endpointErr = Math.max(Math.hypot(e0[0] - w0x, e0[1] - w0y), Math.hypot(e1[0] - w1x, e1[1] - w1y));

  let maxChordDev = 0;
  let arcLen = 0;
  let prev = e0;
  const dv2 = dwx * dwx + dwy * dwy;
  for (let j = 1; j <= 32; j++) {
    const p = evalZ(th0 + (j / 32) * dxi);
    arcLen += Math.hypot(p[0] - prev[0], p[1] - prev[1]);
    prev = p;
    const rx = p[0] - w0x, ry = p[1] - w0y;
    const sProj = Math.max(0, Math.min(1, (rx * dwx + ry * dwy) / dv2));
    const dev = Math.hypot(p[0] - (w0x + sProj * dwx), p[1] - (w0y + sProj * dwy));
    if (dev > maxChordDev) maxChordDev = dev;
  }

  return { mode: 'CARDANO_CONIC', R, r, d, phi, th0, th1, endpointErr, maxChordDev, stretch: arcLen / ell };
}

function fitTourSpirograph(N, tour, closed) {
  const { Z_R, pinions } = STATOR_BANKS[N];
  const R = (M_TOOTH * Z_R) / 2;
  const c0 = (N - 1) / 2;
  const edgeCount = closed ? tour.length : tour.length - 1;

  let maxEndpointErr = 0;
  let minStretch = Infinity, maxStretch = 0, sumStretch = 0;
  let sumToothRolled = 0, sumChordIsoErr = 0, maxChordIsoErr = 0;
  let cardanoMaxErr = 0, cardanoMaxDev = 0, tusiCount = 0;
  const arcs = [];

  for (let k = 0; k < edgeCount; k++) {
    const u = tour[k];
    const v = tour[(k + 1) % tour.length];
    const w0x = (u % N) - c0, w0y = Math.floor(u / N) - c0;
    const w1x = (v % N) - c0, w1y = Math.floor(v / N) - c0;
    const Z_r = pinions[k % pinions.length];
    const r = (M_TOOTH * Z_r) / 2;

    const arc = solveFixedStatorArc(w0x, w0y, w1x, w1y, R, r);
    arc.Z_R = Z_R;
    arc.Z_r = Z_r;
    arcs.push(arc);

    maxEndpointErr = Math.max(maxEndpointErr, arc.endpointErr);
    minStretch = Math.min(minStretch, arc.stretch);
    maxStretch = Math.max(maxStretch, arc.stretch);
    sumStretch += arc.stretch;
    sumToothRolled += arc.teethRolled;
    const isoErr = Math.abs(arc.arcLen - SQRT5);
    sumChordIsoErr += isoErr;
    maxChordIsoErr = Math.max(maxChordIsoErr, isoErr);

    const card = solveCardanoConicArc(w0x, w0y, w1x, w1y, 5e-8);
    cardanoMaxErr = Math.max(cardanoMaxErr, card.endpointErr);
    cardanoMaxDev = Math.max(cardanoMaxDev, card.maxChordDev);
    if (card.mode === 'TUSI_COUPLE_DEGENERATE') tusiCount++;
  }

  assert.ok(maxEndpointErr < 1e-6, `Fixed stator maxEndpointErr=${maxEndpointErr}`);
  assert.ok(cardanoMaxErr < 1e-9, `Cardano maxEndpointErr=${cardanoMaxErr}`);
  assert.ok(cardanoMaxDev < 1e-6, `Cardano maxChordDev=${cardanoMaxDev}`);

  return {
    Z_R,
    R: +R.toFixed(6),
    rCorner: +((N - 1) / Math.SQRT2).toFixed(6),
    rFullCell: +(N / Math.SQRT2).toFixed(6),
    clearanceCorner: +(R - (N - 1) / Math.SQRT2).toFixed(6),
    pinions,
    edgeCount,
    maxEndpointErr,
    minStretch: +minStretch.toFixed(6),
    meanStretch: +(sumStretch / edgeCount).toFixed(6),
    maxStretch: +maxStretch.toFixed(6),
    meanTeethRolledPerEdge: +(sumToothRolled / edgeCount).toFixed(4),
    meanChordIsoErr: +(sumChordIsoErr / edgeCount).toFixed(6),
    maxChordIsoErr: +maxChordIsoErr.toFixed(6),
    cardanoMaxErr,
    cardanoMaxDev,
    tusiDegenerateEdges: tusiCount,
    arcs,
  };
}

// ============================================================================
// Pillar 4: Cryptographic Helpers (Numerak Primes, Prony Attack, Pell Conic)
// ============================================================================
function modPos(a, q) {
  const r = a % q;
  return r < 0 ? r + q : r;
}

function modPosBig(a, q) {
  const r = a % q;
  return r < 0n ? r + q : r;
}

function powModBig(base, exp, mod) {
  let res = 1n;
  let b = modPosBig(base, mod);
  let e = exp;
  while (e > 0n) {
    if (e & 1n) res = (res * b) % mod;
    b = (b * b) % mod;
    e >>= 1n;
  }
  return res;
}

function pellMul([x1, y1], [x2, y2], p) {
  return [
    modPosBig(x1 * x2 + 5n * y1 * y2, p),
    modPosBig(x1 * y2 + y1 * x2, p),
  ];
}

function pellPow(pt, k, p) {
  let res = [1n, 0n];
  let cur = pt;
  let e = BigInt(k);
  while (e > 0n) {
    if (e & 1n) res = pellMul(res, cur, p);
    cur = pellMul(cur, cur, p);
    e >>= 1n;
  }
  return res;
}

function runProny4PointAttack(arc) {
  const delta = (arc.th1 - arc.th0) / 10;
  const wSamples = [0, 1, 2, 3].map((n) => {
    const th = arc.th0 + n * delta;
    return [
      arc.A * Math.cos(th) + arc.d * Math.cos(-arc.kappa * th + arc.phi),
      arc.A * Math.sin(th) + arc.d * Math.sin(-arc.kappa * th + arc.phi),
    ];
  });

  const cAdd = ([a, b], [c, d]) => [a + c, b + d];
  const cSub = ([a, b], [c, d]) => [a - c, b - d];
  const cMul = ([a, b], [c, d]) => [a * c - b * d, a * d + b * c];
  const cDiv = ([a, b], [c, d]) => {
    const den = c * c + d * d;
    return [(a * c + b * d) / den, (b * c - a * d) / den];
  };
  const cSqrt = ([a, b]) => {
    const r = Math.hypot(a, b);
    const th = Math.atan2(b, a) / 2;
    return [Math.sqrt(r) * Math.cos(th), Math.sqrt(r) * Math.sin(th)];
  };

  const [w0, w1, w2, w3] = wSamples;
  const detM = cSub(cMul(w1, cMul([-1, 0], w1)), cMul(cMul([-1, 0], w0), w2));
  const s1 = cDiv(cSub(cMul(w2, cMul([-1, 0], w1)), cMul(cMul([-1, 0], w0), w3)), detM);
  const s2 = cDiv(cSub(cMul(w1, w3), cMul(w2, w2)), detM);
  const discP = cSqrt(cSub(cMul(s1, s1), [4 * s2[0], 4 * s2[1]]));
  const root1 = cDiv(cAdd(s1, discP), [2, 0]);
  const root2 = cDiv(cSub(s1, discP), [2, 0]);

  const ang1 = Math.atan2(root1[1], root1[0]);
  const ang2 = Math.atan2(root2[1], root2[0]);
  const lam1 = (delta >= 0 ? ang1 >= 0 : ang1 <= 0) ? root1 : root2;
  const lam2 = lam1 === root1 ? root2 : root1;

  const recDelta = Math.atan2(lam1[1], lam1[0]);
  const recKappa = -Math.atan2(lam2[1], lam2[0]) / recDelta;
  const c1 = cDiv(cSub(w1, cMul(w0, lam2)), cSub(lam1, lam2));
  const c2 = cSub(w0, c1);
  const recA = Math.hypot(c1[0], c1[1]);
  const recD = Math.hypot(c2[0], c2[1]);
  const recTh0 = Math.atan2(c1[1], c1[0]);
  const recPhi = Math.atan2(c2[1], c2[0]) + recKappa * recTh0;

  const tau = 2 * Math.PI;
  const dPhi = ((((recPhi - arc.phi + Math.PI) % tau) + tau) % tau) - Math.PI;
  return {
    trueKappa: arc.kappa,
    recoveredKappa: recKappa,
    kappaErr: Math.abs(recKappa - arc.kappa),
    trueA: arc.A,
    recoveredA: recA,
    aErr: Math.abs(recA - arc.A),
    trueD: arc.d,
    recoveredD: recD,
    dErr: Math.abs(recD - arc.d),
    phiErr: Math.abs(dPhi),
  };
}

// ============================================================================
// Main Verification Suite
// ============================================================================
function main() {
  // Pillar 1 checks
  assert.ok(Math.abs(SQRT5 - (PHI + INV_PHI)) < 1e-15);

  const metricTable = [];
  const multiBoardResults = [];

  for (const [N, closed] of [
    [5, false],
    [8, true],
    [8, false],
    [12, true],
    [12, false],
    [13, false],
    [16, true],
  ]) {
    const res = solveKnightsTour(N, { closed });
    assert.equal(res.solved, true, `Failed to solve ${N}x${N} closed=${closed}`);
    const spiro = fitTourSpirograph(N, res.tour, closed);
    multiBoardResults.push({
      board: `${N}x${N}`,
      mode: closed ? 'closed' : 'open',
      steps: res.steps,
      edges: spiro.edgeCount,
      nodes: res.nodes,
      solveMs: res.elapsedMs,
      Z_R: spiro.Z_R,
      pinions: spiro.pinions,
      R: spiro.R,
      rCorner: spiro.rCorner,
      clearanceCorner: spiro.clearanceCorner,
      maxEndpointErr: spiro.maxEndpointErr,
      minStretch: spiro.minStretch,
      meanStretch: spiro.meanStretch,
      maxStretch: spiro.maxStretch,
      meanTeethRolledPerEdge: spiro.meanTeethRolledPerEdge,
      meanChordIsoErr: spiro.meanChordIsoErr,
      maxChordIsoErr: spiro.maxChordIsoErr,
      cardanoMaxErr: spiro.cardanoMaxErr,
      cardanoMaxDev: spiro.cardanoMaxDev,
      tusiDegenerateEdges: spiro.tusiDegenerateEdges,
    });
    if (!metricTable.some((m) => m.N === N)) {
      metricTable.push({
        N,
        Z_R: spiro.Z_R,
        R: spiro.R,
        rCorner: spiro.rCorner,
        rFullCell: spiro.rFullCell,
        clearanceCorner: spiro.clearanceCorner,
        pTooth: +P_TOOTH.toFixed(6),
        mTooth: +M_TOOTH.toFixed(6),
      });
    }
  }

  // Parity obstruction verification on odd boards
  const parityObstructions = [];
  for (const N of [5, 13, 21]) {
    let black = 0, white = 0;
    for (let y = 0; y < N; y++) {
      for (let x = 0; x < N; x++) {
        if (((x + y) & 1) === 0) black++;
        else white++;
      }
    }
    assert.equal(black - white, 1);
    const closedAttempt = solveKnightsTour(N, { closed: true });
    assert.equal(closedAttempt.solved, false);
    assert.equal(closedAttempt.reason, 'ODD_BOARD_PARITY_OBSTRUCTION');
    parityObstructions.push({ N, N2: N * N, black, white, diff: black - white, closedStatus: closedAttempt.reason });
  }

  // Pillar 3: Pinned marks
  const sq = (N, x, y) => y * N + x;
  const pins8 = [
    [0, sq(8, 0, 0)],   // a1
    [5, sq(8, 2, 3)],   // c4
    [10, sq(8, 4, 4)],  // e5
    [11, sq(8, 5, 2)],  // f3
    [32, sq(8, 4, 6)],  // e7
    [63, sq(8, 2, 1)],  // c2
  ];
  const pinned8 = solveKnightsTour(8, { closed: true, pinned: pins8 });
  assert.equal(pinned8.solved, true);
  const spiroPinned8 = fitTourSpirograph(8, pinned8.tour, true);

  const pins13 = [
    [0, sq(13, 0, 0)],
    [5, sq(13, 2, 3)],
    [10, sq(13, 4, 4)],
    [11, sq(13, 5, 2)],
    [84, sq(13, 6, 6)],
    [168, sq(13, 12, 12)],
  ];
  const pinned13 = solveKnightsTour(13, { closed: false, pinned: pins13 });
  assert.equal(pinned13.solved, true);
  const spiroPinned13 = fitTourSpirograph(13, pinned13.tour, false);

  const invalidCases = [
    { name: 'parity_mismatch', N: 8, closed: true, pins: [[0, sq(8, 0, 0)], [5, sq(8, 2, 2)]] },
    { name: 'chebyshev_manhattan_bound', N: 8, closed: true, pins: [[0, sq(8, 0, 0)], [3, sq(8, 7, 6)]] },
    { name: 'non_adjacent_dt1', N: 8, closed: true, pins: [[0, sq(8, 0, 0)], [10, sq(8, 4, 4)], [11, sq(8, 4, 5)]] },
    { name: 'exact_dt2_unreachable', N: 8, closed: true, pins: [[0, sq(8, 0, 0)], [2, sq(8, 2, 2)]] },
    { name: 'odd_board_minority_start', N: 13, closed: false, pins: [[0, sq(13, 0, 1)]] },
  ];
  const refutations = invalidCases.map((tc) => {
    const r = solveKnightsTour(tc.N, { closed: tc.closed, pinned: tc.pins });
    assert.equal(r.solved, false);
    return { case: tc.name, reason: r.reason, detail: r.detail, elapsedMs: r.elapsedMs };
  });

  // Pillar 4: Cryptographic checks
  const numerakPrimes = [769, 3329, 12289].map((q) => {
    const legendre5 = Number(powModBig(5n, BigInt((q - 1) / 2), BigInt(q)));
    return { q, mod256: q % 256, mod5: q % 5, legendre5 };
  });
  assert.equal((431 * 431 - 431 - 1) % 769, 0);
  assert.equal((10 * 10 - 10 - 1) % 89, 0);
  assert.equal((1256 * 1256 - 1256 - 1) % 7921, 0);

  const pronyAttack = runProny4PointAttack(spiroPinned8.arcs[0]);
  assert.ok(pronyAttack.kappaErr < 1e-8, 'Prony attack failed to recover kappa');
  assert.ok(pronyAttack.aErr < 1e-8, 'Prony attack failed to recover A');
  assert.ok(pronyAttack.dErr < 1e-8, 'Prony attack failed to recover d');
  assert.ok(pronyAttack.phiErr < 1e-8, 'Prony attack failed to recover phi');

  // Pell-Golden Conic C_5(F_p): x^2 - 5 y^2 === 1 (mod p)
  // Inert prime p = 1000000007 (p % 5 == 2 => Legendre(5/p) = -1, cyclic order p + 1)
  const pInert = 1000000007n;
  const gPell = [9n, 4n]; // 9^2 - 5*4^2 = 1
  const pellCheck = (pt) => modPosBig(pt[0] * pt[0] - 5n * pt[1] * pt[1], pInert) === 1n;
  assert.ok(pellCheck(gPell));

  // Verify group order p + 1 on C_5(F_p)
  const idCheck = pellPow(gPell, pInert + 1n, pInert);
  assert.deepEqual(idCheck, [1n, 0n], 'Pell conic element failed Lagrange order p+1');

  // Dynamic Tour + Pinion-Keyed Pell & Complex Torus (Z/pZ)[i] Gear Walk (p === 3 mod 4)
  // Notice pInert = 1000000007 satisfies both p % 5 == 2 AND p % 4 == 3!
  const cMulMod = ([a, b], [c, d], p) => [
    modPosBig(a * c - b * d, p),
    modPosBig(a * d + b * c, p),
  ];
  // Base norm-1 torus generator u0 in (Z/pZ)[i] with a^2 + b^2 === 1 (mod p)
  // For example rational point ((1 - t^2)/(1 + t^2), 2t/(1 + t^2)) mod p with t = 2: (-3/5, 4/5)
  const inv5 = powModBig(5n, pInert - 2n, pInert);
  const u0 = [modPosBig(-3n * inv5, pInert), modPosBig(4n * inv5, pInert)];
  assert.equal(modPosBig(u0[0] * u0[0] + u0[1] * u0[1], pInert), 1n);

  let pellState = [1n, 0n];
  let torusState = [1n, 0n];
  for (let k = 0; k < spiroPinned8.arcs.length; k++) {
    const arc = spiroPinned8.arcs[k];
    const sqK = pinned8.tour[k];
    const scalarK = BigInt((sqK + 1) * arc.Z_r + (k + 1) * 17);
    pellState = pellMul(pellState, pellPow(gPell, scalarK, pInert), pInert);
    assert.ok(pellCheck(pellState));
    // Torus walk with pinion coupling
    const stepPow = BigInt(arc.Z_R - arc.Z_r + sqK);
    let uStep = [1n, 0n];
    let curU = u0;
    let e = stepPow;
    while (e > 0n) {
      if (e & 1n) uStep = cMulMod(uStep, curU, pInert);
      curU = cMulMod(curU, curU, pInert);
      e >>= 1n;
    }
    torusState = cMulMod(torusState, uStep, pInert);
    assert.equal(modPosBig(torusState[0] * torusState[0] + torusState[1] * torusState[1], pInert), 1n);
  }

  const telemetry = {
    pillar1_gear_square_metric: {
      dimensionlessUnit_s: 1,
      knightChord_sqrt5: +SQRT5.toFixed(15),
      goldenSum_phi_plus_invPhi: +(PHI + INV_PHI).toFixed(15),
      goldenToothPitch_pTooth: +P_TOOTH.toFixed(12),
      teethPerKnightChord: 5,
      statorMetricTable: metricTable,
    },
    pillar2_multiboard_scaling: {
      parityObstructions,
      solvedTours: multiBoardResults,
    },
    pillar3_pinned_marks: {
      validPinned8x8: {
        solved: pinned8.solved,
        nodes: pinned8.nodes,
        solveMs: pinned8.elapsedMs,
        maxEndpointErr: spiroPinned8.maxEndpointErr,
        meanStretch: spiroPinned8.meanStretch,
        maxStretch: spiroPinned8.maxStretch,
        pinnedSteps: pins8.map(([t, s]) => ({ t, x: s % 8, y: Math.floor(s / 8) })),
      },
      validPinned13x13: {
        solved: pinned13.solved,
        nodes: pinned13.nodes,
        solveMs: pinned13.elapsedMs,
        maxEndpointErr: spiroPinned13.maxEndpointErr,
        meanStretch: spiroPinned13.meanStretch,
        maxStretch: spiroPinned13.maxStretch,
        pinnedSteps: pins13.map(([t, s]) => ({ t, x: s % 13, y: Math.floor(s / 13) })),
      },
      refutations,
    },
    pillar4_crypto_analysis: {
      numerakPrimes,
      prony4PointAttack: pronyAttack,
      pellConicGroup: {
        inertPrime: pInert.toString(),
        generator: gPell.map(String),
        finalPellCommitment: pellState.map(String),
        finalTorusNorm1State: torusState.map(String),
        orderCheckPassed: true,
      },
    },
  };

  console.log(JSON.stringify(telemetry, null, 2));
  console.log('ALL_EXTENSION_STUDY_1_CHECKS_PASSED');
}

main();
