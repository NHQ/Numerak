import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { initWebGPU, runtime } from '../runtime_init.js';
import {
  bPhiNeg,
  bPhiAnd,
  bPhiOr,
  bPhiImpKD,
  bPhiImpZeck11,
  projectBPhiToKleene3,
  KLEENE3_STATES
} from '../deep_learning/GoldenBooleanLogic.js';
import {
  GOLDEN_PHI_M2,
  HE_SIMD_T,
  HE_DIRTY_T_DEFAULT,
  he60Keygen,
  he60GenerateRelinKey,
  he60GenerateGaloisKey,
  he60EncryptPoly,
  he60DecryptPoly,
  he60Add,
  he60Sub,
  encodeSrszZeckendorfPoly,
  decodeSrszZeckendorfPoly,
  heDirtyEncrypt,
  heDirtyDecrypt,
  heDirtyAdd,
  heDirtySub,
  heDirtyShiftPhi,
  heDirtyShiftPhiLazy,
  heDirtyMaterialize,
  heDirtyMul,
  heSimdEncrypt,
  heSimdDecrypt,
  heSimdRotateRows,
  heSimdChiralSwap,
  heBoolNot,
  heBoolAnd,
  heBoolOr,
  heBoolXor,
  heZeckendorfCheck11,
  K7_STATES,
  heEncryptK7Vector,
  heDecryptK7Vector,
  heBPhiNegK7,
  heBPhiAndK7,
  heBPhiOrK7,
  heBPhiImpKdK7,
  heBPhiImpZeck11K7,
  heProjectK7ToKleene3,
  SYM_GPU_OP_ADD,
  SYM_GPU_OP_SUB,
  SYM_GPU_OP_SHIFT_PHI,
  GoldenSymbolicShiftWebGPU
} from './GoldenSymbolicShiftHE.js';

describe('GoldenSymbolicShiftHE (Mode 2): Symbolic-Shift DirtyGloat/SRSZ + 256-Lane B_phi/K_7 Boolean HE + WebGPU', () => {
  it('verifies Mode 2A: Depth-0 DirtyGloat ADD/SUB/phi-SHIFT, zero catastrophic absorption, exact 128-bit SRSZ BigInt ADD, and Depth-1 Poly-MUL', () => {
    const sk60 = he60Keygen({ N: 256 });
    const tRel0 = performance.now();
    const rlk = he60GenerateRelinKey(sk60);
    const relinKeyMs = performance.now() - tRel0;

    // 1. Depth-0 DirtyGloat ADD, SUB, and exact symbolic phi^m SHIFT (m = +3 and m = -2)
    const x = 14.375;
    const y = -6.125;
    const ctX = heDirtyEncrypt(sk60, x);
    const ctY = heDirtyEncrypt(sk60, y);

    const tAdd0 = performance.now();
    const ctSum = heDirtyAdd(ctX, ctY);
    const addMs = performance.now() - tAdd0;
    const ctDiff = heDirtySub(ctX, ctY);
    const ctShiftUp3 = heDirtyShiftPhi(ctX, 3);
    const ctShiftDown2 = heDirtyShiftPhi(ctX, -2);

    assert.ok(Math.abs(heDirtyDecrypt(sk60, ctSum) - (x + y)) < 1e-4);
    assert.ok(Math.abs(heDirtyDecrypt(sk60, ctDiff) - (x - y)) < 1e-4);
    assert.ok(Math.abs(heDirtyDecrypt(sk60, ctShiftUp3) - x * (GOLDEN_PHI_M2 ** 3)) < 1e-3);
    assert.ok(Math.abs(heDirtyDecrypt(sk60, ctShiftDown2) - x * (GOLDEN_PHI_M2 ** -2)) < 1e-4);

    // 1b. Optimization #4: O(1) Lazy phi-shift chain fuses 50 shifts into 1 exact materialized shift!
    let ctLazy = ctX;
    for (let k = 0; k < 50; k++) ctLazy = heDirtyShiftPhiLazy(ctLazy, 1);
    ctLazy = heDirtyShiftPhiLazy(ctLazy, -47); // net +3
    assert.equal(ctLazy.lazyShift, 3);
    const ctLazyMat = heDirtyMaterialize(ctLazy);
    assert.deepEqual(ctLazyMat.a1, ctShiftUp3.a1);
    assert.deepEqual(ctLazyMat.b1, ctShiftUp3.b1);
    assert.deepEqual(ctLazyMat.b2, ctShiftUp3.b2);
    assert.ok(Math.abs(heDirtyDecrypt(sk60, ctLazy) - x * (GOLDEN_PHI_M2 ** 3)) < 1e-3);

    // 2. Rounding-free DirtyGloat cancellation: (+big) + 5.25 + 3.75 - (+big) === 9.0 (zero catastrophic absorption!)
    const bigVal = 1.0e8;
    const ctBig = heDirtyEncrypt(sk60, bigVal);
    const ctA = heDirtyEncrypt(sk60, 5.25);
    const ctB = heDirtyEncrypt(sk60, 3.75);
    let ctAcc = heDirtyAdd(heDirtyAdd(ctBig, ctA), ctB);
    ctAcc = heDirtySub(ctAcc, ctBig);
    assert.ok(Math.abs(heDirtyDecrypt(sk60, ctAcc) - 9.0) < 1e-4);

    // 3. 500 consecutive Depth-0 encrypted additions (zero carries, zero relinearizations!)
    const ctUnit = heDirtyEncrypt(sk60, 1.25);
    let ct500 = ctUnit;
    for (let k = 1; k < 500; k++) ct500 = heDirtyAdd(ct500, ctUnit);
    assert.ok(Math.abs(heDirtyDecrypt(sk60, ct500) - 625.0) < 1e-2);

    // 4. Depth-1 exact BFV polynomial multiplication A(phi) * B(phi) (NO Blind Rotation!)
    const tMul0 = performance.now();
    const ctProd = heDirtyMul(ctX, ctY, rlk);
    const mulMs = performance.now() - tMul0;
    const decProd = heDirtyDecrypt(sk60, ctProd);
    assert.ok(
      Math.abs(decProd - x * y) < 1e-2,
      `DirtyGloat Poly-MUL mismatch: got ${decProd} vs exact ${x * y}`
    );

    // 5. Exact Astrolarge 128-bit Integer SRSZ Zeckendorf Depth-0 Addition & Subtraction (ZERO bit error!)
    const big1 = 123456789012345678901234567890123456n;
    const big2 = 98765432109876543210987654321098765n;
    const big3 = -45678901234567890123456789012345678n;
    const ctZ1 = he60EncryptPoly(sk60, encodeSrszZeckendorfPoly(big1), HE_DIRTY_T_DEFAULT);
    const ctZ2 = he60EncryptPoly(sk60, encodeSrszZeckendorfPoly(big2), HE_DIRTY_T_DEFAULT);
    const ctZ3 = he60EncryptPoly(sk60, encodeSrszZeckendorfPoly(big3), HE_DIRTY_T_DEFAULT);
    const ctZSum = he60Add(he60Add(ctZ1, ctZ2), ctZ3);
    const ctZSub = he60Sub(ctZ1, ctZ2);

    assert.equal(decodeSrszZeckendorfPoly(he60DecryptPoly(sk60, ctZSum)), big1 + big2 + big3);
    assert.equal(decodeSrszZeckendorfPoly(he60DecryptPoly(sk60, ctZSub)), big1 - big2);

    console.log(
      `  [Mode 2A Symbolic-Shift DirtyGloat/SRSZ] RelinKey=${relinKeyMs.toFixed(1)}ms | ` +
        `Depth-0 ADD=${(addMs * 1000).toFixed(1)}us | Depth-1 Poly-MUL=${mulMs.toFixed(2)}ms (exact 128-bit SRSZ BigInt ADD verified!)`
    );
  });

  it('verifies Mode 2B: 256-Lane SIMD Golden Boolean Logic (K_7={0,5,8,13}, Kleene-3, Galois sigma_5/sigma_511, & Zeckendorf 11-check) over F_7681', () => {
    const N = 256;
    const sk60 = he60Keygen({ N });
    const rlk = he60GenerateRelinKey(sk60);
    const gskStep1 = he60GenerateGaloisKey(sk60, 5);           // cyclic left shift by 1 across both 128-slot rows
    const gskChiral = he60GenerateGaloisKey(sk60, 2 * N - 1);  // exact Chiral <-> Phyral swap (Row 0 <-> Row 1)

    // 1. Exact sign-free Galois Row Rotation (sigma_5) & Chiral Swap (sigma_511) over F_7681
    const slots = Uint32Array.from({ length: N }, (_, i) => (i * 29 + 7) % HE_SIMD_T);
    const ctSlots = heSimdEncrypt(sk60, slots);
    const decRot = heSimdDecrypt(sk60, heSimdRotateRows(ctSlots, gskStep1));
    const decSwap = heSimdDecrypt(sk60, heSimdChiralSwap(ctSlots, gskChiral));

    for (let j = 0; j < 128; j++) {
      assert.equal(decRot[j], slots[(j + 1) % 128], `Row0 sigma_5 mismatch at j=${j}`);
      assert.equal(decRot[128 + j], slots[128 + ((j + 1) % 128)], `Row1 sigma_5 mismatch at j=${j}`);
      assert.equal(decSwap[j], slots[128 + j], `Chiral swap Row0 mismatch at j=${j}`);
      assert.equal(decSwap[128 + j], slots[j], `Chiral swap Row1 mismatch at j=${j}`);
    }

    // 2. Encrypted 256-lane Zeckendorf Bitwise Logic + Parallel Zeckendorf '11'-Adjacency Detector!
    //    Row 0 = valid non-adjacent Zeckendorf bitstring (no '11' anywhere)
    //    Row 1 = bitstring with deliberate '11' violations at rungs 10-11, 42-43, and 99-100
    const zBits = new Uint32Array(N);
    for (let j = 0; j < 126; j += 3) zBits[j] = 1; // strictly non-adjacent in Row 0
    zBits[128 + 10] = 1; zBits[128 + 11] = 1;
    zBits[128 + 42] = 1; zBits[128 + 43] = 1;
    zBits[128 + 99] = 1; zBits[128 + 100] = 1;
    zBits[128 + 70] = 1; // isolated valid 1

    const ctZBits = heSimdEncrypt(sk60, zBits);
    const tZ11 = performance.now();
    const ctViolations = heZeckendorfCheck11(ctZBits, gskStep1, rlk);
    const z11Ms = performance.now() - tZ11;
    const decViol = heSimdDecrypt(sk60, ctViolations);

    for (let j = 0; j < 128; j++) {
      assert.equal(decViol[j], 0, `Unexpected '11' flag in clean Row 0 at rung ${j}`);
      const expectedRow1 = (j === 10 || j === 42 || j === 99) ? 1 : 0;
      assert.equal(decViol[128 + j], expectedRow1, `Row 1 '11' detection mismatch at rung ${j}`);
    }

    // Also spot-check 256-lane binary NOT / AND / OR / XOR
    const bitsA = Uint32Array.from({ length: N }, (_, i) => (i % 2));
    const bitsB = Uint32Array.from({ length: N }, (_, i) => ((i >>> 1) % 2));
    const ctBA = heSimdEncrypt(sk60, bitsA);
    const ctBB = heSimdEncrypt(sk60, bitsB);
    const decNot = heSimdDecrypt(sk60, heBoolNot(ctBA));
    const decAnd = heSimdDecrypt(sk60, heBoolAnd(ctBA, ctBB, rlk));
    const decOr = heSimdDecrypt(sk60, heBoolOr(ctBA, ctBB, rlk));
    const decXor = heSimdDecrypt(sk60, heBoolXor(ctBA, ctBB, rlk));
    for (let i = 0; i < N; i++) {
      assert.equal(decNot[i], 1 - bitsA[i]);
      assert.equal(decAnd[i], bitsA[i] & bitsB[i]);
      assert.equal(decOr[i], bitsA[i] | bitsB[i]);
      assert.equal(decXor[i], bitsA[i] ^ bitsB[i]);
    }

    // 3. Exhaustive Verification of ALL 16 K_7 x K_7 Truth Table Entries tiled across 256 SIMD lanes
    //    directly against GoldenBooleanLogic.js canonical reference operators!
    const vecK7A = new Uint32Array(N);
    const vecK7B = new Uint32Array(N);
    for (let i = 0; i < N; i++) {
      vecK7A[i] = K7_STATES[(i >>> 2) & 3];
      vecK7B[i] = K7_STATES[i & 3];
    }
    const ctK7A = heEncryptK7Vector(sk60, vecK7A);
    const ctK7B = heEncryptK7Vector(sk60, vecK7B);

    const decNeg = heDecryptK7Vector(sk60, heBPhiNegK7(ctK7A));

    const tK7And0 = performance.now();
    const ctK7And = heBPhiAndK7(ctK7A, ctK7B, rlk);
    const k7AndMs = performance.now() - tK7And0;
    const decK7And = heDecryptK7Vector(sk60, ctK7And);
    const decK7Or = heDecryptK7Vector(sk60, heBPhiOrK7(ctK7A, ctK7B, rlk));
    const decK7ImpKd = heDecryptK7Vector(sk60, heBPhiImpKdK7(ctK7A, ctK7B, rlk));
    const decK7ImpZ11 = heDecryptK7Vector(sk60, heBPhiImpZeck11K7(ctK7A, ctK7B, rlk));

    const tK3 = performance.now();
    const k3 = heProjectK7ToKleene3(ctK7A, rlk);
    const k3Ms = performance.now() - tK3;
    const decConf = heSimdDecrypt(sk60, k3.isConfirmed);
    const decRef = heSimdDecrypt(sk60, k3.isRefuted);
    const decInc = heSimdDecrypt(sk60, k3.isInconclusive);

    for (let i = 0; i < N; i++) {
      const a = vecK7A[i], b = vecK7B[i];
      assert.equal(decNeg[i], bPhiNeg(a, 13));
      assert.equal(decK7And[i], bPhiAnd(a, b));
      assert.equal(decK7Or[i], bPhiOr(a, b));
      assert.equal(decK7ImpKd[i], bPhiImpKD(a, b, 13));
      assert.equal(decK7ImpZ11[i], bPhiImpZeck11(a, b, 13));

      const refK3 = projectBPhiToKleene3(a, 13, 5, 8, 'strict');
      assert.equal(decConf[i], refK3 === KLEENE3_STATES.CONFIRMED ? 1 : 0);
      assert.equal(decRef[i], refK3 === KLEENE3_STATES.REFUTED ? 1 : 0);
      assert.equal(decInc[i], refK3 === KLEENE3_STATES.INCONCLUSIVE ? 1 : 0);
    }

    console.log(
      `  [Mode 2B Encrypted 256-Lane B_phi / K_7 Logic (F_7681)] ` +
        `256x K_7 bPhiAnd=${k7AndMs.toFixed(2)}ms (${(k7AndMs * 1000 / N).toFixed(1)}us/gate) | ` +
        `256x Kleene-3=${k3Ms.toFixed(2)}ms (${(k3Ms * 1000 / N).toFixed(1)}us/gate) | ` +
        `256-rung Zeck '11' check=${z11Ms.toFixed(2)}ms`
    );
  });

  it('verifies Mode 2C: GoldenSymbolicShiftWebGPU multi-batch 64-op resident chain (ADD + SUB + phi-SHIFT) with 100% bit-exact GPU==CPU parity', async () => {
    const ok = await initWebGPU();
    assert.equal(ok, true, 'WebGPU failed to initialize');

    const N = 256;
    const B = 4096; // 4,096 concurrent encrypted 256-rung DirtyGloat polynomials = 1,048,576 RNS coeffs!
    const sk60 = he60Keygen({ N });

    // Create 16 unique DirtyGloat ciphertexts and tile across B = 4,096
    const baseValsA = Array.from({ length: 16 }, (_, t) => (t % 2 === 0 ? 1 : -1) * (1.25 + t * 0.75));
    const baseValsB = Array.from({ length: 16 }, (_, t) => (t % 3 === 0 ? -1 : 1) * (0.5 + t * 0.375));
    const baseCtA = baseValsA.map((v) => heDirtyEncrypt(sk60, v));
    const baseCtB = baseValsB.map((v) => heDirtyEncrypt(sk60, v));

    const batchA = Array.from({ length: B }, (_, b) => baseCtA[b & 15]);
    const batchB = Array.from({ length: B }, (_, b) => baseCtB[b & 15]);

    // 64-op GPU-resident symbolic chain:
    //   30x (ADD B, SUB B) + SHIFT_PHI(+2) + ADD B + SHIFT_PHI(-1) + ADD B
    //   Exact final value = ((A * phi^2) + B) * phi^-1 + B = A * phi + B * (1 + phi^-1) = A * phi + B * phi!
    const opsChain = [];
    for (let s = 0; s < 30; s++) {
      opsChain.push({ op: SYM_GPU_OP_ADD });
      opsChain.push({ op: SYM_GPU_OP_SUB });
    }
    opsChain.push({ op: SYM_GPU_OP_SHIFT_PHI, shift: 2 });
    opsChain.push({ op: SYM_GPU_OP_ADD });
    opsChain.push({ op: SYM_GPU_OP_SHIFT_PHI, shift: -1 });
    opsChain.push({ op: SYM_GPU_OP_ADD });

    const gpuSym = new GoldenSymbolicShiftWebGPU(runtime.device);
    // Warmup
    await gpuSym.evalChainResidentGPU(batchA.slice(0, 16), batchB.slice(0, 16), opsChain.slice(0, 4));

    const res = await gpuSym.evalChainResidentGPU(batchA, batchB, opsChain);
    assert.equal(res.batchSize, B);
    assert.equal(res.steps, 64);

    // Exact CPU ciphertext reference for the 16 unique items -> verify 100% BIT-EXACT parity across ALL 4,096 batches!
    const cpuRef16 = baseCtA.map((ct, idx) => {
      let acc = ct;
      for (const spec of opsChain) {
        if (spec.op === SYM_GPU_OP_ADD) acc = heDirtyAdd(acc, baseCtB[idx]);
        else if (spec.op === SYM_GPU_OP_SUB) acc = heDirtySub(acc, baseCtB[idx]);
        else acc = heDirtyShiftPhi(acc, spec.shift);
      }
      return acc;
    });

    for (let b = 0; b < B; b++) {
      const ref = cpuRef16[b & 15];
      assert.deepEqual(res.results[b].a1, ref.a1, `a1 mismatch at batch ${b}`);
      assert.deepEqual(res.results[b].a2, ref.a2, `a2 mismatch at batch ${b}`);
      assert.deepEqual(res.results[b].b1, ref.b1, `b1 mismatch at batch ${b}`);
      assert.deepEqual(res.results[b].b2, ref.b2, `b2 mismatch at batch ${b}`);
    }

    // Verify exact decrypted Golden algebra: ((A * phi^2) + B) * phi^-1 + B === (A + B) * phi!
    for (let t = 0; t < 16; t++) {
      const dec = heDirtyDecrypt(sk60, res.results[t]);
      const expected = (baseValsA[t] + baseValsB[t]) * GOLDEN_PHI_M2;
      assert.ok(
        Math.abs(dec - expected) < 1e-3,
        `Decrypted symbolic shift identity mismatch at t=${t}: got ${dec} vs exact ${expected}`
      );
    }

    console.log(
      `  [Mode 2C WebGPU 60-Bit RNS Symbolic-Shift 64-Op Chain (B=${B} polynomials = ${res.totalPolyOps.toLocaleString()} poly ops)] ` +
        `${res.mPolyOpsPerSec.toFixed(2)}M encrypted poly ops/s (${res.gCoeffOpsPerSec.toFixed(2)}G coeff ops/s, ` +
        `${res.gpuComputeMs.toFixed(2)}ms compute, ${res.bandwidthGBs.toFixed(1)} GB/s, 100% bit-exact parity)`
    );
  });
});
