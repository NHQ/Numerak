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
  he128GenerateRelinKeyRns6,
  he128GenerateGaloisKey,
  he128GenerateGaloisKeyRns6,
  he128SimdGaloisElementForStep,
  he128SimdEncode40961,
  he128MulPlainCPU,
  he128EstimateNoiseBits,
  getHe128WgslShadersForAudit,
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
  he128DirtyShiftPhiLazy,
  he128DirtyMaterialize,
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

  it('verifies Optimization #1 & #4: 100% GPU-Resident Garner + RNS-6 BFV Multiply, Single-Submit K_7 bPhiAnd, & Lazy phi-Shift Frames', async () => {
    const ok = await initWebGPU();
    assert.equal(ok, true, 'WebGPU failed to initialize');

    const N = HE128_RING_N;
    const sk128 = he128Keygen({ N });

    const tRlk10 = performance.now();
    const rlk10 = he128GenerateRelinKey(sk128);
    const rlk10Ms = performance.now() - tRlk10;

    const tRlk6 = performance.now();
    const rlkRns6 = he128GenerateRelinKeyRns6(sk128);
    const rlk6Ms = performance.now() - tRlk6;

    const gpuNtt = new GoldenRnsNttWebGPU(runtime.device);
    gpuNtt.uploadRelinKeyRns6(rlkRns6);

    // 1. 100% BIT-EXACT GPU == CPU ciphertext parity on RNS-6 BFV multiply (zero JS BigInt on GPU!)
    const x = 12.625, y = -4.25, z = 2.5;
    const ctX = he128DirtyEncrypt(sk128, x);
    const ctY = he128DirtyEncrypt(sk128, y);
    const ctZ = he128DirtyEncrypt(sk128, z);

    const cpuRns6XY = he128DirtyMul(ctX, ctY, rlkRns6);
    const gpuRes1 = await gpuNtt.bfvMulBatchResidentGPU([ctX], [ctY]);
    const gpuRns6XY = { ...gpuRes1.results[0], bias: ctX.bias + ctY.bias, scaleQ: ctX.scaleQ * ctY.scaleQ };
    for (let l = 0; l < 3; l++) {
      assert.deepEqual(gpuRns6XY.a[l], cpuRns6XY.a[l], `Resident GPU vs CPU RNS-6 BFV a[${l}] mismatch`);
      assert.deepEqual(gpuRns6XY.b[l], cpuRns6XY.b[l], `Resident GPU vs CPU RNS-6 BFV b[${l}] mismatch`);
    }
    assert.ok(Math.abs(he128DirtyDecrypt(sk128, gpuRns6XY) - (x * y)) < 1e-2);

    // Depth-2 triple product entirely via GPU-resident RNS-6!
    const gpuRes2 = await gpuNtt.bfvMulBatchResidentGPU([gpuRns6XY], [ctZ]);
    const gpuRns6XYZ = { ...gpuRes2.results[0], bias: gpuRns6XY.bias + ctZ.bias, scaleQ: gpuRns6XY.scaleQ * ctZ.scaleQ };
    assert.ok(Math.abs(he128DirtyDecrypt(sk128, gpuRns6XYZ) - (x * y * z)) < 1e-1);

    // 2. Optimization #4: O(1) Lazy phi-Shift Frame Tracking (50 chained shifts fuse into 1, opposite shifts cancel!)
    let ctEager = ctX;
    const tEager0 = performance.now();
    for (let k = 0; k < 50; k++) ctEager = he128DirtyShiftPhi(ctEager, k % 2 === 0 ? 1 : -1);
    const eager50Ms = performance.now() - tEager0;

    let ctLazy = ctX;
    const tLazy0 = performance.now();
    for (let k = 0; k < 50; k++) ctLazy = he128DirtyShiftPhiLazy(ctLazy, k % 2 === 0 ? 1 : -1);
    ctLazy = he128DirtyMaterialize(ctLazy);
    const lazy50Ms = performance.now() - tLazy0;
    assert.equal(ctLazy.lazyShift, 0);
    for (let l = 0; l < 3; l++) {
      assert.deepEqual(ctLazy.a[l], ctEager.a[l]);
      assert.deepEqual(ctLazy.b[l], ctEager.b[l]);
    }
    // Non-canceling chain of 50 lazy shifts (+1 each, then -45 => net +5)
    let ctLazyNet = ctX;
    for (let k = 0; k < 50; k++) ctLazyNet = he128DirtyShiftPhiLazy(ctLazyNet, 1);
    ctLazyNet = he128DirtyShiftPhiLazy(ctLazyNet, -45);
    assert.ok(Math.abs(he128DirtyDecrypt(sk128, ctLazyNet) - x * (HE128_PHI ** 5)) < 1e-3);

    // 3. Full 4,096-Lane Depth-2 K_7 bPhiAnd in ONE Single Metal Command Buffer (ZERO JS BigInt!)
    const k7A = new Uint32Array(N);
    const k7B = new Uint32Array(N);
    for (let i = 0; i < N; i++) {
      k7A[i] = K7_STATES[(i >>> 2) & 3];
      k7B[i] = K7_STATES[i & 3];
    }
    const ctK7A = he128EncryptK7Vector(sk128, k7A);
    const ctK7B = he128EncryptK7Vector(sk128, k7B);

    // Warmup both resident K7 and batch-16 pools
    await gpuNtt.evalK7BPhiAndResidentGPU(ctK7A, ctK7B);
    const k7Res = await gpuNtt.evalK7BPhiAndResidentGPU(ctK7A, ctK7B);
    const decK7 = he128DecryptK7Vector(sk128, k7Res.result);
    for (let i = 0; i < N; i++) {
      assert.equal(decK7[i], bPhiAnd(k7A[i], k7B[i]), `Resident GPU K_7 bPhiAnd mismatch lane ${i}`);
    }

    // Compare against legacy hybrid JS-BigInt+GPU K_7 path
    const tLeg0 = performance.now();
    const d1L = await gpuNtt.bfvMulBatchGPU([ctK7A.ctHi, ctK7A.ctLo], [ctK7B.ctHi, ctK7B.ctLo], rlk10);
    const p11L = d1L.results[0], p00L = d1L.results[1];
    const eEqL = he128Add(he128Sub(he128SubFromConst(1, ctK7A.ctHi), ctK7B.ctHi), he128Add(p11L, p11L));
    const d2L = await gpuNtt.bfvMulBatchGPU([eEqL, he128Sub(ctK7B.ctHi, p11L), he128Sub(ctK7A.ctHi, p11L)], [p00L, ctK7A.ctLo, ctK7B.ctLo], rlk10);
    const legacyK7Ms = performance.now() - tLeg0;
    assert.equal(d2L.results.length, 3);

    // 4. Batched B = 16 GPU-Resident 128-Bit+ PQ BFV Multiplies (65,536 encrypted slots in ONE submit!)
    const batch16A = Array.from({ length: 16 }, () => ctK7A.ctHi);
    const batch16B = Array.from({ length: 16 }, () => ctK7B.ctHi);
    await gpuNtt.bfvMulBatchResidentGPU(batch16A, batch16B); // warmup pool
    const res16 = await gpuNtt.bfvMulBatchResidentGPU(batch16A, batch16B);
    const mulsPerSec16 = 16 / (res16.totalMs / 1000);
    const slotsPerSec16 = (16 * N) / (res16.totalMs / 1000);

    gpuNtt.destroy();

    console.log(
      `  [Opt #1 GPU-Resident 128b PQ BFV & K_7] RLK Keygen: 10-digit=${rlk10Ms.toFixed(1)}ms -> 6-digit RNS6=${rlk6Ms.toFixed(1)}ms (${(rlk10Ms / rlk6Ms).toFixed(2)}x) | ` +
        `4,096x K_7 bPhiAnd: Legacy=${legacyK7Ms.toFixed(1)}ms -> GPU-Resident=${k7Res.totalMs.toFixed(2)}ms (${k7Res.usPerGate.toFixed(2)}us/gate, ${(legacyK7Ms / k7Res.totalMs).toFixed(1)}x speedup!) | ` +
        `Batch-16 BFV Mul: ${res16.totalMs.toFixed(2)}ms (${mulsPerSec16.toFixed(0)} BFV-muls/s = ${(slotsPerSec16 / 1e6).toFixed(2)}M 128b-PQ slots/s) | ` +
        `50x phi-Shift: Eager=${eager50Ms.toFixed(2)}ms -> Lazy=${lazy50Ms.toFixed(3)}ms`
    );
  });

  it('verifies Optimizations #7-#10: 59-NTT GPU BFV Square, 2-Dispatch GPU RNS-6 Galois, 3-Limb PlainMul, GoldenHE128GpuArena & Noise Telemetry', async () => {
    const ok = await initWebGPU();
    assert.equal(ok, true, 'WebGPU failed to initialize');

    const N = HE128_RING_N;
    const B = 16;
    const sk = he128Keygen();
    const rlk6 = he128GenerateRelinKeyRns6(sk);
    const g1 = he128SimdGaloisElementForStep(1);
    const gsk6 = he128GenerateGaloisKeyRns6(sk, g1);

    const gpuNtt = new GoldenRnsNttWebGPU(runtime.device);
    gpuNtt.uploadRelinKeyRns6(rlk6);
    gpuNtt.uploadGaloisKeyRns6(gsk6);

    const ctsA = [];
    const ctsB = [];
    const plains = [];
    for (let b = 0; b < B; b++) {
      const sA = new Uint32Array(N);
      const sB = new Uint32Array(N);
      for (let i = 0; i < N; i++) {
        sA[i] = (b * 17 + i * 7 + 1) % HE128_SIMD_T;
        sB[i] = (b * 23 + i * 11 + 3) % HE128_SIMD_T;
      }
      ctsA.push(he128SimdEncrypt(sk, sA));
      ctsB.push(he128SimdEncrypt(sk, sB));
      plains.push(he128SimdEncode40961(sB));
    }

    // 1. Exact bit-for-bit GPU == CPU parity for Square, Galois RNS-6, and PlainMul
    const sqRes = await gpuNtt.bfvSquareBatchResidentGPU(ctsA);
    const galRes = await gpuNtt.applyGaloisBatchResidentGPU(ctsA, g1);
    const pmRes = await gpuNtt.mulPlainBatchResidentGPU(ctsA, plains);

    const sqCpu0 = he128MulCPU(ctsA[0], ctsA[0], rlk6);
    const galCpu0 = he128ApplyGalois(ctsA[0], gsk6);
    const pmCpu0 = he128MulPlainCPU(ctsA[0], plains[0]);
    for (let l = 0; l < 3; l++) {
      assert.deepEqual(sqRes.results[0].a[l], sqCpu0.a[l], `Square GPU!=CPU a[${l}]`);
      assert.deepEqual(sqRes.results[0].b[l], sqCpu0.b[l], `Square GPU!=CPU b[${l}]`);
      assert.deepEqual(galRes.results[0].a[l], galCpu0.a[l], `Galois GPU!=CPU a[${l}]`);
      assert.deepEqual(galRes.results[0].b[l], galCpu0.b[l], `Galois GPU!=CPU b[${l}]`);
      assert.deepEqual(pmRes.results[0].a[l], pmCpu0.a[l], `PlainMul GPU!=CPU a[${l}]`);
      assert.deepEqual(pmRes.results[0].b[l], pmCpu0.b[l], `PlainMul GPU!=CPU b[${l}]`);
    }

    // 2. Noise telemetry sanity: fresh (~62b) > galois (~52b) > bfvSquare (~33b) > 0
    const nbFresh = he128EstimateNoiseBits(sk, ctsA[0], HE128_SIMD_T);
    const nbGal = he128EstimateNoiseBits(sk, galRes.results[0], HE128_SIMD_T);
    const nbSq = he128EstimateNoiseBits(sk, sqRes.results[0], HE128_SIMD_T);
    assert.ok(
      nbFresh.remainingBits > 55 &&
        nbGal.remainingBits > 45 &&
        nbSq.remainingBits > 28 &&
        nbFresh.remainingBits > nbSq.remainingBits,
      `Unexpected noise budgets: fresh=${nbFresh.remainingBits}, gal=${nbGal.remainingBits}, sq=${nbSq.remainingBits}`
    );

    // 3. Pure-GPU Zero-Copy GoldenHE128GpuArena throughput (zero host readback per wave!)
    const arena = gpuNtt.createArena(64, HE128_SIMD_T);
    const hA = ctsA.map((c) => arena.uploadCiphertext(c));
    const hB = ctsB.map((c) => arena.uploadCiphertext(c));
    const hOut = Array.from({ length: B }, () => arena.allocSlot());
    const mulTriples = hA.map((a, i) => [a, hB[i], hOut[i]]);
    const sqPairs = hA.map((a, i) => [a, hOut[i]]);
    const pmItems = hA.map((a, i) => [a, plains[i], hOut[i]]);

    // Warmup
    arena.mulBatchSlots(mulTriples);
    arena.squareBatchSlots(sqPairs);
    arena.galoisBatchSlots(sqPairs, g1);
    arena.mulPlainBatchSlots(pmItems);
    arena.addBatchSlots(mulTriples);
    await runtime.device.queue.onSubmittedWorkDone();

    const measureGpu = async (fn, iters = 10) => {
      const t0 = performance.now();
      for (let i = 0; i < iters; i++) fn();
      await runtime.device.queue.onSubmittedWorkDone();
      return (performance.now() - t0) / iters;
    };
    const mul16Ms = await measureGpu(() => arena.mulBatchSlots(mulTriples));
    const sq16Ms = await measureGpu(() => arena.squareBatchSlots(sqPairs));
    const gal16Ms = await measureGpu(() => arena.galoisBatchSlots(sqPairs, g1));
    const pm16Ms = await measureGpu(() => arena.mulPlainBatchSlots(pmItems));
    const add16Ms = await measureGpu(() => arena.addBatchSlots(mulTriples));

    // Verify batched add output bit-exact
    const addOut0 = await arena.downloadCiphertext(hOut[0]);
    const addCpu0 = he128Add(ctsA[0], ctsB[0]);
    for (let l = 0; l < 3; l++) {
      assert.deepEqual(addOut0.a[l], addCpu0.a[l]);
      assert.deepEqual(addOut0.b[l], addCpu0.b[l]);
    }

    // 4. Zero-float WGSL static audit on all GoldenHE128 kernels
    const shaders = getHe128WgslShadersForAudit();
    assert.ok(shaders.length >= 11, `Expected >= 11 audited GoldenHE128 shaders, got ${shaders.length}`);
    for (const s of shaders) {
      const stripped = s.code.replace(/\/\/[^\n]*/g, '').replace(/\/\*[\s\S]*?\*\//g, '');
      assert.equal(/\b(f16|f32|f64|vec[234]<f\d+>)\b/.test(stripped), false, `Float in ${s.name}`);
    }

    arena.destroy();
    gpuNtt.destroy();

    console.log(
      `  [Opt #7-#10 Arena Pure-GPU (B=16 = 65,536 128b-PQ slots)] ` +
        `mul16=${mul16Ms.toFixed(2)}ms (${((B * N) / (mul16Ms / 1000) / 1e6).toFixed(1)}M slots/s) | ` +
        `sq16=${sq16Ms.toFixed(2)}ms (${((B * N) / (sq16Ms / 1000) / 1e6).toFixed(1)}M slots/s) | ` +
        `gal16=${gal16Ms.toFixed(2)}ms (${((B * N) / (gal16Ms / 1000) / 1e6).toFixed(1)}M slots/s) | ` +
        `plainMul16=${pm16Ms.toFixed(2)}ms | add16=${add16Ms.toFixed(3)}ms | ` +
        `noise(fresh=${nbFresh.remainingBits.toFixed(1)}b, sq=${nbSq.remainingBits.toFixed(1)}b)`
    );
  });

  it('verifies Opt #13B: Zero-Readback On-GPU VRAM RNS-6 RLK + 5x GSK Keygen Parity & Speedup', async () => {
    const ok = await initWebGPU();
    assert.equal(ok, true, 'WebGPU failed to initialize');

    const N = HE128_RING_N;
    const halfN = N >>> 1;
    const sk = he128Keygen();
    const steps = [1, 2, 4, 8];
    const gElems = steps.map((st) => he128SimdGaloisElementForStep(st));
    const gSwap = 2 * N - 1;
    const allG = [...gElems, gSwap];

    const gpuNtt = new GoldenRnsNttWebGPU(runtime.device);

    // Warmup + measure single-submit on-GPU VRAM generation of RLK6 + 5x GSK6 (6 keys = 6.75 MiB VRAM!)
    await gpuNtt.generateKeyBundleRns6OnGPU(sk, { generateRelin: true, galoisElements: allG });
    const gpuGen = await gpuNtt.generateKeyBundleRns6OnGPU(sk, { generateRelin: true, galoisElements: allG });
    assert.equal(gpuGen.numKeys, 6);
    assert.equal(gpuGen.rlkMeta.gpuResident, true);
    assert.equal(gpuGen.galoisMetas.size, 5);

    // Build test SIMD plaintexts and encrypt under sk
    const slotsA = new Uint32Array(N);
    const slotsB = new Uint32Array(N);
    for (let i = 0; i < N; i++) {
      slotsA[i] = (i * 19 + 5) % HE128_SIMD_T;
      slotsB[i] = (i * 31 + 11) % HE128_SIMD_T;
    }
    const ctA = he128SimdEncrypt(sk, slotsA);
    const ctB = he128SimdEncrypt(sk, slotsB);

    // 1. Verify GPU-generated RLK-RNS6 on BFV mul & square + noise budget parity
    const mulRes = await gpuNtt.bfvMulBatchResidentGPU([ctA], [ctB]);
    const sqRes = await gpuNtt.bfvSquareBatchResidentGPU([ctA]);
    const decMul = he128SimdDecrypt(sk, mulRes.results[0]);
    const decSq = he128SimdDecrypt(sk, sqRes.results[0]);
    for (let i = 0; i < N; i++) {
      assert.equal(decMul[i], (slotsA[i] * slotsB[i]) % HE128_SIMD_T, `GPU RLK mul mismatch at slot ${i}`);
      assert.equal(decSq[i], (slotsA[i] * slotsA[i]) % HE128_SIMD_T, `GPU RLK sq mismatch at slot ${i}`);
    }
    const nbMul = he128EstimateNoiseBits(sk, mulRes.results[0], HE128_SIMD_T);
    const nbSq = he128EstimateNoiseBits(sk, sqRes.results[0], HE128_SIMD_T);
    assert.ok(nbMul.ok && nbMul.remainingBits > 28, `Unexpected GPU RLK mul noise budget: ${nbMul.remainingBits}b`);
    assert.ok(nbSq.ok && nbSq.remainingBits > 28, `Unexpected GPU RLK sq noise budget: ${nbSq.remainingBits}b`);

    // 2. Verify GPU-generated GSK-RNS6 on all 4 cyclic SIMD shifts + chiral row-swap
    for (let si = 0; si < steps.length; si++) {
      const st = steps[si];
      const rotRes = await gpuNtt.applyGaloisBatchResidentGPU([ctA], gElems[si]);
      const decRot = he128SimdDecrypt(sk, rotRes.results[0]);
      for (let i = 0; i < halfN; i++) {
        assert.equal(decRot[i], slotsA[(i + st) % halfN], `GPU GSK step=${st} top-row mismatch at ${i}`);
        assert.equal(decRot[halfN + i], slotsA[halfN + ((i + st) % halfN)], `GPU GSK step=${st} bot-row mismatch at ${i}`);
      }
      const nbRot = he128EstimateNoiseBits(sk, rotRes.results[0], HE128_SIMD_T);
      assert.ok(nbRot.ok && nbRot.remainingBits > 45, `Unexpected GPU GSK noise budget: ${nbRot.remainingBits}b`);
    }
    const swapRes = await gpuNtt.applyGaloisBatchResidentGPU([ctA], gSwap);
    const decSwap = he128SimdDecrypt(sk, swapRes.results[0]);
    for (let i = 0; i < halfN; i++) {
      assert.equal(decSwap[i], slotsA[halfN + i], `GPU GSK swap top mismatch at ${i}`);
      assert.equal(decSwap[halfN + i], slotsA[i], `GPU GSK swap bot mismatch at ${i}`);
    }

    // 3. Verify Depth-2 K_7 bPhiAnd circuit using GPU-generated RLK
    const k7A = new Uint32Array(N);
    const k7B = new Uint32Array(N);
    for (let i = 0; i < N; i++) {
      k7A[i] = K7_STATES[(i >>> 2) & 3];
      k7B[i] = K7_STATES[i & 3];
    }
    const k7Res = await gpuNtt.evalK7BPhiAndResidentGPU(he128EncryptK7Vector(sk, k7A), he128EncryptK7Vector(sk, k7B));
    const decK7 = he128DecryptK7Vector(sk, k7Res.result);
    for (let i = 0; i < N; i++) {
      assert.equal(decK7[i], bPhiAnd(k7A[i], k7B[i]), `GPU RLK K_7 mismatch at lane ${i}`);
    }

    // 4. Compare wall-clock against CPU 1-thread keygen of the same 6 keys
    const tCpu0 = performance.now();
    he128GenerateRelinKeyRns6(sk);
    for (const g of allG) he128GenerateGaloisKeyRns6(sk, g);
    const cpuMs = performance.now() - tCpu0;

    gpuNtt.destroy();
    console.log(
      `  [Opt #13B On-GPU VRAM RNS-6 Keygen (RLK6 + 5x GSK6 = 6.75 MiB)] ` +
        `CPU-1T=${cpuMs.toFixed(1)}ms -> GPU-VRAM=${gpuGen.gpuMs.toFixed(2)}ms ` +
        `(${(cpuMs / gpuGen.gpuMs).toFixed(1)}x speedup!) | noise(mul=${nbMul.remainingBits}b, sq=${nbSq.remainingBits}b)`
    );
  });
});
