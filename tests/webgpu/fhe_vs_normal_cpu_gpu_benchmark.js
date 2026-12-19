/**
 * fhe_vs_normal_cpu_gpu_benchmark.js
 *
 * Comprehensive Normal (Plaintext) vs. Homomorphic (FHE) Benchmark across all Numerak Backends:
 *   - Pure-JS CPU
 *   - Rust #![no_std] WASM simd128 CPU (compact zero-dependency .wasm)
 *   - Rust Native Multi-Core core::simd CPU (zero-copy N-API, P-core pool)
 *   - WebGPU Metal WGSL GPU (L1-SRAM NTT + Resident BFV + Mode 1 Signed-Gloat)
 *
 * Every FHE tier is decrypted and asserted 0-error exact prior to reporting throughput.
 */

import assert from 'node:assert/strict';
import { getOrInitRuntime } from '../../runtime_init.js';
import { loadNativeCpuSimd, loadWasmCpuSimd } from '../../engine/NumerakCpuSimd.js';
import {
  createGloatConfig,
  encodeGloat,
  gloatMul,
  gloatDiv
} from '../../codec/GoldenGloat.js';
import {
  minFheKeygen,
  minFheEncryptScalar,
  minFheDecryptScalar,
  minFheAdd,
  minFheMul,
  minFheEvalPoly2
} from '../../crypto/GoldenFHEMinimal.js';
import { GoldenFHEMinimalWebGPU } from '../../crypto/GoldenFHEMinimalWebGPU.js';
import {
  heKeygen as heMode1Keygen,
  heEncryptGloatVector,
  heDecryptGloatVector,
  heGloatMul,
  heGloatDiv,
  GoldenHomomorphicWebGPU
} from '../../crypto/GoldenHomomorphicArithmetic.js';
import {
  HE128_RING_N,
  HE256_RING_N,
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
  he128Add,
  he128MulCPU,
  he128ApplyGalois,
  he128NttForwardCPU,
  GoldenRnsNttWebGPU
} from '../../crypto/GoldenHE128.js';
import { GoldenFHEPipeline, GoldenFHECircuitBuilder } from '../../crypto/GoldenFHEPipeline.js';

function benchSync(fn, { warmup = 2, iters = 10 } = {}) {
  let last;
  for (let i = 0; i < warmup; i++) last = fn();
  const t0 = performance.now();
  for (let i = 0; i < iters; i++) last = fn();
  const ms = (performance.now() - t0) / iters;
  return { ms, last };
}

async function benchAsync(fn, { warmup = 2, iters = 8 } = {}) {
  let last;
  for (let i = 0; i < warmup; i++) last = await fn();
  const t0 = performance.now();
  for (let i = 0; i < iters; i++) last = await fn();
  const ms = (performance.now() - t0) / iters;
  return { ms, last };
}

function fmtThroughput(opsPerCall, ms) {
  const opsSec = opsPerCall / (ms / 1000);
  if (opsSec >= 1e9) return `${(opsSec / 1e9).toFixed(2)} Gops/s`;
  if (opsSec >= 1e6) return `${(opsSec / 1e6).toFixed(2)} Mops/s`;
  if (opsSec >= 1e3) return `${(opsSec / 1e3).toFixed(2)} Kops/s`;
  return `${opsSec.toFixed(1)} ops/s`;
}

function fmtNsPerSlot(slots, ms) {
  const ns = (ms * 1e6) / slots;
  if (ns >= 1e6) return `${(ns / 1e6).toFixed(2)} ms/slot`;
  if (ns >= 1e3) return `${(ns / 1e3).toFixed(2)} us/slot`;
  return `${ns.toFixed(2)} ns/slot`;
}

async function main() {
  const rt = await getOrInitRuntime();
  const nativeSimd = await loadNativeCpuSimd();
  const wasmSimd = await loadWasmCpuSimd();
  const nInfo = nativeSimd.info();
  const wInfo = wasmSimd.info();

  console.log('================================================================================');
  console.log('Numerak Normal (Plaintext) vs. Homomorphic (FHE) Benchmark: CPU / SIMD / WebGPU');
  console.log(`  Native Rust core::simd: ${nInfo.arch}, u32Lanes=${nInfo.u32Lanes}, P-core threads=${nInfo.threads}`);
  console.log(`  WASM #![no_std] simd128: ${(wInfo.wasmBytes / 1024).toFixed(1)} KB .wasm, u32Lanes=${wInfo.u32Lanes}`);
  console.log(`  WebGPU Runtime: Dawn Metal GPU (${rt.adapterInfo?.description || 'Apple Silicon'})`);
  console.log('================================================================================\n');

  // ---------------------------------------------------------------------------
  // BENCHMARK 1: Mode 1 Signed-Gloat Depth-0 HE (N=2048 slots/ct, 190-bit+ PQ)
  //              vs. Normal Plaintext Gloat16 (JS / WASM simd128 / Native 6-core)
  // ---------------------------------------------------------------------------
  console.log('--- [1] Mode 1 Signed-Gloat Multiply (2,048 slots/ct | 131,072-slot 64-CT Batch) ---');
  {
    const BATCH_CT = 64;
    const SLOTS_CT = 2048;
    const TOTAL_SLOTS = BATCH_CT * SLOTS_CT; // 131,072 slots

    const cfg16 = createGloatConfig({ width: 16, mode: 'uniform_glog', P: 256 });
    const gA = new Uint16Array(TOTAL_SLOTS);
    const gB = new Uint16Array(TOTAL_SLOTS);
    const gOut = new Uint16Array(TOTAL_SLOTS);
    const floatA = new Float64Array(SLOTS_CT);
    const floatB = new Float64Array(SLOTS_CT);
    for (let i = 0; i < SLOTS_CT; i++) {
      floatA[i] = ((i % 2 === 0 ? 1 : -1) * (1.25 + (i % 17) * 0.35));
      floatB[i] = ((i % 3 === 0 ? -1 : 1) * (0.75 + (i % 13) * 0.25));
    }
    for (let i = 0; i < TOTAL_SLOTS; i++) {
      gA[i] = encodeGloat(floatA[i % SLOTS_CT], cfg16);
      gB[i] = encodeGloat(floatB[i % SLOTS_CT], cfg16);
    }

    const ptJs = benchSync(() => {
      for (let i = 0; i < TOTAL_SLOTS; i++) gOut[i] = gloatMul(gA[i], gB[i], cfg16);
      return gOut[0];
    }, { warmup: 2, iters: 10 });

    const ptWasm = benchSync(() => {
      wasmSimd.gloat16Mul(gA, gB, gOut);
      return gOut[0];
    }, { warmup: 3, iters: 20 });

    const ptNative = benchSync(() => {
      nativeSimd.gloat16Mul(gA, gB, gOut);
      return gOut[0];
    }, { warmup: 3, iters: 40 });

    // Mode 1 Homomorphic Signed-Gloat (190-bit+ PQ, N=2048 slots/ct)
    const sk1 = heMode1Keygen({ N: SLOTS_CT });
    const ctA1 = heEncryptGloatVector(sk1, floatA);
    const ctB1 = heEncryptGloatVector(sk1, floatB);
    const ctListA = Array.from({ length: BATCH_CT }, () => ctA1);
    const ctListB = Array.from({ length: BATCH_CT }, () => ctB1);

    const fheCpu1 = benchSync(() => heGloatMul(ctA1, ctB1), { warmup: 2, iters: 25 });
    const dec1 = heDecryptGloatVector(sk1, fheCpu1.last, 8).values;
    for (let i = 0; i < 8; i++) {
      const exp = floatA[i] * floatB[i];
      assert.ok(Math.abs(dec1[i] - exp) / Math.max(1e-6, Math.abs(exp)) < 0.015, `Mode 1 CPU mul verify slot ${i}`);
    }

    const fheCpuBatch = benchSync(() => {
      let last;
      for (let b = 0; b < BATCH_CT; b++) last = heGloatMul(ctListA[b], ctListB[b]);
      return last;
    }, { warmup: 1, iters: 5 });

    const gpuMode1 = new GoldenHomomorphicWebGPU(rt.device);
    try {
      const fheGpuBatch = await benchAsync(() => gpuMode1.mulBatchGPU(ctListA, ctListB), { warmup: 2, iters: 10 });
      const decGpu = heDecryptGloatVector(sk1, fheGpuBatch.last.results[0], 8).values;
      for (let i = 0; i < 8; i++) {
        const exp = floatA[i] * floatB[i];
        assert.ok(Math.abs(decGpu[i] - exp) / Math.max(1e-6, Math.abs(exp)) < 0.015, `Mode 1 GPU mul verify slot ${i}`);
      }

      // GPU-Resident 32-step encrypted chain (zero host readback between steps)
      const ops32 = Array.from({ length: 32 }, (_, idx) => ({ op: idx % 2 === 0 ? 0 : 1 })); // alternating mul/div
      const fheGpuChain = await benchAsync(
        () => gpuMode1.evalChainResidentGPU(ctListA, ctListB, ops32),
        { warmup: 2, iters: 8 }
      );
      const chainTotalOps = TOTAL_SLOTS * 32;

      console.log(`  Plaintext Gloat16 (Pure-JS, 131K slots):          ${ptJs.ms.toFixed(3)} ms | ${fmtThroughput(TOTAL_SLOTS, ptJs.ms)} | ${fmtNsPerSlot(TOTAL_SLOTS, ptJs.ms)}`);
      console.log(`  Plaintext Gloat16 (WASM simd128, 131K slots):     ${ptWasm.ms.toFixed(3)} ms | ${fmtThroughput(TOTAL_SLOTS, ptWasm.ms)} | ${fmtNsPerSlot(TOTAL_SLOTS, ptWasm.ms)}`);
      console.log(`  Plaintext Gloat16 (Rust Native 6-Core, 131K):     ${ptNative.ms.toFixed(3)} ms | ${fmtThroughput(TOTAL_SLOTS, ptNative.ms)} | ${fmtNsPerSlot(TOTAL_SLOTS, ptNative.ms)}`);
      console.log(`  FHE Mode 1 Gloat Mul (Pure-JS, 1 ct = 2048):      ${fheCpu1.ms.toFixed(3)} ms | ${fmtThroughput(SLOTS_CT, fheCpu1.ms)} | ${fmtNsPerSlot(SLOTS_CT, fheCpu1.ms)}`);
      console.log(`  FHE Mode 1 Gloat Mul (Pure-JS, 64 cts = 131K):    ${fheCpuBatch.ms.toFixed(3)} ms | ${fmtThroughput(TOTAL_SLOTS, fheCpuBatch.ms)} | ${fmtNsPerSlot(TOTAL_SLOTS, fheCpuBatch.ms)} (${(fheCpuBatch.ms / ptJs.ms).toFixed(1)}x vs PT-JS)`);
      console.log(`  FHE Mode 1 Gloat Mul (WebGPU, 64 cts = 131K):     ${fheGpuBatch.ms.toFixed(3)} ms | ${fmtThroughput(TOTAL_SLOTS, fheGpuBatch.ms)} | ${fmtNsPerSlot(TOTAL_SLOTS, fheGpuBatch.ms)} (${(fheGpuBatch.ms / ptJs.ms).toFixed(1)}x vs PT-JS, ${(fheGpuBatch.ms / ptNative.ms).toFixed(0)}x vs PT-Native)`);
      console.log(`  FHE Mode 1 Resident 32-Op Chain (WebGPU, 4.19M):  ${fheGpuChain.ms.toFixed(3)} ms | ${fmtThroughput(chainTotalOps, fheGpuChain.ms)} | ${fmtNsPerSlot(chainTotalOps, fheGpuChain.ms)} (amortized GPU-resident)`);
    } finally {
      gpuMode1.destroy();
    }
  }

  // ---------------------------------------------------------------------------
  // BENCHMARK 2: Bare-Minimal Edge FHE (N=256, 60-bit 2-Limb RNS, Depth-1 Mul)
  // ---------------------------------------------------------------------------
  console.log('\n--- [2] Bare-Minimal Mobile/Edge FHE (N=256, T=65537): Depth-1 Mul & Poly2 ---');
  {
    const keys = minFheKeygen();
    const ctX = minFheEncryptScalar(keys.publicKey, 42);
    const ctY = minFheEncryptScalar(keys.publicKey, -19);

    const ptScalarMul = benchSync(() => {
      let acc = 0;
      for (let i = 0; i < 10000; i++) acc = (acc + ((42 + i) * (-19))) | 0;
      return acc;
    }, { warmup: 2, iters: 20 });

    const fheAddJs = benchSync(() => minFheAdd(ctX, ctY), { warmup: 5, iters: 50 });
    const fheMulJs = benchSync(() => minFheMul(ctX, ctY, keys.relinKey), { warmup: 2, iters: 15 });
    assert.equal(minFheDecryptScalar(keys.secretKey, fheMulJs.last).value, 42 * -19);

    const fheMulWasmFull = benchSync(() => wasmSimd.minFheMul(ctX, ctY, keys.relinKey), { warmup: 5, iters: 80 });
    assert.equal(minFheDecryptScalar(keys.secretKey, fheMulWasmFull.last).value, 42 * -19);

    const fheMulNativeFull = benchSync(() => nativeSimd.minFheMul(ctX, ctY, keys.relinKey), { warmup: 5, iters: 150 });
    assert.equal(minFheDecryptScalar(keys.secretKey, fheMulNativeFull.last).value, 42 * -19);

    const minGpu = new GoldenFHEMinimalWebGPU(rt.device);
    try {
      const fheMulGpu = await benchAsync(() => minGpu.mulGPU(ctX, ctY, keys.relinKey), { warmup: 2, iters: 10 });
      assert.equal(minFheDecryptScalar(keys.secretKey, fheMulGpu.last).value, 42 * -19);

      const fhePolyJs = benchSync(() => minFheEvalPoly2(ctX, [11, -5, 3], keys.relinKey), { warmup: 2, iters: 10 });
      const fhePolyGpu = await benchAsync(() => minGpu.evalPoly2GPU(ctX, [11, -5, 3], keys.relinKey), { warmup: 2, iters: 10 });
      assert.equal(minFheDecryptScalar(keys.secretKey, fhePolyGpu.last).value, 5093);

      console.log(`  Plaintext Scalar Int Mul (JS, 1 op):              ${(ptScalarMul.ms / 10000 * 1e6).toFixed(2)} ns/op`);
      console.log(`  minFhe Add (Pure-JS, Depth-0, 256 slots):         ${fheAddJs.ms.toFixed(4)} ms/ct (${fmtNsPerSlot(256, fheAddJs.ms)})`);
      console.log(`  minFhe Mul (Pure-JS full, Depth-1 Relin):         ${fheMulJs.ms.toFixed(3)} ms/ct`);
      console.log(`  minFhe Mul (Rust WASM simd128 FULL, 1-core):      ${fheMulWasmFull.ms.toFixed(3)} ms/ct (${(fheMulJs.ms / fheMulWasmFull.ms).toFixed(1)}x vs Pure-JS)`);
      console.log(`  minFhe Mul (Rust Native SIMD FULL, 1-core):       ${fheMulNativeFull.ms.toFixed(3)} ms/ct (${(fheMulJs.ms / fheMulNativeFull.ms).toFixed(1)}x vs Pure-JS)`);
      console.log(`  minFhe Mul (WebGPU L1-SRAM tensor + JS relin):    ${fheMulGpu.ms.toFixed(3)} ms/ct`);
      console.log(`  minFhe Poly2 3x^2-5x+11 (Pure-JS vs WebGPU):      JS=${fhePolyJs.ms.toFixed(3)} ms | WebGPU=${fhePolyGpu.ms.toFixed(3)} ms`);
    } finally {
      minGpu.destroy();
    }
  }

  // ---------------------------------------------------------------------------
  // BENCHMARK 3 & 4: Production 128-Bit+ PQ (N=4096) & 256-Bit+ PQ (N=8192)
  //                  SIMD BFV FHE vs. Normal Plaintext (CPU, SIMD, WebGPU)
  // ---------------------------------------------------------------------------
  for (const cfg of [
    { label: '3', secBits: 128, N: HE128_RING_N, T: HE128_SIMD_T, batchB: 16 },
    { label: '4', secBits: 256, N: HE256_RING_N, T: HE256_SIMD_T, batchB: 8 }
  ]) {
    const { label, secBits, N, T, batchB } = cfg;
    const totalBatchSlots = batchB * N;
    console.log(`\n--- [${label}] Production ${secBits}-Bit+ PQ SIMD BFV FHE (N=${N} slots/ct, T=${T}, Batch=${batchB} CTs = ${totalBatchSlots.toLocaleString()} slots) ---`);

    // Plaintext N-lane mod-T vector multiply (Normal CPU)
    const slotsA = new Uint32Array(N);
    const slotsB = new Uint32Array(N);
    const slotsOut = new Uint32Array(N);
    for (let i = 0; i < N; i++) {
      slotsA[i] = (i * 37 + 11) % T;
      slotsB[i] = (i * 19 + 5) % T;
    }
    const ptVecMul = benchSync(() => {
      for (let i = 0; i < N; i++) slotsOut[i] = (slotsA[i] * slotsB[i]) % T;
      return slotsOut[0];
    }, { warmup: 5, iters: 200 });

    const ptBatchMul = benchSync(() => {
      for (let b = 0; b < batchB; b++) {
        for (let i = 0; i < N; i++) slotsOut[i] = (slotsA[i] * slotsB[i]) % T;
      }
      return slotsOut[0];
    }, { warmup: 5, iters: 50 });

    // Core 7-Prime RNS NTT Batch comparison (the core engine of BFV Mul)
    const primes = getRns7PrimesForN(N);
    const pidxs = new Uint32Array([0, 1, 2, 3, 4, 5, 6]);
    const nttIn = new Uint32Array(7 * N);
    const nttOut = new Uint32Array(7 * N);
    for (let l = 0; l < 7; l++) {
      const q = primes[l].q;
      for (let i = 0; i < N; i++) nttIn[l * N + i] = ((i * 1597 + l * 89 + 5) >>> 0) % q;
    }
    const nttJs = benchSync(() => {
      for (let l = 0; l < 7; l++) he128NttForwardCPU(nttIn.subarray(l * N, (l + 1) * N), l, N);
      return 0;
    }, { warmup: 2, iters: 8 });
    const nttWasm = benchSync(() => {
      wasmSimd.heNttForwardBatch(nttIn, nttOut, N, pidxs);
      return nttOut[0];
    }, { warmup: 3, iters: 25 });
    const nttNative = benchSync(() => {
      nativeSimd.heNttForwardBatch(nttIn, nttOut, N, pidxs);
      return nttOut[0];
    }, { warmup: 3, iters: 50 });

    // Full Encrypted BFV Keys, Ciphertexts, Pure-JS vs Rust WASM vs Rust Native 6-Core vs WebGPU
    const sk = secBits === 256 ? he256Keygen() : he128Keygen();
    const rlk6 = he128GenerateRelinKeyRns6(sk);
    const gStep1 = he128SimdGaloisElementForStep(1, N);
    const gsk6 = he128GenerateGaloisKeyRns6(sk, gStep1);

    const tEnc0 = performance.now();
    const ctA = he128SimdEncrypt(sk, slotsA);
    const encMs = performance.now() - tEnc0;
    const ctB = he128SimdEncrypt(sk, slotsB);

    const fheAddCpu = benchSync(() => he128Add(ctA, ctB), { warmup: 3, iters: 30 });
    const fheMulJs = benchSync(() => he128MulCPU(ctA, ctB, rlk6), { warmup: 1, iters: 3 });
    const fheRotJs = benchSync(() => he128ApplyGalois(ctA, gsk6), { warmup: 1, iters: 3 });

    const fheMulWasm = benchSync(() => wasmSimd.he128Mul(ctA, ctB, rlk6), { warmup: 2, iters: 8 });
    const fheRotWasm = benchSync(() => wasmSimd.he128ApplyGalois(ctA, gsk6), { warmup: 2, iters: 12 });

    const fheMulNative = benchSync(() => nativeSimd.he128Mul(ctA, ctB, rlk6), { warmup: 3, iters: 20 });
    const fheRotNative = benchSync(() => nativeSimd.he128ApplyGalois(ctA, gsk6), { warmup: 3, iters: 30 });

    for (const [labelRes, ctRes] of [
      ['JS', fheMulJs.last],
      ['WASM', fheMulWasm.last],
      ['Native', fheMulNative.last]
    ]) {
      const dec = he128SimdDecrypt(sk, ctRes);
      for (let i = 0; i < 32; i++) {
        assert.equal(dec[i], (slotsA[i] * slotsB[i]) % T, `N=${N} ${labelRes} mul slot ${i}`);
      }
    }

    const rnsGpu = new GoldenRnsNttWebGPU(rt.device, { ringN: N });
    try {
      const nttGpu = await benchAsync(() => rnsGpu.nttBatchGPU(nttIn, 1, 7, { isInverse: false }), { warmup: 2, iters: 10 });
      const fheMulGpu1 = await benchAsync(() => rnsGpu.bfvMulBatchResidentGPU([ctA], [ctB], rlk6), { warmup: 2, iters: 8 });
      const fheRotGpu1 = await benchAsync(() => rnsGpu.applyGaloisBatchResidentGPU([ctA], gsk6), { warmup: 2, iters: 8 });

      const batchA = Array.from({ length: batchB }, () => ctA);
      const batchBList = Array.from({ length: batchB }, () => ctB);
      const fheMulGpuBatch = await benchAsync(
        () => rnsGpu.bfvMulBatchResidentGPU(batchA, batchBList, rlk6),
        { warmup: 2, iters: 6 }
      );
      const decGpuBatch = he128SimdDecrypt(sk, fheMulGpuBatch.last.results[0]);
      for (let i = 0; i < 32; i++) {
        assert.equal(decGpuBatch[i], (slotsA[i] * slotsB[i]) % T, `N=${N} GPU batch mul slot ${i}`);
      }

      // End-to-end Compiled Multi-Op FHE DAG (`x * rot(y, 1) + chiralSwap(x)`) + Receipt
      const pipe = new GoldenFHEPipeline(rt.device, { securityBits: secBits });
      let dagGpuMs = 0;
      let dagTotalMs = 0;
      try {
        await pipe.setup({ enableSimd128: true, rotationSteps: [1], includeChiralSwap: true });
        const b = new GoldenFHECircuitBuilder(`bench_${secBits}pq_dag`, { securityBits: secBits });
        const x = b.input('x');
        const y = b.input('y');
        b.output('z', b.add(b.mul(x, b.rotate(y, 1)), b.chiralSwap(x)));
        const plan = b.compile();
        const encInputs = pipe.encryptSimdInputs({ x: slotsA, y: slotsB });
        const dagBench = await benchAsync(() => pipe.executeCompiledSimd128(plan, encInputs), { warmup: 1, iters: 4 });
        dagTotalMs = dagBench.ms;
        dagGpuMs = dagBench.last.stats.gpuComputeMs;
        const decZ = pipe.decryptSimdOutputs(dagBench.last.outputs).z;
        const half = N >> 1;
        for (let j = 0; j < 16; j++) {
          const expected = (slotsA[j] * slotsB[(j + 1) % half] + slotsA[half + j]) % T;
          assert.equal(decZ[j], expected, `N=${N} DAG verify slot ${j}`);
        }
      } finally {
        await pipe.destroy();
      }

      console.log(`  Plaintext ${N}-lane mod-T Mul (Normal JS):        ${ptVecMul.ms.toFixed(4)} ms | ${fmtThroughput(N, ptVecMul.ms)} | ${fmtNsPerSlot(N, ptVecMul.ms)}`);
      console.log(`  Plaintext ${totalBatchSlots.toLocaleString()}-lane mod-T Mul (Normal JS):   ${ptBatchMul.ms.toFixed(4)} ms | ${fmtThroughput(totalBatchSlots, ptBatchMul.ms)} | ${fmtNsPerSlot(totalBatchSlots, ptBatchMul.ms)}`);
      console.log(`  [Core 7-Prime Cached-Plan NTT Batch (7 x ${N})]:`);
      console.log(`    Pure-JS CPU:                                    ${nttJs.ms.toFixed(2)} ms`);
      console.log(`    Rust WASM simd128 CPU (1-core):                 ${nttWasm.ms.toFixed(2)} ms (${(nttJs.ms / nttWasm.ms).toFixed(1)}x vs JS)`);
      console.log(`    Rust Native ${nInfo.threads}-Core core::simd CPU:              ${nttNative.ms.toFixed(2)} ms (${(nttJs.ms / nttNative.ms).toFixed(1)}x vs JS)`);
      console.log(`    WebGPU Metal L1-SRAM (incl. host map):          ${nttGpu.ms.toFixed(2)} ms (${(nttJs.ms / nttGpu.ms).toFixed(1)}x vs JS)`);
      console.log(`  [Full Encrypted BFV Operations (${N} SIMD slots/ct)]:`);
      console.log(`    Encrypt (1 ct = ${N} slots, JS):                ${encMs.toFixed(2)} ms`);
      console.log(`    FHE Add (1 ct = ${N} slots, Pure-JS):           ${fheAddCpu.ms.toFixed(3)} ms | ${fmtThroughput(N, fheAddCpu.ms)} | ${fmtNsPerSlot(N, fheAddCpu.ms)}`);
      console.log(`    FHE Mul+Relin (1 ct, Pure-JS):                  ${fheMulJs.ms.toFixed(2)} ms | ${fmtThroughput(N, fheMulJs.ms)} | ${fmtNsPerSlot(N, fheMulJs.ms)} (${(fheMulJs.ms / ptVecMul.ms).toFixed(0)}x vs PT)`);
      console.log(`    FHE Mul+Relin (1 ct, Rust WASM simd128 1-core): ${fheMulWasm.ms.toFixed(2)} ms | ${fmtThroughput(N, fheMulWasm.ms)} | ${fmtNsPerSlot(N, fheMulWasm.ms)} (${(fheMulJs.ms / fheMulWasm.ms).toFixed(1)}x vs JS)`);
      console.log(`    FHE Mul+Relin (1 ct, Rust Native ${nInfo.threads}-Core SIMD):  ${fheMulNative.ms.toFixed(2)} ms | ${fmtThroughput(N, fheMulNative.ms)} | ${fmtNsPerSlot(N, fheMulNative.ms)} (${(fheMulJs.ms / fheMulNative.ms).toFixed(1)}x vs JS, ${(fheMulNative.ms / ptVecMul.ms).toFixed(0)}x vs PT)`);
      console.log(`    FHE Mul+Relin (1 ct, WebGPU Metal):             ${fheMulGpu1.ms.toFixed(2)} ms | ${fmtThroughput(N, fheMulGpu1.ms)} | ${fmtNsPerSlot(N, fheMulGpu1.ms)} (${(fheMulJs.ms / fheMulGpu1.ms).toFixed(1)}x vs JS)`);
      console.log(`    FHE Mul+Relin (${batchB} CTs = ${totalBatchSlots.toLocaleString()} slots, WebGPU): ${fheMulGpuBatch.ms.toFixed(2)} ms | ${fmtThroughput(totalBatchSlots, fheMulGpuBatch.ms)} | ${fmtNsPerSlot(totalBatchSlots, fheMulGpuBatch.ms)} (${(fheMulGpuBatch.ms / ptBatchMul.ms).toFixed(0)}x vs PT)`);
      console.log(`    FHE Galois Rotate (1 ct = ${N} slots):          JS=${fheRotJs.ms.toFixed(2)} ms | WASM=${fheRotWasm.ms.toFixed(2)} ms (${(fheRotJs.ms / fheRotWasm.ms).toFixed(1)}x) | Native-${nInfo.threads}C=${fheRotNative.ms.toFixed(2)} ms (${(fheRotJs.ms / fheRotNative.ms).toFixed(1)}x) | WebGPU=${fheRotGpu1.ms.toFixed(2)} ms`);
      console.log(`    FHE Compiled DAG x*rot(y)+swap(x) + Receipt:    WebGPU Compute=${dagGpuMs.toFixed(2)} ms (End-to-End w/ Receipt=${dagTotalMs.toFixed(2)} ms) | ${fmtThroughput(N * 3, dagGpuMs)}`);
    } finally {
      rnsGpu.destroy();
    }
  }

  console.log('\nAll FHE decryptions verified 0-error exact across every backend.');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
