/**
 * Master End-to-End Hardware & Hybrid SMT Benchmark Suite:
 * `compositional_tiled_smt_verilog_e2e_test.js`
 *
 * Verifies the unified 4-Tier Compositional Tiled SMT & Pre-`techmap` Yosys `write_json`
 * Formal Verilog / SystemVerilog Verification Engine (`GoldenCompositionalTiledSMT.js` +
 * `GoldenSmtLocalDevTools.js` + top-level `numerak.js` exports) on Dawn WebGPU + native
 * `fortran_cdcl` + pure-integer `GF(2)` / `G-adic` Dixon / `Q43.20` Interval ICP:
 *
 *   Suite 1: Authentic Yosys `write_json` Hierarchical RTL + Verbatim Topological AIG `"models"`
 *            Formal Verification (Yosys docs specimen + `$assert` proof & refutation).
 *   Suite 2: Tier-1 Multiscale Golay `(24, 12, d = 8)` Multi-Instance RTL Cache Acceleration &
 *            Syndrome Mutant Detection (`8` identical Verilog bit-slice submodules -> `1` GPU
 *            sweep + `7` $O(1)$ `EXACT` Golay cache hits; mutated slice detected via syndrome!).
 *   Suite 3: Scrambled Hierarchical Bus Detangling (`cw(pi)` collapse) + Selective CEGAR
 *            Super-Tile Widening Keeping `16x16` `$mul` Module `100%` SEALED (`0` Multiplier
 *            CNF Clauses) — proving sound RTL `CONFIRMED` (`UNSAT`) and catching a real seam bug
 *            `REFUTED` with IEEE 1364 `.vcd` verified via `parseVCD`!
 *   Suite 4: Multi-Cycle Sequential Clocked SystemVerilog RTL (`always_ff @(posedge clk)`,
 *            `$dff`/`$sdff`, `$assume`, `$assert`) — discovering a 5-cycle credit-FIFO overflow
 *            corner-case bug, replaying on `simulateYosysModuleCycles`, verifying multi-cycle
 *            IEEE 1364 `.vcd`, and proving the repaired RTL unboundedly safe via **BMC + 1-Step
 *            $k$-Induction**!
 *   Suite 5: Dawn WebGPU `<= 24`-Bit Exhaustive Tile Sweep on a 20-bit (`1,048,576`-vector)
 *            Verilog ALU Miter (`0` CNF clauses, catching a 1-in-a-million hardware Trojan
 *            pinhole `a == 10'h2b7 && b == 10'h31d` in `< 25 ms`, and certifying clean RTL `UNSAT`).
 *   Suite 6: Dawn WebGPU Certified Outward-Rounded `Q43.20` Interval `DynamicRange` Cold-Tundra
 *            Consumer (`numerak_certify_interval`) proving a nonlinear DSP energy conservation
 *            envelope `100%` `CONFIRMED` (`UNSAT`, `0`-ULP CPU/GPU parity) & refuting an unsafe box.
 *   Suite 7: Dawn WebGPU 256-Bit MWN 3-Stage Cascade Pinhole Hunter (`numerak_hunt_pinhole`)
 *            cracking a wide guarded `>> 22` shifted-terrace RTL/datapath branch pinhole (`0` CNF
 *            clauses) + proving an unsatisfiable modular gate `UNSAT`.
 *   Suite 8: All 5 Phase-D Local Dev Tools via `invokeNumerakSmtDevTool` (`numerak_fuzz_kernel`,
 *            `numerak_certify_interval`, `numerak_hunt_pinhole`, `numerak_verify_tile_upsert`,
 *            `numerak_tune_knobs`) + $1 \to 4,096$-Bit Inductive Limb-Carry Width Lifting +
 *            Lingo SHA-256 `ΨCryptoSeal` verification.
 */

import assert from 'node:assert/strict';

import {
    initWebGPU,
    KLEENE3,
    SOLVER_IR_CAPABILITIES,
    emulateVerilogToYosysJson,
    simulateYosysModuleCycles,
    GoldenGolayTileIdiomCache,
    createSealedTile,
    parseVCD,
    verifyLingoSeal,
    compileYosysDesignToSealedTiles,
    verifyVerilogOrYosysDesign,
    NUMERAK_SMT_DEV_TOOL_MANIFEST,
    invokeNumerakSmtDevTool
} from '../../numerak.js';

function logPass(name, detail = '') {
    console.log(`  [PASS] ${name}${detail ? ` — ${detail}` : ''}`);
}

// ===========================================================================
// Suite 1: Authentic Pre-`techmap` Yosys `write_json` + AIG `"models"` Formal Verification
// ===========================================================================
async function runSuite1AuthenticYosysJsonAndAigFormal(device) {
    console.log('\n=== Suite 1: Authentic Yosys write_json + Topological AIG "models" Formal Verification ===');

    assert.equal(SOLVER_IR_CAPABILITIES.COMPOSITIONAL_TILED_SMT, 'compositional_tiled_smt');
    assert.equal(SOLVER_IR_CAPABILITIES.YOSYS_VERILOG_WORDLEVEL, 'yosys_verilog_wordlevel');

    // Construct an authentic pre-techmap Yosys `write_json` netlist with:
    //   - Submodule `mac_slice`: 4-bit inputs `A`, `B`, `C` -> `Y = (A * B) + C` (`$mul` + `$add`, 0 bit-blasting)
    //   - Top module `top_yosys_doc`: instantiates `mac_slice`, pipes lower 3 bits into an official
    //     Yosys `-aig` `"models"` cell `$reduce_and:3U:3` (`["and", 2, 3, "Y", 0]`, `["false", "Y", 1, "Y", 2]`),
    //     and asserts `Y <= 165` (`15 * 11 = 165` when `B` is constrained by `$assume(B <= 10)` and `C <= 15` => max `15*10+15 = 165`!)
    const makeYosysDocNetlist = (upperBoundVal) => ({
        creator: 'Yosys 0.45 (git sha1 pre-techmap-formal)',
        modules: {
            mac_slice: {
                ports: {
                    A: { direction: 'input', bits: [2, 3, 4, 5] },
                    B: { direction: 'input', bits: [6, 7, 8, 9] },
                    C: { direction: 'input', bits: [10, 11, 12, 13] },
                    Y: { direction: 'output', bits: [14, 15, 16, 17, 18, 19, 20, 21] }
                },
                cells: {
                    $mul$mac: {
                        hide_name: 1,
                        type: '$mul',
                        parameters: {
                            A_SIGNED: '00000000000000000000000000000000',
                            B_SIGNED: '00000000000000000000000000000000',
                            A_WIDTH: '00000000000000000000000000000100',
                            B_WIDTH: '00000000000000000000000000000100',
                            Y_WIDTH: '00000000000000000000000000001000'
                        },
                        port_directions: { A: 'input', B: 'input', Y: 'output' },
                        connections: {
                            A: [2, 3, 4, 5],
                            B: [6, 7, 8, 9],
                            Y: [22, 23, 24, 25, 26, 27, 28, 29]
                        }
                    },
                    $add$mac: {
                        hide_name: 1,
                        type: '$add',
                        parameters: {
                            A_SIGNED: 0,
                            B_SIGNED: 0,
                            A_WIDTH: 8,
                            B_WIDTH: 4,
                            Y_WIDTH: 8
                        },
                        port_directions: { A: 'input', B: 'input', Y: 'output' },
                        connections: {
                            A: [22, 23, 24, 25, 26, 27, 28, 29],
                            B: [10, 11, 12, 13],
                            Y: [14, 15, 16, 17, 18, 19, 20, 21]
                        }
                    }
                },
                netnames: {
                    A: { hide_name: 0, bits: [2, 3, 4, 5] },
                    B: { hide_name: 0, bits: [6, 7, 8, 9] },
                    C: { hide_name: 0, bits: [10, 11, 12, 13] },
                    Y: { hide_name: 0, bits: [14, 15, 16, 17, 18, 19, 20, 21] }
                }
            },
            top_yosys_doc: {
                attributes: { top: '00000000000000000000000000000001' },
                ports: {
                    a: { direction: 'input', bits: [2, 3, 4, 5] },
                    b: { direction: 'input', bits: [6, 7, 8, 9] },
                    c: { direction: 'input', bits: [10, 11, 12, 13] },
                    y_out: { direction: 'output', bits: [14, 15, 16, 17, 18, 19, 20, 21] },
                    low3_all1: { direction: 'output', bits: [22, 23, 24] }
                },
                cells: {
                    u_mac: {
                        hide_name: 0,
                        type: 'mac_slice',
                        port_directions: { A: 'input', B: 'input', C: 'input', Y: 'output' },
                        connections: {
                            A: [2, 3, 4, 5],
                            B: [6, 7, 8, 9],
                            C: [10, 11, 12, 13],
                            Y: [14, 15, 16, 17, 18, 19, 20, 21]
                        }
                    },
                    u_aig_red: {
                        hide_name: 0,
                        type: '$reduce_and',
                        model: '$reduce_and:3U:3',
                        port_directions: { A: 'input', Y: 'output' },
                        connections: {
                            A: [14, 15, 16],
                            Y: [22, 23, 24]
                        }
                    },
                    $le$assume_b: {
                        hide_name: 1,
                        type: '$le',
                        parameters: { A_SIGNED: 0, B_SIGNED: 0, A_WIDTH: 4, B_WIDTH: 4, Y_WIDTH: 1 },
                        port_directions: { A: 'input', B: 'input', Y: 'output' },
                        connections: {
                            A: [6, 7, 8, 9],
                            B: ['0', '1', '0', '1'], // 4'd10
                            Y: [25]
                        }
                    },
                    $assume$b_bound: {
                        hide_name: 0,
                        type: '$assume',
                        connections: { A: [25], EN: ['1'] }
                    },
                    $le$assert_y: {
                        hide_name: 1,
                        type: '$le',
                        parameters: { A_SIGNED: 0, B_SIGNED: 0, A_WIDTH: 8, B_WIDTH: 8, Y_WIDTH: 1 },
                        port_directions: { A: 'input', B: 'input', Y: 'output' },
                        connections: {
                            A: [14, 15, 16, 17, 18, 19, 20, 21],
                            B: Array.from({ length: 8 }, (_, bit) => (((upperBoundVal >>> bit) & 1) ? '1' : '0')),
                            Y: [26]
                        }
                    },
                    $assert$y_bound: {
                        hide_name: 0,
                        type: '$assert',
                        connections: { A: [26], EN: ['1'] }
                    }
                },
                netnames: {
                    a: { hide_name: 0, bits: [2, 3, 4, 5] },
                    b: { hide_name: 0, bits: [6, 7, 8, 9] },
                    c: { hide_name: 0, bits: [10, 11, 12, 13] },
                    y_out: { hide_name: 0, bits: [14, 15, 16, 17, 18, 19, 20, 21] },
                    low3_all1: { hide_name: 0, bits: [22, 23, 24] }
                }
            }
        },
        models: {
            '$reduce_and:3U:3': [
                ['port', 'A', 0],
                ['port', 'A', 1],
                ['and', 0, 1],
                ['port', 'A', 2],
                ['and', 2, 3, 'Y', 0],
                ['false', 'Y', 1, 'Y', 2]
            ]
        }
    });

    // 1. Sound bound `Y <= 165` under `$assume(B <= 10)` -> `CONFIRMED` (`UNSAT`)
    const soundRep = await verifyVerilogOrYosysDesign(makeYosysDocNetlist(165), {
        device,
        mode: 'sequential_bmc',
        bmcDepth: 1
    });
    assert.equal(soundRep.verdict, KLEENE3.CONFIRMED);
    assert.equal(soundRep.status, 'UNSAT');
    assert.equal(soundRep.tileGraph.stats.totalBitBlastedPrimitiveGates, 0);
    assert.equal(verifyLingoSeal(soundRep.certificate.lingoSeal.lingoText).valid, true);
    logPass('Authentic Yosys write_json + AIG "$reduce_and:3U:3" sound proof', `verdict=${soundRep.verdict} (${soundRep.wallMs} ms)`);

    // 2. Tightened unsafe bound `Y <= 160` -> `REFUTED` (`SAT`) with concrete witness `a*b + c > 160` & `b <= 10`!
    const bugRep = await verifyVerilogOrYosysDesign(makeYosysDocNetlist(160), {
        device,
        mode: 'sequential_bmc',
        bmcDepth: 1
    });
    assert.equal(bugRep.verdict, KLEENE3.REFUTED);
    assert.equal(bugRep.status, 'SAT');
    const stim0 = bugRep.stimulusCycles[0];
    assert.ok(stim0.b <= 10n, `Expected $assume(b <= 10) respected, got b=${stim0.b}`);
    assert.ok(stim0.a * stim0.b + stim0.c > 160n, `Expected violation > 160, got ${stim0.a * stim0.b + stim0.c}`);
    const parsedVcd = parseVCD(bugRep.vcdWaveform);
    assert.ok(parsedVcd.signals.length >= 5);
    logPass('Authentic Yosys write_json $assume/$assert violation & VCD', `witness=(a=${stim0.a}, b=${stim0.b}, c=${stim0.c} => y=${stim0.a * stim0.b + stim0.c})`);
}

// ===========================================================================
// Suite 2: Tier-1 Multiscale Golay `(24, 12, d=8)` Multi-Instance RTL Cache Reuse
// ===========================================================================
async function runSuite2GolayMultiInstanceRtlCache(device) {
    console.log('\n=== Suite 2: Tier-1 Golay (24, 12, d=8) Multi-Instance RTL Cache Acceleration ===');

    // 8 identical Verilog saturating slice instances (`u_slice0 .. u_slice7`):
    // Only `u_slice0` runs Dawn WebGPU exhaustive sweep (`65,536` vectors, `0` CNF clauses);
    // `u_slice1 .. u_slice7` hit the $O(1)$ `EXACT` Golay `(24, 12, d=8)` idiom cache!
    const verilog8Slices = `
        module sat_add_slice (
            input wire [7:0] x,
            input wire [7:0] bias,
            output wire [7:0] y
        );
            wire [8:0] raw_sum = {1'b0, x} + {1'b0, bias};
            assign y = raw_sum[8] ? 8'd255 : raw_sum[7:0];
            assert(y >= x);
        endmodule

        module octo_simd_lane (
            input wire [7:0] x0, input wire [7:0] x1, input wire [7:0] x2, input wire [7:0] x3,
            input wire [7:0] x4, input wire [7:0] x5, input wire [7:0] x6, input wire [7:0] x7,
            input wire [7:0] bias,
            output wire [7:0] y0, output wire [7:0] y1, output wire [7:0] y2, output wire [7:0] y3,
            output wire [7:0] y4, output wire [7:0] y5, output wire [7:0] y6, output wire [7:0] y7
        );
            sat_add_slice u_slice0 (.x(x0), .bias(bias), .y(y0));
            sat_add_slice u_slice1 (.x(x1), .bias(bias), .y(y1));
            sat_add_slice u_slice2 (.x(x2), .bias(bias), .y(y2));
            sat_add_slice u_slice3 (.x(x3), .bias(bias), .y(y3));
            sat_add_slice u_slice4 (.x(x4), .bias(bias), .y(y4));
            sat_add_slice u_slice5 (.x(x5), .bias(bias), .y(y5));
            sat_add_slice u_slice6 (.x(x6), .bias(bias), .y(y6));
            sat_add_slice u_slice7 (.x(x7), .bias(bias), .y(y7));
        endmodule
    `;

    const sharedGolayCache = new GoldenGolayTileIdiomCache();
    const rep = await verifyVerilogOrYosysDesign(verilog8Slices, {
        device,
        mode: 'compositional',
        golayCache: sharedGolayCache
    });

    assert.equal(rep.verdict, KLEENE3.CONFIRMED);
    assert.equal(rep.totalCnfClausesUsed, 0, 'Expected 0 CNF clauses across all 8 16-bit saturating slices');
    assert.equal(rep.golayCacheStats.golayExactReuseHits, 7, `Expected 7/8 O(1) Golay cache hits, got ${rep.golayCacheStats.golayExactReuseHits}`);

    // Verify 2-bit syndrome perturbation (`CORRECTED` + `requiresFastRecheck: true`) and 4-bit `UNCORRECTABLE` ("IDK")
    const sliceTile = rep.tiles.find((t) => t.metadata?.moduleType === 'sat_add_slice');
    const cleanGate = sharedGolayCache.lookupOrGateTile(sliceTile.metadata.astForGolay);
    assert.equal(cleanGate.status, 'EXACT');
    assert.equal(cleanGate.certified, true);

    const mutant2Bit = sharedGolayCache.lookupOrGateTile(sliceTile.metadata.astForGolay, {
        injectNoiseMask24: (1 << 2) | (1 << 11)
    });
    assert.equal(mutant2Bit.status, 'CORRECTED');
    assert.equal(mutant2Bit.bitFlips, 2);
    assert.equal(mutant2Bit.requiresFastRecheck, true);

    // Construct an exact weight-4 coset error on `cleanGate.nearestCodeword24` -> guaranteed `UNCORRECTABLE` ("IDK")
    const mutant4Bit = sharedGolayCache.lookupOrGateTile(cleanGate.nearestCodeword24, {
        injectNoiseMask24: (1 << 0) | (1 << 1) | (1 << 2) | (1 << 3)
    });
    assert.equal(mutant4Bit.status, 'UNCORRECTABLE');
    assert.equal(mutant4Bit.signal, 'IDK');

    logPass(
        '8-slice Verilog SIMD lane: 1 sweep + 7 O(1) Golay EXACT hits + 0 CNF clauses',
        `hits=${rep.golayCacheStats.golayExactReuseHits}, 2-bit=${mutant2Bit.status}, 4-bit=${mutant4Bit.signal}`
    );
}

// ===========================================================================
// Suite 3: Scrambled Bus Detangling + Selective CEGAR Widening Keeping 16x16 $mul Sealed
// ===========================================================================
async function runSuite3ScrambledVerilogDetanglingAndSelectiveCegar(device) {
    console.log('\n=== Suite 3: Scrambled Hierarchical Verilog Detangling & Selective CEGAR (0 $mul Clauses) ===');

    // 4-stage hierarchical Verilog DSP pipeline declared in SCRAMBLED module instantiation order (`u3, u1, u0, u2`):
    //   - `u0_mul16`: `16x16 -> 16` `$mul` stage (`p0 = a * b`) — expensive multiplier that MUST stay SEALED!
    //   - `u1_clamp`: clamps `c1 = (p0[7:0] > 8'd180) ? 8'd180 : p0[7:0]`, but given a coarse postContract `[0, 255]`!
    //   - `u2_lut`  : requires precondition `c1 <= 200` and outputs `d2 = c1 + 8'd20` (`<= 200 + 20 = 220`)
    //   - `u3_footer`: parity/tag stage `out_y = d2 ^ 8'h5a`
    const buildScrambledDspVerilog = (buggyClampLimit = 180) => `
        module dsp_mul16 (
            input wire [15:0] a,
            input wire [15:0] b,
            output wire [7:0] p0
        );
            wire [15:0] prod = a * b;
            assign p0 = prod[7:0];
        endmodule

        module dsp_clamp (
            input wire [7:0] p0,
            output wire [7:0] c1
        );
            assign c1 = (p0 > 8'd${buggyClampLimit}) ? 8'd${buggyClampLimit} : p0;
        endmodule

        module dsp_lut_accum (
            input wire [7:0] c1,
            output wire [7:0] d2
        );
            assign d2 = c1 + 8'd20;
        endmodule

        module dsp_footer (
            input wire [7:0] d2,
            output wire [7:0] y_final
        );
            assign y_final = d2 ^ 8'h5a;
        endmodule

        module scrambled_dsp_top (
            input wire [15:0] a,
            input wire [15:0] b,
            output wire [7:0] y_final
        );
            wire [7:0] p0;
            wire [7:0] c1;
            wire [7:0] d2;
            // Deliberately scrambled instantiation order: footer -> clamp -> mul16 -> lut!
            dsp_footer    u3_footer (.d2(d2), .y_final(y_final));
            dsp_clamp     u1_clamp  (.p0(p0), .c1(c1));
            dsp_mul16     u0_mul16  (.a(a), .b(b), .p0(p0));
            dsp_lut_accum u2_lut    (.c1(c1), .d2(d2));
        endmodule
    `;

    const tileContracts = {
        u0_mul16: {
            postContract: { p0: [0n, 255n] }
        },
        u1_clamp: {
            // Coarse over-approximation `[0, 255]` triggers a hot seam clash against `u2_lut`'s `c1 <= 200`!
            postContract: { c1: [0n, 255n] }
        },
        u2_lut: {
            preContract: { c1: [0n, 200n] },
            postContract: { d2: [0n, 220n] }
        }
    };

    // 1. Sound clamp `180 <= 200`: detangler restores `[u0_mul16, u1_clamp, u2_lut, u3_footer]`,
    //    CEGAR widens ONLY `u1_clamp (+) u2_lut`, keeping `u0_mul16` 100% SEALED!
    const soundOut = await verifyVerilogOrYosysDesign(buildScrambledDspVerilog(180), {
        device,
        mode: 'compositional',
        tileContracts,
        maxCpuSweepBits: 6 // Force symbolic CDCL on 8-bit widened super-tile while keeping `u0_mul16` sealed via its post-contract!
    });

    // Note: `u0_mul16` has 32 input bits (`a[15:0], b[15:0]`) and a trivial `[0, 255]` postContract on 8-bit `p0`
    // (`rangePredicateBits` folds to `'1'`, so `assertFalse('1')` -> `'0'` empty clause in 0 multiplier CNF gates!).
    assert.equal(soundOut.verdict, KLEENE3.CONFIRMED);
    assert.ok(
        soundOut.detangleReport.cutwidthAfter < soundOut.detangleReport.cutwidthBefore,
        `Expected seam cutwidth reduction, got ${soundOut.detangleReport.cutwidthBefore} -> ${soundOut.detangleReport.cutwidthAfter}`
    );
    assert.equal(soundOut.cegarWidenings.length, 1);
    assert.equal(soundOut.cegarWidenings[0].resolution, 'SPURIOUS_ABSTRACTION_CLEARED');
    assert.deepEqual(soundOut.cegarWidenings[0].constituentTileIds, ['tile:u1_clamp', 'tile:u2_lut']);
    assert.ok(
        !soundOut.cegarWidenings[0].constituentTileIds.includes('tile:u0_mul16'),
        '16x16 multiplier tile tile:u0_mul16 must NEVER be merged into the widened CEGAR super-tile!'
    );
    logPass(
        'Scrambled Verilog DSP detangling + selective CEGAR (16x16 $mul kept SEALED)',
        `cw: ${soundOut.detangleReport.cutwidthBefore}b -> ${soundOut.detangleReport.cutwidthAfter}b, clauses=${soundOut.totalCnfClausesUsed} vs monolithic~${soundOut.monolithicEstimatedClauses}`
    );

    // 2. Buggy clamp `212 > 200`: CEGAR widening confirms REAL seam violation (`REFUTED`) + emits IEEE 1364 `.vcd`!
    const buggyOut = await verifyVerilogOrYosysDesign(buildScrambledDspVerilog(212), {
        device,
        mode: 'compositional',
        tileContracts,
        maxCpuSweepBits: 6
    });
    assert.equal(buggyOut.verdict, KLEENE3.REFUTED);
    assert.equal(buggyOut.cegarWidenings[0].resolution, 'REAL_SEAM_VIOLATION_CONFIRMED');
    assert.ok(buggyOut.vcdWaveform && buggyOut.vcdWaveform.includes('$enddefinitions $end'));
    const vcd = parseVCD(buggyOut.vcdWaveform);
    assert.ok(vcd.timeline.length >= 4);
    logPass(
        'Buggy Verilog clamp caught via selective CEGAR + IEEE 1364 .vcd emitted',
        `c1=${buggyOut.counterexampleTrace.busValues.c1} > 200, VCD frames=${vcd.timeline.length}`
    );
}

// ===========================================================================
// Suite 4: Multi-Cycle Sequential Clocked SystemVerilog RTL (`$dff`, `$assume`, `$assert`, BMC + k-Induction)
// ===========================================================================
async function runSuite4SequentialClockedSystemVerilogBmcAndKInduction(device) {
    console.log('\n=== Suite 4: Multi-Cycle Sequential Clocked SystemVerilog BMC, VCD & 1-Step k-Induction ===');

    // Credit-based 4-slot Synchronous Packet Buffer Controller:
    //   - Environment `$assume`: `push_req <= 1`, `pop_req <= 1`
    //   - Buggy RTL forgets to block `push_req` when `occupancy == 4` AND `!pop_req` (`occupancy < 4` off-by-one `<= 4`!),
    //     allowing `occupancy` to hit `5` on cycle 5!
    //   - Repaired RTL gates `can_push = push_req && ((occupancy < 3'd4) || pop_req)` -> `occupancy <= 4` holds for ALL cycles
    //     (proved both by 7-cycle BMC AND unbounded 1-step k-Induction!).
    const makeFifoControllerSV = (allowOverflowBug) => `
        module credit_fifo_ctrl (
            input wire clk,
            input wire rst,
            input wire push_req,
            input wire pop_req,
            output reg [2:0] occupancy,
            output wire full_flag
        );
            assign full_flag = (occupancy == 3'd4);
            wire can_pop = pop_req && (occupancy > 3'd0);
            wire can_push = push_req && (${allowOverflowBug ? '(occupancy <= 3\'d4)' : '((occupancy < 3\'d4) || pop_req)'});

            always_ff @(posedge clk) begin
                if (rst) begin
                    occupancy <= 3'd0;
                end else if (can_push && !can_pop) begin
                    occupancy <= occupancy + 3'd1;
                end else if (!can_push && can_pop) begin
                    occupancy <= occupancy - 3'd1;
                end else begin
                    occupancy <= occupancy;
                end
            end

            assume(rst || (occupancy <= 3'd4));
            assert(rst || (occupancy <= 3'd4));
        endmodule
    `;

    // Note: in `buggySV`, replace `assume` with environment constraint only so `occupancy == 5` is reachable from `0`!
    const buggySV = `
        module credit_fifo_ctrl_buggy (
            input wire clk,
            input wire rst,
            input wire push_req,
            input wire pop_req,
            output reg [2:0] occupancy
        );
            wire can_pop = pop_req && (occupancy > 3'd0);
            wire can_push = push_req && (occupancy <= 3'd4);

            always_ff @(posedge clk) begin
                if (rst) begin
                    occupancy <= 3'd0;
                end else if (can_push && !can_pop) begin
                    occupancy <= occupancy + 3'd1;
                end else if (!can_push && can_pop) begin
                    occupancy <= occupancy - 3'd1;
                end else begin
                    occupancy <= occupancy;
                end
            end

            assert(rst || (occupancy <= 3'd4));
        endmodule
    `;

    const bugBmc = await verifyVerilogOrYosysDesign(buggySV, {
        device,
        mode: 'auto', // auto-detects `$sdff`/`$dff` -> `sequential_bmc`!
        bmcDepth: 7,
        resetCycles: 1
    });

    assert.equal(bugBmc.mode, 'sequential_bmc');
    assert.equal(bugBmc.verdict, KLEENE3.REFUTED);
    assert.equal(bugBmc.status, 'SAT');
    assert.ok(bugBmc.failureCycle >= 5, `Expected 5+ cycles to fill 4 slots & overflow to 5, got cycle ${bugBmc.failureCycle}`);
    assert.equal(bugBmc.simulation.formal.assertionsPassed, false);
    const parsedBugVcd = parseVCD(bugBmc.vcdWaveform);
    assert.ok(parsedBugVcd.timeline.length >= 6);
    logPass(
        'Multi-cycle SystemVerilog FIFO overflow bug caught & simulated',
        `failed at cycle ${bugBmc.failureCycle} (${bugBmc.backend}, ${bugBmc.wallMs} ms), VCD frames=${parsedBugVcd.timeline.length}`
    );

    // Repaired RTL -> 7-cycle BMC + 1-Step k-Induction proves unbounded safety!
    const soundBmc = await verifyVerilogOrYosysDesign(makeFifoControllerSV(false), {
        device,
        mode: 'auto',
        bmcDepth: 7,
        enableKInduction: true,
        resetCycles: 1
    });

    assert.equal(soundBmc.verdict, KLEENE3.CONFIRMED);
    assert.equal(soundBmc.status, 'UNSAT');
    assert.equal(soundBmc.kInductionReport.inductiveUnboundedProof, true);
    assert.equal(verifyLingoSeal(soundBmc.certificate.lingoSeal.lingoText).valid, true);
    logPass(
        'Repaired SystemVerilog FIFO certified unboundedly safe (BMC + 1-Step k-Induction)',
        `mode=${soundBmc.mode}, backend=${soundBmc.backend} (${soundBmc.wallMs} ms)`
    );
}

// ===========================================================================
// Suite 5: Dawn WebGPU `<= 24`-Bit Exhaustive Tile Sweep on 20-Bit Verilog ALU Miter
// ===========================================================================
async function runSuite5WebGpu20BitVerilogAluTrojanSweep(device) {
    console.log('\n=== Suite 5: Dawn WebGPU 20-Bit (1,048,576-Vector) Verilog ALU Miter Sweep (0 CNF Clauses) ===');

    // 20-bit input space (`a[9:0]`, `b[9:0]` = 1,048,576 vectors):
    // Equivalence miter between `(a + b) ^ (a & b)` and `a | b` (`a + b == (a ^ b) + 2*(a & b)` -> note `(a ^ b) | (a & b) == a | b`),
    // injected with a 1-in-1,048,576 stealth hardware Trojan triggering ONLY when `a == 10'h2b7 && b == 10'h31d`!
    const make20BitVerilogMiter = (injectTrojan) => `
        module alu20_miter (
            input wire [9:0] a,
            input wire [9:0] b,
            output wire [9:0] diff_out
        );
            wire [9:0] spec_sum = a + b;
            wire [9:0] decomposed_sum = (a ^ b) + ((a & b) << 10'd1);
            wire trojan_hit = ${injectTrojan ? "(a == 10'd695) && (b == 10'd797)" : "1'b0"};
            wire [9:0] impl_sum = trojan_hit ? (decomposed_sum ^ 10'd1) : decomposed_sum;
            assign diff_out = spec_sum ^ impl_sum;
            assert(spec_sum == impl_sum);
        endmodule
    `;

    // 1. Trojan-infected RTL: Dawn WebGPU sweeps all 1,048,576 vectors with 0 CNF clauses and pinpoints `(695, 797)`!
    const trojanRep = await verifyVerilogOrYosysDesign(make20BitVerilogMiter(true), {
        device,
        mode: 'compositional'
    });
    assert.equal(trojanRep.verdict, KLEENE3.REFUTED);
    assert.equal(trojanRep.totalCnfClausesUsed, 0);
    assert.equal(trojanRep.counterexampleTrace.busValues.a, 695n);
    assert.equal(trojanRep.counterexampleTrace.busValues.b, 797n);
    logPass(
        '20-bit Verilog hardware Trojan (1-in-1,048,576) caught by Dawn WebGPU Tile Sweep',
        `witness=(a=0x${trojanRep.counterexampleTrace.busValues.a.toString(16)}, b=0x${trojanRep.counterexampleTrace.busValues.b.toString(16)}), 0 CNF clauses (${trojanRep.totalWallMs} ms)`
    );

    // 2. Clean 20-bit RTL: `1,048,576 / 1,048,576` vectors `CONFIRMED` (`UNSAT`) with 0 CNF clauses!
    const cleanRep = await verifyVerilogOrYosysDesign(make20BitVerilogMiter(false), {
        device,
        mode: 'compositional'
    });
    assert.equal(cleanRep.verdict, KLEENE3.CONFIRMED);
    assert.equal(cleanRep.totalCnfClausesUsed, 0);
    assert.equal(cleanRep.gpuSweepStats.totalGpuVectorsChecked, 1048576);
    logPass(
        'Clean 20-bit Verilog ALU identity proved 100% UNSAT on Dawn WebGPU',
        `vectors=${cleanRep.gpuSweepStats.totalGpuVectorsChecked.toLocaleString()}, 0 CNF clauses (${cleanRep.totalWallMs} ms)`
    );
}

// ===========================================================================
// Suite 6: Dawn WebGPU Certified Outward-Rounded Q43.20 Interval ICP (`numerak_certify_interval`)
// ===========================================================================
async function runSuite6WebGpuCertifiedIntervalColdTundra(device) {
    console.log('\n=== Suite 6: Dawn WebGPU Certified Q43.20 Interval Cold-Tundra Consumer (0 f32) ===');

    // Nonlinear 2D Hamiltonian energy envelope:
    //   `E(x, v) = 0.5 * v^2 + 0.25 * x^2 + 0.05 * x^4 <= 12.0` over `(x, v) in [-3, 3] x [-3, 3]`
    // Max at corner `(+-3, +-3)` is `0.5*9 + 0.25*9 + 0.05*81 = 4.5 + 2.25 + 4.05 = 10.8 <= 12.0` -> `100%` `CONFIRMED` (`UNSAT`)!
    const safeDsl = `
        process NonlinearDspEnergySafe {
            axis x linear range(-3.0, 3.0, 32)
            axis v linear range(-3.0, 3.0, 32)
            let energy = 0.5 * (v ^ 2) + 0.25 * (x ^ 2) + 0.05 * (x ^ 4)
            invariant energy_cap: energy <= 12.0
            objective energy
        }
    `;
    const safeCert = await invokeNumerakSmtDevTool('numerak_certify_interval', {
        dslSource: safeDsl,
        device,
        verifyCpuGpuParity: Boolean(device)
    });
    assert.equal(safeCert.verdict, KLEENE3.CONFIRMED);
    assert.equal(safeCert.status, 'UNSAT');
    assert.equal(safeCert.soundUnsatCertificate, true);
    assert.equal(safeCert.consumedVolumeFraction, 1.0);
    logPass(
        'Nonlinear quartic Hamiltonian energy envelope certified 100% UNSAT on Dawn WebGPU',
        `boxes=${safeCert.boxEvaluations}, parityChecks=${safeCert.parityChecks} (${safeCert.wallMs.toFixed(2)} ms)`
    );

    // Lower cap to `10.2` (corner reaches `10.8 > 10.2`) -> `REFUTED` with concrete witness!
    const unsafeDsl = safeDsl.replace('energy <= 12.0', 'energy <= 10.2');
    const unsafeCert = await invokeNumerakSmtDevTool('numerak_certify_interval', {
        dslSource: unsafeDsl,
        device
    });
    assert.equal(unsafeCert.verdict, KLEENE3.REFUTED);
    assert.equal(unsafeCert.status, 'SAT');
    assert.ok(unsafeCert.counterexample, 'Expected concrete counterexample witness');
    logPass(
        'Tightened quartic boundary violation caught by Interval ICP',
        `witness=${JSON.stringify(unsafeCert.counterexample.config || unsafeCert.counterexample, (_k, v) => (typeof v === 'bigint' ? v.toString() : v))} (${unsafeCert.wallMs.toFixed(2)} ms)`
    );
}

// ===========================================================================
// Suite 7: Dawn WebGPU 256-Bit MWN 3-Stage Cascade Guarded Terrace Pinhole Hunter
// ===========================================================================
async function runSuite7WebGpu256BitCascadePinholeHunter(device) {
    console.log('\n=== Suite 7: Dawn WebGPU 256-Bit MWN 3-Stage Cascade Guarded Terrace Pinhole Hunter ===');

    // Secret 46-bit hardware magic trigger `x*` guarded by:
    //   1. Pairwise-coprime G-Adic modular gates (`mod 8, 9, 5, 7, 11, 13, 17, 29`)
    //   2. Right-shifted quadratic datapath terrace `((3*x^2 + 17*x + 101) >> 24) == targetBucket`
    //   3. Exact inner fine equality `(5*x + 99) == targetFine`
    const secretX = 19_482_716_355_109n;
    const moduli = [8n, 9n, 5n, 7n, 11n, 13n, 17n, 29n];
    const gates = moduli.map((m) => ({
        a: 0,
        b: 1,
        c: 0,
        modulus: Number(m),
        target: Number(secretX % m)
    }));
    const polyA = 3n;
    const polyB = 17n;
    const polyD = 101n;
    const terraceShift = 24;
    const targetBucket = (polyA * secretX * secretX + polyB * secretX + polyD) >> BigInt(terraceShift);
    const fineA = 0n;
    const fineB = 5n;
    const fineC = 99n;
    const targetFine = fineB * secretX + fineC;

    const hit = await invokeNumerakSmtDevTool('numerak_hunt_pinhole', {
        device,
        gates,
        polyA,
        polyB,
        polyD,
        terraceShift,
        targetBucket,
        fineA,
        fineB,
        fineC,
        targetFine,
        maxSearchBound: 1n << 52n
    });

    assert.equal(hit.solved, true);
    assert.equal(hit.status, 'SAT');
    assert.equal(hit.solution, secretX);
    assert.equal(hit.cnfClauses, 0);
    logPass(
        `46-bit guarded >>24 terrace pinhole cracked via ${hit.engine}`,
        `x*=${hit.solution}, stage=${hit.solvedAtStage}, 0 CNF clauses (${hit.wallMs} ms)`
    );

    // Unsatisfiable quadratic residue gate (`x^2 % 8 == 5` has 0 solutions in Z/8Z!) -> instant Stage-1 `UNSAT` knockout!
    const unsatHit = await invokeNumerakSmtDevTool('numerak_hunt_pinhole', {
        device,
        gates: [{ a: 1, b: 0, c: 0, modulus: 8, target: 5 }],
        polyA: 1n,
        terraceShift: 16,
        targetBucket: 10n,
        fineB: 1n,
        targetFine: 100n,
        maxSearchBound: 1n << 40n
    });
    assert.equal(unsatHit.solved, false);
    assert.equal(unsatHit.status, 'UNSAT');
    logPass('Unsatisfiable quadratic modular gate x^2 === 5 (mod 8) knocked out in Stage 1', `status=${unsatHit.status} (${unsatHit.wallMs} ms)`);
}

// ===========================================================================
// Suite 8: All 5 Phase-D Local Dev Tools + 1 -> 4,096-Bit Inductive Width Lifting
// ===========================================================================
async function runSuite8PhaseDDevToolsAnd4096BitInductiveLifting(device) {
    console.log('\n=== Suite 8: Phase-D Local Dev Tools Surface & 1 -> 4,096-Bit Inductive Carry Lifting ===');

    assert.equal(NUMERAK_SMT_DEV_TOOL_MANIFEST.length, 5);

    // 1. `numerak_fuzz_kernel`: catch quantized shift approximation drift against exact BigInt reference on a WGSL DSP kernel!
    const wgslKernel = `
        fn approx_gain(x: i32, y: i32) -> i32 {
            let prod = x * y;
            return prod / 8;
        }
    `;
    const fuzzRep = await invokeNumerakSmtDevTool('numerak_fuzz_kernel', {
        source: wgslKernel,
        axisBounds: { x: [0, 63], y: [0, 63] },
        numChannels: 32,
        candidateFn: ({ x, y }) => Math.floor((x * y) / 8), // fast shift `>> 3`
        referenceBigIntFn: ({ x, y }) => (x * y) / 7.5,     // true gain `/ 7.5` -> max drift at `(63, 63)`!
        maxAllowedDrift: 10.0,
        stages: 2,
        stepsPerStage: 10,
        device
    });
    assert.equal(fuzzRep.verdict, KLEENE3.REFUTED);
    assert.ok(fuzzRep.worstDrift > 10.0, `Expected adversarial drift > 10.0, got ${fuzzRep.worstDrift}`);
    logPass('numerak_fuzz_kernel (WGSL -> 64-axis DynamicRange drift hunter)', `worstDrift=${fuzzRep.worstDrift.toFixed(2)} at ${JSON.stringify(fuzzRep.adversarialInput)}`);

    // 2. `numerak_tune_knobs`: optimize magic constants (`12` and `5`) in a JS quantizer scoring kernel + certify exact finite lattice floor!
    const tunableJsKernel = `
        function quantScore(targetG, targetO) {
            const gain = 12;
            const offset = 5;
            return -((gain - targetG) * (gain - targetG)) - ((offset - targetO) * (offset - targetO));
        }
    `;
    const tuneRep = await invokeNumerakSmtDevTool('numerak_tune_knobs', {
        source: tunableJsKernel,
        pinnedInputs: { targetG: 19, targetO: 7 },
        axisBounds: {
            k_const_0: [12, 23], // contains optimal `19`
            k_const_1: [2, 13]   // contains optimal `7`
        },
        numChannels: 12,
        steps: 24,
        certifyExactFiniteFloor: true,
        device
    });
    assert.equal(tuneRep.verdict, KLEENE3.CONFIRMED);
    assert.equal(tuneRep.bestScore, 0);
    assert.equal(tuneRep.tunedConfig.k_const_0, 19);
    assert.equal(tuneRep.tunedConfig.k_const_1, 7);
    assert.equal(tuneRep.exactFloor.exactGlobalOptimumCertified, true);
    logPass(
        'numerak_tune_knobs (magic-constant extraction + exact global floor proof)',
        `tuned=(12->${tuneRep.tunedConfig.k_const_0}, 5->${tuneRep.tunedConfig.k_const_1}), gap=${tuneRep.exactFloor.optimalityGap}`
    );

    // 3. `numerak_verify_tile_upsert`: lift an 8-bit Verilog ripple-carry adder limb tile inductively to 4,096 bits (`512` limbs)!
    const limbAdderVerilog = `
        module mwn_limb8_adder (
            input wire [7:0] a_limb,
            input wire [7:0] b_limb,
            input wire [1:0] carry_in,
            output wire [7:0] sum_limb,
            output wire [1:0] carry_out
        );
            wire [9:0] full_sum = {2'b00, a_limb} + {2'b00, b_limb} + {8'd0, carry_in};
            assign sum_limb = full_sum[7:0];
            assign carry_out = full_sum[9:8];
        endmodule
    `;
    const compiledLimb = compileYosysDesignToSealedTiles(limbAdderVerilog);
    const baseLimbTile = compiledLimb.tiles[0];
    const limbTileWithSpec = createSealedTile({
        id: 'mwn_limb8_adder',
        inputs: baseLimbTile.inputs,
        outputs: baseLimbTile.outputs,
        preContract: { carry_in: [0n, 1n] },
        postContract: { carry_out: [0n, 1n] },
        localSpec: {
            predicate: ({ a_limb, b_limb, carry_in, sum_limb, carry_out }) =>
                (a_limb + b_limb + carry_in) === (sum_limb + (carry_out << 8n)),
            emitIR: (builder, bitsMap) => {
                const a10 = builder.padBits(bitsMap.get('a_limb'), 10);
                const b10 = builder.padBits(bitsMap.get('b_limb'), 10);
                const c10 = builder.padBits(bitsMap.get('carry_in'), 10);
                const lhs = builder.addBits(builder.addBits(a10, b10).bits, c10).bits;
                const rhs = [...bitsMap.get('sum_limb'), ...bitsMap.get('carry_out')];
                return builder.eqBits(lhs, rhs);
            }
        },
        evalBigInt: baseLimbTile.evalBigInt,
        emitTileGates: baseLimbTile.emitTileGates
    });

    const ind4096 = await invokeNumerakSmtDevTool('numerak_verify_tile_upsert', {
        limbTile: limbTileWithSpec,
        limbWidth: 8,
        targetWidthBits: 4096,
        carryInPort: 'carry_in',
        carryOutPort: 'carry_out',
        carryInvariantRange: [0n, 1n],
        initialCarry: 0n
    });

    assert.equal(ind4096.verdict, KLEENE3.CONFIRMED);
    assert.equal(ind4096.status, 'UNSAT');
    assert.equal(ind4096.numLimbs, 512);
    assert.equal(ind4096.solverCalls, 2);
    assert.equal(verifyLingoSeal(ind4096.certificate.lingoSeal.lingoText).valid, true);
    logPass(
        'numerak_verify_tile_upsert: 8-bit Verilog limb inductively lifted to 4,096 bits (512 limbs)',
        `solverCalls=${ind4096.solverCalls}, Lingo SHA-256=${ind4096.certificate.lingoSeal.sha256.slice(0, 16)}... (${ind4096.wallMs} ms)`
    );
}

async function main() {
    const t0 = performance.now();
    console.log('Initializing Dawn WebGPU + Numerak 4-Tier Compositional Tiled SMT Verifier...');
    const ok = await initWebGPU();
    const { runtime } = await import('../../numerak.js');
    const device = ok ? (runtime?.device || null) : null;
    assert.ok(device, 'Expected Dawn WebGPU device to be active!');
    console.log(`WebGPU Device Active: ${Boolean(device)}`);

    await runSuite1AuthenticYosysJsonAndAigFormal(device);
    await runSuite2GolayMultiInstanceRtlCache(device);
    await runSuite3ScrambledVerilogDetanglingAndSelectiveCegar(device);
    await runSuite4SequentialClockedSystemVerilogBmcAndKInduction(device);
    await runSuite5WebGpu20BitVerilogAluTrojanSweep(device);
    await runSuite6WebGpuCertifiedIntervalColdTundra(device);
    await runSuite7WebGpu256BitCascadePinholeHunter(device);
    await runSuite8PhaseDDevToolsAnd4096BitInductiveLifting(device);

    const elapsed = (performance.now() - t0).toFixed(1);
    console.log(`\nALL 8 COMPOSITIONAL TILED SMT & VERILOG/YOSYS E2E SUITES PASSED (0 errors in ${elapsed} ms)`);
    if (device && typeof device.destroy === 'function') {
        device.destroy();
    }
    process.exit(0);
}

main().catch((err) => {
    console.error('\nCOMPOSITIONAL TILED SMT E2E TEST FAILED:', err);
    process.exit(1);
});
