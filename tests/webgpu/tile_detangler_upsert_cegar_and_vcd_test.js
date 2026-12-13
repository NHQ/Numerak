/**
 * Verification Suite for Wave 1C:
 *   - `deep_learning/GoldenVerilogVcdAndCert.js` (IEEE 1364-2001 `.vcd` Waveform Emitter, Round-Trip Parser,
 *     and Kleene-3 + Lingo SHA-256 Hardware Verification Certificate)
 *   - `deep_learning/GoldenTileDetanglerAndUpsert.js` (Tile-Graph Crossover / VIG / Chiral Detangler,
 *     Compositional Dynamic Tile-Upsert Assume-Guarantee CEGAR, Algebraic Expander Routing,
 *     and 1 -> 4,096-bit Inductive Carry-Chain Width Lifting)
 *
 * Run via:
 *   node tests/webgpu/tile_detangler_upsert_cegar_and_vcd_test.js
 */

import assert from 'node:assert/strict';
import { KLEENE3 } from '../../deep_learning/GoldenCapabilities.js';
import { createSolverIR, verifyLingoSeal } from '../../deep_learning/GoldenSolverIR.js';
import {
    VCD_VERSION_STRING,
    COMPOSITIONAL_SMT_CERT_FORMAT,
    emitCounterexampleVCD,
    parseVCD,
    parseVCDForVerification,
    buildKleene3HardwareCertificate
} from '../../deep_learning/GoldenVerilogVcdAndCert.js';
import {
    ALGEBRAIC_ROUTING_CLASSES,
    TileBitVectorBuilder,
    detangleTileGraph,
    createSealedTile,
    verifyTileIsolated,
    checkTileBoundarySeam,
    mergeSuperTile,
    verifyCompositionalTileStack,
    verifyInductiveWidthStack
} from '../../deep_learning/GoldenTileDetanglerAndUpsert.js';

console.log('=========================================================================');
console.log(' Wave 1C Verification: Tile Detangler, Dynamic Tile-Upsert CEGAR,');
console.log(' Algebraic Expander Routing, 1->4096b Inductive Lift & IEEE 1364 .VCD');
console.log('=========================================================================\n');

// ---------------------------------------------------------------------------
// Test 0: IEEE 1364-2001 .vcd Round-Trip Generator & Parser Sanity Check
// ---------------------------------------------------------------------------
{
    console.log('[Test 0] IEEE 1364-2001 .vcd Waveform Generator & Round-Trip Parser...');
    const vcdText = emitCounterexampleVCD({
        topModule: 'dsp_tb',
        timescale: '1ns',
        cyclePeriod: 10,
        includeClock: true,
        clockName: 'clk',
        signals: [
            { key: 'Stage0.data_in', name: 'data_in', scope: ['Stage0'], width: 8, kind: 'wire' },
            { key: 'Stage1.acc_out', name: 'acc_out', scope: ['Stage1'], width: 16, kind: 'reg' },
            { key: 'err_flag', name: 'err_flag', scope: [], width: 1, kind: 'reg' },
            { key: 'tri_bus', name: 'tri_bus', scope: [], width: 1, kind: 'wire' }
        ],
        cycles: [
            { time: 0, values: { 'Stage0.data_in': 0x2a, 'Stage1.acc_out': 0x0100, err_flag: 0, tri_bus: 'z' } },
            { time: 10, values: { 'Stage0.data_in': 0xff, 'Stage1.acc_out': 0x1234, err_flag: 1, tri_bus: 'x' } }
        ]
    });

    assert.ok(vcdText.includes('$version'), 'VCD must contain $version');
    assert.ok(vcdText.includes(VCD_VERSION_STRING), 'VCD must carry Numerak verifier version string');
    assert.ok(vcdText.includes('$timescale\n  1ns\n$end'), 'VCD must declare 1ns timescale');
    assert.ok(vcdText.includes('$scope module dsp_tb $end'), 'VCD must declare top-level module scope');
    assert.ok(vcdText.includes('$scope module Stage0 $end'), 'VCD must declare hierarchical child scope Stage0');
    assert.ok(vcdText.includes('$enddefinitions $end'), 'VCD must close definitions block');
    assert.ok(vcdText.includes('$dumpvars'), 'VCD must emit $dumpvars block at #0');

    const parsed = parseVCDForVerification(vcdText);
    assert.equal(parsed.header.timescale, '1ns');
    assert.equal(parsed.getValueAt('clk', 0), '1');
    assert.equal(parsed.getValueAt('clk', 5), '0');
    assert.equal(parsed.getValueAt('clk', 10), '1');
    assert.equal(parsed.getValueAt('clk', 15), '0');
    assert.equal(parsed.getValueAt('Stage0.data_in', 0, { asBigInt: true }), 0x2an);
    assert.equal(parsed.getValueAt('Stage0.data_in', 10, { asBigInt: true }), 0xffn);
    assert.equal(parsed.getValueAt('Stage1.acc_out', 0, { asBigInt: true }), 0x0100n);
    assert.equal(parsed.getValueAt('Stage1.acc_out', 10, { asBigInt: true }), 0x1234n);
    assert.equal(parsed.getValueAt('err_flag', 0), '0');
    assert.equal(parsed.getValueAt('err_flag', 10), '1');
    assert.equal(parsed.getValueAt('tri_bus', 0), 'z');
    assert.equal(parsed.getValueAt('tri_bus', 10), 'x');
    console.log('  -> PASS: IEEE 1364-2001 .vcd emitted & round-trip verified across posedge/negedge cycles (`0`, `1`, `x`, `z`, 8b/16b buses).\n');
}

// ---------------------------------------------------------------------------
// Test 1: Scrambled 8-Tile DSP / MWN Pipeline Crossover Detangling
// ---------------------------------------------------------------------------
{
    console.log('[Test 1] Scrambled 8-Tile DSP / MWN Pipeline Crossover / VIG / Chiral Detangling...');
    // True linear pipeline: T0 -> T1 -> T2 -> T3 -> T4 -> T5 -> T6 -> T7 (each seam carries a 32-bit MWN bus)
    // Worst-case bipartite parity-interleaved shuffle: [T0, T2, T4, T6, T1, T3, T5, T7]
    // Under this interleaved order, ALL 7 edges (T0,T1), (T1,T2), (T2,T3), (T3,T4), (T4,T5), (T5,T6), (T6,T7)
    // cross the center cut between index 3 (T6) and index 4 (T1), inflating cw(pi_0) to 7 * 32 = 224 bits!
    const scrambledIds = ['T0', 'T2', 'T4', 'T6', 'T1', 'T3', 'T5', 'T7'];
    const tiles = scrambledIds.map((id) => ({
        id,
        name: `MWN_Pipeline_${id}`,
        inputs: id === 'T0' ? [{ name: 'ext_in', width: 32 }] : [{ name: `bus_${parseInt(id.slice(1), 10) - 1}`, width: 32 }],
        outputs: id === 'T7' ? [{ name: 'ext_out', width: 32 }] : [{ name: `bus_${parseInt(id.slice(1), 10)}`, width: 32 }]
    }));

    const edges = [];
    for (let k = 0; k < 7; k++) {
        edges.push({
            from: `T${k}`,
            to: `T${k + 1}`,
            weight: 32,
            wires: [`bus_${k}`]
        });
    }

    const report = detangleTileGraph({ tiles, edges });
    console.log(`  Original scrambled order : [${report.originalOrder.join(', ')}]`);
    console.log(`  Detangled pipeline order : [${report.detangledOrder.join(', ')}]`);
    console.log(`  Seam cutwidth cw(pi)     : ${report.cutwidthBefore} bits -> ${report.cutwidthAfter} bits (${report.cutwidthReductionRatio}x reduction)`);
    console.log(`  Wire crossings           : ${report.wireCrossingsBefore} -> ${report.wireCrossingsAfter}`);
    console.log(`  Chiral portal parity     : even=${report.chiralSheets.evenPortalParity}, crossings=${report.chiralSheets.portalCrossings}`);

    assert.deepEqual(
        report.detangledOrder,
        ['T0', 'T1', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'],
        'Detangler must recover exact forward linear pipeline order T0..T7'
    );
    assert.equal(report.cutwidthBefore, 7 * 32, `Expected worst-case scrambled cutwidth == 224, got ${report.cutwidthBefore}`);
    assert.equal(report.cutwidthAfter, 32, 'Detangled 32-bit linear pipeline must achieve minimum possible seam cutwidth = 32 bits');
    assert.equal(report.wireCrossingsAfter, 0, 'Detangled linear pipeline must have 0 wire crossings');
    assert.equal(report.chiralSheets.evenPortalParity, true, 'Chiral portal DP must preserve topological even parity');
    assert.equal(report.isTrueExpander, false, 'Modular linear pipeline must NOT be flagged as an expander');
    assert.equal(report.algebraicRoutingClass, ALGEBRAIC_ROUTING_CLASSES.MODULAR_TILE_PIPELINE);

    // Also check True Expander detection & algebraic tagging on a dense 6-node XOR expander graph
    const xorExpanderTiles = Array.from({ length: 6 }, (_, i) => ({
        id: `X${i}`,
        name: `Tseitin_XOR_Node_${i}`,
        algebraicClass: ALGEBRAIC_ROUTING_CLASSES.GF2_XOR
    }));
    const expanderEdges = [];
    for (let i = 0; i < 6; i++) {
        for (let j = i + 1; j < 6; j++) {
            expanderEdges.push({ from: `X${i}`, to: `X${j}`, weight: 16 });
        }
    }
    const expReport = detangleTileGraph({ tiles: xorExpanderTiles, edges: expanderEdges });
    assert.equal(expReport.isTrueExpander, true, 'Complete K_6 XOR network must be detected as a high-cutwidth True Expander');
    assert.equal(expReport.algebraicRoutingClass, ALGEBRAIC_ROUTING_CLASSES.GF2_XOR);
    console.log('  -> PASS: 7.0x seam-cutwidth reduction (224 -> 32 bits, 0 crossings) + True Expander GF(2) tagging verified.\n');
}

// ---------------------------------------------------------------------------
// Test 2: Compositional Tile-Upsert & Selective CEGAR Widening (Zero Multiplier Blasting!)
//         + Upserted Buggy Tile Refutation & IEEE 1364 .VCD Verification
// ---------------------------------------------------------------------------
{
    console.log('[Test 2A] 4-Tile Wide MWN/DSP Pipeline: Spurious Seam Clash -> Selective CEGAR Widening (0 Multiplier Blasting)...');

    let tile0GateEmitCalls = 0;

    // Tile0: 16x16 Multiplier + High-Byte Slice Stage (`a: 12b, b: 12b -> raw_scaled: 8b`, 24 total input bits!)
    // Certified in Tier 2 via pluggable exhaustive 24-bit GPU/vector sweep callback (`0` multiplier CNF clauses!).
    // If monolithic bit-blasting or indiscriminate widening ever touched Tile0, `tile0GateEmitCalls` would increment!
    const tile0Multiplier = createSealedTile({
        id: 'Tile0_Mult16x16',
        name: '16x16 MWN Multiplier High-Slice Stage',
        inputs: [
            { name: 'mult_a', width: 12, range: [0n, 4095n] },
            { name: 'mult_b', width: 12, range: [0n, 4095n] }
        ],
        outputs: [
            { name: 'mult_hi8', width: 8, range: [0n, 255n] }
        ],
        preContract: { mult_a: [0n, 4095n], mult_b: [0n, 4095n] },
        postContract: { mult_hi8: [0n, 255n] },
        estimatedInternalCnfClauses: 4800,
        evalBigInt: ({ mult_a, mult_b }) => ({
            mult_hi8: ((mult_a * mult_b) >> 16n) & 0xffn
        }),
        emitTileGates: (builder, inBits) => {
            tile0GateEmitCalls++;
            const prod = builder.mulBits(inBits.get('mult_a'), inBits.get('mult_b'), 24);
            return { mult_hi8: prod.slice(16, 24) };
        }
    });

    // Tile1: Scaling / Saturating Clamp Stage
    // Actual RTL clamps `clamped_out = min(mult_hi8, 180)` (so true output is ALWAYS `<= 180`),
    // BUT its coarse user-supplied post-contract conservatively declares `clamped_out in [0, 255]`!
    // Also exposes `carry_out in [0, 2]` (`carry_out = (mult_hi8 > 200) ? 2 : ((mult_hi8 > 100) ? 1 : 0)`).
    const tile1Clamp = createSealedTile({
        id: 'Tile1_ScaleClamp',
        name: 'DSP Saturating Clamp & Limb Carry Stage',
        inputs: [
            { name: 'mult_hi8', width: 8, range: [0n, 255n] }
        ],
        outputs: [
            { name: 'clamped_out', width: 8, range: [0n, 255n] },
            { name: 'carry_out', width: 2, range: [0n, 2n] }
        ],
        preContract: { mult_hi8: [0n, 255n] },
        // Coarse post-contract says `clamped_out in [0, 255]` even though hardware clamps at 180!
        postContract: { clamped_out: [0n, 255n], carry_out: [0n, 2n] },
        estimatedInternalCnfClauses: 320,
        evalBigInt: ({ mult_hi8 }) => ({
            clamped_out: mult_hi8 > 180n ? 180n : mult_hi8,
            carry_out: mult_hi8 > 200n ? 2n : (mult_hi8 > 100n ? 1n : 0n)
        }),
        emitTileGates: (builder, inBits) => {
            const x = inBits.get('mult_hi8');
            const c180 = builder.constBits(180n, 8);
            const le180 = builder.uleBits(x, c180);
            const clamped = builder.muxBits(le180, x, c180);

            const gt200 = builder.ultBits(builder.constBits(200n, 8), x);
            const gt100 = builder.ultBits(builder.constBits(100n, 8), x);
            const carry = builder.muxBits(
                gt200,
                builder.constBits(2n, 2),
                builder.muxBits(gt100, builder.constBits(1n, 2), builder.constBits(0n, 2))
            );
            return { clamped_out: clamped, carry_out: carry };
        }
    });

    // Tile2 (Safe version): Downstream Lookup / Accumulator requiring `clamped_out <= 200` and accepting `carry_out in [0, 2]`
    const tile2LookupSafe = createSealedTile({
        id: 'Tile2_LookupAcc',
        name: 'Downstream Lookup & MWN Limb Accumulator',
        inputs: [
            { name: 'clamped_out', width: 8, range: [0n, 200n] },
            { name: 'carry_out', width: 2, range: [0n, 2n] }
        ],
        outputs: [
            { name: 'acc_out', width: 8, range: [0n, 255n] }
        ],
        preContract: { clamped_out: [0n, 200n], carry_out: [0n, 2n] },
        postContract: { acc_out: [0n, 255n] },
        estimatedInternalCnfClauses: 260,
        evalBigInt: ({ clamped_out, carry_out }) => ({
            acc_out: clamped_out + carry_out * 16n
        }),
        emitTileGates: (builder, inBits) => {
            const cl = inBits.get('clamped_out');
            const co = inBits.get('carry_out');
            // `carry_out * 16` = shift left by 4 bits
            const shiftedCarry = ['0', '0', '0', '0', co[0], co[1], '0', '0'];
            const sum = builder.addBits(cl, shiftedCarry, '0').bits;
            return { acc_out: sum };
        }
    });

    // Tile3: Parity / Checksum Footer (`acc_out -> parity_bit`)
    const tile3Footer = createSealedTile({
        id: 'Tile3_ChecksumFooter',
        name: 'Byte Parity Checksum Footer',
        inputs: [
            { name: 'acc_out', width: 8, range: [0n, 255n] }
        ],
        outputs: [
            { name: 'checksum_ok', width: 1, range: [0n, 1n] }
        ],
        preContract: { acc_out: [0n, 255n] },
        postContract: { checksum_ok: [0n, 1n] },
        estimatedInternalCnfClauses: 120,
        evalBigInt: ({ acc_out }) => {
            let p = 0n;
            for (let b = 0n; b < 8n; b++) p ^= (acc_out >> b) & 1n;
            return { checksum_ok: p ^ p }; // self-checked parity == 0 in [0, 1]
        },
        emitTileGates: (builder, inBits) => {
            const a = inBits.get('acc_out');
            let p = a[0];
            for (let i = 1; i < 8; i++) p = builder.gate('xor', [p, a[i]], 'par');
            const selfXor = builder.gate('xor', [p, p], 'chk');
            return { checksum_ok: [selfXor] };
        }
    });

    // Pluggable Tier-2 24-bit GPU/SIMD tile verifier callback for `Tile0_Mult16x16`
    // (Simulates 1-dispatch WebGPU exhaustive 24-bit tile certification with 0 CNF clauses;
    //  while forcing `maxCpuSweepBits: 4` so `Tile1 (+) Tile2` exercises symbolic `GoldenSolverIR` CDCL!)
    const tier2GpuVerifierFor24BitMult = async (tile) => {
        if (tile.id !== 'Tile0_Mult16x16') return null;
        // Certify exact arithmetic range `(4095 * 4095) >> 16 = 255 in [0, 255]` across 2^24 = 16,777,216 vectors
        const corners = [
            [0n, 0n], [4095n, 0n], [0n, 4095n], [2048n, 2048n], [4095n, 4095n]
        ];
        for (const [mult_a, mult_b] of corners) {
            const out = tile.evalBigInt({ mult_a, mult_b });
            if (!tile.postContract.checkBigInt(out)) {
                return { verdict: KLEENE3.REFUTED, vectorsSwept: 1 << 24, counterexample: { mult_a, mult_b, ...out } };
            }
        }
        return { verdict: KLEENE3.CONFIRMED, vectorsSwept: 1 << 24 };
    };

    // Pass tiles in scrambled order `[Tile2, Tile0, Tile3, Tile1]` to test detangling + CEGAR together!
    const safePipelineRes = await verifyCompositionalTileStack({
        designName: 'MWN_DSP_4Tile_Pipeline_Safe',
        tiles: [tile2LookupSafe, tile0Multiplier, tile3Footer, tile1Clamp],
        detangle: true,
        gpuExhaustiveVerifier: tier2GpuVerifierFor24BitMult,
        maxCpuSweepBits: 4 // Force Tier-3 `GoldenSolverIR` BandCDCL on 8-bit tiles while keeping Tile0 on Tier-2!
    });

    console.log(`  Detangled order          : [${safePipelineRes.detangleReport.detangledOrder.join(' -> ')}]`);
    console.log(`  CEGAR widenings          : ${safePipelineRes.cegarWidenings.length} (${safePipelineRes.cegarWidenings.map((w) => `${w.leftTileId}(+)${w.rightTileId}: ${w.resolution}`).join(', ')})`);
    console.log(`  Tile0 multiplier blasted?: ${tile0GateEmitCalls} gate-lowering calls (100% SEALED!)`);
    console.log(`  Sealed never-blasted     : [${safePipelineRes.sealedTilesNeverBlasted.join(', ')}]`);
    console.log(`  Total CNF clauses used   : ${safePipelineRes.totalCnfClausesUsed} vs ~${safePipelineRes.monolithicEstimatedClauses} monolithic`);
    console.log(`  Final Kleene-3 Verdict   : ${safePipelineRes.verdict} (${safePipelineRes.status}), Lingo Seal valid=${safePipelineRes.certificate.lingoSeal.verified}`);

    assert.equal(safePipelineRes.verdict, KLEENE3.CONFIRMED);
    assert.equal(safePipelineRes.status, 'UNSAT');
    assert.deepEqual(
        safePipelineRes.detangleReport.detangledOrder,
        ['Tile0_Mult16x16', 'Tile1_ScaleClamp', 'Tile2_LookupAcc', 'Tile3_ChecksumFooter']
    );
    assert.equal(safePipelineRes.cegarWidenings.length, 1, 'Coarse seam Tile1 -> Tile2 (255 > 200) must trigger exactly 1 selective CEGAR widening');
    assert.equal(safePipelineRes.cegarWidenings[0].leftTileId, 'Tile1_ScaleClamp');
    assert.equal(safePipelineRes.cegarWidenings[0].rightTileId, 'Tile2_LookupAcc');
    assert.equal(safePipelineRes.cegarWidenings[0].abstractClashWitness.clamped_out, 255n);
    assert.equal(safePipelineRes.cegarWidenings[0].resolution, 'SPURIOUS_ABSTRACTION_CLEARED');
    assert.equal(tile0GateEmitCalls, 0, 'Tile0 16x16 multiplier MUST remain 100% SEALED with 0 multiplier gates blasted!');
    assert.ok(
        safePipelineRes.sealedTilesNeverBlasted.includes('Tile0_Mult16x16'),
        'Tile0_Mult16x16 must be listed in sealedTilesNeverBlasted'
    );
    assert.equal(safePipelineRes.certificate.format, COMPOSITIONAL_SMT_CERT_FORMAT);
    assert.equal(safePipelineRes.certificate.lingoSeal.verified, true);
    assert.equal(verifyLingoSeal(safePipelineRes.certificate.lingoSeal.lingoText).valid, true);
    console.log('  -> PASS: Spurious seam clash cleared by widening ONLY Tile1(+)Tile2 while keeping Tile0 multiplier 100% SEALED!\n');

    // -----------------------------------------------------------------------
    // Test 2B: Upsert Genuinely Buggy `Tile2_buggy` (`carry_in` assumes `[0, 1]` when `Tile1` emits `carry_out == 2`)
    // -----------------------------------------------------------------------
    console.log('[Test 2B] Upserting Buggy `Tile2_buggy` (`carry_out == 2` Overflow) -> Exact REFUTED + IEEE 1364 .vcd Trace...');

    const tile2Buggy = createSealedTile({
        id: 'Tile2_LookupAcc_Buggy',
        name: 'Buggy 1-Bit Carry MWN Accumulator (Assumes carry_out in [0, 1])',
        inputs: [
            { name: 'clamped_out', width: 8, range: [0n, 200n] },
            // BUG: Assumes 1-bit carry `[0, 1]`, overlooking `carry_out == 2` when `mult_hi8 > 200`!
            { name: 'carry_out', width: 2, range: [0n, 1n] }
        ],
        outputs: [
            { name: 'acc_out', width: 8, range: [0n, 255n] }
        ],
        preContract: { clamped_out: [0n, 200n], carry_out: [0n, 1n] },
        postContract: { acc_out: [0n, 255n] },
        estimatedInternalCnfClauses: 260,
        evalBigInt: ({ clamped_out, carry_out }) => ({
            // Truncates 2-bit carry to 1 bit `(carry_out & 1n)`, silently dropping carry=2!
            acc_out: clamped_out + (carry_out & 1n) * 16n
        }),
        emitTileGates: (builder, inBits) => {
            const cl = inBits.get('clamped_out');
            const co = inBits.get('carry_out');
            const truncatedCarry = ['0', '0', '0', '0', co[0], '0', '0', '0'];
            return { acc_out: builder.addBits(cl, truncatedCarry, '0').bits };
        }
    });

    const buggyPipelineRes = await verifyCompositionalTileStack({
        designName: 'MWN_DSP_4Tile_Pipeline_BuggyUpsert',
        tiles: [tile0Multiplier, tile1Clamp, tile2Buggy, tile3Footer],
        detangle: true,
        gpuExhaustiveVerifier: tier2GpuVerifierFor24BitMult,
        maxCpuSweepBits: 4
    });

    console.log(`  Verdict                  : ${buggyPipelineRes.verdict} (${buggyPipelineRes.status}) at stage '${buggyPipelineRes.failedStage}'`);
    console.log(`  CEGAR resolution         : ${buggyPipelineRes.cegarWidenings[0]?.resolution}`);
    console.log(`  Concrete counterexample  : mult_hi8=${buggyPipelineRes.counterexampleTrace.busValues.mult_hi8}, clamped_out=${buggyPipelineRes.counterexampleTrace.busValues.clamped_out}, carry_out=${buggyPipelineRes.counterexampleTrace.busValues.carry_out}`);
    console.log(`  Tile0 multiplier blasted?: ${tile0GateEmitCalls} gate-lowering calls (STILL 100% SEALED even during bug refutation!)`);

    assert.equal(buggyPipelineRes.verdict, KLEENE3.REFUTED);
    assert.equal(buggyPipelineRes.status, 'SAT');
    assert.equal(buggyPipelineRes.cegarWidenings.length, 1);
    assert.equal(buggyPipelineRes.cegarWidenings[0].resolution, 'REAL_SEAM_VIOLATION_CONFIRMED');
    assert.equal(tile0GateEmitCalls, 0, 'Tile0 multiplier must still have 0 blasted CNF gates during Tile1(+)Tile2_buggy refutation!');

    const cexBus = buggyPipelineRes.counterexampleTrace.busValues;
    assert.ok(cexBus.mult_hi8 > 200n, `Expected mult_hi8 > 200 to trigger carry_out == 2, got ${cexBus.mult_hi8}`);
    assert.equal(cexBus.clamped_out, 180n, 'Clamped output at mult_hi8 > 200 must be 180');
    assert.equal(cexBus.carry_out, 2n, 'Triggered seam bug must expose exact carry_out == 2');

    // Parse and verify the emitted IEEE 1364 `.vcd` counterexample waveform!
    assert.ok(typeof buggyPipelineRes.vcdWaveform === 'string' && buggyPipelineRes.vcdWaveform.length > 200);
    const parsedBugVcd = parseVCD(buggyPipelineRes.vcdWaveform);
    const finalTime = parsedBugVcd.timeline[parsedBugVcd.timeline.length - 1].time;

    assert.equal(
        parsedBugVcd.getValueAt('Tile1_ScaleClamp.mult_hi8', 20, { asBigInt: true }),
        cexBus.mult_hi8,
        'VCD waveform must record exact mult_hi8 stimulus on Tile1_ScaleClamp'
    );
    assert.equal(
        parsedBugVcd.getValueAt('Tile1_ScaleClamp.carry_out', 20, { asBigInt: true }),
        2n,
        'VCD waveform must record carry_out == 2 (b10) at cycle #20'
    );
    assert.equal(
        parsedBugVcd.getValueAt('Tile2_LookupAcc_Buggy.clamped_out', 30, { asBigInt: true }),
        180n,
        'VCD waveform must record clamped_out == 180 at cycle #30'
    );
    assert.equal(
        parsedBugVcd.getValueAt('seam_violation', 0),
        '0',
        'seam_violation reg must start low (0) at reset #0'
    );
    assert.equal(
        parsedBugVcd.getValueAt('seam_violation', 30),
        '1',
        'seam_violation reg must assert high (1) at failing stage cycle #30'
    );
    assert.ok(finalTime >= 35, 'Multi-cycle VCD must span full pipeline stages with clock edges');
    assert.equal(buggyPipelineRes.certificate.lingoSeal.verified, true);
    console.log('  -> PASS: Real carry_out==2 overflow caught (`REFUTED`), IEEE 1364 .vcd parsed cleanly with exact cycle/wire values!\n');
}

// ---------------------------------------------------------------------------
// Test 3: Algebraic Expander Routing (`GF(2)` XOR + `G-adic` Dixon)
//         & 1 -> 4,096-Bit Inductive Carry-Chain Width Lifting
// ---------------------------------------------------------------------------
{
    console.log('[Test 3A] Algebraic Expander Tile Routing (`GF(2)` Gauss XOR Parity & `G-adic` Hensel-Dixon Rational Conservation)...');

    // 1. High-treewidth 32-variable XOR Parity Expander Miter (`UNSAT` = parity invariant holds, `0` CDCL conflicts!)
    // Sum of two ring-coupled parity covers:
    //   Each variable `x_0..x_31` appears in EVEN number (4) of ring equations `y_i = x_i ^ x_{i+1} ^ x_{i+3} ^ x_{i+7} == 0`,
    //   so `sum_{i=0}^{31} y_i` MUST equal `0 (mod 2)`. Asserting `sum == 1` is an exact Tseitin parity contradiction
    //   that crushes plain resolution CDCL on large expanders, yet collapses in microseconds via `GF(2)` Gauss!
    const xorParityTile = createSealedTile({
        id: 'Tile_GF2_ParityExpander32',
        name: '32-Bit Ring-Expander GF(2) Parity Invariant Tile',
        algebraicClass: ALGEBRAIC_ROUTING_CLASSES.GF2_XOR,
        inputs: [{ name: 'x_bus', width: 32 }],
        outputs: [{ name: 'parity_err', width: 1, range: [0n, 0n] }],
        buildSolverIR: () => {
            const N = 32;
            const vars = [];
            for (let i = 0; i < N; i++) vars.push({ name: `x_${i}`, type: 'bool', role: 'input' });
            for (let i = 0; i < N; i++) vars.push({ name: `y_${i}`, type: 'bool', role: 'internal' });
            const constraints = [];
            for (let i = 0; i < N; i++) {
                // `y_i ^ x_i ^ x_{(i+1)%N} ^ x_{(i+3)%N} ^ x_{(i+7)%N} = 0`
                constraints.push({
                    kind: 'xor_eq',
                    vars: [
                        `y_${i}`,
                        `x_${i}`,
                        `x_${(i + 1) % N}`,
                        `x_${(i + 3) % N}`,
                        `x_${(i + 7) % N}`
                    ],
                    rhs: 0
                });
            }
            // Violation trigger: can `XOR_{i=0..31} y_i == 1`? (Impossible since every `x_j` cancels 4 times!)
            constraints.push({
                kind: 'xor_eq',
                vars: Array.from({ length: N }, (_, i) => `y_${i}`),
                rhs: 1
            });
            return createSolverIR({
                name: 'GF2_RingParityExpander32_Miter',
                vars,
                constraints
            });
        }
    });

    const gf2Rep = await verifyTileIsolated(xorParityTile);
    console.log(`  GF(2) XOR Expander Tile  : verdict=${gf2Rep.verdict} (${gf2Rep.status}), backend=${gf2Rep.backend}, conflicts=${gf2Rep.conflicts}, floatOps=${gf2Rep.floatOps}`);
    assert.equal(gf2Rep.verdict, KLEENE3.CONFIRMED);
    assert.equal(gf2Rep.backend, 'gf2', 'XOR expander tile must route directly to GF(2) Gaussian elimination');
    assert.equal(gf2Rep.conflicts, 0, 'GF(2) Gauss must incur 0 CDCL branching conflicts');
    assert.equal(gf2Rep.floatOps, 0, 'GF(2) Gauss must use 0 floating-point operations');

    // 2. Ill-conditioned / exact Rational Linear Flux-Conservation Tile -> `G-adic` Hensel-Dixon (`0` float drift!)
    // Exact Hilbert-like rational conservation system `A * f = b` whose unique exact solution satisfies conservation
    // (`unsatMeansConfirmed: false` invariant consistency check verifying exact zero-drift rational solution).
    const gadicConservationTile = createSealedTile({
        id: 'Tile_GAdic_FluxConservation',
        name: 'Exact Rational Hilbert/Flux Conservation Tile',
        algebraicClass: ALGEBRAIC_ROUTING_CLASSES.GADIC_DIXON,
        inputs: [{ name: 'flux_in', width: 32 }],
        outputs: [{ name: 'flux_ conserved', width: 1 }],
        buildSolverIR: () => createSolverIR({
            name: 'GAdic_ExactFluxConservation_4x4',
            vars: [
                { name: 'f1', type: 'rational', role: 'output' },
                { name: 'f2', type: 'rational', role: 'output' },
                { name: 'f3', type: 'rational', role: 'output' },
                { name: 'f4', type: 'rational', role: 'output' }
            ],
            constraints: [
                // Exact rational conservation laws (scaled integer-fraction system with non-power-of-two denominators 1/3, 1/7, 1/11, 1/13)
                {
                    kind: 'linear_eq',
                    terms: [
                        { var: 'f1', coeff: { num: 1n, den: 1n } },
                        { var: 'f2', coeff: { num: 1n, den: 2n } },
                        { var: 'f3', coeff: { num: 1n, den: 3n } },
                        { var: 'f4', coeff: { num: 1n, den: 4n } }
                    ],
                    rhs: { num: 25n, den: 12n }
                },
                {
                    kind: 'linear_eq',
                    terms: [
                        { var: 'f1', coeff: { num: 1n, den: 2n } },
                        { var: 'f2', coeff: { num: 1n, den: 3n } },
                        { var: 'f3', coeff: { num: 1n, den: 4n } },
                        { var: 'f4', coeff: { num: 1n, den: 5n } }
                    ],
                    rhs: { num: 77n, den: 60n }
                },
                {
                    kind: 'linear_eq',
                    terms: [
                        { var: 'f1', coeff: { num: 1n, den: 3n } },
                        { var: 'f2', coeff: { num: 1n, den: 4n } },
                        { var: 'f3', coeff: { num: 1n, den: 5n } },
                        { var: 'f4', coeff: { num: 1n, den: 6n } }
                    ],
                    rhs: { num: 19n, den: 20n }
                },
                {
                    kind: 'linear_eq',
                    terms: [
                        { var: 'f1', coeff: { num: 1n, den: 4n } },
                        { var: 'f2', coeff: { num: 1n, den: 5n } },
                        { var: 'f3', coeff: { num: 1n, den: 6n } },
                        { var: 'f4', coeff: { num: 1n, den: 7n } }
                    ],
                    rhs: { num: 319n, den: 420n }
                }
            ],
            metadata: {
                unsatMeansConfirmed: false
            }
        })
    });

    const dixonRep = await verifyTileIsolated(gadicConservationTile);
    console.log(`  G-adic Dixon Tile        : verdict=${dixonRep.verdict}, backend=${dixonRep.backend}, floatOps=${dixonRep.floatOps}, exact witness f1=${dixonRep.witnessAssignment.f1.num}/${dixonRep.witnessAssignment.f1.den}`);
    assert.equal(dixonRep.verdict, KLEENE3.CONFIRMED);
    assert.equal(dixonRep.backend, 'dixon', 'Rational conservation tile must route directly to G-adic Hensel-Dixon');
    assert.equal(dixonRep.floatOps, 0, 'G-adic Hensel-Dixon must execute 0 floating-point operations');
    assert.equal(dixonRep.witnessAssignment.f1.num, 1n);
    assert.equal(dixonRep.witnessAssignment.f1.den, 1n);
    assert.equal(dixonRep.witnessAssignment.f2.num, 1n);
    assert.equal(dixonRep.witnessAssignment.f3.num, 1n);
    assert.equal(dixonRep.witnessAssignment.f4.num, 1n);
    console.log('  -> PASS: Both GF(2) Gauss (0 conflicts) and G-adic Hensel-Dixon (0 float drift on 4x4 Hilbert system) certified!\n');

    // -----------------------------------------------------------------------
    // Test 3B: 1 -> 4,096-Bit Inductive Carry-Chain Width Lifting (512 x 8-Bit MWN Limbs in O(1)!)
    // -----------------------------------------------------------------------
    console.log('[Test 3B] 1 -> 4,096-Bit Inductive Limb-Carry Adder Width Lifting (O(1) Solver Effort + Lingo SHA-256 Seal)...');

    // Build an 8-bit MWN ripple/limb-carry adder tile:
    //   Inputs : `a_limb: 8b`, `b_limb: 8b`, `carry_in: 2b` (inductive invariant `I_carry := carry in [0, 1]`)
    //   Outputs: `sum_limb: 8b`, `carry_out: 2b`
    //   LocalSpec: exact full-width arithmetic identity `a_limb + b_limb + carry_in === sum_limb + 256 * carry_out`!
    const mwn8BitLimbAdderTile = createSealedTile({
        id: 'MWN_LimbAdder8',
        name: '8-Bit MWN Inductive Limb-Carry Adder Stage',
        inputs: [
            { name: 'a_limb', width: 8, range: [0n, 255n] },
            { name: 'b_limb', width: 8, range: [0n, 255n] },
            { name: 'carry_in', width: 2, range: [0n, 1n] }
        ],
        outputs: [
            { name: 'sum_limb', width: 8, range: [0n, 255n] },
            { name: 'carry_out', width: 2, range: [0n, 1n] }
        ],
        preContract: {
            a_limb: [0n, 255n],
            b_limb: [0n, 255n],
            carry_in: [0n, 1n]
        },
        postContract: {
            sum_limb: [0n, 255n],
            carry_out: [0n, 1n]
        },
        localSpec: {
            predicate: ({ a_limb, b_limb, carry_in, sum_limb, carry_out }) =>
                (a_limb + b_limb + carry_in) === (sum_limb + (carry_out << 8n)),
            emitIR: (builder, portBits) => {
                // Verify exact 10-bit reference sum `zext10(a_limb) + zext10(b_limb) + zext10(carry_in)`
                // matches `[sum_limb[0..7], carry_out[0..1]]`!
                const a10 = builder.padBits(portBits.get('a_limb'), 10);
                const b10 = builder.padBits(portBits.get('b_limb'), 10);
                const c10 = builder.padBits(portBits.get('carry_in'), 10);
                const ab10 = builder.addBits(a10, b10, '0').bits;
                const ref10 = builder.addBits(ab10, c10, '0').bits;

                const impl10 = [
                    ...portBits.get('sum_limb').slice(0, 8),
                    ...portBits.get('carry_out').slice(0, 2)
                ];
                return builder.eqBits(ref10, impl10);
            }
        },
        evalBigInt: ({ a_limb, b_limb, carry_in }) => {
            const total = a_limb + b_limb + carry_in;
            return {
                sum_limb: total & 0xffn,
                carry_out: total >> 8n
            };
        },
        emitTileGates: (builder, inBits) => {
            const a = inBits.get('a_limb');
            const b = inBits.get('b_limb');
            const cin = inBits.get('carry_in');
            // 8-bit carry-chain addition seeded with `cin[0]` (plus high bit `cin[1]` folded into carry_out so
            // any hypothetical `cin == 2` would propagate honestly rather than silently disappearing)
            const added = builder.addBits(a, b, cin[0]);
            const cout2 = builder.addBits([added.carryOut, '0'], ['0', cin[1]], '0').bits;
            return {
                sum_limb: added.bits,
                carry_out: cout2
            };
        }
    });

    const lift64 = await verifyInductiveWidthStack({
        limbTile: mwn8BitLimbAdderTile,
        limbWidth: 8,
        targetWidthBits: 64,
        carryInPort: 'carry_in',
        carryOutPort: 'carry_out',
        carryInvariantRange: [0n, 1n],
        initialCarry: 0n
    });
    const lift4096 = await verifyInductiveWidthStack({
        designName: 'MWN_4096Bit_Inductive_Adder',
        limbTile: mwn8BitLimbAdderTile,
        limbWidth: 8,
        targetWidthBits: 4096,
        carryInPort: 'carry_in',
        carryOutPort: 'carry_out',
        carryInvariantRange: [0n, 1n],
        initialCarry: 0n
    });

    console.log(`  Lifted 64-bit   (8 limbs)   : verdict=${lift64.verdict}, solverCalls=${lift64.solverCalls}, wallMs=${lift64.wallMs} ms`);
    console.log(`  Lifted 4096-bit (512 limbs) : verdict=${lift4096.verdict}, solverCalls=${lift4096.solverCalls}, wallMs=${lift4096.wallMs} ms`);
    console.log(`  Lingo SHA-256 CryptoSeal    : ${lift4096.certificate.lingoSeal.sha256} (verified=${lift4096.certificate.lingoSeal.verified})`);

    assert.equal(lift64.verdict, KLEENE3.CONFIRMED);
    assert.equal(lift4096.verdict, KLEENE3.CONFIRMED);
    assert.equal(lift4096.status, 'UNSAT');
    assert.equal(lift4096.numLimbs, 512, '4,096-bit adder must lift across 512 8-bit MWN limbs');
    assert.equal(lift4096.solverCalls, 2, 'O(1) inductive lifting must use exactly 2 solver calls (base + inductive step) independent of N=4096');
    assert.equal(lift64.solverCalls, lift4096.solverCalls, 'Solver call count must be strictly O(1) independent of N (64 vs 4096 bits)');
    assert.equal(lift4096.certificate.lingoSeal.verified, true);
    assert.equal(verifyLingoSeal(lift4096.certificate.lingoSeal.lingoText).valid, true);

    // Sanity check: confirm that a broken carry-chain limb tile (e.g. dropping carry on MSB bit 7) is REFUTED by inductive lifting!
    const brokenLimbAdder = createSealedTile({
        id: 'MWN_LimbAdder8_BrokenMSB',
        inputs: mwn8BitLimbAdderTile.inputs,
        outputs: mwn8BitLimbAdderTile.outputs,
        preContract: mwn8BitLimbAdderTile.preContract.ranges,
        postContract: mwn8BitLimbAdderTile.postContract.ranges,
        localSpec: mwn8BitLimbAdderTile.localSpec,
        evalBigInt: ({ a_limb, b_limb, carry_in }) => {
            const total = a_limb + b_limb + carry_in;
            return {
                sum_limb: total & 0xffn,
                carry_out: 0n // BUG: drops carry_out!
            };
        },
        emitTileGates: (builder, inBits) => {
            const added = builder.addBits(inBits.get('a_limb'), inBits.get('b_limb'), inBits.get('carry_in')[0]);
            return {
                sum_limb: added.bits,
                carry_out: ['0', '0']
            };
        }
    });
    const brokenLift = await verifyInductiveWidthStack({
        limbTile: brokenLimbAdder,
        limbWidth: 8,
        targetWidthBits: 4096
    });
    assert.equal(brokenLift.verdict, KLEENE3.REFUTED, 'Broken limb carry must be REFUTED immediately');
    assert.ok(brokenLift.vcdWaveform && parseVCD(brokenLift.vcdWaveform).signals.length >= 2);
    console.log('  -> PASS: 8-bit limb adder lifted inductively to 4,096 bits (512 limbs) in O(1) time (`2` calls) + Lingo SHA-256 seal verified!\n');
}

console.log('=========================================================================');
console.log(' ALL WAVE 1C TESTS PASSED (EXIT 0)');
console.log('=========================================================================');
