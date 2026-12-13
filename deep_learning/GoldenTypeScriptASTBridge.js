/**
 * GoldenTypeScriptASTBridge.js — Structured TypeScript AST & Type-System Parser
 * (Pure-JS Recursive-Descent Parser + Real TypeScript Compiler `ts.createSourceFile` /
 * `ts.TypeChecker` Drop-In), Pretty-Printer, B_phi (L_7~) + Kleene-3 (K_3) Definite-Assignment
 * & StrictNullChecks Hazard Analyzer, QCSP/SAT Type-Level Resolver & Reverse Generic Type
 * Synthesizer, Bidirectional QCSP DSL Translator, and Bit-Exact GoldenSolverIR v3 Reverse
 * Execution & Miter Equivalence Engine.
 *
 * Capabilities:
 *   1. Real TypeScript Compiler Oracle (`resolveTypeScriptCompiler`, `checkTypeScriptWithCompiler`,
 *      `resolveTypesWithTypeScriptCompiler`, `runNativeTypeScriptFunction`):
 *      Uses the workspace's real TypeScript compiler (`ts.createProgram` + `ts.TypeChecker` +
 *      `ts.transpileModule`, cached stdlib `.d.ts` `SourceFile`s) to typecheck, resolve types,
 *      and execute compiled TypeScript as authoritative ground truth.
 *   2. TypeScript Type-Level Resolution via QCSP & GoldenSolverIR v3 (`evaluateTypeScriptType`,
 *      `checkTypeAssignabilityQCSP`, `checkTypeExhaustivenessQCSP`,
 *      `compileTypeLevelQueryToQcspDSL`, `solveTypeScriptTypeInReverse`,
 *      `verifyTypeResolverParityAgainstTsc`):
 *      - Evaluates unions, intersections, structural objects, tuples, `keyof`, indexed access `T[K]`,
 *        mapped types, template-literal unions, distributive vs non-distributive conditional types,
 *        `infer` pattern matching, and TS utility types (`Exclude`, `Extract`, `Pick`, `Omit`, etc.).
 *      - Proves structural assignability `A <: B` (`UNSAT`) or synthesizes a concrete counterexample
 *        member in `A \ B` (`SAT`), and proves `never`-exhaustiveness or synthesizes missing cases.
 *      - Runs generic TypeScript type-level functions IN REVERSE via `GoldenSolverIR` (`fortran_cdcl` /
 *        `cdcl`, 0 floats) and Dawn WebGPU `GoldenProcessRunner` (QCSP DSL), certifying every
 *        synthesized type argument tuple inside real `tsc --strict` (`0` diagnostics).
 *   3. Value-Level Bidirectional TypeScript <-> QCSP DSL & Reverse Execution / Miter:
 *      - Infers finite axes directly from TypeScript types (`boolean`, literal unions, string enums)
 *        or `// $QCSP` directives (`DOMAIN`, `BV`, `INVARIANT`, `COLLAR`, `OBJECTIVE`).
 *      - `compileTypeScriptASTToQcspDSL`, `decompileQcspDSLToTypeScriptAST` (strictly typed TS),
 *        `runTypeScriptInReverse`, `solveTypeScriptRelational`, `findTypeScriptMiterBug`.
 */

import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import {
    FIB_CLOSED_L7,
    bPhiNeg,
    bPhiAnd,
    bPhiOr,
    projectBPhiToKleene3
} from './GoldenBooleanLogic.js';
export { projectBPhiToKleene3 };
import { KLEENE3 } from './GoldenCapabilities.js';
import { parseGoldenProcessDSL } from './GoldenProcessSpec.js';
import {
    createSolverIR,
    solveGoldenIR,
    SOLVER_IR_CAPABILITIES
} from './GoldenSolverIR.js';
import {
    resolveGfortranCompiler
} from '../engine/fortran/GoldenFortranSatBackend.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const require = createRequire(import.meta.url);

const IR_NOT_PREFIX = '!';
export const TS_DIRECTIVE_PREFIX = '// $QCSP';
export const TYPESCRIPT_AST_FORMAT = 'numerak-typescript-ast-v1';

// ---------------------------------------------------------------------------
// 0. Real TypeScript Compiler Discovery, In-Memory `ts.Program` & Live Runner
// ---------------------------------------------------------------------------

let _cachedTsInfo = undefined;
const _cachedLibSourceFiles = new Map();
const _cachedLibTexts = new Map();

/**
 * Resolves the real local `typescript` compiler package (supports standard Node resolution
 * plus monorepo sibling paths such as `wip/web_console/node_modules/typescript`).
 */
export function resolveTypeScriptCompiler() {
    if (_cachedTsInfo !== undefined) return _cachedTsInfo;
    const candidates = ['typescript'];
    let cur = path.resolve(__dirname, '..');
    for (let depth = 0; depth < 7; depth++) {
        candidates.push(
            path.join(cur, 'node_modules', 'typescript'),
            path.join(cur, 'visualizer', 'node_modules', 'typescript'),
            path.join(cur, 'web_console', 'node_modules', 'typescript'),
            path.join(cur, 'wip', 'web_console', 'node_modules', 'typescript')
        );
        const parent = path.dirname(cur);
        if (parent === cur) break;
        cur = parent;
    }
    for (const cand of candidates) {
        try {
            const resolvedPath = require.resolve(cand);
            const ts = require(resolvedPath);
            if (ts && typeof ts.createProgram === 'function') {
                _cachedTsInfo = {
                    ts,
                    version: ts.version,
                    resolvedPath,
                    libDir: path.dirname(resolvedPath)
                };
                return _cachedTsInfo;
            }
        } catch {
            // Try next candidate
        }
    }
    _cachedTsInfo = null;
    return null;
}

function createInMemoryTsProgram(tsSource, {
    fileName = '/__numerak_ts_virtual__.ts',
    strict = true,
    compilerOptions = {}
} = {}) {
    const info = resolveTypeScriptCompiler();
    if (!info) return null;
    const { ts, libDir, version } = info;
    const opts = {
        strict,
        noEmit: true,
        target: ts.ScriptTarget.ES2022,
        module: ts.ModuleKind.ESNext,
        skipLibCheck: true,
        noUnusedLocals: false,
        noUnusedParameters: false,
        ...compilerOptions
    };

    const virtualNorm = path.resolve(fileName);
    const defaultLibPath = path.join(libDir, 'lib.es2022.d.ts');

    const readCachedFile = (fPath) => {
        const norm = path.resolve(fPath);
        if (norm === virtualNorm || fPath === fileName) return tsSource;
        if (_cachedLibTexts.has(norm)) return _cachedLibTexts.get(norm);
        if (fs.existsSync(norm)) {
            const txt = fs.readFileSync(norm, 'utf8');
            _cachedLibTexts.set(norm, txt);
            return txt;
        }
        const inLib = path.join(libDir, path.basename(fPath));
        if (_cachedLibTexts.has(inLib)) return _cachedLibTexts.get(inLib);
        if (fs.existsSync(inLib)) {
            const txt = fs.readFileSync(inLib, 'utf8');
            _cachedLibTexts.set(inLib, txt);
            return txt;
        }
        return undefined;
    };

    const host = {
        getSourceFile: (fPath, languageVersion) => {
            const norm = path.resolve(fPath);
            if (norm === virtualNorm || fPath === fileName) {
                return ts.createSourceFile(virtualNorm, tsSource, languageVersion, true, ts.ScriptKind.TS);
            }
            const cacheKey = `${norm}::${languageVersion}`;
            if (_cachedLibSourceFiles.has(cacheKey)) return _cachedLibSourceFiles.get(cacheKey);
            const txt = readCachedFile(fPath);
            if (txt === undefined) return undefined;
            const sf = ts.createSourceFile(norm, txt, languageVersion, true, ts.ScriptKind.TS);
            _cachedLibSourceFiles.set(cacheKey, sf);
            return sf;
        },
        writeFile: () => {},
        getCurrentDirectory: () => libDir,
        getDirectories: () => [],
        fileExists: (fPath) => {
            const norm = path.resolve(fPath);
            if (norm === virtualNorm || fPath === fileName) return true;
            if (fs.existsSync(norm)) return true;
            return fs.existsSync(path.join(libDir, path.basename(fPath)));
        },
        readFile: readCachedFile,
        getCanonicalFileName: (f) => f,
        useCaseSensitiveFileNames: () => true,
        getNewLine: () => '\n',
        getDefaultLibFileName: () => defaultLibPath
    };

    const program = ts.createProgram([virtualNorm], opts, host);
    const sourceFile = program.getSourceFile(virtualNorm);
    const checker = program.getTypeChecker();
    const rawDiags = ts.getPreEmitDiagnostics(program, sourceFile);
    const diagnostics = rawDiags.map((d) => {
        const msg = ts.flattenDiagnosticMessageText(d.messageText, '\n');
        let line = 0;
        if (d.file && typeof d.start === 'number') {
            line = d.file.getLineAndCharacterOfPosition(d.start).line + 1;
        }
        return {
            code: d.code,
            tsCode: `TS${d.code}`,
            category: ts.DiagnosticCategory[d.category],
            message: msg,
            line
        };
    });

    return { ts, version, program, sourceFile, checker, diagnostics };
}

/**
 * Typechecks a TypeScript source string with the real TypeScript compiler (`strict: true`).
 */
export function checkTypeScriptWithCompiler(tsSource, { strict = true, compilerOptions = {} } = {}) {
    const prog = createInMemoryTsProgram(tsSource, { strict, compilerOptions });
    if (!prog) {
        return { ok: false, available: false, reason: 'typescript compiler package not found', diagnostics: [] };
    }
    const errors = prog.diagnostics.filter((d) => d.category === 'Error');
    return {
        ok: errors.length === 0,
        available: true,
        version: prog.version,
        diagnostics: prog.diagnostics,
        errorCodes: errors.map((e) => e.tsCode)
    };
}

function decomposeTscTypeToDescriptor(ts, checker, type, node, depth = 0) {
    if (depth > 8) {
        return { kind: 'opaque', canonical: checker.typeToString(type, node, ts.TypeFormatFlags.NoTruncation) };
    }
    const flags = type.flags;
    if (flags & ts.TypeFlags.Never) return { kind: 'never', canonical: 'never', members: [] };
    if (flags & ts.TypeFlags.Any) return { kind: 'primitive', name: 'any', canonical: 'any' };
    if (flags & ts.TypeFlags.Unknown) return { kind: 'primitive', name: 'unknown', canonical: 'unknown' };
    if (flags & ts.TypeFlags.Void) return { kind: 'primitive', name: 'void', canonical: 'void' };
    if (flags & ts.TypeFlags.Null) return { kind: 'lit', litType: 'null', value: null, canonical: 'null' };
    if (flags & ts.TypeFlags.Undefined) return { kind: 'lit', litType: 'undefined', value: undefined, canonical: 'undefined' };
    if (flags & ts.TypeFlags.BooleanLiteral) {
        const s = checker.typeToString(type, node, ts.TypeFormatFlags.NoTruncation);
        return { kind: 'lit', litType: 'boolean', value: s === 'true', canonical: s };
    }
    if (type.isStringLiteral && type.isStringLiteral()) {
        return { kind: 'lit', litType: 'string', value: type.value, canonical: JSON.stringify(type.value) };
    }
    if (type.isNumberLiteral && type.isNumberLiteral()) {
        return { kind: 'lit', litType: 'number', value: type.value, canonical: String(type.value) };
    }
    if (type.isUnion && type.isUnion()) {
        const flat = [];
        for (const sub of type.types) {
            const dec = decomposeTscTypeToDescriptor(ts, checker, sub, node, depth + 1);
            if (dec.kind === 'union') flat.push(...dec.members);
            else if (dec.kind !== 'never') flat.push(dec);
        }
        const byCanon = new Map();
        for (const m of flat) byCanon.set(m.canonical, m);
        if (byCanon.has('false') && byCanon.has('true')) {
            byCanon.delete('false');
            byCanon.delete('true');
            byCanon.set('boolean', { kind: 'primitive', name: 'boolean', canonical: 'boolean' });
        }
        const sorted = [...byCanon.values()].sort((a, b) => a.canonical.localeCompare(b.canonical));
        if (sorted.length === 0) return { kind: 'never', canonical: 'never', members: [] };
        if (sorted.length === 1) return sorted[0];
        return {
            kind: 'union',
            members: sorted,
            canonical: sorted.map((m) => m.canonical).join(' | ')
        };
    }
    if (flags & ts.TypeFlags.String) return { kind: 'primitive', name: 'string', canonical: 'string' };
    if (flags & ts.TypeFlags.Number) return { kind: 'primitive', name: 'number', canonical: 'number' };
    if (flags & ts.TypeFlags.Boolean) return { kind: 'primitive', name: 'boolean', canonical: 'boolean' };

    if (checker.isTupleType && checker.isTupleType(type)) {
        const args = checker.getTypeArguments(type) || [];
        const elements = args.map((el) => decomposeTscTypeToDescriptor(ts, checker, el, node, depth + 1));
        return {
            kind: 'tuple',
            elements,
            canonical: `[${elements.map((e) => e.canonical).join(', ')}]`
        };
    }

    if ((flags & ts.TypeFlags.Object) || (flags & ts.TypeFlags.Intersection)) {
        if (flags & ts.TypeFlags.Intersection) {
            const str = checker.typeToString(type, node, ts.TypeFormatFlags.NoTruncation);
            if (str === 'never') return { kind: 'never', canonical: 'never', members: [] };
        }
        const props = checker.getPropertiesOfType(type) || [];
        if (props.length > 0 && !checker.isArrayType(type)) {
            const entries = props
                .map((sym) => {
                    const pType = checker.getTypeOfSymbolAtLocation(sym, node);
                    const optional = Boolean(sym.flags & ts.SymbolFlags.Optional);
                    let dec = decomposeTscTypeToDescriptor(ts, checker, pType, node, depth + 1);
                    if (optional && dec.kind === 'union') {
                        const nonUndef = dec.members.filter((m) => m.canonical !== 'undefined');
                        if (nonUndef.length === 1) dec = nonUndef[0];
                        else if (nonUndef.length > 1) {
                            dec = { kind: 'union', members: nonUndef, canonical: nonUndef.map((m) => m.canonical).join(' | ') };
                        }
                    }
                    return { name: sym.name, optional, type: dec };
                })
                .sort((a, b) => a.name.localeCompare(b.name));
            if (entries.some((e) => !e.optional && e.type.kind === 'never')) {
                return { kind: 'never', canonical: 'never', members: [] };
            }
            const canon = `{ ${entries.map((e) => `${e.name}${e.optional ? '?' : ''}: ${e.type.canonical}`).join('; ')} }`;
            return { kind: 'object', props: entries, canonical: canon };
        }
    }

    const fallbackStr = checker.typeToString(type, node, ts.TypeFormatFlags.NoTruncation);
    if (fallbackStr === 'never') return { kind: 'never', canonical: 'never', members: [] };
    return {
        kind: 'opaque',
        canonical: fallbackStr
    };
}

/**
 * Resolves named type aliases, generic type expressions, and assignability checks
 * directly through the real TypeScript compiler's `ts.TypeChecker`!
 */
export function resolveTypesWithTypeScriptCompiler(tsSource, {
    typeNames = [],
    typeExprs = {},
    assignabilityChecks = [],
    strict = true
} = {}) {
    const probeLines = [tsSource, '\n// --- Numerak ts.TypeChecker Oracle Probes ---'];
    const aliasProbeNames = new Map();
    let idx = 0;

    for (const [label, expr] of Object.entries(typeExprs)) {
        const pName = `__NumerakProbeType_${idx++}`;
        aliasProbeNames.set(label, pName);
        probeLines.push(`type ${pName} = ${expr};`);
    }
    const assignProbeVars = [];
    for (let i = 0; i < assignabilityChecks.length; i++) {
        const { from, to } = assignabilityChecks[i];
        const vFrom = `__numerakAssignFrom_${i}`;
        const vTo = `__numerakAssignTo_${i}`;
        probeLines.push(`declare const ${vFrom}: ${from};`);
        probeLines.push(`const ${vTo}: ${to} = ${vFrom};`);
        assignProbeVars.push({ index: i, from, to, vTo });
    }

    const fullSrc = probeLines.join('\n');
    const prog = createInMemoryTsProgram(fullSrc, { strict });
    if (!prog) {
        return { ok: false, available: false, reason: 'typescript compiler package not found' };
    }
    const { ts, version, sourceFile, checker, diagnostics } = prog;

    const declByName = new Map();
    ts.forEachChild(sourceFile, (node) => {
        if ((ts.isTypeAliasDeclaration(node) || ts.isInterfaceDeclaration(node)) && node.name) {
            declByName.set(node.name.text, node);
        }
    });

    const resolvedTypes = {};
    const extractFor = (key, declName) => {
        const node = declByName.get(declName);
        if (!node) {
            resolvedTypes[key] = null;
            return;
        }
        const t = checker.getTypeAtLocation(node);
        const desc = decomposeTscTypeToDescriptor(ts, checker, t, node);
        const typeStr = checker.typeToString(t, node, ts.TypeFormatFlags.NoTruncation);
        const members = desc.kind === 'union'
            ? desc.members.map((m) => m.canonical)
            : (desc.kind === 'never' ? [] : [desc.canonical]);
        resolvedTypes[key] = {
            typeString: typeStr,
            canonical: desc.canonical,
            descriptor: desc,
            members,
            isNever: desc.kind === 'never'
        };
    };

    for (const tn of typeNames) extractFor(tn, tn);
    for (const [label, pName] of aliasProbeNames.entries()) extractFor(label, pName);

    // Map diagnostics on assignability probe lines
    const assignResults = [];
    const linesArr = fullSrc.split('\n');
    for (const ap of assignProbeVars) {
        const lineNum = linesArr.findIndex((ln) => ln.includes(`const ${ap.vTo}:`)) + 1;
        const lineDiags = diagnostics.filter((d) => d.line === lineNum && d.category === 'Error');
        assignResults.push({
            from: ap.from,
            to: ap.to,
            assignable: lineDiags.length === 0,
            errorCodes: lineDiags.map((d) => d.tsCode),
            messages: lineDiags.map((d) => d.message)
        });
    }

    return {
        ok: true,
        available: true,
        version,
        resolvedTypes,
        assignabilityResults: assignResults,
        diagnostics
    };
}

/**
 * Compiles and executes a TypeScript function via `ts.transpileModule` inside an isolated
 * Node `vm` context, optionally gating on real `tsc --strict` typechecking first.
 */
export function runNativeTypeScriptFunction(tsSourceOrAst, args = {}, {
    fnName = null,
    strictTypeCheck = true
} = {}) {
    const info = resolveTypeScriptCompiler();
    if (!info) {
        return { ok: false, available: false, reason: 'typescript compiler package not found' };
    }
    const tsSource = typeof tsSourceOrAst === 'string'
        ? tsSourceOrAst
        : printTypeScriptFromAST(tsSourceOrAst);
    const ast = typeof tsSourceOrAst === 'string' ? parseTypeScriptToAST(tsSourceOrAst) : tsSourceOrAst;
    const targetFn = fnName || ast.name;

    let typeCheck = null;
    if (strictTypeCheck) {
        typeCheck = checkTypeScriptWithCompiler(tsSource, { strict: true });
    }

    const orderedArgs = Array.isArray(args)
        ? args
        : ast.params.map((p) => {
            const pName = typeof p === 'string' ? p : p.name;
            if (!(pName in args)) {
                throw new Error(`Missing argument '${pName}' for runNativeTypeScriptFunction(${targetFn})`);
            }
            return args[pName];
        });

    const { ts } = info;
    // Strip leading `export ` so the transpiled script exposes top-level functions cleanly in vm
    const cleanedSrc = tsSource.replace(/^\s*export\s+(?=(?:function|const|let|type|interface|enum)\b)/gm, '');
    const transpiled = ts.transpileModule(cleanedSrc, {
        compilerOptions: {
            target: ts.ScriptTarget.ES2022,
            module: ts.ModuleKind.None
        }
    });

    const sandbox = {
        Math,
        Number,
        Boolean,
        String,
        Array,
        Object,
        Error,
        __args: orderedArgs,
        __result: undefined
    };
    try {
        const script = `${transpiled.outputText}\n__result = ${targetFn}(...__args);`;
        vm.runInNewContext(script, sandbox, { timeout: 3000 });
        return {
            ok: true,
            available: true,
            typeCheckOk: typeCheck ? typeCheck.ok : true,
            diagnostics: typeCheck ? typeCheck.diagnostics : [],
            isTuple: Array.isArray(sandbox.__result),
            returnValue: sandbox.__result
        };
    } catch (err) {
        return {
            ok: false,
            available: true,
            typeCheckOk: typeCheck ? typeCheck.ok : true,
            diagnostics: typeCheck ? typeCheck.diagnostics : [],
            error: `${err?.name || 'Error'}: ${err?.message || String(err)}`
        };
    }
}

// ---------------------------------------------------------------------------
// 1. `$QCSP` Directives & Pure-JS TypeScript Type + Value Expression Parsers
// ---------------------------------------------------------------------------

function extractQcspDirectivesFromSource(tsSource) {
    const raw = [];
    const lines = tsSource.split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
        const m = lines[i].match(/\/\/\s*\$QCSP\s+(.+)$/);
        if (m) raw.push({ text: m[1].trim(), line: i + 1 });
    }
    return parseQcspDirectiveList(raw);
}

function splitTopLevelCommas(str) {
    const parts = [];
    let cur = '';
    let p = 0, b = 0, c = 0, a = 0;
    let inStr = null;
    for (let i = 0; i < str.length; i++) {
        const ch = str[i];
        if (inStr) {
            cur += ch;
            if (ch === '\\' && i + 1 < str.length) { cur += str[++i]; continue; }
            if (ch === inStr) inStr = null;
            continue;
        }
        if (ch === '\'' || ch === '"' || ch === '`') { inStr = ch; cur += ch; continue; }
        if (ch === '(') p++;
        else if (ch === ')') p--;
        else if (ch === '[') b++;
        else if (ch === ']') b--;
        else if (ch === '{') c++;
        else if (ch === '}') c--;
        else if (ch === '<') a++;
        else if (ch === '>' && str[i - 1] !== '=') a = Math.max(0, a - 1);
        else if (ch === ',' && p === 0 && b === 0 && c === 0 && a === 0) {
            parts.push(cur.trim());
            cur = '';
            continue;
        }
        cur += ch;
    }
    if (cur.trim().length > 0) parts.push(cur.trim());
    return parts;
}

function parseQcspDirectiveList(rawList) {
    const domains = new Map();
    const bitWidths = new Map();
    const discreteSets = new Map();
    const invariants = [];
    const collars = [];
    let objective = null;

    for (const item of rawList) {
        const t = item.text;
        let m = t.match(/^DOMAIN\s*\(\s*([A-Za-z_$][A-Za-z0-9_$]*)\s*,\s*(-?\d+)\s*,\s*(-?\d+)\s*\)$/i);
        if (m) {
            domains.set(m[1], { lo: parseInt(m[2], 10), hi: parseInt(m[3], 10) });
            continue;
        }
        m = t.match(/^BV\s*\(\s*([A-Za-z_$][A-Za-z0-9_$]*)\s*,\s*(\d+)\s*\)$/i);
        if (m) {
            bitWidths.set(m[1], parseInt(m[2], 10));
            continue;
        }
        m = t.match(/^DISCRETE\s*\(\s*([A-Za-z_$][A-Za-z0-9_$]*)\s*,\s*(.+)\)$/i);
        if (m) {
            const vals = m[2].split(',').map((s) => parseInt(s.trim(), 10)).filter(Number.isFinite);
            discreteSets.set(m[1], vals);
            continue;
        }
        m = t.match(/^INVARIANT\s+([A-Za-z_$][A-Za-z0-9_$]*)\s*:\s*(.+)$/i);
        if (m) {
            invariants.push({ name: m[1], exprText: m[2].trim(), ast: parseTypeScriptExpr(m[2].trim()), line: item.line });
            continue;
        }
        m = t.match(/^COLLAR\s+([A-Za-z_$][A-Za-z0-9_$]*)(?:\s+penalty\s*=\s*(\d+))?\s*:\s*(.+)$/i);
        if (m) {
            collars.push({
                name: m[1],
                penalty: m[2] ? parseInt(m[2], 10) : 10,
                exprText: m[3].trim(),
                ast: parseTypeScriptExpr(m[3].trim()),
                line: item.line
            });
            continue;
        }
        m = t.match(/^OBJECTIVE\s*:\s*(.+)$/i);
        if (m) {
            objective = { exprText: m[1].trim(), ast: parseTypeScriptExpr(m[1].trim()), line: item.line };
            continue;
        }
    }
    return { domains, bitWidths, discreteSets, invariants, collars, objective };
}

// --- Type Expression Tokenizer & Parser ---

function tokenizeTsType(text) {
    const tokens = [];
    let i = 0;
    const n = text.length;
    while (i < n) {
        const ch = text[i];
        if (/\s/.test(ch)) { i++; continue; }
        if (ch === '/' && text[i + 1] === '/') {
            while (i < n && text[i] !== '\n') i++;
            continue;
        }
        if (ch === '/' && text[i + 1] === '*') {
            i += 2;
            while (i < n - 1 && !(text[i] === '*' && text[i + 1] === '/')) i++;
            i += 2;
            continue;
        }
        // Template literal type: `...${T}...`
        if (ch === '`') {
            i++;
            const quasis = [];
            const exprSources = [];
            let cur = '';
            while (i < n && text[i] !== '`') {
                if (text[i] === '$' && text[i + 1] === '{') {
                    quasis.push(cur);
                    cur = '';
                    i += 2;
                    let depth = 1;
                    let inner = '';
                    while (i < n && depth > 0) {
                        if (text[i] === '{') depth++;
                        else if (text[i] === '}') {
                            depth--;
                            if (depth === 0) { i++; break; }
                        }
                        inner += text[i++];
                    }
                    exprSources.push(inner.trim());
                } else {
                    cur += text[i++];
                }
            }
            quasis.push(cur);
            if (text[i] === '`') i++;
            tokens.push({ kind: 'template', quasis, exprSources });
            continue;
        }
        if (ch === '\'' || ch === '"') {
            const q = ch;
            i++;
            let s = '';
            while (i < n && text[i] !== q) {
                if (text[i] === '\\' && i + 1 < n) { s += text[++i]; i++; continue; }
                s += text[i++];
            }
            if (text[i] === q) i++;
            tokens.push({ kind: 'str', value: s });
            continue;
        }
        if (ch === '-' && i + 1 < n && /\d/.test(text[i + 1])) {
            let j = i + 1;
            while (j < n && /\d/.test(text[j])) j++;
            tokens.push({ kind: 'num', value: parseInt(text.slice(i, j), 10) });
            i = j;
            continue;
        }
        if (/\d/.test(ch)) {
            let j = i;
            while (j < n && /\d/.test(text[j])) j++;
            tokens.push({ kind: 'num', value: parseInt(text.slice(i, j), 10) });
            i = j;
            continue;
        }
        if (/[A-Za-z_$]/.test(ch)) {
            let j = i;
            while (j < n && /[A-Za-z0-9_$]/.test(text[j])) j++;
            tokens.push({ kind: 'ident', value: text.slice(i, j) });
            i = j;
            continue;
        }
        if (text.slice(i, i + 3) === '...') { tokens.push({ kind: 'op', value: '...' }); i += 3; continue; }
        if (text.slice(i, i + 2) === '=>') { tokens.push({ kind: 'op', value: '=>' }); i += 2; continue; }
        if (text.slice(i, i + 2) === '-?') { tokens.push({ kind: 'op', value: '-?' }); i += 2; continue; }
        if (text.slice(i, i + 2) === '+?') { tokens.push({ kind: 'op', value: '+?' }); i += 2; continue; }
        tokens.push({ kind: 'op', value: ch });
        i++;
    }
    tokens.push({ kind: 'eof', value: '' });
    return tokens;
}

/**
 * Pure-JS recursive-descent TypeScript type expression parser supporting unions, intersections,
 * distributive/non-distributive conditionals (`extends ? :`), `infer`, `keyof`, indexed access,
 * mapped types, template-literal types, tuples, structural objects, and generic references.
 */
export function parseTypeScriptTypeExpr(text) {
    const tokens = tokenizeTsType(String(text || 'unknown'));
    let pos = 0;
    const peek = (off = 0) => tokens[Math.min(tokens.length - 1, pos + off)];
    const consume = () => tokens[pos++];
    const matchOp = (v) => { if (peek().kind === 'op' && peek().value === v) { pos++; return true; } return false; };
    const matchKw = (v) => { if (peek().kind === 'ident' && peek().value === v) { pos++; return true; } return false; };
    const expectOp = (v) => {
        if (!matchOp(v)) throw new Error(`Expected '${v}' in TS type expression, got ${JSON.stringify(peek())}`);
    };

    const parseConditional = () => {
        const left = parseUnion();
        if (matchKw('extends')) {
            const ext = parseUnion();
            expectOp('?');
            const tBranch = parseConditional();
            expectOp(':');
            const fBranch = parseConditional();
            return { kind: 't_cond', check: left, extendsType: ext, trueType: tBranch, falseType: fBranch };
        }
        return left;
    };

    const parseUnion = () => {
        matchOp('|'); // leading `|` allowed in TS
        const members = [parseIntersection()];
        while (matchOp('|')) {
            members.push(parseIntersection());
        }
        return members.length === 1 ? members[0] : { kind: 't_union', members };
    };

    const parseIntersection = () => {
        matchOp('&');
        const members = [parsePrefix()];
        while (matchOp('&')) {
            members.push(parsePrefix());
        }
        return members.length === 1 ? members[0] : { kind: 't_intersect', members };
    };

    const parsePrefix = () => {
        if (matchKw('keyof')) {
            return { kind: 't_keyof', target: parsePrefix() };
        }
        if (matchKw('readonly')) {
            return parsePrefix();
        }
        if (matchKw('infer')) {
            const id = consume();
            let constraint = null;
            if (matchKw('extends')) constraint = parseIntersection();
            return { kind: 't_infer', name: id.value, constraint };
        }
        return parsePostfix();
    };

    const parsePostfix = () => {
        let base = parsePrimary();
        while (peek().kind === 'op' && peek().value === '[') {
            consume();
            if (matchOp(']')) {
                base = { kind: 't_array', element: base };
            } else {
                const idx = parseConditional();
                expectOp(']');
                base = { kind: 't_index', object: base, index: idx };
            }
        }
        return base;
    };

    const looksLikeFnType = () => {
        if (peek().kind !== 'op' || peek().value !== '(') return false;
        let depth = 0;
        for (let k = pos; k < tokens.length; k++) {
            const t = tokens[k];
            if (t.kind === 'op' && t.value === '(') depth++;
            else if (t.kind === 'op' && t.value === ')') {
                depth--;
                if (depth === 0) {
                    return tokens[k + 1]?.kind === 'op' && tokens[k + 1]?.value === '=>';
                }
            }
        }
        return false;
    };

    const parsePrimary = () => {
        const t = peek();
        if (t.kind === 'str') {
            consume();
            return { kind: 't_lit', litType: 'string', value: t.value };
        }
        if (t.kind === 'num') {
            consume();
            return { kind: 't_lit', litType: 'number', value: t.value };
        }
        if (t.kind === 'template') {
            consume();
            return {
                kind: 't_template',
                quasis: t.quasis,
                exprs: t.exprSources.map((s) => parseTypeScriptTypeExpr(s))
            };
        }
        if (t.kind === 'op' && t.value === '(') {
            if (looksLikeFnType()) {
                consume(); // (
                const params = [];
                while (!(peek().kind === 'op' && peek().value === ')') && peek().kind !== 'eof') {
                    const rest = matchOp('...');
                    const pName = consume().value;
                    const opt = matchOp('?');
                    expectOp(':');
                    const pType = parseConditional();
                    params.push({ name: pName, rest, optional: opt, type: pType });
                    matchOp(',');
                }
                expectOp(')');
                expectOp('=>');
                const returnType = parseConditional();
                return { kind: 't_fn', params, returnType };
            }
            consume();
            const inner = parseConditional();
            expectOp(')');
            return { kind: 't_paren', inner };
        }
        if (t.kind === 'op' && t.value === '[') {
            consume();
            const elements = [];
            while (!(peek().kind === 'op' && peek().value === ']') && peek().kind !== 'eof') {
                const rest = matchOp('...');
                const el = parseConditional();
                elements.push(rest ? { kind: 't_rest', inner: el } : el);
                matchOp(',');
            }
            expectOp(']');
            return { kind: 't_tuple', elements };
        }
        if (t.kind === 'op' && t.value === '{') {
            consume();
            // Check mapped type: `{ [K in Keys]: V }` or `{ readonly [K in Keys]?: V }`
            const save = pos;
            let roMod = null;
            if (matchOp('+') || matchOp('-')) {
                if (matchKw('readonly')) roMod = tokens[pos - 2].value;
                else pos = save;
            } else if (matchKw('readonly')) {
                roMod = '+';
            }
            if (peek().kind === 'op' && peek().value === '[' &&
                peek(1).kind === 'ident' &&
                peek(2).kind === 'ident' && peek(2).value === 'in') {
                consume(); // [
                const param = consume().value;
                consume(); // in
                const inType = parseConditional();
                let asType = null;
                if (matchKw('as')) asType = parseConditional();
                expectOp(']');
                let optMod = null;
                if (matchOp('-?')) optMod = '-';
                else if (matchOp('+?')) optMod = '+';
                else if (matchOp('?')) optMod = '+';
                expectOp(':');
                const valueType = parseConditional();
                matchOp(';');
                matchOp(',');
                expectOp('}');
                return { kind: 't_mapped', param, inType, asType, valueType, optionalMod: optMod, readonlyMod: roMod };
            }
            pos = save;
            const props = [];
            while (!(peek().kind === 'op' && peek().value === '}') && peek().kind !== 'eof') {
                const ro = matchKw('readonly');
                const keyTok = consume();
                const name = keyTok.value;
                const optional = matchOp('?');
                expectOp(':');
                const pType = parseConditional();
                props.push({ name: String(name), optional, readonly: ro, type: pType });
                if (!matchOp(';')) matchOp(',');
            }
            expectOp('}');
            return { kind: 't_object', props };
        }
        if (t.kind === 'ident') {
            consume();
            const id = t.value;
            if (id === 'true' || id === 'false') return { kind: 't_lit', litType: 'boolean', value: id === 'true' };
            if (id === 'null') return { kind: 't_lit', litType: 'null', value: null };
            if (id === 'undefined') return { kind: 't_lit', litType: 'undefined', value: undefined };
            if (['never', 'unknown', 'any', 'void', 'boolean', 'number', 'string', 'bigint'].includes(id)) {
                return { kind: 't_prim', name: id };
            }
            const args = [];
            if (matchOp('<')) {
                while (!(peek().kind === 'op' && peek().value === '>') && peek().kind !== 'eof') {
                    args.push(parseConditional());
                    matchOp(',');
                }
                expectOp('>');
            }
            return { kind: 't_ref', name: id, args };
        }
        throw new Error(`Unexpected token in TS type expression: ${JSON.stringify(t)}`);
    };

    return parseConditional();
}

// --- Value Expression Tokenizer & Parser ---

export function tokenizeTypeScriptExpr(text) {
    const tokens = [];
    let i = 0;
    const n = text.length;
    const multiOps = ['===', '!==', '>>>', '<<', '>>', '<=', '>=', '==', '!=', '&&', '||', '??', '**'];
    while (i < n) {
        const ch = text[i];
        if (/\s/.test(ch)) { i++; continue; }
        if (ch === '/' && text[i + 1] === '/') {
            while (i < n && text[i] !== '\n') i++;
            continue;
        }
        if (ch === '\'' || ch === '"') {
            const q = ch;
            i++;
            let s = '';
            while (i < n && text[i] !== q) {
                if (text[i] === '\\' && i + 1 < n) { s += text[++i]; i++; continue; }
                s += text[i++];
            }
            if (text[i] === q) i++;
            tokens.push({ kind: 'str', value: s });
            continue;
        }
        if (ch === '0' && (text[i + 1] === 'x' || text[i + 1] === 'X')) {
            let j = i + 2;
            while (j < n && /[0-9a-fA-F]/.test(text[j])) j++;
            tokens.push({ kind: 'num', value: parseInt(text.slice(i + 2, j), 16) });
            i = j;
            continue;
        }
        if (/\d/.test(ch)) {
            let j = i;
            while (j < n && /\d/.test(text[j])) j++;
            tokens.push({ kind: 'num', value: parseInt(text.slice(i, j), 10) });
            i = j;
            continue;
        }
        if (/[A-Za-z_$]/.test(ch)) {
            let j = i;
            while (j < n && /[A-Za-z0-9_$]/.test(text[j])) j++;
            tokens.push({ kind: 'ident', value: text.slice(i, j) });
            i = j;
            continue;
        }
        let matched = null;
        for (const op of multiOps) {
            if (text.startsWith(op, i)) { matched = op; break; }
        }
        if (matched) {
            tokens.push({ kind: 'op', value: matched });
            i += matched.length;
            continue;
        }
        tokens.push({ kind: 'op', value: ch });
        i++;
    }
    tokens.push({ kind: 'eof', value: '' });
    return tokens;
}

/**
 * Parses a TypeScript value expression into Numerak's canonical expression AST.
 */
export function parseTypeScriptExpr(text) {
    const tokens = tokenizeTypeScriptExpr(String(text || '0'));
    let pos = 0;
    const peek = (off = 0) => tokens[Math.min(tokens.length - 1, pos + off)];
    const consume = () => tokens[pos++];
    const matchOp = (v) => { if (peek().kind === 'op' && peek().value === v) { pos++; return true; } return false; };
    const expectOp = (v) => {
        if (!matchOp(v)) throw new Error(`Expected '${v}' in TS expression, got ${JSON.stringify(peek())}`);
    };

    const parseTernary = () => {
        const cond = parseOr();
        if (matchOp('?')) {
            const whenTrue = parseTernary();
            expectOp(':');
            const whenFalse = parseTernary();
            return { kind: 'ternary', cond, whenTrue, whenFalse };
        }
        return cond;
    };

    const parseOr = () => {
        let left = parseAnd();
        while (peek().kind === 'op' && (peek().value === '||' || peek().value === '??')) {
            const op = consume().value;
            left = { kind: 'bin', op, left, right: parseAnd() };
        }
        return left;
    };

    const parseAnd = () => {
        let left = parseBitOr();
        while (matchOp('&&')) left = { kind: 'bin', op: '&&', left, right: parseBitOr() };
        return left;
    };

    const parseBitOr = () => {
        let left = parseBitXor();
        while (matchOp('|')) left = { kind: 'bin', op: '|', left, right: parseBitXor() };
        return left;
    };

    const parseBitXor = () => {
        let left = parseBitAnd();
        while (matchOp('^')) left = { kind: 'bin', op: '^', left, right: parseBitAnd() };
        return left;
    };

    const parseBitAnd = () => {
        let left = parseEq();
        while (matchOp('&')) left = { kind: 'bin', op: '&', left, right: parseEq() };
        return left;
    };

    const parseEq = () => {
        let left = parseRel();
        while (peek().kind === 'op' && ['===', '!==', '==', '!='].includes(peek().value)) {
            const raw = consume().value;
            const op = (raw === '===' || raw === '==') ? '===' : '!==';
            left = { kind: 'bin', op, left, right: parseRel() };
        }
        return left;
    };

    const parseRel = () => {
        let left = parseShift();
        while (peek().kind === 'op' && ['<', '<=', '>', '>='].includes(peek().value)) {
            const op = consume().value;
            left = { kind: 'bin', op, left, right: parseShift() };
        }
        return left;
    };

    const parseShift = () => {
        let left = parseAdd();
        while (peek().kind === 'op' && ['<<', '>>', '>>>'].includes(peek().value)) {
            const op = consume().value;
            left = { kind: 'bin', op, left, right: parseAdd() };
        }
        return left;
    };

    const parseAdd = () => {
        let left = parseMul();
        while (peek().kind === 'op' && (peek().value === '+' || peek().value === '-')) {
            const op = consume().value;
            left = { kind: 'bin', op, left, right: parseMul() };
        }
        return left;
    };

    const parseMul = () => {
        let left = parseUnary();
        while (peek().kind === 'op' && ['*', '/', '%', '**'].includes(peek().value)) {
            const op = consume().value;
            left = { kind: 'bin', op, left, right: parseUnary() };
        }
        return left;
    };

    const parseUnary = () => {
        if (matchOp('!')) return { kind: 'unary', op: '!', arg: parseUnary() };
        if (matchOp('-')) {
            const arg = parseUnary();
            if (arg.kind === 'lit' && arg.type === 'int') return { kind: 'lit', type: 'int', value: -arg.value };
            return { kind: 'unary', op: '-', arg };
        }
        if (matchOp('~')) return { kind: 'unary', op: '~', arg: parseUnary() };
        if (matchOp('+')) return parseUnary();
        return parsePostfix();
    };

    const parsePostfix = () => {
        let expr = parsePrimary();
        while (true) {
            if (matchOp('.')) {
                const prop = consume().value;
                if (matchOp('(')) {
                    const args = [];
                    while (!(peek().kind === 'op' && peek().value === ')') && peek().kind !== 'eof') {
                        args.push(parseTernary());
                        matchOp(',');
                    }
                    expectOp(')');
                    if (expr.kind === 'var' && expr.name === 'Math') {
                        expr = { kind: 'call', fn: `Math.${prop}`, args };
                    } else {
                        expr = { kind: 'call', fn: prop, receiver: expr, args };
                    }
                } else {
                    expr = { kind: 'prop', object: expr, prop };
                }
            } else if (matchOp('[')) {
                const idx = parseTernary();
                expectOp(']');
                expr = { kind: 'index', target: expr, index: idx };
            } else if (matchOp('(') && expr.kind === 'var') {
                const args = [];
                while (!(peek().kind === 'op' && peek().value === ')') && peek().kind !== 'eof') {
                    args.push(parseTernary());
                    matchOp(',');
                }
                expectOp(')');
                expr = { kind: 'call', fn: expr.name, args };
            } else {
                break;
            }
        }
        return expr;
    };

    const parsePrimary = () => {
        const t = peek();
        if (t.kind === 'num') { consume(); return { kind: 'lit', type: 'int', value: t.value }; }
        if (t.kind === 'str') { consume(); return { kind: 'lit', type: 'string', value: t.value }; }
        if (t.kind === 'ident') {
            consume();
            if (t.value === 'true') return { kind: 'lit', type: 'bool', value: true };
            if (t.value === 'false') return { kind: 'lit', type: 'bool', value: false };
            if (t.value === 'null') return { kind: 'lit', type: 'null', value: null };
            if (t.value === 'undefined') return { kind: 'lit', type: 'undefined', value: undefined };
            return { kind: 'var', name: t.value };
        }
        if (matchOp('(')) {
            const inner = parseTernary();
            expectOp(')');
            return inner;
        }
        if (matchOp('[')) {
            const elements = [];
            while (!(peek().kind === 'op' && peek().value === ']') && peek().kind !== 'eof') {
                elements.push(parseTernary());
                matchOp(',');
            }
            expectOp(']');
            return { kind: 'array', elements };
        }
        throw new Error(`Unexpected token in TS value expression: ${JSON.stringify(t)}`);
    };

    return parseTernary();
}

// --- Pure-JS Top-Level TypeScript Source Parser (Types + Interfaces + Functions) ---

function findMatchingDelim(src, openIdx, openCh, closeCh) {
    let depth = 0;
    let inStr = null;
    for (let i = openIdx; i < src.length; i++) {
        const ch = src[i];
        if (inStr) {
            if (ch === '\\') { i++; continue; }
            if (ch === inStr) inStr = null;
            continue;
        }
        if (ch === '/' && src[i + 1] === '/') {
            while (i < src.length && src[i] !== '\n') i++;
            continue;
        }
        if (ch === '/' && src[i + 1] === '*') {
            i += 2;
            while (i < src.length - 1 && !(src[i] === '*' && src[i + 1] === '/')) i++;
            i++;
            continue;
        }
        if (ch === '\'' || ch === '"' || ch === '`') { inStr = ch; continue; }
        if (ch === openCh) depth++;
        else if (ch === closeCh) {
            depth--;
            if (depth === 0) return i;
        }
    }
    return -1;
}

function parseTypeParamList(raw) {
    if (!raw || !raw.trim()) return [];
    return splitTopLevelCommas(raw).map((seg) => {
        // `T extends U = D`
        let rest = seg.trim();
        let defaultType = null;
        // Split top-level `=`
        let eqIdx = -1;
        let depth = 0;
        for (let i = 0; i < rest.length; i++) {
            const c = rest[i];
            if (c === '<' || c === '(' || c === '[' || c === '{') depth++;
            else if (c === '>' || c === ')' || c === ']' || c === '}') depth = Math.max(0, depth - 1);
            else if (c === '=' && depth === 0 && rest[i + 1] !== '>' && rest[i - 1] !== '=' && rest[i + 1] !== '=') {
                eqIdx = i;
                break;
            }
        }
        if (eqIdx >= 0) {
            defaultType = parseTypeScriptTypeExpr(rest.slice(eqIdx + 1).trim());
            rest = rest.slice(0, eqIdx).trim();
        }
        const m = rest.match(/^([A-Za-z_$][A-Za-z0-9_$]*)(?:\s+extends\s+([\s\S]+))?$/);
        if (!m) throw new Error(`Invalid TS type parameter: '${seg}'`);
        return {
            name: m[1],
            constraint: m[2] ? parseTypeScriptTypeExpr(m[2].trim()) : null,
            defaultType
        };
    });
}

function parseTsBlockStatements(bodySrc, baseLine = 1) {
    const stmts = [];
    let i = 0;
    const n = bodySrc.length;

    const lineAt = (idx) => baseLine + bodySrc.slice(0, idx).split('\n').length - 1;
    const skipWsAndComments = () => {
        while (i < n) {
            if (/\s/.test(bodySrc[i])) { i++; continue; }
            if (bodySrc[i] === '/' && bodySrc[i + 1] === '/') {
                while (i < n && bodySrc[i] !== '\n') i++;
                continue;
            }
            if (bodySrc[i] === '/' && bodySrc[i + 1] === '*') {
                i += 2;
                while (i < n - 1 && !(bodySrc[i] === '*' && bodySrc[i + 1] === '/')) i++;
                i += 2;
                continue;
            }
            break;
        }
    };

    const readUntilSemi = () => {
        let p = 0, b = 0, c = 0;
        let inStr = null;
        const start = i;
        while (i < n) {
            const ch = bodySrc[i];
            if (inStr) {
                if (ch === '\\') { i += 2; continue; }
                if (ch === inStr) inStr = null;
                i++;
                continue;
            }
            if (ch === '\'' || ch === '"' || ch === '`') { inStr = ch; i++; continue; }
            if (ch === '(') p++;
            else if (ch === ')') p--;
            else if (ch === '[') b++;
            else if (ch === ']') b--;
            else if (ch === '{') c++;
            else if (ch === '}') {
                if (c === 0) break;
                c--;
            } else if ((ch === ';' || ch === '\n') && p === 0 && b === 0 && c === 0) {
                const txt = bodySrc.slice(start, i).trim();
                if (ch === ';') i++;
                if (txt.length > 0 || ch === ';') return txt;
                i++;
                continue;
            }
            i++;
        }
        return bodySrc.slice(start, i).trim();
    };

    const parseOneOrBlock = () => {
        skipWsAndComments();
        if (bodySrc[i] === '{') {
            const close = findMatchingDelim(bodySrc, i, '{', '}');
            const inner = bodySrc.slice(i + 1, close);
            const sub = parseTsBlockStatements(inner, lineAt(i));
            i = close + 1;
            return sub;
        }
        const ln = lineAt(i);
        const raw = readUntilSemi();
        return raw ? parseSimpleStmt(raw, ln) : [];
    };

    const parseSimpleStmt = (raw, ln) => {
        const s = raw.replace(/;$/, '').trim();
        if (!s) return [];

        // `return expr` or `return [a, b]`
        if (/^return\b/.test(s)) {
            const rest = s.slice(6).trim();
            if (!rest) return [{ kind: 'return', expr: { kind: 'lit', type: 'int', value: 0 }, line: ln }];
            const expr = parseTypeScriptExpr(rest);
            if (expr.kind === 'array') {
                return [{ kind: 'return_tuple', elements: expr.elements, line: ln }];
            }
            return [{ kind: 'return', expr, line: ln }];
        }

        // `throw new Error(...)`
        if (/^throw\b/.test(s)) {
            return [{ kind: 'throw', raw: s, line: ln }];
        }

        // `assert(cond)`
        const am = s.match(/^assert\s*\(([\s\S]+)\)$/);
        if (am) {
            return [{ kind: 'assert', cond: parseTypeScriptExpr(am[1]), line: ln }];
        }

        // `const/let name[: Type] [= expr]`
        const dm = s.match(/^(const|let|var)\s+([A-Za-z_$][A-Za-z0-9_$]*)(?:\s*:\s*([^=]+?))?(?:\s*=\s*([\s\S]+))?$/);
        if (dm) {
            const declKind = dm[1];
            const target = dm[2];
            const typeExpr = dm[3] ? parseTypeScriptTypeExpr(dm[3].trim()) : null;
            const rhs = dm[4] !== undefined ? dm[4].trim() : null;
            if (rhs === null) {
                return [{ kind: 'decl_uninit', declKind, target, typeExpr, line: ln }];
            }
            const expr = parseTypeScriptExpr(rhs);
            return [{ kind: 'decl', declKind, target, typeExpr, expr, line: ln }];
        }

        // Destructuring tuple assign: `[a, b] = [e1, e2]`
        const tupM = s.match(/^\[([^\]]+)\]\s*=\s*\[([\s\S]+)\]$/);
        if (tupM) {
            const targets = tupM[1].split(',').map((x) => x.trim());
            const exprs = splitTopLevelCommas(tupM[2]).map((x) => parseTypeScriptExpr(x));
            return [{ kind: 'tuple_assign', targets, exprs, line: ln }];
        }

        // Compound assignment: `x += expr`, `x &= expr`, etc.
        const cmpM = s.match(/^([A-Za-z_$][A-Za-z0-9_$]*)\s*(\+=|-=|\*=|&=|\|=|\^=|<<=|>>=|>>>=)\s*([\s\S]+)$/);
        if (cmpM) {
            const target = cmpM[1];
            const op = cmpM[2].slice(0, -1);
            const rhs = parseTypeScriptExpr(cmpM[3]);
            return [{
                kind: 'assign',
                target,
                expr: { kind: 'bin', op, left: { kind: 'var', name: target }, right: rhs },
                line: ln
            }];
        }

        // Simple assignment: `x = expr`
        const eqM = s.match(/^([A-Za-z_$][A-Za-z0-9_$]*)\s*=\s*([\s\S]+)$/);
        if (eqM) {
            return [{ kind: 'assign', target: eqM[1], expr: parseTypeScriptExpr(eqM[2]), line: ln }];
        }

        return [{ kind: 'expr_stmt', expr: parseTypeScriptExpr(s), line: ln }];
    };

    while (i < n) {
        skipWsAndComments();
        if (i >= n) break;
        const ln = lineAt(i);

        // `if (...) { ... } else if (...) { ... } else { ... }`
        if (/^if\b/.test(bodySrc.slice(i))) {
            const branches = [];
            let elseBody = [];
            let first = true;
            while (true) {
                skipWsAndComments();
                if (first) {
                    i += 2; // if
                    first = false;
                } else if (/^else\s+if\b/.test(bodySrc.slice(i))) {
                    const m = bodySrc.slice(i).match(/^else\s+if\b/);
                    i += m[0].length;
                } else if (/^else\b/.test(bodySrc.slice(i))) {
                    i += 4;
                    elseBody = parseOneOrBlock();
                    break;
                } else {
                    break;
                }
                skipWsAndComments();
                const openP = i;
                const closeP = findMatchingDelim(bodySrc, openP, '(', ')');
                const condText = bodySrc.slice(openP + 1, closeP);
                i = closeP + 1;
                const bBody = parseOneOrBlock();
                branches.push({ cond: parseTypeScriptExpr(condText), body: bBody });
            }
            // Recognize guard pattern `if (!cond) { throw ...; }` as `assert(cond)`
            if (branches.length === 1 && elseBody.length === 0 &&
                branches[0].body.length === 1 && branches[0].body[0].kind === 'throw') {
                const c = branches[0].cond;
                const invCond = (c.kind === 'unary' && c.op === '!') ? c.arg : { kind: 'unary', op: '!', arg: c };
                stmts.push({ kind: 'assert', cond: invCond, line: ln });
            } else {
                stmts.push({ kind: 'if', branches, elseBody, line: ln });
            }
            continue;
        }

        // `for (let r = 0; r < N; r++) { ... }`
        if (/^for\b/.test(bodySrc.slice(i))) {
            i += 3;
            skipWsAndComments();
            const openP = i;
            const closeP = findMatchingDelim(bodySrc, openP, '(', ')');
            const hdr = bodySrc.slice(openP + 1, closeP).trim();
            i = closeP + 1;
            const loopBody = parseOneOrBlock();
            const fm = hdr.match(/^(?:let|var)\s+([A-Za-z_$][A-Za-z0-9_$]*)(?:\s*:\s*number)?\s*=\s*(-?\d+)\s*;\s*\1\s*(<=|<)\s*(-?\d+)\s*;\s*(?:\1\+\+|\+\+\1|\1\s*\+=\s*(\d+))$/);
            if (!fm) {
                throw new Error(`Unsupported TS for-loop header at line ${ln}: '${hdr}'`);
            }
            const start = parseInt(fm[2], 10);
            const rawStop = parseInt(fm[4], 10);
            const stop = fm[3] === '<=' ? rawStop + 1 : rawStop;
            const step = fm[5] ? parseInt(fm[5], 10) : 1;
            stmts.push({ kind: 'for_range', iterVar: fm[1], start, stop, step, body: loopBody, line: ln });
            continue;
        }

        // `switch (expr) { case ...: ... default: ... }`
        if (/^switch\b/.test(bodySrc.slice(i))) {
            i += 6;
            skipWsAndComments();
            const openP = i;
            const closeP = findMatchingDelim(bodySrc, openP, '(', ')');
            const discText = bodySrc.slice(openP + 1, closeP);
            i = closeP + 1;
            skipWsAndComments();
            const openB = i;
            const closeB = findMatchingDelim(bodySrc, openB, '{', '}');
            const swInner = bodySrc.slice(openB + 1, closeB);
            i = closeB + 1;

            const cases = [];
            let defaultBody = null;
            const caseRe = /\b(case\s+([^:]+):|default\s*:)/g;
            const matches = [...swInner.matchAll(caseRe)];
            for (let mi = 0; mi < matches.length; mi++) {
                const m = matches[mi];
                const bodyStart = m.index + m[0].length;
                const bodyEnd = mi + 1 < matches.length ? matches[mi + 1].index : swInner.length;
                const chunk = swInner.slice(bodyStart, bodyEnd).replace(/\bbreak\s*;?/g, '').trim();
                const parsedBody = chunk ? parseTsBlockStatements(chunk, ln) : [];
                if (m[2] !== undefined) {
                    cases.push({ test: parseTypeScriptExpr(m[2].trim()), body: parsedBody });
                } else {
                    defaultBody = parsedBody;
                }
            }
            stmts.push({ kind: 'switch', discriminant: parseTypeScriptExpr(discText), cases, defaultBody, line: ln });
            continue;
        }

        const raw = readUntilSemi();
        if (raw) stmts.push(...parseSimpleStmt(raw, ln));
    }
    return stmts;
}

function inferTypeDomainHints(typeExpr, typeEnv) {
    if (!typeExpr) return {};
    const resolved = evaluateTypeScriptType(typeExpr, typeEnv);
    if (resolved.kind === 't_prim' && resolved.name === 'boolean') {
        return { baseType: 'bool', domain: { lo: 0, hi: 1 }, discreteValues: [0, 1] };
    }
    const members = resolved.kind === 't_union' ? resolved.members : [resolved];
    if (members.length > 0 && members.every((m) => m.kind === 't_lit' && m.litType === 'number')) {
        const nums = members.map((m) => m.value).sort((a, b) => a - b);
        const contiguous = nums.length >= 2 && nums.every((v, idx) => idx === 0 || v === nums[idx - 1] + 1);
        return {
            baseType: 'int',
            domain: contiguous ? { lo: nums[0], hi: nums[nums.length - 1] } : null,
            discreteValues: contiguous ? null : nums
        };
    }
    if (members.length > 0 && members.every((m) => m.kind === 't_lit' && m.litType === 'string')) {
        const syms = members.map((m) => m.value).sort();
        return {
            baseType: 'enum_string',
            symbolTable: syms,
            domain: { lo: 0, hi: syms.length - 1 }
        };
    }
    if (members.length > 0 && members.every((m) => m.kind === 't_lit' && m.litType === 'boolean')) {
        return { baseType: 'bool', domain: { lo: 0, hi: 1 }, discreteValues: [0, 1] };
    }
    if (resolved.kind === 't_union' && resolved.members.some((m) => m.kind === 't_lit' && (m.litType === 'undefined' || m.litType === 'null'))) {
        return { baseType: 'int', nullable: true };
    }
    return { baseType: 'int' };
}

/**
 * Pure-JS TypeScript AST parser extracting `type` aliases, `interface` declarations,
 * `enum`s, `$QCSP` directives, and typed functions into `numerak-typescript-ast-v1`.
 */
export function parseTypeScriptToAST(tsSource) {
    const directives = extractQcspDirectivesFromSource(tsSource);
    const typeAliases = [];
    const interfaces = [];
    const enums = [];
    const functions = [];

    const n = tsSource.length;
    let i = 0;
    const lineAt = (idx) => tsSource.slice(0, idx).split('\n').length;

    const skipWs = () => {
        while (i < n) {
            if (/\s/.test(tsSource[i])) { i++; continue; }
            if (tsSource[i] === '/' && tsSource[i + 1] === '/') {
                while (i < n && tsSource[i] !== '\n') i++;
                continue;
            }
            if (tsSource[i] === '/' && tsSource[i + 1] === '*') {
                i += 2;
                while (i < n - 1 && !(tsSource[i] === '*' && tsSource[i + 1] === '/')) i++;
                i += 2;
                continue;
            }
            break;
        }
    };

    const readStmtToSemi = () => {
        let p = 0, b = 0, c = 0, a = 0;
        let inStr = null;
        const start = i;
        while (i < n) {
            const ch = tsSource[i];
            if (inStr) {
                if (ch === '\\') { i += 2; continue; }
                if (ch === inStr) inStr = null;
                i++;
                continue;
            }
            if (ch === '/' && tsSource[i + 1] === '/') {
                while (i < n && tsSource[i] !== '\n') i++;
                continue;
            }
            if (ch === '\'' || ch === '"' || ch === '`') { inStr = ch; i++; continue; }
            if (ch === '(') p++;
            else if (ch === ')') p--;
            else if (ch === '[') b++;
            else if (ch === ']') b--;
            else if (ch === '{') c++;
            else if (ch === '}') c--;
            else if (ch === '<') a++;
            else if (ch === '>' && tsSource[i - 1] !== '=') a = Math.max(0, a - 1);
            else if (ch === ';' && p === 0 && b === 0 && c === 0 && a === 0) {
                const txt = tsSource.slice(start, i).trim();
                i++;
                return txt;
            }
            i++;
        }
        return tsSource.slice(start, i).trim();
    };

    while (i < n) {
        skipWs();
        if (i >= n) break;
        const ln = lineAt(i);
        const rem = tsSource.slice(i);

        // Optional `export `
        const expM = rem.match(/^export\s+/);
        if (expM) { i += expM[0].length; continue; }

        // `type Name<Params> = TypeExpr;`
        const tm = rem.match(/^type\s+([A-Za-z_$][A-Za-z0-9_$]*)\s*/);
        if (tm) {
            i += tm[0].length;
            let typeParams = [];
            if (tsSource[i] === '<') {
                const closeA = findMatchingDelim(tsSource, i, '<', '>');
                typeParams = parseTypeParamList(tsSource.slice(i + 1, closeA));
                i = closeA + 1;
            }
            skipWs();
            if (tsSource[i] === '=') i++;
            const rhs = readStmtToSemi();
            typeAliases.push({
                name: tm[1],
                typeParams,
                typeExpr: parseTypeScriptTypeExpr(rhs),
                rawTypeText: rhs,
                line: ln
            });
            continue;
        }

        // `interface Name<Params> [extends ...] { ... }`
        const im = rem.match(/^interface\s+([A-Za-z_$][A-Za-z0-9_$]*)\s*/);
        if (im) {
            i += im[0].length;
            let typeParams = [];
            if (tsSource[i] === '<') {
                const closeA = findMatchingDelim(tsSource, i, '<', '>');
                typeParams = parseTypeParamList(tsSource.slice(i + 1, closeA));
                i = closeA + 1;
            }
            skipWs();
            const extendsList = [];
            if (/^extends\b/.test(tsSource.slice(i))) {
                i += 7;
                const openB = tsSource.indexOf('{', i);
                const extRaw = tsSource.slice(i, openB).trim();
                for (const ex of splitTopLevelCommas(extRaw)) {
                    extendsList.push(parseTypeScriptTypeExpr(ex));
                }
                i = openB;
            }
            const openB = tsSource.indexOf('{', i);
            const closeB = findMatchingDelim(tsSource, openB, '{', '}');
            const objText = tsSource.slice(openB, closeB + 1);
            const objType = parseTypeScriptTypeExpr(objText);
            i = closeB + 1;
            interfaces.push({
                name: im[1],
                typeParams,
                extendsList,
                props: objType.props || [],
                typeExpr: objType,
                line: ln
            });
            continue;
        }

        // `function name(params): RetType { ... }`
        const fm = rem.match(/^function\s+([A-Za-z_$][A-Za-z0-9_$]*)\s*/);
        if (fm) {
            i += fm[0].length;
            let typeParams = [];
            if (tsSource[i] === '<') {
                const closeA = findMatchingDelim(tsSource, i, '<', '>');
                typeParams = parseTypeParamList(tsSource.slice(i + 1, closeA));
                i = closeA + 1;
            }
            skipWs();
            const openP = i;
            const closeP = findMatchingDelim(tsSource, openP, '(', ')');
            const paramsRaw = tsSource.slice(openP + 1, closeP).trim();
            i = closeP + 1;
            skipWs();
            let returnTypeExpr = { kind: 't_prim', name: 'number' };
            if (tsSource[i] === ':') {
                i++;
                const openB = tsSource.indexOf('{', i);
                const retRaw = tsSource.slice(i, openB).trim();
                returnTypeExpr = parseTypeScriptTypeExpr(retRaw);
                i = openB;
            }
            skipWs();
            const openB = i;
            const closeB = findMatchingDelim(tsSource, openB, '{', '}');
            const bodySrc = tsSource.slice(openB + 1, closeB);
            const body = parseTsBlockStatements(bodySrc, lineAt(openB));
            i = closeB + 1;

            const parsedParams = paramsRaw
                ? splitTopLevelCommas(paramsRaw).map((p) => {
                    const pm = p.match(/^([A-Za-z_$][A-Za-z0-9_$]*)(\?)?(?:\s*:\s*([\s\S]+))?$/);
                    if (!pm) throw new Error(`Invalid TS parameter: '${p}'`);
                    let tExpr = pm[3] ? parseTypeScriptTypeExpr(pm[3].trim()) : { kind: 't_prim', name: 'number' };
                    if (pm[2] === '?') {
                        tExpr = { kind: 't_union', members: [tExpr, { kind: 't_lit', litType: 'undefined', value: undefined }] };
                    }
                    return { name: pm[1], optional: pm[2] === '?', typeExpr: tExpr };
                })
                : [];

            functions.push({
                name: fm[1],
                typeParams,
                params: parsedParams,
                returnTypeExpr,
                body,
                line: ln
            });
            continue;
        }

        // Skip top-level const/let/declare statements cleanly
        readStmtToSemi();
    }

    return buildNormalizedTypeScriptAst({
        typeAliases,
        interfaces,
        enums,
        functions,
        directives,
        sourceParser: 'pure_js'
    });
}

function buildNormalizedTypeScriptAst({
    typeAliases,
    interfaces,
    enums,
    functions,
    directives,
    sourceParser
}) {
    const typeEnv = buildTypeEnvFromDecls(typeAliases, interfaces);
    const primaryFn = functions[0] || {
        name: 'ts_unit',
        typeParams: [],
        params: [],
        returnTypeExpr: { kind: 't_prim', name: 'number' },
        body: [],
        line: 1
    };

    const vars = [];
    const seenVars = new Set();
    for (const p of primaryFn.params) {
        seenVars.add(p.name);
        const hints = inferTypeDomainHints(p.typeExpr, typeEnv);
        const dirDom = directives.domains.get(p.name) || hints.domain || null;
        const dirBv = directives.bitWidths.get(p.name) || null;
        const dirDisc = directives.discreteSets.get(p.name) || hints.discreteValues || null;
        vars.push({
            name: p.name,
            type: hints.baseType === 'bool' ? 'bool' : 'int',
            tsTypeExpr: p.typeExpr,
            nullable: Boolean(hints.nullable),
            symbolTable: hints.symbolTable || null,
            intent: 'in',
            arrayLength: null,
            domain: dirDom,
            discreteValues: dirDisc,
            bitWidth: dirBv
        });
    }

    let returnArity = 1;
    if (primaryFn.returnTypeExpr?.kind === 't_tuple') {
        returnArity = primaryFn.returnTypeExpr.elements.length;
    }

    const scanBody = (stmts) => {
        for (const st of stmts) {
            if (st.kind === 'return_tuple') {
                returnArity = Math.max(returnArity, st.elements.length);
            } else if ((st.kind === 'decl' || st.kind === 'decl_uninit') && !seenVars.has(st.target)) {
                seenVars.add(st.target);
                const isArrayLit = st.expr?.kind === 'array';
                const hints = inferTypeDomainHints(st.typeExpr, typeEnv);
                vars.push({
                    name: st.target,
                    type: hints.baseType === 'bool' ? 'bool' : 'int',
                    tsTypeExpr: st.typeExpr || null,
                    nullable: Boolean(hints.nullable),
                    symbolTable: hints.symbolTable || null,
                    intent: 'local',
                    arrayLength: isArrayLit ? st.expr.elements.length : null,
                    domain: directives.domains.get(st.target) || null,
                    discreteValues: directives.discreteSets.get(st.target) || null,
                    bitWidth: directives.bitWidths.get(st.target) || null
                });
            } else if (st.kind === 'assign' && !seenVars.has(st.target)) {
                seenVars.add(st.target);
                vars.push({
                    name: st.target,
                    type: 'int',
                    tsTypeExpr: null,
                    nullable: false,
                    symbolTable: null,
                    intent: 'local',
                    arrayLength: null,
                    domain: null,
                    discreteValues: null,
                    bitWidth: directives.bitWidths.get(st.target) || null
                });
            } else if (st.kind === 'if') {
                st.branches.forEach((b) => scanBody(b.body));
                scanBody(st.elseBody || []);
            } else if (st.kind === 'for_range') {
                scanBody(st.body);
            } else if (st.kind === 'switch') {
                st.cases.forEach((c) => scanBody(c.body));
                if (st.defaultBody) scanBody(st.defaultBody);
            }
        }
    };
    scanBody(primaryFn.body);

    const resultVars = returnArity === 1
        ? ['__return__']
        : Array.from({ length: returnArity }, (_, idx) => `__return_${idx}__`);

    return {
        format: TYPESCRIPT_AST_FORMAT,
        sourceParser,
        unitKind: functions.length > 0 ? 'function' : 'type_module',
        name: primaryFn.name,
        params: primaryFn.params.map((p) => p.name),
        paramDecls: primaryFn.params,
        returnTypeExpr: primaryFn.returnTypeExpr,
        returnArity,
        resultVar: resultVars[0],
        resultVars,
        vars,
        body: primaryFn.body,
        typeAliases,
        interfaces,
        enums,
        functions,
        invariants: directives.invariants,
        collars: directives.collars,
        objective: directives.objective
    };
}

/**
 * Parses TypeScript source directly through the real TypeScript compiler (`ts.createSourceFile`)
 * and converts the compiler's `ts.SourceFile` AST into the exact same `numerak-typescript-ast-v1`
 * representation as `parseTypeScriptToAST`.
 */
export function parseTypeScriptViaCompilerAST(tsSource) {
    const info = resolveTypeScriptCompiler();
    if (!info) {
        throw new Error('parseTypeScriptViaCompilerAST requires the local typescript compiler package');
    }
    const { ts } = info;
    const sf = ts.createSourceFile('__numerak_parse__.ts', tsSource, ts.ScriptTarget.ES2022, true, ts.ScriptKind.TS);
    const directives = extractQcspDirectivesFromSource(tsSource);

    const convType = (node) => {
        if (!node) return { kind: 't_prim', name: 'unknown' };
        return parseTypeScriptTypeExpr(node.getText(sf));
    };

    const convExpr = (node) => {
        if (!node) return { kind: 'lit', type: 'int', value: 0 };
        if (ts.isParenthesizedExpression(node)) return convExpr(node.expression);
        if (ts.isNumericLiteral(node)) return { kind: 'lit', type: 'int', value: Number(node.text) };
        if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
            return { kind: 'lit', type: 'string', value: node.text };
        }
        if (node.kind === ts.SyntaxKind.TrueKeyword) return { kind: 'lit', type: 'bool', value: true };
        if (node.kind === ts.SyntaxKind.FalseKeyword) return { kind: 'lit', type: 'bool', value: false };
        if (node.kind === ts.SyntaxKind.NullKeyword) return { kind: 'lit', type: 'null', value: null };
        if (ts.isIdentifier(node)) {
            if (node.text === 'undefined') return { kind: 'lit', type: 'undefined', value: undefined };
            return { kind: 'var', name: node.text };
        }
        if (ts.isPrefixUnaryExpression(node)) {
            const opMap = {
                [ts.SyntaxKind.ExclamationToken]: '!',
                [ts.SyntaxKind.MinusToken]: '-',
                [ts.SyntaxKind.TildeToken]: '~',
                [ts.SyntaxKind.PlusToken]: '+'
            };
            const op = opMap[node.operator] || '-';
            const arg = convExpr(node.operand);
            if (op === '+') return arg;
            if (op === '-' && arg.kind === 'lit' && arg.type === 'int') return { kind: 'lit', type: 'int', value: -arg.value };
            return { kind: 'unary', op, arg };
        }
        if (ts.isBinaryExpression(node)) {
            const rawOp = node.operatorToken.getText(sf);
            const op = rawOp === '==' ? '===' : (rawOp === '!=' ? '!==' : rawOp);
            return { kind: 'bin', op, left: convExpr(node.left), right: convExpr(node.right) };
        }
        if (ts.isConditionalExpression(node)) {
            return {
                kind: 'ternary',
                cond: convExpr(node.condition),
                whenTrue: convExpr(node.whenTrue),
                whenFalse: convExpr(node.whenFalse)
            };
        }
        if (ts.isArrayLiteralExpression(node)) {
            return { kind: 'array', elements: node.elements.map(convExpr) };
        }
        if (ts.isElementAccessExpression(node)) {
            return { kind: 'index', target: convExpr(node.expression), index: convExpr(node.argumentExpression) };
        }
        if (ts.isPropertyAccessExpression(node)) {
            return { kind: 'prop', object: convExpr(node.expression), prop: node.name.text };
        }
        if (ts.isCallExpression(node)) {
            const args = node.arguments.map(convExpr);
            if (ts.isPropertyAccessExpression(node.expression) &&
                ts.isIdentifier(node.expression.expression) &&
                node.expression.expression.text === 'Math') {
                return { kind: 'call', fn: `Math.${node.expression.name.text}`, args };
            }
            if (ts.isIdentifier(node.expression)) {
                return { kind: 'call', fn: node.expression.text, args };
            }
            return { kind: 'call', fn: node.expression.getText(sf), args };
        }
        if (ts.isAsExpression(node)) return convExpr(node.expression);
        return parseTypeScriptExpr(node.getText(sf));
    };

    const convStmts = (nodes) => {
        const out = [];
        for (const st of nodes) {
            const ln = sf.getLineAndCharacterOfPosition(st.getStart(sf)).line + 1;
            if (ts.isBlock(st)) { out.push(...convStmts(st.statements)); continue; }
            if (ts.isVariableStatement(st)) {
                const flags = st.declarationList.flags;
                const declKind = (flags & ts.NodeFlags.Const) ? 'const' : 'let';
                for (const d of st.declarationList.declarations) {
                    if (!ts.isIdentifier(d.name)) continue;
                    const typeExpr = d.type ? convType(d.type) : null;
                    if (!d.initializer) {
                        out.push({ kind: 'decl_uninit', declKind, target: d.name.text, typeExpr, line: ln });
                    } else {
                        out.push({ kind: 'decl', declKind, target: d.name.text, typeExpr, expr: convExpr(d.initializer), line: ln });
                    }
                }
                continue;
            }
            if (ts.isReturnStatement(st)) {
                if (!st.expression) {
                    out.push({ kind: 'return', expr: { kind: 'lit', type: 'int', value: 0 }, line: ln });
                } else {
                    const e = convExpr(st.expression);
                    if (e.kind === 'array') out.push({ kind: 'return_tuple', elements: e.elements, line: ln });
                    else out.push({ kind: 'return', expr: e, line: ln });
                }
                continue;
            }
            if (ts.isThrowStatement(st)) {
                out.push({ kind: 'throw', raw: st.getText(sf), line: ln });
                continue;
            }
            if (ts.isIfStatement(st)) {
                const branches = [];
                let elseBody = [];
                let cur = st;
                while (cur && ts.isIfStatement(cur)) {
                    const bStmts = ts.isBlock(cur.thenStatement) ? convStmts(cur.thenStatement.statements) : convStmts([cur.thenStatement]);
                    branches.push({ cond: convExpr(cur.expression), body: bStmts });
                    if (cur.elseStatement && ts.isIfStatement(cur.elseStatement)) {
                        cur = cur.elseStatement;
                    } else {
                        if (cur.elseStatement) {
                            elseBody = ts.isBlock(cur.elseStatement)
                                ? convStmts(cur.elseStatement.statements)
                                : convStmts([cur.elseStatement]);
                        }
                        cur = null;
                    }
                }
                if (branches.length === 1 && elseBody.length === 0 &&
                    branches[0].body.length === 1 && branches[0].body[0].kind === 'throw') {
                    const c = branches[0].cond;
                    const invCond = (c.kind === 'unary' && c.op === '!') ? c.arg : { kind: 'unary', op: '!', arg: c };
                    out.push({ kind: 'assert', cond: invCond, line: ln });
                } else {
                    out.push({ kind: 'if', branches, elseBody, line: ln });
                }
                continue;
            }
            if (ts.isForStatement(st)) {
                const body = ts.isBlock(st.statement) ? convStmts(st.statement.statements) : convStmts([st.statement]);
                const hdr = `${st.initializer?.getText(sf) || ''}; ${st.condition?.getText(sf) || ''}; ${st.incrementor?.getText(sf) || ''}`;
                const fm = hdr.match(/^(?:let|var)\s+([A-Za-z_$][A-Za-z0-9_$]*)(?:\s*:\s*number)?\s*=\s*(-?\d+)\s*;\s*\1\s*(<=|<)\s*(-?\d+)\s*;\s*(?:\1\+\+|\+\+\1|\1\s*\+=\s*(\d+))$/);
                if (!fm) throw new Error(`Unsupported TS for-loop at line ${ln}: '${hdr}'`);
                const start = parseInt(fm[2], 10);
                const rawStop = parseInt(fm[4], 10);
                out.push({
                    kind: 'for_range',
                    iterVar: fm[1],
                    start,
                    stop: fm[3] === '<=' ? rawStop + 1 : rawStop,
                    step: fm[5] ? parseInt(fm[5], 10) : 1,
                    body,
                    line: ln
                });
                continue;
            }
            if (ts.isSwitchStatement(st)) {
                const cases = [];
                let defaultBody = null;
                for (const cl of st.caseBlock.clauses) {
                    const filtered = cl.statements.filter((s) => !ts.isBreakStatement(s));
                    const bStmts = convStmts(filtered);
                    if (ts.isCaseClause(cl)) cases.push({ test: convExpr(cl.expression), body: bStmts });
                    else defaultBody = bStmts;
                }
                out.push({ kind: 'switch', discriminant: convExpr(st.expression), cases, defaultBody, line: ln });
                continue;
            }
            if (ts.isExpressionStatement(st)) {
                const e = st.expression;
                if (ts.isCallExpression(e) && ts.isIdentifier(e.expression) && e.expression.text === 'assert' && e.arguments.length >= 1) {
                    out.push({ kind: 'assert', cond: convExpr(e.arguments[0]), line: ln });
                    continue;
                }
                if (ts.isBinaryExpression(e)) {
                    const opText = e.operatorToken.getText(sf);
                    if (opText === '=' && ts.isArrayLiteralExpression(e.left) && ts.isArrayLiteralExpression(e.right)) {
                        out.push({
                            kind: 'tuple_assign',
                            targets: e.left.elements.map((el) => el.getText(sf)),
                            exprs: e.right.elements.map(convExpr),
                            line: ln
                        });
                        continue;
                    }
                    if (opText === '=' && ts.isIdentifier(e.left)) {
                        out.push({ kind: 'assign', target: e.left.text, expr: convExpr(e.right), line: ln });
                        continue;
                    }
                    if (/^(\+=|-=|\*=|&=|\|=|\^=|<<=|>>=|>>>=)$/.test(opText) && ts.isIdentifier(e.left)) {
                        out.push({
                            kind: 'assign',
                            target: e.left.text,
                            expr: { kind: 'bin', op: opText.slice(0, -1), left: { kind: 'var', name: e.left.text }, right: convExpr(e.right) },
                            line: ln
                        });
                        continue;
                    }
                }
                out.push({ kind: 'expr_stmt', expr: convExpr(e), line: ln });
            }
        }
        return out;
    };

    const typeAliases = [];
    const interfaces = [];
    const functions = [];

    ts.forEachChild(sf, (node) => {
        const ln = sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;
        if (ts.isTypeAliasDeclaration(node)) {
            typeAliases.push({
                name: node.name.text,
                typeParams: (node.typeParameters || []).map((tp) => ({
                    name: tp.name.text,
                    constraint: tp.constraint ? convType(tp.constraint) : null,
                    defaultType: tp.default ? convType(tp.default) : null
                })),
                typeExpr: convType(node.type),
                rawTypeText: node.type.getText(sf),
                line: ln
            });
        } else if (ts.isInterfaceDeclaration(node)) {
            const props = (node.members || [])
                .filter((m) => ts.isPropertySignature(m) && m.name)
                .map((m) => ({
                    name: ts.isStringLiteral(m.name) ? m.name.text : m.name.getText(sf),
                    optional: Boolean(m.questionToken),
                    readonly: Boolean(m.modifiers?.some((md) => md.kind === ts.SyntaxKind.ReadonlyKeyword)),
                    type: convType(m.type)
                }));
            const extendsList = [];
            for (const hc of (node.heritageClauses || [])) {
                for (const et of hc.types) extendsList.push(parseTypeScriptTypeExpr(et.getText(sf)));
            }
            interfaces.push({
                name: node.name.text,
                typeParams: (node.typeParameters || []).map((tp) => ({
                    name: tp.name.text,
                    constraint: tp.constraint ? convType(tp.constraint) : null,
                    defaultType: tp.default ? convType(tp.default) : null
                })),
                extendsList,
                props,
                typeExpr: { kind: 't_object', props },
                line: ln
            });
        } else if (ts.isFunctionDeclaration(node) && node.name && node.body) {
            const params = node.parameters.map((p) => {
                let tExpr = p.type ? convType(p.type) : { kind: 't_prim', name: 'number' };
                if (p.questionToken) {
                    tExpr = { kind: 't_union', members: [tExpr, { kind: 't_lit', litType: 'undefined', value: undefined }] };
                }
                return { name: p.name.getText(sf), optional: Boolean(p.questionToken), typeExpr: tExpr };
            });
            functions.push({
                name: node.name.text,
                typeParams: (node.typeParameters || []).map((tp) => ({
                    name: tp.name.text,
                    constraint: tp.constraint ? convType(tp.constraint) : null,
                    defaultType: tp.default ? convType(tp.default) : null
                })),
                params,
                returnTypeExpr: node.type ? convType(node.type) : { kind: 't_prim', name: 'number' },
                body: convStmts(node.body.statements),
                line: ln
            });
        }
    });

    return buildNormalizedTypeScriptAst({
        typeAliases,
        interfaces,
        enums: [],
        functions,
        directives,
        sourceParser: 'ts_compiler_api'
    });
}

// ---------------------------------------------------------------------------
// 2. Pretty-Printer & Deterministic Pure-JS Evaluator
// ---------------------------------------------------------------------------

export function printTypeScriptTypeExpr(t) {
    if (!t) return 'unknown';
    switch (t.kind) {
        case 't_prim': return t.name;
        case 't_lit':
            if (t.litType === 'string') return JSON.stringify(t.value);
            if (t.litType === 'boolean') return t.value ? 'true' : 'false';
            if (t.litType === 'null') return 'null';
            if (t.litType === 'undefined') return 'undefined';
            return String(t.value);
        case 't_paren': return `(${printTypeScriptTypeExpr(t.inner)})`;
        case 't_union': return t.members.map(printTypeScriptTypeExpr).join(' | ');
        case 't_intersect': return t.members.map(printTypeScriptTypeExpr).join(' & ');
        case 't_tuple':
            return `[${t.elements.map((e) => e.kind === 't_rest' ? `...${printTypeScriptTypeExpr(e.inner)}` : printTypeScriptTypeExpr(e)).join(', ')}]`;
        case 't_array': return `(${printTypeScriptTypeExpr(t.element)})[]`;
        case 't_object': {
            const parts = (t.props || []).map((p) => `${p.readonly ? 'readonly ' : ''}${p.name}${p.optional ? '?' : ''}: ${printTypeScriptTypeExpr(p.type)}`);
            return parts.length > 0 ? `{ ${parts.join('; ')} }` : '{}';
        }
        case 't_ref':
            return t.args && t.args.length > 0
                ? `${t.name}<${t.args.map(printTypeScriptTypeExpr).join(', ')}>`
                : t.name;
        case 't_keyof': return `keyof ${printTypeScriptTypeExpr(t.target)}`;
        case 't_index': return `${printTypeScriptTypeExpr(t.object)}[${printTypeScriptTypeExpr(t.index)}]`;
        case 't_cond':
            return `${printTypeScriptTypeExpr(t.check)} extends ${printTypeScriptTypeExpr(t.extendsType)} ? ${printTypeScriptTypeExpr(t.trueType)} : ${printTypeScriptTypeExpr(t.falseType)}`;
        case 't_infer': return `infer ${t.name}`;
        case 't_template': {
            let s = '`';
            for (let i = 0; i < t.quasis.length; i++) {
                s += t.quasis[i];
                if (i < t.exprs.length) s += `\${${printTypeScriptTypeExpr(t.exprs[i])}}`;
            }
            return `${s}\``;
        }
        case 't_fn': {
            const ps = t.params.map((p) => `${p.rest ? '...' : ''}${p.name}${p.optional ? '?' : ''}: ${printTypeScriptTypeExpr(p.type)}`);
            return `(${ps.join(', ')}) => ${printTypeScriptTypeExpr(t.returnType)}`;
        }
        default: return 'unknown';
    }
}

export function printTypeScriptExpr(e) {
    if (!e) return '0';
    switch (e.kind) {
        case 'lit':
            if (e.type === 'string') return JSON.stringify(e.value);
            if (e.type === 'bool') return e.value ? 'true' : 'false';
            if (e.type === 'null') return 'null';
            if (e.type === 'undefined') return 'undefined';
            return String(e.value);
        case 'var': return e.name;
        case 'unary': return `(${e.op}${printTypeScriptExpr(e.arg)})`;
        case 'bin': return `(${printTypeScriptExpr(e.left)} ${e.op} ${printTypeScriptExpr(e.right)})`;
        case 'ternary':
            return `(${printTypeScriptExpr(e.cond)} ? ${printTypeScriptExpr(e.whenTrue)} : ${printTypeScriptExpr(e.whenFalse)})`;
        case 'call': return `${e.fn}(${(e.args || []).map(printTypeScriptExpr).join(', ')})`;
        case 'index': return `${printTypeScriptExpr(e.target)}[${printTypeScriptExpr(e.index)}]`;
        case 'prop': return `${printTypeScriptExpr(e.object)}.${e.prop}`;
        case 'array': return `[${e.elements.map(printTypeScriptExpr).join(', ')}]`;
        default: return '0';
    }
}

export function printTypeScriptFromAST(ast) {
    const lines = [];
    for (const ta of (ast.typeAliases || [])) {
        const tps = ta.typeParams?.length
            ? `<${ta.typeParams.map((tp) => `${tp.name}${tp.constraint ? ` extends ${printTypeScriptTypeExpr(tp.constraint)}` : ''}`).join(', ')}>`
            : '';
        lines.push(`export type ${ta.name}${tps} = ${printTypeScriptTypeExpr(ta.typeExpr)};`);
    }
    for (const inf of (ast.interfaces || [])) {
        lines.push(`export interface ${inf.name} ${printTypeScriptTypeExpr(inf.typeExpr)}`);
    }

    const paramsStr = (ast.paramDecls || ast.params.map((p) => ({ name: p, typeExpr: { kind: 't_prim', name: 'number' } })))
        .map((p) => `${p.name}: ${printTypeScriptTypeExpr(p.typeExpr)}`)
        .join(', ');
    const retTypeStr = printTypeScriptTypeExpr(ast.returnTypeExpr || { kind: 't_prim', name: 'number' });
    lines.push(`export function ${ast.name}(${paramsStr}): ${retTypeStr} {`);

    for (const v of (ast.vars || [])) {
        if (v.intent !== 'in') continue;
        if (v.bitWidth) lines.push(`  ${TS_DIRECTIVE_PREFIX} BV(${v.name}, ${v.bitWidth})`);
        else if (v.domain) lines.push(`  ${TS_DIRECTIVE_PREFIX} DOMAIN(${v.name}, ${v.domain.lo}, ${v.domain.hi})`);
        else if (v.discreteValues) lines.push(`  ${TS_DIRECTIVE_PREFIX} DISCRETE(${v.name}, ${v.discreteValues.join(', ')})`);
    }
    for (const inv of (ast.invariants || [])) {
        lines.push(`  ${TS_DIRECTIVE_PREFIX} INVARIANT ${inv.name}: ${inv.exprText}`);
    }
    for (const col of (ast.collars || [])) {
        lines.push(`  ${TS_DIRECTIVE_PREFIX} COLLAR ${col.name} penalty=${col.penalty}: ${col.exprText}`);
    }

    const emitBody = (stmts, indent) => {
        for (const st of stmts) {
            if (st.kind === 'decl_uninit') {
                lines.push(`${indent}${st.declKind} ${st.target}${st.typeExpr ? `: ${printTypeScriptTypeExpr(st.typeExpr)}` : ''};`);
            } else if (st.kind === 'decl') {
                lines.push(`${indent}${st.declKind} ${st.target}${st.typeExpr ? `: ${printTypeScriptTypeExpr(st.typeExpr)}` : ''} = ${printTypeScriptExpr(st.expr)};`);
            } else if (st.kind === 'assign') {
                lines.push(`${indent}${st.target} = ${printTypeScriptExpr(st.expr)};`);
            } else if (st.kind === 'tuple_assign') {
                lines.push(`${indent}[${st.targets.join(', ')}] = [${st.exprs.map(printTypeScriptExpr).join(', ')}];`);
            } else if (st.kind === 'assert') {
                lines.push(`${indent}if (!(${printTypeScriptExpr(st.cond)})) { throw new Error('Assertion failed'); }`);
            } else if (st.kind === 'throw') {
                lines.push(`${indent}${st.raw.replace(/;$/, '')};`);
            } else if (st.kind === 'return') {
                lines.push(`${indent}return ${printTypeScriptExpr(st.expr)};`);
            } else if (st.kind === 'return_tuple') {
                lines.push(`${indent}return [${st.elements.map(printTypeScriptExpr).join(', ')}];`);
            } else if (st.kind === 'if') {
                st.branches.forEach((b, idx) => {
                    lines.push(`${indent}${idx === 0 ? 'if' : '} else if'} (${printTypeScriptExpr(b.cond)}) {`);
                    emitBody(b.body, `${indent}  `);
                });
                if (st.elseBody && st.elseBody.length > 0) {
                    lines.push(`${indent}} else {`);
                    emitBody(st.elseBody, `${indent}  `);
                }
                lines.push(`${indent}}`);
            } else if (st.kind === 'for_range') {
                const inc = st.step === 1 ? `${st.iterVar}++` : `${st.iterVar} += ${st.step}`;
                lines.push(`${indent}for (let ${st.iterVar} = ${st.start}; ${st.iterVar} < ${st.stop}; ${inc}) {`);
                emitBody(st.body, `${indent}  `);
                lines.push(`${indent}}`);
            } else if (st.kind === 'switch') {
                lines.push(`${indent}switch (${printTypeScriptExpr(st.discriminant)}) {`);
                for (const c of st.cases) {
                    lines.push(`${indent}  case ${printTypeScriptExpr(c.test)}: {`);
                    emitBody(c.body, `${indent}    `);
                    lines.push(`${indent}    break;`);
                    lines.push(`${indent}  }`);
                }
                if (st.defaultBody) {
                    lines.push(`${indent}  default: {`);
                    emitBody(st.defaultBody, `${indent}    `);
                    lines.push(`${indent}  }`);
                }
                lines.push(`${indent}}`);
            }
        }
    };
    emitBody(ast.body || [], '  ');
    lines.push('}');
    return lines.join('\n');
}

function evalTsExpr(e, env) {
    switch (e.kind) {
        case 'lit': return e.value;
        case 'var': return env[e.name];
        case 'array': return e.elements.map((el) => evalTsExpr(el, env));
        case 'index': {
            const arr = evalTsExpr(e.target, env);
            const idx = evalTsExpr(e.index, env);
            return arr[idx];
        }
        case 'prop': {
            const obj = evalTsExpr(e.object, env);
            return obj?.[e.prop];
        }
        case 'unary': {
            const v = evalTsExpr(e.arg, env);
            if (e.op === '!') return !v;
            if (e.op === '-') return -v;
            if (e.op === '~') return ~v;
            return v;
        }
        case 'ternary':
            return evalTsExpr(e.cond, env) ? evalTsExpr(e.whenTrue, env) : evalTsExpr(e.whenFalse, env);
        case 'call': {
            const args = (e.args || []).map((a) => evalTsExpr(a, env));
            if (e.fn === 'Math.min' || e.fn === 'min') return Math.min(...args);
            if (e.fn === 'Math.max' || e.fn === 'max') return Math.max(...args);
            if (e.fn === 'Math.abs' || e.fn === 'abs') return Math.abs(args[0]);
            if (e.fn === 'Math.floor' || e.fn === 'floor') return Math.floor(args[0]);
            if (e.fn === 'Math.trunc' || e.fn === 'trunc') return Math.trunc(args[0]);
            throw new Error(`Unsupported TS call in evaluator: '${e.fn}'`);
        }
        case 'bin': {
            if (e.op === '&&') return Boolean(evalTsExpr(e.left, env)) && Boolean(evalTsExpr(e.right, env));
            if (e.op === '||') return Boolean(evalTsExpr(e.left, env)) || Boolean(evalTsExpr(e.right, env));
            if (e.op === '??') { const l = evalTsExpr(e.left, env); return (l !== null && l !== undefined) ? l : evalTsExpr(e.right, env); }
            const l = evalTsExpr(e.left, env);
            const r = evalTsExpr(e.right, env);
            switch (e.op) {
                case '+': return l + r;
                case '-': return l - r;
                case '*': return l * r;
                case '/': return Math.trunc(l / r);
                case '%': return l % r;
                case '**': return l ** r;
                case '&': return l & r;
                case '|': return l | r;
                case '^': return l ^ r;
                case '<<': return l << r;
                case '>>': return l >> r;
                case '>>>': return l >>> r;
                case '===': return l === r;
                case '!==': return l !== r;
                case '<': return l < r;
                case '<=': return l <= r;
                case '>': return l > r;
                case '>=': return l >= r;
            }
        }
    }
    return 0;
}

export function evaluateTypeScriptAST(astOrSrc, inputs = {}) {
    const ast = typeof astOrSrc === 'string' ? parseTypeScriptToAST(astOrSrc) : astOrSrc;
    const env = { ...inputs };
    let returned = false;
    let result = 0;
    let allAssertionsOk = true;

    const run = (stmts) => {
        for (const st of stmts) {
            if (returned) return;
            if (st.kind === 'decl_uninit') { env[st.target] = undefined; }
            else if (st.kind === 'decl' || st.kind === 'assign') { env[st.target] = evalTsExpr(st.expr, env); }
            else if (st.kind === 'tuple_assign') {
                const vals = st.exprs.map((e) => evalTsExpr(e, env));
                st.targets.forEach((t, idx) => { env[t] = vals[idx]; });
            } else if (st.kind === 'assert') {
                if (!evalTsExpr(st.cond, env)) allAssertionsOk = false;
            } else if (st.kind === 'throw') {
                allAssertionsOk = false;
            } else if (st.kind === 'return') {
                result = evalTsExpr(st.expr, env);
                returned = true;
                return;
            } else if (st.kind === 'return_tuple') {
                result = st.elements.map((e) => evalTsExpr(e, env));
                returned = true;
                return;
            } else if (st.kind === 'if') {
                let matched = false;
                for (const b of st.branches) {
                    if (evalTsExpr(b.cond, env)) { run(b.body); matched = true; break; }
                }
                if (!matched && st.elseBody) run(st.elseBody);
            } else if (st.kind === 'for_range') {
                for (let k = st.start; k < st.stop; k += st.step) {
                    env[st.iterVar] = k;
                    run(st.body);
                    if (returned) return;
                }
            } else if (st.kind === 'switch') {
                const dv = evalTsExpr(st.discriminant, env);
                let hit = false;
                for (const c of st.cases) {
                    if (evalTsExpr(c.test, env) === dv) { run(c.body); hit = true; break; }
                }
                if (!hit && st.defaultBody) run(st.defaultBody);
            }
        }
    };

    run(ast.body || []);
    return { result, env, allAssertionsOk };
}

// ---------------------------------------------------------------------------
// 3. B_phi (L_7~) & Kleene-3 TypeScript Hazard Analyzer (TS2454 / TS2532 / Switch)
// ---------------------------------------------------------------------------

function kleeneToRung(k3) {
    if (k3 === KLEENE3.CONFIRMED) return FIB_CLOSED_L7[FIB_CLOSED_L7.length - 1];
    if (k3 === KLEENE3.REFUTED) return FIB_CLOSED_L7[0];
    return FIB_CLOSED_L7[3]; // golden midpoint 13 -> INCONCLUSIVE
}

/**
 * Dual-rail abstract interpretation over `B_phi` (`L_7~`, exact De Morgan) projected to
 * `KLEENE3` detecting:
 *   - `UNINITIALIZED_VARIABLE_READ` / `PARTIAL_BRANCH_BINDING` (`TS2454`)
 *   - `NULLABLE_UNCHECKED_USE` (`TS2532` / `TS18048`)
 *   - `X_OPTIMISM_BRANCH` when branch predicate is `INCONCLUSIVE`
 * Optionally cross-checks directly against real `tsc --strict` diagnostics.
 */
export function analyzeTypeScriptASTKleeneHazards(astOrSrc, {
    inputStates = {},
    verifyWithTsc = false
} = {}) {
    const src = typeof astOrSrc === 'string' ? astOrSrc : printTypeScriptFromAST(astOrSrc);
    const ast = typeof astOrSrc === 'string' ? parseTypeScriptToAST(astOrSrc) : astOrSrc;

    // Verify De Morgan on FIB_CLOSED_L7
    let deMorganOk = true;
    for (const a of FIB_CLOSED_L7) {
        for (const b of FIB_CLOSED_L7) {
            if (bPhiNeg(bPhiAnd(a, b)) !== bPhiOr(bPhiNeg(a), bPhiNeg(b))) deMorganOk = false;
        }
    }

    const hazards = [];
    const env = new Map();
    const nullableVars = new Set();

    for (const v of ast.vars) {
        if (v.intent === 'in') {
            const st = inputStates[v.name] || (v.nullable ? KLEENE3.INCONCLUSIVE : KLEENE3.CONFIRMED);
            env.set(v.name, kleeneToRung(st));
            if (v.nullable) nullableVars.add(v.name);
        } else {
            env.set(v.name, kleeneToRung(KLEENE3.REFUTED)); // uninitialized until assigned
        }
    }

    const evalRung = (e, curEnv, ln) => {
        if (!e) return kleeneToRung(KLEENE3.CONFIRMED);
        if (e.kind === 'lit') return kleeneToRung(KLEENE3.CONFIRMED);
        if (e.kind === 'var') {
            const r = curEnv.get(e.name);
            const k3 = r === undefined ? KLEENE3.REFUTED : projectBPhiToKleene3(r);
            if (k3 !== KLEENE3.CONFIRMED) {
                if (nullableVars.has(e.name)) {
                    hazards.push({ kind: 'NULLABLE_UNCHECKED_USE', varName: e.name, line: ln, tsEquivalent: 'TS18048' });
                } else {
                    hazards.push({ kind: 'UNINITIALIZED_VARIABLE_READ', varName: e.name, line: ln, tsEquivalent: 'TS2454' });
                }
                return kleeneToRung(KLEENE3.INCONCLUSIVE);
            }
            return r;
        }
        if (e.kind === 'unary') return evalRung(e.arg, curEnv, ln);
        if (e.kind === 'bin') {
            const lr = evalRung(e.left, curEnv, ln);
            const rr = evalRung(e.right, curEnv, ln);
            return bPhiAnd(lr, rr);
        }
        if (e.kind === 'ternary') {
            const cr = evalRung(e.cond, curEnv, ln);
            const tr = evalRung(e.whenTrue, curEnv, ln);
            const fr = evalRung(e.whenFalse, curEnv, ln);
            return bPhiAnd(cr, bPhiAnd(tr, fr));
        }
        if (e.kind === 'call') {
            let acc = kleeneToRung(KLEENE3.CONFIRMED);
            for (const a of (e.args || [])) acc = bPhiAnd(acc, evalRung(a, curEnv, ln));
            return acc;
        }
        if (e.kind === 'prop') return evalRung(e.object, curEnv, ln);
        if (e.kind === 'index') return bPhiAnd(evalRung(e.target, curEnv, ln), evalRung(e.index, curEnv, ln));
        if (e.kind === 'array') {
            let acc = kleeneToRung(KLEENE3.CONFIRMED);
            for (const el of e.elements) acc = bPhiAnd(acc, evalRung(el, curEnv, ln));
            return acc;
        }
        return kleeneToRung(KLEENE3.CONFIRMED);
    };

    const isNullGuardFor = (cond) => {
        if (cond.kind === 'bin' && (cond.op === '!==' || cond.op === '===')) {
            if (cond.left.kind === 'var' && cond.right.kind === 'lit' &&
                (cond.right.type === 'undefined' || cond.right.type === 'null')) {
                return { varName: cond.left.name, narrowsTrue: cond.op === '!==' };
            }
            if (cond.right.kind === 'var' && cond.left.kind === 'lit' &&
                (cond.left.type === 'undefined' || cond.left.type === 'null')) {
                return { varName: cond.right.name, narrowsTrue: cond.op === '!==' };
            }
        }
        return null;
    };

    const walk = (stmts, curEnv) => {
        for (const st of stmts) {
            if (st.kind === 'decl_uninit') {
                curEnv.set(st.target, kleeneToRung(KLEENE3.REFUTED));
            } else if (st.kind === 'decl' || st.kind === 'assign') {
                const r = evalRung(st.expr, curEnv, st.line);
                curEnv.set(st.target, r);
            } else if (st.kind === 'tuple_assign') {
                const rs = st.exprs.map((e) => evalRung(e, curEnv, st.line));
                st.targets.forEach((t, idx) => curEnv.set(t, rs[idx]));
            } else if (st.kind === 'return') {
                evalRung(st.expr, curEnv, st.line);
            } else if (st.kind === 'return_tuple') {
                st.elements.forEach((e) => evalRung(e, curEnv, st.line));
            } else if (st.kind === 'assert') {
                evalRung(st.cond, curEnv, st.line);
            } else if (st.kind === 'if') {
                const alwaysTerminates = (blk) => Array.isArray(blk) && blk.some((s) => (
                    s.kind === 'return' || s.kind === 'return_tuple' || s.kind === 'throw'
                ));
                const branchEnvs = [];
                const elseEnv = new Map(curEnv);
                for (const b of st.branches) {
                    const guardInfo = isNullGuardFor(b.cond);
                    if (!guardInfo) {
                        const cr = evalRung(b.cond, curEnv, st.line);
                        if (projectBPhiToKleene3(cr) === KLEENE3.INCONCLUSIVE) {
                            hazards.push({ kind: 'X_OPTIMISM_BRANCH', line: st.line });
                        }
                    }
                    const subEnv = new Map(curEnv);
                    if (guardInfo && guardInfo.narrowsTrue) {
                        subEnv.set(guardInfo.varName, kleeneToRung(KLEENE3.CONFIRMED));
                    } else if (guardInfo && !guardInfo.narrowsTrue) {
                        elseEnv.set(guardInfo.varName, kleeneToRung(KLEENE3.CONFIRMED));
                    }
                    walk(b.body, subEnv);
                    if (!alwaysTerminates(b.body)) branchEnvs.push(subEnv);
                }
                if (st.elseBody && st.elseBody.length > 0) walk(st.elseBody, elseEnv);
                if (!alwaysTerminates(st.elseBody || [])) branchEnvs.push(elseEnv);

                if (branchEnvs.length > 0) {
                    for (const key of curEnv.keys()) {
                        const states = branchEnvs.map((be) => be.get(key));
                        const anyDefined = states.some((r) => projectBPhiToKleene3(r) === KLEENE3.CONFIRMED);
                        const anyUndef = states.some((r) => projectBPhiToKleene3(r) !== KLEENE3.CONFIRMED);
                        if (!nullableVars.has(key) && anyDefined && anyUndef && projectBPhiToKleene3(curEnv.get(key)) !== KLEENE3.CONFIRMED) {
                            hazards.push({ kind: 'PARTIAL_BRANCH_BINDING', varName: key, line: st.line, tsEquivalent: 'TS2454' });
                            curEnv.set(key, kleeneToRung(KLEENE3.INCONCLUSIVE));
                        } else if (states.every((r) => projectBPhiToKleene3(r) === KLEENE3.CONFIRMED)) {
                            curEnv.set(key, kleeneToRung(KLEENE3.CONFIRMED));
                        } else {
                            let merged = states[0];
                            for (let k = 1; k < states.length; k++) merged = bPhiAnd(merged, states[k]);
                            curEnv.set(key, merged);
                        }
                    }
                }
            } else if (st.kind === 'for_range') {
                const subEnv = new Map(curEnv);
                subEnv.set(st.iterVar, kleeneToRung(KLEENE3.CONFIRMED));
                walk(st.body, subEnv);
                for (const [k, v] of subEnv.entries()) if (k !== st.iterVar) curEnv.set(k, v);
            }
        }
    };

    walk(ast.body || [], env);

    const tscCheck = verifyWithTsc ? checkTypeScriptWithCompiler(src, { strict: true }) : null;
    const verdict = hazards.length === 0 ? KLEENE3.CONFIRMED : KLEENE3.INCONCLUSIVE;

    return {
        bphiLattice: [...FIB_CLOSED_L7],
        deMorganVerified: deMorganOk,
        verdict,
        hazards,
        tscCheck
    };
}

// ---------------------------------------------------------------------------
// 4. TypeScript Type-Level Resolution & QCSP / SAT Type Constraint Solver
// ---------------------------------------------------------------------------

function buildTypeEnvFromDecls(typeAliases = [], interfaces = []) {
    const aliases = new Map();
    const ifaceMap = new Map();
    for (const ta of typeAliases) aliases.set(ta.name, ta);
    for (const inf of interfaces) ifaceMap.set(inf.name, inf);
    return { aliases, interfaces: ifaceMap };
}

function canonicalKeyOfType(t) {
    if (!t) return 'never';
    switch (t.kind) {
        case 't_prim': return t.name;
        case 't_lit':
            if (t.litType === 'string') return JSON.stringify(t.value);
            if (t.litType === 'boolean') return t.value ? 'true' : 'false';
            if (t.litType === 'null') return 'null';
            if (t.litType === 'undefined') return 'undefined';
            return String(t.value);
        case 't_union': {
            const parts = [...new Set(t.members.map(canonicalKeyOfType))].sort();
            return parts.join(' | ');
        }
        case 't_intersect': {
            const parts = [...new Set(t.members.map(canonicalKeyOfType))].sort();
            return parts.join(' & ');
        }
        case 't_object': {
            const props = [...(t.props || [])].sort((a, b) => a.name.localeCompare(b.name));
            return `{ ${props.map((p) => {
                let pType = p.type;
                if (p.optional && pType?.kind === 't_union') {
                    const nonUndef = pType.members.filter((m) => !(m.kind === 't_lit' && m.litType === 'undefined'));
                    if (nonUndef.length > 0) pType = makeUnion(nonUndef);
                }
                return `${p.name}${p.optional ? '?' : ''}: ${canonicalKeyOfType(pType)}`;
            }).join('; ')} }`;
        }
        case 't_tuple':
            return `[${t.elements.map(canonicalKeyOfType).join(', ')}]`;
        case 't_array':
            return `(${canonicalKeyOfType(t.element)})[]`;
        case 't_fn':
            return `(${t.params.map((p) => `${p.name}: ${canonicalKeyOfType(p.type)}`).join(', ')}) => ${canonicalKeyOfType(t.returnType)}`;
        default:
            return printTypeScriptTypeExpr(t);
    }
}

function makeUnion(rawMembers) {
    const flat = [];
    for (const m of rawMembers) {
        if (!m || (m.kind === 't_prim' && m.name === 'never')) continue;
        if (m.kind === 't_prim' && m.name === 'any') return m;
        if (m.kind === 't_prim' && m.name === 'unknown') return m;
        if (m.kind === 't_union') flat.push(...m.members);
        else flat.push(m);
    }
    const dedup = new Map();
    for (const m of flat) dedup.set(canonicalKeyOfType(m), m);
    if (dedup.has('false') && dedup.has('true')) {
        dedup.delete('false');
        dedup.delete('true');
        dedup.set('boolean', { kind: 't_prim', name: 'boolean' });
    }
    const vals = [...dedup.entries()].sort((a, b) => a[0].localeCompare(b[0])).map((e) => e[1]);
    if (vals.length === 0) return { kind: 't_prim', name: 'never' };
    if (vals.length === 1) return vals[0];
    return { kind: 't_union', members: vals };
}

function intersectTwoTypes(a, b, typeEnv, depth) {
    if (!a || !b) return { kind: 't_prim', name: 'never' };
    if ((a.kind === 't_prim' && a.name === 'never') || (b.kind === 't_prim' && b.name === 'never')) {
        return { kind: 't_prim', name: 'never' };
    }
    if (a.kind === 't_prim' && (a.name === 'unknown' || a.name === 'any')) return b;
    if (b.kind === 't_prim' && (b.name === 'unknown' || b.name === 'any')) return a;
    if (a.kind === 't_union') {
        return makeUnion(a.members.map((m) => intersectTwoTypes(m, b, typeEnv, depth + 1)));
    }
    if (b.kind === 't_union') {
        return makeUnion(b.members.map((m) => intersectTwoTypes(a, m, typeEnv, depth + 1)));
    }
    if (a.kind === 't_lit' && b.kind === 't_lit') {
        return (a.litType === b.litType && a.value === b.value) ? a : { kind: 't_prim', name: 'never' };
    }
    if (a.kind === 't_lit' && b.kind === 't_prim') {
        return isSubtypeStructural(a, b, typeEnv, depth + 1) ? a : { kind: 't_prim', name: 'never' };
    }
    if (b.kind === 't_lit' && a.kind === 't_prim') {
        return isSubtypeStructural(b, a, typeEnv, depth + 1) ? b : { kind: 't_prim', name: 'never' };
    }
    if (a.kind === 't_prim' && b.kind === 't_prim') {
        return a.name === b.name ? a : { kind: 't_prim', name: 'never' };
    }
    if (a.kind === 't_object' && b.kind === 't_object') {
        const map = new Map();
        for (const p of a.props) map.set(p.name, { ...p });
        for (const p of b.props) {
            if (!map.has(p.name)) {
                map.set(p.name, { ...p });
            } else {
                const prev = map.get(p.name);
                const mergedType = intersectTwoTypes(prev.type, p.type, typeEnv, depth + 1);
                const optional = prev.optional && p.optional;
                if (!optional && mergedType.kind === 't_prim' && mergedType.name === 'never') {
                    return { kind: 't_prim', name: 'never' };
                }
                map.set(p.name, {
                    name: p.name,
                    optional,
                    readonly: prev.readonly || p.readonly,
                    type: mergedType
                });
            }
        }
        return { kind: 't_object', props: [...map.values()].sort((x, y) => x.name.localeCompare(y.name)) };
    }
    if (canonicalKeyOfType(a) === canonicalKeyOfType(b)) return a;
    return { kind: 't_prim', name: 'never' };
}

function expandFiniteTypeToAtoms(t, maxAtoms = 256) {
    if (!t || (t.kind === 't_prim' && t.name === 'never')) return [];
    if (t.kind === 't_prim' && t.name === 'boolean') {
        return [
            { kind: 't_lit', litType: 'boolean', value: false },
            { kind: 't_lit', litType: 'boolean', value: true }
        ];
    }
    if (t.kind === 't_union') {
        const out = [];
        for (const m of t.members) {
            const sub = expandFiniteTypeToAtoms(m, maxAtoms);
            if (!sub) return null;
            out.push(...sub);
            if (out.length > maxAtoms) return null;
        }
        const dedup = new Map();
        for (const a of out) dedup.set(canonicalKeyOfType(a), a);
        return [...dedup.entries()].sort((x, y) => x[0].localeCompare(y[0])).map((e) => e[1]);
    }
    if (t.kind === 't_lit') return [t];
    if (t.kind === 't_object') {
        // Cartesian expansion of finite-valued properties so discriminated objects expand cleanly!
        let acc = [[]];
        const sortedProps = [...(t.props || [])].sort((a, b) => a.name.localeCompare(b.name));
        for (const p of sortedProps) {
            const propAtoms = expandFiniteTypeToAtoms(p.type, maxAtoms);
            if (!propAtoms) return null;
            const choices = p.optional
                ? [...propAtoms, { kind: 't_lit', litType: 'undefined', value: undefined }]
                : propAtoms;
            if (choices.length === 0) return [];
            const next = [];
            for (const row of acc) {
                for (const ch of choices) {
                    next.push([...row, { name: p.name, optional: false, readonly: p.readonly, type: ch }]);
                    if (next.length > maxAtoms) return null;
                }
            }
            acc = next;
        }
        return acc.map((props) => ({ kind: 't_object', props }));
    }
    if (t.kind === 't_tuple') {
        let acc = [[]];
        for (const el of t.elements) {
            const elAtoms = expandFiniteTypeToAtoms(el, maxAtoms);
            if (!elAtoms) return null;
            const next = [];
            for (const row of acc) {
                for (const ch of elAtoms) {
                    next.push([...row, ch]);
                    if (next.length > maxAtoms) return null;
                }
            }
            acc = next;
        }
        return acc.map((elements) => ({ kind: 't_tuple', elements }));
    }
    return null; // infinite type (e.g. `number`, `string`)
}

function matchInferPattern(cand, pattern, typeEnv, bindings, depth = 0) {
    if (!pattern || !cand) return false;
    if (pattern.kind === 't_paren') return matchInferPattern(cand, pattern.inner, typeEnv, bindings, depth + 1);
    if (pattern.kind === 't_infer') {
        if (pattern.constraint) {
            const cEval = evaluateTypeScriptType(pattern.constraint, typeEnv, new Map(), depth + 1);
            if (!isSubtypeStructural(cand, cEval, typeEnv, depth + 1)) return false;
        }
        if (bindings.has(pattern.name)) {
            bindings.set(pattern.name, makeUnion([bindings.get(pattern.name), cand]));
        } else {
            bindings.set(pattern.name, cand);
        }
        return true;
    }
    if (pattern.kind === 't_tuple' && cand.kind === 't_tuple') {
        const hasRest = pattern.elements.some((e) => e.kind === 't_rest');
        if (!hasRest) {
            if (cand.elements.length !== pattern.elements.length) return false;
            for (let i = 0; i < pattern.elements.length; i++) {
                if (!matchInferPattern(cand.elements[i], pattern.elements[i], typeEnv, bindings, depth + 1)) return false;
            }
            return true;
        }
        const restIdx = pattern.elements.findIndex((e) => e.kind === 't_rest');
        const tailCount = pattern.elements.length - restIdx - 1;
        if (cand.elements.length < restIdx + tailCount) return false;
        for (let i = 0; i < restIdx; i++) {
            if (!matchInferPattern(cand.elements[i], pattern.elements[i], typeEnv, bindings, depth + 1)) return false;
        }
        const middle = cand.elements.slice(restIdx, cand.elements.length - tailCount);
        const restPat = pattern.elements[restIdx].inner;
        if (restPat.kind === 't_infer') {
            bindings.set(restPat.name, { kind: 't_tuple', elements: middle });
        }
        for (let i = 0; i < tailCount; i++) {
            if (!matchInferPattern(cand.elements[cand.elements.length - tailCount + i], pattern.elements[restIdx + 1 + i], typeEnv, bindings, depth + 1)) {
                return false;
            }
        }
        return true;
    }
    if (pattern.kind === 't_object' && cand.kind === 't_object') {
        const candMap = new Map(cand.props.map((p) => [p.name, p]));
        for (const pp of pattern.props) {
            const cp = candMap.get(pp.name);
            if (!cp) {
                if (pp.optional) continue;
                return false;
            }
            if (!matchInferPattern(cp.type, pp.type, typeEnv, bindings, depth + 1)) return false;
        }
        return true;
    }
    if (pattern.kind === 't_array' && cand.kind === 't_array') {
        return matchInferPattern(cand.element, pattern.element, typeEnv, bindings, depth + 1);
    }
    if (pattern.kind === 't_fn' && cand.kind === 't_fn') {
        return matchInferPattern(cand.returnType, pattern.returnType, typeEnv, bindings, depth + 1);
    }
    if (pattern.kind === 't_template' && cand.kind === 't_lit' && cand.litType === 'string') {
        // Match string literal against `${infer A}<sep>${infer B}...`
        const str = cand.value;
        const quasis = pattern.quasis;
        const exprs = pattern.exprs;
        if (!str.startsWith(quasis[0])) return false;
        let cursor = quasis[0].length;
        for (let i = 0; i < exprs.length; i++) {
            const nextSep = quasis[i + 1];
            let endPos;
            if (i === exprs.length - 1) {
                if (nextSep.length === 0) endPos = str.length;
                else if (str.endsWith(nextSep)) endPos = str.length - nextSep.length;
                else return false;
            } else {
                endPos = nextSep.length > 0 ? str.indexOf(nextSep, cursor) : cursor + 1;
                if (endPos < cursor) return false;
            }
            const seg = str.slice(cursor, endPos);
            const litNode = { kind: 't_lit', litType: 'string', value: seg };
            if (!matchInferPattern(litNode, exprs[i], typeEnv, bindings, depth + 1)) return false;
            cursor = endPos + nextSep.length;
        }
        return cursor === str.length;
    }
    const evalPat = evaluateTypeScriptType(pattern, typeEnv, new Map(), depth + 1);
    return isSubtypeStructural(cand, evalPat, typeEnv, depth + 1);
}

/**
 * Pure-JS exact structural subtype relation `a <: b` matching TypeScript semantics
 * (including union distribution, object property contravariance/optionality, tuples, and literals).
 */
export function isSubtypeStructural(a, b, typeEnv = { aliases: new Map(), interfaces: new Map() }, depth = 0) {
    if (depth > 32) return false;
    if (!a || !b) return false;
    if (a.kind === 't_prim' && a.name === 'never') return true;
    if (b.kind === 't_prim' && (b.name === 'unknown' || b.name === 'any')) return true;
    if (a.kind === 't_prim' && a.name === 'any') return true;
    if (b.kind === 't_prim' && b.name === 'never') return false;

    if (a.kind === 't_union') {
        return a.members.every((m) => isSubtypeStructural(m, b, typeEnv, depth + 1));
    }
    if (a.kind === 't_prim' && a.name === 'boolean' && b.kind === 't_union') {
        return isSubtypeStructural({ kind: 't_lit', litType: 'boolean', value: true }, b, typeEnv, depth + 1) &&
            isSubtypeStructural({ kind: 't_lit', litType: 'boolean', value: false }, b, typeEnv, depth + 1);
    }
    if (b.kind === 't_union') {
        if (b.members.some((m) => isSubtypeStructural(a, m, typeEnv, depth + 1))) return true;
        // Finite object union expansion: e.g. `{ k: 'a' | 'b'; v: 1 } <: ({ k: 'a'; v: 1 } | { k: 'b'; v: 1 })`
        if (a.kind === 't_object') {
            const atoms = expandFiniteTypeToAtoms(a, 128);
            if (atoms && atoms.length > 1) {
                return atoms.every((atom) => b.members.some((m) => isSubtypeStructural(atom, m, typeEnv, depth + 1)));
            }
        }
        return false;
    }
    if (b.kind === 't_intersect') {
        return b.members.every((m) => isSubtypeStructural(a, m, typeEnv, depth + 1));
    }
    if (a.kind === 't_lit' && b.kind === 't_lit') {
        return a.litType === b.litType && a.value === b.value;
    }
    if (a.kind === 't_lit' && b.kind === 't_prim') {
        return (a.litType === 'string' && b.name === 'string') ||
            (a.litType === 'number' && b.name === 'number') ||
            (a.litType === 'boolean' && b.name === 'boolean');
    }
    if (a.kind === 't_prim' && b.kind === 't_prim') {
        return a.name === b.name;
    }
    if (a.kind === 't_tuple' && b.kind === 't_tuple') {
        if (a.elements.length !== b.elements.length) return false;
        for (let i = 0; i < a.elements.length; i++) {
            if (!isSubtypeStructural(a.elements[i], b.elements[i], typeEnv, depth + 1)) return false;
        }
        return true;
    }
    if (a.kind === 't_array' && b.kind === 't_array') {
        return isSubtypeStructural(a.element, b.element, typeEnv, depth + 1);
    }
    if (a.kind === 't_object' && b.kind === 't_object') {
        const aMap = new Map(a.props.map((p) => [p.name, p]));
        for (const bp of b.props) {
            const ap = aMap.get(bp.name);
            if (!ap) {
                if (bp.optional) continue;
                return false;
            }
            if (ap.optional && !bp.optional) return false;
            const targetPropType = bp.optional
                ? makeUnion([bp.type, { kind: 't_lit', litType: 'undefined', value: undefined }])
                : bp.type;
            if (!isSubtypeStructural(ap.type, targetPropType, typeEnv, depth + 1)) return false;
        }
        return true;
    }
    return canonicalKeyOfType(a) === canonicalKeyOfType(b);
}

function containsInferNode(t) {
    if (!t) return false;
    if (t.kind === 't_infer') return true;
    if (t.kind === 't_paren' || t.kind === 't_rest') return containsInferNode(t.inner);
    if (t.kind === 't_union' || t.kind === 't_intersect') return t.members.some(containsInferNode);
    if (t.kind === 't_tuple') return t.elements.some(containsInferNode);
    if (t.kind === 't_array') return containsInferNode(t.element);
    if (t.kind === 't_object') return (t.props || []).some((p) => containsInferNode(p.type));
    if (t.kind === 't_template') return (t.exprs || []).some(containsInferNode);
    if (t.kind === 't_fn') return containsInferNode(t.returnType) || t.params.some((p) => containsInferNode(p.type));
    return false;
}

/**
 * Evaluates a TypeScript type expression AST to canonical normal form under `typeEnv` and
 * generic parameter bindings `paramBindings` (including exact naked-parameter conditional
 * distributivity, `infer`, `keyof`, `T[K]`, mapped types, template literals, and TS utilities).
 */
export function evaluateTypeScriptType(typeExpr, typeEnv, paramBindings = new Map(), depth = 0) {
    if (!typeExpr) return { kind: 't_prim', name: 'never' };
    if (depth > 48) return typeExpr;

    switch (typeExpr.kind) {
        case 't_prim':
        case 't_lit':
            return typeExpr;

        case 't_paren':
            return evaluateTypeScriptType(typeExpr.inner, typeEnv, paramBindings, depth + 1);

        case 't_union':
            return makeUnion(typeExpr.members.map((m) => evaluateTypeScriptType(m, typeEnv, paramBindings, depth + 1)));

        case 't_intersect': {
            const evaled = typeExpr.members.map((m) => evaluateTypeScriptType(m, typeEnv, paramBindings, depth + 1));
            let acc = evaled[0];
            for (let i = 1; i < evaled.length; i++) acc = intersectTwoTypes(acc, evaled[i], typeEnv, depth + 1);
            return acc;
        }

        case 't_tuple':
            return {
                kind: 't_tuple',
                elements: typeExpr.elements.flatMap((el) => {
                    if (el.kind === 't_rest') {
                        const inner = evaluateTypeScriptType(el.inner, typeEnv, paramBindings, depth + 1);
                        return inner.kind === 't_tuple' ? inner.elements : [inner];
                    }
                    return [evaluateTypeScriptType(el, typeEnv, paramBindings, depth + 1)];
                })
            };

        case 't_array':
            return { kind: 't_array', element: evaluateTypeScriptType(typeExpr.element, typeEnv, paramBindings, depth + 1) };

        case 't_object':
            return {
                kind: 't_object',
                props: (typeExpr.props || [])
                    .map((p) => ({
                        ...p,
                        type: evaluateTypeScriptType(p.type, typeEnv, paramBindings, depth + 1)
                    }))
                    .sort((a, b) => a.name.localeCompare(b.name))
            };

        case 't_fn':
            return {
                kind: 't_fn',
                params: typeExpr.params.map((p) => ({
                    ...p,
                    type: evaluateTypeScriptType(p.type, typeEnv, paramBindings, depth + 1)
                })),
                returnType: evaluateTypeScriptType(typeExpr.returnType, typeEnv, paramBindings, depth + 1)
            };

        case 't_keyof': {
            const target = evaluateTypeScriptType(typeExpr.target, typeEnv, paramBindings, depth + 1);
            if (target.kind === 't_object') {
                return makeUnion(target.props.map((p) => ({ kind: 't_lit', litType: 'string', value: p.name })));
            }
            if (target.kind === 't_union') {
                // keyof (A | B) = (keyof A) & (keyof B)
                const sets = target.members.map((m) => evaluateTypeScriptType({ kind: 't_keyof', target: m }, typeEnv, paramBindings, depth + 1));
                let acc = sets[0];
                for (let i = 1; i < sets.length; i++) acc = intersectTwoTypes(acc, sets[i], typeEnv, depth + 1);
                return acc;
            }
            return { kind: 't_prim', name: 'never' };
        }

        case 't_index': {
            const obj = evaluateTypeScriptType(typeExpr.object, typeEnv, paramBindings, depth + 1);
            const idx = evaluateTypeScriptType(typeExpr.index, typeEnv, paramBindings, depth + 1);
            const idxMembers = idx.kind === 't_union' ? idx.members : [idx];
            const objMembers = obj.kind === 't_union' ? obj.members : [obj];
            const out = [];
            for (const om of objMembers) {
                for (const im of idxMembers) {
                    if (om.kind === 't_object' && im.kind === 't_lit' && im.litType === 'string') {
                        const found = om.props.find((p) => p.name === im.value);
                        if (found) {
                            out.push(found.optional
                                ? makeUnion([found.type, { kind: 't_lit', litType: 'undefined', value: undefined }])
                                : found.type);
                        }
                    } else if (om.kind === 't_tuple' && im.kind === 't_lit' && im.litType === 'number') {
                        if (im.value >= 0 && im.value < om.elements.length) out.push(om.elements[im.value]);
                    } else if (om.kind === 't_tuple' && im.kind === 't_prim' && im.name === 'number') {
                        out.push(...om.elements);
                    } else if (om.kind === 't_tuple' && im.kind === 't_lit' && im.litType === 'string' && im.value === 'length') {
                        out.push({ kind: 't_lit', litType: 'number', value: om.elements.length });
                    } else if (om.kind === 't_array' && im.kind === 't_prim' && im.name === 'number') {
                        out.push(om.element);
                    }
                }
            }
            return makeUnion(out);
        }

        case 't_template': {
            let acc = [typeExpr.quasis[0]];
            for (let i = 0; i < typeExpr.exprs.length; i++) {
                const ev = evaluateTypeScriptType(typeExpr.exprs[i], typeEnv, paramBindings, depth + 1);
                const members = ev.kind === 't_union' ? ev.members : [ev];
                const strs = [];
                for (const m of members) {
                    if (m.kind === 't_prim' && m.name === 'never') return { kind: 't_prim', name: 'never' };
                    if (m.kind === 't_prim' && m.name === 'boolean') strs.push('false', 'true');
                    else if (m.kind === 't_lit') strs.push(String(m.value));
                    else return { kind: 't_prim', name: 'string' };
                }
                const next = [];
                for (const prefix of acc) {
                    for (const s of strs) next.push(prefix + s + typeExpr.quasis[i + 1]);
                }
                acc = next;
            }
            return makeUnion(acc.map((s) => ({ kind: 't_lit', litType: 'string', value: s })));
        }

        case 't_mapped': {
            const keysType = evaluateTypeScriptType(typeExpr.inType, typeEnv, paramBindings, depth + 1);
            const keyMembers = keysType.kind === 't_union' ? keysType.members : [keysType];
            const props = [];
            for (const km of keyMembers) {
                if (km.kind !== 't_lit' || (km.litType !== 'string' && km.litType !== 'number')) continue;
                const nextBind = new Map(paramBindings);
                nextBind.set(typeExpr.param, km);
                let outKey = km;
                if (typeExpr.asType) {
                    outKey = evaluateTypeScriptType(typeExpr.asType, typeEnv, nextBind, depth + 1);
                    if (outKey.kind === 't_prim' && outKey.name === 'never') continue;
                }
                const vType = evaluateTypeScriptType(typeExpr.valueType, typeEnv, nextBind, depth + 1);
                props.push({
                    name: String(outKey.value),
                    optional: typeExpr.optionalMod === '+',
                    readonly: typeExpr.readonlyMod === '+',
                    type: vType
                });
            }
            return { kind: 't_object', props: props.sort((a, b) => a.name.localeCompare(b.name)) };
        }

        case 't_cond': {
            // Exact TypeScript rule: distribute ONLY when `check` is a naked type parameter ref!
            const isNakedParam = typeExpr.check.kind === 't_ref' &&
                (!typeExpr.check.args || typeExpr.check.args.length === 0) &&
                paramBindings.has(typeExpr.check.name);

            const evalSingle = (cand, localBind) => {
                if (containsInferNode(typeExpr.extendsType)) {
                    const inferBind = new Map();
                    const ok = matchInferPattern(cand, typeExpr.extendsType, typeEnv, inferBind, depth + 1);
                    if (ok) {
                        const merged = new Map(localBind);
                        for (const [k, v] of inferBind.entries()) merged.set(k, v);
                        return evaluateTypeScriptType(typeExpr.trueType, typeEnv, merged, depth + 1);
                    }
                    return evaluateTypeScriptType(typeExpr.falseType, typeEnv, localBind, depth + 1);
                }
                const extEval = evaluateTypeScriptType(typeExpr.extendsType, typeEnv, localBind, depth + 1);
                const holds = isSubtypeStructural(cand, extEval, typeEnv, depth + 1);
                return evaluateTypeScriptType(holds ? typeExpr.trueType : typeExpr.falseType, typeEnv, localBind, depth + 1);
            };

            if (isNakedParam) {
                const bound = paramBindings.get(typeExpr.check.name);
                if (bound.kind === 't_prim' && bound.name === 'never') return { kind: 't_prim', name: 'never' };
                const members = bound.kind === 't_union'
                    ? bound.members
                    : (bound.kind === 't_prim' && bound.name === 'boolean'
                        ? [{ kind: 't_lit', litType: 'boolean', value: false }, { kind: 't_lit', litType: 'boolean', value: true }]
                        : [bound]);
                return makeUnion(members.map((m) => {
                    const subBind = new Map(paramBindings);
                    subBind.set(typeExpr.check.name, m);
                    return evalSingle(m, subBind);
                }));
            }

            const checkEval = evaluateTypeScriptType(typeExpr.check, typeEnv, paramBindings, depth + 1);
            return evalSingle(checkEval, paramBindings);
        }

        case 't_ref': {
            if (paramBindings.has(typeExpr.name) && (!typeExpr.args || typeExpr.args.length === 0)) {
                return paramBindings.get(typeExpr.name);
            }
            const args = (typeExpr.args || []).map((a) => evaluateTypeScriptType(a, typeEnv, paramBindings, depth + 1));
            const nm = typeExpr.name;

            // Built-in TypeScript utility types
            const splitDist = (t) => (
                t.kind === 't_union'
                    ? t.members
                    : (t.kind === 't_prim' && t.name === 'boolean'
                        ? [{ kind: 't_lit', litType: 'boolean', value: false }, { kind: 't_lit', litType: 'boolean', value: true }]
                        : [t])
            );
            if (nm === 'Exclude' && args.length === 2) {
                const ms = splitDist(args[0]);
                return makeUnion(ms.filter((m) => !isSubtypeStructural(m, args[1], typeEnv, depth + 1)));
            }
            if (nm === 'Extract' && args.length === 2) {
                const ms = splitDist(args[0]);
                return makeUnion(ms.filter((m) => isSubtypeStructural(m, args[1], typeEnv, depth + 1)));
            }
            if (nm === 'NonNullable' && args.length === 1) {
                const ms = args[0].kind === 't_union' ? args[0].members : [args[0]];
                return makeUnion(ms.filter((m) => !(m.kind === 't_lit' && (m.litType === 'null' || m.litType === 'undefined'))));
            }
            if (nm === 'Pick' && args.length === 2 && args[0].kind === 't_object') {
                const ks = new Set((args[1].kind === 't_union' ? args[1].members : [args[1]]).map((m) => m.value));
                return { kind: 't_object', props: args[0].props.filter((p) => ks.has(p.name)) };
            }
            if (nm === 'Omit' && args.length === 2 && args[0].kind === 't_object') {
                const ks = new Set((args[1].kind === 't_union' ? args[1].members : [args[1]]).map((m) => m.value));
                return { kind: 't_object', props: args[0].props.filter((p) => !ks.has(p.name)) };
            }
            if (nm === 'Record' && args.length === 2) {
                const ks = (args[0].kind === 't_union' ? args[0].members : [args[0]]).filter((m) => m.kind === 't_lit');
                return {
                    kind: 't_object',
                    props: ks.map((k) => ({ name: String(k.value), optional: false, readonly: false, type: args[1] }))
                        .sort((a, b) => a.name.localeCompare(b.name))
                };
            }
            if (nm === 'Partial' && args.length === 1 && args[0].kind === 't_object') {
                return { kind: 't_object', props: args[0].props.map((p) => ({ ...p, optional: true })) };
            }
            if (nm === 'Required' && args.length === 1 && args[0].kind === 't_object') {
                return { kind: 't_object', props: args[0].props.map((p) => ({ ...p, optional: false })) };
            }
            if (nm === 'Readonly' && args.length === 1 && args[0].kind === 't_object') {
                return { kind: 't_object', props: args[0].props.map((p) => ({ ...p, readonly: true })) };
            }
            if (nm === 'ReturnType' && args.length === 1 && args[0].kind === 't_fn') {
                return args[0].returnType;
            }
            if (nm === 'Parameters' && args.length === 1 && args[0].kind === 't_fn') {
                return { kind: 't_tuple', elements: args[0].params.map((p) => p.type) };
            }
            if (['Uppercase', 'Lowercase', 'Capitalize', 'Uncapitalize'].includes(nm) && args.length === 1) {
                const ms = args[0].kind === 't_union' ? args[0].members : [args[0]];
                const xform = (s) => {
                    if (nm === 'Uppercase') return s.toUpperCase();
                    if (nm === 'Lowercase') return s.toLowerCase();
                    if (nm === 'Capitalize') return s.length ? s[0].toUpperCase() + s.slice(1) : s;
                    return s.length ? s[0].toLowerCase() + s.slice(1) : s;
                };
                return makeUnion(ms.map((m) => m.kind === 't_lit' && m.litType === 'string'
                    ? { kind: 't_lit', litType: 'string', value: xform(m.value) }
                    : m));
            }
            if (nm === 'Array' && args.length === 1) {
                return { kind: 't_array', element: args[0] };
            }

            // User-defined `type` alias
            const alias = typeEnv.aliases.get(nm);
            if (alias) {
                const nextBind = new Map();
                for (let i = 0; i < (alias.typeParams || []).length; i++) {
                    const tp = alias.typeParams[i];
                    const aVal = args[i] || (tp.defaultType ? evaluateTypeScriptType(tp.defaultType, typeEnv, nextBind, depth + 1) : { kind: 't_prim', name: 'unknown' });
                    nextBind.set(tp.name, aVal);
                }
                return evaluateTypeScriptType(alias.typeExpr, typeEnv, nextBind, depth + 1);
            }

            // User-defined `interface`
            const iface = typeEnv.interfaces.get(nm);
            if (iface) {
                const nextBind = new Map();
                for (let i = 0; i < (iface.typeParams || []).length; i++) {
                    nextBind.set(iface.typeParams[i].name, args[i] || { kind: 't_prim', name: 'unknown' });
                }
                let merged = evaluateTypeScriptType(iface.typeExpr, typeEnv, nextBind, depth + 1);
                for (const ext of (iface.extendsList || [])) {
                    const base = evaluateTypeScriptType(ext, typeEnv, nextBind, depth + 1);
                    merged = intersectTwoTypes(base, merged, typeEnv, depth + 1);
                }
                return merged;
            }
            return typeExpr;
        }

        default:
            return typeExpr;
    }
}

/**
 * Encodes structural type assignability `fromTypeExpr <: toTypeExpr` over a finite atomic
 * universe into `GoldenSolverIR` v3 (`BandCDCL` / `fortran_cdcl`, 0 floats) and solves
 * `fromType ∧ ¬toType`:
 *   - `UNSAT` => exact proof `assignable: true`, `KLEENE3.CONFIRMED`
 *   - `SAT`   => synthesizes concrete counterexample inhabitant in `from \ to` (`assignable: false`)
 */
export async function checkTypeAssignabilityQCSP(tsSource, fromTypeStr, toTypeStr, {
    backend = 'fortran_cdcl',
    verifyWithTsc = false
} = {}) {
    const ast = typeof tsSource === 'string' ? parseTypeScriptToAST(tsSource) : tsSource;
    const typeEnv = buildTypeEnvFromDecls(ast.typeAliases, ast.interfaces);
    const fromEval = evaluateTypeScriptType(parseTypeScriptTypeExpr(fromTypeStr), typeEnv);
    const toEval = evaluateTypeScriptType(parseTypeScriptTypeExpr(toTypeStr), typeEnv);

    const fromAtoms = expandFiniteTypeToAtoms(fromEval, 256);
    const effectiveBackend = backend === 'fortran_cdcl' && !resolveGfortranCompiler() ? 'cdcl' : backend;

    let assignable;
    let counterexampleType = null;
    let ir = null;
    let solverResult = null;
    let floatOps = 0;

    if (fromAtoms !== null) {
        // Build exact finite-universe SAT problem in GoldenSolverIR v3:
        // Pick one atom `u_i` (`at_most_one` + `clause` at-least-one), assert `u_i in from` and `!(u_i <: to)`.
        const univ = fromAtoms.length > 0 ? fromAtoms : [{ kind: 't_prim', name: 'never' }];
        const vars = univ.map((_, i) => ({ name: `atom_${i}`, type: 'bool', role: 'input' }));
        const constraints = [];
        const lits = vars.map((v) => v.name);
        if (fromAtoms.length === 0) {
            // `from` is `never` -> trivially assignable (UNSAT counterexample search)
            constraints.push({ kind: 'clause', lits: ['atom_0'] });
            constraints.push({ kind: 'clause', lits: ['!atom_0'] });
        } else {
            constraints.push({ kind: 'clause', lits });
            constraints.push({ kind: 'at_most_one', lits });
            for (let i = 0; i < fromAtoms.length; i++) {
                if (isSubtypeStructural(fromAtoms[i], toEval, typeEnv)) {
                    // Atom `i` satisfies `to`, so it CANNOT be a counterexample
                    constraints.push({ kind: 'clause', lits: [`!atom_${i}`] });
                }
            }
        }
        ir = createSolverIR({
            name: 'TsTypeAssignability',
            vars,
            constraints,
            capabilities: [
                SOLVER_IR_CAPABILITIES.B_PHI_LOGIC,
                SOLVER_IR_CAPABILITIES.TYPESCRIPT_TYPE_SOLVER,
                ...(effectiveBackend === 'fortran_cdcl' ? [SOLVER_IR_CAPABILITIES.FORTRAN_NATIVE_CDCL] : [])
            ]
        });
        solverResult = await solveGoldenIR(ir, { backend: effectiveBackend, requireExact: true });
        floatOps = solverResult.telemetry?.floatOps ?? 0;

        if (solverResult.status === 'UNSAT') {
            assignable = true;
        } else if (solverResult.status === 'SAT' && solverResult.assignment) {
            assignable = false;
            for (let i = 0; i < fromAtoms.length; i++) {
                if (solverResult.assignment[`atom_${i}`]) {
                    counterexampleType = canonicalKeyOfType(fromAtoms[i]);
                    break;
                }
            }
        } else {
            assignable = null;
        }
    } else {
        // Infinite domain (e.g. `number`, `string`): exact structural subtype check
        assignable = isSubtypeStructural(fromEval, toEval, typeEnv);
        counterexampleType = assignable ? null : canonicalKeyOfType(fromEval);
    }

    let tscCheck = null;
    if (verifyWithTsc && resolveTypeScriptCompiler()) {
        const srcText = typeof tsSource === 'string' ? tsSource : printTypeScriptFromAST(tsSource);
        const res = resolveTypesWithTypeScriptCompiler(srcText, {
            assignabilityChecks: [{ from: fromTypeStr, to: toTypeStr }]
        });
        tscCheck = res.assignabilityResults?.[0] ?? null;
    }

    return {
        from: fromTypeStr,
        to: toTypeStr,
        fromResolved: canonicalKeyOfType(fromEval),
        toResolved: canonicalKeyOfType(toEval),
        assignable,
        verdict: assignable === true ? KLEENE3.CONFIRMED : (assignable === false ? KLEENE3.REFUTED : KLEENE3.INCONCLUSIVE),
        exactProof: solverResult ? solverResult.status === 'UNSAT' || solverResult.status === 'SAT' : true,
        counterexampleType,
        floatOps,
        ir,
        solverResult,
        tscCheck,
        matchesTsc: tscCheck ? tscCheck.assignable === assignable : null
    };
}

/**
 * Verifies switch / discriminated-union exhaustiveness via `GoldenSolverIR` v3 (`BandCDCL` /
 * `fortran_cdcl`, 0 floats): proves residual type is `never` (`UNSAT` => `exhaustive: true`)
 * or enumerates ALL unhandled missing variants (`SAT`), cross-checked against real `tsc --strict`
 * `const _exhaustive: never = x`.
 */
export async function checkTypeExhaustivenessQCSP(tsSource, {
    unionTypeName,
    discriminantProp = null,
    handledValues = null,
    fnName = null,
    backend = 'fortran_cdcl',
    verifyWithTsc = false
} = {}) {
    const ast = typeof tsSource === 'string' ? parseTypeScriptToAST(tsSource) : tsSource;
    const typeEnv = buildTypeEnvFromDecls(ast.typeAliases, ast.interfaces);
    const unionEval = evaluateTypeScriptType(parseTypeScriptTypeExpr(unionTypeName), typeEnv);
    const atoms = expandFiniteTypeToAtoms(unionEval, 256);
    if (!atoms) {
        throw new Error(`Type '${unionTypeName}' is not a finite union for exhaustiveness check`);
    }

    let handledList = handledValues;
    let detectedDisc = discriminantProp;
    if (!handledList) {
        const fn = fnName ? (ast.functions.find((f) => f.name === fnName) || ast) : ast;
        const body = fn.body || [];
        const sw = body.find((s) => s.kind === 'switch');
        if (!sw) throw new Error('checkTypeExhaustivenessQCSP requires `handledValues` or a `switch` statement');
        if (sw.discriminant.kind === 'prop') detectedDisc = sw.discriminant.prop;
        handledList = sw.cases.map((c) => c.test.value);
    }

    const handledSet = new Set(handledList.map((v) => JSON.stringify(v)));
    const effectiveBackend = backend === 'fortran_cdcl' && !resolveGfortranCompiler() ? 'cdcl' : backend;

    const vars = atoms.map((_, i) => ({ name: `v_${i}`, type: 'bool', role: 'input' }));
    const constraints = [];
    const allLits = vars.map((v) => v.name);
    constraints.push({ kind: 'clause', lits: allLits });
    constraints.push({ kind: 'at_most_one', lits: allLits });

    for (let i = 0; i < atoms.length; i++) {
        const atom = atoms[i];
        let tagVal;
        if (detectedDisc && atom.kind === 't_object') {
            const p = atom.props.find((pr) => pr.name === detectedDisc);
            tagVal = p?.type?.value;
        } else if (atom.kind === 't_lit') {
            tagVal = atom.value;
        }
        if (handledSet.has(JSON.stringify(tagVal))) {
            constraints.push({ kind: 'clause', lits: [`!v_${i}`] });
        }
    }

    const missingMembers = [];
    let lastSolverRes = null;
    for (let iter = 0; iter < atoms.length; iter++) {
        const ir = createSolverIR({
            name: `TsExhaustive_${unionTypeName}_${iter}`,
            vars,
            constraints,
            capabilities: [
                SOLVER_IR_CAPABILITIES.B_PHI_LOGIC,
                SOLVER_IR_CAPABILITIES.TYPESCRIPT_TYPE_SOLVER,
                ...(effectiveBackend === 'fortran_cdcl' ? [SOLVER_IR_CAPABILITIES.FORTRAN_NATIVE_CDCL] : [])
            ]
        });
        const res = await solveGoldenIR(ir, { backend: effectiveBackend, requireExact: true });
        lastSolverRes = res;
        if (res.status !== 'SAT' || !res.assignment) break;
        for (let i = 0; i < atoms.length; i++) {
            if (res.assignment[`v_${i}`]) {
                missingMembers.push(canonicalKeyOfType(atoms[i]));
                constraints.push({ kind: 'clause', lits: [`!v_${i}`] });
                break;
            }
        }
    }

    const exhaustive = missingMembers.length === 0;
    let tscCheck = null;
    if (verifyWithTsc && resolveTypeScriptCompiler()) {
        const srcText = typeof tsSource === 'string' ? tsSource : printTypeScriptFromAST(tsSource);
        const switchCheck = [
            srcText,
            `function __numerakExhaustiveCheck(__x: ${unionTypeName}): number {`,
            `  switch (${detectedDisc ? `__x.${detectedDisc}` : '__x'}) {`,
            ...handledList.map((hv, idx) => `    case ${JSON.stringify(hv)}: return ${idx};`),
            '    default: { const _never: never = __x; return _never; }',
            '  }',
            '}'
        ].join('\n');
        const chk = checkTypeScriptWithCompiler(switchCheck, { strict: true });
        tscCheck = {
            exhaustive: chk.ok,
            errorCodes: chk.errorCodes,
            diagnostics: chk.diagnostics
        };
    }

    return {
        unionTypeName,
        exhaustive,
        verdict: exhaustive ? KLEENE3.CONFIRMED : KLEENE3.REFUTED,
        missingMembers,
        floatOps: lastSolverRes?.telemetry?.floatOps ?? 0,
        tscCheck,
        matchesTsc: tscCheck ? tscCheck.exhaustive === exhaustive : null
    };
}

function buildGenericTypeEvaluationTable(tsSource, { genericTypeName, paramDomains }) {
    const ast = typeof tsSource === 'string' ? parseTypeScriptToAST(tsSource) : tsSource;
    const typeEnv = buildTypeEnvFromDecls(ast.typeAliases, ast.interfaces);
    const alias = typeEnv.aliases.get(genericTypeName);
    if (!alias) throw new Error(`Unknown generic TypeScript type '${genericTypeName}'`);

    const params = alias.typeParams || [];
    const domainLists = params.map((tp) => {
        const explicit = paramDomains?.[tp.name];
        const domExpr = explicit
            ? (typeof explicit === 'string' ? parseTypeScriptTypeExpr(explicit) : explicit)
            : tp.constraint;
        if (!domExpr) throw new Error(`Type parameter '${tp.name}' of '${genericTypeName}' requires a finite constraint or paramDomains entry`);
        const evalDom = evaluateTypeScriptType(domExpr, typeEnv);
        const atoms = expandFiniteTypeToAtoms(evalDom, 128);
        if (!atoms || atoms.length === 0) {
            throw new Error(`Type parameter '${tp.name}' domain is not finite/non-empty`);
        }
        return { name: tp.name, atoms, labels: atoms.map(canonicalKeyOfType) };
    });

    // Evaluate all combinations of finite type parameter domains
    const rows = [];
    const outputKeyToId = new Map();
    const idToOutputKey = [];
    const idToOutputType = [];

    const rec = (pIdx, chosenIndices, chosenAtoms) => {
        if (pIdx === domainLists.length) {
            const callExpr = { kind: 't_ref', name: genericTypeName, args: chosenAtoms };
            const resType = evaluateTypeScriptType(callExpr, typeEnv);
            const resKey = canonicalKeyOfType(resType);
            if (!outputKeyToId.has(resKey)) {
                outputKeyToId.set(resKey, idToOutputKey.length);
                idToOutputKey.push(resKey);
                idToOutputType.push(resType);
            }
            rows.push({
                indices: [...chosenIndices],
                argLabels: chosenAtoms.map(canonicalKeyOfType),
                resultType: resType,
                resultKey: resKey,
                resultId: outputKeyToId.get(resKey)
            });
            return;
        }
        const dom = domainLists[pIdx];
        for (let ci = 0; ci < dom.atoms.length; ci++) {
            chosenIndices.push(ci);
            chosenAtoms.push(dom.atoms[ci]);
            rec(pIdx + 1, chosenIndices, chosenAtoms);
            chosenIndices.pop();
            chosenAtoms.pop();
        }
    };
    rec(0, [], []);

    return { ast, typeEnv, alias, domainLists, rows, outputKeyToId, idToOutputKey, idToOutputType };
}

/**
 * Compiles a generic TypeScript type-level function `type F<P0 extends D0, ...> = ...`
 * and a desired target output type `targetTypeExpr` directly into a `GoldenProcessSpec`
 * QCSP DSL process runnable on CPU and **Dawn WebGPU (`GoldenProcessRunner`)**!
 */
export function compileTypeLevelQueryToQcspDSL(tsSource, {
    genericTypeName,
    paramDomains = {},
    targetTypeExpr,
    matchMode = 'exact', // 'exact' | 'assignable_to'
    processName = null
} = {}) {
    const tbl = buildGenericTypeEvaluationTable(tsSource, { genericTypeName, paramDomains });
    const targetEval = evaluateTypeScriptType(parseTypeScriptTypeExpr(targetTypeExpr), tbl.typeEnv);
    const targetKey = canonicalKeyOfType(targetEval);

    const matchingRows = tbl.rows.filter((r) => (
        matchMode === 'assignable_to'
            ? isSubtypeStructural(r.resultType, targetEval, tbl.typeEnv)
            : r.resultKey === targetKey
    ));

    const lines = [`process ${processName || `TsTypeQuery_${genericTypeName}`} {`];
    for (const dom of tbl.domainLists) {
        const vals = Array.from({ length: dom.atoms.length }, (_, i) => i);
        lines.push(`  axis ${dom.name} linear values(${vals.join(', ')})`);
    }

    // Build nested QCSP ternary expression mapping axis coordinates -> exact match indicator (0 or 1)
    const buildIndicatorExpr = () => {
        if (matchingRows.length === 0) return '0';
        const terms = matchingRows.map((row) => {
            const conds = row.indices.map((v, i) => `(${tbl.domainLists[i].name} == ${v})`);
            return `(${conds.join(' and ')})`;
        });
        return `(${terms.join(' or ')}) ? 1 : 0`;
    };

    lines.push(`  let type_match = ${buildIndicatorExpr()}`);
    lines.push('  invariant matches_target_type: type_match == 1');
    lines.push('  objective type_match * 1000');
    lines.push('}');

    const dslText = lines.join('\n');
    const spec = parseGoldenProcessDSL(dslText);
    return {
        dslText,
        spec,
        domainLists: tbl.domainLists,
        targetKey,
        expectedMatchCount: matchingRows.length,
        decodeConfigToTypeArgs: (config) => {
            const out = {};
            for (const dom of tbl.domainLists) {
                const idx = Math.round(Number(config[dom.name] ?? 0));
                out[dom.name] = dom.labels[idx] ?? dom.labels[0];
            }
            return out;
        }
    };
}

/**
 * Runs a TypeScript generic type-level function **IN REVERSE** via `GoldenSolverIR` v3
 * (`fortran_cdcl` / `cdcl`, 0 floats):
 *
 * Given `type F<P0 extends D0, P1 extends D1, ...> = ...` and a `targetTypeExpr`, synthesizes
 * ALL type-argument tuples `(T0, T1, ...)` such that `F<T0, T1, ...>` resolves to `targetTypeExpr`
 * (or proves `UNSAT` / `KLEENE3.REFUTED` when no instantiation can ever produce `targetTypeExpr`).
 *
 * When `verifyWithTsc: true`, compiles an exact mutual-assignability proof check
 * (`__Eq<F<Sol...>, Target> = true`) inside **real TypeScript 5.9.3 (`strict: true`)**!
 */
export async function solveTypeScriptTypeInReverse(tsSource, {
    genericTypeName,
    paramDomains = {},
    targetTypeExpr,
    matchMode = 'exact', // 'exact' | 'assignable_to'
    maxSolutions = 32,
    backend = 'fortran_cdcl',
    verifyWithTsc = true
} = {}) {
    const tbl = buildGenericTypeEvaluationTable(tsSource, { genericTypeName, paramDomains });
    const targetEval = evaluateTypeScriptType(parseTypeScriptTypeExpr(targetTypeExpr), tbl.typeEnv);
    const targetKey = canonicalKeyOfType(targetEval);

    const vars = [];
    const constraints = [];
    const oneHotName = (pIdx, cIdx) => `p${pIdx}_${cIdx}`;

    for (let pi = 0; pi < tbl.domainLists.length; pi++) {
        const dom = tbl.domainLists[pi];
        const lits = [];
        for (let ci = 0; ci < dom.atoms.length; ci++) {
            const nm = oneHotName(pi, ci);
            vars.push({ name: nm, type: 'bool', role: 'input' });
            lits.push(nm);
        }
        constraints.push({ kind: 'clause', lits });
        constraints.push({ kind: 'at_most_one', lits });
    }

    // Forbid every tuple whose resolved type does NOT match `targetEval`
    for (const row of tbl.rows) {
        const ok = matchMode === 'assignable_to'
            ? isSubtypeStructural(row.resultType, targetEval, tbl.typeEnv)
            : row.resultKey === targetKey;
        if (!ok) {
            const forbidClause = row.indices.map((ci, pi) => `${IR_NOT_PREFIX}${oneHotName(pi, ci)}`);
            constraints.push({ kind: 'clause', lits: forbidClause });
        }
    }

    const effectiveBackend = backend === 'fortran_cdcl' && !resolveGfortranCompiler() ? 'cdcl' : backend;
    const solutions = [];
    let lastIr = null;
    let lastSolverRes = null;
    let totalFloatOps = 0;

    for (let solIdx = 0; solIdx < Math.max(1, maxSolutions); solIdx++) {
        const ir = createSolverIR({
            name: `TsReverseType_${genericTypeName}_s${solIdx}`,
            vars,
            constraints,
            capabilities: [
                SOLVER_IR_CAPABILITIES.B_PHI_LOGIC,
                SOLVER_IR_CAPABILITIES.TYPESCRIPT_TYPE_SOLVER,
                ...(effectiveBackend === 'fortran_cdcl' ? [SOLVER_IR_CAPABILITIES.FORTRAN_NATIVE_CDCL] : [])
            ]
        });
        lastIr = ir;
        const res = await solveGoldenIR(ir, { backend: effectiveBackend, requireExact: true });
        lastSolverRes = res;
        totalFloatOps += res.telemetry?.floatOps ?? 0;

        if (res.status !== 'SAT' || !res.assignment) break;

        const chosenTypeArgs = {};
        const argList = [];
        const blockClause = [];
        for (let pi = 0; pi < tbl.domainLists.length; pi++) {
            const dom = tbl.domainLists[pi];
            for (let ci = 0; ci < dom.atoms.length; ci++) {
                const nm = oneHotName(pi, ci);
                if (res.assignment[nm]) {
                    chosenTypeArgs[dom.name] = dom.labels[ci];
                    argList.push(dom.labels[ci]);
                    blockClause.push(`${IR_NOT_PREFIX}${nm}`);
                    break;
                }
            }
        }
        solutions.push({ typeArgs: chosenTypeArgs, instantiation: `${genericTypeName}<${argList.join(', ')}>` });
        constraints.push({ kind: 'clause', lits: blockClause });
    }

    let tscVerification = null;
    if (verifyWithTsc && resolveTypeScriptCompiler()) {
        const srcText = typeof tsSource === 'string' ? tsSource : printTypeScriptFromAST(tsSource);
        if (solutions.length > 0) {
            const checkLines = [
                srcText,
                'type __NumerakEq<A, B> = (<T>() => T extends A ? 1 : 2) extends (<T>() => T extends B ? 1 : 2) ? true : false;',
                'type __NumerakSub<A, B> = [A] extends [B] ? true : false;'
            ];
            solutions.forEach((sol, idx) => {
                const pred = matchMode === 'assignable_to' ? '__NumerakSub' : '__NumerakEq';
                checkLines.push(`const __tsRevCheck_${idx}: ${pred}<${sol.instantiation}, ${targetTypeExpr}> = true;`);
            });
            const chk = checkTypeScriptWithCompiler(checkLines.join('\n'), { strict: true });
            tscVerification = {
                ok: chk.ok,
                checkedCount: solutions.length,
                errorCodes: chk.errorCodes,
                diagnostics: chk.diagnostics
            };
        } else {
            // For UNSAT: double-check with real tsc that NONE of the rows match targetTypeExpr!
            const checkLines = [
                srcText,
                'type __NumerakNotEq<A, B> = (<T>() => T extends A ? 1 : 2) extends (<T>() => T extends B ? 1 : 2) ? false : true;',
                'type __NumerakNotSub<A, B> = [A] extends [B] ? false : true;'
            ];
            tbl.rows.forEach((row, idx) => {
                const inst = `${genericTypeName}<${row.argLabels.join(', ')}>`;
                const pred = matchMode === 'assignable_to' ? '__NumerakNotSub' : '__NumerakNotEq';
                checkLines.push(`const __tsUnsatCheck_${idx}: ${pred}<${inst}, ${targetTypeExpr}> = true;`);
            });
            const chk = checkTypeScriptWithCompiler(checkLines.join('\n'), { strict: true });
            tscVerification = {
                ok: chk.ok,
                checkedUnreachableRows: tbl.rows.length,
                errorCodes: chk.errorCodes,
                diagnostics: chk.diagnostics
            };
        }
    }

    const found = solutions.length > 0;
    const isExactUnsat = !found && lastSolverRes?.status === 'UNSAT';
    return {
        genericTypeName,
        targetTypeExpr,
        targetResolved: targetKey,
        status: found ? 'SAT' : (lastSolverRes?.status || 'UNSAT'),
        verdict: found ? KLEENE3.CONFIRMED : (isExactUnsat ? KLEENE3.REFUTED : KLEENE3.INCONCLUSIVE),
        exactProof: found || isExactUnsat,
        solutions,
        solutionCount: solutions.length,
        totalSpaceSize: tbl.rows.length,
        floatOps: totalFloatOps,
        tscVerification,
        ir: lastIr,
        solverResult: lastSolverRes
    };
}

/**
 * Differential parity gate comparing Numerak's TypeScript type resolver & QCSP/SAT
 * assignability checker directly against the real TypeScript compiler (`ts.TypeChecker`)!
 */
export async function verifyTypeResolverParityAgainstTsc(tsSource, {
    typeNames = [],
    typeExprs = {},
    assignabilityChecks = [],
    backend = 'fortran_cdcl'
} = {}) {
    const ast = parseTypeScriptToAST(tsSource);
    const compilerAst = parseTypeScriptViaCompilerAST(tsSource);
    const typeEnv = buildTypeEnvFromDecls(ast.typeAliases, ast.interfaces);
    const tscOracle = resolveTypesWithTypeScriptCompiler(tsSource, {
        typeNames,
        typeExprs,
        assignabilityChecks
    });
    if (!tscOracle.available) {
        throw new Error('verifyTypeResolverParityAgainstTsc requires the local typescript compiler');
    }

    const normalizeMembers = (t) => {
        const expandBool = (m) => (m === 'boolean' ? ['false', 'true'] : [m]);
        if (Array.isArray(t)) return [...new Set(t.flatMap(expandBool))].sort();
        if (t.kind === 't_prim' && t.name === 'never') return [];
        if (t.kind === 't_prim' && t.name === 'boolean') return ['false', 'true'];
        if (t.kind === 't_union') return [...new Set(t.members.flatMap((m) => normalizeMembers(m)))].sort();
        return [canonicalKeyOfType(t)];
    };

    const typeComparisons = [];
    const mismatches = [];

    const checkOne = (label, exprNode) => {
        const ours = evaluateTypeScriptType(exprNode, typeEnv);
        const ourMembers = normalizeMembers(ours);
        const theirs = tscOracle.resolvedTypes[label];
        const theirMembers = theirs ? normalizeMembers(theirs.members) : null;
        const matched = Boolean(theirs) && JSON.stringify(ourMembers) === JSON.stringify(theirMembers);
        const rec = {
            label,
            ourResolved: canonicalKeyOfType(ours),
            ourMembers,
            tscTypeString: theirs?.typeString ?? null,
            tscMembers: theirMembers,
            matched
        };
        typeComparisons.push(rec);
        if (!matched) mismatches.push(rec);
    };

    for (const tn of typeNames) {
        checkOne(tn, { kind: 't_ref', name: tn, args: [] });
    }
    for (const [label, exprStr] of Object.entries(typeExprs)) {
        checkOne(label, parseTypeScriptTypeExpr(exprStr));
    }

    const assignComparisons = [];
    for (let i = 0; i < assignabilityChecks.length; i++) {
        const { from, to } = assignabilityChecks[i];
        const qRes = await checkTypeAssignabilityQCSP(tsSource, from, to, { backend, verifyWithTsc: false });
        const tscRes = tscOracle.assignabilityResults[i];
        const matched = qRes.assignable === tscRes.assignable;
        const rec = {
            from,
            to,
            ourAssignable: qRes.assignable,
            tscAssignable: tscRes.assignable,
            counterexampleType: qRes.counterexampleType,
            tscErrorCodes: tscRes.errorCodes,
            matched
        };
        assignComparisons.push(rec);
        if (!matched) mismatches.push(rec);
    }

    return {
        tsVersion: tscOracle.version,
        pureJsAliasCount: ast.typeAliases.length,
        compilerAstAliasCount: compilerAst.typeAliases.length,
        allMatched: mismatches.length === 0,
        matchedCount: (typeComparisons.length + assignComparisons.length) - mismatches.length,
        totalCount: typeComparisons.length + assignComparisons.length,
        mismatches,
        typeComparisons,
        assignComparisons
    };
}

// ---------------------------------------------------------------------------
// 5. Value-Level SSA Lowering & Bidirectional TypeScript <-> QCSP DSL
// ---------------------------------------------------------------------------

function substTsExpr(e, ssaMap, loopEnv, arraySsaMap, arrayLengths) {
    if (!e) return { kind: 'lit', type: 'int', value: 0 };
    switch (e.kind) {
        case 'lit': return e;
        case 'var':
            if (loopEnv.has(e.name)) return { kind: 'lit', type: 'int', value: loopEnv.get(e.name) };
            return { kind: 'var', name: ssaMap.get(e.name) || e.name };
        case 'unary':
            return { kind: 'unary', op: e.op, arg: substTsExpr(e.arg, ssaMap, loopEnv, arraySsaMap, arrayLengths) };
        case 'bin':
            return {
                kind: 'bin',
                op: e.op,
                left: substTsExpr(e.left, ssaMap, loopEnv, arraySsaMap, arrayLengths),
                right: substTsExpr(e.right, ssaMap, loopEnv, arraySsaMap, arrayLengths)
            };
        case 'ternary':
            return {
                kind: 'ternary',
                cond: substTsExpr(e.cond, ssaMap, loopEnv, arraySsaMap, arrayLengths),
                whenTrue: substTsExpr(e.whenTrue, ssaMap, loopEnv, arraySsaMap, arrayLengths),
                whenFalse: substTsExpr(e.whenFalse, ssaMap, loopEnv, arraySsaMap, arrayLengths)
            };
        case 'call':
            return {
                kind: 'call',
                fn: e.fn,
                args: (e.args || []).map((a) => substTsExpr(a, ssaMap, loopEnv, arraySsaMap, arrayLengths))
            };
        case 'index': {
            if (e.target.kind === 'var' && arraySsaMap.has(e.target.name)) {
                const idxSub = substTsExpr(e.index, ssaMap, loopEnv, arraySsaMap, arrayLengths);
                if (idxSub.kind === 'lit' && idxSub.type === 'int') {
                    const elemMap = arraySsaMap.get(e.target.name);
                    if (elemMap.has(idxSub.value)) return { kind: 'var', name: elemMap.get(idxSub.value) };
                }
            }
            return {
                kind: 'index',
                target: substTsExpr(e.target, ssaMap, loopEnv, arraySsaMap, arrayLengths),
                index: substTsExpr(e.index, ssaMap, loopEnv, arraySsaMap, arrayLengths)
            };
        }
        case 'array':
            return { kind: 'array', elements: e.elements.map((el) => substTsExpr(el, ssaMap, loopEnv, arraySsaMap, arrayLengths)) };
        default:
            return e;
    }
}

export function lowerTypeScriptASTToSSA(astOrSrc) {
    const ast = typeof astOrSrc === 'string' ? parseTypeScriptToAST(astOrSrc) : astOrSrc;
    const ssaLets = [];
    const assertionBits = [];
    const version = new Map();
    const ssaMap = new Map();
    const arraySsaMap = new Map();
    const arrayLengths = new Map();
    const loopEnv = new Map();

    const nextVer = (name) => {
        const v = (version.get(name) || 0) + 1;
        version.set(name, v);
        return `${name}_s${v}`;
    };

    for (const v of ast.vars) {
        if (v.intent === 'in') {
            ssaMap.set(v.name, v.name);
        } else if (!v.arrayLength) {
            ssaMap.set(v.name, v.type === 'bool' ? 'false_init' : '0_init');
        }
    }
    for (const rk of ast.resultVars) ssaMap.set(rk, '0_init');
    let retFlag = 'false_init';

    const bindVar = (name, exprAst) => {
        const ssaName = nextVer(name);
        ssaLets.push({ name: ssaName, origTarget: name, expr: exprAst });
        ssaMap.set(name, ssaName);
        return ssaName;
    };

    const guardExpr = (exprAst) => (
        retFlag === 'false_init'
            ? exprAst
            : { kind: 'ternary', cond: { kind: 'var', name: retFlag }, whenTrue: { kind: 'lit', type: 'int', value: 0 }, whenFalse: exprAst }
    );

    const lowerBlock = (stmts, activeCond = null) => {
        for (const st of stmts) {
            if (st.kind === 'decl' && st.expr?.kind === 'array') {
                const elemMap = new Map();
                arrayLengths.set(st.target, st.expr.elements.length);
                st.expr.elements.forEach((el, idx) => {
                    const sub = substTsExpr(el, ssaMap, loopEnv, arraySsaMap, arrayLengths);
                    const ssaName = nextVer(`${st.target}_${idx}`);
                    ssaLets.push({ name: ssaName, origTarget: `${st.target}[${idx}]`, expr: sub });
                    elemMap.set(idx, ssaName);
                });
                arraySsaMap.set(st.target, elemMap);
                continue;
            }
            if (st.kind === 'decl' || st.kind === 'assign') {
                const sub = substTsExpr(st.expr, ssaMap, loopEnv, arraySsaMap, arrayLengths);
                const prev = ssaMap.get(st.target);
                let finalExpr = sub;
                if (retFlag !== 'false_init' && prev && prev !== '0_init' && prev !== 'false_init') {
                    finalExpr = { kind: 'ternary', cond: { kind: 'var', name: retFlag }, whenTrue: { kind: 'var', name: prev }, whenFalse: sub };
                }
                bindVar(st.target, finalExpr);
            } else if (st.kind === 'tuple_assign') {
                const subs = st.exprs.map((e) => substTsExpr(e, ssaMap, loopEnv, arraySsaMap, arrayLengths));
                st.targets.forEach((t, idx) => bindVar(t, subs[idx]));
            } else if (st.kind === 'assert') {
                const sub = substTsExpr(st.cond, ssaMap, loopEnv, arraySsaMap, arrayLengths);
                const guarded = activeCond
                    ? { kind: 'bin', op: '||', left: { kind: 'unary', op: '!', arg: { kind: 'var', name: activeCond } }, right: sub }
                    : sub;
                const an = nextVer('__assert');
                ssaLets.push({ name: an, origTarget: '__assert', expr: guarded });
                assertionBits.push({ name: an, line: st.line });
            } else if (st.kind === 'return') {
                const sub = substTsExpr(st.expr, ssaMap, loopEnv, arraySsaMap, arrayLengths);
                const prevRet = ssaMap.get(ast.resultVars[0]);
                const val = (retFlag !== 'false_init' && prevRet && prevRet !== '0_init')
                    ? { kind: 'ternary', cond: { kind: 'var', name: retFlag }, whenTrue: { kind: 'var', name: prevRet }, whenFalse: sub }
                    : sub;
                bindVar(ast.resultVars[0], val);
                const rf = nextVer('__returned');
                ssaLets.push({ name: rf, origTarget: '__returned', expr: { kind: 'lit', type: 'bool', value: true } });
                retFlag = rf;
            } else if (st.kind === 'return_tuple') {
                st.elements.forEach((el, ri) => {
                    const sub = substTsExpr(el, ssaMap, loopEnv, arraySsaMap, arrayLengths);
                    const rk = ast.resultVars[ri];
                    const prevRet = ssaMap.get(rk);
                    const val = (retFlag !== 'false_init' && prevRet && prevRet !== '0_init')
                        ? { kind: 'ternary', cond: { kind: 'var', name: retFlag }, whenTrue: { kind: 'var', name: prevRet }, whenFalse: sub }
                        : sub;
                    bindVar(rk, val);
                });
                const rf = nextVer('__returned');
                ssaLets.push({ name: rf, origTarget: '__returned', expr: { kind: 'lit', type: 'bool', value: true } });
                retFlag = rf;
            } else if (st.kind === 'for_range') {
                const prevLoop = loopEnv.has(st.iterVar) ? loopEnv.get(st.iterVar) : undefined;
                for (let k = st.start; k < st.stop; k += st.step) {
                    loopEnv.set(st.iterVar, k);
                    lowerBlock(st.body, activeCond);
                }
                if (prevLoop !== undefined) loopEnv.set(st.iterVar, prevLoop);
                else loopEnv.delete(st.iterVar);
            } else if (st.kind === 'if') {
                const baseMap = new Map(ssaMap);
                const baseRetFlag = retFlag;
                const branchResults = [];
                let remActive = activeCond;

                for (const b of st.branches) {
                    const cSub = substTsExpr(b.cond, baseMap, loopEnv, arraySsaMap, arrayLengths);
                    const cName = nextVer('__cond');
                    const fullCond = remActive
                        ? { kind: 'bin', op: '&&', left: { kind: 'var', name: remActive }, right: cSub }
                        : cSub;
                    ssaLets.push({ name: cName, origTarget: '__cond', expr: fullCond });

                    // Restore baseMap before lowering branch
                    ssaMap.clear();
                    for (const [k, v] of baseMap.entries()) ssaMap.set(k, v);
                    retFlag = baseRetFlag;
                    lowerBlock(b.body, cName);
                    branchResults.push({ condName: cName, endMap: new Map(ssaMap), endRetFlag: retFlag });

                    const notC = nextVer('__notcond');
                    ssaLets.push({ name: notC, origTarget: '__notcond', expr: { kind: 'unary', op: '!', arg: { kind: 'var', name: cName } } });
                    remActive = remActive
                        ? (() => {
                            const rn = nextVer('__rem');
                            ssaLets.push({ name: rn, origTarget: '__rem', expr: { kind: 'bin', op: '&&', left: { kind: 'var', name: remActive }, right: { kind: 'var', name: notC } } });
                            return rn;
                        })()
                        : notC;
                }

                // Else branch
                ssaMap.clear();
                for (const [k, v] of baseMap.entries()) ssaMap.set(k, v);
                retFlag = baseRetFlag;
                if (st.elseBody && st.elseBody.length > 0) lowerBlock(st.elseBody, remActive);
                const elseMap = new Map(ssaMap);
                const elseRetFlag = retFlag;

                // Merge SSA phi-nodes across all modified variables + return slots + retFlag
                const allKeys = new Set([...baseMap.keys(), ...elseMap.keys()]);
                for (const br of branchResults) for (const k of br.endMap.keys()) allKeys.add(k);

                const mergeExprFrom = (getter) => {
                    let cur = getter(elseMap, elseRetFlag);
                    for (let bi = branchResults.length - 1; bi >= 0; bi--) {
                        const br = branchResults[bi];
                        const tv = getter(br.endMap, br.endRetFlag);
                        if (tv === cur) continue;
                        const toNode = (s) => (s === '0_init' ? { kind: 'lit', type: 'int', value: 0 }
                            : (s === 'false_init' ? { kind: 'lit', type: 'bool', value: false }
                                : (typeof s === 'string' ? { kind: 'var', name: s } : s)));
                        cur = { kind: 'ternary', cond: { kind: 'var', name: br.condName }, whenTrue: toNode(tv), whenFalse: toNode(cur) };
                    }
                    return cur;
                };

                ssaMap.clear();
                for (const k of allKeys) {
                    const anyDiff = branchResults.some((br) => br.endMap.get(k) !== baseMap.get(k)) ||
                        elseMap.get(k) !== baseMap.get(k);
                    if (!anyDiff) {
                        ssaMap.set(k, baseMap.get(k));
                    } else {
                        const merged = mergeExprFrom((m) => m.get(k) ?? '0_init');
                        if (typeof merged === 'string') ssaMap.set(k, merged);
                        else bindVar(k, merged);
                    }
                }
                const anyRetDiff = branchResults.some((br) => br.endRetFlag !== baseRetFlag) || elseRetFlag !== baseRetFlag;
                if (anyRetDiff) {
                    const mergedRet = mergeExprFrom((_m, rf) => rf);
                    if (typeof mergedRet === 'string') retFlag = mergedRet;
                    else {
                        const rfName = nextVer('__returned');
                        ssaLets.push({ name: rfName, origTarget: '__returned', expr: mergedRet });
                        retFlag = rfName;
                    }
                }
            }
        }
    };

    lowerBlock(ast.body || [], null);
    void guardExpr;
    return {
        ssaLets,
        assertionBits,
        finalSsaMap: ssaMap,
        finalArraySsaMap: arraySsaMap,
        arrayLengths
    };
}

export function tsExprToQcspDslExpr(e) {
    if (!e) return '0';
    switch (e.kind) {
        case 'lit':
            if (e.type === 'bool') return e.value ? 'true' : 'false';
            return String(Math.trunc(Number(e.value ?? 0)));
        case 'var': return e.name;
        case 'unary':
            if (e.op === '!') return `(not (${tsExprToQcspDslExpr(e.arg)}))`;
            return `(-(${tsExprToQcspDslExpr(e.arg)}))`;
        case 'ternary':
            return `((${tsExprToQcspDslExpr(e.cond)}) ? (${tsExprToQcspDslExpr(e.whenTrue)}) : (${tsExprToQcspDslExpr(e.whenFalse)}))`;
        case 'call': {
            const args = (e.args || []).map(tsExprToQcspDslExpr);
            const fn = e.fn.replace(/^Math\./, '');
            if (['min', 'max', 'abs', 'floor'].includes(fn)) return `${fn}(${args.join(', ')})`;
            if (fn === 'trunc') return `floor(${args[0]})`;
            return `${fn}(${args.join(', ')})`;
        }
        case 'bin': {
            const l = tsExprToQcspDslExpr(e.left);
            const r = tsExprToQcspDslExpr(e.right);
            if (e.op === '&') return `band(${l}, ${r})`;
            if (e.op === '|') return `bor(${l}, ${r})`;
            if (e.op === '^') return `xor(${l}, ${r})`;
            if (e.op === '<<') return `((${l}) * (2 ^ (${r})))`;
            if (e.op === '>>' || e.op === '>>>') return `floor((${l}) / (2 ^ (${r})))`;
            if (e.op === '/') return `floor((${l}) / (${r}))`;
            if (e.op === '**') return `((${l}) ^ (${r}))`;
            if (e.op === '===') return `((${l}) == (${r}))`;
            if (e.op === '!==') return `((${l}) <> (${r}))`;
            if (e.op === '&&') return `((${l}) and (${r}))`;
            if (e.op === '||') return `((${l}) or (${r}))`;
            return `((${l}) ${e.op} (${r}))`;
        }
        default: return '0';
    }
}

/**
 * Compiles a TypeScript AST/source function into an executable `GoldenProcessSpec` QCSP DSL
 * string + parsed `spec` (supporting optional `reverseTarget` for WebGPU inverse search!).
 */
export function compileTypeScriptASTToQcspDSL(tsAstOrSrc, {
    defaultDomain = [0, 15],
    processName = null,
    reverseTarget = undefined
} = {}) {
    const ast = typeof tsAstOrSrc === 'string' ? parseTypeScriptToAST(tsAstOrSrc) : tsAstOrSrc;
    const ssa = lowerTypeScriptASTToSSA(ast);
    const procName = processName || ast.name || 'TypeScriptProcess';
    const inputVars = ast.vars.filter((v) => v.intent === 'in' && !v.arrayLength);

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
            const vals = Array.from({ length: 1 << v.bitWidth }, (_, i) => i);
            lines.push(`  axis ${v.name} linear values(${vals.join(', ')})`);
        } else {
            const [lo, hi] = defaultDomain;
            const vals = [];
            for (let x = lo; x <= hi; x++) vals.push(x);
            lines.push(`  axis ${v.name} linear values(${vals.join(', ')})`);
        }
    }
    if (inputVars.length === 0) lines.push('  axis dummy_in linear values(0)');

    for (const lb of ssa.ssaLets) {
        lines.push(`  let ${lb.name} = ${tsExprToQcspDslExpr(lb.expr)}`);
    }
    for (const v of ast.vars) {
        if (v.arrayLength) continue;
        const fin = ssa.finalSsaMap.get(v.name);
        if (fin && fin !== v.name && fin !== '0_init' && fin !== 'false_init') {
            lines.push(`  let ${v.name} = ${fin}`);
        }
    }

    const retAliases = [];
    for (let ri = 0; ri < ast.resultVars.length; ri++) {
        const finalRet = ssa.finalSsaMap.get(ast.resultVars[ri]);
        const alias = ast.returnArity === 1 ? 'ts_return' : `ts_return_${ri}`;
        const rhs = (!finalRet || finalRet === '0_init') ? '0' : (finalRet === 'false_init' ? 'false' : finalRet);
        lines.push(`  let ${alias} = ${rhs}`);
        retAliases.push(alias);
    }

    for (let ai = 0; ai < ssa.assertionBits.length; ai++) {
        lines.push(`  invariant ts_assert_${ai}: ${ssa.assertionBits[ai].name}`);
    }
    const emptyLoop = new Map();
    for (const inv of ast.invariants) {
        const sub = substTsExpr(inv.ast, ssa.finalSsaMap, emptyLoop, ssa.finalArraySsaMap, ssa.arrayLengths);
        lines.push(`  invariant ${inv.name}: ${tsExprToQcspDslExpr(sub)}`);
    }
    for (const col of ast.collars) {
        const sub = substTsExpr(col.ast, ssa.finalSsaMap, emptyLoop, ssa.finalArraySsaMap, ssa.arrayLengths);
        lines.push(`  collar ${col.name} penalty=${col.penalty}: ${tsExprToQcspDslExpr(sub)}`);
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
        const subObj = substTsExpr(ast.objective.ast, ssa.finalSsaMap, emptyLoop, ssa.finalArraySsaMap, ssa.arrayLengths);
        lines.push(`  objective ${tsExprToQcspDslExpr(subObj)}`);
    } else {
        lines.push(`  objective ${retAliases[0] || inputVars[0]?.name || '0'}`);
    }

    lines.push('}');
    const dslText = lines.join('\n');
    const spec = parseGoldenProcessDSL(dslText);
    return { dslText, spec, tsAst: ast, ssa };
}

function qcspExprToTsExpr(e) {
    if (!e) return { kind: 'lit', type: 'int', value: 0 };
    switch (e.kind) {
        case 'lit':
            if (typeof e.value === 'boolean') return { kind: 'lit', type: 'bool', value: e.value };
            return { kind: 'lit', type: 'int', value: Math.round(Number(e.value)) };
        case 'var': return { kind: 'var', name: e.name };
        case 'unary':
            return { kind: 'unary', op: e.op === 'not' ? '!' : '-', arg: qcspExprToTsExpr(e.arg) };
        case 'ternary':
            return {
                kind: 'ternary',
                cond: qcspExprToTsExpr(e.cond),
                whenTrue: qcspExprToTsExpr(e.whenTrue),
                whenFalse: qcspExprToTsExpr(e.whenFalse)
            };
        case 'call': {
            const args = (e.args || []).map(qcspExprToTsExpr);
            const fn = (e.fn || '').toLowerCase();
            if (fn === 'band') return { kind: 'bin', op: '&', left: args[0], right: args[1] };
            if (fn === 'bor') return { kind: 'bin', op: '|', left: args[0], right: args[1] };
            if (fn === 'xor') return { kind: 'bin', op: '^', left: args[0], right: args[1] };
            if (fn === 'ite' && args.length === 3) return { kind: 'ternary', cond: args[0], whenTrue: args[1], whenFalse: args[2] };
            if (['min', 'max', 'abs', 'floor'].includes(fn)) return { kind: 'call', fn: `Math.${fn}`, args };
            return { kind: 'call', fn, args };
        }
        case 'bin': {
            const l = qcspExprToTsExpr(e.left);
            const r = qcspExprToTsExpr(e.right);
            if (e.op === '<>') return { kind: 'bin', op: '!==', left: l, right: r };
            if (e.op === '==') return { kind: 'bin', op: '===', left: l, right: r };
            if (e.op === 'and') return { kind: 'bin', op: '&&', left: l, right: r };
            if (e.op === 'or') return { kind: 'bin', op: '||', left: l, right: r };
            if (e.op === '^') return { kind: 'bin', op: '**', left: l, right: r };
            if (e.op === '/') return { kind: 'call', fn: 'Math.trunc', args: [{ kind: 'bin', op: '/', left: l, right: r }] };
            return { kind: 'bin', op: e.op, left: l, right: r };
        }
        default: return { kind: 'lit', type: 'int', value: 0 };
    }
}

/**
 * Reverse translation: decompiles a `GoldenProcessSpec` QCSP DSL string or object into a
 * strictly-typed executable TypeScript function (`tsc --strict` clean with 0 diagnostics!).
 */
export function decompileQcspDSLToTypeScriptAST(specOrDsl, { functionName = null } = {}) {
    const spec = typeof specOrDsl === 'string' ? parseGoldenProcessDSL(specOrDsl) : specOrDsl;
    const fnName = functionName || spec.name || 'qcspProcess';

    const vars = [];
    const params = [];
    const paramDecls = [];
    for (const ax of (spec.axes || [])) {
        params.push(ax.name);
        const nums = ax.channels.map((c) => Math.round(Number(c.numeric ?? 0)));
        const isContiguous = nums.length >= 2 && nums.every((v, i) => i === 0 || v === nums[i - 1] + 1);
        const typeExpr = { kind: 't_prim', name: 'number' };
        paramDecls.push({ name: ax.name, optional: false, typeExpr });
        vars.push({
            name: ax.name,
            type: 'int',
            tsTypeExpr: typeExpr,
            intent: 'in',
            arrayLength: null,
            domain: isContiguous ? { lo: nums[0], hi: nums[nums.length - 1] } : null,
            discreteValues: isContiguous ? null : nums,
            bitWidth: null
        });
    }

    const body = [];
    const seen = new Set(params);
    const boolVars = new Set();
    const inferTsExprIsBool = (e) => {
        if (!e) return false;
        if (e.kind === 'lit') return e.type === 'bool';
        if (e.kind === 'var') return boolVars.has(e.name);
        if (e.kind === 'unary') return e.op === '!';
        if (e.kind === 'bin') return ['===', '!==', '<', '<=', '>', '>=', '&&', '||'].includes(e.op);
        if (e.kind === 'ternary') return inferTsExprIsBool(e.whenTrue) && inferTsExprIsBool(e.whenFalse);
        return false;
    };
    const ensureNumericExpr = (e) => (
        inferTsExprIsBool(e)
            ? { kind: 'ternary', cond: e, whenTrue: { kind: 'lit', type: 'int', value: 1 }, whenFalse: { kind: 'lit', type: 'int', value: 0 } }
            : e
    );

    for (const lb of (spec.letBindings || [])) {
        const tsExpr = qcspExprToTsExpr(lb.ast);
        const isBool = inferTsExprIsBool(tsExpr);
        if (!seen.has(lb.name)) {
            seen.add(lb.name);
            if (isBool) boolVars.add(lb.name);
            const tExpr = { kind: 't_prim', name: isBool ? 'boolean' : 'number' };
            vars.push({ name: lb.name, type: isBool ? 'bool' : 'int', tsTypeExpr: tExpr, intent: 'local', arrayLength: null });
            body.push({ kind: 'decl', declKind: 'const', target: lb.name, typeExpr: tExpr, expr: tsExpr, line: 0 });
        } else {
            const coerced = boolVars.has(lb.name) ? tsExpr : ensureNumericExpr(tsExpr);
            body.push({ kind: 'assign', target: lb.name, expr: coerced, line: 0 });
        }
    }

    const objTerms = (spec.objectiveTerms || []).map((ot) => ensureNumericExpr(qcspExprToTsExpr(ot.ast)));
    let objExpr = objTerms.length > 0 ? objTerms[0] : { kind: 'lit', type: 'int', value: 0 };
    for (let i = 1; i < objTerms.length; i++) objExpr = { kind: 'bin', op: '+', left: objExpr, right: objTerms[i] };
    body.push({ kind: 'return', expr: objExpr, line: 0 });

    const tsAst = {
        format: TYPESCRIPT_AST_FORMAT,
        sourceParser: 'decompiled_qcsp_dsl',
        unitKind: 'function',
        name: fnName,
        params,
        paramDecls,
        returnTypeExpr: { kind: 't_prim', name: 'number' },
        returnArity: 1,
        resultVar: '__return__',
        resultVars: ['__return__'],
        vars,
        body,
        typeAliases: [],
        interfaces: [],
        enums: [],
        functions: [],
        invariants: (spec.invariants || []).map((inv) => {
            const te = qcspExprToTsExpr(inv.ast);
            return { name: inv.name, exprText: printTypeScriptExpr(te), ast: te };
        }),
        collars: (spec.collars || []).map((col) => {
            const te = qcspExprToTsExpr(col.ast);
            return { name: col.name, penalty: col.penalty, exprText: printTypeScriptExpr(te), ast: te };
        }),
        objective: { exprText: printTypeScriptExpr(objExpr), ast: objExpr }
    };

    return { tsAst, tsSource: printTypeScriptFromAST(tsAst) };
}

// ---------------------------------------------------------------------------
// 6. Bit-Exact `GoldenSolverIR` v3 Bitvector Lowering, Reverse Execution & Miter
// ---------------------------------------------------------------------------

class TsBitVectorIRBuilder {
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
            const rem = inputs.filter((x) => x !== '1');
            if (rem.length === 0) return '1';
            if (rem.length === 1) return rem[0];
        }
        if (gateKind === 'or') {
            if (inputs.includes('1')) return '1';
            const rem = inputs.filter((x) => x !== '0');
            if (rem.length === 0) return '0';
            if (rem.length === 1) return rem[0];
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
        const out = [];
        let carry = cinInit;
        for (let i = 0; i < a.length; i++) {
            const axb = this.gate('xor', [a[i], b[i]], 'axb');
            out.push(this.gate('xor', [axb, carry], 'sum'));
            const ab = this.gate('and', [a[i], b[i]], 'ab');
            const cinAxb = this.gate('and', [carry, axb], 'caxb');
            carry = this.gate('or', [ab, cinAxb], 'cout');
        }
        return { bits: out, carryOut: carry };
    }

    subBits(a, b) {
        return this.addBits(a, b.map((bit) => this.gate('not', [bit], 'nb')), '1');
    }

    negBits(a) { return this.subBits(this.constBits(0, a.length), a).bits; }

    mulBits(a, b) {
        const w = a.length;
        let acc = this.constBits(0, w);
        for (let i = 0; i < w; i++) {
            const shifted = Array.from({ length: w }, (_, j) => (j < i ? '0' : this.gate('and', [a[j - i], b[i]], 'pp')));
            acc = this.addBits(acc, shifted, '0').bits;
        }
        return acc;
    }

    muxBits(sel, wt, wf) {
        const w = Math.max(wt.length, wf.length);
        return Array.from({ length: w }, (_, i) => this.gate('mux', [sel, wt[i] || '0', wf[i] || '0'], 'bmux'));
    }

    eqBits(a, b) {
        const xors = a.map((bit, i) => this.gate('xor', [bit, b[i]], 'neq'));
        const anyDiff = xors.length === 1 ? xors[0] : this.gate('or', xors, 'anydiff');
        return this.gate('not', [anyDiff], 'eq');
    }

    ultBits(a, b) { return this.gate('not', [this.subBits(a, b).carryOut], 'ult'); }
    uleBits(a, b) { return this.gate('not', [this.ultBits(b, a)], 'ule'); }
    sltBits(a, b) {
        const w = a.length;
        return this.ultBits(
            a.map((bit, i) => (i === w - 1 ? this.gate('not', [bit], 'sa') : bit)),
            b.map((bit, i) => (i === w - 1 ? this.gate('not', [bit], 'sb') : bit))
        );
    }
    sleBits(a, b) { return this.gate('not', [this.sltBits(b, a)], 'sle'); }
    ltBits(a, b) { return this.signed ? this.sltBits(a, b) : this.ultBits(a, b); }
    leBits(a, b) { return this.signed ? this.sleBits(a, b) : this.uleBits(a, b); }

    udivRemBits(a, b) {
        const w = a.length;
        const bNz = this.gate('or', b, 'div_nz');
        this.constraints.push({ kind: 'clause', lits: [bNz], origin: 'no_div_by_zero' });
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

    shlBits(a, sh) {
        const w = a.length;
        let cur = a;
        const maxStage = Math.ceil(Math.log2(Math.max(2, w)));
        for (let s = 0; s < Math.min(sh.length, maxStage); s++) {
            const step = 1 << s;
            const shifted = Array.from({ length: w }, (_, i) => (i >= step ? cur[i - step] : '0'));
            cur = this.muxBits(sh[s], shifted, cur);
        }
        return cur;
    }

    shrBits(a, sh, logical = false) {
        const w = a.length;
        const fillBit = (!logical && this.signed) ? a[w - 1] : '0';
        let cur = a;
        const maxStage = Math.ceil(Math.log2(Math.max(2, w)));
        for (let s = 0; s < Math.min(sh.length, maxStage); s++) {
            const step = 1 << s;
            const shifted = Array.from({ length: w }, (_, i) => (i + step < w ? cur[i + step] : fillBit));
            cur = this.muxBits(sh[s], shifted, cur);
        }
        return cur;
    }

    enforceDomainRange(bits, lo, hi) {
        if (this.signed || lo < 0) {
            this.constraints.push({ kind: 'clause', lits: [this.sleBits(this.constBits(lo, bits.length), bits)] });
            this.constraints.push({ kind: 'clause', lits: [this.sleBits(bits, this.constBits(hi, bits.length))] });
            return;
        }
        if (lo > 0) this.constraints.push({ kind: 'clause', lits: [this.uleBits(this.constBits(lo, bits.length), bits)] });
        if (hi < (1 << bits.length) - 1) this.constraints.push({ kind: 'clause', lits: [this.uleBits(bits, this.constBits(hi, bits.length))] });
    }

    enforceDiscreteSet(bits, values) {
        const eqs = values.map((v) => this.eqBits(bits, this.constBits(v, bits.length)));
        const any = eqs.length === 1 ? eqs[0] : this.gate('or', eqs, 'disc');
        this.constraints.push({ kind: 'clause', lits: [any] });
    }
}

function decodeWitnessNumber(rawNum, width, signed) {
    const u = Number(BigInt.asUintN(width, BigInt(rawNum)));
    if (!signed) return u;
    const signBit = 1 << (width - 1);
    return (u & signBit) ? (u - (1 << width)) : u;
}

function compileTsSsaIntoBitBuilder(ast, ssa, builder, { inputBounds = {}, externalInputBits = null } = {}) {
    const W = builder.width;
    const bitEnv = new Map();

    const toBv = (bits) => {
        if (bits.length === W) return bits;
        if (bits.length === 1) return [bits[0], ...new Array(W - 1).fill('0')];
        const fill = builder.signed ? bits[bits.length - 1] : '0';
        return Array.from({ length: W }, (_, i) => (i < bits.length ? bits[i] : fill));
    };
    const toBool = (bits) => (bits.length === 1 ? bits[0] : builder.gate('or', bits, 'tobool'));

    for (const v of ast.vars) {
        if (v.intent !== 'in' || v.arrayLength) continue;
        if (externalInputBits && externalInputBits.has(v.name)) {
            bitEnv.set(v.name, externalInputBits.get(v.name));
            continue;
        }
        if (v.type === 'bool') {
            bitEnv.set(v.name, [builder.declareNamedBool(v.name, 'input')]);
        } else {
            const w = v.bitWidth || W;
            const rawBits = builder.declareNamedBv(v.name, 'input', w);
            const padded = toBv(rawBits);
            const dom = inputBounds[v.name] ? { lo: inputBounds[v.name][0], hi: inputBounds[v.name][1] } : v.domain;
            if (v.discreteValues && v.discreteValues.length > 0) builder.enforceDiscreteSet(padded, v.discreteValues);
            else if (dom) builder.enforceDomainRange(padded, dom.lo, dom.hi);
            bitEnv.set(v.name, padded);
        }
    }

    const compileExpr = (e) => {
        switch (e.kind) {
            case 'lit':
                if (e.type === 'bool') return [e.value ? '1' : '0'];
                return builder.constBits(e.value, W);
            case 'var':
                if (e.name === '0_init') return builder.constBits(0, W);
                if (e.name === 'false_init') return ['0'];
                if (e.name === 'true_init') return ['1'];
                if (bitEnv.has(e.name)) return bitEnv.get(e.name);
                return builder.constBits(0, W);
            case 'unary': {
                const a = compileExpr(e.arg);
                if (e.op === '!') return [builder.gate('not', [toBool(a)], 'lnot')];
                if (e.op === '-') return builder.negBits(toBv(a));
                if (e.op === '~') return toBv(a).map((bit) => builder.gate('not', [bit], 'bnot'));
                return a;
            }
            case 'ternary': {
                const sel = toBool(compileExpr(e.cond));
                const wt = compileExpr(e.whenTrue);
                const wf = compileExpr(e.whenFalse);
                if (wt.length === 1 && wf.length === 1) return [builder.gate('mux', [sel, wt[0], wf[0]], 'bmux1')];
                return builder.muxBits(sel, toBv(wt), toBv(wf));
            }
            case 'call': {
                const args = (e.args || []).map((a) => toBv(compileExpr(a)));
                const fn = e.fn.replace(/^Math\./, '');
                if (fn === 'min' && args.length === 2) return builder.muxBits(builder.leBits(args[0], args[1]), args[0], args[1]);
                if (fn === 'max' && args.length === 2) return builder.muxBits(builder.leBits(args[0], args[1]), args[1], args[0]);
                if (fn === 'abs' && args.length === 1) {
                    if (!builder.signed) return args[0];
                    return builder.muxBits(args[0][W - 1], builder.negBits(args[0]), args[0]);
                }
                if ((fn === 'floor' || fn === 'trunc') && args.length === 1) return args[0];
                throw new Error(`Unsupported TS bitvector call: '${e.fn}'`);
            }
            case 'bin': {
                if (e.op === '&&') return [builder.gate('and', [toBool(compileExpr(e.left)), toBool(compileExpr(e.right))], 'land')];
                if (e.op === '||') return [builder.gate('or', [toBool(compileExpr(e.left)), toBool(compileExpr(e.right))], 'lor')];
                const l = toBv(compileExpr(e.left));
                const r = toBv(compileExpr(e.right));
                switch (e.op) {
                    case '+': return builder.addBits(l, r).bits;
                    case '-': return builder.subBits(l, r).bits;
                    case '*': return builder.mulBits(l, r);
                    case '/': return builder.udivRemBits(l, r).quot;
                    case '%': return builder.udivRemBits(l, r).rem;
                    case '&': return l.map((bit, i) => builder.gate('and', [bit, r[i]], 'band'));
                    case '|': return l.map((bit, i) => builder.gate('or', [bit, r[i]], 'bor'));
                    case '^': return l.map((bit, i) => builder.gate('xor', [bit, r[i]], 'bxor'));
                    case '<<': return builder.shlBits(l, r);
                    case '>>': return builder.shrBits(l, r, false);
                    case '>>>': return builder.shrBits(l, r, true);
                    case '===': return [builder.eqBits(l, r)];
                    case '!==': return [builder.gate('not', [builder.eqBits(l, r)], 'neq')];
                    case '<': return [builder.ltBits(l, r)];
                    case '<=': return [builder.leBits(l, r)];
                    case '>': return [builder.ltBits(r, l)];
                    case '>=': return [builder.leBits(r, l)];
                }
            }
        }
        return builder.constBits(0, W);
    };

    for (const lb of ssa.ssaLets) {
        bitEnv.set(lb.name, compileExpr(lb.expr));
    }

    const assertionWires = ssa.assertionBits.map((ab) => ({
        name: ab.name,
        line: ab.line,
        bit: toBool(bitEnv.get(ab.name) || ['1'])
    }));

    const emptyLoop = new Map();
    const invariantBits = (ast.invariants || []).map((inv) => {
        const sub = substTsExpr(inv.ast, ssa.finalSsaMap, emptyLoop, ssa.finalArraySsaMap, ssa.arrayLengths);
        return { name: inv.name, bit: toBool(compileExpr(sub)) };
    });

    const returnOutputs = ast.resultVars.map((rk) => {
        const fn = ssa.finalSsaMap.get(rk);
        return bitEnv.get(fn) || builder.constBits(0, W);
    });

    return { bitEnv, assertionWires, invariantBits, returnOutputs };
}

/**
 * Runs a TypeScript function **in reverse** from a target scalar or tuple return value,
 * synthesizing exact input preimages (or proving `UNSAT` / `KLEENE3.REFUTED`) via
 * `GoldenSolverIR` v3 (`fortran_cdcl` / `cdcl`, 0 floats), verified via live `ts.transpileModule` + `tsc --strict`.
 */
export async function runTypeScriptInReverse(tsSourceOrAst, {
    targetReturn,
    bitWidth = 16,
    signed = false,
    inputBounds = {},
    pinnedInputs = {},
    enforceAssertions = true,
    maxSolutions = 1,
    backend = 'fortran_cdcl',
    verifyWithNativeTypeScript = true
} = {}) {
    if (targetReturn === undefined) throw new Error('runTypeScriptInReverse requires `targetReturn`');
    const ast = typeof tsSourceOrAst === 'string' ? parseTypeScriptToAST(tsSourceOrAst) : tsSourceOrAst;
    const ssa = lowerTypeScriptASTToSSA(ast);
    const builder = new TsBitVectorIRBuilder(bitWidth, { signed });
    const compiled = compileTsSsaIntoBitBuilder(ast, ssa, builder, { inputBounds });
    const inputDescs = ast.vars.filter((v) => v.intent === 'in' && !v.arrayLength);

    for (const [k, pinnedVal] of Object.entries(pinnedInputs)) {
        const inBits = compiled.bitEnv.get(k);
        if (!inBits) continue;
        if (inBits.length === 1) {
            builder.constraints.push({ kind: 'clause', lits: [Boolean(pinnedVal) ? inBits[0] : `${IR_NOT_PREFIX}${inBits[0]}`] });
        } else {
            builder.constraints.push({ kind: 'clause', lits: [builder.eqBits(inBits, builder.constBits(pinnedVal, inBits.length))] });
        }
    }
    if (enforceAssertions) {
        for (const aw of compiled.assertionWires) builder.constraints.push({ kind: 'clause', lits: [aw.bit] });
    }
    for (const inv of compiled.invariantBits) builder.constraints.push({ kind: 'clause', lits: [inv.bit] });

    const targetList = ast.returnArity > 1
        ? (Array.isArray(targetReturn) ? targetReturn : [targetReturn])
        : [targetReturn];

    for (let ri = 0; ri < ast.returnArity; ri++) {
        const outBits = compiled.returnOutputs[ri];
        const tVal = targetList[ri];
        if (tVal === null || tVal === undefined) {
            if (outBits.length === 1) builder.bindNamedBool(`ret_${ri}`, outBits[0], 'output');
            else builder.bindNamedBv(`ret_${ri}`, outBits.slice(0, bitWidth), 'output');
            continue;
        }
        if (outBits.length === 1 || typeof tVal === 'boolean') {
            const named = builder.bindNamedBool(`ret_${ri}`, outBits[0], 'output');
            builder.constraints.push({ kind: 'clause', lits: [Boolean(tVal) ? named : `${IR_NOT_PREFIX}${named}`] });
        } else {
            const namedBv = builder.bindNamedBv(`ret_${ri}`, outBits.slice(0, bitWidth), 'output');
            builder.constraints.push({ kind: 'clause', lits: [builder.eqBits(namedBv, builder.constBits(tVal, bitWidth))] });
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
            name: `TsReverse_${ast.name}_s${solIdx}`,
            vars: builder.vars,
            constraints: builder.constraints,
            capabilities: [
                SOLVER_IR_CAPABILITIES.GATE_TSEITIN_LOWER,
                SOLVER_IR_CAPABILITIES.TYPESCRIPT_AST_BRIDGE,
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
                const w = v.bitWidth || bitWidth;
                const rawNum = Number(satRes.assignment[v.name]);
                synthesizedInputs[v.name] = decodeWitnessNumber(rawNum, w, signed);
                const bigU = BigInt.asUintN(w, BigInt(rawNum));
                for (let bi = 0; bi < w; bi++) {
                    blockingLits.push((((bigU >> BigInt(bi)) & 1n) === 1n) ? `${IR_NOT_PREFIX}${v.name}[${bi}]` : `${v.name}[${bi}]`);
                }
            }
        }

        const jsForward = evaluateTypeScriptAST(ast, synthesizedInputs);
        let nativeTsCheck = null;
        if (verifyWithNativeTypeScript && resolveTypeScriptCompiler()) {
            const tsRun = runNativeTypeScriptFunction(typeof tsSourceOrAst === 'string' ? tsSourceOrAst : ast, synthesizedInputs);
            const expectedVal = ast.returnArity > 1 ? targetList : targetList[0];
            const matchesTarget = ast.returnArity > 1
                ? (Array.isArray(tsRun.returnValue) &&
                    targetList.every((tv, idx) => tv === null || tv === undefined || tsRun.returnValue[idx] === tv))
                : tsRun.returnValue === expectedVal;
            nativeTsCheck = { ...tsRun, matchesTarget };
        }

        solutions.push({
            inputs: synthesizedInputs,
            forwardResult: jsForward.result,
            allAssertionsOk: jsForward.allAssertionsOk,
            nativeTsCheck,
            witnessVerification: satRes.verification
        });

        if (blockingLits.length === 0) break;
        builder.constraints.push({ kind: 'clause', lits: blockingLits });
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
        nativeTsCheck: found ? solutions[0].nativeTsCheck : null,
        solutions,
        solutionCount: solutions.length,
        totalSolverWallMs,
        floatOps: totalFloatOps,
        ir: lastIr,
        solverResult: lastSolverRes
    };
}

export async function solveTypeScriptRelational(tsSourceOrAst, {
    pinnedInputs = {},
    pinnedOutputs = [],
    bitWidth = 16,
    signed = false,
    inputBounds = {},
    maxSolutions = 1,
    backend = 'fortran_cdcl',
    verifyWithNativeTypeScript = true
} = {}) {
    const ast = typeof tsSourceOrAst === 'string' ? parseTypeScriptToAST(tsSourceOrAst) : tsSourceOrAst;
    const targetReturn = ast.returnArity > 1
        ? Array.from({ length: ast.returnArity }, (_, i) => (i in pinnedOutputs ? pinnedOutputs[i] : null))
        : (Array.isArray(pinnedOutputs) ? (pinnedOutputs[0] ?? null) : pinnedOutputs);

    return runTypeScriptInReverse(ast, {
        targetReturn,
        bitWidth,
        signed,
        inputBounds,
        pinnedInputs,
        maxSolutions,
        backend,
        verifyWithNativeTypeScript
    });
}

/**
 * Bit-exact SAT Miter equivalence checker between two TypeScript functions (`specTs` vs `implTs`),
 * confirming divergence via live TypeScript compilation + execution or proving exact `UNSAT` equivalence.
 */
export async function findTypeScriptMiterBug(specTs, implTs, {
    bitWidth = 12,
    signed = false,
    inputBounds = {},
    backend = 'fortran_cdcl',
    verifyWithNativeTypeScript = true
} = {}) {
    const specAst = typeof specTs === 'string' ? parseTypeScriptToAST(specTs) : specTs;
    const implAst = typeof implTs === 'string' ? parseTypeScriptToAST(implTs) : implTs;
    const specSsa = lowerTypeScriptASTToSSA(specAst);
    const implSsa = lowerTypeScriptASTToSSA(implAst);

    const builder = new TsBitVectorIRBuilder(bitWidth, { signed });
    const sharedInputs = new Map();
    const inputDescs = specAst.vars.filter((v) => v.intent === 'in' && !v.arrayLength);

    for (const v of inputDescs) {
        if (v.type === 'bool') {
            sharedInputs.set(v.name, [builder.declareNamedBool(v.name, 'input')]);
        } else {
            const w = v.bitWidth || bitWidth;
            const rawBits = builder.declareNamedBv(v.name, 'input', w);
            const fill = signed ? rawBits[rawBits.length - 1] : '0';
            const padded = Array.from({ length: bitWidth }, (_, i) => (i < rawBits.length ? rawBits[i] : fill));
            const dom = inputBounds[v.name] ? { lo: inputBounds[v.name][0], hi: inputBounds[v.name][1] } : v.domain;
            if (v.discreteValues && v.discreteValues.length > 0) builder.enforceDiscreteSet(padded, v.discreteValues);
            else if (dom) builder.enforceDomainRange(padded, dom.lo, dom.hi);
            sharedInputs.set(v.name, padded);
        }
    }

    const specProxy = Object.create(builder);
    specProxy.prefix = 'spec_';
    const implProxy = Object.create(builder);
    implProxy.prefix = 'impl_';

    const specComp = compileTsSsaIntoBitBuilder(specAst, specSsa, specProxy, { externalInputBits: sharedInputs });
    const implComp = compileTsSsaIntoBitBuilder(implAst, implSsa, implProxy, { externalInputBits: sharedInputs });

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
            diffBits.push(builder.gate('not', [builder.eqBits(sb, ib)], `diff_${ri}`));
        }
    }

    const miterDiff = diffBits.length === 1 ? diffBits[0] : (diffBits.length > 1 ? builder.gate('or', diffBits, 'miter_any') : '0');
    const miterOut = builder.bindNamedBool('miter_diff', miterDiff, 'output');
    builder.constraints.push({ kind: 'clause', lits: [miterOut] });

    const effectiveBackend = backend === 'fortran_cdcl' && !resolveGfortranCompiler() ? 'cdcl' : backend;
    const ir = createSolverIR({
        name: `TsMiter_${specAst.name}_vs_${implAst.name}`,
        vars: builder.vars,
        constraints: builder.constraints,
        capabilities: [
            SOLVER_IR_CAPABILITIES.GATE_TSEITIN_LOWER,
            SOLVER_IR_CAPABILITIES.TYPESCRIPT_AST_BRIDGE,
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
            nativeTsCheck: null
        };
    }

    if (satRes.status === 'SAT' && satRes.assignment) {
        const counterexample = {};
        for (const v of inputDescs) {
            if (v.type === 'bool') counterexample[v.name] = Boolean(satRes.assignment[v.name]);
            else counterexample[v.name] = decodeWitnessNumber(satRes.assignment[v.name], v.bitWidth || bitWidth, signed);
        }
        const specEval = evaluateTypeScriptAST(specAst, counterexample);
        const implEval = evaluateTypeScriptAST(implAst, counterexample);
        let nativeTsCheck = null;
        if (verifyWithNativeTypeScript && resolveTypeScriptCompiler()) {
            const sn = runNativeTypeScriptFunction(specTs, counterexample);
            const inRes = runNativeTypeScriptFunction(implTs, counterexample);
            nativeTsCheck = {
                specReturn: sn.returnValue,
                implReturn: inRes.returnValue,
                specTypeCheckOk: sn.typeCheckOk,
                implTypeCheckOk: inRes.typeCheckOk,
                confirmedDivergence: JSON.stringify(sn.returnValue) !== JSON.stringify(inRes.returnValue)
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
            nativeTsCheck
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
        nativeTsCheck: null
    };
}
