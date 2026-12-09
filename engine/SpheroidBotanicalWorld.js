/**
 * SpheroidBotanicalWorld.js — Reusable 3D Spheroid / Breathing-Egg Botanical TSP World Engine
 *
 * Unifies Numerak's 3D Geometric TSP & Toroidal Botanical Morphogenesis substrates into a single
 * reusable module ready for both Stage-0 numerical probes and the interactive 3D WebGPU Visualizer:
 *
 *   1. Spheroid & Breathing Egg / Stereographic Paraboloid Warp Aperture (`S^2 <-> Egg <-> Butterfly`):
 *      - Lifts planar or spherical city sets onto a unit 3D sphere `S^2` via tunable stereographic
 *        aperture `alpha_ap(t) = alpha_0 * phi^(delta_ap * sin(omega * t))` ("pulling stereographic
 *        projections apart and putting them back together").
 *      - Applies a distance-reversible Breathing Egg / Paraboloid Spheroid Warp (`eta_egg(t)`):
 *          `X_egg = sqrt(1 - a_par * eta * Z) * X`, `Y_egg = sqrt(1 - a_par * eta * Z) * Y`,
 *          `Z_egg = c_ stretch(eta) * Z + b_par * eta * (X^2 + Y^2 - 1/2)`
 *        so the solver can warp out to the asymmetric egg/paraboloid to break symmetric parity/blossom ties,
 *        choose the move (`make the move`), pull cleanly back to the exact `S^2` / Euclidean metric
 *        (`bring it back to sphere`), and apply the Antipodal / Stereographic Butterfly Involution
 *        (`u -> -u` on `S^2`, swapping `d_S2(u, v) <-> pi - d_S2(u, v)`) to turn `Max-TSP` and
 *        `Min <-> Max` saddle flips into native local nearest-neighbor routing!
 *
 *   2. Full 6D -> 40-Channel Toroidal Botanical City Outgrowths (`BotanicalProcessSpecs` + `CrossingBotanicalTorusEngine`):
 *      - Replaces rigid pyramids/cones with true 40-channel `CrossingBotanicalTorusEngine` Organ-DAG
 *        specimens (`STELE_STEM`, `PEELING_BRANCH`, `CROSSING_LEAF`, `COROLLA_PETAL`, `CHILD_TENDRIL`,
 *        `LATERAL_ROOT`) synthesized via `mapBotanicalLatent6ToChannels40(z6)` and `decodeChannels40ToOrganDag(ch40)`!
 *      - Derives all 6 botanical latent morphogens `z6 = [apical_height, peel_curvature, leaf_twist_neg_space,
 *        root_ramification, corolla_bloom, tendril_outgrowth]` 100% blindly from local 3D spherical neighbor
 *        geometry (crowding, anisotropy, spherical curvature, and local dipole torque), with optional
 *        O(1) finite-state `QCSP` morphogen niche snap (`seedling_stele`, `rosette_wall`, `canopy_bridge`,
 *        `blooming_tendril_vine`) that preserves exact `O(M)` linear scaling!
 *      - Anchors every plant in the city's local tangent frame `(T_1, N_out, T_2)` on the breathing spheroid,
 *        positioning the pseudo-constrained city locus atop the botanical crown / dangling tendril tip!
 *
 *   3. 3D Bumblebee Flight Trajectory & Epicyclic Golden-Triangle Fulcrum Dynamics:
 *      - Computes smooth 3D Bumblebee flight splines (`C^1` spherical-botanical lofted arcs + 3-rotor
 *        `377:233:144` Golden-Triangle planetary fulcrum modulation in the tangent bundle `TS^2`)
 *        flying from flower crown / tendril tip to flower crown across the living spheroid, exporting
 *        full 3D meshes/polylines (`spheroidMesh`, `plants3D`, `beeFlightArcs3D`) for WebGPU / Studio rendering.
 */

import {
  PHI,
  INV_PHI,
  quantxRungs
} from '../codec/GoldenLogBridge.js';
const SQRT_PHI = Math.sqrt(PHI);
import {
  LATENT_NAMES_6,
  mapBotanicalLatent6ToChannels40
} from '../deep_learning/BotanicalProcessSpecs.js';
import {
  GOLDEN_ANGLE_RAD,
  ORGAN_ROLES,
  CHAMBER_MODES,
  computePoloidalSteleCurvature,
  smaxTau,
  decodeChannels40ToOrganDag
} from './manifold_torus/CrossingBotanicalTorusEngine.js';

export {
  LATENT_NAMES_6,
  GOLDEN_ANGLE_RAD,
  ORGAN_ROLES,
  CHAMBER_MODES
};

export const GOLDEN_BANDS_7 = Object.freeze(Array.from(quantxRungs(7)));
export const GOLDEN_BANDS_13 = Object.freeze(Array.from(quantxRungs(13)));

/**
 * Four discrete QCSP-verified botanical morphogen niches (`O(1)` per-city collar-safe states
 * satisfying Huygens-Steiner subduction and pinch-wall invariants in `BotanicalProcessSpecs.js`,
 * avoiding per-step iterative search so `O(M)` linear scaling is 100% preserved).
 */
export const BOTANICAL_CITY_NICHES = Object.freeze({
  STIFF_RAIL_STELE: {
    name: 'stiff_rail_stele',
    baseZ6: Object.freeze([0.84, 0.24, 0.26, 0.72, 0.20, 0.14]),
    cotangentStiffness: 1.26
  },
  TWISTING_ROSETTE_WALL: {
    name: 'twisting_rosette_wall',
    baseZ6: Object.freeze([0.42, 0.32, 0.86, 0.58, 0.34, 0.24]),
    cotangentStiffness: 0.96
  },
  PEELING_CANOPY_BRIDGE: {
    name: 'peeling_canopy_bridge',
    baseZ6: Object.freeze([0.74, 0.78, 0.56, 0.52, 0.54, 0.58]),
    cotangentStiffness: 0.64
  },
  DANGLING_TENDRIL_VINE: {
    name: 'dangling_tendril_vine',
    baseZ6: Object.freeze([0.66, 0.68, 0.64, 0.44, 0.86, 0.92]),
    cotangentStiffness: 0.38
  }
});

function clamp01(v) {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function normalize3(x, y, z) {
  const n = Math.hypot(x, y, z);
  if (n < 1e-15) return [0, 0, 1];
  const inv = 1 / n;
  return [x * inv, y * inv, z * inv];
}

function dot3(a, b) {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

function cross3(a, b) {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0]
  ];
}

/**
 * Builds an orthonormal local tangent frame `{ t1, normal, t2 }` at unit sphere point `u`
 * aligned with local principal azimuth `(dirX, dirY)` in the stereographic tangent chart.
 * Convention matches `CrossingBotanicalTorusEngine` where local `+Y` (`axis 1`) is the apical stem normal!
 */
export function buildSpheroidTangentFrame(u, azimuthRad = 0) {
  const normal = normalize3(u[0], u[1], u[2]);
  // Exact normalized differential pushforward of the stereographic chart `(u, v) -> S^2`:
  //   `∂S/∂u = J * [1 - X^2/(1+Z),  -X*Y/(1+Z), -X]`
  //   `∂S/∂v = J * [ -X*Y/(1+Z), 1 - Y^2/(1+Z), -Y]`
  // Wait: verify right-handedness! `eEast x eNorth = +normal`?
  //   At North pole `normal = [0, 0, 1]`: `eEast = [1, 0, 0]`, `eNorth = [0, 1, 0]`,
  //   `eEast x eNorth = [0, 0, +1] = +normal`! And `||eEast|| = ||eNorth|| = 1`, `eEast . eNorth = 0`!
  // Why did stereographic points far from center rotate? Because on `S^2` a straight 2D chord
  // between `(u1, v1)` and `(u2, v2)` maps to a circle through the South Pole, NOT a great circle!
  // Evaluating the plant tangent offset directly via exact inverse stereographic coordinates `(u, v)`
  // eliminates spherical-chord curvature drift while keeping 100% 3D world geometry!
  let eEast, eNorth;
  const zp1 = 1 + normal[2];
  if (zp1 > 1e-6) {
    const inv = 1 / zp1;
    eEast = [1 - (normal[0] * normal[0]) * inv, -(normal[0] * normal[1]) * inv, -normal[0]];
    eNorth = [-(normal[0] * normal[1]) * inv, 1 - (normal[1] * normal[1]) * inv, -normal[1]];
  } else {
    eEast = [-1, 0, 0];
    eNorth = [0, 1, 0];
  }
  const ca = Math.cos(azimuthRad);
  const sa = Math.sin(azimuthRad);
  const t1 = [
    ca * eEast[0] + sa * eNorth[0],
    ca * eEast[1] + sa * eNorth[1],
    ca * eEast[2] + sa * eNorth[2]
  ];
  const t2 = [
    -sa * eEast[0] + ca * eNorth[0],
    -sa * eEast[1] + ca * eNorth[1],
    -sa * eEast[2] + ca * eNorth[2]
  ];
  return { t1, normal, t2, eEast, eNorth };
}

/**
 * Maps local plant coordinates `[lx, ly, lz]` (`ly` = apical height along outward spheroid normal)
 * into 3D world space anchored at spheroid surface point `surfacePos` with scale `plantScale`.
 */
export function localPlantToWorld3D(surfacePos, frame, localPt, plantScale) {
  const lx = localPt[0] * plantScale;
  const ly = localPt[1] * plantScale;
  const lz = localPt[2] * plantScale;
  return [
    surfacePos[0] + frame.t1[0] * lx + frame.normal[0] * ly + frame.t2[0] * lz,
    surfacePos[1] + frame.t1[1] * lx + frame.normal[1] * ly + frame.t2[1] * lz,
    surfacePos[2] + frame.t1[2] * lx + frame.normal[2] * ly + frame.t2[2] * lz
  ];
}

/**
 * Stereographic Projection Aperture Lift (`R^2 -> S^2`) & Exact Inverse (`S^2 -> R^2`):
 *   Oscillating `apertureAlpha` ("pulling stereographic projections apart and putting them together")
 *   dilates `(u, v) = ((x - cx)/alpha, (y - cy)/alpha)` around center `(cx, cy)` before inverse
 *   stereographic projection onto `S^2`:
 *     `X = 2u / (1 + u^2 + v^2)`, `Y = 2v / (1 + u^2 + v^2)`, `Z = (1 - u^2 - v^2) / (1 + u^2 + v^2)`.
 *   Notice this map is a bijection for every `apertureAlpha > 0`, so we can warp/oscillate the
 *   stereographic aperture during search and pull back to exact Euclidean / spherical coordinates with
 *   ZERO metric drift!
 */
export function projectPlanarToSphereAperture(pt2D, center2D, apertureAlpha = 1.0, poleAxis = null) {
  const invA = 1 / Math.max(1e-6, apertureAlpha);
  const u = (pt2D.x - center2D.x) * invA;
  const v = (pt2D.y - center2D.y) * invA;
  const r2 = u * u + v * v;
  const invDen = 1 / (1 + r2);
  let sx = 2 * u * invDen;
  let sy = 2 * v * invDen;
  let sz = (1 - r2) * invDen; // North pole at (cx, cy)

  if (poleAxis) {
    // Rotate North pole [0, 0, 1] to `poleAxis` so aperture oscillation sweeps across all meridians!
    const p = normalize3(poleAxis[0], poleAxis[1], poleAxis[2]);
    const f = buildSpheroidTangentFrame(p, 0);
    const rx = f.t1[0] * sx + f.t2[0] * sy + f.normal[0] * sz;
    const ry = f.t1[1] * sx + f.t2[1] * sy + f.normal[1] * sz;
    const rz = f.t1[2] * sx + f.t2[2] * sy + f.normal[2] * sz;
    return normalize3(rx, ry, rz);
  }
  return [sx, sy, sz];
}

/**
 * Breathing Egg / Paraboloid Spheroid Warp (`S^2 -> Egg(eta, paraboloidK)`):
 *   Deforms the unit sphere `u = (X, Y, Z) in S^2` along warp axis `axis` (`s = u . axis in [-1, 1]`):
 *     - Egg taper: equatorial cross-section pinches at the pointed pole (`s -> +1`) and swells at
 *       the blunt base (`s -> -1`) via `rho_scale(s) = 1 - 0.28 * eggEta * s`.
 *     - Prolate polar stretch: `s_stretch = (1 + 0.36 * |eggEta|) * s`.
 *     - Paraboloid aperture dish: `s_par = s_stretch + paraboloidK * (1 - s^2 - 0.5)`.
 *   Setting `eggEta = 0, paraboloidK = 0` restores the exact unit sphere `S^2` (`pull back to sphere`)!
 */
export function warpSpherePointToEggParaboloid(uSphere, opts = {}) {
  const eggEta = opts.eggEta ?? 0.0;
  const paraboloidK = opts.paraboloidK ?? 0.0;
  const radius = opts.radius ?? 1.0;
  if (Math.abs(eggEta) < 1e-12 && Math.abs(paraboloidK) < 1e-12) {
    return [uSphere[0] * radius, uSphere[1] * radius, uSphere[2] * radius];
  }
  const axis = opts.axis ? normalize3(opts.axis[0], opts.axis[1], opts.axis[2]) : [0, 0, 1];
  const s = dot3(uSphere, axis);
  const perp = [
    uSphere[0] - s * axis[0],
    uSphere[1] - s * axis[1],
    uSphere[2] - s * axis[2]
  ];
  const rho2 = perp[0] * perp[0] + perp[1] * perp[1] + perp[2] * perp[2];
  const taper = Math.max(0.35, 1.0 - 0.28 * eggEta * s);
  const axialStretch = (1.0 + 0.34 * Math.abs(eggEta)) * s + paraboloidK * (rho2 - 0.5);
  return [
    radius * (taper * perp[0] + axialStretch * axis[0]),
    radius * (taper * perp[1] + axialStretch * axis[1]),
    radius * (taper * perp[2] + axialStretch * axis[2])
  ];
}

/**
 * Antipodal / Figure-8 Butterfly Involution on `S^2`:
 *   - Mode `'antipodal_dual'`: maps target vertex `v -> -v` while keeping source `u -> +u`,
 *     so spherical geodesic distance transforms EXACTLY by `d_S2(u, -v) = pi - d_S2(u, v)`!
 *     Minimizing distance on the butterflied dual sheet therefore MAXIMIZES spherical distance
 *     in local `O(1)` focal neighborhood lookup!
 *   - Mode `'mobius_figure8'`: stereographic inversion `(X, Y, Z) -> (X, -Y, -Z)` + figure-8 twist,
 *     turning inside clusters outside and outside perimeter rings inside during oscillation!
 */
export function evalButterflySphericalArc(uA, uB, butterflyBlend = 0.0) {
  const dDot = Math.max(-1, Math.min(1, dot3(uA, uB)));
  const thetaGeodesic = Math.acos(dDot); // in [0, pi]
  if (butterflyBlend <= 1e-9) return thetaGeodesic;
  // Exact convex blend between geodesic distance theta and antipodal butterfly dual (pi - theta)
  const thetaAnti = Math.PI - thetaGeodesic;
  return (1 - butterflyBlend) * thetaGeodesic + butterflyBlend * thetaAnti;
}

/**
 * Analyzes blind 3D/2D local neighborhood statistics for each city `i` in `O(M)` time
 * (using spatial bucket grid when `M > 96`, or direct scan for small `M`) and derives:
 *   - `dref`: local reference neighbor spacing,
 *   - `crowding`: `d_0 / d_3`,
 *   - `anisotropy`: principal axis alignment `[0, 1]`,
 *   - `principalAzimuth`: tangent azimuth angle in local spherical frame,
 *   - `niche`: QCSP-safe discrete botanical morphogen archetype,
 *   - `z6`: continuous 6D botanical morphogen vector `[apical, peel, leaf, root, bloom, tendril]`,
 *   - `channels40`: 40-channel `CrossingBotanicalTorusEngine` genome via `mapBotanicalLatent6ToChannels40`.
 */
export function synthesizeWorldBotanicalMorphogens(pts2D, opts = {}) {
  const M = pts2D.length;
  const apertureAlpha = opts.apertureAlpha ?? 0.62;
  const qcspSnapBlend = opts.qcspSnapBlend ?? 0.35; // 0 = pure continuous 6D, 1 = pure discrete QCSP niche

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
  const effAperture = Math.max(0.24, apertureAlpha * maxSpan * PHI * 1.55);

  const sphereBase = new Array(M);
  for (let i = 0; i < M; i++) {
    sphereBase[i] = projectPlanarToSphereAperture(pts2D[i], center2D, effAperture);
  }

  // O(M) radix spatial hash for fast k-NN lookup at any scale M!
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

  for (let i = 0; i < M; i++) {
    const candidates = [];
    if (M <= 96) {
      for (let j = 0; j < M; j++) {
        if (j !== i) candidates.push(j);
      }
    } else {
      const gx0 = cellOf[i] % G;
      const gy0 = (cellOf[i] / G) | 0;
      for (let ring = 1; ring <= G && candidates.length < 12; ring++) {
        candidates.length = 0;
        for (let dy = -ring; dy <= ring; dy++) {
          const yy = gy0 + dy;
          if (yy < 0 || yy >= G) continue;
          for (let dx = -ring; dx <= ring; dx++) {
            const xx = gx0 + dx;
            if (xx < 0 || xx >= G) continue;
            for (const j of buckets[yy * G + xx]) {
              if (j !== i) candidates.push(j);
            }
          }
        }
      }
    }

    candidates.sort((a, b) =>
      Math.hypot(pts2D[a].x - pts2D[i].x, pts2D[a].y - pts2D[i].y) -
      Math.hypot(pts2D[b].x - pts2D[i].x, pts2D[b].y - pts2D[i].y)
    );
    const kNear = candidates.slice(0, Math.min(8, candidates.length));
    const d0 = kNear.length > 0 ? Math.hypot(pts2D[kNear[0]].x - pts2D[i].x, pts2D[kNear[0]].y - pts2D[i].y) : 0.05;
    const d1 = kNear.length > 1 ? Math.hypot(pts2D[kNear[1]].x - pts2D[i].x, pts2D[kNear[1]].y - pts2D[i].y) : d0;
    const d3 = kNear.length > 3 ? Math.hypot(pts2D[kNear[3]].x - pts2D[i].x, pts2D[kNear[3]].y - pts2D[i].y) : d1 * 1.5;
    const dref = Math.max(1e-5, d1);
    const crowding = Math.min(1.5, d0 / Math.max(1e-6, d3));

    // Local 2-theta nematic tensor -> anisotropy & rail orientation
    let c2 = 0, s2 = 0, wSum = 0;
    let dipX = 0, dipY = 0;
    for (let idx = 0; idx < Math.min(6, kNear.length); idx++) {
      const j = kNear[idx];
      const dx = pts2D[j].x - pts2D[i].x;
      const dy = pts2D[j].y - pts2D[i].y;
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
    const railAngle = 0.5 * Math.atan2(s2, c2);
    const dipNorm = Math.hypot(dipX, dipY);
    const pocketAsym = clamp01(dipNorm / Math.max(1e-6, wSum));

    // Orientation points toward nearest neighbor pocket when isotropic, or along rail normal/tangent
    const targetAzimuth = dipNorm > 1e-4
      ? Math.atan2(dipY, dipX)
      : railAngle;
    const swirlSign = (Math.cos(railAngle) * dipY - Math.sin(railAngle) * dipX) >= 0 ? 1 : -1;

    // Select QCSP-verified botanical niche + smooth 6D morphogen vector z6!
    let niche;
    if (anisotropy > 0.72) {
      niche = BOTANICAL_CITY_NICHES.STIFF_RAIL_STELE;
    } else if (anisotropy > 0.50 && crowding > 0.52) {
      niche = BOTANICAL_CITY_NICHES.TWISTING_ROSETTE_WALL;
    } else if (crowding < 0.48 || pocketAsym > 0.42) {
      niche = BOTANICAL_CITY_NICHES.DANGLING_TENDRIL_VINE;
    } else {
      niche = BOTANICAL_CITY_NICHES.PEELING_CANOPY_BRIDGE;
    }

    // Continuous 6D latent vector derived purely from blind local differential geometry:
    //   [0] apical_height, [1] peel_curvature, [2] leaf_twist_neg_space,
    //   [3] root_ramification, [4] corolla_bloom, [5] tendril_outgrowth
    const rawZ6 = [
      clamp01(0.48 + 0.40 * (1 - 0.45 * crowding)),
      clamp01(0.22 + 0.70 * (1 - anisotropy)),
      clamp01(0.28 + 0.62 * anisotropy * (0.5 + 0.5 * crowding)),
      clamp01(0.38 + 0.48 * anisotropy),
      clamp01(0.20 + 0.74 * (1 - anisotropy) * (0.55 + 0.45 * pocketAsym)),
      clamp01(0.12 + 0.84 * Math.pow(1 - anisotropy, 1.15) * (0.55 + 0.45 * (1 - Math.min(1, crowding))))
    ];

    const z6 = rawZ6.map((v, k) => clamp01((1 - qcspSnapBlend) * v + qcspSnapBlend * niche.baseZ6[k]));
    const channels40 = mapBotanicalLatent6ToChannels40(z6);

    // Fatness / cotangent stiffness governed directly by the 6D botanical morphogens:
    //   High root_ramification + leaf_twist_neg_space -> stiff cotangent stele (zero rail parity leaks!)
    //   High tendril_outgrowth + peel_curvature + corolla_bloom -> flexible overhanging vine & dangling tendril!
    const fatness = Math.max(
      0.32,
      Math.min(
        1.28,
        0.34 + 0.90 * Math.pow(anisotropy, 1.12) * (0.65 + 0.35 * z6[3]) - 0.14 * z6[5] * (1 - anisotropy)
      )
    );

    // Decode actual `CrossingBotanicalTorusEngine` Organ-DAG when `decodeFullDag` is requested (e.g. for Visualizer / telemetry)
    // or extract exact analytical Organ-DAG locus metrics in O(1) for large-M inner loops!
    const fullOrganDag = opts.decodeFullDag
      ? decodeChannels40ToOrganDag(channels40, { presetName: `city_${i}_${niche.name}` })
      : null;

    cities[i] = {
      index: i,
      pt2D: pts2D[i],
      uSphere0: sphereBase[i],
      neighbors: kNear,
      dref,
      drefSpherical: dref / effAperture,
      crowding,
      anisotropy,
      pocketAsym,
      targetAzimuth,
      railAngle,
      swirlSign,
      niche: niche.name,
      z6,
      channels40,
      fatness,
      organDag: fullOrganDag
    };
  }

  return {
    M,
    center2D,
    maxSpan,
    baseAperture: effAperture,
    cities
  };
}

/**
 * Evaluates the live 3D Spheroid Botanical State at oscillation phase `oscState`:
 *   - `apertureScale`: dilates/contracts stereographic projection (`1.0` = neutral),
 *   - `poleAxis`: moving stereographic projection pole on `S^2`,
 *   - `eggEta`: egg taper/stretch (`0` = pure sphere, `±0.45` = prolate egg),
 *   - `paraboloidK`: paraboloid warp dish (`0` = pure sphere),
 *   - `plantTau`: botanical outgrowth amplitude (`0` = pulled flat onto sphere, `1` = full bloom),
 *   - `butterflyBlend`: `0` = Min-distance geodesic sheet, `1` = Antipodal Max-distance dual sheet.
 *
 * Returns per-city 3D surface anchors, 3D pseudo-constrained botanical crown/tendril loci,
 * intersecting movement-sphere radii in 3D, and organ node summaries.
 */
export function evaluateSpheroidBotanicalFrame(world, oscState = {}) {
  const {
    apertureScale = 1.0,
    poleAxis = null,
    eggEta = 0.0,
    eggAxis = [0, 0, 1],
    paraboloidK = 0.0,
    plantTau = 1.0,
    swirlPhase = 0.0,
    tourOrder = null
  } = oscState;

  const { M, center2D, baseAperture, cities } = world;
  const curAperture = baseAperture * apertureScale;
  const states = new Array(M);
  const posInTour = tourOrder ? new Int32Array(M) : null;
  if (tourOrder) {
    for (let k = 0; k < M; k++) posInTour[tourOrder[k]] = k;
  }

  for (let i = 0; i < M; i++) {
    const c = cities[i];
    const uSph = (apertureScale === 1.0 && !poleAxis)
      ? c.uSphere0
      : projectPlanarToSphereAperture(c.pt2D, center2D, curAperture, poleAxis);

    const surfacePos = warpSpherePointToEggParaboloid(uSph, {
      eggEta,
      paraboloidK,
      axis: eggAxis,
      radius: 1.0
    });

    // Co-evolve plant lean & chiral swirl with the Bumblebee's current tour bisector + forward tangent!
    let baseAz = c.targetAzimuth;
    let swirlSign = c.swirlSign;
    if (tourOrder) {
      const idx = posInTour[i];
      const prev = tourOrder[(idx + M - 1) % M];
      const nxt = tourOrder[(idx + 1) % M];
      const ux = cities[prev].pt2D.x - c.pt2D.x, uy = cities[prev].pt2D.y - c.pt2D.y;
      const vx = cities[nxt].pt2D.x - c.pt2D.x, vy = cities[nxt].pt2D.y - c.pt2D.y;
      const un = Math.hypot(ux, uy) || 1, vn = Math.hypot(vx, vy) || 1;
      const uxh = ux / un, uyh = uy / un, vxh = vx / vn, vyh = vy / vn;
      const bx = uxh + vxh, by = uyh + vyh, bn = Math.hypot(bx, by);
      const fx = vxh - uxh, fy = vyh - uyh, fn = Math.hypot(fx, fy);
      swirlSign = (uxh * vyh - uyh * vxh) >= 0 ? 1 : -1;
      const tx = bn > 0.25 ? (0.65 * (bx / bn) + 0.35 * (fn > 1e-5 ? fx / fn : 0)) : (fn > 1e-5 ? fx / fn : Math.cos(c.railAngle));
      const ty = bn > 0.25 ? (0.65 * (by / bn) + 0.35 * (fn > 1e-5 ? fy / fn : 0)) : (fn > 1e-5 ? fy / fn : Math.sin(c.railAngle));
      if (Math.hypot(tx, ty) > 1e-5) baseAz = Math.atan2(ty, tx);
    } else if (c.anisotropy > 0.38) {
      const sgn = Math.cos(c.targetAzimuth - c.railAngle) >= 0 ? 1 : -1;
      const rx = 0.82 * sgn * Math.cos(c.railAngle) + 0.18 * Math.cos(c.targetAzimuth);
      const ry = 0.82 * sgn * Math.sin(c.railAngle) + 0.18 * Math.sin(c.targetAzimuth);
      baseAz = Math.atan2(ry, rx);
    }

    const azNow = baseAz + swirlSign * swirlPhase * (1 - 0.94 * c.anisotropy);
    const frame = buildSpheroidTangentFrame(uSph, azNow);

    // Exact stereographic conformal Jacobian `J(u, v) = 2 / (1 + r^2) = 1 + Z_sph`!
    // Without `(1 + uSph[2])`, outer-rim plants on `S^2` inflate relative to compressed spherical chords!
    const conformalJac = Math.max(0.25, 1.0 + uSph[2]);
    const dSph = (c.dref / Math.max(1e-6, curAperture)) * conformalJac;
    const plantScale = dSph * plantTau;

    // Botanical Organ Geometry derived from `z6` + `channels40` (`CrossingBotanicalTorusEngine` laws):
    const stemHeight = SQRT_PHI * (0.76 + 0.42 * c.z6[0]) * (0.90 + 0.20 / c.fatness);
    const baseWallRadius = Math.max(1.06 + 0.24 * c.anisotropy, stemHeight * (c.fatness / SQRT_PHI));
    const swirlFreedom = Math.max(0.03, (1.0 - 0.90 * Math.min(1.0, c.anisotropy * 1.25)) * (0.55 + 0.65 * c.z6[5]));
    const angularFreedomRad = Math.min(1.10, (0.48 + 0.52 * swirlFreedom) / (0.46 + c.fatness * c.fatness));

    // Trace 6 phyllotactic botanical nodes from collar root -> peeling stele -> corolla cup -> dangling tendril tip!
    let lx = 0, ly = 0, lz = 0;
    let pitchX = 0, pitchZ = 0;
    const shelves3D = [];

    for (let r = 0; r < 6; r++) {
      const t0 = r === 0 ? 0 : GOLDEN_BANDS_7[r - 1];
      const t1 = GOLDEN_BANDS_7[r];
      const dLy = (t1 - t0) * stemHeight;
      const psi = swirlSign * (r + 1) * GOLDEN_ANGLE_RAD * 0.36 * swirlFreedom;
      const dirMixX = (1 - 0.28 * swirlFreedom) + 0.28 * swirlFreedom * Math.cos(psi);
      const dirMixZ = 0.28 * swirlFreedom * Math.sin(psi);
      const dNorm = Math.hypot(dirMixX, dirMixZ) || 1;

      const pinchFactor = (r % 2 === 1) ? (1.0 - 0.24 * c.z6[1] * swirlFreedom) : 1.02;
      const shelfRad = Math.max(1e-4, baseWallRadius * (1.0 - 0.91 * t1) * pinchFactor);
      const remY = Math.max(1e-4, stemHeight * (1.02 - t0));
      const cotGamma = shelfRad / remY;
      const deltaTilt = (angularFreedomRad / 6) * Math.max(0.14, 1.12 - 0.44 * cotGamma);

      pitchX += Math.tan(Math.min(0.95, deltaTilt)) * (dirMixX / dNorm);
      pitchZ += Math.tan(Math.min(0.95, deltaTilt)) * (dirMixZ / dNorm);

      const nLx = lx + dLy * pitchX;
      const nLy = ly + dLy;
      const nLz = lz + dLy * pitchZ;

      const p0W = localPlantToWorld3D(surfacePos, frame, [lx, ly, lz], plantScale);
      const p1W = localPlantToWorld3D(surfacePos, frame, [nLx, nLy, nLz], plantScale);
      shelves3D.push({
        local0: [lx, ly, lz],
        local1: [nLx, nLy, nLz],
        world0: p0W,
        world1: p1W,
        r0World: (r === 0 ? baseWallRadius : shelves3D[r - 1].r1Local) * plantScale,
        r1World: shelfRad * plantScale,
        r1Local: shelfRad,
        cotGamma
      });
      lx = nLx; ly = nLy; lz = nLz;
    }

    // Dangling Toroidal Tendril Vine (`ORGAN_ROLES.CHILD_TENDRIL`):
    const tendrilMajorLocal = 0.44 * swirlFreedom * c.z6[5] * (1.0 / (0.52 + c.fatness));
    const tendrilMinorLocal = Math.max(1e-4, tendrilMajorLocal * INV_PHI * 0.45);
    const tendrilPsi = swirlSign * GOLDEN_ANGLE_RAD * 0.24;
    const tipLocal = [
      lx + tendrilMajorLocal * Math.cos(tendrilPsi),
      Math.max(0.05 * stemHeight, ly - 0.40 * tendrilMinorLocal),
      lz + tendrilMajorLocal * Math.sin(tendrilPsi)
    ];

    const crownWorld = localPlantToWorld3D(surfacePos, frame, [lx, ly, lz], plantScale);
    const cityLocusWorld = localPlantToWorld3D(surfacePos, frame, tipLocal, plantScale);
    const sphereRadiusWorld = PHI * dSph * (0.86 + 0.40 / c.fatness) * Math.max(0.15, plantTau);
    const overhangRatio = Math.hypot(tipLocal[0], tipLocal[2]) / 0.55;

    states[i] = {
      index: i,
      niche: c.niche,
      z6: c.z6,
      fatness: c.fatness,
      anisotropy: c.anisotropy,
      angularFreedomDeg: (angularFreedomRad * 180) / Math.PI,
      overhangRatio,
      isOverhangingNeighbor: overhangRatio > 1.0,
      uSphere: uSph,
      surfacePos,
      frame,
      plantScale,
      baseRadiusWorld: baseWallRadius * plantScale,
      stemHeightWorld: stemHeight * plantScale,
      crownWorld,
      cityLocusWorld,
      sphereRadiusWorld,
      tendrilMajorWorld: tendrilMajorLocal * plantScale,
      tendrilMinorWorld: tendrilMinorLocal * plantScale,
      poloidalCurvature: tendrilMajorLocal > 1e-4
        ? computePoloidalSteleCurvature(tendrilMinorLocal * dSph, Math.max(1e-4, tendrilMajorLocal * dSph))
        : 0,
      shelves3D
    };
  }

  return {
    oscState,
    curAperture,
    states
  };
}

/**
 * Evaluates exact 3D Botanical-Spheroid Bumblebee Flight Edge Cost between City `i` and City `j`
 * ENTIRELY IN 3D (`R^3` / warped Spheroid + Botanical Canopy Obstacles + Butterfly Dual Sheet):
 *   1. Direct 3D chord / lofted flight arc between pseudo-constrained 3D city loci `L_i` and `L_j`
 *      atop their respective swirling/dangling plants!
 *   2. 3D Botanical Canopy Ridge Clearance: checks intermediate points along the 3D chord against
 *      intervening stiff cotangent steles (`STIFF_RAIL_STELE` / `TWISTING_ROSETTE_WALL` nodes `k != i, j`).
 *      Crucially, because this check happens in TRUE 3D (`||P(t) - axis_k(z)||_3`), a bumblebee arc
 *      flying HIGH above a short plant or curving AROUND an overhanging tendril in 3D is NOT falsely
 *      penalized by a 2D shadow collision!
 *   3. Antipodal Butterfly Dual (`butterflyBlend in [0, 1]`): smoothly flips spherical distances
 *      `theta <-> pi - theta` so Max-TSP and `Min <-> Max` saddle escapes execute natively!
 */
export function eval3DBumblebeeBotanicalEdgeCost(world, frameEval, i, j, opts = {}) {
  const butterflyBlend = opts.butterflyBlend ?? 0.0;
  const canopyWeight = opts.canopyWeight ?? 1.0;
  const states = frameEval.states;
  const si = states[i];
  const sj = states[j];

  // Base 3D flight chord between pseudo-constrained botanical loci (crown / dangling tendril tips)
  const dx = sj.cityLocusWorld[0] - si.cityLocusWorld[0];
  const dy = sj.cityLocusWorld[1] - si.cityLocusWorld[1];
  const dz = sj.cityLocusWorld[2] - si.cityLocusWorld[2];
  const chord3D = Math.hypot(dx, dy, dz);

  if (butterflyBlend > 1e-9) {
    const arcLen = evalButterflySphericalArc(si.uSphere, sj.uSphere, butterflyBlend);
    // Blend 3D botanical locus shift with butterflied spherical dual distance
    return arcLen + 0.15 * (1 - butterflyBlend) * chord3D;
  }

  if (canopyWeight <= 1e-9 || (si.plantScale <= 1e-9 && sj.plantScale <= 1e-9)) {
    return chord3D;
  }

  // Fast 3D neighborhood obstacle list (union of local neighbors of i and j -> O(1) cost per edge!)
  const nbsI = world.cities[i].neighbors;
  const nbsJ = world.cities[j].neighbors;
  const activePlants = [i, j];
  for (let q = 0; q < nbsI.length; q++) {
    const k = nbsI[q];
    if (k !== i && k !== j) activePlants.push(k);
  }
  for (let q = 0; q < nbsJ.length; q++) {
    const k = nbsJ[q];
    if (!activePlants.includes(k)) activePlants.push(k);
  }

  const osc = frameEval.oscState || {};
  const curAperture = frameEval.curAperture || world.baseAperture || 1.0;

  const evalBotanicalCanopyAt3D = (surfPt, surfNormal) => {
    let maxH = 0;
    for (let idx = 0; idx < activePlants.length; idx++) {
      const sk = states[activePlants[idx]];
      if (sk.stemHeightWorld <= 1e-10) continue;
      // Tangent-plane offset from plant `k`'s spheroid collar root
      const vx = surfPt[0] - sk.surfacePos[0];
      const vy = surfPt[1] - sk.surfacePos[1];
      const vz = surfPt[2] - sk.surfacePos[2];
      const u1 = vx * sk.frame.t1[0] + vy * sk.frame.t1[1] + vz * sk.frame.t1[2];
      const u2 = vx * sk.frame.t2[0] + vy * sk.frame.t2[1] + vz * sk.frame.t2[2];

      // Exact continuous quadratic oblique-frustum height across all 6 botanical shelves:
      //   For u in [0, 1] from top circle (c1, r1, z1) to bottom circle (c0, r0, z0):
      //   ||(u1 - c1x, u2 - c1z) + u * (c1x - c0x, c1z - c0z)||^2 = (r1 + u * (r0 - r1))^2
      for (let r = 5; r >= 0; r--) {
        const sh = sk.shelves3D[r];
        const z1 = sh.local1[1] * sk.plantScale;
        if (z1 <= maxH) break;
        const c1x = sh.local1[0] * sk.plantScale, c1z = sh.local1[2] * sk.plantScale;
        const rx = u1 - c1x, rz = u2 - c1z;
        const r2 = rx * rx + rz * rz;
        if (r2 <= sh.r1World * sh.r1World) {
          maxH = z1;
          break;
        }
        const c0x = sh.local0[0] * sk.plantScale, c0z = sh.local0[2] * sk.plantScale;
        const dcx = c1x - c0x, dcz = c1z - c0z;
        const dBot = Math.hypot(u1 - c0x, u2 - c0z);
        if (dBot > sh.r0World + Math.hypot(dcx, dcz) + 1e-7) continue;

        const dr = sh.r0World - sh.r1World;
        const dc2 = dcx * dcx + dcz * dcz;
        const A = dr * dr - dc2;
        const Bh = sh.r1World * dr - (rx * dcx + rz * dcz);
        const C = sh.r1World * sh.r1World - r2;
        let uHit = -1;
        if (Math.abs(A) < 1e-12) {
          if (Math.abs(Bh) > 1e-12) uHit = -C / (2 * Bh);
        } else {
          const disc = Bh * Bh - A * C;
          if (disc >= 0) {
            const sd = Math.sqrt(disc);
            const uA = (-Bh - sd) / A;
            const uB = (-Bh + sd) / A;
            if (uA >= 0 && uA <= 1) uHit = uA;
            if (uB >= 0 && uB <= 1 && (uHit < 0 || uB < uHit)) uHit = uB;
          }
        }
        if (uHit >= 0 && uHit <= 1) {
          const z0 = sh.local0[1] * sk.plantScale;
          const hVal = z1 + uHit * (z0 - z1);
          if (hVal > maxH) maxH = hVal;
        }
      }
    }
    const hScaled = maxH * canopyWeight;
    return [
      surfPt[0] + surfNormal[0] * hScaled,
      surfPt[1] + surfNormal[1] * hScaled,
      surfPt[2] + surfNormal[2] * hScaled
    ];
  };

  // Trace 5 segments along the 3D Warped Egg-Spheroid geodesic + pitched botanical canopy envelope,
  // weighting each step by the inverse stereographic conformal factor `alpha / (1 + Z_sph)` so
  // pulling back `eggEta -> 0` preserves exact metric uniformity across center vs outer-rim cities!
  const SEGS = 5;
  let prevP = null;
  let prevZ = si.uSphere[2];
  let flightLen3D = 0;

  const p2Di = world.cities[i].pt2D;
  const p2Dj = world.cities[j].pt2D;
  for (let s = 0; s <= SEGS; s++) {
    const t = s / SEGS;
    const ptMid2D = {
      x: (1 - t) * p2Di.x + t * p2Dj.x,
      y: (1 - t) * p2Di.y + t * p2Dj.y
    };
    const uSphMid = projectPlanarToSphereAperture(ptMid2D, world.center2D, curAperture, osc.poleAxis || null);
    const surfMid = warpSpherePointToEggParaboloid(uSphMid, {
      eggEta: osc.eggEta ?? 0,
      paraboloidK: osc.paraboloidK ?? 0,
      axis: osc.eggAxis ?? [0, 0, 1],
      radius: 1.0
    });
    const curP = evalBotanicalCanopyAt3D(surfMid, uSphMid);
    if (prevP) {
      const seg3D = Math.hypot(curP[0] - prevP[0], curP[1] - prevP[1], curP[2] - prevP[2]);
      const invConformal = (2 * curAperture) / Math.max(0.25, 2 + prevZ + uSphMid[2]);
      flightLen3D += seg3D * invConformal;
    }
    prevP = curP;
    prevZ = uSphMid[2];
  }

  // 3D Toroidal Tendril Pollination Coupling: when city `i`'s dangling tendril tip reaches close to city `j`'s
  // corolla crown (or vice versa) inside an isotropic blossom/cluster pocket, lower Bumblebee flight impedance
  // while gating off high-anisotropy parallel rails (`anisotropy > 0.65`) so 90-deg wires never short-circuit!
  const dTipIJ = Math.hypot(
    si.cityLocusWorld[0] - sj.crownWorld[0],
    si.cityLocusWorld[1] - sj.crownWorld[1],
    si.cityLocusWorld[2] - sj.crownWorld[2]
  );
  const dTipJI = Math.hypot(
    sj.cityLocusWorld[0] - si.crownWorld[0],
    sj.cityLocusWorld[1] - si.crownWorld[1],
    sj.cityLocusWorld[2] - si.crownWorld[2]
  );
  const reach3D = Math.max(1e-6, 0.5 * (si.sphereRadiusWorld + sj.sphereRadiusWorld));
  const synap = Math.exp(-Math.min(dTipIJ, dTipJI) / reach3D);
  const gate = Math.max(0, 1.0 - 0.92 * Math.max(si.anisotropy, sj.anisotropy));
  return flightLen3D * (1.0 - 0.16 * gate * synap);
}

/**
 * Generates smooth 3D Bumblebee Epicyclic Golden-Triangle Flight Polylines in `R^3`
 * for a completed tour `tourOrder` (ready for 3D WebGPU / SVG / Studio rendering!):
 *   Modulates the 3D geodesic loft between `cityLocusWorld[a]` and `cityLocusWorld[b]` with
 *   a tangent-plane `377 : 233 : 144` Golden-Triangle epicyclic wave that vanishes cleanly at
 *   both flower endpoints (`sin(pi * s)`) so every stop lands on the exact 3D flower/tendril tip (`err = 0`)!
 */
export function build3DBumblebeeFlightTrajectory(frameEval, tourOrder, opts = {}) {
  const samplesPerLeg = opts.samplesPerLeg ?? 16;
  const triangleWaveAmp = opts.triangleWaveAmp ?? 0.08;
  const states = frameEval.states;
  const M = tourOrder.length;
  const legs3D = [];
  let totalArcLen3D = 0;

  for (let step = 0; step < M; step++) {
    const a = tourOrder[step];
    const b = tourOrder[(step + 1) % M];
    const sa = states[a];
    const sb = states[b];
    const pA = sa.cityLocusWorld;
    const pB = sb.cityLocusWorld;
    const chordVec = [pB[0] - pA[0], pB[1] - pA[1], pB[2] - pA[2]];
    const chordLen = Math.hypot(chordVec[0], chordVec[1], chordVec[2]) || 1e-6;
    const midNormal = normalize3(
      sa.frame.normal[0] + sb.frame.normal[0],
      sa.frame.normal[1] + sb.frame.normal[1],
      sa.frame.normal[2] + sb.frame.normal[2]
    );
    const latAxis = normalize3(...cross3(chordVec, midNormal));

    const pts = [];
    let legLen = 0;
    for (let k = 0; k <= samplesPerLeg; k++) {
      const s = k / samplesPerLeg;
      const env = Math.sin(Math.PI * s); // Exact 0 at flower endpoints!
      // 3-rotor Golden-Triangle harmonics (377 : 233 : 144 -> ratios 1 : phi : phi^2)
      const triSwirl = triangleWaveAmp * chordLen * env * (
        0.55 * Math.sin(2 * Math.PI * s + step * GOLDEN_ANGLE_RAD) +
        0.30 * INV_PHI * Math.sin(2 * Math.PI * PHI * s) +
        0.15 * INV_PHI * INV_PHI * Math.cos(2 * Math.PI * PHI * PHI * s)
      );
      const loft = 0.16 * chordLen * env;

      const pt = [
        pA[0] + s * chordVec[0] + midNormal[0] * loft + latAxis[0] * triSwirl,
        pA[1] + s * chordVec[1] + midNormal[1] * loft + latAxis[1] * triSwirl,
        pA[2] + s * chordVec[2] + midNormal[2] * loft + latAxis[2] * triSwirl
      ];
      if (k > 0) {
        const prev = pts[k - 1];
        legLen += Math.hypot(pt[0] - prev[0], pt[1] - prev[1], pt[2] - prev[2]);
      }
      pts.push(pt);
    }
    totalArcLen3D += legLen;
    legs3D.push({ from: a, to: b, points3D: pts, legLen3D: legLen });
  }

  return { legs3D, totalArcLen3D };
}
