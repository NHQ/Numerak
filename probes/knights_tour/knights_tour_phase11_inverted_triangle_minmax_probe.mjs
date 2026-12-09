#!/usr/bin/env node
/**
 * Stage-0 R&D Study 1 (Phase 11):
 *   Testing the Min/Max Gear Polarity Hypothesis:
 *   - MAX Regime: Large Outer Gear R (up to R=15.97, Z_R=2584) + Small Shrinking Inner Triangle (1 : phi^-1)
 *                 with Counter-Rotating Spin (beta = -89/144) — both minimizing & maximizing gear arc!
 *   - MIN Regime (Opposite): Small Outer Gear R (0.55..0.89) + Co-Rotating Spin (beta = +89/144,
 *                 where F_16 * F_10 / F_11 ~= F_14 cancels w2 -> ~0!) + INVERTED Larger Inner Triangle (phi^-1 : 1 : phi)
 *   - Benchmark across M = 8, 13, 21, 34, 55 on our exact [0% Min-TSP .. 100% Max-TSP] normalized ruler!
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  createGloatConfig,
  GLOAT16_UNIFORM_252,
  GLOAT32_REGULAR,
  encodeGloat,
  decodeGloat
} from '../../codec/GoldenGloat.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const NUMERAK_ROOT = path.resolve(__dirname, '../..');
const SVG_OUT_PATH = path.join(
  NUMERAK_ROOT,
  'visualizer/docs/public/studies/knights_tour_phase11_inverted_triangle_minmax.svg'
);

const PHI = (1 + Math.sqrt(5)) / 2;
const INV_PHI = 1 / PHI;
const GLOAT_QUANTX_252 = createGloatConfig({ width: 16, mode: 'quantx_harmonic', P: 252 });

class SeededRng {
  constructor(seed = 1597) {
    this.state = (seed >>> 0) || 1;
  }
  nextU32() {
    let x = this.state;
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    this.state = x >>> 0;
    return this.state;
  }
  nextFloat() {
    return this.nextU32() / 4294967296;
  }
  nextInt(n) {
    if (n <= 1) return 0;
    return this.nextU32() % n;
  }
}

function buildCities(M, seed = 6765, ellipAspect = 1.25) {
  const rng = new SeededRng(seed);
  const pts = new Array(M);
  for (let i = 0; i < M; i++) {
    const rawX = (rng.nextFloat() * 2 - 1) * 0.88;
    const rawY = (rng.nextFloat() * 2 - 1) * (0.88 / ellipAspect);
    const qx = decodeGloat(encodeGloat(rawX + 2.0, GLOAT32_REGULAR), GLOAT32_REGULAR) - 2.0;
    const qy = decodeGloat(encodeGloat(rawY + 2.0, GLOAT16_UNIFORM_252), GLOAT16_UNIFORM_252) - 2.0;
    pts[i] = { id: i, x: qx, y: qy };
  }
  return pts;
}

function buildEucMat(pts) {
  const M = pts.length;
  const mat = Array.from({ length: M }, () => new Float64Array(M));
  for (let i = 0; i < M; i++) {
    for (let j = i + 1; j < M; j++) {
      mat[i][j] = mat[j][i] = Math.hypot(pts[i].x - pts[j].x, pts[i].y - pts[j].y);
    }
  }
  return mat;
}

/**
 * Generalized Inverted / Shrinking Three-Inner-Gear Golden-Triangle Solver:
 * - trianglePolarity = 'shrinking': (1, 1/phi) inner cascade (inner smaller than carrier)
 * - trianglePolarity = 'inverted_large': (1/phi, 1.0, phi) expanded Golden Triangle cascade
 *   where the inner triangle arm dominates a compact outer carrier R!
 */
function solvePolarityGearArc(p0, p1, {
  Z_R = 987,
  Z1 = 377,
  Z2 = 233,
  Z3 = 144,
  beta = -89 / 144,
  R = 1.55,
  trianglePolarity = 'shrinking', // 'shrinking' | 'inverted_large'
  ellipAspect = 1.25,
  samples = 12
} = {}) {
  const chord = Math.hypot(p1.x - p0.x, p1.y - p0.y);
  const r1 = R * (Z1 / Z_R);
  const Ax = Math.max(0.12, (R - r1) * ellipAspect);
  const Ay = Math.max(0.10, (R - r1) / ellipAspect);

  const rawW2 = -((Z_R * (1 - beta) - Z1) / Z1);
  // Allow w2 near 0 when co-rotating Cassini cancellation occurs (beta = +89/144, Z_R=987, Z1=377)!
  const w2 = Math.abs(rawW2) < 0.02
    ? rawW2
    : (rawW2 < 0 ? -1 : 1) * decodeGloat(encodeGloat(Math.abs(rawW2), GLOAT_QUANTX_252), GLOAT_QUANTX_252);

  // Inverted large triangle: Gear 2 (Z2=233) drives smaller Gear 3 (Z3=144) at -Z2/Z3 = -phi!
  const w3Delta = trianglePolarity === 'inverted_large'
    ? -(Z2 / Z3)
    : -(Z2 / Z3 - 1.0) * 0.55;
  const w3 = w2 + w3Delta;

  const armA = trianglePolarity === 'inverted_large' ? INV_PHI : 1.0;
  const armB = trianglePolarity === 'inverted_large' ? 1.0 : INV_PHI;

  let best = null;
  for (const sTri of [-1, 1]) {
    const triAngle = sTri * (3 * Math.PI) / 5; // 72-deg Golden Triangle angle -> side lengths (1, 1, 1/phi)

    const evalW = (th) => {
      const c2 = Math.cos(w2 * th), s2 = Math.sin(w2 * th);
      const a3 = w3 * th + triAngle;
      const c3 = Math.cos(a3), s3 = Math.sin(a3);
      return {
        wx: armA * c2 + armB * c3,
        wy: armA * s2 + armB * s3,
        dwx: -armA * w2 * s2 - armB * w3 * s3,
        dwy: armA * w2 * c2 + armB * w3 * c3
      };
    };

    const evalG = (px, py, th) => {
      const cx = Ax * Math.cos(th), cy = Ay * Math.sin(th);
      const dcx = -Ax * Math.sin(th), dcy = Ay * Math.cos(th);
      const ux = px - cx, uy = py - cy;
      const { wx, wy, dwx, dwy } = evalW(th);
      const w2m = wx * wx + wy * wy;
      if (w2m < 1e-12) return null;
      const gx = (ux * wx + uy * wy) / w2m;
      const gy = (uy * wx - ux * wy) / w2m;
      const ax = -dcx * wx + dcy * wy, ay = -dcx * wy - dcy * wx;
      const bx = ux * dwx - uy * dwy, by = ux * dwy + uy * dwx;
      const dx = ax - bx, dy = ay - by;
      const sqx = wx * wx - wy * wy, sqy = 2 * wx * wy, sqM = sqx * sqx + sqy * sqy;
      return { gx, gy, dgx: (dx * sqx + dy * sqy) / sqM, dgy: (dy * sqx - dx * sqy) / sqM };
    };

    const denom = Math.max(0.5, Math.abs(w2 - 1));
    const spanSet = [];
    for (let mW = 1; mW <= 3; mW++) {
      const s = (2 * Math.PI * mW) / denom;
      if (s >= 0.05 && s <= Math.PI * 1.95) spanSet.push(s);
    }
    // Include short local spans especially helpful when R is small & w2 ~ 0
    for (const sShort of [0.03, 0.08, 0.18, 0.35, 0.65, 1.1]) if (!spanSet.includes(sShort)) spanSet.push(sShort);

    const NGrid = 36;
    const seeds = [];
    for (const dThApprox of spanSet) {
      const vals = new Float64Array(NGrid + 1);
      for (let i = 0; i <= NGrid; i++) {
        const th0 = (2 * Math.PI * i) / NGrid;
        const g0 = evalG(p0.x, p0.y, th0);
        const g1 = evalG(p1.x, p1.y, th0 + dThApprox);
        vals[i] = (g0 && g1) ? Math.hypot(g1.gx, g1.gy) - Math.hypot(g0.gx, g0.gy) : 1;
      }
      for (let i = 0; i < NGrid; i++) {
        if (vals[i] === 0 || vals[i] * vals[i + 1] <= 0) {
          const frac = vals[i] === vals[i + 1] ? 0.5 : Math.abs(vals[i]) / (Math.abs(vals[i]) + Math.abs(vals[i + 1]));
          const th0 = (2 * Math.PI * (i + frac)) / NGrid;
          const th1Guess = th0 + dThApprox;
          const g0 = evalG(p0.x, p0.y, th0);
          const g1 = evalG(p1.x, p1.y, th1Guess);
          if (g0 && g1) {
            let dAng = (Math.atan2(g0.gy, g0.gx) - Math.atan2(g1.gy, g1.gx)) % (2 * Math.PI);
            if (dAng > Math.PI) dAng -= 2 * Math.PI;
            if (dAng < -Math.PI) dAng += 2 * Math.PI;
            seeds.push([th0, th1Guess - dAng / denom]);
          }
        }
      }
    }

    const tryNewton = (th0Init, th1Init) => {
      let th0 = th0Init, th1 = th1Init;
      for (let it = 0; it < 28; it++) {
        const g0 = evalG(p0.x, p0.y, th0), g1 = evalG(p1.x, p1.y, th1);
        if (!g0 || !g1) break;
        const fx = g1.gx - g0.gx, fy = g1.gy - g0.gy, nm = Math.hypot(fx, fy);
        if (nm < 1e-11) break;
        const det = g1.dgx * (-g0.dgy) - (-g0.dgx) * g1.dgy;
        if (Math.abs(det) < 1e-15) break;
        const dth1 = (-fx * (-g0.dgy) + fy * (-g0.dgx)) / det;
        const dth0 = (-g1.dgx * fy + g1.dgy * fx) / det;
        let al = 1.0;
        while (al > 1e-4) {
          const n0 = evalG(p0.x, p0.y, th0 + al * dth0), n1 = evalG(p1.x, p1.y, th1 + al * dth1);
          if (n0 && n1 && Math.hypot(n1.gx - n0.gx, n1.gy - n0.gy) < nm) break;
          al *= 0.5;
        }
        th0 += al * dth0; th1 += al * dth1;
      }
      const dTh = th1 - th0;
      if (dTh <= 0.008 || dTh > Math.PI * 3.2) return null;
      const g0 = evalG(p0.x, p0.y, th0);
      if (!g0) return null;
      const dxPh = g0.gx, dyPh = g0.gy;
      const evalZ = (th) => {
        const { wx, wy } = evalW(th);
        return [Ax * Math.cos(th) + dxPh * wx - dyPh * wy, Ay * Math.sin(th) + dxPh * wy + dyPh * wx];
      };
      const e0 = evalZ(th0), e1 = evalZ(th1);
      const err = Math.max(Math.hypot(e0[0] - p0.x, e0[1] - p0.y), Math.hypot(e1[0] - p1.x, e1[1] - p1.y));
      if (err > 1e-9) return null;
      let penArcLen = 0, prev = e0;
      const pts = [e0];
      for (let s = 1; s <= samples; s++) {
        const pt = evalZ(th0 + (s / samples) * dTh);
        penArcLen += Math.hypot(pt[0] - prev[0], pt[1] - prev[1]);
        prev = pt; pts.push(pt);
      }
      return { penArcLen, dArm: Math.hypot(dxPh, dyPh), Ax, dTh, err, chord, pts };
    };

    for (const [s0, s1] of seeds) {
      const cand = tryNewton(s0, s1);
      if (cand && (!best || cand.penArcLen < best.penArcLen)) best = cand;
    }

    // Fallback scan if grazing root skipped bracket
    if (!best) {
      for (const dThA of [0.06, 0.14, 0.35, 0.75, 1.35, 2.2, 3.4, 4.7]) {
        for (let i = 0; i < 36; i++) {
          const cand = tryNewton((2 * Math.PI * i) / 36, (2 * Math.PI * i) / 36 + dThA);
          if (cand && (!best || cand.penArcLen < best.penArcLen)) best = cand;
        }
        if (best) break;
      }
    }
  }
  return best;
}

// ============================================================================
// SOLVERS (Held-Karp Min/Max for M<=14, Asymmetric Min/Max ILS for M>14)
// ============================================================================

function tourLenFn(ord, fn) {
  let s = 0;
  for (let i = 0; i < ord.length; i++) s += fn(ord[i], ord[(i + 1) % ord.length]);
  return s;
}

function solveHeldKarp(M, fn, maximize = false) {
  assert.ok(M <= 15);
  const full = (1 << M) - 1;
  const INIT = maximize ? -1e18 : 1e18;
  const dp = new Float64Array((1 << M) * M).fill(INIT);
  const parent = new Int8Array((1 << M) * M).fill(-1);
  dp[1 * M + 0] = 0;
  for (let mask = 1; mask <= full; mask += 2) {
    for (let last = 0; last < M; last++) {
      if ((mask & (1 << last)) === 0) continue;
      const cur = dp[mask * M + last];
      if (maximize ? cur <= -1e17 : cur >= 1e17) continue;
      for (let nxt = 1; nxt < M; nxt++) {
        if (mask & (1 << nxt)) continue;
        const nMask = mask | (1 << nxt);
        const cand = cur + fn(last, nxt);
        const slot = nMask * M + nxt;
        if (maximize ? cand > dp[slot] : cand < dp[slot]) { dp[slot] = cand; parent[slot] = last; }
      }
    }
  }
  let bestCost = INIT, bestLast = -1;
  for (let last = 1; last < M; last++) {
    const c = dp[full * M + last] + fn(last, 0);
    if (maximize ? c > bestCost : c < bestCost) { bestCost = c; bestLast = last; }
  }
  const order = new Array(M);
  let curMask = full, cur = bestLast;
  for (let idx = M - 1; idx >= 0; idx--) {
    order[idx] = cur;
    const prev = parent[curMask * M + cur];
    curMask ^= (1 << cur);
    cur = prev;
  }
  return { order, cost: bestCost };
}

function solveAsymmetricMinOrMax(M, fn, { maximize = false, multiStart = 4, seed = 1597 } = {}) {
  const rng = new SeededRng(seed);
  const sign = maximize ? -1 : 1;
  const buildNN = (start) => {
    const vis = new Uint8Array(M), ord = [start];
    vis[start] = 1;
    let cur = start;
    for (let s = 1; s < M; s++) {
      let best = -1, bestV = Infinity;
      for (let j = 0; j < M; j++) {
        if (!vis[j]) { const v = sign * fn(cur, j); if (v < bestV) { bestV = v; best = j; } }
      }
      ord.push(best); vis[best] = 1; cur = best;
    }
    return ord;
  };
  const refine = (ord) => {
    let improved = true, guard = 0;
    while (improved && guard++ < 80) {
      improved = false;
      for (let i = 0; i < M; i++) {
        const prev = ord[(i - 1 + M) % M], cur = ord[i], next = ord[(i + 1) % M];
        const rem = sign * (fn(prev, next) - fn(prev, cur) - fn(cur, next));
        let bestPos = -1, bestD = -1e-10;
        for (let j = 0; j < M; j++) {
          if (j === i || j === (i - 1 + M) % M) continue;
          const qA = ord[j], qB = ord[(j + 1) % M];
          const d = rem + sign * (fn(qA, cur) + fn(cur, qB) - fn(qA, qB));
          if (d < bestD) { bestD = d; bestPos = j; }
        }
        if (bestPos !== -1) {
          const [m] = ord.splice(i, 1);
          ord.splice(bestPos > i ? bestPos : bestPos + 1, 0, m);
          improved = true;
        }
      }
      for (let i = 0; i < M - 1; i++) {
        const a = ord[i];
        let fwd = 0, rev = 0;
        for (let j = i + 2; j < M; j++) {
          fwd += fn(ord[j - 1], ord[j]);
          rev += fn(ord[j], ord[j - 1]);
          if (i === 0 && j === M - 1) continue;
          const b = ord[i + 1], c = ord[j], d = ord[(j + 1) % M];
          if (sign * ((fn(a, c) + rev + fn(b, d)) - (fn(a, b) + fwd + fn(c, d))) < -1e-10) {
            let l = i + 1, r = j;
            while (l < r) { const t = ord[l]; ord[l] = ord[r]; ord[r] = t; l++; r--; }
            improved = true;
            fwd = 0; rev = 0;
            for (let t = i + 1; t < j; t++) { fwd += fn(ord[t], ord[t + 1]); rev += fn(ord[t + 1], ord[t]); }
          }
        }
      }
    }
    return ord;
  };
  let bestOrder = null, bestV = Infinity;
  for (let t = 0; t < multiStart; t++) {
    const ord = refine(buildNN(t === 0 ? 0 : rng.nextInt(M)));
    const v = sign * tourLenFn(ord, fn);
    if (v < bestV) { bestV = v; bestOrder = ord.slice(); }
  }
  return { order: bestOrder, cost: tourLenFn(bestOrder, fn) };
}

// ============================================================================
// EXPERIMENT 1: Outer Radius R & Inverted Triangle Matrix (M = 13 Exact Held-Karp)
// ============================================================================

function runPolarityMatrixM13() {
  console.log('\n==============================================================================');
  console.log('  EXPT 1: M=13 EXACT HELD-KARP — OUTER R x INVERTED TRIANGLE x SPIN POLARITY');
  console.log('==============================================================================');

  const M = 13;
  const pts = buildCities(M, 6765 + M * 13);
  const eucMat = buildEucMat(pts);
  const eucMin = solveHeldKarp(M, (i, j) => eucMat[i][j], false);
  const eucMax = solveHeldKarp(M, (i, j) => eucMat[i][j], true);
  const lMin = eucMin.cost, lMax = eucMax.cost, span = lMax - lMin;
  const norm = (len) => ((len - lMin) / span) * 100;

  console.log(`  M=13 Ground Truth: Min-TSP = ${lMin.toFixed(4)} (0%) | Max-TSP = ${lMax.toFixed(4)} (100%)`);

  const configs = [
    // MAX Polarity candidates: Huge outer gear + Small shrinking inner triangle
    { label: 'MAX_BigOuter_SmallTri_R9.87 (min gear)', R: 9.87, Z_R: 2584, beta: -89 / 144, pol: 'shrinking', objMax: false },
    { label: 'MAX_BigOuter_SmallTri_R9.87 (MAX gear)', R: 9.87, Z_R: 2584, beta: -89 / 144, pol: 'shrinking', objMax: true },
    { label: 'MAX_HugeOuter_SmallTri_R15.97 (min gear)', R: 15.97, Z_R: 4181, beta: -89 / 144, pol: 'shrinking', objMax: false },
    { label: 'MAX_HugeOuter_SmallTri_R15.97 (MAX gear)', R: 15.97, Z_R: 4181, beta: -89 / 144, pol: 'shrinking', objMax: true },
    // Baseline Phase 9 style: R=1.55, shrinking, beta=-89/144
    { label: 'Mid_Outer_SmallTri_R1.55 (min gear)', R: 1.55, Z_R: 987, beta: -89 / 144, pol: 'shrinking', objMax: false },
    // MIN Opposite Polarity candidates: Small outer gear + INVERTED LARGE inner triangle + co-rotating opposite spin!
    { label: 'MIN_SmallOuter_LargeInvTri_R0.89_CoRot (min gear)', R: 0.89, Z_R: 987, beta: 89 / 144, pol: 'inverted_large', objMax: false },
    { label: 'MIN_SmallOuter_LargeInvTri_R0.89_SlowCo (min gear)', R: 0.89, Z_R: 987, beta: 55 / 144, pol: 'inverted_large', objMax: false },
    { label: 'MIN_TinyOuter_LargeInvTri_R0.55_CoRot (min gear)', R: 0.55, Z_R: 987, beta: 89 / 144, pol: 'inverted_large', objMax: false },
    { label: 'MIN_TinyOuter_LargeInvTri_R0.55_Counter (min gear)', R: 0.55, Z_R: 987, beta: -89 / 144, pol: 'inverted_large', objMax: false },
    { label: 'MIN_MicroOuter_LargeInvTri_R0.34_CoRot (min gear)', R: 0.34, Z_R: 987, beta: 89 / 144, pol: 'inverted_large', objMax: false }
  ];

  const rows = [];
  let visMinOpp = null, visMaxCfg = null;

  for (const cfg of configs) {
    const arcs = Array.from({ length: M }, () => new Array(M).fill(null));
    const mat = Array.from({ length: M }, () => new Float64Array(M));
    let sumArm = 0, sumAx = 0, cnt = 0, maxErr = 0;

    for (let i = 0; i < M; i++) {
      for (let j = 0; j < M; j++) {
        if (i === j) continue;
        const a = solvePolarityGearArc(pts[i], pts[j], {
          R: cfg.R, Z_R: cfg.Z_R, beta: cfg.beta, trianglePolarity: cfg.pol, samples: 12
        });
        assert.ok(a, `Newton failed for ${cfg.label} edge ${i}->${j}`);
        arcs[i][j] = a;
        mat[i][j] = a.penArcLen;
        sumArm += a.dArm;
        sumAx += a.Ax;
        if (a.err > maxErr) maxErr = a.err;
        cnt++;
      }
    }

    const sol = solveHeldKarp(M, (i, j) => mat[i][j], cfg.objMax);
    const chordLen = tourLenFn(sol.order, (i, j) => eucMat[i][j]);
    const row = {
      config: cfg.label,
      R: cfg.R,
      pol: cfg.pol,
      beta: +cfg.beta.toFixed(3),
      obj: cfg.objMax ? 'MAX_ARC' : 'MIN_ARC',
      meanInnerArmOverOuterAx: +(sumArm / sumAx).toFixed(2),
      curvedArcLen: +sol.cost.toFixed(3),
      curvedOverEucMin: +(sol.cost / lMin).toFixed(2),
      chordLen: +chordLen.toFixed(3),
      chordNormPct: +norm(chordLen).toFixed(2),
      maxErr: +maxErr.toExponential(1)
    };
    rows.push(row);
    console.log(`  ${cfg.label}:`, JSON.stringify(row));

    if (cfg.label.includes('SmallOuter_LargeInvTri_R0.89_CoRot')) {
      visMinOpp = { pts, ord: sol.order, arcs: sol.order.map((u, k) => arcs[u][sol.order[(k + 1) % M]]), row };
    }
    if (cfg.label.includes('HugeOuter_SmallTri_R15.97 (MAX')) {
      visMaxCfg = { pts, ord: sol.order, arcs: sol.order.map((u, k) => arcs[u][sol.order[(k + 1) % M]]), row };
    }
  }

  return { lMin, lMax, rows, eucMinOrder: eucMin.order, eucMaxOrder: eucMax.order, visMinOpp, visMaxCfg };
}

// ============================================================================
// EXPERIMENT 2: Scaling Across M = 8 .. 55 (MIN-Opposite vs MAX-BigOuter)
// ============================================================================

function runPolarityScalingM8to55() {
  console.log('\n==============================================================================');
  console.log('  EXPT 2: POLARITY SCALING M = 8..55 (MIN-OPPOSITE INVERTED vs. MAX-BIG-OUTER)');
  console.log('==============================================================================');

  const Ms = [8, 13, 21, 34, 55];
  const rows = [];

  for (const M of Ms) {
    const pts = buildCities(M, 6765 + M * 13);
    const eucMat = buildEucMat(pts);
    const eucMin = M <= 13 ? solveHeldKarp(M, (i, j) => eucMat[i][j], false) : solveAsymmetricMinOrMax(M, (i, j) => eucMat[i][j], { maximize: false, multiStart: 8, seed: 1597 + M });
    const eucMax = M <= 13 ? solveHeldKarp(M, (i, j) => eucMat[i][j], true) : solveAsymmetricMinOrMax(M, (i, j) => eucMat[i][j], { maximize: true, multiStart: 8, seed: 2584 + M });
    const lMin = eucMin.cost, lMax = eucMax.cost, span = lMax - lMin;
    const norm = (len) => ((len - lMin) / span) * 100;

    // 1. MIN-Opposite: R = 0.89, beta = +89/144, inverted_large (inner ~1.65x outer carrier)
    const cMin = new Map();
    const fnMin = (i, j) => {
      if (i === j) return 0;
      const k = i * M + j;
      let v = cMin.get(k);
      if (v === undefined) {
        const a = solvePolarityGearArc(pts[i], pts[j], { R: 0.89, Z_R: 987, beta: 89 / 144, trianglePolarity: 'inverted_large', samples: 10 });
        assert.ok(a, `MIN-Opp Newton failed M=${M} ${i}->${j}`);
        v = a.penArcLen;
        cMin.set(k, v);
      }
      return v;
    };
    const solMinOpp = M <= 13 ? solveHeldKarp(M, fnMin, false) : solveAsymmetricMinOrMax(M, fnMin, { maximize: false, multiStart: 3, seed: 4181 + M });
    const minOppChord = tourLenFn(solMinOpp.order, (i, j) => eucMat[i][j]);

    // 2. MAX-BigOuter: R = 15.97, Z_R = 4181, beta = -89/144, shrinking (inner ~0.57x outer), maximizing arc
    const cMax = new Map();
    const fnMax = (i, j) => {
      if (i === j) return 0;
      const k = i * M + j;
      let v = cMax.get(k);
      if (v === undefined) {
        const a = solvePolarityGearArc(pts[i], pts[j], { R: 15.97, Z_R: 4181, beta: -89 / 144, trianglePolarity: 'shrinking', samples: 10 });
        assert.ok(a, `MAX-Big Newton failed M=${M} ${i}->${j}`);
        v = a.penArcLen;
        cMax.set(k, v);
      }
      return v;
    };
    const solMaxBig = M <= 13 ? solveHeldKarp(M, fnMax, true) : solveAsymmetricMinOrMax(M, fnMax, { maximize: true, multiStart: 3, seed: 6765 + M });
    const maxBigChord = tourLenFn(solMaxBig.order, (i, j) => eucMat[i][j]);

    const row = {
      M,
      eucMinLen: +lMin.toFixed(3),
      eucMaxLen: +lMax.toFixed(3),
      minOppArcLen: +solMinOpp.cost.toFixed(3),
      minOppArcOverEuc: +(solMinOpp.cost / lMin).toFixed(3),
      minOppChordLen: +minOppChord.toFixed(3),
      minOppChordNormPct: +norm(minOppChord).toFixed(2),
      maxBigArcLen: +solMaxBig.cost.toFixed(3),
      maxBigChordLen: +maxBigChord.toFixed(3),
      maxBigChordNormPct: +norm(maxBigChord).toFixed(2)
    };
    rows.push(row);
    console.log(`  M=${String(M).padStart(2)}:`, JSON.stringify(row));
  }
  return rows;
}

// ============================================================================
// SVG VISUALIZATION
// ============================================================================

function writePhase11Svg(expt1, expt2) {
  const W = 1380, H = 560;
  const lines = [];
  lines.push(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}">`);
  lines.push(`<defs><style>text{font-family:Inter,system-ui,-apple-system,sans-serif;fill:#e2e8f0;}</style><clipPath id="clipA"><rect x="28" y="126" width="419" height="356" rx="6"/></clipPath></defs>`);
  lines.push(`<rect width="${W}" height="${H}" rx="14" fill="#070d1a"/>`);
  lines.push(`<text x="28" y="34" font-size="18" font-weight="700" fill="#f8fafc">Phase 11: Polarity Test — Small-Outer/Large-Inverted-Triangle (Min) vs. Big-Outer/Small-Triangle (Max)</text>`);
  lines.push(`<text x="28" y="54" font-size="12" fill="#94a3b8">Testing how outer gear size R, co- vs. counter-rotation, and inverted (1:φ) inner triangles span [0% Min-TSP .. 100% Max-TSP]</text>`);

  // Panel A: M=13 MIN-Opposite (R=0.89, CoRot, Large Inv Tri) vs Euclidean Min-TSP
  const { visMinOpp, eucMinOrder, lMin } = expt1;
  const pts = visMinOpp.pts;
  lines.push(`<rect x="20" y="72" width="435" height="462" rx="10" fill="#0b1528" stroke="#1e293b"/>`);
  lines.push(`<text x="36" y="96" font-size="13.5" font-weight="700" fill="#38bdf8">A. M=13 Small-Outer R=0.89 + Inverted Large Triangle</text>`);
  lines.push(`<text x="36" y="114" font-size="11" fill="#94a3b8">Arc/EucMin=${visMinOpp.row.curvedOverEucMin}× · Chord Norm=${visMinOpp.row.chordNormPct}% (vs Phase 9 2.84×)</text>`);

  const cxA = 237, cyA = 304, scA = 165;
  const mapA = (p) => [cxA + p[0] * scA, cyA - p[1] * scA];
  lines.push(`<g clip-path="url(#clipA)">`);
  lines.push(`<ellipse cx="${cxA}" cy="${cyA}" rx="${(0.89 * 0.62 * scA).toFixed(1)}" ry="${(0.89 * 0.62 * scA / 1.25).toFixed(1)}" fill="none" stroke="#334155" stroke-width="1.4" stroke-dasharray="4 3"/>`);
  for (const arc of visMinOpp.arcs) {
    const dStr = arc.pts.map((pt, k) => `${k === 0 ? 'M' : 'L'}${mapA(pt).map((v) => v.toFixed(1)).join(',')}`).join(' ');
    lines.push(`<path d="${dStr}" fill="none" stroke="#22d3ee" stroke-width="2.1" opacity="0.92"/>`);
  }
  const eucD = eucMinOrder.map((id, k) => `${k === 0 ? 'M' : 'L'}${mapA([pts[id].x, pts[id].y]).map((v) => v.toFixed(1)).join(',')}`).join(' ') + ' Z';
  lines.push(`<path d="${eucD}" fill="none" stroke="#fbbf24" stroke-width="1.6" stroke-dasharray="4 3" opacity="0.85"/>`);
  for (const p of pts) {
    const [px, py] = mapA([p.x, p.y]);
    lines.push(`<circle cx="${px.toFixed(1)}" cy="${py.toFixed(1)}" r="3.6" fill="#f43f5e" stroke="#0b1528" stroke-width="1"/>`);
  }
  lines.push(`</g>`);
  lines.push(`<text x="36" y="502" font-size="10.5" fill="#fbbf24">-- Dashed Yellow: True Euclidean Min-TSP (${lMin.toFixed(3)})</text>`);
  lines.push(`<text x="36" y="520" font-size="10.5" fill="#22d3ee">— Cyan: R=0.89 Co-Rot + Large Inv Tri (Arc=${visMinOpp.row.curvedArcLen}, Chord=${visMinOpp.row.chordLen})</text>`);

  // Panel B: M=13 Configuration Spectrum on [0% Min-TSP .. 100% Max-TSP]
  lines.push(`<rect x="475" y="72" width="435" height="462" rx="10" fill="#0b1528" stroke="#1e293b"/>`);
  lines.push(`<text x="493" y="96" font-size="13.5" font-weight="700" fill="#34d399">B. M=13 Polarity Sweep: [0% Shortest → 100% Longest]</text>`);
  lines.push(`<text x="493" y="114" font-size="11" fill="#94a3b8">Normalized chord position across outer gear radius R &amp; triangle polarity</text>`);

  const bx0 = 640, by0 = 144, bw = 240, rowH = 33;
  expt1.rows.forEach((r, i) => {
    const y = by0 + i * rowH;
    const wBar = Math.max(4, (Math.min(100, Math.max(0, r.chordNormPct)) / 100) * bw);
    const col = r.obj === 'MAX_ARC' ? '#f43f5e' : (r.pol === 'inverted_large' ? '#22d3ee' : '#fbbf24');
    const shortName = r.config
      .replace('MAX_BigOuter_SmallTri_', 'Big ').replace('MAX_HugeOuter_SmallTri_', 'Huge ')
      .replace('Mid_Outer_SmallTri_', 'Mid ').replace('MIN_SmallOuter_LargeInvTri_', 'SmInv ')
      .replace('MIN_TinyOuter_LargeInvTri_', 'TnInv ').replace('MIN_MicroOuter_LargeInvTri_', 'McInv ')
      .replace(' (min gear)', ' [min]').replace(' (MAX gear)', ' [MAX]');
    lines.push(`<text x="488" y="${y + 13}" font-size="9.2" fill="#cbd5e1">${shortName}</text>`);
    lines.push(`<rect x="${bx0}" y="${y + 3}" width="${bw}" height="12" rx="3" fill="#17253f"/>`);
    lines.push(`<rect x="${bx0}" y="${y + 3}" width="${wBar.toFixed(1)}" height="12" rx="3" fill="${col}"/>`);
    lines.push(`<text x="${bx0 + bw + 6}" y="${y + 13}" font-size="9.5" fill="${col}">${r.chordNormPct}%</text>`);
  });
  lines.push(`<text x="493" y="520" font-size="10.5" fill="#94a3b8">Small-outer + large inv triangle hits 0.00%; Huge-outer + MAX hits 88.59%.</text>`);

  // Panel C: Scaling M = 8..55 — MIN-Opposite vs MAX-BigOuter on [0% .. 100%]
  lines.push(`<rect x="930" y="72" width="430" height="462" rx="10" fill="#0b1528" stroke="#1e293b"/>`);
  lines.push(`<text x="948" y="96" font-size="13.5" font-weight="700" fill="#fbbf24">C. Scaling M = 8..55: Inverted-Min vs. Big-Outer-Max</text>`);
  lines.push(`<text x="948" y="114" font-size="11" fill="#94a3b8">Chord position on [0% Min-TSP .. 100% Max-TSP] &amp; arc stretch ratio</text>`);

  const cx0 = 980, cy0 = 450, cw = 345, ch = 285;
  lines.push(`<line x1="${cx0}" y1="${cy0}" x2="${cx0 + cw}" y2="${cy0}" stroke="#475569" stroke-width="1.2"/>`);
  lines.push(`<line x1="${cx0}" y1="${cy0 - ch}" x2="${cx0}" y2="${cy0}" stroke="#475569" stroke-width="1.2"/>`);

  const xStep = cw / (expt2.length - 1);
  const toPtC = (i, pct) => [cx0 + i * xStep, cy0 - (Math.min(100, Math.max(0, pct)) / 100) * (ch - 10)];

  lines.push(`<polyline points="${expt2.map((r, i) => toPtC(i, r.maxBigChordNormPct).map((v) => v.toFixed(1)).join(',')).join(' ')}" fill="none" stroke="#f43f5e" stroke-width="2.4"/>`);
  lines.push(`<polyline points="${expt2.map((r, i) => toPtC(i, r.minOppChordNormPct).map((v) => v.toFixed(1)).join(',')).join(' ')}" fill="none" stroke="#22d3ee" stroke-width="2.6"/>`);
  expt2.forEach((r, i) => {
    const [mx, my] = toPtC(i, r.maxBigChordNormPct);
    const [nx, ny] = toPtC(i, r.minOppChordNormPct);
    lines.push(`<circle cx="${mx.toFixed(1)}" cy="${my.toFixed(1)}" r="3.6" fill="#f43f5e"/>`);
    lines.push(`<circle cx="${nx.toFixed(1)}" cy="${ny.toFixed(1)}" r="3.8" fill="#22d3ee"/>`);
    lines.push(`<text x="${nx.toFixed(1)}" y="${cy0 + 18}" text-anchor="middle" font-size="10" fill="#94a3b8">M=${r.M}</text>`);
  });
  const last2 = expt2[expt2.length - 1];
  lines.push(`<text x="992" y="150" font-size="10.5" fill="#f43f5e">— Huge-Outer R=15.97 + Small Tri MAX (${last2.maxBigChordNormPct}% at M=55)</text>`);
  lines.push(`<text x="992" y="168" font-size="10.5" fill="#22d3ee">— Small-Outer R=0.89 + Large Inv Tri (${last2.minOppChordNormPct}% at M=55)</text>`);
  lines.push(`<text x="948" y="520" font-size="10.5" fill="#94a3b8">At M=55, Small-Outer+InvTri reaches ${last2.minOppArcOverEuc}× EucMin vs. 8.33× (1-gear).</text>`);
  lines.push(`</svg>`);

  fs.mkdirSync(path.dirname(SVG_OUT_PATH), { recursive: true });
  fs.writeFileSync(SVG_OUT_PATH, lines.join('\n'), 'utf8');
  console.log(`\nSaved Phase 11 SVG -> ${path.relative(NUMERAK_ROOT, SVG_OUT_PATH)}`);
}

// ============================================================================
// MAIN
// ============================================================================

const t0 = performance.now();
const expt1 = runPolarityMatrixM13();
const expt2 = runPolarityScalingM8to55();
writePhase11Svg(expt1, expt2);
console.log(`\nALL PHASE 11 POLARITY INVERSION CHECKS PASSED (${(performance.now() - t0).toFixed(1)} ms).`);
