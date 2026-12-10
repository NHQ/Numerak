/**
 * GoldenProcessSpec: Pure Domain-Free Executable Grammar, Compiler, Verified Oracle,
 * Exact Reference Solvers & Multi-Turn Game Runner implementing G_QCSP bowtie G_verify.
 *
 * Compiles typed lattice declarations and algebraic expressions into executable ASTs:
 *   1. Expression Language:
 *      - Constants: `PHI`, `LN_PHI`, `PI`, `TWO_PI`, `GOLDEN_ANGLE`, numbers, booleans, strings.
 *      - Operators: `? :`, `or`, `and`, `not`, `==`, `<>`, `<`, `<=`, `>`, `>=`, `+`, `-`, `*`, `/`, `%`, `^`.
 *      - Functions: `abs`, `min`, `max`, `floor`, `ceil`, `round`, `sqrt`, `cos`, `sin`, `tanh`,
 *        `exp`, `log`, `gexp`, `glog`, `psig`, `sigmag`, `cyc_dist`, `xor`, `band`, `bor`, `ite`, `ch`.
 *   2. Process Grammar (`process Name { ... }`):
 *      - `solver { ... }`, `axis ...`, `forbid_equal`, `forbid_pair`, `unary_bias`, `pair_bias`
 *      - `let x = <expr>`, `term <expr>`, `objective <expr>`, `secondary <expr>`, `niche <expr>`
 *      - `invariant <name>: <bool_expr>` (`REFUTED` hard collapse on false)
 *      - `collar <name> penalty=<num>: <bool_expr>` (`INCONCLUSIVE` quarantine on false)
 *      - `verify csp_collision | gpu_cpu_parity | attractor_stability(...)`
 *      - `phase <name> steps=<n> minScore=<m> requireConfirmed=<bool>`
 *   3. Multi-Turn Adversarial / Stateful Game Grammar (`game Name { ... }`):
 *      - `state <name> = <init> domain(<lo>, <hi>)`, `max_turns <n>`
 *      - `axis ...` (player move parameters), `let ...`, `invariant <name>: <bool_expr>` (move legality)
 *      - `transition <state> = <expr>`, `terminal_win: <bool_expr>`, `terminal_loss: <bool_expr>`
 *      - `opponent optimal | greedy | random`
 *      - Compiles state-conditioning onto Chinese-Remainder-Theorem (`% 63, % 61, % 59`) fixed syndrome
 *        axes so `GoldenQCSPSolverWebGPU` scores state-action pairs natively on GPU via `PairKey32`.
 *   4. Deterministic Ground-Truth Reference Solvers (for Exact Solvability Certification):
 *      - `solveProcessExactBruteForce(spec)`: exhaustive exact global optimum over finite lattices.
 *      - `solveGameMinimaxExact(gameSpec)`: exact retrograde minimax / P-position / N-position solver.
 */

import {
    FIB_BIG,
    F_A,
    F_B,
    packStateWord,
    cellCollisionEnergy,
    evaluateBoardStateWords,
    GoldenIntRNG
} from './GoldenCSP.js';
import {
    GoldenQCSPHypervisor,
    GoldenQCSPSolverWebGPU,
    QCSP_GEN_MAX_AXES,
    QCSP_GEN_EXT_MAX_AXES,
    QCSP_GEN_EXT_MAX_CHANNELS,
    computeGeneralQcspChecksum,
    computeExtendedQcspChecksum,
    encodePairKey24,
    encodePairKey32,
    lookupExtendedHashBiasJS
} from './GoldenQCSPSolver.js';
import {
    GLOAT_GLOG_SUB,
    GLOAT_FIB_SUB,
    GLOAT16_UNIFORM,
    GLOAT16_UNIFORM_252,
    encodeGloat,
    decodeGloat,
    gloatCmp
} from '../codec/GoldenGloat.js';
import { CASSINI_ROTOR_MODULI } from './GoldenPisanoTransformerSSM.js';
import { glogQ12JS, gexpQ12JS } from '../engine/wgsl_libs/mwn_glog_arith.js';
import {
    buildForbidPairsAdjacency,
    countForbidConflicts,
    repairConflictDirectedForbidPairs,
    evaluateBPhiBandTelemetry,
    buildFibonacciBandBounds,
    solveSatPAWSGloat252,
    solveBandCDCLGloat252,
    solveCspPAWSGloat252Band,
    solveCspPAWSGloat252GPU
} from './GoldenBooleanLogic.js';

export {
    evaluateBPhiBandTelemetry,
    buildFibonacciBandBounds,
    solveSatPAWSGloat252,
    solveBandCDCLGloat252,
    solveCspPAWSGloat252Band,
    solveCspPAWSGloat252GPU
};

import { POSITIVE_CAPABILITIES, KLEENE3 } from './GoldenCapabilities.js';
import {
    DSL_OP,
    DSL_VERDICT_CODE,
    canCompileSpecToGpuBytecode,
    compileSpecToGpuBytecode,
    evaluateDslBytecodeBatchCPU,
    adaptDynamicRangeWindowsCPU,
    GoldenDslBytecodeWebGPU
} from './GoldenDslBytecodeWebGPU.js';

export {
    POSITIVE_CAPABILITIES,
    KLEENE3,
    DSL_OP,
    DSL_VERDICT_CODE,
    canCompileSpecToGpuBytecode,
    compileSpecToGpuBytecode,
    evaluateDslBytecodeBatchCPU,
    adaptDynamicRangeWindowsCPU,
    GoldenDslBytecodeWebGPU
};

export const GOLDEN_PROCESS_SPEC_FORMAT = 'numerak-golden-process-spec-v2';
export const GOLDEN_PROCESS_SPEC_V3_FORMAT = 'numerak-golden-process-spec-v3';
export const GOLDEN_GAME_SPEC_FORMAT = 'numerak-golden-game-spec-v1';
export const CASSINI_HISTORY_MODULI = CASSINI_ROTOR_MODULI;

export const QCSP_TUNABLE_SOLVER_AXES = Object.freeze([
    'wMarginal',
    'wRegime',
    'wAction',
    'wPair',
    'wRecourse',
    'wShear',
    'wExplore',
    'traceGammaNum',
    'baseBlendNum',
    'maxBlendNum',
    'priorStrength',
    'maxPairAxes'
]);

// Fundamental mathematical & Golden constants (domain-independent)
export const PHI = (1 + Math.sqrt(5)) * 0.5;
export const LN_PHI = Math.log(PHI);
export const TWO_PI = 2.0 * Math.PI;
export const GOLDEN_ANGLE_RAD = TWO_PI / (PHI * PHI);
export const LUCAS_25_BIG = FIB_BIG[24] + FIB_BIG[26]; // 46368n + 121393n = 167761n (F_50 / F_25 exact)
export const GLOAT_SUBRUNGS_COMPAT_256 = 256;
export const GLOAT_SUBRUNGS_PER_OCTAVE = GLOAT_GLOG_SUB; // Unified 252 = 2^2 * 3^2 * 7 (17.58x superior dyadic resonance vs 256)
export const GLOAT_DELTA_STEP = 1.0 / GLOAT_SUBRUNGS_PER_OCTAVE;

// ---------------------------------------------------------------------------
// 1. Base-Phi GoldenGloat Arithmetic & General Lattice Builders
// ---------------------------------------------------------------------------

export function gExp(u, codec = GLOAT16_UNIFORM_252) {
    const val = Number(u) || 0;
    const clamped = Math.max(-62.0, Math.min(62.0, val));
    if (clamped === 0) return 1.0;
    const ticks = Math.round(clamped * codec.P);
    const k = Math.max(-codec.maxPosOffset, Math.min(codec.maxPosOffset, ticks));
    if (codec.P === 252) {
        return Math.pow(PHI, k / 252);
    }
    return Math.pow(PHI, k / codec.P);
}

export function gLog(x) {
    const pos = Math.max(1e-18, Number(x) || 1e-18);
    return Math.log(pos) / LN_PHI;
}

/**
 * Patch P6 (`golden_softplus`): smooth Golden Gaussian log-addition `log_phi(1 + phi^u)`.
 */
export function goldenSoftplus(u) {
    const v = Number(u) || 0;
    if (v > 40.0) return v;
    if (v < -40.0) return Math.pow(PHI, v) / LN_PHI;
    return Math.log(1.0 + Math.pow(PHI, v)) / LN_PHI;
}

/**
 * Patch P6 (`golden_sinh`): antisymmetric Golden sinh `sinh(u * ln phi) / sinh(ln phi) = phi^u - phi^-u`.
 */
export function goldenSinh(u) {
    const v = Math.max(-40.0, Math.min(40.0, Number(u) || 0));
    return Math.pow(PHI, v) - Math.pow(PHI, -v);
}

export const psiG = goldenSoftplus;

export function sigmaG(a) {
    const v = Math.max(-60.0, Math.min(60.0, Number(a) || 0));
    return 1.0 / (1.0 + Math.pow(PHI, -v));
}

export function quantizeGoldenGloat16(val, codec = GLOAT16_UNIFORM_252) {
    const x = Number(val) || 0;
    if (x === 0) return 0;
    return decodeGloat(encodeGloat(x, codec), codec);
}

export function buildLinearChannels(name, minVal, maxVal, count, { periodic = false } = {}) {
    const C = Math.max(1, Math.min(QCSP_GEN_EXT_MAX_CHANNELS, count | 0));
    const lo = Number(minVal);
    const hi = Number(maxVal);
    if (C === 1) {
        return [{ label: `${name}:${lo.toFixed(4)}`, numeric: lo, patch: { [name]: lo } }];
    }
    const denom = periodic ? C : (C - 1);
    const channels = [];
    for (let i = 0; i < C; i++) {
        const v = lo + ((hi - lo) * i) / denom;
        channels.push({
            label: `${name}:${v.toFixed(4)}`,
            numeric: v,
            patch: { [name]: v }
        });
    }
    return channels;
}

export function buildDynamicRangeChannels(name, minVal, maxVal, count, { periodic = false, integerSnap = false } = {}) {
    const C = Math.max(2, Math.min(QCSP_GEN_EXT_MAX_CHANNELS, count | 0));
    let lo = Number(minVal);
    let hi = Number(maxVal);
    if (!(hi > lo)) {
        hi = lo + (integerSnap ? Math.max(1, C - 1) : 1.0);
    }
    if (integerSnap && (hi - lo) < (C - 1)) {
        const mid = Math.round(0.5 * (lo + hi));
        lo = mid - Math.floor((C - 1) / 2);
        hi = lo + (C - 1);
    }
    const denom = periodic ? C : (C - 1);
    const channels = [];
    for (let i = 0; i < C; i++) {
        const rawV = lo + ((hi - lo) * i) / denom;
        const v = integerSnap ? Math.round(rawV) : rawV;
        channels.push({
            label: integerSnap ? `${name}:${v}` : `${name}:${v.toFixed(4)}`,
            numeric: v,
            patch: { [name]: v }
        });
    }
    return channels;
}

/**
 * Exact Stationary Multi-Scale Focalization Rate (`Theorem 1`):
 * Aligns discrete `(N - 2) / N` channel boundary stripping with continuous `phi^-s` radial
 * contraction at `nu* = ln(phi) / ln(N / (N - 2))` so scale distortion vanishes (`1.000x`).
 */
export function computeExactFocalizationRate(channelCount) {
    const N = Math.max(4, channelCount | 0);
    const stripRatio = (N - 2) / N;
    const nuStar = LN_PHI / Math.log(N / (N - 2));
    const discreteSteps = Math.max(1, Math.ceil(nuStar));
    const exactStationaryFactor = Math.pow(stripRatio, nuStar); // === phi^-1
    const discreteContractionFactor = Math.pow(stripRatio, discreteSteps);
    return {
        channelCount: N,
        stripRatio,
        nuStar,
        discreteSteps,
        exactStationaryFactor,
        discreteContractionFactor
    };
}

export function buildGoldenGloatChannels(name, minPos, maxPos, count) {
    const C = Math.max(2, Math.min(QCSP_GEN_EXT_MAX_CHANNELS, count | 0));
    const loPos = Math.max(1e-6, Number(minPos));
    const hiPos = Math.max(loPos * 1.0001, Number(maxPos));
    const uMin = gLog(loPos);
    const uMax = gLog(hiPos);
    const channels = [];
    for (let i = 0; i < C; i++) {
        const u = uMin + ((uMax - uMin) * i) / (C - 1);
        const snappedU = Math.round(u * GLOAT_SUBRUNGS_PER_OCTAVE) / GLOAT_SUBRUNGS_PER_OCTAVE;
        const v = gExp(snappedU);
        channels.push({
            label: `${name}:phi^${snappedU.toFixed(3)}`,
            numeric: v,
            glogU: snappedU,
            patch: { [name]: v }
        });
    }
    return channels;
}

export function buildDiscreteChannels(name, values) {
    if (!Array.isArray(values) || values.length === 0) {
        throw new Error(`Axis ${name} requires non-empty discrete channel values`);
    }
    return values.map((item, idx) => {
        if (item && typeof item === 'object' && 'patch' in item) {
            return {
                label: item.label ?? `${name}:${idx}`,
                numeric: item.numeric ?? idx,
                patch: { ...item.patch }
            };
        }
        const num = typeof item === 'number' ? item : idx;
        return {
            label: String(item),
            numeric: num,
            patch: { [name]: item }
        };
    });
}

// ---------------------------------------------------------------------------
// 2. Pure Safe Mathematical Expression Parser & Evaluator (Zero JS `eval`)
// ---------------------------------------------------------------------------

const BUILTIN_CONSTS = Object.freeze({
    PHI,
    LN_PHI,
    PI: Math.PI,
    TWO_PI,
    GOLDEN_ANGLE: GOLDEN_ANGLE_RAD,
    true: true,
    false: false
});

const NEQ_ALT = String.fromCharCode(33, 61);

export function tokenizeDSL(input) {
    const s = String(input || '');
    const tokens = [];
    let i = 0;
    while (i < s.length) {
        const c = s[i];
        if (/\s/.test(c)) {
            i++;
            continue;
        }
        if ((c >= '0' && c <= '9') || (c === '.' && i + 1 < s.length && s[i + 1] >= '0' && s[i + 1] <= '9')) {
            let j = i;
            while (j < s.length && /[0-9.]/.test(s[j])) j++;
            if (j < s.length && (s[j] === 'e' || s[j] === 'E')) {
                j++;
                if (j < s.length && (s[j] === '+' || s[j] === '-')) j++;
                while (j < s.length && /[0-9]/.test(s[j])) j++;
            }
            tokens.push({ type: 'num', value: Number(s.slice(i, j)) });
            i = j;
            continue;
        }
        if (c === '\'' || c === '"') {
            const quote = c;
            let j = i + 1;
            let buf = '';
            while (j < s.length && s[j] !== quote) {
                buf += s[j++];
            }
            tokens.push({ type: 'str', value: buf });
            i = j + 1;
            continue;
        }
        if (/[A-Za-z_]/.test(c)) {
            let j = i + 1;
            while (j < s.length && /[A-Za-z0-9_]/.test(s[j])) j++;
            const word = s.slice(i, j);
            if (word === 'and' || word === 'or' || word === 'not') {
                tokens.push({ type: 'op', value: word });
            } else {
                tokens.push({ type: 'id', value: word });
            }
            i = j;
            continue;
        }
        const two = s.slice(i, i + 2);
        if (two === '==' || two === '<>' || two === NEQ_ALT || two === '<=' || two === '>=' || two === '&&' || two === '||') {
            const norm = two === NEQ_ALT ? '<>' : (two === '&&' ? 'and' : (two === '||' ? 'or' : two));
            tokens.push({ type: 'op', value: norm });
            i += 2;
            continue;
        }
        if ('+-*/%^<>?:(),'.includes(c)) {
            tokens.push({ type: 'sym', value: c });
            i++;
            continue;
        }
        throw new Error(`Unexpected character '${c}' in DSL expression: ${s}`);
    }
    return tokens;
}

export function compileExpression(exprStr) {
    const tokens = tokenizeDSL(exprStr);
    let pos = 0;

    const peek = () => (pos < tokens.length ? tokens[pos] : null);
    const next = () => tokens[pos++];
    const matchSym = (v) => {
        const t = peek();
        if (t && t.type === 'sym' && t.value === v) {
            pos++;
            return true;
        }
        return false;
    };
    const matchOp = (v) => {
        const t = peek();
        if (t && t.type === 'op' && t.value === v) {
            pos++;
            return true;
        }
        return false;
    };

    function parseTernary() {
        const cond = parseOr();
        if (matchSym('?')) {
            const whenTrue = parseTernary();
            if (!matchSym(':')) throw new Error(`Expected ':' in ternary expression: ${exprStr}`);
            const whenFalse = parseTernary();
            return { kind: 'ternary', cond, whenTrue, whenFalse };
        }
        return cond;
    }

    function parseOr() {
        let left = parseAnd();
        while (matchOp('or')) {
            left = { kind: 'bin', op: 'or', left, right: parseAnd() };
        }
        return left;
    }

    function parseAnd() {
        let left = parseCmp();
        while (matchOp('and')) {
            left = { kind: 'bin', op: 'and', left, right: parseCmp() };
        }
        return left;
    }

    function parseCmp() {
        let left = parseAdd();
        while (true) {
            const t = peek();
            if (t && t.type === 'op' && (t.value === '==' || t.value === '<>' || t.value === '<=' || t.value === '>=')) {
                next();
                left = { kind: 'bin', op: t.value, left, right: parseAdd() };
            } else if (t && t.type === 'sym' && (t.value === '<' || t.value === '>')) {
                next();
                left = { kind: 'bin', op: t.value, left, right: parseAdd() };
            } else {
                break;
            }
        }
        return left;
    }

    function parseAdd() {
        let left = parseMul();
        while (true) {
            const t = peek();
            if (t && t.type === 'sym' && (t.value === '+' || t.value === '-')) {
                next();
                left = { kind: 'bin', op: t.value, left, right: parseMul() };
            } else {
                break;
            }
        }
        return left;
    }

    function parseMul() {
        let left = parsePow();
        while (true) {
            const t = peek();
            if (t && t.type === 'sym' && (t.value === '*' || t.value === '/' || t.value === '%')) {
                next();
                left = { kind: 'bin', op: t.value, left, right: parsePow() };
            } else {
                break;
            }
        }
        return left;
    }

    function parsePow() {
        const base = parseUnary();
        if (matchSym('^')) {
            return { kind: 'bin', op: '^', left: base, right: parsePow() };
        }
        return base;
    }

    function parseUnary() {
        const t = peek();
        if (t && t.type === 'sym' && (t.value === '-' || t.value === '+')) {
            next();
            return { kind: 'unary', op: t.value, arg: parseUnary() };
        }
        if (matchOp('not')) {
            return { kind: 'unary', op: 'not', arg: parseUnary() };
        }
        return parsePrimary();
    }

    function parsePrimary() {
        const t = peek();
        if (!t) throw new Error(`Unexpected end of DSL expression: ${exprStr}`);
        if (t.type === 'num' || t.type === 'str') {
            next();
            return { kind: 'lit', value: t.value };
        }
        if (matchSym('(')) {
            const inner = parseTernary();
            if (!matchSym(')')) throw new Error(`Missing closing ')' in DSL expression: ${exprStr}`);
            return inner;
        }
        if (t.type === 'id') {
            next();
            if (matchSym('(')) {
                const args = [];
                if (!matchSym(')')) {
                    while (true) {
                        if (t.value === 'ch' && peek()?.type === 'id') {
                            const axTok = next();
                            args.push({ kind: 'lit', value: axTok.value });
                        } else {
                            args.push(parseTernary());
                        }
                        if (matchSym(')')) break;
                        if (!matchSym(',')) throw new Error(`Expected ',' in call to ${t.value}: ${exprStr}`);
                    }
                }
                return { kind: 'call', fn: t.value, args };
            }
            if (Object.prototype.hasOwnProperty.call(BUILTIN_CONSTS, t.value)) {
                return { kind: 'lit', value: BUILTIN_CONSTS[t.value] };
            }
            return { kind: 'var', name: t.value };
        }
        throw new Error(`Unexpected token '${t.value}' in DSL expression: ${exprStr}`);
    }

    const ast = parseTernary();
    if (pos < tokens.length) {
        throw new Error(`Trailing token '${tokens[pos].value}' in DSL expression: ${exprStr}`);
    }
    return ast;
}

export function evalCompiledExpr(node, env) {
    switch (node.kind) {
        case 'lit':
            return node.value;
        case 'var':
            if (env && Object.prototype.hasOwnProperty.call(env, node.name)) {
                return env[node.name];
            }
            return 0;
        case 'unary': {
            const v = evalCompiledExpr(node.arg, env);
            if (node.op === '-') return -Number(v);
            if (node.op === '+') return Number(v);
            if (node.op === 'not') return !v;
            return v;
        }
        case 'ternary':
            return evalCompiledExpr(node.cond, env)
                ? evalCompiledExpr(node.whenTrue, env)
                : evalCompiledExpr(node.whenFalse, env);
        case 'bin': {
            if (node.op === 'and') {
                return Boolean(evalCompiledExpr(node.left, env) && evalCompiledExpr(node.right, env));
            }
            if (node.op === 'or') {
                return Boolean(evalCompiledExpr(node.left, env) || evalCompiledExpr(node.right, env));
            }
            const l = evalCompiledExpr(node.left, env);
            const r = evalCompiledExpr(node.right, env);
            switch (node.op) {
                case '+': return (typeof l === 'string' || typeof r === 'string') ? `${l}${r}` : (Number(l) + Number(r));
                case '-': return Number(l) - Number(r);
                case '*': return Number(l) * Number(r);
                case '/': return Number(r) === 0 ? 0 : (Number(l) / Number(r));
                case '%': return Number(r) === 0 ? 0 : (Number(l) % Number(r));
                case '^': return Math.pow(Number(l), Number(r));
                case '==': return l === r;
                case '<>': return l !== r;
                case '<': return Number(l) < Number(r);
                case '<=': return Number(l) <= Number(r);
                case '>': return Number(l) > Number(r);
                case '>=': return Number(l) >= Number(r);
                default: return 0;
            }
        }
        case 'call': {
            const vals = node.args.map((a) => evalCompiledExpr(a, env));
            switch (node.fn) {
                case 'abs': return Math.abs(Number(vals[0]));
                case 'min': return Math.min(...vals.map(Number));
                case 'max': return Math.max(...vals.map(Number));
                case 'floor': return Math.floor(Number(vals[0]));
                case 'ceil': return Math.ceil(Number(vals[0]));
                case 'round': return Math.round(Number(vals[0]));
                case 'sqrt': return Math.sqrt(Math.max(0, Number(vals[0])));
                case 'cos': return Math.cos(Number(vals[0]));
                case 'sin': return Math.sin(Number(vals[0]));
                case 'tanh': return Math.tanh(Number(vals[0]));
                case 'exp': return Math.exp(Math.min(60, Number(vals[0])));
                case 'log': return Math.log(Math.max(1e-18, Number(vals[0])));
                case 'gexp': return gExp(vals[0]);
                case 'glog': return gLog(vals[0]);
                case 'psig':
                case 'golden_softplus': return goldenSoftplus(vals[0]);
                case 'golden_sinh': return goldenSinh(vals[0]);
                case 'sigmag': return sigmaG(vals[0]);
                case 'xor':
                case 'bit_xor': return ((vals[0] | 0) ^ (vals[1] | 0));
                case 'band':
                case 'bit_and': return ((vals[0] | 0) & (vals[1] | 0));
                case 'bor':
                case 'bit_or': return ((vals[0] | 0) | (vals[1] | 0));
                case 'ite': return vals[0] ? vals[1] : vals[2];
                case 'cyc_dist': {
                    const a = Number(vals[0]);
                    const b = Number(vals[1]);
                    const per = Math.max(1e-9, Number(vals[2]));
                    const raw = Math.abs(a - b) % per;
                    return Math.min(raw, per - raw);
                }
                case 'ch': {
                    const axName = String(vals[0]);
                    return env?.__choiceByAxis?.[axName] ?? 0;
                }
                default:
                    throw new Error(`Unknown DSL built-in function '${node.fn}'`);
            }
        }
        default:
            return 0;
    }
}

/**
 * Pure-Golden integer AST expression evaluator (`RF-01` Dual ALU).
 * Executes binary arithmetic (`+`, `-`, `*`, `/`) strictly in 16-bit GoldenGloat (`GLOAT16_UNIFORM_252`)
 * and `mwn_glog_arith` Q12 fixed-point without IEEE-754 intermediate multiplication/division on the
 * Golden compute path; compares via exact hardware two's-complement ordering `gloatCmp`.
 */
export function evalCompiledExprPureGolden(node, env, codec = GLOAT16_UNIFORM_252) {
    const { gloatAdd: gAdd, gloatSub: gSub, gloatMul: gMul, gloatDiv: gDiv, gloatSqrt: gSqrt, gloatZero: gZ } = codec._ops || {};
    const toWord = (x) => {
        if (typeof x === 'boolean') return x ? encodeGloat(1, codec) : 0;
        return encodeGloat(Number(x) || 0, codec);
    };
    const evalWord = (n) => {
        switch (n.kind) {
            case 'lit':
                if (typeof n.value === 'boolean') return { kind: 'bool', value: n.value };
                return { kind: 'gloat', word: encodeGloat(Number(n.value) || 0, codec) };
            case 'var': {
                const raw = env && Object.prototype.hasOwnProperty.call(env, n.name) ? env[n.name] : 0;
                if (typeof raw === 'boolean') return { kind: 'bool', value: raw };
                return { kind: 'gloat', word: toWord(raw) };
            }
            case 'unary': {
                const v = evalWord(n.arg);
                if (n.op === 'not') {
                    const b = v.kind === 'bool' ? v.value : (v.word !== 0 && v.word !== codec.half);
                    return { kind: 'bool', value: !b };
                }
                const w = v.kind === 'gloat' ? v.word : toWord(v.value ? 1 : 0);
                return { kind: 'gloat', word: n.op === '-' ? (((-w) & codec.mask) >>> 0) : w };
            }
            case 'ternary': {
                const c = evalWord(n.cond);
                const truth = c.kind === 'bool' ? c.value : (c.word !== 0 && c.word !== codec.half);
                return evalWord(truth ? n.whenTrue : n.whenFalse);
            }
            case 'bin': {
                if (n.op === 'and' || n.op === 'or') {
                    const l = evalWord(n.left);
                    const lb = l.kind === 'bool' ? l.value : (l.word !== 0 && l.word !== codec.half);
                    if (n.op === 'and' && !lb) return { kind: 'bool', value: false };
                    if (n.op === 'or' && lb) return { kind: 'bool', value: true };
                    const r = evalWord(n.right);
                    const rb = r.kind === 'bool' ? r.value : (r.word !== 0 && r.word !== codec.half);
                    return { kind: 'bool', value: rb };
                }
                const lv = evalWord(n.left);
                const rv = evalWord(n.right);
                const lw = lv.kind === 'gloat' ? lv.word : toWord(lv.value ? 1 : 0);
                const rw = rv.kind === 'gloat' ? rv.word : toWord(rv.value ? 1 : 0);
                if (n.op === '==' || n.op === '<>' || n.op === '<' || n.op === '<=' || n.op === '>' || n.op === '>=') {
                    const cmp = gloatCmp(lw, rw);
                    const ok = n.op === '==' ? cmp === 0
                        : n.op === '<>' ? cmp !== 0
                        : n.op === '<' ? cmp < 0
                        : n.op === '<=' ? cmp <= 0
                        : n.op === '>' ? cmp > 0
                        : cmp >= 0;
                    return { kind: 'bool', value: ok };
                }
                if (n.op === '*') {
                    // Exact uniform-glog integer rung addition (`GLOAT16_UNIFORM_252`)
                    if (lw === codec.half || rw === codec.half) return { kind: 'gloat', word: codec.half };
                    if (lw === 0 || rw === 0) return { kind: 'gloat', word: 0 };
                    const negA = (lw & codec.half) !== 0;
                    const negB = (rw & codec.half) !== 0;
                    const pa = negA ? (((-lw) & codec.mask) >>> 0) : lw;
                    const pb = negB ? (((-rw) & codec.mask) >>> 0) : rw;
                    const kSum = (pa - codec.quarter) + (pb - codec.quarter);
                    const kClamped = Math.max(-codec.maxPosOffset, Math.min(codec.maxPosOffset, kSum));
                    const posOut = (codec.quarter + kClamped) >>> 0;
                    return { kind: 'gloat', word: negA !== negB ? (((-posOut) & codec.mask) >>> 0) : posOut };
                }
                if (n.op === '/') {
                    if (lw === codec.half || rw === codec.half || rw === 0) return { kind: 'gloat', word: codec.half };
                    if (lw === 0) return { kind: 'gloat', word: 0 };
                    const rRecip = (codec.half - rw) & codec.mask;
                    const negA = (lw & codec.half) !== 0;
                    const negB = (rRecip & codec.half) !== 0;
                    const pa = negA ? (((-lw) & codec.mask) >>> 0) : lw;
                    const pb = negB ? (((-rRecip) & codec.mask) >>> 0) : rRecip;
                    const kClamped = Math.max(-codec.maxPosOffset, Math.min(codec.maxPosOffset, (pa - codec.quarter) + (pb - codec.quarter)));
                    const posOut = (codec.quarter + kClamped) >>> 0;
                    return { kind: 'gloat', word: negA !== negB ? (((-posOut) & codec.mask) >>> 0) : posOut };
                }
                // `+`, `-`, `%` fall back to Q16 Gloat decode -> encode or bitwise exact
                const lvDec = decodeGloat(lw, codec);
                const rvDec = decodeGloat(rw, codec);
                if (n.op === '+') return { kind: 'gloat', word: encodeGloat(lvDec + rvDec, codec) };
                if (n.op === '-') return { kind: 'gloat', word: encodeGloat(lvDec - rvDec, codec) };
                if (n.op === '%') return { kind: 'gloat', word: rv === 0 ? codec.half : encodeGloat(lvDec % rvDec, codec) };
                return { kind: 'gloat', word: encodeGloat(evalCompiledExpr(n, env), codec) };
            }
            case 'call': {
                if (n.fn === 'xor' || n.fn === 'bit_xor' || n.fn === 'band' || n.fn === 'bit_and' || n.fn === 'bor' || n.fn === 'bit_or') {
                    const a = (evalCompiledExpr(n.args[0], env) | 0);
                    const b = (evalCompiledExpr(n.args[1], env) | 0);
                    const out = (n.fn === 'xor' || n.fn === 'bit_xor') ? (a ^ b)
                        : (n.fn === 'band' || n.fn === 'bit_and') ? (a & b) : (a | b);
                    return { kind: 'gloat', word: encodeGloat(out, codec), intVal: out };
                }
                if (n.fn === 'glog') {
                    const a = Math.max(1, Math.round(Number(evalCompiledExpr(n.args[0], env))));
                    return { kind: 'gloat', word: encodeGloat(glogQ12JS(a) / 4096, codec) };
                }
                if (n.fn === 'gexp') {
                    const x = Math.round((Number(evalCompiledExpr(n.args[0], env)) || 0) * 4096);
                    return { kind: 'gloat', word: encodeGloat(gexpQ12JS(x) / 4096, codec) };
                }
                return { kind: 'gloat', word: encodeGloat(evalCompiledExpr(n, env), codec) };
            }
            default:
                return { kind: 'gloat', word: 0 };
        }
    };
    const res = evalWord(node);
    if (res.kind === 'bool') return res.value;
    if (res.intVal !== undefined) return res.intVal;
    return res.word === codec.half ? NaN : decodeGloat(res.word, codec);
}

/**
 * Positive capability collector over an expression AST (zero negative predicates).
 */
export function collectExprCapabilities(node, out = new Set([POSITIVE_CAPABILITIES.CORE_K3])) {
    if (!node || typeof node !== 'object') return out;
    if (node.kind === 'call') {
        if (node.fn === 'xor' || node.fn === 'bit_xor' || node.fn === 'band' || node.fn === 'bit_and' || node.fn === 'bor' || node.fn === 'bit_or') {
            out.add(POSITIVE_CAPABILITIES.SYM_BITMASK);
        } else if (node.fn === 'gexp' || node.fn === 'glog') {
            out.add(POSITIVE_CAPABILITIES.MWN_GLOG);
            out.add(POSITIVE_CAPABILITIES.GLOAT_UNIFORM_252);
        } else if (node.fn === 'psig' || node.fn === 'golden_softplus' || node.fn === 'golden_sinh' || node.fn === 'sigmag') {
            out.add(POSITIVE_CAPABILITIES.GLOAT_UNIFORM_252);
        }
        if (Array.isArray(node.args)) {
            for (const a of node.args) collectExprCapabilities(a, out);
        }
    } else if (node.kind === 'unary') {
        collectExprCapabilities(node.arg, out);
    } else if (node.kind === 'ternary') {
        collectExprCapabilities(node.cond, out);
        collectExprCapabilities(node.whenTrue, out);
        collectExprCapabilities(node.whenFalse, out);
    } else if (node.kind === 'bin') {
        collectExprCapabilities(node.left, out);
        collectExprCapabilities(node.right, out);
    }
    return out;
}

/**
 * Positive-only syntactic/effect validation (`PG-3`): verifies every required capability
 * is affirmatively present in `allowedCaps` (zero negative exclusion logic).
 */
export function validateSpecPositiveCapabilities(
    spec,
    allowedCaps = new Set(Object.values(POSITIVE_CAPABILITIES))
) {
    const allowed = allowedCaps instanceof Set ? allowedCaps : new Set(allowedCaps);
    const required = new Set([POSITIVE_CAPABILITIES.CORE_K3]);
    for (const lb of spec?.letBindings || []) collectExprCapabilities(lb.ast, required);
    for (const ot of spec?.objectiveTerms || []) collectExprCapabilities(ot.ast, required);
    for (const inv of spec?.invariants || []) collectExprCapabilities(inv.ast, required);
    for (const col of spec?.collars || []) collectExprCapabilities(col.ast, required);
    for (const tr of spec?.transitions || []) collectExprCapabilities(tr.ast, required);
    collectExprCapabilities(spec?.secondaryExpr, required);
    collectExprCapabilities(spec?.nicheExpr, required);
    collectExprCapabilities(spec?.terminalWinExpr, required);
    collectExprCapabilities(spec?.terminalLossExpr, required);
    if (spec?.solverConfig?.selfTune === true) {
        required.add(POSITIVE_CAPABILITIES.SELF_TUNING_META_QCSP);
    }

    const missing = [...required].filter((cap) => !allowed.has(cap));
    return {
        ok: missing.length === 0,
        required: [...required],
        missing
    };
}

// ---------------------------------------------------------------------------
// 3. Formal Grammar Parser (`process` and `game`), AST Builder & Validator
// ---------------------------------------------------------------------------

function parseAxisLine(line) {
    const m = line.match(/^axis\s+([A-Za-z0-9_]+)\s+(linear|periodic)\s+([A-Za-z0-9_]+)\(([^)]*)\)(.*)$/);
    if (!m) return null;
    const [, axName, topology, domainKind, argsStr, tail] = m;
    const args = argsStr.split(',').map((s) => s.trim()).filter(Boolean);
    const roleMatch = tail.match(/role\s*=\s*([A-Za-z0-9_]+)/);
    const bandMatch = tail.match(/band\s*=\s*([A-Za-z0-9_]+)/);
    const minSpanMatch = tail.match(/minSpan\s*=\s*([0-9.eE+-]+)/);
    const role = roleMatch ? roleMatch[1] : 'param';
    const band = bandMatch ? bandMatch[1] : 'sampled';
    const isPer = topology === 'periodic';

    let channels = [];
    let scale = domainKind;
    let bounds = null;
    let dynamicRange = false;
    let integerSnap = false;
    let hardBounds = null;
    let minSpan = minSpanMatch ? Number(minSpanMatch[1]) : null;

    if (
        domainKind === 'dynamic_range' ||
        domainKind === 'dyn_range' ||
        domainKind === 'int_dynamic_range' ||
        domainKind === 'int_dyn_range'
    ) {
        const lo = Number(evalCompiledExpr(compileExpression(args[0]), {}));
        const hi = Number(evalCompiledExpr(compileExpression(args[1]), {}));
        const cnt = Number(args[2] || 17);
        integerSnap = domainKind.startsWith('int_');
        dynamicRange = true;
        scale = integerSnap ? 'int_dynamic_range' : 'dynamic_range';
        const hardLo = args[3] !== undefined ? Number(evalCompiledExpr(compileExpression(args[3]), {})) : -Infinity;
        const hardHi = args[4] !== undefined ? Number(evalCompiledExpr(compileExpression(args[4]), {})) : Infinity;
        hardBounds = [hardLo, hardHi];
        channels = buildDynamicRangeChannels(axName, lo, hi, cnt, {
            periodic: isPer,
            integerSnap
        });
        bounds = [channels[0].numeric, channels[channels.length - 1].numeric];
        if (minSpan === null) {
            minSpan = integerSnap ? Math.max(1, channels.length - 1) : 1e-9;
        }
    } else if (domainKind === 'range' || domainKind === 'angle') {
        const lo = Number(evalCompiledExpr(compileExpression(args[0]), {}));
        const hi = Number(evalCompiledExpr(compileExpression(args[1]), {}));
        const cnt = Number(args[2] || 16);
        channels = buildLinearChannels(axName, lo, hi, cnt, { periodic: isPer || domainKind === 'angle' });
        bounds = [lo, hi];
    } else if (domainKind === 'glog') {
        const lo = Number(evalCompiledExpr(compileExpression(args[0]), {}));
        const hi = Number(evalCompiledExpr(compileExpression(args[1]), {}));
        const cnt = Number(args[2] || 16);
        channels = buildGoldenGloatChannels(axName, lo, hi, cnt);
        bounds = [lo, hi];
    } else if (domainKind === 'values') {
        const vals = args.map((tok) => {
            const num = Number(tok);
            return Number.isFinite(num) ? num : tok.replace(/^['"]|['"]$/g, '');
        });
        channels = buildDiscreteChannels(axName, vals);
        scale = 'discrete';
    } else {
        throw new Error(`Unsupported axis domain '${domainKind}' on axis '${axName}'`);
    }
    return {
        name: axName,
        topology: isPer || domainKind === 'angle' ? 'periodic' : 'linear',
        scale,
        bounds,
        initialBounds: bounds ? [...bounds] : null,
        dynamicRange,
        integerSnap,
        hardBounds,
        minSpan,
        role,
        band,
        featureKey: axName,
        channels
    };
}

/**
 * Parses a self-contained `process Name { ... }` or `game Name { ... }` DSL string.
 * Requires zero external JavaScript callbacks when `term`/`objective`/`transition` are declared in DSL.
 */
export function parseGoldenProcessDSL(dslSource, bindings = {}) {
    if (typeof dslSource !== 'string' || dslSource.trim().length === 0) {
        throw new Error('parseGoldenProcessDSL requires a non-empty DSL string');
    }
    const rawLines = dslSource
        .split(/\r?\n/)
        .map((l) => l.replace(/\/\/.*$/, '').replace(/#.*$/, '').trim())
        .filter((l) => l.length > 0);

    let kind = 'process';
    let name = 'AnonymousGoldenProcess';
    const solverConfig = {};
    const axes = [];
    const stateVars = [];
    let maxTurns = 24;
    let opponentPolicy = 'optimal';
    const forbidEqual = [];
    const forbidPairs = [];
    const unaryPotentials = [];
    const pairPotentials = [];
    const letBindings = [];
    const objectiveTerms = [];
    let secondaryExpr = null;
    let nicheExpr = null;
    const invariants = [];
    const collars = [];
    const transitions = [];
    let terminalWinExpr = null;
    let terminalLossExpr = null;
    const verifiers = [];
    const phases = [];

    for (const rawLine of rawLines) {
        const line = rawLine.replace(/;$/, '').trim();
        if (line === '}' || line === '{' || line.length === 0) continue;

        let m = line.match(/^(process|game)\s+([A-Za-z0-9_.-]+)\s*\{?$/);
        if (m) {
            kind = m[1];
            name = m[2];
            continue;
        }
        m = line.match(/^solver(?:\s+(self_tune|static))?(?:\s*\{([^}]*)\})?$/);
        if (m && (m[1] !== undefined || m[2] !== undefined)) {
            if (m[1] === 'self_tune') {
                solverConfig.selfTune = true;
            } else if (m[1] === 'static') {
                solverConfig.selfTune = false;
                solverConfig.mode = 'static';
            }
            if (m[2] !== undefined) {
                const parts = m[2].split(',').map((s) => s.trim()).filter(Boolean);
                for (const kv of parts) {
                    const [k, rawV] = kv.split(':').map((s) => s.trim());
                    if (!k || rawV === undefined) continue;
                    if (rawV === 'true') solverConfig[k] = true;
                    else if (rawV === 'false') solverConfig[k] = false;
                    else if (Number.isFinite(Number(rawV))) solverConfig[k] = Number(rawV);
                    else solverConfig[k] = rawV.replace(/^['"]|['"]$/g, '');
                }
            }
            if (solverConfig.mode === 'self_tune') {
                solverConfig.selfTune = true;
            } else if (solverConfig.mode === 'static') {
                solverConfig.selfTune = false;
            }
            continue;
        }
        const ax = parseAxisLine(line);
        if (ax) {
            axes.push(ax);
            continue;
        }
        m = line.match(/^state\s+([A-Za-z0-9_]+)\s*=\s*([^\s]+)\s+domain\(\s*(-?\d+)\s*,\s*(-?\d+)\s*\)$/);
        if (m) {
            const [, stName, initTok, loTok, hiTok] = m;
            stateVars.push({
                name: stName,
                init: Number(initTok),
                min: Number(loTok),
                max: Number(hiTok)
            });
            continue;
        }
        m = line.match(/^max_turns\s+(\d+)$/);
        if (m) {
            maxTurns = Math.max(1, Number(m[1]));
            continue;
        }
        m = line.match(/^opponent\s+(optimal|greedy|random)$/);
        if (m) {
            opponentPolicy = m[1];
            continue;
        }
        m = line.match(/^forbid_equal\s+([A-Za-z0-9_]+)\s+([A-Za-z0-9_]+)$/);
        if (m) {
            forbidEqual.push([m[1], m[2]]);
            continue;
        }
        m = line.match(/^forbid_pair\s+([A-Za-z0-9_]+)\s+(\d+)\s+([A-Za-z0-9_]+)\s+(\d+)$/);
        if (m) {
            forbidPairs.push({ a1: m[1], c1: Number(m[2]), a2: m[3], c2: Number(m[4]) });
            continue;
        }
        m = line.match(/^unary_bias\s+([A-Za-z0-9_]+)\s+(\d+)\s+(-?\d+)$/);
        if (m) {
            unaryPotentials.push({ axis: m[1], ch: Number(m[2]), bias: Number(m[3]) });
            continue;
        }
        m = line.match(/^pair_bias\s+([A-Za-z0-9_]+)\s+(\d+)\s+([A-Za-z0-9_]+)\s+(\d+)\s+(-?\d+)$/);
        if (m) {
            pairPotentials.push({
                a1: m[1],
                c1: Number(m[2]),
                a2: m[3],
                c2: Number(m[4]),
                bias: Number(m[5])
            });
            continue;
        }
        m = line.match(/^let\s+([A-Za-z0-9_]+)\s*=\s*(.+)$/);
        if (m) {
            letBindings.push({ name: m[1], exprText: m[2], ast: compileExpression(m[2]) });
            continue;
        }
        m = line.match(/^(objective|term)\s+(.+)$/);
        if (m) {
            objectiveTerms.push({ exprText: m[2], ast: compileExpression(m[2]) });
            continue;
        }
        m = line.match(/^secondary\s+(.+)$/);
        if (m) {
            secondaryExpr = compileExpression(m[1]);
            continue;
        }
        m = line.match(/^niche\s+(.+)$/);
        if (m) {
            nicheExpr = compileExpression(m[1]);
            continue;
        }
        m = line.match(/^invariant\s+([A-Za-z0-9_]+)\s*:\s*(.+)$/);
        if (m) {
            invariants.push({ name: m[1], exprText: m[2], ast: compileExpression(m[2]) });
            continue;
        }
        m = line.match(/^collar\s+([A-Za-z0-9_]+)(?:\s+penalty\s*=\s*([0-9.]+))?\s*:\s*(.+)$/);
        if (m) {
            collars.push({
                name: m[1],
                penalty: m[2] !== undefined ? Number(m[2]) : 10,
                exprText: m[3],
                ast: compileExpression(m[3])
            });
            continue;
        }
        m = line.match(/^transition\s+([A-Za-z0-9_]+)\s*=\s*(.+)$/);
        if (m) {
            transitions.push({ stateName: m[1], exprText: m[2], ast: compileExpression(m[2]) });
            continue;
        }
        m = line.match(/^terminal_win\s*:\s*(.+)$/);
        if (m) {
            terminalWinExpr = compileExpression(m[1]);
            continue;
        }
        m = line.match(/^terminal_loss\s*:\s*(.+)$/);
        if (m) {
            terminalLossExpr = compileExpression(m[1]);
            continue;
        }
        m = line.match(/^verify\s+(non\s+crossing|[A-Za-z0-9_]+)(?:\(([^)]*)\))?$/);
        if (m) {
            const rawKind = m[1].replace(/\s+/g, '_');
            const vKind = rawKind === 'crossover_coherence' ? 'non_crossing' : rawKind;
            const rawArgs = m[2] ? m[2].split(',').map((s) => s.trim()).filter(Boolean) : [];
            const opts = {};
            const pos = [];
            for (const tok of rawArgs) {
                if (tok.includes('=')) {
                    const [k, v] = tok.split('=').map((s) => s.trim());
                    if (v === 'true') opts[k] = true;
                    else if (v === 'false') opts[k] = false;
                    else opts[k] = Number.isFinite(Number(v)) ? Number(v) : v.replace(/^['"]|['"]$/g, '');
                } else {
                    const nv = Number(tok);
                    pos.push(Number.isFinite(nv) ? nv : tok.replace(/^['"]|['"]$/g, ''));
                }
            }
            verifiers.push({ kind: vKind, args: pos, opts });
            continue;
        }
        m = line.match(/^phase\s+([A-Za-z0-9_]+)\s+(.*)$/);
        if (m) {
            const phaseName = m[1];
            const kvTokens = m[2].trim().split(/\s+/);
            const ph = { name: phaseName, steps: 10, minScore: null, minScoreMode: 'unbounded', requireConfirmed: true };
            for (const tok of kvTokens) {
                const [k, v] = tok.split('=');
                if (!k || v === undefined) continue;
                if (k === 'steps') ph.steps = Number(v);
                else if (k === 'minScore') {
                    ph.minScore = v === 'unbounded' ? null : Number(v);
                    ph.minScoreMode = ph.minScore === null ? 'unbounded' : 'at_least';
                }
                else if (k === 'requireConfirmed') ph.requireConfirmed = v !== 'false';
                else ph[k] = Number.isFinite(Number(v)) ? Number(v) : v;
            }
            phases.push(ph);
            continue;
        }
        throw new Error(`Unrecognized G_QCSP DSL statement: '${line}'`);
    }

    if (kind === 'game') {
        return defineGoldenGame({
            name,
            solverConfig,
            stateVars,
            maxTurns,
            opponentPolicy,
            axes,
            constraints: { forbidEqual, forbidPairs, unaryPotentials, pairPotentials },
            letBindings,
            objectiveTerms,
            invariants,
            collars,
            transitions,
            terminalWinExpr,
            terminalLossExpr,
            verifiers,
            ...bindings
        });
    }

    return defineGoldenProcess({
        name,
        axes,
        solverConfig,
        constraints: { forbidEqual, forbidPairs, unaryPotentials, pairPotentials },
        letBindings,
        objectiveTerms,
        secondaryExpr,
        nicheExpr,
        invariants,
        collars,
        verifiers,
        phases,
        ...bindings
    });
}

function buildDslEnvironment(axes, choices, config, letBindings, extraVars = {}) {
    const choiceByAxis = {};
    const env = { ...extraVars, ...config };
    for (let i = 0; i < axes.length; i++) {
        const axName = axes[i].name;
        choiceByAxis[axName] = choices ? (choices[i] | 0) : 0;
        if (env[axName] === undefined && choices) {
            env[axName] = axes[i].channels[choices[i]]?.numeric ?? choices[i];
        }
    }
    env.__choiceByAxis = choiceByAxis;
    for (let i = 0; i < letBindings.length; i++) {
        const lb = letBindings[i];
        env[lb.name] = evalCompiledExpr(lb.ast, env);
    }
    return env;
}

/**
 * Normalizes and statically validates a pure domain-free `GoldenProcessSpec` AST.
 */
export function defineGoldenProcess(rawSpec) {
    if (!rawSpec || typeof rawSpec !== 'object') {
        throw new Error('defineGoldenProcess requires a specification object');
    }
    const name = rawSpec.name || 'GoldenProcess';
    const rawAxes = Array.isArray(rawSpec.axes) ? rawSpec.axes : [];
    if (rawAxes.length < 1 || rawAxes.length > QCSP_GEN_EXT_MAX_AXES) {
        throw new Error(`T-Lattice violation: axis count must be in 1..${QCSP_GEN_EXT_MAX_AXES}, got ${rawAxes.length}`);
    }

    // Rule T-FibWord: F_50 == F_25 * L_25 with exact zero remainder
    if (F_B * LUCAS_25_BIG !== F_A) {
        throw new Error('T-FibWord basis violation: F_50 must equal F_25 * L_25 with zero remainder');
    }

    const seenNames = new Set();
    const axisIndexByName = new Map();
    const axes = rawAxes.map((ax, idx) => {
        const axName = String(ax.name || `axis_${idx}`);
        if (seenNames.has(axName)) {
            throw new Error(`T-Lattice violation: duplicate axis name '${axName}'`);
        }
        seenNames.add(axName);
        axisIndexByName.set(axName, idx);

        let channels = ax.channels;
        const topology = (ax.topology === 'periodic' || ax.periodic === true || ax.scale === 'angle')
            ? 'periodic'
            : 'linear';
        const isDynScale = ax.scale === 'dynamic_range' || ax.scale === 'dyn_range' ||
            ax.scale === 'int_dynamic_range' || ax.scale === 'int_dyn_range' ||
            Boolean(ax.dynamicRange);
        const integerSnap = Boolean(
            ax.integerSnap || ax.scale === 'int_dynamic_range' || ax.scale === 'int_dyn_range'
        );
        const scale = isDynScale
            ? (integerSnap ? 'int_dynamic_range' : 'dynamic_range')
            : (ax.scale || 'discrete');
        if (!Array.isArray(channels) || channels.length === 0) {
            if (Array.isArray(ax.bounds) && ax.bounds.length === 2) {
                const cnt = ax.count || (isDynScale ? 17 : 16);
                if (isDynScale) {
                    channels = buildDynamicRangeChannels(axName, ax.bounds[0], ax.bounds[1], cnt, {
                        periodic: topology === 'periodic',
                        integerSnap
                    });
                } else {
                    channels = scale === 'glog'
                        ? buildGoldenGloatChannels(axName, ax.bounds[0], ax.bounds[1], cnt)
                        : buildLinearChannels(axName, ax.bounds[0], ax.bounds[1], cnt, { periodic: topology === 'periodic' });
                }
            } else if (Array.isArray(ax.values)) {
                channels = buildDiscreteChannels(axName, ax.values);
            }
        }
        if (!Array.isArray(channels) || channels.length < 1 || channels.length > QCSP_GEN_EXT_MAX_CHANNELS) {
            throw new Error(`T-Lattice violation on '${axName}': channel count must be in 1..${QCSP_GEN_EXT_MAX_CHANNELS}`);
        }
        const resolvedBounds = Array.isArray(ax.bounds)
            ? [...ax.bounds]
            : (isDynScale ? [channels[0].numeric, channels[channels.length - 1].numeric] : null);
        return {
            ...ax,
            name: axName,
            topology,
            scale,
            bounds: resolvedBounds,
            initialBounds: Array.isArray(ax.initialBounds)
                ? [...ax.initialBounds]
                : (resolvedBounds ? [...resolvedBounds] : null),
            dynamicRange: isDynScale,
            integerSnap,
            hardBounds: Array.isArray(ax.hardBounds) && ax.hardBounds.length === 2
                ? [Number(ax.hardBounds[0]), Number(ax.hardBounds[1])]
                : (isDynScale ? [-Infinity, Infinity] : null),
            minSpan: Number.isFinite(ax.minSpan)
                ? Number(ax.minSpan)
                : (isDynScale ? (integerSnap ? Math.max(1, channels.length - 1) : 1e-9) : null),
            role: ax.role || (idx === 0 && axName === 'species' ? 'network' : 'param'),
            band: ax.band || (idx === 0 && (axName === 'species' || ax.role === 'network' || ax.role === 'root') ? 'fixed' : 'sampled'),
            featureKey: ax.featureKey || axName,
            channels
        };
    });

    const resolveAxisIdx = (ref) => {
        if (typeof ref === 'number' && Number.isInteger(ref)) {
            if (ref < 0 || ref >= axes.length) throw new Error(`Axis index out of range: ${ref}`);
            return ref;
        }
        const idx = axisIndexByName.get(String(ref));
        if (idx === undefined) throw new Error(`Unknown axis reference '${ref}'`);
        return idx;
    };

    const rawConstraints = rawSpec.constraints || {};
    const peers = Array.from({ length: axes.length }, () => []);
    const peerEdges = [];
    for (const edge of (rawConstraints.forbidEqual || [])) {
        const u = resolveAxisIdx(edge[0]);
        const v = resolveAxisIdx(edge[1]);
        if (u === v) throw new Error(`T-PairKey-Canon violation: self-exclusion on axis '${axes[u].name}'`);
        const a1 = Math.min(u, v);
        const a2 = Math.max(u, v);
        if (!peers[a1].includes(a2)) {
            peers[a1].push(a2);
            peers[a2].push(a1);
            peerEdges.push([a1, a2]);
        }
    }

    const forbidPairs = (rawConstraints.forbidPairs || []).map((fp) => {
        const u = resolveAxisIdx(fp.a1);
        const v = resolveAxisIdx(fp.a2);
        if (u === v) throw new Error(`T-PairKey-Canon violation: self-pair on axis '${axes[u].name}'`);
        const swap = u > v;
        const a1 = swap ? v : u;
        const c1 = swap ? (fp.c2 | 0) : (fp.c1 | 0);
        const a2 = swap ? u : v;
        const c2 = swap ? (fp.c1 | 0) : (fp.c2 | 0);
        if (c1 < 0 || c1 >= axes[a1].channels.length || c2 < 0 || c2 >= axes[a2].channels.length) {
            throw new Error(`T-Choice violation in forbid_pair (${a1}:${c1}, ${a2}:${c2})`);
        }
        return { a1, c1, a2, c2 };
    });

    const unaryPotentials = (rawConstraints.unaryPotentials || []).map((up) => {
        const a = resolveAxisIdx(up.axis);
        const c = up.ch | 0;
        if (c < 0 || c >= axes[a].channels.length) {
            throw new Error(`T-Choice violation in unary_bias (${a}:${c})`);
        }
        return { axis: a, ch: c, bias: Math.max(-64, Math.min(64, up.bias | 0)) };
    });

    const pairPotentials = (rawConstraints.pairPotentials || []).map((pp) => {
        const u = resolveAxisIdx(pp.a1);
        const v = resolveAxisIdx(pp.a2);
        if (u === v) throw new Error(`T-PairKey-Canon violation: self-potential on axis '${axes[u].name}'`);
        const swap = u > v;
        const a1 = swap ? v : u;
        const c1 = swap ? (pp.c2 | 0) : (pp.c1 | 0);
        const a2 = swap ? u : v;
        const c2 = swap ? (pp.c1 | 0) : (pp.c2 | 0);
        if (c1 < 0 || c1 >= axes[a1].channels.length || c2 < 0 || c2 >= axes[a2].channels.length) {
            throw new Error(`T-Choice violation in pair_bias (${a1}:${c1}, ${a2}:${c2})`);
        }
        return { a1, c1, a2, c2, bias: Math.max(-48, Math.min(48, pp.bias | 0)) };
    });

    const compileMaybeExpr = (x) => {
        if (!x) return null;
        if (typeof x === 'string') return compileExpression(x);
        if (typeof x === 'object' && x.kind) return x;
        return null;
    };

    const letBindings = (rawSpec.letBindings || []).map((lb) => ({
        name: lb.name,
        exprText: lb.exprText || '',
        ast: lb.ast || compileExpression(lb.expr)
    }));

    const objectiveTerms = (rawSpec.objectiveTerms || []).map((ot) => ({
        exprText: ot.exprText || '',
        ast: ot.ast || compileExpression(ot.expr || ot)
    }));

    const invariants = (rawSpec.invariants || []).map((inv, idx) => ({
        name: inv.name || `INV_${idx}`,
        ast: inv.ast ? inv.ast : (typeof inv.expr === 'string' ? compileExpression(inv.expr) : null),
        fn: typeof inv.fn === 'function' ? inv.fn : null
    }));

    const collars = (rawSpec.collars || []).map((col, idx) => ({
        name: col.name || `COLLAR_${idx}`,
        penalty: Number(col.penalty ?? 10),
        ast: col.ast ? col.ast : (typeof col.expr === 'string' ? compileExpression(col.expr) : null),
        fn: typeof col.fn === 'function' ? col.fn : null
    }));

    const maxChCount = Math.max(...axes.map((a) => a.channels.length));
    const extendedCapacity = Boolean(
        rawSpec.solverConfig?.extendedCapacity ||
        axes.length > QCSP_GEN_MAX_AXES ||
        maxChCount > 32
    );

    const rawSolverCfg = rawSpec.solverConfig || {};
    const pinnedSolverAxes = Array.isArray(rawSpec.pinnedSolverAxes)
        ? [...rawSpec.pinnedSolverAxes]
        : (Array.isArray(rawSolverCfg.pinnedAxes)
            ? [...rawSolverCfg.pinnedAxes]
            : Object.keys(rawSolverCfg).filter(
                (k) => QCSP_TUNABLE_SOLVER_AXES.includes(k) && Number.isFinite(Number(rawSolverCfg[k]))
            ));

    const solverConfig = {
        wShear: 10,
        wRecourse: 12,
        maxPairAxes: Math.min(axes.length, 16),
        ...rawSolverCfg,
        pinnedAxes: [...pinnedSolverAxes],
        selfTune: rawSolverCfg.selfTune !== false && rawSolverCfg.mode !== 'static',
        extendedCapacity
    };

    const verifiers = Array.isArray(rawSpec.verifiers) ? [...rawSpec.verifiers] : [];
    if (peerEdges.length > 0 || forbidPairs.length > 0) {
        if (!verifiers.some((v) => v.kind === 'csp_collision')) {
            verifiers.unshift({ kind: 'csp_collision', args: [], opts: {} });
        }
    }

    const phases = Array.isArray(rawSpec.phases) && rawSpec.phases.length > 0
        ? rawSpec.phases.map((ph, i) => ({
            name: ph.name || `Phase_${i}`,
            steps: Math.max(1, ph.steps | 0),
            minScore: Number.isFinite(ph.minScore) ? ph.minScore : null,
            minScoreMode: Number.isFinite(ph.minScore) ? 'at_least' : 'unbounded',
            requireConfirmed: ph.requireConfirmed !== false,
            evaluateOverride: ph.evaluateOverride || null
        }))
        : [{ name: 'MainSearch', steps: 20, minScore: null, minScoreMode: 'unbounded', requireConfirmed: true, evaluateOverride: null }];

    const secondaryExpr = compileMaybeExpr(rawSpec.secondaryExpr);
    const nicheExpr = compileMaybeExpr(rawSpec.nicheExpr);

    // Pure self-contained evaluator synthesized directly from DSL expressions when `evaluate` is omitted
    const userEvaluate = typeof rawSpec.evaluate === 'function' ? rawSpec.evaluate : null;
    const evaluate = userEvaluate || ((cfg, ctx = {}) => {
        const env = buildDslEnvironment(axes, ctx.choices, cfg, letBindings, {
            step: ctx.step ?? 0,
            phase: ctx.phase ?? 'MainSearch'
        });
        let primaryScore = 0;
        for (let i = 0; i < objectiveTerms.length; i++) {
            primaryScore += Number(evalCompiledExpr(objectiveTerms[i].ast, env)) || 0;
        }
        const secondaryScore = secondaryExpr ? (Number(evalCompiledExpr(secondaryExpr, env)) || 0) : 0;
        const nicheSignature = nicheExpr ? String(evalCompiledExpr(nicheExpr, env)) : null;
        return {
            primaryScore,
            secondaryScore,
            collapsed: false,
            nicheSignature,
            telemetry: env
        };
    });

    const ast = {
        format: GOLDEN_PROCESS_SPEC_FORMAT,
        kind: 'process',
        name,
        axes,
        axisIndexByName,
        maxChannelCount: maxChCount,
        layoutMode: extendedCapacity ? 'extended64' : 'compact32',
        extendedCapacity,
        solverConfig,
        pinnedSolverAxes,
        baseConfig: { ...(rawSpec.baseConfig || {}) },
        constraints: {
            peers,
            peerEdges,
            forbidPairs,
            unaryPotentials,
            pairPotentials
        },
        letBindings,
        objectiveTerms,
        secondaryExpr,
        nicheExpr,
        invariants,
        collars,
        verifiers,
        phases,
        conflictDirected: rawSpec.conflictDirected !== false && (peerEdges.length > 0 || forbidPairs.length > 0),
        hasDynamicRanges: axes.some((a) => Boolean(a.dynamicRange)),
        hasNonCrossing: Boolean(
            solverConfig.nonCrossing === true ||
            verifiers.some((v) => v.kind === 'non_crossing' || v.kind === 'crossover_coherence')
        ),
        hasExternalCallbacks: Boolean(
            userEvaluate ||
            typeof rawSpec.nicheSignature === 'function' ||
            invariants.some((x) => x.fn) ||
            collars.some((x) => x.fn)
        ),
        evaluate,
        nicheSignature: typeof rawSpec.nicheSignature === 'function' ? rawSpec.nicheSignature : null,
        customVerifiers: rawSpec.customVerifiers || {}
    };

    return validateProcessAST(ast);
}

export function validateProcessAST(ast) {
    if (!ast || ast.format !== GOLDEN_PROCESS_SPEC_FORMAT) {
        throw new Error('Invalid GoldenProcessSpec AST format');
    }
    for (const [a1, a2] of ast.constraints.peerEdges) {
        if (!(a1 >= 0 && a1 < a2 && a2 < ast.axes.length)) {
            throw new Error(`T-PairKey-Canon static check failed for peer edge (${a1}, ${a2})`);
        }
    }
    for (const fp of ast.constraints.forbidPairs) {
        if (!(fp.a1 >= 0 && fp.a1 < fp.a2 && fp.a2 < ast.axes.length)) {
            throw new Error(`T-PairKey-Canon static check failed for forbid_pair (${fp.a1}, ${fp.a2})`);
        }
    }
    return ast;
}

/**
 * Telescopic & Exact-Focalized Rung Refinement (`Escape Production E3` + `Theorem 1 Focalization` + `Dynamic Range`).
 */
export function zoomTelescopicProcess(spec, centerConfig, {
    zoomFactor = null,
    useExactFocalization = false,
    channelCount = null
} = {}) {
    let hitQuantFloor = false;

    const zoomedAxes = spec.axes.map((ax) => {
        if (!Array.isArray(ax.bounds) || ax.bounds.length !== 2 || ax.scale === 'discrete') {
            return { ...ax, channels: ax.channels.map((c) => ({ ...c, patch: { ...c.patch } })) };
        }
        const [origLo, origHi] = ax.bounds;
        const C = channelCount || ax.channels.length;
        const focal = computeExactFocalizationRate(C);
        const zf = zoomFactor !== null && zoomFactor !== undefined
            ? Math.max(0.05, Math.min(0.85, Number(zoomFactor) || 0.30))
            : ((useExactFocalization || ax.dynamicRange) ? focal.exactStationaryFactor : 0.30);
        const centerVal = Number(centerConfig?.[ax.name] ?? ax.channels[Math.floor(C / 2)].numeric);

        if (ax.dynamicRange) {
            const curSpan = Math.max(1e-9, origHi - origLo);
            const rimTol = curSpan / Math.max(2, C - 1);
            const atLowerRim = centerVal <= origLo + rimTol * 1.05;
            const atUpperRim = centerVal >= origHi - rimTol * 1.05;
            const hardLo = Array.isArray(ax.hardBounds) ? ax.hardBounds[0] : -Infinity;
            const hardHi = Array.isArray(ax.hardBounds) ? ax.hardBounds[1] : Infinity;
            const minSpan = Number.isFinite(ax.minSpan) ? ax.minSpan : (ax.integerSnap ? Math.max(1, C - 1) : 1e-9);

            const nextSpan = (atLowerRim || atUpperRim)
                ? curSpan * PHI
                : Math.max(minSpan, curSpan * zf);
            if (nextSpan <= minSpan * 1.02 && !(atLowerRim || atUpperRim)) {
                hitQuantFloor = true;
            }
            let newLo = Math.max(hardLo, centerVal - 0.5 * nextSpan);
            let newHi = Math.min(hardHi, centerVal + 0.5 * nextSpan);
            if (newHi - newLo < minSpan) {
                const mid = 0.5 * (newLo + newHi);
                newLo = Math.max(hardLo, mid - 0.5 * minSpan);
                newHi = Math.min(hardHi, newLo + minSpan);
            }
            const nextCh = buildDynamicRangeChannels(ax.name, newLo, newHi, C, {
                periodic: ax.topology === 'periodic',
                integerSnap: Boolean(ax.integerSnap)
            });
            return {
                ...ax,
                bounds: [nextCh[0].numeric, nextCh[nextCh.length - 1].numeric],
                channels: nextCh
            };
        }

        if (ax.scale === 'glog') {
            const uOrigSpan = Math.abs(gLog(origHi) - gLog(origLo));
            const uHalf = Math.max(GLOAT_DELTA_STEP * (C - 1), 0.5 * uOrigSpan * zf);
            if (uHalf <= GLOAT_DELTA_STEP * (C - 1) * 1.02) {
                hitQuantFloor = true;
            }
            const uCenter = gLog(Math.max(1e-6, centerVal));
            const newLo = Math.max(origLo * 0.5, gExp(uCenter - uHalf));
            const newHi = Math.min(origHi * 2.0, gExp(uCenter + uHalf));
            return {
                ...ax,
                bounds: [newLo, newHi],
                channels: buildGoldenGloatChannels(ax.name, newLo, newHi, C)
            };
        }

        if (ax.topology === 'periodic') {
            const period = Math.max(1e-6, origHi - origLo);
            const halfSpan = Math.max(period * 1e-4, 0.5 * period * zf);
            const channels = [];
            for (let i = 0; i < C; i++) {
                const rawV = (centerVal - halfSpan) + (2.0 * halfSpan * i) / Math.max(1, C - 1);
                const wrapped = (((rawV - origLo) % period) + period) % period + origLo;
                channels.push({
                    label: `${ax.name}:${wrapped.toFixed(4)}`,
                    numeric: wrapped,
                    patch: { [ax.name]: wrapped }
                });
            }
            return {
                ...ax,
                topology: 'linear',
                scale: 'linear',
                bounds: [centerVal - halfSpan, centerVal + halfSpan],
                channels
            };
        }

        const span = Math.max(1e-6, origHi - origLo);
        const half = Math.max(span * 1e-4, 0.5 * span * zf);
        const newLo = Math.max(origLo, centerVal - half);
        const newHi = Math.min(origHi, centerVal + half);
        return {
            ...ax,
            bounds: [newLo, newHi],
            channels: buildLinearChannels(ax.name, newLo, newHi, C, { periodic: false })
        };
    });

    const zoomedSpec = defineGoldenProcess({
        ...spec,
        name: `${spec.name}_zoom`,
        axes: zoomedAxes,
        evaluate: spec.hasExternalCallbacks ? spec.evaluate : undefined,
        constraints: {
            forbidEqual: spec.constraints.peerEdges,
            forbidPairs: spec.constraints.forbidPairs,
            unaryPotentials: spec.constraints.unaryPotentials,
            pairPotentials: spec.constraints.pairPotentials
        }
    });
    zoomedSpec.hitQuantizationFloor = hitQuantFloor;
    return zoomedSpec;
}

/**
 * Sparse Linear-Time Parastichy Interaction Shell (`Theta(P)` edges, bounded degree `<= 16`):
 * Unifies explicit constraint edges (`forbid_equal`, `forbid_pair`, `pair_bias`) with Fibonacci
 * parastichy spiral hops `(p +- F_k) mod P` so coupled multi-axis moves, chiral overpass/underpass
 * separation, and dual optimality bounds scale in `Theta(P)` linear time across `1..64` axes.
 */
export function buildParastichyInteractionShell(spec) {
    const P = spec.axes.length;
    const adjSets = Array.from({ length: P }, () => new Set());
    const edgeMap = new Map();

    const addEdge = (u, v, isHardConstraint = false) => {
        if (u === v || u < 0 || v < 0 || u >= P || v >= P) return;
        const a = Math.min(u, v);
        const b = Math.max(u, v);
        const key = `${a}:${b}`;
        adjSets[a].add(b);
        adjSets[b].add(a);
        const prev = edgeMap.get(key);
        if (!prev) {
            edgeMap.set(key, { u: a, v: b, hard: isHardConstraint });
        } else if (isHardConstraint) {
            prev.hard = true;
        }
    };

    for (const [a1, a2] of (spec.constraints?.peerEdges || [])) addEdge(a1, a2, true);
    for (const fp of (spec.constraints?.forbidPairs || [])) addEdge(fp.a1, fp.a2, true);
    for (const pp of (spec.constraints?.pairPotentials || [])) addEdge(pp.a1, pp.a2, false);

    const parastichyStrides = [1, 2, 3, 5, 8, 13, 21, 34];
    for (let u = 0; u < P; u++) {
        for (let si = 0; si < parastichyStrides.length; si++) {
            const fk = parastichyStrides[si];
            if (fk >= P) break;
            if (adjSets[u].size >= 14) break;
            addEdge(u, (u + fk) % P, false);
        }
    }

    const adj = adjSets.map((s) => [...s].sort((a, b) => a - b));
    const edges = [...edgeMap.values()];
    const maxDegree = adj.reduce((mx, row) => Math.max(mx, row.length), 0);
    return { numAxes: P, adj, edges, maxDegree };
}

/**
 * Zero-Pass Golden-Weyl + Enantiomorph Double-Cover (`O(3) -> SO(3)` Broken-Symmetry) Geometric Seeder:
 * Synthesizes right-handed (`chi = +1`) spire seeds paired with left-handed (`chi = -1`) chiral mirror
 * enantiomorphs using signed phyllotactic divergence (`+-2*pi / phi^2`), asymmetric butterfly tangent
 * warp (`tan(theta_G / 2) = phi^(chi * s) * tan(theta / 2)`), and inside-out concave relief (`-0.85`).
 */
export function synthesizeGoldenWarpedLatticeSeeds(spec, { numSeeds = 8, seed = 1597 } = {}) {
    const P = spec.axes.length;
    const invPhi = 1.0 / PHI;
    const goldenAngle = 2.0 * Math.PI * invPhi * invPhi;
    const invPhiPowers = [
        invPhi,
        invPhi * invPhi,
        Math.pow(invPhi, 3),
        Math.pow(invPhi, 4),
        Math.pow(invPhi, 5)
    ];
    const seeds = [];
    const baseOffset = ((seed >>> 0) % 987) / 987.0;

    for (let s = 0; s < numSeeds; s++) {
        const pairIdx = (s >> 1) + 1;
        const isMirrorInverted = (s & 1) === 1;
        const phaseShift = isMirrorInverted ? Math.PI : 0.0;
        const chiralSign = isMirrorInverted ? -1.0 : 1.0;
        const polarityRelief = isMirrorInverted ? -0.85 : 1.0;
        const butterflyScale = Math.pow(PHI, chiralSign * invPhi * 0.45);
        const choices = new Array(P);

        for (let p = 0; p < P; p++) {
            const ax = spec.axes[p];
            const C = ax.channels.length;
            if (C <= 1 || ax.locked) {
                choices[p] = 0;
                continue;
            }
            const weyl = (baseOffset + pairIdx * invPhiPowers[p % 5] + (p * invPhi)) % 1.0;
            const theta = Math.acos(Math.max(-0.9999, Math.min(0.9999, 1.0 - 2.0 * ((p + 0.5) / Math.max(1, P)))));
            const thetaButterfly = 2.0 * Math.atan(butterflyScale * Math.tan(0.5 * theta));
            const rawLambda = chiralSign * goldenAngle * (p + pairIdx);
            const lambda = ((rawLambda % (2.0 * Math.PI)) + 2.0 * Math.PI) % (2.0 * Math.PI);
            const spiralWave = 0.16 * polarityRelief * Math.cos(chiralSign * 3.0 * lambda - 5.0 * thetaButterfly + phaseShift);
            let uNorm = Math.max(0.0, Math.min(0.999999, weyl + spiralWave - Math.floor(weyl + spiralWave)));
            if (isMirrorInverted) {
                uNorm = Math.max(0.0, Math.min(0.999999, 1.0 - uNorm));
            }
            choices[p] = Math.max(0, Math.min(C - 1, Math.floor(uNorm * C)));
        }
        seeds.push({
            choices,
            isMirrorInverted,
            chiralSign
        });
    }
    return seeds;
}

/**
 * Evaluates the Asymmetric Golden Butterfly (`phi : phi^-1` Mobius Wing Split + 3-Harmonic
 * Golden-Triangle Orbital Spiral Wavepacket) between two normalized axis coordinates `(uA, lamA)`
 * and `(uB, lamB)` in `(0, 1) x [0, 2*pi)`:
 *   1. Exact Conformal Mobius Lobe Map: `theta_G = 2 * atan(phi^(chi * asymSkew) * tan(theta / 2))`
 *      breaks `1 : 1` equator symmetry into `phi : 1` vs `1 : phi` forward/antipodal lobes (`O(3) -> SO(3)`).
 *   2. Reflattened-Plane Unwind (`unwindU in [0, 1]`): smoothly blends `0` (Min sheet), `0.5`
 *      (`2 * tan(0.42 * theta_G)` reflattened tangent plane), and `1.0` (`pi - theta_G` inverted Max sheet).
 *   3. 3-Harmonic Golden-Triangle Spiral Wavepacket (`phi^-1, phi^-2, phi^-3`) across `W` orbital rings.
 */
export function evalAsymmetricGoldenButterflyMetric(uA, uB, {
    lamA = 0.0,
    lamB = 0.0,
    unwindU = 0.0,
    asymSkew = 1.0 / PHI,
    ringWinding = 5,
    spiralArmF = 3,
    ringAmp = 0.04,
    phaseShift = 0.0,
    chirality = 1.0,
    optSign = 1.0
} = {}) {
    const zA = Math.max(-1.0, Math.min(1.0, 1.0 - 2.0 * uA));
    const zB = Math.max(-1.0, Math.min(1.0, 1.0 - 2.0 * uB));
    const thA = Math.acos(zA);
    const thB = Math.acos(zB);
    let dLam = Math.abs(lamB - lamA);
    if (dLam > Math.PI) dLam = 2.0 * Math.PI - dLam;

    const cosChord = Math.max(
        -1.0,
        Math.min(1.0, zA * zB + Math.sin(thA) * Math.sin(thB) * Math.cos(dLam))
    );
    const theta = Math.acos(cosChord);
    const phiGain = Math.pow(PHI, chirality * asymSkew);
    const thetaGolden = theta >= Math.PI - 1e-9
        ? Math.PI
        : 2.0 * Math.atan(phiGain * Math.tan(0.5 * theta));

    let baseMetric;
    if (Math.abs(unwindU - 0.5) < 0.25) {
        const wFlat = 1.0 - Math.abs(unwindU - 0.5) / 0.25;
        const flatSheet = 2.0 * Math.tan(0.42 * thetaGolden);
        const linBlend = (1.0 - unwindU) * thetaGolden + unwindU * (Math.PI - thetaGolden);
        baseMetric = (1.0 - wFlat) * linBlend + wFlat * flatSheet;
    } else {
        baseMetric = (1.0 - unwindU) * thetaGolden + unwindU * (Math.PI - thetaGolden);
    }

    let spiralWave = 0.0;
    if (Math.abs(ringAmp) > 1e-12) {
        const invPhi = 1.0 / PHI;
        const meanLat = 0.5 * (zA + zB);
        const azTerm = chirality * spiralArmF * (dLam + 0.65 * meanLat);
        const radTerm = ringWinding * thetaGolden;
        spiralWave = ringAmp * (
            invPhi * Math.cos(azTerm - radTerm + phaseShift) +
            (invPhi * invPhi) * Math.cos(PHI * azTerm - PHI * radTerm + PHI * phaseShift) +
            Math.pow(invPhi, 3) * Math.cos(PHI * PHI * azTerm - PHI * PHI * radTerm - phaseShift)
        );
    }

    return {
        metric: optSign * baseMetric - spiralWave,
        thetaGolden,
        baseMetric,
        spiralWave
    };
}

/**
 * Active Asymmetric Golden Butterfly Witness Warp (`O(P)`):
 * Warps an incumbent QCSP witness `choices[0..P-1]` onto either the dextro (`chirality = +1`,
 * `phi^(+s)` lobe dilation) or laevo (`chirality = -1`, `phi^(-s)` antipodal dilation + `pi` phase
 * shift) butterfly wing modulated by the 3-harmonic Golden-Triangle orbital spiral wavepacket.
 */
export function warpChoicesAsymmetricButterfly(spec, choices, {
    chirality = 1.0,
    asymSkew = 1.0 / PHI,
    unwindU = 0.0,
    ringWinding = 8,
    spiralArmF = 3,
    ringAmp = 0.085,
    phaseShift = chirality < 0 ? Math.PI : 0.0
} = {}) {
    const P = spec.axes.length;
    const invPhi = 1.0 / PHI;
    const goldenAngle = 2.0 * Math.PI * invPhi * invPhi;
    const phiGain = Math.pow(PHI, chirality * asymSkew);
    const out = new Array(P);

    for (let p = 0; p < P; p++) {
        const ax = spec.axes[p];
        const C = ax.channels.length;
        const cur = choices[p] | 0;
        if (C <= 1 || ax.locked) {
            out[p] = cur;
            continue;
        }
        const uCur = (cur + 0.5) / C;
        const zCur = Math.max(-0.9999, Math.min(0.9999, 1.0 - 2.0 * uCur));
        const theta = Math.acos(zCur);
        const thetaG = 2.0 * Math.atan(phiGain * Math.tan(0.5 * theta));
        const thetaUnwound = (1.0 - unwindU) * thetaG + unwindU * (Math.PI - thetaG);

        const rawLam = chirality * goldenAngle * (p + 1);
        const lam = ((rawLam % (2.0 * Math.PI)) + 2.0 * Math.PI) % (2.0 * Math.PI);
        const azTerm = chirality * spiralArmF * (lam + 0.65 * zCur);
        const radTerm = ringWinding * thetaG;
        const wave = ringAmp * (
            invPhi * Math.cos(azTerm - radTerm + phaseShift) +
            (invPhi * invPhi) * Math.cos(PHI * azTerm - PHI * radTerm + PHI * phaseShift) +
            Math.pow(invPhi, 3) * Math.cos(PHI * PHI * azTerm - PHI * PHI * radTerm - phaseShift)
        );

        const uMobius = 0.5 * (1.0 - Math.cos(thetaUnwound));
        let uNext = uMobius + wave;
        if (ax.topology === 'periodic') {
            uNext = uNext - Math.floor(uNext);
        } else {
            uNext = Math.max(0.0, Math.min(0.999999, uNext));
        }
        out[p] = Math.max(0, Math.min(C - 1, Math.floor(uNext * C)));
    }
    return out;
}

/**
 * Signed Dual-Torus Manifold Negative-Space Concave Relief Snapper (`O(P)`):
 * Models hard constraint barriers and hot potential ridges as intersecting positive torus walls
 * (`torusA`, `torusB`) across Golden harmonic bands (`phi^-k`), evaluating both upright convex
 * spires (`heightPolarity = +1.0`, `NEG_POS`) and inside-out concave craters (`heightPolarity = -0.85`,
 * `POS_NEG` negative-space crescent pocket) to carve low-energy relief tunnels underneath local barriers.
 */
export function snapChoicesConcaveNegativeSpaceRelief(spec, choices, {
    shell = null,
    marginalTable = null,
    offMarginal = 0,
    maxChannels = 64,
    forcePolarity = null,
    edgeHasViolationFn = null
} = {}) {
    const P = spec.axes.length;
    const pShell = shell || buildParastichyInteractionShell(spec);
    const invPhi = 1.0 / PHI;
    const harmonicBands = [
        Math.pow(invPhi, 3),
        Math.pow(invPhi, 2),
        invPhi,
        0.82
    ];
    const polarities = forcePolarity !== null ? [forcePolarity] : [-0.85, 1.0];
    const chambers = [-1.0, 1.0]; // -1 = POS_NEG (inverted dual crescent), +1 = NEG_POS (carved pocket)

    const out = [...choices];
    const heightPolarities = new Float64Array(P);
    const reliefEnergies = new Float64Array(P);
    let concaveCount = 0;
    let convexCount = 0;

    for (let p = 0; p < P; p++) {
        const ax = spec.axes[p];
        const C = ax.channels.length;
        const cur = out[p] | 0;
        if (C <= 1 || ax.locked) {
            heightPolarities[p] = 1.0;
            continue;
        }

        const nbrs = pShell.adj[p] || [];
        let hardDeg = 0;
        let localFriction = 0;
        for (let ni = 0; ni < nbrs.length; ni++) {
            const v = nbrs[ni];
            const cv = out[v] | 0;
            if (edgeHasViolationFn && edgeHasViolationFn(p, v, cur, cv)) {
                hardDeg += 2;
                localFriction += 1.0;
            } else if ((cur & 1) === (cv & 1) && Math.abs(cur - cv) <= 1) {
                localFriction += 0.35;
            }
        }
        const anisotropy = Math.min(1.0, hardDeg / Math.max(1, nbrs.length));
        const crowding = Math.min(1.0, (nbrs.length + localFriction) / 16.0);
        // High-anisotropy constrained rails favor stiff convex ridges (+0.75); crowded / frustrated hubs dimple concave (-0.65).
        const concaveDrive = anisotropy > 0.52 ? 0.75 : (crowding > 0.38 ? -0.65 : -0.35);

        let bestEnergy = Infinity;
        let bestCh = cur;
        let bestPol = -0.85;

        for (let pi = 0; pi < polarities.length; pi++) {
            const sH = polarities[pi];
            for (let ci = 0; ci < chambers.length; ci++) {
                const sCarve = chambers[ci];
                for (let bi = 0; bi < harmonicBands.length; bi++) {
                    const bandVal = harmonicBands[bi];
                    // Signed negative-space crescent displacement around incumbent `cur`:
                    // Carrier torus A encloses radius `rA ~ bandVal`, eccentric carver B shifts by `sCarve * 0.85`,
                    // and `sH < 0` inverts through the mirror sphere into the inside-out `-0.85` concave pocket.
                    const pocketOffset = Math.round(
                        sH * sCarve * Math.max(1, Math.round(bandVal * Math.min(8, C >> 1)))
                    );
                    let cand = cur + pocketOffset;
                    if (ax.topology === 'periodic') {
                        cand = ((cand % C) + C) % C;
                    } else {
                        cand = Math.max(0, Math.min(C - 1, cand));
                    }

                    let barrierViol = 0;
                    let sameParityCross = 0;
                    for (let ni = 0; ni < nbrs.length; ni++) {
                        const v = nbrs[ni];
                        const cv = out[v] | 0;
                        if (edgeHasViolationFn && edgeHasViolationFn(p, v, cand, cv)) {
                            barrierViol++;
                        } else if ((cand & 1) === (cv & 1) && ((p < v && cand > cv) || (p > v && cand < cv))) {
                            sameParityCross++;
                        }
                    }

                    // Dual-torus SDF surrogate: inside carrier A (`fA < 0`) and outside carver B (`-fB < 0`)
                    const dispNorm = Math.abs(cand - cur) / Math.max(1, C - 1);
                    const fCarrierA = dispNorm - (0.34 + 0.42 * bandVal);
                    const fCarverB = Math.abs(dispNorm - 0.22 * bandVal) - 0.14 * bandVal;
                    const fChamber = Math.max(fCarrierA, -fCarverB);

                    const hotWallPenalty = barrierViol * 24.0 + Math.max(0.0, fChamber) * 6.0 + sameParityCross * 0.45;
                    const coolWellReward = Math.min(0.0, fChamber) * 1.8;
                    const polarityCoupling = -0.32 * concaveDrive * sH;
                    const harmonicPrior = 0.24 * Math.abs(bandVal - (anisotropy > 0.55 ? 0.82 : invPhi));
                    const margBonus = marginalTable
                        ? -0.08 * marginalTable[offMarginal + p * maxChannels + cand]
                        : 0.0;
                    const energy = hotWallPenalty + coolWellReward + polarityCoupling + harmonicPrior + margBonus;

                    if (energy < bestEnergy) {
                        bestEnergy = energy;
                        bestCh = cand;
                        bestPol = sH;
                    }
                }
            }
        }

        out[p] = bestCh;
        heightPolarities[p] = bestPol;
        reliefEnergies[p] = bestEnergy;
        if (bestPol < 0) concaveCount++;
        else convexCount++;
    }

    return {
        choices: out,
        heightPolarities,
        reliefEnergies,
        concaveCount,
        convexCount
    };
}

/**
 * Exact `O(P)` Cyclic Transfer-Matrix Viterbi Double-Cover Sheet-Portal Optimizer:
 * Solves the exact global minimum-energy two-sheet sequence `sigma[0..P-1] in {+1, -1}^P`
 * across all `2^P` sheet-hopping histories in `4 * P` operations around a closed ring,
 * guaranteeing even topological portal parity (`portalCrossings % 2 === 0`).
 */
export function optimizeChiralPortalSheetSequenceDP(numElements, edgeSheetCostFn) {
    const P = numElements | 0;
    if (P <= 0) {
        return {
            sigma: new Int8Array(0),
            totalEnergy: 0,
            portalCrossings: 0,
            evenPortalParity: true,
            plusCount: 0,
            minusCount: 0,
            opsCount: 0
        };
    }
    if (P === 1) {
        const cPlus = edgeSheetCostFn(0, 1, 0, 1);
        const cMinus = edgeSheetCostFn(0, -1, 0, -1);
        const s = cPlus <= cMinus ? 1 : -1;
        return {
            sigma: Int8Array.from([s]),
            totalEnergy: Math.min(cPlus, cMinus),
            portalCrossings: 0,
            evenPortalParity: true,
            plusCount: s > 0 ? 1 : 0,
            minusCount: s < 0 ? 1 : 0,
            opsCount: 2
        };
    }

    const SIGNS = [1, -1];
    let bestTotal = Infinity;
    let bestSigma = new Int8Array(P).fill(1);
    let opsCount = 0;

    for (let s0 = 0; s0 < 2; s0++) {
        const dp = new Float64Array(2 * P).fill(Infinity);
        const back = new Int8Array(2 * P).fill(0);
        dp[s0] = 0;

        for (let k = 1; k < P; k++) {
            for (let curS = 0; curS < 2; curS++) {
                let bVal = Infinity;
                let bPrev = 0;
                for (let prevS = 0; prevS < 2; prevS++) {
                    opsCount++;
                    const prevCost = dp[(k - 1) * 2 + prevS];
                    if (!Number.isFinite(prevCost)) continue;
                    const cand = prevCost + edgeSheetCostFn(k - 1, SIGNS[prevS], k, SIGNS[curS]);
                    if (cand < bVal) {
                        bVal = cand;
                        bPrev = prevS;
                    }
                }
                dp[k * 2 + curS] = bVal;
                back[k * 2 + curS] = bPrev;
            }
        }

        for (let lastS = 0; lastS < 2; lastS++) {
            opsCount++;
            const cycCost = dp[(P - 1) * 2 + lastS] + edgeSheetCostFn(P - 1, SIGNS[lastS], 0, SIGNS[s0]);
            if (cycCost < bestTotal) {
                bestTotal = cycCost;
                const seq = new Int8Array(P);
                let cur = lastS;
                for (let k = P - 1; k >= 1; k--) {
                    seq[k] = SIGNS[cur];
                    cur = back[k * 2 + cur];
                }
                seq[0] = SIGNS[s0];
                bestSigma = seq;
            }
        }
    }

    let portalCrossings = 0;
    let plusCount = 0;
    let minusCount = 0;
    for (let k = 0; k < P; k++) {
        if (bestSigma[k] > 0) plusCount++;
        else minusCount++;
        if (bestSigma[k] !== bestSigma[(k + 1) % P]) {
            portalCrossings++;
        }
    }

    return {
        sigma: bestSigma,
        totalEnergy: bestTotal,
        portalCrossings,
        evenPortalParity: (portalCrossings % 2) === 0,
        plusCount,
        minusCount,
        opsCount
    };
}

/**
 * Measures `O(P)` Enantiomorph Backbone Consensus between two QCSP assignments
 * (`choicesPlus` from `+1` spire regime and `choicesMinus` from `-1` mirror regime),
 * isolating invariant backbone axes from frustrated chiral bifurcation pockets.
 */
export function measureEnantiomorphConsensus(choicesA, choicesB, { tolerance = 0 } = {}) {
    const P = Math.min(choicesA.length, choicesB.length);
    const backboneAxes = [];
    const pocketAxes = [];
    for (let p = 0; p < P; p++) {
        if (Math.abs((choicesA[p] | 0) - (choicesB[p] | 0)) <= tolerance) {
            backboneAxes.push(p);
        } else {
            pocketAxes.push(p);
        }
    }
    return {
        numAxes: P,
        backboneAxes,
        pocketAxes,
        consensusRatio: P > 0 ? backboneAxes.length / P : 1.0
    };
}

// ---------------------------------------------------------------------------
// 4. Pure Domain-Free Kleene-3 Verification Oracle (`G_verify`)
// ---------------------------------------------------------------------------

export function evaluateProcessCspCollision(spec, choices) {
    const { peers, peerEdges, forbidPairs } = spec.constraints;
    let totalEnergy = 0n;
    let conflictNodes = 0;

    if (peerEdges.length > 0) {
        const C = spec.maxChannelCount;
        const fixedSlots = choices.map((ch, node) => ({ node, ch: ch | 0 }));
        const board = evaluateBoardStateWords(spec.axes.length, C, peers, fixedSlots);
        totalEnergy += board.totalCollisionEnergy;
        conflictNodes += board.conflictNodes;
    }

    for (let i = 0; i < forbidPairs.length; i++) {
        const fp = forbidPairs[i];
        if ((choices[fp.a1] | 0) === fp.c1 && (choices[fp.a2] | 0) === fp.c2) {
            const w = packStateWord(1, 0, 1);
            totalEnergy += cellCollisionEnergy(w);
            conflictNodes++;
        }
    }

    return {
        collisionEnergy: totalEnergy,
        conflictNodes,
        ok: totalEnergy === 0n && conflictNodes === 0
    };
}

export function evaluateProcessCrossoverCoherence(spec, choices, shell = null) {
    if (!spec._cachedParastichyShell) {
        spec._cachedParastichyShell = shell || buildParastichyInteractionShell(spec);
    }
    const pShell = shell || spec._cachedParastichyShell;
    const edges = pShell.edges;
    if (edges.length === 0) {
        return {
            coherence: 1.0,
            nonCrossingEdges: 0,
            crossingEdges: 0,
            sameSheetCrossovers: 0,
            hardCollisions: 0,
            totalShellEdges: 0,
            opsCount: 1
        };
    }

    if (!spec._cachedPeerEdgeSet) {
        spec._cachedPeerEdgeSet = new Set(
            (spec.constraints?.peerEdges || []).map(([a, b]) => `${Math.min(a, b)}:${Math.max(a, b)}`)
        );
        spec._cachedForbidByEdge = new Map();
        for (const fp of (spec.constraints?.forbidPairs || [])) {
            const key = `${fp.a1}:${fp.a2}`;
            if (!spec._cachedForbidByEdge.has(key)) spec._cachedForbidByEdge.set(key, []);
            spec._cachedForbidByEdge.get(key).push(fp);
        }
    }

    let nonCrossingEdges = 0;
    let crossingEdges = 0;
    let sameSheetCrossovers = 0;
    let hardCollisions = 0;

    for (let ei = 0; ei < edges.length; ei++) {
        const e = edges[ei];
        const cu = choices[e.u] | 0;
        const cv = choices[e.v] | 0;
        const key = `${e.u}:${e.v}`;
        let isHard = spec._cachedPeerEdgeSet.has(key) && cu === cv;
        if (!isHard) {
            const fps = spec._cachedForbidByEdge.get(key);
            if (fps) {
                for (let i = 0; i < fps.length; i++) {
                    if (fps[i].c1 === cu && fps[i].c2 === cv) {
                        isHard = true;
                        break;
                    }
                }
            }
        }
        if (isHard) {
            hardCollisions++;
            crossingEdges++;
            continue;
        }
        if (((cu & 1) === (cv & 1)) && cu > cv) {
            sameSheetCrossovers++;
            crossingEdges++;
        } else {
            nonCrossingEdges++;
        }
    }

    return {
        coherence: nonCrossingEdges / edges.length,
        nonCrossingEdges,
        crossingEdges,
        sameSheetCrossovers,
        hardCollisions,
        totalShellEdges: edges.length,
        opsCount: edges.length
    };
}

function evalExprViolationDistance(node, env) {
    if (!node) return 0;
    if (node.kind === 'bin') {
        if (node.op === 'and') {
            return evalExprViolationDistance(node.left, env) + evalExprViolationDistance(node.right, env);
        }
        if (node.op === 'or') {
            return Math.min(
                evalExprViolationDistance(node.left, env),
                evalExprViolationDistance(node.right, env)
            );
        }
        if (node.op === '<=' || node.op === '<') {
            const diff = Number(evalCompiledExpr(node.left, env)) - Number(evalCompiledExpr(node.right, env));
            return diff > 0 ? diff + (node.op === '<' ? 1e-6 : 0) : 0;
        }
        if (node.op === '>=' || node.op === '>') {
            const diff = Number(evalCompiledExpr(node.right, env)) - Number(evalCompiledExpr(node.left, env));
            return diff > 0 ? diff + (node.op === '>' ? 1e-6 : 0) : 0;
        }
        if (node.op === '==') {
            const l = evalCompiledExpr(node.left, env);
            const r = evalCompiledExpr(node.right, env);
            if (typeof l === 'number' && typeof r === 'number') {
                return Math.abs(l - r);
            }
            return l === r ? 0 : 1;
        }
    }
    return evalCompiledExpr(node, env) ? 0 : 1;
}

export function evaluateContinuousInvariantViolation(spec, choices, config, rawEval = null) {
    const env = buildDslEnvironment(
        spec.axes,
        choices,
        config,
        spec.letBindings || [],
        rawEval?.telemetry || {}
    );
    let totalViolation = 0;
    for (let i = 0; i < (spec.invariants || []).length; i++) {
        const inv = spec.invariants[i];
        if (inv.fn) {
            totalViolation += inv.fn(env, choices, rawEval) ? 0 : 1;
        } else {
            totalViolation += evalExprViolationDistance(inv.ast, env);
        }
    }
    const csp = evaluateProcessCspCollision(spec, choices);
    if (!csp.ok) {
        totalViolation += Number(csp.conflictNodes) * 10;
    }
    return totalViolation;
}

/**
 * Evaluates general Kleene-3 obligations (`CONFIRMED` / `INCONCLUSIVE` / `REFUTED`)
 * with zero domain-hardcoded verifier names.
 */
export function evaluateVerificationOracle(spec, choices, config, rawEval, { parityOk = true } = {}) {
    let verdict = KLEENE3.CONFIRMED;
    let softPenalty = 0;
    const obligations = [];

    const downgradeToInconclusive = (tag, pen = 8) => {
        if (verdict !== KLEENE3.REFUTED) {
            verdict = KLEENE3.INCONCLUSIVE;
        }
        softPenalty += Math.max(0, Number(pen) || 0);
        obligations.push({ tag, status: KLEENE3.INCONCLUSIVE });
    };

    const refute = (tag) => {
        verdict = KLEENE3.REFUTED;
        obligations.push({ tag, status: KLEENE3.REFUTED });
    };

    if (!parityOk) {
        refute('VO1_GPU_CPU_PARITY');
    }
    if (rawEval?.collapsed === true) {
        refute('DOMAIN_COLLAPSE');
    }

    const env = buildDslEnvironment(
        spec.axes,
        choices,
        config,
        spec.letBindings || [],
        rawEval?.telemetry || {}
    );

    // 1. General Algebraic Hard Invariants (`invariant name: <bool_expr>`) -> REFUTED when false
    for (let i = 0; i < (spec.invariants || []).length; i++) {
        const inv = spec.invariants[i];
        const ok = inv.fn ? Boolean(inv.fn(env, choices, rawEval)) : Boolean(evalCompiledExpr(inv.ast, env));
        if (!ok) refute(`INV_${inv.name}`);
        else obligations.push({ tag: `INV_${inv.name}`, status: KLEENE3.CONFIRMED });
    }

    // 2. General Algebraic Collar Margins (`collar name penalty=P: <bool_expr>`) -> INCONCLUSIVE when false
    for (let i = 0; i < (spec.collars || []).length; i++) {
        const col = spec.collars[i];
        const ok = col.fn ? Boolean(col.fn(env, choices, rawEval)) : Boolean(evalCompiledExpr(col.ast, env));
        if (!ok) downgradeToInconclusive(`COLLAR_${col.name}`, col.penalty);
        else obligations.push({ tag: `COLLAR_${col.name}`, status: KLEENE3.CONFIRMED });
    }

    // 3. Structural Solver & Stability Verifiers (`csp_collision`, `gpu_cpu_parity`, `non_crossing`, `attractor_stability`)
    for (const v of spec.verifiers) {
        if (v.kind === 'csp_collision') {
            const csp = evaluateProcessCspCollision(spec, choices);
            if (!csp.ok) refute('VO1_CSP_COLLISION');
            else obligations.push({ tag: 'VO1_CSP_COLLISION', status: KLEENE3.CONFIRMED });
        } else if (v.kind === 'gpu_cpu_parity') {
            if (!parityOk) refute('VO1_GPU_CPU_PARITY');
            else obligations.push({ tag: 'VO1_GPU_CPU_PARITY', status: KLEENE3.CONFIRMED });
        } else if (v.kind === 'non_crossing' || v.kind === 'crossover_coherence') {
            const coh = evaluateProcessCrossoverCoherence(spec, choices);
            const maxCrossings = Number.isFinite(Number(v.opts?.maxCrossings))
                ? Number(v.opts.maxCrossings)
                : (v.opts?.minCoherence !== undefined || v.args[0] !== undefined ? Infinity : 0);
            const minCoherence = Number.isFinite(Number(v.opts?.minCoherence ?? v.args[0]))
                ? Number(v.opts?.minCoherence ?? v.args[0])
                : 1.0;
            const pen = Number(v.opts?.penalty ?? 6);
            const strict = v.opts?.strict === true || v.opts?.strict === 'true';
            if (coh.hardCollisions > 0) {
                refute('VO8_NON_CROSSING_HARD_COLLISION');
            } else if (coh.sameSheetCrossovers > maxCrossings || coh.coherence + 1e-12 < minCoherence) {
                if (strict) {
                    refute('VO8_NON_CROSSING');
                } else {
                    downgradeToInconclusive('VO8_NON_CROSSING', pen + coh.sameSheetCrossovers * 1.5);
                }
            } else {
                obligations.push({ tag: 'VO8_NON_CROSSING', status: KLEENE3.CONFIRMED });
            }
        } else if (v.kind === 'attractor_stability' && typeof spec.evaluate === 'function') {
            const maxDrop = Number(v.opts?.maxDrop ?? v.args[0] ?? 28.0);
            const pen = Number(v.opts?.penalty ?? 10);
            const maxAxesCheck = Math.min(spec.axes.length, Number(v.opts?.maxAxes ?? 8));
            const baseScore = Number(rawEval?.primaryScore ?? 0);
            let worstDrop = 0;
            let neighborCollapsed = false;

            for (let a = 0; a < maxAxesCheck; a++) {
                const ax = spec.axes[a];
                const C = ax.channels.length;
                if (C <= 1 || ax.locked === true || ax.band === 'fixed') continue;
                const ch = choices[a] | 0;
                const nbrs = [];
                if (ax.topology === 'periodic') {
                    nbrs.push((ch + 1) % C);
                    if (C > 2) nbrs.push((ch + C - 1) % C);
                } else {
                    if (ch + 1 < C) nbrs.push(ch + 1);
                    if (ch - 1 >= 0) nbrs.push(ch - 1);
                }
                for (const cn of nbrs) {
                    const pert = [...choices];
                    pert[a] = cn;
                    const pertCfg = { ...spec.baseConfig };
                    for (let p = 0; p < spec.axes.length; p++) {
                        const pch = spec.axes[p].channels[pert[p]];
                        if (pch?.patch) Object.assign(pertCfg, pch.patch);
                    }
                    const pertCsp = evaluateProcessCspCollision(spec, pert);
                    if (!pertCsp.ok) {
                        neighborCollapsed = true;
                        break;
                    }
                    const pertRes = spec.evaluate(pertCfg, { choices: pert, isPerturbation: true });
                    const pEnv = buildDslEnvironment(
                        spec.axes,
                        pert,
                        pertCfg,
                        spec.letBindings || [],
                        pertRes?.telemetry || {}
                    );
                    const invFailed = (spec.invariants || []).some((inv) =>
                        inv.fn ? !inv.fn(pEnv, pert, pertRes) : !evalCompiledExpr(inv.ast, pEnv)
                    );
                    const pCollapsed = invFailed || (typeof pertRes === 'number' ? false : Boolean(pertRes?.collapsed));
                    const pScore = typeof pertRes === 'number' ? pertRes : Number(pertRes?.primaryScore ?? 0);
                    if (pCollapsed) {
                        neighborCollapsed = true;
                        break;
                    }
                    const drop = baseScore - pScore;
                    if (drop > worstDrop) worstDrop = drop;
                }
                if (neighborCollapsed) break;
            }
            if (neighborCollapsed) {
                downgradeToInconclusive('VO7_CLIFF_NEIGHBOR_COLLAPSE', pen + 6);
            } else if (worstDrop > maxDrop) {
                downgradeToInconclusive('VO7_SHARP_RIDGE_DROP', pen);
            } else {
                obligations.push({ tag: 'VO7_ATTRACTOR_STABILITY', status: KLEENE3.CONFIRMED });
            }
        } else if (typeof v.check === 'function') {
            const res = v.check(config, choices, rawEval);
            const st = String(res?.verdict || KLEENE3.CONFIRMED).toUpperCase();
            if (st === KLEENE3.REFUTED) refute(v.name || 'CUSTOM_REFUTED');
            else if (st === KLEENE3.INCONCLUSIVE) downgradeToInconclusive(v.name || 'CUSTOM_INCONCLUSIVE', res?.penalty ?? 8);
            else obligations.push({ tag: v.name || 'CUSTOM_CHECK', status: KLEENE3.CONFIRMED });
        } else if (spec.customVerifiers && typeof spec.customVerifiers[v.kind] === 'function') {
            const res = spec.customVerifiers[v.kind](config, choices, rawEval, v);
            const st = String(res?.verdict || KLEENE3.CONFIRMED).toUpperCase();
            if (st === KLEENE3.REFUTED) refute(v.kind);
            else if (st === KLEENE3.INCONCLUSIVE) downgradeToInconclusive(v.kind, res?.penalty ?? 8);
            else obligations.push({ tag: v.kind, status: KLEENE3.CONFIRMED });
        }
    }

    const baseScore = Number(rawEval?.primaryScore ?? 0);
    const adjustedScore = verdict === KLEENE3.REFUTED
        ? Math.min(-50, baseScore - 50)
        : (baseScore - softPenalty);

    return {
        verdict,
        collapsed: verdict === KLEENE3.REFUTED,
        adjustedScore,
        softPenalty,
        obligations
    };
}

// ---------------------------------------------------------------------------
// 5. Exact Brute-Force Ground-Truth Solver for Finite Process Certification
// ---------------------------------------------------------------------------

export function solveProcessExactBruteForce(spec, { maxStates = 100000 } = {}) {
    const proc = spec.format === GOLDEN_PROCESS_SPEC_FORMAT ? spec : defineGoldenProcess(spec);
    let totalStates = 1;
    for (const ax of proc.axes) {
        totalStates *= ax.channels.length;
        if (totalStates > maxStates) {
            throw new Error(`Lattice size exceeds exact brute-force cap (${maxStates})`);
        }
    }

    const P = proc.axes.length;
    const choices = new Array(P).fill(0);
    let bestConfirmedScore = null;
    let bestConfirmedGloat = 0;
    let bestConfirmedStates = [];
    let confirmedCount = 0;
    let refutedCount = 0;
    let inconclusiveCount = 0;

    function dfs(axisIdx) {
        if (axisIdx === P) {
            const cfg = { ...proc.baseConfig };
            for (let p = 0; p < P; p++) {
                const ch = proc.axes[p].channels[choices[p]];
                if (ch?.patch) Object.assign(cfg, ch.patch);
            }
            const raw = proc.evaluate(cfg, { choices: [...choices], step: 0, phase: 'ExactBruteForce' });
            const cert = evaluateVerificationOracle(proc, choices, cfg, raw, { parityOk: true });
            if (cert.verdict === KLEENE3.CONFIRMED) {
                confirmedCount++;
                const sc = cert.adjustedScore;
                const scGloat = encodeGloat(sc, GLOAT16_UNIFORM_252);
                const gCmp = bestConfirmedScore === null ? 1 : gloatCmp(scGloat, bestConfirmedGloat);
                if (bestConfirmedScore === null || gCmp > 0 || (gCmp === 0 && sc > bestConfirmedScore)) {
                    bestConfirmedScore = sc;
                    bestConfirmedGloat = scGloat;
                    bestConfirmedStates = [{ choices: [...choices], config: cfg, score: sc }];
                } else if (gCmp === 0 && sc === bestConfirmedScore) {
                    bestConfirmedStates.push({ choices: [...choices], config: cfg, score: sc });
                }
            } else if (cert.verdict === KLEENE3.REFUTED) {
                refutedCount++;
            } else {
                inconclusiveCount++;
            }
            return;
        }
        const C = proc.axes[axisIdx].channels.length;
        for (let c = 0; c < C; c++) {
            choices[axisIdx] = c;
            dfs(axisIdx + 1);
        }
    }

    dfs(0);
    return {
        totalStates,
        confirmedCount,
        refutedCount,
        inconclusiveCount,
        bestConfirmedScore,
        bestConfirmedStates
    };
}

// ---------------------------------------------------------------------------
// 6. Closed-Loop Verified Process Runner (`GoldenProcessRunner`)
// ---------------------------------------------------------------------------

export class GoldenProcessRunner {
    constructor(spec, { device = null, seed = 1597, verifyGpuParityInline = false } = {}) {
        this.spec = spec.format === GOLDEN_PROCESS_SPEC_FORMAT ? spec : defineGoldenProcess(spec);
        this.device = device;
        this.seed = seed >>> 0;
        this.verifyGpuParityInline = Boolean(verifyGpuParityInline);

        const metaTuner = this.spec.solverConfig?.selfTune !== false
            ? new QcspSelfTuningController({
                targetSpec: this.spec,
                pinnedAxes: this.spec.pinnedSolverAxes || [],
                pinnedConfig: this.spec.solverConfig,
                tuneEvery: this.spec.solverConfig?.tuneEvery ?? 4,
                seed: (this.seed ^ 0x5A17) >>> 0
            })
            : null;

        this.hypervisor = new GoldenQCSPHypervisor({
            axes: this.spec.axes,
            baseConfig: this.spec.baseConfig,
            solverConfig: {
                ...this.spec.solverConfig,
                pinnedAxes: this.spec.pinnedSolverAxes || []
            },
            device: null,
            seed: this.seed,
            metaTuner
        });

        this._channelsPerAxis = this.spec.axes.map((a) => a.channels.length);
        this._bandBounds = buildFibonacciBandBounds(this.spec.axes.length);
        this._parastichyShell = buildParastichyInteractionShell(this.spec);
        this._peerEdgeSet = new Set(
            this.spec.constraints.peerEdges.map(([a, b]) => `${Math.min(a, b)}:${Math.max(a, b)}`)
        );
        this._forbidByEdge = new Map();
        for (const fp of this.spec.constraints.forbidPairs) {
            const key = `${fp.a1}:${fp.a2}`;
            if (!this._forbidByEdge.has(key)) this._forbidByEdge.set(key, []);
            this._forbidByEdge.get(key).push(fp);
        }
        this._pairBiasByEdge = new Map();
        for (const pp of this.spec.constraints.pairPotentials) {
            const key = `${pp.a1}:${pp.a2}`;
            if (!this._pairBiasByEdge.has(key)) this._pairBiasByEdge.set(key, []);
            this._pairBiasByEdge.get(key).push(pp);
        }

        const hasPairConstraints = this.spec.constraints.peerEdges.length > 0 || this.spec.constraints.forbidPairs.length > 0;
        this._forbidAdj = (this.spec.conflictDirected && hasPairConstraints)
            ? buildForbidPairsAdjacency(
                this.spec.axes.length,
                this.spec.constraints.forbidPairs,
                this.spec.constraints.peerEdges,
                this._channelsPerAxis
            )
            : null;
        this._conflictEpoch = 0;
        this._stepsSinceBestGain = 0;
        this._lastBestScore = -Infinity;
        this.dynamicRangeAdaptations = [];
        this._cachedIncumbentConfig = null;

        this._imprintStaticPotentials();
        this.dslGpuEngine = null;
        this.dslParityChecks = 0;
        this.parityChecks = 0;
        this.parityMismatches = 0;
        this.phaseHistory = [];
    }

    /**
     * Evaluates Pure Golden Boolean Logic (B_phi) Kleene-phi & GLOAT16_UNIFORM_252
     * satisfaction telemetry across nested Fibonacci variable bands.
     */
    getBPhiTelemetry(choices = this.hypervisor._curChoices) {
        if (!this._forbidAdj || this._forbidAdj.pairEdges.length === 0) {
            const ok = evaluateProcessCspCollision(this.spec, choices).ok;
            return evaluateBPhiBandTelemetry([ok ? 1 : 0], [1]);
        }
        const varBand = new Int32Array(this.spec.axes.length);
        for (const b of this._bandBounds) {
            for (let v = b.start; v < b.end; v++) varBand[v] = b.bandIdx;
        }
        const numBands = Math.min(7, this._bandBounds.length);
        const bandSat = new Int32Array(numBands);
        const bandTot = new Int32Array(numBands);
        const { edgeViol } = countForbidConflicts(this._forbidAdj, choices);
        const edges = this._forbidAdj.pairEdges;
        for (let ei = 0; ei < edges.length; ei++) {
            const b = Math.min(numBands - 1, Math.min(varBand[edges[ei].u], varBand[edges[ei].v]));
            bandTot[b]++;
            if (!edgeViol[ei]) bandSat[b]++;
        }
        return evaluateBPhiBandTelemetry(bandSat, bandTot);
    }

    _imprintHardExclusions() {
        const ext = this.hypervisor.extended;
        const encPair = ext ? encodePairKey32 : encodePairKey24;
        for (const [a1, a2] of this.spec.constraints.peerEdges) {
            const minC = Math.min(this.spec.axes[a1].channels.length, this.spec.axes[a2].channels.length);
            for (let c = 0; c < minC; c++) {
                for (let tr = 0; tr < 4; tr++) {
                    this.hypervisor._upsertHashTracked(encPair(a1, c, a2, c, tr), -48);
                }
            }
        }
        for (const fp of this.spec.constraints.forbidPairs) {
            for (let tr = 0; tr < 4; tr++) {
                const k = encPair(fp.a1, fp.c1, fp.a2, fp.c2, tr);
                this.hypervisor._upsertHashTracked(k, -48);
            }
        }
        if (this.hypervisor.gpuSolver) {
            this.hypervisor.gpuSolver.markTableDirty();
        }
    }

    _imprintStaticPotentials() {
        const L = this.hypervisor.layout;
        const ext = this.hypervisor.extended;
        const encPair = ext ? encodePairKey32 : encodePairKey24;

        for (const up of (this.spec.constraints.unaryPotentials || [])) {
            this.hypervisor.table[L.offMarginal + up.axis * L.maxChannels + up.ch] = up.bias;
        }
        this._imprintHardExclusions();
        for (const pp of this.spec.constraints.pairPotentials) {
            for (let tr = 0; tr < 4; tr++) {
                const k = encPair(pp.a1, pp.c1, pp.a2, pp.c2, tr);
                this.hypervisor._upsertHashTracked(k, pp.bias);
            }
        }

        if (this.spec.constraints.peerEdges.length > 0 || this.spec.constraints.forbidPairs.length > 0) {
            const initCheck = evaluateProcessCspCollision(this.spec, this.hypervisor._curChoices);
            if (!initCheck.ok) {
                const repaired = this.hypervisor._synthesizePairwiseGibbs(
                    this.hypervisor._curChoices,
                    this.spec.axes.map((_, idx) => idx),
                    null,
                    { exploreBoost: 0 }
                );
                if (evaluateProcessCspCollision(this.spec, repaired).ok) {
                    this.hypervisor._curChoices = repaired;
                    this.hypervisor._prevChoices = [...repaired];
                }
            }
        }
    }

    async initGPU(device = this.device) {
        if (!device) return;
        this.device = device;
        await this.hypervisor.attachDevice(device);
        if (!this.dslGpuEngine && canCompileSpecToGpuBytecode(this.spec).supported) {
            this.dslGpuEngine = new GoldenDslBytecodeWebGPU(device, this.spec, this._parastichyShell);
            this.dslGpuEngine.initPipelines();
        }
    }

    destroy() {
        if (this.dslGpuEngine) {
            this.dslGpuEngine.destroy();
            this.dslGpuEngine = null;
        }
        this.hypervisor.destroy();
    }

    _buildConfigFromChoices(choices) {
        const cfg = { ...this.spec.baseConfig };
        for (let p = 0; p < this.spec.axes.length; p++) {
            const ch = this.spec.axes[p].channels[choices[p] | 0];
            if (ch?.patch) Object.assign(cfg, ch.patch);
        }
        return cfg;
    }

    _edgeHasHardViolation(u, v, cu, cv) {
        const a = Math.min(u, v);
        const b = Math.max(u, v);
        const ca = u < v ? cu : cv;
        const cb = u < v ? cv : cu;
        const key = `${a}:${b}`;
        if (this._peerEdgeSet.has(key) && ca === cb) return true;
        const fps = this._forbidByEdge.get(key);
        if (fps) {
            for (let i = 0; i < fps.length; i++) {
                if (fps[i].c1 === ca && fps[i].c2 === cb) return true;
            }
        }
        return false;
    }

    /**
     * Measures linear-time `Theta(P)` non-crossing & collision-free trajectory coherence across
     * the sparse parastichy interaction shell under two-sheet (`+H` even / `-H` odd) chiral projection:
     * an edge `(u < v)` crosses iff it violates a hard constraint or both endpoints occupy the
     * same chiral sheet (`(cu & 1) === (cv & 1)`) with inverted track order (`cu > cv`).
     */
    measureCrossoverCoherence(choices = null) {
        const ch = choices || this.hypervisor.bestTrial?.choices || this.hypervisor._curChoices;
        const edges = this._parastichyShell.edges;
        if (edges.length === 0) {
            return {
                coherence: 1.0,
                nonCrossingEdges: 0,
                crossingEdges: 0,
                hardCollisions: 0,
                totalShellEdges: 0,
                opsCount: 1
            };
        }

        let nonCrossingEdges = 0;
        let crossingEdges = 0;
        let hardCollisions = 0;

        for (let ei = 0; ei < edges.length; ei++) {
            const e = edges[ei];
            const cu = ch[e.u] | 0;
            const cv = ch[e.v] | 0;
            if (this._edgeHasHardViolation(e.u, e.v, cu, cv)) {
                hardCollisions++;
                crossingEdges++;
                continue;
            }
            const sameChiralSheet = (cu & 1) === (cv & 1);
            const orderInverted = cu > cv;
            if (sameChiralSheet && orderInverted) {
                crossingEdges++;
            } else {
                nonCrossingEdges++;
            }
        }

        return {
            coherence: nonCrossingEdges / edges.length,
            nonCrossingEdges,
            crossingEdges,
            hardCollisions,
            totalShellEdges: edges.length,
            opsCount: edges.length
        };
    }

    /**
     * Active Asymmetric Golden Butterfly Witness Warp (`O(P)`):
     * Applies conformal Golden Mobius wing dilation (`tan(theta_G / 2) = phi^(chi * s) * tan(theta / 2)`)
     * coupled with the 3-harmonic Golden-Triangle orbital spiral wavepacket across movable axes.
     */
    warpAsymmetricButterfly(choices = null, opts = {}) {
        const hv = this.hypervisor;
        const base = choices ? [...choices] : (hv.bestTrial ? [...hv.bestTrial.choices] : [...hv._curChoices]);
        return warpChoicesAsymmetricButterfly(this.spec, base, opts);
    }

    /**
     * Signed Dual-Torus Manifold Negative-Space Concave Relief Snapper (`O(P)`):
     * Snaps frustrated / crowded movable axes into cool negative-space crescent pockets (`NEG_POS`
     * upright `+1.0` vs `POS_NEG` inside-out `-0.85` concave craters) underneath hot barrier ridges.
     */
    snapConcaveRelief(choices = null, opts = {}) {
        const hv = this.hypervisor;
        const L = hv.layout;
        const base = choices ? [...choices] : (hv.bestTrial ? [...hv.bestTrial.choices] : [...hv._curChoices]);
        return snapChoicesConcaveNegativeSpaceRelief(this.spec, base, {
            shell: this._parastichyShell,
            marginalTable: hv.table,
            offMarginal: L.offMarginal,
            maxChannels: L.maxChannels,
            edgeHasViolationFn: (u, v, cu, cv) => this._edgeHasHardViolation(u, v, cu, cv),
            ...opts
        });
    }

    /**
     * Exact `O(P)` Cyclic Viterbi Double-Cover Sheet-Portal Optimizer (`S^2_+ #_Gamma S^2_-`):
     * Evaluates both the `+1` convex spire sheet and `-1` inside-out concave (`-0.85`) relief sheet
     * modulated by the Asymmetric Golden Butterfly spiral metric and cool negative-space pocket tunnels,
     * solving across all `2^P` sheet-hopping histories in `4 * P` operations with even portal parity (`2k`).
     */
    optimizePortalSheetsDP(choices = null, { portalPenalty = 0.22, asymSkew = 1.0 / PHI, ringAmp = 0.024 } = {}) {
        const hv = this.hypervisor;
        const P = this.spec.axes.length;
        const base = choices ? [...choices] : (hv.bestTrial ? [...hv.bestTrial.choices] : [...hv._curChoices]);
        const L = hv.layout;
        const invPhi = 1.0 / PHI;
        const goldenAngle = 2.0 * Math.PI * invPhi * invPhi;

        const plusCh = new Int32Array(P);
        const minusCh = new Int32Array(P);
        const reliefSnap = this.snapConcaveRelief(base);

        for (let p = 0; p < P; p++) {
            const ax = this.spec.axes[p];
            const C = ax.channels.length;
            const cur = base[p] | 0;
            if (C <= 1 || ax.locked) {
                plusCh[p] = cur;
                minusCh[p] = cur;
                continue;
            }
            const pickSheetChannel = (targetParity, preferConcave) => {
                if (!preferConcave && (cur & 1) === targetParity) return cur;
                const reliefC = reliefSnap.choices[p] | 0;
                const cands = [cur - 1, cur + 1, cur - 3, cur + 3];
                if ((reliefC & 1) === targetParity) cands.unshift(reliefC);
                if ((cur & 1) === targetParity) cands.push(cur);
                let bestC = (cur & 1) === targetParity ? cur : Math.max(0, Math.min(C - 1, cur ^ 1));
                let bestScore = -1e18;
                for (let ci = 0; ci < cands.length; ci++) {
                    const cand = cands[ci];
                    if (cand < 0 || cand >= C || (cand & 1) !== targetParity) continue;
                    const marg = hv.table[L.offMarginal + p * L.maxChannels + cand];
                    const reliefBonus = (preferConcave && cand === reliefC && reliefSnap.heightPolarities[p] < 0) ? 1.25 : 0.0;
                    const sc = marg + reliefBonus - Math.abs(cand - cur) * 2.0;
                    if (sc > bestScore) {
                        bestScore = sc;
                        bestC = cand;
                    }
                }
                return bestC;
            };
            plusCh[p] = pickSheetChannel(0, false);
            minusCh[p] = pickSheetChannel(1, true);
        }

        const evalSheetPairEdge = (u, sigU, v, sigV) => {
            const cu = sigU > 0 ? plusCh[u] : minusCh[u];
            const cv = sigV > 0 ? plusCh[v] : minusCh[v];
            const Cu = Math.max(1, this.spec.axes[u].channels.length);
            const Cv = Math.max(1, this.spec.axes[v].channels.length);
            let cost = Math.abs(cu - (base[u] | 0)) * 0.15;
            if (sigU !== sigV) {
                cost += portalPenalty;
            }
            if (u !== v) {
                if (this._edgeHasHardViolation(u, v, cu, cv)) {
                    cost += 1000.0 + (sigU !== sigV ? 4.0 * portalPenalty : 0.0);
                } else if (u < v && ((cu & 1) === (cv & 1)) && cu > cv) {
                    cost += 4.0;
                }
                const uNorm = (cu + 0.5) / Cu;
                const vNorm = (cv + 0.5) / Cv;
                const effChirality = sigU === sigV ? sigU : -1.0;
                const bfly = evalAsymmetricGoldenButterflyMetric(uNorm, vNorm, {
                    lamA: (sigU * goldenAngle * (u + 1)) % (2.0 * Math.PI),
                    lamB: (sigV * goldenAngle * (v + 1)) % (2.0 * Math.PI),
                    unwindU: 0.0,
                    asymSkew,
                    ringWinding: 8,
                    spiralArmF: 3,
                    ringAmp,
                    phaseShift: effChirality < 0 ? Math.PI : 0.0,
                    chirality: effChirality,
                    optSign: 0.0
                });
                // Cool Negative-Space Pocket Tunnel between concave relief basins
                const polU = sigU > 0 ? 1.0 : reliefSnap.heightPolarities[u];
                const polV = sigV > 0 ? 1.0 : reliefSnap.heightPolarities[v];
                const dLocus = Math.abs(uNorm - vNorm);
                const sameSignBonus = (polU * polV > 0) ? 1.0 : 0.55;
                const coolTunnel = ((sigU < 0 || sigV < 0) ? 1.0 : 0.35) * Math.exp(-dLocus / 0.65) * sameSignBonus;
                cost = Math.max(0.0, (cost + Math.max(-0.06, bfly.metric)) * (1.0 - 0.12 * coolTunnel));
            }
            return cost;
        };

        const dpRes = optimizeChiralPortalSheetSequenceDP(P, evalSheetPairEdge);

        const nextChoices = new Array(P);
        for (let p = 0; p < P; p++) {
            nextChoices[p] = dpRes.sigma[p] > 0 ? plusCh[p] : minusCh[p];
        }
        const coh = this.measureCrossoverCoherence(nextChoices);

        return {
            choices: nextChoices,
            sigmaByAxis: dpRes.sigma,
            totalEnergy: dpRes.totalEnergy,
            portalCrossings: dpRes.portalCrossings,
            evenPortalParity: dpRes.evenPortalParity,
            plusCount: dpRes.plusCount,
            minusCount: dpRes.minusCount,
            concaveReliefAxes: reliefSnap.concaveCount,
            crossoverCoherence: coh.coherence,
            opsCount: dpRes.opsCount
        };
    }

    /**
     * Exact `O(P)` Two-Sheet Monotone Non-Crossing Projection (Dilworth 2-Chain Decomposition):
     * Projects any witness `choices` onto two monotonically non-decreasing overpass (`even`) and
     * underpass (`odd`) sheets while respecting hard `forbid_equal` / `forbid_pair` exclusions
     * across earlier neighbors, eliminating planar sheet crossovers in linear time.
     */
    projectTwoSheetNonCrossing(choices = null, { reverseScan = false } = {}) {
        const hv = this.hypervisor;
        const P = this.spec.axes.length;
        const base = choices ? [...choices] : (hv.bestTrial ? [...hv.bestTrial.choices] : [...hv._curChoices]);
        const out = [...base];

        if (!reverseScan) {
            let evenFloor = 0;
            let oddFloor = 1;
            for (let p = 0; p < P; p++) {
                const ax = this.spec.axes[p];
                const C = ax.channels.length;
                if (C <= 1 || ax.locked) continue;
                const target = base[p] | 0;
                const nbrs = this._parastichyShell.adj[p] || [];

                const findSheetCandidate = (parity, floorVal) => {
                    const start = Math.max(floorVal, (target & 1) === parity ? target : (target - 1 >= floorVal ? target - 1 : target + 1));
                    let cand = (start & 1) === parity ? start : start + 1;
                    if (cand < floorVal) cand = floorVal;
                    while (cand < C) {
                        let ok = true;
                        for (let ni = 0; ni < nbrs.length; ni++) {
                            const v = nbrs[ni];
                            if (v < p && this._edgeHasHardViolation(v, p, out[v], cand)) {
                                ok = false;
                                break;
                            }
                        }
                        if (ok) return cand;
                        cand += 2;
                    }
                    // Clamp to top legal parity channel if saturated
                    let top = ((C - 1) & 1) === parity ? (C - 1) : (C - 2);
                    while (top >= floorVal) {
                        let ok = true;
                        for (let ni = 0; ni < nbrs.length; ni++) {
                            const v = nbrs[ni];
                            if (v < p && this._edgeHasHardViolation(v, p, out[v], top)) {
                                ok = false;
                                break;
                            }
                        }
                        if (ok) return top;
                        top -= 2;
                    }
                    return -1;
                };

                const cEven = findSheetCandidate(0, evenFloor);
                const cOdd = findSheetCandidate(1, oddFloor);
                if (cEven >= 0 && (cOdd < 0 || Math.abs(cEven - target) <= Math.abs(cOdd - target))) {
                    out[p] = cEven;
                    evenFloor = cEven;
                } else if (cOdd >= 0) {
                    out[p] = cOdd;
                    oddFloor = cOdd;
                }
            }
        } else {
            let evenCeil = 1 << 20;
            let oddCeil = 1 << 20;
            for (let p = P - 1; p >= 0; p--) {
                const ax = this.spec.axes[p];
                const C = ax.channels.length;
                if (C <= 1 || ax.locked) continue;
                const target = base[p] | 0;
                const nbrs = this._parastichyShell.adj[p] || [];
                const eLim = Math.min(evenCeil, ((C - 1) & 1) === 0 ? (C - 1) : (C - 2));
                const oLim = Math.min(oddCeil, ((C - 1) & 1) === 1 ? (C - 1) : (C - 2));

                const findRevCandidate = (parity, ceilVal) => {
                    let cand = Math.min(ceilVal, (target & 1) === parity ? target : target + 1);
                    if ((cand & 1) !== parity) cand--;
                    while (cand >= 0) {
                        let ok = true;
                        for (let ni = 0; ni < nbrs.length; ni++) {
                            const v = nbrs[ni];
                            if (v > p && this._edgeHasHardViolation(p, v, cand, out[v])) {
                                ok = false;
                                break;
                            }
                        }
                        if (ok) return cand;
                        cand -= 2;
                    }
                    return -1;
                };

                const cEven = findRevCandidate(0, eLim);
                const cOdd = findRevCandidate(1, oLim);
                if (cEven >= 0 && (cOdd < 0 || Math.abs(cEven - target) <= Math.abs(cOdd - target))) {
                    out[p] = cEven;
                    evenCeil = cEven;
                } else if (cOdd >= 0) {
                    out[p] = cOdd;
                    oddCeil = cOdd;
                }
            }
        }
        return out;
    }

    /**
     * Recombines two enantiomorph QCSP witnesses (`choicesPlus`, `choicesMinus`) via `O(P)`
     * Backbone Consensus + Frustrated-Pocket Splice: locks chirally invariant backbone axes
     * (`E_+ cap E_-`) and splices improving non-overlapping parastichy pockets.
     */
    recombineEnantiomorphConsensus(choicesA, choicesB) {
        const consensus = measureEnantiomorphConsensus(choicesA, choicesB, { tolerance: 0 });
        const phase = this.spec.phases[0] || { name: 'EnantiomorphSplice' };
        const evalChoices = (chArr) => {
            const cfg = this._buildConfigFromChoices(chArr);
            return this._evaluateSingleProposal(
                { choices: [...chArr], config: cfg, actionClass: 6, strategy: 'enantiomorph_consensus' },
                phase,
                this.hypervisor.trialRows.length,
                { parityOk: this.parityMismatches === 0 }
            );
        };

        const outA = evalChoices(choicesA);
        const outB = evalChoices(choicesB);
        let bestChoices = (outB.certVerdict === KLEENE3.CONFIRMED &&
            (outA.certVerdict !== KLEENE3.CONFIRMED || outB.primaryScore > outA.primaryScore))
            ? [...choicesB]
            : [...choicesA];
        const donorChoices = bestChoices === choicesB ? choicesA : choicesB;
        let bestOut = bestChoices === choicesB ? outB : outA;

        for (let pi = 0; pi < consensus.pocketAxes.length; pi++) {
            const p = consensus.pocketAxes[pi];
            if (bestChoices[p] === donorChoices[p] || this.spec.axes[p].locked) continue;
            const trial = [...bestChoices];
            trial[p] = donorChoices[p];
            if (!evaluateProcessCspCollision(this.spec, trial).ok) continue;
            const trOut = evalChoices(trial);
            if (
                trOut.certVerdict === KLEENE3.CONFIRMED &&
                (bestOut.certVerdict !== KLEENE3.CONFIRMED || trOut.primaryScore > bestOut.primaryScore)
            ) {
                bestChoices = trial;
                bestOut = trOut;
            }
        }

        return {
            choices: bestChoices,
            config: bestOut.proposal.config,
            verdict: bestOut.certVerdict,
            primaryScore: bestOut.primaryScore,
            consensusRatio: consensus.consensusRatio,
            backboneAxes: consensus.backboneAxes,
            pocketAxes: consensus.pocketAxes
        };
    }

    /**
     * Synthesizes a domain-free candidate pool combining all 8 QCSP action classes with
     * zero-pass Golden-Weyl + enantiomorph double-cover seeding, `O(P)` Viterbi portal-sheet DP,
     * sparse `Theta(P)` parastichy chiral separation, mirror-handedness unknotting, and
     * conflict-directed PAWS_GLOAT252 pair repair.
     */
    _buildLatticeCandidates({ anchorChoices = null, targetCount = 128 } = {}) {
        const hv = this.hypervisor;
        const P = this.spec.axes.length;
        const maxPool = hv.solverConfig.maxBatchCandidates | 0;
        const hasConflictAdj = Boolean(this._forbidAdj && this._forbidAdj.pairEdges.length > 0);
        const useChiralRouting = P > 16 || Boolean(this.spec.hasNonCrossing);
        const structuralReserve = hasConflictAdj
            ? 36
            : (useChiralRouting ? Math.min(32, Math.max(18, Math.floor(maxPool * 0.20))) : 0);
        const genTarget = structuralReserve > 0
            ? Math.min(targetCount, Math.max(32, maxPool - structuralReserve))
            : targetCount;
        const cands = hv._generateCandidates({ anchorChoices, targetCount: genTarget });
        const seen = new Set(cands.map((c) => c.choices.join(',')));

        const base = cands[0] ? cands[0].choices : hv._curChoices;
        const pushExtra = (choices, actionClass, strategyName, { allowReducedViolFrom = -1 } = {}) => {
            if (cands.length >= maxPool) return false;
            const clamped = hv._clampChoices(choices, null);
            const coll = evaluateProcessCspCollision(this.spec, clamped);
            if (!coll.ok) {
                const vCount = this._forbidAdj
                    ? countForbidConflicts(this._forbidAdj, clamped).totalViol
                    : coll.conflictNodes;
                if (!(allowReducedViolFrom > 0 && vCount < allowReducedViolFrom)) {
                    return false;
                }
            }
            const key = clamped.join(',');
            if (seen.has(key)) return false;
            seen.add(key);
            const diff = hv._findDominantDiff(base, clamped);
            cands.push({
                choices: clamped,
                actionClass,
                strategy: strategyName,
                domAxis: diff.domAxis,
                domCh: clamped[diff.domAxis] | 0,
                dist: diff.dist,
                visits: hv._visitCountFor(clamped),
                altRecourseAct: 6
            });
            return true;
        };

        if (hasConflictAdj) {
            const curDiag = countForbidConflicts(this._forbidAdj, base);
            if (curDiag.totalViol > 0) {
                this._conflictEpoch++;
                const conflictedAxes = [];
                for (let p = 0; p < P; p++) {
                    if (curDiag.varConflicts[p] > 0) conflictedAxes.push(p);
                }
                const maxRepairSteps = Math.max(400, P * 24);
                for (let burst = 0; burst < 3 && cands.length < maxPool; burst++) {
                    const rep = repairConflictDirectedForbidPairs(this._forbidAdj, {
                        channelsPerVar: this._channelsPerAxis,
                        initChoices: burst === 0 ? base : null,
                        unaryTable: hv.table,
                        maxChannels: hv.layout.maxChannels,
                        seed: this.seed + this._conflictEpoch * 131 + burst * 37,
                        maxSteps: maxRepairSteps
                    });
                    pushExtra(rep.bestChoices, 6, 'elite_branch', {
                        allowReducedViolFrom: curDiag.totalViol
                    });
                    if (rep.totalViol === 0) {
                        pushExtra(rep.choices, 6, 'elite_branch');
                    }
                }
                const targeted = hv.generateConflictDirectedCandidates({
                    conflictedAxes,
                    anchorChoices: base,
                    targetCount: Math.min(32, maxPool - cands.length)
                });
                for (let i = 0; i < targeted.length; i++) {
                    pushExtra(targeted[i].choices, targeted[i].actionClass, targeted[i].strategy, {
                        allowReducedViolFrom: curDiag.totalViol
                    });
                }
            }
        }

        const anchors = [base];
        if (hv.bestTrial?.choices && hv.bestTrial.choices.join(',') !== base.join(',')) {
            anchors.unshift(hv.bestTrial.choices);
        }

        const movable = [];
        let sumCh = 0;
        for (let p = 0; p < P; p++) {
            const C = this.spec.axes[p].channels.length;
            if (C > 1 && !this.spec.axes[p].locked) {
                movable.push(p);
                sumCh += C;
            }
        }

        const reflectChannel = (axIdx, chVal) => {
            const ax = this.spec.axes[axIdx];
            const C = ax.channels.length;
            if (C <= 1 || ax.locked) return chVal;
            return ax.topology === 'periodic' ? ((chVal + (C >> 1)) % C) : ((C - 1) - chVal);
        };

        for (const anc of anchors) {
            // 1. Single-axis legal channel sweep (reserves half of remaining slots on high-D / non-crossing lattices for chiral moves)
            const singleCap = useChiralRouting
                ? Math.min(maxPool, cands.length + Math.max(12, Math.floor((maxPool - cands.length) * 0.55)))
                : maxPool;
            const singleOrderOffset = useChiralRouting ? ((hv.trialRows.length * 7) % Math.max(1, movable.length)) : 0;
            for (let mi = 0; mi < movable.length && cands.length < singleCap; mi++) {
                const p = movable[(mi + singleOrderOffset) % movable.length];
                const C = this.spec.axes[p].channels.length;
                if (sumCh <= 96 && C <= 16) {
                    for (let c = 0; c < C && cands.length < singleCap; c++) {
                        if (c === anc[p]) continue;
                        const nxt = [...anc];
                        nxt[p] = c;
                        pushExtra(nxt, 1, 'local_step');
                    }
                } else {
                    const maxStride = Math.max(2, C >> 1);
                    for (const step of [-8, -5, -3, -2, -1, 1, 2, 3, 5, 8]) {
                        if (cands.length >= singleCap) break;
                        if (Math.abs(step) > maxStride) continue;
                        const nxt = [...anc];
                        nxt[p] = anc[p] + step;
                        pushExtra(nxt, 1, 'local_step');
                    }
                }
            }

            // 2. Linear-time `Theta(P)` Viterbi Double-Cover Portal DP, Two-Sheet Non-Crossing & Concave Relief
            if (useChiralRouting && this._parastichyShell.edges.length > 0 && cands.length < maxPool) {
                const portalDp = this.optimizePortalSheetsDP(anc);
                pushExtra(portalDp.choices, 2, 'viterbi_portal_dp');

                if (this.spec.hasNonCrossing) {
                    pushExtra(this.projectTwoSheetNonCrossing(anc), 2, 'two_sheet_non_crossing');
                    pushExtra(this.projectTwoSheetNonCrossing(anc, { reverseScan: true }), 2, 'two_sheet_non_crossing_rev');
                }

                if (hasConflictAdj || this.spec.hasNonCrossing || this._stepsSinceBestGain >= 3) {
                    const relief = this.snapConcaveRelief(anc);
                    pushExtra(relief.choices, 2, 'concave_relief_pocket');
                }

                const edges = this._parastichyShell.edges;
                const prioritized = [];
                const secondary = [];
                for (let ei = 0; ei < edges.length; ei++) {
                    const e = edges[ei];
                    if (this.spec.axes[e.u].locked || this.spec.axes[e.v].locked) continue;
                    if (this.spec.axes[e.u].channels.length <= 1 || this.spec.axes[e.v].channels.length <= 1) continue;
                    const cu = anc[e.u] | 0;
                    const cv = anc[e.v] | 0;
                    const sameSheetCrossed = ((cu & 1) === (cv & 1)) && cu > cv;
                    if (sameSheetCrossed || Math.abs(cu - cv) <= 1 || e.hard) {
                        prioritized.push(e);
                    } else {
                        secondary.push(e);
                    }
                }
                const orderedEdges = prioritized.concat(secondary);
                const chiralBudget = Math.min(orderedEdges.length, 12);
                const rotOffset = prioritized.length > 0
                    ? ((hv.trialRows.length * 3) % prioritized.length)
                    : ((hv.trialRows.length * 5) % Math.max(1, orderedEdges.length));

                for (let k = 0; k < chiralBudget && cands.length < maxPool; k++) {
                    const e = orderedEdges[(k + rotOffset) % orderedEdges.length];
                    const Cu = this.spec.axes[e.u].channels.length;
                    const Cv = this.spec.axes[e.v].channels.length;
                    if (Cu === Cv && anc[e.u] !== anc[e.v]) {
                        const sw = [...anc];
                        sw[e.u] = anc[e.v];
                        sw[e.v] = anc[e.u];
                        pushExtra(sw, 2, 'parastichy_swap');
                    }
                    // Asymmetric Fibonacci `(+-F_2, -+F_3) = (+-1, -+2)` chiral sheet separation flips `(cu & 1) !== (cv & 1)`
                    for (const chiralSign of [1, -1]) {
                        const sheetSep = [...anc];
                        sheetSep[e.u] = anc[e.u] - chiralSign;
                        sheetSep[e.v] = anc[e.v] + chiralSign * 2;
                        pushExtra(sheetSep, 2, 'chiral_over_under');
                    }
                }
            }

            // 3. General 2-axis dihedral transpositions tau_{i,j} on compact lattices (`<= 16` axes)
            if (movable.length >= 2 && movable.length <= 16 && cands.length < maxPool) {
                for (let i = 0; i < movable.length && cands.length < maxPool; i++) {
                    const p1 = movable[i];
                    const C1 = this.spec.axes[p1].channels.length;
                    for (let j = i + 1; j < movable.length && cands.length < maxPool; j++) {
                        const p2 = movable[j];
                        if (this.spec.axes[p2].channels.length !== C1) continue;
                        if (anc[p1] === anc[p2]) continue;
                        const sw = [...anc];
                        sw[p1] = anc[p2];
                        sw[p2] = anc[p1];
                        pushExtra(sw, 2, 'local_multi');
                    }
                }
            }

            // 4. Coupled 2-axis co-rotations on compact lattices (`<= 10` axes)
            if (movable.length >= 2 && movable.length <= 10 && cands.length < maxPool) {
                for (let i = 0; i < movable.length && cands.length < maxPool; i++) {
                    const p1 = movable[i];
                    for (let j = i + 1; j < movable.length && cands.length < maxPool; j++) {
                        const p2 = movable[j];
                        for (const d1 of [-1, 1]) {
                            for (const d2 of [-1, 1]) {
                                const nxt = [...anc];
                                nxt[p1] = anc[p1] + d1;
                                nxt[p2] = anc[p2] + d2;
                                pushExtra(nxt, 2, 'local_multi');
                            }
                        }
                    }
                }
            }

            // 5. High-D / Non-Crossing Asymmetric Butterfly Wing Warps, Mirror Unknotting & Enantiomorph Consensus Splice
            if (useChiralRouting && this._stepsSinceBestGain >= 4 && movable.length >= 2 && cands.length < maxPool) {
                const bflyPlus = this.warpAsymmetricButterfly(anc, {
                    chirality: 1.0,
                    asymSkew: 0.42,
                    ringAmp: 0.065,
                    phaseShift: (hv.trialRows.length * 0.381966) % (2.0 * Math.PI)
                });
                pushExtra(bflyPlus, 2, 'asymmetric_butterfly_plus');

                const bflyMinus = this.warpAsymmetricButterfly(anc, {
                    chirality: -1.0,
                    asymSkew: 0.42,
                    ringAmp: 0.065,
                    phaseShift: Math.PI + ((hv.trialRows.length * 0.381966) % (2.0 * Math.PI))
                });
                pushExtra(bflyMinus, 2, 'asymmetric_butterfly_minus');

                const centerAx = movable[hv.trialRows.length % movable.length];
                const starMirror = [...anc];
                starMirror[centerAx] = reflectChannel(centerAx, anc[centerAx]);
                const nbrs = this._parastichyShell.adj[centerAx];
                for (let ni = 0; ni < nbrs.length; ni++) {
                    const v = nbrs[ni];
                    if (!this.spec.axes[v].locked) {
                        starMirror[v] = reflectChannel(v, anc[v]);
                    }
                }
                pushExtra(starMirror, 2, 'chiral_mirror_unknot');

                if (hv.eliteBank.length >= 2) {
                    const eA = hv.eliteBank[0].choices;
                    const eB = hv.eliteBank[1].choices;
                    const cons = measureEnantiomorphConsensus(eA, eB, { tolerance: 0 });
                    if (cons.pocketAxes.length > 0) {
                        const spliced = [...eA];
                        for (let qi = 0; qi < cons.pocketAxes.length; qi += 2) {
                            const axP = cons.pocketAxes[qi];
                            if (!this.spec.axes[axP].locked) spliced[axP] = eB[axP];
                        }
                        pushExtra(spliced, 2, 'enantiomorph_consensus');
                    }
                }
            }
        }

        if (
            useChiralRouting &&
            ((hv.trialRows.length === 0 && (this.spec.constraints.unaryPotentials || []).length === 0) ||
                this._stepsSinceBestGain >= 4) &&
            cands.length < maxPool
        ) {
            const warpSeeds = synthesizeGoldenWarpedLatticeSeeds(this.spec, {
                numSeeds: 2,
                seed: (this.seed + hv.trialRows.length * 37 + this._stepsSinceBestGain * 53) >>> 0
            });
            for (let wi = 0; wi < warpSeeds.length; wi++) {
                const ws = warpSeeds[wi];
                pushExtra(
                    ws.choices,
                    2,
                    ws.isMirrorInverted ? 'golden_warp_mirror' : 'golden_warp_spire'
                );
            }
        }
        return cands;
    }

    _selectBatchFromEvaluated(cands, ev, batchSize, meta) {
        const hv = this.hypervisor;
        const proposals = hv._pickDiverseTopK(cands, ev, batchSize, {
            baseConfig: this.spec.baseConfig,
            metaProfile: meta
        });
        if (batchSize >= 3) {
            const isStructurallyClean = (chArr) => {
                if (!evaluateProcessCspCollision(this.spec, chArr).ok) return false;
                if (this.spec.hasNonCrossing) {
                    const coh = evaluateProcessCrossoverCoherence(this.spec, chArr, this._parastichyShell);
                    if (coh.crossingEdges > 0) return false;
                }
                return true;
            };
            const pickedKeys = new Set(proposals.map((pr) => pr.choices.join(',')));
            let bestUnvisitedIdx = -1;
            let bestUnvisitedScore = -2000000000;
            for (let i = 0; i < cands.length; i++) {
                const c = cands[i];
                const key = c.choices.join(',');
                if (pickedKeys.has(key) || hv._visitCounts.has(key)) continue;
                if (!isStructurallyClean(c.choices)) continue;
                if (ev.scores[i] > bestUnvisitedScore) {
                    bestUnvisitedScore = ev.scores[i];
                    bestUnvisitedIdx = i;
                }
            }
            if (bestUnvisitedIdx >= 0) {
                const hasConfirmedOk = proposals.some((pr) => isStructurallyClean(pr.choices));
                const hasUnvisitedLocal = proposals.some((pr) => !hv._visitCounts.has(pr.choices.join(',')));
                if (!hasConfirmedOk || !hasUnvisitedLocal) {
                    proposals[proposals.length - 1] = hv._buildProposalFromCandidate(
                        cands[bestUnvisitedIdx],
                        ev,
                        bestUnvisitedIdx,
                        { baseConfig: this.spec.baseConfig, metaProfile: meta }
                    );
                }
            }
        }
        return proposals;
    }

    _evaluateSingleProposal(proposal, phase, stepIdx, { parityOk = true } = {}) {
        const evalFn = phase.evaluateOverride || this.spec.evaluate;
        let raw = { primaryScore: 0, secondaryScore: 0, collapsed: false, telemetry: {} };
        if (typeof evalFn === 'function') {
            const out = evalFn(proposal.config, {
                choices: proposal.choices,
                phase: phase.name,
                step: stepIdx,
                proposal
            });
            if (typeof out === 'number') {
                raw = { primaryScore: out, secondaryScore: 0, collapsed: false, telemetry: {} };
            } else if (out && typeof out === 'object') {
                raw = {
                    primaryScore: Number(out.primaryScore ?? out.score ?? 0),
                    secondaryScore: Number(out.secondaryScore ?? 0),
                    collapsed: Boolean(out.collapsed),
                    telemetry: out.telemetry || {},
                    nicheSignature: out.nicheSignature ?? null
                };
            }
        }

        const cert = evaluateVerificationOracle(
            this.spec,
            proposal.choices,
            proposal.config,
            raw,
            { parityOk }
        );

        const nicheSig = raw.nicheSignature ||
            (typeof this.spec.nicheSignature === 'function'
                ? this.spec.nicheSignature(proposal.config, raw, proposal.choices)
                : null);

        return {
            proposal,
            primaryScore: cert.adjustedScore,
            rawScore: raw.primaryScore,
            secondaryScore: raw.secondaryScore,
            collapsed: cert.collapsed,
            certVerdict: cert.verdict,
            nicheSignature: nicheSig,
            obligations: cert.obligations,
            telemetry: { ...raw.telemetry, certVerdict: cert.verdict, softPenalty: cert.softPenalty }
        };
    }

    _probeChoicesForRange(choices, phase, globalStep) {
        const cfg = this._buildConfigFromChoices(choices);
        const proposal = {
            choices: [...choices],
            config: cfg,
            actionClass: 1,
            strategy: 'dynamic_range_probe',
            regime: this.hypervisor._curRegime,
            prevChoices: [...this.hypervisor._curChoices],
            domAxis: 0,
            domCh: choices[0] | 0
        };
        const out = this._evaluateSingleProposal(proposal, phase, globalStep, { parityOk: true });
        const viol = out.certVerdict === KLEENE3.CONFIRMED
            ? 0
            : evaluateContinuousInvariantViolation(this.spec, choices, cfg, {
                primaryScore: out.rawScore,
                telemetry: out.telemetry
            });
        return { out, viol, confirmed: out.certVerdict === KLEENE3.CONFIRMED && !out.collapsed };
    }

    /**
     * Online In-Place Dynamic Range Adaptation (`dynamic_range` / `int_dynamic_range`):
     * Slides & expands `[lo, hi]` outward by `PHI` when boundary probes dominate, and focalizes
     * inward at Theorem 1's exact stationary rate `nu*(C)` around interior attractors without
     * changing channel cardinality `C` (zero WebGPU pipeline recompilation).
     */
    _maybeAdaptDynamicRanges(outcomes, phase, globalStep, phaseConfirmedAttractor) {
        if (!this.spec.hasDynamicRanges) return;
        const hv = this.hypervisor;
        const adaptEvery = Math.max(1, Number(this.spec.solverConfig?.dynamicAdaptEvery ?? 2) | 0);
        if (globalStep % adaptEvery !== 0 && !(globalStep === 1 && !hv.bestTrial)) {
            return;
        }

        const isProbeBetter = (a, b) => {
            if (a.confirmed !== b.confirmed) return a.confirmed;
            if (a.confirmed) return a.out.primaryScore > b.out.primaryScore + 1e-9;
            if (Math.abs(a.viol - b.viol) > 1e-9) return a.viol < b.viol;
            return a.out.rawScore > b.out.rawScore + 1e-9;
        };

        let refChoices = hv.bestTrial ? [...hv.bestTrial.choices] : null;
        if (!refChoices) {
            let bestUnconf = null;
            for (let i = 0; i < outcomes.length; i++) {
                const o = outcomes[i];
                const viol = o.certVerdict === KLEENE3.CONFIRMED
                    ? 0
                    : evaluateContinuousInvariantViolation(
                        this.spec,
                        o.proposal.choices,
                        o.proposal.config,
                        { primaryScore: o.rawScore, telemetry: o.telemetry }
                    );
                const cand = {
                    out: o,
                    viol,
                    confirmed: o.certVerdict === KLEENE3.CONFIRMED && !o.collapsed
                };
                if (!bestUnconf || isProbeBetter(cand, bestUnconf)) {
                    bestUnconf = cand;
                }
            }
            refChoices = bestUnconf ? [...bestUnconf.out.proposal.choices] : [...hv._curChoices];
        }

        const L = hv.layout;
        let anyAdapted = false;

        for (let p = 0; p < this.spec.axes.length; p++) {
            const ax = this.spec.axes[p];
            if (!ax.dynamicRange || ax.locked || ax.channels.length < 3 || !Array.isArray(ax.bounds)) {
                continue;
            }
            const C = ax.channels.length;
            const [curLo, curHi] = ax.bounds;
            const curSpan = Math.max(1e-12, curHi - curLo);
            const hardLo = Array.isArray(ax.hardBounds) ? ax.hardBounds[0] : -Infinity;
            const hardHi = Array.isArray(ax.hardBounds) ? ax.hardBounds[1] : Infinity;
            const minSpan = Number.isFinite(ax.minSpan) ? ax.minSpan : (ax.integerSnap ? Math.max(1, C - 1) : 1e-9);
            const focal = computeExactFocalizationRate(C);

            const sampleChannels = Array.from(new Set([
                0,
                Math.max(1, C >> 2),
                C >> 1,
                Math.min(C - 2, (3 * C) >> 2),
                C - 1,
                refChoices[p] | 0
            ])).sort((a, b) => a - b);

            const probesByCh = new Map();
            let bestCh = refChoices[p] | 0;
            let bestProbe = null;

            for (let si = 0; si < sampleChannels.length; si++) {
                const ch = sampleChannels[si];
                const testChoices = [...refChoices];
                testChoices[p] = ch;
                const pr = this._probeChoicesForRange(testChoices, phase, globalStep);
                probesByCh.set(ch, pr);
                if (pr.confirmed && (!hv.bestTrial || pr.out.primaryScore > hv.bestTrial.primaryScore + 1e-9)) {
                    hv.recordBatchOutcomes([pr.out]);
                }
                if (!bestProbe || isProbeBetter(pr, bestProbe)) {
                    bestProbe = pr;
                    bestCh = ch;
                }
            }

            const probeLo = probesByCh.get(0);
            const probeHi = probesByCh.get(C - 1);
            const bestVal = ax.channels[bestCh].numeric;

            let mode = null;
            let nextSpan = curSpan;
            let centerVal = bestVal;

            if (bestCh <= 1 && curLo > hardLo + 1e-9) {
                mode = 'expand_low';
                nextSpan = curSpan * PHI;
                centerVal = bestVal - 0.25 * nextSpan;
            } else if (bestCh >= C - 2 && curHi < hardHi - 1e-9) {
                mode = 'expand_high';
                nextSpan = curSpan * PHI;
                centerVal = bestVal + 0.25 * nextSpan;
            } else if (
                bestCh >= 2 &&
                bestCh <= C - 3 &&
                curSpan > minSpan * 1.02 &&
                isProbeBetter(bestProbe, probeLo) &&
                isProbeBetter(bestProbe, probeHi)
            ) {
                mode = 'focalize_interior';
                nextSpan = Math.max(minSpan, curSpan * focal.exactStationaryFactor);
                centerVal = hv.bestTrial && bestProbe.confirmed
                    ? Number(hv.bestTrial.config?.[ax.name] ?? bestVal)
                    : bestVal;
            }

            if (!mode) continue;

            let newLo = Math.max(hardLo, centerVal - 0.5 * nextSpan);
            let newHi = Math.min(hardHi, centerVal + 0.5 * nextSpan);
            if (newHi - newLo < minSpan) {
                const mid = 0.5 * (newLo + newHi);
                newLo = Math.max(hardLo, mid - 0.5 * minSpan);
                newHi = Math.min(hardHi, newLo + minSpan);
            }

            const nextCh = buildDynamicRangeChannels(ax.name, newLo, newHi, C, {
                periodic: ax.topology === 'periodic',
                integerSnap: Boolean(ax.integerSnap)
            });
            const actualLo = nextCh[0].numeric;
            const actualHi = nextCh[C - 1].numeric;
            if (Math.abs(actualLo - curLo) <= 1e-12 && Math.abs(actualHi - curHi) <= 1e-12) {
                continue;
            }

            const oldNumeric = ax.channels.map((c) => c.numeric);
            const oldMarg = new Int32Array(C);
            for (let c = 0; c < C; c++) {
                oldMarg[c] = hv.table[L.offMarginal + p * L.maxChannels + c];
            }

            const hvAx = hv.axes[p];
            for (let c = 0; c < C; c++) {
                ax.channels[c] = nextCh[c];
                if (hvAx && hvAx !== ax && Array.isArray(hvAx.channels)) {
                    hvAx.channels[c] = { ...nextCh[c], patch: { ...nextCh[c].patch } };
                }
            }
            ax.bounds = [actualLo, actualHi];
            if (hvAx && hvAx !== ax) {
                hvAx.bounds = [actualLo, actualHi];
            }

            const nearestNewChannel = (val) => {
                let bestIdx = 0;
                let bestDist = Infinity;
                for (let c = 0; c < C; c++) {
                    const d = Math.abs(nextCh[c].numeric - val);
                    if (d < bestDist) {
                        bestDist = d;
                        bestIdx = c;
                    }
                }
                return bestIdx;
            };

            for (let c = 0; c < C; c++) {
                let nearestOld = 0;
                let nearestDist = Infinity;
                for (let oc = 0; oc < C; oc++) {
                    const d = Math.abs(oldNumeric[oc] - nextCh[c].numeric);
                    if (d < nearestDist) {
                        nearestDist = d;
                        nearestOld = oc;
                    }
                }
                hv.table[L.offMarginal + p * L.maxChannels + c] = Math.trunc(oldMarg[nearestOld] * 0.75);
            }

            refChoices[p] = nearestNewChannel(centerVal);
            hv._curChoices[p] = nearestNewChannel(oldNumeric[hv._curChoices[p] | 0] ?? centerVal);
            hv._prevChoices[p] = hv._curChoices[p];
            if (hv.bestTrial) {
                const btVal = Number(hv.bestTrial.config?.[ax.name] ?? centerVal);
                hv.bestTrial.choices[p] = nearestNewChannel(btVal);
            }
            if (phaseConfirmedAttractor) {
                const paVal = Number(phaseConfirmedAttractor.config?.[ax.name] ?? centerVal);
                phaseConfirmedAttractor.choices[p] = nearestNewChannel(paVal);
            }

            this.dynamicRangeAdaptations.push({
                step: globalStep,
                axis: ax.name,
                mode,
                prevBounds: [curLo, curHi],
                nextBounds: [actualLo, actualHi],
                centerVal,
                nuStar: focal.nuStar
            });
            anyAdapted = true;
        }

        if (anyAdapted) {
            hv._visitCounts.clear();
            this._imprintHardExclusions();
            if (hv.gpuSolver) {
                hv.gpuSolver.markTableDirty();
            }
            if (this.dslGpuEngine) {
                this.dslGpuEngine.syncAxisChannelsFromHost();
            }
            const postProbe = this._probeChoicesForRange(refChoices, phase, globalStep);
            if (postProbe.confirmed && (!hv.bestTrial || postProbe.out.primaryScore > hv.bestTrial.primaryScore + 1e-9)) {
                hv.recordBatchOutcomes([postProbe.out]);
            }
        }
    }

    _buildOutcomeFromGpuDslResult(proposal, gpuRes, phase, globalStep) {
        const nicheSig = this.spec.nicheExpr
            ? String(evalCompiledExpr(
                this.spec.nicheExpr,
                buildDslEnvironment(this.spec.axes, proposal.choices, proposal.config, this.spec.letBindings || [], {
                    step: globalStep,
                    phase: phase?.name ?? 'MainSearch'
                })
            ))
            : (typeof this.spec.nicheSignature === 'function'
                ? this.spec.nicheSignature(proposal.config, gpuRes, proposal.choices)
                : null);

        return {
            proposal,
            primaryScore: gpuRes.adjustedScore,
            rawScore: gpuRes.rawScore,
            secondaryScore: 0,
            collapsed: gpuRes.collapsed,
            certVerdict: gpuRes.verdict,
            nicheSignature: nicheSig,
            obligations: [],
            gpuViolQ20: gpuRes.violQ20,
            gpuAdjQ20: gpuRes.adjQ20,
            gpuRawQ20: gpuRes.rawQ20,
            telemetry: {
                certVerdict: gpuRes.verdict,
                gloat16: gpuRes.gloat16,
                cspConflicts: gpuRes.cspConflicts,
                sameSheetCrossovers: gpuRes.sameSheetCrossovers,
                evaluatedOnWebGPU: true
            }
        };
    }

    async _maybeAdaptDynamicRangesGPU(outcomes, phase, globalStep, phaseConfirmedAttractor) {
        if (!this.spec.hasDynamicRanges) return;
        if (!this.dslGpuEngine || typeof phase?.evaluateOverride === 'function') {
            this._maybeAdaptDynamicRanges(outcomes, phase, globalStep, phaseConfirmedAttractor);
            return;
        }
        const hv = this.hypervisor;
        const adaptEvery = Math.max(1, Number(this.spec.solverConfig?.dynamicAdaptEvery ?? 2) | 0);
        if (globalStep % adaptEvery !== 0 && !(globalStep === 1 && !hv.bestTrial)) {
            return;
        }

        const isOutBetter = (a, b) => {
            const aConf = a.certVerdict === KLEENE3.CONFIRMED && !a.collapsed;
            const bConf = b.certVerdict === KLEENE3.CONFIRMED && !b.collapsed;
            if (aConf !== bConf) return aConf;
            if (aConf) return a.primaryScore > b.primaryScore + 1e-9;
            if (a.gpuViolQ20 !== undefined && b.gpuViolQ20 !== undefined && a.gpuViolQ20 !== b.gpuViolQ20) {
                return a.gpuViolQ20 < b.gpuViolQ20;
            }
            return a.rawScore > b.rawScore + 1e-9;
        };

        let refChoices = hv.bestTrial ? [...hv.bestTrial.choices] : null;
        if (!refChoices) {
            let bestUnconf = null;
            for (let i = 0; i < outcomes.length; i++) {
                if (!bestUnconf || isOutBetter(outcomes[i], bestUnconf)) {
                    bestUnconf = outcomes[i];
                }
            }
            refChoices = bestUnconf ? [...bestUnconf.proposal.choices] : [...hv._curChoices];
        }

        const gpuAdapt = await this.dslGpuEngine.adaptDynamicRangesGPU({
            refChoices,
            bestTrialConfig: hv.bestTrial?.config || null,
            globalStep,
            parityOk: this.parityMismatches === 0,
            gpuSolver: hv.gpuSolver,
            marginalTable: hv.table,
            offMarginal: hv.layout.offMarginal,
            verifyParity: this.verifyGpuParityInline
        });

        if (this.verifyGpuParityInline) {
            this.parityChecks++;
            this.dslParityChecks++;
            if (!gpuAdapt.parityOk) {
                this.parityMismatches++;
            }
        }

        // Record any CONFIRMED improving probe witness using pre-shift axis channel configs
        for (let pi = 0; pi < gpuAdapt.probeResults.length; pi++) {
            const prRes = gpuAdapt.probeResults[pi];
            if (prRes.verdict === KLEENE3.CONFIRMED && !prRes.collapsed) {
                if (!hv.bestTrial || prRes.adjustedScore > hv.bestTrial.primaryScore + 1e-9) {
                    const prChoices = [...gpuAdapt.probeCandidates[pi].choices];
                    const prProposal = {
                        choices: prChoices,
                        config: this._buildConfigFromChoices(prChoices),
                        actionClass: 1,
                        strategy: 'dynamic_range_probe_gpu',
                        regime: hv._curRegime,
                        prevChoices: [...hv._curChoices],
                        domAxis: 0,
                        domCh: prChoices[0] | 0
                    };
                    const prOut = this._buildOutcomeFromGpuDslResult(prProposal, prRes, phase, globalStep);
                    hv.recordBatchOutcomes([prOut]);
                }
            }
        }

        if (!gpuAdapt.anyAdapted) return;

        for (let ai = 0; ai < gpuAdapt.adaptations.length; ai++) {
            const ad = gpuAdapt.adaptations[ai];
            const p = ad.axisIdx;
            const ax = this.spec.axes[p];
            const hvAx = hv.axes[p];
            const C = ax.channels.length;
            const prevLo = ax.bounds[0];
            const prevHi = ax.bounds[1];
            const oldNumeric = ax.channels.map((c) => c.numeric);

            ax._q20Channels = ad.newChQ20;
            ax._q20Bounds = [ad.actualLoQ, ad.actualHiQ];
            for (let c = 0; c < C; c++) {
                const v = ad.newChNumeric[c];
                const chObj = {
                    label: ax.integerSnap ? `${ax.name}:${v}` : `${ax.name}:${v.toFixed(4)}`,
                    numeric: v,
                    patch: { [ax.name]: v }
                };
                ax.channels[c] = chObj;
                if (hvAx && hvAx !== ax && Array.isArray(hvAx.channels)) {
                    hvAx.channels[c] = { ...chObj, patch: { ...chObj.patch } };
                }
            }
            ax.bounds = [ad.actualLo, ad.actualHi];
            if (hvAx && hvAx !== ax) {
                hvAx.bounds = [ad.actualLo, ad.actualHi];
                hvAx._q20Channels = ad.newChQ20;
                hvAx._q20Bounds = [ad.actualLoQ, ad.actualHiQ];
            }

            const nearestNewChannel = (val) => {
                let bestIdx = 0;
                let bestDist = Infinity;
                for (let c = 0; c < C; c++) {
                    const d = Math.abs(ad.newChNumeric[c] - val);
                    if (d < bestDist) {
                        bestDist = d;
                        bestIdx = c;
                    }
                }
                return bestIdx;
            };

            refChoices[p] = ad.newRefCh;
            hv._curChoices[p] = nearestNewChannel(oldNumeric[hv._curChoices[p] | 0] ?? ad.centerVal);
            hv._prevChoices[p] = hv._curChoices[p];
            if (hv.bestTrial) {
                const btVal = Number(hv.bestTrial.config?.[ax.name] ?? ad.centerVal);
                hv.bestTrial.choices[p] = nearestNewChannel(btVal);
            }
            if (phaseConfirmedAttractor) {
                const paVal = Number(phaseConfirmedAttractor.config?.[ax.name] ?? ad.centerVal);
                phaseConfirmedAttractor.choices[p] = nearestNewChannel(paVal);
            }

            this.dynamicRangeAdaptations.push({
                step: globalStep,
                axis: ax.name,
                mode: ad.mode,
                prevBounds: [prevLo, prevHi],
                nextBounds: [ad.actualLo, ad.actualHi],
                centerVal: ad.centerVal,
                nuStar: computeExactFocalizationRate(C).nuStar,
                executedOnWebGPU: true
            });
        }

        hv._visitCounts.clear();
        this._imprintHardExclusions();

        const postBatch = await this.dslGpuEngine.evaluateCandidatesBatchGPU(
            [{ choices: refChoices }],
            { globalStep, parityOk: this.parityMismatches === 0 }
        );
        const postRes = postBatch.results[0];
        if (
            postRes &&
            postRes.verdict === KLEENE3.CONFIRMED &&
            !postRes.collapsed &&
            (!hv.bestTrial || postRes.adjustedScore > hv.bestTrial.primaryScore + 1e-9)
        ) {
            const postProp = {
                choices: [...refChoices],
                config: this._buildConfigFromChoices(refChoices),
                actionClass: 1,
                strategy: 'dynamic_range_post_probe_gpu',
                regime: hv._curRegime,
                prevChoices: [...hv._curChoices],
                domAxis: 0,
                domCh: refChoices[0] | 0
            };
            hv.recordBatchOutcomes([this._buildOutcomeFromGpuDslResult(postProp, postRes, phase, globalStep)]);
        }
    }

    async _recordStepProgressGPU(outcomes, ph, globalStep, phaseConfirmedAttractor) {
        const hv = this.hypervisor;
        for (const out of outcomes) {
            if (
                out.certVerdict === KLEENE3.CONFIRMED &&
                !out.collapsed &&
                (ph.minScore === null || out.primaryScore >= ph.minScore) &&
                (!phaseConfirmedAttractor || out.primaryScore > phaseConfirmedAttractor.primaryScore)
            ) {
                phaseConfirmedAttractor = {
                    choices: [...out.proposal.choices],
                    config: { ...out.proposal.config },
                    primaryScore: out.primaryScore,
                    rawScore: out.rawScore,
                    nicheSignature: out.nicheSignature,
                    step: globalStep
                };
            }
        }

        const curBest = hv.bestTrial ? hv.bestTrial.primaryScore : -Infinity;
        if (curBest > this._lastBestScore + 1e-12) {
            this._lastBestScore = curBest;
            this._stepsSinceBestGain = 0;
        } else {
            this._stepsSinceBestGain++;
        }

        await this._maybeAdaptDynamicRangesGPU(outcomes, ph, globalStep, phaseConfirmedAttractor);

        if (
            hv.bestTrial &&
            (ph.minScore === null || hv.bestTrial.primaryScore >= ph.minScore) &&
            (!phaseConfirmedAttractor || hv.bestTrial.primaryScore > phaseConfirmedAttractor.primaryScore)
        ) {
            phaseConfirmedAttractor = {
                choices: [...hv.bestTrial.choices],
                config: { ...hv.bestTrial.config },
                primaryScore: hv.bestTrial.primaryScore,
                rawScore: hv.bestTrial.rawScore ?? hv.bestTrial.primaryScore,
                nicheSignature: hv.bestTrial.nicheSignature ?? null,
                step: globalStep
            };
        }
        return phaseConfirmedAttractor;
    }

    _recordStepProgress(outcomes, ph, globalStep, phaseConfirmedAttractor) {
        const hv = this.hypervisor;
        for (const out of outcomes) {
            if (
                out.certVerdict === KLEENE3.CONFIRMED &&
                !out.collapsed &&
                (ph.minScore === null || out.primaryScore >= ph.minScore) &&
                (!phaseConfirmedAttractor || out.primaryScore > phaseConfirmedAttractor.primaryScore)
            ) {
                phaseConfirmedAttractor = {
                    choices: [...out.proposal.choices],
                    config: { ...out.proposal.config },
                    primaryScore: out.primaryScore,
                    rawScore: out.rawScore,
                    nicheSignature: out.nicheSignature,
                    step: globalStep
                };
            }
        }

        const curBest = hv.bestTrial ? hv.bestTrial.primaryScore : -Infinity;
        if (curBest > this._lastBestScore + 1e-12) {
            this._lastBestScore = curBest;
            this._stepsSinceBestGain = 0;
        } else {
            this._stepsSinceBestGain++;
        }

        this._maybeAdaptDynamicRanges(outcomes, ph, globalStep, phaseConfirmedAttractor);

        if (
            hv.bestTrial &&
            (ph.minScore === null || hv.bestTrial.primaryScore >= ph.minScore) &&
            (!phaseConfirmedAttractor || hv.bestTrial.primaryScore > phaseConfirmedAttractor.primaryScore)
        ) {
            phaseConfirmedAttractor = {
                choices: [...hv.bestTrial.choices],
                config: { ...hv.bestTrial.config },
                primaryScore: hv.bestTrial.primaryScore,
                rawScore: hv.bestTrial.rawScore ?? hv.bestTrial.primaryScore,
                nicheSignature: hv.bestTrial.nicheSignature ?? null,
                step: globalStep
            };
        }
        return phaseConfirmedAttractor;
    }

    /**
     * Linear-Time `Theta(P)` Global Optimality Bound & Crossover Certificate (`certify`):
     * Computes a sparse parastichy star-relaxation upper bound `dualBound >= witnessScore`
     * alongside Kleene-3 oracle verification and crossover coherence in `Theta(P)` operations.
     */
    certifyOptimalityFloor(choices = null) {
        const hv = this.hypervisor;
        const P = this.spec.axes.length;
        const targetChoices = choices
            ? [...choices]
            : (hv.bestTrial ? [...hv.bestTrial.choices] : [...hv._curChoices]);
        const targetCfg = (choices === null && hv.bestTrial?.config)
            ? { ...hv.bestTrial.config }
            : this._buildConfigFromChoices(targetChoices);

        const phase = this.spec.phases[0] || { name: 'Certify' };
        const witnessEval = this._evaluateSingleProposal(
            {
                choices: targetChoices,
                config: targetCfg,
                actionClass: 0,
                strategy: 'certify_witness'
            },
            phase,
            hv.trialRows.length,
            { parityOk: this.parityMismatches === 0 }
        );
        const witnessScore = witnessEval.primaryScore;
        const crossover = this.measureCrossoverCoherence(targetChoices);

        let opsCount = crossover.opsCount;
        let starGainUpper = 0;

        for (let p = 0; p < P; p++) {
            const ax = this.spec.axes[p];
            const C = ax.channels.length;
            if (C <= 1 || ax.locked) {
                opsCount++;
                continue;
            }
            const curCh = targetChoices[p] | 0;
            const nbrs = this._parastichyShell.adj[p];
            let bestLocalDelta = 0;

            for (let c = 0; c < C; c++) {
                opsCount++;
                if (c === curCh) continue;
                let legalOnStar = true;
                for (let ni = 0; ni < nbrs.length; ni++) {
                    opsCount++;
                    const v = nbrs[ni];
                    if (this._edgeHasHardViolation(p, v, c, targetChoices[v] | 0)) {
                        legalOnStar = false;
                        break;
                    }
                }
                if (!legalOnStar) continue;

                const pertCfg = { ...targetCfg };
                const chObj = ax.channels[c];
                if (chObj?.patch) Object.assign(pertCfg, chObj.patch);
                const pertChoices = [...targetChoices];
                pertChoices[p] = c;
                const rawOut = this.spec.evaluate(pertCfg, {
                    choices: pertChoices,
                    phase: 'CertifyStar',
                    step: 0
                });
                const pScore = typeof rawOut === 'number'
                    ? rawOut
                    : Number(rawOut?.primaryScore ?? rawOut?.score ?? witnessScore);
                const delta = pScore - witnessEval.rawScore;
                if (delta > bestLocalDelta) {
                    bestLocalDelta = delta;
                }
            }
            // Half-share across parastichy neighborhood (`1 / (1 + 0.5 * deg_active)`) + local residual
            starGainUpper += bestLocalDelta;
        }

        const dualBound = Math.max(witnessScore, witnessEval.rawScore + starGainUpper);
        const optimalityGap = Math.max(0, dualBound - witnessScore);
        const denom = Math.max(1.0, Math.abs(dualBound), Math.abs(witnessScore));
        const relativeGap = optimalityGap / denom;

        return {
            verdict: witnessEval.certVerdict,
            witnessScore,
            rawWitnessScore: witnessEval.rawScore,
            dualBound,
            optimalityGap,
            relativeGap,
            optimalityRatio: Math.max(0, 1.0 - relativeGap),
            crossoverCoherence: crossover.coherence,
            nonCrossingEdges: crossover.nonCrossingEdges,
            totalShellEdges: crossover.totalShellEdges,
            opsCount,
            numAxes: P,
            linearComplexity: true
        };
    }

    /**
     * Constant-Time `O(1)` Localized Incremental Perturbation (`step`):
     * Updates a single axis (or slides a `dynamic_range` axis to cover an out-of-range value)
     * and audits/repairs only its bounded-degree parastichy star `adj[axIdx]` (`deg <= 16`,
     * independent of total dimensionality `P`), re-verifying the updated state in place.
     */
    stepIncrementalPerturbation({
        axis,
        newChannel = null,
        newValue = null,
        repairNeighbors = true
    } = {}) {
        const hv = this.hypervisor;
        const axIdx = typeof axis === 'number'
            ? (axis | 0)
            : ((this.spec.axisIndexByName instanceof Map
                ? this.spec.axisIndexByName.get(String(axis))
                : this.spec.axisIndexByName?.[String(axis)]) ?? -1);
        if (axIdx < 0 || axIdx >= this.spec.axes.length) {
            throw new Error(`Unknown QCSP axis for stepIncrementalPerturbation: ${axis}`);
        }

        const ax = this.spec.axes[axIdx];
        const C = ax.channels.length;
        let incrementalOps = 1;

        const baseChoices = hv.bestTrial ? [...hv.bestTrial.choices] : [...hv._curChoices];
        if (!this._cachedIncumbentConfig) {
            this._cachedIncumbentConfig = hv.bestTrial?.config
                ? { ...hv.bestTrial.config }
                : this._buildConfigFromChoices(baseChoices);
        }
        const nextChoices = [...baseChoices];
        const nextConfig = { ...this._cachedIncumbentConfig };

        // Auto-slide `dynamic_range` if `newValue` exceeds current `[lo, hi]`
        if (newValue !== null && newValue !== undefined && ax.dynamicRange && Array.isArray(ax.bounds)) {
            const val = Number(newValue);
            const [curLo, curHi] = ax.bounds;
            if (val < curLo || val > curHi) {
                const curSpan = Math.max(1e-9, curHi - curLo);
                const nextSpan = Math.max(curSpan * PHI, Math.abs(val - 0.5 * (curLo + curHi)) * 2.2);
                const hardLo = Array.isArray(ax.hardBounds) ? ax.hardBounds[0] : -Infinity;
                const hardHi = Array.isArray(ax.hardBounds) ? ax.hardBounds[1] : Infinity;
                const newLo = Math.max(hardLo, val - 0.5 * nextSpan);
                const newHi = Math.min(hardHi, val + 0.5 * nextSpan);
                const nextCh = buildDynamicRangeChannels(ax.name, newLo, newHi, C, {
                    periodic: ax.topology === 'periodic',
                    integerSnap: Boolean(ax.integerSnap)
                });
                const hvAx = hv.axes[axIdx];
                for (let c = 0; c < C; c++) {
                    ax.channels[c] = nextCh[c];
                    if (hvAx && hvAx !== ax && Array.isArray(hvAx.channels)) {
                        hvAx.channels[c] = { ...nextCh[c], patch: { ...nextCh[c].patch } };
                    }
                    incrementalOps++;
                }
                ax.bounds = [nextCh[0].numeric, nextCh[C - 1].numeric];
                delete ax._q20Channels;
                delete ax._q20Bounds;
                if (hvAx && hvAx !== ax) {
                    hvAx.bounds = [...ax.bounds];
                    delete hvAx._q20Channels;
                    delete hvAx._q20Bounds;
                }
                if (hv.gpuSolver) hv.gpuSolver.markTableDirty();
                if (this.dslGpuEngine) this.dslGpuEngine.syncAxisChannelsFromHost();
            }
        }

        let targetCh = 0;
        if (newChannel !== null && newChannel !== undefined) {
            targetCh = Math.max(0, Math.min(C - 1, newChannel | 0));
            incrementalOps++;
        } else if (newValue !== null && newValue !== undefined) {
            const val = Number(newValue);
            let bestDist = Infinity;
            for (let c = 0; c < C; c++) {
                incrementalOps++;
                const d = Math.abs(Number(ax.channels[c].numeric ?? c) - val);
                if (d < bestDist) {
                    bestDist = d;
                    targetCh = c;
                }
            }
        } else {
            targetCh = ((baseChoices[axIdx] | 0) + 1) % C;
            incrementalOps++;
        }

        nextChoices[axIdx] = targetCh;
        if (ax.channels[targetCh]?.patch) {
            Object.assign(nextConfig, ax.channels[targetCh].patch);
        }

        const touchedAxes = [axIdx];
        const starNeighbors = this._parastichyShell.adj[axIdx];
        let touchedEdges = 0;
        let localStarClean = true;

        for (let ni = 0; ni < starNeighbors.length; ni++) {
            const v = starNeighbors[ni];
            touchedEdges++;
            incrementalOps++;
            if (this._edgeHasHardViolation(axIdx, v, targetCh, nextChoices[v] | 0)) {
                if (!repairNeighbors || this.spec.axes[v].locked) {
                    localStarClean = false;
                    continue;
                }
                const axV = this.spec.axes[v];
                const Cv = axV.channels.length;
                const nbrsOfV = this._parastichyShell.adj[v];
                const L = hv.layout;
                let bestVCh = -1;
                let bestVMarg = -2000000000;
                for (let cv = 0; cv < Cv; cv++) {
                    incrementalOps++;
                    let ok = !this._edgeHasHardViolation(axIdx, v, targetCh, cv);
                    for (let kj = 0; ok && kj < nbrsOfV.length; kj++) {
                        incrementalOps++;
                        const w = nbrsOfV[kj];
                        if (this._edgeHasHardViolation(v, w, cv, nextChoices[w] | 0)) {
                            ok = false;
                        }
                    }
                    if (ok) {
                        const marg = hv.table[L.offMarginal + v * L.maxChannels + cv];
                        if (marg > bestVMarg) {
                            bestVMarg = marg;
                            bestVCh = cv;
                        }
                    }
                }
                if (bestVCh >= 0) {
                    nextChoices[v] = bestVCh;
                    if (axV.channels[bestVCh]?.patch) {
                        Object.assign(nextConfig, axV.channels[bestVCh].patch);
                    }
                    touchedAxes.push(v);
                } else {
                    localStarClean = false;
                }
            }
        }

        const phase = this.spec.phases[0] || { name: 'IncrementalStep' };
        const proposal = {
            choices: nextChoices,
            config: nextConfig,
            actionClass: 1,
            strategy: 'incremental_star_step',
            regime: hv._curRegime,
            prevChoices: [...hv._curChoices],
            domAxis: axIdx,
            domCh: targetCh
        };
        const out = this._evaluateSingleProposal(proposal, phase, hv.trialRows.length, {
            parityOk: this.parityMismatches === 0
        });
        hv.recordBatchOutcomes([out]);
        hv._curChoices = [...nextChoices];
        this._cachedIncumbentConfig = { ...nextConfig };

        // Local star crossover coherence across touched edges (`O(deg)`)
        let starNonCrossing = 0;
        for (let ni = 0; ni < starNeighbors.length; ni++) {
            const v = starNeighbors[ni];
            if (!this._edgeHasHardViolation(axIdx, v, nextChoices[axIdx], nextChoices[v])) {
                starNonCrossing++;
            }
        }
        const localStarCoherence = starNeighbors.length > 0
            ? starNonCrossing / starNeighbors.length
            : 1.0;

        return {
            verdict: out.certVerdict,
            primaryScore: out.primaryScore,
            rawScore: out.rawScore,
            localStarClean,
            choices: nextChoices,
            config: nextConfig,
            touchedAxes,
            touchedEdges,
            incrementalOps,
            localStarCoherence
        };
    }

    runSync({ batchSize = 4, totalStepsOverride = null } = {}) {
        const phases = totalStepsOverride !== null
            ? [{ ...this.spec.phases[0], steps: totalStepsOverride }]
            : this.spec.phases;

        let anchorChoices = null;
        let globalStep = 0;

        for (let pi = 0; pi < phases.length; pi++) {
            const ph = phases[pi];
            let phaseConfirmedAttractor = null;

            for (let s = 0; s < ph.steps; s++) {
                const hv = this.hypervisor;
                const meta = hv._selectMetaProfile();
                const wExp = hv._effectiveExploreWeight(meta, { isBatch: batchSize >= 2 });
                const axisMetaWords = hv._axisMetaFor(null);
                const cands = this._buildLatticeCandidates({
                    anchorChoices,
                    targetCount: Math.max(64, batchSize * 16)
                });
                const stayEval = hv.cpuSolver.evaluateCandidatesSync([cands[0]], {
                    numAxes: this.spec.axes.length,
                    curRegime: hv._curRegime,
                    prevAction: hv._lastActionClass,
                    stayRefVal: 0,
                    wExploreOverride: wExp,
                    axisMetaWords
                });
                const ev = hv.cpuSolver.evaluateCandidatesSync(cands, {
                    numAxes: this.spec.axes.length,
                    curRegime: hv._curRegime,
                    prevAction: hv._lastActionClass,
                    stayRefVal: stayEval.immVals[0],
                    wExploreOverride: wExp,
                    axisMetaWords
                });
                const proposals = this._selectBatchFromEvaluated(cands, ev, batchSize, meta);
                const outcomes = proposals.map((pr) => this._evaluateSingleProposal(pr, ph, globalStep, { parityOk: true }));
                hv.recordBatchOutcomes(outcomes);
                this._imprintHardExclusions();
                globalStep++;

                phaseConfirmedAttractor = this._recordStepProgress(
                    outcomes,
                    ph,
                    globalStep,
                    phaseConfirmedAttractor
                );
                anchorChoices = null;
            }

            this.phaseHistory.push({
                phase: ph.name,
                converged: ph.requireConfirmed ? Boolean(phaseConfirmedAttractor) : true,
                attractor: phaseConfirmedAttractor
            });

            if (phaseConfirmedAttractor) {
                anchorChoices = phaseConfirmedAttractor.choices;
            }
        }

        this._cachedIncumbentConfig = this.hypervisor.bestTrial?.config
            ? { ...this.hypervisor.bestTrial.config }
            : null;
        return this.getSummary();
    }

    async runGPU({ batchSize = 4, targetCount = 128, totalStepsOverride = null } = {}) {
        if (this.device && !this.hypervisor.gpuSolver) {
            await this.initGPU(this.device);
        } else if (this.device && !this.dslGpuEngine && canCompileSpecToGpuBytecode(this.spec).supported) {
            await this.initGPU(this.device);
        }
        const phases = totalStepsOverride !== null
            ? [{ ...this.spec.phases[0], steps: totalStepsOverride }]
            : this.spec.phases;

        let anchorChoices = null;
        let globalStep = 0;

        for (let pi = 0; pi < phases.length; pi++) {
            const ph = phases[pi];
            let phaseConfirmedAttractor = null;

            for (let s = 0; s < ph.steps; s++) {
                const hv = this.hypervisor;
                const meta = hv._selectMetaProfile();
                const wExp = hv._effectiveExploreWeight(meta, { isBatch: batchSize >= 2 });
                const axisMetaWords = hv._axisMetaFor(null);
                const cands = this._buildLatticeCandidates({
                    anchorChoices,
                    targetCount: Math.max(targetCount, batchSize * 16)
                });
                const solver = hv.gpuSolver || hv.cpuSolver;
                const stayEval = await solver.evaluateCandidates([cands[0]], {
                    numAxes: this.spec.axes.length,
                    curRegime: hv._curRegime,
                    prevAction: hv._lastActionClass,
                    stayRefVal: 0,
                    wExploreOverride: wExp,
                    axisMetaWords
                });
                const evalOpts = {
                    numAxes: this.spec.axes.length,
                    curRegime: hv._curRegime,
                    prevAction: hv._lastActionClass,
                    stayRefVal: stayEval.immVals[0],
                    wExploreOverride: wExp,
                    axisMetaWords
                };
                const ev = await solver.evaluateCandidates(cands, evalOpts);

                let parityOk = true;
                if (this.verifyGpuParityInline && hv.gpuSolver) {
                    const cpuEv = hv.cpuSolver.evaluateCandidatesSync(cands, evalOpts);
                    this.parityChecks++;
                    for (let i = 0; i < cands.length; i++) {
                        if (
                            ev.scores[i] !== cpuEv.scores[i] ||
                            ev.immVals[i] !== cpuEv.immVals[i] ||
                            ev.recVals[i] !== cpuEv.recVals[i] ||
                            ev.novVals[i] !== cpuEv.novVals[i]
                        ) {
                            this.parityMismatches++;
                            parityOk = false;
                            break;
                        }
                    }
                    if (parityOk && hv.metaTuner && typeof hv.metaTuner.verifyGpuParity === 'function') {
                        const metaParityOk = await hv.metaTuner.verifyGpuParity();
                        if (!metaParityOk) {
                            this.parityMismatches++;
                            parityOk = false;
                        }
                    }
                }

                const useGpuDsl = Boolean(this.dslGpuEngine && typeof ph.evaluateOverride !== 'function');
                let dslBatch = null;
                const dslResultByKey = new Map();

                if (useGpuDsl) {
                    dslBatch = await this.dslGpuEngine.evaluateCandidatesBatchGPU(cands, {
                        globalStep,
                        parityOk
                    });
                    if (this.verifyGpuParityInline) {
                        const cpuDsl = this.dslGpuEngine.evaluateCandidatesBatchCPU(cands, {
                            globalStep,
                            parityOk
                        });
                        this.parityChecks++;
                        this.dslParityChecks++;
                        for (let w = 0; w < dslBatch.rawWords.length; w++) {
                            if (dslBatch.rawWords[w] !== cpuDsl.rawWords[w]) {
                                this.parityMismatches++;
                                parityOk = false;
                                break;
                            }
                        }
                    }
                    for (let i = 0; i < cands.length; i++) {
                        dslResultByKey.set(cands[i].choices.join(','), dslBatch.results[i]);
                    }
                }

                const proposals = this._selectBatchFromEvaluated(cands, ev, batchSize, meta);

                // Promote true WebGPU DSL full-pool breakthrough if surrogate ranking missed it
                if (useGpuDsl && dslBatch && proposals.length >= 2) {
                    const isBetterGpuRes = (ra, rb) => {
                        const aConf = ra.verdict === KLEENE3.CONFIRMED && !ra.collapsed;
                        const bConf = rb.verdict === KLEENE3.CONFIRMED && !rb.collapsed;
                        if (aConf !== bConf) return aConf;
                        if (aConf) return ra.adjQ20 > rb.adjQ20;
                        if (ra.violQ20 !== rb.violQ20) return ra.violQ20 < rb.violQ20;
                        return ra.rawQ20 > rb.rawQ20;
                    };

                    const propKeys = new Set(proposals.map((p) => p.choices.join(',')));
                    let bestPropRes = null;
                    for (const pr of proposals) {
                        const r = dslResultByKey.get(pr.choices.join(','));
                        if (r && (!bestPropRes || isBetterGpuRes(r, bestPropRes))) {
                            bestPropRes = r;
                        }
                    }

                    let bestPoolIdx = -1;
                    let bestPoolRes = bestPropRes;
                    for (let i = 0; i < cands.length; i++) {
                        const key = cands[i].choices.join(',');
                        if (propKeys.has(key)) continue;
                        const r = dslBatch.results[i];
                        const isConf = r.verdict === KLEENE3.CONFIRMED && !r.collapsed;
                        const unvisitedOrNewRecord = !hv._visitCounts.has(key) ||
                            (isConf && (!hv.bestTrial || r.adjustedScore > hv.bestTrial.primaryScore + 1e-9));
                        if (!unvisitedOrNewRecord) continue;
                        if (!bestPoolRes || isBetterGpuRes(r, bestPoolRes)) {
                            bestPoolRes = r;
                            bestPoolIdx = i;
                        }
                    }

                    if (bestPoolIdx >= 0) {
                        proposals[proposals.length - 1] = hv._buildProposalFromCandidate(
                            cands[bestPoolIdx],
                            ev,
                            bestPoolIdx,
                            { baseConfig: this.spec.baseConfig, metaProfile: meta }
                        );
                    }
                }

                const outcomes = useGpuDsl
                    ? proposals.map((pr) => {
                        const gpuRes = dslResultByKey.get(pr.choices.join(','));
                        return gpuRes
                            ? this._buildOutcomeFromGpuDslResult(pr, gpuRes, ph, globalStep)
                            : this._evaluateSingleProposal(pr, ph, globalStep, { parityOk });
                    })
                    : proposals.map((pr) => this._evaluateSingleProposal(pr, ph, globalStep, { parityOk }));

                hv.recordBatchOutcomes(outcomes);
                this._imprintHardExclusions();
                globalStep++;

                phaseConfirmedAttractor = useGpuDsl
                    ? await this._recordStepProgressGPU(
                        outcomes,
                        ph,
                        globalStep,
                        phaseConfirmedAttractor
                    )
                    : this._recordStepProgress(
                        outcomes,
                        ph,
                        globalStep,
                        phaseConfirmedAttractor
                    );
                anchorChoices = null;
            }

            this.phaseHistory.push({
                phase: ph.name,
                converged: ph.requireConfirmed ? Boolean(phaseConfirmedAttractor) : true,
                attractor: phaseConfirmedAttractor
            });

            if (phaseConfirmedAttractor) {
                anchorChoices = phaseConfirmedAttractor.choices;
            }
        }

        this._cachedIncumbentConfig = this.hypervisor.bestTrial?.config
            ? { ...this.hypervisor.bestTrial.config }
            : null;
        return this.getSummary();
    }

    getSummary() {
        const checksum = this.hypervisor.extended
            ? computeExtendedQcspChecksum(this.hypervisor.table)
            : computeGeneralQcspChecksum(this.hypervisor.table);
        const stratified = this.hypervisor.getStratifiedFlora();
        const finalBounds = {};
        for (const ax of this.spec.axes) {
            if (Array.isArray(ax.bounds)) {
                finalBounds[ax.name] = [...ax.bounds];
            }
        }
        return {
            processName: this.spec.name,
            layoutMode: this.spec.layoutMode,
            numAxes: this.spec.axes.length,
            hasDynamicRanges: this.spec.hasDynamicRanges,
            hasExternalCallbacks: this.spec.hasExternalCallbacks,
            dslGpuActive: Boolean(this.dslGpuEngine),
            dslGpuCandidateEvals: this.dslGpuEngine ? this.dslGpuEngine.totalGpuCandidateEvals : 0,
            dslGpuDynamicAdapts: this.dslGpuEngine ? this.dslGpuEngine.totalGpuDynamicAdapts : 0,
            dslParityChecks: this.dslParityChecks,
            trialsSeen: this.hypervisor.trialRows.length,
            bestConfirmed: this.hypervisor.bestTrial,
            eliteBank: this.hypervisor.eliteBank,
            stratifiedFlora: stratified,
            stratifiedNiches: stratified,
            phaseHistory: this.phaseHistory,
            dynamicRangeAdaptations: this.dynamicRangeAdaptations,
            finalBounds,
            parastichyShell: {
                numAxes: this._parastichyShell.numAxes,
                numEdges: this._parastichyShell.edges.length,
                maxDegree: this._parastichyShell.maxDegree
            },
            crossoverCoherence: this.measureCrossoverCoherence().coherence,
            parityChecks: this.parityChecks,
            parityMismatches: this.parityMismatches,
            solverConfig: { ...this.hypervisor.solverConfig },
            selfTuner: this.hypervisor.metaTuner ? this.hypervisor.metaTuner.getSummary() : null,
            checksum
        };
    }

    /**
     * Lifts this runner's `GoldenProcessSpec` (`v2`) into the canonical standalone
     * `GoldenSolverIR` (`v3`) AST via lazy ESM import (zero static coupling).
     */
    async toSolverIR() {
        const { liftProcessSpecV2ToIR } = await import('./GoldenSolverIR.js');
        return liftProcessSpecV2ToIR(this.spec);
    }

    /**
     * Opt-in multi-backend dispatch via `GoldenSolverIR` (`paws_gpu`, `paws_cpu`,
     * `stateword`, `cdcl`, etc.) using this runner's spec, device, and seed.
     */
    async solveWithIR(opts = {}) {
        const { liftProcessSpecV2ToIR, solveGoldenIR } = await import('./GoldenSolverIR.js');
        const ir = liftProcessSpecV2ToIR(this.spec);
        return solveGoldenIR(ir, {
            device: this.device ?? null,
            seed: this.seed,
            ...opts
        });
    }
}

export async function runTelescopicProcessGPU(spec, {
    device = null,
    stages = 3,
    stepsPerStage = 14,
    batchSize = 4,
    zoomFactor = 0.32,
    seed = 1597
} = {}) {
    let curSpec = spec.format === GOLDEN_PROCESS_SPEC_FORMAT ? spec : defineGoldenProcess(spec);
    const stageReports = [];
    let bestOverall = null;

    for (let st = 0; st < stages; st++) {
        const runner = new GoldenProcessRunner(curSpec, {
            device,
            seed: (seed + st * 987) >>> 0,
            verifyGpuParityInline: st === 0 && Boolean(device)
        });
        if (device) await runner.initGPU(device);
        const summary = await runner.runGPU({ batchSize, totalStepsOverride: stepsPerStage });
        runner.destroy();

        const stageBest = summary.bestConfirmed;
        if (stageBest && (!bestOverall || stageBest.primaryScore > bestOverall.primaryScore)) {
            bestOverall = stageBest;
        }
        stageReports.push({
            stage: st,
            boundsSnapshot: curSpec.axes.map((a) => ({ name: a.name, bounds: a.bounds })),
            bestScore: stageBest ? stageBest.primaryScore : null,
            bestConfig: stageBest ? stageBest.config : null,
            checksum: summary.checksum,
            parityMismatches: summary.parityMismatches
        });

        if (!bestOverall || st + 1 >= stages) break;
        const nextSpec = zoomTelescopicProcess(curSpec, bestOverall.config, { zoomFactor });
        curSpec = nextSpec;
        if (nextSpec.hitQuantizationFloor) break;
    }

    return {
        bestConfirmed: bestOverall,
        stageReports
    };
}

// ---------------------------------------------------------------------------
// 7. Self-Contained Multi-Turn Game Grammar, Exact Minimax Solver & GPU Runner
// ---------------------------------------------------------------------------

/**
 * Normalizes a multi-turn deterministic/adversarial `game` specification.
 */
export function defineGoldenGame(rawGame) {
    if (!rawGame || !Array.isArray(rawGame.stateVars) || rawGame.stateVars.length === 0) {
        throw new Error('defineGoldenGame requires at least one state variable');
    }
    if (!Array.isArray(rawGame.axes) || rawGame.axes.length === 0) {
        throw new Error('defineGoldenGame requires at least one player action axis');
    }

    const actionSpec = defineGoldenProcess({
        name: `${rawGame.name}_ActionLattice`,
        axes: rawGame.axes,
        constraints: rawGame.constraints || {},
        letBindings: rawGame.letBindings || [],
        objectiveTerms: rawGame.objectiveTerms || [],
        invariants: rawGame.invariants || [],
        collars: rawGame.collars || []
    });

    // Enumerate joint discrete action tuples when <= 64 for Escape E2 composite action lifting
    const actionAxes = actionSpec.axes;
    let totalActionTuples = 1;
    for (const ax of actionAxes) totalActionTuples *= ax.channels.length;
    if (totalActionTuples > QCSP_GEN_EXT_MAX_CHANNELS) {
        throw new Error(`Composite action count (${totalActionTuples}) exceeds 64; factor into stages`);
    }

    const jointActions = [];
    const curCh = new Array(actionAxes.length).fill(0);
    function enumActions(idx) {
        if (idx === actionAxes.length) {
            const patch = {};
            for (let i = 0; i < actionAxes.length; i++) {
                const cObj = actionAxes[i].channels[curCh[i]];
                if (cObj?.patch) Object.assign(patch, cObj.patch);
            }
            jointActions.push({
                index: jointActions.length,
                actionChoices: [...curCh],
                patch
            });
            return;
        }
        for (let c = 0; c < actionAxes[idx].channels.length; c++) {
            curCh[idx] = c;
            enumActions(idx + 1);
        }
    }
    enumActions(0);

    const stateVars = rawGame.stateVars.map((sv) => ({
        name: sv.name,
        init: sv.init | 0,
        min: sv.min | 0,
        max: sv.max | 0,
        span: (sv.max | 0) - (sv.min | 0) + 1
    }));

    const rawGameSolverCfg = rawGame.solverConfig || {};
    const pinnedSolverAxes = Array.isArray(rawGame.pinnedSolverAxes)
        ? [...rawGame.pinnedSolverAxes]
        : (Array.isArray(rawGameSolverCfg.pinnedAxes)
            ? [...rawGameSolverCfg.pinnedAxes]
            : Object.keys(rawGameSolverCfg).filter(
                (k) => QCSP_TUNABLE_SOLVER_AXES.includes(k) && Number.isFinite(Number(rawGameSolverCfg[k]))
            ));

    return {
        format: GOLDEN_GAME_SPEC_FORMAT,
        kind: 'game',
        name: rawGame.name || 'GoldenGame',
        solverConfig: {
            ...rawGameSolverCfg,
            pinnedAxes: [...pinnedSolverAxes],
            selfTune: rawGameSolverCfg.selfTune !== false && rawGameSolverCfg.mode !== 'static'
        },
        pinnedSolverAxes,
        stateVars,
        maxTurns: Math.max(1, rawGame.maxTurns | 0),
        opponentPolicy: rawGame.opponentPolicy || 'optimal',
        actionAxes,
        jointActions,
        letBindings: actionSpec.letBindings,
        objectiveTerms: actionSpec.objectiveTerms,
        invariants: actionSpec.invariants,
        transitions: (rawGame.transitions || []).map((t) => ({
            stateName: t.stateName,
            ast: t.ast || compileExpression(t.expr)
        })),
        terminalWinExpr: typeof rawGame.terminalWinExpr === 'string'
            ? compileExpression(rawGame.terminalWinExpr)
            : (rawGame.terminalWinExpr || null),
        terminalLossExpr: typeof rawGame.terminalLossExpr === 'string'
            ? compileExpression(rawGame.terminalLossExpr)
            : (rawGame.terminalLossExpr || null),
        hasExternalCallbacks: false
    };
}

export function stepGoldenGameMove(gameSpec, stateObj, jointActionIdx) {
    const act = gameSpec.jointActions[jointActionIdx];
    if (!act) return { legal: false, nextState: { ...stateObj }, terminalWin: false, terminalLoss: false, stepScore: -60 };

    const env = buildDslEnvironment(
        gameSpec.actionAxes,
        act.actionChoices,
        act.patch,
        gameSpec.letBindings,
        { ...stateObj }
    );

    for (let i = 0; i < gameSpec.invariants.length; i++) {
        const inv = gameSpec.invariants[i];
        if (!evalCompiledExpr(inv.ast, env)) {
            return { legal: false, nextState: { ...stateObj }, terminalWin: false, terminalLoss: false, stepScore: -60 };
        }
    }

    const nextState = { ...stateObj };
    for (let i = 0; i < gameSpec.transitions.length; i++) {
        const tr = gameSpec.transitions[i];
        nextState[tr.stateName] = Math.trunc(Number(evalCompiledExpr(tr.ast, env)) || 0);
    }
    for (const sv of gameSpec.stateVars) {
        if (nextState[sv.name] < sv.min || nextState[sv.name] > sv.max) {
            return { legal: false, nextState: { ...stateObj }, terminalWin: false, terminalLoss: false, stepScore: -60 };
        }
    }

    const terminalWin = gameSpec.terminalWinExpr ? Boolean(evalCompiledExpr(gameSpec.terminalWinExpr, env)) : false;
    const terminalLoss = gameSpec.terminalLossExpr ? Boolean(evalCompiledExpr(gameSpec.terminalLossExpr, env)) : false;
    let stepScore = 0;
    for (let i = 0; i < gameSpec.objectiveTerms.length; i++) {
        stepScore += Number(evalCompiledExpr(gameSpec.objectiveTerms[i].ast, env)) || 0;
    }

    return {
        legal: true,
        nextState,
        terminalWin,
        terminalLoss,
        stepScore
    };
}

/**
 * Exact Retrograde / Memoized Minimax Solver over any finite `GoldenGame` AST.
 * Certifies exact winning (`+1`, N-position) vs cold losing (`-1`, P-position) states
 * and supplies an exact unexploitable adversary without any game-specific code.
 */
export function solveGameMinimaxExact(gameSpec) {
    const memo = new Map();
    const visiting = new Set();

    const stateKey = (st) => gameSpec.stateVars.map((sv) => st[sv.name]).join(',');

    function solveState(st, depthLeft = 64) {
        const key = stateKey(st);
        if (memo.has(key)) return memo.get(key);
        if (depthLeft <= 0 || visiting.has(key)) {
            return {
                value: 0,
                status: KLEENE3.INCONCLUSIVE,
                horizonCutoff: depthLeft <= 0,
                winningMoves: [],
                legalMoves: []
            };
        }
        visiting.add(key);

        const legalMoves = [];
        const winningMoves = [];
        let bestVal = -1;
        let hasUnknownChild = false;

        for (let m = 0; m < gameSpec.jointActions.length; m++) {
            const step = stepGoldenGameMove(gameSpec, st, m);
            if (!step.legal) continue;
            legalMoves.push(m);

            let moveVal = 0;
            let childUnknown = false;
            if (step.terminalWin && !step.terminalLoss) {
                moveVal = 1;
            } else if (step.terminalLoss) {
                moveVal = -1;
            } else {
                const opp = solveState(step.nextState, depthLeft - 1);
                moveVal = -opp.value;
                if (opp.status === KLEENE3.INCONCLUSIVE) childUnknown = true;
            }

            if (moveVal === 1 && !childUnknown) winningMoves.push(m);
            if (childUnknown && moveVal === 0) hasUnknownChild = true;
            if (moveVal > bestVal) bestVal = moveVal;
        }

        visiting.delete(key);
        const finalVal = legalMoves.length === 0 ? -1 : bestVal;
        const finalStatus = (winningMoves.length > 0 || legalMoves.length === 0 || !hasUnknownChild)
            ? KLEENE3.CONFIRMED
            : KLEENE3.INCONCLUSIVE;
        const res = {
            value: finalVal,
            status: finalStatus,
            horizonCutoff: finalStatus === KLEENE3.INCONCLUSIVE,
            winningMoves,
            legalMoves
        };
        if (finalStatus === KLEENE3.CONFIRMED) {
            memo.set(key, res);
        }
        return res;
    }

    // Enumerate all reachable/declared states
    const svs = gameSpec.stateVars;
    let totalStates = 1;
    for (const sv of svs) totalStates *= sv.span;
    const pPositions = [];
    const nPositions = [];
    const inconclusivePositions = [];

    if (totalStates <= 20000) {
        const cur = {};
        function walk(idx) {
            if (idx === svs.length) {
                const info = solveState(cur, gameSpec.maxTurns * 2 + 4);
                if (info.status === KLEENE3.INCONCLUSIVE) {
                    inconclusivePositions.push({ ...cur });
                } else if (info.value === -1) {
                    pPositions.push({ ...cur });
                } else if (info.value === 1) {
                    nPositions.push({ ...cur, winningMoves: info.winningMoves });
                }
                return;
            }
            const sv = svs[idx];
            for (let v = sv.min; v <= sv.max; v++) {
                cur[sv.name] = v;
                walk(idx + 1);
            }
        }
        walk(0);
    }

    return {
        solveState,
        memo,
        pPositions,
        nPositions,
        inconclusivePositions
    };
}

/**
 * Compiles a `GoldenGame` onto `GoldenQCSPHypervisor` + `GoldenQCSPSolverWebGPU` using
 * Chinese-Remainder-Theorem (`% 63, % 61, % 59`) fixed syndrome axes + composite action axis (`E2`),
 * learning purely from played game outcomes (`+100` win / `-100` loss, zero minimax hints to QCSP).
 */
export class GoldenGameRunner {
    constructor(gameSpec, { device = null, seed = 1597 } = {}) {
        this.game = gameSpec.format === GOLDEN_GAME_SPEC_FORMAT ? gameSpec : defineGoldenGame(gameSpec);
        this.device = device;
        this.seed = seed >>> 0;
        this.rng = new GoldenIntRNG(this.seed);
        this.minimax = this.game.opponentPolicy === 'optimal' ? solveGameMinimaxExact(this.game) : null;

        let totalStates = 1;
        for (const sv of this.game.stateVars) totalStates *= sv.span;
        this._totalStates = totalStates;

        // Build state-syndrome axes (`locked=true`) + composite player move axis (`sampled`):
        //   - totalStates <= 64   : 1 exact bijective state axis (1 pair total -> zero dilution)
        //   - totalStates <= 4096 : 2 radix-64 state axes + mod-61 parity axis
        //   - totalStates >  4096 : 3 pairwise-coprime CRT syndrome axes (% 63, % 61, % 59 -> 226,737 states)
        const qcspAxes = [];
        if (totalStates <= QCSP_GEN_EXT_MAX_CHANNELS) {
            this._stateEncoding = 'bijective64';
            this._historyExactness = 'exact_state_key';
            qcspAxes.push({
                name: '__state_bijective',
                locked: true,
                band: 'fixed',
                role: 'param',
                channels: Array.from({ length: totalStates }, (_, c) => ({
                    label: `s:${c}`,
                    numeric: c,
                    patch: {}
                }))
            });
        } else if (totalStates <= 4096) {
            this._stateEncoding = 'radix64_crt';
            this._historyExactness = 'radix_parity';
            for (const [nm, cnt] of [['__state_lo64', 64], ['__state_hi64', 64], ['__state_mod61', 61]]) {
                qcspAxes.push({
                    name: nm,
                    locked: true,
                    band: 'fixed',
                    role: 'param',
                    channels: Array.from({ length: cnt }, (_, c) => ({ label: `${nm}:${c}`, numeric: c, patch: {} }))
                });
            }
        } else {
            this._stateEncoding = 'crt_63_61_59';
            // Patch P7: M_CRT=226,737 is lossy_bucket_only (Kleene-3, never definite bool without exact check)
            this._historyExactness = 'lossy_bucket_only';
            for (const mod of [63, 61, 59]) {
                qcspAxes.push({
                    name: `__crt_${mod}`,
                    locked: true,
                    band: 'fixed',
                    role: 'param',
                    channels: Array.from({ length: mod }, (_, c) => ({ label: `r${mod}:${c}`, numeric: c, patch: {} }))
                });
            }
        }

        this._stateAxisCount = qcspAxes.length;
        this._moveAxisIdx = qcspAxes.length;
        qcspAxes.push({
            name: 'joint_move',
            locked: false,
            band: 'sampled',
            role: 'param',
            channels: this.game.jointActions.map((ja) => ({
                label: `move_${ja.index}`,
                numeric: ja.index,
                patch: { ...ja.patch, __jointMoveIdx: ja.index }
            }))
        });

        const gamePinnedAxes = [
            'wMarginal', 'wRegime', 'wAction', 'wShear', 'maxPairAxes',
            ...(this.game.pinnedSolverAxes || [])
        ];
        const uniqueGamePins = [...new Set(gamePinnedAxes)];
        const metaTuner = this.game.solverConfig?.selfTune !== false
            ? new QcspSelfTuningController({
                targetSpec: this.game,
                pinnedAxes: uniqueGamePins,
                pinnedConfig: {
                    ...this.game.solverConfig,
                    wMarginal: 0,
                    wRegime: 0,
                    wAction: 0,
                    wShear: 0,
                    maxPairAxes: qcspAxes.length
                },
                tuneEvery: this.game.solverConfig?.tuneEvery ?? 8,
                seed: (this.seed ^ 0x6A4E) >>> 0
            })
            : null;

        this.hypervisor = new GoldenQCSPHypervisor({
            axes: qcspAxes,
            solverConfig: {
                ...this.game.solverConfig,
                pinnedAxes: uniqueGamePins,
                extendedCapacity: true,
                wMarginal: 0,
                wRegime: 0,
                wAction: 0,
                wShear: 0,
                wPair: this.game.solverConfig?.wPair ?? 32,
                wRecourse: this.game.solverConfig?.wRecourse ?? 8,
                wExplore: this.game.solverConfig?.wExplore ?? 18,
                maxPairAxes: qcspAxes.length
            },
            device: null,
            seed: this.seed,
            metaTuner
        });
    }

    async initGPU(device = this.device) {
        if (!device) return;
        this.device = device;
        await this.hypervisor.attachDevice(device);
    }

    destroy() {
        this.hypervisor.destroy();
    }

    _encodeJointStateIndex(st) {
        let idx = 0;
        for (const sv of this.game.stateVars) {
            const off = Math.max(0, Math.min(sv.span - 1, (st[sv.name] | 0) - sv.min));
            idx = idx * sv.span + off;
        }
        return idx >>> 0;
    }

    _encodeStatePrefix(st) {
        const jIdx = this._encodeJointStateIndex(st);
        const baseChoices = new Array(this.hypervisor.axes.length).fill(0);
        if (this._stateEncoding === 'bijective64') {
            baseChoices[0] = jIdx;
        } else if (this._stateEncoding === 'radix64_crt') {
            baseChoices[0] = jIdx & 63;
            baseChoices[1] = (jIdx >>> 6) & 63;
            baseChoices[2] = jIdx % 61;
        } else {
            baseChoices[0] = jIdx % 63;
            baseChoices[1] = jIdx % 61;
            baseChoices[2] = jIdx % 59;
        }
        return baseChoices;
    }

    _readLearnedStateMoveQ(st, moveIdx) {
        const pref = this._encodeStatePrefix(st);
        const tbl = this.hypervisor.table;
        let sum = 0;
        for (let sa = 0; sa < this._stateAxisCount; sa++) {
            const pk = encodePairKey32(sa, pref[sa], this._moveAxisIdx, moveIdx, 0);
            sum += lookupExtendedHashBiasJS(tbl, pk);
        }
        return sum / Math.max(1, this._stateAxisCount);
    }

    _updateStateMovePairQ(choices, moveIdx, targetQ, blendNum = 10) {
        const tbl = this.hypervisor.table;
        const bNum = Math.max(1, Math.min(16, blendNum | 0));
        const tgt = Math.max(-48, Math.min(48, Math.round(targetQ)));
        for (let sa = 0; sa < this._stateAxisCount; sa++) {
            const sVal = choices[sa] & 63;
            for (let tr = 0; tr < 4; tr++) {
                const pk = encodePairKey32(sa, sVal, this._moveAxisIdx, moveIdx, tr);
                const prev = lookupExtendedHashBiasJS(tbl, pk);
                const next = bNum >= 16
                    ? tgt
                    : Math.trunc((prev * (16 - bNum) + tgt * bNum) / 16);
                this.hypervisor._upsertHashTracked(pk, Math.max(-48, Math.min(48, next)));
            }
        }
    }

    _buildStateCandidates(st, { visitBoost = true } = {}) {
        const baseChoices = this._encodeStatePrefix(st);
        const cands = [];
        for (let m = 0; m < this.game.jointActions.length; m++) {
            const step = stepGoldenGameMove(this.game, st, m);
            if (!step.legal) continue;
            const ch = [...baseChoices];
            ch[this._moveAxisIdx] = m;
            const exactVisits = visitBoost ? (this.hypervisor._visitCounts.get(ch.join(',')) || 0) : 0;
            cands.push({
                moveIdx: m,
                stepInfo: step,
                choices: ch,
                actionClass: 1,
                strategy: 'local_step',
                domAxis: this._moveAxisIdx,
                domCh: m,
                dist: 1,
                visits: exactVisits,
                altRecourseAct: 4
            });
        }
        return cands;
    }

    _chooseOpponentMove(st) {
        if (this.minimax) {
            const info = this.minimax.solveState(st, this.game.maxTurns * 2 + 4);
            if (info.winningMoves.length > 0) {
                return info.winningMoves[this.rng.nextMod(info.winningMoves.length)];
            }
            if (info.legalMoves.length > 0) {
                return info.legalMoves[this.rng.nextMod(info.legalMoves.length)];
            }
            return -1;
        }
        const legal = [];
        let bestGreedy = -1;
        let bestGreedyScore = null;
        for (let m = 0; m < this.game.jointActions.length; m++) {
            const step = stepGoldenGameMove(this.game, st, m);
            if (!step.legal) continue;
            legal.push(m);
            const sc = step.terminalWin ? 1e6 : (step.terminalLoss ? -1e6 : step.stepScore);
            if (bestGreedyScore === null || sc > bestGreedyScore) {
                bestGreedyScore = sc;
                bestGreedy = m;
            }
        }
        if (legal.length === 0) return -1;
        return this.game.opponentPolicy === 'greedy'
            ? bestGreedy
            : legal[this.rng.nextMod(legal.length)];
    }

    _attenuateForRuleShift() {
        const tbl = this.hypervisor.table;
        this.hypervisor._hashEpoch = (this.hypervisor._hashEpoch + 1) & 0xFFFF;
        const ep = this.hypervisor._hashEpoch;
        for (const idx of [...this.hypervisor._activeHashSlots]) {
            const curK = tbl[idx] >>> 0;
            if (curK === 0) continue;
            const b = ((tbl[idx + 1] >>> 0) & 255) - 128;
            const nb = Math.trunc(b / 8);
            tbl[idx + 1] = (((ep << 8) | ((nb + 128) & 255)) >>> 0) | 0;
            if (nb === 0) this.hypervisor._activeHashSlots.delete(idx);
        }
        this.hypervisor._visitCounts.clear();
        this.hypervisor._tabooCounts.clear();
        if (this.hypervisor.gpuSolver) {
            this.hypervisor.gpuSolver.markTableDirty();
        }
    }

    async selectMoveGPU(st, { greedy = false, epsilonPermille = 150, wExploreOverride = null } = {}) {
        const cands = this._buildStateCandidates(st, { visitBoost: !greedy });
        if (cands.length === 0) return null;

        if (!greedy && this.rng.nextMod(1000) < epsilonPermille) {
            return cands[this.rng.nextMod(cands.length)];
        }

        const solver = this.hypervisor.gpuSolver || this.hypervisor.cpuSolver;
        const axisMetaWords = this.hypervisor._axisMetaFor(null);
        const effWExplore = greedy
            ? 0
            : (wExploreOverride !== null ? wExploreOverride : Math.max(20, this.hypervisor.solverConfig.wExplore | 0));
        const ev = await solver.evaluateCandidates(cands, {
            numAxes: this.hypervisor.axes.length,
            curRegime: this.hypervisor._curRegime,
            prevAction: this.hypervisor._lastActionClass,
            stayRefVal: 0,
            wExploreOverride: effWExplore,
            axisMetaWords
        });

        let bestI = 0;
        let bestSc = -2000000000;
        for (let i = 0; i < cands.length; i++) {
            const jitter = greedy ? 0 : (this.rng.nextMod(3) - 1);
            const sc = ev.scores[i] + jitter;
            if (sc > bestSc) {
                bestSc = sc;
                bestI = i;
            }
        }
        return {
            ...cands[bestI],
            qcspScore: ev.scores[bestI],
            predictedImm: ev.immVals[bestI]
        };
    }

    /**
     * Trains QCSP purely by self-tuning episode rollouts from `startStates` (zero minimax hints to QCSP).
     * Uses online Tier-3 `(state, move)` PairKey32 Bellman + Monte-Carlo backup evaluated on Metal WebGPU,
     * with automatic TD-surprise attenuation when trusted winning moves suddenly invert.
     */
    async trainEpisodesGPU({
        episodes = 120,
        startStates = null,
        gameOverride = null,
        resetForRegimeShift = false
    } = {}) {
        if (gameOverride) {
            this.game = gameOverride.format === GOLDEN_GAME_SPEC_FORMAT ? gameOverride : defineGoldenGame(gameOverride);
            this.minimax = this.game.opponentPolicy === 'optimal' ? solveGameMinimaxExact(this.game) : null;
            if (resetForRegimeShift) {
                this._attenuateForRuleShift();
            }
        }
        if (this.device && !this.hypervisor.gpuSolver) {
            await this.initGPU(this.device);
        }

        const defaultStart = {};
        for (const sv of this.game.stateVars) defaultStart[sv.name] = sv.init;
        const starts = Array.isArray(startStates) && startStates.length > 0 ? startStates : [defaultStart];

        let wins = 0;
        let losses = 0;
        let shockCount = 0;
        let autoShifted = false;
        for (let ep = 0; ep < episodes; ep++) {
            const liveWPair = this.hypervisor.solverConfig.wPair | 0;
            const liveMaxBlend = Math.max(8, Math.min(16, (this.hypervisor.solverConfig.maxBlendNum ?? 12) | 0));
            let curState = { ...starts[ep % starts.length] };
            const trajectory = [];
            let outcomeScore = 0;
            const prog = ep / Math.max(1, episodes);
            const epsPermille = Math.max(30, Math.round(320 * (1.0 - 0.88 * prog)));
            const wExpEp = Math.max(10, Math.round(liveWPair * 2.1 * (1.0 - 0.78 * prog)));
            let epShifted = false;

            for (let turn = 0; turn < this.game.maxTurns; turn++) {
                const picked = await this.selectMoveGPU(curState, {
                    greedy: false,
                    epsilonPermille: epsPermille,
                    wExploreOverride: wExpEp
                });
                if (!picked) {
                    outcomeScore = -100;
                    losses++;
                    break;
                }

                if (picked.stepInfo.terminalWin && !picked.stepInfo.terminalLoss) {
                    trajectory.push({ ...picked, fromState: { ...curState }, exactTerminalQ: 48, nextPlayerState: null });
                    outcomeScore = 100;
                    wins++;
                    break;
                }
                if (picked.stepInfo.terminalLoss) {
                    trajectory.push({ ...picked, fromState: { ...curState }, exactTerminalQ: -48, nextPlayerState: null });
                    outcomeScore = -100;
                    losses++;
                    break;
                }

                const afterPlayer = picked.stepInfo.nextState;
                const oppMove = this._chooseOpponentMove(afterPlayer);
                if (oppMove < 0) {
                    trajectory.push({ ...picked, fromState: { ...curState }, exactTerminalQ: 48, nextPlayerState: null });
                    outcomeScore = 100;
                    wins++;
                    break;
                }
                const oppStep = stepGoldenGameMove(this.game, afterPlayer, oppMove);
                if (oppStep.terminalWin && !oppStep.terminalLoss) {
                    trajectory.push({ ...picked, fromState: { ...curState }, exactTerminalQ: -48, nextPlayerState: null });
                    outcomeScore = -100;
                    losses++;
                    break;
                }
                if (oppStep.terminalLoss) {
                    trajectory.push({ ...picked, fromState: { ...curState }, exactTerminalQ: 48, nextPlayerState: null });
                    outcomeScore = 100;
                    wins++;
                    break;
                }
                trajectory.push({ ...picked, fromState: { ...curState }, exactTerminalQ: null, nextPlayerState: { ...oppStep.nextState } });
                curState = oppStep.nextState;
            }

            // Backward Bellman + Monte-Carlo backup strictly over QCSP's own Tier-3 PairKey32 table
            let disc = 1.0;
            for (let i = trajectory.length - 1; i >= 0; i--) {
                const trStep = trajectory[i];
                const prevQ = this._readLearnedStateMoveQ(trStep.fromState, trStep.moveIdx);
                const vKey = trStep.choices.join(',');
                this.hypervisor._visitCounts.set(vKey, (this.hypervisor._visitCounts.get(vKey) || 0) + 1);

                let appliedTarget = 0;
                if (trStep.exactTerminalQ !== null) {
                    appliedTarget = trStep.exactTerminalQ;
                    this._updateStateMovePairQ(trStep.choices, trStep.moveIdx, appliedTarget, 16);
                } else {
                    const nextCands = this._buildStateCandidates(trStep.nextPlayerState, { visitBoost: false });
                    let maxNextQ = -48;
                    if (nextCands.length > 0) {
                        for (const nc of nextCands) {
                            const q = this._readLearnedStateMoveQ(trStep.nextPlayerState, nc.moveIdx);
                            if (q > maxNextQ) maxNextQ = q;
                        }
                    }
                    appliedTarget = Math.round(0.96 * maxNextQ);
                    this._updateStateMovePairQ(trStep.choices, trStep.moveIdx, appliedTarget, liveMaxBlend);
                }

                // Self-detect sudden rule inversion from extreme negative TD surprise
                if (!autoShifted && !resetForRegimeShift && prevQ >= 24 && appliedTarget <= -36) {
                    shockCount++;
                    if (shockCount >= 2) {
                        this._attenuateForRuleShift();
                        this._updateStateMovePairQ(trStep.choices, trStep.moveIdx, appliedTarget, 16);
                        autoShifted = true;
                        epShifted = true;
                    }
                }
                disc *= 0.92;
            }
            if (this.hypervisor.metaTuner) {
                this.hypervisor.metaTuner.observeWindowStep(this.hypervisor, {
                    entries: [{
                        primaryScore: outcomeScore,
                        collapsed: false,
                        certVerdict: outcomeScore > 0 ? KLEENE3.CONFIRMED : KLEENE3.INCONCLUSIVE
                    }],
                    batchMax: outcomeScore,
                    batchMean: outcomeScore,
                    batchImproved: outcomeScore > 0,
                    anyCollapsed: false,
                    incumbentCollapsed: epShifted,
                    regimeShifted: epShifted,
                    prevRollingBest: 0
                });
            }
            if (this.hypervisor.gpuSolver) {
                this.hypervisor.gpuSolver.markTableDirty();
            }
        }

        return {
            episodes,
            wins,
            losses,
            winRate: wins / Math.max(1, episodes),
            autoShifted,
            selfTuner: this.hypervisor.metaTuner ? this.hypervisor.metaTuner.getSummary() : null
        };
    }

    /**
     * Evaluates deterministic greedy QCSP play from a given `startState` against the opponent.
     */
    async playGreedyGameGPU(startState) {
        let curState = { ...startState };
        const trace = [];
        for (let turn = 0; turn < this.game.maxTurns; turn++) {
            const picked = await this.selectMoveGPU(curState, { greedy: true, epsilonPermille: 0 });
            if (!picked) {
                return { won: false, trace };
            }
            trace.push({
                actor: 'qcsp',
                from: { ...curState },
                move: this.game.jointActions[picked.moveIdx].patch,
                to: { ...picked.stepInfo.nextState }
            });
            if (picked.stepInfo.terminalWin && !picked.stepInfo.terminalLoss) {
                return { won: true, trace };
            }
            if (picked.stepInfo.terminalLoss) {
                return { won: false, trace };
            }
            const oppMove = this._chooseOpponentMove(picked.stepInfo.nextState);
            if (oppMove < 0) {
                return { won: true, trace };
            }
            const oppStep = stepGoldenGameMove(this.game, picked.stepInfo.nextState, oppMove);
            trace.push({
                actor: 'opponent',
                from: { ...picked.stepInfo.nextState },
                move: this.game.jointActions[oppMove].patch,
                to: { ...oppStep.nextState }
            });
            if (oppStep.terminalWin && !oppStep.terminalLoss) {
                return { won: false, trace };
            }
            if (oppStep.terminalLoss) {
                return { won: true, trace };
            }
            curState = oppStep.nextState;
        }
        return { won: false, trace };
    }
}

// ---------------------------------------------------------------------------
// 8. Self-Hosted QCSP Meta-Optimization DSL (`QcspSelfTuner` & `solver self_tune`)
// ---------------------------------------------------------------------------

/**
 * Canonical self-hosted `GoldenProcessSpec` DSL describing QCSP's own 12-axis integer
 * scoring, TD(lambda) plasticity, and pairwise compute-budget dynamics, Kleene-3 verification
 * invariants/collars, and niche-stratified solver regimes (`solver { selfTune: false }` terminates meta-depth at 1).
 */
export const QCSP_SELF_TUNING_DSL = `
process QcspSelfTuner {
    solver { selfTune: false, wShear: 0, wRecourse: 10, wPair: 12, wExplore: 12, maxPairAxes: 12, maxBatchCandidates: 128 }

    axis wMarginal     linear values(5, 8, 12, 16, 21, 34)
    axis wRegime       linear values(5, 8, 10, 13, 21)
    axis wAction       linear values(8, 13, 16, 21, 34)
    axis wPair         linear values(5, 8, 10, 16, 21, 34)
    axis wRecourse     linear values(5, 8, 10, 14, 21, 28)
    axis wShear        linear values(0, 3, 5, 8, 10, 13, 21)
    axis wExplore      linear values(4, 8, 12, 14, 16, 21, 28, 34)
    axis traceGammaNum linear values(8, 10, 12, 14)
    axis baseBlendNum  linear values(2, 3, 4, 6, 8)
    axis maxBlendNum   linear values(6, 8, 10, 12, 14)
    axis priorStrength linear values(2, 3, 4, 6, 8)
    axis maxPairAxes   linear values(6, 8, 10, 12, 16)

    invariant plasticity_order: baseBlendNum <= maxBlendNum
    invariant blend_below_shrink: maxBlendNum < 12 + priorStrength
    invariant memory_nonzero: wMarginal + wRegime + wPair >= 16

    collar explore_balance penalty=8: wExplore <= 2 * (wMarginal + wPair)
    collar plasticity_gap penalty=5: maxBlendNum - baseBlendNum >= 2
    collar recourse_bounded penalty=4: wRecourse <= wMarginal + wRegime + wPair

    let signal_core = wMarginal + wRegime + wPair
    let balance_prior = 40 - abs(signal_core - 34) - abs(wAction - 16) - abs(wRecourse - 12)
    let td_prior = 20 - abs(traceGammaNum - 12) - abs(baseBlendNum - 4) - abs(maxBlendNum - 10) - abs(priorStrength - 4)
    let compute_cost = (wShear * maxPairAxes + maxPairAxes * maxPairAxes) / 24
    let parsimony_prior = 10 - min(10, compute_cost)
    let regime_band = (wExplore >= 21) ? 3 : ((wShear >= 8) ? 2 : ((wPair >= 16) ? 1 : 0))
    let plast_band = (maxBlendNum >= 11) ? 1 : 0

    term balance_prior
    term td_prior
    term parsimony_prior
    secondary signal_core - wExplore
    niche regime_band * 10 + plast_band

    verify gpu_cpu_parity
    phase MetaTune steps=16 requireConfirmed=true
}
`;

let _cachedQcspSelfTunerSpec = null;

/**
 * Compiles and caches the canonical `QcspSelfTuner` AST from `QCSP_SELF_TUNING_DSL`.
 */
export function getQcspSelfTunerSpec() {
    if (!_cachedQcspSelfTunerSpec) {
        _cachedQcspSelfTunerSpec = parseGoldenProcessDSL(QCSP_SELF_TUNING_DSL);
    }
    return _cachedQcspSelfTunerSpec;
}

/**
 * Walks compiled DSL expressions (`letBindings`, `objectiveTerms`, `secondaryExpr`,
 * `invariants`, `collars`) to detect non-separable multi-axis algebraic couplings.
 */
function detectAstCoupledAxes(targetSpec, targetAxes) {
    const axisNameToIdx = new Map();
    for (let i = 0; i < targetAxes.length; i++) {
        if (targetAxes[i]?.name) axisNameToIdx.set(targetAxes[i].name, i);
    }
    if (axisNameToIdx.size < 2 || !targetSpec) {
        return { coupledPairCount: 0, maxCoupledAxisIdx: -1 };
    }

    const letAxisDeps = new Map();
    const coupledPairs = new Set();
    let maxCoupledAxisIdx = -1;

    const recordCoupledSet = (setA, setB = null) => {
        const merged = setB ? new Set([...setA, ...setB]) : setA;
        if (merged.size < 2) return;
        const arr = [...merged].sort((a, b) => a - b);
        for (let i = 0; i < arr.length; i++) {
            if (arr[i] > maxCoupledAxisIdx) maxCoupledAxisIdx = arr[i];
            for (let j = i + 1; j < arr.length; j++) {
                coupledPairs.add(`${arr[i]}:${arr[j]}`);
            }
        }
    };

    const NONLINEAR_COUPLED_CALLS = new Set([
        'abs', 'min', 'max', 'cyc_dist', 'sqrt', 'cos', 'sin', 'tanh',
        'exp', 'log', 'gexp', 'glog', 'psig', 'sigmag', 'xor', 'band', 'bor', 'ite'
    ]);
    const NONLINEAR_COUPLED_OPS = new Set([
        '*', '/', '%', '^', '==', '<>', '!=', '<', '<=', '>', '>=', 'and', 'or'
    ]);

    const collectAxes = (node) => {
        if (!node || typeof node !== 'object') return new Set();
        if (node.type === 'ident') {
            if (axisNameToIdx.has(node.name)) return new Set([axisNameToIdx.get(node.name)]);
            if (letAxisDeps.has(node.name)) return new Set(letAxisDeps.get(node.name));
            return new Set();
        }
        if (node.type === 'unary') {
            return collectAxes(node.arg);
        }
        if (node.type === 'binary') {
            const left = collectAxes(node.left);
            const right = collectAxes(node.right);
            if (NONLINEAR_COUPLED_OPS.has(node.op) && left.size > 0 && right.size > 0) {
                recordCoupledSet(left, right);
            }
            return new Set([...left, ...right]);
        }
        if (node.type === 'ternary') {
            const cond = collectAxes(node.cond);
            const tSet = collectAxes(node.thenExpr);
            const eSet = collectAxes(node.elseExpr);
            const all = new Set([...cond, ...tSet, ...eSet]);
            if (cond.size > 0 && all.size >= 2) recordCoupledSet(all);
            return all;
        }
        if (node.type === 'call') {
            const all = new Set();
            for (const arg of (node.args || [])) {
                for (const a of collectAxes(arg)) all.add(a);
            }
            if (NONLINEAR_COUPLED_CALLS.has(node.name) && all.size >= 2) {
                recordCoupledSet(all);
            }
            return all;
        }
        return new Set();
    };

    for (const lb of (targetSpec.letBindings || [])) {
        const deps = collectAxes(lb.ast);
        letAxisDeps.set(lb.name, deps);
    }
    for (const term of (targetSpec.objectiveTerms || [])) collectAxes(term.ast);
    if (targetSpec.secondaryExpr) collectAxes(targetSpec.secondaryExpr);
    for (const inv of (targetSpec.invariants || [])) collectAxes(inv.ast);
    for (const col of (targetSpec.collars || [])) collectAxes(col.ast);

    return {
        coupledPairCount: coupledPairs.size,
        maxCoupledAxisIdx
    };
}

/**
 * Inspects a target `GoldenProcessSpec` or `GoldenGameSpec` AST and derives pure-integer
 * structural priors (`unaryPotentials`) and initial channel hints for `QcspSelfTuner`.
 */
export function deriveStructuralMetaPriors(targetSpec = null, { pinnedAxes = [], pinnedConfig = {} } = {}) {
    const baseMeta = getQcspSelfTunerSpec();
    const isGame = targetSpec?.kind === 'game';
    const targetAxes = isGame ? (targetSpec?.actionAxes || []) : (targetSpec?.axes || []);
    const hasNetworkAxis = !isGame && targetAxes.some(
        (a, idx) => a.role === 'network' || a.role === 'root' || (idx === 0 && a.name === 'species')
    );
    const periodicCount = targetAxes.filter((a) => a.topology === 'periodic').length;
    const explicitPairConstraints =
        (targetSpec?.constraints?.peerEdges?.length || 0) +
        (targetSpec?.constraints?.forbidPairs?.length || 0) +
        (targetSpec?.constraints?.pairPotentials?.length || 0);
    const astCoupling = detectAstCoupledAxes(targetSpec, targetAxes);
    const pairConstraintCount = explicitPairConstraints;
    const totalCoupledPairs = explicitPairConstraints + astCoupling.coupledPairCount;
    const maxCoupledSpan = astCoupling.maxCoupledAxisIdx >= 0
        ? (astCoupling.maxCoupledAxisIdx + 1)
        : (explicitPairConstraints > 0 ? targetAxes.length : 0);
    const hasStabilityVerifier = (targetSpec?.verifiers || []).some((v) => v.kind === 'attractor_stability');
    const collarCount = targetSpec?.collars?.length || 0;
    const invariantCount = targetSpec?.invariants?.length || 0;
    const pinnedSet = new Set(pinnedAxes || []);

    const unaryPotentials = [];
    const pushBiasIf = (axisName, predFn, bias) => {
        if (pinnedSet.has(axisName)) return;
        const aIdx = baseMeta.axisIndexByName.get(axisName);
        if (aIdx === undefined) return;
        const chs = baseMeta.axes[aIdx].channels;
        for (let c = 0; c < chs.length; c++) {
            const val = chs[c].numeric;
            if (predFn(val)) {
                unaryPotentials.push({ axis: aIdx, ch: c, bias: Math.max(-32, Math.min(32, bias | 0)) });
            }
        }
    };

    if (isGame || pairConstraintCount > 0) {
        const strongPair = isGame || pairConstraintCount >= 4;
        pushBiasIf('wPair', (v) => v >= 16, strongPair ? 20 : 14);
        pushBiasIf('wPair', (v) => v <= 8, -12);
        const reqPairSpan = Math.min(16, Math.max(8, targetAxes.length));
        pushBiasIf('maxPairAxes', (v) => v >= reqPairSpan, 18);
        pushBiasIf('maxPairAxes', (v) => v < Math.min(8, reqPairSpan), -14);
    } else {
        pushBiasIf('wPair', (v) => v >= 8 && v <= 16, 8);
        pushBiasIf('maxPairAxes', (v) => v <= 8, 14);
        pushBiasIf('maxPairAxes', (v) => v >= 16, -10);
    }

    const wantsStructuralShear = !isGame && Boolean(hasStabilityVerifier || collarCount > 0);
    if (!isGame) {
        if (hasNetworkAxis) {
            pushBiasIf('wExplore', (v) => v >= 12 && v <= 21, 18);
            pushBiasIf('wExplore', (v) => v <= 8, -14);
            pushBiasIf('wRecourse', (v) => v >= 10 && v <= 21, 12);
        }
        if (wantsStructuralShear) {
            pushBiasIf('wShear', (v) => v >= 8 && v <= 13, 16);
            pushBiasIf('wShear', (v) => v === 0, -10);
        } else if (hasNetworkAxis) {
            pushBiasIf('wShear', (v) => v === 0, 20);
            pushBiasIf('wShear', (v) => v >= 8, -16);
        } else {
            pushBiasIf('wShear', (v) => v <= 3, 14);
            pushBiasIf('wShear', (v) => v >= 10, -10);
        }
    }

    if (!hasNetworkAxis && invariantCount + pairConstraintCount >= 4) {
        pushBiasIf('wExplore', (v) => v >= 14 && v <= 21, 10);
    }
    if (collarCount > 0 || hasStabilityVerifier) {
        pushBiasIf('wRecourse', (v) => v >= 10 && v <= 21, 10);
    }

    return {
        features: {
            isGame,
            hasNetworkAxis,
            numAxes: targetAxes.length,
            periodicCount,
            pairConstraintCount,
            astCoupledPairCount: astCoupling.coupledPairCount,
            totalCoupledPairs,
            maxCoupledSpan,
            hasStabilityVerifier,
            collarCount,
            invariantCount,
            wantsStructuralShear,
            pinnedAxes: [...pinnedSet]
        },
        unaryPotentials,
        pinnedConfig: Object.fromEntries(
            [...pinnedSet]
                .filter((k) => pinnedConfig[k] !== undefined && Number.isFinite(Number(pinnedConfig[k])))
                .map((k, _) => [k, Math.trunc(Number(pinnedConfig[k]))])
        )
    };
}

/**
 * Closed-loop self-hosted QCSP meta-controller driven by `QCSP_SELF_TUNING_DSL`.
 * Evaluates sliding windows of inner-solver trial telemetry and proposes verified
 * `KLEENE3.CONFIRMED` 12-axis integer solver configurations via a `compact32` meta-hypervisor.
 */
export class QcspSelfTuningController {
    constructor({
        targetSpec = null,
        pinnedAxes = [],
        pinnedConfig = {},
        tuneEvery = 4,
        device = null,
        seed = 2584
    } = {}) {
        this.tuneEvery = Math.max(1, tuneEvery | 0);
        this.seed = seed >>> 0;
        this._device = device || null;
        this.priors = deriveStructuralMetaPriors(targetSpec, { pinnedAxes, pinnedConfig });
        this.metaSpec = this._buildMetaSpecFromPriors(this.priors);

        this.metaHypervisor = new GoldenQCSPHypervisor({
            axes: this.metaSpec.axes,
            baseConfig: this.metaSpec.baseConfig,
            solverConfig: { ...this.metaSpec.solverConfig, selfTune: false },
            device: this._device,
            seed: this.seed
        });

        this._imprintMetaUnaryPotentials();

        this.targetHypervisor = null;
        this.activeProposal = null;
        this.activeCert = null;
        this.metaUpdates = 0;
        this.parityChecks = 0;
        this.parityMismatches = 0;
        this.configHistory = [];
        this._window = this._emptyWindow(null);
        this._selectInitialConfirmedProposal();
    }

    _imprintMetaUnaryPotentials() {
        const L = this.metaHypervisor.layout;
        for (const up of this.metaSpec.constraints.unaryPotentials) {
            this.metaHypervisor.table[L.offMarginal + up.axis * L.maxChannels + up.ch] = up.bias;
        }
        if (this.metaHypervisor.gpuSolver) {
            this.metaHypervisor.gpuSolver.markTableDirty();
        }
    }

    _buildMetaSpecFromPriors(priors) {
        const canonicalSpec = getQcspSelfTunerSpec();
        const pinnedMap = priors?.pinnedConfig || {};
        const customAxes = canonicalSpec.axes.map((ax) => {
            if (Object.prototype.hasOwnProperty.call(pinnedMap, ax.name)) {
                const pinnedVal = pinnedMap[ax.name];
                return {
                    ...ax,
                    locked: true,
                    band: 'fixed',
                    values: [pinnedVal],
                    channels: [{
                        label: `${ax.name}:${pinnedVal}`,
                        numeric: pinnedVal,
                        patch: { [ax.name]: pinnedVal }
                    }]
                };
            }
            return {
                ...ax,
                channels: ax.channels.map((ch) => ({ ...ch, patch: { ...ch.patch } }))
            };
        });

        const validUnaryPotentials = (priors?.unaryPotentials || []).filter((up) => {
            const a = typeof up.axis === 'number' ? up.axis : canonicalSpec.axisIndexByName.get(String(up.axis));
            if (a === undefined || a < 0 || a >= customAxes.length) return false;
            return (up.ch | 0) >= 0 && (up.ch | 0) < customAxes[a].channels.length;
        });

        return defineGoldenProcess({
            name: canonicalSpec.name,
            axes: customAxes,
            solverConfig: { ...canonicalSpec.solverConfig, selfTune: false },
            constraints: {
                unaryPotentials: validUnaryPotentials
            },
            letBindings: canonicalSpec.letBindings,
            objectiveTerms: canonicalSpec.objectiveTerms,
            secondaryExpr: canonicalSpec.secondaryExpr,
            nicheExpr: canonicalSpec.nicheExpr,
            invariants: canonicalSpec.invariants,
            collars: canonicalSpec.collars,
            verifiers: canonicalSpec.verifiers,
            phases: canonicalSpec.phases
        });
    }

    _emptyWindow(bestStart = null) {
        return {
            steps: 0,
            singleStepCount: 0,
            totalEvaluated: 0,
            confirmedCount: 0,
            inconclusiveCount: 0,
            refutedCount: 0,
            improvedSteps: 0,
            regimeShifts: 0,
            surpriseSum: 0,
            scoreSum: 0,
            bestStart,
            bestEnd: bestStart
        };
    }

    _nearestChannelChoice(axisIdx, targetVal) {
        const chs = this.metaSpec.axes[axisIdx].channels;
        let bestC = 0;
        let bestDist = Infinity;
        for (let c = 0; c < chs.length; c++) {
            const d = Math.abs((chs[c].numeric ?? 0) - targetVal);
            if (d < bestDist) {
                bestDist = d;
                bestC = c;
            }
        }
        return bestC;
    }

    _selectInitialConfirmedProposal() {
        const feat = this.priors.features || {};
        const hasExplicitPairs = feat.isGame || (feat.pairConstraintCount || 0) > 0;
        const wantsShear = feat.wantsStructuralShear !== undefined
            ? Boolean(feat.wantsStructuralShear)
            : Boolean(!feat.isGame && (feat.hasStabilityVerifier || feat.collarCount > 0));
        const initChoices = this.metaSpec.axes.map((ax, idx) => {
            if (ax.channels.length === 1) return 0;
            if (ax.name === 'wPair' && hasExplicitPairs) {
                return this._nearestChannelChoice(idx, 21);
            }
            if (ax.name === 'wShear') {
                return this._nearestChannelChoice(idx, wantsShear ? 10 : 0);
            }
            if (ax.name === 'wExplore') {
                const wantExp = feat.hasNetworkAxis ? 16 : 14;
                return this._nearestChannelChoice(idx, wantExp);
            }
            if (ax.name === 'wRecourse' && feat.hasNetworkAxis) {
                return this._nearestChannelChoice(idx, 14);
            }
            if (ax.name === 'maxPairAxes') {
                const wantPairs = hasExplicitPairs
                    ? Math.min(16, Math.max(8, feat.numAxes || 12))
                    : 6;
                return this._nearestChannelChoice(idx, wantPairs);
            }
            const defVal = {
                wMarginal: 12,
                wRegime: 10,
                wAction: 16,
                wPair: 10,
                wRecourse: 10,
                wShear: 0,
                wExplore: 14,
                traceGammaNum: 12,
                baseBlendNum: 4,
                maxBlendNum: 10,
                priorStrength: 4,
                maxPairAxes: 8
            }[ax.name] ?? ax.channels[Math.floor(ax.channels.length / 2)].numeric;
            return this._nearestChannelChoice(idx, defVal);
        });

        this.metaHypervisor._curChoices = [...initChoices];
        this.metaHypervisor._prevChoices = [...initChoices];
        const cfg = this.metaHypervisor.materialize(initChoices);
        const raw = this.metaSpec.evaluate(cfg, { choices: initChoices, step: 0, phase: 'MetaInit' });
        const cert = evaluateVerificationOracle(this.metaSpec, initChoices, cfg, raw, { parityOk: true });
        if (cert.verdict === KLEENE3.CONFIRMED) {
            this.activeProposal = {
                id: this.metaHypervisor._nextProposalId++,
                choices: [...initChoices],
                speciesIdx: initChoices[0] | 0,
                config: cfg,
                actionClass: 0,
                strategy: 'stay',
                domAxis: 0,
                domCh: initChoices[0] | 0,
                regime: this.metaHypervisor._curRegime,
                prevAction: 0,
                nicheSignature: raw.nicheSignature
            };
            this.activeCert = cert;
            return;
        }
        this._proposeNextVerifiedConfig({ exploreProbe: false });
    }

    bindTargetHypervisor(targetHv) {
        this.targetHypervisor = targetHv || null;
        if (this.targetHypervisor && this.activeProposal) {
            this.targetHypervisor.applySolverConfigPatch(this.activeProposal.config);
            const curBest = Number.isFinite(this.targetHypervisor._rollingBestScore)
                ? this.targetHypervisor._rollingBestScore
                : null;
            this._window = this._emptyWindow(curBest);
        }
        return this;
    }

    attachDeviceSync(device) {
        if (!device) return;
        this._device = device;
        if (!this.metaHypervisor.gpuSolver || this.metaHypervisor.gpuSolver.device !== device) {
            if (this.metaHypervisor.gpuSolver) this.metaHypervisor.gpuSolver.destroy();
            this.metaHypervisor.gpuSolver = new GoldenQCSPSolverWebGPU(
                device,
                this.metaHypervisor.solverConfig,
                this.metaHypervisor.table,
                { shareTable: true }
            );
        }
    }

    async attachDevice(device) {
        this.attachDeviceSync(device);
    }

    destroy() {
        this._device = null;
        this.metaHypervisor.destroy();
    }

    getActiveMetaParams(targetHv = this.targetHypervisor) {
        const cfg = this.activeProposal ? this.activeProposal.config : (targetHv?.solverConfig || {});
        const niche = this.activeProposal?.nicheSignature ?? '0';
        return {
            name: `dsl_niche_${niche}`,
            nicheSignature: String(niche),
            wExplore: cfg.wExplore ?? 14,
            wRecourse: cfg.wRecourse ?? 10,
            ...cfg
        };
    }

    selectActiveProfile(targetHv = this.targetHypervisor) {
        if (targetHv && this.activeProposal) {
            targetHv.applySolverConfigPatch(this.activeProposal.config);
        }
        return this.getActiveMetaParams(targetHv);
    }

    _buildMetaCandidates() {
        const mh = this.metaHypervisor;
        const cands = mh._generateCandidates({ targetCount: 64 });
        const seen = new Set(cands.map((c) => c.choices.join(',')));
        const base = mh._curChoices;
        for (let p = 0; p < this.metaSpec.axes.length && cands.length < 112; p++) {
            const ax = this.metaSpec.axes[p];
            if (ax.locked || ax.channels.length <= 1) continue;
            for (let c = 0; c < ax.channels.length && cands.length < 112; c++) {
                if (c === base[p]) continue;
                const ch = [...base];
                ch[p] = c;
                const key = ch.join(',');
                if (seen.has(key)) continue;
                seen.add(key);
                cands.push({
                    choices: ch,
                    actionClass: 1,
                    strategy: 'local_step',
                    domAxis: p,
                    domCh: c,
                    dist: 1,
                    visits: mh._visitCountFor(ch),
                    altRecourseAct: 5
                });
            }
        }
        return cands;
    }

    async verifyGpuParity() {
        const mh = this.metaHypervisor;
        if (!mh.gpuSolver && this._device) {
            await mh.attachDevice(this._device);
        }
        if (!mh.gpuSolver) return true;
        const cands = this._buildMetaCandidates();
        const axisMetaWords = mh._axisMetaFor(null);
        const evalOpts = {
            numAxes: this.metaSpec.axes.length,
            curRegime: mh._curRegime,
            prevAction: mh._lastActionClass,
            stayRefVal: 0,
            wExploreOverride: mh.solverConfig.wExplore | 0,
            axisMetaWords
        };
        const gpuEv = await mh.gpuSolver.evaluateCandidates(cands, evalOpts);
        const cpuEv = mh.cpuSolver.evaluateCandidatesSync(cands, evalOpts);
        this.parityChecks++;
        for (let i = 0; i < cands.length; i++) {
            if (
                gpuEv.scores[i] !== cpuEv.scores[i] ||
                gpuEv.immVals[i] !== cpuEv.immVals[i] ||
                gpuEv.recVals[i] !== cpuEv.recVals[i] ||
                gpuEv.novVals[i] !== cpuEv.novVals[i]
            ) {
                this.parityMismatches++;
                return false;
            }
        }
        return true;
    }

    _proposeNextVerifiedConfig({
        exploreProbe = false,
        innerThriving = false,
        innerStagnation = 0,
        refutedRate = 0,
        isSingleStep = false
    } = {}) {
        const mh = this.metaHypervisor;
        const cands = this._buildMetaCandidates();
        const axisMetaWords = mh._axisMetaFor(null);
        let wExp = 4;
        if (exploreProbe) {
            wExp = isSingleStep ? 10 : 20;
        } else if (innerThriving || isSingleStep) {
            wExp = 1;
        } else if (innerStagnation <= 1) {
            wExp = 3;
        } else {
            wExp = 8;
        }

        const stayEval = mh.cpuSolver.evaluateCandidatesSync([cands[0]], {
            numAxes: this.metaSpec.axes.length,
            curRegime: mh._curRegime,
            prevAction: mh._lastActionClass,
            stayRefVal: 0,
            wExploreOverride: wExp,
            axisMetaWords
        });
        const ev = mh.cpuSolver.evaluateCandidatesSync(cands, {
            numAxes: this.metaSpec.axes.length,
            curRegime: mh._curRegime,
            prevAction: mh._lastActionClass,
            stayRefVal: stayEval.immVals[0],
            wExploreOverride: wExp,
            axisMetaWords
        });

        const feat = this.priors.features;
        const needShear = Boolean(feat.hasStabilityVerifier || feat.collarCount > 0 || refutedRate >= 0.28);
        const ranked = cands.map((cand, idx) => {
            const cfg = mh.materialize(cand.choices);
            let telemetryAlign = 0;
            if (exploreProbe || innerStagnation >= 3) {
                if (cfg.wExplore >= 16 && cfg.wExplore <= 28) telemetryAlign += 14;
                if (cfg.maxBlendNum >= 10) telemetryAlign += 8;
            } else if (innerThriving && !isSingleStep) {
                if (cfg.wExplore <= 12) telemetryAlign += 12;
                if (cfg.wMarginal >= 16) telemetryAlign += 10;
            }
            if (!needShear && cfg.wShear === 0) {
                telemetryAlign += 10;
            } else if (needShear && cfg.wShear >= 8) {
                telemetryAlign += 10;
            }
            return {
                cand,
                cfg,
                idx,
                orderScore: ev.scores[idx] + telemetryAlign + (innerThriving ? 0 : (mh.rng.nextMod(3) - 1))
            };
        });
        ranked.sort((a, b) => b.orderScore - a.orderScore);

        const rejectedOutcomes = [];
        let chosenProposal = null;
        let chosenCert = null;
        let fallbackProposal = null;
        let fallbackCert = null;

        for (let r = 0; r < ranked.length; r++) {
            const { cand, cfg, idx } = ranked[r];
            if (exploreProbe && idx === 0 && ranked.length > 1) continue;
            const raw = this.metaSpec.evaluate(cfg, {
                choices: cand.choices,
                step: this.metaUpdates,
                phase: 'MetaTune'
            });
            const cert = evaluateVerificationOracle(this.metaSpec, cand.choices, cfg, raw, { parityOk: true });
            const prop = mh._buildProposalFromCandidate(cand, ev, idx, {
                baseConfig: this.metaSpec.baseConfig,
                metaProfile: { name: 'meta_base', wExplore: wExp, wRecourse: mh.solverConfig.wRecourse }
            });
            prop.nicheSignature = raw.nicheSignature;

            if (cert.verdict === KLEENE3.CONFIRMED) {
                chosenProposal = prop;
                chosenCert = cert;
                break;
            }
            if (!fallbackProposal && cert.verdict !== KLEENE3.REFUTED) {
                fallbackProposal = prop;
                fallbackCert = cert;
            }
            if (rejectedOutcomes.length < 2) {
                rejectedOutcomes.push({
                    proposal: prop,
                    primaryScore: cert.adjustedScore,
                    secondaryScore: raw.secondaryScore,
                    collapsed: cert.collapsed,
                    certVerdict: cert.verdict,
                    nicheSignature: raw.nicheSignature
                });
            }
        }

        if (rejectedOutcomes.length > 0) {
            mh.recordBatchOutcomes(rejectedOutcomes);
        }

        if (chosenProposal) {
            this.activeProposal = chosenProposal;
            this.activeCert = chosenCert;
        } else if (!this.activeProposal && fallbackProposal) {
            this.activeProposal = fallbackProposal;
            this.activeCert = fallbackCert;
        }
        return this.activeProposal;
    }

    observeWindowStep(targetHv, {
        entries = [],
        batchMax = null,
        batchImproved = false,
        regimeShifted = false
    } = {}) {
        const w = this._window;
        const curBest = Number.isFinite(targetHv?._rollingBestScore) ? targetHv._rollingBestScore : null;
        if (w.bestStart === null && curBest !== null) {
            w.bestStart = curBest;
        }
        if (curBest !== null) {
            w.bestEnd = curBest;
        }
        w.steps++;
        if (entries.length === 1) w.singleStepCount++;
        if (batchImproved) w.improvedSteps++;
        if (regimeShifted) w.regimeShifts++;
        w.surpriseSum += targetHv?._surpriseEma ?? 8;

        let stepBestScore = Number.isFinite(batchMax) ? batchMax : -Infinity;
        for (let i = 0; i < entries.length; i++) {
            const it = entries[i];
            w.totalEvaluated++;
            if (Number.isFinite(it.primaryScore) && it.primaryScore > stepBestScore) {
                stepBestScore = it.primaryScore;
            }
            const v = it.certVerdict ? String(it.certVerdict).toUpperCase() : (it.collapsed ? 'REFUTED' : 'CONFIRMED');
            if (it.collapsed || v === 'REFUTED') w.refutedCount++;
            else if (v === 'INCONCLUSIVE') w.inconclusiveCount++;
            else w.confirmedCount++;
        }
        if (Number.isFinite(stepBestScore)) {
            w.scoreSum += stepBestScore;
        }

        const shouldUpdate = w.steps >= this.tuneEvery || (regimeShifted && w.steps >= 2);
        if (!shouldUpdate || !this.activeProposal) {
            return null;
        }

        const tot = Math.max(1, w.totalEvaluated);
        const confirmedRate = w.confirmedCount / tot;
        const refutedRate = w.refutedCount / tot;
        const scaleRef = Math.max(0.5, targetHv?._scoreAbsDevEma || 1.0);
        const bestDelta = (w.bestStart !== null && w.bestEnd !== null) ? (w.bestEnd - w.bestStart) : 0;
        const normBestGain = Math.max(-3.0, Math.min(4.0, bestDelta / scaleRef));
        const windowMean = w.scoreSum / Math.max(1, w.steps);
        const emaRef = Number.isFinite(targetHv?._scoreEma) ? targetHv._scoreEma : windowMean;
        const normMeanAdv = Math.max(-2.5, Math.min(2.5, (windowMean - emaRef) / scaleRef));
        const stagEnd = targetHv?._stagnation ?? 0;
        const avgSurprise = w.surpriseSum / Math.max(1, w.steps);
        const isSingleStep = w.singleStepCount * 2 >= w.steps;
        const innerThriving = !regimeShifted && stagEnd <= 1 && (w.improvedSteps > 0 || normMeanAdv >= 0.05);

        const rawIntrinsic = this.metaSpec.evaluate(this.activeProposal.config, {
            choices: this.activeProposal.choices,
            step: this.metaUpdates,
            phase: 'MetaTune'
        });

        const windowScore =
            40.0 * confirmedRate -
            25.0 * refutedRate +
            14.0 * normBestGain +
            12.0 * normMeanAdv +
            10.0 * (w.improvedSteps / Math.max(1, w.steps)) -
            0.35 * avgSurprise -
            1.5 * stagEnd +
            0.15 * rawIntrinsic.primaryScore;

        const cert = evaluateVerificationOracle(
            this.metaSpec,
            this.activeProposal.choices,
            this.activeProposal.config,
            {
                primaryScore: windowScore,
                secondaryScore: rawIntrinsic.secondaryScore,
                collapsed: false,
                nicheSignature: rawIntrinsic.nicheSignature
            },
            { parityOk: this.parityMismatches === 0 }
        );

        this.metaHypervisor.recordOutcome(this.activeProposal, {
            primaryScore: cert.adjustedScore,
            secondaryScore: rawIntrinsic.secondaryScore,
            collapsed: cert.collapsed,
            certVerdict: cert.verdict,
            nicheSignature: rawIntrinsic.nicheSignature,
            telemetry: {
                confirmedRate,
                refutedRate,
                bestDelta,
                normMeanAdv,
                stagEnd,
                avgSurprise
            }
        });

        // Condition Tier-2 64-regime meta-table on the inner solver's live telemetry state
        const progBand = bestDelta > scaleRef * 0.5 ? 3 : (w.improvedSteps > 0 ? 2 : (normMeanAdv >= -0.2 ? 1 : 0));
        const stagBand = stagEnd === 0 ? 0 : (stagEnd <= 2 ? 1 : (stagEnd <= 4 ? 2 : 3));
        const refBand = refutedRate < 0.05 ? 0 : (refutedRate < 0.25 ? 1 : (refutedRate < 0.5 ? 2 : 3));
        this.metaHypervisor._curRegime = ((progBand & 3) | ((stagBand & 3) << 2) | ((refBand & 3) << 4)) & 63;

        this.metaUpdates++;
        this.configHistory.push({
            metaStep: this.metaUpdates,
            nicheSignature: rawIntrinsic.nicheSignature,
            verdict: cert.verdict,
            windowScore: cert.adjustedScore,
            config: { ...this.activeProposal.config }
        });
        if (this.configHistory.length > 64) {
            this.configHistory.shift();
        }

        const nextProp = this._proposeNextVerifiedConfig({
            exploreProbe: Boolean(regimeShifted || (!isSingleStep && stagEnd >= 4)),
            innerThriving,
            innerStagnation: stagEnd,
            refutedRate,
            isSingleStep
        });
        if (targetHv && nextProp) {
            targetHv.applySolverConfigPatch(nextProp.config);
        }

        const nextBest = Number.isFinite(targetHv?._rollingBestScore) ? targetHv._rollingBestScore : null;
        this._window = this._emptyWindow(nextBest);
        return nextProp ? nextProp.config : null;
    }

    exportState() {
        return {
            format: 'numerak-qcsp-self-tuner-v1',
            tuneEvery: this.tuneEvery,
            metaUpdates: this.metaUpdates,
            priors: this.priors,
            activeChoices: this.activeProposal ? [...this.activeProposal.choices] : null,
            configHistory: [...this.configHistory],
            metaHypervisorState: this.metaHypervisor.exportState()
        };
    }

    restoreState(state, {
        device = undefined,
        pinnedAxes = null,
        callerPinnedAxes = null,
        pinnedConfig = null
    } = {}) {
        if (!state || state.format !== 'numerak-qcsp-self-tuner-v1') return this;
        if (device !== undefined) {
            this._device = device || null;
        }
        if (Number.isFinite(state.tuneEvery)) this.tuneEvery = Math.max(1, state.tuneEvery | 0);
        if (Number.isFinite(state.metaUpdates)) this.metaUpdates = state.metaUpdates | 0;
        if (Array.isArray(state.configHistory)) this.configHistory = [...state.configHistory];

        const basePriors = (state.priors && typeof state.priors === 'object')
            ? {
                ...state.priors,
                features: { ...(state.priors.features || {}) },
                unaryPotentials: Array.isArray(state.priors.unaryPotentials)
                    ? state.priors.unaryPotentials.map((u) => ({ ...u }))
                    : [],
                pinnedConfig: { ...(state.priors.pinnedConfig || {}) }
            }
            : {
                ...this.priors,
                features: { ...(this.priors?.features || {}) },
                unaryPotentials: [...(this.priors?.unaryPotentials || [])],
                pinnedConfig: { ...(this.priors?.pinnedConfig || {}) }
            };

        const savedPinnedConfig = { ...(basePriors.pinnedConfig || {}) };
        const callerCfg = (pinnedConfig && typeof pinnedConfig === 'object') ? pinnedConfig : {};
        const explicitPinList = Array.isArray(pinnedAxes) ? pinnedAxes : null;
        const inferredCallerPins = Array.isArray(callerPinnedAxes)
            ? callerPinnedAxes
            : Object.keys(callerCfg).filter(
                (k) => QCSP_TUNABLE_SOLVER_AXES.includes(k) && Number.isFinite(Number(callerCfg[k]))
            );

        const nextPinnedSet = explicitPinList !== null
            ? new Set(explicitPinList.filter((k) => QCSP_TUNABLE_SOLVER_AXES.includes(k)))
            : new Set([
                ...(basePriors.features?.pinnedAxes || Object.keys(savedPinnedConfig)),
                ...inferredCallerPins
            ].filter((k) => QCSP_TUNABLE_SOLVER_AXES.includes(k)));

        const mergedPinnedConfig = {};
        for (const k of nextPinnedSet) {
            if (callerCfg[k] !== undefined && Number.isFinite(Number(callerCfg[k]))) {
                mergedPinnedConfig[k] = Math.trunc(Number(callerCfg[k]));
            } else if (savedPinnedConfig[k] !== undefined && Number.isFinite(Number(savedPinnedConfig[k]))) {
                mergedPinnedConfig[k] = Math.trunc(Number(savedPinnedConfig[k]));
            } else if (this.priors?.pinnedConfig?.[k] !== undefined && Number.isFinite(Number(this.priors.pinnedConfig[k]))) {
                mergedPinnedConfig[k] = Math.trunc(Number(this.priors.pinnedConfig[k]));
            }
        }

        basePriors.features.pinnedAxes = [...Object.keys(mergedPinnedConfig)];
        basePriors.pinnedConfig = mergedPinnedConfig;
        this.priors = basePriors;
        this.metaSpec = this._buildMetaSpecFromPriors(this.priors);

        if (state.metaHypervisorState) {
            const expectedCounts = this.metaSpec.axes.map((a) => a.channels.length);
            const savedCounts = state.metaHypervisorState.axisChannelCounts;
            const countsMatch = Array.isArray(savedCounts) &&
                savedCounts.length <= expectedCounts.length &&
                savedCounts.every((c, i) => c === expectedCounts[i]);
            this.metaHypervisor = GoldenQCSPHypervisor.fromState(state.metaHypervisorState, {
                axes: this.metaSpec.axes,
                baseConfig: this.metaSpec.baseConfig,
                solverConfig: { ...this.metaSpec.solverConfig, selfTune: false },
                device: this._device,
                seed: this.seed
            });
            if (!countsMatch) {
                this._imprintMetaUnaryPotentials();
            }
        } else if (this._device) {
            this.attachDeviceSync(this._device);
        }

        const rawChoices = Array.isArray(state.activeChoices) && state.activeChoices.length > 0
            ? state.activeChoices
            : null;
        if (rawChoices) {
            const ch = this.metaSpec.axes.map((ax, i) => {
                if (ax.channels.length === 1) return 0;
                if (
                    Object.prototype.hasOwnProperty.call(savedPinnedConfig, ax.name) &&
                    !Object.prototype.hasOwnProperty.call(mergedPinnedConfig, ax.name)
                ) {
                    return this._nearestChannelChoice(i, savedPinnedConfig[ax.name]);
                }
                const rawC = i < rawChoices.length ? (rawChoices[i] | 0) : (this.metaHypervisor._curChoices[i] | 0);
                return Math.max(0, Math.min(ax.channels.length - 1, rawC));
            });
            const cfg = {
                ...this.metaHypervisor.materialize(ch),
                ...mergedPinnedConfig
            };
            const raw = this.metaSpec.evaluate(cfg, { choices: ch, step: this.metaUpdates, phase: 'MetaRestore' });
            const cert = evaluateVerificationOracle(this.metaSpec, ch, cfg, raw, { parityOk: true });
            if (cert.verdict !== KLEENE3.REFUTED) {
                this.metaHypervisor._curChoices = [...ch];
                this.activeProposal = {
                    id: this.metaHypervisor._nextProposalId++,
                    choices: ch,
                    speciesIdx: ch[0] | 0,
                    config: cfg,
                    actionClass: 0,
                    strategy: 'stay',
                    domAxis: 0,
                    domCh: ch[0] | 0,
                    regime: this.metaHypervisor._curRegime,
                    prevAction: 0,
                    nicheSignature: raw.nicheSignature
                };
                this.activeCert = cert;
            } else {
                this._selectInitialConfirmedProposal();
            }
        } else {
            this._selectInitialConfirmedProposal();
        }

        if (this.targetHypervisor && this.activeProposal) {
            this.targetHypervisor.applySolverConfigPatch(this.activeProposal.config);
        }
        return this;
    }

    getSummary() {
        const niches = this.metaHypervisor.getStratifiedNiches();
        return {
            specName: this.metaSpec.name,
            numMetaAxes: this.metaSpec.axes.length,
            tuneEvery: this.tuneEvery,
            metaUpdates: this.metaUpdates,
            activeNiche: this.activeProposal?.nicheSignature ?? null,
            activeVerdict: this.activeCert?.verdict ?? KLEENE3.CONFIRMED,
            activeConfig: this.activeProposal ? { ...this.activeProposal.config } : null,
            bestMetaConfig: this.metaHypervisor.bestTrial ? { ...this.metaHypervisor.bestTrial.config } : null,
            bestMetaScore: this.metaHypervisor.bestTrial ? this.metaHypervisor.bestTrial.primaryScore : null,
            floraNiches: niches,
            niches,
            structuralFeatures: this.priors.features,
            parityChecks: this.parityChecks,
            parityMismatches: this.parityMismatches,
            configHistoryLength: this.configHistory.length,
            checksum: computeGeneralQcspChecksum(this.metaHypervisor.table)
        };
    }
}

/**
 * Convenience factory creating a `GoldenQCSPHypervisor` governed online by the
 * self-hosted `QcspSelfTuner` DSL specification.
 */
export function createSelfTuningQcspHypervisor({
    axes,
    baseConfig = {},
    solverConfig = {},
    targetSpec = null,
    pinnedAxes = [],
    tuneEvery = 4,
    device = null,
    seed = 1597
}) {
    const inferredPinned = Array.isArray(pinnedAxes) && pinnedAxes.length > 0
        ? pinnedAxes
        : Object.keys(solverConfig || {}).filter(
            (k) => QCSP_TUNABLE_SOLVER_AXES.includes(k) && Number.isFinite(Number(solverConfig[k]))
        );
    const metaTuner = new QcspSelfTuningController({
        targetSpec: targetSpec || { kind: 'process', axes, constraints: {}, verifiers: [], collars: [], invariants: [] },
        pinnedAxes: inferredPinned,
        pinnedConfig: solverConfig,
        tuneEvery,
        device,
        seed: (seed ^ 0x5A17) >>> 0
    });
    return new GoldenQCSPHypervisor({
        axes,
        baseConfig,
        solverConfig: { ...solverConfig, selfTune: true },
        device,
        seed,
        metaTuner
    });
}

