#!/usr/bin/env node
/**
 * tests/webgpu/interval_icp_golay_and_tile_sweep_gpu_test.js
 *
 * Wave 1B End-to-End Verification Suite (CPU BigInt + Dawn WebGPU, Zero `f32` in Verification Shaders):
 *   1. Tier 1 (`GoldenMultiscaleGolayTileCache.js`):
 *      - Balanced weight-12 Golay `(24, 12, d=8)` dodecad mapping across RTL/Yosys cells & `DSL_OP`s.
 *      - Bottom-up `fwhtInt32` + 2-pass `GoldenBoltzmann` AST/tile folding.
 *      - `0`-flip `EXACT` cache hit, `1..3`-flip `CORRECTED` syndrome repair, and `>= 4`-flip
 *        `UNCORRECTABLE` (`"IDK"`) escalation without hallucinated confidence.
 *   2. Tier 2 Certified Outward-Rounded Q43.20 Interval Bytecode ICP (`GoldenIntervalAndTileSweepWebGPU.js`):
 *      - 100% bit-exact (`0`-ULP) CPU (`BigInt`) vs Dawn WebGPU (`WGSL`, zero `f32`) interval box parity.
 *      - Sound outward-rounding containment proof across `ADD`, `SUB`, `MUL`, `POW` (`x^2`), `ABS`,
 *        `SQRT`, `GEXP`, and `COS` over randomly sampled interior points + corner points.
 *      - `certifyNonlinearInvariantIntervalICP` consuming `100%` of a 2D & 3D nonlinear energy
 *        conservation safe envelope (`0.5 * m * v^2 + k * x^2 <= E_max`) as `CONFIRMED` (`UNSAT`),
 *        AND catching a subtle narrow violation pocket as `REFUTED` (`SAT`) with concrete witness!
 *   3. Tier 2 Exhaustive `<= 24`-Bit WebGPU Word-Level Tile Sweep (`verifyTileExhaustiveGPU`):
 *      - 16-bit (`65,536` vectors) & 20-bit (`1,048,576` vectors) word-level saturating MAC / ALU
 *        miter verified `CONFIRMED` (`UNSAT`) in milliseconds on Dawn WebGPU (`0` CNF clauses!).
 *      - Catching a **1-in-1,048,576** single-vector pinhole bug (`if (a == 0x2b7 && b == 0x31d)`)
 *        as `REFUTED` (`SAT`) with exact witness `(a=0x2b7, b=0x31d)` and bit-exact CPU parity!
 */

import assert from 'node:assert/strict';
import { initWebGPU, runtime } from '../../runtime_init.js';
import { KLEENE3 } from '../../deep_learning/GoldenCapabilities.js';
import { GoldenIntRNG } from '../../deep_learning/GoldenBoltzmann.js';
import { parseGoldenProcessDSL } from '../../deep_learning/GoldenProcessSpec.js';
import {
    DSL_OP,
    numberToQ20BigInt,
    packQ20ToU32Pair,
    evaluateDslBytecodeBatchCPU,
    decodeDslBatchResults
} from '../../deep_learning/GoldenDslBytecodeWebGPU.js';
import {
    TILE_LANDSCAPE_CLASS,
    GoldenGolayTileIdiomCache,
    resolveCanonicalOpClassId,
    popcount32,
    computeGolay24Syndrome
} from '../../deep_learning/GoldenMultiscaleGolayTileCache.js';
import {
    WGSL_Q20_INTERVAL_EVAL,
    WGSL_EXHAUSTIVE_TILE_SWEEP,
    GoldenIntervalBytecodeWebGPU,
    certifyNonlinearInvariantIntervalICP,
    compileWordLevelTileToGpuBytecode,
    verifyTileExhaustiveCPU,
    verifyTileExhaustiveGPU
} from '../../deep_learning/GoldenIntervalAndTileSweepWebGPU.js';

function evalScalarAtPointQ20(program, pointQ20) {
    const P = program.numAxes;
    const maxCh = program.maxChannels;
    const axisWords = new Uint32Array(Math.max(2, P * maxCh * 2));
    const ch = new Uint32Array(P);
    for (let p = 0; p < P; p++) {
        packQ20ToU32Pair(pointQ20[p], axisWords, (p * maxCh + 0) * 2);
        ch[p] = 0;
    }
    const words = evaluateDslBytecodeBatchCPU(program, axisWords, [ch]);
    return decodeDslBatchResults(words, 1)[0];
}

async function testTier1GolayTileCache() {
    console.log('\n[1/3] Testing Tier 1 Multiscale Hadamard + Golay (24, 12, d=8) AST & Tile Idiom Gate...');

    const cache = new GoldenGolayTileIdiomCache();
    assert.equal(cache.codebook.minPairwiseDistance >= 8, true, 'Golay codebook must have d >= 8');
    for (let c = 0; c < cache.codebook.numClasses; c++) {
        assert.equal(
            popcount32(cache.codebook.classWords[c]),
            12,
            `Canonical class ${c} codeword must be a balanced weight-12 dodecad`
        );
        assert.equal(computeGolay24Syndrome(cache.codebook.classWords[c]), 0);
    }

    // Verify Yosys RTL cell & DSL_OP mapping across distinct landscape classes
    assert.notEqual(resolveCanonicalOpClassId('$add'), resolveCanonicalOpClassId('$xor'));
    assert.notEqual(resolveCanonicalOpClassId('$mul'), resolveCanonicalOpClassId('$dff'));
    assert.equal(resolveCanonicalOpClassId(DSL_OP.MUL), resolveCanonicalOpClassId('$mul'));
    assert.equal(resolveCanonicalOpClassId(DSL_OP.BIT_XOR), resolveCanonicalOpClassId('$xor'));

    // Distinct RTL tile classes:
    const macTile = {
        name: 'rtl_mac_clamp_tile',
        inputs: [{ name: 'a', bits: 8 }, { name: 'b', bits: 8 }, { name: 'acc', bits: 16 }],
        cells: [
            { type: '$mul', out: 'prod', inputs: ['a', 'b'], width: 16 },
            { type: '$add', out: 'sum', inputs: ['prod', 'acc'], width: 16 },
            { type: '$le', out: 'ok', inputs: ['sum', 65535], width: 16 },
            { type: '$assert', out: 'chk', inputs: ['ok'], width: 1 }
        ]
    };

    const xorParityTile = {
        name: 'rtl_xor_expander_tile',
        inputs: [{ name: 'x0', bits: 8 }, { name: 'x1', bits: 8 }, { name: 'x2', bits: 8 }],
        cells: [
            { type: '$xor', out: 'p01', inputs: ['x0', 'x1'], width: 8 },
            { type: '$xor', out: 'p012', inputs: ['p01', 'x2'], width: 8 },
            { type: '$reduce_xor', out: 'par', inputs: ['p012'], width: 1 }
        ]
    };

    const guardedTerraceTile = {
        name: 'rtl_guarded_terrace_tile',
        inputs: [{ name: 'x', bits: 16 }],
        cells: [
            { type: '$mul', out: 'x2', inputs: ['x', 'x'], width: 32 },
            { type: '$shr', out: 'terr', inputs: ['x2', 12], width: 32 },
            { type: '$eq', out: 'hit', inputs: ['terr', 77], width: 1 }
        ]
    };

    const sigMac = cache.foldTileSignature(macTile);
    const sigXor = cache.foldTileSignature(xorParityTile);
    const sigTerr = cache.foldTileSignature(guardedTerraceTile);

    assert.equal(sigMac.status, 'EXACT');
    assert.equal(sigXor.status, 'EXACT');
    assert.equal(sigTerr.status, 'EXACT');
    assert.equal(sigXor.landscapeClass, TILE_LANDSCAPE_CLASS.ALGEBRAIC_PARITY_EXPANDER);
    assert.equal(sigTerr.landscapeClass, TILE_LANDSCAPE_CLASS.GUARDED_TERRACE_PINHOLE);
    assert.notEqual(sigMac.nearestCodeword24, sigXor.nearestCodeword24);
    assert.equal(
        popcount32(sigMac.nearestCodeword24 ^ sigXor.nearestCodeword24) >= 8,
        true,
        'Distinct Golay tile codewords must be separated by Hamming distance >= 8'
    );

    // Upsert certified contract for `macTile`
    const upserted = cache.upsertCertifiedTile(macTile, {
        verdict: KLEENE3.CONFIRMED,
        pre: 'a in [0,255], b in [0,255], acc in [0,49284]',
        post: 'sum in [0,65535] (no 16-bit unsigned overflow)',
        warmPriors: { verifiedBy: 'verifyTileExhaustiveGPU', maxCarry: 0 }
    });
    assert.equal(upserted.msg12, sigMac.msg12);

    // 1. 0-flip EXACT cache hit
    const hit0 = cache.lookupOrGateTile(macTile);
    assert.equal(hit0.hit, true);
    assert.equal(hit0.status, 'EXACT');
    assert.equal(hit0.bitFlips, 0);
    assert.equal(hit0.verdict, KLEENE3.CONFIRMED);
    assert.equal(hit0.certified, true);
    assert.equal(hit0.escalateFullVerification, false);
    assert.equal(hit0.warmPriors.verifiedBy, 'verifyTileExhaustiveGPU');

    // 2. 1-flip, 2-flip, and 3-flip CORRECTED syndrome repair
    for (const errMask of [
        (1 << 3),
        (1 << 1) | (1 << 19),
        (1 << 0) | (1 << 11) | (1 << 22)
    ]) {
        const expectedFlips = popcount32(errMask);
        const repaired = cache.lookupOrGateTile({ rawWord24: sigMac.nearestCodeword24 ^ errMask });
        assert.equal(repaired.hit, true);
        assert.equal(repaired.status, 'CORRECTED');
        assert.equal(repaired.bitFlips, expectedFlips);
        assert.equal(repaired.nearestCodeword24, sigMac.nearestCodeword24);
        assert.equal(repaired.msg12, sigMac.msg12);
        assert.equal(repaired.repairedFromWord24, (sigMac.nearestCodeword24 ^ errMask) >>> 0);
        // Repaired candidates supply warm priors & candidate contract, but require fast soundness re-check!
        assert.equal(repaired.verdict, KLEENE3.INCONCLUSIVE);
        assert.equal(repaired.candidateVerdict, KLEENE3.CONFIRMED);
        assert.equal(repaired.requiresFastRecheck, true);
        assert.equal(repaired.warmPriors.verifiedBy, 'verifyTileExhaustiveGPU');
    }

    // 3. >= 4-flip UNCORRECTABLE ("IDK") escalation (d=8 weight-4 error lies at exact midpoint between codewords!)
    const err4Mask = (1 << 0) | (1 << 5) | (1 << 12) | (1 << 20);
    // Find a weight-4 mask guaranteed not to alias a <=3-bit coset (every weight-4 error on Golay(24,12,d=8) has weight-4 coset leader!)
    assert.equal(popcount32(err4Mask), 4);
    const idkRes = cache.lookupOrGateTile({ rawWord24: sigMac.nearestCodeword24 ^ err4Mask });
    assert.equal(idkRes.hit, false);
    assert.equal(idkRes.status, 'UNCORRECTABLE');
    assert.equal(idkRes.signal, 'IDK');
    assert.equal(idkRes.bitFlips, 4);
    assert.equal(idkRes.verdict, KLEENE3.INCONCLUSIVE);
    assert.equal(idkRes.escalateFullVerification, true);
    assert.equal(idkRes.warmPriors, null);

    console.log(
        `  PASS: Golay (24,12,d=8) codebook d_min=${cache.codebook.minPairwiseDistance}, ` +
        `0-flip EXACT hit, 1..3-flip CORRECTED syndrome repair, 4-flip honest 'IDK' escalation verified.`
    );
}

async function testTier2IntervalBytecodeAndICP(device) {
    console.log('\n[2/3] Testing Tier 2 Outward-Rounded Q43.20 Interval Bytecode GPU VM & Cold-Tundra ICP...');

    // Static guard: zero `f32` in interval WGSL shader!
    assert.equal(
        /\bf32\b/.test(WGSL_Q20_INTERVAL_EVAL),
        false,
        'WGSL_Q20_INTERVAL_EVAL must contain ZERO f32 types!'
    );

    // Part A: Rich multi-op nonlinear DSL spec covering ADD, SUB, MUL, POW (x^2), ABS, SQRT, GEXP, COS, INVARIANT
    const richDsl = `
        process RichNonlinearIntervalTest {
            axis x linear range(-3.5, 3.5, 16)
            axis y linear range(-2.5, 2.5, 16)
            axis z linear range(0.25, 3.0, 16)
            let prod = x * y
            let sq = x ^ 2
            let ab = abs(x - y)
            let root = sqrt(abs(y) + z)
            let gx = gexp(x * 0.25)
            let cx = cos(x)
            let total = (prod - sq) + ab + root + gx + (cx * 0.5)
            objective total
            invariant energy_bound: (sq + (y ^ 2) + z) <= 18.0
            invariant gexp_pos: gx >= 0.05
        }
    `;

    const ivGpu = new GoldenIntervalBytecodeWebGPU(device, richDsl);
    const rng = new GoldenIntRNG(20261210);
    const numBoxes = 96;
    const boxes = [];

    for (let b = 0; b < numBoxes; b++) {
        const randRange = (minV, maxV) => {
            const u1 = (rng.nextU32() % 100000) / 100000;
            const u2 = (rng.nextU32() % 100000) / 100000;
            const a = minV + (maxV - minV) * Math.min(u1, u2);
            const c = minV + (maxV - minV) * Math.max(u1, u2);
            return [numberToQ20BigInt(a), numberToQ20BigInt(c)];
        };
        boxes.push([
            randRange(-3.5, 3.5),
            randRange(-2.5, 2.5),
            randRange(0.25, 3.0)
        ]);
    }
    // Include explicit zero-straddling, negative-only, and degenerate point boxes
    boxes[0] = [
        [numberToQ20BigInt(-1.75), numberToQ20BigInt(2.25)],
        [numberToQ20BigInt(-2.0), numberToQ20BigInt(1.5)],
        [numberToQ20BigInt(0.5), numberToQ20BigInt(2.0)]
    ];
    boxes[1] = [
        [numberToQ20BigInt(-3.1), numberToQ20BigInt(-0.4)],
        [numberToQ20BigInt(-2.4), numberToQ20BigInt(-0.2)],
        [numberToQ20BigInt(0.25), numberToQ20BigInt(0.75)]
    ];
    boxes[2] = [
        [numberToQ20BigInt(1.125), numberToQ20BigInt(1.125)],
        [numberToQ20BigInt(-0.875), numberToQ20BigInt(-0.875)],
        [numberToQ20BigInt(1.5), numberToQ20BigInt(1.5)]
    ];

    const cpuBatch = ivGpu.evaluateBoxesBatchCPU(boxes);
    const gpuBatch = await ivGpu.evaluateBoxesBatchGPU(boxes);

    // 1. Assert 100% bit-exact (0-ULP) CPU BigInt vs Dawn WebGPU raw word parity!
    assert.equal(gpuBatch.rawWords.length, cpuBatch.rawWords.length);
    for (let i = 0; i < cpuBatch.rawWords.length; i++) {
        assert.equal(
            gpuBatch.rawWords[i],
            cpuBatch.rawWords[i],
            `0-ULP parity failure at word ${i}: GPU=${gpuBatch.rawWords[i]} vs CPU=${cpuBatch.rawWords[i]}`
        );
    }

    // 2. Sound Containment Check: sample 40 interior + corner Q43.20 points per box (`3,840` scalar points!)
    //    and verify 100% of scalar evaluations lie strictly inside `[rawLoQ20, rawHiQ20]` and obey Kleene-3 soundness!
    let totalContainmentSamples = 0;
    for (let b = 0; b < numBoxes; b++) {
        const box = boxes[b];
        const ivRes = gpuBatch.results[b];

        // 8 corners + midpoint + 31 random interior Q43.20 points
        const samplePoints = [];
        for (let mask = 0; mask < 8; mask++) {
            samplePoints.push([
                (mask & 1) ? box[0][1] : box[0][0],
                (mask & 2) ? box[1][1] : box[1][0],
                (mask & 4) ? box[2][1] : box[2][0]
            ]);
        }
        samplePoints.push([
            (box[0][0] + box[0][1]) >> 1n,
            (box[1][0] + box[1][1]) >> 1n,
            (box[2][0] + box[2][1]) >> 1n
        ]);
        for (let s = 0; s < 31; s++) {
            const pt = [0n, 0n, 0n];
            for (let p = 0; p < 3; p++) {
                const span = box[p][1] - box[p][0];
                if (span === 0n) {
                    pt[p] = box[p][0];
                } else {
                    const rBig = (BigInt(rng.nextU32()) << 32n) | BigInt(rng.nextU32());
                    pt[p] = box[p][0] + (rBig % (span + 1n));
                }
            }
            samplePoints.push(pt);
        }

        for (const pt of samplePoints) {
            const sc = evalScalarAtPointQ20(ivGpu.program, pt);
            totalContainmentSamples++;
            assert.equal(
                sc.rawQ20 >= ivRes.rawLoQ20 && sc.rawQ20 <= ivRes.rawHiQ20,
                true,
                `Containment violation in box ${b}: scalar=${sc.rawQ20} outside [${ivRes.rawLoQ20}, ${ivRes.rawHiQ20}]`
            );
            if (ivRes.verdict === KLEENE3.CONFIRMED) {
                assert.equal(
                    sc.verdict,
                    KLEENE3.CONFIRMED,
                    `Soundness bug: box ${b} certified CONFIRMED but point ${pt} evaluated to ${sc.verdict}`
                );
            }
            if (ivRes.verdict === KLEENE3.REFUTED) {
                assert.equal(
                    sc.verdict,
                    KLEENE3.REFUTED,
                    `Soundness bug: box ${b} certified REFUTED everywhere but point ${pt} evaluated to ${sc.verdict}`
                );
            }
        }
    }
    ivGpu.destroy();

    // Part B: 3D Nonlinear Energy Conservation Safe Envelope (`0.5 * m * v^2 + k * x^2 <= E_max`)
    // Max possible energy on m in [0.8, 1.4], v in [-2.0, 2.0], x in [-1.5, 1.5] with k = 1.2:
    //   0.5 * 1.4 * 4.0 + 1.2 * 2.25 = 2.8 + 2.7 = 5.5 <= E_max (5.65) everywhere!
    const safeEnergyDsl = `
        process SafeNonlinearEnergyEnvelope3D {
            axis m linear dynamic_range(0.8, 1.4, 17)
            axis v linear dynamic_range(-2.0, 2.0, 17)
            axis x linear dynamic_range(-1.5, 1.5, 17)
            let k = 1.2
            let e_total = (0.5 * m * (v ^ 2)) + (k * (x ^ 2))
            objective e_total
            invariant energy_safe: e_total <= 5.65
        }
    `;

    const safeCert = await certifyNonlinearInvariantIntervalICP(safeEnergyDsl, {
        device,
        maxDepth: 16,
        maxBatchBoxes: 256,
        verifyCpuGpuParity: true
    });
    assert.equal(safeCert.status, 'UNSAT');
    assert.equal(safeCert.verdict, KLEENE3.CONFIRMED);
    assert.equal(safeCert.soundUnsatCertificate, true);
    assert.equal(safeCert.consumedVolumeFraction, 1.0);
    assert.equal(safeCert.unresolvedLeafBoxes, 0);
    assert.equal(safeCert.counterexample, null);

    // Part B2: 2D Coupled Nonlinear Conservation Envelope Requiring Multi-Box Branch-and-Prune Subdivision!
    // On (x, y) in [-2, 2]^2:
    //   E(x, y) = (x + y)^2 - (2.0 * x * y) = x^2 + y^2 <= 8.0 (max at corners (+-2, +-2) is 8.0 <= 8.5).
    //   Because of interval dependency wrapping on the root box `[-2, 2]^2`, `(x+y)^2` is `[0, 16]` and
    //   `-2*x*y` is `[-8, +8]`, so root box evaluates to `[-8, 24]` (straddling 8.5 -> `[0, 1]` INCONCLUSIVE!).
    //   Subdividing via `DynamicRange` focalized bisection tightens dependency wrapping and consumes 100.0% of the domain!
    const coupledSafe2DDsl = `
        process CoupledDependencySafeEnvelope2D {
            axis x linear dynamic_range(-2.0, 2.0, 17)
            axis y linear dynamic_range(-2.0, 2.0, 17)
            let e_coupled = ((x + y) ^ 2) - (2.0 * x * y) + (0.1 * gexp((x * y) * 0.1))
            objective e_coupled
            invariant coupled_safe: e_coupled <= 8.65
        }
    `;

    const coupledSafeCert = await certifyNonlinearInvariantIntervalICP(coupledSafe2DDsl, {
        device,
        maxDepth: 16,
        maxBatchBoxes: 256,
        verifyCpuGpuParity: true
    });
    assert.equal(coupledSafeCert.status, 'UNSAT');
    assert.equal(coupledSafeCert.verdict, KLEENE3.CONFIRMED);
    assert.equal(coupledSafeCert.soundUnsatCertificate, true);
    assert.equal(coupledSafeCert.consumedVolumeFraction, 1.0);
    assert.equal(coupledSafeCert.boxEvaluations > 1, true, 'Coupled invariant must exercise multi-box GPU subdivision');
    assert.equal(coupledSafeCert.unresolvedLeafBoxes, 0);

    // Part C: Subtle Narrow Violation Pocket inside 3D Energy Domain!
    // Lower `E_max = 5.38` so `98%+` of the 3D domain is cold safe tundra, EXCEPT near the narrow corner pocket
    // `(m -> 1.4, |v| -> 2.0, |x| -> 1.5)` where `0.5*1.4*4 + 1.2*2.25 = 5.50 > 5.38`!
    const pocketBugEnergyDsl = `
        process NarrowViolationEnergyPocket3D {
            axis m linear dynamic_range(0.8, 1.4, 17)
            axis v linear dynamic_range(-2.0, 2.0, 17)
            axis x linear dynamic_range(-1.5, 1.5, 17)
            let k = 1.2
            let e_total = (0.5 * m * (v ^ 2)) + (k * (x ^ 2))
            objective e_total
            invariant energy_safe: e_total <= 5.38
        }
    `;

    const bugCert = await certifyNonlinearInvariantIntervalICP(pocketBugEnergyDsl, {
        device,
        maxDepth: 20,
        maxBatchBoxes: 256,
        verifyCpuGpuParity: true
    });
    assert.equal(bugCert.status, 'SAT');
    assert.equal(bugCert.verdict, KLEENE3.REFUTED);
    assert.equal(bugCert.soundUnsatCertificate, false);
    assert.notEqual(bugCert.counterexample, null);
    const w = bugCert.counterexample.witness;
    const actualWitnessEnergy = 0.5 * w.m * (w.v ** 2) + 1.2 * (w.x ** 2);
    assert.equal(
        actualWitnessEnergy > 5.38,
        true,
        `Refuted witness energy ${actualWitnessEnergy} must exceed 5.38`
    );

    console.log(
        `  PASS: 0-ULP CPU/WebGPU interval parity (${numBoxes} boxes, ${totalContainmentSamples}/${totalContainmentSamples} ` +
        `points contained), 3D safe envelope 100.0% consumed (${safeCert.boxEvaluations} box eval in ${safeCert.wallMs.toFixed(2)}ms), ` +
        `2D coupled dependency envelope 100.0% consumed (${coupledSafeCert.boxEvaluations} box evals / ${coupledSafeCert.coldTundraBoxesConsumed} tundra boxes in ${coupledSafeCert.wallMs.toFixed(2)}ms), ` +
        `narrow corner violation pocket caught at (m=${w.m.toFixed(4)}, v=${w.v.toFixed(4)}, x=${w.x.toFixed(4)}, E=${actualWitnessEnergy.toFixed(4)} > 5.38) in ${bugCert.wallMs.toFixed(2)}ms.`
    );
}

async function testTier2ExhaustiveTileSweepGPU(device) {
    console.log('\n[3/3] Testing Tier 2 Exhaustive <= 24-Bit WebGPU Word-Level Tile Sweep Verifier...');

    // Static guard: zero `f32` in tile sweep WGSL shader!
    assert.equal(
        /\bf32\b/.test(WGSL_EXHAUSTIVE_TILE_SWEEP),
        false,
        'WGSL_EXHAUSTIVE_TILE_SWEEP must contain ZERO f32 types!'
    );

    // 1. 16-bit (65,536 vectors) Saturating Multiply-Accumulate ALU Miter (8-bit a, 4-bit b, 4-bit bias)
    // Spec: `min(0xFFF, a * b + (bias << 4))` vs Optimized Branchless Mux Implementation
    const sound16BitMiter = {
        name: 'sat_mac_16bit_miter_sound',
        inputs: [
            { name: 'a', bits: 8 },
            { name: 'b', bits: 4 },
            { name: 'bias', bits: 4 }
        ],
        ops: [
            // Reference path
            { op: 'MUL', out: 'ref_prod', a: 'a', b: 'b', width: 16 },
            { op: 'SHL', out: 'ref_bias_sh', a: 'bias', b: 4, width: 16 },
            { op: 'ADD', out: 'ref_sum', a: 'ref_prod', b: 'ref_bias_sh', width: 16 },
            { op: 'ULE', out: 'ref_fits', a: 'ref_sum', b: 0x0FFF, width: 16 },
            { op: 'MUX', out: 'ref_out', cond: 'ref_fits', whenTrue: 'ref_sum', whenFalse: 0x0FFF, width: 12 },

            // Implementation path (algebraically factored overflow check `(ref_sum >> 12) != 0`)
            { op: 'MUL', out: 'imp_prod', a: 'a', b: 'b', width: 16 },
            { op: 'SHL', out: 'imp_bias_sh', a: 'bias', b: 4, width: 16 },
            { op: 'ADD', out: 'imp_sum', a: 'imp_prod', b: 'imp_bias_sh', width: 16 },
            { op: 'SHR', out: 'imp_hi4', a: 'imp_sum', b: 12, width: 16 },
            { op: 'NE', out: 'imp_ovf', a: 'imp_hi4', b: 0, width: 16 },
            { op: 'AND', out: 'imp_low12', a: 'imp_sum', b: 0x0FFF, width: 12 },
            { op: 'MUX', out: 'imp_out', cond: 'imp_ovf', whenTrue: 0x0FFF, whenFalse: 'imp_low12', width: 12 },

            // Miter equivalence assertion
            { op: 'ASSERT_EQ', a: 'ref_out', b: 'imp_out', width: 12 }
        ]
    };

    const gpu16 = await verifyTileExhaustiveGPU(device, sound16BitMiter);
    const cpu16 = verifyTileExhaustiveCPU(sound16BitMiter);
    assert.equal(gpu16.status, 'UNSAT');
    assert.equal(gpu16.verdict, KLEENE3.CONFIRMED);
    assert.equal(gpu16.exactProof, true);
    assert.equal(gpu16.zeroBitBlasting, true);
    assert.equal(gpu16.vectorsChecked, 65536);
    assert.equal(cpu16.status, 'UNSAT');

    // 2. 20-bit (1,048,576 vectors!) Word-Level Multiplier-Accumulator / Saturating ALU Miter (10-bit a, 10-bit b)
    // Spec: `min(0x7FFFF, a * b + a + b)` (note `(a + 1)*(b + 1) - 1 === a*b + a + b` algebraic equivalence!)
    const sound20BitMiter = {
        name: 'factored_sat_mac_20bit_sound',
        inputs: [
            { name: 'a', bits: 10 },
            { name: 'b', bits: 10 }
        ],
        ops: [
            // Reference: min(0x7FFFF, a * b + a + b)
            { op: 'MUL', out: 'ab', a: 'a', b: 'b', width: 24 },
            { op: 'ADD', out: 'ab_a', a: 'ab', b: 'a', width: 24 },
            { op: 'ADD', out: 'ref_raw', a: 'ab_a', b: 'b', width: 24 },
            { op: 'ULT', out: 'ref_ovf', a: 0x7FFFF, b: 'ref_raw', width: 24 },
            { op: 'MUX', out: 'ref_y', cond: 'ref_ovf', whenTrue: 0x7FFFF, whenFalse: 'ref_raw', width: 20 },

            // Implementation: min(0x7FFFF, (a + 1) * (b + 1) - 1)
            { op: 'ADD', out: 'ap1', a: 'a', b: 1, width: 24 },
            { op: 'ADD', out: 'bp1', a: 'b', b: 1, width: 24 },
            { op: 'MUL', out: 'prod1', a: 'ap1', b: 'bp1', width: 24 },
            { op: 'SUB', out: 'imp_raw', a: 'prod1', b: 1, width: 24 },
            { op: 'SHR', out: 'imp_top', a: 'imp_raw', b: 19, width: 24 },
            { op: 'REDUCE_OR', out: 'imp_ovf', a: 'imp_top', srcWidth: 5 },
            { op: 'MUX', out: 'imp_y', cond: 'imp_ovf', whenTrue: 0x7FFFF, whenFalse: 'imp_raw', width: 20 },

            { op: 'ASSERT_EQ', a: 'ref_y', b: 'imp_y', width: 20 }
        ]
    };

    const gpu20Sound = await verifyTileExhaustiveGPU(device, sound20BitMiter);
    assert.equal(gpu20Sound.status, 'UNSAT');
    assert.equal(gpu20Sound.verdict, KLEENE3.CONFIRMED);
    assert.equal(gpu20Sound.exactProof, true);
    assert.equal(gpu20Sound.zeroBitBlasting, true);
    assert.equal(gpu20Sound.vectorsChecked, 1048576);
    assert.equal(gpu20Sound.counterexampleInputs, null);

    // 3. Inject a 1-in-1,048,576 Single-Vector Pinhole Bug (`if (a == 0x2b7 && b == 0x31d) imp_y ^= 1`)!
    const buggy20BitPinholeMiter = {
        name: 'factored_sat_mac_20bit_pinhole_bug',
        inputs: sound20BitMiter.inputs,
        ops: [
            ...sound20BitMiter.ops.slice(0, -1), // everything before ASSERT_EQ
            { op: 'EQ', out: 'hit_a', a: 'a', b: 0x2b7, width: 10 },
            { op: 'EQ', out: 'hit_b', a: 'b', b: 0x31d, width: 10 },
            { op: 'AND', out: 'pinhole_hit', a: 'hit_a', b: 'hit_b', width: 1 },
            { op: 'XOR', out: 'imp_flipped', a: 'imp_y', b: 1, width: 20 },
            { op: 'MUX', out: 'imp_buggy_y', cond: 'pinhole_hit', whenTrue: 'imp_flipped', whenFalse: 'imp_y', width: 20 },
            { op: 'ASSERT_EQ', a: 'ref_y', b: 'imp_buggy_y', width: 20 }
        ]
    };

    const gpu20Bug = await verifyTileExhaustiveGPU(device, buggy20BitPinholeMiter);
    const cpu20Bug = verifyTileExhaustiveCPU(buggy20BitPinholeMiter);

    assert.equal(gpu20Bug.status, 'SAT');
    assert.equal(gpu20Bug.verdict, KLEENE3.REFUTED);
    assert.equal(gpu20Bug.exactProof, true);
    assert.equal(gpu20Bug.zeroBitBlasting, true);
    assert.equal(gpu20Bug.vectorsChecked, 1048576);
    assert.equal(gpu20Bug.failureCount, 1);
    assert.deepEqual(gpu20Bug.counterexampleInputs, { a: 0x2b7, b: 0x31d });
    assert.equal(gpu20Bug.counterexampleVector, cpu20Bug.counterexampleVector);
    assert.equal(gpu20Bug.failureCount, cpu20Bug.failureCount);

    console.log(
        `  PASS: 16-bit miter (65,536 vecs) CONFIRMED in ${gpu16.wallMs.toFixed(2)}ms; ` +
        `20-bit miter (1,048,576 vecs) CONFIRMED in ${gpu20Sound.wallMs.toFixed(2)}ms; ` +
        `1-in-1,048,576 pinhole bug REFUTED in ${gpu20Bug.wallMs.toFixed(2)}ms with exact witness ` +
        `(a=0x${gpu20Bug.counterexampleInputs.a.toString(16)}, b=0x${gpu20Bug.counterexampleInputs.b.toString(16)}, 0 CNF clauses!).`
    );
}

async function main() {
    const ok = await initWebGPU();
    assert.equal(ok, true, 'Dawn WebGPU failed to initialize');
    const device = runtime.device;
    assert.ok(device, 'runtime.device must be initialized');

    console.log('===================================================================================================');
    console.log(' WAVE 1B VERIFICATION: TIER 1 GOLAY/HADAMARD TILE CACHE + TIER 2 Q43.20 INTERVAL ICP & GPU SWEEP');
    console.log('===================================================================================================');

    await testTier1GolayTileCache();
    await testTier2IntervalBytecodeAndICP(device);
    await testTier2ExhaustiveTileSweepGPU(device);

    console.log('\nALL WAVE 1B CPU + DAWN WEBGPU TESTS PASSED (0-ULP PARITY, ZERO f32, ZERO CNF BIT-BLASTING).');
}

main().catch((err) => {
    console.error('WAVE 1B TEST FAILED:', err);
    process.exit(1);
});
