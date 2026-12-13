/**
 * Standalone Verification Suite for Wave 1A (Tier 0):
 *   1. Exact Yosys `write_json` schema ingestion (`foo_inst` with `.A({x,y})`, `.B({y,x})`,
 *      `.C({4'd10, {4{x}}})` + binary & trailing-blank parameter decoding) AND exact topological
 *      AIG `"models"` (`$reduce_and:3U:3`) evaluation & gate lowering.
 *   2. Multi-module Formal SystemVerilog RTL -> `emulateVerilogToYosysJson` -> hierarchical
 *      `TileGraph` extraction (`$mul`, `$add`, `$mux`, `$dff`/`$adff`/`$sdff`, `$assert`,
 *      `$assume`, `$cover` preserved word-level with ZERO bit-blasted multiplier gates) +
 *      `computeSeamCutwidth` + exact multi-cycle `simulateYosysModuleCycles` on a pipelined MAC
 *      + saturating arbiter with formal assertions & VCD generation.
 *   3. `GoldenKernelAxisExtractor` (`extractKernelAxes64`) extracting axes & magic constants from
 *      JS, WGSL, and combinational Verilog kernels and compiling them cleanly to `GoldenProcessSpec`
 *      + `compileSpecToGpuBytecode` + Q43.20 VM execution parity.
 */

import assert from 'node:assert/strict';

import {
    decodeYosysParamValue,
    validateYosysJsonSchema,
    parseYosysJson,
    evaluateYosysAigModel,
    lowerYosysAigModelToGates,
    emulateVerilogToYosysJson,
    extractTileGraphFromYosysJson,
    computeSeamCutwidth,
    simulateYosysModuleCycles
} from '../../deep_learning/GoldenYosysVerilogFrontend.js';

import {
    detectKernelLanguage,
    extractKernelAxes64
} from '../../deep_learning/GoldenKernelAxisExtractor.js';

import {
    compileSpecToGpuBytecode,
    packAxisChannelsQ20Words,
    evaluateDslBytecodeBatchCPU,
    unpackU32PairToQ20,
    q20BigIntToNumber
} from '../../deep_learning/GoldenDslBytecodeWebGPU.js';

function logPass(title, detail = '') {
    console.log(`  [PASS] ${title}${detail ? ` — ${detail}` : ''}`);
}

// ===========================================================================
// Suite 1: Official Yosys Docs `write_json` Specimen & Topological AIG Models
// ===========================================================================
function runSuite1YosysDocsSpecimenAndAigModels() {
    console.log('\n=== Suite 1: Exact Yosys Docs write_json Specimen & $reduce_and:3U:3 AIG Model ===');

    // Exact Yosys manual `write_json` specimen:
    //   module test(x, y);
    //     input x, y;
    //     foo #(.P(42), .Q(1337)) foo_inst (.A({x, y}), .B({y, x}), .C({4'd10, {4{x}}}));
    //   endmodule
    // coupled with a concrete `foo` definition + parameter edge cases (32-bit binary string,
    // plain integer, 4-state xz binary string, and Yosys trailing-blank string disambiguation).
    const yosysDocsSpecimen = {
        creator: 'Yosys 0.45 (git sha1 official-docs-specimen)',
        modules: {
            foo: {
                parameter_default_values: {
                    P: '00000000000000000000000000000001',
                    Q: '00000000000000000000000000000010'
                },
                ports: {
                    A: { direction: 'input', bits: [2, 3] },
                    B: { direction: 'input', bits: [4, 5] },
                    C: { direction: 'input', bits: [6, 7, 8, 9, 10, 11, 12, 13] },
                    Y: { direction: 'output', bits: [14, 15, 16, 17, 18, 19, 20, 21] }
                },
                cells: {
                    $add$foo: {
                        hide_name: 1,
                        type: '$add',
                        parameters: {
                            A_SIGNED: '00000000000000000000000000000000',
                            B_SIGNED: '00000000000000000000000000000000',
                            A_WIDTH: '00000000000000000000000000000010',
                            B_WIDTH: '00000000000000000000000000001000',
                            Y_WIDTH: '00000000000000000000000000001000'
                        },
                        port_directions: { A: 'input', B: 'input', Y: 'output' },
                        connections: {
                            A: [2, 3],
                            B: [6, 7, 8, 9, 10, 11, 12, 13],
                            Y: [22, 23, 24, 25, 26, 27, 28, 29]
                        }
                    },
                    $xor$foo: {
                        hide_name: 1,
                        type: '$xor',
                        parameters: {
                            A_SIGNED: 0,
                            B_SIGNED: 0,
                            A_WIDTH: 8,
                            B_WIDTH: 2,
                            Y_WIDTH: 8
                        },
                        port_directions: { A: 'input', B: 'input', Y: 'output' },
                        connections: {
                            A: [22, 23, 24, 25, 26, 27, 28, 29],
                            B: [4, 5],
                            Y: [14, 15, 16, 17, 18, 19, 20, 21]
                        }
                    }
                },
                netnames: {
                    A: { hide_name: 0, bits: [2, 3], attributes: {} },
                    B: { hide_name: 0, bits: [4, 5], attributes: {} },
                    C: { hide_name: 0, bits: [6, 7, 8, 9, 10, 11, 12, 13], attributes: {} },
                    Y: { hide_name: 0, bits: [14, 15, 16, 17, 18, 19, 20, 21], attributes: {} }
                }
            },
            test: {
                attributes: {
                    top: '00000000000000000000000000000001',
                    string_looks_binary: '0101xz ',
                    empty_string_disambig: ' '
                },
                ports: {
                    x: { direction: 'input', bits: [2] },
                    y: { direction: 'input', bits: [3] },
                    out_y: { direction: 'output', bits: [4, 5, 6, 7, 8, 9, 10, 11] },
                    all_ones: { direction: 'output', bits: [12] }
                },
                cells: {
                    foo_inst: {
                        hide_name: 0,
                        type: 'foo',
                        parameters: {
                            P: '00000000000000000000000000101010',
                            Q: '000000000000000000000000001110010101'
                        },
                        attributes: {
                            tri_mask: '10xz'
                        },
                        port_directions: {
                            A: 'input',
                            B: 'input',
                            C: 'input',
                            Y: 'output'
                        },
                        // Exact Yosys LSB-first bit connections:
                        //   .A({x, y})         -> LSB=y(3), MSB=x(2)         => [3, 2]
                        //   .B({y, x})         -> LSB=x(2), MSB=y(3)         => [2, 3]
                        //   .C({4'd10, {4{x}}})-> LSB..3={4{x}}, 4..7=4'b1010=> [2, 2, 2, 2, "0", "1", "0", "1"]
                        connections: {
                            A: [3, 2],
                            B: [2, 3],
                            C: [2, 2, 2, 2, '0', '1', '0', '1'],
                            Y: [4, 5, 6, 7, 8, 9, 10, 11]
                        }
                    },
                    aig_red_inst: {
                        hide_name: 0,
                        type: '$reduce_and',
                        model: '$reduce_and:3U:3',
                        parameters: {},
                        port_directions: { A: 'input', Y: 'output' },
                        connections: {
                            A: [4, 5, 6],
                            Y: [12]
                        }
                    }
                },
                netnames: {
                    x: { hide_name: 0, bits: [2], attributes: {} },
                    y: { hide_name: 0, bits: [3], attributes: {} },
                    out_y: { hide_name: 0, bits: [4, 5, 6, 7, 8, 9, 10, 11], attributes: {} },
                    all_ones: { hide_name: 0, bits: [12], attributes: {} }
                }
            }
        },
        // Exact verbatim Yosys `write_json -aig` documentation specimen for `$reduce_and:3U:3`!
        models: {
            '$reduce_and:3U:3': [
                /* 0 */ ['port', 'A', 0],
                /* 1 */ ['port', 'A', 1],
                /* 2 */ ['and', 0, 1],
                /* 3 */ ['port', 'A', 2],
                /* 4 */ ['and', 2, 3, 'Y', 0],
                /* 5 */ ['false', 'Y', 1, 'Y', 2]
            ],
            '$custom_nand_const': [
                /* 0 */ ['nport', 'A', 0],
                /* 1 */ ['true', 'T', 0],
                /* 2 */ ['false', 'F', 0],
                /* 3 */ ['nand', 0, 1, 'Y', 0]
            ]
        }
    };

    const schemaValidation = validateYosysJsonSchema(yosysDocsSpecimen);
    assert.equal(schemaValidation.valid, true, `Expected valid schema, got: ${schemaValidation.errors.join('; ')}`);

    const parsed = parseYosysJson(yosysDocsSpecimen);
    assert.equal(parsed.topModule, 'test');
    assert.equal(parsed.modules.test.attributes.top, 1);
    assert.equal(parsed.modules.test.attributes.string_looks_binary, '0101xz');
    assert.equal(parsed.modules.test.attributes.empty_string_disambig, '');
    assert.equal(decodeYosysParamValue('00000000000000000000000000101010'), 42);
    assert.equal(parsed.modules.test.cells.foo_inst.parameters.P, 42);
    assert.equal(parsed.modules.test.cells.foo_inst.parameters.Q, 0b1110010101);
    assert.equal(parsed.modules.test.cells.foo_inst.attributes.tri_mask.kind, 'four_state');
    logPass('Yosys write_json schema & binary/trailing-blank parameter decoder', 'P=42, trailing-space strings & 4-state xz decoded');

    // Exhaustively evaluate `$reduce_and:3U:3` over all 8 values 0..7 + 4-state 'x' propagation
    for (let a = 0; a < 8; a++) {
        const res = evaluateYosysAigModel(parsed, '$reduce_and:3U:3', { A: BigInt(a) });
        const expected = a === 0b111 ? 1n : 0n;
        assert.equal(res.outputs.Y, expected, `AIG $reduce_and:3U:3 mismatch for A=${a}`);
        assert.deepEqual(res.outputBits.Y, [expected === 1n ? '1' : '0', '0', '0']);
    }
    const xZeroRes = evaluateYosysAigModel(parsed, '$reduce_and:3U:3', { A: '1x0' });
    assert.equal(xZeroRes.outputs.Y, 0n, '0 & x must deterministically evaluate to 0 in 4-state AIG');
    const xUnknownRes = evaluateYosysAigModel(parsed, '$reduce_and:3U:3', { A: '1x1' });
    assert.equal(xUnknownRes.outputs.Y, '00x', '1 & x & 1 must propagate x on Y[0] and 0 on Y[1..2] in 4-state AIG');

    // Also test `nport`, `nand`, `true`, `false`
    assert.equal(evaluateYosysAigModel(parsed, '$custom_nand_const', { A: 0n }).outputs.Y, 0n);
    assert.equal(evaluateYosysAigModel(parsed, '$custom_nand_const', { A: 1n }).outputs.Y, 1n);
    assert.equal(evaluateYosysAigModel(parsed, '$custom_nand_const', { A: 1n }).outputs.T, 1n);
    assert.equal(evaluateYosysAigModel(parsed, '$custom_nand_const', { A: 1n }).outputs.F, 0n);

    const lowered = lowerYosysAigModelToGates(parsed.models['$reduce_and:3U:3']);
    assert.equal(lowered.nodeCount, 6);
    assert.equal(lowered.outputs.Y[0], 'n4');
    assert.equal(lowered.outputs.Y[1], 'n5');
    assert.equal(lowered.outputs.Y[2], 'n5');
    logPass('Topological AIG "models" ($reduce_and:3U:3 + nport/nand/true/false)', '8/8 2-state + 4-state X-propagation exact');

    // Simulate all 4 combinations of (x, y) through `test` -> `foo_inst` -> `aig_red_inst`:
    //   A = {x, y} = (x << 1) | y
    //   B = {y, x} = (y << 1) | x
    //   C = {4'd10, {4{x}}} = (10 << 4) | (x ? 15 : 0) = 160 + (x ? 15 : 0)
    //   out_y = (A + C) ^ B
    //   all_ones = &out_y[2:0]
    const stim = [
        { x: 0, y: 0 },
        { x: 0, y: 1 },
        { x: 1, y: 0 },
        { x: 1, y: 1 }
    ];
    const sim = simulateYosysModuleCycles(parsed, stim);
    for (let i = 0; i < stim.length; i++) {
        const x = BigInt(stim[i].x);
        const y = BigInt(stim[i].y);
        const A = (x << 1n) | y;
        const B = (y << 1n) | x;
        const C = 160n | (x === 1n ? 15n : 0n);
        const expOutY = ((A + C) & 0xFFn) ^ B;
        const expAllOnes = (expOutY & 0b111n) === 0b111n ? 1n : 0n;
        assert.equal(sim.cycles[i].ports.out_y, expOutY, `foo_inst out_y mismatch at vector ${i}`);
        assert.equal(sim.cycles[i].ports.all_ones, expAllOnes, `AIG cell all_ones mismatch at vector ${i}`);
    }
    logPass('Hierarchical foo_inst (.A({x,y}), .B({y,x}), .C({4\'d10,{4{x}}})) simulation', '4/4 vectors bit-exact');
}

// ===========================================================================
// Suite 2: Multi-Module Formal SystemVerilog -> Yosys JSON -> TileGraph -> RTL Sim
// ===========================================================================
function runSuite2FormalSystemVerilogMacArbiterPipeline() {
    console.log('\n=== Suite 2: Multi-Module SystemVerilog RTL -> Yosys JSON -> Word-Level TileGraph & Multi-Cycle Sim ===');

    const svSource = `
        module mac_lane #(
            parameter W_IN = 8,
            parameter W_ACC = 20
        ) (
            input  wire                     clk,
            input  wire                     rst,
            input  wire                     en,
            input  wire signed [W_IN-1:0]   a,
            input  wire signed [W_IN-1:0]   b,
            output reg  signed [W_ACC-1:0]  acc
        );
            wire signed [2*W_IN-1:0] prod;
            assign prod = a * b;

            reg signed [2*W_IN-1:0] prod_q;
            always_ff @(posedge clk or posedge rst) begin
                if (rst) begin
                    prod_q <= 16'sd0;
                    acc    <= 20'sd0;
                end else if (en) begin
                    prod_q <= prod;
                    acc    <= acc + prod_q;
                end
            end
        endmodule

        module sat_arbiter #(
            parameter W_ACC = 20,
            parameter signed [W_ACC-1:0] SAT_MAX = 20'sd500,
            parameter signed [W_ACC-1:0] SAT_MIN = -20'sd500
        ) (
            input  wire [1:0]               mode,
            input  wire signed [W_ACC-1:0]  lane0,
            input  wire signed [W_ACC-1:0]  lane1,
            output reg  signed [W_ACC-1:0]  selected,
            output reg  signed [W_ACC-1:0]  clamped,
            output wire                     saturated
        );
            always_comb begin
                case (mode)
                    2'd0: selected = lane0;
                    2'd1: selected = lane1;
                    2'd2: selected = lane0 + lane1;
                    default: selected = lane0 - lane1;
                endcase

                if (selected > SAT_MAX) begin
                    clamped = SAT_MAX;
                end else if (selected < SAT_MIN) begin
                    clamped = SAT_MIN;
                end else begin
                    clamped = selected;
                end
            end

            assign saturated = (selected > SAT_MAX) || (selected < SAT_MIN);
        endmodule

        module pipelined_mac_arbiter_top (
            input  wire                clk,
            input  wire                rst,
            input  wire                en,
            input  wire [1:0]          mode,
            input  wire signed [7:0]   a0,
            input  wire signed [7:0]   b0,
            input  wire signed [7:0]   a1,
            input  wire signed [7:0]   b1,
            output reg  signed [19:0]  y_out,
            output reg                 sat_flag
        );
            wire signed [19:0] acc0;
            wire signed [19:0] acc1;
            wire signed [19:0] arb_sel;
            wire signed [19:0] arb_clamp;
            wire               arb_sat;

            mac_lane #(.W_IN(8), .W_ACC(20)) u_mac0 (
                .clk(clk), .rst(rst), .en(en), .a(a0), .b(b0), .acc(acc0)
            );
            mac_lane #(.W_IN(8), .W_ACC(20)) u_mac1 (
                .clk(clk), .rst(rst), .en(en), .a(a1), .b(b1), .acc(acc1)
            );
            sat_arbiter #(.W_ACC(20)) u_arb (
                .mode(mode), .lane0(acc0), .lane1(acc1),
                .selected(arb_sel), .clamped(arb_clamp), .saturated(arb_sat)
            );

            always_ff @(posedge clk) begin
                if (rst) begin
                    y_out    <= 20'sd0;
                    sat_flag <= 1'b0;
                end else begin
                    y_out    <= arb_clamp;
                    sat_flag <= arb_sat;
                end
            end

            // Formal environment assumption & safety assertions
            assume_valid_inputs: assume(a0 >= -8'sd120 && a0 <= 8'sd120);
            assert_clamp_upper: assert property (@(posedge clk) disable iff (rst) (y_out <= 20'sd500));
            assert_clamp_lower: assert property (@(posedge clk) disable iff (rst) (y_out >= -20'sd500));
            cover_saturation: cover(sat_flag == 1'b1);
        endmodule
    `;

    const yosysJson = emulateVerilogToYosysJson(svSource, { topModule: 'pipelined_mac_arbiter_top' });
    const schemaCheck = validateYosysJsonSchema(yosysJson);
    assert.equal(schemaCheck.valid, true, `Emulated Yosys JSON failed schema check: ${schemaCheck.errors.join('; ')}`);

    assert.ok(yosysJson.modules.mac_lane, 'Expected mac_lane module preserved in hierarchy');
    assert.ok(yosysJson.modules.sat_arbiter, 'Expected sat_arbiter module preserved in hierarchy');
    assert.ok(yosysJson.modules.pipelined_mac_arbiter_top, 'Expected top module');
    logPass('emulateVerilogToYosysJson schema & hierarchy preservation', '3 modules elaborated cleanly');

    // Extract Hierarchical TileGraph and verify 100% word-level cell preservation (ZERO bit-blasted gates!)
    const tileGraph = extractTileGraphFromYosysJson(yosysJson);
    assert.equal(tileGraph.stats.totalBitBlastedPrimitiveGates, 0, 'Must have ZERO bit-blasted primitive gates');
    assert.equal(tileGraph.stats.cellTypeCounts['$mul'], 2, 'Both 8x8 signed multipliers must remain word-level $mul cells');
    assert.ok(tileGraph.stats.cellTypeCounts['$add'] >= 3, 'Expected word-level $add cells preserved');
    assert.ok(tileGraph.stats.cellTypeCounts['$mux'] >= 5, 'Expected procedural if/case lowered to word-level $mux cells');
    assert.ok((tileGraph.stats.cellTypeCounts['$adff'] || 0) >= 4, 'Expected async-reset $adff registers in mac_lane');
    assert.ok((tileGraph.stats.cellTypeCounts['$sdff'] || 0) >= 2, 'Expected sync-reset $sdff registers in top');
    assert.equal(tileGraph.stats.cellTypeCounts['$assert'], 2, 'Expected 2 $assert formal cells');
    assert.equal(tileGraph.stats.cellTypeCounts['$assume'], 1, 'Expected 1 $assume formal cell');
    assert.equal(tileGraph.stats.cellTypeCounts['$cover'], 1, 'Expected 1 $cover formal cell');

    const mac0Tile = tileGraph.tiles.find((t) => t.instanceName === 'u_mac0');
    const arbTile = tileGraph.tiles.find((t) => t.instanceName === 'u_arb');
    assert.ok(mac0Tile && arbTile, 'Expected sealed submodule tiles u_mac0 and u_arb');
    const seamMac0Arb = tileGraph.edges.find(
        (e) => (e.u === mac0Tile.id && e.v === arbTile.id) || (e.v === mac0Tile.id && e.u === arbTile.id)
    );
    assert.ok(seamMac0Arb, 'Expected weighted seam edge connecting u_mac0 -> u_arb');
    assert.equal(seamMac0Arb.weight, 20, 'Seam weight between u_mac0 and u_arb must equal 20-bit acc0 bus width');

    const naturalCw = computeSeamCutwidth(tileGraph);
    const reversedCw = computeSeamCutwidth(tileGraph, tileGraph.tiles.map((t) => t.id).reverse());
    assert.ok(naturalCw.cutwidth >= 20, 'Expected positive seam cutwidth');
    assert.equal(naturalCw.cutwidth, reversedCw.cutwidth, 'Cutwidth is symmetric under full order reversal');
    logPass(
        'Hierarchical TileGraph extraction & Seam Cutwidth cw(pi)',
        `${tileGraph.tiles.length} tiles, ${tileGraph.edges.length} seams, $mul=${tileGraph.stats.cellTypeCounts['$mul']}, blasted=0, cw=${naturalCw.cutwidth}b`
    );

    // Multi-cycle ground-truth RTL simulation against exact JS pipeline reference model!
    const stimulus = [
        { rst: 1, en: 0, mode: 0, a0: 0,   b0: 0,  a1: 0,   b1: 0  }, // cyc 0: reset
        { rst: 0, en: 1, mode: 2, a0: 20,  b0: 15, a1: 10,  b1: 12 }, // cyc 1: prod0=300, prod1=120
        { rst: 0, en: 1, mode: 2, a0: 25,  b0: 12, a1: -10, b1: 8  }, // cyc 2: acc0=300, acc1=120; prod0=300, prod1=-80
        { rst: 0, en: 1, mode: 2, a0: 10,  b0: 5,  a1: 4,   b1: 5  }, // cyc 3: acc0=600, acc1=40 -> sum=640 -> saturates to +500!
        { rst: 0, en: 1, mode: 3, a0: -50, b0: 20, a1: 30,  b1: 10 }, // cyc 4: acc0=650, acc1=60; mode=3 (600-40=560 -> sat +500 in pipe)
        { rst: 0, en: 1, mode: 0, a0: 0,   b0: 0,  a1: 0,   b1: 0  }, // cyc 5: acc0=-350, acc1=360
        { rst: 0, en: 1, mode: 3, a0: 0,   b0: 0,  a1: 0,   b1: 0  }, // cyc 6: mode=3 (-350 - 360 = -710 -> saturates to -500!)
        { rst: 0, en: 0, mode: 3, a0: 0,   b0: 0,  a1: 0,   b1: 0  }  // cyc 7: y_out latches -500, sat_flag=1
    ];

    const sim = simulateYosysModuleCycles(yosysJson, stimulus, { emitVcd: true });

    // Reference cycle-exact architectural state machine
    let refProd0 = 0n, refProd1 = 0n;
    let refAcc0 = 0n, refAcc1 = 0n;
    let refYOut = 0n, refSat = 0n;

    for (let cyc = 0; cyc < stimulus.length; cyc++) {
        const s = stimulus[cyc];
        // Pre-edge combinational arbiter evaluation on current `refAcc0`, `refAcc1`
        let sel;
        if (s.mode === 0) sel = refAcc0;
        else if (s.mode === 1) sel = refAcc1;
        else if (s.mode === 2) sel = refAcc0 + refAcc1;
        else sel = refAcc0 - refAcc1;
        const clamp = sel > 500n ? 500n : (sel < -500n ? -500n : sel);
        const sat = (sel > 500n || sel < -500n) ? 1n : 0n;

        // Clock edge update
        if (s.rst) {
            refProd0 = 0n;
            refProd1 = 0n;
            refAcc0 = 0n;
            refAcc1 = 0n;
            refYOut = 0n;
            refSat = 0n;
        } else {
            refYOut = clamp;
            refSat = sat;
            if (s.en) {
                refAcc0 += refProd0;
                refAcc1 += refProd1;
                refProd0 = BigInt(s.a0) * BigInt(s.b0);
                refProd1 = BigInt(s.a1) * BigInt(s.b1);
            }
        }

        const gotPorts = sim.cycles[cyc].ports;
        assert.equal(gotPorts.y_out, refYOut, `Cycle ${cyc} y_out mismatch: got ${gotPorts.y_out}, expected ${refYOut}`);
        assert.equal(gotPorts.sat_flag, refSat, `Cycle ${cyc} sat_flag mismatch: got ${gotPorts.sat_flag}, expected ${refSat}`);
    }

    assert.equal(sim.formal.assertionsPassed, true, 'All formal clamping assertions must pass across all 8 cycles');
    assert.equal(sim.formal.assumptionsHeld, true, 'All formal input assumptions must hold');
    assert.ok(sim.formal.coverHits.length >= 1, 'Expected cover_saturation property hit when pipeline saturated');
    assert.ok(typeof sim.vcd === 'string' && sim.vcd.includes('$var wire 20') && sim.vcd.includes('#70'), 'Expected valid VCD waveform output');
    logPass(
        'Multi-cycle pipelined MAC + saturating arbiter RTL simulation & formal check',
        `8/8 cycles exact (y_out hit +500 and -500 clamps), ${sim.formal.assertionPassCount} assert checks PASS, ${sim.formal.coverHits.length} cover hits`
    );

    // Negative test: verify `$assert` immediately catches a buggy saturation bound!
    const buggySv = svSource.replace("SAT_MAX = 20'sd500", "SAT_MAX = 20'sd620");
    const buggyJson = emulateVerilogToYosysJson(buggySv, { topModule: 'pipelined_mac_arbiter_top' });
    const buggySim = simulateYosysModuleCycles(buggyJson, stimulus);
    assert.equal(buggySim.formal.assertionsPassed, false, 'Formal $assert must refute buggy SAT_MAX=620 clamp!');
    assert.ok(buggySim.formal.assertionFailures.some((f) => f.cell.includes('assert_clamp_upper')));
    logPass('Formal $assert violation detection on buggy RTL', `Caught ${buggySim.formal.assertionFailures[0].cell} at cycle ${buggySim.formal.assertionFailures[0].cycle}`);
}

// ===========================================================================
// Suite 3: GoldenKernelAxisExtractor (JS, WGSL, Verilog -> 64-Axis QCSP + GPU Bytecode)
// ===========================================================================
function runSuite3KernelAxisExtractor() {
    console.log('\n=== Suite 3: GoldenKernelAxisExtractor (JS, WGSL & Verilog -> GoldenProcessSpec + GPU Bytecode) ===');

    // 1. JavaScript math kernel — both `mode: 'inputs'` and `mode: 'constants'`
    const jsKernel = `
        export function harmonicEnergyDrift(x, y, z) {
            const c0 = 18 * x - 7 * y;
            let energy = Math.abs(c0) + Math.min(z, 42);
            if (x > y) {
                energy = energy + 13;
            } else {
                energy = energy - 5;
            }
            assert(energy >= -1000);
            return energy;
        }
    `;
    assert.equal(detectKernelLanguage(jsKernel), 'javascript');

    const jsInputsExt = extractKernelAxes64(jsKernel, {
        mode: 'inputs',
        defaultBounds: [0, 31],
        numChannels: 32,
        dynamicRange: false
    });
    assert.equal(jsInputsExt.axisCount, 3);
    assert.deepEqual(jsInputsExt.inputAxes.map((a) => a.axisName), ['x', 'y', 'z']);
    assert.equal(jsInputsExt.gpuBytecodeSupported, true);
    assert.ok(jsInputsExt.bytecode && jsInputsExt.bytecode.numInsts > 0);

    // Verify compiled `GoldenProcessSpec` + `GoldenDslBytecodeWebGPU` Q43.20 VM match native JS exactly!
    const nativeJsFn = (x, y, z) => {
        const c0 = 18 * x - 7 * y;
        let energy = Math.abs(c0) + Math.min(z, 42);
        energy = x > y ? energy + 13 : energy - 5;
        return energy;
    };
    const jsBytecode = compileSpecToGpuBytecode(jsInputsExt.spec);
    const jsAxisWords = packAxisChannelsQ20Words(jsInputsExt.spec.axes);
    const testChoices = [
        [10, 4, 25],
        [3, 19, 31],
        [15, 15, 7]
    ];
    const vmOut = evaluateDslBytecodeBatchCPU(jsBytecode, jsAxisWords, testChoices);
    for (let i = 0; i < testChoices.length; i++) {
        const [x, y, z] = testChoices[i];
        const expected = nativeJsFn(x, y, z);
        const specEval = jsInputsExt.spec.evaluate({ x, y, z }, { choices: testChoices[i] });
        const vmScore = q20BigIntToNumber(unpackU32PairToQ20(vmOut, i * 8));
        assert.equal(specEval.primaryScore, expected, `GoldenProcessSpec mismatch on JS kernel vector ${i}`);
        assert.equal(vmScore, expected, `Q43.20 GPU bytecode VM mismatch on JS kernel vector ${i}`);
    }
    logPass('JS kernel -> 64-axis input extraction + GoldenProcessSpec + Q43.20 bytecode parity', '3 axes, 3/3 test vectors bit-exact');

    // JS `mode: 'constants'` extraction (magic literals `18, 7, 42, 13, 5, -1000` lifted onto tunable QCSP axes!)
    const jsConstExt = extractKernelAxes64(jsKernel, {
        mode: 'constants',
        pinnedInputs: { x: 10, y: 4, z: 25 },
        numChannels: 17,
        dynamicRange: true,
        selfTune: true
    });
    assert.equal(jsConstExt.inputAxes.length, 0);
    assert.equal(jsConstExt.constantAxes.length, 6);
    assert.deepEqual(jsConstExt.constantAxes.map((c) => c.originalValue), [18, 7, 42, 13, 5, -1000]);
    assert.equal(jsConstExt.gpuBytecodeSupported, true);
    logPass('JS kernel -> magic constant extraction (mode: "constants")', `Extracted ${jsConstExt.constantAxes.length} tunable constant axes [18, 7, 42, 13, 5, -1000]`);

    // 2. WGSL compute math kernel (`fn kernel(a: u32, b: i32, gain: u32) -> i32`)
    const wgslKernel = `
        @compute
        fn wgslSaturatingMad(a: u32, b: i32, gain: u32) -> i32 {
            let prod: i32 = i32(a) * b + i32(gain << 2u);
            let clamped: i32 = clamp(prod, -128i, 255i);
            let bonus: i32 = select(9i, 27i, clamped > 64i);
            return clamped + bonus;
        }
    `;
    assert.equal(detectKernelLanguage(wgslKernel), 'wgsl');

    const wgslInputsExt = extractKernelAxes64(wgslKernel, {
        mode: 'inputs',
        defaultBounds: [-32, 32],
        numChannels: 32,
        dynamicRange: true
    });
    assert.equal(wgslInputsExt.language, 'wgsl');
    assert.equal(wgslInputsExt.kernelName, 'wgslSaturatingMad');
    assert.equal(wgslInputsExt.axisCount, 3);
    assert.equal(wgslInputsExt.inputAxes[0].bounds[0], 0, 'u32 parameter "a" lower bound must clamp >= 0');
    assert.equal(wgslInputsExt.inputAxes[1].bounds[0], -32, 'i32 parameter "b" preserves signed negative lower bound');
    assert.equal(wgslInputsExt.gpuBytecodeSupported, true);

    const wgslEval = wgslInputsExt.spec.evaluate({ a: 12, b: 6, gain: 5 });
    // prod = 12*6 + (5 << 2) = 72 + 20 = 92; clamped = 92; > 64 => bonus = 27; total = 119
    assert.equal(wgslEval.primaryScore, 119);

    const wgslBothExt = extractKernelAxes64(wgslKernel, { mode: 'both', numChannels: 17 });
    assert.equal(wgslBothExt.inputAxes.length, 3);
    assert.ok(wgslBothExt.constantAxes.length >= 5, 'Expected WGSL literals (2u, -128i, 255i, 9i, 27i, 64i) extracted');
    assert.equal(wgslBothExt.gpuBytecodeSupported, true);
    logPass('WGSL kernel -> 64-axis extractor (inputs + both) + bytecode compilation', `3 typed WGSL params + ${wgslBothExt.constantAxes.length} suffixed WGSL constants`);

    // 3. 64-Axis Full Extended Capacity Stress Test (`extended64` layout!)
    const params40 = Array.from({ length: 40 }, (_, i) => `x${i}`);
    const sum40Js = `function wide64Kernel(${params40.join(', ')}) { return ${params40.map((p, i) => `${(i % 5) + 2} * ${p}`).join(' + ')}; }`;
    const wideExt = extractKernelAxes64(sum40Js, { mode: 'inputs', numChannels: 16 });
    assert.equal(wideExt.axisCount, 40);
    assert.equal(wideExt.spec.layoutMode, 'extended64');
    assert.equal(wideExt.gpuBytecodeSupported, true);
    assert.equal(wideExt.bytecode.numAxes, 40);
    logPass('Extended 64-axis layout stress test (40 free scalar inputs -> extended64 bytecode)', `${wideExt.bytecode.numInsts} VM instructions`);

    // 4. Combinational Verilog module -> 64-axis QCSP spec
    const verilogComb = `
        module comb_blend (
            input wire [7:0] p,
            input wire [7:0] q,
            output wire [15:0] y
        );
            assign y = (p > q) ? (p * 8'd3 + q) : (q * 8'd5 - p);
        endmodule
    `;
    assert.equal(detectKernelLanguage(verilogComb), 'verilog');
    const verilogExt = extractKernelAxes64(verilogComb, { mode: 'inputs', numChannels: 32 });
    assert.equal(verilogExt.axisCount, 2);
    assert.equal(verilogExt.gpuBytecodeSupported, true);
    assert.equal(verilogExt.spec.evaluate({ p: 10, q: 4 }).primaryScore, 34);
    assert.equal(verilogExt.spec.evaluate({ p: 4, q: 10 }).primaryScore, 46);
    logPass('Combinational Verilog module -> GoldenProcessSpec + GPU bytecode', '2 8-bit ports extracted & verified');
    // 5. Exact 64-Axis Ceiling Test (64 free scalar inputs -> extended64 bytecode)
    const params64 = Array.from({ length: 64 }, (_, i) => `p${i}`);
    const sum64Wgsl = `fn full64Wgsl(${params64.map((p) => `${p}: i32`).join(', ')}) -> i32 { return ${params64.join(' + ')}; }`;
    const full64Ext = extractKernelAxes64(sum64Wgsl, { mode: 'inputs', numChannels: 16 });
    assert.equal(full64Ext.axisCount, 64);
    assert.equal(full64Ext.spec.layoutMode, 'extended64');
    assert.equal(full64Ext.gpuBytecodeSupported, true);
    assert.equal(full64Ext.bytecode.numAxes, 64);
    logPass('Full 64-axis WGSL ceiling test (64 typed i32 inputs -> extended64 bytecode)', `${full64Ext.bytecode.numInsts} VM instructions`);
}

// ===========================================================================
// Suite 4: Exhaustive Word-Level Yosys Cell Library Verification ($pmux, shifts, signed arithmetic, reductions)
// ===========================================================================
function runSuite4WordLevelCellLibrary() {
    console.log('\n=== Suite 4: Word-Level Yosys Internal Cell Library ($pmux, $sshr, reductions, $dff/$dlatch) ===');

    // Direct Yosys JSON module exercising `$pmux` (one-hot priority mux), `$sshr` (arithmetic right shift),
    // `$xnor`, `$reduce_xor`, `$neg`, and `$dlatch`
    const cellLibDesign = {
        creator: 'Yosys word-level cell unit suite',
        modules: {
            cell_lib_dut: {
                attributes: { top: 1 },
                ports: {
                    a_s8: { direction: 'input', signed: 1, bits: [2, 3, 4, 5, 6, 7, 8, 9] },
                    sh: { direction: 'input', bits: [10, 11, 12] },
                    sel_oh: { direction: 'input', bits: [13, 14] },
                    latch_en: { direction: 'input', bits: [15] },
                    sshr_out: { direction: 'output', signed: 1, bits: [16, 17, 18, 19, 20, 21, 22, 23] },
                    pmux_out: { direction: 'output', bits: [24, 25, 26, 27] },
                    parity_out: { direction: 'output', bits: [28] },
                    latch_q: { direction: 'output', bits: [29, 30, 31, 32] }
                },
                cells: {
                    u_sshr: {
                        type: '$sshr',
                        parameters: { A_SIGNED: 1, B_SIGNED: 0, A_WIDTH: 8, B_WIDTH: 3, Y_WIDTH: 8 },
                        port_directions: { A: 'input', B: 'input', Y: 'output' },
                        connections: { A: [2, 3, 4, 5, 6, 7, 8, 9], B: [10, 11, 12], Y: [16, 17, 18, 19, 20, 21, 22, 23] }
                    },
                    u_pmux: {
                        type: '$pmux',
                        parameters: { WIDTH: 4, S_WIDTH: 2 },
                        port_directions: { A: 'input', B: 'input', S: 'input', Y: 'output' },
                        connections: {
                            A: ['1', '1', '0', '0'], // default = 4'b0011 = 3
                            // B = { slice1 = 4'b1100 (12), slice0 = 4'b1010 (10) } LSB-first
                            B: ['0', '1', '0', '1', '0', '0', '1', '1'],
                            S: [13, 14],
                            Y: [24, 25, 26, 27]
                        }
                    },
                    u_rxor: {
                        type: '$reduce_xor',
                        parameters: { A_SIGNED: 0, A_WIDTH: 8, Y_WIDTH: 1 },
                        port_directions: { A: 'input', Y: 'output' },
                        connections: { A: [2, 3, 4, 5, 6, 7, 8, 9], Y: [28] }
                    },
                    u_latch: {
                        type: '$dlatch',
                        parameters: { WIDTH: 4, EN_POLARITY: 1 },
                        port_directions: { EN: 'input', D: 'input', Q: 'output' },
                        connections: { EN: [15], D: [24, 25, 26, 27], Q: [29, 30, 31, 32] }
                    }
                },
                netnames: {}
            }
        }
    };

    const sim = simulateYosysModuleCycles(cellLibDesign, [
        { a_s8: -64, sh: 2, sel_oh: 0b00, latch_en: 1 }, // sshr=-16, pmux=3, parity(11000000)=0, latch_q=3
        { a_s8: -64, sh: 3, sel_oh: 0b01, latch_en: 0 }, // sshr=-8,  pmux=10, latch holds 3!
        { a_s8: 0b0101_0100, sh: 1, sel_oh: 0b10, latch_en: 1 } // sshr=42, pmux=12, parity(3 ones)=1, latch_q=12
    ]);

    assert.equal(sim.cycles[0].ports.sshr_out, -16n);
    assert.equal(sim.cycles[0].ports.pmux_out, 3n);
    assert.equal(sim.cycles[0].ports.parity_out, 0n);
    assert.equal(sim.cycles[0].ports.latch_q, 3n);

    assert.equal(sim.cycles[1].ports.sshr_out, -8n);
    assert.equal(sim.cycles[1].ports.pmux_out, 10n);
    assert.equal(sim.cycles[1].ports.latch_q, 3n, '$dlatch must hold previous state when EN=0');

    assert.equal(sim.cycles[2].ports.sshr_out, 42n);
    assert.equal(sim.cycles[2].ports.pmux_out, 12n);
    assert.equal(sim.cycles[2].ports.parity_out, 1n);
    assert.equal(sim.cycles[2].ports.latch_q, 12n, '$dlatch must transparent-update when EN=1');
    logPass('Word-level $sshr, $pmux, $reduce_xor, and $dlatch semantics', '3/3 cycles exact');
}

function main() {
    const t0 = performance.now();
    console.log('Running Wave 1A Verification: GoldenYosysVerilogFrontend & GoldenKernelAxisExtractor...');
    runSuite1YosysDocsSpecimenAndAigModels();
    runSuite2FormalSystemVerilogMacArbiterPipeline();
    runSuite3KernelAxisExtractor();
    runSuite4WordLevelCellLibrary();
    const dt = (performance.now() - t0).toFixed(1);
    console.log(`\nALL WAVE 1A TESTS PASSED (0 errors in ${dt} ms)`);
}

main();
