import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import { initWebGPU, runtime } from '../runtime_init.js';
import {
  bPhiAnd,
  projectBPhiToKleene3,
  KLEENE3_STATES
} from '../deep_learning/GoldenBooleanLogic.js';
import { K7_STATES } from './GoldenSymbolicShiftHE.js';
import {
  HE128_RING_N,
  HE128_SIMD_T,
  HE128_PHI,
  he128DirtyEncrypt,
  he128DirtyDecrypt,
  he128EncryptK7Vector,
  he128DecryptK7Vector,
  getHe128WgslShadersForAudit
} from './GoldenHE128.js';
import {
  GOLDEN_PHI,
  GOLDEN_PBS_LUTS,
  lweDecryptLog,
  getHeHomomorphicWgslShadersForAudit
} from './GoldenHomomorphicArithmetic.js';
import {
  FHE_KLEENE3,
  GoldenFHECircuitBuilder,
  GoldenFHEPipeline,
  serializeHe128Ciphertext,
  deserializeHe128Ciphertext,
  verifyFheExecutionReceipt
} from './GoldenFHEPipeline.js';

describe('GoldenFHEPipeline: End-to-End Pure-Golden FHE Compiler, Multi-Lane GPU Pipeline & Lucas-L313 Receipts', () => {
  it('verifies 5-pass optimizing FHE compiler (depth balancing, mul->square, rotation fusion, chiral cancel, CSE/DCE, Kleene-3)', () => {
    const b = new GoldenFHECircuitBuilder('compiler_opt_probe');
    const a = b.input('a');
    const x = b.input('x');
    const c = b.input('c');
    const d = b.input('d');

    // 1. Left-skewed depth-3 mul chain: (((a * x) * c) * d) -> MUST balance to depth 2!
    const skewed = b.mul(b.mul(b.mul(a, x), c), d);

    // 2. Self-multiply -> MUST strength-reduce to square!
    const sq1 = b.mul(x, x);
    // 3. Duplicate subexpression -> MUST eliminate via CSE!
    const sq2 = b.mul(x, x);

    // 4. Consecutive rotations -> MUST fuse (3 + 5 = 8)!
    const rFused = b.rotate(b.rotate(a, 3), 5);
    // 5. Double chiral swap -> MUST cancel to identity!
    const cCancel = b.chiralSwap(b.chiralSwap(x));
    // 6. Double negation -> MUST cancel!
    const nCancel = b.neg(b.neg(c));
    // 7. Dead unused branch -> MUST be pruned by DCE!
    b.mul(b.add(a, c), d);

    const out = b.add(b.add(skewed, b.add(sq1, sq2)), b.add(rFused, b.add(cCancel, nCancel)));
    b.output('y', out);

    const plan = b.compile();
    assert.equal(plan.maxMulDepth, 2, `Expected balanced mul depth 2, got ${plan.maxMulDepth}`);
    assert.equal(plan.compilerStats.mulTreesBalanced, 1, 'Expected 1 balanced mul tree');
    assert.ok(plan.compilerStats.squaresStrengthReduced >= 1, 'Expected mul(x,x) -> square(x)');
    assert.equal(plan.compilerStats.rotationsFused, 1, 'Expected rotate(3)+rotate(5) fusion');
    assert.equal(plan.compilerStats.chiralPairsCancelled, 1, 'Expected C^2 = I cancellation');
    assert.ok(plan.compilerStats.cseEliminated >= 1, 'Expected CSE elimination of duplicate x^2');
    assert.ok(plan.compilerStats.dceEliminated >= 1, 'Expected DCE pruning of unused mul');
    assert.equal(plan.requiredGaloisElements.length, 1, 'Fused rotate(8) needs ONLY 1 power-of-2 key (step 8)');
    assert.equal(plan.kleeneStatus, FHE_KLEENE3.SAFE);

    // Verify Kleene-3 pre-flight detects depth-5 Q_90 noise overflow!
    const ov = new GoldenFHECircuitBuilder('overflow_probe');
    let cur = ov.input('z');
    for (let i = 0; i < 5; i++) cur = ov.square(cur);
    ov.output('z32', cur);
    const ovPlan = ov.compile();
    assert.equal(ovPlan.maxMulDepth, 5);
    assert.equal(ovPlan.kleeneStatus, FHE_KLEENE3.OVERFLOW);
  });

  it('executes compiled 128-bit+ PQ SIMD circuits 100% GPU-resident: poly eval, dot product, encrypted W*x+b neural layer, K_7 B_phi & Zeckendorf', async () => {
    const ok = await initWebGPU();
    assert.equal(ok, true, 'WebGPU failed to initialize');

    const pipeline = new GoldenFHEPipeline(runtime.device);
    try {
      const setupStats = await pipeline.setup({
        enableSimd128: true,
        enablePbsGloat: false,
        rotationSteps: [1, 2, 4, 8],
        includeChiralSwap: true
      });

      // --- Workload A: Encrypted Polynomial P(x) = 3x^2 + 5x + 7 + 16-lane Dot Product ---
      const bPoly = new GoldenFHECircuitBuilder('poly_and_dot_128');
      const xRef = bPoly.input('x');
      const yRef = bPoly.input('y');
      const pOut = bPoly.evalPoly(xRef, [7, 5, 3]);
      const dotOut = bPoly.dotProduct(xRef, yRef, 16);
      bPoly.output('poly', pOut).output('dot16', dotOut);
      const polyPlan = bPoly.compile();
      assert.equal(polyPlan.kleeneStatus, FHE_KLEENE3.SAFE);

      const xSlots = new Uint32Array(HE128_RING_N);
      const ySlots = new Uint32Array(HE128_RING_N);
      for (let i = 0; i < HE128_RING_N; i++) {
        xSlots[i] = (i * 19 + 3) % 100;
        ySlots[i] = (i * 11 + 5) % 100;
      }
      const encIn = pipeline.encryptSimdInputs({ x: xSlots, y: ySlots });

      // Warmup + timed run
      await pipeline.executeCompiledSimd128(polyPlan, encIn, { emitReceipt: false });
      const polyRes = await pipeline.executeCompiledSimd128(polyPlan, encIn, { emitReceipt: true });
      const decPoly = pipeline.decryptSimdOutputs(polyRes.outputs);
      const budgets = pipeline.inspectNoiseBudgets(polyRes.outputs);

      for (let i = 0; i < HE128_RING_N; i++) {
        const expP = (3 * xSlots[i] * xSlots[i] + 5 * xSlots[i] + 7) % HE128_SIMD_T;
        assert.equal(decPoly.poly[i], expP, `Poly mismatch at slot ${i}`);
      }
      // Verify 16-lane dot product at every block start j = 16*k across both 2048-slot rows!
      for (let row = 0; row < 2; row++) {
        for (let blk = 0; blk < 2048; blk += 16) {
          let sum = 0;
          for (let k = 0; k < 16; k++) {
            sum = (sum + xSlots[row * 2048 + blk + k] * ySlots[row * 2048 + blk + k]) % HE128_SIMD_T;
          }
          assert.equal(decPoly.dot16[row * 2048 + blk], sum, `Dot16 mismatch at row=${row} blk=${blk}`);
        }
      }
      assert.ok(budgets.poly.remainingBits > 30, `Expected >30b noise margin on poly, got ${budgets.poly.remainingBits}`);
      assert.ok(budgets.dot16.remainingBits > 20, `Expected >20b noise margin on dot16, got ${budgets.dot16.remainingBits}`);

      // --- Workload B: Encrypted 16x16 Neural Inference Layer (W*x + b then square activation) ---
      // Processes 256 independent 16-dim feature vectors simultaneously (4,096 encrypted 128-bit+ PQ slots!)
      const d = 16;
      const W = Array.from({ length: d }, (_, r) =>
        Array.from({ length: d }, (_, c) => ((r * 3 + c * 5 + 1) % 7) - 3)
      );
      const bias = Array.from({ length: d }, (_, r) => (r * 2 + 1) % 11);

      const bNn = new GoldenFHECircuitBuilder('encrypted_nn_layer_16x16');
      const feat = bNn.input('feat');
      const lin = bNn.linearLayer(feat, W, bias, 'fc1');
      const act = bNn.square(lin);
      bNn.output('act', act);
      const nnPlan = bNn.compile();

      const featSlots = new Uint32Array(HE128_RING_N);
      for (let i = 0; i < HE128_RING_N; i++) featSlots[i] = (i * 7 + 1) % 13;
      const encFeat = pipeline.encryptSimdInputs({ feat: featSlots });
      const nnRes = await pipeline.executeCompiledSimd128(nnPlan, encFeat, { emitReceipt: true });
      const decNn = pipeline.decryptSimdOutputs(nnRes.outputs);

      for (let row = 0; row < 2; row++) {
        for (let blk = 0; blk < 2048; blk += d) {
          for (let r = 0; r < d; r++) {
            let acc = bias[r];
            for (let c = 0; c < d; c++) {
              acc += W[r][c] * featSlots[row * 2048 + blk + c];
            }
            const linMod = ((acc % HE128_SIMD_T) + HE128_SIMD_T) % HE128_SIMD_T;
            const expAct = (linMod * linMod) % HE128_SIMD_T;
            assert.equal(decNn.act[row * 2048 + blk + r], expAct, `NN mismatch at row=${row} blk=${blk} r=${r}`);
          }
        }
      }

      // --- Workload C: Compiled 4,096-Lane B_phi K_7 AND + Kleene-3 Projection + Zeckendorf '11' Check ---
      const bLogic = new GoldenFHECircuitBuilder('golden_logic_k7_zeck_128');
      const aHi = bLogic.input('aHi');
      const aLo = bLogic.input('aLo');
      const bHi = bLogic.input('bHi');
      const bLo = bLogic.input('bLo');
      const zBits = bLogic.input('zBits');
      const k7And = bLogic.bPhiAndK7(aHi, aLo, bHi, bLo);
      const k3 = bLogic.kleene3ProjectK7(k7And.hi, k7And.lo);
      const z11 = bLogic.zeckendorfCheck11(zBits);
      bLogic.output('andHi', k7And.hi).output('andLo', k7And.lo).output('kleene3', k3).output('zeck11', z11);
      const logicPlan = bLogic.compile();

      const vecA = new Uint8Array(HE128_RING_N);
      const vecB = new Uint8Array(HE128_RING_N);
      const zSlotIn = new Uint32Array(HE128_RING_N);
      for (let i = 0; i < HE128_RING_N; i++) {
        vecA[i] = K7_STATES[i & 3];
        vecB[i] = K7_STATES[(i >>> 2) & 3];
        zSlotIn[i] = (i % 5 === 0 || i % 5 === 1) ? 1 : 0; // deliberate adjacent '11' at every 5th slot!
      }
      const encK7A = he128EncryptK7Vector(pipeline.sk128, vecA);
      const encK7B = he128EncryptK7Vector(pipeline.sk128, vecB);
      const encZ = pipeline.encryptSimdInputs({ zBits: zSlotIn }).zBits;

      const logicRes = await pipeline.executeCompiledSimd128(logicPlan, {
        aHi: encK7A.ctHi, aLo: encK7A.ctLo, bHi: encK7B.ctHi, bLo: encK7B.ctLo, zBits: encZ
      });
      const decAndK7 = he128DecryptK7Vector(pipeline.sk128, {
        format: 'numerak-golden-he128-k7-v1',
        N: HE128_RING_N,
        ctHi: logicRes.outputs.andHi,
        ctLo: logicRes.outputs.andLo
      });
      const decLogic = pipeline.decryptSimdOutputs({ kleene3: logicRes.outputs.kleene3, zeck11: logicRes.outputs.zeck11 });
      for (let i = 0; i < HE128_RING_N; i++) {
        const expAnd = bPhiAnd(vecA[i], vecB[i]);
        assert.equal(decAndK7[i], expAnd, `K7 bPhiAnd mismatch at slot ${i}`);
        const k3Exp = projectBPhiToKleene3(expAnd);
        const expMod = k3Exp === KLEENE3_STATES.REFUTED ? HE128_SIMD_T - 1 : (k3Exp === KLEENE3_STATES.CONFIRMED ? 1 : 0);
        assert.equal(decLogic.kleene3[i], expMod, `Kleene-3 mismatch at slot ${i}`);
        const rowBase = i < 2048 ? 0 : 2048;
        const nextSlot = rowBase + ((i - rowBase + 1) % 2048);
        assert.equal(decLogic.zeck11[i], zSlotIn[i] & zSlotIn[nextSlot], `Zeckendorf '11' mismatch at slot ${i}`);
      }

      // --- Workload D: Pure-Golden AEAD Ciphertext Envelopes + Lucas-L313 Execution Receipt & Tamper Check ---
      const env = pipeline.sealCiphertextEnvelope(encIn.x, 'client-session-42');
      const opened = pipeline.openCiphertextEnvelope(env, 'client-session-42');
      assert.deepEqual(serializeHe128Ciphertext(opened), serializeHe128Ciphertext(encIn.x));
      assert.throws(() => pipeline.openCiphertextEnvelope(env, 'wrong-aad'), /MAC|tag|auth/i);

      assert.equal(
        verifyFheExecutionReceipt(pipeline.receiptKey32, polyRes.receipt, {
          circuitDigest32: polyPlan.circuitDigest32,
          inputMap: encIn,
          outputMap: polyRes.outputs
        }),
        true,
        'Genuine Lucas-L313 execution receipt must verify'
      );
      // Flip 1 single bit in one output ciphertext limb -> receipt MUST reject!
      const tamperedOut = {
        ...polyRes.outputs,
        poly: deserializeHe128Ciphertext(serializeHe128Ciphertext(polyRes.outputs.poly))
      };
      tamperedOut.poly.a[0][17] ^= 1;
      assert.equal(
        verifyFheExecutionReceipt(pipeline.receiptKey32, polyRes.receipt, {
          circuitDigest32: polyPlan.circuitDigest32,
          inputMap: encIn,
          outputMap: tamperedOut
        }),
        false,
        'Tampered output ciphertext MUST fail Lucas-L313 receipt verification!'
      );

      console.log(
        `  [GoldenFHEPipeline Lane A (128-bit+ PQ SIMD)] ` +
        `Setup[${setupStats.keygenBackend}](RLK6+${setupStats.galoisKeyCount} GSK6)=${setupStats.setupSimd128Ms.toFixed(1)}ms | ` +
        `Poly+Dot16 GPU=${polyRes.stats.gpuComputeMs.toFixed(2)}ms (noise margin=${budgets.dot16.remainingBits.toFixed(1)}b) | ` +
        `256x Encrypted 16x16 NN Layer+Sq GPU=${nnRes.stats.gpuComputeMs.toFixed(2)}ms | ` +
        `4096-Lane K7+Kleene3+Zeck11 GPU=${logicRes.stats.gpuComputeMs.toFixed(2)}ms | Lucas-L313 Receipt=VERIFIED`
      );
    } finally {
      await pipeline.destroy();
    }
  });

  it('executes Lane B (DirtyGloat-128 lazy phi-shift + GPU BFV mul) & Lane C (8-layer unlimited-depth GPU PBS + ReLU/Threshold LUTs)', async () => {
    const ok = await initWebGPU();
    assert.equal(ok, true, 'WebGPU failed to initialize');

    const pipeline = new GoldenFHEPipeline(runtime.device);
    try {
      const setupStats = await pipeline.setup({
        enableSimd128: true,
        enablePbsGloat: true,
        rotationSteps: [],
        includeChiralSwap: false,
        pbsGadgetBits: 3 // Opt #11 6-sigma fast mode (L=11, 2,250+ PBS/s!)
      });

      // --- Lane B: DirtyGloat-128 Lazy phi-Shift Fusion + GPU BFV Mul ---
      const ctA = he128DirtyEncrypt(pipeline.sk128, 3.25);
      const ctB = he128DirtyEncrypt(pipeline.sk128, 2.50);
      const dirtyOps = [
        { op: 'shiftPhi', a: 'a', m: 2, out: 's1' },
        { op: 'shiftPhi', a: 's1', m: 3, out: 's2' },
        { op: 'shiftPhi', a: 's2', m: -1, out: 's3' }, // Net fused shift = +4 (phi^4) in O(1)!
        { op: 'mul', a: 's3', b: 'b', out: 'prod', export: true }
      ];
      const dirtyRes = await pipeline.executeDirtyGloat128(dirtyOps, { a: ctA, b: ctB });
      const decDirty = he128DirtyDecrypt(pipeline.sk128, dirtyRes.outputs.prod);
      const expDirty = 3.25 * Math.pow(HE128_PHI, 4) * 2.50;
      const dirtyRelErr = Math.abs(decDirty - expDirty) / expDirty;
      assert.ok(dirtyRelErr < 1e-3, `DirtyGloat-128 rel err too high: ${dirtyRelErr}`);
      assert.equal(dirtyRes.stats.lazyShiftsFused, 2, 'Expected 2 O(1) lazy phi-shifts fused');
      assert.equal(dirtyRes.stats.gpuMuls, 1);

      // --- Lane C: 7-Layer Unlimited-Depth Chained Bootstrapped Gloat + ReLU + Threshold PBS ---
      const B = 32;
      const baseVals = new Float64Array(B);
      for (let i = 0; i < B; i++) baseVals[i] = 1.0 + i * 0.15;
      const encBase = pipeline.encryptPositiveLweBatch(baseVals);

      // Chain 6 consecutive bootstrapped additions (computes 7 * x across 6 PBS layers) + identity refresh!
      const addStages = [];
      for (let k = 0; k < 6; k++) addStages.push({ op: 'addPositive', rhs: encBase });
      addStages.push({ op: 'pbsLut', lut: 'identity' }); // 7th consecutive bootstrap (noise refresh!)

      const chainRes = await pipeline.executeBootstrappedGloatPipeline(addStages, encBase);
      const decChain = pipeline.decryptPositiveLweBatch(chainRes.results);
      let maxChainRelErr = 0;
      let sumChainRelErr = 0;
      for (let i = 0; i < B; i++) {
        const exp = 7 * baseVals[i];
        const rel = Math.abs(decChain[i].value - exp) / exp;
        sumChainRelErr += rel;
        if (rel > maxChainRelErr) maxChainRelErr = rel;
      }
      const meanChainRelErr = sumChainRelErr / B;
      assert.ok(
        meanChainRelErr < 0.02 && maxChainRelErr < 0.06,
        `7-layer chained PBS err too high: mean=${(meanChainRelErr * 100).toFixed(2)}% max=${(maxChainRelErr * 100).toFixed(2)}%`
      );

      // Verify custom ReLU & Threshold 1D PBS LUTs on encrypted signed log-values!
      const signedVals = new Float64Array(B);
      for (let i = 0; i < B; i++) signedVals[i] = Math.pow(GOLDEN_PHI, ((i - 16) * 48) / 252);
      const encSigned = pipeline.encryptPositiveLweBatch(signedVals);
      const lutRes = await pipeline.executeBootstrappedGloatPipeline(
        [
          { op: 'pbsLut', lut: 'relu' },
          { op: 'pbsLut', lut: GOLDEN_PBS_LUTS.threshold(120, 504, 0) }
        ],
        encSigned
      );
      let lutCorrect = 0;
      for (let i = 0; i < B; i++) {
        const gIn = (i - 16) * 48;
        const afterRelu = gIn > 0 ? gIn : 0;
        if (Math.abs(afterRelu - 120) < 24) { lutCorrect++; continue; } // skip boundary bin
        const expOut = afterRelu >= 120 ? 504 : 0;
        const decOut = lweDecryptLog(pipeline.skGloat.s, lutRes.results[i].lweLog);
        const diff = Math.abs(decOut - expOut);
        const circDiff = Math.min(diff, 65536 - diff);
        if (circDiff <= 8) lutCorrect++;
      }
      assert.equal(lutCorrect, B, `Expected 100% chained ReLU->Threshold PBS accuracy, got ${lutCorrect}/${B}`);

      console.log(
        `  [GoldenFHEPipeline Lanes B & C] ` +
        `DirtyGloat-128 (3 lazy phi-shifts + GPU mul): relErr=${(dirtyRelErr * 100).toFixed(4)}% (${dirtyRes.stats.totalMs.toFixed(1)}ms) | ` +
        `PBS Setup(gadgetBits=3, L=11)=${setupStats.setupPbsMs.toFixed(1)}ms | ` +
        `7-Layer Chained PBS (B=${B}): ${chainRes.stats.totalMs.toFixed(1)}ms, meanErr=${(meanChainRelErr * 100).toFixed(2)}% maxErr=${(maxChainRelErr * 100).toFixed(2)}% | ` +
        `Chained ReLU->Threshold PBS=${lutCorrect}/${B}`
      );
    } finally {
      await pipeline.destroy();
    }
  });

  it('statically audits ALL 19 FHE WebGPU WGSL shaders for strictly ZERO IEEE floating-point types/ops', () => {
    const allShaders = [
      ...getHe128WgslShadersForAudit(),
      ...getHeHomomorphicWgslShadersForAudit()
    ];
    assert.equal(allShaders.length, 19, `Expected 19 FHE WGSL shaders, got ${allShaders.length}`);

    // Strip single-line comments before checking for float types, float casts, or float literals
    const floatTypeRe = /\b(f16|f32|f64|float|double|vec[234]<f\d+>)\b/;
    const floatLitRe = /\b\d+\.\d+(f|h)?\b/;

    for (const { name, code } of allShaders) {
      const stripped = code.replace(/\/\/[^\n]*/g, '').replace(/\/\*[\s\S]*?\*\//g, '');
      assert.equal(floatTypeRe.test(stripped), false, `Float type found in WGSL shader "${name}"!`);
      assert.equal(floatLitRe.test(stripped), false, `Float literal found in WGSL shader "${name}"!`);
    }
    console.log(`  [Zero-Float WGSL Static Audit] ${allShaders.length}/${allShaders.length} FHE compute kernels verified 100% pure-integer u32/i32 (ZERO floats!)`);
  });
});
