/**
 * ManifoldTorusS3Regressor.js — Differentiable 40D S^3 Polyhedral & Toroidal Manifold Regressor.
 *
 * Fits any input 3D triangle mesh (Wavefront .obj or {positions, indices}) or 3D voxel / SDF
 * matrix (N x N x N) into Numerak's compact 40-channel S^3 Manifold-Torus representation
 * (<= 84 bytes in Pure-Gloat wire format), preserving the chosen polyhedral/toroidal style prior
 * (sharp facets, Hurwitz H4 conformal geometry, 8-Aspect stretches, and 1597/2584-capped harmonics).
 */

import {
  CHANNEL_LAYOUT,
  HUYGENS_STEINER_BUDGET,
  PISANO_THETA_HARMONICS,
  PISANO_PSI_HARMONICS,
  CASSINI_PSI_MODES,
  CASSINI_THETA_MODES,
  CASSINI_PHASES,
  POLYHEDRAL_MODES,
  POLYHEDRAL_PRESET_NAMES,
  buildHurwitzH4Matrix,
  evalAspectPartitionOfUnity,
  evalPolyhedralS3Field,
  evalShellFieldFk,
  evalNegativeSpaceField,
  getPolyhedralModeInfo,
  createPresetChannels
} from './ManifoldTorusGeneralEngine.js';

const TWO_PI = 2.0 * Math.PI;
const TWO_OVER_PI = 2.0 / Math.PI;
const HALF_PI = 0.5 * Math.PI;
const SUBDUCTION_CAP = 0.90 * HUYGENS_STEINER_BUDGET;
const PSI_REG_EPS2 = 0.0625;
const LUCAS_W0 = 1.0 / 58.0;
const LUCAS_W1 = 3.0 / 58.0;
const LUCAS_W2 = 7.0 / 58.0;
const LUCAS_W3 = 47.0 / 58.0;

function clamp(v, lo, hi) {
  return v < lo ? lo : (v > hi ? hi : v);
}

function safeTanh(x) {
  return Math.tanh(clamp(x, -12.0, 12.0));
}

function safeAtan2(y, x) {
  if (Math.abs(x) < 1e-12 && Math.abs(y) < 1e-12) return Math.atan2(y, 1e-12);
  return Math.atan2(y, x);
}

function norm3(x, y, z) {
  const l = Math.hypot(x, y, z);
  return l > 1e-12 ? [x / l, y / l, z / l] : [0, 1, 0];
}

function makeRng(seed = 1618033) {
  let s = (seed >>> 0) || 1;
  return () => {
    s = (Math.imul(1664525, s) + 1013904223) >>> 0;
    return s / 0x100000000;
  };
}

/**
 * Parses a Wavefront .obj text buffer into normalized { positions, indices, bounds }.
 * Supports triangles, quads, convex n-gons (fan triangulated), and negative indices.
 */
export function parseObjMesh(objText, targetRadius = 0.96) {
  const verts = [];
  const indices = [];
  const lines = String(objText || '').split(/\r?\n/);

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line || line.startsWith('#')) continue;
    const parts = line.split(/\s+/);
    if (parts[0] === 'v' && parts.length >= 4) {
      const x = parseFloat(parts[1]);
      const y = parseFloat(parts[2]);
      const z = parseFloat(parts[3]);
      if (Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z)) {
        verts.push(x, y, z);
      }
    } else if (parts[0] === 'f' && parts.length >= 4) {
      const vCount = verts.length / 3;
      const faceIdx = [];
      for (let k = 1; k < parts.length; k++) {
        const rawIdx = parseInt(parts[k].split('/')[0], 10);
        if (!Number.isFinite(rawIdx) || rawIdx === 0) continue;
        const resolved = rawIdx > 0 ? rawIdx - 1 : vCount + rawIdx;
        if (resolved >= 0 && resolved < vCount) faceIdx.push(resolved);
      }
      for (let k = 1; k + 1 < faceIdx.length; k++) {
        indices.push(faceIdx[0], faceIdx[k], faceIdx[k + 1]);
      }
    }
  }

  if (verts.length < 9 || indices.length < 3) {
    throw new Error('OBJ mesh requires at least 3 vertices and 1 triangle face');
  }

  let minX = Infinity, minY = Infinity, minZ = Infinity;
  let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
  for (let i = 0; i < verts.length; i += 3) {
    const x = verts[i], y = verts[i + 1], z = verts[i + 2];
    if (x < minX) minX = x; if (x > maxX) maxX = x;
    if (y < minY) minY = y; if (y > maxY) maxY = y;
    if (z < minZ) minZ = z; if (z > maxZ) maxZ = z;
  }
  const cx = 0.5 * (minX + maxX);
  const cy = 0.5 * (minY + maxY);
  const cz = 0.5 * (minZ + maxZ);
  let maxR = 1e-6;
  for (let i = 0; i < verts.length; i += 3) {
    const r = Math.hypot(verts[i] - cx, verts[i + 1] - cy, verts[i + 2] - cz);
    if (r > maxR) maxR = r;
  }
  const scale = targetRadius / maxR;
  const positions = new Float32Array(verts.length);
  for (let i = 0; i < verts.length; i += 3) {
    positions[i] = (verts[i] - cx) * scale;
    positions[i + 1] = (verts[i + 1] - cy) * scale;
    positions[i + 2] = (verts[i + 2] - cz) * scale;
  }
  return {
    positions,
    indices: new Uint32Array(indices),
    vertexCount: positions.length / 3,
    triangleCount: indices.length / 3,
    bounds: { center: [cx, cy, cz], originalRadius: maxR, scale }
  };
}

/**
 * Computes area-weighted surface points + outward normals and interior/exterior sign probes
 * from a triangle mesh ({ positions, indices }) for 40D S^3 regression.
 */
export function buildRegressionTargetFromMesh(mesh, options = {}) {
  const { positions, indices } = mesh;
  const surfaceCount = Math.max(48, options.surfaceCount ?? 180);
  const volumeCount = Math.max(48, options.volumeCount ?? 140);
  const rng = makeRng(options.seed ?? 4219);
  const triCount = Math.floor(indices.length / 3);

  const areas = new Float64Array(triCount);
  const triNormals = new Float64Array(triCount * 3);
  let totalArea = 0;
  let signedVol6 = 0;

  for (let t = 0; t < triCount; t++) {
    const i0 = indices[t * 3] * 3;
    const i1 = indices[t * 3 + 1] * 3;
    const i2 = indices[t * 3 + 2] * 3;
    const ax = positions[i0], ay = positions[i0 + 1], az = positions[i0 + 2];
    const bx = positions[i1], by = positions[i1 + 1], bz = positions[i1 + 2];
    const cx = positions[i2], cy = positions[i2 + 1], cz = positions[i2 + 2];
    const e1x = bx - ax, e1y = by - ay, e1z = bz - az;
    const e2x = cx - ax, e2y = cy - ay, e2z = cz - az;
    const nx = e1y * e2z - e1z * e2y;
    const ny = e1z * e2x - e1x * e2z;
    const nz = e1x * e2y - e1y * e2x;
    const area2 = Math.hypot(nx, ny, nz);
    areas[t] = 0.5 * area2;
    totalArea += areas[t];
    if (area2 > 1e-12) {
      triNormals[t * 3] = nx / area2;
      triNormals[t * 3 + 1] = ny / area2;
      triNormals[t * 3 + 2] = nz / area2;
    } else {
      triNormals[t * 3 + 1] = 1;
    }
    signedVol6 += ax * (by * cz - bz * cy) + ay * (bz * cx - bx * cz) + az * (bx * cy - by * cx);
  }
  const flipSign = signedVol6 < -1e-6 ? -1.0 : 1.0;

  // Build cumulative area table for stratified sampling
  const cdf = new Float64Array(triCount);
  let acc = 0;
  const invTotal = totalArea > 1e-12 ? 1.0 / totalArea : 1.0 / Math.max(1, triCount);
  for (let t = 0; t < triCount; t++) {
    acc += totalArea > 1e-12 ? areas[t] * invTotal : invTotal;
    cdf[t] = acc;
  }
  cdf[triCount - 1] = 1.0;

  const surfacePoints = [];
  for (let s = 0; s < surfaceCount; s++) {
    const u = (s + rng()) / surfaceCount;
    let lo = 0, hi = triCount - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (cdf[mid] < u) lo = mid + 1;
      else hi = mid;
    }
    const t = lo;
    const i0 = indices[t * 3] * 3;
    const i1 = indices[t * 3 + 1] * 3;
    const i2 = indices[t * 3 + 2] * 3;
    const r1 = Math.sqrt(rng());
    const r2 = rng();
    const w0 = 1.0 - r1;
    const w1 = r1 * (1.0 - r2);
    const w2 = r1 * r2;
    const px = w0 * positions[i0] + w1 * positions[i1] + w2 * positions[i2];
    const py = w0 * positions[i0 + 1] + w1 * positions[i1 + 1] + w2 * positions[i2 + 1];
    const pz = w0 * positions[i0 + 2] + w1 * positions[i1 + 2] + w2 * positions[i2 + 2];
    const nx = flipSign * triNormals[t * 3];
    const ny = flipSign * triNormals[t * 3 + 1];
    const nz = flipSign * triNormals[t * 3 + 2];
    surfacePoints.push({ p: [px, py, pz], n: [nx, ny, nz] });
  }

  // Approximate signed distance of a query point via nearest sampled surface point + normal dot
  // combined with exterior spherical shell probes for guaranteed outer compactness.
  const volumeProbes = [];
  const halfVol = Math.floor(volumeCount * 0.65);
  for (let k = 0; k < halfVol; k++) {
    const sp = surfacePoints[Math.floor(rng() * surfacePoints.length)];
    const side = (k & 1) === 0 ? -1.0 : 1.0;
    const dist = 0.08 + 0.24 * rng();
    const qx = sp.p[0] + side * dist * sp.n[0];
    const qy = sp.p[1] + side * dist * sp.n[1];
    const qz = sp.p[2] + side * dist * sp.n[2];
    // Re-check nearest surface point to guard thin walls/concave valleys
    let bestD2 = Infinity;
    let bestDot = side;
    for (let j = 0; j < surfacePoints.length; j++) {
      const sp2 = surfacePoints[j];
      const dx = qx - sp2.p[0], dy = qy - sp2.p[1], dz = qz - sp2.p[2];
      const d2 = dx * dx + dy * dy + dz * dz;
      if (d2 < bestD2) {
        bestD2 = d2;
        bestDot = dx * sp2.n[0] + dy * sp2.n[1] + dz * sp2.n[2];
      }
    }
    const approxSdf = (bestDot >= 0 ? 1.0 : -1.0) * Math.sqrt(bestD2);
    volumeProbes.push({ p: [qx, qy, qz], sdf: approxSdf, inside: approxSdf < 0 });
  }
  // Outer bounding shell probes (strictly outside)
  for (let k = halfVol; k < volumeCount; k++) {
    const z = 1.0 - 2.0 * ((k - halfVol + 0.5) / Math.max(1, volumeCount - halfVol));
    const rxy = Math.sqrt(Math.max(0, 1 - z * z));
    const phi = k * 2.399963229728653;
    const rad = 1.28 + 0.35 * rng();
    const qx = rad * rxy * Math.cos(phi);
    const qy = rad * z;
    const qz = rad * rxy * Math.sin(phi);
    volumeProbes.push({ p: [qx, qy, qz], sdf: rad - 0.96, inside: false });
  }

  return {
    kind: 'mesh',
    name: options.name || 'Custom OBJ Mesh',
    surfacePoints,
    volumeProbes,
    meta: {
      vertexCount: mesh.vertexCount ?? positions.length / 3,
      triangleCount: triCount,
      surfaceSamples: surfacePoints.length,
      volumeSamples: volumeProbes.length
    }
  };
}

/**
 * Extracts sub-voxel iso-surface points, finite-difference normals, and inside/outside volume
 * probes from any 3D voxel / occupancy / SDF matrix.
 *
 * Accepts:
 *  - Nested 3D array `matrix[z][y][x]` (binary 0/1, density [0..1], or signed SDF)
 *  - Object `{ nx, ny, nz, data, isSdf?, isoLevel?, extent? }`
 */
export function buildRegressionTargetFromVoxelMatrix(input, options = {}) {
  let nx, ny, nz, flat;
  let extent = options.extent ?? 1.15;

  if (Array.isArray(input) && Array.isArray(input[0]) && Array.isArray(input[0][0])) {
    nz = input.length;
    ny = input[0].length;
    nx = input[0][0].length;
    flat = new Float32Array(nx * ny * nz);
    for (let z = 0; z < nz; z++) {
      for (let y = 0; y < ny; y++) {
        for (let x = 0; x < nx; x++) {
          flat[(z * ny + y) * nx + x] = Number(input[z][y][x]) || 0;
        }
      }
    }
  } else if (input && input.data && input.nx && input.ny && input.nz) {
    nx = input.nx | 0;
    ny = input.ny | 0;
    nz = input.nz | 0;
    flat = input.data instanceof Float32Array ? input.data : Float32Array.from(input.data);
    if (Number.isFinite(input.extent)) extent = input.extent;
  } else {
    throw new Error('Voxel matrix must be a 3D array [z][y][x] or { nx, ny, nz, data }');
  }

  // Detect whether input is signed SDF (negative inside, positive outside) or occupancy (>= iso inside)
  let minV = Infinity, maxV = -Infinity;
  for (let i = 0; i < flat.length; i++) {
    if (flat[i] < minV) minV = flat[i];
    if (flat[i] > maxV) maxV = flat[i];
  }
  const isSdf = options.isSdf ?? input.isSdf ?? (minV < -1e-4 && maxV > 1e-4);
  const iso = options.isoLevel ?? input.isoLevel ?? (isSdf ? 0.0 : 0.5 * (minV + maxV));

  // Canonical signed convention: < 0 inside, > 0 outside
  const signedVal = (ix, iy, iz) => {
    const cx = clamp(ix, 0, nx - 1);
    const cy = clamp(iy, 0, ny - 1);
    const cz = clamp(iz, 0, nz - 1);
    const v = flat[(cz * ny + cy) * nx + cx];
    return isSdf ? (v - iso) : (iso - v);
  };

  const toWorld = (fx, fy, fz) => [
    ((fx / Math.max(1, nx - 1)) * 2.0 - 1.0) * extent,
    ((fy / Math.max(1, ny - 1)) * 2.0 - 1.0) * extent,
    ((fz / Math.max(1, nz - 1)) * 2.0 - 1.0) * extent
  ];

  // Extract boundary crossings on grid edges
  const allCrossings = [];
  const sampleGrad = (ix, iy, iz) => {
    const gx = signedVal(ix + 1, iy, iz) - signedVal(ix - 1, iy, iz);
    const gy = signedVal(ix, iy + 1, iz) - signedVal(ix, iy - 1, iz);
    const gz = signedVal(ix, iy, iz + 1) - signedVal(ix, iy, iz - 1);
    return norm3(gx, gy, gz);
  };

  for (let z = 0; z < nz - 1; z++) {
    for (let y = 0; y < ny - 1; y++) {
      for (let x = 0; x < nx - 1; x++) {
        const v0 = signedVal(x, y, z);
        const vx = signedVal(x + 1, y, z);
        if ((v0 <= 0) !== (vx <= 0)) {
          const t = clamp(v0 / (v0 - vx), 0, 1);
          allCrossings.push({ p: toWorld(x + t, y, z), n: sampleGrad(Math.round(x + t), y, z) });
        }
        const vy = signedVal(x, y + 1, z);
        if ((v0 <= 0) !== (vy <= 0)) {
          const t = clamp(v0 / (v0 - vy), 0, 1);
          allCrossings.push({ p: toWorld(x, y + t, z), n: sampleGrad(x, Math.round(y + t), z) });
        }
        const vz = signedVal(x, y, z + 1);
        if ((v0 <= 0) !== (vz <= 0)) {
          const t = clamp(v0 / (v0 - vz), 0, 1);
          allCrossings.push({ p: toWorld(x, y, z + t), n: sampleGrad(x, y, Math.round(z + t)) });
        }
      }
    }
  }

  if (allCrossings.length < 8) {
    throw new Error('Voxel matrix has no interior/exterior boundary crossings');
  }

  // Re-center and normalize scale to ~0.95 radius so regression matches viewport cleanly
  let cx = 0, cy = 0, cz = 0;
  for (let i = 0; i < allCrossings.length; i++) {
    cx += allCrossings[i].p[0];
    cy += allCrossings[i].p[1];
    cz += allCrossings[i].p[2];
  }
  cx /= allCrossings.length;
  cy /= allCrossings.length;
  cz /= allCrossings.length;
  let maxR = 1e-6;
  for (let i = 0; i < allCrossings.length; i++) {
    const p = allCrossings[i].p;
    const r = Math.hypot(p[0] - cx, p[1] - cy, p[2] - cz);
    if (r > maxR) maxR = r;
  }
  const normScale = (options.targetRadius ?? 0.96) / maxR;

  const surfaceLimit = Math.max(48, options.surfaceCount ?? 200);
  const stride = Math.max(1, allCrossings.length / surfaceLimit);
  const surfacePoints = [];
  for (let idx = 0; idx < allCrossings.length && surfacePoints.length < surfaceLimit; idx += stride) {
    const c = allCrossings[Math.floor(idx)];
    surfacePoints.push({
      p: [(c.p[0] - cx) * normScale, (c.p[1] - cy) * normScale, (c.p[2] - cz) * normScale],
      n: c.n
    });
  }

  // Sample interior and exterior voxel cells uniformly
  const rng = makeRng(options.seed ?? 9917);
  const insideCells = [];
  const outsideCells = [];
  const cellStep = Math.max(1, Math.floor(Math.cbrt((nx * ny * nz) / 1600)));
  for (let z = 0; z < nz; z += cellStep) {
    for (let y = 0; y < ny; y += cellStep) {
      for (let x = 0; x < nx; x += cellStep) {
        const sv = signedVal(x, y, z);
        const w = toWorld(x, y, z);
        const p = [(w[0] - cx) * normScale, (w[1] - cy) * normScale, (w[2] - cz) * normScale];
        const entry = { p, sdf: isSdf ? sv * normScale : (sv < 0 ? -0.18 : 0.18), inside: sv < 0 };
        if (sv < 0) insideCells.push(entry);
        else outsideCells.push(entry);
      }
    }
  }

  const volumeCount = Math.max(48, options.volumeCount ?? 160);
  const volumeProbes = [];
  const wantIn = Math.min(insideCells.length, Math.floor(volumeCount * 0.5));
  const wantOut = Math.min(outsideCells.length, volumeCount - wantIn);
  for (let i = 0; i < wantIn; i++) {
    volumeProbes.push(insideCells[Math.floor(rng() * insideCells.length)]);
  }
  for (let i = 0; i < wantOut; i++) {
    volumeProbes.push(outsideCells[Math.floor(rng() * outsideCells.length)]);
  }

  return {
    kind: 'voxel_matrix',
    name: options.name || `Voxel Matrix ${nx}×${ny}×${nz}`,
    surfacePoints,
    volumeProbes,
    meta: {
      dims: [nx, ny, nz],
      isSdf,
      surfaceSamples: surfacePoints.length,
      volumeSamples: volumeProbes.length
    }
  };
}

/**
 * Built-in gallery of 6 diverse 3D voxel matrices & analytic 3D target shapes
 * for instant interactive regression benchmarking & style-transfer exploration.
 */
export const BUILTIN_REGRESSION_TARGETS = Object.freeze([
  {
    id: 'voxel_goblet',
    label: 'Chalice Goblet (Voxel 24³)',
    kind: 'voxel_matrix',
    recommendedMode: POLYHEDRAL_MODES.NGON_PRISM,
    description: 'Flared chalice bowl + narrow stem + wide pedestal in a 24×24×24 3D voxel matrix'
  },
  {
    id: 'voxel_heart_pod',
    label: 'Asymmetric Heart Pod (Voxel 24³)',
    kind: 'voxel_matrix',
    recommendedMode: POLYHEDRAL_MODES.GOLDEN_DODECAHEDRON,
    description: 'Twin-lobed concave botanical heart pod in a 24×24×24 SDF voxel matrix'
  },
  {
    id: 'voxel_delta_ship',
    label: 'Delta Wing Hull (Voxel 24³)',
    kind: 'voxel_matrix',
    recommendedMode: POLYHEDRAL_MODES.TETRAHEDRON,
    description: 'Swept triangular spacecraft hull with dorsal fin in a 24×24×24 3D matrix'
  },
  {
    id: 'voxel_ring_portal',
    label: 'Ring Arch Portal (Voxel 24³)',
    kind: 'voxel_matrix',
    recommendedMode: POLYHEDRAL_MODES.POLYGONAL_TORUS,
    description: 'Genus-1 pinched oval portal ring in a 24×24×24 3D voxel matrix'
  },
  {
    id: 'voxel_lotus_crown',
    label: '5-Lobe Lotus Crown (Voxel 24³)',
    kind: 'voxel_matrix',
    recommendedMode: POLYHEDRAL_MODES.STAR_POLYGON_PRISM,
    description: '5-pointed ribbed botanical crown chalice in a 24×24×24 3D voxel matrix'
  },
  {
    id: 'voxel_crystal_anvil',
    label: 'Stepped Crystal Anvil (Voxel 24³)',
    kind: 'voxel_matrix',
    recommendedMode: POLYHEDRAL_MODES.KELVIN_CELL,
    description: 'Flattened asymmetric mineral crest in a 24×24×24 3D voxel matrix'
  }
]);

export function createBuiltinRegressionTarget(targetId = 'voxel_heart_pod', gridRes = 24) {
  const n = Math.max(12, Math.min(36, gridRes | 0));
  const data = new Float32Array(n * n * n);
  const extent = 1.25;

  const evalTargetSdf = (x, y, z) => {
    if (targetId === 'voxel_goblet') {
      const r = Math.hypot(x, z);
      // Tapered goblet profile: wide base (y ~ -0.75), slim waist (y ~ -0.2), flared cup (y ~ +0.5)
      const bowlR = 0.24 + 0.52 * Math.max(0, y + 0.15) + 0.34 * Math.exp(-((y + 0.72) ** 2) / 0.035);
      const dRad = r - bowlR;
      const dY = Math.max(y - 0.78, -0.82 - y);
      return Math.max(dRad, dY);
    }
    if (targetId === 'voxel_heart_pod') {
      // Classic smooth 3D heart / twin-lobe botanical pod SDF
      const sx = x * 1.05;
      const sz = z * 1.45;
      const sy = y - 0.28 * Math.sqrt(Math.abs(sx) + 0.04) + 0.14;
      return Math.hypot(sx, sy, sz) - 0.78;
    }
    if (targetId === 'voxel_delta_ship') {
      // Sleek delta arrowhead hull pointing +Z with dorsal keel
      const t = clamp((0.88 - z) / 1.72, 0, 1);
      const halfW = 0.06 + 0.84 * t;
      const halfH = 0.08 + 0.22 * Math.sin(t * Math.PI) + 0.26 * Math.exp(-(x * x) / 0.035) * t;
      const dBody = Math.max(Math.abs(x) - halfW, Math.abs(y) - halfH, z - 0.88, -0.84 - z);
      return dBody;
    }
    if (targetId === 'voxel_ring_portal') {
      // Elliptical pinched genus-1 ring portal
      const rEll = Math.hypot(x * 0.92, z * 1.12);
      return Math.hypot(rEll - 0.74, y * 1.15) - 0.28;
    }
    if (targetId === 'voxel_lotus_crown') {
      const r = Math.hypot(x, z);
      const ang = Math.atan2(z, x);
      const petalR = 0.62 + 0.26 * Math.cos(5 * ang) + 0.14 * y;
      return Math.max(r - petalR, y - 0.56, -0.58 - y);
    }
    // voxel_crystal_anvil: asymmetric chamfered slab with pitched dorsal crown
    const rx = Math.abs(x) / 0.92;
    const ry = Math.abs(y + 0.12 * x) / 0.54;
    const rz = Math.abs(z) / 0.68;
    return Math.max(rx, ry, rz, (rx + ry + rz) * 0.56) - 1.0;
  };

  for (let iz = 0; iz < n; iz++) {
    const z = ((iz / (n - 1)) * 2 - 1) * extent;
    for (let iy = 0; iy < n; iy++) {
      const y = ((iy / (n - 1)) * 2 - 1) * extent;
      for (let ix = 0; ix < n; ix++) {
        const x = ((ix / (n - 1)) * 2 - 1) * extent;
        data[(iz * n + iy) * n + ix] = evalTargetSdf(x, y, z);
      }
    }
  }

  const meta = BUILTIN_REGRESSION_TARGETS.find((t) => t.id === targetId);
  return buildRegressionTargetFromVoxelMatrix(
    { nx: n, ny: n, nz: n, data, isSdf: true, extent },
    { name: meta ? meta.label : targetId, surfaceCount: 192, volumeCount: 150 }
  );
}

/**
 * Evaluates F_0(x,y,z) AND exact analytical partial derivatives dF_0 / d(ch[k])
 * for all 20 linear/waveform channels in a SINGLE forward pass!
 */
function evalPointWithWaveChannelGrads(x, y, z, channels, polyInfo, m, sinEta, cosEta, b0) {
  const r2_3d = x * x + y * y + z * z;
  const invLambda = 0.5 * (1.0 + r2_3d);
  const lam = 1.0 / invLambda;
  const qx = lam * x, qy = lam * y, qz = lam * z, qw = 1.0 - lam;

  const qpx = m[0] * qx + m[1] * qy + m[2] * qz + m[3] * qw;
  const qpy = m[4] * qx + m[5] * qy + m[6] * qz + m[7] * qw;
  const qpz = m[8] * qx + m[9] * qy + m[10] * qz + m[11] * qw;
  const qpw = m[12] * qx + m[13] * qy + m[14] * qz + m[15] * qw;
  const qp = [qpx, qpy, qpz, qpw];

  const r1Sq = qpx * qpx + qpz * qpz + 1e-12;
  const r1 = Math.sqrt(r1Sq);
  const r2Sq = qpy * qpy + qpw * qpw + 1e-12;
  const v1 = r1Sq / (r1Sq + PSI_REG_EPS2);
  const v2 = r2Sq / (r2Sq + PSI_REG_EPS2);
  const vReg = v1 * v2;
  const theta = safeAtan2(qpz, qpx);
  const psi = safeAtan2(qpy, -qpw);

  const dr1 = r1 - sinEta;
  const dqw = qpw + cosEta;
  const dT = Math.sqrt(dr1 * dr1 + qpy * qpy + dqw * dqw + 1e-8);
  const aspect = evalAspectPartitionOfUnity(qp);
  const aw = aspect.weights;

  let baseRaw = 0;
  for (let a = 0; a < 8; a++) {
    baseRaw += aw[a] * (channels[CHANNEL_LAYOUT.ASPECT_0 + a] || 0);
  }
  const fh16Gain = channels[CHANNEL_LAYOUT.FH16_COUPLING] || 0;
  const fhCos = fh16Gain * 0.08 * Math.cos(2.0 * theta - psi);
  let oscRaw = (aw[0] - aw[1] + aw[2] - aw[3] - aw[4] + aw[5] - aw[6] + aw[7]) * fhCos;

  const pisBasis = new Float64Array(4);
  for (let j = 0; j < 4; j++) {
    const b = TWO_OVER_PI * Math.asin(clamp(0.96 * Math.sin(PISANO_THETA_HARMONICS[j] * theta + PISANO_PSI_HARMONICS[j] * psi), -0.99995, 0.99995));
    pisBasis[j] = b;
    oscRaw += (channels[CHANNEL_LAYOUT.PISANO_0 + j] || 0) * b;
  }

  const cheb3Basis = Math.cos(3.0 * theta);
  const cheb5Basis = Math.cos(5.0 * psi);
  oscRaw += (channels[CHANNEL_LAYOUT.CHEB_T3] || 0) * cheb3Basis;
  oscRaw += (channels[CHANNEL_LAYOUT.CHEB_T5] || 0) * cheb5Basis;

  const lph = channels[CHANNEL_LAYOUT.LUCAS_DYADIC_PHASE] || 0;
  const lucasBasis =
    LUCAS_W0 * Math.cos(theta + lph) +
    LUCAS_W1 * Math.cos(2.0 * theta - psi + lph) +
    LUCAS_W2 * Math.cos(4.0 * theta + 2.0 * psi + lph) +
    LUCAS_W3 * Math.cos(3.0 * theta - 2.0 * psi + lph);
  const dLucasPhase =
    -LUCAS_W0 * Math.sin(theta + lph) -
    LUCAS_W1 * Math.sin(2.0 * theta - psi + lph) -
    LUCAS_W2 * Math.sin(4.0 * theta + 2.0 * psi + lph) -
    LUCAS_W3 * Math.sin(3.0 * theta - 2.0 * psi + lph);
  const lucasAmp = channels[CHANNEL_LAYOUT.LUCAS_DYADIC_AMP] || 0;
  oscRaw += lucasAmp * lucasBasis;

  const casBasis = new Float64Array(5);
  for (let c = 0; c < 5; c++) {
    const b = Math.sin(CASSINI_PSI_MODES[c] * psi + CASSINI_THETA_MODES[c] * theta + CASSINI_PHASES[c]);
    casBasis[c] = b;
    oscRaw += (channels[CHANNEL_LAYOUT.CASSINI_0 + c] || 0) * b;
  }

  if (polyInfo.polyMode < 10) {
    const braidAmp = channels[CHANNEL_LAYOUT.BRAID_TWIST] || 0;
    if (braidAmp !== 0) {
      const turns = Math.round(channels[CHANNEL_LAYOUT.BRAID_TURNS] || 1);
      oscRaw += braidAmp * Math.sin(turns * theta - psi);
    }
  }

  const raw = baseRaw + vReg * oscRaw;
  const rawGain = channels[CHANNEL_LAYOUT.SUBDUCTION_GAIN];
  const gain = Number.isFinite(rawGain) && rawGain !== 0 ? rawGain : 1.0;
  const tVal = safeTanh((gain * raw) / SUBDUCTION_CAP);
  const delta = SUBDUCTION_CAP * tVal;
  const dDelta_dRaw = gain * (1.0 - tVal * tVal);
  const dEff = b0 + delta;

  const sTorus = dT - dEff;
  let sVal = sTorus;
  let cDelta = -1.0;
  if (polyInfo.isPolyhedral) {
    const polyRes = evalPolyhedralS3Field(qp, dEff, channels);
    const blend = polyInfo.polyBlend;
    sVal = (1.0 - blend) * sTorus + blend * polyRes.val;
    cDelta = -(1.0 - blend) + blend * polyRes.dD;
  }

  const value = invLambda * sVal;
  const dF_dDEff = invLambda * cDelta;
  const scaleW = dF_dDEff * dDelta_dRaw;
  const scaleOsc = scaleW * vReg;

  return {
    value,
    dF_dB0: dF_dDEff,
    scaleW,
    scaleOsc,
    aw,
    pisBasis,
    cheb3Basis,
    cheb5Basis,
    lucasBasis,
    dLucasPhase: lucasAmp * dLucasPhase,
    casBasis
  };
}

const CHANNEL_BOUNDS = Object.freeze({
  [CHANNEL_LAYOUT.CLIFFORD_B]: [0.18, 1.08],
  [CHANNEL_LAYOUT.ALPHA4]: [-0.68, 0.68],
  [CHANNEL_LAYOUT.GAMMA4]: [-0.68, 0.68],
  [CHANNEL_LAYOUT.PINCH_AMP]: [0.02, 1.0],
  [CHANNEL_LAYOUT.CUSP_SHAVER_AMP]: [0.28, 1.85],
  [CHANNEL_LAYOUT.COLLAR_SEAM_RADIUS]: [0.42, 1.35],
  [CHANNEL_LAYOUT.BRAID_TWIST]: [-1.6, 1.6],
  [CHANNEL_LAYOUT.ASPECT_0]: [-0.62, 0.62],
  [CHANNEL_LAYOUT.ASPECT_1]: [-0.62, 0.62],
  [CHANNEL_LAYOUT.ASPECT_2]: [-0.62, 0.62],
  [CHANNEL_LAYOUT.ASPECT_3]: [-0.62, 0.62],
  [CHANNEL_LAYOUT.ASPECT_4]: [-0.62, 0.62],
  [CHANNEL_LAYOUT.ASPECT_5]: [-0.62, 0.62],
  [CHANNEL_LAYOUT.ASPECT_6]: [-0.62, 0.62],
  [CHANNEL_LAYOUT.ASPECT_7]: [-0.62, 0.62],
  [CHANNEL_LAYOUT.PISANO_0]: [-0.28, 0.28],
  [CHANNEL_LAYOUT.PISANO_1]: [-0.22, 0.22],
  [CHANNEL_LAYOUT.PISANO_2]: [-0.18, 0.18],
  [CHANNEL_LAYOUT.PISANO_3]: [-0.14, 0.14],
  [CHANNEL_LAYOUT.CHEB_T3]: [-0.24, 0.24],
  [CHANNEL_LAYOUT.CHEB_T5]: [-0.20, 0.20],
  [CHANNEL_LAYOUT.LUCAS_DYADIC_AMP]: [-0.22, 0.22],
  [CHANNEL_LAYOUT.LUCAS_DYADIC_PHASE]: [-Math.PI, Math.PI],
  [CHANNEL_LAYOUT.CASSINI_0]: [-0.18, 0.18],
  [CHANNEL_LAYOUT.CASSINI_1]: [-0.14, 0.14],
  [CHANNEL_LAYOUT.CASSINI_2]: [-0.12, 0.12],
  [CHANNEL_LAYOUT.CASSINI_3]: [-0.10, 0.10],
  [CHANNEL_LAYOUT.CASSINI_4]: [-0.08, 0.08]
});

const WAVE_CHANNEL_INDICES = Object.freeze([
  CHANNEL_LAYOUT.ASPECT_0, CHANNEL_LAYOUT.ASPECT_1, CHANNEL_LAYOUT.ASPECT_2, CHANNEL_LAYOUT.ASPECT_3,
  CHANNEL_LAYOUT.ASPECT_4, CHANNEL_LAYOUT.ASPECT_5, CHANNEL_LAYOUT.ASPECT_6, CHANNEL_LAYOUT.ASPECT_7,
  CHANNEL_LAYOUT.PISANO_0, CHANNEL_LAYOUT.PISANO_1, CHANNEL_LAYOUT.PISANO_2, CHANNEL_LAYOUT.PISANO_3,
  CHANNEL_LAYOUT.CHEB_T3, CHANNEL_LAYOUT.CHEB_T5,
  CHANNEL_LAYOUT.LUCAS_DYADIC_AMP, CHANNEL_LAYOUT.LUCAS_DYADIC_PHASE,
  CHANNEL_LAYOUT.CASSINI_0, CHANNEL_LAYOUT.CASSINI_1, CHANNEL_LAYOUT.CASSINI_2,
  CHANNEL_LAYOUT.CASSINI_3, CHANNEL_LAYOUT.CASSINI_4
]);

/**
 * Stateful, step-able 40D S^3 Manifold Regressor (Adam optimizer with hybrid exact analytical
 * wave gradients + fast central-difference geometric gradients).
 * Supports both synchronous batch fitting (`run(steps)`) and live frame-by-frame streaming (`step()`).
 */
export class ManifoldTorusS3Regressor {
  constructor(target, initialChannels, options = {}) {
    this.target = target;
    this.channels = new Float64Array(initialChannels);
    // Regression operates cleanly on shell 0; shell count/spacing preserved separately for display
    this.savedShellCount = this.channels[CHANNEL_LAYOUT.SHELL_COUNT] || 1;
    this.channels[CHANNEL_LAYOUT.SHELL_COUNT] = 1.0;

    this.options = {
      learningRate: options.learningRate ?? 0.032,
      styleStrength: clamp(options.styleStrength ?? 0.25, 0.0, 1.0),
      allowMorph: Boolean(options.allowMorph ?? false),
      allowH4: Boolean(options.allowH4 ?? true),
      allowHarmonics: Boolean(options.allowHarmonics ?? true),
      normalEps: options.normalEps ?? 0.06,
      normalWeight: options.normalWeight ?? 0.65,
      volumeWeight: options.volumeWeight ?? 0.85,
      ...options
    };

    this.adamM = new Float64Array(40);
    this.adamV = new Float64Array(40);
    this.iteration = 0;
    this.history = [];
    this.bestLoss = Infinity;
    this.bestChannels = new Float64Array(this.channels);
  }

  _buildNonlinearChannelList(polyInfo) {
    const list = [];
    if (this.options.allowH4) {
      list.push(CHANNEL_LAYOUT.ALPHA4, CHANNEL_LAYOUT.GAMMA4);
    }
    if (this.options.allowMorph && polyInfo.isPolyhedral) {
      list.push(CHANNEL_LAYOUT.PINCH_AMP);
    }
    if (
      polyInfo.polyMode === POLYHEDRAL_MODES.NGON_PRISM ||
      polyInfo.polyMode === POLYHEDRAL_MODES.STAR_POLYGON_PRISM
    ) {
      list.push(CHANNEL_LAYOUT.CUSP_SHAVER_AMP, CHANNEL_LAYOUT.BRAID_TWIST);
    } else if (polyInfo.polyMode === POLYHEDRAL_MODES.POLYGONAL_TORUS) {
      list.push(CHANNEL_LAYOUT.COLLAR_SEAM_RADIUS);
    } else if (!polyInfo.isPolyhedral || this.options.allowMorph) {
      list.push(CHANNEL_LAYOUT.COLLAR_SEAM_RADIUS);
    }
    return list;
  }

  _evalScalarLoss(ch) {
    const surf = this.target.surfacePoints;
    const vol = this.target.volumeProbes;
    const eps = this.options.normalEps;
    const wN = this.options.normalWeight;
    const wV = this.options.volumeWeight;

    let surfSq = 0;
    let normSq = 0;
    for (let i = 0; i < surf.length; i++) {
      const { p, n } = surf[i];
      const f0 = evalShellFieldFk(p[0], p[1], p[2], ch, 0).value;
      surfSq += f0 * f0;
      if (wN > 0) {
        const fp = evalShellFieldFk(p[0] + eps * n[0], p[1] + eps * n[1], p[2] + eps * n[2], ch, 0).value;
        const fm = evalShellFieldFk(p[0] - eps * n[0], p[1] - eps * n[1], p[2] - eps * n[2], ch, 0).value;
        const ep = fp - eps;
        const em = fm + eps;
        normSq += ep * ep + em * em;
      }
    }

    let volLoss = 0;
    const beta = 7.5;
    for (let j = 0; j < vol.length; j++) {
      const { p, inside } = vol[j];
      const fv = evalShellFieldFk(p[0], p[1], p[2], ch, 0).value;
      const pred = Math.tanh(beta * fv);
      const tgt = inside ? -1.0 : 1.0;
      const diff = pred - tgt;
      volLoss += diff * diff;
    }

    const invS = 1.0 / Math.max(1, surf.length);
    const invV = 1.0 / Math.max(1, vol.length);
    const styleLam = 0.004 + 0.14 * this.options.styleStrength * this.options.styleStrength;
    let reg = 0;
    for (let k = 0; k < WAVE_CHANNEL_INDICES.length; k++) {
      const idx = WAVE_CHANNEL_INDICES[k];
      if (idx === CHANNEL_LAYOUT.LUCAS_DYADIC_PHASE) continue;
      const v = ch[idx];
      // Aspects get a gentler penalty than high-frequency harmonics so silhouette stretches cleanly
      const w = idx <= CHANNEL_LAYOUT.ASPECT_7 ? 0.25 : 1.0;
      reg += w * v * v;
    }
    if (this.options.allowMorph && getPolyhedralModeInfo(ch).isPolyhedral) {
      const db = 1.0 - ch[CHANNEL_LAYOUT.PINCH_AMP];
      reg += 0.6 * db * db;
    }

    return surfSq * invS + wN * (normSq * invS) + wV * (volLoss * invV) + styleLam * reg;
  }

  /**
   * Computes exact metrics (loss, surface RMSE, volumetric IoU %) for the current 40D vector.
   */
  evaluateMetrics(ch = this.channels) {
    const surf = this.target.surfacePoints;
    const vol = this.target.volumeProbes;
    let surfSq = 0;
    for (let i = 0; i < surf.length; i++) {
      const p = surf[i].p;
      const f = evalShellFieldFk(p[0], p[1], p[2], ch, 0).value;
      surfSq += f * f;
    }
    let inter = 0, union = 0;
    for (let j = 0; j < vol.length; j++) {
      const { p, inside } = vol[j];
      const predIn = evalShellFieldFk(p[0], p[1], p[2], ch, 0).value <= 0;
      if (predIn && inside) inter++;
      if (predIn || inside) union++;
    }
    return {
      loss: this._evalScalarLoss(ch),
      surfaceRmse: Math.sqrt(surfSq / Math.max(1, surf.length)),
      iou: union > 0 ? inter / union : 0
    };
  }

  /**
   * Executes one fast hybrid analytical + FD Adam optimization step.
   */
  step() {
    const ch = this.channels;
    const polyInfo = getPolyhedralModeInfo(ch);
    const alpha4 = ch[CHANNEL_LAYOUT.ALPHA4] || 0;
    const gamma4 = ch[CHANNEL_LAYOUT.GAMMA4] || 0;
    const m = buildHurwitzH4Matrix(alpha4, gamma4);
    const rawEta = ch[CHANNEL_LAYOUT.COLLAR_SEAM_RADIUS];
    const eta = clamp(Number.isFinite(rawEta) && rawEta > 0 ? rawEta : HALF_PI, 0.16, HALF_PI);
    const sinEta = Math.sin(eta);
    const cosEta = Math.cos(eta);
    const b0 = clamp(ch[CHANNEL_LAYOUT.CLIFFORD_B] > 0.05 ? ch[CHANNEL_LAYOUT.CLIFFORD_B] : 0.65, 0.12, 1.12);

    const grad = new Float64Array(40);
    const surf = this.target.surfacePoints;
    const vol = this.target.volumeProbes;
    const invS = 1.0 / Math.max(1, surf.length);
    const invV = 1.0 / Math.max(1, vol.length);
    const eps = this.options.normalEps;
    const wN = this.options.normalWeight;
    const wV = this.options.volumeWeight;
    const beta = 7.5;

    const accumLinear = (ev, dL_dF) => {
      grad[CHANNEL_LAYOUT.CLIFFORD_B] += dL_dF * ev.dF_dB0;
      if (!this.options.allowHarmonics) return;
      const sw = dL_dF * ev.scaleW;
      for (let a = 0; a < 8; a++) {
        grad[CHANNEL_LAYOUT.ASPECT_0 + a] += sw * ev.aw[a];
      }
      const so = dL_dF * ev.scaleOsc;
      for (let j = 0; j < 4; j++) {
        grad[CHANNEL_LAYOUT.PISANO_0 + j] += so * ev.pisBasis[j];
      }
      grad[CHANNEL_LAYOUT.CHEB_T3] += so * ev.cheb3Basis;
      grad[CHANNEL_LAYOUT.CHEB_T5] += so * ev.cheb5Basis;
      grad[CHANNEL_LAYOUT.LUCAS_DYADIC_AMP] += so * ev.lucasBasis;
      grad[CHANNEL_LAYOUT.LUCAS_DYADIC_PHASE] += so * ev.dLucasPhase;
      for (let c = 0; c < 5; c++) {
        grad[CHANNEL_LAYOUT.CASSINI_0 + c] += so * ev.casBasis[c];
      }
    };

    let surfSq = 0;
    let normSq = 0;
    for (let i = 0; i < surf.length; i++) {
      const { p, n } = surf[i];
      const ev0 = evalPointWithWaveChannelGrads(p[0], p[1], p[2], ch, polyInfo, m, sinEta, cosEta, b0);
      surfSq += ev0.value * ev0.value;
      accumLinear(ev0, 2.0 * ev0.value * invS);

      if (wN > 0) {
        const evP = evalPointWithWaveChannelGrads(
          p[0] + eps * n[0], p[1] + eps * n[1], p[2] + eps * n[2],
          ch, polyInfo, m, sinEta, cosEta, b0
        );
        const evM = evalPointWithWaveChannelGrads(
          p[0] - eps * n[0], p[1] - eps * n[1], p[2] - eps * n[2],
          ch, polyInfo, m, sinEta, cosEta, b0
        );
        const ep = evP.value - eps;
        const em = evM.value + eps;
        normSq += ep * ep + em * em;
        accumLinear(evP, 2.0 * wN * ep * invS);
        accumLinear(evM, 2.0 * wN * em * invS);
      }
    }

    let volLoss = 0;
    let inter = 0, union = 0;
    for (let j = 0; j < vol.length; j++) {
      const { p, inside } = vol[j];
      const evV = evalPointWithWaveChannelGrads(p[0], p[1], p[2], ch, polyInfo, m, sinEta, cosEta, b0);
      const predIn = evV.value <= 0;
      if (predIn && inside) inter++;
      if (predIn || inside) union++;
      const t = Math.tanh(beta * evV.value);
      const tgt = inside ? -1.0 : 1.0;
      const diff = t - tgt;
      volLoss += diff * diff;
      const dL_dF = 2.0 * wV * diff * beta * (1.0 - t * t) * invV;
      accumLinear(evV, dL_dF);
    }

    // Style preservation L2 regularization gradients on wave channels
    const styleLam = 0.004 + 0.14 * this.options.styleStrength * this.options.styleStrength;
    let regVal = 0;
    if (this.options.allowHarmonics) {
      for (let k = 0; k < WAVE_CHANNEL_INDICES.length; k++) {
        const idx = WAVE_CHANNEL_INDICES[k];
        if (idx === CHANNEL_LAYOUT.LUCAS_DYADIC_PHASE) continue;
        const v = ch[idx];
        const w = idx <= CHANNEL_LAYOUT.ASPECT_7 ? 0.25 : 1.0;
        regVal += w * v * v;
        grad[idx] += 2.0 * styleLam * w * v;
      }
    }

    // Fast central differences for the 2..5 nonlinear geometric channels
    const nlChannels = this._buildNonlinearChannelList(polyInfo);
    const fdH = 2.5e-3;
    for (let i = 0; i < nlChannels.length; i++) {
      const idx = nlChannels[i];
      const orig = ch[idx];
      const [lo, hi] = CHANNEL_BOUNDS[idx] || [-1, 1];
      const plus = Math.min(hi, orig + fdH);
      const minus = Math.max(lo, orig - fdH);
      if (plus - minus < 1e-6) continue;
      ch[idx] = plus;
      const lP = this._evalScalarLoss(ch);
      ch[idx] = minus;
      const lM = this._evalScalarLoss(ch);
      ch[idx] = orig;
      grad[idx] = (lP - lM) / (plus - minus);
    }

    const totalLoss = surfSq * invS + wN * (normSq * invS) + wV * (volLoss * invV) + styleLam * regVal;

    // Adam update with per-channel bounds clamping
    this.iteration += 1;
    const b1 = 0.88;
    const b2 = 0.992;
    const lr = this.options.learningRate * (1.0 / (1.0 + 0.008 * this.iteration));
    const corr1 = 1.0 - Math.pow(b1, this.iteration);
    const corr2 = 1.0 - Math.pow(b2, this.iteration);

    for (let idx = 0; idx < 40; idx++) {
      const g = grad[idx];
      if (g === 0 || !Number.isFinite(g)) continue;
      const bounds = CHANNEL_BOUNDS[idx];
      if (!bounds) continue;
      this.adamM[idx] = b1 * this.adamM[idx] + (1.0 - b1) * g;
      this.adamV[idx] = b2 * this.adamV[idx] + (1.0 - b2) * g * g;
      const mHat = this.adamM[idx] / corr1;
      const vHat = this.adamV[idx] / corr2;
      const stepScale = idx === CHANNEL_LAYOUT.ALPHA4 || idx === CHANNEL_LAYOUT.GAMMA4 ? 0.65 : 1.0;
      const delta = (lr * stepScale * mHat) / (Math.sqrt(vHat) + 1e-8);
      ch[idx] = clamp(ch[idx] - clamp(delta, -0.09, 0.09), bounds[0], bounds[1]);
    }

    const surfaceRmse = Math.sqrt(surfSq * invS);
    const iou = union > 0 ? inter / union : 0;
    if (totalLoss < this.bestLoss) {
      this.bestLoss = totalLoss;
      this.bestChannels.set(ch);
    }

    const snapshot = { iteration: this.iteration, loss: totalLoss, surfaceRmse, iou };
    this.history.push(snapshot);
    return snapshot;
  }

  run(steps = 45) {
    let last = null;
    for (let i = 0; i < steps; i++) {
      last = this.step();
    }
    return {
      ...last,
      bestLoss: this.bestLoss,
      channels: this.getOutputChannels()
    };
  }

  getOutputChannels(useBest = false) {
    const out = new Float64Array(useBest ? this.bestChannels : this.channels);
    out[CHANNEL_LAYOUT.SHELL_COUNT] = this.savedShellCount;
    return out;
  }
}

/**
 * Rapidly ranks all 12 native polyhedral archetypes on a target mesh/voxel matrix
 * to automatically select the highest-affinity S^3 base geometry.
 */
export function rankBestPolyhedralArchetypes(target, options = {}) {
  const probeSteps = Math.max(4, options.probeSteps ?? 12);
  const results = [];
  for (let i = 0; i < POLYHEDRAL_PRESET_NAMES.length; i++) {
    const presetId = POLYHEDRAL_PRESET_NAMES[i];
    const initCh = createPresetChannels(presetId);
    const reg = new ManifoldTorusS3Regressor(target, initCh, {
      ...options,
      learningRate: options.learningRate ?? 0.04
    });
    const out = reg.run(probeSteps);
    results.push({
      presetId,
      polyMode: getPolyhedralModeInfo(initCh).polyMode,
      loss: out.bestLoss,
      surfaceRmse: out.surfaceRmse,
      iou: out.iou,
      channels: reg.getOutputChannels(true)
    });
  }
  results.sort((a, b) => a.loss - b.loss);
  return results;
}

/**
 * Linearly interpolates two 40D S^3 manifold channel vectors (e.g. two regressed assets!)
 * while preserving discrete mode/shell integrity cleanly.
 */
export function interpolateManifoldChannels40(channelsA, channelsB, t = 0.5) {
  const alpha = clamp(Number(t) || 0, 0, 1);
  const inv = 1.0 - alpha;
  const out = new Float64Array(40);
  for (let i = 0; i < 40; i++) {
    out[i] = inv * (channelsA[i] || 0) + alpha * (channelsB[i] || 0);
  }
  // Keep discrete integer mode & shell count snapped cleanly at midpoint
  out[CHANNEL_LAYOUT.PINCH_ORDER] = alpha < 0.5 ? channelsA[CHANNEL_LAYOUT.PINCH_ORDER] : channelsB[CHANNEL_LAYOUT.PINCH_ORDER];
  out[CHANNEL_LAYOUT.SHELL_COUNT] = Math.round(inv * (channelsA[CHANNEL_LAYOUT.SHELL_COUNT] || 1) + alpha * (channelsB[CHANNEL_LAYOUT.SHELL_COUNT] || 1));
  out[CHANNEL_LAYOUT.BRAID_TURNS] = Math.round(inv * (channelsA[CHANNEL_LAYOUT.BRAID_TURNS] || 6) + alpha * (channelsB[CHANNEL_LAYOUT.BRAID_TURNS] || 6));
  return out;
}
