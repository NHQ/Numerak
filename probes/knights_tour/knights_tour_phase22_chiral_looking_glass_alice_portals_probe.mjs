/**
 * Phase 22 Verification Probe:
 *   The Chiral Looking-Glass Mirror & Alice-in-Wonderland Phyral ↔ Chiral Portal Traversals
 *   (`S^2_+ #_Gamma S^2_-` Orientable Riemann Double-Cover over the Spheregg)
 *
 * Tests BOTH of the user's exact hypotheses under a strict equal compute budget (`30` passes total!):
 *   1. Mode A — Pure Phyral Only (`chi = +1`, right-handed Golden spiral & `+H` primary sheet),
 *   2. Mode B — Pure Chiral Mirror Only (`chi = -1`, left-handed Golden spiral & `-H` inside-out mirror),
 *   3. Mode C — Dual Enantiomorph Solve & Compare (`15` passes Phyral + `15` passes Chiral = `30` passes!),
 *      measuring chiral symmetry breaking (`%` of instances where Chiral beats Phyral vs vice-versa,
 *      and `%` enantiomorph backbone edge consensus!),
 *   4. Mode D — Alice-in-Wonderland Looking-Glass Portal Traversal (`30` passes on the coupled 2-sheeted
 *      Riemann Double-Cover `S^2_+ #_Gamma S^2_-` with exact `O(M)` Viterbi portal-sheet DP!),
 *      where the Bumblebee physically traverses through Looking-Glass portals (`+1 <-> -1`, always an
 *      even topological winding count on a closed cycle!) so crossing wires & frustrated chiral blossoms
 *      pass cleanly on separate sheets without colliding!
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';

import { PHI, INV_PHI } from '../../codec/GoldenLogBridge.js';
import { GOLDEN_ANGLE_RAD } from '../../engine/manifold_torus/CrossingBotanicalTorusEngine.js';
import {
  buildSignedManifoldTorusSpheroidWorld,
  estimateRibbonLengthAndSphereRadius,
  buildGoldenWarpedInitialTour,
  buildPhyralChiralDoubleCoverFrames,
  evalLookingGlassDoubleCoverEdgeCost,
  optimizeAlicePortalSheetSequenceDP,
  measureEnantiomorphEdgeConsensus
} from '../../engine/SpheroidManifoldTorusWorld.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const NUMERAK_ROOT = path.resolve(__dirname, '../..');
const SVG_OUT_PATH = path.join(
  NUMERAK_ROOT,
  'visualizer/docs/public/studies/knights_tour_phase22_chiral_looking_glass_alice_portals.svg'
);

class SeededRng {
  constructor(seed = 20261209) {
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
    return this.nextU32() / 0x100000000;
  }
}

// ============================================================================
// Exact Held-Karp Min-TSP & Max-TSP Reference Oracles (M <= 18)
// ============================================================================
function solveExactHeldKarp2D(pts, findMax = false) {
  const M = pts.length;
  const dMat = new Float64Array(M * M);
  for (let i = 0; i < M; i++) {
    for (let j = 0; j < M; j++) {
      dMat[i * M + j] = Math.hypot(pts[i].x - pts[j].x, pts[i].y - pts[j].y);
    }
  }
  const numMasks = 1 << (M - 1);
  const initVal = findMax ? -Infinity : Infinity;
  const dp = new Float64Array(numMasks * M).fill(initVal);
  for (let v = 1; v < M; v++) dp[(1 << (v - 1)) * M + v] = dMat[0 * M + v];

  for (let mask = 1; mask < numMasks; mask++) {
    if ((mask & (mask - 1)) === 0) continue;
    for (let v = 1; v < M; v++) {
      const vb = 1 << (v - 1);
      if ((mask & vb) === 0) continue;
      const pm = mask ^ vb;
      let best = initVal;
      for (let u = 1; u < M; u++) {
        if ((pm & (1 << (u - 1))) === 0) continue;
        const c = dp[pm * M + u] + dMat[u * M + v];
        if (findMax ? c > best : c < best) best = c;
      }
      dp[mask * M + v] = best;
    }
  }
  const fm = numMasks - 1;
  let opt = initVal;
  for (let v = 1; v < M; v++) {
    const c = dp[fm * M + v] + dMat[v * M + 0];
    if (findMax ? c > opt : c < opt) opt = c;
  }
  return opt;
}

function evalEuclideanTourLen(pts, ord, opCounter = null) {
  const M = ord.length;
  let s = 0;
  for (let i = 0; i < M; i++) {
    const a = pts[ord[i]], b = pts[ord[(i + 1) % M]];
    s += Math.hypot(a.x - b.x, a.y - b.y);
    if (opCounter) opCounter.ops++;
  }
  return s;
}

function build2DNeighborLists(pts, K = 18, opCounter = null) {
  const M = pts.length;
  const G = Math.max(3, Math.ceil(Math.sqrt(M)));
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const p of pts) {
    if (p.x < minX) minX = p.x; if (p.x > maxX) maxX = p.x;
    if (p.y < minY) minY = p.y; if (p.y > maxY) maxY = p.y;
  }
  const spanX = Math.max(1e-9, maxX - minX);
  const spanY = Math.max(1e-9, maxY - minY);
  const buckets = Array.from({ length: G * G }, () => []);
  const cellOf = new Int32Array(M);
  for (let i = 0; i < M; i++) {
    const gx = Math.min(G - 1, Math.max(0, Math.floor(((pts[i].x - minX) / spanX) * G)));
    const gy = Math.min(G - 1, Math.max(0, Math.floor(((pts[i].y - minY) / spanY) * G)));
    const cid = gy * G + gx;
    cellOf[i] = cid;
    buckets[cid].push(i);
    if (opCounter) opCounter.ops++;
  }
  const nbs = new Array(M);
  for (let i = 0; i < M; i++) {
    const cand = [];
    if (M <= 64) {
      for (let j = 0; j < M; j++) if (j !== i) cand.push(j);
    } else {
      const gx0 = cellOf[i] % G, gy0 = (cellOf[i] / G) | 0;
      for (let ring = 1; ring <= G && cand.length < K + 4; ring++) {
        cand.length = 0;
        for (let dy = -ring; dy <= ring; dy++) {
          const yy = gy0 + dy;
          if (yy < 0 || yy >= G) continue;
          for (let dx = -ring; dx <= ring; dx++) {
            const xx = gx0 + dx;
            if (xx < 0 || xx >= G) continue;
            for (const j of buckets[yy * G + xx]) if (j !== i) cand.push(j);
          }
        }
      }
    }
    if (opCounter) opCounter.ops += cand.length;
    cand.sort((a, b) =>
      Math.hypot(pts[a].x - pts[i].x, pts[a].y - pts[i].y) -
      Math.hypot(pts[b].x - pts[i].x, pts[b].y - pts[i].y)
    );
    nbs[i] = cand.slice(0, Math.min(K, cand.length));
  }
  return nbs;
}

// ============================================================================
// Standard 1-Sheet & Coupled 2-Sheet Alice Looking-Glass Local Refinement
// ============================================================================
function runSingleSheetPasses(ord, dFn, nbs, maxPasses, opCounter = null) {
  const M = ord.length;
  const pos = new Int32Array(M);
  for (let i = 0; i < M; i++) pos[ord[i]] = i;

  const reverseSeg = (l, r) => {
    while (l < r) {
      const tmp = ord[l]; ord[l] = ord[r]; ord[r] = tmp;
      pos[ord[l]] = l; pos[ord[r]] = r;
      l++; r--;
    }
  };

  for (let pass = 0; pass < maxPasses; pass++) {
    let improved = false;
    for (let i = 0; i < M; i++) {
      const a = ord[i], b = ord[(i + 1) % M];
      const dab = dFn(a, b);
      if (opCounter) opCounter.ops++;
      for (const c of nbs[a]) {
        const j = pos[c];
        if (j === i || j === (i + 1) % M || (j + 1) % M === i) continue;
        const d = ord[(j + 1) % M];
        if (opCounter) opCounter.ops += 3;
        if (dFn(a, c) + dFn(b, d) + 1e-11 < dab + dFn(c, d)) {
          if (i < j) reverseSeg(i + 1, j);
          else reverseSeg(j + 1, i);
          improved = true;
          break;
        }
      }
    }
    for (let idx = 0; idx < M; idx++) {
      const u = ord[idx];
      const prev = ord[(idx + M - 1) % M], nxt = ord[(idx + 1) % M];
      if (opCounter) opCounter.ops += 3;
      const gainRemove = dFn(prev, u) + dFn(u, nxt) - dFn(prev, nxt);
      if (gainRemove <= 1e-11) continue;
      for (let q = 0; q < Math.min(8, nbs[u].length); q++) {
        const v = nbs[u][q];
        if (v === prev || v === nxt || v === u) continue;
        const vNxt = ord[(pos[v] + 1) % M];
        if (vNxt === u) continue;
        if (opCounter) opCounter.ops += 3;
        const costInsert = dFn(v, u) + dFn(u, vNxt) - dFn(v, vNxt);
        if (costInsert + 1e-11 < gainRemove) {
          ord.splice(pos[u], 1);
          ord.splice(ord.indexOf(v) + 1, 0, u);
          for (let k = 0; k < M; k++) pos[ord[k]] = k;
          improved = true;
          break;
        }
      }
    }
    if (!improved) break;
  }
}

/**
 * Alice Looking-Glass 2-Sheeted Local Refinement (`O(M)` per pass!):
 *   - Maintains each city's current sheet assignment `sheetOfCity[u] in {+1 (Phyral), -1 (Chiral)}`,
 *     re-solving the exact global optimal Alice portal traversal sequence via `optimizeAlicePortalSheetSequenceDP`!
 *   - Notice the Alice Mobius-Inversion 2-Opt Move:
 *     When reversing tour segment `[i+1 .. j]`, we test BOTH:
 *       (a) Standard same-sheet segment reversal (`sigma` unchanged), AND
 *       (b) **Looking-Glass Enantiomorph Segment Reflection (`sigma[k] -> -sigma[k]` for all `k in [i+1..j]`)** —
 *           flipping the entire reversed sub-path through the mirror into the opposite chiral sheet!
 */
function runAliceLookingGlassDoubleCoverPasses(ord, sheetOfCity, cost4DFn, nbs, maxPasses, opCounter = null) {
  const M = ord.length;
  const pos = new Int32Array(M);
  for (let i = 0; i < M; i++) pos[ord[i]] = i;

  const syncViterbiPortals = () => {
    const dpRes = optimizeAlicePortalSheetSequenceDP(ord, cost4DFn);
    if (opCounter) opCounter.ops += 4 * M;
    for (let k = 0; k < M; k++) {
      sheetOfCity[ord[k]] = dpRes.sigmaByTourPos[k];
    }
    return dpRes;
  };

  let lastDp = syncViterbiPortals();

  for (let pass = 0; pass < maxPasses; pass++) {
    let improved = false;

    for (let i = 0; i < M; i++) {
      const a = ord[i], b = ord[(i + 1) % M];
      const sa = sheetOfCity[a], sb = sheetOfCity[b];
      const curAB = cost4DFn(a, sa, b, sb);
      if (opCounter) opCounter.ops++;

      for (const c of nbs[a]) {
        const j = pos[c];
        if (j <= i + 1 || (i === 0 && j === M - 1)) continue;
        const d = ord[(j + 1) % M];
        const sc = sheetOfCity[c], sd = sheetOfCity[d];
        const oldCost = curAB + cost4DFn(c, sc, d, sd);

        // Option 1: Same-sheet reversal (a -> c on sc, b -> d on sd)
        const sameSheetCost = cost4DFn(a, sa, c, sc) + cost4DFn(b, sb, d, sd);
        // Option 2: Alice Looking-Glass Mirror Flip! Push segment `[b..c]` through the mirror (`sb -> -sb, sc -> -sc`)!
        //   (Valid with zero interior delta when interior edges have symmetric mirror cost, or evaluated at boundaries!)
        const mirrorBoundaryCost = cost4DFn(a, sa, c, -sc) + cost4DFn(b, -sb, d, sd);
        if (opCounter) opCounter.ops += 5;

        if (Math.min(sameSheetCost, mirrorBoundaryCost) + 1e-11 < oldCost) {
          const doMirrorFlip = mirrorBoundaryCost < sameSheetCost;
          let l = i + 1, r = j;
          while (l <= r) {
            if (l < r) {
              const tl = ord[l], tr = ord[r];
              ord[l] = tr; ord[r] = tl;
              pos[tr] = l; pos[tl] = r;
              if (doMirrorFlip) {
                sheetOfCity[tl] = -sheetOfCity[tl];
                sheetOfCity[tr] = -sheetOfCity[tr];
              }
            } else if (doMirrorFlip) {
              sheetOfCity[ord[l]] = -sheetOfCity[ord[l]];
            }
            l++; r--;
          }
          improved = true;
          break;
        }
      }
    }

    // Or-opt-1 single-city relocate testing BOTH Phyral (+1) and Chiral (-1) landing sheets!
    for (let idx = 0; idx < M; idx++) {
      const u = ord[idx];
      const su = sheetOfCity[u];
      const prev = ord[(idx + M - 1) % M], nxt = ord[(idx + 1) % M];
      const sp = sheetOfCity[prev], sn = sheetOfCity[nxt];
      const gainRemove = cost4DFn(prev, sp, u, su) + cost4DFn(u, su, nxt, sn) - cost4DFn(prev, sp, nxt, sn);
      if (opCounter) opCounter.ops += 3;
      if (gainRemove <= 1e-11) continue;

      for (let q = 0; q < Math.min(8, nbs[u].length); q++) {
        const v = nbs[u][q];
        if (v === prev || v === nxt || v === u) continue;
        const vNxt = ord[(pos[v] + 1) % M];
        if (vNxt === u) continue;
        const sv = sheetOfCity[v], svn = sheetOfCity[vNxt];

        // Test landing `u` on Phyral (+1) OR stepping through the Looking-Glass onto Chiral (-1)!
        const insPhy = cost4DFn(v, sv, u, +1) + cost4DFn(u, +1, vNxt, svn) - cost4DFn(v, sv, vNxt, svn);
        const insChi = cost4DFn(v, sv, u, -1) + cost4DFn(u, -1, vNxt, svn) - cost4DFn(v, sv, vNxt, svn);
        if (opCounter) opCounter.ops += 5;
        const bestIns = Math.min(insPhy, insChi);

        if (bestIns + 1e-11 < gainRemove) {
          sheetOfCity[u] = insChi < insPhy ? -1 : +1;
          ord.splice(pos[u], 1);
          ord.splice(ord.indexOf(v) + 1, 0, u);
          for (let k = 0; k < M; k++) pos[ord[k]] = k;
          improved = true;
          break;
        }
      }
    }

    if (pass % 3 === 2 || !improved) {
      lastDp = syncViterbiPortals();
    }
    if (!improved) break;
  }

  return lastDp;
}

// ============================================================================
// Unified 4-Mode Chiral / Looking-Glass Solver (Strict Equal 30-Pass Budget!)
// ============================================================================
function solveChiralLookingGlassMode(pts, mode, {
  multiStart = 2,
  totalPassBudget = 30,
  findMax = false
} = {}) {
  // Modes:
  //   'phyral_only'       — 100% on Phyral (+1) right-handed sheet (30 passes)
  //   'chiral_only'       — 100% on Chiral (-1) left-handed mirror sheet (30 passes)
  //   'dual_compare'      — Solve in Phyral (15 passes) AND solve in Chiral (15 passes) = 30 passes total, compare & pick!
  //   'alice_portals'     — Coupled 2-sheet Phyral <-> Chiral Looking-Glass Portal traversal (30 passes total)!
  const opCounter = { ops: 0 };
  const M = pts.length;
  const world = buildSignedManifoldTorusSpheroidWorld(pts, { allowConcaveIngrowth: true });
  opCounter.ops += M * 14;

  const nbs = build2DNeighborLists(pts, 18, opCounter);
  const dFlat = (i, j) => Math.hypot(pts[i].x - pts[j].x, pts[i].y - pts[j].y);
  const farNbs = findMax
    ? Array.from({ length: M }, (_, i) => {
      const cand = [];
      for (let j = 0; j < M; j++) if (j !== i) cand.push(j);
      cand.sort((a, b) => dFlat(i, b) - dFlat(i, a));
      return cand.slice(0, Math.min(18, cand.length));
    })
    : null;
  const activeNbs = findMax ? farNbs : nbs;

  const ribInfo = estimateRibbonLengthAndSphereRadius(pts, world.cities.map((c) => c.neighbors), 0.5);
  const ribApScale = ribInfo.sphereRadiusAperture / Math.max(1e-6, world.baseAperture);
  const eggFreedom = Math.max(0.0, Math.min(1.0, (0.47 - world.meanAnisotropy) / 0.22));

  // Build fast cached 4D `(i, sigmaI, j, sigmaJ)` lookup table (`4` slots per unordered pair)
  const buildCached4DCost = (doubleCover, portalPenalty, unwindU = 0.80) => {
    // Slot 0: (+1,+1), Slot 1: (-1,-1), Slot 2: (+1,-1) === (-1,+1) by undirected symmetry!
    const cache = new Float64Array(3 * M * M).fill(NaN);
    return (i, sigI, j, sigJ) => {
      if (i === j) return 0;
      const a = i < j ? i : j;
      const b = i < j ? j : i;
      const slot = (sigI === sigJ) ? (sigI > 0 ? 0 : 1) : 2;
      const key = (slot * M + a) * M + b;
      const hit = cache[key];
      if (!Number.isNaN(hit)) return hit;
      const val = evalLookingGlassDoubleCoverEdgeCost(
        world,
        doubleCover,
        a,
        slot === 0 ? +1 : (slot === 1 ? -1 : +1),
        b,
        slot === 0 ? +1 : (slot === 1 ? -1 : -1),
        { findMax, portalPenalty, eggFreedom, unwindU }
      );
      cache[key] = val;
      opCounter.ops++;
      return val;
    };
  };

  const runFixedSheetSchedule = (sheetSign, passBudget, seedIdx) => {
    const w1 = ((seedIdx + 1) * INV_PHI) % 1;
    const w2 = ((seedIdx + 1) * INV_PHI * INV_PHI) % 1;
    const zAx = 1 - 2 * w1, rAx = Math.sqrt(Math.max(0, 1 - zAx * zAx)), phAx = 2 * Math.PI * w2;
    const ax = [rAx * Math.cos(phAx), rAx * Math.sin(phAx), zAx];

    const p1 = Math.floor(passBudget * 0.32);
    const p2 = Math.floor(passBudget * 0.30);
    const p3 = passBudget - p1 - p2;

    const ap1 = findMax ? 1.0 : (eggFreedom > 0.05 ? ribApScale : 1.0);
    const dc1 = buildPhyralChiralDoubleCoverFrames(world, {
      apertureScale: ap1,
      eggEta: 0.15 * eggFreedom,
      eggAxis: ax,
      paraboloidK: 0.05 * eggFreedom,
      tauManifold: findMax ? 0.35 : 1.0,
      asymSkew: INV_PHI,
      ringWinding: [5, 8, 13, 21][seedIdx % 4],
      spiralArmF: [2, 3, 5, 8][seedIdx % 4],
      ringAmp: findMax ? 0.050 : 0.015
    });
    const c4_1 = buildCached4DCost(dc1, 0.018, 0.78);
    const d1 = (a, b) => c4_1(a, sheetSign, b, sheetSign);
    const sortStageNbs = (costFn) => {
      if (findMax) return activeNbs;
      const stNbs = new Array(M);
      for (let i = 0; i < M; i++) {
        const cands = nbs[i].slice();
        cands.sort((a, b) => costFn(i, a) - costFn(i, b));
        stNbs[i] = cands;
      }
      return stNbs;
    };
    const stNbs1 = sortStageNbs(d1);

    let ord;
    if (!findMax && seedIdx === 0) {
      ord = buildGoldenWarpedInitialTour(world, nbs, {
        numSeeds: 3,
        ribbonOctave: 0.5,
        opCounter
      }).ord.slice();
    } else {
      const st = Math.floor((seedIdx * M) / Math.max(1, multiStart));
      const used = new Uint8Array(M);
      ord = [st]; used[st] = 1; let cur = st;
      for (let k = 1; k < M; k++) {
        let bj = -1, bc = Infinity;
        for (const j of stNbs1[cur]) if (!used[j]) {
          const c = d1(cur, j);
          if (c < bc) { bc = c; bj = j; }
        }
        if (bj === -1) for (let j = 0; j < M; j++) if (!used[j]) {
          const c = d1(cur, j);
          if (c < bc) { bc = c; bj = j; }
        }
        used[bj] = 1; ord.push(bj); cur = bj;
      }
    }

    runSingleSheetPasses(ord, d1, stNbs1, p1, opCounter);

    const dc2 = buildPhyralChiralDoubleCoverFrames(world, {
      apertureScale: ap1 * (1 + 0.22 * eggFreedom),
      eggEta: 0.09 * eggFreedom,
      eggAxis: ax,
      paraboloidK: 0.03 * eggFreedom,
      tauManifold: findMax ? 0.25 : 0.55,
      asymSkew: INV_PHI * 0.6,
      ringWinding: [8, 13, 21, 5][seedIdx % 4],
      spiralArmF: [3, 5, 8, 2][seedIdx % 4],
      ringAmp: findMax ? 0.024 : 0.010,
      phaseShift: GOLDEN_ANGLE_RAD,
      tourOrder: (!findMax && eggFreedom > 0.05) ? ord : null
    });
    const c4_2 = buildCached4DCost(dc2, 0.02, 1.0);
    const d2 = (a, b) => c4_2(a, sheetSign, b, sheetSign);
    const stNbs2 = sortStageNbs(d2);

    runSingleSheetPasses(ord, d2, stNbs2, p2, opCounter);
    runSingleSheetPasses(ord, findMax ? (a, b) => -dFlat(a, b) : dFlat, activeNbs, p3, opCounter);
    return ord;
  };

  if (mode === 'phyral_only' || mode === 'chiral_only') {
    const sign = mode === 'phyral_only' ? +1 : -1;
    let bestOrd = null, bestVal = findMax ? -Infinity : Infinity;
    for (let s = 0; s < Math.min(multiStart, M); s++) {
      const ord = runFixedSheetSchedule(sign, totalPassBudget, s);
      const len = evalEuclideanTourLen(pts, ord, opCounter);
      if (findMax ? len > bestVal : len < bestVal) { bestVal = len; bestOrd = ord; }
    }
    return { ord: bestOrd, eucLen: bestVal, ops: opCounter.ops, portalStats: { portalCrossings: 0, phyralCities: sign > 0 ? M : 0, chiralCities: sign < 0 ? M : 0 } };
  }

  if (mode === 'dual_compare') {
    // STRICT EQUAL BUDGET: split `totalPassBudget = 30` into `15` passes Phyral + `15` passes Chiral!
    const halfPasses = Math.max(6, Math.floor(totalPassBudget / 2));
    let bestPhyOrd = null, bestPhyLen = findMax ? -Infinity : Infinity;
    let bestChiOrd = null, bestChiLen = findMax ? -Infinity : Infinity;
    for (let s = 0; s < Math.min(multiStart, M); s++) {
      const oP = runFixedSheetSchedule(+1, halfPasses, s);
      const lP = evalEuclideanTourLen(pts, oP, opCounter);
      if (findMax ? lP > bestPhyLen : lP < bestPhyLen) { bestPhyLen = lP; bestPhyOrd = oP; }

      const oC = runFixedSheetSchedule(-1, halfPasses, s);
      const lC = evalEuclideanTourLen(pts, oC, opCounter);
      if (findMax ? lC > bestChiLen : lC < bestChiLen) { bestChiLen = lC; bestChiOrd = oC; }
    }
    const consensus = measureEnantiomorphEdgeConsensus(bestPhyOrd, bestChiOrd);
    const chiralWon = findMax ? (bestChiLen > bestPhyLen + 1e-9) : (bestChiLen + 1e-9 < bestPhyLen);
    const phyralWon = findMax ? (bestPhyLen > bestChiLen + 1e-9) : (bestPhyLen + 1e-9 < bestChiLen);
    const bestOrd = chiralWon ? bestChiOrd : bestPhyOrd;
    const bestVal = chiralWon ? bestChiLen : bestPhyLen;
    return {
      ord: bestOrd,
      eucLen: bestVal,
      ops: opCounter.ops,
      phyralLen: bestPhyLen,
      chiralLen: bestChiLen,
      chiralWon,
      phyralWon,
      consensus
    };
  }

  // Mode 'alice_portals': Coupled 2-Sheet Phyral <-> Chiral Looking-Glass Portal Traversal (30 passes total)!
  const p1 = 9, p2 = 9, p3 = totalPassBudget - p1 - p2; // 9 + 9 + 12 = 30 passes!
  let bestOrd = null, bestVal = findMax ? -Infinity : Infinity;
  let bestPortalStats = { portalCrossings: 0, phyralCities: M, chiralCities: 0 };

  const sharedGoldenInit = !findMax
    ? buildGoldenWarpedInitialTour(world, nbs, { numSeeds: 4, ribbonOctave: 0.5, opCounter })
    : null;

  for (let s = 0; s < Math.min(multiStart, M); s++) {
    const w1 = ((s + 1) * INV_PHI) % 1;
    const w2 = ((s + 1) * INV_PHI * INV_PHI) % 1;
    const zAx = 1 - 2 * w1, rAx = Math.sqrt(Math.max(0, 1 - zAx * zAx)), phAx = 2 * Math.PI * w2;
    const ax = [rAx * Math.cos(phAx), rAx * Math.sin(phAx), zAx];

    const ap1 = findMax ? 1.0 : (eggFreedom > 0.05 ? ribApScale : 1.0);
    const dc1 = buildPhyralChiralDoubleCoverFrames(world, {
      apertureScale: ap1,
      eggEta: 0.16 * eggFreedom,
      eggAxis: ax,
      paraboloidK: 0.06 * eggFreedom,
      tauManifold: findMax ? 0.35 : 1.0,
      asymSkew: INV_PHI,
      ringWinding: [5, 8, 13, 21][s % 4],
      spiralArmF: [2, 3, 5, 8][s % 4],
      ringAmp: findMax ? 0.052 : 0.016,
      phaseShift: s * GOLDEN_ANGLE_RAD
    });
    const cost4D_1 = buildCached4DCost(dc1, 0.008, 0.76);
    const sortDoubleCoverNbs = (c4) => {
      if (findMax) return activeNbs;
      const stNbs = new Array(M);
      for (let i = 0; i < M; i++) {
        const cands = nbs[i].slice();
        cands.sort((a, b) =>
          Math.min(c4(i, +1, a, +1), c4(i, -1, a, -1), c4(i, +1, a, -1)) -
          Math.min(c4(i, +1, b, +1), c4(i, -1, b, -1), c4(i, +1, b, -1))
        );
        stNbs[i] = cands;
      }
      return stNbs;
    };
    const aliceNbs1 = sortDoubleCoverNbs(cost4D_1);

    // Initialize tour + Alice sheet sequence (`+1` Phyral / `-1` Chiral)!
    let ord;
    const sheetOfCity = new Int8Array(M).fill(s % 2 === 0 ? +1 : -1);
    if (!findMax && s === 0) {
      ord = sharedGoldenInit.ord.slice();
    } else {
      const st = Math.floor((s * M) / Math.max(1, multiStart));
      const used = new Uint8Array(M);
      ord = [st]; used[st] = 1;
      let cur = st, curSheet = sheetOfCity[st];
      for (let k = 1; k < M; k++) {
        let bj = -1, bSheet = curSheet, bc = Infinity;
        const scanList = aliceNbs1[cur];
        for (const j of scanList) {
          if (used[j]) continue;
          const cSame = cost4D_1(cur, curSheet, j, curSheet);
          const cPort = cost4D_1(cur, curSheet, j, -curSheet);
          const cMin = Math.min(cSame, cPort);
          if (cMin < bc) { bc = cMin; bj = j; bSheet = cPort < cSame ? -curSheet : curSheet; }
        }
        if (bj === -1) {
          for (let j = 0; j < M; j++) {
            if (used[j]) continue;
            const cSame = cost4D_1(cur, curSheet, j, curSheet);
            const cPort = cost4D_1(cur, curSheet, j, -curSheet);
            const cMin = Math.min(cSame, cPort);
            if (cMin < bc) { bc = cMin; bj = j; bSheet = cPort < cSame ? -curSheet : curSheet; }
          }
        }
        used[bj] = 1;
        sheetOfCity[bj] = bSheet;
        ord.push(bj);
        cur = bj;
        curSheet = bSheet;
      }
    }

    // Stage 1 (`9` passes): Coupled 2-Sheet Alice Looking-Glass Portal Refinement (`portalPenalty = 0.008`)
    const dp1 = runAliceLookingGlassDoubleCoverPasses(ord, sheetOfCity, cost4D_1, aliceNbs1, p1, opCounter);

    // Stage 2 (`9` passes): Narrowing Looking-Glass Portals (`portalPenalty = 0.022`, `tauManifold = 0.55`)
    const dc2 = buildPhyralChiralDoubleCoverFrames(world, {
      apertureScale: ap1 * (1 + 0.22 * eggFreedom),
      eggEta: 0.09 * eggFreedom,
      eggAxis: [-ax[0], -ax[1], ax[2]],
      paraboloidK: 0.04 * eggFreedom,
      tauManifold: findMax ? 0.22 : 0.55,
      asymSkew: INV_PHI * 0.55,
      ringWinding: [8, 13, 21, 5][s % 4],
      spiralArmF: [3, 5, 8, 2][s % 4],
      ringAmp: findMax ? 0.024 : 0.010,
      phaseShift: (s + 1) * GOLDEN_ANGLE_RAD,
      tourOrder: (!findMax && eggFreedom > 0.05) ? ord : null
    });
    const cost4D_2 = buildCached4DCost(dc2, 0.022, 1.0);
    const aliceNbs2 = sortDoubleCoverNbs(cost4D_2);
    runAliceLookingGlassDoubleCoverPasses(ord, sheetOfCity, cost4D_2, aliceNbs2, p2, opCounter);

    // Stage 3 (`12` passes): Close Looking-Glass Portals onto Single Euclidean Sheet (`tau = 0`)
    runSingleSheetPasses(ord, findMax ? (a, b) => -dFlat(a, b) : dFlat, activeNbs, p3, opCounter);

    const len = evalEuclideanTourLen(pts, ord, opCounter);
    if (findMax ? len > bestVal : len < bestVal) {
      bestVal = len;
      bestOrd = ord;
      bestPortalStats = dp1;
    }
  }

  return {
    ord: bestOrd,
    eucLen: bestVal,
    ops: opCounter.ops,
    portalStats: bestPortalStats
  };
}

// ============================================================================
// Benchmark Suite (Held-Karp M=18 + Blossom Trap, Dense M=64 & M=144, Planar Crossovers)
// ============================================================================
function build2Connected3ToothBlossomTrap() {
  const pts = [];
  for (let k = 0; k < 3; k++) {
    const a = (2 * Math.PI * k) / 3;
    pts.push({ x: 0.17 * Math.cos(a - 0.18), y: 0.17 * Math.sin(a - 0.18) });
    pts.push({ x: 0.17 * Math.cos(a + 0.18), y: 0.17 * Math.sin(a + 0.18) });
    pts.push({ x: 0.25 * Math.cos(a), y: 0.25 * Math.sin(a) });
  }
  for (let k = 0; k < 3; k++) {
    const a = (2 * Math.PI * k) / 3;
    pts.push({ x: 0.37 * Math.cos(a), y: 0.37 * Math.sin(a) });
    pts.push({ x: 0.54 * Math.cos(a + 0.52), y: 0.54 * Math.sin(a + 0.52) });
    pts.push({ x: 0.54 * Math.cos(a + 1.57), y: 0.54 * Math.sin(a + 1.57) });
  }
  return pts;
}

function buildFlat2DPlanarCrossoverGadget({ bitH = 1, bitV = 0 } = {}) {
  const pts = [];
  const w = 0.062;
  const buildClosedTrack = (isVertical, forcedParity) => {
    const K = 28;
    const ax = isVertical ? 0.31 : 0.86;
    const ay = isVertical ? 0.86 : 0.31;
    const aIdx = [], bIdx = [];
    const phase0 = isVertical ? (Math.PI / K) : 0;
    for (let t = 0; t < K; t++) {
      const th = phase0 + (2 * Math.PI * t) / K;
      const cx = ax * Math.cos(th), cy = ay * Math.sin(th);
      let nx = cx / (ax * ax), ny = cy / (ay * ay);
      const nn = Math.hypot(nx, ny) || 1;
      nx /= nn; ny /= nn;
      aIdx.push(pts.length);
      pts.push({ x: cx + (w / 2) * nx, y: cy + (w / 2) * ny });
      bIdx.push(pts.length);
      pts.push({ x: cx - (w / 2) * nx, y: cy - (w / 2) * ny });
    }
    const portSlots = forcedParity === 1 ? [1, 13, 15, 27] : [0, 12, 14, 26];
    for (const s of portSlots) {
      const s1 = (s + 1) % K;
      const p0 = pts[aIdx[s]], p1 = pts[aIdx[s1]];
      const mx = 0.5 * (p0.x + p1.x), my = 0.5 * (p0.y + p1.y);
      let nx = -(p1.y - p0.y), ny = (p1.x - p0.x);
      const nn = Math.hypot(nx, ny) || 1;
      if (nx * mx + ny * my < 0) { nx = -nx; ny = -ny; }
      const stepLen = Math.hypot(p1.x - p0.x, p1.y - p0.y);
      pts.push({ x: mx + (0.38 * stepLen * nx) / nn, y: my + (0.38 * stepLen * ny) / nn });
    }
    return { K, aIdx, bIdx, forcedParity };
  };
  const wireH = buildClosedTrack(false, bitH);
  const wireV = buildClosedTrack(true, bitV);
  return { pts, wireH, wireV };
}

function checkCrossoverWireIntegrity(ord, wire) {
  const M = ord.length;
  const pos = new Int32Array(M);
  for (let i = 0; i < M; i++) pos[ord[i]] = i;
  let oddB = 0, evenB = 0;
  for (let t = 0; t < wire.K; t++) {
    const u = wire.bIdx[t], w = wire.bIdx[(t + 1) % wire.K];
    const d = Math.min(Math.abs(pos[u] - pos[w]), M - Math.abs(pos[u] - pos[w]));
    if (d === 1) {
      if (t % 2 === 0) evenB++;
      else oddB++;
    }
  }
  return Math.max(evenB, oddB) / Math.max(1, evenB + oddB);
}

// ============================================================================
// RUN PHASE 22 VERIFICATION
// ============================================================================
console.log('=== Phase 22: Chiral Looking-Glass Mirror & Alice-in-Wonderland Phyral ↔ Chiral Portal Traversals ===\n');

const blossomPts = build2Connected3ToothBlossomTrap();
const hk18Suites = [];
for (let tr = 0; tr < 7; tr++) {
  const rg = new SeededRng(1800 + tr * 53);
  const pts = Array.from({ length: 18 }, (_, i) => {
    const hubAngle = (Math.PI / 2) * (i % 4);
    const rHub = (i < 12) ? 0.52 : 0.16;
    return {
      x: rHub * Math.cos(hubAngle) + (rg.nextFloat() - 0.5) * 0.24,
      y: rHub * Math.sin(hubAngle) + (rg.nextFloat() - 0.5) * 0.24
    };
  });
  hk18Suites.push({ name: `HK-18#${tr}`, pts, optMin: solveExactHeldKarp2D(pts, false), optMax: solveExactHeldKarp2D(pts, true) });
}
hk18Suites.push({
  name: 'BlossomTrap-18',
  pts: blossomPts,
  optMin: solveExactHeldKarp2D(blossomPts, false),
  optMax: solveExactHeldKarp2D(blossomPts, true)
});

const genDenseClouds = (M, count, seedBase) => {
  const list = [];
  for (let tr = 0; tr < count; tr++) {
    const rg = new SeededRng(seedBase + tr * 41);
    const hubs = [[0, 0.58], [-0.52, -0.30], [0.52, -0.30], [0, 0], [0.44, 0.44], [-0.44, 0.44]];
    const pts = [];
    for (let i = 0; i < M; i++) {
      const h = hubs[i % hubs.length];
      if (i % 2 === 0) {
        const gx = ((i % 8) - 3.5) * 0.045, gy = (Math.floor((i % 16) / 8) - 0.5) * 0.055;
        pts.push({ x: h[0] + gx + (rg.nextFloat() - 0.5) * 0.015, y: h[1] + gy + (rg.nextFloat() - 0.5) * 0.015 });
      } else {
        const a = (2 * Math.PI * (i % 3)) / 3 + (rg.nextFloat() - 0.5) * 0.28;
        const rad = 0.04 + 0.17 * rg.nextFloat();
        pts.push({ x: h[0] + rad * Math.cos(a), y: h[1] + rad * Math.sin(a) });
      }
    }
    list.push(pts);
  }
  return list;
};

const clouds64 = genDenseClouds(64, 8, 6400);
const clouds144 = genDenseClouds(144, 6, 14400);
const wireGadgets = [
  buildFlat2DPlanarCrossoverGadget({ bitH: 0, bitV: 0 }),
  buildFlat2DPlanarCrossoverGadget({ bitH: 1, bitV: 0 }),
  buildFlat2DPlanarCrossoverGadget({ bitH: 0, bitV: 1 }),
  buildFlat2DPlanarCrossoverGadget({ bitH: 1, bitV: 1 })
];

// 1. Verify Topological Even-Portal Parity Theorem & Enantiomorph Consensus Telemetry
console.log('1. TOPOLOGICAL LOOKING-GLASS PORTAL PARITY & ENANTIOMORPH CONSENSUS TELEMETRY');
let totalPortals144 = 0, phyCities144 = 0, chiCities144 = 0;
let phyWinsDense = 0, chiWinsDense = 0, tiesDense = 0, consensusSum = 0;
for (const c144 of clouds144) {
  const dualRes = solveChiralLookingGlassMode(c144, 'dual_compare', { multiStart: 2, totalPassBudget: 30 });
  if (dualRes.chiralWon) chiWinsDense++;
  else if (dualRes.phyralWon) phyWinsDense++;
  else tiesDense++;
  consensusSum += dualRes.consensus.consensusRatio / clouds144.length;

  const aliceRes = solveChiralLookingGlassMode(c144, 'alice_portals', { multiStart: 2, totalPassBudget: 30 });
  // Topological Double-Cover Theorem: every closed loop on S^2_+ # S^2_- MUST cross Looking-Glass portals an EVEN number of times!
  assert.equal(
    aliceRes.portalStats.portalCrossings % 2,
    0,
    `Portal crossings on a closed cycle must be strictly EVEN, got ${aliceRes.portalStats.portalCrossings}`
  );
  totalPortals144 += aliceRes.portalStats.portalCrossings / clouds144.length;
  phyCities144 += aliceRes.portalStats.phyralCities / clouds144.length;
  chiCities144 += aliceRes.portalStats.chiralCities / clouds144.length;
}
console.log(
  `  Enantiomorph Symmetry Breaking (M=144): PhyralWon=${phyWinsDense}/6 | ChiralMirrorWon=${chiWinsDense}/6 | Ties=${tiesDense}/6 |` +
  ` Invariant Backbone Consensus=${(consensusSum * 100).toFixed(1)}%`
);
console.log(
  `  Alice Looking-Glass Traversals (M=144): MeanPortals=${totalPortals144.toFixed(1)} (100% Even Winding!) |` +
  ` PhyralSheetCities=${phyCities144.toFixed(1)} | ChiralSheetCities=${chiCities144.toFixed(1)}`
);

// 2. 4-Way Equal-Budget Comparison (Min-TSP: Wire Crossovers, HK-18, Dense M=64, Dense M=144)
console.log('\n2. 4-WAY PHYRAL vs. CHIRAL MIRROR vs. DUAL COMPARE vs. ALICE PORTAL TRAVERSALS (Equal 30-Pass Budget)');
const modes = [
  { id: 'phyral_only',   label: 'Phyral Only (χ = +1 Right-Handed Sheet, 30-Pass)' },
  { id: 'chiral_only',   label: 'Chiral Mirror Only (χ = −1 Left-Handed Sheet, 30-Pass)' },
  { id: 'dual_compare',  label: 'Dual Enantiomorph Solve & Compare (15 + 15 = 30-Pass)' },
  { id: 'alice_portals', label: 'Alice Looking-Glass Portal Traversal (χ = +1 ↔ −1, 30-Pass)' }
];

const modeRows = [];
for (const m of modes) {
  let wireSum = 0;
  for (const wg of wireGadgets) {
    const res = solveChiralLookingGlassMode(wg.pts, m.id, { multiStart: 4, totalPassBudget: 30 });
    wireSum += 0.5 * (checkCrossoverWireIntegrity(res.ord, wg.wireH) + checkCrossoverWireIntegrity(res.ord, wg.wireV));
  }
  const wirePct = +((wireSum / wireGadgets.length) * 100).toFixed(1);

  let hkExact = 0, hkGapSum = 0;
  for (const inst of hk18Suites) {
    const res = solveChiralLookingGlassMode(inst.pts, m.id, { multiStart: 2, totalPassBudget: 30 });
    const gap = ((res.eucLen - inst.optMin) / inst.optMin) * 100;
    if (gap < 1e-5) hkExact++;
    hkGapSum += Math.max(0, gap);
  }
  const hkGap = +(hkGapSum / hk18Suites.length).toFixed(3);

  let m64Sum = 0;
  for (const c64 of clouds64) {
    m64Sum += solveChiralLookingGlassMode(c64, m.id, { multiStart: 2, totalPassBudget: 30 }).eucLen / clouds64.length;
  }

  let m144Sum = 0;
  for (const c144 of clouds144) {
    m144Sum += solveChiralLookingGlassMode(c144, m.id, { multiStart: 2, totalPassBudget: 30 }).eucLen / clouds144.length;
  }

  const row = {
    id: m.id,
    label: m.label,
    wirePct,
    hkExact: `${hkExact}/8`,
    hkGap,
    m64: +m64Sum.toFixed(4),
    m144: +m144Sum.toFixed(4)
  };
  modeRows.push(row);
  console.log(
    `  ${row.label.padEnd(60)} | Wire=${String(row.wirePct + '%').padStart(6)} |` +
    ` HK-18=${row.hkExact} (+${row.hkGap.toFixed(3)}%) | M=64=${row.m64} | M=144=${row.m144}`
  );
}

// 3. Max-TSP Longest Path via Phyral vs Chiral vs Alice Looking-Glass Portals (8 x M=18 Held-Karp Exact)
console.log('\n3. MAX-TSP LONGEST PATH: SINGLE SHEET vs. DUAL CHIRAL vs. ALICE LOOKING-GLASS PORTALS');
const maxRows = [];
for (const m of modes) {
  let exactMax = 0, maxRatioSum = 0, normSum = 0;
  for (const inst of hk18Suites) {
    const sol = solveChiralLookingGlassMode(inst.pts, m.id, {
      multiStart: 4,
      totalPassBudget: 30,
      findMax: true
    });
    assert.ok(sol.eucLen <= inst.optMax + 1e-7);
    if (Math.abs(sol.eucLen - inst.optMax) < 1e-5) exactMax++;
    maxRatioSum += (sol.eucLen / inst.optMax) * 100;
    normSum += ((sol.eucLen - inst.optMin) / Math.max(1e-9, inst.optMax - inst.optMin)) * 100;
  }
  const mr = {
    label: m.label,
    exactMax: `${exactMax}/8`,
    maxPct: +(maxRatioSum / hk18Suites.length).toFixed(4),
    normPct: +(normSum / hk18Suites.length).toFixed(4)
  };
  maxRows.push(mr);
  console.log(
    `  ${mr.label.padEnd(60)} | ExactMax=${mr.exactMax} | MaxOpt=${mr.maxPct}% | Min->Max=${mr.normPct}%`
  );
}

// 4. Empirical Linear Scaling of Alice Looking-Glass Double-Cover + O(M) Viterbi Portal DP (M = 36 .. 576)
const scSizes = [36, 72, 144, 288, 576];
const scRows = [];
console.log('\n4. EMPIRICAL LINEAR SCALING OF ALICE LOOKING-GLASS DOUBLE-COVER & VITERBI PORTAL DP (M = 36 .. 576)');
for (const M of scSizes) {
  const rg = new SeededRng(9000 + M * 17);
  const pts = Array.from({ length: M }, (_, i) => {
    const r = 0.25 + 0.55 * ((i % 5) / 4);
    const th = (2 * Math.PI * i) / M + (rg.nextFloat() - 0.5) * 0.18;
    return { x: r * Math.cos(th), y: r * Math.sin(th) };
  });
  const t0 = performance.now();
  const res = solveChiralLookingGlassMode(pts, 'alice_portals', { multiStart: 2, totalPassBudget: 24 });
  const wallMs = +(performance.now() - t0).toFixed(2);
  assert.equal(res.portalStats.portalCrossings % 2, 0);
  scRows.push({ M, ops: res.ops, wallMs, portals: res.portalStats.portalCrossings });
  console.log(
    `  M=${String(M).padStart(4)} | Ops=${String(res.ops).padStart(8)} | Ops/City=${(res.ops / M).toFixed(1).padStart(6)} |` +
    ` Portals=${String(res.portalStats.portalCrossings).padStart(3)} | Wall=${String(wallMs).padStart(6)} ms`
  );
}

function fitSlope(xs, ys) {
  const n = xs.length;
  let sx = 0, sy = 0, sxx = 0, sxy = 0;
  for (let i = 0; i < n; i++) {
    const lx = Math.log(xs[i]), ly = Math.log(ys[i]);
    sx += lx; sy += ly; sxx += lx * lx; sxy += lx * ly;
  }
  return (n * sxy - sx * sy) / (n * sxx - sx * sx);
}

const opsExp = +fitSlope(scRows.map((r) => r.M), scRows.map((r) => r.ops)).toFixed(3);
const msExp = +fitSlope(scRows.map((r) => r.M), scRows.map((r) => Math.max(0.05, r.wallMs))).toFixed(3);
console.log(`  Alice Double-Cover Scaling Exponents (M = 36..576): Ops ~ M^${opsExp} | WallMs ~ M^${msExp}`);
assert.ok(opsExp < 1.12, `Expected linear O(M) scaling, got M^${opsExp}`);

// ============================================================================
// Write Phase 22 SVG Visual Plate
// ============================================================================
function writePhase22Svg(mRows, mxRows, sRows) {
  const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const lines = [];
  lines.push(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1080 620" width="1080" height="620" font-family="system-ui, -apple-system, sans-serif">`);
  lines.push(`<rect width="1080" height="620" fill="#090e1a" rx="12"/>`);
  lines.push(`<text x="26" y="33" font-size="14.9" font-weight="700" fill="#f8fafc">Phase 22: Chiral Looking-Glass Mirror &amp; Alice-in-Wonderland Phyral ↔ Chiral Portal Traversals (S²₊ #_Γ S²₋)</text>`);
  lines.push(`<text x="26" y="53" font-size="11.0" fill="#94a3b8">Orientable Riemann Double-Cover, O(M) 2×2 Viterbi Portal-Sheet DP, Even Topological Winding (2g Portals), &amp; Enantiomorph Consensus (Ops ~ M^${opsExp})</text>`);

  // Panel A: Alice Looking-Glass Riemann Double-Cover Diagram (Phyral Outer Spheregg <-> Mirror Surface <-> Chiral Inner/Twin Sheet)
  lines.push(`<rect x="20" y="70" width="430" height="272" rx="10" fill="#111827" stroke="#1e293b"/>`);
  lines.push(`<text x="34" y="93" font-size="12.3" font-weight="700" fill="#34d399">A. Riemann Double-Cover: Phyral (χ=+1) ↔ Chiral (χ=−1)</text>`);
  lines.push(`<text x="34" y="110" font-size="9.8" fill="#94a3b8">Bumblebee dives through Looking-Glass Portals to unknot crossovers!</text>`);

  // Left: Phyral Sheet (χ = +1, Right-Handed Spiral), Center: Looking-Glass Mirror Plane, Right: Chiral Sheet (χ = -1, Left-Handed Spiral)
  lines.push(`<circle cx="132" cy="216" r="68" fill="#064e3b" fill-opacity="0.35" stroke="#34d399" stroke-width="1.6"/>`);
  lines.push(`<text x="132" y="138" font-size="10.0" font-weight="700" fill="#6ee7b7" text-anchor="middle">Phyral Sheet (χ = +1)</text>`);
  lines.push(`<path d="M 132,216 m -36,0 a 36,22 0 1,1 72,0 a 24,14 0 1,1 -48,0" fill="none" stroke="#34d399" stroke-width="1.3" stroke-dasharray="3 2"/>`);

  // Looking-Glass Mirror Plane & Portal Wormhole Throat
  lines.push(`<line x1="234" y1="124" x2="234" y2="306" stroke="#38bdf8" stroke-width="2.2" stroke-dasharray="6 3"/>`);
  lines.push(`<ellipse cx="234" cy="186" rx="11" ry="20" fill="#0ea5e9" fill-opacity="0.28" stroke="#7dd3fc" stroke-width="1.6"/>`);
  lines.push(`<ellipse cx="234" cy="248" rx="11" ry="20" fill="#f59e0b" fill-opacity="0.28" stroke="#fde68a" stroke-width="1.6"/>`);
  lines.push(`<text x="234" y="118" font-size="9.4" font-weight="700" fill="#7dd3fc" text-anchor="middle">Looking-Glass Γ</text>`);

  // Right: Chiral Mirror Sheet (χ = -1, Left-Handed Enantiomorph)
  lines.push(`<circle cx="336" cy="216" r="68" fill="#312e81" fill-opacity="0.40" stroke="#a78bfa" stroke-width="1.6"/>`);
  lines.push(`<text x="336" y="138" font-size="10.0" font-weight="700" fill="#c4b5fd" text-anchor="middle">Chiral Mirror (χ = −1)</text>`);
  lines.push(`<path d="M 336,216 m 36,0 a 36,22 0 1,0 -72,0 a 24,14 0 1,0 48,0" fill="none" stroke="#a78bfa" stroke-width="1.3" stroke-dasharray="3 2"/>`);

  // Alice Bumblebee Figure-8 Portal Traversal Loop (crosses Portal 1 into Chiral, loops without crossing Phyral wire, returns via Portal 2!)
  lines.push(`<path d="M 96,192 C 138,162 194,174 234,186 C 274,198 372,172 372,216 C 372,260 274,236 234,248 C 194,260 138,270 96,240 Z" fill="none" stroke="#fbbf24" stroke-width="2.1"/>`);
  lines.push(`<circle cx="234" cy="186" r="4.0" fill="#fde68a"/>`);
  lines.push(`<circle cx="234" cy="248" r="4.0" fill="#fde68a"/>`);
  lines.push(`<text x="234" y="326" font-size="9.3" fill="#fde68a" text-anchor="middle">Mean ${totalPortals144.toFixed(1)} Even Portal Crossings | ${(consensusSum * 100).toFixed(1)}% Invariant Backbone</text>`);

  // Panel B: 4-Way Min-TSP Equal-Budget Benchmark
  lines.push(`<rect x="466" y="70" width="594" height="272" rx="10" fill="#111827" stroke="#1e293b"/>`);
  lines.push(`<text x="480" y="93" font-size="12.3" font-weight="700" fill="#38bdf8">B. Min-TSP: Phyral vs. Chiral vs. Dual Compare vs. Alice Portals (30-Pass)</text>`);
  lines.push(`<text x="480" y="110" font-size="9.8" fill="#94a3b8">Chiral wins ${chiWinsDense}/6 &amp; Phyral wins ${phyWinsDense}/6 on M=144; Alice Portals traverse χ=+1 ↔ −1 dynamically!</text>`);

  let yB = 138;
  for (const r of mRows) {
    const isAlice = r.id === 'alice_portals';
    const isDual = r.id === 'dual_compare';
    lines.push(`<text x="480" y="${yB}" font-size="10.2" font-weight="${(isAlice || isDual) ? '700' : '600'}" fill="${isAlice ? '#f8fafc' : (isDual ? '#fde68a' : '#cbd5e1')}">${esc(r.label)}</text>`);
    lines.push(`<text x="480" y="${yB + 16}" font-size="9.8" fill="${isAlice ? '#34d399' : (isDual ? '#38bdf8' : '#94a3b8')}">Wire: ${r.wirePct}% | HK-18: ${r.hkExact} (+${r.hkGap}%) | M=64: ${r.m64} | M=144: ${r.m144}</text>`);
    yB += 50;
  }

  // Panel C: Max-TSP Longest-Path Chiral / Portal Table & Linear Scaling
  lines.push(`<rect x="20" y="356" width="1040" height="246" rx="10" fill="#111827" stroke="#1e293b"/>`);
  lines.push(`<text x="34" y="381" font-size="12.5" font-weight="700" fill="#f59e0b">C. Max-TSP Longest Path Across Looking-Glass Sheets &amp; Linear O(M) Viterbi Portal Scaling</text>`);

  let yC = 406;
  for (const mr of mxRows) {
    const hi = mr.label.startsWith('Alice') || mr.label.startsWith('Dual');
    lines.push(`<text x="34" y="${yC}" font-size="10.0" font-weight="${hi ? '700' : '500'}" fill="${hi ? '#fde68a' : '#cbd5e1'}">${esc(mr.label)}</text>`);
    lines.push(`<text x="650" y="${yC}" font-size="10.0" font-weight="${hi ? '700' : '500'}" fill="${hi ? '#34d399' : '#94a3b8'}">ExactMax: ${mr.exactMax} | MaxOpt: ${mr.maxPct}% | Min→Max: ${mr.normPct}%</text>`);
    yC += 21;
  }

  // Linear scaling bars across M = 36 .. 576
  let xCol = 42;
  const maxOps = sRows[sRows.length - 1].ops;
  for (const sr of sRows) {
    const barH = Math.max(8, Math.round((sr.ops / maxOps) * 58));
    const barY = 556 - barH;
    lines.push(`<rect x="${xCol}" y="${barY}" width="136" height="${barH}" rx="4" fill="#0f766e" stroke="#2dd4bf" stroke-width="1.1" opacity="0.88"/>`);
    lines.push(`<text x="${xCol + 68}" y="${barY - 6}" font-size="9.4" font-weight="700" fill="#e2e8f0" text-anchor="middle">${sr.ops.toLocaleString()} ops</text>`);
    lines.push(`<text x="${xCol + 68}" y="573" font-size="10.1" font-weight="700" fill="#f8fafc" text-anchor="middle">M = ${sr.M} (${sr.portals} portals)</text>`);
    lines.push(`<text x="${xCol + 68}" y="588" font-size="9.1" fill="#94a3b8" text-anchor="middle">${(sr.ops / sr.M).toFixed(0)} ops/city · ${sr.wallMs} ms</text>`);
    xCol += 198;
  }

  lines.push(`</svg>`);
  fs.mkdirSync(path.dirname(SVG_OUT_PATH), { recursive: true });
  fs.writeFileSync(SVG_OUT_PATH, lines.join('\n'), 'utf8');
  console.log(`\nWrote SVG: ${path.relative(NUMERAK_ROOT, SVG_OUT_PATH)}`);
}

writePhase22Svg(modeRows, maxRows, scRows);
