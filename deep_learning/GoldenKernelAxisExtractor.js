/**
 * GoldenKernelAxisExtractor.js — Tier 0 Deterministic O(n) Stack/Token AST Variable & Constant
 * 64-Axis Extractor for JavaScript, WGSL (`fn kernel(a: u32, b: i32) -> u32`), and Combinational
 * Verilog Functions/Modules/Expressions.
 *
 * Automatically lifts up to 64 free scalar input parameters (`mode: 'inputs'`), tunable magic
 * numeric literals (`mode: 'constants'`), or both (`mode: 'both'`) directly into a normalized
 * `GoldenProcessSpec` (`parseGoldenProcessDSL`) ready for `GoldenDslBytecodeWebGPU`
 * (`compileSpecToGpuBytecode`), `GoldenQCSPSolver` adversarial `|GPU - BigInt|` drift hunting,
 * Certified Interval `DynamicRange` ICP, or `QcspSelfTuner` constant tuning.
 */

import { QCSP_GEN_EXT_MAX_AXES, QCSP_GEN_EXT_MAX_CHANNELS } from './GoldenQCSPSolver.js';
import {
    parseGoldenProcessDSL,
    canCompileSpecToGpuBytecode,
    compileSpecToGpuBytecode
} from './GoldenProcessSpec.js';

export const KERNEL_AXIS_EXTRACTOR_FORMAT = 'numerak-kernel-axis-extractor-v1';
export const MAX_EXTRACTED_AXES_64 = QCSP_GEN_EXT_MAX_AXES; // 64

const DSL_BUILTIN_CONSTS = new Set([
    'PHI', 'LN_PHI', 'PI', 'TWO_PI', 'GOLDEN_ANGLE', 'true', 'false'
]);

const DSL_RESERVED_NAMES = new Set([
    'process', 'game', 'solver', 'axis', 'linear', 'periodic', 'values', 'range',
    'dynamic_range', 'int_dynamic_range', 'angle', 'glog', 'let', 'term', 'objective',
    'secondary', 'niche', 'invariant', 'collar', 'verify', 'phase', 'and', 'or', 'not',
    'PHI', 'LN_PHI', 'PI', 'TWO_PI', 'GOLDEN_ANGLE', 'true', 'false', 'step'
]);

// Trivial structural constants excluded from magic-constant extraction by default unless `includeTrivialConstants: true`
const TRIVIAL_CONSTANTS = new Set([0, 1]);

// ---------------------------------------------------------------------------
// 1. Language Auto-Detection & O(n) Stack/Token Lexer
// ---------------------------------------------------------------------------

export function detectKernelLanguage(source) {
    const s = String(source || '').trim();
    if (/\bfn\s+[A-Za-z_][A-Za-z0-9_]*\s*\(/.test(s) || /:\s*(u32|i32|f32|f16|bool|vec[234])\b/.test(s) || /->\s*(u32|i32|f32|bool)\b/.test(s)) {
        return 'wgsl';
    }
    if (
        /\b(module|endmodule|always_comb|always\s*@|assign|input\s+(?:wire|logic|reg|signed|\[)|output\s+(?:wire|logic|reg|signed|\[))\b/.test(s) ||
        /\b\d+'[sS]?[bBdDhHoO][0-9a-fA-F_]+\b/.test(s)
    ) {
        return 'verilog';
    }
    return 'javascript';
}

function stripCommentsAndCollectPragmas(rawSource) {
    const s = String(rawSource || '');
    const pragmas = [];
    let out = '';
    let i = 0;
    const n = s.length;
    let inStr = null;

    while (i < n) {
        const ch = s[i];
        if (inStr) {
            out += ch;
            if (ch === '\\' && i + 1 < n) {
                out += s[i + 1];
                i += 2;
                continue;
            }
            if (ch === inStr) inStr = null;
            i++;
            continue;
        }
        if (ch === '"' || ch === '`') {
            inStr = ch;
            out += ch;
            i++;
            continue;
        }
        if (ch === '/' && s[i + 1] === '/') {
            let j = i + 2;
            while (j < n && s[j] !== '\n') j++;
            const comment = s.slice(i + 2, j).trim();
            if (/^\$QCSP\b/i.test(comment)) {
                pragmas.push(comment.replace(/^\$QCSP\s*/i, '').trim());
            }
            i = j;
            continue;
        }
        if (ch === '/' && s[i + 1] === '*') {
            i += 2;
            while (i < n - 1 && !(s[i] === '*' && s[i + 1] === '/')) {
                if (s[i] === '\n') out += '\n';
                i++;
            }
            i += 2;
            continue;
        }
        out += ch;
        i++;
    }
    return { cleanSource: out, pragmas };
}

/**
 * Deterministic O(n) lexical scanner handling JS, WGSL (`12u`, `42i`, `1.5f`, `->`),
 * and combinational Verilog (`8'd42`, `16'h00ff`, `4'b1010`, `{a, b}`) tokens.
 */
export function tokenizeKernelSource(cleanSource, language = 'javascript') {
    const tokens = [];
    const s = String(cleanSource || '');
    const n = s.length;
    let i = 0;
    let line = 1;

    while (i < n) {
        const ch = s[i];
        if (ch === '\n') { line++; i++; continue; }
        if (/\s/.test(ch)) { i++; continue; }

        // WGSL attributes `@compute`, `@workgroup_size(...)`
        if (ch === '@' && language === 'wgsl') {
            i++;
            while (i < n && /[A-Za-z0-9_]/.test(s[i])) i++;
            if (s[i] === '(') {
                let depth = 1;
                i++;
                while (i < n && depth > 0) {
                    if (s[i] === '(') depth++;
                    else if (s[i] === ')') depth--;
                    i++;
                }
            }
            continue;
        }

        // Verilog sized literals (`8'd42`, `16'hff`, `4'b1010`)
        if (/[0-9]/.test(ch)) {
            const vm = s.slice(i).match(/^(\d+)\s*'([sS])?([bBdDhHoO])([0-9a-fA-F_]+)/);
            if (vm) {
                const width = parseInt(vm[1], 10);
                const base = vm[3].toLowerCase();
                const digits = vm[4].replace(/_/g, '');
                const radix = base === 'h' ? 16 : (base === 'o' ? 8 : (base === 'b' ? 2 : 10));
                const num = parseInt(digits, radix);
                tokens.push({
                    type: 'num',
                    value: num,
                    raw: vm[0],
                    isInteger: true,
                    bitWidth: width,
                    pos: i,
                    line
                });
                i += vm[0].length;
                continue;
            }

            // Hex literal `0x...`
            const hm = s.slice(i).match(/^0[xX]([0-9a-fA-F_]+)([uUiI])?/);
            if (hm) {
                const val = parseInt(hm[1].replace(/_/g, ''), 16);
                tokens.push({
                    type: 'num',
                    value: val,
                    raw: hm[0],
                    isInteger: true,
                    wgslSuffix: hm[2] ? hm[2].toLowerCase() : null,
                    pos: i,
                    line
                });
                i += hm[0].length;
                continue;
            }

            // Binary literal `0b...`
            const bm = s.slice(i).match(/^0[bB]([01_]+)([uUiI])?/);
            if (bm) {
                const val = parseInt(bm[1].replace(/_/g, ''), 2);
                tokens.push({
                    type: 'num',
                    value: val,
                    raw: bm[0],
                    isInteger: true,
                    wgslSuffix: bm[2] ? bm[2].toLowerCase() : null,
                    pos: i,
                    line
                });
                i += bm[0].length;
                continue;
            }

            // Standard decimal / float / WGSL suffixed number (`42u`, `7i`, `3.14f`, `1.25e-3`)
            const nm = s.slice(i).match(/^[0-9][0-9_]*(?:\.[0-9_]+)?(?:[eE][+-]?[0-9_]+)?([uUiIfFhH]|n)?/);
            if (nm) {
                const suffix = nm[1] || null;
                const core = suffix ? nm[0].slice(0, -suffix.length) : nm[0];
                const cleanDigits = core.replace(/_/g, '');
                const isFloat = cleanDigits.includes('.') || /[eE]/.test(cleanDigits) || suffix === 'f' || suffix === 'F' || suffix === 'h';
                const val = Number(cleanDigits);
                tokens.push({
                    type: 'num',
                    value: val,
                    raw: nm[0],
                    isInteger: !isFloat && Number.isInteger(val),
                    wgslSuffix: suffix ? suffix.toLowerCase() : null,
                    pos: i,
                    line
                });
                i += nm[0].length;
                continue;
            }
        }

        // Identifiers (including `Math.abs`, `$signed`)
        if (/[A-Za-z_$]/.test(ch)) {
            let j = i + 1;
            while (j < n && /[A-Za-z0-9_$]/.test(s[j])) j++;
            let word = s.slice(i, j);
            if (word === 'Math' && s[j] === '.' && /[A-Za-z_]/.test(s[j + 1] || '')) {
                let k = j + 1;
                while (k < n && /[A-Za-z0-9_]/.test(s[k])) k++;
                word = s.slice(i, k);
                j = k;
            } else if (word === 'Number' && s.slice(j).startsWith('.MAX_SAFE_INTEGER')) {
                word = 'Number.MAX_SAFE_INTEGER';
                j += '.MAX_SAFE_INTEGER'.length;
            }
            tokens.push({ type: 'id', value: word, pos: i, line });
            i = j;
            continue;
        }

        // String literal
        if (ch === '"' || ch === '\'') {
            const quote = ch;
            let j = i + 1;
            let str = '';
            while (j < n && s[j] !== quote) {
                if (s[j] === '\\' && j + 1 < n) {
                    str += s[j + 1];
                    j += 2;
                } else {
                    str += s[j++];
                }
            }
            tokens.push({ type: 'str', value: str, pos: i, line });
            i = j + 1;
            continue;
        }

        // Multi-char operators
        const t3 = s.slice(i, i + 3);
        if (['===', '!==', '>>>', '<<<', '**='].includes(t3)) {
            tokens.push({ type: 'op', value: t3, pos: i, line });
            i += 3;
            continue;
        }
        const t2 = s.slice(i, i + 2);
        if (['->', '=>', '==', '!=', '<=', '>=', '&&', '||', '<<', '>>', '**', '+=', '-=', '*=', '/=', '%=', '&=', '|=', '^='].includes(t2)) {
            tokens.push({ type: 'op', value: t2, pos: i, line });
            i += 2;
            continue;
        }
        if ('+-*/%&|^~!<>?:=,;.()[]{}'.includes(ch)) {
            tokens.push({ type: 'op', value: ch, pos: i, line });
            i++;
            continue;
        }

        throw new SyntaxError(`Unexpected character '${ch}' in ${language} kernel at line ${line}`);
    }

    return tokens;
}

// ---------------------------------------------------------------------------
// 2. Deterministic O(n) Stack/Recursive-Descent Parser (JS / WGSL / Verilog)
// ---------------------------------------------------------------------------

function sanitizeDslIdentifier(rawName) {
    let clean = String(rawName || 'v').replace(/[^A-Za-z0-9_]/g, '_');
    if (!/^[A-Za-z_]/.test(clean)) clean = `v_${clean}`;
    if (DSL_RESERVED_NAMES.has(clean)) clean = `k_${clean}`;
    return clean;
}

function inferTypeBounds(typeName, defaultBounds) {
    if (!typeName) return { bounds: [...defaultBounds], isInteger: Number.isInteger(defaultBounds[0]) && Number.isInteger(defaultBounds[1]) };
    const t = String(typeName).trim();
    if (t === 'bool' || t === 'boolean') return { bounds: [0, 1], isInteger: true };
    if (t === 'u8') return { bounds: [0, 255], isInteger: true };
    if (t === 'i8') return { bounds: [-128, 127], isInteger: true };
    if (t === 'u16') return { bounds: [0, 65535], isInteger: true };
    if (t === 'i16') return { bounds: [-32768, 32767], isInteger: true };
    if (t === 'u32') {
        const lo = Math.max(0, defaultBounds[0]);
        const hi = Math.max(lo + 1, defaultBounds[1]);
        return { bounds: [lo, hi], isInteger: true };
    }
    if (t === 'i32') {
        return { bounds: [...defaultBounds], isInteger: true };
    }
    if (t === 'f32' || t === 'f16' || t === 'f64' || t === 'number') {
        return { bounds: [...defaultBounds], isInteger: false };
    }
    // Verilog width `bv:u8` or `bv:s8`
    const m = t.match(/^bv:([us])(\d+)$/);
    if (m) {
        const signed = m[1] === 's';
        const w = Math.min(30, Math.max(1, parseInt(m[2], 10)));
        if (w <= 12) {
            return signed
                ? { bounds: [-(1 << (w - 1)), (1 << (w - 1)) - 1], isInteger: true }
                : { bounds: [0, (1 << w) - 1], isInteger: true };
        }
        return signed
            ? { bounds: [Math.min(-defaultBounds[1], defaultBounds[0]), defaultBounds[1]], isInteger: true }
            : { bounds: [Math.max(0, defaultBounds[0]), defaultBounds[1]], isInteger: true };
    }
    return { bounds: [...defaultBounds], isInteger: Number.isInteger(defaultBounds[0]) && Number.isInteger(defaultBounds[1]) };
}

/**
 * Parses a JS function/arrow/expression, WGSL `fn`, or combinational Verilog module/function/expression
 * into a unified normalized Kernel AST:
 *   `{ kernelName, language, params: [{ name, type, width, signed }], stmts: [...], returnExpr, invariants: [...] }`
 */
export function parseKernelSourceToAST(source, { language = 'auto' } = {}) {
    const lang = language === 'auto' ? detectKernelLanguage(source) : language.toLowerCase();
    const { cleanSource, pragmas } = stripCommentsAndCollectPragmas(source);
    const tokens = tokenizeKernelSource(cleanSource, lang);

    // Explicit O(n) bracket-balance stack verification before AST construction
    const bracketStack = [];
    const matchingOpen = { ')': '(', ']': '[', '}': '{' };
    for (const tok of tokens) {
        if (tok.type === 'op') {
            if (tok.value === '(' || tok.value === '[' || tok.value === '{') {
                bracketStack.push(tok);
            } else if (tok.value === ')' || tok.value === ']' || tok.value === '}') {
                const top = bracketStack.pop();
                if (!top || top.value !== matchingOpen[tok.value]) {
                    throw new SyntaxError(
                        `Unbalanced bracket '${tok.value}' at line ${tok.line} (expected match for '${top ? top.value : 'none'}')`
                    );
                }
            }
        }
    }
    if (bracketStack.length > 0) {
        const unclosed = bracketStack[bracketStack.length - 1];
        throw new SyntaxError(`Unclosed bracket '${unclosed.value}' opened at line ${unclosed.line}`);
    }

    let pos = 0;
    let literalSeq = 0;

    const peek = (off = 0) => tokens[pos + off] || null;
    const next = () => tokens[pos++] || null;
    const isId = (val = null, off = 0) => {
        const t = peek(off);
        if (!t || t.type !== 'id') return false;
        return val === null ? true : t.value === val;
    };
    const isOp = (val, off = 0) => {
        const t = peek(off);
        return Boolean(t && t.type === 'op' && t.value === val);
    };
    const matchId = (val) => {
        if (isId(val)) { pos++; return true; }
        return false;
    };
    const matchOp = (val) => {
        if (isOp(val)) { pos++; return true; }
        return false;
    };
    const expectOp = (val) => {
        const t = next();
        if (!t || t.type !== 'op' || t.value !== val) {
            throw new SyntaxError(`Expected '${val}', got '${t ? t.value : 'EOF'}' at line ${t?.line ?? '?'}`);
        }
        return t;
    };
    const expectAnyId = () => {
        const t = next();
        if (!t || t.type !== 'id') {
            throw new SyntaxError(`Expected identifier, got '${t ? t.value : 'EOF'}' at line ${t?.line ?? '?'}`);
        }
        return t.value;
    };

    // Unified expression parser across JS, WGSL, and combinational Verilog
    function parseExpr() {
        return parseTernary();
    }

    function parseTernary() {
        const cond = parseLogOr();
        if (matchOp('?')) {
            const whenTrue = parseExpr();
            expectOp(':');
            const whenFalse = parseTernary();
            return { kind: 'ternary', cond, whenTrue, whenFalse };
        }
        return cond;
    }

    function parseLogOr() {
        let left = parseLogAnd();
        while (matchOp('||') || matchId('or')) {
            left = { kind: 'bin', op: 'or', left, right: parseLogAnd() };
        }
        return left;
    }

    function parseLogAnd() {
        let left = parseBitOr();
        while (matchOp('&&') || matchId('and')) {
            left = { kind: 'bin', op: 'and', left, right: parseBitOr() };
        }
        return left;
    }

    function parseBitOr() {
        let left = parseBitXor();
        while (isOp('|')) {
            pos++;
            left = { kind: 'call', fn: 'bor', args: [left, parseBitXor()] };
        }
        return left;
    }

    function parseBitXor() {
        let left = parseBitAnd();
        while (isOp('^')) {
            pos++;
            if (lang === 'javascript' || lang === 'wgsl' || lang === 'verilog') {
                left = { kind: 'call', fn: 'xor', args: [left, parseBitAnd()] };
            }
        }
        return left;
    }

    function parseBitAnd() {
        let left = parseEquality();
        while (isOp('&')) {
            pos++;
            left = { kind: 'call', fn: 'band', args: [left, parseEquality()] };
        }
        return left;
    }

    function parseEquality() {
        let left = parseRelational();
        while (isOp('==') || isOp('===') || isOp('!=') || isOp('!==')) {
            const rawOp = next().value;
            const op = (rawOp === '==' || rawOp === '===') ? '==' : '<>';
            left = { kind: 'bin', op, left, right: parseRelational() };
        }
        return left;
    }

    function parseRelational() {
        let left = parseShift();
        while (isOp('<') || isOp('<=') || isOp('>') || isOp('>=')) {
            const op = next().value;
            left = { kind: 'bin', op, left, right: parseShift() };
        }
        return left;
    }

    function parseShift() {
        let left = parseAdditive();
        while (isOp('<<') || isOp('>>') || isOp('>>>') || isOp('<<<')) {
            const op = next().value;
            const sh = parseAdditive();
            // Lower `x << k` -> `x * (2 ^ k)` and `x >> k` -> `floor(x / (2 ^ k))` for exact Q43.20 DSL VM compatibility!
            const pow2 = (sh.kind === 'num' && Number.isInteger(sh.value) && sh.value >= 0 && sh.value <= 30)
                ? { kind: 'synthetic_const', value: Math.pow(2, sh.value) }
                : { kind: 'bin', op: '^', left: { kind: 'synthetic_const', value: 2 }, right: sh };
            if (op === '<<' || op === '<<<') {
                left = { kind: 'bin', op: '*', left, right: pow2 };
            } else {
                left = { kind: 'call', fn: 'floor', args: [{ kind: 'bin', op: '/', left, right: pow2 }] };
            }
        }
        return left;
    }

    function parseAdditive() {
        let left = parseMultiplicative();
        while (isOp('+') || isOp('-')) {
            const op = next().value;
            left = { kind: 'bin', op, left, right: parseMultiplicative() };
        }
        return left;
    }

    function parseMultiplicative() {
        let left = parsePower();
        while (isOp('*') || isOp('/') || isOp('%')) {
            const op = next().value;
            left = { kind: 'bin', op, left, right: parsePower() };
        }
        return left;
    }

    function parsePower() {
        let left = parseUnary();
        if (matchOp('**')) {
            left = { kind: 'bin', op: '^', left, right: parsePower() };
        }
        return left;
    }

    function parseUnary() {
        if (matchOp('+')) return parseUnary();
        if (matchOp('-')) {
            const inner = parseUnary();
            // Fold negative numeric literal `-42` into a single signed constant node so constant extraction sees `-42`!
            if (inner.kind === 'num') {
                return {
                    ...inner,
                    value: -inner.value,
                    raw: `-${inner.raw}`
                };
            }
            return { kind: 'unary', op: '-', arg: inner };
        }
        if (matchOp('!') || matchId('not')) {
            return { kind: 'unary', op: 'not', arg: parseUnary() };
        }
        if (matchOp('~')) {
            // Bitwise complement in unsigned/32-bit word arithmetic or Verilog bus
            return {
                kind: 'bin',
                op: '-',
                left: { kind: 'synthetic_const', value: -1 },
                right: parseUnary()
            };
        }
        return parsePostfix();
    }

    function parsePostfix() {
        let node = parsePrimary();
        // Verilog bit-select `x[k]` or part-select `x[hi:lo]`
        while (isOp('[')) {
            pos++;
            const hi = parseExpr();
            if (matchOp(':')) {
                const lo = parseExpr();
                expectOp(']');
                if (hi.kind === 'num' && lo.kind === 'num') {
                    const lsb = Math.min(hi.value, lo.value);
                    const width = Math.abs(hi.value - lo.value) + 1;
                    const shifted = lsb === 0
                        ? node
                        : { kind: 'call', fn: 'floor', args: [{ kind: 'bin', op: '/', left: node, right: { kind: 'synthetic_const', value: Math.pow(2, lsb) } }] };
                    node = { kind: 'bin', op: '%', left: shifted, right: { kind: 'synthetic_const', value: Math.pow(2, width) } };
                } else {
                    node = { kind: 'bin', op: '%', left: node, right: { kind: 'synthetic_const', value: 256 } };
                }
            } else {
                expectOp(']');
                const shifted = (hi.kind === 'num' && hi.value === 0)
                    ? node
                    : {
                        kind: 'call',
                        fn: 'floor',
                        args: [{
                            kind: 'bin',
                            op: '/',
                            left: node,
                            right: hi.kind === 'num'
                                ? { kind: 'synthetic_const', value: Math.pow(2, hi.value) }
                                : { kind: 'bin', op: '^', left: { kind: 'synthetic_const', value: 2 }, right: hi }
                        }]
                    };
                node = { kind: 'bin', op: '%', left: shifted, right: { kind: 'synthetic_const', value: 2 } };
            }
        }
        return node;
    }

    function normalizeCallNode(rawFn, args) {
        const cleanFn = rawFn.startsWith('Math.') ? rawFn.slice(5) : rawFn;
        // WGSL type casts `u32(x)`, `i32(x)`, `f32(x)`, Verilog `$signed(x)`, `$unsigned(x)`
        if (['u32', 'i32', 'u16', 'i16', 'u8', 'i8'].includes(cleanFn)) {
            return { kind: 'call', fn: 'floor', args: [args[0]] };
        }
        if (['f32', 'f16', 'f64', 'Number', '$signed', '$unsigned'].includes(cleanFn)) {
            return args[0];
        }
        // WGSL `clamp(x, lo, hi)` -> `min(max(x, lo), hi)`
        if (cleanFn === 'clamp' && args.length === 3) {
            return {
                kind: 'call',
                fn: 'min',
                args: [
                    { kind: 'call', fn: 'max', args: [args[0], args[1]] },
                    args[2]
                ]
            };
        }
        // WGSL `select(falseVal, trueVal, cond)` -> `cond ? trueVal : falseVal`!
        if (cleanFn === 'select' && args.length === 3) {
            return {
                kind: 'ternary',
                cond: args[2],
                whenTrue: args[1],
                whenFalse: args[0]
            };
        }
        // WGSL `mix(a, b, t)` -> `a + (b - a) * t`
        if (cleanFn === 'mix' && args.length === 3) {
            return {
                kind: 'bin',
                op: '+',
                left: args[0],
                right: {
                    kind: 'bin',
                    op: '*',
                    left: { kind: 'bin', op: '-', left: args[1], right: args[0] },
                    right: args[2]
                }
            };
        }
        // `pow(a, b)` -> `a ^ b`
        if (cleanFn === 'pow' && args.length === 2) {
            return { kind: 'bin', op: '^', left: args[0], right: args[1] };
        }
        // `trunc(x)` -> `x >= 0 ? floor(x) : ceil(x)`
        if (cleanFn === 'trunc' && args.length === 1) {
            return {
                kind: 'ternary',
                cond: { kind: 'bin', op: '>=', left: args[0], right: { kind: 'synthetic_const', value: 0 } },
                whenTrue: { kind: 'call', fn: 'floor', args: [args[0]] },
                whenFalse: { kind: 'call', fn: 'ceil', args: [args[0]] }
            };
        }
        // `sign(x)` -> `x > 0 ? 1 : (x < 0 ? -1 : 0)`
        if (cleanFn === 'sign' && args.length === 1) {
            return {
                kind: 'ternary',
                cond: { kind: 'bin', op: '>', left: args[0], right: { kind: 'synthetic_const', value: 0 } },
                whenTrue: { kind: 'synthetic_const', value: 1 },
                whenFalse: {
                    kind: 'ternary',
                    cond: { kind: 'bin', op: '<', left: args[0], right: { kind: 'synthetic_const', value: 0 } },
                    whenTrue: { kind: 'synthetic_const', value: -1 },
                    whenFalse: { kind: 'synthetic_const', value: 0 }
                }
            };
        }

        const supportedFns = new Set([
            'abs', 'min', 'max', 'floor', 'ceil', 'round', 'sqrt', 'cos', 'sin', 'tanh',
            'exp', 'log', 'gexp', 'glog', 'psig', 'sigmag', 'cyc_dist', 'xor', 'band', 'bor', 'ite'
        ]);
        const mapped = cleanFn.toLowerCase();
        if (supportedFns.has(mapped)) {
            return { kind: 'call', fn: mapped, args };
        }
        throw new Error(`Unsupported kernel function '${rawFn}' for GoldenProcessSpec compilation`);
    }

    function parsePrimary() {
        const t = peek();
        if (!t) throw new SyntaxError('Unexpected end of kernel expression');

        if (t.type === 'num') {
            pos++;
            return {
                kind: 'num',
                value: t.value,
                raw: t.raw,
                isInteger: t.isInteger,
                bitWidth: t.bitWidth || null,
                literalId: literalSeq++,
                line: t.line
            };
        }
        if (matchOp('(')) {
            const inner = parseExpr();
            expectOp(')');
            return inner;
        }
        // Verilog concatenation `{a, b}` (when widths are known or byte-packed)
        if (lang === 'verilog' && matchOp('{')) {
            const items = [parseExpr()];
            while (matchOp(',')) items.push(parseExpr());
            expectOp('}');
            let acc = items[0];
            for (let k = 1; k < items.length; k++) {
                const shiftW = items[k].bitWidth || 8;
                acc = {
                    kind: 'bin',
                    op: '+',
                    left: { kind: 'bin', op: '*', left: acc, right: { kind: 'synthetic_const', value: Math.pow(2, shiftW) } },
                    right: items[k]
                };
            }
            return acc;
        }
        if (t.type === 'id') {
            pos++;
            if (t.value === 'Math.PI') return { kind: 'const_sym', name: 'PI' };
            if (t.value === 'true') return { kind: 'const_sym', name: 'true' };
            if (t.value === 'false') return { kind: 'const_sym', name: 'false' };
            if (DSL_BUILTIN_CONSTS.has(t.value)) {
                return { kind: 'const_sym', name: t.value };
            }
            if (matchOp('(')) {
                const args = [];
                if (!isOp(')')) {
                    args.push(parseExpr());
                    while (matchOp(',')) {
                        if (isOp(')')) break;
                        args.push(parseExpr());
                    }
                }
                expectOp(')');
                return normalizeCallNode(t.value, args);
            }
            return { kind: 'var', name: t.value, line: t.line };
        }

        throw new SyntaxError(`Unexpected token '${t.value}' at line ${t.line}`);
    }

    function parseOptionalTypeAnnotation() {
        if (!matchOp(':')) return null;
        // e.g. `u32`, `i32`, `f32`, `number`, `vec2<f32>`
        const base = expectAnyId();
        if (matchOp('<')) {
            let depth = 1;
            while (pos < tokens.length && depth > 0) {
                const tk = next();
                if (tk.type === 'op' && tk.value === '<') depth++;
                else if (tk.type === 'op' && tk.value === '>') depth--;
            }
        }
        return base;
    }

    function parseBlockOrSingleStmt() {
        if (matchOp('{') || (lang === 'verilog' && matchId('begin'))) {
            const closeVerilog = tokens[pos - 1].type === 'id';
            const stmts = [];
            while (pos < tokens.length) {
                if (!closeVerilog && matchOp('}')) break;
                if (closeVerilog && matchId('end')) break;
                const st = parseStatement();
                if (st) stmts.push(st);
            }
            return stmts;
        }
        const single = parseStatement();
        return single ? [single] : [];
    }

    function parseStatement() {
        while (matchOp(';')) { /* skip empty semicolons */ }
        if (pos >= tokens.length || isOp('}') || (lang === 'verilog' && isId('end')) || (lang === 'verilog' && isId('endmodule'))) {
            return null;
        }

        // `return expr;`
        if (matchId('return')) {
            const expr = parseExpr();
            matchOp(';');
            return { kind: 'return', expr };
        }

        // `assert(cond);` / `invariant(cond);`
        if ((isId('assert') || isId('assume') || isId('invariant')) && isOp('(', 1)) {
            const kw = next().value;
            expectOp('(');
            const cond = parseExpr();
            expectOp(')');
            matchOp(';');
            return { kind: 'assert', assertKind: kw, cond };
        }

        // JS/TS/WGSL variable declaration: `const/let/var name[: type] = expr;` (including WGSL `var<function> x: f32 = ...`)
        if (isId('const') || isId('let') || isId('var')) {
            next();
            if (matchOp('<')) {
                while (pos < tokens.length && !matchOp('>')) pos++;
            }
            const name = expectAnyId();
            const vType = parseOptionalTypeAnnotation();
            let expr = { kind: 'synthetic_const', value: 0 };
            if (matchOp('=')) {
                expr = parseExpr();
            }
            matchOp(';');
            return { kind: 'let', name, varType: vType, expr };
        }

        // Verilog local declaration or continuous `assign`:
        // `wire [7:0] w = expr;` or `assign y = expr;`
        if (lang === 'verilog' && (isId('wire') || isId('reg') || isId('logic'))) {
            next();
            matchId('signed') || matchId('unsigned');
            if (matchOp('[')) {
                parseExpr();
                expectOp(':');
                parseExpr();
                expectOp(']');
            }
            const name = expectAnyId();
            let expr = null;
            if (matchOp('=')) {
                expr = parseExpr();
            }
            matchOp(';');
            return expr ? { kind: 'assign', name, expr } : null;
        }
        if (lang === 'verilog' && matchId('assign')) {
            const name = expectAnyId();
            expectOp('=');
            const expr = parseExpr();
            matchOp(';');
            return { kind: 'assign', name, expr };
        }
        if (lang === 'verilog' && (matchId('always_comb') || (isId('always') && isOp('@', 1)))) {
            if (tokens[pos - 1].value !== 'always_comb') {
                pos++; // consume `always`
                expectOp('@');
                if (matchOp('*')) { /* `@*` */ }
                else if (matchOp('(')) {
                    while (pos < tokens.length && !matchOp(')')) pos++;
                }
            }
            const body = parseBlockOrSingleStmt();
            return { kind: 'seq_block', body };
        }

        // `if (cond) { ... } else { ... }` (note: WGSL `if cond { ... }` omits parens!)
        if (matchId('if')) {
            let cond;
            if (matchOp('(')) {
                cond = parseExpr();
                expectOp(')');
            } else {
                cond = parseExpr();
            }
            const thenBody = parseBlockOrSingleStmt();
            let elseBody = [];
            if (matchId('else')) {
                elseBody = parseBlockOrSingleStmt();
            }
            return { kind: 'if', cond, thenBody, elseBody };
        }

        // Assignment `x = expr;` or compound `x += expr;`
        if (isId() && peek(1)?.type === 'op' && ['=', '+=', '-=', '*=', '/=', '%=', '&=', '|=', '^=', '<='].includes(peek(1).value)) {
            const name = expectAnyId();
            const op = next().value;
            const rhs = parseExpr();
            matchOp(';');
            if (op === '=' || (lang === 'verilog' && op === '<=')) {
                return { kind: 'assign', name, expr: rhs };
            }
            const baseOp = op.slice(0, -1);
            let combined;
            if (baseOp === '&') combined = { kind: 'call', fn: 'band', args: [{ kind: 'var', name }, rhs] };
            else if (baseOp === '|') combined = { kind: 'call', fn: 'bor', args: [{ kind: 'var', name }, rhs] };
            else if (baseOp === '^') combined = { kind: 'call', fn: 'xor', args: [{ kind: 'var', name }, rhs] };
            else combined = { kind: 'bin', op: baseOp, left: { kind: 'var', name }, right: rhs };
            return { kind: 'assign', name, expr: combined };
        }

        // Bare expression statement (treated as implicit return if final)
        const expr = parseExpr();
        matchOp(';');
        return { kind: 'expr_stmt', expr };
    }

    // Top-level dispatch: WGSL `fn`, JS `function` / arrow `(a, b) => ...`, Verilog `module` / `function`, or bare expression
    let kernelName = 'ExtractedKernel';
    const params = [];
    let returnType = null;
    const outputPorts = [];
    let stmts = [];

    // Skip optional `export` / `default`
    while (matchId('export') || matchId('default')) { /* skip */ }

    if (lang === 'wgsl' && matchId('fn')) {
        kernelName = expectAnyId();
        expectOp('(');
        while (pos < tokens.length && !isOp(')')) {
            const pName = expectAnyId();
            const pType = parseOptionalTypeAnnotation() || 'f32';
            params.push({ name: pName, type: pType });
            if (!matchOp(',')) break;
        }
        expectOp(')');
        if (matchOp('->')) {
            returnType = expectAnyId();
        }
        stmts = parseBlockOrSingleStmt();
    } else if (lang === 'verilog' && matchId('module')) {
        kernelName = expectAnyId();
        const verilogParamMap = new Map();
        if (matchOp('#')) {
            expectOp('(');
            while (pos < tokens.length && !isOp(')')) {
                matchId('parameter');
                const pName = expectAnyId();
                expectOp('=');
                const pVal = parseExpr();
                if (pVal.kind === 'num') verilogParamMap.set(pName, pVal.value);
                if (!matchOp(',')) break;
            }
            expectOp(')');
        }
        expectOp('(');
        let curDir = 'input';
        let curSigned = false;
        let curWidth = 1;
        while (pos < tokens.length && !isOp(')')) {
            if (isId('input') || isId('output') || isId('inout')) {
                curDir = next().value;
                curSigned = false;
                curWidth = 1;
            }
            if (isId('wire') || isId('reg') || isId('logic')) pos++;
            if (matchId('signed')) curSigned = true;
            else if (matchId('unsigned')) curSigned = false;
            if (matchOp('[')) {
                const msbNode = parseExpr();
                expectOp(':');
                const lsbNode = parseExpr();
                expectOp(']');
                const msb = msbNode.kind === 'num' ? msbNode.value : (verilogParamMap.get(msbNode.name) ?? 7);
                const lsb = lsbNode.kind === 'num' ? lsbNode.value : 0;
                curWidth = Math.abs(msb - lsb) + 1;
            }
            const portName = expectAnyId();
            if (curDir === 'input') {
                params.push({
                    name: portName,
                    type: `bv:${curSigned ? 's' : 'u'}${curWidth}`,
                    width: curWidth,
                    signed: curSigned
                });
            } else {
                outputPorts.push(portName);
            }
            if (!matchOp(',')) break;
        }
        expectOp(')');
        matchOp(';');
        while (pos < tokens.length && !isId('endmodule')) {
            const st = parseStatement();
            if (st) {
                if (st.kind === 'seq_block') stmts.push(...st.body);
                else stmts.push(st);
            }
        }
        matchId('endmodule');
    } else if (matchId('function')) {
        if (isId()) kernelName = expectAnyId();
        expectOp('(');
        while (pos < tokens.length && !isOp(')')) {
            const pName = expectAnyId();
            const pType = parseOptionalTypeAnnotation();
            let defaultVal = null;
            if (matchOp('=')) defaultVal = parseExpr();
            params.push({ name: pName, type: pType, defaultVal });
            if (!matchOp(',')) break;
        }
        expectOp(')');
        returnType = parseOptionalTypeAnnotation();
        stmts = parseBlockOrSingleStmt();
    } else {
        // Check for `const fnName = (a, b) => ...` or `(a, b) => ...` or bare expression
        const savedPos = pos;
        let parsedArrow = false;
        try {
            if ((isId('const') || isId('let')) && isId(null, 1) && isOp('=', 2)) {
                pos++;
                const maybeName = expectAnyId();
                expectOp('=');
                if (isOp('(') || (isId() && isOp('=>', 1))) {
                    kernelName = maybeName;
                } else {
                    pos = savedPos;
                }
            }
            if (isId() && isOp('=>', 1)) {
                const pName = expectAnyId();
                expectOp('=>');
                params.push({ name: pName, type: null });
                if (isOp('{')) stmts = parseBlockOrSingleStmt();
                else stmts = [{ kind: 'return', expr: parseExpr() }];
                parsedArrow = true;
            } else if (isOp('(')) {
                const openPos = pos;
                pos++;
                const candParams = [];
                let okParams = true;
                while (pos < tokens.length && !isOp(')')) {
                    if (!isId()) { okParams = false; break; }
                    const pName = expectAnyId();
                    const pType = parseOptionalTypeAnnotation();
                    candParams.push({ name: pName, type: pType });
                    if (!matchOp(',')) break;
                }
                if (okParams && matchOp(')')) {
                    const retType = parseOptionalTypeAnnotation();
                    if (matchOp('=>')) {
                        params.push(...candParams);
                        returnType = retType;
                        if (isOp('{')) stmts = parseBlockOrSingleStmt();
                        else stmts = [{ kind: 'return', expr: parseExpr() }];
                        parsedArrow = true;
                    } else {
                        pos = openPos;
                    }
                } else {
                    pos = openPos;
                }
            }
        } catch {
            pos = savedPos;
            parsedArrow = false;
        }

        if (!parsedArrow) {
            pos = savedPos;
            while (pos < tokens.length) {
                const st = parseStatement();
                if (st) stmts.push(st);
            }
        }
    }

    return {
        kernelName,
        language: lang,
        params,
        outputPorts,
        returnType,
        stmts,
        pragmas
    };
}

// ---------------------------------------------------------------------------
// 3. SSA / Mux-Tree Lowering & 64-Axis Variable / Magic-Constant Binding
// ---------------------------------------------------------------------------

function lowerStmtsToSsaBindings(stmts, outputPorts = []) {
    const ssaLets = []; // [{ ssaName, expr }]
    const assertions = [];
    let ssaCounter = 0;

    function cloneExprSubstituting(expr, varMap) {
        if (!expr) return expr;
        switch (expr.kind) {
            case 'var':
                return varMap.has(expr.name) ? { ...expr, name: varMap.get(expr.name) } : expr;
            case 'unary':
                return { ...expr, arg: cloneExprSubstituting(expr.arg, varMap) };
            case 'bin':
                return {
                    ...expr,
                    left: cloneExprSubstituting(expr.left, varMap),
                    right: cloneExprSubstituting(expr.right, varMap)
                };
            case 'ternary':
                return {
                    ...expr,
                    cond: cloneExprSubstituting(expr.cond, varMap),
                    whenTrue: cloneExprSubstituting(expr.whenTrue, varMap),
                    whenFalse: cloneExprSubstituting(expr.whenFalse, varMap)
                };
            case 'call':
                return {
                    ...expr,
                    args: expr.args.map((a) => cloneExprSubstituting(a, varMap))
                };
            default:
                return expr;
        }
    }

    function execBlock(blockStmts, curMap) {
        const map = new Map(curMap);
        let retExpr = null;
        let guardCond = null; // tracks early-return guard `if (c) return e1; return e2;`

        for (const st of blockStmts) {
            if (!st) continue;
            if (st.kind === 'let' || st.kind === 'assign') {
                const subRhs = cloneExprSubstituting(st.expr, map);
                const ssaName = sanitizeDslIdentifier(`${st.name}_${++ssaCounter}`);
                ssaLets.push({ origName: st.name, ssaName, expr: subRhs });
                map.set(st.name, ssaName);
                continue;
            }
            if (st.kind === 'assert') {
                assertions.push({
                    kind: st.assertKind,
                    expr: cloneExprSubstituting(st.cond, map)
                });
                continue;
            }
            if (st.kind === 'return') {
                const val = cloneExprSubstituting(st.expr, map);
                if (guardCond === null) {
                    return { map, retExpr: val, definitelyReturned: true };
                }
                retExpr = val;
                break;
            }
            if (st.kind === 'expr_stmt') {
                retExpr = cloneExprSubstituting(st.expr, map);
                continue;
            }
            if (st.kind === 'if') {
                const cond = cloneExprSubstituting(st.cond, map);
                const thenRes = execBlock(st.thenBody, map);
                const elseRes = execBlock(st.elseBody || [], map);

                if (thenRes.definitelyReturned && elseRes.definitelyReturned) {
                    return {
                        map,
                        retExpr: { kind: 'ternary', cond, whenTrue: thenRes.retExpr, whenFalse: elseRes.retExpr },
                        definitelyReturned: true
                    };
                }
                if (thenRes.definitelyReturned && !elseRes.definitelyReturned) {
                    // Early return in `then`: wrap remaining statements in `cond ? thenRet : rest`
                    const idx = blockStmts.indexOf(st);
                    const tailStmts = [
                        ...(st.elseBody || []),
                        ...blockStmts.slice(idx + 1)
                    ];
                    const tailRes = execBlock(tailStmts, map);
                    return {
                        map: tailRes.map,
                        retExpr: {
                            kind: 'ternary',
                            cond,
                            whenTrue: thenRes.retExpr,
                            whenFalse: tailRes.retExpr || { kind: 'synthetic_const', value: 0 }
                        },
                        definitelyReturned: true
                    };
                }

                // Merge mutated variables via `$mux` / ternary SSA bindings
                const allKeys = new Set([...thenRes.map.keys(), ...elseRes.map.keys()]);
                for (const k of allKeys) {
                    const tVar = thenRes.map.get(k) || map.get(k);
                    const fVar = elseRes.map.get(k) || map.get(k);
                    if (tVar && fVar && tVar !== fVar) {
                        const phiName = sanitizeDslIdentifier(`${k}_phi_${++ssaCounter}`);
                        ssaLets.push({
                            origName: k,
                            ssaName: phiName,
                            expr: {
                                kind: 'ternary',
                                cond,
                                whenTrue: { kind: 'var', name: tVar },
                                whenFalse: { kind: 'var', name: fVar }
                            }
                        });
                        map.set(k, phiName);
                    } else if (tVar && !fVar && map.has(k)) {
                        const phiName = sanitizeDslIdentifier(`${k}_phi_${++ssaCounter}`);
                        ssaLets.push({
                            origName: k,
                            ssaName: phiName,
                            expr: {
                                kind: 'ternary',
                                cond,
                                whenTrue: { kind: 'var', name: tVar },
                                whenFalse: { kind: 'var', name: map.get(k) }
                            }
                        });
                        map.set(k, phiName);
                    }
                }
                if (thenRes.retExpr && elseRes.retExpr) {
                    retExpr = { kind: 'ternary', cond, whenTrue: thenRes.retExpr, whenFalse: elseRes.retExpr };
                }
            }
        }

        if (!retExpr && outputPorts.length > 0) {
            const outName = outputPorts[0];
            if (map.has(outName)) {
                retExpr = { kind: 'var', name: map.get(outName) };
            }
        }
        if (!retExpr && ssaLets.length > 0) {
            retExpr = { kind: 'var', name: ssaLets[ssaLets.length - 1].ssaName };
        }

        return {
            map,
            retExpr: retExpr || { kind: 'synthetic_const', value: 0 },
            definitelyReturned: false
        };
    }

    const res = execBlock(stmts, new Map());
    return {
        ssaLets,
        returnExpr: res.retExpr,
        assertions
    };
}

function renderKernelExprToDsl(expr) {
    if (!expr) return '0';
    switch (expr.kind) {
        case 'num':
        case 'synthetic_const': {
            const v = Number(expr.value);
            return v < 0 ? `(${v})` : String(v);
        }
        case 'const_sym':
            return expr.name;
        case 'var':
            return expr.name;
        case 'unary':
            if (expr.op === 'not') return `(not (${renderKernelExprToDsl(expr.arg)}))`;
            return `(${expr.op}(${renderKernelExprToDsl(expr.arg)}))`;
        case 'bin':
            return `((${renderKernelExprToDsl(expr.left)}) ${expr.op} (${renderKernelExprToDsl(expr.right)}))`;
        case 'ternary':
            return `((${renderKernelExprToDsl(expr.cond)}) ? (${renderKernelExprToDsl(expr.whenTrue)}) : (${renderKernelExprToDsl(expr.whenFalse)}))`;
        case 'call':
            return `${expr.fn}(${expr.args.map((a) => renderKernelExprToDsl(a)).join(', ')})`;
        default:
            throw new Error(`Cannot render expression node '${expr.kind}' to GoldenProcessSpec DSL`);
    }
}

/**
 * Deterministic Tier-0 64-Axis Variable & Magic-Constant Extractor:
 *
 * Parses a JS, WGSL, or combinational Verilog kernel in O(n) time, automatically extracts up to
 * 64 free scalar input parameters (`mode: 'inputs'`), tunable magic numeric literals
 * (`mode: 'constants'`), or both (`mode: 'both'`), and compiles the kernel directly into a
 * validated `GoldenProcessSpec` + optional `GoldenDslBytecodeWebGPU` program.
 */
export function extractKernelAxes64(source, {
    language = 'auto',
    mode = 'inputs',
    defaultBounds = [0, 255],
    axisBounds = {},
    constantSpreadRatio = 0.5,
    includeTrivialConstants = false,
    deduplicateConstantsByValue = false,
    pinnedInputs = {},
    numChannels = 32,
    dynamicRange = true,
    selfTune = false,
    objectiveMode = 'maximize',
    extraInvariants = [],
    compileBytecode = true
} = {}) {
    if (!['inputs', 'constants', 'both'].includes(mode)) {
        throw new Error(`extractKernelAxes64: invalid mode '${mode}' (expected 'inputs' | 'constants' | 'both')`);
    }

    const C = Math.max(2, Math.min(QCSP_GEN_EXT_MAX_CHANNELS, numChannels | 0));
    const kernelAst = parseKernelSourceToAST(source, { language });
    const ssa = lowerStmtsToSsaBindings(kernelAst.stmts, kernelAst.outputPorts);

    // Collect declared formal parameter names and any free unbound variable identifiers
    const ssaBoundNames = new Set(ssa.ssaLets.map((l) => l.ssaName));
    const paramMetaByName = new Map();
    for (const p of kernelAst.params) {
        paramMetaByName.set(p.name, p);
    }

    const freeVarsOrdered = [];
    const freeVarSet = new Set();
    for (const p of kernelAst.params) {
        freeVarsOrdered.push(p.name);
        freeVarSet.add(p.name);
    }

    const numericLiterals = [];

    function scanExpr(expr) {
        if (!expr) return;
        if (expr.kind === 'var') {
            if (!ssaBoundNames.has(expr.name) && !DSL_BUILTIN_CONSTS.has(expr.name) && !freeVarSet.has(expr.name)) {
                freeVarSet.add(expr.name);
                freeVarsOrdered.push(expr.name);
            }
            return;
        }
        if (expr.kind === 'num') {
            numericLiterals.push(expr);
            return;
        }
        if (expr.kind === 'unary') { scanExpr(expr.arg); return; }
        if (expr.kind === 'bin') { scanExpr(expr.left); scanExpr(expr.right); return; }
        if (expr.kind === 'ternary') { scanExpr(expr.cond); scanExpr(expr.whenTrue); scanExpr(expr.whenFalse); return; }
        if (expr.kind === 'call') { expr.args.forEach(scanExpr); }
    }

    for (const lb of ssa.ssaLets) scanExpr(lb.expr);
    scanExpr(ssa.returnExpr);
    for (const asrt of ssa.assertions) scanExpr(asrt.expr);

    const extractedInputAxes = [];
    const extractedConstantAxes = [];
    const fixedLetBindings = [];
    const varRenameMap = new Map();
    const literalAxisById = new Map();

    // 1. Bind input variable axes (when `mode === 'inputs'` or `'both'`), otherwise pin them as `let` constants
    for (const origVar of freeVarsOrdered) {
        const dslName = sanitizeDslIdentifier(origVar);
        varRenameMap.set(origVar, dslName);
        const pMeta = paramMetaByName.get(origVar);
        const inferred = inferTypeBounds(pMeta?.type, defaultBounds);
        const customB = axisBounds[origVar] || axisBounds[dslName];
        const bounds = Array.isArray(customB) && customB.length === 2
            ? [Number(customB[0]), Number(customB[1])]
            : inferred.bounds;
        const isInt = Array.isArray(customB)
            ? (Number.isInteger(bounds[0]) && Number.isInteger(bounds[1]))
            : inferred.isInteger;

        const wantInputAxis = (mode === 'inputs' || mode === 'both') &&
            !(origVar in pinnedInputs) &&
            (extractedInputAxes.length + extractedConstantAxes.length < MAX_EXTRACTED_AXES_64);

        if (wantInputAxis) {
            extractedInputAxes.push({
                kind: 'input',
                originalName: origVar,
                axisName: dslName,
                paramType: pMeta?.type || null,
                bounds,
                isInteger: isInt,
                numChannels: C,
                dynamicRange
            });
        } else {
            const pinnedVal = origVar in pinnedInputs
                ? Number(pinnedInputs[origVar])
                : (pMeta?.defaultVal?.kind === 'num'
                    ? Number(pMeta.defaultVal.value)
                    : 0.5 * (bounds[0] + bounds[1]));
            fixedLetBindings.push({
                name: dslName,
                value: isInt ? Math.round(pinnedVal) : pinnedVal
            });
        }
    }

    // 2. Bind magic numeric literal axes (when `mode === 'constants'` or `'both'`)
    if (mode === 'constants' || mode === 'both') {
        const axisNameByConstVal = new Map();
        for (const lit of numericLiterals) {
            const val = Number(lit.value);
            if (!includeTrivialConstants && TRIVIAL_CONSTANTS.has(val)) {
                continue;
            }
            if (deduplicateConstantsByValue && axisNameByConstVal.has(val)) {
                literalAxisById.set(lit.literalId, axisNameByConstVal.get(val));
                continue;
            }
            if (extractedInputAxes.length + extractedConstantAxes.length >= MAX_EXTRACTED_AXES_64) {
                break;
            }
            const cIdx = extractedConstantAxes.length;
            const axName = `k_const_${cIdx}`;
            const customB = axisBounds[axName];
            let lo;
            let hi;
            if (Array.isArray(customB) && customB.length === 2) {
                lo = Number(customB[0]);
                hi = Number(customB[1]);
            } else if (lit.isInteger) {
                const halfSpan = Math.max(8, Math.ceil(Math.abs(val) * constantSpreadRatio));
                lo = Math.round(val - halfSpan);
                hi = Math.round(val + halfSpan);
                if (val >= 0 && lo < 0 && (lit.raw.endsWith('u') || lit.raw.endsWith('U') || lit.bitWidth)) {
                    lo = 0;
                    hi = Math.max(lo + Math.max(8, C - 1), Math.round(val + 2 * halfSpan));
                }
            } else {
                const halfSpan = Math.max(0.25, Math.abs(val) * constantSpreadRatio);
                lo = val - halfSpan;
                hi = val + halfSpan;
            }

            extractedConstantAxes.push({
                kind: 'constant',
                axisName: axName,
                originalValue: val,
                rawLiteral: lit.raw,
                line: lit.line,
                isInteger: Boolean(lit.isInteger),
                bounds: [lo, hi],
                numChannels: C,
                dynamicRange
            });
            literalAxisById.set(lit.literalId, axName);
            if (deduplicateConstantsByValue) {
                axisNameByConstVal.set(val, axName);
            }
        }
    }

    // Fallback: if 0 axes were extracted (e.g., `mode: 'constants'` on a function with only `0`/`1`,
    // or `mode: 'inputs'` on a 0-arg constant expression), promote trivial constants or synthesize a dummy probe axis
    if (extractedInputAxes.length === 0 && extractedConstantAxes.length === 0) {
        if ((mode === 'constants' || mode === 'both') && numericLiterals.length > 0) {
            const lit = numericLiterals[0];
            const axName = 'k_const_0';
            extractedConstantAxes.push({
                kind: 'constant',
                axisName: axName,
                originalValue: Number(lit.value),
                rawLiteral: lit.raw,
                line: lit.line,
                isInteger: Boolean(lit.isInteger),
                bounds: [Number(lit.value) - 8, Number(lit.value) + 8],
                numChannels: C,
                dynamicRange
            });
            literalAxisById.set(lit.literalId, axName);
        } else {
            extractedInputAxes.push({
                kind: 'input',
                originalName: 'x_probe',
                axisName: 'x_probe',
                paramType: null,
                bounds: [...defaultBounds],
                isInteger: true,
                numChannels: C,
                dynamicRange
            });
        }
    }

    function rewriteExprForDsl(expr) {
        if (!expr) return expr;
        if (expr.kind === 'var') {
            return varRenameMap.has(expr.name)
                ? { ...expr, name: varRenameMap.get(expr.name) }
                : expr;
        }
        if (expr.kind === 'num' && literalAxisById.has(expr.literalId)) {
            return { kind: 'var', name: literalAxisById.get(expr.literalId) };
        }
        if (expr.kind === 'unary') return { ...expr, arg: rewriteExprForDsl(expr.arg) };
        if (expr.kind === 'bin') {
            return { ...expr, left: rewriteExprForDsl(expr.left), right: rewriteExprForDsl(expr.right) };
        }
        if (expr.kind === 'ternary') {
            return {
                ...expr,
                cond: rewriteExprForDsl(expr.cond),
                whenTrue: rewriteExprForDsl(expr.whenTrue),
                whenFalse: rewriteExprForDsl(expr.whenFalse)
            };
        }
        if (expr.kind === 'call') {
            return { ...expr, args: expr.args.map(rewriteExprForDsl) };
        }
        return expr;
    }

    const allAxes = [...extractedInputAxes, ...extractedConstantAxes];
    const safeProcName = sanitizeDslIdentifier(kernelAst.kernelName || 'ExtractedKernel');
    const dslLines = [
        `process ${safeProcName} {`,
        `    solver ${selfTune ? 'self_tune' : 'static'} { extendedCapacity: ${allAxes.length > 32 || C > 32 ? 'true' : 'false'} }`
    ];

    for (const ax of allAxes) {
        const [lo, hi] = ax.bounds;
        let domainSpec;
        if (ax.dynamicRange) {
            const domainFn = ax.isInteger ? 'int_dynamic_range' : 'dynamic_range';
            domainSpec = `${domainFn}(${lo}, ${hi}, ${ax.numChannels})`;
        } else if (ax.isInteger && (hi - lo + 1) <= ax.numChannels) {
            const vals = [];
            for (let v = lo; v <= hi; v++) vals.push(v);
            domainSpec = `values(${vals.join(', ')})`;
        } else {
            domainSpec = `range(${lo}, ${hi}, ${ax.numChannels})`;
        }
        dslLines.push(`    axis ${ax.axisName} linear ${domainSpec}`);
    }

    for (const fb of fixedLetBindings) {
        dslLines.push(`    let ${fb.name} = ${fb.value < 0 ? `(${fb.value})` : fb.value}`);
    }

    for (const lb of ssa.ssaLets) {
        const rewritten = rewriteExprForDsl(lb.expr);
        dslLines.push(`    let ${lb.ssaName} = ${renderKernelExprToDsl(rewritten)}`);
    }

    const finalResultExpr = renderKernelExprToDsl(rewriteExprForDsl(ssa.returnExpr));
    dslLines.push(`    let kernel_out = ${finalResultExpr}`);

    for (let idx = 0; idx < ssa.assertions.length; idx++) {
        const invExpr = renderKernelExprToDsl(rewriteExprForDsl(ssa.assertions[idx].expr));
        dslLines.push(`    invariant kernel_inv_${idx}: ${invExpr}`);
    }
    for (let idx = 0; idx < extraInvariants.length; idx++) {
        const inv = extraInvariants[idx];
        if (typeof inv === 'string') {
            dslLines.push(`    invariant user_inv_${idx}: ${inv}`);
        } else if (inv && inv.expr) {
            dslLines.push(`    invariant ${sanitizeDslIdentifier(inv.name || `user_inv_${idx}`)}: ${inv.expr}`);
        }
    }

    if (objectiveMode === 'minimize') {
        dslLines.push('    objective -(kernel_out)');
    } else if (objectiveMode === 'abs_drift') {
        dslLines.push('    objective abs(kernel_out)');
    } else {
        dslLines.push('    objective kernel_out');
    }
    dslLines.push('}');

    const dslSource = dslLines.join('\n');
    const spec = parseGoldenProcessDSL(dslSource);
    const gpuCheck = canCompileSpecToGpuBytecode(spec);
    const bytecode = (compileBytecode && gpuCheck.supported)
        ? compileSpecToGpuBytecode(spec)
        : null;

    return {
        format: KERNEL_AXIS_EXTRACTOR_FORMAT,
        language: kernelAst.language,
        kernelName: kernelAst.kernelName,
        mode,
        axisCount: allAxes.length,
        axes: allAxes,
        inputAxes: extractedInputAxes,
        constantAxes: extractedConstantAxes,
        fixedBindings: fixedLetBindings,
        dslSource,
        spec,
        gpuBytecodeSupported: gpuCheck.supported,
        gpuBytecodeUnsupportedReason: gpuCheck.reason,
        bytecode,
        kernelAst
    };
}
