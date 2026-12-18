/**
 * @fileoverview Foundational 3D Geometric Primitives v2 for Golden Game Engine.
 * Zero-dependency pure ES module generating WebGPU / WebGL2 typed mesh buffers
 * ({ positions: Float32Array, normals: Float32Array, uvs: Float32Array,
 *    indices: Uint32Array, edgeAdjacency, volumeSign, bounds }) and SMT
 * bounding-box / watertightness descriptors across four geometric families:
 *   1. 3D Polygons & Polyhedra (Convex AND Concave, plus robust ear-clipping
 *      and divergence-theorem signed-volume watertightness verification)
 *   2. Space-Filling Shapes & Porous Cellular Lattices (Kelvin truncated
 *      octahedron, rhombic dodecahedron, hexagonal/trigonal vascular prism
 *      bundles, and dual-cell A15 Weaire-Phelan foam lattices)
 *   3. Aperiodic Penrose Tilings (Robinson-triangle recursive deflation for
 *      P3 thick/thin golden rhombs & P2 kites/darts, plus deterministic
 *      de Bruijn pentagrid endless spatial chunking with golden vertex stars)
 *   4. Organic & Elastic Membranes (Kirchhoff-Love biharmonic thin shells,
 *      ruffled Strouhal/Chladni wave-margin lamina, inflated turgor bladders,
 *      and translucent elastic calyx/corolla floral skins)
 */

export const PHI = (1 + Math.sqrt(5)) * 0.5;
export const INV_PHI = PHI - 1;
export const PHI_SQ = PHI + 1;
export const TAU = Math.PI * 2;
export const GOLDEN_ANGLE = TAU / PHI_SQ;
export const GOLDEN_WEYL_32 = 0x9E3779B9 >>> 0;

export const PRIMITIVE_CATEGORIES = Object.freeze({
  CONVEX_POLYHEDRA: Object.freeze([
    'golden_icosahedron',
    'golden_dodecahedron',
    'phytomer_frustum',
    'geodesic_dome',
    'dual_goldberg_capsule'
  ]),
  CONCAVE_POLYHEDRA: Object.freeze([
    'extruded_polygon',
    'stellated_polyhedron',
    'invaginated_floral_cupule',
    'fluted_succulent_body',
    'carved_lanceolate_body'
  ]),
  SPACE_FILLING_LATTICES: Object.freeze([
    'kelvin_cell',
    'rhombic_dodecahedron',
    'vascular_prism_bundle',
    'weaire_phelan_lattice'
  ]),
  PENROSE_TILINGS: Object.freeze([
    'penrose_p3_tiling',
    'penrose_p2_tiling',
    'penrose_chunk'
  ]),
  ORGANIC_MEMBRANES: Object.freeze([
    'kirchhoff_love_membrane',
    'ruffled_wave_lamina',
    'turgor_bladder',
    'elastic_calyx_corolla_skin'
  ])
});

export const TISSUE_POROSITY_PRESETS = Object.freeze({
  solid: Object.freeze({ porosity: 0.0, wallThicknessRatio: 0.0 }),
  pith: Object.freeze({ porosity: 0.48, wallThicknessRatio: 0.11 }),
  bark: Object.freeze({ porosity: 0.18, wallThicknessRatio: 0.22 }),
  honeycomb_receptacle: Object.freeze({ porosity: 0.56, wallThicknessRatio: 0.10 }),
  root_cortex: Object.freeze({ porosity: 0.36, wallThicknessRatio: 0.15 })
});

function clamp(v, lo, hi) {
  return v < lo ? lo : (v > hi ? hi : v);
}

function rotl32(x, r) {
  return ((x << r) | (x >>> (32 - r))) >>> 0;
}

/**
 * Deterministic pure-integer ARX / Weyl 32-bit mixer.
 * @param {number} x
 * @returns {number}
 */
export function hashUint32(x) {
  let h = (Math.trunc(Number(x)) ^ GOLDEN_WEYL_32) >>> 0;
  h = Math.imul(h ^ (h >>> 16), 0x85EBCA6B) >>> 0;
  h = rotl32(h, 13);
  h = Math.imul(h ^ (h >>> 13), 0xC2B2AE35) >>> 0;
  return (h ^ (h >>> 16)) >>> 0;
}

/**
 * Deterministic 2D integer lattice coordinate hash.
 * @param {number} ix
 * @param {number} iz
 * @param {number} [salt=0]
 * @returns {number}
 */
export function hashCoords32(ix, iz, salt = 0) {
  let s0 = (Math.trunc(Number(ix)) + GOLDEN_WEYL_32) >>> 0;
  let s1 = (Math.trunc(Number(iz)) ^ 0x6A09E667) >>> 0;
  let s2 = (Math.trunc(Number(salt)) ^ 0xBB67AE85) >>> 0;
  s0 = (s0 + rotl32(s1, 13)) >>> 0;
  s1 = (s1 ^ rotl32(s0, 8)) >>> 0;
  s2 = (s2 + rotl32(s1, 21)) >>> 0;
  s0 = (s0 ^ rotl32(s2, 5)) >>> 0;
  return hashUint32(s0 ^ Math.imul(s1, 0x9E3779B1) ^ Math.imul(s2, 0x85EBCA77));
}

/**
 * Derives a unique deterministic plant-anchor seed from quantized golden-star
 * world coordinates and pentagrid vertex indices.
 * @param {number} vx
 * @param {number} vz
 * @param {number} [valence=5]
 * @param {number} [worldSeed=0]
 * @param {ArrayLike<number>|null} [pentagridTuple=null]
 * @returns {{ seed: number, seedHex: string, azimuthOffsetRad: number }}
 */
export function deriveGoldenStarSeed(vx, vz, valence = 5, worldSeed = 0, pentagridTuple = null) {
  const qx = Math.round(vx * 1024);
  const qz = Math.round(vz * 1024);
  let acc = hashCoords32(qx, qz, worldSeed);
  acc = hashCoords32(acc, valence, worldSeed ^ GOLDEN_WEYL_32);
  if (pentagridTuple && pentagridTuple.length >= 5) {
    for (let i = 0; i < 5; i++) {
      acc = hashCoords32(acc, pentagridTuple[i] | 0, (i + 1) * 0x517CC1B7);
    }
  }
  const seedHex = `0x${acc.toString(16).padStart(8, '0')}`;
  const azimuthOffsetRad = ((acc >>> 8) / 16777216) * TAU;
  return { seed: acc >>> 0, seedHex, azimuthOffsetRad };
}

function normalizeVec3(x, y, z, fallbackY = 1) {
  const len = Math.hypot(x, y, z);
  if (len > 1e-12 && Number.isFinite(len)) {
    return [x / len, y / len, z / len];
  }
  return [0, fallbackY >= 0 ? 1 : -1, 0];
}

function cross3(ax, ay, az, bx, by, bz) {
  return [
    ay * bz - az * by,
    az * bx - ax * bz,
    ax * by - ay * bx
  ];
}

function dot3(ax, ay, az, bx, by, bz) {
  return ax * bx + ay * by + az * bz;
}

function centroidOfLoop(loop) {
  let cx = 0;
  let cy = 0;
  let cz = 0;
  const n = loop.length;
  if (n === 0) return [0, 0, 0];
  for (let i = 0; i < n; i++) {
    cx += loop[i][0];
    cy += loop[i][1];
    cz += loop[i][2];
  }
  return [cx / n, cy / n, cz / n];
}

function polygonNewellNormal(loop) {
  let nx = 0;
  let ny = 0;
  let nz = 0;
  const n = loop.length;
  for (let i = 0; i < n; i++) {
    const a = loop[i];
    const b = loop[(i + 1) % n];
    nx += (a[1] - b[1]) * (a[2] + b[2]);
    ny += (a[2] - b[2]) * (a[0] + b[0]);
    nz += (a[0] - b[0]) * (a[1] + b[1]);
  }
  return normalizeVec3(nx, ny, nz, 1);
}

/**
 * Computes axis-aligned bounding box and bounding sphere for SMT & frustum checks.
 * @param {Float32Array|ArrayLike<number>} positions
 * @returns {{
 *   min: Float32Array,
 *   max: Float32Array,
 *   center: Float32Array,
 *   size: Float32Array,
 *   extents: Float32Array,
 *   minX: number, minY: number, minZ: number,
 *   maxX: number, maxY: number, maxZ: number,
 *   radius: number
 * }}
 */
export function computeMeshBounds(positions) {
  const n = positions.length;
  if (n < 3) {
    const zero = new Float32Array(3);
    return {
      min: zero,
      max: new Float32Array(3),
      center: new Float32Array(3),
      size: new Float32Array(3),
      extents: new Float32Array(3),
      minX: 0, minY: 0, minZ: 0,
      maxX: 0, maxY: 0, maxZ: 0,
      radius: 0
    };
  }
  let minX = Infinity;
  let minY = Infinity;
  let minZ = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let maxZ = -Infinity;

  for (let i = 0; i + 2 < n; i += 3) {
    const x = positions[i];
    const y = positions[i + 1];
    const z = positions[i + 2];
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (z < minZ) minZ = z;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
    if (z > maxZ) maxZ = z;
  }

  const cx = 0.5 * (minX + maxX);
  const cy = 0.5 * (minY + maxY);
  const cz = 0.5 * (minZ + maxZ);
  let maxDistSq = 0;
  for (let i = 0; i + 2 < n; i += 3) {
    const dx = positions[i] - cx;
    const dy = positions[i + 1] - cy;
    const dz = positions[i + 2] - cz;
    const dSq = dx * dx + dy * dy + dz * dz;
    if (dSq > maxDistSq) maxDistSq = dSq;
  }

  const sx = maxX - minX;
  const sy = maxY - minY;
  const sz = maxZ - minZ;

  return {
    min: new Float32Array([minX, minY, minZ]),
    max: new Float32Array([maxX, maxY, maxZ]),
    center: new Float32Array([cx, cy, cz]),
    size: new Float32Array([sx, sy, sz]),
    extents: new Float32Array([0.5 * sx, 0.5 * sy, 0.5 * sz]),
    minX, minY, minZ,
    maxX, maxY, maxZ,
    radius: Math.sqrt(maxDistSq)
  };
}

/**
 * Computes exact divergence-theorem signed tetrahedral volume of a triangle mesh.
 * Positive volume indicates outward-consistent right-handed CCW winding.
 * @param {Float32Array|ArrayLike<number>} positions
 * @param {Uint32Array|ArrayLike<number>} indices
 * @returns {number}
 */
export function computeSignedMeshVolume(positions, indices) {
  let vol6 = 0.0;
  for (let i = 0; i + 2 < indices.length; i += 3) {
    const i0 = indices[i] * 3;
    const i1 = indices[i + 1] * 3;
    const i2 = indices[i + 2] * 3;
    const x0 = positions[i0];
    const y0 = positions[i0 + 1];
    const z0 = positions[i0 + 2];
    const x1 = positions[i1];
    const y1 = positions[i1 + 1];
    const z1 = positions[i1 + 2];
    const x2 = positions[i2];
    const y2 = positions[i2 + 1];
    const z2 = positions[i2 + 2];
    vol6 += x0 * (y1 * z2 - z1 * y2) + y0 * (z1 * x2 - x1 * z2) + z0 * (x1 * y2 - y1 * x2);
  }
  return vol6 / 6.0;
}

/**
 * Builds welded topological edge adjacency so flat-shaded / split-UV meshes
 * accurately report manifold closure, face neighbors, and boundary edge counts.
 * @param {Float32Array|ArrayLike<number>} positions
 * @param {Uint32Array|ArrayLike<number>} indices
 * @param {number} [weldEps=1e-4]
 * @returns {{
 *   weldedVertexCount: number,
 *   edgeCount: number,
 *   boundaryEdgeCount: number,
 *   nonManifoldEdgeCount: number,
 *   inconsistentWindingEdgeCount: number,
 *   isClosedManifold: boolean,
 *   faceNeighbors: Int32Array,
 *   edges: Uint32Array
 * }}
 */
export function computeEdgeAdjacency(positions, indices, weldEps = 1e-4) {
  const vertexCount = Math.floor(positions.length / 3);
  const triCount = Math.floor(indices.length / 3);
  const invCell = 1 / Math.max(1e-7, weldEps);
  const weldMap = new Map();
  const weldedId = new Uint32Array(vertexCount);
  let nextWeld = 0;

  for (let v = 0; v < vertexCount; v++) {
    const qx = Math.round(positions[v * 3] * invCell);
    const qy = Math.round(positions[v * 3 + 1] * invCell);
    const qz = Math.round(positions[v * 3 + 2] * invCell);
    const key = `${qx},${qy},${qz}`;
    let id = weldMap.get(key);
    if (id === undefined) {
      id = nextWeld++;
      weldMap.set(key, id);
    }
    weldedId[v] = id;
  }

  const edgeRecords = new Map();
  const faceNeighbors = new Int32Array(triCount * 3).fill(-1);

  for (let t = 0; t < triCount; t++) {
    const w0 = weldedId[indices[t * 3]];
    const w1 = weldedId[indices[t * 3 + 1]];
    const w2 = weldedId[indices[t * 3 + 2]];
    const triW = [w0, w1, w2];
    for (let e = 0; e < 3; e++) {
      const a = triW[e];
      const b = triW[(e + 1) % 3];
      if (a === b) continue;
      const lo = a < b ? a : b;
      const hi = a < b ? b : a;
      const dir = a < b ? 1 : -1;
      const key = `${lo}_${hi}`;
      let rec = edgeRecords.get(key);
      if (!rec) {
        rec = { lo, hi, count: 0, dirSum: 0, firstTri: t, firstSlot: e };
        edgeRecords.set(key, rec);
      } else if (rec.count === 1) {
        faceNeighbors[rec.firstTri * 3 + rec.firstSlot] = t;
        faceNeighbors[t * 3 + e] = rec.firstTri;
      }
      rec.count += 1;
      rec.dirSum += dir;
    }
  }

  let boundaryEdgeCount = 0;
  let nonManifoldEdgeCount = 0;
  let inconsistentWindingEdgeCount = 0;
  const edges = new Uint32Array(edgeRecords.size * 2);
  let cursor = 0;

  for (const rec of edgeRecords.values()) {
    edges[cursor++] = rec.lo;
    edges[cursor++] = rec.hi;
    if (rec.count === 1) {
      boundaryEdgeCount += 1;
    } else {
      if (rec.count > 2) {
        nonManifoldEdgeCount += 1;
      }
      if (rec.dirSum !== 0) {
        inconsistentWindingEdgeCount += 1;
      }
    }
  }

  const isClosedCycle =
    triCount > 0 &&
    boundaryEdgeCount === 0 &&
    inconsistentWindingEdgeCount === 0;
  const isClosedManifold =
    isClosedCycle &&
    nonManifoldEdgeCount === 0;

  return {
    weldedVertexCount: nextWeld,
    edgeCount: edgeRecords.size,
    boundaryEdgeCount,
    nonManifoldEdgeCount,
    inconsistentWindingEdgeCount,
    isClosedCycle,
    isClosedManifold,
    faceNeighbors,
    edges
  };
}

/**
 * Verifies signed-volume watertightness, finite buffers, unit normals, and
 * non-degenerate triangle areas on a mesh buffer.
 * @param {object} mesh
 * @param {number} [weldEps=1e-4]
 */
export function verifyMeshWatertightness(mesh, weldEps = 1e-4) {
  const positions = mesh.positions;
  const normals = mesh.normals;
  const indices = mesh.indices;
  let hasFiniteBuffers =
    positions instanceof Float32Array &&
    normals instanceof Float32Array &&
    indices instanceof Uint32Array &&
    positions.length === normals.length &&
    positions.length >= 9 &&
    indices.length >= 3;

  if (hasFiniteBuffers) {
    for (let i = 0; i < positions.length; i++) {
      if (!Number.isFinite(positions[i]) || !Number.isFinite(normals[i])) {
        hasFiniteBuffers = false;
        break;
      }
    }
  }

  let unitNormalViolations = 0;
  if (hasFiniteBuffers) {
    for (let i = 0; i + 2 < normals.length; i += 3) {
      const len = Math.hypot(normals[i], normals[i + 1], normals[i + 2]);
      if (!Number.isFinite(len) || Math.abs(len - 1) > 1e-3) {
        unitNormalViolations += 1;
      }
    }
  }

  let degenerateTriangleCount = 0;
  let minTriangleArea = Infinity;
  const vertexCount = Math.floor(positions.length / 3);
  for (let i = 0; i + 2 < indices.length; i += 3) {
    const a = indices[i];
    const b = indices[i + 1];
    const c = indices[i + 2];
    if (a >= vertexCount || b >= vertexCount || c >= vertexCount || a === b || b === c || c === a) {
      degenerateTriangleCount += 1;
      minTriangleArea = 0;
      continue;
    }
    const ax = positions[a * 3];
    const ay = positions[a * 3 + 1];
    const az = positions[a * 3 + 2];
    const bx = positions[b * 3] - ax;
    const by = positions[b * 3 + 1] - ay;
    const bz = positions[b * 3 + 2] - az;
    const cx = positions[c * 3] - ax;
    const cy = positions[c * 3 + 1] - ay;
    const cz = positions[c * 3 + 2] - az;
    const [nx, ny, nz] = cross3(bx, by, bz, cx, cy, cz);
    const area = 0.5 * Math.hypot(nx, ny, nz);
    if (area < minTriangleArea) minTriangleArea = area;
    if (!(area > 1e-11)) degenerateTriangleCount += 1;
  }
  if (!Number.isFinite(minTriangleArea)) minTriangleArea = 0;

  const adj = computeEdgeAdjacency(positions, indices, weldEps);
  const signedVolume = computeSignedMeshVolume(positions, indices);
  const isClosedSurface = adj.isClosedManifold || adj.isClosedCycle;
  const volumeSign = isClosedSurface
    ? (signedVolume > 1e-10 ? 1 : (signedVolume < -1e-10 ? -1 : 0))
    : 0;
  const isWatertight =
    hasFiniteBuffers &&
    unitNormalViolations === 0 &&
    degenerateTriangleCount === 0 &&
    isClosedSurface &&
    volumeSign === 1 &&
    signedVolume > 1e-9;

  return {
    isWatertight,
    hasFiniteBuffers,
    unitNormalViolations,
    degenerateTriangleCount,
    minTriangleArea,
    boundaryEdgeCount: adj.boundaryEdgeCount,
    nonManifoldEdgeCount: adj.nonManifoldEdgeCount,
    inconsistentWindingEdgeCount: adj.inconsistentWindingEdgeCount,
    signedVolume,
    volumeSign
  };
}

/**
 * Computes area-weighted unit vertex normals with guaranteed non-NaN unit fallback.
 * @param {Float32Array} positions
 * @param {Uint32Array} indices
 * @param {boolean} [weldSmooth=false]
 * @param {number} [weldEps=1e-5]
 * @returns {Float32Array}
 */
export function computeSmoothNormals(positions, indices, weldSmooth = false, weldEps = 1e-5) {
  const vertexCount = Math.floor(positions.length / 3);
  const accum = new Float64Array(vertexCount * 3);

  for (let i = 0; i + 2 < indices.length; i += 3) {
    const i0 = indices[i];
    const i1 = indices[i + 1];
    const i2 = indices[i + 2];
    const ax = positions[i0 * 3];
    const ay = positions[i0 * 3 + 1];
    const az = positions[i0 * 3 + 2];
    const bx = positions[i1 * 3] - ax;
    const by = positions[i1 * 3 + 1] - ay;
    const bz = positions[i1 * 3 + 2] - az;
    const cx = positions[i2 * 3] - ax;
    const cy = positions[i2 * 3 + 1] - ay;
    const cz = positions[i2 * 3 + 2] - az;
    const nx = by * cz - bz * cy;
    const ny = bz * cx - bx * cz;
    const nz = bx * cy - by * cx;
    accum[i0 * 3] += nx;
    accum[i0 * 3 + 1] += ny;
    accum[i0 * 3 + 2] += nz;
    accum[i1 * 3] += nx;
    accum[i1 * 3 + 1] += ny;
    accum[i1 * 3 + 2] += nz;
    accum[i2 * 3] += nx;
    accum[i2 * 3 + 1] += ny;
    accum[i2 * 3 + 2] += nz;
  }

  if (weldSmooth && vertexCount > 0) {
    const inv = 1 / Math.max(1e-7, weldEps);
    const groups = new Map();
    for (let v = 0; v < vertexCount; v++) {
      const k = `${Math.round(positions[v * 3] * inv)},${Math.round(positions[v * 3 + 1] * inv)},${Math.round(positions[v * 3 + 2] * inv)}`;
      let list = groups.get(k);
      if (!list) {
        list = [];
        groups.set(k, list);
      }
      list.push(v);
    }
    for (const list of groups.values()) {
      if (list.length <= 1) continue;
      let sx = 0;
      let sy = 0;
      let sz = 0;
      for (let j = 0; j < list.length; j++) {
        const idx = list[j] * 3;
        sx += accum[idx];
        sy += accum[idx + 1];
        sz += accum[idx + 2];
      }
      if (Math.hypot(sx, sy, sz) > 1e-11) {
        for (let j = 0; j < list.length; j++) {
          const idx = list[j] * 3;
          accum[idx] = sx;
          accum[idx + 1] = sy;
          accum[idx + 2] = sz;
        }
      }
    }
  }

  const normals = new Float32Array(vertexCount * 3);
  for (let v = 0; v < vertexCount; v++) {
    const [ux, uy, uz] = normalizeVec3(accum[v * 3], accum[v * 3 + 1], accum[v * 3 + 2], 1);
    normals[v * 3] = ux;
    normals[v * 3 + 1] = uy;
    normals[v * 3 + 2] = uz;
  }
  return normals;
}

/**
 * Normalizes raw geometry arrays into a verified WebGPU / WebGL2 typed mesh buffer.
 * Ensures outward winding on closed solids, non-NaN unit normals, complete UVs,
 * topological edgeAdjacency, signedVolume / volumeSign, and SMT bounds.
 * @param {object} raw
 */
export function finalizeMeshBuffer(raw) {
  const posF32 = raw.positions instanceof Float32Array
    ? raw.positions
    : new Float32Array(raw.positions || []);
  const vertexCount = Math.floor(posF32.length / 3);

  const rawIdx = raw.indices || [];
  const validIndices = [];
  for (let i = 0; i + 2 < rawIdx.length; i += 3) {
    const a = rawIdx[i] >>> 0;
    const b = rawIdx[i + 1] >>> 0;
    const c = rawIdx[i + 2] >>> 0;
    if (a === b || b === c || c === a) continue;
    if (a >= vertexCount || b >= vertexCount || c >= vertexCount) continue;
    const ax = posF32[a * 3];
    const ay = posF32[a * 3 + 1];
    const az = posF32[a * 3 + 2];
    const bx = posF32[b * 3] - ax;
    const by = posF32[b * 3 + 1] - ay;
    const bz = posF32[b * 3 + 2] - az;
    const cx = posF32[c * 3] - ax;
    const cy = posF32[c * 3 + 1] - ay;
    const cz = posF32[c * 3 + 2] - az;
    const area2 = Math.hypot(
      by * cz - bz * cy,
      bz * cx - bx * cz,
      bx * cy - by * cx
    );
    if (area2 > 1e-11) {
      validIndices.push(a, b, c);
    }
  }
  const idxU32 = new Uint32Array(validIndices);

  const expectClosed = Boolean(raw.expectClosed);
  const weldEps = typeof raw.weldEps === 'number' ? raw.weldEps : 1e-4;
  let signedVolume = computeSignedMeshVolume(posF32, idxU32);
  let flippedWinding = false;

  if (expectClosed && signedVolume < 0) {
    for (let i = 0; i + 2 < idxU32.length; i += 3) {
      const tmp = idxU32[i + 1];
      idxU32[i + 1] = idxU32[i + 2];
      idxU32[i + 2] = tmp;
    }
    signedVolume = -signedVolume;
    flippedWinding = true;
  }

  let normF32;
  if (raw.normals && raw.normals.length === posF32.length && !raw.recomputeNormals) {
    normF32 = raw.normals instanceof Float32Array
      ? new Float32Array(raw.normals)
      : new Float32Array(raw.normals);
    const signFlip = flippedWinding ? -1 : 1;
    for (let v = 0; v < vertexCount; v++) {
      const [ux, uy, uz] = normalizeVec3(
        normF32[v * 3] * signFlip,
        normF32[v * 3 + 1] * signFlip,
        normF32[v * 3 + 2] * signFlip,
        1
      );
      normF32[v * 3] = ux;
      normF32[v * 3 + 1] = uy;
      normF32[v * 3 + 2] = uz;
    }
  } else {
    normF32 = computeSmoothNormals(posF32, idxU32, Boolean(raw.weldSmoothNormals), weldEps);
  }

  const bounds = computeMeshBounds(posF32);
  let uvF32;
  if (raw.uvs && raw.uvs.length === vertexCount * 2) {
    uvF32 = raw.uvs instanceof Float32Array ? raw.uvs : new Float32Array(raw.uvs);
    for (let i = 0; i < uvF32.length; i++) {
      if (!Number.isFinite(uvF32[i])) uvF32[i] = 0;
    }
  } else {
    uvF32 = new Float32Array(vertexCount * 2);
    const spanX = Math.max(1e-6, bounds.maxX - bounds.minX);
    const spanY = Math.max(1e-6, bounds.maxY - bounds.minY);
    const spanZ = Math.max(1e-6, bounds.maxZ - bounds.minZ);
    const useXZ = spanY < 0.25 * Math.min(spanX, spanZ);
    for (let v = 0; v < vertexCount; v++) {
      const x = posF32[v * 3];
      const y = posF32[v * 3 + 1];
      const z = posF32[v * 3 + 2];
      if (useXZ) {
        uvF32[v * 2] = (x - bounds.minX) / spanX;
        uvF32[v * 2 + 1] = (z - bounds.minZ) / spanZ;
      } else {
        const theta = Math.atan2(z - bounds.center[2], x - bounds.center[0]);
        uvF32[v * 2] = (theta + Math.PI) / TAU;
        uvF32[v * 2 + 1] = (y - bounds.minY) / spanY;
      }
    }
  }

  const edgeAdjacency = computeEdgeAdjacency(posF32, idxU32, weldEps);
  const isClosed = edgeAdjacency.isClosedManifold || edgeAdjacency.isClosedCycle;
  const volumeSign = (isClosed || expectClosed)
    ? (signedVolume > 1e-10 ? 1 : (signedVolume < -1e-10 ? -1 : 0))
    : 0;

  return {
    positions: posF32,
    normals: normF32,
    uvs: uvF32,
    indices: idxU32,
    vertexCount,
    triangleCount: Math.floor(idxU32.length / 3),
    edgeAdjacency,
    signedVolume: isClosed || expectClosed ? signedVolume : 0,
    volumeSign,
    isWatertight: isClosed && volumeSign === 1,
    bounds,
    primitiveType: raw.primitiveType || 'custom_mesh',
    metadata: raw.metadata || {}
  };
}

/**
 * Applies translation, uniform/anisotropic scale, or 3x3 rotation to a mesh.
 * @param {object} mesh
 * @param {{ offset?: number[], scale?: number|number[], rotationY?: number }} transform
 */
export function transformMesh(mesh, transform = {}) {
  const offset = transform.offset || [0, 0, 0];
  const scaleArr = typeof transform.scale === 'number'
    ? [transform.scale, transform.scale, transform.scale]
    : (transform.scale || [1, 1, 1]);
  const rotY = transform.rotationY || 0;
  const cosY = Math.cos(rotY);
  const sinY = Math.sin(rotY);

  const pos = new Float32Array(mesh.positions.length);
  const norm = new Float32Array(mesh.normals.length);
  const invSx = Math.abs(scaleArr[0]) > 1e-9 ? 1 / scaleArr[0] : 1;
  const invSy = Math.abs(scaleArr[1]) > 1e-9 ? 1 / scaleArr[1] : 1;
  const invSz = Math.abs(scaleArr[2]) > 1e-9 ? 1 / scaleArr[2] : 1;

  for (let i = 0; i + 2 < pos.length; i += 3) {
    const sx = mesh.positions[i] * scaleArr[0];
    const sy = mesh.positions[i + 1] * scaleArr[1];
    const sz = mesh.positions[i + 2] * scaleArr[2];
    pos[i] = sx * cosY + sz * sinY + offset[0];
    pos[i + 1] = sy + offset[1];
    pos[i + 2] = -sx * sinY + sz * cosY + offset[2];

    const nx = mesh.normals[i] * invSx;
    const ny = mesh.normals[i + 1] * invSy;
    const nz = mesh.normals[i + 2] * invSz;
    const rnx = nx * cosY + nz * sinY;
    const rnz = -nx * sinY + nz * cosY;
    const [ux, uy, uz] = normalizeVec3(rnx, ny, rnz, 1);
    norm[i] = ux;
    norm[i + 1] = uy;
    norm[i + 2] = uz;
  }

  return finalizeMeshBuffer({
    positions: pos,
    normals: norm,
    uvs: new Float32Array(mesh.uvs),
    indices: new Uint32Array(mesh.indices),
    expectClosed: mesh.isWatertight,
    primitiveType: mesh.primitiveType,
    metadata: mesh.metadata
  });
}

/**
 * Merges multiple mesh buffers (with optional per-entry `[dx, dy, dz]` offsets)
 * into a single typed mesh buffer.
 * @param {Array<object>} entries
 * @param {object} [opts]
 */
export function mergeMeshes(entries, opts = {}) {
  let totalVerts = 0;
  let totalIdx = 0;
  const items = [];

  for (let i = 0; i < entries.length; i++) {
    const item = entries[i];
    if (!item) continue;
    const mesh = item.mesh || item;
    if (!mesh.positions || !mesh.indices || mesh.indices.length === 0) continue;
    const offset = item.offset || [0, 0, 0];
    const scale = typeof item.scale === 'number' ? item.scale : 1;
    items.push({ mesh, offset, scale });
    totalVerts += Math.floor(mesh.positions.length / 3);
    totalIdx += mesh.indices.length;
  }

  const positions = new Float32Array(totalVerts * 3);
  const normals = new Float32Array(totalVerts * 3);
  const uvs = new Float32Array(totalVerts * 2);
  const indices = new Uint32Array(totalIdx);

  let vBase = 0;
  let iBase = 0;
  let allClosed = items.length > 0;

  for (let k = 0; k < items.length; k++) {
    const { mesh, offset, scale } = items[k];
    if (!mesh.isWatertight) allClosed = false;
    const vc = Math.floor(mesh.positions.length / 3);
    for (let v = 0; v < vc; v++) {
      positions[(vBase + v) * 3] = mesh.positions[v * 3] * scale + offset[0];
      positions[(vBase + v) * 3 + 1] = mesh.positions[v * 3 + 1] * scale + offset[1];
      positions[(vBase + v) * 3 + 2] = mesh.positions[v * 3 + 2] * scale + offset[2];
      normals[(vBase + v) * 3] = mesh.normals[v * 3];
      normals[(vBase + v) * 3 + 1] = mesh.normals[v * 3 + 1];
      normals[(vBase + v) * 3 + 2] = mesh.normals[v * 3 + 2];
      uvs[(vBase + v) * 2] = mesh.uvs[v * 2];
      uvs[(vBase + v) * 2 + 1] = mesh.uvs[v * 2 + 1];
    }
    for (let j = 0; j < mesh.indices.length; j++) {
      indices[iBase + j] = mesh.indices[j] + vBase;
    }
    vBase += vc;
    iBase += mesh.indices.length;
  }

  return finalizeMeshBuffer({
    positions,
    normals,
    uvs,
    indices,
    expectClosed: opts.expectClosed !== undefined ? opts.expectClosed : allClosed,
    weldEps: opts.weldEps ?? 1e-4,
    primitiveType: opts.primitiveType || 'merged_mesh',
    metadata: opts.metadata || { partCount: items.length }
  });
}

class MeshScratchBuilder {
  constructor() {
    this.positions = [];
    this.normals = [];
    this.uvs = [];
    this.indices = [];
  }

  get vertexCount() {
    return this.positions.length / 3;
  }

  addVertex(x, y, z, nx = 0, ny = 1, nz = 0, u = 0, v = 0) {
    const idx = this.positions.length / 3;
    this.positions.push(x, y, z);
    this.normals.push(nx, ny, nz);
    this.uvs.push(u, v);
    return idx;
  }

  addTriangle(a, b, c) {
    if (a !== b && b !== c && c !== a) {
      this.indices.push(a, b, c);
    }
  }

  addQuad(a, b, c, d) {
    this.addTriangle(a, b, c);
    this.addTriangle(a, c, d);
  }

  addFlatPolygon(loop, uvScale = 0.5) {
    if (loop.length < 3) return;
    const [nx, ny, nz] = polygonNewellNormal(loop);
    let tx = -nz;
    let ty = 0;
    let tz = nx;
    if (Math.hypot(tx, ty, tz) < 1e-5) {
      tx = 1;
      ty = 0;
      tz = 0;
    }
    [tx, ty, tz] = normalizeVec3(tx, ty, tz, 1);
    const [bx, by, bz] = cross3(nx, ny, nz, tx, ty, tz);
    const c = centroidOfLoop(loop);

    const base = this.vertexCount;
    for (let i = 0; i < loop.length; i++) {
      const p = loop[i];
      const dx = p[0] - c[0];
      const dy = p[1] - c[1];
      const dz = p[2] - c[2];
      const u = 0.5 + dot3(dx, dy, dz, tx, ty, tz) * uvScale;
      const v = 0.5 + dot3(dx, dy, dz, bx, by, bz) * uvScale;
      this.addVertex(p[0], p[1], p[2], nx, ny, nz, u, v);
    }

    if (loop.length === 3) {
      this.addTriangle(base, base + 1, base + 2);
      return;
    }

    const ear = triangulatePolygonEarClipping(loop, [nx, ny, nz]);
    for (let i = 0; i + 2 < ear.triangles.length; i += 3) {
      this.addTriangle(
        base + ear.triangles[i],
        base + ear.triangles[i + 1],
        base + ear.triangles[i + 2]
      );
    }
  }

  build(opts = {}) {
    return finalizeMeshBuffer({
      positions: new Float32Array(this.positions),
      normals: new Float32Array(this.normals),
      uvs: new Float32Array(this.uvs),
      indices: new Uint32Array(this.indices),
      ...opts
    });
  }
}

/* ========================================================================== */
/* SECTION 1: 3D POLYGONS & POLYHEDRA (CONVEX AND CONCAVE)                    */
/* ========================================================================== */

function pointInTriangle2D(px, py, ax, ay, bx, by, cx, cy) {
  const c0 = (bx - ax) * (py - ay) - (by - ay) * (px - ax);
  const c1 = (cx - bx) * (py - by) - (cy - by) * (px - bx);
  const c2 = (ax - cx) * (py - cy) - (ay - cy) * (px - cx);
  return c0 >= -1e-9 && c1 >= -1e-9 && c2 >= -1e-9;
}

/**
 * Robust ear-clipping triangulator for arbitrary convex or non-convex planar /
 * near-planar 2D or 3D polygons.
 * @param {Array<number[]>} points
 * @param {number[]|null} [planeNormal=null]
 * @returns {{
 *   triangles: Uint32Array,
 *   signedArea2D: number,
 *   normal: number[],
 *   projected2D: Float64Array
 * }}
 */
export function triangulatePolygonEarClipping(points, planeNormal = null) {
  if (!Array.isArray(points) || points.length < 3) {
    return {
      triangles: new Uint32Array(0),
      signedArea2D: 0,
      normal: [0, 1, 0],
      projected2D: new Float64Array(0)
    };
  }

  const pts3D = points.map((p) => (p.length >= 3 ? [p[0], p[1], p[2]] : [p[0], 0, p[1]]));
  let count = pts3D.length;
  if (count > 3) {
    const first = pts3D[0];
    const last = pts3D[count - 1];
    if (Math.hypot(first[0] - last[0], first[1] - last[1], first[2] - last[2]) < 1e-8) {
      count -= 1;
    }
  }
  if (count < 3) {
    return {
      triangles: new Uint32Array(0),
      signedArea2D: 0,
      normal: [0, 1, 0],
      projected2D: new Float64Array(0)
    };
  }

  const trimmed = pts3D.slice(0, count);
  const normal = planeNormal && Math.hypot(planeNormal[0], planeNormal[1], planeNormal[2]) > 1e-8
    ? normalizeVec3(planeNormal[0], planeNormal[1], planeNormal[2], 1)
    : polygonNewellNormal(trimmed);

  let refX = 0;
  let refY = 0;
  let refZ = 1;
  if (Math.abs(normal[2]) > 0.9) {
    refX = 1;
    refY = 0;
    refZ = 0;
  }
  let [tx, ty, tz] = cross3(refX, refY, refZ, normal[0], normal[1], normal[2]);
  [tx, ty, tz] = normalizeVec3(tx, ty, tz, 1);
  const [bx, by, bz] = cross3(normal[0], normal[1], normal[2], tx, ty, tz);

  const proj = new Float64Array(count * 2);
  const c = centroidOfLoop(trimmed);
  for (let i = 0; i < count; i++) {
    const dx = trimmed[i][0] - c[0];
    const dy = trimmed[i][1] - c[1];
    const dz = trimmed[i][2] - c[2];
    proj[i * 2] = dot3(dx, dy, dz, tx, ty, tz);
    proj[i * 2 + 1] = dot3(dx, dy, dz, bx, by, bz);
  }

  let area2 = 0;
  for (let i = 0; i < count; i++) {
    const j = (i + 1) % count;
    area2 += proj[i * 2] * proj[j * 2 + 1] - proj[j * 2] * proj[i * 2 + 1];
  }
  const reverse = area2 < 0;
  const active = [];
  if (reverse) {
    for (let i = count - 1; i >= 0; i--) active.push(i);
  } else {
    for (let i = 0; i < count; i++) active.push(i);
  }

  const out = [];
  let guard = count * count + 16;
  while (active.length > 3 && guard-- > 0) {
    const m = active.length;
    let bestEarPos = -1;
    let bestQuality = -Infinity;

    for (let pass = 0; pass < 2 && bestEarPos < 0; pass++) {
      const eps = pass === 0 ? 1e-11 : -1e-9;
      for (let i = 0; i < m; i++) {
        const iPrev = active[(i - 1 + m) % m];
        const iCurr = active[i];
        const iNext = active[(i + 1) % m];

        const ax = proj[iPrev * 2];
        const ay = proj[iPrev * 2 + 1];
        const cx0 = proj[iCurr * 2];
        const cy0 = proj[iCurr * 2 + 1];
        const nx0 = proj[iNext * 2];
        const ny0 = proj[iNext * 2 + 1];

        const cross = (cx0 - ax) * (ny0 - ay) - (cy0 - ay) * (nx0 - ax);
        if (cross <= eps) continue;

        let containsOther = false;
        if (pass === 0) {
          for (let j = 0; j < m; j++) {
            const idx = active[j];
            if (idx === iPrev || idx === iCurr || idx === iNext) continue;
            const px = proj[idx * 2];
            const py = proj[idx * 2 + 1];
            if (
              Math.hypot(px - ax, py - ay) < 1e-9 ||
              Math.hypot(px - cx0, py - cy0) < 1e-9 ||
              Math.hypot(px - nx0, py - ny0) < 1e-9
            ) {
              continue;
            }
            if (pointInTriangle2D(px, py, ax, ay, cx0, cy0, nx0, ny0)) {
              containsOther = true;
              break;
            }
          }
        }
        if (containsOther) continue;

        const perimSq =
          (cx0 - ax) ** 2 + (cy0 - ay) ** 2 +
          (nx0 - cx0) ** 2 + (ny0 - cy0) ** 2 +
          (ax - nx0) ** 2 + (ay - ny0) ** 2;
        const quality = cross / Math.max(1e-12, perimSq);
        if (quality > bestQuality) {
          bestQuality = quality;
          bestEarPos = i;
        }
      }
    }

    if (bestEarPos < 0) {
      bestEarPos = 0;
    }

    const iPrev = active[(bestEarPos - 1 + m) % m];
    const iCurr = active[bestEarPos];
    const iNext = active[(bestEarPos + 1) % m];
    if (reverse) {
      out.push(iPrev, iNext, iCurr);
    } else {
      out.push(iPrev, iCurr, iNext);
    }
    active.splice(bestEarPos, 1);
  }

  if (active.length === 3) {
    if (reverse) {
      out.push(active[0], active[2], active[1]);
    } else {
      out.push(active[0], active[1], active[2]);
    }
  }

  return {
    triangles: new Uint32Array(out),
    signedArea2D: 0.5 * area2,
    normal,
    projected2D: proj
  };
}

/**
 * Extrudes an arbitrary convex or non-convex 2D/3D polygon into a watertight 3D body.
 * @param {Array<number[]>} polygonPoints
 * @param {object} [opts]
 */
export function createExtrudedPolygonMesh(polygonPoints, opts = {}) {
  const height = Math.max(1e-3, Number(opts.height ?? 1.0));
  const bevelSize = Math.max(0, Number(opts.bevelSize ?? 0.0));
  const bevelHeight = bevelSize > 0
    ? clamp(Number(opts.bevelHeight ?? Math.min(0.25 * height, bevelSize)), 1e-4, 0.45 * height)
    : 0;
  const twist = Number(opts.twist ?? 0.0);

  const raw2D = polygonPoints.map((p) => (p.length >= 3 ? [p[0], p[2]] : [p[0], p[1]]));
  let count = raw2D.length;
  if (count > 3 && Math.hypot(raw2D[0][0] - raw2D[count - 1][0], raw2D[0][1] - raw2D[count - 1][1]) < 1e-8) {
    count -= 1;
  }
  const poly = raw2D.slice(0, count);

  // Orient loop so 3D ground polygon (x, 0, z) has +Y upward normal: sum (z_i x_{i+1} - x_i z_{i+1}) > 0.
  let signed2 = 0;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    signed2 += a[1] * b[0] - a[0] * b[1];
  }
  if (signed2 < 0) poly.reverse();

  let cx = 0;
  let cz = 0;
  for (let i = 0; i < poly.length; i++) {
    cx += poly[i][0];
    cz += poly[i][1];
  }
  cx /= poly.length;
  cz /= poly.length;

  const makeRing3D = (y, radialInset, rotAngle) => {
    const cA = Math.cos(rotAngle);
    const sA = Math.sin(rotAngle);
    return poly.map(([px, pz]) => {
      const dx = px - cx;
      const dz = pz - cz;
      const len = Math.hypot(dx, dz);
      const scale = len > 1e-6 ? Math.max(0.15, (len - radialInset) / len) : 1;
      const sx = dx * scale;
      const sz = dz * scale;
      return [
        cx + sx * cA + sz * sA,
        y,
        cz - sx * sA + sz * cA
      ];
    });
  };

  const levels = [];
  if (bevelSize > 1e-6 && bevelHeight > 1e-6) {
    levels.push(makeRing3D(0, bevelSize, 0));
    levels.push(makeRing3D(bevelHeight, 0, twist * (bevelHeight / height)));
    levels.push(makeRing3D(height - bevelHeight, 0, twist * ((height - bevelHeight) / height)));
    levels.push(makeRing3D(height, bevelSize, twist));
  } else {
    levels.push(makeRing3D(0, 0, 0));
    levels.push(makeRing3D(height, 0, twist));
  }

  const builder = new MeshScratchBuilder();
  const topLoop = levels[levels.length - 1];
  const botLoop = levels[0].slice().reverse();
  builder.addFlatPolygon(topLoop);
  builder.addFlatPolygon(botLoop);

  for (let lv = 0; lv + 1 < levels.length; lv++) {
    const r0 = levels[lv];
    const r1 = levels[lv + 1];
    for (let i = 0; i < poly.length; i++) {
      const j = (i + 1) % poly.length;
      builder.addFlatPolygon([r0[i], r0[j], r1[j], r1[i]]);
    }
  }

  return builder.build({
    expectClosed: true,
    primitiveType: 'extruded_polygon',
    metadata: { vertexLoopSize: poly.length, height, bevelSize, isConcaveInput: opts.isConcave ?? false }
  });
}

function createBaseIcosahedronTopology(radius = 1.0) {
  const norm = 1 / Math.hypot(1, PHI);
  const a = radius * norm;
  const b = radius * PHI * norm;
  // Vertex 0 and 3 aligned near poles; all 12 golden-rectangle vertices.
  const verts = [
    [-a, b, 0], [a, b, 0], [-a, -b, 0], [a, -b, 0],
    [0, -a, b], [0, a, b], [0, -a, -b], [0, a, -b],
    [b, 0, -a], [b, 0, a], [-b, 0, -a], [-b, 0, a]
  ];
  const faces = [
    [0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11],
    [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8],
    [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9],
    [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1]
  ];
  return { verts, faces };
}

function subdivideSphereMesh(baseVerts, baseFaces, subdivisions, radius) {
  let verts = baseVerts.map((v) => {
    const [ux, uy, uz] = normalizeVec3(v[0], v[1], v[2], 1);
    return [ux * radius, uy * radius, uz * radius];
  });
  let faces = baseFaces.map((f) => [f[0], f[1], f[2]]);

  for (let s = 0; s < subdivisions; s++) {
    const midCache = new Map();
    const getMid = (i0, i1) => {
      const lo = i0 < i1 ? i0 : i1;
      const hi = i0 < i1 ? i1 : i0;
      const key = `${lo}_${hi}`;
      let idx = midCache.get(key);
      if (idx === undefined) {
        const p0 = verts[i0];
        const p1 = verts[i1];
        const [ux, uy, uz] = normalizeVec3(
          0.5 * (p0[0] + p1[0]),
          0.5 * (p0[1] + p1[1]),
          0.5 * (p0[2] + p1[2]),
          1
        );
        idx = verts.length;
        verts.push([ux * radius, uy * radius, uz * radius]);
        midCache.set(key, idx);
      }
      return idx;
    };

    const nextFaces = [];
    for (let f = 0; f < faces.length; f++) {
      const [a, b, c] = faces[f];
      const ab = getMid(a, b);
      const bc = getMid(b, c);
      const ca = getMid(c, a);
      nextFaces.push([a, ab, ca], [b, bc, ab], [c, ca, bc], [ab, bc, ca]);
    }
    faces = nextFaces;
  }

  return { verts, faces };
}

/**
 * Golden Icosahedron (exact golden-rectangle Platonic polyhedron, optional subdivision).
 * @param {object} [opts]
 */
export function createGoldenIcosahedron(opts = {}) {
  const radius = Math.max(1e-3, Number(opts.radius ?? 1.0));
  const detail = clamp(Math.trunc(Number(opts.detail ?? 0)), 0, 4);
  const flatShaded = opts.flatShaded !== false;
  const base = createBaseIcosahedronTopology(radius);
  const { verts, faces } = subdivideSphereMesh(base.verts, base.faces, detail, radius);

  if (flatShaded) {
    const builder = new MeshScratchBuilder();
    for (let f = 0; f < faces.length; f++) {
      const [a, b, c] = faces[f];
      builder.addFlatPolygon([verts[a], verts[b], verts[c]], 0.5 / radius);
    }
    return builder.build({
      expectClosed: true,
      primitiveType: 'golden_icosahedron',
      metadata: { radius, detail }
    });
  }

  const positions = new Float32Array(verts.length * 3);
  const normals = new Float32Array(verts.length * 3);
  for (let i = 0; i < verts.length; i++) {
    positions[i * 3] = verts[i][0];
    positions[i * 3 + 1] = verts[i][1];
    positions[i * 3 + 2] = verts[i][2];
    const [ux, uy, uz] = normalizeVec3(verts[i][0], verts[i][1], verts[i][2], 1);
    normals[i * 3] = ux;
    normals[i * 3 + 1] = uy;
    normals[i * 3 + 2] = uz;
  }
  const indices = new Uint32Array(faces.length * 3);
  for (let f = 0; f < faces.length; f++) {
    indices[f * 3] = faces[f][0];
    indices[f * 3 + 1] = faces[f][1];
    indices[f * 3 + 2] = faces[f][2];
  }
  return finalizeMeshBuffer({
    positions,
    normals,
    indices,
    expectClosed: true,
    primitiveType: 'golden_icosahedron',
    metadata: { radius, detail }
  });
}

function getGoldenDodecahedronFaces(radius = 1.0) {
  const ico = createBaseIcosahedronTopology(1.0);
  const dualVerts = ico.faces.map(([a, b, c]) => {
    const va = ico.verts[a];
    const vb = ico.verts[b];
    const vc = ico.verts[c];
    const [ux, uy, uz] = normalizeVec3(
      va[0] + vb[0] + vc[0],
      va[1] + vb[1] + vc[1],
      va[2] + vb[2] + vc[2],
      1
    );
    return [ux * radius, uy * radius, uz * radius];
  });

  const pentagons = [];
  for (let v = 0; v < ico.verts.length; v++) {
    const centerDir = normalizeVec3(ico.verts[v][0], ico.verts[v][1], ico.verts[v][2], 1);
    const incident = [];
    for (let f = 0; f < ico.faces.length; f++) {
      const tri = ico.faces[f];
      if (tri[0] === v || tri[1] === v || tri[2] === v) {
        incident.push(f);
      }
    }
    let ref = [0, 1, 0];
    if (Math.abs(centerDir[1]) > 0.9) ref = [1, 0, 0];
    const [tx, ty, tz] = normalizeVec3(...cross3(ref[0], ref[1], ref[2], centerDir[0], centerDir[1], centerDir[2]), 1);
    const [bx, by, bz] = cross3(centerDir[0], centerDir[1], centerDir[2], tx, ty, tz);

    incident.sort((fa, fb) => {
      const pa = dualVerts[fa];
      const pb = dualVerts[fb];
      const angA = Math.atan2(dot3(pa[0], pa[1], pa[2], bx, by, bz), dot3(pa[0], pa[1], pa[2], tx, ty, tz));
      const angB = Math.atan2(dot3(pb[0], pb[1], pb[2], bx, by, bz), dot3(pb[0], pb[1], pb[2], tx, ty, tz));
      return angA - angB;
    });
    pentagons.push(incident.map((fi) => dualVerts[fi]));
  }
  return pentagons;
}

/**
 * Golden Dodecahedron (12 regular pentagonal faces dual to the Golden Icosahedron).
 * @param {object} [opts]
 */
export function createGoldenDodecahedron(opts = {}) {
  const radius = Math.max(1e-3, Number(opts.radius ?? 1.0));
  const pentagons = getGoldenDodecahedronFaces(radius);
  const builder = new MeshScratchBuilder();
  for (let i = 0; i < pentagons.length; i++) {
    builder.addFlatPolygon(pentagons[i], 0.5 / radius);
  }
  return builder.build({
    expectClosed: true,
    primitiveType: 'golden_dodecahedron',
    metadata: { radius, faceCount: 12 }
  });
}

/**
 * Closed watertight botanical phytomer frustum with configurable taper, twist,
 * and axial/radial segmentation.
 * @param {object} [opts]
 */
export function createPhytomerFrustum(opts = {}) {
  const bottomRadius = Math.max(1e-3, Number(opts.bottomRadius ?? 0.35));
  const topRadius = Math.max(1e-3, Number(opts.topRadius ?? 0.25));
  const height = Math.max(1e-3, Number(opts.height ?? 1.2));
  const radialSegments = clamp(Math.trunc(Number(opts.radialSegments ?? 16)), 3, 128);
  const heightSegments = clamp(Math.trunc(Number(opts.heightSegments ?? 4)), 1, 64);
  const twist = Number(opts.twist ?? 0.0);
  const taperPower = Math.max(0.15, Number(opts.taperPower ?? 1.0));
  const bulge = Number(opts.bulge ?? 0.0);
  const capEnds = opts.capEnds !== false;

  const builder = new MeshScratchBuilder();
  const rings = [];

  for (let iy = 0; iy <= heightSegments; iy++) {
    const t = iy / heightSegments;
    const y = t * height;
    const s = Math.pow(t, taperPower);
    const r = Math.max(1e-4, bottomRadius + (topRadius - bottomRadius) * s + bulge * Math.sin(Math.PI * t));
    const rot = twist * t;
    const ring = [];
    for (let ir = 0; ir < radialSegments; ir++) {
      const u = ir / radialSegments;
      const theta = u * TAU + rot;
      const x = r * Math.cos(theta);
      const z = r * Math.sin(theta);
      ring.push(builder.addVertex(x, y, z, Math.cos(theta), 0, Math.sin(theta), u, t));
    }
    rings.push(ring);
  }

  for (let iy = 0; iy < heightSegments; iy++) {
    const r0 = rings[iy];
    const r1 = rings[iy + 1];
    for (let ir = 0; ir < radialSegments; ir++) {
      const next = (ir + 1) % radialSegments;
      builder.addQuad(r0[ir], r1[ir], r1[next], r0[next]);
    }
  }

  if (capEnds) {
    const botCenter = builder.addVertex(0, 0, 0, 0, -1, 0, 0.5, 0.5);
    const botRing = [];
    for (let ir = 0; ir < radialSegments; ir++) {
      const theta = (ir / radialSegments) * TAU;
      botRing.push(builder.addVertex(
        bottomRadius * Math.cos(theta),
        0,
        bottomRadius * Math.sin(theta),
        0, -1, 0,
        0.5 + 0.5 * Math.cos(theta),
        0.5 + 0.5 * Math.sin(theta)
      ));
    }
    for (let ir = 0; ir < radialSegments; ir++) {
      const next = (ir + 1) % radialSegments;
      builder.addTriangle(botCenter, botRing[ir], botRing[next]);
    }

    const topCenter = builder.addVertex(0, height, 0, 0, 1, 0, 0.5, 0.5);
    const topRing = [];
    for (let ir = 0; ir < radialSegments; ir++) {
      const theta = (ir / radialSegments) * TAU + twist;
      topRing.push(builder.addVertex(
        topRadius * Math.cos(theta),
        height,
        topRadius * Math.sin(theta),
        0, 1, 0,
        0.5 + 0.5 * Math.cos(theta),
        0.5 + 0.5 * Math.sin(theta)
      ));
    }
    for (let ir = 0; ir < radialSegments; ir++) {
      const next = (ir + 1) % radialSegments;
      builder.addTriangle(topCenter, topRing[next], topRing[ir]);
    }
  }

  return builder.build({
    expectClosed: capEnds,
    recomputeNormals: true,
    primitiveType: 'phytomer_frustum',
    metadata: { bottomRadius, topRadius, height, radialSegments, heightSegments }
  });
}

/**
 * Geodesic Dome (or full geodesic sphere) with optional closed equatorial base cap.
 * @param {object} [opts]
 */
export function createGeodesicDome(opts = {}) {
  const radius = Math.max(1e-3, Number(opts.radius ?? 1.0));
  const subdivisions = clamp(Math.trunc(Number(opts.subdivisions ?? 2)), 1, 4);
  const hemisphere = opts.hemisphere !== false;

  if (!hemisphere) {
    const mesh = createGoldenIcosahedron({ radius, detail: subdivisions, flatShaded: false });
    return { ...mesh, primitiveType: 'geodesic_dome' };
  }

  const radialSegments = 5 * (1 << subdivisions);
  const latRings = Math.max(2, 1 << subdivisions);
  const builder = new MeshScratchBuilder();

  const apex = builder.addVertex(0, radius, 0, 0, 1, 0, 0.5, 1.0);
  const rings = [];
  for (let il = 1; il <= latRings; il++) {
    const phi = (il / latRings) * (Math.PI * 0.5);
    const y = radius * Math.cos(phi);
    const r = radius * Math.sin(phi);
    const phase = (il & 1) ? (Math.PI / radialSegments) : 0;
    const ring = [];
    for (let ir = 0; ir < radialSegments; ir++) {
      const theta = (ir / radialSegments) * TAU + phase;
      const x = r * Math.cos(theta);
      const z = r * Math.sin(theta);
      const [nx, ny, nz] = normalizeVec3(x, y, z, 1);
      ring.push(builder.addVertex(x, y, z, nx, ny, nz, ir / radialSegments, 1 - il / latRings));
    }
    rings.push(ring);
  }

  const firstRing = rings[0];
  for (let ir = 0; ir < radialSegments; ir++) {
    const next = (ir + 1) % radialSegments;
    builder.addTriangle(apex, firstRing[next], firstRing[ir]);
  }

  for (let il = 0; il + 1 < rings.length; il++) {
    const r0 = rings[il];
    const r1 = rings[il + 1];
    for (let ir = 0; ir < radialSegments; ir++) {
      const next = (ir + 1) % radialSegments;
      builder.addQuad(r0[ir], r0[next], r1[next], r1[ir]);
    }
  }

  if (opts.capBase !== false) {
    const baseRing = rings[rings.length - 1];
    const baseCenter = builder.addVertex(0, 0, 0, 0, -1, 0, 0.5, 0.5);
    const capVerts = [];
    for (let ir = 0; ir < radialSegments; ir++) {
      const idx3 = baseRing[ir] * 3;
      const x = builder.positions[idx3];
      const z = builder.positions[idx3 + 2];
      capVerts.push(builder.addVertex(x, 0, z, 0, -1, 0, 0.5 + 0.5 * (x / radius), 0.5 + 0.5 * (z / radius)));
    }
    for (let ir = 0; ir < radialSegments; ir++) {
      const next = (ir + 1) % radialSegments;
      builder.addTriangle(baseCenter, capVerts[ir], capVerts[next]);
    }
  }

  return builder.build({
    expectClosed: opts.capBase !== false,
    recomputeNormals: true,
    primitiveType: 'geodesic_dome',
    metadata: { radius, subdivisions, hemisphere }
  });
}

/**
 * Dual-Goldberg botanical seed-pod capsule (12 pentagonal + hexagonal dual faces
 * elongated smoothly along the polar axis).
 * @param {object} [opts]
 */
export function createDualGoldbergCapsule(opts = {}) {
  const radius = Math.max(1e-3, Number(opts.radius ?? 0.6));
  const cylinderHeight = Math.max(0.0, Number(opts.cylinderHeight ?? 0.8));
  const subdivisions = clamp(Math.trunc(Number(opts.subdivisions ?? 2)), 1, 3);
  const halfCyl = 0.5 * cylinderHeight;

  const base = createBaseIcosahedronTopology(1.0);
  const { verts, faces } = subdivideSphereMesh(base.verts, base.faces, subdivisions, 1.0);

  const dualDirs = [];
  const dualCenters = faces.map(([a, b, c]) => {
    const va = verts[a];
    const vb = verts[b];
    const vc = verts[c];
    const [ux, uy, uz] = normalizeVec3(
      va[0] + vb[0] + vc[0],
      va[1] + vb[1] + vc[1],
      vc[2] + vb[2] + va[2],
      1
    );
    dualDirs.push([ux, uy, uz]);
    const yShift = uy >= 0 ? halfCyl : -halfCyl;
    return [ux * radius, uy * radius + yShift, uz * radius];
  });

  const vertIncident = Array.from({ length: verts.length }, () => []);
  for (let f = 0; f < faces.length; f++) {
    const [a, b, c] = faces[f];
    vertIncident[a].push(f);
    vertIncident[b].push(f);
    vertIncident[c].push(f);
  }

  const builder = new MeshScratchBuilder();
  let pentagonCount = 0;
  let hexagonCount = 0;

  for (let v = 0; v < verts.length; v++) {
    const inc = vertIncident[v];
    if (inc.length < 3) continue;
    if (inc.length === 5) pentagonCount += 1;
    else if (inc.length === 6) hexagonCount += 1;

    const dir = normalizeVec3(verts[v][0], verts[v][1], verts[v][2], 1);
    let ref = [0, 1, 0];
    if (Math.abs(dir[1]) > 0.9) ref = [1, 0, 0];
    const [tx, ty, tz] = normalizeVec3(...cross3(ref[0], ref[1], ref[2], dir[0], dir[1], dir[2]), 1);
    const [bx, by, bz] = cross3(dir[0], dir[1], dir[2], tx, ty, tz);

    inc.sort((fa, fb) => {
      const pa = dualDirs[fa];
      const pb = dualDirs[fb];
      const angA = Math.atan2(dot3(pa[0], pa[1], pa[2], bx, by, bz), dot3(pa[0], pa[1], pa[2], tx, ty, tz));
      const angB = Math.atan2(dot3(pb[0], pb[1], pb[2], bx, by, bz), dot3(pb[0], pb[1], pb[2], tx, ty, tz));
      return angA - angB;
    });

    const poly = inc.map((fi) => dualCenters[fi]);
    const fc = centroidOfLoop(poly);
    const [nx, ny, nz] = polygonNewellNormal(poly);
    const cIdx = builder.addVertex(fc[0], fc[1], fc[2], nx, ny, nz, 0.5, 0.5);
    const ringIdx = poly.map((p, k) => {
      const ang = (k / poly.length) * TAU;
      return builder.addVertex(
        p[0], p[1], p[2],
        nx, ny, nz,
        0.5 + 0.45 * Math.cos(ang),
        0.5 + 0.45 * Math.sin(ang)
      );
    });
    for (let k = 0; k < ringIdx.length; k++) {
      builder.addTriangle(cIdx, ringIdx[k], ringIdx[(k + 1) % ringIdx.length]);
    }
  }

  return builder.build({
    expectClosed: true,
    recomputeNormals: true,
    primitiveType: 'dual_goldberg_capsule',
    metadata: { radius, cylinderHeight, subdivisions, pentagonCount, hexagonCount }
  });
}

/**
 * Parametric concave Stellated Polyhedron (Small/Great Stellated Dodecahedron
 * or Triakis-Stellated Icosahedron) with closed watertight re-entrant dihedral valleys.
 * @param {object} [opts]
 */
export function createStellatedPolyhedron(opts = {}) {
  const baseType = opts.baseType === 'icosahedron' ? 'icosahedron' : 'dodecahedron';
  const radius = Math.max(1e-3, Number(opts.radius ?? 0.65));
  const spikeHeight = Math.max(0.05 * radius, Number(opts.spikeHeight ?? radius * PHI * 0.78));

  const baseFaces = baseType === 'icosahedron'
    ? (() => {
        const ico = createBaseIcosahedronTopology(radius);
        return ico.faces.map(([a, b, c]) => [ico.verts[a], ico.verts[b], ico.verts[c]]);
      })()
    : getGoldenDodecahedronFaces(radius);

  const builder = new MeshScratchBuilder();
  for (let f = 0; f < baseFaces.length; f++) {
    const loop = baseFaces[f];
    const center = centroidOfLoop(loop);
    let [nx, ny, nz] = polygonNewellNormal(loop);
    if (dot3(center[0], center[1], center[2], nx, ny, nz) < 0) {
      nx = -nx;
      ny = -ny;
      nz = -nz;
    }
    const apex = [
      center[0] + nx * spikeHeight,
      center[1] + ny * spikeHeight,
      center[2] + nz * spikeHeight
    ];
    for (let i = 0; i < loop.length; i++) {
      const a = loop[i];
      const b = loop[(i + 1) % loop.length];
      builder.addFlatPolygon([a, b, apex], 0.5 / (radius + spikeHeight));
    }
  }

  return builder.build({
    expectClosed: true,
    primitiveType: 'stellated_polyhedron',
    metadata: { baseType, radius, spikeHeight, spikeCount: baseFaces.length, isConcave: true }
  });
}

/**
 * Helper building a closed watertight polar-revolved 3D body from a sequence of
 * positive-radius rings connecting a bottom pole to a top/interior pole.
 */
function buildPolarClosedBody(bottomPole, ringProfiles, topPole, primitiveType, metadata) {
  const builder = new MeshScratchBuilder();
  const radialSegments = ringProfiles[0].length;
  const botIdx = builder.addVertex(bottomPole[0], bottomPole[1], bottomPole[2], 0, -1, 0, 0.5, 0);

  const ringIndices = [];
  for (let r = 0; r < ringProfiles.length; r++) {
    const vCoord = (r + 1) / (ringProfiles.length + 1);
    const prof = ringProfiles[r];
    const row = [];
    for (let i = 0; i < radialSegments; i++) {
      const p = prof[i];
      row.push(builder.addVertex(p[0], p[1], p[2], 0, 1, 0, i / radialSegments, vCoord));
    }
    ringIndices.push(row);
  }

  const topIdx = builder.addVertex(topPole[0], topPole[1], topPole[2], 0, 1, 0, 0.5, 1);

  // Bottom pole fan (outward -Y when ring goes CCW in XZ angle theta -> [cos, sin])
  const firstRow = ringIndices[0];
  for (let i = 0; i < radialSegments; i++) {
    const next = (i + 1) % radialSegments;
    builder.addTriangle(botIdx, firstRow[i], firstRow[next]);
  }

  for (let r = 0; r + 1 < ringIndices.length; r++) {
    const r0 = ringIndices[r];
    const r1 = ringIndices[r + 1];
    for (let i = 0; i < radialSegments; i++) {
      const next = (i + 1) % radialSegments;
      builder.addQuad(r0[i], r1[i], r1[next], r0[next]);
    }
  }

  const lastRow = ringIndices[ringIndices.length - 1];
  for (let i = 0; i < radialSegments; i++) {
    const next = (i + 1) % radialSegments;
    builder.addTriangle(topIdx, lastRow[next], lastRow[i]);
  }

  return builder.build({
    expectClosed: true,
    recomputeNormals: true,
    weldSmoothNormals: true,
    primitiveType,
    metadata
  });
}

/**
 * Invaginated concave floral cupule / hypanthium with deep interior receptacle
 * cavity, lobed rim, and closed watertight inner + outer walls.
 * @param {object} [opts]
 */
export function createInvaginatedFloralCupule(opts = {}) {
  const outerRadius = Math.max(0.08, Number(opts.outerRadius ?? 0.85));
  const wallThickness = clamp(Number(opts.wallThickness ?? 0.12 * outerRadius), 0.03 * outerRadius, 0.4 * outerRadius);
  const height = Math.max(0.1, Number(opts.height ?? 0.95));
  const cupDepth = clamp(Number(opts.cupDepth ?? 0.72 * height), 0.25 * height, 0.88 * height);
  const radialSegments = clamp(Math.trunc(Number(opts.radialSegments ?? 32)), 10, 128);
  const profileSteps = clamp(Math.trunc(Number(opts.profileSteps ?? 10)), 5, 48);
  const rimLobes = Math.max(0, Math.trunc(Number(opts.rimLobes ?? 5)));
  const lobeAmplitude = clamp(Number(opts.lobeAmplitude ?? 0.08 * height), 0, 0.25 * height);

  const floorY = height - cupDepth;
  const ringProfiles = [];

  // Outer wall ascending from y=0 to lobed rim y=height
  for (let s = 1; s <= profileSteps; s++) {
    const t = s / profileSteps;
    const baseR = outerRadius * (0.28 + 0.72 * Math.sin(t * Math.PI * 0.58));
    const ring = [];
    for (let i = 0; i < radialSegments; i++) {
      const theta = (i / radialSegments) * TAU;
      const lobe = rimLobes > 0 ? lobeAmplitude * Math.pow(t, 2) * Math.cos(rimLobes * theta) : 0;
      const r = baseR * (1 + 0.06 * Math.sin(rimLobes * theta) * t);
      const y = t * height + lobe;
      ring.push([r * Math.cos(theta), y, r * Math.sin(theta)]);
    }
    ringProfiles.push(ring);
  }

  // Rounded rim crest curving inward
  const innerRimR = Math.max(0.04, outerRadius * 0.965 - wallThickness);
  const crestRing = [];
  for (let i = 0; i < radialSegments; i++) {
    const theta = (i / radialSegments) * TAU;
    const lobe = rimLobes > 0 ? lobeAmplitude * Math.cos(rimLobes * theta) : 0;
    const rMid = 0.5 * (outerRadius * (1 + 0.06 * Math.sin(rimLobes * theta)) + innerRimR);
    crestRing.push([rMid * Math.cos(theta), height + lobe + 0.35 * wallThickness, rMid * Math.sin(theta)]);
  }
  ringProfiles.push(crestRing);

  // Inner invaginated concave cavity descending to floorY
  for (let s = 0; s < profileSteps; s++) {
    const t = s / profileSteps; // 0 at inner rim, -> 1 near cavity floor
    const u = 1 - t;
    const rBase = Math.max(0.05 * outerRadius, innerRimR * Math.pow(u, 0.72));
    const ring = [];
    for (let i = 0; i < radialSegments; i++) {
      const theta = (i / radialSegments) * TAU;
      const lobe = rimLobes > 0 ? lobeAmplitude * Math.pow(u, 2.5) * Math.cos(rimLobes * theta) : 0;
      const y = floorY + (height - floorY) * Math.pow(u, 1.25) + lobe;
      ring.push([rBase * Math.cos(theta), y, rBase * Math.sin(theta)]);
    }
    ringProfiles.push(ring);
  }

  return buildPolarClosedBody(
    [0, 0, 0],
    ringProfiles,
    [0, floorY, 0],
    'invaginated_floral_cupule',
    { outerRadius, height, cupDepth, wallThickness, rimLobes, isConcave: true }
  );
}

/**
 * Fluted concave succulent body / columnar rosette stem with non-convex star
 * rib cross-sections and optional phyllotactic twist.
 * @param {object} [opts]
 */
export function createFlutedSucculentBody(opts = {}) {
  const radius = Math.max(0.05, Number(opts.radius ?? 0.65));
  const height = Math.max(0.1, Number(opts.height ?? 1.5));
  const ribCount = clamp(Math.trunc(Number(opts.ribCount ?? 8)), 3, 34);
  const fluteDepth = clamp(Number(opts.fluteDepth ?? 0.36), 0.05, 0.72);
  const twist = Number(opts.twist ?? GOLDEN_ANGLE * 0.25);
  const radialSegments = Math.max(ribCount * 6, Math.trunc(Number(opts.radialSegments ?? ribCount * 6)));
  const verticalSegments = clamp(Math.trunc(Number(opts.verticalSegments ?? 18)), 4, 96);

  const ringProfiles = [];
  for (let iv = 1; iv < verticalSegments; iv++) {
    const t = iv / verticalSegments;
    const y = t * height;
    const envelope = Math.sin(Math.PI * Math.pow(t, 0.78));
    const baseR = radius * (0.22 + 0.88 * envelope);
    const rot = twist * t;
    const ring = [];
    for (let ir = 0; ir < radialSegments; ir++) {
      const theta = (ir / radialSegments) * TAU;
      const wave = Math.abs(Math.cos(0.5 * ribCount * (theta - rot)));
      const flute = 1 - fluteDepth * (1 - Math.pow(wave, 1.8));
      const r = Math.max(1e-3, baseR * flute);
      ring.push([r * Math.cos(theta), y, r * Math.sin(theta)]);
    }
    ringProfiles.push(ring);
  }

  return buildPolarClosedBody(
    [0, 0, 0],
    ringProfiles,
    [0, height, 0],
    'fluted_succulent_body',
    { radius, height, ribCount, fluteDepth, twist, isConcave: true }
  );
}

/**
 * Carved 3D lanceolate organ/bract with a negative-space adaxial trough cavity
 * and keeled abaxial spine, closed and watertight.
 * @param {object} [opts]
 */
export function createCarvedLanceolateBody(opts = {}) {
  const length = Math.max(0.1, Number(opts.length ?? 1.6));
  const width = Math.max(0.05, Number(opts.width ?? 0.55));
  const thickness = Math.max(0.03, Number(opts.thickness ?? 0.22));
  const cavityDepth = clamp(Number(opts.cavityDepth ?? 0.65), 0.1, 0.85);
  const radialSegments = clamp(Math.trunc(Number(opts.radialSegments ?? 28)), 12, 96);
  const lengthSegments = clamp(Math.trunc(Number(opts.lengthSegments ?? 18)), 5, 96);

  const ringProfiles = [];
  for (let il = 1; il < lengthSegments; il++) {
    const t = il / lengthSegments;
    const y = t * length;
    const archZ = -0.14 * length * Math.sin(Math.PI * t);
    const bladeEnv = Math.pow(Math.sin(Math.PI * Math.pow(t, 0.72)), 0.85);
    const halfW = 0.5 * width * Math.max(0.08, bladeEnv);
    const halfT = 0.5 * thickness * Math.max(0.12, bladeEnv);

    const ring = [];
    for (let ir = 0; ir < radialSegments; ir++) {
      const theta = (ir / radialSegments) * TAU;
      const cosT = Math.cos(theta);
      const sinT = Math.sin(theta);
      const x = halfW * cosT;
      let zLocal;
      if (sinT >= 0) {
        // Adaxial surface carved inward toward abaxial keel to form a concave trough
        const indent = cavityDepth * bladeEnv * Math.pow(sinT, 1.5);
        zLocal = halfT * sinT * (1 - indent) - indent * halfT * 0.55;
      } else {
        // Abaxial keeled dorsal ridge
        const keel = 1 + 0.35 * Math.pow(Math.abs(sinT), 3);
        zLocal = halfT * sinT * keel;
      }
      ring.push([x, y, archZ + zLocal]);
    }
    ringProfiles.push(ring);
  }

  return buildPolarClosedBody(
    [0, 0, 0],
    ringProfiles,
    [0, length, 0],
    'carved_lanceolate_body',
    { length, width, thickness, cavityDepth, isConcave: true }
  );
}

/* ========================================================================== */
/* SECTION 2: SPACE-FILLING SHAPES & CELLULAR LATTICES                        */
/* ========================================================================== */

function resolvePorosityConfig(opts = {}, defaultScale = 1.0) {
  const presetName = opts.tissuePreset && TISSUE_POROSITY_PRESETS[opts.tissuePreset]
    ? opts.tissuePreset
    : null;
  const preset = presetName ? TISSUE_POROSITY_PRESETS[presetName] : null;
  const rawPorosity = opts.porosity !== undefined
    ? Number(opts.porosity)
    : (opts.aperture !== undefined ? Number(opts.aperture) : (preset ? preset.porosity : 0.0));
  const porosity = clamp(Number.isFinite(rawPorosity) ? rawPorosity : 0.0, 0.0, 0.78);
  const rawThickness = opts.wallThickness !== undefined
    ? Number(opts.wallThickness)
    : (porosity > 0 ? defaultScale * (preset ? preset.wallThicknessRatio : 0.12) : 0.0);
  const wallThickness = porosity > 0
    ? clamp(rawThickness, 0.02 * defaultScale, 0.45 * defaultScale)
    : 0.0;
  return { porosity, wallThickness, tissuePreset: presetName || 'custom' };
}

/**
 * Converts a closed convex polyhedron (specified by face vertex loops and cell center)
 * into either a solid watertight polyhedron (`porosity === 0`) or a 3D trabecular
 * porous foam cell (`porosity > 0`) with watertight inner/outer struts and window tunnels.
 */
function buildCellularPolyhedronMesh(faces, cellCenter, opts = {}, primitiveType = 'cellular_polyhedron') {
  const scale = Math.max(1e-3, Number(opts.scale ?? 1.0));
  const { porosity, wallThickness, tissuePreset } = resolvePorosityConfig(opts, scale);
  const builder = new MeshScratchBuilder();

  const orientedFaces = faces.map((loop) => {
    const fc = centroidOfLoop(loop);
    const [nx, ny, nz] = polygonNewellNormal(loop);
    const outDot = dot3(
      fc[0] - cellCenter[0],
      fc[1] - cellCenter[1],
      fc[2] - cellCenter[2],
      nx, ny, nz
    );
    return outDot < 0 ? loop.slice().reverse() : loop.slice();
  });

  if (porosity <= 1e-5) {
    for (let f = 0; f < orientedFaces.length; f++) {
      builder.addFlatPolygon(orientedFaces[f], 0.5 / scale);
    }
    return builder.build({
      expectClosed: true,
      primitiveType,
      metadata: { faceCount: orientedFaces.length, porosity: 0, wallThickness: 0, tissuePreset }
    });
  }

  const apertureScale = clamp(Math.sqrt(porosity), 0.12, 0.88);
  const innerRatio = clamp(1 - wallThickness / Math.max(1e-4, scale), 0.45, 0.96);

  for (let f = 0; f < orientedFaces.length; f++) {
    const outerLoop = orientedFaces[f];
    const k = outerLoop.length;
    const outerCenter = centroidOfLoop(outerLoop);
    const outerHole = outerLoop.map((p) => [
      outerCenter[0] + apertureScale * (p[0] - outerCenter[0]),
      outerCenter[1] + apertureScale * (p[1] - outerCenter[1]),
      outerCenter[2] + apertureScale * (p[2] - outerCenter[2])
    ]);

    const innerLoop = outerLoop.map((p) => [
      cellCenter[0] + innerRatio * (p[0] - cellCenter[0]),
      cellCenter[1] + innerRatio * (p[1] - cellCenter[1]),
      cellCenter[2] + innerRatio * (p[2] - cellCenter[2])
    ]);
    const innerCenter = centroidOfLoop(innerLoop);
    const innerHole = innerLoop.map((p) => [
      innerCenter[0] + apertureScale * (p[0] - innerCenter[0]),
      innerCenter[1] + apertureScale * (p[1] - innerCenter[1]),
      innerCenter[2] + apertureScale * (p[2] - innerCenter[2])
    ]);

    for (let i = 0; i < k; i++) {
      const j = (i + 1) % k;
      // Outer annular face quad (outward normal)
      builder.addFlatPolygon([outerLoop[i], outerLoop[j], outerHole[j], outerHole[i]], 0.5 / scale);
      // Inner annular face quad (inward cavity normal -> reversed winding)
      builder.addFlatPolygon([innerLoop[j], innerLoop[i], innerHole[i], innerHole[j]], 0.5 / scale);
      // Aperture tunnel wall connecting outer hole rim to inner hole rim
      builder.addFlatPolygon([outerHole[i], outerHole[j], innerHole[j], innerHole[i]], 0.5 / scale);
    }
  }

  return builder.build({
    expectClosed: true,
    primitiveType,
    metadata: { faceCount: orientedFaces.length, porosity, wallThickness, tissuePreset }
  });
}

/**
 * 3D Convex Half-Space Voronoi Clipper: clips a bounding cube around `site`
 * against bisecting planes of `neighbors` to produce exact space-filling
 * polyhedral faces (Kelvin, Rhombic Dodecahedron, and A15 Weaire-Phelan cells).
 */
function computeVoronoiCellFaces(site, neighbors, boundHalfExtent = 1.5) {
  const [sx, sy, sz] = site;
  const r = boundHalfExtent;
  const c000 = [sx - r, sy - r, sz - r];
  const c100 = [sx + r, sy - r, sz - r];
  const c110 = [sx + r, sy + r, sz - r];
  const c010 = [sx - r, sy + r, sz - r];
  const c001 = [sx - r, sy - r, sz + r];
  const c101 = [sx + r, sy - r, sz + r];
  const c111 = [sx + r, sy + r, sz + r];
  const c011 = [sx - r, sy + r, sz + r];

  let faces = [
    [c001, c101, c111, c011],
    [c100, c000, c010, c110],
    [c101, c100, c110, c111],
    [c000, c001, c011, c010],
    [c011, c111, c110, c010],
    [c000, c100, c101, c001]
  ];

  const sortedNeighbors = neighbors
    .map((q) => {
      const dx = q[0] - sx;
      const dy = q[1] - sy;
      const dz = q[2] - sz;
      return { q, distSq: dx * dx + dy * dy + dz * dz };
    })
    .filter((item) => item.distSq > 1e-10)
    .sort((a, b) => a.distSq - b.distSq);

  const eps = 1e-7;
  const dedupEps = 1e-5;

  for (let nIdx = 0; nIdx < sortedNeighbors.length; nIdx++) {
    const q = sortedNeighbors[nIdx].q;
    const dx = q[0] - sx;
    const dy = q[1] - sy;
    const dz = q[2] - sz;
    const dist = Math.hypot(dx, dy, dz);
    const nx = dx / dist;
    const ny = dy / dist;
    const nz = dz / dist;
    const mx = 0.5 * (sx + q[0]);
    const my = 0.5 * (sy + q[1]);
    const mz = 0.5 * (sz + q[2]);
    const planeD = nx * mx + ny * my + nz * mz;

    let maxEval = -Infinity;
    for (let f = 0; f < faces.length; f++) {
      for (let v = 0; v < faces[f].length; v++) {
        const p = faces[f][v];
        const val = nx * p[0] + ny * p[1] + nz * p[2] - planeD;
        if (val > maxEval) maxEval = val;
      }
    }
    if (maxEval <= eps) continue;

    const nextFaces = [];
    const capCandidates = [];

    for (let f = 0; f < faces.length; f++) {
      const poly = faces[f];
      const clipped = [];
      const m = poly.length;
      for (let i = 0; i < m; i++) {
        const a = poly[i];
        const b = poly[(i + 1) % m];
        const da = nx * a[0] + ny * a[1] + nz * a[2] - planeD;
        const db = nx * b[0] + ny * b[1] + nz * b[2] - planeD;
        const aIn = da <= eps;
        const bIn = db <= eps;

        if (aIn) {
          clipped.push(a);
          if (Math.abs(da) <= dedupEps) capCandidates.push(a);
        }
        if ((da < -eps && db > eps) || (da > eps && db < -eps)) {
          const t = da / (da - db);
          const hit = [
            a[0] + t * (b[0] - a[0]),
            a[1] + t * (b[1] - a[1]),
            a[2] + t * (b[2] - a[2])
          ];
          clipped.push(hit);
          capCandidates.push(hit);
        } else if (!aIn && bIn && Math.abs(db) <= dedupEps) {
          capCandidates.push(b);
        }
      }

      const cleaned = [];
      for (let i = 0; i < clipped.length; i++) {
        const p = clipped[i];
        const prev = cleaned.length > 0 ? cleaned[cleaned.length - 1] : null;
        if (!prev || Math.hypot(p[0] - prev[0], p[1] - prev[1], p[2] - prev[2]) > dedupEps) {
          cleaned.push(p);
        }
      }
      if (
        cleaned.length > 2 &&
        Math.hypot(
          cleaned[0][0] - cleaned[cleaned.length - 1][0],
          cleaned[0][1] - cleaned[cleaned.length - 1][1],
          cleaned[0][2] - cleaned[cleaned.length - 1][2]
        ) <= dedupEps
      ) {
        cleaned.pop();
      }
      if (cleaned.length >= 3) {
        nextFaces.push(cleaned);
      }
    }

    const uniqueCap = [];
    for (let i = 0; i < capCandidates.length; i++) {
      const p = capCandidates[i];
      let dup = false;
      for (let j = 0; j < uniqueCap.length; j++) {
        const u = uniqueCap[j];
        if (Math.hypot(p[0] - u[0], p[1] - u[1], p[2] - u[2]) <= dedupEps * 2) {
          dup = true;
          break;
        }
      }
      if (!dup) uniqueCap.push(p);
    }

    if (uniqueCap.length >= 3) {
      const cc = centroidOfLoop(uniqueCap);
      let ref = [0, 1, 0];
      if (Math.abs(ny) > 0.9) ref = [1, 0, 0];
      const [tx, ty, tz] = normalizeVec3(...cross3(ref[0], ref[1], ref[2], nx, ny, nz), 1);
      const [bx, by, bz] = cross3(nx, ny, nz, tx, ty, tz);
      uniqueCap.sort((pa, pb) => {
        const angA = Math.atan2(
          dot3(pa[0] - cc[0], pa[1] - cc[1], pa[2] - cc[2], bx, by, bz),
          dot3(pa[0] - cc[0], pa[1] - cc[1], pa[2] - cc[2], tx, ty, tz)
        );
        const angB = Math.atan2(
          dot3(pb[0] - cc[0], pb[1] - cc[1], pb[2] - cc[2], bx, by, bz),
          dot3(pb[0] - cc[0], pb[1] - cc[1], pb[2] - cc[2], tx, ty, tz)
        );
        return angA - angB;
      });
      nextFaces.push(uniqueCap);
    }

    faces = nextFaces;
  }

  return faces;
}

/**
 * Truncated Octahedron (Kelvin BCC Voronoi space-filling cell: 6 square + 8 hexagonal faces).
 * @param {object} [opts]
 */
export function createKelvinCell(opts = {}) {
  const scale = Math.max(1e-3, Number(opts.scale ?? opts.radius ?? 1.0));
  const center = opts.center || [0, 0, 0];
  const neighbors = [];
  // BCC lattice neighbors around (0,0,0) with lattice constant 2*scale:
  // 8 nearest at (+-1, +-1, +-1)*scale -> 8 hexagonal faces
  // 6 next-nearest at (+-2, 0, 0)*scale -> 6 square faces
  for (const sx of [-1, 1]) {
    for (const sy of [-1, 1]) {
      for (const sz of [-1, 1]) {
        neighbors.push([center[0] + sx * scale, center[1] + sy * scale, center[2] + sz * scale]);
      }
    }
  }
  const axes = [
    [2, 0, 0], [-2, 0, 0],
    [0, 2, 0], [0, -2, 0],
    [0, 0, 2], [0, 0, -2]
  ];
  for (let i = 0; i < axes.length; i++) {
    neighbors.push([
      center[0] + axes[i][0] * scale,
      center[1] + axes[i][1] * scale,
      center[2] + axes[i][2] * scale
    ]);
  }

  const faces = computeVoronoiCellFaces(center, neighbors, 1.5 * scale);
  return buildCellularPolyhedronMesh(faces, center, { ...opts, scale }, 'kelvin_cell');
}

/**
 * Rhombic Dodecahedron (FCC Voronoi space-filling cell: 12 congruent rhombic faces).
 * @param {object} [opts]
 */
export function createRhombicDodecahedron(opts = {}) {
  const scale = Math.max(1e-3, Number(opts.scale ?? opts.radius ?? 1.0));
  const center = opts.center || [0, 0, 0];
  const neighbors = [];
  // 12 FCC nearest neighbors: permutations of (+-1, +-1, 0) * scale
  const pairs = [
    [1, 1, 0], [1, -1, 0], [-1, 1, 0], [-1, -1, 0],
    [1, 0, 1], [1, 0, -1], [-1, 0, 1], [-1, 0, -1],
    [0, 1, 1], [0, 1, -1], [0, -1, 1], [0, -1, -1]
  ];
  for (let i = 0; i < pairs.length; i++) {
    neighbors.push([
      center[0] + pairs[i][0] * scale,
      center[1] + pairs[i][1] * scale,
      center[2] + pairs[i][2] * scale
    ]);
  }

  const faces = computeVoronoiCellFaces(center, neighbors, 1.5 * scale);
  return buildCellularPolyhedronMesh(faces, center, { ...opts, scale }, 'rhombic_dodecahedron');
}

/**
 * Packed space-filling Hexagonal or Trigonal Vascular Prism Bundle for stem pith,
 * bark, honeycomb receptacle, and root-cortex tissues.
 * @param {object} [opts]
 */
export function createVascularPrismBundle(opts = {}) {
  const cellType = opts.cellType === 'trigonal' ? 'trigonal' : 'hexagonal';
  const rings = clamp(Math.trunc(Number(opts.rings ?? 2)), 1, 8);
  const cellRadius = Math.max(1e-3, Number(opts.cellRadius ?? 0.32));
  const height = Math.max(1e-3, Number(opts.height ?? 1.2));

  const cellPolygons = [];
  if (cellType === 'hexagonal') {
    const sqrt3 = Math.sqrt(3);
    for (let q = -rings + 1; q <= rings - 1; q++) {
      const r1 = Math.max(-rings + 1, -q - rings + 1);
      const r2 = Math.min(rings - 1, -q + rings - 1);
      for (let r = r1; r <= r2; r++) {
        const cx = cellRadius * sqrt3 * (q + r * 0.5);
        const cz = cellRadius * 1.5 * r;
        const hex = [];
        for (let k = 0; k < 6; k++) {
          const ang = (k / 6) * TAU + Math.PI / 6;
          hex.push([cx + cellRadius * Math.cos(ang), cz + cellRadius * Math.sin(ang)]);
        }
        cellPolygons.push({ center: [cx, 0.5 * height, cz], poly2D: hex });
      }
    }
  } else {
    const side = cellRadius * Math.sqrt(3);
    const rowH = side * (Math.sqrt(3) * 0.5);
    for (let row = -rings + 1; row <= rings - 1; row++) {
      for (let col = -rings; col <= rings; col++) {
        if (Math.abs(row) + Math.floor(Math.abs(col) / 2) > rings) continue;
        const up = ((row + col) & 1) === 0;
        const cx = col * (side * 0.5);
        const zBase = row * rowH;
        const tri = up
          ? [
              [cx, zBase + (2 / 3) * rowH],
              [cx - side * 0.5, zBase - (1 / 3) * rowH],
              [cx + side * 0.5, zBase - (1 / 3) * rowH]
            ]
          : [
              [cx, zBase - (2 / 3) * rowH],
              [cx + side * 0.5, zBase + (1 / 3) * rowH],
              [cx - side * 0.5, zBase + (1 / 3) * rowH]
            ];
        cellPolygons.push({ center: [cx, 0.5 * height, zBase], poly2D: tri });
      }
    }
  }

  const subMeshes = [];
  for (let i = 0; i < cellPolygons.length; i++) {
    const { center, poly2D } = cellPolygons[i];
    // Orient poly2D so top face (y = height) has +Y outward normal
    let s2 = 0;
    for (let k = 0; k < poly2D.length; k++) {
      const a = poly2D[k];
      const b = poly2D[(k + 1) % poly2D.length];
      s2 += a[1] * b[0] - a[0] * b[1];
    }
    const ordered = s2 < 0 ? poly2D.slice().reverse() : poly2D;
    const topFace = ordered.map(([x, z]) => [x, height, z]);
    const botFace = ordered.slice().reverse().map(([x, z]) => [x, 0, z]);
    const faces = [topFace, botFace];
    for (let k = 0; k < ordered.length; k++) {
      const a = ordered[k];
      const b = ordered[(k + 1) % ordered.length];
      faces.push([[a[0], 0, a[1]], [b[0], 0, b[1]], [b[0], height, b[1]], [a[0], height, a[1]]]);
    }
    subMeshes.push(buildCellularPolyhedronMesh(faces, center, { ...opts, scale: cellRadius }, 'vascular_prism_cell'));
  }

  return mergeMeshes(subMeshes, {
    expectClosed: true,
    primitiveType: 'vascular_prism_bundle',
    metadata: { cellType, rings, cellCount: subMeshes.length, cellRadius, height }
  });
}

const WEAIRE_PHELAN_A15_SITES = Object.freeze([
  Object.freeze({ pos: [0.0, 0.0, 0.0], kind: 'dodecahedron_2a' }),
  Object.freeze({ pos: [0.5, 0.5, 0.5], kind: 'dodecahedron_2a' }),
  Object.freeze({ pos: [0.25, 0.5, 0.0], kind: 'tetrakaidecahedron_6d' }),
  Object.freeze({ pos: [0.75, 0.5, 0.0], kind: 'tetrakaidecahedron_6d' }),
  Object.freeze({ pos: [0.0, 0.25, 0.5], kind: 'tetrakaidecahedron_6d' }),
  Object.freeze({ pos: [0.0, 0.75, 0.5], kind: 'tetrakaidecahedron_6d' }),
  Object.freeze({ pos: [0.5, 0.0, 0.25], kind: 'tetrakaidecahedron_6d' }),
  Object.freeze({ pos: [0.5, 0.0, 0.75], kind: 'tetrakaidecahedron_6d' })
]);

const CACHED_WEAIRE_PHELAN_UNIT_FACES = (() => {
  const periodicNeighbors = [];
  for (let ix = -1; ix <= 1; ix++) {
    for (let iy = -1; iy <= 1; iy++) {
      for (let iz = -1; iz <= 1; iz++) {
        for (let s = 0; s < WEAIRE_PHELAN_A15_SITES.length; s++) {
          const p = WEAIRE_PHELAN_A15_SITES[s].pos;
          periodicNeighbors.push({
            siteIdx: s,
            shift: [ix, iy, iz],
            pos: [p[0] + ix, p[1] + iy, p[2] + iz]
          });
        }
      }
    }
  }

  return WEAIRE_PHELAN_A15_SITES.map((site, idx) => {
    const neighbors = [];
    for (let j = 0; j < periodicNeighbors.length; j++) {
      const nb = periodicNeighbors[j];
      if (nb.siteIdx === idx && nb.shift[0] === 0 && nb.shift[1] === 0 && nb.shift[2] === 0) {
        continue;
      }
      const dx = nb.pos[0] - site.pos[0];
      const dy = nb.pos[1] - site.pos[1];
      const dz = nb.pos[2] - site.pos[2];
      if (dx * dx + dy * dy + dz * dz <= 1.25) {
        neighbors.push(nb.pos);
      }
    }
    return computeVoronoiCellFaces(site.pos, neighbors, 0.75);
  });
})();

/**
 * Generates an individual Weaire-Phelan cell (`siteIndex` 0..1 = pyritohedral
 * dodecahedron, 2..7 = 14-face Goldberg tetrakaidecahedron).
 * @param {number} [siteIndex=2]
 * @param {object} [opts]
 */
export function createWeairePhelanCell(siteIndex = 2, opts = {}) {
  const idx = ((Math.trunc(Number(siteIndex)) % 8) + 8) % 8;
  const unitScale = Math.max(1e-3, Number(opts.scale ?? 1.0));
  const offset = opts.offset || [0, 0, 0];
  const baseSite = WEAIRE_PHELAN_A15_SITES[idx];
  const center = [
    baseSite.pos[0] * unitScale + offset[0],
    baseSite.pos[1] * unitScale + offset[1],
    baseSite.pos[2] * unitScale + offset[2]
  ];
  const faces = CACHED_WEAIRE_PHELAN_UNIT_FACES[idx].map((loop) =>
    loop.map((p) => [
      p[0] * unitScale + offset[0],
      p[1] * unitScale + offset[1],
      p[2] * unitScale + offset[2]
    ])
  );
  return buildCellularPolyhedronMesh(
    faces,
    center,
    { ...opts, scale: unitScale * 0.28 },
    'weaire_phelan_cell'
  );
}

/**
 * Dual-cell Weaire-Phelan A15 space-filling foam lattice with configurable
 * tissue porosity presets (`'pith' | 'bark' | 'honeycomb_receptacle' | 'root_cortex'`).
 * @param {object} [opts]
 */
export function createWeairePhelanLattice(opts = {}) {
  const gridX = clamp(Math.trunc(Number(opts.gridX ?? 1)), 1, 4);
  const gridY = clamp(Math.trunc(Number(opts.gridY ?? 1)), 1, 4);
  const gridZ = clamp(Math.trunc(Number(opts.gridZ ?? 1)), 1, 4);
  const scale = Math.max(1e-3, Number(opts.scale ?? 1.4));
  const maxCells = clamp(Math.trunc(Number(opts.maxCells ?? gridX * gridY * gridZ * 8)), 2, 128);

  const cells = [];
  let dodecahedronCount = 0;
  let tetrakaidecahedronCount = 0;

  for (let gx = 0; gx < gridX && cells.length < maxCells; gx++) {
    for (let gy = 0; gy < gridY && cells.length < maxCells; gy++) {
      for (let gz = 0; gz < gridZ && cells.length < maxCells; gz++) {
        const cellOffset = [
          (gx - 0.5 * (gridX - 1)) * scale - 0.5 * scale,
          gy * scale,
          (gz - 0.5 * (gridZ - 1)) * scale - 0.5 * scale
        ];
        for (let s = 0; s < 8 && cells.length < maxCells; s++) {
          if (s < 2) dodecahedronCount += 1;
          else tetrakaidecahedronCount += 1;
          cells.push(createWeairePhelanCell(s, {
            ...opts,
            scale,
            offset: cellOffset
          }));
        }
      }
    }
  }

  return mergeMeshes(cells, {
    expectClosed: true,
    primitiveType: 'weaire_phelan_lattice',
    metadata: {
      grid: [gridX, gridY, gridZ],
      scale,
      cellCount: cells.length,
      dodecahedronCount,
      tetrakaidecahedronCount,
      tissuePreset: opts.tissuePreset || 'custom'
    }
  });
}

/* ========================================================================== */
/* SECTION 3: APERIODIC PENROSE TILINGS (ROBINSON DEFLATION & DE BRUIJN)      */
/* ========================================================================== */

function lerp2D(a, b, t) {
  return [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])];
}

function quantEdgeKey2D(a, b, scaleInv = 1e5) {
  const ax = Math.round(a[0] * scaleInv);
  const az = Math.round(a[1] * scaleInv);
  const bx = Math.round(b[0] * scaleInv);
  const bz = Math.round(b[1] * scaleInv);
  const ka = `${ax},${az}`;
  const kb = `${bx},${bz}`;
  return ka < kb ? `${ka}|${kb}` : `${kb}|${ka}`;
}

/**
 * Recursive Robinson-triangle deflation/inflation for both P3 (thick 72-deg &
 * thin 36-deg golden rhombs) and P2 (convex kite & concave dart) Penrose tilings.
 * @param {object} [opts]
 */
export function subdividePenroseRobinson(opts = {}) {
  const tilingType = opts.tilingType === 'P2' ? 'P2' : 'P3';
  const generations = clamp(Math.trunc(Number(opts.generations ?? 4)), 1, 7);
  const radius = Math.max(0.1, Number(opts.radius ?? 6.0));

  // Initial decagonal Sun wheel of 10 acute Robinson triangles around origin.
  let triangles = [];
  const center = [0, 0];
  const rim = [];
  for (let i = 0; i < 10; i++) {
    const ang = (i / 10) * TAU;
    rim.push([radius * Math.cos(ang), radius * Math.sin(ang)]);
  }
  for (let i = 0; i < 10; i++) {
    const vCurr = rim[i];
    const vNext = rim[(i + 1) % 10];
    if ((i & 1) === 0) {
      triangles.push({ kind: 'A', A: center, B: vCurr, C: vNext });
    } else {
      triangles.push({ kind: 'A', A: center, B: vNext, C: vCurr });
    }
  }

  for (let g = 0; g < generations; g++) {
    const next = [];
    if (tilingType === 'P3') {
      for (let i = 0; i < triangles.length; i++) {
        const { kind, A, B, C } = triangles[i];
        if (kind === 'A') {
          // Half thin-rhomb (36-72-72, |AB|=|AC|=E, |BC|=E/phi)
          const P = lerp2D(A, B, INV_PHI);
          next.push(
            { kind: 'B', A: P, B: C, C: A },
            { kind: 'A', A: C, B: P, C: B }
          );
        } else {
          // Half thick-rhomb (108-36-36, |AB|=|AC|=E, |BC|=phi*E)
          const Q = lerp2D(B, A, INV_PHI);
          const R = lerp2D(B, C, INV_PHI);
          next.push(
            { kind: 'B', A: Q, B: R, C: B },
            { kind: 'A', A: R, B: Q, C: A },
            { kind: 'B', A: R, B: C, C: A }
          );
        }
      }
    } else {
      // P2 Kite ('A') & Dart ('B') Robinson deflation
      for (let i = 0; i < triangles.length; i++) {
        const { kind, A, B, C } = triangles[i];
        if (kind === 'A') {
          // Half-Kite (36 at A, |AB|=|AC|=phi*L, |BC|=L)
          const P = lerp2D(B, A, INV_PHI);
          const Q = lerp2D(A, C, INV_PHI);
          next.push(
            { kind: 'B', A: P, B: A, C: Q },
            { kind: 'A', A: B, B: P, C: Q },
            { kind: 'A', A: B, B: C, C: Q }
          );
        } else {
          // Half-Dart (108 at A, |AB|=|AC|=L, |BC|=phi*L)
          const R = lerp2D(C, B, INV_PHI);
          next.push(
            { kind: 'A', A: C, B: R, C: A },
            { kind: 'B', A: R, B: B, C: A }
          );
        }
      }
    }
    triangles = next;
  }

  // Pair twin Robinson triangles across their internal symmetry diagonal into complete tiles.
  const pairMap = new Map();
  const tiles = [];

  for (let i = 0; i < triangles.length; i++) {
    const tri = triangles[i];
    // Symmetry axis to pair:
    // P3 'A' (thin rhomb): short base BC; P3 'B' (thick rhomb): long base BC
    // P2 'A' (kite): long leg AC; P2 'B' (concave dart): short leg AC
    const diagP0 = tilingType === 'P3' ? tri.B : tri.A;
    const diagP1 = tri.C;
    const key = `${tri.kind}:${quantEdgeKey2D(diagP0, diagP1)}`;
    const partner = pairMap.get(key);
    if (!partner) {
      pairMap.set(key, tri);
    } else {
      pairMap.delete(key);
      let verts2D;
      let tileKind;
      let isConcave = false;
      if (tilingType === 'P3') {
        tileKind = tri.kind === 'B' ? 'thick_rhomb' : 'thin_rhomb';
        verts2D = [tri.A, tri.B, partner.A, tri.C];
      } else if (tri.kind === 'A') {
        tileKind = 'kite';
        verts2D = [tri.A, tri.B, tri.C, partner.B];
      } else {
        tileKind = 'dart';
        isConcave = true;
        // V0 = 72-deg tip (tri.C), V1 = wing 1 (tri.B), V2 = 216-deg reflex vertex (tri.A), V3 = wing 2 (partner.B)
        verts2D = [tri.C, tri.B, tri.A, partner.B];
      }
      const cx = 0.25 * (verts2D[0][0] + verts2D[1][0] + verts2D[2][0] + verts2D[3][0]);
      const cz = 0.25 * (verts2D[0][1] + verts2D[1][1] + verts2D[2][1] + verts2D[3][1]);
      tiles.push({
        id: `rob_${tilingType}_${tiles.length}`,
        kind: tileKind,
        isConcave,
        centroid: [cx, cz],
        vertices2D: orientQuadUpwardXZ(verts2D, isConcave)
      });
    }
  }

  return { tilingType, generations, radius, triangles, tiles };
}

function orientQuadUpwardXZ(verts2D, preserveV0V2Axis = false) {
  let s2 = 0;
  for (let i = 0; i < verts2D.length; i++) {
    const a = verts2D[i];
    const b = verts2D[(i + 1) % verts2D.length];
    s2 += a[1] * b[0] - a[0] * b[1];
  }
  if (s2 >= 0) return verts2D;
  if (preserveV0V2Axis && verts2D.length === 4) {
    // Swap V1 and V3 so V0 (tip) and V2 (reflex corner) remain at indices 0 and 2!
    return [verts2D[0], verts2D[3], verts2D[2], verts2D[1]];
  }
  return verts2D.slice().reverse();
}

function buildPenroseTilesMeshBuffer(tiles, opts = {}) {
  const extrudeHeight = Math.max(0.0, Number(opts.extrudeHeight ?? 0.0));
  const bevelSize = extrudeHeight > 0 ? Math.max(0.0, Number(opts.bevelSize ?? 0.02)) : 0.0;
  const bevelHeight = bevelSize > 0
    ? clamp(Number(opts.bevelHeight ?? Math.min(0.35 * extrudeHeight, bevelSize)), 1e-4, 0.45 * extrudeHeight)
    : 0.0;
  const tileGap = clamp(Number(opts.tileGap ?? 0.0), 0.0, 0.25);

  const builder = new MeshScratchBuilder();

  for (let t = 0; t < tiles.length; t++) {
    const tile = tiles[t];
    const cx = tile.centroid[0];
    const cz = tile.centroid[1];
    const baseVerts = tileGap > 0
      ? tile.vertices2D.map(([x, z]) => [
          cx + (1 - tileGap) * (x - cx),
          cz + (1 - tileGap) * (z - cz)
        ])
      : tile.vertices2D;

    const addQuadTriangles = (ringIdx, isConcaveDart, invertWinding) => {
      // baseVerts[0] -> baseVerts[2] is always the internal symmetry diagonal for concave darts!
      if (!invertWinding) {
        builder.addTriangle(ringIdx[0], ringIdx[1], ringIdx[2]);
        builder.addTriangle(ringIdx[0], ringIdx[2], ringIdx[3]);
      } else {
        builder.addTriangle(ringIdx[0], ringIdx[2], ringIdx[1]);
        builder.addTriangle(ringIdx[0], ringIdx[3], ringIdx[2]);
      }
    };

    const uvTag = tile.kind === 'thick_rhomb' || tile.kind === 'kite' ? 0.25 : 0.75;

    if (extrudeHeight <= 1e-6) {
      const idxRing = [
        builder.addVertex(baseVerts[0][0], 0, baseVerts[0][1], 0, 1, 0, 0, uvTag),
        builder.addVertex(baseVerts[1][0], 0, baseVerts[1][1], 0, 1, 0, 1, uvTag),
        builder.addVertex(baseVerts[2][0], 0, baseVerts[2][1], 0, 1, 0, 1, uvTag + 0.2),
        builder.addVertex(baseVerts[3][0], 0, baseVerts[3][1], 0, 1, 0, 0, uvTag + 0.2)
      ];
      addQuadTriangles(idxRing, tile.isConcave, false);
      continue;
    }

    const insetVerts = bevelSize > 1e-6
      ? baseVerts.map(([x, z]) => {
          const dx = x - cx;
          const dz = z - cz;
          const len = Math.hypot(dx, dz);
          const s = len > 1e-5 ? Math.max(0.3, (len - bevelSize) / len) : 1.0;
          return [cx + dx * s, cz + dz * s];
        })
      : baseVerts;

    const topY = extrudeHeight;
    const midY = extrudeHeight - bevelHeight;

    // Top face
    const topIdx = insetVerts.map((p, k) =>
      builder.addVertex(p[0], topY, p[1], 0, 1, 0, k & 1, uvTag + ((k >> 1) * 0.2))
    );
    addQuadTriangles(topIdx, tile.isConcave, false);

    // Bottom face
    const botIdx = baseVerts.map((p, k) =>
      builder.addVertex(p[0], 0, p[1], 0, -1, 0, k & 1, uvTag + ((k >> 1) * 0.2))
    );
    addQuadTriangles(botIdx, tile.isConcave, true);

    // Side & bevel skirts
    for (let i = 0; i < 4; i++) {
      const j = (i + 1) % 4;
      if (bevelSize > 1e-6) {
        builder.addFlatPolygon([
          [baseVerts[i][0], 0, baseVerts[i][1]],
          [baseVerts[j][0], 0, baseVerts[j][1]],
          [baseVerts[j][0], midY, baseVerts[j][1]],
          [baseVerts[i][0], midY, baseVerts[i][1]]
        ]);
        builder.addFlatPolygon([
          [baseVerts[i][0], midY, baseVerts[i][1]],
          [baseVerts[j][0], midY, baseVerts[j][1]],
          [insetVerts[j][0], topY, insetVerts[j][1]],
          [insetVerts[i][0], topY, insetVerts[i][1]]
        ]);
      } else {
        builder.addFlatPolygon([
          [baseVerts[i][0], 0, baseVerts[i][1]],
          [baseVerts[j][0], 0, baseVerts[j][1]],
          [baseVerts[j][0], topY, baseVerts[j][1]],
          [baseVerts[i][0], topY, baseVerts[i][1]]
        ]);
      }
    }
  }

  return builder.build({
    expectClosed: extrudeHeight > 1e-6,
    primitiveType: opts.primitiveType || 'penrose_tiling_mesh',
    metadata: {
      tileCount: tiles.length,
      extrudeHeight,
      bevelSize
    }
  });
}

/**
 * Generates a 2D flat or 3D extruded/beveled Penrose P3 or P2 tiling mesh via
 * Robinson-triangle recursive deflation.
 * @param {object} [opts]
 */
export function createPenroseTilingMesh(opts = {}) {
  const rob = subdividePenroseRobinson(opts);
  const mesh = buildPenroseTilesMeshBuffer(rob.tiles, {
    ...opts,
    primitiveType: rob.tilingType === 'P2' ? 'penrose_p2_tiling' : 'penrose_p3_tiling'
  });
  return {
    ...mesh,
    tilingType: rob.tilingType,
    generations: rob.generations,
    tiles: rob.tiles
  };
}

const PENTAGRID_DIRS = Object.freeze(
  Array.from({ length: 5 }, (_, r) => {
    const ang = (TAU * r) / 5;
    return Object.freeze([Math.cos(ang), Math.sin(ang)]);
  })
);

function getPentagridShifts(worldSeed = 0) {
  if (worldSeed === 0) {
    const g0 = 0.127319;
    const g1 = 0.219483;
    const g2 = -0.381729;
    const g3 = 0.194107;
    const g4 = -(g0 + g1 + g2 + g3);
    return [g0, g1, g2, g3, g4];
  }
  const shifts = new Array(5);
  let sum4 = 0;
  for (let r = 0; r < 4; r++) {
    const h = hashCoords32(worldSeed, r + 1, 0x517CC1B7 * (r + 3));
    // Irrational-like non-resonant offset away from 0 and +-0.5
    const frac = 0.09 + 0.33 * ((h >>> 8) / 16777216);
    const signed = (h & 1) === 0 ? frac : -frac;
    shifts[r] = signed;
    sum4 += signed;
  }
  shifts[4] = -sum4;
  return shifts;
}

function pentagridVertexToWorld(nTuple, tileScale) {
  let x = 0;
  let z = 0;
  for (let m = 0; m < 5; m++) {
    x += nTuple[m] * PENTAGRID_DIRS[m][0];
    z += nTuple[m] * PENTAGRID_DIRS[m][1];
  }
  return [x * tileScale, z * tileScale];
}

function pentagridKey(nTuple) {
  return `${nTuple[0]},${nTuple[1]},${nTuple[2]},${nTuple[3]},${nTuple[4]}`;
}

function unorderedEdgeKey(ka, kb) {
  return ka < kb ? `${ka}|${kb}` : `${kb}|${ka}`;
}

/**
 * Deterministic de Bruijn pentagrid endless spatial chunk generator producing
 * seam-continuous aperiodic Penrose P3 (thick/thin golden rhombs) or P2
 * (convex kites & concave darts) tiles across arbitrary `(chunkX, chunkZ)`
 * world coordinates, with unique deterministic `plantAnchors` at 5-fold golden
 * vertex stars.
 *
 * @param {number} [chunkX=0]
 * @param {number} [chunkZ=0]
 * @param {number} [chunkSize=16]
 * @param {object} [opts]
 */
export function generatePenroseChunk(chunkX = 0, chunkZ = 0, chunkSize = 16, opts = {}) {
  const cxIdx = Math.trunc(Number(chunkX));
  const czIdx = Math.trunc(Number(chunkZ));
  const size = Math.max(1.0, Number(chunkSize));
  const tilingType = opts.tilingType === 'P2' ? 'P2' : 'P3';
  const tileScale = Math.max(0.25, Number(opts.tileScale ?? 2.0));
  const worldSeed = Math.trunc(Number(opts.worldSeed ?? 0));

  const minX = cxIdx * size;
  const maxX = minX + size;
  const minZ = czIdx * size;
  const maxZ = minZ + size;

  const shifts = getPentagridShifts(worldSeed);
  let g0x = 0;
  let g0z = 0;
  for (let m = 0; m < 5; m++) {
    g0x += shifts[m] * PENTAGRID_DIRS[m][0];
    g0z += shifts[m] * PENTAGRID_DIRS[m][1];
  }

  // Dual pentagrid bounding box covering chunk + 2.5*tileScale halo for complete
  // vertex star valence counting and P2 kite/dart cross-rhomb pairing.
  const worldPad = 2.8 * tileScale;
  const dualMinX = 0.4 * ((minX - worldPad) / tileScale - g0x) - 2.2;
  const dualMaxX = 0.4 * ((maxX + worldPad) / tileScale - g0x) + 2.2;
  const dualMinZ = 0.4 * ((minZ - worldPad) / tileScale - g0z) - 2.2;
  const dualMaxZ = 0.4 * ((maxZ + worldPad) / tileScale - g0z) + 2.2;
  const dualCorners = [
    [dualMinX, dualMinZ],
    [dualMaxX, dualMinZ],
    [dualMaxX, dualMaxZ],
    [dualMinX, dualMaxZ]
  ];

  const kRanges = new Array(5);
  for (let r = 0; r < 5; r++) {
    const er = PENTAGRID_DIRS[r];
    let lo = Infinity;
    let hi = -Infinity;
    for (let c = 0; c < 4; c++) {
      const val = dualCorners[c][0] * er[0] + dualCorners[c][1] * er[1] + shifts[r];
      if (val < lo) lo = val;
      if (val > hi) hi = val;
    }
    kRanges[r] = [Math.floor(lo) - 1, Math.ceil(hi) + 1];
  }

  const haloRhombs = [];
  const starMap = new Map();

  for (let r = 0; r < 5; r++) {
    const er = PENTAGRID_DIRS[r];
    const [krMin, krMax] = kRanges[r];
    for (let s = r + 1; s < 5; s++) {
      const es = PENTAGRID_DIRS[s];
      const det = er[0] * es[1] - er[1] * es[0];
      const invDet = 1 / det;
      const [ksMin, ksMax] = kRanges[s];
      const diff = s - r;
      const isThick = diff === 1 || diff === 4;

      for (let kr = krMin; kr <= krMax; kr++) {
        const cr = kr - shifts[r];
        for (let ks = ksMin; ks <= ksMax; ks++) {
          const cs = ks - shifts[s];
          const xi = (cr * es[1] - cs * er[1]) * invDet;
          const eta = (er[0] * cs - es[0] * cr) * invDet;
          if (xi < dualMinX || xi > dualMaxX || eta < dualMinZ || eta > dualMaxZ) {
            continue;
          }

          const baseN = [0, 0, 0, 0, 0];
          for (let m = 0; m < 5; m++) {
            if (m === r) {
              baseN[m] = kr;
            } else if (m === s) {
              baseN[m] = ks;
            } else {
              const u = xi * PENTAGRID_DIRS[m][0] + eta * PENTAGRID_DIRS[m][1] + shifts[m];
              baseN[m] = Math.ceil(u);
            }
          }

          const n00 = baseN;
          const n10 = baseN.slice();
          n10[r] += 1;
          const n11 = baseN.slice();
          n11[r] += 1;
          n11[s] += 1;
          const n01 = baseN.slice();
          n01[s] += 1;

          const v00 = pentagridVertexToWorld(n00, tileScale);
          const v10 = pentagridVertexToWorld(n10, tileScale);
          const v11 = pentagridVertexToWorld(n11, tileScale);
          const v01 = pentagridVertexToWorld(n01, tileScale);

          const k00 = pentagridKey(n00);
          const k10 = pentagridKey(n10);
          const k11 = pentagridKey(n11);
          const k01 = pentagridKey(n01);

          const j00 = n00[0] + n00[1] + n00[2] + n00[3] + n00[4];
          const j11 = j00 + 2;

          const corners = [
            { pos: v00, key: k00, tuple: n00, jSum: j00 },
            { pos: v10, key: k10, tuple: n10, jSum: j00 + 1 },
            { pos: v11, key: k11, tuple: n11, jSum: j11 },
            { pos: v01, key: k01, tuple: n01, jSum: j00 + 1 }
          ];

          for (let c = 0; c < 4; c++) {
            const cn = corners[c];
            let st = starMap.get(cn.key);
            if (!st) {
              st = {
                key: cn.key,
                tuple: cn.tuple,
                jSum: cn.jSum,
                pos: cn.pos,
                valence: 0,
                thickCount: 0,
                thinCount: 0
              };
              starMap.set(cn.key, st);
            }
            st.valence += 1;
            if (isThick) st.thickCount += 1;
            else st.thinCount += 1;
          }

          haloRhombs.push({
            id: `p3_${r}_${s}_${kr}_${ks}`,
            isThick,
            corners
          });
        }
      }
    }
  }

  const chunkTiles = [];

  if (tilingType === 'P3') {
    for (let i = 0; i < haloRhombs.length; i++) {
      const rh = haloRhombs[i];
      const c0 = rh.corners[0];
      const c1 = rh.corners[1];
      const c2 = rh.corners[2];
      const c3 = rh.corners[3];
      const cx = 0.25 * (c0.pos[0] + c1.pos[0] + c2.pos[0] + c3.pos[0]);
      const cz = 0.25 * (c0.pos[1] + c1.pos[1] + c2.pos[1] + c3.pos[1]);
      if (Math.floor(cx / size) !== cxIdx || Math.floor(cz / size) !== czIdx) {
        continue;
      }

      // Ensure +Y upward winding in 3D XZ ground coordinates
      const s2 =
        (c0.pos[1] * c1.pos[0] - c0.pos[0] * c1.pos[1]) +
        (c1.pos[1] * c2.pos[0] - c1.pos[0] * c2.pos[1]) +
        (c2.pos[1] * c3.pos[0] - c2.pos[0] * c3.pos[1]) +
        (c3.pos[1] * c0.pos[0] - c3.pos[0] * c0.pos[1]);

      const ordered = s2 >= 0 ? [c0, c1, c2, c3] : [c0, c3, c2, c1];
      chunkTiles.push({
        id: rh.id,
        kind: rh.isThick ? 'thick_rhomb' : 'thin_rhomb',
        isConcave: false,
        centroid: [cx, cz],
        vertices2D: ordered.map((c) => c.pos),
        vertexKeys: ordered.map((c) => c.key),
        orientationRad: Math.atan2(c2.pos[1] - c0.pos[1], c2.pos[0] - c0.pos[0]),
        goldenRatioTag: rh.isThick ? PHI : INV_PHI
      });
    }
  } else {
    // Exact canonical Penrose P3 -> P2 Mutual Local Derivation (de Bruijn / Robinson):
    // - Every thin rhomb splits along its short diagonal (bEar--cKeep, len INV_PHI) into
    //   2 acute Robinson half-kites (a1, bEar, cKeep) & (a2, bEar, cKeep), paired across (2,3) edges.
    // - Every thick rhomb splits along its long diagonal (cKeep--bEar, len PHI) at
    //   P = lerp(cKeep, bEar, INV_PHI) into 1 complete concave dart [bEar, a1, P, a2]
    //   (tip V0 = bEar, reflex V2 = P) plus 2 acute half-kites (cKeep, P, a1) & (cKeep, P, a2)
    //   paired across the shared (2,3) P3 rhomb edges. Zero interior cracks or overlaps.
    const p2CandidateTiles = [];
    const halfMap = new Map();
    const emitHalf = (kind, A, B, C) => {
      // Pair half-kites across shared (2,3) symmetry axis AC (36-deg apex at A, 72-deg tail at C)
      const axisKey = `${kind}:${unorderedEdgeKey(A.key, C.key)}`;
      const partner = halfMap.get(axisKey);
      if (!partner) {
        halfMap.set(axisKey, { A, B, C });
      } else {
        halfMap.delete(axisKey);
        p2CandidateTiles.push({
          kind: 'kite',
          isConcave: false,
          orderedNodes: [A, B, C, partner.B]
        });
      }
    };

    for (let i = 0; i < haloRhombs.length; i++) {
      const rh = haloRhombs[i];
      const [c0, c1, c2, c3] = rh.corners;
      // Identify which of {c0, c2} has J in {1, 4} (bEar) vs J in {2, 3} (cKeep)
      const c0IsEar = c0.jSum === 1 || c0.jSum === 4;
      const bEar = c0IsEar ? c0 : c2;
      const cKeep = c0IsEar ? c2 : c0;
      const a1 = c1;
      const a2 = c3;

      if (!rh.isThick) {
        // Thin rhomb -> 2 acute half-kites sharing short diagonal bEar--cKeep
        emitHalf('kite', a1, bEar, cKeep);
        emitHalf('kite', a2, bEar, cKeep);
      } else {
        // Thick rhomb -> 1 complete concave Dart [bEar, a1, P, a2] + 2 acute half-kites
        const pNode = {
          pos: lerp2D(cKeep.pos, bEar.pos, INV_PHI),
          key: `inP:${rh.id}`
        };
        p2CandidateTiles.push({
          kind: 'dart',
          isConcave: true,
          orderedNodes: [bEar, a1, pNode, a2]
        });
        emitHalf('kite', cKeep, pNode, a1);
        emitHalf('kite', cKeep, pNode, a2);
      }
    }

    for (let i = 0; i < p2CandidateTiles.length; i++) {
      const cand = p2CandidateTiles[i];
      const nodes = cand.orderedNodes;
      const cx = 0.25 * (nodes[0].pos[0] + nodes[1].pos[0] + nodes[2].pos[0] + nodes[3].pos[0]);
      const cz = 0.25 * (nodes[0].pos[1] + nodes[1].pos[1] + nodes[2].pos[1] + nodes[3].pos[1]);
      if (Math.floor(cx / size) !== cxIdx || Math.floor(cz / size) !== czIdx) {
        continue;
      }

      let s2 = 0;
      for (let k = 0; k < 4; k++) {
        const a = nodes[k].pos;
        const b = nodes[(k + 1) % 4].pos;
        s2 += a[1] * b[0] - a[0] * b[1];
      }
      const orientedNodes = s2 >= 0 ? nodes : [nodes[0], nodes[3], nodes[2], nodes[1]];
      chunkTiles.push({
        id: `p2_${cxIdx}_${czIdx}_${chunkTiles.length}`,
        kind: cand.kind,
        isConcave: cand.isConcave,
        centroid: [cx, cz],
        vertices2D: orientedNodes.map((n) => n.pos),
        vertexKeys: orientedNodes.map((n) => n.key),
        orientationRad: Math.atan2(
          orientedNodes[2].pos[1] - orientedNodes[0].pos[1],
          orientedNodes[2].pos[0] - orientedNodes[0].pos[0]
        ),
        goldenRatioTag: cand.kind === 'kite' ? PHI : INV_PHI
      });
    }
  }

  // Extract chunk frontier boundary edges (edges owned by exactly 1 tile in this chunk)
  const chunkEdgeCounts = new Map();
  for (let i = 0; i < chunkTiles.length; i++) {
    const tile = chunkTiles[i];
    for (let e = 0; e < 4; e++) {
      const n = (e + 1) % 4;
      const ka = tile.vertexKeys[e];
      const kb = tile.vertexKeys[n];
      const ek = unorderedEdgeKey(ka, kb);
      let entry = chunkEdgeCounts.get(ek);
      if (!entry) {
        const firstIsLo = ka < kb;
        entry = {
          edgeKey: ek,
          vertexKeys: firstIsLo ? [ka, kb] : [kb, ka],
          v0: firstIsLo ? tile.vertices2D[e] : tile.vertices2D[n],
          v1: firstIsLo ? tile.vertices2D[n] : tile.vertices2D[e],
          count: 0
        };
        chunkEdgeCounts.set(ek, entry);
      }
      entry.count += 1;
    }
  }

  const boundaryEdges = [];
  const boundaryVertexMap = new Map();
  for (const entry of chunkEdgeCounts.values()) {
    if (entry.count === 1) {
      boundaryEdges.push({
        edgeKey: entry.edgeKey,
        vertexKeys: entry.vertexKeys,
        v0: entry.v0,
        v1: entry.v1
      });
      boundaryVertexMap.set(entry.vertexKeys[0], entry.v0);
      boundaryVertexMap.set(entry.vertexKeys[1], entry.v1);
    }
  }

  // Extract unique deterministic plant-anchor seeds at golden vertex stars inside [minX, maxX) x [minZ, maxZ)
  const plantAnchors = [];
  for (const st of starMap.values()) {
    const [vx, vz] = st.pos;
    if (Math.floor(vx / size) !== cxIdx || Math.floor(vz / size) !== czIdx) {
      continue;
    }
    const isFiveFoldStar = st.valence === 5 && (st.thickCount === 5 || st.thinCount === 5);
    const isGoldenCrown = st.valence >= 5 && (st.jSum === 1 || st.jSum === 4);
    if (!isFiveFoldStar && !isGoldenCrown) continue;

    const starKind = st.thickCount === 5
      ? 'sunburst_5fold'
      : (st.thinCount === 5 ? 'starfish_5fold' : (st.valence === 5 ? 'pentagonal_rosette' : 'queen_crown'));
    const { seed, seedHex, azimuthOffsetRad } = deriveGoldenStarSeed(
      vx, vz, st.valence, worldSeed, st.tuple
    );
    plantAnchors.push({
      id: `anchor_${st.key}`,
      vertexKey: st.key,
      position: [vx, 0, vz],
      x: vx,
      z: vz,
      valence: st.valence,
      starKind,
      seed,
      seedHex,
      azimuthOffsetRad
    });
  }

  plantAnchors.sort((a, b) => (a.z !== b.z ? a.z - b.z : a.x - b.x));

  const mesh = buildPenroseTilesMeshBuffer(chunkTiles, {
    ...opts,
    primitiveType: 'penrose_chunk'
  });

  return {
    chunkX: cxIdx,
    chunkZ: czIdx,
    chunkSize: size,
    tilingType,
    tileScale,
    worldSeed,
    worldBounds: { minX, maxX, minZ, maxZ },
    tiles: chunkTiles,
    boundaryEdges,
    boundaryVertices: Array.from(boundaryVertexMap, ([vertexKey, position]) => ({ vertexKey, position })),
    plantAnchors,
    mesh,
    positions: mesh.positions,
    normals: mesh.normals,
    uvs: mesh.uvs,
    indices: mesh.indices,
    edgeAdjacency: mesh.edgeAdjacency,
    volumeSign: mesh.volumeSign,
    bounds: mesh.bounds
  };
}

/**
 * Verifies seam-continuous tile boundary matching between two adjacent Penrose chunks.
 * Confirms zero duplicate tiles, exact shared boundary edge matching along the
 * shared chunk interface, and zero coordinate drift across shared vertices.
 * @param {object} chunkA
 * @param {object} chunkB
 * @param {number} [tolerance=1e-5]
 */
export function verifyPenroseChunkSeamContinuity(chunkA, chunkB, tolerance = 1e-5) {
  const dxChunk = chunkB.chunkX - chunkA.chunkX;
  const dzChunk = chunkB.chunkZ - chunkA.chunkZ;
  const isCardinalNeighbor = (Math.abs(dxChunk) + Math.abs(dzChunk)) === 1;

  const tileIdsA = new Set(chunkA.tiles.map((t) => t.id));
  let overlappingTileCount = 0;
  for (let i = 0; i < chunkB.tiles.length; i++) {
    if (tileIdsA.has(chunkB.tiles[i].id)) overlappingTileCount += 1;
  }

  const mapA = new Map();
  for (let i = 0; i < chunkA.boundaryEdges.length; i++) {
    mapA.set(chunkA.boundaryEdges[i].edgeKey, chunkA.boundaryEdges[i]);
  }

  let sharedEdgeCount = 0;
  let maxVertexDelta = 0.0;
  for (let i = 0; i < chunkB.boundaryEdges.length; i++) {
    const eb = chunkB.boundaryEdges[i];
    const ea = mapA.get(eb.edgeKey);
    if (!ea) continue;
    sharedEdgeCount += 1;
    const d0 = Math.hypot(ea.v0[0] - eb.v0[0], ea.v0[1] - eb.v0[1]);
    const d1 = Math.hypot(ea.v1[0] - eb.v1[0], ea.v1[1] - eb.v1[1]);
    if (d0 > maxVertexDelta) maxVertexDelta = d0;
    if (d1 > maxVertexDelta) maxVertexDelta = d1;
  }

  const isContinuous =
    isCardinalNeighbor &&
    overlappingTileCount === 0 &&
    sharedEdgeCount > 0 &&
    maxVertexDelta <= tolerance;

  return {
    isContinuous,
    isCardinalNeighbor,
    overlappingTileCount,
    sharedEdgeCount,
    maxVertexDelta
  };
}

/* ========================================================================== */
/* SECTION 4: ORGANIC & ELASTIC MEMBRANES                                     */
/* ========================================================================== */

/**
 * Builds either a thin single-sheet surface (`thickness <= 0`) or a closed
 * watertight double-sided translucent membrane shell (`thickness > 0`) from an
 * `(nu + 1) x (nv + 1)` parametric 3D grid (supports periodic closure in `u`).
 */
function buildParametricMembraneGrid(gridPositions, gridUVs, nu, nv, opts = {}) {
  const periodicU = Boolean(opts.periodicU);
  const cols = periodicU ? nu : nu + 1;
  const rows = nv + 1;
  const count = cols * rows;

  const basePos = new Float32Array(count * 3);
  const baseUV = new Float32Array(count * 2);
  for (let iv = 0; iv < rows; iv++) {
    for (let iu = 0; iu < cols; iu++) {
      const idx = iv * cols + iu;
      const p = gridPositions[iv][iu];
      const uv = gridUVs[iv][iu];
      basePos[idx * 3] = p[0];
      basePos[idx * 3 + 1] = p[1];
      basePos[idx * 3 + 2] = p[2];
      baseUV[idx * 2] = uv[0];
      baseUV[idx * 2 + 1] = uv[1];
    }
  }

  const sheetTri = [];
  for (let iv = 0; iv < nv; iv++) {
    for (let iu = 0; iu < nu; iu++) {
      const iuNext = periodicU ? ((iu + 1) % nu) : (iu + 1);
      const a = iv * cols + iu;
      const b = iv * cols + iuNext;
      const c = (iv + 1) * cols + iuNext;
      const d = (iv + 1) * cols + iu;
      sheetTri.push(a, d, c, a, c, b);
    }
  }
  const sheetIdx = new Uint32Array(sheetTri);
  const sheetNormals = computeSmoothNormals(basePos, sheetIdx, false);

  const thickness = Math.max(0.0, Number(opts.thickness ?? 0.014));
  if (thickness <= 1e-6 || opts.singleSided === true) {
    return finalizeMeshBuffer({
      positions: basePos,
      normals: sheetNormals,
      uvs: baseUV,
      indices: sheetIdx,
      expectClosed: false,
      primitiveType: opts.primitiveType || 'organic_membrane',
      metadata: opts.metadata || {}
    });
  }

  const halfT = 0.5 * thickness;
  const positions = new Float32Array(count * 2 * 3);
  const normals = new Float32Array(count * 2 * 3);
  const uvs = new Float32Array(count * 2 * 2);

  for (let i = 0; i < count; i++) {
    const px = basePos[i * 3];
    const py = basePos[i * 3 + 1];
    const pz = basePos[i * 3 + 2];
    const nx = sheetNormals[i * 3];
    const ny = sheetNormals[i * 3 + 1];
    const nz = sheetNormals[i * 3 + 2];

    // Top lamina surface
    positions[i * 3] = px + halfT * nx;
    positions[i * 3 + 1] = py + halfT * ny;
    positions[i * 3 + 2] = pz + halfT * nz;
    normals[i * 3] = nx;
    normals[i * 3 + 1] = ny;
    normals[i * 3 + 2] = nz;
    uvs[i * 2] = baseUV[i * 2];
    uvs[i * 2 + 1] = baseUV[i * 2 + 1];

    // Bottom lamina surface
    const bIdx = count + i;
    positions[bIdx * 3] = px - halfT * nx;
    positions[bIdx * 3 + 1] = py - halfT * ny;
    positions[bIdx * 3 + 2] = pz - halfT * nz;
    normals[bIdx * 3] = -nx;
    normals[bIdx * 3 + 1] = -ny;
    normals[bIdx * 3 + 2] = -nz;
    uvs[bIdx * 2] = baseUV[i * 2];
    uvs[bIdx * 2 + 1] = baseUV[i * 2 + 1];
  }

  const allIdx = [];
  for (let i = 0; i + 2 < sheetIdx.length; i += 3) {
    const a = sheetIdx[i];
    const b = sheetIdx[i + 1];
    const c = sheetIdx[i + 2];
    allIdx.push(a, b, c);
    allIdx.push(count + a, count + c, count + b);
  }

  // Stitch perimeter boundary edges between top (0..count-1) and bottom (count..2*count-1)
  const stitchEdge = (t0, t1) => {
    const b0 = count + t0;
    const b1 = count + t1;
    allIdx.push(t0, b0, b1, t0, b1, t1);
  };

  // Bottom row iv = 0 (ordered along sheet boundary so top perimeter runs t0 -> t1)
  for (let iu = 0; iu < nu; iu++) {
    const iuNext = periodicU ? ((iu + 1) % nu) : (iu + 1);
    stitchEdge(0 * cols + iuNext, 0 * cols + iu);
  }
  // Top row iv = nv
  for (let iu = 0; iu < nu; iu++) {
    const iuNext = periodicU ? ((iu + 1) % nu) : (iu + 1);
    stitchEdge(nv * cols + iu, nv * cols + iuNext);
  }
  if (!periodicU) {
    // Left column iu = 0
    for (let iv = 0; iv < nv; iv++) {
      stitchEdge(iv * cols, (iv + 1) * cols);
    }
    // Right column iu = nu
    for (let iv = 0; iv < nv; iv++) {
      stitchEdge((iv + 1) * cols + nu, iv * cols + nu);
    }
  }

  return finalizeMeshBuffer({
    positions,
    normals,
    uvs,
    indices: new Uint32Array(allIdx),
    expectClosed: true,
    recomputeNormals: true,
    primitiveType: opts.primitiveType || 'organic_membrane',
    metadata: { ...(opts.metadata || {}), thickness }
  });
}

/**
 * Tensioned Kirchhoff-Love / biharmonic thin-shell membrane solving spectral
 * Navier eigenmodes of `D * nabla^4(w) - T * nabla^2(w) = q(x, z)` modulated by
 * anisotropic vascular vein ribs.
 * @param {object} [opts]
 */
export function createKirchhoffLoveMembrane(opts = {}) {
  const width = Math.max(0.1, Number(opts.width ?? 1.6));
  const length = Math.max(0.1, Number(opts.length ?? 2.0));
  const uSegments = clamp(Math.trunc(Number(opts.uSegments ?? 24)), 4, 128);
  const vSegments = clamp(Math.trunc(Number(opts.vSegments ?? 28)), 4, 128);
  const flexuralStiffness = Math.max(1e-3, Number(opts.flexuralStiffness ?? 0.08));
  const tension = Math.max(0.0, Number(opts.tension ?? 0.65));
  const transverseLoad = Number(opts.transverseLoad ?? opts.inflationPressure ?? 0.85);
  const veinCount = clamp(Math.trunc(Number(opts.veinCount ?? opts.veinRibs ?? 5)), 0, 21);
  const veinStiffness = Math.max(0.0, Number(opts.veinStiffness ?? 1.4));
  const edgeWaveNumber = Math.max(0, Number(opts.edgeWaveNumber ?? 2.0));
  const edgeAmp = Number(opts.edgeAmplitude ?? 0.04);

  const modes = [
    [1, 1, 1.0],
    [1, 2, 0.22 * INV_PHI],
    [2, 1, -0.18 * INV_PHI],
    [1, 3, 0.35],
    [3, 1, 0.28],
    [3, 3, 0.14]
  ];

  const modalCoeffs = modes.map(([m, n, qWeight]) => {
    const kx = (m * Math.PI) / width;
    const kz = (n * Math.PI) / length;
    const kSq = kx * kx + kz * kz;
    const denom = flexuralStiffness * kSq * kSq + tension * kSq + 0.35;
    return { m, n, amp: (transverseLoad * qWeight) / denom };
  });

  const gridPos = [];
  const gridUV = [];

  for (let iv = 0; iv <= vSegments; iv++) {
    const v = iv / vSegments;
    const z = (v - 0.5) * length;
    const rowPos = [];
    const rowUV = [];
    for (let iu = 0; iu <= uSegments; iu++) {
      const u = iu / uSegments;
      const x = (u - 0.5) * width;

      let wBiharmonic = 0.0;
      for (let k = 0; k < modalCoeffs.length; k++) {
        const mc = modalCoeffs[k];
        wBiharmonic += mc.amp * Math.sin(mc.m * Math.PI * u) * Math.sin(mc.n * Math.PI * v);
      }

      // Anisotropic midrib + pinnate vein rib field
      let veinMask = Math.exp(-Math.pow((u - 0.5) * 14, 2));
      if (veinCount > 0) {
        const distFromMid = Math.abs(u - 0.5) * 2;
        const veinPhase = (v - 0.32 * distFromMid) * veinCount;
        const lateralRib = Math.pow(Math.cos(Math.PI * veinPhase), 12) * (1 - 0.35 * distFromMid);
        veinMask = Math.max(veinMask, lateralRib);
      }

      const stiffenedW = wBiharmonic / (1 + veinStiffness * veinMask);
      const ribRelief = 0.015 * Math.min(width, length) * veinMask * Math.sin(Math.PI * v);
      const marginWave = edgeWaveNumber > 0
        ? (edgeAmp / (1 + flexuralStiffness)) *
          Math.pow(Math.abs(2 * u - 1), 2.4) *
          Math.sin(Math.PI * v) *
          Math.cos(edgeWaveNumber * Math.PI * v)
        : 0.0;

      rowPos.push([x, stiffenedW + ribRelief + marginWave, z]);
      rowUV.push([u, v]);
    }
    gridPos.push(rowPos);
    gridUV.push(rowUV);
  }

  return buildParametricMembraneGrid(gridPos, gridUV, uSegments, vSegments, {
    thickness: opts.thickness ?? 0.014,
    singleSided: opts.singleSided,
    primitiveType: 'kirchhoff_love_membrane',
    metadata: {
      width,
      length,
      flexuralStiffness,
      tension,
      transverseLoad,
      veinCount,
      veinStiffness
    }
  });
}

/**
 * Ruffled Strouhal / Chladni wave-margin botanical lamina with midrib arch,
 * anisotropic lateral vein ribs, and flexural stiffness damping.
 * @param {object} [opts]
 */
export function createRuffledWaveLamina(opts = {}) {
  const length = Math.max(0.1, Number(opts.length ?? 1.8));
  const width = Math.max(0.06, Number(opts.width ?? 0.75));
  const uSegments = clamp(Math.trunc(Number(opts.uSegments ?? 24)), 6, 128);
  const vSegments = clamp(Math.trunc(Number(opts.vSegments ?? 32)), 6, 128);
  const flexuralStiffness = Math.max(1e-3, Number(opts.flexuralStiffness ?? 0.12));
  const edgeWaveNumber = Math.max(0.5, Number(opts.edgeWaveNumber ?? 5.0));
  const ruffleAmplitude = Number(opts.ruffleAmplitude ?? 0.11 * width);
  const strouhalPhase = Number(opts.strouhalPhase ?? PHI);
  const chladniM = Math.max(1, Math.trunc(Number(opts.chladniModeM ?? 3)));
  const chladniN = Math.max(1, Math.trunc(Number(opts.chladniModeN ?? 2)));
  const chladniAmplitude = Number(opts.chladniAmplitude ?? 0.035 * width);
  const midribArch = Number(opts.midribArch ?? 0.22 * length);
  const cupConcavity = Number(opts.cupConcavity ?? 0.14 * width);
  const veinRibCount = clamp(Math.trunc(Number(opts.veinRibCount ?? opts.veinRibs ?? 7)), 0, 24);
  const veinRelief = Number(opts.veinRelief ?? 0.018 * width);

  const stiffnessDamp = 1 / (1 + 0.8 * flexuralStiffness);
  const gridPos = [];
  const gridUV = [];

  for (let iv = 0; iv <= vSegments; iv++) {
    const v = iv / vSegments;
    // Keep strictly positive width at petiole base (v=0) and micro-apex (v=1) to prevent degenerate triangles
    const bladeProfile = 0.05 + 0.95 * Math.pow(Math.sin(Math.PI * Math.pow(v, 0.74)), 0.82);
    const halfW = 0.5 * width * bladeProfile;
    const z = v * length;
    const archY = midribArch * Math.sin(Math.PI * Math.pow(v, 0.85)) - 0.12 * midribArch * v * v;

    const rowPos = [];
    const rowUV = [];
    for (let iu = 0; iu <= uSegments; iu++) {
      const u = iu / uSegments;
      const s = 2 * u - 1; // [-1, 1] across blade width
      const absS = Math.abs(s);
      const x = s * halfW;

      const cupY = cupConcavity * s * s * bladeProfile;
      const strouhalWave =
        ruffleAmplitude *
        stiffnessDamp *
        Math.pow(absS, 2.15) *
        Math.pow(Math.sin(Math.PI * clamp(v, 0.03, 0.97)), 0.65) *
        Math.cos(edgeWaveNumber * Math.PI * v + strouhalPhase * s);

      const chladniWave =
        chladniAmplitude *
        stiffnessDamp *
        (Math.cos(chladniM * Math.PI * s) * Math.cos(chladniN * Math.PI * v) -
         Math.cos(chladniN * Math.PI * s) * Math.cos(chladniM * Math.PI * v)) *
        absS;

      let rib = Math.exp(-Math.pow(s * 16, 2));
      if (veinRibCount > 0) {
        const veinCoord = (v - 0.28 * absS) * veinRibCount;
        const lateral = Math.pow(Math.cos(Math.PI * veinCoord), 14) * (1 - 0.3 * absS);
        rib = Math.max(rib, lateral);
      }
      const veinY = veinRelief * rib * bladeProfile;

      rowPos.push([x, archY + cupY + strouhalWave + chladniWave + veinY, z]);
      rowUV.push([u, v]);
    }
    gridPos.push(rowPos);
    gridUV.push(rowUV);
  }

  return buildParametricMembraneGrid(gridPos, gridUV, uSegments, vSegments, {
    thickness: opts.thickness ?? 0.012,
    singleSided: opts.singleSided,
    primitiveType: 'ruffled_wave_lamina',
    metadata: {
      length,
      width,
      flexuralStiffness,
      edgeWaveNumber,
      ruffleAmplitude,
      veinRibCount
    }
  });
}

/**
 * Inflated Turgor Bladder (closed watertight pressurized botanical bladder or
 * rolled-peristome pitcher bladder) parameterized by inflation pressure,
 * flexural stiffness, and anisotropic meridian vein ribs.
 * @param {object} [opts]
 */
export function createTurgorBladder(opts = {}) {
  const baseRadius = Math.max(0.05, Number(opts.radius ?? 0.55));
  const height = Math.max(0.1, Number(opts.height ?? 1.15));
  const inflationPressure = Math.max(0.0, Number(opts.inflationPressure ?? 0.65));
  const flexuralStiffness = Math.max(1e-3, Number(opts.flexuralStiffness ?? 0.15));
  const veinRibs = clamp(Math.trunc(Number(opts.veinRibs ?? 8)), 0, 32);
  const trapAperture = clamp(Number(opts.trapAperture ?? 0.0), 0.0, 0.65);
  const radialSegments = clamp(Math.trunc(Number(opts.radialSegments ?? 32)), 12, 96);
  const latSegments = clamp(Math.trunc(Number(opts.latSegments ?? 20)), 8, 64);

  const turgorGain = inflationPressure / (1 + 1.2 * flexuralStiffness);
  const ringProfiles = [];

  if (trapAperture <= 1e-4) {
    for (let il = 1; il < latSegments; il++) {
      const t = il / latSegments;
      const phi = t * Math.PI;
      const sinP = Math.sin(phi);
      const y = 0.5 * height * (1 - Math.cos(phi));
      // Pear/bladder inflation profile constrained along stiffer longitudinal vein ribs
      const puff = 1 + turgorGain * 0.42 * Math.pow(sinP, 1.4) * (1 + 0.22 * Math.sin(Math.PI * (t - 0.3)));
      const ring = [];
      for (let ir = 0; ir < radialSegments; ir++) {
        const theta = (ir / radialSegments) * TAU;
        const ribStiff = veinRibs > 0 ? Math.pow(Math.cos(0.5 * veinRibs * theta), 8) : 0;
        const localR = baseRadius * sinP * (puff - 0.14 * turgorGain * ribStiff + 0.03 * ribStiff);
        const asymZ = 0.08 * baseRadius * turgorGain * sinP * Math.cos(theta);
        ring.push([localR * Math.cos(theta), y, localR * Math.sin(theta) + asymZ]);
      }
      ringProfiles.push(ring);
    }

    return buildPolarClosedBody(
      [0, 0, 0],
      ringProfiles,
      [0, height, 0],
      'turgor_bladder',
      { baseRadius, height, inflationPressure, flexuralStiffness, veinRibs, trapAperture: 0 }
    );
  }

  // Open-mouthed pitcher/utricularia turgor bladder with rolled peristome lip & watertight inner lumen
  const mouthR = baseRadius * (0.35 + 0.45 * trapAperture);
  const wallT = 0.1 * baseRadius;
  const floorY = 0.16 * height;

  for (let il = 1; il <= latSegments; il++) {
    const t = il / latSegments;
    const y = t * height;
    const belly = Math.sin(Math.PI * Math.pow(t, 0.72));
    const neck = Math.pow(t, 3);
    const outerR = (baseRadius * (0.2 + 0.95 * belly * (1 + 0.35 * turgorGain))) * (1 - 0.45 * neck) + mouthR * 0.45 * neck;
    const ring = [];
    for (let ir = 0; ir < radialSegments; ir++) {
      const theta = (ir / radialSegments) * TAU;
      const rib = veinRibs > 0 ? Math.pow(Math.cos(0.5 * veinRibs * theta), 8) : 0;
      const r = outerR * (1 - 0.08 * turgorGain * rib + 0.025 * rib);
      ring.push([r * Math.cos(theta), y, r * Math.sin(theta)]);
    }
    ringProfiles.push(ring);
  }

  // Rolled peristome lip crest
  const lipRing = [];
  for (let ir = 0; ir < radialSegments; ir++) {
    const theta = (ir / radialSegments) * TAU;
    const rLip = mouthR - 0.35 * wallT;
    lipRing.push([rLip * Math.cos(theta), height + 0.45 * wallT, rLip * Math.sin(theta)]);
  }
  ringProfiles.push(lipRing);

  // Inner bladder lumen descending to floorY
  const innerSteps = Math.max(6, Math.floor(latSegments * 0.65));
  for (let s = 0; s < innerSteps; s++) {
    const u = 1 - s / innerSteps;
    const y = floorY + (height - floorY) * Math.pow(u, 1.15);
    const r = Math.max(0.04 * baseRadius, (mouthR - wallT) * Math.pow(u, 0.68));
    const ring = [];
    for (let ir = 0; ir < radialSegments; ir++) {
      const theta = (ir / radialSegments) * TAU;
      ring.push([r * Math.cos(theta), y, r * Math.sin(theta)]);
    }
    ringProfiles.push(ring);
  }

  return buildPolarClosedBody(
    [0, 0, 0],
    ringProfiles,
    [0, floorY, 0],
    'turgor_bladder',
    { baseRadius, height, inflationPressure, flexuralStiffness, veinRibs, trapAperture, isConcave: true }
  );
}

/**
 * Translucent elastic Calyx / Corolla floral skin parameterized by lobe count,
 * flexural stiffness, edge wave number, inflation pressure, and anisotropic
 * radial vein ribs (with uneven Phi-fold organic symmetry breaking option).
 * @param {object} [opts]
 */
export function createElasticCalyxCorollaSkin(opts = {}) {
  const lobeCount = clamp(Math.trunc(Number(opts.lobeCount ?? 5)), 3, 21);
  const innerRadius = Math.max(0.03, Number(opts.innerRadius ?? 0.14));
  const outerRadius = Math.max(innerRadius + 0.08, Number(opts.outerRadius ?? 0.95));
  const cupDepth = Number(opts.cupDepth ?? 0.48);
  const flexuralStiffness = Math.max(1e-3, Number(opts.flexuralStiffness ?? 0.14));
  const edgeWaveNumber = Math.max(0.0, Number(opts.edgeWaveNumber ?? lobeCount * 3));
  const ruffleAmplitude = Number(opts.ruffleAmplitude ?? 0.055 * outerRadius);
  const inflationPressure = Number(opts.inflationPressure ?? 0.45);
  const veinRibsPerLobe = clamp(Math.trunc(Number(opts.veinRibsPerLobe ?? 3)), 1, 9);
  const phiAsymmetry = clamp(Number(opts.phiAsymmetry ?? 0.04), 0.0, 0.25);
  const uSegments = Math.max(lobeCount * 10, clamp(Math.trunc(Number(opts.uSegments ?? lobeCount * 12)), 16, 160));
  const vSegments = clamp(Math.trunc(Number(opts.vSegments ?? 20)), 6, 80);

  const compliance = 1 / (1 + 1.1 * flexuralStiffness);
  const totalVeinCount = lobeCount * veinRibsPerLobe;
  const gridPos = [];
  const gridUV = [];

  for (let iv = 0; iv <= vSegments; iv++) {
    const s = iv / vSegments; // 0 at receptacle collar -> 1 at distal corolla margin
    const rowPos = [];
    const rowUV = [];
    for (let iu = 0; iu < uSegments; iu++) {
      const u = iu / uSegments;
      const theta = u * TAU;

      const lobeWave = Math.abs(Math.cos(0.5 * lobeCount * theta));
      const asymFactor = 1 + phiAsymmetry * Math.cos(theta + GOLDEN_ANGLE);
      const marginExtent = outerRadius * (0.72 + 0.34 * Math.pow(lobeWave, 1.35)) * asymFactor;

      const throatPuff = inflationPressure * compliance * 0.18 * outerRadius * Math.sin(Math.PI * s);
      const r = innerRadius + (marginExtent - innerRadius) * Math.pow(s, 0.92) + throatPuff;

      // Campanulate throat rising then flaring/reflexing depending on flexuralStiffness
      const reflexDrop = compliance * 0.16 * outerRadius * Math.pow(s, 3.2);
      const baseCupY = cupDepth * Math.sin(s * Math.PI * 0.58) - reflexDrop;

      const veinSignal = Math.pow(Math.cos(0.5 * totalVeinCount * theta), 10);
      const veinRidge = 0.016 * outerRadius * veinSignal * Math.sin(Math.PI * s);

      const marginRuffle =
        edgeWaveNumber > 0
          ? ruffleAmplitude *
            compliance *
            (1 - 0.45 * veinSignal) *
            Math.pow(s, 2.8) *
            Math.cos(edgeWaveNumber * theta)
          : 0.0;

      const y = baseCupY + veinRidge + marginRuffle;
      rowPos.push([r * Math.cos(theta), y, r * Math.sin(theta)]);
      rowUV.push([u, s]);
    }
    gridPos.push(rowPos);
    gridUV.push(rowUV);
  }

  return buildParametricMembraneGrid(gridPos, gridUV, uSegments, vSegments, {
    periodicU: true,
    thickness: opts.thickness ?? 0.012,
    singleSided: opts.singleSided,
    primitiveType: 'elastic_calyx_corolla_skin',
    metadata: {
      lobeCount,
      innerRadius,
      outerRadius,
      cupDepth,
      flexuralStiffness,
      edgeWaveNumber,
      inflationPressure,
      veinRibsPerLobe
    }
  });
}

/* ========================================================================== */
/* UNIFIED PRIMITIVE DISPATCHER                                               */
/* ========================================================================== */

/**
 * Unified factory dispatching any v2 geometric primitive token/name to its
 * corresponding typed mesh generator.
 * @param {string} kind
 * @param {object} [opts]
 */
export function createGeometricPrimitiveV2(kind, opts = {}) {
  const key = String(kind || '').toLowerCase().trim();
  switch (key) {
    case 'golden_icosahedron':
    case 'convex_polyhedron':
    case 'icosahedron':
      return createGoldenIcosahedron(opts);
    case 'golden_dodecahedron':
    case 'dodecahedron':
      return createGoldenDodecahedron(opts);
    case 'phytomer_frustum':
    case 'frustum':
      return createPhytomerFrustum(opts);
    case 'geodesic_dome':
      return createGeodesicDome(opts);
    case 'dual_goldberg_capsule':
    case 'goldberg_capsule':
      return createDualGoldbergCapsule(opts);
    case 'extruded_polygon':
      return createExtrudedPolygonMesh(opts.polygon || [[-0.5, -0.5], [0.5, -0.5], [0.5, 0.5], [0, 0.15], [-0.5, 0.5]], opts);
    case 'stellated_polyhedron':
    case 'concave_stellated_cavity':
      return createStellatedPolyhedron(opts);
    case 'invaginated_floral_cupule':
    case 'hypanthium':
      return createInvaginatedFloralCupule(opts);
    case 'fluted_succulent_body':
    case 'succulent_ribs':
      return createFlutedSucculentBody(opts);
    case 'carved_lanceolate_body':
    case 'lanceolate_cavity':
      return createCarvedLanceolateBody(opts);
    case 'kelvin_cell':
    case 'space_filling_kelvin':
      return createKelvinCell(opts);
    case 'rhombic_dodecahedron':
    case 'space_filling_rhombic_dodec':
      return createRhombicDodecahedron(opts);
    case 'vascular_prism_bundle':
      return createVascularPrismBundle(opts);
    case 'weaire_phelan_cell':
      return createWeairePhelanCell(opts.siteIndex ?? 2, opts);
    case 'weaire_phelan_lattice':
    case 'space_filling_weaire_phelan':
      return createWeairePhelanLattice(opts);
    case 'penrose_p3_tiling':
    case 'penrose_p3_thick_thin_rhomb':
      return createPenroseTilingMesh({ ...opts, tilingType: 'P3' });
    case 'penrose_p2_tiling':
    case 'penrose_p2_kite_dart':
      return createPenroseTilingMesh({ ...opts, tilingType: 'P2' });
    case 'penrose_chunk':
      return generatePenroseChunk(opts.chunkX ?? 0, opts.chunkZ ?? 0, opts.chunkSize ?? 16, opts);
    case 'kirchhoff_love_membrane':
    case 'elastic_kirchhoff_membrane':
      return createKirchhoffLoveMembrane(opts);
    case 'ruffled_wave_lamina':
      return createRuffledWaveLamina(opts);
    case 'turgor_bladder':
    case 'turgor_bladder_shell':
      return createTurgorBladder(opts);
    case 'elastic_calyx_corolla_skin':
      return createElasticCalyxCorollaSkin(opts);
    default:
      throw new Error(`Unknown GoldenGeometricPrimitivesV2 kind: "${kind}"`);
  }
}

export default Object.freeze({
  PHI,
  INV_PHI,
  PHI_SQ,
  TAU,
  GOLDEN_ANGLE,
  GOLDEN_WEYL_32,
  PRIMITIVE_CATEGORIES,
  TISSUE_POROSITY_PRESETS,
  hashUint32,
  hashCoords32,
  deriveGoldenStarSeed,
  computeMeshBounds,
  computeSignedMeshVolume,
  computeEdgeAdjacency,
  verifyMeshWatertightness,
  computeSmoothNormals,
  finalizeMeshBuffer,
  transformMesh,
  mergeMeshes,
  triangulatePolygonEarClipping,
  createExtrudedPolygonMesh,
  createGoldenIcosahedron,
  createGoldenDodecahedron,
  createPhytomerFrustum,
  createGeodesicDome,
  createDualGoldbergCapsule,
  createStellatedPolyhedron,
  createInvaginatedFloralCupule,
  createFlutedSucculentBody,
  createCarvedLanceolateBody,
  createKelvinCell,
  createRhombicDodecahedron,
  createVascularPrismBundle,
  createWeairePhelanCell,
  createWeairePhelanLattice,
  subdividePenroseRobinson,
  createPenroseTilingMesh,
  generatePenroseChunk,
  verifyPenroseChunkSeamContinuity,
  createKirchhoffLoveMembrane,
  createRuffledWaveLamina,
  createTurgorBladder,
  createElasticCalyxCorollaSkin,
  createGeometricPrimitiveV2
});
    
