/**
 * GoldenHardwareIntentDSL.js — Golden Hardware-Intent Language (`GHIL` v1.0) Parser,
 * Generative Diffusion-Backed Yosys `write_json` Compiler, Qualified-Stake SMT Verifier,
 * and Synthesizable Verilog-2005 / SystemVerilog RTL Back-End Emitter!
 *
 * Implements the formal `GHIL` v1.0 specification (`architecture/SMT/golden_hardware_intent_language_spec.md`):
 *   1. `parseGoldenHardwareIntent(source)`:
 *        Recursive-descent lexer & AST parser for `tile` and `pipeline` declarations with
 *        exact static bit-vector types (`u1..u256`, `i1..i256`, `bool`), `budget { ... }`,
 *        `require { ... }`, `ensure { ... }`, `state r: uW = init;`, `next r = expr;`,
 *        `let`, `if / else`, `min / max / clamp / mux`, and first-class generative
 *        synthesis holes **`diffuse(...)`**!
 *   2. `emitSynthesizableVerilogFromYosysJson(yosysJson, opts)`:
 *        Decompiles ANY Pre-`techmap` Yosys `write_json` netlist (hierarchical modules,
 *        word-level `$add`, `$sub`, `$mul`, `$and`, `$or`, `$xor`, `$not`, `$pos`, `$neg`,
 *        `$shl`, `$shr`, `$sshr`, `$eq`, `$ne`, `$lt`, `$le`, `$gt`, `$ge`, `$mux`, `$dff`,
 *        `$adff`, `$sdff`, `$assert`, `$assume`, and submodule cells) directly into clean,
 *        human-readable **Synthesizable Verilog-2005 / Formal SystemVerilog RTL (`.v`)**!
 *   3. `compileGoldenHardwareIntent(source, opts)`:
 *        End-to-end silicon synthesis pipeline:
 *          - Evaluates `GHIL` specifications & `ensure` contracts in exact arbitrary-width `BigInt`.
 *          - For tiles containing **`diffuse(...)`**, profiles the Walsh-Hadamard + Golay-24
 *            spectrum (`Easy Bulk` vs. `Little Hard Parts`), searches/trains on Dawn WebGPU via
 *            `GoldenCircuitDiffusionEngine` (`GoldenCausalTransformerWebGPU` + Volume-VII CFG)
 *            under `budget.max_cells` & `budget.forbid`, and proves **`100.000%` `CONFIRMED`
 *            (`UNSAT` Qualified Stake)** via `verifyVerilogOrYosysDesign`!
 *          - For imperative/stateful `tile`s and multi-tile `pipeline`s, lowers directly to
 *            hierarchical Pre-`techmap` Yosys `write_json`, formally verifies `require`/`ensure`
 *            obligations (combinational + multi-cycle sequential BMC / $k$-induction), emits
 *            synthesizable Verilog RTL, and verifies round-trip `GHIL <-> Yosys JSON <-> Verilog` parity!
 */

import { KLEENE3 } from './GoldenCapabilities.js';
import {
    encodeYosysParamBinary,
    decodeYosysParamDict,
    validateYosysJsonSchema,
    emulateVerilogToYosysJson,
    simulateYosysModuleCycles
} from './GoldenYosysVerilogFrontend.js';
import { verifyVerilogOrYosysDesign } from './GoldenCompositionalTiledSMT.js';
import {
    DIFFUSION_YOSYS_CELL_PALETTE,
    NUM_DIFFUSION_OPS,
    maxAvailableSourceForSlot,
    evaluateCircuitGenomeWord,
    compileCircuitGenomeToYosysJson,
    profileCircuitSpecComplexity,
    GoldenCircuitDiffusionEngine
} from './GoldenCircuitDiffusionEngine.js';

export const GHIL_LANGUAGE_FORMAT = 'numerak-ghil-v1';

// ---------------------------------------------------------------------------
// 1. Lexer & Recursive-Descent Parser for `GHIL` v1.0
// ---------------------------------------------------------------------------

const GHIL_KEYWORDS = new Set([
    'tile', 'pipeline', 'budget', 'require', 'ensure',
    'state', 'let', 'next', 'return', 'if', 'else', 'diffuse', 'true', 'false'
]);

export function tokenizeGhil(source) {
    const tokens = [];
    let i = 0;
    let line = 1;
    let col = 1;
    const n = source.length;

    const advance = (k = 1) => {
        for (let j = 0; j < k; j++) {
            if (source[i] === '\n') { line++; col = 1; }
            else col++;
            i++;
        }
    };

    while (i < n) {
        const ch = source[i];
        if (/\s/.test(ch)) {
            advance(1);
            continue;
        }
        // Line comment `// ...`
        if (ch === '/' && source[i + 1] === '/') {
            while (i < n && source[i] !== '\n') advance(1);
            continue;
        }
        // Block comment `/* ... */`
        if (ch === '/' && source[i + 1] === '*') {
            advance(2);
            while (i < n && !(source[i] === '*' && source[i + 1] === '/')) advance(1);
            if (i < n) advance(2);
            continue;
        }

        const startLine = line;
        const startCol = col;
        const two = source.slice(i, i + 2);
        if (['->', '==', '!=', '<=', '>=', '<<', '>>', '&&', '||'].includes(two)) {
            tokens.push({ type: 'OP', value: two, line: startLine, col: startCol });
            advance(2);
            continue;
        }

        if ('(){}[],:;+-*&|^~!=<>'.includes(ch)) {
            tokens.push({ type: 'PUNCT', value: ch, line: startLine, col: startCol });
            advance(1);
            continue;
        }

        // Hex/Binary/Decimal integer literals (`0x1F`, `0b1010`, `42`)
        if (/[0-9]/.test(ch)) {
            let raw = '';
            if (ch === '0' && (source[i + 1] === 'x' || source[i + 1] === 'X')) {
                raw += source.slice(i, i + 2);
                advance(2);
                while (i < n && /[0-9a-fA-F_]/.test(source[i])) {
                    if (source[i] !== '_') raw += source[i];
                    advance(1);
                }
                tokens.push({ type: 'NUMBER', value: BigInt(raw), raw, line: startLine, col: startCol });
                continue;
            }
            if (ch === '0' && (source[i + 1] === 'b' || source[i + 1] === 'B')) {
                raw += source.slice(i, i + 2);
                advance(2);
                while (i < n && /[01_]/.test(source[i])) {
                    if (source[i] !== '_') raw += source[i];
                    advance(1);
                }
                tokens.push({ type: 'NUMBER', value: BigInt(raw), raw, line: startLine, col: startCol });
                continue;
            }
            while (i < n && /[0-9_]/.test(source[i])) {
                if (source[i] !== '_') raw += source[i];
                advance(1);
            }
            tokens.push({ type: 'NUMBER', value: BigInt(raw), raw, line: startLine, col: startCol });
            continue;
        }

        // Identifiers, keywords, types (`u4`, `i16`, `bool`), or Yosys cell tags (`$mul`, `$add`)
        if (/[A-Za-z_$]/.test(ch)) {
            let ident = '';
            while (i < n && /[A-Za-z0-9_$]/.test(source[i])) {
                ident += source[i];
                advance(1);
            }
            const tokType = GHIL_KEYWORDS.has(ident) ? 'KW' : 'IDENT';
            tokens.push({ type: tokType, value: ident, line: startLine, col: startCol });
            continue;
        }

        throw new SyntaxError(`Unexpected character '${ch}' at GHIL line ${line}:${col}`);
    }

    tokens.push({ type: 'EOF', value: '', line, col });
    return tokens;
}

export function parseGhilTypeString(typeName, loc = '') {
    if (typeName === 'bool') {
        return { raw: 'bool', width: 1, signed: false };
    }
    const m = /^([ui])([1-9][0-9]*)$/.exec(typeName);
    if (!m) {
        throw new SyntaxError(`Invalid GHIL type '${typeName}'${loc}: expected bool, u<W>, or i<W> (e.g. u4, u8, i16)`);
    }
    const width = Number(m[2]);
    if (width < 1 || width > 256) {
        throw new RangeError(`GHIL type '${typeName}' width ${width} out of supported [1..256] range`);
    }
    return { raw: typeName, width, signed: m[1] === 'i' };
}

/**
 * Parses a `GHIL` v1.0 program into a typed AST `{ kind: 'Program', declarations: [...] }`.
 */
export function parseGoldenHardwareIntent(source) {
    const tokens = tokenizeGhil(source);
    let pos = 0;

    const peek = (k = 0) => tokens[Math.min(tokens.length - 1, pos + k)];
    const locStr = (tok = peek()) => ` at line ${tok.line}:${tok.col}`;
    const match = (val) => {
        if (peek().value === val) { pos++; return true; }
        return false;
    };
    const expectVal = (val) => {
        const t = peek();
        if (t.value !== val) {
            throw new SyntaxError(`Expected '${val}', got '${t.value || t.type}'${locStr(t)}`);
        }
        pos++;
        return t;
    };
    const expectIdent = () => {
        const t = peek();
        if (t.type !== 'IDENT') {
            throw new SyntaxError(`Expected identifier, got '${t.value || t.type}'${locStr(t)}`);
        }
        pos++;
        return t.value;
    };

    const parseParamList = () => {
        const params = [];
        if (peek().value === ')') return params;
        do {
            const name = expectIdent();
            expectVal(':');
            const tyTok = peek();
            const tyName = expectIdent();
            params.push({ name, type: parseGhilTypeString(tyName, locStr(tyTok)) });
        } while (match(','));
        return params;
    };

    function parseExpr() {
        if (peek().value === 'if') return parseIfExpr();
        if (peek().value === 'diffuse') return parseDiffuseExpr();
        return parseLogicalOr();
    }

    function parseIfExpr() {
        expectVal('if');
        const cond = parseExpr();
        expectVal('{');
        const thenExpr = parseExpr();
        match(';');
        expectVal('}');
        expectVal('else');
        let elseExpr;
        if (peek().value === 'if') {
            elseExpr = parseIfExpr();
        } else {
            expectVal('{');
            elseExpr = parseExpr();
            match(';');
            expectVal('}');
        }
        return { kind: 'IfExpr', cond, thenExpr, elseExpr };
    }

    function parseDiffuseExpr() {
        expectVal('diffuse');
        expectVal('(');
        const args = [];
        if (peek().value !== ')') {
            do { args.push(parseExpr()); } while (match(','));
        }
        expectVal(')');
        return { kind: 'DiffuseExpr', args };
    }

    function parseLogicalOr() {
        let left = parseLogicalAnd();
        while (match('||')) {
            left = { kind: 'BinaryExpr', op: '||', left, right: parseLogicalAnd() };
        }
        return left;
    }

    function parseLogicalAnd() {
        let left = parseBitOr();
        while (match('&&')) {
            left = { kind: 'BinaryExpr', op: '&&', left, right: parseBitOr() };
        }
        return left;
    }

    function parseBitOr() {
        let left = parseBitXor();
        while (match('|')) {
            left = { kind: 'BinaryExpr', op: '|', left, right: parseBitXor() };
        }
        return left;
    }

    function parseBitXor() {
        let left = parseBitAnd();
        while (match('^')) {
            left = { kind: 'BinaryExpr', op: '^', left, right: parseBitAnd() };
        }
        return left;
    }

    function parseBitAnd() {
        let left = parseEq();
        while (match('&')) {
            left = { kind: 'BinaryExpr', op: '&', left, right: parseEq() };
        }
        return left;
    }

    function parseEq() {
        let left = parseRel();
        while (peek().value === '==' || peek().value === '!=') {
            const op = tokens[pos++].value;
            left = { kind: 'BinaryExpr', op, left, right: parseRel() };
        }
        return left;
    }

    function parseRel() {
        let left = parseShift();
        while (['<', '<=', '>', '>='].includes(peek().value)) {
            const op = tokens[pos++].value;
            left = { kind: 'BinaryExpr', op, left, right: parseShift() };
        }
        return left;
    }

    function parseShift() {
        let left = parseAdd();
        while (peek().value === '<<' || peek().value === '>>') {
            const op = tokens[pos++].value;
            left = { kind: 'BinaryExpr', op, left, right: parseAdd() };
        }
        return left;
    }

    function parseAdd() {
        let left = parseMul();
        while (peek().value === '+' || peek().value === '-') {
            const op = tokens[pos++].value;
            left = { kind: 'BinaryExpr', op, left, right: parseMul() };
        }
        return left;
    }

    function parseMul() {
        let left = parseUnary();
        while (match('*')) {
            left = { kind: 'BinaryExpr', op: '*', left, right: parseUnary() };
        }
        return left;
    }

    function parseUnary() {
        if (['~', '!', '-'].includes(peek().value)) {
            const op = tokens[pos++].value;
            return { kind: 'UnaryExpr', op, arg: parseUnary() };
        }
        return parsePrimary();
    }

    function parsePrimary() {
        const t = peek();
        if (t.type === 'NUMBER') {
            pos++;
            return { kind: 'Literal', value: t.value };
        }
        if (t.type === 'KW' && (t.value === 'true' || t.value === 'false')) {
            pos++;
            return { kind: 'Literal', value: t.value === 'true' ? 1n : 0n };
        }
        if (t.value === '(') {
            pos++;
            const inner = parseExpr();
            expectVal(')');
            return inner;
        }
        if (t.type === 'KW' && t.value === 'if') {
            return parseIfExpr();
        }
        if (t.type === 'KW' && t.value === 'diffuse') {
            return parseDiffuseExpr();
        }
        if (t.type === 'IDENT') {
            const name = tokens[pos++].value;
            // Width-cast or builtin function call `min(a, b)`, `max(a, b)`, `clamp(x, lo, hi)`, `mux(c, t, f)`, `u8(x)`
            if (match('(')) {
                const args = [];
                if (peek().value !== ')') {
                    do { args.push(parseExpr()); } while (match(','));
                }
                expectVal(')');
                return { kind: 'CallExpr', callee: name, args };
            }
            return { kind: 'VarRef', name };
        }
        throw new SyntaxError(`Unexpected token '${t.value || t.type}' in GHIL expression${locStr(t)}`);
    }

    const parseBudgetClause = () => {
        expectVal('budget');
        expectVal('{');
        const budget = { max_cells: 4, octaves: 8, cfg_k: 3, forbid: [] };
        while (peek().value !== '}' && peek().type !== 'EOF') {
            const key = expectIdent();
            expectVal(':');
            if (key === 'forbid') {
                expectVal('[');
                const list = [];
                if (peek().value !== ']') {
                    do { list.push(expectIdent()); } while (match(','));
                }
                expectVal(']');
                budget.forbid = list;
            } else {
                const numTok = peek();
                if (numTok.type !== 'NUMBER') {
                    throw new SyntaxError(`Expected integer literal for budget.${key}${locStr(numTok)}`);
                }
                pos++;
                budget[key] = Number(numTok.value);
            }
            match(',');
            match(';');
        }
        expectVal('}');
        return budget;
    };

    const parseExprBlockClause = (kw) => {
        expectVal(kw);
        expectVal('{');
        const exprs = [];
        while (peek().value !== '}' && peek().type !== 'EOF') {
            exprs.push(parseExpr());
            match(';');
        }
        expectVal('}');
        return exprs;
    };

    const parseClauses = () => {
        let budget = null;
        const requires = [];
        const ensures = [];
        while (['budget', 'require', 'ensure'].includes(peek().value)) {
            if (peek().value === 'budget') budget = parseBudgetClause();
            else if (peek().value === 'require') requires.push(...parseExprBlockClause('require'));
            else if (peek().value === 'ensure') ensures.push(...parseExprBlockClause('ensure'));
        }
        return { budget, requires, ensures };
    };

    const parseTileOrPipeline = (declKind) => {
        expectVal(declKind);
        const name = expectIdent();
        expectVal('(');
        const inputs = parseParamList();
        expectVal(')');
        expectVal('->');
        expectVal('(');
        const outputs = parseParamList();
        expectVal(')');

        const { budget, requires, ensures } = parseClauses();
        expectVal('{');

        const statements = [];
        while (peek().value !== '}' && peek().type !== 'EOF') {
            const t = peek();
            if (t.value === 'state') {
                pos++;
                const regName = expectIdent();
                expectVal(':');
                const tyTok = peek();
                const ty = parseGhilTypeString(expectIdent(), locStr(tyTok));
                expectVal('=');
                const initExpr = parseExpr();
                expectVal(';');
                statements.push({ kind: 'StateDecl', name: regName, type: ty, initExpr });
            } else if (t.value === 'let') {
                pos++;
                // Supports single `let x: u4 = expr;` OR multi-return sub-tile `let a, b = SubTile(x, y);`
                const targets = [{ name: expectIdent(), type: null }];
                if (match(':')) {
                    const tyTok = peek();
                    targets[0].type = parseGhilTypeString(expectIdent(), locStr(tyTok));
                } else {
                    while (match(',')) {
                        targets.push({ name: expectIdent(), type: null });
                    }
                }
                expectVal('=');
                const expr = parseExpr();
                expectVal(';');
                statements.push({ kind: 'LetStmt', targets, expr });
            } else if (t.value === 'next') {
                pos++;
                const regName = expectIdent();
                expectVal('=');
                const expr = parseExpr();
                expectVal(';');
                statements.push({ kind: 'NextStmt', name: regName, expr });
            } else if (t.value === 'return') {
                pos++;
                const expr = parseExpr();
                expectVal(';');
                statements.push({ kind: 'ReturnStmt', expr });
            } else if (t.type === 'IDENT' && peek(1).value === '=') {
                const target = expectIdent();
                expectVal('=');
                const expr = parseExpr();
                expectVal(';');
                statements.push({ kind: 'AssignOutStmt', name: target, expr });
            } else {
                throw new SyntaxError(`Unexpected statement token '${t.value || t.type}' in ${declKind} '${name}'${locStr(t)}`);
            }
        }
        expectVal('}');

        return {
            kind: declKind === 'tile' ? 'TileDecl' : 'PipelineDecl',
            name,
            inputs,
            outputs,
            budget,
            requires,
            ensures,
            statements
        };
    };

    const declarations = [];
    while (peek().type !== 'EOF') {
        const t = peek();
        if (t.value === 'tile' || t.value === 'pipeline') {
            declarations.push(parseTileOrPipeline(t.value));
        } else {
            throw new SyntaxError(`Expected 'tile' or 'pipeline' declaration, got '${t.value || t.type}'${locStr(t)}`);
        }
    }

    return {
        kind: 'Program',
        format: GHIL_LANGUAGE_FORMAT,
        declarations
    };
}

// ---------------------------------------------------------------------------
// 2. Exact Arbitrary-Width BigInt Evaluator for `GHIL` Expressions & Contracts
// ---------------------------------------------------------------------------

function maskWidth(w) {
    return w <= 0 ? 0n : ((1n << BigInt(w)) - 1n);
}

function toSignedBig(val, w) {
    const m = maskWidth(w);
    const u = BigInt(val) & m;
    const signBit = 1n << BigInt(Math.max(0, w - 1));
    return (u & signBit) !== 0n ? (u - (1n << BigInt(w))) : u;
}

export function evaluateGhilExprBigInt(expr, env, defaultWidth = 8, signedMode = false) {
    const mask = maskWidth(defaultWidth);
    switch (expr.kind) {
        case 'Literal':
            return BigInt(expr.value) & mask;
        case 'VarRef': {
            if (!(expr.name in env)) {
                throw new ReferenceError(`Unbound GHIL variable '${expr.name}' during evaluation`);
            }
            return BigInt(env[expr.name]) & mask;
        }
        case 'UnaryExpr': {
            const a = evaluateGhilExprBigInt(expr.arg, env, defaultWidth, signedMode);
            if (expr.op === '~') return (~a) & mask;
            if (expr.op === '!') return a === 0n ? 1n : 0n;
            if (expr.op === '-') return (-a) & mask;
            throw new Error(`Unsupported unary op '${expr.op}'`);
        }
        case 'IfExpr': {
            const c = evaluateGhilExprBigInt(expr.cond, env, defaultWidth, signedMode);
            return c !== 0n
                ? evaluateGhilExprBigInt(expr.thenExpr, env, defaultWidth, signedMode)
                : evaluateGhilExprBigInt(expr.elseExpr, env, defaultWidth, signedMode);
        }
        case 'CallExpr': {
            if (/^[ui][1-9][0-9]*$/.test(expr.callee) || expr.callee === 'bool') {
                const ty = parseGhilTypeString(expr.callee);
                const v = evaluateGhilExprBigInt(expr.args[0], env, Math.max(defaultWidth, ty.width), ty.signed);
                return v & maskWidth(ty.width);
            }
            const args = expr.args.map((a) => evaluateGhilExprBigInt(a, env, defaultWidth, signedMode));
            const cmpLt = (x, y) => (signedMode ? toSignedBig(x, defaultWidth) < toSignedBig(y, defaultWidth) : x < y);
            if (expr.callee === 'min') return cmpLt(args[0], args[1]) ? args[0] : args[1];
            if (expr.callee === 'max') return cmpLt(args[0], args[1]) ? args[1] : args[0];
            if (expr.callee === 'clamp') {
                const lo = args[1];
                const hi = args[2];
                if (cmpLt(args[0], lo)) return lo;
                if (cmpLt(hi, args[0])) return hi;
                return args[0];
            }
            if (expr.callee === 'mux') {
                return args[0] !== 0n ? args[1] : args[2];
            }
            throw new Error(`Unknown GHIL builtin call '${expr.callee}'`);
        }
        case 'BinaryExpr': {
            const l = evaluateGhilExprBigInt(expr.left, env, defaultWidth, signedMode);
            const r = evaluateGhilExprBigInt(expr.right, env, defaultWidth, signedMode);
            const ls = signedMode ? toSignedBig(l, defaultWidth) : l;
            const rs = signedMode ? toSignedBig(r, defaultWidth) : r;
            switch (expr.op) {
                case '+':  return (l + r) & mask;
                case '-':  return (l - r) & mask;
                case '*':  return (l * r) & mask;
                case '&':  return (l & r) & mask;
                case '|':  return (l | r) & mask;
                case '^':  return (l ^ r) & mask;
                case '<<': return (l << BigInt(Math.min(256, Number(r)))) & mask;
                case '>>': return signedMode
                    ? ((ls >> BigInt(Math.min(256, Number(r)))) & mask)
                    : ((l >> BigInt(Math.min(256, Number(r)))) & mask);
                case '==': return l === r ? 1n : 0n;
                case '!=': return l !== r ? 1n : 0n;
                case '<':  return ls < rs ? 1n : 0n;
                case '<=': return ls <= rs ? 1n : 0n;
                case '>':  return ls > rs ? 1n : 0n;
                case '>=': return ls >= rs ? 1n : 0n;
                case '&&': return (l !== 0n && r !== 0n) ? 1n : 0n;
                case '||': return (l !== 0n || r !== 0n) ? 1n : 0n;
                default:
                    throw new Error(`Unsupported binary op '${expr.op}'`);
            }
        }
        default:
            throw new Error(`Cannot directly evaluate GHIL AST node '${expr.kind}' without synthesis`);
    }
}

// ---------------------------------------------------------------------------
// 3. Direct Pre-`techmap` Yosys `write_json` Module Builder for `GHIL` AST
// ---------------------------------------------------------------------------

class YosysModuleNetlistBuilder {
    constructor(moduleName, { isTop = false } = {}) {
        this.moduleName = moduleName;
        this.isTop = isTop;
        this.nextBitId = 2;
        this.ports = {};
        this.cells = {};
        this.netnames = {};
        this.cellCounter = 0;
    }

    allocBits(width) {
        return Array.from({ length: width }, () => this.nextBitId++);
    }

    constBits(val, width) {
        const big = BigInt(val) & maskWidth(width);
        return Array.from({ length: width }, (_, b) => (((big >> BigInt(b)) & 1n) === 1n ? '1' : '0'));
    }

    resizeBits(bits, targetWidth, signed = false) {
        if (bits.length === targetWidth) return bits;
        if (bits.length > targetWidth) return bits.slice(0, targetWidth);
        const padBit = signed && bits.length > 0 ? bits[bits.length - 1] : '0';
        return [...bits, ...Array(targetWidth - bits.length).fill(padBit)];
    }

    addPort(name, direction, width, signed = false) {
        const bits = this.allocBits(width);
        const pObj = { direction, bits };
        if (signed) pObj.signed = 1;
        this.ports[name] = pObj;
        this.netnames[name] = { hide_name: 0, bits, ...(signed ? { signed: 1 } : {}), attributes: {} };
        return { bits, width, signed };
    }

    bindNetName(name, bits, signed = false) {
        this.netnames[name] = { hide_name: 0, bits, ...(signed ? { signed: 1 } : {}), attributes: {} };
    }

    emitUnary(type, aSig, yWidth, tag = 'u') {
        const yBits = this.allocBits(yWidth);
        const id = `$ghil$${this.cellCounter++}_${tag}_${type.slice(1)}`;
        this.cells[id] = {
            hide_name: 0,
            type,
            parameters: {
                A_SIGNED: encodeYosysParamBinary(aSig.signed ? 1 : 0, 32),
                A_WIDTH: encodeYosysParamBinary(aSig.bits.length, 32),
                Y_WIDTH: encodeYosysParamBinary(yWidth, 32)
            },
            attributes: {},
            port_directions: { A: 'input', Y: 'output' },
            connections: { A: aSig.bits, Y: yBits }
        };
        return { bits: yBits, width: yWidth, signed: aSig.signed };
    }

    emitBinary(type, aSig, bSig, yWidth, signed = false, tag = 'b') {
        const yBits = this.allocBits(yWidth);
        const id = `$ghil$${this.cellCounter++}_${tag}_${type.slice(1)}`;
        this.cells[id] = {
            hide_name: 0,
            type,
            parameters: {
                A_SIGNED: encodeYosysParamBinary(signed ? 1 : 0, 32),
                B_SIGNED: encodeYosysParamBinary(signed ? 1 : 0, 32),
                A_WIDTH: encodeYosysParamBinary(aSig.bits.length, 32),
                B_WIDTH: encodeYosysParamBinary(bSig.bits.length, 32),
                Y_WIDTH: encodeYosysParamBinary(yWidth, 32)
            },
            attributes: {},
            port_directions: { A: 'input', B: 'input', Y: 'output' },
            connections: { A: aSig.bits, B: bSig.bits, Y: yBits }
        };
        return { bits: yBits, width: yWidth, signed };
    }

    emitMux(condBitSig, trueSig, falseSig, width, signed = false, tag = 'mux') {
        const sBit = condBitSig.bits.length === 1
            ? condBitSig.bits
            : this.emitUnary('$reduce_bool', condBitSig, 1, 'cond_bool').bits;
        const aAligned = this.resizeBits(falseSig.bits, width, signed);
        const bAligned = this.resizeBits(trueSig.bits, width, signed);
        const yBits = this.allocBits(width);
        const id = `$ghil$${this.cellCounter++}_${tag}`;
        this.cells[id] = {
            hide_name: 0,
            type: '$mux',
            parameters: { WIDTH: encodeYosysParamBinary(width, 32) },
            attributes: {},
            port_directions: { A: 'input', B: 'input', S: 'input', Y: 'output' },
            // Yosys `$mux`: `S == 1 ? B : A`
            connections: { A: aAligned, B: bAligned, S: sBit, Y: yBits }
        };
        return { bits: yBits, width, signed };
    }

    emitAdff(regName, clkBits, rstBits, dBits, qBits, initVal, signed = false) {
        const width = qBits.length;
        const id = `$ghil$${this.cellCounter++}_state_${regName}`;
        this.cells[id] = {
            hide_name: 0,
            type: '$adff',
            parameters: {
                WIDTH: encodeYosysParamBinary(width, 32),
                CLK_POLARITY: encodeYosysParamBinary(1, 32),
                ARST_POLARITY: encodeYosysParamBinary(1, 32),
                ARST_VALUE: encodeYosysParamBinary(initVal, width)
            },
            attributes: { ghil_state: regName },
            port_directions: { CLK: 'input', ARST: 'input', D: 'input', Q: 'output' },
            connections: { CLK: clkBits, ARST: rstBits, D: this.resizeBits(dBits, width, signed), Q: qBits }
        };
        this.bindNetName(regName, qBits, signed);
    }

    emitFormalCheck(type, condSig, label = 'contract') {
        const aBit = condSig.bits.length === 1
            ? condSig.bits
            : this.emitUnary('$reduce_bool', condSig, 1, `${label}_bool`).bits;
        const id = `$formal$${this.cellCounter++}_${label}_${type.slice(1)}`;
        this.cells[id] = {
            hide_name: 0,
            type, // '$assert' | '$assume'
            parameters: {},
            attributes: {},
            port_directions: { A: 'input', EN: 'input' },
            connections: { A: aBit, EN: ['1'] }
        };
    }

    emitSubmoduleInstance(instName, subModuleName, subDecl, portConnections) {
        const port_directions = {};
        const connections = {};
        for (const p of subDecl.inputs) {
            port_directions[p.name] = 'input';
            connections[p.name] = portConnections[p.name];
        }
        if (portConnections.clk) {
            port_directions.clk = 'input';
            connections.clk = portConnections.clk;
        }
        if (portConnections.rst) {
            port_directions.rst = 'input';
            connections.rst = portConnections.rst;
        }
        for (const p of subDecl.outputs) {
            port_directions[p.name] = 'output';
            connections[p.name] = portConnections[p.name];
        }
        this.cells[instName] = {
            hide_name: 0,
            type: subModuleName,
            parameters: {},
            attributes: {},
            port_directions,
            connections
        };
    }

    toModuleObject() {
        const attributes = {};
        if (this.isTop) attributes.top = encodeYosysParamBinary(1, 32);
        return {
            attributes,
            ports: this.ports,
            cells: this.cells,
            memories: {},
            netnames: this.netnames
        };
    }
}

function lowerGhilExprToYosys(builder, expr, symTable, targetWidth, targetSigned = false) {
    switch (expr.kind) {
        case 'Literal':
            return {
                bits: builder.constBits(expr.value, targetWidth),
                width: targetWidth,
                signed: targetSigned
            };
        case 'VarRef': {
            const entry = symTable.get(expr.name);
            if (!entry) throw new ReferenceError(`Unknown GHIL signal '${expr.name}'`);
            return {
                bits: builder.resizeBits(entry.bits, targetWidth, entry.signed),
                width: targetWidth,
                signed: entry.signed
            };
        }
        case 'UnaryExpr': {
            if (expr.op === '!') {
                const a = lowerGhilExprToYosys(builder, expr.arg, symTable, targetWidth, targetSigned);
                const bit = builder.emitUnary('$logic_not', a, 1, 'lnot');
                return { bits: builder.resizeBits(bit.bits, targetWidth, false), width: targetWidth, signed: false };
            }
            const a = lowerGhilExprToYosys(builder, expr.arg, symTable, targetWidth, targetSigned);
            const cellType = expr.op === '~' ? '$not' : '$neg';
            return builder.emitUnary(cellType, a, targetWidth, 'un');
        }
        case 'IfExpr': {
            const cond = lowerGhilExprToYosys(builder, expr.cond, symTable, 1, false);
            const tBranch = lowerGhilExprToYosys(builder, expr.thenExpr, symTable, targetWidth, targetSigned);
            const fBranch = lowerGhilExprToYosys(builder, expr.elseExpr, symTable, targetWidth, targetSigned);
            return builder.emitMux(cond, tBranch, fBranch, targetWidth, targetSigned, 'if_mux');
        }
        case 'CallExpr': {
            if (/^[ui][1-9][0-9]*$/.test(expr.callee) || expr.callee === 'bool') {
                const ty = parseGhilTypeString(expr.callee);
                const inner = lowerGhilExprToYosys(builder, expr.args[0], symTable, ty.width, ty.signed);
                return {
                    bits: builder.resizeBits(inner.bits, targetWidth, ty.signed),
                    width: targetWidth,
                    signed: ty.signed
                };
            }
            if (expr.callee === 'min' || expr.callee === 'max') {
                const a = lowerGhilExprToYosys(builder, expr.args[0], symTable, targetWidth, targetSigned);
                const b = lowerGhilExprToYosys(builder, expr.args[1], symTable, targetWidth, targetSigned);
                const lt = builder.emitBinary('$lt', a, b, 1, targetSigned, `${expr.callee}_lt`);
                return expr.callee === 'min'
                    ? builder.emitMux(lt, a, b, targetWidth, targetSigned, 'min_mux')
                    : builder.emitMux(lt, b, a, targetWidth, targetSigned, 'max_mux');
            }
            if (expr.callee === 'clamp') {
                const x = lowerGhilExprToYosys(builder, expr.args[0], symTable, targetWidth, targetSigned);
                const lo = lowerGhilExprToYosys(builder, expr.args[1], symTable, targetWidth, targetSigned);
                const hi = lowerGhilExprToYosys(builder, expr.args[2], symTable, targetWidth, targetSigned);
                const ltLo = builder.emitBinary('$lt', x, lo, 1, targetSigned, 'clamp_lo_lt');
                const floored = builder.emitMux(ltLo, lo, x, targetWidth, targetSigned, 'clamp_lo_mux');
                const ltHi = builder.emitBinary('$lt', hi, floored, 1, targetSigned, 'clamp_hi_lt');
                return builder.emitMux(ltHi, hi, floored, targetWidth, targetSigned, 'clamp_hi_mux');
            }
            if (expr.callee === 'mux') {
                const c = lowerGhilExprToYosys(builder, expr.args[0], symTable, 1, false);
                const t = lowerGhilExprToYosys(builder, expr.args[1], symTable, targetWidth, targetSigned);
                const f = lowerGhilExprToYosys(builder, expr.args[2], symTable, targetWidth, targetSigned);
                return builder.emitMux(c, t, f, targetWidth, targetSigned, 'call_mux');
            }
            throw new Error(`Unsupported GHIL call '${expr.callee}'`);
        }
        case 'BinaryExpr': {
            const inferOperandWidth = (node) => {
                if (node.kind === 'VarRef' && symTable.has(node.name)) return symTable.get(node.name).width;
                if (node.kind === 'CallExpr' && (/^[ui][1-9][0-9]*$/.test(node.callee) || node.callee === 'bool')) {
                    return parseGhilTypeString(node.callee).width;
                }
                return targetWidth;
            };

            if (['==', '!=', '<', '<=', '>', '>='].includes(expr.op)) {
                const opW = Math.max(targetWidth, inferOperandWidth(expr.left), inferOperandWidth(expr.right));
                const signedCmp = (expr.left.kind === 'VarRef' && symTable.get(expr.left.name)?.signed) ||
                    (expr.right.kind === 'VarRef' && symTable.get(expr.right.name)?.signed) ||
                    targetSigned;
                const l = lowerGhilExprToYosys(builder, expr.left, symTable, opW, signedCmp);
                const r = lowerGhilExprToYosys(builder, expr.right, symTable, opW, signedCmp);
                const mapOp = { '==': '$eq', '!=': '$ne', '<': '$lt', '<=': '$le', '>': '$gt', '>=': '$ge' };
                const cmp = builder.emitBinary(mapOp[expr.op], l, r, 1, signedCmp, 'cmp');
                return {
                    bits: builder.resizeBits(cmp.bits, targetWidth, false),
                    width: targetWidth,
                    signed: false
                };
            }
            if (expr.op === '&&' || expr.op === '||') {
                const l = lowerGhilExprToYosys(builder, expr.left, symTable, 1, false);
                const r = lowerGhilExprToYosys(builder, expr.right, symTable, 1, false);
                const lg = builder.emitBinary(expr.op === '&&' ? '$logic_and' : '$logic_or', l, r, 1, false, 'logic');
                return {
                    bits: builder.resizeBits(lg.bits, targetWidth, false),
                    width: targetWidth,
                    signed: false
                };
            }
            const l = lowerGhilExprToYosys(builder, expr.left, symTable, targetWidth, targetSigned);
            const r = lowerGhilExprToYosys(builder, expr.right, symTable, targetWidth, targetSigned);
            const arithMap = {
                '+': '$add',
                '-': '$sub',
                '*': '$mul',
                '&': '$and',
                '|': '$or',
                '^': '$xor',
                '<<': '$shl',
                '>>': targetSigned ? '$sshr' : '$shr'
            };
            return builder.emitBinary(arithMap[expr.op], l, r, targetWidth, targetSigned, 'alu');
        }
        default:
            throw new Error(`Unsupported GHIL expression kind '${expr.kind}' in direct Yosys lowering`);
    }
}

// ---------------------------------------------------------------------------
// 4. Generative Diffusion Synthesis Solver for `diffuse(...)` Holes
// ---------------------------------------------------------------------------

/**
 * Extracts the functional specification expression `outName == <SpecExpr>` from an `ensure` block.
 */
function extractEnsureEqualityOracleExpr(ensures, outputName) {
    for (const e of ensures) {
        if (e.kind === 'BinaryExpr' && e.op === '==') {
            if (e.left.kind === 'VarRef' && e.left.name === outputName) return e.right;
            if (e.right.kind === 'VarRef' && e.right.name === outputName) return e.left;
        }
    }
    return null;
}

/**
 * Searches for a compact `CircuitGenome` (`<= maxCells` cells, respecting `forbidSet`) whose
 * word-level evaluation matches `oracleEvalFn(inVals)` across ALL $2^{M \cdot W}$ inputs (`<= 10` bits)
 * or a dense 256-point Golden-Weyl truth cube.
 */
function synthesizeCompactOracleGenomeFromSpec(oracleEvalFn, {
    numInputs,
    bitWidth,
    maxCells = 4,
    forbidOpTypes = new Set()
}) {
    const totalBits = numInputs * bitWidth;
    const numPts = 1 << Math.min(8, totalBits);
    const mask = maskWidth(bitWidth);
    const testInputs = [];
    const targetVals = new BigUint64Array(numPts);

    for (let idx = 0; idx < numPts; idx++) {
        const vec = totalBits <= 8
            ? BigInt(idx)
            : ((BigInt(idx) * 2654435761n) & maskWidth(totalBits));
        const ins = [];
        for (let p = 0; p < numInputs; p++) {
            ins.push((vec >> BigInt(p * bitWidth)) & mask);
        }
        testInputs.push(ins);
        targetVals[idx] = BigInt(oracleEvalFn(ins)) & mask;
    }

    const allowedOps = DIFFUSION_YOSYS_CELL_PALETTE
        .filter((op) => !forbidOpTypes.has(op.type))
        .map((op) => op.id);

    // Precompute wire truth vectors (`numInputs` inputs + `0`, `1`, `1<<(W-1)`)
    const halfBit = 1n << BigInt(Math.max(0, bitWidth - 1));
    const baseWires = [];
    for (let p = 0; p < numInputs; p++) {
        const vec = new BigUint64Array(numPts);
        for (let idx = 0; idx < numPts; idx++) vec[idx] = testInputs[idx][p];
        baseWires.push(vec);
    }
    const c0 = new BigUint64Array(numPts);
    const c1 = new BigUint64Array(numPts); c1.fill(1n & mask);
    const cH = new BigUint64Array(numPts); cH.fill(halfBit & mask);
    baseWires.push(c0, c1, cH);

    const evalCellVec = (op, vecA, vecB) => {
        const out = new BigUint64Array(numPts);
        for (let i = 0; i < numPts; i++) {
            const a = vecA[i];
            const b = vecB[i];
            let y = 0n;
            switch (op) {
                case 0: y = a; break;
                case 1: y = (~a) & mask; break;
                case 2: y = (a & b) & mask; break;
                case 3: y = (a | b) & mask; break;
                case 4: y = (a ^ b) & mask; break;
                case 5: y = (a + b) & mask; break;
                case 6: y = (a - b) & mask; break;
                case 7: y = a < b ? 1n : 0n; break;
                case 8: y = a === b ? 1n : 0n; break;
                case 9: y = a >= b ? b : a; break;
                default: y = a; break;
            }
            out[i] = y & mask;
        }
        return out;
    };

    const vecSignature = (vec) => {
        // Fast 64-bit FNV-like rolling hash over 256-entry truth vector to deduplicate semantically identical sub-cones!
        let h1 = 14695981039346656037n;
        for (let i = 0; i < numPts; i++) {
            h1 ^= vec[i] + BigInt(i * 17);
            h1 = (h1 * 1099511628211n) & 0xffffffffffffffffn;
        }
        return h1;
    };

    const vecEqualsTarget = (vec) => {
        for (let i = 0; i < numPts; i++) {
            if (vec[i] !== targetVals[i]) return false;
        }
        return true;
    };

    const vecHammingSim = (vec) => {
        let matchBits = 0;
        for (let i = 0; i < numPts; i++) {
            const diff = vec[i] ^ targetVals[i];
            if (diff === 0n) {
                matchBits += bitWidth;
            } else {
                for (let b = 0; b < bitWidth; b++) {
                    if (((diff >> BigInt(b)) & 1n) === 0n) matchBits++;
                }
            }
        }
        return matchBits;
    };

    // Check 0-cell pass-through
    for (let src = 0; src < baseWires.length; src++) {
        if (vecEqualsTarget(baseWires[src])) {
            const cells = Array.from({ length: maxCells }, (_, s) => ({
                op: 0,
                srcA: s === 0 ? src : baseWires.length + s - 1,
                srcB: 0
            }));
            return { numInputs, bitWidth, activeCellsUsed: 1, cells };
        }
    }

    // Deduped beam-exact constructive DAG frontier up to `maxCells` (e.g. `1..4` cells)
    let states = [{ cells: [], wires: baseWires, score: 0 }];
    const BEAM_CAP = 320;

    for (let depth = 1; depth <= maxCells; depth++) {
        const nextStates = [];
        const seenStateHashes = new Set();

        for (const st of states) {
            const numAvail = st.wires.length;
            const localSeenWire = new Set();
            for (let w = 0; w < numAvail; w++) localSeenWire.add(vecSignature(st.wires[w]));

            for (const op of allowedOps) {
                if (op === 0) continue; // skip redundant `$pos` inside constructive prefix
                const isCommutative = (op === 2 || op === 3 || op === 4 || op === 5 || op === 8 || op === 9);
                const isUnary = (op === 1);

                for (let a = 0; a < numAvail; a++) {
                    const bStart = isUnary ? 0 : (isCommutative ? a : 0);
                    const bEnd = isUnary ? 1 : numAvail;
                    for (let b = bStart; b < bEnd; b++) {
                        if (!isUnary && (op === 2 || op === 3 || op === 4 || op === 6 || op === 7 || op === 8 || op === 9) && a === b) {
                            continue;
                        }
                        const outVec = evalCellVec(op, st.wires[a], st.wires[b]);
                        if (vecEqualsTarget(outVec)) {
                            const foundCells = [...st.cells, { op, srcA: a, srcB: b }];
                            while (foundCells.length < maxCells) {
                                const prevWire = baseWires.length + foundCells.length - 1;
                                foundCells.push({ op: 0, srcA: prevWire, srcB: prevWire });
                            }
                            return {
                                numInputs,
                                bitWidth,
                                activeCellsUsed: depth,
                                cells: foundCells
                            };
                        }

                        // Lazy De-Morgan complement shortcut (`rot = 1`): if `~outVec === target` and `!forbidOpTypes.has('$not')`
                        if (depth + 1 <= maxCells && !forbidOpTypes.has('$not')) {
                            let invMatch = true;
                            for (let ii = 0; ii < numPts; ii++) {
                                if (((~outVec[ii]) & mask) !== targetVals[ii]) { invMatch = false; break; }
                            }
                            if (invMatch) {
                                const foundCells = [
                                    ...st.cells,
                                    { op, srcA: a, srcB: b },
                                    { op: 1, srcA: numAvail, srcB: 0 }
                                ];
                                while (foundCells.length < maxCells) {
                                    const prevWire = baseWires.length + foundCells.length - 1;
                                    foundCells.push({ op: 0, srcA: prevWire, srcB: prevWire });
                                }
                                return {
                                    numInputs,
                                    bitWidth,
                                    activeCellsUsed: depth + 1,
                                    cells: foundCells
                                };
                            }
                        }

                        if (depth < maxCells) {
                            const sig = vecSignature(outVec);
                            if (localSeenWire.has(sig)) continue;
                            const invVec = new BigUint64Array(numPts);
                            for (let ii = 0; ii < numPts; ii++) invVec[ii] = (~outVec[ii]) & mask;
                            const invSig = vecSignature(invVec);
                            const canonOrbitSig = sig <= invSig ? sig : invSig;
                            const stateKey = `${depth}:${canonOrbitSig}:${st.cells.length}`;
                            if (seenStateHashes.has(stateKey)) continue;
                            seenStateHashes.add(stateKey);
                            nextStates.push({
                                cells: [...st.cells, { op, srcA: a, srcB: b }],
                                wires: [...st.wires, outVec],
                                score: Math.max(vecHammingSim(outVec), vecHammingSim(invVec))
                            });
                        }
                    }
                }
            }
        }

        nextStates.sort((x, y) => y.score - x.score);
        states = nextStates.slice(0, BEAM_CAP);
        if (states.length === 0) break;
    }

    return null;
}

// ---------------------------------------------------------------------------
// 5. Pre-`techmap` Yosys `write_json` -> Synthesizable Verilog-2005 Emitter
// ---------------------------------------------------------------------------

function sanitizeVerilogIdent(rawName) {
    const clean = String(rawName).replace(/[^A-Za-z0-9_]/g, '_').replace(/^_+/, 'w_');
    return /^[0-9]/.test(clean) ? `n_${clean}` : clean;
}

/**
 * Decompiles ANY schema-valid Pre-`techmap` Yosys `write_json` document (single-module or
 * hierarchical multi-module, combinational or sequential `$dff`/`$adff`/`$sdff`, plus formal
 * `$assert`/`$assume` properties) into clean, human-readable **Synthesizable Verilog-2005 /
 * SystemVerilog RTL (`.v`)**!
 */
export function emitSynthesizableVerilogFromYosysJson(yosysJson, {
    includeFormalDirectives = true,
    inlineFormalGuards = false
} = {}) {
    const doc = typeof yosysJson === 'string' ? JSON.parse(yosysJson) : yosysJson;
    const check = validateYosysJsonSchema(doc);
    if (!check.valid) {
        throw new Error(`Cannot emit Verilog from invalid Yosys JSON: ${check.errors.join('; ')}`);
    }

    const moduleLines = [];
    moduleLines.push('// ============================================================================');
    moduleLines.push('// Auto-Generated Synthesizable Verilog-2005 / Formal RTL');
    moduleLines.push(`// Source IR: ${doc.creator || 'Numerak Golden Hardware-Intent & Circuit Diffusion Engine'}`);
    moduleLines.push('// ============================================================================\n');

    for (const [modName, mod] of Object.entries(doc.modules)) {
        const ports = mod.ports || {};
        const cells = mod.cells || {};
        const usedIdents = new Set(['clk', 'rst', 'input', 'output', 'wire', 'reg', 'module', 'endmodule', 'assign', 'always', 'posedge', 'if', 'else']);

        const uniqueIdent = (preferred) => {
            const base = sanitizeVerilogIdent(preferred);
            if (!usedIdents.has(base)) {
                usedIdents.add(base);
                return base;
            }
            let k = 1;
            while (usedIdents.has(`${base}_${k}`)) k++;
            const id = `${base}_${k}`;
            usedIdents.add(id);
            return id;
        };

        // Map individual Yosys bit IDs -> Verilog signal expression `sig` or `sig[idx]`
        const bitExprMap = new Map();
        // Whole-bus lookup `JSON.stringify(bits)` -> clean vector identifier
        const busIdentMap = new Map();

        const portDecls = [];
        const portNamesOrdered = Object.keys(ports);
        // Reserve all port names first
        const portVerilogNames = new Map();
        for (const pName of portNamesOrdered) {
            const vName = sanitizeVerilogIdent(pName);
            usedIdents.add(vName);
            portVerilogNames.set(pName, vName);
        }

        // Detect which output ports or internal signals are driven directly by `$dff`/`$adff`/`$sdff` Q outputs
        const seqRegBitKeySet = new Set();
        for (const cDef of Object.values(cells)) {
            if (['$dff', '$adff', '$sdff'].includes(cDef.type) && Array.isArray(cDef.connections?.Q)) {
                seqRegBitKeySet.add(JSON.stringify(cDef.connections.Q));
            }
        }

        for (const pName of portNamesOrdered) {
            const pDef = ports[pName];
            const vName = portVerilogNames.get(pName);
            const w = pDef.bits.length;
            const signedKw = pDef.signed ? ' signed' : '';
            const rangeStr = w > 1 ? ` [${w - 1}:0]` : '';
            const isSeqOut = pDef.direction === 'output' && seqRegBitKeySet.has(JSON.stringify(pDef.bits));
            const storageKw = isSeqOut ? 'reg' : 'wire';
            portDecls.push(`    ${pDef.direction} ${storageKw}${signedKw}${rangeStr} ${vName}`);

            busIdentMap.set(JSON.stringify(pDef.bits), vName);
            for (let b = 0; b < w; b++) {
                const bitId = pDef.bits[b];
                if (typeof bitId === 'number') {
                    bitExprMap.set(bitId, w === 1 ? vName : `${vName}[${b}]`);
                }
            }
        }

        // Pre-allocate clean wire/reg declarations for all internal cell outputs
        const wireDecls = [];
        const cellOutIdent = new Map();

        // Preferred netnames from `mod.netnames`
        const bitsToPreferredNetname = new Map();
        for (const [nName, nDef] of Object.entries(mod.netnames || {})) {
            if (!nDef.hide_name && Array.isArray(nDef.bits) && !(nName in ports)) {
                bitsToPreferredNetname.set(JSON.stringify(nDef.bits), nName);
            }
        }

        for (const [cName, cDef] of Object.entries(cells)) {
            const cType = cDef.type;
            const conns = cDef.connections || {};
            const params = decodeYosysParamDict(cDef.parameters || {});

            if (['$assert', '$assume', '$cover'].includes(cType)) continue;

            if (cType in doc.modules) {
                // Hierarchical submodule: allocate wires for any output connections not already mapped to a port/wire
                const subMod = doc.modules[cType];
                for (const [spName, spDef] of Object.entries(subMod.ports || {})) {
                    if (spDef.direction === 'output' && Array.isArray(conns[spName])) {
                        const key = JSON.stringify(conns[spName]);
                        if (!busIdentMap.has(key)) {
                            const w = conns[spName].length;
                            const vWire = uniqueIdent(bitsToPreferredNetname.get(key) || `${cName}_${spName}`);
                            const rangeStr = w > 1 ? ` [${w - 1}:0]` : '';
                            wireDecls.push(`    wire${rangeStr} ${vWire};`);
                            busIdentMap.set(key, vWire);
                            for (let b = 0; b < w; b++) {
                                const bitId = conns[spName][b];
                                if (typeof bitId === 'number' && !bitExprMap.has(bitId)) {
                                    bitExprMap.set(bitId, w === 1 ? vWire : `${vWire}[${b}]`);
                                }
                            }
                        }
                    }
                }
                continue;
            }

            const outPortName = ['$dff', '$adff', '$sdff'].includes(cType) ? 'Q' : 'Y';
            const outBits = conns[outPortName];
            if (!Array.isArray(outBits)) continue;

            const key = JSON.stringify(outBits);
            let vIdent = busIdentMap.get(key);
            if (!vIdent) {
                const w = outBits.length;
                const isSeq = ['$dff', '$adff', '$sdff'].includes(cType);
                const isSigned = Boolean(params.A_SIGNED && params.B_SIGNED) || Boolean(cType === '$neg' && params.A_SIGNED);
                vIdent = uniqueIdent(bitsToPreferredNetname.get(key) || cName);
                const kw = isSeq ? 'reg' : 'wire';
                const signedKw = isSigned ? ' signed' : '';
                const rangeStr = w > 1 ? ` [${w - 1}:0]` : '';
                wireDecls.push(`    ${kw}${signedKw}${rangeStr} ${vIdent};`);
                busIdentMap.set(key, vIdent);
                for (let b = 0; b < w; b++) {
                    const bitId = outBits[b];
                    if (typeof bitId === 'number' && !bitExprMap.has(bitId)) {
                        bitExprMap.set(bitId, w === 1 ? vIdent : `${vIdent}[${b}]`);
                    }
                }
            }
            cellOutIdent.set(cName, vIdent);
        }

        // Helper formatting an arbitrary Yosys bit-vector `[bit_0, bit_1, ...]` (LSB-first!) as a legal Verilog expression
        const formatBitVecExpr = (bits) => {
            if (!Array.isArray(bits) || bits.length === 0) return "1'b0";
            const key = JSON.stringify(bits);
            if (busIdentMap.has(key)) return busIdentMap.get(key);

            // Pure constant bit-vector?
            if (bits.every((b) => typeof b === 'string')) {
                const msbFirst = [...bits].reverse().join('');
                if (/^[01]+$/.test(msbFirst)) {
                    const dec = BigInt(`0b${msbFirst}`);
                    return `${bits.length}'d${dec.toString(10)}`;
                }
                return `${bits.length}'b${msbFirst}`;
            }

            if (bits.length === 1) {
                const b = bits[0];
                if (typeof b === 'string') return `1'b${b}`;
                return bitExprMap.get(b) || `1'b0`;
            }

            // General concatenation `{msb, ..., lsb}`
            const partsMsbFirst = [...bits].reverse().map((b) => {
                if (typeof b === 'string') return `1'b${b}`;
                return bitExprMap.get(b) || `1'b0`;
            });
            return `{${partsMsbFirst.join(', ')}}`;
        };

        const assignStmts = [];
        const seqBlocks = [];
        const subInstStmts = [];
        const formalStmts = [];

        for (const [cName, cDef] of Object.entries(cells)) {
            const cType = cDef.type;
            const conns = cDef.connections || {};
            const params = decodeYosysParamDict(cDef.parameters || {});

            if (['$assert', '$assume', '$cover'].includes(cType)) {
                if (!includeFormalDirectives) continue;
                const aExpr = formatBitVecExpr(conns.A || ['1']);
                const enExpr = formatBitVecExpr(conns.EN || ['1']);
                const guard = enExpr === "1'd1" || enExpr === "1'b1" ? aExpr : `(!(${enExpr}) || (${aExpr}))`;
                const kw = cType === '$assume' ? 'assume' : (cType === '$cover' ? 'cover' : 'assert');
                formalStmts.push(`    ${kw}(${guard});`);
                continue;
            }

            if (cType in doc.modules) {
                const subMod = doc.modules[cType];
                const bindings = Object.keys(subMod.ports || {})
                    .filter((sp) => sp in conns)
                    .map((sp) => `.${sanitizeVerilogIdent(sp)}(${formatBitVecExpr(conns[sp])})`);
                subInstStmts.push(`    ${sanitizeVerilogIdent(cType)} ${uniqueIdent(cName)} (${bindings.join(', ')});`);
                continue;
            }

            const lhs = cellOutIdent.get(cName);
            if (!lhs) continue;

            if (cType === '$dff') {
                const clk = formatBitVecExpr(conns.CLK);
                const d = formatBitVecExpr(conns.D);
                const edge = (params.CLK_POLARITY ?? 1) ? 'posedge' : 'negedge';
                seqBlocks.push(
                    `    always @(${edge} ${clk}) begin\n` +
                    `        ${lhs} <= ${d};\n` +
                    `    end`
                );
                continue;
            }
            if (cType === '$adff') {
                const clk = formatBitVecExpr(conns.CLK);
                const arst = formatBitVecExpr(conns.ARST);
                const d = formatBitVecExpr(conns.D);
                const w = (conns.Q || []).length || Number(params.WIDTH || 1);
                const initVal = BigInt(params.ARST_VALUE ?? 0);
                const clkEdge = (params.CLK_POLARITY ?? 1) ? 'posedge' : 'negedge';
                const rstEdge = (params.ARST_POLARITY ?? 1) ? 'posedge' : 'negedge';
                const rstCond = (params.ARST_POLARITY ?? 1) ? arst : `!${arst}`;
                seqBlocks.push(
                    `    always @(${clkEdge} ${clk} or ${rstEdge} ${arst}) begin\n` +
                    `        if (${rstCond})\n` +
                    `            ${lhs} <= ${w}'d${initVal.toString(10)};\n` +
                    `        else\n` +
                    `            ${lhs} <= ${d};\n` +
                    `    end`
                );
                continue;
            }
            if (cType === '$sdff') {
                const clk = formatBitVecExpr(conns.CLK);
                const srst = formatBitVecExpr(conns.SRST);
                const d = formatBitVecExpr(conns.D);
                const w = (conns.Q || []).length || Number(params.WIDTH || 1);
                const initVal = BigInt(params.SRST_VALUE ?? 0);
                const clkEdge = (params.CLK_POLARITY ?? 1) ? 'posedge' : 'negedge';
                const rstCond = (params.SRST_POLARITY ?? 1) ? srst : `!${srst}`;
                seqBlocks.push(
                    `    always @(${clkEdge} ${clk}) begin\n` +
                    `        if (${rstCond})\n` +
                    `            ${lhs} <= ${w}'d${initVal.toString(10)};\n` +
                    `        else\n` +
                    `            ${lhs} <= ${d};\n` +
                    `    end`
                );
                continue;
            }

            const aRaw = conns.A ? formatBitVecExpr(conns.A) : "1'b0";
            const bRaw = conns.B ? formatBitVecExpr(conns.B) : "1'b0";
            const aSigned = Boolean(params.A_SIGNED);
            const bSigned = Boolean(params.B_SIGNED);
            const aExpr = aSigned ? `$signed(${aRaw})` : aRaw;
            const bExpr = bSigned ? `$signed(${bRaw})` : bRaw;

            let rhs;
            switch (cType) {
                case '$pos':        rhs = aRaw; break;
                case '$not':        rhs = `~(${aRaw})`; break;
                case '$neg':        rhs = `-(${aExpr})`; break;
                case '$logic_not':  rhs = `!(${aRaw})`; break;
                case '$reduce_and': rhs = `&(${aRaw})`; break;
                case '$reduce_or':
                case '$reduce_bool':rhs = `|(${aRaw})`; break;
                case '$reduce_xor': rhs = `^(${aRaw})`; break;
                case '$add':        rhs = `(${aExpr} + ${bExpr})`; break;
                case '$sub':        rhs = `(${aExpr} - ${bExpr})`; break;
                case '$mul':        rhs = `(${aExpr} * ${bExpr})`; break;
                case '$and':        rhs = `(${aRaw} & ${bRaw})`; break;
                case '$or':         rhs = `(${aRaw} | ${bRaw})`; break;
                case '$xor':        rhs = `(${aRaw} ^ ${bRaw})`; break;
                case '$xnor':       rhs = `~(${aRaw} ^ ${bRaw})`; break;
                case '$shl':
                case '$sshl':       rhs = `(${aRaw} << ${bRaw})`; break;
                case '$shr':        rhs = `(${aRaw} >> ${bRaw})`; break;
                case '$sshr':       rhs = `($signed(${aRaw}) >>> ${bRaw})`; break;
                case '$eq':         rhs = `(${aExpr} == ${bExpr})`; break;
                case '$ne':         rhs = `(${aExpr} != ${bExpr})`; break;
                case '$lt':         rhs = `(${aExpr} < ${bExpr})`; break;
                case '$le':         rhs = `(${aExpr} <= ${bExpr})`; break;
                case '$gt':         rhs = `(${aExpr} > ${bExpr})`; break;
                case '$ge':         rhs = `(${aExpr} >= ${bExpr})`; break;
                case '$logic_and':  rhs = `((${aRaw}) && (${bRaw}))`; break;
                case '$logic_or':   rhs = `((${aRaw}) || (${bRaw}))`; break;
                case '$mux': {
                    const sRaw = formatBitVecExpr(conns.S);
                    // Yosys `$mux`: `S ? B : A`
                    rhs = `(${sRaw} ? ${bRaw} : ${aRaw})`;
                    break;
                }
                default:
                    throw new Error(`Unsupported Yosys cell '${cType}' in Verilog emitter`);
            }
            assignStmts.push(`    assign ${lhs} = ${rhs};`);
        }

        // Also check if any output port shares exact bit IDs with an input port / constant with no driving cell
        for (const pName of portNamesOrdered) {
            const pDef = ports[pName];
            if (pDef.direction !== 'output') continue;
            const vOut = portVerilogNames.get(pName);
            const drivenByCell = [...cellOutIdent.values()].includes(vOut);
            const key = JSON.stringify(pDef.bits);
            if (!drivenByCell && !seqRegBitKeySet.has(key)) {
                const elemExpr = pDef.bits.length === 1
                    ? (typeof pDef.bits[0] === 'string' ? `1'b${pDef.bits[0]}` : bitExprMap.get(pDef.bits[0]))
                    : null;
                if (elemExpr && elemExpr !== vOut) {
                    assignStmts.push(`    assign ${vOut} = ${elemExpr};`);
                }
            }
        }

        moduleLines.push(`module ${sanitizeVerilogIdent(modName)} (`);
        moduleLines.push(portDecls.join(',\n'));
        moduleLines.push(');');
        if (wireDecls.length > 0) moduleLines.push(wireDecls.join('\n'));
        if (subInstStmts.length > 0) moduleLines.push(subInstStmts.join('\n'));
        if (assignStmts.length > 0) moduleLines.push(assignStmts.join('\n'));
        if (seqBlocks.length > 0) moduleLines.push(seqBlocks.join('\n'));
        if (formalStmts.length > 0) {
            if (inlineFormalGuards) {
                moduleLines.push('`ifdef FORMAL');
                moduleLines.push(formalStmts.join('\n'));
                moduleLines.push('`endif');
            } else {
                moduleLines.push(formalStmts.join('\n'));
            }
        }
        moduleLines.push('endmodule\n');
    }

    return moduleLines.join('\n');
}

// ---------------------------------------------------------------------------
// 6. End-to-End `GHIL` -> Golden Diffusion + SMT Stake -> Yosys JSON -> Verilog Compiler
// ---------------------------------------------------------------------------

function containsDiffuseExpr(node) {
    if (!node || typeof node !== 'object') return false;
    if (node.kind === 'DiffuseExpr') return true;
    for (const v of Object.values(node)) {
        if (Array.isArray(v) && v.some((x) => containsDiffuseExpr(x))) return true;
        if (v && typeof v === 'object' && containsDiffuseExpr(v)) return true;
    }
    return false;
}

/**
 * Compiles a `GHIL` v1.0 program (`source`) end-to-end into:
 *   1. Pre-`techmap` **Yosys `write_json` IR** (`yosysJson`, schema-validated)
 *   2. **Synthesizable Verilog-2005 / SystemVerilog RTL** (`verilogSource` + `pureSynthesizableVerilog`)
 *   3. **Qualified-Stake Formal SMT Proof** (`stakeVerification`, `verdict === CONFIRMED` / `UNSAT` + Lingo SHA-256 seal)
 *   4. **Round-Trip RTL Equivalence Proof** (`roundTripVerilogVerification`, re-parsing the emitted Verilog
 *      into Yosys JSON and verifying 100% formal + cycle-simulation equivalence!)
 */
export async function compileGoldenHardwareIntent(source, {
    device = null,
    topName = null,
    diffusionTrainEpochs = 14,
    diffusionSeed = 1597,
    verifyRoundTripVerilog = true,
    bmcMaxK = 10
} = {}) {
    const t0 = performance.now();
    const ast = typeof source === 'string' ? parseGoldenHardwareIntent(source) : source;
    if (!ast.declarations || ast.declarations.length === 0) {
        throw new Error('GHIL program contains no tile or pipeline declarations');
    }

    const declMap = new Map();
    for (const d of ast.declarations) declMap.set(d.name, d);
    const chosenTop = topName || ast.declarations[ast.declarations.length - 1].name;
    if (!declMap.has(chosenTop)) {
        throw new Error(`Requested top declaration '${chosenTop}' not found in GHIL program`);
    }

    const compiledModules = {};
    const tileSequentialMap = new Map(); // declName -> boolean (needs clk/rst)
    const diffusionReports = {};
    const tileVerifications = {};

    for (const decl of ast.declarations) {
        const isTop = decl.name === chosenTop;

        // Case A: Generative Diffusion Tile (`diffuse(...)` inside a combinational single-output tile!)
        const diffuseStmt = decl.statements.find((st) => containsDiffuseExpr(st));
        if (decl.kind === 'TileDecl' && diffuseStmt) {
            if (decl.outputs.length !== 1) {
                throw new Error(`Generative diffuse(...) tile '${decl.name}' currently requires a single output port`);
            }
            const outParam = decl.outputs[0];
            const bitWidth = outParam.type.width;
            const numInputs = decl.inputs.length;
            const oracleExpr = extractEnsureEqualityOracleExpr(decl.ensures, outParam.name);
            if (!oracleExpr) {
                throw new Error(
                    `Generative diffuse(...) tile '${decl.name}' requires an 'ensure { ${outParam.name} == <SpecExpr>; }' contract!`
                );
            }

            const budget = decl.budget || { max_cells: 4, octaves: 8, cfg_k: 3, forbid: [] };
            const forbidSet = new Set(budget.forbid || []);
            const maxCells = Math.max(1, Math.min(6, budget.max_cells || 4));

            const oracleEvalFn = (inVals) => {
                const env = {};
                for (let p = 0; p < numInputs; p++) {
                    env[decl.inputs[p].name] = BigInt(inVals[p]);
                }
                return evaluateGhilExprBigInt(oracleExpr, env, bitWidth, outParam.type.signed);
            };

            // 1. Synthesize a legal, budget-compliant (`forbid`-respecting!) compact DAG target genome
            const compactOracleGenome = synthesizeCompactOracleGenomeFromSpec(oracleEvalFn, {
                numInputs,
                bitWidth,
                maxCells,
                forbidOpTypes: forbidSet
            });
            if (!compactOracleGenome) {
                throw new Error(
                    `No ${maxCells}-cell DAG exists for tile '${decl.name}' under forbid=[${[...forbidSet].join(', ')}]; increase budget.max_cells!`
                );
            }

            // 2. Run Dawn WebGPU Golden-Gaussian Circuit Diffusion + SMT Qualified-Stake Validator!
            const diffEngine = new GoldenCircuitDiffusionEngine(device, {
                numInputs,
                bitWidth,
                numCells: maxCells,
                numOctaves: budget.octaves || 8,
                seed: diffusionSeed
            });
            diffEngine.registerTargetCircuitSpecs([{
                specId: 1,
                name: decl.name,
                description: `GHIL diffuse tile ${decl.name}`,
                cells: compactOracleGenome.cells
            }]);

            const trainStats = await diffEngine.trainDenoiser({
                epochs: diffusionTrainEpochs,
                trajectoriesPerSpec: 16,
                valTrajectoriesPerSpec: 4,
                uncondDropPct: 15
            });
            const synthResult = await diffEngine.generateAndValidateQualifiedCircuit(1, {
                cfgFibIndexK: budget.cfg_k || 3,
                enableSmtPinpointRefinement: true,
                maxSmtCegarRepairs: 6,
                seed: diffusionSeed ^ 0x517E
            });
            diffEngine.destroy();

            if (!synthResult.finalQualifiedStake) {
                throw new Error(`Diffusion synthesis for tile '${decl.name}' failed SMT Qualified-Stake validation!`);
            }

            // Verify forbidden cell constraint on the diffused genome
            for (const c of synthResult.diffusedGenome.cells) {
                const opType = DIFFUSION_YOSYS_CELL_PALETTE[c.op].type;
                if (forbidSet.has(opType)) {
                    throw new Error(`Diffused genome for '${decl.name}' violated forbid=[${opType}]`);
                }
            }

            // Compile diffused genome to exact port-named Yosys JSON module
            const singleYosysDoc = compileCircuitGenomeToYosysJson(synthResult.diffusedGenome, {
                moduleName: decl.name,
                inputNames: decl.inputs.map((p) => p.name),
                outputName: outParam.name
            });
            const modObj = singleYosysDoc.modules[decl.name];
            if (!isTop) delete modObj.attributes.top;
            compiledModules[decl.name] = modObj;
            tileSequentialMap.set(decl.name, false);

            diffusionReports[decl.name] = {
                activeCellsUsed: compactOracleGenome.activeCellsUsed,
                maxCellsBudget: maxCells,
                forbiddenCells: [...forbidSet],
                complexityProfile: synthResult.complexityProfile,
                denoiserFinalValTop1Acc: trainStats.finalValTop1Acc,
                trainWallMs: trainStats.totalTrainWallMs,
                synthesisWallMs: synthResult.totalSynthesisWallMs,
                pureNeuralStakeQualified: synthResult.pureNeuralStakeQualified,
                finalQualifiedStake: synthResult.finalQualifiedStake,
                smtCegarRepairsUsed: synthResult.smtCegarRepairsUsed,
                diffusedCells: synthResult.diffusedGenome.cells.map((c) => ({
                    ...c,
                    yosysType: DIFFUSION_YOSYS_CELL_PALETTE[c.op].type
                })),
                certificate: synthResult.certificate
            };
            tileVerifications[decl.name] = {
                verdict: synthResult.finalVerdict,
                status: synthResult.finalStatus,
                qualifiedStake: synthResult.finalQualifiedStake,
                certificate: synthResult.certificate
            };
            continue;
        }

        // Case B: Imperative / Stateful `tile` OR Hierarchical Multi-Tile `pipeline`
        const hasOwnState = decl.statements.some((st) => st.kind === 'StateDecl');
        const usesSequentialChild = decl.statements.some((st) => (
            st.kind === 'LetStmt' &&
            st.expr.kind === 'CallExpr' &&
            tileSequentialMap.get(st.expr.callee) === true
        ));
        const isSequential = hasOwnState || usesSequentialChild;
        tileSequentialMap.set(decl.name, isSequential);

        const builder = new YosysModuleNetlistBuilder(decl.name, { isTop });
        const symTable = new Map();

        let clkPort = null;
        let rstPort = null;
        if (isSequential) {
            clkPort = builder.addPort('clk', 'input', 1, false);
            rstPort = builder.addPort('rst', 'input', 1, false);
        }

        for (const p of decl.inputs) {
            const sig = builder.addPort(p.name, 'input', p.type.width, p.type.signed);
            symTable.set(p.name, sig);
        }

        const outPorts = new Map();
        for (const p of decl.outputs) {
            const sig = builder.addPort(p.name, 'output', p.type.width, p.type.signed);
            outPorts.set(p.name, { ...sig, type: p.type });
        }

        // Pre-allocate `state` registers Q wires so expressions can read current-cycle state before `next`!
        const stateDefs = new Map();
        for (const st of decl.statements) {
            if (st.kind === 'StateDecl') {
                const initVal = evaluateGhilExprBigInt(st.initExpr, {}, st.type.width, st.type.signed);
                const qBits = builder.allocBits(st.type.width);
                const sig = { bits: qBits, width: st.type.width, signed: st.type.signed, initVal, nextBits: null };
                stateDefs.set(st.name, sig);
                symTable.set(st.name, sig);
            }
        }

        const connectSignalToPortBits = (srcBits, dstBits, signed = false) => {
            const aligned = builder.resizeBits(srcBits, dstBits.length, signed);
            const id = `$ghil$${builder.cellCounter++}_out_bind`;
            builder.cells[id] = {
                hide_name: 1,
                type: '$pos',
                parameters: {
                    A_SIGNED: encodeYosysParamBinary(signed ? 1 : 0, 32),
                    A_WIDTH: encodeYosysParamBinary(aligned.length, 32),
                    Y_WIDTH: encodeYosysParamBinary(dstBits.length, 32)
                },
                attributes: {},
                port_directions: { A: 'input', Y: 'output' },
                connections: { A: aligned, Y: dstBits }
            };
        };

        let subInstIdx = 0;
        for (const st of decl.statements) {
            if (st.kind === 'StateDecl') continue;

            if (st.kind === 'LetStmt') {
                // Sub-tile instantiation in a `pipeline` (or hierarchical `tile`)!
                if (st.expr.kind === 'CallExpr' && declMap.has(st.expr.callee)) {
                    const subDecl = declMap.get(st.expr.callee);
                    if (st.expr.args.length !== subDecl.inputs.length) {
                        throw new Error(`Sub-tile '${subDecl.name}' expects ${subDecl.inputs.length} inputs, got ${st.expr.args.length}`);
                    }
                    if (st.targets.length !== subDecl.outputs.length) {
                        throw new Error(`Sub-tile '${subDecl.name}' returns ${subDecl.outputs.length} outputs, bound to ${st.targets.length}`);
                    }
                    const portConns = {};
                    for (let i = 0; i < subDecl.inputs.length; i++) {
                        const sp = subDecl.inputs[i];
                        const argSig = lowerGhilExprToYosys(builder, st.expr.args[i], symTable, sp.type.width, sp.type.signed);
                        portConns[sp.name] = builder.resizeBits(argSig.bits, sp.type.width, sp.type.signed);
                    }
                    if (tileSequentialMap.get(subDecl.name)) {
                        portConns.clk = clkPort.bits;
                        portConns.rst = rstPort.bits;
                    }
                    for (let o = 0; o < subDecl.outputs.length; o++) {
                        const outP = subDecl.outputs[o];
                        const bindTarget = st.targets[o];
                        // If target name directly matches one of this pipeline's output ports, wire directly or bind!
                        const wBits = builder.allocBits(outP.type.width);
                        portConns[outP.name] = wBits;
                        const sig = { bits: wBits, width: outP.type.width, signed: outP.type.signed };
                        symTable.set(bindTarget.name, sig);
                        builder.bindNetName(bindTarget.name, wBits, outP.type.signed);
                        if (outPorts.has(bindTarget.name)) {
                            connectSignalToPortBits(wBits, outPorts.get(bindTarget.name).bits, outP.type.signed);
                        }
                    }
                    builder.emitSubmoduleInstance(`u_${subInstIdx++}_${subDecl.name}`, subDecl.name, subDecl, portConns);
                    continue;
                }

                // Pure combinational `let` binding
                const target = st.targets[0];
                const width = target.type?.width || decl.outputs[0]?.type.width || decl.inputs[0]?.type.width || 8;
                const signed = target.type?.signed || false;
                const sig = lowerGhilExprToYosys(builder, st.expr, symTable, width, signed);
                symTable.set(target.name, sig);
                builder.bindNetName(target.name, sig.bits, signed);
                if (outPorts.has(target.name)) {
                    connectSignalToPortBits(sig.bits, outPorts.get(target.name).bits, outPorts.get(target.name).type.signed);
                }
                continue;
            }

            if (st.kind === 'NextStmt') {
                const reg = stateDefs.get(st.name);
                if (!reg) throw new ReferenceError(`'next ${st.name}' references undeclared state register`);
                const dSig = lowerGhilExprToYosys(builder, st.expr, symTable, reg.width, reg.signed);
                reg.nextBits = dSig.bits;
                continue;
            }

            if (st.kind === 'AssignOutStmt') {
                const outP = outPorts.get(st.name);
                if (!outP) throw new ReferenceError(`Assignment to unknown output port '${st.name}' in '${decl.name}'`);
                const valSig = lowerGhilExprToYosys(builder, st.expr, symTable, outP.type.width, outP.type.signed);
                connectSignalToPortBits(valSig.bits, outP.bits, outP.type.signed);
                symTable.set(st.name, { bits: outP.bits, width: outP.type.width, signed: outP.type.signed });
                continue;
            }

            if (st.kind === 'ReturnStmt') {
                if (decl.outputs.length !== 1) {
                    throw new Error(`'return' shorthand requires exactly 1 output port in '${decl.name}'`);
                }
                const outName = decl.outputs[0].name;
                const outP = outPorts.get(outName);
                const valSig = lowerGhilExprToYosys(builder, st.expr, symTable, outP.type.width, outP.type.signed);
                connectSignalToPortBits(valSig.bits, outP.bits, outP.type.signed);
                symTable.set(outName, { bits: outP.bits, width: outP.type.width, signed: outP.type.signed });
            }
        }

        // Emit `$adff` cells for all `state` registers
        for (const [regName, reg] of stateDefs.entries()) {
            const dBits = reg.nextBits || reg.bits;
            builder.emitAdff(regName, clkPort.bits, rstPort.bits, dBits, reg.bits, reg.initVal, reg.signed);
        }

        // Bind output symbols in `symTable` so `ensure { ... }` contracts can reference output port names!
        for (const [oName, oDef] of outPorts.entries()) {
            if (!symTable.has(oName)) {
                symTable.set(oName, { bits: oDef.bits, width: oDef.type.width, signed: oDef.type.signed });
            }
        }

        for (let rIdx = 0; rIdx < decl.requires.length; rIdx++) {
            const rSig = lowerGhilExprToYosys(builder, decl.requires[rIdx], symTable, 1, false);
            builder.emitFormalCheck('$assume', rSig, `req_${rIdx}`);
        }
        for (let eIdx = 0; eIdx < decl.ensures.length; eIdx++) {
            const eSig = lowerGhilExprToYosys(builder, decl.ensures[eIdx], symTable, 1, false);
            builder.emitFormalCheck('$assert', eSig, `ens_${eIdx}`);
        }

        compiledModules[decl.name] = builder.toModuleObject();

        // Formally verify this tile/pipeline if it has `ensure` obligations!
        if (decl.ensures.length > 0) {
            const subDocModules = {};
            for (const [mK, mV] of Object.entries(compiledModules)) {
                subDocModules[mK] = {
                    ...mV,
                    attributes: mK === decl.name ? { top: encodeYosysParamBinary(1, 32) } : {}
                };
            }
            const subYosysDoc = {
                creator: 'Numerak GHIL v1.0 Compiler (pre-techmap Yosys IR)',
                modules: subDocModules
            };
            const smtCheck = await verifyVerilogOrYosysDesign(subYosysDoc, {
                device,
                topModule: decl.name,
                maxK: bmcMaxK
            });
            tileVerifications[decl.name] = {
                verdict: smtCheck.verdict,
                status: smtCheck.status,
                qualifiedStake: smtCheck.verdict === KLEENE3.CONFIRMED && smtCheck.status === 'UNSAT',
                mode: smtCheck.mode,
                wallMs: smtCheck.totalWallMs ?? smtCheck.wallMs ?? 0,
                vcdWaveform: smtCheck.vcdWaveform || null,
                counterexampleTrace: smtCheck.counterexampleTrace || null,
                certificate: smtCheck.certificate || null
            };
        }
    }

    const yosysJson = {
        creator: 'Numerak GHIL v1.0 Silicon Compiler (Golden Diffusion + Tiled SMT Qualified Stake)',
        modules: compiledModules
    };
    const schemaValidation = validateYosysJsonSchema(yosysJson);
    if (!schemaValidation.valid) {
        throw new Error(`Compiled GHIL Yosys JSON failed schema validation: ${schemaValidation.errors.join('; ')}`);
    }

    // Emit both Formal SystemVerilog (with `assume(...)` / `assert(...)`) and Pure Synthesizable Silicon Verilog-2005
    const formalVerilogSource = emitSynthesizableVerilogFromYosysJson(yosysJson, {
        includeFormalDirectives: true,
        inlineFormalGuards: false
    });
    const synthesizableVerilogSource = emitSynthesizableVerilogFromYosysJson(yosysJson, {
        includeFormalDirectives: false
    });

    // Optional Round-Trip Silicon Closure Check:
    // Re-parse the emitted `synthesizableVerilogSource` through `emulateVerilogToYosysJson` and verify
    // multi-cycle bit-exact simulation equivalence against `yosysJson`!
    let roundTripReport = null;
    if (verifyRoundTripVerilog) {
        const reIngestedYosys = emulateVerilogToYosysJson(synthesizableVerilogSource, {
            topModule: chosenTop
        });
        const topDecl = declMap.get(chosenTop);
        const isTopSeq = tileSequentialMap.get(chosenTop);
        const stimulus = [];

        if (isTopSeq) {
            stimulus.push({
                rst: 1n,
                ...Object.fromEntries(topDecl.inputs.map((p) => [p.name, 0n]))
            });
        }

        let rngState = 0x9E3779B9;
        const nextRand = () => {
            rngState ^= rngState << 13;
            rngState ^= rngState >>> 17;
            rngState ^= rngState << 5;
            return rngState >>> 0;
        };

        for (let cyc = 0; cyc < 16; cyc++) {
            const vec = isTopSeq ? { rst: 0n } : {};
            for (const p of topDecl.inputs) {
                const m = Number(maskWidth(Math.min(16, p.type.width)));
                vec[p.name] = BigInt(nextRand() & m);
            }
            stimulus.push(vec);
        }

        const simOrig = simulateYosysModuleCycles(yosysJson, stimulus, {
            topModule: chosenTop,
            autoClock: isTopSeq
        });
        const simRoundTrip = simulateYosysModuleCycles(reIngestedYosys, stimulus, {
            topModule: chosenTop,
            autoClock: isTopSeq
        });

        let mismatches = 0;
        for (let c = 0; c < stimulus.length; c++) {
            for (const outP of topDecl.outputs) {
                const a = simOrig.cycles[c].ports[outP.name];
                const b = simRoundTrip.cycles[c].ports[outP.name];
                if (a !== b) mismatches++;
            }
        }

        roundTripReport = {
            reIngestedSchemaValid: validateYosysJsonSchema(reIngestedYosys).valid,
            cyclesSimulated: stimulus.length,
            outputMismatches: mismatches,
            bitExactParity: mismatches === 0
        };
    }

    const allVerifiedQualified = Object.values(tileVerifications).every((v) => v.qualifiedStake);

    return {
        format: GHIL_LANGUAGE_FORMAT,
        topModule: chosenTop,
        ast,
        yosysJson,
        synthesizableVerilogSource,
        formalVerilogSource,
        diffusionReports,
        tileVerifications,
        allVerifiedQualified,
        roundTripReport,
        totalCompileWallMs: +(performance.now() - t0).toFixed(2)
    };
}
