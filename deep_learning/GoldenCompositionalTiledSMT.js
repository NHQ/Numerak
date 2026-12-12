/**
 * GoldenCompositionalTiledSMT.js — Unified 4-Tier Compositional Tiled SMT & Formal
 * Verilog / SystemVerilog (Pre-`techmap` Yosys `write_json`) Hybrid Verification Orchestrator.
 *
 * Bridges:
 *   - Tier 0 (`GoldenYosysVerilogFrontend.js` + `GoldenTileDetanglerAndUpsert.js`):
 *       Pre-`techmap` Yosys `write_json` ingestion, native Formal Verilog-2005 / SystemVerilog-2012
 *       emulation (`0` bit-blasting at ingest), hierarchical `TileGraph` `G_T = (V_T, E_T, w)`,
 *       and Parastichy / Chiral Portal Sheet DP + Pure-Int VIG Seam-Cutwidth `cw(pi)` Detangling.
 *   - Tier 1 (`GoldenMultiscaleGolayTileCache.js`):
 *       Multiscale Unispace Hadamard (`fwhtInt32`) + 2-pass `GoldenBoltzmann` + Extended Binary
 *       Golay `(24, 12, d = 8)` Tile Idiom Cache (`EXACT` `0` flips = $O(1)$ multi-instance reuse,
 *       `CORRECTED` `1..3` flips = syndrome-repaired fast re-check, `UNCORRECTABLE` `>= 4` flips =
 *       honest `"IDK"` escalation).
 *   - Tier 2 (`GoldenIntervalAndTileSweepWebGPU.js` + `math/GoldenCascadePinholeHunter.js`):
 *       1. `<= 24`-bit Combinational Exhaustive WebGPU Tile Sweep (`verifyTileExhaustiveGPU`,
 *          `0` CNF bit-blasting, `100%` exact `UNSAT` / `1-in-2^24` pinhole `SAT` witness).
 *       2. Outward-Rounded Pure-Integer `Q43.20` Certified Interval `DynamicRange` ICP
 *          (`certifyNonlinearInvariantIntervalICP`, `0` `f32`, cold-tundra consumer).
 *       3. 256-Bit MWN 3-Stage Cascade Pinhole Hunter (`GoldenCascadePinholeWebGPU` /
 *          `solveCascadeBranchPinhole`: G-Adic Cold-Spot Knockout -> Gloat Octaves -> Base-H_i).
 *   - Tier 3 (`GoldenTileDetanglerAndUpsert.js` + `GoldenSolverIR.js` + `GoldenVerilogVcdAndCert.js`):
 *       Compositional Dynamic Tile-Upsert Assume-Guarantee CEGAR (`Q_A^post <= P_B^pre`, selective
 *       super-tile widening `T_AB = T_A (+) T_B` keeping unrelated wide `$mul` tiles 100% SEALED),
 *       Sequential Clocked Multi-Cycle Tiled BMC & 1-Step $k$-Induction over `$dff`/`$adff`/`$sdff`,
 *       $1 \to N$ Inductive Carry-Chain Width Lifting, `BandCDCL_Gloat252` / native `fortran_cdcl`
 *       + `GF(2)` Gauss + `G-adic` Dixon, authentic IEEE 1364-2001 `.vcd` counterexample waveforms,
 *       and Lingo SHA-256-sealed `KLEENE3` hardware certificates.
 *
 * 100% self-contained inside Numerak: zero external SAT solvers, zero SMT-LIB2 on the hot path,
 * and zero floating-point arithmetic in any SAT / interval / GPU verification loop.
 */

import { KLEENE3 } from './GoldenCapabilities.js';
import {
    createSolverIR,
    solveGoldenIR,
    sealResultToLingo,
    verifyLingoSeal,
    SOLVER_IR_CAPABILITIES
} from './GoldenSolverIR.js';
import {
    YOSYS_FRONTEND_FORMAT,
    parseYosysJson,
    emulateVerilogToYosysJson,
    extractTileGraphFromYosysJson,
    evaluateYosysWordCell,
    lowerYosysAigModelToGates,
    simulateYosysModuleCycles,
    decodeYosysParamValue
} from './GoldenYosysVerilogFrontend.js';
import {
    GoldenGolayTileIdiomCache,
    TILE_LANDSCAPE_CLASS
} from './GoldenMultiscaleGolayTileCache.js';
import {
    TILE_SWEEP_MAX_INPUT_BITS,
    compileWordLevelTileToGpuBytecode,
    verifyTileExhaustiveGPU,
    verifyTileExhaustiveCPU
} from './GoldenIntervalAndTileSweepWebGPU.js';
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
} from './GoldenTileDetanglerAndUpsert.js';
import {
    emitCounterexampleVCD,
    parseVCD,
    buildKleene3HardwareCertificate
} from './GoldenVerilogVcdAndCert.js';

export const COMPOSITIONAL_TILED_SMT_FORMAT = 'numerak-compositional-tiled-smt-v1';

// ---------------------------------------------------------------------------
// 1. Extended Yosys Cell Lowering Helpers (Bit-Exact Word-Level -> Gates & GPU Ops)
// ---------------------------------------------------------------------------

function asInt(params, key, fallback = 0) {
    if (!params || !(key in params)) return fallback;
    const v = params[key];
    if (typeof v === 'number') return v | 0;
    if (typeof v === 'bigint') return Number(v);
    if (typeof v === 'boolean') return v ? 1 : 0;
    if (typeof v === 'string' && /^[01]+$/.test(v)) return Number(BigInt(`0b${v}`));
    const n = Number(v);
    return Number.isFinite(n) ? (n | 0) : fallback;
}

function asBool(params, key, fallback = false) {
    return asInt(params, key, fallback ? 1 : 0) !== 0;
}

function maskBig(w) {
    return w <= 0 ? 0n : ((1n << BigInt(w)) - 1n);
}

function extendGateBits(bits, targetWidth, isSigned) {
    const w = Math.max(1, targetWidth | 0);
    if (bits.length >= w) return bits.slice(0, w);
    const fill = (isSigned && bits.length > 0) ? bits[bits.length - 1] : '0';
    const out = [...bits];
    while (out.length < w) out.push(fill);
    return out;
}

function sltGateBits(builder, aBits, bBits) {
    const w = Math.max(aBits.length, bBits.length);
    const pa = extendGateBits(aBits, w, true);
    const pb = extendGateBits(bBits, w, true);
    // Flip sign bit (MSB) of both operands and reuse unsigned `<`!
    const fa = [...pa];
    const fb = [...pb];
    fa[w - 1] = builder.gate('not', [pa[w - 1]], 'sflip_a');
    fb[w - 1] = builder.gate('not', [pb[w - 1]], 'sflip_b');
    return builder.ultBits(fa, fb);
}

function sleGateBits(builder, aBits, bBits) {
    return builder.gate('not', [sltGateBits(builder, bBits, aBits)], 'sle');
}

function shiftBarrelGateBits(builder, aBits, bBits, outWidth, mode = 'shl', aSigned = false) {
    const w = Math.max(1, outWidth | 0);
    const calcW = Math.max(w, aBits.length);
    let cur = extendGateBits(aBits, calcW, mode === 'sshr' ? aSigned : (mode === 'shl' ? aSigned : false));
    const fillBit = (mode === 'sshr' && aSigned && cur.length > 0) ? cur[cur.length - 1] : '0';

    const maxStages = Math.min(bBits.length, 12);
    for (let s = 0; s < maxStages; s++) {
        const shiftAmt = 1 << s;
        const sel = bBits[s];
        const shifted = new Array(calcW);
        for (let i = 0; i < calcW; i++) {
            if (mode === 'shl') {
                shifted[i] = (i >= shiftAmt) ? cur[i - shiftAmt] : '0';
            } else {
                shifted[i] = (i + shiftAmt < calcW) ? cur[i + shiftAmt] : fillBit;
            }
        }
        cur = builder.muxBits(sel, shifted, cur);
    }

    // If any higher bit of shift amount `bBits[maxStages..]` is 1, saturate to all `fillBit` (or `'0'` for `shl`)
    if (bBits.length > maxStages) {
        const highBits = bBits.slice(maxStages);
        const anyHigh = highBits.length === 1 ? highBits[0] : builder.gate('or', highBits, 'sh_ovf');
        const satVec = new Array(calcW).fill(mode === 'shl' ? '0' : fillBit);
        cur = builder.muxBits(anyHigh, satVec, cur);
    }

    return cur.slice(0, w);
}

function signedMulGateBits(builder, aBits, bBits, yWidth, bothSigned) {
    const w = Math.max(1, yWidth | 0);
    if (!bothSigned) {
        const extA = extendGateBits(aBits, Math.max(aBits.length, w), false);
        const extB = extendGateBits(bBits, Math.max(bBits.length, w), false);
        return builder.mulBits(extA, extB, w).slice(0, w);
    }
    // Two's-complement modulo 2^w product is bit-identical to unsigned product after sign-extending both operands to `w`!
    const calcW = Math.max(w, aBits.length, bBits.length);
    const extA = extendGateBits(aBits, calcW, true);
    const extB = extendGateBits(bBits, calcW, true);
    return builder.mulBits(extA, extB, calcW).slice(0, w);
}

/**
 * Lowers a single Yosys combinational cell (or AIG `"models"` cell or submodule recursively)
 * into `TileBitVectorBuilder` gate wires.
 */
function emitYosysCellToBuilder(cell, readConnBits, writeConnBits, builder, parsedDesign) {
    const t = cell.type;
    const p = cell.parameters || {};
    const aSigned = asBool(p, 'A_SIGNED', false);
    const bSigned = asBool(p, 'B_SIGNED', false);
    const bothSigned = aSigned && bSigned;

    // 1. Hierarchical Submodule Cell -> inline recursively when lowering a tile/super-tile cone
    if (cell.isSubmodule && parsedDesign?.modules?.[t]) {
        const subMod = parsedDesign.modules[t];
        const subBitMap = new Map();
        for (const [cpName, cpBits] of Object.entries(cell.connections)) {
            const pDef = subMod.ports[cpName];
            if (!pDef) continue;
            const dir = cell.portDirections?.[cpName] || pDef.direction;
            if (dir === 'input' || dir === 'inout') {
                const parentBits = readConnBits(cpBits);
                for (let i = 0; i < pDef.bits.length; i++) {
                    const sb = pDef.bits[i];
                    if (typeof sb === 'number') {
                        subBitMap.set(sb, i < parentBits.length ? parentBits[i] : '0');
                    }
                }
            }
        }
        const subAsserts = [];
        const subAssumes = [];
        emitCombinationalModuleConeGates(subMod, subBitMap, builder, parsedDesign, subAsserts, subAssumes);
        for (const [cpName, cpBits] of Object.entries(cell.connections)) {
            const pDef = subMod.ports[cpName];
            if (!pDef) continue;
            const dir = cell.portDirections?.[cpName] || pDef.direction;
            if (dir === 'output' || dir === 'inout') {
                const subOut = pDef.bits.map((sb) => (typeof sb === 'string' ? (sb === '1' ? '1' : '0') : (subBitMap.get(sb) ?? '0')));
                writeConnBits(cpBits, subOut);
            }
        }
        return { asserts: subAsserts, assumes: subAssumes };
    }

    // 2. Topological AIG `"models"` Cell
    const aigKey = cell.aigModelName || cell.model || t;
    if (parsedDesign?.models?.[aigKey]) {
        const loweredAig = lowerYosysAigModelToGates(parsedDesign.models[aigKey]);
        const nodeWire = new Map();
        for (const g of loweredAig.gates) {
            if (g.op === 'CONST') {
                nodeWire.set(g.wire, g.value ? '1' : '0');
            } else if (g.op === 'BUF_PORT' || g.op === 'NOT_PORT') {
                const pBits = readConnBits(cell.connections[g.port] || []);
                const bit = g.bit < pBits.length ? pBits[g.bit] : '0';
                nodeWire.set(g.wire, g.op === 'NOT_PORT' ? builder.gate('not', [bit], 'aig_np') : bit);
            } else if (g.op === 'AND') {
                nodeWire.set(g.wire, builder.gate('and', [nodeWire.get(g.inA), nodeWire.get(g.inB)], 'aig_and'));
            } else if (g.op === 'NAND') {
                const andW = builder.gate('and', [nodeWire.get(g.inA), nodeWire.get(g.inB)], 'aig_nand_in');
                nodeWire.set(g.wire, builder.gate('not', [andW], 'aig_nand'));
            }
        }
        for (const [outPort, wires] of Object.entries(loweredAig.outputs)) {
            if (cell.connections[outPort]) {
                const mapped = wires.map((wName) => nodeWire.get(wName) ?? '0');
                writeConnBits(cell.connections[outPort], mapped);
            }
        }
        return { asserts: [], assumes: [] };
    }

    // 3. Formal Verification Cells (`$assert`, `$assume`, `$cover`)
    if (t === '$assert' || t === '$assume') {
        const aBit = (readConnBits(cell.connections.A || ['1'])[0]) ?? '1';
        const enBit = (readConnBits(cell.connections.EN || ['1'])[0]) ?? '1';
        // Enabled implication: `EN -> A` === `!EN || A`
        const notEn = builder.gate('not', [enBit], 'not_en');
        const holdsBit = builder.gate('or', [notEn, aBit], t === '$assert' ? 'asrt_ok' : 'assm_ok');
        if (t === '$assert') return { asserts: [{ name: cell.name, bit: holdsBit }], assumes: [] };
        return { asserts: [], assumes: [{ name: cell.name, bit: holdsBit }] };
    }
    if (t === '$cover') {
        return { asserts: [], assumes: [] };
    }

    const A = readConnBits(cell.connections.A || []);
    const B = readConnBits(cell.connections.B || []);
    const S = readConnBits(cell.connections.S || []);
    const yConn = cell.connections.Y || [];
    const yWidth = Math.max(1, asInt(p, 'Y_WIDTH', yConn.length || A.length || 1));

    let Y = null;
    switch (t) {
        case '$pos':
        case '$buf':
            Y = extendGateBits(A, yWidth, aSigned);
            break;
        case '$not': {
            const ea = extendGateBits(A, yWidth, aSigned);
            Y = ea.map((b) => builder.gate('not', [b], 'bnot'));
            break;
        }
        case '$neg': {
            const ea = extendGateBits(A, yWidth, aSigned);
            Y = builder.subBits(builder.constBits(0n, yWidth), ea).bits.slice(0, yWidth);
            break;
        }
        case '$add': {
            const wCalc = Math.max(yWidth, A.length, B.length);
            const ea = extendGateBits(A, wCalc, bothSigned);
            const eb = extendGateBits(B, wCalc, bothSigned);
            Y = builder.addBits(ea, eb, '0').bits.slice(0, yWidth);
            break;
        }
        case '$sub': {
            const wCalc = Math.max(yWidth, A.length, B.length);
            const ea = extendGateBits(A, wCalc, bothSigned);
            const eb = extendGateBits(B, wCalc, bothSigned);
            Y = builder.subBits(ea, eb).bits.slice(0, yWidth);
            break;
        }
        case '$mul':
            Y = signedMulGateBits(builder, A, B, yWidth, bothSigned);
            break;
        case '$and':
        case '$or':
        case '$xor':
        case '$xnor': {
            const wCalc = Math.max(yWidth, A.length, B.length);
            const ea = extendGateBits(A, wCalc, bothSigned);
            const eb = extendGateBits(B, wCalc, bothSigned);
            const gKind = t === '$and' ? 'and' : (t === '$or' ? 'or' : 'xor');
            Y = [];
            for (let i = 0; i < yWidth; i++) {
                let bit = builder.gate(gKind, [ea[i], eb[i]], gKind);
                if (t === '$xnor') bit = builder.gate('not', [bit], 'xnor');
                Y.push(bit);
            }
            break;
        }
        case '$shl':
        case '$sshl':
            Y = shiftBarrelGateBits(builder, A, B, yWidth, 'shl', aSigned);
            break;
        case '$shr':
            Y = shiftBarrelGateBits(builder, A, B, yWidth, 'shr', aSigned);
            break;
        case '$sshr':
            Y = shiftBarrelGateBits(builder, A, B, yWidth, 'sshr', aSigned);
            break;
        case '$eq':
        case '$eqx':
        case '$ne':
        case '$nex': {
            const wCalc = Math.max(1, A.length, B.length);
            const ea = extendGateBits(A, wCalc, bothSigned);
            const eb = extendGateBits(B, wCalc, bothSigned);
            let eqBit = builder.eqBits(ea, eb);
            if (t === '$ne' || t === '$nex') eqBit = builder.gate('not', [eqBit], 'ne');
            Y = extendGateBits([eqBit], yWidth, false);
            break;
        }
        case '$lt':
        case '$le':
        case '$gt':
        case '$ge': {
            const wCalc = Math.max(1, A.length, B.length);
            const ea = extendGateBits(A, wCalc, bothSigned);
            const eb = extendGateBits(B, wCalc, bothSigned);
            let cmpBit;
            if (bothSigned) {
                if (t === '$lt') cmpBit = sltGateBits(builder, ea, eb);
                else if (t === '$le') cmpBit = sleGateBits(builder, ea, eb);
                else if (t === '$gt') cmpBit = sltGateBits(builder, eb, ea);
                else cmpBit = sleGateBits(builder, eb, ea);
            } else {
                if (t === '$lt') cmpBit = builder.ultBits(ea, eb);
                else if (t === '$le') cmpBit = builder.uleBits(ea, eb);
                else if (t === '$gt') cmpBit = builder.ultBits(eb, ea);
                else cmpBit = builder.uleBits(eb, ea);
            }
            Y = extendGateBits([cmpBit], yWidth, false);
            break;
        }
        case '$logic_not': {
            const anyA = A.length === 0 ? '0' : (A.length === 1 ? A[0] : builder.gate('or', A, 'lnot_or'));
            Y = extendGateBits([builder.gate('not', [anyA], 'lnot')], yWidth, false);
            break;
        }
        case '$logic_and': {
            const anyA = A.length === 0 ? '0' : (A.length === 1 ? A[0] : builder.gate('or', A, 'land_a'));
            const anyB = B.length === 0 ? '0' : (B.length === 1 ? B[0] : builder.gate('or', B, 'land_b'));
            Y = extendGateBits([builder.gate('and', [anyA, anyB], 'land')], yWidth, false);
            break;
        }
        case '$logic_or': {
            const anyA = A.length === 0 ? '0' : (A.length === 1 ? A[0] : builder.gate('or', A, 'lor_a'));
            const anyB = B.length === 0 ? '0' : (B.length === 1 ? B[0] : builder.gate('or', B, 'lor_b'));
            Y = extendGateBits([builder.gate('or', [anyA, anyB], 'lor')], yWidth, false);
            break;
        }
        case '$reduce_and': {
            const rBit = A.length === 0 ? '1' : (A.length === 1 ? A[0] : builder.gate('and', A, 'red_and'));
            Y = extendGateBits([rBit], yWidth, false);
            break;
        }
        case '$reduce_or':
        case '$reduce_bool': {
            const rBit = A.length === 0 ? '0' : (A.length === 1 ? A[0] : builder.gate('or', A, 'red_or'));
            Y = extendGateBits([rBit], yWidth, false);
            break;
        }
        case '$reduce_xor':
        case '$reduce_xnor': {
            let cur = '0';
            for (const b of A) cur = builder.gate('xor', [cur, b], 'red_xor');
            if (t === '$reduce_xnor') cur = builder.gate('not', [cur], 'red_xnor');
            Y = extendGateBits([cur], yWidth, false);
            break;
        }
        case '$mux': {
            const w = Math.max(1, asInt(p, 'WIDTH', yWidth));
            const sel = S[0] ?? '0';
            Y = builder.muxBits(sel, extendGateBits(B, w, false), extendGateBits(A, w, false));
            break;
        }
        case '$pmux': {
            const w = Math.max(1, asInt(p, 'WIDTH', yWidth));
            const sWidth = Math.max(1, asInt(p, 'S_WIDTH', S.length));
            let acc = extendGateBits(A, w, false);
            // Match `evaluateYosysWordCell` priority (`i = 0` wins first if multiple S bits active)
            for (let i = sWidth - 1; i >= 0; i--) {
                const sliceB = extendGateBits(B.slice(i * w, (i + 1) * w), w, false);
                acc = builder.muxBits(S[i] ?? '0', sliceB, acc);
            }
            Y = acc;
            break;
        }
        default:
            throw new Error(`Unsupported Yosys cell '${t}' during local cone gate lowering`);
    }

    if (Y && yConn.length > 0) {
        writeConnBits(yConn, Y);
    }
    return { asserts: [], assumes: [] };
}

function orderCellsTopologically(cells) {
    const combCells = cells.filter((c) => !c.isSequential);
    const producerByBit = new Map();
    combCells.forEach((c, idx) => {
        for (const [pName, bits] of Object.entries(c.connections || {})) {
            const dir = c.portDirections?.[pName] || ((pName === 'Y' || pName === 'Q') ? 'output' : 'input');
            if (dir === 'output' || dir === 'inout') {
                for (const b of bits) {
                    if (typeof b === 'number') producerByBit.set(b, idx);
                }
            }
        }
    });

    const visited = new Uint8Array(combCells.length);
    const ordered = [];
    function visit(idx) {
        if (visited[idx] === 2) return;
        if (visited[idx] === 1) return; // break combinational feedback cleanly
        visited[idx] = 1;
        const c = combCells[idx];
        for (const [pName, bits] of Object.entries(c.connections || {})) {
            const dir = c.portDirections?.[pName] || ((pName === 'Y' || pName === 'Q') ? 'output' : 'input');
            if (dir === 'input' || dir === 'inout') {
                for (const b of bits) {
                    if (typeof b === 'number' && producerByBit.has(b)) {
                        const dep = producerByBit.get(b);
                        if (dep !== idx) visit(dep);
                    }
                }
            }
        }
        visited[idx] = 2;
        ordered.push(c);
    }
    for (let i = 0; i < combCells.length; i++) visit(i);
    return ordered;
}

function emitCombinationalModuleConeGates(mod, bitMap, builder, parsedDesign, outAsserts, outAssumes, cellSubset = null) {
    const cells = cellSubset || Object.values(mod.cells);
    const ordered = orderCellsTopologically(cells);

    const readConnBits = (bitsSpec) => bitsSpec.map((b) => {
        if (typeof b === 'string') return b === '1' ? '1' : '0';
        return bitMap.get(b) ?? '0';
    });
    const writeConnBits = (bitsSpec, gateBits) => {
        for (let i = 0; i < bitsSpec.length; i++) {
            const b = bitsSpec[i];
            if (typeof b === 'number') {
                bitMap.set(b, i < gateBits.length ? gateBits[i] : '0');
            }
        }
    };

    for (const cell of ordered) {
        const res = emitYosysCellToBuilder(cell, readConnBits, writeConnBits, builder, parsedDesign);
        outAsserts.push(...res.asserts);
        outAssumes.push(...res.assumes);
    }
}

// ---------------------------------------------------------------------------
// 2. Word-Level GPU Bytecode Tile Compiler for Yosys Modules (`<= 24` Input Bits)
// ---------------------------------------------------------------------------

/**
 * Attempts to compile a pure combinational Yosys module (with `<= 24` input bits and word-aligned
 * buses `<= 32` bits wide) directly into `GoldenIntervalAndTileSweepWebGPU`'s word-level `u32`
 * GPU tile bytecode (`0` CNF bit-blasting!). Returns `null` if the tile uses sub-bit slices,
 * sequential state, or exceeds register limits (in which case it falls back seamlessly).
 */
export function tryBuildWordLevelGpuSpecFromYosysModule(mod, parsedDesign) {
    const inputPorts = Object.values(mod.ports).filter((p) => p.direction === 'input');
    const totalInputBits = inputPorts.reduce((s, p) => s + p.width, 0);
    if (totalInputBits < 1 || totalInputBits > TILE_SWEEP_MAX_INPUT_BITS) return null;
    if (inputPorts.some((p) => p.width < 1 || p.width > 24)) return null;

    const cells = Object.values(mod.cells);
    if (cells.some((c) => c.isSequential || c.isSubmodule || c.aigModelName)) return null;

    // Map exact bit-vector arrays (`"2,3,4,5"`) AND individual bit IDs (`bitId -> { reg, bitOffset }`) to GPU registers!
    const regByBitsKey = new Map();
    const widthByReg = new Map();
    const bitLocById = new Map(); // bitId -> { reg, bit }
    const bindRegisterBits = (regName, bitsArr) => {
        regByBitsKey.set(bitsArr.join(','), regName);
        widthByReg.set(regName, bitsArr.length);
        for (let i = 0; i < bitsArr.length; i++) {
            const b = bitsArr[i];
            if (typeof b === 'number' && !bitLocById.has(b)) {
                bitLocById.set(b, { reg: regName, bit: i });
            }
        }
    };

    for (const p of inputPorts) {
        if (p.bits.some((b) => typeof b !== 'number')) return null;
        bindRegisterBits(p.name, p.bits);
    }

    const ops = [];
    let uid = 0;
    const maskForW = (w) => (w >= 32 ? 0xFFFFFFFF : (((1 << w) - 1) >>> 0));

    const resolveOperand = (bitsSpec) => {
        if (!Array.isArray(bitsSpec) || bitsSpec.length === 0 || bitsSpec.length > 32) return null;
        const key = bitsSpec.join(',');
        if (regByBitsKey.has(key)) return regByBitsKey.get(key);

        // Pure constant bit-vector (`"0"`, `"1"`)
        if (bitsSpec.every((b) => b === '0' || b === '1')) {
            let imm = 0;
            for (let i = 0; i < bitsSpec.length; i++) {
                if (bitsSpec[i] === '1') imm = (imm | (1 << i)) >>> 0;
            }
            const cname = `__k_${uid++}`;
            ops.push({ op: 'CONST', out: cname, value: imm >>> 0, width: bitsSpec.length });
            regByBitsKey.set(key, cname);
            widthByReg.set(cname, bitsSpec.length);
            return cname;
        }

        // General concatenation / part-select / zero-extension (`{1'b0, x}`, `raw_sum[8]`, `raw_sum[7:0]`, `{4{x}}`)!
        // Group consecutive bits coming from contiguous bit-offsets of the same source register or constant runs.
        const chunks = []; // { kind: 'const' | 'slice', dstOffset, width, imm?, srcReg?, srcOffset? }
        let i = 0;
        while (i < bitsSpec.length) {
            const b = bitsSpec[i];
            if (b === '0' || b === '1') {
                let j = i;
                let imm = 0;
                while (j < bitsSpec.length && (bitsSpec[j] === '0' || bitsSpec[j] === '1')) {
                    if (bitsSpec[j] === '1') imm = (imm | (1 << (j - i))) >>> 0;
                    j++;
                }
                chunks.push({ kind: 'const', dstOffset: i, width: j - i, imm });
                i = j;
                continue;
            }
            if (typeof b !== 'number' || !bitLocById.has(b)) return null;
            const loc0 = bitLocById.get(b);
            let j = i + 1;
            while (j < bitsSpec.length && typeof bitsSpec[j] === 'number') {
                const locJ = bitLocById.get(bitsSpec[j]);
                if (!locJ || locJ.reg !== loc0.reg || locJ.bit !== loc0.bit + (j - i)) break;
                j++;
            }
            chunks.push({
                kind: 'slice',
                dstOffset: i,
                width: j - i,
                srcReg: loc0.reg,
                srcOffset: loc0.bit
            });
            i = j;
        }

        const totalW = bitsSpec.length;
        let accReg = null;
        for (const ch of chunks) {
            let pieceReg = null;
            if (ch.kind === 'const') {
                if (ch.imm === 0) continue; // zero bits contribute nothing to OR accumulator!
                const shiftedImm = ((ch.imm << ch.dstOffset) & maskForW(totalW)) >>> 0;
                pieceReg = `__kc_${uid++}`;
                ops.push({ op: 'CONST', out: pieceReg, value: shiftedImm, width: totalW });
            } else {
                let extracted = ch.srcReg;
                const srcW = widthByReg.get(ch.srcReg) ?? 32;
                if (ch.srcOffset > 0) {
                    const shrReg = `__sl_r_${uid++}`;
                    ops.push({ op: 'SHR', out: shrReg, a: extracted, b: ch.srcOffset, width: srcW });
                    extracted = shrReg;
                }
                if (ch.width < srcW || totalW !== srcW) {
                    const mReg = `__sl_m_${uid++}`;
                    ops.push({ op: 'AND', out: mReg, a: extracted, b: maskForW(ch.width), width: totalW });
                    extracted = mReg;
                }
                if (ch.dstOffset > 0) {
                    const shlReg = `__sl_l_${uid++}`;
                    ops.push({ op: 'SHL', out: shlReg, a: extracted, b: ch.dstOffset, width: totalW });
                    extracted = shlReg;
                }
                pieceReg = extracted;
            }

            if (accReg === null) {
                accReg = pieceReg;
            } else {
                const nextAcc = `__cat_${uid++}`;
                ops.push({ op: 'OR', out: nextAcc, a: accReg, b: pieceReg, width: totalW });
                accReg = nextAcc;
            }
        }

        if (accReg === null) {
            accReg = `__kz_${uid++}`;
            ops.push({ op: 'CONST', out: accReg, value: 0, width: totalW });
        }
        regByBitsKey.set(key, accReg);
        widthByReg.set(accReg, totalW);
        return accReg;
    };

    const ordered = orderCellsTopologically(cells);
    let hasFormalAssert = false;

    for (const cell of ordered) {
        const t = cell.type;
        const p = cell.parameters || {};
        const aSigned = asBool(p, 'A_SIGNED', false);
        const bSigned = asBool(p, 'B_SIGNED', false);
        const bothSigned = aSigned && bSigned;

        if (t === '$assert' || t === '$assume') {
            const rA = resolveOperand(cell.connections.A || ['1']);
            const rEn = resolveOperand(cell.connections.EN || ['1']);
            if (!rA || !rEn) return null;
            const notEn = `__nen_${uid++}`;
            const imp = `__imp_${uid++}`;
            ops.push({ op: 'EQ', out: notEn, a: rEn, b: 0, width: 1 });
            ops.push({ op: 'OR', out: imp, a: notEn, b: rA, width: 1 });
            ops.push({ op: t === '$assert' ? 'ASSERT_TRUE' : 'ASSUME_TRUE', a: imp });
            if (t === '$assert') hasFormalAssert = true;
            continue;
        }
        if (t === '$cover') continue;

        const yConn = cell.connections.Y;
        if (!Array.isArray(yConn) || yConn.length === 0 || yConn.length > 32) return null;
        if (yConn.some((b) => typeof b !== 'number')) return null;
        const yWidth = yConn.length;
        const outReg = `__w_${uid++}`;

        const rA = cell.connections.A ? resolveOperand(cell.connections.A) : null;
        const rB = cell.connections.B ? resolveOperand(cell.connections.B) : null;
        const rS = cell.connections.S ? resolveOperand(cell.connections.S) : null;

        // Extend signed operand if narrower than `yWidth` before arithmetic!
        const ensureExtended = (rName, rawBits, isSigned, targetW) => {
            if (!rName || !rawBits) return null;
            if (!isSigned || rawBits.length >= targetW) return rName;
            // Sign-extend `rawBits.length -> targetW` via `SHL` + `SSHR` at `targetW`
            const sh = targetW - rawBits.length;
            const tmpShl = `__se_l_${uid++}`;
            const tmpSshr = `__se_r_${uid++}`;
            ops.push({ op: 'SHL', out: tmpShl, a: rName, b: sh, width: targetW });
            ops.push({ op: 'SSHR', out: tmpSshr, a: tmpShl, b: sh, width: targetW });
            return tmpSshr;
        };

        if (t === '$add' || t === '$sub' || t === '$mul' || t === '$and' || t === '$or' || t === '$xor') {
            if (!rA || !rB) return null;
            const calcW = Math.max(yWidth, cell.connections.A.length, cell.connections.B.length);
            if (calcW > 32) return null;
            const ea = ensureExtended(rA, cell.connections.A, bothSigned, calcW);
            const eb = ensureExtended(rB, cell.connections.B, bothSigned, calcW);
            const tmp = calcW === yWidth ? outReg : `__calc_${uid++}`;
            ops.push({ op: t, out: tmp, a: ea, b: eb, width: calcW });
            if (calcW !== yWidth) {
                ops.push({ op: 'AND', out: outReg, a: tmp, b: ((1 << yWidth) - 1) >>> 0, width: yWidth });
            }
        } else if (t === '$not') {
            if (!rA) return null;
            const ea = ensureExtended(rA, cell.connections.A, aSigned, yWidth);
            ops.push({ op: 'NOT', out: outReg, a: ea, width: yWidth });
        } else if (t === '$pos') {
            if (!rA) return null;
            const ea = ensureExtended(rA, cell.connections.A, aSigned, yWidth);
            ops.push({ op: 'OR', out: outReg, a: ea, b: 0, width: yWidth });
        } else if (t === '$neg') {
            if (!rA) return null;
            const ea = ensureExtended(rA, cell.connections.A, aSigned, yWidth);
            ops.push({ op: 'SUB', out: outReg, a: 0, b: ea, width: yWidth });
        } else if (t === '$shl' || t === '$sshl' || t === '$shr' || t === '$sshr') {
            if (!rA || !rB) return null;
            const calcW = Math.max(yWidth, cell.connections.A.length);
            if (calcW > 32) return null;
            const ea = ensureExtended(rA, cell.connections.A, aSigned, calcW);
            const opName = (t === '$shl' || t === '$sshl') ? 'SHL' : (t === '$sshr' && aSigned ? 'SSHR' : 'SHR');
            ops.push({ op: opName, out: outReg, a: ea, b: rB, width: calcW });
        } else if (t === '$eq' || t === '$ne') {
            if (!rA || !rB) return null;
            const cmpW = Math.max(cell.connections.A.length, cell.connections.B.length);
            const ea = ensureExtended(rA, cell.connections.A, bothSigned, cmpW);
            const eb = ensureExtended(rB, cell.connections.B, bothSigned, cmpW);
            ops.push({ op: t === '$eq' ? 'EQ' : 'NE', out: outReg, a: ea, b: eb, width: cmpW });
        } else if (t === '$lt' || t === '$le' || t === '$gt' || t === '$ge') {
            if (!rA || !rB) return null;
            const cmpW = Math.max(cell.connections.A.length, cell.connections.B.length);
            const ea = ensureExtended(rA, cell.connections.A, bothSigned, cmpW);
            const eb = ensureExtended(rB, cell.connections.B, bothSigned, cmpW);
            const swap = (t === '$gt' || t === '$ge');
            const isLe = (t === '$le' || t === '$ge');
            const opName = bothSigned ? (isLe ? 'LE' : 'LT') : (isLe ? 'ULE' : 'ULT');
            ops.push({ op: opName, out: outReg, a: swap ? eb : ea, b: swap ? ea : eb, width: cmpW });
        } else if (t === '$mux') {
            if (!rA || !rB || !rS) return null;
            ops.push({ op: 'MUX', out: outReg, cond: rS, whenTrue: rB, whenFalse: rA, width: yWidth });
        } else if (t === '$reduce_and' || t === '$reduce_or' || t === '$reduce_bool' || t === '$reduce_xor') {
            if (!rA) return null;
            const opName = t === '$reduce_and'
                ? 'REDUCE_AND'
                : (t === '$reduce_xor' ? 'REDUCE_XOR' : 'REDUCE_OR');
            ops.push({ op: opName, out: outReg, a: rA, srcWidth: cell.connections.A.length });
        } else if (t === '$logic_not') {
            if (!rA) return null;
            ops.push({ op: 'EQ', out: outReg, a: rA, b: 0, width: cell.connections.A.length });
        } else if (t === '$logic_and' || t === '$logic_or') {
            if (!rA || !rB) return null;
            const nzA = `__lna_${uid++}`;
            const nzB = `__lnb_${uid++}`;
            ops.push({ op: 'NE', out: nzA, a: rA, b: 0, width: cell.connections.A.length });
            ops.push({ op: 'NE', out: nzB, a: rB, b: 0, width: cell.connections.B.length });
            ops.push({ op: t === '$logic_and' ? 'AND' : 'OR', out: outReg, a: nzA, b: nzB, width: 1 });
        } else {
            return null;
        }

        bindRegisterBits(outReg, yConn);
    }

    const spec = {
        name: mod.name,
        inputs: inputPorts.map((p) => ({ name: p.name, bits: p.width, signed: p.signed })),
        ops,
        hasFormalAssert
    };

    try {
        const compiled = compileWordLevelTileToGpuBytecode(spec);
        return { spec, compiled };
    } catch (_err) {
        return null;
    }
}

// ---------------------------------------------------------------------------
// 3. Yosys Design -> Sealed Tiles + Golay `(24, 12, d=8)` Idiom Cache Compiler
// ---------------------------------------------------------------------------

function buildModuleStructuralAstForGolay(mod) {
    const cellNodes = Object.values(mod.cells)
        .map((c) => ({
            op: c.type,
            width: c.connections?.Y?.length || c.connections?.Q?.length || c.connections?.A?.length || 1,
            signed: asBool(c.parameters, 'A_SIGNED', false) ? 1 : 0
        }))
        .sort((a, b) => (a.op === b.op ? a.width - b.width : a.op.localeCompare(b.op)));
    return {
        op: 'TILE_GENERIC_BLOCK',
        children: [
            ...Object.values(mod.ports)
                .filter((p) => p.direction === 'input')
                .sort((a, b) => a.name.localeCompare(b.name))
                .map((p) => ({ op: 'PORT_VAR', width: p.width, signed: p.signed ? 1 : 0 })),
            ...cellNodes
        ]
    };
}

/**
 * Compiles a Yosys `write_json` design (or a hierarchical `TileGraph` extracted from it) into
 * ordered `SealedTile`s wired simultaneously to:
 *   1. `GoldenGolayTileIdiomCache` multiscale Hadamard + Golay `(24, 12, d=8)` signatures
 *   2. `wordLevelGpuSpec` (`<= 24`-bit Dawn WebGPU `verifyTileExhaustiveGPU` with `0` CNF clauses!)
 *   3. `emitTileGates` / `buildSolverIR` (`TileBitVectorBuilder` -> `fortran_cdcl` / `BandCDCL_Gloat252` / `GF(2)`!)
 *   4. `evalBigInt` backed by exact pure-BigInt word evaluation (`simulateYosysModuleCycles`)
 */
export function compileYosysDesignToSealedTiles(yosysOrVerilog, {
    topModule = null,
    tileContracts = {},
    golayCache = null
} = {}) {
    const parsed = (typeof yosysOrVerilog === 'string' && !yosysOrVerilog.trim().startsWith('{'))
        ? parseYosysJson(emulateVerilogToYosysJson(yosysOrVerilog, { topModule }), { topModule })
        : (yosysOrVerilog?.format === YOSYS_FRONTEND_FORMAT
            ? yosysOrVerilog
            : parseYosysJson(yosysOrVerilog, { topModule }));

    const cache = golayCache || new GoldenGolayTileIdiomCache();
    const tileGraph = extractTileGraphFromYosysJson(parsed, { topModule: parsed.topModule });
    const topMod = parsed.modules[parsed.topModule];

    // Canonical wire name lookup from topModule netnames / ports so inter-tile seams connect by wire name!
    const wireNameByBitsKey = new Map();
    for (const [pName, pDef] of Object.entries(topMod.ports)) {
        wireNameByBitsKey.set(pDef.bits.join(','), pName);
    }
    for (const [nName, nDef] of Object.entries(topMod.netnames)) {
        if (!nDef.hideName && !wireNameByBitsKey.has(nDef.bits.join(','))) {
            wireNameByBitsKey.set(nDef.bits.join(','), nName);
        }
    }

    const resolveTopWireName = (bitIds, fallbackName) => {
        const key = bitIds.join(',');
        if (wireNameByBitsKey.has(key)) return wireNameByBitsKey.get(key);
        return fallbackName;
    };

    const sealedTiles = [];

    for (const rawTile of tileGraph.tiles) {
        const isSubmodInst = (rawTile.kind === 'submodule_tile' || rawTile.kind === 'submodule_instance' || rawTile.moduleType !== parsed.topModule) &&
            Boolean(parsed.modules[rawTile.moduleType]);
        const subMod = isSubmodInst ? parsed.modules[rawTile.moduleType] : null;
        const isStandaloneTopComb = !isSubmodInst && tileGraph.tiles.length === 1 && rawTile.stateRegisters.length === 0;
        const modForTile = subMod || (isStandaloneTopComb ? topMod : null);
        const userContract = tileContracts[rawTile.id] || tileContracts[rawTile.instanceName] || tileContracts[rawTile.moduleType] || {};

        // Map tile ports to top-level shared net names so `checkTileBoundarySeam` & `mergeSuperTile` match seams automatically!
        const portMapSubToTop = new Map(); // subPortName -> topWireName
        const mappedInputs = rawTile.inputs.map((inp) => {
            const topWire = resolveTopWireName(inp.bitIds, `${rawTile.id}_${inp.name}`);
            portMapSubToTop.set(inp.name, topWire);
            return {
                name: topWire,
                subPortName: inp.name,
                width: inp.width,
                signed: Boolean(inp.signed),
                bitIds: inp.bitIds
            };
        });
        const mappedOutputs = rawTile.outputs.map((outp) => {
            const topWire = resolveTopWireName(outp.bitIds, `${rawTile.id}_${outp.name}`);
            portMapSubToTop.set(outp.name, topWire);
            return {
                name: topWire,
                subPortName: outp.name,
                width: outp.width,
                signed: Boolean(outp.signed),
                bitIds: outp.bitIds
            };
        });

        // Fold structural AST through Multiscale Hadamard + Golay(24,12,d=8) (depends on `moduleType` AST, NOT instance name,
        // so 8 identical submodule instances share the EXACT same 24-bit Golay codeword for O(1) cache hits!)
        const astForGolay = modForTile
            ? buildModuleStructuralAstForGolay(modForTile)
            : {
                op: 'TILE_GENERIC_BLOCK',
                children: rawTile.cells.map((c) => ({
                    op: c.type,
                    width: c.connections?.Y?.length || c.connections?.A?.length || 1
                }))
            };
        const multiscaleGolaySig = cache.foldTileSignature(astForGolay);

        // Attempt word-level GPU bytecode compilation when module is pure combinational & <= 24 input bits
        const gpuWordBundle = modForTile ? tryBuildWordLevelGpuSpecFromYosysModule(modForTile, parsed) : null;

        // Exact BigInt evaluator
        const evalBigInt = subMod
            ? (inMap) => {
                const subStim = {};
                for (const inp of mappedInputs) {
                    subStim[inp.subPortName] = inMap[inp.name] ?? 0n;
                }
                const sim = simulateYosysModuleCycles(parsed, [subStim], {
                    topModule: subMod.name,
                    autoClock: false
                });
                const outRes = {};
                for (const outp of mappedOutputs) {
                    const v = sim.finalPorts[outp.subPortName];
                    outRes[outp.name] = typeof v === 'bigint' ? v : 0n;
                }
                return outRes;
            }
            : (inMap) => {
                const bitVals = new Map();
                for (const inp of mappedInputs) {
                    const v = BigInt(inMap[inp.name] ?? 0n);
                    for (let i = 0; i < inp.bitIds.length; i++) {
                        const bId = inp.bitIds[i];
                        if (typeof bId === 'number') {
                            bitVals.set(bId, ((v >> BigInt(i)) & 1n) === 1n ? '1' : '0');
                        }
                    }
                }
                const ordered = orderCellsTopologically(rawTile.cells);
                for (const cell of ordered) {
                    if (cell.isFormal || cell.isSequential) continue;
                    const inWords = {};
                    for (const [cpName, cpBits] of Object.entries(cell.connections)) {
                        const dir = cell.portDirections?.[cpName] || (cpName === 'Y' ? 'output' : 'input');
                        if (dir !== 'output') {
                            let val = 0n;
                            for (let i = 0; i < cpBits.length; i++) {
                                const b = cpBits[i];
                                const ch = typeof b === 'string' ? b : (bitVals.get(b) ?? '0');
                                if (ch === '1') val |= (1n << BigInt(i));
                            }
                            inWords[cpName] = { value: val, xzMask: 0n, width: cpBits.length };
                        }
                    }
                    const outWords = evaluateYosysWordCell(cell, inWords, parsed.models);
                    for (const [outPort, wObj] of Object.entries(outWords)) {
                        const cpBits = cell.connections[outPort] || [];
                        for (let i = 0; i < cpBits.length; i++) {
                            const b = cpBits[i];
                            if (typeof b === 'number') {
                                bitVals.set(b, ((wObj.value >> BigInt(i)) & 1n) === 1n ? '1' : '0');
                            }
                        }
                    }
                }
                const outRes = {};
                for (const outp of mappedOutputs) {
                    let uVal = 0n;
                    for (let i = 0; i < outp.bitIds.length; i++) {
                        const b = outp.bitIds[i];
                        const ch = typeof b === 'string' ? b : (bitVals.get(b) ?? '0');
                        if (ch === '1') uVal |= (1n << BigInt(i));
                    }
                    if (outp.signed && outp.width > 0 && ((uVal >> BigInt(outp.width - 1)) & 1n) === 1n) {
                        uVal -= (1n << BigInt(outp.width));
                    }
                    outRes[outp.name] = uVal;
                }
                return outRes;
            };

        // Gate cone emitter (`emitTileGates`) + embedded `$assert` / `$assume` capture
        const emitTileGates = (builder, inBitsMap) => {
            const bitMap = new Map();
            const capturedAsserts = [];
            const capturedAssumes = [];

            if (subMod) {
                for (const inp of mappedInputs) {
                    const pDef = subMod.ports[inp.subPortName];
                    const srcBits = inBitsMap.get(inp.name) || [];
                    for (let i = 0; i < pDef.bits.length; i++) {
                        const sb = pDef.bits[i];
                        if (typeof sb === 'number') {
                            bitMap.set(sb, i < srcBits.length ? srcBits[i] : '0');
                        }
                    }
                }
                emitCombinationalModuleConeGates(subMod, bitMap, builder, parsed, capturedAsserts, capturedAssumes);
                for (const assm of capturedAssumes) builder.assertTrue(assm.bit);
                const outMap = new Map();
                for (const outp of mappedOutputs) {
                    const pDef = subMod.ports[outp.subPortName];
                    const bits = pDef.bits.map((sb) => (typeof sb === 'string' ? (sb === '1' ? '1' : '0') : (bitMap.get(sb) ?? '0')));
                    outMap.set(outp.name, bits);
                }
                outMap.set('__internal_asserts__', capturedAsserts);
                return outMap;
            }

            for (const inp of mappedInputs) {
                const srcBits = inBitsMap.get(inp.name) || [];
                for (let i = 0; i < inp.bitIds.length; i++) {
                    const bId = inp.bitIds[i];
                    if (typeof bId === 'number') {
                        bitMap.set(bId, i < srcBits.length ? srcBits[i] : '0');
                    }
                }
            }
            emitCombinationalModuleConeGates(topMod, bitMap, builder, parsed, capturedAsserts, capturedAssumes, rawTile.cells);
            for (const assm of capturedAssumes) builder.assertTrue(assm.bit);
            const outMap = new Map();
            for (const outp of mappedOutputs) {
                const bits = outp.bitIds.map((bId) => (typeof bId === 'string' ? (bId === '1' ? '1' : '0') : (bitMap.get(bId) ?? '0')));
                outMap.set(outp.name, bits);
            }
            outMap.set('__internal_asserts__', capturedAsserts);
            return outMap;
        };

        // Check if this tile has internal `$assert` cells (in `subMod` or `rawTile.cells`)
        const internalFormalAsserts = subMod
            ? Object.values(subMod.cells).filter((c) => c.type === '$assert')
            : rawTile.cells.filter((c) => c.type === '$assert');

        const combinedLocalSpec = (internalFormalAsserts.length > 0 || userContract.localSpec)
            ? {
                predicate: (fullMap) => {
                    if (userContract.localSpec?.predicate && !userContract.localSpec.predicate(fullMap)) {
                        return false;
                    }
                    if (internalFormalAsserts.length > 0 && subMod) {
                        const subStim = {};
                        for (const inp of mappedInputs) subStim[inp.subPortName] = fullMap[inp.name] ?? 0n;
                        const sim = simulateYosysModuleCycles(parsed, [subStim], { topModule: subMod.name, autoClock: false });
                        if (!sim.formal.assertionsPassed) return false;
                    }
                    return true;
                },
                emitIR: (builder, allBitsMap) => {
                    const checks = [];
                    if (userContract.localSpec?.emitIR) {
                        const uBit = userContract.localSpec.emitIR(builder, allBitsMap);
                        if (uBit && uBit !== '1') checks.push(uBit);
                    }
                    if (internalFormalAsserts.length > 0) {
                        const tmpOut = emitTileGates(builder, allBitsMap);
                        const asrts = tmpOut.get('__internal_asserts__') || [];
                        for (const a of asrts) {
                            if (a.bit !== '1') checks.push(a.bit);
                        }
                    }
                    if (checks.length === 0) return '1';
                    if (checks.length === 1) return checks[0];
                    return builder.gate('and', checks, 'yosys_asserts_ok');
                }
            }
            : null;

        // Estimate CNF clauses avoided when `$mul` stays sealed!
        const mulCount = rawTile.cellTypeCounts?.$mul || (subMod ? Object.values(subMod.cells).filter((c) => c.type === '$mul').length : 0);
        const addCount = rawTile.cellTypeCounts?.$add || 0;
        const estimatedClauses = mulCount > 0
            ? mulCount * Math.max(512, mappedInputs.reduce((s, p) => s + p.width, 8) ** 2 * 6)
            : Math.max(48, (mappedInputs.reduce((s, p) => s + p.width, 4) + addCount * 8) * 6);

        const algebraicClass = userContract.algebraicClass || (
            multiscaleGolaySig.landscapeClass === TILE_LANDSCAPE_CLASS.ALGEBRAIC_PARITY_EXPANDER &&
            internalFormalAsserts.length === 0 &&
            !userContract.localSpec
                ? ALGEBRAIC_ROUTING_CLASSES.MODULAR_TILE_PIPELINE
                : ALGEBRAIC_ROUTING_CLASSES.MODULAR_TILE_PIPELINE
        );

        const sealed = createSealedTile({
            id: rawTile.id,
            name: `${rawTile.instanceName} (${rawTile.moduleType})`,
            inputs: mappedInputs,
            outputs: mappedOutputs,
            preContract: userContract.preContract || null,
            postContract: userContract.postContract || null,
            collarContract: userContract.collarContract || null,
            localSpec: combinedLocalSpec,
            evalBigInt,
            emitTileGates,
            algebraicClass,
            estimatedInternalCnfClauses: estimatedClauses,
            metadata: {
                yosysKind: rawTile.kind,
                moduleType: rawTile.moduleType,
                instanceName: rawTile.instanceName,
                astForGolay,
                multiscaleGolaySignature: multiscaleGolaySig,
                wordLevelGpuBundle: gpuWordBundle,
                portMapSubToTop: Object.fromEntries(portMapSubToTop),
                hasSequentialState: rawTile.stateRegisters.length > 0,
                wordLevelCellCount: rawTile.wordLevelCellCount,
                mulCellCount: mulCount
            }
        });

        sealed.golaySignature = {
            msg12: multiscaleGolaySig.msg12,
            word24: multiscaleGolaySig.nearestCodeword24,
            syndrome: multiscaleGolaySig.syndrome,
            hammingWeight: multiscaleGolaySig.hammingWeight,
            status: multiscaleGolaySig.status,
            opClass: multiscaleGolaySig.opClass,
            landscapeClass: multiscaleGolaySig.landscapeClass
        };

        sealedTiles.push(sealed);
    }

    const edges = [];
    for (const e of tileGraph.edges) {
        if ((e.directedForwardWidth ?? 0) > 0) {
            edges.push({
                from: e.u,
                to: e.v,
                weight: e.directedForwardWidth,
                wires: e.sharedNets,
                directed: true
            });
        }
        if ((e.directedBackwardWidth ?? 0) > 0) {
            edges.push({
                from: e.v,
                to: e.u,
                weight: e.directedBackwardWidth,
                wires: e.sharedNets,
                directed: true
            });
        }
        if ((e.directedForwardWidth ?? 0) === 0 && (e.directedBackwardWidth ?? 0) === 0) {
            edges.push({
                from: e.u,
                to: e.v,
                weight: e.weight,
                wires: e.sharedNets,
                directed: false
            });
        }
    }

    return {
        parsedDesign: parsed,
        tileGraph,
        tiles: sealedTiles,
        edges,
        golayCache: cache
    };
}

// ---------------------------------------------------------------------------
// 4. Sequential Multi-Cycle Clocked RTL Unrolled BMC & 1-Step k-Induction
// ---------------------------------------------------------------------------

function designHasSequentialOrTopAsserts(parsed) {
    for (const mod of Object.values(parsed.modules)) {
        for (const c of Object.values(mod.cells)) {
            if (c.isSequential) return { hasSequential: true };
        }
    }
    return { hasSequential: false };
}

/**
 * Unrolls a clocked Yosys `write_json` RTL design (`$dff`, `$adff`, `$sdff`, hierarchical submodules,
 * `$assume`, `$assert`) over `bmcDepth` synchronous clock cycles into `GoldenSolverIR` (`fortran_cdcl`
 * / `BandCDCL_Gloat252`), and optionally proves unbounded safety via **1-Step $k$-Induction**!
 *
 * Whenever any `$assert` fails at cycle $t^* \in [0, \text{bmcDepth}-1]$, extracts the exact cycle-by-cycle
 * input stimulus trace, replays it through `simulateYosysModuleCycles`, and emits an authentic
 * multi-cycle IEEE 1364-2001 `.vcd` waveform!
 */
export async function verifySequentialYosysDesignBMC(parsedDesign, {
    topModule = null,
    bmcDepth = 8,
    enableKInduction = false,
    resetPort = null,
    resetCycles = 1,
    initialRegs = {},
    defaultRegInit = 0n,
    preferNativeFortran = true,
    seed = 1
} = {}) {
    const t0 = performance.now();
    const parsed = parsedDesign?.format === YOSYS_FRONTEND_FORMAT
        ? parsedDesign
        : parseYosysJson(parsedDesign, { topModule });
    const topName = topModule || parsed.topModule;
    const topMod = parsed.modules[topName];
    if (!topMod) throw new Error(`Top module '${topName}' not found`);

    // Detect clock and optional active-high reset port
    let clkPort = null;
    let rstPort = resetPort;
    for (const p of Object.values(topMod.ports)) {
        if (p.direction === 'input' && p.width === 1) {
            if (!clkPort && /^(clk|clock|i_clk)$/i.test(p.name)) clkPort = p.name;
            if (rstPort === null && /^(rst|reset|arst|srst)$/i.test(p.name)) rstPort = p.name;
        }
    }

    const primaryInputs = Object.values(topMod.ports).filter(
        (p) => p.direction === 'input' && p.name !== clkPort
    );

    // Collect recursive sequential register descriptors across hierarchy
    function collectHierarchyRegs(modName, prefix) {
        const mod = parsed.modules[modName];
        const list = [];
        for (const c of Object.values(mod.cells)) {
            if (c.isSequential) {
                const w = (c.connections.Q || []).length;
                const initRaw = initialRegs[`${prefix}${c.name}`] ?? initialRegs[c.name] ?? defaultRegInit;
                list.push({
                    key: `${prefix}${c.name}`,
                    modName,
                    cell: c,
                    width: w,
                    initVal: BigInt(initRaw) & maskBig(w)
                });
            } else if (c.isSubmodule && parsed.modules[c.type]) {
                list.push(...collectHierarchyRegs(c.type, `${prefix}${c.name}.`));
            }
        }
        return list;
    }

    const allRegs = collectHierarchyRegs(topName, '');

    function buildUnrolledMiterIR({ depth, freeInitialState = false }) {
        const builder = new TileBitVectorBuilder('');
        const regCurBits = new Map();

        // Initialize register state at cycle 0
        for (const r of allRegs) {
            if (freeInitialState) {
                regCurBits.set(r.key, builder.declareBv(`init_${r.key.replace(/[^A-Za-z0-9_]/g, '_')}`, r.width, 'input'));
            } else {
                regCurBits.set(r.key, builder.constBits(r.initVal, r.width));
            }
        }

        const cycleAssertBits = []; // { cycle, name, bit }
        const cycleInputDecls = [];

        function unrollInstanceCycle(modName, prefix, parentPortBits, cyc) {
            const mod = parsed.modules[modName];
            const bitMap = new Map();

            // Drive module inputs
            for (const [pName, pDef] of Object.entries(mod.ports)) {
                if (pDef.direction === 'input' || pDef.direction === 'inout') {
                    const pBits = parentPortBits.get(pName) || new Array(pDef.width).fill('0');
                    for (let i = 0; i < pDef.bits.length; i++) {
                        const b = pDef.bits[i];
                        if (typeof b === 'number') bitMap.set(b, i < pBits.length ? pBits[i] : '0');
                    }
                }
            }

            // Drive current cycle `Q` outputs of sequential registers (handling active async reset!)
            for (const cell of Object.values(mod.cells)) {
                if (!cell.isSequential) continue;
                const rKey = `${prefix}${cell.name}`;
                let qBits = regCurBits.get(rKey) || new Array((cell.connections.Q || []).length).fill('0');
                if (cell.type === '$adff') {
                    const arstPol = asInt(cell.parameters, 'ARST_POLARITY', 1) !== 0;
                    const arstRaw = (cell.connections.ARST || []).map((b) => (typeof b === 'string' ? (b === '1' ? '1' : '0') : (bitMap.get(b) ?? '0')))[0] ?? '0';
                    const arstActive = arstPol ? arstRaw : builder.gate('not', [arstRaw], 'arst_n');
                    const arstVal = BigInt(decodeYosysParamValue(cell.rawParameters?.ARST_VALUE ?? '0'));
                    const rstConst = builder.constBits(arstVal, qBits.length);
                    qBits = builder.muxBits(arstActive, rstConst, qBits);
                    regCurBits.set(rKey, qBits);
                }
                const qConn = cell.connections.Q || [];
                for (let i = 0; i < qConn.length; i++) {
                    if (typeof qConn[i] === 'number') bitMap.set(qConn[i], qBits[i] ?? '0');
                }
            }

            // Emit combinational cells & recurse into submodules in topological order
            const combCells = orderCellsTopologically(Object.values(mod.cells));
            const readConn = (bitsSpec) => bitsSpec.map((b) => (typeof b === 'string' ? (b === '1' ? '1' : '0') : (bitMap.get(b) ?? '0')));
            const writeConn = (bitsSpec, gBits) => {
                for (let i = 0; i < bitsSpec.length; i++) {
                    if (typeof bitsSpec[i] === 'number') bitMap.set(bitsSpec[i], i < gBits.length ? gBits[i] : '0');
                }
            };

            for (const cell of combCells) {
                if (cell.isSubmodule && parsed.modules[cell.type]) {
                    const subMod = parsed.modules[cell.type];
                    const subIn = new Map();
                    for (const [cpName, cpBits] of Object.entries(cell.connections)) {
                        const pDef = subMod.ports[cpName];
                        if (!pDef) continue;
                        const dir = cell.portDirections?.[cpName] || pDef.direction;
                        if (dir === 'input' || dir === 'inout') subIn.set(cpName, readConn(cpBits));
                    }
                    const subOut = unrollInstanceCycle(cell.type, `${prefix}${cell.name}.`, subIn, cyc);
                    for (const [cpName, cpBits] of Object.entries(cell.connections)) {
                        const pDef = subMod.ports[cpName];
                        if (!pDef) continue;
                        const dir = cell.portDirections?.[cpName] || pDef.direction;
                        if (dir === 'output' || dir === 'inout') writeConn(cpBits, subOut.get(cpName) || []);
                    }
                } else {
                    const res = emitYosysCellToBuilder(cell, readConn, writeConn, builder, parsed);
                    for (const assm of res.assumes) {
                        builder.assertTrue(assm.bit);
                    }
                    for (const asrt of res.asserts) {
                        cycleAssertBits.push({ cycle: cyc, name: `${prefix}${asrt.name}`, bit: asrt.bit });
                    }
                }
            }

            // Compute next-state register values `D` (with `$adff` / `$sdff` reset muxes)
            const nextUpdates = [];
            for (const cell of Object.values(mod.cells)) {
                if (!cell.isSequential) continue;
                const rKey = `${prefix}${cell.name}`;
                const w = (cell.connections.Q || []).length;
                let nextBits = extendGateBits(readConn(cell.connections.D || []), w, false);

                if (cell.type === '$sdff') {
                    const srstPol = asInt(cell.parameters, 'SRST_POLARITY', 1) !== 0;
                    const srstRaw = readConn(cell.connections.SRST || ['0'])[0] ?? '0';
                    const srstActive = srstPol ? srstRaw : builder.gate('not', [srstRaw], 'srst_n');
                    const srstVal = BigInt(decodeYosysParamValue(cell.rawParameters?.SRST_VALUE ?? '0'));
                    nextBits = builder.muxBits(srstActive, builder.constBits(srstVal, w), nextBits);
                } else if (cell.type === '$adff') {
                    const arstPol = asInt(cell.parameters, 'ARST_POLARITY', 1) !== 0;
                    const arstRaw = readConn(cell.connections.ARST || ['0'])[0] ?? '0';
                    const arstActive = arstPol ? arstRaw : builder.gate('not', [arstRaw], 'arst_n');
                    const arstVal = BigInt(decodeYosysParamValue(cell.rawParameters?.ARST_VALUE ?? '0'));
                    nextBits = builder.muxBits(arstActive, builder.constBits(arstVal, w), nextBits);
                }
                nextUpdates.push([rKey, nextBits]);
            }
            for (const [rKey, nxt] of nextUpdates) {
                regCurBits.set(rKey, nxt);
            }

            const modOutputs = new Map();
            for (const [pName, pDef] of Object.entries(mod.ports)) {
                if (pDef.direction === 'output' || pDef.direction === 'inout') {
                    modOutputs.set(pName, readConn(pDef.bits));
                }
            }
            return modOutputs;
        }

        for (let cyc = 0; cyc < depth; cyc++) {
            const topPortBits = new Map();
            if (clkPort) topPortBits.set(clkPort, ['0']);
            const cycDecls = {};

            for (const p of primaryInputs) {
                if (!freeInitialState && rstPort && p.name === rstPort && resetCycles > 0) {
                    const rstBit = cyc < resetCycles ? '1' : '0';
                    topPortBits.set(p.name, [rstBit]);
                    cycDecls[p.name] = { fixedVal: cyc < resetCycles ? 1n : 0n, width: 1 };
                } else if (freeInitialState && rstPort && p.name === rstPort) {
                    // During inductive step, hold reset deasserted (`0`)
                    topPortBits.set(p.name, ['0']);
                    cycDecls[p.name] = { fixedVal: 0n, width: 1 };
                } else {
                    const vName = `c${cyc}_${p.name}`;
                    const bits = builder.declareBv(vName, p.width, 'input');
                    topPortBits.set(p.name, bits);
                    cycDecls[p.name] = { varName: vName, width: p.width, signed: p.signed };
                }
            }
            cycleInputDecls.push(cycDecls);
            unrollInstanceCycle(topName, '', topPortBits, cyc);
        }

        if (freeInitialState) {
            // 1-Step k-Induction: assume all assertions hold in cycles `0 .. depth-2`, check if any can fail at `depth-1`
            const hyp = cycleAssertBits.filter((a) => a.cycle < depth - 1);
            const concl = cycleAssertBits.filter((a) => a.cycle === depth - 1);
            for (const h of hyp) builder.assertTrue(h.bit);
            const allConclOk = concl.length === 0
                ? '1'
                : (concl.length === 1 ? concl[0].bit : builder.gate('and', concl.map((c) => c.bit), 'ind_concl_ok'));
            builder.assertFalse(allConclOk);
        } else {
            const allOk = cycleAssertBits.length === 0
                ? '1'
                : (cycleAssertBits.length === 1
                    ? cycleAssertBits[0].bit
                    : builder.gate('and', cycleAssertBits.map((c) => c.bit), 'bmc_all_ok'));
            builder.assertFalse(allOk);
        }

        const ir = createSolverIR({
            name: `${topName}_${freeInitialState ? 'KInduction' : 'BMC'}_${depth}cyc`,
            vars: builder.vars,
            constraints: builder.constraints,
            capabilities: [SOLVER_IR_CAPABILITIES.GATE_TSEITIN_LOWER]
        });

        return { ir, cycleInputDecls, cycleAssertBits };
    }

    // 1. Run Bounded Model Checking over `bmcDepth` cycles
    const bmc = buildUnrolledMiterIR({ depth: bmcDepth, freeInitialState: false });
    const bmcRes = await solveGoldenIR(bmc.ir, {
        backend: 'auto',
        preferNativeFortran,
        useVIGReindex: true,
        requireExact: true,
        seed
    });

    if (bmcRes.status === 'SAT') {
        // Extract exact cycle-by-cycle stimulus trace and replay on `simulateYosysModuleCycles`!
        const fullStim = [];
        for (let cyc = 0; cyc < bmcDepth; cyc++) {
            const decls = bmc.cycleInputDecls[cyc];
            const stimObj = {};
            for (const [pName, info] of Object.entries(decls)) {
                if ('fixedVal' in info) {
                    stimObj[pName] = info.fixedVal;
                } else {
                    const raw = bmcRes.assignment?.[info.varName];
                    let val = 0n;
                    if (typeof raw === 'bigint') val = raw;
                    else if (typeof raw === 'number') val = BigInt(raw);
                    else if (raw && typeof raw === 'object' && 'uint' in raw) val = BigInt(raw.uint);
                    else {
                        for (let b = 0; b < info.width; b++) {
                            if (Number(bmcRes.assignment?.[`${info.varName}[${b}]`] ?? 0) & 1) {
                                val |= (1n << BigInt(b));
                            }
                        }
                    }
                    stimObj[pName] = val;
                }
            }
            fullStim.push(stimObj);
        }

        const simCheck = simulateYosysModuleCycles(parsed, fullStim, {
            topModule: topName,
            initialRegs,
            defaultRegInit,
            autoClock: true,
            clockPort: clkPort
        });

        // Trim trace to the first failing cycle `t*` so the counterexample VCD stops cleanly right at the bug!
        const firstFailCyc = simCheck.formal.assertionFailures.length > 0
            ? simCheck.formal.assertionFailures[0].cycle
            : (bmcDepth - 1);
        const trimmedCycles = simCheck.cycles.slice(0, firstFailCyc + 1);

        // Build rich IEEE 1364-2001 `.vcd` waveform via `emitCounterexampleVCD`
        const vcdSignals = [];
        const seenNames = new Set();
        for (const [pName, pDef] of Object.entries(topMod.ports)) {
            if (pName === clkPort) continue;
            seenNames.add(pName);
            vcdSignals.push({ key: pName, name: pName, scope: [], width: pDef.width, kind: 'wire' });
        }
        for (const [nName, nDef] of Object.entries(topMod.netnames)) {
            if (nDef.hideName || seenNames.has(nName) || nName === clkPort) continue;
            seenNames.add(nName);
            vcdSignals.push({ key: nName, name: nName, scope: [], width: nDef.width, kind: 'reg' });
        }
        vcdSignals.push({ key: 'assert_failed', name: 'assert_failed', scope: [], width: 1, kind: 'reg' });

        const vcdCycles = trimmedCycles.map((c) => {
            const values = {};
            for (const sig of vcdSignals) {
                if (sig.key === 'assert_failed') {
                    values.assert_failed = c.cycle === firstFailCyc ? 1n : 0n;
                } else if (sig.key in c.ports) {
                    values[sig.key] = typeof c.ports[sig.key] === 'bigint' ? c.ports[sig.key] : 0n;
                } else if (sig.key in c.nets) {
                    values[sig.key] = typeof c.nets[sig.key] === 'bigint' ? c.nets[sig.key] : 0n;
                } else {
                    values[sig.key] = 0n;
                }
            }
            return { time: c.cycle * 10, values };
        });

        const vcdWaveform = emitCounterexampleVCD({
            topModule: topName,
            signals: vcdSignals,
            cycles: vcdCycles,
            timescale: '1ns',
            cyclePeriod: 10,
            includeClock: Boolean(clkPort),
            clockName: clkPort || 'clk'
        });

        const certificate = buildKleene3HardwareCertificate({
            designName: topName,
            verdict: KLEENE3.REFUTED,
            status: 'SAT',
            tileStats: {
                verificationMode: 'sequential_rtl_bmc',
                bmcDepth,
                failureCycle: firstFailCyc,
                failedAssertions: simCheck.formal.assertionFailures,
                stateRegisters: allRegs.length,
                cnfVars: bmcRes.telemetry?.cnfVars ?? 0,
                cnfClauses: bmcRes.telemetry?.cnfClauses ?? 0
            },
            tiersUsed: ['Tier0_YosysWordLevelFrontend', 'Tier3_SequentialTiledBMC_CDCL'],
            vcdWaveform,
            counterexampleTrace: {
                failureCycle: firstFailCyc,
                stimulusCycles: fullStim.slice(0, firstFailCyc + 1),
                failedAssertions: simCheck.formal.assertionFailures,
                finalPorts: trimmedCycles[trimmedCycles.length - 1]?.ports || {},
                finalNets: trimmedCycles[trimmedCycles.length - 1]?.nets || {}
            },
            solverIR: bmc.ir,
            solverResult: bmcRes
        });

        return {
            designName: topName,
            mode: 'sequential_bmc',
            verdict: KLEENE3.REFUTED,
            status: 'SAT',
            bmcDepth,
            failureCycle: firstFailCyc,
            failedAssertions: simCheck.formal.assertionFailures,
            stimulusCycles: fullStim.slice(0, firstFailCyc + 1),
            simulation: simCheck,
            vcdWaveform,
            certificate,
            backend: bmcRes.backend,
            wallMs: +(performance.now() - t0).toFixed(3)
        };
    }

    // 2. Optional 1-Step k-Induction Proof for Unbounded Cycle Safety!
    let kInductionReport = null;
    if (enableKInduction && bmcRes.status === 'UNSAT') {
        const kind = buildUnrolledMiterIR({ depth: Math.max(2, Math.min(bmcDepth, 4)), freeInitialState: true });
        const kindRes = await solveGoldenIR(kind.ir, {
            backend: 'auto',
            preferNativeFortran,
            useVIGReindex: true,
            requireExact: true,
            seed
        });
        kInductionReport = {
            inductiveUnboundedProof: kindRes.status === 'UNSAT',
            status: kindRes.status,
            backend: kindRes.backend,
            cnfClauses: kindRes.telemetry?.cnfClauses ?? 0
        };
    }

    const certificate = buildKleene3HardwareCertificate({
        designName: topName,
        verdict: bmcRes.status === 'UNSAT' ? KLEENE3.CONFIRMED : KLEENE3.INCONCLUSIVE,
        status: bmcRes.status,
        tileStats: {
            verificationMode: kInductionReport?.inductiveUnboundedProof ? 'sequential_bmc_and_k_induction' : 'sequential_rtl_bmc',
            bmcDepth,
            unboundedInductiveProof: Boolean(kInductionReport?.inductiveUnboundedProof),
            stateRegisters: allRegs.length,
            assertionsChecked: bmc.cycleAssertBits.length,
            cnfVars: bmcRes.telemetry?.cnfVars ?? 0,
            cnfClauses: bmcRes.telemetry?.cnfClauses ?? 0
        },
        tiersUsed: ['Tier0_YosysWordLevelFrontend', 'Tier3_SequentialTiledBMC_CDCL'],
        solverIR: bmc.ir,
        solverResult: bmcRes
    });

    return {
        designName: topName,
        mode: kInductionReport?.inductiveUnboundedProof ? 'sequential_bmc_and_k_induction' : 'sequential_bmc',
        verdict: bmcRes.status === 'UNSAT' ? KLEENE3.CONFIRMED : KLEENE3.INCONCLUSIVE,
        status: bmcRes.status,
        bmcDepth,
        kInductionReport,
        vcdWaveform: null,
        certificate,
        backend: bmcRes.backend,
        wallMs: +(performance.now() - t0).toFixed(3)
    };
}

// ---------------------------------------------------------------------------
// 5. Master End-to-End Verilog / SystemVerilog / Yosys-JSON 4-Tier Verifier
// ---------------------------------------------------------------------------

/**
 * Unified 4-Tier Compositional Hardware & RTL Verifier:
 *
 * Accepts either:
 *   - Raw **Verilog-2005 / SystemVerilog-2012 RTL source string** (auto-emulated via
 *     `emulateVerilogToYosysJson` with **0 bit-blasting** at ingest), OR
 *   - Pre-generated **Yosys `write_json` JSON object / string**!
 *
 * Automatically orchestrates:
 *   - **Tier 0:** Yosys JSON validation, `TileGraph` extraction, & Parastichy/Chiral/VIG Seam-Cutwidth detangling.
 *   - **Tier 1:** `GoldenGolayTileIdiomCache` multiscale Hadamard + Golay `(24, 12, d=8)` $O(1)$ cache lookup
 *     across repeated submodule instances (`EXACT` cache reuse without re-running GPU or CDCL!).
 *   - **Tier 2:** Dawn WebGPU `verifyTileExhaustiveGPU` (`<= 24`-bit combinational tiles with `0` CNF clauses!).
 *   - **Tier 3:** Compositional Assume-Guarantee Seam Checks, Selective CEGAR Super-Tile Widening
 *     (`T_A (+) T_B` keeping unrelated wide `$mul` tiles `100%` SEALED), or Multi-Cycle Clocked BMC / $k$-Induction
 *     (`fortran_cdcl` / `BandCDCL_Gloat252`), emitting IEEE 1364 `.vcd` waveforms on `REFUTED` and
 *     Lingo SHA-256-sealed `KLEENE3` certificates on `CONFIRMED`!
 */
export async function verifyVerilogOrYosysDesign(verilogOrYosysJson, {
    topModule = null,
    device = null,
    mode = 'auto', // 'auto' | 'compositional' | 'sequential_bmc' | 'pdr' | 'dpll_siqs'
    tileContracts = {},
    seamMaps = {},
    detangle = true,
    golayCache = null,
    bmcDepth = 8,
    enableKInduction = false,
    resetPort = null,
    resetCycles = 1,
    initialRegs = {},
    maxCpuSweepBits = 18,
    cdclBitCeiling = 32,
    maxTheoryRounds = 32,
    siqsFirstPreFactor = false,
    autoRouteMultiplicative = true,
    preferNativeFortran = true,
    seed = 1
} = {}) {
    const t0 = performance.now();
    const compiled = compileYosysDesignToSealedTiles(verilogOrYosysJson, {
        topModule,
        tileContracts,
        golayCache
    });
    const { parsedDesign, tileGraph, tiles, edges, golayCache: activeCache } = compiled;
    const seqInfo = designHasSequentialOrTopAsserts(parsedDesign);

    let autoClassification = null;
    if (mode === 'dpll_siqs' || (mode === 'auto' && autoRouteMultiplicative && Object.keys(tileContracts).length === 0)) {
        const {
            MULTIPLICATIVE_NORM_STRATEGIES,
            classifyRtlMultiplicativeStrategy,
            verifyEntangledRtlWithDpllSiqs
        } = await import('./GoldenSmtOptimizationUpgrades.js');

        autoClassification = classifyRtlMultiplicativeStrategy(parsedDesign, {
            topModule: parsedDesign.topModule,
            cdclBitCeiling
        });

        const shouldRouteDpllSiqs = mode === 'dpll_siqs' || (
            mode === 'auto'
            && Boolean(device)
            && autoClassification.strategy === MULTIPLICATIVE_NORM_STRATEGIES.DPLL_SIQS_THEORY_ORACLE
        );

        if (shouldRouteDpllSiqs) {
            const dpllOut = await verifyEntangledRtlWithDpllSiqs(parsedDesign, {
                topModule: parsedDesign.topModule,
                device,
                bmcDepth,
                resetCycles,
                cdclBitCeiling,
                maxTheoryRounds,
                siqsFirstPreFactor,
                preferNativeFortran,
                seed
            });
            return {
                ...dpllOut,
                mode: 'dpll_siqs',
                autoClassification,
                format: COMPOSITIONAL_TILED_SMT_FORMAT,
                parsedDesign,
                tileGraph,
                tiles,
                golayCacheStats: { ...activeCache.stats }
            };
        }
    }

    const resolvedMode = mode === 'auto'
        ? (seqInfo.hasSequential ? 'sequential_bmc' : 'compositional')
        : mode;

    if (resolvedMode === 'pdr') {
        const { verifySequentialYosysDesignPDR } = await import('./GoldenSmtOptimizationUpgrades.js');
        const pdrOut = await verifySequentialYosysDesignPDR(parsedDesign, {
            topModule: parsedDesign.topModule,
            golayLemmaCache: activeCache,
            preferNativeFortran,
            seed
        });
        return {
            ...pdrOut,
            mode: 'pdr',
            autoClassification,
            format: COMPOSITIONAL_TILED_SMT_FORMAT,
            tileGraph,
            golayCacheStats: { ...activeCache.stats }
        };
    }

    if (resolvedMode === 'sequential_bmc') {
        const bmcOut = await verifySequentialYosysDesignBMC(parsedDesign, {
            topModule: parsedDesign.topModule,
            bmcDepth,
            enableKInduction,
            resetPort,
            resetCycles,
            initialRegs,
            preferNativeFortran,
            seed
        });
        return {
            ...bmcOut,
            format: COMPOSITIONAL_TILED_SMT_FORMAT,
            tileGraph,
            golayCacheStats: { ...activeCache.stats }
        };
    }

    // Fast-path: Single-Module Combinational RTL with `<= 24` input bits & internal `$assert`/`$assume`
    // -> compile entire module directly to `verifyTileExhaustiveGPU` (`0` CNF bit-blasting!)
    const topModObj = parsedDesign.modules[parsedDesign.topModule];
    const hasNoSubmodules = Object.values(topModObj.cells).every((c) => !c.isSubmodule && !c.isSequential);
    if (hasNoSubmodules && Object.keys(tileContracts).length === 0) {
        const topGpuBundle = tryBuildWordLevelGpuSpecFromYosysModule(topModObj, parsedDesign);
        if (topGpuBundle && topGpuBundle.spec.hasFormalAssert) {
            const sweepRes = device
                ? await verifyTileExhaustiveGPU(device, topGpuBundle.compiled)
                : verifyTileExhaustiveCPU(topGpuBundle.compiled);

            let vcdWaveform = null;
            let counterexampleTrace = null;
            let topSimulationCheck = null;

            if (sweepRes.verdict === KLEENE3.REFUTED && sweepRes.counterexampleInputs) {
                const busValues = {};
                for (const [k, v] of Object.entries(sweepRes.counterexampleInputs)) {
                    busValues[k] = BigInt(v);
                }
                topSimulationCheck = simulateYosysModuleCycles(parsedDesign, [busValues], {
                    topModule: parsedDesign.topModule,
                    autoClock: false
                });
                Object.assign(busValues, topSimulationCheck.finalPorts, topSimulationCheck.finalNets);
                counterexampleTrace = {
                    failingTileIds: [parsedDesign.topModule],
                    busValues,
                    numCycles: 2
                };
                const vcdSigs = Object.entries(topModObj.ports).map(([pName, pDef]) => ({
                    key: pName,
                    name: pName,
                    scope: [],
                    width: pDef.width,
                    kind: 'wire'
                }));
                vcdSigs.push({ key: 'assert_failed', name: 'assert_failed', scope: [], width: 1, kind: 'reg' });
                const zeroVals = Object.fromEntries(vcdSigs.map((s) => [s.key, 0n]));
                const hitVals = Object.fromEntries(vcdSigs.map((s) => [s.key, s.key === 'assert_failed' ? 1n : (busValues[s.key] ?? 0n)]));
                vcdWaveform = emitCounterexampleVCD({
                    topModule: parsedDesign.topModule,
                    signals: vcdSigs,
                    cycles: [
                        { time: 0, values: zeroVals },
                        { time: 10, values: hitVals }
                    ],
                    timescale: '1ns',
                    cyclePeriod: 10,
                    includeClock: true,
                    clockName: 'clk'
                });
            }

            const certificate = buildKleene3HardwareCertificate({
                designName: parsedDesign.topModule,
                verdict: sweepRes.verdict,
                status: sweepRes.status,
                tileStats: {
                    totalTiles: 1,
                    sealedTilesNeverBlasted: [parsedDesign.topModule],
                    blastedTileIds: [],
                    cegarWideningCount: 0,
                    totalCnfClausesUsed: 0,
                    vectorsChecked: sweepRes.vectorsChecked
                },
                seamCutwidthBefore: 0,
                seamCutwidthAfter: 0,
                tiersUsed: ['Tier0_YosysWordLevelFrontend', 'Tier2_GPU_ExhaustiveSweep'],
                vcdWaveform,
                counterexampleTrace
            });

            return {
                designName: parsedDesign.topModule,
                format: COMPOSITIONAL_TILED_SMT_FORMAT,
                mode: 'compositional',
                verdict: sweepRes.verdict,
                status: sweepRes.status,
                parsedDesign,
                tileGraph,
                tiles,
                totalCnfClausesUsed: 0,
                sealedTilesNeverBlasted: [parsedDesign.topModule],
                blastedTileIds: [],
                cegarWidenings: [],
                vcdWaveform,
                counterexampleTrace,
                certificate,
                golayCacheStats: { ...activeCache.stats, golayExactReuseHits: 0 },
                gpuSweepStats: {
                    gpuExhaustiveSweepsRun: 1,
                    totalGpuVectorsChecked: sweepRes.vectorsChecked,
                    usedWebGPUDevice: Boolean(device)
                },
                topSimulationCheck,
                totalWallMs: +(performance.now() - t0).toFixed(3)
            };
        }
    }

    // Tier-1 Golay Idiom Cache + Tier-2 Dawn WebGPU Exhaustive Sweep Callback for `verifyCompositionalTileStack`!
    let golayExactReuseHits = 0;
    let gpuExhaustiveSweepsRun = 0;
    let totalGpuVectorsChecked = 0;

    const tier1AndTier2Callback = async (tile) => {
        const astForGolay = tile.metadata?.astForGolay;
        const hasCustomPerInstanceContract = Boolean(
            tileContracts[tile.id] || tileContracts[tile.metadata?.instanceName]
        );

        // 1. Check Tier-1 Multiscale Golay(24,12,d=8) Idiom Cache for repeated identical RTL module instances!
        if (astForGolay && !tile.isSuperTile && !hasCustomPerInstanceContract) {
            const gate = activeCache.lookupOrGateTile(astForGolay);
            if (gate.status === 'EXACT' && gate.certified && gate.verdict === KLEENE3.CONFIRMED) {
                golayExactReuseHits++;
                return {
                    verdict: KLEENE3.CONFIRMED,
                    vectorsSwept: 0,
                    fromGolayCache: true,
                    golayMsg12: gate.msg12
                };
            }
        }

        // 2. Run Tier-2 Word-Level Exhaustive GPU Tile Sweep (`<= 24` input bits, `0` CNF bit-blasting!)
        const gpuBundle = tile.metadata?.wordLevelGpuBundle;
        const hasExtraContract = Boolean(
            tile.preContract.predicate ||
            tile.preContract.emitIR ||
            tile.postContract.predicate ||
            tile.postContract.emitIR ||
            Object.entries(tile.preContract.ranges).some(([pName, [lo, hi]]) => {
                const p = tile.inputs.find((x) => x.name === pName);
                if (!p) return false;
                const defLo = p.signed && p.width > 1 ? -(1n << BigInt(p.width - 1)) : 0n;
                const defHi = p.signed && p.width > 1 ? ((1n << BigInt(p.width - 1)) - 1n) : ((1n << BigInt(p.width)) - 1n);
                return lo !== defLo || hi !== defHi;
            }) ||
            Object.entries(tile.postContract.ranges).some(([pName, [lo, hi]]) => {
                const p = tile.outputs.find((x) => x.name === pName);
                if (!p) return false;
                const defLo = p.signed && p.width > 1 ? -(1n << BigInt(p.width - 1)) : 0n;
                const defHi = p.signed && p.width > 1 ? ((1n << BigInt(p.width - 1)) - 1n) : ((1n << BigInt(p.width)) - 1n);
                return lo !== defLo || hi !== defHi;
            })
        );

        if (gpuBundle && !hasExtraContract && tile.totalInputBits <= TILE_SWEEP_MAX_INPUT_BITS) {
            const sweepRes = device
                ? await verifyTileExhaustiveGPU(device, gpuBundle.compiled)
                : verifyTileExhaustiveCPU(gpuBundle.compiled);
            gpuExhaustiveSweepsRun++;
            totalGpuVectorsChecked += sweepRes.vectorsChecked;

            let mappedCex = null;
            if (sweepRes.verdict === KLEENE3.REFUTED && sweepRes.counterexampleInputs) {
                const portMap = tile.metadata?.portMapSubToTop || {};
                const topInMap = {};
                for (const [subName, val] of Object.entries(sweepRes.counterexampleInputs)) {
                    topInMap[portMap[subName] || subName] = BigInt(val);
                }
                const outVals = typeof tile.evalBigInt === 'function' ? tile.evalBigInt(topInMap) : {};
                mappedCex = { ...topInMap, ...outVals };
            }

            if (sweepRes.verdict === KLEENE3.CONFIRMED && astForGolay && !tile.isSuperTile && !hasCustomPerInstanceContract) {
                activeCache.upsertCertifiedTile(astForGolay, {
                    verdict: KLEENE3.CONFIRMED,
                    certified: true,
                    moduleType: tile.metadata?.moduleType
                });
            }

            return {
                verdict: sweepRes.verdict,
                vectorsSwept: sweepRes.vectorsChecked,
                counterexample: mappedCex
            };
        }

        // Fall through to `verifyTileIsolated`'s general BigInt sweep / symbolic CDCL path,
        // and if confirmed on a reusable submodule, upsert into the Golay cache afterward!
        return null;
    };

    const stackReport = await verifyCompositionalTileStack({
        designName: parsedDesign.topModule,
        tiles,
        edges,
        seamMaps,
        detangle,
        gpuExhaustiveVerifier: tier1AndTier2Callback,
        maxCpuSweepBits,
        preferNativeFortran,
        seed
    });

    // Upsert any newly confirmed reusable submodule tiles certified via CPU/CDCL into `activeCache`
    for (const rep of stackReport.isolatedReports) {
        if (rep.verdict === KLEENE3.CONFIRMED) {
            const tObj = tiles.find((x) => x.id === rep.tileId);
            const hasCustom = tObj && Boolean(tileContracts[tObj.id] || tileContracts[tObj.metadata?.instanceName]);
            if (tObj?.metadata?.astForGolay && !tObj.isSuperTile && !hasCustom) {
                const existing = activeCache.lookupOrGateTile(tObj.metadata.astForGolay);
                if (!existing.certified) {
                    activeCache.upsertCertifiedTile(tObj.metadata.astForGolay, {
                        verdict: KLEENE3.CONFIRMED,
                        certified: true,
                        moduleType: tObj.metadata?.moduleType
                    });
                }
            }
        }
    }

    // If top-level `simulateYosysModuleCycles` can enrich a `REFUTED` counterexample with exact top-module VCD,
    // verify the counterexample against the full Yosys simulator!
    let topSimulationCheck = null;
    if (stackReport.verdict === KLEENE3.REFUTED && stackReport.counterexampleTrace?.busValues) {
        const topMod = parsedDesign.modules[parsedDesign.topModule];
        const topStim = {};
        for (const [pName, pDef] of Object.entries(topMod.ports)) {
            if (pDef.direction === 'input') {
                topStim[pName] = stackReport.counterexampleTrace.busValues[pName] ?? 0n;
            }
        }
        topSimulationCheck = simulateYosysModuleCycles(parsedDesign, [topStim], {
            topModule: parsedDesign.topModule,
            autoClock: false
        });
    }

    return {
        ...stackReport,
        format: COMPOSITIONAL_TILED_SMT_FORMAT,
        mode: 'compositional',
        parsedDesign,
        tileGraph,
        tiles,
        golayCacheStats: {
            ...activeCache.stats,
            golayExactReuseHits
        },
        gpuSweepStats: {
            gpuExhaustiveSweepsRun,
            totalGpuVectorsChecked,
            usedWebGPUDevice: Boolean(device)
        },
        topSimulationCheck,
        totalWallMs: +(performance.now() - t0).toFixed(3)
    };
}

export {
    KLEENE3,
    SOLVER_IR_CAPABILITIES,
    sealResultToLingo,
    verifyLingoSeal,
    emitCounterexampleVCD,
    parseVCD,
    buildKleene3HardwareCertificate
};
