#!/usr/bin/env node
/**
 * Numerak QCSP — Dynamic Ranges, Linear-Time Parastichy Chiral Separation & O(1) Incremental Test Suite
 *
 * Verifies:
 *   1. Theorem 1 exact scale-stationary focalization rate `computeExactFocalizationRate(N)`
 *   2. `dynamic_range` & `int_dynamic_range` out-of-bounds discovery + inward focal zoom on Dawn WebGPU
 *   3. 48-axis `Theta(P)` parastichy interaction shell, zero-pass warped/mirror seeding & chiral crossover elimination
 *   4. `Theta(P)` `certifyOptimalityFloor` & `O(1)` `stepIncrementalPerturbation` scaling invariance
 */

import assert from 'node:assert/strict';
import { getOrInitRuntime } from '../../runtime_init.js';
import {
    PHI,
    KLEENE3,
    computeExactFocalizationRate,
    buildParastichyInteractionShell,
    synthesizeGoldenWarpedLatticeSeeds,
    evalAsymmetricGoldenButterflyMetric,
    warpChoicesAsymmetricButterfly,
    snapChoicesConcaveNegativeSpaceRelief,
    optimizeChiralPortalSheetSequenceDP,
    measureEnantiomorphConsensus,
    parseGoldenProcessDSL,
    defineGoldenProcess,
    GoldenProcessRunner
} from '../../deep_learning/GoldenProcessSpec.js';

function buildMultiLayerRoutingSpec(numWires = 48, numTracks = 24) {
    const axes = [];
    const forbidEqual = [];
    for (let i = 0; i < numWires; i++) {
        axes.push({
            name: `w${i}`,
            topology: 'linear',
            scale: 'linear',
            channels: Array.from({ length: numTracks }, (_, c) => ({
                label: `t${c}`,
                numeric: c,
                patch: { [`w${i}`]: c }
            }))
        });
        if (i + 1 < numWires) {
            forbidEqual.push([`w${i}`, `w${i + 1}`]);
        }
    }

    const baseSpec = defineGoldenProcess({
        name: `MultiLayerWireRouting_${numWires}`,
        axes,
        constraints: { forbidEqual },
        verifiers: ['csp_collision', 'gpu_cpu_parity'],
        phases: [{ name: 'ChiralRoute', steps: 22, requireConfirmed: true }],
        evaluate: () => 0
    });
    const shell = buildParastichyInteractionShell(baseSpec);

    // Twisted pin targets: overall ascending bus with local pin-pair inversions (`2k` vs `2k+1`)
    // that force planar crossovers unless separated onto `+H` (even) and `-H` (odd) chiral sheets.
    const pinTargets = Array.from({ length: numWires }, (_, i) => {
        const base = Math.round((i * (numTracks - 3)) / Math.max(1, numWires - 1)) + 1;
        const twist = (i & 1) === 0 ? 1 : -1;
        return Math.max(0, Math.min(numTracks - 1, base + twist));
    });

    return defineGoldenProcess({
        name: `MultiLayerWireRouting_${numWires}`,
        axes,
        constraints: { forbidEqual },
        verifiers: ['csp_collision', 'gpu_cpu_parity'],
        phases: [{ name: 'ChiralRoute', steps: 22, requireConfirmed: true }],
        evaluate(cfg, { choices }) {
            let wireScore = 300.0;
            for (let i = 0; i < numWires; i++) {
                wireScore -= Math.abs(choices[i] - pinTargets[i]) * 0.55;
            }
            for (let ei = 0; ei < shell.edges.length; ei++) {
                const e = shell.edges[ei];
                const cu = choices[e.u] | 0;
                const cv = choices[e.v] | 0;
                if (e.hard && cu === cv) {
                    wireScore -= 20.0;
                } else if (((cu & 1) === (cv & 1)) && cu > cv) {
                    wireScore -= 3.5;
                }
            }
            return { primaryScore: wireScore, secondaryScore: 0, collapsed: false };
        }
    });
}

async function main() {
    const rt = await getOrInitRuntime({ silent: true });
    const device = rt?.device || null;
    console.log(`[QCSP-Upgrades] Dawn WebGPU device attached: ${Boolean(device)}`);

    // -----------------------------------------------------------------------
    // 1. Theorem 1 Exact Scale-Stationary Focalization Rate
    // -----------------------------------------------------------------------
    const invPhi = 1.0 / PHI;
    for (const N of [8, 13, 17, 32, 64]) {
        const focal = computeExactFocalizationRate(N);
        const contractedRatio = Math.pow((N - 2) / N, focal.nuStar);
        assert.ok(
            Math.abs(contractedRatio - invPhi) < 1e-12,
            `Expected ((N-2)/N)^nu* == 1/PHI for N=${N}, got ${contractedRatio}`
        );
        assert.ok(Math.abs(focal.exactStationaryFactor - invPhi) < 1e-12);
    }
    console.log('[PASS 1/4] Theorem 1 exact stationary focalization rate nu*(N) verified across N=8..64');

    // -----------------------------------------------------------------------
    // 2. Dynamic Ranges (`dynamic_range` & `int_dynamic_range`) Out-of-Bounds Discovery + Focal Zoom
    // -----------------------------------------------------------------------
    const dynDsl = `
        process OutOfBoundsDynamicTarget {
            solver { dynamicAdaptEvery: 2, maxBatchCandidates: 128 }
            axis x linear dynamic_range(0, 8, 17) minSpan=0.25
            axis y linear dynamic_range(-4, 4, 17) minSpan=0.25
            axis k linear int_dynamic_range(0, 10, 11)

            invariant target_window: abs(x - 42.5) <= 0.45 and abs(y + 18.25) <= 0.45 and k == 55

            let dist_sq = (x - 42.5) ^ 2 + (y + 18.25) ^ 2 + (k - 55) ^ 2
            objective 100.0 - dist_sq
            verify gpu_cpu_parity
            phase SeekAndFocalize steps=28 requireConfirmed=true
        }
    `;
    const dynSpec = parseGoldenProcessDSL(dynDsl);
    assert.equal(dynSpec.hasDynamicRanges, true);
    assert.equal(dynSpec.axes[0].dynamicRange, true);
    assert.equal(dynSpec.axes[2].integerSnap, true);

    const dynRunner = new GoldenProcessRunner(dynSpec, {
        device,
        seed: 2584,
        verifyGpuParityInline: true
    });
    const dynSummary = await dynRunner.runGPU({ batchSize: 4, targetCount: 96 });

    assert.equal(dynSummary.parityMismatches, 0, 'Expected zero GPU/CPU parity mismatches during online dynamic_range rescaling');
    if (device) {
        assert.equal(dynSummary.dslGpuActive, true, 'Expected pure-DSL process to compile onto GoldenDslBytecodeWebGPU');
        assert.ok(dynSummary.dslGpuCandidateEvals > 0, 'Expected full candidate pool evaluated on WebGPU');
        assert.ok(dynSummary.dslGpuDynamicAdapts > 0, 'Expected dynamic_range window updates executed on WebGPU');
        assert.ok(dynSummary.dslParityChecks > 0, 'Expected inline GPU/CPU bytecode & dynamic_range parity checks');
        assert.ok(
            dynSummary.dynamicRangeAdaptations.every((a) => a.executedOnWebGPU === true),
            'Expected all dynamic_range adaptations to run on WebGPU'
        );
    }
    assert.ok(dynSummary.bestConfirmed !== null, 'Expected CONFIRMED witness far outside initial dynamic_range box');
    const foundX = dynSummary.bestConfirmed.config.x;
    const foundY = dynSummary.bestConfirmed.config.y;
    const foundK = dynSummary.bestConfirmed.config.k;
    assert.ok(Math.abs(foundX - 42.5) <= 0.15, `Expected x focalized near 42.5, got ${foundX}`);
    assert.ok(Math.abs(foundY - (-18.25)) <= 0.15, `Expected y focalized near -18.25, got ${foundY}`);
    assert.equal(foundK, 55, `Expected integer dynamic range k == 55, got ${foundK}`);
    dynRunner.destroy();

    const modesSeen = new Set(dynSummary.dynamicRangeAdaptations.map((a) => a.mode));
    assert.ok(modesSeen.has('expand_high'), 'Expected outward upper-rim expansion on x/k');
    assert.ok(modesSeen.has('expand_low'), 'Expected outward lower-rim expansion on y');
    assert.ok(modesSeen.has('focalize_interior'), 'Expected Theorem-1 interior focalization once target captured');
    dynRunner.destroy();
    console.log(
        `[PASS 2/4] dynamic_range & int_dynamic_range discovered out-of-bounds target (x=${foundX.toFixed(4)}, y=${foundY.toFixed(4)}, k=${foundK}) with 0 GPU parity mismatches`
    );

    // -----------------------------------------------------------------------
    // 3. 48-Axis `Theta(P)` Parastichy Shell, Warped/Mirror Seeding & Chiral Crossover Coherence
    // -----------------------------------------------------------------------
    const spec12 = buildMultiLayerRoutingSpec(12, 20);
    const spec48 = buildMultiLayerRoutingSpec(48, 24);
    const shell12 = buildParastichyInteractionShell(spec12);
    const shell48 = buildParastichyInteractionShell(spec48);

    assert.ok(shell48.maxDegree <= 16, `Expected bounded parastichy degree <= 16, got ${shell48.maxDegree}`);
    assert.ok(
        shell48.edges.length <= 48 * 9,
        `Expected Theta(P) linear edge count on 48 axes, got ${shell48.edges.length}`
    );

    const warpedSeeds = synthesizeGoldenWarpedLatticeSeeds(spec48, { numSeeds: 6, seed: 1597 });
    assert.equal(warpedSeeds.length, 6);
    assert.equal(warpedSeeds[0].isMirrorInverted, false);
    assert.equal(warpedSeeds[1].isMirrorInverted, true);
    assert.equal(warpedSeeds[0].chiralSign, 1);
    assert.equal(warpedSeeds[1].chiralSign, -1);

    const runner48 = new GoldenProcessRunner(spec48, {
        device,
        seed: 4181,
        verifyGpuParityInline: true
    });
    // Baseline single-sheet knotted trajectory has heavy planar wire crossovers
    const scrambled = Array.from({ length: 48 }, (_, i) => (((47 - i) * 7) % 12) * 2);
    const scrambledCoherence = runner48.measureCrossoverCoherence(scrambled);

    const sum48 = await runner48.runGPU({ batchSize: 6, targetCount: 128 });
    assert.equal(sum48.parityMismatches, 0, 'Expected 0 GPU/CPU parity mismatches on 48-axis extended64 chiral lattice');
    assert.ok(sum48.bestConfirmed !== null, 'Expected CONFIRMED 48-axis routing witness');

    const routedCoherence = runner48.measureCrossoverCoherence(sum48.bestConfirmed.choices);
    assert.equal(routedCoherence.hardCollisions, 0, 'Expected zero hard track collisions');
    assert.ok(
        routedCoherence.coherence >= 0.88 && routedCoherence.coherence > scrambledCoherence.coherence + 0.25,
        `Expected high chiral crossover coherence (${routedCoherence.coherence.toFixed(4)}) >> scrambled (${scrambledCoherence.coherence.toFixed(4)})`
    );
    console.log(
        `[PASS 3/4] 48-axis Theta(P) parastichy + chiral separation achieved coherence=${(routedCoherence.coherence * 100).toFixed(2)}% (scrambled=${(scrambledCoherence.coherence * 100).toFixed(2)}%, edges=${shell48.edges.length}, parityMismatches=0)`
    );

    // -----------------------------------------------------------------------
    // 4. `Theta(P)` Optimality Floor Certificate & `O(1)` Incremental Perturbation
    // -----------------------------------------------------------------------
    const runner12 = new GoldenProcessRunner(spec12, { device, seed: 4181 });
    await runner12.runGPU({ batchSize: 4, targetCount: 96 });

    const cert12 = runner12.certifyOptimalityFloor();
    const cert48 = runner48.certifyOptimalityFloor();
    assert.equal(cert48.verdict, KLEENE3.CONFIRMED);
    assert.equal(cert48.linearComplexity, true);
    assert.ok(cert48.dualBound >= cert48.witnessScore - 1e-9);
    const certOpsRatio = cert48.opsCount / Math.max(1, cert12.opsCount);
    assert.ok(
        certOpsRatio < 7.5,
        `Expected Theta(P) linear scaling for certifyOptimalityFloor (P=48 vs P=12 ratio < 7.5, got ${certOpsRatio.toFixed(2)})`
    );

    const step12 = runner12.stepIncrementalPerturbation({ axis: 'w5', newChannel: 9 });
    const step48 = runner48.stepIncrementalPerturbation({ axis: 'w23', newChannel: 11 });
    assert.equal(step12.verdict, KLEENE3.CONFIRMED);
    assert.equal(step48.verdict, KLEENE3.CONFIRMED);
    assert.equal(step48.localStarClean, true);
    assert.ok(
        step48.incrementalOps <= step12.incrementalOps * 2.2 && step48.incrementalOps < 450,
        `Expected O(1) bounded star ops independent of P (P=12 ops=${step12.incrementalOps}, P=48 ops=${step48.incrementalOps})`
    );

    // Verify stepIncrementalPerturbation auto-slides dynamic_range when newValue exceeds current bounds
    const dynStepRunner = new GoldenProcessRunner(parseGoldenProcessDSL(`
        process LiveRangeSlide {
            axis load_mw linear dynamic_range(10, 50, 17)
            invariant positive_load: load_mw >= 0
            objective 100.0 - abs(load_mw - 125.0)
            phase Live steps=4 requireConfirmed=true
        }
    `), { seed: 987 });
    dynStepRunner.runSync({ batchSize: 4 });
    const livePert = dynStepRunner.stepIncrementalPerturbation({ axis: 'load_mw', newValue: 125.0 });
    assert.equal(livePert.verdict, KLEENE3.CONFIRMED);
    assert.ok(
        Math.abs(livePert.config.load_mw - 125.0) <= 2.0,
        `Expected dynamic_range to auto-slide onto out-of-range perturbation 125.0, got ${livePert.config.load_mw}`
    );

    // -----------------------------------------------------------------------
    // 5. Phase-22 `O(P)` Cyclic Viterbi Double-Cover Portal DP & Enantiomorph Consensus
    // -----------------------------------------------------------------------
    const M_RING = 10;
    const ringEdgeCost = (u, sigU, v, sigV) => {
        const basePlus = Math.sin((u + 1) * 1.37 + v * 0.61) * 2.0 + 3.0;
        const baseMinus = Math.cos((u + 1) * 1.13 - v * 0.79) * 2.0 + 3.0;
        if (sigU === sigV) return sigU > 0 ? basePlus : baseMinus;
        return 0.68 * Math.min(basePlus, baseMinus) + 0.32 * 0.5 * (basePlus + baseMinus) + 0.25;
    };
    const viterbiRing = optimizeChiralPortalSheetSequenceDP(M_RING, ringEdgeCost);
    let exactBest = Infinity;
    for (let mask = 0; mask < (1 << M_RING); mask++) {
        let eSum = 0;
        for (let k = 0; k < M_RING; k++) {
            const sU = ((mask >> k) & 1) ? -1 : 1;
            const sV = ((mask >> ((k + 1) % M_RING)) & 1) ? -1 : 1;
            eSum += ringEdgeCost(k, sU, (k + 1) % M_RING, sV);
        }
        if (eSum < exactBest) exactBest = eSum;
    }
    assert.ok(
        Math.abs(viterbiRing.totalEnergy - exactBest) < 1e-11,
        `Expected O(P) Viterbi portal DP (${viterbiRing.totalEnergy}) == exact 2^10 optimum (${exactBest})`
    );
    assert.equal(viterbiRing.evenPortalParity, true, 'Expected even topological portal parity on closed ring');

    const portal48 = runner48.optimizePortalSheetsDP(scrambled);
    assert.equal(portal48.evenPortalParity, true, 'Expected 2k even portal crossings on 48-axis closed ring');
    assert.ok(
        portal48.crossoverCoherence > scrambledCoherence.coherence + 0.20,
        `Expected single O(P) Viterbi portal pass (${portal48.crossoverCoherence.toFixed(4)}) to jump coherence over single-sheet (${scrambledCoherence.coherence.toFixed(4)})`
    );

    const cons48 = measureEnantiomorphConsensus(warpedSeeds[0].choices, warpedSeeds[1].choices);
    assert.ok(cons48.pocketAxes.length > 0, 'Expected O(3)->SO(3) broken-symmetry enantiomorph seeds to diverge on pocket axes');
    if (sum48.eliteBank.length >= 2) {
        const recomb = runner48.recombineEnantiomorphConsensus(
            sum48.eliteBank[0].choices,
            sum48.eliteBank[1].choices
        );
        assert.equal(recomb.verdict, KLEENE3.CONFIRMED);
    }

    // -----------------------------------------------------------------------
    // 6. Asymmetric Golden Butterfly & Signed Concave Negative-Space Relief
    // -----------------------------------------------------------------------
    const bflyEqPlus = evalAsymmetricGoldenButterflyMetric(0.0, 0.5, {
        lamA: 0.0,
        lamB: 0.0,
        asymSkew: 1.0,
        chirality: 1.0,
        ringAmp: 0.0
    });
    const bflyEqMinus = evalAsymmetricGoldenButterflyMetric(0.0, 0.5, {
        lamA: 0.0,
        lamB: 0.0,
        asymSkew: 1.0,
        chirality: -1.0,
        ringAmp: 0.0
    });
    // At equator `theta = pi / 2`, `2 * atan(phi) + 2 * atan(phi^-1) === pi` (`phi : 1` lobe split)
    assert.ok(
        Math.abs((bflyEqPlus.thetaGolden + bflyEqMinus.thetaGolden) - Math.PI) < 1e-12,
        'Expected dextro + laevo asymmetric butterfly wing angles to partition pi at equator'
    );
    assert.ok(
        bflyEqPlus.thetaGolden > Math.PI * 0.55 && bflyEqMinus.thetaGolden < Math.PI * 0.45,
        'Expected O(3)->SO(3) asymmetric butterfly wing split (phi : 1 vs 1 : phi)'
    );

    const warpedPlus = runner48.warpAsymmetricButterfly(scrambled, { chirality: 1.0 });
    const warpedMinus = runner48.warpAsymmetricButterfly(scrambled, { chirality: -1.0 });
    assert.equal(warpedPlus.length, 48);
    assert.notDeepEqual(warpedPlus, warpedMinus, 'Expected +1 and -1 asymmetric butterfly wings to produce distinct chiral states');

    // Colliding / crossed state snapped via Signed Dual-Torus Concave Negative-Space Relief
    const colliding48 = Array.from({ length: 48 }, (_, p) => ((23 - (p >> 1)) % 24));
    const relief48 = runner48.snapConcaveRelief(colliding48);
    assert.ok(relief48.concaveCount > 0, 'Expected crowded frustrated axes to snap into -0.85 concave negative-space pockets');
    let collidingHard = 0;
    let reliefHard = 0;
    for (let i = 0; i < 47; i++) {
        if (colliding48[i] === colliding48[i + 1]) collidingHard++;
        if (relief48.choices[i] === relief48.choices[i + 1]) reliefHard++;
    }
    assert.ok(
        collidingHard > 0 && reliefHard === 0,
        `Expected concave negative-space relief to clear all ${collidingHard} adjacent collisions, got ${reliefHard}`
    );

    // -----------------------------------------------------------------------
    // 7. Pure DSL `verify non_crossing` & `verify non crossing` on Compact 10-Wire Twisted Bus
    // -----------------------------------------------------------------------
    const nonCrossDsl = parseGoldenProcessDSL(`
        process CompactTwistedBus {
            axis w0 linear range(0, 15, 16)
            axis w1 linear range(0, 15, 16)
            axis w2 linear range(0, 15, 16)
            axis w3 linear range(0, 15, 16)
            axis w4 linear range(0, 15, 16)
            axis w5 linear range(0, 15, 16)
            axis w6 linear range(0, 15, 16)
            axis w7 linear range(0, 15, 16)
            axis w8 linear range(0, 15, 16)
            axis w9 linear range(0, 15, 16)

            forbid_equal w0 w1
            forbid_equal w1 w2
            forbid_equal w2 w3
            forbid_equal w3 w4
            forbid_equal w4 w5
            forbid_equal w5 w6
            forbid_equal w6 w7
            forbid_equal w7 w8
            forbid_equal w8 w9

            objective 200 - abs(w0 - 14) - abs(w1 - 12) - abs(w2 - 10) - abs(w3 - 9) - abs(w4 - 8) - abs(w5 - 7) - abs(w6 - 5) - abs(w7 - 4) - abs(w8 - 2) - abs(w9 - 1)
            verify non crossing
            phase Route10 steps=14 requireConfirmed=true
        }
    `);
    assert.equal(nonCrossDsl.hasNonCrossing, true, 'Expected verify non crossing to set spec.hasNonCrossing = true');
    const ncRunner = new GoldenProcessRunner(nonCrossDsl, { device, seed: 2584, verifyGpuParityInline: true });
    const ncSummary = await ncRunner.runGPU({ batchSize: 8, targetCount: 128 });
    assert.ok(ncSummary.bestConfirmed !== null, 'Expected pure DSL verify non crossing to produce CONFIRMED witness');
    assert.equal(ncSummary.parityMismatches, 0);
    const ncCoh = ncRunner.measureCrossoverCoherence(ncSummary.bestConfirmed.choices);
    assert.equal(ncCoh.crossingEdges, 0, `Expected 0 crossing edges on CONFIRMED verify non crossing witness, got ${ncCoh.crossingEdges}`);
    assert.equal(ncCoh.coherence, 1.0, `Expected 100% non-crossing coherence, got ${ncCoh.coherence}`);

    // -----------------------------------------------------------------------
    // 8. Pure-Integer WebGPU DSL Bytecode VM (`qcsp_dsl_bytecode_eval`) & In-Place DynamicRange (`qcsp_adapt_dynamic_range`)
    // -----------------------------------------------------------------------
    const fullOpcodeDsl = parseGoldenProcessDSL(`
        process FullGpuBytecodeTranscendentalSuite {
            solver { dynamicAdaptEvery: 2, maxBatchCandidates: 128 }
            axis u linear dynamic_range(0.5, 2.5, 17) minSpan=0.20
            axis th periodic range(0.0, TWO_PI, 16)
            axis m linear values(1, 2, 3, 5, 8, 13)

            invariant pos_band: u >= 0.4 and bit_xor(m, ch(m)) >= 0
            collar smooth_collar penalty=6: golden_sinh(u - 1.0) <= 4.0 and tanh(u) > 0.2

            let g_term = glog(gexp(u * 0.5)) + psig(u - PHI) + sigmag(u - 1.0)
            let trig_term = cos(th) + sin(th * 0.5) + sqrt(abs(u)) + exp(-abs(u - PHI)) + log(u + 1.0)
            let disc_term = (bit_and(m, 7) + bit_or(m, 2) - floor(u) + ceil(u * 0.5) + round(u)) * 0.1
            let cyc_term = cyc_dist(th, GOLDEN_ANGLE, TWO_PI)

            objective 80.0 - 12.0 * ((u - PHI) ^ 2) - 4.0 * cyc_term + g_term + trig_term + disc_term
            secondary g_term - cyc_term
            verify gpu_cpu_parity
            verify attractor_stability(maxDrop=35.0, penalty=8)
            phase SolveGpuBytecode steps=12 requireConfirmed=true
        }
    `);
    const bcRunner = new GoldenProcessRunner(fullOpcodeDsl, {
        device,
        seed: 1597,
        verifyGpuParityInline: true
    });
    const bcSummary = await bcRunner.runGPU({ batchSize: 4, targetCount: 128 });
    assert.equal(bcSummary.parityMismatches, 0, 'Expected 0-bit GPU/CPU parity mismatches across full transcendental bytecode suite');
    assert.ok(bcSummary.bestConfirmed !== null, 'Expected CONFIRMED witness on FullGpuBytecodeTranscendentalSuite');
    if (device) {
        assert.equal(bcSummary.dslGpuActive, true);
        assert.ok(bcSummary.dslGpuCandidateEvals >= 12 * 64);
        assert.ok(bcSummary.dslParityChecks >= 12);
    }

    runner12.destroy();
    runner48.destroy();
    dynStepRunner.destroy();
    ncRunner.destroy();
    bcRunner.destroy();
    console.log(
        `[PASS 4/8] Theta(P) certifyOptimalityFloor (ops48/ops12=${certOpsRatio.toFixed(2)}x) & O(1) stepIncrementalPerturbation (ops12=${step12.incrementalOps}, ops48=${step48.incrementalOps}) verified`
    );
    console.log(
        `[PASS 5/8] O(P) Viterbi double-cover portal DP matched exact 2^10 optimum (err=${Math.abs(viterbiRing.totalEnergy - exactBest).toExponential(2)}, portals=${portal48.portalCrossings} even, coherence=${(portal48.crossoverCoherence * 100).toFixed(2)}%)`
    );
    console.log(
        `[PASS 6/8] Asymmetric Golden Butterfly (theta+=${bflyEqPlus.thetaGolden.toFixed(4)}, theta-=${bflyEqMinus.thetaGolden.toFixed(4)}) & Concave Negative-Space Relief (concave=${relief48.concaveCount}/48, collisions ${collidingHard}->${reliefHard}) verified`
    );
    console.log(
        `[PASS 7/8] Pure DSL 'verify non crossing' on 10-wire twisted bus CONFIRMED with 0 crossings (coherence=${(ncCoh.coherence * 100).toFixed(1)}%, score=${ncSummary.bestConfirmed.primaryScore})`
    );
    console.log(
        `[PASS 8/8] WebGPU DSL Bytecode VM & DynamicRange Adapter verified (${bcSummary.dslGpuCandidateEvals} GPU evals, ${dynSummary.dslGpuDynamicAdapts} GPU window adapts, parityMismatches=0)`
    );
    console.log('ALL QCSP WEBGPU DSL BYTECODE, DYNAMIC RANGE, VERIFY NON-CROSSING, ASYMMETRIC BUTTERFLY & CONCAVE RELIEF TESTS PASSED');
}

main().catch((err) => {
    console.error(err);
    process.exit(1);
});
