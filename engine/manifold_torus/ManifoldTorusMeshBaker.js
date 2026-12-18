/**
 * ManifoldTorusMeshBaker.js — Sharp-Edge Dual-Contouring / Surface-Nets Mesh Baker,
 * Exact Divergence-Theorem Rigid-Body Inertia Calculator, and Wavefront .OBJ / Binary glTF 2.0 (.GLB)
 * Asset Exporters for Numerak's 40D S^3 Manifold-Torus Engine.
 */

import {
  CHANNEL_LAYOUT,
  evalNegativeSpaceField,
  evalAnalyticalJacobianNormal,
  getPolyhedralModeInfo
} from './ManifoldTorusGeneralEngine.js';

function clamp(v, lo, hi) {
  return v < lo ? lo : (v > hi ? hi : v);
}

/**
 * Solves 3x3 symmetric positive-definite system (A + mu*I) * x = b via exact Cramer/cofactor formula.
 */
function solveSpd3x3(a00, a01, a02, a11, a12, a22, b0, b1, b2) {
  const c00 = a11 * a22 - a12 * a12;
  const c01 = -(a01 * a22 - a12 * a02);
  const c02 = a01 * a12 - a11 * a02;
  const det = a00 * c00 + a01 * c01 + a02 * c02;
  if (!Number.isFinite(det) || Math.abs(det) < 1e-12) return null;
  const invDet = 1.0 / det;
  const c11 = a00 * a22 - a02 * a02;
  const c12 = -(a00 * a12 - a01 * a02);
  const c22 = a00 * a11 - a01 * a01;
  return [
    (c00 * b0 + c01 * b1 + c02 * b2) * invDet,
    (c01 * b0 + c11 * b1 + c12 * b2) * invDet,
    (c02 * b0 + c12 * b1 + c22 * b2) * invDet
  ];
}

const CELL_EDGES = Object.freeze([
  [0, 1], [2, 3], [4, 5], [6, 7],
  [0, 2], [1, 3], [4, 6], [5, 7],
  [0, 4], [1, 5], [2, 6], [3, 7]
]);

const CORNER_OFFSETS = Object.freeze([
  [0, 0, 0], [1, 0, 0], [0, 1, 0], [1, 1, 0],
  [0, 0, 1], [1, 0, 1], [0, 1, 1], [1, 1, 1]
]);

/**
 * Computes exact watertight rigid-body mass, center of mass, and 3x3 inertia tensor
 * using divergence-theorem tetrahedron integration over triangle mesh (positions, indices).
 */
export function computeRigidBodyInertia(positions, indices, density = 1.0) {
  const triCount = Math.floor(indices.length / 3);
  let vol6 = 0;
  let cmX = 0, cmY = 0, cmZ = 0;

  let minX = Infinity, minY = Infinity, minZ = Infinity;
  let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
  for (let i = 0; i < positions.length; i += 3) {
    const x = positions[i], y = positions[i + 1], z = positions[i + 2];
    if (x < minX) minX = x; if (x > maxX) maxX = x;
    if (y < minY) minY = y; if (y > maxY) maxY = y;
    if (z < minZ) minZ = z; if (z > maxZ) maxZ = z;
  }

  for (let t = 0; t < triCount; t++) {
    const i0 = indices[t * 3] * 3;
    const i1 = indices[t * 3 + 1] * 3;
    const i2 = indices[t * 3 + 2] * 3;
    const ax = positions[i0], ay = positions[i0 + 1], az = positions[i0 + 2];
    const bx = positions[i1], by = positions[i1 + 1], bz = positions[i1 + 2];
    const cx = positions[i2], cy = positions[i2 + 1], cz = positions[i2 + 2];
    const d6 = ax * (by * cz - bz * cy) + ay * (bz * cx - bx * cz) + az * (bx * cy - by * cx);
    vol6 += d6;
    cmX += d6 * (ax + bx + cx);
    cmY += d6 * (ay + by + cy);
    cmZ += d6 * (az + bz + cz);
  }

  const volume = vol6 / 6.0;
  const absVol = Math.abs(volume);
  const sign = volume >= 0 ? 1.0 : -1.0;
  const inv4V6 = absVol > 1e-12 ? 1.0 / (4.0 * vol6) : 0.0;
  const comX = cmX * inv4V6;
  const comY = cmY * inv4V6;
  const comZ = cmZ * inv4V6;

  // Exact covariance tensor C_ij = integral(r_i * r_j dV) about center of mass
  let cxx = 0, cyy = 0, czz = 0, cxy = 0, cxz = 0, cyz = 0;
  for (let t = 0; t < triCount; t++) {
    const i0 = indices[t * 3] * 3;
    const i1 = indices[t * 3 + 1] * 3;
    const i2 = indices[t * 3 + 2] * 3;
    const ax = positions[i0] - comX, ay = positions[i0 + 1] - comY, az = positions[i0 + 2] - comZ;
    const bx = positions[i1] - comX, by = positions[i1 + 1] - comY, bz = positions[i1 + 2] - comZ;
    const cx = positions[i2] - comX, cy = positions[i2 + 1] - comY, cz = positions[i2 + 2] - comZ;
    const d6 = sign * (ax * (by * cz - bz * cy) + ay * (bz * cx - bx * cz) + az * (bx * cy - by * cx));
    const sx = ax + bx + cx;
    const sy = ay + by + cy;
    const sz = az + bz + cz;
    // Exact tetrahedron second-moment integral: (det / 120) * (a_i^2 + b_i^2 + c_i^2 + (a_i+b_i+c_i)^2) ...
    // Standard Tonon / Blow-Binstock formula:
    // int x^2 dV = (d6 / 60) * (ax^2 + bx^2 + cx^2 + ax*bx + bx*cx + cx*ax)
    // int x*y dV = (d6 / 120) * (2*(ax*ay + bx*by + cx*cy) + ax*by + ay*bx + bx*cy + by*cx + cx*ay + cy*ax)
    cxx += (d6 / 60.0) * (ax * ax + bx * bx + cx * cx + ax * bx + bx * cx + cx * ax);
    cyy += (d6 / 60.0) * (ay * ay + by * by + cy * cy + ay * by + by * cy + cy * ay);
    czz += (d6 / 60.0) * (az * az + bz * bz + cz * cz + az * bz + bz * cz + cz * az);
    cxy += (d6 / 120.0) * (ax * sy + bx * sy + cx * sy + ax * ay + bx * by + cx * cy);
    cxz += (d6 / 120.0) * (ax * sz + bx * sz + cx * sz + ax * az + bx * bz + cx * cz);
    cyz += (d6 / 120.0) * (ay * sz + by * sz + cy * sz + ay * az + by * bz + cy * cz);
  }

  const mass = density * absVol;
  const Ixx = density * (cyy + czz);
  const Iyy = density * (cxx + czz);
  const Izz = density * (cxx + cyy);
  const Ixy = -density * cxy;
  const Ixz = -density * cxz;
  const Iyz = -density * cyz;

  let boundRadius = 0;
  for (let i = 0; i < positions.length; i += 3) {
    const r = Math.hypot(positions[i] - comX, positions[i + 1] - comY, positions[i + 2] - comZ);
    if (r > boundRadius) boundRadius = r;
  }

  return {
    volume: absVol,
    signedVolume: volume,
    mass,
    density,
    centerOfMass: [comX, comY, comZ],
    inertiaTensor: {
      Ixx, Iyy, Izz, Ixy, Ixz, Iyz,
      diagonal: [Ixx, Iyy, Izz]
    },
    bounds: {
      min: [minX, minY, minZ],
      max: [maxX, maxY, maxZ],
      size: [maxX - minX, maxY - minY, maxZ - minZ],
      boundingSphereRadius: boundRadius
    }
  };
}

/**
 * Checks closed edge manifoldness (every undirected edge shared by an even number of directed
 * half-edges with exact opposite orientation cancellation).
 */
function checkClosedWatertight(indices) {
  const edgeMap = new Map();
  const triCount = Math.floor(indices.length / 3);
  for (let t = 0; t < triCount; t++) {
    const v = [indices[t * 3], indices[t * 3 + 1], indices[t * 3 + 2]];
    for (let e = 0; e < 3; e++) {
      const a = v[e];
      const b = v[(e + 1) % 3];
      const lo = a < b ? a : b;
      const hi = a < b ? b : a;
      const key = `${lo}:${hi}`;
      const dir = a < b ? 1 : -1;
      const prev = edgeMap.get(key);
      if (prev) {
        prev.count += 1;
        prev.dirSum += dir;
      } else {
        edgeMap.set(key, { count: 1, dirSum: dir });
      }
    }
  }
  let openEdges = 0;
  let nonManifoldEdges = 0;
  for (const st of edgeMap.values()) {
    if (st.dirSum !== 0 || (st.count & 1) !== 0) openEdges++;
    if (st.count > 2) nonManifoldEdges++;
  }
  return {
    edgeCount: edgeMap.size,
    openEdgeCount: openEdges,
    nonManifoldEdgeCount: nonManifoldEdges,
    isWatertight: triCount > 0 && openEdges === 0
  };
}

/**
 * Splits vertices across sharp dihedral creases (> creaseAngleDeg) for crisp flat-shaded
 * polyhedral rendering in WebGPU / glTF / Blender while smoothing curved regions continuously.
 */
function buildCreaseShadedBuffers(weldedPositions, weldedIndices, channels, creaseAngleDeg = 32) {
  const triCount = Math.floor(weldedIndices.length / 3);
  const cosThresh = Math.cos((creaseAngleDeg * Math.PI) / 180.0);

  // Per-triangle geometric normals
  const faceNormals = new Float32Array(triCount * 3);
  for (let t = 0; t < triCount; t++) {
    const i0 = weldedIndices[t * 3] * 3;
    const i1 = weldedIndices[t * 3 + 1] * 3;
    const i2 = weldedIndices[t * 3 + 2] * 3;
    const e1x = weldedPositions[i1] - weldedPositions[i0];
    const e1y = weldedPositions[i1 + 1] - weldedPositions[i0 + 1];
    const e1z = weldedPositions[i1 + 2] - weldedPositions[i0 + 2];
    const e2x = weldedPositions[i2] - weldedPositions[i0];
    const e2y = weldedPositions[i2 + 1] - weldedPositions[i0 + 1];
    const e2z = weldedPositions[i2 + 2] - weldedPositions[i0 + 2];
    const nx = e1y * e2z - e1z * e2y;
    const ny = e1z * e2x - e1x * e2z;
    const nz = e1x * e2y - e1y * e2x;
    const len = Math.hypot(nx, ny, nz) || 1.0;
    faceNormals[t * 3] = nx / len;
    faceNormals[t * 3 + 1] = ny / len;
    faceNormals[t * 3 + 2] = nz / len;
  }

  // Group incident triangles per welded vertex into smooth clusters
  const vCount = weldedPositions.length / 3;
  const incident = Array.from({ length: vCount }, () => []);
  for (let t = 0; t < triCount; t++) {
    incident[weldedIndices[t * 3]].push(t);
    incident[weldedIndices[t * 3 + 1]].push(t);
    incident[weldedIndices[t * 3 + 2]].push(t);
  }

  const outPos = [];
  const outNorm = [];
  const outIndices = new Uint32Array(triCount * 3);

  for (let t = 0; t < triCount; t++) {
    const fnx = faceNormals[t * 3];
    const fny = faceNormals[t * 3 + 1];
    const fnz = faceNormals[t * 3 + 2];

    for (let c = 0; c < 3; c++) {
      const vi = weldedIndices[t * 3 + c];
      const inc = incident[vi];
      let sx = 0, sy = 0, sz = 0;
      let smoothCount = 0;
      for (let k = 0; k < inc.length; k++) {
        const t2 = inc[k];
        const dot = fnx * faceNormals[t2 * 3] + fny * faceNormals[t2 * 3 + 1] + fnz * faceNormals[t2 * 3 + 2];
        if (dot >= cosThresh) {
          sx += faceNormals[t2 * 3];
          sy += faceNormals[t2 * 3 + 1];
          sz += faceNormals[t2 * 3 + 2];
          smoothCount++;
        }
      }
      let nx = fnx, ny = fny, nz = fnz;
      const sLen = Math.hypot(sx, sy, sz);
      if (sLen > 1e-8) {
        nx = sx / sLen;
        ny = sy / sLen;
        nz = sz / sLen;
      }
      // If all incident faces are smooth, blend slightly with exact analytical S^3 normal for curved regions
      if (smoothCount === inc.length && inc.length >= 3) {
        const px = weldedPositions[vi * 3];
        const py = weldedPositions[vi * 3 + 1];
        const pz = weldedPositions[vi * 3 + 2];
        const ana = evalAnalyticalJacobianNormal(px, py, pz, channels, -1).normal;
        if (ana[0] * nx + ana[1] * ny + ana[2] * nz > 0.7) {
          nx = ana[0]; ny = ana[1]; nz = ana[2];
        }
      }

      const newIdx = outPos.length / 3;
      outPos.push(weldedPositions[vi * 3], weldedPositions[vi * 3 + 1], weldedPositions[vi * 3 + 2]);
      outNorm.push(nx, ny, nz);
      outIndices[t * 3 + c] = newIdx;
    }
  }

  return {
    positions: new Float32Array(outPos),
    normals: new Float32Array(outNorm),
    indices: outIndices
  };
}

/**
 * Bakes any 40D S^3 Manifold-Torus (convex/concave polyhedron, regressed mesh, morphed torus,
 * H4 conformal warp, or multi-shell negative-space shell) into a sharp-edge watertight triangle mesh
 * via Dual Contouring / QEF Surface Nets + rigid-body inertia properties.
 */
export function bakeManifoldTorusToMesh(channels, options = {}) {
  const tStart = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const gridRes = Math.max(12, Math.min(64, Math.round(options.gridRes ?? 32)));
  const extent = Number(options.extent ?? 1.65);
  const sharpQef = options.sharpQef !== false;
  const creaseAngleDeg = Number(options.creaseAngleDeg ?? 32);
  const density = Number(options.density ?? 1.0);

  const N = gridRes + 1;
  const step = (2.0 * extent) / gridRes;
  const fGrid = new Float32Array(N * N * N);

  for (let iz = 0; iz < N; iz++) {
    const z = -extent + iz * step;
    const zOff = iz * N * N;
    for (let iy = 0; iy < N; iy++) {
      const y = -extent + iy * step;
      const yzOff = zOff + iy * N;
      for (let ix = 0; ix < N; ix++) {
        const x = -extent + ix * step;
        fGrid[yzOff + ix] = evalNegativeSpaceField(x, y, z, channels).value;
      }
    }
  }

  const cellVertIdx = new Int32Array(gridRes * gridRes * gridRes);
  cellVertIdx.fill(-1);
  const weldedPos = [];
  const cornerVals = new Float32Array(8);

  // Pass 1: Place one optimal vertex per sign-changing cell using Surface-Nets + QEF sharp-edge solve
  for (let cz = 0; cz < gridRes; cz++) {
    const z0 = -extent + cz * step;
    for (let cy = 0; cy < gridRes; cy++) {
      const y0 = -extent + cy * step;
      for (let cx = 0; cx < gridRes; cx++) {
        const x0 = -extent + cx * step;
        let insideMask = 0;
        for (let c = 0; c < 8; c++) {
          const [ox, oy, oz] = CORNER_OFFSETS[c];
          const v = fGrid[((cz + oz) * N + (cy + oy)) * N + (cx + ox)];
          cornerVals[c] = v;
          if (v <= 0.0) insideMask |= (1 << c);
        }
        if (insideMask === 0 || insideMask === 255) continue;

        let meanX = 0, meanY = 0, meanZ = 0;
        let crossCount = 0;
        const crossings = [];

        for (let e = 0; e < 12; e++) {
          const [c0, c1] = CELL_EDGES[e];
          const v0 = cornerVals[c0];
          const v1 = cornerVals[c1];
          if ((v0 <= 0.0) === (v1 <= 0.0)) continue;
          const denom = v0 - v1;
          const t = Math.abs(denom) > 1e-12 ? clamp(v0 / denom, 0.0, 1.0) : 0.5;
          const o0 = CORNER_OFFSETS[c0];
          const o1 = CORNER_OFFSETS[c1];
          const px = x0 + (o0[0] + t * (o1[0] - o0[0])) * step;
          const py = y0 + (o0[1] + t * (o1[1] - o0[1])) * step;
          const pz = z0 + (o0[2] + t * (o1[2] - o0[2])) * step;
          meanX += px; meanY += py; meanZ += pz;
          crossCount++;
          crossings.push([px, py, pz]);
        }

        if (crossCount === 0) continue;
        meanX /= crossCount;
        meanY /= crossCount;
        meanZ /= crossCount;

        let vx = meanX, vy = meanY, vz = meanZ;

        if (sharpQef) {
          // Exact Dual-Contouring QEF: minimize sum_e (n_e . (v - p_e))^2 + mu * ||v - mean||^2
          const mu = 0.045;
          let a00 = mu, a01 = 0, a02 = 0, a11 = mu, a12 = 0, a22 = mu;
          let b0 = 0, b1 = 0, b2 = 0;
          for (let e = 0; e < crossings.length; e++) {
            const p = crossings[e];
            const ana = evalAnalyticalJacobianNormal(p[0], p[1], p[2], channels, -1);
            const [nx, ny, nz] = ana.normal;
            const dx = p[0] - meanX;
            const dy = p[1] - meanY;
            const dz = p[2] - meanZ;
            const rhs = nx * dx + ny * dy + nz * dz;
            a00 += nx * nx; a01 += nx * ny; a02 += nx * nz;
            a11 += ny * ny; a12 += ny * nz; a22 += nz * nz;
            b0 += nx * rhs; b1 += ny * rhs; b2 += nz * rhs;
          }
          const sol = solveSpd3x3(a00, a01, a02, a11, a12, a22, b0, b1, b2);
          if (sol) {
            vx = clamp(meanX + sol[0], x0, x0 + step);
            vy = clamp(meanY + sol[1], y0, y0 + step);
            vz = clamp(meanZ + sol[2], z0, z0 + step);
          }
          // Safeguarded single Newton snap onto F(v) = 0
          const res = evalNegativeSpaceField(vx, vy, vz, channels);
          const g2 = res.grad[0] * res.grad[0] + res.grad[1] * res.grad[1] + res.grad[2] * res.grad[2];
          if (g2 > 1e-8) {
            const alpha = clamp(res.value / g2, -0.35 * step, 0.35 * step);
            vx = clamp(vx - alpha * res.grad[0], x0, x0 + step);
            vy = clamp(vy - alpha * res.grad[1], y0, y0 + step);
            vz = clamp(vz - alpha * res.grad[2], z0, z0 + step);
          }
        }

        const vIdx = weldedPos.length / 3;
        weldedPos.push(vx, vy, vz);
        cellVertIdx[(cz * gridRes + cy) * gridRes + cx] = vIdx;
      }
    }
  }

  // Pass 2: Emit dual quads for every sign-changing interior grid edge with exact outward winding
  const weldedIdx = [];
  const emitQuad = (i0, i1, i2, i3, flip) => {
    if (i0 < 0 || i1 < 0 || i2 < 0 || i3 < 0) return;
    const a = flip ? i0 : i0;
    const b = flip ? i3 : i1;
    const c = flip ? i2 : i2;
    const d = flip ? i1 : i3;
    // Split along shorter diagonal for crisp dihedral edges
    const dAC = Math.hypot(
      weldedPos[a * 3] - weldedPos[c * 3],
      weldedPos[a * 3 + 1] - weldedPos[c * 3 + 1],
      weldedPos[a * 3 + 2] - weldedPos[c * 3 + 2]
    );
    const dBD = Math.hypot(
      weldedPos[b * 3] - weldedPos[d * 3],
      weldedPos[b * 3 + 1] - weldedPos[d * 3 + 1],
      weldedPos[b * 3 + 2] - weldedPos[d * 3 + 2]
    );
    if (dAC <= dBD) {
      weldedIdx.push(a, b, c, a, c, d);
    } else {
      weldedIdx.push(a, b, d, b, c, d);
    }
  };

  const cellAt = (cx, cy, cz) => cellVertIdx[(cz * gridRes + cy) * gridRes + cx];

  // X-aligned edges
  for (let z = 1; z < gridRes; z++) {
    for (let y = 1; y < gridRes; y++) {
      for (let x = 0; x < gridRes; x++) {
        const v0 = fGrid[(z * N + y) * N + x];
        const v1 = fGrid[(z * N + y) * N + (x + 1)];
        if ((v0 <= 0.0) === (v1 <= 0.0)) continue;
        emitQuad(
          cellAt(x, y - 1, z - 1),
          cellAt(x, y, z - 1),
          cellAt(x, y, z),
          cellAt(x, y - 1, z),
          v0 > 0.0
        );
      }
    }
  }
  // Y-aligned edges
  for (let z = 1; z < gridRes; z++) {
    for (let y = 0; y < gridRes; y++) {
      for (let x = 1; x < gridRes; x++) {
        const v0 = fGrid[(z * N + y) * N + x];
        const v1 = fGrid[(z * N + (y + 1)) * N + x];
        if ((v0 <= 0.0) === (v1 <= 0.0)) continue;
        emitQuad(
          cellAt(x - 1, y, z - 1),
          cellAt(x - 1, y, z),
          cellAt(x, y, z),
          cellAt(x, y, z - 1),
          v0 > 0.0
        );
      }
    }
  }
  // Z-aligned edges
  for (let z = 0; z < gridRes; z++) {
    for (let y = 1; y < gridRes; y++) {
      for (let x = 1; x < gridRes; x++) {
        const v0 = fGrid[(z * N + y) * N + x];
        const v1 = fGrid[((z + 1) * N + y) * N + x];
        if ((v0 <= 0.0) === (v1 <= 0.0)) continue;
        emitQuad(
          cellAt(x - 1, y - 1, z),
          cellAt(x, y - 1, z),
          cellAt(x, y, z),
          cellAt(x - 1, y, z),
          v0 > 0.0
        );
      }
    }
  }

  const weldedPositions = new Float32Array(weldedPos);
  const weldedIndices = new Uint32Array(weldedIdx);
  const watertight = checkClosedWatertight(weldedIndices);
  const rigidBody = computeRigidBodyInertia(weldedPositions, weldedIndices, density);
  const shaded = buildCreaseShadedBuffers(weldedPositions, weldedIndices, channels, creaseAngleDeg);

  // Measure surface accuracy across baked vertices
  let resSq = 0;
  const vCheck = weldedPositions.length / 3;
  for (let i = 0; i < vCheck; i++) {
    const f = evalNegativeSpaceField(
      weldedPositions[i * 3],
      weldedPositions[i * 3 + 1],
      weldedPositions[i * 3 + 2],
      channels
    ).value;
    resSq += f * f;
  }
  const surfaceRmse = vCheck > 0 ? Math.sqrt(resSq / vCheck) : 0;
  const elapsedMs = (typeof performance !== 'undefined' ? performance.now() : Date.now()) - tStart;

  return {
    positions: shaded.positions,
    normals: shaded.normals,
    indices: shaded.indices,
    weldedPositions,
    weldedIndices,
    vertexCount: shaded.positions.length / 3,
    weldedVertexCount: vCheck,
    triangleCount: weldedIndices.length / 3,
    watertight,
    rigidBody,
    surfaceRmse,
    gridRes,
    bakeMs: elapsedMs,
    albedo: [
      clamp(channels[CHANNEL_LAYOUT.ALBEDO_R] || 0.85, 0.08, 0.98),
      clamp(channels[CHANNEL_LAYOUT.ALBEDO_G] || 0.68, 0.08, 0.98),
      clamp(channels[CHANNEL_LAYOUT.ALBEDO_B] || 0.30, 0.08, 0.98)
    ],
    polyMode: getPolyhedralModeInfo(channels).polyMode,
    channels40: Array.from(channels)
  };
}

/**
 * Serializes a baked mesh to Wavefront .OBJ text with exact normals and 40D DNA metadata header.
 */
export function exportMeshToObj(mesh, options = {}) {
  const name = String(options.name || 'numerak_s3_manifold').replace(/[^a-zA-Z0-9_-]/g, '_');
  const lines = [
    `# Numerak S^3 Polyhedral Manifold Baked Mesh Asset`,
    `# Vertices: ${mesh.vertexCount} | Triangles: ${mesh.triangleCount} | Watertight: ${mesh.watertight?.isWatertight}`,
    `# RigidBody Volume=${mesh.rigidBody?.volume?.toFixed(6)} Mass=${mesh.rigidBody?.mass?.toFixed(6)}`,
    `o ${name}`
  ];
  const p = mesh.positions;
  const n = mesh.normals;
  const vCount = p.length / 3;
  for (let i = 0; i < vCount; i++) {
    lines.push(`v ${p[i * 3].toFixed(6)} ${p[i * 3 + 1].toFixed(6)} ${p[i * 3 + 2].toFixed(6)}`);
  }
  for (let i = 0; i < vCount; i++) {
    lines.push(`vn ${n[i * 3].toFixed(6)} ${n[i * 3 + 1].toFixed(6)} ${n[i * 3 + 2].toFixed(6)}`);
  }
  const idx = mesh.indices;
  for (let t = 0; t < idx.length; t += 3) {
    const a = idx[t] + 1;
    const b = idx[t + 1] + 1;
    const c = idx[t + 2] + 1;
    lines.push(`f ${a}//${a} ${b}//${b} ${c}//${c}`);
  }
  return lines.join('\n') + '\n';
}

/**
 * Serializes a baked mesh to a spec-compliant binary glTF 2.0 (.glb) Uint8Array
 * with PBR metallic-roughness material and embedded Numerak 40D manifold extras.
 */
export function exportMeshToGlb(mesh, options = {}) {
  const name = String(options.name || 'numerak_s3_manifold');
  const positions = mesh.positions instanceof Float32Array ? mesh.positions : Float32Array.from(mesh.positions);
  const normals = mesh.normals instanceof Float32Array ? mesh.normals : Float32Array.from(mesh.normals);
  const indices = mesh.indices instanceof Uint32Array ? mesh.indices : Uint32Array.from(mesh.indices);
  const vCount = positions.length / 3;
  const iCount = indices.length;

  let minX = Infinity, minY = Infinity, minZ = Infinity;
  let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
  for (let i = 0; i < positions.length; i += 3) {
    const x = positions[i], y = positions[i + 1], z = positions[i + 2];
    if (x < minX) minX = x; if (x > maxX) maxX = x;
    if (y < minY) minY = y; if (y > maxY) maxY = y;
    if (z < minZ) minZ = z; if (z > maxZ) maxZ = z;
  }

  const posBytes = positions.byteLength;
  const normBytes = normals.byteLength;
  const idxBytes = indices.byteLength;
  const rawBinLen = posBytes + normBytes + idxBytes;
  const binPadLen = (4 - (rawBinLen % 4)) % 4;
  const binTotalLen = rawBinLen + binPadLen;

  const albedo = mesh.albedo || [0.85, 0.68, 0.30];
  const gltfJson = {
    asset: {
      version: '2.0',
      generator: 'Numerak S3 Manifold Mesh Baker'
    },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ mesh: 0, name }],
    materials: [
      {
        name: `${name}_material`,
        pbrMetallicRoughness: {
          baseColorFactor: [albedo[0], albedo[1], albedo[2], 1.0],
          metallicFactor: 0.16,
          roughnessFactor: 0.34
        }
      }
    ],
    meshes: [
      {
        name,
        primitives: [
          {
            attributes: { POSITION: 0, NORMAL: 1 },
            indices: 2,
            material: 0,
            mode: 4
          }
        ],
        extras: {
          numerakManifold40D: mesh.channels40 || null,
          rigidBody: mesh.rigidBody || null
        }
      }
    ],
    buffers: [{ byteLength: binTotalLen }],
    bufferViews: [
      { buffer: 0, byteOffset: 0, byteLength: posBytes, target: 34962 },
      { buffer: 0, byteOffset: posBytes, byteLength: normBytes, target: 34962 },
      { buffer: 0, byteOffset: posBytes + normBytes, byteLength: idxBytes, target: 34963 }
    ],
    accessors: [
      {
        bufferView: 0,
        componentType: 5126,
        count: vCount,
        type: 'VEC3',
        min: [minX, minY, minZ],
        max: [maxX, maxY, maxZ]
      },
      {
        bufferView: 1,
        componentType: 5126,
        count: vCount,
        type: 'VEC3'
      },
      {
        bufferView: 2,
        componentType: 5125,
        count: iCount,
        type: 'SCALAR'
      }
    ]
  };

  const enc = new TextEncoder();
  const jsonRaw = enc.encode(JSON.stringify(gltfJson));
  const jsonPadLen = (4 - (jsonRaw.length % 4)) % 4;
  const jsonChunkLen = jsonRaw.length + jsonPadLen;

  const totalBytes = 12 + 8 + jsonChunkLen + 8 + binTotalLen;
  const outBuf = new ArrayBuffer(totalBytes);
  const outU8 = new Uint8Array(outBuf);
  const dv = new DataView(outBuf);

  // 12-byte GLB header
  dv.setUint32(0, 0x46546C67, true); // 'glTF'
  dv.setUint32(4, 2, true);          // version 2
  dv.setUint32(8, totalBytes, true);

  // Chunk 0: JSON
  dv.setUint32(12, jsonChunkLen, true);
  dv.setUint32(16, 0x4E4F534A, true); // 'JSON'
  outU8.set(jsonRaw, 20);
  for (let i = 0; i < jsonPadLen; i++) outU8[20 + jsonRaw.length + i] = 0x20;

  // Chunk 1: BIN
  const binChunkOff = 20 + jsonChunkLen;
  dv.setUint32(binChunkOff, binTotalLen, true);
  dv.setUint32(binChunkOff + 4, 0x004E4942, true); // 'BIN\0'
  const binDataOff = binChunkOff + 8;
  outU8.set(new Uint8Array(positions.buffer, positions.byteOffset, posBytes), binDataOff);
  outU8.set(new Uint8Array(normals.buffer, normals.byteOffset, normBytes), binDataOff + posBytes);
  outU8.set(new Uint8Array(indices.buffer, indices.byteOffset, idxBytes), binDataOff + posBytes + normBytes);

  return outU8;
}
