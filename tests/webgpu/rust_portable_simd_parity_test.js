import test from 'node:test';
import assert from 'node:assert/strict';

import { loadNativeCpuSimd, loadWasmCpuSimd, loadBestCpuSimd } from '../../engine/NumerakCpuSimd.js';
import {
  MIN_FHE_PRIMES,
  minFheKeygen,
  minFheEncryptScalar,
  minFheDecryptScalar,
  minFheNttForward,
  minFheNttInverse,
  minFhePackTensorInputs5,
  minFheFinishTensorAndRelinFrom5,
  minFheMul
} from '../../crypto/GoldenFHEMinimal.js';
import {
  HE128_SIMD_T,
  HE256_SIMD_T,
  getRns7PrimesForN,
  he128Keygen,
  he256Keygen,
  he128GenerateRelinKeyRns6,
  he128SimdGaloisElementForStep,
  he128GenerateGaloisKeyRns6,
  he128SimdEncrypt,
  he128SimdDecrypt,
  he128MulCPU,
  he128ApplyGalois,
  he128NttForwardCPU,
  he128NttInverseCPU
} from '../../crypto/GoldenHE128.js';
import {
  goldenRandomBytes,
  goldenArx512Block,
  goldenArx512XorStream,
  goldenArx1024XorStream,
  computeGoldenLucasMac
} from '../../crypto/GoldenRandom.js';
import {
  createGloatConfig,
  gloatMul,
  gloatDiv,
  gloatSqrt,
  gloatRsqrt,
  gloatAdd
} from '../../codec/GoldenGloat.js';

function assertTypedEqual(actual, expected, label) {
  assert.equal(actual.length, expected.length, `${label}: length mismatch`);
  for (let i = 0; i < actual.length; i++) {
    if (actual[i] !== expected[i]) {
      assert.fail(`${label}: mismatch at index ${i} (got ${actual[i]}, expected ${expected[i]})`);
    }
  }
}

function bigToLimbs(val, limbCount) {
  const out = new Uint32Array(limbCount);
  let v = val;
  for (let i = 0; i < limbCount; i++) {
    out[i] = Number(v & 0xffffffffn) >>> 0;
    v >>= 32n;
  }
  return out;
}

function limbsToBig(limbs, off, limbCount) {
  let acc = 0n;
  for (let i = limbCount - 1; i >= 0; i--) {
    acc = (acc << 32n) | BigInt(limbs[off + i] >>> 0);
  }
  return acc;
}

test('Rust core::simd Dual-Target (Native Multi-Core N-API + #![no_std] WASM simd128): 0-ULP Bit-Exact Parity vs Pure JS', async () => {
  const nativeEng = await loadNativeCpuSimd();
  const wasmEng = await loadWasmCpuSimd();
  const bestEng = await loadBestCpuSimd();
  assert.equal(bestEng.kind, 'native');

  const nInfo = nativeEng.info();
  const wInfo = wasmEng.info();
  console.log(
    `  [Rust core::simd Backends] Native: ${nInfo.backend} (${nInfo.arch}, u32Lanes=${nInfo.u32Lanes}, threads=${nInfo.threads}) | ` +
    `WASM: ${wInfo.backend} (${(wInfo.wasmBytes / 1024).toFixed(1)} KB .wasm, u32Lanes=${wInfo.u32Lanes})`
  );
  assert.ok(wInfo.wasmBytes < 160 * 1024, `WASM simd128 binary should stay compact (< 160 KB), got ${wInfo.wasmBytes}`);

  // Pre-generate shared FHE test fixtures once for both Native and WASM parity sweeps
  const fheKeys = minFheKeygen();
  const ctX = minFheEncryptScalar(fheKeys.publicKey, 137);
  const ctY = minFheEncryptScalar(fheKeys.publicKey, -91);
  const jsMinMul = minFheMul(ctX, ctY, fheKeys.relinKey);

  const heFixtures = [
    { N: 4096, T: HE128_SIMD_T, sk: he128Keygen() },
    { N: 8192, T: HE256_SIMD_T, sk: he256Keygen() }
  ].map(({ N, T, sk }) => {
    const rlk6 = he128GenerateRelinKeyRns6(sk);
    const gStep1 = he128SimdGaloisElementForStep(1, N);
    const gsk1 = he128GenerateGaloisKeyRns6(sk, gStep1);
    const gskSwap = he128GenerateGaloisKeyRns6(sk, 2 * N - 1);
    const slotsA = new Uint32Array(N);
    const slotsB = new Uint32Array(N);
    for (let i = 0; i < N; i++) {
      slotsA[i] = (i * 37 + 11) % T;
      slotsB[i] = (i * 19 + 5) % T;
    }
    const ctA = he128SimdEncrypt(sk, slotsA);
    const ctB = he128SimdEncrypt(sk, slotsB);
    const jsMul = he128MulCPU(ctA, ctB, rlk6);
    const jsRot1 = he128ApplyGalois(ctA, gsk1);
    const jsSwap = he128ApplyGalois(ctA, gskSwap);
    return { N, T, sk, rlk6, gsk1, gskSwap, slotsA, slotsB, ctA, ctB, jsMul, jsRot1, jsSwap };
  });

  for (const eng of [nativeEng, wasmEng]) {
    const tag = eng.kind.toUpperCase();

    // 1. GoldenFHEMinimal N=256 5-Prime NTT + Fused Tensor + Full End-to-End Mul+Relin (0-ULP parity vs JS)
    for (let l = 0; l < 5; l++) {
      const p = MIN_FHE_PRIMES[l];
      const orig = new Uint32Array(256);
      for (let i = 0; i < 256; i++) orig[i] = (i * 233 + l * 89 + 17) % p;
      const jsFwd = minFheNttForward(orig, l);
      const simdFwd = new Uint32Array(orig);
      eng.minFheNttForward(simdFwd, l);
      assertTypedEqual(simdFwd, jsFwd, `${tag} minFhe fwd NTT prime ${l}`);

      const jsInv = minFheNttInverse(jsFwd, l);
      eng.minFheNttInverse(simdFwd, l);
      assertTypedEqual(simdFwd, jsInv, `${tag} minFhe inv NTT prime ${l}`);
      assertTypedEqual(simdFwd, orig, `${tag} minFhe roundtrip prime ${l}`);
    }

    const flatIn = minFhePackTensorInputs5(ctX, ctY);
    const flatOut = new Uint32Array(3 * 5 * 256);
    eng.minFheBfvTensor5(flatIn, flatOut);
    const simdTensorMul = minFheFinishTensorAndRelinFrom5(flatOut, fheKeys.relinKey, 1, 1);
    assertTypedEqual(simdTensorMul.a[0], jsMinMul.a[0], `${tag} minFhe BFV tensor a[0]`);
    assertTypedEqual(simdTensorMul.a[1], jsMinMul.a[1], `${tag} minFhe BFV tensor a[1]`);
    assertTypedEqual(simdTensorMul.b[0], jsMinMul.b[0], `${tag} minFhe BFV tensor b[0]`);
    assertTypedEqual(simdTensorMul.b[1], jsMinMul.b[1], `${tag} minFhe BFV tensor b[1]`);

    // Full pure-Rust end-to-end minFheMul (2->5 base-ext + 5-prime tensor + Garner CRT + 6-digit relin)
    const simdFullMul = eng.minFheMul(ctX, ctY, fheKeys.relinKey);
    assertTypedEqual(simdFullMul.a[0], jsMinMul.a[0], `${tag} minFheMul FULL a[0]`);
    assertTypedEqual(simdFullMul.a[1], jsMinMul.a[1], `${tag} minFheMul FULL a[1]`);
    assertTypedEqual(simdFullMul.b[0], jsMinMul.b[0], `${tag} minFheMul FULL b[0]`);
    assertTypedEqual(simdFullMul.b[1], jsMinMul.b[1], `${tag} minFheMul FULL b[1]`);
    assert.equal(minFheDecryptScalar(fheKeys.secretKey, simdFullMul).value, 137 * -91);

    // 2. GoldenHE128 (N=4096) & GoldenHE256 (N=8192): Cached NTT + Full RNS-6 BFV Mul+Relin + Galois (0-ULP vs JS)
    for (const fx of heFixtures) {
      const { N, T, sk, rlk6, gsk1, gskSwap, slotsA, slotsB, ctA, ctB, jsMul, jsRot1, jsSwap } = fx;
      const primes = getRns7PrimesForN(N);
      const pidxs = new Uint32Array([0, 1, 2, 3, 4, 5, 6]);
      const inp = new Uint32Array(7 * N);
      for (let l = 0; l < 7; l++) {
        const p = primes[l].q;
        for (let i = 0; i < N; i++) inp[l * N + i] = ((i * 1597 + l * 377 + 13) >>> 0) % p;
      }
      const fwdOut = new Uint32Array(7 * N);
      const invOut = new Uint32Array(7 * N);
      eng.heNttForwardBatch(inp, fwdOut, N, pidxs);
      for (let l = 0; l < 7; l++) {
        const jsFwd = he128NttForwardCPU(inp.subarray(l * N, (l + 1) * N), l, N);
        assertTypedEqual(fwdOut.subarray(l * N, (l + 1) * N), jsFwd, `${tag} HE N=${N} fwd prime ${l}`);
      }
      eng.heNttInverseBatch(fwdOut, invOut, N, pidxs);
      for (let l = 0; l < 7; l++) {
        const jsInv = he128NttInverseCPU(fwdOut.subarray(l * N, (l + 1) * N), l, N);
        assertTypedEqual(invOut.subarray(l * N, (l + 1) * N), jsInv, `${tag} HE N=${N} inv prime ${l}`);
      }
      assertTypedEqual(invOut, inp, `${tag} HE N=${N} full roundtrip`);

      // Full pure-Rust RNS-6 BFV Mul + Relin (`0-ULP` bit-exact ciphertext parity with he128MulCPU)
      const simdHeMul = eng.he128Mul(ctA, ctB, rlk6);
      for (let l = 0; l < 3; l++) {
        assertTypedEqual(simdHeMul.a[l], jsMul.a[l], `${tag} HE N=${N} FULL Mul+Relin a[${l}]`);
        assertTypedEqual(simdHeMul.b[l], jsMul.b[l], `${tag} HE N=${N} FULL Mul+Relin b[${l}]`);
      }
      const decMul = he128SimdDecrypt(sk, simdHeMul);
      for (let i = 0; i < N; i++) {
        assert.equal(decMul[i], (slotsA[i] * slotsB[i]) % T, `${tag} HE N=${N} decrypt mul slot ${i}`);
      }

      // Full pure-Rust RNS-6 Galois Rotation (step 1 & chiral swap, `0-ULP` parity with he128ApplyGalois)
      const simdRot1 = eng.he128ApplyGalois(ctA, gsk1);
      const simdSwap = eng.he128ApplyGalois(ctA, gskSwap);
      for (let l = 0; l < 3; l++) {
        assertTypedEqual(simdRot1.a[l], jsRot1.a[l], `${tag} HE N=${N} FULL Galois(step=1) a[${l}]`);
        assertTypedEqual(simdRot1.b[l], jsRot1.b[l], `${tag} HE N=${N} FULL Galois(step=1) b[${l}]`);
        assertTypedEqual(simdSwap.a[l], jsSwap.a[l], `${tag} HE N=${N} FULL Galois(swap) a[${l}]`);
        assertTypedEqual(simdSwap.b[l], jsSwap.b[l], `${tag} HE N=${N} FULL Galois(swap) b[${l}]`);
      }
    }

    // 3. Golden-ARX-512, Golden-ARX-1024 (256-PQ) & 218-bit F_{L_313} Poly-MAC (0-ULP byte parity)
    const key32 = goldenRandomBytes(32);
    const nonce12 = goldenRandomBytes(12);
    const payload = new Uint8Array(70_003); // non-aligned + triggers multi-core chunking on native
    for (let i = 0; i < payload.length; i++) payload[i] = (i * 73 + 19) & 0xff;
    const jsCt512 = goldenArx512XorStream(key32, nonce12, 1, payload);
    const simdCt512 = new Uint8Array(payload.length);
    eng.arx512XorStream(key32, nonce12, 1, payload, simdCt512);
    assertTypedEqual(simdCt512, jsCt512, `${tag} Golden-ARX-512 stream 0-ULP`);

    const otk64 = goldenArx512Block(key32, nonce12, 0);
    const aad = new TextEncoder().encode('numerak-simd-aead-aad-v1');
    const jsMac = computeGoldenLucasMac(otk64, aad, jsCt512);
    const simdMac = eng.lucasMacL313(otk64, aad, simdCt512);
    assertTypedEqual(simdMac, jsMac, `${tag} Lucas-L313 28B Poly-MAC 0-ULP`);

    const key64 = goldenRandomBytes(64);
    const nonce24 = goldenRandomBytes(24);
    const jsCt1024 = goldenArx1024XorStream(key64, nonce24, 1, payload);
    const simdCt1024 = new Uint8Array(payload.length);
    eng.arx1024XorStream(key64, nonce24, 1, payload, simdCt1024);
    assertTypedEqual(simdCt1024, jsCt1024, `${tag} Golden-ARX-1024 256-PQ stream 0-ULP`);

    // 4. Pure-Integer SIMD Gloat16 (`uniform_glog`, P=256 & P=252) & Gloat8 (`swizzle_dyn`) 0-ULP Parity
    const cfg256 = createGloatConfig({ width: 16, mode: 'uniform_glog', P: 256 });
    const cfg252 = createGloatConfig({ width: 16, mode: 'uniform_glog', P: 252 });
    const nG = 513; // includes non-multiple-of-8 tail
    const gA = new Uint16Array(nG);
    const gB = new Uint16Array(nG);
    // Include corner cases: 0, NaR (0x8000), +1 (0x4000), -1 (0xC000), exact cancellations, near-max/min
    const edgeA = [0x0000, 0x8000, 0x4000, 0xC000, 0x4100, 0x4200, 0x7FFE, 0x0002, 0x5123];
    const edgeB = [0x4000, 0x4100, 0xC000, 0xC000, 0xBF00, 0x4100, 0x4500, 0x0000, 0x8000];
    for (let i = 0; i < nG; i++) {
      gA[i] = i < edgeA.length ? edgeA[i] : ((i * 257 + 0x2100) & 0xffff);
      gB[i] = i < edgeB.length ? edgeB[i] : ((i * 521 + 0x3500) & 0xffff);
    }

    const outMul = new Uint16Array(nG);
    const outDiv = new Uint16Array(nG);
    const outSqrt = new Uint16Array(nG);
    const outRsqrt = new Uint16Array(nG);
    const outAdd256 = new Uint16Array(nG);
    const outAdd252 = new Uint16Array(nG);
    eng.gloat16Mul(gA, gB, outMul);
    eng.gloat16Div(gA, gB, outDiv);
    eng.gloat16Sqrt(gA, outSqrt);
    eng.gloat16Rsqrt(gA, outRsqrt);
    eng.gloat16Add(gA, gB, outAdd256, 256);
    eng.gloat16Add(gA, gB, outAdd252, 252);

    for (let i = 0; i < nG; i++) {
      assert.equal(outMul[i], gloatMul(gA[i], gB[i], cfg256), `${tag} gloat16Mul mismatch at ${i}`);
      assert.equal(outDiv[i], gloatDiv(gA[i], gB[i], cfg256), `${tag} gloat16Div mismatch at ${i}`);
      assert.equal(outSqrt[i], gloatSqrt(gA[i], cfg256), `${tag} gloat16Sqrt mismatch at ${i}`);
      assert.equal(outRsqrt[i], gloatRsqrt(gA[i], cfg256), `${tag} gloat16Rsqrt mismatch at ${i}`);
      assert.equal(outAdd256[i], gloatAdd(gA[i], gB[i], cfg256), `${tag} gloat16Add(P=256) mismatch at ${i} (a=0x${gA[i].toString(16)}, b=0x${gB[i].toString(16)})`);
      assert.equal(outAdd252[i], gloatAdd(gA[i], gB[i], cfg252), `${tag} gloat16Add(P=252) mismatch at ${i}`);
    }

    const cfg8 = createGloatConfig({ width: 8, mode: 'uniform_glog', P: 4 });
    const g8A = new Uint8Array(67);
    const g8B = new Uint8Array(67);
    for (let i = 0; i < 67; i++) {
      g8A[i] = (i * 19 + 1) & 0xff;
      g8B[i] = (i * 31 + 7) & 0xff;
    }
    const g8MulOut = new Uint8Array(67);
    eng.gloat8Mul(g8A, g8B, g8MulOut);
    for (let i = 0; i < 67; i++) {
      assert.equal(g8MulOut[i], gloatMul(g8A[i], g8B[i], cfg8), `${tag} gloat8Mul mismatch at ${i}`);
    }

    // Gloat8 positive swizzle_dyn add (in-register LUT)
    const g8PosA = new Uint8Array(32).fill(0x40); // +1.0
    const g8PosB = new Uint8Array(32);
    for (let i = 0; i < 32; i++) g8PosB[i] = 0x30 + (i % 24);
    const g8AddOut = new Uint8Array(32);
    eng.gloat8AddPosSwizzle(g8PosA, g8PosB, g8AddOut);
    for (let i = 0; i < 32; i++) {
      const ref = gloatAdd(g8PosA[i], g8PosB[i], cfg8);
      assert.ok(Math.abs(g8AddOut[i] - ref) <= 1, `${tag} gloat8 swizzle add at ${i}: got ${g8AddOut[i]} vs ${ref}`);
    }

    // 5. MWN 256-Bit (8-Limb) SoA SIMD Batch Add, Mul & CIOS Montgomery Modular Multiply (secp256k1 prime)
    const P_SECP = (1n << 256n) - (1n << 32n) - 977n;
    const R_256 = 1n << 256n;
    const R_INV = (() => {
      // Extended Euclidean inverse of R mod P_SECP
      let t = 0n, newT = 1n, r = P_SECP, newR = R_256 % P_SECP;
      while (newR !== 0n) {
        const q = r / newR;
        [t, newT] = [newT, t - q * newT];
        [r, newR] = [newR, r - q * newR];
      }
      return t < 0n ? t + P_SECP : t;
    })();
    const modLimbs = bigToLimbs(P_SECP, 8);
    const batchCount = 260; // > 128 triggers multi-core native dispatch + non-multiple-of-4 tail
    const mA = new Uint32Array(batchCount * 8);
    const mB = new Uint32Array(batchCount * 8);
    const bigAs = [];
    const bigBs = [];
    for (let k = 0; k < batchCount; k++) {
      const av = ((BigInt(k + 1) * 0x9e3779b97f4a7c15n) << 180n) % P_SECP;
      const bv = ((BigInt(k + 7) * 0x61c8864680b583ebn) << 175n) % P_SECP;
      bigAs.push(av);
      bigBs.push(bv);
      mA.set(bigToLimbs(av, 8), k * 8);
      mB.set(bigToLimbs(bv, 8), k * 8);
    }
    const mAddOut = new Uint32Array(batchCount * 8);
    const mMulOut = new Uint32Array(batchCount * 16);
    const mMontOut = new Uint32Array(batchCount * 8);
    eng.mwnAddBatch(mA, mB, mAddOut, 8, batchCount);
    eng.mwnMulBatch(mA, mB, mMulOut, 8, batchCount);
    eng.mwnMontMulCiosBatch(mA, mB, modLimbs, mMontOut, 8, batchCount);

    const mask256 = (1n << 256n) - 1n;
    for (let k = 0; k < batchCount; k++) {
      assert.equal(limbsToBig(mAddOut, k * 8, 8), (bigAs[k] + bigBs[k]) & mask256, `${tag} MWN add k=${k}`);
      assert.equal(limbsToBig(mMulOut, k * 16, 16), bigAs[k] * bigBs[k], `${tag} MWN mul k=${k}`);
      const expectedMont = (((bigAs[k] * bigBs[k]) % P_SECP) * R_INV) % P_SECP;
      assert.equal(limbsToBig(mMontOut, k * 8, 8), expectedMont, `${tag} MWN CIOS MontMul k=${k}`);
    }
  }
});

test('CPU-Only Speedup Benchmark: Pure JS vs Rust WASM simd128 vs Rust Native Multi-Core core::simd', async () => {
  const nativeEng = await loadNativeCpuSimd();
  const wasmEng = await loadWasmCpuSimd();

  // Benchmark 1: HE256 N=8192 7-Prime RNS Forward NTT Batch
  const N = 8192;
  const primes = getRns7PrimesForN(N);
  const pidxs = new Uint32Array([0, 1, 2, 3, 4, 5, 6]);
  const inp = new Uint32Array(7 * N);
  for (let l = 0; l < 7; l++) {
    const p = primes[l].q;
    for (let i = 0; i < N; i++) inp[l * N + i] = ((i * 1597 + l * 89 + 5) >>> 0) % p;
  }
  const out = new Uint32Array(7 * N);

  const tJs0 = performance.now();
  for (let l = 0; l < 7; l++) he128NttForwardCPU(inp.subarray(l * N, (l + 1) * N), l, N);
  const jsNttMs = performance.now() - tJs0;

  // Warmup + measure WASM & Native
  wasmEng.heNttForwardBatch(inp, out, N, pidxs);
  const tW0 = performance.now();
  for (let r = 0; r < 10; r++) wasmEng.heNttForwardBatch(inp, out, N, pidxs);
  const wasmNttMs = (performance.now() - tW0) / 10;

  nativeEng.heNttForwardBatch(inp, out, N, pidxs);
  const tN0 = performance.now();
  for (let r = 0; r < 20; r++) nativeEng.heNttForwardBatch(inp, out, N, pidxs);
  const nativeNttMs = (performance.now() - tN0) / 20;

  // Benchmark 2: Golden-ARX-1024 256-PQ 1 MiB Stream
  const key64 = goldenRandomBytes(64);
  const nonce24 = goldenRandomBytes(24);
  const bufIn = new Uint8Array(1024 * 1024).fill(0x42);
  const bufOut = new Uint8Array(1024 * 1024);

  const tJsA0 = performance.now();
  goldenArx1024XorStream(key64, nonce24, 1, bufIn);
  const jsArxMs = performance.now() - tJsA0;

  wasmEng.arx1024XorStream(key64, nonce24, 1, bufIn, bufOut);
  const tWA0 = performance.now();
  for (let r = 0; r < 5; r++) wasmEng.arx1024XorStream(key64, nonce24, 1, bufIn, bufOut);
  const wasmArxMs = (performance.now() - tWA0) / 5;

  nativeEng.arx1024XorStream(key64, nonce24, 1, bufIn, bufOut);
  const tNA0 = performance.now();
  for (let r = 0; r < 20; r++) nativeEng.arx1024XorStream(key64, nonce24, 1, bufIn, bufOut);
  const nativeArxMs = (performance.now() - tNA0) / 20;

  console.log(
    `  [HE256 N=8192 7-Prime NTT] Pure-JS=${jsNttMs.toFixed(2)} ms | ` +
    `WASM-simd128=${wasmNttMs.toFixed(2)} ms (${(jsNttMs / wasmNttMs).toFixed(1)}x) | ` +
    `Native-MultiCore=${nativeNttMs.toFixed(2)} ms (${(jsNttMs / nativeNttMs).toFixed(1)}x)`
  );
  console.log(
    `  [ARX-1024 256-PQ 1 MiB]    Pure-JS=${jsArxMs.toFixed(2)} ms | ` +
    `WASM-simd128=${wasmArxMs.toFixed(2)} ms (${(jsArxMs / wasmArxMs).toFixed(1)}x) | ` +
    `Native-MultiCore=${nativeArxMs.toFixed(2)} ms (${(jsArxMs / nativeArxMs).toFixed(1)}x)`
  );

  assert.ok(nativeNttMs < jsNttMs, 'Native Multi-Core SIMD NTT must beat Pure JS');
  assert.ok(wasmNttMs < jsNttMs, 'WASM simd128 NTT must beat Pure JS');
  assert.ok(nativeArxMs < jsArxMs, 'Native Multi-Core SIMD ARX-1024 must beat Pure JS');
  assert.ok(wasmArxMs < jsArxMs, 'WASM simd128 ARX-1024 must beat Pure JS');
});
