#!/usr/bin/env node
/**
 * Numerak Rust 2021 AST <-> QCSP DSL Drop-In Bridge, WebGPU Transformer,
 * Reverse-Execution, & Panic/Overflow Synthesizer Verification Suite.
 *
 * Tests capabilities that compiled forward-only Rust (`rustc`) cannot perform natively:
 *   1. Running a 4-round idiomatic Rust SipHash/ChaCha-style ARX cipher block
 *      (`u8::wrapping_add`, `wrapping_mul`, `rotate_left`, fixed `[u8; 4]` round constants,
 *      tuple swaps, `as u16` bit-packing) IN REVERSE from a 16-bit output digest alone,
 *      then compiling and running the unmodified Rust function with real `rustc` (`--edition=2021`)
 *      to verify `arx_sip_digest16(k0, k1) == digest`!
 *   2. Running a stateful Rust `match` + `for _ in 0..5` state-machine / Collatz-like
 *      transition function BACKWARD to enumerate ALL valid preimages AND prove `UNSAT`
 *      (`KLEENE3.REFUTED`) on an unreachable Garden-of-Eden state.
 *   3. Symbolic Rust Debug-Mode Arithmetic Overflow & `assert!` Panic Synthesis
 *      (`findRustPanicOrOverflowInput`): finds exact `u8` inputs that trigger a hidden
 *      Rust arithmetic overflow panic (`attempt to add with overflow`), confirmed by
 *      compiling & executing a live `rustc -C overflow-checks=yes` binary (which panics
 *      with exit code != 0!), AND proves the `wrapping_add`/`saturating_add` fix 100%
 *      panic-free (`UNSAT`) across all $2^{16}$ inputs!
 *   4. Bidirectional Relational ("Prolog-mode") Rust execution over `(u16, u16)` tuple
 *      returns with `assert!` ordering constraints + Dawn WebGPU QCSP reverse search.
 *   5. `B_phi` (`L_7~`) + Kleene-3 (`K_3`) static Rust `E0381` (uninitialized binding)
 *      & `E0384` (immutable binding mutation without `mut`) hazard detection.
 *   6. Bit-exact Rust SAT Miter bug-finding + Stage-2 Bidirectional `Rust 2021 <-> QCSP DSL`
 *      WebGPU Transformer reusing frozen Stage-1 `dsl_only` weights without mutation.
 *
 * Usage:
 *   node tests/webgpu/golden_rust_ast_reverse_and_dsl_bridge_test.js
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
    resolveRustcCompiler,
    runNativeRustFunction,
    parseRustToAST,
    printRustFromAST,
    evaluateRustAST,
    analyzeRustASTKleeneHazards,
    compileRustASTToQcspDSL,
    decompileQcspDSLToRustAST,
    runRustInReverse,
    solveRustRelational,
    findRustPanicOrOverflowInput,
    findRustMiterBug
} from '../../deep_learning/GoldenRustASTBridge.js';
import {
    RUST_DSL_BIDIR_WEIGHTS_FORMAT,
    buildVerifiedRustQcspParallelCorpus,
    GoldenRustDSLBidirectionalTransformer
} from '../../deep_learning/GoldenRustDSLTransformer.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..', '..');
const REUSABLE_DSL_WEIGHTS_PATH = path.join(REPO_ROOT, 'models', 'qcsp_dsl', 'qcsp_dsl_only_base_weights.json');

async function main() {
    console.log('=== Numerak Rust 2021 AST <-> QCSP DSL Drop-In, Reverse-Execution & Panic-Synthesis Suite ===');

    const rt = await getOrInitRuntime({ headless: true });
    const device = rt?.device || null;
    const rustcBin = resolveRustcCompiler();
    assert.ok(rustcBin, 'Expected rustc compiler to be available on local machine');
    console.log(`  Runtime: rustc=${rustcBin}, Dawn WebGPU=${Boolean(device)}`);

    try {
        // -------------------------------------------------------------------
        // Suite 1: Rust 2021 AST Parser, Pretty-Printer Roundtrip vs Native `rustc`,
        //          and B_phi / Kleene-3 `E0381` / `E0384` Static Hazard Analyzer
        // -------------------------------------------------------------------
        console.log('\n[1/7] Rust 2021 AST Parser, Pretty-Printer vs Native `rustc` & Kleene-3 E0381/E0384 Analyzer...');
        const sampleRust = `
pub fn golden_match_step(a: u16, b: u16) -> u16 {
    let mut x: u16 = a;
    let mut y: u16 = b;
    for r in 0..3 {
        let tag: u16 = (x ^ y) & 3;
        let delta: u16 = match tag {
            0 => x.wrapping_add(3),
            1 | 2 => y.rotate_left(1),
            _ => (x ^ y).wrapping_add(r as u16),
        };
        x = x.wrapping_add(delta) & 255;
        y = (y ^ x) & 255;
    }
    (x << 8) | y
}
`;
        const rsAst = parseRustToAST(sampleRust);
        const reprintedRust = printRustFromAST(rsAst);

        for (const [a, b] of [[0, 0], [17, 42], [199, 73], [255, 128]]) {
            const evJs = evaluateRustAST(rsAst, { a, b });
            const evRustc = runNativeRustFunction(sampleRust, { a, b });
            const evReprinted = runNativeRustFunction(reprintedRust, { a, b });
            assert.equal(evRustc.ok, true, `rustc failed: ${evRustc.stderr}`);
            assert.equal(evReprinted.ok, true, `reprinted rustc failed: ${evReprinted.stderr}`);
            assert.equal(evJs.result, evRustc.returnValue);
            assert.equal(evReprinted.returnValue, evRustc.returnValue);
        }

        // Invalid Rust program with BOTH partial branch initialization (`E0381`) and immutable mutation (`E0384`)
        const invalidBorrowInitRust = `
pub fn broken_rust_bindings(cond: bool, x: i32) -> i32 {
    let imm: i32 = x + 1;
    imm = imm + 2;
    let uninit_branch: i32;
    if cond {
        uninit_branch = 10;
    }
    imm + uninit_branch
}
`;
        const haz = analyzeRustASTKleeneHazards(invalidBorrowInitRust, {
            inputStates: { cond: KLEENE3.INCONCLUSIVE }
        });
        assert.deepEqual(haz.bphiLattice, FIB_CLOSED_L7);
        assert.equal(haz.deMorganVerified, true);
        assert.equal(haz.verdict, KLEENE3.REFUTED);
        const hazKinds = new Set(haz.hazards.map((h) => h.kind));
        assert.ok(hazKinds.has('IMMUTABLE_BINDING_MUTATION'), 'Expected IMMUTABLE_BINDING_MUTATION (E0384)');
        assert.ok(hazKinds.has('PARTIAL_BRANCH_INIT'), 'Expected PARTIAL_BRANCH_INIT');
        assert.ok(hazKinds.has('UNINITIALIZED_BINDING_READ'), 'Expected UNINITIALIZED_BINDING_READ (E0381)');

        // Confirm real `rustc` rejects this exact code with E0384 / E0381!
        const realRustcReject = runNativeRustFunction(invalidBorrowInitRust, { cond: true, x: 5 });
        assert.equal(realRustcReject.compiled, false);
        assert.ok(
            realRustcReject.stderr.includes('E0384') || realRustcReject.stderr.includes('E0381'),
            `Expected rustc E0381/E0384 diagnostic, got: ${realRustcReject.stderr}`
        );
        console.log('  PASS: Rust AST & pretty-printer 100% aligned with `rustc --edition=2021`; B_phi/K_3 caught E0381 + E0384');

        // -------------------------------------------------------------------
        // Suite 2: Running a Compiled-Style Rust ARX (`wrapping_*` + `rotate_left`) Cipher IN REVERSE
        // -------------------------------------------------------------------
        console.log('\n[2/7] Reverse Execution 1 — Inverting a 4-Round Rust `u8` ARX / Sip-Feistel Mixer (`rotate_left`, `wrapping_mul`, 0 Floats)...');
        const rustArxCipher = `
pub fn arx_sip_digest16(k0: u8, k1: u8) -> u16 {
    let mut left: u8 = k0;
    let mut right: u8 = k1;
    let round_keys: [u8; 4] = [0x9d_u8, 0x59_u8, 0xe9_u8, 0x37_u8];
    for r in 0..4 {
        let mix: u8 = right.wrapping_mul(5_u8).wrapping_add(round_keys[r]);
        let rot: u8 = right.rotate_left(3);
        let f_val: u8 = mix ^ rot;
        let next_right: u8 = left ^ f_val;
        left = right;
        right = next_right;
    }
    ((left as u16) << 8) | (right as u16)
}
`;
        // Compile & execute forward with native `rustc` on secret key bytes (k0=211, k1=74)
        const fwdRustc = runNativeRustFunction(rustArxCipher, { k0: 211, k1: 74 });
        assert.equal(fwdRustc.ok, true);
        const targetDigest16 = fwdRustc.returnValue;

        // Run the unmodified Rust function IN REVERSE given ONLY the 16-bit digest!
        const revRustArx = await runRustInReverse(rustArxCipher, {
            targetReturn: targetDigest16,
            bitWidth: 16,
            backend: 'fortran_cdcl',
            verifyWithRustc: true
        });
        assert.equal(revRustArx.status, 'SAT');
        assert.equal(revRustArx.verdict, KLEENE3.CONFIRMED);
        assert.equal(revRustArx.floatOps, 0);
        assert.equal(revRustArx.nativeRustCheck.ok, true);
        assert.equal(revRustArx.nativeRustCheck.matchesTarget, true);
        assert.equal(revRustArx.nativeRustCheck.returnValue, targetDigest16);
        assert.deepEqual(revRustArx.synthesizedInputs, { k0: 211, k1: 74 });
        console.log(
            `  PASS: Inverted 4-round Rust ARX digest 0x${targetDigest16.toString(16).padStart(4, '0')} ` +
            `backward -> recovered exact u8 secret keys ${JSON.stringify(revRustArx.synthesizedInputs)} ` +
            `in ${revRustArx.totalSolverWallMs.toFixed(2)}ms (compiled & verified by native rustc)`
        );

        // -------------------------------------------------------------------
        // Suite 3: Many-to-One Rust `match` + Loop Reversal & Garden-of-Eden `UNSAT`
        // -------------------------------------------------------------------
        console.log('\n[3/7] Reverse Execution 2 — Many-to-One Rust `match` Loop Preimage Enumeration & UNSAT Proof...');
        const rustCollatzMatch = `
pub fn rust_collatz5(seed: u16) -> u16 {
    // $QCSP DOMAIN(seed, 1, 63)
    let mut x: u16 = seed;
    for _ in 0..5 {
        x = match x % 2 {
            0 => x / 2,
            _ => 3 * x + 1,
        };
    }
    x
}
`;
        const revCollatz = await runRustInReverse(rustCollatzMatch, {
            targetReturn: 16,
            bitWidth: 12,
            maxSolutions: 10,
            backend: 'fortran_cdcl',
            verifyWithRustc: true
        });
        assert.equal(revCollatz.status, 'SAT');
        assert.equal(revCollatz.verdict, KLEENE3.CONFIRMED);
        const solverSeeds = revCollatz.solutions.map((s) => s.inputs.seed).sort((a, b) => a - b);
        assert.deepEqual(solverSeeds, [12, 13]);
        for (const sol of revCollatz.solutions) {
            assert.equal(sol.nativeRustCheck.ok, true);
            assert.equal(sol.nativeRustCheck.returnValue, 16);
        }

        // Unreachable Garden-of-Eden output `3` from `[1..63]` in 5 steps -> exact `UNSAT` proof
        const revGardenOfEden = await runRustInReverse(rustCollatzMatch, {
            targetReturn: 3,
            bitWidth: 12,
            backend: 'fortran_cdcl'
        });
        assert.equal(revGardenOfEden.status, 'UNSAT');
        assert.equal(revGardenOfEden.verdict, KLEENE3.REFUTED);
        assert.equal(revGardenOfEden.exactProof, true);
        console.log(
            `  PASS: Enumerated complete Rust match-loop preimages ${JSON.stringify(solverSeeds)} -> 16 ` +
            'and proved Garden-of-Eden state y=3 UNSAT (KLEENE3.REFUTED)'
        );

        // -------------------------------------------------------------------
        // Suite 4: Symbolic Rust Debug-Mode Arithmetic Overflow & `assert!` Panic Synthesis
        // -------------------------------------------------------------------
        console.log('\n[4/7] Symbolic Rust Debug-Mode Overflow Panic Synthesizer + Live `rustc -C overflow-checks=yes`...');
        // Subtle Rust packet length calculator: developer guarded `hdr <= 200` and `payload <= 200`,
        // forgetting `u8` overflows at 255 in Rust debug mode when `hdr + payload > 255`!
        const overflowBugRust = `
pub fn packet_frame_checksum(hdr: u8, payload: u8) -> u8 {
    // $QCSP DOMAIN(hdr, 10, 180)
    // $QCSP DOMAIN(payload, 10, 180)
    let total: u8 = hdr + payload;
    total ^ 0x5a_u8
}
`;
        const panicReport = await findRustPanicOrOverflowInput(overflowBugRust, {
            bitWidth: 8,
            checkArithmeticOverflow: true,
            backend: 'fortran_cdcl',
            verifyWithRustc: true
        });
        assert.equal(panicReport.panicFound, true);
        assert.equal(panicReport.verdict, KLEENE3.CONFIRMED);
        assert.ok(
            panicReport.triggerInputs.hdr + panicReport.triggerInputs.payload > 255,
            `Expected u8 overflow > 255, got ${JSON.stringify(panicReport.triggerInputs)}`
        );
        assert.equal(panicReport.nativeRustCheck.compiled, true);
        assert.equal(panicReport.nativeRustCheck.panicked, true);
        assert.ok(
            panicReport.nativeRustCheck.stderr.includes('attempt to add with overflow'),
            `Expected live rustc overflow panic message, got: ${panicReport.nativeRustCheck.stderr}`
        );

        // Repaired Rust implementation using explicit `saturating_add` -> must prove 100% panic-free (`UNSAT`)!
        const panicFreeRust = `
pub fn packet_frame_checksum(hdr: u8, payload: u8) -> u8 {
    // $QCSP DOMAIN(hdr, 10, 180)
    // $QCSP DOMAIN(payload, 10, 180)
    let total: u8 = hdr.saturating_add(payload);
    total ^ 0x5a_u8
}
`;
        const safeReport = await findRustPanicOrOverflowInput(panicFreeRust, {
            bitWidth: 8,
            checkArithmeticOverflow: true,
            backend: 'fortran_cdcl'
        });
        assert.equal(safeReport.panicFound, false);
        assert.equal(safeReport.panicFreeProof, true);
        assert.equal(safeReport.status, 'UNSAT');
        assert.equal(safeReport.verdict, KLEENE3.CONFIRMED);
        console.log(
            `  PASS: Synthesized exact Rust u8 overflow trigger ${JSON.stringify(panicReport.triggerInputs)} ` +
            '(confirmed live `rustc` panic: "attempt to add with overflow") and proved `saturating_add` fix UNSAT panic-free'
        );

        // -------------------------------------------------------------------
        // Suite 5: Relational Rust Tuple Solving + Dawn WebGPU QCSP Reverse Search
        // -------------------------------------------------------------------
        console.log('\n[5/7] Bidirectional Relational Rust `(u16, u16)` Tuple + Dawn WebGPU QCSP Reverse Search...');
        const relationalRust = `
pub fn rust_ledger_commit(x: u16, y: u16, z: u16) -> (u16, u16) {
    // $QCSP DOMAIN(x, 1, 30)
    // $QCSP DOMAIN(y, 1, 30)
    // $QCSP DOMAIN(z, 1, 30)
    assert!(x < y && y < z);
    let sum_val: u16 = x + y + z;
    let mac_tag: u16 = (x * 3) ^ (y * 5) ^ (z * 7);
    (sum_val, mac_tag)
}
`;
        const ledgerTruth = runNativeRustFunction(relationalRust, { x: 5, y: 14, z: 23 });
        assert.equal(ledgerTruth.ok, true);
        const [tSum, tTag] = ledgerTruth.returnValue;

        const relRustSolved = await solveRustRelational(relationalRust, {
            pinnedInputs: { x: 5 },
            pinnedOutputs: [tSum, tTag],
            bitWidth: 10,
            backend: 'fortran_cdcl',
            verifyWithRustc: true
        });
        assert.equal(relRustSolved.status, 'SAT');
        assert.equal(relRustSolved.verdict, KLEENE3.CONFIRMED);
        assert.equal(relRustSolved.nativeRustCheck.ok, true);
        assert.deepEqual(relRustSolved.nativeRustCheck.returnValue, [tSum, tTag]);

        // Dawn WebGPU QCSP reverse search on compiled Rust -> QCSP DSL
        const qcspLockRust = `
pub fn rust_golden_lock(a: i32, b: i32, c: i32) -> i32 {
    // $QCSP DOMAIN(a, 0, 7)
    // $QCSP DOMAIN(b, 0, 7)
    // $QCSP DOMAIN(c, 0, 7)
    assert_ne!(a, b);
    ((a * 13) + (b * 8)) ^ (c * 5)
}
`;
        const lockTruthRs = runNativeRustFunction(qcspLockRust, { a: 6, b: 2, c: 5 });
        assert.equal(lockTruthRs.ok, true);

        const revRustDsl = compileRustASTToQcspDSL(qcspLockRust, {
            processName: 'ReverseRustLockGPU',
            reverseTarget: lockTruthRs.returnValue
        });
        const runner = new GoldenProcessRunner(revRustDsl.spec, { device, seed: 4181 });
        try {
            if (device) await runner.initGPU(device);
            const gpuReport = await runner.runGPU({ batchSize: 16, totalStepsOverride: 48 });
            assert.ok(gpuReport.bestConfirmed);
            assert.equal(gpuReport.bestConfirmed.primaryScore, 1000);
            const coords = gpuReport.bestConfirmed.config;
            const verifyGpu = runNativeRustFunction(qcspLockRust, coords);
            assert.equal(verifyGpu.ok, true);
            assert.equal(verifyGpu.returnValue, lockTruthRs.returnValue);

            // Decompile QCSP DSL -> Rust 2021 and compile & run natively with `rustc`!
            const fwdRustDsl = compileRustASTToQcspDSL(qcspLockRust, { processName: 'ForwardRustLock' });
            const decompRs = decompileQcspDSLToRustAST(fwdRustDsl.dslText, { functionName: 'decompiled_lock_rs' });
            const decompRun = runNativeRustFunction(decompRs.rustSource, { a: 6, b: 2, c: 5 });
            assert.equal(decompRun.ok, true);
            assert.equal(decompRun.returnValue, lockTruthRs.returnValue);

            console.log(
                `  PASS: Relational tuple f(5, ?, ?)==(${tSum}, ${tTag}) -> ${JSON.stringify(relRustSolved.synthesizedInputs)}; ` +
                `Dawn WebGPU QCSP inverted Rust lock y=${lockTruthRs.returnValue} -> ${JSON.stringify(coords)}`
            );
        } finally {
            runner.destroy();
        }

        // -------------------------------------------------------------------
        // Suite 6: Rust 2021 SAT Miter Equivalence Bug-Finding + Native `rustc` Check
        // -------------------------------------------------------------------
        console.log('\n[6/7] Rust 2021 SAT Miter Equivalence Bug-Finding + Native `rustc` Divergence Confirmation...');
        const specMacRust = `
pub fn saturating_mac16(x: u16, w: u16, bias: u16) -> u16 {
    // $QCSP DOMAIN(x, 0, 15)
    // $QCSP DOMAIN(w, 0, 15)
    // $QCSP DOMAIN(bias, 0, 15)
    let acc: u16 = x * w + bias;
    if acc > 180 { 180 } else { acc }
}
`;
        const buggyMacRust = `
pub fn saturating_mac16(x: u16, w: u16, bias: u16) -> u16 {
    // $QCSP DOMAIN(x, 0, 15)
    // $QCSP DOMAIN(w, 0, 15)
    // $QCSP DOMAIN(bias, 0, 15)
    let acc: u16 = x * w + bias;
    match acc {
        180 => 179,
        181..=512 => 180,
        _ => acc,
    }
}
`;
        const rsMiterBug = await findRustMiterBug(specMacRust, buggyMacRust, {
            bitWidth: 16,
            backend: 'fortran_cdcl',
            verifyWithRustc: true
        });
        assert.equal(rsMiterBug.bugFound, true);
        assert.equal(rsMiterBug.verdict, KLEENE3.CONFIRMED);
        assert.equal(rsMiterBug.nativeRustCheck.confirmedDivergence, true);
        assert.equal(rsMiterBug.nativeRustCheck.specReturn, 180);
        assert.equal(rsMiterBug.nativeRustCheck.implReturn, 179);

        const fixedMacRust = `
pub fn saturating_mac16(x: u16, w: u16, bias: u16) -> u16 {
    // $QCSP DOMAIN(x, 0, 15)
    // $QCSP DOMAIN(w, 0, 15)
    // $QCSP DOMAIN(bias, 0, 15)
    (180_u16).min(x * w + bias)
}
`;
        const rsMiterEq = await findRustMiterBug(specMacRust, fixedMacRust, {
            bitWidth: 16,
            backend: 'fortran_cdcl'
        });
        assert.equal(rsMiterEq.equivalent, true);
        assert.equal(rsMiterEq.status, 'UNSAT');
        assert.equal(rsMiterEq.verdict, KLEENE3.CONFIRMED);
        console.log(
            `  PASS: Caught Rust match boundary bug ${JSON.stringify(rsMiterBug.counterexample)} ` +
            '(native rustc spec=180 vs buggy=179) and proved `.min()` refactor UNSAT equivalent'
        );

        // -------------------------------------------------------------------
        // Suite 7: Stage-2 Bidirectional `Rust 2021 <-> QCSP DSL` WebGPU Transformer + Lingo Seal
        // -------------------------------------------------------------------
        console.log('\n[7/7] Stage-2 Bidirectional Rust 2021 <-> QCSP DSL WebGPU Transformer (Shared Frozen dsl_only Weights)...');
        const reusableDslBundle = loadReusableQcspDslWeights(REUSABLE_DSL_WEIGHTS_PATH);
        const origDslSha256 = reusableDslBundle.weightsSha256;

        const rsCorpus = buildVerifiedRustQcspParallelCorpus();
        const rsBidirBridge = new GoldenRustDSLBidirectionalTransformer(device, reusableDslBundle, {
            gpuSeqLen: 48,
            dModel: 64,
            numHeads: 4,
            ffnDim: 128,
            numLayers: 2
        });

        try {
            const fitReport = await rsBidirBridge.fitBidirectional(rsCorpus, { epochs: 8 });
            assert.equal(fitReport.trainedPairs, rsCorpus.length);
            assert.equal(fitReport.reusableDslIntegrity.valid, true);
            assert.equal(fitReport.reusableDslIntegrity.actualSha256, origDslSha256);
            if (device) {
                assert.equal(fitReport.clonedFromDslOnlyGpu, true);
                assert.equal(fitReport.bidirEncoderTrained, true);
            }

            // Confirm shared Stage-1 `dsl_only` weights on disk & in memory remained 100% untouched
            const reloadedAfter = loadReusableQcspDslWeights(REUSABLE_DSL_WEIGHTS_PATH);
            assert.equal(reloadedAfter.weightsSha256, origDslSha256);
            assert.equal(verifyReusableDslWeightsUnchanged(reusableDslBundle, origDslSha256).valid, true);

            const ckpt = await rsBidirBridge.exportBidirectionalCheckpoint({ corpusSize: rsCorpus.length });
            assert.equal(ckpt.format, RUST_DSL_BIDIR_WEIGHTS_FORMAT);
            assert.equal(ckpt.parentReusableDslSha256, origDslSha256);

            let fwdConfirmed = 0;
            for (const item of rsCorpus) {
                const tr = await rsBidirBridge.translateRustToQcspDSL(item.rustSource, {
                    beamWidth: 4,
                    bitWidth: 6,
                    verifyWithMiter: true,
                    backend: 'fortran_cdcl'
                });
                assert.equal(tr.syntaxValid, true, `Expected A+(G+) syntax validity on ${item.name}`);
                if (tr.verdict === KLEENE3.CONFIRMED && tr.miterVerified) fwdConfirmed++;
            }
            assert.equal(fwdConfirmed, rsCorpus.length);

            let revConfirmed = 0;
            for (const item of rsCorpus.slice(0, 6)) {
                const rev = await rsBidirBridge.translateQcspDSLToRust(item.spec, {
                    functionName: `${item.name}_from_dsl`,
                    beamWidth: 4,
                    bitWidth: 6,
                    verifyWithMiter: true,
                    backend: 'fortran_cdcl'
                });
                assert.equal(rev.syntaxValid, true);
                if (rev.verdict === KLEENE3.CONFIRMED && rev.miterVerified) revConfirmed++;
            }
            assert.equal(revConfirmed, 6);

            // Compile & execute a neurally reverse-translated QCSP-DSL -> Rust 2021 function with `rustc`!
            const revClampRs = await rsBidirBridge.translateQcspDSLToRust(rsCorpus[6].spec, {
                functionName: 'neural_clamp8_rs'
            });
            const r1 = runNativeRustFunction(revClampRs.rustSource, { a: 3, b: 4 });
            const r2 = runNativeRustFunction(revClampRs.rustSource, { a: 6, b: 7 });
            assert.equal(r1.ok, true);
            assert.equal(r2.ok, true);
            assert.equal(r1.returnValue, 7);
            assert.equal(r2.returnValue, 8);

            // Seal Lingo provenance certificate on the `saturating_add` panic-free UNSAT proof
            const sealed = sealResultToLingo(safeReport.ir, safeReport.solverResult, {
                author: 'Numerak/GoldenRustASTBridge',
                version: '3.1.0',
                bookRef: 'book_of_numerak_golden_satisfiability'
            });
            assert.equal(verifyLingoSeal(sealed.lingoText).valid, true);

            console.log(
                `  PASS: Shared dsl_only SHA-256 (${origDslSha256.slice(0, 12)}...) untouched; ` +
                `Forward Rust->DSL=${fwdConfirmed}/${rsCorpus.length} CONFIRMED, ` +
                `Reverse DSL->Rust=${revConfirmed}/6 CONFIRMED + native rustc=[${r1.returnValue}, ${r2.returnValue}]; ` +
                `Lingo seal=${sealed.sha256.slice(0, 12)}...`
            );
        } finally {
            rsBidirBridge.destroy();
        }

        console.log('\nALL 7 RUST 2021 AST <-> QCSP DSL + REVERSE-EXECUTION & PANIC-SYNTHESIS SUITES PASSED');
    } finally {
        closeSharedFortranBandCdclDaemon();
    }
}

main().catch((err) => {
    closeSharedFortranBandCdclDaemon();
    console.error(err);
    process.exit(1);
});
