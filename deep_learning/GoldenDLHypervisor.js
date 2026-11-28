/**
 * GoldenDLHypervisor: General Domain-Agnostic Deep Learning Metaparameter Auto-Tuner
 * built directly on `GoldenDynamicBoardCSP` (3-Band Factored Fibonacci State-Word CSP).
 *
 * Designed as a first-class component of Numerak's deep learning stack:
 *   - Works uniformly with ANY Numerak DL engine (`GoldenBidirectionalTransformerWebGPU`,
 *     `GoldenGraphWebGPUEngine`, `GoldenCausalTransformerWebGPU`, `GoldenNeuralWebGPUEngine`,
 *     `GoldenLossyEnergyBottleneck`, or custom training/RL loops).
 *   - Composes reusable standard DL optimization, multi-task loss, search, and species axes
 *     plus any user-supplied domain axes.
 *   - Uses `GoldenDynamicBoardCSP`'s F_50 / F_25 / F_2 state words, exact integer Golden
 *     Spearman & Pearson dual-correlation, cross-axis incompatibility ray induction,
 *     per-species Dual-Correlation Auto-Mute, and self-tuning Meta-CSP parameters.
 *   - Supports lossless JSON persistence (`exportState()` / `GoldenDLHypervisor.fromState()`)
 *     so continuous training runs accumulate hypervisor laws across sessions and restarts.
 */

import { F_A, F_B, F_C, GoldenIntRNG } from './GoldenCSP.js';
import {
    CORR_SCALE,
    DEFAULT_META_AXES,
    GoldenDynamicBoardCSP,
    analyzeGoldenCorrelations
} from './GoldenDynamicTuner.js';

/**
 * Standard general-purpose DL optimization metaparameter axes (engine-agnostic).
 */
export function makeStandardOptimAxes({ includeArchitecture = null } = {}) {
    const axes = [];
    if (Array.isArray(includeArchitecture) && includeArchitecture.length > 0) {
        axes.push({
            name: 'species',
            band: 'fixed',
            label: 'Model Architecture',
            featureKey: 'archId',
            channels: includeArchitecture.map((sp, idx) => ({
                label: sp.label || sp.id,
                numeric: idx,
                patch: { arch: sp.id, ...(sp.patch || {}) }
            }))
        });
    } else {
        axes.push({
            name: 'species',
            band: 'fixed',
            label: 'Model Architecture',
            featureKey: 'archId',
            channels: [
                { label: 'Default Engine', numeric: 0, patch: { arch: 'default' } }
            ]
        });
    }

    axes.push(
        {
            name: 'gradDivHeadOrd',
            band: 'sampled',
            label: 'Head LR Divisor',
            featureKey: 'gradDivHeadOrd',
            channels: [
                { label: 'F13 (233)', numeric: 13, patch: { gradDivHeadOrd: 13 } },
                { label: 'F14 (377)', numeric: 14, patch: { gradDivHeadOrd: 14 } },
                { label: 'F15 (610)', numeric: 15, patch: { gradDivHeadOrd: 15 } },
                { label: 'F16 (987)', numeric: 16, patch: { gradDivHeadOrd: 16 } }
            ]
        },
        {
            name: 'gradDivBodyOrd',
            band: 'sampled',
            label: 'Body LR Divisor',
            featureKey: 'gradDivBodyOrd',
            channels: [
                { label: 'F15 (610)', numeric: 15, patch: { gradDivAttnOrd: 15, gradDivMpOrd: 15, gradDivFfnOrd: 14 } },
                { label: 'F16 (987)', numeric: 16, patch: { gradDivAttnOrd: 16, gradDivMpOrd: 16, gradDivFfnOrd: 15 } },
                { label: 'F17 (1597)', numeric: 17, patch: { gradDivAttnOrd: 17, gradDivMpOrd: 17, gradDivFfnOrd: 16 } },
                { label: 'F18 (2584)', numeric: 18, patch: { gradDivAttnOrd: 18, gradDivMpOrd: 18, gradDivFfnOrd: 17 } }
            ]
        },
        {
            name: 'gradDivInOrd',
            band: 'sampled',
            label: 'Encoder LR Divisor',
            featureKey: 'gradDivInOrd',
            channels: [
                { label: 'F14 (377)', numeric: 14, patch: { gradDivInOrd: 14 } },
                { label: 'F15 (610)', numeric: 15, patch: { gradDivInOrd: 15 } },
                { label: 'F16 (987)', numeric: 16, patch: { gradDivInOrd: 16 } }
            ]
        },
        {
            name: 'stepCap',
            band: 'sampled',
            label: 'Dirty-Dorf Step Cap',
            featureKey: 'stepCap',
            channels: [
                { label: 'F2 (1)', numeric: 2, patch: { stepCapHead: 2, stepCapBody: 2, stepCapMp: 2, stepCapIn: 2 } },
                { label: 'F3/F2', numeric: 3, patch: { stepCapHead: 3, stepCapBody: 2, stepCapMp: 2, stepCapIn: 2 } },
                { label: 'F3 (2)', numeric: 4, patch: { stepCapHead: 3, stepCapBody: 3, stepCapMp: 3, stepCapIn: 3 } }
            ]
        },
        {
            name: 'maxWeightOrd',
            band: 'sampled',
            label: 'Weight Ord Ceiling',
            featureKey: 'maxWeightOrd',
            channels: [
                { label: 'F10 (55)', numeric: 10, patch: { maxWeightOrd: 10 } },
                { label: 'F11 (89)', numeric: 11, patch: { maxWeightOrd: 11 } },
                { label: 'F12 (144)', numeric: 12, patch: { maxWeightOrd: 12 } }
            ]
        }
    );

    return axes;
}

/**
 * Standard multi-task policy/value/auxiliary loss axes.
 */
export function makeMultiTaskLossAxes() {
    return [
        {
            name: 'polMargin',
            band: 'sampled',
            label: 'Policy Ranking Margin',
            featureKey: 'polMargin',
            channels: [
                { label: 'F12 (144)', numeric: 144, patch: { polMargin: 144 } },
                { label: 'F13 (233)', numeric: 233, patch: { polMargin: 233 } },
                { label: 'F14 (377)', numeric: 377, patch: { polMargin: 377 } }
            ]
        },
        {
            name: 'valWeight',
            band: 'sampled',
            label: 'Value Loss Weight',
            featureKey: 'valWeight',
            channels: [
                { label: '1x', numeric: 1, patch: { valWeight: 1 } },
                { label: '2x', numeric: 2, patch: { valWeight: 2 } },
                { label: '3x', numeric: 3, patch: { valWeight: 3 } }
            ]
        },
        {
            name: 'auxWeight',
            band: 'sampled',
            label: 'Aux Dense Loss Weight',
            featureKey: 'auxWeight',
            channels: [
                { label: '0x', numeric: 0, patch: { auxWeight: 0 } },
                { label: '1x', numeric: 1, patch: { auxWeight: 1 } },
                { label: '2x', numeric: 2, patch: { auxWeight: 2 } }
            ]
        }
    ];
}

/**
 * Standard tree-search / RL self-play policy axes (general for any MCTS-coupled DL engine).
 */
export function makeSearchPolicyAxes() {
    return [
        {
            name: 'cPuct',
            band: 'sampled',
            label: 'PUCT Exploration',
            featureKey: 'cPuct',
            channels: [
                { label: '520', numeric: 520, patch: { cPuct: 520 } },
                { label: '680', numeric: 680, patch: { cPuct: 680 } },
                { label: '890', numeric: 890, patch: { cPuct: 890 } }
            ]
        },
        {
            name: 'nnPriorWeight',
            band: 'sampled',
            label: 'NN Prior Weight',
            featureKey: 'nnPriorWeight',
            channels: [
                { label: '2x', numeric: 2, patch: { gnnPriorWeight: 2, nnPriorWeight: 2 } },
                { label: '3x', numeric: 3, patch: { gnnPriorWeight: 3, nnPriorWeight: 3 } },
                { label: '4x', numeric: 4, patch: { gnnPriorWeight: 4, nnPriorWeight: 4 } }
            ]
        },
        {
            name: 'nnValueWeight',
            band: 'sampled',
            label: 'NN Value Weight',
            featureKey: 'nnValueWeight',
            channels: [
                { label: '1x', numeric: 1, patch: { gnnValueWeight: 1, nnValueWeight: 1 } },
                { label: '2x', numeric: 2, patch: { gnnValueWeight: 2, nnValueWeight: 2 } },
                { label: '3x', numeric: 3, patch: { gnnValueWeight: 3, nnValueWeight: 3 } }
            ]
        }
    ];
}

export class GoldenDLHypervisor {
    constructor({
        axes = null,
        metaAxes = DEFAULT_META_AXES,
        baseConfig = {},
        seed = 2026,
        selfTuneMeta = true,
        autoMuteMode = 'per_species'
    } = {}) {
        this.axes = axes && axes.length > 0
            ? axes
            : [...makeStandardOptimAxes(), ...makeMultiTaskLossAxes()];
        this.metaAxes = metaAxes;
        this.baseConfig = { ...baseConfig };
        this.seed = seed >>> 0;
        this.rng = new GoldenIntRNG(this.seed);
        this.csp = new GoldenDynamicBoardCSP(this.axes, {
            metaAxes: this.metaAxes,
            seed: this.seed ^ 0x9E37,
            selfTuneMeta,
            autoMuteMode
        });

        this._nextProposalId = 1;
        this.trialRows = [];
        this.cohortBuffer = [];
        this.bestTrial = null;
        this.lastReport = null;
        this.tileIdx = 0;
    }

    /**
     * Materializes a channel index array `choices` into a merged hyperparameter patch object.
     */
    materialize(choices, baseOverride = {}) {
        const cfg = { ...this.baseConfig, ...baseOverride };
        for (let p = 0; p < this.axes.length; p++) {
            const ch = this.axes[p].channels[choices[p]];
            if (ch && ch.patch) Object.assign(cfg, ch.patch);
        }
        return cfg;
    }

    /**
     * Proposes a single CSP-cooled hyperparameter assignment using lowest-ray cool MRV selection,
     * pairwise incompatibility avoidance, per-species Dual-Correlation Auto-Mute, and Meta-CSP explore rate.
     */
    propose({ speciesIdx = null, baseConfig = {}, exploreProbe = false } = {}) {
        const meta = this.csp.getActiveMetaParams();
        const spC = this.axes[0].channels.length;
        const fixedSp = (speciesIdx !== null && speciesIdx >= 0 && speciesIdx < spC) ? speciesIdx : null;
        const choices = this.csp.sampleCoolChoices({ fixedSpeciesIdx: fixedSp, exploreProbe });
        const chosenSp = choices[0];

        const config = this.materialize(choices, baseConfig);
        const rayPressure = this.csp.scoreAssignmentRays(choices);
        return {
            id: this._nextProposalId++,
            choices,
            speciesIdx: chosenSp,
            config,
            rayPressure,
            metaParams: meta
        };
    }

    /**
     * Proposes `k` diverse CSP-cooled candidate configurations in parallel (ensuring coverage across
     * all competing architectures when multiple species exist).
     */
    proposeBatch(k = 4, { baseConfig = {}, ensureSpeciesDiversity = true } = {}) {
        const spC = this.axes[0].channels.length;
        const proposals = [];
        const seen = new Set();

        for (let i = 0; i < k; i++) {
            const targetSp = ensureSpeciesDiversity && spC > 1 ? (i % spC) : null;
            let bestProp = null;
            for (let attempt = 0; attempt < 8; attempt++) {
                const prop = this.propose({ speciesIdx: targetSp, baseConfig });
                const key = prop.choices.join(',');
                bestProp = prop;
                if (!seen.has(key)) {
                    seen.add(key);
                    break;
                }
            }
            proposals.push(bestProp);
        }
        return proposals;
    }

    /**
     * Feeds an observed training/arena trial outcome back into the GoldenDynamicBoardCSP hypervisor.
     * Automatically updates unary F_2 rays, pairwise exclusions, per-species Dual-Correlation
     * Auto-Mute, and self-referential Meta-CSP parameters.
     */
    recordOutcome(proposal, {
        primaryScore,
        secondaryScore = 0,
        collapsed = false,
        scaleMetric = 1000,
        telemetry = {}
    } = {}) {
        const scoreNum = Number.isFinite(primaryScore) ? primaryScore : 0;
        const valBps = Math.round(scoreNum * 100);
        const features = { totalSamples: Math.max(1, Math.trunc(scaleMetric)) };
        for (let p = 0; p < this.axes.length; p++) {
            const ax = this.axes[p];
            const ch = ax.channels[proposal.choices[p]];
            const fKey = ax.featureKey || ax.name;
            features[fKey] = Math.trunc(ch?.numeric ?? proposal.choices[p]);
        }

        const row = {
            id: proposal.id,
            tileIdx: this.tileIdx,
            speciesIdx: proposal.speciesIdx,
            choices: [...proposal.choices],
            features,
            outcomes: {
                valBps,
                secondaryBps: Math.round((Number(secondaryScore) || 0) * 100)
            },
            collapsed: Boolean(collapsed),
            telemetry
        };
        this.trialRows.push(row);

        const prevBest = this.bestTrial ? this.bestTrial.primaryScore : -Infinity;
        const improved = !collapsed && scoreNum > prevBest;
        if (improved || !this.bestTrial) {
            this.bestTrial = {
                id: proposal.id,
                primaryScore: scoreNum,
                secondaryScore,
                choices: [...proposal.choices],
                speciesIdx: proposal.speciesIdx,
                config: { ...proposal.config },
                telemetry
            };
        }

        this.cohortBuffer.push({
            id: proposal.id,
            choices: [...proposal.choices],
            speciesIdx: proposal.speciesIdx,
            config: { ...proposal.config },
            valAcc: scoreNum,
            bestValAcc: scoreNum,
            alive: !collapsed,
            collapsed: Boolean(collapsed)
        });

        // Keep sliding window of recent cohort evaluations for crisp CSP ray induction
        if (this.cohortBuffer.length > 24) {
            this.cohortBuffer = this.cohortBuffer.slice(-24);
        }

        // Mark weakest bottom-quartile non-collapsed trials in cohort as pruned for CSP pressure
        const workingCohort = this.cohortBuffer.map((c) => ({ ...c, _rayCasted: false }));
        if (workingCohort.length >= 4) {
            const meta = this.csp.getActiveMetaParams();
            const sorted = [...workingCohort].sort((a, b) => b.valAcc - a.valAcc);
            const cut = Math.max(1, Math.floor(sorted.length * (meta.pruneFraction ?? 0.25)));
            for (let i = sorted.length - cut; i < sorted.length; i++) {
                sorted[i].alive = false;
            }
        }

        const corrReport = this.trialRows.length >= 4
            ? analyzeGoldenCorrelations(this.trialRows, { targetOutcome: 'valBps', minSamples: 4 })
            : { outcomeCorrs: [], elitePairCorrs: [] };

        if (workingCohort.length >= 3) {
            this.csp.updateFromCohort(workingCohort, corrReport, this.trialRows);
        }

        // Step the self-referential Meta-CSP inside the exact same F_50/F_25/F_2 state space
        const bestValDelta = collapsed
            ? -2.0
            : (Number.isFinite(prevBest) ? Math.max(-1.0, scoreNum - prevBest) : 0.25);
        const aliveSpecies = new Set(workingCohort.filter((c) => c.alive).map((c) => c.speciesIdx)).size;
        const metaStep = this.csp.recordMetaOutcomeAndAdapt({
            step: this.trialRows.length,
            bestValDelta,
            cloneLift: improved ? Math.min(1.0, Math.max(0, bestValDelta)) : 0,
            diversityCount: Math.max(1, aliveSpecies)
        });

        const mutedAxes = this.csp.autoMuteState.filter((a) => a.autoMuted).length;
        this.lastReport = {
            trialsSeen: this.trialRows.length,
            bestScore: this.bestTrial.primaryScore,
            bestConfig: { ...this.bestTrial.config },
            improved,
            inducedPairExclusions: this.csp._lastInducedPeerCount,
            autoMutedAxes: mutedAxes,
            topCorrs: (corrReport.outcomeCorrs || []).slice(0, 4).map((c) => ({
                param: c.param,
                spearman: c.spearman,
                pearson: c.pearson
            })),
            activeMeta: metaStep.activeMeta
        };
        return this.lastReport;
    }

    /**
     * Signals an expanding-board / dataset-scale jump (e.g. 9x9 -> 19x19 or doubling replay buffer)
     * so `GoldenDynamicBoardCSP` learns cross-scale expansion laws, cools unary rays, and thaws auto-muted axes.
     */
    advanceScaleTile(totalSamples = 1000) {
        if (this.cohortBuffer.length >= 2 && this.trialRows.length >= 4) {
            this.csp.recordSolvedTileAndLearnExpansion(
                this.tileIdx,
                Math.max(1, Math.trunc(totalSamples)),
                this.cohortBuffer,
                this.trialRows
            );
        } else {
            this.csp.decayRaysForTileExpansion();
            this.csp.thawAutoMutedAxes('scale_advance');
        }
        this.tileIdx += 1;
    }

    getBestConfig() {
        return this.bestTrial ? { ...this.bestTrial.config } : { ...this.baseConfig };
    }

    /**
     * Exports full lossless BigInt F_50 / F_25 / F_2 state words, pairwise rays, auto-mute state,
     * meta-CSP words, and trial history to JSON for durable persistence across training runs.
     */
    exportState() {
        return {
            format: 'numerak-golden-dl-hypervisor-v1',
            version: 1,
            savedAt: new Date().toISOString(),
            seed: this.seed,
            tileIdx: this.tileIdx,
            nextProposalId: this._nextProposalId,
            axisNames: this.axes.map((a) => a.name),
            words: this.csp.words.map((arr) => arr.map((w) => w.toString())),
            axisEnabled: [...this.csp.axisEnabled],
            axisLockedCh: [...this.csp.axisLockedCh],
            speciesAutoMute: this.csp.speciesAutoMute.map((row) => row.map((st) => ({ ...st }))),
            metaWords: this.csp.metaWords.map((arr) => arr.map((w) => w.toString())),
            metaAxisEnabled: [...this.csp.metaAxisEnabled],
            metaChoices: [...this.csp.metaChoices],
            metaHistory: this.csp.metaHistory.slice(-100),
            pairRays: Array.from(this.csp.pairRays.entries()),
            inducedPairKeys: Array.from(this.csp._inducedPairKeys),
            checkpointsSeen: this.csp._checkpointsSeen,
            bestTrial: this.bestTrial,
            trialRows: this.trialRows.slice(-200),
            cohortBuffer: this.cohortBuffer.slice(-24)
        };
    }

    /**
     * Restores a persisted `GoldenDLHypervisor` state JSON into a live instance.
     */
    static fromState(stateObj, options = {}) {
        const hv = new GoldenDLHypervisor({ ...options, seed: stateObj?.seed ?? options.seed ?? 2026 });
        if (!stateObj || stateObj.format !== 'numerak-golden-dl-hypervisor-v1') return hv;
        const expectedAxes = hv.axes.map((a) => a.name).join(',');
        const savedAxes = Array.isArray(stateObj.axisNames) ? stateObj.axisNames.join(',') : '';
        if (expectedAxes !== savedAxes) {
            // Schema changed: keep fresh CSP state cleanly rather than corrupting indices
            return hv;
        }
        hv.tileIdx = stateObj.tileIdx ?? 0;
        hv._nextProposalId = stateObj.nextProposalId ?? 1;
        if (Array.isArray(stateObj.words) && stateObj.words.length === hv.csp.words.length) {
            hv.csp.words = stateObj.words.map((row) => row.map((s) => BigInt(s)));
        }
        if (Array.isArray(stateObj.axisEnabled)) hv.csp.axisEnabled = [...stateObj.axisEnabled];
        if (Array.isArray(stateObj.axisLockedCh)) hv.csp.axisLockedCh = [...stateObj.axisLockedCh];
        if (Array.isArray(stateObj.speciesAutoMute)) {
            hv.csp.speciesAutoMute = stateObj.speciesAutoMute.map((row) => row.map((st) => ({ ...st })));
            hv.csp._syncAutoMuteSummary();
        }
        if (Array.isArray(stateObj.metaWords) && stateObj.metaWords.length === hv.csp.metaWords.length) {
            hv.csp.metaWords = stateObj.metaWords.map((row) => row.map((s) => BigInt(s)));
        }
        if (Array.isArray(stateObj.metaAxisEnabled)) hv.csp.metaAxisEnabled = [...stateObj.metaAxisEnabled];
        if (Array.isArray(stateObj.metaChoices)) {
            hv.csp.metaChoices = [...stateObj.metaChoices];
            hv.csp._syncMetaStateWords();
        }
        if (Array.isArray(stateObj.metaHistory)) hv.csp.metaHistory = [...stateObj.metaHistory];
        if (Array.isArray(stateObj.pairRays)) hv.csp.pairRays = new Map(stateObj.pairRays);
        if (Array.isArray(stateObj.inducedPairKeys)) {
            hv.csp._inducedPairKeys = new Set(stateObj.inducedPairKeys);
            hv.csp._lastInducedPeerCount = hv.csp._inducedPairKeys.size;
        }
        hv.csp._checkpointsSeen = stateObj.checkpointsSeen ?? 0;
        hv.bestTrial = stateObj.bestTrial || null;
        if (Array.isArray(stateObj.trialRows)) hv.trialRows = [...stateObj.trialRows];
        if (Array.isArray(stateObj.cohortBuffer)) hv.cohortBuffer = [...stateObj.cohortBuffer];
        return hv;
    }
}

export { CORR_SCALE, F_A, F_B, F_C };
