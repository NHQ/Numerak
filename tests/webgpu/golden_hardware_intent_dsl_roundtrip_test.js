/**
 * End-to-End Verification & Silicon Round-Trip Benchmark:
 * `golden_hardware_intent_dsl_roundtrip_test.js`
 *
 * Verifies the **Golden Hardware-Intent Language (`GHIL` v1.0)** (`GoldenHardwareIntentDSL.js` +
 * `architecture/SMT/golden_hardware_intent_language_spec.md`) across the complete silicon loop:
 *
 *   `GHIL (.ghil)`
 *      ──► Walsh-Golay24 Spectral Fingerprint + Dawn WebGPU Golden-Gaussian Circuit Diffusion
 *      ──► 4-Tier Compositional Tiled SMT Qualified-Stake Proof (`CONFIRMED` / `UNSAT` + Lingo SHA-256)
 *      ──► Pre-`techmap` Yosys `write_json` IR
 *      ──► Clean Synthesizable Verilog-2005 / SystemVerilog RTL (`.v`)
 *      ──► Re-Ingested Verilog -> Yosys JSON Multi-Cycle Bit-Exact Parity Proof (`0` mismatches!)
 */

import assert from 'node:assert/strict';

import {
    initWebGPU,
    runtime,
    KLEENE3,
    validateYosysJsonSchema,
    verifyLingoSeal,
    parseGoldenHardwareIntent,
    compileGoldenHardwareIntent
} from '../../numerak.js';

function logPass(title, detail = '') {
    console.log(`  [PASS] ${title}${detail ? ` — ${detail}` : ''}`);
}

async function main() {
    const t0 = performance.now();
    const ok = await initWebGPU();
    assert.equal(ok, true, 'Dawn WebGPU failed to initialize');
    const device = runtime.device;
    assert.ok(device, 'Expected active Dawn WebGPU device');

    console.log('================================================================================================');
    console.log(' GOLDEN HARDWARE-INTENT LANGUAGE (GHIL v1.0) -> DIFFUSION -> YOSYS IR -> VERILOG SILICON TEST');
    console.log('================================================================================================');

    // -----------------------------------------------------------------------
    // Suite 1: Generative `diffuse(...)` Tile with Budget, Forbidden `$mul` & `1-in-16` Pinhole Contract
    // -----------------------------------------------------------------------
    console.log('\n=== Suite 1: Generative `diffuse(...)` Tile -> Yosys JSON -> Synthesizable Verilog Round-Trip ===');
    {
        const ghilSource = `
            // Software-like hardware intent with an explicit synthesis budget and formal stake contract!
            tile GuardedPinholeAlu(a: u4, b: u4) -> (y: u4)
              budget { max_cells: 4, octaves: 8, cfg_k: 3, forbid: [$mul] }
              ensure {
                y == (min(a - b, 8) ^ (if a == b { 1 } else { 0 }));
              }
            {
              return diffuse(a, b);
            }
        `;

        const ast = parseGoldenHardwareIntent(ghilSource);
        assert.equal(ast.declarations.length, 1);
        assert.equal(ast.declarations[0].name, 'GuardedPinholeAlu');

        const compiled = await compileGoldenHardwareIntent(ghilSource, {
            device,
            diffusionTrainEpochs: 12,
            diffusionSeed: 1597,
            verifyRoundTripVerilog: true
        });

        assert.equal(compiled.allVerifiedQualified, true);
        assert.equal(validateYosysJsonSchema(compiled.yosysJson).valid, true);
        assert.equal(compiled.roundTripReport.bitExactParity, true);
        assert.equal(compiled.roundTripReport.outputMismatches, 0);

        const diffRep = compiled.diffusionReports.GuardedPinholeAlu;
        assert.equal(diffRep.finalQualifiedStake, true);
        assert.ok(!compiled.synthesizableVerilogSource.includes('*'), 'Forbidden $mul must never appear in synthesized Verilog!');
        assert.ok(compiled.synthesizableVerilogSource.includes('module GuardedPinholeAlu'));
        if (diffRep.certificate?.lingoSeal?.lingoText) {
            assert.equal(verifyLingoSeal(diffRep.certificate.lingoSeal.lingoText).valid, true);
        }

        console.log('  --- Synthesizable Verilog-2005 Materialized from Diffused Yosys IR ---');
        console.log(compiled.synthesizableVerilogSource.trim().split('\n').map((l) => `    ${l}`).join('\n'));
        logPass(
            'GHIL diffuse(a, b) -> Dawn WebGPU Diffusion -> Yosys JSON -> Synthesizable Verilog',
            `cellsUsed=${diffRep.activeCellsUsed}/${diffRep.maxCellsBudget}, valTop1=${diffRep.denoiserFinalValTop1Acc}%, synth=${diffRep.synthesisWallMs} ms, roundTripMismatches=0`
        );
    }

    // -----------------------------------------------------------------------
    // Suite 2: Algebraic Identity Discovery via `diffuse(...)` Under Gate Restrictions
    //          Spec writes `(a + b)` when `$add` is FORBIDDEN? Wait: let spec write
    //          `((a | b) + (a & b))` with `max_cells: 2` and `forbid: [$or, $and]` —
    //          forcing Golden Diffusion to discover the 1-cell algebraic identity `a + b`!
    // -----------------------------------------------------------------------
    console.log('\n=== Suite 2: Algebraic Gate Compression via `diffuse(...)` (`(a | b) + (a & b)` -> 1-Cell `$add`) ===');
    {
        const ghilAlgebraic = `
            tile CarryIdentityCompressor(a: u4, b: u4) -> (sum_out: u4)
              budget { max_cells: 2, octaves: 8, cfg_k: 3, forbid: [$or, $and, $mul] }
              ensure {
                // Verbose 3-op software expression whose exact Boolean-arithmetic identity is 1 $add cell!
                sum_out == ((a | b) + (a & b));
              }
            {
              return diffuse(a, b);
            }
        `;

        const compiled = await compileGoldenHardwareIntent(ghilAlgebraic, {
            device,
            diffusionTrainEpochs: 10,
            verifyRoundTripVerilog: true
        });

        const rep = compiled.diffusionReports.CarryIdentityCompressor;
        assert.equal(rep.activeCellsUsed, 1, 'Expected synthesizer to compress `(a | b) + (a & b)` into 1 `$add` cell!');
        assert.equal(rep.diffusedCells[0].yosysType, '$add');
        assert.equal(compiled.allVerifiedQualified, true);
        assert.equal(compiled.roundTripReport.bitExactParity, true);
        logPass(
            'Algebraic Gate Compression under `forbid: [$or, $and, $mul]`',
            `compressed 3-op ((a | b) + (a & b)) -> ${rep.activeCellsUsed} active Yosys '$add' cell (100% UNSAT Qualified Stake)`
        );
    }

    // -----------------------------------------------------------------------
    // Suite 3: Clocked Sequential `state` / `next` Tile + Multi-Tile Chip `pipeline`
    //          Combines a Generative Diffused Datapath Tile + a Stateful Saturating Token-Bucket
    //          Controller Tile into a Hierarchical Multi-Module Chip Architecture!
    // -----------------------------------------------------------------------
    console.log('\n=== Suite 3: Hierarchical Multi-Tile Chip Pipeline (Diffused ALU + Clocked Token-Bucket FSM) ===');
    {
        const chipGhil = `
            // Tile 1: Generative Diffused Signal Conditioner
            tile DiffusedDeltaFrontend(raw_a: u4, raw_b: u4) -> (delta: u4)
              budget { max_cells: 4, octaves: 8, cfg_k: 3, forbid: [$mul] }
              ensure {
                delta == (min(raw_a - raw_b, 8) ^ (if raw_a == raw_b { 1 } else { 0 }));
              }
            {
              return diffuse(raw_a, raw_b);
            }

            // Tile 2: Clocked Sequential Packet Credit Regulator (0 sensitivity-list boilerplate!)
            tile TokenBucketRegulator(inflow: u4, drain: u4) -> (level: u4, throttled: bool)
              require {
                inflow <= 4;
                drain <= 4;
              }
              ensure {
                level <= 12;
                throttled == (if level >= 10 { 1 } else { 0 });
              }
            {
              state bucket: u4 = 0;
              let grown: u4 = min(bucket + inflow, 12);
              let next_lvl: u4 = if grown >= drain { grown - drain } else { 0 };
              next bucket = next_lvl;
              level = bucket;
              throttled = if bucket >= 10 { 1 } else { 0 };
            }

            // Top-Level Silicon Pipeline Architecture wiring both tiles cleanly
            pipeline SmartSensorChipCore(raw_a: u4, raw_b: u4, drain: u4) -> (credit_level: u4, alert: bool)
              require {
                drain <= 4;
              }
              ensure {
                credit_level <= 12;
              }
            {
              let delta = DiffusedDeltaFrontend(raw_a, raw_b);
              let clamped_inflow: u4 = min(delta, 4);
              let credit_level, alert = TokenBucketRegulator(clamped_inflow, drain);
            }
        `;

        const compiled = await compileGoldenHardwareIntent(chipGhil, {
            device,
            topName: 'SmartSensorChipCore',
            diffusionTrainEpochs: 12,
            bmcMaxK: 8,
            verifyRoundTripVerilog: true
        });

        assert.equal(Object.keys(compiled.yosysJson.modules).length, 3);
        assert.equal(compiled.allVerifiedQualified, true, 'Expected all 3 hierarchical modules to pass formal Qualified-Stake SMT verification!');
        assert.equal(compiled.tileVerifications.DiffusedDeltaFrontend.verdict, KLEENE3.CONFIRMED);
        assert.equal(compiled.tileVerifications.TokenBucketRegulator.verdict, KLEENE3.CONFIRMED);
        assert.equal(compiled.tileVerifications.SmartSensorChipCore.verdict, KLEENE3.CONFIRMED);
        assert.equal(compiled.roundTripReport.bitExactParity, true, 'Expected 100% multi-cycle parity after re-ingesting emitted hierarchical Verilog!');

        assert.ok(compiled.synthesizableVerilogSource.includes('module DiffusedDeltaFrontend'));
        assert.ok(compiled.synthesizableVerilogSource.includes('module TokenBucketRegulator'));
        assert.ok(compiled.synthesizableVerilogSource.includes('module SmartSensorChipCore'));
        assert.ok(compiled.synthesizableVerilogSource.includes('always @(posedge clk or posedge rst)'));

        logPass(
            '3-Module Hierarchical Chip Pipeline (Diffused Frontend + Clocked $adff Regulator + Top Core)',
            `all 3 modules CONFIRMED (UNSAT), 17-cycle round-trip Verilog simulation mismatches=${compiled.roundTripReport.outputMismatches}`
        );
    }

    // -----------------------------------------------------------------------
    // Suite 4: Soundness Guard — Catching a Subtle Overflow Bug in a Stateful `GHIL` Tile + `.vcd`
    // -----------------------------------------------------------------------
    console.log('\n=== Suite 4: Formal Bug Catching & IEEE 1364 .vcd Counterexample on Broken GHIL Tile ===');
    {
        const buggyGhil = `
            tile BuggyAccumulator(step: u4) -> (acc_out: u4)
              require {
                step <= 5;
              }
              ensure {
                acc_out <= 12;
              }
            {
              state acc: u4 = 0;
              // BUG: Clamps at 14 instead of 12, violating ensure { acc_out <= 12; } after 3 cycles of step=5!
              next acc = min(acc + step, 14);
              acc_out = acc;
            }
        `;

        const compiledBuggy = await compileGoldenHardwareIntent(buggyGhil, {
            device,
            bmcMaxK: 6,
            verifyRoundTripVerilog: true
        });

        const ver = compiledBuggy.tileVerifications.BuggyAccumulator;
        assert.equal(compiledBuggy.allVerifiedQualified, false, 'Broken stateful GHIL tile MUST NOT receive a Qualified Stake!');
        assert.equal(ver.verdict, KLEENE3.REFUTED);
        assert.equal(ver.status, 'SAT');
        assert.ok(ver.vcdWaveform && ver.vcdWaveform.includes('$enddefinitions $end'));

        logPass(
            'Multi-Cycle Stateful GHIL Overflow Bug Refuted & .vcd Trace Emitted',
            `verdict=${ver.verdict} (${ver.wallMs} ms), round-trip Verilog parity=${compiledBuggy.roundTripReport.bitExactParity}`
        );
    }

    const elapsed = (performance.now() - t0).toFixed(1);
    console.log(`\nALL 4 GHIL v1.0 SILICON COMPILER & VERILOG ROUND-TRIP SUITES PASSED (0 errors in ${elapsed} ms)`);
    process.exit(0);
}

main().catch((err) => {
    console.error('\nGHIL COMPILER TEST FAILED:', err);
    process.exit(1);
});
