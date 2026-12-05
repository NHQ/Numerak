/**
 * BotanicalProcessSpecs: Toroidal Botanical Morphogenesis & Ontogenetic Metamorphosis
 * Specifications compiled onto the domain-free `GoldenProcessSpec` (`G_QCSP` + `G_verify`) engine.
 *
 * All verification rules (pinch-wall window, Huygens-Steiner subduction cap, step-discontinuity
 * collar quarantine, and Eikonal SDF gradient bounds) are expressed strictly via `GoldenProcessSpec`'s
 * general algebraic `invariants` and `collars` ASTs (zero botanical primitives in the core solver).
 */

import {
    PHI,
    TWO_PI,
    GOLDEN_ANGLE_RAD,
    psiG,
    sigmaG,
    quantizeGoldenGloat16,
    buildLinearChannels,
    buildGoldenGloatChannels,
    compileExpression,
    defineGoldenProcess
} from './GoldenProcessSpec.js';

export const HUYGENS_STEINER_BUDGET = 1597.0 / 2584.0; // F_17 / F_18
export const SUBDUCTION_CAP = 0.90 * HUYGENS_STEINER_BUDGET;

export const CHANNEL_LAYOUT_40 = Object.freeze({
    CLIFFORD_B: 0,
    ALPHA4: 1,
    GAMMA4: 2,
    SHELL_COUNT: 3,
    SHELL_SPACING: 4,
    SMOOTH_K: 5,
    BRAID_TWIST: 6,
    BRAID_TURNS: 7,
    ASPECT_0: 8,
    ASPECT_1: 9,
    ASPECT_2: 10,
    ASPECT_3: 11,
    ASPECT_4: 12,
    ASPECT_5: 13,
    ASPECT_6: 14,
    ASPECT_7: 15,
    PISANO_0: 16,
    PISANO_1: 17,
    PISANO_2: 18,
    PISANO_3: 19,
    CHEB_T3: 20,
    CHEB_T5: 21,
    LUCAS_DYADIC_AMP: 22,
    LUCAS_DYADIC_PHASE: 23,
    PINCH_AMP: 24,
    PINCH_ORDER: 25,
    CUSP_SHAVER_AMP: 26,
    CUSP_SHARPNESS: 27,
    CASSINI_0: 28,
    CASSINI_1: 29,
    CASSINI_2: 30,
    CASSINI_3: 31,
    CASSINI_4: 32,
    SUBDUCTION_GAIN: 33,
    COLLAR_SEAM_RADIUS: 34,
    FH16_COUPLING: 35,
    MEMBRANE_TRANSMITTANCE: 36,
    ALBEDO_R: 37,
    ALBEDO_G: 38,
    ALBEDO_B: 39
});

export const CHANNEL_NAMES_40 = Object.freeze(
    Object.entries(CHANNEL_LAYOUT_40)
        .sort((a, b) => a[1] - b[1])
        .map(([k]) => k.toLowerCase())
);

export const LATENT_NAMES_6 = Object.freeze([
    'apical_height',
    'peel_curvature',
    'leaf_twist_neg_space',
    'root_ramification',
    'corolla_bloom',
    'tendril_outgrowth'
]);

export const CASSINI_MODULI = Object.freeze([47, 25, 13, 89, 233]);

export const BOTANICAL_CHANNEL_BOUNDS_40 = (() => {
    const bounds = Array.from({ length: 40 }, () => ({ min: 0.10, max: 0.90, periodic: false }));
    const set = (idx, min, max, periodic = false) => { bounds[idx] = { min, max, periodic }; };
    set(CHANNEL_LAYOUT_40.CLIFFORD_B, 0.32, 1.32, false);
    set(CHANNEL_LAYOUT_40.ALPHA4, 0.0, 1.0, true);
    set(CHANNEL_LAYOUT_40.GAMMA4, 0.0, 1.0, true);
    set(CHANNEL_LAYOUT_40.SHELL_COUNT, 0.15, 0.95, false);
    set(CHANNEL_LAYOUT_40.SHELL_SPACING, 0.12, 0.90, false);
    set(CHANNEL_LAYOUT_40.SMOOTH_K, 0.008, 0.024, false);
    set(CHANNEL_LAYOUT_40.BRAID_TWIST, 0.10, 1.60, false);
    set(CHANNEL_LAYOUT_40.BRAID_TURNS, 0.15, 0.95, false);
    for (let a = 0; a < 8; a++) set(CHANNEL_LAYOUT_40.ASPECT_0 + a, 0.12, 0.92, false);
    for (let p = 0; p < 4; p++) set(CHANNEL_LAYOUT_40.PISANO_0 + p, 0.04, 0.92, false);
    set(CHANNEL_LAYOUT_40.CHEB_T3, 0.06, 0.90, false);
    set(CHANNEL_LAYOUT_40.CHEB_T5, 0.04, 0.92, false);
    set(CHANNEL_LAYOUT_40.LUCAS_DYADIC_AMP, 0.10, 0.90, false);
    set(CHANNEL_LAYOUT_40.LUCAS_DYADIC_PHASE, 0.0, 1.0, true);
    set(CHANNEL_LAYOUT_40.PINCH_AMP, 0.25, 0.85, false);
    set(CHANNEL_LAYOUT_40.PINCH_ORDER, 0.20, 0.95, false);
    set(CHANNEL_LAYOUT_40.CUSP_SHAVER_AMP, 0.18, 0.92, false);
    set(CHANNEL_LAYOUT_40.CUSP_SHARPNESS, 0.20, 0.95, false);
    set(CHANNEL_LAYOUT_40.CASSINI_0, 0.15, 0.90, false);
    for (let c = 1; c < 5; c++) set(CHANNEL_LAYOUT_40.CASSINI_0 + c, 0.14, 0.88, false);
    set(CHANNEL_LAYOUT_40.SUBDUCTION_GAIN, 0.20, 0.92, false);
    set(CHANNEL_LAYOUT_40.COLLAR_SEAM_RADIUS, 0.04, 0.12, false);
    set(CHANNEL_LAYOUT_40.FH16_COUPLING, 0.10, 0.92, false);
    set(CHANNEL_LAYOUT_40.MEMBRANE_TRANSMITTANCE, 0.25, 0.75, false);
    set(CHANNEL_LAYOUT_40.ALBEDO_R, 0.18, 0.82, false);
    set(CHANNEL_LAYOUT_40.ALBEDO_G, 0.42, 0.80, false);
    set(CHANNEL_LAYOUT_40.ALBEDO_B, 0.16, 0.64, false);
    return Object.freeze(bounds);
})();

const MONOTONE_RECIPES_40X6 = (() => {
    const R = Array.from({ length: 40 }, () => [0.12, 0.12, 0.12, 0.12, 0.12, 0.12, -2.4]);
    const set = (idx, w0, w1, w2, w3, w4, w5, bias) => { R[idx] = [w0, w1, w2, w3, w4, w5, bias]; };
    set(CHANNEL_LAYOUT_40.CLIFFORD_B, 3.3, 0.15, 0.12, 0.10, 0.12, 0.10, -1.8);
    set(CHANNEL_LAYOUT_40.SHELL_SPACING, 3.1, 0.15, 0.12, 0.10, 0.12, 0.10, -1.7);
    set(CHANNEL_LAYOUT_40.ALPHA4, 0.12, 3.3, 0.12, 0.10, 0.12, 0.12, -1.8);
    set(CHANNEL_LAYOUT_40.GAMMA4, 0.12, 3.1, 0.12, 0.10, 0.12, 0.12, -1.7);
    set(CHANNEL_LAYOUT_40.SHELL_COUNT, 0.15, 3.2, 0.12, 0.10, 0.12, 0.12, -1.8);
    set(CHANNEL_LAYOUT_40.SUBDUCTION_GAIN, 0.12, 2.8, 0.15, 0.15, 0.12, 0.10, -1.7);
    set(CHANNEL_LAYOUT_40.BRAID_TWIST, 0.12, 0.12, 3.4, 0.10, 0.12, 0.12, -1.8);
    set(CHANNEL_LAYOUT_40.PINCH_AMP, 0.12, 0.12, 3.0, 0.10, 0.12, 0.12, -1.7);
    set(CHANNEL_LAYOUT_40.CUSP_SHAVER_AMP, 0.12, 0.12, 3.0, 0.10, 0.12, 0.12, -1.7);
    for (let c = 0; c < 5; c++) {
        set(CHANNEL_LAYOUT_40.CASSINI_0 + c, 0.12, 0.12, 0.12, 3.2 - c * 0.05, 0.10, 0.10, -1.7);
    }
    set(CHANNEL_LAYOUT_40.PISANO_0, 0.12, 0.12, 0.12, 0.10, 3.4, 0.14, -1.9);
    set(CHANNEL_LAYOUT_40.PISANO_1, 0.12, 0.18, 0.12, 0.10, 3.1, 0.12, -1.8);
    set(CHANNEL_LAYOUT_40.ALBEDO_R, 0.10, 0.10, 0.10, 0.10, 2.9, 0.15, -1.7);
    set(CHANNEL_LAYOUT_40.CHEB_T5, 0.12, 0.12, 0.14, 0.10, 0.16, 3.5, -2.0);
    set(CHANNEL_LAYOUT_40.BRAID_TURNS, 0.12, 0.12, 0.25, 0.10, 0.12, 3.2, -1.9);
    return R;
})();

export function mapBotanicalLatent6ToChannels40(z6) {
    const z = Array.from({ length: 6 }, (_, i) => Number(z6[i] ?? 0.5));
    const hidden16 = new Float64Array(16);
    for (let h = 0; h < 16; h++) {
        const owner = Math.min(5, Math.floor(h / 3));
        let u = -0.8;
        for (let j = 0; j < 6; j++) {
            const w = quantizeGoldenGloat16(j === owner ? 2.2 : 0.14);
            u += w * z[j];
        }
        hidden16[h] = psiG(u);
    }

    const channels40 = new Float64Array(40);
    for (let i = 0; i < 40; i++) {
        const rec = MONOTONE_RECIPES_40X6[i];
        let act = rec[6];
        for (let j = 0; j < 6; j++) {
            const ownerH = Math.min(15, j * 3 + (i % 2));
            act += quantizeGoldenGloat16(rec[j]) * (0.65 * z[j] + 0.35 * hidden16[ownerH]);
        }
        const unit = sigmaG(act);
        const b = BOTANICAL_CHANNEL_BOUNDS_40[i];
        channels40[i] = b.min + (b.max - b.min) * unit;
    }
    return channels40;
}

function smaxTau(a, b, tau = 0.012) {
    const d = a - b;
    return 0.5 * (a + b + Math.sqrt(d * d + 4.0 * tau * tau));
}

function evalEllipticTorusSDF(px, py, pz, majorR, minorR, poloidalB) {
    const qx = Math.hypot(px, pz) - majorR;
    const qy = py / Math.max(1e-4, poloidalB / Math.max(1e-4, minorR));
    return Math.hypot(qx, qy) - minorR;
}

export function evalToroidalBotanicalSpecimen(channels40, { targetStage = null } = {}) {
    const ch = channels40;
    const apical = Math.min(1.25, Math.max(0, (ch[CHANNEL_LAYOUT_40.CLIFFORD_B] - 0.30) / 1.0));
    const peel = Math.min(1.0, Math.max(0, ch[CHANNEL_LAYOUT_40.ALPHA4]));
    const leaf = Math.min(1.0, Math.max(0, ch[CHANNEL_LAYOUT_40.BRAID_TWIST] / 1.6));
    const root = Math.min(1.0, Math.max(0, ch[CHANNEL_LAYOUT_40.CASSINI_0]));
    const bloom = Math.min(1.0, Math.max(0, ch[CHANNEL_LAYOUT_40.PISANO_0]));
    const tendril = Math.min(1.0, Math.max(0, ch[CHANNEL_LAYOUT_40.CHEB_T5]));

    const b0 = 1.75 + 0.25 * apical;
    const r0 = 0.18;
    const roles = ['STELE_STEM:POS_POS'];
    let branchCount = 0;
    let minPoloidalB = b0;
    if (peel >= 0.45) {
        branchCount = Math.min(4, 1 + Math.floor((peel - 0.45) * 6.0));
        const gammaPeel = 0.58;
        for (let k = 1; k <= branchCount; k++) {
            const bk = b0 * Math.pow(PHI, -gammaPeel * k);
            if (bk < minPoloidalB) minPoloidalB = bk;
        }
        roles.push('PEELING_BRANCH:POS_POS');
    }
    const leafCount = leaf >= 0.38 ? (2 + Math.floor((leaf - 0.38) * 6.0)) : 0;
    if (leafCount > 0) roles.push('CROSSING_LEAF:NEG_POS');
    const rootCount = root >= 0.35 ? (2 + Math.floor((root - 0.35) * 5.0)) : 0;
    if (rootCount > 0) roles.push('LATERAL_ROOT:POS_POS');
    const petalCount = bloom >= 0.52 ? (3 + Math.floor((bloom - 0.52) * 5.0)) : 0;
    if (petalCount > 0) roles.push('COROLLA_PETAL:NEG_POS', 'CHILD_STAMEN:POS_POS');
    const tendrilCount = tendril >= 0.58 ? (1 + Math.floor((tendril - 0.58) * 3.0)) : 0;
    if (tendrilCount > 0) roles.push('CHILD_TENDRIL:POS_NEG');

    const smoothK = ch[CHANNEL_LAYOUT_40.SMOOTH_K];
    const pinchAmp = ch[CHANNEL_LAYOUT_40.PINCH_AMP];
    const pinchEps0 = 0.0085 + 0.0105 * ((smoothK - 0.008) / 0.016) * (1.0 - 0.25 * Math.abs(pinchAmp - 0.55));
    const subductionGain = ch[CHANNEL_LAYOUT_40.SUBDUCTION_GAIN];
    const cassiniMean = 0.2 * (
        ch[CHANNEL_LAYOUT_40.CASSINI_0] +
        ch[CHANNEL_LAYOUT_40.CASSINI_1] +
        ch[CHANNEL_LAYOUT_40.CASSINI_2] +
        ch[CHANNEL_LAYOUT_40.CASSINI_3] +
        ch[CHANNEL_LAYOUT_40.CASSINI_4]
    );
    const subductionDelta = Math.tanh(subductionGain * (0.65 + 0.45 * cassiniMean)) * 0.88 * HUYGENS_STEINER_BUDGET;

    const evalSceneSDF = (x, y, z) => {
        let d = evalEllipticTorusSDF(x - 0.50, y - 0.35 * apical, z, 0.52, r0, b0);
        if (leafCount > 0) {
            const fa = evalEllipticTorusSDF(x - 0.32, y - 0.42, z, 0.38, 0.11 + 0.04 * leaf, 0.85);
            const fb = evalEllipticTorusSDF(x - 0.40, y - 0.42, z - 0.05, 0.36, 0.10, 0.82);
            const dLeaf = smaxTau(fa, -fb, Math.max(0.008, smoothK));
            d = -smaxTau(-d, -dLeaf, 0.010);
        }
        if (petalCount > 0) {
            const dCorolla = evalEllipticTorusSDF(x, y - (0.72 + 0.32 * apical), z, 0.24 + 0.08 * bloom, 0.07, 0.45);
            d = -smaxTau(-d, -dCorolla, 0.010);
        }
        if (tendrilCount > 0) {
            const coilX = x - 0.18 * Math.cos(9.6 * y);
            const coilZ = z - 0.18 * Math.sin(10.5 * y);
            const dTendril = Math.hypot(coilX, coilZ) - 0.035;
            d = -smaxTau(-d, -dTendril, 0.010);
        }
        return d;
    };

    let minGradNorm = Infinity;
    let occHarmony = 0;
    const hEps = 1e-3;
    for (let k = 0; k < 16; k++) {
        const az = k * GOLDEN_ANGLE_RAD;
        const rad = 0.08 + 0.24 * ((k % 4) / 3);
        const py = -0.25 + 1.35 * (k / 15);
        const px = rad * Math.cos(az);
        const pz = rad * Math.sin(az);
        const f0 = evalSceneSDF(px, py, pz);
        const gx = (evalSceneSDF(px + hEps, py, pz) - f0) / hEps;
        const gy = (evalSceneSDF(px, py + hEps, pz) - f0) / hEps;
        const gz = (evalSceneSDF(px, py, pz + hEps) - f0) / hEps;
        const gNorm = Math.hypot(gx, gy, gz);
        if (gNorm < minGradNorm) minGradNorm = gNorm;
        const softOcc = 1.0 / (1.0 + Math.exp(f0 * 14.0));
        occHarmony += softOcc * (1.0 - 0.35 * softOcc);
    }
    occHarmony /= 16.0;

    const cassiniHarmony = 1.0 - Math.abs(cassiniMean - 0.62);
    const phaseCoherence = 0.5 + 0.5 * Math.cos(TWO_PI * (ch[CHANNEL_LAYOUT_40.ALPHA4] - PHI * ch[CHANNEL_LAYOUT_40.GAMMA4]));
    const organRichness = (
        14.0 * Math.min(1.1, apical) +
        (branchCount > 0 ? 12.0 + 2.5 * branchCount : 3.0 * peel) +
        (leafCount > 0 ? 14.0 + 1.5 * Math.min(4, leafCount) : 2.0 * leaf) +
        (rootCount > 0 ? 10.0 + 1.2 * Math.min(4, rootCount) : 2.0 * root) +
        (petalCount > 0 ? 14.0 + 1.4 * Math.min(5, petalCount) : 0) +
        (tendrilCount > 0 ? 12.0 + 2.0 * Math.min(3, tendrilCount) : 0)
    );

    let stageBonus = 0;
    if (targetStage === 'Stage0_Seedling') {
        stageBonus = (peel < 0.42 && rootCount >= 2 ? 18.0 : -6.0);
    } else if (targetStage === 'Stage1_PeelingStele') {
        stageBonus = (branchCount >= 1 && leafCount >= 2 ? 16.0 : -4.0);
    } else if (targetStage === 'Stage2_CrossingBlades') {
        stageBonus = (leafCount >= 3 && rootCount >= 3 ? 16.0 : -4.0);
    } else if (targetStage === 'Stage3_CorollaCup') {
        stageBonus = (petalCount >= 3 ? 16.0 : -6.0);
    } else if (targetStage === 'Stage4_ExtrapolatedTendril') {
        stageBonus = (petalCount >= 3 && tendrilCount >= 1 ? 20.0 : -6.0);
    }

    const eikonalBonus = 10.0 * Math.max(0, 1.0 - Math.abs(minGradNorm - 1.0));
    const primaryScore = (
        organRichness +
        14.0 * occHarmony +
        10.0 * cassiniHarmony +
        6.0 * phaseCoherence +
        eikonalBonus +
        stageBonus
    );

    const collapsed = !(minPoloidalB > 0.40 && Number.isFinite(primaryScore));
    const nicheSignature = roles.join('|');

    return {
        primaryScore,
        secondaryScore: organRichness,
        collapsed,
        nicheSignature,
        telemetry: {
            peelSignal: peel,
            pinchEps0,
            subductionDelta,
            minGradNorm,
            minPoloidalB
        }
    };
}

function buildBotanicalVerificationRules() {
    // Expressed strictly via GoldenProcessSpec's general algebraic expression ASTs
    return {
        invariants: [
            {
                name: 'pinch_window',
                ast: compileExpression('pinchEps0 >= 0.00805 and pinchEps0 <= 0.01995')
            },
            {
                name: 'subduction_cap',
                ast: compileExpression(`abs(subductionDelta) <= ${SUBDUCTION_CAP}`)
            },
            {
                name: 'non_singular_sdf',
                ast: compileExpression('minGradNorm > 0.00001')
            }
        ],
        collars: [
            {
                name: 'peel_discontinuity_collar',
                penalty: 10,
                ast: compileExpression('abs(peelSignal - 0.45) > 0.018')
            },
            {
                name: 'eikonal_gradient_margin',
                penalty: 8,
                ast: compileExpression('minGradNorm >= 0.12')
            }
        ]
    };
}

export function createBotanicalMorphogenesisSpec({
    mode = 'latent6d',
    channelsPerAxis = 24,
    stepsPerPhase = 10
} = {}) {
    const { invariants, collars } = buildBotanicalVerificationRules();

    if (mode === 'direct40d') {
        const axes40 = BOTANICAL_CHANNEL_BOUNDS_40.map((b, idx) => {
            const axName = CHANNEL_NAMES_40[idx];
            const cnt = Math.min(32, Math.max(8, channelsPerAxis));
            return {
                name: axName,
                topology: b.periodic ? 'periodic' : 'linear',
                scale: b.periodic ? 'angle' : 'glog',
                bounds: [b.min, b.max],
                count: cnt,
                channels: b.periodic
                    ? buildLinearChannels(axName, b.min, b.max, cnt, { periodic: true })
                    : buildGoldenGloatChannels(axName, Math.max(1e-4, b.min), b.max, cnt)
            };
        });

        return defineGoldenProcess({
            name: 'ToroidalBotanicalDirect40D',
            axes: axes40,
            solverConfig: {
                extendedCapacity: true,
                wShear: 12,
                wRecourse: 14,
                maxPairAxes: 16,
                maxShearAxes: 40,
                maxBatchCandidates: 192
            },
            invariants,
            collars,
            verifiers: [{ kind: 'gpu_cpu_parity', args: [], opts: {} }],
            phases: [
                { name: 'Direct40D_Morphogenesis', steps: stepsPerPhase, minScore: 65, requireConfirmed: true }
            ],
            evaluate: (cfg) => {
                const ch40 = new Float64Array(40);
                for (let i = 0; i < 40; i++) {
                    ch40[i] = Number(
                        cfg[CHANNEL_NAMES_40[i]] ??
                        0.5 * (BOTANICAL_CHANNEL_BOUNDS_40[i].min + BOTANICAL_CHANNEL_BOUNDS_40[i].max)
                    );
                }
                return evalToroidalBotanicalSpecimen(ch40);
            }
        });
    }

    const axes6 = LATENT_NAMES_6.map((axName) => ({
        name: axName,
        topology: 'linear',
        scale: 'glog',
        bounds: [0.04, 1.24],
        count: channelsPerAxis,
        channels: buildGoldenGloatChannels(axName, 0.04, 1.24, channelsPerAxis)
    }));

    return defineGoldenProcess({
        name: 'ToroidalBotanicalLatent6D',
        axes: axes6,
        solverConfig: {
            wShear: 12,
            wRecourse: 14,
            maxPairAxes: 6,
            maxShearAxes: 6,
            maxBatchCandidates: 160
        },
        invariants,
        collars,
        verifiers: [{ kind: 'gpu_cpu_parity', args: [], opts: {} }],
        phases: [
            { name: 'Stage0_Seedling', steps: stepsPerPhase, minScore: 45, requireConfirmed: true },
            { name: 'Stage1_PeelingStele', steps: stepsPerPhase, minScore: 65, requireConfirmed: true },
            { name: 'Stage2_CrossingBlades', steps: stepsPerPhase, minScore: 72, requireConfirmed: true },
            { name: 'Stage3_CorollaCup', steps: stepsPerPhase, minScore: 82, requireConfirmed: true },
            { name: 'Stage4_ExtrapolatedTendril', steps: stepsPerPhase, minScore: 92, requireConfirmed: true }
        ],
        evaluate: (cfg, ctx = {}) => {
            const z6 = LATENT_NAMES_6.map((k) => Number(cfg[k] ?? 0.35));
            const ch40 = mapBotanicalLatent6ToChannels40(z6);
            return evalToroidalBotanicalSpecimen(ch40, { targetStage: ctx.phase || null });
        }
    });
}
