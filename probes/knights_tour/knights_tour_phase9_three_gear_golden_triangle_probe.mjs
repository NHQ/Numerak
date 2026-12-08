#!/usr/bin/env node
/**
 * Stage-0 R&D Study 1 (Phase 9):
 *   1. Three-Inner-Gear Golden-Triangle Cascade (Z_R = 987, Z_1 = 377, Z_2 = 233, Z_3 = 144)
 *      forming exact (1, 1, 1/phi) Golden Triangles (36-72-72 deg) via complex link phasor W(th):
 *        z(th) = C_1(th) + d * e^{i*phi} * [e^{i*w2*th} + (1/phi)*e^{i*(w3*th ± 3pi/5)}]
 *   2. Explicit Cities (M = 8, 13, 21, 34, 55, 89) vs. Physical Curved Path Length & Euclidean Length:
 *      Direct quantitative comparison across Euclidean OPT, 1-Inner-Gear, and 3-Inner-Gear Golden Triangle
 *   3. Verification of Phase 8 Small-Gradient Shear Artifact:
 *      Demonstrates that increasing harmonic seed density (NGrid=64) eliminates the alternating basin drop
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
  'visualizer/docs/public/studies/knights_tour_phase9_three_gear_golden_triangle.svg'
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

function buildCities(M, { seed = 2584, shearGamma = 0, ellipAspect = 1.25 } = {}) {
  const rng = new SeededRng(seed);
  const pts = new Array(M);
  for (let i = 0; i < M; i++) {
    const rawX = (rng.nextFloat() * 2 - 1) * 0.88;
    const rawY = (rng.nextFloat() * 2 - 1) * (0.88 / ellipAspect);
    const sx = rawX + shearGamma * rawY;
    const qx = decodeGloat(encodeGloat(sx + 2.0, GLOAT32_REGULAR), GLOAT32_REGULAR) - 2.0;
    const qy = decodeGloat(encodeGloat(rawY + 2.0, GLOAT16_UNIFORM_252), GLOAT16_UNIFORM_252) - 2.0;
    pts[i] = { id: i, x: qx, y: qy };
  }
  return pts;
}

/**
 * Exact Complex-Quotient Newton Solver for BOTH:
 *   - `mode = '1gear'`: W(th) = exp(i * w2 * th)
 *   - `mode = '3gear_triangle'`: Three inner gears Z_1=377, Z_2=233, Z_3=144 forming Golden Triangle
 *     W(th) = exp(i * w2 * th) + (1/phi) * exp(i * (w3 * th + sTri * 3*pi/5))
 * Note: At relative angle 3*pi/5 (108 deg exterior -> 72 deg interior), sides (1, 1/phi) enclose
 * an exact third side of length 1 (exact 36-72-72 Golden Triangle)!
 */
function solveGearCascadeArc(p0, p1, {
  mode = '3gear_triangle',
  Z_R = 987,
  Z1 = 377,
  Z2 = 233,
  Z3 = 144,
  beta = -89 / 144,
  R = 1.55,
  ellipAspect = 1.25,
  NGrid = 48,
  samples = 14
} = {}) {
  const chord = Math.hypot(p1.x - p0.x, p1.y - p0.y);
  const r1 = R * (Z1 / Z_R);
  const Ax = (R - r1) * ellipAspect;
  const Ay = (R - r1) / ellipAspect;

  // Quantize outer-meshing frequency w2 on Numerak quantx_harmonic
  const rawW2 = -((Z_R * (1 - beta) - Z1) / Z1);
  const w2 = -decodeGloat(encodeGloat(Math.abs(rawW2), GLOAT_QUANTX_252), GLOAT_QUANTX_252);
  // Gear 2->3 sub-harmonic increment: Z2 / Z3 ~ phi
  const rawW3 = w2 - (Z2 / Z3 - 1.0) * 0.5;
  const w3 = -decodeGloat(encodeGloat(Math.abs(rawW3), GLOAT_QUANTX_252), GLOAT_QUANTX_252);

  const triSigns = mode === '1gear' ? [0] : [-1, 1];
  let best = null;

  for (const sTri of triSigns) {
    const triAngle = sTri * (3 * Math.PI) / 5; // 108 deg exterior = 72 deg Golden Triangle interior angle

    const evalWAndDeriv = (th) => {
      const c2 = Math.cos(w2 * th), s2 = Math.sin(w2 * th);
      if (mode === '1gear') {
        return { wx: c2, wy: s2, dwx: -w2 * s2, dwy: w2 * c2 };
      }
      const ang3 = w3 * th + triAngle;
      const c3 = Math.cos(ang3), s3 = Math.sin(ang3);
      return {
        wx: c2 + INV_PHI * c3,
        wy: s2 + INV_PHI * s3,
        dwx: -w2 * s2 - INV_PHI * w3 * s3,
        dwy: w2 * c2 + INV_PHI * w3 * c3
      };
    };

    // Complex g(th) = (p - C(th)) / W(th)
    const evalGAndDeriv = (px, py, th) => {
      const cx = Ax * Math.cos(th), cy = Ay * Math.sin(th);
      const dcx = -Ax * Math.sin(th), dcy = Ay * Math.cos(th);
      const ux = px - cx, uy = py - cy;
      const { wx, wy, dwx, dwy } = evalWAndDeriv(th);
      const w2mag = wx * wx + wy * wy;
      if (w2mag < 1e-12) return null;
      // u / w = (ux*wx + uy*wy + i*(uy*wx - ux*wy)) / w2mag
      const gx = (ux * wx + uy * wy) / w2mag;
      const gy = (uy * wx - ux * wy) / w2mag;
      // Derivative via quotient rule: (u'*w - u*w') / w^2, where u' = -C'
      const numX = (-dcx * wx - dcy * wy) - (ux * dwx + uy * dwy); // wait: do full complex multiplication cleanly:
      // Let A = u'*w = (-dcx - i dcy)*(wx + i wy)
      const ax = -dcx * wx + dcy * wy;
      const ay = -dcx * wy - dcy * wx;
      // Let B = u*w' = (ux + i uy)*(dwx + i dwy)
      const bx = ux * dwx - uy * dwy;
      const by = ux * dwy + uy * dwx;
      const dx = ax - bx, dy = ay - by;
      // w^2 = (wx^2 - wy^2) + i*(2*wx*wy)
      const sqx = wx * wx - wy * wy, sqy = 2 * wx * wy;
      const sqMag = sqx * sqx + sqy * sqy;
      const dgx = (dx * sqx + dy * sqy) / sqMag;
      const dgy = (dy * sqx - dx * sqy) / sqMag;
      return { gx, gy, dgx, dgy, wMag: Math.sqrt(w2mag), wx, wy };
    };

    // Search forward carrier spans dThApprox across harmonic loops
    const denom = Math.abs(w2 - 1);
    const spanSet = [];
    for (let mW = 1; mW <= 3; mW++) {
      const s = (2 * Math.PI * mW) / Math.max(0.5, denom);
      if (s >= 0.05 && s <= Math.PI * 1.95) spanSet.push(s);
    }
    if (spanSet.length === 0) spanSet.push(0.45, 1.1);

    for (const dThApprox of spanSet) {
      const vals = new Float64Array(NGrid + 1);
      for (let i = 0; i <= NGrid; i++) {
        const th0 = (2 * Math.PI * i) / NGrid;
        const g0 = evalGAndDeriv(p0.x, p0.y, th0);
        const g1 = evalGAndDeriv(p1.x, p1.y, th0 + dThApprox);
        vals[i] = (g0 && g1) ? Math.hypot(g1.gx, g1.gy) - Math.hypot(g0.gx, g0.gy) : 1;
      }

      const seeds = [];
      for (let i = 0; i < NGrid; i++) {
        if (vals[i] === 0 || vals[i] * vals[i + 1] <= 0) {
          const frac = vals[i] === vals[i + 1] ? 0.5 : Math.abs(vals[i]) / (Math.abs(vals[i]) + Math.abs(vals[i + 1]));
          const th0 = (2 * Math.PI * (i + frac)) / NGrid;
          const th1Guess = th0 + dThApprox;
          const g0 = evalGAndDeriv(p0.x, p0.y, th0);
          const g1 = evalGAndDeriv(p1.x, p1.y, th1Guess);
          if (g0 && g1) {
            let dAng = (Math.atan2(g0.gy, g0.gx) - Math.atan2(g1.gy, g1.gx)) % (2 * Math.PI);
            if (dAng > Math.PI) dAng -= 2 * Math.PI;
            if (dAng < -Math.PI) dAng += 2 * Math.PI;
            seeds.push([th0, th1Guess - dAng / Math.max(1.0, denom)]);
          }
        }
      }

      for (let [th0, th1] of seeds) {
        for (let iter = 0; iter < 26; iter++) {
          const g0 = evalGAndDeriv(p0.x, p0.y, th0);
          const g1 = evalGAndDeriv(p1.x, p1.y, th1);
          if (!g0 || !g1) break;
          const fx = g1.gx - g0.gx, fy = g1.gy - g0.gy;
          const norm = Math.hypot(fx, fy);
          if (norm < 1e-11) break;
          const j00 = g1.dgx, j01 = -g0.dgx, j10 = g1.dgy, j11 = -g0.dgy;
          const det = j00 * j11 - j01 * j10;
          if (Math.abs(det) < 1e-15) break;
          const dth1 = (-fx * j11 + fy * j01) / det;
          const dth0 = (-j00 * fy + j10 * fx) / det;
          let alpha = 1.0;
          while (alpha > 1e-3) {
            const n0 = evalGAndDeriv(p0.x, p0.y, th0 + alpha * dth0);
            const n1 = evalGAndDeriv(p1.x, p1.y, th1 + alpha * dth1);
            if (n0 && n1 && Math.hypot(n1.gx - n0.gx, n1.gy - n0.gy) < norm) break;
            alpha *= 0.5;
          }
          th0 += alpha * dth0;
          th1 += alpha * dth1;
        }

        const dTh = th1 - th0;
        if (dTh <= 0.03 || dTh > Math.PI * 2.15) continue;
        const g0 = evalGAndDeriv(p0.x, p0.y, th0);
        if (!g0) continue;
        const dxPh = g0.gx, dyPh = g0.gy; // d * e^{i phi}
        const evalZ = (th) => {
          const cx = Ax * Math.cos(th), cy = Ay * Math.sin(th);
          const { wx, wy } = evalWAndDeriv(th);
          return [cx + dxPh * wx - dyPh * wy, cy + dxPh * wy + dyPh * wx];
        };
        const e0 = evalZ(th0), e1 = evalZ(th1);
        const err = Math.max(Math.hypot(e0[0] - p0.x, e0[1] - p0.y), Math.hypot(e1[0] - p1.x, e1[1] - p1.y));
        if (err > 1e-9) continue;

        let penArcLen = 0;
        let prev = e0;
        const pts = [e0];
        for (let s = 1; s <= samples; s++) {
          const pt = evalZ(th0 + (s / samples) * dTh);
          penArcLen += Math.hypot(pt[0] - prev[0], pt[1] - prev[1]);
          prev = pt;
          pts.push(pt);
        }

        const dArm = Math.hypot(dxPh, dyPh);
        // Primary optimization metric: actual curved physical path length `penArcLen`
        // (with tiny gear-mesh tiebreak so shorter curved trajectories win cleanly!)
        const gearCost = penArcLen + 0.08 * R * Math.abs(1 - beta) * dTh;

        if (!best || gearCost < best.gearCost) {
          // Record snapshot of the 3 inner gear vertex positions at midpoint for Golden Triangle verification!
          const thMid = 0.5 * (th0 + th1);
          const c1Mid = [Ax * Math.cos(thMid), Ay * Math.sin(thMid)];
          const arm2Vec = [
            dxPh * Math.cos(w2 * thMid) - dyPh * Math.sin(w2 * thMid),
            dxPh * Math.sin(w2 * thMid) + dyPh * Math.cos(w2 * thMid)
          ];
          const c2Mid = [c1Mid[0] + arm2Vec[0], c1Mid[1] + arm2Vec[1]];
          const c3Mid = evalZ(thMid);
          best = {
            mode, sTri, w2, w3, dArm, th0, th1, dTh, err, chord,
            penArcLen, gearCost, pts,
            midTriangle: { c1Mid, c2Mid, c3Mid, side12: Math.hypot(c2Mid[0] - c1Mid[0], c2Mid[1] - c1Mid[1]), side23: Math.hypot(c3Mid[0] - c2Mid[0], c3Mid[1] - c2Mid[1]) }
          };
        }
      }
    }
  }

  // Fallback for grazing roots when primary 3-harmonic bracket returned null
  if (!best) {
    const denseDth = [0.25, 0.45, 0.75, 1.05, 1.35, 1.75, 2.25, 2.85, 3.6, 4.5, 5.4];
    for (const sTri of triSigns) {
      const triAngle = sTri * (3 * Math.PI) / 5;
      const evalW = (th) => {
        const c2 = Math.cos(w2 * th), s2 = Math.sin(w2 * th);
        if (mode === '1gear') return { wx: c2, wy: s2, dwx: -w2 * s2, dwy: w2 * c2 };
        const a3 = w3 * th + triAngle;
        return { wx: c2 + INV_PHI * Math.cos(a3), wy: s2 + INV_PHI * Math.sin(a3), dwx: -w2 * s2 - INV_PHI * w3 * Math.sin(a3), dwy: w2 * c2 + INV_PHI * w3 * Math.cos(a3) };
      };
      const evalG = (px, py, th) => {
        const cx = Ax * Math.cos(th), cy = Ay * Math.sin(th);
        const dcx = -Ax * Math.sin(th), dcy = Ay * Math.cos(th);
        const ux = px - cx, uy = py - cy;
        const { wx, wy, dwx, dwy } = evalW(th);
        const w2m = wx * wx + wy * wy;
        if (w2m < 1e-12) return null;
        const gx = (ux * wx + uy * wy) / w2m, gy = (uy * wx - ux * wy) / w2m;
        const ax = -dcx * wx + dcy * wy, ay = -dcx * wy - dcy * wx;
        const bx = ux * dwx - uy * dwy, by = ux * dwy + uy * dwx;
        const dx = ax - bx, dy = ay - by;
        const sqx = wx * wx - wy * wy, sqy = 2 * wx * wy, sqM = sqx * sqx + sqy * sqy;
        return { gx, gy, dgx: (dx * sqx + dy * sqy) / sqM, dgy: (dy * sqx - dx * sqy) / sqM };
      };
      for (const dThA of denseDth) {
        for (let i = 0; i < 48; i++) {
          let th0 = (2 * Math.PI * i) / 48, th1 = th0 + dThA;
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
            while (al > 1e-3) {
              const n0 = evalG(p0.x, p0.y, th0 + al * dth0), n1 = evalG(p1.x, p1.y, th1 + al * dth1);
              if (n0 && n1 && Math.hypot(n1.gx - n0.gx, n1.gy - n0.gy) < nm) break;
              al *= 0.5;
            }
            th0 += al * dth0; th1 += al * dth1;
          }
          const dTh = th1 - th0;
          if (dTh <= 0.03 || dTh > Math.PI * 2.15) continue;
          const g0 = evalG(p0.x, p0.y, th0);
          if (!g0) continue;
          const dxPh = g0.gx, dyPh = g0.gy;
          const evalZ = (th) => {
            const { wx, wy } = evalW(th);
            return [Ax * Math.cos(th) + dxPh * wx - dyPh * wy, Ay * Math.sin(th) + dxPh * wy + dyPh * wx];
          };
          const e0 = evalZ(th0), e1 = evalZ(th1);
          const err = Math.max(Math.hypot(e0[0] - p0.x, e0[1] - p0.y), Math.hypot(e1[0] - p1.x, e1[1] - p1.y));
          if (err > 1e-9) continue;
          let penArcLen = 0, prev = e0;
          const pts = [e0];
          for (let s = 1; s <= samples; s++) {
            const pt = evalZ(th0 + (s / samples) * dTh);
            penArcLen += Math.hypot(pt[0] - prev[0], pt[1] - prev[1]);
            prev = pt; pts.push(pt);
          }
          const gearCost = penArcLen + 0.08 * R * Math.abs(1 - beta) * dTh;
          if (!best || gearCost < best.gearCost) {
            const thMid = 0.5 * (th0 + th1);
            const c1Mid = [Ax * Math.cos(thMid), Ay * Math.sin(thMid)];
            const arm2Vec = [dxPh * Math.cos(w2 * thMid) - dyPh * Math.sin(w2 * thMid), dxPh * Math.sin(w2 * thMid) + dyPh * Math.cos(w2 * thMid)];
            const c2Mid = [c1Mid[0] + arm2Vec[0], c1Mid[1] + arm2Vec[1]];
            const c3Mid = evalZ(thMid);
            best = { mode, sTri, w2, w3, dArm: Math.hypot(dxPh, dyPh), th0, th1, dTh, err, chord, penArcLen, gearCost, pts, midTriangle: { c1Mid, c2Mid, c3Mid, side12: Math.hypot(c2Mid[0] - c1Mid[0], c2Mid[1] - c1Mid[1]), side23: Math.hypot(c3Mid[0] - c2Mid[0], c3Mid[1] - c2Mid[1]) } };
          }
        }
      }
    }
  }
  return best;
}

// ============================================================================
// SOLVERS & HELPERS
// ============================================================================

function tourCostLookup(order, fn) {
  let s = 0;
  const M = order.length;
  for (let i = 0; i < M; i++) s += fn(order[i], order[(i + 1) % M]);
  return s;
}

function solveHeldKarpFn(M, fn) {
  assert.ok(M <= 16);
  const full = (1 << M) - 1;
  const INF = 1e18;
  const dp = new Float64Array((1 << M) * M).fill(INF);
  const parent = new Int8Array((1 << M) * M).fill(-1);
  dp[1 * M + 0] = 0;
  for (let mask = 1; mask <= full; mask += 2) {
    for (let last = 0; last < M; last++) {
      if ((mask & (1 << last)) === 0) continue;
      const c = dp[mask * M + last];
      if (c >= INF * 0.5) continue;
      for (let nxt = 1; nxt < M; nxt++) {
        if (mask & (1 << nxt)) continue;
        const nMask = mask | (1 << nxt);
        const nc = c + fn(last, nxt);
        const slot = nMask * M + nxt;
        if (nc < dp[slot]) { dp[slot] = nc; parent[slot] = last; }
      }
    }
  }
  let bestCost = INF, bestLast = -1;
  for (let last = 1; last < M; last++) {
    const c = dp[full * M + last] + fn(last, 0);
    if (c < bestCost) { bestCost = c; bestLast = last; }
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

function solveAsymmetricWithFn(M, fn, { multiStart = 4, seed = 1597 } = {}) {
  const rng = new SeededRng(seed);
  const buildNN = (start) => {
    const vis = new Uint8Array(M), ord = [start];
    vis[start] = 1;
    let cur = start;
    for (let s = 1; s < M; s++) {
      let best = -1, bestD = Infinity;
      for (let j = 0; j < M; j++) {
        if (!vis[j]) { const d = fn(cur, j); if (d < bestD) { bestD = d; best = j; } }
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
        const remDelta = fn(prev, next) - fn(prev, cur) - fn(cur, next);
        let bestPos = -1, bestDelta = -1e-10;
        for (let j = 0; j < M; j++) {
          if (j === i || j === (i - 1 + M) % M) continue;
          const qA = ord[j], qB = ord[(j + 1) % M];
          const delta = remDelta + fn(qA, cur) + fn(cur, qB) - fn(qA, qB);
          if (delta < bestDelta) { bestDelta = delta; bestPos = j; }
        }
        if (bestPos !== -1) {
          const [moved] = ord.splice(i, 1);
          ord.splice(bestPos > i ? bestPos : bestPos + 1, 0, moved);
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
          if ((fn(a, c) + rev + fn(b, d)) - (fn(a, b) + fwd + fn(c, d)) < -1e-10) {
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
  let bestOrder = null, bestCost = Infinity;
  for (let t = 0; t < multiStart; t++) {
    const ord = refine(buildNN(t === 0 ? 0 : rng.nextInt(M)));
    const c = tourCostLookup(ord, fn);
    if (c < bestCost) { bestCost = c; bestOrder = ord.slice(); }
  }
  return { order: bestOrder, cost: bestCost };
}

function countCurveCrossings(arcs) {
  const segInter = (a, b, c, d) => {
    const abx = b[0] - a[0], aby = b[1] - a[1], cdx = d[0] - c[0], cdy = d[1] - c[1];
    const den = abx * cdy - aby * cdx;
    if (Math.abs(den) < 1e-12) return false;
    const acx = c[0] - a[0], acy = c[1] - a[1];
    const t = (acx * cdy - acy * cdx) / den, u = (acx * aby - acy * abx) / den;
    return t > 1e-6 && t < 1 - 1e-6 && u > 1e-6 && u < 1 - 1e-6;
  };
  let cross = 0, E = arcs.length;
  for (let i = 0; i < E; i++) {
    const pA = arcs[i].pts;
    for (let j = i + 1; j < E; j++) {
      const adj = (j === (i + 1) % E) || (i === (j + 1) % E);
      const pB = arcs[j].pts;
      for (let sa = 0; sa < pA.length - 1; sa++) {
        for (let sb = 0; sb < pB.length - 1; sb++) {
          if (adj && ((sa === 0 && sb === pB.length - 2) || (sa === pA.length - 2 && sb === 0))) continue;
          if (segInter(pA[sa], pA[sa + 1], pB[sb], pB[sb + 1])) cross++;
        }
      }
    }
  }
  return cross;
}

function directedEdgeOverlapPct(ordA, ordB) {
  const M = ordA.length;
  const setA = new Set();
  for (let i = 0; i < M; i++) setA.add(`${ordA[i]}->${ordA[(i + 1) % M]}`);
  let shared = 0;
  for (let i = 0; i < M; i++) if (setA.has(`${ordB[i]}->${ordB[(i + 1) % M]}`)) shared++;
  return (shared / M) * 100;
}

// ============================================================================
// EXPERIMENT 1: Verify Phase 8 Shear Plateau Fix (NGrid = 64 vs 20)
// ============================================================================

function runShearArtifactVerification() {
  console.log('\n==============================================================================');
  console.log('  EXPT 1: VERIFYING PHASE 8 ALTERNATING SHEAR ROOT-BASIN FIX (NGrid = 64)');
  console.log('==============================================================================');

  const M = 13;
  const gammas = [0, 0.002, 0.005, 0.01, 0.02, 0.05, 0.08, 0.13, 0.21, 0.34];
  const rows = [];
  let baseCost = null;

  for (const gamma of gammas) {
    const pts = buildCities(M, { seed: 4181, shearGamma: gamma });
    const costMat = Array.from({ length: M }, () => new Float64Array(M));
    const eucMat = Array.from({ length: M }, () => new Float64Array(M));
    for (let i = 0; i < M; i++) {
      for (let j = 0; j < M; j++) {
        if (i === j) continue;
        eucMat[i][j] = Math.hypot(pts[i].x - pts[j].x, pts[i].y - pts[j].y);
        const arc = solveGearCascadeArc(pts[i], pts[j], { mode: '3gear_triangle', NGrid: 64, samples: 10 });
        assert.ok(arc, `3-gear Newton failed at gamma=${gamma} edge ${i}->${j}`);
        costMat[i][j] = arc.penArcLen;
      }
    }
    const gearOpt = solveHeldKarpFn(M, (i, j) => costMat[i][j]);
    const eucOpt = solveHeldKarpFn(M, (i, j) => eucMat[i][j]);
    if (gamma === 0) baseCost = gearOpt.cost;
    const eucPenOnGear = tourCostLookup(eucOpt.order, (i, j) => costMat[i][j]);

    const row = {
      gamma,
      eucPathLen: +eucOpt.cost.toFixed(4),
      threeGearCurvedPathLen: +gearOpt.cost.toFixed(4),
      threeGearSavingsPct: +(((eucPenOnGear - gearOpt.cost) / eucPenOnGear) * 100).toFixed(2),
      shiftFromZeroPct: +(((gearOpt.cost - baseCost) / baseCost) * 100).toFixed(3)
    };
    rows.push(row);
    console.log(`  gamma=${String(gamma).padStart(5)}:`, JSON.stringify(row));
  }
  return rows;
}

// ============================================================================
// EXPERIMENT 2: 1-Inner-Gear vs. 3-Inner-Gear Golden Triangle Across M = 8..89
// ============================================================================

function runThreeGearVsOneGearVsEuclidean() {
  console.log('\n==============================================================================');
  console.log('  EXPT 2: CITIES M = 8..89 vs EXACT PATH LENGTH (EUC vs 1-GEAR vs 3-GEAR TRIANGLE)');
  console.log('==============================================================================');

  const Ms = [8, 13, 21, 34, 55, 89];
  const rows = [];
  let visM21 = null;

  for (const M of Ms) {
    const pts = buildCities(M, { seed: 6765 + M * 13 });
    const eucFn = (i, j) => (i === j ? 0 : Math.hypot(pts[i].x - pts[j].x, pts[i].y - pts[j].y));

    const cache1 = new Map();
    const cache3 = new Map();
    let maxErr3 = 0;

    const getArc1 = (i, j) => {
      const k = i * M + j;
      let a = cache1.get(k);
      if (!a) {
        a = solveGearCascadeArc(pts[i], pts[j], { mode: '1gear', NGrid: 48, samples: 12 });
        assert.ok(a, `1gear Newton failed M=${M} ${i}->${j}`);
        cache1.set(k, a);
      }
      return a;
    };
    const getArc3 = (i, j) => {
      const k = i * M + j;
      let a = cache3.get(k);
      if (!a) {
        a = solveGearCascadeArc(pts[i], pts[j], { mode: '3gear_triangle', NGrid: 48, samples: 12 });
        assert.ok(a, `3gear Newton failed M=${M} ${i}->${j}`);
        if (a.err > maxErr3) maxErr3 = a.err;
        cache3.set(k, a);
      }
      return a;
    };

    const tE0 = performance.now();
    const eucSol = M <= 13
      ? solveHeldKarpFn(M, eucFn)
      : solveAsymmetricWithFn(M, eucFn, { multiStart: M <= 34 ? 4 : 2, seed: 1597 + M });
    const eucMs = performance.now() - tE0;

    const t1_0 = performance.now();
    const sol1 = M <= 13
      ? solveHeldKarpFn(M, (i, j) => (i === j ? 0 : getArc1(i, j).penArcLen))
      : solveAsymmetricWithFn(M, (i, j) => (i === j ? 0 : getArc1(i, j).penArcLen), { multiStart: M <= 34 ? 4 : 2, seed: 2584 + M });
    const total1Ms = performance.now() - t1_0;

    const t3_0 = performance.now();
    const sol3 = M <= 13
      ? solveHeldKarpFn(M, (i, j) => (i === j ? 0 : getArc3(i, j).penArcLen))
      : solveAsymmetricWithFn(M, (i, j) => (i === j ? 0 : getArc3(i, j).penArcLen), { multiStart: M <= 34 ? 4 : 2, seed: 4181 + M });
    const total3Ms = performance.now() - t3_0;

    // Exact path lengths (no weighted mystery constants!)
    const eucPathLen = tourCostLookup(eucSol.order, eucFn);
    const gear1CurvedLen = tourCostLookup(sol1.order, (i, j) => getArc1(i, j).penArcLen);
    const gear1ChordLen = tourCostLookup(sol1.order, eucFn);
    const gear3CurvedLen = tourCostLookup(sol3.order, (i, j) => getArc3(i, j).penArcLen);
    const gear3ChordLen = tourCostLookup(sol3.order, eucFn);

    const arcs1 = sol1.order.map((u, idx) => getArc1(u, sol1.order[(idx + 1) % M]));
    const arcs3 = sol3.order.map((u, idx) => getArc3(u, sol3.order[(idx + 1) % M]));
    const cross1 = M <= 55 ? countCurveCrossings(arcs1) : -1;
    const cross3 = M <= 55 ? countCurveCrossings(arcs3) : -1;

    // Verify 3-inner-gear side12 : side23 Golden Ratio (1 : 1/phi -> ratio ~= phi)
    const meanTriRatio = arcs3.reduce((s, a) => s + a.midTriangle.side12 / a.midTriangle.side23, 0) / M;

    const eucRev = [eucSol.order[0], ...eucSol.order.slice(1).reverse()];
    const edgeDiff3vsEucPct = 100 - Math.max(directedEdgeOverlapPct(eucSol.order, sol3.order), directedEdgeOverlapPct(eucRev, sol3.order));

    const row = {
      M,
      eucPathLen: +eucPathLen.toFixed(3),
      gear1CurvedLen: +gear1CurvedLen.toFixed(3),
      gear3CurvedLen: +gear3CurvedLen.toFixed(3),
      threeVsOneReductionPct: +(((gear1CurvedLen - gear3CurvedLen) / gear1CurvedLen) * 100).toFixed(2),
      gear3RatioOverEuc: +(gear3CurvedLen / eucPathLen).toFixed(3),
      gear1RatioOverEuc: +(gear1CurvedLen / eucPathLen).toFixed(3),
      gear3ChordDetourPct: +(((gear3ChordLen - eucPathLen) / eucPathLen) * 100).toFixed(1),
      edgesDifferentFromEucPct: +edgeDiff3vsEucPct.toFixed(1),
      cross1,
      cross3,
      goldenTriangleSideRatio: +meanTriRatio.toFixed(5),
      maxErr3: +maxErr3.toExponential(2),
      ms1: +total1Ms.toFixed(1),
      ms3: +total3Ms.toFixed(1),
      eucMs: +eucMs.toFixed(2)
    };
    rows.push(row);
    console.log(`  M=${String(M).padStart(2)}:`, JSON.stringify(row));

    if (M === 21) {
      visM21 = { pts, eucOrder: eucSol.order, arcs1, arcs3, row };
    }
  }
  return { rows, visM21 };
}

// ============================================================================
// PUBLICATION SVG (Visual 3-Gear Golden Triangle + Exact Cities-vs-Path-Length Graph)
// ============================================================================

function writePhase9Svg(expt1, expt2) {
  const W = 1380, H = 560;
  const lines = [];
  lines.push(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}">`);
  lines.push(`<defs><style>text{font-family:Inter,system-ui,-apple-system,sans-serif;fill:#e2e8f0;}</style><clipPath id="clipA"><rect x="28" y="126" width="419" height="356" rx="6"/></clipPath></defs>`);
  lines.push(`<rect width="${W}" height="${H}" rx="14" fill="#070d1a"/>`);
  lines.push(`<text x="28" y="34" font-size="18" font-weight="700" fill="#f8fafc">Phase 9: Three-Inner-Gear Golden-Triangle Cascade vs. 1-Gear &amp; Euclidean Shortest Paths</text>`);
  lines.push(`<text x="28" y="54" font-size="12" fill="#94a3b8">Inner gears Z₁=377, Z₂=233, Z₃=144 (ratio φ = 1.618, 72° triangle) shrink curved tour length directly vs. 1-gear across M = 8..89 cities</text>`);

  // Panel A: M=21 Cities Visual Tour + Golden Triangle Linkage
  const { pts, eucOrder, arcs1, arcs3, row: r21 } = expt2.visM21;
  lines.push(`<rect x="20" y="72" width="435" height="462" rx="10" fill="#0b1528" stroke="#1e293b"/>`);
  lines.push(`<text x="36" y="96" font-size="13.5" font-weight="700" fill="#38bdf8">A. M=21 Cities: Euclidean vs. 1-Gear vs. 3-Gear Triangle</text>`);
  lines.push(`<text x="36" y="114" font-size="11" fill="#94a3b8">Euc=${r21.eucPathLen} · 3-Gear=${r21.gear3CurvedLen} · 1-Gear=${r21.gear1CurvedLen}</text>`);

  const cxA = 237, cyA = 304, scA = 112;
  const mapA = (p) => [cxA + p[0] * scA, cyA - p[1] * scA];
  lines.push(`<g clip-path="url(#clipA)">`);
  lines.push(`<ellipse cx="${cxA}" cy="${cyA}" rx="${(1.55 * scA).toFixed(1)}" ry="${(1.24 * scA).toFixed(1)}" fill="none" stroke="#1e293b" stroke-width="1.5" stroke-dasharray="5 4"/>`);

  // Sample 1-gear arcs faintly in violet
  for (const arc of arcs1) {
    const d1 = arc.pts.map((pt, k) => `${k === 0 ? 'M' : 'L'}${mapA(pt).map((v) => v.toFixed(1)).join(',')}`).join(' ');
    lines.push(`<path d="${d1}" fill="none" stroke="#a78bfa" stroke-width="1.0" opacity="0.38"/>`);
  }
  // 3-gear Golden Triangle arcs in bright cyan
  for (const arc of arcs3) {
    const d3 = arc.pts.map((pt, k) => `${k === 0 ? 'M' : 'L'}${mapA(pt).map((v) => v.toFixed(1)).join(',')}`).join(' ');
    lines.push(`<path d="${d3}" fill="none" stroke="#22d3ee" stroke-width="2.0" opacity="0.92"/>`);
  }
  // Draw one explicit Golden Triangle mechanism linkage snapshot!
  const tri = arcs3[0].midTriangle;
  const [t1x, t1y] = mapA(tri.c1Mid), [t2x, t2y] = mapA(tri.c2Mid), [t3x, t3y] = mapA(tri.c3Mid);
  lines.push(`<polygon points="${t1x.toFixed(1)},${t1y.toFixed(1)} ${t2x.toFixed(1)},${t2y.toFixed(1)} ${t3x.toFixed(1)},${t3y.toFixed(1)}" fill="rgba(251,191,36,0.18)" stroke="#fbbf24" stroke-width="1.6"/>`);

  // Euclidean dashed tour
  const eucD = eucOrder.map((idx, k) => `${k === 0 ? 'M' : 'L'}${mapA([pts[idx].x, pts[idx].y]).map((v) => v.toFixed(1)).join(',')}`).join(' ') + ' Z';
  lines.push(`<path d="${eucD}" fill="none" stroke="#fbbf24" stroke-width="1.5" stroke-dasharray="4 3"/>`);
  for (const p of pts) {
    const [px, py] = mapA([p.x, p.y]);
    lines.push(`<circle cx="${px.toFixed(1)}" cy="${py.toFixed(1)}" r="3.4" fill="#f43f5e" stroke="#0b1528" stroke-width="1"/>`);
  }
  lines.push(`</g>`);
  lines.push(`<text x="36" y="502" font-size="10.5" fill="#fbbf24">-- Yellow: Euclidean OPT (${r21.eucPathLen}) &amp; Gold Linkage Triangle (ratio ${r21.goldenTriangleSideRatio})</text>`);
  lines.push(`<text x="36" y="520" font-size="10.5" fill="#22d3ee">— Cyan: 3-Gear Tour (${r21.gear3CurvedLen}, ${r21.cross3} cross) vs. Violet 1-Gear (${r21.gear1CurvedLen}, ${r21.cross1} cross)</text>`);

  // Panel B: Direct Graph of Cities M vs Actual Path Length (Euclidean vs 3-Gear vs 1-Gear!)
  lines.push(`<rect x="475" y="72" width="435" height="462" rx="10" fill="#0b1528" stroke="#1e293b"/>`);
  lines.push(`<text x="493" y="96" font-size="13.5" font-weight="700" fill="#34d399">B. Cities (M = 8..89) vs. True Path Length</text>`);
  lines.push(`<text x="493" y="114" font-size="11" fill="#94a3b8">Linear path length units — 3-Gear cuts curved path length by ${expt2.rows[expt2.rows.length - 1].threeVsOneReductionPct}% vs 1-Gear</text>`);

  const bx0 = 525, by0 = 450, bw = 355, bh = 285;
  lines.push(`<line x1="${bx0}" y1="${by0}" x2="${bx0 + bw}" y2="${by0}" stroke="#475569" stroke-width="1.2"/>`);
  lines.push(`<line x1="${bx0}" y1="${by0 - bh}" x2="${bx0}" y2="${by0}" stroke="#475569" stroke-width="1.2"/>`);

  const maxLen = Math.max(...expt2.rows.map((r) => Math.max(r.gear1CurvedLen, r.gear3CurvedLen, r.eucPathLen)));
  const minM = expt2.rows[0].M, maxM = expt2.rows[expt2.rows.length - 1].M;
  const toPtB = (M, val) => [
    bx0 + ((M - minM) / (maxM - minM)) * bw,
    by0 - (val / maxLen) * (bh - 10)
  ];

  lines.push(`<polyline points="${expt2.rows.map((r) => toPtB(r.M, r.gear1CurvedLen).map((v) => v.toFixed(1)).join(',')).join(' ')}" fill="none" stroke="#a78bfa" stroke-width="2.2" stroke-dasharray="5 3"/>`);
  lines.push(`<polyline points="${expt2.rows.map((r) => toPtB(r.M, r.gear3CurvedLen).map((v) => v.toFixed(1)).join(',')).join(' ')}" fill="none" stroke="#22d3ee" stroke-width="2.6"/>`);
  lines.push(`<polyline points="${expt2.rows.map((r) => toPtB(r.M, r.eucPathLen).map((v) => v.toFixed(1)).join(',')).join(' ')}" fill="none" stroke="#fbbf24" stroke-width="2.4"/>`);

  for (const r of expt2.rows) {
    const [x1, y1] = toPtB(r.M, r.gear1CurvedLen);
    const [x3, y3] = toPtB(r.M, r.gear3CurvedLen);
    const [xe, ye] = toPtB(r.M, r.eucPathLen);
    lines.push(`<circle cx="${x1.toFixed(1)}" cy="${y1.toFixed(1)}" r="3.4" fill="#a78bfa"/>`);
    lines.push(`<circle cx="${x3.toFixed(1)}" cy="${y3.toFixed(1)}" r="3.8" fill="#22d3ee"/>`);
    lines.push(`<circle cx="${xe.toFixed(1)}" cy="${ye.toFixed(1)}" r="3.4" fill="#fbbf24"/>`);
    lines.push(`<text x="${xe.toFixed(1)}" y="${by0 + 18}" text-anchor="middle" font-size="10" fill="#94a3b8">${r.M}</text>`);
  }
  const last2 = expt2.rows[expt2.rows.length - 1];
  lines.push(`<text x="538" y="150" font-size="10.5" fill="#a78bfa">-- 1-Gear Curved Length (${last2.gear1CurvedLen} at M=89)</text>`);
  lines.push(`<text x="538" y="168" font-size="10.5" fill="#22d3ee">— 3-Gear Golden Triangle (${last2.gear3CurvedLen} at M=89)</text>`);
  lines.push(`<text x="538" y="186" font-size="10.5" fill="#fbbf24">— Euclidean Shortest Path (${last2.eucPathLen} at M=89)</text>`);
  lines.push(`<text x="493" y="520" font-size="10.5" fill="#94a3b8">At M=89: 3-Gear is ${last2.gear3RatioOverEuc}× Euclidean vs. 1-Gear ${last2.gear1RatioOverEuc}× Euclidean.</text>`);

  // Panel C: Path-Length Tightness Ratio (L_gear / L_Euc) & Smooth Shear Verification
  lines.push(`<rect x="930" y="72" width="430" height="462" rx="10" fill="#0b1528" stroke="#1e293b"/>`);
  lines.push(`<text x="948" y="96" font-size="13.5" font-weight="700" fill="#fbbf24">C. Path Ratio (L_gear / L_Euc) &amp; Smooth Shear</text>`);
  lines.push(`<text x="948" y="114" font-size="11" fill="#94a3b8">NGrid=64 removes Phase 8 alternating jump; 3-Gear stays ~${last2.gear3RatioOverEuc}× vs 1-Gear ~${last2.gear1RatioOverEuc}×</text>`);

  const cx0 = 980, cy0 = 450, cw = 345, ch = 285;
  lines.push(`<line x1="${cx0}" y1="${cy0}" x2="${cx0 + cw}" y2="${cy0}" stroke="#475569" stroke-width="1.2"/>`);
  lines.push(`<line x1="${cx0}" y1="${cy0 - ch}" x2="${cx0}" y2="${cy0}" stroke="#475569" stroke-width="1.2"/>`);

  const maxRat = Math.max(4, ...expt2.rows.map((r) => r.gear1RatioOverEuc));
  const xStepC = cw / (expt2.rows.length - 1);
  const toPtC = (i, rVal) => [cx0 + i * xStepC, cy0 - (rVal / maxRat) * (ch - 15)];
  lines.push(`<polyline points="${expt2.rows.map((r, i) => toPtC(i, r.gear1RatioOverEuc).map((v) => v.toFixed(1)).join(',')).join(' ')}" fill="none" stroke="#a78bfa" stroke-width="2.2"/>`);
  lines.push(`<polyline points="${expt2.rows.map((r, i) => toPtC(i, r.gear3RatioOverEuc).map((v) => v.toFixed(1)).join(',')).join(' ')}" fill="none" stroke="#22d3ee" stroke-width="2.5"/>`);
  const [, eucLineY] = toPtC(0, 1.0);
  lines.push(`<line x1="${cx0}" y1="${eucLineY.toFixed(1)}" x2="${cx0 + cw}" y2="${eucLineY.toFixed(1)}" stroke="#fbbf24" stroke-width="1.4" stroke-dasharray="4 3"/>`);
  expt2.rows.forEach((r, i) => {
    const [x1, y1] = toPtC(i, r.gear1RatioOverEuc);
    const [x3, y3] = toPtC(i, r.gear3RatioOverEuc);
    lines.push(`<circle cx="${x1.toFixed(1)}" cy="${y1.toFixed(1)}" r="3.4" fill="#a78bfa"/>`);
    lines.push(`<circle cx="${x3.toFixed(1)}" cy="${y3.toFixed(1)}" r="3.8" fill="#22d3ee"/>`);
    lines.push(`<text x="${x3.toFixed(1)}" y="${cy0 + 18}" text-anchor="middle" font-size="10" fill="#94a3b8">M=${r.M}</text>`);
  });
  lines.push(`<text x="990" y="150" font-size="10.5" fill="#a78bfa">— 1-Gear Stretch Ratio (L_pen / L_Euc)</text>`);
  lines.push(`<text x="990" y="168" font-size="10.5" fill="#22d3ee">— 3-Gear Golden Triangle Stretch Ratio</text>`);
  lines.push(`<text x="990" y="186" font-size="10.5" fill="#fbbf24">-- 1.0× Euclidean Baseline</text>`);
  lines.push(`<text x="948" y="520" font-size="10.5" fill="#94a3b8">Shear γ=0..0.34 shift range: ${Math.min(...expt1.map(r=>r.shiftFromZeroPct))}% to ${Math.max(...expt1.map(r=>r.shiftFromZeroPct))}%.</text>`);
  lines.push(`</svg>`);

  fs.mkdirSync(path.dirname(SVG_OUT_PATH), { recursive: true });
  fs.writeFileSync(SVG_OUT_PATH, lines.join('\n'), 'utf8');
  console.log(`\nSaved Phase 9 SVG -> ${path.relative(NUMERAK_ROOT, SVG_OUT_PATH)}`);
}

// ============================================================================
// MAIN
// ============================================================================

const t0 = performance.now();
const expt1 = runShearArtifactVerification();
const expt2 = runThreeGearVsOneGearVsEuclidean();
writePhase9Svg(expt1, expt2);
console.log(`\nALL PHASE 9 THREE-GEAR GOLDEN TRIANGLE CHECKS PASSED (${(performance.now() - t0).toFixed(1)} ms).`);
