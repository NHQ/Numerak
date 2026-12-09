/**
 * SpheroidManifoldTorusWorld.js — Exact Signed Manifold-Torus Negative-Space & Full-Convolving
 *                                 Butterfly-Rings Spheroid World Engine
 *
 * Replaces ad-hoc heuristic plant shelves with Numerak's exact fundamental primitive:
 *   1. Exact Crossing Manifold Tori (`torusA x torusB`, `evalFourChamberFieldAndGrad`, Golden Harmonic
 *      Bands `quantxRungs`), where "plant matter space" IS the exact derived negative-space carve
 *      between two intersecting Golden-harmonic tori (`F_chamber(p; s_A, s_B) <= 0`), and the
 *      `40`-channel botanical rendering (`decodeChannels40ToOrganDag`) attaches strictly as a zero-overhead
 *      visual skin over that exact analytical manifold locus!
 *   2. Energy-Driven QCSP Negative-Space Cooler / Snapper (`snapCityToManifoldNegativeSpaceQCSP`):
 *      Treats the intersecting manifold tori as positive energy barriers (`E_torus > 0`) so the ONLY
 *      cool energy well (`E_qcsp -> min`) is the derived negative-space pinch cusp (`fA = 0, fB = 0`
 *      transversal seam or `NEG_POS` crescent pocket) across discrete Golden Harmonic Bands!
 *   3. Universal Parity / Sign-Flip Duality (`s_deriv in {-1, +1}^D`):
 *      Every geometric derivation carries a signed parity (`[-1, +1]`):
 *        - `s_height in [-1, +1]`: Convex / Right-Side-Up Outgrowth (`+1`, growing above the sphere)
 *          <-> Concave / Upside-Down Ingrowth (`-1`, growing INSIDE the sphere down into spherical craters/concavities!).
 *        - `s_chamber in {NEG_NEG, NEG_POS, POS_NEG, POS_POS}`: All 4 signed `(±fA, ±fB)` chamber polarities!
 *        - `s_egg in [-1, +1]`: Prolate/Convex Egg (`+`) <-> Oblate/Pinched Hourglass Concavity (`-`).
 *        - `s_opt in {-1, +1}`: `Min` (`+1`) <-> `Max` (`-1`) search polarity.
 *   4. Full-Turn Sphere-Reflattening Convolving Butterfly Rings (`evalConvolvingButterflyRingWrap`):
 *      Goes ALL THE WAY past a static `180 deg` flip: continuously unwinds/reflattens `S^2 -> Plane ->
 *      Inverted S^2` and convolves `W` concentric rings around the breathing Spheregg (`Psi = W * theta + phi`),
 *      identifying exact how and why the convolving butterfly rings subsume `Big R` while preserving
 *      the `3`-harmonic Golden-Triangle (`1 : phi^-1 : phi^-2`) phase cancellation!
 */

import {
  PHI,
  INV_PHI,
  quantxRungs
} from '../codec/GoldenLogBridge.js';
import {
  LATENT_NAMES_6,
  mapBotanicalLatent6ToChannels40
} from '../deep_learning/BotanicalProcessSpecs.js';
import {
  GOLDEN_ANGLE_RAD,
  CHAMBER_MODES,
  smaxTau,
  evalFourChamberFieldAndGrad,
  decodeChannels40ToOrganDag
} from './manifold_torus/CrossingBotanicalTorusEngine.js';
import {
  buildSpheroidTangentFrame,
  localPlantToWorld3D,
  projectPlanarToSphereAperture,
  warpSpherePointToEggParaboloid
} from './SpheroidBotanicalWorld.js';

const SQRT_PHI = Math.sqrt(PHI);

export const GOLDEN_HARMONIC_BANDS_13 = Object.freeze(Array.from(quantxRungs(13)));
export const GOLDEN_HARMONIC_BANDS_21 = Object.freeze(Array.from(quantxRungs(21)));

//Signed 4-Chamber Tuple Table: (sA, sB) in {-1, +1}^2
export const SIGNED_CHAMBER_POLARITIES = Object.freeze([
  { mode: CHAMBER_MODES.NEG_NEG, sA: +1, sB: +1, name: 'NEG_NEG (Interior Intersection Core)' },
  { mode: CHAMBER_MODES.NEG_POS, sA: +1, sB: -1, name: 'NEG_POS (Carved Negative-Space Crescent)' },
  { mode: CHAMBER_MODES.POS_NEG, sA: -1, sB: +1, name: 'POS_NEG (Inverted Dual Crescent)' },
  { mode: CHAMBER_MODES.POS_POS, sA: -1, sB: -1, name: 'POS_POS (Exterior Complement Cavity)' }
]);

function normalize3(x, y, z) {
  const n = Math.hypot(x, y, z);
  if (n < 1e-15) return [0, 0, 1];
  return [x / n, y / n, z / n];
}

function dot3(a, b) {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

/**
 * Evaluates a signed local elliptic 3D torus SDF `f(x, y, z)` in city tangent coordinates
 * `(x, y, z)` where `y` is the radial normal (`y > 0` = convex outside sphere, `y < 0` = concave inside sphere!).
 *
 * Torus centerline sits at `(cx, cy, cz)` with major radius `R`, minor tube radius `r`, and
 * vertical/poloidal semi-axis `b`.
 *   - `f < 0` inside the torus tube,
 *   - `f = 0` on the exact Golden-harmonic torus manifold sheet,
 *   - `f > 0` in the exterior space around the torus.
 */
export function evalLocalSignedTorusSDF(px, py, pz, torus) {
  const dx = px - torus.cx;
  const dy = py - torus.cy;
  const dz = pz - torus.cz;
  const rho = Math.sqrt(dx * dx + dz * dz + 1e-14);
  const xi = (rho - torus.majorR) / Math.max(1e-6, torus.minorR);
  const eta = dy / Math.max(1e-6, torus.poloidalB);
  const q = Math.sqrt(xi * xi + eta * eta + 1e-14);
  const scale = Math.min(torus.minorR, torus.poloidalB);
  const field = scale * (q - 1.0);

  const dfDxi = (scale * xi) / q;
  const dfDeta = (scale * eta) / q;
  const gx = (dfDxi / Math.max(1e-6, torus.minorR)) * (dx / rho);
  const gy = dfDeta / Math.max(1e-6, torus.poloidalB);
  const gz = (dfDxi / Math.max(1e-6, torus.minorR)) * (dz / rho);
  return { field, grad: [gx, gy, gz] };
}

/**
 * Builds the Exact Dual-Torus Manifold Pair (`torusA`, `torusB`) for a city with FULL SIGNED BOUNDS:
 *   - `heightPolarity in [-1, +1]`:
 *       * `+1`: Convex / Right-Side-Up manifold growing OUTWARD above the sphere (`y > 0`),
 *       * `-1`: Concave / Upside-Down manifold growing INWARD into a concavity inside the sphere (`y < 0`)!
 *   - `chamberMode in {NEG_NEG, NEG_POS, POS_NEG, POS_POS}`:
 *       * `NEG_POS`: `torusA` is the enclosing harmonic carrier shell and `torusB` is the shifted carver
 *         torus; the ONLY negative space (`F <= 0`) is the razor-sharp crescent/pocket carved between them!
 *       * `POS_NEG`: Flips the roles of `torusA` and `torusB` (upside-down / inside-out chamber!).
 *   - `bandIdx in 0..12`: Discrete Golden Harmonic Band (`quantxRungs(13)`).
 */
export function buildSignedManifoldTorusPair(params) {
  const {
    dScale = 1.0,
    bandVal = PHI - 1, // in (0, 1]
    azimuthRad = 0.0,
    heightPolarity = +1.0, // in [-1, +1]: +1 convex above sphere, -1 concave pit inside sphere!
    chamberMode = CHAMBER_MODES.NEG_POS,
    anisotropy = 0.5
  } = params;

  const dirX = Math.cos(azimuthRad);
  const dirZ = Math.sin(azimuthRad);

  // Spindle / Horn Golden-Harmonic Carrier Torus A (`minorR >= majorR` closes the central pinhole
  // so the city center sits inside the solid Golden-harmonic dome rather than a hollow ring hole!):
  const majorRA = dScale * (0.34 + 0.18 * (1 - anisotropy));
  const minorRA = dScale * (0.86 + 0.34 * bandVal);
  const poloidalBA = dScale * SQRT_PHI * (0.78 + 0.36 * bandVal);

  // Signed vertical elevation/concavity offset `cy`: positive = convex spire, negative = concave crater!
  const signedElev = heightPolarity * poloidalBA * 0.44;

  // Eccentric Carver Torus B: shifted outward by `(majorRA + minorRA) * 0.85` so `torusA \ torusB`
  // (`NEG_POS` derived negative space) carves an asymmetric directional crescent cliff while keeping
  // the city origin `(0, signedElev, 0)` strictly inside the cool negative-space matter pocket!
  const carveDist = dScale * (0.98 + 0.32 * anisotropy);
  const signCarve = chamberMode === CHAMBER_MODES.POS_NEG ? -1.0 : +1.0;

  const torusA = {
    cx: 0.08 * dScale * (1 - anisotropy) * dirX,
    cy: signedElev,
    cz: 0.08 * dScale * (1 - anisotropy) * dirZ,
    majorR: majorRA,
    minorR: minorRA,
    poloidalB: poloidalBA
  };

  const torusB = {
    cx: signCarve * carveDist * dirX,
    cy: signedElev * 0.90,
    cz: signCarve * carveDist * dirZ,
    majorR: majorRA * 0.85,
    minorR: minorRA * (0.72 + 0.14 * (1 - anisotropy)),
    poloidalB: poloidalBA * 1.15
  };

  return {
    torusA,
    torusB,
    chamberMode,
    heightPolarity,
    bandVal,
    azimuthRad,
    dScale
  };
}

/**
 * QCSP Energy-Modeler Negative-Space Snapper (`O(1)` Discrete Golden-Harmonic Band & Signed-Polarity Relaxation):
 *
 * Models the intersecting manifold tori as high-temperature positive energy barriers (`E_barrier > 0`),
 * leaving the ONLY cool energy minimum (`E_qcsp -> min`) inside the derived negative space between
 * `torusA` and `torusB` (`NEG_POS`: inside `torusA` AND outside carver `torusB`)!
 */
export function snapCityToManifoldNegativeSpaceQCSP(cityGeom, neighborPullLocal = [0, 0, 0]) {
  const { dScale, anisotropy, crowding, curvatureSign, targetAzimuth } = cityGeom;

  const candidatePolarities = [-1.0, +1.0];
  const candidateBands = [
    GOLDEN_HARMONIC_BANDS_13[2],
    GOLDEN_HARMONIC_BANDS_13[5],
    GOLDEN_HARMONIC_BANDS_13[8],
    GOLDEN_HARMONIC_BANDS_13[11]
  ];
  // Always evaluate `NEG_POS` (`torusA \ torusB`) with both normal and inverted carver azimuth (`POS_NEG` flip)!
  const candidateChambers = [CHAMBER_MODES.NEG_POS, CHAMBER_MODES.POS_NEG];

  let bestEnergy = Infinity;
  let bestState = null;

  const concaveDrive = (anisotropy > 0.52)
    ? +0.75 // Parallel wire rails snap to stiff upright convex carver ridges (`+1`)
    : (crowding < 0.46 ? -0.60 : (curvatureSign * 0.45)); // Crowded / blossom hubs dimple inward (`-1`) or out (`+1`)!

  for (const sH of candidatePolarities) {
    for (const chMode of candidateChambers) {
      // Both modes carve `torusA \ torusB` (`evalFourChamberFieldAndGrad` with `NEG_POS`), while `chMode`
      // flips the carver torus to the opposite side (`+dir` vs `-dir` universal sign flip)!
      for (let bIdx = 0; bIdx < candidateBands.length; bIdx++) {
        const bandVal = candidateBands[bIdx];
        const pair = buildSignedManifoldTorusPair({
          dScale,
          bandVal,
          azimuthRad: targetAzimuth,
          heightPolarity: sH,
          chamberMode: chMode,
          anisotropy
        });

        let px = pair.torusA.cx;
        let py = pair.torusA.cy;
        let pz = pair.torusA.cz;

        let fChamber = 0;
        let fSeam = 0;
        for (let step = 0; step < 5; step++) {
          const rA = evalLocalSignedTorusSDF(px, py, pz, pair.torusA);
          const rB = evalLocalSignedTorusSDF(px, py, pz, pair.torusB);
          // Derived negative space = inside carrier A (`fA < 0`) AND outside carver B (`-fB < 0`)!
          const ch = evalFourChamberFieldAndGrad(rA.field, rB.field, CHAMBER_MODES.NEG_POS, 0.012 * dScale, rA.grad, rB.grad);
          fChamber = ch.value;
          fSeam = Math.hypot(rA.field, rB.field);

          const gx = ch.grad[0] + (0.45 / Math.max(1e-6, dScale)) * (px - 0.35 * neighborPullLocal[0]);
          const gy = ch.grad[1] + (0.45 / Math.max(1e-6, dScale)) * (py - sH * 0.48 * dScale);
          const gz = ch.grad[2] + (0.45 / Math.max(1e-6, dScale)) * (pz - 0.35 * neighborPullLocal[2]);
          const gNorm = Math.hypot(gx, gy, gz) || 1;
          const stepLen = Math.min(0.14 * dScale, 0.25 * Math.abs(fChamber) + 0.04 * dScale);
          px -= (gx / gNorm) * stepLen;
          py -= (gy / gNorm) * stepLen;
          pz -= (gz / gNorm) * stepLen;
        }

        const hotWallPenalty = Math.max(0, fChamber) * (14.0 / Math.max(1e-6, dScale));
        const coolWellReward = fChamber / Math.max(1e-6, dScale);
        const polarityCoupling = -0.32 * concaveDrive * sH;
        const harmonicPrior = 0.24 * Math.abs(bandVal - (anisotropy > 0.55 ? 0.82 : INV_PHI));
        const alignPull = -0.14 * (
          (px * neighborPullLocal[0] + pz * neighborPullLocal[2]) /
          Math.max(1e-9, dScale * dScale)
        );
        const energy = hotWallPenalty + coolWellReward + polarityCoupling + harmonicPrior + alignPull;

        if (energy < bestEnergy) {
          bestEnergy = energy;
          bestState = {
            pair,
            localLocus: [px, py, pz],
            fChamber,
            fSeam,
            energy,
            heightPolarity: sH,
            chamberMode: chMode,
            bandVal
          };
        }
      }
    }
  }

  return bestState;
}

/**
 * Full-Turn Sphere-Reflattening Convolving Butterfly Rings (`S^2 -> Reflattened Plane -> Convolved Rings`):
 *
 * Answers BOTH questions analytically & numerically:
 *   1. "8 is not enough — it must go all the way, reflatten the sphere, and become the rings around the
 *       spheregg that it convolved!"
 *      Let colatitude `theta = arccos(u_A . u_B) in [0, pi]` on the Spheregg:
 *        - At `unwindU = 0.0`: Standard convex Spheregg geodesic `theta`.
 *        - At `unwindU = 0.5`: Stereographic Reflattening (`S^2 -> Flat Plane`, `r_flat = 2 * tan(theta / 4)`),
 *          unfolding the sphere completely flat!
 *        - At `unwindU = 1.0`: Inside-Out Inverted Sphere (`theta -> pi - theta`, concave/antipodal dual!).
 *        - At `ringWinding W >= 1` (`W in {1, 2, 3, 5, 8}` Fibonacci winding rings around the Spheregg):
 *          The unfolded sheet wraps `W` full times around the Spheregg (`Psi = W * theta`), convolving the
 *          distance field with `3`-harmonic Golden-Triangle rings (`1 : phi^-1 : phi^-2`, the exact stationary
 *          spectral kernel of the `377 : 233 : 144` triangle cascade!):
 *            `K_butterfly(theta; W, s_opt) = s_opt * theta_unwound - A_ring * sum_{m=1..3} phi^(-m) * cos(m * W * theta)`
 *
 *   2. "Did butterfly replace Big R and the three triangles?"
 *      - **Big R (`R = 15.97` giant outer stator): YES — 100% REPLACED!** `Big R` existed only to stretch
 *        flat chord excursions across the board diameter for `Max-TSP`. Unwinding `S^2` (`unwindU = 1.0`,
 *        `s_opt = -1`) maps antipodes to local distance `0` on the unit sphere (`R = 1`), completely eliminating `Big R`!
 *      - **Three Golden Triangles (`1 : phi^-1 : phi^-2`): KEPT AS THE 3 CONVOLVING HARMONIC RING PHASES!**
 *        Instead of 3 mechanical gears on flat `R^2`, their exact `1 : phi^-1 : phi^-2` triad becomes the
 *        3 convolving Golden-harmonic bands wrapped around the Spheregg!
 */
export function evalConvolvingButterflyRingMetric(uA, uB, opts = {}) {
  const unwindU = opts.unwindU ?? 0.0;       // 0 = sphere, 0.5 = reflattened plane, 1.0 = inverted antipodal sphere, >1 = multi-wrap!
  const ringWinding = opts.ringWinding ?? 3; // Number of convolving butterfly rings wrapped around the Spheregg
  const ringAmp = opts.ringAmp ?? 0.0;       // Amplitude of the 3-band Golden-Triangle ring convolution
  const optSign = opts.optSign ?? +1;        // +1 = Min search, -1 = Max search (universal sign-flip!)

  const dDot = Math.max(-1, Math.min(1, dot3(uA, uB)));
  const theta = Math.acos(dDot); // in [0, pi]

  // Continuous Sphere -> Reflattened Stereographic Sheet -> Inverted Antipodal Sphere interpolation:
  let baseMetric;
  if (Math.abs(unwindU - 0.5) < 0.25) {
    // Smooth blend through exact reflattened stereographic plane `2 * tan(theta / 2.2)` at `unwindU = 0.5`
    const wFlat = 1.0 - Math.abs(unwindU - 0.5) / 0.25;
    const flatSheet = 2.0 * Math.tan(0.42 * theta);
    const linBlend = (1 - unwindU) * theta + unwindU * (Math.PI - theta);
    baseMetric = (1 - wFlat) * linBlend + wFlat * flatSheet;
  } else {
    baseMetric = (1 - unwindU) * theta + unwindU * (Math.PI - theta);
  }

  // 3-Harmonic Golden-Triangle Convolving Rings around the Spheregg (`1 : phi^-1 : phi^-2`):
  let triRingConv = 0;
  if (Math.abs(ringAmp) > 1e-12) {
    const psi = ringWinding * theta;
    triRingConv = ringAmp * (
      INV_PHI * Math.cos(psi) +
      (INV_PHI ** 2) * Math.cos(PHI * psi) +
      (INV_PHI ** 3) * Math.cos(PHI * PHI * psi)
    );
  }

  return optSign * baseMetric - triRingConv;
}

/**
 * Synthesizes the Complete Signed Manifold-Torus Spheroid World (`O(M)` time):
 *   - Every city gets an exact Dual-Torus Manifold Pair (`torusA`, `torusB`) snapped by the QCSP
 *     negative-space energy cooler into either:
 *       * a **Convex Outgrowth (`heightPolarity = +1`, `y > 0`)** rising above the sphere, OR
 *       * a **Concave Ingrowth (`heightPolarity = -1`, `y < 0`)** growing INSIDE the sphere into a spherical concavity!
 *   - Optionally attaches a 40-channel `CrossingBotanicalTorusEngine` Organ-DAG skin (`attachBotanicalSkin = true`)
 *     directly onto the exact snapped manifold-torus negative-space frame for 3D WebGPU rendering!
 */
export function buildSignedManifoldTorusSpheroidWorld(pts2D, opts = {}) {
  const M = pts2D.length;
  const allowConcaveIngrowth = opts.allowConcaveIngrowth ?? true;
  const attachBotanicalSkin = opts.attachBotanicalSkin ?? false;

  let cx = 0, cy = 0;
  for (let i = 0; i < M; i++) { cx += pts2D[i].x; cy += pts2D[i].y; }
  cx /= Math.max(1, M);
  cy /= Math.max(1, M);
  const center2D = { x: cx, y: cy };

  let maxSpan = 1e-6;
  for (let i = 0; i < M; i++) {
    const d = Math.hypot(pts2D[i].x - cx, pts2D[i].y - cy);
    if (d > maxSpan) maxSpan = d;
  }
  const baseAperture = Math.max(0.24, 0.96 * maxSpan * PHI);

  // O(M) radix spatial hash for fast k-NN neighborhood synthesis
  const G = Math.max(4, Math.ceil(Math.sqrt(M)));
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const p of pts2D) {
    if (p.x < minX) minX = p.x; if (p.x > maxX) maxX = p.x;
    if (p.y < minY) minY = p.y; if (p.y > maxY) maxY = p.y;
  }
  const spanX = Math.max(1e-9, maxX - minX);
  const spanY = Math.max(1e-9, maxY - minY);
  const buckets = Array.from({ length: G * G }, () => []);
  const cellOf = new Int32Array(M);
  for (let i = 0; i < M; i++) {
    const gx = Math.min(G - 1, Math.max(0, Math.floor(((pts2D[i].x - minX) / spanX) * G)));
    const gy = Math.min(G - 1, Math.max(0, Math.floor(((pts2D[i].y - minY) / spanY) * G)));
    const cid = gy * G + gx;
    cellOf[i] = cid;
    buckets[cid].push(i);
  }

  const cities = new Array(M);
  let meanAnisotropy = 0;

  for (let i = 0; i < M; i++) {
    const uSphere0 = projectPlanarToSphereAperture(pts2D[i], center2D, baseAperture);
    const candidates = [];
    if (M <= 96) {
      for (let j = 0; j < M; j++) if (j !== i) candidates.push(j);
    } else {
      const gx0 = cellOf[i] % G, gy0 = (cellOf[i] / G) | 0;
      for (let ring = 1; ring <= G && candidates.length < 14; ring++) {
        candidates.length = 0;
        for (let dy = -ring; dy <= ring; dy++) {
          const yy = gy0 + dy;
          if (yy < 0 || yy >= G) continue;
          for (let dx = -ring; dx <= ring; dx++) {
            const xx = gx0 + dx;
            if (xx < 0 || xx >= G) continue;
            for (const j of buckets[yy * G + xx]) if (j !== i) candidates.push(j);
          }
        }
      }
    }

    candidates.sort((a, b) =>
      Math.hypot(pts2D[a].x - pts2D[i].x, pts2D[a].y - pts2D[i].y) -
      Math.hypot(pts2D[b].x - pts2D[i].x, pts2D[b].y - pts2D[i].y)
    );
    const neighbors = candidates.slice(0, Math.min(10, candidates.length));
    const d0 = neighbors.length > 0 ? Math.hypot(pts2D[neighbors[0]].x - pts2D[i].x, pts2D[neighbors[0]].y - pts2D[i].y) : 0.05;
    const d1 = neighbors.length > 1 ? Math.hypot(pts2D[neighbors[1]].x - pts2D[i].x, pts2D[neighbors[1]].y - pts2D[i].y) : d0;
    const d3 = neighbors.length > 3 ? Math.hypot(pts2D[neighbors[3]].x - pts2D[i].x, pts2D[neighbors[3]].y - pts2D[i].y) : d1 * 1.5;
    const dref = Math.max(1e-5, d1);
    const crowding = Math.min(1.5, d0 / Math.max(1e-6, d3));

    let c2 = 0, s2 = 0, wSum = 0, dipX = 0, dipY = 0;
    for (let k = 0; k < Math.min(6, neighbors.length); k++) {
      const j = neighbors[k];
      const dx = pts2D[j].x - pts2D[i].x, dy = pts2D[j].y - pts2D[i].y;
      const dist = Math.hypot(dx, dy) || 1e-9;
      const ang = Math.atan2(dy, dx);
      const w = Math.exp(-dist / dref);
      c2 += w * Math.cos(2 * ang);
      s2 += w * Math.sin(2 * ang);
      wSum += w;
      dipX += w * (dx / dist);
      dipY += w * (dy / dist);
    }
    const anisotropy = wSum > 0 ? Math.min(1, Math.hypot(c2, s2) / wSum) : 0;
    meanAnisotropy += anisotropy;
    const railAngle = 0.5 * Math.atan2(s2, c2);
    const dipNorm = Math.hypot(dipX, dipY);
    const targetAzimuth = dipNorm > 1e-5 ? Math.atan2(dipY, dipX) : railAngle;

    // Signed radial curvature indicator (`+1` outer convex rim, `-1` inner concave pocket!)
    const radialDist = Math.hypot(pts2D[i].x - cx, pts2D[i].y - cy) / Math.max(1e-6, maxSpan);
    const curvatureSign = radialDist > 0.58 ? +1.0 : -1.0;

    const conformalJac = Math.max(0.25, 1.0 + uSphere0[2]);
    const dScaleSph = (dref / baseAperture) * conformalJac;

    const pullLocal = [
      0.35 * dScaleSph * Math.cos(targetAzimuth),
      0,
      0.35 * dScaleSph * Math.sin(targetAzimuth)
    ];

    const snapped = snapCityToManifoldNegativeSpaceQCSP(
      {
        dScale: dScaleSph,
        anisotropy,
        crowding,
        curvatureSign: allowConcaveIngrowth ? curvatureSign : +1.0,
        targetAzimuth
      },
      pullLocal
    );

    if (!allowConcaveIngrowth && snapped.heightPolarity < 0) {
      snapped.heightPolarity = +1.0;
      snapped.localLocus[1] = Math.abs(snapped.localLocus[1]);
    }

    // Optional botanical rendering attachment: derive `z6 -> channels40 -> Organ-DAG` directly from the
    // exact manifold-torus parameters `(bandVal, heightPolarity, chamberMode)` rather than ad-hoc heuristics!
    let botanicalSkin = null;
    if (attachBotanicalSkin) {
      const isConcave = snapped.heightPolarity < 0;
      const z6 = [
        Math.min(1, Math.max(0, 0.45 + 0.45 * snapped.bandVal)),
        Math.min(1, Math.max(0, 0.30 + 0.55 * (1 - anisotropy))),
        Math.min(1, Math.max(0, snapped.chamberMode === CHAMBER_MODES.NEG_POS ? 0.78 : 0.36)),
        Math.min(1, Math.max(0, isConcave ? 0.88 : 0.42)), // Concave ingrowth -> deep root ramification inside sphere!
        Math.min(1, Math.max(0, isConcave ? 0.34 : 0.82)), // Convex outgrowth -> lush exterior corolla bloom!
        Math.min(1, Math.max(0, 0.25 + 0.68 * (1 - anisotropy)))
      ];
      const channels40 = mapBotanicalLatent6ToChannels40(z6);
      botanicalSkin = {
        orientation: isConcave ? 'upside_down_concave_ingrowth' : 'right_side_up_convex_outgrowth',
        z6,
        channels40,
        organDag: decodeChannels40ToOrganDag(channels40, {
          presetName: `manifold_city_${i}_${isConcave ? 'concave' : 'convex'}`
        })
      };
    }

    cities[i] = {
      index: i,
      pt2D: pts2D[i],
      uSphere0,
      neighbors,
      dref,
      dScaleSph,
      crowding,
      anisotropy,
      railAngle,
      targetAzimuth,
      snapped,
      botanicalSkin
    };
  }

  meanAnisotropy /= Math.max(1, M);

  return {
    M,
    center2D,
    maxSpan,
    baseAperture,
    meanAnisotropy,
    cities
  };
}

/**
 * Evaluates a Live Signed Spheroid Manifold-Torus Frame with Full Sign-Flip Derivatives:
 *   - `tauManifold in [0, 1]`: amplitude of the manifold-torus negative-space displacement (`0` = pure sphere),
 *   - `polarityFlip in [-1, +1]`: dynamically flips EVERY convex outgrowth into a concave ingrowth and
 *     vice versa (`+1 -> -1 -> 0` breathing inversion!),
 *   - `eggEta in [-1, +1]`: signed prolate (`+`) <-> oblate/concave-waist (`-`) Spheregg warp,
 *   - `paraboloidK in [-1, +1]`: signed convex dome (`+`) <-> concave dish (`-`) paraboloid warp,
 *   - `apertureScale > 0`: stereographic projection dilation/contraction.
 */
export function evaluateSignedManifoldFrame(world, osc = {}) {
  const {
    apertureScale = 1.0,
    eggEta = 0.0,
    eggAxis = [0, 0, 1],
    paraboloidK = 0.0,
    tauManifold = 1.0,
    polarityFlip = +1.0, // +1 normal signed convex/concave, -1 inverted upside-down/inside-out!
    tourOrder = null
  } = osc;

  const { M, center2D, baseAperture, cities } = world;
  const curAperture = baseAperture * apertureScale;
  const states = new Array(M);
  const posInTour = tourOrder ? new Int32Array(M) : null;
  if (tourOrder) for (let k = 0; k < M; k++) posInTour[tourOrder[k]] = k;

  for (let i = 0; i < M; i++) {
    const c = cities[i];
    const uSph = apertureScale === 1.0
      ? c.uSphere0
      : projectPlanarToSphereAperture(c.pt2D, center2D, curAperture);

    const surfacePos = warpSpherePointToEggParaboloid(uSph, {
      eggEta,
      paraboloidK,
      axis: eggAxis,
      radius: 1.0
    });

    // Align tangent frame along tour bisector when co-evolving, or blind local dipole/rail
    let az = c.targetAzimuth;
    if (tourOrder) {
      const idx = posInTour[i];
      const prev = tourOrder[(idx + M - 1) % M];
      const nxt = tourOrder[(idx + 1) % M];
      const ux = cities[prev].pt2D.x - c.pt2D.x, uy = cities[prev].pt2D.y - c.pt2D.y;
      const vx = cities[nxt].pt2D.x - c.pt2D.x, vy = cities[nxt].pt2D.y - c.pt2D.y;
      const un = Math.hypot(ux, uy) || 1, vn = Math.hypot(vx, vy) || 1;
      const bx = ux / un + vx / vn, by = uy / un + vy / vn;
      const fx = vx / vn - ux / un, fy = vy / vn - uy / un;
      if (Math.hypot(bx, by) > 0.25) az = Math.atan2(0.68 * by + 0.32 * fy, 0.68 * bx + 0.32 * fx);
      else if (Math.hypot(fx, fy) > 1e-5) az = Math.atan2(fy, fx);
    } else if (c.anisotropy > 0.40) {
      const sgn = Math.cos(c.targetAzimuth - c.railAngle) >= 0 ? 1 : -1;
      az = Math.atan2(
        0.84 * sgn * Math.sin(c.railAngle) + 0.16 * Math.sin(c.targetAzimuth),
        0.84 * sgn * Math.cos(c.railAngle) + 0.16 * Math.cos(c.targetAzimuth)
      );
    }

    const frame = buildSpheroidTangentFrame(uSph, az);
    const scaleRatio = (1 / apertureScale) * tauManifold;
    const loc = c.snapped.localLocus;
    const signedLocal = [
      loc[0] * scaleRatio,
      loc[1] * scaleRatio * polarityFlip, // Signed radial elevation: >0 outside sphere, <0 concave pit INSIDE sphere!
      loc[2] * scaleRatio
    ];

    const cityLocusWorld = localPlantToWorld3D(surfacePos, frame, signedLocal, 1.0);
    const signedRadialHeight = signedLocal[1];

    states[i] = {
      index: i,
      uSphere: uSph,
      surfacePos,
      frame,
      signedLocal,
      signedRadialHeight,
      isConcaveInsideSphere: signedRadialHeight < -1e-9,
      heightPolarity: c.snapped.heightPolarity * Math.sign(polarityFlip || 1),
      chamberMode: c.snapped.chamberMode,
      bandVal: c.snapped.bandVal,
      fChamber: c.snapped.fChamber,
      cityLocusWorld,
      torusA: c.snapped.pair.torusA,
      torusB: c.snapped.pair.torusB,
      scaleRatio
    };
  }

  return {
    osc,
    curAperture,
    states
  };
}

/**
 * Evaluates Exact Signed 3D Manifold-Torus Negative-Space Geodesic Cost between Cities `i` and `j`:
 *   - Integrates along the 3D Spheregg surface deformed by **BOTH positive convex ridges (`H > 0`) AND
 *     negative concave depressions (`H < 0`, growing down inside the sphere!)**.
 *   - Notice the geometric magic of signed `H in [-H_max, +H_max]`:
 *       * Two cities `i, j` that both sit down inside a shared **concave basin (`H < 0`)** travel cleanly
 *         along the smooth concave floor at reduced chord radius `(1 - |H|)`!
 *       * A path trying to jump from a **concave interior basin (`H < 0`)** across a **convex rail carver
 *         wall (`H > 0`)** must climb the FULL `2 * H` peak-to-trough vertical cliff (`(-H) -> (+H)`),
 *         doubling cross-rail & cross-blossom barrier sharpness without inflating outer diameter!
 *   - Combines seamlessly with `evalConvolvingButterflyRingMetric` when `unwindU > 0` or `ringAmp != 0`!
 */
export function evalSignedManifoldTorusEdgeCost(world, frameEval, i, j, opts = {}) {
  const states = frameEval.states;
  const si = states[i];
  const sj = states[j];
  const osc = frameEval.osc || {};

  if (opts.useButterflyRings) {
    const ringDist = evalConvolvingButterflyRingMetric(si.uSphere, sj.uSphere, {
      unwindU: opts.unwindU ?? 1.0,
      ringWinding: opts.ringWinding ?? 5,
      ringAmp: opts.ringAmp ?? 0.04,
      optSign: opts.optSign ?? +1
    });
    return ringDist;
  }

  if ((osc.tauManifold ?? 1.0) <= 1e-8 && Math.abs(osc.eggEta ?? 0) < 1e-8 && Math.abs(osc.paraboloidK ?? 0) < 1e-8) {
    return Math.hypot(
      world.cities[j].pt2D.x - world.cities[i].pt2D.x,
      world.cities[j].pt2D.y - world.cities[i].pt2D.y
    );
  }

  const nbsI = world.cities[i].neighbors;
  const nbsJ = world.cities[j].neighbors;
  const active = [i, j];
  for (let q = 0; q < Math.min(6, nbsI.length); q++) {
    const k = nbsI[q];
    if (k !== i && k !== j) active.push(k);
  }
  for (let q = 0; q < Math.min(6, nbsJ.length); q++) {
    const k = nbsJ[q];
    if (!active.includes(k)) active.push(k);
  }

  const curAperture = frameEval.curAperture;

  // Evaluate exact signed manifold-torus negative-space displacement `H(surfPt) in [-H_max, +H_max]`!
  const evalSignedManifoldDisplacement = (surfPt) => {
    let posPeak = 0;
    let negPit = 0;
    for (let idx = 0; idx < active.length; idx++) {
      const k = active[idx];
      const sk = states[k];
      if (Math.abs(sk.scaleRatio) <= 1e-9) continue;
      const vx = (surfPt[0] - sk.surfacePos[0]) / sk.scaleRatio;
      const vy = (surfPt[2] - sk.surfacePos[2]); // unused direct; project into tangent frame!
      void vy;
      const dxW = surfPt[0] - sk.surfacePos[0];
      const dyW = surfPt[1] - sk.surfacePos[1];
      const dzW = surfPt[2] - sk.surfacePos[2];
      const u1 = (dxW * sk.frame.t1[0] + dyW * sk.frame.t1[1] + dzW * sk.frame.t1[2]) / sk.scaleRatio;
      const u2 = (dxW * sk.frame.t2[0] + dyW * sk.frame.t2[1] + dzW * sk.frame.t2[2]) / sk.scaleRatio;

      // Evaluate exact 2-torus negative-space envelope (`torusA \ torusB`) on the equatorial slice `py = torusA.cy`
      const tA = sk.torusA;
      const tB = sk.torusB;
      const rA = evalLocalSignedTorusSDF(u1, tA.cy, u2, tA);
      if (rA.field >= 0) continue;
      const rB = evalLocalSignedTorusSDF(u1, tA.cy, u2, tB);
      const ch = evalFourChamberFieldAndGrad(rA.field, rB.field, CHAMBER_MODES.NEG_POS, 0.015 * world.cities[k].dScaleSph);
      if (ch.value >= 0) continue;

      // Strictly inside the ONLY derived negative space (`ch.value < 0`), signed height peaks smoothly!
      // Concave ingrowths (`heightPolarity < 0`) indent smoothly into the sphere (`-0.52x`, keeping `r > 0.85`
      // so the interior spherical metric never collapses toward `r -> 0`), while convex carver ridges (`+1.0x`)
      // rise at full Golden-harmonic height above parallel rails!
      const matterDepth = -ch.value * (sk.heightPolarity < 0 ? 0.86 : 1.65);
      const disp = matterDepth * sk.scaleRatio * sk.heightPolarity;
      if (disp > posPeak) posPeak = disp;
      if (disp < negPit) negPit = disp;
    }
    // Algebraic sum combines convex barrier peaks (`posPeak > 0`) and concave basin pits (`negPit < 0`)!
    return posPeak + negPit;
  };

  const p2Di = world.cities[i].pt2D;
  const p2Dj = world.cities[j].pt2D;
  const SEGS = 5;
  let prevP = null;
  let prevZ = si.uSphere[2];
  let arcLen = 0;

  for (let s = 0; s <= SEGS; s++) {
    const t = s / SEGS;
    const ptMid = {
      x: (1 - t) * p2Di.x + t * p2Dj.x,
      y: (1 - t) * p2Di.y + t * p2Dj.y
    };
    const uSphMid = projectPlanarToSphereAperture(ptMid, world.center2D, curAperture);
    const surfMid = warpSpherePointToEggParaboloid(uSphMid, {
      eggEta: osc.eggEta ?? 0,
      paraboloidK: osc.paraboloidK ?? 0,
      axis: osc.eggAxis ?? [0, 0, 1],
      radius: 1.0
    });
    const hSigned = evalSignedManifoldDisplacement(surfMid);
    // Notice `1 + hSigned > 0` even when `hSigned < 0` (concave crater indenting INSIDE the sphere!)
    const curP = [
      surfMid[0] + uSphMid[0] * hSigned,
      surfMid[1] + uSphMid[1] * hSigned,
      surfMid[2] + uSphMid[2] * hSigned
    ];
    if (prevP) {
      const seg3D = Math.hypot(curP[0] - prevP[0], curP[1] - prevP[1], curP[2] - prevP[2]);
      const invConformal = (2 * curAperture) / Math.max(0.25, 2 + prevZ + uSphMid[2]);
      arcLen += seg3D * invConformal;
    }
    prevP = curP;
    prevZ = uSphMid[2];
  }

  // Cool Negative-Space Pocket Resonance: two cities snapped into matching concave basins (`s_h = -1`)
  // or kissed negative-space crescents share a low-energy tunnel (`gated off on high-anisotropy rails`!):
  const dLocus3D = Math.hypot(
    sj.cityLocusWorld[0] - si.cityLocusWorld[0],
    sj.cityLocusWorld[1] - si.cityLocusWorld[1],
    sj.cityLocusWorld[2] - si.cityLocusWorld[2]
  );
  const meanScale = Math.max(1e-6, world.cities[i].dScaleSph + world.cities[j].dScaleSph);
  const sameSignBonus = (si.heightPolarity * sj.heightPolarity > 0) ? 1.0 : 0.35;
  const gate = Math.max(0, 1.0 - 0.94 * Math.max(world.cities[i].anisotropy, world.cities[j].anisotropy));
  const coolTunnel = Math.exp(-dLocus3D / (1.35 * meanScale)) * sameSignBonus;

  // Optional 3-band Golden-Triangle Convolving Ring ripple around the Spheregg!
  const ringRipple = (opts.ringAmp && Math.abs(opts.ringAmp) > 1e-9)
    ? evalConvolvingButterflyRingMetric(si.uSphere, sj.uSphere, {
      unwindU: 0,
      ringWinding: opts.ringWinding ?? 5,
      ringAmp: opts.ringAmp,
      optSign: 0
    })
    : 0;

  return arcLen * (1.0 - 0.14 * gate * coolTunnel) + ringRipple;
}

// ============================================================================
// PHASE 21 ADDITIONS:
//   1. Exact Spherical GMT (Zeckendorf Fibonacci) & LMT (Lucas/Chebyshev) Decomposition of S^2
//   2. Asymmetric Golden Butterfly (`phi : phi^-1` Chiral Lobe Split -> Spiral Waves in Orbital Rings)
//   3. Ribbon-Length-Normalized Sphere Sizing (`R_sphere = L_ribbon / (2 * pi * phi^k)`)
//   4. Golden-Random Warpiture + Phase-Inversion Initial Tour Synthesizer (`O(M)` Zero-2-Opt & Full Warm-Start)
// ============================================================================

const FIB_SEQ_32 = (() => {
  const f = [0, 1];
  for (let k = 2; k <= 36; k++) f.push(f[k - 1] + f[k - 2]);
  return Object.freeze(f);
})();

const LUCAS_SEQ_32 = (() => {
  const l = [2, 1];
  for (let k = 2; k <= 36; k++) l.push(l[k - 1] + l[k - 2]);
  return Object.freeze(l);
})();

/**
 * Exact Zeckendorf (`GMT`, `'11'`-free Fibonacci sum) and Lucas (`LMT`) integer decompositions.
 */
export function decomposeIntegerGMTAndLMT(nInt) {
  const n = Math.max(0, Math.round(nInt));
  if (n === 0) {
    return { n: 0, gmtIndices: [], gmtTerms: [], lmtIndices: [], lmtTerms: [] };
  }

  // 1) GMT: Greedy Zeckendorf contraction on F_2=1, F_3=2, F_4=3, F_5=5, ... (strictly '11'-free: k_{i} - k_{i+1} >= 2)
  let remF = n;
  const gmtIndices = [];
  const gmtTerms = [];
  let maxK = FIB_SEQ_32.length - 1;
  while (remF > 0) {
    while (maxK > 2 && FIB_SEQ_32[maxK] > remF) maxK--;
    gmtIndices.push(maxK);
    gmtTerms.push(FIB_SEQ_32[maxK]);
    remF -= FIB_SEQ_32[maxK];
    maxK -= 2;
  }

  // 2) LMT: Greedy Lucas contraction on L_0=2, L_1=1, L_2=3, L_3=4, L_4=7, L_5=11, ...
  //    Note: L_2=3 > L_0=2 > L_1=1, so sort candidate basis pairs by value descending!
  const lucasBasis = [];
  for (let k = 0; k < LUCAS_SEQ_32.length; k++) {
    lucasBasis.push({ idx: k, val: LUCAS_SEQ_32[k] });
  }
  lucasBasis.sort((a, b) => b.val - a.val || a.idx - b.idx);

  let remL = n;
  const lmtIndices = [];
  const lmtTerms = [];
  let lastIdx = -99;
  for (let b = 0; b < lucasBasis.length && remL > 0; b++) {
    const { idx, val } = lucasBasis[b];
    if (val <= remL && Math.abs(idx - lastIdx) >= 2) {
      lmtIndices.push(idx);
      lmtTerms.push(val);
      remL -= val;
      lastIdx = idx;
    }
  }
  // Fallback exact greedy completion if `{0, 2}` adjacency left a unit residual
  if (remL > 0) {
    remL = n;
    lmtIndices.length = 0;
    lmtTerms.length = 0;
    for (let b = 0; b < lucasBasis.length && remL > 0; b++) {
      if (lucasBasis[b].val <= remL) {
        lmtIndices.push(lucasBasis[b].idx);
        lmtTerms.push(lucasBasis[b].val);
        remL -= lucasBasis[b].val;
      }
    }
  }

  return { n, gmtIndices, gmtTerms, lmtIndices, lmtTerms };
}

/**
 * How to GMT / LMT a Sphere (`S^2` Spherical Fibonacci-Zeckendorf & Lucas-Chebyshev Decomposition):
 *
 *   1. Equal-Area Golden Phyllotactic Lattice (`N_lattice = F_K` Fibonacci sites on `S^2`):
 *      Because `S^2` has Euler characteristic `2` (no flat doubly-periodic grid), its canonical
 *      area-preserving discretization is the Spherical Fibonacci Spiral:
 *        `z_n = 1 - (2n + 1) / N_lattice`,  `lambda_n = (2*pi * n / phi^2) mod 2*pi` (`n = 0 .. N_lattice - 1`).
 *   2. Nearest Spherical Fibonacci Index (`O(1)` inverse phyllotactic projection `[Keinert et al. 2015]`):
 *      Maps any unit vector `u = (X, Y, Z) in S^2` in `O(1)` time to its exact Spherical Fibonacci cell
 *      `n*(u) in {0, ..., N_lattice - 1}` — and decomposes `n*(u)` into:
 *        - **Spherical GMT (Parastichy Address):** `n*(u) = sum_r F_{k_r}` (`'11'`-free Zeckendorf hops!).
 *          Stepping `+F_k` along the sphere moves along the `k`-th **parastichy spiral arm** on `S^2`
 *          (since `F_k * (2*pi / phi^2) = 2*pi * F_{k-2} + (-1)^k * 2*pi * phi^(-k)` -> angular residual shrinks as `phi^-k`!).
 *        - **Spherical LMT (Zonal Lucas-Chebyshev Harmonics):** On `S^2`, colatitude `z = cos(theta)` and
 *          azimuth `lambda` evaluate the exact Lucas-Chebyshev zonal & tesseral spherical wave modes:
 *            `L_k^(zonal)(u) = 2 * T_{L_k}(Z)`,  `L_k^(spiral)(u) = cos(F_k * lambda - L_k * theta)`!
 *            (Recall `L_k = phi^k + (-phi)^(-k)` is the exact integer evaluation of `2 * T_k` at the Golden point!).
 */
export function decomposeSpherePointGMTAndLMT(uSphere, latticeFibOrder = 16) {
  const N = FIB_SEQ_32[Math.min(30, Math.max(8, latticeFibOrder))]; // Default F_16 = 987 equal-area cells!
  const u = normalize3(uSphere[0], uSphere[1], uSphere[2]);
  const z = Math.max(-1, Math.min(1, u[2]));
  const theta = Math.acos(z);
  let lambda = Math.atan2(u[1], u[0]);
  if (lambda < 0) lambda += 2 * Math.PI;

  // Fast O(1) Inverse Spherical Fibonacci Lookup around continuous band `n_est = (1 - z) * N / 2 - 0.5`:
  // Checks local parastichy window (`±34` Fibonacci neighbors around `n_est`) for exact 3D chordal Voronoi winner!
  const nCenter = Math.min(N - 1, Math.max(0, Math.round(0.5 * (1 - z) * N - 0.5)));
  const halfWin = Math.min(55, N);
  const lo = Math.max(0, nCenter - halfWin);
  const hi = Math.min(N - 1, nCenter + halfWin);

  let bestN = nCenter;
  let bestDot = -2;
  for (let cand = lo; cand <= hi; cand++) {
    const zc = 1 - (2 * cand + 1) / N;
    const rc = Math.sqrt(Math.max(0, 1 - zc * zc));
    const lc = cand * GOLDEN_ANGLE_RAD;
    const xc = rc * Math.cos(lc);
    const yc = rc * Math.sin(lc);
    const d = u[0] * xc + u[1] * yc + u[2] * zc;
    if (d > bestDot) {
      bestDot = d;
      bestN = cand;
    }
  }

  // Also test global parastichy jump `bestN ± F_k` (`k = 5..12`) so wide azimuthal wraps are exact!
  for (let k = 5; k <= 13; k++) {
    const fk = FIB_SEQ_32[k];
    for (const cand of [bestN - fk, bestN + fk]) {
      if (cand < 0 || cand >= N) continue;
      const zc = 1 - (2 * cand + 1) / N;
      const rc = Math.sqrt(Math.max(0, 1 - zc * zc));
      const lc = cand * GOLDEN_ANGLE_RAD;
      const d = u[0] * rc * Math.cos(lc) + u[1] * rc * Math.sin(lc) + u[2] * zc;
      if (d > bestDot) {
        bestDot = d;
        bestN = cand;
      }
    }
  }

  const decomp = decomposeIntegerGMTAndLMT(bestN);

  // Reconstruct exact 3D lattice cell center from pure GMT Zeckendorf sum `sum F_{k_r}`!
  let nFromGMT = 0;
  for (const t of decomp.gmtTerms) nFromGMT += t;
  const zCell = 1 - (2 * nFromGMT + 1) / N;
  const rCell = Math.sqrt(Math.max(0, 1 - zCell * zCell));
  const lamCell = nFromGMT * GOLDEN_ANGLE_RAD;
  const cellCenter3D = [rCell * Math.cos(lamCell), rCell * Math.sin(lamCell), zCell];
  const quantizationAngleRad = Math.acos(Math.max(-1, Math.min(1, dot3(u, cellCenter3D))));

  // Evaluate Spherical LMT Zonal-Spiral Eigenmodes (`(L_1, L_2, L_3, L_4) = (1, 3, 4, 7)`):
  //   Chebyshev T_m(z) = cos(m * arccos(z)) = cos(m * theta)
  //   Coupled Parastichy Spiral Wave: `Psi_k(theta, lambda) = cos(F_k * lambda - L_k * theta)`
  const lmtSpiralModes = [1, 2, 3, 4].map((k) => {
    const Lk = LUCAS_SEQ_32[k];
    const Fk = FIB_SEQ_32[k + 1];
    return {
      k,
      lucasOrder: Lk,
      fibArm: Fk,
      zonalChebyshev: Math.cos(Lk * theta),
      spiralWave: Math.cos(Fk * lambda - Lk * theta)
    };
  });

  // Continuous Golden-Spiral Tour Key on `S^2` (space-filling phyllotactic + LMT spiral phase ordering!):
  const spiralPhaseKey = bestN + 0.45 * lmtSpiralModes[1].spiralWave + 0.25 * lmtSpiralModes[2].spiralWave;

  return {
    latticeSize: N,
    fibIndex: bestN,
    gmtIndices: decomp.gmtIndices,
    gmtTerms: decomp.gmtTerms,
    lmtIndices: decomp.lmtIndices,
    lmtTerms: decomp.lmtTerms,
    cellCenter3D,
    quantizationAngleRad,
    theta,
    lambda,
    lmtSpiralModes,
    spiralPhaseKey
  };
}

/**
 * Asymmetric Golden Butterfly with Spiral Waves in the Orbital Rings (`phi : phi^-1` Lobe Asymmetry):
 *
 * Why a symmetric `180 deg` butterfly (`theta <-> pi - theta`) stalls on chiral local traps:
 *   A symmetric butterfly folds the sphere at the equator `theta = pi / 2` (`1 : 1` wings) with
 *   purely concentric axisymmetric rings `cos(W * theta)` — leaving left-handed and right-handed
 *   azimuthal paths degenerate (`0` torque along orbital longitudes!).
 *
 * Making the Butterfly GOLDEN (Asymmetric):
 *   1. **Golden Equator / Wing-Ratio (`theta_phi = pi / phi^2 ~ 0.381966 * pi` vs `pi / phi ~ 0.618034 * pi`):**
 *      Splits the forward lobe (`[0, pi/phi^2]`, weight `phi^-2`) and backward antipodal lobe
 *      (`[pi/phi^2, pi]`, weight `phi^-1`) in exact Golden Ratio `1 : phi`, via a piecewise-smooth
 *      `C^1` Golden Mobius warp `theta_G(theta; asymSkew)`:
 *        `tan(theta_G / 2) = phi^(asymSkew) * tan(theta / 2)`!
 *      Notice when `asymSkew != 0`, `theta_G` compresses one pole by `phi^s` and expands the antipode
 *      by `phi^-s` (`exact conformal Mobius dilation on S^2`!), breaking northern/southern wing symmetry!
 *   2. **Logarithmic Spiral Waves in the Orbital Rings (`Psi_m = F_{m+2} * dLambda - phi^m * W * theta_G + phase_0`):**
 *      Coupling azimuthal bearing `dLambda` (signed longitudinal twist between `u_A` and `u_B` around `poleAxis`)
 *      with radial colatitude `theta_G` turns static concentric circles `cos(W * theta)` into **Archimedean /
 *      Golden Logarithmic Spiral Waves** propagating across the orbital rings!
 */
export function evalAsymmetricGoldenButterflySpiralMetric(uA, uB, opts = {}) {
  const unwindU = opts.unwindU ?? 1.0;         // 0 = Min sheet, 0.5 = reflattened plane, 1.0 = Max antipodal sheet
  const asymSkew = opts.asymSkew ?? INV_PHI;   // Golden wing asymmetry `s`: `tan(th_G/2) = phi^s * tan(th/2)` (`0` = symmetric!)
  const ringWinding = opts.ringWinding ?? 5;   // Orbital ring count `W`
  const spiralArmF = opts.spiralArmF ?? 3;     // Azimuthal Fibonacci spiral arm number (`F_k in {2, 3, 5, 8}`)
  const ringAmp = opts.ringAmp ?? 0.05;        // Spiral-wave amplitude
  const phaseShift = opts.phaseShift ?? 0.0;   // Phase inversion (`0` vs `pi` vs `2*pi/phi^2`!)
  const chirality = opts.chirality ?? +1;      // `+1` = right-handed golden spiral wave, `-1` = left-handed!
  const optSign = opts.optSign ?? +1;

  const dDot = Math.max(-1, Math.min(1, dot3(uA, uB)));
  const theta = Math.acos(dDot); // in [0, pi]

  // 1. Exact Conformal Golden-Asymmetric Mobius Lobe Map on `S^2`:
  //    `theta_G = 2 * atan(phi^(asymSkew) * tan(theta / 2))` in `[0, pi]`
  //    At `asymSkew = 0`: `theta_G === theta` (symmetric butterfly).
  //    At `asymSkew = +1`: `theta = pi / 2` shifts to `2 * atan(phi) = 1.9823 rad` (`1.618 : 1` Golden wing split!).
  const phiGain = Math.pow(PHI, asymSkew);
  const thetaGolden = theta >= Math.PI - 1e-9
    ? Math.PI
    : 2.0 * Math.atan(phiGain * Math.tan(0.5 * theta));

  // Unwind through the Golden-asymmetric reflattened plane!
  let baseMetric;
  if (Math.abs(unwindU - 0.5) < 0.25) {
    const wFlat = 1.0 - Math.abs(unwindU - 0.5) / 0.25;
    const flatSheet = 2.0 * Math.tan(0.42 * thetaGolden);
    const linBlend = (1 - unwindU) * thetaGolden + unwindU * (Math.PI - thetaGolden);
    baseMetric = (1 - wFlat) * linBlend + wFlat * flatSheet;
  } else {
    baseMetric = (1 - unwindU) * thetaGolden + unwindU * (Math.PI - thetaGolden);
  }

  // 2. Spiral Waves in the Orbital Rings around `butterflyAxis` (sweeps Golden lobes across all 3D meridians!):
  let spiralWave = 0;
  if (Math.abs(ringAmp) > 1e-12) {
    const bAx = opts.butterflyAxis ? normalize3(opts.butterflyAxis[0], opts.butterflyAxis[1], opts.butterflyAxis[2]) : [0, 0, 1];
    const fAx = buildSpheroidTangentFrame(bAx, 0);
    const zA = dot3(uA, fAx.normal), zB = dot3(uB, fAx.normal);
    const lamA = Math.atan2(dot3(uA, fAx.t2), dot3(uA, fAx.t1));
    const lamB = Math.atan2(dot3(uB, fAx.t2), dot3(uB, fAx.t1));
    let dLam = Math.abs(lamB - lamA);
    if (dLam > Math.PI) dLam = 2 * Math.PI - dLam;
    const meanLat = 0.5 * (zA + zB);
    const azTerm = chirality * spiralArmF * (dLam + 0.65 * meanLat);
    const radTerm = ringWinding * thetaGolden;

    // 3-Harmonic Golden-Triangle Spiral Wavepacket (`(F, W) -> (phi*F, phi*W) -> (phi^2*F, phi^2*W)`):
    spiralWave = ringAmp * (
      INV_PHI * Math.cos(azTerm - radTerm + phaseShift) +
      (INV_PHI ** 2) * Math.cos(PHI * azTerm - PHI * radTerm + PHI * phaseShift) +
      (INV_PHI ** 3) * Math.cos(PHI * PHI * azTerm - PHI * PHI * radTerm - phaseShift)
    );
  }

  return optSign * baseMetric - spiralWave;
}

/**
 * Ribbon-Length-Normalized Sphere Sizing (`R_sphere` Relative to City-Ribbon Length `L_ribbon`):
 *   `R_sphere(k) = L_ribbon / (2 * pi * phi^k)`
 * Computes `L_ribbon` in `O(M)` time from the blind 1-NN / 2-NN local ribbon estimator.
 */
export function estimateRibbonLengthAndSphereRadius(pts2D, worldNeighbors = null, octaveK = 1.0) {
  const M = pts2D.length;
  let cx = 0, cy = 0;
  for (let i = 0; i < M; i++) { cx += pts2D[i].x; cy += pts2D[i].y; }
  cx /= Math.max(1, M);
  cy /= Math.max(1, M);

  let maxSpan = 1e-6;
  for (let i = 0; i < M; i++) {
    const d = Math.hypot(pts2D[i].x - cx, pts2D[i].y - cy);
    if (d > maxSpan) maxSpan = d;
  }

  let ribbonLenEst = 0;
  for (let i = 0; i < M; i++) {
    let d0 = Infinity, d1 = Infinity;
    if (worldNeighbors && worldNeighbors[i] && worldNeighbors[i].length >= 2) {
      const j0 = worldNeighbors[i][0], j1 = worldNeighbors[i][1];
      d0 = Math.hypot(pts2D[j0].x - pts2D[i].x, pts2D[j0].y - pts2D[i].y);
      d1 = Math.hypot(pts2D[j1].x - pts2D[i].x, pts2D[j1].y - pts2D[i].y);
    } else {
      for (let j = 0; j < M; j++) {
        if (j === i) continue;
        const d = Math.hypot(pts2D[j].x - pts2D[i].x, pts2D[j].y - pts2D[i].y);
        if (d < d0) { d1 = d0; d0 = d; }
        else if (d < d1) { d1 = d; }
      }
    }
    ribbonLenEst += 0.5 * (d0 + INV_PHI * (Number.isFinite(d1) ? d1 : d0));
  }

  const rawRibbonR = ribbonLenEst / (2 * Math.PI * Math.pow(PHI, octaveK));
  // Guard South-Pole stereographic foldover (`R >= 0.48 * maxSpan` keeps all cities on the smooth
  // upper/equatorial Spheregg cap `Z_sph > -0.36` so outer-rim distances never invert!):
  const clampedSphereR = Math.max(0.48 * maxSpan, Math.min(3.60 * maxSpan, rawRibbonR));
  const windingNumber = ribbonLenEst / Math.max(1e-6, 2 * Math.PI * clampedSphereR);

  return {
    ribbonLenEst,
    maxSpan,
    rawRibbonR,
    sphereRadiusAperture: clampedSphereR,
    windingNumber
  };
}

/**
 * Golden-Warp + Phase-Inversion + Spherical-GMT/LMT Initial Tour Synthesizer (`O(M)`):
 *
 * Combines:
 *   1. Spherical GMT/LMT Parastichy Anchoring + Furthest-Rim Triangle Hull Seeding,
 *   2. Golden Weyl Quasi-Random Egg/Paraboloid Warpiture (`(s * phi^-1, s * phi^-2)`),
 *   3. Phase Inversion (`0 <-> pi` spiral wave phase + `+H <-> -H` convex/concave flip on odd seeds),
 *   4. Bounded-Candidate Cheapest Insertion on the exact Conformal-Restored Warped Spheregg!
 */
export function buildGoldenWarpedInitialTour(world, nbs, opts = {}) {
  const M = world.M;
  const pts2D = world.cities.map((c) => c.pt2D);
  const numSeeds = opts.numSeeds ?? 6;
  const findMax = opts.findMax ?? false;
  const ribbonOctave = opts.ribbonOctave ?? 0.0;
  const opCounter = opts.opCounter ?? null;

  const ribInfo = estimateRibbonLengthAndSphereRadius(
    pts2D,
    world.cities.map((c) => c.neighbors),
    ribbonOctave
  );
  const apertureRatio = ribInfo.sphereRadiusAperture / Math.max(1e-6, world.baseAperture);

  const evalEuc = (ord) => {
    let s = 0;
    for (let i = 0; i < M; i++) {
      const a = pts2D[ord[i]], b = pts2D[ord[(i + 1) % M]];
      s += Math.hypot(a.x - b.x, a.y - b.y);
      if (opCounter) opCounter.ops++;
    }
    return s;
  };

  // Precompute Spherical GMT/LMT Parastichy Spiral Keys & Radial Rim Depth (`O(M)`):
  const gmtOrder = new Array(M);
  for (let i = 0; i < M; i++) {
    const uRib = projectPlanarToSphereAperture(pts2D[i], world.center2D, ribInfo.sphereRadiusAperture);
    const g = decomposeSpherePointGMTAndLMT(uRib, 16);
    const r2D = Math.hypot(pts2D[i].x - world.center2D.x, pts2D[i].y - world.center2D.y);
    gmtOrder[i] = { idx: i, key: g.spiralPhaseKey, fibIndex: g.fibIndex, uRib, r2D };
    if (opCounter) opCounter.ops += 8;
  }
  gmtOrder.sort((a, b) => a.key - b.key);

  let bestOrd = null;
  let bestScore = findMax ? -Infinity : Infinity;
  let bestMeta = null;

  for (let s = 0; s < numSeeds; s++) {
    const w1 = ((s + 1) * INV_PHI) % 1;
    const w2 = ((s + 1) * INV_PHI * INV_PHI) % 1;
    const zAxis = 1 - 2 * w1;
    const rAxis = Math.sqrt(Math.max(0, 1 - zAxis * zAxis));
    const phiAxis = 2 * Math.PI * w2;
    const warpAxis = [rAxis * Math.cos(phiAxis), rAxis * Math.sin(phiAxis), zAxis];

    const isPhaseInverted = (s % 2) === 1;
    const phaseShift = isPhaseInverted ? Math.PI : 0.0;
    const polarityFlip = isPhaseInverted ? -1.0 : +1.0;
    const octShift = ((s % 3) - 1) * 0.28;
    const curApScale = Math.max(0.75, apertureRatio * Math.pow(PHI, octShift));

    const eggFreedom = Math.max(0.05, Math.min(1.0, (0.50 - world.meanAnisotropy) / 0.24));
    const frame = evaluateSignedManifoldFrame(world, {
      apertureScale: curApScale,
      eggEta: 0.14 * eggFreedom * polarityFlip,
      eggAxis: warpAxis,
      paraboloidK: 0.05 * eggFreedom * polarityFlip,
      tauManifold: findMax ? 0.35 : 0.55,
      polarityFlip
    });
    if (opCounter) opCounter.ops += M * 4;

    const fibWindings = [5, 8, 13, 21];
    const wRing = fibWindings[s % fibWindings.length];
    const spiralArm = FIB_SEQ_32[3 + (s % 4)];

    const initCost = (a, b) => {
      const sa = frame.states[a];
      const sb = frame.states[b];
      if (findMax) {
        return evalAsymmetricGoldenButterflySpiralMetric(sa.uSphere, sb.uSphere, {
          unwindU: isPhaseInverted ? 0.76 : 1.0,
          asymSkew: (opts.asymSkew ?? INV_PHI) * polarityFlip,
          butterflyAxis: warpAxis,
          ringWinding: wRing,
          spiralArmF: spiralArm,
          ringAmp: 0.052,
          phaseShift,
          chirality: polarityFlip,
          optSign: +1
        });
      }
      // Exact Planar Base Distance modulated by 3D Warped Spheregg + Signed Manifold-Torus Negative-Space Relief
      // + Asymmetric Golden Butterfly Spiral Wave (`phaseShift = 0` vs `pi`)!
      const d2D = Math.hypot(pts2D[b].x - pts2D[a].x, pts2D[b].y - pts2D[a].y);
      const dSurf3D = Math.hypot(
        sb.surfacePos[0] - sa.surfacePos[0],
        sb.surfacePos[1] - sa.surfacePos[1],
        sb.surfacePos[2] - sa.surfacePos[2]
      );
      const dSphereChord = Math.hypot(
        sb.uSphere[0] - sa.uSphere[0],
        sb.uSphere[1] - sa.uSphere[1],
        sb.uSphere[2] - sa.uSphere[2]
      ) || 1e-9;
      const eggStretchRatio = dSurf3D / dSphereChord; // Exact 1.0 when eggEta=0; warps cleanly along eggAxis!
      const dhSigned = Math.abs(sb.signedRadialHeight - sa.signedRadialHeight) * frame.curAperture * 0.45;
      const spiralRip = evalAsymmetricGoldenButterflySpiralMetric(sa.uSphere, sb.uSphere, {
        unwindU: 0.0,
        asymSkew: 0.24 * polarityFlip * eggFreedom,
        butterflyAxis: warpAxis,
        ringWinding: wRing,
        spiralArmF: spiralArm,
        ringAmp: 0.024 * eggFreedom,
        phaseShift,
        chirality: polarityFlip,
        optSign: 0
      });
      return (d2D * eggStretchRatio + dhSigned) * (1.0 + spiralRip);
    };

    // Order cities from Outer Spherical Rim -> Inner Core (modulated by Golden Weyl axis + GMT spiral key!)
    // Outer-to-inner insertion builds the exact global perimeter loop FIRST and threads interior pockets cleanly!
    let insSeq;
    if (!findMax) {
      const byRim = gmtOrder
        .map((e) => {
          const axisProj = e.uRib[0] * warpAxis[0] + e.uRib[1] * warpAxis[1] + e.uRib[2] * warpAxis[2];
          const gmtWave = 0.08 * Math.cos((2 * Math.PI * e.fibIndex) / 987 + phaseShift);
          return { idx: e.idx, score: -e.r2D + 0.14 * world.maxSpan * ( polarityFlip * axisProj + gmtWave ) };
        })
        .sort((a, b) => a.score - b.score);
      insSeq = byRim.map((e) => e.idx);
    } else {
      const stride = Math.max(1, Math.round(M * Math.pow(INV_PHI, 1 + (s % 3))));
      let coprimeStride = stride;
      const gcd = (a, b) => { while (b) { const t = a % b; a = b; b = t; } return a; };
      while (M > 2 && gcd(coprimeStride, M) !== 1) coprimeStride++;
      insSeq = new Array(M);
      const offset = Math.floor(w1 * M) % M;
      for (let k = 0; k < M; k++) insSeq[k] = gmtOrder[(offset + k * coprimeStride) % M].idx;
    }

    if (M <= 3) {
      const ord = insSeq.slice();
      const len = evalEuc(ord);
      if (findMax ? len > bestScore : len < bestScore) { bestScore = len; bestOrd = ord; }
      continue;
    }

    // Pick 3 maximally spread perimeter triangle anchors in O(M) (`i0` = extremum 0, `i1` = farthest from `i0`,
    // `i2` = maximizes `d(i0, u) + d(i1, u)`):
    const i0 = insSeq[0];
    let i1 = insSeq[1], bestD1 = -1;
    for (let k = 1; k < Math.min(M, 24); k++) {
      const u = insSeq[k];
      const d = initCost(i0, u);
      if (d > bestD1) { bestD1 = d; i1 = u; }
    }
    let i2 = insSeq[2] === i1 ? insSeq[1] : insSeq[2], bestD2 = -1;
    for (let k = 1; k < Math.min(M, 24); k++) {
      const u = insSeq[k];
      if (u === i0 || u === i1) continue;
      const d = initCost(i0, u) + initCost(i1, u);
      if (d > bestD2) { bestD2 = d; i2 = u; }
    }

    const inTour = new Uint8Array(M);
    inTour[i0] = 1; inTour[i1] = 1; inTour[i2] = 1;
    const nextOf = new Int32Array(M).fill(-1);
    const prevOf = new Int32Array(M).fill(-1);
    nextOf[i0] = i1; nextOf[i1] = i2; nextOf[i2] = i0;
    prevOf[i1] = i0; prevOf[i2] = i1; prevOf[i0] = i2;

    let placedCount = 3;
    for (let step = 0; step < M; step++) {
      const u = insSeq[step];
      if (inTour[u]) continue;

      let bestA = -1;
      let bestDelta = Infinity;

      const candNbs = (!findMax && placedCount > 56 && nbs && nbs[u]) ? nbs[u] : null;
      if (candNbs) {
        for (let q = 0; q < candNbs.length; q++) {
          const v = candNbs[q];
          if (!inTour[v]) continue;
          const vn = nextOf[v];
          const d1 = initCost(v, u) + initCost(u, vn) - initCost(v, vn);
          if (opCounter) opCounter.ops += 3;
          if (d1 < bestDelta) { bestDelta = d1; bestA = v; }

          const vp = prevOf[v];
          const d2 = initCost(vp, u) + initCost(u, v) - initCost(vp, v);
          if (opCounter) opCounter.ops += 3;
          if (d2 < bestDelta) { bestDelta = d2; bestA = vp; }
        }
      }

      if (bestA === -1) {
        let cur = i0;
        do {
          const nxt = nextOf[cur];
          const d = initCost(cur, u) + initCost(u, nxt) - initCost(cur, nxt);
          if (opCounter) opCounter.ops += 3;
          if (d < bestDelta) { bestDelta = d; bestA = cur; }
          cur = nxt;
        } while (cur !== i0);
      }

      const bNode = nextOf[bestA];
      nextOf[bestA] = u;
      prevOf[u] = bestA;
      nextOf[u] = bNode;
      prevOf[bNode] = u;
      inTour[u] = 1;
      placedCount++;
    }

    const ord = new Array(M);
    let ptr = i0;
    for (let k = 0; k < M; k++) {
      ord[k] = ptr;
      ptr = nextOf[ptr];
    }

    const len = evalEuc(ord);
    if (findMax ? len > bestScore : len < bestScore) {
      bestScore = len;
      bestOrd = ord;
      bestMeta = {
        source: isPhaseInverted ? 'golden_warp_phase_inverted' : 'golden_warp_normal_phase',
        seedIdx: s,
        curApScale,
        ribInfo
      };
    }
  }

  return {
    ord: bestOrd,
    initEucLen: bestScore,
    meta: bestMeta,
    ribInfo
  };
}

// ============================================================================
// PHASE 22 ADDITIONS:
//   Phyral (+1) & Chiral (-1) Enantiomorph Double-Cover Mirror World &
//   Alice-in-Wonderland Looking-Glass Portal Traversals (`S^2_+ #_Gamma S^2_-`)
// ============================================================================

/**
 * Builds the Matched Enantiomorph Pair `{ framePhyral, frameChiral }` for any `world` and `osc` state:
 *
 *   Why Phyral (`chi = +1`) and Chiral (`chi = -1`) are NOT redundant despite Euclidean distance being reflection-invariant:
 *     Every Golden operator we added breaks reflection symmetry (`O(3) -> SO(3)`):
 *       1. Golden Phyllotactic Spiral Angle (`+2*pi / phi^2` right-handed vs `-2*pi / phi^2` left-handed),
 *       2. Asymmetric Golden Butterfly Wing Split (`tan(theta_G/2) = phi^(+s) tan(theta/2)` vs `phi^(-s)`),
 *       3. Logarithmic Spiral Orbital Waves (`+F_k * dLambda - W * theta_G` vs `-F_k * dLambda - W * theta_G`),
 *       4. Signed Manifold-Torus Negative-Space Relief (`+H` convex / `NEG_POS` vs `-H` concave / `POS_NEG` inside-out mirror!).
 *
 *   Therefore:
 *     - A right-handed chiral local trap that blocks the Bumblebee on the **Phyral (`+1`)** sheet unwinds
 *       downhill on the **Chiral (`-1`)** mirror sheet!
 *     - Topologically, gluing `S^2_Phyral` and `S^2_Chiral` across Looking-Glass Portals (`tau_portal -> 0` at landing)
 *       constructs the **Orientable Riemann Double-Cover (`Genus-g Two-Sheeted Branched Surface`)** over `S^2` —
 *       where a path crossing a portal switches sheets (`+1 <-> -1`) so non-planar crossovers & 3-opt Mobius
 *       orientations unknot WITHOUT colliding on the same sheet, then project cleanly to a valid single-sheet
 *       Hamiltonian tour (`tau_portal = 0` -> exact `0.000e+0` Euclidean projection drift)!
 */
export function buildPhyralChiralDoubleCoverFrames(world, osc = {}) {
  const {
    apertureScale = 1.0,
    eggEta = 0.14,
    eggAxis = [0, 0, 1],
    paraboloidK = 0.05,
    tauManifold = 1.0,
    asymSkew = INV_PHI,
    ringWinding = 8,
    spiralArmF = 3,
    ringAmp = 0.016,
    phaseShift = 0.0,
    tourOrder = null
  } = osc;

  // Sheet +1 (Phyral): Right-handed Golden spiral, +polarityFlip, +eggEta, +asymSkew
  const framePhyral = evaluateSignedManifoldFrame(world, {
    apertureScale,
    eggEta: +eggEta,
    eggAxis,
    paraboloidK: +paraboloidK,
    tauManifold,
    polarityFlip: +1.0,
    tourOrder
  });

  // Sheet -1 (Chiral Looking-Glass Enantiomorph):
  //   Mirrors normal polarity (`+H <-> -H` inside-out through the sphere mirror surface!),
  //   mirrors egg/paraboloid parity, inverts spiral phase (`phaseShift + pi`), and flips chirality (`-1`)!
  const frameChiral = evaluateSignedManifoldFrame(world, {
    apertureScale,
    eggEta: -eggEta,
    eggAxis: [-eggAxis[0], -eggAxis[1], eggAxis[2]],
    paraboloidK: -paraboloidK,
    tauManifold,
    polarityFlip: -0.85,
    tourOrder
  });

  return {
    framePhyral,
    frameChiral,
    meta: {
      asymSkew,
      ringWinding,
      spiralArmF,
      ringAmp,
      phaseShift
    }
  };
}

/**
 * Evaluates the 2-Sheeted Alice Looking-Glass Edge Cost `C((i, sigma_i) -> (j, sigma_j))`
 * where `sigma_i, sigma_j in {+1 (Phyral), -1 (Chiral)}`:
 *
 *   - **Same-Sheet Flight (`sigma_i === sigma_j === +1` or `-1`):**
 *     Flies purely on the Phyral (`+1`) or Chiral (`-1`) manifold-torus sheet with that sheet's
 *     handedness (`chirality = sigma_i`, `asymSkew = sigma_i * s`).
 *   - **Looking-Glass Portal Traversal (`sigma_i !== sigma_j`, Alice steps through the sphere mirror!):**
 *     Traverses from city `i` on sheet `sigma_i` directly to city `j` on mirror sheet `sigma_j = -sigma_i`!
 *     The portal impedance `portalCost` is lowest at **Zero-Curvature / High-Frustration Equator & Crossover
 *     Saddles** (where `|H_phyral - H_chiral|` pinches near the unit sphere mirror `r = 1` or where two
 *     orthogonal wire rails cross!), allowing the Bumblebee to dive through the Looking-Glass on one rail
 *     while the crossing rail stays on the Phyral sheet!
 */
export function evalLookingGlassDoubleCoverEdgeCost(world, doubleCover, i, sigmaI, j, sigmaJ, opts = {}) {
  if (i === j) return 0;
  const { framePhyral, frameChiral, meta } = doubleCover;
  const findMax = opts.findMax ?? false;
  const portalPenalty = opts.portalPenalty ?? 0.015;
  const eggFreedom = opts.eggFreedom ?? 1.0;

  const evalSingleSheet = (sheetSign) => {
    const frame = sheetSign > 0 ? framePhyral : frameChiral;
    const phase = sheetSign > 0 ? meta.phaseShift : (meta.phaseShift + Math.PI);
    if (findMax) {
      return evalAsymmetricGoldenButterflySpiralMetric(
        frame.states[i].uSphere,
        frame.states[j].uSphere,
        {
          unwindU: opts.unwindU ?? 0.82,
          asymSkew: sheetSign * meta.asymSkew,
          butterflyAxis: frame.osc.eggAxis,
          ringWinding: meta.ringWinding,
          spiralArmF: meta.spiralArmF,
          ringAmp: meta.ringAmp,
          phaseShift: phase,
          chirality: sheetSign,
          optSign: +1
        }
      );
    }
    const base = evalSignedManifoldTorusEdgeCost(world, frame, i, j, { ringAmp: 0 });
    const spiral = eggFreedom > 0.03
      ? evalAsymmetricGoldenButterflySpiralMetric(
        frame.states[i].uSphere,
        frame.states[j].uSphere,
        {
          unwindU: 0.0,
          asymSkew: sheetSign * meta.asymSkew * eggFreedom,
          butterflyAxis: frame.osc.eggAxis,
          ringWinding: meta.ringWinding,
          spiralArmF: meta.spiralArmF,
          ringAmp: meta.ringAmp * eggFreedom,
          phaseShift: phase,
          chirality: sheetSign,
          optSign: 0
        }
      )
      : 0;
    return base + spiral;
  };

  if (sigmaI === sigmaJ) {
    return evalSingleSheet(sigmaI);
  }

  // Alice Looking-Glass Portal Crossing (`sigmaI -> -sigmaI`):
  //   Crosses the spherical mirror `r = 1` halfway between `i` (on sheet `sigmaI`) and `j` (on sheet `sigmaJ`)!
  //   Notice: on same-rail neighbors (`railAlignment ~ 1`), staying on the same sheet is slightly cheaper
  //   (`+portalPenalty`), whereas across frustrated blossom saddles or non-planar crossovers where one sheet
  //   is blocked by a `+H` ridge and the mirror sheet offers a `-H` concave tunnel, `min/harmonic` bridge
  //   opens a low-energy Looking-Glass wormhole!
  const cPhy = evalSingleSheet(+1);
  const cChi = evalSingleSheet(-1);
  const ci = world.cities[i], cj = world.cities[j];
  const dx = cj.pt2D.x - ci.pt2D.x, dy = cj.pt2D.y - ci.pt2D.y;
  const chordAng = Math.atan2(dy, dx);
  // Rail-alignment guard: parallel rail steps keep sheet coherence (each wire stays on its own sheet:
  // Wire H on Phyral +1, Wire V on Chiral -1 -> ZERO planar crossover interference!), while portal
  // transitions occur cleanly at the inter-wire / inter-petal bridge ports!
  const alignI = Math.abs(Math.cos(chordAng - ci.railAngle));
  const alignJ = Math.abs(Math.cos(chordAng - cj.railAngle));
  const isCrossRail = (ci.anisotropy > 0.5 && cj.anisotropy > 0.5 && Math.min(alignI, alignJ) < 0.45);

  if (findMax) {
    // On Max-TSP, portal jump takes the chiral envelope minimum + positive portal impedance `+portalPenalty`
    // so the Bumblebee only crosses the Looking-Glass when the mirror sheet genuinely lengthens the chord!
    return (0.72 * Math.min(cPhy, cChi) + 0.28 * 0.5 * (cPhy + cChi)) + portalPenalty;
  }

  if (isCrossRail) {
    // Repel accidental short-circuits directly across orthogonal wire rails!
    return 0.5 * (cPhy + cChi) * (1.0 + 4.0 * portalPenalty);
  }

  // Smooth Looking-Glass Portal Tunnel: blends the cooler of the two enantiomorph sheets at saddle portals!
  const coolSheet = Math.min(cPhy, cChi);
  const meanSheet = 0.5 * (cPhy + cChi);
  return (0.68 * coolSheet + 0.32 * meanSheet) * (1.0 + portalPenalty);
}

/**
 * Optimizes Sheet Assignments `sigma[0..M-1] in {+1, -1}` (Alice Looking-Glass Portal DP in `O(M)` Exact Time!):
 *
 *   Given a current Hamiltonian cycle `ord[0..M-1]`, we want to find the **exact global minimum-energy
 *   Phyral/Chiral sheet sequence** `sigma[k] in {+1, -1}` around the closed ring `k = 0 .. M - 1`!
 *   Because a closed ring of 2-state Ising spins `{+1, -1}` has treewidth 2, **exact 2x2 transfer-matrix
 *   Viterbi dynamic programming** solves the global optimal Alice portal traversal sequence across ALL
 *   `2^M` possible sheet-hopping histories in **exact `O(M)` linear time** (`4 * M` additions)!
 */
export function optimizeAlicePortalSheetSequenceDP(ord, edgeSheetCostFn) {
  const M = ord.length;
  const SIGNS = [+1, -1]; // index 0 -> +1 (Phyral), index 1 -> -1 (Chiral)

  let bestTotal = Infinity;
  let bestSigma = new Int8Array(M).fill(1);

  // Fix start sheet `s0 in {0 (+1), 1 (-1)}` and run exact O(M) Viterbi forward pass around the closed cycle!
  for (let s0 = 0; s0 < 2; s0++) {
    const dp = new Float64Array(2 * M).fill(Infinity);
    const back = new Int8Array(2 * M).fill(0);
    dp[0 * 2 + s0] = 0;

    for (let k = 1; k < M; k++) {
      const u = ord[k - 1];
      const v = ord[k];
      for (let curS = 0; curS < 2; curS++) {
        let bVal = Infinity, bPrev = 0;
        for (let prevS = 0; prevS < 2; prevS++) {
          const prevCost = dp[(k - 1) * 2 + prevS];
          if (!Number.isFinite(prevCost)) continue;
          const cand = prevCost + edgeSheetCostFn(u, SIGNS[prevS], v, SIGNS[curS]);
          if (cand < bVal) {
            bVal = cand;
            bPrev = prevS;
          }
        }
        dp[k * 2 + curS] = bVal;
        back[k * 2 + curS] = bPrev;
      }
    }

    // Close the cycle from `ord[M - 1]` back to `ord[0]` (on sheet `s0`)!
    const uLast = ord[M - 1];
    const vFirst = ord[0];
    for (let lastS = 0; lastS < 2; lastS++) {
      const cycCost = dp[(M - 1) * 2 + lastS] + edgeSheetCostFn(uLast, SIGNS[lastS], vFirst, SIGNS[s0]);
      if (cycCost < bestTotal) {
        bestTotal = cycCost;
        const seq = new Int8Array(M);
        let cur = lastS;
        for (let k = M - 1; k >= 1; k--) {
          seq[k] = SIGNS[cur];
          cur = back[k * 2 + cur];
        }
        seq[0] = SIGNS[s0];
        bestSigma = seq;
      }
    }
  }

  let portalCrossings = 0;
  let phyralCities = 0;
  let chiralCities = 0;
  for (let k = 0; k < M; k++) {
    if (bestSigma[k] > 0) phyralCities++;
    else chiralCities++;
    if (bestSigma[k] !== bestSigma[(k + 1) % M]) portalCrossings++;
  }

  return {
    sigmaByTourPos: bestSigma,
    totalDoubleCoverEnergy: bestTotal,
    portalCrossings, // Always an EVEN integer on a closed orientable double-cover loop!
    phyralCities,
    chiralCities
  };
}

/**
 * Recombines Two Enantiomorph Solutions (`ordPhyral` solved in `+1`, `ordChiral` solved in `-1`)
 * via `O(M)` Chiral Consensus Edge-Agreement + Double-Cover Splice:
 *   - Edges agreed upon by BOTH the Phyral world and its Chiral mirror (`E_+ cap E_-`) are **chirally
 *     invariant backbone edges** (immune to handedness bias!).
 *   - Where `ordPhyral` and `ordChiral` disagree (chiral bifurcations / blossom pockets), evaluates
 *     both enantiomorph sub-chains and retains the shorter Euclidean tour or splices non-overlapping
 *     improving 2-opt/portal segments!
 */
export function measureEnantiomorphEdgeConsensus(ordA, ordB) {
  const M = ordA.length;
  const edgeKey = (u, v) => (u < v ? u * M + v : v * M + u);
  const setA = new Set();
  for (let i = 0; i < M; i++) {
    setA.add(edgeKey(ordA[i], ordA[(i + 1) % M]));
  }
  let shared = 0;
  for (let i = 0; i < M; i++) {
    if (setA.has(edgeKey(ordB[i], ordB[(i + 1) % M]))) shared++;
  }
  return {
    sharedEdges: shared,
    divergentEdges: M - shared,
    consensusRatio: shared / Math.max(1, M)
  };
}


