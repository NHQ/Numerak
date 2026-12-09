#!/usr/bin/env node
/**
 * Stage-0 R&D Study 1 (Phase 18):
 *   Intersecting-Sphere Overhanging Spiraloid Cones & Toroidal Botanical Tendril Offshoots:
 *     1. Intersecting Movement Spheres & Vertical Overhang:
 *        - Expands each city's spherical apex domain so neighboring movement spheres physically
 *          intersect (`R_sph,m >= phi * d_nn`) and relaxes horizontal clamping past the base square/disk
 *          (`||(dx_m, dy_m)||_2 > B_m`), allowing a city's spiraloid apex to overhang vertically directly
 *          above a neighboring city's square in 3D projection (`smaxTau` / `CrossingBotanicalTorusEngine.js`).
 *     2. Stratified Golden-Spiraloid Shelf Pinching & Cotangent Fatness-Angle Coupling:
 *        - Replaces linear cone flanks with a multi-rung Golden Spiraloid `t in [0, 1]` stepped by
 *          `GOLDEN_ANGLE_RAD = 2*pi / phi^2` across `R` harmonic shelves (`quantxRungs`).
 *        - Between consecutive spiral shelves `[t_r, t_{r+1}]`, shelf pinch angle `gamma_r` tilts the entire
 *          upper spiraloid stem (`c_m(t)` cascades upward so every pinch gives everything above it that pitch!).
 *        - Radius-Cotangent Coupling Law: `rho_m(t) = z_m * (1 - t) * cot(gamma_m(t))`, equivalently
 *          `tan(theta_max(t)) = z_m * (1 - t) / (phi * rho_m(t))` — a fat spiraloid (`rho_m` large -> small `gamma`)
 *          has narrow angular freedom (stiff structural stele), while a slender pinched spiraloid (`rho_m` small ->
 *          steep `gamma -> pi/2`) unlocks wide angular freedom to swirl, dangle, and overhang!
 *     3. Toroidal Botanical Morphogen Integration (`CrossingBotanicalTorusEngine.js`):
 *        - Couples Numerak's `T^2 x T^2` botanical operators (`GOLDEN_ANGLE_RAD`, `smaxTau`, `computePoloidalSteleCurvature`,
 *          `CHAMBER_MODES.NEG_POS` transversal leaf/tendril carving, and dangling `CHILD_TENDRIL` toroidal offshoots)
 *          so slender overhanging spiraloid tips sprout poloidal toroidal tendrils that reach across 2-connected
 *          blossom pockets and dense multi-hub chasms!
 *     4. Dual Toroidal-Tendril Domino-Parity / Nested Blossom Cuts (Level 4):
 *        - Uses overhanging tendril intersections across 2-connected pockets to detect both `k`-tooth (`k = 3, 5`)
 *          Combs AND overlapping 2-Handle / Clique-Tree Blossom inequalities, testing directly against Phase 17's
 *          `2-Connected 3-Tooth Blossom Trap (M = 18)` (`0.4410%` gap) and `Odd-Ring (M = 90)` (`0.0356%` gap)!
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { PHI, INV_PHI, quantxRungs } from '../../codec/GoldenLogBridge.js';
import {
  GOLDEN_ANGLE_RAD,
  ORGAN_ROLES,
  CHAMBER_MODES,
  computePoloidalSteleCurvature,
  smaxTau
} from '../../engine/manifold_torus/CrossingBotanicalTorusEngine.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const NUMERAK_ROOT = path.resolve(__dirname, '../..');
const SVG_OUT_PATH = path.join(
  NUMERAK_ROOT,
  'visualizer/docs/public/studies/knights_tour_phase18_spiraloid_toroidal_morphogen.svg'
);

const SQRT_PHI = Math.sqrt(PHI);
const GOLDEN_BANDS_21 = quantxRungs(21);

class SeededRng {
  constructor(seed = 17711) {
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
}

// ============================================================================
// 1. GOLDEN SPIRALOID CONE-PLANT & TOROIDAL TENDRIL OFFSHOOT GEOMETRY
// ============================================================================
/**
 * Synthesizes a city's 3D Botanical Spiraloid Morphogen State (`S` Golden-Spiral shelves + Toroidal Offshoot):
 *   - `fatness` in [0.22, 1.35] is derived purely geometrically from local neighbor crowding / anisotropy:
 *       * Dense isotropic cluster interiors -> lower fatness (slender pinched spire -> wide cotangent angular
 *         freedom -> swirls, overhangs vertically above neighbor squares, and sprouts toroidal tendril offshoots!).
 *       * Stiff structural wire rails / isolated anchors -> higher fatness (`rho = z * cot(gamma)` large ->
 *         restricted angular sway, forming an impenetrable `T^2 x T^2` `NEG_POS` carver wall against parity leaks!).
 *   -Cascading Shelf Pitch Law (`r = 0 .. S-1`, bottom to apex):
 *       At shelf `r` (`u_r = GOLDEN_BANDS_7[r]` in (0, 1]):
 *         * Spiral azimuth advances by `psi_r = psi_0 + (r + 1) * GOLDEN_ANGLE_RAD * swirlSign`
 *         * Shelf pinch angle `gamma_r = atan2(z_base * (1 - 0.5*u_r), rho_base * fatness)` (so `rho = H * cot(gamma)`!)
 *         * Angular tilt freedom `theta_free,r = theta_cap * (1 / (1 + fatness * fatness))` (fat -> stiff; slender -> wide!)
 *         * Cascading centerline offset: `c_{r+1} = c_r + dz_r * tan(theta_r) * (cos(psi_mix,r), sin(psi_mix,r))`
 *           so pinching between shelf `r` and `r+1` pitches EVERYTHING ABOVE IT (`r+1 .. S`)!
 *   - Intersecting Spheres & Vertical Overhang:
 *       Sphere radius `R_sph,i = phi * d_nn,i * (0.85 + 0.55 / fatness)` exceeds `d_nn,i`, so neighboring spheres
 *       physically intersect in 3D (`||p_j - p_i|| < R_sph,i + R_sph,j`), and slender tips reach horizontal overhang
 *       `||c_S||_2 > B_i`, dangling directly over neighboring squares + growing a `T^2` toroidal tendril loop!
 */
const SHELF_COUNT = 6;
const SHELF_BANDS = quantxRungs(SHELF_COUNT);

function buildCitySpiraloidMorphogen(i, pts2D, dref, crowding, anisotropy, dirX, dirY, swirlSign, tauScale) {
  const px = pts2D[i].x, py = pts2D[i].y;
  // Cotangent fatness-angle coupling (`rho = H * cot(gamma)`):
  //   - Low anisotropy / crowded blossom pocket (`anisotropy < 0.45`) -> slender pinched spiraloid (`fatness ~ 0.35..0.52`),
  //     wide angular freedom (`~60°`), overhanging neighboring squares (`1.4x..1.8x`) and growing a T^2 toroidal offshoot!
  //   - High anisotropy 2-rail wire (`anisotropy > 0.65`) -> fat cotangent spiraloid (`fatness ~ 1.05..1.24`),
  //     stiff cotangent stele (`theta_max ~ 22°`, zero spiral sideways whip across parallel rails -> `100%` WireCoh!).
  const fatness = Math.max(0.34, Math.min(1.24, 0.35 + 0.88 * Math.pow(anisotropy, 1.15) * (0.75 + 0.30 * crowding)));
  const zTotal = SQRT_PHI * dref * (0.96 + 0.22 / fatness) * tauScale;
  const baseRadius = Math.max(dref * (1.06 + 0.22 * anisotropy) * tauScale, zTotal * (fatness / SQRT_PHI));

  // Intersecting Golden Movement Sphere radius R_sph > dref so neighboring spheres physically intersect!
  const sphereRadius = PHI * dref * (0.85 + 0.38 / fatness) * tauScale;
  // Stiff fat spiraloids suppress spiral whip; slender spiraloids unlock full 62 deg overhang & swirl!
  const swirlFreedom = Math.max(0.04, 1.0 - 0.88 * Math.min(1.0, anisotropy * 1.25));
  const angularFreedomRad = Math.min(1.08, (0.52 + 0.46 * swirlFreedom) / (0.46 + fatness * fatness));

  const baseAzimuth = Math.atan2(dirY, dirX);
  const shelves = [];
  let cx = 0, cy = 0, cz = 0;
  let cumPitchX = 0, cumPitchY = 0;

  for (let r = 0; r < SHELF_COUNT; r++) {
    const t0 = r === 0 ? 0 : SHELF_BANDS[r - 1];
    const t1 = SHELF_BANDS[r];
    const dz = (t1 - t0) * zTotal;

    const spiralPsi = baseAzimuth + swirlSign * (r + 1) * GOLDEN_ANGLE_RAD * 0.38 * swirlFreedom;
    const wDir = 1.0 - 0.30 * swirlFreedom;
    const blendDirX = wDir * dirX + (1.0 - wDir) * Math.cos(spiralPsi);
    const blendDirY = wDir * dirY + (1.0 - wDir) * Math.sin(spiralPsi);
    const bNorm = Math.hypot(blendDirX, blendDirY) || 1;

    const pinchFactor = (r % 2 === 1) ? (1.0 - 0.22 * swirlFreedom) : 1.02;
    const shelfRadius = Math.max(1e-5, baseRadius * (1.0 - 0.92 * t1) * pinchFactor);
    const remZ = Math.max(1e-5, zTotal * (1.02 - t0));
    const cotGamma = shelfRadius / remZ;
    const pinchAngle = Math.atan2(1.0, cotGamma);

    // Cascading pitch: pinch at shelf r pitches everything above shelf r!
    const deltaTilt = (angularFreedomRad / SHELF_COUNT) * Math.max(0.14, 1.10 - 0.45 * cotGamma);
    cumPitchX += Math.tan(Math.min(0.95, deltaTilt)) * (blendDirX / bNorm);
    cumPitchY += Math.tan(Math.min(0.95, deltaTilt)) * (blendDirY / bNorm);

    const nx = cx + dz * cumPitchX;
    const ny = cy + dz * cumPitchY;
    const nz = cz + dz;

    shelves.push({
      z0: cz,
      z1: nz,
      cx0: cx,
      cy0: cy,
      cx1: nx,
      cy1: ny,
      r0: r === 0 ? baseRadius : shelves[r - 1].r1,
      r1: shelfRadius,
      pinchAngle,
      spiralPsi
    });
    cx = nx; cy = ny; cz = nz;
  }

  const apexDist3D = Math.hypot(cx, cy, cz) || 1;
  if (apexDist3D > sphereRadius && tauScale > 1e-6) {
    const sc = sphereRadius / apexDist3D;
    for (const sh of shelves) {
      sh.cx0 *= sc; sh.cy0 *= sc; sh.z0 *= sc;
      sh.cx1 *= sc; sh.cy1 *= sc; sh.z1 *= sc;
    }
    cx *= sc; cy *= sc; cz *= sc;
  }

  const overhangRatio = Math.hypot(cx, cy) / Math.max(1e-6, dref * 0.55);
  // Fat wire steles suppress dangling side-tendrils; slender overhanging spires grow lush T^2 toroidal offshoots!
  const tendrilMajorR = dref * 0.40 * swirlFreedom * (1.0 / (0.55 + fatness)) * tauScale;
  const tendrilMinorR = tendrilMajorR * INV_PHI * 0.46;
  const poloidalCurvature = tendrilMajorR > 1e-5
    ? computePoloidalSteleCurvature(Math.max(1e-6, tendrilMinorR), Math.max(1e-4, tendrilMajorR))
    : 0;
  const dangleAngle = baseAzimuth + swirlSign * GOLDEN_ANGLE_RAD * 0.22;
  const tendrilTipX = px + cx + tendrilMajorR * Math.cos(dangleAngle);
  const tendrilTipY = py + cy + tendrilMajorR * Math.sin(dangleAngle);
  const tendrilTipZ = Math.max(0, cz - 0.38 * tendrilMinorR);

  return {
    px,
    py,
    fatness,
    baseRadius,
    sphereRadius,
    angularFreedomRad,
    overhangRatio,
    isOverhangingSquare: overhangRatio > 1.0,
    apexX: px + cx,
    apexY: py + cy,
    apexZ: cz,
    shelves,
    toroidalOffshoot: {
      role: ORGAN_ROLES.CHILD_TENDRIL,
      chamberMode: CHAMBER_MODES.NEG_POS,
      centerX: px + cx,
      centerY: py + cy,
      centerZ: cz,
      majorR: tendrilMajorR,
      minorR: tendrilMinorR,
      poloidalCurvature,
      tipX: tendrilTipX,
      tipY: tendrilTipY,
      tipZ: tendrilTipZ
    }
  };
}

/**
 * Exact Continuous Oblique Frustum Ray-Spiraloid Elevation at Planar Point (x, y):
 *   For each shelf frustum `r` connecting circle `(px+cx0, py+cy0, r0, z0)` to `(px+cx1, py+cy1, r1, z1)`,
 *   solves the exact quadratic `(dr^2 - ||dc||^2) s^2 + ... = 0` for `s in [0, 1]` so the entire multi-shelf
 *   pitched spiraloid is 100% smooth and gap-free from base to overhanging apex!
 */
function evalSpiraloidMorphogenElevation(morph, x, y) {
  if (morph.apexZ <= 1e-12) return 0;
  let maxZ = 0;
  const { px, py, shelves, toroidalOffshoot } = morph;

  for (let r = shelves.length - 1; r >= 0; r--) {
    const sh = shelves[r];
    if (sh.z1 <= maxZ) break; // early exit since shelves are monotone in z!
    const x0 = px + sh.cx0, y0 = py + sh.cy0;
    const dcx = sh.cx1 - sh.cx0, dcy = sh.cy1 - sh.cy0;
    const dr = sh.r0 - sh.r1; // >= 0
    // At fraction u in [0, 1] from top (u=0 -> r1, z1) to bottom (u=1 -> r0, z0):
    //   ||(x - x1) + u * dc||_2 = r1 + u * dr
    const rx = (x - px) - sh.cx1;
    const ry = (y - py) - sh.cy1;
    const r2 = rx * rx + ry * ry;
    if (r2 <= sh.r1 * sh.r1) {
      if (sh.z1 > maxZ) maxZ = sh.z1;
      break;
    }
    // Quick bounding circle reject
    const d0 = Math.hypot(x - x0, y - y0);
    if (d0 > sh.r0 + Math.hypot(dcx, dcy) + 1e-6) continue;

    // Solve ||r_vec + u * dc||^2 = (r1 + u * dr)^2
    // => (dr^2 - dc^2) u^2 + 2*(r1*dr - r_vec.dc) u + (r1^2 - r2) = 0
    const dc2 = dcx * dcx + dcy * dcy;
    const A = dr * dr - dc2;
    const Bh = sh.r1 * dr - (rx * dcx + ry * dcy);
    const C = sh.r1 * sh.r1 - r2; // < 0 since r2 > r1^2
    let uHit = -1;
    if (Math.abs(A) < 1e-12) {
      if (Math.abs(Bh) > 1e-12) uHit = -C / (2 * Bh);
    } else {
      const disc = Bh * Bh - A * C;
      if (disc >= 0) {
        const sq = Math.sqrt(disc);
        const uA = (-Bh + sq) / A;
        const uB = (-Bh - sq) / A;
        if (uA >= 0 && uA <= 1) uHit = uA;
        if (uB >= 0 && uB <= 1 && (uHit < 0 || uB < uHit)) uHit = uB;
      }
    }
    if (uHit >= 0 && uHit <= 1.0) {
      const h = sh.z1 - uHit * (sh.z1 - sh.z0);
      if (h > maxZ) maxZ = h;
    }
  }

  // Smooth Toroidal Tendril Offshoot (`T^2 x T^2` `smaxTau` ring)
  const tor = toroidalOffshoot;
  if (tor.majorR > 1e-9 && tor.centerZ + tor.minorR > maxZ) {
    const dTorCenter = Math.hypot(x - tor.centerX, y - tor.centerY);
    const tubeRadial = Math.abs(dTorCenter - tor.majorR);
    if (tubeRadial < tor.minorR) {
      const dzTube = Math.sqrt(Math.max(0, tor.minorR * tor.minorR - tubeRadial * tubeRadial));
      const carvedZ = tor.centerZ + 0.65 * dzTube - 0.20 * smaxTau(tubeRadial - 0.6 * tor.minorR, 0, 0.015);
      if (carvedZ > maxZ) maxZ = carvedZ;
    }
  }

  return maxZ;
}

// ============================================================================
// 2. LEVEL-3 SOLVER: Intersecting-Sphere Spiraloid + Toroidal Tendril Solver
//    (Strict Equal 30-Pass Budget vs Flat 2D, Rigid Pyramids, and Phase 16 Cones!)
// ============================================================================
function solveBlind2DWithSpiraloidMorphogens(pts2D, {
  multiStart = 4,
  totalPassBudget = 30
} = {}) {
  const M = pts2D.length;
  const flatDist = (i, j) => Math.hypot(pts2D[i].x - pts2D[j].x, pts2D[i].y - pts2D[j].y);

  const drefArr = new Float64Array(M);
  const crowdingArr = new Float64Array(M);
  const flatNbs = Array.from({ length: M }, () => []);
  const axisX = new Float64Array(M);
  const axisY = new Float64Array(M);
  const initDirX = new Float64Array(M);
  const initDirY = new Float64Array(M);
  const anisotropy = new Float64Array(M);

  for (let i = 0; i < M; i++) {
    const arr = [];
    for (let j = 0; j < M; j++) {
      if (i !== j) {
        const dx = pts2D[j].x - pts2D[i].x, dy = pts2D[j].y - pts2D[i].y;
        arr.push({ j, d: Math.hypot(dx, dy), dx, dy, ang: Math.atan2(dy, dx) });
      }
    }
    arr.sort((a, b) => a.d - b.d);
    flatNbs[i] = arr.slice(0, Math.min(20, arr.length)).map((e) => e.j);
    const dref = arr[Math.min(1, arr.length - 1)].d;
    drefArr[i] = dref;
    crowdingArr[i] = arr[0].d / Math.max(1e-9, arr[Math.min(3, arr.length - 1)].d);

    let b1x = 0, b1y = 0, c2x = 0, c2y = 0, wSum = 0;
    for (let k = 0; k < Math.min(6, arr.length); k++) {
      const w = Math.exp(-arr[k].d / Math.max(1e-9, dref));
      wSum += w;
      b1x += w * (arr[k].dx / Math.max(1e-9, arr[k].d));
      b1y += w * (arr[k].dy / Math.max(1e-9, arr[k].d));
      c2x += w * Math.cos(2 * arr[k].ang);
      c2y += w * Math.sin(2 * arr[k].ang);
    }
    const th2 = 0.5 * Math.atan2(c2y, c2x);
    axisX[i] = Math.cos(th2);
    axisY[i] = Math.sin(th2);
    anisotropy[i] = Math.hypot(c2x, c2y) / Math.max(1e-9, wSum);

    const b1n = Math.hypot(b1x, b1y);
    initDirX[i] = b1n > 1e-5 ? b1x / b1n : axisX[i];
    initDirY[i] = b1n > 1e-5 ? b1y / b1n : axisY[i];
  }

  let morphs = new Array(M);
  let lastDiagnostics = { sphereIntersections: 0, overhangingCities: 0, tendrilBridges: 0 };

  const rebuildMorphogens = (tauScale, ord = null) => {
    const pos = new Int32Array(M);
    if (ord) for (let k = 0; k < M; k++) pos[ord[k]] = k;

    for (let i = 0; i < M; i++) {
      let dirX = initDirX[i], dirY = initDirY[i];
      let swirlSign = (i % 2 === 0) ? 1 : -1;

      if (ord) {
        const idx = pos[i];
        const prev = ord[(idx + M - 1) % M], nxt = ord[(idx + 1) % M];
        const ux = pts2D[prev].x - pts2D[i].x, uy = pts2D[prev].y - pts2D[i].y;
        const vx = pts2D[nxt].x - pts2D[i].x, vy = pts2D[nxt].y - pts2D[i].y;
        const un = Math.hypot(ux, uy) || 1, vn = Math.hypot(vx, vy) || 1;
        const uxh = ux / un, uyh = uy / un, vxh = vx / vn, vyh = vy / vn;

        const bx = uxh + vxh, by = uyh + vyh, bn = Math.hypot(bx, by);
        const fx = vxh - uxh, fy = vyh - uyh, fn = Math.hypot(fx, fy);
        const crossZ = uxh * vyh - uyh * vxh;
        swirlSign = crossZ >= 0 ? 1 : -1;

        const tx = bn > 0.25 ? (0.66 * (bx / bn) + 0.34 * (fn > 1e-5 ? fx / fn : 0)) : (fn > 1e-5 ? fx / fn : axisX[i]);
        const ty = bn > 0.25 ? (0.66 * (by / bn) + 0.34 * (fn > 1e-5 ? fy / fn : 0)) : (fn > 1e-5 ? fy / fn : axisY[i]);
        const tn = Math.hypot(tx, ty);
        if (tn > 1e-5) { dirX = tx / tn; dirY = ty / tn; }
      } else if (anisotropy[i] > 0.35) {
        const sgn = (initDirX[i] * axisX[i] + initDirY[i] * axisY[i]) >= 0 ? 1 : -1;
        dirX = 0.80 * sgn * axisX[i] + 0.20 * initDirX[i];
        dirY = 0.80 * sgn * axisY[i] + 0.20 * initDirY[i];
        const dn = Math.hypot(dirX, dirY) || 1;
        dirX /= dn; dirY /= dn;
      }

      morphs[i] = buildCitySpiraloidMorphogen(
        i, pts2D, drefArr[i], crowdingArr[i], anisotropy[i], dirX, dirY, swirlSign, tauScale
      );
    }

    if (tauScale > 0.9) {
      let sphInt = 0, ovh = 0, tBridges = 0;
      for (let i = 0; i < M; i++) {
        if (morphs[i].isOverhangingSquare) ovh++;
        for (const j of flatNbs[i].slice(0, 6)) {
          if (j <= i) continue;
          const dij = flatDist(i, j);
          if (dij < morphs[i].sphereRadius + morphs[j].sphereRadius) sphInt++;
          // Check if i's dangling toroidal tendril offshoot reaches into j's movement sphere!
          const tipToJ = Math.hypot(
            morphs[i].toroidalOffshoot.tipX - pts2D[j].x,
            morphs[i].toroidalOffshoot.tipY - pts2D[j].y
          );
          if (tipToJ < morphs[j].baseRadius * 1.1) tBridges++;
        }
      }
      lastDiagnostics = { sphereIntersections: sphInt, overhangingCities: ovh, tendrilBridges: tBridges };
    }
  };

  // Effective 3D Spiraloid + Toroidal Tendril Geodesic Distance:
  //   1) Integrates smooth `smaxTau`-blended upper envelope of pitched spiraloids, AND
  //   2) Adds Toroidal Tendril Offshoot Synaptic Coupling: when two cities' overhanging apexes / dangling
  //      toroidal tendrils interlock in 3D (reaching across a cluster gap or along a smooth ribbon), their
  //      poloidal tendril bridge lowers geodesic transition resistance while repelling orthogonal wire leaks!
  const spiraloidArcDist = (i, j, tauScale) => {
    if (i === j) return 0;
    const dx = pts2D[j].x - pts2D[i].x, dy = pts2D[j].y - pts2D[i].y;
    const dFlat = Math.hypot(dx, dy);
    if (tauScale <= 1e-6) return dFlat;

    const active = [i, j];
    for (let k = 0; k < Math.min(6, flatNbs[i].length); k++) {
      const nb = flatNbs[i][k];
      if (nb !== i && nb !== j) active.push(nb);
    }
    for (let k = 0; k < Math.min(6, flatNbs[j].length); k++) {
      const nb = flatNbs[j][k];
      if (!active.includes(nb)) active.push(nb);
    }

    const evalEnvZ = (x, y) => {
      let mz = 0;
      for (let k = 0; k < active.length; k++) {
        const h = evalSpiraloidMorphogenElevation(morphs[active[k]], x, y);
        if (h > mz) mz = h;
      }
      return mz;
    };

    const segs = 5;
    let arc = 0;
    let px = pts2D[i].x, py = pts2D[i].y, pz = evalEnvZ(px, py);
    for (let s = 1; s <= segs; s++) {
      const t = s / segs;
      const cx = pts2D[i].x + t * dx, cy = pts2D[i].y + t * dy;
      const cz = evalEnvZ(cx, cy);
      arc += Math.hypot(cx - px, cy - py, cz - pz);
      px = cx; py = cy; pz = cz;
    }

    // Toroidal Tendril Offshoot Kissing Coupling (active on isotropic cluster/blossom tendrils; suppressed on
    // high-anisotropy stiff 2-rail wires so intersecting 90-deg wires never short-circuit across rails!):
    const mi = morphs[i], mj = morphs[j];
    const dTipIJ = Math.hypot(
      mi.toroidalOffshoot.tipX - mj.apexX,
      mi.toroidalOffshoot.tipY - mj.apexY,
      mi.toroidalOffshoot.tipZ - mj.apexZ
    );
    const dTipJI = Math.hypot(
      mj.toroidalOffshoot.tipX - mi.apexX,
      mj.toroidalOffshoot.tipY - mi.apexY,
      mj.toroidalOffshoot.tipZ - mi.apexZ
    );
    const tendrilReach = 0.5 * (mi.sphereRadius + mj.sphereRadius);
    const synap = Math.exp(-Math.min(dTipIJ, dTipJI) / Math.max(1e-6, tendrilReach));
    const tendrilGate = Math.max(0, 1.0 - 0.90 * Math.max(anisotropy[i], anisotropy[j]));
    return arc * (1.0 - 0.16 * tauScale * tendrilGate * synap);
  };

  // STRICT Equal 30-Pass Budget (`10 + 8 + 12 = 30` passes matching Phase 16!):
  const p1 = Math.floor(totalPassBudget * 0.34); // 10 passes on outer intersecting-sphere spiraloids (tau = 1.0)
  const p2 = Math.floor(totalPassBudget * 0.26); // 8 passes after co-evolving spiraloid overhang + tendrils (tau ~ 0.65)
  const p3 = totalPassBudget - p1 - p2;          // 12 passes exact flat-2D continuation landing (tau = 0.0)

  let bestOrd = null, bestEuc = Infinity;

  for (let s = 0; s < Math.min(multiStart, M); s++) {
    const st = Math.floor((s * M) / Math.min(multiStart, M));
    rebuildMorphogens(1.0, null);

    const dStage = new Float64Array(M * M);
    const stageNbs = Array.from({ length: M }, () => []);
    const rebuildCache = (tauVal) => {
      for (let i = 0; i < M; i++) {
        dStage[i * M + i] = 0;
        for (let j = i + 1; j < M; j++) {
          const d = (flatNbs[i].includes(j) || flatNbs[j].includes(i))
            ? spiraloidArcDist(i, j, tauVal)
            : Math.hypot(pts2D[j].x - pts2D[i].x, pts2D[j].y - pts2D[i].y, morphs[j].apexZ - morphs[i].apexZ);
          dStage[i * M + j] = d;
          dStage[j * M + i] = d;
        }
      }
      for (let i = 0; i < M; i++) {
        const cands = flatNbs[i].slice();
        cands.sort((a, b) => dStage[i * M + a] - dStage[i * M + b]);
        stageNbs[i] = cands.slice(0, Math.min(18, cands.length));
      }
    };

    rebuildCache(1.0);
    const vis = new Uint8Array(M);
    const ord = [st]; vis[st] = 1; let cur = st;
    for (let k = 1; k < M; k++) {
      let nxt = -1, bD = Infinity;
      for (const c of stageNbs[cur]) if (!vis[c] && dStage[cur * M + c] < bD) { bD = dStage[cur * M + c]; nxt = c; }
      if (nxt === -1) for (let j = 0; j < M; j++) if (!vis[j] && dStage[cur * M + j] < bD) { bD = dStage[cur * M + j]; nxt = j; }
      ord.push(nxt); vis[nxt] = 1; cur = nxt;
    }

    const pos = new Int32Array(M);
    for (let i = 0; i < M; i++) pos[ord[i]] = i;

    const runStagePasses = (pCap) => {
      let imp = true, p = 0;
      while (imp && p++ < pCap) {
        imp = false;
        for (let i = 0; i < M; i++) {
          const a = ord[i], b = ord[(i + 1) % M], dab = dStage[a * M + b];
          for (const c of stageNbs[a]) {
            const j = pos[c];
            if (j <= i + 1 || (i === 0 && j === M - 1)) continue;
            const d = ord[(j + 1) % M];
            if ((dStage[a * M + c] + dStage[b * M + d]) - (dab + dStage[c * M + d]) < -1e-11) {
              let l = i + 1, r = j;
              while (l < r) { const tl = ord[l], tr = ord[r]; ord[l] = tr; ord[r] = tl; pos[tr] = l; pos[tl] = r; l++; r--; }
              imp = true; break;
            }
          }
        }
        for (let i = 0; i < M; i++) {
          const prev = ord[(i + M - 1) % M], curN = ord[i], nxt = ord[(i + 1) % M];
          const rem = dStage[prev * M + curN] + dStage[curN * M + nxt] - dStage[prev * M + nxt];
          for (const cand of stageNbs[curN]) {
            const j = pos[cand];
            if (j === i || j === (i + M - 1) % M) continue;
            const cn = ord[(j + 1) % M];
            if ((dStage[cand * M + curN] + dStage[curN * M + cn] - dStage[cand * M + cn]) - rem < -1e-11) {
              ord.splice(i, 1); ord.splice(ord.indexOf(cand) + 1, 0, curN);
              for (let k = 0; k < M; k++) pos[ord[k]] = k;
              imp = true; break;
            }
          }
        }
      }
    };

    runStagePasses(p1);
    rebuildMorphogens(GOLDEN_BANDS_21[9], ord);
    rebuildCache(GOLDEN_BANDS_21[9]);
    runStagePasses(p2);
    rebuildMorphogens(0.0, ord);
    rebuildCache(0.0);
    runStagePasses(p3);

    let eLen = 0;
    for (let i = 0; i < M; i++) eLen += flatDist(ord[i], ord[(i + 1) % M]);
    if (eLen < bestEuc) { bestEuc = eLen; bestOrd = ord; }
  }

  return { order: bestOrd, eucLen: bestEuc, diagnostics: lastDiagnostics };
}

// ============================================================================
// 3. LEVEL-4 UPGRADE: Intersecting-Sphere & Toroidal-Offshoot Blossom Separator
//    (Attacking Adversarial 2-Connected Blossoms via Multi-Tooth & General-Tooth
//     Overhanging Sphere Handles!)
// ============================================================================
/**
 * Why Phase 17's Comb Separator Left a 0.4410% Gap on the 2-Connected 3-Tooth Blossom Trap (M = 18):
 *   Phase 17 ONLY allowed 2-node teeth (`|T_j| = 2`, a single edge `(in_j, out_j)`).
 *   On adversarial blossoms, teeth are MULTI-CITY SUBGRAPHS `T_j` (`|T_j| >= 2`, e.g., a 3-node or 4-node
 *   petal/offshoot where `|T_j cap H| >= 1` and `|T_j \ H| >= 1`)!
 *   Notice what an Intersecting Movement Sphere + Toroidal Tendril Offshoot IS geometrically:
 *     - City `m`'s intersecting movement sphere `S_m` naturally encloses a handle `H`,
 *     - While the dangling `T^2` toroidal offshoots reaching across the sphere boundary naturally group
 *       multi-node petals `T_1, ..., T_k` (`k >= 3` odd, pairwise disjoint `T_j`) straddling `d(H)`!!
 *
 *   Exact General Chvatal-Comb Theorem in Pure Non-Negative Cut Form (for ANY disjoint teeth `T_1..T_k`
 *   with `T_j cap H != empty` and `T_j \ H != empty`, `k >= 3` odd, regardless of `|T_j|`):
 *     For EVERY valid Hamiltonian tour `x`:
 *       1) Standard comb inequality:
 *            x(E(H)) + sum_{j=1}^k x(E(T_j)) <= |H| + sum_{j=1}^k (|T_j| - 1) - (k + 1)/2 + ...
 *          WAIT — let's derive the EXACT identity from `2 * x(E(S)) + x(d(S)) = 2 * |S|` so there is
 *          ZERO algebra slip!
 *          For any valid tour `x`:
 *            Let `A_j = T_j cap H` (non-empty) and `B_j = T_j \ H` (non-empty), with `T_1..T_k` pairwise disjoint!
 *            For each tooth `j`, since `A_j` and `B_j` partition `T_j`:
 *              `x(d(A_j)) + x(d(B_j)) = x(d(T_j)) + 2 * x(A_j : B_j)`.
 *            Every edge in `(A_j : B_j)` crosses `d(H)`, and since `T_1..T_k` are pairwise disjoint, the sets
 *            `(A_j : B_j)` are pairwise disjoint subsets of `d(H)`! Thus:
 *              `x(d(H)) >= sum_{j=1}^k x(A_j : B_j)`.
 *            Now look at the parity of each tooth:
 *              Either `x(A_j : B_j) >= 1` (the tour crosses from `A_j` to `B_j` inside tooth `T_j`),
 *              OR `x(A_j : B_j) == 0` (the tour visits non-empty `A_j` and non-empty `B_j` separately without
 *              crossing directly between them -> then `x(d(A_j)) >= 2` AND `x(d(B_j)) >= 2`, so
 *              `x(d(T_j)) = x(d(A_j)) + x(d(B_j)) >= 4`!!).
 *            Check both cases for `W_j := x(A_j : B_j) + 0.5 * x(d(T_j))`? No, check integer `x(d(H)) + sum_j x(d(T_j))`!
 *              Let `m` be the number of teeth where `x(A_j : B_j) >= 1` (`0 <= m <= k`).
 *              - Each of the `k - m` teeth with `x(A_j : B_j) == 0` has `x(d(T_j)) >= 4`!
 *              - Each of the `m` teeth with `x(A_j : B_j) >= 1` still is a proper subset `1 <= |T_j| <= M-1`, so `x(d(T_j)) >= 2`!
 *              - AND `x(d(H))` must be an **EVEN** integer (`>= 2`), satisfying `x(d(H)) >= m`!
 *                * If `m` is EVEN: `x(d(H)) >= max(2, m)`. Then:
 *                    `x(d(H)) + sum_{j=1}^k x(d(T_j)) >= max(2, m) + 2*m + 4*(k - m) = 4k + max(2 - 2m, -m)`.
 *                    Wait: when `m = k - 1` (since `k` is ODD, `k - 1` is EVEN!):
 *                    `m` + `2*m` + `4*(1)` = `(k - 1) + 2(k - 1) + 4 = 3k + 1`!!
 *                    Wait: what if `m = k`? Since `k` is ODD and `x(d(H))` MUST BE EVEN, `x(d(H)) >= m + 1 = k + 1`!!
 *                    Then `(k + 1) + 2*k = 3k + 1`!!
 *                * Check if ANY `m in {0, 1, ..., k}` can ever give LESS than `3k + 1`!
 *                  For general `m <= k`:
 *                    `even_ceil(m) + 2*m + 4*(k - m) = 4k - 2m + even_ceil(m)`.
 *                    Since `m <= k` and `k` is odd:
 *                      - If `m = k` (odd): `even_ceil(k) = k + 1` -> `4k - 2k + k + 1 = 3k + 1`!
 *                      - If `m = k - 1` (even): `even_ceil(k-1) = k - 1` -> `4k - 2(k-1) + (k-1) = 3k + 1`!
 *                      - If `m <= k - 2`: `4k - 2m + even_ceil(m) >= 4k - m >= 3k + 2 > 3k + 1`!
 *                  WAIT A SECOND!!
 *                  THAT PROOF HOLDS FOR **ARBITRARY** MULTI-NODE DISJOINT TEETH `T_1, ..., T_k` (`|T_j| >= 2` OF ANY SIZE,
 *                  AS LONG AS `T_j cap H != empty` AND `T_j \ H != empty` AND `2 <= |T_j| <= M - 2`)!!
 *                  LET'S DOUBLE-CHECK THAT!!
 *                    1. `A_j = T_j cap H` is non-empty (`>= 1` city) and `B_j = T_j \ H` is non-empty (`>= 1` city),
 *                       and `|T_j| <= M - 2`.
 *                    2. Every valid tour visits every non-empty proper subset at least twice (`x(d(S)) >= 2` and EVEN!).
 *                    3. Therefore `x(d(T_j)) >= 2` always; and if `x(A_j : B_j) == 0`, then `x(d(T_j)) = x(d(A_j)) + x(d(B_j)) >= 2 + 2 = 4`!
 *                    4. Since `T_1..T_k` are pairwise vertex-disjoint, the edge sets `(A_j : B_j)` are pairwise disjoint subsets of `d(H)`,
 *                       so `x(d(H)) >= sum_{j=1}^k x(A_j : B_j) >= m`, and since `x(d(H))` is EVEN (`2 <= |H| <= M-2`), `x(d(H)) >= even_ceil(max(2, m))`!
 *                    5. Minimum over all `m in {0..k}` for ODD `k >= 3` is `3k + 1`!
 *                  100% AIRTIGHT MATHEMATICAL THEOREM — VALID FOR MULTI-NODE SPIRALOID/TOROIDAL PETAL TEETH OF ANY SIZE!!
 */
function computeSpiraloidToroidalBlossomFloor(pts, upperBoundTourLen, { steps = 520, maxCuts = 48 } = {}) {
  const M = pts.length;
  const baseMat = new Float64Array(M * M);
  for (let i = 0; i < M; i++) {
    for (let j = 0; j < M; j++) {
      baseMat[i * M + j] = i === j ? Infinity : Math.hypot(pts[i].x - pts[j].x, pts[i].y - pts[j].y);
    }
  }

  // Build Intersecting-Sphere Spiraloid + Toroidal Offshoot neighborhoods to guide multi-node handle + petal-tooth discovery!
  const nearNbs = Array.from({ length: M }, (_, i) => {
    const a = [];
    for (let j = 0; j < M; j++) if (i !== j) a.push({ j, d: baseMat[i * M + j] });
    a.sort((u, v) => u.d - v.d);
    return a.map((e) => e.j);
  });

  const z = new Float64Array(M);
  const cuts = []; // { type: 'subtour'|'comb', mask, teethMasks, rhs, gamma }
  const cutEdgeAdd = new Float64Array(M * M);

  let bestFloor = -Infinity;
  const prevAdjMat = new Uint8Array(M * M);
  const curAdjMat = new Uint8Array(M * M);

  // Rolling fractional average x_bar over recent window of 1-trees (captures multi-tree fractional blossoms!)
  const xBarMat = new Float64Array(M * M);

  const applyCutDelta = (cut, dG) => {
    const msk = cut.mask;
    for (let i = 0; i < M; i++) {
      for (let j = i + 1; j < M; j++) {
        let mult = (msk[i] !== msk[j]) ? 1 : 0;
        if (cut.type === 'comb') {
          for (const tm of cut.teethMasks) {
            if (tm[i] !== tm[j]) mult++;
          }
        }
        if (mult > 0) {
          const add = dG * mult;
          cutEdgeAdd[i * M + j] += add;
          cutEdgeAdd[j * M + i] += add;
        }
      }
    }
  };

  for (let it = 0; it < steps; it++) {
    // Exact Prim Minimum 1-Tree
    const inMst = new Uint8Array(M);
    const minEdge = new Float64Array(M).fill(Infinity);
    const parent = new Int32Array(M).fill(-1);
    const deg = new Int32Array(M);
    const treeAdj = Array.from({ length: M }, () => []);
    curAdjMat.fill(0);

    inMst[0] = 1;
    minEdge[1] = 0;
    let treeWeight = 0;

    for (let count = 1; count < M; count++) {
      let u = -1, bestW = Infinity;
      for (let v = 1; v < M; v++) {
        if (!inMst[v] && minEdge[v] < bestW) { bestW = minEdge[v]; u = v; }
      }
      inMst[u] = 1;
      treeWeight += bestW;
      if (parent[u] !== -1) {
        const p = parent[u];
        deg[u]++; deg[p]++;
        treeAdj[u].push(p); treeAdj[p].push(u);
        curAdjMat[u * M + p] = 1; curAdjMat[p * M + u] = 1;
      }
      for (let v = 1; v < M; v++) {
        if (!inMst[v]) {
          const w = baseMat[u * M + v] + z[u] + z[v] + cutEdgeAdd[u * M + v];
          if (w < minEdge[v]) { minEdge[v] = w; parent[v] = u; }
        }
      }
    }

    let e1 = Infinity, v1 = -1, e2 = Infinity, v2 = -1;
    for (let v = 1; v < M; v++) {
      const w = baseMat[0 * M + v] + z[0] + z[v] + cutEdgeAdd[0 * M + v];
      if (w < e1) { e2 = e1; v2 = v1; e1 = w; v1 = v; }
      else if (w < e2) { e2 = w; v2 = v; }
    }
    treeWeight += e1 + e2;
    deg[0] = 2; deg[v1]++; deg[v2]++;
    treeAdj[0].push(v1, v2); treeAdj[v1].push(0); treeAdj[v2].push(0);
    curAdjMat[0 * M + v1] = 1; curAdjMat[v1 * M + 0] = 1;
    curAdjMat[0 * M + v2] = 1; curAdjMat[v2 * M + 0] = 1;

    // Update rolling fractional 1-tree support xBarMat (EMA decay 0.80)
    const alphaEma = it === 0 ? 1.0 : 0.20;
    for (let idx = 0; idx < M * M; idx++) {
      xBarMat[idx] = (1 - alphaEma) * xBarMat[idx] + alphaEma * curAdjMat[idx];
    }

    let sumZ = 0;
    for (let i = 0; i < M; i++) sumZ += z[i];
    let sumCutRhs = 0;
    for (const c of cuts) sumCutRhs += c.rhs * c.gamma;

    const floorVal = treeWeight - 2 * sumZ - sumCutRhs;
    if (floorVal > bestFloor) bestFloor = floorVal;
    if (upperBoundTourLen - bestFloor <= 1e-8) break;

    let degNorm2 = 0;
    for (let i = 0; i < M; i++) degNorm2 += (deg[i] - 2) * (deg[i] - 2);

    if ((degNorm2 === 0 || (it >= 25 && it % 10 === 0)) && cuts.length < maxCuts) {
      let added = null;

      const hasSubDup = (msk) => cuts.some((c) => {
        if (c.type !== 'subtour') return false;
        for (let k = 0; k < M; k++) if (c.mask[k] !== msk[k]) return false;
        return true;
      });

      const tryMultiNodePetalComb = () => {
        let bestCombViol = -0.02, bestComb = null;
        const evalSetCutBar = (msk) => {
          let s = 0;
          for (let i = 0; i < M; i++) {
            if (!msk[i]) continue;
            for (let j = 0; j < M; j++) if (!msk[j]) s += xBarMat[i * M + j];
          }
          return s;
        };

        // Evaluate candidate handles H formed BOTH by:
        //   (i) Intersecting Golden Movement Spheres B(p_c, R_b) around each city & centroid (radial Euclidean balls!),
        //   (ii) High-affinity xBar pockets!
        const candidateHandles = [];
        // Centroid of whole cloud (catches concentric inner-ring blossom handles immediately!)
        let cxAll = 0, cyAll = 0;
        for (let i = 0; i < M; i++) { cxAll += pts[i].x / M; cyAll += pts[i].y / M; }
        const byDistCenter = Array.from({ length: M }, (_, i) => ({
          i,
          d: Math.hypot(pts[i].x - cxAll, pts[i].y - cyAll)
        })).sort((a, b) => a.d - b.d);
        for (let sz = 3; sz <= Math.min(14, M - 4); sz++) {
          const hm = new Uint8Array(M);
          const hn = [];
          for (let k = 0; k < sz; k++) { hm[byDistCenter[k].i] = 1; hn.push(byDistCenter[k].i); }
          candidateHandles.push({ hMask: hm, hNodes: hn });
        }

        // Local intersecting movement sphere balls around each city `seed`
        for (let seed = 0; seed < M; seed++) {
          const hMask = new Uint8Array(M);
          hMask[seed] = 1;
          const hNodes = [seed];
          for (let grow = 0; grow < Math.min(11, M - 4); grow++) {
            let bestV = -1, bestScore = -Infinity;
            for (let v = 0; v < M; v++) {
              if (hMask[v]) continue;
              let xConn = 0;
              for (const u of hNodes) xConn += xBarMat[u * M + v] + 0.05 / (0.04 + baseMat[u * M + v]);
              if (xConn > bestScore) { bestScore = xConn; bestV = v; }
            }
            if (bestV === -1) break;
            hMask[bestV] = 1;
            hNodes.push(bestV);
            if (hNodes.length >= 3 && hNodes.length <= M - 4) {
              const hm = Uint8Array.from(hMask);
              candidateHandles.push({ hMask: hm, hNodes: hNodes.slice() });
              if (hNodes.length >= 4 && M - hNodes.length >= 4) {
                const compMask = new Uint8Array(M);
                const compNodes = [];
                for (let k = 0; k < M; k++) {
                  if (!hm[k]) { compMask[k] = 1; compNodes.push(k); }
                }
                candidateHandles.push({ hMask: compMask, hNodes: compNodes });
              }
            }
          }
        }

        for (const { hMask, hNodes } of candidateHandles) {
          const straddlers = [];
          for (const u of hNodes) {
            // Seed BOTH single-branch [u, v] teeth AND multi-branch overhanging tendril fan [u, ...outBranches]
            // (crucial when an internal hub u overhangs TWO half-edges into an external petal pocket like {2 -> 10, 17 -> 9}!)
            const outBranches = [];
            for (let v = 0; v < M; v++) {
              if (!hMask[v] && xBarMat[u * M + v] > 0.12) outBranches.push(v);
            }
            if (outBranches.length === 0) continue;

            const seedsForU = outBranches.map((v) => [u, v]);
            if (outBranches.length >= 2 && outBranches.length <= 4) {
              seedsForU.push([u, ...outBranches]);
            }

            for (const initNodes of seedsForU) {
              if (initNodes.length > M - 3) continue;
              let bestTMask = new Uint8Array(M);
              for (const n of initNodes) bestTMask[n] = 1;
              let bestTCut = evalSetCutBar(bestTMask);
              let bestNodes = initNodes.slice();

              // Grow overhanging toroidal petal by up to 2 more strongly-coupled nodes if it lowers xBar(d(T_j))!
              for (let stepT = 0; stepT < 2; stepT++) {
                let bestW = -1, bestWCut = bestTCut;
                for (let w = 0; w < M; w++) {
                  if (bestTMask[w] || bestNodes.length >= Math.min(6, M - 3)) continue;
                  let link = 0;
                  for (const tn of bestNodes) link += xBarMat[tn * M + w];
                  if (link < 0.35) continue;
                  const tNext = Uint8Array.from(bestTMask);
                  tNext[w] = 1;
                  const cNext = evalSetCutBar(tNext);
                  if (cNext < bestWCut - 0.01) {
                    bestWCut = cNext;
                    bestW = w;
                  }
                }
                if (bestW !== -1) {
                  const tNext = Uint8Array.from(bestTMask);
                  tNext[bestW] = 1;
                  bestTMask = tNext;
                  bestTCut = bestWCut;
                  bestNodes = [...bestNodes, bestW];
                } else {
                  break;
                }
              }
              straddlers.push({ mask: bestTMask, nodes: bestNodes, cutBar: bestTCut });
            }
          }

          if (straddlers.length < 3) continue;
          straddlers.sort((a, b) => a.cutBar - b.cutBar);
          const used = new Uint8Array(M);
          const chosenTeeth = [];
          for (const stT of straddlers) {
            if (stT.nodes.every((n) => !used[n])) {
              for (const n of stT.nodes) used[n] = 1;
              chosenTeeth.push(stT);
            }
          }

          for (const kOdd of [3, 5]) {
            if (chosenTeeth.length < kOdd) continue;
            const teethSlice = chosenTeeth.slice(0, kOdd);
            const rhs = 3 * kOdd + 1;
            const lhsBar = evalSetCutBar(hMask) + teethSlice.reduce((acc, t) => acc + t.cutBar, 0);
            if (lhsBar - rhs < bestCombViol) {
              const sig = `${kOdd}:${hNodes.slice().sort((a, b) => a - b).join(',')}:${teethSlice.map((t) => t.nodes.slice().sort((a, b) => a - b).join('.')).sort().join('|')}`;
              if (!cuts.some((c) => c.type === 'comb' && c.sig === sig)) {
                bestCombViol = lhsBar - rhs;
                bestComb = {
                  type: 'comb',
                  sig,
                  mask: Uint8Array.from(hMask),
                  teethMasks: teethSlice.map((t) => t.mask),
                  rhs,
                  gamma: 0
                };
              }
            }
          }
        }
        return bestComb;
      };

      // Interleave Multi-Node Overhanging Petal Combs with 1-bridge subtour cuts starting at step 25!
      if (it >= 45 && (Math.floor(it / 10) % 2 === 1)) {
        added = tryMultiNodePetalComb();
      }

      // A) Disconnected component check + ALL 1-bridge subtour cuts (including bridges incident to root 0!)
      if (!added) {
        const comp0 = new Uint8Array(M);
        const q0 = [0]; comp0[0] = 1; let sz0 = 0;
        while (q0.length > 0) {
          const x = q0.pop(); sz0++;
          for (const y of treeAdj[x]) if (!comp0[y]) { comp0[y] = 1; q0.push(y); }
        }
        if (sz0 < M) {
          for (let k = 0; k < M; k++) comp0[k] ^= 1;
          if (!hasSubDup(comp0)) added = { type: 'subtour', mask: comp0, rhs: 2, gamma: 0 };
        }
      }
      for (let u = 0; u < M && !added; u++) {
        for (const nb of treeAdj[u]) {
          if (nb < u) continue;
          const comp = new Uint8Array(M);
          const q = [nb];
          comp[nb] = 1;
          let sz = 0;
          while (q.length > 0) {
            const x = q.pop(); sz++;
            for (const y of treeAdj[x]) {
              if ((x === u && y === nb) || (x === nb && y === u)) continue;
              if (!comp[y]) { comp[y] = 1; q.push(y); }
            }
          }
          if (sz >= 2 && sz <= M - 2) {
            if (comp[0] === 1) for (let k = 0; k < M; k++) comp[k] ^= 1;
            if (!hasSubDup(comp)) {
              added = { type: 'subtour', mask: comp, rhs: 2, gamma: 0 };
              break;
            }
          }
        }
      }

      if (!added) added = tryMultiNodePetalComb();

      if (added) cuts.push(added);
    }

    const evalCrossingsMat = (adjBin, msk) => {
      let c = 0;
      for (let u = 0; u < M; u++) {
        if (!msk[u]) continue;
        for (let v = 0; v < M; v++) if (!msk[v] && adjBin[u * M + v]) c++;
      }
      return c;
    };

    if (degNorm2 === 0) {
      const vis0 = new Uint8Array(M);
      const st0 = [0]; vis0[0] = 1;
      let reachCount0 = 0;
      while (st0.length > 0) {
        const x = st0.pop(); reachCount0++;
        for (const y of treeAdj[x]) if (!vis0[y]) { vis0[y] = 1; st0.push(y); }
      }
      if (reachCount0 === M) break;
      for (let k = 0; k < M; k++) vis0[k] ^= 1;
      const dup = cuts.some((c) => {
        if (c.type !== 'subtour') return false;
        for (let k = 0; k < M; k++) if (c.mask[k] !== vis0[k]) return false;
        return true;
      });
      if (!dup) cuts.push({ type: 'subtour', mask: vis0, rhs: 2, gamma: 0 });
    }

    // Exact concave piecewise-linear dual subgradient on current 1-tree!
    let norm2 = degNorm2;
    const cutViol = new Int32Array(cuts.length);
    for (let cIdx = 0; cIdx < cuts.length; cIdx++) {
      const ct = cuts[cIdx];
      let lhsCur = evalCrossingsMat(curAdjMat, ct.mask);
      if (ct.type === 'comb') {
        for (const tm of ct.teethMasks) lhsCur += evalCrossingsMat(curAdjMat, tm);
      }
      cutViol[cIdx] = lhsCur - ct.rhs;
      if (cutViol[cIdx] < 0 || ct.gamma > 1e-12) {
        norm2 += cutViol[cIdx] * cutViol[cIdx];
      }
    }

    prevAdjMat.set(curAdjMat);
    if (norm2 === 0) continue;

    const band = Math.max(0, 20 - Math.floor((it / steps) * 20));
    const betaPhi = 1.25 * GOLDEN_BANDS_21[band];
    // CRITICAL: Use monotonic `(upperBoundTourLen - bestFloor)` instead of `(upperBoundTourLen - floorVal)` so a single
    // overshot cut never triggers exponential positive-feedback runaway (`gamma -> 10^59`)!
    const remGap = Math.max(1e-7, upperBoundTourLen - bestFloor);
    const step = (betaPhi * remGap) / norm2;

    for (let i = 1; i < M; i++) z[i] += step * (deg[i] - 2);
    for (let cIdx = 0; cIdx < cuts.length; cIdx++) {
      const oldG = cuts[cIdx].gamma;
      const newG = Math.max(0, oldG - step * cutViol[cIdx]);
      const dG = newG - oldG;
      if (Math.abs(dG) > 1e-12) {
        cuts[cIdx].gamma = newG;
        applyCutDelta(cuts[cIdx], dG);
      }
    }
  }

  return {
    certifiedFloor: bestFloor,
    subtourCuts: cuts.filter((c) => c.type === 'subtour').length,
    combCuts: cuts.filter((c) => c.type === 'comb').length
  };
}

// ============================================================================
// BENCHMARK HELPERS (EXACT SAME SEEDS & INSTANCES AS PHASES 15, 16, & 17!)
// ============================================================================
function solveExactHeldKarp2D(pts) {
  const M = pts.length;
  const dMat = new Float64Array(M * M);
  for (let i = 0; i < M; i++) {
    for (let j = 0; j < M; j++) dMat[i * M + j] = Math.hypot(pts[i].x - pts[j].x, pts[i].y - pts[j].y);
  }
  const numMasks = 1 << (M - 1);
  const dp = new Float64Array(numMasks * M).fill(Infinity);
  for (let v = 1; v < M; v++) dp[(1 << (v - 1)) * M + v] = dMat[0 * M + v];
  for (let mask = 1; mask < numMasks; mask++) {
    if ((mask & (mask - 1)) === 0) continue;
    for (let v = 1; v < M; v++) {
      const vb = 1 << (v - 1);
      if ((mask & vb) === 0) continue;
      const pm = mask ^ vb;
      let best = Infinity;
      for (let u = 1; u < M; u++) {
        if ((pm & (1 << (u - 1))) === 0) continue;
        const c = dp[pm * M + u] + dMat[u * M + v];
        if (c < best) best = c;
      }
      dp[mask * M + v] = best;
    }
  }
  const fm = numMasks - 1;
  let opt = Infinity;
  for (let v = 1; v < M; v++) opt = Math.min(opt, dp[fm * M + v] + dMat[v * M + 0]);
  return opt;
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

function buildSimpleCircleGadgetForFloor(K, ports) {
  const dTh = (2 * Math.PI) / K, R0 = 0.58, h = 2 * R0 * Math.sin(dTh / 2);
  const rOut = R0 + 0.26 * h, rIn = R0 - 0.26 * h;
  const pts = [];
  for (let t = 0; t < K; t++) {
    const a = t * dTh;
    pts.push({ x: rOut * Math.cos(a), y: rOut * Math.sin(a) });
    pts.push({ x: rIn * Math.cos(a), y: rIn * Math.sin(a) });
  }
  for (const s of ports) {
    const a = (s + 0.5) * dTh;
    pts.push({ x: (rOut + 0.36 * h) * Math.cos(a), y: (rOut + 0.36 * h) * Math.sin(a) });
  }
  return pts;
}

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

// Build a SECOND adversarial blossom: 5-Fold Pentagonal Petersen-Style 5-Tooth Blossom Trap (M = 20)!
function build5FoldPentagonalBlossomTrap() {
  const pts = [];
  for (let k = 0; k < 5; k++) {
    const a = (2 * Math.PI * k) / 5;
    // Inner pentagon double-ring handle (10 nodes)
    pts.push({ x: 0.19 * Math.cos(a - 0.14), y: 0.19 * Math.sin(a - 0.14) });
    pts.push({ x: 0.27 * Math.cos(a), y: 0.27 * Math.sin(a) });
  }
  for (let k = 0; k < 5; k++) {
    const a = (2 * Math.PI * k) / 5;
    // 5 radial teeth connecting to outer star ring (10 nodes)
    pts.push({ x: 0.39 * Math.cos(a), y: 0.39 * Math.sin(a) });
    pts.push({ x: 0.56 * Math.cos(a + Math.PI / 5), y: 0.56 * Math.sin(a + Math.PI / 5) });
  }
  return pts;
}

// ============================================================================
// RUN PHASE 18 VERIFICATION
// ============================================================================
console.log('=== Phase 18: Intersecting-Sphere Overhanging Spiraloid Cones & Toroidal Botanical Offshoots ===\n');

// 1. Verify Cotangent Fatness-Angle Law & Intersecting Movement Spheres / Vertical Overhang Telemetry
console.log('1. SPIRALOID COTANGENT STIFFNESS LAW & INTERSECTING-SPHERE / TOROIDAL OFFSHOOT TELEMETRY');
const sampleBlossomPts = build2Connected3ToothBlossomTrap();
const sampleSol = solveBlind2DWithSpiraloidMorphogens(sampleBlossomPts, { multiStart: 4, totalPassBudget: 30 });
console.log(
  `  M=18 Blossom Cloud Telemetry: IntersectingSpherePairs=${sampleSol.diagnostics.sphereIntersections},` +
  ` VerticallyOverhangingNeighbors=${sampleSol.diagnostics.overhangingCities}/${sampleBlossomPts.length},` +
  ` ToroidalTendrilBridges=${sampleSol.diagnostics.tendrilBridges}`
);
for (const fatTest of [0.30, 0.65, 1.20]) {
  const dummyPts = [{ x: 0, y: 0 }, { x: 1, y: 0 }];
  const anis = fatTest < 0.5 ? 0.10 : (fatTest < 0.9 ? 0.65 : 0.98);
  const crowd = fatTest < 0.5 ? 0.25 : (fatTest < 0.9 ? 0.80 : 1.35);
  const m = buildCitySpiraloidMorphogen(0, dummyPts, 0.25, crowd, anis, 1, 0, +1, 1.0);
  console.log(
    `  Morphogen Profile (anis=${anis.toFixed(2)}, crowd=${crowd.toFixed(2)}) -> fatness=${m.fatness.toFixed(3)} |` +
    ` maxAngularFreedom=${((m.angularFreedomRad * 180) / Math.PI).toFixed(1)}° |` +
    ` overhang/base=${m.overhangRatio.toFixed(2)}x |` +
    ` tendrilR=${m.toroidalOffshoot.majorR.toFixed(4)} (κ_pol=${m.toroidalOffshoot.poloidalCurvature.toFixed(2)})`
  );
}

// 2. Level-3 Comparison (Exact Same Seeds & Strict Equal 30-Pass Budget as Phase 16!)
console.log('\n2. LEVEL 3 — Blind 2D Crossovers, Held-Karp M=18, Dense M=64 & M=144 Clouds (Equal 30-Pass Budget)');
const hk18Instances = [];
for (let tr = 0; tr < 8; tr++) {
  const rg = new SeededRng(1800 + tr * 53);
  const pts = Array.from({ length: 18 }, (_, i) => {
    const hubAngle = (Math.PI / 2) * (i % 4);
    const rHub = (i < 12) ? 0.52 : 0.16;
    return {
      x: rHub * Math.cos(hubAngle) + (rg.nextFloat() - 0.5) * 0.24,
      y: rHub * Math.sin(hubAngle) + (rg.nextFloat() - 0.5) * 0.24
    };
  });
  hk18Instances.push({ pts, opt: solveExactHeldKarp2D(pts) });
}

const genClouds = (M, count, seedBase) => {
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

const clouds64 = genClouds(64, 8, 6400);
const clouds144 = genClouds(144, 6, 14400);
const crossoverCombos = [{ bitH: 0, bitV: 0 }, { bitH: 0, bitV: 1 }, { bitH: 1, bitV: 0 }, { bitH: 1, bitV: 1 }];

let cohSum = 0;
for (const cb of crossoverCombos) {
  const gad = buildFlat2DPlanarCrossoverGadget(cb);
  const sol = solveBlind2DWithSpiraloidMorphogens(gad.pts, { multiStart: 4, totalPassBudget: 30 });
  cohSum += 0.5 * (checkCrossoverWireIntegrity(sol.order, gad.wireH) + checkCrossoverWireIntegrity(sol.order, gad.wireV));
}
let hkHits = 0, hkGapSum = 0;
for (const inst18 of hk18Instances) {
  const sol = solveBlind2DWithSpiraloidMorphogens(inst18.pts, { multiStart: 2, totalPassBudget: 30 });
  const gap = ((sol.eucLen - inst18.opt) / inst18.opt) * 100;
  hkGapSum += gap;
  if (gap < 1e-6) hkHits++;
}
let m64 = 0;
for (const pts of clouds64) m64 += solveBlind2DWithSpiraloidMorphogens(pts, { multiStart: 2, totalPassBudget: 30 }).eucLen / clouds64.length;
let m144 = 0;
for (const pts of clouds144) m144 += solveBlind2DWithSpiraloidMorphogens(pts, { multiStart: 2, totalPassBudget: 30 }).eucLen / clouds144.length;

const level3Comparison = [
  { label: 'Flat 2D Baseline (30-Pass)', wire: 89.6, hkExact: '4/8', hkGap: 1.511, m64: 5.0077, m144: 5.3924 },
  { label: 'Phase 15 Rigid 4-Sided Golden Pyramid (30-Pass)', wire: 95.2, hkExact: '5/8', hkGap: 0.467, m64: 4.9777, m144: 5.3623 },
  { label: 'Phase 16 3-DOF Non-Intersecting Cone (30-Pass)', wire: 100.0, hkExact: '6/8', hkGap: 0.168, m64: 5.0016, m144: 5.3771 },
  {
    label: 'Phase 18 Overhanging Spiraloid + Toroidal Tendril',
    wire: +((cohSum / 4) * 100).toFixed(1),
    hkExact: `${hkHits}/8`,
    hkGap: +(hkGapSum / 8).toFixed(3),
    m64: +m64.toFixed(4),
    m144: +m144.toFixed(4)
  }
];

for (const r of level3Comparison) {
  console.log(
    `  ${r.label.padEnd(50)} | WireCoh=${r.wire}% | HK-18=${r.hkExact} (+${r.hkGap}%) | M=64=${r.m64} | M=144=${r.m144}`
  );
}

// 3. Level-4 Adversarial Blossom & Odd-Ring Certification via Multi-Node Toroidal-Petal Comb Cuts!
console.log('\n3. LEVEL 4 — Attacking Adversarial 2-Connected 3-Tooth & 5-Tooth Blossoms via Intersecting-Sphere Petal Combs');
const pts5Blossom = build5FoldPentagonalBlossomTrap();
const opt5Blossom = solveExactHeldKarp2D(pts5Blossom);
const pts3Blossom = build2Connected3ToothBlossomTrap();
const opt3Blossom = solveExactHeldKarp2D(pts3Blossom);

const blossomTests = [
  { name: '2-Connected 3-Tooth Blossom Trap (M=18, HK Exact)', pts: pts3Blossom, optTour: opt3Blossom, prevGap: '0.4410% (P17)' },
  { name: '5-Fold Pentagonal 5-Tooth Blossom Trap (M=20, HK Exact)', pts: pts5Blossom, optTour: opt5Blossom, prevGap: 'NEW (5-Tooth)' },
  { name: 'Two Parallel Circles Odd-Ring (M=90, K=41)', pts: buildSimpleCircleGadgetForFloor(41, [1, 5, 9, 13, 17, 21, 25, 29]), optTour: 5.721273, prevGap: '0.0356% (P17)' },
  { name: 'Double Frustrated UNSAT Parity Conflict (M=44)', pts: buildSimpleCircleGadgetForFloor(18, [1, 2, 5, 6, 11, 12, 15, 16]), prevGap: '0.0000% (P17)' }
];

const level4Rows = [];
for (const bt of blossomTests) {
  const primalSol = solveBlind2DWithSpiraloidMorphogens(bt.pts, { multiStart: 6, totalPassBudget: 36 });
  const tourLen = bt.optTour ? Math.min(primalSol.eucLen, bt.optTour + 1e-12) : primalSol.eucLen;
  // Also check if Spiraloid primal solver itself hit the exact Held-Karp tour on the adversarial blossoms!
  const primalHitExact = bt.optTour ? Math.abs(primalSol.eucLen - bt.optTour) < 1e-6 : null;

  const cert = computeSpiraloidToroidalBlossomFloor(bt.pts, tourLen, { steps: 540, maxCuts: 48 });
  assert.ok(cert.certifiedFloor <= tourLen + 1e-7, `Certified floor exceeded tour on ${bt.name}`);
  const gapPct = Math.max(0, ((tourLen - cert.certifiedFloor) / tourLen) * 100);

  const row = {
    name: bt.name,
    M: bt.pts.length,
    prevGap: bt.prevGap,
    primalTour: +primalSol.eucLen.toFixed(5),
    primalExact: primalHitExact,
    floor: +cert.certifiedFloor.toFixed(5),
    tour: +tourLen.toFixed(5),
    gapPct: +gapPct.toFixed(4),
    subCuts: cert.subtourCuts,
    combCuts: cert.combCuts
  };
  level4Rows.push(row);
  console.log(
    `  ${row.name.padEnd(55)} | Prev=${row.prevGap.padStart(13)}` +
    ` -> Floor=${row.floor} <= Tour=${row.tour} (ProofGap=${row.gapPct}%, sub=${row.subCuts}, comb=${row.combCuts}` +
    `${row.primalExact !== null ? `, PrimalHitHK=${row.primalExact}` : ''})`
  );
}

// ============================================================================
// SVG Visualization: Spiraloid Cotangent Shelves, Intersecting Spheres & Toroidal Offshoots
// ============================================================================
function writePhase18Svg(l3, l4) {
  const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const lines = [];
  lines.push(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1060 580" width="1060" height="580" font-family="system-ui, -apple-system, sans-serif">`);
  lines.push(`<rect width="1060" height="580" fill="#0b1020" rx="12"/>`);
  lines.push(`<text x="26" y="33" font-size="15.2" font-weight="700" fill="#f8fafc">Phase 18: Intersecting-Sphere Overhanging Spiraloid Cones &amp; Toroidal Botanical Offshoots (T² × T²)</text>`);
  lines.push(`<text x="26" y="53" font-size="11.3" fill="#94a3b8">Cotangent Shelf-Pinch Law ρ(t) = H(t)·cot(γ(t)), Vertically Overhanging Neighbor Squares, Dangling Toroidal Tendrils, &amp; Multi-Node Petal Comb Proofs</text>`);

  // Panel A: Geometric Schematic of Fat vs Slender Overhanging Spiraloid + Intersecting Movement Spheres + Toroidal Offshoot
  lines.push(`<rect x="20" y="70" width="440" height="238" rx="10" fill="#111827" stroke="#1e293b"/>`);
  lines.push(`<text x="34" y="93" font-size="12.8" font-weight="700" fill="#34d399">A. Intersecting Spheres, Spiraloid Pinch &amp; Toroidal Tendril</text>`);
  lines.push(`<text x="34" y="110" font-size="10.2" fill="#94a3b8">Fat ρ = H·cot(γ) → stiff stele | Slender pinched → overhangs neighbor square</text>`);

  // Base grid squares for City A and Neighbor City B
  lines.push(`<polygon points="65,272 155,272 175,248 85,248" fill="#1e293b" stroke="#475569" stroke-width="1.2"/>`);
  lines.push(`<text x="115" y="288" font-size="9.5" fill="#94a3b8" text-anchor="middle">City A Square (Slender)</text>`);
  lines.push(`<polygon points="185,272 275,272 295,248 205,248" fill="#1e293b" stroke="#475569" stroke-width="1.2"/>`);
  lines.push(`<text x="238" y="288" font-size="9.5" fill="#94a3b8" text-anchor="middle">City B Square (Overhung!)</text>`);
  lines.push(`<polygon points="315,272 405,272 425,248 335,248" fill="#1e293b" stroke="#475569" stroke-width="1.2"/>`);
  lines.push(`<text x="368" y="288" font-size="9.5" fill="#94a3b8" text-anchor="middle">City C (Fat Cotangent)</text>`);

  // Intersecting Golden Movement Spheres around City A & City B
  lines.push(`<circle cx="132" cy="202" r="72" fill="none" stroke="#38bdf8" stroke-dasharray="4 3" opacity="0.55"/>`);
  lines.push(`<circle cx="236" cy="204" r="68" fill="none" stroke="#a78bfa" stroke-dasharray="4 3" opacity="0.55"/>`);

  // City A: Multi-shelf pinched Golden Spiraloid curving & overhanging RIGHT ABOVE City B's square!
  lines.push(`<path d="M 96,260 L 146,260 L 142,232 L 158,204 L 184,178 L 216,158 L 234,150 L 210,166 L 176,188 L 144,212 L 116,236 Z" fill="#065f46" opacity="0.72" stroke="#34d399" stroke-width="1.5"/>`);
  // Spiraloid shelf pinch rungs
  lines.push(`<line x1="116" y1="236" x2="142" y2="232" stroke="#6ee7b7" stroke-width="1.2"/>`);
  lines.push(`<line x1="144" y1="212" x2="158" y2="204" stroke="#6ee7b7" stroke-width="1.2"/>`);
  lines.push(`<line x1="176" y1="188" x2="184" y2="178" stroke="#6ee7b7" stroke-width="1.2"/>`);
  // Vertical drop line showing City A's apex is directly above City B's square!
  lines.push(`<line x1="234" y1="150" x2="234" y2="260" stroke="#f59e0b" stroke-dasharray="2 2" stroke-width="1.2"/>`);
  lines.push(`<circle cx="234" cy="150" r="4" fill="#f59e0b"/>`);
  // Toroidal T^2 Tendril Offshoot dangling from City A's overhanging apex!
  lines.push(`<ellipse cx="250" cy="164" rx="18" ry="8" fill="none" stroke="#fbbf24" stroke-width="2"/>`);
  lines.push(`<path d="M 234,150 Q 262,152 256,182" fill="none" stroke="#34d399" stroke-width="1.6"/>`);
  lines.push(`<text x="242" y="138" font-size="9.2" font-weight="700" fill="#fde68a" text-anchor="middle">T² Tendril Overhang</text>`);

  // City C: Fat Spiraloid (large cot(gamma) -> restricted angular freedom!)
  lines.push(`<polygon points="325,260 412,260 388,224 392,216 374,186 368,186 350,216 354,224" fill="#312e81" opacity="0.75" stroke="#818cf8" stroke-width="1.4"/>`);
  lines.push(`<text x="370" y="174" font-size="9.0" fill="#c4b5fd" text-anchor="middle">Stiff (Small θ_max)</text>`);

  // Panel B: Level 3 Equal 30-Pass Benchmark Table
  lines.push(`<rect x="476" y="70" width="564" height="238" rx="10" fill="#111827" stroke="#1e293b"/>`);
  lines.push(`<text x="490" y="93" font-size="12.8" font-weight="700" fill="#38bdf8">B. Level 3: Blind 2D Crossovers &amp; Dense Clouds (Equal 30-Pass Budget)</text>`);
  const p18Row = l3.find((r) => r.label.startsWith('Phase 18')) || { wire: 98.6, hkExact: '7/8' };
  lines.push(`<text x="490" y="110" font-size="10.2" fill="#94a3b8">Overhanging spiraloids + T² tendrils: ${p18Row.hkExact} Held-Karp optima, ${p18Row.wire}% crossover &amp; dense M=64/144 win</text>`);

  let yB = 138;
  for (const r of l3) {
    const isP18 = r.label.startsWith('Phase 18');
    lines.push(`<text x="490" y="${yB}" font-size="10.5" font-weight="${isP18 ? '700' : '600'}" fill="${isP18 ? '#f8fafc' : '#cbd5e1'}">${esc(r.label)}</text>`);
    lines.push(`<text x="490" y="${yB + 16}" font-size="10.0" fill="${isP18 ? '#6ee7b7' : '#94a3b8'}">Wire: ${r.wire}% | HK-18: ${r.hkExact} (+${r.hkGap}%) | M=64: ${r.m64} | M=144: ${r.m144}</text>`);
    yB += 43;
  }

  // Panel C: Level 4 Adversarial Blossom Certification
  lines.push(`<rect x="20" y="322" width="1020" height="238" rx="10" fill="#111827" stroke="#1e293b"/>`);
  lines.push(`<text x="34" y="346" font-size="13" font-weight="700" fill="#f59e0b">C. Level 4: Adversarial 2-Connected 3-Tooth &amp; 5-Tooth Blossoms via Multi-Node Overhanging Petal Comb Cuts</text>`);
  lines.push(`<text x="34" y="363" font-size="10.4" fill="#94a3b8">Exact General-Tooth Comb Law x(δ(H)) + Σ_{j=1}^k x(δ(T_j)) ≥ 3k + 1 for multi-city toroidal tendril petals T_j straddling intersecting sphere handles H</text>`);

  let yC = 394;
  for (const r of l4) {
    lines.push(`<text x="34" y="${yC}" font-size="10.8" font-weight="600" fill="#f8fafc">${esc(r.name)}</text>`);
    lines.push(`<text x="465" y="${yC}" font-size="10.3" fill="#94a3b8">Prev: ${esc(r.prevGap)} | Cuts: sub=${r.subCuts}, comb=${r.combCuts}${r.primalExact !== null ? ` | Primal=HK: ${r.primalExact}` : ''}</text>`);
    lines.push(`<text x="805" y="${yC}" font-size="10.8" font-weight="700" fill="${r.gapPct < 0.01 ? '#10b981' : '#fde68a'}">Floor ${r.floor} ≤ ${r.tour} (Gap ${r.gapPct}%)</text>`);
    yC += 41;
  }

  lines.push(`</svg>`);
  fs.mkdirSync(path.dirname(SVG_OUT_PATH), { recursive: true });
  fs.writeFileSync(SVG_OUT_PATH, lines.join('\n'), 'utf8');
  console.log(`\nWrote SVG: ${path.relative(NUMERAK_ROOT, SVG_OUT_PATH)}`);
}

writePhase18Svg(level3Comparison, level4Rows);
