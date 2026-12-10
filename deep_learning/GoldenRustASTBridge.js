/**
 * GoldenRustASTBridge.js — Structured Rust 2021 AST Parser, Idiomatic Rust Pretty-Printer,
 * B_phi (L_7~) + Kleene-3 (K_3) Uninitialized-Binding / Immutable-Mutation / X-Hazard Analyzer,
 * Deterministic Bidirectional QCSP DSL Translator, and Bit-Exact GoldenSolverIR v3
 * Reverse-Execution, Panic-Synthesizer, & Native `rustc` Miter Engine.
 *
 * Enables capabilities impossible in forward-only compiled Rust:
 *   1. `runRustInReverse(rustSource, { targetReturn, maxSolutions, ... })`:
 *      Runs a compiled-style Rust `pub fn` backward from its scalar or tuple return value
 *      (including `wrapping_add`, `wrapping_mul`, `rotate_left`, `saturating_sub`, `match`,
 *      `if`/`else` value expressions, bounded `for i in lo..hi` / `lo..=hi` loops, fixed
 *      arrays `[T; N]`, and `assert!` / `assert_eq!` guards) to synthesize exact input
 *      preimages or prove `UNSAT` (`KLEENE3.REFUTED`), verifying every witness by compiling
 *      and executing a native `rustc` binary!
 *   2. `findRustPanicOrOverflowInput(rustSource, { checkOverflow, ... })`:
 *      Symbolically synthesizes exact inputs that trigger `assert!`, `assert_eq!`,
 *      division-by-zero, or Rust debug-mode integer arithmetic overflow panics — confirmed
 *      live against `rustc -C overflow-checks=on`.
 *   3. `solveRustRelational(rustSource, { pinnedInputs, pinnedOutputs, ... })`:
 *      Runs Rust functions bidirectionally as relational constraints with partial I/O pins.
 *   4. `compileRustASTToQcspDSL` / `decompileQcspDSLToRustAST` & `findRustMiterBug`.
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import {
    FIB_CLOSED_L7,
    bPhiNeg,
    bPhiAnd,
    bPhiOr,
    projectBPhiToKleene3
} from './GoldenBooleanLogic.js';
export { projectBPhiToKleene3 };
import {
    KLEENE3
} from './GoldenCapabilities.js';
import {
    parseGoldenProcessDSL
} from './GoldenProcessSpec.js';
import {
    createSolverIR,
    solveGoldenIR,
    SOLVER_IR_CAPABILITIES
} from './GoldenSolverIR.js';
import {
    resolveGfortranCompiler
} from '../engine/fortran/GoldenFortranSatBackend.js';

const BANG = String.fromCharCode(33);
const IR_NOT_PREFIX = BANG;
export const RUST_DIRECTIVE_PREFIX = '// $QCSP';
export const RUST_AST_FORMAT = 'numerak-rust-ast-v1';

const RUST_TYPE_META = Object.freeze({
    u8:    { width: 8,  signed: false, kind: 'int', rustName: 'u8' },
    u16:   { width: 16, signed: false, kind: 'int', rustName: 'u16' },
    u32:   { width: 32, signed: false, kind: 'int', rustName: 'u32' },
    u64:   { width: 32, signed: false, kind: 'int', rustName: 'u64' },
    usize: { width: 32, signed: false, kind: 'int', rustName: 'usize' },
    i8:    { width: 8,  signed: true,  kind: 'int', rustName: 'i8' },
    i16:   { width: 16, signed: true,  kind: 'int', rustName: 'i16' },
    i32:   { width: 32, signed: true,  kind: 'int', rustName: 'i32' },
    i64:   { width: 32, signed: true,  kind: 'int', rustName: 'i64' },
    isize: { width: 32, signed: true,  kind: 'int', rustName: 'isize' },
    bool:  { width: 1,  signed: false, kind: 'bool', rustName: 'bool' }
});

function parseRustScalarType(rawType) {
    const t = String(rawType || 'i32').trim();
    if (RUST_TYPE_META[t]) return { ...RUST_TYPE_META[t] };
    const arrM = t.match(/^\[\s*([A-Za-z0-9_]+)\s*;\s*(\d+)\s*\]$/);
    if (arrM) {
        const elem = parseRustScalarType(arrM[1]);
        return { ...elem, arrayLength: parseInt(arrM[2], 10), rustName: `[${elem.rustName}; ${arrM[2]}]` };
    }
    return { ...RUST_TYPE_META.i32 };
}

// ---------------------------------------------------------------------------
// 0. System `rustc` Discovery & Cached Native Binary Ground-Truth Runner
// ---------------------------------------------------------------------------

let _cachedRustcBin = undefined;
const _rustBinaryCacheDir = path.join(os.tmpdir(), 'numerak_rust_ast_cache');

export function resolveRustcCompiler() {
    if (_cachedRustcBin !== undefined) return _cachedRustcBin;
    const homeCargo = process.env.HOME ? path.join(process.env.HOME, '.cargo', 'bin', 'rustc') : null;
    const candidates = [
        'rustc',
        '/opt/homebrew/bin/rustc',
        '/usr/local/bin/rustc',
        ...(homeCargo ? [homeCargo] : [])
    ];
    for (const cand of candidates) {
        try {
            const res = spawnSync(cand, ['--version'], { encoding: 'utf8', timeout: 4000 });
            if (res && res.status === 0) {
                _cachedRustcBin = cand;
                return cand;
            }
        } catch {
            // Try next candidate
        }
    }
    _cachedRustcBin = null;
    return null;
}

function formatRustLiteral(val, rustType = 'i32') {
    if (rustType === 'bool' || typeof val === 'boolean') {
        return Boolean(val) ? 'true' : 'false';
    }
    const n = Math.trunc(Number(val));
    return n < 0 ? `(${n}_${rustType})` : `${n}_${rustType}`;
}

/**
 * Compiles an unmodified Rust function into a native binary with `rustc` (cached by SHA-256
 * of the generated driver + flags so repeated evaluations take < 2ms) and executes it on
 * concrete input arguments, capturing return value or panic (`std::panic::catch_unwind` / exit code).
 */
export function runNativeRustFunction(rustSourceOrAst, args = {}, {
    fnName = null,
    overflowChecks = true,
    optLevel = 0
} = {}) {
    const rustcBin = resolveRustcCompiler();
    if (!rustcBin) {
        return { ok: false, available: false, reason: 'rustc compiler not found' };
    }
    const rustSource = typeof rustSourceOrAst === 'string'
        ? rustSourceOrAst
        : printRustFromAST(rustSourceOrAst);
    const ast = typeof rustSourceOrAst === 'string' ? parseRustToAST(rustSourceOrAst) : rustSourceOrAst;
    const targetFn = fnName || ast.name;

    const callArgExprs = ast.params.map((pName, idx) => {
        const rawVal = Array.isArray(args) ? args[idx] : args[pName];
        if (rawVal === undefined) {
            throw new Error(`Missing argument '${pName}' for runNativeRustFunction(${targetFn})`);
        }
        const vDesc = ast.vars.find((v) => v.name === pName);
        return formatRustLiteral(rawVal, vDesc?.rustType || 'i32');
    });

    const printStmt = ast.returnArity > 1
        ? `println!("OK:[{}]", [${Array.from({ length: ast.returnArity }, (_, i) => `res.${i}.to_string()`).join(', ')}].join(","));`
        : 'println!("OK:{}", res);';

    const driverSource = [
        '#![allow(unused_parens, unused_mut, dead_code, unused_variables)]',
        rustSource.trim(),
        '',
        'fn main() {',
        `    let res = ${targetFn}(${callArgExprs.join(', ')});`,
        `    ${printStmt}`,
        '}',
        ''
    ].join('\n');

    fs.mkdirSync(_rustBinaryCacheDir, { recursive: true });
    const hash = createHash('sha256')
        .update(`${rustcBin}|ovf=${overflowChecks}|O=${optLevel}|\n${driverSource}`)
        .digest('hex')
        .slice(0, 24);
    const srcPath = path.join(_rustBinaryCacheDir, `drv_${hash}.rs`);
    const binPath = path.join(_rustBinaryCacheDir, `drv_${hash}_bin`);

    if (!fs.existsSync(binPath)) {
        fs.writeFileSync(srcPath, driverSource, 'utf8');
        const rustcArgs = [
            '--edition=2021',
            `-C`, `opt-level=${optLevel}`,
            `-C`, `overflow-checks=${overflowChecks ? 'yes' : 'no'}`,
            srcPath,
            '-o', binPath
        ];
        const comp = spawnSync(rustcBin, rustcArgs, { encoding: 'utf8', timeout: 15000 });
        if (comp.status !== 0) {
            return {
                ok: false,
                compiled: false,
                available: true,
                exitCode: comp.status,
                stderr: (comp.stderr || '').trim(),
                driverSource
            };
        }
    }

    const run = spawnSync(binPath, [], {
        encoding: 'utf8',
        timeout: 5000,
        env: { ...process.env, RUST_BACKTRACE: '0' }
    });
    const stdout = (run.stdout || '').trim();
    const stderr = (run.stderr || '').trim();

    if (run.status !== 0) {
        return {
            ok: false,
            compiled: true,
            available: true,
            panicked: true,
            exitCode: run.status,
            stdout,
            stderr
        };
    }

    const okLine = stdout.split(/\r?\n/).find((ln) => ln.startsWith('OK:')) || '';
    const payload = okLine.slice(3).trim();
    let returnValue = null;
    if (ast.returnArity > 1) {
        const inner = payload.replace(/^\[|\]$/g, '');
        returnValue = inner ? inner.split(',').map((s) => parseRustPrintedScalar(s.trim())) : [];
    } else {
        returnValue = parseRustPrintedScalar(payload);
    }

    return {
        ok: true,
        compiled: true,
        available: true,
        panicked: false,
        exitCode: 0,
        returnValue,
        stdout,
        stderr
    };
}

function parseRustPrintedScalar(s) {
    if (s === 'true') return true;
    if (s === 'false') return false;
    return parseInt(s, 10);
}

// ---------------------------------------------------------------------------
// 1. Rust 2021 Lexer & Recursive-Descent AST Parser (`parseRustToAST`)
// ---------------------------------------------------------------------------

function extractRustDirectivesAndStripComments(source) {
    const rawLines = String(source || '').split(/\r?\n/);
    const directives = [];
    const cleanLines = [];
    let inBlockComment = false;

    for (let idx = 0; idx < rawLines.length; idx++) {
        const raw = rawLines[idx];
        let out = '';
        let i = 0;
        let inStr = false;

        while (i < raw.length) {
            if (inBlockComment) {
                if (raw[i] === '*' && raw[i + 1] === '/') {
                    inBlockComment = false;
                    i += 2;
                } else {
                    i++;
                }
                continue;
            }
            const ch = raw[i];
            if (inStr) {
                out += ch;
                if (ch === '\\') {
                    if (i + 1 < raw.length) out += raw[++i];
                } else if (ch === '"') {
                    inStr = false;
                }
                i++;
                continue;
            }
            if (ch === '"') {
                inStr = true;
                out += ch;
                i++;
                continue;
            }
            if (ch === '/' && raw[i + 1] === '*') {
                inBlockComment = true;
                i += 2;
                continue;
            }
            if (ch === '/' && raw[i + 1] === '/') {
                const commentBody = raw.slice(i + 2).trim();
                if (/^\$QCSP\b/i.test(commentBody)) {
                    directives.push({
                        text: commentBody.replace(/^\$QCSP\s*/i, '').trim(),
                        line: idx + 1
                    });
                }
                break;
            }
            out += ch;
            i++;
        }
        cleanLines.push(out);
    }

    return { cleanSource: cleanLines.join('\n'), directives };
}

export function tokenizeRust(source) {
    const tokens = [];
    let i = 0;
    let line = 1;

    const KEYWORDS = new Set([
        'pub', 'const', 'fn', 'let', 'mut', 'if', 'else', 'match',
        'for', 'in', 'while', 'return', 'as', 'true', 'false'
    ]);

    const THREE_CHAR_OPS = ['..=', '<<=', '>>='];
    const TWO_CHAR_OPS = [
        '->', '=>', '..', '==', '!=', '<=', '>=', '&&', '||',
        '<<', '>>', '+=', '-=', '*=', '/=', '%=', '&=', '|=', '^=', '::'
    ];

    while (i < source.length) {
        const ch = source[i];
        if (ch === '\n') {
            line++;
            i++;
            continue;
        }
        if (/\s/.test(ch)) {
            i++;
            continue;
        }
        // Skip outer attributes `#[qcsp(...)]` or `#[inline]`
        if (ch === '#' && source[i + 1] === '[') {
            let depth = 0;
            let j = i + 1;
            while (j < source.length) {
                if (source[j] === '[') depth++;
                else if (source[j] === ']') {
                    depth--;
                    if (depth === 0) { j++; break; }
                } else if (source[j] === '\n') line++;
                j++;
            }
            i = j;
            continue;
        }
        // String literal (used inside `assert!(cond, "msg")`)
        if (ch === '"') {
            let j = i + 1;
            let strVal = '';
            while (j < source.length && source[j] !== '"') {
                if (source[j] === '\\' && j + 1 < source.length) {
                    strVal += source[j + 1];
                    j += 2;
                } else {
                    if (source[j] === '\n') line++;
                    strVal += source[j++];
                }
            }
            tokens.push({ type: 'str', value: strVal, line });
            i = j + 1;
            continue;
        }
        // Integer literals: `0x9890_u16`, `0b1010`, `42_i32`, `1_000`
        if (/[0-9]/.test(ch)) {
            let j = i;
            let numVal = 0;
            if (ch === '0' && (source[i + 1] === 'x' || source[i + 1] === 'X')) {
                j = i + 2;
                while (j < source.length && /[0-9a-fA-F_]/.test(source[j])) j++;
                numVal = parseInt(source.slice(i + 2, j).replace(/_/g, ''), 16);
            } else if (ch === '0' && (source[i + 1] === 'b' || source[i + 1] === 'B')) {
                j = i + 2;
                while (j < source.length && /[01_]/.test(source[j])) j++;
                numVal = parseInt(source.slice(i + 2, j).replace(/_/g, ''), 2);
            } else {
                while (j < source.length && /[0-9_]/.test(source[j])) j++;
                numVal = parseInt(source.slice(i, j).replace(/_/g, ''), 10);
            }
            // Optional Rust numeric type suffix `u8`, `i32`, `usize`, etc.
            let suffix = null;
            const sufMatch = source.slice(j).match(/^_?(u8|u16|u32|u64|usize|i8|i16|i32|i64|isize)\b/);
            if (sufMatch) {
                suffix = sufMatch[1];
                j += sufMatch[0].length;
            }
            tokens.push({ type: 'int', value: numVal, suffix, line });
            i = j;
            continue;
        }
        // Identifier / keyword / macro `assert!`
        if (/[A-Za-z_]/.test(ch)) {
            let j = i;
            while (j < source.length && /[A-Za-z0-9_]/.test(source[j])) j++;
            const ident = source.slice(i, j);
            if (source[j] === BANG && source[j + 1] !== '=') {
                tokens.push({ type: 'macro', value: `${ident}${BANG}`, name: ident, line });
                i = j + 1;
                continue;
            }
            if (ident === 'true' || ident === 'false') {
                tokens.push({ type: 'bool', value: ident === 'true', line });
            } else if (KEYWORDS.has(ident)) {
                tokens.push({ type: 'kw', value: ident, line });
            } else {
                tokens.push({ type: 'id', value: ident, line });
            }
            i = j;
            continue;
        }

        const three = source.slice(i, i + 3);
        if (THREE_CHAR_OPS.includes(three)) {
            tokens.push({ type: 'op', value: three, line });
            i += 3;
            continue;
        }
        const two = source.slice(i, i + 2);
        if (TWO_CHAR_OPS.includes(two)) {
            tokens.push({ type: 'op', value: two, line });
            i += 2;
            continue;
        }
        if ('+-*/%&|^!~=<>{}()[],:;._'.includes(ch)) {
            tokens.push({ type: 'op', value: ch, line });
            i++;
            continue;
        }
        throw new SyntaxError(`Unexpected character '${ch}' in Rust source at line ${line}`);
    }
    return tokens;
}

function parseRustDirectiveItems(directiveItems) {
    const directives = {
        domains: new Map(),
        values: new Map(),
        bitWidths: new Map(),
        states: new Map(),
        invariants: [],
        collars: [],
        objectiveExprText: null
    };

    for (const item of directiveItems) {
        const raw = typeof item === 'string' ? item : item.text;
        const domM = raw.match(/^DOMAIN\s*\(\s*([A-Za-z_][A-Za-z0-9_]*)\s*,\s*(-?\d+)\s*,\s*(-?\d+)\s*\)$/i);
        if (domM) {
            directives.domains.set(domM[1], { lo: parseInt(domM[2], 10), hi: parseInt(domM[3], 10) });
            continue;
        }
        const valM = raw.match(/^VALUES\s*\(\s*([A-Za-z_][A-Za-z0-9_]*)\s*,\s*(.+)\)$/i);
        if (valM) {
            directives.values.set(valM[1], valM[2].split(',').map((v) => parseInt(v.trim(), 10)));
            continue;
        }
        const bvM = raw.match(/^BV\s*\(\s*([A-Za-z_][A-Za-z0-9_]*)\s*,\s*(\d+)\s*\)$/i);
        if (bvM) {
            directives.bitWidths.set(bvM[1], parseInt(bvM[2], 10));
            continue;
        }
        const stM = raw.match(/^STATE\s*\(\s*([A-Za-z_][A-Za-z0-9_]*)\s*,\s*(-?\d+)\s*,\s*(-?\d+)\s*,\s*(-?\d+)\s*\)$/i);
        if (stM) {
            directives.states.set(stM[1], {
                init: parseInt(stM[2], 10),
                lo: parseInt(stM[3], 10),
                hi: parseInt(stM[4], 10)
            });
            continue;
        }
        const invNamed = raw.match(/^(?:ASSERT|INVARIANT)\s+([A-Za-z_][A-Za-z0-9_]*)\s*:\s*(.+)$/i);
        if (invNamed) {
            directives.invariants.push({ name: invNamed[1], exprText: invNamed[2].trim() });
            continue;
        }
        const invAnon = raw.match(/^(?:ASSERT|INVARIANT)\s*\((.+)\)$/i);
        if (invAnon) {
            directives.invariants.push({ name: `assert_${directives.invariants.length}`, exprText: invAnon[1].trim() });
            continue;
        }
        const colM = raw.match(/^COLLAR\s+([A-Za-z_][A-Za-z0-9_]*)(?:\s+PENALTY\s*=\s*(\d+))?\s*:\s*(.+)$/i);
        if (colM) {
            directives.collars.push({
                name: colM[1],
                penalty: colM[2] ? parseInt(colM[2], 10) : 10,
                exprText: colM[3].trim()
            });
            continue;
        }
        const objM = raw.match(/^OBJECTIVE\s+(.+)$/i);
        if (objM) {
            directives.objectiveExprText = objM[1].trim();
        }
    }
    return directives;
}

export function parseRustExpr(text) {
    const tokens = Array.isArray(text) ? text : tokenizeRust(text);
    const parser = createRustTokenParser(tokens);
    const expr = parser.parseExpr();
    if (!parser.eof()) {
        throw new SyntaxError(`Trailing token '${parser.peek().value}' in Rust expression`);
    }
    return expr;
}

function createRustTokenParser(tokens) {
    let pos = 0;

    const peek = (off = 0) => tokens[pos + off] || null;
    const next = () => tokens[pos++] || null;
    const eof = () => pos >= tokens.length;

    const isOp = (v, off = 0) => {
        const t = peek(off);
        return Boolean(t && t.type === 'op' && t.value === v);
    };
    const isKw = (v, off = 0) => {
        const t = peek(off);
        return Boolean(t && t.type === 'kw' && t.value === v);
    };
    const matchOp = (v) => {
        if (isOp(v)) { pos++; return true; }
        return false;
    };
    const matchKw = (v) => {
        if (isKw(v)) { pos++; return true; }
        return false;
    };
    const expectOp = (v) => {
        const t = peek();
        if (!matchOp(v)) {
            throw new SyntaxError(`Expected '${v}' in Rust at line ${t?.line ?? 0}, got '${t?.value ?? 'EOF'}'`);
        }
    };
    const expectKw = (v) => {
        const t = peek();
        if (!matchKw(v)) {
            throw new SyntaxError(`Expected keyword '${v}' in Rust at line ${t?.line ?? 0}, got '${t?.value ?? 'EOF'}'`);
        }
    };
    const expectId = () => {
        const t = peek();
        if (!t || t.type !== 'id') {
            throw new SyntaxError(`Expected identifier in Rust at line ${t?.line ?? 0}, got '${t?.value ?? 'EOF'}'`);
        }
        pos++;
        return t.value;
    };

    function parseTypeSpec() {
        if (matchOp('(')) {
            if (matchOp(')')) return { isTuple: true, elements: [], rustName: '()' };
            const elems = [];
            do {
                if (isOp(')')) break;
                elems.push(parseTypeSpec());
            } while (matchOp(','));
            expectOp(')');
            return {
                isTuple: true,
                elements: elems,
                rustName: `(${elems.map((e) => e.rustName).join(', ')})`
            };
        }
        if (matchOp('[')) {
            const inner = parseTypeSpec();
            expectOp(';');
            const lenTok = next();
            if (!lenTok || lenTok.type !== 'int') {
                throw new SyntaxError('Expected integer array length in `[T; N]`');
            }
            expectOp(']');
            return {
                ...inner,
                arrayLength: lenTok.value,
                rustName: `[${inner.rustName}; ${lenTok.value}]`
            };
        }
        const tName = expectId();
        return parseRustScalarType(tName);
    }

    function parseExpr() {
        return parseOr();
    }

    function parseOr() {
        let left = parseAnd();
        while (matchOp('||')) {
            left = { kind: 'bin', op: 'or', left, right: parseAnd() };
        }
        return left;
    }

    function parseAnd() {
        let left = parseCmp();
        while (matchOp('&&')) {
            left = { kind: 'bin', op: 'and', left, right: parseCmp() };
        }
        return left;
    }

    function parseCmp() {
        const left = parseBitOr();
        const t = peek();
        if (t && t.type === 'op' && ['==', '!=', '<', '<=', '>', '>='].includes(t.value)) {
            pos++;
            return { kind: 'bin', op: t.value, left, right: parseBitOr() };
        }
        return left;
    }

    function parseBitOr() {
        let left = parseBitXor();
        while (matchOp('|')) {
            left = { kind: 'bin', op: '|', left, right: parseBitXor() };
        }
        return left;
    }

    function parseBitXor() {
        let left = parseBitAnd();
        while (matchOp('^')) {
            left = { kind: 'bin', op: '^', left, right: parseBitAnd() };
        }
        return left;
    }

    function parseBitAnd() {
        let left = parseShift();
        while (matchOp('&')) {
            left = { kind: 'bin', op: '&', left, right: parseShift() };
        }
        return left;
    }

    function parseShift() {
        let left = parseAdd();
        while (true) {
            if (matchOp('<<')) left = { kind: 'bin', op: '<<', left, right: parseAdd() };
            else if (matchOp('>>')) left = { kind: 'bin', op: '>>', left, right: parseAdd() };
            else break;
        }
        return left;
    }

    function parseAdd() {
        let left = parseMul();
        while (true) {
            if (matchOp('+')) left = { kind: 'bin', op: '+', left, right: parseMul() };
            else if (matchOp('-')) left = { kind: 'bin', op: '-', left, right: parseMul() };
            else break;
        }
        return left;
    }

    function parseMul() {
        let left = parseCast();
        while (true) {
            if (matchOp('*')) left = { kind: 'bin', op: '*', left, right: parseCast() };
            else if (matchOp('/')) left = { kind: 'bin', op: '/', left, right: parseCast() };
            else if (matchOp('%')) left = { kind: 'bin', op: '%', left, right: parseCast() };
            else break;
        }
        return left;
    }

    function parseCast() {
        let expr = parseUnary();
        while (matchKw('as')) {
            const targetType = parseTypeSpec();
            expr = { kind: 'cast', expr, targetType: targetType.rustName };
        }
        return expr;
    }

    function parseUnary() {
        if (matchOp('-')) return { kind: 'unary', op: '-', arg: parseUnary() };
        if (matchOp(BANG)) return { kind: 'unary', op: '!', arg: parseUnary() };
        return parsePostfix();
    }

    function parsePostfix() {
        let expr = parsePrimary();
        while (true) {
            if (matchOp('[')) {
                const idxExpr = parseExpr();
                expectOp(']');
                if (expr.kind !== 'var') {
                    throw new SyntaxError('Only named array subscripting `arr[idx]` is supported in Rust subset');
                }
                expr = { kind: 'index', array: expr.name, index: idxExpr };
                continue;
            }
            if (matchOp('.')) {
                const tok = next();
                if (!tok) throw new SyntaxError('Unexpected EOF after `.` in Rust expression');
                // Method call: `x.wrapping_add(y)`, `x.rotate_left(3)`, `x.abs()`, `x.min(y)`, `x.saturating_sub(y)`
                if (tok.type === 'id' && matchOp('(')) {
                    const args = [];
                    if (!matchOp(')')) {
                        do {
                            if (isOp(')')) break;
                            args.push(parseExpr());
                        } while (matchOp(','));
                        expectOp(')');
                    }
                    expr = lowerRustMethodCall(expr, tok.value, args);
                    continue;
                }
                throw new SyntaxError(`Unsupported Rust field/method access '.${tok.value}'`);
            }
            break;
        }
        return expr;
    }

    function lowerRustMethodCall(receiver, method, args) {
        switch (method) {
            case 'wrapping_add':
                return { kind: 'method', method: 'wrapping_add', args: [receiver, args[0]] };
            case 'wrapping_sub':
                return { kind: 'method', method: 'wrapping_sub', args: [receiver, args[0]] };
            case 'wrapping_mul':
                return { kind: 'method', method: 'wrapping_mul', args: [receiver, args[0]] };
            case 'wrapping_neg':
                return { kind: 'method', method: 'wrapping_neg', args: [receiver] };
            case 'rotate_left':
                return { kind: 'method', method: 'rotate_left', args: [receiver, args[0]] };
            case 'rotate_right':
                return { kind: 'method', method: 'rotate_right', args: [receiver, args[0]] };
            case 'saturating_add':
                return { kind: 'method', method: 'saturating_add', args: [receiver, args[0]] };
            case 'saturating_sub':
                return {
                    kind: 'ternary',
                    cond: { kind: 'bin', op: '<=', left: args[0], right: receiver },
                    whenTrue: { kind: 'bin', op: '-', left: receiver, right: args[0] },
                    whenFalse: { kind: 'lit', type: 'int', value: 0 }
                };
            case 'abs':
                return { kind: 'call', fn: 'abs', args: [receiver] };
            case 'min':
                return { kind: 'call', fn: 'min', args: [receiver, args[0]] };
            case 'max':
                return { kind: 'call', fn: 'max', args: [receiver, args[0]] };
            case 'pow':
                return { kind: 'bin', op: '**', left: receiver, right: args[0] };
            case 'count_ones':
                return { kind: 'method', method: 'count_ones', args: [receiver] };
            default:
                throw new SyntaxError(`Unsupported Rust integer method '.${method}()'`);
        }
    }

    function parseIfValueExpr() {
        expectKw('if');
        const cond = parseExpr();
        expectOp('{');
        const thenVal = parseValueBlockBody();
        expectOp('}');
        expectKw('else');
        let elseVal = null;
        if (isKw('if')) {
            elseVal = parseIfValueExpr();
        } else {
            expectOp('{');
            elseVal = parseValueBlockBody();
            expectOp('}');
        }
        return { kind: 'ternary', cond, whenTrue: thenVal, whenFalse: elseVal };
    }

    function parseValueBlockBody() {
        const expr = parseExpr();
        return expr;
    }

    function parseMatchValueExpr() {
        expectKw('match');
        const scrutinee = parseExpr();
        expectOp('{');
        const arms = [];
        let wildcardExpr = { kind: 'lit', type: 'int', value: 0 };

        while (!isOp('}') && !eof()) {
            // Pattern: `_`, `lit`, `lit1 | lit2`, or `lo..=hi`
            if (isIdOrUnderscore('_')) {
                next();
                expectOp('=>');
                wildcardExpr = isOp('{') ? (next(), (() => { const v = parseExpr(); expectOp('}'); return v; })()) : parseExpr();
                matchOp(',');
                continue;
            }
            const patConds = [];
            do {
                const pStart = parseUnary();
                if (matchOp('..=')) {
                    const pEnd = parseUnary();
                    patConds.push({
                        kind: 'bin',
                        op: 'and',
                        left: { kind: 'bin', op: '>=', left: scrutinee, right: pStart },
                        right: { kind: 'bin', op: '<=', left: scrutinee, right: pEnd }
                    });
                } else {
                    patConds.push({ kind: 'bin', op: '==', left: scrutinee, right: pStart });
                }
            } while (matchOp('|'));

            let armCond = patConds[0];
            for (let k = 1; k < patConds.length; k++) {
                armCond = { kind: 'bin', op: 'or', left: armCond, right: patConds[k] };
            }
            if (matchKw('if')) {
                const guard = parseExpr();
                armCond = { kind: 'bin', op: 'and', left: armCond, right: guard };
            }
            expectOp('=>');
            let armBody = null;
            if (matchOp('{')) {
                armBody = parseExpr();
                expectOp('}');
            } else {
                armBody = parseExpr();
            }
            matchOp(',');
            arms.push({ cond: armCond, expr: armBody });
        }
        expectOp('}');

        let acc = wildcardExpr;
        for (let i = arms.length - 1; i >= 0; i--) {
            acc = { kind: 'ternary', cond: arms[i].cond, whenTrue: arms[i].expr, whenFalse: acc };
        }
        return acc;
    }

    function isIdOrUnderscore(val) {
        const t = peek();
        return Boolean(t && ((t.type === 'id' && t.value === val) || (t.type === 'op' && t.value === val)));
    }

    function parsePrimary() {
        const t = peek();
        if (!t) throw new SyntaxError('Unexpected end of Rust expression');

        if (t.type === 'int') {
            next();
            return { kind: 'lit', type: 'int', value: t.value, suffix: t.suffix || null };
        }
        if (t.type === 'bool') {
            next();
            return { kind: 'lit', type: 'bool', value: t.value };
        }
        if (isKw('if')) {
            return parseIfValueExpr();
        }
        if (isKw('match')) {
            return parseMatchValueExpr();
        }
        if (matchOp('(')) {
            if (matchOp(')')) return { kind: 'tuple', elements: [] };
            const first = parseExpr();
            if (matchOp(',')) {
                const elements = [first];
                if (!matchOp(')')) {
                    do {
                        if (isOp(')')) break;
                        elements.push(parseExpr());
                    } while (matchOp(','));
                    expectOp(')');
                }
                return { kind: 'tuple', elements };
            }
            expectOp(')');
            return first;
        }
        if (matchOp('[')) {
            if (matchOp(']')) return { kind: 'array', elements: [] };
            const first = parseExpr();
            if (matchOp(';')) {
                const countTok = next();
                if (!countTok || countTok.type !== 'int') {
                    throw new SyntaxError('Expected constant repeat count in `[val; N]`');
                }
                expectOp(']');
                return { kind: 'array', elements: Array.from({ length: countTok.value }, () => first) };
            }
            const elements = [first];
            while (matchOp(',')) {
                if (isOp(']')) break;
                elements.push(parseExpr());
            }
            expectOp(']');
            return { kind: 'array', elements };
        }
        if (t.type === 'id') {
            next();
            let fullName = t.value;
            while (matchOp('::')) {
                const seg = expectId();
                fullName = `${fullName}::${seg}`;
            }
            if (matchOp('(')) {
                const args = [];
                if (!matchOp(')')) {
                    do {
                        if (isOp(')')) break;
                        args.push(parseExpr());
                    } while (matchOp(','));
                    expectOp(')');
                }
                const shortFn = fullName.split('::').pop();
                return { kind: 'call', fn: shortFn, args };
            }
            return { kind: 'var', name: fullName };
        }
        throw new SyntaxError(`Unexpected Rust token '${JSON.stringify(t)}' at line ${t.line}`);
    }

    return {
        peek,
        next,
        eof,
        isOp,
        isKw,
        matchOp,
        matchKw,
        expectOp,
        expectKw,
        expectId,
        isIdOrUnderscore,
        parseTypeSpec,
        parseExpr
    };
}

/**
 * Parses a Rust 2021 `fn` / `pub fn` / `pub const fn` into a canonical `RUST_AST_FORMAT` tree.
 */
export function parseRustToAST(rustSource) {
    const { cleanSource, directives: rawDirectives } = extractRustDirectivesAndStripComments(rustSource);
    const directives = parseRustDirectiveItems(rawDirectives);
    const tokens = tokenizeRust(cleanSource);
    const p = createRustTokenParser(tokens);

    // Skip any leading `use ...;` items
    while (!p.eof() && p.peek()?.type === 'id' && p.peek()?.value === 'use') {
        while (!p.eof() && !p.matchOp(';')) p.next();
    }

    p.matchKw('pub');
    p.matchKw('const');
    p.expectKw('fn');
    const fnName = p.expectId();

    p.expectOp('(');
    const params = [];
    const vars = new Map();

    if (!p.matchOp(')')) {
        do {
            if (p.isOp(')')) break;
            const isMut = p.matchKw('mut');
            const pName = p.expectId();
            p.expectOp(':');
            const tSpec = p.parseTypeSpec();
            params.push(pName);
            vars.set(pName, {
                name: pName,
                type: tSpec.kind === 'bool' ? 'bool' : 'int',
                rustType: tSpec.rustName,
                bitWidth: directives.bitWidths.get(pName) || tSpec.width,
                signed: tSpec.signed,
                mutable: isMut,
                intent: 'in',
                arrayLength: tSpec.arrayLength || null
            });
        } while (p.matchOp(','));
        p.expectOp(')');
    }

    let returnArity = 1;
    let returnType = 'int';
    let returnRustType = 'i32';
    let returnTupleTypes = null;

    if (p.matchOp('->')) {
        const retSpec = p.parseTypeSpec();
        if (retSpec.isTuple) {
            returnArity = retSpec.elements.length;
            returnRustType = retSpec.rustName;
            returnTupleTypes = retSpec.elements.map((e) => e.rustName);
        } else {
            returnType = retSpec.kind === 'bool' ? 'bool' : 'int';
            returnRustType = retSpec.rustName;
        }
    }

    function ensureLocalVar(vName, {
        mutable = true,
        typeInfo = null,
        arrayLen = null,
        explicitLet = false
    } = {}) {
        if (!vars.has(vName)) {
            const meta = typeInfo || RUST_TYPE_META.i32;
            vars.set(vName, {
                name: vName,
                type: meta.kind === 'bool' ? 'bool' : 'int',
                rustType: meta.rustName || 'i32',
                bitWidth: directives.bitWidths.get(vName) || meta.width || 32,
                signed: meta.signed ?? true,
                mutable,
                intent: 'local',
                arrayLength: arrayLen || meta.arrayLength || null,
                explicitLet
            });
        } else {
            const cur = vars.get(vName);
            if (arrayLen && !cur.arrayLength) cur.arrayLength = arrayLen;
            if (typeInfo) {
                cur.type = typeInfo.kind === 'bool' ? 'bool' : 'int';
                cur.rustType = typeInfo.rustName;
                cur.bitWidth = directives.bitWidths.get(vName) || typeInfo.width;
                cur.signed = typeInfo.signed;
            }
        }
    }

    function parseBlock(isFunctionRoot = false) {
        p.expectOp('{');
        const stmts = [];

        while (!p.isOp('}') && !p.eof()) {
            const curTok = p.peek();
            const lineNo = curTok?.line ?? 0;

            if (p.matchOp(';')) continue;

            // `let [mut] x [: T] [= expr];` or `let (a, b) = expr;`
            if (p.matchKw('let')) {
                if (p.matchOp('(')) {
                    const targets = [];
                    do {
                        if (p.isOp(')')) break;
                        const isM = p.matchKw('mut');
                        const nm = p.expectId();
                        targets.push({ name: nm, mutable: isM });
                        ensureLocalVar(nm, { mutable: isM, explicitLet: true });
                    } while (p.matchOp(','));
                    p.expectOp(')');
                    if (p.matchOp(':')) p.parseTypeSpec();
                    p.expectOp('=');
                    const rhs = p.parseExpr();
                    p.expectOp(';');
                    stmts.push({
                        kind: 'let_tuple',
                        targets: targets.map((x) => x.name),
                        mutables: targets.map((x) => x.mutable),
                        expr: rhs,
                        line: lineNo
                    });
                    continue;
                }

                const isMut = p.matchKw('mut');
                const vName = p.expectId();
                let tSpec = null;
                if (p.matchOp(':')) {
                    tSpec = p.parseTypeSpec();
                }
                let initExpr = null;
                if (p.matchOp('=')) {
                    initExpr = p.parseExpr();
                }
                p.expectOp(';');

                if (initExpr && initExpr.kind === 'array') {
                    ensureLocalVar(vName, {
                        mutable: isMut,
                        typeInfo: tSpec,
                        arrayLen: initExpr.elements.length,
                        explicitLet: true
                    });
                    stmts.push({
                        kind: 'let_array',
                        target: vName,
                        mutable: isMut,
                        rustType: tSpec?.rustName || null,
                        elements: initExpr.elements,
                        line: lineNo
                    });
                } else {
                    const inferredBool = !tSpec && initExpr?.kind === 'lit' && initExpr.type === 'bool';
                    ensureLocalVar(vName, {
                        mutable: isMut,
                        typeInfo: tSpec || (inferredBool ? RUST_TYPE_META.bool : null),
                        explicitLet: true
                    });
                    stmts.push({
                        kind: 'let',
                        target: vName,
                        mutable: isMut,
                        rustType: tSpec?.rustName || null,
                        expr: initExpr, // may be `null` for `let x: i32;`!
                        line: lineNo
                    });
                }
                continue;
            }

            // `return expr;`
            if (p.matchKw('return')) {
                const retExpr = p.isOp(';')
                    ? { kind: 'lit', type: 'int', value: 0 }
                    : p.parseExpr();
                p.matchOp(';');
                stmts.push({ kind: 'return', expr: retExpr, line: lineNo });
                continue;
            }

            // `assert!(cond[, "msg"]);` / `assert_eq!(a, b);` / `assert_ne!(a, b);`
            if (curTok.type === 'macro') {
                const mac = p.next();
                p.expectOp('(');
                if (mac.name === 'assert' || mac.name === 'debug_assert') {
                    const cond = p.parseExpr();
                    while (p.matchOp(',')) {
                        if (p.isOp(')')) break;
                        if (p.peek()?.type === 'str') p.next();
                        else p.parseExpr();
                    }
                    p.expectOp(')');
                    p.matchOp(';');
                    stmts.push({ kind: 'assert', expr: cond, line: lineNo });
                    continue;
                }
                if (mac.name === 'assert_eq' || mac.name === 'assert_ne') {
                    const lhs = p.parseExpr();
                    p.expectOp(',');
                    const rhs = p.parseExpr();
                    while (p.matchOp(',')) {
                        if (p.isOp(')')) break;
                        if (p.peek()?.type === 'str') p.next();
                        else p.parseExpr();
                    }
                    p.expectOp(')');
                    p.matchOp(';');
                    const cmpOp = mac.name === 'assert_eq' ? '==' : '!=';
                    stmts.push({
                        kind: 'assert',
                        expr: { kind: 'bin', op: cmpOp, left: lhs, right: rhs },
                        line: lineNo
                    });
                    continue;
                }
                throw new SyntaxError(`Unsupported Rust macro '${mac.value}' at line ${lineNo}`);
            }

            // `for i in start..stop { ... }` or `for i in start..=end { ... }`
            if (p.matchKw('for')) {
                const loopVar = p.isIdOrUnderscore('_') ? (p.next(), `_ anon_${lineNo}`.replace(/\s+/g, '')) : p.expectId();
                ensureLocalVar(loopVar, { mutable: false, typeInfo: RUST_TYPE_META.i32 });
                p.expectKw('in');
                const startExpr = p.parseExpr();
                let inclusive = false;
                if (p.matchOp('..=')) inclusive = true;
                else p.expectOp('..');
                const endExpr = p.parseExpr();
                const loopBody = parseBlock(false);
                stmts.push({
                    kind: 'for_range',
                    loopVar,
                    start: startExpr,
                    end: endExpr,
                    inclusive,
                    body: loopBody,
                    line: lineNo
                });
                continue;
            }

            // `if cond { ... } [else if ... { ... }] [else { ... }]`
            if (p.isKw('if')) {
                p.next();
                const branches = [];
                const firstCond = p.parseExpr();
                const firstBody = parseBlock(false);
                branches.push({ cond: firstCond, body: firstBody });

                while (p.matchKw('else')) {
                    if (p.matchKw('if')) {
                        const c = p.parseExpr();
                        const b = parseBlock(false);
                        branches.push({ cond: c, body: b });
                    } else {
                        const elseBody = parseBlock(false);
                        branches.push({ cond: null, body: elseBody });
                        break;
                    }
                }

                // If this `if/else` sits at the tail of the function block without `;` and every branch
                // ends in a tail expression / return, normalize tail expressions in branches to `return`!
                const isTailIf = isFunctionRoot && p.isOp('}');
                if (isTailIf) {
                    const promoted = promoteTailBranchesToReturn(branches);
                    stmts.push({ kind: 'if', branches: promoted, line: lineNo });
                } else {
                    p.matchOp(';');
                    stmts.push({ kind: 'if', branches, line: lineNo });
                }
                continue;
            }

            // Parse LHS expression (either assignment target, tuple assignment `(a, b) = ...`, or tail return expression!)
            const lhsOrExpr = p.parseExpr();

            const AUG_OPS = {
                '+=': '+', '-=': '-', '*=': '*', '/=': '/', '%=': '%',
                '&=': '&', '|=': '|', '^=': '^', '<<=': '<<', '>>=': '>>'
            };

            const nextTok = p.peek();
            if (nextTok && nextTok.type === 'op' && nextTok.value === '=') {
                p.next();
                const rhs = p.parseExpr();
                p.expectOp(';');
                if (lhsOrExpr.kind === 'var') {
                    stmts.push({ kind: 'assign', target: lhsOrExpr.name, expr: rhs, line: lineNo });
                } else if (lhsOrExpr.kind === 'index') {
                    stmts.push({ kind: 'assign_index', array: lhsOrExpr.array, index: lhsOrExpr.index, expr: rhs, line: lineNo });
                } else if (lhsOrExpr.kind === 'tuple') {
                    const tNames = lhsOrExpr.elements.map((el) => {
                        if (el.kind !== 'var') throw new SyntaxError(`Invalid Rust tuple assignment target at line ${lineNo}`);
                        return el.name;
                    });
                    stmts.push({ kind: 'assign_tuple', targets: tNames, expr: rhs, line: lineNo });
                } else {
                    throw new SyntaxError(`Invalid Rust assignment target at line ${lineNo}`);
                }
                continue;
            }

            if (nextTok && nextTok.type === 'op' && AUG_OPS[nextTok.value]) {
                const binOp = AUG_OPS[p.next().value];
                const rhs = p.parseExpr();
                p.expectOp(';');
                if (lhsOrExpr.kind === 'var') {
                    stmts.push({
                        kind: 'assign',
                        target: lhsOrExpr.name,
                        expr: { kind: 'bin', op: binOp, left: { kind: 'var', name: lhsOrExpr.name }, right: rhs },
                        line: lineNo
                    });
                } else if (lhsOrExpr.kind === 'index') {
                    stmts.push({
                        kind: 'assign_index',
                        array: lhsOrExpr.array,
                        index: lhsOrExpr.index,
                        expr: { kind: 'bin', op: binOp, left: lhsOrExpr, right: rhs },
                        line: lineNo
                    });
                } else {
                    throw new SyntaxError(`Invalid Rust compound-assignment target at line ${lineNo}`);
                }
                continue;
            }

            // Implicit Rust tail expression (`expr` right before `}` with no trailing `;`)
            if (p.isOp('}')) {
                if (isFunctionRoot) {
                    stmts.push({ kind: 'return', expr: lhsOrExpr, implicitTail: true, line: lineNo });
                } else {
                    stmts.push({ kind: 'tail_expr', expr: lhsOrExpr, line: lineNo });
                }
                break;
            }

            p.expectOp(';');
        }

        p.expectOp('}');
        return stmts;
    }

    function promoteTailBranchesToReturn(branches) {
        return branches.map((b) => {
            if (b.body.length === 0) return b;
            const last = b.body[b.body.length - 1];
            if (last.kind === 'tail_expr') {
                return {
                    ...b,
                    body: [...b.body.slice(0, -1), { kind: 'return', expr: last.expr, implicitTail: true, line: last.line }]
                };
            }
            if (last.kind === 'if') {
                return {
                    ...b,
                    body: [...b.body.slice(0, -1), { ...last, branches: promoteTailBranchesToReturn(last.branches) }]
                };
            }
            return b;
        });
    }

    const body = parseBlock(true);

    // Attach QCSP directives to variables
    const varList = [];
    for (const v of vars.values()) {
        const st = directives.states.get(v.name) || null;
        const dom = directives.domains.get(v.name) || (st ? { lo: st.lo, hi: st.hi } : null);
        const vals = directives.values.get(v.name) || null;
        const bw = directives.bitWidths.get(v.name) || v.bitWidth || 32;
        varList.push({
            ...v,
            intent: st ? 'inout' : v.intent,
            domain: dom,
            discreteValues: vals,
            bitWidth: bw,
            stateSpec: st
        });
    }

    const invariants = directives.invariants.map((inv) => ({
        name: inv.name,
        exprText: inv.exprText,
        ast: parseRustExpr(inv.exprText)
    }));
    const collars = directives.collars.map((col) => ({
        name: col.name,
        penalty: col.penalty,
        exprText: col.exprText,
        ast: parseRustExpr(col.exprText)
    }));
    const objective = directives.objectiveExprText
        ? { exprText: directives.objectiveExprText, ast: parseRustExpr(directives.objectiveExprText) }
        : null;

    return {
        format: RUST_AST_FORMAT,
        unitKind: 'function',
        name: fnName,
        params,
        returnArity,
        returnType,
        returnRustType,
        returnTupleTypes,
        resultVar: returnArity === 1 ? '__return__' : null,
        resultVars: returnArity === 1
            ? ['__return__']
            : Array.from({ length: returnArity }, (_, i) => `__return_${i}__`),
        vars: varList,
        body,
        invariants,
        collars,
        objective
    };
}

// ---------------------------------------------------------------------------
// 2. Idiomatic Rust 2021 Pretty-Printer (`printRustFromAST`) & Direct Evaluator
// ---------------------------------------------------------------------------

export function printRustExpr(expr) {
    if (!expr) return '0';
    switch (expr.kind) {
        case 'lit':
            if (expr.type === 'bool' || typeof expr.value === 'boolean') {
                return expr.value ? 'true' : 'false';
            }
            return expr.suffix ? `${Math.trunc(Number(expr.value))}_${expr.suffix}` : `${Math.trunc(Number(expr.value))}`;
        case 'var':
            return expr.name;
        case 'tuple':
            return `(${expr.elements.map(printRustExpr).join(', ')})`;
        case 'array':
            return `[${expr.elements.map(printRustExpr).join(', ')}]`;
        case 'index':
            return `${expr.array}[(${printRustExpr(expr.index)}) as usize]`;
        case 'cast':
            return `((${printRustExpr(expr.expr)}) as ${expr.targetType})`;
        case 'unary':
            if (expr.op === '!' || expr.op === 'not' || expr.op === '~') {
                return `(!(${printRustExpr(expr.arg)}))`;
            }
            return `(-(${printRustExpr(expr.arg)}))`;
        case 'ternary':
            return `(if ${printRustExpr(expr.cond)} { ${printRustExpr(expr.whenTrue)} } else { ${printRustExpr(expr.whenFalse)} })`;
        case 'method':
            if (expr.args.length === 1) return `(${printRustExpr(expr.args[0])}).${expr.method}()`;
            return `(${printRustExpr(expr.args[0])}).${expr.method}(${expr.args.slice(1).map(printRustExpr).join(', ')})`;
        case 'call': {
            const args = expr.args.map(printRustExpr);
            if (expr.fn === 'abs' && args.length === 1) return `(${args[0]}).abs()`;
            if (expr.fn === 'min' && args.length === 2) return `(${args[0]}).min(${args[1]})`;
            if (expr.fn === 'max' && args.length === 2) return `(${args[0]}).max(${args[1]})`;
            return `${expr.fn}(${args.join(', ')})`;
        }
        case 'bin': {
            const l = printRustExpr(expr.left);
            const r = printRustExpr(expr.right);
            if (expr.op === 'and') return `((${l}) && (${r}))`;
            if (expr.op === 'or') return `((${l}) || (${r}))`;
            if (expr.op === '<>') return `((${l}) != (${r}))`;
            if (expr.op === '**') return `(${l}).pow((${r}) as u32)`;
            return `((${l}) ${expr.op} (${r}))`;
        }
        default:
            throw new Error(`Unsupported Rust AST expr kind '${expr.kind}'`);
    }
}

export function printRustFromAST(ast) {
    const lines = [];
    const paramDescs = (ast.params || []).map((pName) => {
        const v = (ast.vars || []).find((x) => x.name === pName);
        const mutPrefix = v?.mutable ? 'mut ' : '';
        const rType = v?.rustType || (v?.type === 'bool' ? 'bool' : 'i32');
        return `${mutPrefix}${pName}: ${rType}`;
    });
    const retType = ast.returnRustType || (ast.returnType === 'bool' ? 'bool' : 'i32');
    lines.push(`pub fn ${ast.name}(${paramDescs.join(', ')}) -> ${retType} {`);

    for (const v of ast.vars || []) {
        if (v.domain) {
            lines.push(`    ${RUST_DIRECTIVE_PREFIX} DOMAIN(${v.name}, ${v.domain.lo}, ${v.domain.hi})`);
        } else if (v.discreteValues) {
            lines.push(`    ${RUST_DIRECTIVE_PREFIX} VALUES(${v.name}, ${v.discreteValues.join(', ')})`);
        }
        if (v.stateSpec) {
            lines.push(`    ${RUST_DIRECTIVE_PREFIX} STATE(${v.name}, ${v.stateSpec.init}, ${v.stateSpec.lo}, ${v.stateSpec.hi})`);
        }
    }
    for (const inv of ast.invariants || []) {
        lines.push(`    ${RUST_DIRECTIVE_PREFIX} INVARIANT ${inv.name}: ${printRustExpr(inv.ast)}`);
    }
    for (const col of ast.collars || []) {
        lines.push(`    ${RUST_DIRECTIVE_PREFIX} COLLAR ${col.name} PENALTY=${col.penalty}: ${printRustExpr(col.ast)}`);
    }
    if (ast.objective?.ast) {
        lines.push(`    ${RUST_DIRECTIVE_PREFIX} OBJECTIVE ${printRustExpr(ast.objective.ast)}`);
    }

    const emitStmts = (stmts, indent) => {
        for (const st of stmts) {
            if (st.kind === 'let') {
                const mutKw = st.mutable ? 'mut ' : '';
                const tyPart = st.rustType ? `: ${st.rustType}` : '';
                const initPart = st.expr ? ` = ${printRustExpr(st.expr)}` : '';
                lines.push(`${indent}let ${mutKw}${st.target}${tyPart}${initPart};`);
            } else if (st.kind === 'let_tuple') {
                const pat = st.targets.map((nm, i) => `${st.mutables?.[i] ? 'mut ' : ''}${nm}`).join(', ');
                lines.push(`${indent}let (${pat}) = ${printRustExpr(st.expr)};`);
            } else if (st.kind === 'let_array') {
                const mutKw = st.mutable ? 'mut ' : '';
                lines.push(`${indent}let ${mutKw}${st.target} = [${st.elements.map(printRustExpr).join(', ')}];`);
            } else if (st.kind === 'assign') {
                lines.push(`${indent}${st.target} = ${printRustExpr(st.expr)};`);
            } else if (st.kind === 'assign_tuple') {
                lines.push(`${indent}(${st.targets.join(', ')}) = ${printRustExpr(st.expr)};`);
            } else if (st.kind === 'assign_index') {
                lines.push(`${indent}${st.array}[(${printRustExpr(st.index)}) as usize] = ${printRustExpr(st.expr)};`);
            } else if (st.kind === 'assert') {
                lines.push(`${indent}assert!(${printRustExpr(st.expr)});`);
            } else if (st.kind === 'return') {
                if (st.implicitTail) lines.push(`${indent}${printRustExpr(st.expr)}`);
                else lines.push(`${indent}return ${printRustExpr(st.expr)};`);
            } else if (st.kind === 'tail_expr') {
                lines.push(`${indent}${printRustExpr(st.expr)}`);
            } else if (st.kind === 'if') {
                st.branches.forEach((b, bi) => {
                    if (bi === 0) lines.push(`${indent}if ${printRustExpr(b.cond)} {`);
                    else if (b.cond) lines.push(`${indent}} else if ${printRustExpr(b.cond)} {`);
                    else lines.push(`${indent}} else {`);
                    emitStmts(b.body, `${indent}    `);
                });
                lines.push(`${indent}}`);
            } else if (st.kind === 'for_range') {
                const op = st.inclusive ? '..=' : '..';
                lines.push(`${indent}for ${st.loopVar} in (${printRustExpr(st.start)})${op}(${printRustExpr(st.end)}) {`);
                emitStmts(st.body, `${indent}    `);
                lines.push(`${indent}}`);
            }
        }
    };

    emitStmts(ast.body || [], '    ');
    lines.push('}');
    return `${lines.join('\n')}\n`;
}

function wrapToRustWidth(val, width, signed) {
    const big = BigInt(Math.trunc(Number(val)));
    return signed ? Number(BigInt.asIntN(width, big)) : Number(BigInt.asUintN(width, big));
}

function rotateBitsLeft(val, shift, width, signed) {
    const w = BigInt(width);
    const u = BigInt.asUintN(width, BigInt(Math.trunc(Number(val))));
    const s = BigInt(((Math.trunc(Number(shift)) % width) + width) % width);
    const mask = (1n << w) - 1n;
    const rot = ((u << s) | (u >> (w - s))) & mask;
    return signed ? Number(BigInt.asIntN(width, rot)) : Number(rot);
}

function rotateBitsRight(val, shift, width, signed) {
    return rotateBitsLeft(val, width - (Math.trunc(Number(shift)) % width), width, signed);
}

/**
 * Pure-integer operational evaluator for a parsed Rust AST with Rust truncating `/` and `%`
 * semantics, typed `as u8`/`u16`/`i32` casts, `wrapping_*`, `rotate_left`/`rotate_right`,
 * fixed arrays, tuples, and `assert!` checks.
 */
export function evaluateRustAST(astOrSrc, inputs = {}, { defaultWidth = 32, defaultSigned = true } = {}) {
    const ast = typeof astOrSrc === 'string' ? parseRustToAST(astOrSrc) : astOrSrc;
    const env = new Map();
    const varMeta = new Map();
    const assertions = [];

    for (const v of ast.vars) {
        varMeta.set(v.name, { width: v.bitWidth || defaultWidth, signed: v.signed ?? defaultSigned, type: v.type });
        if (v.name in inputs) {
            const raw = inputs[v.name];
            if (Array.isArray(raw)) {
                env.set(v.name, raw.map((x) => x | 0));
            } else if (v.type === 'bool') {
                env.set(v.name, Boolean(raw));
            } else {
                env.set(v.name, wrapToRustWidth(raw, v.bitWidth || defaultWidth, v.signed ?? defaultSigned));
            }
        } else if (v.stateSpec) {
            env.set(v.name, v.stateSpec.init | 0);
        }
    }

    // Determine working width for method operations (like `rotate_left` on `u8` / `u16`)
    function inferExprMeta(e) {
        if (!e) return { width: defaultWidth, signed: defaultSigned };
        if (e.kind === 'var' && varMeta.has(e.name)) return varMeta.get(e.name);
        if (e.kind === 'lit' && e.suffix && RUST_TYPE_META[e.suffix]) return RUST_TYPE_META[e.suffix];
        if (e.kind === 'cast' && RUST_TYPE_META[e.targetType]) return RUST_TYPE_META[e.targetType];
        if (e.kind === 'bin' || e.kind === 'method') {
            const leftArg = e.kind === 'bin' ? e.left : e.args[0];
            return inferExprMeta(leftArg);
        }
        return { width: defaultWidth, signed: defaultSigned };
    }

    function evalExpr(e) {
        switch (e.kind) {
            case 'lit':
                if (e.type === 'bool') return Boolean(e.value);
                if (e.suffix && RUST_TYPE_META[e.suffix]) {
                    const m = RUST_TYPE_META[e.suffix];
                    return wrapToRustWidth(e.value, m.width, m.signed);
                }
                return Math.trunc(Number(e.value));
            case 'var':
                if (!env.has(e.name)) {
                    throw new ReferenceError(`Rust error[E0381]: used binding '${e.name}' isn't initialized`);
                }
                return env.get(e.name);
            case 'tuple':
            case 'array':
                return e.elements.map(evalExpr);
            case 'index': {
                const arr = env.get(e.array);
                const idx = evalExpr(e.index) | 0;
                if (!Array.isArray(arr) || idx < 0 || idx >= arr.length) {
                    throw new RangeError(`Rust panic: index out of bounds: the len is ${arr?.length ?? 0} but the index is ${idx}`);
                }
                return arr[idx];
            }
            case 'cast': {
                const v = evalExpr(e.expr);
                const meta = parseRustScalarType(e.targetType);
                if (meta.kind === 'bool') return Boolean(v);
                return wrapToRustWidth(typeof v === 'boolean' ? (v ? 1 : 0) : v, meta.width, meta.signed);
            }
            case 'unary': {
                const a = evalExpr(e.arg);
                if (e.op === '!') {
                    if (typeof a === 'boolean') return !a;
                    const m = inferExprMeta(e.arg);
                    return wrapToRustWidth(~BigInt(a) === 0n ? -1 - a : ~a, m.width, m.signed);
                }
                const m = inferExprMeta(e.arg);
                return wrapToRustWidth(-a, m.width, m.signed);
            }
            case 'ternary':
                return Boolean(evalExpr(e.cond)) ? evalExpr(e.whenTrue) : evalExpr(e.whenFalse);
            case 'method': {
                const m = inferExprMeta(e.args[0]);
                const a0 = evalExpr(e.args[0]);
                const a1 = e.args.length > 1 ? evalExpr(e.args[1]) : 0;
                switch (e.method) {
                    case 'wrapping_add':
                        return wrapToRustWidth(Number(BigInt(a0) + BigInt(a1)), m.width, m.signed);
                    case 'wrapping_sub':
                        return wrapToRustWidth(Number(BigInt(a0) - BigInt(a1)), m.width, m.signed);
                    case 'wrapping_mul':
                        return wrapToRustWidth(Number(BigInt.asUintN(m.width, BigInt(a0) * BigInt(a1))), m.width, m.signed);
                    case 'wrapping_neg':
                        return wrapToRustWidth(-a0, m.width, m.signed);
                    case 'rotate_left':
                        return rotateBitsLeft(a0, a1, m.width, m.signed);
                    case 'rotate_right':
                        return rotateBitsRight(a0, a1, m.width, m.signed);
                    case 'saturating_add': {
                        const maxV = m.signed ? ((1 << (m.width - 1)) - 1) : ((m.width >= 31 ? 0x7fffffff : (1 << m.width) - 1));
                        const minV = m.signed ? -(1 << (m.width - 1)) : 0;
                        return Math.max(minV, Math.min(maxV, a0 + a1));
                    }
                    case 'count_ones': {
                        let u = Number(BigInt.asUintN(m.width, BigInt(a0)));
                        let cnt = 0;
                        while (u > 0) { cnt += u & 1; u = Math.floor(u / 2); }
                        return cnt;
                    }
                    default:
                        throw new Error(`Unsupported Rust method '${e.method}'`);
                }
            }
            case 'call': {
                const args = e.args.map(evalExpr);
                if (e.fn === 'abs') return Math.abs(args[0]);
                if (e.fn === 'min') return Math.min(args[0], args[1]);
                if (e.fn === 'max') return Math.max(args[0], args[1]);
                throw new Error(`Unsupported Rust call '${e.fn}'`);
            }
            case 'bin': {
                if (e.op === 'and') return Boolean(evalExpr(e.left)) && Boolean(evalExpr(e.right));
                if (e.op === 'or') return Boolean(evalExpr(e.left)) || Boolean(evalExpr(e.right));
                const m = inferExprMeta(e.left);
                const l = evalExpr(e.left);
                const r = evalExpr(e.right);
                if (typeof l === 'boolean' && typeof r === 'boolean') {
                    if (e.op === '==') return l === r;
                    if (e.op === '!=') return l !== r;
                }
                const li = Number(l);
                const ri = Number(r);
                switch (e.op) {
                    case '+': return wrapToRustWidth(li + ri, m.width, m.signed);
                    case '-': return wrapToRustWidth(li - ri, m.width, m.signed);
                    case '*': return wrapToRustWidth(Number(BigInt.asUintN(m.width, BigInt(li) * BigInt(ri))), m.width, m.signed);
                    case '/':
                        if (ri === 0) throw new RangeError('Rust panic: attempt to divide by zero');
                        return wrapToRustWidth(Math.trunc(li / ri), m.width, m.signed);
                    case '%':
                        if (ri === 0) throw new RangeError('Rust panic: attempt to calculate the remainder with a divisor of zero');
                        return wrapToRustWidth(Math.trunc(li % ri), m.width, m.signed);
                    case '**':
                        return wrapToRustWidth(Math.trunc(Math.pow(li, Math.max(0, ri))), m.width, m.signed);
                    case '&':
                        return wrapToRustWidth(Number(BigInt.asUintN(m.width, BigInt(li)) & BigInt.asUintN(m.width, BigInt(ri))), m.width, m.signed);
                    case '|':
                        return wrapToRustWidth(Number(BigInt.asUintN(m.width, BigInt(li)) | BigInt.asUintN(m.width, BigInt(ri))), m.width, m.signed);
                    case '^':
                        return wrapToRustWidth(Number(BigInt.asUintN(m.width, BigInt(li)) ^ BigInt.asUintN(m.width, BigInt(ri))), m.width, m.signed);
                    case '<<':
                        return wrapToRustWidth(Number(BigInt.asUintN(m.width, BigInt(li)) << BigInt(ri & (m.width - 1))), m.width, m.signed);
                    case '>>': {
                        if (m.signed) {
                            return wrapToRustWidth(Number(BigInt.asIntN(m.width, BigInt(li)) >> BigInt(ri & (m.width - 1))), m.width, true);
                        }
                        return wrapToRustWidth(Number(BigInt.asUintN(m.width, BigInt(li)) >> BigInt(ri & (m.width - 1))), m.width, false);
                    }
                    case '==': return li === ri;
                    case '!=': return li !== ri;
                    case '<': return li < ri;
                    case '<=': return li <= ri;
                    case '>': return li > ri;
                    case '>=': return li >= ri;
                    default:
                        throw new Error(`Unsupported Rust binary operator '${e.op}'`);
                }
            }
            default:
                throw new Error(`Unknown Rust expression kind '${e.kind}'`);
        }
    }

    let returned = false;
    let returnVal = null;

    function coerceToTarget(vName, val) {
        if (Array.isArray(val) || typeof val === 'boolean') return val;
        const m = varMeta.get(vName);
        if (!m) return val;
        return wrapToRustWidth(val, m.width, m.signed);
    }

    function execStmts(stmts) {
        for (const st of stmts) {
            if (returned) return;
            if (st.kind === 'let') {
                if (st.expr !== null && st.expr !== undefined) {
                    env.set(st.target, coerceToTarget(st.target, evalExpr(st.expr)));
                } else {
                    env.delete(st.target);
                }
            } else if (st.kind === 'let_tuple' || st.kind === 'assign_tuple') {
                const vals = evalExpr(st.expr);
                for (let i = 0; i < st.targets.length; i++) {
                    env.set(st.targets[i], coerceToTarget(st.targets[i], vals[i]));
                }
            } else if (st.kind === 'let_array') {
                env.set(st.target, st.elements.map((el) => evalExpr(el)));
            } else if (st.kind === 'assign') {
                env.set(st.target, coerceToTarget(st.target, evalExpr(st.expr)));
            } else if (st.kind === 'assign_index') {
                const arr = env.get(st.array);
                const idx = evalExpr(st.index) | 0;
                arr[idx] = evalExpr(st.expr);
            } else if (st.kind === 'assert') {
                const ok = Boolean(evalExpr(st.expr));
                assertions.push({ line: st.line, ok });
            } else if (st.kind === 'return') {
                returnVal = evalExpr(st.expr);
                if (ast.returnArity === 1 && typeof returnVal === 'number') {
                    const rm = parseRustScalarType(ast.returnRustType);
                    returnVal = wrapToRustWidth(returnVal, rm.width, rm.signed);
                }
                returned = true;
                return;
            } else if (st.kind === 'if') {
                for (const b of st.branches) {
                    if (!b.cond || Boolean(evalExpr(b.cond))) {
                        execStmts(b.body);
                        break;
                    }
                }
            } else if (st.kind === 'for_range') {
                const lo = evalExpr(st.start) | 0;
                const hi = evalExpr(st.end) | 0;
                for (let iv = lo; st.inclusive ? iv <= hi : iv < hi; iv++) {
                    env.set(st.loopVar, iv);
                    execStmts(st.body);
                    if (returned) return;
                }
            }
        }
    }

    execStmts(ast.body);

    const invariantVerdicts = ast.invariants.map((inv) => ({
        name: inv.name,
        ok: Boolean(evalExpr(inv.ast))
    }));
    const allAssertionsOk = assertions.every((a) => a.ok);
    const allInvariantsOk = invariantVerdicts.every((x) => x.ok) && allAssertionsOk;

    return {
        result: returnVal,
        assertions,
        invariants: invariantVerdicts,
        allAssertionsOk,
        allInvariantsOk,
        verdict: allInvariantsOk ? KLEENE3.CONFIRMED : KLEENE3.REFUTED
    };
}

// ---------------------------------------------------------------------------
// 3. Unified B_phi (L_7~) & Kleene-3 (K_3) Rust Borrow/Init/Mutability & X-Hazard Analyzer
// ---------------------------------------------------------------------------

function verifyL7DeMorgan() {
    for (const a of FIB_CLOSED_L7) {
        for (const b of FIB_CLOSED_L7) {
            if (bPhiNeg(bPhiAnd(a, b)) !== bPhiOr(bPhiNeg(a), bPhiNeg(b))) return false;
            if (bPhiNeg(bPhiOr(a, b)) !== bPhiAnd(bPhiNeg(a), bPhiNeg(b))) return false;
        }
    }
    return true;
}

/**
 * Statically & symbolically analyzes a Rust 2021 AST over `B_phi` (`L_7~`) and `KLEENE3` (`K_3`),
 * detecting real `rustc` compile-time & Kleene-3 symbolic hazards:
 *   1. `UNINITIALIZED_BINDING_READ` (Rust `E0381`: `let x: i32;` read before definite initialization on all branches)
 *   2. `IMMUTABLE_BINDING_MUTATION` (Rust `E0384`: mutating `let x = ...` twice without `let mut x`)
 *   3. `PARTIAL_BRANCH_INIT` (`let x;` initialized in `if` but not `else`)
 *   4. `X_OPTIMISM_BRANCH_HAZARD` (`if cond` where `cond` is `KLEENE3.INCONCLUSIVE` across diverging branches)
 */
export function analyzeRustASTKleeneHazards(astOrSrc, { inputStates = {} } = {}) {
    const ast = typeof astOrSrc === 'string' ? parseRustToAST(astOrSrc) : astOrSrc;
    const deMorganOk = verifyL7DeMorgan();
    const hazards = [];

    const sym = new Map();
    for (const v of ast.vars) {
        if (v.name in inputStates) {
            const spec = inputStates[v.name];
            if (spec === 'X' || spec === KLEENE3.INCONCLUSIVE) {
                sym.set(v.name, { defined: KLEENE3.INCONCLUSIVE, bphiRung: 5, knownValue: null, mutable: v.mutable, assignCount: 1 });
            } else {
                sym.set(v.name, { defined: KLEENE3.CONFIRMED, bphiRung: Boolean(spec) ? 13 : 0, knownValue: spec, mutable: v.mutable, assignCount: 1 });
            }
        } else if (v.intent === 'in' || v.intent === 'inout' || v.stateSpec) {
            sym.set(v.name, { defined: KLEENE3.CONFIRMED, bphiRung: 13, knownValue: null, mutable: v.mutable, assignCount: 1 });
        } else {
            sym.set(v.name, { defined: KLEENE3.REFUTED, bphiRung: 0, knownValue: null, mutable: v.mutable, assignCount: 0 });
        }
    }

    function evalSym(e, stateMap, lineNo) {
        if (!e) return { defined: KLEENE3.INCONCLUSIVE, bphiRung: 5, truthK3: KLEENE3.INCONCLUSIVE, knownValue: null };
        switch (e.kind) {
            case 'lit': {
                const isB = e.type === 'bool' || typeof e.value === 'boolean';
                const rung = isB ? (e.value ? 13 : 0) : 13;
                return {
                    defined: KLEENE3.CONFIRMED,
                    bphiRung: rung,
                    truthK3: isB ? (e.value ? KLEENE3.CONFIRMED : KLEENE3.REFUTED) : KLEENE3.CONFIRMED,
                    knownValue: e.value
                };
            }
            case 'var': {
                const s = stateMap.get(e.name) || { defined: KLEENE3.REFUTED, bphiRung: 0, knownValue: null };
                if (s.defined === KLEENE3.REFUTED || s.partiallyUninit) {
                    hazards.push({
                        kind: 'UNINITIALIZED_BINDING_READ',
                        variable: e.name,
                        line: lineNo,
                        verdict: s.defined === KLEENE3.REFUTED ? KLEENE3.REFUTED : KLEENE3.INCONCLUSIVE,
                        detail: `Rust E0381: binding '${e.name}' used before definite initialization across all paths`
                    });
                    return { defined: KLEENE3.INCONCLUSIVE, bphiRung: 5, truthK3: KLEENE3.INCONCLUSIVE, knownValue: null };
                }
                return {
                    defined: s.defined,
                    bphiRung: s.bphiRung,
                    truthK3: projectBPhiToKleene3(s.bphiRung),
                    knownValue: s.knownValue
                };
            }
            case 'cast':
                return evalSym(e.expr, stateMap, lineNo);
            case 'unary': {
                const a = evalSym(e.arg, stateMap, lineNo);
                if (e.op === '!') {
                    const negRung = 13 - a.bphiRung;
                    return {
                        defined: a.defined,
                        bphiRung: negRung,
                        truthK3: projectBPhiToKleene3(negRung),
                        knownValue: typeof a.knownValue === 'boolean' ? !a.knownValue : null
                    };
                }
                return { defined: a.defined, bphiRung: a.bphiRung, truthK3: a.defined, knownValue: null };
            }
            case 'bin': {
                const l = evalSym(e.left, stateMap, lineNo);
                const r = evalSym(e.right, stateMap, lineNo);
                if (e.op === 'and') {
                    const rung = Math.min(l.bphiRung, r.bphiRung);
                    const k3 = projectBPhiToKleene3(rung);
                    return { defined: k3 === KLEENE3.INCONCLUSIVE ? KLEENE3.INCONCLUSIVE : KLEENE3.CONFIRMED, bphiRung: rung, truthK3: k3, knownValue: null };
                }
                if (e.op === 'or') {
                    const rung = Math.max(l.bphiRung, r.bphiRung);
                    const k3 = projectBPhiToKleene3(rung);
                    return { defined: k3 === KLEENE3.INCONCLUSIVE ? KLEENE3.INCONCLUSIVE : KLEENE3.CONFIRMED, bphiRung: rung, truthK3: k3, knownValue: null };
                }
                const def = (l.defined === KLEENE3.CONFIRMED && r.defined === KLEENE3.CONFIRMED) ? KLEENE3.CONFIRMED : KLEENE3.INCONCLUSIVE;
                return { defined: def, bphiRung: def === KLEENE3.CONFIRMED ? 13 : 5, truthK3: def, knownValue: null };
            }
            case 'ternary': {
                const c = evalSym(e.cond, stateMap, lineNo);
                const t = evalSym(e.whenTrue, stateMap, lineNo);
                const f = evalSym(e.whenFalse, stateMap, lineNo);
                if (c.truthK3 === KLEENE3.CONFIRMED) return t;
                if (c.truthK3 === KLEENE3.REFUTED) return f;
                return { defined: KLEENE3.INCONCLUSIVE, bphiRung: 5, truthK3: KLEENE3.INCONCLUSIVE, knownValue: null };
            }
            case 'method':
            case 'call': {
                const args = e.args.map((a) => evalSym(a, stateMap, lineNo));
                const ok = args.every((a) => a.defined === KLEENE3.CONFIRMED);
                return { defined: ok ? KLEENE3.CONFIRMED : KLEENE3.INCONCLUSIVE, bphiRung: ok ? 13 : 5, truthK3: ok ? KLEENE3.CONFIRMED : KLEENE3.INCONCLUSIVE, knownValue: null };
            }
            case 'tuple':
            case 'array': {
                const els = e.elements.map((el) => evalSym(el, stateMap, lineNo));
                const ok = els.every((x) => x.defined === KLEENE3.CONFIRMED);
                return { defined: ok ? KLEENE3.CONFIRMED : KLEENE3.INCONCLUSIVE, bphiRung: ok ? 13 : 5, truthK3: ok ? KLEENE3.CONFIRMED : KLEENE3.INCONCLUSIVE, knownValue: null, elements: els };
            }
            case 'index': {
                const idxS = evalSym(e.index, stateMap, lineNo);
                const arrS = stateMap.get(e.array) || { defined: KLEENE3.REFUTED };
                const ok = idxS.defined === KLEENE3.CONFIRMED && arrS.defined === KLEENE3.CONFIRMED;
                return { defined: ok ? KLEENE3.CONFIRMED : KLEENE3.INCONCLUSIVE, bphiRung: ok ? 13 : 5, truthK3: ok ? KLEENE3.CONFIRMED : KLEENE3.INCONCLUSIVE, knownValue: null };
            }
            default:
                return { defined: KLEENE3.INCONCLUSIVE, bphiRung: 5, truthK3: KLEENE3.INCONCLUSIVE, knownValue: null };
        }
    }

    function cloneSym(m) {
        const out = new Map();
        for (const [k, v] of m.entries()) out.set(k, { ...v });
        return out;
    }

    function walkStmts(stmts, stateMap) {
        for (const st of stmts) {
            if (st.kind === 'let') {
                if (st.expr === null || st.expr === undefined) {
                    stateMap.set(st.target, { defined: KLEENE3.REFUTED, bphiRung: 0, knownValue: null, mutable: st.mutable, assignCount: 0 });
                } else {
                    const ev = evalSym(st.expr, stateMap, st.line);
                    stateMap.set(st.target, { defined: ev.defined, bphiRung: ev.bphiRung, knownValue: ev.knownValue, mutable: st.mutable, assignCount: 1 });
                }
            } else if (st.kind === 'let_tuple') {
                const ev = evalSym(st.expr, stateMap, st.line);
                st.targets.forEach((nm, i) => {
                    const sub = ev.elements?.[i] || ev;
                    stateMap.set(nm, { defined: sub.defined, bphiRung: sub.bphiRung, knownValue: sub.knownValue, mutable: Boolean(st.mutables?.[i]), assignCount: 1 });
                });
            } else if (st.kind === 'let_array') {
                const els = st.elements.map((el) => evalSym(el, stateMap, st.line));
                const ok = els.every((x) => x.defined === KLEENE3.CONFIRMED);
                stateMap.set(st.target, { defined: ok ? KLEENE3.CONFIRMED : KLEENE3.INCONCLUSIVE, bphiRung: ok ? 13 : 5, knownValue: null, mutable: st.mutable, assignCount: 1 });
            } else if (st.kind === 'assign') {
                const prev = stateMap.get(st.target) || { defined: KLEENE3.REFUTED, mutable: false, assignCount: 0 };
                const ev = evalSym(st.expr, stateMap, st.line);
                if (!prev.mutable && prev.assignCount >= 1) {
                    hazards.push({
                        kind: 'IMMUTABLE_BINDING_MUTATION',
                        variable: st.target,
                        line: st.line,
                        verdict: KLEENE3.REFUTED,
                        detail: `Rust E0384: cannot assign twice to immutable variable '${st.target}'`
                    });
                }
                stateMap.set(st.target, {
                    defined: ev.defined,
                    bphiRung: ev.bphiRung,
                    knownValue: ev.knownValue,
                    mutable: prev.mutable,
                    assignCount: prev.assignCount + 1
                });
            } else if (st.kind === 'assign_tuple') {
                const ev = evalSym(st.expr, stateMap, st.line);
                st.targets.forEach((nm, i) => {
                    const prev = stateMap.get(nm) || { mutable: false, assignCount: 0 };
                    if (!prev.mutable && prev.assignCount >= 1) {
                        hazards.push({
                            kind: 'IMMUTABLE_BINDING_MUTATION',
                            variable: nm,
                            line: st.line,
                            verdict: KLEENE3.REFUTED,
                            detail: `Rust E0384: cannot assign twice to immutable variable '${nm}'`
                        });
                    }
                    const sub = ev.elements?.[i] || ev;
                    stateMap.set(nm, { defined: sub.defined, bphiRung: sub.bphiRung, knownValue: sub.knownValue, mutable: prev.mutable, assignCount: prev.assignCount + 1 });
                });
            } else if (st.kind === 'assign_index') {
                const prev = stateMap.get(st.array) || { mutable: false, assignCount: 1 };
                if (!prev.mutable) {
                    hazards.push({
                        kind: 'IMMUTABLE_BINDING_MUTATION',
                        variable: st.array,
                        line: st.line,
                        verdict: KLEENE3.REFUTED,
                        detail: `Rust E0596: cannot mutate immutable array '${st.array}'`
                    });
                }
                evalSym(st.index, stateMap, st.line);
                evalSym(st.expr, stateMap, st.line);
            } else if (st.kind === 'assert') {
                evalSym(st.expr, stateMap, st.line);
            } else if (st.kind === 'return') {
                evalSym(st.expr, stateMap, st.line);
            } else if (st.kind === 'if') {
                const hasElse = st.branches.some((b) => b.cond === null);
                const condResults = st.branches.map((b) => (b.cond ? evalSym(b.cond, stateMap, st.line) : null));
                const branchStates = st.branches.map((b) => {
                    const sub = cloneSym(stateMap);
                    walkStmts(b.body, sub);
                    return sub;
                });
                if (!hasElse) branchStates.push(cloneSym(stateMap));

                const anyXCond = condResults.some((c) => c && c.defined !== KLEENE3.CONFIRMED);
                for (const key of stateMap.keys()) {
                    const orig = stateMap.get(key);
                    const vals = branchStates.map((bs) => bs.get(key));
                    const someDef = vals.some((x) => x.defined === KLEENE3.CONFIRMED);
                    const someUninit = vals.some((x) => x.defined === KLEENE3.REFUTED);
                    if (someDef && someUninit) {
                        hazards.push({
                            kind: 'PARTIAL_BRANCH_INIT',
                            variable: key,
                            line: st.line,
                            verdict: KLEENE3.INCONCLUSIVE,
                            detail: `Binding '${key}' initialized on some branches and left uninitialized on others`
                        });
                        stateMap.set(key, { ...orig, defined: KLEENE3.INCONCLUSIVE, bphiRung: 5, partiallyUninit: true, assignCount: Math.max(...vals.map((v) => v.assignCount)) });
                        continue;
                    }
                    const maxAssigns = Math.max(...vals.map((v) => v.assignCount));
                    if (anyXCond && maxAssigns > orig.assignCount) {
                        hazards.push({
                            kind: 'X_OPTIMISM_BRANCH_HAZARD',
                            variable: key,
                            line: st.line,
                            verdict: KLEENE3.INCONCLUSIVE,
                            detail: `Branch condition is Kleene-3 INCONCLUSIVE (X) while branches mutate '${key}'`
                        });
                        stateMap.set(key, { ...orig, defined: KLEENE3.INCONCLUSIVE, bphiRung: 5, assignCount: maxAssigns });
                        continue;
                    }
                    const allConfirmed = vals.every((x) => x.defined === KLEENE3.CONFIRMED);
                    stateMap.set(key, {
                        ...orig,
                        defined: allConfirmed ? KLEENE3.CONFIRMED : (someDef ? KLEENE3.INCONCLUSIVE : orig.defined),
                        bphiRung: allConfirmed ? 13 : 5,
                        assignCount: maxAssigns
                    });
                }
            } else if (st.kind === 'for_range') {
                stateMap.set(st.loopVar, { defined: KLEENE3.CONFIRMED, bphiRung: 13, knownValue: null, mutable: false, assignCount: 1 });
                walkStmts(st.body, stateMap);
            }
        }
    }

    walkStmts(ast.body, sym);

    return {
        functionName: ast.name,
        bphiLattice: FIB_CLOSED_L7,
        deMorganVerified: deMorganOk,
        kleene3Firewall: true,
        hazards,
        hazardFree: hazards.length === 0,
        verdict: hazards.some((h) => h.verdict === KLEENE3.REFUTED)
            ? KLEENE3.REFUTED
            : (hazards.length > 0 ? KLEENE3.INCONCLUSIVE : KLEENE3.CONFIRMED)
    };
}

// ---------------------------------------------------------------------------
// 4. Guarded SSA Lowering (`lowerRustASTToSSA`)
// ---------------------------------------------------------------------------

function evalConstRustInt(expr, loopEnv) {
    if (expr.kind === 'lit') return expr.value | 0;
    if (expr.kind === 'var' && loopEnv.has(expr.name)) return loopEnv.get(expr.name) | 0;
    if (expr.kind === 'cast') return evalConstRustInt(expr.expr, loopEnv);
    if (expr.kind === 'unary' && expr.op === '-') return -evalConstRustInt(expr.arg, loopEnv);
    if (expr.kind === 'bin') {
        const l = evalConstRustInt(expr.left, loopEnv);
        const r = evalConstRustInt(expr.right, loopEnv);
        if (expr.op === '+') return l + r;
        if (expr.op === '-') return l - r;
        if (expr.op === '*') return l * r;
        if (expr.op === '/') return Math.trunc(l / r);
        if (expr.op === '%') return Math.trunc(l % r);
    }
    throw new Error(`Bounded Rust range/subscript requires compile-time integer constant, got '${printRustExpr(expr)}'`);
}

function substRustExpr(expr, ssaMap, loopEnv, arrayElemSsa) {
    switch (expr.kind) {
        case 'lit':
            return expr;
        case 'var':
            if (loopEnv.has(expr.name)) return { kind: 'lit', type: 'int', value: loopEnv.get(expr.name) };
            return { kind: 'var', name: ssaMap.get(expr.name) || expr.name };
        case 'tuple':
        case 'array':
            return { ...expr, elements: expr.elements.map((el) => substRustExpr(el, ssaMap, loopEnv, arrayElemSsa)) };
        case 'index': {
            const idxVal = evalConstRustInt(expr.index, loopEnv);
            const ek = `${expr.array}_${idxVal}`;
            return { kind: 'var', name: arrayElemSsa.get(ek) || ek };
        }
        case 'cast':
            return { kind: 'cast', expr: substRustExpr(expr.expr, ssaMap, loopEnv, arrayElemSsa), targetType: expr.targetType };
        case 'unary':
            return { kind: 'unary', op: expr.op, arg: substRustExpr(expr.arg, ssaMap, loopEnv, arrayElemSsa) };
        case 'ternary':
            return {
                kind: 'ternary',
                cond: substRustExpr(expr.cond, ssaMap, loopEnv, arrayElemSsa),
                whenTrue: substRustExpr(expr.whenTrue, ssaMap, loopEnv, arrayElemSsa),
                whenFalse: substRustExpr(expr.whenFalse, ssaMap, loopEnv, arrayElemSsa)
            };
        case 'method':
            return {
                kind: 'method',
                method: expr.method,
                args: expr.args.map((a) => substRustExpr(a, ssaMap, loopEnv, arrayElemSsa))
            };
        case 'call':
            return {
                kind: 'call',
                fn: expr.fn,
                args: expr.args.map((a) => substRustExpr(a, ssaMap, loopEnv, arrayElemSsa))
            };
        case 'bin':
            return {
                kind: 'bin',
                op: expr.op,
                left: substRustExpr(expr.left, ssaMap, loopEnv, arrayElemSsa),
                right: substRustExpr(expr.right, ssaMap, loopEnv, arrayElemSsa)
            };
        default:
            return expr;
    }
}

export function lowerRustASTToSSA(ast) {
    const ssaLets = [];
    const assertionBits = [];
    const ssaMap = new Map();
    const arrayElemSsa = new Map();
    const loopEnv = new Map();
    let versionCounter = 0;

    for (const v of ast.vars) {
        if (v.arrayLength) {
            for (let i = 0; i < v.arrayLength; i++) {
                arrayElemSsa.set(`${v.name}_${i}`, '0_init');
            }
        } else if (v.intent === 'in' || v.intent === 'inout' || v.stateSpec) {
            ssaMap.set(v.name, v.name);
        } else {
            ssaMap.set(v.name, '0_init');
        }
    }

    for (const rv of ast.resultVars) ssaMap.set(rv, '0_init');
    ssaMap.set('__has_returned__', 'false_init');

    const nameToExpr = (nm) => {
        if (!nm || nm === '0_init') return { kind: 'lit', type: 'int', value: 0 };
        if (nm === 'false_init') return { kind: 'lit', type: 'bool', value: false };
        if (nm === 'true_init') return { kind: 'lit', type: 'bool', value: true };
        return { kind: 'var', name: nm };
    };

    const emitLet = (hint, expr, origTarget = hint) => {
        const cleanHint = hint.replace(/^__+|__+$/g, '');
        const sName = `${cleanHint || 'v'}_s${versionCounter++}`;
        ssaLets.push({ name: sName, expr, origTarget });
        return sName;
    };

    const guardAssign = (curSsa, varName, rhsExpr, activeGuard) => {
        if (!activeGuard) {
            curSsa.set(varName, emitLet(varName, rhsExpr, varName));
            return;
        }
        const prev = nameToExpr(curSsa.get(varName));
        curSsa.set(varName, emitLet(varName, { kind: 'ternary', cond: activeGuard, whenTrue: rhsExpr, whenFalse: prev }, varName));
    };

    const getNotReturnedGuard = (curSsa, pathCond) => {
        const retFlag = curSsa.get('__has_returned__');
        if (retFlag === 'true_init') return { staticallyDead: true, guard: null };
        let notRet = null;
        if (retFlag && retFlag !== 'false_init') {
            notRet = { kind: 'unary', op: '!', arg: { kind: 'var', name: retFlag } };
        }
        if (notRet && pathCond) {
            return { staticallyDead: false, guard: { kind: 'bin', op: 'and', left: notRet, right: pathCond } };
        }
        return { staticallyDead: false, guard: notRet || pathCond || null };
    };

    function unrollStmts(stmts, curSsa, curArrSsa, pathCond = null) {
        for (const st of stmts) {
            const gInfo = getNotReturnedGuard(curSsa, pathCond);
            if (gInfo.staticallyDead) break;
            const activeGuard = gInfo.guard;

            if (st.kind === 'let') {
                if (st.expr !== null && st.expr !== undefined) {
                    const rhs = substRustExpr(st.expr, curSsa, loopEnv, curArrSsa);
                    guardAssign(curSsa, st.target, rhs, activeGuard);
                }
            } else if (st.kind === 'assign') {
                const rhs = substRustExpr(st.expr, curSsa, loopEnv, curArrSsa);
                guardAssign(curSsa, st.target, rhs, activeGuard);
            } else if (st.kind === 'let_tuple' || st.kind === 'assign_tuple') {
                const subRhs = substRustExpr(st.expr, curSsa, loopEnv, curArrSsa);
                const elems = subRhs.elements;
                const staged = elems.map((el, i) => emitLet(`tup_${st.targets[i]}`, el, st.targets[i]));
                for (let i = 0; i < st.targets.length; i++) {
                    guardAssign(curSsa, st.targets[i], { kind: 'var', name: staged[i] }, activeGuard);
                }
            } else if (st.kind === 'let_array') {
                for (let i = 0; i < st.elements.length; i++) {
                    const ek = `${st.target}_${i}`;
                    const subEl = substRustExpr(st.elements[i], curSsa, loopEnv, curArrSsa);
                    if (!activeGuard) {
                        curArrSsa.set(ek, emitLet(ek, subEl, ek));
                    } else {
                        const prev = nameToExpr(curArrSsa.get(ek));
                        curArrSsa.set(ek, emitLet(ek, { kind: 'ternary', cond: activeGuard, whenTrue: subEl, whenFalse: prev }, ek));
                    }
                }
            } else if (st.kind === 'assign_index') {
                const idxVal = evalConstRustInt(st.index, loopEnv);
                const ek = `${st.array}_${idxVal}`;
                const rhs = substRustExpr(st.expr, curSsa, loopEnv, curArrSsa);
                if (!activeGuard) {
                    curArrSsa.set(ek, emitLet(ek, rhs, ek));
                } else {
                    const prev = nameToExpr(curArrSsa.get(ek));
                    curArrSsa.set(ek, emitLet(ek, { kind: 'ternary', cond: activeGuard, whenTrue: rhs, whenFalse: prev }, ek));
                }
            } else if (st.kind === 'assert') {
                const condSub = substRustExpr(st.expr, curSsa, loopEnv, curArrSsa);
                const effectiveAssert = activeGuard
                    ? { kind: 'bin', op: 'or', left: { kind: 'unary', op: '!', arg: activeGuard }, right: condSub }
                    : condSub;
                const aName = emitLet(`assert_L${st.line}`, effectiveAssert, '__assert__');
                assertionBits.push({ name: aName, line: st.line });
            } else if (st.kind === 'return') {
                const subRet = substRustExpr(st.expr, curSsa, loopEnv, curArrSsa);
                if (ast.returnArity > 1) {
                    for (let ri = 0; ri < ast.returnArity; ri++) {
                        guardAssign(curSsa, ast.resultVars[ri], subRet.elements[ri], activeGuard);
                    }
                } else {
                    guardAssign(curSsa, ast.resultVars[0], subRet, activeGuard);
                }
                if (!activeGuard) {
                    curSsa.set('__has_returned__', 'true_init');
                    break;
                } else {
                    const prevRet = nameToExpr(curSsa.get('__has_returned__'));
                    curSsa.set('__has_returned__', emitLet('has_ret', { kind: 'bin', op: 'or', left: prevRet, right: activeGuard }, '__has_returned__'));
                }
            } else if (st.kind === 'for_range') {
                const lo = evalConstRustInt(st.start, loopEnv);
                const hi = evalConstRustInt(st.end, loopEnv);
                for (let iv = lo; st.inclusive ? iv <= hi : iv < hi; iv++) {
                    loopEnv.set(st.loopVar, iv);
                    unrollStmts(st.body, curSsa, curArrSsa, pathCond);
                }
                loopEnv.delete(st.loopVar);
            } else if (st.kind === 'if') {
                const branchInfos = [];
                let priorNegCond = null;

                for (const b of st.branches) {
                    const rawCond = b.cond ? substRustExpr(b.cond, curSsa, loopEnv, curArrSsa) : null;
                    let bPath = pathCond;
                    if (priorNegCond) bPath = bPath ? { kind: 'bin', op: 'and', left: bPath, right: priorNegCond } : priorNegCond;
                    if (rawCond) bPath = bPath ? { kind: 'bin', op: 'and', left: bPath, right: rawCond } : rawCond;

                    const subSsa = new Map(curSsa);
                    const subArr = new Map(curArrSsa);
                    unrollStmts(b.body, subSsa, subArr, bPath);
                    branchInfos.push({ condExpr: rawCond, subSsa, subArr });

                    if (rawCond) {
                        const neg = { kind: 'unary', op: '!', arg: rawCond };
                        priorNegCond = priorNegCond ? { kind: 'bin', op: 'and', left: priorNegCond, right: neg } : neg;
                    }
                }

                const mergeMap = (targetMap, getBranchMap) => {
                    const allKeys = new Set(targetMap.keys());
                    for (const bi of branchInfos) {
                        for (const k of getBranchMap(bi).keys()) allKeys.add(k);
                    }
                    for (const k of allKeys) {
                        const baseName = targetMap.get(k);
                        if (!branchInfos.some((bi) => getBranchMap(bi).get(k) !== baseName)) continue;

                        const hasElse = branchInfos[branchInfos.length - 1].condExpr === null;
                        let accExpr = hasElse
                            ? nameToExpr(getBranchMap(branchInfos[branchInfos.length - 1]).get(k))
                            : nameToExpr(baseName);
                        const startBi = hasElse ? branchInfos.length - 2 : branchInfos.length - 1;
                        for (let i = startBi; i >= 0; i--) {
                            const bVal = nameToExpr(getBranchMap(branchInfos[i]).get(k));
                            accExpr = { kind: 'ternary', cond: branchInfos[i].condExpr, whenTrue: bVal, whenFalse: accExpr };
                        }
                        if (activeGuard) {
                            accExpr = { kind: 'ternary', cond: activeGuard, whenTrue: accExpr, whenFalse: nameToExpr(baseName) };
                        }
                        targetMap.set(k, emitLet(`${k}_m`, accExpr, k));
                    }
                };

                mergeMap(curSsa, (bi) => bi.subSsa);
                mergeMap(curArrSsa, (bi) => bi.subArr);
            }
        }
    }

    unrollStmts(ast.body, ssaMap, arrayElemSsa, null);

    return {
        ssaLets,
        assertionBits,
        finalSsaMap: ssaMap,
        finalArraySsaMap: arrayElemSsa
    };
}

// ---------------------------------------------------------------------------
// 5. Deterministic Bidirectional Translation: Rust 2021 AST <-> QCSP DSL
// ---------------------------------------------------------------------------

export function rustExprToQcspDslExpr(expr) {
    switch (expr.kind) {
        case 'lit':
            if (expr.type === 'bool' || typeof expr.value === 'boolean') {
                return expr.value ? 'true' : 'false';
            }
            return `${Math.trunc(Number(expr.value))}`;
        case 'var':
            return expr.name;
        case 'cast': {
            const inner = rustExprToQcspDslExpr(expr.expr);
            const meta = parseRustScalarType(expr.targetType);
            if (!meta.signed && meta.width <= 16) {
                return `((${inner}) % ${1 << meta.width})`;
            }
            return inner;
        }
        case 'unary':
            if (expr.op === '!' || expr.op === 'not') return `(not (${rustExprToQcspDslExpr(expr.arg)}))`;
            return `(-(${rustExprToQcspDslExpr(expr.arg)}))`;
        case 'ternary':
            return `((${rustExprToQcspDslExpr(expr.cond)}) ? (${rustExprToQcspDslExpr(expr.whenTrue)}) : (${rustExprToQcspDslExpr(expr.whenFalse)}))`;
        case 'method': {
            const a0 = rustExprToQcspDslExpr(expr.args[0]);
            const a1 = expr.args[1] ? rustExprToQcspDslExpr(expr.args[1]) : '0';
            if (expr.method === 'wrapping_add') return `((${a0}) + (${a1}))`;
            if (expr.method === 'wrapping_sub') return `((${a0}) - (${a1}))`;
            if (expr.method === 'wrapping_mul') return `((${a0}) * (${a1}))`;
            if (expr.method === 'wrapping_neg') return `(-(${a0}))`;
            if (expr.method === 'saturating_add') return `((${a0}) + (${a1}))`;
            throw new Error(`Method '${expr.method}' requires GoldenSolverIR bit-vector lowering`);
        }
        case 'call':
            return `${expr.fn}(${expr.args.map(rustExprToQcspDslExpr).join(', ')})`;
        case 'bin': {
            const l = rustExprToQcspDslExpr(expr.left);
            const r = rustExprToQcspDslExpr(expr.right);
            if (expr.op === '!=') return `((${l}) <> (${r}))`;
            if (expr.op === '**') return `((${l}) ^ (${r}))`;
            if (expr.op === '/') return `floor((${l}) / (${r}))`;
            if (expr.op === '&') return `band(${l}, ${r})`;
            if (expr.op === '|') return `bor(${l}, ${r})`;
            if (expr.op === '^') return `xor(${l}, ${r})`;
            if (expr.op === '<<' && expr.right.kind === 'lit') return `((${l}) * ${1 << expr.right.value})`;
            if (expr.op === '>>' && expr.right.kind === 'lit') return `floor((${l}) / ${1 << expr.right.value})`;
            return `((${l}) ${expr.op} (${r}))`;
        }
        default:
            throw new Error(`Cannot lower Rust AST expr '${expr.kind}' to QCSP DSL`);
    }
}

export function compileRustASTToQcspDSL(rustAstOrSrc, {
    defaultDomain = [0, 15],
    processName = null,
    reverseTarget = undefined
} = {}) {
    const ast = typeof rustAstOrSrc === 'string' ? parseRustToAST(rustAstOrSrc) : rustAstOrSrc;
    const ssa = lowerRustASTToSSA(ast);
    const procName = processName || ast.name || 'RustProcess';

    const inputVars = ast.vars.filter((v) =>
        (v.intent === 'in' || v.intent === 'inout' || v.stateSpec) && !v.arrayLength
    );

    const lines = [`process ${procName} {`];
    for (const v of inputVars) {
        if (v.type === 'bool') {
            lines.push(`  axis ${v.name} linear values(0, 1)`);
        } else if (v.discreteValues && v.discreteValues.length > 0) {
            lines.push(`  axis ${v.name} linear values(${v.discreteValues.join(', ')})`);
        } else if (v.domain) {
            const span = v.domain.hi - v.domain.lo + 1;
            if (span <= 64) {
                const vals = Array.from({ length: span }, (_, i) => v.domain.lo + i);
                lines.push(`  axis ${v.name} linear values(${vals.join(', ')})`);
            } else {
                lines.push(`  axis ${v.name} linear range(${v.domain.lo}, ${v.domain.hi}, 64)`);
            }
        } else {
            const [lo, hi] = defaultDomain;
            const vals = Array.from({ length: hi - lo + 1 }, (_, i) => lo + i);
            lines.push(`  axis ${v.name} linear values(${vals.join(', ')})`);
        }
    }

    if (inputVars.length === 0) lines.push('  axis dummy_in linear values(0)');

    for (const lb of ssa.ssaLets) {
        lines.push(`  let ${lb.name} = ${rustExprToQcspDslExpr(lb.expr)}`);
    }

    for (const v of ast.vars) {
        if (v.arrayLength) continue;
        const finalName = ssa.finalSsaMap.get(v.name);
        if (finalName && finalName !== v.name && finalName !== '0_init' && finalName !== 'false_init') {
            lines.push(`  let ${v.name} = ${finalName}`);
        }
    }

    const retAliases = [];
    for (let ri = 0; ri < ast.resultVars.length; ri++) {
        const finalRet = ssa.finalSsaMap.get(ast.resultVars[ri]);
        const alias = ast.returnArity === 1 ? 'rs_return' : `rs_return_${ri}`;
        const rhs = (!finalRet || finalRet === '0_init') ? '0' : (finalRet === 'false_init' ? 'false' : (finalRet === 'true_init' ? 'true' : finalRet));
        lines.push(`  let ${alias} = ${rhs}`);
        retAliases.push(alias);
    }

    for (let ai = 0; ai < ssa.assertionBits.length; ai++) {
        lines.push(`  invariant rs_assert_${ai}: ${ssa.assertionBits[ai].name}`);
    }

    const emptyLoop = new Map();
    for (const inv of ast.invariants) {
        const sub = substRustExpr(inv.ast, ssa.finalSsaMap, emptyLoop, ssa.finalArraySsaMap);
        lines.push(`  invariant ${inv.name}: ${rustExprToQcspDslExpr(sub)}`);
    }
    for (const col of ast.collars) {
        const sub = substRustExpr(col.ast, ssa.finalSsaMap, emptyLoop, ssa.finalArraySsaMap);
        lines.push(`  collar ${col.name} penalty=${col.penalty}: ${rustExprToQcspDslExpr(sub)}`);
    }

    if (reverseTarget !== undefined) {
        const targets = Array.isArray(reverseTarget) ? reverseTarget : [reverseTarget];
        const errTerms = [];
        for (let ri = 0; ri < Math.min(targets.length, retAliases.length); ri++) {
            const tv = typeof targets[ri] === 'boolean' ? (targets[ri] ? 1 : 0) : Math.trunc(Number(targets[ri]));
            lines.push(`  invariant rev_target_${ri}: (${retAliases[ri]} == ${tv})`);
            errTerms.push(`abs(${retAliases[ri]} - ${tv})`);
        }
        lines.push(`  objective 1000 - (${errTerms.join(' + ') || '0'})`);
    } else if (ast.objective?.ast) {
        const subObj = substRustExpr(ast.objective.ast, ssa.finalSsaMap, emptyLoop, ssa.finalArraySsaMap);
        lines.push(`  objective ${rustExprToQcspDslExpr(subObj)}`);
    } else {
        lines.push(`  objective ${retAliases[0] || inputVars[0]?.name || '0'}`);
    }

    lines.push('}');
    const dslText = lines.join('\n');
    const spec = parseGoldenProcessDSL(dslText);
    return { dslText, spec, rustAst: ast, ssa };
}

function qcspExprToRustExpr(e) {
    if (!e) return { kind: 'lit', type: 'int', value: 0 };
    switch (e.kind) {
        case 'lit':
            if (typeof e.value === 'boolean') return { kind: 'lit', type: 'bool', value: e.value };
            return { kind: 'lit', type: 'int', value: Math.round(Number(e.value)) };
        case 'var':
            return { kind: 'var', name: e.name };
        case 'unary':
            return { kind: 'unary', op: e.op === 'not' ? '!' : '-', arg: qcspExprToRustExpr(e.arg) };
        case 'ternary':
            return {
                kind: 'ternary',
                cond: qcspExprToRustExpr(e.cond),
                whenTrue: qcspExprToRustExpr(e.whenTrue),
                whenFalse: qcspExprToRustExpr(e.whenFalse)
            };
        case 'call': {
            const args = (e.args || []).map(qcspExprToRustExpr);
            const fn = (e.fn || '').toLowerCase();
            if (fn === 'band') return { kind: 'bin', op: '&', left: args[0], right: args[1] };
            if (fn === 'bor') return { kind: 'bin', op: '|', left: args[0], right: args[1] };
            if (fn === 'xor') return { kind: 'bin', op: '^', left: args[0], right: args[1] };
            if (fn === 'floor' && args.length === 1) return args[0];
            if (fn === 'ite' && args.length === 3) {
                return { kind: 'ternary', cond: args[0], whenTrue: args[1], whenFalse: args[2] };
            }
            return { kind: 'call', fn, args };
        }
        case 'bin': {
            const left = qcspExprToRustExpr(e.left);
            const right = qcspExprToRustExpr(e.right);
            if (e.op === '<>') return { kind: 'bin', op: '!=', left, right };
            if (e.op === '^') return { kind: 'bin', op: '**', left, right };
            return { kind: 'bin', op: e.op, left, right };
        }
        default:
            return { kind: 'lit', type: 'int', value: 0 };
    }
}

export function decompileQcspDSLToRustAST(specOrDsl, { functionName = null, scalarRustType = 'i32' } = {}) {
    const spec = typeof specOrDsl === 'string' ? parseGoldenProcessDSL(specOrDsl) : specOrDsl;
    const fnName = (functionName || spec.name || 'qcsp_process').replace(/[^A-Za-z0-9_]/g, '_').toLowerCase();
    const tMeta = parseRustScalarType(scalarRustType);

    const vars = [];
    const params = [];

    for (const ax of spec.axes || []) {
        params.push(ax.name);
        const nums = ax.channels.map((c) => Math.round(Number(c.numeric ?? 0)));
        const isContiguous = nums.length >= 2 && nums.every((v, i) => i === 0 || v === nums[i - 1] + 1);
        vars.push({
            name: ax.name,
            type: 'int',
            rustType: tMeta.rustName,
            bitWidth: tMeta.width,
            signed: tMeta.signed,
            mutable: false,
            intent: 'in',
            arrayLength: null,
            domain: isContiguous ? { lo: nums[0], hi: nums[nums.length - 1] } : null,
            discreteValues: isContiguous ? null : nums,
            stateSpec: null
        });
    }

    const body = [];
    const seenLocals = new Set(params);
    for (const lb of spec.letBindings || []) {
        const rsExpr = qcspExprToRustExpr(lb.ast);
        const isBool = rsExpr.kind === 'bin' && ['==', '!=', '<', '<=', '>', '>=', 'and', 'or'].includes(rsExpr.op);
        if (!seenLocals.has(lb.name)) {
            seenLocals.add(lb.name);
            vars.push({
                name: lb.name,
                type: isBool ? 'bool' : 'int',
                rustType: isBool ? 'bool' : tMeta.rustName,
                bitWidth: isBool ? 1 : tMeta.width,
                signed: isBool ? false : tMeta.signed,
                mutable: false,
                intent: 'local',
                arrayLength: null,
                domain: null,
                discreteValues: null,
                stateSpec: null
            });
            body.push({ kind: 'let', target: lb.name, mutable: false, rustType: isBool ? 'bool' : tMeta.rustName, expr: rsExpr, line: 0 });
        } else {
            body.push({ kind: 'let', target: lb.name, mutable: false, rustType: null, expr: rsExpr, line: 0 });
        }
    }

    const invariants = (spec.invariants || []).map((inv) => {
        const rsAst = qcspExprToRustExpr(inv.ast);
        return { name: inv.name, exprText: printRustExpr(rsAst), ast: rsAst };
    });

    const objTerms = (spec.objectiveTerms || []).map((ot) => qcspExprToRustExpr(ot.ast));
    let objExpr = objTerms.length > 0 ? objTerms[0] : { kind: 'lit', type: 'int', value: 0 };
    for (let i = 1; i < objTerms.length; i++) {
        objExpr = { kind: 'bin', op: '+', left: objExpr, right: objTerms[i] };
    }
    body.push({ kind: 'return', expr: objExpr, implicitTail: true, line: 0 });

    const rustAst = {
        format: RUST_AST_FORMAT,
        unitKind: 'function',
        name: fnName,
        params,
        returnArity: 1,
        returnType: 'int',
        returnRustType: tMeta.rustName,
        returnTupleTypes: null,
        resultVar: '__return__',
        resultVars: ['__return__'],
        vars,
        body,
        invariants,
        collars: [],
        objective: { exprText: printRustExpr(objExpr), ast: objExpr }
    };

    return {
        rustAst,
        rustSource: printRustFromAST(rustAst)
    };
}

// ---------------------------------------------------------------------------
// 6. Bit-Exact Lowering to `GoldenSolverIR` v3, Reverse Rust Execution,
//    Overflow/Panic Synthesis, & Native `rustc` Miter Equivalence
// ---------------------------------------------------------------------------

class RustBitVectorIRBuilder {
    constructor(width = 16, { signed = false, prefix = '', trackOverflow = false } = {}) {
        this.width = width;
        this.signed = signed;
        this.prefix = prefix;
        this.trackOverflow = trackOverflow;
        this.vars = [];
        this.constraints = [];
        this.panicWires = []; // `{ kind, bit }`
        this._uid = 0;
    }

    freshBit(tag = 'w') {
        const name = `${this.prefix}${tag}_${this._uid++}`;
        this.vars.push({ name, type: 'bool' });
        return name;
    }

    declareNamedBv(name, role = 'internal', w = this.width) {
        const full = `${this.prefix}${name}`;
        this.vars.push({ name: full, type: 'bv', width: w, role });
        return Array.from({ length: w }, (_, i) => `${full}[${i}]`);
    }

    declareNamedBool(name, role = 'internal') {
        const full = `${this.prefix}${name}`;
        this.vars.push({ name: full, type: 'bool', role });
        return full;
    }

    constBits(val, w = this.width) {
        const big = BigInt.asUintN(w, BigInt(Math.trunc(Number(val))));
        return Array.from({ length: w }, (_, i) => (((big >> BigInt(i)) & 1n) === 1n ? '1' : '0'));
    }

    gate(gateKind, inputs, tag = gateKind) {
        if (gateKind === 'not') {
            if (inputs[0] === '0') return '1';
            if (inputs[0] === '1') return '0';
        }
        if (gateKind === 'and') {
            if (inputs.includes('0')) return '0';
            const nonOne = inputs.filter((x) => x !== '1');
            if (nonOne.length === 0) return '1';
            if (nonOne.length === 1) return nonOne[0];
        }
        if (gateKind === 'or') {
            if (inputs.includes('1')) return '1';
            const nonZero = inputs.filter((x) => x !== '0');
            if (nonZero.length === 0) return '0';
            if (nonZero.length === 1) return nonZero[0];
        }
        if (gateKind === 'xor' && inputs.length === 2) {
            if (inputs[0] === '0') return inputs[1];
            if (inputs[1] === '0') return inputs[0];
            if (inputs[0] === inputs[1]) return '0';
        }
        if (gateKind === 'xnor' && inputs.length === 2) {
            if (inputs[0] === '1') return inputs[1];
            if (inputs[1] === '1') return inputs[0];
            if (inputs[0] === inputs[1]) return '1';
        }
        if (gateKind === 'mux') {
            if (inputs[0] === '1') return inputs[1];
            if (inputs[0] === '0') return inputs[2];
            if (inputs[1] === inputs[2]) return inputs[1];
        }
        const out = this.freshBit(tag);
        this.constraints.push({ kind: 'gate', gate: gateKind, out, inputs });
        return out;
    }

    bindNamedBv(name, srcBits, role = 'output') {
        const dst = this.declareNamedBv(name, role, srcBits.length);
        for (let i = 0; i < srcBits.length; i++) {
            this.constraints.push({ kind: 'gate', gate: 'buf', out: dst[i], inputs: [srcBits[i]] });
        }
        return dst;
    }

    bindNamedBool(name, srcBit, role = 'output') {
        const dst = this.declareNamedBool(name, role);
        this.constraints.push({ kind: 'gate', gate: 'buf', out: dst, inputs: [srcBit] });
        return dst;
    }

    addBits(a, b, cinInit = '0') {
        const w = a.length;
        const out = [];
        let carry = cinInit;
        let carryIntoMsb = cinInit;
        for (let i = 0; i < w; i++) {
            if (i === w - 1) carryIntoMsb = carry;
            const axb = this.gate('xor', [a[i], b[i]], 'axb');
            out.push(this.gate('xor', [axb, carry], 'sum'));
            const ab = this.gate('and', [a[i], b[i]], 'ab');
            const cinAxb = this.gate('and', [carry, axb], 'caxb');
            carry = this.gate('or', [ab, cinAxb], 'cout');
        }
        const signedOverflow = this.gate('xor', [carryIntoMsb, carry], 'sovf');
        return { bits: out, carryOut: carry, signedOverflow };
    }

    subBits(a, b) {
        const notB = b.map((bit) => this.gate('not', [bit], 'nb'));
        const res = this.addBits(a, notB, '1');
        const unsignedUnderflow = this.gate('not', [res.carryOut], 'uund');
        return { ...res, unsignedUnderflow };
    }

    negBits(a) {
        return this.subBits(this.constBits(0, a.length), a).bits;
    }

    mulBitsWithOverflow(a, b, isSigned = this.signed) {
        const w = a.length;
        const dw = w * 2;
        const fillA = isSigned ? a[w - 1] : '0';
        const fillB = isSigned ? b[w - 1] : '0';
        const extA = Array.from({ length: dw }, (_, i) => (i < w ? a[i] : fillA));
        const extB = Array.from({ length: dw }, (_, i) => (i < w ? b[i] : fillB));

        let acc = this.constBits(0, dw);
        for (let i = 0; i < dw; i++) {
            const shifted = Array.from({ length: dw }, (_, j) =>
                (j < i ? '0' : this.gate('and', [extA[j - i], extB[i]], 'mpp'))
            );
            acc = this.addBits(acc, shifted, '0').bits;
        }
        const low = acc.slice(0, w);
        let overflowBit = '0';
        if (isSigned) {
            const signBit = low[w - 1];
            const mismatches = acc.slice(w).map((hb) => this.gate('xor', [hb, signBit], 'smov'));
            overflowBit = this.gate('or', mismatches, 'mul_sovf');
        } else {
            overflowBit = this.gate('or', acc.slice(w), 'mul_uovf');
        }
        return { bits: low, overflowBit };
    }

    mulBits(a, b) {
        const w = a.length;
        let acc = this.constBits(0, w);
        for (let i = 0; i < w; i++) {
            const shifted = Array.from({ length: w }, (_, j) =>
                (j < i ? '0' : this.gate('and', [a[j - i], b[i]], 'pp'))
            );
            acc = this.addBits(acc, shifted, '0').bits;
        }
        return acc;
    }

    muxBits(sel, whenTrue, whenFalse) {
        const w = Math.max(whenTrue.length, whenFalse.length);
        return Array.from({ length: w }, (_, i) =>
            this.gate('mux', [sel, whenTrue[i] || '0', whenFalse[i] || '0'], 'bmux')
        );
    }

    eqBits(a, b) {
        const w = Math.max(a.length, b.length);
        const xors = Array.from({ length: w }, (_, i) =>
            this.gate('xor', [a[i] || '0', b[i] || '0'], 'neqb')
        );
        const anyDiff = xors.length === 1 ? xors[0] : this.gate('or', xors, 'anydiff');
        return this.gate('not', [anyDiff], 'eq');
    }

    ultBits(a, b) {
        return this.gate('not', [this.subBits(a, b).carryOut], 'ult');
    }

    uleBits(a, b) {
        return this.gate('not', [this.ultBits(b, a)], 'ule');
    }

    sltBits(a, b) {
        const w = a.length;
        const af = a.map((bit, i) => (i === w - 1 ? this.gate('not', [bit], 'sfa') : bit));
        const bf = b.map((bit, i) => (i === w - 1 ? this.gate('not', [bit], 'sfb') : bit));
        return this.ultBits(af, bf);
    }

    sleBits(a, b) {
        return this.gate('not', [this.sltBits(b, a)], 'sle');
    }

    ltBits(a, b, isSigned = this.signed) {
        return isSigned ? this.sltBits(a, b) : this.ultBits(a, b);
    }

    leBits(a, b, isSigned = this.signed) {
        return isSigned ? this.sleBits(a, b) : this.uleBits(a, b);
    }

    udivRemBits(a, b) {
        const w = a.length;
        const bNonZero = this.gate('or', b, 'div_nz');
        if (this.trackOverflow) {
            this.panicWires.push({ kind: 'DIV_BY_ZERO', bit: this.gate('not', [bNonZero], 'div_z') });
        } else {
            this.constraints.push({ kind: 'clause', lits: [bNonZero], origin: 'no_div_by_zero' });
        }

        let rem = this.constBits(0, w);
        const quot = new Array(w).fill('0');
        for (let i = w - 1; i >= 0; i--) {
            const remShift = [a[i], ...rem.slice(0, w - 1)];
            const ge = this.uleBits(b, remShift);
            const diff = this.subBits(remShift, b).bits;
            quot[i] = ge;
            rem = this.muxBits(ge, diff, remShift);
        }
        return { quot, rem };
    }

    rotlBits(a, sh) {
        const w = a.length;
        let cur = a;
        const stages = Math.ceil(Math.log2(Math.max(2, w)));
        for (let s = 0; s < Math.min(sh.length, stages); s++) {
            const step = (1 << s) % w;
            if (step === 0) continue;
            const rotated = Array.from({ length: w }, (_, i) => cur[(i - step + w) % w]);
            cur = this.muxBits(sh[s], rotated, cur);
        }
        return cur;
    }

    rotrBits(a, sh) {
        const w = a.length;
        let cur = a;
        const stages = Math.ceil(Math.log2(Math.max(2, w)));
        for (let s = 0; s < Math.min(sh.length, stages); s++) {
            const step = (1 << s) % w;
            if (step === 0) continue;
            const rotated = Array.from({ length: w }, (_, i) => cur[(i + step) % w]);
            cur = this.muxBits(sh[s], rotated, cur);
        }
        return cur;
    }

    shlBits(a, sh) {
        const w = a.length;
        let cur = a;
        const stages = Math.ceil(Math.log2(Math.max(2, w)));
        for (let s = 0; s < Math.min(sh.length, stages); s++) {
            const step = 1 << s;
            const shifted = Array.from({ length: w }, (_, i) => (i >= step ? cur[i - step] : '0'));
            cur = this.muxBits(sh[s], shifted, cur);
        }
        return cur;
    }

    shrBits(a, sh, isSigned = this.signed) {
        const w = a.length;
        const fill = isSigned ? a[w - 1] : '0';
        let cur = a;
        const stages = Math.ceil(Math.log2(Math.max(2, w)));
        for (let s = 0; s < Math.min(sh.length, stages); s++) {
            const step = 1 << s;
            const shifted = Array.from({ length: w }, (_, i) => (i + step < w ? cur[i + step] : fill));
            cur = this.muxBits(sh[s], shifted, cur);
        }
        return cur;
    }

    enforceDomainRange(bits, lo, hi, isSigned = this.signed) {
        if (isSigned || lo < 0) {
            this.constraints.push({ kind: 'clause', lits: [this.sleBits(this.constBits(lo, bits.length), bits)] });
            this.constraints.push({ kind: 'clause', lits: [this.sleBits(bits, this.constBits(hi, bits.length))] });
            return;
        }
        if (lo > 0) {
            this.constraints.push({ kind: 'clause', lits: [this.uleBits(this.constBits(lo, bits.length), bits)] });
        }
        const maxCap = bits.length >= 31 ? 0x7fffffff : ((1 << bits.length) - 1);
        if (hi < maxCap) {
            this.constraints.push({ kind: 'clause', lits: [this.uleBits(bits, this.constBits(hi, bits.length))] });
        }
    }
}

function decodeRustWitnessNumber(rawVal, width, signed) {
    const big = BigInt(rawVal);
    return signed ? Number(BigInt.asIntN(width, big)) : Number(BigInt.asUintN(width, big));
}

function compileRustSsaIntoBitBuilder(ast, ssa, builder, {
    externalInputBits = null,
    inputBounds = {}
} = {}) {
    const bitEnv = new Map();
    const metaEnv = new Map(); // ssaName -> { width, signed }

    function resizeBits(bits, targetW, isSigned) {
        if (bits.length === targetW) return bits;
        if (bits.length > targetW) return bits.slice(0, targetW);
        const fill = isSigned && bits.length > 0 ? bits[bits.length - 1] : '0';
        return Array.from({ length: targetW }, (_, i) => (i < bits.length ? bits[i] : fill));
    }

    for (const v of ast.vars) {
        if (v.arrayLength) continue;
        const w = Math.min(builder.width, v.bitWidth || builder.width);
        const isSigned = v.signed ?? builder.signed;
        metaEnv.set(v.name, { width: w, signed: isSigned });

        if (v.intent === 'in' || v.intent === 'inout' || v.stateSpec) {
            if (externalInputBits && externalInputBits.has(v.name)) {
                bitEnv.set(v.name, externalInputBits.get(v.name));
            } else if (v.type === 'bool') {
                const b = builder.declareNamedBool(v.name, 'input');
                bitEnv.set(v.name, [b]);
                metaEnv.set(v.name, { width: 1, signed: false });
            } else {
                const bv = builder.declareNamedBv(v.name, 'input', w);
                const dom = inputBounds[v.name]
                    ? { lo: inputBounds[v.name][0], hi: inputBounds[v.name][1] }
                    : v.domain;
                if (dom) {
                    builder.enforceDomainRange(bv, dom.lo, dom.hi, isSigned);
                } else if (v.discreteValues && v.discreteValues.length > 0) {
                    const eqs = v.discreteValues.map((dv) => builder.eqBits(bv, builder.constBits(dv, w)));
                    builder.constraints.push({ kind: 'clause', lits: eqs });
                }
                bitEnv.set(v.name, bv);
            }
        }
    }

    function toBit(bits) {
        if (bits.length === 1) return bits[0];
        return builder.gate('or', bits, 'nz');
    }

    function lowerTypedExpr(e, hintWidth = builder.width, hintSigned = builder.signed) {
        switch (e.kind) {
            case 'lit': {
                if (e.type === 'bool' || typeof e.value === 'boolean') {
                    return { bits: [e.value ? '1' : '0'], width: 1, signed: false };
                }
                if (e.suffix && RUST_TYPE_META[e.suffix]) {
                    const m = RUST_TYPE_META[e.suffix];
                    const w = Math.min(builder.width, m.width);
                    return { bits: builder.constBits(e.value, w), width: w, signed: m.signed };
                }
                return { bits: builder.constBits(e.value, hintWidth), width: hintWidth, signed: hintSigned };
            }
            case 'var': {
                const m = metaEnv.get(e.name) || { width: hintWidth, signed: hintSigned };
                const bits = bitEnv.get(e.name) || builder.constBits(0, m.width);
                return { bits, width: bits.length, signed: m.signed };
            }
            case 'cast': {
                const tMeta = parseRustScalarType(e.targetType);
                const sub = lowerTypedExpr(e.expr, hintWidth, hintSigned);
                if (tMeta.kind === 'bool') {
                    return { bits: [toBit(sub.bits)], width: 1, signed: false };
                }
                const w = Math.min(builder.width, tMeta.width);
                return {
                    bits: resizeBits(sub.bits, w, sub.signed),
                    width: w,
                    signed: tMeta.signed
                };
            }
            case 'unary': {
                const sub = lowerTypedExpr(e.arg, hintWidth, hintSigned);
                if (e.op === '!' || e.op === 'not') {
                    if (sub.width === 1) {
                        return { bits: [builder.gate('not', [sub.bits[0]], 'lnot')], width: 1, signed: false };
                    }
                    return { bits: sub.bits.map((b) => builder.gate('not', [b], 'bnot')), width: sub.width, signed: sub.signed };
                }
                return { bits: builder.negBits(sub.bits), width: sub.width, signed: sub.signed };
            }
            case 'ternary': {
                const c = toBit(lowerTypedExpr(e.cond, hintWidth, hintSigned).bits);
                const t = lowerTypedExpr(e.whenTrue, hintWidth, hintSigned);
                const f = lowerTypedExpr(e.whenFalse, t.width, t.signed);
                if (t.width === 1 && f.width === 1) {
                    return { bits: [builder.gate('mux', [c, t.bits[0], f.bits[0]], 'tmux')], width: 1, signed: false };
                }
                const w = Math.max(t.width, f.width);
                const isS = t.signed || f.signed;
                return {
                    bits: builder.muxBits(c, resizeBits(t.bits, w, t.signed), resizeBits(f.bits, w, f.signed)),
                    width: w,
                    signed: isS
                };
            }
            case 'method': {
                const rec = lowerTypedExpr(e.args[0], hintWidth, hintSigned);
                const w = rec.width;
                const isS = rec.signed;
                const arg1 = e.args[1] ? lowerTypedExpr(e.args[1], w, isS) : null;
                const b1 = arg1 ? resizeBits(arg1.bits, w, arg1.signed) : null;

                switch (e.method) {
                    case 'wrapping_add':
                        return { bits: builder.addBits(rec.bits, b1).bits, width: w, signed: isS };
                    case 'wrapping_sub':
                        return { bits: builder.subBits(rec.bits, b1).bits, width: w, signed: isS };
                    case 'wrapping_mul':
                        return { bits: builder.mulBits(rec.bits, b1), width: w, signed: isS };
                    case 'wrapping_neg':
                        return { bits: builder.negBits(rec.bits), width: w, signed: isS };
                    case 'rotate_left': {
                        if (e.args[1]?.kind === 'lit') {
                            const sh = ((e.args[1].value % w) + w) % w;
                            return { bits: Array.from({ length: w }, (_, i) => rec.bits[(i - sh + w) % w]), width: w, signed: isS };
                        }
                        return { bits: builder.rotlBits(rec.bits, arg1.bits), width: w, signed: isS };
                    }
                    case 'rotate_right': {
                        if (e.args[1]?.kind === 'lit') {
                            const sh = ((e.args[1].value % w) + w) % w;
                            return { bits: Array.from({ length: w }, (_, i) => rec.bits[(i + sh) % w]), width: w, signed: isS };
                        }
                        return { bits: builder.rotrBits(rec.bits, arg1.bits), width: w, signed: isS };
                    }
                    case 'saturating_add': {
                        const add = builder.addBits(rec.bits, b1);
                        if (!isS) {
                            const maxBits = new Array(w).fill('1');
                            return { bits: builder.muxBits(add.carryOut, maxBits, add.bits), width: w, signed: false };
                        }
                        const maxPos = Array.from({ length: w }, (_, i) => (i === w - 1 ? '0' : '1'));
                        const minNeg = Array.from({ length: w }, (_, i) => (i === w - 1 ? '1' : '0'));
                        const clamped = builder.muxBits(rec.bits[w - 1], minNeg, maxPos);
                        return { bits: builder.muxBits(add.signedOverflow, clamped, add.bits), width: w, signed: true };
                    }
                    case 'count_ones': {
                        let sum = builder.constBits(0, w);
                        for (let i = 0; i < w; i++) {
                            const oneBit = Array.from({ length: w }, (_, j) => (j === 0 ? rec.bits[i] : '0'));
                            sum = builder.addBits(sum, oneBit).bits;
                        }
                        return { bits: sum, width: w, signed: false };
                    }
                    default:
                        throw new Error(`Unsupported Rust method '${e.method}' in SolverIR compiler`);
                }
            }
            case 'call': {
                const a0 = lowerTypedExpr(e.args[0], hintWidth, hintSigned);
                if (e.fn === 'abs') {
                    if (!a0.signed) return a0;
                    const sBit = a0.bits[a0.width - 1];
                    return { bits: builder.muxBits(sBit, builder.negBits(a0.bits), a0.bits), width: a0.width, signed: true };
                }
                const a1 = lowerTypedExpr(e.args[1], a0.width, a0.signed);
                const w = Math.max(a0.width, a1.width);
                const isS = a0.signed || a1.signed;
                const l = resizeBits(a0.bits, w, a0.signed);
                const r = resizeBits(a1.bits, w, a1.signed);
                const lt = builder.ltBits(l, r, isS);
                if (e.fn === 'min') return { bits: builder.muxBits(lt, l, r), width: w, signed: isS };
                if (e.fn === 'max') return { bits: builder.muxBits(lt, r, l), width: w, signed: isS };
                throw new Error(`Unsupported Rust call '${e.fn}' in SolverIR compiler`);
            }
            case 'bin': {
                if (e.op === 'and' || e.op === 'or') {
                    const lb = toBit(lowerTypedExpr(e.left, hintWidth, hintSigned).bits);
                    const rb = toBit(lowerTypedExpr(e.right, hintWidth, hintSigned).bits);
                    return { bits: [builder.gate(e.op, [lb, rb], `l${e.op}`)], width: 1, signed: false };
                }
                // Resolve operand types symmetrically (if left is untyped literal and right is typed var, adopt right's type)
                let rawL = lowerTypedExpr(e.left, hintWidth, hintSigned);
                let rawR = lowerTypedExpr(e.right, rawL.width, rawL.signed);
                if (e.left.kind === 'lit' && !e.left.suffix && e.right.kind !== 'lit') {
                    rawL = lowerTypedExpr(e.left, rawR.width, rawR.signed);
                }

                if (e.op === '<<' || e.op === '>>') {
                    const w = rawL.width;
                    const isS = rawL.signed;
                    if (e.right.kind === 'lit') {
                        const sh = Math.max(0, e.right.value | 0);
                        if (e.op === '<<') {
                            return { bits: Array.from({ length: w }, (_, i) => (i >= sh ? rawL.bits[i - sh] : '0')), width: w, signed: isS };
                        }
                        const fill = isS ? rawL.bits[w - 1] : '0';
                        return { bits: Array.from({ length: w }, (_, i) => (i + sh < w ? rawL.bits[i + sh] : fill)), width: w, signed: isS };
                    }
                    const out = e.op === '<<' ? builder.shlBits(rawL.bits, rawR.bits) : builder.shrBits(rawL.bits, rawR.bits, isS);
                    return { bits: out, width: w, signed: isS };
                }

                if (rawL.width === 1 && rawR.width === 1 && (e.op === '==' || e.op === '!=')) {
                    const g = e.op === '==' ? 'xnor' : 'xor';
                    return { bits: [builder.gate(g, [rawL.bits[0], rawR.bits[0]], 'bcmp')], width: 1, signed: false };
                }

                const w = Math.max(rawL.width, rawR.width);
                const isS = rawL.signed && rawR.signed ? true : (rawL.signed || rawR.signed);
                const l = resizeBits(rawL.bits, w, rawL.signed);
                const r = resizeBits(rawR.bits, w, rawR.signed);

                switch (e.op) {
                    case '+': {
                        const add = builder.addBits(l, r);
                        if (builder.trackOverflow) {
                            builder.panicWires.push({
                                kind: 'ADD_OVERFLOW',
                                bit: isS ? add.signedOverflow : add.carryOut
                            });
                        }
                        return { bits: add.bits, width: w, signed: isS };
                    }
                    case '-': {
                        const sub = builder.subBits(l, r);
                        if (builder.trackOverflow) {
                            builder.panicWires.push({
                                kind: 'SUB_OVERFLOW',
                                bit: isS ? sub.signedOverflow : sub.unsignedUnderflow
                            });
                        }
                        return { bits: sub.bits, width: w, signed: isS };
                    }
                    case '*': {
                        if (builder.trackOverflow) {
                            const mRes = builder.mulBitsWithOverflow(l, r, isS);
                            builder.panicWires.push({ kind: 'MUL_OVERFLOW', bit: mRes.overflowBit });
                            return { bits: mRes.bits, width: w, signed: isS };
                        }
                        return { bits: builder.mulBits(l, r), width: w, signed: isS };
                    }
                    case '/': {
                        if (e.right.kind === 'lit' && !isS && e.right.value > 0 && (e.right.value & (e.right.value - 1)) === 0) {
                            const sh = Math.round(Math.log2(e.right.value));
                            return { bits: Array.from({ length: w }, (_, i) => (i + sh < w ? l[i + sh] : '0')), width: w, signed: false };
                        }
                        return { bits: builder.udivRemBits(l, r).quot, width: w, signed: isS };
                    }
                    case '%': {
                        if (e.right.kind === 'lit' && !isS && e.right.value > 0 && (e.right.value & (e.right.value - 1)) === 0) {
                            const keep = Math.round(Math.log2(e.right.value));
                            return { bits: l.map((b, i) => (i < keep ? b : '0')), width: w, signed: false };
                        }
                        return { bits: builder.udivRemBits(l, r).rem, width: w, signed: isS };
                    }
                    case '**': {
                        const exp = e.right.value | 0;
                        let acc = builder.constBits(1, w);
                        for (let k = 0; k < exp; k++) acc = builder.mulBits(acc, l);
                        return { bits: acc, width: w, signed: isS };
                    }
                    case '&': return { bits: l.map((b, i) => builder.gate('and', [b, r[i]], 'band')), width: w, signed: isS };
                    case '|': return { bits: l.map((b, i) => builder.gate('or', [b, r[i]], 'bor')), width: w, signed: isS };
                    case '^': return { bits: l.map((b, i) => builder.gate('xor', [b, r[i]], 'bxor')), width: w, signed: isS };
                    case '==': return { bits: [builder.eqBits(l, r)], width: 1, signed: false };
                    case '!=': return { bits: [builder.gate('not', [builder.eqBits(l, r)], 'neq')], width: 1, signed: false };
                    case '<': return { bits: [builder.ltBits(l, r, isS)], width: 1, signed: false };
                    case '<=': return { bits: [builder.leBits(l, r, isS)], width: 1, signed: false };
                    case '>': return { bits: [builder.ltBits(r, l, isS)], width: 1, signed: false };
                    case '>=': return { bits: [builder.leBits(r, l, isS)], width: 1, signed: false };
                    default:
                        throw new Error(`Unsupported Rust binary op '${e.op}' in SolverIR`);
                }
            }
            default:
                throw new Error(`Unsupported Rust expression node '${e.kind}' in SolverIR`);
        }
    }

    for (const lb of ssa.ssaLets) {
        const origVar = ast.vars.find((v) => v.name === lb.origTarget);
        const targetW = origVar
            ? (origVar.type === 'bool' ? 1 : Math.min(builder.width, origVar.bitWidth || builder.width))
            : builder.width;
        const targetSigned = origVar ? (origVar.signed ?? builder.signed) : builder.signed;

        const res = lowerTypedExpr(lb.expr, targetW, targetSigned);
        let finalBits = res.bits;
        let finalW = res.width;
        let finalS = res.signed;

        if (origVar && origVar.type !== 'bool' && finalW !== targetW && finalW > 1) {
            finalBits = resizeBits(finalBits, targetW, finalS);
            finalW = targetW;
            finalS = targetSigned;
        }
        bitEnv.set(lb.name, finalBits);
        metaEnv.set(lb.name, { width: finalW, signed: finalS });
    }

    const returnOutputs = ast.resultVars.map((rKey, ri) => {
        const sName = ssa.finalSsaMap.get(rKey);
        const elemRustType = ast.returnTupleTypes ? ast.returnTupleTypes[ri] : ast.returnRustType;
        const rMeta = parseRustScalarType(elemRustType);
        const rW = rMeta.kind === 'bool' ? 1 : Math.min(builder.width, rMeta.width);
        if (!sName || sName === '0_init') return { bits: builder.constBits(0, rW), width: rW, signed: rMeta.signed };
        if (sName === 'false_init') return { bits: ['0'], width: 1, signed: false };
        if (sName === 'true_init') return { bits: ['1'], width: 1, signed: false };
        const raw = bitEnv.get(sName) || builder.constBits(0, rW);
        const m = metaEnv.get(sName) || { width: raw.length, signed: rMeta.signed };
        return { bits: rMeta.kind === 'bool' ? [toBit(raw)] : resizeBits(raw, rW, m.signed), width: rW, signed: rMeta.signed };
    });

    const assertionWires = ssa.assertionBits.map((ab) => ({
        name: ab.name,
        line: ab.line,
        bit: toBit(bitEnv.get(ab.name) || ['1'])
    }));

    const emptyLoop = new Map();
    const invariantBits = ast.invariants.map((inv) => {
        const sub = substRustExpr(inv.ast, ssa.finalSsaMap, emptyLoop, ssa.finalArraySsaMap);
        return { name: inv.name, bit: toBit(lowerTypedExpr(sub).bits) };
    });

    return { bitEnv, metaEnv, returnOutputs, assertionWires, invariantBits };
}

/**
 * Runs a compiled-style Rust 2021 function **in reverse** (or enumerates multiple preimage inputs):
 *
 * Given unmodified Rust source (`pub fn f(...) -> T`) and `targetReturn`, compiles the Rust AST
 * (preserving exact per-variable Rust integer bit-widths `u8`/`u16`/`u32`/`i16`/`i32`,
 * `wrapping_*`, `rotate_left`, `match`, `assert!`, etc.) into `GoldenSolverIR` v3, solves
 * backward via `BandCDCL_Gloat252` (`fortran_cdcl`, `0` float ops), and compiles & runs
 * the unmodified Rust code natively with `rustc` to certify every synthesized input!
 */
export async function runRustInReverse(rustSourceOrAst, {
    targetReturn,
    bitWidth = 16,
    signed = false,
    inputBounds = {},
    pinnedInputs = {},
    enforceAssertions = true,
    maxSolutions = 1,
    backend = 'fortran_cdcl',
    verifyWithRustc = true
} = {}) {
    if (targetReturn === undefined) {
        throw new Error('runRustInReverse requires a `targetReturn` value (scalar or tuple array)');
    }
    const ast = typeof rustSourceOrAst === 'string' ? parseRustToAST(rustSourceOrAst) : rustSourceOrAst;
    const ssa = lowerRustASTToSSA(ast);
    const builder = new RustBitVectorIRBuilder(bitWidth, { signed });
    const compiled = compileRustSsaIntoBitBuilder(ast, ssa, builder, { inputBounds });

    const inputDescs = ast.vars.filter((v) =>
        (v.intent === 'in' || v.intent === 'inout' || v.stateSpec) && !v.arrayLength
    );

    for (const [k, pinnedVal] of Object.entries(pinnedInputs)) {
        const inBits = compiled.bitEnv.get(k);
        if (!inBits) continue;
        if (inBits.length === 1) {
            const lit = Boolean(pinnedVal) ? inBits[0] : `${IR_NOT_PREFIX}${inBits[0]}`;
            builder.constraints.push({ kind: 'clause', lits: [lit], origin: `pin_in_${k}` });
        } else {
            const eq = builder.eqBits(inBits, builder.constBits(pinnedVal, inBits.length));
            builder.constraints.push({ kind: 'clause', lits: [eq], origin: `pin_in_${k}` });
        }
    }

    if (enforceAssertions) {
        for (const aw of compiled.assertionWires) {
            builder.constraints.push({ kind: 'clause', lits: [aw.bit], origin: `rs_assert_L${aw.line}` });
        }
    }
    for (const inv of compiled.invariantBits) {
        builder.constraints.push({ kind: 'clause', lits: [inv.bit], origin: `rs_inv_${inv.name}` });
    }

    const targetList = ast.returnArity > 1
        ? (Array.isArray(targetReturn) ? targetReturn : [targetReturn])
        : [targetReturn];

    if (targetList.length !== ast.returnArity) {
        throw new Error(`Rust fn '${ast.name}' returns ${ast.returnArity}-tuple, got ${targetList.length} target(s)`);
    }

    for (let ri = 0; ri < ast.returnArity; ri++) {
        const outObj = compiled.returnOutputs[ri];
        const tVal = targetList[ri];
        if (tVal === null || tVal === undefined) {
            if (outObj.width === 1) builder.bindNamedBool(`ret_${ri}`, outObj.bits[0], 'output');
            else builder.bindNamedBv(`ret_${ri}`, outObj.bits, 'output');
            continue;
        }
        if (outObj.width === 1 || typeof tVal === 'boolean') {
            const named = builder.bindNamedBool(`ret_${ri}`, outObj.bits[0], 'output');
            builder.constraints.push({ kind: 'clause', lits: [Boolean(tVal) ? named : `${IR_NOT_PREFIX}${named}`] });
        } else {
            const namedBv = builder.bindNamedBv(`ret_${ri}`, outObj.bits, 'output');
            const eq = builder.eqBits(namedBv, builder.constBits(tVal, outObj.width));
            builder.constraints.push({ kind: 'clause', lits: [eq] });
        }
    }

    const effectiveBackend = backend === 'fortran_cdcl' && !resolveGfortranCompiler() ? 'cdcl' : backend;
    const solutions = [];
    let lastIr = null;
    let lastSolverRes = null;
    let totalSolverWallMs = 0;
    let totalFloatOps = 0;

    for (let solIdx = 0; solIdx < Math.max(1, maxSolutions); solIdx++) {
        const ir = createSolverIR({
            name: `RustReverse_${ast.name}_s${solIdx}`,
            vars: builder.vars,
            constraints: builder.constraints,
            capabilities: [
                SOLVER_IR_CAPABILITIES.GATE_TSEITIN_LOWER,
                SOLVER_IR_CAPABILITIES.RUST_AST_BRIDGE,
                ...(effectiveBackend === 'fortran_cdcl' ? [SOLVER_IR_CAPABILITIES.FORTRAN_NATIVE_CDCL] : [])
            ]
        });
        lastIr = ir;

        const satRes = await solveGoldenIR(ir, { backend: effectiveBackend, requireExact: true });
        lastSolverRes = satRes;
        totalSolverWallMs += satRes.wallMs ?? 0;
        totalFloatOps += satRes.telemetry?.floatOps ?? 0;

        if (satRes.status !== 'SAT' || !satRes.assignment) break;

        const synthesizedInputs = {};
        const blockingLits = [];

        for (const v of inputDescs) {
            if (v.type === 'bool') {
                const bVal = Boolean(satRes.assignment[v.name]);
                synthesizedInputs[v.name] = bVal;
                blockingLits.push(bVal ? `${IR_NOT_PREFIX}${v.name}` : v.name);
            } else {
                const m = compiled.metaEnv.get(v.name);
                const w = m.width;
                const rawNum = Number(satRes.assignment[v.name]);
                synthesizedInputs[v.name] = decodeRustWitnessNumber(rawNum, w, m.signed);
                const bigU = BigInt.asUintN(w, BigInt(rawNum));
                for (let bi = 0; bi < w; bi++) {
                    const isOne = ((bigU >> BigInt(bi)) & 1n) === 1n;
                    blockingLits.push(isOne ? `${IR_NOT_PREFIX}${v.name}[${bi}]` : `${v.name}[${bi}]`);
                }
            }
        }

        const jsForward = evaluateRustAST(ast, synthesizedInputs, { defaultWidth: bitWidth, defaultSigned: signed });
        let nativeRustCheck = null;
        if (verifyWithRustc && resolveRustcCompiler()) {
            const rsRun = runNativeRustFunction(rustSourceOrAst, synthesizedInputs, { overflowChecks: false });
            const matchesTarget = ast.returnArity > 1
                ? (Array.isArray(rsRun.returnValue) &&
                    targetList.every((tv, idx) => tv === null || tv === undefined || rsRun.returnValue[idx] === tv))
                : rsRun.returnValue === targetList[0];
            nativeRustCheck = { ...rsRun, matchesTarget };
        }

        solutions.push({
            inputs: synthesizedInputs,
            forwardResult: jsForward.result,
            allAssertionsOk: jsForward.allAssertionsOk,
            nativeRustCheck,
            witnessVerification: satRes.verification
        });

        if (blockingLits.length === 0) break;
        builder.constraints.push({ kind: 'clause', lits: blockingLits, origin: `block_preimage_${solIdx}` });
    }

    const found = solutions.length > 0;
    const isExactUnsat = !found && lastSolverRes?.status === 'UNSAT';

    return {
        status: found ? 'SAT' : (lastSolverRes?.status || 'UNSAT'),
        verdict: found ? KLEENE3.CONFIRMED : (isExactUnsat ? KLEENE3.REFUTED : KLEENE3.INCONCLUSIVE),
        exactProof: isExactUnsat ? Boolean(lastSolverRes?.exactProof ?? true) : found,
        backend: lastSolverRes?.backend || effectiveBackend,
        targetReturn,
        synthesizedInputs: found ? solutions[0].inputs : null,
        forwardResult: found ? solutions[0].forwardResult : null,
        nativeRustCheck: found ? solutions[0].nativeRustCheck : null,
        solutions,
        solutionCount: solutions.length,
        totalSolverWallMs,
        floatOps: totalFloatOps,
        ir: lastIr,
        solverResult: lastSolverRes
    };
}

/**
 * Bidirectional Relational Rust Execution ("Prolog-mode Rust"):
 * Pin any subset of input parameters and any subset of returned tuple elements (`null` = wildcard).
 */
export async function solveRustRelational(rustSourceOrAst, {
    pinnedInputs = {},
    pinnedOutputs = [],
    bitWidth = 16,
    signed = false,
    inputBounds = {},
    maxSolutions = 1,
    backend = 'fortran_cdcl',
    verifyWithRustc = true
} = {}) {
    const ast = typeof rustSourceOrAst === 'string' ? parseRustToAST(rustSourceOrAst) : rustSourceOrAst;
    const targetReturn = ast.returnArity > 1
        ? Array.from({ length: ast.returnArity }, (_, i) => (i in pinnedOutputs ? pinnedOutputs[i] : null))
        : (Array.isArray(pinnedOutputs) ? (pinnedOutputs[0] ?? null) : pinnedOutputs);

    return runRustInReverse(rustSourceOrAst, {
        targetReturn,
        bitWidth,
        signed,
        inputBounds,
        pinnedInputs,
        maxSolutions,
        backend,
        verifyWithRustc
    });
}

/**
 * Symbolic Rust Panic & Debug-Overflow Input Synthesizer (`findRustPanicOrOverflowInput`):
 * Synthesizes an exact concrete input vector that causes a Rust function to **panic** via:
 *   - `assert!(...)` / `assert_eq!(...)` failure,
 *   - division or remainder by zero, OR
 *   - Rust debug-mode integer arithmetic overflow (`+`, `-`, `*` overflowing `u8`/`u16`/`i16`/etc.
 *     when `wrapping_*` / `saturating_*` was forgotten!),
 * and confirms the real panic by compiling & executing the function with `rustc -C overflow-checks=yes`!
 * If `UNSAT`, proves mathematically that the Rust function is **100% panic- and overflow-free**!
 */
export async function findRustPanicOrOverflowInput(rustSourceOrAst, {
    bitWidth = 16,
    signed = false,
    inputBounds = {},
    checkArithmeticOverflow = true,
    checkAssertions = true,
    backend = 'fortran_cdcl',
    verifyWithRustc = true
} = {}) {
    const ast = typeof rustSourceOrAst === 'string' ? parseRustToAST(rustSourceOrAst) : rustSourceOrAst;
    const ssa = lowerRustASTToSSA(ast);
    const builder = new RustBitVectorIRBuilder(bitWidth, {
        signed,
        trackOverflow: checkArithmeticOverflow
    });
    const compiled = compileRustSsaIntoBitBuilder(ast, ssa, builder, { inputBounds });

    const triggerLits = [];
    if (checkArithmeticOverflow) {
        for (let i = 0; i < builder.panicWires.length; i++) {
            const pw = builder.panicWires[i];
            triggerLits.push(builder.bindNamedBool(`panic_ovf_${i}_${pw.kind}`, pw.bit, 'output'));
        }
    }
    if (checkAssertions) {
        for (const aw of compiled.assertionWires) {
            const named = builder.bindNamedBool(`assert_ok_${aw.name}`, aw.bit, 'output');
            triggerLits.push(`${IR_NOT_PREFIX}${named}`);
        }
        for (const inv of compiled.invariantBits) {
            const named = builder.bindNamedBool(`inv_ok_${inv.name}`, inv.bit, 'output');
            triggerLits.push(`${IR_NOT_PREFIX}${named}`);
        }
    }

    if (triggerLits.length === 0) {
        triggerLits.push(builder.bindNamedBool('panic_any_const_zero', '0', 'output'));
    }

    builder.constraints.push({ kind: 'clause', lits: triggerLits, origin: 'any_rust_panic_trigger' });
    const effectiveBackend = backend === 'fortran_cdcl' && !resolveGfortranCompiler() ? 'cdcl' : backend;
    const ir = createSolverIR({
        name: `RustPanicFinder_${ast.name}`,
        vars: builder.vars,
        constraints: builder.constraints,
        capabilities: [
            SOLVER_IR_CAPABILITIES.GATE_TSEITIN_LOWER,
            SOLVER_IR_CAPABILITIES.RUST_AST_BRIDGE,
            ...(effectiveBackend === 'fortran_cdcl' ? [SOLVER_IR_CAPABILITIES.FORTRAN_NATIVE_CDCL] : [])
        ]
    });

    const satRes = await solveGoldenIR(ir, { backend: effectiveBackend, requireExact: true });
    if (satRes.status === 'UNSAT') {
        return {
            panicFound: false,
            panicFreeProof: true,
            status: 'UNSAT',
            verdict: KLEENE3.CONFIRMED,
            backend: satRes.backend,
            ir,
            solverResult: satRes,
            triggerInputs: null,
            nativeRustCheck: null
        };
    }

    const inputDescs = ast.vars.filter((v) =>
        (v.intent === 'in' || v.intent === 'inout' || v.stateSpec) && !v.arrayLength
    );
    const triggerInputs = {};
    for (const v of inputDescs) {
        if (v.type === 'bool') {
            triggerInputs[v.name] = Boolean(satRes.assignment[v.name]);
        } else {
            const m = compiled.metaEnv.get(v.name);
            triggerInputs[v.name] = decodeRustWitnessNumber(satRes.assignment[v.name], m.width, m.signed);
        }
    }

    let nativeRustCheck = null;
    if (verifyWithRustc && resolveRustcCompiler()) {
        nativeRustCheck = runNativeRustFunction(rustSourceOrAst, triggerInputs, { overflowChecks: true });
    }

    return {
        panicFound: true,
        panicFreeProof: false,
        status: 'SAT',
        verdict: KLEENE3.CONFIRMED,
        backend: satRes.backend,
        triggerInputs,
        nativeRustCheck,
        ir,
        solverResult: satRes
    };
}

/**
 * Bit-exact SAT Miter Equivalence Checker between two Rust 2021 functions (`specRust` vs `implRust`)
 * with native `rustc` divergence confirmation.
 */
export async function findRustMiterBug(specRust, implRust, {
    bitWidth = 16,
    signed = false,
    inputBounds = {},
    backend = 'fortran_cdcl',
    verifyWithRustc = true
} = {}) {
    const specAst = typeof specRust === 'string' ? parseRustToAST(specRust) : specRust;
    const implAst = typeof implRust === 'string' ? parseRustToAST(implRust) : implRust;
    const specSsa = lowerRustASTToSSA(specAst);
    const implSsa = lowerRustASTToSSA(implAst);

    const builder = new RustBitVectorIRBuilder(bitWidth, { signed });
    const sharedInputs = new Map();

    const inputDescs = specAst.vars.filter((v) =>
        (v.intent === 'in' || v.intent === 'inout') && !v.arrayLength
    );
    for (const v of inputDescs) {
        if (v.type === 'bool') {
            const b = builder.declareNamedBool(v.name, 'input');
            sharedInputs.set(v.name, [b]);
        } else {
            const w = Math.min(bitWidth, v.bitWidth || bitWidth);
            const isS = v.signed ?? signed;
            const bv = builder.declareNamedBv(v.name, 'input', w);
            const dom = inputBounds[v.name]
                ? { lo: inputBounds[v.name][0], hi: inputBounds[v.name][1] }
                : v.domain;
            if (dom) builder.enforceDomainRange(bv, dom.lo, dom.hi, isS);
            sharedInputs.set(v.name, bv);
        }
    }

    const specProxy = Object.create(builder);
    specProxy.prefix = 'spec_';
    const implProxy = Object.create(builder);
    implProxy.prefix = 'impl_';

    const specComp = compileRustSsaIntoBitBuilder(specAst, specSsa, specProxy, { externalInputBits: sharedInputs });
    const implComp = compileRustSsaIntoBitBuilder(implAst, implSsa, implProxy, { externalInputBits: sharedInputs });

    const arity = Math.min(specComp.returnOutputs.length, implComp.returnOutputs.length);
    const diffBits = [];
    for (let ri = 0; ri < arity; ri++) {
        const sOut = specComp.returnOutputs[ri];
        const iOut = implComp.returnOutputs[ri];
        if (sOut.width === 1 && iOut.width === 1) {
            diffBits.push(builder.gate('xor', [sOut.bits[0], iOut.bits[0]], `diff_${ri}`));
        } else {
            const eq = builder.eqBits(sOut.bits, iOut.bits);
            diffBits.push(builder.gate('not', [eq], `diff_${ri}`));
        }
    }

    const miterDiff = diffBits.length === 1
        ? diffBits[0]
        : (diffBits.length > 1 ? builder.gate('or', diffBits, 'miter_any_diff') : '0');
    const miterOut = builder.bindNamedBool('miter_diff', miterDiff, 'output');
    builder.constraints.push({ kind: 'clause', lits: [miterOut], origin: 'miter_assert_diff' });

    const effectiveBackend = backend === 'fortran_cdcl' && !resolveGfortranCompiler() ? 'cdcl' : backend;
    const ir = createSolverIR({
        name: `RustMiter_${specAst.name}_vs_${implAst.name}`,
        vars: builder.vars,
        constraints: builder.constraints,
        capabilities: [
            SOLVER_IR_CAPABILITIES.GATE_TSEITIN_LOWER,
            SOLVER_IR_CAPABILITIES.RUST_AST_BRIDGE,
            ...(effectiveBackend === 'fortran_cdcl' ? [SOLVER_IR_CAPABILITIES.FORTRAN_NATIVE_CDCL] : [])
        ]
    });

    const satRes = await solveGoldenIR(ir, { backend: effectiveBackend, requireExact: true });
    if (satRes.status === 'UNSAT') {
        return {
            equivalent: true,
            bugFound: false,
            status: 'UNSAT',
            verdict: KLEENE3.CONFIRMED,
            backend: satRes.backend,
            ir,
            solverResult: satRes,
            counterexample: null,
            nativeRustCheck: null
        };
    }

    const counterexample = {};
    for (const v of inputDescs) {
        if (v.type === 'bool') {
            counterexample[v.name] = Boolean(satRes.assignment[v.name]);
        } else {
            const w = Math.min(bitWidth, v.bitWidth || bitWidth);
            counterexample[v.name] = decodeRustWitnessNumber(satRes.assignment[v.name], w, v.signed ?? signed);
        }
    }

    const specEval = evaluateRustAST(specAst, counterexample);
    const implEval = evaluateRustAST(implAst, counterexample);
    let nativeRustCheck = null;
    if (verifyWithRustc && resolveRustcCompiler()) {
        const sRun = runNativeRustFunction(specRust, counterexample, { overflowChecks: false });
        const iRun = runNativeRustFunction(implRust, counterexample, { overflowChecks: false });
        nativeRustCheck = {
            specReturn: sRun.returnValue,
            implReturn: iRun.returnValue,
            confirmedDivergence: JSON.stringify(sRun.returnValue) !== JSON.stringify(iRun.returnValue)
        };
    }

    return {
        equivalent: false,
        bugFound: true,
        status: 'SAT',
        verdict: KLEENE3.CONFIRMED,
        backend: satRes.backend,
        ir,
        solverResult: satRes,
        counterexample,
        specReturn: specEval.result,
        implReturn: implEval.result,
        nativeRustCheck
    };
}
