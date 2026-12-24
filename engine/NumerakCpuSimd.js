/**
 * NumerakCpuSimd.js — Unified Isomorphic Loader for Numerak's Rust `#![no_std]` `core::simd` Engine.
 *
 * Automatically selects the fastest CPU-only pure-integer SIMD backend from a single compiled core:
 *   1. Native Multi-Core Node-API Addon (`native/numerak-cpu-simd/pkg/numerak_cpu_simd.node`):
 *      Zero-copy TypedArray pointers into ARM64 NEON / x86-64 AVX2/AVX-512 + persistent P-core pool.
 *   2. Universal `#![no_std]` WASM `simd128` (`native/numerak-cpu-simd/pkg/numerak_cpu_simd.wasm`):
 *      Zero-WGSL browser, mobile, and edge fallback running full 128-bit integer vector instructions.
 *
 * Strictly zero static `node:*` imports so Browser/Vite bundles remain isomorphic.
 */

const PHI = (1 + Math.sqrt(5)) / 2;
const LOG_PHI = Math.log(PHI);
const Q16_ONE = 65536;
const EXACT_CONSTANT_C = 2 - Math.log(Math.sqrt(5)) / LOG_PHI;
const C_Q16 = Math.round(EXACT_CONSTANT_C * Q16_ONE);
const DELTA_Q16 = Q16_ONE - C_Q16;
const LOG2_Q16 = Math.round((Math.log(2) / LOG_PHI) * Q16_ONE);
const GAUSS_STEP_SHIFT = 8;
const GAUSS_MAX_OCTAVES = 36;
const GAUSS_TABLE_LEN = GAUSS_MAX_OCTAVES * (1 << GAUSS_STEP_SHIFT) + 1;

let cachedGaussianLuts = null;

/**
 * Builds the exact Q16.16 Golden Gaussian Logarithm tables (`9,217` entries each)
 * matching `codec/GoldenGloat.js::PHI_PLUS_LUT_Q16` and `PHI_MINUS_LUT_Q16` bit-for-bit.
 */
export function getGloatGaussianLutsQ16() {
  if (cachedGaussianLuts) return cachedGaussianLuts;
  const phiPlus = new Int32Array(GAUSS_TABLE_LEN);
  const phiMinus = new Int32Array(GAUSS_TABLE_LEN);
  const stepInv = 1 / (1 << GAUSS_STEP_SHIFT);
  for (let idx = 0; idx < GAUSS_TABLE_LEN; idx++) {
    const d = idx * stepInv;
    const pp = d === 0 ? Math.log(2) / LOG_PHI : (d === 1 ? 1 : (d === 2 ? (1 - EXACT_CONSTANT_C) : Math.log1p(Math.pow(PHI, -d)) / LOG_PHI));
    const pm = idx === 0
      ? -0x7fffffff
      : (d === 1 ? -2 : (d === 2 ? -1 : (d === 4 ? -EXACT_CONSTANT_C : Math.log1p(-Math.pow(PHI, -d)) / LOG_PHI)));
    phiPlus[idx] = Math.round(pp * Q16_ONE);
    phiMinus[idx] = idx === 0 ? -0x7fffffff : Math.round(pm * Q16_ONE);
  }
  phiPlus[0] = LOG2_Q16;
  phiPlus[1 << GAUSS_STEP_SHIFT] = Q16_ONE;
  phiPlus[2 << GAUSS_STEP_SHIFT] = DELTA_Q16;
  phiMinus[1 << GAUSS_STEP_SHIFT] = -2 * Q16_ONE;
  phiMinus[2 << GAUSS_STEP_SHIFT] = -Q16_ONE;
  phiMinus[4 << GAUSS_STEP_SHIFT] = -C_Q16;
  cachedGaussianLuts = Object.freeze({ phiPlus, phiMinus });
  return cachedGaussianLuts;
}

function isNodeRuntime() {
  return typeof process !== 'undefined' && Boolean(process.versions && process.versions.node);
}

const minFheRlkPackCache = new WeakMap();
const heKskRns6PackCache = new WeakMap();

/**
 * Packs a `GoldenFHEMinimal` 6-digit `relinKey` into flat `[aHat[l][d], bHat[l][d]]` (`6,144` u32s),
 * cached per key object via `WeakMap` so repeated multiplications incur zero JS packing overhead.
 */
export function packMinFheRelinKey(relinKey) {
  if (!relinKey || relinKey.format !== 'numerak-min-fhe-rlk-v1') {
    throw new TypeError('Expected a valid GoldenFHEMinimal relinKey (numerak-min-fhe-rlk-v1)');
  }
  let flat = minFheRlkPackCache.get(relinKey);
  if (flat) return flat;
  flat = new Uint32Array(24 * 256);
  for (let l = 0; l < 2; l++) {
    for (let d = 0; d < 6; d++) {
      flat.set(relinKey.aHat[d][l], (l * 6 + d) * 256);
      flat.set(relinKey.bHat[d][l], (12 + l * 6 + d) * 256);
    }
  }
  minFheRlkPackCache.set(relinKey, flat);
  return flat;
}

/**
 * Packs a `GoldenHE128`/`GoldenHE256` 6-digit RNS-native key-switching key (`rlk6` or `gsk6`)
 * into flat `[aHat[l=0..3][d=0..6], bHat[l=0..3][d=0..6]]` (`36 * N` u32s), cached per key object.
 */
export function packHeKskRns6(ksk6) {
  if (
    !ksk6 ||
    (ksk6.format !== 'numerak-golden-he128-rlk-rns6-v1' && ksk6.format !== 'numerak-golden-he128-gsk-rns6-v1')
  ) {
    throw new TypeError('Expected a valid RNS-6 key-switching key (rlk-rns6-v1 or gsk-rns6-v1)');
  }
  let flat = heKskRns6PackCache.get(ksk6);
  if (flat) return flat;
  const N = ksk6.N;
  flat = new Uint32Array(36 * N);
  for (let l = 0; l < 3; l++) {
    for (let d = 0; d < 6; d++) {
      flat.set(ksk6.aHatRows[d][l], (l * 6 + d) * N);
      flat.set(ksk6.bHatRows[d][l], (18 + l * 6 + d) * N);
    }
  }
  heKskRns6PackCache.set(ksk6, flat);
  return flat;
}

/**
 * Loads the Native Multi-Core `core::simd` Node-API `.node` addon (Node.js only, zero-copy).
 */
export async function loadNativeCpuSimd({ addonPath = null } = {}) {
  if (!isNodeRuntime()) {
    throw new Error('Native N-API CPU SIMD addon is only supported in Node.js runtimes');
  }
  const modName = 'node:module';
  const urlName = 'node:url';
  const pathName = 'node:path';
  const { createRequire } = await import(/* @vite-ignore */ modName);
  const { fileURLToPath } = await import(/* @vite-ignore */ urlName);
  const path = await import(/* @vite-ignore */ pathName);

  const resolvedPath =
    addonPath ||
    path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../native/numerak-cpu-simd/pkg/numerak_cpu_simd.node');

  const req = createRequire(import.meta.url);
  const native = req(resolvedPath);
  const defaultLuts = getGloatGaussianLutsQ16();

  // Reusable flat ciphertext staging buffers for high-level object wrappers
  const minA = new Uint32Array(1024);
  const minB = new Uint32Array(1024);
  const minOut = new Uint32Array(1024);
  const heA = new Uint32Array(6 * 8192);
  const heB = new Uint32Array(6 * 8192);
  const heOut = new Uint32Array(6 * 8192);

  return Object.freeze({
    kind: 'native',
    info: () => native.info(),
    minFheNttForward: (polyU32, primeIdx) => native.minFheNttForward(polyU32, primeIdx >>> 0),
    minFheNttInverse: (polyU32, primeIdx) => native.minFheNttInverse(polyU32, primeIdx >>> 0),
    minFheBfvTensor5: (flatInU32, flatOutU32) => native.minFheBfvTensor5(flatInU32, flatOutU32),
    minFheMulFull: (ctAFlat1024, ctBFlat1024, rlkFlat6144, ctOutFlat1024) =>
      native.minFheMulFull(ctAFlat1024, ctBFlat1024, rlkFlat6144, ctOutFlat1024),
    heBfvMulRns6Full: (ctAFlat6N, ctBFlat6N, rlk6Flat36N, ctOutFlat6N, n, tMod) =>
      native.heBfvMulRns6Full(ctAFlat6N, ctBFlat6N, rlk6Flat36N, ctOutFlat6N, n >>> 0, tMod >>> 0),
    heGaloisRns6Full: (ctInFlat6N, gsk6Flat36N, ctOutFlat6N, n, gElem) =>
      native.heGaloisRns6Full(ctInFlat6N, gsk6Flat36N, ctOutFlat6N, n >>> 0, gElem >>> 0),

    minFheMul(ctA, ctB, relinKey) {
      const rlkFlat = packMinFheRelinKey(relinKey);
      minA.set(ctA.a[0], 0);
      minA.set(ctA.a[1], 256);
      minA.set(ctA.b[0], 512);
      minA.set(ctA.b[1], 768);
      minB.set(ctB.a[0], 0);
      minB.set(ctB.a[1], 256);
      minB.set(ctB.b[0], 512);
      minB.set(ctB.b[1], 768);
      native.minFheMulFull(minA, minB, rlkFlat, minOut);
      return Object.freeze({
        format: 'numerak-min-fhe-ct-v1',
        a: [new Uint32Array(minOut.subarray(0, 256)), new Uint32Array(minOut.subarray(256, 512))],
        b: [new Uint32Array(minOut.subarray(512, 768)), new Uint32Array(minOut.subarray(768, 1024))],
        scale: (ctA.scale || 1) * (ctB.scale || 1),
        mulDepth: Math.max(ctA.mulDepth || 0, ctB.mulDepth || 0) + 1
      });
    },

    he128Mul(ctA, ctB, rlk6) {
      const N = ctA.N;
      const rlkFlat = packHeKskRns6(rlk6);
      for (let l = 0; l < 3; l++) {
        heA.set(ctA.a[l], l * N);
        heA.set(ctA.b[l], (3 + l) * N);
        heB.set(ctB.a[l], l * N);
        heB.set(ctB.b[l], (3 + l) * N);
      }
      native.heBfvMulRns6Full(heA, heB, rlkFlat, heOut, N >>> 0, ctA.tMod >>> 0);
      return {
        format: 'numerak-golden-he128-ct-v1',
        tMod: ctA.tMod,
        N,
        a: [
          new Uint32Array(heOut.subarray(0, N)),
          new Uint32Array(heOut.subarray(N, 2 * N)),
          new Uint32Array(heOut.subarray(2 * N, 3 * N))
        ],
        b: [
          new Uint32Array(heOut.subarray(3 * N, 4 * N)),
          new Uint32Array(heOut.subarray(4 * N, 5 * N)),
          new Uint32Array(heOut.subarray(5 * N, 6 * N))
        ]
      };
    },

    he128ApplyGalois(ct, gsk6) {
      const N = ct.N;
      const gskFlat = packHeKskRns6(gsk6);
      for (let l = 0; l < 3; l++) {
        heA.set(ct.a[l], l * N);
        heA.set(ct.b[l], (3 + l) * N);
      }
      native.heGaloisRns6Full(heA, gskFlat, heOut, N >>> 0, gsk6.g >>> 0);
      return {
        format: 'numerak-golden-he128-ct-v1',
        tMod: ct.tMod,
        N,
        a: [
          new Uint32Array(heOut.subarray(0, N)),
          new Uint32Array(heOut.subarray(N, 2 * N)),
          new Uint32Array(heOut.subarray(2 * N, 3 * N))
        ],
        b: [
          new Uint32Array(heOut.subarray(3 * N, 4 * N)),
          new Uint32Array(heOut.subarray(4 * N, 5 * N)),
          new Uint32Array(heOut.subarray(5 * N, 6 * N))
        ]
      };
    },

    heNttForwardBatch: (inU32, outU32, n, primeIndicesU32) =>
      native.heNttForwardBatch(inU32, outU32, n >>> 0, primeIndicesU32),
    heNttInverseBatch: (inU32, outU32, n, primeIndicesU32) =>
      native.heNttInverseBatch(inU32, outU32, n >>> 0, primeIndicesU32),
    arx512XorStream: (key32U8, nonce12U8, counter, inU8, outU8) =>
      native.arx512XorStream(key32U8, nonce12U8, counter >>> 0, inU8, outU8),
    arx1024XorStream: (key64U8, nonce24U8, counter, inU8, outU8) =>
      native.arx1024XorStream(key64U8, nonce24U8, counter >>> 0, inU8, outU8),
    lucasMacL313: (otkU8, aadU8, ctU8, outTag28U8 = new Uint8Array(28)) => {
      native.lucasMacL313(otkU8, aadU8, ctU8, outTag28U8);
      return outTag28U8;
    },
    gloat16Mul: (aU16, bU16, outU16) => native.gloat16Mul(aU16, bU16, outU16),
    gloat16Div: (aU16, bU16, outU16) => native.gloat16Div(aU16, bU16, outU16),
    gloat16Sqrt: (aU16, outU16) => native.gloat16Sqrt(aU16, outU16),
    gloat16Rsqrt: (aU16, outU16) => native.gloat16Rsqrt(aU16, outU16),
    gloat16Add: (aU16, bU16, outU16, pSubrungs = 256, phiPlus = defaultLuts.phiPlus, phiMinus = defaultLuts.phiMinus) =>
      native.gloat16Add(aU16, bU16, outU16, pSubrungs >>> 0, phiPlus, phiMinus),
    gloat8Mul: (aU8, bU8, outU8) => native.gloat8Mul(aU8, bU8, outU8),
    gloat8AddPosSwizzle: (aU8, bU8, outU8) => native.gloat8AddPosSwizzle(aU8, bU8, outU8),
    mwnAddBatch: (aU32, bU32, outU32, limbCount, batchCount) =>
      native.mwnAddBatch(aU32, bU32, outU32, limbCount >>> 0, batchCount >>> 0),
    mwnMulBatch: (aU32, bU32, outU32, limbCount, batchCount) =>
      native.mwnMulBatch(aU32, bU32, outU32, limbCount >>> 0, batchCount >>> 0),
    mwnMontMulCiosBatch: (aU32, bU32, modU32, outU32, limbCount, batchCount) =>
      native.mwnMontMulCiosBatch(aU32, bU32, modU32, outU32, limbCount >>> 0, batchCount >>> 0),
    heRns3LagrangeScaleShare: (shareU32, lambda3, outU32, n) =>
      native.heRns3LagrangeScaleShare(shareU32, lambda3[0] >>> 0, lambda3[1] >>> 0, lambda3[2] >>> 0, outU32, n >>> 0),
    heRns3PolyMulAcc: (aU32, bHatU32, addU32OrNull, negateProd, outU32, n) =>
      native.heRns3PolyMulAcc(
        aU32,
        bHatU32,
        addU32OrNull || aU32,
        addU32OrNull ? 1 : 0,
        negateProd ? 1 : 0,
        outU32,
        n >>> 0
      ),
    heThresholdRefreshShare: (ctAU32, sTildeHatU32, smudgeLoU32, smudgeHiI32, maskRI32, outHU32, n, tMod) =>
      native.heThresholdRefreshShare(ctAU32, sTildeHatU32, smudgeLoU32, smudgeHiI32, maskRI32, outHU32, n >>> 0, tMod >>> 0),
    heThresholdAggregateBlindedDecode: (ctBU32, shareHFlatU32, shareCount, outMU32, n, tMod) =>
      native.heThresholdAggregateBlindedDecode(ctBU32, shareHFlatU32, shareCount >>> 0, outMU32, n >>> 0, tMod >>> 0),
    wrapRelayHopArx512: (nextBandBig, routeTag8U8, innerFlags, innerU8, hopKey32U8, nonce12U8, outU8) => {
      const b = BigInt(nextBandBig);
      const lo = Number(b & 0xffffffffn) >>> 0;
      const hi = Number((b >> 32n) & 0xffffffffn) >>> 0;
      return native.wrapRelayHopArx512(lo, hi, routeTag8U8, innerFlags >>> 0, innerU8, hopKey32U8, nonce12U8, outU8) >>> 0;
    },
    peelRelayHopArx512: (envU8, hopKey32U8, outMeta20U8, outInnerU8) =>
      native.peelRelayHopArx512(envU8, hopKey32U8, outMeta20U8, outInnerU8) >>> 0,
    zkSparseTernaryMulRns3: (aU32, cIdxU32, cSgnI8, outU32, n) =>
      native.zkSparseTernaryMulRns3(aU32, cIdxU32, cSgnI8, outU32, n >>> 0),
    zkSparseTernaryMulI64: (aLoU32, aHiI32, cIdxU32, cSgnI8, outLoU32, outHiI32, n) =>
      native.zkSparseTernaryMulI64(aLoU32, aHiI32, cIdxU32, cSgnI8, outLoU32, outHiI32, n >>> 0),
    zkRns3CheckInfNormU90: (limbsU32, maxB0, maxB1, maxB2, n) =>
      (native.zkRns3CheckInfNormU90(limbsU32, maxB0 >>> 0, maxB1 >>> 0, maxB2 >>> 0, n >>> 0) >>> 0) !== 0,
    zkLatticeLinearVerifyRns3: (aU32, zHatU32, zeU32OrNull, cIdxU32, cSgnI8, targetU32, negateAz, outWU32, n) =>
      native.zkLatticeLinearVerifyRns3(
        aU32,
        zHatU32,
        zeU32OrNull || aU32,
        zeU32OrNull ? 1 : 0,
        cIdxU32,
        cSgnI8,
        targetU32,
        negateAz ? 1 : 0,
        outWU32,
        n >>> 0
      ),
    zkFpNttForward: (aU32) => native.zkFpNttForward(aU32),
    zkFpNttInverse: (aU32) => native.zkFpNttInverse(aU32),
    zkFpCosetEvalBatch: (coeffsU32, outLdeU32, polyLen, ldeLen, numCols, cosetShift) =>
      native.zkFpCosetEvalBatch(coeffsU32, outLdeU32, polyLen >>> 0, ldeLen >>> 0, numCols >>> 0, cosetShift >>> 0),
    zkMerkleHashU32Rows: (rowsU32, rowWidthU32, numRows, outLeavesU8) =>
      native.zkMerkleHashU32Rows(rowsU32, rowWidthU32 >>> 0, numRows >>> 0, outLeavesU8),
    zkMerkleBuildLayer: (childrenU8, numParents, outParentsU8) =>
      native.zkMerkleBuildLayer(childrenU8, numParents >>> 0, outParentsU8),
    zkFriFoldLayerFp4: (evalsU32, beta4, cosetShift, layerLen, outNextU32) =>
      native.zkFriFoldLayerFp4(
        evalsU32,
        beta4[0] >>> 0,
        beta4[1] >>> 0,
        beta4[2] >>> 0,
        beta4[3] >>> 0,
        cosetShift >>> 0,
        layerLen >>> 0,
        outNextU32
      )
  });
}

/**
 * Loads the `#![no_std]` WASM `simd128` module (`numerak_cpu_simd.wasm`) in Node.js or Browser.
 */
export async function loadWasmCpuSimd({ wasmBytes = null, wasmUrl = null } = {}) {
  let bytes = wasmBytes;
  if (!bytes) {
    if (wasmUrl) {
      const resp = await fetch(wasmUrl);
      if (!resp.ok) throw new Error(`Failed to fetch WASM SIMD module from ${wasmUrl}: ${resp.status}`);
      bytes = new Uint8Array(await resp.arrayBuffer());
    } else if (isNodeRuntime()) {
      const fsName = 'node:fs/promises';
      const urlName = 'node:url';
      const pathName = 'node:path';
      const fs = await import(/* @vite-ignore */ fsName);
      const { fileURLToPath } = await import(/* @vite-ignore */ urlName);
      const path = await import(/* @vite-ignore */ pathName);
      const defaultWasm = path.resolve(
        path.dirname(fileURLToPath(import.meta.url)),
        '../native/numerak-cpu-simd/pkg/numerak_cpu_simd.wasm'
      );
      bytes = new Uint8Array(await fs.readFile(defaultWasm));
    } else {
      const url = new URL('../native/numerak-cpu-simd/pkg/numerak_cpu_simd.wasm', import.meta.url);
      const resp = await fetch(url);
      if (!resp.ok) throw new Error(`Failed to fetch default WASM SIMD module: ${resp.status}`);
      bytes = new Uint8Array(await resp.arrayBuffer());
    }
  }

  const { instance } = await WebAssembly.instantiate(bytes, {});
  const ex = instance.exports;
  const mem = ex.memory;
  const basePtr = ex.wasm_scratch_ptr() >>> 0;
  const scratchBytes = ex.wasm_scratch_len() >>> 0;
  const defaultLuts = getGloatGaussianLutsQ16();

  const u8View = () => new Uint8Array(mem.buffer);
  const u16View = () => new Uint16Array(mem.buffer);
  const u32View = () => new Uint32Array(mem.buffer);
  const i32View = () => new Int32Array(mem.buffer);

  // Layout inside the 4 MiB zero-file-size WASM scratch BSS:
  //   [0 .. ~2.5 MiB)       : general working scratch (`workCapBytes`)
  //   [heKskCachePtr ..)    : 1,200 KiB cached RNS-6 RLK/GSK slot (fits N=8192 1,152 KiB)
  //   [minRlkCachePtr ..)   : 32 KiB cached GoldenFHEMinimal RelinKey slot (24 KiB)
  //   [lutPlusPtr ..)       : 80 KiB cached Gloat16 Gaussian LUTs
  const topReserveBytes = 1360 * 1024;
  const workCapBytes = scratchBytes - topReserveBytes;
  const heKskCachePtr = (basePtr + workCapBytes + 63) & ~63;
  const minRlkCachePtr = (heKskCachePtr + 1200 * 1024 + 63) & ~63;
  const lutPlusPtr = (minRlkCachePtr + 32 * 1024 + 63) & ~63;
  const lutMinusPtr = (lutPlusPtr + GAUSS_TABLE_LEN * 4 + 63) & ~63;
  let lutsUploaded = false;
  let cachedMinRlkRef = null;
  let cachedHeKskRef = null;

  function ensureGloatLuts(phiPlus, phiMinus) {
    if (lutsUploaded && phiPlus === defaultLuts.phiPlus && phiMinus === defaultLuts.phiMinus) return;
    const iv = i32View();
    iv.set(phiPlus, lutPlusPtr >>> 2);
    iv.set(phiMinus, lutMinusPtr >>> 2);
    lutsUploaded = phiPlus === defaultLuts.phiPlus && phiMinus === defaultLuts.phiMinus;
  }

  function ensureMinRlkUploaded(rlkFlat) {
    if (cachedMinRlkRef === rlkFlat) return minRlkCachePtr;
    u32View().set(rlkFlat.subarray(0, 6144), minRlkCachePtr >>> 2);
    cachedMinRlkRef = rlkFlat;
    return minRlkCachePtr;
  }

  function ensureHeKskUploaded(kskFlat, lenWords) {
    if (cachedHeKskRef === kskFlat) return heKskCachePtr;
    u32View().set(kskFlat.subarray(0, lenWords), heKskCachePtr >>> 2);
    cachedHeKskRef = kskFlat;
    return heKskCachePtr;
  }

  return Object.freeze({
    kind: 'wasm',
    wasmByteLength: bytes.byteLength,
    info: () => ({
      backend: 'rust-core-simd-wasm128',
      arch: 'wasm32',
      u32Lanes: ex.numerak_simd_lanes_u32() >>> 0,
      threads: 1,
      wasmBytes: bytes.byteLength
    }),

    minFheNttForward(polyU32, primeIdx) {
      const uv = u32View();
      const ptr = basePtr;
      uv.set(polyU32.subarray(0, 256), ptr >>> 2);
      ex.numerak_min_fhe_ntt_forward(ptr, primeIdx >>> 0);
      polyU32.set(uv.subarray(ptr >>> 2, (ptr >>> 2) + 256), 0);
    },

    minFheNttInverse(polyU32, primeIdx) {
      const uv = u32View();
      const ptr = basePtr;
      uv.set(polyU32.subarray(0, 256), ptr >>> 2);
      ex.numerak_min_fhe_ntt_inverse(ptr, primeIdx >>> 0);
      polyU32.set(uv.subarray(ptr >>> 2, (ptr >>> 2) + 256), 0);
    },

    minFheBfvTensor5(flatInU32, flatOutU32) {
      const uv = u32View();
      const inPtr = basePtr;
      const outPtr = (inPtr + 4 * 5 * 256 * 4 + 63) & ~63;
      uv.set(flatInU32.subarray(0, 4 * 5 * 256), inPtr >>> 2);
      ex.numerak_min_fhe_bfv_tensor5(inPtr, outPtr);
      flatOutU32.set(uv.subarray(outPtr >>> 2, (outPtr >>> 2) + 3 * 5 * 256), 0);
    },

    minFheMulFull(ctAFlat1024, ctBFlat1024, rlkFlat6144, ctOutFlat1024) {
      const uv = u32View();
      const aPtr = basePtr;
      const bPtr = (aPtr + 1024 * 4 + 63) & ~63;
      const oPtr = (bPtr + 1024 * 4 + 63) & ~63;
      const rPtr = ensureMinRlkUploaded(rlkFlat6144);
      uv.set(ctAFlat1024.subarray(0, 1024), aPtr >>> 2);
      uv.set(ctBFlat1024.subarray(0, 1024), bPtr >>> 2);
      ex.numerak_min_fhe_mul_full(aPtr, bPtr, rPtr, oPtr);
      ctOutFlat1024.set(uv.subarray(oPtr >>> 2, (oPtr >>> 2) + 1024), 0);
    },

    heBfvMulRns6Full(ctAFlat6N, ctBFlat6N, rlk6Flat36N, ctOutFlat6N, n, tMod) {
      const words = 6 * n;
      const uv = u32View();
      const aPtr = basePtr;
      const bPtr = (aPtr + words * 4 + 63) & ~63;
      const oPtr = (bPtr + words * 4 + 63) & ~63;
      const rPtr = ensureHeKskUploaded(rlk6Flat36N, 36 * n);
      uv.set(ctAFlat6N.subarray(0, words), aPtr >>> 2);
      uv.set(ctBFlat6N.subarray(0, words), bPtr >>> 2);
      ex.numerak_he_bfv_mul_rns6_full(aPtr, bPtr, rPtr, oPtr, n >>> 0, tMod >>> 0);
      ctOutFlat6N.set(uv.subarray(oPtr >>> 2, (oPtr >>> 2) + words), 0);
    },

    heGaloisRns6Full(ctInFlat6N, gsk6Flat36N, ctOutFlat6N, n, gElem) {
      const words = 6 * n;
      const uv = u32View();
      const inPtr = basePtr;
      const oPtr = (inPtr + words * 4 + 63) & ~63;
      const kPtr = ensureHeKskUploaded(gsk6Flat36N, 36 * n);
      uv.set(ctInFlat6N.subarray(0, words), inPtr >>> 2);
      ex.numerak_he_galois_rns6_full(inPtr, kPtr, oPtr, n >>> 0, gElem >>> 0);
      ctOutFlat6N.set(uv.subarray(oPtr >>> 2, (oPtr >>> 2) + words), 0);
    },

    minFheMul(ctA, ctB, relinKey) {
      const rlkFlat = packMinFheRelinKey(relinKey);
      const uv = u32View();
      const aPtr = basePtr;
      const bPtr = (aPtr + 1024 * 4 + 63) & ~63;
      const oPtr = (bPtr + 1024 * 4 + 63) & ~63;
      const rPtr = ensureMinRlkUploaded(rlkFlat);
      const aIdx = aPtr >>> 2;
      const bIdx = bPtr >>> 2;
      const oIdx = oPtr >>> 2;
      uv.set(ctA.a[0], aIdx);
      uv.set(ctA.a[1], aIdx + 256);
      uv.set(ctA.b[0], aIdx + 512);
      uv.set(ctA.b[1], aIdx + 768);
      uv.set(ctB.a[0], bIdx);
      uv.set(ctB.a[1], bIdx + 256);
      uv.set(ctB.b[0], bIdx + 512);
      uv.set(ctB.b[1], bIdx + 768);
      ex.numerak_min_fhe_mul_full(aPtr, bPtr, rPtr, oPtr);
      return Object.freeze({
        format: 'numerak-min-fhe-ct-v1',
        a: [new Uint32Array(uv.subarray(oIdx, oIdx + 256)), new Uint32Array(uv.subarray(oIdx + 256, oIdx + 512))],
        b: [new Uint32Array(uv.subarray(oIdx + 512, oIdx + 768)), new Uint32Array(uv.subarray(oIdx + 768, oIdx + 1024))],
        scale: (ctA.scale || 1) * (ctB.scale || 1),
        mulDepth: Math.max(ctA.mulDepth || 0, ctB.mulDepth || 0) + 1
      });
    },

    he128Mul(ctA, ctB, rlk6) {
      const N = ctA.N;
      const words = 6 * N;
      const rlkFlat = packHeKskRns6(rlk6);
      const uv = u32View();
      const aPtr = basePtr;
      const bPtr = (aPtr + words * 4 + 63) & ~63;
      const oPtr = (bPtr + words * 4 + 63) & ~63;
      const rPtr = ensureHeKskUploaded(rlkFlat, 36 * N);
      const aIdx = aPtr >>> 2;
      const bIdx = bPtr >>> 2;
      const oIdx = oPtr >>> 2;
      for (let l = 0; l < 3; l++) {
        uv.set(ctA.a[l], aIdx + l * N);
        uv.set(ctA.b[l], aIdx + (3 + l) * N);
        uv.set(ctB.a[l], bIdx + l * N);
        uv.set(ctB.b[l], bIdx + (3 + l) * N);
      }
      ex.numerak_he_bfv_mul_rns6_full(aPtr, bPtr, rPtr, oPtr, N >>> 0, ctA.tMod >>> 0);
      return {
        format: 'numerak-golden-he128-ct-v1',
        tMod: ctA.tMod,
        N,
        a: [
          new Uint32Array(uv.subarray(oIdx, oIdx + N)),
          new Uint32Array(uv.subarray(oIdx + N, oIdx + 2 * N)),
          new Uint32Array(uv.subarray(oIdx + 2 * N, oIdx + 3 * N))
        ],
        b: [
          new Uint32Array(uv.subarray(oIdx + 3 * N, oIdx + 4 * N)),
          new Uint32Array(uv.subarray(oIdx + 4 * N, oIdx + 5 * N)),
          new Uint32Array(uv.subarray(oIdx + 5 * N, oIdx + 6 * N))
        ]
      };
    },

    he128ApplyGalois(ct, gsk6) {
      const N = ct.N;
      const words = 6 * N;
      const gskFlat = packHeKskRns6(gsk6);
      const uv = u32View();
      const inPtr = basePtr;
      const oPtr = (inPtr + words * 4 + 63) & ~63;
      const kPtr = ensureHeKskUploaded(gskFlat, 36 * N);
      const inIdx = inPtr >>> 2;
      const oIdx = oPtr >>> 2;
      for (let l = 0; l < 3; l++) {
        uv.set(ct.a[l], inIdx + l * N);
        uv.set(ct.b[l], inIdx + (3 + l) * N);
      }
      ex.numerak_he_galois_rns6_full(inPtr, kPtr, oPtr, N >>> 0, gsk6.g >>> 0);
      return {
        format: 'numerak-golden-he128-ct-v1',
        tMod: ct.tMod,
        N,
        a: [
          new Uint32Array(uv.subarray(oIdx, oIdx + N)),
          new Uint32Array(uv.subarray(oIdx + N, oIdx + 2 * N)),
          new Uint32Array(uv.subarray(oIdx + 2 * N, oIdx + 3 * N))
        ],
        b: [
          new Uint32Array(uv.subarray(oIdx + 3 * N, oIdx + 4 * N)),
          new Uint32Array(uv.subarray(oIdx + 4 * N, oIdx + 5 * N)),
          new Uint32Array(uv.subarray(oIdx + 5 * N, oIdx + 6 * N))
        ]
      };
    },

    heNttForwardBatch(inU32, outU32, n, primeIndicesU32) {
      const count = primeIndicesU32.length;
      const polyBytes = count * n * 4;
      const inPtr = basePtr;
      const outPtr = (inPtr + polyBytes + 63) & ~63;
      const idxPtr = (outPtr + polyBytes + 63) & ~63;
      const uv = u32View();
      uv.set(inU32.subarray(0, count * n), inPtr >>> 2);
      uv.set(primeIndicesU32, idxPtr >>> 2);
      ex.numerak_he_ntt_forward_batch(inPtr, outPtr, n >>> 0, idxPtr, count >>> 0);
      outU32.set(uv.subarray(outPtr >>> 2, (outPtr >>> 2) + count * n), 0);
    },

    heNttInverseBatch(inU32, outU32, n, primeIndicesU32) {
      const count = primeIndicesU32.length;
      const polyBytes = count * n * 4;
      const inPtr = basePtr;
      const outPtr = (inPtr + polyBytes + 63) & ~63;
      const idxPtr = (outPtr + polyBytes + 63) & ~63;
      const uv = u32View();
      uv.set(inU32.subarray(0, count * n), inPtr >>> 2);
      uv.set(primeIndicesU32, idxPtr >>> 2);
      ex.numerak_he_ntt_inverse_batch(inPtr, outPtr, n >>> 0, idxPtr, count >>> 0);
      outU32.set(uv.subarray(outPtr >>> 2, (outPtr >>> 2) + count * n), 0);
    },

    arx512XorStream(key32U8, nonce12U8, counter, inU8, outU8) {
      const b = u8View();
      const keyPtr = basePtr;
      const noncePtr = keyPtr + 64;
      const dataPtr = noncePtr + 64;
      const maxChunk = ((workCapBytes - 256) >>> 1) & ~255;
      b.set(key32U8.subarray(0, 32), keyPtr);
      b.set(nonce12U8.subarray(0, 12), noncePtr);
      const n = Math.min(inU8.length, outU8.length);
      let off = 0;
      let ctr = counter >>> 0;
      while (off < n) {
        const take = Math.min(maxChunk, n - off);
        const outPtr = dataPtr + maxChunk;
        b.set(inU8.subarray(off, off + take), dataPtr);
        ex.numerak_arx512_xor_stream(keyPtr, noncePtr, ctr, dataPtr, outPtr, take >>> 0);
        outU8.set(b.subarray(outPtr, outPtr + take), off);
        off += take;
        ctr = (ctr + (take >>> 6)) >>> 0;
      }
    },

    arx1024XorStream(key64U8, nonce24U8, counter, inU8, outU8) {
      const b = u8View();
      const keyPtr = basePtr;
      const noncePtr = keyPtr + 64;
      const dataPtr = noncePtr + 64;
      const maxChunk = ((workCapBytes - 256) >>> 1) & ~511;
      b.set(key64U8.subarray(0, 64), keyPtr);
      b.set(nonce24U8.subarray(0, 24), noncePtr);
      const n = Math.min(inU8.length, outU8.length);
      let off = 0;
      let ctr = counter >>> 0;
      while (off < n) {
        const take = Math.min(maxChunk, n - off);
        const outPtr = dataPtr + maxChunk;
        b.set(inU8.subarray(off, off + take), dataPtr);
        ex.numerak_arx1024_xor_stream(keyPtr, noncePtr, ctr, dataPtr, outPtr, take >>> 0);
        outU8.set(b.subarray(outPtr, outPtr + take), off);
        off += take;
        ctr = (ctr + (take >>> 7)) >>> 0;
      }
    },

    lucasMacL313(otkU8, aadU8, ctU8, outTag28U8 = new Uint8Array(28)) {
      const b = u8View();
      const otkPtr = basePtr;
      const tagPtr = (otkPtr + otkU8.length + 63) & ~63;
      const aadPtr = (tagPtr + 64) & ~63;
      const ctPtr = (aadPtr + aadU8.length + 63) & ~63;
      b.set(otkU8, otkPtr);
      b.set(aadU8, aadPtr);
      b.set(ctU8, ctPtr);
      ex.numerak_lucas_mac_l313(otkPtr, otkU8.length >>> 0, aadPtr, aadU8.length >>> 0, ctPtr, ctU8.length >>> 0, tagPtr);
      outTag28U8.set(b.subarray(tagPtr, tagPtr + 28), 0);
      return outTag28U8;
    },

    gloat16Mul(aU16, bU16, outU16) {
      const n = Math.min(aU16.length, bU16.length, outU16.length);
      const maxElems = Math.floor(workCapBytes / 6) & ~7;
      const v16 = u16View();
      const aPtr = basePtr;
      const bPtr = (aPtr + maxElems * 2 + 63) & ~63;
      const oPtr = (bPtr + maxElems * 2 + 63) & ~63;
      for (let off = 0; off < n; off += maxElems) {
        const take = Math.min(maxElems, n - off);
        v16.set(aU16.subarray(off, off + take), aPtr >>> 1);
        v16.set(bU16.subarray(off, off + take), bPtr >>> 1);
        ex.numerak_gloat16_mul(aPtr, bPtr, oPtr, take >>> 0);
        outU16.set(v16.subarray(oPtr >>> 1, (oPtr >>> 1) + take), off);
      }
    },

    gloat16Div(aU16, bU16, outU16) {
      const n = Math.min(aU16.length, bU16.length, outU16.length);
      const maxElems = Math.floor(workCapBytes / 6) & ~7;
      const v16 = u16View();
      const aPtr = basePtr;
      const bPtr = (aPtr + maxElems * 2 + 63) & ~63;
      const oPtr = (bPtr + maxElems * 2 + 63) & ~63;
      for (let off = 0; off < n; off += maxElems) {
        const take = Math.min(maxElems, n - off);
        v16.set(aU16.subarray(off, off + take), aPtr >>> 1);
        v16.set(bU16.subarray(off, off + take), bPtr >>> 1);
        ex.numerak_gloat16_div(aPtr, bPtr, oPtr, take >>> 0);
        outU16.set(v16.subarray(oPtr >>> 1, (oPtr >>> 1) + take), off);
      }
    },

    gloat16Sqrt(aU16, outU16) {
      const n = Math.min(aU16.length, outU16.length);
      const maxElems = Math.floor(workCapBytes / 4) & ~7;
      const v16 = u16View();
      const aPtr = basePtr;
      const oPtr = (aPtr + maxElems * 2 + 63) & ~63;
      for (let off = 0; off < n; off += maxElems) {
        const take = Math.min(maxElems, n - off);
        v16.set(aU16.subarray(off, off + take), aPtr >>> 1);
        ex.numerak_gloat16_sqrt(aPtr, oPtr, take >>> 0);
        outU16.set(v16.subarray(oPtr >>> 1, (oPtr >>> 1) + take), off);
      }
    },

    gloat16Rsqrt(aU16, outU16) {
      const n = Math.min(aU16.length, outU16.length);
      const maxElems = Math.floor(workCapBytes / 4) & ~7;
      const v16 = u16View();
      const aPtr = basePtr;
      const oPtr = (aPtr + maxElems * 2 + 63) & ~63;
      for (let off = 0; off < n; off += maxElems) {
        const take = Math.min(maxElems, n - off);
        v16.set(aU16.subarray(off, off + take), aPtr >>> 1);
        ex.numerak_gloat16_rsqrt(aPtr, oPtr, take >>> 0);
        outU16.set(v16.subarray(oPtr >>> 1, (oPtr >>> 1) + take), off);
      }
    },

    gloat16Add(aU16, bU16, outU16, pSubrungs = 256, phiPlus = defaultLuts.phiPlus, phiMinus = defaultLuts.phiMinus) {
      ensureGloatLuts(phiPlus, phiMinus);
      const n = Math.min(aU16.length, bU16.length, outU16.length);
      const maxElems = Math.floor(workCapBytes / 6) & ~7;
      const v16 = u16View();
      const aPtr = basePtr;
      const bPtr = (aPtr + maxElems * 2 + 63) & ~63;
      const oPtr = (bPtr + maxElems * 2 + 63) & ~63;
      for (let off = 0; off < n; off += maxElems) {
        const take = Math.min(maxElems, n - off);
        v16.set(aU16.subarray(off, off + take), aPtr >>> 1);
        v16.set(bU16.subarray(off, off + take), bPtr >>> 1);
        ex.numerak_gloat16_add(aPtr, bPtr, oPtr, take >>> 0, pSubrungs >>> 0, lutPlusPtr, lutMinusPtr, phiPlus.length >>> 0);
        outU16.set(v16.subarray(oPtr >>> 1, (oPtr >>> 1) + take), off);
      }
    },

    gloat8Mul(aU8, bU8, outU8) {
      const n = Math.min(aU8.length, bU8.length, outU8.length);
      const maxElems = Math.floor(workCapBytes / 3) & ~15;
      const b = u8View();
      const aPtr = basePtr;
      const bPtr = (aPtr + maxElems + 63) & ~63;
      const oPtr = (bPtr + maxElems + 63) & ~63;
      for (let off = 0; off < n; off += maxElems) {
        const take = Math.min(maxElems, n - off);
        b.set(aU8.subarray(off, off + take), aPtr);
        b.set(bU8.subarray(off, off + take), bPtr);
        ex.numerak_gloat8_mul(aPtr, bPtr, oPtr, take >>> 0);
        outU8.set(b.subarray(oPtr, oPtr + take), off);
      }
    },

    gloat8AddPosSwizzle(aU8, bU8, outU8) {
      const n = Math.min(aU8.length, bU8.length, outU8.length);
      const maxElems = Math.floor(workCapBytes / 3) & ~15;
      const b = u8View();
      const aPtr = basePtr;
      const bPtr = (aPtr + maxElems + 63) & ~63;
      const oPtr = (bPtr + maxElems + 63) & ~63;
      for (let off = 0; off < n; off += maxElems) {
        const take = Math.min(maxElems, n - off);
        b.set(aU8.subarray(off, off + take), aPtr);
        b.set(bU8.subarray(off, off + take), bPtr);
        ex.numerak_gloat8_add_pos_swizzle(aPtr, bPtr, oPtr, take >>> 0);
        outU8.set(b.subarray(oPtr, oPtr + take), off);
      }
    },

    mwnAddBatch(aU32, bU32, outU32, limbCount, batchCount) {
      const words = limbCount * batchCount;
      const aPtr = basePtr;
      const bPtr = (aPtr + words * 4 + 63) & ~63;
      const oPtr = (bPtr + words * 4 + 63) & ~63;
      const uv = u32View();
      uv.set(aU32.subarray(0, words), aPtr >>> 2);
      uv.set(bU32.subarray(0, words), bPtr >>> 2);
      ex.numerak_mwn_add_batch(aPtr, bPtr, oPtr, limbCount >>> 0, batchCount >>> 0);
      outU32.set(uv.subarray(oPtr >>> 2, (oPtr >>> 2) + words), 0);
    },

    mwnMulBatch(aU32, bU32, outU32, limbCount, batchCount) {
      const words = limbCount * batchCount;
      const aPtr = basePtr;
      const bPtr = (aPtr + words * 4 + 63) & ~63;
      const oPtr = (bPtr + words * 4 + 63) & ~63;
      const uv = u32View();
      uv.set(aU32.subarray(0, words), aPtr >>> 2);
      uv.set(bU32.subarray(0, words), bPtr >>> 2);
      ex.numerak_mwn_mul_batch(aPtr, bPtr, oPtr, limbCount >>> 0, batchCount >>> 0);
      outU32.set(uv.subarray(oPtr >>> 2, (oPtr >>> 2) + words * 2), 0);
    },

    mwnMontMulCiosBatch(aU32, bU32, modU32, outU32, limbCount, batchCount) {
      const words = limbCount * batchCount;
      const mPtr = basePtr;
      const aPtr = (mPtr + limbCount * 4 + 63) & ~63;
      const bPtr = (aPtr + words * 4 + 63) & ~63;
      const oPtr = (bPtr + words * 4 + 63) & ~63;
      const uv = u32View();
      uv.set(modU32.subarray(0, limbCount), mPtr >>> 2);
      uv.set(aU32.subarray(0, words), aPtr >>> 2);
      uv.set(bU32.subarray(0, words), bPtr >>> 2);
      ex.numerak_mwn_mont_mul_cios_batch(aPtr, bPtr, mPtr, oPtr, limbCount >>> 0, batchCount >>> 0);
      outU32.set(uv.subarray(oPtr >>> 2, (oPtr >>> 2) + words), 0);
    },

    heRns3LagrangeScaleShare(shareU32, lambda3, outU32, n) {
      const words = 3 * n;
      const sPtr = basePtr;
      const oPtr = (sPtr + words * 4 + 63) & ~63;
      const uv = u32View();
      uv.set(shareU32.subarray(0, words), sPtr >>> 2);
      ex.numerak_he_rns3_lagrange_scale_share(sPtr, lambda3[0] >>> 0, lambda3[1] >>> 0, lambda3[2] >>> 0, oPtr, n >>> 0);
      outU32.set(uv.subarray(oPtr >>> 2, (oPtr >>> 2) + words), 0);
    },

    heRns3PolyMulAcc(aU32, bHatU32, addU32OrNull, negateProd, outU32, n) {
      const words = 3 * n;
      const aPtr = basePtr;
      const bhPtr = (aPtr + words * 4 + 63) & ~63;
      const addPtr = (bhPtr + words * 4 + 63) & ~63;
      const oPtr = (addPtr + words * 4 + 63) & ~63;
      const uv = u32View();
      uv.set(aU32.subarray(0, words), aPtr >>> 2);
      uv.set(bHatU32.subarray(0, words), bhPtr >>> 2);
      if (addU32OrNull) uv.set(addU32OrNull.subarray(0, words), addPtr >>> 2);
      ex.numerak_he_rns3_poly_mul_acc(
        aPtr,
        bhPtr,
        addU32OrNull ? addPtr : aPtr,
        addU32OrNull ? 1 : 0,
        negateProd ? 1 : 0,
        oPtr,
        n >>> 0
      );
      outU32.set(uv.subarray(oPtr >>> 2, (oPtr >>> 2) + words), 0);
    },

    heThresholdRefreshShare(ctAU32, sTildeHatU32, smudgeLoU32, smudgeHiI32, maskRI32, outHU32, n, tMod) {
      const words = 3 * n;
      const aPtr = basePtr;
      const sPtr = (aPtr + words * 4 + 63) & ~63;
      const sloPtr = (sPtr + words * 4 + 63) & ~63;
      const shiPtr = (sloPtr + n * 4 + 63) & ~63;
      const rmPtr = (shiPtr + n * 4 + 63) & ~63;
      const oPtr = (rmPtr + n * 4 + 63) & ~63;
      const uv = u32View();
      const iv = i32View();
      uv.set(ctAU32.subarray(0, words), aPtr >>> 2);
      uv.set(sTildeHatU32.subarray(0, words), sPtr >>> 2);
      uv.set(smudgeLoU32.subarray(0, n), sloPtr >>> 2);
      iv.set(smudgeHiI32.subarray(0, n), shiPtr >>> 2);
      iv.set(maskRI32.subarray(0, n), rmPtr >>> 2);
      ex.numerak_he_threshold_refresh_share(aPtr, sPtr, sloPtr, shiPtr, rmPtr, oPtr, n >>> 0, tMod >>> 0);
      outHU32.set(uv.subarray(oPtr >>> 2, (oPtr >>> 2) + words), 0);
    },

    heThresholdAggregateBlindedDecode(ctBU32, shareHFlatU32, shareCount, outMU32, n, tMod) {
      const bWords = 3 * n;
      const sWords = shareCount * 3 * n;
      const bPtr = basePtr;
      const sPtr = (bPtr + bWords * 4 + 63) & ~63;
      const oPtr = (sPtr + sWords * 4 + 63) & ~63;
      const uv = u32View();
      uv.set(ctBU32.subarray(0, bWords), bPtr >>> 2);
      uv.set(shareHFlatU32.subarray(0, sWords), sPtr >>> 2);
      ex.numerak_he_threshold_aggregate_blinded_decode(bPtr, sPtr, shareCount >>> 0, oPtr, n >>> 0, tMod >>> 0);
      outMU32.set(uv.subarray(oPtr >>> 2, (oPtr >>> 2) + n), 0);
    },

    wrapRelayHopArx512(nextBandBig, routeTag8U8, innerFlags, innerU8, hopKey32U8, nonce12U8, outU8) {
      const b = u8View();
      const bVal = BigInt(nextBandBig);
      const lo = Number(bVal & 0xffffffffn) >>> 0;
      const hi = Number((bVal >> 32n) & 0xffffffffn) >>> 0;
      const tagPtr = basePtr;
      const keyPtr = tagPtr + 64;
      const noncePtr = keyPtr + 64;
      const inPtr = noncePtr + 64;
      const outPtr = (inPtr + innerU8.length + 63) & ~63;
      b.set(routeTag8U8.subarray(0, 8), tagPtr);
      b.set(hopKey32U8.subarray(0, 32), keyPtr);
      b.set(nonce12U8.subarray(0, 12), noncePtr);
      b.set(innerU8, inPtr);
      const written = ex.numerak_wrap_relay_hop_arx512(
        lo,
        hi,
        tagPtr,
        innerFlags >>> 0,
        inPtr,
        innerU8.length >>> 0,
        keyPtr,
        noncePtr,
        outPtr,
        outU8.length >>> 0
      ) >>> 0;
      if (written > 0) outU8.set(b.subarray(outPtr, outPtr + written), 0);
      return written;
    },

    peelRelayHopArx512(envU8, hopKey32U8, outMeta20U8, outInnerU8) {
      const b = u8View();
      const keyPtr = basePtr;
      const metaPtr = keyPtr + 64;
      const envPtr = metaPtr + 64;
      const innerPtr = (envPtr + envU8.length + 63) & ~63;
      b.set(hopKey32U8.subarray(0, 32), keyPtr);
      b.set(envU8, envPtr);
      const code = ex.numerak_peel_relay_hop_arx512(
        envPtr,
        envU8.length >>> 0,
        keyPtr,
        metaPtr,
        innerPtr,
        outInnerU8.length >>> 0
      ) >>> 0;
      if ((code & 0x80000000) !== 0) {
        const innerLen = code & 0x7fffffff;
        outMeta20U8.set(b.subarray(metaPtr, metaPtr + 20), 0);
        outInnerU8.set(b.subarray(innerPtr, innerPtr + innerLen), 0);
      }
      return code;
    },

    zkSparseTernaryMulRns3(aU32, cIdxU32, cSgnI8, outU32, n) {
      const words = 3 * n;
      const tau = Math.min(cIdxU32.length, cSgnI8.length);
      const aPtr = basePtr;
      const oPtr = (aPtr + words * 4 + 63) & ~63;
      const ciPtr = (oPtr + words * 4 + 63) & ~63;
      const csPtr = (ciPtr + tau * 4 + 63) & ~63;
      const uv = u32View();
      uv.set(aU32.subarray(0, words), aPtr >>> 2);
      uv.set(cIdxU32.subarray(0, tau), ciPtr >>> 2);
      u8View().set(new Uint8Array(cSgnI8.buffer, cSgnI8.byteOffset, tau), csPtr);
      ex.numerak_zk_sparse_ternary_mul_rns3(aPtr, ciPtr, csPtr, tau >>> 0, oPtr, n >>> 0);
      outU32.set(uv.subarray(oPtr >>> 2, (oPtr >>> 2) + words), 0);
    },

    zkSparseTernaryMulI64(aLoU32, aHiI32, cIdxU32, cSgnI8, outLoU32, outHiI32, n) {
      const tau = Math.min(cIdxU32.length, cSgnI8.length);
      const aloPtr = basePtr;
      const ahiPtr = (aloPtr + n * 4 + 63) & ~63;
      const oloPtr = (ahiPtr + n * 4 + 63) & ~63;
      const ohiPtr = (oloPtr + n * 4 + 63) & ~63;
      const ciPtr = (ohiPtr + n * 4 + 63) & ~63;
      const csPtr = (ciPtr + tau * 4 + 63) & ~63;
      const uv = u32View();
      const iv = i32View();
      uv.set(aLoU32.subarray(0, n), aloPtr >>> 2);
      iv.set(aHiI32.subarray(0, n), ahiPtr >>> 2);
      uv.set(cIdxU32.subarray(0, tau), ciPtr >>> 2);
      u8View().set(new Uint8Array(cSgnI8.buffer, cSgnI8.byteOffset, tau), csPtr);
      ex.numerak_zk_sparse_ternary_mul_i64(aloPtr, ahiPtr, ciPtr, csPtr, tau >>> 0, oloPtr, ohiPtr, n >>> 0);
      outLoU32.set(uv.subarray(oloPtr >>> 2, (oloPtr >>> 2) + n), 0);
      outHiI32.set(iv.subarray(ohiPtr >>> 2, (ohiPtr >>> 2) + n), 0);
    },

    zkRns3CheckInfNormU90(limbsU32, maxB0, maxB1, maxB2, n) {
      const words = 3 * n;
      const ptr = basePtr;
      u32View().set(limbsU32.subarray(0, words), ptr >>> 2);
      return (ex.numerak_zk_rns3_check_inf_norm_u90(ptr, maxB0 >>> 0, maxB1 >>> 0, maxB2 >>> 0, n >>> 0) >>> 0) !== 0;
    },

    zkLatticeLinearVerifyRns3(aU32, zHatU32, zeU32OrNull, cIdxU32, cSgnI8, targetU32, negateAz, outWU32, n) {
      const words = 3 * n;
      const tau = Math.min(cIdxU32.length, cSgnI8.length);
      const aPtr = basePtr;
      const zhPtr = (aPtr + words * 4 + 63) & ~63;
      const zePtr = (zhPtr + words * 4 + 63) & ~63;
      const tPtr = (zePtr + words * 4 + 63) & ~63;
      const oPtr = (tPtr + words * 4 + 63) & ~63;
      const ciPtr = (oPtr + words * 4 + 63) & ~63;
      const csPtr = (ciPtr + tau * 4 + 63) & ~63;
      const uv = u32View();
      uv.set(aU32.subarray(0, words), aPtr >>> 2);
      uv.set(zHatU32.subarray(0, words), zhPtr >>> 2);
      if (zeU32OrNull) uv.set(zeU32OrNull.subarray(0, words), zePtr >>> 2);
      uv.set(targetU32.subarray(0, words), tPtr >>> 2);
      uv.set(cIdxU32.subarray(0, tau), ciPtr >>> 2);
      u8View().set(new Uint8Array(cSgnI8.buffer, cSgnI8.byteOffset, tau), csPtr);
      ex.numerak_zk_lattice_linear_verify_rns3(
        aPtr,
        zhPtr,
        zeU32OrNull ? zePtr : aPtr,
        zeU32OrNull ? 1 : 0,
        ciPtr,
        csPtr,
        tau >>> 0,
        tPtr,
        negateAz ? 1 : 0,
        oPtr,
        n >>> 0
      );
      outWU32.set(uv.subarray(oPtr >>> 2, (oPtr >>> 2) + words), 0);
    },

    zkFpNttForward(aU32) {
      const n = aU32.length;
      const ptr = basePtr;
      const uv = u32View();
      uv.set(aU32, ptr >>> 2);
      ex.numerak_zk_fp_ntt_forward(ptr, n >>> 0);
      aU32.set(uv.subarray(ptr >>> 2, (ptr >>> 2) + n), 0);
    },

    zkFpNttInverse(aU32) {
      const n = aU32.length;
      const ptr = basePtr;
      const uv = u32View();
      uv.set(aU32, ptr >>> 2);
      ex.numerak_zk_fp_ntt_inverse(ptr, n >>> 0);
      aU32.set(uv.subarray(ptr >>> 2, (ptr >>> 2) + n), 0);
    },

    zkFpCosetEvalBatch(coeffsU32, outLdeU32, polyLen, ldeLen, numCols, cosetShift) {
      const cWords = numCols * polyLen;
      const oWords = numCols * ldeLen;
      const cPtr = basePtr;
      const oPtr = (cPtr + cWords * 4 + 63) & ~63;
      const uv = u32View();
      uv.set(coeffsU32.subarray(0, cWords), cPtr >>> 2);
      ex.numerak_zk_fp_coset_eval_batch(cPtr, oPtr, polyLen >>> 0, ldeLen >>> 0, numCols >>> 0, cosetShift >>> 0);
      outLdeU32.set(uv.subarray(oPtr >>> 2, (oPtr >>> 2) + oWords), 0);
    },

    zkMerkleHashU32Rows(rowsU32, rowWidthU32, numRows, outLeavesU8) {
      const rWords = numRows * rowWidthU32;
      const rPtr = basePtr;
      const oPtr = (rPtr + rWords * 4 + 63) & ~63;
      u32View().set(rowsU32.subarray(0, rWords), rPtr >>> 2);
      ex.numerak_zk_merkle_hash_u32_rows(rPtr, rowWidthU32 >>> 0, numRows >>> 0, oPtr);
      outLeavesU8.set(u8View().subarray(oPtr, oPtr + numRows * 32), 0);
    },

    zkMerkleBuildLayer(childrenU8, numParents, outParentsU8) {
      const cBytes = numParents * 64;
      const cPtr = basePtr;
      const oPtr = (cPtr + cBytes + 63) & ~63;
      const b = u8View();
      b.set(childrenU8.subarray(0, cBytes), cPtr);
      ex.numerak_zk_merkle_build_layer(cPtr, numParents >>> 0, oPtr);
      outParentsU8.set(b.subarray(oPtr, oPtr + numParents * 32), 0);
    },

    zkFriFoldLayerFp4(evalsU32, beta4, cosetShift, layerLen, outNextU32) {
      const inWords = layerLen * 4;
      const outWords = (layerLen >>> 1) * 4;
      const inPtr = basePtr;
      const outPtr = (inPtr + inWords * 4 + 63) & ~63;
      const uv = u32View();
      uv.set(evalsU32.subarray(0, inWords), inPtr >>> 2);
      ex.numerak_zk_fri_fold_layer_fp4(
        inPtr,
        beta4[0] >>> 0,
        beta4[1] >>> 0,
        beta4[2] >>> 0,
        beta4[3] >>> 0,
        cosetShift >>> 0,
        layerLen >>> 0,
        outPtr
      );
      outNextU32.set(uv.subarray(outPtr >>> 2, (outPtr >>> 2) + outWords), 0);
    }
  });
}

/**
 * Loads the highest-throughput CPU-only SIMD engine available:
 * Native Multi-Core N-API `.node` on Node.js, or `#![no_std]` WASM `simd128` everywhere else.
 */
export async function loadBestCpuSimd({ prefer = 'auto', addonPath = null, wasmBytes = null, wasmUrl = null } = {}) {
  if (prefer === 'wasm') {
    return loadWasmCpuSimd({ wasmBytes, wasmUrl });
  }
  if (isNodeRuntime()) {
    try {
      return await loadNativeCpuSimd({ addonPath });
    } catch (nativeErr) {
      if (prefer === 'native') throw nativeErr;
    }
  }
  return loadWasmCpuSimd({ wasmBytes, wasmUrl });
}
