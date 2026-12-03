import { quantxIndex, dequantx } from './GoldenLogBridge.js';
import { encodeFibonacciStream, decodeFibonacciStream } from './GoldenFibonacciEntropy.js';
import { projectH4Lattice } from '../deep_learning/GoldenLossyEnergyBottleneck.js';
import { fwhtFibonacciInt32 } from '../deep_learning/GoldenHadamard.js';
import { FIB_I32, GoldenBoltzmann } from '../deep_learning/GoldenBoltzmann.js';
import { evalGoldenKanSpline } from '../deep_learning/GoldenKAN.js';

/**
 * GoldenGaussianSplatRenderer v2 — Lossy Over-the-Wire Feature Codec, Ringing Golden-Bell
 * Oscillator Kernel, Combined Analytical Raytrace + Volumetric Golden Diffusion Pipeline,
 * and Pure-Integer WebGPU Renderer.
 *
 * Key Algebraic Identities:
 *  1. Natural Base-Phi Gaussian & Ringing Golden-Bell Kernel:
 *       K_bell(r) = phi^(-q(r)/252) * (1 + (alpha / ONE) * cos_phi(omega * r))
 *     When alpha = 0, K_bell reduces to the strictly positive diffusive Gaussian eigenfunction
 *     (ideal for aurora, nebula, plasma, flames). When alpha > 0, the centerline harmonic
 *     oscillator flattens the central lobe and introduces Lanczos-like negative cardinal
 *     side-lobes that cancel metaball clay bulges and sharpen surface silhouettes.
 *  2. Combined Hybrid Raytrace + Golden Diffusion:
 *     Analytical pure-integer ray-primitive/polytope/SDF intersections render razor-sharp solid
 *     surfaces into `hybrid_rgbd` (packed RGB + exact camera-space `vz`), while volumetric
 *     Golden-Gaussian splats depth-composite seamlessly in front of and around the solid surfaces.
 *  3. Mass-Conserving Subductive Golden LOD:
 *       F_n = F_{n-1} + F_{n-2}  =>  1597 + 987 = 2584 = ONE (exact partition of unity)
 *     with tangent-arc normal fanning close up.
 */

export const GOLDEN_SPLAT_ONE = FIB_I32[18]; // 2584
export const GOLDEN_SPLAT_MAJOR = FIB_I32[17]; // 1597 (~0.618034 * ONE)
export const GOLDEN_SPLAT_MINOR = FIB_I32[16]; // 987  (~0.381966 * ONE)
export const GOLDEN_GLOG_SUB = 252;

export const VOXEL_CHANNELS = 6;

export const SCENE_TYPE_IDS = {
  temple_aurora: 0,
  crystal_nebula: 1,
  torus_reactor: 2,
  golden_mirror: 3
};

export const GOLDEN_MIRROR_BOUNDS = {
  hx: 3744,       // Half-width of mirror aperture in world units (0.74 * 5060)
  hy: 2808,       // Half-height of mirror aperture in world units (exact 4:3 aspect -> square cubes)
  maxGrid: 64
};

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function hash3i(x, y, z, seed = 0) {
  let h = (Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(z | 0, 2147483647) ^ Math.imul(seed | 0, 1597334677)) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0;
  return ((h ^ (h >>> 16)) >>> 0) & 255;
}

/**
 * Most basic pure-integer 1 x N x M voxelization filter for live webcam or RGBA video frames.
 * Center-crops the source image to match the `cols : rows` ratio so every `(col, row)` cell
 * averages an exact square chunk of pixels into a single 3D voxel cube.
 *
 * Output layout:
 *  - `shape`: `[1, rows, cols]` (1-voxel-deep slab of N x M cubes)
 *  - `voxels`: `Uint8Array(cols * rows * 4)` storing `[R, G, B, luma]` per cube
 *  - `gpuWords`: `Uint32Array(1 + cols * rows)` ready for `renderer.uploadMirrorVoxels(slab)`
 */
export function voxelizeVideoFrameTo1xNxM(rgbaPixels, srcWidth, srcHeight, {
  cols = 24,
  rows = 18,
  mirrorX = true
} = {}) {
  const N = clamp(cols | 0, 4, GOLDEN_MIRROR_BOUNDS.maxGrid);
  const M = clamp(rows | 0, 4, GOLDEN_MIRROR_BOUNDS.maxGrid);
  const sw = Math.max(1, srcWidth | 0);
  const sh = Math.max(1, srcHeight | 0);

  // Center-crop to exact square-chunk aspect ratio so each cell samples a square video block
  const targetRatio = N / M;
  const srcRatio = sw / sh;
  let cropW = sw;
  let cropH = sh;
  let offX = 0;
  let offY = 0;
  if (srcRatio > targetRatio) {
    cropW = Math.max(N, Math.round(sh * targetRatio));
    offX = Math.floor((sw - cropW) / 2);
  } else if (srcRatio < targetRatio) {
    cropH = Math.max(M, Math.round(sw / targetRatio));
    offY = Math.floor((sh - cropH) / 2);
  }

  const voxels = new Uint8Array(N * M * 4);
  const gpuWords = new Uint32Array(1 + N * M);
  gpuWords[0] = ((N & 0xFFFF) | ((M & 0xFFFF) << 16)) >>> 0;
  let lumaSum = 0;

  for (let row = 0; row < M; row++) {
    const y0 = offY + Math.floor((row * cropH) / M);
    const y1 = Math.max(y0 + 1, offY + Math.floor(((row + 1) * cropH) / M));
    for (let col = 0; col < N; col++) {
      const srcCol = mirrorX ? (N - 1 - col) : col;
      const x0 = offX + Math.floor((srcCol * cropW) / N);
      const x1 = Math.max(x0 + 1, offX + Math.floor(((srcCol + 1) * cropW) / N));

      let rAcc = 0;
      let gAcc = 0;
      let bAcc = 0;
      let cnt = 0;
      for (let sy = y0; sy < y1; sy++) {
        const syC = sy < sh ? sy : sh - 1;
        const rowBase = syC * sw * 4;
        for (let sx = x0; sx < x1; sx++) {
          const sxC = sx < sw ? sx : sw - 1;
          const pOff = rowBase + sxC * 4;
          rAcc += rgbaPixels[pOff + 0];
          gAcc += rgbaPixels[pOff + 1];
          bAcc += rgbaPixels[pOff + 2];
          cnt++;
        }
      }
      const denom = Math.max(1, cnt);
      const r = Math.trunc(rAcc / denom);
      const g = Math.trunc(gAcc / denom);
      const b = Math.trunc(bAcc / denom);
      const lum = (r * 5 + g * 8 + b * 3) >> 4;
      const idx = row * N + col;
      const vOff = idx * 4;
      voxels[vOff + 0] = r;
      voxels[vOff + 1] = g;
      voxels[vOff + 2] = b;
      voxels[vOff + 3] = lum;
      gpuWords[1 + idx] = (r | (g << 8) | (b << 16) | (lum << 24)) >>> 0;
      lumaSum += lum;
    }
  }

  return {
    depth: 1,
    cols: N,
    rows: M,
    shape: [1, M, N],
    voxels,
    gpuWords,
    meanLuma: Math.round(lumaSum / Math.max(1, N * M))
  };
}

/**
 * Generates an animated fallback 1 x N x M cube reflection slab when no webcam stream is active
 * (or during headless Node WebGPU verification).
 */
export function generateMirrorDemoSlab({ cols = 24, rows = 18, phase = 0 } = {}) {
  const N = clamp(cols | 0, 4, GOLDEN_MIRROR_BOUNDS.maxGrid);
  const M = clamp(rows | 0, 4, GOLDEN_MIRROR_BOUNDS.maxGrid);
  const voxels = new Uint8Array(N * M * 4);
  const gpuWords = new Uint32Array(1 + N * M);
  gpuWords[0] = ((N & 0xFFFF) | ((M & 0xFFFF) << 16)) >>> 0;

  let lumaSum = 0;
  for (let row = 0; row < M; row++) {
    const ny = 1 - ((row + 0.5) / M) * 2; // +1 top .. -1 bottom
    for (let col = 0; col < N; col++) {
      const nx = ((col + 0.5) / N) * 2 - 1; // -1 left .. +1 right
      const cx = Math.sin(phase * 0.7) * 0.16;
      const headD = Math.hypot((nx - cx) * 1.18, ny - 0.18);
      const torsoD = Math.hypot((nx - cx) * 0.76, (ny + 0.62) * 1.15);
      const inSilhouette = headD < 0.34 || (torsoD < 0.52 && ny < -0.10);

      let r, g, b;
      if (inSilhouette) {
        const rim = clamp(1 - Math.min(headD / 0.34, torsoD / 0.52), 0, 1);
        r = clamp(Math.round(92 + 128 * rim + 24 * Math.sin(phase + nx * 3)), 0, 255);
        g = clamp(Math.round(76 + 106 * rim + 18 * Math.cos(phase * 0.8 + ny * 3)), 0, 255);
        b = clamp(Math.round(108 + 72 * rim), 0, 255);
      } else {
        const wave = 0.5 + 0.5 * Math.sin(nx * 2.6 + ny * 1.9 + phase);
        const halo = Math.max(0, 1 - Math.hypot(nx - cx, ny - 0.05) * 0.9);
        r = clamp(Math.round(28 + 42 * wave + 96 * halo), 0, 255);
        g = clamp(Math.round(44 + 56 * (1 - wave) + 82 * halo), 0, 255);
        b = clamp(Math.round(78 + 84 * wave + 44 * halo), 0, 255);
      }

      const lum = (r * 5 + g * 8 + b * 3) >> 4;
      const idx = row * N + col;
      const vOff = idx * 4;
      voxels[vOff + 0] = r;
      voxels[vOff + 1] = g;
      voxels[vOff + 2] = b;
      voxels[vOff + 3] = lum;
      gpuWords[1 + idx] = (r | (g << 8) | (b << 16) | (lum << 24)) >>> 0;
      lumaSum += lum;
    }
  }

  return {
    depth: 1,
    cols: N,
    rows: M,
    shape: [1, M, N],
    voxels,
    gpuWords,
    meanLuma: Math.round(lumaSum / Math.max(1, N * M))
  };
}

/**
 * Packages a 1 x N x M voxelized mirror slab into a clean pure-integer input tensor
 * suitable for `GoldenBidirectionalTransformerWebGPU` and downstream Numerak networks.
 */
export function encodeMirrorSlabToNetworkTensor(slab) {
  const N = slab.cols | 0;
  const M = slab.rows | 0;
  const count = N * M;
  const voxels = slab.voxels;
  const luma = new Uint8Array(count);
  const signedCanvas = new Int8Array(count);
  const featMasks = new Uint32Array(count);

  for (let row = 0; row < M; row++) {
    const rGray = (row ^ (row >> 1)) & 31;
    for (let col = 0; col < N; col++) {
      const idx = row * N + col;
      const vOff = idx * 4;
      const r = voxels[vOff + 0];
      const g = voxels[vOff + 1];
      const b = voxels[vOff + 2];
      const lum = voxels[vOff + 3];
      luma[idx] = lum;
      signedCanvas[idx] = clamp(Math.trunc(((lum - 128) * 120) / 128), -120, 120);

      let m = 0;
      // Bits 0..3: Luma thermometer
      if (lum >= 48) m |= (1 << 0);
      if (lum >= 104) m |= (1 << 1);
      if (lum >= 160) m |= (1 << 2);
      if (lum >= 212) m |= (1 << 3);
      // Bits 4..12: RGB 3-rung thresholds
      if (r >= 64) m |= (1 << 4);
      if (r >= 136) m |= (1 << 5);
      if (r >= 200) m |= (1 << 6);
      if (g >= 64) m |= (1 << 7);
      if (g >= 136) m |= (1 << 8);
      if (g >= 200) m |= (1 << 9);
      if (b >= 64) m |= (1 << 10);
      if (b >= 136) m |= (1 << 11);
      if (b >= 200) m |= (1 << 12);
      // Bits 13..16: Spatial contrast against immediate neighbors
      const lLeft = col > 0 ? voxels[(idx - 1) * 4 + 3] : lum;
      const lRight = col + 1 < N ? voxels[(idx + 1) * 4 + 3] : lum;
      const lUp = row > 0 ? voxels[(idx - N) * 4 + 3] : lum;
      const lDown = row + 1 < M ? voxels[(idx + N) * 4 + 3] : lum;
      if (lLeft > lRight + 18) m |= (1 << 13);
      if (lRight > lLeft + 18) m |= (1 << 14);
      if (lUp > lDown + 18) m |= (1 << 15);
      if (lDown > lUp + 18) m |= (1 << 16);
      // Bits 17..26: 5-bit Gray-coded (row, col) coordinates
      const cGray = (col ^ (col >> 1)) & 31;
      m |= (rGray << 17) | (cGray << 22);
      // Bits 27..29: Dominant chroma bits
      if (r > g + 20 && r > b + 20) m |= (1 << 27);
      if (g > r + 20 && g > b + 20) m |= (1 << 28);
      if (b > r + 20 && b > g + 20) m |= (1 << 29);
      // Bit 30..31: Center vs border cube flag
      if (row > 1 && row < M - 2 && col > 1 && col < N - 2) m |= (1 << 30);
      if (row === 0 || row === M - 1 || col === 0 || col === N - 1) m |= (1 << 31);

      featMasks[idx] = m >>> 0;
    }
  }

  return {
    shape: [1, M, N],
    cols: N,
    rows: M,
    depth: 1,
    voxels,
    luma,
    signedCanvas,
    featMasks
  };
}

/**
 * Emits one 3D cube surface splat per cell of a 1 x N x M voxelized webcam mirror slab.
 */
export function buildMirrorCubeSplatsFromSlab(slab) {
  const N = slab.cols | 0;
  const M = slab.rows | 0;
  const voxels = slab.voxels;
  const hx = GOLDEN_MIRROR_BOUNDS.hx;
  const hy = GOLDEN_MIRROR_BOUNDS.hy;
  const cubeW = (2 * hx) / N;
  const cubeH = (2 * hy) / M;
  const rad = Math.max(48, Math.round(Math.min(cubeW, cubeH) * 0.62));
  const out = new Array(N * M);

  for (let row = 0; row < M; row++) {
    const wy = Math.round(hy - (row + 0.5) * cubeH);
    for (let col = 0; col < N; col++) {
      const idx = row * N + col;
      const vOff = idx * 4;
      const r = voxels[vOff + 0];
      const g = voxels[vOff + 1];
      const b = voxels[vOff + 2];
      const lum = voxels[vOff + 3];
      out[idx] = {
        wx: Math.round(-hx + (col + 0.5) * cubeW),
        wy,
        wz: 40,
        radius: rad,
        r,
        g,
        b,
        opacity: GOLDEN_SPLAT_ONE,
        emissive: Math.min(180, Math.round(lum * 0.34)),
        roughness: 46,
        nx: 0,
        ny: 0,
        nz: GOLDEN_SPLAT_ONE,
        aniso: 1,
        tier: 0,
        coreVib: 0
      };
    }
  }
  return out;
}

/**
 * Updates only the 1-voxel-deep mirror aperture plane inside an existing `golden_mirror`
 * dense voxel volume using a live 1 x N x M webcam slab (avoids rebuilding the golden frame).
 */
export function patchMirrorVolumeFromSlab(volume, slab) {
  if (!volume || !slab) return volume;
  const D = volume.dim | 0;
  const data = volume.data;
  const N = slab.cols | 0;
  const M = slab.rows | 0;
  const voxels = slab.voxels;
  const half = (D - 1) * 0.5;
  const invHalf = 1 / Math.max(1, half);
  const midZ = Math.round(half);

  const zMin = Math.max(0, midZ);
  const zMax = Math.min(D - 1, midZ + (D >= 48 ? 1 : 0));

  for (let z = zMin; z <= zMax; z++) {
    for (let y = 0; y < D; y++) {
      const ny = (y - half) * invHalf;
      if (Math.abs(ny) >= 0.555) continue;
      const row = clamp(Math.floor(((0.555 - ny) / 1.11) * M), 0, M - 1);
      for (let x = 0; x < D; x++) {
        const nx = (x - half) * invHalf;
        if (Math.abs(nx) >= 0.74) continue;
        const col = clamp(Math.floor(((nx + 0.74) / 1.48) * N), 0, N - 1);
        const vOff = (row * N + col) * 4;
        const off = ((z * D + y) * D + x) * VOXEL_CHANNELS;
        data[off + 0] = voxels[vOff + 0];
        data[off + 1] = voxels[vOff + 1];
        data[off + 2] = voxels[vOff + 2];
        data[off + 3] = 255;
        data[off + 4] = Math.min(180, Math.round(voxels[vOff + 3] * 0.34));
        data[off + 5] = 46;
      }
    }
  }
  return volume;
}

/**
 * Synthesizes rich multi-dimensional pre-rendered 3D voxel volumes `[dim^3 * 6]`
 * (`[R, G, B, density(0..255), emissive(0..255), materialRoughness(0..255)]`)
 * combining hard architectural geometry, curved manifolds, and diffusive volumetrics.
 */
export function generateMultiDimVoxelScene(sceneType = 'temple_aurora', {
  dim = 32,
  seed = 89,
  mirrorSlab = null,
  includeMirrorCubes = true
} = {}) {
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
    const nz = (z - half) * invHalf;
    for (let y = 0; y < D; y++) {
      const ny = (y - half) * invHalf;
      for (let x = 0; x < D; x++) {
        const nx = (x - half) * invHalf;
        const nHash = hash3i(x, y, z, seed);

        if (sceneType === 'temple_aurora') {
          if (ny < -0.52 && Math.abs(nx) < 0.84 && Math.abs(nz) < 0.84) {
            const checker = ((Math.floor((nx + 1) * 4) + Math.floor((nz + 1) * 4)) & 1) ? 18 : 0;
            setVoxel(x, y, z, 198 - checker, 188 - checker, 168 - checker, 255, 0, 140);
            continue;
          }
          if (ny >= -0.52 && ny < -0.36 && Math.abs(nx) < 0.62 && Math.abs(nz) < 0.62) {
            setVoxel(x, y, z, 224, 196, 124, 255, 10, 90);
            continue;
          }
          const pxAbs = Math.abs(Math.abs(nx) - 0.50);
          const pzAbs = Math.abs(Math.abs(nz) - 0.50);
          if (ny >= -0.36 && ny < 0.36 && Math.hypot(pxAbs, pzAbs) < 0.13) {
            const cx = nx >= 0 ? 0.50 : -0.50;
            const cz = nz >= 0 ? 0.50 : -0.50;
            const flute = Math.sin(Math.atan2(nz - cz, nx - cx) * 8) * 12;
            setVoxel(x, y, z, 214 + flute, 206 + flute, 188 + flute, 255, 0, 110);
            continue;
          }
          const rSun = Math.hypot(nx, ny + 0.04, nz);
          if (rSun < 0.29) {
            setVoxel(x, y, z, 246, 198, 72, 255, 68, 28);
            continue;
          }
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
          const l1 = Math.abs(nx) + Math.abs(ny * 0.85) + Math.abs(nz);
          const lInf = Math.max(Math.abs(nx), Math.abs(ny * 0.85), Math.abs(nz));
          const poly = 0.62 * l1 + 0.38 * lInf;
          if (poly < 0.52) {
            const band = 0.5 + 0.5 * Math.cos((nx * 4 - ny * 3 + nz * 4) + phase);
            setVoxel(x, y, z, 58 + 75 * band, 175 + 70 * band, 250, 255, 92, 24);
            continue;
          }
          const rXZ = Math.hypot(nx, nz);
          const tiltY = ny - 0.18 * nx;
          const logSpiral = Math.atan2(nz, nx) * 2 - rXZ * 5.2 + phase;
          const armWave = Math.cos(logSpiral);
          if (rXZ > 0.50 && rXZ < 0.92 && Math.abs(tiltY) < 0.26 && armWave > 0.08) {
            const radialEnv = Math.max(0, 1 - Math.abs(rXZ - 0.71) / 0.22);
            const vertEnv = Math.max(0, 1 - Math.abs(tiltY) / 0.26);
            const armEnv = (armWave - 0.08) / 0.92;
            const shell = radialEnv * vertEnv * armEnv;
            if (shell > 0.10) {
              const dens = clamp(shell * (165 + (nHash & 31)), 14, 210);
              setVoxel(x, y, z, 245, 115 + 95 * shell, 195 - 75 * shell, dens, 185 * shell, 245);
            }
          }
        } else if (sceneType === 'golden_mirror') {
          const ax = Math.abs(nx);
          const ay = Math.abs(ny);
          const az = Math.abs(nz);
          const inAperture = ax < 0.74 && ay < 0.555;
          // 1. Ornate corner gilded bosses
          if (ax >= 0.72 && ax <= 0.91 && ay >= 0.54 && ay <= 0.75 && az <= 0.15) {
            setVoxel(x, y, z, 252, 218, 108, 255, 24, 24);
            continue;
          }
          // 2. Raised inner antique-gold molding fillet around the aperture
          if (!inAperture && ax <= 0.80 && ay <= 0.61 && nz >= -0.06 && nz <= 0.14) {
            setVoxel(x, y, z, 250, 212, 98, 255, 20, 26);
            continue;
          }
          // 3. Outer bevelled burnished gold frame rails
          if (!inAperture && ax <= 0.89 && ay <= 0.73 && az <= 0.11) {
            const groove = Math.sin((nx * 14 + ny * 14)) * 8;
            setVoxel(x, y, z, 236 + groove, 186 + groove, 64, 255, 14, 38);
            continue;
          }
          // 4. Solid dark-bronze mirror backplate behind the 1 x N x M cube aperture
          if (ax <= 0.76 && ay <= 0.58 && nz >= -0.11 && nz <= -0.05) {
            setVoxel(x, y, z, 72, 56, 36, 255, 0, 145);
            continue;
          }
          // 5. Gilded pedestal base and twin risers
          if (ny >= -0.88 && ny < -0.76 && ax <= 0.50 && az <= 0.21) {
            setVoxel(x, y, z, 222, 174, 58, 255, 10, 48);
            continue;
          }
          if (ny >= -0.76 && ny < -0.71 && Math.abs(ax - 0.28) <= 0.07 && az <= 0.10) {
            setVoxel(x, y, z, 234, 186, 66, 255, 12, 40);
            continue;
          }
        } else {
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

  const vol = { dim: D, channels: VOXEL_CHANNELS, data: grid, sceneType, seed };
  if (sceneType === 'golden_mirror' && includeMirrorCubes) {
    const activeSlab = mirrorSlab || generateMirrorDemoSlab({ cols: 24, rows: 18, phase });
    patchMirrorVolumeFromSlab(vol, activeSlab);
  }
  return vol;
}

/**
 * Precomputes the static Golden Framed Mirror structure (frame volume + frame splats without
 * aperture cubes) so live webcam updates only regenerate the 1 x N x M cube splats in < 0.2 ms.
 */
export function buildGoldenMirrorFrameSplats({
  dim = 48,
  seed = 89,
  superductThreshold = 24,
  vertexStretchCore = false
} = {}) {
  const frameVolume = generateMultiDimVoxelScene('golden_mirror', {
    dim,
    seed,
    includeMirrorCubes: false
  });
  const frameIngested = ingestVoxelVolumeToGoldenSplats(frameVolume, {
    superductThreshold,
    vertexStretchCore
  });
  return {
    volume: frameVolume,
    frameSplats: frameIngested.splats,
    rawVoxelBytes: frameIngested.rawVoxelBytes
  };
}

/**
 * Extracts sparse, multi-scale Golden-Gaussian splats from a dense `[D^3 * 6]` voxel volume,
 * using wider 3x3x3 Sobel-like density gradients for clean initial surface normals.
 */
export function ingestVoxelVolumeToGoldenSplats(volume, {
  superductThreshold = 26,
  cullInterior = true,
  vertexStretchCore = false
} = {}) {
  const D = volume.dim | 0;
  const data = volume.data;
  const cellWorld = Math.round((4 * GOLDEN_SPLAT_ONE) / D);
  const half = (D - 1) * 0.5;

  const densAt = (x, y, z) => {
    if (x < 0 || x >= D || y < 0 || y >= D || z < 0 || z >= D) return 0;
    return data[((z * D + y) * D + x) * VOXEL_CHANNELS + 3];
  };

  const activeMask = new Uint8Array(D * D * D);
  const interiorMask = new Uint8Array(D * D * D);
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

        if (dens >= 235 && xm >= 235 && xp >= 235 && ym >= 235 && yp >= 235 && zm >= 235 && zp >= 235) {
          interiorMask[idx] = 1;
          if (cullInterior || vertexStretchCore) continue;
        }

        activeMask[idx] = 1;
        // Isotropic 3D Sobel/ diagonal-weighted gradient reduces axis-aligned normal staircase bias
        let gx = (xm - xp) * 2;
        let gy = (ym - yp) * 2;
        let gz = (zm - zp) * 2;
        for (let dz = -1; dz <= 1; dz += 2) {
          for (let dy = -1; dy <= 1; dy += 2) {
            for (let dx = -1; dx <= 1; dx += 2) {
              const dDiag = densAt(x - dx, y - dy, z - dz) - densAt(x + dx, y + dy, z + dz);
              gx += dx * dDiag * 0.35;
              gy += dy * dDiag * 0.35;
              gz += dz * dDiag * 0.35;
            }
          }
        }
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
  // Beer-Lambert path-step invariance: cell thickness scales as 1/D, so per-cell volumetric
  // opacity scales by 32/D to keep integrated optical depth invariant across 32^3, 48^3, and 64^3!
  const volScale = Math.min(1.0, Math.sqrt(32 / D));

  if (vertexStretchCore) {
    // 1. Sparse Vertex/Crease + BCC Stretched Surface Skin: keep sharp polyhedral vertices/edges
    //    plus a 1-in-4 Body-Centered Cubic (BCC) anchor lattice stretched 2.3x along the tangent plane!
    const invOne2 = 1 / (GOLDEN_SPLAT_ONE * GOLDEN_SPLAT_ONE);
    for (let z = 0; z < D; z++) {
      for (let y = 0; y < D; y++) {
        for (let x = 0; x < D; x++) {
          const idx = (z * D + y) * D + x;
          if (!activeMask[idx]) continue;
          const off = idx * VOXEL_CHANNELS;
          const d = data[off + 3];
          if (d < 225) continue; // Volumetrics handled below via normal superduction
          consumed[idx] = 1;

          const mnx = normals[idx * 3 + 0], mny = normals[idx * 3 + 1], mnz = normals[idx * 3 + 2];
          let minDot = 1.0;
          let surfNeighbors = 0;
          const nbs = [
            [x - 1, y, z], [x + 1, y, z],
            [x, y - 1, z], [x, y + 1, z],
            [x, y, z - 1], [x, y, z + 1]
          ];
          for (let k = 0; k < 6; k++) {
            const nxCell = nbs[k][0], nyCell = nbs[k][1], nzCell = nbs[k][2];
            if (nxCell < 0 || nxCell >= D || nyCell < 0 || nyCell >= D || nzCell < 0 || nzCell >= D) continue;
            const nIdx = (nzCell * D + nyCell) * D + nxCell;
            if (activeMask[nIdx] && data[nIdx * VOXEL_CHANNELS + 3] >= 225) {
              surfNeighbors++;
              const dot = (mnx * normals[nIdx * 3 + 0] + mny * normals[nIdx * 3 + 1] + mnz * normals[nIdx * 3 + 2]) * invOne2;
              if (dot < minDot) minDot = dot;
            }
          }
          const isVertexOrCrease = minDot < 0.32 || surfNeighbors === 0;
          const onSparseAnchor = ((x * 3 + y * 5 + z * 7) % 6) === 0;
          if (!isVertexOrCrease && !onSparseAnchor) continue;

          const stretchScale = isVertexOrCrease ? 1.95 : 2.65;
          splats.push({
            wx: Math.round((x - half) * cellWorld),
            wy: Math.round((y - half) * cellWorld),
            wz: Math.round((z - half) * cellWorld),
            radius: Math.round(cellWorld * stretchScale),
            r: data[off + 0],
            g: data[off + 1],
            b: data[off + 2],
            opacity: GOLDEN_SPLAT_ONE,
            emissive: data[off + 4],
            roughness: data[off + 5],
            nx: mnx,
            ny: mny,
            nz: mnz,
            aniso: 1,
            tier: 0,
            coreVib: 0
          });
        }
      }
    }

    // 2. Thick Vibrating Interior Core: 4x4x4 superducted deep-interior mass blobs
    for (let bz = 0; bz < D; bz += 4) {
      for (let by = 0; by < D; by += 4) {
        for (let bx = 0; bx < D; bx += 4) {
          let count = 0;
          let rSum = 0, gSum = 0, bSum = 0, eSum = 0;
          let cxSum = 0, cySum = 0, czSum = 0;
          for (let dz = 0; dz < 4 && bz + dz < D; dz++) {
            for (let dy = 0; dy < 4 && by + dy < D; dy++) {
              for (let dx = 0; dx < 4 && bx + dx < D; dx++) {
                const x = bx + dx, y = by + dy, z = bz + dz;
                const idx = (z * D + y) * D + x;
                if (!interiorMask[idx]) continue;
                const off = idx * VOXEL_CHANNELS;
                count++;
                rSum += data[off + 0];
                gSum += data[off + 1];
                bSum += data[off + 2];
                eSum += data[off + 4];
                cxSum += x; cySum += y; czSum += z;
              }
            }
          }
          if (count >= 6) {
            splats.push({
              wx: Math.round(((cxSum / count) - half) * cellWorld),
              wy: Math.round(((cySum / count) - half) * cellWorld),
              wz: Math.round(((czSum / count) - half) * cellWorld),
              radius: Math.round(cellWorld * 3.35),
              r: clamp(Math.round((rSum / count) * 0.94), 0, 255),
              g: clamp(Math.round((gSum / count) * 0.90), 0, 255),
              b: clamp(Math.round((bSum / count) * 0.96), 0, 255),
              opacity: Math.round(GOLDEN_SPLAT_ONE * 0.88),
              emissive: clamp(Math.round((eSum / count) + 38), 0, 255),
              roughness: 180,
              nx: 0,
              ny: GOLDEN_SPLAT_ONE,
              nz: 0,
              aniso: 0,
              tier: 1,
              coreVib: 1
            });
          }
        }
      }
    }
  }

  if (superductThreshold > 0) {
    for (let bz = 0; bz + 1 < D; bz += 2) {
      for (let by = 0; by + 1 < D; by += 2) {
        for (let bx = 0; bx + 1 < D; bx += 2) {
          const members = [];
          let rMin = 255, rMax = 0, gMin = 255, gMax = 0, bMin = 255, bMax = 0;
          let dSum = 0, rSum = 0, gSum = 0, bSum = 0, eSum = 0, roughSum = 0;
          let nxSum = 0, nySum = 0, nzSum = 0;
          let cxSum = 0, cySum = 0, czSum = 0;
          let nRefX = 0, nRefY = 0, nRefZ = 0;
          let maxNormSpread = 0;

          for (let dz = 0; dz < 2; dz++) {
            for (let dy = 0; dy < 2; dy++) {
              for (let dx = 0; dx < 2; dx++) {
                const x = bx + dx, y = by + dy, z = bz + dz;
                const idx = (z * D + y) * D + x;
                if (!activeMask[idx] || consumed[idx]) continue;
                const off = idx * VOXEL_CHANNELS;
                const r = data[off], g = data[off + 1], b = data[off + 2];
                const d = data[off + 3], e = data[off + 4], ro = data[off + 5];
                const mnx = normals[idx * 3 + 0], mny = normals[idx * 3 + 1], mnz = normals[idx * 3 + 2];
                if (members.length === 0) {
                  nRefX = mnx; nRefY = mny; nRefZ = mnz;
                } else if (d >= 225) {
                  const dot = (mnx * nRefX + mny * nRefY + mnz * nRefZ) / (GOLDEN_SPLAT_ONE * GOLDEN_SPLAT_ONE);
                  const nDiff = (1 - dot) * 48;
                  if (nDiff > maxNormSpread) maxNormSpread = nDiff;
                }
                members.push(idx);
                if (r < rMin) rMin = r; if (r > rMax) rMax = r;
                if (g < gMin) gMin = g; if (g > gMax) gMax = g;
                if (b < bMin) bMin = b; if (b > bMax) bMax = b;
                rSum += r * d; gSum += g * d; bSum += b * d;
                dSum += d; eSum += e; roughSum += ro;
                nxSum += mnx; nySum += mny; nzSum += mnz;
                cxSum += x * d; cySum += y * d; czSum += z * d;
              }
            }
          }

          const spread = Math.max(rMax - rMin, gMax - gMin, bMax - bMin, maxNormSpread);
          if (members.length >= 3 && spread <= superductThreshold && dSum > 0) {
            for (const m of members) consumed[m] = 1;
            const nLen = Math.hypot(nxSum, nySum, nzSum) || 1;
            const avgD = dSum / members.length;
            const isVolumetric = avgD < 225;
            const radiusScale = isVolumetric ? 1.85 : Math.min(1.62, 0.96 + 0.13 * members.length);
            splats.push({
              wx: Math.round(((cxSum / dSum) - half) * cellWorld),
              wy: Math.round(((cySum / dSum) - half) * cellWorld),
              wz: Math.round(((czSum / dSum) - half) * cellWorld),
              radius: Math.round(cellWorld * radiusScale),
              r: Math.round(rSum / dSum),
              g: Math.round(gSum / dSum),
              b: Math.round(bSum / dSum),
              opacity: clamp(Math.round((avgD / 255) * GOLDEN_SPLAT_ONE * (isVolumetric ? 0.72 * volScale : 1.0)), 32, GOLDEN_SPLAT_ONE),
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
          radius: Math.round(cellWorld * (isVolumetric ? 1.68 : 1.04)),
          r: data[off + 0],
          g: data[off + 1],
          b: data[off + 2],
          opacity: clamp(Math.round((d / 255) * GOLDEN_SPLAT_ONE * (isVolumetric ? 0.56 * (32 / D) : 1.0)), 24, GOLDEN_SPLAT_ONE),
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
  if (p <= 8) return FIB_I32[8];
  if (p <= 16) return FIB_I32[10];
  if (p <= 32) return FIB_I32[11];
  return FIB_I32[13];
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

function dequantxMid(q, p) {
  const hi = dequantx(q, p);
  const lo = q > 0 ? dequantx(q - 1, p) : 0;
  return 0.5 * (lo + hi);
}

/**
 * Encodes a Golden-Gaussian splat cloud into a compact, lossy `'11'`-delimited Fibonacci
 * wire packet. When `useH4Lattice` is true, 4D position-radius AND 4D appearance `(R,G,B,Opacity)`
 * are quantized directly onto the 24-cell Hurwitz `D_4^+` lattice (preserving the half-integer
 * `(0.5, 0.5, 0.5, 0.5)` Hurwitz coset bit end-to-end without scalar re-snapping).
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

  const SYMS_PER_SPLAT = 11;
  const streamSyms = new Int32Array(N * SYMS_PER_SPLAT);
  const featureBins16 = new Int32Array(16);

  let prevX = 0, prevY = 0, prevZ = 0, prevRad = 6;
  let prevR = 0, prevG = 0, prevB = 0, prevOp = 0, prevEm = 0;
  const normBook = getFibonacciSphereCodebook(normalCodebookSizeForRungs(p));

  for (let i = 0; i < N; i++) {
    const s = splats[i];
    const fx = (s.wx + bound) / posStep;
    const fy = (s.wy + bound) / posStep;
    const fz = (s.wz + bound) / posStep;
    const fRad = Math.max(1, s.radius / posStep);

    const rNorm = clamp(s.r / 256, 0, 0.999999);
    const gNorm = clamp(s.g / 256, 0, 0.999999);
    const bNorm = clamp(s.b / 256, 0, 0.999999);
    const oNorm = clamp(s.opacity / (GOLDEN_SPLAT_ONE + 1), 0, 0.999999);

    const rqRaw = quantxIndex(rNorm, p);
    const gqRaw = quantxIndex(gNorm, p);
    const bqRaw = quantxIndex(bNorm, p);
    const oqRaw = quantxIndex(oNorm, p);

    let qx, qy, qz, qRad, rq, gq, bq, oq;
    let posHalfCoset = 0;
    let colHalfCoset = 0;

    if (useH4Lattice) {
      // True 4D Hurwitz D4+ lattice projection on spatial (x, y, z, rad) and appearance (rq, gq, bq, oq)
      const hp = projectH4Lattice([fx, fy, fz, fRad]);
      posHalfCoset = hp.coset === 'half' ? 1 : 0;
      qx = Math.round(hp.latticePoint[0] - (posHalfCoset ? 0.5 : 0));
      qy = Math.round(hp.latticePoint[1] - (posHalfCoset ? 0.5 : 0));
      qz = Math.round(hp.latticePoint[2] - (posHalfCoset ? 0.5 : 0));
      qRad = Math.max(1, Math.round(hp.latticePoint[3] - (posHalfCoset ? 0.5 : 0)));

      const hc = projectH4Lattice([rqRaw, gqRaw, bqRaw, oqRaw]);
      colHalfCoset = hc.coset === 'half' ? 1 : 0;
      rq = clamp(Math.round(hc.latticePoint[0] - (colHalfCoset ? 0.5 : 0)), 0, p - 1);
      gq = clamp(Math.round(hc.latticePoint[1] - (colHalfCoset ? 0.5 : 0)), 0, p - 1);
      bq = clamp(Math.round(hc.latticePoint[2] - (colHalfCoset ? 0.5 : 0)), 0, p - 1);
      oq = clamp(Math.round(hc.latticePoint[3] - (colHalfCoset ? 0.5 : 0)), 0, p - 1);
    } else {
      qx = Math.round(fx);
      qy = Math.round(fy);
      qz = Math.round(fz);
      qRad = Math.max(1, Math.round(fRad));
      rq = Math.max(0, rqRaw);
      gq = Math.max(0, gqRaw);
      bq = Math.max(0, bqRaw);
      oq = Math.max(0, oqRaw);
    }

    const eq = Math.max(0, quantxIndex(clamp(s.emissive / 256, 0, 0.999999), Math.max(4, p >> 1)));
    const nIdx = quantizeNormalIdx(s.nx, s.ny, s.nz, normBook);
    const roughQ2 = clamp(Math.round((s.roughness ?? 128) / 64), 0, 3);
    const flags = ((s.coreVib ? 1 : 0) << 6) | (posHalfCoset << 5) | (colHalfCoset << 4) | (roughQ2 << 2) | ((s.tier & 1) << 1) | (s.aniso & 1);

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

  const latentSpectrum16 = Int32Array.from(featureBins16, (v) => Math.round(v / Math.max(1, N >> 4)));
  fwhtFibonacciInt32(latentSpectrum16, 2);

  const entropy = encodeFibonacciStream(streamSyms, { signed: true });
  const wireBytes = entropy.words.byteLength + 32;
  const rawVoxelBytes = ingested.rawVoxelBytes || (32 * 32 * 32 * VOXEL_CHANNELS);

  return {
    splatCount: N,
    quantLevels: p,
    posQuantStep: posStep,
    useH4Lattice: Boolean(useH4Lattice),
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

function dequantxFractional(qFloat, p) {
  const q0 = clamp(Math.floor(qFloat), 0, p - 1);
  const q1 = clamp(q0 + 1, 0, p - 1);
  const frac = qFloat - Math.floor(qFloat);
  const v0 = dequantxMid(q0, p);
  const v1 = dequantxMid(q1, p);
  return v0 + (v1 - v0) * frac;
}

/**
 * Reconstructs Golden-Gaussian splats from an `'11'`-delimited wire packet.
 * When `neuralImprint` is enabled, runs 3D Spatial Neighbor Non-Shrinking Taubin/Biharmonic
 * `(Attn - I)^2` Surface Position + Normal + Appearance Fairing gated by `GoldenBoltzmann` +
 * `GoldenKAN` crease detection — visibly relaxing cubic voxel stair-steps onto smooth curved
 * manifolds while preserving sharp crystal facets and pillar edges.
 */
export function decodeGoldenGaussianWire(packet, {
  neuralImprint = true,
  biharmonicAlpha = 0.42
} = {}) {
  const { splatCount: N, quantLevels: p, posQuantStep: posStep, words, symbolCount, bitLength, useH4Lattice = false } = packet;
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

    const posOff = (useH4Lattice && ((flags >> 5) & 1)) ? 0.5 : 0;
    const colOff = (useH4Lattice && ((flags >> 4) & 1)) ? 0.5 : 0;
    const nVec = normBook[nIdx];
    const roughQ2 = (flags >> 2) & 3;
    const isAniso = flags & 1;
    const isCoreVib = (flags >> 6) & 1;
    const rawOp = clamp(Math.round(dequantxFractional(oq + colOff, p) * GOLDEN_SPLAT_ONE), 48, GOLDEN_SPLAT_ONE);

    splats[i] = {
      wx: Math.round((qx + posOff) * posStep - bound),
      wy: Math.round((qy + posOff) * posStep - bound),
      wz: Math.round((qz + posOff) * posStep - bound),
      radius: Math.max(36, Math.round((qRad + posOff * 0.5) * posStep)),
      r: clamp(Math.round(dequantxFractional(rq + colOff, p) * 255), 0, 255),
      g: clamp(Math.round(dequantxFractional(gq + colOff, p) * 255), 0, 255),
      b: clamp(Math.round(dequantxFractional(bq + colOff, p) * 255), 0, 255),
      opacity: (isAniso && oq >= p - 2) ? GOLDEN_SPLAT_ONE : rawOp,
      emissive: eq === 0 ? 0 : clamp(Math.round(dequantxMid(eq, emisP) * 255), 0, 255),
      roughness: roughQ2 * 64 + 28,
      nx: nVec[0],
      ny: nVec[1],
      nz: nVec[2],
      aniso: isAniso,
      tier: (flags >> 1) & 1,
      coreVib: isCoreVib
    };
  }

  // 3D Spatial Neighbor Non-Shrinking Biharmonic / Taubin Surface Fairing + Boltzmann-KAN Crease Gate
  if (neuralImprint && N > 8) {
    const bm = new GoldenBoltzmann(8, 16, { seed: 233, backend: 'cpu' });
    const vis8 = new Uint8Array(8);

    // Compute median surface splat radius to set the 3D spatial bucket scale
    let sumRad = 0, surfCount = 0;
    for (let i = 0; i < N; i++) {
      if (splats[i].aniso === 1) { sumRad += splats[i].radius; surfCount++; }
    }
    const avgRad = surfCount > 0 ? sumRad / surfCount : 220;
    const cellSz = Math.max(96, Math.round(avgRad * 2.15));
    const buckets = new Map();
    const keyOf = (bx, by, bz) => ((bx + 512) << 20) | ((by + 512) << 10) | (bz + 512);

    for (let i = 0; i < N; i++) {
      if (splats[i].aniso !== 1) continue;
      const k = keyOf(Math.floor(splats[i].wx / cellSz), Math.floor(splats[i].wy / cellSz), Math.floor(splats[i].wz / cellSz));
      let arr = buckets.get(k);
      if (!arr) { arr = []; buckets.set(k, arr); }
      arr.push(i);
    }

    // Precompute neighbor normal-plane displacement Laplacian: h_i = sum_j w_ij * dot(p_j - p_i, n_i)
    const lapDisp = new Float64Array(N);
    const smoothedNX = new Float64Array(N);
    const smoothedNY = new Float64Array(N);
    const smoothedNZ = new Float64Array(N);
    const rLap = new Float64Array(N);
    const gLap = new Float64Array(N);
    const bLap = new Float64Array(N);
    const creaseGate = new Float64Array(N);
    const reach2 = (cellSz * 1.38) * (cellSz * 1.38);
    const invOne = 1 / GOLDEN_SPLAT_ONE;
    const invOne2 = invOne * invOne;

    for (let i = 0; i < N; i++) {
      const si = splats[i];
      if (si.aniso !== 1) continue;
      const bx = Math.floor(si.wx / cellSz);
      const by = Math.floor(si.wy / cellSz);
      const bz = Math.floor(si.wz / cellSz);

      let wSum = 0;
      let hAcc = 0;
      let nxAcc = si.nx * 1.25;
      let nyAcc = si.ny * 1.25;
      let nzAcc = si.nz * 1.25;
      let rAcc = 0, gAcc = 0, bAcc = 0;
      let minDot = 1.0;

      for (let dz = -1; dz <= 1; dz++) {
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            const cell = buckets.get(keyOf(bx + dx, by + dy, bz + dz));
            if (!cell) continue;
            for (let m = 0; m < cell.length; m++) {
              const j = cell[m];
              if (j === i) continue;
              const sj = splats[j];
              const ddx = sj.wx - si.wx;
              const ddy = sj.wy - si.wy;
              const ddz = sj.wz - si.wz;
              const d2 = ddx * ddx + ddy * ddy + ddz * ddz;
              if (d2 > reach2) continue;
              const nDot = (si.nx * sj.nx + si.ny * sj.ny + si.nz * sj.nz) * invOne2;
              if (nDot < minDot) minDot = nDot;
              // Bilateral normal-aware weight: preserves hard >55 deg crystal/plinth creases
              if (nDot < 0.42) continue;
              const w = (1 - d2 / (reach2 * 1.05)) * (nDot * nDot);
              const projN = (ddx * si.nx + ddy * si.ny + ddz * si.nz) * invOne;
              hAcc += w * projN;
              nxAcc += w * sj.nx;
              nyAcc += w * sj.ny;
              nzAcc += w * sj.nz;
              rAcc += w * (sj.r - si.r);
              gAcc += w * (sj.g - si.g);
              bAcc += w * (sj.b - si.b);
              wSum += w;
            }
          }
        }
      }

      if (wSum > 0.15) {
        lapDisp[i] = hAcc / wSum;
        rLap[i] = rAcc / wSum;
        gLap[i] = gAcc / wSum;
        bLap[i] = bAcc / wSum;
        const nl = Math.hypot(nxAcc, nyAcc, nzAcc) || 1;
        smoothedNX[i] = (nxAcc / nl) * GOLDEN_SPLAT_ONE;
        smoothedNY[i] = (nyAcc / nl) * GOLDEN_SPLAT_ONE;
        smoothedNZ[i] = (nzAcc / nl) * GOLDEN_SPLAT_ONE;

        // KAN + Boltzmann crease gate: high when neighborhood normals agree (staircase on smooth surface),
        // drops near sharp polyhedral edges where minDot < 0.35
        const creaseU = clamp(Math.round(Math.max(0, 0.75 - minDot) * 2584), 0, 2584);
        const kanSalience = evalGoldenKanSpline(creaseU);
        const lum = (si.r * 5 + si.g * 8 + si.b * 3) >> 4;
        for (let bit = 0; bit < 8; bit++) vis8[bit] = (lum >> bit) & 1;
        const inh = bm.inhibitLocalPeaks(vis8, { gateThresh: 1 });
        creaseGate[i] = clamp(1 - kanSalience / (GOLDEN_SPLAT_ONE * 1.65), 0.12, 1.0) * (inh.h[0] ? 0.94 : 1.0);
      }
    }

    // Second pass: non-shrinking biharmonic correction (lambda * lap - mu * bilap) along normal
    const lambda = clamp(biharmonicAlpha, 0.05, 0.75);
    const mu = lambda * 0.46;
    for (let i = 0; i < N; i++) {
      const si = splats[i];
      if (si.aniso !== 1 || creaseGate[i] <= 0) continue;
      const bx = Math.floor(si.wx / cellSz);
      const by = Math.floor(si.wy / cellSz);
      const bz = Math.floor(si.wz / cellSz);
      let lap2Sum = 0, w2Sum = 0;
      for (let dz = -1; dz <= 1; dz++) {
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            const cell = buckets.get(keyOf(bx + dx, by + dy, bz + dz));
            if (!cell) continue;
            for (let m = 0; m < cell.length; m++) {
              const j = cell[m];
              if (j === i || creaseGate[j] <= 0) continue;
              const sj = splats[j];
              const d2 = (sj.wx - si.wx) ** 2 + (sj.wy - si.wy) ** 2 + (sj.wz - si.wz) ** 2;
              if (d2 > reach2) continue;
              const nDot = (si.nx * sj.nx + si.ny * sj.ny + si.nz * sj.nz) * invOne2;
              if (nDot < 0.5) continue;
              lap2Sum += (lapDisp[j] - lapDisp[i]);
              w2Sum += 1;
            }
          }
        }
      }
      const biDisp = w2Sum > 0 ? lap2Sum / w2Sum : 0;
      const gate = creaseGate[i];
      const shift = clamp((lambda * lapDisp[i] - mu * biDisp) * gate, -si.radius * 0.58, si.radius * 0.58);
      si.wx = Math.round(si.wx + shift * si.nx * invOne);
      si.wy = Math.round(si.wy + shift * si.ny * invOne);
      si.wz = Math.round(si.wz + shift * si.nz * invOne);

      // Blend quantized codebook normal toward smooth local manifold normal
      const nBlend = 0.68 * gate;
      const bnx = si.nx * (1 - nBlend) + smoothedNX[i] * nBlend;
      const bny = si.ny * (1 - nBlend) + smoothedNY[i] * nBlend;
      const bnz = si.nz * (1 - nBlend) + smoothedNZ[i] * nBlend;
      const bLen = Math.hypot(bnx, bny, bnz) || 1;
      si.nx = Math.round((bnx / bLen) * GOLDEN_SPLAT_ONE);
      si.ny = Math.round((bny / bLen) * GOLDEN_SPLAT_ONE);
      si.nz = Math.round((bnz / bLen) * GOLDEN_SPLAT_ONE);

      // De-stairstep quantized RGB bands on smooth surfaces
      const cGain = 0.30 * gate;
      si.r = clamp(Math.round(si.r + rLap[i] * cGain), 0, 255);
      si.g = clamp(Math.round(si.g + gLap[i] * cGain), 0, 255);
      si.b = clamp(Math.round(si.b + bLap[i] * cGain), 0, 255);
    }
  }

  return splats;
}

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
    const nx8 = clamp(Math.round((s.nx * 127) / GOLDEN_SPLAT_ONE), -127, 127) & 255;
    const ny8 = clamp(Math.round((s.ny * 127) / GOLDEN_SPLAT_ONE), -127, 127) & 255;
    const nz8 = clamp(Math.round((s.nz * 127) / GOLDEN_SPLAT_ONE), -127, 127) & 255;
    const flags8 = ((s.coreVib ? 1 : 0) << 2) | ((s.tier & 1) << 1) | (s.aniso & 1);
    u32[off + 6] = (nx8 | (ny8 << 8) | (nz8 << 16) | (flags8 << 24)) >>> 0;
    buf[off + 7] = s.roughness | 0;
  }
  return buf;
}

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
// PURE-INTEGER WEBGPU HYBRID RAYTRACE + GOLDEN-BELL SPLAT SHADERS (ZERO f32!)
// ============================================================================

export const GOLDEN_GAUSSIAN_SPLAT_WGSL = /* wgsl */ `
struct RenderUniforms {
  width: u32,
  height: u32,
  tiles_x: u32,
  tiles_y: u32,
  splat_count: u32,
  voxel_dim: u32,
  view_mode: u32,           // 0=Shaded, 1=Subductive LOD, 2=Tile Heatmap, 3=gLog Depth
  enable_subduct_lod: u32,  // 1=Split coarse F_n -> F_{n-1} + F_{n-2} close up
  lod_px_thresh: i32,       // Base screen radius threshold in pixels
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
  hybrid_mode: u32,         // 1=Analytical Crisp Raytrace + Volumetric Golden Diffusion
  scene_phase_pack: u32,    // bits 0..7=scene_id, bits 8..17=seed_phase (0..1023)
  bell_freq: i32,           // 0..48 Ringing Golden-Bell radial oscillator frequency
  bell_amp: i32,            // 0..2584 Ringing Golden-Bell amplitude & negative side-lobe gain
  bell_delta: i32,          // -160..+200 radial center offset for Ringing Golden-Bell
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
  tile_bounds: u32,  // min_tx(8) | max_tx(8) | min_ty(8) | max_ty(8)
  active_flags: u32, // bit0=active, bit1=subduct_child, bit2=aniso, bit3=opaque_occl, bits8..31=slab_thick
};

const FIB: array<u32, 35> = array<u32, 35>(
  0u, 1u, 1u, 2u, 3u, 5u, 8u, 13u, 21u, 34u,
  55u, 89u, 144u, 233u, 377u, 610u, 987u, 1597u, 2584u, 4181u,
  6765u, 10946u, 17711u, 28657u, 46368u, 75025u, 121393u, 196418u, 317811u, 514229u,
  832040u, 1346269u, 2178309u, 3524578u, 5702887u
);

const ONE: i32 = 2584;
const ONE_U: u32 = 2584u;
const FIB_MAJ: i32 = 1597;
const FIB_MIN: i32 = 987;
const FOCAL: i32 = 4181;
const GLOG_SUB: u32 = 252u;
const GLOG_ONE: u32 = 4536u;
const MAX_PER_TILE: u32 = 1024u;
const SCENE_SCALE: i32 = 5060; // Matches voxel grid [-1..+1] -> ~[-5060..+5060]
const INF_DEPTH: u32 = 0x7FFFFFFFu;

@group(0) @binding(0) var<uniform> u: RenderUniforms;
@group(0) @binding(1) var<storage, read> in_splats: array<InputSplat>;
@group(0) @binding(2) var<storage, read_write> proj_splats: array<ProjSplat>;
@group(0) @binding(3) var<storage, read_write> tile_counts: array<atomic<u32>>;
@group(0) @binding(4) var<storage, read_write> tile_entries: array<vec2<u32>>;
@group(0) @binding(5) var<storage, read_write> framebuffer: array<u32>;
@group(0) @binding(6) var<storage, read_write> tile_opaque_z: array<atomic<u32>>;
@group(0) @binding(7) var<storage, read_write> hybrid_rgbd: array<vec2<u32>>; // .x = rgba, .y = vz_depth
@group(0) @binding(8) var<storage, read> mirror_voxels: array<u32>; // [0]=cols|(rows<<16), [1..]=packed RGBA 1xNxM cubes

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

fn safe_div_fp(num: i32, den: i32) -> i32 {
  if (den == 0) { return 0; }
  let q: i32 = num / den;
  let r: i32 = num - q * den;
  return q * ONE + (r * ONE) / den;
}

// Pure-integer quarter-wave parabolic cosine over phase in [0..1023] -> [-ONE..+ONE]
fn icos_1024(phase_in: i32) -> i32 {
  let p: u32 = u32(phase_in) & 1023u;
  let h: u32 = select(p, 1024u - p, p > 512u); // 0..512
  let neg: bool = h > 256u;
  let q: i32 = select(i32(h), i32(512u - h), neg); // 0..256 (0 at peak, 256 at zero)
  let mag: i32 = (((256 - q) * (256 + q)) >> 8) * ONE / 256;
  return select(mag, -mag, neg);
}

fn isin_1024(phase_in: i32) -> i32 {
  return icos_1024(phase_in - 256);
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

fn gexp_neg_q(q_dist: u32) -> i32 {
  if (q_dist >= GLOG_ONE) { return 0; }
  let r: u32 = clamp(u.band_res, 1u, GLOG_SUB);
  var q_quant: u32 = q_dist;
  if (r < 64u) {
    // Amplify Golden harmonic terrace bands so R=1..48 visibly contours lobe & radiance envelopes
    let step: u32 = max(1u, (GLOG_SUB * 2u) / r);
    q_quant = (q_dist / step) * step;
  } else if (r < GLOG_SUB) {
    let step: u32 = max(1u, GLOG_SUB / r);
    q_quant = (q_dist / step) * step;
  }
  return i32(min(ONE_U, gexp_q(GLOG_ONE - min(GLOG_ONE, q_quant))));
}

fn quantize_channel_glog(c_in: i32) -> i32 {
  let c: u32 = u32(clamp(c_in, 0, 255));
  let r: u32 = clamp(u.band_res, 1u, GLOG_SUB);
  if (r >= 48u || c == 0u) { return i32(c); }
  // Map 0..255 -> 0..2584, quantize in Base-Phi gLog space at band_res, and invert!
  let scaled: u32 = max(1u, (c * ONE_U) / 255u);
  let q: u32 = glog_q(scaled);
  let rec: u32 = (gexp_q(q) * 255u) / ONE_U;
  return clamp(i32(rec), 0, 255);
}

fn golden_spec(ndh: i32, power: u32) -> i32 {
  if (ndh <= 0 || power == 0u) { return 0; }
  let q: u32 = glog_q(u32(min(ndh, ONE)));
  let delta: u32 = select(0u, GLOG_ONE - q, q < GLOG_ONE);
  let scaled: u32 = delta * power;
  if (scaled >= GLOG_ONE) { return 0; }
  return i32(min(ONE_U, gexp_q(GLOG_ONE - scaled)));
}

fn shade_analytical_point(
  wx: i32, wy: i32, wz: i32,
  nx: i32, ny: i32, nz: i32,
  rdx: i32, rdy: i32, rdz: i32,
  base_r: i32, base_g: i32, base_b: i32,
  emis: i32, roughness: i32, in_shadow: bool
) -> vec3<i32> {
  let lx_s: i32 = (u.light_x - wx) >> 3;
  let ly_s: i32 = (u.light_y - wy) >> 3;
  let lz_s: i32 = (u.light_z - wz) >> 3;
  let l_len: i32 = max(1, i32(isqrt_u32(u32(lx_s * lx_s + ly_s * ly_s + lz_s * lz_s))));
  let ldx: i32 = (lx_s * ONE) / l_len;
  let ldy: i32 = (ly_s * ONE) / l_len;
  let ldz: i32 = (lz_s * ONE) / l_len;

  let ndl_raw: i32 = max(0, dot_fp(nx, ny, nz, ldx, ldy, ldz));
  let shadow_mul: i32 = select(ONE, 680, in_shadow);
  let ndl: i32 = (ndl_raw * shadow_mul) / ONE;
  let hemi: i32 = 660 + ((ny + ONE) * 310) / (2 * ONE);
  let diff_gain: i32 = hemi + (ndl * 1980) / ONE;

  let hx_r: i32 = (ldx - rdx) >> 2;
  let hy_r: i32 = (ldy - rdy) >> 2;
  let hz_r: i32 = (ldz - rdz) >> 2;
  let h_len: i32 = max(1, i32(isqrt_u32(u32(hx_r * hx_r + hy_r * hy_r + hz_r * hz_r))) << 2);
  let ndh: i32 = max(0, dot_fp(nx, ny, nz, ((ldx - rdx) * (ONE / 2)) / h_len * 2, ((ldy - rdy) * (ONE / 2)) / h_len * 2, ((ldz - rdz) * (ONE / 2)) / h_len * 2));
  let spec_pow: u32 = select(u.spec_power, u.spec_power * 2u, roughness < 50);
  let spec_raw: i32 = (golden_spec(ndh, spec_pow) * max(24, 255 - roughness)) / 255;
  let spec_s: i32 = select(spec_raw, spec_raw >> 3, in_shadow);

  // Subtle Fresnel rim for smooth spheres & crystal facets
  let ndv: i32 = clamp(-dot_fp(nx, ny, nz, rdx, rdy, rdz), 0, ONE);
  let fres: i32 = ((ONE - ndv) * (ONE - ndv)) / ONE;
  let rim: i32 = (fres * max(0, 140 - roughness)) / 512;

  let r_out: i32 = clamp((base_r * diff_gain) / ONE + (spec_s * 240) / ONE + (emis * 175) / 255 + (rim * 120) / ONE, 0, 255);
  let g_out: i32 = clamp((base_g * diff_gain) / ONE + (spec_s * 230) / ONE + (emis * 175) / 255 + (rim * 175) / ONE, 0, 255);
  let b_out: i32 = clamp((base_b * diff_gain) / ONE + (spec_s * 215) / ONE + (emis * 175) / 255 + (rim * 235) / ONE, 0, 255);
  return vec3<i32>(r_out, g_out, b_out);
}

fn intersect_aabb(
  rox: i32, roy: i32, roz: i32,
  rdx: i32, rdy: i32, rdz: i32,
  bmin: vec3<i32>, bmax: vec3<i32>
) -> vec4<i32> {
  var t_near: i32 = 120;
  var t_far: i32 = 90000;
  var n_axis: i32 = 0;
  var n_sign: i32 = 1;

  let ro = array<i32, 3>(rox, roy, roz);
  let rd = array<i32, 3>(rdx, rdy, rdz);
  let mn = array<i32, 3>(bmin.x, bmin.y, bmin.z);
  let mx = array<i32, 3>(bmax.x, bmax.y, bmax.z);

  for (var a: i32 = 0; a < 3; a = a + 1) {
    if (abs(rd[a]) < 6) {
      if (ro[a] < mn[a] || ro[a] > mx[a]) { return vec4<i32>(-1, 0, 0, 0); }
    } else {
      let t1: i32 = safe_div_fp(mn[a] - ro[a], rd[a]);
      let t2: i32 = safe_div_fp(mx[a] - ro[a], rd[a]);
      let t_lo: i32 = min(t1, t2);
      let t_hi: i32 = max(t1, t2);
      if (t_lo > t_near) {
        t_near = t_lo;
        n_axis = a;
        n_sign = select(1, -1, rd[a] > 0);
      }
      t_far = min(t_far, t_hi);
    }
  }
  if (t_near > t_far || t_far < 120) { return vec4<i32>(-1, 0, 0, 0); }
  let nx: i32 = select(0, n_sign * ONE, n_axis == 0);
  let ny: i32 = select(0, n_sign * ONE, n_axis == 1);
  let nz: i32 = select(0, n_sign * ONE, n_axis == 2);
  return vec4<i32>(t_near, nx, ny, nz);
}

// Cancellation-free 1x world-unit closest-approach ray-sphere intersection:
// eliminates >>3 quantization and b^2 - c truncation fuzz on silhouettes & normals!
fn intersect_sphere(
  rox: i32, roy: i32, roz: i32,
  rdx: i32, rdy: i32, rdz: i32,
  cx: i32, cy: i32, cz: i32, rad: i32
) -> i32 {
  let ox: i32 = rox - cx;
  let oy: i32 = roy - cy;
  let oz: i32 = roz - cz;
  let t_ca: i32 = -dot_fp(ox, oy, oz, rdx, rdy, rdz);
  if (t_ca + rad <= 120 || t_ca > 90000) { return -1; }
  let px: i32 = ox + (rdx * t_ca) / ONE;
  let py: i32 = oy + (rdy * t_ca) / ONE;
  let pz: i32 = oz + (rdz * t_ca) / ONE;
  if (abs(px) > rad + 32 || abs(py) > rad + 32 || abs(pz) > rad + 32) { return -1; }
  let d2: i32 = px * px + py * py + pz * pz;
  let disc: i32 = rad * rad - d2;
  if (disc < 0) { return -1; }
  let thc: i32 = i32(isqrt_u32(u32(disc)));
  let t0: i32 = t_ca - thc;
  if (t0 > 120) { return t0; }
  let t1: i32 = t_ca + thc;
  return select(-1, t1, t1 > 120);
}

// Cancellation-free 2D XZ cross-product / closest-approach cylinder intersection at full 1x precision:
// zero i32 overflow at any zoom AND zero b_half^2 staircase fuzz on fluted marble columns!
fn intersect_cylinder_y(
  rox: i32, roy: i32, roz: i32,
  rdx: i32, rdy: i32, rdz: i32,
  cx: i32, cz: i32, rad: i32, y_min: i32, y_max: i32
) -> vec4<i32> {
  var best_t: i32 = 90000;
  var bnx: i32 = 0; var bny: i32 = 0; var bnz: i32 = 0;

  let ox: i32 = rox - cx;
  let oz: i32 = roz - cz;
  let d2_xz: i32 = rdx * rdx + rdz * rdz;
  if (d2_xz > 4096) {
    let d_xz: i32 = max(1, i32(isqrt_u32(u32(d2_xz))));
    let ox_q: i32 = ox / d_xz; let ox_r: i32 = ox - ox_q * d_xz;
    let oz_q: i32 = oz / d_xz; let oz_r: i32 = oz - oz_q * d_xz;
    let cross_q: i32 = ox_q * rdz - oz_q * rdx + (ox_r * rdz - oz_r * rdx) / d_xz;
    if (abs(cross_q) <= rad) {
      let disc: i32 = rad * rad - cross_q * cross_q;
      let thc_xz: i32 = i32(isqrt_u32(u32(max(0, disc))));
      let s_ca: i32 = -(ox_q * rdx + oz_q * rdz + (ox_r * rdx + oz_r * rdz) / d_xz);
      let t0_cand: i32 = safe_div_fp(s_ca - thc_xz, d_xz);
      let t1_cand: i32 = safe_div_fp(s_ca + thc_xz, d_xz);
      let t_cand: i32 = select(t1_cand, t0_cand, t0_cand > 120);
      if (t_cand > 120 && t_cand < best_t) {
        let hy: i32 = roy + (rdy * t_cand) / ONE;
        if (hy >= y_min && hy <= y_max) {
          best_t = t_cand;
          let hx: i32 = ox + (rdx * t_cand) / ONE;
          let hz: i32 = oz + (rdz * t_cand) / ONE;
          bnx = (hx * ONE) / max(1, rad);
          bny = 0;
          bnz = (hz * ONE) / max(1, rad);
        }
      }
    }
  }
  // Top & bottom caps at full 1x precision
  if (abs(rdy) >= 8) {
    for (var cap: i32 = 0; cap < 2; cap = cap + 1) {
      let y_plane: i32 = select(y_min, y_max, cap == 1);
      let tc: i32 = safe_div_fp(y_plane - roy, rdy);
      if (tc > 120 && tc < best_t) {
        let hx: i32 = ox + (rdx * tc) / ONE;
        let hz: i32 = oz + (rdz * tc) / ONE;
        if (abs(hx) <= rad && abs(hz) <= rad && hx * hx + hz * hz <= rad * rad) {
          best_t = tc;
          bnx = 0;
          bny = select(-ONE, ONE, cap == 1);
          bnz = 0;
        }
      }
    }
  }
  if (best_t >= 90000) { return vec4<i32>(-1, 0, 0, 0); }
  return vec4<i32>(best_t, bnx, bny, bnz);
}

// Exact Cyrus-Beck intersection against the 24-facet convex crystal polytope:
// 0.62 * (|nx| + |0.85*ny| + |nz|) + 0.38 * max(|nx|, |0.85*ny|, |nz|) <= 0.52
fn intersect_24facet_crystal(
  rox: i32, roy: i32, roz: i32,
  rdx: i32, rdy: i32, rdz: i32
) -> vec4<i32> {
  var t_enter: i32 = 120;
  var t_exit: i32 = 90000;
  var enx: i32 = 0; var eny: i32 = ONE; var enz: i32 = 0;
  let rhs: i32 = 26 * SCENE_SCALE; // 131,560

  let perms = array<vec3<i32>, 3>(
    vec3<i32>(50, 26, 31),
    vec3<i32>(31, 43, 31),
    vec3<i32>(31, 26, 50)
  );
  for (var p_idx: u32 = 0u; p_idx < 3u; p_idx = p_idx + 1u) {
    let base_c: vec3<i32> = perms[p_idx];
    for (var oct: u32 = 0u; oct < 8u; oct = oct + 1u) {
      let sx: i32 = select(1, -1, (oct & 1u) != 0u);
      let sy: i32 = select(1, -1, (oct & 2u) != 0u);
      let sz: i32 = select(1, -1, (oct & 4u) != 0u);
      let ax: i32 = sx * base_c.x;
      let ay: i32 = sy * base_c.y;
      let az: i32 = sz * base_c.z;

      let num: i32 = rhs - (ax * rox + ay * roy + az * roz);
      let den: i32 = ax * rdx + ay * rdy + az * rdz;
      if (abs(den) < 64) {
        if (num < 0) { return vec4<i32>(-1, 0, 0, 0); }
      } else {
        let q: i32 = num / den;
        let rem: i32 = num - q * den;
        let t_plane: i32 = q * ONE + (rem * ONE) / den;
        if (den < 0) {
          if (t_plane > t_enter) {
            t_enter = t_plane;
            enx = ax; eny = ay; enz = az;
          }
        } else {
          if (t_plane < t_exit) {
            t_exit = t_plane;
          }
        }
        if (t_enter > t_exit) { return vec4<i32>(-1, 0, 0, 0); }
      }
    }
  }
  if (t_exit < 120) { return vec4<i32>(-1, 0, 0, 0); }
  let nl: i32 = max(1, i32(isqrt_u32(u32(enx * enx + eny * eny + enz * enz))));
  // Pack thickness in high bits or return normal; caller recomputes exit thickness cheaply if needed
  return vec4<i32>(t_enter, (enx * ONE) / nl, (eny * ONE) / nl, (enz * ONE) / nl);
}

fn sdf_torus(wx: i32, wy: i32, wz: i32) -> i32 {
  let r_xz: i32 = i32(isqrt_u32(u32((wx >> 2) * (wx >> 2) + (wz >> 2) * (wz >> 2)))) << 2;
  let dr: i32 = r_xz - 2834; // 0.56 * 5060
  let sy: i32 = (wy * 105) / 100;
  let tube: i32 = i32(isqrt_u32(u32((dr >> 2) * (dr >> 2) + (sy >> 2) * (sy >> 2)))) << 2;
  return tube - 1012; // 0.20 * 5060
}

fn intersect_torus_sdf(
  rox: i32, roy: i32, roz: i32,
  rdx: i32, rdy: i32, rdz: i32
) -> vec4<i32> {
  // Tight bounding box pre-check around the torus
  let bb: vec4<i32> = intersect_aabb(
    rox, roy, roz, rdx, rdy, rdz,
    vec3<i32>(-4000, -1200, -4000),
    vec3<i32>( 4000,  1200,  4000)
  );
  if (bb.x < 0) { return vec4<i32>(-1, 0, 0, 0); }
  var t: i32 = max(120, bb.x);
  var hit: bool = false;
  for (var st: i32 = 0; st < 40; st = st + 1) {
    let wx: i32 = rox + (rdx * t) / ONE;
    let wy: i32 = roy + (rdy * t) / ONE;
    let wz: i32 = roz + (rdz * t) / ONE;
    if (abs(wx) > 4200 || abs(wy) > 1350 || abs(wz) > 4200) {
      if (st > 4) { break; }
    }
    let d: i32 = sdf_torus(wx, wy, wz);
    if (d <= 6) {
      hit = true;
      break;
    }
    t = t + max(8, (d * 2380) / ONE);
    if (t > 45000) { break; }
  }
  if (!hit) { return vec4<i32>(-1, 0, 0, 0); }
  let hx: i32 = rox + (rdx * t) / ONE;
  let hy: i32 = roy + (rdy * t) / ONE;
  let hz: i32 = roz + (rdz * t) / ONE;
  let r_xz: i32 = max(1, i32(isqrt_u32(u32((hx >> 2) * (hx >> 2) + (hz >> 2) * (hz >> 2)))) << 2);
  let cx: i32 = (hx * 2834) / r_xz;
  let cz: i32 = (hz * 2834) / r_xz;
  let gx: i32 = (hx - cx) >> 2;
  let gy: i32 = ((hy * 110) / 100) >> 2;
  let gz: i32 = (hz - cz) >> 2;
  let gl: i32 = max(1, i32(isqrt_u32(u32(gx * gx + gy * gy + gz * gz))));
  return vec4<i32>(t, (gx * ONE) / gl, (gy * ONE) / gl, (gz * ONE) / gl);
}

var<workgroup> wg_tile_all_hit: atomic<u32>;
var<workgroup> wg_tile_max_vz: atomic<u32>;

@compute @workgroup_size(16, 16)
fn raytrace_analytical(
  @builtin(workgroup_id) wid: vec3<u32>,
  @builtin(local_invocation_id) lid: vec3<u32>,
  @builtin(local_invocation_index) lidx: u32
) {
  if (lidx == 0u) {
    atomicStore(&wg_tile_all_hit, 1u);
    atomicStore(&wg_tile_max_vz, 0u);
  }
  workgroupBarrier();

  let px_u: u32 = wid.x * 16u + lid.x;
  let py_u: u32 = wid.y * 16u + lid.y;
  let in_bounds: bool = (px_u < u.width) && (py_u < u.height);

  var hit_vz: u32 = INF_DEPTH;
  var packed_col: u32 = 0u;

  if (in_bounds) {
    let w_i: i32 = i32(u.width);
    let h_i: i32 = i32(u.height);
    let sx: i32 = ((i32(px_u) * 4 + 2 - w_i * 2) * ONE) / (h_i * 2);
    let sy: i32 = ((h_i * 2 - (i32(py_u) * 4 + 2)) * ONE) / (h_i * 2);

    let rx_raw: i32 = (sx * u.right_x + sy * u.up_x + FOCAL * u.fwd_x) / ONE;
    let ry_raw: i32 = (sx * u.right_y + sy * u.up_y + FOCAL * u.fwd_y) / ONE;
    let rz_raw: i32 = (sx * u.right_z + sy * u.up_z + FOCAL * u.fwd_z) / ONE;
    let r_len: i32 = max(1, i32(isqrt_u32(u32(rx_raw * rx_raw + ry_raw * ry_raw + rz_raw * rz_raw))));
    let rdx: i32 = (rx_raw * ONE) / r_len;
    let rdy: i32 = (ry_raw * ONE) / r_len;
    let rdz: i32 = (rz_raw * ONE) / r_len;

    let sky_t: i32 = (i32(py_u) * 256) / max(1, h_i);
    var final_r: i32 = select(14 + (sky_t * 14) / 256, 0, u.bg_mode == 1u);
    var final_g: i32 = select(19 + (sky_t * 20) / 256, 0, u.bg_mode == 1u);
    var final_b: i32 = select(30 + (sky_t * 32) / 256, 0, u.bg_mode == 1u);

    var best_t: i32 = 999999;
    var hnx: i32 = 0; var hny: i32 = ONE; var hnz: i32 = 0;
    var mat_r: i32 = 200; var mat_g: i32 = 200; var mat_b: i32 = 200;
    var mat_emis: i32 = 0; var mat_rough: i32 = 128;
    var prim_id: i32 = -1;
    let scene_id: u32 = u.scene_phase_pack & 255u;
    let seed_phase: i32 = i32((u.scene_phase_pack >> 8u) & 1023u);

    if (scene_id == 0u) {
      // 1. Lower stepped marble plinth
      let b1: vec4<i32> = intersect_aabb(u.cam_x, u.cam_y, u.cam_z, rdx, rdy, rdz, vec3<i32>(-4250, -5060, -4250), vec3<i32>(4250, -2631, 4250));
      if (b1.x > 0 && b1.x < best_t) {
        best_t = b1.x; hnx = b1.y; hny = b1.z; hnz = b1.w; prim_id = 1;
      }
      // 2. Upper gold-marble plinth
      let b2: vec4<i32> = intersect_aabb(u.cam_x, u.cam_y, u.cam_z, rdx, rdy, rdz, vec3<i32>(-3137, -2631, -3137), vec3<i32>(3137, -1822, 3137));
      if (b2.x > 0 && b2.x < best_t) {
        best_t = b2.x; hnx = b2.y; hny = b2.z; hnz = b2.w; prim_id = 2;
      }
      // 3. Four fluted Golden pillars
      for (var pk: u32 = 0u; pk < 4u; pk = pk + 1u) {
        let pcx: i32 = select(-2530, 2530, (pk & 1u) != 0u);
        let pcz: i32 = select(-2530, 2530, (pk & 2u) != 0u);
        let cyl: vec4<i32> = intersect_cylinder_y(u.cam_x, u.cam_y, u.cam_z, rdx, rdy, rdz, pcx, pcz, 658, -1822, 1822);
        if (cyl.x > 0 && cyl.x < best_t) {
          best_t = cyl.x; hnx = cyl.y; hny = cyl.z; hnz = cyl.w; prim_id = 3 + i32(pk);
        }
      }
      // 4. Central levitating Golden Sun Sphere
      let ts: i32 = intersect_sphere(u.cam_x, u.cam_y, u.cam_z, rdx, rdy, rdz, 0, -202, 0, 1467);
      if (ts > 0 && ts < best_t) {
        best_t = ts;
        let sx_w: i32 = u.cam_x + (rdx * ts) / ONE;
        let sy_w: i32 = u.cam_y + (rdy * ts) / ONE + 202;
        let sz_w: i32 = u.cam_z + (rdz * ts) / ONE;
        hnx = (sx_w * ONE) / 1467;
        hny = (sy_w * ONE) / 1467;
        hnz = (sz_w * ONE) / 1467;
        prim_id = 10;
      }

      if (prim_id > 0) {
        let wx: i32 = u.cam_x + (rdx * best_t) / ONE;
        let wy: i32 = u.cam_y + (rdy * best_t) / ONE;
        let wz: i32 = u.cam_z + (rdz * best_t) / ONE;
        if (prim_id == 1) {
          let chk: i32 = (((wx + 6000) / 1265) + ((wz + 6000) / 1265)) & 1;
          let sub: i32 = select(0, 18, chk != 0);
          mat_r = 198 - sub; mat_g = 188 - sub; mat_b = 168 - sub; mat_emis = 0; mat_rough = 120;
        } else if (prim_id == 2) {
          mat_r = 224; mat_g = 196; mat_b = 124; mat_emis = 12; mat_rough = 82;
        } else if (prim_id >= 3 && prim_id < 7) {
          // Smooth procedural column fluting
          let flute_ph: i32 = (hnx * 3 + hnz * 3) >> 2;
          let fl: i32 = (icos_1024(flute_ph) * 12) / ONE;
          mat_r = 214 + fl; mat_g = 206 + fl; mat_b = 188 + fl; mat_emis = 0; mat_rough = 95;
        } else {
          mat_r = 248; mat_g = 202; mat_b = 76; mat_emis = 74; mat_rough = 22;
        }

        // Analytical shadow ray toward directional light
        var shadow: bool = false;
        if (prim_id != 10) {
          let slx: i32 = (u.light_x - wx) >> 3;
          let sly: i32 = (u.light_y - wy) >> 3;
          let slz: i32 = (u.light_z - wz) >> 3;
          let sll: i32 = max(1, i32(isqrt_u32(u32(slx * slx + sly * sly + slz * slz))));
          let sdx: i32 = (slx * ONE) / sll;
          let sdy: i32 = (sly * ONE) / sll;
          let sdz: i32 = (slz * ONE) / sll;
          let ox: i32 = wx + (hnx * 36) / ONE;
          let oy: i32 = wy + (hny * 36) / ONE;
          let oz: i32 = wz + (hnz * 36) / ONE;
          if (intersect_sphere(ox, oy, oz, sdx, sdy, sdz, 0, -202, 0, 1467) > 0) { shadow = true; }
          if (!shadow && prim_id <= 2) {
            for (var spk: u32 = 0u; spk < 4u; spk = spk + 1u) {
              let spcx: i32 = select(-2530, 2530, (spk & 1u) != 0u);
              let spcz: i32 = select(-2530, 2530, (spk & 2u) != 0u);
              if (intersect_cylinder_y(ox, oy, oz, sdx, sdy, sdz, spcx, spcz, 658, -1822, 1822).x > 0) {
                shadow = true;
              }
            }
          }
        }
        let lit = shade_analytical_point(wx, wy, wz, hnx, hny, hnz, rdx, rdy, rdz, mat_r, mat_g, mat_b, mat_emis, mat_rough, shadow);
        final_r = lit.x; final_g = lit.y; final_b = lit.z;
      }
    } else if (scene_id == 1u) {
      // Exact 24-facet sapphire-emerald crystal polytope
      let cr: vec4<i32> = intersect_24facet_crystal(u.cam_x, u.cam_y, u.cam_z, rdx, rdy, rdz);
      if (cr.x > 0) {
        best_t = cr.x; hnx = cr.y; hny = cr.z; hnz = cr.w; prim_id = 20;
        let wx: i32 = u.cam_x + (rdx * best_t) / ONE;
        let wy: i32 = u.cam_y + (rdy * best_t) / ONE;
        let wz: i32 = u.cam_z + (rdz * best_t) / ONE;
        let ph: i32 = ((wx * 4 - wy * 3 + wz * 4) * 163) / SCENE_SCALE + seed_phase;
        let band: i32 = (ONE + icos_1024(ph)) >> 1; // 0..ONE
        mat_r = 52 + (82 * band) / ONE;
        mat_g = 172 + (74 * band) / ONE;
        mat_b = 252;
        let lit = shade_analytical_point(wx, wy, wz, hnx, hny, hnz, rdx, rdy, rdz, mat_r, mat_g, mat_b, 96, 16, false);
        // Internal chromatic refraction glow at crystal core
        let core_r: i32 = i32(isqrt_u32(u32((wx >> 3) * (wx >> 3) + (wy >> 3) * (wy >> 3) + (wz >> 3) * (wz >> 3)))) << 3;
        let inner_glow: i32 = clamp(2600 - core_r, 0, 2600);
        final_r = clamp(lit.x + (inner_glow * 24) / 2600, 0, 255);
        final_g = clamp(lit.y + (inner_glow * 52) / 2600, 0, 255);
        final_b = clamp(lit.z + (inner_glow * 32) / 2600, 0, 255);
      }
    } else if (scene_id == 3u) {
      // Scene 3: Ornate Golden Framed Mirror containing a live 1 x N x M array of 3D webcam cubes
      var hit_cube_col: i32 = 0;
      var hit_cube_row: i32 = 0;

      // 1. Four outer burnished-gold frame rails
      let r_top: vec4<i32> = intersect_aabb(u.cam_x, u.cam_y, u.cam_z, rdx, rdy, rdz, vec3<i32>(-4480, 2808, -540), vec3<i32>(4480, 3660, 540));
      if (r_top.x > 0 && r_top.x < best_t) { best_t = r_top.x; hnx = r_top.y; hny = r_top.z; hnz = r_top.w; prim_id = 40; }
      let r_bot: vec4<i32> = intersect_aabb(u.cam_x, u.cam_y, u.cam_z, rdx, rdy, rdz, vec3<i32>(-4480, -3660, -540), vec3<i32>(4480, -2808, 540));
      if (r_bot.x > 0 && r_bot.x < best_t) { best_t = r_bot.x; hnx = r_bot.y; hny = r_bot.z; hnz = r_bot.w; prim_id = 40; }
      let r_lft: vec4<i32> = intersect_aabb(u.cam_x, u.cam_y, u.cam_z, rdx, rdy, rdz, vec3<i32>(-4480, -2808, -540), vec3<i32>(-3744, 2808, 540));
      if (r_lft.x > 0 && r_lft.x < best_t) { best_t = r_lft.x; hnx = r_lft.y; hny = r_lft.z; hnz = r_lft.w; prim_id = 40; }
      let r_rgt: vec4<i32> = intersect_aabb(u.cam_x, u.cam_y, u.cam_z, rdx, rdy, rdz, vec3<i32>(3744, -2808, -540), vec3<i32>(4480, 2808, 540));
      if (r_rgt.x > 0 && r_rgt.x < best_t) { best_t = r_rgt.x; hnx = r_rgt.y; hny = r_rgt.z; hnz = r_rgt.w; prim_id = 40; }

      // 2. Four raised stepped inner antique-gold moldings around the mirror aperture
      let f_top: vec4<i32> = intersect_aabb(u.cam_x, u.cam_y, u.cam_z, rdx, rdy, rdz, vec3<i32>(-4020, 2808, -220), vec3<i32>(4020, 3060, 680));
      if (f_top.x > 0 && f_top.x < best_t) { best_t = f_top.x; hnx = f_top.y; hny = f_top.z; hnz = f_top.w; prim_id = 41; }
      let f_bot: vec4<i32> = intersect_aabb(u.cam_x, u.cam_y, u.cam_z, rdx, rdy, rdz, vec3<i32>(-4020, -3060, -220), vec3<i32>(4020, -2808, 680));
      if (f_bot.x > 0 && f_bot.x < best_t) { best_t = f_bot.x; hnx = f_bot.y; hny = f_bot.z; hnz = f_bot.w; prim_id = 41; }
      let f_lft: vec4<i32> = intersect_aabb(u.cam_x, u.cam_y, u.cam_z, rdx, rdy, rdz, vec3<i32>(-4020, -2808, -220), vec3<i32>(-3744, 2808, 680));
      if (f_lft.x > 0 && f_lft.x < best_t) { best_t = f_lft.x; hnx = f_lft.y; hny = f_lft.z; hnz = f_lft.w; prim_id = 41; }
      let f_rgt: vec4<i32> = intersect_aabb(u.cam_x, u.cam_y, u.cam_z, rdx, rdy, rdz, vec3<i32>(3744, -2808, -220), vec3<i32>(4020, 2808, 680));
      if (f_rgt.x > 0 && f_rgt.x < best_t) { best_t = f_rgt.x; hnx = f_rgt.y; hny = f_rgt.z; hnz = f_rgt.w; prim_id = 41; }

      // 3. Four ornate raised corner bosses
      for (var ck: u32 = 0u; ck < 4u; ck = ck + 1u) {
        let pos_x: bool = (ck & 1u) != 0u;
        let pos_y: bool = (ck & 2u) != 0u;
        let cx0: i32 = select(-4580, 3640, pos_x);
        let cx1: i32 = select(-3640, 4580, pos_x);
        let cy0: i32 = select(-3760, 2740, pos_y);
        let cy1: i32 = select(-2740, 3760, pos_y);
        let cb: vec4<i32> = intersect_aabb(u.cam_x, u.cam_y, u.cam_z, rdx, rdy, rdz, vec3<i32>(cx0, cy0, -600), vec3<i32>(cx1, cy1, 740));
        if (cb.x > 0 && cb.x < best_t) { best_t = cb.x; hnx = cb.y; hny = cb.z; hnz = cb.w; prim_id = 42; }
      }

      // 4. Solid dark-bronze mirror backplate behind the 1 x N x M cubes
      let back_p: vec4<i32> = intersect_aabb(u.cam_x, u.cam_y, u.cam_z, rdx, rdy, rdz, vec3<i32>(-3860, -2920, -520), vec3<i32>(3860, 2920, -220));
      if (back_p.x > 0 && back_p.x < best_t) { best_t = back_p.x; hnx = back_p.y; hny = back_p.z; hnz = back_p.w; prim_id = 43; }

      // 5. Gilded pedestal plinth base + twin support struts
      let ped_b: vec4<i32> = intersect_aabb(u.cam_x, u.cam_y, u.cam_z, rdx, rdy, rdz, vec3<i32>(-2520, -4420, -1040), vec3<i32>(2520, -3840, 1040));
      if (ped_b.x > 0 && ped_b.x < best_t) { best_t = ped_b.x; hnx = ped_b.y; hny = ped_b.z; hnz = ped_b.w; prim_id = 44; }
      let st_l: vec4<i32> = intersect_aabb(u.cam_x, u.cam_y, u.cam_z, rdx, rdy, rdz, vec3<i32>(-1720, -3840, -460), vec3<i32>(-1120, -3620, 460));
      if (st_l.x > 0 && st_l.x < best_t) { best_t = st_l.x; hnx = st_l.y; hny = st_l.z; hnz = st_l.w; prim_id = 44; }
      let st_r: vec4<i32> = intersect_aabb(u.cam_x, u.cam_y, u.cam_z, rdx, rdy, rdz, vec3<i32>(1120, -3840, -460), vec3<i32>(1720, -3620, 460));
      if (st_r.x > 0 && st_r.x < best_t) { best_t = st_r.x; hnx = st_r.y; hny = st_r.z; hnz = st_r.w; prim_id = 44; }

      // 6. Exact 1 x N x M 3D webcam cube array inside the mirror aperture
      let m_dims: u32 = mirror_voxels[0];
      let m_cols: i32 = i32(clamp(m_dims & 0xFFFFu, 4u, 64u));
      let m_rows: i32 = i32(clamp((m_dims >> 16u) & 0xFFFFu, 4u, 64u));
      let mir_hx: i32 = 3744;
      let mir_hy: i32 = 2808;
      let cube_w: i32 = (2 * mir_hx) / m_cols;
      let cube_h: i32 = (2 * mir_hy) / m_rows;
      let half_z: i32 = clamp(min(cube_w, cube_h) / 2, 64, 210);
      let gap_x: i32 = max(4, cube_w / 24);
      let gap_y: i32 = max(4, cube_h / 24);

      let slab_h: vec4<i32> = intersect_aabb(
        u.cam_x, u.cam_y, u.cam_z, rdx, rdy, rdz,
        vec3<i32>(-mir_hx, -mir_hy, -half_z),
        vec3<i32>( mir_hx,  mir_hy,  half_z)
      );
      if (slab_h.x > 0 && slab_h.x < best_t) {
        let sx_m: i32 = u.cam_x + (rdx * slab_h.x) / ONE;
        let sy_m: i32 = u.cam_y + (rdy * slab_h.x) / ONE;
        let cx0: i32 = clamp(((sx_m + mir_hx) * m_cols) / (2 * mir_hx), 0, m_cols - 1);
        let cy0: i32 = clamp(((mir_hy - sy_m) * m_rows) / (2 * mir_hy), 0, m_rows - 1);
        let step_x: i32 = select(-1, 1, rdx >= 0);
        let step_y: i32 = select(1, -1, rdy >= 0);

        for (var nb: u32 = 0u; nb < 4u; nb = nb + 1u) {
          let ccx: i32 = cx0 + select(0, step_x, (nb & 1u) != 0u);
          let ccy: i32 = cy0 + select(0, step_y, (nb & 2u) != 0u);
          if (ccx < 0 || ccx >= m_cols || ccy < 0 || ccy >= m_rows) { continue; }
          let x0: i32 = -mir_hx + (ccx * 2 * mir_hx) / m_cols + gap_x;
          let x1: i32 = -mir_hx + ((ccx + 1) * 2 * mir_hx) / m_cols - gap_x;
          let y1: i32 = mir_hy - (ccy * 2 * mir_hy) / m_rows - gap_y;
          let y0: i32 = mir_hy - ((ccy + 1) * 2 * mir_hy) / m_rows + gap_y;
          let ch: vec4<i32> = intersect_aabb(
            u.cam_x, u.cam_y, u.cam_z, rdx, rdy, rdz,
            vec3<i32>(x0, y0, -half_z),
            vec3<i32>(x1, y1,  half_z)
          );
          if (ch.x > 0 && ch.x < best_t) {
            best_t = ch.x; hnx = ch.y; hny = ch.z; hnz = ch.w;
            hit_cube_col = ccx;
            hit_cube_row = ccy;
            prim_id = 45;
          }
        }
      }

      if (prim_id > 0) {
        let wx: i32 = u.cam_x + (rdx * best_t) / ONE;
        let wy: i32 = u.cam_y + (rdy * best_t) / ONE;
        let wz: i32 = u.cam_z + (rdz * best_t) / ONE;
        if (prim_id == 45) {
          let vox: u32 = mirror_voxels[1u + u32(hit_cube_row * m_cols + hit_cube_col)];
          let vr: i32 = i32(vox & 255u);
          let vg: i32 = i32((vox >> 8u) & 255u);
          let vb: i32 = i32((vox >> 16u) & 255u);
          let is_front: bool = hnz > 2000;
          let near_edge: bool = abs(wx) > 3560 || abs(wy) > 2620;
          let lit = shade_analytical_point(
            wx, wy, wz, hnx, hny, hnz, rdx, rdy, rdz,
            vr, vg, vb, select(16, 48, is_front), select(68, 44, is_front), near_edge && !is_front
          );
          // Blend faithful webcam cube color with 3D directional & Fresnel glass shading
          if (is_front) {
            final_r = clamp((vr * 1500 + lit.x * 1084) / ONE, 0, 255);
            final_g = clamp((vg * 1500 + lit.y * 1084) / ONE, 0, 255);
            final_b = clamp((vb * 1500 + lit.z * 1084) / ONE, 0, 255);
          } else {
            final_r = lit.x;
            final_g = lit.y;
            final_b = lit.z;
          }
        } else {
          if (prim_id == 40) {
            let filigree: i32 = (icos_1024(((wx + wy) * 3) >> 4) * 10) / ONE;
            mat_r = 236 + filigree; mat_g = 186 + filigree; mat_b = 64; mat_emis = 16; mat_rough = 34;
          } else if (prim_id == 41) {
            mat_r = 250; mat_g = 214; mat_b = 104; mat_emis = 22; mat_rough = 22;
          } else if (prim_id == 42) {
            mat_r = 252; mat_g = 220; mat_b = 114; mat_emis = 26; mat_rough = 20;
          } else if (prim_id == 43) {
            mat_r = 56; mat_g = 44; mat_b = 30; mat_emis = 0; mat_rough = 150;
          } else {
            mat_r = 220; mat_g = 172; mat_b = 58; mat_emis = 12; mat_rough = 44;
          }
          let lit = shade_analytical_point(wx, wy, wz, hnx, hny, hnz, rdx, rdy, rdz, mat_r, mat_g, mat_b, mat_emis, mat_rough, false);
          final_r = lit.x; final_g = lit.y; final_b = lit.z;
        }
      }
    } else {
      // Torus reactor: smooth cylinder base + exact sphere-traced Golden torus
      let base_c: vec4<i32> = intersect_cylinder_y(u.cam_x, u.cam_y, u.cam_z, rdx, rdy, rdz, 0, 0, 4352, -5060, -3238);
      if (base_c.x > 0 && base_c.x < best_t) {
        best_t = base_c.x; hnx = base_c.y; hny = base_c.z; hnz = base_c.w; prim_id = 30;
      }
      let tor: vec4<i32> = intersect_torus_sdf(u.cam_x, u.cam_y, u.cam_z, rdx, rdy, rdz);
      if (tor.x > 0 && tor.x < best_t) {
        best_t = tor.x; hnx = tor.y; hny = tor.z; hnz = tor.w; prim_id = 31;
      }
      if (prim_id > 0) {
        let wx: i32 = u.cam_x + (rdx * best_t) / ONE;
        let wy: i32 = u.cam_y + (rdy * best_t) / ONE;
        let wz: i32 = u.cam_z + (rdz * best_t) / ONE;
        var shadow: bool = false;
        if (prim_id == 30) {
          // Ring-shaped plasma illumination & torus shadow on the steel base
          let r_base: i32 = i32(isqrt_u32(u32((wx >> 2) * (wx >> 2) + (wz >> 2) * (wz >> 2)))) << 2;
          let ring_shadow: bool = abs(r_base - 2834) < 920;
          shadow = ring_shadow;
          let core_glow: i32 = clamp(2200 - r_base, 0, 2200);
          mat_r = 96 + (core_glow * 48) / 2200;
          mat_g = 108 + (core_glow * 30) / 2200;
          mat_b = 126 + (core_glow * 14) / 2200;
          mat_emis = (core_glow * 36) / 2200;
          mat_rough = 135;
        } else {
          // Smooth harmonic stripes around the Golden torus
          // Chebyshev T_3(cos theta) = 4*cos^3 - 3*cos gives exact 6-fold rotational symmetry with zero atan2!
          let r_xz: i32 = max(1, i32(isqrt_u32(u32((wx >> 2) * (wx >> 2) + (wz >> 2) * (wz >> 2)))) << 2);
          let c_th: i32 = (wx * ONE) / r_xz;
          let s_th: i32 = (wz * ONE) / r_xz;
          let c2: i32 = (c_th * c_th - s_th * s_th) / ONE;
          let s2: i32 = (2 * c_th * s_th) / ONE;
          let c6: i32 = (c2 * ((4 * ((c2 * c2) / ONE) - 3 * ONE))) / ONE;
          let s6: i32 = (s2 * ((3 * ONE - 4 * ((s2 * s2) / ONE)))) / ONE;
          let rot6: i32 = (c6 * icos_1024(seed_phase) - s6 * isin_1024(seed_phase)) / ONE;
          let stripe: i32 = select(-10, 25, rot6 > 0);
          mat_r = 232 + stripe; mat_g = 178 + stripe; mat_b = 74; mat_emis = 28; mat_rough = 36;
        }
        let lit = shade_analytical_point(wx, wy, wz, hnx, hny, hnz, rdx, rdy, rdz, mat_r, mat_g, mat_b, mat_emis, mat_rough, shadow);
        final_r = lit.x; final_g = lit.y; final_b = lit.z;
      }
    }

    if (prim_id > 0) {
      let wx_h: i32 = u.cam_x + (rdx * best_t) / ONE;
      let wy_h: i32 = u.cam_y + (rdy * best_t) / ONE;
      let wz_h: i32 = u.cam_z + (rdz * best_t) / ONE;
      let vz_cam: i32 = max(1, dot_fp(wx_h - u.cam_x, wy_h - u.cam_y, wz_h - u.cam_z, u.fwd_x, u.fwd_y, u.fwd_z));
      hit_vz = u32(vz_cam);
      atomicMax(&wg_tile_max_vz, hit_vz);
    } else {
      atomicStore(&wg_tile_all_hit, 0u);
    }

    let qr: u32 = u32(quantize_channel_glog(final_r));
    let qg: u32 = u32(quantize_channel_glog(final_g));
    let qb: u32 = u32(quantize_channel_glog(final_b));
    let hit_flag: u32 = select(0u, 255u, prim_id > 0);
    packed_col = qr | (qg << 8u) | (qb << 16u) | (hit_flag << 24u);
    hybrid_rgbd[py_u * u.width + px_u] = vec2<u32>(packed_col, hit_vz);
  }

  workgroupBarrier();
  if (lidx == 0u && wid.x < u.tiles_x && wid.y < u.tiles_y) {
    if (atomicLoad(&wg_tile_all_hit) == 1u) {
      let tile_id: u32 = wid.y * u.tiles_x + wid.x;
      atomicMin(&tile_opaque_z[tile_id], atomicLoad(&wg_tile_max_vz) + 220u);
    }
  }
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
  is_subduct_child: u32,
  is_core_vib: u32
) {
  // In Hybrid Raytrace + Golden Diffusion mode, ALL solid surface & interior core splats are replaced
  // by crisp analytical raytracing — never leak H4-quantized surface splats as fuzzy gas!
  if (u.hybrid_mode == 1u && (aniso == 1u || is_core_vib == 1u)) {
    proj_splats[out_slot].active_flags = 0u;
    return;
  }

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
  let rq2_maj: i32 = clamp((rad_proj * half_h * 4) / ONE, 4, 320);

  let margin_q2: i32 = rq2_maj * 3;
  if (sx_q2 + margin_q2 < 0 || sx_q2 - margin_q2 >= i32(u.width) * 4 ||
      sy_q2 + margin_q2 < 0 || sy_q2 - margin_q2 >= i32(u.height) * 4) {
    proj_splats[out_slot].active_flags = 0u;
    return;
  }

  let vnx: i32 = dot_fp(nx, ny, nz, u.right_x, u.right_y, u.right_z);
  let vny: i32 = dot_fp(nx, ny, nz, u.up_x, u.up_y, u.up_z);
  let vnz: i32 = dot_fp(nx, ny, nz, u.fwd_x, u.fwd_y, u.fwd_z);
  if (aniso == 1u && opacity >= 2200 && vnz > 420) {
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
      sny = (-vny * 256) / s2_len;
    }
  }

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

    let flip: i32 = select(1, -1, vnz > 300);
    let fnx: i32 = nx * flip;
    let fny: i32 = ny * flip;
    let fnz: i32 = nz * flip;

    let ndl: i32 = max(0, dot_fp(fnx, fny, fnz, ldx, ldy, ldz));
    let hemi: i32 = 680 + ((fny + ONE) * 260) / (2 * ONE);
    let diff_gain: i32 = hemi + (ndl * 1980) / ONE;

    let vcx: i32 = (-rx_w * ONE) / max(ONE, vz);
    let vcy: i32 = (-ry_w * ONE) / max(ONE, vz);
    let vcz: i32 = (-rz_w * ONE) / max(ONE, vz);
    let hx_r: i32 = (ldx + vcx) >> 2;
    let hy_r: i32 = (ldy + vcy) >> 2;
    let hz_r: i32 = (ldz + vcz) >> 2;
    let h_len: i32 = max(1, i32(isqrt_u32(u32(hx_r * hx_r + hy_r * hy_r + hz_r * hz_r))) << 2);
    let ndh: i32 = max(0, dot_fp(fnx, fny, fnz, ((ldx + vcx) * (ONE / 2)) / h_len * 2, ((ldy + vcy) * (ONE / 2)) / h_len * 2, ((ldz + vcz) * (ONE / 2)) / h_len * 2));
    let spec_s: i32 = (golden_spec(ndh, u.spec_power) * max(32, 255 - roughness)) / 255;

    lit_r = clamp((base_r * diff_gain) / ONE + (spec_s * 235) / ONE + (emis * 180) / 255, 0, 255);
    lit_g = clamp((base_g * diff_gain) / ONE + (spec_s * 225) / ONE + (emis * 180) / 255, 0, 255);
    lit_b = clamp((base_b * diff_gain) / ONE + (spec_s * 205) / ONE + (emis * 180) / 255, 0, 255);
  } else {
    let boost: i32 = ONE + (emis * 1100) / 255;
    lit_r = clamp((base_r * boost) / ONE, 0, 255);
    lit_g = clamp((base_g * boost) / ONE, 0, 255);
    lit_b = clamp((base_b * boost) / ONE, 0, 255);
  }

  let rad_reach_q2: i32 = (rq2_maj * 22) / 10;
  let min_tx: u32 = u32(clamp((sx_q2 - rad_reach_q2) / 64, 0, i32(u.tiles_x) - 1));
  let max_tx: u32 = u32(clamp((sx_q2 + rad_reach_q2) / 64, 0, i32(u.tiles_x) - 1));
  let min_ty: u32 = u32(clamp((sy_q2 - rad_reach_q2) / 64, 0, i32(u.tiles_y) - 1));
  let max_ty: u32 = u32(clamp((sy_q2 + rad_reach_q2) / 64, 0, i32(u.tiles_y) - 1));

  let is_occl: u32 = select(0u, 1u, aniso == 1u && opacity >= 2250 && rq2_min >= 22);
  let slab_thick: u32 = u32(clamp((radius * 15) / 10, 140, 1200));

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
  ps.active_flags = 1u | (is_subduct_child << 1u) | (aniso << 2u) | (is_occl << 3u) | (slab_thick << 8u);
  proj_splats[out_slot] = ps;
}

@compute @workgroup_size(64)
fn clear_tiles(@builtin(global_invocation_id) gid: vec3<u32>) {
  let total_tiles: u32 = u.tiles_x * u.tiles_y;
  if (gid.x < total_tiles) {
    atomicStore(&tile_counts[gid.x], 0u);
    atomicStore(&tile_opaque_z[gid.x], INF_DEPTH);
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
  let core_vib: u32 = (flags >> 2u) & 1u;

  var wx_s: i32 = s.wx;
  var wy_s: i32 = s.wy;
  var wz_s: i32 = s.wz;
  var rad_s: i32 = s.radius;
  var rgbe_s: u32 = s.rgbe;
  if (core_vib == 1u) {
    let vib_ph: i32 = i32((u.scene_phase_pack >> 18u) & 1023u);
    let sp_h: i32 = ((s.wx * 7 + s.wy * 13 + s.wz * 19) >> 3) & 1023;
    let wx_osc: i32 = icos_1024(vib_ph + sp_h);
    let wy_osc: i32 = isin_1024(vib_ph * 2 + sp_h * 3);
    let wz_osc: i32 = icos_1024(vib_ph + sp_h * 5 + 341);
    let j_amp: i32 = max(12, s.radius / 6);
    wx_s = s.wx + (wx_osc * j_amp) / ONE;
    wy_s = s.wy + (wy_osc * j_amp) / ONE;
    wz_s = s.wz + (wz_osc * j_amp) / ONE;
    rad_s = (s.radius * (ONE + (wx_osc * 420) / ONE)) / ONE;
    let base_em: i32 = i32((s.rgbe >> 24u) & 255u);
    let pulse_em: u32 = u32(clamp(base_em + 24 + (wy_osc * 36) / ONE, 0, 255));
    rgbe_s = (s.rgbe & 0x00FFFFFFu) | (pulse_em << 24u);
  }

  let vz_est: i32 = dot_fp(wx_s - u.cam_x, wy_s - u.cam_y, wz_s - u.cam_z, u.fwd_x, u.fwd_y, u.fwd_z);
  let half_h: i32 = i32(u.height) / 2;
  var r_px_est: i32 = 0;
  if (vz_est > 520) {
    r_px_est = (((rad_s * FOCAL) / vz_est) * half_h) / ONE;
  }

  let lod_thresh_eff: i32 = max(4, (u.lod_px_thresh * i32(u.height)) / 480);
  if (u.enable_subduct_lod == 1u && core_vib == 0u && (tier == 1u || r_px_est >= lod_thresh_eff + 3) && r_px_est >= lod_thresh_eff) {
    var tx: i32 = -nz;
    var ty: i32 = 0;
    var tz: i32 = nx;
    if (abs(nx) < 600 && abs(nz) < 600) {
      tx = ONE; ty = 0; tz = 0;
    }
    let t_len: i32 = max(1, i32(isqrt_u32(u32((tx >> 2) * (tx >> 2) + (tz >> 2) * (tz >> 2)))) << 2);
    tx = (tx * ONE) / t_len;
    tz = (tz * ONE) / t_len;

    // Golden Fibonacci partition: 1597 + 987 = 2584 + subtle normal curvature fanning (+/- F_14 = 377)
    let disp_maj: i32 = (rad_s * FIB_MIN) / (ONE * 2);
    let disp_min: i32 = (rad_s * FIB_MAJ) / (ONE * 2);
    let op_maj: i32 = select(max(48, (s.opacity * FIB_MAJ) / ONE), max(1800, s.opacity), aniso == 1u);
    let op_min: i32 = select(max(48, (s.opacity * FIB_MIN) / ONE), max(1750, s.opacity), aniso == 1u);

    let bend: i32 = select(0, 377, aniso == 1u);
    let nx1_r: i32 = nx - (tx * bend) / ONE;
    let ny1_r: i32 = ny;
    let nz1_r: i32 = nz - (tz * bend) / ONE;
    let n1_l: i32 = max(1, i32(isqrt_u32(u32((nx1_r >> 2) * (nx1_r >> 2) + (ny1_r >> 2) * (ny1_r >> 2) + (nz1_r >> 2) * (nz1_r >> 2)))) << 2);

    let nx2_r: i32 = nx + (tx * bend) / ONE;
    let ny2_r: i32 = ny;
    let nz2_r: i32 = nz + (tz * bend) / ONE;
    let n2_l: i32 = max(1, i32(isqrt_u32(u32((nx2_r >> 2) * (nx2_r >> 2) + (ny2_r >> 2) * (ny2_r >> 2) + (nz2_r >> 2) * (nz2_r >> 2)))) << 2);

    emit_single_projected(
      i * 2u,
      wx_s - (tx * disp_maj) / ONE,
      wy_s - (ty * disp_maj) / ONE,
      wz_s - (tz * disp_maj) / ONE,
      (rad_s * 1950) / ONE,
      op_maj,
      (nx1_r * ONE) / n1_l, (ny1_r * ONE) / n1_l, (nz1_r * ONE) / n1_l,
      aniso, rgbe_s, s.roughness, 1u, 0u
    );
    emit_single_projected(
      i * 2u + 1u,
      wx_s + (tx * disp_min) / ONE,
      wy_s + (ty * disp_min) / ONE,
      wz_s + (tz * disp_min) / ONE,
      (rad_s * FIB_MAJ) / ONE,
      op_min,
      (nx2_r * ONE) / n2_l, (ny2_r * ONE) / n2_l, (nz2_r * ONE) / n2_l,
      aniso, rgbe_s, s.roughness, 1u, 0u
    );
  } else {
    emit_single_projected(
      i * 2u,
      wx_s, wy_s, wz_s,
      rad_s, s.opacity,
      nx, ny, nz, aniso, rgbe_s, s.roughness, 0u, core_vib
    );
    proj_splats[i * 2u + 1u].active_flags = 0u;
  }
}

@compute @workgroup_size(64)
fn build_tile_hiz(@builtin(global_invocation_id) gid: vec3<u32>) {
  let idx: u32 = gid.x;
  if (idx >= u.splat_count * 2u) { return; }
  let ps: ProjSplat = proj_splats[idx];
  if ((ps.active_flags & 9u) != 9u) { return; } // active + opaque_occluder

  // Only update Hi-Z on tiles strictly inside the opaque core (1*sigma) so silhouettes are never clipped
  let core_q2: i32 = (ps.rq2_min * 7) / 10;
  if (core_q2 < 36) { return; }
  let c_min_tx: i32 = (ps.sx_q2 - core_q2 + 63) / 64;
  let c_max_tx: i32 = (ps.sx_q2 + core_q2) / 64 - 1;
  let c_min_ty: i32 = (ps.sy_q2 - core_q2 + 63) / 64;
  let c_max_ty: i32 = (ps.sy_q2 + core_q2) / 64 - 1;
  if (c_min_tx > c_max_tx || c_min_ty > c_max_ty) { return; }

  let tx0: u32 = u32(clamp(c_min_tx, 0, i32(u.tiles_x) - 1));
  let tx1: u32 = u32(clamp(c_max_tx, 0, i32(u.tiles_x) - 1));
  let ty0: u32 = u32(clamp(c_min_ty, 0, i32(u.tiles_y) - 1));
  let ty1: u32 = u32(clamp(c_max_ty, 0, i32(u.tiles_y) - 1));
  let occl_z: u32 = u32(max(0, ps.depth + 650));

  for (var ty: u32 = ty0; ty <= ty1; ty = ty + 1u) {
    for (var tx: u32 = tx0; tx <= tx1; tx = tx + 1u) {
      atomicMin(&tile_opaque_z[ty * u.tiles_x + tx], occl_z);
    }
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
      if (depth_u > atomicLoad(&tile_opaque_z[tile_id])) { continue; }
      let slot: u32 = atomicAdd(&tile_counts[tile_id], 1u);
      let base_off: u32 = tile_id * MAX_PER_TILE;
      if (slot < MAX_PER_TILE) {
        tile_entries[base_off + slot] = vec2<u32>(depth_u, idx);
      } else {
        let victim: u32 = (slot * 613u + tile_id * 37u) & (MAX_PER_TILE - 1u);
        if (depth_u < tile_entries[base_off + victim].x) {
          tile_entries[base_off + victim] = vec2<u32>(depth_u, idx);
        }
      }
    }
  }
}

var<workgroup> wg_entries: array<vec2<u32>, 1024>;
var<workgroup> wg_sort_count: u32;

@compute @workgroup_size(256)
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

  var n_pow2: u32 = 2u;
  loop {
    if (n_pow2 >= count || n_pow2 >= 1024u) { break; }
    n_pow2 = n_pow2 << 1u;
  }

  let base: u32 = tile_id * MAX_PER_TILE;
  let i0: u32 = lid.x;
  let i1: u32 = lid.x + 256u;
  let i2: u32 = lid.x + 512u;
  let i3: u32 = lid.x + 768u;
  wg_entries[i0] = select(vec2<u32>(0xFFFFFFFFu, 0u), tile_entries[base + i0], i0 < count);
  wg_entries[i1] = select(vec2<u32>(0xFFFFFFFFu, 0u), tile_entries[base + i1], i1 < count);
  wg_entries[i2] = select(vec2<u32>(0xFFFFFFFFu, 0u), tile_entries[base + i2], i2 < count);
  wg_entries[i3] = select(vec2<u32>(0xFFFFFFFFu, 0u), tile_entries[base + i3], i3 < count);
  workgroupBarrier();

  var k_size: u32 = 2u;
  loop {
    if (k_size > n_pow2) { break; }
    var j_step: u32 = k_size >> 1u;
    loop {
      if (j_step == 0u) { break; }
      let low_mask: u32 = j_step - 1u;
      for (var pair_half: u32 = 0u; pair_half < 512u; pair_half = pair_half + 256u) {
        let t: u32 = lid.x + pair_half;
        let idx_a: u32 = ((t & ~low_mask) << 1u) | (t & low_mask);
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
      }
      workgroupBarrier();
      j_step = j_step >> 1u;
    }
    k_size = k_size << 1u;
  }

  if (i0 < count) { tile_entries[base + i0] = wg_entries[i0]; }
  if (i1 < count) { tile_entries[base + i1] = wg_entries[i1]; }
  if (i2 < count) { tile_entries[base + i2] = wg_entries[i2]; }
  if (i3 < count) { tile_entries[base + i3] = wg_entries[i3]; }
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

  let sky_t: i32 = (i32(py) * 256) / max(1, i32(u.height));
  var bg_r: i32 = select(14 + (sky_t * 14) / 256, 0, u.bg_mode == 1u);
  var bg_g: i32 = select(19 + (sky_t * 20) / 256, 0, u.bg_mode == 1u);
  var bg_b: i32 = select(30 + (sky_t * 32) / 256, 0, u.bg_mode == 1u);
  var solid_z: i32 = 0x7FFFFFFF;

  if (in_bounds && u.hybrid_mode == 1u) {
    let hyb: vec2<u32> = hybrid_rgbd[py * u.width + px];
    bg_r = i32(hyb.x & 255u);
    bg_g = i32((hyb.x >> 8u) & 255u);
    bg_b = i32((hyb.x >> 16u) & 255u);
    solid_z = i32(min(hyb.y, INF_DEPTH));
  }

  if (u.view_mode == 2u) {
    if (in_bounds) {
      let heat: i32 = clamp(i32(count), 0, 255);
      let hr: u32 = u32(clamp(heat * 2, 0, 255));
      let hg: u32 = u32(clamp(heat - 30, 0, 220));
      let hb: u32 = u32(clamp(120 - heat / 2, 18, 180));
      framebuffer[py * u.width + px] = hr | (hg << 8u) | (hb << 16u) | (255u << 24u);
    }
    return;
  }

  let px_q2: i32 = i32(px) * 4 + 2;
  let py_q2: i32 = i32(py) * 4 + 2;

  var acc_r: i32 = 0;
  var acc_g: i32 = 0;
  var acc_b: i32 = 0;
  var trans: i32 = ONE;
  var first_depth: i32 = select(0, solid_z, solid_z < 0x7FFFFFFF);

  // Co-planar Surface Sheet accumulator (prevents front-to-back fish-scale overlap bumps on surfaces!)
  var sheet_active: bool = false;
  var sheet_depth: i32 = 0;
  var sheet_thick: i32 = 240;
  var sheet_w: i32 = 0;
  var sheet_max_a: i32 = 0;
  var sheet_r: i32 = 0;
  var sheet_g: i32 = 0;
  var sheet_b: i32 = 0;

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

    if (in_bounds && trans >= 34) {
      for (var k: u32 = 0u; k < batch_len; k = k + 1u) {
        if (trans < 34) { break; }
        let sp: ProjSplat = wg_splats[k];

        // Depth-clip volumetric splats smoothly against analytical raytraced surfaces
        var depth_clip: i32 = ONE;
        if (u.hybrid_mode == 1u && solid_z < 0x7FFFFFFF) {
          if (sp.depth > solid_z + 180) { break; } // Tile entries are sorted by depth!
          depth_clip = clamp((solid_z + 180 - sp.depth) * 7, 0, ONE);
          if (depth_clip <= 8) { continue; }
        }

        let dx: i32 = px_q2 - sp.sx_q2;
        let dy: i32 = py_q2 - sp.sy_q2;
        let u_n: i32 = (dx * sp.snx + dy * sp.sny) >> 8;
        let u_t: i32 = (-dx * sp.sny + dy * sp.snx) >> 8;

        let d2_n: i32 = (u_n * u_n * 262) / max(16, sp.rq2_min * sp.rq2_min);
        let d2_t: i32 = (u_t * u_t * 262) / max(16, sp.rq2_maj * sp.rq2_maj);
        let q_dist: u32 = u32(max(0, d2_n + d2_t));
        if (q_dist >= 1220u) { continue; }

        let is_aniso: bool = (sp.active_flags & 4u) != 0u;
        let r_norm: i32 = i32(isqrt_u32(q_dist * 64u)); // 0..279 across support
        let eff_delta: i32 = select(0, u.bell_delta, is_aniso);
        let dr_bell: i32 = r_norm - eff_delta;
        let q_eff: u32 = select(min(GLOG_ONE, u32((dr_bell * dr_bell) / 64)), q_dist, eff_delta == 0);
        let raw_w: i32 = gexp_neg_q(q_eff);
        let rim_taper: i32 = clamp(i32(1220u - q_dist) * 4, 0, ONE);
        var gauss_w: i32 = (raw_w * rim_taper) / ONE;

        // Ringing Golden-Bell Oscillator applies strictly to anisotropic surface splats;
        // volumetric gas & thick interior core splats use pure positive Golden-Gaussian diffusion!
        var signed_bell: i32 = gauss_w;
        if (is_aniso && u.bell_amp > 0 && u.bell_freq > 0) {
          let phase: i32 = (abs(dr_bell) * u.bell_freq) / 8;
          let osc: i32 = icos_1024(phase);
          signed_bell = (gauss_w * (ONE + (u.bell_amp * osc) / ONE)) / ONE;
        }

        var sr: i32 = i32(sp.shaded_rgb & 255u);
        var sg: i32 = i32((sp.shaded_rgb >> 8u) & 255u);
        var sb: i32 = i32((sp.shaded_rgb >> 16u) & 255u);
        if (u.view_mode == 1u && (sp.active_flags & 2u) != 0u) {
          sr = clamp((sr + 250) >> 1, 0, 255);
          sg = clamp((sg + 215) >> 1, 0, 255);
          sb = clamp((sb + 95) >> 1, 0, 255);
        }

        if (is_aniso && u.hybrid_mode == 0u) {
          let sp_thick: i32 = i32((sp.active_flags >> 8u) & 4095u);
          if (sheet_active && sp.depth > sheet_depth + sheet_thick) {
            // Flush completed front surface sheet cleanly before moving to deeper layer
            if (sheet_w > 16) {
              let eff_a: i32 = clamp(sheet_max_a + (sheet_w >> 3), 0, ONE);
              let fl_w: i32 = (trans * eff_a) / ONE;
              let norm_w: i32 = max(1, sheet_w);
              acc_r = acc_r + ((sheet_r / norm_w) * fl_w) / ONE;
              acc_g = acc_g + ((sheet_g / norm_w) * fl_w) / ONE;
              acc_b = acc_b + ((sheet_b / norm_w) * fl_w) / ONE;
              trans = trans - fl_w;
            }
            sheet_active = false;
            sheet_w = 0; sheet_max_a = 0; sheet_r = 0; sheet_g = 0; sheet_b = 0;
          }

          let signed_a: i32 = (sp.opacity * signed_bell) / ONE;
          if (signed_a >= 6) {
            if (!sheet_active) {
              sheet_active = true;
              sheet_depth = sp.depth;
              sheet_thick = sp_thick;
              if (first_depth == 0 || sp.depth < first_depth) { first_depth = sp.depth; }
            }
            sheet_w = sheet_w + signed_a;
            sheet_max_a = max(sheet_max_a, clamp(signed_a, 0, ONE));
            sheet_r = sheet_r + sr * signed_a;
            sheet_g = sheet_g + sg * signed_a;
            sheet_b = sheet_b + sb * signed_a;
          } else if (signed_a < -8 && sheet_active && sheet_w > 180) {
            // Cardinal negative bell side-lobe shaves metaball bulges & sharpens silhouette seams!
            let shave: i32 = min(sheet_w / 3, -signed_a);
            let prev_w: i32 = max(1, sheet_w);
            let mean_r: i32 = sheet_r / prev_w;
            let mean_g: i32 = sheet_g / prev_w;
            let mean_b: i32 = sheet_b / prev_w;
            sheet_w = max(24, sheet_w - shave);
            sheet_max_a = max(24, sheet_max_a - (shave >> 1));
            sheet_r = mean_r * sheet_w;
            sheet_g = mean_g * sheet_w;
            sheet_b = mean_b * sheet_w;
          }
        } else {
          // Flush any pending surface sheet before compositing deeper volumetric gas
          if (sheet_active && sp.depth > sheet_depth + (sheet_thick >> 1)) {
            if (sheet_w > 16) {
              let eff_a: i32 = clamp(sheet_max_a + (sheet_w >> 3), 0, ONE);
              let fl_w: i32 = (trans * eff_a) / ONE;
              let norm_w: i32 = max(1, sheet_w);
              acc_r = acc_r + ((sheet_r / norm_w) * fl_w) / ONE;
              acc_g = acc_g + ((sheet_g / norm_w) * fl_w) / ONE;
              acc_b = acc_b + ((sheet_b / norm_w) * fl_w) / ONE;
              trans = trans - fl_w;
            }
            sheet_active = false;
            sheet_w = 0; sheet_max_a = 0; sheet_r = 0; sheet_g = 0; sheet_b = 0;
          }
          let pos_bell: i32 = max(0, signed_bell);
          let alpha: i32 = (((sp.opacity * pos_bell) / ONE) * depth_clip) / ONE;
          if (alpha < 6) { continue; }
          if (first_depth == 0 || sp.depth < first_depth) { first_depth = sp.depth; }
          let weight: i32 = (trans * alpha) / ONE;
          acc_r = acc_r + (sr * weight) / ONE;
          acc_g = acc_g + (sg * weight) / ONE;
          acc_b = acc_b + (sb * weight) / ONE;
          trans = trans - weight;
        }
      }
    }
    workgroupBarrier();
    batch_start = batch_start + 64u;
  }

  if (!in_bounds) { return; }

  if (sheet_active && sheet_w > 16 && trans > 0) {
    let eff_a: i32 = clamp(sheet_max_a + (sheet_w >> 3), 0, ONE);
    let fl_w: i32 = (trans * eff_a) / ONE;
    let norm_w: i32 = max(1, sheet_w);
    acc_r = acc_r + ((sheet_r / norm_w) * fl_w) / ONE;
    acc_g = acc_g + ((sheet_g / norm_w) * fl_w) / ONE;
    acc_b = acc_b + ((sheet_b / norm_w) * fl_w) / ONE;
    trans = trans - fl_w;
  }

  if (u.view_mode == 3u) {
    if (first_depth == 0 || first_depth >= 0x7FFFFFFF) {
      framebuffer[py * u.width + px] = 12u | (16u << 8u) | (24u << 16u) | (255u << 24u);
    } else {
      let qd: i32 = i32(glog_q(u32(first_depth)));
      let vis: u32 = u32(clamp(255 - ((qd - 4000) * 255) / 1800, 20, 250));
      framebuffer[py * u.width + px] = vis | (((vis * 210u) >> 8u) << 8u) | (((vis * 120u) >> 8u) << 16u) | (255u << 24u);
    }
    return;
  }

  let raw_r: i32 = clamp(acc_r + (bg_r * trans) / ONE, 0, 255);
  let raw_g: i32 = clamp(acc_g + (bg_g * trans) / ONE, 0, 255);
  let raw_b: i32 = clamp(acc_b + (bg_b * trans) / ONE, 0, 255);

  let out_r: u32 = u32(quantize_channel_glog(raw_r));
  let out_g: u32 = u32(quantize_channel_glog(raw_g));
  let out_b: u32 = u32(quantize_channel_glog(raw_b));
  framebuffer[py * u.width + px] = out_r | (out_g << 8u) | (out_b << 16u) | (255u << 24u);
}
`;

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
  hybrid_mode: u32,
  scene_phase_pack: u32,
  bell_freq: i32,
  bell_amp: i32,
  bell_delta: i32,
};

const ONE: i32 = 2584;
const FOCAL: i32 = 4181;
const BOX_HALF: i32 = 5168;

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
    let dt: i32 = max(72, (4 * ONE) / (D * 2));
    var t: i32 = t_min;
    for (var step_idx: i32 = 0; step_idx < 160; step_idx = step_idx + 1) {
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
            let alpha: i32 = clamp((dens * ONE * 32) / (420 * D), 8, 1600);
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

  let rx = -fz;
  const ry = 0;
  let rz = fx;
  const rl = Math.hypot(rx, ry, rz) || 1;
  rx /= rl; rz /= rl;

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
 * Pure-Integer WebGPU Host Engine for Golden-Bell Splats, Analytical Hybrid Raytrace + Golden Diffusion,
 * and Ground-Truth Dense Voxel Comparison.
 */
export class GoldenGaussianSplatRendererWebGPU {
  constructor(device, { width = 640, height = 480, maxSplats = 65536 } = {}) {
    this.device = device;
    this.width = width | 0;
    this.height = height | 0;
    this.maxSplats = Math.max(256, maxSplats | 0);
    this.splatCount = 0;
    this.voxelDim = 32;
    this.sceneType = 'temple_aurora';
    this.seed = 89;
    this.fbGeneration = 0;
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
      { binding: 5, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
      { binding: 6, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
      { binding: 7, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
      { binding: 8, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'read-only-storage' } }
    ];
    this.splatBGL = device.createBindGroupLayout({ entries: bglEntries });
    const splatLayout = device.createPipelineLayout({ bindGroupLayouts: [this.splatBGL] });

    const [pClear, pRaytrace, pProj, pHiZ, pScatter, pSort, pRast, pVoxel] = await Promise.all([
      device.createComputePipelineAsync({ layout: splatLayout, compute: { module: splatMod, entryPoint: 'clear_tiles' } }),
      device.createComputePipelineAsync({ layout: splatLayout, compute: { module: splatMod, entryPoint: 'raytrace_analytical' } }),
      device.createComputePipelineAsync({ layout: splatLayout, compute: { module: splatMod, entryPoint: 'project_and_subduct' } }),
      device.createComputePipelineAsync({ layout: splatLayout, compute: { module: splatMod, entryPoint: 'build_tile_hiz' } }),
      device.createComputePipelineAsync({ layout: splatLayout, compute: { module: splatMod, entryPoint: 'scatter_tiles' } }),
      device.createComputePipelineAsync({ layout: splatLayout, compute: { module: splatMod, entryPoint: 'sort_tiles' } }),
      device.createComputePipelineAsync({ layout: splatLayout, compute: { module: splatMod, entryPoint: 'rasterize_tiles' } }),
      device.createComputePipelineAsync({ layout: 'auto', compute: { module: voxelMod, entryPoint: 'main' } })
    ]);

    this.pClear = pClear;
    this.pRaytrace = pRaytrace;
    this.pProj = pProj;
    this.pHiZ = pHiZ;
    this.pScatter = pScatter;
    this.pSort = pSort;
    this.pRast = pRast;
    this.pVoxel = pVoxel;

    this.mirrorBuf = device.createBuffer({
      size: ((1 + GOLDEN_MIRROR_BOUNDS.maxGrid * GOLDEN_MIRROR_BOUNDS.maxGrid) * 4 + 15) & ~15,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST
    });
    this.uploadMirrorVoxels(generateMirrorDemoSlab({ cols: 24, rows: 18, phase: 0 }));

    this._allocateScreenBuffers(this.width, this.height);
    this._allocateSplatBuffers(this.maxSplats);
    this._rebuildSplatBindGroup();
    this._initialized = true;
  }

  _allocateScreenBuffers(width, height) {
    for (const k of ['uniformBuf', 'tileCountsBuf', 'tileOpaqueZBuf', 'tileEntriesBuf', 'fbBuf', 'hybridBuf', 'readbackBuf']) {
      if (this[k]) {
        try { this[k].destroy(); } catch {}
        this[k] = null;
      }
    }
    this.width = width | 0;
    this.height = height | 0;
    this.tilesX = Math.ceil(this.width / 16);
    this.tilesY = Math.ceil(this.height / 16);
    const numTiles = this.tilesX * this.tilesY;
    const d = this.device;

    this.uniformBuf = d.createBuffer({
      size: 128,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST
    });
    this.tileCountsBuf = d.createBuffer({
      size: Math.max(16, numTiles * 4),
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC
    });
    this.tileOpaqueZBuf = d.createBuffer({
      size: Math.max(16, numTiles * 4),
      usage: GPUBufferUsage.STORAGE
    });
    this.tileEntriesBuf = d.createBuffer({
      size: Math.max(64, numTiles * 1024 * 8),
      usage: GPUBufferUsage.STORAGE
    });
    this.fbBuf = d.createBuffer({
      size: this.width * this.height * 4,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC
    });
    this.hybridBuf = d.createBuffer({
      size: this.width * this.height * 8,
      usage: GPUBufferUsage.STORAGE
    });
    this.readbackBuf = d.createBuffer({
      size: this.width * this.height * 4,
      usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST
    });
    this.fbGeneration = (this.fbGeneration + 1) >>> 0;
  }

  _allocateSplatBuffers(maxSplats) {
    for (const k of ['inSplatBuf', 'projSplatBuf']) {
      if (this[k]) {
        try { this[k].destroy(); } catch {}
        this[k] = null;
      }
    }
    this.maxSplats = Math.max(256, maxSplats | 0);
    const d = this.device;
    this.inSplatBuf = d.createBuffer({
      size: this.maxSplats * 32,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST
    });
    this.projSplatBuf = d.createBuffer({
      size: this.maxSplats * 2 * 48,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC
    });
  }

  _rebuildSplatBindGroup() {
    this.splatBG = this.device.createBindGroup({
      layout: this.splatBGL,
      entries: [
        { binding: 0, resource: { buffer: this.uniformBuf } },
        { binding: 1, resource: { buffer: this.inSplatBuf } },
        { binding: 2, resource: { buffer: this.projSplatBuf } },
        { binding: 3, resource: { buffer: this.tileCountsBuf } },
        { binding: 4, resource: { buffer: this.tileEntriesBuf } },
        { binding: 5, resource: { buffer: this.fbBuf } },
        { binding: 6, resource: { buffer: this.tileOpaqueZBuf } },
        { binding: 7, resource: { buffer: this.hybridBuf } },
        { binding: 8, resource: { buffer: this.mirrorBuf } }
      ]
    });
  }

  resize(width, height) {
    if (width === this.width && height === this.height) return;
    this._allocateScreenBuffers(width, height);
    this._rebuildSplatBindGroup();
    if (this.voxelBuf) this._rebuildVoxelBindGroup();
  }

  /**
   * Uploads a live 1 x N x M voxelized webcam mirror slab (`slab.gpuWords`) directly to GPU.
   */
  uploadMirrorVoxels(slab) {
    if (!this.mirrorBuf || !slab || !slab.gpuWords) return;
    const maxWords = 1 + GOLDEN_MIRROR_BOUNDS.maxGrid * GOLDEN_MIRROR_BOUNDS.maxGrid;
    const src = slab.gpuWords.length > maxWords ? slab.gpuWords.subarray(0, maxWords) : slab.gpuWords;
    this.device.queue.writeBuffer(this.mirrorBuf, 0, src);
  }

  /**
   * Dynamically grows `inSplatBuf` & `projSplatBuf` WITHOUT touching `this.fbBuf`.
   * Prevents `[Buffer] used in submit while destroyed` when external canvas `blitBG` holds `fbBuf`.
   */
  uploadSplats(splats) {
    if (splats.length > this.maxSplats) {
      this._allocateSplatBuffers(Math.ceil(splats.length * 1.35));
      this._rebuildSplatBindGroup();
    }
    this.splatCount = splats.length;
    if (this.splatCount > 0) {
      const packed = packSplatsForGPU(splats);
      this.device.queue.writeBuffer(this.inSplatBuf, 0, packed);
    }
  }

  uploadDenseVoxels(volume) {
    this.voxelDim = volume.dim | 0;
    if (volume.sceneType) this.sceneType = volume.sceneType;
    if (volume.seed !== undefined) this.seed = volume.seed | 0;
    const packed = packDenseVoxelsForGPU(volume);
    if (!this.voxelBuf || this._voxelBufBytes !== packed.byteLength) {
      if (this.voxelBuf) this.voxelBuf.destroy();
      this.voxelBuf = this.device.createBuffer({
        size: packed.byteLength,
        usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST
      });
      this._voxelBufBytes = packed.byteLength;
      this._rebuildVoxelBindGroup();
    }
    this.device.queue.writeBuffer(this.voxelBuf, 0, packed);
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
    lodPxThresh = 6,
    specPower = 8,
    bandRes = 252,
    bgMode = 0,
    hybridMode = false,
    sceneType = null,
    bellFreq = 0,
    bellAmp = 0,
    bellDelta = 0,
    vibPhase = 0,
    seed = null
  } = {}) {
    const st = sceneType || this.sceneType || 'temple_aurora';
    const scId = SCENE_TYPE_IDS[st] ?? 0;
    const sd = seed !== null ? (seed | 0) : (this.seed | 0);
    const seedPhase = Math.round(((sd % 89) / 89) * 1024) & 1023;
    const vp = (vibPhase | 0) & 1023;
    this._lastHybridMode = Boolean(hybridMode);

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
    u32[27] = hybridMode ? 1 : 0;
    u32[28] = ((scId & 255) | ((seedPhase & 1023) << 8) | (vp << 18)) >>> 0;
    i32[29] = clamp(bellFreq | 0, 0, 64);
    i32[30] = clamp(bellAmp | 0, 0, GOLDEN_SPLAT_ONE);
    i32[31] = clamp(bellDelta | 0, -200, 240);
    this.device.queue.writeBuffer(this.uniformBuf, 0, i32);
  }

  encodeSplatFrame(encoder, { hybrid = this._lastHybridMode } = {}) {
    const numTiles = this.tilesX * this.tilesY;
    const p1 = encoder.beginComputePass();
    p1.setBindGroup(0, this.splatBG);
    p1.setPipeline(this.pClear);
    p1.dispatchWorkgroups(Math.ceil(numTiles / 64));
    if (hybrid) {
      p1.setPipeline(this.pRaytrace);
      p1.dispatchWorkgroups(this.tilesX, this.tilesY);
    }
    if (this.splatCount > 0) {
      p1.setPipeline(this.pProj);
      p1.dispatchWorkgroups(Math.ceil(this.splatCount / 64));
      if (!hybrid) {
        p1.setPipeline(this.pHiZ);
        p1.dispatchWorkgroups(Math.ceil((this.splatCount * 2) / 64));
      }
      p1.setPipeline(this.pScatter);
      p1.dispatchWorkgroups(Math.ceil((this.splatCount * 2) / 64));
      p1.setPipeline(this.pSort);
      p1.dispatchWorkgroups(numTiles);
    }
    p1.setPipeline(this.pRast);
    p1.dispatchWorkgroups(this.tilesX, this.tilesY);
    p1.end();
  }

  encodeHybridFrame(encoder) {
    this.encodeSplatFrame(encoder, { hybrid: true });
  }

  encodeDenseVoxelFrame(encoder) {
    const cpass = encoder.beginComputePass();
    cpass.setPipeline(this.pVoxel);
    cpass.setBindGroup(0, this.voxelBG);
    cpass.dispatchWorkgroups(Math.ceil(this.width / 8), Math.ceil(this.height / 8));
    cpass.end();
  }

  async renderFrameReadback(camera, opts = {}) {
    const mode = opts.mode || 'splats';
    const isHybrid = mode === 'hybrid' || Boolean(opts.hybridMode);
    this.writeRenderUniforms(camera, { ...opts, hybridMode: isHybrid });
    const enc = this.device.createCommandEncoder();
    if (mode === 'dense_voxels') {
      this.encodeDenseVoxelFrame(enc);
    } else {
      this.encodeSplatFrame(enc, { hybrid: isHybrid });
    }
    enc.copyBufferToBuffer(this.fbBuf, 0, this.readbackBuf, 0, this.width * this.height * 4);
    this.device.queue.submit([enc.finish()]);
    await this.readbackBuf.mapAsync(GPUMapMode.READ);
    const pixels = new Uint8Array(this.readbackBuf.getMappedRange().slice(0));
    this.readbackBuf.unmap();
    return pixels;
  }

  async benchmarkFPS(camera, { mode = 'splats', frames = 80, ...opts } = {}) {
    const isHybrid = mode === 'hybrid' || Boolean(opts.hybridMode);
    this.writeRenderUniforms(camera, { ...opts, hybridMode: isHybrid });
    const warm = this.device.createCommandEncoder();
    if (mode === 'dense_voxels') this.encodeDenseVoxelFrame(warm);
    else this.encodeSplatFrame(warm, { hybrid: isHybrid });
    this.device.queue.submit([warm.finish()]);
    await this.device.queue.onSubmittedWorkDone();

    const chunk = 10;
    const t0 = performance.now();
    for (let f = 0; f < frames; f += chunk) {
      const n = Math.min(chunk, frames - f);
      const enc = this.device.createCommandEncoder();
      for (let k = 0; k < n; k++) {
        if (mode === 'dense_voxels') this.encodeDenseVoxelFrame(enc);
        else this.encodeSplatFrame(enc, { hybrid: isHybrid });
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
    for (const k of ['uniformBuf', 'inSplatBuf', 'projSplatBuf', 'tileCountsBuf', 'tileOpaqueZBuf', 'tileEntriesBuf', 'fbBuf', 'hybridBuf', 'readbackBuf']) {
      if (this[k]) {
        try { this[k].destroy(); } catch {}
        this[k] = null;
      }
    }
  }

  destroy() {
    this.destroyBuffers();
    if (this.mirrorBuf) {
      try { this.mirrorBuf.destroy(); } catch {}
      this.mirrorBuf = null;
    }
    if (this.voxelBuf) {
      try { this.voxelBuf.destroy(); } catch {}
      this.voxelBuf = null;
      this._voxelBufBytes = 0;
    }
  }
}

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
