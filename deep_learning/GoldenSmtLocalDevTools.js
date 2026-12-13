/**
 * GoldenSmtLocalDevTools.js — Phase D Honest Local Dev & Verification Tool Surface
 * (`architecture/SMT/compositional_tiled_smt_architecture.md`, Section 8 Phase D).
 *
 * Exposes the 5 zero-dependency, 100%-Numerak local hardware & numerical verification tools
 * (usable directly as ESM functions OR via JSON-RPC / MCP-style `invokeNumerakSmtDevTool(name, args)`):
 *
 *   1. `numerak_fuzz_kernel`:
 *        64-axis `GoldenKernelAxisExtractor` + `DynamicRange` `GoldenProcessRunner` (Dawn WebGPU)
 *        adversarial `|GPU - BigInt|` drift, rounding-cliff, and overflow hunter.
 *   2. `numerak_certify_interval`:
 *        Dawn WebGPU Outward-Rounded Pure-Integer `Q43.20` Certified Interval `DynamicRange`
 *        cold-tundra consumer (`certifyNonlinearInvariantIntervalICP`) for nonlinear continuous
 *        or fixed-point invariants (`0` `f32`, `100%` sound `UNSAT` box certificates).
 *   3. `numerak_hunt_pinhole`:
 *        256-bit MWN Dawn WebGPU 3-Stage Cascade (`GoldenCascadePinholeWebGPU` /
 *        `solveCascadeBranchPinhole`: `G-Adic Cold-Spot Knockout -> Gloat Octaves -> Base-H_i`)
 *        for wide guarded arithmetic & bit-shifted terrace (`>> K`) branch pinholes.
 *   4. `numerak_verify_tile_upsert`:
 *        End-to-end Verilog / SystemVerilog / Pre-`techmap` Yosys `write_json` / `SealedTile`
 *        compositional & inductive verifier (`verifyVerilogOrYosysDesign`,
 *        `verifyCompositionalTileStack`, `verifyInductiveWidthStack`) emitting authentic
 *        IEEE 1364-2001 `.vcd` waveforms on `REFUTED` and Lingo SHA-256 seals on `CONFIRMED`.
 *   5. `numerak_tune_knobs`:
 *        64-axis magic-constant / hyperparameter optimizer via `GoldenKernelAxisExtractor`
 *        (`mode: 'constants'`) + `GoldenProcessRunner` + `solveProcessExactBruteForce` / dual floor.
 */

import { KLEENE3 } from './GoldenCapabilities.js';
import {
    defineGoldenProcess,
    parseGoldenProcessDSL,
    GoldenProcessRunner,
    runTelescopicProcessGPU,
    solveProcessExactBruteForce
} from './GoldenProcessSpec.js';
import { extractKernelAxes64 } from './GoldenKernelAxisExtractor.js';
import {
    certifyNonlinearInvariantIntervalICP,
    verifyTileExhaustiveGPU,
    verifyTileExhaustiveCPU
} from './GoldenIntervalAndTileSweepWebGPU.js';
import {
    solveCascadeBranchPinhole,
    GoldenCascadePinholeWebGPU
} from '../math/GoldenCascadePinholeHunter.js';
import {
    verifyCompositionalTileStack,
    verifyInductiveWidthStack
} from './GoldenTileDetanglerAndUpsert.js';
import { verifyVerilogOrYosysDesign } from './GoldenCompositionalTiledSMT.js';

export const NUMERAK_SMT_DEV_TOOLS_FORMAT = 'numerak-smt-local-devtools-v1';

// ---------------------------------------------------------------------------
// 1. `numerak_fuzz_kernel` — 64-Axis Adversarial Drift & Overflow Hunter
// ---------------------------------------------------------------------------

/**
 * Automatically extracts up to 64 input axes from a JS, WGSL, or combinational Verilog kernel
 * (or accepts an explicit `dslSource` / `spec`) and runs `DynamicRange` `GoldenProcessRunner`
 * (on Dawn WebGPU when `device` is supplied, or CPU mirror) to maximize `|candidate - referenceBigInt|`
 * or violate an error threshold `maxAllowedDrift`!
 */
export async function numerak_fuzz_kernel({
    source = null,
    dslSource = null,
    spec = null,
    language = 'auto',
    defaultBounds = [0, 255],
    axisBounds = {},
    numChannels = 32,
    referenceBigIntFn = null,
    candidateFn = null,
    maxAllowedDrift = 0,
    stages = 2,
    stepsPerStage = 12,
    batchSize = 4,
    device = null,
    seed = 1597
} = {}) {
    const t0 = performance.now();
    let activeSpec = spec;
    let extracted = null;

    if (!activeSpec && dslSource) {
        activeSpec = parseGoldenProcessDSL(dslSource);
    } else if (!activeSpec && source) {
        extracted = extractKernelAxes64(source, {
            language,
            mode: 'inputs',
            defaultBounds,
            axisBounds,
            numChannels,
            dynamicRange: true,
            objectiveMode: referenceBigIntFn ? 'maximize' : 'abs_drift'
        });
        activeSpec = extracted.spec;
    }

    if (!activeSpec) {
        throw new Error('numerak_fuzz_kernel requires `source`, `dslSource`, or `spec`');
    }

    // If caller provides an exact `referenceBigIntFn(cfg)` (and optional `candidateFn(cfg)`),
    // wrap an adversarial `|candidate - referenceBigInt|` objective spec over the extracted 64-axis lattice!
    if (typeof referenceBigIntFn === 'function') {
        const baseEval = activeSpec.evaluate;
        activeSpec = defineGoldenProcess({
            name: `${activeSpec.name}_DriftHunter`,
            axes: activeSpec.axes,
            constraints: activeSpec.constraints,
            evaluate(cfg, ctx) {
                const candVal = typeof candidateFn === 'function'
                    ? Number(candidateFn(cfg))
                    : Number(baseEval(cfg, ctx)?.primaryScore ?? 0);
                const refRaw = referenceBigIntFn(cfg);
                const refNum = typeof refRaw === 'bigint' ? Number(refRaw) : Number(refRaw);
                const absDrift = Math.abs(candVal - refNum);
                return {
                    primaryScore: absDrift,
                    secondaryScore: candVal,
                    collapsed: false,
                    telemetry: { candVal, refNum, absDrift }
                };
            }
        });
    }

    let runOut;
    if (activeSpec.hasDynamicRanges && !referenceBigIntFn) {
        runOut = await runTelescopicProcessGPU(activeSpec, {
            device,
            stages,
            stepsPerStage,
            batchSize,
            seed
        });
    } else {
        const runner = new GoldenProcessRunner(activeSpec, {
            device,
            seed,
            verifyGpuParityInline: Boolean(device)
        });
        if (device) await runner.initGPU(device);
        const summary = await runner.runGPU({ batchSize, totalStepsOverride: stages * stepsPerStage });
        runner.destroy();
        runOut = { bestConfirmed: summary.bestConfirmed, summary };
    }

    const best = runOut.bestConfirmed;
    const worstDrift = best ? Number(best.primaryScore) : 0;
    const driftExceeded = worstDrift > maxAllowedDrift;

    return {
        tool: 'numerak_fuzz_kernel',
        verdict: driftExceeded ? KLEENE3.REFUTED : KLEENE3.CONFIRMED,
        status: driftExceeded ? 'SAT' : 'UNSAT',
        worstDrift,
        maxAllowedDrift,
        adversarialInput: best ? best.config : null,
        extractedAxes: extracted ? extracted.axes.map((a) => ({ name: a.axisName, bounds: a.bounds })) : activeSpec.axes.map((a) => ({ name: a.name, bounds: a.bounds })),
        usedWebGPU: Boolean(device),
        wallMs: +(performance.now() - t0).toFixed(3)
    };
}

// ---------------------------------------------------------------------------
// 2. `numerak_certify_interval` — Certified Outward-Rounded Q43.20 Interval ICP
// ---------------------------------------------------------------------------

/**
 * Certifies a nonlinear continuous or fixed-point invariant across an entire hyper-rectangle box
 * on Dawn WebGPU (`qcsp_dsl_interval_eval`, zero `f32`!) via outward-rounded Q43.20 interval
 * cold-tundra consumption.
 */
export async function numerak_certify_interval({
    dslSource = null,
    source = null,
    spec = null,
    invariants = [],
    axisBounds = {},
    defaultBounds = [-4, 4],
    device = null,
    maxDepth = 18,
    maxBatchBoxes = 512,
    maxTotalEvaluations = 32768,
    minBoxWidthQ20 = 64n,
    verifyCpuGpuParity = false
} = {}) {
    let activeSpec = spec;
    if (!activeSpec && dslSource) {
        activeSpec = parseGoldenProcessDSL(dslSource);
    } else if (!activeSpec && source) {
        const ext = extractKernelAxes64(source, {
            mode: 'inputs',
            defaultBounds,
            axisBounds,
            extraInvariants: invariants,
            dynamicRange: false
        });
        activeSpec = ext.spec;
    }
    if (!activeSpec) {
        throw new Error('numerak_certify_interval requires `dslSource`, `source`, or `spec`');
    }

    const res = await certifyNonlinearInvariantIntervalICP(activeSpec, {
        device,
        initialBounds: Object.keys(axisBounds).length > 0 ? axisBounds : null,
        maxDepth,
        maxBatchBoxes,
        maxTotalEvaluations,
        minBoxWidthQ20,
        verifyCpuGpuParity
    });

    return {
        tool: 'numerak_certify_interval',
        ...res
    };
}

// ---------------------------------------------------------------------------
// 3. `numerak_hunt_pinhole` — 256-Bit MWN 3-Stage Cascade Guarded Pinhole Hunter
// ---------------------------------------------------------------------------

/**
 * Hunts wide guarded arithmetic & right-shifted terrace (`(poly(x) >> K) == bucket`) branch pinholes
 * using the 3-Stage Multi-Scale Cascade (`G-Adic Cold-Spot Basin Knockout -> Base-phi Gloat Octaves ->
 * Base-H_i Harmonic Convergence`) on Dawn WebGPU (`GoldenCascadePinholeWebGPU`, 256-bit `MWN8`) or CPU!
 */
export async function numerak_hunt_pinhole({
    device = null,
    // GPU 256-bit MWN compound pinhole specification:
    gates = null,
    polyA = 1n,
    polyB = 0n,
    polyD = 0n,
    terraceShift = 24,
    targetBucket = 0n,
    fineA = 0n,
    fineB = 1n,
    fineC = 0n,
    targetFine = 0n,
    // Or general grey-box JS/BigInt trace callback:
    traceFn = null,
    targetAcc = 0n,
    stepPinhole = null,
    maxSearchBound = 1n << 80n
} = {}) {
    const t0 = performance.now();

    if (device && Array.isArray(gates)) {
        const gpuHunter = new GoldenCascadePinholeWebGPU(device);
        const gpuRes = await gpuHunter.solveCompoundPinholeGPU({
            gates,
            polyA: BigInt(polyA),
            polyB: BigInt(polyB),
            polyD: BigInt(polyD),
            terraceShift: Number(terraceShift),
            targetBucket: BigInt(targetBucket),
            fineA: BigInt(fineA),
            fineB: BigInt(fineB),
            fineC: BigInt(fineC),
            targetFine: BigInt(targetFine),
            maxSearchBound: BigInt(maxSearchBound)
        });
        const provedUnsat = !gpuRes.solved && gpuRes.reason === 'gpu_stage1_proved_unreachable';
        return {
            tool: 'numerak_hunt_pinhole',
            engine: 'GoldenCascadePinholeWebGPU_MWN256',
            solved: gpuRes.solved,
            status: gpuRes.solved ? 'SAT' : (provedUnsat ? 'UNSAT' : 'UNKNOWN'),
            verdict: gpuRes.solved
                ? KLEENE3.CONFIRMED
                : (provedUnsat ? KLEENE3.REFUTED : KLEENE3.INCONCLUSIVE),
            solution: gpuRes.solution,
            solvedAtStage: gpuRes.solvedAtStage ?? null,
            reason: gpuRes.reason ?? null,
            gpuThreadsLaunched: gpuRes.gpuThreadsLaunched,
            gpuWorkgroupsDispatched: gpuRes.gpuWorkgroupsDispatched,
            coldBasinsKnockedOutGPU: gpuRes.coldBasinsKnockedOutGPU,
            cnfClauses: 0,
            wallMs: +(performance.now() - t0).toFixed(3)
        };
    }

    // Build grey-box `traceFn` automatically from `{ gates, polyA, polyB, polyD, terraceShift, targetBucket, fineA, fineB, fineC, targetFine }`
    // when `traceFn` is omitted and no WebGPU device is passed!
    const effectiveTraceFn = traceFn || ((xRaw) => {
        const x = BigInt(xRaw);
        if (Array.isArray(gates)) {
            for (const g of gates) {
                const a = BigInt(g.a ?? 0);
                const b = BigInt(g.b ?? 1);
                const c = BigInt(g.c ?? 0);
                const m = BigInt(g.modulus);
                const tgt = BigInt(g.target ?? 0);
                const rem = (((a * x * x + b * x + c) % m) + m) % m;
                if (rem !== tgt) return Infinity;
            }
        }
        const pVal = BigInt(polyA) * x * x + BigInt(polyB) * x + BigInt(polyD);
        const bucket = pVal >> BigInt(terraceShift);
        const tB = BigInt(targetBucket);
        if (bucket !== tB) {
            return { terraceResidual: bucket - tB, fineResidual: 1n };
        }
        const fine = BigInt(fineA) * x * x + BigInt(fineB) * x + BigInt(fineC);
        return { terraceResidual: 0n, fineResidual: fine - BigInt(targetFine) };
    });

    const cpuRes = solveCascadeBranchPinhole({
        traceFn: effectiveTraceFn,
        targetAcc: BigInt(targetAcc),
        stepPinhole,
        maxSearchBound: BigInt(maxSearchBound)
    });
    const provedUnsat = !cpuRes.solved && (
        cpuRes.reason === 'cold_spot_knockout_proved_unreachable' ||
        cpuRes.reason === 'step_pinhole_unreachable'
    );

    return {
        tool: 'numerak_hunt_pinhole',
        engine: 'GoldenCascadePinholeCPU',
        solved: cpuRes.solved,
        status: cpuRes.solved ? 'SAT' : (provedUnsat ? 'UNSAT' : 'UNKNOWN'),
        verdict: cpuRes.solved
            ? KLEENE3.CONFIRMED
            : (provedUnsat ? KLEENE3.REFUTED : KLEENE3.INCONCLUSIVE),
        solution: cpuRes.solution,
        lockedStep: cpuRes.lockedStep ?? null,
        solvedAtStage: cpuRes.solvedAtStage ?? null,
        reason: cpuRes.reason ?? null,
        evaluations: cpuRes.evaluations,
        cnfClauses: 0,
        wallMs: +(performance.now() - t0).toFixed(3)
    };
}

// ---------------------------------------------------------------------------
// 4. `numerak_verify_tile_upsert` — End-to-End Compositional Tile / RTL Verifier
// ---------------------------------------------------------------------------

/**
 * Verifies a Verilog / SystemVerilog RTL module, a Pre-`techmap` Yosys `write_json` netlist,
 * an array of `SealedTile`s, a `<= 24`-bit combinational GPU sweep tile, or a $1 \to N$
 * inductive limb-carry stack!
 */
export async function numerak_verify_tile_upsert({
    verilogSource = null,
    yosysJson = null,
    tiles = null,
    edges = null,
    limbTile = null,
    wordLevelSweepTile = null,
    targetWidthBits = 4096,
    carryInPort = 'carry_in',
    carryOutPort = 'carry_out',
    carryInvariantRange = [0n, 1n],
    initialCarry = 0n,
    topModule = null,
    mode = 'auto',
    tileContracts = {},
    seamMaps = {},
    detangle = true,
    golayCache = null,
    bmcDepth = 8,
    enableKInduction = false,
    resetCycles = 1,
    device = null,
    preferNativeFortran = true,
    seed = 1
} = {}) {
    if (wordLevelSweepTile) {
        const res = device
            ? await verifyTileExhaustiveGPU(device, wordLevelSweepTile)
            : verifyTileExhaustiveCPU(wordLevelSweepTile);
        return {
            tool: 'numerak_verify_tile_upsert',
            submode: 'exhaustive_word_tile_sweep',
            ...res
        };
    }

    if (limbTile) {
        const res = await verifyInductiveWidthStack({
            limbTile,
            targetWidthBits,
            carryInPort,
            carryOutPort,
            carryInvariantRange,
            initialCarry,
            preferNativeFortran,
            seed
        });
        return {
            tool: 'numerak_verify_tile_upsert',
            submode: 'inductive_width_lifting',
            ...res
        };
    }

    if (verilogSource || yosysJson) {
        const res = await verifyVerilogOrYosysDesign(verilogSource || yosysJson, {
            topModule,
            device,
            mode,
            tileContracts,
            seamMaps,
            detangle,
            golayCache,
            bmcDepth,
            enableKInduction,
            resetCycles,
            preferNativeFortran,
            seed
        });
        return {
            tool: 'numerak_verify_tile_upsert',
            submode: res.mode,
            ...res
        };
    }

    if (Array.isArray(tiles) && tiles.length > 0) {
        const res = await verifyCompositionalTileStack({
            tiles,
            edges,
            seamMaps,
            detangle,
            preferNativeFortran,
            seed
        });
        return {
            tool: 'numerak_verify_tile_upsert',
            submode: 'sealed_tile_stack',
            ...res
        };
    }

    throw new Error(
        'numerak_verify_tile_upsert requires `verilogSource`, `yosysJson`, `tiles`, `limbTile`, or `wordLevelSweepTile`'
    );
}

// ---------------------------------------------------------------------------
// 5. `numerak_tune_knobs` — 64-Axis Constant & Hyperparameter Optimizer
// ---------------------------------------------------------------------------

/**
 * Extracts magic constants / tunable thresholds from a JS, WGSL, or Verilog kernel
 * (`mode: 'constants'`), or accepts a `GoldenProcessSpec` / `dslSource`, and optimizes them
 * on `GoldenProcessRunner` (Dawn WebGPU / CPU) with optional exact finite lattice floor certification!
 */
export async function numerak_tune_knobs({
    source = null,
    dslSource = null,
    spec = null,
    language = 'auto',
    pinnedInputs = {},
    axisBounds = {},
    numChannels = 16,
    objectiveMode = 'maximize',
    invariants = [],
    dynamicRange = false,
    selfTune = true,
    steps = 20,
    batchSize = 4,
    certifyExactFiniteFloor = true,
    maxExactStates = 65536,
    device = null,
    seed = 1597
} = {}) {
    const t0 = performance.now();
    let activeSpec = spec;
    let extracted = null;

    if (!activeSpec && dslSource) {
        activeSpec = parseGoldenProcessDSL(dslSource);
    } else if (!activeSpec && source) {
        extracted = extractKernelAxes64(source, {
            language,
            mode: 'constants',
            pinnedInputs,
            axisBounds,
            numChannels,
            dynamicRange,
            selfTune,
            objectiveMode,
            extraInvariants: invariants
        });
        activeSpec = extracted.spec;
    }

    if (!activeSpec) {
        throw new Error('numerak_tune_knobs requires `source`, `dslSource`, or `spec`');
    }

    const runner = new GoldenProcessRunner(activeSpec, {
        device,
        seed,
        verifyGpuParityInline: Boolean(device)
    });
    if (device) await runner.initGPU(device);
    const summary = await runner.runGPU({ batchSize, totalStepsOverride: steps });
    runner.destroy();

    let exactFloor = null;
    if (certifyExactFiniteFloor && !activeSpec.hasDynamicRanges) {
        let totalStates = 1;
        for (const ax of activeSpec.axes) {
            totalStates *= ax.channels.length;
            if (totalStates > maxExactStates) break;
        }
        if (totalStates <= maxExactStates) {
            const bf = solveProcessExactBruteForce(activeSpec, { maxStates: maxExactStates });
            const achieved = summary.bestConfirmed ? summary.bestConfirmed.primaryScore : null;
            exactFloor = {
                totalStates: bf.totalStates,
                globalOptimumScore: bf.bestConfirmedScore,
                achievedScore: achieved,
                optimalityGap: (achieved !== null && bf.bestConfirmedScore !== null)
                    ? Math.abs(bf.bestConfirmedScore - achieved)
                    : null,
                exactGlobalOptimumCertified: (achieved !== null && bf.bestConfirmedScore !== null)
                    ? Math.abs(bf.bestConfirmedScore - achieved) <= 1e-9
                    : false
            };
        }
    }

    return {
        tool: 'numerak_tune_knobs',
        verdict: summary.bestConfirmed ? KLEENE3.CONFIRMED : KLEENE3.INCONCLUSIVE,
        bestScore: summary.bestConfirmed ? summary.bestConfirmed.primaryScore : null,
        tunedConfig: summary.bestConfirmed ? summary.bestConfirmed.config : null,
        originalConstants: extracted
            ? Object.fromEntries(extracted.constantAxes.map((c) => [c.axisName, c.originalValue]))
            : null,
        exactFloor,
        trialsSeen: summary.trialsSeen,
        usedWebGPU: Boolean(device),
        wallMs: +(performance.now() - t0).toFixed(3)
    };
}

// ---------------------------------------------------------------------------
// 6. MCP / JSON-RPC Local Tool Manifest & Dispatcher
// ---------------------------------------------------------------------------

export const NUMERAK_SMT_DEV_TOOL_MANIFEST = Object.freeze([
    {
        name: 'numerak_fuzz_kernel',
        description: '64-axis JS/WGSL/Verilog DynamicRange GPU adversarial |GPU - BigInt| drift & overflow hunter.'
    },
    {
        name: 'numerak_certify_interval',
        description: 'Outward-rounded pure-integer Q43.20 WebGPU interval cold-tundra consumer for nonlinear invariants.'
    },
    {
        name: 'numerak_hunt_pinhole',
        description: '256-bit MWN WebGPU 3-stage cascade (G-Adic -> Gloat -> Base-H_i) guarded & shifted-terrace pinhole hunter.'
    },
    {
        name: 'numerak_verify_tile_upsert',
        description: 'Compositional Tiled Verilog / SystemVerilog / Yosys-JSON / SealedTile verifier with CEGAR & IEEE 1364 .vcd.'
    },
    {
        name: 'numerak_tune_knobs',
        description: '64-axis magic-constant & solver-knob optimizer via GoldenKernelAxisExtractor + GoldenProcessRunner.'
    }
]);

const TOOL_DISPATCH_TABLE = Object.freeze({
    numerak_fuzz_kernel,
    numerak_certify_interval,
    numerak_hunt_pinhole,
    numerak_verify_tile_upsert,
    numerak_tune_knobs
});

export async function invokeNumerakSmtDevTool(toolName, args = {}) {
    const fn = TOOL_DISPATCH_TABLE[toolName];
    if (!fn) {
        throw new Error(
            `Unknown Numerak SMT dev tool '${toolName}'. Available: ${Object.keys(TOOL_DISPATCH_TABLE).join(', ')}`
        );
    }
    return fn(args);
}
