#!/usr/bin/env node
/**
 * Numerak TypeScript AST & Type-System <-> QCSP DSL Bridge, Differential Type-Resolver
 * Verification Against Real TypeScript (`ts.TypeChecker` + `tsc --strict`), Reverse Generic
 * Type Synthesis, Reverse Execution, and Stage-2 Bidirectional WebGPU Transformer Suite.
 *
 * Tests capabilities directly against the real workspace TypeScript compiler (`tsc`):
 *   1. Pure-JS vs `ts.createSourceFile` AST Parity + `B_phi` (`L_7~`) / Kleene-3 `TS2454` &
 *      `TS18048` Hazard Detection cross-checked with real `tsc --strict`.
 *   2. Differential Type-Level Resolution & Structural Assignability (`A <: B`) against
 *      TypeScript's own `ts.TypeChecker` (unions, intersections, interfaces+inheritance,
 *      `keyof`, indexed access, mapped types with `as`, template-literal Cartesian products,
 *      distributive vs non-distributive conditional types, `infer`, utility types, and SAT
 *      counterexample synthesis for failing assignability).
 *   3. Discriminated-Union Exhaustiveness (`never` proof vs SAT missing variant) + Reverse
 *      Generic Type-Level Synthesis (`fortran_cdcl`, 0 floats) & Dawn WebGPU QCSP DSL
 *      type-argument discovery, certified inside real `tsc --strict` (`__NumerakEq = true`).
 *   4. Value-Level Reverse Execution: 4-round TypeScript ARX/Feistel hash inversion +
 *      bounded Collatz preimage enumeration & Garden-of-Eden `UNSAT` proof.
 *   5. Bidirectional Relational TypeScript execution + Live Dawn WebGPU QCSP value-level
 *      reverse search + strict `QCSP DSL -> TypeScript` decompilation (`0` `tsc` diagnostics).
 *   6. Bit-Exact TypeScript SAT Miter bug-finding & `UNSAT` equivalence proof.
 *   7. Stage-2 Bidirectional `TypeScript AST <-> QCSP DSL` WebGPU Transformer reusing frozen
 *      Stage-1 `dsl_only` weights without mutation + SHA-256 Lingo cryptographic seal.
 *
 * Usage:
 *   node tests/webgpu/golden_typescript_ast_type_resolver_and_dsl_bridge_test.js
 */

import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getOrInitRuntime } from '../../runtime_init.js';
import { KLEENE3 } from '../../deep_learning/GoldenCapabilities.js';
import { FIB_CLOSED_L7 } from '../../deep_learning/GoldenBooleanLogic.js';
import { GoldenProcessRunner } from '../../deep_learning/GoldenProcessSpec.js';
import {
    sealResultToLingo,
    verifyLingoSeal
} from '../../deep_learning/GoldenSolverIR.js';
import {
    closeSharedFortranBandCdclDaemon
} from '../../engine/fortran/GoldenFortranSatBackend.js';
import {
    loadReusableQcspDslWeights,
    verifyReusableDslWeightsUnchanged
} from '../../deep_learning/GoldenFortranDSLTransformer.js';
import {
    resolveTypeScriptCompiler,
    checkTypeScriptWithCompiler,
    runNativeTypeScriptFunction,
    parseTypeScriptToAST,
    parseTypeScriptViaCompilerAST,
    printTypeScriptFromAST,
    evaluateTypeScriptAST,
    analyzeTypeScriptASTKleeneHazards,
    checkTypeAssignabilityQCSP,
    checkTypeExhaustivenessQCSP,
    compileTypeLevelQueryToQcspDSL,
    solveTypeScriptTypeInReverse,
    verifyTypeResolverParityAgainstTsc,
    compileTypeScriptASTToQcspDSL,
    decompileQcspDSLToTypeScriptAST,
    runTypeScriptInReverse,
    solveTypeScriptRelational,
    findTypeScriptMiterBug
} from '../../deep_learning/GoldenTypeScriptASTBridge.js';
import {
    TYPESCRIPT_DSL_BIDIR_WEIGHTS_FORMAT,
    buildVerifiedTypeScriptQcspParallelCorpus,
    GoldenTypeScriptDSLBidirectionalTransformer
} from '../../deep_learning/GoldenTypeScriptDSLTransformer.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..', '..');
const REUSABLE_DSL_WEIGHTS_PATH = path.join(REPO_ROOT, 'models', 'qcsp_dsl', 'qcsp_dsl_only_base_weights.json');

async function main() {
    const tStart = performance.now();
    console.log('=== Numerak TypeScript AST, Type-Resolver & QCSP DSL Drop-In Suite ===');

    const rt = await getOrInitRuntime({ headless: true });
    const device = rt?.device || null;
    const tsInfo = resolveTypeScriptCompiler();
    assert.ok(tsInfo, 'Expected local TypeScript compiler package to be resolvable');
    console.log(`  Runtime: TypeScript=${tsInfo.version} (${path.basename(tsInfo.resolvedPath)}), Dawn WebGPU=${Boolean(device)}`);

    try {
        // -------------------------------------------------------------------
        // Suite 1: Pure-JS vs Real `ts.createSourceFile` Parity & Kleene-3 Hazards
        // -------------------------------------------------------------------
        console.log('\n[1/7] Pure-JS vs `ts.createSourceFile` AST Parity & Kleene-3 TS2454 / TS18048 Hazards...');
        const sampleTs = `
type Nibble = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 | 13 | 14 | 15;

export function goldenMixStep(a: Nibble, b: Nibble): number {
  let x: number = a;
  let y: number = b;
  for (let r = 0; r < 3; r++) {
    if (((x ^ y) % 2) === 0) {
      x = (x + y + r) & 15;
    } else {
      y = (y ^ (x << 1)) & 15;
    }
  }
  return (x << 4) | y;
}
`;
        const origTsc = checkTypeScriptWithCompiler(sampleTs, { strict: true });
        assert.equal(origTsc.ok, true, `Expected sample TS to pass tsc --strict, got: ${JSON.stringify(origTsc.diagnostics)}`);

        const jsAst = parseTypeScriptToAST(sampleTs);
        const tsApiAst = parseTypeScriptViaCompilerAST(sampleTs);
        const reprintedTs = printTypeScriptFromAST(jsAst);
        const reprintedTsc = checkTypeScriptWithCompiler(reprintedTs, { strict: true });
        assert.equal(reprintedTsc.ok, true, `Expected reprinted TS to pass tsc --strict, got: ${JSON.stringify(reprintedTsc.diagnostics)}`);

        // Verify type-driven finite domain inference directly from `type Nibble = 0 | ... | 15` (no $QCSP comments!)
        const aDesc = jsAst.vars.find((v) => v.name === 'a');
        assert.deepEqual(aDesc.domain, { lo: 0, hi: 15 }, 'Expected Nibble union type to infer finite domain [0, 15]');

        for (const [a, b] of [[0, 0], [3, 11], [9, 6], [15, 14]]) {
            const evJs = evaluateTypeScriptAST(jsAst, { a, b });
            const evApi = evaluateTypeScriptAST(tsApiAst, { a, b });
            const evReal = runNativeTypeScriptFunction(sampleTs, { a, b });
            const evReprinted = runNativeTypeScriptFunction(reprintedTs, { a, b });
            assert.equal(evReal.ok, true);
            assert.equal(evReal.typeCheckOk, true);
            assert.equal(evJs.result, evReal.returnValue);
            assert.equal(evApi.result, evReal.returnValue);
            assert.equal(evReprinted.returnValue, evReal.returnValue);
        }

        // Hazard A: TS2454 definite-assignment partial branch bug
        const buggyUninitTs = `
export function uninitBranchBug(flag: boolean, x: number): number {
  let acc: number;
  if (flag) {
    acc = x + 5;
  }
  return acc + 1;
}
`;
        const hazUninit = analyzeTypeScriptASTKleeneHazards(buggyUninitTs, {
            inputStates: { flag: KLEENE3.INCONCLUSIVE },
            verifyWithTsc: true
        });
        assert.deepEqual(hazUninit.bphiLattice, FIB_CLOSED_L7);
        assert.equal(hazUninit.deMorganVerified, true);
        assert.equal(hazUninit.verdict, KLEENE3.INCONCLUSIVE);
        assert.ok(hazUninit.hazards.some((h) => h.kind === 'PARTIAL_BRANCH_BINDING'));
        assert.ok(hazUninit.hazards.some((h) => h.kind === 'UNINITIALIZED_VARIABLE_READ'));
        assert.ok(hazUninit.hazards.some((h) => h.kind === 'X_OPTIMISM_BRANCH'));
        assert.equal(hazUninit.tscCheck.ok, false);
        assert.ok(hazUninit.tscCheck.errorCodes.includes('TS2454'), `Expected tsc TS2454, got ${hazUninit.tscCheck.errorCodes}`);

        // Hazard B: TS18048 unchecked nullable use vs properly narrowed safe version
        const buggyNullableTs = `
export function unsafeNullableRead(x: number | undefined): number {
  return x + 1;
}
`;
        const hazNull = analyzeTypeScriptASTKleeneHazards(buggyNullableTs, { verifyWithTsc: true });
        assert.equal(hazNull.verdict, KLEENE3.INCONCLUSIVE);
        assert.ok(hazNull.hazards.some((h) => h.kind === 'NULLABLE_UNCHECKED_USE' && h.varName === 'x'));
        assert.equal(hazNull.tscCheck.ok, false);
        assert.ok(hazNull.tscCheck.errorCodes.includes('TS18048'), `Expected tsc TS18048, got ${hazNull.tscCheck.errorCodes}`);

        const safeNullableTs = `
export function safeNullableRead(x: number | undefined): number {
  if (x !== undefined) {
    return x + 1;
  }
  return 0;
}
`;
        const hazSafe = analyzeTypeScriptASTKleeneHazards(safeNullableTs, { verifyWithTsc: true });
        assert.equal(hazSafe.hazards.length, 0, `Expected 0 hazards for narrowed nullable, got: ${JSON.stringify(hazSafe.hazards)}`);
        assert.equal(hazSafe.verdict, KLEENE3.CONFIRMED);
        assert.equal(hazSafe.tscCheck.ok, true);

        console.log(
            `  PASS: pure-JS & ts.createSourceFile 100% parity (Nibble -> domain [0..15]), ` +
            `hazards matched tsc (${hazUninit.tscCheck.errorCodes.join(',')}, ${hazNull.tscCheck.errorCodes.join(',')}; guarded=CLEAN)`
        );

        // -------------------------------------------------------------------
        // Suite 2: Differential Type-Level Resolution Against Real TypeScript `ts.TypeChecker`
        // -------------------------------------------------------------------
        console.log('\n[2/7] Differential Type-Level Resolution & Structural Assignability vs Real TypeScript `ts.TypeChecker`...');
        const typeSystemTs = `
type Role = 'admin' | 'editor' | 'guest';
type Method = 'GET' | 'POST';
type Resource = 'users' | 'docs';
type ApiRoute = \`\${Method}:\${Resource}\`;

interface BaseEntity {
  id: number;
  active: boolean;
}

interface UserRecord extends BaseEntity {
  role: Role;
  tag?: string;
}

type UserKeys = keyof UserRecord;
type RoleField = UserRecord['role'];
type IdOrActive = UserRecord['id' | 'active'];
type UserSummary = Pick<UserRecord, 'id' | 'role'>;
type UserNoActive = Omit<UserRecord, 'active'>;
type PartialSummary = Partial<UserSummary>;
type RequiredSummary = Required<PartialSummary>;
type RoleFlags = Record<Role, boolean>;
type NonGuest = Exclude<Role, 'guest'>;
type OnlyAdmin = Extract<Role, 'admin' | 'root'>;
type OnlyTrue = Exclude<boolean, false>;
type DefiniteNum = NonNullable<number | null | undefined>;

type DistWrap<T> = T extends 'admin' ? 'HIGH' : 'LOW';
type NonDistWrap<T> = [T] extends ['admin'] ? 'HIGH' : 'LOW';
type DistOnUnion = DistWrap<'admin' | 'guest'>;
type NonDistOnUnion = NonDistWrap<'admin' | 'guest'>;
type DistOnNever = DistWrap<never>;
type NonDistOnNever = NonDistWrap<never>;

type ExtractMethod<R> = R extends \`\${infer M}:\${string}\` ? M : never;
type ExtractResource<R> = R extends \`\${string}:\${infer Res}\` ? Res : never;
type UnwrapPayload<T> = T extends { payload: infer P } ? P : never;
type TupleHead<T> = T extends [infer H, ...unknown[]] ? H : never;
type TupleTail<T> = T extends [unknown, ...infer Rest] ? Rest : never;

type OnlyStringProps<T> = {
  [K in keyof T as T[K] extends string ? K : never]: T[K];
};

type PairA = { kind: 'a'; v: 1 };
type PairB = { kind: 'b'; v: 1 };
type PairC = { kind: 'c'; v: 1 };
type MergedObj = { a: 1; b: 2 } & { b: 2; c: 3 };
type ImpossibleObj = PairA & PairB;
`;

        const parity = await verifyTypeResolverParityAgainstTsc(typeSystemTs, {
            typeNames: [
                'Role',
                'ApiRoute',
                'UserRecord',
                'UserKeys',
                'RoleField',
                'IdOrActive',
                'UserSummary',
                'UserNoActive',
                'PartialSummary',
                'RequiredSummary',
                'RoleFlags',
                'NonGuest',
                'OnlyAdmin',
                'OnlyTrue',
                'DefiniteNum',
                'DistOnUnion',
                'NonDistOnUnion',
                'DistOnNever',
                'NonDistOnNever',
                'MergedObj',
                'ImpossibleObj'
            ],
            typeExprs: {
                extractedMethods: 'ExtractMethod<ApiRoute>',
                extractedResources: 'ExtractResource<ApiRoute>',
                unwrappedUnion: "UnwrapPayload<{ payload: 1 } | { payload: 'ok' } | { other: true }>",
                headOfTriple: "TupleHead<['first', 2, true]>",
                tailOfTriple: "TupleTail<['first', 2, true]>",
                stringPropsOfUser: 'OnlyStringProps<UserSummary>'
            },
            assignabilityChecks: [
                // Valid structural & union assignability (UNSAT counterexample proofs)
                { from: "'GET:docs'", to: 'ApiRoute' },
                { from: "{ id: number; active: boolean; role: 'admin'; extra: string }", to: 'UserRecord' },
                { from: "{ kind: 'a' | 'b'; v: 1 }", to: 'PairA | PairB' },
                { from: 'never', to: 'UserRecord' },
                { from: 'RequiredSummary', to: 'UserSummary' },
                { from: 'NonGuest', to: 'Role' },
                // Invalid assignability (SAT counterexample witnesses)
                { from: 'ApiRoute', to: "'GET:docs' | 'GET:users'" },
                { from: 'Role', to: "'admin' | 'editor'" },
                { from: "{ kind: 'a' | 'b' | 'c'; v: 1 }", to: 'PairA | PairB' },
                { from: "'DELETE:docs'", to: 'ApiRoute' },
                { from: 'PartialSummary', to: 'UserSummary' }
            ],
            backend: 'fortran_cdcl'
        });

        assert.equal(
            parity.allMatched,
            true,
            `Expected 100% parity with TypeScript ${parity.tsVersion}, got mismatches:\n${JSON.stringify(parity.mismatches, null, 2)}`
        );
        assert.equal(parity.pureJsAliasCount, parity.compilerAstAliasCount);
        assert.ok(parity.totalCount >= 35);

        // Spot-check specific SAT counterexample witnesses synthesized on failing assignability checks
        const routeFail = await checkTypeAssignabilityQCSP(typeSystemTs, 'ApiRoute', "'GET:docs' | 'GET:users'", {
            backend: 'fortran_cdcl',
            verifyWithTsc: true
        });
        assert.equal(routeFail.assignable, false);
        assert.equal(routeFail.matchesTsc, true);
        assert.equal(routeFail.floatOps, 0);
        assert.ok(routeFail.counterexampleType === '"POST:docs"' || routeFail.counterexampleType === '"POST:users"');

        const objDistPass = await checkTypeAssignabilityQCSP(typeSystemTs, "{ kind: 'a' | 'b'; v: 1 }", 'PairA | PairB', {
            backend: 'fortran_cdcl',
            verifyWithTsc: true
        });
        assert.equal(objDistPass.assignable, true);
        assert.equal(objDistPass.verdict, KLEENE3.CONFIRMED);
        assert.equal(objDistPass.matchesTsc, true);
        assert.equal(objDistPass.floatOps, 0);

        const objDistFail = await checkTypeAssignabilityQCSP(typeSystemTs, "{ kind: 'a' | 'b' | 'c'; v: 1 }", 'PairA | PairB', {
            backend: 'fortran_cdcl',
            verifyWithTsc: true
        });
        assert.equal(objDistFail.assignable, false);
        assert.equal(objDistFail.matchesTsc, true);
        assert.equal(objDistFail.counterexampleType, '{ kind: "c"; v: 1 }');

        console.log(
            `  PASS: ${parity.matchedCount}/${parity.totalCount} differential checks matched TypeScript ${parity.tsVersion} ` +
            `(0 mismatches, floatOps=0, SAT counterexamples: ${routeFail.counterexampleType}, ${objDistFail.counterexampleType})`
        );

        // -------------------------------------------------------------------
        // Suite 3: Discriminated-Union Exhaustiveness & Reverse Generic Type Synthesis
        // -------------------------------------------------------------------
        console.log('\n[3/7] Discriminated-Union Exhaustiveness & Reverse Generic Type Synthesis (SAT + Dawn WebGPU, `tsc --strict` Certified)...');
        const exhaustTs = `
type ApiEvent =
  | { kind: 'open'; code: 100 }
  | { kind: 'data'; bytes: 64 }
  | { kind: 'close'; code: 200 }
  | { kind: 'timeout'; ms: 5000 };

export function incompleteHandler(ev: ApiEvent): number {
  switch (ev.kind) {
    case 'open':
      return 1;
    case 'data':
      return 2;
    case 'close':
      return 3;
  }
  return 0;
}

export function completeHandler(ev: ApiEvent): number {
  switch (ev.kind) {
    case 'open':
      return 1;
    case 'data':
      return 2;
    case 'close':
      return 3;
    case 'timeout':
      return 4;
  }
}
`;
        const exhIncomplete = await checkTypeExhaustivenessQCSP(exhaustTs, {
            unionTypeName: 'ApiEvent',
            fnName: 'incompleteHandler',
            backend: 'fortran_cdcl',
            verifyWithTsc: true
        });
        assert.equal(exhIncomplete.exhaustive, false);
        assert.equal(exhIncomplete.verdict, KLEENE3.REFUTED);
        assert.equal(exhIncomplete.matchesTsc, true);
        assert.equal(exhIncomplete.floatOps, 0);
        assert.deepEqual(exhIncomplete.missingMembers, ['{ kind: "timeout"; ms: 5000 }']);
        assert.ok(exhIncomplete.tscCheck.errorCodes.includes('TS2322'));

        const exhComplete = await checkTypeExhaustivenessQCSP(exhaustTs, {
            unionTypeName: 'ApiEvent',
            fnName: 'completeHandler',
            backend: 'fortran_cdcl',
            verifyWithTsc: true
        });
        assert.equal(exhComplete.exhaustive, true);
        assert.equal(exhComplete.verdict, KLEENE3.CONFIRMED);
        assert.equal(exhComplete.matchesTsc, true);
        assert.deepEqual(exhComplete.missingMembers, []);

        // Reverse generic type-level synthesis: RBAC policy matrix + 2-step type-level state machine
        const genericTypeProgTs = `
type Role = 'admin' | 'editor' | 'guest';
type Action = 'read' | 'write' | 'delete';
type Resource = 'docs' | 'secrets';

type CanAccess<R extends Role, A extends Action, Res extends Resource> =
  R extends 'admin'
    ? (A extends 'delete' ? (Res extends 'secrets' ? 'AUDIT' : 'ALLOW') : 'ALLOW')
    : R extends 'editor'
      ? (Res extends 'docs' ? (A extends 'delete' ? 'DENY' : 'ALLOW') : 'DENY')
      : (Res extends 'docs' ? (A extends 'read' ? 'ALLOW' : 'DENY') : 'DENY');

type State = 'IDLE' | 'STAGED' | 'LOCKED' | 'COMMITTED';
type Ev = 'stage' | 'lock' | 'commit' | 'abort';

type Step<S extends State, E extends Ev> =
  S extends 'IDLE' ? (E extends 'stage' ? 'STAGED' : 'IDLE')
  : S extends 'STAGED' ? (E extends 'lock' ? 'LOCKED' : E extends 'abort' ? 'IDLE' : 'STAGED')
  : S extends 'LOCKED' ? (E extends 'commit' ? 'COMMITTED' : E extends 'abort' ? 'IDLE' : 'LOCKED')
  : 'COMMITTED';

type Plan2<S extends State, E1 extends Ev, E2 extends Ev> = Step<Step<S, E1>, E2>;
`;
        // 3a. Synthesize unique ('admin', 'delete', 'secrets') -> 'AUDIT'
        const revAudit = await solveTypeScriptTypeInReverse(genericTypeProgTs, {
            genericTypeName: 'CanAccess',
            targetTypeExpr: "'AUDIT'",
            maxSolutions: 16,
            backend: 'fortran_cdcl',
            verifyWithTsc: true
        });
        assert.equal(revAudit.status, 'SAT');
        assert.equal(revAudit.verdict, KLEENE3.CONFIRMED);
        assert.equal(revAudit.solutionCount, 1);
        assert.equal(revAudit.totalSpaceSize, 18);
        assert.equal(revAudit.floatOps, 0);
        assert.equal(revAudit.solutions[0].instantiation, 'CanAccess<"admin", "delete", "secrets">');
        assert.equal(revAudit.tscVerification.ok, true, `tsc rejected reverse type solution: ${JSON.stringify(revAudit.tscVerification.diagnostics)}`);

        // 3b. Enumerate ALL 8 tuples resolving to 'ALLOW'
        const revAllow = await solveTypeScriptTypeInReverse(genericTypeProgTs, {
            genericTypeName: 'CanAccess',
            targetTypeExpr: "'ALLOW'",
            maxSolutions: 32,
            backend: 'fortran_cdcl',
            verifyWithTsc: true
        });
        assert.equal(revAllow.status, 'SAT');
        assert.equal(revAllow.solutionCount, 8);
        assert.equal(revAllow.floatOps, 0);
        assert.equal(revAllow.tscVerification.ok, true);

        // 3c. Prove unreachable type 'SUPER_ROOT' is UNSAT (and certified unreachable across all 18 rows by tsc!)
        const revUnsat = await solveTypeScriptTypeInReverse(genericTypeProgTs, {
            genericTypeName: 'CanAccess',
            targetTypeExpr: "'SUPER_ROOT'",
            maxSolutions: 8,
            backend: 'fortran_cdcl',
            verifyWithTsc: true
        });
        assert.equal(revUnsat.status, 'UNSAT');
        assert.equal(revUnsat.verdict, KLEENE3.REFUTED);
        assert.equal(revUnsat.exactProof, true);
        assert.equal(revUnsat.solutionCount, 0);
        assert.equal(revUnsat.tscVerification.ok, true);
        assert.equal(revUnsat.tscVerification.checkedUnreachableRows, 18);

        // 3d. 2-step state-machine type planning from 'STAGED' -> 'COMMITTED' (pin S to 'STAGED' via paramDomains!)
        const revPlan = await solveTypeScriptTypeInReverse(genericTypeProgTs, {
            genericTypeName: 'Plan2',
            paramDomains: { S: "'STAGED'" },
            targetTypeExpr: "'COMMITTED'",
            maxSolutions: 16,
            backend: 'fortran_cdcl',
            verifyWithTsc: true
        });
        assert.equal(revPlan.status, 'SAT');
        assert.equal(revPlan.solutionCount, 1);
        assert.equal(revPlan.solutions[0].instantiation, 'Plan2<"STAGED", "lock", "commit">');
        assert.equal(revPlan.tscVerification.ok, true);

        // 3e. Compile CanAccess<R, A, Res> == 'AUDIT' to QCSP DSL and solve directly on Dawn WebGPU!
        const typeQcsp = compileTypeLevelQueryToQcspDSL(genericTypeProgTs, {
            genericTypeName: 'CanAccess',
            targetTypeExpr: "'AUDIT'"
        });
        assert.equal(typeQcsp.expectedMatchCount, 1);
        const typeRunner = new GoldenProcessRunner(typeQcsp.spec, { device, seed: 2584 });
        let gpuTypeArgs = null;
        try {
            if (device) await typeRunner.initGPU(device);
            const typeRunRes = await typeRunner.runGPU({ batchSize: 16, totalStepsOverride: 48 });
            assert.ok(typeRunRes.bestConfirmed, 'Expected Dawn WebGPU QCSP type query to produce a CONFIRMED winner');
            assert.equal(
                typeRunRes.bestConfirmed.primaryScore,
                1000,
                `Expected exact type_match=1 (score 1000), got ${typeRunRes.bestConfirmed.primaryScore}`
            );
            gpuTypeArgs = typeQcsp.decodeConfigToTypeArgs(typeRunRes.bestConfirmed.config);
            assert.deepEqual(gpuTypeArgs, { R: '"admin"', A: '"delete"', Res: '"secrets"' });
        } finally {
            typeRunner.destroy();
        }

        // Certify the WebGPU-discovered type arguments directly inside real tsc --strict!
        const gpuCertSrc = [
            genericTypeProgTs,
            'type __Eq<A, B> = (<T>() => T extends A ? 1 : 2) extends (<T>() => T extends B ? 1 : 2) ? true : false;',
            `const __gpuWinnerOk: __Eq<CanAccess<${gpuTypeArgs.R}, ${gpuTypeArgs.A}, ${gpuTypeArgs.Res}>, 'AUDIT'> = true;`
        ].join('\n');
        assert.equal(checkTypeScriptWithCompiler(gpuCertSrc, { strict: true }).ok, true);

        console.log(
            `  PASS: Exhaustiveness matched tsc (missing=${exhIncomplete.missingMembers[0]}, complete=UNSAT); ` +
            `reverse generic types: AUDIT=1/18, ALLOW=8/18, SUPER_ROOT=UNSAT, Plan2=${revPlan.solutions[0].instantiation}, ` +
            `Dawn WebGPU QCSP winner=${JSON.stringify(gpuTypeArgs)} (all certified by tsc --strict)`
        );

        // -------------------------------------------------------------------
        // Suite 4: Value-Level Reverse Execution (4-Round TS ARX Hash + Collatz Preimages)
        // -------------------------------------------------------------------
        console.log('\n[4/7] Value-Level Reverse Execution: 4-Round TS ARX/Feistel Inversion & Collatz Preimage Enumeration...');
        const arxTs = `
export function tsArxFeistelDigest16(k0: number, k1: number): number {
  // $QCSP BV(k0, 8)
  // $QCSP BV(k1, 8)
  let left: number = k0 & 255;
  let right: number = k1 & 255;
  const consts: number[] = [157, 89, 233, 55];
  for (let r = 0; r < 4; r++) {
    const mix: number = ((right * 5) + consts[r]) & 255;
    const rot: number = ((right << 3) | (right >>> 5)) & 255;
    const fVal: number = (mix ^ rot) & 255;
    [left, right] = [right, (left ^ fVal) & 255];
  }
  return ((left << 8) | right) & 65535;
}
`;
        const secretK0 = 173;
        const secretK1 = 91;
        const fwdDigest = runNativeTypeScriptFunction(arxTs, { k0: secretK0, k1: secretK1 });
        assert.equal(fwdDigest.ok, true);
        assert.equal(fwdDigest.typeCheckOk, true);
        const targetDigest = fwdDigest.returnValue;

        const invArx = await runTypeScriptInReverse(arxTs, {
            targetReturn: targetDigest,
            bitWidth: 16,
            backend: 'fortran_cdcl',
            verifyWithNativeTypeScript: true
        });
        assert.equal(invArx.status, 'SAT');
        assert.equal(invArx.verdict, KLEENE3.CONFIRMED);
        assert.equal(invArx.floatOps, 0);
        assert.equal(invArx.nativeTsCheck.typeCheckOk, true);
        assert.equal(invArx.nativeTsCheck.matchesTarget, true);
        assert.deepEqual(invArx.synthesizedInputs, { k0: secretK0, k1: secretK1 });

        // Collatz 5-step preimage enumeration & Garden-of-Eden UNSAT
        const collatzTs = `
export function tsCollatz5(seed: number): number {
  // $QCSP DOMAIN(seed, 1, 63)
  let n: number = seed;
  for (let step = 0; step < 5; step++) {
    if ((n & 1) === 0) {
      n = n >>> 1;
    } else {
      n = 3 * n + 1;
    }
  }
  return n;
}
`;
        const invCollatz = await runTypeScriptInReverse(collatzTs, {
            targetReturn: 1,
            bitWidth: 12,
            maxSolutions: 32,
            backend: 'fortran_cdcl',
            verifyWithNativeTypeScript: true
        });
        assert.equal(invCollatz.status, 'SAT');
        assert.equal(invCollatz.floatOps, 0);

        const bruteSeeds = [];
        for (let s = 1; s <= 63; s++) {
            const r = runNativeTypeScriptFunction(collatzTs, { seed: s }, { strictTypeCheck: false });
            if (r.returnValue === 1) bruteSeeds.push(s);
        }
        const satSeeds = invCollatz.solutions.map((s) => s.inputs.seed).sort((x, y) => x - y);
        assert.deepEqual(satSeeds, bruteSeeds, 'Expected SAT reverse execution to enumerate the exact complete Collatz preimage set');

        const gardenUnsat = await runTypeScriptInReverse(collatzTs, {
            targetReturn: 500,
            bitWidth: 12,
            maxSolutions: 4,
            backend: 'fortran_cdcl',
            verifyWithNativeTypeScript: false
        });
        assert.equal(gardenUnsat.status, 'UNSAT');
        assert.equal(gardenUnsat.verdict, KLEENE3.REFUTED);
        assert.equal(gardenUnsat.exactProof, true);

        console.log(
            `  PASS: 4-round ARX inverted (digest=0x${targetDigest.toString(16)}, k1=0x${invArx.synthesizedInputs.k1.toString(16)}, ` +
            `${invArx.totalSolverWallMs.toFixed(1)}ms, 0 floats); Collatz preimages=[${satSeeds.join(',')}] exact match, target=500 UNSAT`
        );

        // -------------------------------------------------------------------
        // Suite 5: Relational TS Execution + Live Dawn WebGPU Reverse QCSP + Strict Decompile
        // -------------------------------------------------------------------
        console.log('\n[5/7] Relational TS Execution, Dawn WebGPU QCSP Reverse Search & Strict `DSL -> TS` Decompilation...');
        const relTs = `
export function tsOrderedStats(x: number, y: number, z: number): [number, number] {
  // $QCSP DOMAIN(x, 1, 31)
  // $QCSP DOMAIN(y, 1, 31)
  // $QCSP DOMAIN(z, 1, 31)
  if (!(x < y && y < z)) {
    throw new Error('Requires strictly increasing x < y < z');
  }
  const s: number = x + y + z;
  const spread: number = z - x;
  return [s, spread];
}
`;
        const relRes = await solveTypeScriptRelational(relTs, {
            pinnedInputs: { y: 12 },
            pinnedOutputs: [39, 9],
            bitWidth: 8,
            backend: 'fortran_cdcl',
            verifyWithNativeTypeScript: true
        });
        assert.equal(relRes.status, 'SAT');
        assert.equal(relRes.nativeTsCheck.typeCheckOk, true);
        assert.equal(relRes.nativeTsCheck.matchesTarget, true);
        assert.equal(relRes.synthesizedInputs.x, 9);
        assert.equal(relRes.synthesizedInputs.y, 12);
        assert.equal(relRes.synthesizedInputs.z, 18);

        // Value-level Dawn WebGPU reverse search from TS union-typed parameters
        const quadTs = `
type Dom15 = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 | 13 | 14 | 15;

export function tsQuadTarget(x: Dom15, y: Dom15): number {
  return 3 * x + 2 * y + 5;
}
`;
        const revDsl = compileTypeScriptASTToQcspDSL(quadTs, { reverseTarget: 55 });
        const revRunner = new GoldenProcessRunner(revDsl.spec, { device, seed: 1597 });
        let rx = 0;
        let ry = 0;
        try {
            if (device) await revRunner.initGPU(device);
            const revGpuOut = await revRunner.runGPU({ batchSize: 16, totalStepsOverride: 48 });
            assert.ok(revGpuOut.bestConfirmed, 'Expected Dawn WebGPU QCSP value-level reverse search to find CONFIRMED winner');
            assert.equal(
                revGpuOut.bestConfirmed.primaryScore,
                1000,
                `Expected exact hit score 1000, got ${revGpuOut.bestConfirmed.primaryScore}`
            );
            rx = Math.round(revGpuOut.bestConfirmed.config.x);
            ry = Math.round(revGpuOut.bestConfirmed.config.y);
            const realQuad = runNativeTypeScriptFunction(quadTs, { x: rx, y: ry });
            assert.equal(realQuad.typeCheckOk, true);
            assert.equal(realQuad.returnValue, 55);
        } finally {
            revRunner.destroy();
        }

        // Strict decompilation QCSP DSL -> TypeScript
        const fwdDsl = compileTypeScriptASTToQcspDSL(quadTs);
        const decomp = decompileQcspDSLToTypeScriptAST(fwdDsl.dslText, { functionName: 'decompiledQuad' });
        const decompTsc = checkTypeScriptWithCompiler(decomp.tsSource, { strict: true });
        assert.equal(decompTsc.ok, true, `Decompiled TS failed tsc --strict: ${JSON.stringify(decompTsc.diagnostics)}`);
        const decompExec = runNativeTypeScriptFunction(decomp.tsSource, { x: rx, y: ry });
        assert.equal(decompExec.returnValue, 55);

        console.log(
            `  PASS: Relational solved (x=${relRes.synthesizedInputs.x}, y=${relRes.synthesizedInputs.y}, z=${relRes.synthesizedInputs.z}); ` +
            `Dawn WebGPU QCSP hit 3*${rx}+2*${ry}+5=55; decompiled TS passed tsc --strict (0 errors)`
        );

        // -------------------------------------------------------------------
        // Suite 6: Bit-Exact TypeScript SAT Miter Bug-Finding & UNSAT Proof
        // -------------------------------------------------------------------
        console.log('\n[6/7] Bit-Exact TypeScript SAT Miter Bug-Finding & Equivalence Proof...');
        const specClampTs = `
export function clampSpec(x: number, w: number, bias: number): number {
  // $QCSP DOMAIN(x, 0, 31)
  // $QCSP DOMAIN(w, 0, 7)
  // $QCSP DOMAIN(bias, 0, 15)
  const acc: number = x * w + bias;
  if (acc > 180) {
    return 180;
  }
  return acc;
}
`;
        const buggyClampTs = `
export function clampBuggy(x: number, w: number, bias: number): number {
  // $QCSP DOMAIN(x, 0, 31)
  // $QCSP DOMAIN(w, 0, 7)
  // $QCSP DOMAIN(bias, 0, 15)
  const acc: number = x * w + bias;
  if (acc >= 180) {
    return acc === 180 ? 179 : 180;
  }
  return acc;
}
`;
        const fixedClampTs = `
export function clampFixed(x: number, w: number, bias: number): number {
  // $QCSP DOMAIN(x, 0, 31)
  // $QCSP DOMAIN(w, 0, 7)
  // $QCSP DOMAIN(bias, 0, 15)
  return Math.min(180, x * w + bias);
}
`;
        const miterBug = await findTypeScriptMiterBug(specClampTs, buggyClampTs, {
            bitWidth: 10,
            backend: 'fortran_cdcl',
            verifyWithNativeTypeScript: true
        });
        assert.equal(miterBug.bugFound, true);
        assert.equal(miterBug.equivalent, false);
        assert.equal(miterBug.nativeTsCheck.specTypeCheckOk, true);
        assert.equal(miterBug.nativeTsCheck.implTypeCheckOk, true);
        assert.equal(miterBug.nativeTsCheck.confirmedDivergence, true);
        assert.equal(miterBug.nativeTsCheck.specReturn, 180);
        assert.equal(miterBug.nativeTsCheck.implReturn, 179);

        const miterFixed = await findTypeScriptMiterBug(specClampTs, fixedClampTs, {
            bitWidth: 10,
            backend: 'fortran_cdcl',
            verifyWithNativeTypeScript: true
        });
        assert.equal(miterFixed.equivalent, true);
        assert.equal(miterFixed.bugFound, false);
        assert.equal(miterFixed.status, 'UNSAT');
        assert.equal(miterFixed.verdict, KLEENE3.CONFIRMED);

        console.log(
            `  PASS: Miter caught off-by-one bug at ${JSON.stringify(miterBug.counterexample)} ` +
            `(spec=180 vs buggy=179 in real TS) & proved Math.min equivalent (UNSAT)`
        );

        // -------------------------------------------------------------------
        // Suite 7: Stage-2 Bidirectional TypeScript <-> QCSP DSL WebGPU Transformer + Lingo Seal
        // -------------------------------------------------------------------
        console.log('\n[7/7] Stage-2 Bidirectional `TypeScript <-> QCSP DSL` WebGPU Transformer + Frozen `dsl_only` SHA-256 & Lingo Seal...');
        const reusableDslBundle = loadReusableQcspDslWeights(REUSABLE_DSL_WEIGHTS_PATH);
        const shaBefore = reusableDslBundle.weightsSha256;
        assert.ok(shaBefore && shaBefore.length === 64, 'Expected valid SHA-256 on frozen dsl_only weights');

        const corpus = buildVerifiedTypeScriptQcspParallelCorpus();
        assert.equal(corpus.length, 10);
        for (const item of corpus) {
            const chk = checkTypeScriptWithCompiler(item.tsSource, { strict: true });
            assert.equal(chk.ok, true, `Corpus item '${item.name}' failed tsc --strict: ${JSON.stringify(chk.diagnostics)}`);
        }

        const bridge = new GoldenTypeScriptDSLBidirectionalTransformer(device, reusableDslBundle, {
            seed: 2584,
            batchSize: 32
        });
        try {
            const trainSummary = await bridge.fitBidirectional(corpus, { epochs: 6 });
            assert.equal(trainSummary.trainedPairs, 10);
            assert.equal(trainSummary.reusableDslIntegrity.valid, true);
            assert.equal(trainSummary.reusableDslIntegrity.actualSha256, shaBefore);

            let fwdConfirmed = 0;
            for (const item of corpus) {
                const tr = await bridge.translateTypeScriptToQcspDSL(item.tsSource, {
                    beamWidth: 4,
                    bitWidth: 5,
                    verifyWithMiter: true,
                    backend: 'fortran_cdcl'
                });
                assert.equal(tr.syntaxValid, true, `A+(G+) syntax check failed on ${item.name}`);
                assert.equal(tr.verdict, KLEENE3.CONFIRMED, `Forward miter failed on ${item.name}: ${JSON.stringify(tr.counterexample)}`);
                fwdConfirmed++;
            }
            assert.equal(fwdConfirmed, corpus.length);

            let revConfirmed = 0;
            let sampleNeuralTs = null;
            for (const item of corpus.slice(0, 6)) {
                const tr = await bridge.translateQcspDSLToTypeScript(item.dslText, {
                    functionName: `${item.name}Neural`,
                    beamWidth: 4,
                    bitWidth: 5,
                    verifyWithMiter: true,
                    verifyWithTsc: true,
                    backend: 'fortran_cdcl'
                });
                assert.equal(tr.syntaxValid, true);
                assert.equal(tr.tscStrictOk, true, `Neurally translated TS failed tsc --strict: ${JSON.stringify(tr.tscDiagnostics)}`);
                assert.equal(tr.verdict, KLEENE3.CONFIRMED, `Reverse miter failed on ${item.name}`);
                if (!sampleNeuralTs) sampleNeuralTs = { item, tr };
                revConfirmed++;
            }
            assert.equal(revConfirmed, 6);

            // Execute neurally reverse-translated TypeScript directly in the real compiler + VM!
            const origOut = runNativeTypeScriptFunction(sampleNeuralTs.item.tsSource, { a: 5, b: 3 });
            const neuralOut = runNativeTypeScriptFunction(sampleNeuralTs.tr.tsSource, { a: 5, b: 3 });
            assert.equal(neuralOut.typeCheckOk, true);
            assert.equal(neuralOut.returnValue, origOut.returnValue);

            const ckpt = await bridge.exportBidirectionalCheckpoint({ testSuite: 'golden_typescript_ast_type_resolver_and_dsl_bridge_test' });
            assert.equal(ckpt.format, TYPESCRIPT_DSL_BIDIR_WEIGHTS_FORMAT);
            assert.equal(ckpt.parentReusableDslSha256, shaBefore);
        } finally {
            bridge.destroy();
        }

        // Verify frozen dsl_only weights unchanged on disk & in memory
        const diskCheck = verifyReusableDslWeightsUnchanged(loadReusableQcspDslWeights(REUSABLE_DSL_WEIGHTS_PATH), shaBefore);
        assert.equal(diskCheck.valid, true);
        assert.equal(diskCheck.actualSha256, shaBefore);

        // Cryptographically seal the reverse generic type UNSAT proof to Lingo
        const seal = sealResultToLingo(revUnsat.ir, revUnsat.solverResult, {
            author: 'Numerak/GoldenTypeScriptASTBridge',
            version: '3.1.0',
            bookRef: 'book_of_numerak_golden_satisfiability'
        });
        const sealVerify = verifyLingoSeal(seal.lingoText);
        assert.equal(sealVerify.valid, true);

        const elapsedMs = (performance.now() - tStart).toFixed(0);
        console.log(
            `  PASS: Forward TS->DSL=${corpus.length}/${corpus.length} CONFIRMED, Reverse DSL->TS=6/6 CONFIRMED & tsc --strict clean, ` +
            `dsl_only SHA-256 intact (${shaBefore.slice(0, 12)}...), Lingo seal=${seal.sha256.slice(0, 12)}... verified`
        );
        console.log(`\nALL 7/7 TYPESCRIPT AST, TYPE-RESOLVER & QCSP DSL BRIDGE SUITES PASSED in ${elapsedMs}ms.`);
    } finally {
        closeSharedFortranBandCdclDaemon();
    }
}

main().catch((err) => {
    closeSharedFortranBandCdclDaemon();
    console.error('\nFAILED:', err);
    process.exit(1);
});
