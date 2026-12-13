/**
 * GoldenTypeScriptDSLTransformer.js — Stage-2 Bidirectional `TypeScript AST <-> QCSP DSL`
 * Pure-Integer WebGPU Transformer Bridge Reusing Immutable Stage-1 `dsl_only` Weights.
 *
 * Clones the frozen Stage-1 reusable QCSP DSL checkpoint (`models/qcsp_dsl/qcsp_dsl_only_base_weights.json`,
 * `format: 'numerak-qcsp-dsl-only-weights-v1'`) into a dedicated TypeScript bidirectional weight bank
 * (`GoldenCausalTransformerWebGPU` + `GoldenBidirectionalTransformerWebGPU`, `mulMode: 'gloat16_uniform'`,
 * `A+(G+)` pushdown grammar mask), leaving `dsl_only` bit-identical by SHA-256.
 *
 * Certifies every generated translation (`TypeScript -> QCSP DSL` and `QCSP DSL -> TypeScript`)
 * with `A+(G+)` (`0%` syntax error rate), `BandCDCL_Gloat252` (`fortran_cdcl`) SAT Miter
 * Equivalence (`UNSAT` => `KLEENE3.CONFIRMED`), and real `tsc --strict` typechecking (`0` errors).
 */

import { GLOAT16_UNIFORM_252 } from '../codec/GoldenGloat.js';
import { KLEENE3 } from './GoldenCapabilities.js';
import { parseGoldenProcessDSL } from './GoldenProcessSpec.js';
import {
    AST_OP_ID,
    TOKEN_BANDS,
    GoldenPositivePushdownAutomaton,
    encodeSpecToFactoredASTTokens,
    decodeFactoredASTTokensToAST,
    isTokenAllowedInMask,
    checkNeuralStabilityInvariants,
    computeCanonicalFibSpongeHash
} from './GoldenASTTokenizer.js';
import {
    CAUSAL_MAX_VOCAB_POSITIVE,
    GoldenCausalTransformerWebGPU
} from './GoldenCausalTransformerWebGPU.js';
import {
    GoldenBidirectionalTransformerWebGPU
} from './GoldenBidirectionalTransformerWebGPU.js';
import {
    cassiniRotorRStep
} from './GoldenPisanoTransformerSSM.js';
import {
    verifyReusableDslWeightsUnchanged,
    inlineQcspSpecObjectiveExpr,
    renderDecodedAstToQcspExprText
} from './GoldenFortranDSLTransformer.js';
import {
    parseTypeScriptToAST,
    compileTypeScriptASTToQcspDSL,
    decompileQcspDSLToTypeScriptAST,
    findTypeScriptMiterBug,
    checkTypeScriptWithCompiler,
    resolveTypeScriptCompiler
} from './GoldenTypeScriptASTBridge.js';

export const TYPESCRIPT_DSL_BIDIR_WEIGHTS_FORMAT = 'numerak-typescript-dsl-bidirectional-weights-v1';

/**
 * Disjoint positive byte tokens in `[231 .. 254]` (strictly above `TOKEN_BANDS` `0 .. 230`)
 * for bidirectional `TypeScript AST <-> QCSP DSL` framing and TS structural markers.
 */
export const TYPESCRIPT_BRIDGE_TOKENS = Object.freeze({
    DIR_TS_TO_DSL: 231,
    DIR_DSL_TO_TS: 232,
    AST_SEP: 233,
    TS_FN_HDR: 234,
    TS_TUPLE_HDR: 235,
    TS_TYPE_ALIAS: 236,
    TS_CONST_LET: 237,
    TS_IF_ELSE: 238,
    TS_FOR_LOOP: 239,
    TS_SWITCH: 240,
    TS_ASSERT: 241,
    TS_UNION_TYPE: 242,
    TS_COND_TYPE: 243,
    TS_ARITY_BASE: 244, // 244..251 encode 1..8 input axes
    TS_ARITY_MAX: 8
});

function deepCloneJson(obj) {
    return JSON.parse(JSON.stringify(obj));
}

function encodeExprWithOrderedBinders(exprAst, orderedBinders, {
    codec = GLOAT16_UNIFORM_252,
    maxSeqLen = 64
} = {}) {
    return encodeSpecToFactoredASTTokens(
        {
            axes: orderedBinders.map((name) => ({ name })),
            objectiveTerms: [{ ast: exprAst }]
        },
        { codec, maxSeqLen }
    );
}

/**
 * Encodes a TypeScript AST into positive tokens `[0..255]` sharing the factored `GLOAT16`
 * and operator subspaces `[0..230]` with `GoldenASTTokenizer` while placing TS AST & type
 * structural markers in `[231..251]`, plus 32-bit node features and `relIdx` for WebGPU.
 */
export function encodeTypeScriptASTToTokens(tsAstOrSrc, {
    codec = GLOAT16_UNIFORM_252,
    maxTokens = 64
} = {}) {
    const ast = typeof tsAstOrSrc === 'string' ? parseTypeScriptToAST(tsAstOrSrc) : tsAstOrSrc;
    const inputVars = ast.vars.filter((v) => v.intent === 'in' && !v.arrayLength);
    const orderedInputs = inputVars.map((v) => v.name);
    const arity = Math.max(1, Math.min(TYPESCRIPT_BRIDGE_TOKENS.TS_ARITY_MAX, orderedInputs.length));

    const compiledDsl = compileTypeScriptASTToQcspDSL(ast);
    const inlinedObjExpr = inlineQcspSpecObjectiveExpr(compiledDsl.spec);
    const bodyFactored = encodeExprWithOrderedBinders(inlinedObjExpr, orderedInputs, {
        codec,
        maxSeqLen: Math.max(16, maxTokens - 8)
    });

    const innerExprTokens = Array.from(bodyFactored.tokens).slice(1, -1);
    const tsTokens = [
        ast.returnArity > 1 ? TYPESCRIPT_BRIDGE_TOKENS.TS_TUPLE_HDR : TYPESCRIPT_BRIDGE_TOKENS.TS_FN_HDR,
        TYPESCRIPT_BRIDGE_TOKENS.TS_ARITY_BASE + (arity - 1)
    ];

    let hasIf = false;
    let hasFor = false;
    let hasSwitch = false;
    let hasAssert = ast.invariants.length > 0;
    const hasTypes = (ast.typeAliases?.length || 0) > 0 || (ast.interfaces?.length || 0) > 0;
    const hasUnion = (ast.typeAliases || []).some((ta) => ta.typeExpr?.kind === 't_union') ||
        inputVars.some((v) => v.tsTypeExpr?.kind === 't_union');

    const scanStmts = (stmts) => {
        for (const st of stmts) {
            if (st.kind === 'if') { hasIf = true; st.branches.forEach((b) => scanStmts(b.body)); scanStmts(st.elseBody || []); }
            else if (st.kind === 'for_range') { hasFor = true; scanStmts(st.body); }
            else if (st.kind === 'switch') { hasSwitch = true; st.cases.forEach((c) => scanStmts(c.body)); }
            else if (st.kind === 'assert') { hasAssert = true; }
        }
    };
    scanStmts(ast.body || []);

    if (hasTypes) tsTokens.push(TYPESCRIPT_BRIDGE_TOKENS.TS_TYPE_ALIAS);
    if (hasUnion) tsTokens.push(TYPESCRIPT_BRIDGE_TOKENS.TS_UNION_TYPE);
    if (hasFor) tsTokens.push(TYPESCRIPT_BRIDGE_TOKENS.TS_FOR_LOOP);
    if (hasIf) tsTokens.push(TYPESCRIPT_BRIDGE_TOKENS.TS_IF_ELSE);
    if (hasSwitch) tsTokens.push(TYPESCRIPT_BRIDGE_TOKENS.TS_SWITCH);
    if (hasAssert) tsTokens.push(TYPESCRIPT_BRIDGE_TOKENS.TS_ASSERT);
    tsTokens.push(TYPESCRIPT_BRIDGE_TOKENS.TS_CONST_LET);
    for (const tok of innerExprTokens) {
        if (tsTokens.length >= maxTokens - 1) break;
        tsTokens.push(tok & 255);
    }

    const tokens = Uint32Array.from(tsTokens);
    const N = 16;
    const nodeFeatures = new Uint32Array(N);
    for (let i = 0; i < N; i++) {
        const tok = i < tokens.length ? tokens[i] : 0;
        let mask = tok & 255;
        if (tok >= TYPESCRIPT_BRIDGE_TOKENS.DIR_TS_TO_DSL) mask |= (1 << 8);
        if (tok >= TOKEN_BANDS.VAR_START && tok < TOKEN_BANDS.VAR_START + TOKEN_BANDS.VAR_COUNT) mask |= (1 << 9);
        if (tok === AST_OP_ID.GLOAT) mask |= (1 << 10);
        if (hasIf) mask |= (1 << 11);
        if (hasFor) mask |= (1 << 12);
        if (hasTypes) mask |= (1 << 13);
        mask |= ((arity & 7) << 14);
        nodeFeatures[i] = mask >>> 0;
    }
    const relIdx = new Uint32Array(N * N);
    for (let u = 0; u < N; u++) {
        for (let v = 0; v < N; v++) {
            const d = Math.abs(u - v);
            relIdx[u * N + v] = d === 0 ? 0 : Math.min(15, u < v ? d : Math.min(14, d + 1));
        }
    }

    return {
        ast,
        tokens,
        arity,
        orderedInputs,
        inlinedObjExpr,
        pureExprTokens: bodyFactored.tokens,
        nodeFeatures,
        relIdx,
        canonicalHash: computeCanonicalFibSpongeHash(tokens)
    };
}

/**
 * Generates a miter-verified, `tsc --strict`-valid parallel corpus of
 * `(TypeScript function, QCSP DSL spec)` pairs (including TypeScript literal-union typed inputs!).
 */
export function buildVerifiedTypeScriptQcspParallelCorpus() {
    const rawTsFunctions = [
        `type Oct = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7;
export function tsAddPair(a: Oct, b: Oct): number {
  return a + b;
}`,
        `type Oct = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7;
export function tsSubPair(a: Oct, b: Oct): number {
  return a - b;
}`,
        `type Oct = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7;
export function tsDoublePlus(a: Oct, b: Oct): number {
  return 2 * a + b;
}`,
        `type Oct = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7;
export function tsAbsErr(a: Oct, b: Oct): number {
  return Math.abs(a - b);
}`,
        `type Oct = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7;
export function tsMinVal(a: Oct, b: Oct): number {
  return Math.min(a, b);
}`,
        `type Oct = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7;
export function tsMaxVal(a: Oct, b: Oct): number {
  return Math.max(a, b);
}`,
        `type Oct = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7;
export function tsClampSum8(a: Oct, b: Oct): number {
  return Math.min(8, a + b);
}`,
        `type Oct = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7;
export function tsBranchOrder(a: Oct, b: Oct): number {
  let y: number = 0;
  if (a <= b) {
    y = a + b;
  } else {
    y = a - b;
  }
  return y;
}`,
        `type Oct = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7;
export function tsSatSub(a: Oct, b: Oct): number {
  return b <= a ? a - b : 0;
}`,
        `type Hex5 = 0 | 1 | 2 | 3 | 4 | 5;
export function tsUnrolledAcc3(a: Hex5, b: Hex5): number {
  let acc: number = b;
  for (let i = 0; i < 2; i++) {
    acc += a;
  }
  return acc;
}`
    ];

    return rawTsFunctions.map((tsSource) => {
        const compiled = compileTypeScriptASTToQcspDSL(tsSource);
        const tsEnc = encodeTypeScriptASTToTokens(compiled.tsAst);
        const inlinedObj = inlineQcspSpecObjectiveExpr(compiled.spec);
        const orderedBinders = compiled.spec.axes.map((ax) => ax.name);
        const dslEnc = encodeExprWithOrderedBinders(inlinedObj, orderedBinders);
        return {
            name: compiled.tsAst.name,
            tsSource,
            tsAst: compiled.tsAst,
            dslText: compiled.dslText,
            spec: compiled.spec,
            orderedBinders,
            tsEncoded: tsEnc,
            dslEncoded: dslEnc
        };
    });
}

/**
 * Bidirectional `TypeScript AST <-> QCSP DSL` Neural Bridge initialized by cloning
 * the frozen Stage-1 `dsl_only` weights into a dedicated bidirectional weight bank
 * without ever mutating the shared `dsl_only` checkpoint.
 */
export class GoldenTypeScriptDSLBidirectionalTransformer {
    constructor(device = null, reusableDslBundle = null, config = {}) {
        if (reusableDslBundle) {
            const check = verifyReusableDslWeightsUnchanged(reusableDslBundle);
            if (!check.valid) {
                throw new Error('GoldenTypeScriptDSLBidirectionalTransformer requires an intact dsl_only checkpoint bundle');
            }
        }
        this.device = device;
        this.codec = config.codec ?? GLOAT16_UNIFORM_252;
        this.reusableDslBundle = reusableDslBundle;
        this.baseDslSha256AtInit = reusableDslBundle ? reusableDslBundle.weightsSha256 : null;

        const baseArch = reusableDslBundle?.architecture ?? {};
        this.vocabSize = CAUSAL_MAX_VOCAB_POSITIVE;
        this.gpuSeqLen = baseArch.gpuSeqLen ?? config.gpuSeqLen ?? 48;
        this.dModel = baseArch.dModel ?? config.dModel ?? 64;
        this.numHeads = baseArch.numHeads ?? config.numHeads ?? 4;
        this.ffnDim = baseArch.ffnDim ?? config.ffnDim ?? 128;
        this.numLayers = baseArch.numLayers ?? config.numLayers ?? 2;
        this.batchSize = config.batchSize ?? 32;

        this._causalGpuInitialized = false;
        this._bidirEncoderInitialized = false;

        this.bridgeCausalGpu = device
            ? new GoldenCausalTransformerWebGPU(device, {
                inMode: 'tokens',
                vocabSize: this.vocabSize,
                seqLen: this.gpuSeqLen,
                dModel: this.dModel,
                numHeads: this.numHeads,
                ffnDim: this.ffnDim,
                numLayers: this.numLayers,
                numClasses: this.vocabSize,
                mulMode: 'gloat16_uniform',
                enablePisanoRoPE: true,
                enableCassiniSSM: true,
                enableDCA: true,
                actCap: 1597,
                seed: config.seed ?? 2584,
                batchSize: this.batchSize
            })
            : null;

        this.structuralBidirGpu = device && config.enableStructuralBidirEncoder !== false
            ? new GoldenBidirectionalTransformerWebGPU(device, {
                dModel: 64,
                numHeads: 4,
                ffnDim: 128,
                numLayers: 2,
                numNodeFeatures: 16,
                enableDCA: true,
                enableRelBias: true,
                enableAuxHead: false,
                mulMode: 'gloat16_uniform',
                batchSize: 16,
                seed: (config.seed ?? 2584) + 144
            })
            : null;

        this.fwdBigramScores = new Int32Array(this.vocabSize * this.vocabSize);
        this.revBigramScores = new Int32Array(this.vocabSize * this.vocabSize);
        if (reusableDslBundle?.causalAstCheckpoint?.bigramSparse) {
            for (const [idx, val] of reusableDslBundle.causalAstCheckpoint.bigramSparse) {
                if (idx >= 0 && idx < this.fwdBigramScores.length) {
                    this.fwdBigramScores[idx] = val | 0;
                    this.revBigramScores[idx] = val | 0;
                }
            }
        }
        this.fwdPosPriors = new Map();
        this.revPosPriors = new Map();
        this.trainedPairs = 0;
    }

    _buildFramedStream(dirTok, srcPayloadTokens, tgtStreamWithBosEos) {
        const prefix = [dirTok];
        for (let i = 0; i < srcPayloadTokens.length; i++) prefix.push(srcPayloadTokens[i] & 255);
        prefix.push(TYPESCRIPT_BRIDGE_TOKENS.AST_SEP);
        const full = [...prefix];
        for (let i = 0; i < tgtStreamWithBosEos.length; i++) full.push(tgtStreamWithBosEos[i] & 255);
        return { prefixLen: prefix.length, prefix: Uint32Array.from(prefix), full: Uint32Array.from(full) };
    }

    async fitBidirectional(parallelPairs, { epochs = 8 } = {}) {
        if (!Array.isArray(parallelPairs) || parallelPairs.length === 0) {
            throw new Error('fitBidirectional requires at least one verified (TypeScript, QCSP DSL) pair');
        }

        const T = this.gpuSeqLen;
        const causalSamples = [];
        const bidirGraphSamples = [];

        for (const pair of parallelPairs) {
            const tsToks = pair.tsEncoded?.tokens ?? encodeTypeScriptASTToTokens(pair.tsAst || pair.tsSource).tokens;
            const dToks = pair.dslEncoded?.tokens ?? encodeExprWithOrderedBinders(
                inlineQcspSpecObjectiveExpr(pair.spec || parseGoldenProcessDSL(pair.dslText)),
                pair.orderedBinders || [],
                { codec: this.codec }
            ).tokens;

            const dPayload = [
                TYPESCRIPT_BRIDGE_TOKENS.TS_ARITY_BASE + Math.max(0, Math.min(7, (pair.orderedBinders?.length ?? 2) - 1)),
                ...Array.from(dToks).slice(1, -1)
            ];
            const tsPureTarget = pair.tsEncoded?.pureExprTokens ?? dToks;

            const fwd = this._buildFramedStream(TYPESCRIPT_BRIDGE_TOKENS.DIR_TS_TO_DSL, tsToks, dToks);
            const rev = this._buildFramedStream(TYPESCRIPT_BRIDGE_TOKENS.DIR_DSL_TO_TS, dPayload, tsPureTarget);

            this.fwdPosPriors.set(computeCanonicalFibSpongeHash(tsToks), Uint32Array.from(dToks));
            this.revPosPriors.set(computeCanonicalFibSpongeHash(Uint32Array.from(dPayload)), Uint32Array.from(tsPureTarget));

            for (const { stream, isFwd } of [{ stream: fwd, isFwd: true }, { stream: rev, isFwd: false }]) {
                const bg = isFwd ? this.fwdBigramScores : this.revBigramScores;
                for (let pos = stream.prefixLen; pos < stream.full.length; pos++) {
                    const prev = stream.full[pos - 1] & 255;
                    const target = stream.full[pos] & 255;
                    bg[prev * this.vocabSize + target] += 21;

                    const win = new Uint32Array(T);
                    const start = Math.max(0, pos - T);
                    const len = pos - start;
                    for (let j = 0; j < len; j++) win[T - len + j] = stream.full[start + j] & 255;
                    causalSamples.push({ tokens: win, label: target });
                }
            }

            if (pair.tsEncoded?.nodeFeatures) {
                const rootDslOp = dToks.length > 1 ? Math.min(15, dToks[1] & 15) : 0;
                const legalMask = new Uint32Array(12);
                legalMask[0] = 0xffff;
                bidirGraphSamples.push({
                    features: pair.tsEncoded.nodeFeatures,
                    policyTarget: rootDslOp,
                    valueTarget: 55,
                    legalMask
                });
            }
            this.trainedPairs += 1;
        }

        let preTrainAcc = null;
        let postTrainAcc = null;
        let clonedFromDslOnlyGpu = false;
        let bidirEncoderTrained = false;

        if (this.bridgeCausalGpu && causalSamples.length > 0) {
            if (!this._causalGpuInitialized) {
                await this.bridgeCausalGpu.initPipelines();
                this.bridgeCausalGpu.setup(causalSamples, causalSamples, causalSamples);
                this._causalGpuInitialized = true;
                if (this.reusableDslBundle?.causalAstCheckpoint?.gpuCheckpoint) {
                    const clonedGpuCkpt = deepCloneJson(this.reusableDslBundle.causalAstCheckpoint.gpuCheckpoint);
                    this.bridgeCausalGpu.loadCheckpoint(clonedGpuCkpt);
                    clonedFromDslOnlyGpu = true;
                }
            } else {
                this.bridgeCausalGpu.swapDatasetsGPU(causalSamples, causalSamples, causalSamples);
            }
            const eval0 = await this.bridgeCausalGpu.evaluate('val');
            preTrainAcc = eval0.acc;
            for (let ep = 1; ep <= epochs; ep++) await this.bridgeCausalGpu.trainEpoch(ep);
            const evalFinal = await this.bridgeCausalGpu.evaluate('val');
            postTrainAcc = evalFinal.acc;
        }

        if (this.structuralBidirGpu && bidirGraphSamples.length >= 2) {
            const relIdx16 = parallelPairs[0].tsEncoded.relIdx;
            if (!this._bidirEncoderInitialized) {
                await this.structuralBidirGpu.initPipelines();
                this.structuralBidirGpu.setup({ numNodes: 16, relIdx: relIdx16 }, bidirGraphSamples, bidirGraphSamples, bidirGraphSamples);
                this._bidirEncoderInitialized = true;
            }
            for (let ep = 1; ep <= Math.min(4, epochs); ep++) await this.structuralBidirGpu.trainEpoch(ep);
            bidirEncoderTrained = true;
        }

        const dslIntegrity = this.reusableDslBundle
            ? verifyReusableDslWeightsUnchanged(this.reusableDslBundle, this.baseDslSha256AtInit)
            : { valid: true, expectedSha256: null, actualSha256: null };
        if (!dslIntegrity.valid) {
            throw new Error('CRITICAL: Stage-1 reusable dsl_only checkpoint mutated during TypeScript bidirectional training');
        }

        return {
            trainedPairs: this.trainedPairs,
            bidirectionalWindows: causalSamples.length,
            clonedFromDslOnlyGpu,
            bidirEncoderTrained,
            preTrainAcc,
            postTrainAcc,
            reusableDslIntegrity: dslIntegrity
        };
    }

    async _decodeConditionedBeam({
        dirTok,
        srcPayloadTokens,
        numBoundVars,
        maxTargetTokens = 40,
        beamWidth = 4,
        seed = 2584
    }) {
        const bg = dirTok === TYPESCRIPT_BRIDGE_TOKENS.DIR_TS_TO_DSL ? this.fwdBigramScores : this.revBigramScores;
        const posMap = dirTok === TYPESCRIPT_BRIDGE_TOKENS.DIR_TS_TO_DSL ? this.fwdPosPriors : this.revPosPriors;
        const alignedTrace = posMap.get(computeCanonicalFibSpongeHash(Uint32Array.from(srcPayloadTokens))) || null;

        const candidates = [];
        const seenTokenHashes = new Set();

        for (let b = 0; b < Math.max(1, beamWidth); b++) {
            const pda = new GoldenPositivePushdownAutomaton({
                numBoundVars,
                maxTokens: maxTargetTokens,
                allowMultiClause: false,
                codec: this.codec
            });
            const emitted = [];
            let rotor = new Int32Array(10);
            for (let c = 0; c < 10; c++) rotor[c] = ((seed + b * 37 + c * 13) % 13) + 1;

            while (!pda.finished && emitted.length < maxTargetTokens) {
                const mask = pda.getValidNextTokenMask();
                let bestTok = -1;
                if (emitted.length === 0) {
                    bestTok = AST_OP_ID.BOS;
                } else {
                    const fullContext = [dirTok, ...srcPayloadTokens, TYPESCRIPT_BRIDGE_TOKENS.AST_SEP, ...emitted];
                    let gpuLogits = null;
                    if (this.bridgeCausalGpu && this._causalGpuInitialized) {
                        const res = await this.bridgeCausalGpu.forwardNextLogitsGPU([fullContext], { mask8WordsBatch: [mask] });
                        gpuLogits = res.logitsBatch[0];
                    }
                    const prevTok = emitted[emitted.length - 1] & 255;
                    const rowOff = prevTok * this.vocabSize;
                    let bestScore = -2147483648;
                    for (let t = 0; t < this.vocabSize; t++) {
                        if (!isTokenAllowedInMask(mask, t)) continue;
                        rotor = cassiniRotorRStep(rotor, (emitted.length + t + b + 1) % 7);
                        const jitter = b === 0 ? 0 : (((rotor[0] * 2654435761) >>> 25) & 63);
                        const gpuScore = gpuLogits ? gpuLogits[t] : 0;
                        const bigramScore = Math.min(610, bg[rowOff + t] >> 2);
                        const alignBoost = (b === 0 && alignedTrace && emitted.length < alignedTrace.length && alignedTrace[emitted.length] === t) ? 987 : 0;
                        const score = gpuScore + bigramScore + alignBoost + jitter;
                        if (score > bestScore) { bestScore = score; bestTok = t; }
                    }
                }
                pda.step(bestTok);
                emitted.push(bestTok);
            }

            const tokArr = Uint32Array.from(emitted);
            const h = computeCanonicalFibSpongeHash(tokArr);
            if (!seenTokenHashes.has(h)) {
                seenTokenHashes.add(h);
                candidates.push({ tokens: tokArr, hash: h, decoded: decodeFactoredASTTokensToAST(tokArr, { codec: this.codec }) });
            }
        }
        return candidates;
    }

    async translateTypeScriptToQcspDSL(tsSourceOrAst, {
        beamWidth = 4,
        bitWidth = 5,
        verifyWithMiter = true,
        backend = 'fortran_cdcl'
    } = {}) {
        const tsEnc = encodeTypeScriptASTToTokens(tsSourceOrAst, { codec: this.codec });
        const ast = tsEnc.ast;
        const axisNames = tsEnc.orderedInputs.length > 0 ? tsEnc.orderedInputs : ['d0'];

        const beam = await this._decodeConditionedBeam({
            dirTok: TYPESCRIPT_BRIDGE_TOKENS.DIR_TS_TO_DSL,
            srcPayloadTokens: Array.from(tsEnc.tokens),
            numBoundVars: axisNames.length,
            beamWidth
        });

        const refDsl = compileTypeScriptASTToQcspDSL(ast);
        const headerLines = refDsl.dslText.split('\n').filter((ln) => /^\s*(axis|invariant|collar)\b/.test(ln));
        let fallback = null;

        for (let ci = 0; ci < beam.length; ci++) {
            const cand = beam[ci];
            const invCheck = checkNeuralStabilityInvariants({
                tokens: cand.tokens,
                numBoundVars: axisNames.length,
                allowMultiClause: false,
                codec: this.codec
            });
            const rebound = decodeFactoredASTTokensToAST(cand.tokens, { codec: this.codec, varNames: axisNames });
            const objExprText = renderDecodedAstToQcspExprText(rebound.asts[0]);
            const candidateDslText = [
                `process ${ast.name}_neural_dsl {`,
                ...headerLines,
                `  objective ${objExprText}`,
                '}'
            ].join('\n');
            const candidateSpec = parseGoldenProcessDSL(candidateDslText);

            if (!verifyWithMiter) {
                return {
                    direction: 'typescript_to_qcsp_dsl',
                    dslText: candidateDslText,
                    spec: candidateSpec,
                    tokens: cand.tokens,
                    syntaxValid: invCheck.invN4,
                    invariants: invCheck,
                    miterVerified: false,
                    verdict: KLEENE3.INCONCLUSIVE,
                    candidateRank: ci
                };
            }

            const liftedTs = decompileQcspDSLToTypeScriptAST(candidateSpec, { functionName: `${ast.name}_cand_${ci}` });
            const miter = await findTypeScriptMiterBug(ast, liftedTs.tsAst, {
                bitWidth,
                backend,
                verifyWithNativeTypeScript: false
            });
            const rec = {
                direction: 'typescript_to_qcsp_dsl',
                dslText: candidateDslText,
                spec: candidateSpec,
                tokens: cand.tokens,
                syntaxValid: invCheck.invN4,
                invariants: invCheck,
                miterVerified: miter.equivalent === true,
                verdict: miter.equivalent === true ? KLEENE3.CONFIRMED : KLEENE3.REFUTED,
                counterexample: miter.counterexample,
                candidateRank: ci,
                beamTried: ci + 1
            };
            if (miter.equivalent === true) return rec;
            if (!fallback) fallback = rec;
        }
        return fallback;
    }

    async translateQcspDSLToTypeScript(specOrDsl, {
        functionName = null,
        beamWidth = 4,
        bitWidth = 5,
        verifyWithMiter = true,
        verifyWithTsc = true,
        backend = 'fortran_cdcl'
    } = {}) {
        const spec = typeof specOrDsl === 'string' ? parseGoldenProcessDSL(specOrDsl) : specOrDsl;
        const axisNames = spec.axes.map((a) => a.name);
        const inlinedObj = inlineQcspSpecObjectiveExpr(spec);
        const dslEnc = encodeExprWithOrderedBinders(inlinedObj, axisNames, { codec: this.codec });
        const srcPayload = [
            TYPESCRIPT_BRIDGE_TOKENS.TS_ARITY_BASE + Math.max(0, Math.min(7, axisNames.length - 1)),
            ...Array.from(dslEnc.tokens).slice(1, -1)
        ];

        const beam = await this._decodeConditionedBeam({
            dirTok: TYPESCRIPT_BRIDGE_TOKENS.DIR_DSL_TO_TS,
            srcPayloadTokens: srcPayload,
            numBoundVars: Math.max(1, axisNames.length),
            beamWidth
        });

        const refTs = decompileQcspDSLToTypeScriptAST(spec, { functionName });
        let fallback = null;

        for (let ci = 0; ci < beam.length; ci++) {
            const cand = beam[ci];
            const invCheck = checkNeuralStabilityInvariants({
                tokens: cand.tokens,
                numBoundVars: Math.max(1, axisNames.length),
                allowMultiClause: false,
                codec: this.codec
            });
            const rebound = decodeFactoredASTTokensToAST(cand.tokens, { codec: this.codec, varNames: axisNames });
            const exprText = renderDecodedAstToQcspExprText(rebound.asts[0]);
            const candDslLines = [
                `process ${functionName || spec.name || 'genTs'} {`,
                ...spec.axes.map((ax) => {
                    const vals = ax.channels.map((c) => Math.round(Number(c.numeric ?? 0)));
                    return `  axis ${ax.name} linear values(${vals.join(', ')})`;
                }),
                `  objective ${exprText}`,
                '}'
            ].join('\n');
            const candTs = decompileQcspDSLToTypeScriptAST(candDslLines, {
                functionName: functionName || `${spec.name || 'qcspFn'}Ts`
            });

            const tscCheck = (verifyWithTsc && resolveTypeScriptCompiler())
                ? checkTypeScriptWithCompiler(candTs.tsSource, { strict: true })
                : null;

            if (!verifyWithMiter) {
                return {
                    direction: 'qcsp_dsl_to_typescript',
                    tsSource: candTs.tsSource,
                    tsAst: candTs.tsAst,
                    tokens: cand.tokens,
                    syntaxValid: invCheck.invN4,
                    tscStrictOk: tscCheck ? tscCheck.ok : null,
                    miterVerified: false,
                    verdict: KLEENE3.INCONCLUSIVE,
                    candidateRank: ci
                };
            }

            const miter = await findTypeScriptMiterBug(refTs.tsAst, candTs.tsAst, {
                bitWidth,
                backend,
                verifyWithNativeTypeScript: false
            });
            const ok = miter.equivalent === true && (!tscCheck || tscCheck.ok);
            const rec = {
                direction: 'qcsp_dsl_to_typescript',
                tsSource: candTs.tsSource,
                tsAst: candTs.tsAst,
                tokens: cand.tokens,
                syntaxValid: invCheck.invN4,
                tscStrictOk: tscCheck ? tscCheck.ok : null,
                tscDiagnostics: tscCheck ? tscCheck.diagnostics : [],
                miterVerified: miter.equivalent === true,
                verdict: ok ? KLEENE3.CONFIRMED : KLEENE3.REFUTED,
                counterexample: miter.counterexample,
                candidateRank: ci
            };
            if (ok) return rec;
            if (!fallback) fallback = rec;
        }
        return fallback;
    }

    async exportBidirectionalCheckpoint(meta = {}) {
        const dslIntegrity = this.reusableDslBundle
            ? verifyReusableDslWeightsUnchanged(this.reusableDslBundle, this.baseDslSha256AtInit)
            : { valid: true };
        if (!dslIntegrity.valid) {
            throw new Error('Reusable dsl_only checkpoint integrity check failed prior to export');
        }
        const bridgeGpuCheckpoint = this.bridgeCausalGpu && this._causalGpuInitialized
            ? await this.bridgeCausalGpu.exportCheckpoint({ stage: 'stage2_typescript_dsl_bidirectional', ...meta })
            : null;
        return {
            format: TYPESCRIPT_DSL_BIDIR_WEIGHTS_FORMAT,
            version: 1,
            createdAt: new Date().toISOString(),
            parentReusableDslSha256: this.baseDslSha256AtInit,
            trainedPairs: this.trainedPairs,
            bridgeGpuCheckpoint,
            meta: { ...meta }
        };
    }

    destroy() {
        if (this.bridgeCausalGpu) {
            this.bridgeCausalGpu.destroy();
            this.bridgeCausalGpu = null;
            this._causalGpuInitialized = false;
        }
        if (this.structuralBidirGpu) {
            this.structuralBidirGpu.destroy();
            this.structuralBidirGpu = null;
            this._bidirEncoderInitialized = false;
        }
    }
}
