/**
 * GoldenDslBytecodeWebGPU — Pure-Integer Q43.20 + GLOAT16_UNIFORM_252 WebGPU Bytecode VM
 * & In-Place Dynamic-Range Window Adapter (`qcsp_dsl_bytecode_eval`, `qcsp_adapt_dynamic_range`).
 *
 * Moves compiled GoldenProcess DSL expression evaluation (`let`, `term`/`objective`, `secondary`),
 * algebraic `invariant` & `collar` checks, continuous invariant violation distance, structural
 * verifiers (`csp_collision`, `non_crossing`, `VO7` `attractor_stability` 2P-neighbor sweeps),
 * and Theorem-1 `dynamic_range` / `int_dynamic_range` `[lo, hi]` window updates + Tier-1 marginal
 * remapping directly onto WebGPU with zero `f32`, zero hardware division, zero shader recompilation
 * across dynamic-range shifts, and bit-exact (`0`-ULP) parity against the BigInt CPU mirror.
 */

import { QCSP_GEN_EXT_MAX_AXES, QCSP_GEN_EXT_MAX_CHANNELS } from './GoldenQCSPSolver.js';
import { KLEENE3 } from './GoldenCapabilities.js';

// ---------------------------------------------------------------------------
// 1. Exact Q43.20 Fixed-Point & GLOAT16_UNIFORM_252 Constants (2-Limb MWN i64)
// ---------------------------------------------------------------------------

export const DSL_Q20_SHIFT = 20n;
export const DSL_Q20_ONE = 1048576n; // 2^20
export const DSL_Q20_HALF = 524288n; // 0.5 * 2^20
export const DSL_MAX_Q20_POS = (1n << 62n) - 1n; // 0x3FFFFFFF_FFFFFFFF
export const DSL_MAX_BOUND_Q20 = (1n << 40n) * DSL_Q20_ONE; // +-1.099e12 clamp for +/-Infinity hardBounds

// Fundamental Golden & trigonometric Q20 constants (PHI_Q20 === DSL_Q20_ONE + INV_PHI_Q20)
export const PHI_Q20 = 1696631n;          // round(phi * 2^20)
export const INV_PHI_Q20 = 648055n;       // round((1/phi) * 2^20)
export const LN_PHI_Q20 = 504589n;        // round(ln(phi) * 2^20)
export const PI_Q20 = 3294199n;           // round(pi * 2^20)
export const TWO_PI_Q20 = 6588397n;       // round(2*pi * 2^20)
export const HALF_PI_Q20 = 1647099n;      // round((pi/2) * 2^20)
export const GOLDEN_ANGLE_Q20 = 2516535n; // round(2*pi/phi^2 * 2^20)

// Chebyshev/Taylor even cosine coefficients on [0, pi/2] in Q20:
// cos(z) ~ 1 - z^2 * (1/2! - z^2 * (1/4! - z^2 * (1/6! - z^2 / 8!)))
const COS_C2_Q20 = 524288n; // round(2^20 / 2)
const COS_C4_Q20 = 43691n;  // round(2^20 / 24)
const COS_C6_Q20 = 1456n;   // round(2^20 / 720)
const COS_C8_Q20 = 26n;     // round(2^20 / 40320)

const GLOG_Q12_TWO_BIG = 5900n;

export const DSL_MAX_REGS = 128;
export const DSL_OUT_WORDS_PER_CAND = 8;
export const DSL_ADAPT_WORDS_PER_AXIS = 10;

// Bytecode Opcodes (4 x u32 per instruction: [op, dst, srcA, srcB])
export const DSL_OP = Object.freeze({
    NOP: 0,
    LOAD_CONST: 1,
    MOV: 2,
    LOAD_CH_IDX: 3,
    LOAD_STEP: 4,
    NEG: 5,
    NOT: 6,
    ADD: 7,
    SUB: 8,
    MUL: 9,
    DIV: 10,
    MOD: 11,
    POW: 12,
    EQ: 13,
    NE: 14,
    LT: 15,
    LE: 16,
    GT: 17,
    GE: 18,
    AND: 19,
    OR: 20,
    JZ: 21,
    JNZ: 22,
    JMP: 23,
    ABS: 24,
    MIN: 25,
    MAX: 26,
    FLOOR: 27,
    CEIL: 28,
    ROUND: 29,
    SQRT: 30,
    COS: 31,
    SIN: 32,
    TANH: 33,
    EXP: 34,
    LOG: 35,
    GEXP: 36,
    GLOG: 37,
    PSIG: 38,
    GSINH: 39,
    SIGMAG: 40,
    BIT_XOR: 41,
    BIT_AND: 42,
    BIT_OR: 43,
    CYC_DIST3: 44,
    ADD_OBJ: 45,
    SET_SEC: 46,
    CHECK_INV: 47,
    ADD_VIOL: 48,
    CHECK_COLLAR: 49,
    HALT: 50
});

export const DSL_VERDICT_CODE = Object.freeze({
    REFUTED: 0,
    INCONCLUSIVE: 1,
    CONFIRMED: 2
});

export function verdictCodeToKleene3(code) {
    if (code === DSL_VERDICT_CODE.CONFIRMED) return KLEENE3.CONFIRMED;
    if (code === DSL_VERDICT_CODE.INCONCLUSIVE) return KLEENE3.INCONCLUSIVE;
    return KLEENE3.REFUTED;
}

export function numberToQ20BigInt(val) {
    if (typeof val === 'boolean') return val ? DSL_Q20_ONE : 0n;
    const n = Number(val);
    if (!Number.isFinite(n)) {
        if (n > 0) return DSL_MAX_BOUND_Q20;
        if (n < 0) return -DSL_MAX_BOUND_Q20;
        return 0n;
    }
    const scaled = Math.round(n * 1048576);
    if (!Number.isFinite(scaled) || Math.abs(scaled) >= Number(DSL_MAX_Q20_POS)) {
        return n >= 0 ? DSL_MAX_Q20_POS : -DSL_MAX_Q20_POS;
    }
    const b = BigInt(scaled);
    if (b > DSL_MAX_Q20_POS) return DSL_MAX_Q20_POS;
    if (b < -DSL_MAX_Q20_POS) return -DSL_MAX_Q20_POS;
    return b;
}

export function q20BigIntToNumber(q) {
    return Number(q) / 1048576;
}

export function packQ20ToU32Pair(q, arr, offset) {
    const u = BigInt.asUintN(64, q);
    arr[offset] = Number(u & 0xFFFFFFFFn) >>> 0;
    arr[offset + 1] = Number((u >> 32n) & 0xFFFFFFFFn) >>> 0;
}

export function unpackU32PairToQ20(arr, offset) {
    const lo = BigInt(arr[offset] >>> 0);
    const hi = BigInt(arr[offset + 1] >>> 0);
    return BigInt.asIntN(64, lo | (hi << 32n));
}

// ---------------------------------------------------------------------------
// 2. Bit-Exact Pure-Integer Q43.20 ALU (CPU Mirror of WGSL 2-Limb MWN ALU)
// ---------------------------------------------------------------------------

function clampQ20(x) {
    const s = BigInt.asIntN(64, x);
    if (s > DSL_MAX_Q20_POS) return DSL_MAX_Q20_POS;
    if (s < -DSL_MAX_Q20_POS) return -DSL_MAX_Q20_POS;
    return s;
}

function q20Add(a, b) {
    return clampQ20(a + b);
}

function q20Sub(a, b) {
    return clampQ20(a - b);
}

function q20Neg(a) {
    return clampQ20(-a);
}

function q20Abs(a) {
    return a < 0n ? clampQ20(-a) : a;
}

function q20Mul(a, b) {
    if (a === 0n || b === 0n) return 0n;
    const neg = (a < 0n) !== (b < 0n);
    const ua = a < 0n ? -a : a;
    const ub = b < 0n ? -b : b;
    const prod = (ua * ub) >> 20n;
    const mag = prod > DSL_MAX_Q20_POS ? DSL_MAX_Q20_POS : prod;
    return neg ? -mag : mag;
}

function q20Div(a, b) {
    if (a === 0n || b === 0n) return 0n;
    const neg = (a < 0n) !== (b < 0n);
    const ua = a < 0n ? -a : a;
    const ub = b < 0n ? -b : b;
    const quot = (ua << 20n) / ub;
    const mag = quot > DSL_MAX_Q20_POS ? DSL_MAX_Q20_POS : quot;
    return neg ? -mag : mag;
}

function q20Mod(a, b) {
    if (a === 0n || b === 0n) return 0n;
    const neg = a < 0n;
    const ua = a < 0n ? -a : a;
    const ub = b < 0n ? -b : b;
    const rem = ua % ub;
    return neg ? -rem : rem;
}

function q20Floor(a) {
    const u = BigInt.asUintN(64, a);
    return BigInt.asIntN(64, u & 0xFFFFFFFFFFF00000n);
}

function q20Ceil(a) {
    return q20Neg(q20Floor(q20Neg(a)));
}

function q20Round(a) {
    return q20Floor(q20Add(a, DSL_Q20_HALF));
}

function q20ToI32Trunc(a) {
    const mag = a < 0n ? ((-a) >> 20n) : (a >> 20n);
    const clamped = mag > 0x7FFFFFFFn ? 0x7FFFFFFFn : mag;
    const signed = a < 0n ? -clamped : clamped;
    return Number(signed) | 0;
}

function q20Sqrt(a) {
    if (a <= 0n) return 0n;
    const target = a << 20n; // up to 82 bits -> result fits in 41 bits
    let rem = 0n;
    let root = 0n;
    for (let i = 41; i >= 0; i--) {
        const shift = BigInt(i * 2);
        const twoBits = (target >> shift) & 3n;
        rem = (rem << 2n) | twoBits;
        const cand = (root << 2n) | 1n;
        if (rem >= cand) {
            rem -= cand;
            root = (root << 1n) | 1n;
        } else {
            root = root << 1n;
        }
    }
    return root > DSL_MAX_Q20_POS ? DSL_MAX_Q20_POS : root;
}

function msb64Big(u) {
    let b = 0;
    let cur = u;
    if ((cur >> 32n) !== 0n) { b += 32; cur >>= 32n; }
    if ((cur >> 16n) !== 0n) { b += 16; cur >>= 16n; }
    if ((cur >> 8n) !== 0n) { b += 8; cur >>= 8n; }
    if ((cur >> 4n) !== 0n) { b += 4; cur >>= 4n; }
    if ((cur >> 2n) !== 0n) { b += 2; cur >>= 2n; }
    if ((cur >> 1n) !== 0n) { b += 1; }
    return b;
}

export function q20Glog(a) {
    if (a <= 0n) return -(64n << 20n);
    const msb = msb64Big(a);
    const xn = msb >= 15 ? Number(a >> BigInt(msb - 15)) : Number(a << BigInt(15 - msb));
    let baseQ = -1140;
    let u = 0;
    if (xn < 46368) {
        u = (((xn - 28657) * 30313) >>> 17);
    } else {
        baseQ = 2956;
        u = (((xn - 46368) * 18734) >>> 17);
    }
    const parab = ((u * (4096 - u)) >>> 12);
    const uGlog = u + (((parab * 975) >>> 12));
    const gQ12 = BigInt(msb - 20) * GLOG_Q12_TWO_BIG + BigInt(baseQ + uGlog);
    return gQ12 << 8n;
}

export function q20Gexp(uQ20) {
    const q12Shift = (uQ20 >> 8n) + 20n * GLOG_Q12_TWO_BIG;
    if (q12Shift <= 0n) return 0n;
    const maxQ12 = 61n * GLOG_Q12_TWO_BIG;
    const qu = q12Shift > maxQ12 ? maxQ12 : q12Shift;
    let oct = (qu * 2844n) >> 24n;
    if ((oct + 1n) * 5900n <= qu) oct += 1n;
    if (oct * 5900n > qu) oct -= 1n;
    if (oct > 61n) oct = 61n;
    const rem = Number(qu - oct * 5900n);
    let m = 32768;
    if (rem < 4096) {
        const parab = ((rem * (4096 - rem)) >>> 12);
        const tAdj = rem - (((parab * 981) >>> 12));
        m = 32768 + (((20252 * tAdj) >>> 12));
    } else {
        const w = rem - 4096;
        const parab = ((w * (4096 - w)) >>> 12);
        const tAdj = w - (((parab * 981) >>> 12));
        m = 53020 + (((32768 * tAdj) >>> 12));
    }
    const mBig = BigInt(m);
    let res;
    if (oct >= 15n) {
        res = mBig << (oct - 15n);
    } else {
        const sh = 15n - oct;
        res = (mBig + (1n << (sh - 1n))) >> sh;
    }
    return res > DSL_MAX_Q20_POS ? DSL_MAX_Q20_POS : res;
}

function q20Log(a) {
    if (a <= 0n) return -(44n << 20n);
    const g = q20Glog(a);
    // g * (9848 / 20465) via exact Q20 fixed-point constant round(9848/20465 * 2^20) = 504589
    return q20Mul(g, LN_PHI_Q20);
}

function q20Exp(x) {
    // x / ln(phi) = x * (20465 / 9848); round(20465/9848 * 2^20) = 2178846
    const uPhi = q20Mul(x, 2178846n);
    return q20Gexp(uPhi);
}

function q20Psig(u) {
    if (u > (28n << 20n)) return u;
    if (u < -(28n << 20n)) return 0n;
    return q20Glog(q20Add(DSL_Q20_ONE, q20Gexp(u)));
}

function q20Gsinh(u) {
    const clamped = u > (28n << 20n) ? (28n << 20n) : (u < -(28n << 20n) ? -(28n << 20n) : u);
    return q20Sub(q20Gexp(clamped), q20Gexp(-clamped));
}

function q20Sigmag(u) {
    if (u >= (28n << 20n)) return DSL_Q20_ONE;
    if (u <= -(28n << 20n)) return 0n;
    const den = q20Add(DSL_Q20_ONE, q20Gexp(-u));
    return q20Div(DSL_Q20_ONE, den);
}

function q20Tanh(x) {
    if (x >= (14n << 20n)) return DSL_Q20_ONE;
    if (x <= -(14n << 20n)) return -DSL_Q20_ONE;
    const e2x = q20Exp(q20Add(x, x));
    return q20Div(q20Sub(e2x, DSL_Q20_ONE), q20Add(e2x, DSL_Q20_ONE));
}

function q20CosFirstQuad(z) {
    const z2 = q20Mul(z, z);
    let acc = q20Sub(COS_C6_Q20, q20Mul(z2, COS_C8_Q20));
    acc = q20Sub(COS_C4_Q20, q20Mul(z2, acc));
    acc = q20Sub(COS_C2_Q20, q20Mul(z2, acc));
    const res = q20Sub(DSL_Q20_ONE, q20Mul(z2, acc));
    if (res > DSL_Q20_ONE) return DSL_Q20_ONE;
    if (res < 0n) return 0n;
    return res;
}

export function q20Cos(x) {
    const ax = q20Abs(x);
    const rem = ax % TWO_PI_Q20;
    if (rem <= HALF_PI_Q20) {
        return q20CosFirstQuad(rem);
    }
    if (rem <= PI_Q20) {
        return -q20CosFirstQuad(PI_Q20 - rem);
    }
    const threeHalfPi = PI_Q20 + HALF_PI_Q20;
    if (rem <= threeHalfPi) {
        return -q20CosFirstQuad(rem - PI_Q20);
    }
    return q20CosFirstQuad(TWO_PI_Q20 - rem);
}

export function q20Sin(x) {
    return q20Cos(q20Sub(x, HALF_PI_Q20));
}

function q20Pow(a, b) {
    if (b === 0n) return DSL_Q20_ONE;
    if (b === DSL_Q20_ONE) return a;
    if ((BigInt.asUintN(64, b) & 0xFFFFFn) === 0n) {
        const expInt = q20ToI32Trunc(b);
        if (expInt >= -16 && expInt <= 16) {
            let e = Math.abs(expInt);
            let base = a;
            let acc = DSL_Q20_ONE;
            while (e > 0) {
                if ((e & 1) !== 0) acc = q20Mul(acc, base);
                e >>= 1;
                if (e > 0) base = q20Mul(base, base);
            }
            return expInt < 0 ? q20Div(DSL_Q20_ONE, acc) : acc;
        }
    }
    if (a <= 0n) return 0n;
    return q20Gexp(q20Mul(b, q20Glog(a)));
}

export function encodeGloat16Uniform252FromQ20(q) {
    if (q === 0n) return 0;
    const neg = q < 0n;
    const mag = neg ? -q : q;
    const g = q20Glog(mag);
    const prod = g * 252n;
    const ticks = prod >= 0n ? ((prod + DSL_Q20_HALF) >> 20n) : -(((-prod) + DSL_Q20_HALF) >> 20n);
    let k = Number(ticks);
    if (k > 16383) k = 16383;
    if (k < -16383) k = -16383;
    const posWord = (16384 + k) >>> 0;
    return neg ? (((0 - posWord) & 0xFFFF) >>> 0) : (posWord & 0xFFFF);
}

// ---------------------------------------------------------------------------
// 3. DSL AST -> Flat Register Bytecode Compiler
// ---------------------------------------------------------------------------

function astContainsUnsupportedConstruct(node, axisIndexByName, knownVars) {
    if (!node || typeof node !== 'object') return 'null_ast';
    switch (node.kind) {
        case 'lit':
            if (typeof node.value === 'number' && Number.isFinite(node.value)) return null;
            if (typeof node.value === 'boolean') return null;
            return `non_numeric_literal:${typeof node.value}`;
        case 'var':
            if (knownVars.has(node.name) || node.name === 'step') return null;
            return null; // Unbound vars evaluate to 0 in buildDslEnvironment
        case 'unary':
            return astContainsUnsupportedConstruct(node.arg, axisIndexByName, knownVars);
        case 'ternary':
            return (
                astContainsUnsupportedConstruct(node.cond, axisIndexByName, knownVars) ||
                astContainsUnsupportedConstruct(node.whenTrue, axisIndexByName, knownVars) ||
                astContainsUnsupportedConstruct(node.whenFalse, axisIndexByName, knownVars)
            );
        case 'bin':
            return (
                astContainsUnsupportedConstruct(node.left, axisIndexByName, knownVars) ||
                astContainsUnsupportedConstruct(node.right, axisIndexByName, knownVars)
            );
        case 'call': {
            if (node.fn === 'ch') {
                const arg0 = node.args?.[0];
                const axName = arg0?.kind === 'lit' ? String(arg0.value) : '';
                const idx = axisIndexByName instanceof Map ? axisIndexByName.get(axName) : axisIndexByName?.[axName];
                return idx === undefined ? `unknown_ch_axis:${axName}` : null;
            }
            const supportedFns = new Set([
                'abs', 'min', 'max', 'floor', 'ceil', 'round', 'sqrt',
                'cos', 'sin', 'tanh', 'exp', 'log', 'gexp', 'glog',
                'psig', 'golden_softplus', 'golden_sinh', 'sigmag',
                'xor', 'bit_xor', 'band', 'bit_and', 'bor', 'bit_or',
                'ite', 'cyc_dist'
            ]);
            if (!supportedFns.has(node.fn)) return `unsupported_fn:${node.fn}`;
            for (const a of (node.args || [])) {
                const err = astContainsUnsupportedConstruct(a, axisIndexByName, knownVars);
                if (err) return err;
            }
            return null;
        }
        default:
            return `unknown_ast_kind:${node.kind}`;
    }
}

export function canCompileSpecToGpuBytecode(spec) {
    if (!spec || spec.kind !== 'process') {
        return { supported: false, reason: 'not_process_spec' };
    }
    if (spec.hasExternalCallbacks) {
        return { supported: false, reason: 'has_external_js_callbacks' };
    }
    if (!Array.isArray(spec.objectiveTerms) || spec.objectiveTerms.length === 0) {
        return { supported: false, reason: 'no_dsl_objective_terms' };
    }
    if (Array.isArray(spec.phases) && spec.phases.some((ph) => typeof ph.evaluateOverride === 'function')) {
        return { supported: false, reason: 'phase_evaluate_override' };
    }
    for (const ax of spec.axes) {
        for (const ch of ax.channels) {
            if (typeof ch.numeric !== 'number' || !Number.isFinite(ch.numeric)) {
                return { supported: false, reason: `non_numeric_channel:${ax.name}` };
            }
            const patchKeys = ch.patch ? Object.keys(ch.patch) : [];
            for (const pk of patchKeys) {
                if (pk !== ax.name && typeof ch.patch[pk] !== 'number' && typeof ch.patch[pk] !== 'boolean') {
                    return { supported: false, reason: `non_numeric_patch:${ax.name}.${pk}` };
                }
                if (pk !== ax.name) {
                    return { supported: false, reason: `multi_key_patch:${ax.name}.${pk}` };
                }
            }
        }
    }
    for (const v of (spec.verifiers || [])) {
        if (typeof v.check === 'function' || (spec.customVerifiers && typeof spec.customVerifiers[v.kind] === 'function')) {
            return { supported: false, reason: `custom_verifier:${v.kind}` };
        }
    }

    const knownVars = new Set(spec.axes.map((a) => a.name));
    for (const [k, val] of Object.entries(spec.baseConfig || {})) {
        if (typeof val === 'number' || typeof val === 'boolean') knownVars.add(k);
    }
    for (const lb of (spec.letBindings || [])) {
        const err = astContainsUnsupportedConstruct(lb.ast, spec.axisIndexByName, knownVars);
        if (err) return { supported: false, reason: `let_${lb.name}:${err}` };
        knownVars.add(lb.name);
    }
    for (const ot of spec.objectiveTerms) {
        const err = astContainsUnsupportedConstruct(ot.ast, spec.axisIndexByName, knownVars);
        if (err) return { supported: false, reason: `objective:${err}` };
    }
    if (spec.secondaryExpr) {
        const err = astContainsUnsupportedConstruct(spec.secondaryExpr, spec.axisIndexByName, knownVars);
        if (err) return { supported: false, reason: `secondary:${err}` };
    }
    for (const inv of (spec.invariants || [])) {
        if (inv.fn || !inv.ast) return { supported: false, reason: `inv_fn:${inv.name}` };
        const err = astContainsUnsupportedConstruct(inv.ast, spec.axisIndexByName, knownVars);
        if (err) return { supported: false, reason: `inv_${inv.name}:${err}` };
    }
    for (const col of (spec.collars || [])) {
        if (col.fn || !col.ast) return { supported: false, reason: `collar_fn:${col.name}` };
        const err = astContainsUnsupportedConstruct(col.ast, spec.axisIndexByName, knownVars);
        if (err) return { supported: false, reason: `collar_${col.name}:${err}` };
    }
    return { supported: true, reason: null };
}

/**
 * Compiles a validated pure-DSL `GoldenProcessSpec` into a flat `Uint32Array` register bytecode
 * program + Q43.20 constant pool + verifier & dynamic-range descriptors.
 */
export function compileSpecToGpuBytecode(spec, parastichyShell = null) {
    const check = canCompileSpecToGpuBytecode(spec);
    if (!check.supported) {
        throw new Error(`Spec '${spec?.name}' cannot be compiled to GPU bytecode: ${check.reason}`);
    }

    const P = spec.axes.length;
    const constBigs = [];
    const constIndexByKey = new Map();

    const internConstQ20 = (qBig) => {
        const k = qBig.toString();
        if (constIndexByKey.has(k)) return constIndexByKey.get(k);
        const idx = constBigs.length;
        constBigs.push(qBig);
        constIndexByKey.set(k, idx);
        return idx;
    };
    const internNumber = (v) => internConstQ20(numberToQ20BigInt(v));

    const zeroConstIdx = internConstQ20(0n);
    const oneConstIdx = internConstQ20(DSL_Q20_ONE);
    const epsLtConstIdx = internConstQ20(1n); // 1 Q20 tick (~1e-6) strict `<` / `>` margin

    const varRegMap = new Map();
    for (let p = 0; p < P; p++) {
        varRegMap.set(spec.axes[p].name, p);
    }

    let nextPermReg = P;
    const baseConstVars = new Map();
    for (const [k, val] of Object.entries(spec.baseConfig || {})) {
        if (!varRegMap.has(k) && (typeof val === 'number' || typeof val === 'boolean')) {
            baseConstVars.set(k, internNumber(val));
        }
    }

    const insts = []; // Array of [op, dst, a, b]
    const emit = (op, dst = 0, a = 0, b = 0) => {
        const pc = insts.length;
        insts.push([op >>> 0, dst >>> 0, a >>> 0, b >>> 0]);
        return pc;
    };

    let maxRegUsed = Math.max(1, P);
    const allocTemp = (tempBase) => {
        if (tempBase >= DSL_MAX_REGS) {
            throw new Error(`DSL expression exceeded ${DSL_MAX_REGS} VM registers in '${spec.name}'`);
        }
        if (tempBase + 1 > maxRegUsed) maxRegUsed = tempBase + 1;
        return tempBase;
    };

    const resolveAxisIdx = (axName) => {
        const idx = spec.axisIndexByName instanceof Map
            ? spec.axisIndexByName.get(axName)
            : spec.axisIndexByName?.[axName];
        if (idx === undefined) throw new Error(`Unknown axis '${axName}' in ch()`);
        return idx | 0;
    };

    // Compiles `node` and returns the register index holding its Q20 result.
    // `nextTemp` is the first free scratch register above all permanent (`axis` + `let`) registers.
    function compileExpr(node, nextTemp) {
        switch (node.kind) {
            case 'lit': {
                const dst = allocTemp(nextTemp);
                emit(DSL_OP.LOAD_CONST, dst, internNumber(node.value), 0);
                return dst;
            }
            case 'var': {
                if (varRegMap.has(node.name)) {
                    return varRegMap.get(node.name);
                }
                const dst = allocTemp(nextTemp);
                if (node.name === 'step') {
                    emit(DSL_OP.LOAD_STEP, dst, 0, 0);
                } else if (baseConstVars.has(node.name)) {
                    emit(DSL_OP.LOAD_CONST, dst, baseConstVars.get(node.name), 0);
                } else {
                    emit(DSL_OP.LOAD_CONST, dst, zeroConstIdx, 0);
                }
                return dst;
            }
            case 'unary': {
                if (node.op === '+') return compileExpr(node.arg, nextTemp);
                const rArg = compileExpr(node.arg, nextTemp);
                const dst = rArg >= nextPermReg ? rArg : allocTemp(nextTemp);
                emit(node.op === 'not' ? DSL_OP.NOT : DSL_OP.NEG, dst, rArg, 0);
                return dst;
            }
            case 'ternary': {
                const dst = allocTemp(nextTemp);
                const rCond = compileExpr(node.cond, dst + 1);
                if (rCond !== dst) emit(DSL_OP.MOV, dst, rCond, 0);
                const jzPc = emit(DSL_OP.JZ, dst, 0, 0);
                const rTrue = compileExpr(node.whenTrue, dst + 1);
                if (rTrue !== dst) emit(DSL_OP.MOV, dst, rTrue, 0);
                const jmpPc = emit(DSL_OP.JMP, 0, 0, 0);
                insts[jzPc][2] = insts.length >>> 0;
                const rFalse = compileExpr(node.whenFalse, dst + 1);
                if (rFalse !== dst) emit(DSL_OP.MOV, dst, rFalse, 0);
                insts[jmpPc][2] = insts.length >>> 0;
                return dst;
            }
            case 'bin': {
                if (node.op === 'and') {
                    const dst = allocTemp(nextTemp);
                    const rL = compileExpr(node.left, dst + 1);
                    emit(DSL_OP.LOAD_CONST, dst, zeroConstIdx, 0);
                    const jzL = emit(DSL_OP.JZ, rL, 0, 0);
                    const rR = compileExpr(node.right, dst + 1);
                    const jzR = emit(DSL_OP.JZ, rR, 0, 0);
                    emit(DSL_OP.LOAD_CONST, dst, oneConstIdx, 0);
                    const endPc = insts.length >>> 0;
                    insts[jzL][2] = endPc;
                    insts[jzR][2] = endPc;
                    return dst;
                }
                if (node.op === 'or') {
                    const dst = allocTemp(nextTemp);
                    const rL = compileExpr(node.left, dst + 1);
                    emit(DSL_OP.LOAD_CONST, dst, oneConstIdx, 0);
                    const jnzL = emit(DSL_OP.JNZ, rL, 0, 0);
                    const rR = compileExpr(node.right, dst + 1);
                    const jnzR = emit(DSL_OP.JNZ, rR, 0, 0);
                    emit(DSL_OP.LOAD_CONST, dst, zeroConstIdx, 0);
                    const endPc = insts.length >>> 0;
                    insts[jnzL][2] = endPc;
                    insts[jnzR][2] = endPc;
                    return dst;
                }

                let rL = compileExpr(node.left, nextTemp);
                let holdTemp = nextTemp;
                if (rL >= nextTemp) {
                    holdTemp = rL + 1;
                }
                const rR = compileExpr(node.right, holdTemp);
                const dst = rL >= nextPermReg ? rL : (rR >= nextPermReg ? rR : allocTemp(holdTemp));
                const opMap = {
                    '+': DSL_OP.ADD,
                    '-': DSL_OP.SUB,
                    '*': DSL_OP.MUL,
                    '/': DSL_OP.DIV,
                    '%': DSL_OP.MOD,
                    '^': DSL_OP.POW,
                    '==': DSL_OP.EQ,
                    '<>': DSL_OP.NE,
                    '<': DSL_OP.LT,
                    '<=': DSL_OP.LE,
                    '>': DSL_OP.GT,
                    '>=': DSL_OP.GE
                };
                const code = opMap[node.op];
                if (code === undefined) throw new Error(`Unsupported binary op '${node.op}'`);
                emit(code, dst, rL, rR);
                return dst;
            }
            case 'call': {
                const fn = node.fn;
                const args = node.args || [];
                if (fn === 'ch') {
                    const dst = allocTemp(nextTemp);
                    const axIdx = resolveAxisIdx(String(args[0].value));
                    emit(DSL_OP.LOAD_CH_IDX, dst, axIdx, 0);
                    return dst;
                }
                if (fn === 'ite') {
                    return compileExpr({
                        kind: 'ternary',
                        cond: args[0],
                        whenTrue: args[1],
                        whenFalse: args[2]
                    }, nextTemp);
                }
                if (fn === 'min' || fn === 'max') {
                    if (args.length === 0) {
                        const dst = allocTemp(nextTemp);
                        emit(DSL_OP.LOAD_CONST, dst, zeroConstIdx, 0);
                        return dst;
                    }
                    let accReg = compileExpr(args[0], nextTemp);
                    if (accReg < nextPermReg && args.length > 1) {
                        const tmp = allocTemp(nextTemp);
                        emit(DSL_OP.MOV, tmp, accReg, 0);
                        accReg = tmp;
                    }
                    for (let i = 1; i < args.length; i++) {
                        const rNext = compileExpr(args[i], Math.max(nextTemp, accReg + 1));
                        emit(fn === 'min' ? DSL_OP.MIN : DSL_OP.MAX, accReg, accReg, rNext);
                    }
                    return accReg;
                }
                if (fn === 'cyc_dist') {
                    let r0 = compileExpr(args[0], nextTemp);
                    if (r0 < nextPermReg) {
                        const tmp = allocTemp(nextTemp);
                        emit(DSL_OP.MOV, tmp, r0, 0);
                        r0 = tmp;
                    }
                    let r1 = compileExpr(args[1], r0 + 1);
                    if (r1 < nextPermReg) {
                        const tmp = allocTemp(r0 + 1);
                        emit(DSL_OP.MOV, tmp, r1, 0);
                        r1 = tmp;
                    }
                    const r2 = compileExpr(args[2], r1 + 1);
                    const dst = r0;
                    const packed12 = ((r1 & 0xFFFF) | ((r2 & 0xFFFF) << 16)) >>> 0;
                    emit(DSL_OP.CYC_DIST3, dst, r0, packed12);
                    return dst;
                }
                if (
                    fn === 'xor' || fn === 'bit_xor' ||
                    fn === 'band' || fn === 'bit_and' ||
                    fn === 'bor' || fn === 'bit_or'
                ) {
                    const r0 = compileExpr(args[0], nextTemp);
                    const hold = r0 >= nextTemp ? r0 + 1 : nextTemp;
                    const r1 = compileExpr(args[1], hold);
                    const dst = r0 >= nextPermReg ? r0 : allocTemp(hold);
                    const bOp = (fn === 'xor' || fn === 'bit_xor')
                        ? DSL_OP.BIT_XOR
                        : ((fn === 'band' || fn === 'bit_and') ? DSL_OP.BIT_AND : DSL_OP.BIT_OR);
                    emit(bOp, dst, r0, r1);
                    return dst;
                }

                const unaryMap = {
                    abs: DSL_OP.ABS,
                    floor: DSL_OP.FLOOR,
                    ceil: DSL_OP.CEIL,
                    round: DSL_OP.ROUND,
                    sqrt: DSL_OP.SQRT,
                    cos: DSL_OP.COS,
                    sin: DSL_OP.SIN,
                    tanh: DSL_OP.TANH,
                    exp: DSL_OP.EXP,
                    log: DSL_OP.LOG,
                    gexp: DSL_OP.GEXP,
                    glog: DSL_OP.GLOG,
                    psig: DSL_OP.PSIG,
                    golden_softplus: DSL_OP.PSIG,
                    golden_sinh: DSL_OP.GSINH,
                    sigmag: DSL_OP.SIGMAG
                };
                const uOp = unaryMap[fn];
                if (uOp === undefined) throw new Error(`Unsupported unary call '${fn}'`);
                const rArg = compileExpr(args[0], nextTemp);
                const dst = rArg >= nextPermReg ? rArg : allocTemp(nextTemp);
                emit(uOp, dst, rArg, 0);
                return dst;
            }
            default:
                throw new Error(`Unsupported AST node kind '${node.kind}'`);
        }
    }

    // Compiles continuous violation distance matching `evalExprViolationDistance`
    function compileViolationDistance(node, nextTemp) {
        if (node.kind === 'bin') {
            if (node.op === 'and') {
                const dst = allocTemp(nextTemp);
                const rL = compileViolationDistance(node.left, dst + 1);
                if (rL !== dst) emit(DSL_OP.MOV, dst, rL, 0);
                const rR = compileViolationDistance(node.right, dst + 1);
                emit(DSL_OP.ADD, dst, dst, rR);
                return dst;
            }
            if (node.op === 'or') {
                const dst = allocTemp(nextTemp);
                const rL = compileViolationDistance(node.left, dst + 1);
                if (rL !== dst) emit(DSL_OP.MOV, dst, rL, 0);
                const rR = compileViolationDistance(node.right, dst + 1);
                emit(DSL_OP.MIN, dst, dst, rR);
                return dst;
            }
            if (node.op === '<=' || node.op === '<') {
                const dst = allocTemp(nextTemp);
                const rL = compileExpr(node.left, dst + 1);
                if (rL !== dst) emit(DSL_OP.MOV, dst, rL, 0);
                const rR = compileExpr(node.right, dst + 1);
                emit(DSL_OP.SUB, dst, dst, rR);
                const zReg = allocTemp(dst + 1);
                emit(DSL_OP.LOAD_CONST, zReg, zeroConstIdx, 0);
                if (node.op === '<') {
                    const epsReg = allocTemp(zReg + 1);
                    const gtReg = allocTemp(epsReg + 1);
                    emit(DSL_OP.GE, gtReg, dst, zReg);
                    const jzOk = emit(DSL_OP.JZ, gtReg, 0, 0);
                    emit(DSL_OP.LOAD_CONST, epsReg, epsLtConstIdx, 0);
                    emit(DSL_OP.ADD, dst, dst, epsReg);
                    const jmpDone = emit(DSL_OP.JMP, 0, 0, 0);
                    insts[jzOk][2] = insts.length >>> 0;
                    emit(DSL_OP.LOAD_CONST, dst, zeroConstIdx, 0);
                    insts[jmpDone][2] = insts.length >>> 0;
                    return dst;
                }
                emit(DSL_OP.MAX, dst, dst, zReg);
                return dst;
            }
            if (node.op === '>=' || node.op === '>') {
                return compileViolationDistance({
                    kind: 'bin',
                    op: node.op === '>=' ? '<=' : '<',
                    left: node.right,
                    right: node.left
                }, nextTemp);
            }
            if (node.op === '==') {
                const dst = allocTemp(nextTemp);
                const rL = compileExpr(node.left, dst + 1);
                if (rL !== dst) emit(DSL_OP.MOV, dst, rL, 0);
                const rR = compileExpr(node.right, dst + 1);
                emit(DSL_OP.SUB, dst, dst, rR);
                emit(DSL_OP.ABS, dst, dst, 0);
                return dst;
            }
        }
        const dst = allocTemp(nextTemp);
        const rBool = compileExpr(node, dst + 1);
        emit(DSL_OP.LOAD_CONST, dst, zeroConstIdx, 0);
        const jnzOk = emit(DSL_OP.JNZ, rBool, 0, 0);
        emit(DSL_OP.LOAD_CONST, dst, oneConstIdx, 0);
        insts[jnzOk][2] = insts.length >>> 0;
        return dst;
    }

    // 1. Emit `let` bindings into permanent registers `regs[P .. P + L - 1]`
    for (let i = 0; i < (spec.letBindings || []).length; i++) {
        const lb = spec.letBindings[i];
        const letReg = allocTemp(nextPermReg);
        nextPermReg++;
        const rVal = compileExpr(lb.ast, nextPermReg);
        if (rVal !== letReg) {
            emit(DSL_OP.MOV, letReg, rVal, 0);
        }
        varRegMap.set(lb.name, letReg);
    }

    // 2. Emit `objectiveTerms` accumulation
    for (let i = 0; i < spec.objectiveTerms.length; i++) {
        const rTerm = compileExpr(spec.objectiveTerms[i].ast, nextPermReg);
        emit(DSL_OP.ADD_OBJ, 0, rTerm, 0);
    }

    // 3. Emit `secondaryExpr` if present
    if (spec.secondaryExpr) {
        const rSec = compileExpr(spec.secondaryExpr, nextPermReg);
        emit(DSL_OP.SET_SEC, 0, rSec, 0);
    }

    // 4. Emit `invariants` hard checks + continuous violation distance
    for (let i = 0; i < (spec.invariants || []).length; i++) {
        const inv = spec.invariants[i];
        const rOk = compileExpr(inv.ast, nextPermReg);
        emit(DSL_OP.CHECK_INV, 0, rOk, i & 31);
        const rViol = compileViolationDistance(inv.ast, nextPermReg);
        emit(DSL_OP.ADD_VIOL, 0, rViol, 0);
    }

    // Store PC boundary so VO7 neighbor stability perturbations can skip collars
    const pcBeforeCollars = insts.length;

    // 5. Emit `collars` soft quarantine checks
    for (let i = 0; i < (spec.collars || []).length; i++) {
        const col = spec.collars[i];
        const penConstIdx = internNumber(Math.max(0, Number(col.penalty ?? 10)));
        const rOk = compileExpr(col.ast, nextPermReg);
        emit(DSL_OP.CHECK_COLLAR, penConstIdx, rOk, i & 31);
    }

    emit(DSL_OP.HALT, 0, 0, 0);

    // Pack instructions (`4 x u32` per instruction)
    const bytecodeWords = new Uint32Array(insts.length * 4);
    for (let i = 0; i < insts.length; i++) {
        bytecodeWords[i * 4 + 0] = insts[i][0];
        bytecodeWords[i * 4 + 1] = insts[i][1];
        bytecodeWords[i * 4 + 2] = insts[i][2];
        bytecodeWords[i * 4 + 3] = insts[i][3];
    }

    // Pack constant pool (`2 x u32` per Q20 constant)
    const constPoolWords = new Uint32Array(Math.max(2, constBigs.length * 2));
    for (let i = 0; i < constBigs.length; i++) {
        packQ20ToU32Pair(constBigs[i], constPoolWords, i * 2);
    }

    // Pack `peerEdges` (`2 x u32` per edge) and `forbidPairs` (`4 x u32` per pair)
    const peerEdges = spec.constraints?.peerEdges || [];
    const peerEdgeWords = new Uint32Array(Math.max(2, peerEdges.length * 2));
    for (let i = 0; i < peerEdges.length; i++) {
        peerEdgeWords[i * 2 + 0] = Math.min(peerEdges[i][0], peerEdges[i][1]) >>> 0;
        peerEdgeWords[i * 2 + 1] = Math.max(peerEdges[i][0], peerEdges[i][1]) >>> 0;
    }

    const forbidPairs = spec.constraints?.forbidPairs || [];
    const forbidPairWords = new Uint32Array(Math.max(4, forbidPairs.length * 4));
    for (let i = 0; i < forbidPairs.length; i++) {
        forbidPairWords[i * 4 + 0] = forbidPairs[i].a1 >>> 0;
        forbidPairWords[i * 4 + 1] = forbidPairs[i].c1 >>> 0;
        forbidPairWords[i * 4 + 2] = forbidPairs[i].a2 >>> 0;
        forbidPairWords[i * 4 + 3] = forbidPairs[i].c2 >>> 0;
    }

    // Pack parastichy shell edges (`2 x u32` per edge: `[u, v]` with `u < v`)
    const shellEdges = parastichyShell?.edges || [];
    const shellEdgeWords = new Uint32Array(Math.max(2, shellEdges.length * 2));
    for (let i = 0; i < shellEdges.length; i++) {
        shellEdgeWords[i * 2 + 0] = shellEdges[i].u >>> 0;
        shellEdgeWords[i * 2 + 1] = shellEdges[i].v >>> 0;
    }

    // Structural verifier descriptors
    let checkCspCollision = false;
    let checkNonCrossing = false;
    let ncStrict = false;
    let ncMaxCrossings = 0x7FFFFFFF;
    let ncMinCoherenceQ20 = DSL_Q20_ONE;
    let ncPenaltyQ20 = numberToQ20BigInt(6);

    let checkStability = false;
    let stabMaxAxes = 0;
    let stabMaxDropQ20 = numberToQ20BigInt(28);
    let stabPenaltyQ20 = numberToQ20BigInt(10);

    for (const v of (spec.verifiers || [])) {
        if (v.kind === 'csp_collision') {
            checkCspCollision = true;
        } else if (v.kind === 'non_crossing' || v.kind === 'crossover_coherence') {
            checkNonCrossing = true;
            const maxCr = Number(v.opts?.maxCrossings);
            if (Number.isFinite(maxCr)) {
                ncMaxCrossings = Math.max(0, Math.trunc(maxCr));
            } else if (v.opts?.minCoherence !== undefined || v.args?.[0] !== undefined) {
                ncMaxCrossings = 0x7FFFFFFF;
            } else {
                ncMaxCrossings = 0;
            }
            const minCoh = Number(v.opts?.minCoherence ?? v.args?.[0]);
            ncMinCoherenceQ20 = Number.isFinite(minCoh) ? numberToQ20BigInt(minCoh) : DSL_Q20_ONE;
            ncPenaltyQ20 = numberToQ20BigInt(Number(v.opts?.penalty ?? 6));
            ncStrict = v.opts?.strict === true || v.opts?.strict === 'true';
        } else if (v.kind === 'attractor_stability') {
            checkStability = true;
            stabMaxAxes = Math.min(P, Math.max(0, Number(v.opts?.maxAxes ?? 8) | 0));
            stabMaxDropQ20 = numberToQ20BigInt(Number(v.opts?.maxDrop ?? v.args?.[0] ?? 28.0));
            stabPenaltyQ20 = numberToQ20BigInt(Number(v.opts?.penalty ?? 10));
        }
    }

    const axisStaticFlags = new Uint32Array(QCSP_GEN_EXT_MAX_AXES);
    for (let p = 0; p < P; p++) {
        const ax = spec.axes[p];
        const C = ax.channels.length & 0xFF;
        const per = ax.topology === 'periodic' ? 1 : 0;
        const locked = (ax.locked === true || ax.band === 'fixed') ? 1 : 0;
        const dyn = ax.dynamicRange ? 1 : 0;
        const intSnap = ax.integerSnap ? 1 : 0;
        axisStaticFlags[p] = (C | (per << 8) | (locked << 9) | (dyn << 10) | (intSnap << 11)) >>> 0;
    }

    return {
        specName: spec.name,
        numAxes: P,
        maxChannels: QCSP_GEN_EXT_MAX_CHANNELS,
        numInsts: insts.length,
        pcBeforeCollars,
        maxRegUsed,
        bytecodeWords,
        constBigs,
        constPoolWords,
        numPeerEdges: peerEdges.length,
        peerEdgeWords,
        numForbidPairs: forbidPairs.length,
        forbidPairWords,
        numShellEdges: shellEdges.length,
        shellEdgeWords,
        axisStaticFlags,
        verifiers: {
            checkCspCollision,
            checkNonCrossing,
            ncStrict,
            ncMaxCrossings,
            ncMinCoherenceQ20,
            ncPenaltyQ20,
            checkStability,
            stabMaxAxes,
            stabMaxDropQ20,
            stabPenaltyQ20
        }
    };
}

/**
 * Packs current axis channel numeric values into `[P * 64 * 2]` `u32` words (Q43.20 pairs).
 */
export function packAxisChannelsQ20Words(axes, maxChannels = QCSP_GEN_EXT_MAX_CHANNELS) {
    const P = axes.length;
    const out = new Uint32Array(Math.max(2, P * maxChannels * 2));
    for (let p = 0; p < P; p++) {
        const chs = axes[p].channels;
        for (let c = 0; c < chs.length && c < maxChannels; c++) {
            const q = axes[p]._q20Channels ? axes[p]._q20Channels[c] : numberToQ20BigInt(chs[c].numeric);
            packQ20ToU32Pair(q, out, (p * maxChannels + c) * 2);
        }
    }
    return out;
}

/**
 * Packs per-axis dynamic-range configuration (`16 x u32` per axis = `64 B`) for `qcsp_adapt_dynamic_range`.
 * Layout per axis `p` (`base = p * 16`):
 *   [0]: flags (bit0=activeDynamic, bit1=periodic, bit2=integerSnap)
 *   [1]: channelCount C
 *   [2]: probeOffset
 *   [3]: probeCount
 *   [4..5]: hardLo_q20
 *   [6..7]: hardHi_q20
 *   [8..9]: minSpan_q20
 *   [10..11]: curLo_q20
 *   [12..13]: curHi_q20
 *   [14]: refCh
 *   [15]: bestTrialVal_presentFlag (0 or 1) + reserved; bestTrialVal_q20 stored in separate array or inline
 */
export function packDynamicAxisDescriptors(axes, probePlanByAxis, refChoices, bestTrialConfig = null) {
    const P = axes.length;
    const words = new Uint32Array(Math.max(16, P * 16));
    const bestTrialValsWords = new Uint32Array(Math.max(2, P * 2));

    for (let p = 0; p < P; p++) {
        const ax = axes[p];
        const base = p * 16;
        const C = ax.channels.length;
        const plan = probePlanByAxis.get(p);
        const active = Boolean(plan && ax.dynamicRange && !ax.locked && C >= 3 && Array.isArray(ax.bounds));
        const flags = (active ? 1 : 0) | ((ax.topology === 'periodic' ? 1 : 0) << 1) | ((ax.integerSnap ? 1 : 0) << 2);
        words[base + 0] = flags >>> 0;
        words[base + 1] = C >>> 0;
        words[base + 2] = (plan ? plan.offset : 0) >>> 0;
        words[base + 3] = (plan ? plan.channels.length : 0) >>> 0;

        const hardLo = Array.isArray(ax.hardBounds) ? ax.hardBounds[0] : -Infinity;
        const hardHi = Array.isArray(ax.hardBounds) ? ax.hardBounds[1] : Infinity;
        const minSpan = Number.isFinite(ax.minSpan) ? ax.minSpan : (ax.integerSnap ? Math.max(1, C - 1) : 1e-6);
        const curLoQ = ax._q20Bounds ? ax._q20Bounds[0] : numberToQ20BigInt(ax.bounds ? ax.bounds[0] : 0);
        const curHiQ = ax._q20Bounds ? ax._q20Bounds[1] : numberToQ20BigInt(ax.bounds ? ax.bounds[1] : 1);

        packQ20ToU32Pair(numberToQ20BigInt(hardLo), words, base + 4);
        packQ20ToU32Pair(numberToQ20BigInt(hardHi), words, base + 6);
        packQ20ToU32Pair(BigInt(Math.max(1, Number(numberToQ20BigInt(minSpan)))), words, base + 8);
        packQ20ToU32Pair(curLoQ, words, base + 10);
        packQ20ToU32Pair(curHiQ, words, base + 12);
        words[base + 14] = (refChoices[p] | 0) >>> 0;

        const hasBt = Boolean(bestTrialConfig && Number.isFinite(Number(bestTrialConfig[ax.name])));
        words[base + 15] = hasBt ? 1 : 0;
        packQ20ToU32Pair(hasBt ? numberToQ20BigInt(bestTrialConfig[ax.name]) : 0n, bestTrialValsWords, p * 2);
    }

    return { words, bestTrialValsWords };
}

// ---------------------------------------------------------------------------
// 4. Bit-Exact CPU Reference Mirror for `qcsp_dsl_bytecode_eval` & `qcsp_adapt_dynamic_range`
// ---------------------------------------------------------------------------

function countHardCspConflictsCPU(prog, choicesArr) {
    let maskLo = 0;
    let maskHi = 0;
    for (let i = 0; i < prog.numPeerEdges; i++) {
        const u = prog.peerEdgeWords[i * 2];
        const v = prog.peerEdgeWords[i * 2 + 1];
        if ((choicesArr[u] >>> 0) === (choicesArr[v] >>> 0)) {
            if (u < 32) maskLo |= (1 << u); else maskHi |= (1 << (u - 32));
            if (v < 32) maskLo |= (1 << v); else maskHi |= (1 << (v - 32));
        }
    }
    const pop32 = (x) => {
        let v = x >>> 0;
        v = v - ((v >>> 1) & 0x55555555);
        v = (v & 0x33333333) + ((v >>> 2) & 0x33333333);
        return (((v + (v >>> 4)) & 0x0F0F0F0F) * 0x01010101) >>> 24;
    };
    let conflictNodes = pop32(maskLo) + pop32(maskHi);
    for (let i = 0; i < prog.numForbidPairs; i++) {
        const a1 = prog.forbidPairWords[i * 4 + 0];
        const c1 = prog.forbidPairWords[i * 4 + 1];
        const a2 = prog.forbidPairWords[i * 4 + 2];
        const c2 = prog.forbidPairWords[i * 4 + 3];
        if ((choicesArr[a1] >>> 0) === c1 && (choicesArr[a2] >>> 0) === c2) {
            conflictNodes++;
        }
    }
    return conflictNodes >>> 0;
}

function edgeIsHardViolCPU(prog, u, v, cu, cv) {
    const a = u < v ? u : v;
    const b = u < v ? v : u;
    const ca = u < v ? cu : cv;
    const cb = u < v ? cv : cu;
    if (ca === cb) {
        for (let i = 0; i < prog.numPeerEdges; i++) {
            if (prog.peerEdgeWords[i * 2] === a && prog.peerEdgeWords[i * 2 + 1] === b) {
                return true;
            }
        }
    }
    for (let i = 0; i < prog.numForbidPairs; i++) {
        if (
            prog.forbidPairWords[i * 4 + 0] === a &&
            prog.forbidPairWords[i * 4 + 1] === ca &&
            prog.forbidPairWords[i * 4 + 2] === b &&
            prog.forbidPairWords[i * 4 + 3] === cb
        ) {
            return true;
        }
    }
    return false;
}

function runVmCoreCPU(prog, axisChannelsWords, choicesArr, globalStep, stopBeforeCollars = false) {
    const regs = new Array(DSL_MAX_REGS).fill(0n);
    const P = prog.numAxes;
    const maxCh = prog.maxChannels;
    for (let p = 0; p < P; p++) {
        const ch = choicesArr[p] >>> 0;
        regs[p] = unpackU32PairToQ20(axisChannelsWords, (p * maxCh + ch) * 2);
    }

    let rawScore = 0n;
    let secScore = 0n;
    let violTotal = 0n;
    let softPen = 0n;
    let refuted = false;
    let inconclusive = false;

    const endPc = stopBeforeCollars ? prog.pcBeforeCollars : prog.numInsts;
    const bc = prog.bytecodeWords;
    let pc = 0;
    let guard = 0;

    while (pc < endPc && guard < 4096) {
        guard++;
        const base = pc * 4;
        const op = bc[base];
        const dst = bc[base + 1];
        const a = bc[base + 2];
        const b = bc[base + 3];

        if (op === DSL_OP.HALT) break;
        switch (op) {
            case DSL_OP.NOP: break;
            case DSL_OP.LOAD_CONST: regs[dst] = prog.constBigs[a]; break;
            case DSL_OP.MOV: regs[dst] = regs[a]; break;
            case DSL_OP.LOAD_CH_IDX: regs[dst] = BigInt(choicesArr[a] >>> 0) << 20n; break;
            case DSL_OP.LOAD_STEP: regs[dst] = BigInt(globalStep >>> 0) << 20n; break;
            case DSL_OP.NEG: regs[dst] = q20Neg(regs[a]); break;
            case DSL_OP.NOT: regs[dst] = regs[a] !== 0n ? 0n : DSL_Q20_ONE; break;
            case DSL_OP.ADD: regs[dst] = q20Add(regs[a], regs[b]); break;
            case DSL_OP.SUB: regs[dst] = q20Sub(regs[a], regs[b]); break;
            case DSL_OP.MUL: regs[dst] = q20Mul(regs[a], regs[b]); break;
            case DSL_OP.DIV: regs[dst] = q20Div(regs[a], regs[b]); break;
            case DSL_OP.MOD: regs[dst] = q20Mod(regs[a], regs[b]); break;
            case DSL_OP.POW: regs[dst] = q20Pow(regs[a], regs[b]); break;
            case DSL_OP.EQ: regs[dst] = regs[a] === regs[b] ? DSL_Q20_ONE : 0n; break;
            case DSL_OP.NE: regs[dst] = regs[a] !== regs[b] ? DSL_Q20_ONE : 0n; break;
            case DSL_OP.LT: regs[dst] = regs[a] < regs[b] ? DSL_Q20_ONE : 0n; break;
            case DSL_OP.LE: regs[dst] = regs[a] <= regs[b] ? DSL_Q20_ONE : 0n; break;
            case DSL_OP.GT: regs[dst] = regs[a] > regs[b] ? DSL_Q20_ONE : 0n; break;
            case DSL_OP.GE: regs[dst] = regs[a] >= regs[b] ? DSL_Q20_ONE : 0n; break;
            case DSL_OP.AND: regs[dst] = (regs[a] !== 0n && regs[b] !== 0n) ? DSL_Q20_ONE : 0n; break;
            case DSL_OP.OR: regs[dst] = (regs[a] !== 0n || regs[b] !== 0n) ? DSL_Q20_ONE : 0n; break;
            case DSL_OP.JZ:
                if (regs[dst] === 0n) { pc = a; continue; }
                break;
            case DSL_OP.JNZ:
                if (regs[dst] !== 0n) { pc = a; continue; }
                break;
            case DSL_OP.JMP:
                pc = a;
                continue;
            case DSL_OP.ABS: regs[dst] = q20Abs(regs[a]); break;
            case DSL_OP.MIN: regs[dst] = regs[a] < regs[b] ? regs[a] : regs[b]; break;
            case DSL_OP.MAX: regs[dst] = regs[a] > regs[b] ? regs[a] : regs[b]; break;
            case DSL_OP.FLOOR: regs[dst] = q20Floor(regs[a]); break;
            case DSL_OP.CEIL: regs[dst] = q20Ceil(regs[a]); break;
            case DSL_OP.ROUND: regs[dst] = q20Round(regs[a]); break;
            case DSL_OP.SQRT: regs[dst] = q20Sqrt(regs[a]); break;
            case DSL_OP.COS: regs[dst] = q20Cos(regs[a]); break;
            case DSL_OP.SIN: regs[dst] = q20Sin(regs[a]); break;
            case DSL_OP.TANH: regs[dst] = q20Tanh(regs[a]); break;
            case DSL_OP.EXP: regs[dst] = q20Exp(regs[a]); break;
            case DSL_OP.LOG: regs[dst] = q20Log(regs[a]); break;
            case DSL_OP.GEXP: regs[dst] = q20Gexp(regs[a]); break;
            case DSL_OP.GLOG: regs[dst] = q20Glog(regs[a]); break;
            case DSL_OP.PSIG: regs[dst] = q20Psig(regs[a]); break;
            case DSL_OP.GSINH: regs[dst] = q20Gsinh(regs[a]); break;
            case DSL_OP.SIGMAG: regs[dst] = q20Sigmag(regs[a]); break;
            case DSL_OP.BIT_XOR: {
                const v = (q20ToI32Trunc(regs[a]) ^ q20ToI32Trunc(regs[b])) | 0;
                regs[dst] = BigInt(v) << 20n;
                break;
            }
            case DSL_OP.BIT_AND: {
                const v = (q20ToI32Trunc(regs[a]) & q20ToI32Trunc(regs[b])) | 0;
                regs[dst] = BigInt(v) << 20n;
                break;
            }
            case DSL_OP.BIT_OR: {
                const v = (q20ToI32Trunc(regs[a]) | q20ToI32Trunc(regs[b])) | 0;
                regs[dst] = BigInt(v) << 20n;
                break;
            }
            case DSL_OP.CYC_DIST3: {
                const r1 = b & 0xFFFF;
                const r2 = (b >>> 16) & 0xFFFF;
                const per = regs[r2] > 1n ? regs[r2] : 1n;
                const raw = q20Mod(q20Abs(q20Sub(regs[a], regs[r1])), per);
                const comp = q20Sub(per, raw);
                regs[dst] = raw < comp ? raw : comp;
                break;
            }
            case DSL_OP.ADD_OBJ: rawScore = q20Add(rawScore, regs[a]); break;
            case DSL_OP.SET_SEC: secScore = regs[a]; break;
            case DSL_OP.CHECK_INV:
                if (regs[a] === 0n) refuted = true;
                break;
            case DSL_OP.ADD_VIOL:
                if (regs[a] > 0n) violTotal = q20Add(violTotal, regs[a]);
                break;
            case DSL_OP.CHECK_COLLAR:
                if (regs[a] === 0n) {
                    softPen = q20Add(softPen, prog.constBigs[dst]);
                    inconclusive = true;
                }
                break;
            default:
                break;
        }
        pc++;
    }

    return { rawScore, secScore, violTotal, softPen, refuted, inconclusive };
}

export function evaluateDslBytecodeBatchCPU(prog, axisChannelsWords, candidates, {
    globalStep = 0,
    parityOk = true
} = {}) {
    const B = candidates.length;
    const outWords = new Uint32Array(B * DSL_OUT_WORDS_PER_CAND);
    const P = prog.numAxes;
    const vf = prog.verifiers;
    const localCh = new Uint32Array(QCSP_GEN_EXT_MAX_AXES);

    for (let i = 0; i < B; i++) {
        const chSrc = candidates[i].choices || candidates[i];
        localCh.fill(0);
        for (let p = 0; p < P; p++) localCh[p] = (chSrc[p] | 0) >>> 0;

        const baseVm = runVmCoreCPU(prog, axisChannelsWords, localCh, globalStep, false);
        let refuted = baseVm.refuted || !parityOk;
        let inconclusive = baseVm.inconclusive;
        let softPen = baseVm.softPen;
        let violTotal = baseVm.violTotal;

        const cspConflicts = countHardCspConflictsCPU(prog, localCh);
        if (cspConflicts > 0) {
            violTotal = q20Add(violTotal, BigInt(cspConflicts * 10) << 20n);
            if (vf.checkCspCollision) refuted = true;
        }

        let sameSheetCrossovers = 0;
        if (vf.checkNonCrossing && prog.numShellEdges > 0) {
            let hardShell = 0;
            let nonCross = 0;
            for (let ei = 0; ei < prog.numShellEdges; ei++) {
                const u = prog.shellEdgeWords[ei * 2];
                const v = prog.shellEdgeWords[ei * 2 + 1];
                const cu = localCh[u];
                const cv = localCh[v];
                if (edgeIsHardViolCPU(prog, u, v, cu, cv)) {
                    hardShell++;
                } else if (((cu & 1) === (cv & 1)) && cu > cv) {
                    sameSheetCrossovers++;
                } else {
                    nonCross++;
                }
            }
            const cohQ20 = (BigInt(nonCross) << 20n) / BigInt(prog.numShellEdges);
            if (hardShell > 0) {
                refuted = true;
            } else if (sameSheetCrossovers > vf.ncMaxCrossings || cohQ20 < vf.ncMinCoherenceQ20) {
                if (vf.ncStrict) {
                    refuted = true;
                } else {
                    inconclusive = true;
                    const crossPen = (BigInt(sameSheetCrossovers * 3) << 19n); // 1.5 * crossovers in Q20
                    softPen = q20Add(softPen, q20Add(vf.ncPenaltyQ20, crossPen));
                }
            }
        }

        if (vf.checkStability && vf.stabMaxAxes > 0) {
            let worstDrop = 0n;
            let neighborCollapsed = false;
            for (let a = 0; a < vf.stabMaxAxes && !neighborCollapsed; a++) {
                const flags = prog.axisStaticFlags[a];
                const C = flags & 0xFF;
                const isPeriodic = ((flags >>> 8) & 1) !== 0;
                const isLocked = ((flags >>> 9) & 1) !== 0;
                if (C <= 1 || isLocked) continue;
                const ch = localCh[a];
                const nbrs = [];
                if (isPeriodic) {
                    nbrs.push((ch + 1) % C);
                    if (C > 2) nbrs.push((ch + C - 1) % C);
                } else {
                    if (ch + 1 < C) nbrs.push(ch + 1);
                    if (ch > 0) nbrs.push(ch - 1);
                }
                for (let ni = 0; ni < nbrs.length; ni++) {
                    localCh[a] = nbrs[ni] >>> 0;
                    if (countHardCspConflictsCPU(prog, localCh) > 0) {
                        neighborCollapsed = true;
                        break;
                    }
                    const pertVm = runVmCoreCPU(prog, axisChannelsWords, localCh, globalStep, true);
                    if (pertVm.refuted) {
                        neighborCollapsed = true;
                        break;
                    }
                    const drop = q20Sub(baseVm.rawScore, pertVm.rawScore);
                    if (drop > worstDrop) worstDrop = drop;
                }
                localCh[a] = ch;
            }
            if (neighborCollapsed) {
                inconclusive = true;
                softPen = q20Add(softPen, q20Add(vf.stabPenaltyQ20, 6n << 20n));
            } else if (worstDrop > vf.stabMaxDropQ20) {
                inconclusive = true;
                softPen = q20Add(softPen, vf.stabPenaltyQ20);
            }
        }

        const verdictCode = refuted
            ? DSL_VERDICT_CODE.REFUTED
            : (inconclusive ? DSL_VERDICT_CODE.INCONCLUSIVE : DSL_VERDICT_CODE.CONFIRMED);

        let adjScore;
        if (verdictCode === DSL_VERDICT_CODE.REFUTED) {
            const minus50 = -(50n << 20n);
            const dropped = q20Sub(baseVm.rawScore, 50n << 20n);
            adjScore = dropped < minus50 ? dropped : minus50;
        } else {
            adjScore = q20Sub(baseVm.rawScore, softPen);
        }

        if (verdictCode === DSL_VERDICT_CODE.CONFIRMED) {
            violTotal = 0n;
        }

        const gloat16 = encodeGloat16Uniform252FromQ20(adjScore);
        const oBase = i * DSL_OUT_WORDS_PER_CAND;
        packQ20ToU32Pair(adjScore, outWords, oBase + 0);
        packQ20ToU32Pair(baseVm.rawScore, outWords, oBase + 2);
        packQ20ToU32Pair(violTotal, outWords, oBase + 4);
        outWords[oBase + 6] = (verdictCode | ((cspConflicts & 0xFFF) << 4) | ((sameSheetCrossovers & 0xFFFF) << 16)) >>> 0;
        outWords[oBase + 7] = (gloat16 | ((encodeGloat16Uniform252FromQ20(baseVm.secScore) & 0xFFFF) << 16)) >>> 0;
    }

    return outWords;
}

export function decodeDslBatchResults(outWords, count) {
    const results = new Array(count);
    for (let i = 0; i < count; i++) {
        const base = i * DSL_OUT_WORDS_PER_CAND;
        const adjQ20 = unpackU32PairToQ20(outWords, base + 0);
        const rawQ20 = unpackU32PairToQ20(outWords, base + 2);
        const violQ20 = unpackU32PairToQ20(outWords, base + 4);
        const meta = outWords[base + 6] >>> 0;
        const gloatMeta = outWords[base + 7] >>> 0;
        const verdictCode = meta & 0xF;
        results[i] = {
            adjustedScore: q20BigIntToNumber(adjQ20),
            rawScore: q20BigIntToNumber(rawQ20),
            violation: q20BigIntToNumber(violQ20),
            adjQ20,
            rawQ20,
            violQ20,
            verdictCode,
            verdict: verdictCodeToKleene3(verdictCode),
            collapsed: verdictCode === DSL_VERDICT_CODE.REFUTED,
            cspConflicts: (meta >>> 4) & 0xFFF,
            sameSheetCrossovers: (meta >>> 16) & 0xFFFF,
            gloat16: gloatMeta & 0xFFFF
        };
    }
    return results;
}

function isProbeBetterQ20(aConf, aAdj, aViol, aRaw, bConf, bAdj, bViol, bRaw) {
    if (aConf !== bConf) return aConf;
    if (aConf) return aAdj > bAdj;
    if (aViol !== bViol) return aViol < bViol;
    return aRaw > bRaw;
}

function roundLinearInterpQ20(loQ20, hiQ20, idx, denom, integerSnap) {
    const span = hiQ20 - loQ20;
    const dBig = BigInt(denom);
    const num = span * BigInt(idx);
    const offset = num >= 0n
        ? ((num + (dBig >> 1n)) / dBig)
        : -(((-num) + (dBig >> 1n)) / dBig);
    const rawV = loQ20 + offset;
    return integerSnap ? q20Round(rawV) : rawV;
}

/**
 * Bit-Exact CPU Reference Mirror for `qcsp_adapt_dynamic_range`.
 * Mutates `axisChannelsWords` and `marginalTable` in place identically to WebGPU VRAM buffers.
 */
export function adaptDynamicRangeWindowsCPU({
    numAxes,
    maxChannels,
    offMarginal,
    dynDescWords,
    bestTrialValsWords,
    probeChannelsFlat,
    probeEvalWords,
    axisChannelsWords,
    marginalTable
}) {
    const adaptOutWords = new Uint32Array(numAxes * DSL_ADAPT_WORDS_PER_AXIS);

    for (let p = 0; p < numAxes; p++) {
        const dBase = p * 16;
        const flags = dynDescWords[dBase + 0] >>> 0;
        if ((flags & 1) === 0) continue;

        const isPeriodic = ((flags >>> 1) & 1) !== 0;
        const integerSnap = ((flags >>> 2) & 1) !== 0;
        const C = dynDescWords[dBase + 1] >>> 0;
        const probeOff = dynDescWords[dBase + 2] >>> 0;
        const probeCnt = dynDescWords[dBase + 3] >>> 0;
        if (C < 3 || probeCnt < 2) continue;

        const hardLo = unpackU32PairToQ20(dynDescWords, dBase + 4);
        const hardHi = unpackU32PairToQ20(dynDescWords, dBase + 6);
        const minSpan = unpackU32PairToQ20(dynDescWords, dBase + 8);
        const curLo = unpackU32PairToQ20(dynDescWords, dBase + 10);
        const curHi = unpackU32PairToQ20(dynDescWords, dBase + 12);
        const hasBt = (dynDescWords[dBase + 15] >>> 0) !== 0;
        const btValQ20 = unpackU32PairToQ20(bestTrialValsWords, p * 2);

        const curSpan = (curHi - curLo) > 1n ? (curHi - curLo) : 1n;

        const readProbe = (pi) => {
            const eb = (probeOff + pi) * DSL_OUT_WORDS_PER_CAND;
            const vCode = probeEvalWords[eb + 6] & 0xF;
            return {
                ch: probeChannelsFlat[probeOff + pi] >>> 0,
                conf: vCode === DSL_VERDICT_CODE.CONFIRMED,
                adj: unpackU32PairToQ20(probeEvalWords, eb + 0),
                raw: unpackU32PairToQ20(probeEvalWords, eb + 2),
                viol: unpackU32PairToQ20(probeEvalWords, eb + 4)
            };
        };

        let bestPi = 0;
        let bestP = readProbe(0);
        let loP = bestP;
        let hiP = readProbe(probeCnt - 1);
        for (let pi = 0; pi < probeCnt; pi++) {
            const pr = readProbe(pi);
            if (pr.ch === 0) loP = pr;
            if (pr.ch === C - 1) hiP = pr;
            if (pi > 0 && isProbeBetterQ20(pr.conf, pr.adj, pr.viol, pr.raw, bestP.conf, bestP.adj, bestP.viol, bestP.raw)) {
                bestP = pr;
                bestPi = pi;
            }
        }

        const bestCh = bestP.ch;
        const bestVal = unpackU32PairToQ20(axisChannelsWords, (p * maxChannels + bestCh) * 2);

        let modeCode = 0; // 1=expand_low, 2=expand_high, 3=focalize_interior
        let nextSpan = curSpan;
        let centerVal = bestVal;

        const minSpanMargin = minSpan + (minSpan >> 5n); // ~1.03125 * minSpan
        if (bestCh <= 1 && curLo > hardLo) {
            modeCode = 1;
            nextSpan = q20Mul(curSpan, PHI_Q20);
            centerVal = bestVal - (nextSpan >> 2n);
        } else if (bestCh >= C - 2 && curHi < hardHi) {
            modeCode = 2;
            nextSpan = q20Mul(curSpan, PHI_Q20);
            centerVal = bestVal + (nextSpan >> 2n);
        } else if (
            bestCh >= 2 &&
            bestCh <= C - 3 &&
            curSpan > minSpanMargin &&
            isProbeBetterQ20(bestP.conf, bestP.adj, bestP.viol, bestP.raw, loP.conf, loP.adj, loP.viol, loP.raw) &&
            isProbeBetterQ20(bestP.conf, bestP.adj, bestP.viol, bestP.raw, hiP.conf, hiP.adj, hiP.viol, hiP.raw)
        ) {
            modeCode = 3;
            const contracted = q20Mul(curSpan, INV_PHI_Q20);
            nextSpan = contracted > minSpan ? contracted : minSpan;
            centerVal = (hasBt && bestP.conf) ? btValQ20 : bestVal;
        }

        if (modeCode === 0) continue;

        const halfSpan = nextSpan >> 1n;
        let newLo = (centerVal - halfSpan) > hardLo ? (centerVal - halfSpan) : hardLo;
        let newHi = (centerVal + halfSpan) < hardHi ? (centerVal + halfSpan) : hardHi;
        if ((newHi - newLo) < minSpan) {
            const mid = (newLo + newHi) >> 1n;
            const halfMin = minSpan >> 1n;
            newLo = (mid - halfMin) > hardLo ? (mid - halfMin) : hardLo;
            newHi = (newLo + minSpan) < hardHi ? (newLo + minSpan) : hardHi;
        }
        if (integerSnap && (newHi - newLo) < (BigInt(C - 1) << 20n)) {
            const midRounded = q20Round((newLo + newHi) >> 1n);
            newLo = midRounded - (BigInt((C - 1) >> 1) << 20n);
            newHi = newLo + (BigInt(C - 1) << 20n);
        }

        const denom = isPeriodic ? C : (C - 1);
        const nextChQ20 = new Array(C);
        for (let c = 0; c < C; c++) {
            nextChQ20[c] = roundLinearInterpQ20(newLo, newHi, c, denom, integerSnap);
        }
        const actualLo = nextChQ20[0];
        const actualHi = nextChQ20[C - 1];
        if (actualLo === curLo && actualHi === curHi) continue;

        const oldNum = new Array(C);
        const oldMarg = new Int32Array(C);
        for (let c = 0; c < C; c++) {
            oldNum[c] = unpackU32PairToQ20(axisChannelsWords, (p * maxChannels + c) * 2);
            oldMarg[c] = marginalTable[offMarginal + p * maxChannels + c];
        }

        for (let c = 0; c < C; c++) {
            packQ20ToU32Pair(nextChQ20[c], axisChannelsWords, (p * maxChannels + c) * 2);
            let nearestOld = 0;
            let bestDist = q20Abs(oldNum[0] - nextChQ20[c]);
            for (let oc = 1; oc < C; oc++) {
                const d = q20Abs(oldNum[oc] - nextChQ20[c]);
                if (d < bestDist) {
                    bestDist = d;
                    nearestOld = oc;
                }
            }
            const m = oldMarg[nearestOld] | 0;
            const remapped = m >= 0 ? (((m * 3) >> 2) | 0) : (-((((-m) * 3) >> 2)) | 0);
            marginalTable[offMarginal + p * maxChannels + c] = remapped;
        }

        let newRefCh = 0;
        let bestRefDist = q20Abs(nextChQ20[0] - centerVal);
        for (let c = 1; c < C; c++) {
            const d = q20Abs(nextChQ20[c] - centerVal);
            if (d < bestRefDist) {
                bestRefDist = d;
                newRefCh = c;
            }
        }

        packQ20ToU32Pair(actualLo, dynDescWords, dBase + 10);
        packQ20ToU32Pair(actualHi, dynDescWords, dBase + 12);

        const oBase = p * DSL_ADAPT_WORDS_PER_AXIS;
        adaptOutWords[oBase + 0] = 1;
        adaptOutWords[oBase + 1] = modeCode >>> 0;
        adaptOutWords[oBase + 2] = newRefCh >>> 0;
        adaptOutWords[oBase + 3] = (probeOff + bestPi) >>> 0;
        packQ20ToU32Pair(actualLo, adaptOutWords, oBase + 4);
        packQ20ToU32Pair(actualHi, adaptOutWords, oBase + 6);
        packQ20ToU32Pair(centerVal, adaptOutWords, oBase + 8);
    }

    return adaptOutWords;
}

// ---------------------------------------------------------------------------
// 5. Pure-Integer WGSL Compute Shaders (`qcsp_dsl_bytecode_eval`, `qcsp_adapt_dynamic_range`)
// ---------------------------------------------------------------------------

const WGSL_I64_Q20_LIB = /* wgsl */ `
const Q20_ONE_LO: u32 = 1048576u;
const Q20_HALF_LO: u32 = 524288u;
const MAX_Q20_LO: u32 = 0xFFFFFFFFu;
const MAX_Q20_HI: u32 = 0x3FFFFFFFu;

const PHI_Q20_LO: u32 = 1696631u;
const INV_PHI_Q20_LO: u32 = 648055u;
const LN_PHI_Q20_LO: u32 = 504589u;
const INV_LN_PHI_Q20_LO: u32 = 2178846u;
const PI_Q20_LO: u32 = 3294199u;
const TWO_PI_Q20_LO: u32 = 6588397u;
const HALF_PI_Q20_LO: u32 = 1647099u;

fn i64_zero() -> vec2<u32> { return vec2<u32>(0u, 0u); }
fn i64_one_q20() -> vec2<u32> { return vec2<u32>(Q20_ONE_LO, 0u); }
fn i64_max_pos() -> vec2<u32> { return vec2<u32>(MAX_Q20_LO, MAX_Q20_HI); }

fn i64_is_zero(a: vec2<u32>) -> bool { return a.x == 0u && a.y == 0u; }
fn i64_is_neg(a: vec2<u32>) -> bool { return (a.y & 0x80000000u) != 0u; }
fn i64_eq(a: vec2<u32>, b: vec2<u32>) -> bool { return a.x == b.x && a.y == b.y; }

fn i64_lt(a: vec2<u32>, b: vec2<u32>) -> bool {
    let sa = bitcast<i32>(a.y);
    let sb = bitcast<i32>(b.y);
    return (sa < sb) || (sa == sb && a.x < b.x);
}
fn i64_le(a: vec2<u32>, b: vec2<u32>) -> bool { return i64_eq(a, b) || i64_lt(a, b); }
fn i64_gt(a: vec2<u32>, b: vec2<u32>) -> bool { return i64_lt(b, a); }
fn i64_ge(a: vec2<u32>, b: vec2<u32>) -> bool { return i64_le(b, a); }

fn i64_raw_neg(a: vec2<u32>) -> vec2<u32> {
    let nlo = (~a.x) + 1u;
    let carry = select(0u, 1u, nlo == 0u);
    let nhi = (~a.y) + carry;
    return vec2<u32>(nlo, nhi);
}

fn i64_clamp_q20(a: vec2<u32>) -> vec2<u32> {
    let mp = i64_max_pos();
    let mn = i64_raw_neg(mp);
    if (i64_lt(mp, a)) { return mp; }
    if (i64_lt(a, mn)) { return mn; }
    return a;
}

fn i64_raw_add(a: vec2<u32>, b: vec2<u32>) -> vec2<u32> {
    let lo = a.x + b.x;
    let carry = select(0u, 1u, lo < a.x);
    let hi = a.y + b.y + carry;
    return vec2<u32>(lo, hi);
}

fn i64_add(a: vec2<u32>, b: vec2<u32>) -> vec2<u32> {
    return i64_clamp_q20(i64_raw_add(a, b));
}

fn i64_neg(a: vec2<u32>) -> vec2<u32> {
    return i64_clamp_q20(i64_raw_neg(a));
}

fn i64_sub(a: vec2<u32>, b: vec2<u32>) -> vec2<u32> {
    return i64_clamp_q20(i64_raw_add(a, i64_raw_neg(b)));
}

fn i64_abs(a: vec2<u32>) -> vec2<u32> {
    return select(a, i64_neg(a), i64_is_neg(a));
}

fn u64_shl(a: vec2<u32>, sh: u32) -> vec2<u32> {
    if (sh == 0u) { return a; }
    if (sh >= 64u) { return vec2<u32>(0u, 0u); }
    if (sh >= 32u) { return vec2<u32>(0u, a.x << (sh - 32u)); }
    return vec2<u32>(a.x << sh, (a.y << sh) | (a.x >> (32u - sh)));
}

fn u64_shr(a: vec2<u32>, sh: u32) -> vec2<u32> {
    if (sh == 0u) { return a; }
    if (sh >= 64u) { return vec2<u32>(0u, 0u); }
    if (sh >= 32u) { return vec2<u32>(a.y >> (sh - 32u), 0u); }
    return vec2<u32>((a.x >> sh) | (a.y << (32u - sh)), a.y >> sh);
}

fn i64_sar(a: vec2<u32>, sh: u32) -> vec2<u32> {
    if (sh == 0u) { return a; }
    if (!i64_is_neg(a)) { return u64_shr(a, sh); }
    if (sh >= 63u) { return vec2<u32>(0xFFFFFFFFu, 0xFFFFFFFFu); }
    if (sh >= 32u) {
        let s_hi = bitcast<u32>(bitcast<i32>(a.y) >> (sh - 32u));
        return vec2<u32>(s_hi, 0xFFFFFFFFu);
    }
    let lo = (a.x >> sh) | (a.y << (32u - sh));
    let hi = bitcast<u32>(bitcast<i32>(a.y) >> sh);
    return vec2<u32>(lo, hi);
}

fn i64_shl20_u32(v: u32) -> vec2<u32> {
    return vec2<u32>(v << 20u, v >> 12u);
}

fn i64_shl20_i32(v: i32) -> vec2<u32> {
    if (v >= 0) { return i64_shl20_u32(u32(v)); }
    return i64_raw_neg(i64_shl20_u32(0u - u32(v)));
}

fn i64_to_i32_trunc(a: vec2<u32>) -> i32 {
    let neg = i64_is_neg(a);
    let ua = select(a, i64_raw_neg(a), neg);
    let sh = u64_shr(ua, 20u);
    let clamped = select(sh.x, 0x7FFFFFFFu, sh.y > 0u || sh.x > 0x7FFFFFFFu);
    return select(i32(clamped), -i32(clamped), neg);
}

fn umul32_64(x: u32, y: u32) -> vec2<u32> {
    let x0 = x & 0xFFFFu;
    let x1 = x >> 16u;
    let y0 = y & 0xFFFFu;
    let y1 = y >> 16u;
    let p00 = x0 * y0;
    let p01 = x0 * y1;
    let p10 = x1 * y0;
    let p11 = x1 * y1;
    let mid0 = (p00 >> 16u) + (p01 & 0xFFFFu) + (p10 & 0xFFFFu);
    let lo = (p00 & 0xFFFFu) | ((mid0 & 0xFFFFu) << 16u);
    let hi = p11 + (p01 >> 16u) + (p10 >> 16u) + (mid0 >> 16u);
    return vec2<u32>(lo, hi);
}

fn i64_mul_q20(a: vec2<u32>, b: vec2<u32>) -> vec2<u32> {
    if (i64_is_zero(a) || i64_is_zero(b)) { return i64_zero(); }
    let neg = i64_is_neg(a) != i64_is_neg(b);
    let ua = i64_abs(a);
    let ub = i64_abs(b);

    let p00 = umul32_64(ua.x, ub.x);
    let p01 = umul32_64(ua.x, ub.y);
    let p10 = umul32_64(ua.y, ub.x);
    let p11 = umul32_64(ua.y, ub.y);

    let w0 = p00.x;
    let s1a = p00.y + p01.x;
    let c1a = select(0u, 1u, s1a < p00.y);
    let w1 = s1a + p10.x;
    let c1b = select(0u, 1u, w1 < s1a);
    let carry1 = c1a + c1b;

    let s2a = p11.x + p01.y;
    let c2a = select(0u, 1u, s2a < p11.x);
    let s2b = s2a + p10.y;
    let c2b = select(0u, 1u, s2b < s2a);
    let w2 = s2b + carry1;
    let c2c = select(0u, 1u, w2 < s2b);
    let w3 = p11.y + c2a + c2b + c2c;

    var mag = vec2<u32>((w0 >> 20u) | (w1 << 12u), (w1 >> 20u) | (w2 << 12u));
    if (w3 > 0u || (w2 >> 18u) != 0u || (mag.y > MAX_Q20_HI)) {
        mag = i64_max_pos();
    }
    return select(mag, i64_raw_neg(mag), neg);
}

// 96-bit >= 64-bit unsigned compare
fn u96_ge_u64(r: vec3<u32>, d: vec2<u32>) -> bool {
    if (r.z > 0u) { return true; }
    return (r.y > d.y) || (r.y == d.y && r.x >= d.x);
}

fn u96_sub_u64(r: vec3<u32>, d: vec2<u32>) -> vec3<u32> {
    let lo = r.x - d.x;
    let b0 = select(0u, 1u, r.x < d.x);
    let t1 = r.y - d.y;
    let b1a = select(0u, 1u, r.y < d.y);
    let mid = t1 - b0;
    let b1b = select(0u, 1u, t1 < b0);
    let hi = r.z - (b1a + b1b);
    return vec3<u32>(lo, mid, hi);
}

// Exact restoring division: floor((ua << 20) / ub), zero hardware '/'
fn i64_div_q20(a: vec2<u32>, b: vec2<u32>) -> vec2<u32> {
    if (i64_is_zero(a) || i64_is_zero(b)) { return i64_zero(); }
    let neg = i64_is_neg(a) != i64_is_neg(b);
    let ua = i64_abs(a);
    let ub = i64_abs(b);

    let num = vec3<u32>(ua.x << 20u, (ua.y << 20u) | (ua.x >> 12u), ua.y >> 12u);
    var rem = vec3<u32>(0u, 0u, 0u);
    var q = vec3<u32>(0u, 0u, 0u);

    for (var step: u32 = 0u; step < 84u; step += 1u) {
        let bit_idx = 83u - step;
        let limb = bit_idx >> 5u;
        let bsh = bit_idx & 31u;
        let w = select(select(num.x, num.y, limb == 1u), num.z, limb == 2u);
        let in_bit = (w >> bsh) & 1u;

        rem = vec3<u32>(
            (rem.x << 1u) | in_bit,
            (rem.y << 1u) | (rem.x >> 31u),
            (rem.z << 1u) | (rem.y >> 31u)
        );
        if (u96_ge_u64(rem, ub)) {
            rem = u96_sub_u64(rem, ub);
            if (limb == 0u) { q.x = q.x | (1u << bsh); }
            else if (limb == 1u) { q.y = q.y | (1u << bsh); }
            else { q.z = q.z | (1u << bsh); }
        }
    }

    var mag = vec2<u32>(q.x, q.y);
    if (q.z > 0u || mag.y > MAX_Q20_HI) {
        mag = i64_max_pos();
    }
    return select(mag, i64_raw_neg(mag), neg);
}

// Exact 64-bit unsigned remainder ua % ub, zero hardware '%'
fn u64_mod_u64(ua: vec2<u32>, ub: vec2<u32>) -> vec2<u32> {
    if (i64_is_zero(ua) || i64_is_zero(ub)) { return i64_zero(); }
    var rem = vec3<u32>(0u, 0u, 0u);
    for (var step: u32 = 0u; step < 64u; step += 1u) {
        let bit_idx = 63u - step;
        let w = select(ua.x, ua.y, bit_idx >= 32u);
        let in_bit = (w >> (bit_idx & 31u)) & 1u;
        rem = vec3<u32>(
            (rem.x << 1u) | in_bit,
            (rem.y << 1u) | (rem.x >> 31u),
            (rem.z << 1u) | (rem.y >> 31u)
        );
        if (u96_ge_u64(rem, ub)) {
            rem = u96_sub_u64(rem, ub);
        }
    }
    return vec2<u32>(rem.x, rem.y);
}

fn i64_mod_q20(a: vec2<u32>, b: vec2<u32>) -> vec2<u32> {
    if (i64_is_zero(a) || i64_is_zero(b)) { return i64_zero(); }
    let neg = i64_is_neg(a);
    let rem = u64_mod_u64(i64_abs(a), i64_abs(b));
    return select(rem, i64_raw_neg(rem), neg);
}

// Exact 64-bit unsigned floor(ua / d32) for small u32 divisor d32 > 0, zero hardware '/'
fn u64_div_u32(ua: vec2<u32>, d32: u32) -> vec2<u32> {
    if (i64_is_zero(ua) || d32 == 0u) { return i64_zero(); }
    let ub = vec2<u32>(d32, 0u);
    var rem = vec3<u32>(0u, 0u, 0u);
    var q = vec2<u32>(0u, 0u);
    for (var step: u32 = 0u; step < 64u; step += 1u) {
        let bit_idx = 63u - step;
        let w = select(ua.x, ua.y, bit_idx >= 32u);
        let bsh = bit_idx & 31u;
        let in_bit = (w >> bsh) & 1u;
        rem = vec3<u32>(
            (rem.x << 1u) | in_bit,
            (rem.y << 1u) | (rem.x >> 31u),
            (rem.z << 1u) | (rem.y >> 31u)
        );
        if (u96_ge_u64(rem, ub)) {
            rem = u96_sub_u64(rem, ub);
            if (bit_idx >= 32u) { q.y = q.y | (1u << bsh); }
            else { q.x = q.x | (1u << bsh); }
        }
    }
    return q;
}

fn i64_floor_q20(a: vec2<u32>) -> vec2<u32> {
    return vec2<u32>(a.x & 0xFFF00000u, a.y);
}

fn i64_ceil_q20(a: vec2<u32>) -> vec2<u32> {
    return i64_neg(i64_floor_q20(i64_neg(a)));
}

fn i64_round_q20(a: vec2<u32>) -> vec2<u32> {
    return i64_floor_q20(i64_add(a, vec2<u32>(Q20_HALF_LO, 0u)));
}

// Exact 42-step digit-by-digit integer square root of (a << 20)
fn i64_sqrt_q20(a: vec2<u32>) -> vec2<u32> {
    if (i64_is_neg(a) || i64_is_zero(a)) { return i64_zero(); }
    let num = vec3<u32>(a.x << 20u, (a.y << 20u) | (a.x >> 12u), a.y >> 12u);
    var rem = vec2<u32>(0u, 0u);
    var root = vec2<u32>(0u, 0u);

    for (var step: u32 = 0u; step < 42u; step += 1u) {
        let pair_idx = 41u - step;
        let bit_pos = pair_idx * 2u;
        let limb = bit_pos >> 5u;
        let bsh = bit_pos & 31u;
        let w = select(select(num.x, num.y, limb == 1u), num.z, limb == 2u);
        let two_bits = (w >> bsh) & 3u;

        rem = vec2<u32>((rem.x << 2u) | two_bits, (rem.y << 2u) | (rem.x >> 30u));
        let cand = vec2<u32>((root.x << 2u) | 1u, (root.y << 2u) | (root.x >> 30u));
        let ge = (rem.y > cand.y) || (rem.y == cand.y && rem.x >= cand.x);
        if (ge) {
            let nlo = rem.x - cand.x;
            let borrow = select(0u, 1u, rem.x < cand.x);
            rem = vec2<u32>(nlo, rem.y - cand.y - borrow);
            root = vec2<u32>((root.x << 1u) | 1u, (root.y << 1u) | (root.x >> 31u));
        } else {
            root = vec2<u32>(root.x << 1u, (root.y << 1u) | (root.x >> 31u));
        }
    }
    return root;
}

fn u64_msb(a: vec2<u32>) -> u32 {
    if (a.y != 0u) { return 63u - countLeadingZeros(a.y); }
    return 31u - countLeadingZeros(max(1u, a.x));
}

fn i64_glog_q20(a: vec2<u32>) -> vec2<u32> {
    if (i64_is_neg(a) || i64_is_zero(a)) {
        return i64_shl20_i32(-64);
    }
    let msb = u64_msb(a);
    var xn: u32 = 0u;
    if (msb >= 15u) {
        xn = u64_shr(a, msb - 15u).x;
    } else {
        xn = u64_shl(a, 15u - msb).x;
    }
    var base_q: i32 = -1140;
    var u: u32 = 0u;
    if (xn < 46368u) {
        u = ((xn - 28657u) * 30313u) >> 17u;
    } else {
        base_q = 2956;
        u = ((xn - 46368u) * 18734u) >> 17u;
    }
    let parab: u32 = (u * (4096u - u)) >> 12u;
    let u_glog: u32 = u + ((parab * 975u) >> 12u);
    let g_q12: i32 = (i32(msb) - 20) * 5900 + base_q + i32(u_glog);
    if (g_q12 >= 0) {
        return u64_shl(vec2<u32>(u32(g_q12), 0u), 8u);
    }
    return i64_raw_neg(u64_shl(vec2<u32>(0u - u32(g_q12), 0u), 8u));
}

fn i64_gexp_q20(u_q20: vec2<u32>) -> vec2<u32> {
    let u_q12_vec = i64_sar(u_q20, 8u);
    let shifted = i64_raw_add(u_q12_vec, vec2<u32>(118000u, 0u)); // + 20 * 5900
    if (i64_is_neg(shifted) || i64_is_zero(shifted)) { return i64_zero(); }
    let max_q12 = 359900u; // 61 * 5900
    let qu = select(shifted.x, max_q12, shifted.y > 0u || shifted.x > max_q12);
    var oct: u32 = (qu * 2844u) >> 24u;
    if ((oct + 1u) * 5900u <= qu) { oct += 1u; }
    if (oct * 5900u > qu) { oct -= 1u; }
    if (oct > 61u) { oct = 61u; }
    let rem: u32 = qu - oct * 5900u;
    var m: u32 = 32768u;
    if (rem < 4096u) {
        let parab: u32 = (rem * (4096u - rem)) >> 12u;
        let t_adj: u32 = rem - ((parab * 981u) >> 12u);
        m = 32768u + ((20252u * t_adj) >> 12u);
    } else {
        let w: u32 = rem - 4096u;
        let parab: u32 = (w * (4096u - w)) >> 12u;
        let t_adj: u32 = w - ((parab * 981u) >> 12u);
        m = 53020u + ((32768u * t_adj) >> 12u);
    }
    var res = vec2<u32>(m, 0u);
    if (oct >= 15u) {
        res = u64_shl(res, oct - 15u);
    } else {
        let sh = 15u - oct;
        res = vec2<u32>((m + (1u << (sh - 1u))) >> sh, 0u);
    }
    if (res.y > MAX_Q20_HI) { return i64_max_pos(); }
    return res;
}

fn i64_log_q20(a: vec2<u32>) -> vec2<u32> {
    if (i64_is_neg(a) || i64_is_zero(a)) { return i64_shl20_i32(-44); }
    return i64_mul_q20(i64_glog_q20(a), vec2<u32>(LN_PHI_Q20_LO, 0u));
}

fn i64_exp_q20(x: vec2<u32>) -> vec2<u32> {
    return i64_gexp_q20(i64_mul_q20(x, vec2<u32>(INV_LN_PHI_Q20_LO, 0u)));
}

fn i64_psig_q20(u: vec2<u32>) -> vec2<u32> {
    let p28 = i64_shl20_i32(28);
    let m28 = i64_shl20_i32(-28);
    if (i64_lt(p28, u)) { return u; }
    if (i64_lt(u, m28)) { return i64_zero(); }
    return i64_glog_q20(i64_add(i64_one_q20(), i64_gexp_q20(u)));
}

fn i64_gsinh_q20(u: vec2<u32>) -> vec2<u32> {
    let p28 = i64_shl20_i32(28);
    let m28 = i64_shl20_i32(-28);
    var cl = u;
    if (i64_lt(p28, cl)) { cl = p28; }
    if (i64_lt(cl, m28)) { cl = m28; }
    return i64_sub(i64_gexp_q20(cl), i64_gexp_q20(i64_neg(cl)));
}

fn i64_sigmag_q20(u: vec2<u32>) -> vec2<u32> {
    let p28 = i64_shl20_i32(28);
    let m28 = i64_shl20_i32(-28);
    if (i64_le(p28, u)) { return i64_one_q20(); }
    if (i64_le(u, m28)) { return i64_zero(); }
    return i64_div_q20(i64_one_q20(), i64_add(i64_one_q20(), i64_gexp_q20(i64_neg(u))));
}

fn i64_tanh_q20(x: vec2<u32>) -> vec2<u32> {
    let p14 = i64_shl20_i32(14);
    let m14 = i64_shl20_i32(-14);
    if (i64_le(p14, x)) { return i64_one_q20(); }
    if (i64_le(x, m14)) { return i64_neg(i64_one_q20()); }
    let e2x = i64_exp_q20(i64_add(x, x));
    return i64_div_q20(i64_sub(e2x, i64_one_q20()), i64_add(e2x, i64_one_q20()));
}

fn i64_cos_first_quad(z: vec2<u32>) -> vec2<u32> {
    let z2 = i64_mul_q20(z, z);
    var acc = i64_sub(vec2<u32>(1456u, 0u), i64_mul_q20(z2, vec2<u32>(26u, 0u)));
    acc = i64_sub(vec2<u32>(43691u, 0u), i64_mul_q20(z2, acc));
    acc = i64_sub(vec2<u32>(524288u, 0u), i64_mul_q20(z2, acc));
    let res = i64_sub(i64_one_q20(), i64_mul_q20(z2, acc));
    if (i64_lt(i64_one_q20(), res)) { return i64_one_q20(); }
    if (i64_is_neg(res)) { return i64_zero(); }
    return res;
}

fn i64_cos_q20(x: vec2<u32>) -> vec2<u32> {
    let ax = i64_abs(x);
    let two_pi = vec2<u32>(TWO_PI_Q20_LO, 0u);
    let pi_v = vec2<u32>(PI_Q20_LO, 0u);
    let hpi = vec2<u32>(HALF_PI_Q20_LO, 0u);
    let rem = u64_mod_u64(ax, two_pi);
    if (i64_le(rem, hpi)) {
        return i64_cos_first_quad(rem);
    }
    if (i64_le(rem, pi_v)) {
        return i64_neg(i64_cos_first_quad(i64_sub(pi_v, rem)));
    }
    let three_hpi = i64_add(pi_v, hpi);
    if (i64_le(rem, three_hpi)) {
        return i64_neg(i64_cos_first_quad(i64_sub(rem, pi_v)));
    }
    return i64_cos_first_quad(i64_sub(two_pi, rem));
}

fn i64_sin_q20(x: vec2<u32>) -> vec2<u32> {
    return i64_cos_q20(i64_sub(x, vec2<u32>(HALF_PI_Q20_LO, 0u)));
}

fn i64_pow_q20(a: vec2<u32>, b: vec2<u32>) -> vec2<u32> {
    if (i64_is_zero(b)) { return i64_one_q20(); }
    if (i64_eq(b, i64_one_q20())) { return a; }
    if ((b.x & 0xFFFFFu) == 0u) {
        let exp_i = i64_to_i32_trunc(b);
        if (exp_i >= -16 && exp_i <= 16) {
            var e: u32 = select(u32(exp_i), 0u - u32(exp_i), exp_i < 0);
            var base = a;
            var acc = i64_one_q20();
            while (e > 0u) {
                if ((e & 1u) != 0u) { acc = i64_mul_q20(acc, base); }
                e = e >> 1u;
                if (e > 0u) { base = i64_mul_q20(base, base); }
            }
            if (exp_i < 0) { return i64_div_q20(i64_one_q20(), acc); }
            return acc;
        }
    }
    if (i64_is_neg(a) || i64_is_zero(a)) { return i64_zero(); }
    return i64_gexp_q20(i64_mul_q20(b, i64_glog_q20(a)));
}

fn encode_gloat16_u252_from_q20(q: vec2<u32>) -> u32 {
    if (i64_is_zero(q)) { return 0u; }
    let neg = i64_is_neg(q);
    let mag = i64_abs(q);
    let g = i64_glog_q20(mag);
    let g_neg = i64_is_neg(g);
    let g_abs = i64_abs(g);
    // g_abs * 252 (fits in 64 bits since |g| <= 64 * 2^20 -> |g|*252 <= 2^34)
    let p0 = umul32_64(g_abs.x, 252u);
    let p1 = g_abs.y * 252u;
    let prod = vec2<u32>(p0.x, p0.y + p1);
    let rounded = i64_raw_add(prod, vec2<u32>(Q20_HALF_LO, 0u));
    let ticks_u = u64_shr(rounded, 20u).x;
    let clamped_u = min(16383u, ticks_u);
    let k: i32 = select(i32(clamped_u), -i32(clamped_u), g_neg);
    let pos_word = u32(16384 + k);
    return select(pos_word & 0xFFFFu, (0u - pos_word) & 0xFFFFu, neg);
}
`;

export const WGSL_DSL_BYTECODE_EVAL = /* wgsl */ `
${WGSL_I64_Q20_LIB}

// Uniform layout: 24 x vec4<u32> = 96 u32 words
//   u[0]: (num_cands, num_axes, max_channels, num_insts)
//   u[1]: (pc_before_collars, global_step, parity_ok, verifier_flags)
//         verifier_flags: bit0=csp_collision, bit1=non_crossing, bit2=nc_strict, bit3=stability
//   u[2]: (num_peer_edges, num_forbid_pairs, num_shell_edges, nc_max_crossings)
//   u[3]: (nc_min_coh_lo, nc_min_coh_hi, nc_pen_lo, nc_pen_hi)
//   u[4]: (stab_max_axes, 0, stab_max_drop_lo, stab_max_drop_hi)
//   u[5]: (stab_pen_lo, stab_pen_hi, 0, 0)
//   u[6..21]: axis_static_flags[0..63] packed 4 per vec4<u32>
struct DslEvalUniforms {
    u: array<vec4<u32>, 22>,
};

@group(0) @binding(0) var<uniform> params: DslEvalUniforms;
@group(0) @binding(1) var<storage, read> bytecode: array<vec4<u32>>;
@group(0) @binding(2) var<storage, read> const_pool: array<vec2<u32>>;
@group(0) @binding(3) var<storage, read> axis_channels: array<vec2<u32>>;
@group(0) @binding(4) var<storage, read> constraint_words: array<u32>;
@group(0) @binding(5) var<storage, read> cand_choices: array<u32>;
@group(0) @binding(6) var<storage, read_write> eval_out: array<u32>;

struct VmCoreResult {
    raw_score: vec2<u32>,
    sec_score: vec2<u32>,
    viol_total: vec2<u32>,
    soft_pen: vec2<u32>,
    refuted: bool,
    inconclusive: bool,
};

fn get_axis_flag(ax_idx: u32) -> u32 {
    let v = params.u[6u + (ax_idx >> 2u)];
    let lane = ax_idx & 3u;
    if (lane == 0u) { return v.x; }
    if (lane == 1u) { return v.y; }
    if (lane == 2u) { return v.z; }
    return v.w;
}

fn count_hard_csp_conflicts(ch_ptr: ptr<function, array<u32, 64>>) -> u32 {
    let n_peers = params.u[2].x;
    let n_pairs = params.u[2].y;
    var mask_lo: u32 = 0u;
    var mask_hi: u32 = 0u;

    for (var i: u32 = 0u; i < n_peers; i += 1u) {
        let u = constraint_words[i * 2u];
        let v = constraint_words[i * 2u + 1u];
        if ((*ch_ptr)[u] == (*ch_ptr)[v]) {
            if (u < 32u) { mask_lo |= (1u << u); } else { mask_hi |= (1u << (u - 32u)); }
            if (v < 32u) { mask_lo |= (1u << v); } else { mask_hi |= (1u << (v - 32u)); }
        }
    }

    var conflicts: u32 = countOneBits(mask_lo) + countOneBits(mask_hi);
    let pairs_off = n_peers * 2u;
    for (var i: u32 = 0u; i < n_pairs; i += 1u) {
        let base = pairs_off + i * 4u;
        let a1 = constraint_words[base + 0u];
        let c1 = constraint_words[base + 1u];
        let a2 = constraint_words[base + 2u];
        let c2 = constraint_words[base + 3u];
        if ((*ch_ptr)[a1] == c1 && (*ch_ptr)[a2] == c2) {
            conflicts += 1u;
        }
    }
    return conflicts;
}

fn edge_is_hard_viol(u: u32, v: u32, cu: u32, cv: u32) -> bool {
    let a = min(u, v);
    let b = max(u, v);
    let ca = select(cv, cu, u < v);
    let cb = select(cu, cv, u < v);
    let n_peers = params.u[2].x;
    let n_pairs = params.u[2].y;
    if (ca == cb) {
        for (var i: u32 = 0u; i < n_peers; i += 1u) {
            if (constraint_words[i * 2u] == a && constraint_words[i * 2u + 1u] == b) {
                return true;
            }
        }
    }
    let pairs_off = n_peers * 2u;
    for (var i: u32 = 0u; i < n_pairs; i += 1u) {
        let base = pairs_off + i * 4u;
        if (
            constraint_words[base + 0u] == a &&
            constraint_words[base + 1u] == ca &&
            constraint_words[base + 2u] == b &&
            constraint_words[base + 3u] == cb
        ) {
            return true;
        }
    }
    return false;
}

fn run_vm_core(ch_ptr: ptr<function, array<u32, 64>>, stop_before_collars: bool) -> VmCoreResult {
    var regs: array<vec2<u32>, 128>;
    let P = params.u[0].y;
    let max_ch = params.u[0].z;
    for (var p: u32 = 0u; p < P; p += 1u) {
        let c = (*ch_ptr)[p];
        regs[p] = axis_channels[p * max_ch + c];
    }

    var out: VmCoreResult;
    out.raw_score = i64_zero();
    out.sec_score = i64_zero();
    out.viol_total = i64_zero();
    out.soft_pen = i64_zero();
    out.refuted = false;
    out.inconclusive = false;

    let end_pc = select(params.u[0].w, params.u[1].x, stop_before_collars);
    var pc: u32 = 0u;
    var guard: u32 = 0u;

    while (pc < end_pc && guard < 4096u) {
        guard += 1u;
        let inst = bytecode[pc];
        let op = inst.x;
        let dst = inst.y;
        let a = inst.z;
        let b = inst.w;

        if (op == 50u) { break; } // HALT
        if (op == 21u) { // JZ
            if (i64_is_zero(regs[dst])) { pc = a; continue; }
            pc += 1u; continue;
        }
        if (op == 22u) { // JNZ
            if (!i64_is_zero(regs[dst])) { pc = a; continue; }
            pc += 1u; continue;
        }
        if (op == 23u) { // JMP
            pc = a; continue;
        }

        switch (op) {
            case 1u: { regs[dst] = const_pool[a]; }
            case 2u: { regs[dst] = regs[a]; }
            case 3u: { regs[dst] = i64_shl20_u32((*ch_ptr)[a]); }
            case 4u: { regs[dst] = i64_shl20_u32(params.u[1].y); }
            case 5u: { regs[dst] = i64_neg(regs[a]); }
            case 6u: { regs[dst] = select(i64_one_q20(), i64_zero(), !i64_is_zero(regs[a])); }
            case 7u: { regs[dst] = i64_add(regs[a], regs[b]); }
            case 8u: { regs[dst] = i64_sub(regs[a], regs[b]); }
            case 9u: { regs[dst] = i64_mul_q20(regs[a], regs[b]); }
            case 10u: { regs[dst] = i64_div_q20(regs[a], regs[b]); }
            case 11u: { regs[dst] = i64_mod_q20(regs[a], regs[b]); }
            case 12u: { regs[dst] = i64_pow_q20(regs[a], regs[b]); }
            case 13u: { regs[dst] = select(i64_zero(), i64_one_q20(), i64_eq(regs[a], regs[b])); }
            case 14u: { regs[dst] = select(i64_zero(), i64_one_q20(), !i64_eq(regs[a], regs[b])); }
            case 15u: { regs[dst] = select(i64_zero(), i64_one_q20(), i64_lt(regs[a], regs[b])); }
            case 16u: { regs[dst] = select(i64_zero(), i64_one_q20(), i64_le(regs[a], regs[b])); }
            case 17u: { regs[dst] = select(i64_zero(), i64_one_q20(), i64_gt(regs[a], regs[b])); }
            case 18u: { regs[dst] = select(i64_zero(), i64_one_q20(), i64_ge(regs[a], regs[b])); }
            case 19u: { regs[dst] = select(i64_zero(), i64_one_q20(), !i64_is_zero(regs[a]) && !i64_is_zero(regs[b])); }
            case 20u: { regs[dst] = select(i64_zero(), i64_one_q20(), !i64_is_zero(regs[a]) || !i64_is_zero(regs[b])); }
            case 24u: { regs[dst] = i64_abs(regs[a]); }
            case 25u: { regs[dst] = select(regs[b], regs[a], i64_lt(regs[a], regs[b])); }
            case 26u: { regs[dst] = select(regs[b], regs[a], i64_gt(regs[a], regs[b])); }
            case 27u: { regs[dst] = i64_floor_q20(regs[a]); }
            case 28u: { regs[dst] = i64_ceil_q20(regs[a]); }
            case 29u: { regs[dst] = i64_round_q20(regs[a]); }
            case 30u: { regs[dst] = i64_sqrt_q20(regs[a]); }
            case 31u: { regs[dst] = i64_cos_q20(regs[a]); }
            case 32u: { regs[dst] = i64_sin_q20(regs[a]); }
            case 33u: { regs[dst] = i64_tanh_q20(regs[a]); }
            case 34u: { regs[dst] = i64_exp_q20(regs[a]); }
            case 35u: { regs[dst] = i64_log_q20(regs[a]); }
            case 36u: { regs[dst] = i64_gexp_q20(regs[a]); }
            case 37u: { regs[dst] = i64_glog_q20(regs[a]); }
            case 38u: { regs[dst] = i64_psig_q20(regs[a]); }
            case 39u: { regs[dst] = i64_gsinh_q20(regs[a]); }
            case 40u: { regs[dst] = i64_sigmag_q20(regs[a]); }
            case 41u: { regs[dst] = i64_shl20_i32(i64_to_i32_trunc(regs[a]) ^ i64_to_i32_trunc(regs[b])); }
            case 42u: { regs[dst] = i64_shl20_i32(i64_to_i32_trunc(regs[a]) & i64_to_i32_trunc(regs[b])); }
            case 43u: { regs[dst] = i64_shl20_i32(i64_to_i32_trunc(regs[a]) | i64_to_i32_trunc(regs[b])); }
            case 44u: {
                let r1 = b & 0xFFFFu;
                let r2 = (b >> 16u) & 0xFFFFu;
                let per = select(vec2<u32>(1u, 0u), regs[r2], i64_gt(regs[r2], vec2<u32>(1u, 0u)));
                let raw = i64_mod_q20(i64_abs(i64_sub(regs[a], regs[r1])), per);
                let comp = i64_sub(per, raw);
                regs[dst] = select(comp, raw, i64_lt(raw, comp));
            }
            case 45u: { out.raw_score = i64_add(out.raw_score, regs[a]); }
            case 46u: { out.sec_score = regs[a]; }
            case 47u: { if (i64_is_zero(regs[a])) { out.refuted = true; } }
            case 48u: { if (i64_gt(regs[a], i64_zero())) { out.viol_total = i64_add(out.viol_total, regs[a]); } }
            case 49u: {
                if (i64_is_zero(regs[a])) {
                    out.soft_pen = i64_add(out.soft_pen, const_pool[dst]);
                    out.inconclusive = true;
                }
            }
            default: {}
        }
        pc += 1u;
    }
    return out;
}

@compute @workgroup_size(64)
fn qcsp_dsl_bytecode_eval(@builtin(global_invocation_id) gid: vec3<u32>) {
    let idx = gid.x;
    let num_cands = params.u[0].x;
    if (idx >= num_cands) { return; }

    let P = params.u[0].y;
    var local_ch: array<u32, 64>;
    let ch_base = idx * 64u;
    for (var p: u32 = 0u; p < P; p += 1u) {
        local_ch[p] = cand_choices[ch_base + p];
    }

    let base_vm = run_vm_core(&local_ch, false);
    let v_flags = params.u[1].w;
    var refuted = base_vm.refuted || (params.u[1].z == 0u);
    var inconclusive = base_vm.inconclusive;
    var soft_pen = base_vm.soft_pen;
    var viol_total = base_vm.viol_total;

    let csp_conflicts = count_hard_csp_conflicts(&local_ch);
    if (csp_conflicts > 0u) {
        viol_total = i64_add(viol_total, i64_shl20_u32(csp_conflicts * 10u));
        if ((v_flags & 1u) != 0u) { refuted = true; }
    }

    var same_sheet_cross: u32 = 0u;
    let n_shell = params.u[2].z;
    if ((v_flags & 2u) != 0u && n_shell > 0u) {
        let shell_off = params.u[2].x * 2u + params.u[2].y * 4u;
        var hard_shell: u32 = 0u;
        var non_cross: u32 = 0u;
        for (var ei: u32 = 0u; ei < n_shell; ei += 1u) {
            let u = constraint_words[shell_off + ei * 2u];
            let v = constraint_words[shell_off + ei * 2u + 1u];
            let cu = local_ch[u];
            let cv = local_ch[v];
            if (edge_is_hard_viol(u, v, cu, cv)) {
                hard_shell += 1u;
            } else if (((cu & 1u) == (cv & 1u)) && cu > cv) {
                same_sheet_cross += 1u;
            } else {
                non_cross += 1u;
            }
        }
        let coh_q20 = u64_div_u32(i64_shl20_u32(non_cross), n_shell);
        let nc_min_coh = vec2<u32>(params.u[3].x, params.u[3].y);
        let nc_pen = vec2<u32>(params.u[3].z, params.u[3].w);
        if (hard_shell > 0u) {
            refuted = true;
        } else if (same_sheet_cross > params.u[2].w || i64_lt(coh_q20, nc_min_coh)) {
            if ((v_flags & 4u) != 0u) {
                refuted = true;
            } else {
                inconclusive = true;
                let cross_pen = u64_shl(vec2<u32>(same_sheet_cross * 3u, 0u), 19u);
                soft_pen = i64_add(soft_pen, i64_add(nc_pen, cross_pen));
            }
        }
    }

    let stab_max_axes = params.u[4].x;
    if ((v_flags & 8u) != 0u && stab_max_axes > 0u) {
        var worst_drop = i64_zero();
        var neighbor_collapsed = false;
        for (var a: u32 = 0u; a < stab_max_axes; a += 1u) {
            if (neighbor_collapsed) { break; }
            let af = get_axis_flag(a);
            let C = af & 0xFFu;
            let is_per = ((af >> 8u) & 1u) != 0u;
            let is_locked = ((af >> 9u) & 1u) != 0u;
            if (C <= 1u || is_locked) { continue; }

            let orig_c = local_ch[a];
            var nbr_cnt: u32 = 0u;
            var nbr0: u32 = 0u;
            var nbr1: u32 = 0u;
            if (is_per) {
                nbr0 = select(orig_c + 1u, 0u, orig_c + 1u >= C);
                nbr_cnt = 1u;
                if (C > 2u) {
                    nbr1 = select(orig_c - 1u, C - 1u, orig_c == 0u);
                    nbr_cnt = 2u;
                }
            } else {
                if (orig_c + 1u < C) {
                    nbr0 = orig_c + 1u;
                    nbr_cnt = 1u;
                }
                if (orig_c > 0u) {
                    if (nbr_cnt == 0u) { nbr0 = orig_c - 1u; nbr_cnt = 1u; }
                    else { nbr1 = orig_c - 1u; nbr_cnt = 2u; }
                }
            }

            for (var ni: u32 = 0u; ni < nbr_cnt; ni += 1u) {
                local_ch[a] = select(nbr0, nbr1, ni == 1u);
                if (count_hard_csp_conflicts(&local_ch) > 0u) {
                    neighbor_collapsed = true;
                    break;
                }
                let pert_vm = run_vm_core(&local_ch, true);
                if (pert_vm.refuted) {
                    neighbor_collapsed = true;
                    break;
                }
                let drop = i64_sub(base_vm.raw_score, pert_vm.raw_score);
                if (i64_lt(worst_drop, drop)) {
                    worst_drop = drop;
                }
            }
            local_ch[a] = orig_c;
        }

        let stab_max_drop = vec2<u32>(params.u[4].z, params.u[4].w);
        let stab_pen = vec2<u32>(params.u[5].x, params.u[5].y);
        if (neighbor_collapsed) {
            inconclusive = true;
            soft_pen = i64_add(soft_pen, i64_add(stab_pen, i64_shl20_u32(6u)));
        } else if (i64_lt(stab_max_drop, worst_drop)) {
            inconclusive = true;
            soft_pen = i64_add(soft_pen, stab_pen);
        }
    }

    var verdict_code: u32 = 2u; // CONFIRMED
    if (refuted) { verdict_code = 0u; }
    else if (inconclusive) { verdict_code = 1u; }

    var adj_score = i64_zero();
    if (verdict_code == 0u) {
        let minus50 = i64_shl20_i32(-50);
        let dropped = i64_sub(base_vm.raw_score, i64_shl20_u32(50u));
        adj_score = select(minus50, dropped, i64_lt(dropped, minus50));
    } else {
        adj_score = i64_sub(base_vm.raw_score, soft_pen);
    }

    if (verdict_code == 2u) {
        viol_total = i64_zero();
    }

    let gloat_adj = encode_gloat16_u252_from_q20(adj_score);
    let gloat_sec = encode_gloat16_u252_from_q20(base_vm.sec_score);
    let ob = idx * 8u;
    eval_out[ob + 0u] = adj_score.x;
    eval_out[ob + 1u] = adj_score.y;
    eval_out[ob + 2u] = base_vm.raw_score.x;
    eval_out[ob + 3u] = base_vm.raw_score.y;
    eval_out[ob + 4u] = viol_total.x;
    eval_out[ob + 5u] = viol_total.y;
    eval_out[ob + 6u] = verdict_code | ((csp_conflicts & 0xFFFu) << 4u) | ((same_sheet_cross & 0xFFFFu) << 16u);
    eval_out[ob + 7u] = gloat_adj | (gloat_sec << 16u);
}
`;

export const WGSL_ADAPT_DYNAMIC_RANGE = /* wgsl */ `
${WGSL_I64_Q20_LIB}

struct AdaptUniforms {
    cfg: vec4<u32>, // (num_axes, max_channels, off_marginal, 0)
};

@group(0) @binding(0) var<uniform> adapt_params: AdaptUniforms;
@group(0) @binding(1) var<storage, read_write> dyn_desc: array<u32>;
@group(0) @binding(2) var<storage, read> bt_vals: array<vec2<u32>>;
@group(0) @binding(3) var<storage, read> probe_channels: array<u32>;
@group(0) @binding(4) var<storage, read> probe_evals: array<u32>;
@group(0) @binding(5) var<storage, read_write> axis_channels_rw: array<vec2<u32>>;
@group(0) @binding(6) var<storage, read_write> qcsp_table_rw: array<i32>;
@group(0) @binding(7) var<storage, read_write> adapt_out: array<u32>;

fn is_probe_better(
    a_conf: bool, a_adj: vec2<u32>, a_viol: vec2<u32>, a_raw: vec2<u32>,
    b_conf: bool, b_adj: vec2<u32>, b_viol: vec2<u32>, b_raw: vec2<u32>
) -> bool {
    if (a_conf != b_conf) { return a_conf; }
    if (a_conf) { return i64_gt(a_adj, b_adj); }
    if (!i64_eq(a_viol, b_viol)) { return i64_lt(a_viol, b_viol); }
    return i64_gt(a_raw, b_raw);
}

fn round_linear_interp_q20(lo_q20: vec2<u32>, hi_q20: vec2<u32>, idx: u32, denom: u32, int_snap: bool) -> vec2<u32> {
    let span = i64_sub(hi_q20, lo_q20);
    let span_neg = i64_is_neg(span);
    let span_abs = i64_abs(span);
    // span_abs * idx (idx <= 63, span_abs < 2^62 -> fits in 64 bits for reasonable bounds; use umul32_64 limb-wise)
    let p0 = umul32_64(span_abs.x, idx);
    let p1 = span_abs.y * idx;
    let num_abs = vec2<u32>(p0.x, p0.y + p1);
    let num_rounded = i64_raw_add(num_abs, vec2<u32>(denom >> 1u, 0u));
    let q_abs = u64_div_u32(num_rounded, denom);
    let offset = select(q_abs, i64_raw_neg(q_abs), span_neg);
    let raw_v = i64_add(lo_q20, offset);
    if (int_snap) { return i64_round_q20(raw_v); }
    return raw_v;
}

@compute @workgroup_size(64)
fn qcsp_adapt_dynamic_range(@builtin(global_invocation_id) gid: vec3<u32>) {
    let p = gid.x;
    let num_axes = adapt_params.cfg.x;
    if (p >= num_axes) { return; }

    let ob = p * 10u;
    for (var z: u32 = 0u; z < 10u; z += 1u) { adapt_out[ob + z] = 0u; }

    let db = p * 16u;
    let flags = dyn_desc[db + 0u];
    if ((flags & 1u) == 0u) { return; }

    let is_per = ((flags >> 1u) & 1u) != 0u;
    let int_snap = ((flags >> 2u) & 1u) != 0u;
    let C = dyn_desc[db + 1u];
    let probe_off = dyn_desc[db + 2u];
    let probe_cnt = dyn_desc[db + 3u];
    if (C < 3u || probe_cnt < 2u) { return; }

    let hard_lo = vec2<u32>(dyn_desc[db + 4u], dyn_desc[db + 5u]);
    let hard_hi = vec2<u32>(dyn_desc[db + 6u], dyn_desc[db + 7u]);
    let min_span = vec2<u32>(dyn_desc[db + 8u], dyn_desc[db + 9u]);
    let cur_lo = vec2<u32>(dyn_desc[db + 10u], dyn_desc[db + 11u]);
    let cur_hi = vec2<u32>(dyn_desc[db + 12u], dyn_desc[db + 13u]);
    let has_bt = dyn_desc[db + 15u] != 0u;
    let bt_val = bt_vals[p];

    let raw_span = i64_sub(cur_hi, cur_lo);
    let cur_span = select(vec2<u32>(1u, 0u), raw_span, i64_gt(raw_span, vec2<u32>(1u, 0u)));

    var best_pi: u32 = 0u;
    let eb0 = probe_off * 8u;
    var best_ch = probe_channels[probe_off];
    var best_conf = (probe_evals[eb0 + 6u] & 0xFu) == 2u;
    var best_adj = vec2<u32>(probe_evals[eb0 + 0u], probe_evals[eb0 + 1u]);
    var best_raw = vec2<u32>(probe_evals[eb0 + 2u], probe_evals[eb0 + 3u]);
    var best_viol = vec2<u32>(probe_evals[eb0 + 4u], probe_evals[eb0 + 5u]);

    var lo_conf = best_conf;
    var lo_adj = best_adj;
    var lo_raw = best_raw;
    var lo_viol = best_viol;

    let eb_last = (probe_off + probe_cnt - 1u) * 8u;
    var hi_conf = (probe_evals[eb_last + 6u] & 0xFu) == 2u;
    var hi_adj = vec2<u32>(probe_evals[eb_last + 0u], probe_evals[eb_last + 1u]);
    var hi_raw = vec2<u32>(probe_evals[eb_last + 2u], probe_evals[eb_last + 3u]);
    var hi_viol = vec2<u32>(probe_evals[eb_last + 4u], probe_evals[eb_last + 5u]);

    for (var pi: u32 = 0u; pi < probe_cnt; pi += 1u) {
        let eb = (probe_off + pi) * 8u;
        let ch = probe_channels[probe_off + pi];
        let conf = (probe_evals[eb + 6u] & 0xFu) == 2u;
        let adj = vec2<u32>(probe_evals[eb + 0u], probe_evals[eb + 1u]);
        let raw = vec2<u32>(probe_evals[eb + 2u], probe_evals[eb + 3u]);
        let viol = vec2<u32>(probe_evals[eb + 4u], probe_evals[eb + 5u]);
        if (ch == 0u) {
            lo_conf = conf; lo_adj = adj; lo_raw = raw; lo_viol = viol;
        }
        if (ch == C - 1u) {
            hi_conf = conf; hi_adj = adj; hi_raw = raw; hi_viol = viol;
        }
        if (pi > 0u && is_probe_better(conf, adj, viol, raw, best_conf, best_adj, best_viol, best_raw)) {
            best_pi = pi;
            best_ch = ch;
            best_conf = conf; best_adj = adj; best_raw = raw; best_viol = viol;
        }
    }

    let max_ch = adapt_params.cfg.y;
    let best_val = axis_channels_rw[p * max_ch + best_ch];

    var mode_code: u32 = 0u;
    var next_span = cur_span;
    var center_val = best_val;
    let min_span_margin = i64_add(min_span, i64_sar(min_span, 5u));

    if (best_ch <= 1u && i64_gt(cur_lo, hard_lo)) {
        mode_code = 1u;
        next_span = i64_mul_q20(cur_span, vec2<u32>(PHI_Q20_LO, 0u));
        center_val = i64_sub(best_val, i64_sar(next_span, 2u));
    } else if (best_ch >= C - 2u && i64_lt(cur_hi, hard_hi)) {
        mode_code = 2u;
        next_span = i64_mul_q20(cur_span, vec2<u32>(PHI_Q20_LO, 0u));
        center_val = i64_add(best_val, i64_sar(next_span, 2u));
    } else if (
        best_ch >= 2u &&
        best_ch <= C - 3u &&
        i64_gt(cur_span, min_span_margin) &&
        is_probe_better(best_conf, best_adj, best_viol, best_raw, lo_conf, lo_adj, lo_viol, lo_raw) &&
        is_probe_better(best_conf, best_adj, best_viol, best_raw, hi_conf, hi_adj, hi_viol, hi_raw)
    ) {
        mode_code = 3u;
        let contracted = i64_mul_q20(cur_span, vec2<u32>(INV_PHI_Q20_LO, 0u));
        next_span = select(min_span, contracted, i64_gt(contracted, min_span));
        center_val = select(best_val, bt_val, has_bt && best_conf);
    }

    if (mode_code == 0u) { return; }

    let half_span = i64_sar(next_span, 1u);
    var new_lo = i64_sub(center_val, half_span);
    if (i64_lt(new_lo, hard_lo)) { new_lo = hard_lo; }
    var new_hi = i64_add(center_val, half_span);
    if (i64_gt(new_hi, hard_hi)) { new_hi = hard_hi; }

    if (i64_lt(i64_sub(new_hi, new_lo), min_span)) {
        let mid = i64_sar(i64_add(new_lo, new_hi), 1u);
        let half_min = i64_sar(min_span, 1u);
        new_lo = i64_sub(mid, half_min);
        if (i64_lt(new_lo, hard_lo)) { new_lo = hard_lo; }
        new_hi = i64_add(new_lo, min_span);
        if (i64_gt(new_hi, hard_hi)) { new_hi = hard_hi; }
    }

    let c_minus_1_q20 = i64_shl20_u32(C - 1u);
    if (int_snap && i64_lt(i64_sub(new_hi, new_lo), c_minus_1_q20)) {
        let mid_r = i64_round_q20(i64_sar(i64_add(new_lo, new_hi), 1u));
        new_lo = i64_sub(mid_r, i64_shl20_u32((C - 1u) >> 1u));
        new_hi = i64_add(new_lo, c_minus_1_q20);
    }

    let denom = select(C - 1u, C, is_per);
    var next_ch: array<vec2<u32>, 64>;
    for (var c: u32 = 0u; c < C; c += 1u) {
        next_ch[c] = round_linear_interp_q20(new_lo, new_hi, c, denom, int_snap);
    }
    let actual_lo = next_ch[0u];
    let actual_hi = next_ch[C - 1u];
    if (i64_eq(actual_lo, cur_lo) && i64_eq(actual_hi, cur_hi)) { return; }

    var old_num: array<vec2<u32>, 64>;
    var old_marg: array<i32, 64>;
    let off_marg = adapt_params.cfg.z;
    for (var c: u32 = 0u; c < C; c += 1u) {
        old_num[c] = axis_channels_rw[p * max_ch + c];
        old_marg[c] = qcsp_table_rw[off_marg + p * max_ch + c];
    }

    for (var c: u32 = 0u; c < C; c += 1u) {
        axis_channels_rw[p * max_ch + c] = next_ch[c];
        var nearest_old: u32 = 0u;
        var best_dist = i64_abs(i64_sub(old_num[0u], next_ch[c]));
        for (var oc: u32 = 1u; oc < C; oc += 1u) {
            let d = i64_abs(i64_sub(old_num[oc], next_ch[c]));
            if (i64_lt(d, best_dist)) {
                best_dist = d;
                nearest_old = oc;
            }
        }
        let m = old_marg[nearest_old];
        let remapped = select(-(((-m) * 3) >> 2), (m * 3) >> 2, m >= 0);
        qcsp_table_rw[off_marg + p * max_ch + c] = remapped;
    }

    var new_ref_ch: u32 = 0u;
    var best_ref_dist = i64_abs(i64_sub(next_ch[0u], center_val));
    for (var c: u32 = 1u; c < C; c += 1u) {
        let d = i64_abs(i64_sub(next_ch[c], center_val));
        if (i64_lt(d, best_ref_dist)) {
            best_ref_dist = d;
            new_ref_ch = c;
        }
    }

    dyn_desc[db + 10u] = actual_lo.x;
    dyn_desc[db + 11u] = actual_lo.y;
    dyn_desc[db + 12u] = actual_hi.x;
    dyn_desc[db + 13u] = actual_hi.y;

    adapt_out[ob + 0u] = 1u;
    adapt_out[ob + 1u] = mode_code;
    adapt_out[ob + 2u] = new_ref_ch;
    adapt_out[ob + 3u] = probe_off + best_pi;
    adapt_out[ob + 4u] = actual_lo.x;
    adapt_out[ob + 5u] = actual_lo.y;
    adapt_out[ob + 6u] = actual_hi.x;
    adapt_out[ob + 7u] = actual_hi.y;
    adapt_out[ob + 8u] = center_val.x;
    adapt_out[ob + 9u] = center_val.y;
}
`;

// ---------------------------------------------------------------------------
// 6. WebGPU Runtime Engine (`GoldenDslBytecodeWebGPU`)
// ---------------------------------------------------------------------------

let _sharedPipelineCache = new WeakMap();

function getOrCreateDslPipelines(device) {
    let cached = _sharedPipelineCache.get(device);
    if (cached) return cached;

    const evalMod = device.createShaderModule({ code: WGSL_DSL_BYTECODE_EVAL });
    const evalBgl = device.createBindGroupLayout({
        entries: [
            { binding: 0, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'uniform' } },
            { binding: 1, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'read-only-storage' } },
            { binding: 2, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'read-only-storage' } },
            { binding: 3, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'read-only-storage' } },
            { binding: 4, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'read-only-storage' } },
            { binding: 5, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'read-only-storage' } },
            { binding: 6, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } }
        ]
    });
    const evalPipeline = device.createComputePipeline({
        layout: device.createPipelineLayout({ bindGroupLayouts: [evalBgl] }),
        compute: { module: evalMod, entryPoint: 'qcsp_dsl_bytecode_eval' }
    });

    const adaptMod = device.createShaderModule({ code: WGSL_ADAPT_DYNAMIC_RANGE });
    const adaptBgl = device.createBindGroupLayout({
        entries: [
            { binding: 0, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'uniform' } },
            { binding: 1, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
            { binding: 2, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'read-only-storage' } },
            { binding: 3, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'read-only-storage' } },
            { binding: 4, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'read-only-storage' } },
            { binding: 5, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
            { binding: 6, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
            { binding: 7, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } }
        ]
    });
    const adaptPipeline = device.createComputePipeline({
        layout: device.createPipelineLayout({ bindGroupLayouts: [adaptBgl] }),
        compute: { module: adaptMod, entryPoint: 'qcsp_adapt_dynamic_range' }
    });

    cached = { evalPipeline, evalBgl, adaptPipeline, adaptBgl };
    _sharedPipelineCache.set(device, cached);
    return cached;
}

export class GoldenDslBytecodeWebGPU {
    constructor(device, spec, parastichyShell = null) {
        this.device = device;
        this.spec = spec;
        this.program = compileSpecToGpuBytecode(spec, parastichyShell);
        this.axisChannelsWords = packAxisChannelsQ20Words(spec.axes, this.program.maxChannels);

        this._pipelines = null;
        this._staticBufs = null;
        this._dynBufs = null;
        this._capB = 0;
        this._axisChannelsDirty = true;
        this.totalGpuCandidateEvals = 0;
        this.totalGpuDynamicAdapts = 0;
    }

    initPipelines() {
        if (this._pipelines) return;
        const dev = this.device;
        this._pipelines = getOrCreateDslPipelines(dev);

        const mk = (bytes, usage) => dev.createBuffer({ size: Math.max(16, (bytes + 15) & ~15), usage });
        const p = this.program;

        const bytecodeBuf = mk(p.bytecodeWords.byteLength, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST);
        dev.queue.writeBuffer(bytecodeBuf, 0, p.bytecodeWords);

        const constBuf = mk(p.constPoolWords.byteLength, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST);
        dev.queue.writeBuffer(constBuf, 0, p.constPoolWords);

        const constraintTotalWords = p.numPeerEdges * 2 + p.numForbidPairs * 4 + p.numShellEdges * 2;
        const packedConstraints = new Uint32Array(Math.max(4, constraintTotalWords));
        if (p.numPeerEdges > 0) packedConstraints.set(p.peerEdgeWords.subarray(0, p.numPeerEdges * 2), 0);
        if (p.numForbidPairs > 0) {
            packedConstraints.set(p.forbidPairWords.subarray(0, p.numForbidPairs * 4), p.numPeerEdges * 2);
        }
        if (p.numShellEdges > 0) {
            packedConstraints.set(
                p.shellEdgeWords.subarray(0, p.numShellEdges * 2),
                p.numPeerEdges * 2 + p.numForbidPairs * 4
            );
        }
        const constraintBuf = mk(packedConstraints.byteLength, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST);
        dev.queue.writeBuffer(constraintBuf, 0, packedConstraints);

        const axisChannelsBuf = mk(
            this.axisChannelsWords.byteLength,
            GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC
        );
        dev.queue.writeBuffer(axisChannelsBuf, 0, this.axisChannelsWords);
        this._axisChannelsDirty = false;

        const axisReadBuf = mk(
            this.axisChannelsWords.byteLength,
            GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ
        );

        const paramsBuf = mk(22 * 4 * 4, GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST);

        this._staticBufs = {
            bytecodeBuf,
            constBuf,
            constraintBuf,
            axisChannelsBuf,
            axisReadBuf,
            paramsBuf
        };
        this._ensureBatchCapacity(Math.max(128, (this.spec.solverConfig?.maxBatchCandidates | 0) || 128));
    }

    _ensureBatchCapacity(reqB) {
        if (this._dynBufs && reqB <= this._capB) return;
        const dev = this.device;
        if (this._dynBufs) {
            this._dynBufs.candBuf.destroy();
            this._dynBufs.outBuf.destroy();
            this._dynBufs.readBuf.destroy();
        }
        const capB = Math.max(64, reqB | 0);
        const mk = (bytes, usage) => dev.createBuffer({ size: Math.max(16, (bytes + 15) & ~15), usage });
        const candBuf = mk(capB * 64 * 4, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST);
        const outBuf = mk(
            capB * DSL_OUT_WORDS_PER_CAND * 4,
            GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC
        );
        const readBuf = mk(
            capB * DSL_OUT_WORDS_PER_CAND * 4,
            GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ
        );

        const evalBg = dev.createBindGroup({
            layout: this._pipelines.evalBgl,
            entries: [
                { binding: 0, resource: { buffer: this._staticBufs.paramsBuf } },
                { binding: 1, resource: { buffer: this._staticBufs.bytecodeBuf } },
                { binding: 2, resource: { buffer: this._staticBufs.constBuf } },
                { binding: 3, resource: { buffer: this._staticBufs.axisChannelsBuf } },
                { binding: 4, resource: { buffer: this._staticBufs.constraintBuf } },
                { binding: 5, resource: { buffer: candBuf } },
                { binding: 6, resource: { buffer: outBuf } }
            ]
        });

        this._dynBufs = { candBuf, outBuf, readBuf, evalBg };
        this._capB = capB;
    }

    syncAxisChannelsFromHost() {
        this.axisChannelsWords = packAxisChannelsQ20Words(this.spec.axes, this.program.maxChannels);
        this._axisChannelsDirty = true;
    }

    _buildUniformWords(numCands, globalStep, parityOk) {
        const p = this.program;
        const vf = p.verifiers;
        const u = new Uint32Array(22 * 4);
        u[0] = numCands >>> 0;
        u[1] = p.numAxes >>> 0;
        u[2] = p.maxChannels >>> 0;
        u[3] = p.numInsts >>> 0;

        const vFlags =
            (vf.checkCspCollision ? 1 : 0) |
            (vf.checkNonCrossing ? 2 : 0) |
            (vf.ncStrict ? 4 : 0) |
            (vf.checkStability ? 8 : 0);
        u[4] = p.pcBeforeCollars >>> 0;
        u[5] = globalStep >>> 0;
        u[6] = parityOk ? 1 : 0;
        u[7] = vFlags >>> 0;

        u[8] = p.numPeerEdges >>> 0;
        u[9] = p.numForbidPairs >>> 0;
        u[10] = p.numShellEdges >>> 0;
        u[11] = vf.ncMaxCrossings >>> 0;

        packQ20ToU32Pair(vf.ncMinCoherenceQ20, u, 12);
        packQ20ToU32Pair(vf.ncPenaltyQ20, u, 14);

        u[16] = vf.stabMaxAxes >>> 0;
        u[17] = 0;
        packQ20ToU32Pair(vf.stabMaxDropQ20, u, 18);

        packQ20ToU32Pair(vf.stabPenaltyQ20, u, 20);
        u[22] = 0;
        u[23] = 0;

        for (let a = 0; a < 64; a++) {
            u[24 + a] = p.axisStaticFlags[a] >>> 0;
        }
        return u;
    }

    evaluateCandidatesBatchCPU(candidates, { globalStep = 0, parityOk = true } = {}) {
        const words = evaluateDslBytecodeBatchCPU(
            this.program,
            this.axisChannelsWords,
            candidates,
            { globalStep, parityOk }
        );
        return {
            rawWords: words,
            results: decodeDslBatchResults(words, candidates.length)
        };
    }

    async evaluateCandidatesBatchGPU(candidates, { globalStep = 0, parityOk = true } = {}) {
        const B = candidates.length;
        if (B === 0) return { rawWords: new Uint32Array(0), results: [] };
        this.initPipelines();
        this._ensureBatchCapacity(B);

        const dev = this.device;
        if (this._axisChannelsDirty) {
            dev.queue.writeBuffer(this._staticBufs.axisChannelsBuf, 0, this.axisChannelsWords);
            this._axisChannelsDirty = false;
        }

        const P = this.program.numAxes;
        const packedCh = new Uint32Array(B * 64);
        for (let i = 0; i < B; i++) {
            const src = candidates[i].choices || candidates[i];
            const base = i * 64;
            for (let p = 0; p < P; p++) {
                packedCh[base + p] = (src[p] | 0) >>> 0;
            }
        }

        const uWords = this._buildUniformWords(B, globalStep, parityOk);
        dev.queue.writeBuffer(this._staticBufs.paramsBuf, 0, uWords);
        dev.queue.writeBuffer(this._dynBufs.candBuf, 0, packedCh);

        const readBytes = B * DSL_OUT_WORDS_PER_CAND * 4;
        const enc = dev.createCommandEncoder();
        const pass = enc.beginComputePass();
        pass.setPipeline(this._pipelines.evalPipeline);
        pass.setBindGroup(0, this._dynBufs.evalBg);
        pass.dispatchWorkgroups(Math.ceil(B / 64));
        pass.end();
        enc.copyBufferToBuffer(this._dynBufs.outBuf, 0, this._dynBufs.readBuf, 0, readBytes);
        dev.queue.submit([enc.finish()]);

        await this._dynBufs.readBuf.mapAsync(GPUMapMode.READ, 0, readBytes);
        const rawWords = new Uint32Array(this._dynBufs.readBuf.getMappedRange(0, readBytes).slice(0));
        this._dynBufs.readBuf.unmap();

        this.totalGpuCandidateEvals += B;
        return {
            rawWords,
            results: decodeDslBatchResults(rawWords, B)
        };
    }

    /**
     * Executes both boundary/interior probe evaluation (`qcsp_dsl_bytecode_eval`) and Theorem-1
     * `[lo, hi]` window expansion/focalization + Tier-1 marginal remapping (`qcsp_adapt_dynamic_range`)
     * in a single WebGPU command submission without CPU `evalCompiledExpr` loops.
     */
    async adaptDynamicRangesGPU({
        refChoices,
        bestTrialConfig = null,
        globalStep = 0,
        parityOk = true,
        gpuSolver = null,
        marginalTable = null,
        offMarginal = 0,
        verifyParity = false
    }) {
        this.initPipelines();
        const dev = this.device;
        const axes = this.spec.axes;
        const P = axes.length;
        const maxCh = this.program.maxChannels;

        const probeCandidates = [];
        const probeChannelsList = [];
        const probePlanByAxis = new Map();

        for (let p = 0; p < P; p++) {
            const ax = axes[p];
            if (!ax.dynamicRange || ax.locked || ax.channels.length < 3 || !Array.isArray(ax.bounds)) {
                continue;
            }
            const C = ax.channels.length;
            const sampleChannels = Array.from(new Set([
                0,
                Math.max(1, C >> 2),
                C >> 1,
                Math.min(C - 2, (3 * C) >> 2),
                C - 1,
                refChoices[p] | 0
            ])).sort((a, b) => a - b);

            const offset = probeCandidates.length;
            for (let si = 0; si < sampleChannels.length; si++) {
                const ch = sampleChannels[si];
                const testCh = [...refChoices];
                testCh[p] = ch;
                probeCandidates.push({ choices: testCh });
                probeChannelsList.push(ch);
            }
            probePlanByAxis.set(p, { offset, channels: sampleChannels });
        }

        if (probeCandidates.length === 0) {
            return { anyAdapted: false, adaptations: [], probeResults: [], probeCandidates: [], parityOk: true };
        }

        const B = probeCandidates.length;
        this._ensureBatchCapacity(B);
        if (this._axisChannelsDirty) {
            dev.queue.writeBuffer(this._staticBufs.axisChannelsBuf, 0, this.axisChannelsWords);
            this._axisChannelsDirty = false;
        }
        if (gpuSolver && gpuSolver._tableDirty && gpuSolver._tableBuf) {
            dev.queue.writeBuffer(gpuSolver._tableBuf, 0, gpuSolver.table);
            gpuSolver._tableDirty = false;
        }

        const packedCh = new Uint32Array(B * 64);
        for (let i = 0; i < B; i++) {
            const src = probeCandidates[i].choices;
            for (let p = 0; p < P; p++) packedCh[i * 64 + p] = (src[p] | 0) >>> 0;
        }
        const probeChannelsFlat = new Uint32Array(probeChannelsList);
        const { words: dynDescWords, bestTrialValsWords } = packDynamicAxisDescriptors(
            axes,
            probePlanByAxis,
            refChoices,
            bestTrialConfig
        );

        // Optional CPU parity snapshot BEFORE GPU mutates buffers
        let cpuSnap = null;
        if (verifyParity && marginalTable) {
            const cpuAxisWords = new Uint32Array(this.axisChannelsWords);
            const cpuMarg = new Int32Array(marginalTable);
            const cpuDesc = new Uint32Array(dynDescWords);
            const cpuProbeEvalWords = evaluateDslBytecodeBatchCPU(
                this.program,
                cpuAxisWords,
                probeCandidates,
                { globalStep, parityOk }
            );
            const cpuAdaptOut = adaptDynamicRangeWindowsCPU({
                numAxes: P,
                maxChannels: maxCh,
                offMarginal,
                dynDescWords: cpuDesc,
                bestTrialValsWords,
                probeChannelsFlat,
                probeEvalWords: cpuProbeEvalWords,
                axisChannelsWords: cpuAxisWords,
                marginalTable: cpuMarg
            });
            cpuSnap = { cpuAxisWords, cpuMarg, cpuProbeEvalWords, cpuAdaptOut };
        }

        const mk = (bytes, usage) => dev.createBuffer({ size: Math.max(16, (bytes + 15) & ~15), usage });
        const adaptUniformWords = new Uint32Array([P >>> 0, maxCh >>> 0, offMarginal >>> 0, 0]);
        const adaptParamsBuf = mk(16, GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST);
        const dynDescBuf = mk(dynDescWords.byteLength, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST);
        const btValsBuf = mk(bestTrialValsWords.byteLength, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST);
        const probeChBuf = mk(probeChannelsFlat.byteLength, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST);
        const adaptOutBytes = P * DSL_ADAPT_WORDS_PER_AXIS * 4;
        const adaptOutBuf = mk(adaptOutBytes, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC);
        const adaptReadBuf = mk(adaptOutBytes, GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ);

        let tempTableBuf = null;
        const targetTableBuf = (gpuSolver && gpuSolver._tableBuf) ? gpuSolver._tableBuf : (() => {
            const initArr = marginalTable || new Int32Array(offMarginal + P * maxCh);
            tempTableBuf = mk(initArr.byteLength, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC);
            dev.queue.writeBuffer(tempTableBuf, 0, initArr);
            return tempTableBuf;
        })();

        const margBytes = P * maxCh * 4;
        const margReadBuf = mk(margBytes, GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ);

        dev.queue.writeBuffer(this._staticBufs.paramsBuf, 0, this._buildUniformWords(B, globalStep, parityOk));
        dev.queue.writeBuffer(this._dynBufs.candBuf, 0, packedCh);
        dev.queue.writeBuffer(adaptParamsBuf, 0, adaptUniformWords);
        dev.queue.writeBuffer(dynDescBuf, 0, dynDescWords);
        dev.queue.writeBuffer(btValsBuf, 0, bestTrialValsWords);
        dev.queue.writeBuffer(probeChBuf, 0, probeChannelsFlat);

        const adaptBg = dev.createBindGroup({
            layout: this._pipelines.adaptBgl,
            entries: [
                { binding: 0, resource: { buffer: adaptParamsBuf } },
                { binding: 1, resource: { buffer: dynDescBuf } },
                { binding: 2, resource: { buffer: btValsBuf } },
                { binding: 3, resource: { buffer: probeChBuf } },
                { binding: 4, resource: { buffer: this._dynBufs.outBuf } },
                { binding: 5, resource: { buffer: this._staticBufs.axisChannelsBuf } },
                { binding: 6, resource: { buffer: targetTableBuf } },
                { binding: 7, resource: { buffer: adaptOutBuf } }
            ]
        });

        const probeReadBytes = B * DSL_OUT_WORDS_PER_CAND * 4;
        const enc = dev.createCommandEncoder();

        // Pass 1: Evaluate all boundary/interior probes in parallel on WebGPU
        const p1 = enc.beginComputePass();
        p1.setPipeline(this._pipelines.evalPipeline);
        p1.setBindGroup(0, this._dynBufs.evalBg);
        p1.dispatchWorkgroups(Math.ceil(B / 64));
        p1.end();

        // Pass 2: Adapt [lo, hi] windows, regenerate axis_channels_rw & remap marginal table in VRAM
        const p2 = enc.beginComputePass();
        p2.setPipeline(this._pipelines.adaptPipeline);
        p2.setBindGroup(0, adaptBg);
        p2.dispatchWorkgroups(Math.ceil(P / 64));
        p2.end();

        enc.copyBufferToBuffer(this._dynBufs.outBuf, 0, this._dynBufs.readBuf, 0, probeReadBytes);
        enc.copyBufferToBuffer(adaptOutBuf, 0, adaptReadBuf, 0, adaptOutBytes);
        enc.copyBufferToBuffer(
            this._staticBufs.axisChannelsBuf,
            0,
            this._staticBufs.axisReadBuf,
            0,
            this.axisChannelsWords.byteLength
        );
        if (targetTableBuf.usage & GPUBufferUsage.COPY_SRC) {
            enc.copyBufferToBuffer(targetTableBuf, offMarginal * 4, margReadBuf, 0, margBytes);
        }
        dev.queue.submit([enc.finish()]);

        const mapPromises = [
            this._dynBufs.readBuf.mapAsync(GPUMapMode.READ, 0, probeReadBytes),
            adaptReadBuf.mapAsync(GPUMapMode.READ, 0, adaptOutBytes),
            this._staticBufs.axisReadBuf.mapAsync(GPUMapMode.READ, 0, this.axisChannelsWords.byteLength)
        ];
        const canCopyTable = Boolean(targetTableBuf.usage & GPUBufferUsage.COPY_SRC);
        if (canCopyTable) {
            mapPromises.push(margReadBuf.mapAsync(GPUMapMode.READ, 0, margBytes));
        }
        await Promise.all(mapPromises);

        const gpuProbeWords = new Uint32Array(this._dynBufs.readBuf.getMappedRange(0, probeReadBytes).slice(0));
        this._dynBufs.readBuf.unmap();

        const gpuAdaptOut = new Uint32Array(adaptReadBuf.getMappedRange(0, adaptOutBytes).slice(0));
        adaptReadBuf.unmap();

        const gpuAxisWords = new Uint32Array(
            this._staticBufs.axisReadBuf.getMappedRange(0, this.axisChannelsWords.byteLength).slice(0)
        );
        this._staticBufs.axisReadBuf.unmap();

        let gpuMargSlice = null;
        if (canCopyTable) {
            gpuMargSlice = new Int32Array(margReadBuf.getMappedRange(0, margBytes).slice(0));
            margReadBuf.unmap();
        }

        // Cleanup transient per-adapt small buffers
        adaptParamsBuf.destroy();
        dynDescBuf.destroy();
        btValsBuf.destroy();
        probeChBuf.destroy();
        adaptOutBuf.destroy();
        adaptReadBuf.destroy();
        margReadBuf.destroy();
        if (tempTableBuf) tempTableBuf.destroy();

        this.totalGpuCandidateEvals += B;
        this.totalGpuDynamicAdapts++;

        let stepParityOk = true;
        if (cpuSnap) {
            for (let i = 0; i < gpuProbeWords.length; i++) {
                if (gpuProbeWords[i] !== cpuSnap.cpuProbeEvalWords[i]) {
                    stepParityOk = false;
                    break;
                }
            }
            if (stepParityOk) {
                for (let i = 0; i < gpuAdaptOut.length; i++) {
                    if (gpuAdaptOut[i] !== cpuSnap.cpuAdaptOut[i]) {
                        stepParityOk = false;
                        break;
                    }
                }
            }
            if (stepParityOk) {
                for (let i = 0; i < gpuAxisWords.length; i++) {
                    if (gpuAxisWords[i] !== cpuSnap.cpuAxisWords[i]) {
                        stepParityOk = false;
                        break;
                    }
                }
            }
            if (stepParityOk && gpuMargSlice) {
                for (let i = 0; i < gpuMargSlice.length; i++) {
                    if (gpuMargSlice[i] !== cpuSnap.cpuMarg[offMarginal + i]) {
                        stepParityOk = false;
                        break;
                    }
                }
            }
        }

        // If gpuSolver._tableBuf did not have COPY_SRC, compute exact identical marginal remap on host array
        if (!gpuMargSlice && marginalTable) {
            const mirrorDesc = new Uint32Array(dynDescWords);
            const mirrorAxis = new Uint32Array(this.axisChannelsWords);
            adaptDynamicRangeWindowsCPU({
                numAxes: P,
                maxChannels: maxCh,
                offMarginal,
                dynDescWords: mirrorDesc,
                bestTrialValsWords,
                probeChannelsFlat,
                probeEvalWords: gpuProbeWords,
                axisChannelsWords: mirrorAxis,
                marginalTable
            });
        } else if (gpuMargSlice && marginalTable) {
            marginalTable.set(gpuMargSlice, offMarginal);
        }

        this.axisChannelsWords = gpuAxisWords;

        const modeNames = ['', 'expand_low', 'expand_high', 'focalize_interior'];
        const adaptations = [];
        for (let p = 0; p < P; p++) {
            const ob = p * DSL_ADAPT_WORDS_PER_AXIS;
            if (gpuAdaptOut[ob + 0] !== 1) continue;
            const modeCode = gpuAdaptOut[ob + 1];
            const newRefCh = gpuAdaptOut[ob + 2];
            const actualLoQ = unpackU32PairToQ20(gpuAdaptOut, ob + 4);
            const actualHiQ = unpackU32PairToQ20(gpuAdaptOut, ob + 6);
            const centerValQ = unpackU32PairToQ20(gpuAdaptOut, ob + 8);
            const C = axes[p].channels.length;
            const newChNumeric = new Array(C);
            const newChQ20 = new Array(C);
            for (let c = 0; c < C; c++) {
                const cq = unpackU32PairToQ20(gpuAxisWords, (p * maxCh + c) * 2);
                newChQ20[c] = cq;
                newChNumeric[c] = axes[p].integerSnap ? Math.round(q20BigIntToNumber(cq)) : q20BigIntToNumber(cq);
            }
            adaptations.push({
                axisIdx: p,
                mode: modeNames[modeCode] || 'focalize_interior',
                newRefCh,
                actualLo: axes[p].integerSnap ? Math.round(q20BigIntToNumber(actualLoQ)) : q20BigIntToNumber(actualLoQ),
                actualHi: axes[p].integerSnap ? Math.round(q20BigIntToNumber(actualHiQ)) : q20BigIntToNumber(actualHiQ),
                actualLoQ,
                actualHiQ,
                centerVal: q20BigIntToNumber(centerValQ),
                newChNumeric,
                newChQ20
            });
        }

        return {
            anyAdapted: adaptations.length > 0,
            adaptations,
            probeResults: decodeDslBatchResults(gpuProbeWords, B),
            probeCandidates,
            parityOk: stepParityOk
        };
    }

    destroy() {
        if (this._staticBufs) {
            this._staticBufs.bytecodeBuf.destroy();
            this._staticBufs.constBuf.destroy();
            this._staticBufs.constraintBuf.destroy();
            this._staticBufs.axisChannelsBuf.destroy();
            this._staticBufs.axisReadBuf.destroy();
            this._staticBufs.paramsBuf.destroy();
            this._staticBufs = null;
        }
        if (this._dynBufs) {
            this._dynBufs.candBuf.destroy();
            this._dynBufs.outBuf.destroy();
            this._dynBufs.readBuf.destroy();
            this._dynBufs = null;
        }
        this._capB = 0;
    }
}

export {
    INTERVAL_OUT_WORDS_PER_BOX,
    WGSL_Q20_INTERVAL_EVAL,
    WGSL_EXHAUSTIVE_TILE_SWEEP,
    GoldenIntervalBytecodeWebGPU,
    packIntervalBoxesQ20Words,
    evaluateIntervalBytecodeBatchCPU,
    decodeIntervalBatchResults,
    certifyNonlinearInvariantIntervalICP,
    compileWordLevelTileToGpuBytecode,
    verifyTileExhaustiveCPU,
    verifyTileExhaustiveGPU
} from './GoldenIntervalAndTileSweepWebGPU.js';

