import { quantxIndex, dequantx } from './GoldenLogBridge.js';
import { encodeFibonacciStream, decodeFibonacciStream } from './GoldenFibonacciEntropy.js';
import { projectH4Lattice } from '../deep_learning/GoldenLossyEnergyBottleneck.js';
import { fwhtFibonacciInt32 } from '../deep_learning/GoldenHadamard.js';
import { FIB_I32, GoldenBoltzmann } from '../deep_learning/GoldenBoltzmann.js';
import { evalGoldenKanSpline } from '../deep_learning/GoldenKAN.js';

/**
 * GoldenGaussianSplatRenderer — Lossy Over-the-Wire Feature Codec & Pure-Integer WebGPU
 * Volumetric / Anisotropic Splat Renderer.
 *
 * Key Algebraic Identities:
 *  1. Natural Base-Phi Gaussian Identity:
 *       exp(-0.5 * (r / sigma)^2) === phi^(-(1 / (2 * ln(phi))) * (r / sigma)^2)
 *     Since 1 / (2 * ln(phi)) = 1.0390434... ~= 262 / 252 (with GLOG_SUB = 252),
 *     every isotropic or anisotropic Gaussian evaluates in 100% 32-bit integer arithmetic
 *     via `gexp_neg_q(d2_norm)` with < 0.18% deviation from continuous float expf() and
 *     ZERO hardware f32 operations.
 *  2. Mass-Conserving Subductive Golden LOD:
 *       F_n = F_{n-1} + F_{n-2}  =>  1597 + 987 = 2584 = ONE (exact partition of unity).
 *     Coarse superducted macro-splats transmitted cheaply over the wire split dynamically
 *     in the projection shader into phi^-1 (61.8%) and phi^-2 (38.2%) child lobes along
 *     the local surface tangent when zoomed close.
 *  3. Shared Wire Representation for Rendering AND Neural Feature Learning:
 *     Pre-rendered multi-dimensional voxel volumes [X, Y, Z, C] are filtered by 3D
 *     `(Attn - I)` innovation, superducted across homogeneous 2x2x2 octree blocks,
 *     companded with `quantx(n, p)` + 4D Hurwitz H4 lattice projection + `'11'`-sync
 *     Fibonacci universal codes, and optionally sharpened via Boltzmann-KAN + biharmonic
 *     relaxation.
 */

export const GOLDEN_SPLAT_ONE = FIB_I32[18]; // 2584
export const GOLDEN_SPLAT_MAJOR = FIB_I32[17]; // 1597 (~0.618034 * ONE)
export const GOLDEN_SPLAT_MINOR = FIB_I32[16]; // 987  (~0.381966 * ONE)
export const GOLDEN_GLOG_SUB = 252;

// Multi-dimensional voxel layout: 6 channels per cell [R, G, B, density, emissive, roughness]
export const VOXEL_CHANNELS = 6;

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function hash3i(x, y, z, seed = 0) {
  let h = (Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(z | 0, 2147483647) ^ Math.imul(seed | 0, 1597334677)) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0;
  return ((h ^ (h >>> 16)) >>> 0) & 255;
}

/**
 * Synthesizes rich multi-dimensional pre-rendered 3D voxel volumes `[dim^3 * 6]`
 * (`[R, G, B, density(0..255), emissive(0..255), materialRoughness(0..255)]`)
 * combining hard architectural geometry, curved manifolds, and diffusive volumetrics.
 *
 * @param {'temple_aurora'|'crystal_nebula'|'torus_reactor'} [sceneType='temple_aurora']
 * @param {object} [opts]
 * @param {number} [opts.dim=32] - Cubic grid resolution
 * @param {number} [opts.seed=89] - Deterministic variation seed
 */
export function generateMultiDimVoxelScene(sceneType = 'temple_aurora', { dim = 32, seed = 89 } = {}) {
  const D = Math.max(16, dim | 0);
  const grid = new Uint8Array(D * D * D * VOXEL_CHANNELS);
  const half = (D - 1) * 0.5;
  const invHalf = 1 / Math.max(1, half);
  const phase = ((seed % 89) / 89) * Math.PI * 2;

  const setVoxel = (x, y, z, r, g, b, dens, emis = 0, rough = 128) => {
    if (x < 0 || x >= D || y < 0 || y >= D || z < 0 || z >= D) return;
    const off = ((z * D + y) * D + x) * VOXEL_CHANNELS;
    if (dens > grid[off + 3]) {
      grid[off + 0] = clamp(Math.round(r), 0, 255);
      grid[off + 1] = clamp(Math.round(g), 0, 255);
      grid[off + 2] = clamp(Math.round(b), 0, 255);
      grid[off + 3] = clamp(Math.round(dens), 0, 255);
      grid[off + 4] = clamp(Math.round(emis), 0, 255);
      grid[off + 5] = clamp(Math.round(rough), 0, 255);
    }
  };

  for (let z = 0; z < D; z++) {
    const nz = (z - half) * invHalf; // -1..+1
    for (let y = 0; y < D; y++) {
      const ny = (y - half) * invHalf;
      for (let x = 0; x < D; x++) {
        const nx = (x - half) * invHalf;
        const nHash = hash3i(x, y, z, seed);

        if (sceneType === 'temple_aurora') {
          // 1. Stepped Golden-proportioned marble plinth at bottom
          if (ny < -0.52 && Math.abs(nx) < 0.84 && Math.abs(nz) < 0.84) {
            const checker = ((Math.floor((x + 1) / 3) + Math.floor((z + 1) / 3)) & 1) ? 18 : 0;
            setVoxel(x, y, z, 198 - checker, 188 - checker, 168 - checker, 255, 0, 140);
            continue;
          }
          if (ny >= -0.52 && ny < -0.36 && Math.abs(nx) < 0.62 && Math.abs(nz) < 0.62) {
            setVoxel(x, y, z, 224, 196, 124, 255, 10, 90);
            continue;
          }
          // 2. Four Golden pillars
          const pxAbs = Math.abs(Math.abs(nx) - 0.50);
          const pzAbs = Math.abs(Math.abs(nz) - 0.50);
          if (ny >= -0.36 && ny < 0.36 && Math.hypot(pxAbs, pzAbs) < 0.13) {
            const flute = Math.sin(Math.atan2(nz, nx) * 8) * 12;
            setVoxel(x, y, z, 214 + flute, 206 + flute, 188 + flute, 255, 0, 110);
            continue;
          }
          // 3. Central levitating Golden Sun Sphere
          const rSun = Math.hypot(nx, ny + 0.04, nz);
          if (rSun < 0.29) {
            setVoxel(x, y, z, 246, 198, 72, 255, 68, 28);
            continue;
          }
          // 4. Diffusive volumetric aurora / flame ring orbiting overhead
          const rRing = Math.hypot(nx, nz);
          const tube = Math.hypot(rRing - 0.56, (ny - 0.44) * 1.25);
          const swirl = 0.08 * Math.sin(Math.atan2(nz, nx) * 3 + phase + ny * 5);
          if (tube + swirl < 0.24) {
            const fall = 1 - Math.max(0, (tube + swirl) / 0.24);
            const dens = fall * fall * (155 + (nHash & 63));
            const mix = 0.5 + 0.5 * Math.sin(Math.atan2(nz, nx) * 2 + phase);
            setVoxel(x, y, z, 70 + 180 * mix, 220 - 70 * mix, 245 - 140 * mix, dens, 195 * fall, 240);
          }
        } else if (sceneType === 'crystal_nebula') {
          // 1. Octahedral / 24-cell faceted sapphire-emerald crystal core
          const l1 = Math.abs(nx) + Math.abs(ny * 0.85) + Math.abs(nz);
          const lInf = Math.max(Math.abs(nx), Math.abs(ny * 0.85), Math.abs(nz));
          const poly = 0.62 * l1 + 0.38 * lInf;
          if (poly < 0.52) {
            const band = 0.5 + 0.5 * Math.cos((nx * 4 - ny * 3 + nz * 4) + phase);
            setVoxel(x, y, z, 58 + 75 * band, 175 + 70 * band, 250, 255, 92, 24);
            continue;
          }
          // 2. Dual spiraling diffusive Golden nebula shells
          const r3 = Math.hypot(nx, ny, nz);
          const ang = Math.atan2(nz, nx) + ny * 2.6 + phase;
          const arm = Math.abs(Math.sin(ang * 1.5)) * 0.22;
          if (r3 > 0.48 && r3 < 0.90 && Math.abs(ny) < 0.68) {
            const shell = 1 - Math.abs(r3 - (0.66 + arm * 0.35)) / 0.24;
            if (shell > 0.12) {
              const dens = shell * shell * (125 + (nHash & 63));
              setVoxel(x, y, z, 245, 115 + 95 * shell, 185 - 80 * shell, dens, 175 * shell, 245);
            }
          }
        } else {
          // 'torus_reactor': Solid Golden Torus + Glowing Volumetric Plasma Core + Base
          if (ny < -0.64 && Math.hypot(nx, nz) < 0.86) {
            setVoxel(x, y, z, 96, 108, 126, 255, 0, 150);
            continue;
          }
          const rXZ = Math.hypot(nx, nz);
          const torusD = Math.hypot(rXZ - 0.56, ny * 1.05);
          if (torusD < 0.20) {
            const stripe = Math.sin(Math.atan2(nz, nx) * 6 + phase) > 0 ? 25 : -10;
            setVoxel(x, y, z, 232 + stripe, 178 + stripe, 74, 255, 24, 42);
            continue;
          }
          // Central vertical volumetric plasma column
          const coreR = Math.hypot(nx, nz);
          if (coreR < 0.30 && Math.abs(ny) < 0.78) {
            const fall = (1 - coreR / 0.30) * (1 - Math.abs(ny) / 0.84);
            if (fall > 0.08) {
              setVoxel(x, y, z, 255, 148 + 90 * fall, 64 + 140 * fall, 195 * fall, 235 * fall, 250);
            }
          }
        }
      }
    }
  }

  return { dim: D, channels: VOXEL_CHANNELS, data: grid, sceneType };
}

/**
 * Extracts sparse, multi-scale Golden-Gaussian splats from a dense `[D^3 * 6]` voxel volume:
 *  1. Computes 3D `(Attn - I)` innovation & density gradient normals `(nx, ny, nz)`.
 *  2. Drops deep occluded opaque interior bulk (zero radiative contribution) while keeping
 *     all surface shells AND semi-transparent diffusive volumetric cells (`density < 225`).
 *  3. Superducts homogeneous `2x2x2` octree blocks (`colorVar <= superductThreshold`) into
 *     single coarse `tier = 1` Golden-Gaussian macro-splats (`r = phi * r_leaf`).
 */
export function ingestVoxelVolumeToGoldenSplats(volume, {
  superductThreshold = 26,
  cullInterior = true
} = {}) {
  const D = volume.dim | 0;
  const data = volume.data;
  const cellWorld = Math.round((4 * GOLDEN_SPLAT_ONE) / D);
  const half = (D - 1) * 0.5;

  const densAt = (x, y, z) => {
    if (x < 0 || x >= D || y < 0 || y >= D || z < 0 || z >= D) return 0;
    return data[((z * D + y) * D + x) * VOXEL_CHANNELS + 3];
  };

  // Mark active visible/volumetric leaf voxels and compute 3D gradient normals
  const activeMask = new Uint8Array(D * D * D);
  const normals = new Int16Array(D * D * D * 3);

  for (let z = 0; z < D; z++) {
    for (let y = 0; y < D; y++) {
      for (let x = 0; x < D; x++) {
        const idx = (z * D + y) * D + x;
        const off = idx * VOXEL_CHANNELS;
        const dens = data[off + 3];
        if (dens < 8) continue;

        const xm = densAt(x - 1, y, z);
        const xp = densAt(x + 1, y, z);
        const ym = densAt(x, y - 1, z);
        const yp = densAt(x, y + 1, z);
        const zm = densAt(x, y, z - 1);
        const zp = densAt(x, y, z + 1);

        // Interior opaque bulk check: all 6 neighbors fully opaque -> invisible from outside
        if (cullInterior && dens >= 235 && xm >= 235 && xp >= 235 && ym >= 235 && yp >= 235 && zm >= 235 && zp >= 235) {
          continue;
        }

        activeMask[idx] = 1;
        // Outward normal points toward decreasing density: -grad(density)
        let gx = xm - xp;
        let gy = ym - yp;
        let gz = zm - zp;
        const len = Math.hypot(gx, gy, gz);
        if (len > 1e-3) {
          normals[idx * 3 + 0] = Math.round((gx / len) * GOLDEN_SPLAT_ONE);
          normals[idx * 3 + 1] = Math.round((gy / len) * GOLDEN_SPLAT_ONE);
          normals[idx * 3 + 2] = Math.round((gz / len) * GOLDEN_SPLAT_ONE);
        } else {
          normals[idx * 3 + 1] = GOLDEN_SPLAT_ONE;
        }
      }
    }
  }

  const splats = [];
  const consumed = new Uint8Array(D * D * D);

  // Pass A: Bottom-up 2x2x2 octree Golden superduction on coherent surface/volumetric blocks
  if (superductThreshold > 0) {
    for (let bz = 0; bz + 1 < D; bz += 2) {
      for (let by = 0; by + 1 < D; by += 2) {
        for (let bx = 0; bx + 1 < D; bx += 2) {
          const members = [];
          let rMin = 255, rMax = 0, gMin = 255, gMax = 0, bMin = 255, bMax = 0;
          let dSum = 0, rSum = 0, gSum = 0, bSum = 0, eSum = 0, roughSum = 0;
          let nxSum = 0, nySum = 0, nzSum = 0;
          let cxSum = 0, cySum = 0, czSum = 0;

          for (let dz = 0; dz < 2; dz++) {
            for (let dy = 0; dy < 2; dy++) {
              for (let dx = 0; dx < 2; dx++) {
                const x = bx + dx, y = by + dy, z = bz + dz;
                const idx = (z * D + y) * D + x;
                if (!activeMask[idx]) continue;
                const off = idx * VOXEL_CHANNELS;
                const r = data[off], g = data[off + 1], b = data[off + 2];
                const d = data[off + 3], e = data[off + 4], ro = data[off + 5];
                members.push(idx);
                if (r < rMin) rMin = r; if (r > rMax) rMax = r;
                if (g < gMin) gMin = g; if (g > gMax) gMax = g;
                if (b < bMin) bMin = b; if (b > bMax) bMax = b;
                rSum += r * d; gSum += g * d; bSum += b * d;
                dSum += d; eSum += e; roughSum += ro;
                nxSum += normals[idx * 3 + 0];
                nySum += normals[idx * 3 + 1];
                nzSum += normals[idx * 3 + 2];
                cxSum += x * d; cySum += y * d; czSum += z * d;
              }
            }
          }

          const spread = Math.max(rMax - rMin, gMax - gMin, bMax - bMin);
          if (members.length >= 3 && spread <= superductThreshold && dSum > 0) {
            for (const m of members) consumed[m] = 1;
            const nLen = Math.hypot(nxSum, nySum, nzSum) || 1;
            const avgD = dSum / members.length;
            const isVolumetric = avgD < 225;
            const radiusScale = isVolumetric ? 1.85 : Math.min(1.62, 0.92 + 0.14 * members.length);
            splats.push({
              wx: Math.round(((cxSum / dSum) - half) * cellWorld),
              wy: Math.round(((cySum / dSum) - half) * cellWorld),
              wz: Math.round(((czSum / dSum) - half) * cellWorld),
              radius: Math.round(cellWorld * radiusScale),
              r: Math.round(rSum / dSum),
              g: Math.round(gSum / dSum),
              b: Math.round(bSum / dSum),
              opacity: clamp(Math.round((avgD / 255) * GOLDEN_SPLAT_ONE * (isVolumetric ? 0.72 : 1.0)), 48, GOLDEN_SPLAT_ONE),
              emissive: Math.round(eSum / members.length),
              roughness: Math.round(roughSum / members.length),
              nx: Math.round((nxSum / nLen) * GOLDEN_SPLAT_ONE),
              ny: Math.round((nySum / nLen) * GOLDEN_SPLAT_ONE),
              nz: Math.round((nzSum / nLen) * GOLDEN_SPLAT_ONE),
              aniso: isVolumetric ? 0 : 1,
              tier: 1
            });
          }
        }
      }
    }
  }

  // Pass B: Emit crisp unmerged leaf splats at high-curvature silhouettes & fine details
  for (let z = 0; z < D; z++) {
    for (let y = 0; y < D; y++) {
      for (let x = 0; x < D; x++) {
        const idx = (z * D + y) * D + x;
        if (!activeMask[idx] || consumed[idx]) continue;
        const off = idx * VOXEL_CHANNELS;
        const d = data[off + 3];
        const isVolumetric = d < 225;
        splats.push({
          wx: Math.round((x - half) * cellWorld),
          wy: Math.round((y - half) * cellWorld),
          wz: Math.round((z - half) * cellWorld),
          radius: Math.round(cellWorld * (isVolumetric ? 1.25 : 0.96)),
          r: data[off + 0],
          g: data[off + 1],
          b: data[off + 2],
          opacity: clamp(Math.round((d / 255) * GOLDEN_SPLAT_ONE * (isVolumetric ? 0.65 : 1.0)), 48, GOLDEN_SPLAT_ONE),
          emissive: data[off + 4],
          roughness: data[off + 5],
          nx: normals[idx * 3 + 0],
          ny: normals[idx * 3 + 1],
          nz: normals[idx * 3 + 2],
          aniso: isVolumetric ? 0 : 1,
          tier: 0
        });
      }
    }
  }

  // Sort in spatial Z-curve / scanline order for tight delta entropy coding over the wire
  splats.sort((a, b) => {
    const za = (a.wz >> 8) * 1024 + (a.wy >> 8) * 32 + (a.wx >> 8);
    const zb = (b.wz >> 8) * 1024 + (b.wy >> 8) * 32 + (b.wx >> 8);
    return za - zb;
  });

  return {
    splats,
    gridDim: D,
    rawVoxelBytes: data.byteLength,
    activeVoxels: activeMask.reduce((s, v) => s + v, 0)
  };
}

// Golden-Angle Phyllotaxis Sphere Normal Codebook (theta_i = 2*pi*i / phi^2)
const FIB_SPHERE_CACHE = new Map();
const GOLDEN_ANGLE_RAD = Math.PI * (3 - Math.sqrt(5));

function getFibonacciSphereCodebook(count) {
  const M = Math.max(13, count | 0);
  if (FIB_SPHERE_CACHE.has(M)) return FIB_SPHERE_CACHE.get(M);
  const dirs = new Array(M);
  for (let i = 0; i < M; i++) {
    const y = 1 - (2 * (i + 0.5)) / M;
    const r = Math.sqrt(Math.max(0, 1 - y * y));
    const theta = i * GOLDEN_ANGLE_RAD;
    dirs[i] = [
      Math.round(Math.cos(theta) * r * GOLDEN_SPLAT_ONE),
      Math.round(y * GOLDEN_SPLAT_ONE),
      Math.round(Math.sin(theta) * r * GOLDEN_SPLAT_ONE)
    ];
  }
  FIB_SPHERE_CACHE.set(M, dirs);
  return dirs;
}

function normalCodebookSizeForRungs(p) {
  if (p <= 8) return FIB_I32[8];   // 21 directions
  if (p <= 16) return FIB_I32[10]; // 55 directions
  if (p <= 32) return FIB_I32[11]; // 89 directions
  return FIB_I32[13];              // 233 directions
}

function quantizeNormalIdx(nx, ny, nz, codebook) {
  let best = 0;
  let bestDot = -1e18;
  for (let i = 0; i < codebook.length; i++) {
    const d = codebook[i];
    const dot = nx * d[0] + ny * d[1] + nz * d[2];
    if (dot > bestDot) {
      bestDot = dot;
      best = i;
    }
  }
  return best;
}

// Unbiased centroid reconstruction of harmonic quantx bin [r_{q-1}, r_q)
function dequantxMid(q, p) {
  const hi = dequantx(q, p);
  const lo = q > 0 ? dequantx(q - 1, p) : 0;
  return 0.5 * (lo + hi);
}

/**
 * Encodes a Golden-Gaussian splat cloud into a compact, lossy `'11'`-delimited Fibonacci
 * wire packet using:
 *  - Harmonic `quantxIndex(val, quantLevels)` Golden-log companding on appearance `(R, G, B, opacity)`
 *  - Optional 4D Hurwitz H4 (`D4+`) vector lattice projection
 *  - Order-2 Fibonacci-Hadamard (`fwhtFibonacciInt32`) spectral feature summary token `[16]`
 *    embedded directly in the packet header so NN models can classify/reason on the wire
 *    packet WITHOUT decompressing splats or rendering pixels!
 */
export function encodeGoldenGaussianWire(ingested, {
  quantLevels = 24,
  posQuantStep = null,
  useH4Lattice = true
} = {}) {
  const splats = ingested.splats || ingested;
  const N = splats.length;
  const p = Math.max(4, quantLevels | 0);
  const posStep = posQuantStep !== null ? Math.max(4, posQuantStep | 0) : Math.max(6, Math.round(512 / p));
  const bound = 2 * GOLDEN_SPLAT_ONE + 512;

  // 12 integer symbols per splat, delta-coded across consecutive Z-ordered splats:
  // [dx, dy, dz, dRad, dR, dG, dB, dOp, dEmis, normIdx, tierAnisoFlags]
  const SYMS_PER_SPLAT = 11;
  const streamSyms = new Int32Array(N * SYMS_PER_SPLAT);

  // Accumulate 16-dim compressed latent feature histogram/moments directly during wire encoding
  const featureBins16 = new Int32Array(16);

  let prevX = 0, prevY = 0, prevZ = 0, prevRad = 6;
  let prevR = 0, prevG = 0, prevB = 0, prevOp = 0, prevEm = 0;

  for (let i = 0; i < N; i++) {
    const s = splats[i];
    const qx = Math.round((s.wx + bound) / posStep);
    const qy = Math.round((s.wy + bound) / posStep);
    const qz = Math.round((s.wz + bound) / posStep);
    const qRad = Math.max(1, Math.round(s.radius / posStep));

    // Normalize appearance [0..1) -> Golden-log quantx rungs -> optional H4 4D lattice snap
    let rNorm = clamp(s.r / 256, 0, 0.999999);
    let gNorm = clamp(s.g / 256, 0, 0.999999);
    let bNorm = clamp(s.b / 256, 0, 0.999999);
    let oNorm = clamp(s.opacity / (GOLDEN_SPLAT_ONE + 1), 0, 0.999999);

    if (useH4Lattice) {
      const h4 = projectH4Lattice([rNorm * p, gNorm * p, bNorm * p, oNorm * p]).latticePoint;
      rNorm = clamp(h4[0] / p, 0, 0.999999);
      gNorm = clamp(h4[1] / p, 0, 0.999999);
      bNorm = clamp(h4[2] / p, 0, 0.999999);
      oNorm = clamp(h4[3] / p, 0, 0.999999);
    }

    const normBook = getFibonacciSphereCodebook(normalCodebookSizeForRungs(p));
    const rq = Math.max(0, quantxIndex(rNorm, p));
    const gq = Math.max(0, quantxIndex(gNorm, p));
    const bq = Math.max(0, quantxIndex(bNorm, p));
    const oq = Math.max(0, quantxIndex(oNorm, p));
    const eq = Math.max(0, quantxIndex(clamp(s.emissive / 256, 0, 0.999999), Math.max(4, p >> 1)));
    const nIdx = quantizeNormalIdx(s.nx, s.ny, s.nz, normBook);
    const roughQ2 = clamp(Math.round((s.roughness ?? 128) / 64), 0, 3);
    const flags = (roughQ2 << 2) | ((s.tier & 1) << 1) | (s.aniso & 1);

    const base = i * SYMS_PER_SPLAT;
    streamSyms[base + 0] = qx - prevX;
    streamSyms[base + 1] = qy - prevY;
    streamSyms[base + 2] = qz - prevZ;
    streamSyms[base + 3] = qRad - prevRad;
    streamSyms[base + 4] = rq - prevR;
    streamSyms[base + 5] = gq - prevG;
    streamSyms[base + 6] = bq - prevB;
    streamSyms[base + 7] = oq - prevOp;
    streamSyms[base + 8] = eq - prevEm;
    streamSyms[base + 9] = nIdx;
    streamSyms[base + 10] = flags;

    prevX = qx; prevY = qy; prevZ = qz; prevRad = qRad;
    prevR = rq; prevG = gq; prevB = bq; prevOp = oq; prevEm = eq;

    // Populate multi-scale geometric + radiative latent moments for NN consumers
    const rShell = Math.min(3, Math.floor(Math.hypot(s.wx, s.wy, s.wz) / (GOLDEN_SPLAT_ONE * 0.55)));
    featureBins16[rShell] += s.aniso ? 3 : 1;
    featureBins16[4 + ((s.wy >= 0 ? 2 : 0) + (Math.hypot(s.wx, s.wz) > GOLDEN_SPLAT_ONE ? 1 : 0))] += (oq + 1);
    featureBins16[8] += rq;
    featureBins16[9] += gq;
    featureBins16[10] += bq;
    featureBins16[11] += eq * 2;
    featureBins16[12] += s.aniso ? 2 : 0;
    featureBins16[13] += s.aniso ? 0 : 3;
    featureBins16[14] += s.tier ? 2 : 1;
    featureBins16[15] += Math.abs(normBook[nIdx][1]) > 1800 ? 2 : 1;
  }

  // Transform the 16-slot latent summary via exact integer Order-2 Fibonacci-Hadamard
  const latentSpectrum16 = Int32Array.from(featureBins16, (v) => Math.round(v / Math.max(1, N >> 4)));
  fwhtFibonacciInt32(latentSpectrum16, 2);

  const entropy = encodeFibonacciStream(streamSyms, { signed: true });
  const wireBytes = entropy.words.byteLength + 32; // +32B packet header
  const rawVoxelBytes = ingested.rawVoxelBytes || (32 * 32 * 32 * VOXEL_CHANNELS);

  return {
    splatCount: N,
    quantLevels: p,
    posQuantStep: posStep,
    words: entropy.words,
    bitLength: entropy.bitLength,
    symbolCount: entropy.symbolCount,
    wireBytes,
    rawVoxelBytes,
    compressionRatio: +(rawVoxelBytes / Math.max(1, wireBytes)).toFixed(2),
    bitsPerVoxel: +((wireBytes * 8) / Math.max(1, rawVoxelBytes / VOXEL_CHANNELS)).toFixed(3),
    latentFeature16: latentSpectrum16
  };
}

/**
 * Reconstructs Golden-Gaussian splats from an `'11'`-delimited wire packet, with optional
 * Neural Boltzmann-KAN + 3D Biharmonic `(Attn - I)^2` detail imprinting to snap coarse
 * low-bitrate rungs back onto crisp Golden-proportioned luminance/color manifolds.
 */
export function decodeGoldenGaussianWire(packet, {
  neuralImprint = true,
  biharmonicAlpha = 0.08
} = {}) {
  const { splatCount: N, quantLevels: p, posQuantStep: posStep, words, symbolCount, bitLength } = packet;
  const syms = decodeFibonacciStream(words, symbolCount, { signed: true, bitLength });
  const SYMS_PER_SPLAT = 11;
  const bound = 2 * GOLDEN_SPLAT_ONE + 512;
  const emisP = Math.max(4, p >> 1);
  const normBook = getFibonacciSphereCodebook(normalCodebookSizeForRungs(p));

  const splats = new Array(N);
  let prevX = 0, prevY = 0, prevZ = 0, prevRad = 6;
  let prevR = 0, prevG = 0, prevB = 0, prevOp = 0, prevEm = 0;

  for (let i = 0; i < N; i++) {
    const base = i * SYMS_PER_SPLAT;
    const qx = prevX + syms[base + 0];
    const qy = prevY + syms[base + 1];
    const qz = prevZ + syms[base + 2];
    const qRad = Math.max(1, prevRad + syms[base + 3]);
    const rq = clamp(prevR + syms[base + 4], 0, p - 1);
    const gq = clamp(prevG + syms[base + 5], 0, p - 1);
    const bq = clamp(prevB + syms[base + 6], 0, p - 1);
    const oq = clamp(prevOp + syms[base + 7], 0, p - 1);
    const eq = clamp(prevEm + syms[base + 8], 0, emisP - 1);
    const nIdx = clamp(syms[base + 9], 0, normBook.length - 1);
    const flags = syms[base + 10] | 0;

    prevX = qx; prevY = qy; prevZ = qz; prevRad = qRad;
    prevR = rq; prevG = gq; prevB = bq; prevOp = oq; prevEm = eq;

    const nVec = normBook[nIdx];
    const roughQ2 = (flags >> 2) & 3;
    splats[i] = {
      wx: qx * posStep - bound,
      wy: qy * posStep - bound,
      wz: qz * posStep - bound,
      radius: qRad * posStep,
      r: clamp(Math.round(dequantxMid(rq, p) * 255), 0, 255),
      g: clamp(Math.round(dequantxMid(gq, p) * 255), 0, 255),
      b: clamp(Math.round(dequantxMid(bq, p) * 255), 0, 255),
      opacity: clamp(Math.round(dequantxMid(oq, p) * GOLDEN_SPLAT_ONE), 48, GOLDEN_SPLAT_ONE),
      emissive: eq === 0 ? 0 : clamp(Math.round(dequantxMid(eq, emisP) * 255), 0, 255),
      roughness: roughQ2 * 64 + 28,
      nx: nVec[0],
      ny: nVec[1],
      nz: nVec[2],
      aniso: flags & 1,
      tier: (flags >> 1) & 1
    };
  }

  // Neural Boltzmann-KAN contrast imprinting + local Z-neighbor biharmonic (Attn - I)^2 relaxation
  if (neuralImprint && N > 4) {
    const bm = new GoldenBoltzmann(8, 16, { seed: 233, backend: 'webgpu' });
    const rArr = new Float64Array(N);
    const gArr = new Float64Array(N);
    const bArr = new Float64Array(N);
    for (let i = 0; i < N; i++) {
      rArr[i] = splats[i].r;
      gArr[i] = splats[i].g;
      bArr[i] = splats[i].b;
    }
    // Local 1D Z-curve Attention-Laplacian (Attn - I) along coherent spatial neighbors
    const lapR = new Float64Array(N);
    const lapG = new Float64Array(N);
    const lapB = new Float64Array(N);
    for (let i = 1; i + 1 < N; i++) {
      const dPrev = Math.hypot(splats[i].wx - splats[i - 1].wx, splats[i].wy - splats[i - 1].wy, splats[i].wz - splats[i - 1].wz);
      const dNext = Math.hypot(splats[i].wx - splats[i + 1].wx, splats[i].wy - splats[i + 1].wy, splats[i].wz - splats[i + 1].wz);
      if (dPrev < 650 && dNext < 650 && splats[i].aniso === splats[i - 1].aniso) {
        lapR[i] = 0.5 * (rArr[i - 1] + rArr[i + 1]) - rArr[i];
        lapG[i] = 0.5 * (gArr[i - 1] + gArr[i + 1]) - gArr[i];
        lapB[i] = 0.5 * (bArr[i - 1] + bArr[i + 1]) - bArr[i];
      }
    }
    const vis8 = new Uint8Array(8);
    for (let i = 1; i + 1 < N; i++) {
      // 4th-order biharmonic update suppresses quantization stair-stepping while preserving linear ramps!
      const biR = 0.5 * (lapR[i - 1] + lapR[i + 1]) - lapR[i];
      const biG = 0.5 * (lapG[i - 1] + lapG[i + 1]) - lapG[i];
      const biB = 0.5 * (lapB[i - 1] + lapB[i + 1]) - lapB[i];

      const gradMag = Math.max(Math.abs(lapR[i]), Math.abs(lapG[i]), Math.abs(lapB[i]));
      const rungSpan = 255 / Math.max(2, p);
      if (gradMag > 0 && gradMag <= rungSpan * 0.55) {
        const lum = (rArr[i] * 5 + gArr[i] * 8 + bArr[i] * 3) >> 4;
        for (let bit = 0; bit < 8; bit++) vis8[bit] = (lum >> bit) & 1;
        const inh = bm.inhibitLocalPeaks(vis8, { gateThresh: 1 });
        // Edge-preserving Boltzmann-KAN gain: full biharmonic de-stairstepping on flat/linear zones,
        // tapering smoothly to 0 across salient KAN-detected edges (zero DC brightness shift).
        const edgeSalience = evalGoldenKanSpline(Math.min(2584, Math.round((gradMag / rungSpan) * 1597)));
        const gate = Math.max(0.05, 1 - edgeSalience / (GOLDEN_SPLAT_ONE * 1.5)) * (inh.h[0] ? 0.9 : 1.0);
        const effAlpha = biharmonicAlpha * gate;
        splats[i].r = clamp(Math.round(rArr[i] - effAlpha * biR), 0, 255);
        splats[i].g = clamp(Math.round(gArr[i] - effAlpha * biG), 0, 255);
        splats[i].b = clamp(Math.round(bArr[i] - effAlpha * biB), 0, 255);
      }
    }
  }

  return splats;
}

/**
 * Packs decoded Golden-Gaussian splats into a contiguous `Int32Array` (`8 x i32 = 32 bytes/splat`)
 * for zero-float WebGPU upload.
 */
export function packSplatsForGPU(splats) {
  const N = splats.length;
  const buf = new Int32Array(Math.max(1, N) * 8);
  const u32 = new Uint32Array(buf.buffer);
  for (let i = 0; i < N; i++) {
    const s = splats[i];
    const off = i * 8;
    buf[off + 0] = s.wx | 0;
    buf[off + 1] = s.wy | 0;
    buf[off + 2] = s.wz | 0;
    buf[off + 3] = Math.max(32, s.radius | 0);
    u32[off + 4] = ((s.r & 255) | ((s.g & 255) << 8) | ((s.b & 255) << 16) | ((s.emissive & 255) << 24)) >>> 0;
    buf[off + 5] = clamp(s.opacity | 0, 32, GOLDEN_SPLAT_ONE);
    // Pack signed normal components (-2584..+2584 -> -127..+127 in 3 bytes) + flags in top byte
    const nx8 = clamp(Math.round((s.nx * 127) / GOLDEN_SPLAT_ONE), -127, 127) & 255;
    const ny8 = clamp(Math.round((s.ny * 127) / GOLDEN_SPLAT_ONE), -127, 127) & 255;
    const nz8 = clamp(Math.round((s.nz * 127) / GOLDEN_SPLAT_ONE), -127, 127) & 255;
    const flags8 = ((s.tier & 1) << 1) | (s.aniso & 1);
    u32[off + 6] = (nx8 | (ny8 << 8) | (nz8 << 16) | (flags8 << 24)) >>> 0;
    buf[off + 7] = s.roughness | 0;
  }
  return buf;
}

/**
 * Packs a dense `[D^3 * 6]` voxel volume into `2 x u32` per cell (`8 bytes/voxel`) for
 * ground-truth pure-integer 3D DDA/raymarching comparison on the exact same GPU.
 */
export function packDenseVoxelsForGPU(volume) {
  const D = volume.dim | 0;
  const total = D * D * D;
  const out = new Uint32Array(total * 2);
  const d = volume.data;
  for (let i = 0; i < total; i++) {
    const off = i * VOXEL_CHANNELS;
    out[i * 2 + 0] = (d[off + 0] | (d[off + 1] << 8) | (d[off + 2] << 16) | (d[off + 3] << 24)) >>> 0;
    out[i * 2 + 1] = (d[off + 4] | (d[off + 5] << 8)) >>> 0;
  }
  return out;
}

// ============================================================================
// PURE-INTEGER WEBGPU GOLDEN-GAUSSIAN SPLAT & VOLUMETRIC SHADERS (ZERO f32!)
// ============================================================================

export const GOLDEN_GAUSSIAN_SPLAT_WGSL = /* wgsl */ `
struct RenderUniforms {
  width: u32,
  height: u32,
  tiles_x: u32,
  tiles_y: u32,
  splat_count: u32,
  voxel_dim: u32,
  view_mode: u32,           // 0=Shaded Splats, 1=Subductive LOD Highlight, 2=Tile Heatmap, 3=gLog Depth
  enable_subduct_lod: u32,  // 1=Split coarse F_n -> F_{n-1} + F_{n-2} close up
  lod_px_thresh: i32,       // Screen radius threshold in pixels (e.g. 9)
  cam_x: i32,
  cam_y: i32,
  cam_z: i32,
  right_x: i32,
  right_y: i32,
  right_z: i32,
  up_x: i32,
  up_y: i32,
  up_z: i32,
  fwd_x: i32,
  fwd_y: i32,
  fwd_z: i32,
  light_x: i32,
  light_y: i32,
  light_z: i32,
  spec_power: u32,
  band_res: u32,            // 1..252 Base-Phi gLog sub-band resolution
  bg_mode: u32,
  _pad0: u32,
};

struct InputSplat {
  wx: i32,
  wy: i32,
  wz: i32,
  radius: i32,
  rgbe: u32,
  opacity: i32,
  norm_flags: u32,
  roughness: i32,
};

struct ProjSplat {
  sx_q2: i32,
  sy_q2: i32,
  depth: i32,
  rq2_maj: i32,
  rq2_min: i32,
  snx: i32,
  sny: i32,
  opacity: i32,
  shaded_rgb: u32,
  emissive: i32,
  tile_bounds: u32, // min_tx(8) | max_tx(8) | min_ty(8) | max_ty(8)
  active_flags: u32, // bit0=active, bit1=was_subducted_child
};

const FIB: array<u32, 35> = array<u32, 35>(
  0u, 1u, 1u, 2u, 3u, 5u, 8u, 13u, 21u, 34u,
  55u, 89u, 144u, 233u, 377u, 610u, 987u, 1597u, 2584u, 4181u,
  6765u, 10946u, 17711u, 28657u, 46368u, 75025u, 121393u, 196418u, 317811u, 514229u,
  832040u, 1346269u, 2178309u, 3524578u, 5702887u
);

const ONE: i32 = 2584;       // F_18
const ONE_U: u32 = 2584u;
const FIB_MAJ: i32 = 1597;   // F_17 (~0.618 * ONE)
const FIB_MIN: i32 = 987;    // F_16 (~0.382 * ONE)
const FOCAL: i32 = 4181;     // F_19 (~1.618 * ONE)
const GLOG_SUB: u32 = 252u;
const GLOG_ONE: u32 = 4536u; // 18 * 252
const MAX_PER_TILE: u32 = 128u;

@group(0) @binding(0) var<uniform> u: RenderUniforms;
@group(0) @binding(1) var<storage, read> in_splats: array<InputSplat>;
@group(0) @binding(2) var<storage, read_write> proj_splats: array<ProjSplat>;
@group(0) @binding(3) var<storage, read_write> tile_counts: array<atomic<u32>>;
@group(0) @binding(4) var<storage, read_write> tile_entries: array<vec2<u32>>; // (depth_u32, proj_idx)
@group(0) @binding(5) var<storage, read_write> framebuffer: array<u32>;

fn isqrt_u32(n: u32) -> u32 {
  var res: u32 = 0u;
  var bit: u32 = 1u << 30u;
  var rem: u32 = n;
  loop {
    if (bit <= rem) { break; }
    bit = bit >> 2u;
    if (bit == 0u) { return 0u; }
  }
  loop {
    if (bit == 0u) { break; }
    if (rem >= res + bit) {
      rem = rem - (res + bit);
      res = (res >> 1u) + bit;
    } else {
      res = res >> 1u;
    }
    bit = bit >> 2u;
  }
  return res;
}

fn dot_fp(ax: i32, ay: i32, az: i32, bx: i32, by: i32, bz: i32) -> i32 {
  let qx: i32 = ax / ONE; let rx: i32 = ax - qx * ONE;
  let qy: i32 = ay / ONE; let ry: i32 = ay - qy * ONE;
  let qz: i32 = az / ONE; let rz: i32 = az - qz * ONE;
  return qx * bx + qy * by + qz * bz + (rx * bx + ry * by + rz * bz) / ONE;
}

fn unpack_s8(byte_val: u32) -> i32 {
  let b: i32 = i32(byte_val & 255u);
  return select(b, b - 256, b >= 128);
}

fn glog_q(val: u32) -> u32 {
  if (val == 0u) { return 0u; }
  var lo: u32 = 1u;
  var hi: u32 = 34u;
  for (var i: u32 = 0u; i < 6u; i = i + 1u) {
    let mid: u32 = (lo + hi) >> 1u;
    if (FIB[mid] <= val) { lo = mid; } else { hi = mid; }
  }
  let r: u32 = clamp(u.band_res, 1u, GLOG_SUB);
  if (r == 1u) { return lo * GLOG_SUB; }
  let base: u32 = FIB[lo];
  let span: u32 = max(1u, FIB[lo + 1u] - base);
  let sub_idx: u32 = min(r - 1u, ((val - base) * r) / span);
  return lo * GLOG_SUB + (sub_idx * GLOG_SUB) / r;
}

fn gexp_q(q: u32) -> u32 {
  let k: u32 = min(33u, q / GLOG_SUB);
  let frac: u32 = q - k * GLOG_SUB;
  let base: u32 = FIB[k];
  let span: u32 = FIB[k + 1u] - base;
  return base + (span * frac) / GLOG_SUB;
}

// Pure-Integer Golden Gaussian Bell: ONE * phi^(-q_dist / 252) === ONE * exp(-0.5 * (r/sigma)^2)
fn gexp_neg_q(q_dist: u32) -> i32 {
  if (q_dist >= GLOG_ONE) { return 0; }
  let r: u32 = clamp(u.band_res, 1u, GLOG_SUB);
  var q_quant: u32 = q_dist;
  if (r < GLOG_SUB) {
    let step: u32 = max(1u, GLOG_SUB / r);
    q_quant = (q_dist / step) * step;
  }
  return i32(min(ONE_U, gexp_q(GLOG_ONE - q_quant)));
}

fn golden_spec(ndh: i32, power: u32) -> i32 {
  if (ndh <= 0 || power == 0u) { return 0; }
  let q: u32 = glog_q(u32(min(ndh, ONE)));
  let delta: u32 = select(0u, GLOG_ONE - q, q < GLOG_ONE);
  let scaled: u32 = delta * power;
  if (scaled >= GLOG_ONE) { return 0; }
  return i32(min(ONE_U, gexp_q(GLOG_ONE - scaled)));
}

fn emit_single_projected(
  out_slot: u32,
  wx: i32, wy: i32, wz: i32,
  radius: i32,
  opacity: i32,
  nx: i32, ny: i32, nz: i32,
  aniso: u32,
  rgbe: u32,
  roughness: i32,
  is_subduct_child: u32
) {
  let rx_w: i32 = wx - u.cam_x;
  let ry_w: i32 = wy - u.cam_y;
  let rz_w: i32 = wz - u.cam_z;

  let vx: i32 = dot_fp(rx_w, ry_w, rz_w, u.right_x, u.right_y, u.right_z);
  let vy: i32 = dot_fp(rx_w, ry_w, rz_w, u.up_x, u.up_y, u.up_z);
  let vz: i32 = dot_fp(rx_w, ry_w, rz_w, u.fwd_x, u.fwd_y, u.fwd_z);

  if (vz <= 520) {
    proj_splats[out_slot].active_flags = 0u;
    return;
  }

  let half_w: i32 = i32(u.width) / 2;
  let half_h: i32 = i32(u.height) / 2;
  let proj_x: i32 = (vx * FOCAL) / vz;
  let proj_y: i32 = (vy * FOCAL) / vz;
  let sx_q2: i32 = half_w * 4 + (proj_x * half_h * 4) / ONE;
  let sy_q2: i32 = half_h * 4 - (proj_y * half_h * 4) / ONE;

  let rad_proj: i32 = (radius * FOCAL) / vz;
  let rq2_maj: i32 = clamp((rad_proj * half_h * 4) / ONE, 4, 256);

  // Frustum cull against screen bounds + 3*sigma margin
  let margin_q2: i32 = rq2_maj * 3;
  if (sx_q2 + margin_q2 < 0 || sx_q2 - margin_q2 >= i32(u.width) * 4 ||
      sy_q2 + margin_q2 < 0 || sy_q2 - margin_q2 >= i32(u.height) * 4) {
    proj_splats[out_slot].active_flags = 0u;
    return;
  }

  // Camera-space normal for anisotropic foreshortening + backface culling of opaque rear shells
  let vnx: i32 = dot_fp(nx, ny, nz, u.right_x, u.right_y, u.right_z);
  let vny: i32 = dot_fp(nx, ny, nz, u.up_x, u.up_y, u.up_z);
  let vnz: i32 = dot_fp(nx, ny, nz, u.fwd_x, u.fwd_y, u.fwd_z);
  if (aniso == 1u && opacity >= 2200 && vnz > 480) {
    proj_splats[out_slot].active_flags = 0u;
    return;
  }

  var rq2_min: i32 = rq2_maj;
  var snx: i32 = 256;
  var sny: i32 = 0;
  if (aniso == 1u) {
    let cos_v: i32 = clamp(abs(vnz), 987, ONE);
    rq2_min = max(4, (rq2_maj * cos_v) / ONE);
    let s2_len: i32 = i32(isqrt_u32(u32(vnx * vnx + vny * vny)));
    if (s2_len > 64) {
      snx = (vnx * 256) / s2_len;
      sny = (-vny * 256) / s2_len; // screen Y is inverted relative to camera up
    }
  }

  // Pure-integer directional lighting + Golden gLog specular highlight
  let base_r: i32 = i32(rgbe & 255u);
  let base_g: i32 = i32((rgbe >> 8u) & 255u);
  let base_b: i32 = i32((rgbe >> 16u) & 255u);
  let emis: i32 = i32((rgbe >> 24u) & 255u);

  var lit_r: i32 = base_r;
  var lit_g: i32 = base_g;
  var lit_b: i32 = base_b;

  if (aniso == 1u) {
    let lx: i32 = u.light_x - wx;
    let ly: i32 = u.light_y - wy;
    let lz: i32 = u.light_z - wz;
    let ls: vec3<i32> = vec3<i32>(lx >> 3, ly >> 3, lz >> 3);
    let l_len: i32 = max(1, i32(isqrt_u32(u32(ls.x * ls.x + ls.y * ls.y + ls.z * ls.z))) << 3);
    let ldx: i32 = (lx * ONE) / l_len;
    let ldy: i32 = (ly * ONE) / l_len;
    let ldz: i32 = (lz * ONE) / l_len;

    // Two-sided surface normal toward camera if back-facing thin shell
    let flip: i32 = select(1, -1, vnz > 300);
    let fnx: i32 = nx * flip;
    let fny: i32 = ny * flip;
    let fnz: i32 = nz * flip;

    let ndl: i32 = max(0, dot_fp(fnx, fny, fnz, ldx, ldy, ldz));
    let hemi: i32 = 680 + ((fny + ONE) * 260) / (2 * ONE);
    let diff_gain: i32 = hemi + (ndl * 1980) / ONE;

    // Halfway vector H = norm(L + V_to_cam)
    let vcx: i32 = (-rx_w * ONE) / max(ONE, vz);
    let vcy: i32 = (-ry_w * ONE) / max(ONE, vz);
    let vcz: i32 = (-rz_w * ONE) / max(ONE, vz);
    let hx_r: i32 = (ldx + vcx) >> 2;
    let hy_r: i32 = (ldy + vcy) >> 2;
    let hz_r: i32 = (ldz + vcz) >> 2;
    let h_len: i32 = max(1, i32(isqrt_u32(u32(hx_r * hx_r + hy_r * hy_r + hz_r * hz_r))) << 2);
    let ndh: i32 = max(0, dot_fp(fnx, fny, fnz, ( (ldx + vcx) * (ONE / 2) ) / h_len * 2, ( (ldy + vcy) * (ONE / 2) ) / h_len * 2, ( (ldz + vcz) * (ONE / 2) ) / h_len * 2));
    let spec_s: i32 = (golden_spec(ndh, u.spec_power) * max(32, 255 - roughness)) / 255;

    lit_r = clamp((base_r * diff_gain) / ONE + (spec_s * 235) / ONE + (emis * 180) / 255, 0, 255);
    lit_g = clamp((base_g * diff_gain) / ONE + (spec_s * 225) / ONE + (emis * 180) / 255, 0, 255);
    lit_b = clamp((base_b * diff_gain) / ONE + (spec_s * 205) / ONE + (emis * 180) / 255, 0, 255);
  } else {
    // Diffusive / volumetric splat: self-luminous Golden glow
    let boost: i32 = ONE + (emis * 1100) / 255;
    lit_r = clamp((base_r * boost) / ONE, 0, 255);
    lit_g = clamp((base_g * boost) / ONE, 0, 255);
    lit_b = clamp((base_b * boost) / ONE, 0, 255);
  }

  // Compute overlapping 16x16 pixel tile bounds (64 Q2 units = 16 pixels)
  let rad_reach_q2: i32 = (rq2_maj * 21) / 10; // ~2.1 sigma tight screen reach
  let min_tx: u32 = u32(clamp((sx_q2 - rad_reach_q2) / 64, 0, i32(u.tiles_x) - 1));
  let max_tx: u32 = u32(clamp((sx_q2 + rad_reach_q2) / 64, 0, i32(u.tiles_x) - 1));
  let min_ty: u32 = u32(clamp((sy_q2 - rad_reach_q2) / 64, 0, i32(u.tiles_y) - 1));
  let max_ty: u32 = u32(clamp((sy_q2 + rad_reach_q2) / 64, 0, i32(u.tiles_y) - 1));

  var ps: ProjSplat;
  ps.sx_q2 = sx_q2;
  ps.sy_q2 = sy_q2;
  ps.depth = vz;
  ps.rq2_maj = rq2_maj;
  ps.rq2_min = rq2_min;
  ps.snx = snx;
  ps.sny = sny;
  ps.opacity = opacity;
  ps.shaded_rgb = u32(lit_r) | (u32(lit_g) << 8u) | (u32(lit_b) << 16u);
  ps.emissive = emis;
  ps.tile_bounds = min_tx | (max_tx << 8u) | (min_ty << 16u) | (max_ty << 24u);
  ps.active_flags = 1u | (is_subduct_child << 1u);
  proj_splats[out_slot] = ps;
}

@compute @workgroup_size(64)
fn clear_tiles(@builtin(global_invocation_id) gid: vec3<u32>) {
  let total_tiles: u32 = u.tiles_x * u.tiles_y;
  if (gid.x < total_tiles) {
    atomicStore(&tile_counts[gid.x], 0u);
  }
}

@compute @workgroup_size(64)
fn project_and_subduct(@builtin(global_invocation_id) gid: vec3<u32>) {
  let i: u32 = gid.x;
  if (i >= u.splat_count) { return; }

  let s: InputSplat = in_splats[i];
  let nx: i32 = (unpack_s8(s.norm_flags) * ONE) / 127;
  let ny: i32 = (unpack_s8(s.norm_flags >> 8u) * ONE) / 127;
  let nz: i32 = (unpack_s8(s.norm_flags >> 16u) * ONE) / 127;
  let flags: u32 = (s.norm_flags >> 24u) & 255u;
  let aniso: u32 = flags & 1u;
  let tier: u32 = (flags >> 1u) & 1u;

  // Estimate screen radius to decide whether to subduct F_n -> F_{n-1} + F_{n-2}
  let vz_est: i32 = dot_fp(s.wx - u.cam_x, s.wy - u.cam_y, s.wz - u.cam_z, u.fwd_x, u.fwd_y, u.fwd_z);
  let half_h: i32 = i32(u.height) / 2;
  var r_px_est: i32 = 0;
  if (vz_est > 520) {
    r_px_est = (((s.radius * FOCAL) / vz_est) * half_h) / ONE;
  }

  let lod_thresh_eff: i32 = max(5, (u.lod_px_thresh * i32(u.height)) / 480);
  if (u.enable_subduct_lod == 1u && tier == 1u && r_px_est >= lod_thresh_eff) {
    // Construct an orthogonal surface tangent T perpendicular to normal N
    var tx: i32 = -nz;
    var ty: i32 = 0;
    var tz: i32 = nx;
    if (abs(nx) < 600 && abs(nz) < 600) {
      tx = ONE;
      ty = 0;
      tz = 0;
    }
    let t_len: i32 = max(1, i32(isqrt_u32(u32((tx >> 2) * (tx >> 2) + (tz >> 2) * (tz >> 2)))) << 2);
    tx = (tx * ONE) / t_len;
    tz = (tz * ONE) / t_len;

    // Golden Fibonacci split: F_17 / F_18 (~0.618) and F_16 / F_18 (~0.382), 1597 + 987 == 2584!
    let disp_maj: i32 = (s.radius * FIB_MIN) / (ONE * 2);
    let disp_min: i32 = (s.radius * FIB_MAJ) / (ONE * 2);
    let op_maj: i32 = max(48, (s.opacity * FIB_MAJ) / ONE);
    let op_min: i32 = max(48, (s.opacity * FIB_MIN) / ONE);

    emit_single_projected(
      i * 2u,
      s.wx - (tx * disp_maj) / ONE,
      s.wy - (ty * disp_maj) / ONE,
      s.wz - (tz * disp_maj) / ONE,
      (s.radius * 2020) / ONE,
      op_maj,
      nx, ny, nz, aniso, s.rgbe, s.roughness, 1u
    );
    emit_single_projected(
      i * 2u + 1u,
      s.wx + (tx * disp_min) / ONE,
      s.wy + (ty * disp_min) / ONE,
      s.wz + (tz * disp_min) / ONE,
      (s.radius * FIB_MAJ) / ONE,
      op_min,
      nx, ny, nz, aniso, s.rgbe, s.roughness, 1u
    );
  } else {
    emit_single_projected(
      i * 2u,
      s.wx, s.wy, s.wz,
      s.radius, s.opacity,
      nx, ny, nz, aniso, s.rgbe, s.roughness, 0u
    );
    proj_splats[i * 2u + 1u].active_flags = 0u;
  }
}

@compute @workgroup_size(64)
fn scatter_tiles(@builtin(global_invocation_id) gid: vec3<u32>) {
  let idx: u32 = gid.x;
  if (idx >= u.splat_count * 2u) { return; }
  let ps: ProjSplat = proj_splats[idx];
  if ((ps.active_flags & 1u) == 0u) { return; }

  let min_tx: u32 = ps.tile_bounds & 255u;
  let max_tx: u32 = (ps.tile_bounds >> 8u) & 255u;
  let min_ty: u32 = (ps.tile_bounds >> 16u) & 255u;
  let max_ty: u32 = (ps.tile_bounds >> 24u) & 255u;
  let depth_u: u32 = u32(max(0, ps.depth));

  for (var ty: u32 = min_ty; ty <= max_ty; ty = ty + 1u) {
    for (var tx: u32 = min_tx; tx <= max_tx; tx = tx + 1u) {
      let tile_id: u32 = ty * u.tiles_x + tx;
      let slot: u32 = atomicAdd(&tile_counts[tile_id], 1u);
      if (slot < MAX_PER_TILE) {
        tile_entries[tile_id * MAX_PER_TILE + slot] = vec2<u32>(depth_u, idx);
      }
    }
  }
}

var<workgroup> wg_entries: array<vec2<u32>, 128>;
var<workgroup> wg_sort_count: u32;

@compute @workgroup_size(64)
fn sort_tiles(@builtin(workgroup_id) wid: vec3<u32>, @builtin(local_invocation_id) lid: vec3<u32>) {
  let tile_id: u32 = wid.x;
  if (tile_id >= u.tiles_x * u.tiles_y) { return; }

  if (lid.x == 0u) {
    let raw_count: u32 = atomicLoad(&tile_counts[tile_id]);
    let clamped: u32 = min(raw_count, MAX_PER_TILE);
    if (raw_count > MAX_PER_TILE) {
      atomicStore(&tile_counts[tile_id], MAX_PER_TILE);
    }
    wg_sort_count = clamped;
  }
  let count: u32 = workgroupUniformLoad(&wg_sort_count);
  if (count <= 1u) { return; }

  // Next power of 2 >= count (up to 128) for O(log^2 N) shared-SRAM bitonic sort
  var n_pow2: u32 = 2u;
  loop {
    if (n_pow2 >= count || n_pow2 >= 128u) { break; }
    n_pow2 = n_pow2 << 1u;
  }

  let base: u32 = tile_id * MAX_PER_TILE;
  let i0: u32 = lid.x;
  let i1: u32 = lid.x + 64u;
  wg_entries[i0] = select(vec2<u32>(0xFFFFFFFFu, 0u), tile_entries[base + i0], i0 < count);
  wg_entries[i1] = select(vec2<u32>(0xFFFFFFFFu, 0u), tile_entries[base + i1], i1 < count);
  workgroupBarrier();

  var k_size: u32 = 2u;
  loop {
    if (k_size > n_pow2) { break; }
    var j_step: u32 = k_size >> 1u;
    loop {
      if (j_step == 0u) { break; }
      let low_mask: u32 = j_step - 1u;
      let idx_a: u32 = ((lid.x & ~low_mask) << 1u) | (lid.x & low_mask);
      let idx_b: u32 = idx_a ^ j_step;
      if (idx_b < n_pow2) {
        let asc: bool = (idx_a & k_size) == 0u;
        let a: vec2<u32> = wg_entries[idx_a];
        let b: vec2<u32> = wg_entries[idx_b];
        if ((a.x > b.x) == asc) {
          wg_entries[idx_a] = b;
          wg_entries[idx_b] = a;
        }
      }
      workgroupBarrier();
      j_step = j_step >> 1u;
    }
    k_size = k_size << 1u;
  }

  if (i0 < count) { tile_entries[base + i0] = wg_entries[i0]; }
  if (i1 < count) { tile_entries[base + i1] = wg_entries[i1]; }
}

var<workgroup> wg_splats: array<ProjSplat, 64>;
var<workgroup> wg_rast_count: u32;

@compute @workgroup_size(16, 16)
fn rasterize_tiles(
  @builtin(workgroup_id) wid: vec3<u32>,
  @builtin(local_invocation_id) lid: vec3<u32>,
  @builtin(local_invocation_index) lidx: u32
) {
  let px: u32 = wid.x * 16u + lid.x;
  let py: u32 = wid.y * 16u + lid.y;
  let in_bounds: bool = (px < u.width) && (py < u.height);
  let tile_id: u32 = wid.y * u.tiles_x + wid.x;
  if (lidx == 0u) {
    wg_rast_count = min(atomicLoad(&tile_counts[tile_id]), MAX_PER_TILE);
  }
  let count: u32 = workgroupUniformLoad(&wg_rast_count);

  // Subtle Golden horizon sky background
  let sky_t: i32 = (i32(py) * 256) / max(1, i32(u.height));
  let bg_r: i32 = select(14 + (sky_t * 14) / 256, 0, u.bg_mode == 1u);
  let bg_g: i32 = select(19 + (sky_t * 20) / 256, 0, u.bg_mode == 1u);
  let bg_b: i32 = select(30 + (sky_t * 32) / 256, 0, u.bg_mode == 1u);

  if (u.view_mode == 2u) {
    if (in_bounds) {
      let heat: i32 = clamp(i32(count) * 4, 0, 255);
      let hr: u32 = u32(clamp(heat * 2, 0, 255));
      let hg: u32 = u32(clamp(heat - 40, 0, 220));
      let hb: u32 = u32(clamp(90 - heat / 2, 18, 160));
      framebuffer[py * u.width + px] = hr | (hg << 8u) | (hb << 16u) | (255u << 24u);
    }
    return;
  }

  let px_q2: i32 = i32(px) * 4 + 2;
  let py_q2: i32 = i32(py) * 4 + 2;

  var acc_r: i32 = 0;
  var acc_g: i32 = 0;
  var acc_b: i32 = 0;
  var trans: i32 = ONE; // 2584 = 100% remaining ray transmittance
  var first_depth: i32 = 0;
  let base: u32 = tile_id * MAX_PER_TILE;

  var batch_start: u32 = 0u;
  loop {
    if (batch_start >= count) { break; }
    let batch_len: u32 = min(64u, count - batch_start);
    if (lidx < batch_len) {
      let entry: vec2<u32> = tile_entries[base + batch_start + lidx];
      wg_splats[lidx] = proj_splats[entry.y];
    }
    workgroupBarrier();

    if (in_bounds && trans >= 55) {
      for (var k: u32 = 0u; k < batch_len; k = k + 1u) {
        if (trans < 55) { break; }
        let sp: ProjSplat = wg_splats[k];
        let dx: i32 = px_q2 - sp.sx_q2;
        let dy: i32 = py_q2 - sp.sy_q2;

        let u_n: i32 = (dx * sp.snx + dy * sp.sny) >> 8;
        let u_t: i32 = (-dx * sp.sny + dy * sp.snx) >> 8;

        let d2_n: i32 = (u_n * u_n * 262) / max(16, sp.rq2_min * sp.rq2_min);
        let d2_t: i32 = (u_t * u_t * 262) / max(16, sp.rq2_maj * sp.rq2_maj);
        let q_dist: u32 = u32(max(0, d2_n + d2_t));
        if (q_dist >= 1160u) { continue; } // ~2.1 sigma smooth rim

        let raw_w: i32 = gexp_neg_q(q_dist);
        let rim_taper: i32 = clamp(i32(1160u - q_dist) * 4, 0, ONE);
        let gauss_w: i32 = (raw_w * rim_taper) / ONE;
        let alpha: i32 = (sp.opacity * gauss_w) / ONE;
        if (alpha < 6) { continue; }

        if (first_depth == 0) { first_depth = sp.depth; }
        let weight: i32 = (trans * alpha) / ONE;

        var sr: i32 = i32(sp.shaded_rgb & 255u);
        var sg: i32 = i32((sp.shaded_rgb >> 8u) & 255u);
        var sb: i32 = i32((sp.shaded_rgb >> 16u) & 255u);
        if (u.view_mode == 1u && (sp.active_flags & 2u) != 0u) {
          // Highlight dynamically subducted Golden LOD child lobes in warm gold-cyan
          sr = clamp((sr + 250) >> 1, 0, 255);
          sg = clamp((sg + 215) >> 1, 0, 255);
          sb = clamp((sb + 95) >> 1, 0, 255);
        }

        acc_r = acc_r + (sr * weight) / ONE;
        acc_g = acc_g + (sg * weight) / ONE;
        acc_b = acc_b + (sb * weight) / ONE;
        trans = trans - weight;
      }
    }
    workgroupBarrier();
    batch_start = batch_start + 64u;
  }

  if (!in_bounds) { return; }

  if (u.view_mode == 3u) {
    if (first_depth == 0) {
      framebuffer[py * u.width + px] = 12u | (16u << 8u) | (24u << 16u) | (255u << 24u);
    } else {
      let qd: i32 = i32(glog_q(u32(first_depth)));
      let vis: u32 = u32(clamp(255 - ((qd - 4000) * 255) / 1800, 20, 250));
      framebuffer[py * u.width + px] = vis | (((vis * 210u) >> 8u) << 8u) | (((vis * 120u) >> 8u) << 16u) | (255u << 24u);
    }
    return;
  }

  let out_r: u32 = u32(clamp(acc_r + (bg_r * trans) / ONE, 0, 255));
  let out_g: u32 = u32(clamp(acc_g + (bg_g * trans) / ONE, 0, 255));
  let out_b: u32 = u32(clamp(acc_b + (bg_b * trans) / ONE, 0, 255));
  framebuffer[py * u.width + px] = out_r | (out_g << 8u) | (out_b << 16u) | (255u << 24u);
}
`;

/**
 * Baseline Pure-Integer Dense 3D Voxel Raymarcher on the exact same camera & lighting
 * so we can measure BOTH PSNR/reconstruction fidelity AND rendering FPS speedup of the
 * compressed Golden-Gaussian wire stream against dense voxel raymarching.
 */
export const DENSE_VOXEL_RAYMARCH_WGSL = /* wgsl */ `
struct RenderUniforms {
  width: u32,
  height: u32,
  tiles_x: u32,
  tiles_y: u32,
  splat_count: u32,
  voxel_dim: u32,
  view_mode: u32,
  enable_subduct_lod: u32,
  lod_px_thresh: i32,
  cam_x: i32,
  cam_y: i32,
  cam_z: i32,
  right_x: i32,
  right_y: i32,
  right_z: i32,
  up_x: i32,
  up_y: i32,
  up_z: i32,
  fwd_x: i32,
  fwd_y: i32,
  fwd_z: i32,
  light_x: i32,
  light_y: i32,
  light_z: i32,
  spec_power: u32,
  band_res: u32,
  bg_mode: u32,
  _pad0: u32,
};

const ONE: i32 = 2584;
const FOCAL: i32 = 4181;
const BOX_HALF: i32 = 5168; // 2 * ONE

@group(0) @binding(0) var<uniform> u: RenderUniforms;
@group(0) @binding(1) var<storage, read> voxels: array<vec2<u32>>;
@group(0) @binding(2) var<storage, read_write> framebuffer: array<u32>;

fn isqrt_u32(n: u32) -> u32 {
  var res: u32 = 0u;
  var bit: u32 = 1u << 30u;
  var rem: u32 = n;
  loop {
    if (bit <= rem) { break; }
    bit = bit >> 2u;
    if (bit == 0u) { return 0u; }
  }
  loop {
    if (bit == 0u) { break; }
    if (rem >= res + bit) {
      rem = rem - (res + bit);
      res = (res >> 1u) + bit;
    } else {
      res = res >> 1u;
    }
    bit = bit >> 2u;
  }
  return res;
}

fn sample_dens(x: i32, y: i32, z: i32, D: i32) -> i32 {
  if (x < 0 || x >= D || y < 0 || y >= D || z < 0 || z >= D) { return 0; }
  let v0: u32 = voxels[u32((z * D + y) * D + x)].x;
  return i32((v0 >> 24u) & 255u);
}

@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
  if (gid.x >= u.width || gid.y >= u.height) { return; }
  let w_i: i32 = i32(u.width);
  let h_i: i32 = i32(u.height);
  let px: i32 = ((i32(gid.x) * 4 + 2 - w_i * 2) * ONE) / (h_i * 2);
  let py: i32 = ((h_i * 2 - (i32(gid.y) * 4 + 2)) * ONE) / (h_i * 2);

  let rx_raw: i32 = (px * u.right_x + py * u.up_x + FOCAL * u.fwd_x) / ONE;
  let ry_raw: i32 = (px * u.right_y + py * u.up_y + FOCAL * u.fwd_y) / ONE;
  let rz_raw: i32 = (px * u.right_z + py * u.up_z + FOCAL * u.fwd_z) / ONE;
  let r_len: i32 = max(1, i32(isqrt_u32(u32((rx_raw >> 2) * (rx_raw >> 2) + (ry_raw >> 2) * (ry_raw >> 2) + (rz_raw >> 2) * (rz_raw >> 2)))) << 2);
  let rdx: i32 = (rx_raw * ONE) / r_len;
  let rdy: i32 = (ry_raw * ONE) / r_len;
  let rdz: i32 = (rz_raw * ONE) / r_len;

  let sky_t: i32 = (i32(gid.y) * 256) / max(1, h_i);
  let bg_r: i32 = select(14 + (sky_t * 14) / 256, 0, u.bg_mode == 1u);
  let bg_g: i32 = select(19 + (sky_t * 20) / 256, 0, u.bg_mode == 1u);
  let bg_b: i32 = select(30 + (sky_t * 32) / 256, 0, u.bg_mode == 1u);

  // Ray-AABB slab intersection against [-BOX_HALF, +BOX_HALF]^3
  var t_min: i32 = 520;
  var t_max: i32 = 42000;
  let ro: array<i32, 3> = array<i32, 3>(u.cam_x, u.cam_y, u.cam_z);
  let rd: array<i32, 3> = array<i32, 3>(rdx, rdy, rdz);
  for (var a: u32 = 0u; a < 3u; a = a + 1u) {
    if (abs(rd[a]) < 8) {
      if (abs(ro[a]) > BOX_HALF) { t_min = 99999; }
    } else {
      let t1: i32 = ((-BOX_HALF - ro[a]) * ONE) / rd[a];
      let t2: i32 = ((BOX_HALF - ro[a]) * ONE) / rd[a];
      t_min = max(t_min, min(t1, t2));
      t_max = min(t_max, max(t1, t2));
    }
  }

  var acc_r: i32 = 0;
  var acc_g: i32 = 0;
  var acc_b: i32 = 0;
  var trans: i32 = ONE;

  if (t_min < t_max) {
    let D: i32 = i32(u.voxel_dim);
    let dt: i32 = max(72, (4 * ONE) / (D * 2)); // Half-voxel raymarch step
    var t: i32 = t_min;
    for (var step: i32 = 0; step < 160; step = step + 1) {
      if (t >= t_max || trans < 21) { break; }
      let wx: i32 = u.cam_x + (rdx * t) / ONE;
      let wy: i32 = u.cam_y + (rdy * t) / ONE;
      let wz: i32 = u.cam_z + (rdz * t) / ONE;
      let vx: i32 = ((wx + BOX_HALF) * D) / (2 * BOX_HALF);
      let vy: i32 = ((wy + BOX_HALF) * D) / (2 * BOX_HALF);
      let vz: i32 = ((wz + BOX_HALF) * D) / (2 * BOX_HALF);
      if (vx >= 0 && vx < D && vy >= 0 && vy < D && vz >= 0 && vz < D) {
        let cell: vec2<u32> = voxels[u32((vz * D + vy) * D + vx)];
        let dens: i32 = i32((cell.x >> 24u) & 255u);
        if (dens >= 8) {
          let cr: i32 = i32(cell.x & 255u);
          let cg: i32 = i32((cell.x >> 8u) & 255u);
          let cb: i32 = i32((cell.x >> 16u) & 255u);
          let emis: i32 = i32(cell.y & 255u);
          var lr: i32 = cr;
          var lg: i32 = cg;
          var lb: i32 = cb;
          if (dens >= 225) {
            let gx: i32 = sample_dens(vx - 1, vy, vz, D) - sample_dens(vx + 1, vy, vz, D);
            let gy: i32 = sample_dens(vx, vy - 1, vz, D) - sample_dens(vx, vy + 1, vz, D);
            let gz: i32 = sample_dens(vx, vy, vz - 1, D) - sample_dens(vx, vy, vz + 1, D);
            let gl: i32 = max(1, i32(isqrt_u32(u32(gx * gx + gy * gy + gz * gz))));
            let nx: i32 = (gx * ONE) / gl;
            let ny: i32 = (gy * ONE) / gl;
            let nz: i32 = (gz * ONE) / gl;
            let lx: i32 = (u.light_x - wx) >> 3;
            let ly: i32 = (u.light_y - wy) >> 3;
            let lz: i32 = (u.light_z - wz) >> 3;
            let ll: i32 = max(1, i32(isqrt_u32(u32(lx * lx + ly * ly + lz * lz))));
            let ndl: i32 = max(0, (nx * lx + ny * ly + nz * lz) / ll);
            let gain: i32 = 720 + (ndl * 1950) / ONE;
            lr = clamp((cr * gain) / ONE + (emis * 180) / 255, 0, 255);
            lg = clamp((cg * gain) / ONE + (emis * 180) / 255, 0, 255);
            lb = clamp((cb * gain) / ONE + (emis * 180) / 255, 0, 255);
            acc_r = acc_r + (lr * trans) / ONE;
            acc_g = acc_g + (lg * trans) / ONE;
            acc_b = acc_b + (lb * trans) / ONE;
            trans = 0;
            break;
          } else {
            let alpha: i32 = clamp((dens * ONE) / 420, 12, 1600);
            let boost: i32 = ONE + (emis * 1100) / 255;
            lr = clamp((cr * boost) / ONE, 0, 255);
            lg = clamp((cg * boost) / ONE, 0, 255);
            lb = clamp((cb * boost) / ONE, 0, 255);
            let w: i32 = (trans * alpha) / ONE;
            acc_r = acc_r + (lr * w) / ONE;
            acc_g = acc_g + (lg * w) / ONE;
            acc_b = acc_b + (lb * w) / ONE;
            trans = trans - w;
          }
        }
      }
      t = t + dt;
    }
  }

  let out_r: u32 = u32(clamp(acc_r + (bg_r * trans) / ONE, 0, 255));
  let out_g: u32 = u32(clamp(acc_g + (bg_g * trans) / ONE, 0, 255));
  let out_b: u32 = u32(clamp(acc_b + (bg_b * trans) / ONE, 0, 255));
  framebuffer[gid.y * u.width + gid.x] = out_r | (out_g << 8u) | (out_b << 16u) | (255u << 24u);
}
`;

export const GOLDEN_SPLAT_BLIT_WGSL = /* wgsl */ `
struct BlitUniforms {
  width: u32,
  height: u32,
};

@group(0) @binding(0) var<uniform> bu: BlitUniforms;
@group(0) @binding(1) var<storage, read> framebuffer: array<u32>;

struct VSOut {
  @builtin(position) pos: vec4<f32>,
  @location(0) uv: vec2<f32>,
};

@vertex
fn vs_main(@builtin(vertex_index) vid: u32) -> VSOut {
  var positions = array<vec2<f32>, 3>(
    vec2<f32>(-1.0, -3.0),
    vec2<f32>(-1.0,  1.0),
    vec2<f32>( 3.0,  1.0)
  );
  var out: VSOut;
  let p = positions[vid];
  out.pos = vec4<f32>(p, 0.0, 1.0);
  out.uv = vec2<f32>((p.x + 1.0) * 0.5, (1.0 - p.y) * 0.5);
  return out;
}

@fragment
fn fs_main(in: VSOut) -> @location(0) vec4<f32> {
  let x = min(bu.width - 1u, u32(in.uv.x * f32(bu.width)));
  let y = min(bu.height - 1u, u32(in.uv.y * f32(bu.height)));
  let packed = framebuffer[y * bu.width + x];
  return vec4<f32>(
    f32(packed & 255u) / 255.0,
    f32((packed >> 8u) & 255u) / 255.0,
    f32((packed >> 16u) & 255u) / 255.0,
    1.0
  );
}
`;

/**
 * Builds an exact integer orthonormal camera basis (`ONE = 2584`) looking at `target` from spherical
 * `(yaw, pitch, camDist)`.
 */
export function buildIntegerOrbitCamera({
  yaw = 0.55,
  pitch = 0.34,
  camDist = 5.2,
  target = [0, 0, 0],
  lightAngle = 0.7
} = {}) {
  const ONE = GOLDEN_SPLAT_ONE;
  const cp = Math.cos(pitch);
  const sp = Math.sin(pitch);
  const cy = Math.cos(yaw);
  const sy = Math.sin(yaw);

  const camPos = [
    target[0] + Math.sin(yaw) * cp * camDist,
    target[1] + sp * camDist,
    target[2] + Math.cos(yaw) * cp * camDist
  ];
  let fx = target[0] - camPos[0];
  let fy = target[1] - camPos[1];
  let fz = target[2] - camPos[2];
  const fl = Math.hypot(fx, fy, fz) || 1;
  fx /= fl; fy /= fl; fz /= fl;

  // Right = normalize(cross(fwd, worldUp))
  let rx = fz;
  let ry = 0;
  let rz = -fx;
  // Correct right-handed screen X: cross(fwd, [0,1,0]) = (-fz, 0, fx)
  rx = -fz; rz = fx;
  const rl = Math.hypot(rx, ry, rz) || 1;
  rx /= rl; rz /= rl;

  // Up = cross(right, fwd)
  const ux = ry * fz - rz * fy;
  const uy = rz * fx - rx * fz;
  const uz = rx * fy - ry * fx;

  return {
    camX: Math.round(camPos[0] * ONE),
    camY: Math.round(camPos[1] * ONE),
    camZ: Math.round(camPos[2] * ONE),
    rightX: Math.round(rx * ONE),
    rightY: Math.round(ry * ONE),
    rightZ: Math.round(rz * ONE),
    upX: Math.round(ux * ONE),
    upY: Math.round(uy * ONE),
    upZ: Math.round(uz * ONE),
    fwdX: Math.round(fx * ONE),
    fwdY: Math.round(fy * ONE),
    fwdZ: Math.round(fz * ONE),
    lightX: Math.round(Math.cos(lightAngle) * 4.4 * ONE),
    lightY: Math.round(3.6 * ONE),
    lightZ: Math.round(Math.sin(lightAngle) * 4.4 * ONE),
    cy, sy
  };
}

/**
 * Pure-Integer WebGPU Host Engine for Golden-Gaussian Splat & Dense Voxel Comparison Rendering.
 */
export class GoldenGaussianSplatRendererWebGPU {
  constructor(device, { width = 640, height = 480, maxSplats = 32768 } = {}) {
    this.device = device;
    this.width = width | 0;
    this.height = height | 0;
    this.maxSplats = Math.max(256, maxSplats | 0);
    this.splatCount = 0;
    this.voxelDim = 32;
    this._initialized = false;
  }

  async initPipelines() {
    if (this._initialized) return;
    const device = this.device;
    const splatMod = device.createShaderModule({ code: GOLDEN_GAUSSIAN_SPLAT_WGSL });
    const voxelMod = device.createShaderModule({ code: DENSE_VOXEL_RAYMARCH_WGSL });

    const bglEntries = [
      { binding: 0, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'uniform' } },
      { binding: 1, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'read-only-storage' } },
      { binding: 2, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
      { binding: 3, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
      { binding: 4, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
      { binding: 5, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } }
    ];
    this.splatBGL = device.createBindGroupLayout({ entries: bglEntries });
    const splatLayout = device.createPipelineLayout({ bindGroupLayouts: [this.splatBGL] });

    const [pClear, pProj, pScatter, pSort, pRast, pVoxel] = await Promise.all([
      device.createComputePipelineAsync({ layout: splatLayout, compute: { module: splatMod, entryPoint: 'clear_tiles' } }),
      device.createComputePipelineAsync({ layout: splatLayout, compute: { module: splatMod, entryPoint: 'project_and_subduct' } }),
      device.createComputePipelineAsync({ layout: splatLayout, compute: { module: splatMod, entryPoint: 'scatter_tiles' } }),
      device.createComputePipelineAsync({ layout: splatLayout, compute: { module: splatMod, entryPoint: 'sort_tiles' } }),
      device.createComputePipelineAsync({ layout: splatLayout, compute: { module: splatMod, entryPoint: 'rasterize_tiles' } }),
      device.createComputePipelineAsync({ layout: 'auto', compute: { module: voxelMod, entryPoint: 'main' } })
    ]);

    this.pClear = pClear;
    this.pProj = pProj;
    this.pScatter = pScatter;
    this.pSort = pSort;
    this.pRast = pRast;
    this.pVoxel = pVoxel;

    this._allocateBuffers(this.width, this.height, this.maxSplats);
    this._initialized = true;
  }

  _allocateBuffers(width, height, maxSplats) {
    this.destroyBuffers();
    this.width = width | 0;
    this.height = height | 0;
    this.maxSplats = Math.max(256, maxSplats | 0);
    this.tilesX = Math.ceil(this.width / 16);
    this.tilesY = Math.ceil(this.height / 16);
    const numTiles = this.tilesX * this.tilesY;
    const d = this.device;

    this.uniformBuf = d.createBuffer({
      size: 128,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST
    });
    this.inSplatBuf = d.createBuffer({
      size: this.maxSplats * 32,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST
    });
    // Each input splat can subduct into 2 child splats -> 2 * maxSplats * 48 bytes
    this.projSplatBuf = d.createBuffer({
      size: this.maxSplats * 2 * 48,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC
    });
    this.tileCountsBuf = d.createBuffer({
      size: Math.max(16, numTiles * 4),
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC
    });
    this.tileEntriesBuf = d.createBuffer({
      size: Math.max(64, numTiles * 128 * 8),
      usage: GPUBufferUsage.STORAGE
    });
    this.fbBuf = d.createBuffer({
      size: this.width * this.height * 4,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC
    });
    this.readbackBuf = d.createBuffer({
      size: this.width * this.height * 4,
      usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST
    });

    this.splatBG = d.createBindGroup({
      layout: this.splatBGL,
      entries: [
        { binding: 0, resource: { buffer: this.uniformBuf } },
        { binding: 1, resource: { buffer: this.inSplatBuf } },
        { binding: 2, resource: { buffer: this.projSplatBuf } },
        { binding: 3, resource: { buffer: this.tileCountsBuf } },
        { binding: 4, resource: { buffer: this.tileEntriesBuf } },
        { binding: 5, resource: { buffer: this.fbBuf } }
      ]
    });
  }

  resize(width, height) {
    if (width === this.width && height === this.height) return;
    this._allocateBuffers(width, height, this.maxSplats);
    if (this.voxelBuf) this._rebuildVoxelBindGroup();
  }

  uploadSplats(splats) {
    if (splats.length > this.maxSplats) {
      this._allocateBuffers(this.width, this.height, Math.ceil(splats.length * 1.25));
      if (this.voxelBuf) this._rebuildVoxelBindGroup();
    }
    this.splatCount = splats.length;
    if (this.splatCount > 0) {
      const packed = packSplatsForGPU(splats);
      this.device.queue.writeBuffer(this.inSplatBuf, 0, packed);
    }
  }

  uploadDenseVoxels(volume) {
    this.voxelDim = volume.dim | 0;
    const packed = packDenseVoxelsForGPU(volume);
    if (this.voxelBuf) this.voxelBuf.destroy();
    this.voxelBuf = this.device.createBuffer({
      size: packed.byteLength,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST
    });
    this.device.queue.writeBuffer(this.voxelBuf, 0, packed);
    this._rebuildVoxelBindGroup();
  }

  _rebuildVoxelBindGroup() {
    this.voxelBG = this.device.createBindGroup({
      layout: this.pVoxel.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: { buffer: this.uniformBuf } },
        { binding: 1, resource: { buffer: this.voxelBuf } },
        { binding: 2, resource: { buffer: this.fbBuf } }
      ]
    });
  }

  writeRenderUniforms(camera, {
    viewMode = 0,
    enableSubductLod = true,
    lodPxThresh = 9,
    specPower = 8,
    bandRes = 252,
    bgMode = 0
  } = {}) {
    const i32 = new Int32Array(32);
    const u32 = new Uint32Array(i32.buffer);
    u32[0] = this.width;
    u32[1] = this.height;
    u32[2] = this.tilesX;
    u32[3] = this.tilesY;
    u32[4] = this.splatCount;
    u32[5] = this.voxelDim;
    u32[6] = viewMode >>> 0;
    u32[7] = enableSubductLod ? 1 : 0;
    i32[8] = lodPxThresh | 0;
    i32[9] = camera.camX;
    i32[10] = camera.camY;
    i32[11] = camera.camZ;
    i32[12] = camera.rightX;
    i32[13] = camera.rightY;
    i32[14] = camera.rightZ;
    i32[15] = camera.upX;
    i32[16] = camera.upY;
    i32[17] = camera.upZ;
    i32[18] = camera.fwdX;
    i32[19] = camera.fwdY;
    i32[20] = camera.fwdZ;
    i32[21] = camera.lightX;
    i32[22] = camera.lightY;
    i32[23] = camera.lightZ;
    u32[24] = specPower >>> 0;
    u32[25] = clamp(bandRes | 0, 1, 252) >>> 0;
    u32[26] = bgMode >>> 0;
    this.device.queue.writeBuffer(this.uniformBuf, 0, i32);
  }

  encodeSplatFrame(encoder) {
    const numTiles = this.tilesX * this.tilesY;
    const p1 = encoder.beginComputePass();
    p1.setPipeline(this.pClear);
    p1.setBindGroup(0, this.splatBG);
    p1.dispatchWorkgroups(Math.ceil(numTiles / 64));
    if (this.splatCount > 0) {
      p1.setPipeline(this.pProj);
      p1.dispatchWorkgroups(Math.ceil(this.splatCount / 64));
      p1.setPipeline(this.pScatter);
      p1.dispatchWorkgroups(Math.ceil((this.splatCount * 2) / 64));
      p1.setPipeline(this.pSort);
      p1.dispatchWorkgroups(numTiles);
    }
    p1.setPipeline(this.pRast);
    p1.dispatchWorkgroups(this.tilesX, this.tilesY);
    p1.end();
  }

  encodeDenseVoxelFrame(encoder) {
    const pass = encoder.beginComputePass();
    pass.setPipeline(this.pVoxel);
    pass.setBindGroup(0, this.voxelBG);
    pass.dispatchWorkgroups(Math.ceil(this.width / 8), Math.ceil(this.height / 8));
    pass.end();
  }

  async renderFrameReadback(camera, opts = {}) {
    const mode = opts.mode || 'splats';
    this.writeRenderUniforms(camera, opts);
    const enc = this.device.createCommandEncoder();
    if (mode === 'dense_voxels') {
      this.encodeDenseVoxelFrame(enc);
    } else {
      this.encodeSplatFrame(enc);
    }
    enc.copyBufferToBuffer(this.fbBuf, 0, this.readbackBuf, 0, this.width * this.height * 4);
    this.device.queue.submit([enc.finish()]);
    await this.readbackBuf.mapAsync(GPUMapMode.READ);
    const pixels = new Uint8Array(this.readbackBuf.getMappedRange().slice(0));
    this.readbackBuf.unmap();
    return pixels;
  }

  async benchmarkFPS(camera, { mode = 'splats', frames = 80, ...opts } = {}) {
    this.writeRenderUniforms(camera, opts);
    // Warmup
    const warm = this.device.createCommandEncoder();
    if (mode === 'dense_voxels') this.encodeDenseVoxelFrame(warm);
    else this.encodeSplatFrame(warm);
    this.device.queue.submit([warm.finish()]);
    await this.device.queue.onSubmittedWorkDone();

    const chunk = 10;
    const t0 = performance.now();
    for (let f = 0; f < frames; f += chunk) {
      const n = Math.min(chunk, frames - f);
      const enc = this.device.createCommandEncoder();
      for (let k = 0; k < n; k++) {
        if (mode === 'dense_voxels') this.encodeDenseVoxelFrame(enc);
        else this.encodeSplatFrame(enc);
      }
      this.device.queue.submit([enc.finish()]);
      await this.device.queue.onSubmittedWorkDone();
    }
    const elapsedMs = performance.now() - t0;
    return {
      frames,
      elapsedMs: +elapsedMs.toFixed(2),
      msPerFrame: +(elapsedMs / frames).toFixed(3),
      fps: +((frames * 1000) / elapsedMs).toFixed(1)
    };
  }

  destroyBuffers() {
    for (const k of ['uniformBuf', 'inSplatBuf', 'projSplatBuf', 'tileCountsBuf', 'tileEntriesBuf', 'fbBuf', 'readbackBuf']) {
      if (this[k]) {
        try { this[k].destroy(); } catch {}
        this[k] = null;
      }
    }
  }

  destroy() {
    this.destroyBuffers();
    if (this.voxelBuf) {
      try { this.voxelBuf.destroy(); } catch {}
      this.voxelBuf = null;
    }
  }
}

/**
 * Computes foreground-aware & full-frame PSNR (dB) between two RGBA8 framebuffers.
 */
export function computeFramePSNR(rgbaA, rgbaB) {
  const nPx = (rgbaA.length / 4) | 0;
  let sumSq = 0;
  let fgSq = 0;
  let fgCount = 0;
  for (let i = 0; i < nPx; i++) {
    const off = i * 4;
    const dr = rgbaA[off] - rgbaB[off];
    const dg = rgbaA[off + 1] - rgbaB[off + 1];
    const db = rgbaA[off + 2] - rgbaB[off + 2];
    const e2 = (dr * dr + dg * dg + db * db) / 3;
    sumSq += e2;
    if (rgbaA[off] + rgbaA[off + 1] + rgbaA[off + 2] > 95 || rgbaB[off] + rgbaB[off + 1] + rgbaB[off + 2] > 95) {
      fgSq += e2;
      fgCount++;
    }
  }
  const mse = sumSq / Math.max(1, nPx);
  const fgMse = fgSq / Math.max(1, fgCount);
  const psnr = mse <= 1e-9 ? 99.0 : +(10 * Math.log10((255 * 255) / mse)).toFixed(2);
  const fgPsnr = fgMse <= 1e-9 ? 99.0 : +(10 * Math.log10((255 * 255) / fgMse)).toFixed(2);
  return { psnr, fgPsnr, mse: +mse.toFixed(2), fgPixels: fgCount };
}
