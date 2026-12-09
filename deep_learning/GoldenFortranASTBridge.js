/**
 * GoldenFortranASTBridge.js — Structured Fortran 2018 AST Parser, Pretty-Printer,
 * B_phi (L_7~) + Kleene-3 (K_3) X-Hazard Analyzer, Deterministic QCSP DSL Translator,
 * and Bit-Exact GoldenSolverIR v3 Miter / Multi-Cycle BMC / Power-Flow Bug Finder.
 */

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
    compileAndRunFortranDriver,
    resolveGfortranCompiler
} from '../engine/fortran/GoldenFortranSatBackend.js';

const BANG = String.fromCharCode(33);
const F90_DIRECTIVE_PREFIX = `${BANG}$QCSP`;
const IR_NOT_PREFIX = BANG;

export const FORTRAN_AST_FORMAT = 'numerak-fortran-ast-v1';

// ---------------------------------------------------------------------------
// 1. Fortran 2018 Subset Lexer & Recursive-Descent AST Parser
// ---------------------------------------------------------------------------

function stripInlineCommentAndExtractDirective(rawLine) {
    let inSingle = false;
    let inDouble = false;
    for (let i = 0; i < rawLine.length; i++) {
        const ch = rawLine[i];
        if (ch === "'" && !inDouble) inSingle = !inSingle;
        else if (ch === '"' && !inSingle) inDouble = !inDouble;
        else if (ch === BANG && !inSingle && !inDouble) {
            const code = rawLine.slice(0, i).trim();
            const commentBody = rawLine.slice(i + 1).trim();
            if (/^\$QCSP\b/i.test(commentBody)) {
                return { code, directive: commentBody.replace(/^\$QCSP\s*/i, '').trim() };
            }
            return { code, directive: null };
        }
    }
    return { code: rawLine.trim(), directive: null };
}

function preprocessFortranLines(source) {
    const rawLines = String(source || '').split(/\r?\n/);
    const items = [];
    let pendingCode = '';
    let pendingLineNo = 1;

    for (let idx = 0; idx < rawLines.length; idx++) {
        const { code, directive } = stripInlineCommentAndExtractDirective(rawLines[idx]);
        if (directive) {
            items.push({ kind: 'directive', text: directive, line: idx + 1 });
        }
        if (!code) continue;
        const cleanLead = code.startsWith('&') ? code.slice(1).trim() : code;
        if (!pendingCode) pendingLineNo = idx + 1;
        if (cleanLead.endsWith('&')) {
            pendingCode += `${cleanLead.slice(0, -1).trim()} `;
        } else {
            const full = `${pendingCode}${cleanLead}`.trim();
            pendingCode = '';
            if (full) {
                for (const part of splitTopLevelSemicolons(full)) {
                    if (part) items.push({ kind: 'stmt', text: part, line: pendingLineNo });
                }
            }
        }
    }
    if (pendingCode.trim()) {
        items.push({ kind: 'stmt', text: pendingCode.trim(), line: pendingLineNo });
    }
    return items;
}

function splitTopLevelSemicolons(line) {
    const out = [];
    let depth = 0;
    let start = 0;
    for (let i = 0; i < line.length; i++) {
        const ch = line[i];
        if (ch === '(') depth++;
        else if (ch === ')') depth = Math.max(0, depth - 1);
        else if (ch === ';' && depth === 0) {
            out.push(line.slice(start, i).trim());
            start = i + 1;
        }
    }
    out.push(line.slice(start).trim());
    return out;
}

export function tokenizeFortranExpr(text) {
    const s = String(text || '');
    const tokens = [];
    let i = 0;

    while (i < s.length) {
        const ch = s[i];
        if (/\s/.test(ch)) {
            i++;
            continue;
        }
        if (ch === '.') {
            const dotMatch = s.slice(i).match(/^\.(TRUE|FALSE|AND|OR|NOT|EQV|NEQV|EQ|NE|LT|LE|GT|GE)\./i);
            if (dotMatch) {
                const kw = dotMatch[1].toUpperCase();
                if (kw === 'TRUE' || kw === 'FALSE') {
                    tokens.push({ type: 'bool', value: kw === 'TRUE' });
                } else {
                    tokens.push({ type: 'dotop', value: kw });
                }
                i += dotMatch[0].length;
                continue;
            }
        }
        if (/[0-9]/.test(ch)) {
            let j = i;
            while (j < s.length && /[0-9]/.test(s[j])) j++;
            const numVal = parseInt(s.slice(i, j), 10);
            if (s.slice(j).startsWith('_int32') || s.slice(j).startsWith('_INT32')) {
                j += 6;
            } else if (s.slice(j).startsWith('_int64') || s.slice(j).startsWith('_INT64')) {
                j += 6;
            }
            tokens.push({ type: 'int', value: numVal });
            i = j;
            continue;
        }
        if (/[A-Za-z_]/.test(ch)) {
            let j = i;
            while (j < s.length && /[A-Za-z0-9_]/.test(s[j])) j++;
            const ident = s.slice(i, j);
            tokens.push({ type: 'id', value: ident.toLowerCase(), raw: ident });
            i = j;
            continue;
        }
        const two = s.slice(i, i + 2);
        if (two === '==' || two === '/=' || two === '<=' || two === '>=' || two === '::' || two === '**') {
            tokens.push({ type: 'op', value: two });
            i += 2;
            continue;
        }
        if ('+-*/()<>,:='.includes(ch)) {
            tokens.push({ type: 'op', value: ch });
            i++;
            continue;
        }
        throw new SyntaxError(`Unexpected character '${ch}' in Fortran expression: ${s}`);
    }
    return tokens;
}

export function parseFortranExpr(text, { arrayNames = new Set() } = {}) {
    const tokens = Array.isArray(text) ? text : tokenizeFortranExpr(text);
    let pos = 0;

    const peek = () => tokens[pos] || null;
    const next = () => tokens[pos++] || null;
    const matchOp = (v) => {
        const t = peek();
        if (t && t.type === 'op' && t.value === v) {
            pos++;
            return true;
        }
        return false;
    };
    const matchDot = (...kws) => {
        const t = peek();
        if (t && t.type === 'dotop' && kws.includes(t.value)) {
            pos++;
            return t.value;
        }
        return null;
    };

    function parseEquiv() {
        let left = parseOr();
        while (true) {
            const dop = matchDot('EQV', 'NEQV');
            if (!dop) break;
            const right = parseOr();
            left = { kind: 'bin', op: dop === 'EQV' ? '==' : '/=', left, right };
        }
        return left;
    }

    function parseOr() {
        let left = parseAnd();
        while (matchDot('OR')) {
            const right = parseAnd();
            left = { kind: 'bin', op: 'or', left, right };
        }
        return left;
    }

    function parseAnd() {
        let left = parseNot();
        while (matchDot('AND')) {
            const right = parseNot();
            left = { kind: 'bin', op: 'and', left, right };
        }
        return left;
    }

    function parseNot() {
        if (matchDot('NOT')) {
            return { kind: 'unary', op: 'not', arg: parseNot() };
        }
        return parseRel();
    }

    function parseRel() {
        let left = parseAdd();
        const t = peek();
        if (t && t.type === 'op' && ['==', '/=', '<', '<=', '>', '>='].includes(t.value)) {
            pos++;
            const right = parseAdd();
            return { kind: 'bin', op: t.value, left, right };
        }
        const dop = matchDot('EQ', 'NE', 'LT', 'LE', 'GT', 'GE');
        if (dop) {
            const map = { EQ: '==', NE: '/=', LT: '<', LE: '<=', GT: '>', GE: '>=' };
            const right = parseAdd();
            return { kind: 'bin', op: map[dop], left, right };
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
        let left = parsePow();
        while (true) {
            if (matchOp('*')) left = { kind: 'bin', op: '*', left, right: parsePow() };
            else if (matchOp('/')) left = { kind: 'bin', op: '/', left, right: parsePow() };
            else break;
        }
        return left;
    }

    function parsePow() {
        let base = parseUnary();
        if (matchOp('**')) {
            const exp = parsePow();
            base = { kind: 'bin', op: '**', left: base, right: exp };
        }
        return base;
    }

    function parseUnary() {
        if (matchOp('-')) return { kind: 'unary', op: '-', arg: parseUnary() };
        if (matchOp('+')) return parseUnary();
        return parsePrimary();
    }

    function parsePrimary() {
        const t = peek();
        if (!t) throw new SyntaxError('Unexpected end of Fortran expression');
        if (t.type === 'int') {
            next();
            return { kind: 'lit', type: 'int', value: t.value };
        }
        if (t.type === 'bool') {
            next();
            return { kind: 'lit', type: 'bool', value: t.value };
        }
        if (matchOp('(')) {
            const inner = parseEquiv();
            if (!matchOp(')')) throw new SyntaxError('Expected closing parenthesis in Fortran expression');
            return inner;
        }
        if (t.type === 'id') {
            next();
            const name = t.value;
            if (matchOp('(')) {
                const args = [];
                if (!matchOp(')')) {
                    do {
                        args.push(parseEquiv());
                    } while (matchOp(','));
                    if (!matchOp(')')) throw new SyntaxError(`Expected ')' after call/index on '${name}'`);
                }
                if (arrayNames.has(name)) {
                    if (args.length !== 1) {
                        throw new SyntaxError(`Only 1D Fortran array indexing supported for '${name}'`);
                    }
                    return { kind: 'index', array: name, index: args[0] };
                }
                if (name === 'merge' && args.length === 3) {
                    return { kind: 'ternary', cond: args[2], whenTrue: args[0], whenFalse: args[1] };
                }
                if (name === 'int' && args.length >= 1) {
                    return args[0];
                }
                return { kind: 'call', fn: name, args };
            }
            return { kind: 'var', name };
        }
        throw new SyntaxError(`Unexpected Fortran token '${JSON.stringify(t)}'`);
    }

    const ast = parseEquiv();
    if (pos < tokens.length) {
        throw new SyntaxError(`Trailing token '${tokens[pos].value}' in Fortran expression`);
    }
    return ast;
}

function splitTopLevelCommas(str) {
    const parts = [];
    let depth = 0;
    let start = 0;
    for (let i = 0; i < str.length; i++) {
        const ch = str[i];
        if (ch === '(') depth++;
        else if (ch === ')') depth = Math.max(0, depth - 1);
        else if (ch === ',' && depth === 0) {
            parts.push(str.slice(start, i).trim());
            start = i + 1;
        }
    }
    const tail = str.slice(start).trim();
    if (tail) parts.push(tail);
    return parts;
}

/**
 * Parses a structured Fortran 90/2018 `SUBROUTINE` or `FUNCTION` into a canonical `FORTRAN_AST_FORMAT` AST.
 */
export function parseFortranToAST(fortranSource) {
    const items = preprocessFortranLines(fortranSource);
    let idx = 0;

    let unitKind = 'subroutine';
    let unitName = 'fortran_routine';
    let paramOrder = [];
    let resultVar = null;

    const vars = new Map();
    const arrayNames = new Set();
    const directives = {
        domains: new Map(),
        values: new Map(),
        bitWidths: new Map(),
        states: new Map(),
        invariants: [],
        collars: [],
        objectiveExprText: null
    };

    // Locate header
    while (idx < items.length && items[idx].kind === 'directive') {
        parseDirectiveItem(items[idx].text);
        idx++;
    }

    if (idx < items.length && items[idx].kind === 'stmt') {
        const hdr = items[idx].text;
        const subMatch = hdr.match(/^(?:pure\s+|elemental\s+)?subroutine\s+([A-Za-z_][A-Za-z0-9_]*)\s*\(([^)]*)\)/i);
        const fnMatch = hdr.match(/^(?:pure\s+|elemental\s+)?(?:integer(?:\s*\([^)]*\))?\s+|logical\s+)?function\s+([A-Za-z_][A-Za-z0-9_]*)\s*\(([^)]*)\)(?:\s*result\s*\(\s*([A-Za-z_][A-Za-z0-9_]*)\s*\))?/i);
        if (subMatch) {
            unitKind = 'subroutine';
            unitName = subMatch[1];
            paramOrder = subMatch[2].trim() ? subMatch[2].split(',').map((s) => s.trim().toLowerCase()).filter(Boolean) : [];
            idx++;
        } else if (fnMatch) {
            unitKind = 'function';
            unitName = fnMatch[1];
            paramOrder = fnMatch[2].trim() ? fnMatch[2].split(',').map((s) => s.trim().toLowerCase()).filter(Boolean) : [];
            resultVar = (fnMatch[3] || fnMatch[1]).toLowerCase();
            idx++;
        }
    }

    function parseDirectiveItem(raw) {
        const domM = raw.match(/^DOMAIN\s*\(\s*([A-Za-z_][A-Za-z0-9_]*)\s*,\s*(-?\d+)\s*,\s*(-?\d+)\s*\)$/i);
        if (domM) {
            directives.domains.set(domM[1].toLowerCase(), {
                lo: parseInt(domM[2], 10),
                hi: parseInt(domM[3], 10)
            });
            return;
        }
        const valM = raw.match(/^VALUES\s*\(\s*([A-Za-z_][A-Za-z0-9_]*)\s*,\s*(.+)\)$/i);
        if (valM) {
            const list = valM[2].split(',').map((v) => parseInt(v.trim(), 10));
            directives.values.set(valM[1].toLowerCase(), list);
            return;
        }
        const bvM = raw.match(/^BV\s*\(\s*([A-Za-z_][A-Za-z0-9_]*)\s*,\s*(\d+)\s*\)$/i);
        if (bvM) {
            directives.bitWidths.set(bvM[1].toLowerCase(), parseInt(bvM[2], 10));
            return;
        }
        const stM = raw.match(/^STATE\s*\(\s*([A-Za-z_][A-Za-z0-9_]*)\s*,\s*(-?\d+)\s*,\s*(-?\d+)\s*,\s*(-?\d+)\s*\)$/i);
        if (stM) {
            directives.states.set(stM[1].toLowerCase(), {
                init: parseInt(stM[2], 10),
                lo: parseInt(stM[3], 10),
                hi: parseInt(stM[4], 10)
            });
            return;
        }
        const invNamed = raw.match(/^(?:ASSERT|INVARIANT)\s+([A-Za-z_][A-Za-z0-9_]*)\s*:\s*(.+)$/i);
        if (invNamed) {
            directives.invariants.push({ name: invNamed[1].toLowerCase(), exprText: invNamed[2].trim() });
            return;
        }
        const invAnon = raw.match(/^(?:ASSERT|INVARIANT)\s*\((.+)\)$/i);
        if (invAnon) {
            directives.invariants.push({
                name: `assert_${directives.invariants.length}`,
                exprText: invAnon[1].trim()
            });
            return;
        }
        const colM = raw.match(/^COLLAR\s+([A-Za-z_][A-Za-z0-9_]*)(?:\s+PENALTY\s*=\s*(\d+))?\s*:\s*(.+)$/i);
        if (colM) {
            directives.collars.push({
                name: colM[1].toLowerCase(),
                penalty: colM[2] ? parseInt(colM[2], 10) : 10,
                exprText: colM[3].trim()
            });
            return;
        }
        const objM = raw.match(/^OBJECTIVE\s+(.+)$/i);
        if (objM) {
            directives.objectiveExprText = objM[1].trim();
        }
    }

    function parseDeclaration(stmt) {
        if (/^use\b/i.test(stmt) || /^implicit\s+none\b/i.test(stmt)) return true;
        const declM = stmt.match(/^(integer|logical)(?:\s*\([^)]*\))?((?:\s*,\s*[A-Za-z_][A-Za-z0-9_]*(?:\s*\([^)]*\))?)*)\s*(?:::)?\s*(.+)$/i);
        if (!declM) return false;
        // Guard against matching `integer_var = ...` when `::` is absent and first word is followed by `=`
        if (!stmt.includes('::') && /=/.test(declM[3]) && !/\bintent\b/i.test(declM[2] || '')) {
            // Still allow `integer a, b` without `=`
            if (/^[A-Za-z_][A-Za-z0-9_]*\s*=/.test(stmt.replace(/^(integer|logical)\s+/i, ''))) {
                // e.g. `integer x = 0` is a declaration with init
            }
        }
        const baseType = declM[1].toLowerCase() === 'logical' ? 'bool' : 'int';
        const attrPart = declM[2] || '';
        let intent = 'local';
        const intentM = attrPart.match(/intent\s*\(\s*(inout|in|out)\s*\)/i);
        if (intentM) intent = intentM[1].toLowerCase();

        const declItems = splitTopLevelCommas(declM[3]);
        for (const item of declItems) {
            const m = item.match(/^([A-Za-z_][A-Za-z0-9_]*)(?:\s*\(\s*(\d+)\s*\))?(?:\s*=\s*(.+))?$/);
            if (!m) continue;
            const vName = m[1].toLowerCase();
            const arrLen = m[2] ? parseInt(m[2], 10) : null;
            const initText = m[3] ? m[3].trim() : null;
            if (arrLen) arrayNames.add(vName);
            const inferredIntent = intent !== 'local'
                ? intent
                : (vName === resultVar ? 'out' : (paramOrder.includes(vName) ? 'inout' : 'local'));
            vars.set(vName, {
                name: vName,
                type: baseType,
                intent: inferredIntent,
                arrayLength: arrLen,
                initText
            });
        }
        return true;
    }

    function parseBlock(stopRe) {
        const body = [];
        while (idx < items.length) {
            const cur = items[idx];
            if (cur.kind === 'directive') {
                parseDirectiveItem(cur.text);
                idx++;
                continue;
            }
            const text = cur.text;
            if (stopRe.test(text)) break;
            if (/^end\s*(?:subroutine|function)\b/i.test(text) || /^end$/i.test(text)) {
                break;
            }
            if (/^return\b/i.test(text) || /^continue\b/i.test(text)) {
                idx++;
                continue;
            }
            if (body.length === 0 && parseDeclaration(text)) {
                idx++;
                continue;
            }
            if (text.includes('::') && parseDeclaration(text)) {
                idx++;
                continue;
            }

            // Multi-line IF (...) THEN
            const ifThenM = text.match(/^if\s*\((.+)\)\s*then$/i);
            if (ifThenM) {
                idx++;
                const branches = [];
                const firstCond = parseFortranExpr(ifThenM[1], { arrayNames });
                const firstStmts = parseBlock(/^(?:else\s*if\b|elseif\b|else\b|end\s*if\b|endif\b)/i);
                branches.push({ cond: firstCond, body: firstStmts });

                while (idx < items.length && items[idx].kind === 'stmt') {
                    const bTxt = items[idx].text;
                    const elifM = bTxt.match(/^(?:else\s*if|elseif)\s*\((.+)\)\s*then$/i);
                    if (elifM) {
                        idx++;
                        const c = parseFortranExpr(elifM[1], { arrayNames });
                        const b = parseBlock(/^(?:else\s*if\b|elseif\b|else\b|end\s*if\b|endif\b)/i);
                        branches.push({ cond: c, body: b });
                        continue;
                    }
                    if (/^else$/i.test(bTxt)) {
                        idx++;
                        const elseBody = parseBlock(/^(?:end\s*if\b|endif\b)/i);
                        branches.push({ cond: null, body: elseBody });
                        break;
                    }
                    break;
                }
                if (idx < items.length && /^(?:end\s*if\b|endif\b)/i.test(items[idx].text)) {
                    idx++;
                }
                body.push({ kind: 'if', branches, line: cur.line });
                continue;
            }

            // Single-line IF (cond) target = expr
            const singleIfM = findSingleLineIf(text);
            if (singleIfM) {
                const cond = parseFortranExpr(singleIfM.condText, { arrayNames });
                const assignStmt = parseAssignmentStmt(singleIfM.actionText, cur.line);
                body.push({
                    kind: 'if',
                    branches: [{ cond, body: [assignStmt] }],
                    line: cur.line
                });
                idx++;
                continue;
            }

            // Bounded DO loop: DO i = lo, hi[, step]
            const doM = text.match(/^do\s+([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.+)$/i);
            if (doM) {
                const loopVar = doM[1].toLowerCase();
                const bounds = splitTopLevelCommas(doM[2]);
                if (bounds.length < 2) {
                    throw new SyntaxError(`Invalid Fortran DO loop bounds at line ${cur.line}: '${text}'`);
                }
                if (!vars.has(loopVar)) {
                    vars.set(loopVar, { name: loopVar, type: 'int', intent: 'local', arrayLength: null, initText: null });
                }
                const startExpr = parseFortranExpr(bounds[0], { arrayNames });
                const endExpr = parseFortranExpr(bounds[1], { arrayNames });
                const stepExpr = bounds[2] ? parseFortranExpr(bounds[2], { arrayNames }) : { kind: 'lit', type: 'int', value: 1 };
                idx++;
                const loopBody = parseBlock(/^(?:end\s*do\b|enddo\b)/i);
                if (idx < items.length && /^(?:end\s*do\b|enddo\b)/i.test(items[idx].text)) {
                    idx++;
                }
                body.push({
                    kind: 'do',
                    loopVar,
                    start: startExpr,
                    end: endExpr,
                    step: stepExpr,
                    body: loopBody,
                    line: cur.line
                });
                continue;
            }

            // Assignment statement
            body.push(parseAssignmentStmt(text, cur.line));
            idx++;
        }
        return body;
    }

    function findSingleLineIf(stmt) {
        if (!/^if\s*\(/i.test(stmt)) return null;
        const openIdx = stmt.indexOf('(');
        let depth = 0;
        for (let i = openIdx; i < stmt.length; i++) {
            if (stmt[i] === '(') depth++;
            else if (stmt[i] === ')') {
                depth--;
                if (depth === 0) {
                    const condText = stmt.slice(openIdx + 1, i).trim();
                    const actionText = stmt.slice(i + 1).trim();
                    if (!actionText || /^then$/i.test(actionText)) return null;
                    return { condText, actionText };
                }
            }
        }
        return null;
    }

    function parseAssignmentStmt(stmt, lineNo) {
        // Split on top-level `=` (ignoring `==`, `/=`, `<=`, `>=`)
        let depth = 0;
        let eqPos = -1;
        for (let i = 0; i < stmt.length; i++) {
            const ch = stmt[i];
            if (ch === '(') depth++;
            else if (ch === ')') depth = Math.max(0, depth - 1);
            else if (ch === '=' && depth === 0) {
                const prev = stmt[i - 1] || '';
                const nxt = stmt[i + 1] || '';
                if (prev === '/' || prev === '<' || prev === '>' || prev === '=' || nxt === '=') continue;
                eqPos = i;
                break;
            }
        }
        if (eqPos < 0) {
            throw new SyntaxError(`Unsupported Fortran statement at line ${lineNo}: '${stmt}'`);
        }
        const lhsRaw = stmt.slice(0, eqPos).trim();
        const rhsRaw = stmt.slice(eqPos + 1).trim();
        const rhs = parseFortranExpr(rhsRaw, { arrayNames });

        const arrLhs = lhsRaw.match(/^([A-Za-z_][A-Za-z0-9_]*)\s*\((.+)\)$/);
        if (arrLhs) {
            const arrName = arrLhs[1].toLowerCase();
            const indexExpr = parseFortranExpr(arrLhs[2], { arrayNames });
            return { kind: 'assign_index', array: arrName, index: indexExpr, expr: rhs, line: lineNo };
        }
        const target = lhsRaw.toLowerCase();
        if (!vars.has(target)) {
            vars.set(target, {
                name: target,
                type: 'int',
                intent: target === resultVar ? 'out' : (paramOrder.includes(target) ? 'inout' : 'local'),
                arrayLength: null,
                initText: null
            });
        }
        return { kind: 'assign', target, expr: rhs, line: lineNo };
    }

    const body = parseBlock(/^end\s*(?:subroutine|function)\b|^end$/i);
    // Parse any trailing directives after body
    while (idx < items.length) {
        if (items[idx].kind === 'directive') parseDirectiveItem(items[idx].text);
        idx++;
    }

    // Refine intents for formal parameters when explicit INTENT was omitted
    const assignedTargets = new Set();
    collectAssignedTargets(body, assignedTargets);

    for (const pName of paramOrder) {
        if (!vars.has(pName)) {
            vars.set(pName, {
                name: pName,
                type: 'int',
                intent: assignedTargets.has(pName) ? 'out' : 'in',
                arrayLength: null,
                initText: null
            });
        } else {
            const v = vars.get(pName);
            if (v.intent === 'inout' && !assignedTargets.has(pName) && !directives.states.has(pName)) {
                v.intent = 'in';
            }
        }
    }
    if (unitKind === 'function' && resultVar && !vars.has(resultVar)) {
        vars.set(resultVar, { name: resultVar, type: 'int', intent: 'out', arrayLength: null, initText: null });
    }

    // Attach domain, values, bitwidth, and state metadata onto variable descriptors
    const varList = [];
    for (const v of vars.values()) {
        const st = directives.states.get(v.name) || null;
        const dom = directives.domains.get(v.name) || (st ? { lo: st.lo, hi: st.hi } : null);
        const vals = directives.values.get(v.name) || null;
        const bw = directives.bitWidths.get(v.name) || null;
        const initExpr = v.initText ? parseFortranExpr(v.initText, { arrayNames }) : null;
        varList.push({
            ...v,
            domain: dom,
            discreteValues: vals,
            bitWidth: bw,
            stateSpec: st,
            initExpr
        });
    }

    const invariants = directives.invariants.map((inv) => ({
        name: inv.name,
        exprText: inv.exprText,
        ast: parseFortranExpr(inv.exprText, { arrayNames })
    }));
    const collars = directives.collars.map((col) => ({
        name: col.name,
        penalty: col.penalty,
        exprText: col.exprText,
        ast: parseFortranExpr(col.exprText, { arrayNames })
    }));
    const objectiveAst = directives.objectiveExprText
        ? parseFortranExpr(directives.objectiveExprText, { arrayNames })
        : null;

    return {
        format: FORTRAN_AST_FORMAT,
        unitKind,
        name: unitName,
        params: paramOrder,
        resultVar,
        vars: varList,
        body,
        invariants,
        collars,
        objective: objectiveAst ? { exprText: directives.objectiveExprText, ast: objectiveAst } : null
    };
}

function collectAssignedTargets(stmts, setOut) {
    for (const st of stmts) {
        if (st.kind === 'assign') setOut.add(st.target);
        else if (st.kind === 'assign_index') setOut.add(st.array);
        else if (st.kind === 'if') {
            for (const b of st.branches) collectAssignedTargets(b.body, setOut);
        } else if (st.kind === 'do') {
            setOut.add(st.loopVar);
            collectAssignedTargets(st.body, setOut);
        }
    }
}

// ---------------------------------------------------------------------------
// 2. Fortran 2018 Pretty-Printer (`printFortranFromAST`) & Direct AST Interpreter
// ---------------------------------------------------------------------------

export function printFortranExpr(expr) {
    if (!expr) return '0';
    switch (expr.kind) {
        case 'lit':
            if (expr.type === 'bool' || typeof expr.value === 'boolean') {
                return expr.value ? '.true.' : '.false.';
            }
            return `${Math.trunc(Number(expr.value))}`;
        case 'var':
            return expr.name;
        case 'index':
            return `${expr.array}(${printFortranExpr(expr.index)})`;
        case 'unary':
            if (expr.op === 'not') return `(.not. (${printFortranExpr(expr.arg)}))`;
            return `(-(${printFortranExpr(expr.arg)}))`;
        case 'ternary':
            return `merge(${printFortranExpr(expr.whenTrue)}, ${printFortranExpr(expr.whenFalse)}, ${printFortranExpr(expr.cond)})`;
        case 'call':
            return `${expr.fn}(${expr.args.map(printFortranExpr).join(', ')})`;
        case 'bin': {
            const l = printFortranExpr(expr.left);
            const r = printFortranExpr(expr.right);
            if (expr.op === 'and') return `((${l}) .and. (${r}))`;
            if (expr.op === 'or') return `((${l}) .or. (${r}))`;
            if (expr.op === '<>') return `((${l}) /= (${r}))`;
            if (expr.op === '%') return `mod(${l}, ${r})`;
            if (expr.op === '^') return `((${l}) ** (${r}))`;
            return `((${l}) ${expr.op} (${r}))`;
        }
        default:
            throw new Error(`Unsupported Fortran AST expr kind '${expr.kind}'`);
    }
}

export function printFortranFromAST(ast) {
    const lines = [];
    const params = ast.params && ast.params.length > 0 ? ast.params.join(', ') : '';
    if (ast.unitKind === 'function') {
        const resClause = ast.resultVar && ast.resultVar !== ast.name.toLowerCase()
            ? ` result(${ast.resultVar})`
            : '';
        lines.push(`pure function ${ast.name}(${params})${resClause}`);
    } else {
        lines.push(`subroutine ${ast.name}(${params})`);
    }
    lines.push('  use, intrinsic :: iso_fortran_env, only: int32');
    lines.push('  implicit none');

    for (const v of ast.vars || []) {
        if (v.domain) {
            lines.push(`  ${F90_DIRECTIVE_PREFIX} DOMAIN(${v.name}, ${v.domain.lo}, ${v.domain.hi})`);
        } else if (v.discreteValues) {
            lines.push(`  ${F90_DIRECTIVE_PREFIX} VALUES(${v.name}, ${v.discreteValues.join(', ')})`);
        }
        if (v.bitWidth) {
            lines.push(`  ${F90_DIRECTIVE_PREFIX} BV(${v.name}, ${v.bitWidth})`);
        }
        if (v.stateSpec) {
            lines.push(`  ${F90_DIRECTIVE_PREFIX} STATE(${v.name}, ${v.stateSpec.init}, ${v.stateSpec.lo}, ${v.stateSpec.hi})`);
        }
        const fType = v.type === 'bool' ? 'logical' : 'integer(int32)';
        const intentAttr = ast.params.includes(v.name) && v.intent && v.intent !== 'local'
            ? `, intent(${v.intent})`
            : '';
        const arrSuffix = v.arrayLength ? `(${v.arrayLength})` : '';
        lines.push(`  ${fType}${intentAttr} :: ${v.name}${arrSuffix}`);
    }

    for (const inv of ast.invariants || []) {
        lines.push(`  ${F90_DIRECTIVE_PREFIX} INVARIANT ${inv.name}: ${printFortranExpr(inv.ast)}`);
    }
    for (const col of ast.collars || []) {
        lines.push(`  ${F90_DIRECTIVE_PREFIX} COLLAR ${col.name} PENALTY=${col.penalty}: ${printFortranExpr(col.ast)}`);
    }
    if (ast.objective?.ast) {
        lines.push(`  ${F90_DIRECTIVE_PREFIX} OBJECTIVE ${printFortranExpr(ast.objective.ast)}`);
    }

    for (const v of ast.vars || []) {
        if (v.initExpr && v.intent === 'local') {
            lines.push(`  ${v.name} = ${printFortranExpr(v.initExpr)}`);
        }
    }

    const emitStmts = (stmts, indent) => {
        for (const st of stmts) {
            if (st.kind === 'assign') {
                lines.push(`${indent}${st.target} = ${printFortranExpr(st.expr)}`);
            } else if (st.kind === 'assign_index') {
                lines.push(`${indent}${st.array}(${printFortranExpr(st.index)}) = ${printFortranExpr(st.expr)}`);
            } else if (st.kind === 'if') {
                st.branches.forEach((b, bi) => {
                    if (bi === 0) {
                        lines.push(`${indent}if (${printFortranExpr(b.cond)}) then`);
                    } else if (b.cond) {
                        lines.push(`${indent}else if (${printFortranExpr(b.cond)}) then`);
                    } else {
                        lines.push(`${indent}else`);
                    }
                    emitStmts(b.body, `${indent}  `);
                });
                lines.push(`${indent}end if`);
            } else if (st.kind === 'do') {
                const stepVal = st.step?.kind === 'lit' ? st.step.value : null;
                const stepPart = stepVal === 1 ? '' : `, ${printFortranExpr(st.step)}`;
                lines.push(`${indent}do ${st.loopVar} = ${printFortranExpr(st.start)}, ${printFortranExpr(st.end)}${stepPart}`);
                emitStmts(st.body, `${indent}  `);
                lines.push(`${indent}end do`);
            }
        }
    };

    emitStmts(ast.body || [], '  ');
    lines.push(ast.unitKind === 'function' ? `end function ${ast.name}` : `end subroutine ${ast.name}`);
    return `${lines.join('\n')}\n`;
}

/**
 * Pure-integer operational evaluator for a parsed Fortran AST over a concrete input map.
 */
export function evaluateFortranAST(astOrSrc, inputs = {}) {
    const ast = typeof astOrSrc === 'string' ? parseFortranToAST(astOrSrc) : astOrSrc;
    const env = new Map();
    const maskMap = new Map();

    for (const v of ast.vars) {
        if (v.bitWidth) maskMap.set(v.name, (1 << v.bitWidth) - 1);
        if (v.arrayLength) {
            const arr = new Array(v.arrayLength).fill(0);
            if (Array.isArray(inputs[v.name])) {
                for (let i = 0; i < Math.min(v.arrayLength, inputs[v.name].length); i++) {
                    arr[i] = inputs[v.name][i] | 0;
                }
            }
            env.set(v.name, arr);
        } else if (v.name in inputs) {
            const val = v.type === 'bool' ? Boolean(inputs[v.name]) : (inputs[v.name] | 0);
            env.set(v.name, maskMap.has(v.name) ? (val & maskMap.get(v.name)) : val);
        } else if (v.stateSpec) {
            env.set(v.name, v.stateSpec.init | 0);
        } else if (v.initExpr) {
            env.set(v.name, evalExpr(v.initExpr));
        } else {
            env.set(v.name, v.type === 'bool' ? false : 0);
        }
    }

    function evalExpr(e) {
        switch (e.kind) {
            case 'lit':
                return e.type === 'bool' ? Boolean(e.value) : (e.value | 0);
            case 'var':
                return env.get(e.name);
            case 'index': {
                const arr = env.get(e.array);
                const idx1 = evalExpr(e.index) | 0;
                return arr ? (arr[idx1 - 1] ?? 0) : 0;
            }
            case 'unary':
                if (e.op === 'not') return !Boolean(evalExpr(e.arg));
                return -(evalExpr(e.arg) | 0);
            case 'ternary':
                return Boolean(evalExpr(e.cond)) ? evalExpr(e.whenTrue) : evalExpr(e.whenFalse);
            case 'call': {
                const args = e.args.map(evalExpr);
                switch (e.fn) {
                    case 'abs': return Math.abs(args[0] | 0);
                    case 'min': return Math.min(...args.map((x) => x | 0));
                    case 'max': return Math.max(...args.map((x) => x | 0));
                    case 'mod': return (args[1] | 0) === 0 ? 0 : ((args[0] | 0) % (args[1] | 0));
                    case 'iand': return (args[0] | 0) & (args[1] | 0);
                    case 'ior': return (args[0] | 0) | (args[1] | 0);
                    case 'ieor': return (args[0] | 0) ^ (args[1] | 0);
                    case 'not': return ~(args[0] | 0);
                    case 'ishft': {
                        const sh = args[1] | 0;
                        return sh >= 0 ? ((args[0] | 0) << sh) : ((args[0] >>> 0) >>> (-sh));
                    }
                    case 'ibits': {
                        const pos = args[1] | 0;
                        const len = args[2] | 0;
                        const mask = len >= 31 ? 0x7fffffff : ((1 << len) - 1);
                        return ((args[0] >>> pos) & mask) | 0;
                    }
                    default:
                        throw new Error(`Unsupported Fortran intrinsic '${e.fn}' in evaluateFortranAST`);
                }
            }
            case 'bin': {
                const l = evalExpr(e.left);
                const r = evalExpr(e.right);
                switch (e.op) {
                    case '+': return ((l | 0) + (r | 0)) | 0;
                    case '-': return ((l | 0) - (r | 0)) | 0;
                    case '*': return Math.imul(l | 0, r | 0);
                    case '/': return (r | 0) === 0 ? 0 : Math.trunc((l | 0) / (r | 0));
                    case '**': return Math.trunc(Math.pow(l | 0, Math.max(0, r | 0)));
                    case '==': return l === r;
                    case '/=': return l !== r;
                    case '<': return (l | 0) < (r | 0);
                    case '<=': return (l | 0) <= (r | 0);
                    case '>': return (l | 0) > (r | 0);
                    case '>=': return (l | 0) >= (r | 0);
                    case 'and': return Boolean(l) && Boolean(r);
                    case 'or': return Boolean(l) || Boolean(r);
                    default:
                        throw new Error(`Unsupported Fortran operator '${e.op}'`);
                }
            }
            default:
                throw new Error(`Unknown expression kind '${e.kind}'`);
        }
    }

    function execStmts(stmts) {
        for (const st of stmts) {
            if (st.kind === 'assign') {
                let v = evalExpr(st.expr);
                if (typeof v === 'number' && maskMap.has(st.target)) {
                    v &= maskMap.get(st.target);
                }
                env.set(st.target, v);
            } else if (st.kind === 'assign_index') {
                const arr = env.get(st.array);
                const idx1 = evalExpr(st.index) | 0;
                if (arr && idx1 >= 1 && idx1 <= arr.length) {
                    arr[idx1 - 1] = evalExpr(st.expr) | 0;
                }
            } else if (st.kind === 'if') {
                for (const b of st.branches) {
                    if (!b.cond || Boolean(evalExpr(b.cond))) {
                        execStmts(b.body);
                        break;
                    }
                }
            } else if (st.kind === 'do') {
                const lo = evalExpr(st.start) | 0;
                const hi = evalExpr(st.end) | 0;
                const step = evalExpr(st.step) | 0;
                if (step === 0) throw new Error('Fortran DO loop step cannot be 0');
                for (let iv = lo; step > 0 ? iv <= hi : iv >= hi; iv += step) {
                    env.set(st.loopVar, iv);
                    execStmts(st.body);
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
    const allInvariantsOk = invariantVerdicts.every((x) => x.ok);
    const objectiveValue = ast.objective
        ? Number(evalExpr(ast.objective.ast))
        : (ast.resultVar ? Number(env.get(ast.resultVar)) : null);

    return {
        env: stateOut,
        result: ast.resultVar ? env.get(ast.resultVar) : null,
        invariants: invariantVerdicts,
        allInvariantsOk,
        verdict: allInvariantsOk ? KLEENE3.CONFIRMED : KLEENE3.REFUTED,
        objectiveValue
    };
}

// ---------------------------------------------------------------------------
// 3. Unified B_phi (L_7~) & Kleene-3 (K_3) Symbolic X-Hazard & Branch Analyzer
// ---------------------------------------------------------------------------

export function kleene3ToBPhiRung(k3) {
    if (k3 === KLEENE3.CONFIRMED) return 13;
    if (k3 === KLEENE3.REFUTED) return 0;
    return 5; // Canonical L_7~ lower-inconclusive X-rung (complement 13 - 5 = 8)
}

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
 * Statically & symbolically analyzes a Fortran/RTL AST over `B_phi` (`L_7~`) and `KLEENE3` (`K_3`),
 * detecting:
 *   1. Uninitialized local / output reads (`UNINITIALIZED_READ`)
 *   2. Partial conditional branch definitions (`PARTIAL_BRANCH_WRITE`)
 *   3. RTL X-optimism mux hazards (`IF (cond)` where `cond` is `INCONCLUSIVE` and branches disagree,
 *      which naive 2-valued Verilog `if/else` silently collapses to the `else` branch).
 */
export function analyzeFortranASTKleeneHazards(astOrSrc, { inputStates = {} } = {}) {
    const ast = typeof astOrSrc === 'string' ? parseFortranToAST(astOrSrc) : astOrSrc;
    const deMorganOk = verifyL7DeMorgan();
    const hazards = [];

    // State per variable: { defined: KLEENE3, bphiRung: 0..13, knownValue: number|boolean|null }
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
                const boolBphi = Boolean(spec) ? 13 : 0;
                sym.set(v.name, { defined: KLEENE3.CONFIRMED, bphiRung: boolBphi, knownValue: spec });
            }
        } else if (v.intent === 'in' || v.intent === 'inout' || v.stateSpec || v.initExpr) {
            sym.set(v.name, { defined: KLEENE3.CONFIRMED, bphiRung: 13, knownValue: null });
        } else {
            sym.set(v.name, { defined: KLEENE3.REFUTED, bphiRung: 0, knownValue: null });
        }
    }

    function evalSymExpr(e, stateMap, lineNo) {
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
                        kind: 'UNINITIALIZED_READ',
                        variable: e.name,
                        line: lineNo,
                        verdict: KLEENE3.INCONCLUSIVE,
                        detail: `Variable '${e.name}' read before confirmed initialization`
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
            case 'unary': {
                const a = evalSymExpr(e.arg, stateMap, lineNo);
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
                    knownValue: typeof a.knownValue === 'number' ? -a.knownValue : null
                };
            }
            case 'bin': {
                const l = evalSymExpr(e.left, stateMap, lineNo);
                const r = evalSymExpr(e.right, stateMap, lineNo);
                // Strong Kleene-3 / B_phi De Morgan lattice absorption: FALSE .AND. X = FALSE, TRUE .OR. X = TRUE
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
                // Bitwise AND with 0 absorbs X
                if (e.op === '*' && ((l.defined === KLEENE3.CONFIRMED && l.knownValue === 0) || (r.defined === KLEENE3.CONFIRMED && r.knownValue === 0))) {
                    return { defined: KLEENE3.CONFIRMED, bphiRung: 13, truthK3: KLEENE3.CONFIRMED, knownValue: 0 };
                }
                const def = (l.defined === KLEENE3.CONFIRMED && r.defined === KLEENE3.CONFIRMED)
                    ? KLEENE3.CONFIRMED
                    : KLEENE3.INCONCLUSIVE;
                return {
                    defined: def,
                    bphiRung: def === KLEENE3.CONFIRMED ? 13 : 5,
                    truthK3: def,
                    knownValue: null
                };
            }
            case 'ternary': {
                const c = evalSymExpr(e.cond, stateMap, lineNo);
                const t = evalSymExpr(e.whenTrue, stateMap, lineNo);
                const f = evalSymExpr(e.whenFalse, stateMap, lineNo);
                if (c.truthK3 === KLEENE3.CONFIRMED) return t;
                if (c.truthK3 === KLEENE3.REFUTED) return f;
                // Consensus rule in K_3: MERGE(a, a, X) == a when both branches are confirmed equal
                if (t.defined === KLEENE3.CONFIRMED && f.defined === KLEENE3.CONFIRMED &&
                    t.knownValue !== null && t.knownValue === f.knownValue) {
                    return t;
                }
                return { defined: KLEENE3.INCONCLUSIVE, bphiRung: 5, truthK3: KLEENE3.INCONCLUSIVE, knownValue: null };
            }
            case 'call': {
                const args = e.args.map((a) => evalSymExpr(a, stateMap, lineNo));
                if (e.fn === 'iand' && args.some((a) => a.defined === KLEENE3.CONFIRMED && a.knownValue === 0)) {
                    return { defined: KLEENE3.CONFIRMED, bphiRung: 13, truthK3: KLEENE3.CONFIRMED, knownValue: 0 };
                }
                const allDef = args.every((a) => a.defined === KLEENE3.CONFIRMED);
                return {
                    defined: allDef ? KLEENE3.CONFIRMED : KLEENE3.INCONCLUSIVE,
                    bphiRung: allDef ? 13 : 5,
                    truthK3: allDef ? KLEENE3.CONFIRMED : KLEENE3.INCONCLUSIVE,
                    knownValue: null
                };
            }
            case 'index': {
                const idxS = evalSymExpr(e.index, stateMap, lineNo);
                const arrS = stateMap.get(e.array) || { defined: KLEENE3.CONFIRMED, bphiRung: 13, knownValue: null };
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

    function walkStmts(stmts, stateMap) {
        for (const st of stmts) {
            if (st.kind === 'assign') {
                const ev = evalSymExpr(st.expr, stateMap, st.line);
                stateMap.set(st.target, {
                    defined: ev.defined,
                    bphiRung: ev.bphiRung,
                    knownValue: ev.knownValue
                });
            } else if (st.kind === 'assign_index') {
                const idxEv = evalSymExpr(st.index, stateMap, st.line);
                const valEv = evalSymExpr(st.expr, stateMap, st.line);
                const ok = idxEv.defined === KLEENE3.CONFIRMED && valEv.defined === KLEENE3.CONFIRMED;
                stateMap.set(st.array, {
                    defined: ok ? KLEENE3.CONFIRMED : KLEENE3.INCONCLUSIVE,
                    bphiRung: ok ? 13 : 5,
                    knownValue: null
                });
            } else if (st.kind === 'if') {
                const hasElse = st.branches.some((b) => b.cond === null);
                const condResults = st.branches.map((b) => (b.cond ? evalSymExpr(b.cond, stateMap, st.line) : null));
                const branchStates = st.branches.map((b) => {
                    const sub = cloneSym(stateMap);
                    walkStmts(b.body, sub);
                    return sub;
                });
                if (!hasElse) {
                    branchStates.push(cloneSym(stateMap));
                }

                const anyXCond = condResults.some((c) => c && c.defined !== KLEENE3.CONFIRMED);
                for (const key of stateMap.keys()) {
                    const vals = branchStates.map((bs) => bs.get(key));
                    const someDef = vals.some((x) => x.defined === KLEENE3.CONFIRMED);
                    const someUninit = vals.some((x) => x.defined === KLEENE3.REFUTED);
                    if (someDef && someUninit) {
                        hazards.push({
                            kind: 'PARTIAL_BRANCH_WRITE',
                            variable: key,
                            line: st.line,
                            verdict: KLEENE3.INCONCLUSIVE,
                            detail: `Variable '${key}' assigned on some IF branches and left uninitialized on others`
                        });
                    }
                    const allConfirmed = vals.every((x) => x.defined === KLEENE3.CONFIRMED);
                    const sameKnown = allConfirmed && vals[0].knownValue !== null &&
                        vals.every((x) => x.knownValue === vals[0].knownValue);

                    if (anyXCond) {
                        const changedInBranch = vals.some((x, bi) => {
                            const orig = stateMap.get(key);
                            return x.knownValue !== orig.knownValue || x.defined !== orig.defined || bi > 0;
                        });
                        // Check if branches actually write different expressions/values to `key`
                        const writtenInBranch = st.branches.some((b) => {
                            const s = new Set();
                            collectAssignedTargets(b.body, s);
                            return s.has(key);
                        });
                        if (writtenInBranch && !sameKnown && changedInBranch) {
                            hazards.push({
                                kind: 'X_OPTIMISM_MUX_HAZARD',
                                variable: key,
                                line: st.line,
                                verdict: KLEENE3.INCONCLUSIVE,
                                detail: `IF condition is Kleene-3 INCONCLUSIVE (X) while branches assign potentially distinct values to '${key}'`
                            });
                            stateMap.set(key, { defined: KLEENE3.INCONCLUSIVE, bphiRung: 5, knownValue: null });
                            continue;
                        }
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
            } else if (st.kind === 'do') {
                stateMap.set(st.loopVar, { defined: KLEENE3.CONFIRMED, bphiRung: 13, knownValue: null });
                walkStmts(st.body, stateMap);
            }
        }
    }

    walkStmts(ast.body, sym);

    // Check outputs for uninitialized or X-tainted final state
    for (const v of ast.vars) {
        if (v.intent === 'out') {
            const finalS = sym.get(v.name);
            if (finalS.defined === KLEENE3.REFUTED) {
                hazards.push({
                    kind: 'UNASSIGNED_OUTPUT',
                    variable: v.name,
                    line: 0,
                    verdict: KLEENE3.REFUTED,
                    detail: `Output variable '${v.name}' is never assigned`
                });
            }
        }
    }

    const finalStates = {};
    for (const [k, v] of sym.entries()) {
        finalStates[k] = {
            defined: v.defined,
            bphiRung: v.bphiRung,
            kleene3: projectBPhiToKleene3(v.bphiRung),
            knownValue: v.knownValue
        };
    }

    return {
        routine: ast.name,
        bphiLattice: FIB_CLOSED_L7,
        deMorganVerified: deMorganOk,
        kleene3Firewall: true,
        hazards,
        hazardFree: hazards.length === 0,
        verdict: hazards.some((h) => h.verdict === KLEENE3.REFUTED)
            ? KLEENE3.REFUTED
            : (hazards.length > 0 ? KLEENE3.INCONCLUSIVE : KLEENE3.CONFIRMED),
        finalStates
    };
}

// ---------------------------------------------------------------------------
// 4. Deterministic Bidirectional Translation: Fortran AST <-> QCSP DSL
// ---------------------------------------------------------------------------

function evalConstInt(expr, loopEnv) {
    if (expr.kind === 'lit') return expr.value | 0;
    if (expr.kind === 'var' && loopEnv.has(expr.name)) return loopEnv.get(expr.name) | 0;
    if (expr.kind === 'unary' && expr.op === '-') return -evalConstInt(expr.arg, loopEnv);
    if (expr.kind === 'bin') {
        const l = evalConstInt(expr.left, loopEnv);
        const r = evalConstInt(expr.right, loopEnv);
        if (expr.op === '+') return l + r;
        if (expr.op === '-') return l - r;
        if (expr.op === '*') return l * r;
    }
    throw new Error(`Bounded Fortran DO loop requires compile-time integer bounds, got '${printFortranExpr(expr)}'`);
}

function substFortranExpr(expr, ssaMap, loopEnv, arrayElemSsa) {
    switch (expr.kind) {
        case 'lit':
            return expr;
        case 'var':
            if (loopEnv.has(expr.name)) {
                return { kind: 'lit', type: 'int', value: loopEnv.get(expr.name) };
            }
            return { kind: 'var', name: ssaMap.get(expr.name) || expr.name };
        case 'index': {
            const idxVal = evalConstInt(expr.index, loopEnv);
            const elemKey = `${expr.array}_${idxVal}`;
            return { kind: 'var', name: arrayElemSsa.get(elemKey) || elemKey };
        }
        case 'unary':
            return { kind: 'unary', op: expr.op, arg: substFortranExpr(expr.arg, ssaMap, loopEnv, arrayElemSsa) };
        case 'ternary':
            return {
                kind: 'ternary',
                cond: substFortranExpr(expr.cond, ssaMap, loopEnv, arrayElemSsa),
                whenTrue: substFortranExpr(expr.whenTrue, ssaMap, loopEnv, arrayElemSsa),
                whenFalse: substFortranExpr(expr.whenFalse, ssaMap, loopEnv, arrayElemSsa)
            };
        case 'call':
            return {
                kind: 'call',
                fn: expr.fn,
                args: expr.args.map((a) => substFortranExpr(a, ssaMap, loopEnv, arrayElemSsa))
            };
        case 'bin':
            return {
                kind: 'bin',
                op: expr.op,
                left: substFortranExpr(expr.left, ssaMap, loopEnv, arrayElemSsa),
                right: substFortranExpr(expr.right, ssaMap, loopEnv, arrayElemSsa)
            };
        default:
            return expr;
    }
}

/**
 * Lowers a Fortran AST into unrolled SSA `let` bindings (`[{ name, expr, origTarget }]`)
 * and final variable name map.
 */
export function lowerFortranASTToSSA(ast) {
    const ssaLets = [];
    const ssaMap = new Map();
    const arrayElemSsa = new Map();
    const loopEnv = new Map();
    let versionCounter = 0;

    for (const v of ast.vars) {
        if (v.arrayLength) {
            for (let i = 1; i <= v.arrayLength; i++) {
                const ek = `${v.name}_${i}`;
                arrayElemSsa.set(ek, ek);
            }
        } else if (v.intent === 'in' || v.intent === 'inout' || v.stateSpec) {
            ssaMap.set(v.name, v.name);
        } else if (v.initExpr) {
            const sName = `${v.name}_s${versionCounter++}`;
            ssaLets.push({ name: sName, expr: substFortranExpr(v.initExpr, ssaMap, loopEnv, arrayElemSsa), origTarget: v.name });
            ssaMap.set(v.name, sName);
        } else {
            ssaMap.set(v.name, '0_init');
        }
    }

    const resolveCurrExpr = (varName) => {
        const cur = ssaMap.get(varName);
        if (!cur || cur === '0_init') return { kind: 'lit', type: 'int', value: 0 };
        return { kind: 'var', name: cur };
    };

    function unrollStmts(stmts, curSsa, curArrSsa) {
        for (const st of stmts) {
            if (st.kind === 'assign') {
                if (loopEnv.has(st.target)) {
                    throw new Error(`Cannot mutate active DO loop index '${st.target}'`);
                }
                const rhs = substFortranExpr(st.expr, curSsa, loopEnv, curArrSsa);
                const sName = `${st.target}_s${versionCounter++}`;
                ssaLets.push({ name: sName, expr: rhs, origTarget: st.target });
                curSsa.set(st.target, sName);
            } else if (st.kind === 'assign_index') {
                const idxVal = evalConstInt(st.index, loopEnv);
                const ek = `${st.array}_${idxVal}`;
                const rhs = substFortranExpr(st.expr, curSsa, loopEnv, curArrSsa);
                const sName = `${ek}_s${versionCounter++}`;
                ssaLets.push({ name: sName, expr: rhs, origTarget: ek });
                curArrSsa.set(ek, sName);
            } else if (st.kind === 'do') {
                const lo = evalConstInt(st.start, loopEnv);
                const hi = evalConstInt(st.end, loopEnv);
                const step = evalConstInt(st.step, loopEnv);
                if (step === 0) throw new Error('Fortran DO step cannot be 0');
                for (let iv = lo; step > 0 ? iv <= hi : iv >= hi; iv += step) {
                    loopEnv.set(st.loopVar, iv);
                    unrollStmts(st.body, curSsa, curArrSsa);
                }
                loopEnv.delete(st.loopVar);
            } else if (st.kind === 'if') {
                // Evaluate branch conditions in current SSA state, unroll each branch on a cloned SSA map,
                // and merge mutated variables back with nested ternary `cond ? branchVal : fallbackVal`.
                const branchInfos = st.branches.map((b) => {
                    const condExpr = b.cond ? substFortranExpr(b.cond, curSsa, loopEnv, curArrSsa) : null;
                    const subSsa = new Map(curSsa);
                    const subArr = new Map(curArrSsa);
                    unrollStmts(b.body, subSsa, subArr);
                    return { condExpr, subSsa, subArr };
                });

                const mergeMap = (targetMap, getBranchMap, isArrayMap) => {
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
                            : (isArrayMap ? nameToExpr(baseName) : resolveCurrExpr(k));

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
                        const mergedName = `${k}_m${versionCounter++}`;
                        ssaLets.push({ name: mergedName, expr: accExpr, origTarget: k });
                        targetMap.set(k, mergedName);
                    }
                };

                const nameToExpr = (nm) => (!nm || nm === '0_init'
                    ? { kind: 'lit', type: 'int', value: 0 }
                    : { kind: 'var', name: nm });

                mergeMap(curSsa, (bi) => bi.subSsa, false);
                mergeMap(curArrSsa, (bi) => bi.subArr, true);
            }
        }
    }

    unrollStmts(ast.body, ssaMap, arrayElemSsa);

    return {
        ssaLets,
        finalSsaMap: ssaMap,
        finalArraySsaMap: arrayElemSsa
    };
}

export function fortranExprToQcspDslExpr(expr) {
    switch (expr.kind) {
        case 'lit':
            if (expr.type === 'bool' || typeof expr.value === 'boolean') {
                return expr.value ? 'true' : 'false';
            }
            return `${Math.trunc(Number(expr.value))}`;
        case 'var':
            return expr.name;
        case 'unary':
            if (expr.op === 'not') return `(not (${fortranExprToQcspDslExpr(expr.arg)}))`;
            return `(-(${fortranExprToQcspDslExpr(expr.arg)}))`;
        case 'ternary':
            return `((${fortranExprToQcspDslExpr(expr.cond)}) ? (${fortranExprToQcspDslExpr(expr.whenTrue)}) : (${fortranExprToQcspDslExpr(expr.whenFalse)}))`;
        case 'call': {
            const args = expr.args.map(fortranExprToQcspDslExpr);
            switch (expr.fn) {
                case 'abs': return `abs(${args[0]})`;
                case 'min': return `min(${args.join(', ')})`;
                case 'max': return `max(${args.join(', ')})`;
                case 'mod': return `((${args[0]}) % (${args[1]}))`;
                case 'iand': return `band(${args[0]}, ${args[1]})`;
                case 'ior': return `bor(${args[0]}, ${args[1]})`;
                case 'ieor': return `xor(${args[0]}, ${args[1]})`;
                case 'ishft': {
                    const rawShift = expr.args[1]?.kind === 'lit' ? expr.args[1].value : null;
                    if (rawShift !== null && rawShift >= 0) {
                        return `((${args[0]}) * ${1 << rawShift})`;
                    }
                    if (rawShift !== null && rawShift < 0) {
                        return `floor((${args[0]}) / ${1 << (-rawShift)})`;
                    }
                    return `((${args[0]}) * (2 ^ (${args[1]})))`;
                }
                default:
                    return `${expr.fn}(${args.join(', ')})`;
            }
        }
        case 'bin': {
            const l = fortranExprToQcspDslExpr(expr.left);
            const r = fortranExprToQcspDslExpr(expr.right);
            if (expr.op === '/=') return `((${l}) <> (${r}))`;
            if (expr.op === '**') return `((${l}) ^ (${r}))`;
            if (expr.op === '/') return `floor((${l}) / (${r}))`;
            return `((${l}) ${expr.op} (${r}))`;
        }
        default:
            throw new Error(`Cannot lower Fortran AST expr '${expr.kind}' to QCSP DSL`);
    }
}

/**
 * Deterministically compiles a Fortran AST (or Fortran 90/2018 source text) into a canonical
 * `GoldenProcessSpec` QCSP DSL string + parsed `spec` object.
 */
export function compileFortranASTToQcspDSL(fortranAstOrSrc, {
    defaultDomain = [0, 7],
    processName = null
} = {}) {
    const ast = typeof fortranAstOrSrc === 'string' ? parseFortranToAST(fortranAstOrSrc) : fortranAstOrSrc;
    const ssa = lowerFortranASTToSSA(ast);
    const procName = processName || ast.name || 'FortranProcess';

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
            const vals = [];
            const span = v.domain.hi - v.domain.lo + 1;
            if (span <= 64) {
                for (let x = v.domain.lo; x <= v.domain.hi; x++) vals.push(x);
                lines.push(`  axis ${v.name} linear values(${vals.join(', ')})`);
            } else {
                lines.push(`  axis ${v.name} linear from ${v.domain.lo} to ${v.domain.hi} count 64`);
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
                kind: 'call',
                fn: 'mod',
                args: [exprAst, { kind: 'lit', type: 'int', value: 1 << origVar.bitWidth }]
            };
        }
        lines.push(`  let ${lb.name} = ${fortranExprToQcspDslExpr(exprAst)}`);
    }

    // Bind final output aliases so invariants & objectives can reference original Fortran variable names
    for (const v of ast.vars) {
        if (v.arrayLength) continue;
        const finalName = ssa.finalSsaMap.get(v.name);
        if (finalName && finalName !== v.name && finalName !== '0_init') {
            lines.push(`  let ${v.name} = ${finalName}`);
        }
    }

    const emptyLoop = new Map();
    for (const inv of ast.invariants) {
        const sub = substFortranExpr(inv.ast, ssa.finalSsaMap, emptyLoop, ssa.finalArraySsaMap);
        lines.push(`  invariant ${inv.name}: ${fortranExprToQcspDslExpr(sub)}`);
    }
    for (const col of ast.collars) {
        const sub = substFortranExpr(col.ast, ssa.finalSsaMap, emptyLoop, ssa.finalArraySsaMap);
        lines.push(`  collar ${col.name} penalty=${col.penalty}: ${fortranExprToQcspDslExpr(sub)}`);
    }

    if (ast.objective?.ast) {
        const subObj = substFortranExpr(ast.objective.ast, ssa.finalSsaMap, emptyLoop, ssa.finalArraySsaMap);
        lines.push(`  objective ${fortranExprToQcspDslExpr(subObj)}`);
    } else {
        const outVar = ast.resultVar
            ? ast.vars.find((v) => v.name === ast.resultVar)
            : ast.vars.find((v) => v.intent === 'out');
        if (outVar) {
            const outSsa = ssa.finalSsaMap.get(outVar.name);
            lines.push(`  objective ${outSsa && outSsa !== '0_init' ? outSsa : '0'}`);
        } else {
            lines.push(`  objective ${inputVars[0]?.name || '0'}`);
        }
    }

    lines.push('}');
    const dslText = lines.join('\n');
    const spec = parseGoldenProcessDSL(dslText);
    return { dslText, spec, fortranAst: ast, ssa };
}

function qcspExprToFortranExpr(e) {
    if (!e) return { kind: 'lit', type: 'int', value: 0 };
    switch (e.kind) {
        case 'lit':
            if (typeof e.value === 'boolean') return { kind: 'lit', type: 'bool', value: e.value };
            return { kind: 'lit', type: 'int', value: Math.round(Number(e.value)) };
        case 'var':
            return { kind: 'var', name: e.name.toLowerCase() };
        case 'unary':
            return {
                kind: 'unary',
                op: e.op === 'not' ? 'not' : '-',
                arg: qcspExprToFortranExpr(e.arg)
            };
        case 'ternary':
            return {
                kind: 'ternary',
                cond: qcspExprToFortranExpr(e.cond),
                whenTrue: qcspExprToFortranExpr(e.whenTrue),
                whenFalse: qcspExprToFortranExpr(e.whenFalse)
            };
        case 'call': {
            const args = (e.args || []).map(qcspExprToFortranExpr);
            const fn = (e.fn || '').toLowerCase();
            if (fn === 'band') return { kind: 'call', fn: 'iand', args };
            if (fn === 'bor') return { kind: 'call', fn: 'ior', args };
            if (fn === 'xor') return { kind: 'call', fn: 'ieor', args };
            if (fn === 'floor' && args.length === 1) return args[0];
            if (fn === 'ite' && args.length === 3) {
                return { kind: 'ternary', cond: args[0], whenTrue: args[1], whenFalse: args[2] };
            }
            return { kind: 'call', fn, args };
        }
        case 'bin': {
            const left = qcspExprToFortranExpr(e.left);
            const right = qcspExprToFortranExpr(e.right);
            const opMap = {
                '<>': '/=',
                '%': '%',
                '^': '**'
            };
            if (e.op === '%') return { kind: 'call', fn: 'mod', args: [left, right] };
            return { kind: 'bin', op: opMap[e.op] || e.op, left, right };
        }
        default:
            return { kind: 'lit', type: 'int', value: 0 };
    }
}

/**
 * Reverse translation: lifts a `GoldenProcessSpec` QCSP DSL string or normalized spec object
 * into a canonical, `gfortran`-compilable Fortran 2018 `PURE FUNCTION` AST + Fortran source text.
 */
export function decompileQcspDSLToFortranAST(specOrDsl, { routineName = null } = {}) {
    const spec = typeof specOrDsl === 'string' ? parseGoldenProcessDSL(specOrDsl) : specOrDsl;
    const fnName = (routineName || spec.name || 'qcsp_process').toLowerCase();
    const resVar = 'obj_out';

    const vars = [];
    const params = [];

    for (const ax of spec.axes || []) {
        const axName = ax.name.toLowerCase();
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
            initExpr: null
        });
    }

    const body = [];
    const seenLocals = new Set(params);
    for (const lb of spec.letBindings || []) {
        const lName = lb.name.toLowerCase();
        const fExpr = qcspExprToFortranExpr(lb.ast);
        const isBoolExpr = fExpr.kind === 'bin' && ['==', '/=', '<', '<=', '>', '>=', 'and', 'or'].includes(fExpr.op);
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
                initExpr: null
            });
        }
        body.push({ kind: 'assign', target: lName, expr: fExpr, line: 0 });
    }

    vars.push({
        name: resVar,
        type: 'int',
        intent: 'out',
        arrayLength: null,
        domain: null,
        discreteValues: null,
        bitWidth: null,
        stateSpec: null,
        initExpr: null
    });

    const objTerms = (spec.objectiveTerms || []).map((ot) => qcspExprToFortranExpr(ot.ast));
    let objExpr = objTerms.length > 0 ? objTerms[0] : { kind: 'lit', type: 'int', value: 0 };
    for (let i = 1; i < objTerms.length; i++) {
        objExpr = { kind: 'bin', op: '+', left: objExpr, right: objTerms[i] };
    }
    body.push({ kind: 'assign', target: resVar, expr: objExpr, line: 0 });

    const invariants = (spec.invariants || []).map((inv) => {
        const fAst = qcspExprToFortranExpr(inv.ast);
        return { name: inv.name.toLowerCase(), exprText: printFortranExpr(fAst), ast: fAst };
    });

    const fortranAst = {
        format: FORTRAN_AST_FORMAT,
        unitKind: 'function',
        name: fnName,
        params,
        resultVar: resVar,
        vars,
        body,
        invariants,
        collars: [],
        objective: { exprText: printFortranExpr(objExpr), ast: objExpr }
    };

    return {
        fortranAst,
        fortranSource: printFortranFromAST(fortranAst)
    };
}

// ---------------------------------------------------------------------------
// 5. Bit-Exact Lowering to `GoldenSolverIR` v3 (Miter, Multi-Cycle BMC & X-Hazards)
// ---------------------------------------------------------------------------

class BitVectorIRBuilder {
    constructor(width = 8, prefix = '') {
        this.width = width;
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

    freshBvBits(tag = 'bv', w = this.width) {
        const bits = [];
        for (let i = 0; i < w; i++) bits.push(this.freshBit(`${tag}_b${i}`));
        return bits;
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
        const u = val >>> 0;
        for (let i = 0; i < w; i++) bits.push(((u >>> i) & 1) ? '1' : '0');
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
        // Unsigned a < b iff borrow occurs (carryOut == 0 in a + ~b + 1)
        const sub = this.subBits(a, b);
        return this.gate('not', [sub.carryOut], 'ult');
    }

    uleBits(a, b) {
        // Unsigned a <= b iff !(b < a)
        return this.gate('not', [this.ultBits(b, a)], 'ule');
    }

    enforceUnsignedRange(bits, lo, hi) {
        if (lo > 0) {
            const geLo = this.uleBits(this.constBits(lo, bits.length), bits);
            this.constraints.push({ kind: 'clause', lits: [geLo] });
        }
        const maxCap = (1 << bits.length) - 1;
        if (hi < maxCap) {
            const leHi = this.uleBits(bits, this.constBits(hi, bits.length));
            this.constraints.push({ kind: 'clause', lits: [leHi] });
        }
    }
}

function compileSsaIntoBitBuilder(ast, ssa, builder, externalInputBits = null) {
    const bitEnv = new Map();
    const boolVarSet = new Set(ast.vars.filter((v) => v.type === 'bool').map((v) => v.name));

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
                if (v.domain && v.domain.lo >= 0) {
                    builder.enforceUnsignedRange(padBv, v.domain.lo, v.domain.hi);
                } else if (v.discreteValues && v.discreteValues.length > 0 && v.discreteValues.every((x) => x >= 0)) {
                    const eqs = v.discreteValues.map((dv) => builder.eqBits(padBv, builder.constBits(dv, builder.width)));
                    builder.constraints.push({ kind: 'clause', lits: eqs });
                }
                bitEnv.set(v.name, padBv);
            }
        }
    }

    function padOrSliceBits(bits, targetW) {
        const out = [];
        for (let i = 0; i < targetW; i++) out.push(i < bits.length ? bits[i] : '0');
        return out;
    }

    function toBit(bits) {
        if (bits.length === 1) return bits[0];
        return builder.gate('or', bits, 'nz');
    }

    function toBv(bitOrBits) {
        if (Array.isArray(bitOrBits)) {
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
                const a1 = args[1] ? toBv(args[1]) : null;
                switch (e.fn) {
                    case 'iand':
                        return a0.map((b, i) => builder.gate('and', [b, a1[i]], 'band'));
                    case 'ior':
                        return a0.map((b, i) => builder.gate('or', [b, a1[i]], 'bor'));
                    case 'ieor':
                        return a0.map((b, i) => builder.gate('xor', [b, a1[i]], 'bxor'));
                    case 'not':
                        return a0.map((b) => builder.gate('not', [b], 'bnot'));
                    case 'ishft': {
                        const sh = e.args[1]?.kind === 'lit' ? e.args[1].value : 0;
                        const out = [];
                        for (let i = 0; i < builder.width; i++) {
                            const srcIdx = i - sh;
                            out.push(srcIdx >= 0 && srcIdx < builder.width ? a0[srcIdx] : '0');
                        }
                        return out;
                    }
                    case 'min': {
                        const lt = builder.ultBits(a0, a1);
                        return builder.muxBits(lt, a0, a1);
                    }
                    case 'max': {
                        const lt = builder.ultBits(a0, a1);
                        return builder.muxBits(lt, a1, a0);
                    }
                    case 'abs': {
                        const signBit = a0[builder.width - 1];
                        return builder.muxBits(signBit, builder.negBits(a0), a0);
                    }
                    case 'mod': {
                        const mVal = e.args[1]?.kind === 'lit' ? e.args[1].value : 0;
                        if (mVal > 0 && (mVal & (mVal - 1)) === 0) {
                            const keep = Math.round(Math.log2(mVal));
                            return a0.map((b, i) => (i < keep ? b : '0'));
                        }
                        throw new Error(`SolverIR bit-blaster supports power-of-two MOD constants, got ${mVal}`);
                    }
                    default:
                        throw new Error(`Unsupported Fortran intrinsic '${e.fn}' in compileFortranASTToSolverIR`);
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
                    case '==':
                        if (rawL.length === 1 && rawR.length === 1) {
                            return [builder.gate('xnor', [rawL[0], rawR[0]], 'beq')];
                        }
                        return [builder.eqBits(l, r)];
                    case '/=':
                        if (rawL.length === 1 && rawR.length === 1) {
                            return [builder.gate('xor', [rawL[0], rawR[0]], 'bneq')];
                        }
                        return [builder.gate('not', [builder.eqBits(l, r)], 'neq')];
                    case '<': return [builder.ultBits(l, r)];
                    case '<=': return [builder.uleBits(l, r)];
                    case '>': return [builder.ultBits(r, l)];
                    case '>=': return [builder.uleBits(r, l)];
                    default:
                        throw new Error(`Unsupported Fortran binary op '${e.op}' in compileFortranASTToSolverIR`);
                }
            }
            default:
                throw new Error(`Unsupported expression node '${e.kind}'`);
        }
    }

    for (const lb of ssa.ssaLets) {
        let bits = lowerExpr(lb.expr);
        const origVar = ast.vars.find((v) => v.name === lb.origTarget);
        if (origVar?.bitWidth && origVar.bitWidth < builder.width) {
            bits = bits.map((b, i) => (i < origVar.bitWidth ? b : '0'));
        }
        bitEnv.set(lb.name, bits);
    }

    const outputs = new Map();
    for (const v of ast.vars) {
        if (v.arrayLength) continue;
        if (v.intent === 'out' || v.intent === 'inout' || v.stateSpec || v.name === ast.resultVar) {
            const sName = ssa.finalSsaMap.get(v.name);
            const valBits = (sName && bitEnv.has(sName))
                ? bitEnv.get(sName)
                : (bitEnv.get(v.name) || builder.constBits(0, boolVarSet.has(v.name) ? 1 : builder.width));
            outputs.set(v.name, valBits);
        }
    }

    const emptyLoop = new Map();
    const invariantBits = ast.invariants.map((inv) => {
        const sub = substFortranExpr(inv.ast, ssa.finalSsaMap, emptyLoop, ssa.finalArraySsaMap);
        const b = toBit(lowerExpr(sub));
        return { name: inv.name, bit: b };
    });

    return { bitEnv, outputs, invariantBits };
}

/**
 * Compiles a Fortran AST into a standalone `GoldenSolverIR` v3 problem.
 * When `mode === 'find_bug'`, asserts that at least one QCSP ASSERT / INVARIANT directive is violated (`SAT` = bug found).
 */
export function compileFortranASTToSolverIR(fortranAstOrSrc, {
    bitWidth = 8,
    mode = 'find_bug'
} = {}) {
    const ast = typeof fortranAstOrSrc === 'string' ? parseFortranToAST(fortranAstOrSrc) : fortranAstOrSrc;
    const ssa = lowerFortranASTToSSA(ast);
    const builder = new BitVectorIRBuilder(bitWidth, '');
    const compiled = compileSsaIntoBitBuilder(ast, ssa, builder);

    for (const [outName, bits] of compiled.outputs.entries()) {
        const vDesc = ast.vars.find((v) => v.name === outName);
        if (vDesc && vDesc.intent === 'out') {
            if (vDesc.type === 'bool') builder.bindNamedBool(outName, bits[0], 'output');
            else builder.bindNamedBv(outName, bits.slice(0, vDesc.bitWidth || bitWidth), 'output');
        }
    }

    if (compiled.invariantBits.length > 0) {
        if (mode === 'find_bug') {
            const violLits = compiled.invariantBits.map((inv) => {
                const named = builder.bindNamedBool(`inv_${inv.name}`, inv.bit, 'output');
                return `${IR_NOT_PREFIX}${named}`;
            });
            builder.constraints.push({ kind: 'clause', lits: violLits, origin: 'bug_trigger' });
        } else {
            for (const inv of compiled.invariantBits) {
                const named = builder.bindNamedBool(`inv_${inv.name}`, inv.bit, 'output');
                builder.constraints.push({ kind: 'clause', lits: [named], origin: `enforce_${inv.name}` });
            }
        }
    }

    const ir = createSolverIR({
        name: `${ast.name}_${mode}`,
        vars: builder.vars,
        constraints: builder.constraints,
        capabilities: [
            SOLVER_IR_CAPABILITIES.GATE_TSEITIN_LOWER,
            SOLVER_IR_CAPABILITIES.FORTRAN_AST_BRIDGE
        ]
    });
    return { ir, ast, ssa };
}

/**
 * Builds and solves a combinational Miter Equivalence check between a reference Fortran/RTL
 * specification and a candidate implementation, optionally confirming any SAT bug counterexample
 * by compiling & running the real Fortran code with `gfortran`.
 */
export async function findFortranMiterBug(specFortran, implFortran, {
    bitWidth = 8,
    backend = 'fortran_cdcl',
    verifyWithGfortran = true
} = {}) {
    const specAst = typeof specFortran === 'string' ? parseFortranToAST(specFortran) : specFortran;
    const implAst = typeof implFortran === 'string' ? parseFortranToAST(implFortran) : implFortran;
    const specSsa = lowerFortranASTToSSA(specAst);
    const implSsa = lowerFortranASTToSSA(implAst);

    const builder = new BitVectorIRBuilder(bitWidth, '');
    const sharedInputs = new Map();

    const inputDescs = specAst.vars.filter((v) => (v.intent === 'in' || v.intent === 'inout') && !v.arrayLength);
    for (const v of inputDescs) {
        if (v.type === 'bool') {
            const b = builder.declareNamedBool(v.name, 'input');
            sharedInputs.set(v.name, [b]);
        } else {
            const w = v.bitWidth || bitWidth;
            const rawBits = builder.declareNamedBv(v.name, 'input', w);
            const padded = Array.from({ length: bitWidth }, (_, i) => (i < rawBits.length ? rawBits[i] : '0'));
            if (v.domain && v.domain.lo >= 0) {
                builder.enforceUnsignedRange(padded, v.domain.lo, v.domain.hi);
            }
            sharedInputs.set(v.name, padded);
        }
    }

    const specBuilderProxy = Object.create(builder);
    specBuilderProxy.prefix = 'spec_';
    const implBuilderProxy = Object.create(builder);
    implBuilderProxy.prefix = 'impl_';

    const specComp = compileSsaIntoBitBuilder(specAst, specSsa, specBuilderProxy, sharedInputs);
    const implComp = compileSsaIntoBitBuilder(implAst, implSsa, implBuilderProxy, sharedInputs);

    const diffBits = [];
    for (const [outName, sBits] of specComp.outputs.entries()) {
        const iBits = implComp.outputs.get(outName);
        if (!iBits) continue;
        const vDesc = specAst.vars.find((v) => v.name === outName);
        const w = vDesc?.type === 'bool' ? 1 : (vDesc?.bitWidth || bitWidth);
        if (w === 1) {
            builder.bindNamedBool(`spec_out_${outName}`, sBits[0], 'output');
            builder.bindNamedBool(`impl_out_${outName}`, iBits[0], 'output');
            diffBits.push(builder.gate('xor', [sBits[0], iBits[0]], `diff_${outName}`));
        } else {
            const sb = sBits.slice(0, w);
            const ib = iBits.slice(0, w);
            builder.bindNamedBv(`spec_out_${outName}`, sb, 'output');
            builder.bindNamedBv(`impl_out_${outName}`, ib, 'output');
            const eq = builder.eqBits(sb, ib);
            diffBits.push(builder.gate('not', [eq], `diff_${outName}`));
        }
    }

    const miterDiff = diffBits.length === 1
        ? diffBits[0]
        : (diffBits.length > 1 ? builder.gate('or', diffBits, 'miter_any_diff') : '0');
    const miterOut = builder.bindNamedBool('miter_diff', miterDiff, 'output');
    builder.constraints.push({ kind: 'clause', lits: [miterOut], origin: 'miter_assert_diff' });

    const ir = createSolverIR({
        name: `Miter_${specAst.name}_vs_${implAst.name}`,
        vars: builder.vars,
        constraints: builder.constraints,
        capabilities: [
            SOLVER_IR_CAPABILITIES.GATE_TSEITIN_LOWER,
            SOLVER_IR_CAPABILITIES.FORTRAN_AST_BRIDGE,
            ...(backend === 'fortran_cdcl' ? [SOLVER_IR_CAPABILITIES.FORTRAN_NATIVE_CDCL] : [])
        ]
    });

    const effectiveBackend = backend === 'fortran_cdcl' && !resolveGfortranCompiler() ? 'cdcl' : backend;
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
            nativeFortranCheck: null
        };
    }

    if (satRes.status === 'SAT' && satRes.assignment) {
        const counterexample = {};
        for (const v of inputDescs) {
            counterexample[v.name] = v.type === 'bool'
                ? Boolean(satRes.assignment[v.name])
                : Number(satRes.assignment[v.name]);
        }
        const specEval = evaluateFortranAST(specAst, counterexample);
        const implEval = evaluateFortranAST(implAst, counterexample);

        let nativeFortranCheck = null;
        if (verifyWithGfortran && resolveGfortranCompiler()) {
            nativeFortranCheck = runNativeFortranMiterCheck(specAst, implAst, inputDescs, counterexample);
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
            specOutputs: extractOutputs(specAst, specEval),
            implOutputs: extractOutputs(implAst, implEval),
            nativeFortranCheck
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
        nativeFortranCheck: null
    };
}

function extractOutputs(ast, evalRes) {
    const out = {};
    for (const v of ast.vars) {
        if (v.intent === 'out' || v.name === ast.resultVar) {
            out[v.name] = evalRes.env[v.name];
        }
    }
    return out;
}

function runNativeFortranMiterCheck(specAst, implAst, inputDescs, counterexample) {
    const specRenamed = { ...specAst, name: `${specAst.name}_ref` };
    const implRenamed = { ...implAst, name: `${implAst.name}_dut` };
    if (specRenamed.unitKind === 'function' && (!specRenamed.resultVar || specRenamed.resultVar === specAst.name.toLowerCase())) {
        specRenamed.resultVar = 'res_ref';
    }
    if (implRenamed.unitKind === 'function' && (!implRenamed.resultVar || implRenamed.resultVar === implAst.name.toLowerCase())) {
        implRenamed.resultVar = 'res_dut';
    }

    const specSrc = printFortranFromAST(specRenamed);
    const implSrc = printFortranFromAST(implRenamed);

    const outVars = specAst.vars.filter((v) => v.intent === 'out' || v.name === specAst.resultVar);
    const decls = [];
    const inits = [];
    for (const v of inputDescs) {
        const ft = v.type === 'bool' ? 'logical' : 'integer(int32)';
        decls.push(`  ${ft} :: in_${v.name}`);
        const lit = v.type === 'bool' ? (counterexample[v.name] ? '.true.' : '.false.') : `${counterexample[v.name]}_int32`;
        inits.push(`  in_${v.name} = ${lit}`);
    }
    for (const v of outVars) {
        const ft = v.type === 'bool' ? 'logical' : 'integer(int32)';
        decls.push(`  ${ft} :: ref_${v.name}, dut_${v.name}`);
    }

    let invokeLines = [];
    if (specAst.unitKind === 'function') {
        const args = specAst.params.map((p) => `in_${p}`).join(', ');
        const outName = outVars[0].name;
        invokeLines = [
            `  ref_${outName} = ${specRenamed.name}(${args})`,
            `  dut_${outName} = ${implRenamed.name}(${args})`
        ];
    } else {
        const mapArg = (prefix, p) => (inputDescs.some((v) => v.name === p) ? `in_${p}` : `${prefix}_${p}`);
        const refArgs = specAst.params.map((p) => mapArg('ref', p)).join(', ');
        const dutArgs = implAst.params.map((p) => mapArg('dut', p)).join(', ');
        invokeLines = [
            `  call ${specRenamed.name}(${refArgs})`,
            `  call ${implRenamed.name}(${dutArgs})`
        ];
    }

    const outName0 = outVars[0].name;
    const driver = [
        'module miter_harness_mod',
        '  use, intrinsic :: iso_fortran_env, only: int32',
        '  implicit none',
        'contains',
        specSrc.trim(),
        '',
        implSrc.trim(),
        'end module miter_harness_mod',
        '',
        'program miter_driver',
        '  use, intrinsic :: iso_fortran_env, only: int32',
        '  use miter_harness_mod',
        '  implicit none',
        ...decls,
        ...inits,
        ...invokeLines,
        `  write(*, '(A,I0,A,I0)') 'REF=', int(ref_${outName0}, int32), ' DUT=', int(dut_${outName0}, int32)`,
        'end program miter_driver',
        ''
    ].join('\n');

    const res = compileAndRunFortranDriver(driver);
    const m = res.stdout.match(/REF=(-?\d+)\s+DUT=(-?\d+)/);
    return {
        compiled: res.compiled,
        exitCode: res.exitCode,
        stdout: res.stdout,
        refVal: m ? parseInt(m[1], 10) : null,
        dutVal: m ? parseInt(m[2], 10) : null,
        confirmedDivergence: Boolean(m && m[1] !== m[2])
    };
}

/**
 * Multi-Cycle Bounded Model Checking (BMC) + 1-step Inductive Invariant Verifier
 * over a stateful sequential chip RTL / Fortran step `SUBROUTINE`.
 */
export async function runMultiCycleBmcBugFinder(stepFortranSource, {
    maxCycles = 6,
    bitWidth = 8,
    backend = 'fortran_cdcl',
    verifyInductiveStep = true
} = {}) {
    const ast = typeof stepFortranSource === 'string' ? parseFortranToAST(stepFortranSource) : stepFortranSource;
    const ssa = lowerFortranASTToSSA(ast);
    const stateVars = ast.vars.filter((v) => Boolean(v.stateSpec));
    const stepInputs = ast.vars.filter((v) => v.intent === 'in' && !v.stateSpec && !v.arrayLength);

    if (stateVars.length === 0) {
        throw new Error('runMultiCycleBmcBugFinder requires at least one STATE(name, init, lo, hi) directive');
    }
    if (ast.invariants.length === 0) {
        throw new Error('runMultiCycleBmcBugFinder requires at least one INVARIANT or ASSERT directive');
    }

    const effectiveBackend = backend === 'fortran_cdcl' && !resolveGfortranCompiler() ? 'cdcl' : backend;
    const cycleReports = [];

    for (let k = 1; k <= maxCycles; k++) {
        const builder = new BitVectorIRBuilder(bitWidth, '');
        let curStateBits = new Map();
        for (const sv of stateVars) {
            curStateBits.set(sv.name, builder.constBits(sv.stateSpec.init, bitWidth));
        }

        const cycleViolBits = [];
        for (let t = 0; t < k; t++) {
            const cycleInMap = new Map(curStateBits);
            for (const inp of stepInputs) {
                if (inp.type === 'bool') {
                    const b = builder.declareNamedBool(`${inp.name}_c${t}`, 'input');
                    cycleInMap.set(inp.name, [b]);
                } else {
                    const w = inp.bitWidth || bitWidth;
                    const bv = builder.declareNamedBv(`${inp.name}_c${t}`, 'input', w);
                    const padded = Array.from({ length: bitWidth }, (_, i) => (i < bv.length ? bv[i] : '0'));
                    if (inp.domain && inp.domain.lo >= 0) {
                        builder.enforceUnsignedRange(padded, inp.domain.lo, inp.domain.hi);
                    }
                    cycleInMap.set(inp.name, padded);
                }
            }

            const cycleProxy = Object.create(builder);
            cycleProxy.prefix = `c${t}_`;
            const comp = compileSsaIntoBitBuilder(ast, ssa, cycleProxy, cycleInMap);

            const nextStateBits = new Map();
            for (const sv of stateVars) {
                const nxt = comp.outputs.get(sv.name) || curStateBits.get(sv.name);
                builder.bindNamedBv(`state_${sv.name}_c${t + 1}`, nxt, 'output');
                nextStateBits.set(sv.name, nxt);
            }
            curStateBits = nextStateBits;

            if (t === k - 1) {
                for (const inv of comp.invariantBits) {
                    const invWire = builder.bindNamedBool(`inv_${inv.name}_c${t}`, inv.bit, 'output');
                    cycleViolBits.push(`${IR_NOT_PREFIX}${invWire}`);
                }
            } else {
                for (const inv of comp.invariantBits) {
                    builder.constraints.push({ kind: 'clause', lits: [inv.bit] });
                }
            }
        }

        builder.constraints.push({ kind: 'clause', lits: cycleViolBits, origin: `bmc_viol_cycle_${k}` });
        const ir = createSolverIR({
            name: `${ast.name}_BMC_k${k}`,
            vars: builder.vars,
            constraints: builder.constraints,
            capabilities: [
                SOLVER_IR_CAPABILITIES.GATE_TSEITIN_LOWER,
                SOLVER_IR_CAPABILITIES.FORTRAN_AST_BRIDGE
            ]
        });

        const res = await solveGoldenIR(ir, { backend: effectiveBackend, requireExact: true });
        cycleReports.push({ cycle: k, status: res.status, wallMs: res.wallMs, conflicts: res.telemetry?.conflicts ?? 0 });

        if (res.status === 'SAT' && res.assignment) {
            const trace = [];
            const simState = {};
            for (const sv of stateVars) simState[sv.name] = sv.stateSpec.init;

            for (let t = 0; t < k; t++) {
                const stepIn = { ...simState };
                const cleanInputs = {};
                for (const inp of stepInputs) {
                    const val = inp.type === 'bool'
                        ? Boolean(res.assignment[`${inp.name}_c${t}`])
                        : Number(res.assignment[`${inp.name}_c${t}`]);
                    stepIn[inp.name] = val;
                    cleanInputs[inp.name] = val;
                }
                const ev = evaluateFortranAST(ast, stepIn);
                const stateBefore = { ...simState };
                const stateAfter = {};
                for (const sv of stateVars) {
                    simState[sv.name] = ev.env[sv.name];
                    stateAfter[sv.name] = ev.env[sv.name];
                }
                trace.push({
                    cycle: t,
                    inputs: cleanInputs,
                    stateBefore,
                    stateAfter,
                    invariants: ev.invariants
                });
            }

            return {
                bugFound: true,
                violatedCycle: k,
                inductiveProof: false,
                verdict: KLEENE3.CONFIRMED,
                backend: res.backend,
                trace,
                cycleReports,
                witnessVerification: res.verification,
                ir
            };
        }
    }

    // Optional 1-step inductive safety proof: assume state in domain + invariant holds at pre-state -> check if step can violate invariant
    let inductiveProof = false;
    if (verifyInductiveStep) {
        const indBuilder = new BitVectorIRBuilder(bitWidth, '');
        const symState = new Map();
        for (const sv of stateVars) {
            const bv = indBuilder.declareNamedBv(`ind_${sv.name}`, 'input', bitWidth);
            if (sv.stateSpec.lo >= 0) {
                indBuilder.enforceUnsignedRange(bv, sv.stateSpec.lo, sv.stateSpec.hi);
            }
            symState.set(sv.name, bv);
        }
        // Pre-state invariant constraint (for invariants solely over state variables)
        const preProxy = Object.create(indBuilder);
        preProxy.prefix = 'pre_';
        const stateOnlySsa = { ssaLets: [], finalSsaMap: new Map(stateVars.map((s) => [s.name, s.name])), finalArraySsaMap: new Map() };
        const preComp = compileSsaIntoBitBuilder(ast, stateOnlySsa, preProxy, symState);
        for (const inv of preComp.invariantBits) {
            indBuilder.constraints.push({ kind: 'clause', lits: [inv.bit], origin: 'inductive_hypothesis' });
        }

        const stepInMap = new Map(symState);
        for (const inp of stepInputs) {
            if (inp.type === 'bool') {
                stepInMap.set(inp.name, [indBuilder.declareNamedBool(`ind_in_${inp.name}`, 'input')]);
            } else {
                const w = inp.bitWidth || bitWidth;
                const bv = indBuilder.declareNamedBv(`ind_in_${inp.name}`, 'input', w);
                const padded = Array.from({ length: bitWidth }, (_, i) => (i < bv.length ? bv[i] : '0'));
                if (inp.domain && inp.domain.lo >= 0) {
                    indBuilder.enforceUnsignedRange(padded, inp.domain.lo, inp.domain.hi);
                }
                stepInMap.set(inp.name, padded);
            }
        }
        const postProxy = Object.create(indBuilder);
        postProxy.prefix = 'post_';
        const postComp = compileSsaIntoBitBuilder(ast, ssa, postProxy, stepInMap);
        const postViols = postComp.invariantBits.map((inv) => `${IR_NOT_PREFIX}${indBuilder.bindNamedBool(`post_${inv.name}`, inv.bit, 'output')}`);
        indBuilder.constraints.push({ kind: 'clause', lits: postViols, origin: 'inductive_step_viol' });

        const indIr = createSolverIR({
            name: `${ast.name}_1Step_Induction`,
            vars: indBuilder.vars,
            constraints: indBuilder.constraints
        });
        const indRes = await solveGoldenIR(indIr, { backend: effectiveBackend, requireExact: true });
        inductiveProof = indRes.status === 'UNSAT';
    }

    return {
        bugFound: false,
        violatedCycle: null,
        boundedSafeCycles: maxCycles,
        inductiveProof,
        verdict: inductiveProof ? KLEENE3.CONFIRMED : KLEENE3.INCONCLUSIVE,
        backend: effectiveBackend,
        trace: null,
        cycleReports
    };
}

/**
 * Hybrid Discrete-Switching + Exact G-Adic Dixon DC Power-Flow Bug Finder (`0` floats).
 *
 * Searches admissible breaker switching topologies (constrained by Boolean / Fortran relay rules
 * via `fortran_cdcl` SAT) and solves the exact nodal DC power-flow equations `B * theta = P`
 * for each candidate topology via `GoldenSolverIR` `dixon` (`linear_eq` over exact `BigInt` rationals),
 * identifying any valid relay state that silently overloads an active transmission line beyond `limitNum / limitDen`
 * while the relay trip logic fails to raise an alarm.
 */
export async function findPowerFlowSwitchingBug({
    numBuses,
    slackBus = 0,
    injections,
    branches,
    breakerRuleClauses = [],
    relayTripPredicate = null,
    backend = 'fortran_cdcl'
}) {
    const effectiveBackend = backend === 'fortran_cdcl' && !resolveGfortranCompiler() ? 'cdcl' : backend;
    const swVars = branches.map((br) => ({ name: br.breakerVar, type: 'bool', role: 'input' }));
    const blockingClauses = [...breakerRuleClauses];
    const inspectedTopologies = [];

    for (let attempt = 0; attempt < 64; attempt++) {
        const topoIr = createSolverIR({
            name: `PowerGrid_BreakerSearch_${attempt}`,
            vars: swVars,
            constraints: blockingClauses
        });
        const swRes = await solveGoldenIR(topoIr, { backend: effectiveBackend, requireExact: true });
        if (swRes.status !== 'SAT' || !swRes.assignment) break;

        const breakerState = {};
        for (const br of branches) breakerState[br.breakerVar] = swRes.assignment[br.breakerVar] === 1;

        // Block current topology for next iteration
        blockingClauses.push({
            kind: 'clause',
            lits: branches.map((br) => (breakerState[br.breakerVar] ? `${IR_NOT_PREFIX}${br.breakerVar}` : br.breakerVar))
        });

        // Check graph connectivity of closed branches before running exact Dixon nodal solve
        const adj = Array.from({ length: numBuses }, () => []);
        for (const br of branches) {
            if (!breakerState[br.breakerVar]) continue;
            adj[br.from].push(br.to);
            adj[br.to].push(br.from);
        }
        const visited = new Uint8Array(numBuses);
        const queue = [slackBus];
        visited[slackBus] = 1;
        while (queue.length > 0) {
            const u = queue.shift();
            for (const v of adj[u]) {
                if (!visited[v]) {
                    visited[v] = 1;
                    queue.push(v);
                }
            }
        }
        const connected = visited.every((x) => x === 1);
        if (!connected) {
            const relayTripped = relayTripPredicate ? Boolean(relayTripPredicate(breakerState, null, { islanded: true })) : false;
            inspectedTopologies.push({ breakerState, islanded: true, relayTripped });
            if (!relayTripped) {
                return {
                    bugFound: true,
                    failureKind: 'UNTRIPPED_ISLANDING',
                    verdict: KLEENE3.CONFIRMED,
                    breakerState,
                    lineFlows: null,
                    inspectedCount: inspectedTopologies.length
                };
            }
            continue;
        }

        // Build exact square nodal susceptance linear system in GoldenSolverIR (`backend: 'dixon'`)
        const nonSlack = [];
        for (let b = 0; b < numBuses; b++) {
            if (b !== slackBus) nonSlack.push(b);
        }
        const busVars = nonSlack.map((b) => ({ name: `theta_${b}`, type: 'rational' }));
        const eqs = [];

        for (const iBus of nonSlack) {
            const coeffMap = new Map();
            for (const br of branches) {
                if (!breakerState[br.breakerVar]) continue;
                if (br.from !== iBus && br.to !== iBus) continue;
                const peer = br.from === iBus ? br.to : br.from;
                const bVal = BigInt(br.susceptance);
                coeffMap.set(iBus, (coeffMap.get(iBus) || 0n) + bVal);
                if (peer !== slackBus) {
                    coeffMap.set(peer, (coeffMap.get(peer) || 0n) - bVal);
                }
            }
            const terms = [];
            for (const [busIdx, cBig] of coeffMap.entries()) {
                if (cBig !== 0n) terms.push({ var: `theta_${busIdx}`, coeff: { num: cBig, den: 1n } });
            }
            eqs.push({
                kind: 'linear_eq',
                terms,
                rhs: { num: BigInt(injections[iBus] || 0), den: 1n }
            });
        }

        const dixonIr = createSolverIR({
            name: `PowerGrid_NodalDixon_${attempt}`,
            vars: busVars,
            constraints: eqs
        });
        const pfRes = await solveGoldenIR(dixonIr, { backend: 'dixon' });
        if (pfRes.status !== 'SAT' || !pfRes.assignment) continue;

        const thetaOf = (b) => (b === slackBus ? { num: 0n, den: 1n } : pfRes.assignment[`theta_${b}`]);
        const lineFlows = [];
        const overloadedLines = [];

        for (const br of branches) {
            if (!breakerState[br.breakerVar]) {
                lineFlows.push({ name: br.name, closed: false, flowNum: 0n, flowDen: 1n, overloaded: false });
                continue;
            }
            const ti = thetaOf(br.from);
            const tj = thetaOf(br.to);
            const bBig = BigInt(br.susceptance);
            const diffNum = ti.num * tj.den - tj.num * ti.den;
            const diffDen = ti.den * tj.den;
            const flowNum = bBig * diffNum;
            const flowDen = diffDen;
            const absFlowNum = flowNum < 0n ? -flowNum : flowNum;
            const capBig = BigInt(br.thermalLimit);
            const overloaded = absFlowNum > capBig * flowDen;
            const rec = {
                name: br.name,
                breakerVar: br.breakerVar,
                closed: true,
                flowNum,
                flowDen,
                flowFormatted: `${flowNum.toString()}/${flowDen.toString()}`,
                thermalLimit: br.thermalLimit,
                overloaded
            };
            lineFlows.push(rec);
            if (overloaded) overloadedLines.push(rec);
        }

        const relayTripped = relayTripPredicate
            ? Boolean(relayTripPredicate(breakerState, lineFlows, { islanded: false }))
            : overloadedLines.length > 0;

        inspectedTopologies.push({ breakerState, islanded: false, overloadedCount: overloadedLines.length, relayTripped });

        if (overloadedLines.length > 0 && !relayTripped) {
            return {
                bugFound: true,
                failureKind: 'UNTRIPPED_THERMAL_OVERLOAD',
                verdict: KLEENE3.CONFIRMED,
                dixonVerification: verifyGoldenIRWitness(dixonIr, pfRes.assignment),
                floatOps: 0,
                breakerState,
                overloadedLines,
                lineFlows,
                busAngles: pfRes.telemetry.formatted,
                inspectedCount: inspectedTopologies.length
            };
        }
    }

    return {
        bugFound: false,
        failureKind: null,
        verdict: KLEENE3.CONFIRMED,
        floatOps: 0,
        inspectedCount: inspectedTopologies.length,
        inspectedTopologies
    };
}
