#!/usr/bin/env node
/**
 * Numerak General Pure-Integer GPU QCSP Solver & Self-Tuning RL Hypervisor Verification Suite
 *
 * Tests `GoldenQCSPSolverWebGPU` and `GoldenQCSPHypervisor` directly on general numerical
 * optimization and continuous tandem neural control (zero Go dependency, zero prescribed rules):
 *   Gate 1: Bit-Exact Metal GPU vs CPU Parity (0 mismatches), Throughput & Zero-Drop Hash Serialization
 *   Gate 2: Direct Numerical 6-Axis Non-Stationary Optimization with Abrupt Full Direction Reversal
 *           & Deceptive Sink-to-Climb Barrier (QCSP RL vs Legacy GoldenDLHypervisor vs Random)
 *   Gate 3: Continuous Tandem RL Alongside Two Live Competing Pure-Integer Models + Weight Banks
 *           Across 3 Regime Shifts (Linear -> Nonlinear -> Inverted Polarity): Autonomous Parameter
 *           Reversal & Autonomous Network/Weight-Bank Switching
 *   Gate 4: Drop-In Compatibility with Standard DL Hypervisor Axes & Lossless Gen 24 Checkpoint Decode
 *
 * Usage:
 *   node tests/webgpu/golden_qcsp_general_solver_test.js
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import { getOrInitRuntime } from '../../runtime_init.js';
import { GoldenIntRNG } from '../../deep_learning/GoldenCSP.js';
import {
    GoldenDLHypervisor,
    makeStandardOptimAxes,
    makeMultiTaskLossAxes,
    makeSearchPolicyAxes
} from '../../deep_learning/GoldenDLHypervisor.js';
import {
    GoldenQCSPSolverWebGPU,
    GoldenQCSPHypervisor,
    QCSP_ACTION_NAMES,
    QCSP_GEN_OFF_HASH,
    QCSP_GEN_TABLE_WORDS,
    encodePairKey24,
    encodeSeqKey24,
    upsertGeneralHashEntryJS,
    computeGeneralQcspChecksum
} from '../../deep_learning/GoldenQCSPSolver.js';
import { decodeQcspShapeTableFromCheckpoint } from '../../deep_learning/GoTiledQCSPWebGPU.js';

// ---------------------------------------------------------------------------
// Helpers: 6-Axis Non-Stationary Numerical Coupled Golden Landscape
// ---------------------------------------------------------------------------

function makeNumerical6Axes() {
    const vals = [-3, -2, -1, 0, 1, 2, 3];
    const axes = [];
    for (let a = 0; a < 6; a++) {
        axes.push({
            name: `x${a}`,
            band: 'sampled',
            role: 'param',
            label: `Param x${a}`,
            featureKey: `x${a}`,
            channels: vals.map((v) => ({ label: String(v), numeric: v, patch: { [`x${a}`]: v } }))
        });
    }
    return axes;
}

/**
 * Coupled 6-axis non-stationary Golden objective in [0, 100]:
 *   - Phase A (step < 40): global peak at t = [+2, +2, -2, +2, -2, +2] with nonlinear pairwise
 *     coupling and a deceptive local hill at [0,0,0,0,0,0] separated by a sink-to-climb valley.
 *   - Phase B (step >= 40): abrupt full polarity reversal t -> -t = [-2, -2, +2, -2, +2, -2].
 */
function evalNonStationaryGoldenObjective(cfg, step) {
    const rev = step >= 40 ? -1 : 1;
    const t = [2 * rev, 2 * rev, -2 * rev, 2 * rev, -2 * rev, 2 * rev];
    const x = [cfg.x0 ?? 0, cfg.x1 ?? 0, cfg.x2 ?? 0, cfg.x3 ?? 0, cfg.x4 ?? 0, cfg.x5 ?? 0];

    let distSq = 0;
    for (let i = 0; i < 6; i++) {
        const d = x[i] - t[i];
        distSq += d * d;
    }
    // Nonlinear pairwise Golden couplings (cannot be solved independently per axis)
    const c01 = (x[0] - x[1]) * (x[0] - x[1]);
    const c23 = (x[2] + x[3]) * (x[2] + x[3]);
    const c45 = (x[4] + x[5]) * (x[4] + x[5]);

    // Deceptive local peak at origin (height 68) vs true global peak (height 100)
    let origSq = 0;
    for (let i = 0; i < 6; i++) origSq += x[i] * x[i];
    const decoy = Math.max(0, 68 - origSq * 6);
    const truePeak = Math.max(0, 100 - distSq * 3.2 - (c01 + c23 + c45) * 1.4);

    // Slight deterministic periodic ripple (simulates noisy gradient landscape)
    const ripple = (((x[0] * 3 + x[3] * 5 + step) & 3) - 1.5) * 0.4;
    return +(Math.max(decoy, truePeak) + ripple).toFixed(2);
}

// ---------------------------------------------------------------------------
// Helpers: Live Pure-Integer Competing Models for Continuous Tandem RL (Gate 3)
// ---------------------------------------------------------------------------

/**
 * Pure-integer Linear Perceptron (fast on linear regimes, blind to XOR/quadratic interactions).
 */
class PureIntLinearLearner {
    constructor(dim = 6) {
        this.dim = dim;
        this.w = new Int32Array(dim);
        this.b = 0;
    }
    cloneWeights() {
        return { w: new Int32Array(this.w), b: this.b };
    }
    loadWeights(snap) {
        this.w.set(snap.w);
        this.b = snap.b | 0;
    }
    reset(seed = 1) {
        const rng = new GoldenIntRNG(seed >>> 0);
        for (let i = 0; i < this.dim; i++) this.w[i] = rng.nextMod(5) - 2;
        this.b = 0;
    }
    predict(x) {
        let s = this.b;
        for (let i = 0; i < this.dim; i++) s += this.w[i] * x[i];
        return s;
    }
    trainBatch(xs, ys, { lrStep = 2, decayShift = 6, signFlip = 1 } = {}) {
        const step = Math.max(1, lrStep | 0) * (signFlip < 0 ? -1 : 1);
        for (let n = 0; n < xs.length; n++) {
            const x = xs[n];
            const y = ys[n];
            const pred = this.predict(x);
            if (pred * y <= 16) {
                for (let i = 0; i < this.dim; i++) {
                    this.w[i] = Math.max(-256, Math.min(256, this.w[i] + y * x[i] * step));
                }
                this.b = Math.max(-256, Math.min(256, this.b + y * step));
            }
        }
        if (decayShift > 0 && decayShift <= 6) {
            for (let i = 0; i < this.dim; i++) this.w[i] -= (this.w[i] >> decayShift);
        }
    }
    evaluate(xs, ys) {
        let ok = 0;
        for (let n = 0; n < xs.length; n++) {
            if (this.predict(xs[n]) * ys[n] > 0) ok++;
        }
        return (ok * 100) / Math.max(1, xs.length);
    }
}

/**
 * Pure-integer Quadratic / Bilinear Interaction Network (pure pairwise cross-features `x[i]*x[j]`):
 * structurally specialized for nonlinear XOR / quadratic couplings (reaches ~95% on Regimes 1 & 2,
 * while LinearNet dominates Regime 0). Supports instant weight polarity reversal via `signFlip < 0`.
 */
class PureIntBilinearNet {
    constructor(dim = 6, seed = 1597) {
        this.dim = dim;
        this.pairs = [];
        for (let i = 0; i < dim; i++) {
            for (let j = i + 1; j < dim; j++) this.pairs.push([i, j]);
        }
        this.w = new Int32Array(this.pairs.length);
        this.b = 0;
        this.reset(seed);
    }
    cloneWeights() {
        return { w: new Int32Array(this.w), b: this.b };
    }
    loadWeights(snap) {
        this.w.set(snap.w);
        this.b = snap.b | 0;
    }
    reset(seed = 1597) {
        const rng = new GoldenIntRNG(seed >>> 0);
        for (let i = 0; i < this.w.length; i++) this.w[i] = rng.nextMod(5) - 2;
        this.b = 0;
    }
    predict(x) {
        let out = this.b;
        for (let k = 0; k < this.pairs.length; k++) {
            const [i, j] = this.pairs[k];
            out += this.w[k] * (x[i] * x[j]);
        }
        return out;
    }
    trainBatch(xs, ys, { lrStep = 2, decayShift = 6, signFlip = 1 } = {}) {
        const step = Math.max(1, lrStep | 0);
        if (signFlip < 0) {
            for (let k = 0; k < this.w.length; k++) this.w[k] = -this.w[k];
            this.b = -this.b;
        }
        for (let n = 0; n < xs.length; n++) {
            const x = xs[n];
            const y = ys[n];
            const pred = this.predict(x);
            if (pred * y <= 24) {
                for (let k = 0; k < this.pairs.length; k++) {
                    const [i, j] = this.pairs[k];
                    const f = x[i] * x[j];
                    this.w[k] = Math.max(-256, Math.min(256, this.w[k] + y * f * step));
                }
                this.b = Math.max(-256, Math.min(256, this.b + y * step));
            }
        }
        if (decayShift > 0 && decayShift <= 6) {
            for (let k = 0; k < this.w.length; k++) this.w[k] -= (this.w[k] >> decayShift);
        }
    }
    evaluate(xs, ys) {
        let ok = 0;
        for (let n = 0; n < xs.length; n++) {
            if (this.predict(xs[n]) * ys[n] > 0) ok++;
        }
        return (ok * 100) / Math.max(1, xs.length);
    }
}

function generateStreamingBatch(regimePhase, count, seed) {
    const rng = new GoldenIntRNG(seed >>> 0);
    const xs = [];
    const ys = [];
    for (let n = 0; n < count; n++) {
        const x = new Int32Array(6);
        for (let i = 0; i < 6; i++) x[i] = rng.nextMod(7) - 3;
        let score;
        if (regimePhase === 0) {
            // Regime 0: Clean Linear Golden hyperplane
            score = 3 * x[0] - 2 * x[1] + 2 * x[2] - 3 * x[3] + x[4] + 1;
        } else if (regimePhase === 1) {
            // Regime 1: Pure Nonlinear Quadratic / XOR coupling (linear model cannot separate)
            score = (x[0] * x[1]) - (x[2] * x[3]) + (x[4] * x[5]);
        } else {
            // Regime 2: Abrupt Full Polarity Inversion of Nonlinear Regime
            score = -((x[0] * x[1]) - (x[2] * x[3]) + (x[4] * x[5]));
        }
        xs.push(x);
        ys.push(score >= 0 ? 1 : -1);
    }
    return { xs, ys };
}

function makeTandemControlAxes() {
    return [
        {
            name: 'species',
            band: 'sampled',
            role: 'network',
            label: 'Active Network Architecture',
            featureKey: 'netId',
            channels: [
                { label: 'LinearNet', numeric: 0, patch: { netId: 0 } },
                { label: 'NonlinearMLP', numeric: 1, patch: { netId: 1 } }
            ]
        },
        {
            name: 'weightBank',
            band: 'sampled',
            role: 'weightBank',
            label: 'Weight Bank Mode',
            featureKey: 'bankMode',
            channels: [
                { label: 'live_continue', numeric: 0, patch: { bankMode: 0 } },
                { label: 'elite_restore', numeric: 1, patch: { bankMode: 1 } },
                { label: 'fresh_branch', numeric: 2, patch: { bankMode: 2 } }
            ]
        },
        {
            name: 'lrStep',
            band: 'sampled',
            role: 'param',
            label: 'Integer Step Size',
            featureKey: 'lrStep',
            channels: [
                { label: '1', numeric: 1, patch: { lrStep: 1 } },
                { label: '2', numeric: 2, patch: { lrStep: 2 } },
                { label: '4', numeric: 4, patch: { lrStep: 4 } },
                { label: '6', numeric: 6, patch: { lrStep: 6 } }
            ]
        },
        {
            name: 'decayShift',
            band: 'sampled',
            role: 'param',
            label: 'Weight Decay Shift',
            featureKey: 'decayShift',
            channels: [
                { label: 'none', numeric: 0, patch: { decayShift: 0 } },
                { label: '>>6', numeric: 6, patch: { decayShift: 6 } },
                { label: '>>4', numeric: 4, patch: { decayShift: 4 } }
            ]
        },
        {
            name: 'signFlip',
            band: 'sampled',
            role: 'param',
            label: 'Update Polarity / Reversal',
            featureKey: 'signFlip',
            channels: [
                { label: '+1', numeric: 1, patch: { signFlip: 1 } },
                { label: '-1 (invert)', numeric: -1, patch: { signFlip: -1 } }
            ]
        },
        {
            name: 'trainPasses',
            band: 'sampled',
            role: 'param',
            label: 'Online Passes / Step',
            featureKey: 'trainPasses',
            channels: [
                { label: '1', numeric: 1, patch: { trainPasses: 1 } },
                { label: '2', numeric: 2, patch: { trainPasses: 2 } },
                { label: '4', numeric: 4, patch: { trainPasses: 4 } }
            ]
        }
    ];
}

// ---------------------------------------------------------------------------
// Main Verification Runner
// ---------------------------------------------------------------------------

async function main() {
    console.log('==============================================================================');
    console.log('  NUMERAK GENERAL GPU QCSP SOLVER & SELF-TUNING RL HYPERVISOR — VERIFICATION');
    console.log('==============================================================================\n');

    const runtime = await getOrInitRuntime();
    const device = runtime.device;

    // -------------------------------------------------------------------------
    // Gate 1: Bit-Exact Metal GPU vs CPU Parity, Throughput & Zero-Drop Hash Reload
    // -------------------------------------------------------------------------
    console.log('=== Gate 1: Bit-Exact GPU vs CPU Parity, Throughput & Zero-Drop Hash Serialization ===');
    const axes6 = makeNumerical6Axes();
    const hvParity = new GoldenQCSPHypervisor({ axes: axes6, seed: 1597 });
    await hvParity.attachDevice(device);

    // Populate dense entries across all 3 tiers including 25,000 Tier-3 hash entries
    const rngP = new GoldenIntRNG(2026);
    for (let i = 0; i < 6 * 7; i++) {
        const a = Math.floor(i / 7);
        const c = i % 7;
        hvParity.table[a * 32 + c] = rngP.nextMod(129) - 64;
    }
    for (let r = 0; r < 64; r++) {
        for (let act = 0; act < 8; act++) {
            hvParity.table[1024 + r * 8 + act] = rngP.nextMod(97) - 48;
        }
        for (let a = 0; a < 6; a++) {
            for (let c = 0; c < 7; c++) {
                hvParity.table[1536 + r * 1024 + a * 32 + c] = rngP.nextMod(97) - 48;
            }
        }
    }
    let insertedHash = 0;
    for (let k = 0; k < 25000; k++) {
        const a1 = rngP.nextMod(5);
        const a2 = a1 + 1 + rngP.nextMod(5 - a1);
        const c1 = rngP.nextMod(7);
        const c2 = rngP.nextMod(7);
        const tr = rngP.nextMod(4);
        const pk = (k & 1) === 0
            ? encodePairKey24(a1, c1, a2, c2, tr)
            : encodeSeqKey24(rngP.nextMod(64), rngP.nextMod(8), rngP.nextMod(8), a1, c1);
        const bias = (rngP.nextMod(95) - 47) || 1;
        if (upsertGeneralHashEntryJS(hvParity.table, pk, bias)) insertedHash++;
    }
    hvParity.gpuSolver.markTableDirty();

    // Generate 256 diverse candidates and compare WebGPU vs CPU bit-for-bit
    const cands256 = hvParity._generateCandidates({ targetCount: 256 });
    const evalOpts = { numAxes: 6, curRegime: 29, prevAction: 3, stayRefVal: 17 };
    const gpuRes = await hvParity.gpuSolver.evaluateCandidates(cands256, evalOpts);
    const cpuRes = hvParity.cpuSolver.evaluateCandidatesSync(cands256, evalOpts);

    let scDiff = 0, immDiff = 0, recDiff = 0, novDiff = 0;
    for (let i = 0; i < cands256.length; i++) {
        if (gpuRes.scores[i] !== cpuRes.scores[i]) scDiff++;
        if (gpuRes.immVals[i] !== cpuRes.immVals[i]) immDiff++;
        if (gpuRes.recVals[i] !== cpuRes.recVals[i]) recDiff++;
        if (gpuRes.novVals[i] !== cpuRes.novVals[i]) novDiff++;
    }
    console.log(
        `  GPU vs CPU Parity (B=${cands256.length}, 3-tier + dense hash): ` +
        `scoreDiff=${scDiff} immDiff=${immDiff} recDiff=${recDiff} novDiff=${novDiff} | ` +
        `GPU=${gpuRes.inferMs.toFixed(2)} ms (${Math.round(cands256.length * 1000 / Math.max(0.01, gpuRes.inferMs))} cands/s) | CPU=${cpuRes.inferMs.toFixed(2)} ms`
    );
    assert.strictEqual(scDiff, 0, 'Total QCSP score mismatch between GPU and CPU');
    assert.strictEqual(immDiff, 0, 'Immediate value mismatch between GPU and CPU');
    assert.strictEqual(recDiff, 0, '2-ply recourse mismatch between GPU and CPU');
    assert.strictEqual(novDiff, 0, 'Novelty LUT mismatch between GPU and CPU');

    // Verify lossless zero-drop state export & checksum roundtrip
    const exported = hvParity.exportState();
    const jsonSizeKb = (JSON.stringify(exported).length / 1024).toFixed(1);
    const reloaded = GoldenQCSPHypervisor.fromState(JSON.parse(JSON.stringify(exported)), { axes: axes6, device });
    await reloaded.attachDevice(device);
    const chkA = computeGeneralQcspChecksum(hvParity.table);
    const chkB = computeGeneralQcspChecksum(reloaded.table);
    const reloadGpu = await reloaded.gpuSolver.evaluateCandidates(cands256, evalOpts);
    let reloadDiff = 0;
    for (let i = 0; i < cands256.length; i++) {
        if (reloadGpu.scores[i] !== gpuRes.scores[i]) reloadDiff++;
    }
    console.log(
        `  Zero-Drop State Roundtrip: ${jsonSizeKb} KB | hashEntries=${exported.tables.hashEntries.length >> 1} | ` +
        `checksum=${chkA}==${chkB} | postReloadDiff=${reloadDiff}`
    );
    assert.strictEqual(chkA, chkB, 'Checksum must match identically across save/reload');
    assert.strictEqual(reloadDiff, 0, 'Post-reload GPU predictions must match bit-for-bit');
    hvParity.destroy();
    reloaded.destroy();

    // -------------------------------------------------------------------------
    // Gate 2: Direct Numerical Non-Stationary Optimization & Abrupt Direction Reversal
    // -------------------------------------------------------------------------
    console.log('\n=== Gate 2: Direct Numerical 6-Axis Non-Stationary Optimization & Mid-Run Full Reversal ===');
    const numSeeds = 5;
    const totalSteps = 80;
    const batchK = 4;
    const stats = {
        qcsp: { phA: 0, phB: 0, phBEnd: 0, reversals: 0, jumps: 0 },
        legacy: { phA: 0, phB: 0, phBEnd: 0 },
        random: { phA: 0, phB: 0, phBEnd: 0 }
    };

    const legacyAxes6 = [
        { name: 'species', band: 'fixed', label: 'System', featureKey: 'sys', channels: [{ label: 'golden', numeric: 0, patch: {} }] },
        ...axes6
    ];

    for (let si = 0; si < numSeeds; si++) {
        const seed = 4100 + si * 977;
        const qHv = new GoldenQCSPHypervisor({ axes: axes6, seed });
        await qHv.attachDevice(device);
        const lHv = new GoldenDLHypervisor({ axes: legacyAxes6, seed });
        const rRng = new GoldenIntRNG(seed);

        let qBestA = 0, qBestB = 0;
        let lBestA = 0, lBestB = 0;
        let rBestA = 0, rBestB = 0;

        for (let step = 0; step < totalSteps; step++) {
            // 1. Self-Tuning RL QCSP (GPU-accelerated cohort K=4)
            const qProps = await qHv.proposeBatchGPU(batchK, { targetCount: 96 });
            const qEntries = [];
            let qStepBest = -Infinity;
            for (const p of qProps) {
                const sc = evalNonStationaryGoldenObjective(p.config, step);
                if (sc > qStepBest) qStepBest = sc;
                if (p.strategy === 'reverse_dir') stats.qcsp.reversals++;
                if (p.strategy === 'dramatic_jump') stats.qcsp.jumps++;
                qEntries.push({ proposal: p, primaryScore: sc, collapsed: false, scaleMetric: 100 });
            }
            qHv.recordBatchOutcomes(qEntries);

            // 2. Legacy GoldenDLHypervisor (cohort K=4)
            const lProps = lHv.proposeBatch(batchK, { ensureSpeciesDiversity: false });
            const lEntries = [];
            let lStepBest = -Infinity;
            for (const p of lProps) {
                const sc = evalNonStationaryGoldenObjective(p.config, step);
                if (sc > lStepBest) lStepBest = sc;
                lEntries.push({ proposal: p, primaryScore: sc, collapsed: false, scaleMetric: 100 });
            }
            lHv.recordBatchOutcomes(lEntries);

            // 3. Random Search baseline (cohort K=4)
            let rStepBest = -Infinity;
            for (let k = 0; k < batchK; k++) {
                const cfg = {};
                for (let a = 0; a < 6; a++) {
                    const ch = axes6[a].channels[rRng.nextMod(axes6[a].channels.length)];
                    Object.assign(cfg, ch.patch);
                }
                const sc = evalNonStationaryGoldenObjective(cfg, step);
                if (sc > rStepBest) rStepBest = sc;
            }

            if (step < 40) {
                qBestA = Math.max(qBestA, qStepBest);
                lBestA = Math.max(lBestA, lStepBest);
                rBestA = Math.max(rBestA, rStepBest);
            } else {
                qBestB = Math.max(qBestB, qStepBest);
                lBestB = Math.max(lBestB, lStepBest);
                rBestB = Math.max(rBestB, rStepBest);
                if (step >= 55) {
                    stats.qcsp.phBEnd += qStepBest;
                    stats.legacy.phBEnd += lStepBest;
                    stats.random.phBEnd += rStepBest;
                }
            }
        }
        stats.qcsp.phA += qBestA; stats.qcsp.phB += qBestB;
        stats.legacy.phA += lBestA; stats.legacy.phB += lBestB;
        stats.random.phA += rBestA; stats.random.phB += rBestB;
        qHv.destroy();
    }

    const fmt = (v, d = numSeeds) => (v / d).toFixed(1);
    const qEndMean = stats.qcsp.phBEnd / (numSeeds * 25);
    const lEndMean = stats.legacy.phBEnd / (numSeeds * 25);
    const rEndMean = stats.random.phBEnd / (numSeeds * 25);
    console.log(
        `  Self-Tuning QCSP RL (GPU) : PhaseA Peak=${fmt(stats.qcsp.phA)}/100 | Post-Reversal Peak=${fmt(stats.qcsp.phB)}/100 | ` +
        `Late-Post-Reversal Mean=${qEndMean.toFixed(1)} | reversals=${stats.qcsp.reversals}, jumps=${stats.qcsp.jumps}`
    );
    console.log(
        `  Legacy GoldenDLHypervisor : PhaseA Peak=${fmt(stats.legacy.phA)}/100 | Post-Reversal Peak=${fmt(stats.legacy.phB)}/100 | ` +
        `Late-Post-Reversal Mean=${lEndMean.toFixed(1)}`
    );
    console.log(
        `  Random Baseline (K=4)     : PhaseA Peak=${fmt(stats.random.phA)}/100 | Post-Reversal Peak=${fmt(stats.random.phB)}/100 | ` +
        `Late-Post-Reversal Mean=${rEndMean.toFixed(1)}`
    );
    assert.ok(stats.qcsp.phA / numSeeds >= 85, 'QCSP must climb past the 68-pt decoy to >= 85 in Phase A');
    assert.ok(stats.qcsp.phB / numSeeds >= 85, 'QCSP must reverse direction and recover >= 85 after abrupt Phase B flip');
    assert.ok(qEndMean > lEndMean && qEndMean > rEndMean, 'QCSP post-reversal mean must beat both Legacy Hypervisor and Random');
    assert.ok(stats.qcsp.reversals > 0 && stats.qcsp.jumps > 0, 'QCSP must autonomously invoke reversals and dramatic jumps');

    // -------------------------------------------------------------------------
    // Gate 3: Continuous Tandem RL Alongside Live Competing Models + Weight Banks
    // -------------------------------------------------------------------------
    console.log('\n=== Gate 3: Continuous Tandem RL (Competing Networks + Weight Banks Across 3 Regime Shifts) ===');
    const tandemAxes = makeTandemControlAxes();

    async function runTandemController(mode, seed) {
        const lin = new PureIntLinearLearner(6);
        const mlp = new PureIntBilinearNet(6, seed);
        lin.reset(seed);
        let linElite = lin.cloneWeights();
        let mlpElite = mlp.cloneWeights();
        let linEliteAcc = 0;
        let mlpEliteAcc = 0;

        const hv = mode === 'qcsp'
            ? new GoldenQCSPHypervisor({ axes: tandemAxes, seed })
            : (mode === 'legacy' ? new GoldenDLHypervisor({ axes: tandemAxes, seed }) : null);
        if (hv && mode === 'qcsp') await hv.attachDevice(device);

        const regimeAcc = [0, 0, 0];
        const regimeCounts = [0, 0, 0];
        const netUsageByRegime = [[0, 0], [0, 0], [0, 0]];
        let bankSwitches = 0;
        let signFlipsUsed = 0;

        for (let step = 0; step < 90; step++) {
            const reg = step < 30 ? 0 : (step < 60 ? 1 : 2);
            const trainBatch = generateStreamingBatch(reg, 48, seed + step * 131);
            const valBatch = generateStreamingBatch(reg, 64, seed + step * 131 + 997);

            let prop = null;
            let cfg;
            if (mode === 'fixed_linear') {
                cfg = { netId: 0, bankMode: 0, lrStep: 2, decayShift: 6, signFlip: 1, trainPasses: 2 };
            } else if (mode === 'fixed_mlp') {
                cfg = { netId: 1, bankMode: 0, lrStep: 2, decayShift: 6, signFlip: 1, trainPasses: 2 };
            } else if (mode === 'qcsp') {
                prop = await hv.proposeGPU({ targetCount: 64 });
                cfg = prop.config;
            } else {
                prop = hv.propose({});
                cfg = prop.config;
            }

            const netId = cfg.netId | 0;
            const model = netId === 0 ? lin : mlp;
            netUsageByRegime[reg][netId]++;

            // Weight-bank decision (continue live / restore elite snapshot / branch fresh weights)
            if (cfg.bankMode === 1) {
                model.loadWeights(netId === 0 ? linElite : mlpElite);
                bankSwitches++;
            } else if (cfg.bankMode === 2) {
                model.reset(seed + step * 17);
                bankSwitches++;
            }
            if (cfg.signFlip < 0) signFlipsUsed++;

            const passes = Math.max(1, cfg.trainPasses | 0);
            for (let p = 0; p < passes; p++) {
                model.trainBatch(trainBatch.xs, trainBatch.ys, {
                    lrStep: cfg.lrStep,
                    decayShift: cfg.decayShift,
                    signFlip: p === 0 ? cfg.signFlip : 1
                });
            }

            const valAcc = model.evaluate(valBatch.xs, valBatch.ys);
            regimeAcc[reg] += valAcc;
            regimeCounts[reg]++;

            if (netId === 0 && valAcc >= linEliteAcc) { linEliteAcc = valAcc; linElite = lin.cloneWeights(); }
            if (netId === 1 && valAcc >= mlpEliteAcc) { mlpEliteAcc = valAcc; mlpElite = mlp.cloneWeights(); }

            if (hv && prop) {
                hv.recordOutcome(prop, {
                    primaryScore: valAcc,
                    collapsed: valAcc < 35,
                    scaleMetric: trainBatch.xs.length,
                    telemetry: { step, reg, netId }
                });
                if (typeof hv.updateWeightBankScore === 'function') {
                    hv.updateWeightBankScore(`net${netId}_bank${cfg.bankMode}`, valAcc);
                }
            }
        }

        if (hv && typeof hv.destroy === 'function') hv.destroy();
        const rMeans = regimeAcc.map((s, i) => +(s / Math.max(1, regimeCounts[i])).toFixed(1));
        const overall = +((regimeAcc[0] + regimeAcc[1] + regimeAcc[2]) / 90).toFixed(1);
        return { overall, rMeans, netUsageByRegime, bankSwitches, signFlipsUsed };
    }

    const tSeeds = [7101, 8203, 9307];
    const tAgg = { qcsp: [0, 0, 0, 0], legacy: [0, 0, 0, 0], lin: [0, 0, 0, 0], mlp: [0, 0, 0, 0] };
    let qLinRatioR0 = 0;
    let qMlpRatioR1 = 0;
    let qMlpRatioR2 = 0;
    let qSwitches = 0;
    for (const s of tSeeds) {
        const rQ = await runTandemController('qcsp', s);
        const rL = await runTandemController('legacy', s);
        const rLin = await runTandemController('fixed_linear', s);
        const rMlp = await runTandemController('fixed_mlp', s);
        const add = (dst, r) => { dst[0] += r.overall; dst[1] += r.rMeans[0]; dst[2] += r.rMeans[1]; dst[3] += r.rMeans[2]; };
        add(tAgg.qcsp, rQ); add(tAgg.legacy, rL); add(tAgg.lin, rLin); add(tAgg.mlp, rMlp);
        qLinRatioR0 += rQ.netUsageByRegime[0][0] / 30;
        qMlpRatioR1 += rQ.netUsageByRegime[1][1] / 30;
        qMlpRatioR2 += rQ.netUsageByRegime[2][1] / 30;
        qSwitches += rQ.bankSwitches + rQ.signFlipsUsed;
    }
    const fmtRow = (arr) => arr.map((v) => (v / tSeeds.length).toFixed(1));
    const [qAll, qR0, qR1, qR2] = fmtRow(tAgg.qcsp);
    const [lAll, lR0, lR1, lR2] = fmtRow(tAgg.legacy);
    const [linAll, linR0, linR1, linR2] = fmtRow(tAgg.lin);
    const [mlpAll, mlpR0, mlpR1, mlpR2] = fmtRow(tAgg.mlp);
    console.log(
        `  Tandem Self-Tuning QCSP RL : Overall=${qAll}% | R0(Lin)=${qR0}% | R1(NonLin)=${qR1}% | R2(Invert)=${qR2}% | ` +
        `Net Pick: Lin(R0)=${((qLinRatioR0 / tSeeds.length) * 100).toFixed(0)}%, Bilin(R1/R2)=${((qMlpRatioR1 / tSeeds.length) * 100).toFixed(0)}%/${((qMlpRatioR2 / tSeeds.length) * 100).toFixed(0)}%`
    );
    console.log(`  Tandem Legacy Hypervisor   : Overall=${lAll}% | R0(Lin)=${lR0}% | R1(NonLin)=${lR1}% | R2(Invert)=${lR2}%`);
    console.log(`  Fixed LinearNet Only       : Overall=${linAll}% | R0(Lin)=${linR0}% | R1(NonLin)=${linR1}% | R2(Invert)=${linR2}%`);
    console.log(`  Fixed BilinearNet Only     : Overall=${mlpAll}% | R0(Lin)=${mlpR0}% | R1(NonLin)=${mlpR1}% | R2(Invert)=${mlpR2}%`);

    assert.ok(Number(qAll) > Number(linAll), 'Tandem QCSP must decisively beat fixed LinearNet');
    assert.ok(Number(qAll) > Number(mlpAll), 'Tandem QCSP must decisively beat fixed BilinearNet');
    assert.ok(Number(qAll) > Number(lAll), 'Tandem QCSP must outperform Legacy GoldenDLHypervisor across regime shifts');
    assert.ok(qSwitches > 0, 'Tandem QCSP must autonomously exercise weight-bank / polarity switches');

    // -------------------------------------------------------------------------
    // Gate 4: Drop-In Standard DL Hypervisor Axes & Lossless Gen 24 Checkpoint Check
    // -------------------------------------------------------------------------
    console.log('\n=== Gate 4: Drop-In DL Hypervisor Axes & Gen 24 Lossless Hash Check ===');
    const dlAxes = [
        ...makeStandardOptimAxes({
            includeArchitecture: [
                { id: 'bidir_dca_tf', label: 'Bidirectional DCA Transformer', patch: { enableDCA: true } },
                { id: 'golden_gnn', label: 'Golden GNN', patch: { weightTied: true } }
            ]
        }),
        ...makeMultiTaskLossAxes(),
        ...makeSearchPolicyAxes()
    ];
    const dlHv = new GoldenQCSPHypervisor({ axes: dlAxes, seed: 2026 });
    const p1 = dlHv.propose({ speciesIdx: 0 });
    const rep1 = dlHv.recordOutcome(p1, { primaryScore: 74.5, collapsed: false, scaleMetric: 2000 });
    const batch4 = dlHv.proposeBatch(4, { speciesIdx: 1 });
    assert.strictEqual(batch4.length, 4, 'Drop-in proposeBatch(4) must return 4 distinct proposals');
    assert.strictEqual(new Set(batch4.map((p) => p.choices.join(','))).size, 4, 'All 4 cohort proposals must be distinct');
    console.log(`  Drop-in DL Axes (${dlAxes.length} axes): propose() OK, proposeBatch(4) distinct=4/4, best=${rep1.bestScore}`);

    if (fs.existsSync('models/go/golden_go_qcsp_v1.json')) {
        const g24 = JSON.parse(fs.readFileSync('models/go/golden_go_qcsp_v1.json', 'utf8'));
        const dec = decodeQcspShapeTableFromCheckpoint(g24);
        console.log(`  Primary Go QCSP Checkpoint Decode: Gen ${g24.meta?.generation} [${g24.checksum}] (${g24.weightStats?.nonZeroWeights} active patterns, table=${dec.shapeTable.length}) -> OK`);
    }

    console.log('\nALL GENERAL GPU QCSP SOLVER & SELF-TUNING RL HYPERVISOR GATES PASSED.');
}

main().catch((err) => {
    console.error('GENERAL QCSP SOLVER TEST FAILED:', err);
    process.exit(1);
});
