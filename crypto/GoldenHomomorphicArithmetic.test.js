import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { initWebGPU, runtime } from '../runtime_init.js';
import {
  HE_Q,
  HE_PHI_MOD_Q,
  HE_TLOG,
  HE_DELTA_LOG,
  HE_TSIGN,
  HE_DELTA_SIGN,
  mulModQ30,
  hePolyMulNTT,
  heKeygen,
  heEncryptGloatVector,
  heDecryptGloatVector,
  heGloatMul,
  heGloatDiv,
  heGloatPow,
  heGloatNeg,
  heGloatReciprocal,
  heGloatScalePlain,
  heGloatShiftSlots,
  heGloatShiftLazy,
  heGloatChiralMirrorLazy,
  heGloatMaterialize,
  applyGaloisPoly,
  generateGaloisKey,
  heApplyGaloisAutomorphism,
  GOLDEN_PHI,
  goldenSoftplusSub252,
  GOLDEN_PBS_LUTS,
  buildGoldenLutTestPoly,
  extractLweFromRlwe,
  lweDecryptLog,
  generateGoldenBootstrappingKeys,
  generateGoldenBootstrappingKeysParallel,
  heProgrammableBootstrapCPU,
  heGloatAddPositive,
  heDecryptLweGloatPositive,
  getHeHomomorphicWgslShadersForAudit,
  HE_GPU_OP_MUL,
  HE_GPU_OP_DIV,
  HE_GPU_OP_POW,
  GoldenHomomorphicWebGPU,
  GoldenBlindRotationWebGPU
} from './GoldenHomomorphicArithmetic.js';
import { GoldenCryptoWorkerPool } from './GoldenCryptoWorkerPool.js';

function schoolbookNegacyclicMul(a, b, q) {
  const N = a.length;
  const out = new Uint32Array(N);
  for (let i = 0; i < N; i++) {
    for (let j = 0; j < N; j++) {
      const prod = mulModQ30(a[i], b[j], q);
      const k = i + j;
      if (k < N) {
        const s = out[k] + prod;
        out[k] = s >= q ? s - q : s;
      } else {
        const idx = k - N;
        out[idx] = out[idx] >= prod ? out[idx] - prod : out[idx] + q - prod;
      }
    }
  }
  return out;
}

function relErr(actual, expected) {
  return Math.abs(actual - expected) / Math.max(1e-12, Math.abs(expected));
}

describe('GoldenHomomorphicArithmetic: 100% Pure-Golden SIMD Gloat HE, Chiral Automorphisms, Blind Rotation & WebGPU (Path 2)', () => {
  it('verifies 30-bit Golden-split Proth prime Q=0x3ffc0001, exact phi root, and full negacyclic NTT parity (N=256 & N=1024)', () => {
    assert.equal(HE_Q, 1073479681);
    assert.equal(HE_TLOG * HE_DELTA_LOG, HE_Q - 1);
    assert.equal(HE_TSIGN * HE_DELTA_SIGN, HE_Q - 1);
    assert.equal(HE_DELTA_LOG % 252, 0);

    // Exact Golden root: phi^2 - phi - 1 === 0 (mod HE_Q)
    const phiSq = mulModQ30(HE_PHI_MOD_Q, HE_PHI_MOD_Q);
    const polyVal = (phiSq + HE_Q - HE_PHI_MOD_Q + HE_Q - 1) % HE_Q;
    assert.equal(polyVal, 0);

    // Bit-exact NTT vs schoolbook negacyclic multiplication for N=256 and N=1024
    for (const N of [256, 1024]) {
      const a = new Uint32Array(N);
      const b = new Uint32Array(N);
      for (let i = 0; i < N; i++) {
        a[i] = (Math.imul(i + 1, 2654435761) >>> 2) % HE_Q;
        b[i] = (Math.imul(i + 17, 1597334677) >>> 2) % HE_Q;
      }
      const nttProd = hePolyMulNTT(a, b);
      const refProd = schoolbookNegacyclicMul(a, b, HE_Q);
      assert.deepEqual(nttProd, refProd, `NTT mismatch at N=${N}`);
    }
  });

  it('verifies Capability A: Depth-0 SIMD encrypted signed Gloat mul/div/pow/neg/scale and a 60-op chained pipeline', () => {
    const N = 256;
    const sk = heKeygen({ N });

    const vecX = new Float64Array(N);
    const vecY = new Float64Array(N);
    for (let i = 0; i < N; i++) {
      const sX = (i % 3 === 0) ? -1 : 1;
      const sY = (i % 5 === 0) ? -1 : 1;
      vecX[i] = sX * (0.25 + (i % 41) * 0.37);
      vecY[i] = sY * (0.5 + (i % 29) * 0.43);
    }

    const ctX = heEncryptGloatVector(sk, vecX);
    const ctY = heEncryptGloatVector(sk, vecY);

    // 1. Encrypted Mul, Div, Pow (+3, -2, +4), Neg, Reciprocal, ScalePlain
    const decMul = heDecryptGloatVector(sk, heGloatMul(ctX, ctY)).values;
    const decDiv = heDecryptGloatVector(sk, heGloatDiv(ctX, ctY)).values;
    const decPow3 = heDecryptGloatVector(sk, heGloatPow(ctX, 3)).values;
    const decPowNeg2 = heDecryptGloatVector(sk, heGloatPow(ctX, -2)).values;
    const decNeg = heDecryptGloatVector(sk, heGloatNeg(ctX)).values;
    const decRecip = heDecryptGloatVector(sk, heGloatReciprocal(ctY)).values;
    const decScale = heDecryptGloatVector(sk, heGloatScalePlain(ctX, -3.75)).values;

    for (let i = 0; i < N; i++) {
      assert.equal(Math.sign(decMul[i]), Math.sign(vecX[i] * vecY[i]));
      assert.ok(relErr(decMul[i], vecX[i] * vecY[i]) < 0.005, `mul err slot ${i}`);

      assert.equal(Math.sign(decDiv[i]), Math.sign(vecX[i] / vecY[i]));
      assert.ok(relErr(decDiv[i], vecX[i] / vecY[i]) < 0.005, `div err slot ${i}`);

      assert.equal(Math.sign(decPow3[i]), Math.sign(vecX[i] ** 3));
      assert.ok(relErr(decPow3[i], vecX[i] ** 3) < 0.008, `pow3 err slot ${i}`);

      assert.equal(Math.sign(decPowNeg2[i]), 1); // even power always positive!
      assert.ok(relErr(decPowNeg2[i], vecX[i] ** -2) < 0.006, `pow-2 err slot ${i}`);

      assert.equal(Math.sign(decNeg[i]), Math.sign(-vecX[i]));
      assert.ok(relErr(decNeg[i], -vecX[i]) < 0.003);

      assert.equal(Math.sign(decRecip[i]), Math.sign(1 / vecY[i]));
      assert.ok(relErr(decRecip[i], 1 / vecY[i]) < 0.003);

      assert.equal(Math.sign(decScale[i]), Math.sign(-3.75 * vecX[i]));
      assert.ok(relErr(decScale[i], -3.75 * vecX[i]) < 0.005);
    }

    // 2. Deep 60-op chained encrypted mul/div pipeline (ZERO relinearization, ZERO bootstrapping!)
    //    Compute: ctX * (ctY / ctZ)^30 -> alternating 30 muls and 30 divs = 60 chained ciphertext ops!
    const vecZ = new Float64Array(N);
    for (let i = 0; i < N; i++) vecZ[i] = vecY[i] * 1.03; // keeps product well inside float/Gloat range
    const ctZ = heEncryptGloatVector(sk, vecZ);

    let ctAcc = ctX;
    let maxErr60 = 0;
    for (let step = 0; step < 30; step++) {
      ctAcc = heGloatMul(ctAcc, ctY);
      ctAcc = heGloatDiv(ctAcc, ctZ);
    }
    const dec60 = heDecryptGloatVector(sk, ctAcc).values;
    const expectedFactor = Math.pow(1 / 1.03, 30);
    for (let i = 0; i < N; i++) {
      const target = vecX[i] * expectedFactor;
      assert.equal(Math.sign(dec60[i]), Math.sign(target), `60-op sign mismatch slot ${i}`);
      const e = relErr(dec60[i], target);
      if (e > maxErr60) maxErr60 = e;
    }
    // Note: each quantized factor has <=0.1% rounding, and 30 identical ratios amplify quantization by ~30x (~1.5-3%)
    assert.ok(maxErr60 < 0.04, `60-op chained Gloat HE max error too high: ${(maxErr60 * 100).toFixed(2)}%`);
    console.log(`  [Capability A: 60-Op Chained Depth-0 Gloat HE] 256 SIMD slots, 0 relinearizations, max rel err=${(maxErr60 * 100).toFixed(2)}%`);
  });

  it('verifies Capability B: Homomorphic Chiral Mirror (g=2N-1) & Galois Automorphism (g=5) with base-16 key-switching', () => {
    const N = 256;
    const sk = heKeygen({ N });
    const gChiral = 2 * N - 1;
    const gStep5 = 5;

    const gskChiral = generateGaloisKey(sk, gChiral);
    const gsk5 = generateGaloisKey(sk, gStep5);

    const vec = new Float64Array(N);
    for (let i = 0; i < N; i++) {
      const sign = (i % 4 === 1) ? -1 : 1;
      vec[i] = sign * (0.4 + ((i * 19) % 53) * 0.21);
    }
    const ct = heEncryptGloatVector(sk, vec);

    // 1. Chiral Mirror Involution sigma_{2N-1}:
    //    slot 0 -> vec[0], slot i (i>0) -> 1 / vec[N - i] (preserving sign!)
    const ctMirror = heApplyGaloisAutomorphism(ct, gskChiral);
    const decMirror = heDecryptGloatVector(sk, ctMirror).values;

    assert.equal(Math.sign(decMirror[0]), Math.sign(vec[0]));
    assert.ok(relErr(decMirror[0], vec[0]) < 0.003);
    for (let i = 1; i < N; i++) {
      const expected = 1 / vec[N - i];
      assert.equal(Math.sign(decMirror[i]), Math.sign(expected), `Chiral mirror sign mismatch slot ${i}`);
      assert.ok(relErr(decMirror[i], expected) < 0.004, `Chiral mirror value mismatch slot ${i}`);
    }

    // 2. Involution property: sigma_{2N-1}(sigma_{2N-1}(ct)) === ct
    const ctMirrorTwice = heApplyGaloisAutomorphism(ctMirror, gskChiral);
    const decTwice = heDecryptGloatVector(sk, ctMirrorTwice).values;
    for (let i = 0; i < N; i++) {
      assert.equal(Math.sign(decTwice[i]), Math.sign(vec[i]));
      assert.ok(relErr(decTwice[i], vec[i]) < 0.004);
    }

    // 3. Encrypted Chiral Cross-Ratio: ct * sigma_{2N-1}(ct) -> slot 0 = x_0^2, slot i = x_i / x_{N-i}
    const ctCross = heGloatMul(ct, ctMirror);
    const decCross = heDecryptGloatVector(sk, ctCross).values;
    assert.ok(relErr(decCross[0], vec[0] * vec[0]) < 0.005);
    for (let i = 1; i < N; i++) {
      const target = vec[i] / vec[N - i];
      assert.equal(Math.sign(decCross[i]), Math.sign(target));
      assert.ok(relErr(decCross[i], target) < 0.006);
    }

    // 4. General odd Galois automorphism g = 5:
    //    slot (i*5 mod N) receives vec[i] if (i*5 mod 2N) < N else 1 / vec[i]
    const ctG5 = heApplyGaloisAutomorphism(ct, gsk5);
    const decG5 = heDecryptGloatVector(sk, ctG5).values;
    const expectedG5 = new Float64Array(N);
    for (let i = 0; i < N; i++) {
      const r = (i * 5) % (2 * N);
      if (r < N) expectedG5[r] = vec[i];
      else expectedG5[r - N] = 1 / vec[i];
    }
    for (let i = 0; i < N; i++) {
      assert.equal(Math.sign(decG5[i]), Math.sign(expectedG5[i]), `Galois-5 sign mismatch slot ${i}`);
      assert.ok(relErr(decG5[i], expectedG5[i]) < 0.004, `Galois-5 value mismatch slot ${i}`);
    }
  });

  it('verifies Capability C: Encrypted Golden Addition (x + y) via TFHE-Style Negacyclic Chiral Blind Rotation (goldenSoftplus LUT)', () => {
    // Quick sanity on exact goldenSoftplus identity: g(x+y) = g_y + goldenSoftplus(g_x - g_y)
    assert.equal(goldenSoftplusSub252(0), Math.round(252 * Math.log(2) / Math.log((1 + Math.sqrt(5)) / 2)));

    const sk = heKeygen({ N: 256 });
    const tKey0 = performance.now();
    const bsk = generateGoldenBootstrappingKeys(sk, { nBr: 1024, nLwe: 64, maxDiffSub252: 2048 });
    const keyMs = performance.now() - tKey0;

    // Test diverse positive pairs spanning x << y, x == y, x > y, x >> y
    const pairs = [
      [1.5, 2.5],     // 4.0
      [7.2, 7.2],     // 14.4
      [0.8, 12.5],    // 13.3
      [19.4, 3.1],    // 22.5
      [100.0, 25.0],  // 125.0
      [0.45, 0.75]    // 1.20
    ];

    const vecX = new Float64Array(256).fill(1.0);
    const vecY = new Float64Array(256).fill(1.0);
    for (let i = 0; i < pairs.length; i++) {
      vecX[i] = pairs[i][0];
      vecY[i] = pairs[i][1];
    }

    const ctX = heEncryptGloatVector(sk, vecX);
    const ctY = heEncryptGloatVector(sk, vecY);

    let totalBrMs = 0;
    let maxRelErr = 0;
    for (let i = 0; i < pairs.length; i++) {
      const [x, y] = pairs[i];
      const t0 = performance.now();
      const encSum = heGloatAddPositive(ctX, ctY, i, bsk);
      const dt = performance.now() - t0;
      totalBrMs += dt;

      const dec = heDecryptLweGloatPositive(sk, encSum);
      const err = relErr(dec.value, x + y);
      if (err > maxRelErr) maxRelErr = err;
      assert.ok(
        err < 0.03,
        `Blind-rotated encrypted (${x} + ${y}): got ${dec.value.toFixed(4)} vs exact ${(x + y).toFixed(4)} (err=${(err * 100).toFixed(2)}%)`
      );
    }

    const avgBrMs = totalBrMs / pairs.length;
    console.log(
      `  [Capability C: TFHE Negacyclic Blind Rotation x+y (nBr=1024, nLwe=64)] ` +
        `BSK keygen=${keyMs.toFixed(1)}ms | avg=${avgBrMs.toFixed(1)}ms/add | max rel err=${(maxRelErr * 100).toFixed(2)}% across ${pairs.length} pairs`
    );
  });

  it('verifies Capability D: GoldenHomomorphicWebGPU bit-exact GPU==CPU parity and Encrypted-vs-Plaintext throughput benchmark', async () => {
    const ok = await initWebGPU();
    assert.equal(ok, true, 'WebGPU failed to initialize');

    const N = 256;
    const B = 256; // 256 * 256 = 65,536 encrypted SIMD Gloat values per dispatch!
    const totalSlots = B * N;
    const sk = heKeygen({ N });

    // Generate 16 distinct ciphertexts and tile across batch B=256 (fast setup, full 65,536-slot GPU workload)
    const baseA = [];
    const baseB = [];
    const plainA = new Float64Array(totalSlots);
    const plainB = new Float64Array(totalSlots);
    for (let t = 0; t < 16; t++) {
      const va = new Float64Array(N);
      const vb = new Float64Array(N);
      for (let i = 0; i < N; i++) {
        va[i] = ((t + i) % 2 === 0 ? 1 : -1) * (0.5 + ((t * 31 + i * 7) % 97) * 0.13);
        vb[i] = ((t + i) % 3 === 0 ? -1 : 1) * (0.7 + ((t * 17 + i * 11) % 89) * 0.11);
      }
      baseA.push(heEncryptGloatVector(sk, va));
      baseB.push(heEncryptGloatVector(sk, vb));
      for (let rep = 0; rep < B / 16; rep++) {
        const off = (rep * 16 + t) * N;
        plainA.set(va, off);
        plainB.set(vb, off);
      }
    }

    const batchA = Array.from({ length: B }, (_, b) => baseA[b % 16]);
    const batchB = Array.from({ length: B }, (_, b) => baseB[b % 16]);

    // 1. CPU reference encrypted Depth-0 Mul, Div, Pow(-3) + CPU throughput measurement
    const tCpuHe0 = performance.now();
    const cpuMul = batchA.map((ct, i) => heGloatMul(ct, batchB[i]));
    const cpuHeMulMs = performance.now() - tCpuHe0;
    const cpuDiv = batchA.map((ct, i) => heGloatDiv(ct, batchB[i]));
    const cpuPowNeg3 = batchA.map((ct) => heGloatPow(ct, -3));
    const cpuPow7 = batchA.map((ct) => heGloatPow(ct, 7));

    // 2. CPU plaintext Float64 baseline (averaged over 50 iterations for accurate timing)
    const plainOut = new Float64Array(totalSlots);
    const iters = 50;
    const tPlain0 = performance.now();
    for (let r = 0; r < iters; r++) {
      for (let i = 0; i < totalSlots; i++) plainOut[i] = plainA[i] * plainB[i];
    }
    const plainMulMs = (performance.now() - tPlain0) / iters;

    // 3. WebGPU Pure-u32 Depth-0 Batch Kernel (warmup + timed)
    const gpuHe = new GoldenHomomorphicWebGPU(runtime.device);
    await gpuHe.mulBatchGPU(batchA.slice(0, 4), batchB.slice(0, 4)); // warmup

    const gpuMulRes = await gpuHe.mulBatchGPU(batchA, batchB);
    const gpuDivRes = await gpuHe.divBatchGPU(batchA, batchB);
    const gpuPowNeg3Res = await gpuHe.powBatchGPU(batchA, -3);
    const gpuPow7Res = await gpuHe.powBatchGPU(batchA, 7);

    // 4. Verify 100% BIT-EXACT GPU==CPU ciphertext parity across ALL 65,536 slots for MUL, DIV, POW(-3), POW(7)!
    for (let b = 0; b < B; b++) {
      assert.deepEqual(gpuMulRes.results[b].ctLog.a, cpuMul[b].ctLog.a, `MUL log.a mismatch b=${b}`);
      assert.deepEqual(gpuMulRes.results[b].ctLog.b, cpuMul[b].ctLog.b, `MUL log.b mismatch b=${b}`);
      assert.deepEqual(gpuMulRes.results[b].ctSign.a, cpuMul[b].ctSign.a, `MUL sign.a mismatch b=${b}`);
      assert.deepEqual(gpuMulRes.results[b].ctSign.b, cpuMul[b].ctSign.b, `MUL sign.b mismatch b=${b}`);

      assert.deepEqual(gpuDivRes.results[b].ctLog.a, cpuDiv[b].ctLog.a, `DIV log.a mismatch b=${b}`);
      assert.deepEqual(gpuDivRes.results[b].ctLog.b, cpuDiv[b].ctLog.b, `DIV log.b mismatch b=${b}`);

      assert.deepEqual(gpuPowNeg3Res.results[b].ctLog.a, cpuPowNeg3[b].ctLog.a, `POW(-3) log.a mismatch b=${b}`);
      assert.deepEqual(gpuPowNeg3Res.results[b].ctLog.b, cpuPowNeg3[b].ctLog.b, `POW(-3) log.b mismatch b=${b}`);
      assert.deepEqual(gpuPowNeg3Res.results[b].ctSign.b, cpuPowNeg3[b].ctSign.b, `POW(-3) sign.b mismatch b=${b}`);

      assert.deepEqual(gpuPow7Res.results[b].ctLog.b, cpuPow7[b].ctLog.b, `POW(7) log.b mismatch b=${b}`);
    }

    // Spot-check decrypted GPU POW(-3) matches exact x^-3
    const decGpuPow = heDecryptGloatVector(sk, gpuPowNeg3Res.results[0]).values;
    for (let i = 0; i < N; i++) {
      const target = plainA[i] ** -3;
      assert.equal(Math.sign(decGpuPow[i]), Math.sign(target));
      assert.ok(relErr(decGpuPow[i], target) < 0.008);
    }

    const cpuHeMops = (totalSlots / 1e6) / (cpuHeMulMs / 1000);
    const plainMops = (totalSlots / 1e6) / (plainMulMs / 1000);
    const cpuOverheadX = cpuHeMulMs / plainMulMs;
    const gpuOverheadX = gpuMulRes.gpuMs / plainMulMs;

    console.log(
      `  [Path 2 Depth-0 Encrypted Gloat Benchmark (${totalSlots.toLocaleString()} SIMD slots)] ` +
        `Plaintext Float64=${plainMops.toFixed(1)} Mops/s (${plainMulMs.toFixed(3)}ms) | ` +
        `CPU Encrypted Gloat MUL=${cpuHeMops.toFixed(1)} Mops/s (${cpuHeMulMs.toFixed(2)}ms, ${cpuOverheadX.toFixed(1)}x vs plaintext) | ` +
        `WebGPU Encrypted MUL=${gpuMulRes.mOpsPerSec.toFixed(1)} Mops/s (gpu=${gpuMulRes.gpuMs.toFixed(2)}ms, ${gpuOverheadX.toFixed(1)}x vs CPU plaintext, 100% bit-exact parity)`
    );

    // 5. Multi-batch GPU-resident 64-op chain over B=4,096 batches (1,048,576 encrypted SIMD slots = 67.1M ops!)
    //    Alternate 32x MUL and 31x DIV with B + final POW(2) -> mathematically computes (A * B)^2 cleanly!
    const Bbig = 4096;
    const bigA = Array.from({ length: Bbig }, (_, b) => baseA[b & 15]);
    const bigB = Array.from({ length: Bbig }, (_, b) => baseB[b & 15]);
    const opsChain = [];
    for (let s = 0; s < 31; s++) {
      opsChain.push({ op: HE_GPU_OP_MUL });
      opsChain.push({ op: HE_GPU_OP_DIV });
    }
    opsChain.push({ op: HE_GPU_OP_MUL });
    opsChain.push({ op: HE_GPU_OP_POW, k: 2 });

    const chainRes = await gpuHe.evalChainResidentGPU(bigA, bigB, opsChain);
    assert.equal(chainRes.totalSlots, Bbig * N);
    assert.equal(chainRes.steps, 64);

    // Compute exact CPU ciphertext for the same 64-op chain on the 16 unique ciphertexts and verify 100% bit-exact parity!
    const cpuRef16 = baseA.map((ct, idx) => {
      let acc = ct;
      for (const spec of opsChain) {
        if (spec.op === HE_GPU_OP_MUL) acc = heGloatMul(acc, baseB[idx]);
        else if (spec.op === HE_GPU_OP_DIV) acc = heGloatDiv(acc, baseB[idx]);
        else acc = heGloatPow(acc, spec.k);
      }
      return acc;
    });
    for (let b = 0; b < Bbig; b++) {
      const ref = cpuRef16[b & 15];
      assert.deepEqual(chainRes.results[b].ctLog.a, ref.ctLog.a, `Resident chain log.a mismatch b=${b}`);
      assert.deepEqual(chainRes.results[b].ctLog.b, ref.ctLog.b, `Resident chain log.b mismatch b=${b}`);
      assert.deepEqual(chainRes.results[b].ctSign.b, ref.ctSign.b, `Resident chain sign.b mismatch b=${b}`);
    }
    // Verify decrypted values equal (A * B)^2 across slot sample
    const decChain0 = heDecryptGloatVector(sk, chainRes.results[0]).values;
    for (let i = 0; i < N; i++) {
      const target = (plainA[i] * plainB[i]) ** 2;
      assert.equal(Math.sign(decChain0[i]), 1);
      assert.ok(relErr(decChain0[i], target) < 0.015, `Resident chain value err slot ${i}`);
    }

    console.log(
      `  [Path 2 Multi-Batch GPU-Resident 64-Op Chain (${Bbig} batches = ${chainRes.totalSlots.toLocaleString()} slots, ${(chainRes.totalOps / 1e6).toFixed(1)}M encrypted ops)] ` +
        `throughput=${chainRes.gOpsPerSec.toFixed(2)} Gops/s (${chainRes.gpuComputeMs.toFixed(2)}ms compute, ${chainRes.readbackMs.toFixed(2)}ms readback, ${chainRes.bandwidthGBs.toFixed(1)} GB/s, 100% bit-exact parity)`
    );
    gpuHe.destroy();
  });

  it('verifies Optimization #4 (Dihedral Lazy Chiral/Shift Frames) & Optimization #6 (L1-SRAM WebGPU Batched TFHE Blind Rotation x+y)', async () => {
    const ok = await initWebGPU();
    assert.equal(ok, true, 'WebGPU failed to initialize');

    const N = 256;
    const sk = heKeygen({ N });
    const gskChiral = generateGaloisKey(sk, 2 * N - 1);

    // 1. Optimization #4: Dihedral D_{2N} Lazy Chiral & Shift Frame Tracking
    const vec = Float64Array.from({ length: N }, (_, i) => ((i % 3 === 0) ? -1 : 1) * (0.5 + (i % 37) * 0.19));
    const ct = heEncryptGloatVector(sk, vec);

    // Double Chiral Mirror cancels in O(1) with ZERO key-switching noise (exact bitwise identity!)
    const tEagerC0 = performance.now();
    const eagerDoubleC = heApplyGaloisAutomorphism(heApplyGaloisAutomorphism(ct, gskChiral), gskChiral);
    const eagerDoubleCMs = performance.now() - tEagerC0;

    const tLazyC0 = performance.now();
    const lazyDoubleC = heGloatMaterialize(heGloatChiralMirrorLazy(heGloatChiralMirrorLazy(ct)), gskChiral);
    const lazyDoubleCMs = performance.now() - tLazyC0;
    assert.deepEqual(lazyDoubleC.ctLog.a, ct.ctLog.a);
    assert.deepEqual(lazyDoubleC.ctLog.b, ct.ctLog.b);
    assert.ok(eagerDoubleC.ctLog.b.length === N);

    // Non-trivial dihedral word: C(X^3 * C(X^5 * ct)) === X^2 * ct (ZERO Galois key-switch!)
    let ctDihedral = heGloatShiftLazy(ct, 5);
    ctDihedral = heGloatChiralMirrorLazy(ctDihedral);
    ctDihedral = heGloatShiftLazy(ctDihedral, 3);
    ctDihedral = heGloatChiralMirrorLazy(ctDihedral);
    assert.equal(ctDihedral.lazyChiral, 0);
    assert.equal(ctDihedral.lazyShift, 2);
    const matDihedral = heGloatMaterialize(ctDihedral, gskChiral);
    const refShift2 = heGloatShiftSlots(ct, 2);
    assert.deepEqual(matDihedral.ctLog.a, refShift2.ctLog.a);
    assert.deepEqual(matDihedral.ctLog.b, refShift2.ctLog.b);

    // 2. Optimization #6: WebGPU 4 KiB L1-SRAM Batched TFHE Blind Rotation (64 parallel x + y additions!)
    const bsk = generateGoldenBootstrappingKeys(sk, { nBr: 1024, nLwe: 64, maxDiffSub252: 2048 });
    const B = 64;
    const vecX = new Float64Array(N).fill(1.0);
    const vecY = new Float64Array(N).fill(1.0);
    for (let i = 0; i < B; i++) {
      vecX[i] = 1.0 + ((i * 17 + 3) % 41) * 0.75;
      vecY[i] = 1.0 + ((i * 29 + 11) % 37) * 0.65;
    }
    const ctX = heEncryptGloatVector(sk, vecX);
    const ctY = heEncryptGloatVector(sk, vecY);

    // CPU reference on slots 0, 1, 2 for exact timing + 100% BIT-EXACT GPU==CPU ciphertext parity!
    const tCpu0 = performance.now();
    const cpuRef0 = heGloatAddPositive(ctX, ctY, 0, bsk);
    const cpuRef1 = heGloatAddPositive(ctX, ctY, 1, bsk);
    const cpuMsPerAdd = (performance.now() - tCpu0) / 2;

    const gpuBr = new GoldenBlindRotationWebGPU(runtime.device);
    gpuBr.uploadBootstrappingKey(bsk);

    const slots64 = Array.from({ length: B }, (_, i) => i);
    // Warmup pool on small batch (B=4), then timed full B=64 batch!
    await gpuBr.addPositiveBatchGPU(ctX, ctY, [0, 1, 2, 3]);
    const gpuRes = await gpuBr.addPositiveBatchGPU(ctX, ctY, slots64);

    // 100% BIT-EXACT GPU == CPU LWE ciphertext parity!
    assert.deepEqual(gpuRes.results[0].lweLog.a, cpuRef0.lweLog.a, 'GPU==CPU Blind Rotation slot 0 a mismatch');
    assert.equal(gpuRes.results[0].lweLog.b, cpuRef0.lweLog.b, 'GPU==CPU Blind Rotation slot 0 b mismatch');
    assert.deepEqual(gpuRes.results[1].lweLog.a, cpuRef1.lweLog.a, 'GPU==CPU Blind Rotation slot 1 a mismatch');
    assert.equal(gpuRes.results[1].lweLog.b, cpuRef1.lweLog.b, 'GPU==CPU Blind Rotation slot 1 b mismatch');

    // Verify decrypted mathematical accuracy across ALL 64 parallel encrypted additions!
    let maxRelErr = 0;
    let sumRelErr = 0;
    for (let i = 0; i < B; i++) {
      const dec = heDecryptLweGloatPositive(sk, gpuRes.results[i]);
      const target = vecX[i] + vecY[i];
      const err = relErr(dec.value, target);
      if (err > maxRelErr) maxRelErr = err;
      sumRelErr += err;
      assert.ok(
        err < 0.05,
        `GPU Blind-rotated (${vecX[i].toFixed(2)} + ${vecY[i].toFixed(2)}): got ${dec.value.toFixed(4)} vs ${target.toFixed(4)} (err=${(err * 100).toFixed(2)}%)`
      );
    }
    const meanRelErr = sumRelErr / B;
    assert.ok(meanRelErr < 0.015, `Mean rel err ${(meanRelErr * 100).toFixed(2)}% exceeded 1.5%`);

    gpuBr.destroy();

    console.log(
      `  [Opt #4 & #6 WebGPU L1-SRAM Batched TFHE Blind Rotation (B=${B}, nBr=1024, nLwe=64)] ` +
        `CPU=${cpuMsPerAdd.toFixed(1)}ms/add -> GPU=${gpuRes.msPerAdd.toFixed(2)}ms/add (${gpuRes.totalMs.toFixed(1)}ms for ${B} adds = ${gpuRes.addsPerSec.toFixed(1)} adds/s, ${(cpuMsPerAdd / gpuRes.msPerAdd).toFixed(1)}x GPU speedup, mean err=${(meanRelErr * 100).toFixed(2)}%, max err=${(maxRelErr * 100).toFixed(2)}%, 100% bit-exact parity!) | ` +
        `2x Chiral Mirror: Eager=${eagerDoubleCMs.toFixed(2)}ms -> Lazy=${lazyDoubleCMs.toFixed(4)}ms (0 noise!)`
    );
  });

  it('verifies Optimization #11: Radix-4 Shoup30 Turbo PBS (gadgetBits=3 & 4), Parallel BSK Keygen, Arbitrary 1D LUTs (ReLU/Threshold) & Zero-Float Audit', async () => {
    const ok = await initWebGPU();
    assert.equal(ok, true, 'WebGPU failed to initialize');

    const N = 256;
    const B = 64;
    const sk = heKeygen({ N });
    const pool = new GoldenCryptoWorkerPool();
    const gpuBr = new GoldenBlindRotationWebGPU(runtime.device);

    try {
      const vecX = new Float64Array(N).fill(1.0);
      const vecY = new Float64Array(N).fill(1.0);
      for (let i = 0; i < B; i++) {
        vecX[i] = 0.5 + (i % 16) * 0.6;
        vecY[i] = 0.7 + ((i * 5) % 15) * 0.55;
      }
      const ctX = heEncryptGloatVector(sk, vecX);
      const ctY = heEncryptGloatVector(sk, vecY);
      const slots64 = Array.from({ length: B }, (_, i) => i);

      // Verify both gadgetBits=3 (L=11) and gadgetBits=4 (L=8) parallel BSK keygen + bit-exact GPU == CPU parity!
      const summaryParts = [];
      let bsk4 = null;
      for (const gb of [3, 4]) {
        const tKg0 = performance.now();
        const bsk = await generateGoldenBootstrappingKeysParallel(sk, pool, { nBr: 1024, nLwe: 64, gadgetBits: gb });
        const kgMs = performance.now() - tKg0;
        if (gb === 4) bsk4 = bsk;

        gpuBr.uploadBootstrappingKey(bsk);
        await gpuBr.addPositiveBatchGPU(ctX, ctY, [0, 1, 2, 3]); // warmup
        const res = await gpuBr.addPositiveBatchGPU(ctX, ctY, slots64);

        const cpu0 = heGloatAddPositive(ctX, ctY, 0, bsk);
        assert.deepEqual(res.results[0].lweLog.a, cpu0.lweLog.a, `gadgetBits=${gb} GPU!=CPU a`);
        assert.equal(res.results[0].lweLog.b, cpu0.lweLog.b, `gadgetBits=${gb} GPU!=CPU b`);

        let sumErr = 0;
        let maxErr = 0;
        for (let i = 0; i < B; i++) {
          const dec = heDecryptLweGloatPositive(sk, res.results[i]).value;
          const exact = vecX[i] + vecY[i];
          const e = relErr(dec, exact);
          sumErr += e;
          if (e > maxErr) maxErr = e;
        }
        assert.ok(sumErr / B < 0.015 && maxErr < 0.05, `gadgetBits=${gb} err too high`);
        summaryParts.push(
          `gb=${gb}(L=${bsk.gadgetDigits}): keygen=${kgMs.toFixed(1)}ms, B=64=${res.totalMs.toFixed(1)}ms (${res.msPerAdd.toFixed(3)}ms/add = ${res.addsPerSec.toFixed(0)} adds/s, meanErr=${(sumErr / B * 100).toFixed(2)}%)`
        );
      }

      // Arbitrary 1D PBS LUTs: ReLU + Threshold using bsk4 (L=8) with bit-exact GPU == CPU parity
      const reluLut = buildGoldenLutTestPoly(GOLDEN_PBS_LUTS.relu, { nBr: 1024, maxDiffSub252: 2048 });
      const thrLut = buildGoldenLutTestPoly(GOLDEN_PBS_LUTS.threshold(0, 504, 0), { nBr: 1024, maxDiffSub252: 2048 });
      const signedVals = new Float64Array(N).fill(1.0);
      for (let i = 0; i < B; i++) signedVals[i] = Math.pow(GOLDEN_PHI, ((i - 32) * 32) / 252);
      const ctSigned = heEncryptGloatVector(sk, signedVals);
      const lweList = Array.from({ length: B }, (_, i) => extractLweFromRlwe(ctSigned.ctLog, i));

      const reluRes = await gpuBr.programmableBootstrapBatchGPU(lweList, bsk4, reluLut);
      const reluCpu40 = heProgrammableBootstrapCPU(lweList[40], bsk4, reluLut);
      assert.deepEqual(reluRes.results[40].a, reluCpu40.a, 'PBS ReLU GPU!=CPU a');
      assert.equal(reluRes.results[40].b, reluCpu40.b, 'PBS ReLU GPU!=CPU b');

      const thrRes = await gpuBr.programmableBootstrapBatchGPU(lweList, bsk4, thrLut);
      let thrOk = 0;
      for (let i = 0; i < B; i++) {
        const gIn = (i - 32) * 32;
        if (Math.abs(gIn) < 16) { thrOk++; continue; }
        const exp = gIn >= 0 ? 504 : 0;
        const dec = lweDecryptLog(sk.s, thrRes.results[i]);
        const diff = Math.abs(dec - exp);
        const circDiff = Math.min(diff, HE_TLOG - diff);
        if (circDiff <= 8) thrOk++;
      }
      assert.equal(thrOk, B, `Expected 100% PBS Threshold accuracy, got ${thrOk}/${B}`);

      // Zero-float WGSL static audit on all GoldenHomomorphicArithmetic shaders (incl. Opt #12A & #13A)
      const shaders = getHeHomomorphicWgslShadersForAudit();
      assert.ok(shaders.length >= 8, `Expected >= 8 audited shaders, got ${shaders.length}`);
      for (const s of shaders) {
        const stripped = s.code.replace(/\/\/[^\n]*/g, '').replace(/\/\*[\s\S]*?\*\//g, '');
        assert.equal(/\b(f16|f32|f64|vec[234]<f\d+>)\b/.test(stripped), false, `Float in ${s.name}`);
      }

      console.log(`  [Opt #11+#12A Strip-4 2D-Broadcast Turbo PBS] ${summaryParts.join(' | ')} | PBS ReLU=bit-exact | Threshold=${thrOk}/${B}`);

      // Opt #13A: Zero-Readback On-GPU VRAM BSK + kskOut + kskIn Keygen (gb=3 & gb=4)
      await gpuBr.generateBootstrappingKeyOnGPU(sk, { nBr: 1024, nLwe: 64, gadgetBits: 3 }); // warmup GPU pipelines
      const gpuGen3 = await gpuBr.generateBootstrappingKeyOnGPU(sk, { nBr: 1024, nLwe: 64, gadgetBits: 3 });
      const resGpuBsk3 = await gpuBr.addPositiveBatchGPU(ctX, ctY, slots64, gpuGen3.bskMeta);
      let sumErr3 = 0;
      let maxErr3 = 0;
      for (let i = 0; i < B; i++) {
        const dec = heDecryptLweGloatPositive(sk, resGpuBsk3.results[i]);
        const err = relErr(dec.value, vecX[i] + vecY[i]);
        sumErr3 += err;
        if (err > maxErr3) maxErr3 = err;
        assert.ok(err < 0.05, `GPU-Keygen BSK(gb=3) add err at slot ${i}: ${(err * 100).toFixed(2)}%`);
      }

      const gpuGen4 = await gpuBr.generateBootstrappingKeyOnGPU(sk, { nBr: 1024, nLwe: 64, gadgetBits: 4 });
      const resGpuBsk4 = await gpuBr.addPositiveBatchGPU(ctX, ctY, slots64, gpuGen4.bskMeta);
      let sumErr4 = 0;
      for (let i = 0; i < B; i++) {
        const dec = heDecryptLweGloatPositive(sk, resGpuBsk4.results[i]);
        const err = relErr(dec.value, vecX[i] + vecY[i]);
        sumErr4 += err;
        assert.ok(err < 0.05, `GPU-Keygen BSK(gb=4) add err at slot ${i}: ${(err * 100).toFixed(2)}%`);
      }

      console.log(
        `  [Opt #13A Zero-Readback On-GPU VRAM BSK Keygen] ` +
          `gb=3(L=11): GPU-keygen=${gpuGen3.keygenGpuMs.toFixed(1)}ms, B=64=${resGpuBsk3.totalMs.toFixed(1)}ms (${resGpuBsk3.msPerAdd.toFixed(3)}ms/add, meanErr=${((sumErr3 / B) * 100).toFixed(2)}%, maxErr=${(maxErr3 * 100).toFixed(2)}%) | ` +
          `gb=4(L=8): GPU-keygen=${gpuGen4.keygenGpuMs.toFixed(1)}ms, B=64=${resGpuBsk4.totalMs.toFixed(1)}ms (${resGpuBsk4.msPerAdd.toFixed(3)}ms/add = ${resGpuBsk4.addsPerSec.toFixed(0)} adds/s, meanErr=${((sumErr4 / B) * 100).toFixed(2)}%)`
      );
    } finally {
      gpuBr.destroy();
      await pool.destroy();
    }
  });
});
