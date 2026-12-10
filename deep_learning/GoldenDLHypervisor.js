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
import {
    buildParastichyInteractionShell,
    warpChoicesAsymmetricButterfly,
    snapChoicesConcaveNegativeSpaceRelief,
    optimizeChiralPortalSheetSequenceDP
} from './GoldenProcessSpec.js';

/**
 * Standard general-purpose DL optimization metaparameter axes (engine-agnostic).
 */
export function makeStandardOptimAxes({ includeArchitecture = null, includeMulModeAxis = false } = {}) {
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

    if (includeMulModeAxis) {
        axes.push({
            name: 'mulMode',
            band: 'sampled',
            label: 'Golden MAC Scaling Mode',
            featureKey: 'mulMode',
            channels: [
                { label: 'GLOAT16 Uniform-252', numeric: 1, patch: { mulMode: 'gloat16_uniform' } },
                { label: 'Pure-Integer i32 MAC', numeric: 0, patch: { mulMode: 'i32_mac' } }
            ]
        });
    }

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
        this._stagnationStreak = 0;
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
     * Builds a local 1-to-2-axis mutation around an elite choice vector to hill-climb
     * directly around the current champion while respecting species boundaries.
     */
    _mutateChoices(baseChoices, numFlips = 2, fixedSpeciesIdx = null) {
        const next = [...baseChoices];
        if (fixedSpeciesIdx !== null && fixedSpeciesIdx >= 0) next[0] = fixedSpeciesIdx;
        const sampledAxes = [];
        for (let p = 1; p < this.axes.length; p++) {
            if (this.axes[p].channels.length > 1) sampledAxes.push(p);
        }
        const flips = Math.min(sampledAxes.length, Math.max(1, numFlips | 0));
        for (let f = 0; f < flips; f++) {
            const pickIdx = this.rng.nextMod(sampledAxes.length);
            const p = sampledAxes.splice(pickIdx, 1)[0];
            const C = this.axes[p].channels.length;
            const cur = next[p];
            // Step to adjacent or random alternative channel
            const step = this.rng.nextMod(2) === 0 ? 1 : -1;
            let cand = cur + step;
            if (cand < 0 || cand >= C) cand = cur - step;
            if (cand < 0 || cand >= C || cand === cur) {
                cand = (cur + 1 + this.rng.nextMod(Math.max(1, C - 1))) % C;
            }
            next[p] = cand;
        }
        return next;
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
            strategy: exploreProbe ? 'explore_probe' : 'csp_mrv',
            metaParams: meta
        };
    }

    /**
     * Proposes `k` genuinely diverse candidate configurations in parallel per era:
     *   - Slot 0 (when an elite/anchor exists): 1-to-2-axis local hill-climb mutation around bestTrial.
     *   - Middle slots: distinct CSP-cooled MRV assignments avoiding forbidden pair rays.
     *   - Final slot (when k >= 3): unconstrained exploration probe escaping auto-mute plateaus.
     */
    proposeBatch(k = 4, {
        speciesIdx = null,
        baseConfig = {},
        ensureSpeciesDiversity = true,
        anchorChoices = null,
        chiralRelief = false
    } = {}) {
        const spC = this.axes[0].channels.length;
        const proposals = [];
        const seen = new Set();
        const meta = this.csp.getActiveMetaParams();
        const eliteSrc = Array.isArray(anchorChoices) && anchorChoices.length === this.axes.length
            ? anchorChoices
            : (this.bestTrial?.choices || null);

        for (let i = 0; i < k; i++) {
            const targetSp = speciesIdx !== null
                ? speciesIdx
                : (ensureSpeciesDiversity && spC > 1 ? (i % spC) : 0);

            // Slot 0: Local hill-climb around best proven configuration
            if (i === 0 && eliteSrc) {
                let mutated = null;
                for (let attempt = 0; attempt < 12; attempt++) {
                    const flips = attempt < 6 ? 1 : 2;
                    const ch = this._mutateChoices(eliteSrc, flips, targetSp);
                    const key = ch.join(',');
                    if (!seen.has(key)) {
                        seen.add(key);
                        mutated = ch;
                        break;
                    }
                }
                if (mutated) {
                    proposals.push({
                        id: this._nextProposalId++,
                        choices: mutated,
                        speciesIdx: mutated[0],
                        config: this.materialize(mutated, baseConfig),
                        rayPressure: this.csp.scoreAssignmentRays(mutated),
                        strategy: 'elite_mutate',
                        metaParams: meta
                    });
                    continue;
                }
            }

            // Final slot (for k >= 3): Unconstrained exploration probe (or opt-in chiral portal relief)
            if (k >= 3 && i === k - 1) {
                let probeChoices = null;
                let probeStrategy = 'explore_probe';
                if (chiralRelief && eliteSrc && this.axes.length >= 2) {
                    const specView = { axes: this.axes, constraints: {} };
                    const shell = this._parastichyShell || buildParastichyInteractionShell(specView);
                    this._parastichyShell = shell;
                    const bfPlus = warpChoicesAsymmetricButterfly(specView, eliteSrc, { chirality: 1.0, unwindU: 0.0 });
                    const bfMinus = warpChoicesAsymmetricButterfly(specView, eliteSrc, { chirality: -1.0, unwindU: 0.38 });
                    bfPlus[0] = targetSp;
                    bfMinus[0] = targetSp;
                    const relPlus = snapChoicesConcaveNegativeSpaceRelief(specView, bfPlus, { shell, forcePolarity: 1.0 }).choices;
                    const relMinus = snapChoicesConcaveNegativeSpaceRelief(specView, bfMinus, { shell, forcePolarity: -0.85 }).choices;
                    relPlus[0] = targetSp;
                    relMinus[0] = targetSp;
                    const dp = optimizeChiralPortalSheetSequenceDP(this.axes.length, (u, sigU, v, sigV) => {
                        const tmp = [...eliteSrc];
                        tmp[0] = targetSp;
                        tmp[u] = sigU > 0 ? relPlus[u] : relMinus[u];
                        tmp[v] = sigV > 0 ? relPlus[v] : relMinus[v];
                        return this.csp.scoreAssignmentRays(tmp) * 0.05 + (sigU !== sigV ? 0.25 : 0.0);
                    });
                    const spliced = this.axes.map((_, p) => (p === 0 ? targetSp : (dp.sigma[p] > 0 ? relPlus[p] : relMinus[p])));
                    const candidates = [spliced, relMinus, relPlus];
                    for (const cand of candidates) {
                        const key = cand.join(',');
                        if (!seen.has(key)) {
                            seen.add(key);
                            probeChoices = cand;
                            probeStrategy = 'chiral_portal_relief';
                            break;
                        }
                    }
                }
                for (let attempt = 0; !probeChoices && attempt < 12; attempt++) {
                    const ch = new Array(this.axes.length).fill(0);
                    ch[0] = targetSp;
                    for (let p = 1; p < this.axes.length; p++) {
                        ch[p] = this.rng.nextMod(this.axes[p].channels.length);
                    }
                    const key = ch.join(',');
                    if (!seen.has(key)) {
                        seen.add(key);
                        probeChoices = ch;
                        break;
                    }
                }
                if (probeChoices) {
                    proposals.push({
                        id: this._nextProposalId++,
                        choices: probeChoices,
                        speciesIdx: probeChoices[0],
                        config: this.materialize(probeChoices, baseConfig),
                        rayPressure: this.csp.scoreAssignmentRays(probeChoices),
                        strategy: probeStrategy,
                        metaParams: meta
                    });
                    continue;
                }
            }

            // Middle slots: Distinct CSP-cooled MRV proposals (fallback to 2-axis mutation if saturated)
            let chosenProp = null;
            for (let attempt = 0; attempt < 10; attempt++) {
                const prop = this.propose({ speciesIdx: targetSp, baseConfig, exploreProbe: attempt >= 5 });
                const key = prop.choices.join(',');
                chosenProp = prop;
                if (!seen.has(key)) {
                    seen.add(key);
                    break;
                }
            }
            if (chosenProp && seen.size <= i) {
                const baseCh = eliteSrc || chosenProp.choices;
                for (let attempt = 0; attempt < 12; attempt++) {
                    const ch = this._mutateChoices(baseCh, 2 + (attempt >> 2), targetSp);
                    const key = ch.join(',');
                    if (!seen.has(key)) {
                        seen.add(key);
                        chosenProp = {
                            id: this._nextProposalId++,
                            choices: ch,
                            speciesIdx: ch[0],
                            config: this.materialize(ch, baseConfig),
                            rayPressure: this.csp.scoreAssignmentRays(ch),
                            strategy: 'csp_diversify',
                            metaParams: meta
                        };
                        break;
                    }
                }
            }
            proposals.push(chosenProp);
        }
        return proposals;
    }

    /**
     * Feeds a parallel cohort of evaluated proposals (`[{ proposal, primaryScore, secondaryScore, collapsed, scaleMetric, telemetry }]`)
     * into GoldenDynamicBoardCSP in a single balanced pass without re-casting historical rays.
     */
    recordBatchOutcomes(entries) {
        if (!Array.isArray(entries) || entries.length === 0) return this.lastReport;

        const prevBest = this.bestTrial ? this.bestTrial.primaryScore : -Infinity;
        let batchImproved = false;
        let batchBestScore = -Infinity;
        let anyCollapsed = false;

        for (const item of entries) {
            const {
                proposal,
                primaryScore,
                secondaryScore = 0,
                collapsed = false,
                scaleMetric = 1000,
                telemetry = {}
            } = item;
            const scoreNum = Number.isFinite(primaryScore) ? primaryScore : 0;
            if (!collapsed && scoreNum > batchBestScore) batchBestScore = scoreNum;
            if (collapsed) anyCollapsed = true;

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

            const curBest = this.bestTrial ? this.bestTrial.primaryScore : -Infinity;
            const improved = !collapsed && scoreNum > curBest;
            if (improved || !this.bestTrial) {
                if (improved) batchImproved = true;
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
                collapsed: Boolean(collapsed),
                _rayCasted: false
            });
        }

        // Keep sliding window of recent cohort evaluations while preserving _rayCasted flags
        if (this.cohortBuffer.length > 32) {
            this.cohortBuffer = this.cohortBuffer.slice(-32);
        }

        // Mark weakest bottom-quartile non-collapsed trials in the cohort as pruned for CSP pressure
        // (each entry casts inhibitory rays AT MOST ONCE thanks to persistent `_rayCasted`)
        for (const c of this.cohortBuffer) {
            c.alive = !c.collapsed;
        }
        if (this.cohortBuffer.length >= 4) {
            const meta = this.csp.getActiveMetaParams();
            const sorted = [...this.cohortBuffer].sort((a, b) => b.valAcc - a.valAcc);
            const cut = Math.max(1, Math.floor(sorted.length * (meta.pruneFraction ?? 0.25)));
            for (let i = sorted.length - cut; i < sorted.length; i++) {
                sorted[i].alive = false;
            }
        }

        const corrReport = this.trialRows.length >= 4
            ? analyzeGoldenCorrelations(this.trialRows, { targetOutcome: 'valBps', minSamples: 4 })
            : { outcomeCorrs: [], elitePairCorrs: [] };

        if (this.cohortBuffer.length >= 3) {
            this.csp.updateFromCohort(this.cohortBuffer, corrReport, this.trialRows);
        }

        // Stagnation thaw: if 3 consecutive cohorts fail to beat bestTrial, thaw muted axes & cool rays
        if (batchImproved) {
            this._stagnationStreak = 0;
        } else {
            this._stagnationStreak += 1;
            if (this._stagnationStreak >= 3) {
                this.csp.thawAutoMutedAxes('stagnation');
                this.csp.decayRaysForTileExpansion();
                this._stagnationStreak = 0;
            }
        }

        // Step the self-referential Meta-CSP inside the exact same F_50/F_25/F_2 state space
        const bestValDelta = !Number.isFinite(batchBestScore)
            ? (anyCollapsed ? -2.0 : -0.5)
            : (Number.isFinite(prevBest) ? Math.max(-1.0, batchBestScore - prevBest) : 0.25);
        const aliveSpecies = new Set(this.cohortBuffer.filter((c) => c.alive).map((c) => c.speciesIdx)).size;
        const metaStep = this.csp.recordMetaOutcomeAndAdapt({
            step: this.trialRows.length,
            bestValDelta,
            cloneLift: batchImproved ? Math.min(1.0, Math.max(0, bestValDelta)) : 0,
            diversityCount: Math.max(1, aliveSpecies)
        });

        const mutedAxes = this.csp.autoMuteState.filter((a) => a.autoMuted).length;
        this.lastReport = {
            trialsSeen: this.trialRows.length,
            bestScore: this.bestTrial.primaryScore,
            bestConfig: { ...this.bestTrial.config },
            improved: batchImproved,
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
     * Feeds a single observed training/arena trial outcome back into the GoldenDynamicBoardCSP hypervisor.
     */
    recordOutcome(proposal, outcome = {}) {
        return this.recordBatchOutcomes([{ proposal, ...outcome }]);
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
