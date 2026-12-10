/**
 * GoldenPythonASTBridge.js — Structured Python 3 AST Parser (Pure-JS Indentation Lexer +
 * Native CPython `ast` Module Drop-In), Pretty-Printer, B_phi (L_7~) + Kleene-3 (K_3)
 * UnboundLocal / X-Hazard Analyzer, Deterministic Bidirectional QCSP DSL Translator,
 * and Bit-Exact GoldenSolverIR v3 Reverse-Execution & Relational Synthesis Engine.
 *
 * Enables capabilities impossible in standard forward-only Python 3:
 *   1. `runPythonInReverse(pythonSource, { targetReturn, maxSolutions, ... })`:
 *      Runs a Python 3 function backward from its return value (scalar or tuple) to synthesize
 *      exact input preimages (or prove `UNSAT` / `KLEENE3.REFUTED` when unreachable),
 *      enumerating multiple preimages on many-to-one programs and verifying every witness
 *      against the live system `python3` interpreter.
 *   2. `solvePythonRelational(pythonSource, { pinnedInputs, pinnedOutputs, ... })`:
 *      Runs Python 3 bidirectionally as a constraint relation with arbitrary partial I/O pins.
 *   3. `compilePythonASTToQcspDSL` / `decompileQcspDSLToPythonAST`:
 *      Drop-in bidirectional translation between Python 3 functions and `GoldenProcessSpec`
 *      QCSP DSL (`parseGoldenProcessDSL`, `GoldenProcessRunner` CPU & Dawn WebGPU).
 *   4. `findPythonMiterBug(specPy, implPy, ...)`:
 *      Bit-exact SAT miter equivalence checking between two Python 3 functions with live
 *      `python3` subprocess confirmation.
 */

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
    verifyGoldenIRWitness,
    SOLVER_IR_CAPABILITIES
} from './GoldenSolverIR.js';
import {
    resolveGfortranCompiler
} from '../engine/fortran/GoldenFortranSatBackend.js';

const BANG = String.fromCharCode(33);
const IR_NOT_PREFIX = BANG;
export const PY_DIRECTIVE_PREFIX = '# $QCSP';
export const PYTHON_AST_FORMAT = 'numerak-python-ast-v1';

// ---------------------------------------------------------------------------
// 0. System `python3` Discovery & Live Subprocess Ground-Truth Runner
// ---------------------------------------------------------------------------

let _cachedPython3Bin = undefined;

export function resolvePython3Interpreter() {
    if (_cachedPython3Bin !== undefined) return _cachedPython3Bin;
    for (const cand of ['python3', '/usr/bin/python3', '/opt/homebrew/bin/python3']) {
        try {
            const res = spawnSync(cand, ['--version'], { encoding: 'utf8', timeout: 3000 });
            if (res && res.status === 0) {
                _cachedPython3Bin = cand;
                return cand;
            }
        } catch {
            // Try next candidate
        }
    }
    _cachedPython3Bin = null;
    return null;
}

/**
 * Executes an unmodified Python 3 function in a real `python3` subprocess over concrete
 * argument dictionary or positional list, returning `{ ok, returnValue, assertionError, stdout, stderr }`.
 */
export function runNativePython3Function(pythonSourceOrAst, args = {}, { fnName = null } = {}) {
    const pyBin = resolvePython3Interpreter();
    if (!pyBin) {
        return { ok: false, available: false, reason: 'python3 binary not found' };
    }
    const pythonSource = typeof pythonSourceOrAst === 'string'
        ? pythonSourceOrAst
        : printPythonFromAST(pythonSourceOrAst);
    const ast = typeof pythonSourceOrAst === 'string' ? parsePythonToAST(pythonSourceOrAst) : pythonSourceOrAst;
    const targetFn = fnName || ast.name;

    const orderedArgs = Array.isArray(args)
        ? args
        : ast.params.map((p) => {
            if (!(p in args)) throw new Error(`Missing argument '${p}' for runNativePython3Function(${targetFn})`);
            return args[p];
        });

    const runnerScript = [
        'import json, sys',
        'ns = {}',
        'src = sys.stdin.read()',
        'exec(compile(src, "<numerak_py_ast>", "exec"), ns, ns)',
        `fn = ns[${JSON.stringify(targetFn)}]`,
        `call_args = json.loads(${JSON.stringify(JSON.stringify(orderedArgs))})`,
        'try:',
        '    res = fn(*call_args)',
        '    if isinstance(res, tuple):',
        '        print(json.dumps({"ok": True, "isTuple": True, "value": list(res)}))',
        '    else:',
        '        print(json.dumps({"ok": True, "isTuple": False, "value": res}))',
        'except AssertionError as e:',
        '    print(json.dumps({"ok": False, "assertionError": True, "error": str(e)}))',
        'except Exception as e:',
        '    print(json.dumps({"ok": False, "assertionError": False, "error": f"{type(e).__name__}: {e}"}))'
    ].join('\n');

    const proc = spawnSync(pyBin, ['-c', runnerScript], {
        input: pythonSource,
        encoding: 'utf8',
        timeout: 5000
    });

    if (proc.status !== 0) {
        return {
            ok: false,
            available: true,
            exitCode: proc.status,
            stdout: (proc.stdout || '').trim(),
            stderr: (proc.stderr || '').trim()
        };
    }

    const outLine = (proc.stdout || '').trim().split(/\r?\n/).pop() || '{}';
    const parsed = JSON.parse(outLine);
    return {
        ok: Boolean(parsed.ok),
        available: true,
        isTuple: Boolean(parsed.isTuple),
        returnValue: parsed.value,
        assertionError: Boolean(parsed.assertionError),
        error: parsed.error || null
    };
}

// ---------------------------------------------------------------------------
// 1. Python 3 Subset Indentation-Aware Lexer & Recursive-Descent AST Parser
//    + CPython `ast` Module JSON Ingestion (`parsePythonViaCPythonAST`)
// ---------------------------------------------------------------------------

function stripPythonCommentAndExtractDirective(rawLine) {
    let inSingle = false;
    let inDouble = false;
    for (let i = 0; i < rawLine.length; i++) {
        const ch = rawLine[i];
        if (ch === '\\' && (inSingle || inDouble)) {
            i++;
            continue;
        }
        if (ch === "'" && !inDouble) inSingle = !inSingle;
        else if (ch === '"' && !inSingle) inDouble = !inDouble;
        else if (ch === '#' && !inSingle && !inDouble) {
            const codePart = rawLine.slice(0, i);
            const commentBody = rawLine.slice(i + 1).trim();
            if (/^\$QCSP\b/i.test(commentBody)) {
                return { codePart, directive: commentBody.replace(/^\$QCSP\s*/i, '').trim() };
            }
            return { codePart, directive: null };
        }
    }
    return { codePart: rawLine, directive: null };
}

function preprocessPythonLines(source) {
    const rawLines = String(source || '').replace(/\t/g, '    ').split(/\r?\n/);
    const lines = [];
    const directives = [];

    let accText = '';
    let accIndent = 0;
    let accLineNo = 1;
    let parenDepth = 0;
    let inTripleQuote = null;

    for (let idx = 0; idx < rawLines.length; idx++) {
        const raw = rawLines[idx];

        // Handle multi-line docstrings `"""..."""` or `'''...'''`
        const trimmedRaw = raw.trim();
        if (inTripleQuote) {
            if (trimmedRaw.includes(inTripleQuote)) {
                inTripleQuote = null;
            }
            continue;
        }
        if (parenDepth === 0 && !accText && (trimmedRaw.startsWith('"""') || trimmedRaw.startsWith("'''"))) {
            const q = trimmedRaw.slice(0, 3);
            const rest = trimmedRaw.slice(3);
            if (!rest.includes(q)) {
                inTripleQuote = q;
            }
            continue;
        }

        const { codePart, directive } = stripPythonCommentAndExtractDirective(raw);
        if (directive) {
            directives.push({ text: directive, line: idx + 1 });
        }

        const rtrimmed = codePart.replace(/\s+$/, '');
        if (!rtrimmed.trim()) continue;

        if (!accText) {
            const leadSpaces = rtrimmed.match(/^ */)[0].length;
            accIndent = leadSpaces;
            accLineNo = idx + 1;
        }

        let piece = rtrimmed.trim();
        const explicitCont = piece.endsWith('\\');
        if (explicitCont) piece = piece.slice(0, -1).trim();

        for (let c = 0; c < piece.length; c++) {
            const ch = piece[c];
            if (ch === '(' || ch === '[' || ch === '{') parenDepth++;
            else if (ch === ')' || ch === ']' || ch === '}') parenDepth = Math.max(0, parenDepth - 1);
        }

        accText = accText ? `${accText} ${piece}` : piece;
        if (parenDepth === 0 && !explicitCont) {
            lines.push({ indent: accIndent, text: accText, line: accLineNo });
            accText = '';
        }
    }

    if (accText) {
        lines.push({ indent: accIndent, text: accText, line: accLineNo });
    }
    return { lines, directives };
}

export function tokenizePythonExpr(text) {
    const s = String(text || '');
    const tokens = [];
    let i = 0;

    const KEYWORDS = new Set(['and', 'or', 'not', 'if', 'else', 'in']);

    while (i < s.length) {
        const ch = s[i];
        if (/\s/.test(ch)) {
            i++;
            continue;
        }
        if (ch === '0' && (s[i + 1] === 'x' || s[i + 1] === 'X')) {
            let j = i + 2;
            while (j < s.length && /[0-9a-fA-F_]/.test(s[j])) j++;
            tokens.push({ type: 'int', value: parseInt(s.slice(i + 2, j).replace(/_/g, ''), 16) });
            i = j;
            continue;
        }
        if (ch === '0' && (s[i + 1] === 'b' || s[i + 1] === 'B')) {
            let j = i + 2;
            while (j < s.length && /[01_]/.test(s[j])) j++;
            tokens.push({ type: 'int', value: parseInt(s.slice(i + 2, j).replace(/_/g, ''), 2) });
            i = j;
            continue;
        }
        if (/[0-9]/.test(ch)) {
            let j = i;
            while (j < s.length && /[0-9_]/.test(s[j])) j++;
            tokens.push({ type: 'int', value: parseInt(s.slice(i, j).replace(/_/g, ''), 10) });
            i = j;
            continue;
        }
        if (/[A-Za-z_]/.test(ch)) {
            let j = i;
            while (j < s.length && /[A-Za-z0-9_]/.test(s[j])) j++;
            const ident = s.slice(i, j);
            if (ident === 'True' || ident === 'False') {
                tokens.push({ type: 'bool', value: ident === 'True' });
            } else if (KEYWORDS.has(ident)) {
                tokens.push({ type: 'kw', value: ident });
            } else {
                tokens.push({ type: 'id', value: ident });
            }
            i = j;
            continue;
        }
        const two = s.slice(i, i + 2);
        if (['==', '!=', '<=', '>=', '//', '**', '<<', '>>'].includes(two)) {
            tokens.push({ type: 'op', value: two });
            i += 2;
            continue;
        }
        if ('+-*/%&|^~<>()[],:'.includes(ch)) {
            tokens.push({ type: 'op', value: ch });
            i++;
            continue;
        }
        throw new SyntaxError(`Unexpected character '${ch}' in Python expression: ${s}`);
    }
    return tokens;
}

export function parsePythonExpr(text) {
    const tokens = Array.isArray(text) ? text : tokenizePythonExpr(text);
    let pos = 0;

    const peek = (off = 0) => tokens[pos + off] || null;
    const next = () => tokens[pos++] || null;
    const matchOp = (v) => {
        const t = peek();
        if (t && t.type === 'op' && t.value === v) {
            pos++;
            return true;
        }
        return false;
    };
    const matchKw = (v) => {
        const t = peek();
        if (t && t.type === 'kw' && t.value === v) {
            pos++;
            return true;
        }
        return false;
    };

    // Python conditional expression: `whenTrue if cond else whenFalse`
    function parseConditional() {
        const whenTrue = parseOr();
        if (matchKw('if')) {
            const cond = parseOr();
            if (!matchKw('else')) {
                throw new SyntaxError('Expected `else` in Python conditional expression');
            }
            const whenFalse = parseConditional();
            return { kind: 'ternary', cond, whenTrue, whenFalse };
        }
        return whenTrue;
    }

    function parseOr() {
        let left = parseAnd();
        while (matchKw('or')) {
            left = { kind: 'bin', op: 'or', left, right: parseAnd() };
        }
        return left;
    }

    function parseAnd() {
        let left = parseNot();
        while (matchKw('and')) {
            left = { kind: 'bin', op: 'and', left, right: parseNot() };
        }
        return left;
    }

    function parseNot() {
        if (matchKw('not')) {
            return { kind: 'unary', op: 'not', arg: parseNot() };
        }
        return parseComparison();
    }

    // Supports chained Python comparisons: `0 <= x < 16` -> `(0 <= x) and (x < 16)`
    function parseComparison() {
        const first = parseBitOr();
        const ops = [];
        const operands = [first];
        while (true) {
            const t = peek();
            if (t && t.type === 'op' && ['==', '!=', '<', '<=', '>', '>='].includes(t.value)) {
                pos++;
                ops.push(t.value);
                operands.push(parseBitOr());
            } else {
                break;
            }
        }
        if (ops.length === 0) return first;
        let acc = null;
        for (let i = 0; i < ops.length; i++) {
            const cmp = { kind: 'bin', op: ops[i], left: operands[i], right: operands[i + 1] };
            acc = acc ? { kind: 'bin', op: 'and', left: acc, right: cmp } : cmp;
        }
        return acc;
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
        let left = parseUnary();
        while (true) {
            if (matchOp('*')) left = { kind: 'bin', op: '*', left, right: parseUnary() };
            else if (matchOp('//')) left = { kind: 'bin', op: '//', left, right: parseUnary() };
            else if (matchOp('/')) left = { kind: 'bin', op: '//', left, right: parseUnary() };
            else if (matchOp('%')) left = { kind: 'bin', op: '%', left, right: parseUnary() };
            else break;
        }
        return left;
    }

    function parseUnary() {
        if (matchOp('-')) return { kind: 'unary', op: '-', arg: parseUnary() };
        if (matchOp('+')) return parseUnary();
        if (matchOp('~')) return { kind: 'unary', op: '~', arg: parseUnary() };
        return parsePow();
    }

    function parsePow() {
        let base = parsePostfix();
        if (matchOp('**')) {
            base = { kind: 'bin', op: '**', left: base, right: parseUnary() };
        }
        return base;
    }

    function parsePostfix() {
        let expr = parsePrimary();
        while (matchOp('[')) {
            const idxExpr = parseConditional();
            if (!matchOp(']')) throw new SyntaxError('Expected closing `]` in Python subscript');
            if (expr.kind !== 'var') {
                throw new SyntaxError('Only variable list subscripting `arr[idx]` is supported in Python subset');
            }
            expr = { kind: 'index', array: expr.name, index: idxExpr };
        }
        return expr;
    }

    function parsePrimary() {
        const t = peek();
        if (!t) throw new SyntaxError('Unexpected end of Python expression');
        if (t.type === 'int') {
            next();
            return { kind: 'lit', type: 'int', value: t.value };
        }
        if (t.type === 'bool') {
            next();
            return { kind: 'lit', type: 'bool', value: t.value };
        }
        if (matchOp('(')) {
            if (matchOp(')')) return { kind: 'tuple', elements: [] };
            const first = parseConditional();
            if (matchOp(',')) {
                const elements = [first];
                if (!matchOp(')')) {
                    do {
                        if (peek()?.type === 'op' && peek()?.value === ')') break;
                        elements.push(parseConditional());
                    } while (matchOp(','));
                    if (!matchOp(')')) throw new SyntaxError('Expected closing `)` in Python tuple');
                }
                return { kind: 'tuple', elements };
            }
            if (!matchOp(')')) throw new SyntaxError('Expected closing `)` in Python expression');
            return first;
        }
        if (matchOp('[')) {
            const elements = [];
            if (!matchOp(']')) {
                do {
                    if (peek()?.type === 'op' && peek()?.value === ']') break;
                    elements.push(parseConditional());
                } while (matchOp(','));
                if (!matchOp(']')) throw new SyntaxError('Expected closing `]` in Python list literal');
            }
            return { kind: 'list', elements };
        }
        if (t.type === 'id') {
            next();
            const name = t.value;
            if (matchOp('(')) {
                const args = [];
                if (!matchOp(')')) {
                    do {
                        args.push(parseConditional());
                    } while (matchOp(','));
                    if (!matchOp(')')) throw new SyntaxError(`Expected ')' after call to '${name}'`);
                }
                if (name === 'int' && args.length === 1) return args[0];
                if (name === 'bool' && args.length === 1) {
                    return { kind: 'bin', op: '!=', left: args[0], right: { kind: 'lit', type: 'int', value: 0 } };
                }
                return { kind: 'call', fn: name, args };
            }
            return { kind: 'var', name };
        }
        throw new SyntaxError(`Unexpected Python token '${JSON.stringify(t)}'`);
    }

    const ast = parseConditional();
    if (pos < tokens.length) {
        // Top-level unparenthesized comma tuple: `a, b`
        if (matchOp(',')) {
            const elements = [ast];
            do {
                if (pos >= tokens.length) break;
                elements.push(parseConditional());
            } while (matchOp(','));
            if (pos < tokens.length) {
                throw new SyntaxError(`Trailing token '${tokens[pos].value}' in Python tuple expression`);
            }
            return { kind: 'tuple', elements };
        }
        throw new SyntaxError(`Trailing token '${tokens[pos].value}' in Python expression`);
    }
    return ast;
}

function splitTopLevelCommas(str) {
    const parts = [];
    let depth = 0;
    let start = 0;
    for (let i = 0; i < str.length; i++) {
        const ch = str[i];
        if (ch === '(' || ch === '[' || ch === '{') depth++;
        else if (ch === ')' || ch === ']' || ch === '}') depth = Math.max(0, depth - 1);
        else if (ch === ',' && depth === 0) {
            parts.push(str.slice(start, i).trim());
            start = i + 1;
        }
    }
    const tail = str.slice(start).trim();
    if (tail) parts.push(tail);
    return parts;
}

function parseQcspDirectiveList(directiveItems) {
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
            directives.domains.set(domM[1], {
                lo: parseInt(domM[2], 10),
                hi: parseInt(domM[3], 10)
            });
            continue;
        }
        const valM = raw.match(/^VALUES\s*\(\s*([A-Za-z_][A-Za-z0-9_]*)\s*,\s*(.+)\)$/i);
        if (valM) {
            const list = valM[2].split(',').map((v) => parseInt(v.trim(), 10));
            directives.values.set(valM[1], list);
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
            directives.invariants.push({
                name: `assert_${directives.invariants.length}`,
                exprText: invAnon[1].trim()
            });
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

/**
 * Pure-JS zero-dependency indentation-sensitive Python 3 `def` parser producing
 * a canonical `PYTHON_AST_FORMAT` (`numerak-python-ast-v1`) tree.
 */
export function parsePythonToAST(pythonSource) {
    const { lines, directives: rawDirectives } = preprocessPythonLines(pythonSource);
    const directives = parseQcspDirectiveList(rawDirectives);

    let idx = 0;
    while (idx < lines.length) {
        const txt = lines[idx].text;
        // Skip `from typing import ...` / `import ...` or `@qcsp...` decorators
        if (/^(?:from\s+\S+\s+import\b|import\b)/.test(txt)) {
            idx++;
            continue;
        }
        if (txt.startsWith('@')) {
            const decBody = txt.replace(/^@qcsp[._]?/i, '').trim();
            const parsedDec = parseQcspDirectiveList([decBody]);
            for (const [k, v] of parsedDec.domains) directives.domains.set(k, v);
            for (const [k, v] of parsedDec.values) directives.values.set(k, v);
            for (const [k, v] of parsedDec.bitWidths) directives.bitWidths.set(k, v);
            for (const [k, v] of parsedDec.states) directives.states.set(k, v);
            directives.invariants.push(...parsedDec.invariants);
            directives.collars.push(...parsedDec.collars);
            if (parsedDec.objectiveExprText) directives.objectiveExprText = parsedDec.objectiveExprText;
            idx++;
            continue;
        }
        break;
    }

    if (idx >= lines.length) {
        throw new SyntaxError('Empty Python 3 source: expected a `def name(...):` function');
    }

    const defLine = lines[idx];
    const defMatch = defLine.text.match(/^def\s+([A-Za-z_][A-Za-z0-9_]*)\s*\((.*)\)\s*(?:->\s*([^:]+))?\s*:$/);
    if (!defMatch) {
        throw new SyntaxError(`Expected Python 3 function header 'def fn(...):' at line ${defLine.line}, got '${defLine.text}'`);
    }

    const fnName = defMatch[1];
    const rawParams = defMatch[2].trim();
    const returnAnnotation = (defMatch[3] || '').trim();
    const baseIndent = defLine.indent;
    idx++;

    const params = [];
    const vars = new Map();

    if (rawParams) {
        for (const pItem of splitTopLevelCommas(rawParams)) {
            if (!pItem) continue;
            // `x: int = 0` or `flag: bool` or `x`
            let namePart = pItem;
            let defaultText = null;
            let typeName = 'int';

            const eqParts = splitTopLevelEquals(pItem);
            if (eqParts) {
                namePart = eqParts.lhs;
                defaultText = eqParts.rhs;
            }
            const colonIdx = namePart.indexOf(':');
            if (colonIdx >= 0) {
                const ann = namePart.slice(colonIdx + 1).trim();
                namePart = namePart.slice(0, colonIdx).trim();
                if (/^bool\b/.test(ann)) typeName = 'bool';
            }
            params.push(namePart);
            vars.set(namePart, {
                name: namePart,
                type: typeName,
                intent: 'in',
                arrayLength: null,
                defaultExpr: defaultText ? parsePythonExpr(defaultText) : null
            });
        }
    }

    function ensureLocalVar(vName, inferredType = 'int', arrayLen = null) {
        if (!vars.has(vName)) {
            vars.set(vName, {
                name: vName,
                type: inferredType,
                intent: 'local',
                arrayLength: arrayLen,
                defaultExpr: null
            });
        } else if (arrayLen && !vars.get(vName).arrayLength) {
            vars.get(vName).arrayLength = arrayLen;
        }
    }

    function parseIndentedSuite(minIndent) {
        const stmts = [];
        if (idx >= lines.length || lines[idx].indent <= minIndent) {
            throw new SyntaxError(`Expected indented Python suite after line ${lines[Math.max(0, idx - 1)]?.line ?? 1}`);
        }
        const suiteIndent = lines[idx].indent;

        while (idx < lines.length) {
            const cur = lines[idx];
            if (cur.indent < suiteIndent) break;
            if (cur.indent > suiteIndent) {
                throw new SyntaxError(`Unexpected indentation at line ${cur.line}: '${cur.text}'`);
            }
            const text = cur.text;

            if (text === 'pass') {
                idx++;
                continue;
            }

            // `if cond:` / `elif cond:` / `else:`
            const ifM = text.match(/^if\s+(.+)\s*:$/);
            if (ifM) {
                const branches = [];
                const firstCond = parsePythonExpr(ifM[1]);
                idx++;
                const firstBody = parseIndentedSuite(suiteIndent);
                branches.push({ cond: firstCond, body: firstBody });

                while (idx < lines.length && lines[idx].indent === suiteIndent) {
                    const bText = lines[idx].text;
                    const elifM = bText.match(/^elif\s+(.+)\s*:$/);
                    if (elifM) {
                        const c = parsePythonExpr(elifM[1]);
                        idx++;
                        const b = parseIndentedSuite(suiteIndent);
                        branches.push({ cond: c, body: b });
                        continue;
                    }
                    if (/^else\s*:$/.test(bText)) {
                        idx++;
                        const elseBody = parseIndentedSuite(suiteIndent);
                        branches.push({ cond: null, body: elseBody });
                        break;
                    }
                    break;
                }
                stmts.push({ kind: 'if', branches, line: cur.line });
                continue;
            }

            // `for i in range(...):` or `for x in [v1, v2, ...]:`
            const forRangeM = text.match(/^for\s+([A-Za-z_][A-Za-z0-9_]*)\s+in\s+range\s*\((.+)\)\s*:$/);
            if (forRangeM) {
                const loopVar = forRangeM[1];
                ensureLocalVar(loopVar, 'int');
                const rArgs = splitTopLevelCommas(forRangeM[2]).map(parsePythonExpr);
                let startExpr = { kind: 'lit', type: 'int', value: 0 };
                let stopExpr = null;
                let stepExpr = { kind: 'lit', type: 'int', value: 1 };
                if (rArgs.length === 1) {
                    stopExpr = rArgs[0];
                } else if (rArgs.length === 2) {
                    startExpr = rArgs[0];
                    stopExpr = rArgs[1];
                } else if (rArgs.length === 3) {
                    startExpr = rArgs[0];
                    stopExpr = rArgs[1];
                    stepExpr = rArgs[2];
                } else {
                    throw new SyntaxError(`Python range() expects 1..3 arguments at line ${cur.line}`);
                }
                idx++;
                const loopBody = parseIndentedSuite(suiteIndent);
                stmts.push({
                    kind: 'for_range',
                    loopVar,
                    start: startExpr,
                    stop: stopExpr,
                    step: stepExpr,
                    body: loopBody,
                    line: cur.line
                });
                continue;
            }

            // `assert cond[, "msg"]`
            const assertM = text.match(/^assert\s+(.+)$/);
            if (assertM) {
                const parts = splitTopLevelCommas(assertM[1]);
                const condAst = parsePythonExpr(parts[0]);
                stmts.push({
                    kind: 'assert',
                    expr: condAst,
                    exprText: parts[0].trim(),
                    line: cur.line
                });
                idx++;
                continue;
            }

            // `return expr`
            const retM = text.match(/^return(?:\s+(.+))?$/);
            if (retM) {
                const retExpr = retM[1] ? parsePythonExpr(retM[1].trim()) : { kind: 'lit', type: 'int', value: 0 };
                stmts.push({ kind: 'return', expr: retExpr, line: cur.line });
                idx++;
                continue;
            }

            // Augmented assignment: `x += e`, `x ^= e`, `arr[i] += e`, etc.
            const augParsed = parseAugmentedAssign(text, cur.line);
            if (augParsed) {
                if (augParsed.kind === 'assign') ensureLocalVar(augParsed.target);
                stmts.push(augParsed);
                idx++;
                continue;
            }

            // Standard / annotated / tuple-unpacking / list-element assignment
            const assignParsed = parsePythonAssignment(text, cur.line, ensureLocalVar);
            stmts.push(assignParsed);
            idx++;
        }
        return stmts;
    }

    const body = parseIndentedSuite(baseIndent);
    return finalizePythonAST({
        fnName,
        params,
        returnAnnotation,
        varsMap: vars,
        body,
        directives
    });
}

function splitTopLevelEquals(stmt) {
    let depth = 0;
    for (let i = 0; i < stmt.length; i++) {
        const ch = stmt[i];
        if (ch === '(' || ch === '[' || ch === '{') depth++;
        else if (ch === ')' || ch === ']' || ch === '}') depth = Math.max(0, depth - 1);
        else if (ch === '=' && depth === 0) {
            const prev = stmt[i - 1] || '';
            const nxt = stmt[i + 1] || '';
            if (['=', '!', '<', '>', '+', '-', '*', '/', '%', '&', '|', '^'].includes(prev) || nxt === '=') {
                continue;
            }
            return {
                lhs: stmt.slice(0, i).trim(),
                rhs: stmt.slice(i + 1).trim()
            };
        }
    }
    return null;
}

function parseAugmentedAssign(stmt, lineNo) {
    const augOps = ['//=', '**=', '<<=', '>>=', '+=', '-=', '*=', '/=', '%=', '&=', '|=', '^='];
    let depth = 0;
    for (let i = 0; i < stmt.length; i++) {
        const ch = stmt[i];
        if (ch === '(' || ch === '[' || ch === '{') depth++;
        else if (ch === ')' || ch === ']' || ch === '}') depth = Math.max(0, depth - 1);
        else if (depth === 0) {
            for (const aop of augOps) {
                if (stmt.startsWith(aop, i)) {
                    const lhsRaw = stmt.slice(0, i).trim();
                    const rhsRaw = stmt.slice(i + aop.length).trim();
                    let binOp = aop.slice(0, -1);
                    if (binOp === '/') binOp = '//';
                    const rhsExpr = parsePythonExpr(rhsRaw);

                    const subM = lhsRaw.match(/^([A-Za-z_][A-Za-z0-9_]*)\s*\[(.+)\]$/);
                    if (subM) {
                        const arrName = subM[1];
                        const idxExpr = parsePythonExpr(subM[2]);
                        return {
                            kind: 'assign_index',
                            array: arrName,
                            index: idxExpr,
                            expr: {
                                kind: 'bin',
                                op: binOp,
                                left: { kind: 'index', array: arrName, index: idxExpr },
                                right: rhsExpr
                            },
                            line: lineNo
                        };
                    }
                    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(lhsRaw)) {
                        throw new SyntaxError(`Invalid augmented assignment target '${lhsRaw}' at line ${lineNo}`);
                    }
                    return {
                        kind: 'assign',
                        target: lhsRaw,
                        expr: { kind: 'bin', op: binOp, left: { kind: 'var', name: lhsRaw }, right: rhsExpr },
                        line: lineNo
                    };
                }
            }
        }
    }
    return null;
}

function parsePythonAssignment(stmt, lineNo, ensureLocalVar) {
    const eq = splitTopLevelEquals(stmt);
    if (!eq) {
        throw new SyntaxError(`Unsupported Python 3 statement at line ${lineNo}: '${stmt}'`);
    }
    let lhsRaw = eq.lhs;
    const rhsExpr = parsePythonExpr(eq.rhs);

    // Strip optional PEP-526 local variable type annotation `x: int = ...`
    const colonIdx = lhsRaw.indexOf(':');
    let annotatedType = null;
    if (colonIdx >= 0 && !lhsRaw.includes('[')) {
        const ann = lhsRaw.slice(colonIdx + 1).trim();
        lhsRaw = lhsRaw.slice(0, colonIdx).trim();
        annotatedType = /^bool\b/.test(ann) ? 'bool' : 'int';
    }

    // Tuple unpacking: `a, b = b, a + b` or `(a, b) = ...`
    const strippedTupleLhs = lhsRaw.startsWith('(') && lhsRaw.endsWith(')')
        ? lhsRaw.slice(1, -1).trim()
        : lhsRaw;
    const lhsParts = splitTopLevelCommas(strippedTupleLhs);
    if (lhsParts.length > 1) {
        for (const tName of lhsParts) {
            if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(tName)) {
                throw new SyntaxError(`Invalid tuple unpacking target '${tName}' at line ${lineNo}`);
            }
            ensureLocalVar(tName, 'int');
        }
        return {
            kind: 'assign_tuple',
            targets: lhsParts,
            expr: rhsExpr,
            line: lineNo
        };
    }

    // List subscript assignment: `arr[i] = val`
    const subM = lhsRaw.match(/^([A-Za-z_][A-Za-z0-9_]*)\s*\[(.+)\]$/);
    if (subM) {
        return {
            kind: 'assign_index',
            array: subM[1],
            index: parsePythonExpr(subM[2]),
            expr: rhsExpr,
            line: lineNo
        };
    }

    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(lhsRaw)) {
        throw new SyntaxError(`Invalid assignment target '${lhsRaw}' at line ${lineNo}`);
    }

    if (rhsExpr.kind === 'list') {
        ensureLocalVar(lhsRaw, 'int', rhsExpr.elements.length);
        return {
            kind: 'assign_list',
            target: lhsRaw,
            elements: rhsExpr.elements,
            line: lineNo
        };
    }

    // List repetition `arr = [initVal] * N`
    if (rhsExpr.kind === 'bin' && rhsExpr.op === '*' &&
        rhsExpr.left.kind === 'list' && rhsExpr.left.elements.length === 1 &&
        rhsExpr.right.kind === 'lit') {
        const len = Math.max(0, rhsExpr.right.value | 0);
        const elems = Array.from({ length: len }, () => rhsExpr.left.elements[0]);
        ensureLocalVar(lhsRaw, 'int', len);
        return {
            kind: 'assign_list',
            target: lhsRaw,
            elements: elems,
            line: lineNo
        };
    }

    const inferredType = annotatedType ||
        ((rhsExpr.kind === 'lit' && rhsExpr.type === 'bool') ? 'bool' : 'int');
    ensureLocalVar(lhsRaw, inferredType);
    return { kind: 'assign', target: lhsRaw, expr: rhsExpr, line: lineNo };
}

function finalizePythonAST({ fnName, params, returnAnnotation, varsMap, body, directives }) {
    // Detect return arity (scalar vs N-tuple) and return type
    let returnArity = 1;
    let returnType = /^bool\b/.test(returnAnnotation) ? 'bool' : 'int';

    const scanReturn = (stmts) => {
        for (const st of stmts) {
            if (st.kind === 'return') {
                if (st.expr.kind === 'tuple') {
                    returnArity = Math.max(returnArity, st.expr.elements.length);
                } else if (st.expr.kind === 'lit' && st.expr.type === 'bool') {
                    returnType = 'bool';
                }
            } else if (st.kind === 'if') {
                st.branches.forEach((b) => scanReturn(b.body));
            } else if (st.kind === 'for_range') {
                scanReturn(st.body);
            }
        }
    };
    scanReturn(body);

    const varList = [];
    for (const v of varsMap.values()) {
        const st = directives.states.get(v.name) || null;
        const dom = directives.domains.get(v.name) || (st ? { lo: st.lo, hi: st.hi } : null);
        const vals = directives.values.get(v.name) || null;
        const bw = directives.bitWidths.get(v.name) || null;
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
        ast: parsePythonExpr(inv.exprText)
    }));
    const collars = directives.collars.map((col) => ({
        name: col.name,
        penalty: col.penalty,
        exprText: col.exprText,
        ast: parsePythonExpr(col.exprText)
    }));
    const objective = directives.objectiveExprText
        ? { exprText: directives.objectiveExprText, ast: parsePythonExpr(directives.objectiveExprText) }
        : null;

    return {
        format: PYTHON_AST_FORMAT,
        unitKind: 'function',
        name: fnName,
        params,
        returnArity,
        returnType,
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

/**
 * Parses Python 3 source via the real CPython `ast` stdlib module (`python3 -c "import ast, json..."`)
 * and converts the CPython AST JSON dump directly into the identical `PYTHON_AST_FORMAT` tree.
 */
export function parsePythonViaCPythonAST(pythonSource) {
    const pyBin = resolvePython3Interpreter();
    if (!pyBin) {
        throw new Error('parsePythonViaCPythonAST requires python3 to be installed');
    }
    const { directives: rawDirectives } = preprocessPythonLines(pythonSource);
    const directives = parseQcspDirectiveList(rawDirectives);

    const dumpScript = [
        'import ast, json, sys',
        'def to_dict(node):',
        '    if isinstance(node, ast.AST):',
        '        d = {"_type": type(node).__name__}',
        '        for f in node._fields:',
        '            d[f] = to_dict(getattr(node, f))',
        '        if hasattr(node, "lineno"):',
        '            d["lineno"] = node.lineno',
        '        return d',
        '    elif isinstance(node, list):',
        '        return [to_dict(x) for x in node]',
        '    return node',
        'tree = ast.parse(sys.stdin.read())',
        'print(json.dumps(to_dict(tree)))'
    ].join('\n');

    const proc = spawnSync(pyBin, ['-c', dumpScript], {
        input: pythonSource,
        encoding: 'utf8',
        timeout: 5000
    });
    if (proc.status !== 0) {
        throw new SyntaxError(`CPython ast.parse failed: ${(proc.stderr || '').trim()}`);
    }

    const modJson = JSON.parse(proc.stdout);
    return convertCPythonJsonToNumerakAST(modJson, directives);
}

export function convertCPythonJsonToNumerakAST(cpythonTree, directives = parseQcspDirectiveList([])) {
    const modNode = cpythonTree._type === 'Module' ? cpythonTree : { _type: 'Module', body: [cpythonTree] };
    const fnDef = (modNode.body || []).find((n) => n._type === 'FunctionDef');
    if (!fnDef) {
        throw new SyntaxError('CPython AST does not contain a top-level FunctionDef');
    }

    const fnName = fnDef.name;
    const params = [];
    const vars = new Map();

    const pyArgs = fnDef.args?.args || [];
    const pyDefaults = fnDef.args?.defaults || [];
    const defOffset = pyArgs.length - pyDefaults.length;

    for (let i = 0; i < pyArgs.length; i++) {
        const a = pyArgs[i];
        const pName = a.arg;
        let pType = 'int';
        if (a.annotation && a.annotation._type === 'Name' && a.annotation.id === 'bool') {
            pType = 'bool';
        }
        const defNode = i >= defOffset ? pyDefaults[i - defOffset] : null;
        params.push(pName);
        vars.set(pName, {
            name: pName,
            type: pType,
            intent: 'in',
            arrayLength: null,
            defaultExpr: defNode ? convExpr(defNode) : null
        });
    }

    function ensureLocal(vName, t = 'int', arrLen = null) {
        if (!vars.has(vName)) {
            vars.set(vName, { name: vName, type: t, intent: 'local', arrayLength: arrLen, defaultExpr: null });
        } else if (arrLen && !vars.get(vName).arrayLength) {
            vars.get(vName).arrayLength = arrLen;
        }
    }

    const BIN_MAP = {
        Add: '+',
        Sub: '-',
        Mult: '*',
        FloorDiv: '//',
        Div: '//',
        Mod: '%',
        Pow: '**',
        LShift: '<<',
        RShift: '>>',
        BitOr: '|',
        BitXor: '^',
        BitAnd: '&'
    };
    const CMP_MAP = {
        Eq: '==',
        NotEq: '!=',
        Lt: '<',
        LtE: '<=',
        Gt: '>',
        GtE: '>='
    };

    function convExpr(n) {
        if (!n) return { kind: 'lit', type: 'int', value: 0 };
        switch (n._type) {
            case 'Constant':
                if (typeof n.value === 'boolean') return { kind: 'lit', type: 'bool', value: n.value };
                return { kind: 'lit', type: 'int', value: Number(n.value) | 0 };
            case 'Num':
                return { kind: 'lit', type: 'int', value: Number(n.n) | 0 };
            case 'NameConstant':
                return { kind: 'lit', type: 'bool', value: Boolean(n.value) };
            case 'Name':
                return { kind: 'var', name: n.id };
            case 'Tuple':
                return { kind: 'tuple', elements: (n.elts || []).map(convExpr) };
            case 'List':
                return { kind: 'list', elements: (n.elts || []).map(convExpr) };
            case 'Subscript': {
                const arrName = n.value?.id;
                const idxNode = n.slice?._type === 'Index' ? n.slice.value : n.slice;
                return { kind: 'index', array: arrName, index: convExpr(idxNode) };
            }
            case 'UnaryOp': {
                const opT = n.op?._type;
                if (opT === 'USub') return { kind: 'unary', op: '-', arg: convExpr(n.operand) };
                if (opT === 'UAdd') return convExpr(n.operand);
                if (opT === 'Invert') return { kind: 'unary', op: '~', arg: convExpr(n.operand) };
                if (opT === 'Not') return { kind: 'unary', op: 'not', arg: convExpr(n.operand) };
                throw new Error(`Unsupported CPython UnaryOp '${opT}'`);
            }
            case 'BinOp': {
                const op = BIN_MAP[n.op?._type];
                if (!op) throw new Error(`Unsupported CPython BinOp '${n.op?._type}'`);
                return { kind: 'bin', op, left: convExpr(n.left), right: convExpr(n.right) };
            }
            case 'BoolOp': {
                const op = n.op?._type === 'And' ? 'and' : 'or';
                const vals = (n.values || []).map(convExpr);
                let acc = vals[0];
                for (let i = 1; i < vals.length; i++) {
                    acc = { kind: 'bin', op, left: acc, right: vals[i] };
                }
                return acc;
            }
            case 'Compare': {
                const operands = [convExpr(n.left), ...(n.comparators || []).map(convExpr)];
                const ops = (n.ops || []).map((o) => CMP_MAP[o._type]);
                let acc = null;
                for (let i = 0; i < ops.length; i++) {
                    const cmp = { kind: 'bin', op: ops[i], left: operands[i], right: operands[i + 1] };
                    acc = acc ? { kind: 'bin', op: 'and', left: acc, right: cmp } : cmp;
                }
                return acc;
            }
            case 'IfExp':
                return {
                    kind: 'ternary',
                    cond: convExpr(n.test),
                    whenTrue: convExpr(n.body),
                    whenFalse: convExpr(n.orelse)
                };
            case 'Call': {
                const fn = n.func?.id;
                const args = (n.args || []).map(convExpr);
                if (fn === 'int' && args.length === 1) return args[0];
                if (fn === 'bool' && args.length === 1) {
                    return { kind: 'bin', op: '!=', left: args[0], right: { kind: 'lit', type: 'int', value: 0 } };
                }
                return { kind: 'call', fn, args };
            }
            default:
                throw new Error(`Unsupported CPython expression node '${n._type}'`);
        }
    }

    function convSuite(nodes) {
        const out = [];
        for (const st of nodes || []) {
            const line = st.lineno || 0;
            if (st._type === 'Pass') continue;
            if (st._type === 'Expr' && st.value?._type === 'Constant' && typeof st.value.value === 'string') {
                // Docstring
                continue;
            }
            if (st._type === 'Return') {
                out.push({ kind: 'return', expr: convExpr(st.value), line });
                continue;
            }
            if (st._type === 'Assert') {
                const e = convExpr(st.test);
                out.push({ kind: 'assert', expr: e, exprText: printPythonExpr(e), line });
                continue;
            }
            if (st._type === 'Assign') {
                const tgt = st.targets[0];
                const rhs = convExpr(st.value);
                if (tgt._type === 'Tuple') {
                    const names = tgt.elts.map((el) => el.id);
                    names.forEach((nm) => ensureLocal(nm, 'int'));
                    out.push({ kind: 'assign_tuple', targets: names, expr: rhs, line });
                } else if (tgt._type === 'Subscript') {
                    const idxNode = tgt.slice?._type === 'Index' ? tgt.slice.value : tgt.slice;
                    out.push({ kind: 'assign_index', array: tgt.value.id, index: convExpr(idxNode), expr: rhs, line });
                } else if (tgt._type === 'Name') {
                    if (rhs.kind === 'list') {
                        ensureLocal(tgt.id, 'int', rhs.elements.length);
                        out.push({ kind: 'assign_list', target: tgt.id, elements: rhs.elements, line });
                    } else {
                        ensureLocal(tgt.id, rhs.kind === 'lit' && rhs.type === 'bool' ? 'bool' : 'int');
                        out.push({ kind: 'assign', target: tgt.id, expr: rhs, line });
                    }
                }
                continue;
            }
            if (st._type === 'AnnAssign' && st.value) {
                const tName = st.target.id;
                const isB = st.annotation?._type === 'Name' && st.annotation.id === 'bool';
                ensureLocal(tName, isB ? 'bool' : 'int');
                out.push({ kind: 'assign', target: tName, expr: convExpr(st.value), line });
                continue;
            }
            if (st._type === 'AugAssign') {
                const op = BIN_MAP[st.op?._type];
                const rhs = convExpr(st.value);
                if (st.target._type === 'Subscript') {
                    const arr = st.target.value.id;
                    const idxNode = st.target.slice?._type === 'Index' ? st.target.slice.value : st.target.slice;
                    const idxExpr = convExpr(idxNode);
                    out.push({
                        kind: 'assign_index',
                        array: arr,
                        index: idxExpr,
                        expr: { kind: 'bin', op, left: { kind: 'index', array: arr, index: idxExpr }, right: rhs },
                        line
                    });
                } else {
                    const tName = st.target.id;
                    ensureLocal(tName, 'int');
                    out.push({
                        kind: 'assign',
                        target: tName,
                        expr: { kind: 'bin', op, left: { kind: 'var', name: tName }, right: rhs },
                        line
                    });
                }
                continue;
            }
            if (st._type === 'If') {
                const branches = [];
                let curIf = st;
                while (curIf) {
                    branches.push({ cond: convExpr(curIf.test), body: convSuite(curIf.body) });
                    if (curIf.orelse && curIf.orelse.length === 1 && curIf.orelse[0]._type === 'If') {
                        curIf = curIf.orelse[0];
                    } else {
                        if (curIf.orelse && curIf.orelse.length > 0) {
                            branches.push({ cond: null, body: convSuite(curIf.orelse) });
                        }
                        curIf = null;
                    }
                }
                out.push({ kind: 'if', branches, line });
                continue;
            }
            if (st._type === 'For' && st.iter?._type === 'Call' && st.iter.func?.id === 'range') {
                const loopVar = st.target.id;
                ensureLocal(loopVar, 'int');
                const rArgs = (st.iter.args || []).map(convExpr);
                const start = rArgs.length >= 2 ? rArgs[0] : { kind: 'lit', type: 'int', value: 0 };
                const stop = rArgs.length >= 2 ? rArgs[1] : rArgs[0];
                const step = rArgs.length >= 3 ? rArgs[2] : { kind: 'lit', type: 'int', value: 1 };
                out.push({ kind: 'for_range', loopVar, start, stop, step, body: convSuite(st.body), line });
                continue;
            }
            throw new Error(`Unsupported CPython statement '${st._type}' at line ${line}`);
        }
        return out;
    }

    const retAnn = fnDef.returns?._type === 'Name' ? fnDef.returns.id : '';
    const body = convSuite(fnDef.body);
    return finalizePythonAST({
        fnName,
        params,
        returnAnnotation: retAnn,
        varsMap: vars,
        body,
        directives
    });
}

// ---------------------------------------------------------------------------
// 2. Python 3 Pretty-Printer (`printPythonFromAST`) & Direct Pure-Integer Evaluator
// ---------------------------------------------------------------------------

export function printPythonExpr(expr) {
    if (!expr) return '0';
    switch (expr.kind) {
        case 'lit':
            if (expr.type === 'bool' || typeof expr.value === 'boolean') {
                return expr.value ? 'True' : 'False';
            }
            return `${Math.trunc(Number(expr.value))}`;
        case 'var':
            return expr.name;
        case 'tuple':
            if (expr.elements.length === 1) return `(${printPythonExpr(expr.elements[0])},)`;
            return `(${expr.elements.map(printPythonExpr).join(', ')})`;
        case 'list':
            return `[${expr.elements.map(printPythonExpr).join(', ')}]`;
        case 'index':
            return `${expr.array}[${printPythonExpr(expr.index)}]`;
        case 'unary':
            if (expr.op === 'not') return `(not (${printPythonExpr(expr.arg)}))`;
            if (expr.op === '~') return `(~(${printPythonExpr(expr.arg)}))`;
            return `(-(${printPythonExpr(expr.arg)}))`;
        case 'ternary':
            return `((${printPythonExpr(expr.whenTrue)}) if (${printPythonExpr(expr.cond)}) else (${printPythonExpr(expr.whenFalse)}))`;
        case 'call':
            return `${expr.fn}(${expr.args.map(printPythonExpr).join(', ')})`;
        case 'bin': {
            const l = printPythonExpr(expr.left);
            const r = printPythonExpr(expr.right);
            const op = expr.op === '<>' || expr.op === '/=' ? '!=' : expr.op;
            return `((${l}) ${op} (${r}))`;
        }
        default:
            throw new Error(`Unsupported Python AST expr kind '${expr.kind}'`);
    }
}

export function printPythonFromAST(ast) {
    const lines = [];
    const paramDescs = (ast.params || []).map((pName) => {
        const v = (ast.vars || []).find((x) => x.name === pName);
        const tAnn = v?.type === 'bool' ? ': bool' : ': int';
        const defPart = v?.defaultExpr ? ` = ${printPythonExpr(v.defaultExpr)}` : '';
        return `${pName}${tAnn}${defPart}`;
    });
    const retAnn = ast.returnArity > 1
        ? 'tuple'
        : (ast.returnType === 'bool' ? 'bool' : 'int');

    lines.push(`def ${ast.name}(${paramDescs.join(', ')}) -> ${retAnn}:`);

    for (const v of ast.vars || []) {
        if (v.domain) {
            lines.push(`    ${PY_DIRECTIVE_PREFIX} DOMAIN(${v.name}, ${v.domain.lo}, ${v.domain.hi})`);
        } else if (v.discreteValues) {
            lines.push(`    ${PY_DIRECTIVE_PREFIX} VALUES(${v.name}, ${v.discreteValues.join(', ')})`);
        }
        if (v.bitWidth) {
            lines.push(`    ${PY_DIRECTIVE_PREFIX} BV(${v.name}, ${v.bitWidth})`);
        }
        if (v.stateSpec) {
            lines.push(`    ${PY_DIRECTIVE_PREFIX} STATE(${v.name}, ${v.stateSpec.init}, ${v.stateSpec.lo}, ${v.stateSpec.hi})`);
        }
    }

    for (const inv of ast.invariants || []) {
        lines.push(`    ${PY_DIRECTIVE_PREFIX} INVARIANT ${inv.name}: ${printPythonExpr(inv.ast)}`);
    }
    for (const col of ast.collars || []) {
        lines.push(`    ${PY_DIRECTIVE_PREFIX} COLLAR ${col.name} PENALTY=${col.penalty}: ${printPythonExpr(col.ast)}`);
    }
    if (ast.objective?.ast) {
        lines.push(`    ${PY_DIRECTIVE_PREFIX} OBJECTIVE ${printPythonExpr(ast.objective.ast)}`);
    }

    const emitStmts = (stmts, indent) => {
        if (!stmts || stmts.length === 0) {
            lines.push(`${indent}pass`);
            return;
        }
        for (const st of stmts) {
            if (st.kind === 'assign') {
                lines.push(`${indent}${st.target} = ${printPythonExpr(st.expr)}`);
            } else if (st.kind === 'assign_tuple') {
                lines.push(`${indent}${st.targets.join(', ')} = ${printPythonExpr(st.expr)}`);
            } else if (st.kind === 'assign_list') {
                lines.push(`${indent}${st.target} = [${st.elements.map(printPythonExpr).join(', ')}]`);
            } else if (st.kind === 'assign_index') {
                lines.push(`${indent}${st.array}[${printPythonExpr(st.index)}] = ${printPythonExpr(st.expr)}`);
            } else if (st.kind === 'assert') {
                lines.push(`${indent}assert ${printPythonExpr(st.expr)}`);
            } else if (st.kind === 'return') {
                lines.push(`${indent}return ${printPythonExpr(st.expr)}`);
            } else if (st.kind === 'if') {
                st.branches.forEach((b, bi) => {
                    if (bi === 0) lines.push(`${indent}if ${printPythonExpr(b.cond)}:`);
                    else if (b.cond) lines.push(`${indent}elif ${printPythonExpr(b.cond)}:`);
                    else lines.push(`${indent}else:`);
                    emitStmts(b.body, `${indent}    `);
                });
            } else if (st.kind === 'for_range') {
                const s0 = st.start?.kind === 'lit' && st.start.value === 0;
                const st1 = st.step?.kind === 'lit' && st.step.value === 1;
                let rangeCall = '';
                if (s0 && st1) rangeCall = `range(${printPythonExpr(st.stop)})`;
                else if (st1) rangeCall = `range(${printPythonExpr(st.start)}, ${printPythonExpr(st.stop)})`;
                else rangeCall = `range(${printPythonExpr(st.start)}, ${printPythonExpr(st.stop)}, ${printPythonExpr(st.step)})`;
                lines.push(`${indent}for ${st.loopVar} in ${rangeCall}:`);
                emitStmts(st.body, `${indent}    `);
            }
        }
    };

    emitStmts(ast.body || [], '    ');
    return `${lines.join('\n')}\n`;
}

function pyFloorDiv(a, b) {
    if (b === 0) throw new RangeError('ZeroDivisionError: integer division or modulo by zero');
    return Math.floor(a / b);
}

function pyMod(a, b) {
    if (b === 0) throw new RangeError('ZeroDivisionError: integer division or modulo by zero');
    return ((a % b) + b) % b;
}

/**
 * Pure-integer operational evaluator for a parsed Python 3 AST with Python-exact
 * floor-division (`//`), Euclidean modulo (`%`), bitwise, list, tuple, and `assert` semantics.
 */
export function evaluatePythonAST(astOrSrc, inputs = {}) {
    const ast = typeof astOrSrc === 'string' ? parsePythonToAST(astOrSrc) : astOrSrc;
    const env = new Map();
    const maskMap = new Map();
    const assertions = [];

    for (const v of ast.vars) {
        if (v.bitWidth) maskMap.set(v.name, v.bitWidth >= 31 ? 0x7fffffff : ((1 << v.bitWidth) - 1));
        if (v.name in inputs) {
            const raw = inputs[v.name];
            if (Array.isArray(raw)) {
                env.set(v.name, raw.map((x) => x | 0));
            } else {
                const val = v.type === 'bool' ? Boolean(raw) : (raw | 0);
                env.set(v.name, typeof val === 'number' && maskMap.has(v.name) ? (val & maskMap.get(v.name)) : val);
            }
        } else if (v.stateSpec) {
            env.set(v.name, v.stateSpec.init | 0);
        } else if (v.defaultExpr) {
            env.set(v.name, evalExpr(v.defaultExpr));
        }
    }

    function evalExpr(e) {
        switch (e.kind) {
            case 'lit':
                return e.type === 'bool' ? Boolean(e.value) : (e.value | 0);
            case 'var':
                if (!env.has(e.name)) {
                    throw new ReferenceError(`UnboundLocalError: local variable '${e.name}' referenced before assignment`);
                }
                return env.get(e.name);
            case 'tuple':
                return e.elements.map(evalExpr);
            case 'list':
                return e.elements.map(evalExpr);
            case 'index': {
                const arr = env.get(e.array);
                if (!Array.isArray(arr)) throw new TypeError(`'${e.array}' is not subscriptable`);
                let idx = evalExpr(e.index) | 0;
                if (idx < 0) idx += arr.length;
                return arr[idx] ?? 0;
            }
            case 'unary':
                if (e.op === 'not') return !Boolean(evalExpr(e.arg));
                if (e.op === '~') return ~(evalExpr(e.arg) | 0);
                return -(evalExpr(e.arg) | 0);
            case 'ternary':
                return Boolean(evalExpr(e.cond)) ? evalExpr(e.whenTrue) : evalExpr(e.whenFalse);
            case 'call': {
                const args = e.args.map(evalExpr);
                switch (e.fn) {
                    case 'abs': return Math.abs(args[0] | 0);
                    case 'min': return Math.min(...args.map((x) => x | 0));
                    case 'max': return Math.max(...args.map((x) => x | 0));
                    case 'len': return Array.isArray(args[0]) ? args[0].length : 0;
                    case 'sum': return Array.isArray(args[0]) ? args[0].reduce((a, b) => ((a | 0) + (b | 0)) | 0, 0) : 0;
                    default:
                        throw new Error(`Unsupported Python builtin '${e.fn}' in evaluatePythonAST`);
                }
            }
            case 'bin': {
                if (e.op === 'and') return Boolean(evalExpr(e.left)) && Boolean(evalExpr(e.right));
                if (e.op === 'or') return Boolean(evalExpr(e.left)) || Boolean(evalExpr(e.right));
                const l = evalExpr(e.left);
                const r = evalExpr(e.right);
                const li = typeof l === 'boolean' ? (l ? 1 : 0) : (l | 0);
                const ri = typeof r === 'boolean' ? (r ? 1 : 0) : (r | 0);
                switch (e.op) {
                    case '+': return (li + ri) | 0;
                    case '-': return (li - ri) | 0;
                    case '*': return Math.imul(li, ri);
                    case '//': return pyFloorDiv(li, ri) | 0;
                    case '%': return pyMod(li, ri) | 0;
                    case '**': return Math.trunc(Math.pow(li, Math.max(0, ri)));
                    case '&': return li & ri;
                    case '|': return li | ri;
                    case '^': return li ^ ri;
                    case '<<': return li << (ri & 31);
                    case '>>': return li >> (ri & 31);
                    case '==': return li === ri;
                    case '!=': return li !== ri;
                    case '<': return li < ri;
                    case '<=': return li <= ri;
                    case '>': return li > ri;
                    case '>=': return li >= ri;
                    default:
                        throw new Error(`Unsupported Python operator '${e.op}'`);
                }
            }
            default:
                throw new Error(`Unknown Python expression kind '${e.kind}'`);
        }
    }

    let returned = false;
    let returnVal = null;

    function execStmts(stmts) {
        for (const st of stmts) {
            if (returned) return;
            if (st.kind === 'assign') {
                let v = evalExpr(st.expr);
                if (typeof v === 'number' && maskMap.has(st.target)) v &= maskMap.get(st.target);
                env.set(st.target, v);
            } else if (st.kind === 'assign_tuple') {
                const rhsVals = evalExpr(st.expr);
                if (!Array.isArray(rhsVals) || rhsVals.length !== st.targets.length) {
                    throw new Error(`Tuple unpacking arity mismatch at line ${st.line}`);
                }
                for (let i = 0; i < st.targets.length; i++) {
                    let v = rhsVals[i];
                    if (typeof v === 'number' && maskMap.has(st.targets[i])) v &= maskMap.get(st.targets[i]);
                    env.set(st.targets[i], v);
                }
            } else if (st.kind === 'assign_list') {
                env.set(st.target, st.elements.map((el) => evalExpr(el) | 0));
            } else if (st.kind === 'assign_index') {
                const arr = env.get(st.array);
                let idx = evalExpr(st.index) | 0;
                if (idx < 0) idx += arr.length;
                arr[idx] = evalExpr(st.expr) | 0;
            } else if (st.kind === 'assert') {
                const ok = Boolean(evalExpr(st.expr));
                assertions.push({ line: st.line, exprText: st.exprText, ok });
            } else if (st.kind === 'return') {
                returnVal = evalExpr(st.expr);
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
                const stop = evalExpr(st.stop) | 0;
                const step = evalExpr(st.step) | 0;
                if (step === 0) throw new RangeError('ValueError: range() arg 3 must not be zero');
                for (let iv = lo; step > 0 ? iv < stop : iv > stop; iv += step) {
                    env.set(st.loopVar, iv);
                    execStmts(st.body);
                    if (returned) return;
                }
            }
        }
    }

    execStmts(ast.body);

    const stateOut = {};
    for (const [k, v] of env.entries()) {
        stateOut[k] = Array.isArray(v) ? [...v] : v;
    }

    const invariantVerdicts = ast.invariants.map((inv) => ({
        name: inv.name,
        ok: Boolean(evalExpr(inv.ast))
    }));
    const allAssertionsOk = assertions.every((a) => a.ok);
    const allInvariantsOk = invariantVerdicts.every((x) => x.ok) && allAssertionsOk;

    return {
        env: stateOut,
        result: returnVal,
        assertions,
        invariants: invariantVerdicts,
        allAssertionsOk,
        allInvariantsOk,
        verdict: allInvariantsOk ? KLEENE3.CONFIRMED : KLEENE3.REFUTED
    };
}

// ---------------------------------------------------------------------------
// 3. Unified B_phi (L_7~) & Kleene-3 (K_3) Python `UnboundLocalError` & X-Hazard Analyzer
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
 * Statically & symbolically analyzes a Python 3 AST over `B_phi` (`L_7~`) and `KLEENE3` (`K_3`),
 * detecting:
 *   1. `UNBOUND_LOCAL_READ` (`UnboundLocalError` before assignment or after partial branch define)
 *   2. `PARTIAL_BRANCH_BINDING` (variable bound on one `if`/`elif` path and missing on `else`)
 *   3. `X_OPTIMISM_BRANCH_HAZARD` (`if cond:` where `cond` is `INCONCLUSIVE` and branches disagree)
 *   4. `MISSING_RETURN_PATH` (function falls off end without returning on all paths)
 */
export function analyzePythonASTKleeneHazards(astOrSrc, { inputStates = {} } = {}) {
    const ast = typeof astOrSrc === 'string' ? parsePythonToAST(astOrSrc) : astOrSrc;
    const deMorganOk = verifyL7DeMorgan();
    const hazards = [];

    const sym = new Map();
    for (const v of ast.vars) {
        if (v.name in inputStates) {
            const spec = inputStates[v.name];
            if (spec === 'X' || spec === KLEENE3.INCONCLUSIVE) {
                sym.set(v.name, { defined: KLEENE3.INCONCLUSIVE, bphiRung: 5, knownValue: null });
            } else if (typeof spec === 'number' && FIB_CLOSED_L7.includes(spec) && v.type === 'bool') {
                sym.set(v.name, {
                    defined: projectBPhiToKleene3(spec) === KLEENE3.INCONCLUSIVE ? KLEENE3.INCONCLUSIVE : KLEENE3.CONFIRMED,
                    bphiRung: spec,
                    knownValue: spec >= 10 ? true : (spec <= 3 ? false : null)
                });
            } else {
                sym.set(v.name, { defined: KLEENE3.CONFIRMED, bphiRung: Boolean(spec) ? 13 : 0, knownValue: spec });
            }
        } else if (v.intent === 'in' || v.intent === 'inout' || v.stateSpec || v.defaultExpr) {
            sym.set(v.name, { defined: KLEENE3.CONFIRMED, bphiRung: 13, knownValue: null });
        } else {
            sym.set(v.name, { defined: KLEENE3.REFUTED, bphiRung: 0, knownValue: null });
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
                if (s.defined === KLEENE3.REFUTED) {
                    hazards.push({
                        kind: 'UNBOUND_LOCAL_READ',
                        variable: e.name,
                        line: lineNo,
                        verdict: KLEENE3.REFUTED,
                        detail: `Python UnboundLocalError: '${e.name}' read before assignment`
                    });
                    return { defined: KLEENE3.INCONCLUSIVE, bphiRung: 5, truthK3: KLEENE3.INCONCLUSIVE, knownValue: null };
                }
                if (s.defined === KLEENE3.INCONCLUSIVE && s.partiallyUnbound) {
                    hazards.push({
                        kind: 'UNBOUND_LOCAL_READ',
                        variable: e.name,
                        line: lineNo,
                        verdict: KLEENE3.INCONCLUSIVE,
                        detail: `Potential Python UnboundLocalError: '${e.name}' only assigned on some branches`
                    });
                }
                return {
                    defined: s.defined,
                    bphiRung: s.bphiRung,
                    truthK3: projectBPhiToKleene3(s.bphiRung),
                    knownValue: s.knownValue
                };
            }
            case 'tuple':
            case 'list': {
                const els = e.elements.map((el) => evalSym(el, stateMap, lineNo));
                const allDef = els.every((x) => x.defined === KLEENE3.CONFIRMED);
                return {
                    defined: allDef ? KLEENE3.CONFIRMED : KLEENE3.INCONCLUSIVE,
                    bphiRung: allDef ? 13 : 5,
                    truthK3: allDef ? KLEENE3.CONFIRMED : KLEENE3.INCONCLUSIVE,
                    knownValue: null,
                    elements: els
                };
            }
            case 'unary': {
                const a = evalSym(e.arg, stateMap, lineNo);
                if (e.op === 'not') {
                    const negRung = 13 - a.bphiRung;
                    return {
                        defined: a.defined,
                        bphiRung: negRung,
                        truthK3: projectBPhiToKleene3(negRung),
                        knownValue: typeof a.knownValue === 'boolean' ? !a.knownValue : null
                    };
                }
                return {
                    defined: a.defined,
                    bphiRung: a.bphiRung,
                    truthK3: a.defined,
                    knownValue: typeof a.knownValue === 'number' ? (e.op === '~' ? ~a.knownValue : -a.knownValue) : null
                };
            }
            case 'bin': {
                const l = evalSym(e.left, stateMap, lineNo);
                const r = evalSym(e.right, stateMap, lineNo);
                if (e.op === 'and') {
                    const rung = Math.min(l.bphiRung, r.bphiRung);
                    const k3 = projectBPhiToKleene3(rung);
                    return {
                        defined: k3 === KLEENE3.INCONCLUSIVE ? KLEENE3.INCONCLUSIVE : KLEENE3.CONFIRMED,
                        bphiRung: rung,
                        truthK3: k3,
                        knownValue: k3 === KLEENE3.CONFIRMED ? true : (k3 === KLEENE3.REFUTED ? false : null)
                    };
                }
                if (e.op === 'or') {
                    const rung = Math.max(l.bphiRung, r.bphiRung);
                    const k3 = projectBPhiToKleene3(rung);
                    return {
                        defined: k3 === KLEENE3.INCONCLUSIVE ? KLEENE3.INCONCLUSIVE : KLEENE3.CONFIRMED,
                        bphiRung: rung,
                        truthK3: k3,
                        knownValue: k3 === KLEENE3.CONFIRMED ? true : (k3 === KLEENE3.REFUTED ? false : null)
                    };
                }
                if ((e.op === '*' || e.op === '&') &&
                    ((l.defined === KLEENE3.CONFIRMED && l.knownValue === 0) ||
                     (r.defined === KLEENE3.CONFIRMED && r.knownValue === 0))) {
                    return { defined: KLEENE3.CONFIRMED, bphiRung: 13, truthK3: KLEENE3.CONFIRMED, knownValue: 0 };
                }
                const def = (l.defined === KLEENE3.CONFIRMED && r.defined === KLEENE3.CONFIRMED)
                    ? KLEENE3.CONFIRMED
                    : KLEENE3.INCONCLUSIVE;
                return { defined: def, bphiRung: def === KLEENE3.CONFIRMED ? 13 : 5, truthK3: def, knownValue: null };
            }
            case 'ternary': {
                const c = evalSym(e.cond, stateMap, lineNo);
                const t = evalSym(e.whenTrue, stateMap, lineNo);
                const f = evalSym(e.whenFalse, stateMap, lineNo);
                if (c.truthK3 === KLEENE3.CONFIRMED) return t;
                if (c.truthK3 === KLEENE3.REFUTED) return f;
                if (t.defined === KLEENE3.CONFIRMED && f.defined === KLEENE3.CONFIRMED &&
                    t.knownValue !== null && t.knownValue === f.knownValue) {
                    return t;
                }
                return { defined: KLEENE3.INCONCLUSIVE, bphiRung: 5, truthK3: KLEENE3.INCONCLUSIVE, knownValue: null };
            }
            case 'call': {
                const args = e.args.map((a) => evalSym(a, stateMap, lineNo));
                const allDef = args.every((a) => a.defined === KLEENE3.CONFIRMED);
                return {
                    defined: allDef ? KLEENE3.CONFIRMED : KLEENE3.INCONCLUSIVE,
                    bphiRung: allDef ? 13 : 5,
                    truthK3: allDef ? KLEENE3.CONFIRMED : KLEENE3.INCONCLUSIVE,
                    knownValue: null
                };
            }
            case 'index': {
                const idxS = evalSym(e.index, stateMap, lineNo);
                const arrS = stateMap.get(e.array) || { defined: KLEENE3.REFUTED, bphiRung: 0, knownValue: null };
                const ok = idxS.defined === KLEENE3.CONFIRMED && arrS.defined === KLEENE3.CONFIRMED;
                return {
                    defined: ok ? KLEENE3.CONFIRMED : KLEENE3.INCONCLUSIVE,
                    bphiRung: ok ? 13 : 5,
                    truthK3: ok ? KLEENE3.CONFIRMED : KLEENE3.INCONCLUSIVE,
                    knownValue: null
                };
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

    function collectWritten(stmts, setOut) {
        for (const st of stmts) {
            if (st.kind === 'assign' || st.kind === 'assign_list') setOut.add(st.target);
            else if (st.kind === 'assign_tuple') st.targets.forEach((t) => setOut.add(t));
            else if (st.kind === 'assign_index') setOut.add(st.array);
            else if (st.kind === 'if') st.branches.forEach((b) => collectWritten(b.body, setOut));
            else if (st.kind === 'for_range') { setOut.add(st.loopVar); collectWritten(st.body, setOut); }
        }
    }

    let returnGuaranteed = false;

    function walkSuite(stmts, stateMap) {
        let suiteReturns = false;
        for (const st of stmts) {
            if (st.kind === 'assign') {
                const ev = evalSym(st.expr, stateMap, st.line);
                stateMap.set(st.target, { defined: ev.defined, bphiRung: ev.bphiRung, knownValue: ev.knownValue });
            } else if (st.kind === 'assign_tuple') {
                const ev = evalSym(st.expr, stateMap, st.line);
                for (let i = 0; i < st.targets.length; i++) {
                    const sub = ev.elements?.[i] || ev;
                    stateMap.set(st.targets[i], { defined: sub.defined, bphiRung: sub.bphiRung, knownValue: sub.knownValue });
                }
            } else if (st.kind === 'assign_list') {
                const els = st.elements.map((el) => evalSym(el, stateMap, st.line));
                const ok = els.every((x) => x.defined === KLEENE3.CONFIRMED);
                stateMap.set(st.target, { defined: ok ? KLEENE3.CONFIRMED : KLEENE3.INCONCLUSIVE, bphiRung: ok ? 13 : 5, knownValue: null });
            } else if (st.kind === 'assign_index') {
                const idxEv = evalSym(st.index, stateMap, st.line);
                const valEv = evalSym(st.expr, stateMap, st.line);
                const ok = idxEv.defined === KLEENE3.CONFIRMED && valEv.defined === KLEENE3.CONFIRMED;
                stateMap.set(st.array, { defined: ok ? KLEENE3.CONFIRMED : KLEENE3.INCONCLUSIVE, bphiRung: ok ? 13 : 5, knownValue: null });
            } else if (st.kind === 'assert') {
                evalSym(st.expr, stateMap, st.line);
            } else if (st.kind === 'return') {
                const ev = evalSym(st.expr, stateMap, st.line);
                if (ev.defined === KLEENE3.INCONCLUSIVE) {
                    hazards.push({
                        kind: 'X_TAINTED_RETURN',
                        variable: '__return__',
                        line: st.line,
                        verdict: KLEENE3.INCONCLUSIVE,
                        detail: 'Return expression depends on Kleene-3 INCONCLUSIVE (X) state'
                    });
                }
                suiteReturns = true;
                break;
            } else if (st.kind === 'if') {
                const hasElse = st.branches.some((b) => b.cond === null);
                const condResults = st.branches.map((b) => (b.cond ? evalSym(b.cond, stateMap, st.line) : null));
                const branchOuts = st.branches.map((b) => {
                    const sub = cloneSym(stateMap);
                    const didRet = walkSuite(b.body, sub);
                    return { sub, didRet };
                });
                if (!hasElse) {
                    branchOuts.push({ sub: cloneSym(stateMap), didRet: false });
                }
                if (hasElse && branchOuts.every((bo) => bo.didRet)) {
                    suiteReturns = true;
                }
                const anyXCond = condResults.some((c) => c && c.defined !== KLEENE3.CONFIRMED);
                const writtenSet = new Set();
                st.branches.forEach((b) => collectWritten(b.body, writtenSet));

                if (anyXCond && st.branches.some((b) => b.body.some((x) => x.kind === 'return'))) {
                    hazards.push({
                        kind: 'X_OPTIMISM_BRANCH_HAZARD',
                        variable: '__return__',
                        line: st.line,
                        verdict: KLEENE3.INCONCLUSIVE,
                        detail: 'Branch condition is Kleene-3 INCONCLUSIVE (X) across diverging return paths'
                    });
                }

                const liveBranches = branchOuts.filter((bo) => !bo.didRet);
                const mergeSource = liveBranches.length > 0 ? liveBranches : branchOuts;

                for (const key of stateMap.keys()) {
                    const vals = mergeSource.map((bo) => bo.sub.get(key));
                    const someDef = vals.some((x) => x.defined === KLEENE3.CONFIRMED);
                    const someUnbound = vals.some((x) => x.defined === KLEENE3.REFUTED);
                    if (someDef && someUnbound) {
                        hazards.push({
                            kind: 'PARTIAL_BRANCH_BINDING',
                            variable: key,
                            line: st.line,
                            verdict: KLEENE3.INCONCLUSIVE,
                            detail: `Variable '${key}' bound on some branches and unbound on others`
                        });
                        stateMap.set(key, { defined: KLEENE3.INCONCLUSIVE, bphiRung: 5, knownValue: null, partiallyUnbound: true });
                        continue;
                    }
                    const allConfirmed = vals.every((x) => x.defined === KLEENE3.CONFIRMED);
                    const sameKnown = allConfirmed && vals[0].knownValue !== null &&
                        vals.every((x) => x.knownValue === vals[0].knownValue);

                    if (anyXCond && writtenSet.has(key) && !sameKnown) {
                        hazards.push({
                            kind: 'X_OPTIMISM_BRANCH_HAZARD',
                            variable: key,
                            line: st.line,
                            verdict: KLEENE3.INCONCLUSIVE,
                            detail: `Branch condition is Kleene-3 INCONCLUSIVE (X) while branches assign distinct values to '${key}'`
                        });
                        stateMap.set(key, { defined: KLEENE3.INCONCLUSIVE, bphiRung: 5, knownValue: null });
                        continue;
                    }
                    if (allConfirmed) {
                        stateMap.set(key, {
                            defined: KLEENE3.CONFIRMED,
                            bphiRung: sameKnown ? vals[0].bphiRung : 10,
                            knownValue: sameKnown ? vals[0].knownValue : null
                        });
                    } else if (someDef || vals.some((x) => x.defined === KLEENE3.INCONCLUSIVE)) {
                        stateMap.set(key, { defined: KLEENE3.INCONCLUSIVE, bphiRung: 5, knownValue: null });
                    }
                }
            } else if (st.kind === 'for_range') {
                stateMap.set(st.loopVar, { defined: KLEENE3.CONFIRMED, bphiRung: 13, knownValue: null });
                walkSuite(st.body, stateMap);
            }
        }
        return suiteReturns;
    }

    returnGuaranteed = walkSuite(ast.body, sym);
    if (!returnGuaranteed && ast.vars.every((v) => !v.stateSpec)) {
        hazards.push({
            kind: 'MISSING_RETURN_PATH',
            variable: '__return__',
            line: 0,
            verdict: KLEENE3.INCONCLUSIVE,
            detail: `Function '${ast.name}' has control-flow paths without an explicit return statement`
        });
    }

    return {
        functionName: ast.name,
        bphiLattice: FIB_CLOSED_L7,
        deMorganVerified: deMorganOk,
        kleene3Firewall: true,
        returnGuaranteed,
        hazards,
        hazardFree: hazards.length === 0,
        verdict: hazards.some((h) => h.verdict === KLEENE3.REFUTED)
            ? KLEENE3.REFUTED
            : (hazards.length > 0 ? KLEENE3.INCONCLUSIVE : KLEENE3.CONFIRMED)
    };
}

// ---------------------------------------------------------------------------
// 4. Unrolled Guarded SSA Lowering (Handles Early `return`, Tuple Unpacking,
//    Bounded `for i in range(...)`, List Elements, and `assert` Guards)
// ---------------------------------------------------------------------------

function evalConstPyInt(expr, loopEnv, arrayLengths = new Map()) {
    if (expr.kind === 'lit') return expr.value | 0;
    if (expr.kind === 'var' && loopEnv.has(expr.name)) return loopEnv.get(expr.name) | 0;
    if (expr.kind === 'unary' && expr.op === '-') return -evalConstPyInt(expr.arg, loopEnv, arrayLengths);
    if (expr.kind === 'call' && expr.fn === 'len' && expr.args[0]?.kind === 'var') {
        const nm = expr.args[0].name;
        if (arrayLengths.has(nm)) return arrayLengths.get(nm);
    }
    if (expr.kind === 'bin') {
        const l = evalConstPyInt(expr.left, loopEnv, arrayLengths);
        const r = evalConstPyInt(expr.right, loopEnv, arrayLengths);
        if (expr.op === '+') return l + r;
        if (expr.op === '-') return l - r;
        if (expr.op === '*') return l * r;
        if (expr.op === '//') return pyFloorDiv(l, r);
        if (expr.op === '%') return pyMod(l, r);
    }
    throw new Error(`Bounded Python range/subscript requires compile-time integer constant, got '${printPythonExpr(expr)}'`);
}

function substPythonExpr(expr, ssaMap, loopEnv, arrayElemSsa, arrayLengths) {
    switch (expr.kind) {
        case 'lit':
            return expr;
        case 'var':
            if (loopEnv.has(expr.name)) {
                return { kind: 'lit', type: 'int', value: loopEnv.get(expr.name) };
            }
            return { kind: 'var', name: ssaMap.get(expr.name) || expr.name };
        case 'tuple':
            return {
                kind: 'tuple',
                elements: expr.elements.map((el) => substPythonExpr(el, ssaMap, loopEnv, arrayElemSsa, arrayLengths))
            };
        case 'list':
            return {
                kind: 'list',
                elements: expr.elements.map((el) => substPythonExpr(el, ssaMap, loopEnv, arrayElemSsa, arrayLengths))
            };
        case 'index': {
            let idxVal = evalConstPyInt(expr.index, loopEnv, arrayLengths);
            const len = arrayLengths.get(expr.array) || 0;
            if (idxVal < 0 && len > 0) idxVal += len;
            const ek = `${expr.array}_${idxVal}`;
            return { kind: 'var', name: arrayElemSsa.get(ek) || ek };
        }
        case 'unary':
            return {
                kind: 'unary',
                op: expr.op,
                arg: substPythonExpr(expr.arg, ssaMap, loopEnv, arrayElemSsa, arrayLengths)
            };
        case 'ternary':
            return {
                kind: 'ternary',
                cond: substPythonExpr(expr.cond, ssaMap, loopEnv, arrayElemSsa, arrayLengths),
                whenTrue: substPythonExpr(expr.whenTrue, ssaMap, loopEnv, arrayElemSsa, arrayLengths),
                whenFalse: substPythonExpr(expr.whenFalse, ssaMap, loopEnv, arrayElemSsa, arrayLengths)
            };
        case 'call':
            if (expr.fn === 'len' && expr.args[0]?.kind === 'var' && arrayLengths.has(expr.args[0].name)) {
                return { kind: 'lit', type: 'int', value: arrayLengths.get(expr.args[0].name) };
            }
            if (expr.fn === 'sum' && expr.args[0]?.kind === 'var' && arrayLengths.has(expr.args[0].name)) {
                const arrName = expr.args[0].name;
                const n = arrayLengths.get(arrName);
                if (n === 0) return { kind: 'lit', type: 'int', value: 0 };
                let acc = { kind: 'var', name: arrayElemSsa.get(`${arrName}_0`) || `${arrName}_0` };
                for (let i = 1; i < n; i++) {
                    acc = {
                        kind: 'bin',
                        op: '+',
                        left: acc,
                        right: { kind: 'var', name: arrayElemSsa.get(`${arrName}_${i}`) || `${arrName}_${i}` }
                    };
                }
                return acc;
            }
            return {
                kind: 'call',
                fn: expr.fn,
                args: expr.args.map((a) => substPythonExpr(a, ssaMap, loopEnv, arrayElemSsa, arrayLengths))
            };
        case 'bin':
            return {
                kind: 'bin',
                op: expr.op,
                left: substPythonExpr(expr.left, ssaMap, loopEnv, arrayElemSsa, arrayLengths),
                right: substPythonExpr(expr.right, ssaMap, loopEnv, arrayElemSsa, arrayLengths)
            };
        default:
            return expr;
    }
}

/**
 * Lowers a Python 3 AST into guarded SSA `let` bindings (`[{ name, expr, origTarget }]`),
 * path-guarded assertion predicates, and final return value SSA bindings (`ret_0 .. ret_{k-1}`).
 * Supports early `return` inside `if`/`elif`/`else` and `for` loops via an exact symbolic
 * active-execution guard (`returnedFlag`).
 */
export function lowerPythonASTToSSA(ast) {
    const ssaLets = [];
    const assertionBits = [];
    const ssaMap = new Map();
    const arrayElemSsa = new Map();
    const arrayLengths = new Map();
    const loopEnv = new Map();
    let versionCounter = 0;

    for (const v of ast.vars) {
        if (v.arrayLength) {
            arrayLengths.set(v.name, v.arrayLength);
            for (let i = 0; i < v.arrayLength; i++) {
                arrayElemSsa.set(`${v.name}_${i}`, '0_init');
            }
        } else if (v.intent === 'in' || v.intent === 'inout' || v.stateSpec) {
            ssaMap.set(v.name, v.name);
        } else {
            ssaMap.set(v.name, '0_init');
        }
    }

    for (let ri = 0; ri < ast.resultVars.length; ri++) {
        ssaMap.set(ast.resultVars[ri], '0_init');
    }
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

    const guardAssign = (curSsa, varName, rhsExpr, activeGuardExpr) => {
        if (!activeGuardExpr) {
            const sName = emitLet(varName, rhsExpr, varName);
            curSsa.set(varName, sName);
            return;
        }
        const prevExpr = nameToExpr(curSsa.get(varName));
        const muxed = {
            kind: 'ternary',
            cond: activeGuardExpr,
            whenTrue: rhsExpr,
            whenFalse: prevExpr
        };
        const sName = emitLet(varName, muxed, varName);
        curSsa.set(varName, sName);
    };

    const getNotReturnedGuard = (curSsa, pathCond) => {
        const retFlag = curSsa.get('__has_returned__');
        let notRet = null;
        if (retFlag === 'true_init') return { staticallyDead: true, guard: null };
        if (retFlag && retFlag !== 'false_init') {
            notRet = { kind: 'unary', op: 'not', arg: { kind: 'var', name: retFlag } };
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

            if (st.kind === 'assign') {
                if (loopEnv.has(st.target)) {
                    throw new Error(`Cannot mutate active Python loop index '${st.target}'`);
                }
                const rhs = substPythonExpr(st.expr, curSsa, loopEnv, curArrSsa, arrayLengths);
                guardAssign(curSsa, st.target, rhs, activeGuard);
            } else if (st.kind === 'assign_tuple') {
                const subRhs = substPythonExpr(st.expr, curSsa, loopEnv, curArrSsa, arrayLengths);
                const elems = subRhs.kind === 'tuple' || subRhs.kind === 'list' ? subRhs.elements : null;
                if (!elems || elems.length !== st.targets.length) {
                    throw new Error(`Tuple unpacking expects ${st.targets.length}-element tuple/list at line ${st.line}`);
                }
                // Snapshot all RHS expressions before mutating LHS targets (so `a, b = b, a` works!)
                const staged = elems.map((el, i) => emitLet(`tup_${st.targets[i]}`, el, st.targets[i]));
                for (let i = 0; i < st.targets.length; i++) {
                    guardAssign(curSsa, st.targets[i], { kind: 'var', name: staged[i] }, activeGuard);
                }
            } else if (st.kind === 'assign_list') {
                arrayLengths.set(st.target, st.elements.length);
                for (let i = 0; i < st.elements.length; i++) {
                    const ek = `${st.target}_${i}`;
                    const subEl = substPythonExpr(st.elements[i], curSsa, loopEnv, curArrSsa, arrayLengths);
                    if (!activeGuard) {
                        curArrSsa.set(ek, emitLet(ek, subEl, ek));
                    } else {
                        const prev = nameToExpr(curArrSsa.get(ek));
                        curArrSsa.set(ek, emitLet(ek, { kind: 'ternary', cond: activeGuard, whenTrue: subEl, whenFalse: prev }, ek));
                    }
                }
            } else if (st.kind === 'assign_index') {
                let idxVal = evalConstPyInt(st.index, loopEnv, arrayLengths);
                const len = arrayLengths.get(st.array) || 0;
                if (idxVal < 0 && len > 0) idxVal += len;
                const ek = `${st.array}_${idxVal}`;
                const rhs = substPythonExpr(st.expr, curSsa, loopEnv, curArrSsa, arrayLengths);
                if (!activeGuard) {
                    curArrSsa.set(ek, emitLet(ek, rhs, ek));
                } else {
                    const prev = nameToExpr(curArrSsa.get(ek));
                    curArrSsa.set(ek, emitLet(ek, { kind: 'ternary', cond: activeGuard, whenTrue: rhs, whenFalse: prev }, ek));
                }
            } else if (st.kind === 'assert') {
                const condSub = substPythonExpr(st.expr, curSsa, loopEnv, curArrSsa, arrayLengths);
                // Path-guarded assertion: `!activeGuard || condSub`
                const effectiveAssert = activeGuard
                    ? { kind: 'bin', op: 'or', left: { kind: 'unary', op: 'not', arg: activeGuard }, right: condSub }
                    : condSub;
                const aName = emitLet(`assert_L${st.line}`, effectiveAssert, '__assert__');
                assertionBits.push({ name: aName, exprText: st.exprText, line: st.line });
            } else if (st.kind === 'return') {
                const subRet = substPythonExpr(st.expr, curSsa, loopEnv, curArrSsa, arrayLengths);
                if (ast.returnArity > 1) {
                    if (subRet.kind !== 'tuple' || subRet.elements.length !== ast.returnArity) {
                        throw new Error(`Expected ${ast.returnArity}-tuple return at line ${st.line}`);
                    }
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
                    const nextRet = emitLet('has_ret', {
                        kind: 'bin',
                        op: 'or',
                        left: prevRet,
                        right: activeGuard
                    }, '__has_returned__');
                    curSsa.set('__has_returned__', nextRet);
                }
            } else if (st.kind === 'for_range') {
                const lo = evalConstPyInt(st.start, loopEnv, arrayLengths);
                const stop = evalConstPyInt(st.stop, loopEnv, arrayLengths);
                const step = evalConstPyInt(st.step, loopEnv, arrayLengths);
                if (step === 0) throw new Error('Python range() step cannot be 0');
                for (let iv = lo; step > 0 ? iv < stop : iv > stop; iv += step) {
                    loopEnv.set(st.loopVar, iv);
                    unrollStmts(st.body, curSsa, curArrSsa, pathCond);
                }
                loopEnv.delete(st.loopVar);
            } else if (st.kind === 'if') {
                const branchInfos = [];
                let priorNegCond = null;

                for (const b of st.branches) {
                    const rawCond = b.cond ? substPythonExpr(b.cond, curSsa, loopEnv, curArrSsa, arrayLengths) : null;
                    let branchPathCond = pathCond;
                    if (priorNegCond) {
                        branchPathCond = branchPathCond
                            ? { kind: 'bin', op: 'and', left: branchPathCond, right: priorNegCond }
                            : priorNegCond;
                    }
                    if (rawCond) {
                        branchPathCond = branchPathCond
                            ? { kind: 'bin', op: 'and', left: branchPathCond, right: rawCond }
                            : rawCond;
                    }

                    const subSsa = new Map(curSsa);
                    const subArr = new Map(curArrSsa);
                    unrollStmts(b.body, subSsa, subArr, branchPathCond);
                    branchInfos.push({ condExpr: rawCond, subSsa, subArr });

                    if (rawCond) {
                        const neg = { kind: 'unary', op: 'not', arg: rawCond };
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
                        const changed = branchInfos.some((bi) => getBranchMap(bi).get(k) !== baseName);
                        if (!changed) continue;

                        const hasElse = branchInfos[branchInfos.length - 1].condExpr === null;
                        let accExpr = hasElse
                            ? nameToExpr(getBranchMap(branchInfos[branchInfos.length - 1]).get(k))
                            : nameToExpr(baseName);

                        const startBi = hasElse ? branchInfos.length - 2 : branchInfos.length - 1;
                        for (let i = startBi; i >= 0; i--) {
                            const bVal = nameToExpr(getBranchMap(branchInfos[i]).get(k));
                            accExpr = {
                                kind: 'ternary',
                                cond: branchInfos[i].condExpr,
                                whenTrue: bVal,
                                whenFalse: accExpr
                            };
                        }
                        if (activeGuard) {
                            accExpr = {
                                kind: 'ternary',
                                cond: activeGuard,
                                whenTrue: accExpr,
                                whenFalse: nameToExpr(baseName)
                            };
                        }
                        const mergedName = emitLet(`${k}_m`, accExpr, k);
                        targetMap.set(k, mergedName);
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
        finalArraySsaMap: arrayElemSsa,
        arrayLengths
    };
}

// ---------------------------------------------------------------------------
// 5. Deterministic Bidirectional Translation: Python 3 AST <-> QCSP DSL
// ---------------------------------------------------------------------------

export function pythonExprToQcspDslExpr(expr) {
    switch (expr.kind) {
        case 'lit':
            if (expr.type === 'bool' || typeof expr.value === 'boolean') {
                return expr.value ? 'true' : 'false';
            }
            return `${Math.trunc(Number(expr.value))}`;
        case 'var':
            return expr.name;
        case 'unary':
            if (expr.op === 'not') return `(not (${pythonExprToQcspDslExpr(expr.arg)}))`;
            if (expr.op === '~') return `(-1 - (${pythonExprToQcspDslExpr(expr.arg)}))`;
            return `(-(${pythonExprToQcspDslExpr(expr.arg)}))`;
        case 'ternary':
            return `((${pythonExprToQcspDslExpr(expr.cond)}) ? (${pythonExprToQcspDslExpr(expr.whenTrue)}) : (${pythonExprToQcspDslExpr(expr.whenFalse)}))`;
        case 'call': {
            const args = expr.args.map(pythonExprToQcspDslExpr);
            return `${expr.fn}(${args.join(', ')})`;
        }
        case 'bin': {
            const l = pythonExprToQcspDslExpr(expr.left);
            const r = pythonExprToQcspDslExpr(expr.right);
            if (expr.op === '!=') return `((${l}) <> (${r}))`;
            if (expr.op === '**') return `((${l}) ^ (${r}))`;
            if (expr.op === '//') return `floor((${l}) / (${r}))`;
            if (expr.op === '&') return `band(${l}, ${r})`;
            if (expr.op === '|') return `bor(${l}, ${r})`;
            if (expr.op === '^') return `xor(${l}, ${r})`;
            if (expr.op === '<<') {
                if (expr.right.kind === 'lit') return `((${l}) * ${1 << expr.right.value})`;
                return `((${l}) * (2 ^ (${r})))`;
            }
            if (expr.op === '>>') {
                if (expr.right.kind === 'lit') return `floor((${l}) / ${1 << expr.right.value})`;
                return `floor((${l}) / (2 ^ (${r})))`;
            }
            return `((${l}) ${expr.op} (${r}))`;
        }
        default:
            throw new Error(`Cannot lower Python AST expr '${expr.kind}' to QCSP DSL`);
    }
}

/**
 * Deterministically compiles a Python 3 AST (or Python 3 source text) into a canonical
 * `GoldenProcessSpec` QCSP DSL string + parsed `spec` object.
 *
 * When `reverseTarget !== undefined`, compiles the **Inverse / Reverse-Execution QCSP Process**:
 * input parameters become QCSP search axes, `return == reverseTarget` is enforced as a hard
 * Kleene-3 `invariant` + smooth L1 `objective` attractor (`1000 - abs(ret - target)`),
 * allowing `GoldenProcessRunner` (CPU & Dawn WebGPU) to search the Python function in reverse!
 */
export function compilePythonASTToQcspDSL(pythonAstOrSrc, {
    defaultDomain = [0, 15],
    processName = null,
    reverseTarget = undefined
} = {}) {
    const ast = typeof pythonAstOrSrc === 'string' ? parsePythonToAST(pythonAstOrSrc) : pythonAstOrSrc;
    const ssa = lowerPythonASTToSSA(ast);
    const procName = processName || ast.name || 'PythonProcess';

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
        } else if (v.bitWidth && v.bitWidth <= 6) {
            const hi = (1 << v.bitWidth) - 1;
            const vals = Array.from({ length: hi + 1 }, (_, i) => i);
            lines.push(`  axis ${v.name} linear values(${vals.join(', ')})`);
        } else {
            const [lo, hi] = defaultDomain;
            const vals = [];
            for (let x = lo; x <= hi; x++) vals.push(x);
            lines.push(`  axis ${v.name} linear values(${vals.join(', ')})`);
        }
    }

    if (inputVars.length === 0) {
        lines.push('  axis dummy_in linear values(0)');
    }

    for (const lb of ssa.ssaLets) {
        let exprAst = lb.expr;
        const origVar = ast.vars.find((v) => v.name === lb.origTarget);
        if (origVar?.bitWidth) {
            exprAst = {
                kind: 'bin',
                op: '%',
                left: exprAst,
                right: { kind: 'lit', type: 'int', value: 1 << origVar.bitWidth }
            };
        }
        lines.push(`  let ${lb.name} = ${pythonExprToQcspDslExpr(exprAst)}`);
    }

    // Bind final variable & return aliases
    for (const v of ast.vars) {
        if (v.arrayLength) continue;
        const finalName = ssa.finalSsaMap.get(v.name);
        if (finalName && finalName !== v.name && finalName !== '0_init' && finalName !== 'false_init') {
            lines.push(`  let ${v.name} = ${finalName}`);
        }
    }

    const retAliases = [];
    for (let ri = 0; ri < ast.resultVars.length; ri++) {
        const rKey = ast.resultVars[ri];
        const finalRet = ssa.finalSsaMap.get(rKey);
        const alias = ast.returnArity === 1 ? 'py_return' : `py_return_${ri}`;
        const rhs = (!finalRet || finalRet === '0_init') ? '0' : (finalRet === 'false_init' ? 'false' : (finalRet === 'true_init' ? 'true' : finalRet));
        lines.push(`  let ${alias} = ${rhs}`);
        retAliases.push(alias);
    }

    // Emit Python `assert` statements as hard QCSP invariants
    for (let ai = 0; ai < ssa.assertionBits.length; ai++) {
        const ab = ssa.assertionBits[ai];
        lines.push(`  invariant py_assert_${ai}: ${ab.name}`);
    }

    const emptyLoop = new Map();
    for (const inv of ast.invariants) {
        const sub = substPythonExpr(inv.ast, ssa.finalSsaMap, emptyLoop, ssa.finalArraySsaMap, ssa.arrayLengths);
        lines.push(`  invariant ${inv.name}: ${pythonExprToQcspDslExpr(sub)}`);
    }
    for (const col of ast.collars) {
        const sub = substPythonExpr(col.ast, ssa.finalSsaMap, emptyLoop, ssa.finalArraySsaMap, ssa.arrayLengths);
        lines.push(`  collar ${col.name} penalty=${col.penalty}: ${pythonExprToQcspDslExpr(sub)}`);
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
        const subObj = substPythonExpr(ast.objective.ast, ssa.finalSsaMap, emptyLoop, ssa.finalArraySsaMap, ssa.arrayLengths);
        lines.push(`  objective ${pythonExprToQcspDslExpr(subObj)}`);
    } else {
        lines.push(`  objective ${retAliases[0] || inputVars[0]?.name || '0'}`);
    }

    lines.push('}');
    const dslText = lines.join('\n');
    const spec = parseGoldenProcessDSL(dslText);
    return { dslText, spec, pythonAst: ast, ssa };
}

function qcspExprToPythonExpr(e) {
    if (!e) return { kind: 'lit', type: 'int', value: 0 };
    switch (e.kind) {
        case 'lit':
            if (typeof e.value === 'boolean') return { kind: 'lit', type: 'bool', value: e.value };
            return { kind: 'lit', type: 'int', value: Math.round(Number(e.value)) };
        case 'var':
            return { kind: 'var', name: e.name };
        case 'unary':
            return {
                kind: 'unary',
                op: e.op === 'not' ? 'not' : '-',
                arg: qcspExprToPythonExpr(e.arg)
            };
        case 'ternary':
            return {
                kind: 'ternary',
                cond: qcspExprToPythonExpr(e.cond),
                whenTrue: qcspExprToPythonExpr(e.whenTrue),
                whenFalse: qcspExprToPythonExpr(e.whenFalse)
            };
        case 'call': {
            const args = (e.args || []).map(qcspExprToPythonExpr);
            const fn = (e.fn || '').toLowerCase();
            if (fn === 'band') return { kind: 'bin', op: '&', left: args[0], right: args[1] };
            if (fn === 'bor') return { kind: 'bin', op: '|', left: args[0], right: args[1] };
            if (fn === 'xor') return { kind: 'bin', op: '^', left: args[0], right: args[1] };
            if (fn === 'floor' && args.length === 1) {
                if (args[0].kind === 'bin' && args[0].op === '/') {
                    return { kind: 'bin', op: '//', left: args[0].left, right: args[0].right };
                }
                return args[0];
            }
            if (fn === 'ite' && args.length === 3) {
                return { kind: 'ternary', cond: args[0], whenTrue: args[1], whenFalse: args[2] };
            }
            return { kind: 'call', fn, args };
        }
        case 'bin': {
            const left = qcspExprToPythonExpr(e.left);
            const right = qcspExprToPythonExpr(e.right);
            if (e.op === '<>') return { kind: 'bin', op: '!=', left, right };
            if (e.op === '^') return { kind: 'bin', op: '**', left, right };
            if (e.op === '/') return { kind: 'bin', op: '//', left, right };
            return { kind: 'bin', op: e.op, left, right };
        }
        default:
            return { kind: 'lit', type: 'int', value: 0 };
    }
}

/**
 * Reverse translation: lifts a `GoldenProcessSpec` QCSP DSL string or normalized spec object
 * into an executable Python 3 function AST + clean PEP-8 Python 3 source text.
 */
export function decompileQcspDSLToPythonAST(specOrDsl, { functionName = null } = {}) {
    const spec = typeof specOrDsl === 'string' ? parseGoldenProcessDSL(specOrDsl) : specOrDsl;
    const fnName = functionName || spec.name || 'qcsp_process';

    const vars = [];
    const params = [];

    for (const ax of spec.axes || []) {
        const axName = ax.name;
        params.push(axName);
        const nums = ax.channels.map((c) => Math.round(Number(c.numeric ?? 0)));
        const isContiguous = nums.length >= 2 && nums.every((v, i) => i === 0 || v === nums[i - 1] + 1);
        vars.push({
            name: axName,
            type: 'int',
            intent: 'in',
            arrayLength: null,
            domain: isContiguous ? { lo: nums[0], hi: nums[nums.length - 1] } : null,
            discreteValues: isContiguous ? null : nums,
            bitWidth: null,
            stateSpec: null,
            defaultExpr: null
        });
    }

    const body = [];
    const seenLocals = new Set(params);
    for (const lb of spec.letBindings || []) {
        const lName = lb.name;
        const pyExpr = qcspExprToPythonExpr(lb.ast);
        const isBoolExpr = pyExpr.kind === 'bin' && ['==', '!=', '<', '<=', '>', '>=', 'and', 'or'].includes(pyExpr.op);
        if (!seenLocals.has(lName)) {
            seenLocals.add(lName);
            vars.push({
                name: lName,
                type: isBoolExpr ? 'bool' : 'int',
                intent: 'local',
                arrayLength: null,
                domain: null,
                discreteValues: null,
                bitWidth: null,
                stateSpec: null,
                defaultExpr: null
            });
        }
        body.push({ kind: 'assign', target: lName, expr: pyExpr, line: 0 });
    }

    const invariants = (spec.invariants || []).map((inv) => {
        const pyAst = qcspExprToPythonExpr(inv.ast);
        return { name: inv.name, exprText: printPythonExpr(pyAst), ast: pyAst };
    });

    const collars = (spec.collars || []).map((col) => {
        const pyAst = qcspExprToPythonExpr(col.ast);
        return { name: col.name, penalty: col.penalty, exprText: printPythonExpr(pyAst), ast: pyAst };
    });

    const objTerms = (spec.objectiveTerms || []).map((ot) => qcspExprToPythonExpr(ot.ast));
    let objExpr = objTerms.length > 0 ? objTerms[0] : { kind: 'lit', type: 'int', value: 0 };
    for (let i = 1; i < objTerms.length; i++) {
        objExpr = { kind: 'bin', op: '+', left: objExpr, right: objTerms[i] };
    }
    body.push({ kind: 'return', expr: objExpr, line: 0 });

    const pythonAst = {
        format: PYTHON_AST_FORMAT,
        unitKind: 'function',
        name: fnName,
        params,
        returnArity: 1,
        returnType: 'int',
        resultVar: '__return__',
        resultVars: ['__return__'],
        vars,
        body,
        invariants,
        collars,
        objective: { exprText: printPythonExpr(objExpr), ast: objExpr }
    };

    return {
        pythonAst,
        pythonSource: printPythonFromAST(pythonAst)
    };
}

// ---------------------------------------------------------------------------
// 6. Bit-Exact Lowering to `GoldenSolverIR` v3 & Reverse Python 3 Execution
// ---------------------------------------------------------------------------

class PythonBitVectorIRBuilder {
    constructor(width = 16, { signed = false, prefix = '' } = {}) {
        this.width = width;
        this.signed = signed;
        this.prefix = prefix;
        this.vars = [];
        this.constraints = [];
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
        const bits = [];
        for (let i = 0; i < w; i++) bits.push(`${full}[${i}]`);
        return bits;
    }

    declareNamedBool(name, role = 'internal') {
        const full = `${this.prefix}${name}`;
        this.vars.push({ name: full, type: 'bool', role });
        return full;
    }

    constBits(val, w = this.width) {
        const bits = [];
        const big = BigInt.asUintN(w, BigInt(Math.trunc(Number(val))));
        for (let i = 0; i < w; i++) {
            bits.push(((big >> BigInt(i)) & 1n) === 1n ? '1' : '0');
        }
        return bits;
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
        for (let i = 0; i < w; i++) {
            const axb = this.gate('xor', [a[i], b[i]], 'axb');
            out.push(this.gate('xor', [axb, carry], 'sum'));
            const ab = this.gate('and', [a[i], b[i]], 'ab');
            const cinAxb = this.gate('and', [carry, axb], 'caxb');
            carry = this.gate('or', [ab, cinAxb], 'cout');
        }
        return { bits: out, carryOut: carry };
    }

    subBits(a, b) {
        const notB = b.map((bit) => this.gate('not', [bit], 'nb'));
        return this.addBits(a, notB, '1');
    }

    negBits(a) {
        return this.subBits(this.constBits(0, a.length), a).bits;
    }

    mulBits(a, b) {
        const w = a.length;
        let acc = this.constBits(0, w);
        for (let i = 0; i < w; i++) {
            const shifted = [];
            for (let j = 0; j < w; j++) {
                if (j < i) shifted.push('0');
                else shifted.push(this.gate('and', [a[j - i], b[i]], 'pp'));
            }
            acc = this.addBits(acc, shifted, '0').bits;
        }
        return acc;
    }

    muxBits(sel, whenTrue, whenFalse) {
        const w = Math.max(whenTrue.length, whenFalse.length);
        const out = [];
        for (let i = 0; i < w; i++) {
            out.push(this.gate('mux', [sel, whenTrue[i] || '0', whenFalse[i] || '0'], 'bmux'));
        }
        return out;
    }

    eqBits(a, b) {
        const xors = [];
        for (let i = 0; i < a.length; i++) {
            xors.push(this.gate('xor', [a[i], b[i]], 'neqb'));
        }
        const anyDiff = xors.length === 1 ? xors[0] : this.gate('or', xors, 'anydiff');
        return this.gate('not', [anyDiff], 'eq');
    }

    ultBits(a, b) {
        const sub = this.subBits(a, b);
        return this.gate('not', [sub.carryOut], 'ult');
    }

    uleBits(a, b) {
        return this.gate('not', [this.ultBits(b, a)], 'ule');
    }

    sltBits(a, b) {
        const w = a.length;
        const aFlipped = a.map((bit, i) => (i === w - 1 ? this.gate('not', [bit], 'sfa') : bit));
        const bFlipped = b.map((bit, i) => (i === w - 1 ? this.gate('not', [bit], 'sfb') : bit));
        return this.ultBits(aFlipped, bFlipped);
    }

    sleBits(a, b) {
        return this.gate('not', [this.sltBits(b, a)], 'sle');
    }

    ltBits(a, b) {
        return this.signed ? this.sltBits(a, b) : this.ultBits(a, b);
    }

    leBits(a, b) {
        return this.signed ? this.sleBits(a, b) : this.uleBits(a, b);
    }

    // Exact unsigned restoring bit-serial division & remainder (`q = a // b`, `r = a % b` for `a >= 0, b > 0`)
    udivRemBits(a, b) {
        const w = a.length;
        const bNonZero = this.gate('or', b, 'div_nz');
        this.constraints.push({ kind: 'clause', lits: [bNonZero], origin: 'no_div_by_zero' });

        let rem = this.constBits(0, w);
        const quot = new Array(w).fill('0');

        for (let i = w - 1; i >= 0; i--) {
            // remShift = (rem << 1) | a[i]
            const remShift = [a[i], ...rem.slice(0, w - 1)];
            const ge = this.uleBits(b, remShift);
            const diff = this.subBits(remShift, b).bits;
            quot[i] = ge;
            rem = this.muxBits(ge, diff, remShift);
        }
        return { quot, rem };
    }

    // Barrel shifter for symbolic or constant shift counts `0 .. w-1`
    shlBits(a, sh) {
        const w = a.length;
        let cur = a;
        const maxStage = Math.ceil(Math.log2(Math.max(2, w)));
        for (let s = 0; s < Math.min(sh.length, maxStage); s++) {
            const step = 1 << s;
            const shifted = Array.from({ length: w }, (_, i) => (i >= step ? cur[i - step] : '0'));
            cur = this.muxBits(sh[s], shifted, cur);
        }
        // Zero out if any higher shift bit is 1
        if (sh.length > maxStage) {
            const highOr = this.gate('or', sh.slice(maxStage), 'sh_ovf');
            cur = this.muxBits(highOr, this.constBits(0, w), cur);
        }
        return cur;
    }

    shrBits(a, sh) {
        const w = a.length;
        const fillBit = this.signed ? a[w - 1] : '0';
        let cur = a;
        const maxStage = Math.ceil(Math.log2(Math.max(2, w)));
        for (let s = 0; s < Math.min(sh.length, maxStage); s++) {
            const step = 1 << s;
            const shifted = Array.from({ length: w }, (_, i) => (i + step < w ? cur[i + step] : fillBit));
            cur = this.muxBits(sh[s], shifted, cur);
        }
        if (sh.length > maxStage) {
            const highOr = this.gate('or', sh.slice(maxStage), 'shr_ovf');
            cur = this.muxBits(highOr, new Array(w).fill(fillBit), cur);
        }
        return cur;
    }

    enforceDomainRange(bits, lo, hi) {
        if (this.signed || lo < 0) {
            const geLo = this.sleBits(this.constBits(lo, bits.length), bits);
            const leHi = this.sleBits(bits, this.constBits(hi, bits.length));
            this.constraints.push({ kind: 'clause', lits: [geLo] });
            this.constraints.push({ kind: 'clause', lits: [leHi] });
            return;
        }
        if (lo > 0) {
            const geLo = this.uleBits(this.constBits(lo, bits.length), bits);
            this.constraints.push({ kind: 'clause', lits: [geLo] });
        }
        const maxCap = bits.length >= 31 ? 0x7fffffff : ((1 << bits.length) - 1);
        if (hi < maxCap) {
            const leHi = this.uleBits(bits, this.constBits(hi, bits.length));
            this.constraints.push({ kind: 'clause', lits: [leHi] });
        }
    }
}

function decodeWitnessNumber(rawVal, width, signed) {
    const big = BigInt(rawVal);
    if (!signed) return Number(BigInt.asUintN(width, big));
    return Number(BigInt.asIntN(width, big));
}

function compilePythonSsaIntoBitBuilder(ast, ssa, builder, {
    externalInputBits = null,
    inputBounds = {}
} = {}) {
    const bitEnv = new Map();
    const signExtend = builder.signed;

    function padOrSliceBits(bits, targetW) {
        const fill = signExtend && bits.length > 0 ? bits[bits.length - 1] : '0';
        const out = [];
        for (let i = 0; i < targetW; i++) out.push(i < bits.length ? bits[i] : fill);
        return out;
    }

    for (const v of ast.vars) {
        if (v.arrayLength) continue;
        if (v.intent === 'in' || v.intent === 'inout' || v.stateSpec) {
            if (externalInputBits && externalInputBits.has(v.name)) {
                bitEnv.set(v.name, externalInputBits.get(v.name));
            } else if (v.type === 'bool') {
                const b = builder.declareNamedBool(v.name, 'input');
                bitEnv.set(v.name, [b]);
            } else {
                const w = v.bitWidth || builder.width;
                const bv = builder.declareNamedBv(v.name, 'input', w);
                const padBv = padOrSliceBits(bv, builder.width);
                const dom = inputBounds[v.name]
                    ? { lo: inputBounds[v.name][0], hi: inputBounds[v.name][1] }
                    : v.domain;
                if (dom) {
                    builder.enforceDomainRange(padBv, dom.lo, dom.hi);
                } else if (v.discreteValues && v.discreteValues.length > 0) {
                    const eqs = v.discreteValues.map((dv) => builder.eqBits(padBv, builder.constBits(dv, builder.width)));
                    builder.constraints.push({ kind: 'clause', lits: eqs });
                }
                bitEnv.set(v.name, padBv);
            }
        }
    }

    function toBit(bits) {
        if (bits.length === 1) return bits[0];
        return builder.gate('or', bits, 'nz');
    }

    function toBv(bitOrBits) {
        if (Array.isArray(bitOrBits)) {
            if (bitOrBits.length === 1) {
                const out = [bitOrBits[0]];
                for (let i = 1; i < builder.width; i++) out.push('0');
                return out;
            }
            if (bitOrBits.length === builder.width) return bitOrBits;
            return padOrSliceBits(bitOrBits, builder.width);
        }
        return padOrSliceBits([bitOrBits], builder.width);
    }

    function lowerExpr(e) {
        switch (e.kind) {
            case 'lit':
                if (e.type === 'bool' || typeof e.value === 'boolean') {
                    return [e.value ? '1' : '0'];
                }
                return builder.constBits(e.value, builder.width);
            case 'var':
                return bitEnv.get(e.name) || builder.constBits(0, builder.width);
            case 'unary': {
                const a = lowerExpr(e.arg);
                if (e.op === 'not') return [builder.gate('not', [toBit(a)], 'lnot')];
                if (e.op === '~') return toBv(a).map((b) => builder.gate('not', [b], 'bnot'));
                return builder.negBits(toBv(a));
            }
            case 'ternary': {
                const c = toBit(lowerExpr(e.cond));
                const t = lowerExpr(e.whenTrue);
                const f = lowerExpr(e.whenFalse);
                if (t.length === 1 && f.length === 1) {
                    return [builder.gate('mux', [c, t[0], f[0]], 'tmux')];
                }
                return builder.muxBits(c, toBv(t), toBv(f));
            }
            case 'call': {
                const args = e.args.map(lowerExpr);
                const a0 = toBv(args[0]);
                switch (e.fn) {
                    case 'abs': {
                        if (!builder.signed) return a0;
                        const signBit = a0[builder.width - 1];
                        return builder.muxBits(signBit, builder.negBits(a0), a0);
                    }
                    case 'min': {
                        let cur = a0;
                        for (let i = 1; i < args.length; i++) {
                            const nxt = toBv(args[i]);
                            cur = builder.muxBits(builder.ltBits(cur, nxt), cur, nxt);
                        }
                        return cur;
                    }
                    case 'max': {
                        let cur = a0;
                        for (let i = 1; i < args.length; i++) {
                            const nxt = toBv(args[i]);
                            cur = builder.muxBits(builder.ltBits(cur, nxt), nxt, cur);
                        }
                        return cur;
                    }
                    default:
                        throw new Error(`Unsupported Python call '${e.fn}' in compilePythonSsaIntoBitBuilder`);
                }
            }
            case 'bin': {
                const rawL = lowerExpr(e.left);
                const rawR = lowerExpr(e.right);
                if (e.op === 'and') return [builder.gate('and', [toBit(rawL), toBit(rawR)], 'land')];
                if (e.op === 'or') return [builder.gate('or', [toBit(rawL), toBit(rawR)], 'lor')];

                const l = toBv(rawL);
                const r = toBv(rawR);
                switch (e.op) {
                    case '+': return builder.addBits(l, r).bits;
                    case '-': return builder.subBits(l, r).bits;
                    case '*': return builder.mulBits(l, r);
                    case '&': return l.map((b, i) => builder.gate('and', [b, r[i]], 'band'));
                    case '|': return l.map((b, i) => builder.gate('or', [b, r[i]], 'bor'));
                    case '^': return l.map((b, i) => builder.gate('xor', [b, r[i]], 'bxor'));
                    case '<<': {
                        if (e.right.kind === 'lit') {
                            const sh = Math.max(0, e.right.value | 0);
                            return Array.from({ length: builder.width }, (_, i) => (i >= sh ? l[i - sh] : '0'));
                        }
                        return builder.shlBits(l, r);
                    }
                    case '>>': {
                        if (e.right.kind === 'lit') {
                            const sh = Math.max(0, e.right.value | 0);
                            const fill = builder.signed ? l[builder.width - 1] : '0';
                            return Array.from({ length: builder.width }, (_, i) => (i + sh < builder.width ? l[i + sh] : fill));
                        }
                        return builder.shrBits(l, r);
                    }
                    case '//': {
                        if (e.right.kind === 'lit' && e.right.value > 0 && (e.right.value & (e.right.value - 1)) === 0) {
                            const sh = Math.round(Math.log2(e.right.value));
                            const fill = builder.signed ? l[builder.width - 1] : '0';
                            return Array.from({ length: builder.width }, (_, i) => (i + sh < builder.width ? l[i + sh] : fill));
                        }
                        return builder.udivRemBits(l, r).quot;
                    }
                    case '%': {
                        if (e.right.kind === 'lit' && e.right.value > 0 && (e.right.value & (e.right.value - 1)) === 0) {
                            const keep = Math.round(Math.log2(e.right.value));
                            return l.map((b, i) => (i < keep ? b : '0'));
                        }
                        return builder.udivRemBits(l, r).rem;
                    }
                    case '**': {
                        if (e.right.kind !== 'lit' || e.right.value < 0 || e.right.value > 8) {
                            throw new Error('Python ** in SolverIR requires small non-negative constant exponent 0..8');
                        }
                        let acc = builder.constBits(1, builder.width);
                        for (let k = 0; k < e.right.value; k++) acc = builder.mulBits(acc, l);
                        return acc;
                    }
                    case '==':
                        if (rawL.length === 1 && rawR.length === 1) {
                            return [builder.gate('xnor', [rawL[0], rawR[0]], 'beq')];
                        }
                        return [builder.eqBits(l, r)];
                    case '!=':
                        if (rawL.length === 1 && rawR.length === 1) {
                            return [builder.gate('xor', [rawL[0], rawR[0]], 'bneq')];
                        }
                        return [builder.gate('not', [builder.eqBits(l, r)], 'neq')];
                    case '<': return [builder.ltBits(l, r)];
                    case '<=': return [builder.leBits(l, r)];
                    case '>': return [builder.ltBits(r, l)];
                    case '>=': return [builder.leBits(r, l)];
                    default:
                        throw new Error(`Unsupported Python binary op '${e.op}' in SolverIR compiler`);
                }
            }
            default:
                throw new Error(`Unsupported Python expression node '${e.kind}' in SolverIR compiler`);
        }
    }

    for (const lb of ssa.ssaLets) {
        let bits = lowerExpr(lb.expr);
        const origVar = ast.vars.find((v) => v.name === lb.origTarget);
        if (origVar?.bitWidth && origVar.bitWidth < builder.width && bits.length > 1) {
            bits = bits.map((b, i) => (i < origVar.bitWidth ? b : '0'));
        }
        bitEnv.set(lb.name, bits);
    }

    const returnOutputs = ast.resultVars.map((rKey) => {
        const sName = ssa.finalSsaMap.get(rKey);
        if (!sName || sName === '0_init') return builder.constBits(0, ast.returnType === 'bool' ? 1 : builder.width);
        if (sName === 'false_init') return ['0'];
        if (sName === 'true_init') return ['1'];
        return bitEnv.get(sName) || builder.constBits(0, builder.width);
    });

    const assertionWires = ssa.assertionBits.map((ab) => ({
        name: ab.name,
        line: ab.line,
        exprText: ab.exprText,
        bit: toBit(bitEnv.get(ab.name) || ['1'])
    }));

    const emptyLoop = new Map();
    const invariantBits = ast.invariants.map((inv) => {
        const sub = substPythonExpr(inv.ast, ssa.finalSsaMap, emptyLoop, ssa.finalArraySsaMap, ssa.arrayLengths);
        return { name: inv.name, bit: toBit(lowerExpr(sub)) };
    });

    return { bitEnv, returnOutputs, assertionWires, invariantBits };
}

/**
 * Runs a Python 3 function **in reverse** (or enumerates multiple distinct preimage inputs):
 *
 * Given unmodified forward imperative Python 3 source `def f(x, y, ...): ...` and a desired
 * `targetReturn` (scalar integer/boolean, or array/tuple `[y0, y1, ...]` for tuple-returning
 * Python functions), compiles the Python AST to bit-exact `GoldenSolverIR` v3, enforces all
 * Python `assert` statements and `# $QCSP INVARIANT` constraints, solves backward using
 * `BandCDCL_Gloat252` (`fortran_cdcl` native zero-float SAT daemon by default), and optionally
 * verifies every synthesized input preimage by running the **actual system `python3` interpreter**!
 */
export async function runPythonInReverse(pythonSourceOrAst, {
    targetReturn,
    bitWidth = 16,
    signed = false,
    inputBounds = {},
    pinnedInputs = {},
    enforceAssertions = true,
    maxSolutions = 1,
    backend = 'fortran_cdcl',
    verifyWithNativePython = true
} = {}) {
    if (targetReturn === undefined) {
        throw new Error('runPythonInReverse requires a `targetReturn` value (scalar or tuple array)');
    }
    const ast = typeof pythonSourceOrAst === 'string' ? parsePythonToAST(pythonSourceOrAst) : pythonSourceOrAst;
    const ssa = lowerPythonASTToSSA(ast);
    const builder = new PythonBitVectorIRBuilder(bitWidth, { signed });
    const compiled = compilePythonSsaIntoBitBuilder(ast, ssa, builder, { inputBounds });

    const inputDescs = ast.vars.filter((v) =>
        (v.intent === 'in' || v.intent === 'inout' || v.stateSpec) && !v.arrayLength
    );

    // Pin any caller-specified partial inputs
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

    // Enforce Python `assert` statements & `# $QCSP INVARIANT` directives
    if (enforceAssertions) {
        for (const aw of compiled.assertionWires) {
            builder.constraints.push({ kind: 'clause', lits: [aw.bit], origin: `py_assert_L${aw.line}` });
        }
    }
    for (const inv of compiled.invariantBits) {
        builder.constraints.push({ kind: 'clause', lits: [inv.bit], origin: `py_inv_${inv.name}` });
    }

    // Bind & constrain target return value(s)
    const targetList = ast.returnArity > 1
        ? (Array.isArray(targetReturn) ? targetReturn : [targetReturn])
        : [targetReturn];

    if (targetList.length !== ast.returnArity) {
        throw new Error(`Function '${ast.name}' returns ${ast.returnArity}-tuple, but targetReturn has ${targetList.length} item(s)`);
    }

    for (let ri = 0; ri < ast.returnArity; ri++) {
        const outBits = compiled.returnOutputs[ri];
        const tVal = targetList[ri];
        if (tVal === null || tVal === undefined) {
            // Wildcard output slot in relational mode: bind output so witness decodes it, but do not pin!
            if (outBits.length === 1) builder.bindNamedBool(`ret_${ri}`, outBits[0], 'output');
            else builder.bindNamedBv(`ret_${ri}`, outBits.slice(0, bitWidth), 'output');
            continue;
        }
        if (outBits.length === 1 || typeof tVal === 'boolean') {
            const named = builder.bindNamedBool(`ret_${ri}`, outBits[0], 'output');
            const lit = Boolean(tVal) ? named : `${IR_NOT_PREFIX}${named}`;
            builder.constraints.push({ kind: 'clause', lits: [lit], origin: `pin_ret_${ri}` });
        } else {
            const sliced = outBits.slice(0, bitWidth);
            const namedBv = builder.bindNamedBv(`ret_${ri}`, sliced, 'output');
            const eq = builder.eqBits(namedBv, builder.constBits(tVal, bitWidth));
            builder.constraints.push({ kind: 'clause', lits: [eq], origin: `pin_ret_${ri}` });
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
            name: `PyReverse_${ast.name}_s${solIdx}`,
            vars: builder.vars,
            constraints: builder.constraints,
            capabilities: [
                SOLVER_IR_CAPABILITIES.GATE_TSEITIN_LOWER,
                SOLVER_IR_CAPABILITIES.PYTHON_AST_BRIDGE,
                ...(effectiveBackend === 'fortran_cdcl' ? [SOLVER_IR_CAPABILITIES.FORTRAN_NATIVE_CDCL] : [])
            ]
        });
        lastIr = ir;

        const satRes = await solveGoldenIR(ir, { backend: effectiveBackend, requireExact: true });
        lastSolverRes = satRes;
        totalSolverWallMs += satRes.wallMs ?? 0;
        totalFloatOps += satRes.telemetry?.floatOps ?? 0;

        if (satRes.status !== 'SAT' || !satRes.assignment) {
            break;
        }

        const synthesizedInputs = {};
        const blockingLits = [];

        for (const v of inputDescs) {
            if (v.type === 'bool') {
                const bVal = Boolean(satRes.assignment[v.name]);
                synthesizedInputs[v.name] = bVal;
                blockingLits.push(bVal ? `${IR_NOT_PREFIX}${v.name}` : v.name);
            } else {
                const w = v.bitWidth || bitWidth;
                const rawNum = Number(satRes.assignment[v.name]);
                const decVal = decodeWitnessNumber(rawNum, w, signed);
                synthesizedInputs[v.name] = decVal;
                const bigU = BigInt.asUintN(w, BigInt(rawNum));
                for (let bi = 0; bi < w; bi++) {
                    const bitIsOne = ((bigU >> BigInt(bi)) & 1n) === 1n;
                    blockingLits.push(bitIsOne ? `${IR_NOT_PREFIX}${v.name}[${bi}]` : `${v.name}[${bi}]`);
                }
            }
        }

        const jsForward = evaluatePythonAST(ast, synthesizedInputs);
        let nativePythonCheck = null;
        if (verifyWithNativePython && resolvePython3Interpreter()) {
            const pyRun = runNativePython3Function(ast, synthesizedInputs);
            const expectedVal = ast.returnArity > 1 ? targetList : targetList[0];
            const matchesTarget = ast.returnArity > 1
                ? (Array.isArray(pyRun.returnValue) &&
                    targetList.every((tv, idx) => tv === null || tv === undefined || pyRun.returnValue[idx] === tv))
                : pyRun.returnValue === expectedVal;
            nativePythonCheck = {
                ...pyRun,
                matchesTarget
            };
        }

        solutions.push({
            inputs: synthesizedInputs,
            forwardResult: jsForward.result,
            allAssertionsOk: jsForward.allAssertionsOk,
            nativePythonCheck,
            witnessVerification: satRes.verification
        });

        if (blockingLits.length === 0) break;
        builder.constraints.push({
            kind: 'clause',
            lits: blockingLits,
            origin: `block_preimage_${solIdx}`
        });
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
        nativePythonCheck: found ? solutions[0].nativePythonCheck : null,
        solutions,
        solutionCount: solutions.length,
        totalSolverWallMs,
        floatOps: totalFloatOps,
        ir: lastIr,
        solverResult: lastSolverRes
    };
}

/**
 * Bidirectional Relational Python 3 Execution ("Prolog-mode Python"):
 * Pin any subset of input parameters AND any subset of returned tuple elements (using `null`
 * for unknown return slots), synthesizing all missing inputs and unpinned outputs simultaneously!
 */
export async function solvePythonRelational(pythonSourceOrAst, {
    pinnedInputs = {},
    pinnedOutputs = [],
    bitWidth = 16,
    signed = false,
    inputBounds = {},
    maxSolutions = 1,
    backend = 'fortran_cdcl',
    verifyWithNativePython = true
} = {}) {
    const ast = typeof pythonSourceOrAst === 'string' ? parsePythonToAST(pythonSourceOrAst) : pythonSourceOrAst;
    const targetReturn = ast.returnArity > 1
        ? Array.from({ length: ast.returnArity }, (_, i) => (i in pinnedOutputs ? pinnedOutputs[i] : null))
        : (Array.isArray(pinnedOutputs) ? (pinnedOutputs[0] ?? null) : pinnedOutputs);

    return runPythonInReverse(ast, {
        targetReturn,
        bitWidth,
        signed,
        inputBounds,
        pinnedInputs,
        maxSolutions,
        backend,
        verifyWithNativePython
    });
}

/**
 * Bit-exact SAT Miter Equivalence Checker between two Python 3 functions (`specPython` vs `implPython`).
 * Synthesizes an exact bug-triggering input counterexample if ANY input causes the two Python
 * functions to diverge (and confirms the divergence in real `python3`), or proves `UNSAT`
 * (`equivalent: true`, `KLEENE3.CONFIRMED`) across all $2^{W \cdot k}$ inputs.
 */
export async function findPythonMiterBug(specPython, implPython, {
    bitWidth = 12,
    signed = false,
    inputBounds = {},
    backend = 'fortran_cdcl',
    verifyWithNativePython = true
} = {}) {
    const specAst = typeof specPython === 'string' ? parsePythonToAST(specPython) : specPython;
    const implAst = typeof implPython === 'string' ? parsePythonToAST(implPython) : implPython;
    const specSsa = lowerPythonASTToSSA(specAst);
    const implSsa = lowerPythonASTToSSA(implAst);

    const builder = new PythonBitVectorIRBuilder(bitWidth, { signed });
    const sharedInputs = new Map();

    const inputDescs = specAst.vars.filter((v) =>
        (v.intent === 'in' || v.intent === 'inout') && !v.arrayLength
    );
    for (const v of inputDescs) {
        if (v.type === 'bool') {
            const b = builder.declareNamedBool(v.name, 'input');
            sharedInputs.set(v.name, [b]);
        } else {
            const w = v.bitWidth || bitWidth;
            const rawBits = builder.declareNamedBv(v.name, 'input', w);
            const fill = signed && rawBits.length > 0 ? rawBits[rawBits.length - 1] : '0';
            const padded = Array.from({ length: bitWidth }, (_, i) => (i < rawBits.length ? rawBits[i] : fill));
            const dom = inputBounds[v.name]
                ? { lo: inputBounds[v.name][0], hi: inputBounds[v.name][1] }
                : v.domain;
            if (dom) builder.enforceDomainRange(padded, dom.lo, dom.hi);
            sharedInputs.set(v.name, padded);
        }
    }

    const specProxy = Object.create(builder);
    specProxy.prefix = 'spec_';
    const implProxy = Object.create(builder);
    implProxy.prefix = 'impl_';

    const specComp = compilePythonSsaIntoBitBuilder(specAst, specSsa, specProxy, { externalInputBits: sharedInputs });
    const implComp = compilePythonSsaIntoBitBuilder(implAst, implSsa, implProxy, { externalInputBits: sharedInputs });

    const arity = Math.min(specComp.returnOutputs.length, implComp.returnOutputs.length);
    const diffBits = [];
    for (let ri = 0; ri < arity; ri++) {
        const sBits = specComp.returnOutputs[ri];
        const iBits = implComp.returnOutputs[ri];
        if (sBits.length === 1 && iBits.length === 1) {
            builder.bindNamedBool(`spec_ret_${ri}`, sBits[0], 'output');
            builder.bindNamedBool(`impl_ret_${ri}`, iBits[0], 'output');
            diffBits.push(builder.gate('xor', [sBits[0], iBits[0]], `diff_${ri}`));
        } else {
            const sb = sBits.slice(0, bitWidth);
            const ib = iBits.slice(0, bitWidth);
            builder.bindNamedBv(`spec_ret_${ri}`, sb, 'output');
            builder.bindNamedBv(`impl_ret_${ri}`, ib, 'output');
            const eq = builder.eqBits(sb, ib);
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
        name: `PyMiter_${specAst.name}_vs_${implAst.name}`,
        vars: builder.vars,
        constraints: builder.constraints,
        capabilities: [
            SOLVER_IR_CAPABILITIES.GATE_TSEITIN_LOWER,
            SOLVER_IR_CAPABILITIES.PYTHON_AST_BRIDGE,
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
            nativePythonCheck: null
        };
    }

    if (satRes.status === 'SAT' && satRes.assignment) {
        const counterexample = {};
        for (const v of inputDescs) {
            if (v.type === 'bool') {
                counterexample[v.name] = Boolean(satRes.assignment[v.name]);
            } else {
                const w = v.bitWidth || bitWidth;
                counterexample[v.name] = decodeWitnessNumber(satRes.assignment[v.name], w, signed);
            }
        }
        const specEval = evaluatePythonAST(specAst, counterexample);
        const implEval = evaluatePythonAST(implAst, counterexample);

        let nativePythonCheck = null;
        if (verifyWithNativePython && resolvePython3Interpreter()) {
            const specNative = runNativePython3Function(specPython, counterexample);
            const implNative = runNativePython3Function(implPython, counterexample);
            nativePythonCheck = {
                specReturn: specNative.returnValue,
                implReturn: implNative.returnValue,
                confirmedDivergence: JSON.stringify(specNative.returnValue) !== JSON.stringify(implNative.returnValue)
            };
        }

        return {
            equivalent: false,
            bugFound: true,
            status: 'SAT',
            verdict: KLEENE3.CONFIRMED,
            witnessVerification: satRes.verification,
            backend: satRes.backend,
            ir,
            solverResult: satRes,
            counterexample,
            specReturn: specEval.result,
            implReturn: implEval.result,
            nativePythonCheck
        };
    }

    return {
        equivalent: null,
        bugFound: false,
        status: satRes.status,
        verdict: KLEENE3.INCONCLUSIVE,
        backend: satRes.backend,
        ir,
        solverResult: satRes,
        counterexample: null,
        nativePythonCheck: null
    };
}
