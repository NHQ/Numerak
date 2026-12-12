import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { initWebGPU, runtime } from '../runtime_init.js';
import {
  bPhiNeg,
  bPhiAnd,
  bPhiOr,
  projectBPhiToKleene3,
  KLEENE3_STATES
} from '../deep_learning/GoldenBooleanLogic.js';
import {
  heKeygen,
  heEncryptGloatVector,
  heDecryptGloatVector,
  heGloatMul,
  heGloatDiv,
  heGloatPow,
  HE_GPU_OP_MUL,
  HE_GPU_OP_DIV,
  HE_GPU_OP_POW,
  GoldenHomomorphicWebGPU
} from './GoldenHomomorphicArithmetic.js';
import {
  K7_STATES,
  encodeSrszZeckendorfPoly,
  decodeSrszZeckendorfPoly
} from './GoldenSymbolicShiftHE.js';
import {
  GOLDEN_HE_PROFILES,
  HE128_RING_N,
  HE128_SIMD_T,
  HE128_DIRTY_T,
  HE128_PHI,
  RNS7_GOLDEN_PRIMES,
  he128NttForwardCPU,
  he128NttInverseCPU,
  he128Keygen,
  he128GenerateRelinKey,
  he128GenerateGaloisKey,
  he128EncryptPoly,
  he128DecryptPoly,
  he128Add,
  he128Sub,
  he128SubFromConst,
  he128ApplyGalois,
  he128MulCPU,
  he128DirtyEncrypt,
  he128DirtyDecrypt,
  he128DirtyAdd,
  he128DirtySub,
  he128DirtyShiftPhi,
  he128DirtyMul,
  he128SimdEncrypt,
  he128SimdDecrypt,
  he128EncryptK7Vector,
  he128DecryptK7Vector,
  he128BPhiNegK7,
  he128BPhiAndK7,
  he128BPhiOrK7,
  he128ProjectK7ToKleene3,
  GoldenRnsNttWebGPU
} from './GoldenHE128.js';

describe('GoldenHE128: Full 128-Bit+ Post-Quantum Pure-Golden HE & L1-SRAM WebGPU 4096-Point RNS NTT', () => {
  it('verifies Mode 1 MODE1_GLOAT_128 (N=2048, >190-bit PQ) multi-batch GPU-resident 64-op chain (2.10M slots = 134.2M ops)', async () => {
    const ok = await initWebGPU();
    assert.equal(ok, true, 'WebGPU failed to initialize');

    const N = GOLDEN_HE_PROFILES.MODE1_GLOAT_128.N; // 2048
    const B = 1024; // 1024 * 2048 = 2,097,152 encrypted 128-bit+ PQ Gloat slots!
    const sk = heKeygen({ N });

    // Create 8 unique 2048-slot ciphertexts and tile across B = 1024
    const baseA = [], baseB = [];
    const plainA0 = new Float64Array(N);
    const plainB0 = new Float64Array(N);
    for (let t = 0; t < 8; t++) {
      const va = Float64Array.from({ length: N }, (_, i) => ((t + i) % 2 === 0 ? 1 : -1) * (0.4 + ((t * 17 + i * 13) % 83) * 0.15));
      const vb = Float64Array.from({ length: N }, (_, i) => ((t + i) % 3 === 0 ? -1 : 1) * (0.6 + ((t * 23 + i * 7) % 79) * 0.12));
      if (t === 0) { plainA0.set(va); plainB0.set(vb); }
      baseA.push(heEncryptGloatVector(sk, va));
      baseB.push(heEncryptGloatVector(sk, vb));
    }

    const batchA = Array.from({ length: B }, (_, b) => baseA[b & 7]);
    const batchB = Array.from({ length: B }, (_, b) => baseB[b & 7]);

    const opsChain = [];
    for (let s = 0; s < 31; s++) {
      opsChain.push({ op: HE_GPU_OP_MUL });
      opsChain.push({ op: HE_GPU_OP_DIV });
    }
    opsChain.push({ op: HE_GPU_OP_MUL });
    opsChain.push({ op: HE_GPU_OP_POW, k: 2 });

    const gpuHe = new GoldenHomomorphicWebGPU(runtime.device);
    await gpuHe.evalChainResidentGPU(batchA.slice(0, 8), batchB.slice(0, 8), opsChain.slice(0, 4)); // warmup

    const res = await gpuHe.evalChainResidentGPU(batchA, batchB, opsChain);
    assert.equal(res.totalSlots, B * N);

    // Verify 100% bit-exact GPU==CPU ciphertext parity on batch item 0 & decrypted mathematical accuracy!
    let cpuRef0 = baseA[0];
    for (const spec of opsChain) {
      if (spec.op === HE_GPU_OP_MUL) cpuRef0 = heGloatMul(cpuRef0, baseB[0]);
      else if (spec.op === HE_GPU_OP_DIV) cpuRef0 = heGloatDiv(cpuRef0, baseB[0]);
      else cpuRef0 = heGloatPow(cpuRef0, spec.k);
    }
    assert.deepEqual(res.results[0].ctLog.a, cpuRef0.ctLog.a);
    assert.deepEqual(res.results[0].ctLog.b, cpuRef0.ctLog.b);
    assert.deepEqual(res.results[0].ctSign.b, cpuRef0.ctSign.b);

    const dec0 = heDecryptGloatVector(sk, res.results[0]).values;
    for (let i = 0; i < N; i++) {
      const target = (plainA0[i] * plainB0[i]) ** 2;
      const err = Math.abs(dec0[i] - target) / Math.max(1e-12, Math.abs(target));
      assert.ok(err < 0.015, `Mode1-128 value err at slot ${i}: ${err}`);
    }

    console.log(
      `  [128-Bit+ PQ Mode 1 Gloat GPU (N=2048, >190b PQ, B=${B} = ${res.totalSlots.toLocaleString()} slots, ${(res.totalOps / 1e6).toFixed(1)}M ops)] ` +
        `throughput=${res.gOpsPerSec.toFixed(2)} Gops/s (${res.gpuComputeMs.toFixed(2)}ms compute, ${res.bandwidthGBs.toFixed(1)} GB/s, 100% bit-exact parity)`
    );
  });

  it('verifies GoldenRnsNttWebGPU L1-SRAM 4096-point 7-prime NTT bit-exact GPU==CPU parity & throughput benchmark', async () => {
    const ok = await initWebGPU();
    assert.equal(ok, true, 'WebGPU failed to initialize');

    const gpuNtt = new GoldenRnsNttWebGPU(runtime.device);
    const numPolys = 64; // 64 * 7 = 448 concurrent 4096-point NTTs in ONE dispatch!
    const N = HE128_RING_N;
    const inFlat = new Uint32Array(numPolys * 7 * N);

    for (let p = 0; p < numPolys; p++) {
      for (let pi = 0; pi < 7; pi++) {
        const q = RNS7_GOLDEN_PRIMES[pi].q;
        const base = (p * 7 + pi) * N;
        for (let i = 0; i < N; i++) {
          inFlat[base + i] = (Math.imul(p * 131 + pi * 17 + i + 1, 2654435761) >>> 2) % q;
        }
      }
    }

    // Warmup
    await gpuNtt.nttBatchGPU(inFlat.subarray(0, 7 * N), 1, 7, { isInverse: false });

    // Timed Forward + Inverse 448 x 4096-point L1-SRAM NTTs
    const fwdRes = await gpuNtt.nttBatchGPU(inFlat, numPolys, 7, { isInverse: false });
    const invRes = await gpuNtt.nttBatchGPU(fwdRes.outFlat, numPolys, 7, { isInverse: true });

    // 1. Verify 100% BIT-EXACT roundtrip: INTT(NTT(x)) === x across all 448 polynomials!
    assert.deepEqual(invRes.outFlat, inFlat, 'GPU INTT(NTT(x)) != x');

    // 2. Verify 100% BIT-EXACT GPU==CPU forward NTT parity across ALL 7 Golden-split primes (plus CPU timing)!
    const tCpu0 = performance.now();
    for (let pi = 0; pi < 7; pi++) {
      const off = pi * N;
      const cpuHat = he128NttForwardCPU(inFlat.subarray(off, off + N), pi, N);
      const gpuHat = fwdRes.outFlat.subarray(off, off + N);
      assert.deepEqual(gpuHat, cpuHat, `GPU vs CPU 4096-pt NTT mismatch on prime index ${pi}`);
    }
    const cpu7Ms = performance.now() - tCpu0;
    const cpuNttsPerSec = 7 / (cpu7Ms / 1000);

    gpuNtt.destroy();

    console.log(
      `  [WebGPU L1-SRAM 4096-pt 7-Prime RNS NTT (${fwdRes.totalNtts} NTTs/dispatch)] ` +
        `GPU=${fwdRes.nttsPerSec.toFixed(0)} NTTs/s (${fwdRes.gpuMs.toFixed(2)}ms = ${(fwdRes.gpuMs * 1000 / fwdRes.totalNtts).toFixed(1)}us/NTT) | ` +
        `CPU=${cpuNttsPerSec.toFixed(0)} NTTs/s (${(cpu7Ms / 7).toFixed(2)}ms/NTT) => ${(fwdRes.nttsPerSec / cpuNttsPerSec).toFixed(1)}x GPU speedup (100% bit-exact parity)`
    );
  });

  it('verifies Mode 2A & 2B at FULL 128-Bit+ PQ Security (N=4096, Q_90, ~140-bit PQ, CBD_20 sigma=3.162): DirtyGloat, 512-bit SRSZ, 4096-Lane K_7 & WebGPU BFV', async () => {
    const ok = await initWebGPU();
    assert.equal(ok, true, 'WebGPU failed to initialize');

    const N = HE128_RING_N; // 4096
    const sk128 = he128Keygen({ N });
    const tKey0 = performance.now();
    const rlk = he128GenerateRelinKey(sk128);
    const gskStep1 = he128GenerateGaloisKey(sk128, 5);
    const gskChiral = he128GenerateGaloisKey(sk128, 2 * N - 1);
    const keygenMs = performance.now() - tKey0;

    const gpuNtt = new GoldenRnsNttWebGPU(runtime.device);

    // 1. Mode 2A (128-bit PQ): DirtyGloat Depth-0 ADD / SUB / phi-SHIFT + exact 512-bit SRSZ BigInt ADD + Depth-1 & Depth-2 Poly-MUL!
    const x = 12.625, y = -4.25, z = 2.5;
    const ctX = he128DirtyEncrypt(sk128, x);
    const ctY = he128DirtyEncrypt(sk128, y);
    const ctZ = he128DirtyEncrypt(sk128, z);

    assert.ok(Math.abs(he128DirtyDecrypt(sk128, he128DirtyAdd(ctX, ctY)) - (x + y)) < 1e-4);
    assert.ok(Math.abs(he128DirtyDecrypt(sk128, he128DirtySub(ctX, ctY)) - (x - y)) < 1e-4);
    assert.ok(Math.abs(he128DirtyDecrypt(sk128, he128DirtyShiftPhi(ctX, 5)) - x * (HE128_PHI ** 5)) < 1e-3);
    assert.ok(Math.abs(he128DirtyDecrypt(sk128, he128DirtyShiftPhi(ctX, -4)) - x * (HE128_PHI ** -4)) < 1e-4);

    // Exact 512-bit Zeckendorf SRSZ integer addition at full 128-bit PQ security (ZERO carry ripple!)
    const bigA = (1n << 510n) + 987654321012345678901234567890123456789n;
    const bigB = (1n << 509n) - 123456789098765432109876543210987654321n;
    const ctBA = he128EncryptPoly(sk128, encodeSrszZeckendorfPoly(bigA, { N, tMod: HE128_DIRTY_T }), HE128_DIRTY_T);
    const ctBB = he128EncryptPoly(sk128, encodeSrszZeckendorfPoly(bigB, { N, tMod: HE128_DIRTY_T }), HE128_DIRTY_T);
    assert.equal(decodeSrszZeckendorfPoly(he128DecryptPoly(sk128, he128Add(ctBA, ctBB)), { tMod: HE128_DIRTY_T }), bigA + bigB);

    // Depth-1 + Depth-2 DirtyGloat Poly-MUL (x * y * z) AND 100% bit-exact GPU==CPU BFV multiply parity!
    const cpuProdXY = he128DirtyMul(ctX, ctY, rlk);
    const gpuProdRes = await gpuNtt.bfvMulBatchGPU([ctX], [ctY], rlk);
    const gpuProdXY = { ...gpuProdRes.results[0], bias: ctX.bias + ctY.bias, scaleQ: ctX.scaleQ * ctY.scaleQ };
    for (let l = 0; l < 3; l++) {
      assert.deepEqual(gpuProdXY.a[l], cpuProdXY.a[l], `128b PQ GPU==CPU BFV mul a[${l}] mismatch`);
      assert.deepEqual(gpuProdXY.b[l], cpuProdXY.b[l], `128b PQ GPU==CPU BFV mul b[${l}] mismatch`);
    }
    assert.ok(Math.abs(he128DirtyDecrypt(sk128, gpuProdXY) - (x * y)) < 1e-2);

    // Depth-2 DirtyGloat triple product: (x * y) * z at full 128-bit PQ security!
    const ctProdXYZ = he128DirtyMul(cpuProdXY, ctZ, rlk);
    assert.ok(Math.abs(he128DirtyDecrypt(sk128, ctProdXYZ) - (x * y * z)) < 1e-1);

    // 2. Mode 2B (128-bit PQ): 4,096-Lane SIMD Galois sigma_5 / Chiral sigma_8191 + 4,096-Lane K_7 Boolean Logic on WebGPU!
    const slots = Uint32Array.from({ length: N }, (_, i) => (i * 37 + 11) % HE128_SIMD_T);
    const ctSlots = he128SimdEncrypt(sk128, slots);
    const decRot = he128SimdDecrypt(sk128, he128ApplyGalois(ctSlots, gskStep1));
    const decSwap = he128SimdDecrypt(sk128, he128ApplyGalois(ctSlots, gskChiral));
    for (let j = 0; j < 2048; j++) {
      assert.equal(decRot[j], slots[(j + 1) % 2048]);
      assert.equal(decRot[2048 + j], slots[2048 + ((j + 1) % 2048)]);
      assert.equal(decSwap[j], slots[2048 + j]);
      assert.equal(decSwap[2048 + j], slots[j]);
    }

    // Tile ALL 16 K_7 x K_7 truth pairs across ALL 4,096 SIMD lanes!
    const k7A = new Uint32Array(N);
    const k7B = new Uint32Array(N);
    for (let i = 0; i < N; i++) {
      k7A[i] = K7_STATES[(i >>> 2) & 3];
      k7B[i] = K7_STATES[i & 3];
    }
    const ctK7A = he128EncryptK7Vector(sk128, k7A);
    const ctK7B = he128EncryptK7Vector(sk128, k7B);

    const gpuMulFn = async (a, b, r) => (await gpuNtt.bfvMulBatchGPU([a], [b], r)).results[0];

    const decNeg = he128DecryptK7Vector(sk128, he128BPhiNegK7(ctK7A));

    // Batched Depth-1 + Depth-2 GPU K_7 bPhiAnd across 4,096 lanes (batch 2 depth-1 muls + 3 depth-2 muls!)
    const tK7Gpu0 = performance.now();
    const d1 = await gpuNtt.bfvMulBatchGPU([ctK7A.ctHi, ctK7A.ctLo], [ctK7B.ctHi, ctK7B.ctLo], rlk);
    const p11 = d1.results[0], p00 = d1.results[1];
    const twoP11 = he128Add(p11, p11);
    const eEq = he128Add(he128Sub(he128SubFromConst(1, ctK7A.ctHi), ctK7B.ctHi), twoP11);
    const xLt = he128Sub(ctK7B.ctHi, p11);
    const yLt = he128Sub(ctK7A.ctHi, p11);
    const d2 = await gpuNtt.bfvMulBatchGPU([eEq, xLt, yLt], [p00, ctK7A.ctLo, ctK7B.ctLo], rlk);
    const zLo = he128Add(he128Add(d2.results[0], d2.results[1]), d2.results[2]);
    const k7GpuTotalMs = performance.now() - tK7Gpu0;
    const k7GpuNttOnlyMs = d1.gpuNttMs + d2.gpuNttMs;

    const ctK7And = { format: 'numerak-golden-he128-k7-v1', N, ctHi: p11, ctLo: zLo };
    const decAnd = he128DecryptK7Vector(sk128, ctK7And);
    const decOr = he128DecryptK7Vector(sk128, await he128BPhiOrK7(ctK7A, ctK7B, rlk, gpuMulFn));

    const tK3 = performance.now();
    const k3 = await he128ProjectK7ToKleene3(ctK7A, rlk, gpuMulFn);
    const k3Ms = performance.now() - tK3;
    const decConf = he128SimdDecrypt(sk128, k3.isConfirmed);
    const decRef = he128SimdDecrypt(sk128, k3.isRefuted);
    const decInc = he128SimdDecrypt(sk128, k3.isInconclusive);

    for (let i = 0; i < N; i++) {
      const a = k7A[i], b = k7B[i];
      assert.equal(decNeg[i], bPhiNeg(a, 13));
      assert.equal(decAnd[i], bPhiAnd(a, b), `128b PQ K_7 bPhiAnd mismatch lane ${i}`);
      assert.equal(decOr[i], bPhiOr(a, b), `128b PQ K_7 bPhiOr mismatch lane ${i}`);
      const refK3 = projectBPhiToKleene3(a, 13, 5, 8, 'strict');
      assert.equal(decConf[i], refK3 === KLEENE3_STATES.CONFIRMED ? 1 : 0);
      assert.equal(decRef[i], refK3 === KLEENE3_STATES.REFUTED ? 1 : 0);
      assert.equal(decInc[i], refK3 === KLEENE3_STATES.INCONCLUSIVE ? 1 : 0);
    }

    gpuNtt.destroy();

    console.log(
      `  [128-Bit+ PQ Mode 2 (N=4096, Q_90, ~140b PQ, 4,096 SIMD lanes)] Keygen(RLK+2 GSK)=${keygenMs.toFixed(0)}ms | ` +
        `4,096x K_7 bPhiAnd GPU-NTT=${k7GpuNttOnlyMs.toFixed(2)}ms (${(k7GpuNttOnlyMs * 1000 / N).toFixed(2)}us/gate GPU-NTT, ` +
        `total incl. JS CRT=${k7GpuTotalMs.toFixed(1)}ms = ${(k7GpuTotalMs * 1000 / N).toFixed(1)}us/gate) | ` +
        `4,096x Kleene-3=${k3Ms.toFixed(1)}ms (${(k3Ms * 1000 / N).toFixed(1)}us/gate)`
    );
  });
});
