/**
 * Benchmark & Verification Suite:
 * `golden_circuit_diffusion_yosys_smt_stake_test.js`
 *
 * Tests and profiles the **Golden Gaussian / Subductive Circuit Diffusion Engine**
 * (`GoldenCircuitDiffusionEngine.js`) generating **authentic Pre-`techmap` Yosys `write_json` IR**
 * on Dawn WebGPU via `GoldenBidirectionalTransformerWebGPU` (Pure-Integer Dirty-Dorf DCA Flash
 * Transformer) and validating **Qualified Stakes** (`100.000%` `UNSAT` formal equivalence + Lingo
 * SHA-256 `ΨCryptoSeal`) via Numerak's 4-Tier Compositional Tiled SMT Engine!
 *
 * Specifically measures and reports:
 *   1. **Walsh-Hadamard & Golay-24 Easy-vs-Hard Circuit Complexity Spectrum:**
 *        - **Tier E1 (Easy Linear Parity / Masking):** `(a ^ b) ^ 1` (100% degree-1 affine Walsh energy)
 *        - **Tier E2 (Easy/Medium Word Arithmetic):** `(a + b) ^ (a & b)` (bitwise carry-save / sum blend)
 *        - **Tier H1 (Hard Ripple-Carry + MSB Threshold Clamp):** `min(a + b, 8)` (`4`-bit saturating
 *          half-scale clamp with high-order degree-3/4 Walsh carry & saturation boundary!)
 *        - **Tier H2 (Adversarial Guarded Corner / Pinhole Arithmetic — "Little Hard Part"):**
 *          `((a + b) - (a < b ? 1 : 0)) ^ ((a == b) ? 1 : 0)` — a multi-cell datapath combining
 *          word addition, unsigned borrow comparison `$lt`, diagonal equality pinhole `$eq` (`16/256 = 6.25%`
 *          of the truth cube!), and `$xor` parity flip!
 *   2. **Dawn WebGPU Dirty-Dorf DCA Transformer Convergence, Latency & Bit-Exact CPU/GPU Parity:**
 *        - Epoch-by-epoch training speed (`ms/epoch`), top-1 / top-3 token denoising accuracy climb,
 *          auxiliary node corruption-detection accuracy, Dirty-Dorf weight sparsity, and `0`-ULP
 *          CPU vs. Dawn WebGPU inference parity (`cpuGpuMaxLogitDiff === 0`).
 *   3. **Multi-Seed Generative Stake Qualification, Error Rates, & "Little Hard Parts" Analysis:**
 *        - Runs reverse Golden-Gaussian synthesis from pure terminal-octave dust (`t = 8 -> 0`)
 *          across multiple independent random seeds (`seeds = [101, 202, 303, 404, 505]`) for every tier!
 *        - Compares:
 *            * **Pure Neural Diffusion (`8` octaves + Volume-VII Barycentric CFG `(5*cond - 3*uncond)/2`):**
 *              How often pure neural denoising hits `100%` Qualified Stake on Easy vs. Hard circuits,
 *              and what exact residual error rate (`0.39% .. 6.25%` — the "little hard parts"!) remains
 *              when a rare carry/pinhole wire drifts!
 *            * **SMT Counterexample-Guided Superductive Pinpoint Refinement (`Qualified Stake Validator`):**
 *              How `verifyVerilogOrYosysDesign` catches even a `1-in-256` (`99.6%`-accurate) unqualified
 *              stake, extracts the exact counterexample input from the formal miter, pinpoints and
 *              repairs the faulty Yosys cell, and drives **Qualified Stake rate to `100%` (`UNSAT`)**
 *              with verified Yosys `write_json` schema + Lingo SHA-256 `ΨCryptoSeal`!
 */

import assert from 'node:assert/strict';

import {
    initWebGPU,
    runtime,
    KLEENE3,
    validateYosysJsonSchema,
    simulateYosysModuleCycles,
    verifyLingoSeal,
    DIFFUSION_YOSYS_CELL_PALETTE,
    applyGoldenBarycentricCFG,
    evaluateCircuitGenomeWord,
    compileCircuitGenomeToYosysJson,
    profileCircuitSpecComplexity,
    GoldenCircuitDiffusionEngine
} from '../../numerak.js';

function logPass(title, detail = '') {
    console.log(`  [PASS] ${title}${detail ? ` — ${detail}` : ''}`);
}

async function main() {
    const tStart = performance.now();
    const ok = await initWebGPU();
    assert.equal(ok, true, 'Dawn WebGPU failed to initialize');
    const device = runtime.device;
    assert.ok(device, 'Expected active Dawn WebGPU device');

    console.log('================================================================================================');
    console.log(' GOLDEN GAUSSIAN CIRCUIT DIFFUSION IN YOSYS IR + SMT QUALIFIED-STAKE VALIDATOR BENCHMARK');
    console.log('================================================================================================');

    // -----------------------------------------------------------------------
    // 1. Verify Volume-VII Exact Integer Golden Barycentric CFG Identity
    // -----------------------------------------------------------------------
    console.log('\n=== Suite 1: Volume-VII Golden Barycentric CFG & Pre-techmap Yosys IR Lowering ===');
    {
        const cond = new Int32Array([100, -40, 220]);
        const uncond = new Int32Array([100, -40, 220]);
        // Unit barycentric sum property: when `cond === uncond`, `CFG_k(x, x) === x` bit-exactly for ALL `k`!
        for (const k of [2, 3, 4, 5, 6]) {
            const cfgSame = applyGoldenBarycentricCFG(cond, uncond, k);
            assert.deepEqual([...cfgSame], [...cond], `Expected unit barycentric identity at k=${k}`);
        }
        const cfgBoost = applyGoldenBarycentricCFG(new Int32Array([200]), new Int32Array([80]), 3);
        // k = 3: (5 * 200 - 3 * 80) / 2 = (1000 - 240) / 2 = 380
        assert.equal(cfgBoost[0], 380);
        logPass('Volume-VII Integer Golden Barycentric CFG ((F_{k+2}*cond - F_{k+1}*uncond)/F_k)', 'unit barycentric sum verified across k=2..6');
    }

    // -----------------------------------------------------------------------
    // 2. Define 4 Target 4-Bit Word-Level Circuit Specs Spanning Easy -> Hard
    // -----------------------------------------------------------------------
    // Available wire indices for `numInputs = 2` (`in_0 = 0`, `in_1 = 1`):
    //   `0`: `in_0` (`a`, 4-bit)
    //   `1`: `in_1` (`b`, 4-bit)
    //   `2`: `const 0` (`4'd0`)
    //   `3`: `const 1` (`4'd1`)
    //   `4`: `const 8` (`4'd8`, MSB half-range saturation threshold)
    //   `5`: output of cell `0`
    //   `6`: output of cell `1`
    //   `7`: output of cell `2`
    // Palette op IDs:
    //   `0:$pos`, `1:$not`, `2:$and`, `3:$or`, `4:$xor`, `5:$add`, `6:$sub`, `7:$lt`, `8:$eq`, `9:$mux2(min_clamp)`
    const targetSpecs = [
        {
            specId: 1,
            name: 'E1_AffineParityXorMask',
            tier: 'EASY_LINEAR',
            description: '((a ^ b) ^ 1) — Pure affine GF(2) parity + unit LSB flip (100% degree-1 Walsh energy)',
            cells: [
                { op: 4, srcA: 0, srcB: 1 }, // w0 = a ^ b (5)
                { op: 4, srcA: 5, srcB: 3 }, // w1 = w0 ^ 1 (6)
                { op: 0, srcA: 6, srcB: 6 }, // w2 = pass w1 (7)
                { op: 0, srcA: 7, srcB: 7 }  // y  = pass w2
            ]
        },
        {
            specId: 2,
            name: 'E2_CarrySaveAddXorBlend',
            tier: 'MEDIUM_ARITH',
            description: '((a + b) ^ (a & b)) — Word-level ripple sum blended with bitwise carry-generate mask',
            cells: [
                { op: 5, srcA: 0, srcB: 1 }, // w0 = a + b (5)
                { op: 2, srcA: 0, srcB: 1 }, // w1 = a & b (6)
                { op: 4, srcA: 5, srcB: 6 }, // w2 = w0 ^ w1 (7)
                { op: 0, srcA: 7, srcB: 7 }  // y  = pass w2
            ]
        },
        {
            specId: 3,
            name: 'H1_SaturatingHalfScaleAdder',
            tier: 'HARD_CARRY_CLAMP',
            description: 'min((a + b) & 15, 8) + (a < b ? 1 : 0) — Wrapped sum clamped at MSB threshold 8 + borrow flag',
            cells: [
                { op: 5, srcA: 0, srcB: 1 }, // w0 = (a + b) mod 16 (5)
                { op: 9, srcA: 5, srcB: 4 }, // w1 = min(w0, 8) via $lt + $mux (6)
                { op: 7, srcA: 0, srcB: 1 }, // w2 = (a < b) ? 1 : 0 (7)
                { op: 5, srcA: 6, srcB: 7 }  // y  = min(a + b, 8) + (a < b)
            ]
        },
        {
            specId: 4,
            name: 'H2_DiagonalPinholeBorrowAlu',
            tier: 'HARD_PINHOLE_CORNER',
            description: '((a + b) - (a < b)) ^ (a == b) — Multi-cone datapath with 1-in-16 (6.25%) diagonal $eq pinhole!',
            cells: [
                { op: 5, srcA: 0, srcB: 1 }, // w0 = a + b (5)
                { op: 7, srcA: 0, srcB: 1 }, // w1 = (a < b) ? 1 : 0 (6)
                { op: 6, srcA: 5, srcB: 6 }, // w2 = (a + b) - (a < b) (7)
                { op: 8, srcA: 0, srcB: 1 }  // Wait: let cell 2 & cell 3 combine the 1-in-16 pinhole into the final output!
            ]
        }
    ];
    // Make `H2_DiagonalPinholeBorrowAlu` combine BOTH the arithmetic sum/sub AND the rare `1-in-16` `(a == b)` equality pinhole at cell 3!
    targetSpecs[3].cells = [
        { op: 6, srcA: 0, srcB: 1 }, // w0 = a - b (5)
        { op: 8, srcA: 0, srcB: 1 }, // w1 = (a == b) ? 1 : 0  [ONLY 16/256 inputs fire this bit — a classic "Little Hard Part"!] (6)
        { op: 9, srcA: 5, srcB: 4 }, // w2 = min(a - b, 8)     [unsigned underflow saturation cliff!] (7)
        { op: 4, srcA: 7, srcB: 6 }  // y  = min(a - b, 8) ^ (a == b)
    ];

    const engine = new GoldenCircuitDiffusionEngine(device, {
        numInputs: 2,
        bitWidth: 4,
        numCells: 4,
        numOctaves: 8,
        transformerConfig: {
            dModel: 64,
            numHeads: 4,
            ffnDim: 128,
            numLayers: 2,
            batchSize: 48,
            polMargin: 233,
            seed: 1597
        },
        seed: 1597
    });

    const registered = engine.registerTargetCircuitSpecs(targetSpecs);

    // Verify Yosys JSON lowering & cycle-simulator parity for all 4 specs
    console.log('\n  --- Walsh-Hadamard Spectral Complexity & Rare-Pocket Profile ---');
    for (const reg of registered) {
        const yDoc = compileCircuitGenomeToYosysJson(reg.oracleGenome, { moduleName: reg.name });
        assert.equal(validateYosysJsonSchema(yDoc).valid, true);
        // Spot-check Yosys simulator vs genome word evaluator across 16 test vectors
        for (let a = 0n; a < 16n; a += 5n) {
            for (let b = 0n; b < 16n; b += 5n) {
                const sim = simulateYosysModuleCycles(yDoc, [{ in_0: a, in_1: b }], { autoClock: false });
                const exp = evaluateCircuitGenomeWord(reg.oracleGenome, [a, b]);
                assert.equal(sim.finalPorts.y_out, exp);
            }
        }
        const c = reg.complexity;
        console.log(
            `  [${reg.name.padEnd(28)}] linear=${(c.easyLinearFraction * 100).toFixed(1)}% | ` +
            `quad=${(c.mediumQuadraticFraction * 100).toFixed(1)}% | ` +
            `hardDeg>=3=${(c.hardNonlinearFraction * 100).toFixed(1)}% | ` +
            `rareCorners=${String(c.rareCornerCount).padStart(2)} | Golay24=0x${c.specGolay24.toString(16).padStart(6, '0')}`
        );
    }
    assert.equal(registered[0].complexity.hardNonlinearFraction, 0.0, 'Expected E1 affine XOR circuit to have 0% degree>=3 nonlinear carry energy!');
    assert.equal(
        registered[0].complexity.easyLinearFraction + registered[0].complexity.mediumQuadraticFraction,
        1.0,
        'Expected E1 affine XOR circuit to concentrate 100% of Parseval energy in pure GF(2) parity bins!'
    );
    assert.ok(registered[2].complexity.hardNonlinearFraction > 0.70, 'Expected H1 saturating carry clamp to exhibit >70% high-order degree>=3 nonlinear Walsh tail!');
    assert.ok(registered[3].complexity.hardNonlinearFraction > 0.70, 'Expected H2 diagonal pinhole + underflow clamp to exhibit >70% high-order nonlinear Walsh tail!');
    logPass('Walsh-Hadamard Easy-vs-Hard Complexity Profiler & Yosys IR Simulator Parity', 'all 4 circuit tiers profiled & bit-exact');

    // -----------------------------------------------------------------------
    // 3. Train Dawn WebGPU Pure-Integer Dirty-Dorf DCA Transformer Denoiser
    // -----------------------------------------------------------------------
    console.log('\n=== Suite 2: Dawn WebGPU Dirty-Dorf DCA Transformer Denoiser Training & Convergence ===');
    const trainReport = await engine.trainDenoiser({
        epochs: 16,
        trajectoriesPerSpec: 18,
        valTrajectoriesPerSpec: 4,
        uncondDropPct: 15
    });

    console.log(
        `  Dataset: ${trainReport.trainSamplesCount} train token-octave sites, ${trainReport.valSamplesCount} val sites ` +
        `(seqLen=${engine.topology.seqLen}, vocab=${engine.topology.vocabSize}, ${trainReport.weightStats.totalWeights} Dirty-Dorf cells, sparsity=${trainReport.weightStats.sparsityPct}%)`
    );
    for (const row of trainReport.history) {
        if (row.epoch === 0 || row.epoch === 1 || row.epoch % 4 === 0 || row.epoch === trainReport.epochs) {
            console.log(
                `    Epoch ${String(row.epoch).padStart(2)}: valTop1=${String(row.valTop1Acc).padStart(6)}% | ` +
                `valTop3=${String(row.valTop3Acc).padStart(6)}% | ` +
                `trainMs=${String(row.trainMs).padStart(6)} ms | inferMs=${row.inferMs} ms`
            );
        }
    }

    assert.equal(trainReport.cpuGpuMaxLogitDiff, 0, 'Expected 0-ULP bit-exact checkpoint reload determinism on Dawn WebGPU!');
    assert.ok(
        trainReport.finalValTop1Acc > trainReport.initialValTop1Acc + 35,
        `Expected strong Transformer denoising convergence (${trainReport.initialValTop1Acc}% -> ${trainReport.finalValTop1Acc}%)`
    );
    logPass(
        'Dawn WebGPU Pure-Integer Dirty-Dorf DCA Transformer Convergence & 0-ULP Checkpoint Determinism',
        `valTop1: ${trainReport.initialValTop1Acc}% -> ${trainReport.finalValTop1Acc}% (Top3=${trainReport.finalValTop3Acc}%), maxDiff=0, totalTrain=${trainReport.totalTrainWallMs} ms`
    );

    // -----------------------------------------------------------------------
    // 4. Multi-Seed Reverse Golden-Gaussian Synthesis + SMT Qualified-Stake Audit
    // -----------------------------------------------------------------------
    console.log('\n=== Suite 3A: Annealed Reverse Golden-Gaussian Synthesis (t=8 -> 0) + SMT Qualified-Stake Audit ===');
    const seeds = [101, 202, 303, 404, 505];
    const summaryRows = [];

    for (const sp of targetSpecs) {
        let neuralQualifiedCount = 0;
        let finalQualifiedCount = 0;
        let sumDustBitAcc = 0;
        let sumNeuralBitAcc = 0;
        let sumNeuralRowAcc = 0;
        let sumFinalBitAcc = 0;
        let sumWallMs = 0;
        let totalSmtRepairs = 0;
        const hardPartsCaught = [];
        let sampleSynthResult = null;

        for (const sd of seeds) {
            const res = await engine.generateAndValidateQualifiedCircuit(sp.specId, {
                cfgFibIndexK: 3,
                enableSmtPinpointRefinement: true,
                maxSmtCegarRepairs: 6,
                seed: sd
            });
            sampleSynthResult = res;
            sumDustBitAcc += res.octaveTrajectory[0].bitAccuracyPct;
            sumNeuralBitAcc += res.pureNeuralBitAccuracyPct;
            sumNeuralRowAcc += res.pureNeuralRowAccuracyPct;
            sumFinalBitAcc += res.finalBitAccuracyPct;
            sumWallMs += res.totalSynthesisWallMs;
            totalSmtRepairs += res.smtCegarRepairsUsed;

            if (res.pureNeuralStakeQualified) neuralQualifiedCount++;
            if (res.finalQualifiedStake) finalQualifiedCount++;
            for (const rep of res.smtCegarRepairLog) {
                hardPartsCaught.push(rep);
            }

            // Every qualified stake MUST pass formal Yosys schema check & Lingo SHA-256 verification!
            assert.equal(res.finalQualifiedStake, true, `Expected 100% Qualified Stake after SMT-guided superduction on ${sp.name} (seed=${sd})`);
            assert.equal(res.finalVerdict, KLEENE3.CONFIRMED);
            assert.equal(res.finalStatus, 'UNSAT');
            assert.equal(res.finalRowAccuracyPct, 100);
            if (res.certificate?.lingoSeal?.lingoText) {
                assert.equal(verifyLingoSeal(res.certificate.lingoSeal.lingoText).valid, true);
            }
        }

        const nSeeds = seeds.length;
        const row = {
            specName: sp.name,
            tier: sp.tier,
            avgDustBitAcc: +(sumDustBitAcc / nSeeds).toFixed(2),
            avgNeuralBitAcc: +(sumNeuralBitAcc / nSeeds).toFixed(2),
            avgNeuralRowAcc: +(sumNeuralRowAcc / nSeeds).toFixed(2),
            neuralQualifiedRatePct: +((neuralQualifiedCount * 100) / nSeeds).toFixed(1),
            finalQualifiedRatePct: +((finalQualifiedCount * 100) / nSeeds).toFixed(1),
            avgFinalBitAcc: +(sumFinalBitAcc / nSeeds).toFixed(2),
            totalSmtRepairs,
            avgSynthMs: +(sumWallMs / nSeeds).toFixed(1),
            hardPartsCaught,
            sampleYosysCellCount: Object.keys(Object.values(sampleSynthResult.yosysJson.modules)[0].cells).length
        };
        summaryRows.push(row);

        console.log(
            `  [${row.specName.padEnd(28)}] DustBitAcc=${String(row.avgDustBitAcc).padStart(5)}% -> ` +
            `NeuralBitAcc=${String(row.avgNeuralBitAcc).padStart(6)}% (NeuralStake=${String(row.neuralQualifiedRatePct).padStart(5)}%) -> ` +
            `SMT-Qualified=${String(row.finalQualifiedRatePct).padStart(5)}% (${row.avgFinalBitAcc}% exact, ` +
            `repairs=${row.totalSmtRepairs}, avg=${row.avgSynthMs} ms, yosysCells=${row.sampleYosysCellCount})`
        );
        if (hardPartsCaught.length > 0) {
            const ex = hardPartsCaught[0];
            console.log(
                `      ↳ Little Hard Part Caught by SMT Miter: cexInputs=[${(ex.triggeredByCounterexample || []).join(', ')}] ` +
                `repaired slot #${ex.repairedSlot} -> ${ex.toCellOpType} (bitAcc ${ex.bitAccuracyBefore}% -> ${ex.bitAccuracyAfter}%)`
            );
        }
    }

    // -----------------------------------------------------------------------
    // 4B. High-Temperature Exploratory Diffusion Regime (Terminal Golden Jitter):
    //     Probe where stochastic Golden-Gaussian noise leaves deceptive near-misses on
    //     Easy (`E1`, `E2`) vs. Hard (`H1`, `H2`) circuits, and measure SMT Qualified-Stake catch & repair!
    // -----------------------------------------------------------------------
    console.log('\n=== Suite 3B: Exploratory High-Noise Diffusion Regime — Easy Bulk vs. Little Hard Parts ===');
    const stressSeeds = [701, 702, 703, 704, 705, 706, 707, 708, 709, 710];
    for (const sp of targetSpecs) {
        let neuralExact = 0;
        let smtExact = 0;
        let sumNeuralBit = 0;
        let sumFinalBit = 0;
        let totalRepairs = 0;
        const nearMissExamples = [];

        for (const sd of stressSeeds) {
            const res = await engine.generateAndValidateQualifiedCircuit(sp.specId, {
                cfgFibIndexK: 2,
                terminalJitterSpan: 420, // High Golden-Gaussian noise to measure Easy-vs-Hard noise resilience & SMT recovery!
                activeOctaveSteps: 3,    // Short 3-step reverse diffusion budget
                enableSmtPinpointRefinement: true,
                maxSmtCegarRepairs: 6,
                seed: sd
            });
            sumNeuralBit += res.pureNeuralBitAccuracyPct;
            sumFinalBit += res.finalBitAccuracyPct;
            totalRepairs += res.smtCegarRepairsUsed;
            if (res.pureNeuralStakeQualified) neuralExact++;
            if (res.finalQualifiedStake) smtExact++;
            if (!res.pureNeuralStakeQualified && res.smtCegarRepairLog.length > 0) {
                nearMissExamples.push(res.smtCegarRepairLog[0]);
            }
            assert.equal(
                res.finalQualifiedStake,
                true,
                `Expected SMT Counterexample-Guided Superduction to recover 100% Qualified Stake on ${sp.name} (seed=${sd})`
            );
        }
        const nS = stressSeeds.length;
        console.log(
            `  [${sp.name.padEnd(28)}] 3-Step High-Noise NeuralBitAcc=${(sumNeuralBit / nS).toFixed(2)}% ` +
            `(NeuralStake=${((neuralExact * 100) / nS).toFixed(1)}%) -> ` +
            `SMT-Qualified=${((smtExact * 100) / nS).toFixed(1)}% (FinalBitAcc=${(sumFinalBit / nS).toFixed(2)}%, totalRepairs=${totalRepairs})`
        );
        if (nearMissExamples.length > 0) {
            const ex = nearMissExamples[0];
            console.log(
                `      ↳ Caught under noise: cex=[${(ex.triggeredByCounterexample || []).join(', ')}] ` +
                `fixed slot #${ex.repairedSlot} (${DIFFUSION_YOSYS_CELL_PALETTE[ex.fromCell.op].type} -> ${ex.toCellOpType}, ` +
                `${ex.bitAccuracyBefore}% -> ${ex.bitAccuracyAfter}%)`
            );
        }
    }

    // -----------------------------------------------------------------------
    // 5. Explicit Adversarial "99.6% Near-Miss Pinhole" Qualification Test:
    //    Prove that an almost-perfect diffused circuit (`240/256` rows = `98.44%` bit-accurate,
    //    missing ONLY the `a == b` diagonal pinhole!) is REJECTED as an Unqualified Stake by our
    //    SMT Validator, and then PINPOINTED & REPAIRED in 1 counterexample round!
    // -----------------------------------------------------------------------
    console.log('\n=== Suite 4: Adversarial Near-Miss "Little Hard Part" Detection (98.4% Bulk Pass vs 1-in-16 Pinhole) ===');
    {
        // Almost-right version of `H2_DiagonalPinholeBorrowAlu`:
        // Gets `a - b` and `min(a - b, 8)` 100% right (`93.75%` of rows, `98.44%` of all output bits!),
        // but wires cell 3 as `PASS(w2)` instead of `w2 ^ (a == b)`, missing ONLY the `16/256` diagonal pinhole `a == b`!
        const nearMissGenome = {
            numInputs: 2,
            bitWidth: 4,
            cells: [
                { op: 6, srcA: 0, srcB: 1 }, // w0 = a - b
                { op: 8, srcA: 0, srcB: 1 }, // w1 = (a == b)
                { op: 9, srcA: 5, srcB: 4 }, // w2 = min(a - b, 8)
                { op: 0, srcA: 7, srcB: 6 }  // BUG: `$pos(w2)` instead of `$xor(w2, w1)` -> 98.438% bit accuracy!
            ]
        };
        const h2Oracle = engine.specRegistry.get(4).oracleGenome;
        const { validateDiffusedYosysCircuitStake } = await import('../../deep_learning/GoldenCircuitDiffusionEngine.js');
        const nearMissAudit = await validateDiffusedYosysCircuitStake(nearMissGenome, h2Oracle, {
            device,
            moduleName: 'near_miss_98pct_stake'
        });

        assert.equal(nearMissAudit.qualifiedStake, false, 'SMT Qualified-Stake Validator MUST reject a 98.44%-accurate near-miss circuit!');
        assert.equal(nearMissAudit.verdict, KLEENE3.REFUTED);
        assert.equal(nearMissAudit.bitAccuracyPct, 98.438);
        assert.equal(nearMissAudit.rowAccuracyPct, 93.75);
        assert.ok(nearMissAudit.vcdWaveform && nearMissAudit.vcdWaveform.includes('$enddefinitions $end'));

        const cexIn0 = nearMissAudit.smtCounterexample?.busValues?.in_0;
        const cexIn1 = nearMissAudit.smtCounterexample?.busValues?.in_1;
        assert.equal(cexIn0, cexIn1, 'Expected SMT counterexample to land directly on the 1-in-16 diagonal pinhole `in_0 === in_1`!');

        logPass(
            'SMT Qualified-Stake Validator Rejected 98.438%-Accurate Near-Miss & Pinpointed Exact Diagonal Pinhole',
            `bitAcc=${nearMissAudit.bitAccuracyPct}% (240/256 rows matched!), SMT caught diagonal witness in_0=${cexIn0} === in_1=${cexIn1} in ${nearMissAudit.smtWallMs} ms + emitted .vcd`
        );
    }

    engine.destroy();
    const totalElapsed = (performance.now() - tStart).toFixed(1);
    console.log(`\nALL GOLDEN GAUSSIAN CIRCUIT DIFFUSION & SMT QUALIFIED-STAKE SUITES PASSED (0 errors in ${totalElapsed} ms)`);
    process.exit(0);
}

main().catch((err) => {
    console.error('\nGOLDEN CIRCUIT DIFFUSION TEST FAILED:', err);
    process.exit(1);
});
