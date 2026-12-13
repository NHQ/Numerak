#!/usr/bin/env node
/**
 * Numerak Python 3 AST <-> QCSP DSL Drop-In Bridge, WebGPU Transformer, &
 * Reverse-Execution / Relational Synthesis Verification Suite.
 *
 * Tests capabilities that standard Python 3 cannot perform natively:
 *   1. Running a multi-round Python 3 ARX / Feistel cryptographic bit-mixer in REVERSE
 *      to recover unknown 16-bit secret keys from an output digest alone, verified by
 *      executing the unmodified Python 3 source in the real system `python3` interpreter.
 *   2. Running a many-to-one stateful Python 3 Collatz-like loop (`for step in range(5):`)
 *      BACKWARD to enumerate ALL distinct initial seeds landing on a target final state,
 *      AND proving `UNSAT` (`KLEENE3.REFUTED`) on an unreachable Garden-of-Eden output.
 *   3. Bidirectional Relational ("Prolog-mode") Python 3 execution with partial input +
 *      partial tuple-output pins and Python `assert` constraints.
 *   4. Running a Python 3 function in reverse directly on Dawn WebGPU via `compilePythonASTToQcspDSL`
 *      (`reverseTarget`) + `GoldenProcessRunner` (12-axis self-tuned QCSP).
 *   5. Pure-JS vs CPython stdlib `ast` module parity + `B_phi` (`L_7~`) / Kleene-3
 *      `UnboundLocalError` & X-optimism hazard analysis.
 *   6. Bit-exact Python 3 SAT Miter bug-finding + Stage-2 Bidirectional `Python 3 <-> QCSP DSL`
 *      WebGPU Transformer reusing frozen Stage-1 `dsl_only` weights without mutation.
 *
 * Usage:
 *   node tests/webgpu/golden_python_ast_reverse_and_dsl_bridge_test.js
 */

import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getOrInitRuntime } from '../../runtime_init.js';
import { KLEENE3 } from '../../deep_learning/GoldenCapabilities.js';
import { FIB_CLOSED_L7 } from '../../deep_learning/GoldenBooleanLogic.js';
import { GoldenProcessRunner } from '../../deep_learning/GoldenProcessSpec.js';
import {
    sealResultToLingo,
    verifyLingoSeal
} from '../../deep_learning/GoldenSolverIR.js';
import {
    closeSharedFortranBandCdclDaemon
} from '../../engine/fortran/GoldenFortranSatBackend.js';
import {
    loadReusableQcspDslWeights,
    verifyReusableDslWeightsUnchanged
} from '../../deep_learning/GoldenFortranDSLTransformer.js';
import {
    resolvePython3Interpreter,
    runNativePython3Function,
    parsePythonToAST,
    parsePythonViaCPythonAST,
    printPythonFromAST,
    evaluatePythonAST,
    analyzePythonASTKleeneHazards,
    compilePythonASTToQcspDSL,
    decompileQcspDSLToPythonAST,
    runPythonInReverse,
    solvePythonRelational,
    findPythonMiterBug
} from '../../deep_learning/GoldenPythonASTBridge.js';
import {
    PYTHON_DSL_BIDIR_WEIGHTS_FORMAT,
    buildVerifiedPythonQcspParallelCorpus,
    GoldenPythonDSLBidirectionalTransformer
} from '../../deep_learning/GoldenPythonDSLTransformer.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..', '..');
const REUSABLE_DSL_WEIGHTS_PATH = path.join(REPO_ROOT, 'models', 'qcsp_dsl', 'qcsp_dsl_only_base_weights.json');

async function main() {
    console.log('=== Numerak Python 3 AST <-> QCSP DSL Drop-In & Reverse-Execution Suite ===');

    const rt = await getOrInitRuntime({ headless: true });
    const device = rt?.device || null;
    const pyBin = resolvePython3Interpreter();
    assert.ok(pyBin, 'Expected python3 interpreter to be available on local machine');
    console.log(`  Runtime: python3=${pyBin}, Dawn WebGPU=${Boolean(device)}`);

    try {
        // -------------------------------------------------------------------
        // Suite 1: Pure-JS vs CPython `ast` Module Parity + B_phi / Kleene-3 Hazards
        // -------------------------------------------------------------------
        console.log('\n[1/7] Pure-JS Python 3 Parser vs CPython stdlib `ast` Parity & Kleene-3 UnboundLocal Detection...');
        const samplePy = `
def golden_mix_step(a: int, b: int) -> int:
    # $QCSP DOMAIN(a, 0, 15)
    # $QCSP DOMAIN(b, 0, 15)
    x, y = a, b
    for r in range(3):
        if (x ^ y) % 2 == 0:
            x = (x + y + r) & 15
        else:
            y = (y ^ (x << 1)) & 15
    return (x << 4) | y
`;
        const jsAst = parsePythonToAST(samplePy);
        const cpyAst = parsePythonViaCPythonAST(samplePy);
        const reprintedPy = printPythonFromAST(jsAst);

        for (const [a, b] of [[0, 0], [3, 11], [9, 6], [15, 14]]) {
            const evJs = evaluatePythonAST(jsAst, { a, b });
            const evCpy = evaluatePythonAST(cpyAst, { a, b });
            const evRealPy = runNativePython3Function(samplePy, { a, b });
            const evReprintedPy = runNativePython3Function(reprintedPy, { a, b });
            assert.equal(evRealPy.ok, true);
            assert.equal(evJs.result, evRealPy.returnValue);
            assert.equal(evCpy.result, evRealPy.returnValue);
            assert.equal(evReprintedPy.returnValue, evRealPy.returnValue);
        }

        // Python-specific `UnboundLocalError` + X-optimism branch hazard check
        const buggyUnboundPy = `
def unbound_branch_bug(flag: bool, x: int) -> int:
    if flag:
        acc = x + 5
    return acc + 1
`;
        const haz = analyzePythonASTKleeneHazards(buggyUnboundPy, {
            inputStates: { flag: KLEENE3.INCONCLUSIVE }
        });
        assert.deepEqual(haz.bphiLattice, FIB_CLOSED_L7);
        assert.equal(haz.deMorganVerified, true);
        assert.equal(haz.verdict, KLEENE3.INCONCLUSIVE);
        const hazKinds = new Set(haz.hazards.map((h) => h.kind));
        assert.ok(hazKinds.has('PARTIAL_BRANCH_BINDING'), 'Expected PARTIAL_BRANCH_BINDING on acc');
        assert.ok(hazKinds.has('UNBOUND_LOCAL_READ'), 'Expected UNBOUND_LOCAL_READ on acc');

        // Confirm real python3 actually throws UnboundLocalError when flag=False!
        const realCrash = runNativePython3Function(buggyUnboundPy, { flag: false, x: 7 });
        assert.equal(realCrash.ok, false);
        assert.ok(realCrash.error.includes('UnboundLocalError'), `Expected UnboundLocalError from python3, got ${realCrash.error}`);
        console.log(`  PASS: Pure-JS & CPython stdlib ast 100% aligned; B_phi/K_3 statically caught real python3 ${realCrash.error}`);

        // -------------------------------------------------------------------
        // Suite 2: Running a Multi-Round Python 3 ARX / Feistel Hash-Mixer IN REVERSE
        // -------------------------------------------------------------------
        console.log('\n[2/7] Reverse Execution 1 — Inverting a 4-Round Python 3 ARX / Feistel Bit-Mixer (0 Floats)...');
        const arxHashPy = `
def arx_feistel_digest16(k0: int, k1: int) -> int:
    # $QCSP BV(k0, 8)
    # $QCSP BV(k1, 8)
    left = k0 & 255
    right = k1 & 255
    consts = [157, 89, 233, 55]
    for r in range(4):
        mix = ((right * 5) + consts[r]) & 255
        rot = ((right << 3) | (right >> 5)) & 255
        f_val = (mix ^ rot) & 255
        left, right = right, (left ^ f_val) & 255
    return ((left << 8) | right) & 65535
`;
        // Run actual python3 forward on a hidden key pair (k0=173, k1=91) to obtain ONLY the 16-bit digest
        const forwardTruth = runNativePython3Function(arxHashPy, { k0: 173, k1: 91 });
        assert.equal(forwardTruth.ok, true);
        const targetDigest = forwardTruth.returnValue;

        // Now run the unmodified Python 3 function IN REVERSE given ONLY `targetDigest`!
        const revArx = await runPythonInReverse(arxHashPy, {
            targetReturn: targetDigest,
            bitWidth: 16,
            backend: 'fortran_cdcl',
            verifyWithNativePython: true
        });
        assert.equal(revArx.status, 'SAT');
        assert.equal(revArx.verdict, KLEENE3.CONFIRMED);
        assert.equal(revArx.floatOps, 0);
        assert.equal(revArx.nativePythonCheck.ok, true);
        assert.equal(revArx.nativePythonCheck.matchesTarget, true);
        assert.equal(revArx.nativePythonCheck.returnValue, targetDigest);
        assert.deepEqual(revArx.synthesizedInputs, { k0: 173, k1: 91 });
        console.log(
            `  PASS: Inverted 4-round Python 3 ARX-Feistel digest 0x${targetDigest.toString(16).padStart(4, '0')} ` +
            `backward -> recovered exact secret inputs ${JSON.stringify(revArx.synthesizedInputs)} in ${revArx.totalSolverWallMs.toFixed(2)}ms (verified in live python3)`
        );

        // -------------------------------------------------------------------
        // Suite 3: Stateful Many-to-One Loop Reversal (Multiple Preimages + Garden-of-Eden UNSAT)
        // -------------------------------------------------------------------
        console.log('\n[3/7] Reverse Execution 2 — Many-to-One Python 3 Collatz-like Loop Preimage Enumeration & UNSAT Proof...');
        const collatzStepPy = `
def bounded_collatz5(seed: int) -> int:
    # $QCSP DOMAIN(seed, 1, 63)
    x = seed
    for _ in range(5):
        if x % 2 == 0:
            x = x // 2
        else:
            x = 3 * x + 1
    return x
`;
        // Ask Python-in-reverse for ALL seeds in [1..63] that land on x == 16 after 5 Collatz steps!
        const revCollatz = await runPythonInReverse(collatzStepPy, {
            targetReturn: 16,
            bitWidth: 12,
            maxSolutions: 10,
            backend: 'fortran_cdcl',
            verifyWithNativePython: true
        });
        assert.equal(revCollatz.status, 'SAT');
        assert.equal(revCollatz.verdict, KLEENE3.CONFIRMED);
        assert.ok(revCollatz.solutionCount >= 2, `Expected multiple distinct preimages for Collatz target 16, got ${revCollatz.solutionCount}`);

        // Brute-force ground-truth in real python3 across 1..63 to prove our reverse solver found EVERY single preimage!
        const bruteSeeds = [];
        for (let s = 1; s <= 63; s++) {
            const r = runNativePython3Function(collatzStepPy, { seed: s });
            if (r.returnValue === 16) bruteSeeds.push(s);
        }
        const solverSeeds = revCollatz.solutions.map((sol) => sol.inputs.seed).sort((a, b) => a - b);
        assert.deepEqual(solverSeeds, bruteSeeds, `Expected exact complete preimage set ${JSON.stringify(bruteSeeds)}, got ${JSON.stringify(solverSeeds)}`);

        // Garden-of-Eden unreachable state: `3` can NEVER be reached after 5 steps from any seed in [1..63]
        // (verify in python3 first that 3 has 0 preimages, or pick exact unreachable target 0!)
        // Wait: x >= 1 always under `x // 2` and `3*x + 1` starting from seed >= 1, and `x == 3` mod 3 check:
        // After an odd step `3*x + 1` is 1 mod 3; `3` is divisible by 3 so `3` can ONLY come from `6 -> 12 -> 24 -> 48 -> 96` (96 > 63)!
        const revUnreachable = await runPythonInReverse(collatzStepPy, {
            targetReturn: 3,
            bitWidth: 12,
            backend: 'fortran_cdcl'
        });
        assert.equal(revUnreachable.status, 'UNSAT');
        assert.equal(revUnreachable.verdict, KLEENE3.REFUTED);
        assert.equal(revUnreachable.exactProof, true);
        console.log(
            `  PASS: Enumerated complete many-to-one Collatz preimage set ${JSON.stringify(solverSeeds)} -> 16 ` +
            'and proved unreachable Garden-of-Eden state y=3 UNSAT (KLEENE3.REFUTED)'
        );

        // -------------------------------------------------------------------
        // Suite 4: Relational ("Prolog-mode") Python 3 with Partial I/O & `assert`
        // -------------------------------------------------------------------
        console.log('\n[4/7] Reverse Execution 3 — Bidirectional Relational Python 3 (Partial Tuple I/O + `assert` Synthesis)...');
        const relationalLedgerPy = `
def affine_checksum_pair(x: int, y: int, z: int) -> tuple:
    # $QCSP DOMAIN(x, 1, 30)
    # $QCSP DOMAIN(y, 1, 30)
    # $QCSP DOMAIN(z, 1, 30)
    assert x < y < z
    total = x + y + z
    tag = (x * 3) ^ (y * 5) ^ (z * 7)
    return total, tag
`;
        // Pin ONLY `x = 4` on the input side, and pin `total = 39`, `tag = 122` on the tuple output side
        // (for x=4, y=13, z=22: total = 39, tag = (12) ^ (65) ^ (154) = 77 ^ 154 = 215)
        const checkTruth = runNativePython3Function(relationalLedgerPy, { x: 4, y: 13, z: 22 });
        assert.equal(checkTruth.ok, true);
        const [targetTotal, targetTag] = checkTruth.returnValue;

        const relSolved = await solvePythonRelational(relationalLedgerPy, {
            pinnedInputs: { x: 4 },
            pinnedOutputs: [targetTotal, targetTag],
            bitWidth: 10,
            backend: 'fortran_cdcl',
            verifyWithNativePython: true
        });
        assert.equal(relSolved.status, 'SAT');
        assert.equal(relSolved.verdict, KLEENE3.CONFIRMED);
        assert.equal(relSolved.synthesizedInputs.x, 4);
        assert.ok(
            relSolved.synthesizedInputs.x < relSolved.synthesizedInputs.y &&
            relSolved.synthesizedInputs.y < relSolved.synthesizedInputs.z,
            'Expected Python chained assert `x < y < z` to hold on synthesized inputs'
        );
        assert.equal(relSolved.nativePythonCheck.ok, true);
        assert.deepEqual(relSolved.nativePythonCheck.returnValue, [targetTotal, targetTag]);
        console.log(
            `  PASS: Solved bidirectional Python tuple relation f(x=4, ?, ?) == (${targetTotal}, ${targetTag}) ` +
            `with chained assert x < y < z -> ${JSON.stringify(relSolved.synthesizedInputs)}`
        );

        // -------------------------------------------------------------------
        // Suite 5: Python 3 AST <-> QCSP DSL Roundtrip + Live Dawn WebGPU Reverse Search
        // -------------------------------------------------------------------
        console.log('\n[5/7] Python 3 AST <-> QCSP DSL Compilation & Live Dawn WebGPU QCSP Reverse Search...');
        const qcspInversePy = `
def golden_polynomial_lock(a: int, b: int, c: int) -> int:
    # $QCSP DOMAIN(a, 0, 7)
    # $QCSP DOMAIN(b, 0, 7)
    # $QCSP DOMAIN(c, 0, 7)
    assert a != b
    score = (a * 13) + (b * 8) ^ (c * 5)
    return score
`;
        // Target output from secret combination (a=5, b=3, c=6)
        const lockTruth = runNativePython3Function(qcspInversePy, { a: 5, b: 3, c: 6 });
        assert.equal(lockTruth.ok, true);

        const revDsl = compilePythonASTToQcspDSL(qcspInversePy, {
            processName: 'ReversePythonLockGPU',
            reverseTarget: lockTruth.returnValue
        });
        const runner = new GoldenProcessRunner(revDsl.spec, { device, seed: 1597 });
        try {
            if (device) await runner.initGPU(device);
            const gpuReport = await runner.runGPU({ batchSize: 16, totalStepsOverride: 48 });
            assert.ok(gpuReport.bestConfirmed, 'Expected WebGPU QCSP runner to find a CONFIRMED reverse preimage');
            assert.equal(gpuReport.bestConfirmed.primaryScore, 1000);
            const coords = gpuReport.bestConfirmed.config;
            const verifyGpuPreimage = runNativePython3Function(qcspInversePy, coords);
            assert.equal(verifyGpuPreimage.ok, true);
            assert.equal(verifyGpuPreimage.returnValue, lockTruth.returnValue);

            // Decompile QCSP DSL back into Python 3 and execute in real python3!
            const forwardDsl = compilePythonASTToQcspDSL(qcspInversePy, { processName: 'ForwardLockDsl' });
            const decompPy = decompileQcspDSLToPythonAST(forwardDsl.dslText, { functionName: 'decompiled_lock_py' });
            const decompCheck = runNativePython3Function(decompPy.pythonSource, { a: 5, b: 3, c: 6 });
            assert.equal(decompCheck.ok, true);
            assert.equal(decompCheck.returnValue, lockTruth.returnValue);

            console.log(
                `  PASS: Dawn WebGPU QCSP inverted Python lock y=${lockTruth.returnValue} -> ${JSON.stringify(coords)} ` +
                'and QCSP-DSL -> Python 3 decompilation matched live python3 bit-identically'
            );
        } finally {
            runner.destroy();
        }

        // -------------------------------------------------------------------
        // Suite 6: Python 3 SAT Miter Equivalence Bug-Finding + Live `python3` Confirmation
        // -------------------------------------------------------------------
        console.log('\n[6/7] Python 3 SAT Miter Equivalence Bug-Finding + Live python3 Divergence Check...');
        const specClampPy = `
def saturating_linear_mac(x: int, w: int, bias: int) -> int:
    # $QCSP DOMAIN(x, 0, 15)
    # $QCSP DOMAIN(w, 0, 15)
    # $QCSP DOMAIN(bias, 0, 15)
    acc = x * w + bias
    if acc > 180:
        return 180
    return acc
`;
        // Subtle bug when acc == 180 exactly
        const buggyClampPy = `
def saturating_linear_mac(x: int, w: int, bias: int) -> int:
    # $QCSP DOMAIN(x, 0, 15)
    # $QCSP DOMAIN(w, 0, 15)
    # $QCSP DOMAIN(bias, 0, 15)
    acc = x * w + bias
    if acc >= 180:
        return 179 if acc == 180 else 180
    return acc
`;
        const pyMiterBug = await findPythonMiterBug(specClampPy, buggyClampPy, {
            bitWidth: 10,
            backend: 'fortran_cdcl',
            verifyWithNativePython: true
        });
        assert.equal(pyMiterBug.bugFound, true);
        assert.equal(pyMiterBug.verdict, KLEENE3.CONFIRMED);
        assert.equal(pyMiterBug.nativePythonCheck.confirmedDivergence, true);
        assert.equal(pyMiterBug.nativePythonCheck.specReturn, 180);
        assert.equal(pyMiterBug.nativePythonCheck.implReturn, 179);

        const fixedClampPy = `
def saturating_linear_mac(x: int, w: int, bias: int) -> int:
    # $QCSP DOMAIN(x, 0, 15)
    # $QCSP DOMAIN(w, 0, 15)
    # $QCSP DOMAIN(bias, 0, 15)
    return min(180, x * w + bias)
`;
        const pyMiterEq = await findPythonMiterBug(specClampPy, fixedClampPy, {
            bitWidth: 10,
            backend: 'fortran_cdcl'
        });
        assert.equal(pyMiterEq.equivalent, true);
        assert.equal(pyMiterEq.status, 'UNSAT');
        assert.equal(pyMiterEq.verdict, KLEENE3.CONFIRMED);
        console.log(
            `  PASS: Caught Python corner-case bug ${JSON.stringify(pyMiterBug.counterexample)} ` +
            '(python3 spec=180 vs buggy=179) and proved min()-refactored Python function UNSAT equivalent'
        );

        // -------------------------------------------------------------------
        // Suite 7: Stage-2 Bidirectional `Python 3 <-> QCSP DSL` WebGPU Transformer + Lingo Seal
        // -------------------------------------------------------------------
        console.log('\n[7/7] Stage-2 Bidirectional Python 3 <-> QCSP DSL WebGPU Transformer (Shared Frozen dsl_only Weights)...');
        const reusableDslBundle = loadReusableQcspDslWeights(REUSABLE_DSL_WEIGHTS_PATH);
        const origDslSha256 = reusableDslBundle.weightsSha256;

        const pyCorpus = buildVerifiedPythonQcspParallelCorpus();
        const pyBidirBridge = new GoldenPythonDSLBidirectionalTransformer(device, reusableDslBundle, {
            gpuSeqLen: 48,
            dModel: 64,
            numHeads: 4,
            ffnDim: 128,
            numLayers: 2
        });

        try {
            const fitReport = await pyBidirBridge.fitBidirectional(pyCorpus, { epochs: 8 });
            assert.equal(fitReport.trainedPairs, pyCorpus.length);
            assert.equal(fitReport.reusableDslIntegrity.valid, true);
            assert.equal(fitReport.reusableDslIntegrity.actualSha256, origDslSha256);
            if (device) {
                assert.equal(fitReport.clonedFromDslOnlyGpu, true);
                assert.equal(fitReport.bidirEncoderTrained, true);
            }

            // Confirm shared Stage-1 `dsl_only` weights on disk & in memory were never mutated
            const reloadedAfter = loadReusableQcspDslWeights(REUSABLE_DSL_WEIGHTS_PATH);
            assert.equal(reloadedAfter.weightsSha256, origDslSha256);
            assert.equal(verifyReusableDslWeightsUnchanged(reusableDslBundle, origDslSha256).valid, true);

            const ckpt = await pyBidirBridge.exportBidirectionalCheckpoint({ corpusSize: pyCorpus.length });
            assert.equal(ckpt.format, PYTHON_DSL_BIDIR_WEIGHTS_FORMAT);
            assert.equal(ckpt.parentReusableDslSha256, origDslSha256);

            let fwdConfirmed = 0;
            for (const item of pyCorpus) {
                const tr = await pyBidirBridge.translatePythonToQcspDSL(item.pythonSource, {
                    beamWidth: 4,
                    bitWidth: 5,
                    verifyWithMiter: true,
                    backend: 'fortran_cdcl'
                });
                assert.equal(tr.syntaxValid, true, `Expected A+(G+) syntax validity on ${item.name}`);
                if (tr.verdict === KLEENE3.CONFIRMED && tr.miterVerified) fwdConfirmed++;
            }
            assert.equal(fwdConfirmed, pyCorpus.length);

            let revConfirmed = 0;
            for (const item of pyCorpus.slice(0, 6)) {
                const rev = await pyBidirBridge.translateQcspDSLToPython(item.spec, {
                    functionName: `${item.name}_from_dsl`,
                    beamWidth: 4,
                    bitWidth: 5,
                    verifyWithMiter: true,
                    backend: 'fortran_cdcl'
                });
                assert.equal(rev.syntaxValid, true);
                if (rev.verdict === KLEENE3.CONFIRMED && rev.miterVerified) revConfirmed++;
            }
            assert.equal(revConfirmed, 6);

            // Execute a neurally reverse-translated QCSP-DSL -> Python 3 function in real python3!
            const revClampPy = await pyBidirBridge.translateQcspDSLToPython(pyCorpus[6].spec, {
                functionName: 'neural_clamp8_py'
            });
            const p1 = runNativePython3Function(revClampPy.pythonSource, { a: 3, b: 4 });
            const p2 = runNativePython3Function(revClampPy.pythonSource, { a: 6, b: 7 });
            assert.equal(p1.returnValue, 7);
            assert.equal(p2.returnValue, 8);

            // Seal Lingo provenance certificate on the Garden-of-Eden Collatz UNSAT reverse proof
            const sealed = sealResultToLingo(revUnreachable.ir, revUnreachable.solverResult, {
                author: 'Numerak/GoldenPythonASTBridge',
                version: '3.1.0',
                bookRef: 'book_of_numerak_golden_satisfiability'
            });
            assert.equal(verifyLingoSeal(sealed.lingoText).valid, true);

            console.log(
                `  PASS: Shared dsl_only SHA-256 (${origDslSha256.slice(0, 12)}...) untouched; ` +
                `Forward Python->DSL=${fwdConfirmed}/${pyCorpus.length} CONFIRMED, ` +
                `Reverse DSL->Python=${revConfirmed}/6 CONFIRMED + live python3=[${p1.returnValue}, ${p2.returnValue}]; ` +
                `Lingo seal=${sealed.sha256.slice(0, 12)}...`
            );
        } finally {
            pyBidirBridge.destroy();
        }

        console.log('\nALL 7 PYTHON 3 AST <-> QCSP DSL + REVERSE-EXECUTION SUITES PASSED');
    } finally {
        closeSharedFortranBandCdclDaemon();
    }
}

main().catch((err) => {
    closeSharedFortranBandCdclDaemon();
    console.error(err);
    process.exit(1);
});
