/**
 * GoldenSolverIR (v3): Standalone AST-First Canonical Solver IR, EDA/DIMACS Importers,
 * Multi-Backend Portfolio Dispatcher & Independent Kleene-3 Witness Certifier.
 *
 * Strictly additive and 100% non-breaking: leaves `GoldenProcessSpec.js` (`v2`) untouched
 * while providing `liftProcessSpecV2ToIR(specV2)` for seamless upgrades.
 *
 * Supported first-class variable types:
 *   - `bool`     : binary variable in `{0, 1}`
 *   - `domain`   : finite multi-valued variable in `0 .. domainSize - 1` (`linear` | `periodic`)
 *   - `crt`      : 22-bit modular variable in `Z / M_CRT Z` (`M_CRT = 3,523,065`)
 *   - `bv`       : fixed-width bitvector (`name[0] .. name[width - 1]`, LSB-first)
 *   - `rational` : exact rational variable `num / den` (`BigInt`, for `linear_eq` / Dixon)
 *   - `array`    : indexed bus/array of `bool | domain | crt | bv | rational`
 *
 * Supported first-class constraints (lowered directly, never post-hoc CPU filtered):
 *   - `clause`           : disjunctive Boolean clause (`lits`)
 *   - `gate`             : `and | or | nand | nor | xor | xnor | not | buf | mux | maj3`
 *   - `xor_eq`           : affine parity equation over GF(2) (`vars`, `rhs` in `{0, 1}`)
 *   - `forbid_equal`     : `u != v` (works for `domain`, `crt`, or `bool`)
 *   - `forbid_pair`      : `!(u == cu && v == cv)` (`domain` / `bool`)
 *   - `forbid_crosstalk` : `dist(u, v) > radius` (`linear` or `periodic` cyclic distance)
 *   - `all_different`    : pairwise distinct across `vars` (emits cliques for exact StateWord)
 *   - `at_most_one`      : Sinz sequential counter (`O(n)` clauses for `n > 4`)
 *   - `pb_le`            : exact pseudo-Boolean `sum(weight_i * lit_i) <= bound`
 *   - `crt_neq_diff`     : modular residue separation over `Z / M_CRT Z`
 *   - `linear_eq`        : exact integer/rational linear equation `sum(coeff_i * var_i) == rhs`
 */

import { createHash } from 'node:crypto';
import {
    solveBandCDCLGloat252,
    solveSatProbSatGloat252,
    solve3SatProbSatGloat252GPU,
    solveCspPAWSGloat252Band,
    solveCspPAWSGloat252GPU,
    runQuantumBandBackpropGloat252,
    detectXorClauses,
    solveGF2GaussianXor,
    solvePisanoCRTCsp,
    PISANO_CRT_MODULUS,
    PISANO_CRT_MODULI_5,
    REGULAR_LARGE_FIB18
} from './GoldenBooleanLogic.js';
import { solveGoldenStateWordCSP } from './GoldenCSP.js';
import {
    solveGAdicDixon,
    verifyExactRationalSolution,
    gcdBigInt,
    lcmBigInt
} from '../math/GAdicHenselDixonSolver.js';
import {
    POSITIVE_CAPABILITIES,
    KLEENE3
} from './GoldenCapabilities.js';

export { POSITIVE_CAPABILITIES };

export const GOLDEN_SOLVER_IR_FORMAT = 'numerak-golden-solver-ir-v3';

export const SOLVER_IR_CAPABILITIES = Object.freeze({
    ...POSITIVE_CAPABILITIES,
    PROBSAT_GPU_3SAT: 'probsat_gpu_3sat',
    PROBSAT_CPU: 'probsat_cpu',
    BAND_BP_GLOAT252: 'band_bp_gloat252',
    GF2_GAUSSIAN_XOR: 'gf2_gaussian_xor',
    PISANO_CRT_CSP: 'pisano_crt_csp',
    GADIC_DIXON_LINEAR: 'gadic_dixon_linear',
    VIG_PURE_INT_REINDEX: 'vig_pure_int_reindex',
    WIDE_BIAS_FIB18: 'wide_bias_fib18',
    STATEWORD_EXACT_CSP: 'stateword_exact_csp',
    GATE_TSEITIN_LOWER: 'gate_tseitin_lower',
    HIERARCHICAL_MODULES: 'hierarchical_modules',
    LINGO_SEAL_EXPORT: 'lingo_seal_export',
    FORTRAN_NATIVE_CDCL: 'fortran_native_cdcl',
    FORTRAN_AST_BRIDGE: 'fortran_ast_bridge',
    PYTHON_AST_BRIDGE: 'python_ast_bridge',
    RUST_AST_BRIDGE: 'rust_ast_bridge',
    TYPESCRIPT_AST_BRIDGE: 'typescript_ast_bridge',
    TYPESCRIPT_TYPE_SOLVER: 'typescript_type_solver',
    KLEENE3_X_HAZARD_DUALRAIL: 'kleene3_x_hazard_dualrail',
    COMPOSITIONAL_TILED_SMT: 'compositional_tiled_smt',
    YOSYS_VERILOG_WORDLEVEL: 'yosys_verilog_wordlevel'
});

const KNOWN_CAPABILITY_SET = new Set(Object.values(SOLVER_IR_CAPABILITIES));

export const SUPPORTED_VAR_TYPES = Object.freeze([
    'bool', 'domain', 'crt', 'bv', 'rational', 'array'
]);

export const SUPPORTED_GATES = Object.freeze([
    'and', 'or', 'nand', 'nor', 'xor', 'xnor', 'not', 'buf', 'mux', 'maj3'
]);

export const SUPPORTED_CONSTRAINTS = Object.freeze([
    'clause',
    'gate',
    'xor_eq',
    'forbid_equal',
    'forbid_pair',
    'forbid_crosstalk',
    'all_different',
    'at_most_one',
    'pb_le',
    'crt_neq_diff',
    'linear_eq'
]);

export { KLEENE3 };

// ---------------------------------------------------------------------------
// 1. Literal & Exact Rational Helpers
// ---------------------------------------------------------------------------

/**
 * Normalizes a literal reference to `{ isConst, value }` or `{ isConst: false, name, neg }`.
 * Accepts `'a'`, `'!a'`, `'~a'`, `'-a'`, `'bus[3]'`, `'!bus[3]'`, `{ var, neg }`, `0`, `1`, `true`, `false`.
 */
export function parseLitRef(ref) {
    if (ref === true || ref === 1 || ref === '1' || ref === 'true') {
        return { isConst: true, value: 1 };
    }
    if (ref === false || ref === 0 || ref === '0' || ref === 'false') {
        return { isConst: true, value: 0 };
    }
    if (typeof ref === 'string') {
        const s = ref.trim();
        if (s.length === 0) throw new Error('Empty literal reference');
        const c0 = s[0];
        if (c0 === '!' || c0 === '~' || c0 === '-') {
            const inner = s.slice(1).trim();
            if (inner === '0' || inner === 'false') return { isConst: true, value: 1 };
            if (inner === '1' || inner === 'true') return { isConst: true, value: 0 };
            return { isConst: false, name: inner, neg: true };
        }
        return { isConst: false, name: s, neg: false };
    }
    if (ref && typeof ref === 'object' && typeof ref.var === 'string') {
        return { isConst: false, name: ref.var.trim(), neg: Boolean(ref.neg) };
    }
    throw new Error(`Invalid literal reference: ${JSON.stringify(ref)}`);
}

function remapLitRef(ref, mapName) {
    const p = parseLitRef(ref);
    if (p.isConst) return p.value;
    const mapped = mapName(p.name);
    if (mapped === 0 || mapped === 1 || mapped === '0' || mapped === '1') {
        const v = Number(mapped) & 1;
        return p.neg ? (v ^ 1) : v;
    }
    const mp = parseLitRef(mapped);
    if (mp.isConst) return p.neg ? (mp.value ^ 1) : mp.value;
    const neg = p.neg !== mp.neg;
    return neg ? `!${mp.name}` : mp.name;
}

function toRationalBig(x) {
    if (x && typeof x === 'object' && 'num' in x && 'den' in x) {
        let num = BigInt(x.num);
        let den = BigInt(x.den);
        if (den === 0n) throw new RangeError('Rational denominator cannot be zero');
        if (den < 0n) { num = -num; den = -den; }
        const g = gcdBigInt(num, den);
        return { num: num / g, den: den / g };
    }
    if (typeof x === 'string' && x.includes('/')) {
        const [ns, ds] = x.split('/');
        return toRationalBig({ num: BigInt(ns.trim()), den: BigInt(ds.trim()) });
    }
    if (typeof x === 'bigint') return { num: x, den: 1n };
    if (typeof x === 'number' && Number.isInteger(x)) return { num: BigInt(x), den: 1n };
    throw new RangeError(`Expected exact integer or rational {num, den}, got ${JSON.stringify(x)}`);
}

function formatRational(q) {
    return q.den === 1n ? q.num.toString() : `${q.num.toString()}/${q.den.toString()}`;
}

function canonicalModuleMap(modules) {
    const map = new Map();
    if (!modules) return map;
    if (Array.isArray(modules)) {
        for (const m of modules) {
            if (m && typeof m.name === 'string') map.set(m.name, m);
        }
    } else if (typeof modules === 'object') {
        for (const [k, v] of Object.entries(modules)) {
            if (v && typeof v === 'object') map.set(v.name || k, { ...v, name: v.name || k });
        }
    }
    return map;
}

// ---------------------------------------------------------------------------
// 2. Deterministic Flattening of Arrays, Bitvectors & Hierarchical Modules
// ---------------------------------------------------------------------------

function expandVarDecl(decl, prefix, bandOffset, outScalars, outMeta) {
    const fullName = prefix ? `${prefix}.${decl.name}` : decl.name;
    const baseBand = Math.max(0, ((decl.band ?? 0) | 0) + bandOffset);
    const role = decl.role || 'internal';
    const topology = decl.topology === 'periodic' ? 'periodic' : 'linear';

    if (decl.type === 'bool' || decl.type === 'rational') {
        outScalars.push({ name: fullName, type: decl.type, band: baseBand, role, fixed: decl.fixed });
        outMeta.push({ name: fullName, type: decl.type, role, band: baseBand });
        return;
    }
    if (decl.type === 'domain') {
        const domainSize = decl.domainSize | 0;
        outScalars.push({
            name: fullName,
            type: 'domain',
            domainSize,
            topology,
            band: baseBand,
            role,
            values: Array.isArray(decl.values) ? [...decl.values] : null,
            fixed: Number.isInteger(decl.fixed) ? decl.fixed : undefined
        });
        outMeta.push({ name: fullName, type: 'domain', domainSize, topology, role, band: baseBand });
        return;
    }
    if (decl.type === 'crt') {
        const modulus = decl.modulus ?? PISANO_CRT_MODULUS;
        outScalars.push({ name: fullName, type: 'crt', modulus, band: baseBand, role });
        outMeta.push({ name: fullName, type: 'crt', modulus, role, band: baseBand });
        return;
    }
    if (decl.type === 'bv') {
        const width = decl.width | 0;
        const bits = [];
        for (let b = 0; b < width; b++) {
            const bn = `${fullName}[${b}]`;
            bits.push(bn);
            outScalars.push({
                name: bn,
                type: 'bool',
                band: baseBand,
                role,
                parentBus: fullName,
                bitIndex: b
            });
        }
        outMeta.push({ name: fullName, type: 'bv', width, bits, role, band: baseBand });
        return;
    }
    if (decl.type === 'array') {
        const length = decl.length | 0;
        const elemType = decl.elemType;
        const elems = [];
        for (let i = 0; i < length; i++) {
            const en = `${fullName}[${i}]`;
            elems.push(en);
            expandVarDecl(
                {
                    name: `${decl.name}[${i}]`,
                    type: elemType,
                    domainSize: decl.domainSize,
                    width: decl.width,
                    modulus: decl.modulus,
                    topology,
                    band: decl.band ?? 0,
                    role
                },
                prefix,
                bandOffset,
                outScalars,
                outMeta
            );
        }
        outMeta.push({ name: fullName, type: 'array', elemType, length, elems, role, band: baseBand });
    }
}

function remapConstraint(c, mapName, bandOffset, scopePath) {
    const tag = scopePath ? { origin: scopePath } : {};
    const band = Number.isInteger(c.band) ? Math.max(0, c.band + bandOffset) : undefined;
    const withBand = (obj) => (band !== undefined ? { ...obj, band, ...tag } : { ...obj, ...tag });

    switch (c.kind) {
        case 'clause':
            return withBand({ kind: 'clause', lits: c.lits.map((l) => remapLitRef(l, mapName)) });
        case 'gate': {
            if (c.gate === 'mux' && c.sel !== undefined) {
                return withBand({
                    kind: 'gate',
                    gate: 'mux',
                    out: remapLitRef(c.out, mapName),
                    inputs: [
                        remapLitRef(c.sel, mapName),
                        remapLitRef(c.d1, mapName),
                        remapLitRef(c.d0, mapName)
                    ]
                });
            }
            return withBand({
                kind: 'gate',
                gate: c.gate,
                out: remapLitRef(c.out, mapName),
                inputs: (c.inputs || []).map((l) => remapLitRef(l, mapName))
            });
        }
        case 'xor_eq':
            return withBand({
                kind: 'xor_eq',
                vars: c.vars.map((l) => remapLitRef(l, mapName)),
                rhs: (c.rhs ?? 0) & 1
            });
        case 'forbid_equal':
            return withBand({ kind: 'forbid_equal', u: mapName(c.u), v: mapName(c.v) });
        case 'forbid_pair':
            return withBand({
                kind: 'forbid_pair',
                u: mapName(c.u),
                cu: c.cu | 0,
                v: mapName(c.v),
                cv: c.cv | 0
            });
        case 'forbid_crosstalk':
            return withBand({
                kind: 'forbid_crosstalk',
                u: mapName(c.u),
                v: mapName(c.v),
                radius: (c.radius ?? 1) | 0,
                periodic: c.periodic
            });
        case 'all_different':
            return withBand({ kind: 'all_different', vars: c.vars.map((v) => mapName(v)) });
        case 'at_most_one':
            return withBand({ kind: 'at_most_one', lits: c.lits.map((l) => remapLitRef(l, mapName)) });
        case 'pb_le':
            return withBand({
                kind: 'pb_le',
                terms: c.terms.map((t) => ({ lit: remapLitRef(t.lit, mapName), weight: t.weight | 0 })),
                bound: c.bound | 0
            });
        case 'crt_neq_diff':
            return withBand({
                kind: 'crt_neq_diff',
                u: mapName(c.u),
                v: mapName(c.v),
                forbidEqual: Boolean(c.forbidEqual),
                forbidDiff: c.forbidDiff ?? c.diff,
                residueWise: c.residueWise !== false
            });
        case 'linear_eq':
            return withBand({
                kind: 'linear_eq',
                terms: c.terms.map((t) => ({ var: mapName(t.var), coeff: t.coeff })),
                rhs: c.rhs
            });
        default:
            return withBand({ ...c });
    }
}

/**
 * Deterministically flattens hierarchical `modules`/`instances`, `array` buses, and `bv`
 * bitvectors into scalar variable descriptors and flat constraints.
 */
export function flattenSolverIR(ir) {
    const modMap = canonicalModuleMap(ir.modules);
    const scalars = [];
    const varMeta = [];
    const constraints = [];
    const scalarByName = new Map();

    const registerScalars = (newScalars) => {
        for (const s of newScalars) {
            if (scalarByName.has(s.name)) {
                throw new Error(`Duplicate scalar variable '${s.name}' during IR flattening`);
            }
            scalarByName.set(s.name, s);
            scalars.push(s);
        }
    };

    // Top-level variables
    const topScalars = [];
    for (const v of (ir.vars || [])) {
        expandVarDecl(v, '', 0, topScalars, varMeta);
    }
    registerScalars(topScalars);

    // Top-level constraints
    for (const c of (ir.constraints || [])) {
        constraints.push(remapConstraint(c, (n) => n, 0, ''));
    }

    // Recursive deterministic instantiation with cycle detection
    const instantiate = (inst, parentPrefix, parentMapName, parentBandOffset, stack) => {
        const mod = modMap.get(inst.module);
        if (!mod) {
            throw new Error(`Unknown module '${inst.module}' referenced by instance '${inst.name}'`);
        }
        if (stack.has(inst.module)) {
            throw new Error(`Recursive module instantiation cycle detected involving '${inst.module}'`);
        }
        const instPath = parentPrefix ? `${parentPrefix}.${inst.name}` : inst.name;
        const bandOffset = parentBandOffset + ((inst.bandOffset ?? 0) | 0);
        const portSet = new Set(mod.ports || []);
        const connect = inst.connect || {};

        for (const p of portSet) {
            if (!(p in connect)) {
                throw new Error(`Instance '${instPath}' of module '${inst.module}' is missing connection for port '${p}'`);
            }
        }

        // Expand internal (non-port) variables
        const localScalars = [];
        for (const v of (mod.vars || [])) {
            if (portSet.has(v.name)) continue;
            expandVarDecl(v, instPath, bandOffset, localScalars, varMeta);
        }
        registerScalars(localScalars);

        const localMapName = (sig) => {
            if (typeof sig !== 'string') return sig;
            // Exact port match
            if (portSet.has(sig)) {
                const target = connect[sig];
                if (typeof target === 'number' || typeof target === 'boolean') return target;
                const tp = parseLitRef(target);
                if (tp.isConst) return tp.value;
                const resolved = parentMapName(tp.name);
                return tp.neg ? `!${resolved}` : resolved;
            }
            // Indexed bit/element of a port bus (e.g. `a[2]` when `a` is a port connected to `busA`)
            const br = sig.indexOf('[');
            if (br > 0) {
                const base = sig.slice(0, br);
                const suffix = sig.slice(br);
                if (portSet.has(base)) {
                    const target = connect[base];
                    if (typeof target === 'string') return parentMapName(`${target}${suffix}`);
                }
            }
            return `${instPath}.${sig}`;
        };

        const nextStack = new Set(stack);
        nextStack.add(inst.module);

        for (const sub of (mod.instances || [])) {
            instantiate(sub, instPath, localMapName, bandOffset, nextStack);
        }
        for (const c of (mod.constraints || [])) {
            constraints.push(remapConstraint(c, localMapName, bandOffset, instPath));
        }
    };

    for (const inst of (ir.instances || [])) {
        instantiate(inst, '', (n) => n, 0, new Set());
    }

    return {
        name: ir.name,
        scalars,
        scalarByName,
        varMeta,
        constraints
    };
}

// ---------------------------------------------------------------------------
// 3. Static IR Validation & Constructor
// ---------------------------------------------------------------------------

function inferRequiredCapabilities(ir, flat) {
    const req = new Set([SOLVER_IR_CAPABILITIES.CORE_K3, SOLVER_IR_CAPABILITIES.GLOAT_UNIFORM_252]);
    if ((ir.instances && ir.instances.length > 0) || canonicalModuleMap(ir.modules).size > 0) {
        req.add(SOLVER_IR_CAPABILITIES.HIERARCHICAL_MODULES);
    }
    for (const s of flat.scalars) {
        if (s.type === 'crt') req.add(SOLVER_IR_CAPABILITIES.PISANO_CRT_CSP);
        if (s.type === 'rational') req.add(SOLVER_IR_CAPABILITIES.GADIC_DIXON_LINEAR);
    }
    for (const c of flat.constraints) {
        if (c.kind === 'gate') req.add(SOLVER_IR_CAPABILITIES.GATE_TSEITIN_LOWER);
        if (c.kind === 'xor_eq') req.add(SOLVER_IR_CAPABILITIES.GF2_GAUSSIAN_XOR);
        if (c.kind === 'crt_neq_diff') req.add(SOLVER_IR_CAPABILITIES.PISANO_CRT_CSP);
        if (c.kind === 'linear_eq') req.add(SOLVER_IR_CAPABILITIES.GADIC_DIXON_LINEAR);
        if (c.kind === 'forbid_equal' || c.kind === 'forbid_pair' || c.kind === 'forbid_crosstalk' || c.kind === 'all_different') {
            req.add(SOLVER_IR_CAPABILITIES.PAWS_GLOAT252);
        }
        if (c.kind === 'clause' || c.kind === 'at_most_one' || c.kind === 'pb_le') {
            req.add(SOLVER_IR_CAPABILITIES.B_PHI_LOGIC);
        }
    }
    return [...req].sort();
}

/**
 * Validates a `GoldenSolverIR` v3 object structurally, semantically, and against the
 * monotone positive capability lattice (`SOLVER_IR_CAPABILITIES`).
 */
export function validateSolverIR(ir, { strictCapabilities = false } = {}) {
    const errors = [];
    const warnings = [];
    if (!ir || typeof ir !== 'object') {
        return { valid: false, errors: ['IR must be a non-null object'], warnings, requiredCapabilities: [], stats: null };
    }
    if (ir.format && ir.format !== GOLDEN_SOLVER_IR_FORMAT) {
        errors.push(`Unsupported IR format '${ir.format}'; expected '${GOLDEN_SOLVER_IR_FORMAT}'`);
    }
    if (!ir.name || typeof ir.name !== 'string') {
        errors.push('IR requires a non-empty string name');
    }

    const validateVarDecl = (v, ctx) => {
        if (!v || typeof v.name !== 'string' || !v.name.trim()) {
            errors.push(`${ctx}: variable missing valid name`);
            return;
        }
        if (!SUPPORTED_VAR_TYPES.includes(v.type)) {
            errors.push(`${ctx}.${v.name}: unsupported var type '${v.type}'`);
            return;
        }
        if (v.type === 'domain' && (!Number.isInteger(v.domainSize) || v.domainSize < 1)) {
            errors.push(`${ctx}.${v.name}: domain var requires integer domainSize >= 1`);
        }
        if (v.type === 'domain' && v.fixed !== undefined && (!Number.isInteger(v.fixed) || v.fixed < 0 || v.fixed >= v.domainSize)) {
            errors.push(`${ctx}.${v.name}: fixed value ${v.fixed} out of range 0..${v.domainSize - 1}`);
        }
        if (v.type === 'bv' && (!Number.isInteger(v.width) || v.width < 1)) {
            errors.push(`${ctx}.${v.name}: bv var requires integer width >= 1`);
        }
        if (v.type === 'crt' && v.modulus !== undefined && v.modulus !== PISANO_CRT_MODULUS) {
            errors.push(`${ctx}.${v.name}: crt modulus must be ${PISANO_CRT_MODULUS}, got ${v.modulus}`);
        }
        if (v.type === 'array') {
            if (!Number.isInteger(v.length) || v.length < 1) {
                errors.push(`${ctx}.${v.name}: array requires integer length >= 1`);
            }
            if (!['bool', 'domain', 'crt', 'bv', 'rational'].includes(v.elemType)) {
                errors.push(`${ctx}.${v.name}: invalid array elemType '${v.elemType}'`);
            }
            if (v.elemType === 'domain' && (!Number.isInteger(v.domainSize) || v.domainSize < 1)) {
                errors.push(`${ctx}.${v.name}: domain array requires integer domainSize >= 1`);
            }
            if (v.elemType === 'bv' && (!Number.isInteger(v.width) || v.width < 1)) {
                errors.push(`${ctx}.${v.name}: bv array requires integer width >= 1`);
            }
        }
    };

    for (const v of (ir.vars || [])) validateVarDecl(v, 'vars');
    for (const [mName, mod] of canonicalModuleMap(ir.modules).entries()) {
        for (const v of (mod.vars || [])) validateVarDecl(v, `module:${mName}`);
    }

    if (Array.isArray(ir.capabilities)) {
        for (const cap of ir.capabilities) {
            if (!KNOWN_CAPABILITY_SET.has(cap)) {
                errors.push(`Unknown positive capability '${cap}'`);
            }
        }
    }

    let flat = null;
    if (errors.length === 0) {
        try {
            flat = flattenSolverIR(ir);
        } catch (err) {
            errors.push(err.message);
        }
    }

    const byVarType = {};
    const byConstraintKind = {};
    let requiredCapabilities = [];

    if (flat) {
        for (const s of flat.scalars) {
            byVarType[s.type] = (byVarType[s.type] || 0) + 1;
        }
        const checkBoolLit = (ref, ctx) => {
            try {
                const p = parseLitRef(ref);
                if (p.isConst) return;
                const sc = flat.scalarByName.get(p.name);
                if (!sc) errors.push(`${ctx}: unknown variable '${p.name}'`);
                else if (sc.type !== 'bool') errors.push(`${ctx}: variable '${p.name}' must be 'bool', got '${sc.type}'`);
            } catch (e) {
                errors.push(`${ctx}: ${e.message}`);
            }
        };
        const checkVar = (name, allowedTypes, ctx) => {
            const sc = flat.scalarByName.get(name);
            if (!sc) { errors.push(`${ctx}: unknown variable '${name}'`); return null; }
            if (!allowedTypes.includes(sc.type)) {
                errors.push(`${ctx}: variable '${name}' has type '${sc.type}', expected ${allowedTypes.join('|')}`);
                return null;
            }
            return sc;
        };

        for (let i = 0; i < flat.constraints.length; i++) {
            const c = flat.constraints[i];
            const ctx = `constraints[${i}]${c.origin ? `(${c.origin})` : ''}`;
            if (!c || !SUPPORTED_CONSTRAINTS.includes(c.kind)) {
                errors.push(`${ctx}: unsupported constraint kind '${c?.kind}'`);
                continue;
            }
            byConstraintKind[c.kind] = (byConstraintKind[c.kind] || 0) + 1;

            switch (c.kind) {
                case 'clause':
                    if (!Array.isArray(c.lits)) errors.push(`${ctx}: clause requires lits array`);
                    else c.lits.forEach((l) => checkBoolLit(l, ctx));
                    break;
                case 'gate':
                    if (!SUPPORTED_GATES.includes(c.gate)) errors.push(`${ctx}: unsupported gate '${c.gate}'`);
                    checkBoolLit(c.out, `${ctx}.out`);
                    if (!Array.isArray(c.inputs) || c.inputs.length === 0) {
                        errors.push(`${ctx}: gate requires non-empty inputs array`);
                    } else {
                        if ((c.gate === 'not' || c.gate === 'buf') && c.inputs.length !== 1) {
                            errors.push(`${ctx}: gate '${c.gate}' expects 1 input, got ${c.inputs.length}`);
                        }
                        if ((c.gate === 'mux' || c.gate === 'maj3') && c.inputs.length !== 3) {
                            errors.push(`${ctx}: gate '${c.gate}' expects 3 inputs, got ${c.inputs.length}`);
                        }
                        c.inputs.forEach((l) => checkBoolLit(l, `${ctx}.inputs`));
                    }
                    break;
                case 'xor_eq':
                    if (!Array.isArray(c.vars) || c.vars.length === 0) errors.push(`${ctx}: xor_eq requires non-empty vars`);
                    else c.vars.forEach((l) => checkBoolLit(l, ctx));
                    if (c.rhs !== 0 && c.rhs !== 1) errors.push(`${ctx}: xor_eq rhs must be 0 or 1`);
                    break;
                case 'forbid_equal':
                    checkVar(c.u, ['domain', 'crt', 'bool'], `${ctx}.u`);
                    checkVar(c.v, ['domain', 'crt', 'bool'], `${ctx}.v`);
                    if (c.u === c.v) errors.push(`${ctx}: self-forbid_equal on '${c.u}'`);
                    break;
                case 'forbid_pair': {
                    const su = checkVar(c.u, ['domain', 'bool'], `${ctx}.u`);
                    const sv = checkVar(c.v, ['domain', 'bool'], `${ctx}.v`);
                    const du = su ? (su.type === 'bool' ? 2 : su.domainSize) : 0;
                    const dv = sv ? (sv.type === 'bool' ? 2 : sv.domainSize) : 0;
                    if (su && (!Number.isInteger(c.cu) || c.cu < 0 || c.cu >= du)) {
                        errors.push(`${ctx}: cu=${c.cu} out of range 0..${du - 1}`);
                    }
                    if (sv && (!Number.isInteger(c.cv) || c.cv < 0 || c.cv >= dv)) {
                        errors.push(`${ctx}: cv=${c.cv} out of range 0..${dv - 1}`);
                    }
                    break;
                }
                case 'forbid_crosstalk':
                    checkVar(c.u, ['domain'], `${ctx}.u`);
                    checkVar(c.v, ['domain'], `${ctx}.v`);
                    if (!Number.isInteger(c.radius) || c.radius < 0) errors.push(`${ctx}: radius must be integer >= 0`);
                    break;
                case 'all_different':
                    if (!Array.isArray(c.vars) || c.vars.length < 2) errors.push(`${ctx}: all_different needs >= 2 vars`);
                    else c.vars.forEach((vn) => checkVar(vn, ['domain', 'crt', 'bool'], ctx));
                    break;
                case 'at_most_one':
                    if (!Array.isArray(c.lits)) errors.push(`${ctx}: at_most_one requires lits array`);
                    else c.lits.forEach((l) => checkBoolLit(l, ctx));
                    break;
                case 'pb_le':
                    if (!Array.isArray(c.terms)) errors.push(`${ctx}: pb_le requires terms array`);
                    else {
                        for (const t of c.terms) {
                            checkBoolLit(t.lit, ctx);
                            if (!Number.isInteger(t.weight)) errors.push(`${ctx}: pb_le weight must be integer`);
                        }
                    }
                    if (!Number.isInteger(c.bound)) errors.push(`${ctx}: pb_le bound must be integer`);
                    break;
                case 'crt_neq_diff':
                    checkVar(c.u, ['crt'], `${ctx}.u`);
                    checkVar(c.v, ['crt'], `${ctx}.v`);
                    if (c.forbidDiff !== undefined && !Number.isInteger(c.forbidDiff)) {
                        errors.push(`${ctx}: crt_neq_diff forbidDiff must be integer`);
                    }
                    break;
                case 'linear_eq':
                    if (!Array.isArray(c.terms) || c.terms.length === 0) errors.push(`${ctx}: linear_eq requires terms`);
                    else {
                        for (const t of c.terms) {
                            checkVar(t.var, ['rational'], ctx);
                            try { toRationalBig(t.coeff); } catch (e) { errors.push(`${ctx}: ${e.message}`); }
                        }
                    }
                    try { toRationalBig(c.rhs); } catch (e) { errors.push(`${ctx}: ${e.message}`); }
                    break;
            }
        }

        requiredCapabilities = inferRequiredCapabilities(ir, flat);
        if (Array.isArray(ir.capabilities)) {
            const declared = new Set(ir.capabilities);
            for (const rc of requiredCapabilities) {
                if (!declared.has(rc)) {
                    const msg = `Capability lattice omission: IR requires '${rc}' not present in declared capabilities`;
                    if (strictCapabilities) errors.push(msg);
                    else warnings.push(msg);
                }
            }
        }
    }

    return {
        valid: errors.length === 0,
        errors,
        warnings,
        requiredCapabilities,
        stats: flat
            ? {
                scalarVars: flat.scalars.length,
                totalConstraints: flat.constraints.length,
                byVarType,
                byConstraintKind
            }
            : null
    };
}

/**
 * Constructs, normalizes, and validates a canonical `GoldenSolverIR` v3 AST object.
 */
export function createSolverIR({
    name = 'GoldenSolverProblem',
    vars = [],
    modules = [],
    instances = [],
    constraints = [],
    objectives = [],
    collars = [],
    capabilities = null,
    metadata = {},
    strictCapabilities = false
} = {}) {
    const ir = {
        format: GOLDEN_SOLVER_IR_FORMAT,
        name: String(name),
        vars: [...vars],
        modules: Array.isArray(modules) ? [...modules] : Object.values(canonicalModuleMap(modules)),
        instances: [...instances],
        constraints: [...constraints],
        objectives: [...objectives],
        collars: [...collars],
        capabilities: capabilities ? [...new Set(capabilities)].sort() : null,
        metadata: { ...metadata }
    };
    const check = validateSolverIR(ir, { strictCapabilities: Boolean(capabilities && strictCapabilities) });
    if (!check.valid) {
        throw new Error(`Invalid GoldenSolverIR '${ir.name}':\n  - ${check.errors.join('\n  - ')}`);
    }
    if (!ir.capabilities) {
        ir.capabilities = check.requiredCapabilities;
    }
    return ir;
}

// ---------------------------------------------------------------------------
// 4. First-Class Lowering: Boolean/Mixed -> CNF, Domain -> Multi-Valued CSP
// ---------------------------------------------------------------------------

/**
 * Lowers a flattened IR (Boolean, gate, XOR, AMO, PB, and optionally one-hot bit-blasted
 * `domain` variables) into an exact pure-integer 1-based DIMACS-style CNF instance.
 */
export function lowerIRToCNF(ir) {
    const flat = flattenSolverIR(ir);
    const varToId = new Map();
    const idToVar = [''];
    const bandList = [0]; // 1-based
    const oneHotMap = new Map(); // domain var name -> Int32Array of 1-based bool IDs

    const allocVar = (name, band = 0) => {
        const id = idToVar.length;
        idToVar.push(name);
        bandList.push(band | 0);
        if (name) varToId.set(name, id);
        return id;
    };

    const allocAux = (band = 0) => allocVar(`__aux_${idToVar.length}`, band);

    const clauses = [];
    let triviallyUnsat = false;
    const addClause = (rawLits) => {
        if (triviallyUnsat) return;
        const out = [];
        const seen = new Set();
        for (let i = 0; i < rawLits.length; i++) {
            const l = rawLits[i];
            if (l === 'TRUE') return; // tautology
            if (l === 'FALSE') continue;
            if (seen.has(-l)) return; // tautology (x v -x)
            if (!seen.has(l)) {
                seen.add(l);
                out.push(l);
            }
        }
        if (out.length === 0) {
            triviallyUnsat = true;
            clauses.push([]);
            return;
        }
        clauses.push(out);
    };

    const negLit = (l) => (l === 'TRUE' ? 'FALSE' : l === 'FALSE' ? 'TRUE' : -l);

    const emitAtMostOne = (lits, band = 0) => {
        const active = [];
        let constOnes = 0;
        for (const l of lits) {
            if (l === 'TRUE') constOnes++;
            else if (l !== 'FALSE') active.push(l);
        }
        if (constOnes > 1) { addClause([]); return; }
        if (constOnes === 1) {
            for (const l of active) addClause([negLit(l)]);
            return;
        }
        const n = active.length;
        if (n <= 1) return;
        if (n <= 4) {
            for (let i = 0; i < n; i++) {
                for (let j = i + 1; j < n; j++) addClause([-active[i], -active[j]]);
            }
            return;
        }
        // Sinz sequential counter (3n - 4 clauses, n - 1 aux vars)
        const s = new Int32Array(n - 1);
        for (let i = 0; i < n - 1; i++) s[i] = allocAux(band);
        addClause([-active[0], s[0]]);
        for (let i = 1; i < n - 1; i++) {
            addClause([-active[i], s[i]]);
            addClause([-s[i - 1], s[i]]);
            addClause([-active[i], -s[i - 1]]);
        }
        addClause([-active[n - 1], -s[n - 2]]);
    };

    const emitXorBlock = (vars, rhs) => {
        // Exact 2^(k-1) clause encoding for 1 <= k <= 4
        const k = vars.length;
        if (k === 0) { if (rhs & 1) addClause([]); return; }
        if (k === 1) { addClause([rhs & 1 ? vars[0] : -vars[0]]); return; }
        const total = 1 << k;
        for (let mask = 0; mask < total; mask++) {
            let pop = 0;
            for (let b = 0; b < k; b++) if ((mask >>> b) & 1) pop++;
            // Forbid assignments whose parity != rhs
            if ((pop & 1) !== (rhs & 1)) {
                const cl = new Array(k);
                for (let b = 0; b < k; b++) {
                    // If bit b is 1 in forbidden assignment, literal is negated
                    cl[b] = ((mask >>> b) & 1) ? -vars[b] : vars[b];
                }
                addClause(cl);
            }
        }
    };

    const emitXorEq = (lits, rhs, band = 0) => {
        let parity = rhs & 1;
        const count = new Map();
        for (const l of lits) {
            if (l === 'TRUE') { parity ^= 1; continue; }
            if (l === 'FALSE') continue;
            if (l < 0) parity ^= 1;
            const v = l > 0 ? l : -l;
            count.set(v, (count.get(v) || 0) ^ 1);
        }
        const rem = [];
        for (const [v, bit] of count.entries()) if (bit === 1) rem.push(v);
        if (rem.length <= 4) {
            emitXorBlock(rem, parity);
            return;
        }
        // Chain into 3-var XOR blocks via auxiliary variables
        let carry = allocAux(band);
        emitXorBlock([rem[0], rem[1], carry], 0);
        for (let i = 2; i < rem.length - 2; i++) {
            const next = allocAux(band);
            emitXorBlock([carry, rem[i], next], 0);
            carry = next;
        }
        emitXorBlock([carry, rem[rem.length - 2], rem[rem.length - 1]], parity);
    };

    const emitPbLe = (terms, rawBound, band = 0) => {
        let bound = rawBound | 0;
        const norm = [];
        for (const t of terms) {
            let w = t.weight | 0;
            let l = t.lit;
            if (w === 0) continue;
            if (w < 0) {
                w = -w;
                bound += w;
                l = negLit(l);
            }
            if (l === 'TRUE') { bound -= w; continue; }
            if (l === 'FALSE') continue;
            norm.push({ lit: l, weight: w });
        }
        if (bound < 0) { addClause([]); return; }
        let sumW = 0;
        for (const t of norm) sumW += t.weight;
        if (sumW <= bound) return; // tautology
        if (bound === 0) {
            for (const t of norm) addClause([negLit(t.lit)]);
            return;
        }
        if (bound === 1 && norm.every((t) => t.weight === 1)) {
            emitAtMostOne(norm.map((t) => t.lit), band);
            return;
        }
        // Exact DP sequential weight-threshold counter: dp[w] = lit meaning prefix sum >= w (1 <= w <= bound)
        if (norm.length * bound <= 8192) {
            let prev = new Array(bound + 1).fill('FALSE');
            prev[0] = 'TRUE';
            for (let i = 0; i < norm.length; i++) {
                const { lit, weight } = norm[i];
                if (weight > bound) {
                    addClause([negLit(lit)]);
                    continue;
                }
                // Overflow check: if prev[bound - weight + 1] is true, lit must be false
                const ov = bound - weight + 1;
                if (ov <= bound && prev[ov] !== 'FALSE') {
                    addClause([negLit(prev[ov]), negLit(lit)]);
                }
                if (i === norm.length - 1) break;
                const next = new Array(bound + 1).fill('FALSE');
                next[0] = 'TRUE';
                for (let w = 1; w <= bound; w++) {
                    const pSame = prev[w];
                    const pShift = w <= weight ? 'TRUE' : prev[w - weight];
                    if (pSame === 'TRUE') {
                        next[w] = 'TRUE';
                    } else if (pShift === 'FALSE') {
                        next[w] = pSame;
                    } else if (pSame === 'FALSE' && pShift === 'TRUE') {
                        next[w] = lit;
                    } else {
                        const s = allocAux(band);
                        if (pSame !== 'FALSE') addClause([negLit(pSame), s]);
                        if (pShift === 'TRUE') addClause([negLit(lit), s]);
                        else addClause([negLit(pShift), negLit(lit), s]);
                        next[w] = s;
                    }
                }
                prev = next;
            }
            return;
        }
        // Exact memoized ROBDD fallback for large integer weights
        const memo = new Map();
        const suffixSum = new Int32Array(norm.length + 1);
        for (let i = norm.length - 1; i >= 0; i--) suffixSum[i] = suffixSum[i + 1] + norm[i].weight;
        const buildBdd = (i, rem) => {
            if (rem < 0) return 'FALSE';
            if (i === norm.length || suffixSum[i] <= rem) return 'TRUE';
            const key = `${i}:${rem}`;
            if (memo.has(key)) return memo.get(key);
            const hi = buildBdd(i + 1, rem - norm[i].weight);
            const lo = buildBdd(i + 1, rem);
            if (hi === lo) { memo.set(key, lo); return lo; }
            const node = allocAux(band);
            const x = norm[i].lit;
            // node => (x ? hi : lo)
            if (hi !== 'TRUE') addClause([-node, negLit(x), hi]);
            if (lo !== 'TRUE') addClause([-node, x, lo]);
            memo.set(key, node);
            return node;
        };
        const root = buildBdd(0, bound);
        addClause([root]);
    };

    // Allocate primary scalar vars
    for (const s of flat.scalars) {
        if (s.type === 'bool') {
            const id = allocVar(s.name, s.band);
            if (s.fixed === 0 || s.fixed === false) addClause([-id]);
            else if (s.fixed === 1 || s.fixed === true) addClause([id]);
        } else if (s.type === 'domain') {
            const ids = new Int32Array(s.domainSize);
            const lits = [];
            for (let c = 0; c < s.domainSize; c++) {
                ids[c] = allocVar(`${s.name}==${c}`, s.band);
                lits.push(ids[c]);
            }
            oneHotMap.set(s.name, ids);
            addClause(lits); // at-least-one
            emitAtMostOne(lits, s.band);
            if (Number.isInteger(s.fixed)) addClause([ids[s.fixed]]);
        } else {
            throw new Error(`lowerIRToCNF cannot bit-blast variable '${s.name}' of type '${s.type}'`);
        }
    }

    const litOf = (ref) => {
        const p = parseLitRef(ref);
        if (p.isConst) return p.value ? 'TRUE' : 'FALSE';
        const id = varToId.get(p.name);
        if (id === undefined) throw new Error(`Unknown boolean variable '${p.name}'`);
        return p.neg ? -id : id;
    };

    // Lower constraints
    const directXors = [];
    let hasNonXor = false;

    for (const c of flat.constraints) {
        const band = c.band ?? 0;
        switch (c.kind) {
            case 'clause': {
                const ls = c.lits.map(litOf);
                addClause(ls);
                hasNonXor = true;
                break;
            }
            case 'gate': {
                const y = litOf(c.out);
                const ins = c.inputs.map(litOf);
                const g = c.gate;
                if (g === 'buf') {
                    addClause([negLit(y), ins[0]]);
                    addClause([y, negLit(ins[0])]);
                    directXors.push({ lits: [y, ins[0]], rhs: 0 });
                } else if (g === 'not') {
                    addClause([negLit(y), negLit(ins[0])]);
                    addClause([y, ins[0]]);
                    directXors.push({ lits: [y, ins[0]], rhs: 1 });
                } else if (g === 'and') {
                    for (const a of ins) addClause([negLit(y), a]);
                    addClause([y, ...ins.map(negLit)]);
                    hasNonXor = true;
                } else if (g === 'nand') {
                    for (const a of ins) addClause([y, a]);
                    addClause([negLit(y), ...ins.map(negLit)]);
                    hasNonXor = true;
                } else if (g === 'or') {
                    for (const a of ins) addClause([y, negLit(a)]);
                    addClause([negLit(y), ...ins]);
                    hasNonXor = true;
                } else if (g === 'nor') {
                    for (const a of ins) addClause([negLit(y), negLit(a)]);
                    addClause([y, ...ins]);
                    hasNonXor = true;
                } else if (g === 'xor') {
                    emitXorEq([y, ...ins], 0, band);
                    directXors.push({ lits: [y, ...ins], rhs: 0 });
                } else if (g === 'xnor') {
                    emitXorEq([y, ...ins], 1, band);
                    directXors.push({ lits: [y, ...ins], rhs: 1 });
                } else if (g === 'mux') {
                    const [sel, d1, d0] = ins;
                    addClause([negLit(sel), negLit(d1), y]);
                    addClause([negLit(sel), d1, negLit(y)]);
                    addClause([sel, negLit(d0), y]);
                    addClause([sel, d0, negLit(y)]);
                    // Consensus clauses improve CDCL propagation
                    addClause([negLit(d1), negLit(d0), y]);
                    addClause([d1, d0, negLit(y)]);
                    hasNonXor = true;
                } else if (g === 'maj3') {
                    const [a, b, d] = ins;
                    addClause([negLit(a), negLit(b), y]);
                    addClause([negLit(a), negLit(d), y]);
                    addClause([negLit(b), negLit(d), y]);
                    addClause([a, b, negLit(y)]);
                    addClause([a, d, negLit(y)]);
                    addClause([b, d, negLit(y)]);
                    hasNonXor = true;
                }
                break;
            }
            case 'xor_eq': {
                const ls = c.vars.map(litOf);
                emitXorEq(ls, c.rhs & 1, band);
                directXors.push({ lits: ls, rhs: c.rhs & 1 });
                break;
            }
            case 'at_most_one':
                emitAtMostOne(c.lits.map(litOf), band);
                hasNonXor = true;
                break;
            case 'pb_le':
                emitPbLe(c.terms.map((t) => ({ lit: litOf(t.lit), weight: t.weight })), c.bound, band);
                hasNonXor = true;
                break;
            case 'forbid_equal': {
                const su = flat.scalarByName.get(c.u);
                const sv = flat.scalarByName.get(c.v);
                if (su.type === 'bool' && sv.type === 'bool') {
                    const lu = litOf(c.u);
                    const lv = litOf(c.v);
                    emitXorEq([lu, lv], 1, band);
                    directXors.push({ lits: [lu, lv], rhs: 1 });
                } else {
                    const ohU = oneHotMap.get(c.u);
                    const ohV = oneHotMap.get(c.v);
                    const lim = Math.min(ohU.length, ohV.length);
                    for (let v = 0; v < lim; v++) addClause([-ohU[v], -ohV[v]]);
                    hasNonXor = true;
                }
                break;
            }
            case 'forbid_pair': {
                const su = flat.scalarByName.get(c.u);
                const sv = flat.scalarByName.get(c.v);
                const lu = su.type === 'bool' ? (c.cu ? litOf(c.u) : negLit(litOf(c.u))) : oneHotMap.get(c.u)[c.cu];
                const lv = sv.type === 'bool' ? (c.cv ? litOf(c.v) : negLit(litOf(c.v))) : oneHotMap.get(c.v)[c.cv];
                addClause([negLit(lu), negLit(lv)]);
                hasNonXor = true;
                break;
            }
            case 'forbid_crosstalk': {
                const su = flat.scalarByName.get(c.u);
                const sv = flat.scalarByName.get(c.v);
                const ohU = oneHotMap.get(c.u);
                const ohV = oneHotMap.get(c.v);
                const periodic = c.periodic ?? (su.topology === 'periodic' && sv.topology === 'periodic');
                const C = Math.max(ohU.length, ohV.length);
                for (let cu = 0; cu < ohU.length; cu++) {
                    for (let cv = 0; cv < ohV.length; cv++) {
                        const raw = Math.abs(cu - cv);
                        const dist = periodic ? Math.min(raw, C - raw) : raw;
                        if (dist <= c.radius) addClause([-ohU[cu], -ohV[cv]]);
                    }
                }
                hasNonXor = true;
                break;
            }
            case 'all_different': {
                for (let i = 0; i < c.vars.length; i++) {
                    for (let j = i + 1; j < c.vars.length; j++) {
                        const un = c.vars[i];
                        const vn = c.vars[j];
                        const su = flat.scalarByName.get(un);
                        const sv = flat.scalarByName.get(vn);
                        if (su.type === 'bool' && sv.type === 'bool') {
                            emitXorEq([litOf(un), litOf(vn)], 1, band);
                        } else {
                            const ohU = oneHotMap.get(un);
                            const ohV = oneHotMap.get(vn);
                            const lim = Math.min(ohU.length, ohV.length);
                            for (let val = 0; val < lim; val++) addClause([-ohU[val], -ohV[val]]);
                        }
                    }
                }
                hasNonXor = true;
                break;
            }
            default:
                throw new Error(`lowerIRToCNF does not support constraint kind '${c.kind}'`);
        }
    }

    const numVars = idToVar.length - 1;
    const bandOfVar = new Int32Array(numVars);
    for (let v = 1; v <= numVars; v++) bandOfVar[v - 1] = bandList[v];

    // Normalize directXors into `{ vars: number[], rhs: 0|1 }` (1-based)
    const normalizedDirectXors = directXors.map((dx) => {
        let rhs = dx.rhs & 1;
        const parity = new Map();
        for (const l of dx.lits) {
            if (l === 'TRUE') { rhs ^= 1; continue; }
            if (l === 'FALSE') continue;
            if (l < 0) rhs ^= 1;
            const v = l > 0 ? l : -l;
            parity.set(v, (parity.get(v) || 0) ^ 1);
        }
        const vars = [];
        for (const [v, b] of parity.entries()) if (b === 1) vars.push(v);
        return { vars, rhs };
    });

    return {
        flat,
        instance: { numVars, clauses },
        varToId,
        idToVar,
        oneHotMap,
        bandOfVar,
        triviallyUnsat,
        directXors: normalizedDirectXors,
        isDirectPureXor: !hasNonXor && oneHotMap.size === 0 && normalizedDirectXors.length > 0
    };
}

function decodeCnfAssignment(lowered, bits) {
    const out = {};
    for (const s of lowered.flat.scalars) {
        if (s.type === 'bool') {
            const id = lowered.varToId.get(s.name);
            out[s.name] = bits[id - 1] ? 1 : 0;
        } else if (s.type === 'domain') {
            const ids = lowered.oneHotMap.get(s.name);
            let chosen = 0;
            for (let c = 0; c < ids.length; c++) {
                if (bits[ids[c] - 1]) { chosen = c; break; }
            }
            out[s.name] = chosen;
        }
    }
    return attachStructuredViews(lowered.flat, out);
}

function attachStructuredViews(flat, scalarAssign) {
    const result = { ...scalarAssign };
    for (const m of flat.varMeta) {
        if (m.type === 'bv') {
            let val = 0n;
            for (let b = 0; b < m.width; b++) {
                if (scalarAssign[m.bits[b]]) val |= (1n << BigInt(b));
            }
            result[m.name] = m.width <= 53 ? Number(val) : val;
        } else if (m.type === 'array') {
            result[m.name] = m.elems.map((en) => result[en]);
        }
    }
    return result;
}

/**
 * Lowers a pure finite-domain binary IR (`domain` / `bool` vars with `forbid_equal`,
 * `forbid_pair`, `forbid_crosstalk`, `all_different`) directly to a native multi-valued CSP
 * object accepted by `solveCspPAWSGloat252Band` and `solveCspPAWSGloat252GPU`.
 */
export function lowerIRToMultiValuedCSP(ir) {
    const flat = flattenSolverIR(ir);
    const numVars = flat.scalars.length;
    const nameToIdx = new Map();
    const varDomains = new Int32Array(numVars);
    const varBandOf = new Int32Array(numVars);
    const fixedSlots = [];
    let maxC = 1;
    let uniformC = true;

    for (let i = 0; i < numVars; i++) {
        const s = flat.scalars[i];
        nameToIdx.set(s.name, i);
        const dom = s.type === 'bool' ? 2 : s.domainSize;
        varDomains[i] = dom;
        varBandOf[i] = s.band | 0;
        if (i === 0) maxC = dom;
        else {
            if (dom !== varDomains[0]) uniformC = false;
            if (dom > maxC) maxC = dom;
        }
        if (Number.isInteger(s.fixed)) fixedSlots.push({ node: i, ch: s.fixed });
    }
    const C = maxC;

    const edgeMap = new Map();
    const edges = [];
    const cliques = [];
    let onlyForbidEqual = true;

    const getEdge = (u, v, band = 0) => {
        const a = u < v ? u : v;
        const b = u < v ? v : u;
        const key = `${a}:${b}`;
        let ei = edgeMap.get(key);
        if (ei === undefined) {
            ei = edges.length;
            edgeMap.set(key, ei);
            edges.push({ u: a, v: b, band, mat: new Uint8Array(C * C) });
        }
        return { ei, swapped: u > v };
    };

    for (const c of flat.constraints) {
        const band = c.band ?? 0;
        if (c.kind === 'forbid_equal') {
            const u = nameToIdx.get(c.u);
            const v = nameToIdx.get(c.v);
            const { ei } = getEdge(u, v, band);
            const mat = edges[ei].mat;
            for (let ch = 0; ch < C; ch++) mat[ch * C + ch] = 1;
        } else if (c.kind === 'all_different') {
            const idxs = c.vars.map((vn) => nameToIdx.get(vn));
            if (idxs.length >= 3) cliques.push(idxs);
            for (let i = 0; i < idxs.length; i++) {
                for (let j = i + 1; j < idxs.length; j++) {
                    const { ei } = getEdge(idxs[i], idxs[j], band);
                    const mat = edges[ei].mat;
                    for (let ch = 0; ch < C; ch++) mat[ch * C + ch] = 1;
                }
            }
        } else if (c.kind === 'forbid_pair') {
            onlyForbidEqual = false;
            const u = nameToIdx.get(c.u);
            const v = nameToIdx.get(c.v);
            const { ei, swapped } = getEdge(u, v, band);
            const cu = swapped ? c.cv : c.cu;
            const cv = swapped ? c.cu : c.cv;
            edges[ei].mat[cu * C + cv] = 1;
        } else if (c.kind === 'forbid_crosstalk') {
            if (c.radius > 0) onlyForbidEqual = false;
            const u = nameToIdx.get(c.u);
            const v = nameToIdx.get(c.v);
            const su = flat.scalars[u];
            const sv = flat.scalars[v];
            const periodic = c.periodic ?? (su.topology === 'periodic' && sv.topology === 'periodic');
            const { ei } = getEdge(u, v, band);
            const mat = edges[ei].mat;
            for (let cu = 0; cu < C; cu++) {
                for (let cv = 0; cv < C; cv++) {
                    const raw = Math.abs(cu - cv);
                    const dist = periodic ? Math.min(raw, C - raw) : raw;
                    if (dist <= c.radius) mat[cu * C + cv] = 1;
                }
            }
        } else {
            throw new Error(`lowerIRToMultiValuedCSP does not support constraint kind '${c.kind}'`);
        }
    }

    // Enforce heterogeneous domain caps and fixed pins as hard entries on incident edges
    const fixedByNode = new Int32Array(numVars).fill(-1);
    for (const fs of fixedSlots) fixedByNode[fs.node] = fs.ch;
    const forbidMat = new Uint8Array(edges.length * C * C);
    const adjEdges = Array.from({ length: numVars }, () => []);
    const peers = Array.from({ length: numVars }, () => []);

    for (let ei = 0; ei < edges.length; ei++) {
        const { u, v, mat } = edges[ei];
        const du = varDomains[u];
        const dv = varDomains[v];
        const fu = fixedByNode[u];
        const fv = fixedByNode[v];
        const base = ei * C * C;
        for (let cu = 0; cu < C; cu++) {
            const badU = cu >= du || (fu >= 0 && cu !== fu);
            for (let cv = 0; cv < C; cv++) {
                const badV = cv >= dv || (fv >= 0 && cv !== fv);
                forbidMat[base + cu * C + cv] = (badU || badV || mat[cu * C + cv]) ? 1 : 0;
            }
        }
        adjEdges[u].push({ ei, isU: true, peer: v });
        adjEdges[v].push({ ei, isU: false, peer: u });
        peers[u].push(v);
        peers[v].push(u);
    }

    // Optional soft unary potentials from ir.objectives
    const unaryLadder = new Int32Array(numVars * C);
    for (const obj of (ir.objectives || [])) {
        if (obj && obj.kind === 'unary_bias' && nameToIdx.has(obj.var)) {
            const vi = nameToIdx.get(obj.var);
            const ch = obj.ch | 0;
            if (ch >= 0 && ch < C) {
                unaryLadder[vi * C + ch] = Math.max(-55, Math.min(55, (unaryLadder[vi * C + ch] + (obj.bias | 0)) | 0));
            }
        }
    }

    const cleanEdges = edges.map(({ u, v, band }) => ({ u, v, band }));
    return {
        flat,
        csp: { numVars, C, edges: cleanEdges, adjEdges, forbidMat, unaryLadder, varBandOf },
        varDomains,
        fixedSlots,
        peers,
        cliques,
        uniformC,
        onlyForbidEqual
    };
}

// ---------------------------------------------------------------------------
// 5. Independent Kleene-3 Witness Certifier (Zero False Confirmations)
// ---------------------------------------------------------------------------

/**
 * Independently verifies a candidate assignment directly against the original flattened
 * IR constraints (never trusting lowered CNF clauses or solver self-reports).
 *
 * Returns `{ verdict: KLEENE3, ok, hardViolations, unknownCount, collarViolations, obligations }`.
 *   - Any hard constraint falsified or out-of-range value -> `KLEENE3.REFUTED`
 *   - No hard violation, but missing variable or soft collar tripped -> `KLEENE3.INCONCLUSIVE`
 *   - All hard constraints and collars verified -> `KLEENE3.CONFIRMED`
 */
export function verifyGoldenIRWitness(ir, assignment) {
    const flat = flattenSolverIR(ir);
    const obligations = [];
    let hardViolations = 0;
    let unknownCount = 0;
    let collarViolations = 0;

    if (!assignment || typeof assignment !== 'object') {
        return {
            verdict: KLEENE3.REFUTED,
            ok: false,
            hardViolations: 1,
            unknownCount: 0,
            collarViolations: 0,
            obligations: [{ name: 'assignment_present', status: KLEENE3.REFUTED, detail: 'Missing assignment object' }]
        };
    }

    // 1. Variable domain & type bounds
    const valMap = new Map();
    for (const s of flat.scalars) {
        if (!(s.name in assignment) || assignment[s.name] === undefined || assignment[s.name] === null) {
            unknownCount++;
            obligations.push({ name: `var:${s.name}`, status: KLEENE3.INCONCLUSIVE, detail: 'Unassigned variable' });
            continue;
        }
        const raw = assignment[s.name];
        if (s.type === 'bool') {
            const b = raw === true ? 1 : raw === false ? 0 : raw;
            if (b !== 0 && b !== 1) {
                hardViolations++;
                obligations.push({ name: `var:${s.name}`, status: KLEENE3.REFUTED, detail: `Expected bool 0/1, got ${raw}` });
                continue;
            }
            if (s.fixed !== undefined && b !== (s.fixed ? 1 : 0)) {
                hardViolations++;
                obligations.push({ name: `var:${s.name}`, status: KLEENE3.REFUTED, detail: `Fixed bool mismatch: got ${b}, expected ${s.fixed}` });
                continue;
            }
            valMap.set(s.name, b);
        } else if (s.type === 'domain') {
            if (!Number.isInteger(raw) || raw < 0 || raw >= s.domainSize) {
                hardViolations++;
                obligations.push({ name: `var:${s.name}`, status: KLEENE3.REFUTED, detail: `Domain ${raw} out of 0..${s.domainSize - 1}` });
                continue;
            }
            if (Number.isInteger(s.fixed) && raw !== s.fixed) {
                hardViolations++;
                obligations.push({ name: `var:${s.name}`, status: KLEENE3.REFUTED, detail: `Fixed domain mismatch: got ${raw}, expected ${s.fixed}` });
                continue;
            }
            valMap.set(s.name, raw);
        } else if (s.type === 'crt') {
            if (!Number.isInteger(raw) || raw < 0 || raw >= s.modulus) {
                hardViolations++;
                obligations.push({ name: `var:${s.name}`, status: KLEENE3.REFUTED, detail: `CRT value ${raw} out of 0..${s.modulus - 1}` });
                continue;
            }
            valMap.set(s.name, raw);
        } else if (s.type === 'rational') {
            try {
                valMap.set(s.name, toRationalBig(raw));
            } catch (e) {
                hardViolations++;
                obligations.push({ name: `var:${s.name}`, status: KLEENE3.REFUTED, detail: e.message });
            }
        }
    }

    const evalBoolLit = (ref) => {
        const p = parseLitRef(ref);
        if (p.isConst) return p.value;
        if (!valMap.has(p.name)) return null;
        const v = valMap.get(p.name);
        return p.neg ? (v ^ 1) : v;
    };

    // 2. Direct constraint evaluation against original IR semantics
    for (let i = 0; i < flat.constraints.length; i++) {
        const c = flat.constraints[i];
        const tag = `c[${i}]:${c.kind}${c.origin ? `(${c.origin})` : ''}`;

        if (c.kind === 'clause') {
            let sat = false;
            let hasUnk = false;
            for (const l of c.lits) {
                const ev = evalBoolLit(l);
                if (ev === 1) { sat = true; break; }
                if (ev === null) hasUnk = true;
            }
            if (!sat) {
                if (hasUnk) { unknownCount++; obligations.push({ name: tag, status: KLEENE3.INCONCLUSIVE }); }
                else { hardViolations++; obligations.push({ name: tag, status: KLEENE3.REFUTED, detail: 'Falsified clause' }); }
            }
        } else if (c.kind === 'gate') {
            const outV = evalBoolLit(c.out);
            const inVs = c.inputs.map(evalBoolLit);
            if (outV === null || inVs.some((x) => x === null)) {
                unknownCount++;
                obligations.push({ name: tag, status: KLEENE3.INCONCLUSIVE });
                continue;
            }
            let exp = 0;
            switch (c.gate) {
                case 'buf': exp = inVs[0]; break;
                case 'not': exp = inVs[0] ^ 1; break;
                case 'and': exp = inVs.every((x) => x === 1) ? 1 : 0; break;
                case 'nand': exp = inVs.every((x) => x === 1) ? 0 : 1; break;
                case 'or': exp = inVs.some((x) => x === 1) ? 1 : 0; break;
                case 'nor': exp = inVs.some((x) => x === 1) ? 0 : 1; break;
                case 'xor': exp = inVs.reduce((a, b) => a ^ b, 0); break;
                case 'xnor': exp = inVs.reduce((a, b) => a ^ b, 0) ^ 1; break;
                case 'mux': exp = inVs[0] ? inVs[1] : inVs[2]; break;
                case 'maj3': exp = (inVs[0] + inVs[1] + inVs[2]) >= 2 ? 1 : 0; break;
            }
            if (outV !== exp) {
                hardViolations++;
                obligations.push({ name: tag, status: KLEENE3.REFUTED, detail: `Gate ${c.gate}: got ${outV}, expected ${exp}` });
            }
        } else if (c.kind === 'xor_eq') {
            const vs = c.vars.map(evalBoolLit);
            if (vs.some((x) => x === null)) {
                unknownCount++;
                obligations.push({ name: tag, status: KLEENE3.INCONCLUSIVE });
                continue;
            }
            const par = vs.reduce((a, b) => a ^ b, 0);
            if (par !== (c.rhs & 1)) {
                hardViolations++;
                obligations.push({ name: tag, status: KLEENE3.REFUTED, detail: `XOR parity got ${par}, expected ${c.rhs & 1}` });
            }
        } else if (c.kind === 'forbid_equal') {
            if (!valMap.has(c.u) || !valMap.has(c.v)) {
                unknownCount++;
                obligations.push({ name: tag, status: KLEENE3.INCONCLUSIVE });
                continue;
            }
            const vu = valMap.get(c.u);
            const vv = valMap.get(c.v);
            const su = flat.scalarByName.get(c.u);
            if (su.type === 'crt') {
                const bad = PISANO_CRT_MODULI_5.find((m) => (vu % m) === (vv % m));
                if (bad !== undefined) {
                    hardViolations++;
                    obligations.push({ name: tag, status: KLEENE3.REFUTED, detail: `CRT collision mod ${bad}: ${vu} === ${vv}` });
                }
            } else if (vu === vv) {
                hardViolations++;
                obligations.push({ name: tag, status: KLEENE3.REFUTED, detail: `${c.u} == ${c.v} == ${vu}` });
            }
        } else if (c.kind === 'forbid_pair') {
            if (!valMap.has(c.u) || !valMap.has(c.v)) {
                unknownCount++;
                obligations.push({ name: tag, status: KLEENE3.INCONCLUSIVE });
                continue;
            }
            if (valMap.get(c.u) === c.cu && valMap.get(c.v) === c.cv) {
                hardViolations++;
                obligations.push({ name: tag, status: KLEENE3.REFUTED, detail: `Forbidden pair (${c.u}=${c.cu}, ${c.v}=${c.cv})` });
            }
        } else if (c.kind === 'forbid_crosstalk') {
            if (!valMap.has(c.u) || !valMap.has(c.v)) {
                unknownCount++;
                obligations.push({ name: tag, status: KLEENE3.INCONCLUSIVE });
                continue;
            }
            const su = flat.scalarByName.get(c.u);
            const sv = flat.scalarByName.get(c.v);
            const periodic = c.periodic ?? (su.topology === 'periodic' && sv.topology === 'periodic');
            const C = Math.max(su.domainSize, sv.domainSize);
            const raw = Math.abs(valMap.get(c.u) - valMap.get(c.v));
            const dist = periodic ? Math.min(raw, C - raw) : raw;
            if (dist <= c.radius) {
                hardViolations++;
                obligations.push({ name: tag, status: KLEENE3.REFUTED, detail: `Crosstalk dist(${c.u}=${valMap.get(c.u)}, ${c.v}=${valMap.get(c.v)})=${dist} <= ${c.radius}` });
            }
        } else if (c.kind === 'all_different') {
            const missing = c.vars.some((vn) => !valMap.has(vn));
            if (missing) {
                unknownCount++;
                obligations.push({ name: tag, status: KLEENE3.INCONCLUSIVE });
                continue;
            }
            const isCrt = flat.scalarByName.get(c.vars[0]).type === 'crt';
            if (isCrt) {
                let collided = null;
                outer: for (const m of PISANO_CRT_MODULI_5) {
                    const seen = new Set();
                    for (const vn of c.vars) {
                        const r = valMap.get(vn) % m;
                        if (seen.has(r)) { collided = `mod ${m} residue ${r}`; break outer; }
                        seen.add(r);
                    }
                }
                if (collided) {
                    hardViolations++;
                    obligations.push({ name: tag, status: KLEENE3.REFUTED, detail: `CRT all_different collision (${collided})` });
                }
            } else {
                const seen = new Set();
                for (const vn of c.vars) {
                    const val = valMap.get(vn);
                    if (seen.has(val)) {
                        hardViolations++;
                        obligations.push({ name: tag, status: KLEENE3.REFUTED, detail: `Duplicate value ${val} in all_different` });
                        break;
                    }
                    seen.add(val);
                }
            }
        } else if (c.kind === 'at_most_one') {
            let ones = 0;
            let hasUnk = false;
            for (const l of c.lits) {
                const ev = evalBoolLit(l);
                if (ev === 1) ones++;
                else if (ev === null) hasUnk = true;
            }
            if (ones > 1) {
                hardViolations++;
                obligations.push({ name: tag, status: KLEENE3.REFUTED, detail: `at_most_one violated (${ones} true)` });
            } else if (hasUnk && ones === 1) {
                unknownCount++;
                obligations.push({ name: tag, status: KLEENE3.INCONCLUSIVE });
            }
        } else if (c.kind === 'pb_le') {
            let sum = 0;
            let hasUnk = false;
            for (const t of c.terms) {
                const ev = evalBoolLit(t.lit);
                if (ev === null) { hasUnk = true; break; }
                sum += t.weight * ev;
            }
            if (hasUnk) {
                unknownCount++;
                obligations.push({ name: tag, status: KLEENE3.INCONCLUSIVE });
            } else if (sum > c.bound) {
                hardViolations++;
                obligations.push({ name: tag, status: KLEENE3.REFUTED, detail: `pb_le sum ${sum} > bound ${c.bound}` });
            }
        } else if (c.kind === 'crt_neq_diff') {
            if (!valMap.has(c.u) || !valMap.has(c.v)) {
                unknownCount++;
                obligations.push({ name: tag, status: KLEENE3.INCONCLUSIVE });
                continue;
            }
            const vu = valMap.get(c.u);
            const vv = valMap.get(c.v);
            const hasDiff = Number.isInteger(c.forbidDiff);
            if (c.residueWise !== false) {
                let failMsg = null;
                for (const m of PISANO_CRT_MODULI_5) {
                    const ru = vu % m;
                    const rv = vv % m;
                    if (c.forbidEqual && ru === rv) { failMsg = `equal mod ${m}`; break; }
                    if (hasDiff) {
                        const dm = ((c.forbidDiff % m) + m) % m;
                        if (((ru - rv + m) % m) === dm) { failMsg = `diff === ${dm} mod ${m}`; break; }
                    }
                }
                if (failMsg) {
                    hardViolations++;
                    obligations.push({ name: tag, status: KLEENE3.REFUTED, detail: `crt_neq_diff (${failMsg})` });
                }
            } else {
                const M = PISANO_CRT_MODULUS;
                if (c.forbidEqual && vu === vv) {
                    hardViolations++;
                    obligations.push({ name: tag, status: KLEENE3.REFUTED, detail: `equal mod ${M}` });
                } else if (hasDiff && (((vu - vv) % M) + M) % M === (((c.forbidDiff % M) + M) % M)) {
                    hardViolations++;
                    obligations.push({ name: tag, status: KLEENE3.REFUTED, detail: `diff === ${c.forbidDiff} mod ${M}` });
                }
            }
        } else if (c.kind === 'linear_eq') {
            const missing = c.terms.some((t) => !valMap.has(t.var));
            if (missing) {
                unknownCount++;
                obligations.push({ name: tag, status: KLEENE3.INCONCLUSIVE });
                continue;
            }
            // Exact rational arithmetic: sum(coeff * x) - rhs === 0
            const rhsQ = toRationalBig(c.rhs);
            let commonDen = rhsQ.den;
            const prods = c.terms.map((t) => {
                const cq = toRationalBig(t.coeff);
                const xq = valMap.get(t.var);
                const num = cq.num * xq.num;
                const den = cq.den * xq.den;
                commonDen = lcmBigInt(commonDen, den);
                return { num, den };
            });
            let lhsNum = 0n;
            for (const p of prods) lhsNum += p.num * (commonDen / p.den);
            const rhsNum = rhsQ.num * (commonDen / rhsQ.den);
            if (lhsNum !== rhsNum) {
                hardViolations++;
                obligations.push({ name: tag, status: KLEENE3.REFUTED, detail: `linear_eq residual != 0` });
            }
        }
    }

    // 3. Soft collars (trip -> INCONCLUSIVE quarantine, never false CONFIRMED)
    for (const col of (ir.collars || [])) {
        if (col && typeof col.fn === 'function') {
            const pass = Boolean(col.fn(assignment));
            if (!pass) {
                collarViolations++;
                obligations.push({ name: `collar:${col.name || 'unnamed'}`, status: KLEENE3.INCONCLUSIVE, detail: 'Collar quarantine' });
            }
        }
    }

    const verdict = hardViolations > 0
        ? KLEENE3.REFUTED
        : (unknownCount > 0 || collarViolations > 0)
            ? KLEENE3.INCONCLUSIVE
            : KLEENE3.CONFIRMED;

    return {
        verdict,
        ok: verdict === KLEENE3.CONFIRMED,
        hardViolations,
        unknownCount,
        collarViolations,
        checkedVars: flat.scalars.length,
        checkedConstraints: flat.constraints.length,
        obligations
    };
}

// ---------------------------------------------------------------------------
// 6. Multi-Backend Portfolio Dispatcher (`solveGoldenIR`)
// ---------------------------------------------------------------------------

function isStrict3Sat(instance) {
    const { numVars: N, clauses } = instance;
    if (N > 256 || clauses.length > 1280 || clauses.length === 0) return false;
    for (let i = 0; i < clauses.length; i++) {
        const cl = clauses[i];
        if (cl.length !== 3) return false;
        const v0 = cl[0] > 0 ? cl[0] : -cl[0];
        const v1 = cl[1] > 0 ? cl[1] : -cl[1];
        const v2 = cl[2] > 0 ? cl[2] : -cl[2];
        if (v0 === v1 || v0 === v2 || v1 === v2) return false;
    }
    return true;
}

function finalizeSatResult(ir, backendUsed, assignment, telemetry, t0) {
    const verification = verifyGoldenIRWitness(ir, assignment);
    if (verification.verdict === KLEENE3.REFUTED) {
        return {
            format: GOLDEN_SOLVER_IR_FORMAT,
            name: ir.name,
            backend: backendUsed,
            status: 'VERIFICATION_FAILED',
            solved: false,
            verdict: KLEENE3.REFUTED,
            assignment: null,
            verification,
            telemetry,
            wallMs: +(performance.now() - t0).toFixed(3)
        };
    }
    return {
        format: GOLDEN_SOLVER_IR_FORMAT,
        name: ir.name,
        backend: backendUsed,
        status: 'SAT',
        solved: verification.verdict === KLEENE3.CONFIRMED,
        verdict: verification.verdict,
        assignment,
        verification,
        telemetry,
        wallMs: +(performance.now() - t0).toFixed(3)
    };
}

function solveLinearDixon(ir, flat, t0) {
    const vars = flat.scalars;
    const m = vars.length;
    const eqs = flat.constraints;
    if (m === 0 || eqs.length !== m) {
        return {
            format: GOLDEN_SOLVER_IR_FORMAT,
            name: ir.name,
            backend: 'dixon',
            status: 'UNKNOWN',
            solved: false,
            verdict: KLEENE3.INCONCLUSIVE,
            assignment: null,
            telemetry: { reason: `Expected square linear system (${m} vars, ${eqs.length} eqs)` },
            wallMs: +(performance.now() - t0).toFixed(3)
        };
    }
    const idxMap = new Map(vars.map((v, i) => [v.name, i]));
    const A = Array.from({ length: m }, () => new Array(m).fill(0n));
    const b = new Array(m).fill(0n);

    for (let r = 0; r < m; r++) {
        const eq = eqs[r];
        const rhsQ = toRationalBig(eq.rhs);
        let rowLcm = rhsQ.den;
        const parsedTerms = eq.terms.map((t) => {
            const cq = toRationalBig(t.coeff);
            rowLcm = lcmBigInt(rowLcm, cq.den);
            return { col: idxMap.get(t.var), cq };
        });
        for (const pt of parsedTerms) {
            A[r][pt.col] += pt.cq.num * (rowLcm / pt.cq.den);
        }
        b[r] = rhsQ.num * (rowLcm / rhsQ.den);
    }

    try {
        const raw = solveGAdicDixon(A, b);
        const exactOk = verifyExactRationalSolution(A, b, raw.x);
        if (!exactOk) {
            return {
                format: GOLDEN_SOLVER_IR_FORMAT,
                name: ir.name,
                backend: 'dixon',
                status: 'VERIFICATION_FAILED',
                solved: false,
                verdict: KLEENE3.REFUTED,
                assignment: null,
                telemetry: { primeRadix: raw.primeRadix, stepsUsed: raw.stepsUsed, floatOps: 0 },
                wallMs: +(performance.now() - t0).toFixed(3)
            };
        }
        const scalarAssign = {};
        const formatted = {};
        for (let i = 0; i < m; i++) {
            scalarAssign[vars[i].name] = raw.x[i];
            formatted[vars[i].name] = formatRational(raw.x[i]);
        }
        return finalizeSatResult(
            ir,
            'dixon',
            attachStructuredViews(flat, scalarAssign),
            {
                primeRadix: raw.primeRadix,
                stepsUsed: raw.stepsUsed,
                residualNormZero: raw.residualNormZero,
                formatted,
                floatOps: 0
            },
            t0
        );
    } catch (err) {
        return {
            format: GOLDEN_SOLVER_IR_FORMAT,
            name: ir.name,
            backend: 'dixon',
            status: 'UNKNOWN',
            solved: false,
            verdict: KLEENE3.INCONCLUSIVE,
            assignment: null,
            telemetry: { reason: err.message, floatOps: 0 },
            wallMs: +(performance.now() - t0).toFixed(3)
        };
    }
}

function solveCrtIR(ir, flat, maxProbesPerRing, t0) {
    const idxMap = new Map(flat.scalars.map((v, i) => [v.name, i]));
    const constraints = [];
    for (const c of flat.constraints) {
        if (c.kind === 'forbid_equal') {
            constraints.push({ u: idxMap.get(c.u), v: idxMap.get(c.v), forbidEqual: true });
        } else if (c.kind === 'all_different') {
            for (let i = 0; i < c.vars.length; i++) {
                for (let j = i + 1; j < c.vars.length; j++) {
                    constraints.push({ u: idxMap.get(c.vars[i]), v: idxMap.get(c.vars[j]), forbidEqual: true });
                }
            }
        } else if (c.kind === 'crt_neq_diff') {
            constraints.push({
                u: idxMap.get(c.u),
                v: idxMap.get(c.v),
                forbidEqual: Boolean(c.forbidEqual),
                ...(Number.isInteger(c.forbidDiff) ? { forbidDiff: c.forbidDiff } : {})
            });
        }
    }
    const raw = solvePisanoCRTCsp({ numVars: flat.scalars.length, constraints, maxProbesPerRing });
    if (raw.status === 'SAT') {
        const scalarAssign = {};
        for (let i = 0; i < flat.scalars.length; i++) scalarAssign[flat.scalars[i].name] = raw.assignment[i];
        return finalizeSatResult(
            ir,
            'pisano_crt',
            attachStructuredViews(flat, scalarAssign),
            {
                moduli: raw.moduli,
                domainSize: raw.domainSize,
                totalProbes: raw.totalProbes,
                floatOps: 0,
                solverWallMs: raw.wallMs
            },
            t0
        );
    }
    return {
        format: GOLDEN_SOLVER_IR_FORMAT,
        name: ir.name,
        backend: 'pisano_crt',
        status: raw.status,
        solved: raw.status === 'UNSAT',
        exactProof: raw.status === 'UNSAT',
        verdict: raw.status === 'UNSAT' ? KLEENE3.REFUTED : KLEENE3.INCONCLUSIVE,
        assignment: null,
        telemetry: {
            failedModulus: raw.failedModulus,
            domainSize: raw.domainSize,
            totalProbes: raw.totalProbes,
            floatOps: 0,
            solverWallMs: raw.wallMs
        },
        wallMs: +(performance.now() - t0).toFixed(3)
    };
}

/**
 * Multi-backend portfolio dispatcher over `GoldenSolverIR` v3.
 * Routes automatically to `dixon`, `pisano_crt`, `stateword`, `paws_gpu`, `paws_cpu`,
 * `gf2`, stratified `BandBP + probsat_gpu`, `probsat_cpu`, or `cdcl`, and always certifies
 * returned witnesses with independent `verifyGoldenIRWitness`.
 */
export async function solveGoldenIR(ir, {
    backend = 'auto',
    device = null,
    seed = 1,
    preferParallelGPU = false,
    preferNativeFortran = false,
    useFortranDaemon = true,
    assumptions = null,
    useBandBP = true,
    stratifyPriors = true,
    useVIGReindex = false,
    requireExact = false,
    numWalkers = 1024,
    maxFlips = 25000,
    maxSteps = 12000,
    maxConflicts = 40000,
    maxProbes = 200000,
    maxWallMs = 1000
} = {}) {
    const t0 = performance.now();
    const check = validateSolverIR(ir);
    if (!check.valid) {
        throw new Error(`solveGoldenIR received invalid IR: ${check.errors.join('; ')}`);
    }
    const flat = flattenSolverIR(ir);
    const varTypes = new Set(flat.scalars.map((s) => s.type));
    const cKinds = new Set(flat.constraints.map((c) => c.kind));

    const isPureLinear = varTypes.size > 0 && [...varTypes].every((t) => t === 'rational') &&
        [...cKinds].every((k) => k === 'linear_eq');
    const isPureCrt = varTypes.size > 0 && [...varTypes].every((t) => t === 'crt') &&
        [...cKinds].every((k) => k === 'forbid_equal' || k === 'all_different' || k === 'crt_neq_diff');
    const isPureDomainCsp = varTypes.size > 0 && varTypes.has('domain') &&
        [...varTypes].every((t) => t === 'domain' || t === 'bool') &&
        [...cKinds].every((k) => k === 'forbid_equal' || k === 'forbid_pair' || k === 'forbid_crosstalk' || k === 'all_different');

    // 1. Exact G_k-adic Hensel-Dixon Linear Solver
    if (backend === 'dixon' || (backend === 'auto' && isPureLinear)) {
        if (!isPureLinear) throw new Error("Backend 'dixon' requires pure 'rational' vars and 'linear_eq' constraints");
        return solveLinearDixon(ir, flat, t0);
    }

    // 2. Exact Pisano-CRT 22-bit Modular CSP Solver
    if (backend === 'pisano_crt' || (backend === 'auto' && isPureCrt)) {
        if (!isPureCrt) throw new Error("Backend 'pisano_crt' requires pure 'crt' vars and modular inequality constraints");
        return solveCrtIR(ir, flat, maxProbes, t0);
    }

    // 3. Native Multi-Valued CSP Backends (StateWord Exact, GPU PAWS, CPU PAWS)
    const wantDomainBackend = backend === 'stateword' || backend === 'paws_gpu' || backend === 'paws_cpu';
    if (wantDomainBackend || (backend === 'auto' && isPureDomainCsp)) {
        const mv = lowerIRToMultiValuedCSP(ir);
        const { csp, varDomains, fixedSlots, peers, cliques, uniformC, onlyForbidEqual } = mv;
        const canStateWord = uniformC && onlyForbidEqual && csp.numVars > 0;
        const canPawsGpu = Boolean(device) && csp.numVars <= 144 && csp.C <= 32 && csp.edges.length <= 2048;

        const runStateWord = () => {
            if (!canStateWord) {
                throw new Error("Backend 'stateword' requires uniform domainSize and only forbid_equal / all_different constraints");
            }
            const fixedSet = new Set(fixedSlots.map((f) => f.node));
            const mutableGroups = [];
            for (let u = 0; u < csp.numVars; u++) {
                if (fixedSet.has(u)) continue;
                const grp = [];
                for (let ch = 0; ch < csp.C; ch++) grp.push({ node: u, ch });
                mutableGroups.push(grp);
            }
            const raw = solveGoldenStateWordCSP(
                { numNodes: csp.numVars, numChannels: csp.C, peers, fixedSlots, mutableGroups, cliques },
                { seed, maxProbes }
            );
            if (raw.solved) {
                const scalarAssign = {};
                for (const sl of raw.slots) scalarAssign[flat.scalars[sl.node].name] = sl.ch;
                return finalizeSatResult(
                    ir,
                    'stateword',
                    attachStructuredViews(flat, scalarAssign),
                    { probes: raw.probes, cooledRoot: raw.cooledRoot, reason: raw.reason, floatOps: 0, solverWallMs: raw.ms },
                    t0
                );
            }
            const isUnsat = raw.reason === 'unsat' || raw.reason === 'fixed_collision';
            return {
                format: GOLDEN_SOLVER_IR_FORMAT,
                name: ir.name,
                backend: 'stateword',
                status: isUnsat ? 'UNSAT' : 'UNKNOWN',
                solved: isUnsat,
                exactProof: isUnsat,
                verdict: isUnsat ? KLEENE3.REFUTED : KLEENE3.INCONCLUSIVE,
                assignment: null,
                telemetry: { probes: raw.probes, reason: raw.reason, floatOps: 0, solverWallMs: raw.ms },
                wallMs: +(performance.now() - t0).toFixed(3)
            };
        };

        const runPawsGpu = async () => {
            if (!device) throw new Error("Backend 'paws_gpu' requires a WebGPU device");
            const raw = await solveCspPAWSGloat252GPU(device, csp, {
                numWalkers: Math.min(numWalkers, 256),
                maxSteps,
                seed,
                stopOnFirstWin: true
            });
            if (raw.solved && raw.assignment) {
                const scalarAssign = {};
                for (let i = 0; i < csp.numVars; i++) {
                    const isolated = csp.adjEdges[i].length === 0;
                    const fx = flat.scalars[i].fixed;
                    scalarAssign[flat.scalars[i].name] = isolated
                        ? (Number.isInteger(fx) ? fx : (raw.assignment[i] % varDomains[i]))
                        : raw.assignment[i];
                }
                return finalizeSatResult(
                    ir,
                    'paws_gpu',
                    attachStructuredViews(flat, scalarAssign),
                    {
                        solvedWalkers: raw.solvedWalkers,
                        numWalkers: raw.numWalkers,
                        bestSteps: raw.bestSteps,
                        totalStepsAllWalkers: raw.totalStepsAllWalkers,
                        forbidPackedBytes: raw.forbidPackedBytes,
                        stopOnFirstWin: raw.stopOnFirstWin,
                        parityMismatches: raw.parityMismatches,
                        floatOpsWGSL: raw.floatOpsWGSL,
                        gpuExecMs: raw.gpuExecMs
                    },
                    t0
                );
            }
            return {
                format: GOLDEN_SOLVER_IR_FORMAT,
                name: ir.name,
                backend: 'paws_gpu',
                status: 'UNKNOWN',
                solved: false,
                verdict: KLEENE3.INCONCLUSIVE,
                assignment: null,
                telemetry: { totalViol: raw.totalViol, bestSteps: raw.bestSteps, floatOpsWGSL: raw.floatOpsWGSL, gpuExecMs: raw.gpuExecMs },
                wallMs: +(performance.now() - t0).toFixed(3)
            };
        };

        const runPawsCpu = () => {
            const raw = solveCspPAWSGloat252Band(csp, { seed, maxSteps });
            if (raw.solved && raw.assignment) {
                const scalarAssign = {};
                for (let i = 0; i < csp.numVars; i++) {
                    const isolated = csp.adjEdges[i].length === 0;
                    const fx = flat.scalars[i].fixed;
                    scalarAssign[flat.scalars[i].name] = isolated
                        ? (Number.isInteger(fx) ? fx : (raw.assignment[i] % varDomains[i]))
                        : raw.assignment[i];
                }
                return finalizeSatResult(
                    ir,
                    'paws_cpu',
                    attachStructuredViews(flat, scalarAssign),
                    { steps: raw.steps, evals: raw.evals, localMins: raw.localMins, floatOps: 0, solverWallMs: raw.wallMs },
                    t0
                );
            }
            return {
                format: GOLDEN_SOLVER_IR_FORMAT,
                name: ir.name,
                backend: 'paws_cpu',
                status: 'UNKNOWN',
                solved: false,
                verdict: KLEENE3.INCONCLUSIVE,
                assignment: null,
                telemetry: { totalViol: raw.totalViol, steps: raw.steps, floatOps: 0, solverWallMs: raw.wallMs },
                wallMs: +(performance.now() - t0).toFixed(3)
            };
        };

        if (backend === 'stateword') return runStateWord();
        if (backend === 'paws_gpu') return await runPawsGpu();
        if (backend === 'paws_cpu') return runPawsCpu();

        // Auto routing for pure multi-valued CSP
        if (requireExact && canStateWord) return runStateWord();
        if (canPawsGpu && (preferParallelGPU || csp.numVars >= 34)) {
            const r = await runPawsGpu();
            if (r.status === 'SAT' || !requireExact) return r;
        } else {
            const r = runPawsCpu();
            if (r.status === 'SAT' || !requireExact) return r;
        }
        if (canStateWord) return runStateWord();
        // Fall through to bit-blasted CDCL when requireExact is set on asymmetric CSP
    }

    // 4. Boolean & Bit-Blasted Mixed IR -> Lower to CNF
    const lowered = lowerIRToCNF(ir);
    const { instance, bandOfVar, triviallyUnsat, directXors, isDirectPureXor } = lowered;

    if (triviallyUnsat) {
        return {
            format: GOLDEN_SOLVER_IR_FORMAT,
            name: ir.name,
            backend: 'lowering_unit',
            status: 'UNSAT',
            solved: true,
            exactProof: true,
            verdict: KLEENE3.REFUTED,
            assignment: null,
            telemetry: { reason: 'Empty clause derived during exact lowering', floatOps: 0 },
            wallMs: +(performance.now() - t0).toFixed(3)
        };
    }

    // 4a. GF(2) Gaussian Elimination (exact polynomial-time on XOR / Tseitin / affine systems)
    const tryPureGf2 = (force) => {
        if (isDirectPureXor) {
            return solveGF2GaussianXor(instance.numVars, directXors);
        }
        const det = detectXorClauses(instance.clauses);
        // Include unit clauses as 1-variable GF(2) equations for pure-XOR detection
        const unitXors = [];
        const nonUnitRem = [];
        for (const cl of det.remainingClauses) {
            if (cl.length === 1) {
                const l = cl[0];
                unitXors.push({ vars: [l > 0 ? l : -l], rhs: l > 0 ? 1 : 0 });
            } else {
                nonUnitRem.push(cl);
            }
        }
        const allXors = [...directXors, ...det.xors, ...unitXors];
        const pure = (det.xors.length > 0 || directXors.length > 0) && nonUnitRem.length === 0;
        if (pure) return solveGF2GaussianXor(instance.numVars, allXors);
        if (force) {
            throw new Error(`Backend 'gf2' requires pure XOR/unit CNF (${nonUnitRem.length} non-XOR clauses remain)`);
        }
        // Sound early-UNSAT filter on mixed CNF if XOR subsystem alone is contradictory
        if (allXors.length >= 2) {
            const sub = solveGF2GaussianXor(instance.numVars, allXors);
            if (sub.status === 'UNSAT') return sub;
        }
        return null;
    };

    if (backend === 'gf2' || backend === 'auto') {
        const gf = tryPureGf2(backend === 'gf2');
        if (gf) {
            if (gf.status === 'SAT') {
                return finalizeSatResult(
                    ir,
                    'gf2',
                    decodeCnfAssignment(lowered, gf.assignment),
                    { bitOps: gf.bitOps, floatOps: 0, solverWallMs: gf.wallMs },
                    t0
                );
            }
            return {
                format: GOLDEN_SOLVER_IR_FORMAT,
                name: ir.name,
                backend: 'gf2',
                status: 'UNSAT',
                solved: true,
                exactProof: true,
                verdict: KLEENE3.REFUTED,
                assignment: null,
                telemetry: { bitOps: gf.bitOps, floatOps: 0, solverWallMs: gf.wallMs },
                wallMs: +(performance.now() - t0).toFixed(3)
            };
        }
    }

    // Optional pure-integer Quantum-Band backpropagation priors
    let bp = null;
    if (useBandBP && instance.numVars > 0 && instance.clauses.length > 0) {
        bp = runQuantumBandBackpropGloat252(instance, {
            clampSub: REGULAR_LARGE_FIB18,
            bandOfVar
        });
    }

    // 4b. Massively Parallel 1-Thread-Per-Walker GPU 3-SAT (`WGSL_PROBSAT_GLOAT252_3SAT`)
    const strict3 = isStrict3Sat(instance);
    const shouldTryGpu3Sat = backend === 'probsat_gpu' || (
        backend === 'auto' && Boolean(device) && strict3 && (
            preferParallelGPU || (!requireExact && instance.numVars >= 80 && instance.clauses.length >= 3 * instance.numVars)
        )
    );
    if (shouldTryGpu3Sat) {
        if (!device) throw new Error("Backend 'probsat_gpu' requires a WebGPU device");
        const raw = await solve3SatProbSatGloat252GPU(device, instance, {
            numWalkers,
            maxFlips,
            seed,
            initProbPermille: bp ? bp.probPermille : null,
            stratifyPriors
        });
        if (raw.solved && raw.assignment) {
            return finalizeSatResult(
                ir,
                'probsat_gpu',
                decodeCnfAssignment(lowered, raw.assignment),
                {
                    winnerWalker: raw.winnerWalker,
                    winnerFlips: raw.winnerFlips,
                    totalFlipsAllWalkers: raw.totalFlipsAllWalkers,
                    mFlipsPerSec: raw.mFlipsPerSec,
                    stratifiedPriors: raw.stratifiedPriors,
                    parityMismatches: raw.parityMismatches,
                    floatOpsWGSL: raw.floatOpsWGSL,
                    gpuExecMs: raw.gpuExecMs,
                    bandBpMs: bp ? bp.wallMs : 0
                },
                t0
            );
        }
        if (backend === 'probsat_gpu' || !requireExact) {
            return {
                format: GOLDEN_SOLVER_IR_FORMAT,
                name: ir.name,
                backend: 'probsat_gpu',
                status: 'UNKNOWN',
                solved: false,
                verdict: KLEENE3.INCONCLUSIVE,
                assignment: null,
                telemetry: {
                    totalFlipsAllWalkers: raw.totalFlipsAllWalkers,
                    mFlipsPerSec: raw.mFlipsPerSec,
                    floatOpsWGSL: raw.floatOpsWGSL,
                    gpuExecMs: raw.gpuExecMs
                },
                wallMs: +(performance.now() - t0).toFixed(3)
            };
        }
    }

    // 4c. Pure-Integer CPU ProbSAT (`cb = 2.3`)
    if (backend === 'probsat_cpu') {
        const raw = solveSatProbSatGloat252(instance, {
            seed,
            maxFlips,
            initProbPermille: bp ? bp.probPermille : null
        });
        if (raw.status === 'SAT' && raw.assignment) {
            return finalizeSatResult(
                ir,
                'probsat_cpu',
                decodeCnfAssignment(lowered, raw.assignment),
                { flips: raw.flips, floatOps: 0, bandBpMs: bp ? bp.wallMs : 0, solverWallMs: raw.wallMs },
                t0
            );
        }
        return {
            format: GOLDEN_SOLVER_IR_FORMAT,
            name: ir.name,
            backend: 'probsat_cpu',
            status: raw.status,
            solved: raw.status === 'UNSAT',
            verdict: raw.status === 'UNSAT' ? KLEENE3.REFUTED : KLEENE3.INCONCLUSIVE,
            assignment: null,
            telemetry: { flips: raw.flips, floatOps: 0, solverWallMs: raw.wallMs },
            wallMs: +(performance.now() - t0).toFixed(3)
        };
    }

    // 4d. Native Pure-Integer Fortran 2018 Band-CDCL (`gfortran -O3`, zero floats)
    if (backend === 'fortran_cdcl' || (backend === 'auto' && preferNativeFortran)) {
        const {
            resolveGfortranCompiler,
            solveCnfWithFortranBandCDCL
        } = await import('../engine/fortran/GoldenFortranSatBackend.js');
        const hasGfortran = Boolean(resolveGfortranCompiler());
        if (backend === 'fortran_cdcl' && !hasGfortran) {
            throw new Error("Backend 'fortran_cdcl' requested, but gfortran is not installed");
        }
        if (hasGfortran) {
            let cnfAssumps = null;
            if (Array.isArray(assumptions) && assumptions.length > 0) {
                cnfAssumps = [];
                for (const aRef of assumptions) {
                    if (typeof aRef === 'number' && Number.isInteger(aRef) && aRef !== 0) {
                        cnfAssumps.push(aRef);
                    } else if (typeof aRef === 'string') {
                        const parsed = parseLitRef(aRef);
                        if (parsed.isConst) {
                            if (parsed.value === 0) {
                                return {
                                    format: GOLDEN_SOLVER_IR_FORMAT,
                                    name: ir.name,
                                    backend: 'fortran_cdcl',
                                    status: 'UNSAT',
                                    solved: true,
                                    exactProof: true,
                                    verdict: KLEENE3.REFUTED,
                                    assignment: null,
                                    telemetry: { reason: 'Contradictory constant assumption', floatOps: 0 },
                                    wallMs: +(performance.now() - t0).toFixed(3)
                                };
                            }
                        } else {
                            const vid = lowered.varToId.get(parsed.name);
                            if (!vid) {
                                throw new Error(`Unknown assumption variable '${parsed.name}' in solveGoldenIR`);
                            }
                            cnfAssumps.push(parsed.neg ? -vid : vid);
                        }
                    }
                }
            }

            const fRes = await solveCnfWithFortranBandCDCL(instance, {
                maxConflicts,
                maxWallMs,
                seed,
                useVIGReindex,
                useDaemon: useFortranDaemon,
                initialPhase: bp ? bp.hardPolarity : null,
                assumptions: cnfAssumps
            });

            if (fRes.status === 'SAT' && fRes.assignment) {
                const decodedAssign = decodeCnfAssignment(lowered, fRes.assignment);
                if (Array.isArray(cnfAssumps) && cnfAssumps.length > 0) {
                    for (const lit of cnfAssumps) {
                        const av = Math.abs(lit);
                        const bit = fRes.assignment[av - 1];
                        if ((lit > 0 && bit !== 1) || (lit < 0 && bit !== 0)) {
                            return {
                                format: GOLDEN_SOLVER_IR_FORMAT,
                                name: ir.name,
                                backend: 'fortran_cdcl',
                                status: 'VERIFICATION_FAILED',
                                solved: false,
                                verdict: KLEENE3.REFUTED,
                                assignment: null,
                                telemetry: { reason: 'Assumption literal mismatch', floatOps: 0 },
                                wallMs: +(performance.now() - t0).toFixed(3)
                            };
                        }
                    }
                }
                return finalizeSatResult(
                    ir,
                    'fortran_cdcl',
                    decodedAssign,
                    {
                        cnfVars: instance.numVars,
                        cnfClauses: instance.clauses.length,
                        conflicts: fRes.conflicts,
                        propagations: fRes.propagations,
                        deletedLearnts: fRes.deletedLearnts ?? 0,
                        prunedAtBand: fRes.prunedAtBand ?? null,
                        vigReindexMs: fRes.vigReindexMs ?? 0,
                        bandBpMs: bp ? bp.wallMs : 0,
                        floatOps: 0,
                        nativeElapsedUs: fRes.nativeElapsedUs,
                        solverWallMs: fRes.wallMs
                    },
                    t0
                );
            }

            const fUnsat = fRes.status === 'UNSAT';
            return {
                format: GOLDEN_SOLVER_IR_FORMAT,
                name: ir.name,
                backend: 'fortran_cdcl',
                status: fRes.status,
                solved: fUnsat,
                exactProof: fUnsat,
                verdict: fUnsat ? KLEENE3.REFUTED : KLEENE3.INCONCLUSIVE,
                assignment: null,
                telemetry: {
                    cnfVars: instance.numVars,
                    cnfClauses: instance.clauses.length,
                    conflicts: fRes.conflicts,
                    propagations: fRes.propagations,
                    deletedLearnts: fRes.deletedLearnts ?? 0,
                    prunedAtBand: fRes.prunedAtBand ?? null,
                    vigReindexMs: fRes.vigReindexMs ?? 0,
                    bandBpMs: bp ? bp.wallMs : 0,
                    floatOps: 0,
                    nativeElapsedUs: fRes.nativeElapsedUs,
                    solverWallMs: fRes.wallMs
                },
                wallMs: +(performance.now() - t0).toFixed(3)
            };
        }
    }

    // 4e. Exact JS Band-CDCL (`phiPlusQ16` EVSIDS + Max-Heap + LBD Clause Deletion + optional VIG)
    const cdcl = solveBandCDCLGloat252(instance, {
        maxConflicts,
        maxWallMs,
        seed,
        useVIGReindex,
        initialPhase: bp ? bp.hardPolarity : null
    });
    if (cdcl.status === 'SAT' && cdcl.assignment) {
        return finalizeSatResult(
            ir,
            'cdcl',
            decodeCnfAssignment(lowered, cdcl.assignment),
            {
                cnfVars: instance.numVars,
                cnfClauses: instance.clauses.length,
                conflicts: cdcl.conflicts,
                propagations: cdcl.propagations,
                deletedLearnts: cdcl.deletedLearnts ?? 0,
                vigReindexMs: cdcl.vigReindexMs ?? 0,
                bandBpMs: bp ? bp.wallMs : 0,
                floatOps: 0,
                solverWallMs: cdcl.wallMs
            },
            t0
        );
    }
    const isUnsat = cdcl.status === 'UNSAT';
    return {
        format: GOLDEN_SOLVER_IR_FORMAT,
        name: ir.name,
        backend: 'cdcl',
        status: cdcl.status,
        solved: isUnsat,
        exactProof: isUnsat,
        verdict: isUnsat ? KLEENE3.REFUTED : KLEENE3.INCONCLUSIVE,
        assignment: null,
        telemetry: {
            cnfVars: instance.numVars,
            cnfClauses: instance.clauses.length,
            conflicts: cdcl.conflicts,
            propagations: cdcl.propagations,
            prunedAtBand: cdcl.prunedAtBand ?? null,
            deletedLearnts: cdcl.deletedLearnts ?? 0,
            vigReindexMs: cdcl.vigReindexMs ?? 0,
            bandBpMs: bp ? bp.wallMs : 0,
            floatOps: 0,
            solverWallMs: cdcl.wallMs
        },
        wallMs: +(performance.now() - t0).toFixed(3)
    };
}

// ---------------------------------------------------------------------------
// 7. Importers & Exporters: DIMACS, v2 Spec Lift, Verilog Skeleton, Lingo Seal
// ---------------------------------------------------------------------------

/**
 * Parses a standard DIMACS CNF string (including SATLIB `%` EOF markers and multi-line clauses)
 * into a canonical `GoldenSolverIR` v3 object with `bool` vars `x1 .. xN`.
 */
export function parseDIMACS(text, { name = 'DIMACS_CNF' } = {}) {
    if (typeof text !== 'string') throw new TypeError('parseDIMACS expects a string');
    const lines = text.split(/\r?\n/);
    let declaredVars = 0;
    let declaredClauses = 0;
    let maxSeenVar = 0;
    const rawClauses = [];
    let cur = [];

    for (const rawLine of lines) {
        const line = rawLine.trim();
        if (!line || line.startsWith('c')) continue;
        if (line.startsWith('%')) break; // SATLIB EOF terminator
        if (line.startsWith('p')) {
            const m = line.match(/^p\s+cnf\s+(\d+)\s+(\d+)/i);
            if (!m) throw new Error(`Invalid DIMACS header: '${line}'`);
            declaredVars = parseInt(m[1], 10);
            declaredClauses = parseInt(m[2], 10);
            continue;
        }
        const toks = line.split(/\s+/);
        for (const tok of toks) {
            if (!tok) continue;
            const n = parseInt(tok, 10);
            if (!Number.isInteger(n)) throw new Error(`Invalid DIMACS literal token '${tok}'`);
            if (n === 0) {
                rawClauses.push(cur);
                cur = [];
            } else {
                const av = n > 0 ? n : -n;
                if (av > maxSeenVar) maxSeenVar = av;
                cur.push(n);
            }
        }
    }
    if (cur.length > 0) rawClauses.push(cur);

    const numVars = Math.max(declaredVars, maxSeenVar);
    const vars = [];
    for (let v = 1; v <= numVars; v++) vars.push({ name: `x${v}`, type: 'bool' });
    const constraints = rawClauses.map((cl) => ({
        kind: 'clause',
        lits: cl.map((l) => (l > 0 ? `x${l}` : `!x${-l}`))
    }));

    return createSolverIR({
        name,
        vars,
        constraints,
        metadata: { sourceFormat: 'dimacs-cnf', declaredVars, declaredClauses }
    });
}

/**
 * Lowers a Boolean / gate / mixed `GoldenSolverIR` to canonical DIMACS CNF text.
 */
export function exportDIMACS(ir) {
    const lowered = lowerIRToCNF(ir);
    const { numVars, clauses } = lowered.instance;
    const lines = [
        `c Exported by ${GOLDEN_SOLVER_IR_FORMAT} (${ir.name})`,
        `p cnf ${numVars} ${clauses.length}`
    ];
    for (let i = 0; i < clauses.length; i++) {
        lines.push(clauses[i].length > 0 ? `${clauses[i].join(' ')} 0` : '0');
    }
    return {
        dimacs: `${lines.join('\n')}\n`,
        numVars,
        numClauses: clauses.length,
        varToId: Object.fromEntries(lowered.varToId.entries())
    };
}

/**
 * Non-breaking adapter lifting an existing `GoldenProcessSpec.js` `v2` spec object
 * (from `defineGoldenProcess` or `parseGoldenProcessDSL`) into `GoldenSolverIR` v3.
 */
export function liftProcessSpecV2ToIR(specV2) {
    if (!specV2 || typeof specV2 !== 'object' || !Array.isArray(specV2.axes)) {
        throw new Error('liftProcessSpecV2ToIR expects a normalized GoldenProcessSpec v2 object with axes');
    }
    const axes = specV2.axes;
    const vars = axes.map((ax, i) => ({
        name: ax.name,
        type: 'domain',
        domainSize: ax.channels.length,
        topology: ax.topology === 'periodic' ? 'periodic' : 'linear',
        band: ax.band === 'fixed' ? 0 : (Number.isInteger(ax.band) ? ax.band : Math.min(6, i >> 2)),
        role: ax.role || 'param',
        values: ax.channels.map((ch) => ch.numeric ?? ch.value ?? ch.label ?? null)
    }));

    const constraints = [];
    const objectives = [];
    const c = specV2.constraints || {};
    const peerEdges = c.peerEdges || c.forbidEqual || [];
    for (const edge of peerEdges) {
        const u = typeof edge[0] === 'number' ? axes[edge[0]].name : String(edge[0]);
        const v = typeof edge[1] === 'number' ? axes[edge[1]].name : String(edge[1]);
        constraints.push({ kind: 'forbid_equal', u, v });
    }
    for (const fp of (c.forbidPairs || [])) {
        const u = typeof fp.a1 === 'number' ? axes[fp.a1].name : String(fp.a1);
        const v = typeof fp.a2 === 'number' ? axes[fp.a2].name : String(fp.a2);
        constraints.push({ kind: 'forbid_pair', u, cu: fp.c1 | 0, v, cv: fp.c2 | 0 });
    }
    for (const up of (c.unaryPotentials || [])) {
        const vn = typeof up.axis === 'number' ? axes[up.axis].name : String(up.axis);
        objectives.push({ kind: 'unary_bias', var: vn, ch: up.ch | 0, bias: up.bias | 0 });
    }
    for (const pp of (c.pairPotentials || [])) {
        const u = typeof pp.a1 === 'number' ? axes[pp.a1].name : String(pp.a1);
        const v = typeof pp.a2 === 'number' ? axes[pp.a2].name : String(pp.a2);
        objectives.push({ kind: 'pair_bias', u, cu: pp.c1 | 0, v, cv: pp.c2 | 0, bias: pp.bias | 0 });
    }

    const collars = (specV2.collars || []).map((col) => ({
        name: col.name,
        penalty: col.penalty ?? 10,
        exprText: col.exprText || ''
    }));

    return createSolverIR({
        name: specV2.name || 'LiftedProcessSpecV2',
        vars,
        constraints,
        objectives,
        collars,
        metadata: {
            sourceFormat: specV2.format || 'numerak-golden-process-spec-v2',
            extendedCapacity: Boolean(specV2.solverConfig?.extendedCapacity),
            liftedAxisCount: axes.length
        }
    });
}

function sanitizeVerilogId(name) {
    return String(name).replace(/[^A-Za-z0-9_]/g, '_');
}

function verilogLit(ref) {
    const p = parseLitRef(ref);
    if (p.isConst) return p.value ? "1'b1" : "1'b0";
    // Keep bus slice syntax `bus[i]` if simple top-level bitvector, else sanitize
    const id = /^[A-Za-z_][A-Za-z0-9_]*\[\d+\]$/.test(p.name) ? p.name : sanitizeVerilogId(p.name);
    return p.neg ? `(~${id})` : id;
}

/**
 * Exports a clean Verilog-2001 gate/netlist skeleton from a `GoldenSolverIR` v3 AST,
 * optionally annotating verified SAT witness or UNSAT equivalence proof results.
 */
export function exportVerilogSkeleton(ir, result = null, { moduleName = null } = {}) {
    const flat = flattenSolverIR(ir);
    const modName = sanitizeVerilogId(moduleName || ir.name || 'golden_circuit');
    const ports = [];
    const wires = [];
    const declaredTop = new Set();

    for (const v of (ir.vars || [])) {
        declaredTop.add(v.name);
        const vid = sanitizeVerilogId(v.name);
        const dir = v.role === 'input' ? 'input ' : v.role === 'output' ? 'output' : null;
        if (v.type === 'bool') {
            if (dir) ports.push(`  ${dir} wire ${vid}`);
            else wires.push(`  wire ${vid};`);
        } else if (v.type === 'bv') {
            const range = `[${v.width - 1}:0]`;
            if (dir) ports.push(`  ${dir} wire ${range} ${vid}`);
            else wires.push(`  wire ${range} ${vid};`);
        }
    }
    for (const s of flat.scalars) {
        if (s.type !== 'bool') continue;
        if (s.parentBus && declaredTop.has(s.parentBus)) continue;
        if (declaredTop.has(s.name)) continue;
        wires.push(`  wire ${sanitizeVerilogId(s.name)};`);
    }

    const assigns = [];
    for (const c of flat.constraints) {
        if (c.kind !== 'gate') continue;
        const lhs = verilogLit(c.out).replace(/^\(~(.+)\)$/, '$1');
        const rhsArgs = c.inputs.map(verilogLit);
        let expr = '';
        switch (c.gate) {
            case 'buf': expr = rhsArgs[0]; break;
            case 'not': expr = `~${rhsArgs[0]}`; break;
            case 'and': expr = `(${rhsArgs.join(' & ')})`; break;
            case 'nand': expr = `~(${rhsArgs.join(' & ')})`; break;
            case 'or': expr = `(${rhsArgs.join(' | ')})`; break;
            case 'nor': expr = `~(${rhsArgs.join(' | ')})`; break;
            case 'xor': expr = `(${rhsArgs.join(' ^ ')})`; break;
            case 'xnor': expr = `~(${rhsArgs.join(' ^ ')})`; break;
            case 'mux': expr = `(${rhsArgs[0]} ? ${rhsArgs[1]} : ${rhsArgs[2]})`; break;
            case 'maj3': expr = `((${rhsArgs[0]} & ${rhsArgs[1]}) | (${rhsArgs[0]} & ${rhsArgs[2]}) | (${rhsArgs[1]} & ${rhsArgs[2]}))`; break;
        }
        const tag = c.origin ? ` // ${c.origin}` : '';
        assigns.push(`  assign ${lhs} = ${expr};${tag}`);
    }

    const header = [
        `// Generated by ${GOLDEN_SOLVER_IR_FORMAT} — problem '${ir.name}'`
    ];
    if (result) {
        header.push(`// Solver verdict: status=${result.status}, kleene3=${result.verdict}, backend=${result.backend}`);
        if (result.status === 'UNSAT' && result.exactProof) {
            header.push('// EXACT PROOF: UNSAT (e.g., miter equivalence confirmed)');
        } else if (result.status === 'SAT' && result.assignment) {
            const topVals = (ir.vars || [])
                .filter((v) => v.role === 'input' || v.role === 'output')
                .map((v) => `${v.name}=${String(result.assignment[v.name])}`);
            if (topVals.length > 0) header.push(`// Verified witness: ${topVals.join(', ')}`);
        }
    }

    return [
        ...header,
        ports.length > 0 ? `module ${modName} (\n${ports.join(',\n')}\n);` : `module ${modName};`,
        ...wires,
        ...(wires.length > 0 && assigns.length > 0 ? [''] : []),
        ...assigns,
        'endmodule',
        ''
    ].join('\n');
}

function stableJsonReplacer(_k, v) {
    return typeof v === 'bigint' ? `${v.toString()}n` : v;
}

/**
 * Optional Lingo provenance wrapper: emits a deterministic `.lingo.txt` certificate with
 * `ΣContext`, `ΦProcess`, `ΨAxiom`, `ΘObservation`, `ΠCodeBlock`, and a real SHA-256 `ΨCryptoSeal`.
 */
export function sealResultToLingo(ir, result, {
    author = 'Numerak/GoldenSolverIR',
    version = '3.0.0',
    bookRef = 'book_of_numerak_golden_satisfiability'
} = {}) {
    const check = validateSolverIR(ir);
    const payload = {
        format: GOLDEN_SOLVER_IR_FORMAT,
        name: ir.name,
        capabilities: ir.capabilities || check.requiredCapabilities,
        stats: check.stats,
        backend: result?.backend ?? 'none',
        status: result?.status ?? 'UNKNOWN',
        verdict: result?.verdict ?? KLEENE3.INCONCLUSIVE,
        exactProof: Boolean(result?.exactProof),
        verifiedHardViolations: result?.verification?.hardViolations ?? null,
        assignmentDigest: result?.assignment
            ? createHash('sha256').update(JSON.stringify(result.assignment, stableJsonReplacer)).digest('hex')
            : null
    };
    const canonicalJson = JSON.stringify(payload, stableJsonReplacer);

    const bodyLines = [
        `ΣContext ${sanitizeVerilogId(ir.name)}_Certificate {`,
        `  format: "${GOLDEN_SOLVER_IR_FORMAT}"`,
        `  book_ref: "${bookRef}"`,
        `  author: "${author}"`,
        `  version: "${version}"`,
        `}`,
        '',
        `ΦProcess Solve_${sanitizeVerilogId(ir.name)} {`,
        `  backend: "${payload.backend}"`,
        `  scalar_vars: ${payload.stats?.scalarVars ?? 0}`,
        `  constraints: ${payload.stats?.totalConstraints ?? 0}`,
        `  capabilities: [${payload.capabilities.map((c) => `"${c}"`).join(', ')}]`,
        `}`,
        '',
        `ΨAxiom Kleene3_IndependentVerification {`,
        `  rule: "Witnesses are verified directly against original flattened IR constraints; zero false CONFIRMED."`,
        `  status: "${payload.status}"`,
        `  verdict: "${payload.verdict}"`,
        `  exact_proof: ${payload.exactProof}`,
        `}`,
        '',
        `ΘObservation SolverResult_${sanitizeVerilogId(ir.name)} {`,
        `  status: "${payload.status}"`,
        `  verdict: "${payload.verdict}"`,
        `  assignment_sha256: "${payload.assignmentDigest ?? 'none'}"`,
        `}`,
        '',
        `ΠCodeBlock CanonicalPayloadJson {`,
        '```json',
        canonicalJson,
        '```',
        `}`,
        ''
    ];
    const bodyText = bodyLines.join('\n');
    const sha256 = createHash('sha256').update(bodyText).digest('hex');

    const lingoText = [
        bodyText,
        `ΨCryptoSeal {`,
        `  algorithm: "SHA-256"`,
        `  digest: "${sha256}"`,
        `}`,
        ''
    ].join('\n');
    return { lingoText, sha256, payload, canonicalJson };
}

/**
 * Re-computes and verifies the SHA-256 `ΨCryptoSeal` embedded by `sealResultToLingo`
 * over the entire preceding certificate body (including header blocks and JSON payload).
 */
export function verifyLingoSeal(lingoText) {
    const marker = '\nΨCryptoSeal {';
    const cut = lingoText.lastIndexOf(marker);
    const sealMatch = cut >= 0
        ? lingoText.slice(cut).match(/ΨCryptoSeal\s*\{[\s\S]*?digest:\s*"([0-9a-f]{64})"/)
        : null;
    if (cut < 0 || !sealMatch) {
        return { valid: false, expected: sealMatch?.[1] ?? null, actual: null };
    }
    const actual = createHash('sha256').update(lingoText.slice(0, cut)).digest('hex');
    const expected = sealMatch[1];
    return { valid: actual === expected, expected, actual };
}
