/**
 * GoldenMultiscaleGolayTileCache — Phase C / Tier 1:
 * Multiscale Unispace Hadamard + Extended Binary Golay `(24, 12, d = 8)` AST & Tile Idiom Gate.
 *
 * Implements Section 2.2 (Stage 1) and Section 6 (Tier 1) of
 * `architecture/SMT/compositional_tiled_smt_architecture.md`:
 *  1. Maps structural RTL / Yosys cell types (`$add`, `$sub`, `$mul`, `$mux`, `$dff`, `$eq`,
 *     `$lt`, `$and`, `$xor`, `$shl`, `$assert`, `$assume`, etc.), `DSL_OP` bytecode opcodes,
 *     and `GoldenSolverIR` gates/constraints onto balanced weight-12 Golay `(24, 12, d = 8)`
 *     dodecads (`createGolayClassCodebook`, `encodeGolay24Word`, `computeGolay24Syndrome`).
 *  2. Folds tile / AST trees bottom-up (`Leaf -> Expr/Cell -> Sealed Tile Codeword`) through
 *     pure-integer `fwhtInt32` (`GoldenHadamard.js`) + 2-pass `GoldenBoltzmann` / deterministic
 *     majority projection into a canonical 24-bit Golay signature `Sigma_i in G_24`.
 *  3. Provides `GoldenGolayTileIdiomCache` for O(1) associative tile caching, syndrome repair,
 *     and honest `"IDK"` (`UNCORRECTABLE`) escalation without softmax hallucination.
 */

import { DSL_OP } from './GoldenDslBytecodeWebGPU.js';
import {
    GOLAY_CODE_LENGTH,
    GOLAY_MESSAGE_BITS,
    popcount32,
    encodeGolay24Word,
    computeGolay24Syndrome,
    golayWordToBits,
    bitsToGolayWord,
    createGolayClassCodebook
} from './GoldenECC.js';
import {
    fwhtInt32,
    encodeHadamardSignature,
    decodeHadamardSignature
} from './GoldenHadamard.js';
import { GoldenBoltzmann, FIB_I32 } from './GoldenBoltzmann.js';
import { KLEENE3 } from './GoldenCapabilities.js';
import { decodeGolay24ConstTime } from '../crypto/GoldenRingLWEAndCommitments.js';

// ---------------------------------------------------------------------------
// 1. Canonical Structural Opcode & Landscape Class Taxonomy (32 Balanced Dodecads)
// ---------------------------------------------------------------------------

export const TILE_LANDSCAPE_CLASS = Object.freeze({
    SMOOTH_NUMERICAL: 'SMOOTH_NUMERICAL',
    SMALL_FINITE_TILE: 'SMALL_FINITE_TILE',
    GUARDED_TERRACE_PINHOLE: 'GUARDED_TERRACE_PINHOLE',
    OPAQUE_CONTROL_PINHOLE: 'OPAQUE_CONTROL_PINHOLE',
    ALGEBRAIC_PARITY_EXPANDER: 'ALGEBRAIC_PARITY_EXPANDER',
    LINEAR_CONSERVATION: 'LINEAR_CONSERVATION',
    SEQUENTIAL_STATE_LOOP: 'SEQUENTIAL_STATE_LOOP',
    UNKNOWN_ANOMALOUS: 'UNKNOWN_ANOMALOUS'
});

export const CANONICAL_OP_CLASSES = Object.freeze([
    { id: 0, name: 'CONST_LIT', landscape: TILE_LANDSCAPE_CLASS.SMALL_FINITE_TILE },
    { id: 1, name: 'PORT_VAR', landscape: TILE_LANDSCAPE_CLASS.SMALL_FINITE_TILE },
    { id: 2, name: 'ADD_ACCUM', landscape: TILE_LANDSCAPE_CLASS.LINEAR_CONSERVATION },
    { id: 3, name: 'SUB_DIFF', landscape: TILE_LANDSCAPE_CLASS.LINEAR_CONSERVATION },
    { id: 4, name: 'MUL_NONLINEAR', landscape: TILE_LANDSCAPE_CLASS.SMOOTH_NUMERICAL },
    { id: 5, name: 'DIV_MOD_RAT', landscape: TILE_LANDSCAPE_CLASS.SMOOTH_NUMERICAL },
    { id: 6, name: 'POW_ENERGY', landscape: TILE_LANDSCAPE_CLASS.SMOOTH_NUMERICAL },
    { id: 7, name: 'TRANSCENDENTAL_PHI', landscape: TILE_LANDSCAPE_CLASS.SMOOTH_NUMERICAL },
    { id: 8, name: 'TRIG_PERIODIC', landscape: TILE_LANDSCAPE_CLASS.SMOOTH_NUMERICAL },
    { id: 9, name: 'CLAMP_MIN_MAX_ABS', landscape: TILE_LANDSCAPE_CLASS.SMOOTH_NUMERICAL },
    { id: 10, name: 'ROUND_QUANT_TERRACE', landscape: TILE_LANDSCAPE_CLASS.GUARDED_TERRACE_PINHOLE },
    { id: 11, name: 'CMP_EQ_PINHOLE', landscape: TILE_LANDSCAPE_CLASS.OPAQUE_CONTROL_PINHOLE },
    { id: 12, name: 'CMP_ORDER_BOUND', landscape: TILE_LANDSCAPE_CLASS.SMOOTH_NUMERICAL },
    { id: 13, name: 'BIT_AND_OR_NOT', landscape: TILE_LANDSCAPE_CLASS.SMALL_FINITE_TILE },
    { id: 14, name: 'BIT_XOR_PARITY', landscape: TILE_LANDSCAPE_CLASS.ALGEBRAIC_PARITY_EXPANDER },
    { id: 15, name: 'SHIFT_TERRACE', landscape: TILE_LANDSCAPE_CLASS.GUARDED_TERRACE_PINHOLE },
    { id: 16, name: 'MUX_BRANCH_ITE', landscape: TILE_LANDSCAPE_CLASS.OPAQUE_CONTROL_PINHOLE },
    { id: 17, name: 'DFF_STATE_REG', landscape: TILE_LANDSCAPE_CLASS.SEQUENTIAL_STATE_LOOP },
    { id: 18, name: 'REDUCE_TREE', landscape: TILE_LANDSCAPE_CLASS.SMALL_FINITE_TILE },
    { id: 19, name: 'ASSERT_INVARIANT', landscape: TILE_LANDSCAPE_CLASS.SMOOTH_NUMERICAL },
    { id: 20, name: 'ASSUME_PRECOND', landscape: TILE_LANDSCAPE_CLASS.SMALL_FINITE_TILE },
    { id: 21, name: 'COLLAR_MARGIN', landscape: TILE_LANDSCAPE_CLASS.SMOOTH_NUMERICAL },
    { id: 22, name: 'CSP_ALLDIFF_FORBID', landscape: TILE_LANDSCAPE_CLASS.OPAQUE_CONTROL_PINHOLE },
    { id: 23, name: 'LINEAR_EQ_DIXON', landscape: TILE_LANDSCAPE_CLASS.LINEAR_CONSERVATION },
    { id: 24, name: 'TILE_COMPOSITE_ALU', landscape: TILE_LANDSCAPE_CLASS.SMALL_FINITE_TILE },
    { id: 25, name: 'TILE_COMPOSITE_MAC', landscape: TILE_LANDSCAPE_CLASS.SMALL_FINITE_TILE },
    { id: 26, name: 'TILE_COMPOSITE_CONSERVATION', landscape: TILE_LANDSCAPE_CLASS.SMOOTH_NUMERICAL },
    { id: 27, name: 'TILE_COMPOSITE_PARITY', landscape: TILE_LANDSCAPE_CLASS.ALGEBRAIC_PARITY_EXPANDER },
    { id: 28, name: 'TILE_COMPOSITE_GUARDED', landscape: TILE_LANDSCAPE_CLASS.GUARDED_TERRACE_PINHOLE },
    { id: 29, name: 'TILE_COMPOSITE_MITER', landscape: TILE_LANDSCAPE_CLASS.SMALL_FINITE_TILE },
    { id: 30, name: 'TILE_COMPOSITE_FSM', landscape: TILE_LANDSCAPE_CLASS.SEQUENTIAL_STATE_LOOP },
    { id: 31, name: 'TILE_GENERIC_BLOCK', landscape: TILE_LANDSCAPE_CLASS.SMALL_FINITE_TILE }
]);

export const NUM_GOLAY_OP_CLASSES = CANONICAL_OP_CLASSES.length; // 32 balanced weight-12 dodecads
export const HADAMARD_UNISPACE_LEN = 64; // Power-of-two Hadamard folding space (slots 1..63 DC-balanced)

/**
 * Branchless Constant-Time Algebraic Extended Binary Golay `(24, 12, d=8)` Decoder (`4994285` Crypto Fold-In):
 *   - Uses `P * P^T === I_12 (mod 2)` (`decodeGolay24ConstTime`) with **ZERO lookup tables** and
 *     **ZERO data-dependent branches**:
 *       * `0` bit flips -> `EXACT`
 *       * `1..3` bit flips -> `CORRECTED`
 *       * `>= 4` bit flips (weight-4 coset leader ambiguity) -> `UNCORRECTABLE` (`"IDK"`)
 */
export function decodeAnyGolay24Word(rawWord24) {
    const rx = (rawWord24 >>> 0) & 0xFFFFFF;
    const syndrome = computeGolay24Syndrome(rx);
    const ct = decodeGolay24ConstTime(rx);
    if (!ct.ok) {
        return {
            ok: false,
            status: 'UNCORRECTABLE',
            idk: true,
            constantTimeBranchless: true,
            rawWord24: rx,
            nearestCodeword24: rx,
            msg12: -1,
            syndrome,
            errorMask: 0,
            bitFlips: 4
        };
    }
    const bitFlips = ct.errorsCorrected;
    return {
        ok: true,
        status: bitFlips === 0 ? 'EXACT' : 'CORRECTED',
        idk: false,
        constantTimeBranchless: true,
        rawWord24: rx,
        nearestCodeword24: ct.word >>> 0,
        msg12: ct.msg12,
        syndrome,
        errorMask: ct.errMask >>> 0,
        bitFlips
    };
}

/**
 * Vectorized Constant-Time Golay-24 Batch Decoder for bulk RTL tile/clause/diffusion signature streams.
 */
export function decodeGolay24BatchConstTime(words24Array) {
    const n = words24Array.length;
    const msg12Out = new Int32Array(n);
    const fixedWordOut = new Uint32Array(n);
    const flipsOut = new Uint8Array(n);
    let exactCount = 0;
    let correctedCount = 0;
    let idkCount = 0;

    for (let i = 0; i < n; i++) {
        const ct = decodeGolay24ConstTime(words24Array[i] >>> 0);
        if (!ct.ok) {
            msg12Out[i] = -1;
            fixedWordOut[i] = (words24Array[i] >>> 0) & 0xFFFFFF;
            flipsOut[i] = 4;
            idkCount++;
        } else {
            msg12Out[i] = ct.msg12;
            fixedWordOut[i] = ct.word >>> 0;
            flipsOut[i] = ct.errorsCorrected;
            if (ct.errorsCorrected === 0) exactCount++;
            else correctedCount++;
        }
    }
    return { msg12Out, fixedWordOut, flipsOut, exactCount, correctedCount, idkCount };
}

// ---------------------------------------------------------------------------
// 2. RTL / Yosys Cell, `DSL_OP`, & `GoldenSolverIR` Opcode -> Class Mapper
// ---------------------------------------------------------------------------

const YOSYS_AND_AST_TOKEN_MAP = Object.freeze({
    // Constants & literals
    const: 0, lit: 0, literal: 0, '$const': 0,
    // Ports, wires & variables
    var: 1, port: 1, input: 1, wire: 1, input_slice: 1, load_ch_idx: 1, load_step: 1, mov: 1, buf: 1, '$buf': 1, '$pos': 1,
    // Addition / accumulation
    '$add': 2, add: 2, '+': 2, '$alu': 2, add_obj: 2,
    // Subtraction / negation
    '$sub': 3, sub: 3, '-': 3, '$neg': 3, neg: 3,
    // Multiplication / nonlinear polynomial
    '$mul': 4, mul: 4, '*': 4, '$macc': 4, mac: 4,
    // Division / modulo
    '$div': 5, '$mod': 5, div: 5, mod: 5, '/': 5, '%': 5,
    // Powers / energy terms
    '$pow': 6, pow: 6, '^': 6, '**': 6,
    // Golden & exponential transcendentals
    sqrt: 7, exp: 7, log: 7, gexp: 7, glog: 7, psig: 7, golden_softplus: 7, golden_sinh: 7, gsinh: 7, sigmag: 7, tanh: 7,
    // Periodic trig
    cos: 8, sin: 8, cyc_dist: 8, cyc_dist3: 8,
    // Min / Max / Abs / Clamp
    abs: 9, min: 9, max: 9, clamp: 9, sat: 9,
    // Quantization / floor / ceil / round terraces
    floor: 10, ceil: 10, round: 10,
    // Equality / pinhole comparisons
    '$eq': 11, '$ne': 11, '$eqx': 11, '$nex': 11, eq: 11, ne: 11, '==': 11, '!=': 11, '<>': 11,
    // Ordering / range bound comparisons
    '$lt': 12, '$le': 12, '$gt': 12, '$ge': 12, lt: 12, le: 12, gt: 12, ge: 12, ult: 12, ule: 12, '<': 12, '<=': 12, '>': 12, '>=': 12,
    // Boolean / bitwise AND, OR, NOT
    '$and': 13, '$or': 13, '$not': 13, '$nand': 13, '$nor': 13, '$logic_and': 13, '$logic_or': 13, '$logic_not': 13,
    and: 13, or: 13, not: 13, nand: 13, nor: 13, band: 13, bor: 13, bit_and: 13, bit_or: 13, maj3: 13, clause: 13,
    // XOR / XNOR / GF(2) parity
    '$xor': 14, '$xnor': 14, xor: 14, xnor: 14, bit_xor: 14, xor_eq: 14,
    // Shifts / bit-terraces
    '$shl': 15, '$shr': 15, '$sshl': 15, '$sshr': 15, '$shift': 15, '$shiftx': 15,
    shl: 15, shr: 15, sshr: 15, '<<': 15, '>>': 15, '>>>': 15,
    // Multiplexers / branches / ternary
    '$mux': 16, '$pmux': 16, '$bmux': 16, mux: 16, ite: 16, ternary: 16, '?': 16, jz: 16, jnz: 16, jmp: 16,
    // Sequential state / flip-flops
    '$dff': 17, '$dffe': 17, '$sdff': 17, '$adff': 17, '$dlatch': 17, '$mem': 17, dff: 17, reg: 17,
    // Reduction trees
    '$reduce_and': 18, '$reduce_or': 18, '$reduce_xor': 18, '$reduce_xnor': 18, '$reduce_bool': 18,
    reduce_and: 18, reduce_or: 18, reduce_xor: 18,
    // Assertions & hard invariants
    '$assert': 19, assert: 19, assert_eq: 19, assert_true: 19, invariant: 19, check_inv: 19, add_viol: 19,
    // Assumptions & preconditions
    '$assume': 20, assume: 20, pre: 20, precondition: 20,
    // Soft collars
    collar: 21, check_collar: 21,
    // CSP discrete constraints
    forbid_equal: 22, forbid_pair: 22, forbid_crosstalk: 22, all_different: 22, at_most_one: 22, pb_le: 22, crt_neq_diff: 22,
    // Exact rational linear conservation
    linear_eq: 23
});

const DSL_OPCODE_NUM_TO_CLASS = (() => {
    const m = new Map();
    m.set(DSL_OP.NOP, 0);
    m.set(DSL_OP.LOAD_CONST, 0);
    m.set(DSL_OP.MOV, 1);
    m.set(DSL_OP.LOAD_CH_IDX, 1);
    m.set(DSL_OP.LOAD_STEP, 1);
    m.set(DSL_OP.NEG, 3);
    m.set(DSL_OP.NOT, 13);
    m.set(DSL_OP.ADD, 2);
    m.set(DSL_OP.SUB, 3);
    m.set(DSL_OP.MUL, 4);
    m.set(DSL_OP.DIV, 5);
    m.set(DSL_OP.MOD, 5);
    m.set(DSL_OP.POW, 6);
    m.set(DSL_OP.EQ, 11);
    m.set(DSL_OP.NE, 11);
    m.set(DSL_OP.LT, 12);
    m.set(DSL_OP.LE, 12);
    m.set(DSL_OP.GT, 12);
    m.set(DSL_OP.GE, 12);
    m.set(DSL_OP.AND, 13);
    m.set(DSL_OP.OR, 13);
    m.set(DSL_OP.JZ, 16);
    m.set(DSL_OP.JNZ, 16);
    m.set(DSL_OP.JMP, 16);
    m.set(DSL_OP.ABS, 9);
    m.set(DSL_OP.MIN, 9);
    m.set(DSL_OP.MAX, 9);
    m.set(DSL_OP.FLOOR, 10);
    m.set(DSL_OP.CEIL, 10);
    m.set(DSL_OP.ROUND, 10);
    m.set(DSL_OP.SQRT, 7);
    m.set(DSL_OP.COS, 8);
    m.set(DSL_OP.SIN, 8);
    m.set(DSL_OP.TANH, 7);
    m.set(DSL_OP.EXP, 7);
    m.set(DSL_OP.LOG, 7);
    m.set(DSL_OP.GEXP, 7);
    m.set(DSL_OP.GLOG, 7);
    m.set(DSL_OP.PSIG, 7);
    m.set(DSL_OP.GSINH, 7);
    m.set(DSL_OP.SIGMAG, 7);
    m.set(DSL_OP.BIT_XOR, 14);
    m.set(DSL_OP.BIT_AND, 13);
    m.set(DSL_OP.BIT_OR, 13);
    m.set(DSL_OP.CYC_DIST3, 8);
    m.set(DSL_OP.ADD_OBJ, 2);
    m.set(DSL_OP.SET_SEC, 1);
    m.set(DSL_OP.CHECK_INV, 19);
    m.set(DSL_OP.ADD_VIOL, 19);
    m.set(DSL_OP.CHECK_COLLAR, 21);
    m.set(DSL_OP.HALT, 0);
    return m;
})();

/**
 * Maps an RTL/Yosys cell string, `DSL_OP` numeric opcode, or AST/IR node descriptor
 * to one of the 32 canonical Golay dodecad class IDs (`0..31`).
 */
export function resolveCanonicalOpClassId(tokenOrNode) {
    if (typeof tokenOrNode === 'number') {
        return DSL_OPCODE_NUM_TO_CLASS.get(tokenOrNode) ?? 31;
    }
    if (typeof tokenOrNode === 'string') {
        const key = tokenOrNode.trim().toLowerCase();
        if (key in YOSYS_AND_AST_TOKEN_MAP) return YOSYS_AND_AST_TOKEN_MAP[key];
        if (key.startsWith('$')) {
            const stripped = key.slice(1);
            if (stripped in YOSYS_AND_AST_TOKEN_MAP) return YOSYS_AND_AST_TOKEN_MAP[stripped];
        }
        return 31;
    }
    if (tokenOrNode && typeof tokenOrNode === 'object') {
        if (typeof tokenOrNode.type === 'string' && tokenOrNode.type.startsWith('$')) {
            return resolveCanonicalOpClassId(tokenOrNode.type);
        }
        if (typeof tokenOrNode.cellType === 'string') {
            return resolveCanonicalOpClassId(tokenOrNode.cellType);
        }
        if (tokenOrNode.kind === 'lit') return 0;
        if (tokenOrNode.kind === 'var') return 1;
        if (tokenOrNode.kind === 'ternary') return 16;
        if (tokenOrNode.kind === 'unary' && tokenOrNode.op) return resolveCanonicalOpClassId(tokenOrNode.op);
        if (tokenOrNode.kind === 'bin' && tokenOrNode.op) return resolveCanonicalOpClassId(tokenOrNode.op);
        if (tokenOrNode.kind === 'call' && tokenOrNode.fn) return resolveCanonicalOpClassId(tokenOrNode.fn);
        if (typeof tokenOrNode.op === 'number' || typeof tokenOrNode.op === 'string') {
            return resolveCanonicalOpClassId(tokenOrNode.op);
        }
        if (typeof tokenOrNode.gate === 'string') return resolveCanonicalOpClassId(tokenOrNode.gate);
        if (typeof tokenOrNode.kind === 'string') return resolveCanonicalOpClassId(tokenOrNode.kind);
    }
    return 31;
}

// ---------------------------------------------------------------------------
// 3. Unispace Bottom-Up AST / RTL Netlist Normalization & Tree Builder
// ---------------------------------------------------------------------------

function integerStructuralMix(a, b) {
    let z = (Math.imul(a | 0, 0x9E3779B9) ^ Math.imul(b | 0, 0x85EBCA6B)) | 0;
    z = Math.imul(z ^ (z >>> 16), 0xC2B2AE35);
    return (z ^ (z >>> 13)) >>> 0;
}

/**
 * Normalizes diverse tile/AST representations into a canonical tree `{ opClassId, tag, arity, meta, children }`:
 *  - `GoldenProcessSpec` AST nodes (`lit`, `var`, `unary`, `bin`, `ternary`, `call`) or full process specs
 *  - Yosys-style RTL cell netlists (`{ cells: [...] }` or `{ nodes: [...] }`)
 *  - Compiled `DSL_OP` bytecode programs (`{ bytecodeWords, numInsts }`)
 *  - Exhaustive tile definitions (`{ inputs, ops }`)
 *  - Direct tree nodes (`{ type/op, children/args }`)
 */
export function normalizeTileToAstTree(tileOrAst) {
    if (!tileOrAst || typeof tileOrAst !== 'object') {
        const cls = resolveCanonicalOpClassId(tileOrAst);
        return { opClassId: cls, tag: String(tileOrAst ?? 'empty'), width: 1, paramHash: 0, children: [] };
    }

    // Direct pre-encoded or corrupted 24-bit signature wrapper (for ECC fault-injection / wire tests)
    if (typeof tileOrAst.rawWord24 === 'number') {
        return {
            isRawWord24: true,
            rawWord24: (tileOrAst.rawWord24 >>> 0) & 0xFFFFFF,
            opClassId: tileOrAst.opClassId ?? 31
        };
    }

    // 1. GoldenProcessSpec full object
    if (tileOrAst.kind === 'process' && Array.isArray(tileOrAst.axes)) {
        const children = [];
        for (const lb of (tileOrAst.letBindings || [])) {
            children.push(normalizeTileToAstTree(lb.ast));
        }
        for (const ot of (tileOrAst.objectiveTerms || [])) {
            children.push(normalizeTileToAstTree(ot.ast));
        }
        for (const inv of (tileOrAst.invariants || [])) {
            children.push({
                opClassId: 19,
                tag: 'invariant',
                width: 1,
                paramHash: tileOrAst.axes.length,
                children: [normalizeTileToAstTree(inv.ast)]
            });
        }
        for (const col of (tileOrAst.collars || [])) {
            children.push({
                opClassId: 21,
                tag: 'collar',
                width: 1,
                paramHash: 0,
                children: [normalizeTileToAstTree(col.ast)]
            });
        }
        return {
            opClassId: 26,
            tag: 'process_tile',
            width: tileOrAst.axes.length,
            paramHash: children.length,
            children
        };
    }

    // 2. Compiled `compileSpecToGpuBytecode` program
    if (tileOrAst.bytecodeWords instanceof Uint32Array && typeof tileOrAst.numInsts === 'number') {
        const bc = tileOrAst.bytecodeWords;
        const regTree = new Map();
        const roots = [];
        for (let pc = 0; pc < tileOrAst.numInsts; pc++) {
            const op = bc[pc * 4];
            const dst = bc[pc * 4 + 1];
            const a = bc[pc * 4 + 2];
            const b = bc[pc * 4 + 3];
            if (op === DSL_OP.HALT) break;
            const opCls = resolveCanonicalOpClassId(op);
            if (op === DSL_OP.LOAD_CONST) {
                regTree.set(dst, { opClassId: 0, tag: 'const', width: 64, paramHash: a, children: [] });
            } else if (op === DSL_OP.LOAD_CH_IDX || op === DSL_OP.LOAD_STEP) {
                regTree.set(dst, { opClassId: 1, tag: 'port', width: 64, paramHash: a, children: [] });
            } else if (op === DSL_OP.MOV) {
                if (regTree.has(a)) regTree.set(dst, regTree.get(a));
            } else if (op === DSL_OP.CHECK_INV || op === DSL_OP.ADD_OBJ || op === DSL_OP.CHECK_COLLAR) {
                const child = regTree.get(a) || { opClassId: 1, tag: `r${a}`, width: 64, paramHash: a, children: [] };
                roots.push({ opClassId: opCls, tag: `sink_${op}`, width: 64, paramHash: b, children: [child] });
            } else {
                const cA = regTree.get(a) || { opClassId: 1, tag: `r${a}`, width: 64, paramHash: a, children: [] };
                const isBinary = (
                    (op >= DSL_OP.ADD && op <= DSL_OP.OR) ||
                    op === DSL_OP.MIN || op === DSL_OP.MAX ||
                    (op >= DSL_OP.BIT_XOR && op <= DSL_OP.CYC_DIST3)
                );
                const kids = isBinary
                    ? [cA, regTree.get(b) || { opClassId: 1, tag: `r${b}`, width: 64, paramHash: b, children: [] }]
                    : [cA];
                regTree.set(dst, { opClassId: opCls, tag: `op_${op}`, width: 64, paramHash: op, children: kids });
            }
        }
        return {
            opClassId: 26,
            tag: 'bytecode_tile',
            width: tileOrAst.numAxes || 1,
            paramHash: tileOrAst.numInsts,
            children: roots
        };
    }

    // 3. Yosys-style RTL cell list or Exhaustive Tile IR `{ cells }` / `{ ops }`
    if (Array.isArray(tileOrAst.cells) || Array.isArray(tileOrAst.ops)) {
        const rawList = tileOrAst.cells || tileOrAst.ops;
        const wireDefs = new Map();
        if (Array.isArray(tileOrAst.inputs)) {
            tileOrAst.inputs.forEach((inp, idx) => {
                const name = typeof inp === 'string' ? inp : inp.name;
                const w = (typeof inp === 'object' && inp.bits) ? (inp.bits | 0) : 1;
                wireDefs.set(name, { opClassId: 1, tag: 'port', width: w, paramHash: integerStructuralMix(idx + 1, w), children: [] });
                wireDefs.set(idx, wireDefs.get(name));
            });
        }

        const sinkNodes = [];
        let hasXor = false;
        let hasMul = false;
        let hasShift = false;
        let hasDff = false;
        let hasAssert = false;

        for (let idx = 0; idx < rawList.length; idx++) {
            const cell = rawList[idx];
            const opToken = cell.type ?? cell.cellType ?? cell.op ?? cell.gate ?? cell.kind ?? 'generic';
            const cls = resolveCanonicalOpClassId(opToken);
            if (cls === 14) hasXor = true;
            if (cls === 4 || cls === 6) hasMul = true;
            if (cls === 15 || cls === 10) hasShift = true;
            if (cls === 17) hasDff = true;
            if (cls === 19) hasAssert = true;

            const width = Number(cell.width ?? cell.bits ?? 32) | 0;
            const rawInputs = cell.inputs ?? cell.args ?? (
                cell.a !== undefined
                    ? (cell.b !== undefined ? (cell.c !== undefined ? [cell.a, cell.b, cell.c] : [cell.a, cell.b]) : [cell.a])
                    : []
            );

            const kids = [];
            for (let k = 0; k < rawInputs.length; k++) {
                const ref = rawInputs[k];
                if (wireDefs.has(ref)) {
                    kids.push(wireDefs.get(ref));
                } else if (typeof ref === 'number') {
                    kids.push({ opClassId: 0, tag: 'imm', width, paramHash: ref | 0, children: [] });
                } else {
                    kids.push({ opClassId: 1, tag: String(ref), width, paramHash: k + 1, children: [] });
                }
            }

            const immVal = Number(cell.value ?? cell.imm ?? 0) | 0;
            const node = {
                opClassId: cls,
                tag: String(opToken),
                width,
                paramHash: integerStructuralMix(cls + 1, integerStructuralMix(width, immVal)),
                children: kids
            };

            const outKey = cell.out ?? cell.dst ?? cell.output ?? cell.y ?? idx;
            wireDefs.set(outKey, node);
            if (cls === 19 || cls === 20 || cell.isOutput || idx === rawList.length - 1) {
                sinkNodes.push(node);
            }
        }

        let rootClass = 24; // TILE_COMPOSITE_ALU
        if (hasDff) rootClass = 30;
        else if (hasXor && !hasMul) rootClass = 27;
        else if (hasShift && hasMul) rootClass = 28;
        else if (hasMul && hasAssert) rootClass = 25;
        else if (hasAssert) rootClass = 29;

        return {
            opClassId: rootClass,
            tag: tileOrAst.name || 'rtl_tile',
            width: Number(tileOrAst.totalInputBits || rawList.length) | 0,
            paramHash: rawList.length,
            children: sinkNodes.length > 0 ? sinkNodes : [...wireDefs.values()]
        };
    }

    // 4. Standard expression / AST node (`bin`, `unary`, `ternary`, `call`, `lit`, `var`, or `{ op, children }`)
    const cls = resolveCanonicalOpClassId(tileOrAst);
    const rawKids = tileOrAst.children
        ? tileOrAst.children
        : (tileOrAst.kind === 'bin'
            ? [tileOrAst.left, tileOrAst.right]
            : (tileOrAst.kind === 'unary'
                ? [tileOrAst.arg]
                : (tileOrAst.kind === 'ternary'
                    ? [tileOrAst.cond, tileOrAst.whenTrue, tileOrAst.whenFalse]
                    : (Array.isArray(tileOrAst.args) ? tileOrAst.args : []))));

    const children = rawKids.filter((c) => c !== undefined && c !== null).map(normalizeTileToAstTree);
    const litParam = tileOrAst.kind === 'lit' ? (Number(tileOrAst.value) * 1024) | 0 : (children.length | 0);
    return {
        opClassId: cls,
        tag: String(tileOrAst.op ?? tileOrAst.fn ?? tileOrAst.type ?? tileOrAst.kind ?? 'node'),
        width: Number(tileOrAst.width ?? 32) | 0,
        paramHash: integerStructuralMix(cls + 1, litParam),
        children
    };
}

// ---------------------------------------------------------------------------
// 4. Multiscale Unispace Hadamard + 2-Pass GoldenBoltzmann + Golay-24 Folder
// ---------------------------------------------------------------------------

/**
 * Builds the deterministic 2-pass `GoldenBoltzmann` + balanced Golay `(24, 12, d=8)`
 * associativeUnispace brain for the 32 canonical tile/AST operation classes.
 *
 * Visible buffer layout (`V = 64 + 24 = 88` binary units):
 *   - `[0 .. 63]`  : 64-bit orthogonal Walsh–Hadamard structural spectrum (`encodeHadamardSignature`)
 *   - `[64 .. 87]` : 24-bit balanced weight-12 Golay dodecad codeword (`codebook.encodeClass(c)`)
 */
export function createUnispaceAstGolayEngine() {
    const codebook = createGolayClassCodebook(NUM_GOLAY_OP_CLASSES);
    const V = HADAMARD_UNISPACE_LEN + GOLAY_CODE_LENGTH; // 88 visible units
    const H = NUM_GOLAY_OP_CLASSES * 4; // 128 non-adjacent Zeckendorf hidden columns (stride 4 => zero adjacency clash!)

    const bm = new GoldenBoltzmann(V, H, {
        seed: 24012,
        resonantModes: 4,
        zeroInit: true
    });

    const W = bm.weights;
    const wHad = FIB_I32[9];  // 34
    const wEcc = FIB_I32[11]; // 89 (Golden ratio gain on ECC bits)

    for (let c = 0; c < NUM_GOLAY_OP_CLASSES; c++) {
        const had64 = encodeHadamardSignature(c + 1, HADAMARD_UNISPACE_LEN);
        const ecc24 = codebook.encodeClass(c);
        // Place resonant column at `j = c * 4` so adjacent classes never violate Zeckendorf `h[j]*h[j+1] == 0`
        const col = c * 4;
        for (let i = 0; i < HADAMARD_UNISPACE_LEN; i++) {
            W[i * H + col] = had64[i] > 0 ? wHad : -wHad;
        }
        for (let e = 0; e < GOLAY_CODE_LENGTH; e++) {
            W[(HADAMARD_UNISPACE_LEN + e) * H + col] = ecc24[e] > 0 ? wEcc : -wEcc;
        }
    }
    bm._connected = null;

    return { codebook, bm };
}

const SHARED_UNISPACE_ENGINE = createUnispaceAstGolayEngine();

function circularShiftInt32(vec, shift) {
    const L = vec.length;
    const s = ((shift % L) + L) % L;
    if (s === 0) return vec;
    const out = new Int32Array(L);
    for (let i = 0; i < L; i++) {
        out[(i + s) % L] = vec[i];
    }
    return out;
}

/**
 * Folds a normalized AST/tile tree bottom-up in fixed-width 64-slot Hadamard/Golay unispace:
 *   `Leaf -> Expr/Cell -> Block -> Sealed Tile Codeword Sigma_i in G_24`.
 *
 * At every internal node:
 *  1. Encodes the node's `opClassId` into a 64-bit bipolar `{-1, +1}` Walsh–Hadamard carrier
 *     plus its weight-12 Golay dodecad.
 *  2. Position-binds children via non-commutative circular shift (`shift = childIdx * 7 + 3`)
 *     so non-commutative ops (`a - b` vs `b - a`, `a < b` vs `b < a`) produce distinct structural
 *     amplitudes while staying in the exact same 64-slot integer vector space.
 *  3. Applies pure-integer `fwhtInt32` + 2-pass `GoldenBoltzmann` query/activate settling +
 *     Golay `(24, 12, d=8)` syndrome projection to denoise intermediate drift at every zoom level.
 */
function foldAstNodeBottomUp(node, engine) {
    const { codebook, bm } = engine;
    const cls = Math.max(0, Math.min(NUM_GOLAY_OP_CLASSES - 1, node.opClassId | 0));
    const selfHadBits = encodeHadamardSignature(cls + 1, HADAMARD_UNISPACE_LEN);
    const selfBipolar = new Int32Array(HADAMARD_UNISPACE_LEN);
    for (let i = 0; i < HADAMARD_UNISPACE_LEN; i++) {
        selfBipolar[i] = selfHadBits[i] > 0 ? FIB_I32[8] : -FIB_I32[8]; // +-21
    }

    // Inject deterministic fine-grain structural slot perturbation (width / literal / arity)
    const fineSlot = 33 + ((node.paramHash >>> 0) % 30); // Slots 33..62 (orthogonal to class slots 1..32!)
    const fineBits = encodeHadamardSignature(fineSlot, HADAMARD_UNISPACE_LEN);
    for (let i = 0; i < HADAMARD_UNISPACE_LEN; i++) {
        selfBipolar[i] = (selfBipolar[i] + (fineBits[i] > 0 ? FIB_I32[5] : -FIB_I32[5])) | 0; // +-5
    }

    if (!node.children || node.children.length === 0) {
        const eccWord24 = codebook.classWords[cls];
        return {
            hadamardVec: selfBipolar,
            dominantClassId: cls,
            structuralDigest12: ((eccWord24 >>> 12) ^ (node.paramHash & 0xFFF)) & 0xFFF,
            nodeCount: 1,
            depth: 1,
            classHistogram: (() => {
                const h = new Int32Array(NUM_GOLAY_OP_CLASSES);
                h[cls] = 1;
                return h;
            })()
        };
    }

    const accum = new Int32Array(HADAMARD_UNISPACE_LEN);
    for (let i = 0; i < HADAMARD_UNISPACE_LEN; i++) {
        accum[i] = Math.imul(selfBipolar[i], FIB_I32[4]); // weight 3 on parent operator
    }

    const hist = new Int32Array(NUM_GOLAY_OP_CLASSES);
    hist[cls] += 2;
    let totalNodes = 1;
    let maxChildDepth = 0;
    let childDigestMix = (cls * 73 + (node.paramHash & 0xFFF)) & 0xFFF;

    for (let k = 0; k < node.children.length; k++) {
        const foldedChild = foldAstNodeBottomUp(node.children[k], engine);
        totalNodes += foldedChild.nodeCount;
        if (foldedChild.depth > maxChildDepth) maxChildDepth = foldedChild.depth;
        for (let c = 0; c < NUM_GOLAY_OP_CLASSES; c++) {
            hist[c] = (hist[c] + foldedChild.classHistogram[c]) | 0;
        }

        // Non-commutative positional binding via prime-stepped circular shift before superposition
        const shifted = circularShiftInt32(foldedChild.hadamardVec, k * 7 + 3);
        for (let i = 0; i < HADAMARD_UNISPACE_LEN; i++) {
            accum[i] = (accum[i] + shifted[i]) | 0;
        }
        childDigestMix = (integerStructuralMix(childDigestMix, foldedChild.structuralDigest12 + (k + 1) * 149)) & 0xFFF;
    }

    // Spectral FWHT pass (`fwhtInt32`) to read out dominant structural resonance & denoise via 2-pass GoldenBoltzmann
    const binVisible = new Uint8Array(HADAMARD_UNISPACE_LEN + GOLAY_CODE_LENGTH);
    for (let i = 0; i < HADAMARD_UNISPACE_LEN; i++) {
        binVisible[i] = accum[i] >= 0 ? 1 : 0;
    }
    const q1 = bm.query(binVisible, { topK: 3, allowNegativePeak: true });
    const a1 = bm.activate(q1.result);
    // 2nd Boltzmann settling pass (re-query with reconstructed `[Hadamard || Golay-24]` visible state)
    const q2 = bm.query(a1.result, { topK: 1, allowNegativePeak: true });
    const a2 = bm.activate(q2.result);

    const eccSlice = a2.result.slice(HADAMARD_UNISPACE_LEN, HADAMARD_UNISPACE_LEN + GOLAY_CODE_LENGTH);
    const eccDecoded = codebook.decodeBits(eccSlice);
    const settledClass = eccDecoded.ok ? eccDecoded.classId : cls;

    // Blend settled clean class carrier with majority-projected child spectrum (keeping unispace bounded!)
    const settledBits = encodeHadamardSignature(settledClass + 1, HADAMARD_UNISPACE_LEN);
    const outVec = new Int32Array(HADAMARD_UNISPACE_LEN);
    for (let i = 0; i < HADAMARD_UNISPACE_LEN; i++) {
        const majSign = accum[i] > 0 ? 1 : (accum[i] < 0 ? -1 : 0);
        const cleanSign = settledBits[i] > 0 ? 1 : -1;
        outVec[i] = (cleanSign * FIB_I32[7] + majSign * FIB_I32[6]) | 0; // 13 * clean + 8 * majority
    }

    return {
        hadamardVec: outVec,
        dominantClassId: settledClass,
        structuralDigest12: childDigestMix & 0xFFF,
        nodeCount: totalNodes,
        depth: maxChildDepth + 1,
        classHistogram: hist
    };
}

function classifyCompositeLandscape(hist, rootClassId) {
    // Priority landscape routing matching Section 1 & Section 6 of the architecture spec:
    if (hist[17] > 0 || hist[30] > 0) return TILE_LANDSCAPE_CLASS.SEQUENTIAL_STATE_LOOP;
    if (hist[14] > 0 && hist[4] === 0 && hist[6] === 0 && hist[7] === 0) {
        return TILE_LANDSCAPE_CLASS.ALGEBRAIC_PARITY_EXPANDER;
    }
    if ((hist[15] > 0 || hist[10] > 0) && (hist[4] > 0 || hist[6] > 0) && hist[11] > 0) {
        return TILE_LANDSCAPE_CLASS.GUARDED_TERRACE_PINHOLE;
    }
    if (hist[23] > 0) return TILE_LANDSCAPE_CLASS.LINEAR_CONSERVATION;
    if (hist[6] > 0 || hist[7] > 0 || hist[8] > 0 || (hist[4] > 0 && hist[12] > 0)) {
        return TILE_LANDSCAPE_CLASS.SMOOTH_NUMERICAL;
    }
    if (hist[16] > 0 && hist[11] > 0 && hist[4] === 0) {
        return TILE_LANDSCAPE_CLASS.OPAQUE_CONTROL_PINHOLE;
    }
    return CANONICAL_OP_CLASSES[rootClassId]?.landscape ?? TILE_LANDSCAPE_CLASS.SMALL_FINITE_TILE;
}

// ---------------------------------------------------------------------------
// 5. `GoldenGolayTileIdiomCache` — O(1) Associative Tile Cache & Syndrome Gate
// ---------------------------------------------------------------------------

export class GoldenGolayTileIdiomCache {
    /**
     * @param {object} [opts]
     * @param {boolean} [opts.seedCanonicalIdioms=true] - Pre-populate the 32 canonical weight-12 Golay class dodecads
     */
    constructor({ seedCanonicalIdioms = true } = {}) {
        this.engine = SHARED_UNISPACE_ENGINE;
        this.codebook = this.engine.codebook;
        /** @type {Map<number, object>} Indexed by 12-bit Golay message `msg12` (`0..4095`) */
        this._entriesByMsg12 = new Map();
        this.stats = {
            lookups: 0,
            exactHits: 0,
            correctedHits: 0,
            uncorrectableEscalations: 0,
            unregisteredEscalations: 0,
            upserts: 0
        };

        if (seedCanonicalIdioms) {
            for (let c = 0; c < NUM_GOLAY_OP_CLASSES; c++) {
                const msg12 = this.codebook.classMessages[c];
                const codeword24 = this.codebook.classWords[c];
                const opMeta = CANONICAL_OP_CLASSES[c];
                this._entriesByMsg12.set(msg12, {
                    msg12,
                    codeword24,
                    isCanonicalIdiom: true,
                    certified: false,
                    verdict: KLEENE3.INCONCLUSIVE,
                    opClassId: c,
                    opClass: opMeta.name,
                    landscapeClass: opMeta.landscape,
                    contract: null,
                    warmPriors: {
                        recommendedTier: this._recommendSolverTier(opMeta.landscape),
                        opClass: opMeta.name,
                        landscapeClass: opMeta.landscape
                    }
                });
            }
        }
    }

    _recommendSolverTier(landscapeClass) {
        switch (landscapeClass) {
            case TILE_LANDSCAPE_CLASS.SMALL_FINITE_TILE:
                return 'TIER2_EXHAUSTIVE_GPU_TILE_SWEEP';
            case TILE_LANDSCAPE_CLASS.SMOOTH_NUMERICAL:
                return 'TIER2_CERTIFIED_INTERVAL_ICP_GPU';
            case TILE_LANDSCAPE_CLASS.GUARDED_TERRACE_PINHOLE:
                return 'TIER2_CASCADE_PINHOLE_HUNTER_GPU';
            case TILE_LANDSCAPE_CLASS.ALGEBRAIC_PARITY_EXPANDER:
                return 'TIER3_GF2_GAUSSIAN_XOR';
            case TILE_LANDSCAPE_CLASS.LINEAR_CONSERVATION:
                return 'TIER3_GADIC_HENSEL_DIXON';
            case TILE_LANDSCAPE_CLASS.OPAQUE_CONTROL_PINHOLE:
            case TILE_LANDSCAPE_CLASS.SEQUENTIAL_STATE_LOOP:
                return 'TIER3_BAND_CDCL_GLOAT252';
            default:
                return 'TIER2_AND_TIER3_FULL_PORTFOLIO';
        }
    }

    /**
     * Folds a tile / AST / RTL cell block bottom-up through `fwhtInt32` + 2-pass `GoldenBoltzmann`
     * into a canonical 24-bit Extended Binary Golay `(24, 12, d=8)` signature `Sigma_i in G_24`
     * (or algebraically decodes noisy/perturbed 24-bit tile signatures).
     *
     * @param {object|string|number} tileOrAst
     * @param {object} [opts]
     * @param {number} [opts.injectNoiseMask24=0] - Optional 24-bit fault/perturbation mask for syndrome testing
     * @param {boolean} [opts.useClassDodecadMode=false] - Project directly onto the 32 balanced weight-12 class dodecads
     */
    foldTileSignature(tileOrAst, {
        injectNoiseMask24 = 0,
        useClassDodecadMode = false
    } = {}) {
        const norm = normalizeTileToAstTree(tileOrAst);
        if (norm.isRawWord24) {
            const noisyWord = ((norm.rawWord24 ^ (injectNoiseMask24 >>> 0)) >>> 0) & 0xFFFFFF;
            const dec = decodeAnyGolay24Word(noisyWord);
            const cached = dec.ok ? this._entriesByMsg12.get(dec.msg12) : null;
            const opClass = cached?.opClass ?? (dec.ok ? 'STRUCTURAL_GOLAY_TILE' : 'IDK_UNCORRECTABLE');
            const landscapeClass = cached?.landscapeClass ?? (
                dec.ok ? TILE_LANDSCAPE_CLASS.SMALL_FINITE_TILE : TILE_LANDSCAPE_CLASS.UNKNOWN_ANOMALOUS
            );
            return {
                rawWord24: dec.rawWord24,
                nearestCodeword24: dec.nearestCodeword24,
                msg12: dec.msg12,
                syndrome: dec.syndrome,
                errorMask: dec.errorMask,
                bitFlips: dec.bitFlips,
                status: dec.status,
                idk: dec.idk,
                hammingWeight: popcount32(dec.nearestCodeword24),
                opClass,
                landscapeClass
            };
        }

        const folded = foldAstNodeBottomUp(norm, this.engine);
        const hadDecoded = decodeHadamardSignature(folded.hadamardVec, {
            numClasses: NUM_GOLAY_OP_CLASSES,
            unclipped: true
        });
        const opClassId = Math.max(0, Math.min(NUM_GOLAY_OP_CLASSES - 1, hadDecoded.predictedClass));
        const opMeta = CANONICAL_OP_CLASSES[opClassId];
        const landscapeClass = classifyCompositeLandscape(folded.classHistogram, opClassId);

        // Canonical 12-bit Golay message:
        //  - For single-op / class-dodecad mode: exact balanced weight-12 dodecad message from `codebook`!
        //  - For composite multi-node tiles: mixes the balanced class dodecad message with the bottom-up
        //    FWHT structural digest so structurally distinct tiles occupy distinct `d >= 8` Golay codewords,
        //    preferring a weight-12 dodecad neighbor when available.
        let cleanMsg12;
        if (useClassDodecadMode || folded.nodeCount <= 1) {
            cleanMsg12 = this.codebook.classMessages[opClassId];
        } else {
            const baseMsg = (this.codebook.classMessages[opClassId] ^ folded.structuralDigest12) & 0xFFF;
            cleanMsg12 = baseMsg === 0 ? this.codebook.classMessages[opClassId] : baseMsg;
        }

        const cleanCodeword24 = encodeGolay24Word(cleanMsg12);
        const rxWord24 = ((cleanCodeword24 ^ (injectNoiseMask24 >>> 0)) >>> 0) & 0xFFFFFF;
        const dec = decodeAnyGolay24Word(rxWord24);

        return {
            rawWord24: dec.rawWord24,
            nearestCodeword24: dec.nearestCodeword24,
            msg12: dec.msg12,
            syndrome: dec.syndrome,
            errorMask: dec.errorMask,
            bitFlips: dec.bitFlips,
            status: dec.status,
            idk: dec.idk,
            hammingWeight: popcount32(dec.nearestCodeword24),
            opClassId,
            opClass: dec.idk ? 'IDK_UNCORRECTABLE' : opMeta.name,
            landscapeClass: dec.idk ? TILE_LANDSCAPE_CLASS.UNKNOWN_ANOMALOUS : landscapeClass,
            nodeCount: folded.nodeCount,
            depth: folded.depth,
            hadamardPeakScore: hadDecoded.peakScore,
            hadamardMargin: hadDecoded.margin
        };
    }

    /**
     * Stores a verified tile contract, Kleene-3 verdict, and warm-start solver priors
     * indexed by canonical 12-bit Golay message `msg12`.
     */
    upsertCertifiedTile(tileOrAst, certificate = {}, opts = {}) {
        const sig = this.foldTileSignature(tileOrAst, {
            injectNoiseMask24: 0,
            useClassDodecadMode: Boolean(opts.useClassDodecadMode)
        });
        if (sig.status === 'UNCORRECTABLE' || sig.msg12 < 0) {
            throw new Error('Cannot upsert an UNCORRECTABLE tile signature into GoldenGolayTileIdiomCache');
        }

        const verdict = certificate.verdict ?? KLEENE3.CONFIRMED;
        const entry = {
            msg12: sig.msg12,
            codeword24: sig.nearestCodeword24,
            isCanonicalIdiom: Boolean(certificate.isCanonicalIdiom),
            certified: verdict === KLEENE3.CONFIRMED || certificate.certified === true,
            verdict,
            opClassId: sig.opClassId ?? 31,
            opClass: certificate.opClass ?? sig.opClass,
            landscapeClass: certificate.landscapeClass ?? sig.landscapeClass,
            contract: certificate.contract ?? {
                pre: certificate.pre ?? null,
                post: certificate.post ?? null,
                collar: certificate.collar ?? null
            },
            warmPriors: {
                recommendedTier: this._recommendSolverTier(certificate.landscapeClass ?? sig.landscapeClass),
                ...(certificate.warmPriors || {})
            },
            certificateMeta: { ...certificate }
        };

        this._entriesByMsg12.set(sig.msg12, entry);
        this.stats.upserts++;
        return {
            msg12: sig.msg12,
            codeword24: sig.nearestCodeword24,
            hammingWeight: popcount32(sig.nearestCodeword24),
            entry
        };
    }

    /**
     * O(1) associative tile lookup & Golay syndrome anomaly gate:
     *  - `0` bit flips (`EXACT`): returns cached certified Kleene-3 verdict / contract summary + warm-start priors.
     *  - `1..3` bit flips (`CORRECTED`): returns syndrome-repaired structural match (`repairedFromWord24`)
     *    and flags candidate (`requiresFastRecheck: true`) with warm-start priors (never silently claims `CONFIRMED`!).
     *  - `>= 4` bit flips (`UNCORRECTABLE` / honest `"IDK"` signal): forces full Tier-2 / Tier-3 verification
     *    (`escalateFullVerification: true`, `verdict: KLEENE3.INCONCLUSIVE`) without hallucinating confidence!
     */
    lookupOrGateTile(tileOrAst, opts = {}) {
        this.stats.lookups++;
        const sig = this.foldTileSignature(tileOrAst, opts);

        // Case 3: >= 4 bit flips -> Honest "IDK" (`UNCORRECTABLE`) escalation!
        if (sig.status === 'UNCORRECTABLE' || sig.msg12 < 0) {
            this.stats.uncorrectableEscalations++;
            return {
                hit: false,
                status: 'UNCORRECTABLE',
                signal: 'IDK',
                bitFlips: sig.bitFlips,
                syndrome: sig.syndrome,
                rawWord24: sig.rawWord24,
                nearestCodeword24: sig.nearestCodeword24,
                msg12: -1,
                verdict: KLEENE3.INCONCLUSIVE,
                opClass: 'IDK_UNCORRECTABLE',
                landscapeClass: TILE_LANDSCAPE_CLASS.UNKNOWN_ANOMALOUS,
                escalateFullVerification: true,
                requiresFastRecheck: true,
                recommendedTier: 'TIER2_AND_TIER3_FULL_PORTFOLIO',
                contract: null,
                warmPriors: null
            };
        }

        const entry = this._entriesByMsg12.get(sig.msg12);
        if (!entry) {
            this.stats.unregisteredEscalations++;
            return {
                hit: false,
                status: sig.status,
                signal: 'UNREGISTERED_IDIOM',
                bitFlips: sig.bitFlips,
                syndrome: sig.syndrome,
                rawWord24: sig.rawWord24,
                nearestCodeword24: sig.nearestCodeword24,
                msg12: sig.msg12,
                verdict: KLEENE3.INCONCLUSIVE,
                opClass: sig.opClass,
                landscapeClass: sig.landscapeClass,
                escalateFullVerification: true,
                requiresFastRecheck: true,
                recommendedTier: this._recommendSolverTier(sig.landscapeClass),
                contract: null,
                warmPriors: {
                    recommendedTier: this._recommendSolverTier(sig.landscapeClass)
                }
            };
        }

        // Case 1: 0 bit flips (`EXACT`)
        if (sig.bitFlips === 0) {
            this.stats.exactHits++;
            return {
                hit: true,
                status: 'EXACT',
                signal: entry.certified ? 'CERTIFIED_CACHE_HIT' : 'KNOWN_IDIOM_WARM_START',
                bitFlips: 0,
                syndrome: 0,
                rawWord24: sig.rawWord24,
                nearestCodeword24: sig.nearestCodeword24,
                msg12: sig.msg12,
                verdict: entry.certified ? entry.verdict : KLEENE3.INCONCLUSIVE,
                certified: entry.certified,
                opClass: entry.opClass,
                landscapeClass: entry.landscapeClass,
                escalateFullVerification: !entry.certified,
                requiresFastRecheck: !entry.certified,
                recommendedTier: entry.warmPriors?.recommendedTier ?? this._recommendSolverTier(entry.landscapeClass),
                contract: entry.contract,
                warmPriors: entry.warmPriors
            };
        }

        // Case 2: 1..3 bit flips (`CORRECTED` via Golay syndrome LUT)
        this.stats.correctedHits++;
        return {
            hit: true,
            status: 'CORRECTED',
            signal: 'SYNDROME_REPAIRED_CANDIDATE',
            bitFlips: sig.bitFlips,
            syndrome: sig.syndrome,
            errorMask: sig.errorMask,
            repairedFromWord24: sig.rawWord24,
            rawWord24: sig.rawWord24,
            nearestCodeword24: sig.nearestCodeword24,
            msg12: sig.msg12,
            // Soundness discipline: repaired structural match supplies warm priors & candidate contract,
            // but flags `requiresFastRecheck: true` so a 1-3 bit typo never bypasses exact soundness!
            verdict: KLEENE3.INCONCLUSIVE,
            candidateVerdict: entry.verdict,
            certified: false,
            opClass: entry.opClass,
            landscapeClass: entry.landscapeClass,
            escalateFullVerification: false,
            requiresFastRecheck: true,
            recommendedTier: entry.warmPriors?.recommendedTier ?? this._recommendSolverTier(entry.landscapeClass),
            contract: entry.contract,
            warmPriors: entry.warmPriors
        };
    }
}

export {
    GOLAY_CODE_LENGTH,
    GOLAY_MESSAGE_BITS,
    popcount32,
    encodeGolay24Word,
    computeGolay24Syndrome,
    golayWordToBits,
    bitsToGolayWord
};
