#!/usr/bin/env node
/**
 * Numerak Mainline Fortran 2018 Pure-Integer SAT Backend, Multi-Cycle BMC / RTL Miter /
 * Power-Flow Bug Finder, Reusable QCSP-DSL Weights & Bidirectional Fortran-AST <-> QCSP-DSL
 * WebGPU Transformer Verification Suite.
 *
 * Usage:
 *   node tests/webgpu/golden_fortran_sat_bmc_and_dsl_bridge_test.js
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getOrInitRuntime } from '../../runtime_init.js';
import { KLEENE3 } from '../../deep_learning/GoldenCapabilities.js';
import {
    FIB_CLOSED_L7,
    solveBandCDCLGloat252,
    createGoldenPRNG
} from '../../deep_learning/GoldenBooleanLogic.js';
import {
    GoldenProcessRunner,
    solveProcessExactBruteForce
} from '../../deep_learning/GoldenProcessSpec.js';
import {
    createSolverIR,
    solveGoldenIR,
    sealResultToLingo,
    verifyLingoSeal
} from '../../deep_learning/GoldenSolverIR.js';
import {
    resolveGfortranCompiler,
    auditFortranZeroFloats,
    ensureFortranBandCdclBinary,
    solveCnfWithFortranBandCDCL,
    compileAndRunFortranDriver,
    closeSharedFortranBandCdclDaemon
} from '../../engine/fortran/GoldenFortranSatBackend.js';
import {
    parseFortranToAST,
    printFortranFromAST,
    evaluateFortranAST,
    analyzeFortranASTKleeneHazards,
    compileFortranASTToQcspDSL,
    decompileQcspDSLToFortranAST,
    findFortranMiterBug,
    runMultiCycleBmcBugFinder,
    findPowerFlowSwitchingBug
} from '../../deep_learning/GoldenFortranASTBridge.js';
import {
    QCSP_DSL_ONLY_WEIGHTS_FORMAT,
    FORTRAN_DSL_BIDIR_WEIGHTS_FORMAT,
    trainReusableQcspDslBaseWeights,
    loadReusableQcspDslWeights,
    verifyReusableDslWeightsUnchanged,
    buildVerifiedFortranQcspParallelCorpus,
    GoldenFortranDSLBidirectionalTransformer
} from '../../deep_learning/GoldenFortranDSLTransformer.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..', '..');
const REUSABLE_DSL_WEIGHTS_PATH = path.join(REPO_ROOT, 'models', 'qcsp_dsl', 'qcsp_dsl_only_base_weights.json');

const BANG = String.fromCharCode(33);
const NOT = (lit) => `${BANG}${lit}`;

function buildPigeonholeIR(pigeons, holes) {
    const vars = [];
    const constraints = [];
    const vName = (i, j) => `p_${i}_${j}`;

    for (let i = 0; i < pigeons; i++) {
        const row = [];
        for (let j = 0; j < holes; j++) {
            const nm = vName(i, j);
            vars.push({ name: nm, type: 'bool' });
            row.push(nm);
        }
        // Each pigeon must occupy at least one hole
        constraints.push({ kind: 'clause', lits: row });
    }
    // No two pigeons share the same hole
    for (let j = 0; j < holes; j++) {
        const col = [];
        for (let i = 0; i < pigeons; i++) col.push(vName(i, j));
        constraints.push({ kind: 'at_most_one', lits: col });
    }
    return createSolverIR({
        name: `PHP_${pigeons}_${holes}`,
        vars,
        constraints
    });
}

function buildPlanted3SatIR(numVars, numClauses, seed = 1597) {
    const rng = createGoldenPRNG(seed);
    const planted = new Uint8Array(numVars);
    for (let i = 0; i < numVars; i++) planted[i] = rng.nextInt(2);

    const vars = Array.from({ length: numVars }, (_, i) => ({ name: `x${i + 1}`, type: 'bool' }));
    const constraints = [];
    for (let c = 0; c < numClauses; c++) {
        const chosen = new Set();
        while (chosen.size < 3) chosen.add(rng.nextInt(numVars));
        const idxs = [...chosen];
        let satByPlanted = false;
        const lits = idxs.map((vi) => {
            const pos = rng.nextInt(2) === 1;
            if ((pos && planted[vi] === 1) || (!pos && planted[vi] === 0)) satByPlanted = true;
            return pos ? `x${vi + 1}` : NOT(`x${vi + 1}`);
        });
        if (!satByPlanted) {
            const v0 = idxs[0];
            lits[0] = planted[v0] === 1 ? `x${v0 + 1}` : NOT(`x${v0 + 1}`);
        }
        constraints.push({ kind: 'clause', lits });
    }
    return createSolverIR({
        name: `Planted3SAT_${numVars}_${numClauses}_s${seed}`,
        vars,
        constraints
    });
}

async function main() {
    console.log('=== Numerak Fortran 2018 SAT + Bug-Finding + Bidirectional QCSP-DSL Bridge Suite ===');

    const rt = await getOrInitRuntime({ headless: true });
    const device = rt?.device || null;
    const gfortranBin = resolveGfortranCompiler();
    assert.ok(gfortranBin, 'Expected gfortran compiler to be available on local machine');
    console.log(`  Runtime: gfortran=${gfortranBin}, Dawn WebGPU=${Boolean(device)}`);

    try {
        // -------------------------------------------------------------------
        // Suite 1: Pure-Integer Fortran 2018 BandCDCL Audit, Parity & Speed
        // -------------------------------------------------------------------
        console.log('\n[1/7] Pure-Integer Fortran 2018 BandCDCL_Gloat252 Zero-Float Audit & Parity...');
        const audit = auditFortranZeroFloats();
        assert.equal(audit.ok, true, `Expected 0 floats in golden_band_cdcl.f90, got ${JSON.stringify(audit.violations)}`);
        assert.equal(audit.floatOps, 0);
        const binInfo = ensureFortranBandCdclBinary();
        assert.ok(fs.existsSync(binInfo.binaryPath));

        // 1a. Planted 3-SAT parity & Kleene-3 independent verification across 8 seeds
        for (let s = 0; s < 8; s++) {
            const satIr = buildPlanted3SatIR(54, 230, 1597 + s * 37);
            const fRes = await solveGoldenIR(satIr, { backend: 'fortran_cdcl', seed: s + 1 });
            assert.equal(fRes.status, 'SAT');
            assert.equal(fRes.verdict, KLEENE3.CONFIRMED);
            assert.equal(fRes.verification.hardViolations, 0);
            assert.equal(fRes.telemetry.floatOps, 0);
        }

        // 1b. Incremental unit assumptions test
        const assumpIr = createSolverIR({
            name: 'AssumpCheck',
            vars: [
                { name: 'a', type: 'bool' },
                { name: 'b', type: 'bool' },
                { name: 'c', type: 'bool' }
            ],
            constraints: [
                { kind: 'clause', lits: ['a', 'b'] },
                { kind: 'clause', lits: [NOT('a'), 'c'] },
                { kind: 'clause', lits: [NOT('b'), 'c'] }
            ]
        });
        const rForcedUnsat = await solveGoldenIR(assumpIr, {
            backend: 'fortran_cdcl',
            assumptions: [NOT('c')]
        });
        assert.equal(rForcedUnsat.status, 'UNSAT');
        assert.equal(rForcedUnsat.verdict, KLEENE3.REFUTED);

        const rForcedSat = await solveGoldenIR(assumpIr, {
            backend: 'fortran_cdcl',
            assumptions: [NOT('a'), 'c']
        });
        assert.equal(rForcedSat.status, 'SAT');
        assert.equal(rForcedSat.verdict, KLEENE3.CONFIRMED);
        assert.equal(rForcedSat.assignment.a, 0);
        assert.equal(rForcedSat.assignment.b, 1);
        assert.equal(rForcedSat.assignment.c, 1);

        // 1c. Hard combinatorial UNSAT proof benchmark: PHP(7, 6) & PHP(8, 7) (Fortran vs JS BandCDCL)
        const php76 = buildPigeonholeIR(7, 6);
        const fPhp76 = await solveGoldenIR(php76, { backend: 'fortran_cdcl', maxConflicts: 100000, maxWallMs: 5000 });
        const jsPhp76 = await solveGoldenIR(php76, { backend: 'cdcl', maxConflicts: 100000, maxWallMs: 5000 });
        assert.equal(fPhp76.status, 'UNSAT');
        assert.equal(jsPhp76.status, 'UNSAT');
        assert.equal(fPhp76.exactProof, true);

        const php87 = buildPigeonholeIR(8, 7);
        const fPhp87 = await solveGoldenIR(php87, { backend: 'fortran_cdcl', maxConflicts: 200000, maxWallMs: 8000 });
        const jsPhp87 = await solveGoldenIR(php87, { backend: 'cdcl', maxConflicts: 200000, maxWallMs: 8000 });
        assert.equal(fPhp87.status, 'UNSAT');
        assert.equal(jsPhp87.status, 'UNSAT');
        const speedup87 = jsPhp87.telemetry.solverWallMs / Math.max(0.05, fPhp87.telemetry.solverWallMs);
        console.log(
            `  PASS: PHP(8,7) UNSAT proved — Fortran=${fPhp87.telemetry.solverWallMs.toFixed(2)}ms ` +
            `vs JS=${jsPhp87.telemetry.solverWallMs.toFixed(2)}ms (${speedup87.toFixed(2)}x native speedup, 0 floats)`
        );
        assert.ok(fPhp87.telemetry.solverWallMs < jsPhp87.telemetry.solverWallMs, 'Expected compiled Fortran CDCL to be faster than JS CDCL on PHP(8,7)');

        // -------------------------------------------------------------------
        // Suite 2: Unified B_phi (L_7~) & Kleene-3 (K_3) X-Hazard Analysis
        // -------------------------------------------------------------------
        console.log('\n[2/7] Unified B_phi (L_7~) & Kleene-3 (K_3) X-Hazard & X-Optimism Detection...');
        const buggyRtlMuxF90 = `
          subroutine reset_mux_bug(rst_ok, d_in, q_out)
            logical, intent(in) :: rst_ok
            integer, intent(in) :: d_in
            integer, intent(out) :: q_out
            integer :: shadow_reg
            if (rst_ok) then
              q_out = d_in + shadow_reg
            else
              q_out = 0
            end if
          end subroutine reset_mux_bug
        `;
        const hazReport = analyzeFortranASTKleeneHazards(buggyRtlMuxF90, {
            inputStates: { rst_ok: KLEENE3.INCONCLUSIVE }
        });
        assert.deepEqual(hazReport.bphiLattice, FIB_CLOSED_L7);
        assert.equal(hazReport.deMorganVerified, true);
        assert.equal(hazReport.verdict, KLEENE3.INCONCLUSIVE);
        const hazardKinds = new Set(hazReport.hazards.map((h) => h.kind));
        assert.ok(hazardKinds.has('UNINITIALIZED_READ'), 'Expected UNINITIALIZED_READ on shadow_reg');
        assert.ok(hazardKinds.has('X_OPTIMISM_MUX_HAZARD'), 'Expected X_OPTIMISM_MUX_HAZARD under unknown rst_ok');

        const cleanConsensusF90 = `
          subroutine clean_mux(sel, a, q_out)
            logical, intent(in) :: sel
            integer, intent(in) :: a
            integer, intent(out) :: q_out
            if (sel) then
              q_out = a + 1
            else
              q_out = a + 2
            end if
          end subroutine clean_mux
        `;
        const cleanHaz = analyzeFortranASTKleeneHazards(cleanConsensusF90);
        assert.equal(cleanHaz.hazardFree, true);
        assert.equal(cleanHaz.verdict, KLEENE3.CONFIRMED);
        console.log(`  PASS: B_phi/K_3 caught [${[...hazardKinds].join(', ')}] and certified clean routine CONFIRMED`);

        // -------------------------------------------------------------------
        // Suite 3: Combinational Chip RTL / Fortran Miter Bug-Finding
        // -------------------------------------------------------------------
        console.log('\n[3/7] Chip RTL / Fortran Miter Equivalence Bug-Finding + Live gfortran Execution...');
        const refAluF90 = `
          pure function sat_alu_add6(a, b) result(y)
            ${BANG}$QCSP DOMAIN(a, 0, 31)
            ${BANG}$QCSP DOMAIN(b, 0, 31)
            integer, intent(in) :: a, b
            integer :: s, y
            s = a + b
            if (s > 45) then
              y = 45
            else
              y = s
            end if
          end function sat_alu_add6
        `;
        // Subtle off-by-one + wrong saturation constant bug triggering only when a + b == 45
        const buggyAluF90 = `
          pure function sat_alu_add6(a, b) result(y)
            ${BANG}$QCSP DOMAIN(a, 0, 31)
            ${BANG}$QCSP DOMAIN(b, 0, 31)
            integer, intent(in) :: a, b
            integer :: s, y
            s = a + b
            if (s >= 45) then
              if (s == 45) then
                y = 44
              else
                y = 45
              end if
            else
              y = s
            end if
          end function sat_alu_add6
        `;
        const miterBug = await findFortranMiterBug(refAluF90, buggyAluF90, {
            bitWidth: 6,
            backend: 'fortran_cdcl',
            verifyWithGfortran: true
        });
        assert.equal(miterBug.bugFound, true);
        assert.equal(miterBug.verdict, KLEENE3.CONFIRMED);
        assert.equal(miterBug.counterexample.a + miterBug.counterexample.b, 45);
        assert.equal(miterBug.nativeFortranCheck.compiled, true);
        assert.equal(miterBug.nativeFortranCheck.confirmedDivergence, true);
        assert.equal(miterBug.nativeFortranCheck.refVal, 45);
        assert.equal(miterBug.nativeFortranCheck.dutVal, 44);

        // Repaired ALU implementation (algebraically refactored via MIN) -> must prove UNSAT across all 32x32 inputs
        const fixedAluF90 = `
          pure function sat_alu_add6(a, b) result(y)
            ${BANG}$QCSP DOMAIN(a, 0, 31)
            ${BANG}$QCSP DOMAIN(b, 0, 31)
            integer, intent(in) :: a, b
            integer :: y
            y = min(45, a + b)
          end function sat_alu_add6
        `;
        const miterFixed = await findFortranMiterBug(refAluF90, fixedAluF90, {
            bitWidth: 6,
            backend: 'fortran_cdcl'
        });
        assert.equal(miterFixed.equivalent, true);
        assert.equal(miterFixed.bugFound, false);
        assert.equal(miterFixed.status, 'UNSAT');
        assert.equal(miterFixed.verdict, KLEENE3.CONFIRMED);
        console.log(
            `  PASS: Found exact boundary bug (${JSON.stringify(miterBug.counterexample)} -> native gfortran REF=45, DUT=44) ` +
            'and proved repaired MIN-refactored ALU UNSAT equivalent'
        );

        // -------------------------------------------------------------------
        // Suite 4: Multi-Cycle Bounded Model Checking (BMC) & 1-Step Induction
        // -------------------------------------------------------------------
        console.log('\n[4/7] Multi-Cycle Chip Arbiter BMC Counterexample Trace & Inductive Proof...');
        // Stateful dual-channel arbiter: holds mutex for cycles 1..3, but when wait_cnt reaches 3
        // and both req_a and req_b are asserted simultaneously on cycle 4, a priority-override bug grants both
        const buggyArbiterStepF90 = `
          subroutine arbiter_step(req_a, req_b, wait_cnt, grant_a, grant_b)
            ${BANG}$QCSP STATE(wait_cnt, 0, 0, 3)
            ${BANG}$QCSP STATE(grant_a, 0, 0, 1)
            ${BANG}$QCSP STATE(grant_b, 0, 0, 1)
            ${BANG}$QCSP INVARIANT mutex_ok: (grant_a + grant_b) <= 1
            integer, intent(in) :: req_a, req_b
            ${BANG}$QCSP DOMAIN(req_a, 0, 1)
            ${BANG}$QCSP DOMAIN(req_b, 0, 1)
            integer, intent(inout) :: wait_cnt, grant_a, grant_b

            if (req_a == 1 .and. req_b == 1) then
              if (wait_cnt == 3) then
                grant_a = 1
                grant_b = 1
                wait_cnt = 0
              else
                grant_a = 1
                grant_b = 0
                wait_cnt = wait_cnt + 1
              end if
            else if (req_a == 1) then
              grant_a = 1
              grant_b = 0
            else if (req_b == 1) then
              grant_a = 0
              grant_b = 1
            else
              grant_a = 0
              grant_b = 0
            end if
          end subroutine arbiter_step
        `;
        const bmcBug = await runMultiCycleBmcBugFinder(buggyArbiterStepF90, {
            maxCycles: 6,
            bitWidth: 4,
            backend: 'fortran_cdcl'
        });
        assert.equal(bmcBug.bugFound, true);
        assert.equal(bmcBug.violatedCycle, 4, `Expected multi-cycle bug at exact cycle 4, got ${bmcBug.violatedCycle}`);
        assert.equal(bmcBug.verdict, KLEENE3.CONFIRMED);
        assert.equal(bmcBug.trace.length, 4);
        const lastCycle = bmcBug.trace[3];
        assert.equal(lastCycle.stateAfter.grant_a, 1);
        assert.equal(lastCycle.stateAfter.grant_b, 1);

        // Fixed round-robin starvation-free arbiter: flips grant cleanly to channel B when wait_cnt == 3
        const fixedArbiterStepF90 = `
          subroutine arbiter_step(req_a, req_b, wait_cnt, grant_a, grant_b)
            ${BANG}$QCSP STATE(wait_cnt, 0, 0, 3)
            ${BANG}$QCSP STATE(grant_a, 0, 0, 1)
            ${BANG}$QCSP STATE(grant_b, 0, 0, 1)
            ${BANG}$QCSP INVARIANT mutex_ok: (grant_a + grant_b) <= 1
            integer, intent(in) :: req_a, req_b
            ${BANG}$QCSP DOMAIN(req_a, 0, 1)
            ${BANG}$QCSP DOMAIN(req_b, 0, 1)
            integer, intent(inout) :: wait_cnt, grant_a, grant_b

            if (req_a == 1 .and. req_b == 1) then
              if (wait_cnt == 3) then
                grant_a = 0
                grant_b = 1
                wait_cnt = 0
              else
                grant_a = 1
                grant_b = 0
                wait_cnt = min(3, wait_cnt + 1)
              end if
            else if (req_a == 1) then
              grant_a = 1
              grant_b = 0
            else if (req_b == 1) then
              grant_a = 0
              grant_b = 1
            else
              grant_a = 0
              grant_b = 0
            end if
          end subroutine arbiter_step
        `;
        const bmcSafe = await runMultiCycleBmcBugFinder(fixedArbiterStepF90, {
            maxCycles: 6,
            bitWidth: 4,
            backend: 'fortran_cdcl',
            verifyInductiveStep: true
        });
        assert.equal(bmcSafe.bugFound, false);
        assert.equal(bmcSafe.inductiveProof, true);
        assert.equal(bmcSafe.verdict, KLEENE3.CONFIRMED);
        console.log('  PASS: Discovered minimal 4-cycle arbiter double-grant trace and proved repaired arbiter 1-step inductive UNSAT');

        // -------------------------------------------------------------------
        // Suite 5: Electronics / DC Power-Flow Discrete-Dixon Switching Bug Finder
        // -------------------------------------------------------------------
        console.log('\n[5/7] Electronics & Power-Flow Switching Contingency Bug Finder (SAT + Exact G-Adic Dixon)...');
        // 4-bus grid: Bus 0 (slack), Bus 1 (+12 MW gen), Bus 2 (-6 MW load), Bus 3 (-6 MW load)
        const powerBranches = [
            { name: 'L01_main', breakerVar: 'brk_01', from: 0, to: 1, susceptance: 2, thermalLimit: 7 },
            { name: 'L12_corr', breakerVar: 'brk_12', from: 1, to: 2, susceptance: 2, thermalLimit: 7 },
            { name: 'L13_corr', breakerVar: 'brk_13', from: 1, to: 3, susceptance: 2, thermalLimit: 7 },
            { name: 'L23_tie',  breakerVar: 'brk_23', from: 2, to: 3, susceptance: 1, thermalLimit: 5 },
            { name: 'L03_back', breakerVar: 'brk_03', from: 0, to: 3, susceptance: 1, thermalLimit: 7 }
        ];
        // Admissible N-1 contingency rules: at least 4 of 5 lines closed ( enforced via pairwise clauses )
        const nMinus1Clauses = [];
        for (let i = 0; i < powerBranches.length; i++) {
            for (let j = i + 1; j < powerBranches.length; j++) {
                nMinus1Clauses.push({
                    kind: 'clause',
                    lits: [powerBranches[i].breakerVar, powerBranches[j].breakerVar]
                });
            }
        }

        // Buggy relay logic: assumes grid is safe whenever >= 4 breakers are closed and brk_01 is closed
        // (misses N-1 opening of brk_13 which forces all 12 MW through L01_main + L12_corr, overloading L12_corr > 7 MW)
        const buggyRelay = (brkState) => !brkState.brk_01;
        const pfBug = await findPowerFlowSwitchingBug({
            numBuses: 4,
            slackBus: 0,
            injections: { 0: 0, 1: 12, 2: -6, 3: -6 },
            branches: powerBranches,
            breakerRuleClauses: nMinus1Clauses,
            relayTripPredicate: buggyRelay,
            backend: 'fortran_cdcl'
        });
        assert.equal(pfBug.bugFound, true);
        assert.equal(pfBug.failureKind, 'UNTRIPPED_THERMAL_OVERLOAD');
        assert.equal(pfBug.verdict, KLEENE3.CONFIRMED);
        assert.equal(pfBug.floatOps, 0);
        assert.ok(pfBug.overloadedLines.length >= 1);

        // Fixed physics-aware relay: trips whenever exact branch flow exceeds thermalLimit
        const exactRelay = (_brkState, lineFlows, meta) =>
            Boolean(meta.islanded || (lineFlows && lineFlows.some((lf) => lf.overloaded)));
        const pfFixed = await findPowerFlowSwitchingBug({
            numBuses: 4,
            slackBus: 0,
            injections: { 0: 0, 1: 12, 2: -6, 3: -6 },
            branches: powerBranches,
            breakerRuleClauses: nMinus1Clauses,
            relayTripPredicate: exactRelay,
            backend: 'fortran_cdcl'
        });
        assert.equal(pfFixed.bugFound, false);
        assert.equal(pfFixed.verdict, KLEENE3.CONFIRMED);
        console.log(
            `  PASS: Caught untripped N-1 overload on ${pfBug.overloadedLines[0].name} ` +
            `(exact flow=${pfBug.overloadedLines[0].flowFormatted} MW > limit ${pfBug.overloadedLines[0].thermalLimit} MW, 0 floats)`
        );

        // -------------------------------------------------------------------
        // Suite 6: Reusable `dsl_only` Weights + Bidirectional Fortran<->DSL Transformer
        // -------------------------------------------------------------------
        console.log('\n[6/7] Stage-1 Reusable dsl_only Weights + Stage-2 Bidirectional Fortran<->QCSP-DSL WebGPU Bridge...');
        const reusableDslBundle = await trainReusableQcspDslBaseWeights(device, {
            gpuSeqLen: 48,
            dModel: 64,
            numHeads: 4,
            ffnDim: 128,
            numLayers: 2,
            epochs: 6,
            savePath: REUSABLE_DSL_WEIGHTS_PATH
        });
        assert.equal(reusableDslBundle.format, QCSP_DSL_ONLY_WEIGHTS_FORMAT);
        assert.equal(reusableDslBundle.zeroFortranTokens, true);
        assert.equal(reusableDslBundle.trainingTelemetry.syntaxErrorRate, 0, 'Expected 0% A+(G+) syntax error rate on dsl_only generator');
        assert.ok(fs.existsSync(REUSABLE_DSL_WEIGHTS_PATH));

        const origDslSha256 = reusableDslBundle.weightsSha256;
        const reloadedDslBundle = loadReusableQcspDslWeights(REUSABLE_DSL_WEIGHTS_PATH);
        assert.equal(reloadedDslBundle.weightsSha256, origDslSha256);

        // Stage 2: Clone dsl_only into Bidirectional Fortran <-> QCSP DSL Transformer and retrain bidirectionally
        const parallelCorpus = buildVerifiedFortranQcspParallelCorpus();
        const bidirBridge = new GoldenFortranDSLBidirectionalTransformer(device, reloadedDslBundle, {
            gpuSeqLen: 48,
            dModel: 64,
            numHeads: 4,
            ffnDim: 128,
            numLayers: 2
        });

        try {
            const bidirFit = await bidirBridge.fitBidirectional(parallelCorpus, { epochs: 8 });
            assert.equal(bidirFit.trainedPairs, parallelCorpus.length);
            assert.equal(bidirFit.reusableDslIntegrity.valid, true);
            assert.equal(bidirFit.reusableDslIntegrity.actualSha256, origDslSha256);
            if (device) {
                assert.equal(bidirFit.clonedFromDslOnlyGpu, true);
                assert.equal(bidirFit.bidirEncoderTrained, true);
            }

            // Re-verify disk file & frozen bundle remained 100% untouched after bidirectional retraining
            const diskReloadAfter = loadReusableQcspDslWeights(REUSABLE_DSL_WEIGHTS_PATH);
            assert.equal(diskReloadAfter.weightsSha256, origDslSha256);
            assert.equal(verifyReusableDslWeightsUnchanged(reusableDslBundle, origDslSha256).valid, true);

            const bidirCkpt = await bidirBridge.exportBidirectionalCheckpoint({ corpusSize: parallelCorpus.length });
            assert.equal(bidirCkpt.format, FORTRAN_DSL_BIDIR_WEIGHTS_FORMAT);
            assert.equal(bidirCkpt.parentReusableDslSha256, origDslSha256);
            if (device) {
                assert.notEqual(
                    bidirCkpt.bridgeGpuCheckpoint.checksum,
                    reloadedDslBundle.causalAstCheckpoint.gpuCheckpoint.checksum,
                    'Expected Stage-2 bidirectional GPU weights to evolve independently from frozen Stage-1 dsl_only weights'
                );
            }

            // Test Forward (`Fortran AST -> QCSP DSL`) across corpus + live QCSP solver execution
            let fwdConfirmed = 0;
            for (const item of parallelCorpus) {
                const tr = await bidirBridge.translateFortranToQcspDSL(item.fortranSource, {
                    beamWidth: 4,
                    bitWidth: 5,
                    verifyWithMiter: true,
                    backend: 'fortran_cdcl'
                });
                assert.equal(tr.syntaxValid, true, `Expected A+(G+) syntax validity on ${item.name}`);
                if (tr.verdict === KLEENE3.CONFIRMED && tr.miterVerified) {
                    fwdConfirmed++;
                }
            }
            assert.equal(fwdConfirmed, parallelCorpus.length, `Expected 100% miter-confirmed Fortran->DSL translations, got ${fwdConfirmed}/${parallelCorpus.length}`);

            // Run one neurally translated QCSP DSL directly in GoldenProcessRunner (12-axis autotune ON by default)
            const samplePair = parallelCorpus[6]; // f_clamp_sum8: min(8, a + b)
            const translatedSample = await bidirBridge.translateFortranToQcspDSL(samplePair.fortranSource, {
                beamWidth: 4,
                bitWidth: 5
            });
            assert.equal(translatedSample.verdict, KLEENE3.CONFIRMED);
            const exactOpt = solveProcessExactBruteForce(translatedSample.spec);
            const qcspRunner = new GoldenProcessRunner(translatedSample.spec, { device, seed: 1597 });
            try {
                if (device) await qcspRunner.initGPU(device);
                const runReport = await qcspRunner.runGPU({ batchSize: 4, totalStepsOverride: 16 });
                assert.equal(runReport.bestConfirmed.primaryScore, exactOpt.bestConfirmedScore);
                assert.equal(Boolean(qcspRunner.hypervisor.metaTuner), true);
            } finally {
                qcspRunner.destroy();
            }

            // Test Reverse (`QCSP DSL -> Fortran AST -> live gfortran binary execution`)
            let revConfirmed = 0;
            for (const item of parallelCorpus.slice(0, 6)) {
                const rev = await bidirBridge.translateQcspDSLToFortran(item.spec, {
                    routineName: `${item.name}_from_dsl`,
                    beamWidth: 4,
                    bitWidth: 5,
                    verifyWithMiter: true,
                    backend: 'fortran_cdcl'
                });
                assert.equal(rev.syntaxValid, true);
                if (rev.verdict === KLEENE3.CONFIRMED && rev.miterVerified) revConfirmed++;
            }
            assert.equal(revConfirmed, 6, `Expected 6/6 miter-confirmed QCSP-DSL->Fortran translations, got ${revConfirmed}/6`);

            // Compile & execute a reverse-translated Fortran routine natively via gfortran
            const revClamp = await bidirBridge.translateQcspDSLToFortran(samplePair.spec, {
                routineName: 'neural_clamp8_fn'
            });
            const revDriver = [
                'module rev_mod',
                '  use, intrinsic :: iso_fortran_env, only: int32',
                '  implicit none',
                'contains',
                revClamp.fortranSource.trim(),
                'end module rev_mod',
                'program test_rev',
                '  use, intrinsic :: iso_fortran_env, only: int32',
                '  use rev_mod',
                '  implicit none',
                '  write(*, "(I0,1X,I0)") neural_clamp8_fn(3_int32, 4_int32), neural_clamp8_fn(6_int32, 7_int32)',
                'end program test_rev',
                ''
            ].join('\n');
            const nativeRevRun = compileAndRunFortranDriver(revDriver);
            assert.equal(nativeRevRun.compiled, true);
            assert.equal(nativeRevRun.stdout, '7 8');

            console.log(
                `  PASS: Reusable dsl_only SHA-256 (${origDslSha256.slice(0, 12)}...) preserved bit-identically; ` +
                `Forward Fortran->DSL=${fwdConfirmed}/${parallelCorpus.length} CONFIRMED, ` +
                `Reverse DSL->Fortran=${revConfirmed}/6 CONFIRMED + native gfortran output='${nativeRevRun.stdout}'`
            );
        } finally {
            bidirBridge.destroy();
        }

        // -------------------------------------------------------------------
        // Suite 7: SHA-256 Lingo Provenance Seal (`sealResultToLingo`)
        // -------------------------------------------------------------------
        console.log('\n[7/7] Cryptographic Lingo Provenance Seal on Fortran SAT Equivalence Proof...');
        const sealed = sealResultToLingo(miterFixed.ir, miterFixed.solverResult, {
            author: 'Numerak/GoldenFortranASTBridge',
            version: '3.1.0',
            bookRef: 'book_of_numerak_golden_satisfiability'
        });
        const sealVerify = verifyLingoSeal(sealed.lingoText);
        assert.equal(sealVerify.valid, true);
        assert.equal(sealed.payload.backend, 'fortran_cdcl');
        assert.equal(sealed.payload.status, 'UNSAT');

        const tampered = sealed.lingoText.replace('status: "UNSAT"', 'status: "SAT"');
        assert.equal(verifyLingoSeal(tampered).valid, false);
        console.log(`  PASS: Lingo SHA-256 certificate sealed & verified (${sealed.sha256.slice(0, 16)}...)`);

        console.log('\nALL 7 FORTRAN SAT + BUG-FINDING + BIDIRECTIONAL QCSP-DSL SUITES PASSED');
    } finally {
        closeSharedFortranBandCdclDaemon();
    }
}

main().catch((err) => {
    closeSharedFortranBandCdclDaemon();
    console.error(err);
    process.exit(1);
});
