/**
 * GoldenGeneralSeq2SeqEnergyPipelineWebGPU.js — General-Purpose Pure-Integer
 * Train / Validate / Test Sequence-to-Sequence Compositional Tiled Energy-Based
 * Transformer (`QCSP -> Tiled SMT -> Multi-Layer Manifold Stack`) on Dawn WebGPU!
 *
 * Strictly ZERO softmax, ZERO probability priors, ZERO cross-entropy, ZERO IEEE-754 floats
 * in WGSL compute shaders, and ZERO FHE coupling!
 *
 * Generalizes `GoldenEnergyBasedTiledTransformerWebGPU` from a 7-way Lingo decision router
 * into a full **Open-Vocabulary Sequence-to-Sequence Train / Validate / Test Pipeline**
 * benchmarked directly against authentic **WMT14 French -> English (`wmt/wmt14` `fr-en`)**
 * (`train` / `validation` / `test` splits):
 *
 *   1. **Learned Subword / Lexical Variable-Dimension Tile Tokenizer (`GoldenGeneralSubwordTileTokenizer`):**
 *      - Trains bilingual subword/word vocabularies (`fr` & `en`) from raw text with zero language-specific
 *        rules, plus **Symmetric Pointwise Integer Mutual-Information / Co-Occurrence Lexical Anchors**
 *        and **Variable-Dimension Tile Stacking (`21 -> 55 -> 144 -> 377` dims)** based on corpus surprise
 *        + Golay `(24, 12, d=8)` syndrome novelty!
 *   2. **Learned Port Lifecycle & O(1) Cold-Tundra Coverage Wipe (Zero Softmax Cross-Attention!):**
 *      - Every source token opens an integer **Coverage & Alignment Port** (`remainingMass in {0, 1}`).
 *      - Once a source span's port is satisfied (or closed by local punctuation/clause seal), it turns
 *        **COLD** and is bypassed in **`O(1)`** via `GoldenColdTundraManifoldIndex` rather than re-scanning
 *        the entire source sentence at every target word (`O(N^2)` cross-attention eliminated!).
 *   3. **Multi-Layer Pure-Integer Dawn WebGPU Energy Backbone (`2-Layer ReLU-Subductive + Direct Highway`):**
 *      - Replaces the single linear matrix with a **2-Layer Nonlinear Integer Energy Network**
 *        (`featDim [128] -> hiddenDim [64] Golden-ReLU -> vocabSize [V]` + direct subductive lexical
 *        alignment highway) evaluated on **Dawn WebGPU in pure `i32`** (`0`-ULP CPU==GPU parity!) and
 *        trained end-to-end via **Hard-Negative Rival-Masked LeCun Contrastive Hinge** with Euclidean
 *        quotient-remainder (`remW1`, `remW2`, `remDirect`) conservation!
 *   4. **On-the-Fly Frontier Tile SMT Decoder (`GoldenSolverIR` / `TileBitVectorBuilder`):**
 *      - Enforces exact **Numeric / Entity / Date Preservation**, **Anti-Stutter Zeckendorf Non-Repetition**,
 *        and **Length-Envelope Termination** at decode time (`UNSAT` refutation of hallucinations before emission),
 *        reporting full **Train / Validation / Test** metrics: Contrastive Energy Loss, Token Top-1 / Top-5
 *        Recall, Corpus **BLEU-4**, **chrF**, **Exact Number/Entity Preservation %**, and **$O(1)$ Cold-Source Wipe %**!
 */

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { KLEENE3 } from './GoldenCapabilities.js';
import { FIB_I32 } from './GoldenBoltzmann.js';
import {
    GLOAT16_UNIFORM_252,
    encodeGloat,
    createUGloatConfig,
    UGLOAT16_POS,
    encodeUGloat,
    decodeUGloat,
    ugloatRecip,
    ugloatMul,
    partialHarmonicQuantizer
} from '../codec/GoldenGloat.js';
import {
    PHI_PLUS_SUB252,
    REGULAR_LARGE_FIB18,
    gloatLogAddSub252,
    runQuantumBandBackpropGloat252
} from './GoldenBooleanLogic.js';
import {
    defineGoldenProcess,
    parseGoldenProcessDSL,
    optimizeChiralPortalSheetSequenceDP,
    synthesizeGoldenWarpedLatticeSeeds,
    deriveStructuralMetaPriors
} from './GoldenProcessSpec.js';
import {
    createSolverIR,
    lowerIRToCNF,
    solveGoldenIR
} from './GoldenSolverIR.js';
import {
    TileBitVectorBuilder,
    detangleTileGraph
} from './GoldenTileDetanglerAndUpsert.js';
import {
    certifyNonlinearInvariantIntervalICP,
    verifyTileExhaustiveCPU,
    verifyTileExhaustiveGPU
} from './GoldenIntervalAndTileSweepWebGPU.js';
import {
    computeBitScaleSmoothnessProfile,
    GoldenSteepnessObservatory
} from '../math/GoldenMetaScalingEngine.js';
import { polygammaFactorialCascade } from '../math/GoldenFactorialTowerSmoothnessAnalyzer.js';
import {
    Q43_20_ONE_BIG,
    makeIntervalQ43_20,
    GoldenVariableDimTileQuantizer,
    GoldenColdTundraManifoldIndex,
    extractSpanResonanceLanes16
} from './GoldenTiledEnergyManifoldStack.js';
import {
    settleUnevenPhiSeamAttractorI32
} from './GoldenEnergyBasedTiledTransformerWebGPU.js';
import {
    SYNTAX_IR_ROLES,
    SPAN_DELIMITER_KINDS,
    annotateSourceStructuralSpans,
    evalGoldenCosineWave4I32,
    isAuthenticCrossLingualCognate,
    GoldenDiffusedSyntaxNeuralIRController
} from './GoldenSyntaxNeuralIRAndDiffusedGrammarSMT.js';

export const SEQ_SPECIAL_TOKENS = Object.freeze({
    PAD: '<pad>',
    BOS: '<bos>',
    EOS: '<eos>',
    UNK: '<unk>',
    NUM_COPY: '<num_copy>',       // Compositional slot copying exact numeric/date literals across source -> target seam!
    ENTITY_COPY: '<entity_copy>'  // Compositional slot preserving proper nouns / technical OOV entities (Bogota, Florez, wingsuit, Monserrate, Washington)!
});

export const SEQ_SPECIAL_IDS = Object.freeze({
    PAD: 0,
    BOS: 1,
    EOS: 2,
    UNK: 3,
    NUM_COPY: 4,
    ENTITY_COPY: 5
});

// ============================================================================
// 1. GENERAL UNICODE WORD/SUBWORD SEGMENTER & CORPUS METRICS (BLEU-4 & chrF)
// ============================================================================

export function segmentTextToSurfaceAtoms(text) {
    const raw = String(text || '').normalize('NFC').trim();
    if (!raw) return [];
    // Joins French space/nbsp-grouped thousands (`3 000` -> `3000` when normalized, or keeps exact literal) as a single numeric atom!
    const regex = /\d{1,3}(?:[\s\u00a0\u202f]\d{3})+|\d+(?:[.,]\d+)*|(?:[ldjmnstLDJMNST]|qu|Qu)['’]|[\p{L}]+(?:[-'][\p{L}]+)*|[^\s\p{L}\p{N}]/gu;
    return raw.match(regex) || [];
}

export function isNumericAtom(atom) {
    return /^\d{1,3}(?:[\s\u00a0\u202f]\d{3})+$|^\d+(?:[.,]\d+)*$/.test(atom);
}

export function normalizeNumericAtom(atom) {
    return String(atom || '').replace(/[\s\u00a0\u202f]+/g, '');
}

export function isNamedOrTechnicalEntityAtom(atom, idxInSent, prevAtom = '') {
    if (!atom || isNumericAtom(atom) || /^[^\p{L}\p{N}]+$/u.test(atom)) return false;
    // Mid-sentence capitalized proper noun (e.g. `Jhonathan`, `Florez`, `Bogota`, `Monserrate`, `Washington`, `États-Unis`)
    if (idxInSent > 0 && !/^[.!?:]$/.test(prevAtom) && /^\p{Lu}/u.test(atom) && atom.length >= 2) return true;
    // Explicitly quoted technical loanword (`"wingsuit"`)
    if ((prevAtom === '"' || prevAtom === '«' || prevAtom === '“') && atom.length >= 4) return true;
    return false;
}

export function detokenizeSurfaceAtoms(atoms) {
    let out = '';
    let asciiQuoteOpen = false;
    let prevWasOpeningQuote = false;
    for (let i = 0; i < atoms.length; i++) {
        const tok = atoms[i];
        if (!tok || tok === SEQ_SPECIAL_TOKENS.PAD || tok === SEQ_SPECIAL_TOKENS.BOS || tok === SEQ_SPECIAL_TOKENS.EOS) continue;
        if (tok.startsWith('##')) {
            out += tok.slice(2);
            prevWasOpeningQuote = false;
            continue;
        }
        const prevTok = i > 0 ? atoms[i - 1] : '';
        const isClosingAsciiQuote = tok === '"' && asciiQuoteOpen;
        const isOpeningAsciiQuote = tok === '"' && !asciiQuoteOpen;
        const wouldMergeNumbers =
            (/^\d/.test(tok) && /[.,]$/.test(prevTok) && i >= 2 && /\d$/.test(atoms[i - 2])) ||
            (/^\d{3}\b/.test(tok) && /^\d{1,3}$/.test(prevTok));
        const noSpaceBefore =
            !wouldMergeNumbers &&
            (isClosingAsciiQuote ||
                /^[.,!?;:%)\]}”»]$/.test(tok) ||
                /^'(?:s|t|re|ve|ll|d|m)$/i.test(tok));
        const prevEndsOpen =
            !wouldMergeNumbers &&
            i > 0 &&
            (prevWasOpeningQuote || /['’([{"“«]$/.test(prevTok) && prevTok !== '"');
        if (out.length > 0 && !noSpaceBefore && !prevEndsOpen) {
            out += ' ';
        }
        out += tok;
        if (tok === '"') {
            asciiQuoteOpen = !asciiQuoteOpen;
            prevWasOpeningQuote = isOpeningAsciiQuote;
        } else {
            prevWasOpeningQuote = /^[“«]$/.test(tok);
        }
    }
    return out.trim();
}

/**
 * Standard Corpus-Level BLEU-4 (Papineni et al., with +1 add-one smoothing for n >= 2 & brevity penalty).
 */
export function computeCorpusBleu4(referencesList, hypothesesList) {
    const clipped = [0, 0, 0, 0];
    const total = [0, 0, 0, 0];
    let refLen = 0;
    let hypLen = 0;

    for (let s = 0; s < hypothesesList.length; s++) {
        const refToks = segmentTextToSurfaceAtoms(referencesList[s]).map((t) =>
            isNumericAtom(t) ? normalizeNumericAtom(t) : t.toLowerCase()
        );
        const hypToks = segmentTextToSurfaceAtoms(hypothesesList[s]).map((t) =>
            isNumericAtom(t) ? normalizeNumericAtom(t) : t.toLowerCase()
        );
        refLen += refToks.length;
        hypLen += hypToks.length;

        for (let n = 1; n <= 4; n++) {
            if (hypToks.length < n) continue;
            const refCounts = new Map();
            for (let i = 0; i <= refToks.length - n; i++) {
                const ng = refToks.slice(i, i + n).join('\u0001');
                refCounts.set(ng, (refCounts.get(ng) || 0) + 1);
            }
            const hypCounts = new Map();
            for (let i = 0; i <= hypToks.length - n; i++) {
                const ng = hypToks.slice(i, i + n).join('\u0001');
                hypCounts.set(ng, (hypCounts.get(ng) || 0) + 1);
            }
            total[n - 1] += Math.max(0, hypToks.length - n + 1);
            for (const [ng, hCnt] of hypCounts.entries()) {
                clipped[n - 1] += Math.min(hCnt, refCounts.get(ng) || 0);
            }
        }
    }

    if (hypLen === 0) return { bleu4: 0, p1: 0, p2: 0, p3: 0, p4: 0, brevityPenalty: 0 };
    const p = [0, 1, 2, 3].map((k) =>
        k === 0
            ? clipped[0] / Math.max(1, total[0])
            : (clipped[k] + 1) / (total[k] + 1)
    );
    const bp = hypLen >= refLen ? 1.0 : Math.exp(1.0 - refLen / Math.max(1, hypLen));
    const logAvg = 0.25 * (Math.log(Math.max(1e-9, p[0])) + Math.log(p[1]) + Math.log(p[2]) + Math.log(p[3]));
    const bleu4 = bp * Math.exp(logAvg) * 100.0;

    return {
        bleu4: +bleu4.toFixed(2),
        p1: +(p[0] * 100).toFixed(2),
        p2: +(p[1] * 100).toFixed(2),
        p3: +(p[2] * 100).toFixed(2),
        p4: +(p[3] * 100).toFixed(2),
        brevityPenalty: +bp.toFixed(3)
    };
}

/**
 * Character n-gram F-score (`chrF`, Popovic 2015, `n = 1..6`, `beta = 2`) — standard WMT companion metric!
 */
export function computeCorpusChrF(referencesList, hypothesesList, { maxN = 6, beta = 2 } = {}) {
    let sumPrec = 0;
    let sumRec = 0;
    let validOrders = 0;

    for (let n = 1; n <= maxN; n++) {
        let matchTotal = 0;
        let hypTotal = 0;
        let refTotal = 0;

        for (let s = 0; s < hypothesesList.length; s++) {
            const refStr = String(referencesList[s] || '').toLowerCase().replace(/\s+/g, ' ').trim();
            const hypStr = String(hypothesesList[s] || '').toLowerCase().replace(/\s+/g, ' ').trim();
            if (refStr.length >= n) {
                const rc = new Map();
                for (let i = 0; i <= refStr.length - n; i++) {
                    const g = refStr.slice(i, i + n);
                    rc.set(g, (rc.get(g) || 0) + 1);
                }
                refTotal += refStr.length - n + 1;
                if (hypStr.length >= n) {
                    const hc = new Map();
                    for (let i = 0; i <= hypStr.length - n; i++) {
                        const g = hypStr.slice(i, i + n);
                        hc.set(g, (hc.get(g) || 0) + 1);
                    }
                    hypTotal += hypStr.length - n + 1;
                    for (const [g, c] of hc.entries()) {
                        matchTotal += Math.min(c, rc.get(g) || 0);
                    }
                }
            }
        }
        if (hypTotal > 0 && refTotal > 0) {
            sumPrec += matchTotal / hypTotal;
            sumRec += matchTotal / refTotal;
            validOrders++;
        }
    }

    if (validOrders === 0) return 0;
    const avgP = sumPrec / validOrders;
    const avgR = sumRec / validOrders;
    if (avgP + avgR === 0) return 0;
    const b2 = beta * beta;
    return +(((1 + b2) * avgP * avgR) / (b2 * avgP + avgR) * 100.0).toFixed(2);
}

// ============================================================================
// 2. LEARNED BILINGUAL SUBWORD/WORD TILE TOKENIZER + PURE-INTEGER CO-OCCURRENCE
// ============================================================================

/**
 * Exact Pure-Integer Floor Square Root `isqrt(n)` (`0` IEEE floats!)
 */
export function isqrtU64BigInt(nBig) {
    if (nBig <= 0n) return 0n;
    if (nBig < 4n) return 1n;
    let x = 1n << BigInt((nBig.toString(2).length + 1) >> 1);
    while (true) {
        const y = (x + nBig / x) >> 1n;
        if (y >= x) return x;
        x = y;
    }
}

export class GoldenGeneralSubwordTileTokenizer {
    constructor({
        maxSourceVocab = 16384,
        maxTargetVocab = 8192,
        maxDim = 377,
        fissionThresholdDim = 233
    } = {}) {
        this.maxSourceVocab = maxSourceVocab | 0;
        this.maxTargetVocab = maxTargetVocab | 0;
        this.fissionThresholdDim = fissionThresholdDim | 0;
        this.quantizer = new GoldenVariableDimTileQuantizer({ maxDim });

        this.srcTokToId = new Map();
        this.srcIdToTok = [];
        this.srcFreq = new Uint32Array(0);

        this.tgtTokToId = new Map();
        this.tgtIdToTok = [];
        this.tgtCasedCanonical = [];
        this.tgtFreq = new Uint32Array(0);
        this.tgtCleanPrefixIndex = new Map();

        // Learned pure-integer Gloat-252 cross-tile resonance table: srcId -> Array<{ tgtId, gainI32, gloatSub252 }>
        this.srcToTgtAffinities = new Map();
        // Forward `<BOS> -> ...` AND Backward `... <- <EOS>` Target Bigram Couplings for Bidirectional Meet-in-the-Middle!
        this.tgtBigramAffinities = new Map();         // prevId -> Map<nextId, gainI32>
        this.tgtBackwardBigramAffinities = new Map(); // nextId -> Map<prevId, gainI32>
        // Learned corpus stem/suffix morpheme bank for High-Dim (`>= 233d`) Token Fission!
        this.srcStemBank = new Set();
        this.srcSuffixBank = new Set([
            'ement', 'ation', 'ations', 'ateurs', 'ateur', 'atrice', 'isation', 'issements', 'issement',
            'ières', 'ière', 'iques', 'ique', 'ables', 'able', 'ibles', 'ible', 'aires', 'aire',
            'iennes', 'ienne', 'iens', 'ien', 'euses', 'euse', 'ments', 'ment', 'aux', 'elles', 'elle',
            'ants', 'ant', 'ents', 'ent', 'ées', 'ée', 'és', 'er', 'ir', 'es', 's'
        ]);
        this.fissionEventsCount = 0;

        this.srcEmbeddings16 = [];
        this.tgtEmbeddings16 = [];
        this.bpeCodec = null;
        this.syntaxIrController = new GoldenDiffusedSyntaxNeuralIRController();
    }

    /**
     * Manifold-Driven High-Dim Token Fission (`dim >= 233d` -> `root_stem (+) derivational/inflectional_suffix`):
     *   Whenever a long/rare/compound French token (`len >= 7`, `freq <= 25`) triggers high manifold dimensionality
     *   (`>= fissionThresholdDim`, e.g. `233d..377d`) and lacks a direct whole-word lexical anchor (or is OOV),
     *   splits at the highest-frequency in-vocabulary root stem + recognized morphological suffix!
     */
    fissionHighDimSourceWord(lowTok) {
        if (!lowTok || lowTok.length < 7 || !/^[\p{L}-]+$/u.test(lowTok)) return null;
        // 1. Compound hyphen fission (`au-dessus`, `États-Unis`, `court-circuit`, `auto-école`)
        if (lowTok.includes('-')) {
            const parts = lowTok.split('-').filter((p) => p.length >= 2);
            if (parts.length >= 2 && parts.some((p) => this.srcTokToId.has(p) || this.tgtTokToId.has(p))) {
                return parts;
            }
        }
        // 2. Prefix + Root + Suffix Morpheme Fission (`anticonstitutionnellement`, `intergouvernemental`, `autoroutière`, `planificateurs`)
        const prefixes = ['inter', 'anti', 'auto', 'trans', 'contre', 'super', 'hyper', 'micro', 'multi', 'ré', 're', 'dé'];
        let work = lowTok;
        const out = [];
        for (const pref of prefixes) {
            if (work.length >= pref.length + 5 && work.startsWith(pref)) {
                const rem = work.slice(pref.length);
                if (this.srcTokToId.has(rem) || rem.length >= 6) {
                    out.push(pref);
                    work = rem;
                    break;
                }
            }
        }
        let bestStem = null;
        let bestSuf = null;
        let bestScore = -1;
        for (const suf of this.srcSuffixBank) {
            if (work.length >= suf.length + 4 && work.endsWith(suf)) {
                const stem = work.slice(0, work.length - suf.length);
                for (const candStem of [stem, `${stem}e`, `${stem}er`, stem.replace(/i$/, 'y')]) {
                    const sid = this.srcTokToId.get(candStem);
                    const freq = sid !== undefined ? (this.srcFreq[sid] || 0) : 0;
                    const cleanStem = candStem.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
                    const hasTgtCognate =
                        this.tgtTokToId.has(cleanStem) ||
                        (cleanStem.length >= 5 && this.tgtCleanPrefixIndex.has(`5:${cleanStem.slice(0, 5)}`)) ||
                        (cleanStem.length >= 4 && this.tgtCleanPrefixIndex.has(`4:${cleanStem.slice(0, 4)}`));
                    const sc = freq * 4 + (hasTgtCognate ? 144 : 0) + suf.length * 5;
                    if ((freq >= 3 || hasTgtCognate) && sc > bestScore) {
                        bestScore = sc;
                        bestStem = candStem;
                        bestSuf = `##${suf}`;
                    }
                }
            }
        }
        if (bestStem) {
            out.push(bestStem, bestSuf);
            return out;
        }
        return out.length > 0 ? [...out, work] : null;
    }

    fitParallelCorpus(parallelPairs) {
        const srcCounts = new Map();
        const tgtCounts = new Map();
        const tgtCasingVotes = new Map();
        const sampleSpans = [];
        this.fissionEventsCount = 0;

        const tokenizedPairs = [];
        for (const pair of parallelPairs) {
            const frAtoms = segmentTextToSurfaceAtoms(pair.fr);
            const enAtoms = segmentTextToSurfaceAtoms(pair.en);
            tokenizedPairs.push({ frAtoms, enAtoms });

            if (sampleSpans.length < 16000) {
                for (const atom of frAtoms) {
                    if (sampleSpans.length >= 16000) break;
                    sampleSpans.push({
                        text: atom.toLowerCase(),
                        keepsOpenPort: atom.length > 3,
                        openPortCount: atom.length >= 8 ? 2 : 1
                    });
                }
            }

            for (const a of frAtoms) {
                const low = isNumericAtom(a) ? SEQ_SPECIAL_TOKENS.NUM_COPY : a.toLowerCase();
                srcCounts.set(low, (srcCounts.get(low) || 0) + 1);
            }
            for (const a of enAtoms) {
                const low = isNumericAtom(a) ? SEQ_SPECIAL_TOKENS.NUM_COPY : a.toLowerCase();
                tgtCounts.set(low, (tgtCounts.get(low) || 0) + 1);
                if (!isNumericAtom(a)) {
                    if (!tgtCasingVotes.has(low)) tgtCasingVotes.set(low, new Map());
                    const cm = tgtCasingVotes.get(low);
                    cm.set(a, (cm.get(a) || 0) + 1);
                }
            }
        }

        // Also register canonical morphological suffix tiles (`##ement`, `##ateurs`, `##ière`, `##és`, `##s`) in source vocab!
        for (const suf of this.srcSuffixBank) {
            srcCounts.set(`##${suf}`, (srcCounts.get(`##${suf}`) || 0) + 25);
        }

        const quantReport = this.quantizer.fitCorpus(sampleSpans);

        const initVocab = (countsMap, maxCap) => {
            const specials = [
                SEQ_SPECIAL_TOKENS.PAD,
                SEQ_SPECIAL_TOKENS.BOS,
                SEQ_SPECIAL_TOKENS.EOS,
                SEQ_SPECIAL_TOKENS.UNK,
                SEQ_SPECIAL_TOKENS.NUM_COPY,
                SEQ_SPECIAL_TOKENS.ENTITY_COPY
            ];
            const idToTok = [...specials];
            const tokToId = new Map(specials.map((t, idx) => [t, idx]));
            const sorted = [...countsMap.entries()]
                .filter(([k]) => !tokToId.has(k))
                .sort((a, b) => b[1] - a[1])
                .slice(0, Math.max(0, maxCap - specials.length));
            for (const [tok] of sorted) {
                tokToId.set(tok, idToTok.length);
                idToTok.push(tok);
            }
            const freq = new Uint32Array(idToTok.length);
            for (let i = 0; i < idToTok.length; i++) {
                freq[i] = countsMap.get(idToTok[i]) || 0;
            }
            return { tokToId, idToTok, freq };
        };

        const srcV = initVocab(srcCounts, this.maxSourceVocab);
        this.srcTokToId = srcV.tokToId;
        this.srcIdToTok = srcV.idToTok;
        this.srcFreq = srcV.freq;

        const tgtV = initVocab(tgtCounts, this.maxTargetVocab);
        this.tgtTokToId = tgtV.tokToId;
        this.tgtIdToTok = tgtV.idToTok;
        this.tgtFreq = tgtV.freq;

        this.tgtCleanPrefixIndex.clear();
        for (let tid = 6; tid < this.tgtIdToTok.length; tid++) {
            const clean = this.tgtIdToTok[tid].normalize('NFD').replace(/[\u0300-\u036f]/g, '');
            if (/^[\p{L}]+$/u.test(clean)) {
                if (clean.length >= 5) {
                    const stem5 = `5:${clean.slice(0, 5)}`;
                    if (!this.tgtCleanPrefixIndex.has(stem5)) this.tgtCleanPrefixIndex.set(stem5, []);
                    if (this.tgtCleanPrefixIndex.get(stem5).length < 4) this.tgtCleanPrefixIndex.get(stem5).push(tid);
                }
                if (clean.length >= 4) {
                    const stem4 = `4:${clean.slice(0, 4)}`;
                    if (!this.tgtCleanPrefixIndex.has(stem4)) this.tgtCleanPrefixIndex.set(stem4, []);
                    if (this.tgtCleanPrefixIndex.get(stem4).length < 3) this.tgtCleanPrefixIndex.get(stem4).push(tid);
                }
            }
        }

        this.tgtCasedCanonical = this.tgtIdToTok.map((low) => {
            const cm = tgtCasingVotes.get(low);
            if (!cm) return low;
            let best = low;
            let bestC = -1;
            for (const [form, cnt] of cm.entries()) {
                if (cnt > bestC) { bestC = cnt; best = form; }
            }
            return best;
        });

        this.srcEmbeddings16 = this.srcIdToTok.map((tok, id) =>
            extractSpanResonanceLanes16(tok, { openPortCount: this.srcFreq[id] <= 5 ? 3 : 1 })
        );
        this.tgtEmbeddings16 = this.tgtIdToTok.map((tok, id) =>
            extractSpanResonanceLanes16(tok, { openPortCount: this.tgtFreq[id] <= 5 ? 3 : 1 })
        );

        // =========================================================================
        // 100% PURE-INTEGER GLOAT-252 / Q16 2-PASS EM IBM-1 ALIGNMENT (ZERO Float64Array!)
        // =========================================================================
        const pairSeqs = [];
        const coocPass1 = new Map();
        const srcMass1 = new BigUint64Array(this.srcIdToTok.length);
        const tgtMass1 = new BigUint64Array(this.tgtIdToTok.length);
        const bigramCounts = new Map();
        const prevTotals = new Uint32Array(this.tgtIdToTok.length);
        const nextTotals = new Uint32Array(this.tgtIdToTok.length);

        for (const { frAtoms, enAtoms } of tokenizedPairs) {
            const Lf = Math.max(1, frAtoms.length);
            const Le = Math.max(1, enAtoms.length);
            const frLowSet = new Set(frAtoms.map((a) => a.toLowerCase()));

            const enIds = enAtoms.map((a, j) => {
                if (isNumericAtom(a)) return SEQ_SPECIAL_IDS.NUM_COPY;
                const low = a.toLowerCase();
                if (this.tgtTokToId.has(low)) return this.tgtTokToId.get(low);
                if (frLowSet.has(low) || (j > 0 && /^\p{Lu}/u.test(a))) return SEQ_SPECIAL_IDS.ENTITY_COPY;
                return SEQ_SPECIAL_IDS.UNK;
            });

            // Apply Manifold High-Dim Token Fission on rare/long/OOV French words right during alignment too!
            const frIds = [];
            for (let i = 0; i < frAtoms.length; i++) {
                const a = frAtoms[i];
                if (isNumericAtom(a)) {
                    frIds.push(SEQ_SPECIAL_IDS.NUM_COPY);
                    continue;
                }
                const low = a.toLowerCase();
                const sid = this.srcTokToId.get(low);
                if (sid !== undefined && (this.srcFreq[sid] >= 8 || a.length < 9)) {
                    frIds.push(sid);
                } else if (isNamedOrTechnicalEntityAtom(a, i, i > 0 ? frAtoms[i - 1] : '')) {
                    frIds.push(sid !== undefined ? sid : SEQ_SPECIAL_IDS.ENTITY_COPY);
                } else {
                    const fiss = this.fissionHighDimSourceWord(low);
                    if (fiss && fiss.length >= 2) {
                        this.fissionEventsCount++;
                        for (const sub of fiss) {
                            frIds.push(this.srcTokToId.get(sub) ?? (sid ?? SEQ_SPECIAL_IDS.UNK));
                        }
                    } else {
                        frIds.push(sid ?? SEQ_SPECIAL_IDS.UNK);
                    }
                }
            }
            pairSeqs.push({ frIds, enIds });

            let prev = SEQ_SPECIAL_IDS.BOS;
            for (const eid of [...enIds, SEQ_SPECIAL_IDS.EOS]) {
                if (prev !== SEQ_SPECIAL_IDS.UNK && eid !== SEQ_SPECIAL_IDS.UNK) {
                    const bk = prev * 65536 + eid;
                    bigramCounts.set(bk, (bigramCounts.get(bk) || 0) + 1);
                    prevTotals[prev]++;
                    nextTotals[eid]++;
                }
                prev = eid;
            }

            // Pass 1: Pure-Integer Q10 (`1024`-unit) Diagonal-Banded Co-Occurrence (`0` floats!)
            const LfNow = Math.max(1, frIds.length);
            for (let i = 0; i < frIds.length; i++) {
                const sid = frIds[i];
                if (sid === SEQ_SPECIAL_IDS.UNK) continue;
                const relFQ10 = ((i * 1024) / LfNow) | 0;
                for (let j = 0; j < enIds.length; j++) {
                    const tid = enIds[j];
                    if (tid === SEQ_SPECIAL_IDS.UNK) continue;
                    const relEQ10 = ((j * 1024) / Le) | 0;
                    const distQ10 = Math.abs(relFQ10 - relEQ10);
                    if (distQ10 > 287) continue; // 0.28 * 1024
                    const w = distQ10 <= 82 ? 21 : (distQ10 <= 164 ? 13 : 5);
                    const k = sid * 65536 + tid;
                    coocPass1.set(k, (coocPass1.get(k) || 0) + w);
                    srcMass1[sid] += BigInt(w);
                    tgtMass1[tid] += BigInt(w);
                }
            }
        }

        let totalSrcCorpusTokens = 0;
        let totalTgtCorpusTokens = 0;
        for (let s = 6; s < this.srcIdToTok.length; s++) totalSrcCorpusTokens += this.srcFreq[s] || 0;
        for (let t = 6; t < this.tgtIdToTok.length; t++) totalTgtCorpusTokens += this.tgtFreq[t] || 0;

        const isLeakTargetId = new Uint8Array(this.tgtIdToTok.length);
        for (let tid = 6; tid < this.tgtIdToTok.length; tid++) {
            const tStr = this.tgtIdToTok[tid];
            if (!tStr || /^[^\p{L}]+$/u.test(tStr)) continue;
            const sid = this.srcTokToId.get(tStr);
            if (
                sid !== undefined &&
                sid >= 6 &&
                !isAuthenticCrossLingualCognate({
                    sClean: tStr,
                    tClean: tStr,
                    srcCount: this.srcFreq[sid] || 0,
                    tgtCount: this.tgtFreq[tid] || 1,
                    totalSrcTokens: totalSrcCorpusTokens,
                    totalTgtTokens: totalTgtCorpusTokens
                })
            ) {
                isLeakTargetId[tid] = 1;
            }
        }

        const t1MapQ16 = new Map();
        for (const [k, mass] of coocPass1.entries()) {
            if (mass < 5) continue;
            const sid = Math.floor(k / 65536);
            const tid = k & 0xffff;
            if (isLeakTargetId[tid] === 1) continue;
            const sClean = this.srcIdToTok[sid].replace(/^##/, '').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
            const tClean = this.tgtIdToTok[tid].normalize('NFD').replace(/[\u0300-\u036f]/g, '');
            const trueCognate = isAuthenticCrossLingualCognate({
                sClean,
                tClean,
                srcCount: this.srcFreq[sid] || 1,
                tgtCount: this.tgtFreq[tid] || 1,
                totalSrcTokens: totalSrcCorpusTokens,
                totalTgtTokens: totalTgtCorpusTokens
            });
            let cogMultQ8 = 256n;
            if (trueCognate) cogMultQ8 = 819n;
            else if (sClean.length >= 5 && tClean.length >= 5 && sClean.slice(0, 5) === tClean.slice(0, 5)) cogMultQ8 = 614n;
            else if (sClean.length >= 4 && tClean.length >= 4 && sClean.slice(0, 4) === tClean.slice(0, 4)) cogMultQ8 = 435n;

            const denomSqrt = isqrtU64BigInt(srcMass1[sid] * tgtMass1[tid]);
            const diceQ16 = Number(((BigInt(mass) * cogMultQ8) << 8n) / (denomSqrt > 0n ? denomSqrt : 1n));
            t1MapQ16.set(k, Math.max(1, diceQ16));
        }

        const emCountsQ16 = new Map();
        const emSrcTotalQ16 = new BigUint64Array(this.srcIdToTok.length);
        const emTgtTotalQ16 = new BigUint64Array(this.tgtIdToTok.length);

        for (const { frIds, enIds } of pairSeqs) {
            const Lf = Math.max(1, frIds.length);
            const Le = Math.max(1, enIds.length);

            for (let j = 0; j < enIds.length; j++) {
                const tid = enIds[j];
                if (tid === SEQ_SPECIAL_IDS.UNK || isLeakTargetId[tid] === 1) continue;
                const relEQ10 = ((j * 1024) / Le) | 0;
                let zSum = 1310;
                const candPos = [];

                for (let i = 0; i < frIds.length; i++) {
                    const sid = frIds[i];
                    if (sid === SEQ_SPECIAL_IDS.UNK) continue;
                    const distQ10 = Math.abs((((i * 1024) / Lf) | 0) - relEQ10);
                    if (distQ10 > 328) continue;
                    const posPriorQ8 = distQ10 <= 72 ? 414 : (distQ10 <= 164 ? 256 : 115);
                    const baseTQ16 = t1MapQ16.get(sid * 65536 + tid) || 131;
                    const scoreQ16 = Math.max(1, (baseTQ16 * posPriorQ8) >> 8);
                    zSum += scoreQ16;
                    candPos.push({ sid, scoreQ16 });
                }

                for (const { sid, scoreQ16 } of candPos) {
                    const postQ16 = Math.trunc((scoreQ16 * 65536) / Math.max(1, zSum));
                    if (postQ16 < 3276) continue;
                    const k = sid * 65536 + tid;
                    emCountsQ16.set(k, (emCountsQ16.get(k) || 0) + postQ16);
                    emSrcTotalQ16[sid] += BigInt(postQ16);
                    emTgtTotalQ16[tid] += BigInt(postQ16);
                }
            }
        }

        const perSrc = new Map();
        for (const [k, postMassQ16] of emCountsQ16.entries()) {
            if (postMassQ16 < 42598) continue;
            const sid = Math.floor(k / 65536);
            const tid = k & 0xffff;
            if (isLeakTargetId[tid] === 1) continue;
            const pmBig = BigInt(postMassQ16);
            const sDen = emSrcTotalQ16[sid] > 32768n ? emSrcTotalQ16[sid] : 32768n;
            const tDen = emTgtTotalQ16[tid] > 32768n ? emTgtTotalQ16[tid] : 32768n;
            const symAlignQ16 = Number(isqrtU64BigInt((pmBig * pmBig << 32n) / (sDen * tDen)));

            const sTok = this.srcIdToTok[sid].replace(/^##/, '');
            const tTok = this.tgtIdToTok[tid];
            const sClean = sTok.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
            const tClean = tTok.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
            const trueCognate = isAuthenticCrossLingualCognate({
                sClean,
                tClean,
                srcCount: this.srcFreq[sid] || 1,
                tgtCount: this.tgtFreq[tid] || 1,
                totalSrcTokens: totalSrcCorpusTokens,
                totalTgtTokens: totalTgtCorpusTokens
            });
            let cognateBonus = 0;
            if (trueCognate) cognateBonus = 34;
            else if (sClean.length >= 5 && tClean.length >= 5 && sClean.slice(0, 5) === tClean.slice(0, 5)) cognateBonus = 24;
            else if (sClean.length >= 4 && tClean.length >= 4 && sClean.slice(0, 4) === tClean.slice(0, 4)) cognateBonus = 13;

            const gainI32 = Math.min(89, ((symAlignQ16 * 115) >> 16) + cognateBonus);
            if (gainI32 <= 5) continue;
            const gloatCode16 = encodeGloat(gainI32 / 21, GLOAT16_UNIFORM_252);
            const gloatSub252 = (gloatCode16 | 0) - GLOAT16_UNIFORM_252.quarter;
            if (!perSrc.has(sid)) perSrc.set(sid, []);
            perSrc.get(sid).push({ tgtId: tid, gainI32, gloatSub252 });
        }

        this.srcToTgtAffinities.clear();
        for (const [sid, arr] of perSrc.entries()) {
            arr.sort((a, b) => b.gainI32 - a.gainI32);
            this.srcToTgtAffinities.set(sid, arr.slice(0, 6));
        }

        for (let sid = 6; sid < this.srcIdToTok.length; sid++) {
            if (this.srcToTgtAffinities.has(sid)) continue;
            const rawSt = this.srcIdToTok[sid].replace(/^##/, '');
            const clean = rawSt.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
            const directTid = this.tgtTokToId.get(rawSt);
            if (directTid !== undefined && isLeakTargetId[directTid] === 0) {
                this.srcToTgtAffinities.set(sid, [{ tgtId: directTid, gainI32: 68, gloatSub252: 615 }]);
            } else if (clean.length >= 5 && this.tgtCleanPrefixIndex.has(`5:${clean.slice(0, 5)}`)) {
                const hits = this.tgtCleanPrefixIndex.get(`5:${clean.slice(0, 5)}`).filter((tid) => isLeakTargetId[tid] === 0);
                if (hits.length > 0) {
                    this.srcToTgtAffinities.set(sid, hits.map((tid, idx) => ({ tgtId: tid, gainI32: Math.max(21, 55 - idx * 13), gloatSub252: 504 - idx * 126 })));
                }
            } else if (clean.length >= 4 && this.tgtCleanPrefixIndex.has(`4:${clean.slice(0, 4)}`)) {
                const hits = this.tgtCleanPrefixIndex.get(`4:${clean.slice(0, 4)}`).filter((tid) => isLeakTargetId[tid] === 0);
                if (hits.length > 0) {
                    this.srcToTgtAffinities.set(sid, hits.map((tid, idx) => ({ tgtId: tid, gainI32: Math.max(18, 42 - idx * 11), gloatSub252: 363 - idx * 126 })));
                }
            }
        }

        this.srcToTgtAffinities.set(SEQ_SPECIAL_IDS.NUM_COPY, [{ tgtId: SEQ_SPECIAL_IDS.NUM_COPY, gainI32: 89, gloatSub252: 756 }]);
        this.srcToTgtAffinities.set(SEQ_SPECIAL_IDS.ENTITY_COPY, [{ tgtId: SEQ_SPECIAL_IDS.ENTITY_COPY, gainI32: 89, gloatSub252: 756 }]);
        for (let sid = 6; sid < this.srcIdToTok.length; sid++) {
            const st = this.srcIdToTok[sid];
            if (/^[^\p{L}\p{N}#]+$/u.test(st) && this.tgtTokToId.has(st)) {
                this.srcToTgtAffinities.set(sid, [{ tgtId: this.tgtTokToId.get(st), gainI32: 76, gloatSub252: 672 }]);
            }
        }

        let totalTokensBig = 1n;
        for (let i = 0; i < prevTotals.length; i++) totalTokensBig += BigInt(prevTotals[i]);

        this.tgtBigramAffinities.clear();
        this.tgtBackwardBigramAffinities.clear();
        for (const [bk, cnt] of bigramCounts.entries()) {
            if (cnt < 2) continue;
            const prevId = Math.floor(bk / 65536);
            const nextId = bk & 0xffff;
            if (isLeakTargetId[prevId] === 1 || isLeakTargetId[nextId] === 1) continue;
            const cntBig = BigInt(cnt);

            const pNextSqrtQ8 = isqrtU64BigInt((BigInt(Math.max(1, this.tgtFreq[nextId] || 1)) << 16n) / totalTokensBig);
            const denomFwd = BigInt(Math.max(1, prevTotals[prevId])) * (pNextSqrtQ8 > 5n ? pNextSqrtQ8 : 5n);
            const liftFwdQ8 = (cntBig << 16n) / denomFwd;
            const gainFwd = Math.min(34, Math.max(1, Number((isqrtU64BigInt(liftFwdQ8 << 8n) * 8n) >> 8n)));
            if (!this.tgtBigramAffinities.has(prevId)) this.tgtBigramAffinities.set(prevId, new Map());
            this.tgtBigramAffinities.get(prevId).set(nextId, gainFwd);

            const pPrevSqrtQ8 = isqrtU64BigInt((BigInt(Math.max(1, this.tgtFreq[prevId] || 1)) << 16n) / totalTokensBig);
            const denomBwd = BigInt(Math.max(1, nextTotals[nextId])) * (pPrevSqrtQ8 > 5n ? pPrevSqrtQ8 : 5n);
            const liftBwdQ8 = (cntBig << 16n) / denomBwd;
            const gainBwd = Math.min(34, Math.max(1, Number((isqrtU64BigInt(liftBwdQ8 << 8n) * 8n) >> 8n)));
            if (!this.tgtBackwardBigramAffinities.has(nextId)) this.tgtBackwardBigramAffinities.set(nextId, new Map());
            this.tgtBackwardBigramAffinities.get(nextId).set(prevId, gainBwd);
        }

        const syntaxRoleStats = this.syntaxIrController.fitCorpusSyntaxRolesAndCrossings(this, pairSeqs);

        return {
            sourceVocabSize: this.srcIdToTok.length,
            targetVocabSize: this.tgtIdToTok.length,
            learnedCrossTileAnchors: this.srcToTgtAffinities.size,
            learnedBigramContexts: this.tgtBigramAffinities.size,
            learnedBackwardBigramContexts: this.tgtBackwardBigramAffinities.size,
            highDimTokenFissionsInCorpus: this.fissionEventsCount,
            zeroCpuFloatsInAlignment: true,
            syntaxNeuralIrCorpusStats: syntaxRoleStats,
            quantizerCalibration: quantReport
        };
    }

    /**
     * Attach a shared bilingual BPE codec (up to 32,768 subwords) directly to this tokenizer
     * so both source and target share one unified zero-OOV vocabulary across FR<->EN.
     * Optionally runs fast pure-integer co-occurrence + bigram calibration on a bounded sample
     * (`maxAlignmentPairs`) without holding large corpora in RAM.
     */
    attachSharedBpeCodec(bpeCodec, { alignmentPairs = null, maxAlignmentPairs = 25000 } = {}) {
        if (!bpeCodec || !Array.isArray(bpeCodec.idToTok) || bpeCodec.idToTok.length < 6) {
            throw new Error('attachSharedBpeCodec requires a trained GoldenBilingualBpeCodec with >= 6 tokens');
        }
        if (bpeCodec.idToTok.length > 32768) {
            throw new Error(`Shared BPE vocab (${bpeCodec.idToTok.length}) exceeds 15-bit GPU srcId15 limit (32768)`);
        }
        this.bpeCodec = bpeCodec;
        this.maxSourceVocab = bpeCodec.idToTok.length;
        this.maxTargetVocab = bpeCodec.idToTok.length;
        this._packetCache = new Map();

        const idToTok = bpeCodec.idToTok.slice();
        const tokToId = new Map(idToTok.map((t, i) => [t, i]));
        const freq = bpeCodec.freq
            ? new Uint32Array(bpeCodec.freq)
            : new Uint32Array(idToTok.length).fill(10);

        this.srcIdToTok = idToTok;
        this.srcTokToId = tokToId;
        this.srcFreq = freq;
        this.tgtIdToTok = idToTok.slice();
        this.tgtTokToId = new Map(tokToId);
        this.tgtFreq = new Uint32Array(freq);
        this.tgtCasedCanonical = Array.isArray(bpeCodec.casedCanonical) && bpeCodec.casedCanonical.length === idToTok.length
            ? bpeCodec.casedCanonical.slice()
            : idToTok.slice();

        this.tgtCleanPrefixIndex.clear();
        for (let tid = 6; tid < idToTok.length; tid++) {
            const rawTok = idToTok[tid].replace(/^##/, '');
            const clean = rawTok.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
            if (/^[\p{L}]+$/u.test(clean) && clean.length >= 5) {
                const stem5 = `5:${clean.slice(0, 5)}`;
                if (!this.tgtCleanPrefixIndex.has(stem5)) this.tgtCleanPrefixIndex.set(stem5, []);
                if (this.tgtCleanPrefixIndex.get(stem5).length < 4) this.tgtCleanPrefixIndex.get(stem5).push(tid);
            }
        }

        const sampleSpans = [];
        for (let i = 6; i < Math.min(idToTok.length, 4096); i++) {
            const t = idToTok[i].replace(/^##/, '');
            sampleSpans.push({ text: t, keepsOpenPort: t.length > 2, openPortCount: t.length >= 6 ? 2 : 1 });
        }
        const quantReport = this.quantizer.fitCorpus(sampleSpans);
        this.srcEmbeddings16 = idToTok.map((tok, id) =>
            extractSpanResonanceLanes16(tok, { openPortCount: freq[id] <= 5 ? 3 : 1 })
        );
        this.tgtEmbeddings16 = this.srcEmbeddings16;

        this.srcToTgtAffinities.clear();
        this.tgtBigramAffinities.clear();
        this.tgtBackwardBigramAffinities.clear();
        this.srcToTgtAffinities.set(SEQ_SPECIAL_IDS.NUM_COPY, [{ tgtId: SEQ_SPECIAL_IDS.NUM_COPY, gainI32: 89, gloatSub252: 756 }]);
        this.srcToTgtAffinities.set(SEQ_SPECIAL_IDS.ENTITY_COPY, [{ tgtId: SEQ_SPECIAL_IDS.ENTITY_COPY, gainI32: 89, gloatSub252: 756 }]);
        for (let id = 6; id < idToTok.length; id++) {
            const tok = idToTok[id];
            if (/^[^\p{L}\p{N}#]+$/u.test(tok)) {
                this.srcToTgtAffinities.set(id, [{ tgtId: id, gainI32: 76, gloatSub252: 672 }]);
            }
        }

        const pairSeqs = [];
        if (Array.isArray(alignmentPairs) && alignmentPairs.length > 0) {
            const lim = Math.min(alignmentPairs.length, maxAlignmentPairs);
            const cooc = new Map();
            const srcMass = new BigUint64Array(idToTok.length);
            const tgtMass = new BigUint64Array(idToTok.length);
            const bigramCounts = new Map();
            const prevTotals = new Uint32Array(idToTok.length);

            for (let idx = 0; idx < lim; idx++) {
                const pair = alignmentPairs[idx];
                const frIds = this.bpeCodec.encodeSentenceToIds(pair.fr, { keepNumCopy: true });
                const enIds = this.bpeCodec.encodeSentenceToIds(pair.en, { keepNumCopy: true });
                if (frIds.length === 0 || enIds.length === 0) continue;
                pairSeqs.push({ frIds, enIds });

                let prev = SEQ_SPECIAL_IDS.BOS;
                for (let j = 0; j <= enIds.length; j++) {
                    const eid = j < enIds.length ? enIds[j] : SEQ_SPECIAL_IDS.EOS;
                    const bk = prev * 65536 + eid;
                    bigramCounts.set(bk, (bigramCounts.get(bk) || 0) + 1);
                    prevTotals[prev]++;
                    prev = eid;
                }
                const Lf = frIds.length;
                const Le = enIds.length;
                for (let i = 0; i < Lf; i++) {
                    const sid = frIds[i];
                    const relF = ((i * 1024) / Lf) | 0;
                    for (let j = 0; j < Le; j++) {
                        const tid = enIds[j];
                        const dist = Math.abs(relF - (((j * 1024) / Le) | 0));
                        if (dist > 287) continue;
                        const w = dist <= 82 ? 21 : (dist <= 164 ? 13 : 5);
                        const k = sid * 65536 + tid;
                        cooc.set(k, (cooc.get(k) || 0) + w);
                        srcMass[sid] += BigInt(w);
                        tgtMass[tid] += BigInt(w);
                    }
                }
            }

            const perSrc = new Map();
            for (const [k, mass] of cooc.entries()) {
                if (mass < 8) continue;
                const sid = Math.floor(k / 65536);
                const tid = k & 0xffff;
                const denom = isqrtU64BigInt(srcMass[sid] * tgtMass[tid]);
                const scoreQ8 = Number(((BigInt(mass) << 8n) / (denom > 0n ? denom : 1n)));
                const gainI32 = Math.min(89, Math.max(1, (scoreQ8 * 89) >> 8));
                if (gainI32 <= 4) continue;
                if (!perSrc.has(sid)) perSrc.set(sid, []);
                perSrc.get(sid).push({ tgtId: tid, gainI32, gloatSub252: gainI32 * 8 });
            }
            for (const [sid, arr] of perSrc.entries()) {
                arr.sort((a, b) => b.gainI32 - a.gainI32);
                this.srcToTgtAffinities.set(sid, arr.slice(0, 6));
            }
            for (const [bk, cnt] of bigramCounts.entries()) {
                if (cnt < 3) continue;
                const pId = Math.floor(bk / 65536);
                const nId = bk & 0xffff;
                const gain = Math.min(34, Math.max(1, Math.trunc((cnt * 34) / Math.max(1, prevTotals[pId]))));
                if (!this.tgtBigramAffinities.has(pId)) this.tgtBigramAffinities.set(pId, new Map());
                this.tgtBigramAffinities.get(pId).set(nId, gain);
                if (!this.tgtBackwardBigramAffinities.has(nId)) this.tgtBackwardBigramAffinities.set(nId, new Map());
                this.tgtBackwardBigramAffinities.get(nId).set(pId, gain);
            }
        }

        const syntaxRoleStats = this.syntaxIrController.fitCorpusSyntaxRolesAndCrossings(this, pairSeqs);
        return {
            sharedBpeVocabSize: idToTok.length,
            learnedCrossTileAnchors: this.srcToTgtAffinities.size,
            learnedBigramContexts: this.tgtBigramAffinities.size,
            alignmentPairsUsed: pairSeqs.length,
            syntaxNeuralIrCorpusStats: syntaxRoleStats,
            quantizerCalibration: quantReport
        };
    }

    encodeSourceSentenceToTileStack(frText, { enableHighDimFission = true, enableCpuPreSwap = false } = {}) {
        const atoms = segmentTextToSurfaceAtoms(frText);
        const numericQueue = [];
        const entityQueue = [];
        const sourceTiles = [];
        let fissionSplitCount = 0;

        if (this.bpeCodec) {
            if (!this._packetCache) this._packetCache = new Map();
            for (let i = 0; i < atoms.length; i++) {
                const raw = atoms[i];
                const isNum = isNumericAtom(raw);
                if (isNum) {
                    numericQueue.push(normalizeNumericAtom(raw));
                    const pktKey = '<num>\t1\t3';
                    let packet = this._packetCache.get(pktKey);
                    if (!packet) {
                        packet = this.quantizer.quantizeSpanLive('<num>', { keepsOpenPort: true, openPortCount: 1, dependsOnCount: 3 });
                        if (this._packetCache.size < 32768) this._packetCache.set(pktKey, packet);
                    }
                    sourceTiles.push({
                        pos: sourceTiles.length,
                        rawAtom: raw,
                        fissionParent: null,
                        isFissionAffix: false,
                        isNum: true,
                        isEntityCopy: false,
                        zeroShotAffinities: null,
                        srcId: SEQ_SPECIAL_IDS.NUM_COPY,
                        freq: this.srcFreq[SEQ_SPECIAL_IDS.NUM_COPY] || 1,
                        packet,
                        activeManifoldDim: packet.activeManifoldDim,
                        openCoveragePort: true
                    });
                    continue;
                }
                const low = raw.toLowerCase();
                const pieces = this.bpeCodec.encodeWordToIds(low);
                for (let pi = 0; pi < pieces.length; pi++) {
                    const pid = pieces[pi];
                    const pTok = this.srcIdToTok[pid] || low;
                    const freq = this.srcFreq[pid] || 1;
                    const isClosedClass = freq >= 200 && pTok.length <= 3 && !pTok.startsWith('##');
                    const openPortCount = isClosedClass ? 0 : (freq <= 5 ? 3 : 1);
                    const dependsOnCount = pTok.length >= 7 ? 2 : 0;
                    const pktKey = `${pTok}\t${openPortCount}\t${dependsOnCount}`;
                    let packet = this._packetCache.get(pktKey);
                    if (!packet) {
                        packet = this.quantizer.quantizeSpanLive(pTok, { keepsOpenPort: !isClosedClass, openPortCount, dependsOnCount });
                        if (this._packetCache.size < 32768) this._packetCache.set(pktKey, packet);
                    }
                    sourceTiles.push({
                        pos: sourceTiles.length,
                        rawAtom: pi === 0 ? raw : pTok,
                        fissionParent: pieces.length > 1 ? raw : null,
                        isFissionAffix: false,
                        isNum: false,
                        isEntityCopy: false,
                        zeroShotAffinities: null,
                        srcId: pid,
                        freq,
                        packet,
                        activeManifoldDim: packet.activeManifoldDim,
                        openCoveragePort: true
                    });
                }
            }
        } else {
        for (let i = 0; i < atoms.length; i++) {
            const raw = atoms[i];
            const prevAtom = i > 0 ? atoms[i - 1] : '';
            const isNum = isNumericAtom(raw);
            if (isNum) numericQueue.push(normalizeNumericAtom(raw));
            const low = raw.toLowerCase();
            let srcId = isNum ? SEQ_SPECIAL_IDS.NUM_COPY : (this.srcTokToId.get(low) ?? SEQ_SPECIAL_IDS.UNK);
            const freq = srcId !== SEQ_SPECIAL_IDS.UNK ? (this.srcFreq[srcId] || 0) : 0;

            let isEntityCopy = false;
            if (!isNum && isNamedOrTechnicalEntityAtom(raw, i, prevAtom) && !this.srcToTgtAffinities.has(srcId)) {
                srcId = SEQ_SPECIAL_IDS.ENTITY_COPY;
                isEntityCopy = true;
                entityQueue.push(raw);
            }

            const isClosedClass = !isNum && !isEntityCopy && freq >= 180 && raw.length <= 4;
            const openPortCount = isClosedClass ? 0 : (freq <= 3 ? 5 : (freq <= 25 ? 2 : 1));
            const dependsOnCount = (isNum || isEntityCopy) ? 3 : (raw.length >= 9 ? 3 : (raw.length >= 6 ? 1 : 0));
            if (!this._packetCache) this._packetCache = new Map();
            const pktKey = `${low}\t${openPortCount}\t${dependsOnCount}`;
            let packet = this._packetCache.get(pktKey);
            if (!packet) {
                packet = this.quantizer.quantizeSpanLive(low, {
                    keepsOpenPort: !isClosedClass,
                    openPortCount,
                    dependsOnCount
                });
                if (this._packetCache.size < 32768) this._packetCache.set(pktKey, packet);
            }

            // UPGRADE 1: Manifold-Driven High-Dim Token Fission (`activeManifoldDim >= 233d` & rare/unanchored -> split into low-dim stem + affix tiles!)
            if (
                enableHighDimFission &&
                !isNum &&
                !isEntityCopy &&
                packet.activeManifoldDim >= this.fissionThresholdDim &&
                (srcId === SEQ_SPECIAL_IDS.UNK || freq <= 12) &&
                raw.length >= 8
            ) {
                const subParts = this.fissionHighDimSourceWord(low);
                if (subParts && subParts.length >= 2) {
                    fissionSplitCount++;
                    for (let spIdx = 0; spIdx < subParts.length; spIdx++) {
                        const sub = subParts[spIdx];
                        const isAffix = sub.startsWith('##');
                        const subId = this.srcTokToId.get(sub) ?? SEQ_SPECIAL_IDS.UNK;
                        const subFreq = subId !== SEQ_SPECIAL_IDS.UNK ? (this.srcFreq[subId] || 0) : 0;
                        const subPktKey = `${sub}\t1\t0`;
                        let subPkt = this._packetCache.get(subPktKey);
                        if (!subPkt) {
                            subPkt = this.quantizer.quantizeSpanLive(sub, {
                                keepsOpenPort: !isAffix,
                                openPortCount: isAffix ? 0 : 1,
                                dependsOnCount: 0
                            });
                            if (this._packetCache.size < 32768) this._packetCache.set(subPktKey, subPkt);
                        }
                        let subZeroShot = null;
                        if (subId === SEQ_SPECIAL_IDS.UNK && !isAffix) {
                            const clean = sub.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
                            if (this.tgtTokToId.has(clean)) {
                                subZeroShot = [{ tgtId: this.tgtTokToId.get(clean), gainI32: 76 }];
                            } else if (clean.length >= 5 && this.tgtCleanPrefixIndex.has(`5:${clean.slice(0, 5)}`)) {
                                subZeroShot = this.tgtCleanPrefixIndex.get(`5:${clean.slice(0, 5)}`).map((tid, idx) => ({
                                    tgtId: tid,
                                    gainI32: Math.max(21, 62 - idx * 13)
                                }));
                            } else if (clean.length >= 4 && this.tgtCleanPrefixIndex.has(`4:${clean.slice(0, 4)}`)) {
                                subZeroShot = this.tgtCleanPrefixIndex.get(`4:${clean.slice(0, 4)}`).map((tid, idx) => ({
                                    tgtId: tid,
                                    gainI32: Math.max(18, 48 - idx * 11)
                                }));
                            }
                        }
                        sourceTiles.push({
                            pos: sourceTiles.length,
                            rawAtom: spIdx === 0 ? raw : sub,
                            fissionParent: raw,
                            isFissionAffix: isAffix,
                            isNum: false,
                            isEntityCopy: false,
                            zeroShotAffinities: subZeroShot,
                            srcId: subId,
                            freq: subFreq,
                            packet: subPkt,
                            activeManifoldDim: subPkt.activeManifoldDim,
                            openCoveragePort: !isAffix
                        });
                    }
                    continue;
                }
            }

            let zeroShotAffinities = null;
            if (!isNum && !isEntityCopy && srcId === SEQ_SPECIAL_IDS.UNK) {
                const clean = low.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
                if (this.tgtTokToId.has(low)) {
                    zeroShotAffinities = [{ tgtId: this.tgtTokToId.get(low), gainI32: 76 }];
                } else if (clean.length >= 5 && this.tgtCleanPrefixIndex.has(`5:${clean.slice(0, 5)}`)) {
                    const hits = this.tgtCleanPrefixIndex.get(`5:${clean.slice(0, 5)}`);
                    zeroShotAffinities = hits.map((tid, idx) => ({ tgtId: tid, gainI32: Math.max(21, 62 - idx * 13) }));
                } else if (clean.length >= 4 && this.tgtCleanPrefixIndex.has(`4:${clean.slice(0, 4)}`)) {
                    const hits = this.tgtCleanPrefixIndex.get(`4:${clean.slice(0, 4)}`);
                    zeroShotAffinities = hits.map((tid, idx) => ({ tgtId: tid, gainI32: Math.max(18, 48 - idx * 11) }));
                }
            }

            sourceTiles.push({
                pos: sourceTiles.length,
                rawAtom: raw,
                fissionParent: null,
                isFissionAffix: false,
                isNum,
                isEntityCopy,
                zeroShotAffinities,
                srcId,
                freq,
                packet,
                activeManifoldDim: packet.activeManifoldDim,
                openCoveragePort: true
            });
        }
        }

        // UPGRADE 4A: Annotate Exact Quote `"..."` / Parenthesis `(...)` / Clause-Terminal `? ! .` Structural Spans (0 hardcoded lexicon!)
        const spanInfo = annotateSourceStructuralSpans(sourceTiles);

        // UPGRADE 4B: Diffused GHIL Zero-Fertility Functor Gate + Head-Modifier Race-Condition Arbiter (respecting Quote/Paren spans!)
        let detangledInversions = 0;
        let absorbedDeterminerTiles = 0;
        const synCtrl = this.syntaxIrController;

        for (let i = 0; i < sourceTiles.length; i++) {
            const t = sourceTiles[i];
            t.rawPos = i;
            t.srcRole = synCtrl.srcRoleTable[t.srcId] ?? 0;
            const prevT = i > 0 ? sourceTiles[i - 1] : null;
            const pairCross = prevT ? (synCtrl.pairCrossingGain.get(prevT.srcId * 65536 + t.srcId) || 0) : 0;
            const invBias = synCtrl.srcInversionBias[t.srcId] || 0;
            t.inversionPropensityNib = Math.max(0, Math.min(7, Math.round((Math.max(0, invBias) + Math.max(0, pairCross)) / 8)));
        }

        for (let i = 0; i + 1 < sourceTiles.length; i++) {
            const ta = sourceTiles[i];
            const tb = sourceTiles[i + 1];
            if (ta.isNum || ta.isEntityCopy || ta.isFissionAffix || !ta.openCoveragePort || ta.isStructuralBracket) continue;
            const roleA = synCtrl.srcRoleTable[ta.srcId] ?? 0;

            if (roleA === SYNTAX_IR_ROLES.DETERMINER_ART && !tb.isFissionAffix && ta.quoteSpanId === tb.quoteSpanId) {
                const gateOut = synCtrl.evalZeroFertilityFunctorGateCircuit(ta.srcId, tb.srcId, i === 0);
                if (gateOut === 0) {
                    ta.openCoveragePort = false;
                    ta.isAbsorbedDeterminer = true;
                    absorbedDeterminerTiles++;
                    continue;
                }
            }

            if (!enableCpuPreSwap) continue;

            if (
                tb.isNum ||
                tb.isEntityCopy ||
                tb.isFissionAffix ||
                tb.isStructuralBracket ||
                !tb.openCoveragePort ||
                ta.quoteSpanId !== tb.quoteSpanId ||
                ta.parenSpanId !== tb.parenSpanId ||
                /^[^\p{L}\p{N}]+$/u.test(ta.rawAtom) ||
                /^[^\p{L}\p{N}]+$/u.test(tb.rawAtom)
            ) {
                continue;
            }
            if ((ta.freq >= 140 && ta.rawAtom.length <= 4) || (tb.freq >= 140 && tb.rawAtom.length <= 4)) continue;

            const affA = ta.zeroShotAffinities || this.srcToTgtAffinities.get(ta.srcId);
            const affB = tb.zeroShotAffinities || this.srcToTgtAffinities.get(tb.srcId);
            if (!affA || affA.length === 0 || !affB || affB.length === 0) continue;

            const topA = affA[0].tgtId;
            const topB = affB[0].tgtId;
            if (topA < 6 || topB < 6 || topA === topB) continue;

            const roleB = synCtrl.srcRoleTable[tb.srcId] ?? 0;
            const pairCross = synCtrl.pairCrossingGain.get(ta.srcId * 65536 + tb.srcId) || 0;
            const invBiasB = synCtrl.srcInversionBias[tb.srcId] || 0;
            const invNib = Math.max(0, Math.min(7, Math.round((Math.max(0, invBiasB) + Math.max(0, pairCross)) / 8)));
            const ghilRaceDrive = synCtrl.evalPrecedenceRaceCircuit(roleA, roleB, invNib);

            const fwdAB = this.tgtBigramAffinities.get(topA)?.get(topB) || 0;
            const fwdBA = this.tgtBigramAffinities.get(topB)?.get(topA) || 0;
            const bwdAB = this.tgtBackwardBigramAffinities.get(topB)?.get(topA) || 0;
            const bwdBA = this.tgtBackwardBigramAffinities.get(topA)?.get(topB) || 0;

            const keepScore = fwdAB + bwdAB;
            const swapScore = fwdBA + bwdBA + (ghilRaceDrive >= 8 ? ghilRaceDrive - 4 : 0);
            if (
                (swapScore >= keepScore + 5 && swapScore >= 8) ||
                (roleA === SYNTAX_IR_ROLES.CONTENT_HEAD &&
                    roleB === SYNTAX_IR_ROLES.POST_MODIFIER &&
                    ghilRaceDrive >= 9 &&
                    swapScore >= keepScore)
            ) {
                sourceTiles[i] = tb;
                sourceTiles[i + 1] = ta;
                sourceTiles[i].pos = i;
                sourceTiles[i + 1].pos = i + 1;
                detangledInversions++;
                i++;
            }
        }

        if (enableCpuPreSwap) {
            for (let i = 0; i + 1 < sourceTiles.length; i++) {
                const ta = sourceTiles[i];
                const tb = sourceTiles[i + 1];
                if (
                    !ta.openCoveragePort ||
                    !tb.openCoveragePort ||
                    ta.isNum ||
                    tb.isNum ||
                    ta.isEntityCopy ||
                    tb.isEntityCopy ||
                    ta.quoteSpanId !== tb.quoteSpanId ||
                    ta.parenSpanId !== tb.parenSpanId
                ) {
                    continue;
                }
                const rA = synCtrl.srcRoleTable[ta.srcId] ?? 0;
                const rB = synCtrl.srcRoleTable[tb.srcId] ?? 0;
                if (rA === SYNTAX_IR_ROLES.CONTENT_HEAD && rB === SYNTAX_IR_ROLES.POST_MODIFIER) {
                    const affA = ta.zeroShotAffinities || this.srcToTgtAffinities.get(ta.srcId);
                    const affB = tb.zeroShotAffinities || this.srcToTgtAffinities.get(tb.srcId);
                    if (affA?.[0] && affB?.[0]) {
                        const topA = affA[0].tgtId;
                        const topB = affB[0].tgtId;
                        const keepSc = (this.tgtBigramAffinities.get(topA)?.get(topB) || 0);
                        const swapSc = (this.tgtBigramAffinities.get(topB)?.get(topA) || 0);
                        if (swapSc + 4 >= keepSc) {
                            sourceTiles[i] = tb;
                            sourceTiles[i + 1] = ta;
                            sourceTiles[i].pos = i;
                            sourceTiles[i + 1].pos = i + 1;
                            detangledInversions++;
                        }
                    }
                }
            }
        }

        return {
            atoms,
            numericQueue,
            entityQueue,
            sourceTiles,
            spanInfo,
            fissionSplitCount,
            detangledInversions,
            absorbedDeterminerTiles
        };
    }

    encodeTargetIds(enText, frText = '') {
        const atoms = segmentTextToSurfaceAtoms(enText);
        const ids = [];
        if (this.bpeCodec) {
            for (let j = 0; j < atoms.length; j++) {
                const raw = atoms[j];
                if (isNumericAtom(raw)) {
                    ids.push(SEQ_SPECIAL_IDS.NUM_COPY);
                } else {
                    const pieces = this.bpeCodec.encodeWordToIds(raw.toLowerCase());
                    for (let pi = 0; pi < pieces.length; pi++) ids.push(pieces[pi]);
                }
            }
            ids.push(SEQ_SPECIAL_IDS.EOS);
            return { atoms, ids };
        }
        const frLowSet = new Set(segmentTextToSurfaceAtoms(frText).map((a) => a.toLowerCase()));
        for (let j = 0; j < atoms.length; j++) {
            const raw = atoms[j];
            if (isNumericAtom(raw)) {
                ids.push(SEQ_SPECIAL_IDS.NUM_COPY);
            } else {
                const low = raw.toLowerCase();
                if (this.tgtTokToId.has(low)) {
                    ids.push(this.tgtTokToId.get(low));
                } else if (frLowSet.has(low) || (j > 0 && /^\p{Lu}/u.test(raw))) {
                    ids.push(SEQ_SPECIAL_IDS.ENTITY_COPY);
                } else {
                    ids.push(SEQ_SPECIAL_IDS.UNK);
                }
            }
        }
        ids.push(SEQ_SPECIAL_IDS.EOS);
        return { atoms, ids };
    }
}

// ============================================================================
// 3. ~139.55M-PARAMETER UNBLINDED-16-SLOT GPU-SEAM + 2-PASS DRAFT REFINEMENT +
//    SELF-LEARNING GPU-RESIDENT GHIL SMT 2-STAGE UNTIED+BANACH ENCODER-DECODER
//    ENERGY TRANSFORMER ON DAWN METAL (ZERO STATIC HIGHWAY, ZERO ATOMIC DW!)
// ============================================================================
//
// Core v6 Architectural Upgrades:
//   1) UNBLINDED 16-SLOT RAW FRENCH SOURCE WINDOW & GPU INTER-CODER ALIGNMENT SEAM:
//      - Eliminates CPU pre-encoder French Noun+Adj pre-swapping and eliminates post-decode CPU
//        phrase-permutation crutches! Encoder & Inter-Coder Seam see authentic raw French tile order.
//      - kernel_intercoder_seam_route scores up to 16 raw French tiles around the open coverage frontier
//        on Dawn Metal using learned 640d cross-lingual bilinear weights (w_seam [640] + b_seam_struct [64])
//        + GPU-resident GHIL Seam circuits (SyntaxPrecedenceRaceArbiter, ZeroFertilityAbsorptionGate,
//        QuoteParenSpanBracketAutomaton), keeping covered context unblinded at low background weight!
//   2) 2ND NEURAL PASS OVER THE ENGLISH DRAFT ("JAZZING IT UP" BIDIRECTIONALLY ON GPU):
//      - Trains 25% of transitions in masked-draft bidirectional mode (decWinIds = [y_{t-1}..y_{t-4}, y_{t+1}, y_{t+2}],
//        strictly excluding y_t) and 75% purely causal.
//      - At inference, Pass 1 generates the causal English draft on GPU; Pass 2 runs a parallel batched GPU
//        forward pass over the entire English draft with concrete right-hand draft lookahead [y_{t+1}^{(1)}, y_{t+2}^{(1)}]
//        to revise high-energy draft clunkers and perform neural+GHIL energy-lowering adjacent pair swaps!
//   3) GPU-RESIDENT SELF-LEARNING GHIL CIRCUITS IN BOTH PROPER PLACES:
//      - Place #1: GPU Inter-Coder Seam (kernel_intercoder_seam_route).
//      - Place #2: GPU Training Rival Teacher (kernel_find_rivals) + Fast GPU Top-8 Decode (kernel_select_topk_decode),
//        recording 4 live 16x16 gold vs. neural-error telemetry banks on GPU so every epoch discovers, diffuses,
//        and 100% UNSAT-certifies a brand-new GHIL v1.0 / Verilog-2005 circuit!
//   4) ZERO-ATOMIC 16x16 SHARED-SRAM TILED OUTER-PRODUCT WEIGHT GRADIENTS:
//      - Replaces 1,024-way global atomicAdd contention across 120.71M weights with 1-thread-per-weight
//        16x16 SRAM-tiled outer-product kernels (kernel_bwd_rect_dw_16x16, kernel_bwd_stream_dw_16x16).

export const SEQ_EBT_TILE_CODE_DIM = 640;
export const SEQ_EBT_SRC_WIN_SLOTS = 16;    // Unblinded 16-slot raw French tile window!
export const SEQ_EBT_DEC_WIN_SLOTS = 6;     // [y_{t-1}, y_{t-2}, y_{t-3}, y_{t-4}, draft_{t+1}, draft_{t+2}]!
export const SEQ_EBT_WIN_SLOTS = SEQ_EBT_DEC_WIN_SLOTS;
export const SEQ_EBT_META_DIM = 64;
export const SEQ_EBT_ENC_CTX_DIM = SEQ_EBT_TILE_CODE_DIM + SEQ_EBT_META_DIM; // 640d Un-Folded C_src + 64d Structural/Hot-Strata/Cosine = 704d!
export const SEQ_EBT_DEC_CTX_DIM = SEQ_EBT_TILE_CODE_DIM + SEQ_EBT_META_DIM; // 640d Un-Folded C_tok + 64d Roles/Phi-Seam/GHIL-IR/Cosine = 704d!
export const SEQ_EBT_CONTEXT_DIM = SEQ_EBT_ENC_CTX_DIM;

const PHI_GLOAT = (1 + Math.sqrt(5)) / 2;

export function buildGloat8SuperOctProfile(profile = 'gloat8_q2_phys') {
    const mag = new Int32Array(128);
    let qShift = 0;
    let physScaleStep = 0;
    if (profile === 'gloat8_super') {
        const P_so = 63 / (Math.log(377 / 64) / Math.log(PHI_GLOAT));
        for (let u = 0; u < 128; u++) {
            mag[u] = u <= 64 ? u : Math.round(64 * Math.pow(PHI_GLOAT, (u - 64) / P_so));
        }
    } else if (profile === 'gloat8_log') {
        mag[0] = 0;
        for (let u = 1; u < 128; u++) {
            const raw = Math.round(14 * (Math.pow(PHI_GLOAT, u / 18.38) - 1));
            mag[u] = Math.max(mag[u - 1] + 1, raw);
        }
    } else if (profile === 'gloat8_q2' || profile === 'gloat8_q2_phys') {
        qShift = 2;
        physScaleStep = profile === 'gloat8_q2_phys' ? 1 : 0;
        const P_q2 = 95 / (Math.log(1508 / 32) / Math.log(PHI_GLOAT));
        for (let u = 0; u < 128; u++) {
            mag[u] = u <= 32 ? u : Math.round(32 * Math.pow(PHI_GLOAT, (u - 32) / P_q2));
        }
    } else if (profile === 'linear_i8') {
        for (let u = 0; u < 128; u++) mag[u] = u;
    } else {
        throw new Error('Unknown gloat8Profile: ' + profile);
    }

    const qScale = 1 << qShift;
    const lut256 = new Int32Array(256);
    lut256[0] = 0;
    lut256[128] = 0;
    for (let u = 1; u < 128; u++) {
        lut256[u] = mag[u];
        lut256[256 - u] = -mag[u];
    }

    const encodeQTarget = (targetQ) => {
        const t = Math.round(targetQ);
        if (t === 0) return 0;
        const neg = t < 0;
        const a = Math.abs(t);
        let bestU = 1;
        let bestDiff = Math.abs(mag[1] - a);
        for (let u = 2; u < 128; u++) {
            const d = Math.abs(mag[u] - a);
            if (d <= bestDiff) { bestDiff = d; bestU = u; }
            else break;
        }
        return neg ? ((256 - bestU) & 255) : (bestU & 255);
    };

    const encodeI32 = (valReal) => encodeQTarget(valReal * qScale);
    const rungForCap = (capReal) => {
        const target = capReal << qShift;
        let bestU = 127;
        for (let u = 1; u < 128; u++) {
            if (mag[u] >= target) { bestU = u; break; }
        }
        return bestU;
    };
    const decodeToReal = (byteU) => Math.trunc(lut256[byteU & 255] / qScale);
    const packQuadG8 = (v0, v1, v2, v3) => (
        (encodeI32(v0) | (encodeI32(v1) << 8) | (encodeI32(v2) << 16) | (encodeI32(v3) << 24)) >>> 0
    );
    const packQuadG8Q = (q0, q1, q2, q3) => (
        (encodeQTarget(q0) | (encodeQTarget(q1) << 8) | (encodeQTarget(q2) << 16) | (encodeQTarget(q3) << 24)) >>> 0
    );

    return { profile, qShift, qScale, physScaleStep, mag, lut256, encodeQTarget, encodeI32, decodeToReal, rungForCap, packQuadG8, packQuadG8Q };
}

export function buildGloat16SuperOctProfile() {
    // Pure-integer Gloat16_SuperOct (Q6, 2 bytes/weight, 2 x i16 / u32):
    // |s| <= 8192: exact 1/64 sub-integers [0..128.00] in 1 cycle with zero LUT;
    // |s| >  8192: P = 256 Golden-log phi-octaves via 1 KB SRAM mantissa LUT + exact Fibonacci ratios (4181/2584, 6765/2584, 10946/2584).
    const qShift = 6;
    const qScale = 64;
    const mant256 = new Int32Array(256);
    for (let r = 0; r < 256; r++) {
        mant256[r] = Math.round(8192 * Math.pow(PHI_GLOAT, r / 256));
    }

    const decodeQ6 = (s) => {
        const a = Math.abs(s | 0);
        if (a <= 8192) return s | 0;
        const rem = a - 8192;
        const oct = rem >>> 8;
        const base = mant256[rem & 255];
        let mag = base;
        if (oct === 1) mag = Math.trunc((base * 4181) / 2584);
        else if (oct === 2) mag = Math.trunc((base * 6765) / 2584);
        else if (oct >= 3) mag = Math.trunc((base * 10946) / 2584);
        return s < 0 ? -mag : mag;
    };

    const MAX_S = 9216;
    const magTable = new Int32Array(MAX_S + 1);
    for (let s = 0; s <= MAX_S; s++) magTable[s] = decodeQ6(s);

    const encodeQTarget = (targetQ6) => {
        const t = Math.round(targetQ6);
        if (t === 0) return 0;
        const neg = t < 0;
        const a = Math.abs(t);
        if (a <= 8192) return neg ? -a : a;
        let lo = 8192, hi = MAX_S;
        while (lo < hi) {
            const mid = (lo + hi) >> 1;
            if (magTable[mid] < a) lo = mid + 1;
            else hi = mid;
        }
        let best = lo;
        if (lo > 8192 && Math.abs(magTable[lo - 1] - a) <= Math.abs(magTable[lo] - a)) {
            best = lo - 1;
        }
        return neg ? -best : best;
    };

    const encodeReal = (valReal) => encodeQTarget(valReal * qScale);
    const decodeToReal = (s) => Math.trunc(decodeQ6(s) / qScale);
    const rungForCap = (capReal) => Math.abs(encodeQTarget(capReal * qScale));
    const packPairG16 = (v0, v1) => (((encodeReal(v0) & 0xffff) | ((encodeReal(v1) & 0xffff) << 16)) >>> 0);
    const packPairG16Q = (q0, q1) => (((encodeQTarget(q0) & 0xffff) | ((encodeQTarget(q1) & 0xffff) << 16)) >>> 0);

    return { qShift, qScale, mant256, decodeQ6, encodeQTarget, encodeReal, decodeToReal, rungForCap, packPairG16, packPairG16Q };
}

export function buildGloat32SuperOctProfile() {
    // Pure-integer Gloat32_SuperOct (Q12, 4 bytes/weight, 1 x i32 / u32, 0 floats on GPU!):
    // |s| <= 524288: exact 1/4096 sub-integers [0..128.0000] in 1 cycle with zero LUT (64x finer than Gloat16 Q6!);
    // |s| >  524288: P = 256 Golden-log phi-octaves via 1 KB SRAM mantissa LUT + exact i32-safe Fibonacci ratios (610/377, 987/377, 1597/377).
    const qShift = 12;
    const qScale = 4096;
    const LIN_MAX = 524288;
    const mant256 = new Int32Array(256);
    for (let r = 0; r < 256; r++) {
        mant256[r] = Math.round(LIN_MAX * Math.pow(PHI_GLOAT, r / 256));
    }

    const decodeQ12 = (s) => {
        const a = Math.abs(s | 0);
        if (a <= LIN_MAX) return s | 0;
        const rem = a - LIN_MAX;
        const oct = rem >>> 8;
        const base = mant256[rem & 255];
        let mag = base;
        if (oct === 1) mag = Math.trunc((base * 610) / 377);
        else if (oct === 2) mag = Math.trunc((base * 987) / 377);
        else if (oct >= 3) mag = Math.trunc((base * 1597) / 377);
        return s < 0 ? -mag : mag;
    };

    const LOG_SLOTS = 1024;
    const logMagTable = new Int32Array(LOG_SLOTS + 1);
    for (let i = 0; i <= LOG_SLOTS; i++) logMagTable[i] = decodeQ12(LIN_MAX + i);

    const encodeQTarget = (targetQ12) => {
        const t = Math.round(targetQ12);
        if (t === 0) return 0;
        const neg = t < 0;
        const a = Math.abs(t);
        if (a <= LIN_MAX) return neg ? -a : a;
        let lo = 0, hi = LOG_SLOTS;
        while (lo < hi) {
            const mid = (lo + hi) >> 1;
            if (logMagTable[mid] < a) lo = mid + 1;
            else hi = mid;
        }
        let best = lo;
        if (lo > 0 && Math.abs(logMagTable[lo - 1] - a) <= Math.abs(logMagTable[lo] - a)) {
            best = lo - 1;
        }
        const s = LIN_MAX + best;
        return neg ? -s : s;
    };

    const encodeReal = (valReal) => encodeQTarget(valReal * qScale);
    const decodeToReal = (s) => Math.trunc(decodeQ12(s) / qScale);
    const rungForCap = (capReal) => Math.abs(encodeQTarget(capReal * qScale));
    const packWordG32 = (v0) => (encodeReal(v0) >>> 0);
    const packWordG32Q = (q0) => (encodeQTarget(q0) >>> 0);

    return { qShift, qScale, linMax: LIN_MAX, mant256, decodeQ12, encodeQTarget, encodeReal, decodeToReal, rungForCap, packWordG32, packWordG32Q };
}

export const SEQ_EBT_PARALLEL_STREAMS = 32; // 32 Parallel Encoder Streams + 32 Parallel Decoder Streams!
export const SEQ_EBT_STREAM_DIM = 640;      // 32 * 640 = 20,480 total hidden corridors per side => ~139.55M total parameters!
export const SEQ_EBT_HIDDEN_DIM = SEQ_EBT_PARALLEL_STREAMS * SEQ_EBT_STREAM_DIM;
export const SEQ_EBT_SPARSE_TOPK = 32;
export const SEQ_EBT_MAX_LOOPS = 5;         // 1 Untied Stage-1 Extraction Layer + up to 4 Exact-Halting Banach Equilibrium Loops!

export function buildMultiLayerSeq2SeqEnergyWGSL({
    weightFormat = 'gloat16',
    enableLearnedGoldenCursor = false,
    maxGoldenSeqLen = 144
} = {}) {
    const isG8 = weightFormat === 'gloat8';
    const isG16 = weightFormat === 'gloat16';
    const isG32 = weightFormat === 'gloat32';
    const hasGoldenCur = Boolean(enableLearnedGoldenCursor);
    const maxSeq = Math.max(32, Math.min(377, maxGoldenSeqLen | 0));
    return /* wgsl */ `
struct EdUniforms {
  batch_size: u32,
  num_vocab: u32,
  enc_ctx_dim: u32,
  dec_ctx_dim: u32,
  hid_dim: u32,
  num_streams: u32,
  stream_dim: u32,
  tile_dim: u32,
  hinge_margin: i32,
  lr_div_code: i32,
  lr_div_loop: i32,
  lr_div_in: i32,
  tile_div: i32,
  weight_cap_code: i32,
  weight_cap_loop: i32,
  loop_ctrl: u32, // bits 0..3: cur_loop_idx, bits 4..7: enc_loops, bits 8..11: dec_loops, bit 18: is_dec_side, bits 20..25: g_harm_rung, bits 26..27: g8_qshift, bit 28: g8_phys
  gloat_lut: array<vec4<i32>, 64>,
};
${isG8 ? `
var<workgroup> sh_g8_lut: array<i32, 256>;
fn gloat8_qshift() -> u32 { return (uni.loop_ctrl >> 26u) & 3u; }
` : isG16 ? `
var<workgroup> sh_g16_mant: array<i32, 256>;
fn unpack_lo_i16(word: u32) -> i32 { return (i32(word) << 16u) >> 16u; }
fn unpack_hi_i16(word: u32) -> i32 { return i32(word) >> 16u; }
fn decode_g16_sram(s: i32) -> i32 {
  let a = abs(s);
  if (a <= 8192) { return s; }
  let rem = u32(a - 8192);
  let oct = rem >> 8u;
  let base = sh_g16_mant[rem & 255u];
  var mag = base;
  if (oct == 1u) { mag = (base * 4181) / 2584; }
  else if (oct == 2u) { mag = (base * 6765) / 2584; }
  else if (oct >= 3u) { mag = (base * 10946) / 2584; }
  return select(mag, -mag, s < 0);
}
` : isG32 ? `
var<workgroup> sh_g32_mant: array<i32, 256>;
fn decode_g32_sram(s: i32) -> i32 {
  let a = abs(s);
  if (a <= 524288) { return s; }
  let rem = u32(a - 524288);
  let oct = rem >> 8u;
  let base = sh_g32_mant[rem & 255u];
  var mag = base;
  if (oct == 1u) { mag = (base * 610) / 377; }
  else if (oct == 2u) { mag = (base * 987) / 377; }
  else if (oct >= 3u) { mag = (base * 1597) / 377; }
  return select(mag, -mag, s < 0);
}
` : `
fn unpack_lo_i16(word: u32) -> i32 { return (i32(word) << 16u) >> 16u; }
fn unpack_hi_i16(word: u32) -> i32 { return i32(word) >> 16u; }
`}

fn golden_act_i32(x: i32) -> i32 {
  if (x >= 0) {
    return min(233, x);
  }
  return max(-34, x >> 3u);
}

@group(0) @binding(0) var<uniform> uni: EdUniforms;
@group(0) @binding(1) var<storage, read> meta_in: array<i32>;             // [B * 64] compact structural/role/GHIL-IR/cosine metadata
@group(0) @binding(2) var<storage, read> w_in_packed: array<u32>;         // [H * (ctx_dim / 2)] (704d packed int16)
@group(0) @binding(3) var<storage, read> b_in: array<i32>;                // [H]
@group(0) @binding(4) var<storage, read_write> state_all: array<i32>;     // [(MAX_LOOPS + 1) * B_cap * H]
@group(0) @binding(5) var<storage, read> w_loop_packed: array<u32>;       // [P * Ds * (Ds / 2)]
@group(0) @binding(6) var<storage, read> b_loop: array<i32>;              // [H]
@group(0) @binding(7) var<storage, read> w_cross_packed: array<u32>;      // [P * Ds * (Ds / 2)]
@group(0) @binding(8) var<storage, read> enc_state_all: array<i32>;       // [(MAX_LOOPS + 1) * B_cap * H]
@group(0) @binding(18) var<storage, read> win_ids_in: array<i32>;         // [B * 16] packed descriptors (Enc) or [B * 6] token IDs (Dec)!
@group(0) @binding(19) var<storage, read> c_in_packed: array<u32>;        // [V_side * (tile_dim / 2)] full 640d packed int16 codebook!
@group(0) @binding(20) var<storage, read_write> ctx_assembled: array<i32>;// [B * ctx_dim] cached full-640d + 64d input vector for exact 1-read backward!
@group(0) @binding(21) var<storage, read_write> loop_conv_counts: array<atomic<u32>>; // [16]: [0..7]=enc active streams, [8..15]=dec active streams!

// Inter-Coder Seam Bindings (<= 8 storage buffers in kernel_intercoder_seam_route!)
@group(0) @binding(22) var<storage, read> seam_dec_win_ids: array<i32>;   // [B * 6] causal + Pass-2 draft right-context IDs
@group(0) @binding(23) var<storage, read> seam_c_tok_packed: array<u32>;  // [V_tgt * 320]
@group(0) @binding(24) var<storage, read> w_seam_packed: array<u32>;      // [320] learned 640d cross-lingual bilinear seam weights!
@group(0) @binding(25) var<storage, read> b_seam_struct: array<i32>;      // [64] learned relative-offset + role + GHIL structural seam biases!
@group(0) @binding(26) var<storage, read> fwd_ghil_bank: array<u32>;      // [576] GPU-resident packed 16x16 4-bit GHIL circuit LUT bank!
@group(0) @binding(27) var<storage, read_write> seam_weights_rw: array<i32>; // [B * 16] dynamic unblinded 16-slot routing weights!
@group(0) @binding(28) var<storage, read> seam_weights_ro: array<i32>;    // [B * 16] read-only seam weights for kernel_proj_init!

fn eval_fwd_ghil_u4(cid: u32, a4: u32, b4: u32) -> u32 {
  let idx = ((a4 & 15u) << 4u) | (b4 & 15u);
  let word = fwd_ghil_bank[(cid & 15u) * 32u + (idx >> 3u)];
  return (word >> ((idx & 7u) * 4u)) & 15u;
}

var<workgroup> sh_q_dec: array<i32, 640>;
var<workgroup> sh_seam_scores: array<i32, 16>;
var<workgroup> sh_seam_open: array<u32, 16>;
var<workgroup> sh_seam_valid: array<u32, 16>;
var<workgroup> sh_seam_dot_part: array<i32, 256>;

// --- KERNEL 0: Unblinded 16-Slot GPU Inter-Coder Alignment & GHIL Precedence Seam Router ---
// Scores all 16 raw un-swapped French tiles around the uncovered frontier on GPU using learned 640d
// <Q_dec, w_seam * C_src[s]> + b_seam_struct[64] + GPU GHIL SyntaxPrecedenceRaceArbiter (cid=0) &
// QuoteParenSpanBracketAutomaton (cid=2), keeping covered tiles unblinded at background weight 1!
@compute @workgroup_size(256)
fn kernel_intercoder_seam_route(
  @builtin(local_invocation_id) lid: vec3<u32>,
  @builtin(workgroup_id) wid: vec3<u32>
) {
  let b = wid.y * 256u + wid.x;
  let lx = lid.x;
  let has_b = b < uni.batch_size;
  let tile_d = uni.tile_dim;
${isG8 ? `
  let c_stride = tile_d >> 2u;
  let qs = gloat8_qshift();
  sh_g8_lut[lx] = uni.gloat_lut[lx >> 2u][lx & 3u];
  workgroupBarrier();

  if (has_b) {
    let tok_words = arrayLength(&seam_c_tok_packed);
    let v_tgt_cap = i32(tok_words / c_stride);
    let db = b * 6u;
    let d0 = seam_dec_win_ids[db];
    let d1 = seam_dec_win_ids[db + 1u];
    let d2 = seam_dec_win_ids[db + 2u];
    let d3 = seam_dec_win_ids[db + 3u];
    let d4 = seam_dec_win_ids[db + 4u];
    let d5 = seam_dec_win_ids[db + 5u];

    var m: u32 = lx;
    loop {
      if (m >= tile_d) { break; }
      let mq = m >> 2u;
      let bsh = (m & 3u) << 3u;
      var q_acc: i32 = 0;
      if (d0 >= 0 && d0 < v_tgt_cap) { q_acc = q_acc + sh_g8_lut[(seam_c_tok_packed[u32(d0) * c_stride + mq] >> bsh) & 255u] * 8; }
      if (d1 >= 0 && d1 < v_tgt_cap) { q_acc = q_acc + sh_g8_lut[(seam_c_tok_packed[u32(d1) * c_stride + mq] >> bsh) & 255u] * 4; }
      if (d2 >= 0 && d2 < v_tgt_cap) { q_acc = q_acc + sh_g8_lut[(seam_c_tok_packed[u32(d2) * c_stride + mq] >> bsh) & 255u] * 2; }
      if (d3 >= 0 && d3 < v_tgt_cap) { q_acc = q_acc + sh_g8_lut[(seam_c_tok_packed[u32(d3) * c_stride + mq] >> bsh) & 255u]; }
      if (d4 >= 0 && d4 < v_tgt_cap) { q_acc = q_acc + sh_g8_lut[(seam_c_tok_packed[u32(d4) * c_stride + mq] >> bsh) & 255u] * 4; }
      if (d5 >= 0 && d5 < v_tgt_cap) { q_acc = q_acc + sh_g8_lut[(seam_c_tok_packed[u32(d5) * c_stride + mq] >> bsh) & 255u] * 2; }
      let ws_v = sh_g8_lut[(w_seam_packed[mq] >> bsh) & 255u];
      sh_q_dec[m] = clamp((((q_acc >> qs) / 8) * (ws_v >> qs)) / 16, -233, 233);
      m = m + 256u;
    }
  }
  workgroupBarrier();
  if (!has_b) { return; }

  let src_words = arrayLength(&c_in_packed);
  let v_src_cap = i32(src_words / c_stride);
  let sb = b * 16u;

  for (var s: u32 = 0u; s < 16u; s = s + 1u) {
    let desc = win_ids_in[sb + s];
    let src_id = select(-1, desc & 32767, desc >= 0);
    let is_valid = src_id >= 0 && src_id < v_src_cap;
    var part: i32 = 0;
    if (is_valid) {
      var mc: u32 = lx;
      loop {
        if (mc >= tile_d) { break; }
        let mq = mc >> 2u;
        let bsh = (mc & 3u) << 3u;
        let cv = sh_g8_lut[(c_in_packed[u32(src_id) * c_stride + mq] >> bsh) & 255u] >> qs;
        part = part + sh_q_dec[mc] * cv;
        mc = mc + 256u;
      }
    }
` : isG16 ? `
  let c_stride = tile_d >> 1u;
  sh_g16_mant[lx] = uni.gloat_lut[lx >> 2u][lx & 3u];
  workgroupBarrier();

  if (has_b) {
    let tok_words = arrayLength(&seam_c_tok_packed);
    let v_tgt_cap = i32(tok_words / c_stride);
    let db = b * 6u;
    let d0 = seam_dec_win_ids[db];
    let d1 = seam_dec_win_ids[db + 1u];
    let d2 = seam_dec_win_ids[db + 2u];
    let d3 = seam_dec_win_ids[db + 3u];
    let d4 = seam_dec_win_ids[db + 4u];
    let d5 = seam_dec_win_ids[db + 5u];

    var m: u32 = lx;
    loop {
      if (m >= tile_d) { break; }
      let mp = m >> 1u;
      let is_hi = (m & 1u) == 1u;
      var q_acc: i32 = 0;
      if (d0 >= 0 && d0 < v_tgt_cap) { let pw = seam_c_tok_packed[u32(d0) * c_stride + mp]; q_acc = q_acc + decode_g16_sram(select(unpack_lo_i16(pw), unpack_hi_i16(pw), is_hi)) * 8; }
      if (d1 >= 0 && d1 < v_tgt_cap) { let pw = seam_c_tok_packed[u32(d1) * c_stride + mp]; q_acc = q_acc + decode_g16_sram(select(unpack_lo_i16(pw), unpack_hi_i16(pw), is_hi)) * 4; }
      if (d2 >= 0 && d2 < v_tgt_cap) { let pw = seam_c_tok_packed[u32(d2) * c_stride + mp]; q_acc = q_acc + decode_g16_sram(select(unpack_lo_i16(pw), unpack_hi_i16(pw), is_hi)) * 2; }
      if (d3 >= 0 && d3 < v_tgt_cap) { let pw = seam_c_tok_packed[u32(d3) * c_stride + mp]; q_acc = q_acc + decode_g16_sram(select(unpack_lo_i16(pw), unpack_hi_i16(pw), is_hi)); }
      if (d4 >= 0 && d4 < v_tgt_cap) { let pw = seam_c_tok_packed[u32(d4) * c_stride + mp]; q_acc = q_acc + decode_g16_sram(select(unpack_lo_i16(pw), unpack_hi_i16(pw), is_hi)) * 4; }
      if (d5 >= 0 && d5 < v_tgt_cap) { let pw = seam_c_tok_packed[u32(d5) * c_stride + mp]; q_acc = q_acc + decode_g16_sram(select(unpack_lo_i16(pw), unpack_hi_i16(pw), is_hi)) * 2; }
      let ws_pw = w_seam_packed[mp];
      let ws_v = decode_g16_sram(select(unpack_lo_i16(ws_pw), unpack_hi_i16(ws_pw), is_hi)) / 64;
      sh_q_dec[m] = clamp(((q_acc / 512) * ws_v) / 16, -233, 233);
      m = m + 256u;
    }
  }
  workgroupBarrier();
  if (!has_b) { return; }

  let src_words = arrayLength(&c_in_packed);
  let v_src_cap = i32(src_words / c_stride);
  let sb = b * 16u;

  for (var s: u32 = 0u; s < 16u; s = s + 1u) {
    let desc = win_ids_in[sb + s];
    let src_id = select(-1, desc & 32767, desc >= 0);
    let is_valid = src_id >= 0 && src_id < v_src_cap;
    var part: i32 = 0;
    if (is_valid) {
      var mc: u32 = lx;
      loop {
        if (mc >= tile_d) { break; }
        let mp = mc >> 1u;
        let is_hi = (mc & 1u) == 1u;
        let pw = c_in_packed[u32(src_id) * c_stride + mp];
        let cv = decode_g16_sram(select(unpack_lo_i16(pw), unpack_hi_i16(pw), is_hi)) / 64;
        part = part + sh_q_dec[mc] * cv;
        mc = mc + 256u;
      }
    }
` : isG32 ? `
  let c_stride = tile_d;
  sh_g32_mant[lx] = uni.gloat_lut[lx >> 2u][lx & 3u];
  workgroupBarrier();

  if (has_b) {
    let tok_words = arrayLength(&seam_c_tok_packed);
    let v_tgt_cap = i32(tok_words / c_stride);
    let db = b * 6u;
    let d0 = seam_dec_win_ids[db];
    let d1 = seam_dec_win_ids[db + 1u];
    let d2 = seam_dec_win_ids[db + 2u];
    let d3 = seam_dec_win_ids[db + 3u];
    let d4 = seam_dec_win_ids[db + 4u];
    let d5 = seam_dec_win_ids[db + 5u];

    var m: u32 = lx;
    loop {
      if (m >= tile_d) { break; }
      var q_acc: i32 = 0;
      if (d0 >= 0 && d0 < v_tgt_cap) { q_acc = q_acc + decode_g32_sram(bitcast<i32>(seam_c_tok_packed[u32(d0) * c_stride + m])) * 8; }
      if (d1 >= 0 && d1 < v_tgt_cap) { q_acc = q_acc + decode_g32_sram(bitcast<i32>(seam_c_tok_packed[u32(d1) * c_stride + m])) * 4; }
      if (d2 >= 0 && d2 < v_tgt_cap) { q_acc = q_acc + decode_g32_sram(bitcast<i32>(seam_c_tok_packed[u32(d2) * c_stride + m])) * 2; }
      if (d3 >= 0 && d3 < v_tgt_cap) { q_acc = q_acc + decode_g32_sram(bitcast<i32>(seam_c_tok_packed[u32(d3) * c_stride + m])); }
      if (d4 >= 0 && d4 < v_tgt_cap) { q_acc = q_acc + decode_g32_sram(bitcast<i32>(seam_c_tok_packed[u32(d4) * c_stride + m])) * 4; }
      if (d5 >= 0 && d5 < v_tgt_cap) { q_acc = q_acc + decode_g32_sram(bitcast<i32>(seam_c_tok_packed[u32(d5) * c_stride + m])) * 2; }
      let ws_v = decode_g32_sram(bitcast<i32>(w_seam_packed[m])) / 4096;
      sh_q_dec[m] = clamp(((q_acc / 32768) * ws_v) / 16, -233, 233);
      m = m + 256u;
    }
  }
  workgroupBarrier();
  if (!has_b) { return; }

  let src_words = arrayLength(&c_in_packed);
  let v_src_cap = i32(src_words / c_stride);
  let sb = b * 16u;

  for (var s: u32 = 0u; s < 16u; s = s + 1u) {
    let desc = win_ids_in[sb + s];
    let src_id = select(-1, desc & 32767, desc >= 0);
    let is_valid = src_id >= 0 && src_id < v_src_cap;
    var part: i32 = 0;
    if (is_valid) {
      var mc: u32 = lx;
      loop {
        if (mc >= tile_d) { break; }
        let cv = decode_g32_sram(bitcast<i32>(c_in_packed[u32(src_id) * c_stride + mc])) / 4096;
        part = part + sh_q_dec[mc] * cv;
        mc = mc + 256u;
      }
    }
` : `
  let c_stride = tile_d >> 1u;

  if (has_b) {
    let tok_words = arrayLength(&seam_c_tok_packed);
    let v_tgt_cap = i32(tok_words / c_stride);
    let db = b * 6u;
    let d0 = seam_dec_win_ids[db];
    let d1 = seam_dec_win_ids[db + 1u];
    let d2 = seam_dec_win_ids[db + 2u];
    let d3 = seam_dec_win_ids[db + 3u];
    let d4 = seam_dec_win_ids[db + 4u];
    let d5 = seam_dec_win_ids[db + 5u];

    var m: u32 = lx;
    loop {
      if (m >= tile_d) { break; }
      let mp = m >> 1u;
      let is_hi = (m & 1u) == 1u;
      var q_acc: i32 = 0;
      if (d0 >= 0 && d0 < v_tgt_cap) { let pw = seam_c_tok_packed[u32(d0) * c_stride + mp]; q_acc = q_acc + select(unpack_lo_i16(pw), unpack_hi_i16(pw), is_hi) * 8; }
      if (d1 >= 0 && d1 < v_tgt_cap) { let pw = seam_c_tok_packed[u32(d1) * c_stride + mp]; q_acc = q_acc + select(unpack_lo_i16(pw), unpack_hi_i16(pw), is_hi) * 4; }
      if (d2 >= 0 && d2 < v_tgt_cap) { let pw = seam_c_tok_packed[u32(d2) * c_stride + mp]; q_acc = q_acc + select(unpack_lo_i16(pw), unpack_hi_i16(pw), is_hi) * 2; }
      if (d3 >= 0 && d3 < v_tgt_cap) { let pw = seam_c_tok_packed[u32(d3) * c_stride + mp]; q_acc = q_acc + select(unpack_lo_i16(pw), unpack_hi_i16(pw), is_hi); }
      if (d4 >= 0 && d4 < v_tgt_cap) { let pw = seam_c_tok_packed[u32(d4) * c_stride + mp]; q_acc = q_acc + select(unpack_lo_i16(pw), unpack_hi_i16(pw), is_hi) * 4; }
      if (d5 >= 0 && d5 < v_tgt_cap) { let pw = seam_c_tok_packed[u32(d5) * c_stride + mp]; q_acc = q_acc + select(unpack_lo_i16(pw), unpack_hi_i16(pw), is_hi) * 2; }
      let ws_pw = w_seam_packed[mp];
      let ws_v = select(unpack_lo_i16(ws_pw), unpack_hi_i16(ws_pw), is_hi);
      sh_q_dec[m] = clamp(((q_acc / 8) * ws_v) / 16, -233, 233);
      m = m + 256u;
    }
  }
  workgroupBarrier();
  if (!has_b) { return; }

  let src_words = arrayLength(&c_in_packed);
  let v_src_cap = i32(src_words / c_stride);
  let sb = b * 16u;

  for (var s: u32 = 0u; s < 16u; s = s + 1u) {
    let desc = win_ids_in[sb + s];
    let src_id = select(-1, desc & 32767, desc >= 0);
    let is_valid = src_id >= 0 && src_id < v_src_cap;
    var part: i32 = 0;
    if (is_valid) {
      var mc: u32 = lx;
      loop {
        if (mc >= tile_d) { break; }
        let mp = mc >> 1u;
        let is_hi = (mc & 1u) == 1u;
        let pw = c_in_packed[u32(src_id) * c_stride + mp];
        let cv = select(unpack_lo_i16(pw), unpack_hi_i16(pw), is_hi);
        part = part + sh_q_dec[mc] * cv;
        mc = mc + 256u;
      }
    }
`}
    sh_seam_dot_part[lx] = part;
    workgroupBarrier();

    for (var red: u32 = 128u; red > 0u; red = red >> 1u) {
      if (lx < red) {
        sh_seam_dot_part[lx] = sh_seam_dot_part[lx] + sh_seam_dot_part[lx + red];
      }
      workgroupBarrier();
    }

    if (lx == 0u) {
      if (!is_valid) {
        sh_seam_valid[s] = 0u;
        sh_seam_open[s] = 0u;
        sh_seam_scores[s] = -999999;
      } else {
        let udesc = u32(desc);
        let is_open = (udesc >> 15u) & 1u;
        let role_s = (udesc >> 16u) & 7u;
        let rel_idx = min(31u, (udesc >> 19u) & 31u);
        let span_ok = (udesc >> 24u) & 1u;
        let inv_nib = (udesc >> 25u) & 7u;

        var ghil_bonus: i32 = 0;
        // GPU GHIL Circuit #0 (SyntaxPrecedenceRaceArbiter): raw French [Head_Noun(1), Post_Modifier(2)] -> boost Post_Modifier ahead of open Head_Noun!
        if (s > 0u && is_open == 1u) {
          let prev_desc = win_ids_in[sb + s - 1u];
          if (prev_desc >= 0) {
            let u_prev = u32(prev_desc);
            let prev_open = (u_prev >> 15u) & 1u;
            let prev_role = (u_prev >> 16u) & 7u;
            if (prev_open == 1u) {
              let race_mask = select(select(0u, 2u, prev_role == 1u && role_s == 4u), 8u, prev_role == 1u && role_s == 2u);
              let swap_drive = i32(eval_fwd_ghil_u4(0u, race_mask, inv_nib));
              if (swap_drive >= 8) {
                ghil_bonus = ghil_bonus + swap_drive * 3;
              }
            }
          }
        }
        // If right neighbor is an open high-inversion Post_Modifier, slightly defer open Head_Noun so Modifier emits first!
        if (s + 1u < 16u && is_open == 1u && role_s == 1u) {
          let nxt_desc = win_ids_in[sb + s + 1u];
          if (nxt_desc >= 0) {
            let u_nxt = u32(nxt_desc);
            let nxt_open = (u_nxt >> 15u) & 1u;
            let nxt_role = (u_nxt >> 16u) & 7u;
            let nxt_inv = (u_nxt >> 25u) & 7u;
            if (nxt_open == 1u && nxt_role == 2u) {
              let defer_drive = i32(eval_fwd_ghil_u4(0u, 8u, nxt_inv));
              if (defer_drive >= 9) {
                ghil_bonus = ghil_bonus - defer_drive * 2;
              }
            }
          }
        }
        // GPU GHIL Circuit #2 (QuoteParenSpanBracketAutomaton): penalize crossing out of active span while inside span!
        let span_mismatch = i32(eval_fwd_ghil_u4(2u, 1u, span_ok));
        ghil_bonus = ghil_bonus - span_mismatch * 18;

        let bilinear_sc = sh_seam_dot_part[0] / 2048;
        let struct_idx = min(63u, 32u + role_s * 4u + is_open * 2u + span_ok);
        let struct_sc = b_seam_struct[rel_idx] + b_seam_struct[struct_idx];
        let open_prior = select(-48, 34, is_open == 1u);

        sh_seam_valid[s] = 1u;
        sh_seam_open[s] = is_open;
        sh_seam_scores[s] = bilinear_sc + struct_sc + ghil_bonus + open_prior;
      }
    }
    workgroupBarrier();
  }

  if (lx == 0u) {
    var out_w: array<i32, 16>;
    for (var z: u32 = 0u; z < 16u; z = z + 1u) { out_w[z] = 0; }

    // Rank top open slots while keeping up to 4 covered context tiles unblinded at weight 1!
    let rank_weights = array<i32, 6>(9, 5, 3, 2, 1, 1);
    var picked_open: u32 = 0u;
    for (var rk: u32 = 0u; rk < 6u; rk = rk + 1u) {
      var best_s: i32 = -1;
      var best_sc: i32 = -999999;
      for (var s: u32 = 0u; s < 16u; s = s + 1u) {
        if (sh_seam_valid[s] == 1u && sh_seam_open[s] == 1u && out_w[s] == 0) {
          if (sh_seam_scores[s] > best_sc) {
            best_sc = sh_seam_scores[s];
            best_s = i32(s);
          }
        }
      }
      if (best_s >= 0) {
        out_w[u32(best_s)] = rank_weights[rk];
        picked_open = picked_open + 1u;
      }
    }
    // Keep remaining open slots & up to 4 highest-scoring covered French tiles unblinded at weight 1!
    var cov_kept: u32 = 0u;
    for (var s: u32 = 0u; s < 16u; s = s + 1u) {
      if (sh_seam_valid[s] == 1u && out_w[s] == 0) {
        if (sh_seam_open[s] == 1u) {
          out_w[s] = 1;
        } else if (cov_kept < 4u) {
          out_w[s] = 1;
          cov_kept = cov_kept + 1u;
        }
      }
    }
    if (picked_open == 0u) {
      for (var s: u32 = 0u; s < 16u; s = s + 1u) {
        if (sh_seam_valid[s] == 1u) {
          out_w[s] = max(out_w[s], 2);
        }
      }
    }
    for (var s: u32 = 0u; s < 16u; s = s + 1u) {
      seam_weights_rw[sb + s] = out_w[s];
    }
  }
}

// Orthogonal Walsh-Hadamard +-1 positional phase sign across 640d lanes
fn walsh_slot_sign(m: u32, phase_id: u32) -> i32 {
  let parity = countOneBits((m & 31u) & (phase_id & 31u)) & 1u;
  return select(1, -1, parity == 1u);
}

// Extended 64-phase orthogonal Walsh-Hadamard +-1 sign across 640d (= 10 * 64) lanes.
// Upper phases 32..47 are strictly orthogonal to all 32 local window phases 0..31 and to each other!
fn walsh_slot_sign64(m: u32, phase_id: u32) -> i32 {
  let parity = countOneBits((m & 63u) & (phase_id & 63u)) & 1u;
  return select(1, -1, parity == 1u);
}

// Deterministic Zero-Mean Orthogonal Cold-Stub Boundary Tile (+-24 L1-matched insulating wall for empty/padded slots!)
fn cold_stub_lane(m: u32, slot_id: u32) -> i32 {
  let stub_phase = 19u + (slot_id * 7u);
  let p = countOneBits(((m + slot_id * 13u) & 63u) & (stub_phase & 63u)) & 1u;
  return select(24, -24, p == 1u);
}

// Opt-in 640d Learned Quantized Codebook Far-Field Token IDs ([B * 16], -1 padded; <= 6 storage buffers in kernel_assemble_ctx!)
@group(0) @binding(35) var<storage, read> far_field_ids_ro: array<i32>;

// Shared SRAM tiles for 16x16 batch-tiled pure-integer Forward GEMMs (stride 33 on W eliminates 16-way SRAM bank conflicts, <= 8.4 KB!)
var<workgroup> sh_gemm_x: array<i32, 512>;
var<workgroup> sh_gemm_w: array<i32, 528>;
var<workgroup> sh_gemm_x2: array<i32, 512>;
var<workgroup> sh_gemm_w2: array<i32, 528>;
var<workgroup> sh_wg_moved: atomic<u32>;

// --- KERNEL 1A_1: Walsh-Orthogonal + Cold-Stubbed Full-640d Bilingual Codebook Assembly (1 WG per sample!) ---
@compute @workgroup_size(256)
fn kernel_assemble_ctx(
  @builtin(local_invocation_id) lid: vec3<u32>,
  @builtin(workgroup_id) wid: vec3<u32>
) {
  let b = wid.y * 256u + wid.x;
  let lx = lid.x;
  ${isG8 ? 'sh_g8_lut[lx] = uni.gloat_lut[lx >> 2u][lx & 3u]; workgroupBarrier();' : isG16 ? 'sh_g16_mant[lx] = uni.gloat_lut[lx >> 2u][lx & 3u]; workgroupBarrier();' : isG32 ? 'sh_g32_mant[lx] = uni.gloat_lut[lx >> 2u][lx & 3u]; workgroupBarrier();' : ''}
  if (b >= uni.batch_size) { return; }

  let is_dec = ((uni.loop_ctrl >> 18u) & 1u) == 1u;
  let use_ff = ((uni.loop_ctrl >> 30u) & 1u) == 1u;
  let tile_d = uni.tile_dim;
  let ctx_d = uni.enc_ctx_dim;
  let c_out_base = b * ctx_d;
  let c_words = arrayLength(&c_in_packed);
  let c_stride = ${isG8 ? 'tile_d >> 2u' : isG32 ? 'tile_d' : 'tile_d >> 1u'};
  let v_cap = i32(c_words / c_stride);
  let q_mul = ${isG8 ? '(1 << gloat8_qshift())' : isG16 ? '64' : isG32 ? '4096' : '1'};

  if (is_dec) {
    let wb = b * 6u;
    let id0 = win_ids_in[wb];
    let id1 = win_ids_in[wb + 1u];
    let id2 = win_ids_in[wb + 2u];
    let id3 = win_ids_in[wb + 3u];
    let id4 = win_ids_in[wb + 4u];
    let id5 = win_ids_in[wb + 5u];
    let w_sum: i32 = 9 + 5 + 3 + 2 + select(2, 5, id4 >= 0 && id4 < v_cap) + select(1, 3, id5 >= 0 && id5 < v_cap);
    let norm_div = max(12, (w_sum * 3) / 5) * q_mul;

    var m: u32 = lx;
    loop {
      if (m >= tile_d) { break; }
      ${isG8 ? 'let mq = m >> 2u; let bsh = (m & 3u) << 3u;' : isG32 ? '' : 'let mp = m >> 1u; let is_hi = (m & 1u) == 1u;'}
      var acc_c: i32 = 0;
      ${(() => {
        const rd = (id) => isG8
          ? `sh_g8_lut[(c_in_packed[u32(${id}) * c_stride + mq] >> bsh) & 255u]`
          : isG16
            ? `decode_g16_sram(select(unpack_lo_i16(c_in_packed[u32(${id}) * c_stride + mp]), unpack_hi_i16(c_in_packed[u32(${id}) * c_stride + mp]), is_hi))`
            : isG32
              ? `decode_g32_sram(bitcast<i32>(c_in_packed[u32(${id}) * c_stride + m]))`
              : `select(unpack_lo_i16(c_in_packed[u32(${id}) * c_stride + mp]), unpack_hi_i16(c_in_packed[u32(${id}) * c_stride + mp]), is_hi)`;
        return [
          ['id0', 9, 9, 0], ['id1', 5, 5, 1], ['id2', 3, 3, 2],
          ['id3', 2, 2, 3], ['id4', 5, 2, 4], ['id5', 3, 1, 5]
        ].map(([id, wt, cw, ph]) =>
          `if (${id} >= 0 && ${id} < v_cap) { acc_c = acc_c + ${rd(id)} * ${wt} * walsh_slot_sign(m, ${ph}u); } else { acc_c = acc_c + (cold_stub_lane(m, ${ph}u) * q_mul) * ${cw}; }`
        ).join('\n      ');
      })()}
      ctx_assembled[c_out_base + m] = clamp(acc_c / norm_div, -180, 180);
      m = m + 256u;
    }
  } else {
    let sb = b * 16u;
    var w_sum: i32 = 0;
    for (var s: u32 = 0u; s < 16u; s = s + 1u) {
      let desc = win_ids_in[sb + s];
      let sw = seam_weights_ro[sb + s];
      if (desc >= 0 && sw > 0) { w_sum = w_sum + sw; } else { w_sum = w_sum + 1; }
    }
    let norm_div = max(12, (w_sum * 3) / 5) * q_mul;

    var m: u32 = lx;
    loop {
      if (m >= tile_d) { break; }
      ${isG8 ? 'let mq = m >> 2u; let bsh = (m & 3u) << 3u;' : isG32 ? '' : 'let mp = m >> 1u; let is_hi = (m & 1u) == 1u;'}
      var acc_c: i32 = 0;
      for (var s: u32 = 0u; s < 16u; s = s + 1u) {
        let sw = seam_weights_ro[sb + s];
        let desc = win_ids_in[sb + s];
        let sid = select(-1, desc & 32767, desc >= 0);
        if (sw > 0 && sid >= 0 && sid < v_cap) {
          let udesc = u32(desc);
          let is_open = (udesc >> 15u) & 1u;
          let rel_phase = ((udesc >> 19u) & 15u) | ((1u - is_open) << 4u);
          ${isG8
            ? 'acc_c = acc_c + sh_g8_lut[(c_in_packed[u32(sid) * c_stride + mq] >> bsh) & 255u] * sw * walsh_slot_sign(m, rel_phase);'
            : isG16
              ? 'let pw = c_in_packed[u32(sid) * c_stride + mp]; acc_c = acc_c + decode_g16_sram(select(unpack_lo_i16(pw), unpack_hi_i16(pw), is_hi)) * sw * walsh_slot_sign(m, rel_phase);'
              : isG32
                ? 'acc_c = acc_c + decode_g32_sram(bitcast<i32>(c_in_packed[u32(sid) * c_stride + m])) * sw * walsh_slot_sign(m, rel_phase);'
                : 'let pw = c_in_packed[u32(sid) * c_stride + mp]; acc_c = acc_c + select(unpack_lo_i16(pw), unpack_hi_i16(pw), is_hi) * sw * walsh_slot_sign(m, rel_phase);'
          }
        } else {
          acc_c = acc_c + (cold_stub_lane(m, 8u + s) * q_mul);
        }
      }
      ctx_assembled[c_out_base + m] = clamp(acc_c / norm_div, -180, 180);
      m = m + 256u;
    }
  }
  if (lx < 64u) {
    ctx_assembled[c_out_base + tile_d + lx] = clamp(meta_in[b * 64u + lx], -89, 89);
  }
  // Dedicated Zero-Interference Learned Quantized 640d Far-Field Channel (ctx_assembled[tile_d+64 .. enc_ctx_dim-1]):
  // 0.00% local focal SNR dilution; 16 orthogonal Walsh-phased learned cTok vectors when out-of-window tokens exist, 0 otherwise!
  let ff_off = tile_d + 64u;
  if (use_ff && ctx_d > ff_off) {
    let ff_dim = min(tile_d, ctx_d - ff_off);
    let ff_base = b * 16u;
    var n_far: i32 = 0;
    for (var f: u32 = 0u; f < 16u; f = f + 1u) {
      let fid = far_field_ids_ro[ff_base + f];
      if (fid >= 0 && fid < v_cap) { n_far = n_far + 1; }
    }
    let ff_norm_div = max(4, (n_far * 3) / 5) * q_mul;
    var m: u32 = lx;
    loop {
      if (m >= ff_dim) { break; }
      if (n_far == 0) {
        ctx_assembled[c_out_base + ff_off + m] = 0;
      } else {
        ${isG8 ? 'let mq = m >> 2u; let bsh = (m & 3u) << 3u;' : isG32 ? '' : 'let mp = m >> 1u; let is_hi = (m & 1u) == 1u;'}
        var acc_ff: i32 = 0;
        for (var f: u32 = 0u; f < 16u; f = f + 1u) {
          let fid = far_field_ids_ro[ff_base + f];
          if (fid >= 0 && fid < v_cap) {
            ${isG8
              ? 'acc_ff = acc_ff + sh_g8_lut[(c_in_packed[u32(fid) * c_stride + mq] >> bsh) & 255u] * walsh_slot_sign64(m, 32u + f);'
              : isG16
                ? 'let fpw = c_in_packed[u32(fid) * c_stride + mp]; acc_ff = acc_ff + decode_g16_sram(select(unpack_lo_i16(fpw), unpack_hi_i16(fpw), is_hi)) * walsh_slot_sign64(m, 32u + f);'
                : isG32
                  ? 'acc_ff = acc_ff + decode_g32_sram(bitcast<i32>(c_in_packed[u32(fid) * c_stride + m])) * walsh_slot_sign64(m, 32u + f);'
                  : 'let fpw = c_in_packed[u32(fid) * c_stride + mp]; acc_ff = acc_ff + select(unpack_lo_i16(fpw), unpack_hi_i16(fpw), is_hi) * walsh_slot_sign64(m, 32u + f);'
            }
          }
        }
        ctx_assembled[c_out_base + ff_off + m] = clamp(acc_ff / ff_norm_div, -180, 180);
      }
      m = m + 256u;
    }
  }
}

// Stage 5D: Pure-Integer 8-Head Learned Bilinear Query-Key-Value Far-Field Router (0 floats, 0 softmax, 0 Walsh, 8 storage buffers!)
@group(0) @binding(36) var<storage, read> w_ff_packed: array<u32>;       // [8 * Dh * Dh] learned per-head bilinear Q-K projection
@group(0) @binding(37) var<storage, read> b_ff_bias: array<i32>;         // [8 * 16 = 128] learned per-head slot biases
@group(0) @binding(38) var<storage, read_write> ff_cache_rw: array<i32>; // [B * (2*M + 128)]: q, q_proj, p_{h,f}

var<workgroup> sh_ff_q: array<i32, 1024>;
var<workgroup> sh_ff_qproj: array<i32, 1024>;
var<workgroup> sh_ff_scores: array<i32, 128>;
var<workgroup> sh_ff_red: array<i32, 256>;

@compute @workgroup_size(256)
fn kernel_route_far_field(
  @builtin(local_invocation_id) lid: vec3<u32>,
  @builtin(workgroup_id) wid: vec3<u32>
) {
  let b = wid.y * 256u + wid.x;
  let lx = lid.x;
  ${isG8 ? 'let qs = gloat8_qshift(); sh_g8_lut[lx] = uni.gloat_lut[lx >> 2u][lx & 3u]; workgroupBarrier();'
    : isG16 ? 'sh_g16_mant[lx] = uni.gloat_lut[lx >> 2u][lx & 3u]; workgroupBarrier();'
    : isG32 ? 'sh_g32_mant[lx] = uni.gloat_lut[lx >> 2u][lx & 3u]; workgroupBarrier();' : ''}
  if (b >= uni.batch_size) { return; }

  let is_dec = ((uni.loop_ctrl >> 18u) & 1u) == 1u;
  let tile_d = uni.tile_dim;
  let ctx_d = uni.enc_ctx_dim;
  let ff_off = tile_d + 64u;
  if (ctx_d <= ff_off) { return; }
  let dh = tile_d >> 3u;
  let h = lx >> 5u;
  let lane = lx & 31u;
  let h_off = h * dh;
  let red_base = h * 32u;

  let c_out_base = b * ctx_d;
  let cache_stride = tile_d * 2u + 128u;
  let cache_base = b * cache_stride;
  let ff_base = b * 16u;
  let c_words = arrayLength(&c_in_packed);
  let c_stride = ${isG8 ? 'tile_d >> 2u' : isG32 ? 'tile_d' : 'tile_d >> 1u'};
  let v_cap = i32(c_words / c_stride);
  let q_unit_div = ${isG8 ? '(1 << qs)' : isG16 ? '64' : isG32 ? '64' : '1'};

  var n_far: i32 = 0;
  for (var f: u32 = 0u; f < 16u; f = f + 1u) {
    let fid = far_field_ids_ro[ff_base + f];
    if (fid >= 0 && fid < v_cap) { n_far = n_far + 1; }
  }

  // 1. Build un-scrambled local semantic query q_b [0..tile_d-1] (NO Walsh signs!)
  var m_q: u32 = lx;
  loop {
    if (m_q >= tile_d) { break; }
    var qv: i32 = 0;
    if (n_far > 0) {
      ${isG8 ? 'let mq = m_q >> 2u; let bsh = (m_q & 3u) << 3u;' : isG32 ? '' : 'let mp = m_q >> 1u; let is_hi = (m_q & 1u) == 1u;'}
      var q_acc: i32 = 0;
      var q_wsum: i32 = 0;
      if (is_dec) {
        let wb = b * 6u;
        let dw = array<i32, 6>(9, 5, 3, 2, 5, 3);
        for (var s: u32 = 0u; s < 6u; s = s + 1u) {
          let tid = win_ids_in[wb + s];
          if (tid >= 0 && tid < v_cap) {
            let wt = dw[s];
            q_wsum = q_wsum + wt;
            ${isG8
              ? 'q_acc = q_acc + sh_g8_lut[(c_in_packed[u32(tid) * c_stride + mq] >> bsh) & 255u] * wt;'
              : isG16
                ? 'let pw = c_in_packed[u32(tid) * c_stride + mp]; q_acc = q_acc + decode_g16_sram(select(unpack_lo_i16(pw), unpack_hi_i16(pw), is_hi)) * wt;'
                : isG32
                  ? 'q_acc = q_acc + (decode_g32_sram(bitcast<i32>(c_in_packed[u32(tid) * c_stride + m_q])) >> 6u) * wt;'
                  : 'let pw = c_in_packed[u32(tid) * c_stride + mp]; q_acc = q_acc + select(unpack_lo_i16(pw), unpack_hi_i16(pw), is_hi) * wt;'
            }
          }
        }
      } else {
        let sb = b * 16u;
        for (var s: u32 = 0u; s < 16u; s = s + 1u) {
          let sw = seam_weights_ro[sb + s];
          let desc = win_ids_in[sb + s];
          let sid = select(-1, desc & 32767, desc >= 0);
          if (sw > 0 && sid >= 0 && sid < v_cap) {
            q_wsum = q_wsum + sw;
            ${isG8
              ? 'q_acc = q_acc + sh_g8_lut[(c_in_packed[u32(sid) * c_stride + mq] >> bsh) & 255u] * sw;'
              : isG16
                ? 'let pw = c_in_packed[u32(sid) * c_stride + mp]; q_acc = q_acc + decode_g16_sram(select(unpack_lo_i16(pw), unpack_hi_i16(pw), is_hi)) * sw;'
                : isG32
                  ? 'q_acc = q_acc + (decode_g32_sram(bitcast<i32>(c_in_packed[u32(sid) * c_stride + m_q])) >> 6u) * sw;'
                  : 'let pw = c_in_packed[u32(sid) * c_stride + mp]; q_acc = q_acc + select(unpack_lo_i16(pw), unpack_hi_i16(pw), is_hi) * sw;'
            }
          }
        }
      }
      if (q_wsum > 0) {
        qv = clamp(q_acc / (max(1, q_wsum) * q_unit_div), -128, 128);
      }
    }
    sh_ff_q[m_q] = qv;
    ff_cache_rw[cache_base + m_q] = qv;
    m_q = m_q + 256u;
  }
  workgroupBarrier();

  // 2. Per-head learned bilinear query projection: q_proj[h] = (W_ff[h] * q[h]) / 32
  let w_row_stride = ${isG8 ? 'dh >> 2u' : isG32 ? 'dh' : 'dh >> 1u'};
  var j_p: u32 = lane;
  loop {
    if (j_p >= dh) { break; }
    let out_m = h_off + j_p;
    var qpv: i32 = 0;
    if (n_far > 0) {
      let row_base = out_m * w_row_stride;
      ${isG8 ? `
      var acc_q: i32 = 0;
      for (var iq: u32 = 0u; iq < w_row_stride; iq = iq + 1u) {
        let pw = w_ff_packed[row_base + iq];
        let i0 = h_off + (iq << 2u);
        acc_q = acc_q + sh_g8_lut[pw & 255u] * sh_ff_q[i0];
        acc_q = acc_q + sh_g8_lut[(pw >> 8u) & 255u] * sh_ff_q[i0 + 1u];
        acc_q = acc_q + sh_g8_lut[(pw >> 16u) & 255u] * sh_ff_q[i0 + 2u];
        acc_q = acc_q + sh_g8_lut[(pw >> 24u) & 255u] * sh_ff_q[i0 + 3u];
      }
      qpv = clamp(acc_q / (12 << qs), -128, 128);`
      : isG16 ? `
      var acc_q: i32 = 0;
      for (var ip: u32 = 0u; ip < w_row_stride; ip = ip + 1u) {
        let pw = w_ff_packed[row_base + ip];
        let i0 = h_off + (ip << 1u);
        acc_q = acc_q + decode_g16_sram(unpack_lo_i16(pw)) * sh_ff_q[i0];
        acc_q = acc_q + decode_g16_sram(unpack_hi_i16(pw)) * sh_ff_q[i0 + 1u];
      }
      qpv = clamp(acc_q / 768, -128, 128);`
      : isG32 ? `
      var th: i32 = 0;
      var tl: i32 = 0;
      for (var ii: u32 = 0u; ii < dh; ii = ii + 1u) {
        let wv = decode_g32_sram(bitcast<i32>(w_ff_packed[row_base + ii]));
        let qx = sh_ff_q[h_off + ii];
        let wh = wv >> 6u;
        th = th + qx * wh;
        tl = tl + qx * (wv - (wh << 6u));
      }
      qpv = clamp((th + (tl >> 6u)) / 768, -128, 128);`
      : `
      var acc_q: i32 = 0;
      for (var ip: u32 = 0u; ip < w_row_stride; ip = ip + 1u) {
        let pw = w_ff_packed[row_base + ip];
        let i0 = h_off + (ip << 1u);
        acc_q = acc_q + unpack_lo_i16(pw) * sh_ff_q[i0];
        acc_q = acc_q + unpack_hi_i16(pw) * sh_ff_q[i0 + 1u];
      }
      qpv = clamp(acc_q / 12, -128, 128);`}
    }
    sh_ff_qproj[out_m] = qpv;
    ff_cache_rw[cache_base + tile_d + out_m] = qpv;
    j_p = j_p + 32u;
  }
  workgroupBarrier();

  // 3. Per-head Query-Key dot product over 16 far-field slots + learned per-head slot bias
  let dot_div = max(32, i32(dh) * 4);
  for (var f: u32 = 0u; f < 16u; f = f + 1u) {
    let fid = far_field_ids_ro[ff_base + f];
    let is_valid = (n_far > 0) && (fid >= 0 && fid < v_cap);
    var part: i32 = 0;
    if (is_valid) {
      var j_d: u32 = lane;
      loop {
        if (j_d >= dh) { break; }
        let km = h_off + j_d;
        ${isG8
          ? 'let kv = sh_g8_lut[(c_in_packed[u32(fid) * c_stride + (km >> 2u)] >> ((km & 3u) << 3u)) & 255u] >> qs;'
          : isG16
            ? 'let kpw = c_in_packed[u32(fid) * c_stride + (km >> 1u)]; let kv = decode_g16_sram(select(unpack_lo_i16(kpw), unpack_hi_i16(kpw), (km & 1u) == 1u)) / 64;'
            : isG32
              ? 'let kv = decode_g32_sram(bitcast<i32>(c_in_packed[u32(fid) * c_stride + km])) / 4096;'
              : 'let kpw = c_in_packed[u32(fid) * c_stride + (km >> 1u)]; let kv = select(unpack_lo_i16(kpw), unpack_hi_i16(kpw), (km & 1u) == 1u);'
        }
        part = part + sh_ff_qproj[km] * kv;
        j_d = j_d + 32u;
      }
    }
    sh_ff_red[red_base + lane] = part;
    workgroupBarrier();

    if (lane < 16u) { sh_ff_red[red_base + lane] = sh_ff_red[red_base + lane] + sh_ff_red[red_base + lane + 16u]; }
    workgroupBarrier();
    if (lane < 8u) { sh_ff_red[red_base + lane] = sh_ff_red[red_base + lane] + sh_ff_red[red_base + lane + 8u]; }
    workgroupBarrier();
    if (lane < 4u) { sh_ff_red[red_base + lane] = sh_ff_red[red_base + lane] + sh_ff_red[red_base + lane + 4u]; }
    workgroupBarrier();
    if (lane < 2u) { sh_ff_red[red_base + lane] = sh_ff_red[red_base + lane] + sh_ff_red[red_base + lane + 2u]; }
    workgroupBarrier();
    if (lane == 0u) {
      let sc = sh_ff_red[red_base] + sh_ff_red[red_base + 1u];
      sh_ff_scores[h * 16u + f] = select(-999999, sc / dot_div + b_ff_bias[h * 16u + f], is_valid);
    }
    workgroupBarrier();
  }

  // 4. Pure-integer margin-centered Sparse-ReLU L1 normalization (T = 64, ZERO softmax, ZERO floats!)
  if (lane == 0u) {
    let hb = h * 16u;
    let p_cache_off = cache_base + tile_d * 2u + hb;
    if (n_far == 0) {
      for (var f: u32 = 0u; f < 16u; f = f + 1u) {
        sh_ff_scores[hb + f] = 0;
        ff_cache_rw[p_cache_off + f] = 0;
      }
    } else {
      var z_max: i32 = -999999;
      for (var f: u32 = 0u; f < 16u; f = f + 1u) {
        let sc = sh_ff_scores[hb + f];
        if (sc > z_max) { z_max = sc; }
      }
      var u_sum: i32 = 0;
      var u_arr: array<i32, 16>;
      for (var f: u32 = 0u; f < 16u; f = f + 1u) {
        let sc = sh_ff_scores[hb + f];
        let uv = select(0, max(0, sc - z_max + 64), sc > -900000);
        u_arr[f] = uv;
        u_sum = u_sum + uv;
      }
      let safe_sum = max(1, u_sum);
      for (var f: u32 = 0u; f < 16u; f = f + 1u) {
        let pf = (u_arr[f] * 256) / safe_sum;
        sh_ff_scores[hb + f] = pf;
        ff_cache_rw[p_cache_off + f] = pf;
      }
    }
  }
  workgroupBarrier();

  // 5. Un-scrambled multi-head value aggregation -> ctx_assembled[ff_off .. ff_off + tile_d - 1]
  let v_div = 256 * q_unit_div;
  var j_v: u32 = lane;
  loop {
    if (j_v >= dh) { break; }
    let m = h_off + j_v;
    if (n_far == 0) {
      ctx_assembled[c_out_base + ff_off + m] = 0;
    } else {
      ${isG8 ? 'let mq = m >> 2u; let bsh = (m & 3u) << 3u;' : isG32 ? '' : 'let mp = m >> 1u; let is_hi = (m & 1u) == 1u;'}
      var acc_v: i32 = 0;
      let hb = h * 16u;
      for (var f: u32 = 0u; f < 16u; f = f + 1u) {
        let pf = sh_ff_scores[hb + f];
        if (pf > 0) {
          let fid = far_field_ids_ro[ff_base + f];
          if (fid >= 0 && fid < v_cap) {
            ${isG8
              ? 'acc_v = acc_v + pf * sh_g8_lut[(c_in_packed[u32(fid) * c_stride + mq] >> bsh) & 255u];'
              : isG16
                ? 'let fpw = c_in_packed[u32(fid) * c_stride + mp]; acc_v = acc_v + pf * decode_g16_sram(select(unpack_lo_i16(fpw), unpack_hi_i16(fpw), is_hi));'
                : isG32
                  ? 'acc_v = acc_v + pf * (decode_g32_sram(bitcast<i32>(c_in_packed[u32(fid) * c_stride + m])) >> 6u);'
                  : 'let fpw = c_in_packed[u32(fid) * c_stride + mp]; acc_v = acc_v + pf * select(unpack_lo_i16(fpw), unpack_hi_i16(fpw), is_hi);'
            }
          }
        }
      }
      ctx_assembled[c_out_base + ff_off + m] = clamp(acc_v / v_div, -180, 180);
    }
    j_v = j_v + 32u;
  }
}


// Stage 4B: Pure-Integer Sparse Energy-Gated MoE Stream Routing Bindings (0 floats!)
@group(0) @binding(32) var<storage, read> active_stream_ids_ro: array<u32>;        // [K_act] active stream indices in 0..P-1
@group(0) @binding(33) var<storage, read_write> active_stream_ids_rw: array<u32>;  // [K_act] router output buffer
@group(0) @binding(34) var<storage, read_write> stream_usage_rw: array<u32>;       // [P] aux-free pure-integer load-balance counter

var<workgroup> sh_route_score: array<i32, 128>;
var<workgroup> sh_route_picked: array<u32, 128>;

// --- KERNEL 1A_ROUTE: Pure-Integer Top-K_active Energy-Gated MoE Stream Router (<= 3 storage buffers, 0 floats!) ---
@compute @workgroup_size(128, 1, 1)
fn kernel_route_topk_streams(
  @builtin(local_invocation_id) lid: vec3<u32>
) {
  let tid = lid.x;
  let total_p = min(128u, uni.num_streams);
  let ds = uni.stream_dim;
  var e_sum: i32 = 0;
  if (tid < total_p) {
    let p_off = tid * ds;
    for (var b: u32 = 0u; b < uni.batch_size; b = b + 1u) {
      let row_base = b * uni.hid_dim + p_off;
      var i: u32 = 0u;
      loop {
        if (i >= ds) { break; }
        e_sum = e_sum + abs(state_all[row_base + i]);
        i = i + 8u;
      }
    }
  }
  sh_route_score[tid] = e_sum;
  sh_route_picked[tid] = 0u;
  workgroupBarrier();

  if (tid == 0u) {
    let k_act = min(total_p, arrayLength(&active_stream_ids_rw));
    let use_lb = ((uni.loop_ctrl >> 19u) & 1u) == 1u;
    if (use_lb && total_p > 0u) {
      var min_use: u32 = stream_usage_rw[0u];
      var sum_e: i32 = 0;
      for (var p: u32 = 0u; p < total_p; p = p + 1u) {
        let u = stream_usage_rw[p];
        if (u < min_use) { min_use = u; }
        sum_e = sum_e + (sh_route_score[p] >> 4u);
      }
      let mean_e_scale = max(1, (sum_e / i32(total_p)) << 2u);
      for (var p: u32 = 0u; p < total_p; p = p + 1u) {
        let ex = min(64u, stream_usage_rw[p] - min_use);
        sh_route_score[p] = sh_route_score[p] - i32(ex) * mean_e_scale;
      }
    }

    let macro_slots = max(1u, (uni.loop_ctrl >> 12u) & 15u);
    let balanced_4band = (macro_slots == 4u) && ((total_p & 3u) == 0u) && ((k_act & 3u) == 0u);
    if (balanced_4band) {
      let k_per_band = k_act >> 2u;
      for (var band: u32 = 0u; band < 4u; band = band + 1u) {
        for (var r: u32 = 0u; r < k_per_band; r = r + 1u) {
          var best_p: u32 = band;
          var best_s: i32 = -2147483647;
          var p: u32 = band;
          loop {
            if (p >= total_p) { break; }
            if (sh_route_picked[p] == 0u && sh_route_score[p] > best_s) {
              best_s = sh_route_score[p];
              best_p = p;
            }
            p = p + 4u;
          }
          sh_route_picked[best_p] = 1u;
        }
        // Emit picked streams of this band in ascending p order (preserves (slot_z & 3) == (p & 3) AND coalesces memory!)
        var out_r: u32 = 0u;
        var p: u32 = band;
        loop {
          if (p >= total_p || out_r >= k_per_band) { break; }
          if (sh_route_picked[p] != 0u) {
            active_stream_ids_rw[out_r * 4u + band] = p;
            out_r = out_r + 1u;
          }
          p = p + 4u;
        }
      }
    } else {
      for (var r: u32 = 0u; r < k_act; r = r + 1u) {
        var best_p: u32 = 0u;
        var best_s: i32 = -2147483647;
        for (var p: u32 = 0u; p < total_p; p = p + 1u) {
          if (sh_route_picked[p] == 0u && sh_route_score[p] > best_s) {
            best_s = sh_route_score[p];
            best_p = p;
          }
        }
        sh_route_picked[best_p] = 1u;
      }
      var out_r: u32 = 0u;
      for (var p: u32 = 0u; p < total_p; p = p + 1u) {
        if (sh_route_picked[p] != 0u && out_r < k_act) {
          active_stream_ids_rw[out_r] = p;
          out_r = out_r + 1u;
        }
      }
    }

    if (use_lb) {
      for (var s: u32 = 0u; s < k_act; s = s + 1u) {
        let cp = active_stream_ids_rw[s];
        if (cp < total_p) {
          stream_usage_rw[cp] = stream_usage_rw[cp] + 1u;
        }
      }
    }
  }
}

// --- KERNEL 1A_2: 16x16 Shared-SRAM Batch-Tiled GEMM Input Projection (W_enc_in / W_dec_in, 0 Bank Conflicts!) ---
@compute @workgroup_size(16, 16)
fn kernel_proj_in_gemm_16x16(
  @builtin(local_invocation_id) lid: vec3<u32>,
  @builtin(workgroup_id) wid: vec3<u32>
) {
  let lx = lid.x;
  let ly = lid.y;
  let b = wid.y * 16u + ly;
  let is_dec = ((uni.loop_ctrl >> 18u) & 1u) == 1u;
  let ds = uni.stream_dim;
  let active_p = arrayLength(&active_stream_ids_ro);
  let raw_h_base = wid.x * 16u;
  let dec_slot_p = raw_h_base / ds;
  let dec_loc = raw_h_base - dec_slot_p * ds;
  let valid_dec_slot = dec_slot_p < active_p;
  let mapped_h_base = select(raw_h_base, active_stream_ids_ro[min(dec_slot_p, active_p - 1u)] * ds + dec_loc, is_dec);
  let h = mapped_h_base + lx;
  let ctx_d = uni.enc_ctx_dim;
  let w_stride = ${isG8 ? 'ctx_d >> 2u' : isG32 ? 'ctx_d' : 'ctx_d >> 1u'};
  let num_tiles = (ctx_d + 31u) / 32u;
  ${isG8 ? 'let qs = gloat8_qshift(); let lut_tid = ly * 16u + lx; sh_g8_lut[lut_tid] = uni.gloat_lut[lut_tid >> 2u][lut_tid & 3u]; workgroupBarrier(); let bsh = (lx & 1u) << 4u;'
    : isG16 ? 'let lut_tid = ly * 16u + lx; sh_g16_mant[lut_tid] = uni.gloat_lut[lut_tid >> 2u][lut_tid & 3u]; workgroupBarrier();'
    : isG32 ? 'let lut_tid = ly * 16u + lx; sh_g32_mant[lut_tid] = uni.gloat_lut[lut_tid >> 2u][lut_tid & 3u]; workgroupBarrier();' : ''}

  let valid_h = select(h < uni.hid_dim, valid_dec_slot && (h < uni.hid_dim), is_dec);
  var acc: i32 = select(0, b_in[h] << ${isG8 ? '(6u + qs)' : isG16 ? '8u' : isG32 ? '10u' : '6u'}, valid_h);
  ${isG32 ? 'var acc_lo: i32 = 0;' : ''}
  let w_row = mapped_h_base + ly;
  let has_w_row = select(w_row < uni.hid_dim, valid_dec_slot && (w_row < uni.hid_dim), is_dec);
  let has_b = b < uni.batch_size;
  let x_base = b * ctx_d;
  let w_base = w_row * w_stride;

  for (var t: u32 = 0u; t < num_tiles; t = t + 1u) {
    let k_col = t * 32u + (lx << 1u);
    if (has_b && (k_col + 1u) < ctx_d) {
      sh_gemm_x[ly * 32u + (lx << 1u)] = ctx_assembled[x_base + k_col];
      sh_gemm_x[ly * 32u + (lx << 1u) + 1u] = ctx_assembled[x_base + k_col + 1u];
    } else {
      sh_gemm_x[ly * 32u + (lx << 1u)] = 0;
      sh_gemm_x[ly * 32u + (lx << 1u) + 1u] = 0;
    }
    ${isG8 ? `
    let kq = t * 8u + (lx >> 1u);
    if (has_w_row && kq < w_stride) {
      let pw = w_in_packed[w_base + kq];
      sh_gemm_w[ly * 33u + (lx << 1u)] = sh_g8_lut[(pw >> bsh) & 255u];
      sh_gemm_w[ly * 33u + (lx << 1u) + 1u] = sh_g8_lut[(pw >> (bsh + 8u)) & 255u];
    } else {
      sh_gemm_w[ly * 33u + (lx << 1u)] = 0; sh_gemm_w[ly * 33u + (lx << 1u) + 1u] = 0;
    }` : isG32 ? `
    if (has_w_row && (k_col + 1u) < w_stride) {
      sh_gemm_w[ly * 33u + (lx << 1u)] = decode_g32_sram(bitcast<i32>(w_in_packed[w_base + k_col]));
      sh_gemm_w[ly * 33u + (lx << 1u) + 1u] = decode_g32_sram(bitcast<i32>(w_in_packed[w_base + k_col + 1u]));
    } else {
      sh_gemm_w[ly * 33u + (lx << 1u)] = 0; sh_gemm_w[ly * 33u + (lx << 1u) + 1u] = 0;
    }` : `
    let kp = t * 16u + lx;
    if (has_w_row && kp < w_stride) {
      let pw = w_in_packed[w_base + kp];
      sh_gemm_w[ly * 33u + (lx << 1u)] = ${isG16 ? 'decode_g16_sram(unpack_lo_i16(pw))' : 'unpack_lo_i16(pw)'};
      sh_gemm_w[ly * 33u + (lx << 1u) + 1u] = ${isG16 ? 'decode_g16_sram(unpack_hi_i16(pw))' : 'unpack_hi_i16(pw)'};
    } else {
      sh_gemm_w[ly * 33u + (lx << 1u)] = 0; sh_gemm_w[ly * 33u + (lx << 1u) + 1u] = 0;
    }`}
    workgroupBarrier();

    let xb = ly * 32u;
    let wb = lx * 33u;
    ${isG16 ? `var dot_t: i32 = 0; for (var k: u32 = 0u; k < 32u; k = k + 1u) { dot_t = dot_t + sh_gemm_x[xb + k] * sh_gemm_w[wb + k]; } acc = acc + (dot_t / 16);`
      : isG32 ? `var t_hi: i32 = 0; var t_lo: i32 = 0; for (var k: u32 = 0u; k < 32u; k = k + 1u) { let xv = sh_gemm_x[xb + k]; let wv = sh_gemm_w[wb + k]; let wh = wv >> 6u; t_hi = t_hi + xv * wh; t_lo = t_lo + xv * (wv - (wh << 6u)); } acc = acc + (t_hi >> 2u); acc_lo = acc_lo + t_lo;`
      : `for (var k: u32 = 0u; k < 32u; k = k + 1u) { acc = acc + sh_gemm_x[xb + k] * sh_gemm_w[wb + k]; }`}
    workgroupBarrier();
  }

  if (has_b && valid_h) {
    state_all[b * uni.hid_dim + h] = golden_act_i32(${isG32 ? '(acc + (acc_lo >> 8u)) >> 11u' : `acc >> ${isG8 ? '(7u + qs)' : isG16 ? '9u' : '7u'}`});
  }
}

// --- KERNEL 1B: 16x16 Shared-SRAM Batch-Tiled GEMM 2-Stage Encoder (0 Bank Conflicts!) ---
@compute @workgroup_size(16, 16)
fn kernel_enc_loop_gemm_16x16(
  @builtin(local_invocation_id) lid: vec3<u32>,
  @builtin(workgroup_id) wid: vec3<u32>
) {
  let lx = lid.x;
  let ly = lid.y;
  let slot_z = wid.z;
  let active_p = arrayLength(&active_stream_ids_ro);
  let valid_slot = slot_z < active_p;
  let p = active_stream_ids_ro[min(slot_z, active_p - 1u)];
  let ds = uni.stream_dim;
  let i = wid.x * 16u + lx;
  let b = wid.y * 16u + ly;
  let cur_l = uni.loop_ctrl & 15u;
  let stride_bh = uni.batch_size * uni.hid_dim;
  let w_stride = ${isG8 ? 'ds >> 2u' : isG32 ? 'ds' : 'ds >> 1u'};
  let num_tiles = (ds + 31u) / 32u;
  ${isG8 ? 'let qs = gloat8_qshift(); let lut_tid = ly * 16u + lx; sh_g8_lut[lut_tid] = uni.gloat_lut[lut_tid >> 2u][lut_tid & 3u]; let bsh = (lx & 1u) << 4u;'
    : isG16 ? 'let lut_tid = ly * 16u + lx; sh_g16_mant[lut_tid] = uni.gloat_lut[lut_tid >> 2u][lut_tid & 3u];'
    : isG32 ? 'let lut_tid = ly * 16u + lx; sh_g32_mant[lut_tid] = uni.gloat_lut[lut_tid >> 2u][lut_tid & 3u];' : ''}
  if (lx == 0u && ly == 0u) { atomicStore(&sh_wg_moved, 0u); }
  workgroupBarrier();

  let has_b = valid_slot && (b < uni.batch_size);
  let has_i = valid_slot && (i < ds);
  let p_off = p * ds;
  let w_row = wid.x * 16u + ly;
  let has_w_row = valid_slot && (w_row < ds);
  let in_slot_base = cur_l * stride_bh + b * uni.hid_dim + p_off;
  let p_w_off = p * ds * w_stride;
  let w_base = p_w_off + w_row * w_stride;

  var dot: i32 = select(0, b_loop[p_off + i] << ${isG8 ? '(7u + qs)' : isG16 ? '9u' : isG32 ? '11u' : '7u'}, has_i);
  ${isG32 ? 'var dot_lo: i32 = 0;' : ''}

  for (var t: u32 = 0u; t < num_tiles; t = t + 1u) {
    let k_col = t * 32u + (lx << 1u);
    if (has_b && (k_col + 1u) < ds) {
      sh_gemm_x[ly * 32u + (lx << 1u)] = state_all[in_slot_base + k_col];
      sh_gemm_x[ly * 32u + (lx << 1u) + 1u] = state_all[in_slot_base + k_col + 1u];
    } else {
      sh_gemm_x[ly * 32u + (lx << 1u)] = 0;
      sh_gemm_x[ly * 32u + (lx << 1u) + 1u] = 0;
    }
    ${isG8 ? `
    let kq = t * 8u + (lx >> 1u);
    if (has_w_row && kq < w_stride) {
      let pw = w_loop_packed[w_base + kq];
      sh_gemm_w[ly * 33u + (lx << 1u)] = sh_g8_lut[(pw >> bsh) & 255u];
      sh_gemm_w[ly * 33u + (lx << 1u) + 1u] = sh_g8_lut[(pw >> (bsh + 8u)) & 255u];
    } else {
      sh_gemm_w[ly * 33u + (lx << 1u)] = 0; sh_gemm_w[ly * 33u + (lx << 1u) + 1u] = 0;
    }` : isG32 ? `
    if (has_w_row && (k_col + 1u) < w_stride) {
      sh_gemm_w[ly * 33u + (lx << 1u)] = decode_g32_sram(bitcast<i32>(w_loop_packed[w_base + k_col]));
      sh_gemm_w[ly * 33u + (lx << 1u) + 1u] = decode_g32_sram(bitcast<i32>(w_loop_packed[w_base + k_col + 1u]));
    } else {
      sh_gemm_w[ly * 33u + (lx << 1u)] = 0; sh_gemm_w[ly * 33u + (lx << 1u) + 1u] = 0;
    }` : `
    let kp = t * 16u + lx;
    if (has_w_row && kp < w_stride) {
      let pw = w_loop_packed[w_base + kp];
      sh_gemm_w[ly * 33u + (lx << 1u)] = ${isG16 ? 'decode_g16_sram(unpack_lo_i16(pw))' : 'unpack_lo_i16(pw)'};
      sh_gemm_w[ly * 33u + (lx << 1u) + 1u] = ${isG16 ? 'decode_g16_sram(unpack_hi_i16(pw))' : 'unpack_hi_i16(pw)'};
    } else {
      sh_gemm_w[ly * 33u + (lx << 1u)] = 0; sh_gemm_w[ly * 33u + (lx << 1u) + 1u] = 0;
    }`}
    workgroupBarrier();

    let xb = ly * 32u;
    let wb = lx * 33u;
    ${isG16 ? `var dot_t: i32 = 0; for (var k: u32 = 0u; k < 32u; k = k + 1u) { dot_t = dot_t + sh_gemm_x[xb + k] * sh_gemm_w[wb + k]; } dot = dot + (dot_t / 16);`
      : isG32 ? `var t_hi: i32 = 0; var t_lo: i32 = 0; for (var k: u32 = 0u; k < 32u; k = k + 1u) { let xv = sh_gemm_x[xb + k]; let wv = sh_gemm_w[wb + k]; let wh = wv >> 6u; t_hi = t_hi + xv * wh; t_lo = t_lo + xv * (wv - (wh << 6u)); } dot = dot + (t_hi >> 2u); dot_lo = dot_lo + t_lo;`
      : `for (var k: u32 = 0u; k < 32u; k = k + 1u) { dot = dot + sh_gemm_x[xb + k] * sh_gemm_w[wb + k]; }`}
    workgroupBarrier();
  }

  if (has_b && has_i) {
    let out_slot_off = (cur_l + 1u) * stride_bh + b * uni.hid_dim + p_off;
    let anchor_slot_off = select(b * uni.hid_dim + p_off, stride_bh + b * uni.hid_dim + p_off, cur_l > 0u);
    let ring_w = min(8u, active_p);
    let ring_base = (slot_z / ring_w) * ring_w;
    let ring_span = max(1u, min(ring_w, active_p - ring_base));
    let peer_p1 = active_stream_ids_ro[ring_base + ((slot_z - ring_base + 5u) % ring_span)];
    let peer_p2 = active_stream_ids_ro[ring_base + ((slot_z - ring_base + 13u) % ring_span)];
    let peer_base1 = cur_l * stride_bh + b * uni.hid_dim + peer_p1 * ds;
    let peer_base2 = cur_l * stride_bh + b * uni.hid_dim + peer_p2 * ds;

    let self_v = state_all[in_slot_base + i];
    let anchor_v = state_all[anchor_slot_off + i];
    let peer_v = (state_all[peer_base1 + i] * 5 - state_all[peer_base2 + i] * 3) >> 5u;
    let delta = golden_act_i32((${isG32 ? '(dot + (dot_lo >> 8u)) >> 13u' : `dot >> ${isG8 ? '(9u + qs)' : isG16 ? '11u' : '9u'}`}) + peer_v);
    let next_v = select(
      clamp((anchor_v * 8 + self_v * 4 + delta * 4) >> 4u, -34, 233),
      clamp((self_v * 8 + delta * 8) >> 4u, -34, 233),
      cur_l == 0u
    );
    state_all[out_slot_off + i] = next_v;
    if (abs(next_v - self_v) > 1) {
      atomicStore(&sh_wg_moved, 1u);
    }
  }
  workgroupBarrier();
  if (lx == 0u && ly == 0u && atomicLoad(&sh_wg_moved) != 0u) {
    atomicAdd(&loop_conv_counts[cur_l & 7u], 1u);
  }
}

// --- KERNEL 1C: 16x16 Shared-SRAM Batch-Tiled Fused Self+Cross GEMM 2-Stage Decoder (0 Bank Conflicts!) ---
@compute @workgroup_size(16, 16)
fn kernel_dec_loop_gemm_16x16(
  @builtin(local_invocation_id) lid: vec3<u32>,
  @builtin(workgroup_id) wid: vec3<u32>
) {
  let lx = lid.x;
  let ly = lid.y;
  let slot_z = wid.z;
  let active_p = arrayLength(&active_stream_ids_ro);
  let valid_slot = slot_z < active_p;
  let p = active_stream_ids_ro[min(slot_z, active_p - 1u)];
  let ds = uni.stream_dim;
  let i = wid.x * 16u + lx;
  let b = wid.y * 16u + ly;
  let cur_l = uni.loop_ctrl & 15u;
  let enc_loops = (uni.loop_ctrl >> 4u) & 15u;
  let stride_bh = uni.batch_size * uni.hid_dim;
  let w_stride = ${isG8 ? 'ds >> 2u' : isG32 ? 'ds' : 'ds >> 1u'};
  let num_tiles = (ds + 31u) / 32u;
  ${isG8 ? 'let qs = gloat8_qshift(); let lut_tid = ly * 16u + lx; sh_g8_lut[lut_tid] = uni.gloat_lut[lut_tid >> 2u][lut_tid & 3u]; let bsh = (lx & 1u) << 4u;'
    : isG16 ? 'let lut_tid = ly * 16u + lx; sh_g16_mant[lut_tid] = uni.gloat_lut[lut_tid >> 2u][lut_tid & 3u];'
    : isG32 ? 'let lut_tid = ly * 16u + lx; sh_g32_mant[lut_tid] = uni.gloat_lut[lut_tid >> 2u][lut_tid & 3u];' : ''}
  if (lx == 0u && ly == 0u) { atomicStore(&sh_wg_moved, 0u); }
  workgroupBarrier();

  let has_b = valid_slot && (b < uni.batch_size);
  let has_i = valid_slot && (i < ds);
  let p_off = p * ds;
  let w_row = wid.x * 16u + ly;
  let has_w_row = valid_slot && (w_row < ds);
  let dec_in_off = cur_l * stride_bh + b * uni.hid_dim + p_off;
  let enc_top_off = enc_loops * stride_bh + b * uni.hid_dim + p_off;
  let p_w_off = p * ds * w_stride;
  let w_base = p_w_off + w_row * w_stride;

  var self_dot: i32 = select(0, b_loop[p_off + i] << ${isG8 ? '(7u + qs)' : isG16 ? '9u' : isG32 ? '11u' : '7u'}, has_i);
  var cross_dot: i32 = 0;
  ${isG32 ? 'var self_lo: i32 = 0; var cross_lo: i32 = 0;' : ''}

  for (var t: u32 = 0u; t < num_tiles; t = t + 1u) {
    let k_col = t * 32u + (lx << 1u);
    if (has_b && (k_col + 1u) < ds) {
      sh_gemm_x[ly * 32u + (lx << 1u)] = state_all[dec_in_off + k_col];
      sh_gemm_x[ly * 32u + (lx << 1u) + 1u] = state_all[dec_in_off + k_col + 1u];
      sh_gemm_x2[ly * 32u + (lx << 1u)] = enc_state_all[enc_top_off + k_col];
      sh_gemm_x2[ly * 32u + (lx << 1u) + 1u] = enc_state_all[enc_top_off + k_col + 1u];
    } else {
      sh_gemm_x[ly * 32u + (lx << 1u)] = 0; sh_gemm_x[ly * 32u + (lx << 1u) + 1u] = 0;
      sh_gemm_x2[ly * 32u + (lx << 1u)] = 0; sh_gemm_x2[ly * 32u + (lx << 1u) + 1u] = 0;
    }
    ${isG8 ? `
    let kq = t * 8u + (lx >> 1u);
    if (has_w_row && kq < w_stride) {
      let pw_s = w_loop_packed[w_base + kq];
      let pw_c = w_cross_packed[w_base + kq];
      sh_gemm_w[ly * 33u + (lx << 1u)] = sh_g8_lut[(pw_s >> bsh) & 255u];
      sh_gemm_w[ly * 33u + (lx << 1u) + 1u] = sh_g8_lut[(pw_s >> (bsh + 8u)) & 255u];
      sh_gemm_w2[ly * 33u + (lx << 1u)] = sh_g8_lut[(pw_c >> bsh) & 255u];
      sh_gemm_w2[ly * 33u + (lx << 1u) + 1u] = sh_g8_lut[(pw_c >> (bsh + 8u)) & 255u];
    } else {
      sh_gemm_w[ly * 33u + (lx << 1u)] = 0; sh_gemm_w[ly * 33u + (lx << 1u) + 1u] = 0;
      sh_gemm_w2[ly * 33u + (lx << 1u)] = 0; sh_gemm_w2[ly * 33u + (lx << 1u) + 1u] = 0;
    }` : isG32 ? `
    if (has_w_row && (k_col + 1u) < w_stride) {
      sh_gemm_w[ly * 33u + (lx << 1u)] = decode_g32_sram(bitcast<i32>(w_loop_packed[w_base + k_col]));
      sh_gemm_w[ly * 33u + (lx << 1u) + 1u] = decode_g32_sram(bitcast<i32>(w_loop_packed[w_base + k_col + 1u]));
      sh_gemm_w2[ly * 33u + (lx << 1u)] = decode_g32_sram(bitcast<i32>(w_cross_packed[w_base + k_col]));
      sh_gemm_w2[ly * 33u + (lx << 1u) + 1u] = decode_g32_sram(bitcast<i32>(w_cross_packed[w_base + k_col + 1u]));
    } else {
      sh_gemm_w[ly * 33u + (lx << 1u)] = 0; sh_gemm_w[ly * 33u + (lx << 1u) + 1u] = 0;
      sh_gemm_w2[ly * 33u + (lx << 1u)] = 0; sh_gemm_w2[ly * 33u + (lx << 1u) + 1u] = 0;
    }` : `
    let kp = t * 16u + lx;
    if (has_w_row && kp < w_stride) {
      let pw_s = w_loop_packed[w_base + kp];
      let pw_c = w_cross_packed[w_base + kp];
      sh_gemm_w[ly * 33u + (lx << 1u)] = ${isG16 ? 'decode_g16_sram(unpack_lo_i16(pw_s))' : 'unpack_lo_i16(pw_s)'};
      sh_gemm_w[ly * 33u + (lx << 1u) + 1u] = ${isG16 ? 'decode_g16_sram(unpack_hi_i16(pw_s))' : 'unpack_hi_i16(pw_s)'};
      sh_gemm_w2[ly * 33u + (lx << 1u)] = ${isG16 ? 'decode_g16_sram(unpack_lo_i16(pw_c))' : 'unpack_lo_i16(pw_c)'};
      sh_gemm_w2[ly * 33u + (lx << 1u) + 1u] = ${isG16 ? 'decode_g16_sram(unpack_hi_i16(pw_c))' : 'unpack_hi_i16(pw_c)'};
    } else {
      sh_gemm_w[ly * 33u + (lx << 1u)] = 0; sh_gemm_w[ly * 33u + (lx << 1u) + 1u] = 0;
      sh_gemm_w2[ly * 33u + (lx << 1u)] = 0; sh_gemm_w2[ly * 33u + (lx << 1u) + 1u] = 0;
    }`}
    workgroupBarrier();

    let xb = ly * 32u;
    let wb = lx * 33u;
    ${isG16 ? `var s_t: i32 = 0; var c_t: i32 = 0; for (var k: u32 = 0u; k < 32u; k = k + 1u) { s_t = s_t + sh_gemm_x[xb + k] * sh_gemm_w[wb + k]; c_t = c_t + sh_gemm_x2[xb + k] * sh_gemm_w2[wb + k]; } self_dot = self_dot + (s_t / 16); cross_dot = cross_dot + (c_t / 16);`
      : isG32 ? `var sh_t: i32 = 0; var sl_t: i32 = 0; var ch_t: i32 = 0; var cl_t: i32 = 0; for (var k: u32 = 0u; k < 32u; k = k + 1u) { let x1 = sh_gemm_x[xb + k]; let w1 = sh_gemm_w[wb + k]; let w1h = w1 >> 6u; sh_t = sh_t + x1 * w1h; sl_t = sl_t + x1 * (w1 - (w1h << 6u)); let x2 = sh_gemm_x2[xb + k]; let w2 = sh_gemm_w2[wb + k]; let w2h = w2 >> 6u; ch_t = ch_t + x2 * w2h; cl_t = cl_t + x2 * (w2 - (w2h << 6u)); } self_dot = self_dot + (sh_t >> 2u); self_lo = self_lo + sl_t; cross_dot = cross_dot + (ch_t >> 2u); cross_lo = cross_lo + cl_t;`
      : `for (var k: u32 = 0u; k < 32u; k = k + 1u) { self_dot = self_dot + sh_gemm_x[xb + k] * sh_gemm_w[wb + k]; cross_dot = cross_dot + sh_gemm_x2[xb + k] * sh_gemm_w2[wb + k]; }`}
    workgroupBarrier();
  }

  if (has_b && has_i) {
    let dec_out_off = (cur_l + 1u) * stride_bh + b * uni.hid_dim + p_off;
    let dec_anchor_off = select(b * uni.hid_dim + p_off, stride_bh + b * uni.hid_dim + p_off, cur_l > 0u);
    let ring_wd = min(8u, active_p);
    let ring_bd = (slot_z / ring_wd) * ring_wd;
    let ring_spand = max(1u, min(ring_wd, active_p - ring_bd));
    let peer_p1 = active_stream_ids_ro[ring_bd + ((slot_z - ring_bd + 3u) % ring_spand)];
    let peer_p2 = active_stream_ids_ro[ring_bd + ((slot_z - ring_bd + 6u) % ring_spand)];
    let peer_off1 = cur_l * stride_bh + b * uni.hid_dim + peer_p1 * ds;
    let peer_off2 = cur_l * stride_bh + b * uni.hid_dim + peer_p2 * ds;

    let self_v = state_all[dec_in_off + i];
    let anchor_v = state_all[dec_anchor_off + i];
    let enc_top_v = enc_state_all[enc_top_off + i];
    let peer_v = (state_all[peer_off1 + i] * 5 - state_all[peer_off2 + i] * 3) >> 5u;
    let delta = golden_act_i32((${isG32 ? '((self_dot + (self_lo >> 8u)) + (cross_dot + (cross_lo >> 8u))) >> 13u' : `(self_dot + cross_dot) >> ${isG8 ? '(9u + qs)' : isG16 ? '11u' : '9u'}`}) + peer_v);
    let next_v = select(
      clamp((anchor_v * 6 + enc_top_v * 4 + self_v * 2 + delta * 4) >> 4u, -34, 233),
      clamp((self_v * 6 + enc_top_v * 4 + delta * 6) >> 4u, -34, 233),
      cur_l == 0u
    );
    state_all[dec_out_off + i] = next_v;
    if (abs(next_v - self_v) > 1) {
      atomicStore(&sh_wg_moved, 1u);
    }
  }
  workgroupBarrier();
  if (lx == 0u && ly == 0u && atomicLoad(&sh_wg_moved) != 0u) {
    atomicAdd(&loop_conv_counts[8u + (cur_l & 7u)], 1u);
  }
}

@group(0) @binding(29) var<storage, read_write> cross_proj_rw: array<i32>; // [B * H] pre-projected W_cross * enc_top!
@group(0) @binding(30) var<storage, read> cross_proj_ro: array<i32>;       // [B * H] read-only cross_proj inside decoder loops!

// --- KERNEL 1C_PREPROJ: Pre-compute W_cross * enc_top ONCE before all decoder loops! ---
@compute @workgroup_size(16, 16)
fn kernel_preproj_cross_gemm_16x16(
  @builtin(local_invocation_id) lid: vec3<u32>,
  @builtin(workgroup_id) wid: vec3<u32>
) {
  let lx = lid.x;
  let ly = lid.y;
  let slot_z = wid.z;
  let active_p = arrayLength(&active_stream_ids_ro);
  let valid_slot = slot_z < active_p;
  let p = active_stream_ids_ro[min(slot_z, active_p - 1u)];
  let ds = uni.stream_dim;
  let i = wid.x * 16u + lx;
  let b = wid.y * 16u + ly;
  let enc_loops = (uni.loop_ctrl >> 4u) & 15u;
  let stride_bh = uni.batch_size * uni.hid_dim;
  let w_stride = ${isG8 ? 'ds >> 2u' : isG32 ? 'ds' : 'ds >> 1u'};
  let num_tiles = (ds + 31u) / 32u;
  ${isG8 ? 'let lut_tid = ly * 16u + lx; sh_g8_lut[lut_tid] = uni.gloat_lut[lut_tid >> 2u][lut_tid & 3u]; workgroupBarrier(); let bsh = (lx & 1u) << 4u;'
    : isG16 ? 'let lut_tid = ly * 16u + lx; sh_g16_mant[lut_tid] = uni.gloat_lut[lut_tid >> 2u][lut_tid & 3u]; workgroupBarrier();'
    : isG32 ? 'let lut_tid = ly * 16u + lx; sh_g32_mant[lut_tid] = uni.gloat_lut[lut_tid >> 2u][lut_tid & 3u]; workgroupBarrier();' : ''}

  let has_b = valid_slot && (b < uni.batch_size);
  let has_i = valid_slot && (i < ds);
  let p_off = p * ds;
  let w_row = wid.x * 16u + ly;
  let has_w_row = valid_slot && (w_row < ds);
  let enc_top_off = enc_loops * stride_bh + b * uni.hid_dim + p_off;
  let w_base = p * ds * w_stride + w_row * w_stride;

  var cross_dot: i32 = 0;
  ${isG32 ? 'var cross_lo: i32 = 0;' : ''}

  for (var t: u32 = 0u; t < num_tiles; t = t + 1u) {
    let k_col = t * 32u + (lx << 1u);
    if (has_b && (k_col + 1u) < ds) {
      sh_gemm_x[ly * 32u + (lx << 1u)] = enc_state_all[enc_top_off + k_col];
      sh_gemm_x[ly * 32u + (lx << 1u) + 1u] = enc_state_all[enc_top_off + k_col + 1u];
    } else {
      sh_gemm_x[ly * 32u + (lx << 1u)] = 0; sh_gemm_x[ly * 32u + (lx << 1u) + 1u] = 0;
    }
    ${isG8 ? `
    let kq = t * 8u + (lx >> 1u);
    if (has_w_row && kq < w_stride) {
      let pw_c = w_cross_packed[w_base + kq];
      sh_gemm_w[ly * 33u + (lx << 1u)] = sh_g8_lut[(pw_c >> bsh) & 255u];
      sh_gemm_w[ly * 33u + (lx << 1u) + 1u] = sh_g8_lut[(pw_c >> (bsh + 8u)) & 255u];
    } else {
      sh_gemm_w[ly * 33u + (lx << 1u)] = 0; sh_gemm_w[ly * 33u + (lx << 1u) + 1u] = 0;
    }` : isG32 ? `
    if (has_w_row && (k_col + 1u) < w_stride) {
      sh_gemm_w[ly * 33u + (lx << 1u)] = decode_g32_sram(bitcast<i32>(w_cross_packed[w_base + k_col]));
      sh_gemm_w[ly * 33u + (lx << 1u) + 1u] = decode_g32_sram(bitcast<i32>(w_cross_packed[w_base + k_col + 1u]));
    } else {
      sh_gemm_w[ly * 33u + (lx << 1u)] = 0; sh_gemm_w[ly * 33u + (lx << 1u) + 1u] = 0;
    }` : `
    let kp = t * 16u + lx;
    if (has_w_row && kp < w_stride) {
      let pw_c = w_cross_packed[w_base + kp];
      sh_gemm_w[ly * 33u + (lx << 1u)] = ${isG16 ? 'decode_g16_sram(unpack_lo_i16(pw_c))' : 'unpack_lo_i16(pw_c)'};
      sh_gemm_w[ly * 33u + (lx << 1u) + 1u] = ${isG16 ? 'decode_g16_sram(unpack_hi_i16(pw_c))' : 'unpack_hi_i16(pw_c)'};
    } else {
      sh_gemm_w[ly * 33u + (lx << 1u)] = 0; sh_gemm_w[ly * 33u + (lx << 1u) + 1u] = 0;
    }`}
    workgroupBarrier();

    let xb = ly * 32u;
    let wb = lx * 33u;
    ${isG16 ? `var c_t: i32 = 0; for (var k: u32 = 0u; k < 32u; k = k + 1u) { c_t = c_t + sh_gemm_x[xb + k] * sh_gemm_w[wb + k]; } cross_dot = cross_dot + (c_t / 16);`
      : isG32 ? `var ch_t: i32 = 0; var cl_t: i32 = 0; for (var k: u32 = 0u; k < 32u; k = k + 1u) { let xv = sh_gemm_x[xb + k]; let wv = sh_gemm_w[wb + k]; let wh = wv >> 6u; ch_t = ch_t + xv * wh; cl_t = cl_t + xv * (wv - (wh << 6u)); } cross_dot = cross_dot + (ch_t >> 2u); cross_lo = cross_lo + cl_t;`
      : `for (var k: u32 = 0u; k < 32u; k = k + 1u) { cross_dot = cross_dot + sh_gemm_x[xb + k] * sh_gemm_w[wb + k]; }`}
    workgroupBarrier();
  }

  if (has_b && has_i) {
    cross_proj_rw[b * uni.hid_dim + p_off + i] = ${isG32 ? 'cross_dot + (cross_lo >> 8u)' : 'cross_dot'};
  }
}

// --- KERNEL 1C_FAST: 1-GEMM Decoder Loop Reading Pre-Projected cross_proj_ro (2x faster & 0.5x SRAM!) ---
@compute @workgroup_size(16, 16)
fn kernel_dec_loop_preproj_gemm_16x16(
  @builtin(local_invocation_id) lid: vec3<u32>,
  @builtin(workgroup_id) wid: vec3<u32>
) {
  let lx = lid.x;
  let ly = lid.y;
  let slot_z = wid.z;
  let active_p = arrayLength(&active_stream_ids_ro);
  let valid_slot = slot_z < active_p;
  let p = active_stream_ids_ro[min(slot_z, active_p - 1u)];
  let ds = uni.stream_dim;
  let i = wid.x * 16u + lx;
  let b = wid.y * 16u + ly;
  let cur_l = uni.loop_ctrl & 15u;
  let enc_loops = (uni.loop_ctrl >> 4u) & 15u;
  let stride_bh = uni.batch_size * uni.hid_dim;
  let w_stride = ${isG8 ? 'ds >> 2u' : isG32 ? 'ds' : 'ds >> 1u'};
  let num_tiles = (ds + 31u) / 32u;
  ${isG8 ? 'let qs = gloat8_qshift(); let lut_tid = ly * 16u + lx; sh_g8_lut[lut_tid] = uni.gloat_lut[lut_tid >> 2u][lut_tid & 3u]; let bsh = (lx & 1u) << 4u;'
    : isG16 ? 'let lut_tid = ly * 16u + lx; sh_g16_mant[lut_tid] = uni.gloat_lut[lut_tid >> 2u][lut_tid & 3u];'
    : isG32 ? 'let lut_tid = ly * 16u + lx; sh_g32_mant[lut_tid] = uni.gloat_lut[lut_tid >> 2u][lut_tid & 3u];' : ''}
  if (lx == 0u && ly == 0u) { atomicStore(&sh_wg_moved, 0u); }
  workgroupBarrier();

  let has_b = valid_slot && (b < uni.batch_size);
  let has_i = valid_slot && (i < ds);
  let p_off = p * ds;
  let w_row = wid.x * 16u + ly;
  let has_w_row = valid_slot && (w_row < ds);
  let dec_in_off = cur_l * stride_bh + b * uni.hid_dim + p_off;
  let enc_top_off = enc_loops * stride_bh + b * uni.hid_dim + p_off;
  let w_base = p * ds * w_stride + w_row * w_stride;

  var self_dot: i32 = select(0, b_loop[p_off + i] << ${isG8 ? '(7u + qs)' : isG16 ? '9u' : isG32 ? '11u' : '7u'}, has_i);
  ${isG32 ? 'var self_lo: i32 = 0;' : ''}

  for (var t: u32 = 0u; t < num_tiles; t = t + 1u) {
    let k_col = t * 32u + (lx << 1u);
    if (has_b && (k_col + 1u) < ds) {
      sh_gemm_x[ly * 32u + (lx << 1u)] = state_all[dec_in_off + k_col];
      sh_gemm_x[ly * 32u + (lx << 1u) + 1u] = state_all[dec_in_off + k_col + 1u];
    } else {
      sh_gemm_x[ly * 32u + (lx << 1u)] = 0; sh_gemm_x[ly * 32u + (lx << 1u) + 1u] = 0;
    }
    ${isG8 ? `
    let kq = t * 8u + (lx >> 1u);
    if (has_w_row && kq < w_stride) {
      let pw_s = w_loop_packed[w_base + kq];
      sh_gemm_w[ly * 33u + (lx << 1u)] = sh_g8_lut[(pw_s >> bsh) & 255u];
      sh_gemm_w[ly * 33u + (lx << 1u) + 1u] = sh_g8_lut[(pw_s >> (bsh + 8u)) & 255u];
    } else {
      sh_gemm_w[ly * 33u + (lx << 1u)] = 0; sh_gemm_w[ly * 33u + (lx << 1u) + 1u] = 0;
    }` : isG32 ? `
    if (has_w_row && (k_col + 1u) < w_stride) {
      sh_gemm_w[ly * 33u + (lx << 1u)] = decode_g32_sram(bitcast<i32>(w_loop_packed[w_base + k_col]));
      sh_gemm_w[ly * 33u + (lx << 1u) + 1u] = decode_g32_sram(bitcast<i32>(w_loop_packed[w_base + k_col + 1u]));
    } else {
      sh_gemm_w[ly * 33u + (lx << 1u)] = 0; sh_gemm_w[ly * 33u + (lx << 1u) + 1u] = 0;
    }` : `
    let kp = t * 16u + lx;
    if (has_w_row && kp < w_stride) {
      let pw_s = w_loop_packed[w_base + kp];
      sh_gemm_w[ly * 33u + (lx << 1u)] = ${isG16 ? 'decode_g16_sram(unpack_lo_i16(pw_s))' : 'unpack_lo_i16(pw_s)'};
      sh_gemm_w[ly * 33u + (lx << 1u) + 1u] = ${isG16 ? 'decode_g16_sram(unpack_hi_i16(pw_s))' : 'unpack_hi_i16(pw_s)'};
    } else {
      sh_gemm_w[ly * 33u + (lx << 1u)] = 0; sh_gemm_w[ly * 33u + (lx << 1u) + 1u] = 0;
    }`}
    workgroupBarrier();

    let xb = ly * 32u;
    let wb = lx * 33u;
    ${isG16 ? `var s_t: i32 = 0; for (var k: u32 = 0u; k < 32u; k = k + 1u) { s_t = s_t + sh_gemm_x[xb + k] * sh_gemm_w[wb + k]; } self_dot = self_dot + (s_t / 16);`
      : isG32 ? `var sh_t: i32 = 0; var sl_t: i32 = 0; for (var k: u32 = 0u; k < 32u; k = k + 1u) { let xv = sh_gemm_x[xb + k]; let wv = sh_gemm_w[wb + k]; let wh = wv >> 6u; sh_t = sh_t + xv * wh; sl_t = sl_t + xv * (wv - (wh << 6u)); } self_dot = self_dot + (sh_t >> 2u); self_lo = self_lo + sl_t;`
      : `for (var k: u32 = 0u; k < 32u; k = k + 1u) { self_dot = self_dot + sh_gemm_x[xb + k] * sh_gemm_w[wb + k]; }`}
    workgroupBarrier();
  }

  if (has_b && has_i) {
    let dec_out_off = (cur_l + 1u) * stride_bh + b * uni.hid_dim + p_off;
    let dec_anchor_off = select(b * uni.hid_dim + p_off, stride_bh + b * uni.hid_dim + p_off, cur_l > 0u);
    let ring_wd = min(8u, active_p);
    let ring_bd = (slot_z / ring_wd) * ring_wd;
    let ring_spand = max(1u, min(ring_wd, active_p - ring_bd));
    let peer_p1 = active_stream_ids_ro[ring_bd + ((slot_z - ring_bd + 3u) % ring_spand)];
    let peer_p2 = active_stream_ids_ro[ring_bd + ((slot_z - ring_bd + 6u) % ring_spand)];
    let peer_off1 = cur_l * stride_bh + b * uni.hid_dim + peer_p1 * ds;
    let peer_off2 = cur_l * stride_bh + b * uni.hid_dim + peer_p2 * ds;

    let self_v = state_all[dec_in_off + i];
    let anchor_v = state_all[dec_anchor_off + i];
    let enc_top_v = enc_state_all[enc_top_off + i];
    let cross_dot = cross_proj_ro[b * uni.hid_dim + p_off + i];
    let peer_v = (state_all[peer_off1 + i] * 5 - state_all[peer_off2 + i] * 3) >> 5u;
    let delta = golden_act_i32((${isG32 ? '((self_dot + (self_lo >> 8u)) + cross_dot) >> 13u' : `(self_dot + cross_dot) >> ${isG8 ? '(9u + qs)' : isG16 ? '11u' : '9u'}`}) + peer_v);
    let next_v = select(
      clamp((anchor_v * 6 + enc_top_v * 4 + self_v * 2 + delta * 4) >> 4u, -34, 233),
      clamp((self_v * 6 + enc_top_v * 4 + delta * 6) >> 4u, -34, 233),
      cur_l == 0u
    );
    state_all[dec_out_off + i] = next_v;
    if (abs(next_v - self_v) > 1) {
      atomicStore(&sh_wg_moved, 1u);
    }
  }
  workgroupBarrier();
  if (lx == 0u && ly == 0u && atomicLoad(&sh_wg_moved) != 0u) {
    atomicAdd(&loop_conv_counts[8u + (cur_l & 7u)], 1u);
  }
}

@group(0) @binding(31) var<storage, read> w_fwht_ro: array<i32>; // [H = P * Ds] pure-integer spectral gains in [-42, 42]
var<workgroup> sh_fwht_x: array<i32, 128>;

fn fwht_pow2_u32(n: u32) -> u32 {
  if (n >= 128u) { return 128u; }
  if (n >= 64u) { return 64u; }
  if (n >= 32u) { return 32u; }
  if (n >= 16u) { return 16u; }
  if (n >= 8u) { return 8u; }
  return 4u;
}

// --- KERNEL 1D_FWHT: Pure-Integer P-Point FWHT Cross-Stream Monarch Mixing Hop (0 floats, 2 storage buffers!) ---
@compute @workgroup_size(128, 1, 1)
fn kernel_fwht_stream_mix(
  @builtin(local_invocation_id) lid: vec3<u32>,
  @builtin(workgroup_id) wid: vec3<u32>
) {
  let tid = lid.x;
  let active_p = arrayLength(&active_stream_ids_ro);
  let p_pow = fwht_pow2_u32(active_p);
  let lanes_per_wg = 128u / p_pow;
  let lane = tid / p_pow;
  let p_slot = tid - lane * p_pow;
  let real_p = active_stream_ids_ro[min(p_slot, active_p - 1u)];
  let ds = uni.stream_dim;
  let i = wid.x * lanes_per_wg + lane;
  let b = wid.y;
  let cur_l = uni.loop_ctrl & 15u;
  let stride_bh = uni.batch_size * uni.hid_dim;
  let has_bi = (b < uni.batch_size) && (i < ds) && (p_slot < active_p);
  let out_slot_off = (cur_l + 1u) * stride_bh + b * uni.hid_dim + real_p * ds + i;

  let x_orig = select(0, state_all[out_slot_off], has_bi);
  sh_fwht_x[tid] = x_orig;
  workgroupBarrier();

  // Forward p_pow-point FWHT across active streams (pure integer add/sub!)
  var step_h: u32 = 1u;
  loop {
    if (step_h >= p_pow) { break; }
    let partner_tid = lane * p_pow + (p_slot ^ step_h);
    let va = sh_fwht_x[tid];
    let vb = sh_fwht_x[partner_tid];
    let v_next = select(vb - va, va + vb, (p_slot & step_h) == 0u);
    workgroupBarrier();
    sh_fwht_x[tid] = v_next;
    workgroupBarrier();
    step_h = step_h << 1u;
  }

  // Learned diagonal frequency-domain spectral modulation
  let w_f = select(0, clamp(w_fwht_ro[real_p * ds + i], -42, 42), has_bi);
  sh_fwht_x[tid] = sh_fwht_x[tid] * w_f;
  workgroupBarrier();

  // Inverse p_pow-point FWHT across active streams (self-adjoint!)
  step_h = 1u;
  loop {
    if (step_h >= p_pow) { break; }
    let partner_tid = lane * p_pow + (p_slot ^ step_h);
    let va = sh_fwht_x[tid];
    let vb = sh_fwht_x[partner_tid];
    let v_next = select(vb - va, va + vb, (p_slot & step_h) == 0u);
    workgroupBarrier();
    sh_fwht_x[tid] = v_next;
    workgroupBarrier();
    step_h = step_h << 1u;
  }

  if (has_bi) {
    let div_fwht = i32(p_pow << 8u);
    let mix_delta = clamp(sh_fwht_x[tid] / div_fwht, -48, 48);
    state_all[out_slot_off] = clamp(x_orig + mix_delta, -34, 233);
  }
}

// --- KERNEL 2A_1: 16x16 Fused 4-Band Walsh-Hadamard GEMM Target-Tile Synthesizer (0 Bank Conflicts!) ---
@group(0) @binding(9) var<storage, read> w_tile_proj_packed: array<u32>;
@group(0) @binding(10) var<storage, read> b_tile_proj: array<i32>;
@group(0) @binding(11) var<storage, read_write> z_hat_tiles: array<i32>;

@compute @workgroup_size(16, 16)
fn kernel_tile_proj_gemm_16x16(
  @builtin(local_invocation_id) lid: vec3<u32>,
  @builtin(workgroup_id) wid: vec3<u32>
) {
  let lx = lid.x;
  let ly = lid.y;
  let b = wid.y * 16u + ly;
  let m = wid.x * 16u + lx;
  let tile_d = uni.tile_dim;
  let macro_slots = max(1u, (uni.loop_ctrl >> 12u) & 15u);
  let enc_loops = (uni.loop_ctrl >> 4u) & 15u;
  let dec_loops = (uni.loop_ctrl >> 8u) & 15u;
  let stride_bh = uni.batch_size * uni.hid_dim;
  let w_stride = ${isG8 ? 'uni.hid_dim >> 2u' : isG32 ? 'uni.hid_dim' : 'uni.hid_dim >> 1u'};
  let active_p = arrayLength(&active_stream_ids_ro);
  let tiles_per_stream = max(1u, uni.stream_dim / 32u);
  let num_tiles = active_p * tiles_per_stream;
  ${isG8 ? 'let qs = gloat8_qshift(); let lut_tid = ly * 16u + lx; sh_g8_lut[lut_tid] = uni.gloat_lut[lut_tid >> 2u][lut_tid & 3u]; workgroupBarrier(); let bsh = (lx & 1u) << 4u;'
    : isG16 ? 'let lut_tid = ly * 16u + lx; sh_g16_mant[lut_tid] = uni.gloat_lut[lut_tid >> 2u][lut_tid & 3u]; workgroupBarrier();'
    : isG32 ? 'let lut_tid = ly * 16u + lx; sh_g32_mant[lut_tid] = uni.gloat_lut[lut_tid >> 2u][lut_tid & 3u]; workgroupBarrier();' : ''}

  let has_b = b < uni.batch_size;
  let w_row = wid.x * 16u + ly;
  let has_w_row = w_row < tile_d;
  let enc_base = enc_loops * stride_bh + b * uni.hid_dim;
  let dec_base = dec_loops * stride_bh + b * uni.hid_dim;
  let w_base = w_row * w_stride;

  var acc0: i32 = 0;
  var acc1: i32 = 0;
  var acc2: i32 = 0;
  var acc3: i32 = 0;
  ${isG32 ? 'var acc0_lo: i32 = 0; var acc1_lo: i32 = 0; var acc2_lo: i32 = 0; var acc3_lo: i32 = 0;' : ''}

  for (var t: u32 = 0u; t < num_tiles; t = t + 1u) {
    let slot_p = t / tiles_per_stream;
    let loc_t = t - slot_p * tiles_per_stream;
    let real_p = active_stream_ids_ro[slot_p];
    let h_tile_base = real_p * uni.stream_dim + loc_t * 32u;
    let h0 = h_tile_base + (lx << 1u);
    if (has_b && (h0 + 1u) < uni.hid_dim) {
      sh_gemm_x[ly * 32u + (lx << 1u)] = (state_all[dec_base + h0] * 13 + enc_state_all[enc_base + h0] * 6) >> 4u;
      sh_gemm_x[ly * 32u + (lx << 1u) + 1u] = (state_all[dec_base + h0 + 1u] * 13 + enc_state_all[enc_base + h0 + 1u] * 6) >> 4u;
    } else {
      sh_gemm_x[ly * 32u + (lx << 1u)] = 0;
      sh_gemm_x[ly * 32u + (lx << 1u) + 1u] = 0;
    }
    ${isG8 ? `
    let kq = (h_tile_base >> 2u) + (lx >> 1u);
    if (has_w_row && kq < w_stride) {
      let pw = w_tile_proj_packed[w_base + kq];
      sh_gemm_w[ly * 33u + (lx << 1u)] = sh_g8_lut[(pw >> bsh) & 255u];
      sh_gemm_w[ly * 33u + (lx << 1u) + 1u] = sh_g8_lut[(pw >> (bsh + 8u)) & 255u];
    } else {
      sh_gemm_w[ly * 33u + (lx << 1u)] = 0; sh_gemm_w[ly * 33u + (lx << 1u) + 1u] = 0;
    }` : isG32 ? `
    if (has_w_row && (h0 + 1u) < w_stride) {
      sh_gemm_w[ly * 33u + (lx << 1u)] = decode_g32_sram(bitcast<i32>(w_tile_proj_packed[w_base + h0]));
      sh_gemm_w[ly * 33u + (lx << 1u) + 1u] = decode_g32_sram(bitcast<i32>(w_tile_proj_packed[w_base + h0 + 1u]));
    } else {
      sh_gemm_w[ly * 33u + (lx << 1u)] = 0; sh_gemm_w[ly * 33u + (lx << 1u) + 1u] = 0;
    }` : `
    let kp = (h_tile_base >> 1u) + lx;
    if (has_w_row && kp < w_stride) {
      let pw = w_tile_proj_packed[w_base + kp];
      sh_gemm_w[ly * 33u + (lx << 1u)] = ${isG16 ? 'decode_g16_sram(unpack_lo_i16(pw))' : 'unpack_lo_i16(pw)'};
      sh_gemm_w[ly * 33u + (lx << 1u) + 1u] = ${isG16 ? 'decode_g16_sram(unpack_hi_i16(pw))' : 'unpack_hi_i16(pw)'};
    } else {
      sh_gemm_w[ly * 33u + (lx << 1u)] = 0; sh_gemm_w[ly * 33u + (lx << 1u) + 1u] = 0;
    }`}
    workgroupBarrier();

    let xb = ly * 32u;
    let wb = lx * 33u;
    ${isG32 ? `var t_hi: i32 = 0; var t_lo: i32 = 0;
    for (var k: u32 = 0u; k < 32u; k = k + 1u) {
      let xv = sh_gemm_x[xb + k]; let wv = sh_gemm_w[wb + k]; let wh = wv >> 6u;
      t_hi = t_hi + xv * wh; t_lo = t_lo + xv * (wv - (wh << 6u));
    }
    let dt_add = t_hi >> 2u;
    if (macro_slots == 1u) {
      acc0 = acc0 + dt_add; acc0_lo = acc0_lo + t_lo;
    } else {
      let q_band = real_p & 3u;
      if (q_band == 0u) { acc0 = acc0 + dt_add; acc0_lo = acc0_lo + t_lo; }
      else if (q_band == 1u) { acc1 = acc1 + dt_add; acc1_lo = acc1_lo + t_lo; }
      else if (q_band == 2u) { acc2 = acc2 + dt_add; acc2_lo = acc2_lo + t_lo; }
      else { acc3 = acc3 + dt_add; acc3_lo = acc3_lo + t_lo; }
    }` : `var dot_t: i32 = 0;
    for (var k: u32 = 0u; k < 32u; k = k + 1u) {
      dot_t = dot_t + sh_gemm_x[xb + k] * sh_gemm_w[wb + k];
    }
    let dt_add = ${isG16 ? 'dot_t / 16' : 'dot_t'};
    if (macro_slots == 1u) {
      acc0 = acc0 + dt_add;
    } else {
      let q_band = real_p & 3u;
      if (q_band == 0u) { acc0 = acc0 + dt_add; }
      else if (q_band == 1u) { acc1 = acc1 + dt_add; }
      else if (q_band == 2u) { acc2 = acc2 + dt_add; }
      else { acc3 = acc3 + dt_add; }
    }`}
    workgroupBarrier();
  }

  if (has_b && m < tile_d) {
    ${isG32 ? 'acc0 = acc0 + (acc0_lo >> 8u); acc1 = acc1 + (acc1_lo >> 8u); acc2 = acc2 + (acc2_lo >> 8u); acc3 = acc3 + (acc3_lo >> 8u);' : ''}
    let sh_out = ${isG8 ? '(8u + qs)' : isG16 ? '10u' : isG32 ? '12u' : '8u'};
    let b_bias = b_tile_proj[m] << sh_out;
    if (macro_slots == 1u) {
      z_hat_tiles[b * tile_d + m] = clamp((b_bias + acc0) >> sh_out, -16384, 16384);
    } else {
      let bs1 = select(1, -1, (m & 1u) == 1u);
      let bs2 = select(1, -1, (m & 2u) == 2u);
      let bs3 = bs1 * bs2;
      let ob0 = (b * macro_slots) * tile_d + m;
      z_hat_tiles[ob0] = clamp((b_bias + (acc0 + acc1 + acc2 + acc3)) >> sh_out, -16384, 16384);
      if (macro_slots > 1u) { z_hat_tiles[ob0 + tile_d] = clamp((b_bias * bs1 + (acc0 - acc1 + acc2 - acc3)) >> sh_out, -16384, 16384); }
      if (macro_slots > 2u) { z_hat_tiles[ob0 + tile_d * 2u] = clamp((b_bias * bs2 + (acc0 + acc1 - acc2 - acc3)) >> sh_out, -16384, 16384); }
      if (macro_slots > 3u) { z_hat_tiles[ob0 + tile_d * 3u] = clamp((b_bias * bs3 + (acc0 - acc1 - acc2 + acc3)) >> sh_out, -16384, 16384); }
    }
  }
}

// --- KERNEL 2A_2: In-Place Pure-Integer Zero-Mean Spherical L1 Normalization of z_hat_tiles [B_out * M] ---
var<workgroup> sh_z_raw: array<i32, 640>;
var<workgroup> sh_red_acc: array<i32, 256>;

@compute @workgroup_size(256)
fn kernel_tile_norm(
  @builtin(local_invocation_id) lid: vec3<u32>,
  @builtin(workgroup_id) wid: vec3<u32>
) {
  let out_b = wid.y * 256u + wid.x;
  let lx = lid.x;
  let has_b = out_b < uni.batch_size;
  let tile_d = uni.tile_dim;
  let out_base = out_b * tile_d;

  let m0 = lx;
  let m1 = lx + 256u;
  let m2 = lx + 512u;

  var partial_sum: i32 = 0;
  if (m0 < tile_d) {
    let z0 = select(0, z_hat_tiles[out_base + m0], has_b);
    sh_z_raw[m0] = z0;
    partial_sum = partial_sum + z0;
  }
  if (m1 < tile_d) {
    let z1 = select(0, z_hat_tiles[out_base + m1], has_b);
    sh_z_raw[m1] = z1;
    partial_sum = partial_sum + z1;
  }
  if (m2 < tile_d) {
    let z2 = select(0, z_hat_tiles[out_base + m2], has_b);
    sh_z_raw[m2] = z2;
    partial_sum = partial_sum + z2;
  }
  sh_red_acc[lx] = partial_sum;
  workgroupBarrier();

  for (var s: u32 = 128u; s > 0u; s = s >> 1u) {
    if (lx < s) {
      sh_red_acc[lx] = sh_red_acc[lx] + sh_red_acc[lx + s];
    }
    workgroupBarrier();
  }
  let z_mean = sh_red_acc[0] / i32(tile_d);

  var partial_abs: i32 = 0;
  if (m0 < tile_d) { partial_abs = partial_abs + abs(sh_z_raw[m0] - z_mean); }
  if (m1 < tile_d) { partial_abs = partial_abs + abs(sh_z_raw[m1] - z_mean); }
  if (m2 < tile_d) { partial_abs = partial_abs + abs(sh_z_raw[m2] - z_mean); }
  sh_red_acc[lx] = partial_abs;
  workgroupBarrier();

  for (var s2: u32 = 128u; s2 > 0u; s2 = s2 >> 1u) {
    if (lx < s2) {
      sh_red_acc[lx] = sh_red_acc[lx] + sh_red_acc[lx + s2];
    }
    workgroupBarrier();
  }
  let denom_l1 = max(i32(tile_d) * 4, sh_red_acc[0]);
  let target_z_l1 = i32(tile_d) * 64;

  if (has_b) {
    if (m0 < tile_d) {
      let zc0 = sh_z_raw[m0] - z_mean;
      z_hat_tiles[out_base + m0] = clamp((zc0 * target_z_l1) / denom_l1, -377, 377);
    }
    if (m1 < tile_d) {
      let zc1 = sh_z_raw[m1] - z_mean;
      z_hat_tiles[out_base + m1] = clamp((zc1 * target_z_l1) / denom_l1, -377, 377);
    }
    if (m2 < tile_d) {
      let zc2 = sh_z_raw[m2] - z_mean;
      z_hat_tiles[out_base + m2] = clamp((zc2 * target_z_l1) / denom_l1, -377, 377);
    }
  }
}

// --- KERNEL 2A_3: Pure-Integer In-Loop Per-Stream Spherical L1 Norm (Zero-Float RMSNorm/LayerNorm Equivalent!) ---
// Centers each 640d stream state to mean=+16, L1=Ds*36, strictly inside [-32, +224] (never hitting dead -34/+233 rails!)
// so deep W_enc_in/W_dec_in/W_enc_loop/W_dec_loop/W_cross train at full LR without DC runaway.
@compute @workgroup_size(256)
fn kernel_stream_state_norm(
  @builtin(local_invocation_id) lid: vec3<u32>,
  @builtin(workgroup_id) wid: vec3<u32>
) {
  let slot_p = wid.x;
  let b = wid.y;
  let lx = lid.x;
  let active_p = arrayLength(&active_stream_ids_ro);
  let valid = (slot_p < active_p) && (b < uni.batch_size);
  let real_p = active_stream_ids_ro[min(slot_p, active_p - 1u)];
  let ds = uni.stream_dim;
  let cur_l = uni.loop_ctrl & 15u;
  let is_slot0 = ((uni.loop_ctrl >> 29u) & 1u) == 1u;
  let slot_idx = select(cur_l + 1u, 0u, is_slot0);
  let stride_bh = uni.batch_size * uni.hid_dim;
  let base_off = slot_idx * stride_bh + b * uni.hid_dim + real_p * ds;

  let d0 = lx;
  let d1 = lx + 256u;
  let d2 = lx + 512u;

  var p_sum: i32 = 0;
  if (d0 < ds) { let v0 = select(0, state_all[base_off + d0], valid); sh_z_raw[d0] = v0; p_sum = p_sum + v0; }
  if (d1 < ds) { let v1 = select(0, state_all[base_off + d1], valid); sh_z_raw[d1] = v1; p_sum = p_sum + v1; }
  if (d2 < ds) { let v2 = select(0, state_all[base_off + d2], valid); sh_z_raw[d2] = v2; p_sum = p_sum + v2; }
  sh_red_acc[lx] = p_sum;
  workgroupBarrier();

  for (var s: u32 = 128u; s > 0u; s = s >> 1u) {
    if (lx < s) { sh_red_acc[lx] = sh_red_acc[lx] + sh_red_acc[lx + s]; }
    workgroupBarrier();
  }
  let s_mean = sh_red_acc[0] / i32(max(1u, ds));

  var p_abs: i32 = 0;
  if (d0 < ds) { p_abs = p_abs + abs(sh_z_raw[d0] - s_mean); }
  if (d1 < ds) { p_abs = p_abs + abs(sh_z_raw[d1] - s_mean); }
  if (d2 < ds) { p_abs = p_abs + abs(sh_z_raw[d2] - s_mean); }
  sh_red_acc[lx] = p_abs;
  workgroupBarrier();

  for (var s2: u32 = 128u; s2 > 0u; s2 = s2 >> 1u) {
    if (lx < s2) { sh_red_acc[lx] = sh_red_acc[lx] + sh_red_acc[lx + s2]; }
    workgroupBarrier();
  }
  let denom_l1 = max(i32(ds) * 2, sh_red_acc[0]);
  let target_l1 = i32(ds) * 6;

  if (valid) {
    if (d0 < ds) { state_all[base_off + d0] = clamp(((sh_z_raw[d0] - s_mean) * target_l1) / denom_l1, -32, 120); }
    if (d1 < ds) { state_all[base_off + d1] = clamp(((sh_z_raw[d1] - s_mean) * target_l1) / denom_l1, -32, 120); }
    if (d2 < ds) { state_all[base_off + d2] = clamp(((sh_z_raw[d2] - s_mean) * target_l1) / denom_l1, -32, 120); }
  }
}

// --- KERNEL 2B: Pure-Neural Tied-Codebook 640d Tile-Match Energy Field [B * V] (100% ZERO Static Highway!) ---
@group(0) @binding(14) var<storage, read> c_tok_packed: array<u32>;
@group(0) @binding(15) var<storage, read> b_tok: array<i32>;
@group(0) @binding(16) var<storage, read> alpha_direct: array<i32>;
@group(0) @binding(17) var<storage, read_write> out_energies: array<i32>;

var<workgroup> tile_z: array<i32, 512>;
var<workgroup> tile_c: array<i32, 528>;

fn gloat_log_add_sub252(a: i32, b: i32) -> i32 {
  let hi = max(a, b);
  let lo = min(a, b);
  let diff = hi - lo;
  if (diff >= 2560) { return hi; }
  return hi + alpha_direct[16 + diff];
}

@compute @workgroup_size(16, 16)
fn kernel_layer2_energies(
  @builtin(global_invocation_id) gid: vec3<u32>,
  @builtin(local_invocation_id) lid: vec3<u32>,
  @builtin(workgroup_id) wid: vec3<u32>
) {
  let v = gid.x;
  let b = gid.y;
  let lx = lid.x;
  let ly = lid.y;
  let c_packed_stride = ${isG8 ? 'uni.tile_dim >> 2u' : isG32 ? 'uni.tile_dim' : 'uni.tile_dim >> 1u'};
  ${isG8 ? 'let qs = gloat8_qshift(); let lut_tid = ly * 16u + lx; sh_g8_lut[lut_tid] = uni.gloat_lut[lut_tid >> 2u][lut_tid & 3u]; workgroupBarrier(); let bsh = (lx & 1u) << 4u;'
    : isG16 ? 'let lut_tid = ly * 16u + lx; sh_g16_mant[lut_tid] = uni.gloat_lut[lut_tid >> 2u][lut_tid & 3u]; workgroupBarrier();'
    : isG32 ? 'let lut_tid = ly * 16u + lx; sh_g32_mant[lut_tid] = uni.gloat_lut[lut_tid >> 2u][lut_tid & 3u]; workgroupBarrier();' : ''}

  var tile_match_acc: i32 = 0;
  var gloat_stratum_acc: i32 = -32768;
  let num_tiles = uni.tile_dim / 32u;
  for (var t: u32 = 0u; t < num_tiles; t = t + 1u) {
    let mp_col = t * 16u + lx;
    let m0 = mp_col << 1u;
    let b_row = wid.y * 16u + ly;
    if (b_row < uni.batch_size && (m0 + 1u) < uni.tile_dim) {
      tile_z[ly * 32u + (lx << 1u)] = z_hat_tiles[b_row * uni.tile_dim + m0];
      tile_z[ly * 32u + (lx << 1u) + 1u] = z_hat_tiles[b_row * uni.tile_dim + m0 + 1u];
    } else {
      tile_z[ly * 32u + (lx << 1u)] = 0;
      tile_z[ly * 32u + (lx << 1u) + 1u] = 0;
    }

    let v_row = wid.x * 16u + ly;
    ${isG8 ? `
    let mq_col = t * 8u + (lx >> 1u);
    if (v_row < uni.num_vocab && mq_col < c_packed_stride) {
      let pc = c_tok_packed[v_row * c_packed_stride + mq_col];
      tile_c[ly * 33u + (lx << 1u)] = sh_g8_lut[(pc >> bsh) & 255u];
      tile_c[ly * 33u + (lx << 1u) + 1u] = sh_g8_lut[(pc >> (bsh + 8u)) & 255u];
    } else {
      tile_c[ly * 33u + (lx << 1u)] = 0; tile_c[ly * 33u + (lx << 1u) + 1u] = 0;
    }` : isG32 ? `
    if (v_row < uni.num_vocab && (m0 + 1u) < uni.tile_dim) {
      tile_c[ly * 33u + (lx << 1u)] = decode_g32_sram(bitcast<i32>(c_tok_packed[v_row * c_packed_stride + m0]));
      tile_c[ly * 33u + (lx << 1u) + 1u] = decode_g32_sram(bitcast<i32>(c_tok_packed[v_row * c_packed_stride + m0 + 1u]));
    } else {
      tile_c[ly * 33u + (lx << 1u)] = 0; tile_c[ly * 33u + (lx << 1u) + 1u] = 0;
    }` : `
    if (v_row < uni.num_vocab && (m0 + 1u) < uni.tile_dim) {
      let pc = c_tok_packed[v_row * c_packed_stride + mp_col];
      tile_c[ly * 33u + (lx << 1u)] = ${isG16 ? 'decode_g16_sram(unpack_lo_i16(pc))' : 'unpack_lo_i16(pc)'};
      tile_c[ly * 33u + (lx << 1u) + 1u] = ${isG16 ? 'decode_g16_sram(unpack_hi_i16(pc))' : 'unpack_hi_i16(pc)'};
    } else {
      tile_c[ly * 33u + (lx << 1u)] = 0; tile_c[ly * 33u + (lx << 1u) + 1u] = 0;
    }`}
    workgroupBarrier();

    let zb = ly * 32u;
    let cb = lx * 33u;
    ${isG32 ? `var s_hi: i32 = 0; var s_lo: i32 = 0;
    for (var k: u32 = 0u; k < 32u; k = k + 1u) {
      let zv = tile_z[zb + k]; let cv = tile_c[cb + k]; let ch = cv >> 6u;
      s_hi = s_hi + zv * ch; s_lo = s_lo + zv * (cv - (ch << 6u));
    }
    let stratum_dot = s_hi + (s_lo >> 6u);` : `var stratum_dot: i32 = 0;
    for (var k: u32 = 0u; k < 32u; k = k + 1u) {
      stratum_dot = stratum_dot + tile_z[zb + k] * tile_c[cb + k];
    }`}
    tile_match_acc = tile_match_acc + ${isG8 ? '(stratum_dot >> qs)' : (isG16 || isG32) ? '(stratum_dot / 64)' : 'stratum_dot'};
    let stratum_sub252 = stratum_dot >> ${isG8 ? '(7u + qs)' : (isG16 || isG32) ? '13u' : '7u'};
    if (gloat_stratum_acc <= -16384) {
      gloat_stratum_acc = stratum_sub252;
    } else {
      gloat_stratum_acc = gloat_log_add_sub252(gloat_stratum_acc, stratum_sub252);
    }
    workgroupBarrier();
  }

  if (b >= uni.batch_size || v >= uni.num_vocab) { return; }

  let shift_div = max(1, alpha_direct[3]);
  let tile_resonance = tile_match_acc / shift_div;
  let gloat_peak_bonus = select(0, gloat_stratum_acc >> 5u, gloat_stratum_acc > 0);
  out_energies[b * uni.num_vocab + v] = b_tok[v] - (tile_resonance + gloat_peak_bonus);
}
${hasGoldenCur ? `
// --- KERNEL 0G: Zero-QKV 24-Head Learned-Cursor & Learned-Length Golden Window Reader (0 floats, 7 storage buffers!) ---
// Replaces CPU focalCenterPos/coveredMask + arbitrary fixed window + 102K Q-K-V with 24 GPU-learned Golden heads
// (16 Near walsh16 + 8 Wide walsh8, 3,936 int32 params at 640d) reading variable-length sequences up to ${maxSeq} tokens!
@group(0) @binding(39) var<storage, read> golden_seq_ids_ro: array<i32>;       // [B * (${maxSeq} + 2)]: [seqLen, stepPos, tok_0..tok_{L-1}]
@group(0) @binding(40) var<storage, read> golden_cursor_params_ro: array<i32>; // [3 * M + 48]: w_pos[1.5M], w_len[1.5M], b_pos[24], b_len[24]
@group(0) @binding(41) var<storage, read_write> golden_cursor_cache_rw: array<i32>; // [B * (M + 96)]: q_cue[M] + 24*(c_h, R_h, raw_len_h, w_sum_h)

var<workgroup> sh_cur_q: array<i32, 640>;
var<workgroup> sh_cur_seq: array<i32, ${maxSeq}>;
var<workgroup> sh_cur_red: array<i32, 256>;
var<workgroup> sh_cur_dot_pos: array<i32, 24>;
var<workgroup> sh_cur_dot_len: array<i32, 24>;
var<workgroup> sh_cur_c: array<i32, 24>;
var<workgroup> sh_cur_rb: array<i32, 24>;
var<workgroup> sh_cur_rf: array<i32, 24>;
var<workgroup> sh_cur_wsum: array<i32, 24>;
var<workgroup> sh_w_near: array<i32, ${maxSeq * 16}>;
var<workgroup> sh_w_wide: array<i32, ${maxSeq * 8}>;

fn golden_span_q8_near(raw_in: i32) -> i32 {
  let r = clamp(raw_in, 0, 512);
  if (r <= 128) { return 256 + r * 2; }
  if (r <= 256) { return 512 + (r - 128) * 4; }
  if (r <= 384) { return 1024 + (r - 256) * 8; }
  return 2048 + (r - 384) * 16; // 1.0 -> 2.0 -> 4.0 -> 8.0 -> 16.0 tok (crisp focal peak + live tent slope!)
}

fn golden_span_q8_wide(raw_in: i32) -> i32 {
  let r = clamp(raw_in, 0, 1024);
  var sp: i32 = 768;
  if (r <= 256) { sp = 768 + r * 8; }
  else if (r <= 512) { sp = 2816 + (r - 256) * 21; }
  else if (r <= 768) { sp = 8192 + (r - 512) * 34; }
  else { sp = 16896 + (r - 768) * 78; }
  return max(768, (sp * ${maxSeq}) / 144); // 3.0 -> 11.0 -> 32.0 -> 66.0 -> maxSeq tok (mesoscale to full sentence!)
}

fn cur_walsh16_sign(m16: u32, h: u32) -> i32 {
  let parity = countOneBits((m16 & 15u) & (h & 15u)) & 1u;
  // Exact 4-bit Rothaus Bent polarity f(h) = (h0&h1)^(h2&h3): Head 0 = +1 unscrambled, ALL 16 lanes have flat |sum| = 4 (0 DC spikes!)
  let bent = ((h & 1u) & ((h >> 1u) & 1u)) ^ (((h >> 2u) & 1u) & ((h >> 3u) & 1u));
  return select(1, -1, (parity ^ bent) == 1u);
}

fn cur_walsh8_sign(m8: u32, h: u32) -> i32 {
  let parity = countOneBits((m8 & 7u) & (h & 7u)) & 1u;
  // Semi-bent 3-bit polarity: Head 0 = +1, flat correlation across all 8 lanes (0 DC spikes!)
  let bent3 = ((h & 1u) & ((h >> 1u) & 1u)) ^ ((h >> 2u) & 1u);
  return select(1, -1, (parity ^ bent3) == 1u);
}

fn cur_gamma_near(h: u32, is_dec: bool) -> i32 {
  if (is_dec) {
    if (h == 0u) { return 9; }
    if (h == 1u) { return 5; }
    if (h == 2u) { return 3; }
    if (h <= 4u) { return 2; }
    return 1; // [9,5,3,2,2,1..1]: DC sum = +1!
  }
  if (h == 0u) { return 7; }
  if (h == 1u) { return 5; }
  if (h == 2u) { return 4; }
  if (h <= 4u || h == 8u) { return 3; }
  if (h <= 6u || h == 9u) { return 2; }
  return 1; // [7,5,4,3,3,2,2,1, 3,2,1, 1,1,1,1,1]: sharp Macro-4 focal pyramid, DC sum = -2!
}

fn cur_gamma_wide(hw: u32) -> i32 {
  return select(2, 3, hw <= 1u); // [3,3,2,2,2,2,2,2], exact DC sum = 0!
}

@compute @workgroup_size(256)
fn kernel_golden_cursor_read(
  @builtin(local_invocation_id) lid: vec3<u32>,
  @builtin(workgroup_id) wid: vec3<u32>
) {
  let b = wid.y * 256u + wid.x;
  let lx = lid.x;
  ${isG8 ? 'let qs = gloat8_qshift(); sh_g8_lut[lx] = uni.gloat_lut[lx >> 2u][lx & 3u]; workgroupBarrier();'
    : isG16 ? 'sh_g16_mant[lx] = uni.gloat_lut[lx >> 2u][lx & 3u]; workgroupBarrier();'
    : isG32 ? 'sh_g32_mant[lx] = uni.gloat_lut[lx >> 2u][lx & 3u]; workgroupBarrier();' : ''}
  if (b >= uni.batch_size) { return; }

  let is_dec = ((uni.loop_ctrl >> 18u) & 1u) == 1u;
  let macro_slots_fwd = max(1u, (uni.loop_ctrl >> 12u) & 15u);
  let tile_d = uni.tile_dim;
  let ctx_d = uni.enc_ctx_dim;
  let c_out_base = b * ctx_d;
  let seq_stride: u32 = ${maxSeq + 2}u;
  let seq_base = b * seq_stride;
  let raw_len = golden_seq_ids_ro[seq_base];
  let seq_len = clamp(raw_len, 0, ${maxSeq});
  let step_pos = max(0, golden_seq_ids_ro[seq_base + 1u]);
  let c_words = arrayLength(&c_in_packed);
  let c_stride = ${isG8 ? 'tile_d >> 2u' : isG32 ? 'tile_d' : 'tile_d >> 1u'};
  let v_cap = i32(c_words / c_stride);
  let q_unit_div = ${isG8 ? '(1 << qs)' : (isG16 || isG32) ? '64' : '1'};

  if (lx < 64u) {
    ctx_assembled[c_out_base + tile_d + lx] = clamp(meta_in[b * 64u + lx], -89, 89);
  }
  var sp_ld: u32 = lx;
  loop {
    if (sp_ld >= u32(seq_len)) { break; }
    sh_cur_seq[sp_ld] = golden_seq_ids_ro[seq_base + 2u + sp_ld];
    sp_ld = sp_ld + 256u;
  }
  workgroupBarrier();

  // 1. Pure-GPU Directional Velocity Cursor Anchor (snapped to crisp integer token; learned offsets slide continuously!)
  let max_c_q8 = max(0, (seq_len - 1) * 256);
  let lang_dir_meta = meta_in[b * 64u + 60u];
  let vel_q8 = select(select(256, 228, lang_dir_meta < 0), 288, lang_dir_meta > 0);
  let enc_anchor_tok = select(0, clamp((step_pos * vel_q8 + 128) / 256, 0, seq_len - 1), seq_len > 0);
  let enc_anchor_q8 = enc_anchor_tok * 256;

  // Assemble full 640d context query q_cue from recent causal target tokens + anchor source token
  let t_v_cap = i32(arrayLength(&seam_c_tok_packed) / c_stride);
  let db = b * 6u;
  let d0 = seam_dec_win_ids[db];
  let d1 = seam_dec_win_ids[db + 1u];
  let d2 = seam_dec_win_ids[db + 2u];
  let d3 = seam_dec_win_ids[db + 3u];
  let c_base_pos = select(
    select(0, clamp((enc_anchor_q8 + 128) / 256, 0, seq_len - 1), seq_len > 0),
    select(0, seq_len - 1, seq_len > 0),
    is_dec
  );
  let base_src_tok = select(-1, sh_cur_seq[u32(c_base_pos)], !is_dec && seq_len > 0);
  let cache_stride = tile_d + 96u;
  let cache_base = b * cache_stride;

  var mq_idx: u32 = lx;
  loop {
    if (mq_idx >= tile_d) { break; }
    ${isG8 ? 'let mq = mq_idx >> 2u; let bsh = (mq_idx & 3u) << 3u;' : isG32 ? '' : 'let mp = mq_idx >> 1u; let is_hi = (mq_idx & 1u) == 1u;'}
    var q_acc: i32 = 0;
    var q_w: i32 = 0;
    ${(() => {
      const rdFrom = (buf, tok) => isG8
        ? `sh_g8_lut[(${buf}[u32(${tok}) * c_stride + mq] >> bsh) & 255u]`
        : isG16
          ? `decode_g16_sram(select(unpack_lo_i16(${buf}[u32(${tok}) * c_stride + mp]), unpack_hi_i16(${buf}[u32(${tok}) * c_stride + mp]), is_hi))`
          : isG32
            ? `(decode_g32_sram(bitcast<i32>(${buf}[u32(${tok}) * c_stride + mq_idx])) >> 6u)`
            : `select(unpack_lo_i16(${buf}[u32(${tok}) * c_stride + mp]), unpack_hi_i16(${buf}[u32(${tok}) * c_stride + mp]), is_hi)`;
      return `
    if (d0 >= 0 && d0 < t_v_cap) { q_acc = q_acc + ${rdFrom('seam_c_tok_packed', 'd0')} * 8; q_w = q_w + 8; }
    if (d1 >= 0 && d1 < t_v_cap) { q_acc = q_acc + ${rdFrom('seam_c_tok_packed', 'd1')} * 5; q_w = q_w + 5; }
    if (d2 >= 0 && d2 < t_v_cap) { q_acc = q_acc + ${rdFrom('seam_c_tok_packed', 'd2')} * 3; q_w = q_w + 3; }
    if (d3 >= 0 && d3 < t_v_cap) { q_acc = q_acc + ${rdFrom('seam_c_tok_packed', 'd3')} * 2; q_w = q_w + 2; }
    if (base_src_tok >= 0 && base_src_tok < v_cap) { q_acc = q_acc + ${rdFrom('c_in_packed', 'base_src_tok')} * 8; q_w = q_w + 8; }`;
    })()}
    let qv = select(0, clamp(q_acc / max(1, q_w * q_unit_div), -128, 128), q_w > 0);
    sh_cur_q[mq_idx] = qv;
    golden_cursor_cache_rw[cache_base + mq_idx] = qv;
    mq_idx = mq_idx + 256u;
  }
  workgroupBarrier();

  // 2. Compute all 24 GPU-learned cursor positions c_h and Fibonacci spans R_h in parallel (8 lanes x 24 heads = 192 threads)!
  let head_idx = lx >> 3u;  // 0..31 (active when < 24)
  let lane = lx & 7u;       // 0..7
  let is_active_h = head_idx < 24u;
  let is_wide = head_idx >= 16u;
  let dh = tile_d >> 4u;    // 40 at 640d, 8 at 128d
  let w_half = dh * 24u;    // 1.5 * tile_d
  let b_pos_base = w_half * 2u;
  let b_len_base = b_pos_base + 24u;
  let h_dim_off = select(head_idx * dh, (head_idx - 16u) * (dh * 2u), is_wide);
  let w_pos_off = head_idx * dh;
  let w_len_off = w_half + head_idx * dh;

  var p_dot: i32 = 0;
  var l_dot: i32 = 0;
  if (is_active_h) {
    var loc_j: u32 = lane;
    loop {
      if (loc_j >= dh) { break; }
      let qv = sh_cur_q[h_dim_off + loc_j];
      p_dot = p_dot + qv * golden_cursor_params_ro[w_pos_off + loc_j];
      l_dot = l_dot + qv * golden_cursor_params_ro[w_len_off + loc_j];
      loc_j = loc_j + 8u;
    }
  }
  sh_cur_red[lx] = p_dot;
  workgroupBarrier();
  if (lane < 4u) { sh_cur_red[lx] = sh_cur_red[lx] + sh_cur_red[lx + 4u]; }
  workgroupBarrier();
  if (lane < 2u) { sh_cur_red[lx] = sh_cur_red[lx] + sh_cur_red[lx + 2u]; }
  workgroupBarrier();
  if (lane == 0u && is_active_h) { sh_cur_dot_pos[head_idx] = sh_cur_red[lx] + sh_cur_red[lx + 1u]; }
  workgroupBarrier();

  sh_cur_red[lx] = l_dot;
  workgroupBarrier();
  if (lane < 4u) { sh_cur_red[lx] = sh_cur_red[lx] + sh_cur_red[lx + 4u]; }
  workgroupBarrier();
  if (lane < 2u) { sh_cur_red[lx] = sh_cur_red[lx] + sh_cur_red[lx + 2u]; }
  workgroupBarrier();
  if (lane == 0u && is_active_h) { sh_cur_dot_len[head_idx] = sh_cur_red[lx] + sh_cur_red[lx + 1u]; }
  workgroupBarrier();

  if (lane == 0u && is_active_h) {
    let b_pos_q8 = golden_cursor_params_ro[b_pos_base + head_idx] * 16;
    let b_len_raw = golden_cursor_params_ro[b_len_base + head_idx];
    let max_shift_q8 = select(48 * 256, (${maxSeq} / 2) * 256, is_wide);
    let dp_raw = sh_cur_dot_pos[head_idx];
    let dyn_near_q8 = select(
      select(clamp(dp_raw / 2048, -96, 96), clamp(dp_raw / 1024, -192, 192), head_idx >= 8u),
      select(clamp(dp_raw / 2048, -64, 64), clamp(dp_raw / 1024, -192, 192), head_idx >= 8u),
      is_dec
    );
    let dyn_pos_q8 = select(dyn_near_q8, clamp(dp_raw / 512, -max_shift_q8, max_shift_q8), is_wide);
    let delta_c_q8 = clamp(dyn_pos_q8 + b_pos_q8, -max_shift_q8, max_shift_q8);
    let near_len_cap = select(select(96, 192, head_idx >= 11u), select(64, 256, head_idx >= 8u), is_dec);
    let raw_len_cap = select(near_len_cap, 1024, is_wide);
    let raw_len_h = clamp((sh_cur_dot_len[head_idx] / 2048) + b_len_raw, 0, raw_len_cap);
    let r_span_q8 = select(golden_span_q8_near(raw_len_h), golden_span_q8_wide(raw_len_h), is_wide);

    // Keep Head 0 cleanly anchored inside [0, max_c_q8]; let offset heads go cleanly silent past boundaries (zero BOS/EOS pileup!)
    let enc_raw_c = enc_anchor_q8 + delta_c_q8;
    let dec_raw_c = max_c_q8 + min(0, delta_c_q8);
    let c_h_q8 = select(
      select(clamp(enc_raw_c, -(${maxSeq} * 256), max_c_q8 + (${maxSeq} * 256)), clamp(enc_raw_c, 0, max_c_q8), head_idx == 0u || is_wide),
      select(clamp(dec_raw_c, -(${maxSeq} * 256), max_c_q8), clamp(dec_raw_c, 0, max_c_q8), head_idx == 0u),
      is_dec
    );
    // Exact Golden Asymmetric Ratio: phi^-2 (98/256 = 0.382) back : phi^-1 (158/256 = 0.618) ahead on Enc; crisp causal on Dec!
    let r_back_q8 = select(max(288, (r_span_q8 * 98) / 256), max(320, r_span_q8), is_dec);
    let r_fwd_q8 = select(max(320, (r_span_q8 * 158) / 256), max(288, (r_span_q8 * 98) / 256), is_dec);

    var w_sum_h: i32 = 0;
    for (var p: i32 = 0; p < seq_len; p = p + 1) {
      let tid = sh_cur_seq[u32(p)];
      if (tid < 0 || tid >= v_cap) { continue; }
      let dp = p * 256 - c_h_q8;
      let up = select((dp * 256) / r_fwd_q8, ((-dp) * 256) / r_back_q8, dp < 0);
      let ap = 256 - up;
      if (ap > 0) { w_sum_h = w_sum_h + ap; }
    }
    sh_cur_c[head_idx] = c_h_q8;
    sh_cur_rb[head_idx] = r_back_q8;
    sh_cur_rf[head_idx] = r_fwd_q8;
    sh_cur_wsum[head_idx] = max(256, w_sum_h);

    let mb = cache_base + tile_d + head_idx * 4u;
    golden_cursor_cache_rw[mb] = c_h_q8;
    golden_cursor_cache_rw[mb + 1u] = r_span_q8;
    golden_cursor_cache_rw[mb + 2u] = raw_len_h;
    golden_cursor_cache_rw[mb + 3u] = max(256, w_sum_h);
  }
  workgroupBarrier();

  // 3. Precompute Q10 Walsh-16 Near & Walsh-8 Wide token weights in SRAM (1 pass per p!)
  var p_pre: u32 = lx;
  loop {
    if (p_pre >= u32(seq_len)) { break; }
    let tid = sh_cur_seq[p_pre];
    let valid_t = (tid >= 0 && tid < v_cap);
    var an = array<i32, 16>(0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0);
    var aw = array<i32, 8>(0, 0, 0, 0, 0, 0, 0, 0);
    if (valid_t) {
      let p_q8 = i32(p_pre) * 256;
      for (var h: u32 = 0u; h < 16u; h = h + 1u) {
        let dp_n = p_q8 - sh_cur_c[h];
        let up_n = select((dp_n * 256) / sh_cur_rf[h], ((-dp_n) * 256) / sh_cur_rb[h], dp_n < 0);
        let ap_n = 256 - up_n;
        if (ap_n > 0) {
          an[h] = ((ap_n * 1024) / sh_cur_wsum[h]) * cur_gamma_near(h, is_dec);
        }
      }
      for (var hw: u32 = 0u; hw < 8u; hw = hw + 1u) {
        let hi = 16u + hw;
        let dp_w = p_q8 - sh_cur_c[hi];
        let up_w = select((dp_w * 256) / sh_cur_rf[hi], ((-dp_w) * 256) / sh_cur_rb[hi], dp_w < 0);
        let ap_w = 256 - up_w;
        if (ap_w > 0) {
          aw[hw] = ((ap_w * 1024) / sh_cur_wsum[hi]) * cur_gamma_wide(hw);
        }
      }
    }
    let wn_off = p_pre * 16u;
    for (var m16: u32 = 0u; m16 < 16u; m16 = m16 + 1u) {
      var sn: i32 = 0;
      for (var h: u32 = 0u; h < 16u; h = h + 1u) {
        sn = sn + an[h] * cur_walsh16_sign(m16, h);
      }
      sh_w_near[wn_off + m16] = sn;
    }
    let ww_off = p_pre * 8u;
    for (var m8: u32 = 0u; m8 < 8u; m8 = m8 + 1u) {
      var sw: i32 = 0;
      for (var hw: u32 = 0u; hw < 8u; hw = hw + 1u) {
        sw = sw + aw[hw] * cur_walsh8_sign(m8, hw);
      }
      sh_w_wide[ww_off + m8] = sw;
    }
    p_pre = p_pre + 256u;
  }
  workgroupBarrier();

  // 4. Full-640d coalesced read: read each active token embedding ONCE for BOTH Near [0..M-1] and Wide [M+64..2M+63]!
  let has_wide_out = ctx_d >= (tile_d + 64u + tile_d);
  let near_div = max(1, 11 * 1024 * q_unit_div);
  let wide_div = max(1, 10 * 1024 * q_unit_div);
  var m: u32 = lx;
  loop {
    if (m >= tile_d) { break; }
    let m16 = m & 15u;
    let m8 = m & 7u;
    ${isG8 ? 'let mq = m >> 2u; let bsh = (m & 3u) << 3u;' : isG32 ? '' : 'let mp = m >> 1u; let is_hi = (m & 1u) == 1u;'}
    var acc_n: i32 = 0;
    var acc_w: i32 = 0;
    if (seq_len > 0) {
      for (var p: i32 = 0; p < seq_len; p = p + 1) {
        let wn = sh_w_near[u32(p) * 16u + m16];
        let ww = sh_w_wide[u32(p) * 8u + m8];
        if (wn == 0 && ww == 0) { continue; }
        let tok_u = u32(sh_cur_seq[u32(p)]);
        ${isG8
          ? 'let tv = sh_g8_lut[(c_in_packed[tok_u * c_stride + mq] >> bsh) & 255u];'
          : isG16
            ? 'let pw = c_in_packed[tok_u * c_stride + mp]; let tv = decode_g16_sram(select(unpack_lo_i16(pw), unpack_hi_i16(pw), is_hi));'
            : isG32
              ? 'let tv = decode_g32_sram(bitcast<i32>(c_in_packed[tok_u * c_stride + m])) >> 6u;'
              : 'let pw = c_in_packed[tok_u * c_stride + mp]; let tv = select(unpack_lo_i16(pw), unpack_hi_i16(pw), is_hi);'}
        acc_n = acc_n + tv * wn;
        acc_w = acc_w + tv * ww;
      }
      ctx_assembled[c_out_base + m] = clamp(acc_n / near_div, -180, 180);
      if (has_wide_out) {
        ctx_assembled[c_out_base + tile_d + 64u + m] = clamp(acc_w / wide_div, -180, 180);
      }
    } else {
      // Empty causal prefix at t=0: cleanly emit BOS (token 1) on Near & zero on Wide!
      let tok_u = min(1u, u32(max(0, v_cap - 1)));
      ${isG8
        ? 'let tv = sh_g8_lut[(c_in_packed[tok_u * c_stride + mq] >> bsh) & 255u];'
        : isG16
          ? 'let pw = c_in_packed[tok_u * c_stride + mp]; let tv = decode_g16_sram(select(unpack_lo_i16(pw), unpack_hi_i16(pw), is_hi));'
          : isG32
            ? 'let tv = decode_g32_sram(bitcast<i32>(c_in_packed[tok_u * c_stride + m])) >> 6u;'
            : 'let pw = c_in_packed[tok_u * c_stride + mp]; let tv = select(unpack_lo_i16(pw), unpack_hi_i16(pw), is_hi);'}
      let bos_w = select(5, 9, is_dec);
      ctx_assembled[c_out_base + m] = clamp((tv * bos_w) / max(1, 11 * q_unit_div), -180, 180);
      if (has_wide_out) {
        ctx_assembled[c_out_base + tile_d + 64u + m] = 0;
      }
    }
    m = m + 256u;
  }
}` : ''}
`;
}

export function buildGpuTrainBackwardAndStepWGSL({
    weightFormat = 'gloat16',
    exactLoopAdjoint = false,
    useLionOptimizer = false,
    optimizerMode = null,
    useBoltzmannTopK16 = false,
    enableInterLayerGain = false,
    enableLearnedGoldenCursor = false,
    maxGoldenSeqLen = 144
} = {}) {
    const isG8 = weightFormat === 'gloat8';
    const isG16 = weightFormat === 'gloat16';
    const isG32 = weightFormat === 'gloat32';
    const effOpt = optimizerMode || (useLionOptimizer ? 'lion' : 'sgd');
    const isLion = effOpt === 'lion';
    const isNesterov = effOpt === 'nesterov';
    const hasPackedMom = isLion || isNesterov;
    const isBoltz16 = Boolean(useBoltzmannTopK16);
    const hasInterLayerGain = Boolean(enableInterLayerGain);
    const hasGoldenCur = Boolean(enableLearnedGoldenCursor);
    const maxSeq = Math.max(32, Math.min(377, maxGoldenSeqLen | 0));
    // Exact forward-matched adjoint divisor (>> 11 = 2048 on Gloat16, >> 13 = 8192 on Gloat32) prevents 4x-per-loop
    // supercritical backward chain-reaction when enableInLoopStreamNorm keeps forward activations at full strength!
    const loopDxDivExpr = isG8
        ? (exactLoopAdjoint ? '(512 << qs)' : '(128 << qs)')
        : isG16
            ? (exactLoopAdjoint ? '2048' : '512')
            : isG32
                ? (exactLoopAdjoint ? '8192' : '2048')
                : (exactLoopAdjoint ? '512' : '128');
    return /* wgsl */ `
struct EdUniforms {
  batch_size: u32,
  num_vocab: u32,
  enc_ctx_dim: u32,
  dec_ctx_dim: u32,
  hid_dim: u32,
  num_streams: u32,
  stream_dim: u32,
  tile_dim: u32,
  hinge_margin: i32,
  lr_div_code: i32,
  lr_div_loop: i32,
  lr_div_in: i32,
  tile_div: i32,
  weight_cap_code: i32,
  weight_cap_loop: i32,
  loop_ctrl: u32,
  gloat_lut: array<vec4<i32>, 64>,
};
${isG8 ? `
var<workgroup> sh_g8_lut: array<i32, 256>;
fn decode_gloat8_uni(byte_u: u32) -> i32 { let u = byte_u & 255u; return uni.gloat_lut[u >> 2u][u & 3u]; }
fn gloat8_qshift() -> u32 { return (uni.loop_ctrl >> 26u) & 3u; }
fn gloat8_phys_scale_step() -> bool { return ((uni.loop_ctrl >> 28u) & 1u) == 1u; }
` : isG16 ? `
var<workgroup> sh_g16_mant: array<i32, 256>;
fn unpack_lo_i16(word: u32) -> i32 { return (i32(word) << 16u) >> 16u; }
fn unpack_hi_i16(word: u32) -> i32 { return i32(word) >> 16u; }
fn pack_pair_i16(lo: i32, hi: i32) -> u32 { return (u32(lo) & 0xffffu) | ((u32(hi) & 0xffffu) << 16u); }
fn decode_g16_sram(s: i32) -> i32 {
  let a = abs(s);
  if (a <= 8192) { return s; }
  let rem = u32(a - 8192);
  let oct = rem >> 8u;
  let base = sh_g16_mant[rem & 255u];
  var mag = base;
  if (oct == 1u) { mag = (base * 4181) / 2584; }
  else if (oct == 2u) { mag = (base * 6765) / 2584; }
  else if (oct >= 3u) { mag = (base * 10946) / 2584; }
  return select(mag, -mag, s < 0);
}
fn decode_g16_uni(s: i32) -> i32 {
  let a = abs(s);
  if (a <= 8192) { return s; }
  let rem = u32(a - 8192);
  let oct = rem >> 8u;
  let r = rem & 255u;
  let base = uni.gloat_lut[r >> 2u][r & 3u];
  var mag = base;
  if (oct == 1u) { mag = (base * 4181) / 2584; }
  else if (oct == 2u) { mag = (base * 6765) / 2584; }
  else if (oct >= 3u) { mag = (base * 10946) / 2584; }
  return select(mag, -mag, s < 0);
}
` : isG32 ? `
var<workgroup> sh_g32_mant: array<i32, 256>;
fn decode_g32_sram(s: i32) -> i32 {
  let a = abs(s);
  if (a <= 524288) { return s; }
  let rem = u32(a - 524288);
  let oct = rem >> 8u;
  let base = sh_g32_mant[rem & 255u];
  var mag = base;
  if (oct == 1u) { mag = (base * 610) / 377; }
  else if (oct == 2u) { mag = (base * 987) / 377; }
  else if (oct >= 3u) { mag = (base * 1597) / 377; }
  return select(mag, -mag, s < 0);
}
fn decode_g32_uni(s: i32) -> i32 {
  let a = abs(s);
  if (a <= 524288) { return s; }
  let rem = u32(a - 524288);
  let oct = rem >> 8u;
  let r = rem & 255u;
  let base = uni.gloat_lut[r >> 2u][r & 3u];
  var mag = base;
  if (oct == 1u) { mag = (base * 610) / 377; }
  else if (oct == 2u) { mag = (base * 987) / 377; }
  else if (oct >= 3u) { mag = (base * 1597) / 377; }
  return select(mag, -mag, s < 0);
}
` : `
fn unpack_lo_i16(word: u32) -> i32 { return (i32(word) << 16u) >> 16u; }
fn unpack_hi_i16(word: u32) -> i32 { return i32(word) >> 16u; }
fn pack_pair_i16(lo: i32, hi: i32) -> u32 { return (u32(lo) & 0xffffu) | ((u32(hi) & 0xffffu) << 16u); }
`}
${hasPackedMom ? `
fn lion_unpack_lo(word: u32) -> i32 { return (i32(word) << 16u) >> 16u; }
fn lion_unpack_hi(word: u32) -> i32 { return i32(word) >> 16u; }
fn lion_pack_i16(lo: i32, hi: i32) -> u32 { return (u32(lo) & 0xffffu) | ((u32(hi) & 0xffffu) << 16u); }
fn lion_octave_step(c_dir: i32, phys_step: i32) -> i32 {
  let ac = abs(c_dir);
  if (ac == 0) { return 0; }
  var mag: i32 = 0;
  if (ac >= 1024) { mag = (phys_step * 3) >> 1u; }
  else if (ac >= 256) { mag = phys_step; }
  else if (ac >= 64) { mag = max(1, phys_step >> 1u); }
  else if (ac >= 16) { mag = max(1, phys_step >> 2u); }
  else { mag = phys_step >> 3u; }
  if (mag == 0) { return 0; }
  return select(-mag, mag, c_dir > 0);
}
` : ''}

fn golden_act_grad_q3(y: i32) -> i32 {
  if (y >= 233 || y <= -34) { return 0; }
  if (y >= 0) { return 8; }
  return 1;
}

@group(0) @binding(0) var<uniform> uni: EdUniforms;
@group(0) @binding(1) var<storage, read> out_energies: array<i32>;
@group(0) @binding(2) var<storage, read> target_ids: array<i32>;
@group(0) @binding(3) var<storage, read_write> step_stats: array<i32>;         // [B * 8]: [r0, r1, r2, smt_r, viol0, smt_viol, top1, top5]
@group(0) @binding(4) var<storage, read_write> grad_b_vec: array<atomic<i32>>;
@group(0) @binding(27) var<storage, read> smt_rival_ids: array<i32>;

// GPU-Resident Self-Learning GHIL Circuit Bank + Live 4-Bank Violation Profiler + GPU Top-K Decode
@group(0) @binding(32) var<storage, read> vocab_syntax_info: array<u32>;       // [V] corpus-induced syntax/morph descriptors
@group(0) @binding(33) var<storage, read> step_syntax_state: array<u32>;       // [B * 2] packed per-step 4-bank contexts & prev IDs
@group(0) @binding(34) var<storage, read> ghil_circuit_bank: array<u32>;       // [576] 16 x 32 LUT words + 16 x 4 descriptor words
@group(0) @binding(35) var<storage, read_write> ghil_violation_telemetry: array<atomic<u32>>; // [2064]
@group(0) @binding(36) var<storage, read> draft_curr_ids: array<i32>;          // [B] Pass-1 draft IDs during Pass-2 critique
@group(0) @binding(37) var<storage, read_write> decode_topk_out: array<i32>;   // [B * 24] GPU Top-8 + raw Top-1 + Pass-2 scores

fn eval_ghil_circuit_u4(cid: u32, a4: u32, b4: u32) -> u32 {
  let idx = ((a4 & 15u) << 4u) | (b4 & 15u);
  let word = ghil_circuit_bank[(cid & 15u) * 32u + (idx >> 3u)];
  return (word >> ((idx & 7u) * 4u)) & 15u;
}

fn build_cand_bank_feature(bank: u32, v_id: u32, v_info: u32, st0: u32, st1: u32) -> u32 {
  let prev_id = st1 & 0xffffu;
  let prev2_id = (st1 >> 16u) & 0xffffu;
  let cand_role = v_info & 7u;
  let cand_morph = (v_info >> 12u) & 15u;
  if (bank == 0u || bank == 1u) {
    return cand_morph;
  }
  if (bank == 2u) {
    let is_stutter = select(0u, 1u, v_id == prev_id && v_id >= 5u);
    let is_brk = (v_info >> 4u) & 1u;
    let is_term = (v_info >> 5u) & 1u;
    let is_leak = (v_info >> 3u) & 1u;
    return is_stutter | (is_brk << 1u) | (is_term << 2u) | (is_leak << 3u);
  }
  let is_aba = select(0u, 8u, v_id == prev2_id && v_id >= 5u);
  return is_aba | cand_role;
}

fn extract_ctx_bank_feature(bank: u32, st0: u32) -> u32 {
  if (bank == 0u) { return (st0 >> 12u) & 15u; }
  if (bank == 1u) { return st0 & 15u; }
  if (bank == 2u) { return (st0 >> 4u) & 15u; }
  return (st0 >> 8u) & 15u;
}

// Evaluates seed GPU GHIL circuits (QuoteParenSpanBracketAutomaton cid=2, ClauseTerminalSealGate cid=3)
// PLUS all dynamically self-learned epoch GHIL circuits (cid=4..15) in pure integer WGSL!
fn eval_candidate_ghil_penalty(v_id: u32, st0: u32, st1: u32) -> vec2<i32> {
  if (v_id <= 1u || v_id == 3u) {
    return vec2<i32>(20000, 2);
  }
  let v_info = vocab_syntax_info[v_id];
  let prev_id = st1 & 0xffffu;
  var total_pen: i32 = 0;
  var trig_cid: i32 = -1;

  // Adjacent surface/token stutter guard (except NUM_COPY = 4)
  if (v_id >= 5u && v_id == prev_id) {
    total_pen = total_pen + 180;
    trig_cid = 2;
  }

  let bank2_ctx = (st0 >> 4u) & 15u;
  let is_brk = (v_info >> 4u) & 1u;
  let is_term = (v_info >> 5u) & 1u;
  let is_leak = (v_info >> 3u) & 1u;

  // Seed Circuit #2: QuoteParenSpanBracketAutomaton (raw unaligned bracket emission refuted!)
  if (is_brk == 1u) {
    let brk_need = (bank2_ctx >> 1u) & 1u;
    let brk_out = eval_ghil_circuit_u4(2u, brk_need, 1u);
    if (brk_out != 0u) {
      total_pen = total_pen + 160;
      trig_cid = 2;
    }
  }
  // Seed Circuit #3: ClauseTerminalSealGate (premature ? / ! / . while open_cnt > 1 refuted!)
  if (is_term == 1u) {
    let multi_open = (bank2_ctx >> 2u) & 1u;
    let closed_mask = select(15u, 0u, multi_open == 1u);
    let seal_out = eval_ghil_circuit_u4(3u, closed_mask, 7u);
    if (seal_out == 0u) {
      total_pen = total_pen + 150;
      trig_cid = 3;
    }
  }
  if (is_leak == 1u) {
    total_pen = total_pen + 180;
    if (trig_cid < 0) { trig_cid = 3; }
  }

  // Self-Learned Epoch GHIL Circuits (cid = 4 .. 15)!
  for (var cid: u32 = 4u; cid < 16u; cid = cid + 1u) {
    let flags = ghil_circuit_bank[512u + cid * 4u];
    let is_active = (flags & 1u) == 1u;
    let stage_mask = (flags >> 1u) & 3u;
    if (is_active && (stage_mask & 2u) != 0u) {
      let bank = (flags >> 4u) & 3u;
      let thresh = (flags >> 8u) & 15u;
      let pen_gain = i32((flags >> 16u) & 255u);
      let ca = extract_ctx_bank_feature(bank, st0);
      let cb = build_cand_bank_feature(bank, v_id, v_info, st0, st1);
      let out_nib = eval_ghil_circuit_u4(cid, ca, cb);
      if (out_nib >= thresh) {
        total_pen = total_pen + pen_gain;
        if (trig_cid < 4) { trig_cid = i32(cid); }
      }
    }
  }
  return vec2<i32>(total_pen, trig_cid);
}
${(isBoltz16 || hasInterLayerGain) ? `
// Pure-integer 2^(-delta_e / (4 * temp_step)) Q8 Boltzmann kernel (0 floats, 0 exp, <0.2% error vs exact exp!)
fn boltz_exp_q8(delta_e: i32, temp_step: i32) -> i32 {
  if (delta_e <= 0) { return 256; }
  let q = u32(min(48, delta_e / max(1, temp_step)));
  let oct = q >> 2u;
  if (oct >= 8u) { return 0; }
  let frac = q & 3u;
  let m = select(select(256, 215, frac == 1u), select(181, 152, frac == 3u), frac >= 2u);
  return m >> oct;
}` : ''}

// --- KERNEL 3A: Top-10 Gibbs "Snow" (or Top-16 Pure-Integer Boltzmann Partition) + Live GPU GHIL Teacher ---
// step_stats [B * 16] (+ [B * 16] packed (w_k<<20 | r_k) tail when isBoltz16):
//   [0..3]  = r0, r1, r2, smt_r
//   [4..7]  = viol0, smt_viol, top1, top5
//   [8..12] = r3, r4, r5, r6, r7
//   [13..14]= snow_a, snow_b
//   [15]    = active_slush_cnt
@compute @workgroup_size(128)
fn kernel_find_rivals(@builtin(global_invocation_id) gid: vec3<u32>) {
  let b = gid.x;
  if (b >= uni.batch_size) { return; }

  let tgt = target_ids[b];
  let smt_cand = smt_rival_ids[b];
  let st0 = step_syntax_state[b * 2u];
  let st1 = step_syntax_state[b * 2u + 1u];
  let base = b * uni.num_vocab;
  let pos_e = out_energies[base + u32(tgt)];

  ${isBoltz16 ? `
  var top_r = array<i32, 16>(-1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1);
  var top_e = array<i32, 16>(
    2147483647, 2147483647, 2147483647, 2147483647,
    2147483647, 2147483647, 2147483647, 2147483647,
    2147483647, 2147483647, 2147483647, 2147483647,
    2147483647, 2147483647, 2147483647, 2147483647
  );` : `
  var top_r = array<i32, 8>(-1, -1, -1, -1, -1, -1, -1, -1);
  var top_e = array<i32, 8>(
    2147483647, 2147483647, 2147483647, 2147483647,
    2147483647, 2147483647, 2147483647, 2147483647
  );`}
  var better_cnt: i32 = 0;
  var margin_cnt: i32 = 0;
  let full_thresh = pos_e + uni.hinge_margin;

  // Gibbs Cold-Space Snow Reservoir: sweep 12 Weyl-strided non-target directions and pick the 2 shallowest "vaguery" pockets!
  var snow_a: i32 = -1; var snow_ea: i32 = 2147483647;
  var snow_b: i32 = -1; var snow_eb: i32 = 2147483647;

  for (var v: u32 = 0u; v < uni.num_vocab; v = v + 1u) {
    let vi = i32(v);
    if (vi == tgt) { continue; }
    let e = out_energies[base + v];
    if (e < pos_e || (e == pos_e && vi < tgt)) {
      better_cnt = better_cnt + 1;
    }
    if (e < full_thresh) {
      margin_cnt = margin_cnt + 1;
    }
    ${isBoltz16 ? `
    if (e < top_e[15]) {
      top_e[15] = e;
      top_r[15] = vi;
      for (var k: u32 = 15u; k > 0u; k = k - 1u) {
        if (top_e[k] < top_e[k - 1u]) {
          let te = top_e[k - 1u]; top_e[k - 1u] = top_e[k]; top_e[k] = te;
          let tr = top_r[k - 1u]; top_r[k - 1u] = top_r[k]; top_r[k] = tr;
        } else {
          break;
        }
      }
    }` : `
    if (e < top_e[7]) {
      top_e[7] = e;
      top_r[7] = vi;
      for (var k: u32 = 7u; k > 0u; k = k - 1u) {
        if (top_e[k] < top_e[k - 1u]) {
          let te = top_e[k - 1u]; top_e[k - 1u] = top_e[k]; top_e[k] = te;
          let tr = top_r[k - 1u]; top_r[k - 1u] = top_r[k]; top_r[k] = tr;
        } else {
          break;
        }
      }
    }`}
  }

  let r0 = top_r[0]; let e0 = top_e[0];
  let r1 = top_r[1]; let e1 = top_e[1];
  let r2 = top_r[2]; let e2 = top_e[2];

  // Sample 12 deterministic Golden-Weyl Gibbs probes across vocab [2..V-1] to pack snow into ambient vague space!
  if (uni.num_vocab > 16u) {
    let v_span = uni.num_vocab - 2u;
    let seed_h = (b * 2654435761u) ^ (u32(max(0, tgt)) * 2246822519u) ^ (st1 * 3266489917u);
    for (var sp: u32 = 0u; sp < 12u; sp = sp + 1u) {
      let cand_u = 2u + ((seed_h + sp * 1640531527u) % v_span);
      let cand_i = i32(cand_u);
      if (cand_i == tgt || cand_i == 3 || cand_i == r0 || cand_i == r1 || cand_i == r2) { continue; }
      let se = out_energies[base + cand_u];
      if (se < pos_e + (uni.hinge_margin * 3) / 2) {
        if (se < snow_ea) {
          snow_eb = snow_ea; snow_b = snow_a;
          snow_ea = se;      snow_a = cand_i;
        } else if (se < snow_eb && cand_i != snow_a) {
          snow_eb = se;      snow_b = cand_i;
        }
      }
    }
  }

  let viol0 = max(0, pos_e + uni.hinge_margin - e0);
  let viol1 = max(0, pos_e + (uni.hinge_margin * 3) / 4 - e1);
  let viol2 = max(0, pos_e + (uni.hinge_margin * 3) / 4 - e2);
  let slush_thresh = pos_e + (uni.hinge_margin >> 1u);

  // Record live gold vs. top neural-error 16x16 histograms across all 4 syntactic banks for per-epoch circuit induction!
  let record_telemetry = ((uni.loop_ctrl >> 19u) & 1u) == 1u;
  if (record_telemetry && tgt >= 2 && u32(tgt) < uni.num_vocab) {
    let tgt_info = vocab_syntax_info[u32(tgt)];
    for (var bk: u32 = 0u; bk < 4u; bk = bk + 1u) {
      let ca = extract_ctx_bank_feature(bk, st0);
      let gb = build_cand_bank_feature(bk, u32(tgt), tgt_info, st0, st1);
      atomicAdd(&ghil_violation_telemetry[bk * 512u + ((ca << 4u) | gb)], 1u);
      if (viol0 > 0 && r0 >= 2 && u32(r0) < uni.num_vocab) {
        let r0_info = vocab_syntax_info[u32(r0)];
        let eb = build_cand_bank_feature(bk, u32(r0), r0_info, st0, st1);
        if (eb != gb) {
          atomicAdd(&ghil_violation_telemetry[bk * 512u + 256u + ((ca << 4u) | eb)], 1u);
        }
      }
    }
  }

  // GPU-Resident GHIL Teacher
  var smt_r: i32 = -1;
  var smt_viol: i32 = 0;
  var best_trig_cid: i32 = -1;

  if (r0 >= 2) {
    let p0 = eval_candidate_ghil_penalty(u32(r0), st0, st1);
    if (p0.x > 0) {
      best_trig_cid = p0.y;
    }
  }
  if (smt_r < 0 && r1 >= 2 && r1 != r0) {
    let p1 = eval_candidate_ghil_penalty(u32(r1), st0, st1);
    if (p1.x > 0) {
      let sv1 = max(0, pos_e + uni.hinge_margin + min(96, p1.x) - e1);
      if (sv1 > smt_viol) { smt_r = r1; smt_viol = sv1; if (best_trig_cid < 0) { best_trig_cid = p1.y; } }
    }
  }
  if (smt_r < 0 && r2 >= 2 && r2 != r0 && r2 != r1) {
    let p2 = eval_candidate_ghil_penalty(u32(r2), st0, st1);
    if (p2.x > 0) {
      let sv2 = max(0, pos_e + uni.hinge_margin + min(72, p2.x) - e2);
      if (sv2 > smt_viol) { smt_r = r2; smt_viol = sv2; if (best_trig_cid < 0) { best_trig_cid = p2.y; } }
    }
  }
  if (record_telemetry && best_trig_cid >= 0 && best_trig_cid < 16) {
    atomicAdd(&ghil_violation_telemetry[2048u + u32(best_trig_cid)], 1u);
  }

  if (smt_r < 0 && smt_cand >= 6 && smt_cand < i32(uni.num_vocab) && smt_cand != tgt && smt_cand != r0 && smt_cand != r1 && smt_cand != r2) {
    let smt_e = out_energies[base + u32(smt_cand)];
    let sv = max(0, pos_e + uni.hinge_margin - smt_e);
    if (sv > 0) {
      smt_r = smt_cand;
      smt_viol = sv;
    }
  }

  let st_base = b * 16u;
  step_stats[st_base] = r0;
  step_stats[st_base + 1u] = select(-1, r1, viol1 > 0);
  step_stats[st_base + 2u] = select(-1, r2, viol2 > 0);
  step_stats[st_base + 3u] = smt_r;
  step_stats[st_base + 4u] = viol0;
  step_stats[st_base + 5u] = smt_viol;
  step_stats[st_base + 6u] = select(0, 1, better_cnt == 0);
  step_stats[st_base + 7u] = select(0, 1, better_cnt < 5);
  step_stats[st_base + 8u] = select(-1, top_r[3], top_e[3] < slush_thresh);
  step_stats[st_base + 9u] = select(-1, top_r[4], top_e[4] < slush_thresh);
  step_stats[st_base + 10u] = select(-1, top_r[5], top_e[5] < slush_thresh);
  step_stats[st_base + 11u] = select(-1, top_r[6], top_e[6] < slush_thresh);
  step_stats[st_base + 12u] = select(-1, top_r[7], top_e[7] < slush_thresh);
  step_stats[st_base + 13u] = select(-1, snow_a, viol0 > 0);
  step_stats[st_base + 14u] = select(-1, snow_b, viol0 > 0);
  step_stats[st_base + 15u] = min(64, margin_cnt);

  ${isBoltz16 ? `
  // Pure-integer Top-16 Boltzmann Partition Distribution (ZERO floats, ZERO exp, exact Cross-Entropy gradient!)
  if (smt_viol > 0 && smt_r >= 0) {
    var has_smt: bool = false;
    for (var k: u32 = 0u; k < 16u; k = k + 1u) { if (top_r[k] == smt_r) { has_smt = true; } }
    if (!has_smt) {
      top_r[15] = smt_r;
      top_e[15] = out_energies[base + u32(smt_r)];
    }
  }
  let temp_step = max(2, uni.hinge_margin / 120);
  let m_shift = max(12, uni.hinge_margin / 10);
  let pos_e_eff = pos_e + m_shift;
  let e_min = min(pos_e_eff, top_e[0]);
  let u_tgt = boltz_exp_q8(pos_e_eff - e_min, temp_step);
  var u_arr = array<i32, 16>(0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0);
  var z_sum: i32 = u_tgt;
  for (var k: u32 = 0u; k < 16u; k = k + 1u) {
    if (top_r[k] >= 0) {
      let uk = boltz_exp_q8(top_e[k] - e_min, temp_step);
      u_arr[k] = uk;
      z_sum = z_sum + uk;
    }
  }
  let safe_z = max(1, z_sum);
  let boltz_base = uni.batch_size * 16u + b * 16u;
  var total_bp: i32 = 0;
  for (var k: u32 = 0u; k < 16u; k = k + 1u) {
    let rk = top_r[k];
    let wk = select(0, (u_arr[k] * 256) / safe_z, rk >= 0 && u_arr[k] > 0);
    let packed_kr = ((u32(wk) & 4095u) << 20u) | (u32(max(0, rk)) & 0xfffffu);
    step_stats[boltz_base + k] = bitcast<i32>(packed_kr);
    if (tgt >= 6 && rk >= 6 && wk >= 24) {
      let bp = select((wk + 32) / 64, max(1, (wk + 32) / 64), k == 0u);
      if (bp > 0) {
        atomicAdd(&grad_b_vec[u32(rk)], bp);
        total_bp = total_bp + bp;
      }
    }
  }
  if (total_bp > 0 && tgt >= 6) {
    atomicSub(&grad_b_vec[u32(tgt)], total_bp);
  }` : `
  var active_pushes: i32 = 0;
  if (viol0 > 0 && r0 >= 0) {
    atomicAdd(&grad_b_vec[u32(r0)], 2);
    active_pushes = active_pushes + 2;
  }
  if (viol1 > 0 && r1 >= 0) {
    atomicAdd(&grad_b_vec[u32(r1)], 1);
    active_pushes = active_pushes + 1;
  }
  if (smt_viol > 0 && smt_r >= 0 && smt_r != r0) {
    atomicAdd(&grad_b_vec[u32(smt_r)], 2);
    active_pushes = active_pushes + 2;
  }
  if (active_pushes > 0) {
    atomicSub(&grad_b_vec[u32(tgt)], active_pushes);
  }`}
}

// --- KERNEL 3A_DEC: Fast GPU Top-8 + Live GPU GHIL Circuit Filter + Pass-2 Bidirectional Critique ---
var<workgroup> sh_topk_id: array<i32, 256>;
var<workgroup> sh_topk_e: array<i32, 256>;

@compute @workgroup_size(128)
fn kernel_select_topk_decode(@builtin(global_invocation_id) gid: vec3<u32>) {
  let b = gid.x;
  if (b >= uni.batch_size) { return; }

  let apply_ghil = ((uni.loop_ctrl >> 17u) & 1u) == 1u;
  let macro_slots = max(1u, (uni.loop_ctrl >> 12u) & 15u);
  let st0 = step_syntax_state[b * 2u];
  let st1 = step_syntax_state[b * 2u + 1u];
  let base = b * uni.num_vocab;
  let draft_id = draft_curr_ids[b];

  var best_ids = array<i32, 8>(-1, -1, -1, -1, -1, -1, -1, -1);
  var best_es = array<i32, 8>(
    2147483647, 2147483647, 2147483647, 2147483647,
    2147483647, 2147483647, 2147483647, 2147483647
  );
  var raw_top_id: i32 = 2;
  var raw_top_e: i32 = 2147483647;
  var ghil_refuted_cnt: i32 = 0;

  let v_start = select(2u, 0u, macro_slots > 1u);
  for (var v: u32 = v_start; v < uni.num_vocab; v = v + 1u) {
    if (v == 1u || v == 3u) { continue; }
    let raw_e = out_energies[base + v];
    if (raw_e < raw_top_e) {
      raw_top_e = raw_e;
      raw_top_id = i32(v);
    }
    var eff_e = raw_e;
    if (apply_ghil && v >= 2u) {
      let pen = eval_candidate_ghil_penalty(v, st0, st1);
      if (pen.x > 0) {
        eff_e = eff_e + pen.x;
        if (raw_e < best_es[7]) {
          ghil_refuted_cnt = ghil_refuted_cnt + 1;
        }
      }
    }
    if (eff_e < best_es[7]) {
      best_es[7] = eff_e;
      best_ids[7] = i32(v);
      for (var k: u32 = 7u; k > 0u; k = k - 1u) {
        if (best_es[k] < best_es[k - 1u]) {
          let te = best_es[k - 1u]; best_es[k - 1u] = best_es[k]; best_es[k] = te;
          let ti = best_ids[k - 1u]; best_ids[k - 1u] = best_ids[k]; best_ids[k] = ti;
        } else {
          break;
        }
      }
    }
  }

  let ob = b * 24u;
  for (var k: u32 = 0u; k < 8u; k = k + 1u) {
    decode_topk_out[ob + k] = best_ids[k];
    decode_topk_out[ob + 8u + k] = best_es[k];
  }
  decode_topk_out[ob + 16u] = raw_top_id;
  decode_topk_out[ob + 17u] = raw_top_e;

  var draft_eff_e: i32 = 2147483647;
  var draft_raw_e: i32 = 2147483647;
  if (draft_id >= 2 && u32(draft_id) < uni.num_vocab) {
    draft_raw_e = out_energies[base + u32(draft_id)];
    draft_eff_e = draft_raw_e;
    if (apply_ghil) {
      let dpen = eval_candidate_ghil_penalty(u32(draft_id), st0, st1);
      draft_eff_e = draft_eff_e + dpen.x;
    }
  }
  decode_topk_out[ob + 18u] = draft_eff_e;
  decode_topk_out[ob + 19u] = ghil_refuted_cnt;
  decode_topk_out[ob + 20u] = out_energies[base + 4u]; // NUM_COPY
  decode_topk_out[ob + 21u] = out_energies[base + 5u]; // ENTITY_COPY
  decode_topk_out[ob + 22u] = out_energies[base + 2u]; // EOS
  decode_topk_out[ob + 23u] = draft_raw_e;
}

// --- KERNEL 3B_1: Top-10 Gibbs "Snow" + Vaguery-Repelling Spherical Codebook & z_hat Gradient! ---
@group(0) @binding(5) var<storage, read> z_hat_tiles: array<i32>;
@group(0) @binding(6) var<storage, read> c_tok_packed: array<u32>;
@group(0) @binding(7) var<storage, read_write> grad_c_tok: array<atomic<i32>>;
@group(0) @binding(8) var<storage, read_write> d_z_hat: array<i32>;

@compute @workgroup_size(256)
fn kernel_bwd_codebook(@builtin(global_invocation_id) gid: vec3<u32>) {
  let idx = gid.y * 65536u + gid.x;
  let total = uni.batch_size * uni.tile_dim;
  if (idx >= total) { return; }

  let b = idx / uni.tile_dim;
  let m = idx % uni.tile_dim;
  let macro_slots = max(1u, (uni.loop_ctrl >> 12u) & 15u);
  let freeze_stub0 = macro_slots > 1u;
  ${isBoltz16 ? `
  let boltz_base = uni.batch_size * 16u + b * 16u;` : `
  let st_base = b * 16u;
  let r0 = step_stats[st_base];
  let r1 = step_stats[st_base + 1u];
  let r2 = step_stats[st_base + 2u];
  let smt_r = step_stats[st_base + 3u];
  let viol0 = step_stats[st_base + 4u];
  let smt_viol = step_stats[st_base + 5u];

  if ((viol0 <= 0 || r0 < 0) && (smt_viol <= 0 || smt_r < 0)) {
    d_z_hat[idx] = 0;
    return;
  }`}

  let zv = z_hat_tiles[idx];
  let tgt = u32(target_ids[b]);
  let c_stride = ${isG8 ? 'uni.tile_dim >> 2u' : isG32 ? 'uni.tile_dim' : 'uni.tile_dim >> 1u'};
  ${isG8 ? 'let mq = m >> 2u; let bsh = (m & 3u) << 3u; let qs = gloat8_qshift();' : isG32 ? '' : 'let mp = m >> 1u; let is_hi = (m & 1u) == 1u;'}

  ${(() => {
    const rdTok = (row) => isG8
      ? `(decode_gloat8_uni(c_tok_packed[${row} * c_stride + mq] >> bsh) >> qs)`
      : isG16
        ? `decode_g16_uni(select(unpack_lo_i16(c_tok_packed[${row} * c_stride + mp]), unpack_hi_i16(c_tok_packed[${row} * c_stride + mp]), is_hi))`
        : isG32
          ? `decode_g32_uni(bitcast<i32>(c_tok_packed[${row} * c_stride + m]))`
          : `select(unpack_lo_i16(c_tok_packed[${row} * c_stride + mp]), unpack_hi_i16(c_tok_packed[${row} * c_stride + mp]), is_hi)`;
    if (isBoltz16) {
      const rdTokQ = (row) => isG32 ? `(${rdTok(row)} >> 6u)` : rdTok(row);
      return `
  let c_pos = ${rdTokQ('tgt')};
  var neg_c_acc: i32 = 0;
  var w_sum: i32 = 0;
  var c_sub_sum: i32 = 0;
  let gc_unit = clamp(zv / 14, -18, 18);

  for (var k: u32 = 0u; k < 16u; k = k + 1u) {
    let pkr = bitcast<u32>(step_stats[boltz_base + k]);
    let wk = i32(pkr >> 20u);
    if (wk <= 0) { continue; }
    let uk = pkr & 0xfffffu;
    if (uk >= uni.num_vocab) { continue; }
    neg_c_acc = neg_c_acc + ${rdTokQ('uk')} * wk;
    w_sum = w_sum + wk;
    var gk = (gc_unit * 5 * wk) / 256;
    if (gk == 0 && wk >= 20 && gc_unit != 0) {
      gk = select(-1, 1, gc_unit > 0);
    }
    if (gk != 0 && (!freeze_stub0 || uk != 0u)) {
      atomicSub(&grad_c_tok[uk * uni.tile_dim + m], gk);
      c_sub_sum = c_sub_sum + gk;
    }
  }
  if (w_sum <= 0) { d_z_hat[idx] = 0; return; }
  if (c_sub_sum != 0 && (!freeze_stub0 || tgt != 0u)) { atomicAdd(&grad_c_tok[tgt * uni.tile_dim + m], c_sub_sum); }
  let dz = clamp((w_sum * c_pos - neg_c_acc) / ${(isG16 || isG32) ? '16384' : '256'}, -180, 180);`;
    }
    return `
  let c_pos = ${rdTok('tgt')};
  var neg_c_acc: i32 = 0;
  var total_w: i32 = 0;
  var c_sub_sum: i32 = 0;
  let gc_unit = clamp(zv / 14, -18, 18);

  if (viol0 > 0 && r0 >= 0) {
    let u0 = u32(r0);
    neg_c_acc = neg_c_acc + ${rdTok('u0')} * 5;
    total_w = total_w + 5;
    let g0 = gc_unit * 2;
    if (g0 != 0 && (!freeze_stub0 || u0 != 0u)) { atomicSub(&grad_c_tok[u0 * uni.tile_dim + m], g0); c_sub_sum = c_sub_sum + g0; }
  }
  if (r1 >= 0) {
    let u1 = u32(r1);
    neg_c_acc = neg_c_acc + ${rdTok('u1')} * 2;
    total_w = total_w + 2;
    if (gc_unit != 0 && (!freeze_stub0 || u1 != 0u)) { atomicSub(&grad_c_tok[u1 * uni.tile_dim + m], gc_unit); c_sub_sum = c_sub_sum + gc_unit; }
  }
  if (r2 >= 0) {
    let u2 = u32(r2);
    neg_c_acc = neg_c_acc + ${rdTok('u2')};
    total_w = total_w + 1;
    let g2 = gc_unit / 2;
    if (g2 != 0 && (!freeze_stub0 || u2 != 0u)) { atomicSub(&grad_c_tok[u2 * uni.tile_dim + m], g2); c_sub_sum = c_sub_sum + g2; }
  }
  for (var sk: u32 = 8u; sk <= 10u; sk = sk + 1u) {
    let rk = step_stats[st_base + sk];
    if (rk >= 0) {
      let uk = u32(rk);
      let gk = gc_unit / 2;
      if (gk != 0 && (!freeze_stub0 || uk != 0u)) { atomicSub(&grad_c_tok[uk * uni.tile_dim + m], gk); c_sub_sum = c_sub_sum + gk; }
    }
  }
  let rs_a = step_stats[st_base + 13u];
  if (rs_a >= 0) {
    let usa = u32(rs_a);
    let gsa = gc_unit / 3;
    if (gsa != 0 && (!freeze_stub0 || usa != 0u)) { atomicSub(&grad_c_tok[usa * uni.tile_dim + m], gsa); c_sub_sum = c_sub_sum + gsa; }
  }
  if (smt_viol > 0 && smt_r >= 0) {
    let us = u32(smt_r);
    neg_c_acc = neg_c_acc + ${rdTok('us')} * 3;
    total_w = total_w + 3;
    if (gc_unit != 0 && (!freeze_stub0 || us != 0u)) { atomicSub(&grad_c_tok[us * uni.tile_dim + m], gc_unit); c_sub_sum = c_sub_sum + gc_unit; }
  }
  if (total_w <= 0) { d_z_hat[idx] = 0; return; }
  if (c_sub_sum != 0 && (!freeze_stub0 || tgt != 0u)) { atomicAdd(&grad_c_tok[tgt * uni.tile_dim + m], c_sub_sum); }
  let c_neg_mean = neg_c_acc / total_w;
  let dz = clamp(${isG32 ? '(c_pos - c_neg_mean) / 4096' : isG16 ? '(c_pos - c_neg_mean) / 64' : 'c_pos - c_neg_mean'}, -180, 180);`;
  })()}
  d_z_hat[idx] = dz;
}
${hasInterLayerGain ? `
// --- KERNEL 3B_1G: Inter-Layer Co-Evolving Sampled GAIN (0 floats, 0 extra weights, 8 storage buffers!) ---
// Evaluates intermediate Banach layer z_hat^(l) against 32 live sampled rivals (8 surviving hard confusions from
// layer l-1 + 8 terminal rivals + 16 Golden-Weyl global probes), computes exact stop-grad Layer-to-Layer GAIN
// delta_G_l = M^(l) - sg(M^(l-1)), updates live co-evolving hard rivals for layer l+1, and outputs Golden-weighted
// Gain-modulated d_z_hat_mid directly injected into BPTT at layer l!
@group(0) @binding(60) var<storage, read> gain_b_out_ro: array<i32>;
@group(0) @binding(61) var<storage, read_write> gain_mid_rivals_rw: array<i32>;  // [BOut * 8]
@group(0) @binding(62) var<storage, read_write> gain_prev_margin_rw: array<i32>; // [BOut * 8]

var<workgroup> sh_gain_z: array<i32, 640>;
var<workgroup> sh_gain_cands: array<i32, 33>;
var<workgroup> sh_gain_e: array<i32, 33>;
var<workgroup> sh_gain_w: array<i32, 33>;
var<workgroup> sh_gain_red: array<i32, 256>;
var<workgroup> sh_gain_ctrl: array<i32, 2>; // [0]=w_sum, [1]=eff_q4

@compute @workgroup_size(256)
fn kernel_interlayer_sampled_gain(
  @builtin(local_invocation_id) lid: vec3<u32>,
  @builtin(workgroup_id) wid: vec3<u32>
) {
  let bo = wid.y * 256u + wid.x;
  let lx = lid.x;
  ${isG8 ? 'let qs = gloat8_qshift(); sh_g8_lut[lx] = uni.gloat_lut[lx >> 2u][lx & 3u]; workgroupBarrier();'
    : isG16 ? 'sh_g16_mant[lx] = uni.gloat_lut[lx >> 2u][lx & 3u]; workgroupBarrier();'
    : isG32 ? 'sh_g32_mant[lx] = uni.gloat_lut[lx >> 2u][lx & 3u]; workgroupBarrier();' : ''}
  if (bo >= uni.batch_size) { return; }

  let tile_d = uni.tile_dim;
  let cur_l = max(1u, uni.loop_ctrl & 15u);
  let tgt = target_ids[bo];
  let valid_tgt = tgt > 0 && u32(tgt) < uni.num_vocab;

  // 1. Build 33-token co-evolving sample set [0=tgt, 1..8=prev-layer hard confusions, 9..16=terminal top-8, 17..32=Weyl probes]
  if (lx == 0u) {
    if (valid_tgt) {
      sh_gain_cands[0] = tgt;
      for (var k: u32 = 1u; k < 33u; k = k + 1u) { sh_gain_cands[k] = -1; }
      let v_max = i32(uni.num_vocab);
      let v_span = max(1u, uni.num_vocab - 2u);
      let seed_h = (bo * 2654435761u) ^ (cur_l * 2246822519u) ^ (u32(tgt) * 668265263u) ^ (u32(max(1, uni.lr_div_code)) * 3266489917u);
      let st_base = bo * 16u;
      ${isBoltz16 ? 'let b_base = uni.batch_size * 16u + bo * 16u;' : ''}

      for (var k: u32 = 0u; k < 8u; k = k + 1u) {
        var prev_c: i32 = -1;
        if (cur_l > 1u) {
          prev_c = gain_mid_rivals_rw[bo * 8u + k];
        } else {
          ${isBoltz16
            ? 'let pkr = bitcast<u32>(step_stats[b_base + k]); prev_c = select(-1, i32(pkr & 0xfffffu), (pkr >> 20u) > 0u);'
            : 'prev_c = select(step_stats[st_base + 8u + (k - 3u)], step_stats[st_base + k], k < 3u);'}
        }
        sh_gain_cands[1u + k] = prev_c;

        ${isBoltz16
          ? 'let pkr2 = bitcast<u32>(step_stats[b_base + 8u + k]); sh_gain_cands[9u + k] = select(-1, i32(pkr2 & 0xfffffu), (pkr2 >> 20u) > 0u);'
          : 'sh_gain_cands[9u + k] = select(step_stats[st_base + 8u + (k - 3u)], step_stats[st_base + k], k < 3u);'}
      }
      for (var k: u32 = 0u; k < 16u; k = k + 1u) {
        sh_gain_cands[17u + k] = 2 + i32((seed_h + k * 1640531527u) % v_span);
      }
      // Deduplicate & sanitize [1..32]
      for (var i: u32 = 1u; i < 33u; i = i + 1u) {
        let c = sh_gain_cands[i];
        if (c < 2 || c >= v_max || c == tgt) {
          sh_gain_cands[i] = -1;
        } else {
          for (var j: u32 = 1u; j < i; j = j + 1u) {
            if (sh_gain_cands[j] == c) { sh_gain_cands[i] = -1; break; }
          }
        }
      }
    } else {
      for (var k: u32 = 0u; k < 33u; k = k + 1u) { sh_gain_cands[k] = -1; }
      gain_prev_margin_rw[bo * 8u + 7u] = 0;
    }
  }

  var mz: u32 = lx;
  loop {
    if (mz >= tile_d) { break; }
    sh_gain_z[mz] = select(0, z_hat_tiles[bo * tile_d + mz], valid_tgt);
    mz = mz + 256u;
  }
  workgroupBarrier();

  let c_stride = ${isG8 ? 'tile_d >> 2u' : isG32 ? 'tile_d' : 'tile_d >> 1u'};
  let q_unit_div = ${isG8 ? '(1 << qs)' : (isG16 || isG32) ? '64' : '1'};
  let mlp_div = max(1, uni.tile_div);

  // 2. Score exact pure-integer energy E^(l)(v) on all 33 sampled candidates in parallel (100% uniform barrier flow!)
  for (var c: u32 = 0u; c < 33u; c = c + 1u) {
    let cid = sh_gain_cands[c];
    var p_dot: i32 = 0;
    if (valid_tgt && cid >= 0) {
      let cu = u32(cid);
      var m: u32 = lx;
      loop {
        if (m >= tile_d) { break; }
        ${isG8
          ? 'let tv = sh_g8_lut[(c_tok_packed[cu * c_stride + (m >> 2u)] >> ((m & 3u) << 3u)) & 255u];'
          : isG16
            ? 'let pw = c_tok_packed[cu * c_stride + (m >> 1u)]; let tv = decode_g16_sram(select(unpack_lo_i16(pw), unpack_hi_i16(pw), (m & 1u) == 1u));'
            : isG32
              ? 'let tv = decode_g32_sram(bitcast<i32>(c_tok_packed[cu * c_stride + m])) >> 6u;'
              : 'let pw = c_tok_packed[cu * c_stride + (m >> 1u)]; let tv = select(unpack_lo_i16(pw), unpack_hi_i16(pw), (m & 1u) == 1u);'}
        p_dot = p_dot + sh_gain_z[m] * tv;
        m = m + 256u;
      }
    }
    sh_gain_red[lx] = p_dot;
    workgroupBarrier();
    if (lx < 128u) { sh_gain_red[lx] = sh_gain_red[lx] + sh_gain_red[lx + 128u]; }
    workgroupBarrier();
    if (lx < 64u) { sh_gain_red[lx] = sh_gain_red[lx] + sh_gain_red[lx + 64u]; }
    workgroupBarrier();
    if (lx < 32u) { sh_gain_red[lx] = sh_gain_red[lx] + sh_gain_red[lx + 32u]; }
    workgroupBarrier();
    if (lx < 16u) { sh_gain_red[lx] = sh_gain_red[lx] + sh_gain_red[lx + 16u]; }
    workgroupBarrier();
    if (lx < 8u) { sh_gain_red[lx] = sh_gain_red[lx] + sh_gain_red[lx + 8u]; }
    workgroupBarrier();
    if (lx < 4u) { sh_gain_red[lx] = sh_gain_red[lx] + sh_gain_red[lx + 4u]; }
    workgroupBarrier();
    if (lx < 2u) { sh_gain_red[lx] = sh_gain_red[lx] + sh_gain_red[lx + 2u]; }
    workgroupBarrier();
    if (lx == 0u) {
      if (valid_tgt && cid >= 0) {
        let tot_dot = sh_gain_red[0] + sh_gain_red[1];
        let res = (tot_dot / q_unit_div) / mlp_div;
        sh_gain_e[c] = gain_b_out_ro[u32(cid)] - res;
      } else {
        sh_gain_e[c] = 2147483647;
      }
    }
    workgroupBarrier();
  }

  // 3. Thread 0: compute Layer-to-Layer GAIN delta_G_l = M^(l) - sg(M^(l-1)), propagate top-8 live confusions, and compute Q8 Boltzmann weights!
  if (lx == 0u) {
    if (!valid_tgt) {
      sh_gain_ctrl[0] = 0;
      sh_gain_ctrl[1] = 0;
    } else {
      var top8_id = array<i32, 8>(-1, -1, -1, -1, -1, -1, -1, -1);
      var top8_e = array<i32, 8>(2147483647, 2147483647, 2147483647, 2147483647, 2147483647, 2147483647, 2147483647, 2147483647);
      for (var c: u32 = 1u; c < 33u; c = c + 1u) {
        let cid = sh_gain_cands[c];
        if (cid < 0) { continue; }
        let ce = sh_gain_e[c];
        if (ce < top8_e[7]) {
          top8_e[7] = ce;
          top8_id[7] = cid;
          for (var k: u32 = 7u; k > 0u; k = k - 1u) {
            if (top8_e[k] < top8_e[k - 1u]) {
              let te = top8_e[k - 1u]; top8_e[k - 1u] = top8_e[k]; top8_e[k] = te;
              let ti = top8_id[k - 1u]; top8_id[k - 1u] = top8_id[k]; top8_id[k] = ti;
            } else { break; }
          }
        }
      }
      for (var k: u32 = 0u; k < 8u; k = k + 1u) {
        gain_mid_rivals_rw[bo * 8u + k] = top8_id[k];
      }

      let pos_e = sh_gain_e[0];
      let best_r_e = top8_e[0];
      let margin_l = select(0, clamp(best_r_e - pos_e, -2000, 2000), top8_id[0] >= 0);
      let prev_m = select(margin_l - 16, gain_prev_margin_rw[bo * 8u], cur_l > 1u);
      let delta_g = margin_l - prev_m;
      let slot_l = min(3u, cur_l);
      gain_prev_margin_rw[bo * 8u] = margin_l;
      gain_prev_margin_rw[bo * 8u + slot_l] = delta_g;
      gain_prev_margin_rw[bo * 8u + 3u + slot_l] = select(0, 1, margin_l > 0);
      gain_prev_margin_rw[bo * 8u + 7u] = 1;

      let temp_step = max(2, uni.hinge_margin / 120);
      let m_shift = max(12, uni.hinge_margin / 10);
      let pos_e_eff = pos_e + m_shift;
      let e_min = min(pos_e_eff, best_r_e);
      let u_tgt = boltz_exp_q8(pos_e_eff - e_min, temp_step);
      var z_sum: i32 = u_tgt;
      sh_gain_w[0] = 0;
      for (var c: u32 = 1u; c < 33u; c = c + 1u) {
        if (sh_gain_cands[c] >= 0) {
          let uc = boltz_exp_q8(sh_gain_e[c] - e_min, temp_step);
          sh_gain_w[c] = uc;
          z_sum = z_sum + uc;
        } else {
          sh_gain_w[c] = 0;
        }
      }
      let safe_z = max(1, z_sum);
      var w_sum: i32 = 0;
      for (var c: u32 = 1u; c < 33u; c = c + 1u) {
        let wc = select(0, (sh_gain_w[c] * 256) / safe_z, sh_gain_w[c] > 0);
        sh_gain_w[c] = wc;
        w_sum = w_sum + wc;
      }

      // Golden Fibonacci Auxiliary Depth Weights (1 : 2 : 3 / 16, ~0.35x total vs 1.0x terminal) x Gain-Inversion Modulator!
      let depth_q4 = select(select(1, 2, cur_l == 2u), 3, cur_l >= 3u);
      var gain_mod_q4: i32 = 12;
      if (cur_l > 1u && delta_g <= 0) { gain_mod_q4 = 18; }
      else if (cur_l > 1u && delta_g < 16) { gain_mod_q4 = 14; }
      else if (cur_l > 1u && delta_g >= 32 && margin_l > m_shift) { gain_mod_q4 = 6; }
      sh_gain_ctrl[0] = w_sum;
      sh_gain_ctrl[1] = max(1, (depth_q4 * gain_mod_q4) / 16);
    }
  }
  workgroupBarrier();

  let w_sum = sh_gain_ctrl[0];
  let eff_q4 = sh_gain_ctrl[1];
  let tgt_u = u32(max(0, tgt));
  var m_out: u32 = lx;
  loop {
    if (m_out >= tile_d) { break; }
    if (!valid_tgt || w_sum <= 0 || eff_q4 <= 0) {
      d_z_hat[bo * tile_d + m_out] = 0;
    } else {
      ${isG8
        ? 'let c_pos = sh_g8_lut[(c_tok_packed[tgt_u * c_stride + (m_out >> 2u)] >> ((m_out & 3u) << 3u)) & 255u];'
        : isG16
          ? 'let pw0 = c_tok_packed[tgt_u * c_stride + (m_out >> 1u)]; let c_pos = decode_g16_sram(select(unpack_lo_i16(pw0), unpack_hi_i16(pw0), (m_out & 1u) == 1u));'
          : isG32
            ? 'let c_pos = decode_g32_sram(bitcast<i32>(c_tok_packed[tgt_u * c_stride + m_out])) >> 6u;'
            : 'let pw0 = c_tok_packed[tgt_u * c_stride + (m_out >> 1u)]; let c_pos = select(unpack_lo_i16(pw0), unpack_hi_i16(pw0), (m_out & 1u) == 1u);'}
      var neg_acc: i32 = 0;
      for (var c: u32 = 1u; c < 33u; c = c + 1u) {
        let wc = sh_gain_w[c];
        if (wc <= 0) { continue; }
        let cu = u32(sh_gain_cands[c]);
        ${isG8
          ? 'let cv = sh_g8_lut[(c_tok_packed[cu * c_stride + (m_out >> 2u)] >> ((m_out & 3u) << 3u)) & 255u];'
          : isG16
            ? 'let pwc = c_tok_packed[cu * c_stride + (m_out >> 1u)]; let cv = decode_g16_sram(select(unpack_lo_i16(pwc), unpack_hi_i16(pwc), (m_out & 1u) == 1u));'
            : isG32
              ? 'let cv = decode_g32_sram(bitcast<i32>(c_tok_packed[cu * c_stride + m_out])) >> 6u;'
              : 'let pwc = c_tok_packed[cu * c_stride + (m_out >> 1u)]; let cv = select(unpack_lo_i16(pwc), unpack_hi_i16(pwc), (m_out & 1u) == 1u);'}
        neg_acc = neg_acc + cv * wc;
      }
      let dz_raw = (w_sum * c_pos - neg_acc) / ${(isG16 || isG32) ? '16384' : (isG8 ? '(256 << qs)' : '256')};
      d_z_hat[bo * tile_d + m_out] = clamp((dz_raw * eff_q4) / 16, -144, 144);
    }
    m_out = m_out + 256u;
  }
}` : ''}

// --- KERNEL 3B_2 (16x16 Shared-SRAM Batch-Tiled Transpose GEMM + Fused Activation Cache!) ---
@group(0) @binding(9) var<storage, read> dec_state_all: array<i32>;
@group(0) @binding(10) var<storage, read> enc_state_all: array<i32>;
@group(0) @binding(11) var<storage, read> w_tile_proj_packed: array<u32>;
@group(0) @binding(12) var<storage, read_write> d_delta_buf: array<i32>;        // [B * H] reusable zero-atomic activation/delta scratch!
@group(0) @binding(13) var<storage, read_write> d_dec_buf: array<i32>;          // [B * H]
@group(0) @binding(14) var<storage, read_write> d_enc_buf: array<i32>;          // [B * H]

@group(0) @binding(52) var<storage, read> bwd_active_stream_ids_ro: array<u32>; // [K_act] active stream indices for Sparse-MoE BPTT!

// Shared SRAM tiles for 16x32 @ 32x16 Backward-DX pure-integer transpose GEMMs (<= 6 KB per pipeline, ZERO atomics!)
var<workgroup> sh_dx_a: array<i32, 512>;
var<workgroup> sh_dx_b: array<i32, 512>;
var<workgroup> sh_dx_c: array<i32, 512>;

@compute @workgroup_size(16, 16)
fn kernel_bwd_tile_proj_dx_gemm_16x16(
  @builtin(local_invocation_id) lid: vec3<u32>,
  @builtin(workgroup_id) wid: vec3<u32>
) {
  let lx = lid.x;
  let ly = lid.y;
  let b = wid.y * 16u + ly;
  let ds = uni.stream_dim;
  let active_p = arrayLength(&bwd_active_stream_ids_ro);
  let raw_h_base = wid.x * 16u;
  let slot_p = raw_h_base / ds;
  let loc_h = raw_h_base - slot_p * ds;
  let valid_slot = slot_p < active_p;
  let real_p = bwd_active_stream_ids_ro[min(slot_p, active_p - 1u)];
  let h_base = real_p * ds + loc_h;
  let h = h_base + lx;
  let has_b = valid_slot && (b < uni.batch_size);
  let has_h = valid_slot && (h < uni.hid_dim);
  let tile_d = uni.tile_dim;
  let macro_slots = max(1u, (uni.loop_ctrl >> 12u) & 15u);
  let w_stride = ${isG8 ? 'uni.hid_dim >> 2u' : isG32 ? 'uni.hid_dim' : 'uni.hid_dim >> 1u'};
  let num_tiles = (tile_d + 31u) / 32u;
  let tid = ly * 16u + lx;
  ${isG8 ? 'let qs = gloat8_qshift(); sh_g8_lut[tid] = uni.gloat_lut[tid >> 2u][tid & 3u]; workgroupBarrier();'
    : isG16 ? 'sh_g16_mant[tid] = uni.gloat_lut[tid >> 2u][tid & 3u]; workgroupBarrier();'
    : isG32 ? 'sh_g32_mant[tid] = uni.gloat_lut[tid >> 2u][tid & 3u]; workgroupBarrier();' : ''}

  let q_band = real_p & 3u;
  let s1 = select(1, -1, (q_band & 1u) == 1u);
  let s2 = select(1, -1, (q_band & 2u) == 2u);
  let s3 = s1 * s2;

  let km = tid >> 3u;
  let khp = tid & 7u;
  ${isG8 ? 'let hq_col = (h_base >> 2u) + (khp >> 1u); let bsh = (khp & 1u) << 4u;' : isG32 ? 'let hw_col = h_base + (khp << 1u);' : 'let hp_col = (h_base >> 1u) + khp;'}

  var sum_wt: i32 = 0;
  ${isG32 ? 'var sum_wt_lo: i32 = 0;' : ''}

  for (var t: u32 = 0u; t < num_tiles; t = t + 1u) {
    let m_base = t * 32u;
    let m0 = m_base + (lx << 1u);
    if (has_b && (m0 + 1u) < tile_d) {
      if (macro_slots == 1u) {
        let base_z = b * tile_d + m0;
        sh_dx_a[ly * 32u + (lx << 1u)] = d_z_hat[base_z];
        sh_dx_a[ly * 32u + (lx << 1u) + 1u] = d_z_hat[base_z + 1u];
      } else {
        let base_m0 = b * macro_slots * tile_d + m0;
        let d0_0 = d_z_hat[base_m0];
        let d1_0 = select(0, d_z_hat[base_m0 + tile_d], macro_slots > 1u);
        let d2_0 = select(0, d_z_hat[base_m0 + tile_d * 2u], macro_slots > 2u);
        let d3_0 = select(0, d_z_hat[base_m0 + tile_d * 3u], macro_slots > 3u);
        sh_dx_a[ly * 32u + (lx << 1u)] = (d0_0 + d1_0 * s1 + d2_0 * s2 + d3_0 * s3) / 2;

        let base_m1 = base_m0 + 1u;
        let d0_1 = d_z_hat[base_m1];
        let d1_1 = select(0, d_z_hat[base_m1 + tile_d], macro_slots > 1u);
        let d2_1 = select(0, d_z_hat[base_m1 + tile_d * 2u], macro_slots > 2u);
        let d3_1 = select(0, d_z_hat[base_m1 + tile_d * 3u], macro_slots > 3u);
        sh_dx_a[ly * 32u + (lx << 1u) + 1u] = (d0_1 + d1_1 * s1 + d2_1 * s2 + d3_1 * s3) / 2;
      }
    } else {
      sh_dx_a[ly * 32u + (lx << 1u)] = 0; sh_dx_a[ly * 32u + (lx << 1u) + 1u] = 0;
    }

    let row_m = m_base + km;
    ${isG8 ? `
    if (valid_slot && row_m < tile_d && hq_col < w_stride) {
      let pw = w_tile_proj_packed[row_m * w_stride + hq_col];
      sh_dx_b[km * 16u + (khp << 1u)] = sh_g8_lut[(pw >> bsh) & 255u];
      sh_dx_b[km * 16u + (khp << 1u) + 1u] = sh_g8_lut[(pw >> (bsh + 8u)) & 255u];
    } else {
      sh_dx_b[km * 16u + (khp << 1u)] = 0; sh_dx_b[km * 16u + (khp << 1u) + 1u] = 0;
    }` : isG32 ? `
    if (valid_slot && row_m < tile_d && (hw_col + 1u) < w_stride) {
      sh_dx_b[km * 16u + (khp << 1u)] = decode_g32_sram(bitcast<i32>(w_tile_proj_packed[row_m * w_stride + hw_col]));
      sh_dx_b[km * 16u + (khp << 1u) + 1u] = decode_g32_sram(bitcast<i32>(w_tile_proj_packed[row_m * w_stride + hw_col + 1u]));
    } else {
      sh_dx_b[km * 16u + (khp << 1u)] = 0; sh_dx_b[km * 16u + (khp << 1u) + 1u] = 0;
    }` : `
    if (valid_slot && row_m < tile_d && hp_col < w_stride) {
      let pw = w_tile_proj_packed[row_m * w_stride + hp_col];
      sh_dx_b[km * 16u + (khp << 1u)] = ${isG16 ? 'decode_g16_sram(unpack_lo_i16(pw))' : 'unpack_lo_i16(pw)'};
      sh_dx_b[km * 16u + (khp << 1u) + 1u] = ${isG16 ? 'decode_g16_sram(unpack_hi_i16(pw))' : 'unpack_hi_i16(pw)'};
    } else {
      sh_dx_b[km * 16u + (khp << 1u)] = 0; sh_dx_b[km * 16u + (khp << 1u) + 1u] = 0;
    }`}
    workgroupBarrier();

    let ab = ly * 32u;
    ${isG16 ? `var dot_t: i32 = 0; for (var k: u32 = 0u; k < 32u; k = k + 1u) { dot_t = dot_t + sh_dx_a[ab + k] * sh_dx_b[k * 16u + lx]; } sum_wt = sum_wt + (dot_t / 16);`
      : isG32 ? `var t_hi: i32 = 0; var t_lo: i32 = 0; for (var k: u32 = 0u; k < 32u; k = k + 1u) { let dv = sh_dx_a[ab + k]; let wv = sh_dx_b[k * 16u + lx]; let wh = wv >> 6u; t_hi = t_hi + dv * wh; t_lo = t_lo + dv * (wv - (wh << 6u)); } sum_wt = sum_wt + (t_hi >> 2u); sum_wt_lo = sum_wt_lo + t_lo;`
      : `for (var k: u32 = 0u; k < 32u; k = k + 1u) { sum_wt = sum_wt + sh_dx_a[ab + k] * sh_dx_b[k * 16u + lx]; }`}
    workgroupBarrier();
  }

  if (has_b && has_h) {
    let idx = b * uni.hid_dim + h;
    let accum_mid = ((uni.loop_ctrl >> 31u) & 1u) == 1u;
    let is_dec_mid = ((uni.loop_ctrl >> 18u) & 1u) == 1u;
    let dh_fused = clamp(${isG32 ? '(sum_wt + (sum_wt_lo >> 8u)) / 2048' : `sum_wt / ${isG8 ? '(128 << qs)' : isG16 ? '512' : '128'}`}, -144, 144);
    if (accum_mid) {
      if (is_dec_mid) {
        d_dec_buf[idx] = clamp(d_dec_buf[idx] + (dh_fused * 13) / 16, -144, 144);
      } else {
        d_enc_buf[idx] = clamp(d_enc_buf[idx] + (dh_fused * 6) / 16, -144, 144);
      }
    } else {
      let enc_loops = (uni.loop_ctrl >> 4u) & 15u;
      let dec_loops = (uni.loop_ctrl >> 8u) & 15u;
      let stride_bh = uni.batch_size * uni.hid_dim;
      let dec_v = dec_state_all[dec_loops * stride_bh + idx];
      let enc_v = enc_state_all[enc_loops * stride_bh + idx];
      d_delta_buf[idx] = (dec_v * 13 + enc_v * 6) / 16;
      d_dec_buf[idx] = (dh_fused * 13) / 16;
      d_enc_buf[idx] = (dh_fused * 6) / 16;
    }
  }
}

// --- KERNEL 3C_PREP: Zero-Contention 1-Owner Loop Activation-Derivative & Bias-Grad Prep (Unified Dec & Enc!) ---
@group(0) @binding(15) var<storage, read> w_loop_packed: array<u32>;
@group(0) @binding(16) var<storage, read> w_cross_packed: array<u32>;
@group(0) @binding(17) var<storage, read_write> d_prev_buf: array<i32>;
${exactLoopAdjoint ? '@group(0) @binding(53) var<storage, read_write> d_anchor_buf: array<i32>; // [B * H] exact anchor_v skip-connection adjoint for L=1!' : ''}

@compute @workgroup_size(256)
fn kernel_bwd_loop_prep(@builtin(global_invocation_id) gid: vec3<u32>) {
  let raw_h = gid.x;
  let ds = uni.stream_dim;
  let active_p = arrayLength(&bwd_active_stream_ids_ro);
  let active_h = active_p * ds;
  if (raw_h >= active_h) { return; }
  let slot_p = raw_h / ds;
  let h = bwd_active_stream_ids_ro[slot_p] * ds + (raw_h - slot_p * ds);
  if (h >= uni.hid_dim) { return; }

  let cur_l = uni.loop_ctrl & 15u;
  let is_dec = ((uni.loop_ctrl >> 18u) & 1u) == 1u;
  let delta_w = select(select(4, 8, cur_l == 0u), select(4, 6, cur_l == 0u), is_dec);
  let stride_bh = uni.batch_size * uni.hid_dim;
  let out_slot_base = (cur_l + 1u) * stride_bh;

  var b_acc: i32 = 0;
  for (var b: u32 = 0u; b < uni.batch_size; b = b + 1u) {
    let idx = b * uni.hid_dim + h;
    let d_out = d_dec_buf[idx];
    var dd: i32 = 0;
    if (d_out != 0) {
      let y_out = dec_state_all[out_slot_base + idx];
      let act_g = golden_act_grad_q3(y_out);
      dd = clamp((d_out * act_g * delta_w) / 32, -64, 64);
      b_acc = b_acc + dd;
    }
    d_delta_buf[idx] = dd;
  }
  if (b_acc != 0) {
    atomicAdd(&grad_b_vec[h], b_acc);
  }
}

// --- KERNEL 3C_DX: 16x16 Shared-SRAM Batch-Tiled Fused Self+Cross Transpose GEMM for 2-Stage Decoder BPTT! ---
@compute @workgroup_size(16, 16)
fn kernel_bwd_dec_loop_dx_gemm_16x16(
  @builtin(local_invocation_id) lid: vec3<u32>,
  @builtin(workgroup_id) wid: vec3<u32>
) {
  let lx = lid.x;
  let ly = lid.y;
  let slot_z = wid.z;
  let active_p = arrayLength(&bwd_active_stream_ids_ro);
  let valid_slot = slot_z < active_p;
  let p = bwd_active_stream_ids_ro[min(slot_z, active_p - 1u)];
  let ds = uni.stream_dim;
  let k_col = wid.x * 16u + lx;
  let b = wid.y * 16u + ly;
  let has_b = valid_slot && (b < uni.batch_size);
  let has_k = valid_slot && (k_col < ds);
  let cur_l = uni.loop_ctrl & 15u;
  let w_stride = ${isG8 ? 'ds >> 2u' : isG32 ? 'ds' : 'ds >> 1u'};
  let num_tiles = (ds + 31u) / 32u;
  let bh_off = b * uni.hid_dim + p * ds;
  let p_w_off = p * ds * w_stride;

  let tid = ly * 16u + lx;
  ${isG8 ? 'let qs = gloat8_qshift(); sh_g8_lut[tid] = uni.gloat_lut[tid >> 2u][tid & 3u]; workgroupBarrier();'
    : isG16 ? 'sh_g16_mant[tid] = uni.gloat_lut[tid >> 2u][tid & 3u]; workgroupBarrier();'
    : isG32 ? 'sh_g32_mant[tid] = uni.gloat_lut[tid >> 2u][tid & 3u]; workgroupBarrier();' : ''}
  let ki = tid >> 3u;
  let khp = tid & 7u;
  ${isG8 ? 'let kq_col = (wid.x << 2u) + (khp >> 1u); let bsh = (khp & 1u) << 4u;' : isG32 ? 'let kw_col = (wid.x << 4u) + (khp << 1u);' : 'let kp_col = (wid.x << 3u) + khp;'}

  var sum_dec_t: i32 = 0;
  var sum_enc_t: i32 = 0;
  ${isG32 ? 'var sum_dec_lo: i32 = 0; var sum_enc_lo: i32 = 0;' : ''}

  for (var t: u32 = 0u; t < num_tiles; t = t + 1u) {
    let i_base = t * 32u;
    let i0 = i_base + (lx << 1u);
    if (has_b && (i0 + 1u) < ds) {
      sh_dx_a[ly * 32u + (lx << 1u)] = d_delta_buf[bh_off + i0];
      sh_dx_a[ly * 32u + (lx << 1u) + 1u] = d_delta_buf[bh_off + i0 + 1u];
    } else {
      sh_dx_a[ly * 32u + (lx << 1u)] = 0; sh_dx_a[ly * 32u + (lx << 1u) + 1u] = 0;
    }

    let row_i = i_base + ki;
    ${isG8 ? `
    if (valid_slot && row_i < ds && kq_col < w_stride) {
      let w_off = p_w_off + row_i * w_stride + kq_col;
      let pw_s = w_loop_packed[w_off]; let pw_c = w_cross_packed[w_off];
      sh_dx_b[ki * 16u + (khp << 1u)] = sh_g8_lut[(pw_s >> bsh) & 255u];
      sh_dx_b[ki * 16u + (khp << 1u) + 1u] = sh_g8_lut[(pw_s >> (bsh + 8u)) & 255u];
      sh_dx_c[ki * 16u + (khp << 1u)] = sh_g8_lut[(pw_c >> bsh) & 255u];
      sh_dx_c[ki * 16u + (khp << 1u) + 1u] = sh_g8_lut[(pw_c >> (bsh + 8u)) & 255u];
    } else {
      sh_dx_b[ki * 16u + (khp << 1u)] = 0; sh_dx_b[ki * 16u + (khp << 1u) + 1u] = 0;
      sh_dx_c[ki * 16u + (khp << 1u)] = 0; sh_dx_c[ki * 16u + (khp << 1u) + 1u] = 0;
    }` : isG32 ? `
    if (valid_slot && row_i < ds && (kw_col + 1u) < w_stride) {
      let w_off = p_w_off + row_i * w_stride + kw_col;
      sh_dx_b[ki * 16u + (khp << 1u)] = decode_g32_sram(bitcast<i32>(w_loop_packed[w_off]));
      sh_dx_b[ki * 16u + (khp << 1u) + 1u] = decode_g32_sram(bitcast<i32>(w_loop_packed[w_off + 1u]));
      sh_dx_c[ki * 16u + (khp << 1u)] = decode_g32_sram(bitcast<i32>(w_cross_packed[w_off]));
      sh_dx_c[ki * 16u + (khp << 1u) + 1u] = decode_g32_sram(bitcast<i32>(w_cross_packed[w_off + 1u]));
    } else {
      sh_dx_b[ki * 16u + (khp << 1u)] = 0; sh_dx_b[ki * 16u + (khp << 1u) + 1u] = 0;
      sh_dx_c[ki * 16u + (khp << 1u)] = 0; sh_dx_c[ki * 16u + (khp << 1u) + 1u] = 0;
    }` : `
    if (valid_slot && row_i < ds && kp_col < w_stride) {
      let w_off = p_w_off + row_i * w_stride + kp_col;
      let pw_s = w_loop_packed[w_off]; let pw_c = w_cross_packed[w_off];
      sh_dx_b[ki * 16u + (khp << 1u)] = ${isG16 ? 'decode_g16_sram(unpack_lo_i16(pw_s))' : 'unpack_lo_i16(pw_s)'};
      sh_dx_b[ki * 16u + (khp << 1u) + 1u] = ${isG16 ? 'decode_g16_sram(unpack_hi_i16(pw_s))' : 'unpack_hi_i16(pw_s)'};
      sh_dx_c[ki * 16u + (khp << 1u)] = ${isG16 ? 'decode_g16_sram(unpack_lo_i16(pw_c))' : 'unpack_lo_i16(pw_c)'};
      sh_dx_c[ki * 16u + (khp << 1u) + 1u] = ${isG16 ? 'decode_g16_sram(unpack_hi_i16(pw_c))' : 'unpack_hi_i16(pw_c)'};
    } else {
      sh_dx_b[ki * 16u + (khp << 1u)] = 0; sh_dx_b[ki * 16u + (khp << 1u) + 1u] = 0;
      sh_dx_c[ki * 16u + (khp << 1u)] = 0; sh_dx_c[ki * 16u + (khp << 1u) + 1u] = 0;
    }`}
    workgroupBarrier();

    let ab = ly * 32u;
    ${isG16 ? `var sd_t: i32 = 0; var se_t: i32 = 0; for (var k: u32 = 0u; k < 32u; k = k + 1u) { let dd = sh_dx_a[ab + k]; sd_t = sd_t + dd * sh_dx_b[k * 16u + lx]; se_t = se_t + dd * sh_dx_c[k * 16u + lx]; } sum_dec_t = sum_dec_t + (sd_t / 16); sum_enc_t = sum_enc_t + (se_t / 16);`
      : isG32 ? `var sdh: i32 = 0; var sdl: i32 = 0; var seh: i32 = 0; var sel: i32 = 0; for (var k: u32 = 0u; k < 32u; k = k + 1u) { let dd = sh_dx_a[ab + k]; let wb = sh_dx_b[k * 16u + lx]; let wbh = wb >> 6u; sdh = sdh + dd * wbh; sdl = sdl + dd * (wb - (wbh << 6u)); let wc = sh_dx_c[k * 16u + lx]; let wch = wc >> 6u; seh = seh + dd * wch; sel = sel + dd * (wc - (wch << 6u)); } sum_dec_t = sum_dec_t + (sdh >> 2u); sum_dec_lo = sum_dec_lo + sdl; sum_enc_t = sum_enc_t + (seh >> 2u); sum_enc_lo = sum_enc_lo + sel;`
      : `for (var k: u32 = 0u; k < 32u; k = k + 1u) { let dd = sh_dx_a[ab + k]; sum_dec_t = sum_dec_t + dd * sh_dx_b[k * 16u + lx]; sum_enc_t = sum_enc_t + dd * sh_dx_c[k * 16u + lx]; }`}
    workgroupBarrier();
  }

  if (has_b && has_k) {
    ${isG32 ? 'sum_dec_t = sum_dec_t + (sum_dec_lo >> 8u); sum_enc_t = sum_enc_t + (sum_enc_lo >> 8u);' : ''}
    let d_cur = d_dec_buf[bh_off + k_col];
    let self_w = select(select(2, 8, cur_l == 1u), 6, cur_l == 0u);
    let d_res = (d_cur * self_w) / 16;
    let div_q = ${loopDxDivExpr};
    ${exactLoopAdjoint ? `let dec_loops = (uni.loop_ctrl >> 8u) & 15u;
    let is_first_rev = ((uni.loop_ctrl >> 17u) & 1u) == 1u;
    var d_anc_add: i32 = 0;
    if (cur_l >= 2u) {
      let anc_term = (d_cur * 6) / 16;
      if (is_first_rev) { d_anchor_buf[bh_off + k_col] = anc_term; }
      else { d_anchor_buf[bh_off + k_col] = clamp(d_anchor_buf[bh_off + k_col] + anc_term, -110, 110); }
    } else if (cur_l == 1u && dec_loops >= 3u) {
      d_anc_add = d_anchor_buf[bh_off + k_col];
    }
    d_prev_buf[bh_off + k_col] = clamp(d_res + d_anc_add + (sum_dec_t / div_q), -110, 110);`
      : 'd_prev_buf[bh_off + k_col] = clamp(d_res + (sum_dec_t / div_q), -110, 110);'}
    let enc_skip = (d_cur * 4) / 16;
    let enc_add = enc_skip + (sum_enc_t / div_q);
    if (enc_add != 0) {
      d_enc_buf[bh_off + k_col] = clamp(d_enc_buf[bh_off + k_col] + enc_add, -110, 110);
    }
  }
}

@group(0) @binding(48) var<storage, read_write> d_cross_sum_rw: array<i32>; // [B * H] exact sum_l d_delta[l] for 1-shot W_cross BPTT!
@group(0) @binding(49) var<storage, read> d_cross_sum_ro: array<i32>;       // [B * H] read-only sum_l d_delta[l]

// --- KERNEL 3C_PREP_PREPROJ: Decoder Loop Prep + Race-Free Accumulation of sum_l d_delta[l] ---
@compute @workgroup_size(256)
fn kernel_bwd_dec_loop_prep_preproj(@builtin(global_invocation_id) gid: vec3<u32>) {
  let raw_h = gid.x;
  let ds = uni.stream_dim;
  let active_p = arrayLength(&bwd_active_stream_ids_ro);
  let active_h = active_p * ds;
  if (raw_h >= active_h) { return; }
  let slot_p = raw_h / ds;
  let h = bwd_active_stream_ids_ro[slot_p] * ds + (raw_h - slot_p * ds);
  if (h >= uni.hid_dim) { return; }

  let cur_l = uni.loop_ctrl & 15u;
  let is_first_rev = ((uni.loop_ctrl >> 17u) & 1u) == 1u;
  let delta_w = select(4, 6, cur_l == 0u);
  let stride_bh = uni.batch_size * uni.hid_dim;
  let out_slot_base = (cur_l + 1u) * stride_bh;

  var b_acc: i32 = 0;
  for (var b: u32 = 0u; b < uni.batch_size; b = b + 1u) {
    let idx = b * uni.hid_dim + h;
    let d_out = d_dec_buf[idx];
    var dd: i32 = 0;
    if (d_out != 0) {
      let y_out = dec_state_all[out_slot_base + idx];
      let act_g = golden_act_grad_q3(y_out);
      dd = clamp((d_out * act_g * delta_w) / 32, -64, 64);
      b_acc = b_acc + dd;
    }
    d_delta_buf[idx] = dd;
    if (is_first_rev) {
      d_cross_sum_rw[idx] = dd;
    } else {
      d_cross_sum_rw[idx] = clamp(d_cross_sum_rw[idx] + dd, -192, 192);
    }
  }
  if (b_acc != 0) {
    atomicAdd(&grad_b_vec[h], b_acc);
  }
}

// --- KERNEL 3C_SELF_DX: 1-Matrix Self-Only Transpose GEMM for Pre-Projected Decoder Loops (2x faster!) ---
@compute @workgroup_size(16, 16)
fn kernel_bwd_dec_self_dx_gemm_16x16(
  @builtin(local_invocation_id) lid: vec3<u32>,
  @builtin(workgroup_id) wid: vec3<u32>
) {
  let lx = lid.x;
  let ly = lid.y;
  let slot_z = wid.z;
  let active_p = arrayLength(&bwd_active_stream_ids_ro);
  let valid_slot = slot_z < active_p;
  let p = bwd_active_stream_ids_ro[min(slot_z, active_p - 1u)];
  let ds = uni.stream_dim;
  let k_col = wid.x * 16u + lx;
  let b = wid.y * 16u + ly;
  let has_b = valid_slot && (b < uni.batch_size);
  let has_k = valid_slot && (k_col < ds);
  let cur_l = uni.loop_ctrl & 15u;
  let w_stride = ${isG8 ? 'ds >> 2u' : isG32 ? 'ds' : 'ds >> 1u'};
  let num_tiles = (ds + 31u) / 32u;
  let bh_off = b * uni.hid_dim + p * ds;
  let p_w_off = p * ds * w_stride;

  let tid = ly * 16u + lx;
  ${isG8 ? 'let qs = gloat8_qshift(); sh_g8_lut[tid] = uni.gloat_lut[tid >> 2u][tid & 3u]; workgroupBarrier();'
    : isG16 ? 'sh_g16_mant[tid] = uni.gloat_lut[tid >> 2u][tid & 3u]; workgroupBarrier();'
    : isG32 ? 'sh_g32_mant[tid] = uni.gloat_lut[tid >> 2u][tid & 3u]; workgroupBarrier();' : ''}
  let ki = tid >> 3u;
  let khp = tid & 7u;
  ${isG8 ? 'let kq_col = (wid.x << 2u) + (khp >> 1u); let bsh = (khp & 1u) << 4u;' : isG32 ? 'let kw_col = (wid.x << 4u) + (khp << 1u);' : 'let kp_col = (wid.x << 3u) + khp;'}

  var sum_dec_t: i32 = 0;
  ${isG32 ? 'var sum_dec_lo: i32 = 0;' : ''}

  for (var t: u32 = 0u; t < num_tiles; t = t + 1u) {
    let i_base = t * 32u;
    let i0 = i_base + (lx << 1u);
    if (has_b && (i0 + 1u) < ds) {
      sh_dx_a[ly * 32u + (lx << 1u)] = d_delta_buf[bh_off + i0];
      sh_dx_a[ly * 32u + (lx << 1u) + 1u] = d_delta_buf[bh_off + i0 + 1u];
    } else {
      sh_dx_a[ly * 32u + (lx << 1u)] = 0; sh_dx_a[ly * 32u + (lx << 1u) + 1u] = 0;
    }

    let row_i = i_base + ki;
    ${isG8 ? `
    if (valid_slot && row_i < ds && kq_col < w_stride) {
      let pw_s = w_loop_packed[p_w_off + row_i * w_stride + kq_col];
      sh_dx_b[ki * 16u + (khp << 1u)] = sh_g8_lut[(pw_s >> bsh) & 255u];
      sh_dx_b[ki * 16u + (khp << 1u) + 1u] = sh_g8_lut[(pw_s >> (bsh + 8u)) & 255u];
    } else {
      sh_dx_b[ki * 16u + (khp << 1u)] = 0; sh_dx_b[ki * 16u + (khp << 1u) + 1u] = 0;
    }` : isG32 ? `
    if (valid_slot && row_i < ds && (kw_col + 1u) < w_stride) {
      let w_off = p_w_off + row_i * w_stride + kw_col;
      sh_dx_b[ki * 16u + (khp << 1u)] = decode_g32_sram(bitcast<i32>(w_loop_packed[w_off]));
      sh_dx_b[ki * 16u + (khp << 1u) + 1u] = decode_g32_sram(bitcast<i32>(w_loop_packed[w_off + 1u]));
    } else {
      sh_dx_b[ki * 16u + (khp << 1u)] = 0; sh_dx_b[ki * 16u + (khp << 1u) + 1u] = 0;
    }` : `
    if (valid_slot && row_i < ds && kp_col < w_stride) {
      let pw_s = w_loop_packed[p_w_off + row_i * w_stride + kp_col];
      sh_dx_b[ki * 16u + (khp << 1u)] = ${isG16 ? 'decode_g16_sram(unpack_lo_i16(pw_s))' : 'unpack_lo_i16(pw_s)'};
      sh_dx_b[ki * 16u + (khp << 1u) + 1u] = ${isG16 ? 'decode_g16_sram(unpack_hi_i16(pw_s))' : 'unpack_hi_i16(pw_s)'};
    } else {
      sh_dx_b[ki * 16u + (khp << 1u)] = 0; sh_dx_b[ki * 16u + (khp << 1u) + 1u] = 0;
    }`}
    workgroupBarrier();

    let ab = ly * 32u;
    ${isG16 ? `var sd_t: i32 = 0; for (var k: u32 = 0u; k < 32u; k = k + 1u) { sd_t = sd_t + sh_dx_a[ab + k] * sh_dx_b[k * 16u + lx]; } sum_dec_t = sum_dec_t + (sd_t / 16);`
      : isG32 ? `var sdh: i32 = 0; var sdl: i32 = 0; for (var k: u32 = 0u; k < 32u; k = k + 1u) { let dd = sh_dx_a[ab + k]; let wb = sh_dx_b[k * 16u + lx]; let wbh = wb >> 6u; sdh = sdh + dd * wbh; sdl = sdl + dd * (wb - (wbh << 6u)); } sum_dec_t = sum_dec_t + (sdh >> 2u); sum_dec_lo = sum_dec_lo + sdl;`
      : `for (var k: u32 = 0u; k < 32u; k = k + 1u) { sum_dec_t = sum_dec_t + sh_dx_a[ab + k] * sh_dx_b[k * 16u + lx]; }`}
    workgroupBarrier();
  }

  if (has_b && has_k) {
    ${isG32 ? 'sum_dec_t = sum_dec_t + (sum_dec_lo >> 8u);' : ''}
    let d_cur = d_dec_buf[bh_off + k_col];
    let self_w = select(select(2, 8, cur_l == 1u), 6, cur_l == 0u);
    let d_res = (d_cur * self_w) / 16;
    let div_q = ${loopDxDivExpr};
    ${exactLoopAdjoint ? `let dec_loops = (uni.loop_ctrl >> 8u) & 15u;
    let is_first_rev = ((uni.loop_ctrl >> 17u) & 1u) == 1u;
    var d_anc_add: i32 = 0;
    if (cur_l >= 2u) {
      let anc_term = (d_cur * 6) / 16;
      if (is_first_rev) { d_anchor_buf[bh_off + k_col] = anc_term; }
      else { d_anchor_buf[bh_off + k_col] = clamp(d_anchor_buf[bh_off + k_col] + anc_term, -110, 110); }
    } else if (cur_l == 1u && dec_loops >= 3u) {
      d_anc_add = d_anchor_buf[bh_off + k_col];
    }
    d_prev_buf[bh_off + k_col] = clamp(d_res + d_anc_add + (sum_dec_t / div_q), -110, 110);`
      : 'd_prev_buf[bh_off + k_col] = clamp(d_res + (sum_dec_t / div_q), -110, 110);'}
    let enc_skip = (d_cur * 4) / 16;
    if (enc_skip != 0) {
      d_enc_buf[bh_off + k_col] = clamp(d_enc_buf[bh_off + k_col] + enc_skip, -110, 110);
    }
  }
}

// --- KERNEL 3C_CROSS_ONCE_DX: Single 1-Shot W_cross^T * (sum_l d_delta[l]) Backprop into d_enc_buf! ---
@compute @workgroup_size(16, 16)
fn kernel_bwd_cross_dx_gemm_16x16(
  @builtin(local_invocation_id) lid: vec3<u32>,
  @builtin(workgroup_id) wid: vec3<u32>
) {
  let lx = lid.x;
  let ly = lid.y;
  let slot_z = wid.z;
  let active_p = arrayLength(&bwd_active_stream_ids_ro);
  let valid_slot = slot_z < active_p;
  let p = bwd_active_stream_ids_ro[min(slot_z, active_p - 1u)];
  let ds = uni.stream_dim;
  let k_col = wid.x * 16u + lx;
  let b = wid.y * 16u + ly;
  let has_b = valid_slot && (b < uni.batch_size);
  let has_k = valid_slot && (k_col < ds);
  let w_stride = ${isG8 ? 'ds >> 2u' : isG32 ? 'ds' : 'ds >> 1u'};
  let num_tiles = (ds + 31u) / 32u;
  let bh_off = b * uni.hid_dim + p * ds;
  let p_w_off = p * ds * w_stride;

  let tid = ly * 16u + lx;
  ${isG8 ? 'let qs = gloat8_qshift(); sh_g8_lut[tid] = uni.gloat_lut[tid >> 2u][tid & 3u]; workgroupBarrier();'
    : isG16 ? 'sh_g16_mant[tid] = uni.gloat_lut[tid >> 2u][tid & 3u]; workgroupBarrier();'
    : isG32 ? 'sh_g32_mant[tid] = uni.gloat_lut[tid >> 2u][tid & 3u]; workgroupBarrier();' : ''}
  let ki = tid >> 3u;
  let khp = tid & 7u;
  ${isG8 ? 'let kq_col = (wid.x << 2u) + (khp >> 1u); let bsh = (khp & 1u) << 4u;' : isG32 ? 'let kw_col = (wid.x << 4u) + (khp << 1u);' : 'let kp_col = (wid.x << 3u) + khp;'}

  var sum_enc_t: i32 = 0;
  ${isG32 ? 'var sum_enc_lo: i32 = 0;' : ''}

  for (var t: u32 = 0u; t < num_tiles; t = t + 1u) {
    let i_base = t * 32u;
    let i0 = i_base + (lx << 1u);
    if (has_b && (i0 + 1u) < ds) {
      sh_dx_a[ly * 32u + (lx << 1u)] = d_cross_sum_ro[bh_off + i0];
      sh_dx_a[ly * 32u + (lx << 1u) + 1u] = d_cross_sum_ro[bh_off + i0 + 1u];
    } else {
      sh_dx_a[ly * 32u + (lx << 1u)] = 0; sh_dx_a[ly * 32u + (lx << 1u) + 1u] = 0;
    }

    let row_i = i_base + ki;
    ${isG8 ? `
    if (valid_slot && row_i < ds && kq_col < w_stride) {
      let pw_c = w_cross_packed[p_w_off + row_i * w_stride + kq_col];
      sh_dx_b[ki * 16u + (khp << 1u)] = sh_g8_lut[(pw_c >> bsh) & 255u];
      sh_dx_b[ki * 16u + (khp << 1u) + 1u] = sh_g8_lut[(pw_c >> (bsh + 8u)) & 255u];
    } else {
      sh_dx_b[ki * 16u + (khp << 1u)] = 0; sh_dx_b[ki * 16u + (khp << 1u) + 1u] = 0;
    }` : isG32 ? `
    if (valid_slot && row_i < ds && (kw_col + 1u) < w_stride) {
      let w_off = p_w_off + row_i * w_stride + kw_col;
      sh_dx_b[ki * 16u + (khp << 1u)] = decode_g32_sram(bitcast<i32>(w_cross_packed[w_off]));
      sh_dx_b[ki * 16u + (khp << 1u) + 1u] = decode_g32_sram(bitcast<i32>(w_cross_packed[w_off + 1u]));
    } else {
      sh_dx_b[ki * 16u + (khp << 1u)] = 0; sh_dx_b[ki * 16u + (khp << 1u) + 1u] = 0;
    }` : `
    if (valid_slot && row_i < ds && kp_col < w_stride) {
      let pw_c = w_cross_packed[p_w_off + row_i * w_stride + kp_col];
      sh_dx_b[ki * 16u + (khp << 1u)] = ${isG16 ? 'decode_g16_sram(unpack_lo_i16(pw_c))' : 'unpack_lo_i16(pw_c)'};
      sh_dx_b[ki * 16u + (khp << 1u) + 1u] = ${isG16 ? 'decode_g16_sram(unpack_hi_i16(pw_c))' : 'unpack_hi_i16(pw_c)'};
    } else {
      sh_dx_b[ki * 16u + (khp << 1u)] = 0; sh_dx_b[ki * 16u + (khp << 1u) + 1u] = 0;
    }`}
    workgroupBarrier();

    let ab = ly * 32u;
    ${isG16 ? `var se_t: i32 = 0; for (var k: u32 = 0u; k < 32u; k = k + 1u) { se_t = se_t + sh_dx_a[ab + k] * sh_dx_b[k * 16u + lx]; } sum_enc_t = sum_enc_t + (se_t / 16);`
      : isG32 ? `var seh: i32 = 0; var sel: i32 = 0; for (var k: u32 = 0u; k < 32u; k = k + 1u) { let dd = sh_dx_a[ab + k]; let wc = sh_dx_b[k * 16u + lx]; let wch = wc >> 6u; seh = seh + dd * wch; sel = sel + dd * (wc - (wch << 6u)); } sum_enc_t = sum_enc_t + (seh >> 2u); sum_enc_lo = sum_enc_lo + sel;`
      : `for (var k: u32 = 0u; k < 32u; k = k + 1u) { sum_enc_t = sum_enc_t + sh_dx_a[ab + k] * sh_dx_b[k * 16u + lx]; }`}
    workgroupBarrier();
  }

  if (has_b && has_k) {
    ${isG32 ? 'sum_enc_t = sum_enc_t + (sum_enc_lo >> 8u);' : ''}
    let div_q = ${loopDxDivExpr};
    let enc_add = sum_enc_t / div_q;
    if (enc_add != 0) {
      d_enc_buf[bh_off + k_col] = clamp(d_enc_buf[bh_off + k_col] + enc_add, -110, 110);
    }
  }
}

@group(0) @binding(50) var<storage, read> w_fwht_bwd_ro: array<i32>;          // [H] spectral gains in [-42, 42]
@group(0) @binding(51) var<storage, read_write> grad_w_fwht_rw: array<atomic<i32>>; // [H] spectral gain gradient
var<workgroup> sh_bwd_fwht_d: array<i32, 128>;
var<workgroup> sh_bwd_fwht_y: array<i32, 128>;

fn fwht_bwd_pow2_u32(n: u32) -> u32 {
  if (n >= 128u) { return 128u; }
  if (n >= 64u) { return 64u; }
  if (n >= 32u) { return 32u; }
  if (n >= 16u) { return 16u; }
  if (n >= 8u) { return 8u; }
  return 4u;
}

// --- KERNEL 3C_FWHT_BWD: Exact Self-Adjoint P-Point FWHT Adjoint + Exact Spectral Pre-Mix Inversion (0 floats, 5 storage buffers!) ---
@compute @workgroup_size(128, 1, 1)
fn kernel_bwd_fwht_stream_mix(
  @builtin(local_invocation_id) lid: vec3<u32>,
  @builtin(workgroup_id) wid: vec3<u32>
) {
  let tid = lid.x;
  let active_p = arrayLength(&bwd_active_stream_ids_ro);
  let p_pow = fwht_bwd_pow2_u32(active_p);
  let lanes_per_wg = 128u / p_pow;
  let lane = tid / p_pow;
  let p_slot = tid - lane * p_pow;
  let real_p = bwd_active_stream_ids_ro[min(p_slot, active_p - 1u)];
  let ds = uni.stream_dim;
  let i = wid.x * lanes_per_wg + lane;
  let has_i = (i < ds) && (p_slot < active_p);
  let cur_l = uni.loop_ctrl & 15u;
  let stride_bh = uni.batch_size * uni.hid_dim;
  let out_slot_base = (cur_l + 1u) * stride_bh;
  let w_idx = real_p * ds + i;
  let w_f = select(0, clamp(w_fwht_bwd_ro[w_idx], -42, 42), has_i);
  let inv_den = 256 + w_f; // strictly in [214, 298], never zero!
  let div_fwht = i32(p_pow << 8u);
  let div_gw = i32(p_pow << 3u);

  let b_start = wid.y * 16u;
  var gw_acc: i32 = 0;

  for (var db: u32 = 0u; db < 16u; db = db + 1u) {
    let b = b_start + db;
    let valid_bi = (b < uni.batch_size) && has_i;
    let bh_off = b * uni.hid_dim + real_p * ds + i;
    let dy_orig = select(0, d_prev_buf[bh_off], valid_bi);
    let y_post = select(0, dec_state_all[out_slot_base + bh_off], valid_bi);
    sh_bwd_fwht_d[tid] = dy_orig;
    sh_bwd_fwht_y[tid] = y_post;
    workgroupBarrier();

    // Joint Forward FWHT on dy and post-mix y across active streams
    var step_h: u32 = 1u;
    loop {
      if (step_h >= p_pow) { break; }
      let partner_tid = lane * p_pow + (p_slot ^ step_h);
      let da = sh_bwd_fwht_d[tid];
      let dbv = sh_bwd_fwht_d[partner_tid];
      let ya = sh_bwd_fwht_y[tid];
      let yb = sh_bwd_fwht_y[partner_tid];
      let is_lo = (p_slot & step_h) == 0u;
      let dn = select(dbv - da, da + dbv, is_lo);
      let yn = select(yb - ya, ya + yb, is_lo);
      workgroupBarrier();
      sh_bwd_fwht_d[tid] = dn;
      sh_bwd_fwht_y[tid] = yn;
      workgroupBarrier();
      step_h = step_h << 1u;
    }

    let d_hat = sh_bwd_fwht_d[tid];
    let y_hat = sh_bwd_fwht_y[tid];
    let x_hat = (y_hat * 256) / inv_den;
    if (valid_bi) {
      let ds_c = clamp(d_hat, -8192, 8192);
      let xs_c = clamp(x_hat, -16384, 16384);
      gw_acc = gw_acc + clamp((ds_c * xs_c) / div_gw, -128, 128);
    }
    sh_bwd_fwht_d[tid] = d_hat * w_f;
    workgroupBarrier();

    // Self-Adjoint Inverse FWHT on w * FWHT(dy)
    step_h = 1u;
    loop {
      if (step_h >= p_pow) { break; }
      let partner_tid = lane * p_pow + (p_slot ^ step_h);
      let da = sh_bwd_fwht_d[tid];
      let dbv = sh_bwd_fwht_d[partner_tid];
      let dn = select(dbv - da, da + dbv, (p_slot & step_h) == 0u);
      workgroupBarrier();
      sh_bwd_fwht_d[tid] = dn;
      workgroupBarrier();
      step_h = step_h << 1u;
    }

    if (valid_bi) {
      let dx_mix = clamp(sh_bwd_fwht_d[tid] / div_fwht, -48, 48);
      d_prev_buf[bh_off] = clamp(dy_orig + dx_mix, -110, 110);
    }
    workgroupBarrier();
  }

  if (has_i && gw_acc != 0) {
    atomicAdd(&grad_w_fwht_rw[w_idx], gw_acc);
  }
}

// --- KERNEL 3D_DX: 16x16 Shared-SRAM Batch-Tiled Transpose GEMM for 2-Stage Encoder BPTT! ---
@compute @workgroup_size(16, 16)
fn kernel_bwd_enc_loop_dx_gemm_16x16(
  @builtin(local_invocation_id) lid: vec3<u32>,
  @builtin(workgroup_id) wid: vec3<u32>
) {
  let lx = lid.x;
  let ly = lid.y;
  let slot_z = wid.z;
  let active_p = arrayLength(&bwd_active_stream_ids_ro);
  let valid_slot = slot_z < active_p;
  let p = bwd_active_stream_ids_ro[min(slot_z, active_p - 1u)];
  let ds = uni.stream_dim;
  let k_col = wid.x * 16u + lx;
  let b = wid.y * 16u + ly;
  let has_b = valid_slot && (b < uni.batch_size);
  let has_k = valid_slot && (k_col < ds);
  let cur_l = uni.loop_ctrl & 15u;
  let w_stride = ${isG8 ? 'ds >> 2u' : isG32 ? 'ds' : 'ds >> 1u'};
  let num_tiles = (ds + 31u) / 32u;
  let bh_off = b * uni.hid_dim + p * ds;
  let p_w_off = p * ds * w_stride;

  let tid = ly * 16u + lx;
  ${isG8 ? 'let qs = gloat8_qshift(); sh_g8_lut[tid] = uni.gloat_lut[tid >> 2u][tid & 3u]; workgroupBarrier();'
    : isG16 ? 'sh_g16_mant[tid] = uni.gloat_lut[tid >> 2u][tid & 3u]; workgroupBarrier();'
    : isG32 ? 'sh_g32_mant[tid] = uni.gloat_lut[tid >> 2u][tid & 3u]; workgroupBarrier();' : ''}
  let ki = tid >> 3u;
  let khp = tid & 7u;
  ${isG8 ? 'let kq_col = (wid.x << 2u) + (khp >> 1u); let bsh = (khp & 1u) << 4u;' : isG32 ? 'let kw_col = (wid.x << 4u) + (khp << 1u);' : 'let kp_col = (wid.x << 3u) + khp;'}

  var sum_enc_t: i32 = 0;
  ${isG32 ? 'var sum_enc_lo: i32 = 0;' : ''}

  for (var t: u32 = 0u; t < num_tiles; t = t + 1u) {
    let i_base = t * 32u;
    let i0 = i_base + (lx << 1u);
    if (has_b && (i0 + 1u) < ds) {
      sh_dx_a[ly * 32u + (lx << 1u)] = d_delta_buf[bh_off + i0];
      sh_dx_a[ly * 32u + (lx << 1u) + 1u] = d_delta_buf[bh_off + i0 + 1u];
    } else {
      sh_dx_a[ly * 32u + (lx << 1u)] = 0; sh_dx_a[ly * 32u + (lx << 1u) + 1u] = 0;
    }

    let row_i = i_base + ki;
    ${isG8 ? `
    if (valid_slot && row_i < ds && kq_col < w_stride) {
      let pw_s = w_loop_packed[p_w_off + row_i * w_stride + kq_col];
      sh_dx_b[ki * 16u + (khp << 1u)] = sh_g8_lut[(pw_s >> bsh) & 255u];
      sh_dx_b[ki * 16u + (khp << 1u) + 1u] = sh_g8_lut[(pw_s >> (bsh + 8u)) & 255u];
    } else {
      sh_dx_b[ki * 16u + (khp << 1u)] = 0; sh_dx_b[ki * 16u + (khp << 1u) + 1u] = 0;
    }` : isG32 ? `
    if (valid_slot && row_i < ds && (kw_col + 1u) < w_stride) {
      let w_off = p_w_off + row_i * w_stride + kw_col;
      sh_dx_b[ki * 16u + (khp << 1u)] = decode_g32_sram(bitcast<i32>(w_loop_packed[w_off]));
      sh_dx_b[ki * 16u + (khp << 1u) + 1u] = decode_g32_sram(bitcast<i32>(w_loop_packed[w_off + 1u]));
    } else {
      sh_dx_b[ki * 16u + (khp << 1u)] = 0; sh_dx_b[ki * 16u + (khp << 1u) + 1u] = 0;
    }` : `
    if (valid_slot && row_i < ds && kp_col < w_stride) {
      let pw_s = w_loop_packed[p_w_off + row_i * w_stride + kp_col];
      sh_dx_b[ki * 16u + (khp << 1u)] = ${isG16 ? 'decode_g16_sram(unpack_lo_i16(pw_s))' : 'unpack_lo_i16(pw_s)'};
      sh_dx_b[ki * 16u + (khp << 1u) + 1u] = ${isG16 ? 'decode_g16_sram(unpack_hi_i16(pw_s))' : 'unpack_hi_i16(pw_s)'};
    } else {
      sh_dx_b[ki * 16u + (khp << 1u)] = 0; sh_dx_b[ki * 16u + (khp << 1u) + 1u] = 0;
    }`}
    workgroupBarrier();

    let ab = ly * 32u;
    ${isG16 ? `var se_t: i32 = 0; for (var k: u32 = 0u; k < 32u; k = k + 1u) { se_t = se_t + sh_dx_a[ab + k] * sh_dx_b[k * 16u + lx]; } sum_enc_t = sum_enc_t + (se_t / 16);`
      : isG32 ? `var seh: i32 = 0; var sel: i32 = 0; for (var k: u32 = 0u; k < 32u; k = k + 1u) { let dd = sh_dx_a[ab + k]; let wb = sh_dx_b[k * 16u + lx]; let wbh = wb >> 6u; seh = seh + dd * wbh; sel = sel + dd * (wb - (wbh << 6u)); } sum_enc_t = sum_enc_t + (seh >> 2u); sum_enc_lo = sum_enc_lo + sel;`
      : `for (var k: u32 = 0u; k < 32u; k = k + 1u) { sum_enc_t = sum_enc_t + sh_dx_a[ab + k] * sh_dx_b[k * 16u + lx]; }`}
    workgroupBarrier();
  }

  if (has_b && has_k) {
    ${isG32 ? 'sum_enc_t = sum_enc_t + (sum_enc_lo >> 8u);' : ''}
    let d_cur = d_enc_buf[bh_off + k_col];
    let self_w = select(select(4, 12, cur_l == 1u), 8, cur_l == 0u);
    let d_res = (d_cur * self_w) / 16;
    ${exactLoopAdjoint ? `let enc_loops = (uni.loop_ctrl >> 4u) & 15u;
    let is_first_rev = ((uni.loop_ctrl >> 17u) & 1u) == 1u;
    var d_anc_add: i32 = 0;
    if (cur_l >= 2u) {
      let anc_term = (d_cur * 8) / 16;
      if (is_first_rev) { d_anchor_buf[bh_off + k_col] = anc_term; }
      else { d_anchor_buf[bh_off + k_col] = clamp(d_anchor_buf[bh_off + k_col] + anc_term, -110, 110); }
    } else if (cur_l == 1u && enc_loops >= 3u) {
      d_anc_add = d_anchor_buf[bh_off + k_col];
    }
    d_prev_buf[bh_off + k_col] = clamp(d_res + d_anc_add + (sum_enc_t / ${loopDxDivExpr}), -110, 110);`
      : `d_prev_buf[bh_off + k_col] = clamp(d_res + (sum_enc_t / ${loopDxDivExpr}), -110, 110);`}
  }
}

// --- KERNEL 3E_1_PREP: Zero-Contention 1-Owner Input Projection Activation-Derivative & Bias-Grad Prep ---
@group(0) @binding(28) var<storage, read> w_in_bwd_packed: array<u32>;
@group(0) @binding(29) var<storage, read_write> d_ctx_code: array<atomic<i32>>;

@compute @workgroup_size(256)
fn kernel_bwd_proj_in_prep(@builtin(global_invocation_id) gid: vec3<u32>) {
  let raw_h = gid.x;
  let ds = uni.stream_dim;
  let active_p = arrayLength(&bwd_active_stream_ids_ro);
  let active_h = active_p * ds;
  if (raw_h >= active_h) { return; }
  let slot_p = raw_h / ds;
  let h = bwd_active_stream_ids_ro[slot_p] * ds + (raw_h - slot_p * ds);
  if (h >= uni.hid_dim) { return; }

  var b_acc: i32 = 0;
  for (var b: u32 = 0u; b < uni.batch_size; b = b + 1u) {
    let idx = b * uni.hid_dim + h;
    let d0 = d_prev_buf[idx];
    var dh: i32 = 0;
    if (d0 != 0) {
      let y0 = dec_state_all[idx];
      let act_g = golden_act_grad_q3(y0);
      dh = (d0 * act_g) / 8;
      b_acc = b_acc + dh;
    }
    d_delta_buf[idx] = dh;
  }
  if (b_acc != 0) {
    atomicAdd(&grad_b_vec[h], b_acc);
  }
}

// --- KERNEL 3E_1_DX (ZERO SHARED ATOMICS!): 16x16 Shared-SRAM Batch-Tiled GEMM for W_in^T -> d_ctx_code [B * M]! ---
@compute @workgroup_size(16, 16)
fn kernel_bwd_proj_in_dx_gemm_16x16(
  @builtin(local_invocation_id) lid: vec3<u32>,
  @builtin(workgroup_id) wid: vec3<u32>
) {
  let lx = lid.x;
  let ly = lid.y;
  let b = wid.y * 16u + ly;
  let m = wid.x * 16u + lx;
  let has_b = b < uni.batch_size;
  let tile_d = uni.tile_dim;
  let has_m = m < tile_d;
  let d_in = uni.enc_ctx_dim;
  let use_ff_dx = ((uni.loop_ctrl >> 30u) & 1u) == 1u;
  let col_off = select(0u, tile_d + 64u, use_ff_dx && d_in >= tile_d + 64u + tile_d);
  let w_col_off = ${isG8 ? 'col_off >> 2u' : isG32 ? 'col_off' : 'col_off >> 1u'};
  let w_tile = ${isG8 ? 'tile_d >> 2u' : isG32 ? 'tile_d' : 'tile_d >> 1u'};
  let w_end = w_col_off + w_tile;
  let w_d = ${isG8 ? 'd_in >> 2u' : isG32 ? 'd_in' : 'd_in >> 1u'};
  let active_p = arrayLength(&bwd_active_stream_ids_ro);
  let tiles_per_stream = max(1u, uni.stream_dim / 32u);
  let num_tiles = active_p * tiles_per_stream;
  let b_h_base = b * uni.hid_dim;

  let tid = ly * 16u + lx;
  ${isG8 ? 'let qs = gloat8_qshift(); sh_g8_lut[tid] = uni.gloat_lut[tid >> 2u][tid & 3u]; workgroupBarrier();'
    : isG16 ? 'sh_g16_mant[tid] = uni.gloat_lut[tid >> 2u][tid & 3u]; workgroupBarrier();'
    : isG32 ? 'sh_g32_mant[tid] = uni.gloat_lut[tid >> 2u][tid & 3u]; workgroupBarrier();' : ''}
  let kh = tid >> 3u;
  let kmp = tid & 7u;
  ${isG8 ? 'let mq_col = w_col_off + (wid.x << 2u) + (kmp >> 1u); let bsh = (kmp & 1u) << 4u;' : isG32 ? 'let mw_col = w_col_off + (wid.x << 4u) + (kmp << 1u);' : 'let mp_col = w_col_off + (wid.x << 3u) + kmp;'}

  var sum_wt: i32 = 0;
  ${isG32 ? 'var sum_wt_lo: i32 = 0;' : ''}

  for (var t: u32 = 0u; t < num_tiles; t = t + 1u) {
    let slot_p = t / tiles_per_stream;
    let loc_t = t - slot_p * tiles_per_stream;
    let real_p = bwd_active_stream_ids_ro[slot_p];
    let h_base = real_p * uni.stream_dim + loc_t * 32u;
    let h0 = h_base + (lx << 1u);
    if (has_b && (h0 + 1u) < uni.hid_dim) {
      sh_dx_a[ly * 32u + (lx << 1u)] = d_delta_buf[b_h_base + h0];
      sh_dx_a[ly * 32u + (lx << 1u) + 1u] = d_delta_buf[b_h_base + h0 + 1u];
    } else {
      sh_dx_a[ly * 32u + (lx << 1u)] = 0; sh_dx_a[ly * 32u + (lx << 1u) + 1u] = 0;
    }

    let row_h = h_base + kh;
    ${isG8 ? `
    if (row_h < uni.hid_dim && mq_col < w_end) {
      let pw = w_in_bwd_packed[row_h * w_d + mq_col];
      sh_dx_b[kh * 16u + (kmp << 1u)] = sh_g8_lut[(pw >> bsh) & 255u];
      sh_dx_b[kh * 16u + (kmp << 1u) + 1u] = sh_g8_lut[(pw >> (bsh + 8u)) & 255u];
    } else {
      sh_dx_b[kh * 16u + (kmp << 1u)] = 0; sh_dx_b[kh * 16u + (kmp << 1u) + 1u] = 0;
    }` : isG32 ? `
    if (row_h < uni.hid_dim && (mw_col + 1u) < w_end) {
      let w_off = row_h * w_d + mw_col;
      sh_dx_b[kh * 16u + (kmp << 1u)] = decode_g32_sram(bitcast<i32>(w_in_bwd_packed[w_off]));
      sh_dx_b[kh * 16u + (kmp << 1u) + 1u] = decode_g32_sram(bitcast<i32>(w_in_bwd_packed[w_off + 1u]));
    } else {
      sh_dx_b[kh * 16u + (kmp << 1u)] = 0; sh_dx_b[kh * 16u + (kmp << 1u) + 1u] = 0;
    }` : `
    if (row_h < uni.hid_dim && mp_col < w_end) {
      let pw = w_in_bwd_packed[row_h * w_d + mp_col];
      sh_dx_b[kh * 16u + (kmp << 1u)] = ${isG16 ? 'decode_g16_sram(unpack_lo_i16(pw))' : 'unpack_lo_i16(pw)'};
      sh_dx_b[kh * 16u + (kmp << 1u) + 1u] = ${isG16 ? 'decode_g16_sram(unpack_hi_i16(pw))' : 'unpack_hi_i16(pw)'};
    } else {
      sh_dx_b[kh * 16u + (kmp << 1u)] = 0; sh_dx_b[kh * 16u + (kmp << 1u) + 1u] = 0;
    }`}
    workgroupBarrier();

    let ab = ly * 32u;
    ${isG16 ? `var dot_t: i32 = 0; for (var k: u32 = 0u; k < 32u; k = k + 1u) { dot_t = dot_t + sh_dx_a[ab + k] * sh_dx_b[k * 16u + lx]; } sum_wt = sum_wt + (dot_t / 16);`
      : isG32 ? `var th: i32 = 0; var tl: i32 = 0; for (var k: u32 = 0u; k < 32u; k = k + 1u) { let dv = sh_dx_a[ab + k]; let wv = sh_dx_b[k * 16u + lx]; let wh = wv >> 6u; th = th + dv * wh; tl = tl + dv * (wv - (wh << 6u)); } sum_wt = sum_wt + (th >> 2u); sum_wt_lo = sum_wt_lo + tl;`
      : `for (var k: u32 = 0u; k < 32u; k = k + 1u) { sum_wt = sum_wt + sh_dx_a[ab + k] * sh_dx_b[k * 16u + lx]; }`}
    workgroupBarrier();
  }

  if (has_b && has_m) {
    let ff_h_div = select(1, select(3, 6, uni.hid_dim >= 12000u), uni.hid_dim >= 2048u);
    let out_dx = ${enableLearnedGoldenCursor
      ? (isG32
        ? '(sum_wt + (sum_wt_lo >> 8u)) / select(128 * ff_h_div, 16 * ff_h_div, use_ff_dx)'
        : isG16
          ? 'sum_wt / select(32 * ff_h_div, 4 * ff_h_div, use_ff_dx)'
          : isG8
            ? 'sum_wt / select((8 * ff_h_div) << qs, ff_h_div << qs, use_ff_dx)'
            : 'sum_wt / select(8 * ff_h_div, ff_h_div, use_ff_dx)')
      : (isG32
        ? '(sum_wt + (sum_wt_lo >> 8u)) / select(2048, 16 * ff_h_div, use_ff_dx)'
        : isG16
          ? 'sum_wt / select(512, 4 * ff_h_div, use_ff_dx)'
          : isG8
            ? 'sum_wt / select(128 << qs, ff_h_div << qs, use_ff_dx)'
            : 'sum_wt / select(128, ff_h_div, use_ff_dx)')};
    atomicStore(&d_ctx_code[b * tile_d + m], out_dx);
  }
}

// --- KERNEL 3F_RECT_DW: Zero-Atomic 16x16 Shared-SRAM Tiled Outer-Product GEMM-Grad (W_tile_proj, W_dec_in, W_enc_in)! ---
// 1 thread owns 1 weight (row, col) and writes grad_rect_w[row * cols + col] += acc ONCE with ZERO atomics!
@group(0) @binding(38) var<storage, read> rect_dy: array<i32>;                  // [B * Rows]
@group(0) @binding(39) var<storage, read> rect_x: array<i32>;                   // [B * Cols]
@group(0) @binding(40) var<storage, read_write> grad_rect_w: array<i32>;        // [Rows * Cols] (non-atomic 1-owner!)

var<workgroup> sh_tile_dy: array<i32, 512>;
var<workgroup> sh_tile_x: array<i32, 512>;
var<workgroup> sh_tile_x2: array<i32, 512>;

@compute @workgroup_size(16, 16)
fn kernel_bwd_rect_dw_16x16(
  @builtin(local_invocation_id) lid: vec3<u32>,
  @builtin(workgroup_id) wid: vec3<u32>
) {
  let lx = lid.x;
  let ly = lid.y;
  let rect_kind = uni.loop_ctrl & 3u; // 0 = W_tile_proj [tile_d x hid_dim, /16], 1 = W_in [hid_dim x ctx_d, /8]
  let macro_slots = select(1u, max(1u, (uni.loop_ctrl >> 12u) & 15u), rect_kind == 0u);
  let rows = select(uni.hid_dim, uni.tile_dim, rect_kind == 0u);
  let cols = select(uni.enc_ctx_dim, uni.hid_dim, rect_kind == 0u);
  let div_scale = select(8, 16, rect_kind == 0u);
  let ds = uni.stream_dim;
  let active_p = arrayLength(&bwd_active_stream_ids_ro);
  let raw_x_base = wid.x * 16u;
  let raw_y_base = wid.y * 16u;
  let slot_x = raw_x_base / ds;
  let loc_x = raw_x_base - slot_x * ds;
  let real_px = bwd_active_stream_ids_ro[min(slot_x, active_p - 1u)];
  let slot_y = raw_y_base / ds;
  let loc_y = raw_y_base - slot_y * ds;
  let real_py = bwd_active_stream_ids_ro[min(slot_y, active_p - 1u)];

  let q_band = real_px & 3u;
  let s1 = select(1, -1, (q_band & 1u) == 1u);
  let s2 = select(1, -1, (q_band & 2u) == 2u);
  let s3 = s1 * s2;

  let row_base = select(real_py * ds + loc_y, raw_y_base, rect_kind == 0u);
  let col_base = select(raw_x_base, real_px * ds + loc_x, rect_kind == 0u);
  let valid_stream = select(slot_y < active_p, slot_x < active_p, rect_kind == 0u);
  let row = row_base + ly;
  let row_load = row_base + lx;
  let col = col_base + lx;
  var acc: i32 = 0;

  var b0: u32 = 0u;
  loop {
    if (b0 >= uni.batch_size) { break; }
    // Coalesced 4-byte-stride load along row_load = row_base + lx! sh_tile_dy[ly_b * 16 + lx_r]
    let b_dy = b0 + ly;
    var dy_loaded: i32 = 0;
    if (valid_stream && b_dy < uni.batch_size && row_load < rows) {
      if (macro_slots == 1u) {
        dy_loaded = rect_dy[b_dy * rows + row_load];
      } else {
        let base_r = b_dy * macro_slots * rows + row_load;
        let d0 = rect_dy[base_r];
        let d1 = select(0, rect_dy[base_r + rows], macro_slots > 1u);
        let d2 = select(0, rect_dy[base_r + rows * 2u], macro_slots > 2u);
        let d3 = select(0, rect_dy[base_r + rows * 3u], macro_slots > 3u);
        dy_loaded = (d0 + d1 * s1 + d2 * s2 + d3 * s3) / 2;
      }
    }
    sh_tile_dy[ly * 16u + lx] = dy_loaded;

    // Coalesced load sh_tile_x[ly_b * 16 + lx_c] = rect_x[(b0 + ly) * cols + col]
    sh_tile_x[ly * 16u + lx] = select(0, rect_x[b_dy * cols + col], valid_stream && b_dy < uni.batch_size && col < cols);
    workgroupBarrier();

    for (var kb: u32 = 0u; kb < 16u; kb = kb + 1u) {
      acc = acc + sh_tile_dy[kb * 16u + ly] * sh_tile_x[kb * 16u + lx];
    }
    workgroupBarrier();
    b0 = b0 + 16u;
  }

  let g_delta = acc / div_scale;
  if (valid_stream && row < rows && col < cols && g_delta != 0) {
    let g_idx = row * cols + col;
    grad_rect_w[g_idx] = grad_rect_w[g_idx] + g_delta;
  }
}

// --- KERNEL 3G_STREAM_DW: Zero-Atomic 32x32 (2x2 Register-Blocked) Coalesced Shared-SRAM Outer-Product for 32-Stream Blocks! ---
@group(0) @binding(41) var<storage, read_write> grad_stream_w1: array<i32>;     // [P * Ds * Ds]
@group(0) @binding(42) var<storage, read_write> grad_stream_w2: array<i32>;     // [P * Ds * Ds] (cross-attn when do_cross==1)

@compute @workgroup_size(16, 16)
fn kernel_bwd_stream_dw_16x16(
  @builtin(local_invocation_id) lid: vec3<u32>,
  @builtin(workgroup_id) wid: vec3<u32>
) {
  let lx = lid.x;
  let ly = lid.y;
  let ds = uni.stream_dim;
  let slot_z = wid.z;
  let active_p = arrayLength(&bwd_active_stream_ids_ro);
  if (slot_z >= active_p) { return; }
  let p = bwd_active_stream_ids_ro[slot_z];
  if (p >= uni.num_streams) { return; }

  let row_base = wid.y * 32u;
  let col_base = wid.x * 32u;
  let row0 = row_base + ly;
  let row1 = row0 + 16u;
  let col0 = col_base + lx;
  let col1 = col0 + 16u;
  let rload0 = row_base + lx;
  let rload1 = rload0 + 16u;

  let cur_l = uni.loop_ctrl & 15u;
  let enc_loops = (uni.loop_ctrl >> 4u) & 15u;
  let do_cross = ((uni.loop_ctrl >> 16u) & 1u) == 1u;

  let stride_bh = uni.batch_size * uni.hid_dim;
  let in_base_slot = cur_l * stride_bh;
  let enc_top_slot = enc_loops * stride_bh;
  let p_off = p * ds;

  var a1_00: i32 = 0; var a1_01: i32 = 0; var a1_10: i32 = 0; var a1_11: i32 = 0;
  var a2_00: i32 = 0; var a2_01: i32 = 0; var a2_10: i32 = 0; var a2_11: i32 = 0;

  var b0: u32 = 0u;
  loop {
    if (b0 >= uni.batch_size) { break; }
    let b_cur = b0 + ly;
    let has_b_cur = b_cur < uni.batch_size;
    let bh_p = b_cur * uni.hid_dim + p_off;

    // 100% coalesced 32-element loads for dy [16 x 32] and x [16 x 32] (and x2 when do_cross)
    sh_tile_dy[ly * 32u + lx]       = select(0, d_delta_buf[bh_p + rload0], has_b_cur && rload0 < ds);
    sh_tile_dy[ly * 32u + lx + 16u] = select(0, d_delta_buf[bh_p + rload1], has_b_cur && rload1 < ds);

    let x_base0 = bh_p + col0;
    let x_base1 = bh_p + col1;
    let vx0 = has_b_cur && col0 < ds;
    let vx1 = has_b_cur && col1 < ds;
    sh_tile_x[ly * 32u + lx]        = select(0, dec_state_all[in_base_slot + x_base0], vx0);
    sh_tile_x[ly * 32u + lx + 16u]  = select(0, dec_state_all[in_base_slot + x_base1], vx1);
    if (do_cross) {
      sh_tile_x2[ly * 32u + lx]       = select(0, enc_state_all[enc_top_slot + x_base0], vx0);
      sh_tile_x2[ly * 32u + lx + 16u] = select(0, enc_state_all[enc_top_slot + x_base1], vx1);
    }
    workgroupBarrier();

    for (var kb: u32 = 0u; kb < 16u; kb = kb + 1u) {
      let kb32 = kb * 32u;
      let d0 = sh_tile_dy[kb32 + ly];
      let d1 = sh_tile_dy[kb32 + ly + 16u];
      let x0 = sh_tile_x[kb32 + lx];
      let x1 = sh_tile_x[kb32 + lx + 16u];
      a1_00 = a1_00 + d0 * x0;
      a1_01 = a1_01 + d0 * x1;
      a1_10 = a1_10 + d1 * x0;
      a1_11 = a1_11 + d1 * x1;
      if (do_cross) {
        let e0 = sh_tile_x2[kb32 + lx];
        let e1 = sh_tile_x2[kb32 + lx + 16u];
        a2_00 = a2_00 + d0 * e0;
        a2_01 = a2_01 + d0 * e1;
        a2_10 = a2_10 + d1 * e0;
        a2_11 = a2_11 + d1 * e1;
      }
    }
    workgroupBarrier();
    b0 = b0 + 16u;
  }

  let p_ds_base = p * ds;
  if (row0 < ds && col0 < ds) {
    let idx00 = (p_ds_base + row0) * ds + col0;
    let g = a1_00 / 8; if (g != 0) { grad_stream_w1[idx00] = grad_stream_w1[idx00] + g; }
    if (do_cross) { let g2 = a2_00 / 8; if (g2 != 0) { grad_stream_w2[idx00] = grad_stream_w2[idx00] + g2; } }
  }
  if (row0 < ds && col1 < ds) {
    let idx01 = (p_ds_base + row0) * ds + col1;
    let g = a1_01 / 8; if (g != 0) { grad_stream_w1[idx01] = grad_stream_w1[idx01] + g; }
    if (do_cross) { let g2 = a2_01 / 8; if (g2 != 0) { grad_stream_w2[idx01] = grad_stream_w2[idx01] + g2; } }
  }
  if (row1 < ds && col0 < ds) {
    let idx10 = (p_ds_base + row1) * ds + col0;
    let g = a1_10 / 8; if (g != 0) { grad_stream_w1[idx10] = grad_stream_w1[idx10] + g; }
    if (do_cross) { let g2 = a2_10 / 8; if (g2 != 0) { grad_stream_w2[idx10] = grad_stream_w2[idx10] + g2; } }
  }
  if (row1 < ds && col1 < ds) {
    let idx11 = (p_ds_base + row1) * ds + col1;
    let g = a1_11 / 8; if (g != 0) { grad_stream_w1[idx11] = grad_stream_w1[idx11] + g; }
    if (do_cross) { let g2 = a2_11 / 8; if (g2 != 0) { grad_stream_w2[idx11] = grad_stream_w2[idx11] + g2; } }
  }
}

// 1-cycle Unsigned Gloating-Point (UGloat16) lossless bitwise-NOT reciprocal!
fn ugloat16_recip_u32(u: u32) -> u32 {
  return (~u) & 0xffffu;
}

fn g_harmonic_denom_from_ctrl(ctrl: u32) -> i32 {
  let rung = i32((ctrl >> 20u) & 63u);
  return 89 + clamp(rung, 0, 55);
}

fn walsh_bwd_slot_sign(m: u32, phase_id: u32) -> i32 {
  let parity = countOneBits((m & 31u) & (phase_id & 31u)) & 1u;
  return select(1, -1, parity == 1u);
}

fn walsh_bwd_slot_sign64(m: u32, phase_id: u32) -> i32 {
  let parity = countOneBits((m & 63u) & (phase_id & 63u)) & 1u;
  return select(1, -1, parity == 1u);
}

// --- KERNEL 3E_2: Scatter Walsh-Separated 640d Input Codebook Gradients into 16-Slot C_src or 6-Slot Causal+Draft C_tok! ---
@group(0) @binding(30) var<storage, read> bwd_win_ids: array<i32>;
@group(0) @binding(31) var<storage, read_write> grad_c_in: array<atomic<i32>>;
@group(0) @binding(43) var<storage, read> bwd_seam_weights: array<i32>;

@compute @workgroup_size(256)
fn kernel_bwd_input_codebook(@builtin(global_invocation_id) gid: vec3<u32>) {
  let idx = gid.y * 65536u + gid.x;
  let total = uni.batch_size * uni.tile_dim;
  if (idx >= total) { return; }

  let raw_dc = atomicExchange(&d_ctx_code[idx], 0);
  if (raw_dc == 0) { return; }

  let b = idx / uni.tile_dim;
  let m = idx % uni.tile_dim;
  let is_dec = ((uni.loop_ctrl >> 18u) & 1u) == 1u;
  let v_cap = i32(arrayLength(&grad_c_in) / uni.tile_dim);
  let dc = clamp(raw_dc / 32, -36, 36);
  if (dc == 0) { return; }

  if (is_dec) {
    let wb = b * 6u;
    let dw = array<i32, 6>(9, 5, 3, 2, 5, 3);
    for (var s: u32 = 0u; s < 6u; s = s + 1u) {
      let tid = bwd_win_ids[wb + s];
      if (tid >= 2 && tid < v_cap) {
        let g = (dc * dw[s] * walsh_bwd_slot_sign(m, s)) / 8;
        if (g != 0) { atomicAdd(&grad_c_in[u32(tid) * uni.tile_dim + m], g); }
      }
    }
  } else {
    let sb = b * 16u;
    for (var s: u32 = 0u; s < 16u; s = s + 1u) {
      let sw = bwd_seam_weights[sb + s];
      if (sw > 0) {
        let desc = bwd_win_ids[sb + s];
        let sid = select(-1, desc & 32767, desc >= 0);
        if (sid >= 2 && sid < v_cap) {
          let udesc = u32(desc);
          let is_open = (udesc >> 15u) & 1u;
          let rel_phase = ((udesc >> 19u) & 15u) | ((1u - is_open) << 4u);
          let g = (dc * sw * walsh_bwd_slot_sign(m, rel_phase)) / 8;
          if (g != 0) { atomicAdd(&grad_c_in[u32(sid) * uni.tile_dim + m], g); }
        }
      }
    }
  }
}

// --- KERNEL 3E_3: Inter-Coder Seam Supervision (Updates Learned 640d w_seam + 64d b_seam_struct Toward Gold Aligned French Slot!) ---
@group(0) @binding(44) var<storage, read> seam_bwd_dec_ids: array<i32>;         // [B * 6]
@group(0) @binding(45) var<storage, read> seam_bwd_c_src: array<u32>;           // [V_src * 320]
@group(0) @binding(46) var<storage, read> gold_seam_slots: array<i32>;          // [B] gold aligned slot in [0..15]
@group(0) @binding(47) var<storage, read_write> grad_w_seam: array<atomic<i32>>;// [640]

@compute @workgroup_size(128)
fn kernel_bwd_intercoder_seam(@builtin(global_invocation_id) gid: vec3<u32>) {
  let b = gid.x;
  if (b >= uni.batch_size) { return; }

  let gs = gold_seam_slots[b];
  if (gs < 0 || gs >= 16) { return; }
  let sb = b * 16u;
  let gold_desc = bwd_win_ids[sb + u32(gs)];
  if (gold_desc < 0) { return; }

  // Find highest-routed non-gold slot in seam_weights!
  var rival_s: i32 = -1;
  var rival_w: i32 = -1;
  let gold_w = bwd_seam_weights[sb + u32(gs)];
  for (var s: u32 = 0u; s < 16u; s = s + 1u) {
    if (i32(s) != gs && bwd_win_ids[sb + s] >= 0) {
      let sw = bwd_seam_weights[sb + s];
      if (sw > rival_w) {
        rival_w = sw;
        rival_s = i32(s);
      }
    }
  }
  if (rival_s < 0 || gold_w > rival_w + 2) { return; }

  let riv_desc = bwd_win_ids[sb + u32(rival_s)];
  let u_gold = u32(gold_desc);
  let u_riv = u32(riv_desc);
  let g_rel = min(31u, (u_gold >> 19u) & 31u);
  let r_rel = min(31u, (u_riv >> 19u) & 31u);
  let g_st = min(63u, 32u + ((u_gold >> 16u) & 7u) * 4u + ((u_gold >> 15u) & 1u) * 2u + ((u_gold >> 24u) & 1u));
  let r_st = min(63u, 32u + ((u_riv >> 16u) & 7u) * 4u + ((u_riv >> 15u) & 1u) * 2u + ((u_riv >> 24u) & 1u));

  // Note: kernel_step_biases updates b_target = cur_b + clamp(qb, -1, 1), and higher b_seam_struct = HIGHER routing score!
  if (g_rel != r_rel) {
    atomicAdd(&grad_b_vec[g_rel], 4);
    atomicSub(&grad_b_vec[r_rel], 4);
  }
  if (g_st != r_st) {
    atomicAdd(&grad_b_vec[g_st], 4);
    atomicSub(&grad_b_vec[r_st], 4);
  }

  let tile_d = uni.tile_dim;
  let c_stride = ${isG8 ? 'tile_d >> 2u' : isG32 ? 'tile_d' : 'tile_d >> 1u'};
  let v_src_cap = i32(arrayLength(&seam_bwd_c_src) / c_stride);
  let v_tgt_cap = i32(arrayLength(&c_tok_packed) / c_stride);
  let gid_src = gold_desc & 32767;
  let rid_src = riv_desc & 32767;
  let prev_tgt = seam_bwd_dec_ids[b * 6u];
  if (gid_src < 0 || gid_src >= v_src_cap || rid_src < 0 || rid_src >= v_src_cap || prev_tgt < 0 || prev_tgt >= v_tgt_cap) {
    return;
  }
  ${isG8 ? `
  let qs = gloat8_qshift();
  for (var mq: u32 = 0u; mq < c_stride; mq = mq + 1u) {
    let pq = c_tok_packed[u32(prev_tgt) * c_stride + mq];
    let pg = seam_bwd_c_src[u32(gid_src) * c_stride + mq];
    let pr = seam_bwd_c_src[u32(rid_src) * c_stride + mq];
    let m0 = mq << 2u;
    for (var j: u32 = 0u; j < 4u; j = j + 1u) {
      let sh = j << 3u;
      let vq = decode_gloat8_uni(pq >> sh) >> qs;
      let vg = decode_gloat8_uni(pg >> sh) >> qs;
      let vr = decode_gloat8_uni(pr >> sh) >> qs;
      let dg = (vq * (vg - vr)) / 64;
      if (dg != 0) { atomicAdd(&grad_w_seam[m0 + j], dg); }
    }
  }` : isG32 ? `
  for (var m: u32 = 0u; m < c_stride; m = m + 1u) {
    let vq = decode_g32_uni(bitcast<i32>(c_tok_packed[u32(prev_tgt) * c_stride + m])) / 4096;
    let vg = decode_g32_uni(bitcast<i32>(seam_bwd_c_src[u32(gid_src) * c_stride + m])) / 4096;
    let vr = decode_g32_uni(bitcast<i32>(seam_bwd_c_src[u32(rid_src) * c_stride + m])) / 4096;
    let dg = (vq * (vg - vr)) / 64;
    if (dg != 0) { atomicAdd(&grad_w_seam[m], dg); }
  }` : `
  for (var mp: u32 = 0u; mp < c_stride; mp = mp + 1u) {
    let pq = c_tok_packed[u32(prev_tgt) * c_stride + mp];
    let pg = seam_bwd_c_src[u32(gid_src) * c_stride + mp];
    let pr = seam_bwd_c_src[u32(rid_src) * c_stride + mp];
    let m0 = mp << 1u;
    let vq0 = ${isG16 ? 'decode_g16_uni(unpack_lo_i16(pq)) / 64' : 'unpack_lo_i16(pq)'};
    let vg0 = ${isG16 ? 'decode_g16_uni(unpack_lo_i16(pg)) / 64' : 'unpack_lo_i16(pg)'};
    let vr0 = ${isG16 ? 'decode_g16_uni(unpack_lo_i16(pr)) / 64' : 'unpack_lo_i16(pr)'};
    let vq1 = ${isG16 ? 'decode_g16_uni(unpack_hi_i16(pq)) / 64' : 'unpack_hi_i16(pq)'};
    let vg1 = ${isG16 ? 'decode_g16_uni(unpack_hi_i16(pg)) / 64' : 'unpack_hi_i16(pg)'};
    let vr1 = ${isG16 ? 'decode_g16_uni(unpack_hi_i16(pr)) / 64' : 'unpack_hi_i16(pr)'};
    let dg0 = (vq0 * (vg0 - vr0)) / 64;
    let dg1 = (vq1 * (vg1 - vr1)) / 64;
    if (dg0 != 0) { atomicAdd(&grad_w_seam[m0], dg0); }
    if (dg1 != 0) { atomicAdd(&grad_w_seam[m0 + 1u], dg1); }
  }`}
}

// --- KERNEL 3E_4: Exact Pure-Integer Multi-Head Far-Field Attention Adjoint (Slot Bias + Value/Key Codebook + dQ_proj!) ---
@group(0) @binding(54) var<storage, read> bwd_ff_ids: array<i32>;           // [B * 16]
@group(0) @binding(55) var<storage, read> bwd_ff_c_in: array<u32>;          // [V_side * c_stride]
@group(0) @binding(56) var<storage, read> bwd_ff_cache: array<i32>;         // [B * (2*M + 128)]: q, q_proj, p_{h,f}
@group(0) @binding(57) var<storage, read_write> bwd_ff_dq_rw: array<i32>;   // [B * M] exact dQ_proj for W_ff outer product
@group(0) @binding(58) var<storage, read> bwd_ff_dq_ro: array<i32>;         // [B * M] read-only dQ_proj in kernel_bwd_far_field_dw
@group(0) @binding(59) var<storage, read_write> grad_w_ff: array<i32>;      // [8 * Dh * Dh] non-atomic 1-owner gradient!

var<workgroup> sh_bff_dff: array<i32, 1024>;
var<workgroup> sh_bff_gp: array<i32, 128>;
var<workgroup> sh_bff_gz: array<i32, 128>;
var<workgroup> sh_bff_red: array<i32, 256>;

@compute @workgroup_size(256)
fn kernel_bwd_far_field_slot(
  @builtin(local_invocation_id) lid: vec3<u32>,
  @builtin(workgroup_id) wid: vec3<u32>
) {
  let b = wid.y * 256u + wid.x;
  let lx = lid.x;
  ${isG8 ? 'let qs = gloat8_qshift(); sh_g8_lut[lx] = uni.gloat_lut[lx >> 2u][lx & 3u]; workgroupBarrier();'
    : isG16 ? 'sh_g16_mant[lx] = uni.gloat_lut[lx >> 2u][lx & 3u]; workgroupBarrier();'
    : isG32 ? 'sh_g32_mant[lx] = uni.gloat_lut[lx >> 2u][lx & 3u]; workgroupBarrier();' : ''}
  if (b >= uni.batch_size) { return; }

  let tile_d = uni.tile_dim;
  let dh = tile_d >> 3u;
  let h = lx >> 5u;
  let lane = lx & 31u;
  let h_off = h * dh;
  let red_base = h * 32u;
  let ff_base = b * 16u;
  let cache_stride = tile_d * 2u + 128u;
  let cache_base = b * cache_stride;
  let c_stride = ${isG8 ? 'tile_d >> 2u' : isG32 ? 'tile_d' : 'tile_d >> 1u'};
  let v_cap = i32(arrayLength(&bwd_ff_c_in) / c_stride);
  let v_grad_cap = i32(arrayLength(&grad_c_in) / tile_d);

  // 1. Atomically consume & clear d_ctx_code (= d_ff from W_in[:, ff_off..]^T * d_delta, already scaled to activation range)
  var m_rd: u32 = lx;
  loop {
    if (m_rd >= tile_d) { break; }
    let raw_df = atomicExchange(&d_ctx_code[b * tile_d + m_rd], 0);
    sh_bff_dff[m_rd] = clamp(raw_df, -96, 96);
    m_rd = m_rd + 256u;
  }
  workgroupBarrier();

  var n_far: i32 = 0;
  for (var f: u32 = 0u; f < 16u; f = f + 1u) {
    let fid = bwd_ff_ids[ff_base + f];
    if (fid >= 0 && fid < v_cap) { n_far = n_far + 1; }
  }

  // 2. Per-head slot alignment g_p(h, f) = <d_ff[h], k_{f,h}>
  for (var f: u32 = 0u; f < 16u; f = f + 1u) {
    let fid = bwd_ff_ids[ff_base + f];
    let is_valid = (n_far > 0) && (fid >= 0 && fid < v_cap);
    var part: i32 = 0;
    if (is_valid) {
      var j_d: u32 = lane;
      loop {
        if (j_d >= dh) { break; }
        let km = h_off + j_d;
        ${isG8
          ? 'let kv = sh_g8_lut[(bwd_ff_c_in[u32(fid) * c_stride + (km >> 2u)] >> ((km & 3u) << 3u)) & 255u] >> qs;'
          : isG16
            ? 'let kpw = bwd_ff_c_in[u32(fid) * c_stride + (km >> 1u)]; let kv = decode_g16_sram(select(unpack_lo_i16(kpw), unpack_hi_i16(kpw), (km & 1u) == 1u)) / 64;'
            : isG32
              ? 'let kv = decode_g32_sram(bitcast<i32>(bwd_ff_c_in[u32(fid) * c_stride + km])) / 4096;'
              : 'let kpw = bwd_ff_c_in[u32(fid) * c_stride + (km >> 1u)]; let kv = select(unpack_lo_i16(kpw), unpack_hi_i16(kpw), (km & 1u) == 1u);'
        }
        part = part + sh_bff_dff[km] * kv;
        j_d = j_d + 32u;
      }
    }
    sh_bff_red[red_base + lane] = part;
    workgroupBarrier();

    if (lane < 16u) { sh_bff_red[red_base + lane] = sh_bff_red[red_base + lane] + sh_bff_red[red_base + lane + 16u]; }
    workgroupBarrier();
    if (lane < 8u) { sh_bff_red[red_base + lane] = sh_bff_red[red_base + lane] + sh_bff_red[red_base + lane + 8u]; }
    workgroupBarrier();
    if (lane < 4u) { sh_bff_red[red_base + lane] = sh_bff_red[red_base + lane] + sh_bff_red[red_base + lane + 4u]; }
    workgroupBarrier();
    if (lane < 2u) { sh_bff_red[red_base + lane] = sh_bff_red[red_base + lane] + sh_bff_red[red_base + lane + 2u]; }
    workgroupBarrier();
    if (lane == 0u) {
      sh_bff_gp[h * 16u + f] = select(0, sh_bff_red[red_base] + sh_bff_red[red_base + 1u], is_valid);
    }
    workgroupBarrier();
  }

  // 3. Exact L1-Sparse-ReLU score gradient g_z(h, f) + slot bias update grad_b_vec[h * 16 + f]
  if (lane == 0u) {
    let hb = h * 16u;
    let p_off = cache_base + tile_d * 2u + hb;
    if (n_far == 0) {
      for (var f: u32 = 0u; f < 16u; f = f + 1u) { sh_bff_gz[hb + f] = 0; }
    } else {
      var g_bar_acc: i32 = 0;
      for (var f: u32 = 0u; f < 16u; f = f + 1u) {
        g_bar_acc = g_bar_acc + bwd_ff_cache[p_off + f] * sh_bff_gp[hb + f];
      }
      let g_bar = g_bar_acc / 256;
      let z_div = max(16, i32(dh) * 2);
      for (var f: u32 = 0u; f < 16u; f = f + 1u) {
        let fid = bwd_ff_ids[ff_base + f];
        var gz: i32 = 0;
        if (fid >= 0 && fid < v_cap) {
          let pf = bwd_ff_cache[p_off + f];
          let diff = sh_bff_gp[hb + f] - g_bar;
          if (pf > 0) {
            gz = clamp(diff / z_div, -24, 24);
          } else if (diff > 0) {
            gz = clamp(diff / (z_div * 4), 0, 8);
          }
          if (gz != 0) { atomicAdd(&grad_b_vec[hb + f], gz * 64); }
        }
        sh_bff_gz[hb + f] = gz;
      }
    }
  }
  workgroupBarrier();

  // 4. Compute exact dQ_proj [B * M] and scatter Value + Key gradients to distant codebook vectors
  let hb = h * 16u;
  let p_off = cache_base + tile_d * 2u + hb;
  var j_w: u32 = lane;
  loop {
    if (j_w >= dh) { break; }
    let m = h_off + j_w;
    if (n_far == 0) {
      bwd_ff_dq_rw[b * tile_d + m] = 0;
    } else {
      let q_proj_m = bwd_ff_cache[cache_base + tile_d + m];
      let dff_m = sh_bff_dff[m];
      var dq_acc: i32 = 0;
      for (var f: u32 = 0u; f < 16u; f = f + 1u) {
        let fid = bwd_ff_ids[ff_base + f];
        if (fid >= 0 && fid < v_cap) {
          let pf = bwd_ff_cache[p_off + f];
          let gz = sh_bff_gz[hb + f];
          if (gz != 0) {
            ${isG8
              ? 'let kv = sh_g8_lut[(bwd_ff_c_in[u32(fid) * c_stride + (m >> 2u)] >> ((m & 3u) << 3u)) & 255u] >> qs;'
              : isG16
                ? 'let kpw = bwd_ff_c_in[u32(fid) * c_stride + (m >> 1u)]; let kv = decode_g16_sram(select(unpack_lo_i16(kpw), unpack_hi_i16(kpw), (m & 1u) == 1u)) / 64;'
                : isG32
                  ? 'let kv = decode_g32_sram(bitcast<i32>(bwd_ff_c_in[u32(fid) * c_stride + m])) / 4096;'
                  : 'let kpw = bwd_ff_c_in[u32(fid) * c_stride + (m >> 1u)]; let kv = select(unpack_lo_i16(kpw), unpack_hi_i16(kpw), (m & 1u) == 1u);'
            }
            dq_acc = dq_acc + gz * kv;
          }
          if (fid >= 2 && fid < v_grad_cap) {
            let g_val = (dff_m * pf) / 512;
            let g_key = (gz * q_proj_m) / 32;
            let g_tok = clamp(g_val + g_key, -18, 18);
            if (g_tok != 0) { atomicAdd(&grad_c_in[u32(fid) * tile_d + m], g_tok); }
          }
        }
      }
      bwd_ff_dq_rw[b * tile_d + m] = clamp(dq_acc / 16, -64, 64);
    }
    j_w = j_w + 32u;
  }
}

// --- KERNEL 3E_5: Zero-Atomic 16x16 Shared-SRAM Outer-Product Gradient for 8-Head Far-Field W_ff [8 * Dh * Dh] ---
@compute @workgroup_size(16, 16)
fn kernel_bwd_far_field_dw(
  @builtin(local_invocation_id) lid: vec3<u32>,
  @builtin(workgroup_id) wid: vec3<u32>
) {
  let lx = lid.x;
  let ly = lid.y;
  let h = wid.z;
  if (h >= 8u) { return; }
  let tile_d = uni.tile_dim;
  let dh = tile_d >> 3u;
  let h_off = h * dh;
  let cache_stride = tile_d * 2u + 128u;

  let row_base = wid.y * 16u;
  let col_base = wid.x * 16u;
  let row = row_base + ly;
  let row_load = row_base + lx;
  let col = col_base + lx;
  var acc: i32 = 0;

  var b0: u32 = 0u;
  loop {
    if (b0 >= uni.batch_size) { break; }
    let b_cur = b0 + ly;
    let has_b = b_cur < uni.batch_size;
    sh_tile_dy[ly * 16u + lx] = select(0, bwd_ff_dq_ro[b_cur * tile_d + h_off + row_load], has_b && row_load < dh);
    sh_tile_x[ly * 16u + lx] = select(0, bwd_ff_cache[b_cur * cache_stride + h_off + col], has_b && col < dh);
    workgroupBarrier();

    for (var kb: u32 = 0u; kb < 16u; kb = kb + 1u) {
      acc = acc + sh_tile_dy[kb * 16u + ly] * sh_tile_x[kb * 16u + lx];
    }
    workgroupBarrier();
    b0 = b0 + 16u;
  }

  let g = acc / 64;
  if (row < dh && col < dh && g != 0) {
    let idx = (h * dh + row) * dh + col;
    grad_w_ff[idx] = grad_w_ff[idx] + g;
  }
}
${hasGoldenCur ? `
// --- KERNEL 3G_BWD: Pure-Integer Adjoint for 24-Head Learned-Cursor & Learned-Length Golden Window (0 floats!) ---
// Computes exact tent gradients into c_tok, learned cursor position (w_pos, b_pos), and learned Fibonacci span length (w_len, b_len)!
@group(0) @binding(63) var<storage, read> bwd_cur_dctx_ro: array<i32>;           // [B * M] from pipeBwdProjInDx
@group(0) @binding(64) var<storage, read> bwd_cur_seq_ids_ro: array<i32>;        // [B * (${maxSeq} + 2)]
@group(0) @binding(65) var<storage, read> bwd_cur_ctx_ro: array<i32>;            // [B * enc_ctx_dim] forward output v_h
@group(0) @binding(66) var<storage, read> bwd_cur_cache_ro: array<i32>;          // [B * (M + 96)] q_cue + 24*(c_h, R_h, raw_len_h, w_sum_h)
@group(0) @binding(67) var<storage, read_write> bwd_cur_grad_params: array<atomic<i32>>; // [3 * M + 48]
@group(0) @binding(68) var<storage, read_write> cursor_params_rw: array<i32>;    // [3 * M + 48]
@group(0) @binding(69) var<storage, read_write> rem_cursor_params_rw: array<i32>;// [3 * M + 48]

var<workgroup> sh_bcur_seq: array<i32, ${maxSeq}>;
var<workgroup> sh_bcur_dctx: array<i32, 640>;
var<workgroup> sh_bcur_red: array<i32, 256>;
var<workgroup> sh_bcur_c: array<i32, 16>;
var<workgroup> sh_bcur_rb: array<i32, 16>;
var<workgroup> sh_bcur_rf: array<i32, 16>;
var<workgroup> sh_bcur_wsum: array<i32, 16>;
var<workgroup> sh_bcur_gbar: array<i32, 16>;
var<workgroup> sh_bcur_dc: array<i32, 16>;
var<workgroup> sh_bcur_dr: array<i32, 16>;
var<workgroup> sh_bcur_wp: array<i32, ${maxSeq * 16}>;

fn bwd_cur_walsh16_sign(m16: u32, h: u32) -> i32 {
  let parity = countOneBits((m16 & 15u) & (h & 15u)) & 1u;
  let bent = ((h & 1u) & ((h >> 1u) & 1u)) ^ (((h >> 2u) & 1u) & ((h >> 3u) & 1u));
  return select(1, -1, (parity ^ bent) == 1u);
}

fn bwd_cur_walsh8_sign(m8: u32, h: u32) -> i32 {
  let parity = countOneBits((m8 & 7u) & (h & 7u)) & 1u;
  let bent3 = ((h & 1u) & ((h >> 1u) & 1u)) ^ ((h >> 2u) & 1u);
  return select(1, -1, (parity ^ bent3) == 1u);
}

fn bwd_cur_gamma(h: u32, is_wide: bool, is_dec: bool) -> i32 {
  if (is_wide) { return select(2, 3, h <= 1u); }
  if (is_dec) {
    if (h == 0u) { return 9; }
    if (h == 1u) { return 5; }
    if (h == 2u) { return 3; }
    if (h <= 4u) { return 2; }
    return 1;
  }
  if (h == 0u) { return 7; }
  if (h == 1u) { return 5; }
  if (h == 2u) { return 4; }
  if (h <= 4u || h == 8u) { return 3; }
  if (h <= 6u || h == 9u) { return 2; }
  return 1;
}

@compute @workgroup_size(256)
fn kernel_bwd_golden_cursor(
  @builtin(local_invocation_id) lid: vec3<u32>,
  @builtin(workgroup_id) wid: vec3<u32>
) {
  let b = wid.y * 256u + wid.x;
  let lx = lid.x;
  ${isG8 ? 'let qs = gloat8_qshift(); sh_g8_lut[lx] = uni.gloat_lut[lx >> 2u][lx & 3u]; workgroupBarrier();'
    : isG16 ? 'sh_g16_mant[lx] = uni.gloat_lut[lx >> 2u][lx & 3u]; workgroupBarrier();'
    : isG32 ? 'sh_g32_mant[lx] = uni.gloat_lut[lx >> 2u][lx & 3u]; workgroupBarrier();' : ''}
  if (b >= uni.batch_size) { return; }

  let is_dec = ((uni.loop_ctrl >> 18u) & 1u) == 1u;
  let is_wide = ((uni.loop_ctrl >> 30u) & 1u) == 1u;
  let n_heads: u32 = select(16u, 8u, is_wide);
  let head_base: u32 = select(0u, 16u, is_wide);
  let macro_slots = max(1u, (uni.loop_ctrl >> 12u) & 15u);
  let freeze_stub0 = macro_slots > 1u;
  let tile_d = uni.tile_dim;
  let dh = tile_d >> 4u;
  let c_words = arrayLength(&c_tok_packed);
  let c_stride = ${isG8 ? 'tile_d >> 2u' : isG32 ? 'tile_d' : 'tile_d >> 1u'};
  let v_cap = i32(c_words / c_stride);
  let q_unit_div = ${isG8 ? '(1 << qs)' : (isG16 || isG32) ? '64' : '1'};
  let keep_ctx_zero = i32(arrayLength(&bwd_cur_ctx_ro) & 0u);

  let seq_stride: u32 = ${maxSeq + 2}u;
  let seq_base = b * seq_stride;
  let seq_len = clamp(bwd_cur_seq_ids_ro[seq_base], 0, ${maxSeq});
  let cache_stride = tile_d + 96u;
  let cache_base = b * cache_stride;
  let dctx_base = b * tile_d;

  var sp_ld: u32 = lx;
  loop {
    if (sp_ld >= u32(seq_len)) { break; }
    sh_bcur_seq[sp_ld] = bwd_cur_seq_ids_ro[seq_base + 2u + sp_ld];
    sp_ld = sp_ld + 256u;
  }
  var m_ld: u32 = lx;
  loop {
    if (m_ld >= tile_d) { break; }
    sh_bcur_dctx[m_ld] = clamp(bwd_cur_dctx_ro[dctx_base + m_ld], -180, 180);
    m_ld = m_ld + 256u;
  }
  if (lx < 16u) {
    if (lx < n_heads) {
      let head_i = head_base + lx;
      let mb = cache_base + tile_d + head_i * 4u;
      let c_q8 = bwd_cur_cache_ro[mb];
      let r_q8 = max(256, bwd_cur_cache_ro[mb + 1u]);
      let ws_h = max(256, bwd_cur_cache_ro[mb + 3u]);
      sh_bcur_c[lx] = c_q8;
      sh_bcur_rb[lx] = select(max(288, (r_q8 * 98) / 256), max(320, r_q8), is_dec);
      sh_bcur_rf[lx] = select(max(320, (r_q8 * 158) / 256), max(288, (r_q8 * 98) / 256), is_dec);
      sh_bcur_wsum[lx] = ws_h;
    } else {
      sh_bcur_c[lx] = 0;
      sh_bcur_rb[lx] = 320;
      sh_bcur_rf[lx] = 320;
      sh_bcur_wsum[lx] = 256;
    }
    sh_bcur_gbar[lx] = 0;
    sh_bcur_dc[lx] = 0;
    sh_bcur_dr[lx] = 0;
  }
  workgroupBarrier();

  // 1. Precompute Q10 Walsh-16 (Near) or Walsh-8 (Wide) token weights for full-640d codebook scatter
  let wp_stride: u32 = select(16u, 8u, is_wide);
  var p_pre: u32 = lx;
  loop {
    if (p_pre >= u32(seq_len)) { break; }
    let tid = sh_bcur_seq[p_pre];
    let valid_t = (tid >= 0 && tid < v_cap);
    var ah = array<i32, 16>(0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0);
    if (valid_t) {
      let p_q8 = i32(p_pre) * 256;
      for (var h: u32 = 0u; h < n_heads; h = h + 1u) {
        let dp = p_q8 - sh_bcur_c[h];
        let up = select((dp * 256) / sh_bcur_rf[h], ((-dp) * 256) / sh_bcur_rb[h], dp < 0);
        let ap = 256 - up;
        if (ap > 0) {
          ah[h] = ((ap * 1024) / sh_bcur_wsum[h]) * bwd_cur_gamma(h, is_wide, is_dec);
        }
      }
    }
    let w_off = p_pre * wp_stride;
    for (var mc: u32 = 0u; mc < wp_stride; mc = mc + 1u) {
      var sw: i32 = 0;
      for (var h: u32 = 0u; h < n_heads; h = h + 1u) {
        let ws = select(bwd_cur_walsh16_sign(mc, h), bwd_cur_walsh8_sign(mc, h), is_wide);
        sw = sw + ah[h] * ws;
      }
      sh_bcur_wp[w_off + mc] = sw;
    }
    p_pre = p_pre + 256u;
  }
  workgroupBarrier();

  // 2. Scatter full-640d gradients into c_in / c_tok codebook (exact adjoint of forward Walsh superposition!)
  let chan_div = select(11, 10, is_wide);
  let tok_g_div = max(1024, chan_div * 1024 * 4);
  var m_sc: u32 = lx;
  loop {
    if (m_sc >= tile_d) { break; }
    let d_m = sh_bcur_dctx[m_sc];
    if (d_m != 0 && seq_len > 0) {
      let mc = select(m_sc & 15u, m_sc & 7u, is_wide);
      for (var p: i32 = 0; p < seq_len; p = p + 1) {
        let wp = sh_bcur_wp[u32(p) * wp_stride + mc];
        if (wp == 0) { continue; }
        let tok_u = u32(sh_bcur_seq[u32(p)]);
        if (freeze_stub0 && tok_u == 0u) { continue; }
        let g_tok = (d_m * wp) / tok_g_div;
        if (g_tok != 0) {
          atomicAdd(&grad_c_in[tok_u * tile_d + m_sc], clamp(g_tok, -24, 24));
        }
      }
    }
    m_sc = m_sc + 256u;
  }

  // 3. Exact Full-640d Linear-Inner-Product Tent Gradients (16 lanes x up to 16 heads = 256 threads, 100% barrier-uniform!)
  let h_loc = lx >> 4u;    // 0..15
  let lane = lx & 15u;     // 0..15
  let is_active_h = h_loc < n_heads;
  let head_idx = head_base + h_loc;
  let c_h_q8 = sh_bcur_c[h_loc];
  let r_back_q8 = sh_bcur_rb[h_loc];
  let r_fwd_q8 = sh_bcur_rf[h_loc];
  let w_sum_h = sh_bcur_wsum[h_loc];

  var lane_ap_g: i32 = 0;
  var lane_back: i32 = 0;
  var lane_fwd: i32 = 0;
  var lane_up: i32 = 0;
  var cnt_back: i32 = 0;
  var cnt_fwd: i32 = 0;
  var sum_up: i32 = 0;

  if (is_active_h) {
    for (var p: i32 = 0; p < seq_len; p = p + 1) {
      let tid = sh_bcur_seq[u32(p)];
      if (tid < 0 || tid >= v_cap) { continue; }
      let dp = p * 256 - c_h_q8;
      let up = select((dp * 256) / r_fwd_q8, ((-dp) * 256) / r_back_q8, dp < 0);
      let ap = 256 - up;
      if (ap <= 0) { continue; }
      let tok_u = u32(tid);
      var p_acc: i32 = 0;
      var m: u32 = lane;
      loop {
        if (m >= tile_d) { break; }
        let d_m = sh_bcur_dctx[m];
        if (d_m != 0) {
          let ws = select(bwd_cur_walsh16_sign(m & 15u, h_loc), bwd_cur_walsh8_sign(m & 7u, h_loc), is_wide);
          let d_hm = d_m * ws;
          ${isG8
            ? 'let tv = sh_g8_lut[(c_tok_packed[tok_u * c_stride + (m >> 2u)] >> ((m & 3u) << 3u)) & 255u];'
            : isG16
              ? 'let pw = c_tok_packed[tok_u * c_stride + (m >> 1u)]; let tv = decode_g16_sram(select(unpack_lo_i16(pw), unpack_hi_i16(pw), (m & 1u) == 1u));'
              : isG32
                ? 'let tv = decode_g32_sram(bitcast<i32>(c_tok_packed[tok_u * c_stride + m])) >> 6u;'
                : 'let pw = c_tok_packed[tok_u * c_stride + (m >> 1u)]; let tv = select(unpack_lo_i16(pw), unpack_hi_i16(pw), (m & 1u) == 1u);'}
          p_acc = p_acc + d_hm * (tv / q_unit_div);
        }
        m = m + 16u;
      }
      let gp = clamp(p_acc, -16384, 16384);
      lane_ap_g = lane_ap_g + (gp * ap) / 256;
      if (dp < 0) { lane_back = lane_back + gp; cnt_back = cnt_back + 1; }
      else if (dp > 0) { lane_fwd = lane_fwd + gp; cnt_fwd = cnt_fwd + 1; }
      lane_up = lane_up + (gp * up) / 256;
      sum_up = sum_up + up;
    }
  }

  // Uniform 16-lane reductions: exact g_bar, back, fwd, and span-length gradients!
  sh_bcur_red[lx] = clamp(lane_ap_g, -524288, 524288);
  workgroupBarrier();
  if (lane < 8u) { sh_bcur_red[lx] = sh_bcur_red[lx] + sh_bcur_red[lx + 8u]; }
  workgroupBarrier();
  if (lane < 4u) { sh_bcur_red[lx] = sh_bcur_red[lx] + sh_bcur_red[lx + 4u]; }
  workgroupBarrier();
  if (lane < 2u) { sh_bcur_red[lx] = sh_bcur_red[lx] + sh_bcur_red[lx + 2u]; }
  workgroupBarrier();
  if (lane == 0u && is_active_h) {
    let s_ap_g = clamp(sh_bcur_red[lx] + sh_bcur_red[lx + 1u], -2097152, 2097152);
    sh_bcur_gbar[h_loc] = (s_ap_g * 256) / max(256, w_sum_h);
  }
  workgroupBarrier();

  let r_back_frac = select(98, 256, is_dec);
  let r_fwd_frac = select(158, 98, is_dec);
  sh_bcur_red[lx] = clamp(lane_back, -524288, 524288);
  workgroupBarrier();
  if (lane < 8u) { sh_bcur_red[lx] = sh_bcur_red[lx] + sh_bcur_red[lx + 8u]; }
  workgroupBarrier();
  if (lane < 4u) { sh_bcur_red[lx] = sh_bcur_red[lx] + sh_bcur_red[lx + 4u]; }
  workgroupBarrier();
  if (lane < 2u) { sh_bcur_red[lx] = sh_bcur_red[lx] + sh_bcur_red[lx + 2u]; }
  workgroupBarrier();
  if (lane == 0u && is_active_h) {
    let s_back = clamp((sh_bcur_red[lx] + sh_bcur_red[lx + 1u]) - cnt_back * sh_bcur_gbar[h_loc], -524288, 524288);
    sh_bcur_dc[h_loc] = -(s_back * 256) / r_back_frac;
  }
  workgroupBarrier();

  sh_bcur_red[lx] = clamp(lane_fwd, -524288, 524288);
  workgroupBarrier();
  if (lane < 8u) { sh_bcur_red[lx] = sh_bcur_red[lx] + sh_bcur_red[lx + 8u]; }
  workgroupBarrier();
  if (lane < 4u) { sh_bcur_red[lx] = sh_bcur_red[lx] + sh_bcur_red[lx + 4u]; }
  workgroupBarrier();
  if (lane < 2u) { sh_bcur_red[lx] = sh_bcur_red[lx] + sh_bcur_red[lx + 2u]; }
  workgroupBarrier();
  if (lane == 0u && is_active_h) {
    let s_fwd = clamp((sh_bcur_red[lx] + sh_bcur_red[lx + 1u]) - cnt_fwd * sh_bcur_gbar[h_loc], -524288, 524288);
    sh_bcur_dc[h_loc] = sh_bcur_dc[h_loc] + (s_fwd * 256) / r_fwd_frac;
  }
  workgroupBarrier();

  sh_bcur_red[lx] = clamp(lane_up, -524288, 524288);
  workgroupBarrier();
  if (lane < 8u) { sh_bcur_red[lx] = sh_bcur_red[lx] + sh_bcur_red[lx + 8u]; }
  workgroupBarrier();
  if (lane < 4u) { sh_bcur_red[lx] = sh_bcur_red[lx] + sh_bcur_red[lx + 4u]; }
  workgroupBarrier();
  if (lane < 2u) { sh_bcur_red[lx] = sh_bcur_red[lx] + sh_bcur_red[lx + 2u]; }
  workgroupBarrier();
  if (lane == 0u && is_active_h) {
    let s_up = clamp((sh_bcur_red[lx] + sh_bcur_red[lx + 1u]) - (sum_up * sh_bcur_gbar[h_loc]) / 256, -524288, 524288);
    sh_bcur_dr[h_loc] = s_up;
  }
  workgroupBarrier();

  if (seq_len <= 0 || !is_active_h) { return; }

  let w_half = dh * 24u;
  let b_pos_base = w_half * 2u;
  let b_len_base = b_pos_base + 24u;
  let h_dim_off = select(head_idx * dh, (head_idx - 16u) * (dh * 2u), is_wide);
  let w_pos_off = head_idx * dh;
  let w_len_off = w_half + head_idx * dh;
  let gam = bwd_cur_gamma(h_loc, is_wide, is_dec);
  let w_norm = max(64, ((w_sum_h + keep_ctx_zero) * max(128, i32(tile_d))) / 512);
  let side_gain = select(2, 6, is_dec);
  let d_pos_step = clamp((sh_bcur_dc[h_loc] * gam * side_gain) / w_norm, -8, 8);
  let d_len_step = clamp((sh_bcur_dr[h_loc] * gam * side_gain) / w_norm, -8, 8);

  if (lane == 0u) {
    if (d_pos_step != 0) { atomicAdd(&bwd_cur_grad_params[b_pos_base + head_idx], d_pos_step); }
    if (d_len_step != 0) { atomicAdd(&bwd_cur_grad_params[b_len_base + head_idx], d_len_step); }
  }
  if (d_pos_step != 0 || d_len_step != 0) {
    var loc_j: u32 = lane;
    loop {
      if (loc_j >= dh) { break; }
      let qv = bwd_cur_cache_ro[cache_base + h_dim_off + loc_j];
      if (qv != 0) {
        let gwp = clamp((d_pos_step * qv) / 32, -8, 8);
        let gwl = clamp((d_len_step * qv) / 32, -8, 8);
        if (gwp != 0) { atomicAdd(&bwd_cur_grad_params[w_pos_off + loc_j], gwp); }
        if (gwl != 0) { atomicAdd(&bwd_cur_grad_params[w_len_off + loc_j], gwl); }
      }
      loc_j = loc_j + 16u;
    }
  }
}

@compute @workgroup_size(256)
fn kernel_step_cursor_params(@builtin(global_invocation_id) gid: vec3<u32>) {
  let idx = gid.x + gid.y * 65536u;
  let total_p = arrayLength(&cursor_params_rw);
  if (idx >= total_p) { return; }
  let g = atomicExchange(&bwd_cur_grad_params[idx], 0);
  let is_dec = ((uni.loop_ctrl >> 18u) & 1u) == 1u;
  let w_total = (uni.tile_dim >> 4u) * 48u;
  let is_b_pos = idx >= w_total && idx < (w_total + 24u);
  let is_b_len = idx >= (w_total + 24u);
  let is_weight = !is_b_pos && !is_b_len;
  var p_min: i32 = -8;
  var p_max: i32 = 8;
  if (is_b_pos) {
    let h = idx - w_total;
    if (h < 16u) {
      if (is_dec) {
        // Non-overlapping causal 8-gram + Fibonacci lookback bands: [0..-7, -8, -10, -13, -17, -21, -28, -34, -45] tok!
        var dec_anc = array<i32, 16>(0, -16, -32, -48, -64, -80, -96, -112, -128, -160, -208, -272, -336, -448, -544, -720);
        let rad = select(8, 24, h >= 8u);
        p_min = dec_anc[h] - rad;
        p_max = min(0, dec_anc[h] + rad);
      } else {
        // Crisp +-1.5 tok bands around contiguous 16-slot [-3..+12] Encoder Golden corridor!
        var enc_anc = array<i32, 16>(0, 16, 32, 48, 64, 80, 96, 112, -16, -32, -48, 128, 144, 160, 176, 192);
        p_min = enc_anc[h] - 24;
        p_max = enc_anc[h] + 24;
      }
    } else {
      // Wide heads 16..23: 100% free-roaming across +-maxSeq/2!
      p_min = -1024;
      p_max = select(1024, 0, is_dec);
    }
  } else if (is_b_len) {
    let h = idx - (w_total + 24u);
    p_min = 0;
    let near_cap = select(select(96, 192, h >= 11u), select(64, 256, h >= 8u), is_dec);
    p_max = select(near_cap, 1024, h >= 16u);
  }
  let fmt_lr_div = ${(isG32 || isG16) ? 'max(24, uni.lr_div_in / 8)' : 'max(24, uni.lr_div_in)'};
  // Unit-gain lossless Euclidean remainder glide: accumulates small batches cleanly without wobbling W_enc_in / W_dec_in!
  let base_div = max(48, fmt_lr_div * select(6, 4, is_b_pos || is_b_len));
  let cur_v = cursor_params_rw[idx];
  let wd_w = select(0, -(cur_v / 2), is_weight);
  ${hasPackedMom ? `
  let st_u = bitcast<u32>(rem_cursor_params_rw[idx]);
  let m_old = lion_unpack_lo(st_u);
  let r_old = lion_unpack_hi(st_u);
  if (g == 0 && m_old == 0 && wd_w == 0) { return; }
  let g_in = clamp(g + wd_w, -1600, 1600);
  let m_dec = select(m_old / 2, clamp(m_old, -1, 1), abs(m_old) < 2);
  let m_new = clamp(m_old - m_dec + g_in, -30000, 30000);
  let g_eff = (m_new + g_in) / 3;
  let acc = r_old + g_eff;
  let sq = clamp(acc / base_div, -1, 1);
  let r_new = clamp(acc - sq * base_div, -30000, 30000);
  rem_cursor_params_rw[idx] = bitcast<i32>(lion_pack_i16(m_new, r_new));
  if (sq != 0) { cursor_params_rw[idx] = clamp(cur_v + sq, p_min, p_max); }` : `
  if (g == 0 && wd_w == 0) { return; }
  let acc = rem_cursor_params_rw[idx] + (g + wd_w);
  let sq = clamp(acc / base_div, -1, 1);
  rem_cursor_params_rw[idx] = clamp(acc - sq * base_div, -base_div * 4, base_div * 4);
  if (sq != 0) { cursor_params_rw[idx] = clamp(cur_v + sq, p_min, p_max); }`}
}` : ''}

// --- KERNEL 4A: Zero-Drift Euclidean Remainder Packed Weight Updater With UGloat16 + G-Harmonic Unit-Fraction Decay! ---
@group(0) @binding(22) var<storage, read_write> w_target_packed: array<u32>;
@group(0) @binding(23) var<storage, read_write> rem_target_w: array<i32>;
@group(0) @binding(24) var<storage, read_write> grad_target_w: array<atomic<i32>>;

${isG8 ? `@compute @workgroup_size(256)
fn kernel_step_packed_weights(
  @builtin(global_invocation_id) gid: vec3<u32>,
  @builtin(local_invocation_id) lid: vec3<u32>
) {
  let lx = lid.x;
  sh_g8_lut[lx] = uni.gloat_lut[lx >> 2u][lx & 3u];
  workgroupBarrier();

  let quad_idx = gid.y * 65536u + gid.x;
  let total_quads = arrayLength(&w_target_packed);
  if (quad_idx >= total_quads) { return; }

  let mode = uni.loop_ctrl & 3u;
  let loop_mult = i32(max(1u, (uni.loop_ctrl >> 4u) & 15u));
  let raw_quantum = i32(max(1u, (uni.loop_ctrl >> 8u) & 15u));
  let qs = gloat8_qshift();
  let phys_scale = gloat8_phys_scale_step();
  let base_q = select(1, raw_quantum, mode == 0u || mode == 3u);
  let step_quantum = base_q << select(0u, qs, !phys_scale);
  let batch_scale: i32 = 16;
  let base_lr = select(select(uni.lr_div_code, uni.lr_div_loop, mode == 1u), uni.lr_div_in, mode == 2u);
  let lr_div = max(1, base_lr * loop_mult * batch_scale);
  let s_cap = select(uni.weight_cap_code, uni.weight_cap_loop, mode >= 1u);

  let g_harm_den = g_harmonic_denom_from_ctrl(uni.loop_ctrl);
  let ug_recip_probe = ugloat16_recip_u32(u32(g_harm_den));
  let harm_scale = select(11, 13, ug_recip_probe > 0x7fffu);

  let base_i = quad_idx << 2u;
  let g0 = atomicExchange(&grad_target_w[base_i], 0);
  let g1 = atomicExchange(&grad_target_w[base_i + 1u], 0);
  let g2 = atomicExchange(&grad_target_w[base_i + 2u], 0);
  let g3 = atomicExchange(&grad_target_w[base_i + 3u], 0);

  ${isLion ? `
  if (mode == 0u) {
    if (g0 != 0 || g1 != 0 || g2 != 0 || g3 != 0) {
      let old_pw = w_target_packed[quad_idx];
      var out_pw: u32 = 0u;
      let gs_c = array<i32, 4>(g0, g1, g2, g3);
      let lr_code_div = max(1, (uni.lr_div_code >> 1u) * batch_scale);
      for (var k: u32 = 0u; k < 4u; k = k + 1u) {
        let sh = k << 3u;
        let old_b = (old_pw >> sh) & 255u;
        let gk = gs_c[k];
        if (gk == 0) {
          out_pw = out_pw | (old_b << sh);
        } else {
          var sk = select(i32(old_b) - 256, i32(old_b), old_b < 128u);
          if (old_b == 128u) { sk = 0; }
          var eff_div = lr_code_div;
          if (phys_scale) {
            let au = u32(abs(sk));
            let nxt = min(127u, au + 1u);
            let dw_q = max(1, sh_g8_lut[nxt] - sh_g8_lut[au]);
            eff_div = max(1, (lr_code_div * dw_q) >> qs);
          } else if (qs > 0u) {
            eff_div = max(1, lr_code_div >> qs);
          }
          let rem_cap = eff_div * 4;
          let idx_k = base_i + k;
          let nk = rem_target_w[idx_k] + gk;
          let sqk = clamp(nk / eff_div, -step_quantum, step_quantum);
          rem_target_w[idx_k] = clamp(nk - sqk * eff_div, -rem_cap, rem_cap);
          if (sqk != 0) { sk = clamp(sk + sqk, -s_cap, s_cap); }
          out_pw = out_pw | ((u32(sk) & 255u) << sh);
        }
      }
      w_target_packed[quad_idx] = out_pw;
    }
    return;
  }
  let lion_k = select(select(8, 5, mode == 2u), 12, mode == 3u);
  let phys_step_q12 = max(1, (lion_k * 1024) / max(1, base_lr));
  let gs = array<i32, 4>(g0, g1, g2, g3);
  var any_act: bool = false;
  for (var k: u32 = 0u; k < 4u; k = k + 1u) {
    if (gs[k] != 0 || lion_unpack_lo(bitcast<u32>(rem_target_w[base_i + k])) != 0) {
      any_act = true;
    }
  }
  if (any_act) {
    let old_pw = w_target_packed[quad_idx];
    var out_pw: u32 = 0u;
    for (var k: u32 = 0u; k < 4u; k = k + 1u) {
      let sh = k << 3u;
      let old_b = (old_pw >> sh) & 255u;
      let gk = gs[k];
      let idx_k = base_i + k;
      let st_u = bitcast<u32>(rem_target_w[idx_k]);
      let m_old = lion_unpack_lo(st_u);
      let r_old = lion_unpack_hi(st_u);
      if (gk == 0 && m_old == 0) {
        out_pw = out_pw | (old_b << sh);
      } else {
        var sk = select(i32(old_b) - 256, i32(old_b), old_b < 128u);
        if (old_b == 128u) { sk = 0; }
        let g_in = clamp(gk, -1800, 1800);
        let m_dec = select(m_old / 16, clamp(m_old, -1, 1), abs(m_old) < 16);
        let m_new = clamp(m_old - m_dec + g_in, -30000, 30000);
        var r_new = r_old;
        if (gk != 0 || abs(m_old) >= 16) {
          let c_dir = m_old + g_in * 2;
          let dir_q12 = lion_octave_step(c_dir, phys_step_q12);
          let w_phys = sh_g8_lut[old_b] >> qs;
          let wd_q12 = -(w_phys * phys_step_q12) / 16;
          let au = u32(abs(sk));
          let nxt = min(127u, au + 1u);
          let dw_q = max(1, sh_g8_lut[nxt] - sh_g8_lut[au]);
          let step_unit_q12 = clamp((min(dw_q, 2048) << 12u) >> qs, 64, 24576);
          let acc_q12 = r_old + dir_q12 + wd_q12;
          let sqk = clamp(acc_q12 / step_unit_q12, -step_quantum, step_quantum);
          r_new = clamp(acc_q12 - sqk * step_unit_q12, -30000, 30000);
          if (sqk != 0) { sk = clamp(sk + sqk, -s_cap, s_cap); }
        }
        rem_target_w[idx_k] = bitcast<i32>(lion_pack_i16(m_new, r_new));
        out_pw = out_pw | ((u32(sk) & 255u) << sh);
      }
    }
    w_target_packed[quad_idx] = out_pw;
  }` : isNesterov ? `
  let gs = array<i32, 4>(g0, g1, g2, g3);
  var any_act: bool = false;
  for (var k: u32 = 0u; k < 4u; k = k + 1u) {
    if (gs[k] != 0 || (mode >= 1u && lion_unpack_lo(bitcast<u32>(rem_target_w[base_i + k])) != 0)) {
      any_act = true;
    }
  }
  if (any_act) {
    let old_pw = w_target_packed[quad_idx];
    var out_pw: u32 = 0u;
    for (var k: u32 = 0u; k < 4u; k = k + 1u) {
      let sh = k << 3u;
      let old_b = (old_pw >> sh) & 255u;
      let gk = gs[k];
      let idx_k = base_i + k;
      let st_u = bitcast<u32>(rem_target_w[idx_k]);
      let m_old = lion_unpack_lo(st_u);
      let r_old = lion_unpack_hi(st_u);
      if (gk == 0 && (mode == 0u || m_old == 0)) {
        out_pw = out_pw | (old_b << sh);
      } else {
        var sk = select(i32(old_b) - 256, i32(old_b), old_b < 128u);
        if (old_b == 128u) { sk = 0; }
        let g_in = clamp(gk, -3600, 3600);
        let m_dec = select(m_old / 8, clamp(m_old, -1, 1), abs(m_old) < 8);
        let m_new = clamp(m_old - m_dec + g_in, -30000, 30000);
        let g_nest = select((m_new + g_in) / 4, (m_new + g_in) / 2, mode == 2u);
        let w_phys = sh_g8_lut[old_b] >> qs;
        let wd = select(0, -(w_phys * select(harm_scale * 2, harm_scale * 4, mode == 2u)) / g_harm_den, mode >= 1u);
        var eff_div = lr_div;
        if (phys_scale) {
          let au = u32(abs(sk)); let nxt = min(127u, au + 1u);
          let dw_q = max(1, sh_g8_lut[nxt] - sh_g8_lut[au]);
          eff_div = max(1, (lr_div * dw_q) >> qs);
        } else if (qs > 0u) {
          eff_div = max(1, lr_div >> qs);
        }
        let nk = (r_old << 2u) + g_nest + wd;
        let sqk = clamp(nk / eff_div, -step_quantum, step_quantum);
        let r_new = clamp((nk - sqk * eff_div) >> 2u, -30000, 30000);
        rem_target_w[idx_k] = bitcast<i32>(lion_pack_i16(m_new, r_new));
        if (sqk != 0) { sk = clamp(sk + sqk, -s_cap, s_cap); }
        out_pw = out_pw | ((u32(sk) & 255u) << sh);
      }
    }
    w_target_packed[quad_idx] = out_pw;
  }` : `
  if (g0 != 0 || g1 != 0 || g2 != 0 || g3 != 0) {
    let old_pw = w_target_packed[quad_idx];
    var out_pw: u32 = 0u;
    let gs = array<i32, 4>(g0, g1, g2, g3);
    for (var k: u32 = 0u; k < 4u; k = k + 1u) {
      let sh = k << 3u;
      let old_b = (old_pw >> sh) & 255u;
      let gk = gs[k];
      if (gk == 0) {
        out_pw = out_pw | (old_b << sh);
      } else {
        var sk = select(i32(old_b) - 256, i32(old_b), old_b < 128u);
        if (old_b == 128u) { sk = 0; }
        let w_phys = sh_g8_lut[old_b] >> qs;
        let wd = select(0, -(w_phys * harm_scale) / g_harm_den, mode >= 1u);
        var eff_div = lr_div;
        if (phys_scale) {
          let au = u32(abs(sk));
          let nxt = min(127u, au + 1u);
          let dw_q = max(1, sh_g8_lut[nxt] - sh_g8_lut[au]);
          eff_div = max(1, (lr_div * dw_q) >> qs);
        } else if (qs > 0u) {
          eff_div = max(1, lr_div >> qs);
        }
        let rem_cap = eff_div * 4;
        let idx_k = base_i + k;
        let nk = rem_target_w[idx_k] + gk + wd;
        let qk = nk / eff_div;
        let sqk = clamp(qk, -step_quantum, step_quantum);
        rem_target_w[idx_k] = clamp(nk - sqk * eff_div, -rem_cap, rem_cap);
        if (sqk != 0) { sk = clamp(sk + sqk, -s_cap, s_cap); }
        out_pw = out_pw | ((u32(sk) & 255u) << sh);
      }
    }
    w_target_packed[quad_idx] = out_pw;
  }`}
}` : isG16 ? `@compute @workgroup_size(256)
fn kernel_step_packed_weights(
  @builtin(global_invocation_id) gid: vec3<u32>,
  @builtin(local_invocation_id) lid: vec3<u32>
) {
  let lx = lid.x;
  sh_g16_mant[lx] = uni.gloat_lut[lx >> 2u][lx & 3u];
  workgroupBarrier();

  let pair_idx = gid.y * 65536u + gid.x;
  let total_pairs = arrayLength(&w_target_packed);
  if (pair_idx >= total_pairs) { return; }

  let mode = uni.loop_ctrl & 3u;
  let loop_mult = i32(max(1u, (uni.loop_ctrl >> 4u) & 15u));
  let raw_quantum = i32(max(1u, (uni.loop_ctrl >> 8u) & 15u));
  // Strict Banach contraction invariant: codebook (mode 0) uses raw_quantum*64, readout wTileProj (mode 3) uses raw_quantum*32,
  // and recurrent loops / input projections (mode 1/2) stay strictly clamped at +-0.25 physical unit (+-16 Q6 rungs)!
  let phys_q6 = select(select(16, raw_quantum * 32, mode == 3u), raw_quantum * 64, mode == 0u);
  let batch_scale: i32 = 16;
  let base_lr = select(select(uni.lr_div_code, uni.lr_div_loop, mode == 1u), uni.lr_div_in, mode == 2u);
  let lr_div = max(1, base_lr * loop_mult * batch_scale);
  // Sparse-init-preserving caps: loops <= 1024 (init +-832), wTileProj <= 1280 (init +-1152), inputs <= 2304 (init +-2112).
  let cap_m13 = select(min(uni.weight_cap_loop, 1280), min(uni.weight_cap_loop, 1024), mode == 1u);
  let loop_cap_safe = select(min(uni.weight_cap_loop, 2304), cap_m13, mode == 1u || mode == 3u);
  let s_cap = select(uni.weight_cap_code, loop_cap_safe, mode >= 1u);

  let g_harm_den = g_harmonic_denom_from_ctrl(uni.loop_ctrl);
  let ug_recip_probe = ugloat16_recip_u32(u32(g_harm_den));
  let harm_scale = select(11, 13, ug_recip_probe > 0x7fffu);

  let idx0 = pair_idx << 1u;
  let idx1 = idx0 + 1u;
  let g0 = atomicExchange(&grad_target_w[idx0], 0);
  let g1 = atomicExchange(&grad_target_w[idx1], 0);

  ${isLion ? `
  if (mode == 0u) {
    if (g0 != 0 || g1 != 0) {
      let old_pw = w_target_packed[pair_idx];
      var s_lo = unpack_lo_i16(old_pw);
      var s_hi = unpack_hi_i16(old_pw);
      let lr_code_div = max(1, (uni.lr_div_code >> 1u) * batch_scale);
      if (g0 != 0) {
        let a0 = abs(s_lo);
        let v0 = decode_g16_sram(a0);
        let dw0 = max(1, decode_g16_sram(a0 + 1) - v0);
        let den0 = max(1, lr_code_div * dw0);
        let max_r0 = max(1, phys_q6 / dw0);
        let rem_cap0 = min(200000000, den0 * 4);
        let g0_safe = clamp(g0, -16000000, 16000000);
        let n0 = rem_target_w[idx0] + g0_safe * 64;
        let sq0 = clamp(n0 / den0, -max_r0, max_r0);
        rem_target_w[idx0] = clamp(n0 - sq0 * den0, -rem_cap0, rem_cap0);
        if (sq0 != 0) { s_lo = clamp(s_lo + sq0, -s_cap, s_cap); }
      }
      if (g1 != 0) {
        let a1 = abs(s_hi);
        let v1 = decode_g16_sram(a1);
        let dw1 = max(1, decode_g16_sram(a1 + 1) - v1);
        let den1 = max(1, lr_code_div * dw1);
        let max_r1 = max(1, phys_q6 / dw1);
        let rem_cap1 = min(200000000, den1 * 4);
        let g1_safe = clamp(g1, -16000000, 16000000);
        let n1 = rem_target_w[idx1] + g1_safe * 64;
        let sq1 = clamp(n1 / den1, -max_r1, max_r1);
        rem_target_w[idx1] = clamp(n1 - sq1 * den1, -rem_cap1, rem_cap1);
        if (sq1 != 0) { s_hi = clamp(s_hi + sq1, -s_cap, s_cap); }
      }
      w_target_packed[pair_idx] = pack_pair_i16(s_lo, s_hi);
    }
    return;
  }
  let st0 = bitcast<u32>(rem_target_w[idx0]);
  let st1 = bitcast<u32>(rem_target_w[idx1]);
  let m0_old = lion_unpack_lo(st0);
  let r0_old = lion_unpack_hi(st0);
  let m1_old = lion_unpack_lo(st1);
  let r1_old = lion_unpack_hi(st1);
  let act0 = (g0 != 0) || (m0_old != 0);
  let act1 = (g1 != 0) || (m1_old != 0);
  if (act0 || act1) {
    let lion_k = select(select(8, 5, mode == 2u), 12, mode == 3u);
    let phys_step_q12 = max(1, (lion_k * 1024) / max(1, base_lr));
    let old_pw = w_target_packed[pair_idx];
    var s_lo = unpack_lo_i16(old_pw);
    var s_hi = unpack_hi_i16(old_pw);
    if (act0) {
      let g0_in = clamp(g0, -1800, 1800);
      let m0_dec = select(m0_old / 16, clamp(m0_old, -1, 1), abs(m0_old) < 16);
      let m0_new = clamp(m0_old - m0_dec + g0_in, -30000, 30000);
      var r0_new = r0_old;
      if (g0 != 0 || abs(m0_old) >= 16) {
        let a0 = abs(s_lo);
        let v0 = decode_g16_sram(a0);
        let dw0 = max(1, decode_g16_sram(a0 + 1) - v0);
        let v_signed0 = select(v0, -v0, s_lo < 0);
        let c0 = m0_old + g0_in * 2;
        let dir0 = lion_octave_step(c0, phys_step_q12);
        let wd0 = -(v_signed0 * phys_step_q12) / 1024;
        let unit0 = max(64, dw0 * 64);
        let max_r0 = max(1, phys_q6 / dw0);
        let acc0 = r0_old + dir0 + wd0;
        let sq0 = clamp(acc0 / unit0, -max_r0, max_r0);
        r0_new = clamp(acc0 - sq0 * unit0, -30000, 30000);
        if (sq0 != 0) { s_lo = clamp(s_lo + sq0, -s_cap, s_cap); }
      }
      rem_target_w[idx0] = bitcast<i32>(lion_pack_i16(m0_new, r0_new));
    }
    if (act1) {
      let g1_in = clamp(g1, -1800, 1800);
      let m1_dec = select(m1_old / 16, clamp(m1_old, -1, 1), abs(m1_old) < 16);
      let m1_new = clamp(m1_old - m1_dec + g1_in, -30000, 30000);
      var r1_new = r1_old;
      if (g1 != 0 || abs(m1_old) >= 16) {
        let a1 = abs(s_hi);
        let v1 = decode_g16_sram(a1);
        let dw1 = max(1, decode_g16_sram(a1 + 1) - v1);
        let v_signed1 = select(v1, -v1, s_hi < 0);
        let c1 = m1_old + g1_in * 2;
        let dir1 = lion_octave_step(c1, phys_step_q12);
        let wd1 = -(v_signed1 * phys_step_q12) / 1024;
        let unit1 = max(64, dw1 * 64);
        let max_r1 = max(1, phys_q6 / dw1);
        let acc1 = r1_old + dir1 + wd1;
        let sq1 = clamp(acc1 / unit1, -max_r1, max_r1);
        r1_new = clamp(acc1 - sq1 * unit1, -30000, 30000);
        if (sq1 != 0) { s_hi = clamp(s_hi + sq1, -s_cap, s_cap); }
      }
      rem_target_w[idx1] = bitcast<i32>(lion_pack_i16(m1_new, r1_new));
    }
    w_target_packed[pair_idx] = pack_pair_i16(s_lo, s_hi);
  }` : isNesterov ? `
  let st0 = bitcast<u32>(rem_target_w[idx0]);
  let st1 = bitcast<u32>(rem_target_w[idx1]);
  let m0_old = lion_unpack_lo(st0); let r0_old = lion_unpack_hi(st0);
  let m1_old = lion_unpack_lo(st1); let r1_old = lion_unpack_hi(st1);
  let act0 = (g0 != 0) || (mode >= 1u && m0_old != 0);
  let act1 = (g1 != 0) || (mode >= 1u && m1_old != 0);
  if (act0 || act1) {
    let old_pw = w_target_packed[pair_idx];
    var s_lo = unpack_lo_i16(old_pw);
    var s_hi = unpack_hi_i16(old_pw);
    let wd_mult = select(harm_scale * 2, harm_scale * 4, mode == 1u);
    if (act0) {
      let g0_in = clamp(g0, -3600, 3600);
      let m0_dec = select(m0_old / 8, clamp(m0_old, -1, 1), abs(m0_old) < 8);
      let m0_new = clamp(m0_old - m0_dec + g0_in, -30000, 30000);
      let g0_nr = m0_new + g0_in;
      let a0 = abs(s_lo); let v0 = decode_g16_sram(a0); let dw0 = max(1, decode_g16_sram(a0 + 1) - v0);
      let v_signed0 = select(v0, -v0, s_lo < 0);
      let wd_n0 = select(0, -(v_signed0 * select(wd_mult * 2, wd_mult * 4, mode == 2u)) / g_harm_den, mode >= 1u);
      let den0 = max(1, lr_div * dw0);
      let max_r0 = max(1, phys_q6 / dw0);
      let n0 = (r0_old << 2u) + select(g0_nr * 16, g0_nr * 32, mode == 2u) + wd_n0;
      let sq0 = clamp(n0 / den0, -max_r0, max_r0);
      let r0_new = clamp((n0 - sq0 * den0) >> 2u, -30000, 30000);
      rem_target_w[idx0] = bitcast<i32>(lion_pack_i16(m0_new, r0_new));
      if (sq0 != 0) { s_lo = clamp(s_lo + sq0, -s_cap, s_cap); }
    }
    if (act1) {
      let g1_in = clamp(g1, -3600, 3600);
      let m1_dec = select(m1_old / 8, clamp(m1_old, -1, 1), abs(m1_old) < 8);
      let m1_new = clamp(m1_old - m1_dec + g1_in, -30000, 30000);
      let g1_nr = m1_new + g1_in;
      let a1 = abs(s_hi); let v1 = decode_g16_sram(a1); let dw1 = max(1, decode_g16_sram(a1 + 1) - v1);
      let v_signed1 = select(v1, -v1, s_hi < 0);
      let wd_n1 = select(0, -(v_signed1 * select(wd_mult * 2, wd_mult * 4, mode == 2u)) / g_harm_den, mode >= 1u);
      let den1 = max(1, lr_div * dw1);
      let max_r1 = max(1, phys_q6 / dw1);
      let n1 = (r1_old << 2u) + select(g1_nr * 16, g1_nr * 32, mode == 2u) + wd_n1;
      let sq1 = clamp(n1 / den1, -max_r1, max_r1);
      let r1_new = clamp((n1 - sq1 * den1) >> 2u, -30000, 30000);
      rem_target_w[idx1] = bitcast<i32>(lion_pack_i16(m1_new, r1_new));
      if (sq1 != 0) { s_hi = clamp(s_hi + sq1, -s_cap, s_cap); }
    }
    w_target_packed[pair_idx] = pack_pair_i16(s_lo, s_hi);
  }` : `
  if (g0 != 0 || g1 != 0) {
    let old_pw = w_target_packed[pair_idx];
    var s_lo = unpack_lo_i16(old_pw);
    var s_hi = unpack_hi_i16(old_pw);

    // Pure coupled G-harmonic L2 decay (strictly lr_div-independent numerator):
    // - Never erases converged 98% weights or sparse high-amplitude Fibonacci channels (+-832..1152) during LR annealing!
    // - Per-stream norm equilibrium on wTileProj is maintained multiplicatively (SNR-preserving) via normalizeTileProjPerStreamGPU.
    let wd_mult = select(harm_scale * 2, harm_scale * 4, mode == 1u);
    if (g0 != 0) {
      let a0 = abs(s_lo);
      let v0 = decode_g16_sram(a0);
      let dw0 = max(1, decode_g16_sram(a0 + 1) - v0);
      let v_signed0 = select(v0, -v0, s_lo < 0);
      let wd_n0 = select(0, -(v_signed0 * wd_mult) / g_harm_den, mode >= 1u);
      let den0 = max(1, lr_div * dw0);
      let max_r0 = max(1, phys_q6 / dw0);
      let rem_cap0 = min(200000000, den0 * 4);
      let g0_safe = clamp(g0, -16000000, 16000000);
      let n0 = rem_target_w[idx0] + g0_safe * 64 + wd_n0;
      let sq0 = clamp(n0 / den0, -max_r0, max_r0);
      rem_target_w[idx0] = clamp(n0 - sq0 * den0, -rem_cap0, rem_cap0);
      if (sq0 != 0) { s_lo = clamp(s_lo + sq0, -s_cap, s_cap); }
    }
    if (g1 != 0) {
      let a1 = abs(s_hi);
      let v1 = decode_g16_sram(a1);
      let dw1 = max(1, decode_g16_sram(a1 + 1) - v1);
      let v_signed1 = select(v1, -v1, s_hi < 0);
      let wd_n1 = select(0, -(v_signed1 * wd_mult) / g_harm_den, mode >= 1u);
      let den1 = max(1, lr_div * dw1);
      let max_r1 = max(1, phys_q6 / dw1);
      let rem_cap1 = min(200000000, den1 * 4);
      let g1_safe = clamp(g1, -16000000, 16000000);
      let n1 = rem_target_w[idx1] + g1_safe * 64 + wd_n1;
      let sq1 = clamp(n1 / den1, -max_r1, max_r1);
      rem_target_w[idx1] = clamp(n1 - sq1 * den1, -rem_cap1, rem_cap1);
      if (sq1 != 0) { s_hi = clamp(s_hi + sq1, -s_cap, s_cap); }
    }
    w_target_packed[pair_idx] = pack_pair_i16(s_lo, s_hi);
  }`}
}` : isG32 ? `@compute @workgroup_size(256)
fn kernel_step_packed_weights(
  @builtin(global_invocation_id) gid: vec3<u32>,
  @builtin(local_invocation_id) lid: vec3<u32>
) {
  let lx = lid.x;
  sh_g32_mant[lx] = uni.gloat_lut[lx >> 2u][lx & 3u];
  workgroupBarrier();

  let w_idx = gid.y * 65536u + gid.x;
  let total_w = arrayLength(&w_target_packed);
  if (w_idx >= total_w) { return; }

  let g0 = atomicExchange(&grad_target_w[w_idx], 0);
  let mode = uni.loop_ctrl & 3u;
  ${isLion ? `
  if (mode == 0u) {
    if (g0 == 0) { return; }
    let raw_quantum = i32(max(1u, (uni.loop_ctrl >> 8u) & 15u));
    let phys_q12 = raw_quantum * 4096;
    let lr_code_eff = max(1, uni.lr_div_code >> 1u);
    let s_cap = uni.weight_cap_code;
    var s0 = bitcast<i32>(w_target_packed[w_idx]);
    let a0 = abs(s0);
    let v0 = decode_g32_sram(a0);
    let dw0 = max(1, decode_g32_sram(a0 + 1) - v0);
    let den0 = max(1, lr_code_eff * dw0);
    let max_r0 = max(1, phys_q12 / dw0);
    let rem_cap0 = min(200000000, den0 * 4);
    let g0_safe = clamp(g0, -4000000, 4000000);
    let n0 = rem_target_w[w_idx] + g0_safe * 256;
    let sq0 = clamp(n0 / den0, -max_r0, max_r0);
    rem_target_w[w_idx] = clamp(n0 - sq0 * den0, -rem_cap0, rem_cap0);
    if (sq0 != 0) {
      s0 = clamp(s0 + sq0, -s_cap, s_cap);
      w_target_packed[w_idx] = bitcast<u32>(s0);
    }
    return;
  }
  let m_old = rem_target_w[w_idx];
  if (g0 == 0 && m_old == 0) { return; }

  let g_in = clamp(g0, -100000, 100000);
  let m_dec = select(m_old / 16, clamp(m_old, -1, 1), abs(m_old) < 16);
  let m_new = clamp(m_old - m_dec + g_in, -2000000, 2000000);
  rem_target_w[w_idx] = m_new;
  if (g0 == 0 && abs(m_old) < 16) { return; }

  let raw_quantum = i32(max(1u, (uni.loop_ctrl >> 8u) & 15u));
  let phys_q12 = select(1024, raw_quantum * 2048, mode == 3u);
  let base_lr = select(select(uni.lr_div_code, uni.lr_div_loop, mode == 1u), uni.lr_div_in, mode == 2u);
  let cap_m13 = select(min(uni.weight_cap_loop, 81920), min(uni.weight_cap_loop, 65536), mode == 1u);
  let s_cap = select(min(uni.weight_cap_loop, 147456), cap_m13, mode == 1u || mode == 3u);

  let lion_k = select(select(8, 5, mode == 2u), 12, mode == 3u);
  let phys_step_q12 = max(1, (lion_k * 1024) / max(1, base_lr));
  let c_dir = m_old + g_in * 2;
  let dir_q12 = lion_octave_step(c_dir, phys_step_q12);

  var s0 = bitcast<i32>(w_target_packed[w_idx]);
  let a0 = abs(s0);
  let v0 = decode_g32_sram(a0);
  let dw0 = max(1, decode_g32_sram(a0 + 1) - v0);
  let v_signed0 = select(v0, -v0, s0 < 0);
  let wd_q12 = -((v_signed0 >> 4u) * phys_step_q12) / 4096;
  let delta_q12 = dir_q12 + wd_q12;
  let max_r0 = max(1, phys_q12 / dw0);
  var sq0 = delta_q12 / dw0;
  if (sq0 == 0 && delta_q12 != 0) {
    sq0 = select(-1, 1, delta_q12 > 0);
  }
  sq0 = clamp(sq0, -max_r0, max_r0);
  if (sq0 != 0) {
    s0 = clamp(s0 + sq0, -s_cap, s_cap);
    w_target_packed[w_idx] = bitcast<u32>(s0);
  }` : isNesterov ? `
  let m_old = rem_target_w[w_idx];
  if (g0 == 0 && (mode == 0u || m_old == 0)) { return; }

  let g0_safe = clamp(g0, -3600, 3600);
  let m_dec = select(m_old / 8, clamp(m_old, -1, 1), abs(m_old) < 8);
  let m_new = clamp(m_old - m_dec + g0_safe, -30000, 30000);
  rem_target_w[w_idx] = m_new;

  let loop_mult = i32(max(1u, (uni.loop_ctrl >> 4u) & 15u));
  let raw_quantum = i32(max(1u, (uni.loop_ctrl >> 8u) & 15u));
  let phys_q12 = select(select(1024, raw_quantum * 2048, mode == 3u), raw_quantum * 4096, mode == 0u);
  let base_lr = select(select(uni.lr_div_code, uni.lr_div_loop, mode == 1u), uni.lr_div_in, mode == 2u);
  let lr_base = max(1, base_lr * loop_mult);
  let cap_m13 = select(min(uni.weight_cap_loop, 81920), min(uni.weight_cap_loop, 65536), mode == 1u);
  let loop_cap_safe = select(min(uni.weight_cap_loop, 147456), cap_m13, mode == 1u || mode == 3u);
  let s_cap = select(uni.weight_cap_code, loop_cap_safe, mode >= 1u);

  let g_harm_den = g_harmonic_denom_from_ctrl(uni.loop_ctrl);
  let ug_recip_probe = ugloat16_recip_u32(u32(g_harm_den));
  let harm_scale = select(11, 13, ug_recip_probe > 0x7fffu);
  let wd_mult = select(harm_scale * 2, harm_scale * 4, mode == 1u);

  var s0 = bitcast<i32>(w_target_packed[w_idx]);
  let a0 = abs(s0);
  let v0 = decode_g32_sram(a0);
  let dw0 = max(1, decode_g32_sram(a0 + 1) - v0);
  let v_signed0 = select(v0, -v0, s0 < 0);
  let wd_n0 = select(0, -((v_signed0 >> 4u) * select(wd_mult * 2, wd_mult * 4, mode == 2u)) / g_harm_den, mode >= 1u);
  let den0 = max(1, lr_base * dw0);
  let max_r0 = max(1, phys_q12 / dw0);
  let g_nest_raw = m_new + g0_safe;
  let n0 = select(g_nest_raw * 64, g_nest_raw * 128, mode == 2u) + wd_n0;
  let sq0 = clamp(n0 / den0, -max_r0, max_r0);
  if (sq0 != 0) {
    s0 = clamp(s0 + sq0, -s_cap, s_cap);
    w_target_packed[w_idx] = bitcast<u32>(s0);
  }` : `
  if (g0 == 0) { return; }

  let loop_mult = i32(max(1u, (uni.loop_ctrl >> 4u) & 15u));
  let raw_quantum = i32(max(1u, (uni.loop_ctrl >> 8u) & 15u));
  // Exact 1-to-1 physical step clamp matched to Gloat16, at 64x finer Q12 resolution (1/4096 physical step)!
  let phys_q12 = select(select(1024, raw_quantum * 2048, mode == 3u), raw_quantum * 4096, mode == 0u);
  let base_lr = select(select(uni.lr_div_code, uni.lr_div_loop, mode == 1u), uni.lr_div_in, mode == 2u);
  let lr_base = max(1, base_lr * loop_mult);
  // Sparse-init-preserving caps in Q12 (64x Gloat16 Q6): loops <= 65536, wTileProj <= 81920, inputs <= 147456.
  let cap_m13 = select(min(uni.weight_cap_loop, 81920), min(uni.weight_cap_loop, 65536), mode == 1u);
  let loop_cap_safe = select(min(uni.weight_cap_loop, 147456), cap_m13, mode == 1u || mode == 3u);
  let s_cap = select(uni.weight_cap_code, loop_cap_safe, mode >= 1u);

  let g_harm_den = g_harmonic_denom_from_ctrl(uni.loop_ctrl);
  let ug_recip_probe = ugloat16_recip_u32(u32(g_harm_den));
  let harm_scale = select(11, 13, ug_recip_probe > 0x7fffu);
  let wd_mult = select(harm_scale * 2, harm_scale * 4, mode == 1u);

  var s0 = bitcast<i32>(w_target_packed[w_idx]);
  let a0 = abs(s0);
  let v0 = decode_g32_sram(a0);
  let dw0 = max(1, decode_g32_sram(a0 + 1) - v0);
  let v_signed0 = select(v0, -v0, s0 < 0);
  let wd_n0 = select(0, -((v_signed0 >> 4u) * wd_mult) / g_harm_den, mode >= 1u);
  // (g0 * 4096) / (base_lr * loop_mult * 16 * dw0) === (g0 * 256) / (base_lr * loop_mult * dw0) — zero i32 overflow!
  let den0 = max(1, lr_base * dw0);
  let max_r0 = max(1, phys_q12 / dw0);
  let rem_cap0 = min(200000000, den0 * 4);
  let g0_safe = clamp(g0, -4000000, 4000000);
  let n0 = rem_target_w[w_idx] + g0_safe * 256 + wd_n0;
  let sq0 = clamp(n0 / den0, -max_r0, max_r0);
  rem_target_w[w_idx] = clamp(n0 - sq0 * den0, -rem_cap0, rem_cap0);
  if (sq0 != 0) {
    s0 = clamp(s0 + sq0, -s_cap, s_cap);
    w_target_packed[w_idx] = bitcast<u32>(s0);
  }`}
}` : `@compute @workgroup_size(256)
fn kernel_step_packed_weights(@builtin(global_invocation_id) gid: vec3<u32>) {
  let pair_idx = gid.y * 65536u + gid.x;
  let total_pairs = arrayLength(&w_target_packed);
  if (pair_idx >= total_pairs) { return; }

  let mode = uni.loop_ctrl & 3u;
  let loop_mult = i32(max(1u, (uni.loop_ctrl >> 4u) & 15u));
  let raw_quantum = i32(max(1u, (uni.loop_ctrl >> 8u) & 15u));
  let step_quantum = select(1, raw_quantum, mode == 0u || mode == 3u);
  let batch_scale: i32 = 16;
  let base_lr = select(select(uni.lr_div_code, uni.lr_div_loop, mode == 1u), uni.lr_div_in, mode == 2u);
  let lr_div = base_lr * loop_mult * batch_scale;
  let w_cap = select(uni.weight_cap_code, uni.weight_cap_loop, mode >= 1u);

  let g_harm_den = g_harmonic_denom_from_ctrl(uni.loop_ctrl);
  let ug_recip_probe = ugloat16_recip_u32(u32(g_harm_den));
  let harm_scale = select(11, 13, ug_recip_probe > 0x7fffu);

  let idx0 = pair_idx << 1u;
  let idx1 = idx0 + 1u;
  let g0 = atomicExchange(&grad_target_w[idx0], 0);
  let g1 = atomicExchange(&grad_target_w[idx1], 0);

  ${isLion ? `
  if (mode == 0u) {
    if (g0 != 0 || g1 != 0) {
      let old_pw = w_target_packed[pair_idx];
      var w_lo = unpack_lo_i16(old_pw);
      var w_hi = unpack_hi_i16(old_pw);
      let lr_code_div = max(1, (uni.lr_div_code >> 1u) * batch_scale);
      let rem_cap = lr_code_div * 4;
      if (g0 != 0) {
        let n0 = rem_target_w[idx0] + g0;
        let sq0 = clamp(n0 / lr_code_div, -step_quantum, step_quantum);
        rem_target_w[idx0] = clamp(n0 - sq0 * lr_code_div, -rem_cap, rem_cap);
        if (sq0 != 0) { w_lo = clamp(w_lo + sq0, -w_cap, w_cap); }
      }
      if (g1 != 0) {
        let n1 = rem_target_w[idx1] + g1;
        let sq1 = clamp(n1 / lr_code_div, -step_quantum, step_quantum);
        rem_target_w[idx1] = clamp(n1 - sq1 * lr_code_div, -rem_cap, rem_cap);
        if (sq1 != 0) { w_hi = clamp(w_hi + sq1, -w_cap, w_cap); }
      }
      w_target_packed[pair_idx] = pack_pair_i16(w_lo, w_hi);
    }
    return;
  }
  let st0 = bitcast<u32>(rem_target_w[idx0]);
  let st1 = bitcast<u32>(rem_target_w[idx1]);
  let m0_old = lion_unpack_lo(st0);
  let r0_old = lion_unpack_hi(st0);
  let m1_old = lion_unpack_lo(st1);
  let r1_old = lion_unpack_hi(st1);
  let act0 = (g0 != 0) || (m0_old != 0);
  let act1 = (g1 != 0) || (m1_old != 0);
  if (act0 || act1) {
    let lion_k = select(select(8, 5, mode == 2u), 12, mode == 3u);
    let phys_step_q12 = max(1, (lion_k * 1024) / max(1, base_lr));
    let old_pw = w_target_packed[pair_idx];
    var w_lo = unpack_lo_i16(old_pw);
    var w_hi = unpack_hi_i16(old_pw);
    if (act0) {
      let g0_in = clamp(g0, -1800, 1800);
      let m0_dec = select(m0_old / 16, clamp(m0_old, -1, 1), abs(m0_old) < 16);
      let m0_new = clamp(m0_old - m0_dec + g0_in, -30000, 30000);
      var r0_new = r0_old;
      if (g0 != 0 || abs(m0_old) >= 16) {
        let c0 = m0_old + g0_in * 2;
        let dir0 = lion_octave_step(c0, phys_step_q12);
        let wd0 = -(w_lo * phys_step_q12) / 16;
        let acc0 = r0_old + dir0 + wd0;
        let sq0 = clamp(acc0 / 4096, -step_quantum, step_quantum);
        r0_new = clamp(acc0 - sq0 * 4096, -30000, 30000);
        if (sq0 != 0) { w_lo = clamp(w_lo + sq0, -w_cap, w_cap); }
      }
      rem_target_w[idx0] = bitcast<i32>(lion_pack_i16(m0_new, r0_new));
    }
    if (act1) {
      let g1_in = clamp(g1, -1800, 1800);
      let m1_dec = select(m1_old / 16, clamp(m1_old, -1, 1), abs(m1_old) < 16);
      let m1_new = clamp(m1_old - m1_dec + g1_in, -30000, 30000);
      var r1_new = r1_old;
      if (g1 != 0 || abs(m1_old) >= 16) {
        let c1 = m1_old + g1_in * 2;
        let dir1 = lion_octave_step(c1, phys_step_q12);
        let wd1 = -(w_hi * phys_step_q12) / 16;
        let acc1 = r1_old + dir1 + wd1;
        let sq1 = clamp(acc1 / 4096, -step_quantum, step_quantum);
        r1_new = clamp(acc1 - sq1 * 4096, -30000, 30000);
        if (sq1 != 0) { w_hi = clamp(w_hi + sq1, -w_cap, w_cap); }
      }
      rem_target_w[idx1] = bitcast<i32>(lion_pack_i16(m1_new, r1_new));
    }
    w_target_packed[pair_idx] = pack_pair_i16(w_lo, w_hi);
  }` : isNesterov ? `
  let st0 = bitcast<u32>(rem_target_w[idx0]);
  let st1 = bitcast<u32>(rem_target_w[idx1]);
  let m0_old = lion_unpack_lo(st0); let r0_old = lion_unpack_hi(st0);
  let m1_old = lion_unpack_lo(st1); let r1_old = lion_unpack_hi(st1);
  let act0 = (g0 != 0) || (mode >= 1u && m0_old != 0);
  let act1 = (g1 != 0) || (mode >= 1u && m1_old != 0);
  if (act0 || act1) {
    let old_pw = w_target_packed[pair_idx];
    var w_lo = unpack_lo_i16(old_pw);
    var w_hi = unpack_hi_i16(old_pw);
    let safe_div = max(1, lr_div);
    if (act0) {
      let g0_in = clamp(g0, -3600, 3600);
      let m0_dec = select(m0_old / 8, clamp(m0_old, -1, 1), abs(m0_old) < 8);
      let m0_new = clamp(m0_old - m0_dec + g0_in, -30000, 30000);
      let g0_nest = select((m0_new + g0_in) / 4, (m0_new + g0_in) / 2, mode == 2u);
      let wd0 = select(0, -(w_lo * select(harm_scale * 2, harm_scale * 4, mode == 2u)) / g_harm_den, mode >= 1u);
      let n0 = (r0_old << 2u) + g0_nest + wd0;
      let sq0 = clamp(n0 / safe_div, -step_quantum, step_quantum);
      let r0_new = clamp((n0 - sq0 * safe_div) >> 2u, -30000, 30000);
      rem_target_w[idx0] = bitcast<i32>(lion_pack_i16(m0_new, r0_new));
      if (sq0 != 0) { w_lo = clamp(w_lo + sq0, -w_cap, w_cap); }
    }
    if (act1) {
      let g1_in = clamp(g1, -3600, 3600);
      let m1_dec = select(m1_old / 8, clamp(m1_old, -1, 1), abs(m1_old) < 8);
      let m1_new = clamp(m1_old - m1_dec + g1_in, -30000, 30000);
      let g1_nest = select((m1_new + g1_in) / 4, (m1_new + g1_in) / 2, mode == 2u);
      let wd1 = select(0, -(w_hi * select(harm_scale * 2, harm_scale * 4, mode == 2u)) / g_harm_den, mode >= 1u);
      let n1 = (r1_old << 2u) + g1_nest + wd1;
      let sq1 = clamp(n1 / safe_div, -step_quantum, step_quantum);
      let r1_new = clamp((n1 - sq1 * safe_div) >> 2u, -30000, 30000);
      rem_target_w[idx1] = bitcast<i32>(lion_pack_i16(m1_new, r1_new));
      if (sq1 != 0) { w_hi = clamp(w_hi + sq1, -w_cap, w_cap); }
    }
    w_target_packed[pair_idx] = pack_pair_i16(w_lo, w_hi);
  }` : `
  if (g0 != 0 || g1 != 0) {
    let old_pw = w_target_packed[pair_idx];
    var w_lo = unpack_lo_i16(old_pw);
    var w_hi = unpack_hi_i16(old_pw);
    let wd0 = select(0, -(w_lo * harm_scale) / g_harm_den, mode >= 1u);
    let wd1 = select(0, -(w_hi * harm_scale) / g_harm_den, mode >= 1u);
    let rem_cap = lr_div * 4;
    if (g0 != 0) {
      let n0 = rem_target_w[idx0] + g0 + wd0;
      let sq0 = clamp(n0 / lr_div, -step_quantum, step_quantum);
      rem_target_w[idx0] = clamp(n0 - sq0 * lr_div, -rem_cap, rem_cap);
      if (sq0 != 0) { w_lo = clamp(w_lo + sq0, -w_cap, w_cap); }
    }
    if (g1 != 0) {
      let n1 = rem_target_w[idx1] + g1 + wd1;
      let sq1 = clamp(n1 / lr_div, -step_quantum, step_quantum);
      rem_target_w[idx1] = clamp(n1 - sq1 * lr_div, -rem_cap, rem_cap);
      if (sq1 != 0) { w_hi = clamp(w_hi + sq1, -w_cap, w_cap); }
    }
    w_target_packed[pair_idx] = pack_pair_i16(w_lo, w_hi);
  }`}
}`}

// --- KERNEL 4B: Generic Zero-Drift Euclidean Remainder (or Zero-VRAM Lion) Bias Updater ---
@group(0) @binding(25) var<storage, read_write> b_target: array<i32>;
@group(0) @binding(26) var<storage, read_write> rem_target_b: array<i32>;

@compute @workgroup_size(256)
fn kernel_step_biases(@builtin(global_invocation_id) gid: vec3<u32>) {
  let idx = gid.x + gid.y * 65536u;
  let total_b = arrayLength(&b_target);
  if (idx >= total_b) { return; }

  let mode = uni.loop_ctrl & 3u;
  let loop_mult = i32(max(1u, (uni.loop_ctrl >> 4u) & 15u));
  let raw_quantum = i32(max(1u, (uni.loop_ctrl >> 8u) & 15u));
  let step_quantum = select(1, raw_quantum, mode == 0u);
  let gb = atomicExchange(&grad_b_vec[idx], 0);
  if (mode == 0u && idx < 6u) { return; }
  let mode3_cap = select(42, 16, total_b > 64u);
  let b_cap = select(select(144, 13, mode >= 1u), mode3_cap, mode == 3u);
  let b_min = select(select(-34, -2, mode >= 1u), -mode3_cap, mode == 3u);

  ${isLion ? `
  if (mode == 0u) {
    if (gb == 0) { return; }
    let g_harm_den = g_harmonic_denom_from_ctrl(uni.loop_ctrl);
    let base_div = max(1, uni.lr_div_code * 32);
    let cur_b = b_target[idx];
    let wd_b = -(cur_b * 8) / g_harm_den;
    let nb = rem_target_b[idx] + gb + wd_b;
    let sqb = clamp(nb / base_div, -step_quantum, step_quantum);
    let rem_b_cap = base_div * 4;
    rem_target_b[idx] = clamp(nb - sqb * base_div, -rem_b_cap, rem_b_cap);
    if (sqb != 0) { b_target[idx] = clamp(cur_b + sqb, b_min, b_cap); }
    return;
  }
  let st_u = bitcast<u32>(rem_target_b[idx]);
  let m_old = lion_unpack_lo(st_u);
  let r_old = lion_unpack_hi(st_u);
  if (gb == 0 && m_old == 0) { return; }
  let g_in = clamp(gb, -1800, 1800);
  let m_dec = select(m_old / 16, clamp(m_old, -1, 1), abs(m_old) < 16);
  let m_new = clamp(m_old - m_dec + g_in, -30000, 30000);
  var r_new = r_old;
  if (gb != 0 || abs(m_old) >= 16) {
    let base_lr = select(select(uni.lr_div_code, uni.lr_div_loop, mode == 1u), uni.lr_div_in, mode == 2u);
    let b_k = select(16, 24, mode == 3u);
    let b_step_q12 = max(16, (b_k * 1024) / max(1, base_lr));
    let c_dir = m_old + g_in * 2;
    let dir_q12 = lion_octave_step(c_dir, b_step_q12);
    let cur_b = b_target[idx];
    let wd_q12 = -(cur_b * b_step_q12) / 32;
    let acc_q12 = r_old + dir_q12 + wd_q12;
    let sqb = clamp(acc_q12 / 4096, -step_quantum, step_quantum);
    r_new = clamp(acc_q12 - sqb * 4096, -30000, 30000);
    if (sqb != 0) {
      b_target[idx] = clamp(cur_b + sqb, b_min, b_cap);
    }
  }
  rem_target_b[idx] = bitcast<i32>(lion_pack_i16(m_new, r_new));` : isNesterov ? `
  let st_u = bitcast<u32>(rem_target_b[idx]);
  let m_old = lion_unpack_lo(st_u);
  let r_old = lion_unpack_hi(st_u);
  if (gb == 0 && (mode == 0u || m_old == 0)) { return; }
  let g_in = clamp(gb, -3600, 3600);
  let m_dec = select(m_old / 8, clamp(m_old, -1, 1), abs(m_old) < 8);
  let m_new = clamp(m_old - m_dec + g_in, -30000, 30000);
  let g_nest = select((m_new + g_in) / 4, (m_new + g_in) / 2, mode == 2u);
  let g_harm_den = g_harmonic_denom_from_ctrl(uni.loop_ctrl);
  let batch_scale: i32 = 16;
  let b_batch_scale: i32 = 32;
  let base_div = max(1, select(
    select(uni.lr_div_code * b_batch_scale, uni.lr_div_loop * batch_scale * loop_mult * 2, mode == 1u),
    uni.lr_div_in * batch_scale * loop_mult * 2,
    mode == 2u
  ));
  let cur_b = b_target[idx];
  let b_harm_num = select(8, 13, mode >= 1u);
  let wd_b = -(cur_b * select(b_harm_num * 2, b_harm_num * 4, mode == 2u)) / g_harm_den;
  let nb = (r_old << 2u) + g_nest + wd_b;
  let sqb = clamp(nb / base_div, -step_quantum, step_quantum);
  let r_new = clamp((nb - sqb * base_div) >> 2u, -30000, 30000);
  rem_target_b[idx] = bitcast<i32>(lion_pack_i16(m_new, r_new));
  if (sqb != 0) {
    b_target[idx] = clamp(cur_b + sqb, b_min, b_cap);
  }` : `
  if (gb == 0) { return; }
  let g_harm_den = g_harmonic_denom_from_ctrl(uni.loop_ctrl);
  let batch_scale: i32 = 16;
  let b_batch_scale: i32 = 32;
  let base_div = select(
    select(uni.lr_div_code * b_batch_scale, uni.lr_div_loop * batch_scale * loop_mult * 2, mode == 1u),
    uni.lr_div_in * batch_scale * loop_mult * 2,
    mode == 2u
  );
  let cur_b = b_target[idx];
  let b_harm_num = select(8, 13, mode >= 1u);
  let wd_b = -(cur_b * b_harm_num) / g_harm_den;
  let nb = rem_target_b[idx] + gb + wd_b;
  let qb = nb / base_div;
  let sqb = clamp(qb, -step_quantum, step_quantum);
  let rem_b_cap = base_div * 4;
  rem_target_b[idx] = clamp(nb - sqb * base_div, -rem_b_cap, rem_b_cap);
  if (sqb != 0) {
    b_target[idx] = clamp(cur_b + sqb, b_min, b_cap);
  }`}
}

// --- KERNEL 4C: Pure-Integer Per-Row Loop & Input Weight Spherical L1 Normalization (0 floats, 1 storage buffer!) ---
// Locks every row of packed loop/input weights onto an L1 hypersphere when row_l1 > hi_l1 (direction-preserving Q10 rescale),
// leaving healthy rows bit-exact untouched across Gloat8, Gloat16, Gloat32, and i16!
var<workgroup> sh_norm_l1: array<i32, 256>;

@compute @workgroup_size(256)
fn kernel_norm_packed_rows(
  @builtin(local_invocation_id) lid: vec3<u32>,
  @builtin(workgroup_id) wid: vec3<u32>
) {
  let lx = lid.x;
  ${isG8 ? 'sh_g8_lut[lx] = uni.gloat_lut[lx >> 2u][lx & 3u]; workgroupBarrier();' : ''}
  let r = wid.y * 256u + wid.x;
  let cols = uni.enc_ctx_dim;
  let row_words = ${isG8 ? 'cols >> 2u' : isG32 ? 'cols' : 'cols >> 1u'};
  if (row_words == 0u) { return; }
  let total_rows = arrayLength(&w_target_packed) / row_words;
  if (r >= total_rows) { return; }

  let row_base = r * row_words;
  var local_l1: i32 = 0;
  var p: u32 = lx;
  loop {
    if (p >= row_words) { break; }
    let pw = w_target_packed[row_base + p];
    ${isG8 ? `local_l1 = local_l1 + abs(sh_g8_lut[pw & 255u]) + abs(sh_g8_lut[(pw >> 8u) & 255u]) + abs(sh_g8_lut[(pw >> 16u) & 255u]) + abs(sh_g8_lut[(pw >> 24u) & 255u]);`
      : isG32 ? `local_l1 = local_l1 + (abs(bitcast<i32>(pw)) >> 4u);`
      : `local_l1 = local_l1 + abs(unpack_lo_i16(pw)) + abs(unpack_hi_i16(pw));`}
    p = p + 256u;
  }
  sh_norm_l1[lx] = local_l1;
  workgroupBarrier();
  for (var st: u32 = 128u; st > 0u; st = st >> 1u) {
    if (lx < st) {
      sh_norm_l1[lx] = sh_norm_l1[lx] + sh_norm_l1[lx + st];
    }
    workgroupBarrier();
  }
  let row_l1 = sh_norm_l1[0];
  let hi_l1 = uni.hinge_margin;
  let tgt_l1 = uni.tile_div;
  if (row_l1 <= hi_l1 || tgt_l1 <= 0) { return; }

  let scale_q10 = clamp((tgt_l1 * 1024) / max(1, row_l1), 1, 1023);
  p = lx;
  loop {
    if (p >= row_words) { break; }
    let pw = w_target_packed[row_base + p];
    ${isG8 ? `var out_pw: u32 = 0u;
    for (var k: u32 = 0u; k < 4u; k = k + 1u) {
      let sh = k << 3u;
      let ob = (pw >> sh) & 255u;
      let vq = sh_g8_lut[ob];
      if (vq != 0) {
        let neg = vq < 0;
        let av = abs(vq);
        let nv = (av * scale_q10 + 512) / 1024;
        var nb: u32 = 0u;
        if (nv > 0) {
          var lo: u32 = 1u;
          var hi: u32 = 127u;
          for (var it: u32 = 0u; it < 7u; it = it + 1u) {
            let mid = (lo + hi) >> 1u;
            if (sh_g8_lut[mid] < nv) { lo = mid + 1u; } else { hi = mid; }
          }
          var best_u = lo;
          if (lo > 1u && abs(sh_g8_lut[lo - 1u] - nv) <= abs(sh_g8_lut[lo] - nv)) { best_u = lo - 1u; }
          nb = select(best_u, (256u - best_u) & 255u, neg);
        }
        out_pw = out_pw | (nb << sh);
      }
    }
    w_target_packed[row_base + p] = out_pw;`
      : isG32 ? `let s = bitcast<i32>(pw);
    let q_hi = s / 1024;
    let q_lo = s - q_hi * 1024;
    let ns = q_hi * scale_q10 + (q_lo * scale_q10 + select(-512, 512, s >= 0)) / 1024;
    w_target_packed[row_base + p] = bitcast<u32>(ns);`
      : `let lo = unpack_lo_i16(pw);
    let hi = unpack_hi_i16(pw);
    let n_lo = (lo * scale_q10 + select(-512, 512, lo >= 0)) / 1024;
    let n_hi = (hi * scale_q10 + select(-512, 512, hi >= 0)) / 1024;
    w_target_packed[row_base + p] = pack_pair_i16(n_lo, n_hi);`}
    p = p + 256u;
  }
}
`;
}

export class GoldenGeneralSeq2SeqEnergyPipelineWebGPU {
    constructor({
        device = null,
        maxSourceVocab = 16384,
        maxTargetVocab = 8192,
        maxDim = 377,
        parallelStreams = SEQ_EBT_PARALLEL_STREAMS,
        streamDim = SEQ_EBT_STREAM_DIM,
        tileCodeDim = SEQ_EBT_TILE_CODE_DIM,
        encLoops = SEQ_EBT_MAX_LOOPS,
        decLoops = SEQ_EBT_MAX_LOOPS,
        maxDynamicLoops = SEQ_EBT_MAX_LOOPS,
        sparseTopK = SEQ_EBT_SPARSE_TOPK,
        hingeMarginSub252 = 252,
        tileDiv = 960,
        outputMacroSlots = 1,
        boltzmannStepQuantum = 3,
        weightFormat = 'gloat16',
        gloat8Profile = 'gloat8_q2_phys',
        tieBilingualCodebook = false,
        preprojectCrossEnc = false,
        numUntiedLoopStages = 1,
        enableCrossStreamFwht = false,
        enableGlobalSentenceHorizon = false,
        enableInLoopStreamNorm = false,
        enableQuantizedFarField640 = false,
        farFieldMode = 'learned_qk',
        activeStreamsPerStep = 0,
        optimizerMode = 'sgd',
        lossMode = 'hinge3',
        enableInterLayerGain = false,
        enableLearnedGoldenCursor = false,
        maxGoldenSeqLen = 144
    } = {}) {
        this.device = device;
        this.outputMacroSlots = (outputMacroSlots | 0) >= 4 ? 4 : 1;
        this.boltzmannStepQuantum = Math.max(1, Math.min(8, boltzmannStepQuantum | 0));
        this.weightFormat = (weightFormat === 'gloat8' || weightFormat === 'gloat32' || weightFormat === 'i16') ? weightFormat : 'gloat16';
        this.g8 = this.weightFormat === 'gloat8' ? buildGloat8SuperOctProfile(gloat8Profile) : null;
        this.g16 = this.weightFormat === 'gloat16' ? buildGloat16SuperOctProfile() : null;
        this.g32 = this.weightFormat === 'gloat32' ? buildGloat32SuperOctProfile() : null;
        this.gloat8Profile = this.g8 ? this.g8.profile : null;
        this.tieBilingualCodebook = Boolean(tieBilingualCodebook);
        this.effectiveTieCodebook = false;
        this.preprojectCrossEnc = Boolean(preprojectCrossEnc);
        this.numUntiedLoopStages = Math.max(1, Math.min(4, numUntiedLoopStages | 0));
        this.enableCrossStreamFwht = Boolean(enableCrossStreamFwht);
        this.enableGlobalSentenceHorizon = Boolean(enableGlobalSentenceHorizon);
        this.enableInLoopStreamNorm = Boolean(enableInLoopStreamNorm);
        this.enableInterLayerGain = Boolean(enableInterLayerGain);
        this.enableLearnedGoldenCursor = Boolean(enableLearnedGoldenCursor);
        this.maxGoldenSeqLen = Math.max(32, Math.min(377, maxGoldenSeqLen | 0));
        this.goldenSeqStride = this.maxGoldenSeqLen + 2;
        this.enableQuantizedFarField640 = this.enableLearnedGoldenCursor ? true : Boolean(enableQuantizedFarField640);
        this.farFieldMode = this.enableLearnedGoldenCursor
            ? 'golden_cursor'
            : (this.enableQuantizedFarField640 ? (farFieldMode === 'walsh' ? 'walsh' : 'learned_qk') : 'none');
        this.useLearnedFarFieldAttn = !this.enableLearnedGoldenCursor && this.enableQuantizedFarField640 && this.farFieldMode === 'learned_qk';
        this.optimizerMode = (optimizerMode === 'lion' || optimizerMode === 'nesterov') ? optimizerMode : 'sgd';
        this.useLionOptimizer = this.optimizerMode === 'lion';
        this.lossMode = lossMode === 'boltzmann_topk16' ? 'boltzmann_topk16' : 'hinge3';
        this.useBoltzmannTopK16 = this.lossMode === 'boltzmann_topk16';
        this.tokenizer = new GoldenGeneralSubwordTileTokenizer({
            maxSourceVocab,
            maxTargetVocab,
            maxDim
        });
        this.tileCodeDim = Math.max(64, Math.min(640, Math.ceil((tileCodeDim | 0) / 32) * 32));
        this.cursorParamLen = ((this.tileCodeDim >> 4) * 48) + 48; // 24 heads (16 Near + 8 Wide) x 2 x (M/16) + 48 biases = 1,968 per side at 640d!
        this.srcWinSlots = SEQ_EBT_SRC_WIN_SLOTS; // 16 unblinded raw French tile slots!
        this.decWinSlots = SEQ_EBT_DEC_WIN_SLOTS; // 6 causal + Pass-2 draft right-context slots!
        this.farFieldSlots = 16; // 16 distant codebook far-field slots!
        this.farFieldHeads = 8; // 8 learned Q-K-V heads x (tileCodeDim / 8)
        this.farFieldHeadDim = this.tileCodeDim >> 3;
        this.winSlots = this.decWinSlots;
        this.metaDim = SEQ_EBT_META_DIM;
        this.farFieldCtxDim = this.enableQuantizedFarField640 ? this.tileCodeDim : 0; // Dedicated 640d zero-interference far-field / Wide-Golden slice!
        this.encCtxDim = this.tileCodeDim + this.metaDim + this.farFieldCtxDim; // 704d (or 1344d with FarField640 / LearnedGoldenCursor)
        this.decCtxDim = this.tileCodeDim + this.metaDim + this.farFieldCtxDim; // 704d (or 1344d with FarField640 / LearnedGoldenCursor)
        this.ctxDim = this.encCtxDim;

        this.numStreams = Math.max(4, parallelStreams | 0);
        this.streamDim = Math.max(64, Math.min(640, Math.ceil((streamDim | 0) / 32) * 32));
        this.hidDim = this.numStreams * this.streamDim;
        const reqActiveP = activeStreamsPerStep | 0;
        this.activeStreamsPerStep = (reqActiveP > 0 && reqActiveP < this.numStreams)
            ? Math.max(4, Math.min(this.numStreams, reqActiveP))
            : this.numStreams;
        this.isSparseStreamMoE = this.activeStreamsPerStep < this.numStreams;
        this.initialHidDim = this.hidDim;
        this.maxSproutedHidDim = this.hidDim;

        this.maxDynamicLoops = Math.max(2, Math.min(SEQ_EBT_MAX_LOOPS, maxDynamicLoops | 0));
        this.encLoops = Math.max(2, Math.min(this.maxDynamicLoops, encLoops | 0));
        this.decLoops = Math.max(2, Math.min(this.maxDynamicLoops, decLoops | 0));
        this.lastActualEncLoops = this.encLoops;
        this.lastActualDecLoops = this.decLoops;
        this.loopHaltingStats = {
            batchesMeasured: 0,
            sumActualEncLoops: 0,
            sumActualDecLoops: 0,
            encEarlyHalts: 0,
            decEarlyHalts: 0,
            lastEncActiveStreamsByLoop: [],
            lastDecActiveStreamsByLoop: []
        };

        this.ugloatHarmonicCfg = createUGloatConfig({ width: 16, mode: 'quantx_harmonic', pBits: 6, zeroInclusive: false });
        this.gHarmonicQuantizer = partialHarmonicQuantizer(89, 55);
        this.gHarmonicRung = 0;

        this.sparseK = sparseTopK | 0;
        this.hingeMargin = hingeMarginSub252 | 0;
        this.weightCapCode = 233;
        this.weightCapLoop = 89;

        this.numSrcVocab = 0;
        this.numVocab = 0;
        this.wEncInPacked = null;
        this.bEncIn = null;
        this.wEncStage1Packed = null;
        this.bEncStage1 = null;
        this.wEncLoopPacked = null;
        this.bEncLoop = null;
        this.wEncLoopStages = [];
        this.bEncLoopStages = [];
        this.wFwhtEnc = null;

        this.wDecInPacked = null;
        this.bDecIn = null;
        this.wDecStage1Packed = null;
        this.wCrossStage1Packed = null;
        this.bDecStage1 = null;
        this.wDecLoopPacked = null;
        this.wCrossLoopPacked = null;
        this.bDecLoop = null;
        this.wDecLoopStages = [];
        this.wCrossLoopStages = [];
        this.bDecLoopStages = [];
        this.wFwhtDec = null;
        this.wTileProjPacked = null;
        this.bTileProj = null;

        // GPU Inter-Coder Seam, Learned 8-Head Far-Field Q-K-V, or Zero-QKV Learned Golden Cursor Parameters
        this.wSeamPacked = null;
        this.bSeamStruct = null;
        this.wEncFarFieldPacked = null;
        this.bEncFarField = null;
        this.wDecFarFieldPacked = null;
        this.bDecFarField = null;
        this.encCursorParams = null;
        this.decCursorParams = null;

        this.cSrcPacked = null;
        this.cSrcHostI16 = null;
        this.cTokPacked = null;
        this.cTokHostI16 = null;
        this.bOut = null;
        this.vocabSyntaxU32 = null;

        this.alphaDirect = new Int32Array([0, 0, 0]);
        this.mlpDiv = Math.max(256, Math.round(((tileDiv | 0) * this.tileCodeDim) / 640));
        this.totalDenseParameters = 0;
        this.encoderDecoderParameters = 0;
        this.untiedStage1Parameters = 0;
        this.interCoderSeamParameters = 0;
        this.learnedGoldenCursorParameters = 0;
        this.sourceCodebookParameters = 0;
        this.tiedCodebookParameters = 0;
        this.smtAutoInitReport = null;
        this._gpuArena = null;
    }

    get effectiveEncoderLayers() {
        return 1 + this.lastActualEncLoops;
    }

    get effectiveDecoderLayers() {
        return 1 + this.lastActualDecLoops;
    }

    async init(device = null) {
        if (device) this.device = device;
        return this;
    }

    _quantizeLrDivWithUGloatGHarmonic(baseDiv, rung = this.gHarmonicRung) {
        const clampedRung = Math.max(0, Math.min(55, rung | 0));
        const qOctave = this.gHarmonicQuantizer.rungs[clampedRung] || 0;
        const baseEta = 1 / Math.max(1, baseDiv);
        const uBase = encodeUGloat(baseEta, this.ugloatHarmonicCfg);
        const decayFactor = Math.pow(1.618033988749895, -qOctave);
        const uDecay = encodeUGloat(decayFactor, this.ugloatHarmonicCfg);
        const uStepped = ugloatMul(uBase, uDecay, this.ugloatHarmonicCfg);
        const uRecip = ugloatRecip(uStepped, this.ugloatHarmonicCfg);
        const rawDiv = Math.round(decodeUGloat(uRecip, this.ugloatHarmonicCfg));
        const lrDiv = Math.max(baseDiv, Math.min(2584, rawDiv));
        return {
            rung: clampedRung,
            gHarmonicDenom: 89 + clampedRung,
            qGoldenOctave: +qOctave.toFixed(4),
            uLrHex: '0x' + uStepped.toString(16).padStart(4, '0'),
            uRecipHex: '0x' + uRecip.toString(16).padStart(4, '0'),
            lrDiv
        };
    }

    _initWeights(seed = 1597) {
        const initT0 = performance.now();
        this.numSrcVocab = Math.max(64, this.tokenizer.srcIdToTok.length);
        this.numVocab = this.tokenizer.tgtIdToTok.length;
        const P = this.numStreams;
        const Ds = this.streamDim;
        const H = this.hidDim;
        const DEnc = this.encCtxDim;
        const DDec = this.decCtxDim;
        const M = this.tileCodeDim;
        const VSrc = this.numSrcVocab;
        const V = this.numVocab;

        this.effectiveTieCodebook = Boolean(this.tieBilingualCodebook && VSrc === V);
        const KLoop = this.numUntiedLoopStages;

        const encStage1Params = (P * Ds * Ds) + H;
        const decStage1Params = (this.preprojectCrossEnc ? (P * Ds * Ds) : (P * Ds * Ds) * 2) + H;
        const encLoopTotalParams = KLoop * ((P * Ds * Ds) + H);
        const decLoopTotalParams = KLoop * ((P * Ds * Ds) + H) + (this.preprojectCrossEnc ? (P * Ds * Ds) : KLoop * (P * Ds * Ds));
        const fwhtSideParams = this.enableCrossStreamFwht ? H : 0;
        const seamParams = this.enableLearnedGoldenCursor ? 0 : (M + 64);
        const ffSideParams = this.useLearnedFarFieldAttn ? (this.farFieldHeads * this.farFieldHeadDim * this.farFieldHeadDim + this.farFieldHeads * this.farFieldSlots) : 0;
        const cursorSideParams = this.enableLearnedGoldenCursor ? this.cursorParamLen : 0;
        const encParams = (H * DEnc) + H + encStage1Params + encLoopTotalParams + fwhtSideParams + seamParams + ffSideParams + cursorSideParams;
        const decParams = (H * DDec) + H + decStage1Params + decLoopTotalParams + fwhtSideParams + ffSideParams + cursorSideParams + (M * H) + M;
        const srcCodeParams = this.effectiveTieCodebook ? 0 : (VSrc * M);
        const tgtCodeParams = (V * M) + V;
        this.untiedStage1Parameters = encStage1Params + decStage1Params;
        this.interCoderSeamParameters = seamParams;
        this.learnedGoldenCursorParameters = cursorSideParams * 2;
        this.encoderDecoderParameters = encParams + decParams;
        this.sourceCodebookParameters = srcCodeParams;
        this.tiedCodebookParameters = srcCodeParams + tgtCodeParams;
        this.totalDenseParameters = this.encoderDecoderParameters + this.tiedCodebookParameters;

        const packI16Array = (arr) => this._packHostI16ToWeightWords(arr);

        const initAxes = [];
        for (let d = 0; d < 64; d++) {
            initAxes.push({
                name: `lane_${d}`,
                bounds: [-21, 21],
                count: 15,
                scale: 'int_dynamic_range',
                topology: d >= 48 ? 'periodic' : 'linear'
            });
        }
        const seedSpec = defineGoldenProcess({
            name: 'Bilingual640dUnblinded16TwoPassGhilEncDecAutoInit',
            axes: initAxes
        });
        const metaPriors = deriveStructuralMetaPriors(seedSpec);
        const warpedSeeds = synthesizeGoldenWarpedLatticeSeeds(seedSpec, {
            numSeeds: 128,
            seed
        });

        const orthoClauses = [];
        for (let v = 1; v <= 64; v++) {
            const nxt = (v % 64) + 1;
            const fibPeer = ((v + 12) % 64) + 1;
            orthoClauses.push([-v, -nxt]);
            orthoClauses.push([v, nxt, fibPeer]);
            if ((v & 1) === 1) orthoClauses.push([v, -fibPeer, nxt]);
        }
        const bandBp = runQuantumBandBackpropGloat252(
            { numVars: 64, clauses: orthoClauses },
            { clampSub: REGULAR_LARGE_FIB18 }
        );

        const fibPalette = [-21, -13, -8, -5, -3, -2, -1, 0, 1, 2, 3, 5, 8, 13, 21, 0];
        const targetL1 = 24 * M;

        // 1A) Shared Weight-Tied English Target-Tile Codebook C_tok [V_tgt x 640]
        this.cTokHostI16 = new Int16Array(V * M);
        const synCtrl = this.tokenizer.syntaxIrController;
        const rawRow = new Int32Array(M);
        for (let v = 0; v < V; v++) {
            const tokStr = this.tokenizer.tgtIdToTok[v] || '';
            const freq = this.tokenizer.tgtFreq[v] || 1;
            const pkt = this.tokenizer.quantizer.quantizeSpanLive(tokStr, {
                keepsOpenPort: true,
                openPortCount: freq <= 15 ? 3 : 1,
                dependsOnCount: tokStr.length >= 7 ? 2 : 0
            });
            const wsA = warpedSeeds[(v * 7 + 3) % warpedSeeds.length];
            const wsB = warpedSeeds[(v * 19 + 11) % warpedSeeds.length];
            const roleV = synCtrl.tgtRoleTable[v] ?? 0;
            const wh = (Math.imul(v + 17, 2654435761) ^ Math.imul(roleV + 3, 2246822519)) >>> 0;
            const rowOff = v * M;

            for (let s = 0; s < 5; s++) {
                const stTile = pkt.tiles[Math.min(s, pkt.tiles.length - 1)];
                const gain = s < pkt.tiles.length ? 1 : 0;
                for (let j = 0; j < 16; j++) {
                    const raw = (((stTile.lanes16[j] | 0) - 126) | 0);
                    const jitter = fibPalette[wsA.choices[(s * 16 + j + v) & 63] & 15] || 0;
                    rawRow[s * 16 + j] = gain ? Math.trunc(raw / 3) + jitter : jitter;
                }
            }
            for (let m = 80; m < M; m++) {
                const ch1 = fibPalette[wsA.choices[(m + (wh & 63)) & 63] & 15] || 0;
                const ch2 = fibPalette[wsB.choices[(m * 3 + ((wh >>> 6) & 63)) & 63] & 15] || 0;
                const paritySign = (((wh >>> (m & 15)) ^ (m * 13 + v)) & 1) === 0 ? 1 : -1;
                const roleHarm = ((m & 7) === (roleV & 7)) ? (paritySign * 13) : 0;
                rawRow[m] = ch1 + ch2 + roleHarm;
            }
            let meanSum = 0;
            for (let m = 0; m < M; m++) meanSum += rawRow[m];
            const meanVal = Math.round(meanSum / M);
            let absSum = 0;
            for (let m = 0; m < M; m++) {
                rawRow[m] -= meanVal;
                absSum += Math.abs(rawRow[m]);
            }
            const scaleDen = Math.max(M, absSum);
            for (let m = 0; m < M; m++) {
                const sc = Math.round((rawRow[m] * targetL1) / scaleDen);
                this.cTokHostI16[rowOff + m] = Math.max(-89, Math.min(89, sc));
            }
        }
        if (this.outputMacroSlots > 1) {
            // Orthogonal +-24 Walsh Cold-Stub Lighthouse for dead tail macro-tile slots (exact L1 = 24 * M, zero-mean)!
            for (let m = 0; m < M; m++) {
                let x = (m ^ 29) & 31;
                x = (x & 0x55) + ((x >> 1) & 0x55);
                x = (x & 0x33) + ((x >> 2) & 0x33);
                const parity = ((x + (x >> 4)) & 1) === 1;
                this.cTokHostI16[m] = parity ? -24 : 24;
            }
        }
        this.cTokPacked = packI16Array(this.cTokHostI16);

        // 1B) GPU-Trainable French Source-Tile Codebook C_src [V_src x 640] (or shared bilingual C_src === C_tok when tied!)
        if (this.effectiveTieCodebook) {
            this.cSrcHostI16 = this.cTokHostI16;
            this.cSrcPacked = this.cTokPacked;
        } else {
            this.cSrcHostI16 = new Int16Array(VSrc * M);
            for (let sId = 0; sId < VSrc; sId++) {
                const sStr = this.tokenizer.srcIdToTok[sId] || '';
                const sFreq = this.tokenizer.srcFreq?.[sId] || 1;
                const pkt = this.tokenizer.quantizer.quantizeSpanLive(sStr, {
                    keepsOpenPort: true,
                    openPortCount: sFreq <= 15 ? 3 : 1,
                    dependsOnCount: sStr.length >= 7 ? 2 : 0
                });
                const wsA = warpedSeeds[(sId * 11 + 5) % warpedSeeds.length];
                const wsB = warpedSeeds[(sId * 23 + 17) % warpedSeeds.length];
                const roleS = synCtrl.srcRoleTable[sId] ?? 0;
                const wh = (Math.imul(sId + 31, 2654435761) ^ Math.imul(roleS + 7, 2246822519)) >>> 0;
                const rowOff = sId * M;

                for (let s = 0; s < 5; s++) {
                    const stTile = pkt.tiles[Math.min(s, pkt.tiles.length - 1)];
                    const gain = s < pkt.tiles.length ? 1 : 0;
                    for (let j = 0; j < 16; j++) {
                        const raw = (((stTile.lanes16[j] | 0) - 126) | 0);
                        const jitter = fibPalette[wsA.choices[(s * 16 + j + sId) & 63] & 15] || 0;
                        rawRow[s * 16 + j] = gain ? Math.trunc(raw / 3) + jitter : jitter;
                    }
                }
                for (let m = 80; m < M; m++) {
                    const ch1 = fibPalette[wsA.choices[(m + (wh & 63)) & 63] & 15] || 0;
                    const ch2 = fibPalette[wsB.choices[(m * 3 + ((wh >>> 6) & 63)) & 63] & 15] || 0;
                    const paritySign = (((wh >>> (m & 15)) ^ (m * 13 + sId)) & 1) === 0 ? 1 : -1;
                    const roleHarm = ((m & 7) === (roleS & 7)) ? (paritySign * 13) : 0;
                    rawRow[m] = ch1 + ch2 + roleHarm;
                }

                const affs = this.tokenizer.srcToTgtAffinities.get(sId);
                if (affs && affs.length > 0) {
                    const topLim = Math.min(3, affs.length);
                    for (let aIdx = 0; aIdx < topLim; aIdx++) {
                        const { tgtId, gainI32 } = affs[aIdx];
                        if (tgtId >= 2 && tgtId < V && gainI32 > 0) {
                            const blendW = aIdx === 0 ? Math.min(24, Math.max(8, gainI32 >> 1)) : Math.min(6, Math.max(1, gainI32 >> 3));
                            const tBase = tgtId * M;
                            for (let m = 0; m < M; m++) {
                                rawRow[m] = rawRow[m] + ((this.cTokHostI16[tBase + m] * blendW) >> 1);
                            }
                        }
                    }
                }

                let meanSum = 0;
                for (let m = 0; m < M; m++) meanSum += rawRow[m];
                const meanVal = Math.round(meanSum / M);
                let absSum = 0;
                for (let m = 0; m < M; m++) {
                    rawRow[m] -= meanVal;
                    absSum += Math.abs(rawRow[m]);
                }
                const scaleDen = Math.max(M, absSum);
                for (let m = 0; m < M; m++) {
                    const sc = Math.round((rawRow[m] * targetL1) / scaleDen);
                    this.cSrcHostI16[rowOff + m] = Math.max(-89, Math.min(89, sc));
                }
            }
            this.cSrcPacked = packI16Array(this.cSrcHostI16);
        }

        // 1C) Initialize Learned 640d Inter-Coder Seam Bilinear Weights w_seam [640] & Structural Offset Biases b_seam_struct [64]!
        const wSeamI16 = new Int16Array(M);
        for (let m = 0; m < M; m++) {
            wSeamI16[m] = 16 + ((m & 3) === 0 ? 5 : 0);
        }
        this.wSeamPacked = packI16Array(wSeamI16);
        this.bSeamStruct = new Int32Array(64);
        for (let relIdx = 0; relIdx < 32; relIdx++) {
            const rel = relIdx - 16;
            // Gentle distance locality around uncovered frontier center (rel == 0), while allowing +1/+2 post-modifier jumps!
            this.bSeamStruct[relIdx] = Math.max(-28, 21 - Math.abs(rel) * 5 + (rel === 1 ? 6 : 0));
        }
        for (let role = 0; role < 8; role++) {
            for (let isOp = 0; isOp < 2; isOp++) {
                for (let spOk = 0; spOk < 2; spOk++) {
                    const idx = 32 + role * 4 + isOp * 2 + spOk;
                    if (idx < 64) {
                        this.bSeamStruct[idx] = (isOp ? 13 : -13) + (spOk ? 8 : -8) + (role === 2 ? 5 : 0);
                    }
                }
            }
        }

        // 1D) Initialize 8-Head Learned Bilinear Q-K-V Far-Field Routers (ZERO Walsh signs!)
        if (this.useLearnedFarFieldAttn) {
            const Hff = this.farFieldHeads; // 8
            const Dh = this.farFieldHeadDim; // M / 8 (= 80 for 640d, 16 for 128d)
            const Ff = this.farFieldSlots; // 16
            const buildFarFieldSide = (salt) => {
                const wI16 = new Int16Array(Hff * Dh * Dh);
                const bI32 = new Int32Array(Hff * Ff);
                const coprimeStrides = [1, 3, 7, 9, 11, 13, 17, 19]; // All coprime to both Dh=80 and Dh=16!
                const halfDh = Dh >> 1;
                for (let hd = 0; hd < Hff; hd++) {
                    const hBase = hd * Dh * Dh;
                    const stride = coprimeStrides[hd % coprimeStrides.length];
                    for (let r = 0; r < Dh; r++) {
                        const rowOff = hBase + r * Dh;
                        if (hd === 0) {
                            wI16[rowOff + r] = 12; // Head 0: exact 1.0x semantic identity (/ 12 in WGSL)
                            const c1 = (r + salt * 3 + 1) % Dh;
                            if (c1 !== r) wI16[rowOff + c1] = ((r + salt) & 1) === 0 ? 1 : -1;
                        } else {
                            // Heads 1..7: distinct orthogonal signed 2-sparse cross-feature projections (L2 = sqrt(8^2+8^2) = 11.3 ~ 12!)
                            const colA = (r * stride + hd * 3 + salt * 5) % Dh;
                            const colB = (colA + halfDh) % Dh;
                            const sA = (((r + hd + salt) & 1) === 0) ? 8 : -8;
                            const sB = (((r + hd * 3 + salt) & 2) === 0) ? 8 : -8;
                            wI16[rowOff + colA] = sA;
                            if (colB !== colA) wI16[rowOff + colB] = sB;
                        }
                    }
                    // Gentle positional head diversity: Head 0 early/opening, Head 1 late/recent, Head 2 mid, Heads 3..7 pure content!
                    for (let f = 0; f < Ff; f++) {
                        let bv = 0;
                        if (hd === 0) bv = Math.max(-2, 6 - (f >> 1));
                        else if (hd === 1) bv = Math.max(-2, (f >> 1) - 1);
                        else if (hd === 2) bv = Math.max(-2, 4 - Math.abs(f - 7));
                        bI32[hd * Ff + f] = bv;
                    }
                }
                return { wPacked: packI16Array(wI16), bI32 };
            };
            const encFF = buildFarFieldSide(1);
            const decFF = buildFarFieldSide(2);
            this.wEncFarFieldPacked = encFF.wPacked;
            this.bEncFarField = encFF.bI32;
            this.wDecFarFieldPacked = decFF.wPacked;
            this.bDecFarField = decFF.bI32;
        } else {
            this.wEncFarFieldPacked = null;
            this.bEncFarField = null;
            this.wDecFarFieldPacked = null;
            this.bDecFarField = null;
        }

        // 1E) Initialize Zero-QKV 24-Head GPU-Learned Golden Cursor & Learned Fibonacci Input-Length Parameters
        if (this.enableLearnedGoldenCursor) {
            const buildGoldenCursorSide = (isDecSide) => {
                const params = new Int32Array(this.cursorParamLen); // [w_pos: 24*dh, w_len: 24*dh, b_pos: 24, b_len: 24]
                const dh = M >> 4;
                const wHalf = dh * 24;
                const bPosOff = wHalf * 2;
                const bLenOff = bPosOff + 24;
                const smallW = [-1, 0, 1, 0, -1, 0, 1, 0];
                const salt = isDecSide ? 29 : 13;
                for (let i = 0; i < wHalf; i++) {
                    const h1 = (Math.imul(i + 1 + salt * 31, 2654435761) >>> 24) & 7;
                    const h2 = (Math.imul(i + 7 + salt * 97, 2246822519) >>> 24) & 7;
                    params[i] = smallW[h1];
                    params[wHalf + i] = smallW[h2];
                }
                // b_pos in 1/16-token units (x16 -> Q8 in WGSL):
                // Enc Near [0..15]: ZERO-GAP contiguous [-3..+12] around velocity anchor [0..+7, -1..-3, +8..+12]!
                // Enc Wide [16..23]: mesoscale-to-global [-34, -21, -13, +16, +24, +34, 0(55), 0(144)]!
                const encBPos = [
                    0, 16, 32, 48, 64, 80, 96, 112, -16, -32, -48, 128, 144, 160, 176, 192,
                    -544, -336, -208, 256, 384, 544, 0, 0
                ];
                // Dec Near [0..15]: exact causal 8-gram [0..-7] + Fibonacci [-8, -10, -13, -17, -21, -28, -34, -45]!
                // Dec Wide [16..23]: causal mesoscale-to-global [-8, -14, -22, -35, -55, -89, -24, -48]!
                const decBPos = [
                    0, -16, -32, -48, -64, -80, -96, -112, -128, -160, -208, -272, -336, -448, -544, -720,
                    -128, -224, -352, -560, -880, -1024, -384, -768
                ];
                // Near b_len in [0..512] -> [1.0..16.0] tok (razor-sharp focal peaks!); Wide b_len in [0..1024] -> [3.0..maxSeq] tok!
                const encBLen = [
                    0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 16, 16, 32, 32, 48,
                    160, 96, 64, 64, 128, 256, 640, 1024
                ];
                const decBLen = [
                    0, 0, 0, 0, 0, 0, 0, 0, 16, 32, 48, 64, 96, 128, 160, 192,
                    64, 128, 192, 256, 384, 512, 768, 1024
                ];
                const bPosSrc = isDecSide ? decBPos : encBPos;
                const bLenSrc = isDecSide ? decBLen : encBLen;
                for (let h = 0; h < 24; h++) {
                    params[bPosOff + h] = bPosSrc[h];
                    params[bLenOff + h] = bLenSrc[h];
                }
                return params;
            };
            this.encCursorParams = buildGoldenCursorSide(false);
            this.decCursorParams = buildGoldenCursorSide(true);
        } else {
            this.encCursorParams = null;
            this.decCursorParams = null;
        }

        const buildProjWeights = (dIn, salt, alignPushPullCodebook = false, chordGain = 28) => {
            const wI16 = new Int16Array(H * dIn);
            const bI32 = new Int32Array(H);
            const metaEnd = M + this.metaDim;
            for (let h = 0; h < H; h++) {
                const p = Math.floor(h / Ds);
                const loc = h % Ds;
                const ws = warpedSeeds[(h + salt * 17) % warpedSeeds.length];
                const bpProb = bandBp.probPermille[(h + p * 5 + salt) & 63] || 500;
                const bpBias = Math.round(((bpProb - 500) * 3) / 500);
                const wh = (Math.imul(h + 1 + salt * 97, 2654435761) ^ Math.imul(p + 5, 2246822519)) >>> 0;
                const fA = M + (wh % Math.max(1, this.metaDim));
                const off = h * dIn;
                for (let d = 0; d < dIn; d++) {
                    if (d >= metaEnd) {
                        let ffVal = Math.trunc((fibPalette[ws.choices[(d + h * 7 + salt) & 63] & 15] || 0) / 13);
                        if (alignPushPullCodebook && (loc % M) === (d - metaEnd)) {
                            const railSign = (p & 1) === 0 ? 1 : -1;
                            ffVal += railSign * Math.max(2, Math.trunc(chordGain / 8));
                        }
                        wI16[off + d] = Math.max(-21, Math.min(21, ffVal));
                        continue;
                    }
                    let val = Math.trunc((fibPalette[ws.choices[(d + h * 7 + salt) & 63] & 15] || 0) / 6);
                    if (d === fA) val += ws.chiralSign > 0 ? 13 : -13;
                    if (alignPushPullCodebook && d < M && (loc % M) === d) {
                        const railSign = (p & 1) === 0 ? 1 : -1;
                        val += railSign * chordGain;
                    }
                    wI16[off + d] = Math.max(-34, Math.min(34, val));
                }
                bI32[h] = (((h + p) & 1) === 0 ? 1 : -1) + bpBias;
            }
            const packed = packI16Array(wI16);
            return { packed, bI32 };
        };

        const buildStreamBlockWeights = (salt, diagBoost = 11, chordScale = 5) => {
            const total = P * Ds * Ds;
            const wI16 = new Int16Array(total);
            const bI32 = new Int32Array(H);
            for (let p = 0; p < P; p++) {
                const pOff = p * Ds * Ds;
                const chord1 = 13 + ((p + salt) % 13) * 8;
                const chord2 = 34 + ((p + salt * 3) % 11) * 13;
                for (let i = 0; i < Ds; i++) {
                    const ws = warpedSeeds[(p * 29 + i + salt * 11) % warpedSeeds.length];
                    const rOff = pOff + i * Ds;
                    const cA = (i + chord1) % Ds;
                    const cB = (i + chord2) % Ds;
                    for (let k = 0; k < Ds; k++) {
                        let v = Math.trunc((fibPalette[ws.choices[(k + i * 3 + p + salt) & 15] & 15] || 0) / 6);
                        if (k === i) v += diagBoost;
                        else if (k === cA) v += chordScale;
                        else if (k === cB) v -= chordScale;
                        wI16[rOff + k] = Math.max(-34, Math.min(34, v));
                    }
                    bI32[p * Ds + i] = ((i + p) & 1) === 0 ? 1 : -1;
                }
            }
            const packed = packI16Array(wI16);
            return { packed, bI32 };
        };

        const encIn = buildProjWeights(DEnc, 1, true, 30);
        this.wEncInPacked = encIn.packed;
        this.bEncIn = encIn.bI32;

        const encStage1 = buildStreamBlockWeights(2, 16, 8);
        this.wEncStage1Packed = encStage1.packed;
        this.bEncStage1 = encStage1.bI32;

        this.wEncLoopStages = [];
        this.bEncLoopStages = [];
        for (let k = 0; k < KLoop; k++) {
            const st = buildStreamBlockWeights(k === 0 ? 3 : (3 + k * 17), k === 0 ? 11 : 10, 5);
            this.wEncLoopStages.push(st.packed);
            this.bEncLoopStages.push(st.bI32);
        }
        this.wEncLoopPacked = this.wEncLoopStages[0];
        this.bEncLoop = this.bEncLoopStages[0];

        const decIn = buildProjWeights(DDec, 4, true, 8);
        this.wDecInPacked = decIn.packed;
        this.bDecIn = decIn.bI32;

        const decStage1 = buildStreamBlockWeights(5, 13, 7);
        this.wDecStage1Packed = decStage1.packed;
        this.bDecStage1 = decStage1.bI32;

        if (this.preprojectCrossEnc) {
            this.wCrossStage1Packed = null;
        } else {
            const crossStage1 = buildStreamBlockWeights(6, 21, 8);
            this.wCrossStage1Packed = crossStage1.packed;
        }

        this.wDecLoopStages = [];
        this.bDecLoopStages = [];
        this.wCrossLoopStages = [];
        for (let k = 0; k < KLoop; k++) {
            const dSt = buildStreamBlockWeights(k === 0 ? 7 : (7 + k * 19), 10, 5);
            this.wDecLoopStages.push(dSt.packed);
            this.bDecLoopStages.push(dSt.bI32);
            if (k === 0 || !this.preprojectCrossEnc) {
                const cSt = buildStreamBlockWeights(k === 0 ? 8 : (8 + k * 23), 18, 5);
                this.wCrossLoopStages.push(cSt.packed);
            }
        }
        this.wDecLoopPacked = this.wDecLoopStages[0];
        this.bDecLoop = this.bDecLoopStages[0];
        this.wCrossLoopPacked = this.wCrossLoopStages[0];

        if (this.enableCrossStreamFwht) {
            this.wFwhtEnc = new Int32Array(H);
            this.wFwhtDec = new Int32Array(H);
            for (let p = 0; p < P; p++) {
                const pOff = p * Ds;
                for (let i = 0; i < Ds; i++) {
                    // Gentle deterministic golden alternating spectral initialization (|w| <= 8) so cross-stream mixing is alive from Step 0!
                    const signE = (((p ^ i) & 1) === 0) ? 1 : -1;
                    const signD = ((((p * 3) ^ i) & 1) === 0) ? 1 : -1;
                    this.wFwhtEnc[pOff + i] = p === 0 ? 8 : (signE * 5);
                    this.wFwhtDec[pOff + i] = p === 0 ? 8 : (signD * 5);
                }
            }
        } else {
            this.wFwhtEnc = null;
            this.wFwhtDec = null;
        }

        const tileProjI16 = new Int16Array(M * H);
        this.bTileProj = new Int32Array(M);
        for (let m = 0; m < M; m++) {
            const ws = warpedSeeds[(m * 11 + 7) % warpedSeeds.length];
            const rowOff = m * H;
            for (let h = 0; h < H; h++) {
                const p = Math.floor(h / Ds);
                const loc = h % Ds;
                let v = 0;
                if ((loc % M) === m) {
                    v = (p & 1) === 0 ? 18 : -18;
                } else if (((loc + p * 13) & 63) === (m & 63)) {
                    v = Math.trunc((fibPalette[ws.choices[(h + m) & 63]] || 0) / 5);
                }
                tileProjI16[rowOff + h] = v;
            }
        }
        this.wTileProjPacked = packI16Array(tileProjI16);

        this.bOut = new Int32Array(V);
        for (let v = 6; v < V; v++) {
            if (!this.tokenizer.tgtIdToTok[v]) {
                this.bOut[v] = 50000;
                continue;
            }
            const freq = this.tokenizer.tgtFreq[v] || 1;
            const logF = Math.min(7, Math.log2(Math.max(1, freq)));
            this.bOut[v] = Math.round((7 - logF) * 3);
        }
        this.bOut[SEQ_SPECIAL_IDS.PAD] = this.outputMacroSlots > 1 ? 0 : 50000;
        this.bOut[SEQ_SPECIAL_IDS.BOS] = 50000;
        this.bOut[SEQ_SPECIAL_IDS.UNK] = 35000;

        for (const leakId of synCtrl.tgtUntranslatedLeakIds) {
            if (leakId >= 6 && leakId < this.bOut.length) {
                this.bOut[leakId] = Math.max(this.bOut[leakId], 610);
            }
        }

        this.vocabSyntaxU32 = synCtrl.exportVocabSyntaxInfoU32(V, this.tokenizer);

        const unsatBld = new TileBitVectorBuilder('init_unsat_probe_');
        const probeBv = unsatBld.declareBv('cand_id', 14, 'input');
        unsatBld.assertTrue(unsatBld.eqBits(probeBv, unsatBld.constBits(SEQ_SPECIAL_IDS.EOS, 14)));
        unsatBld.assertFalse(unsatBld.eqBits(probeBv, unsatBld.constBits(SEQ_SPECIAL_IDS.EOS, 14)));
        const loweredUnsat = lowerIRToCNF(
            createSolverIR({ name: 'AutoInitFastUnsatCheck', vars: unsatBld.vars, constraints: unsatBld.constraints })
        );
        const fastUnsatHit = this._isFastUnitUnsatCNF(loweredUnsat);

        this.smtAutoInitReport = {
            architecture: 'BilingualUnfolded640dUnblinded16SeamTwoPassDraftSelfLearningGhilZeroHighway',
            totalDenseParameters: this.totalDenseParameters,
            encoderDenseParameters: encParams,
            decoderDenseParameters: decParams,
            untiedStage1Parameters: this.untiedStage1Parameters,
            interCoderSeamParameters: this.interCoderSeamParameters,
            encoderDecoderSharePct: +((this.encoderDecoderParameters / this.totalDenseParameters) * 100).toFixed(2),
            sourceTileCodebookParameters: srcCodeParams,
            targetTiedTileCodebookParameters: tgtCodeParams,
            tiedTileCodebookParameters: this.tiedCodebookParameters,
            tiedCodebookSharePct: +((this.tiedCodebookParameters / this.totalDenseParameters) * 100).toFixed(2),
            tieBilingualCodebook: this.effectiveTieCodebook,
            preprojectCrossEnc: this.preprojectCrossEnc,
            numUntiedLoopStages: this.numUntiedLoopStages,
            enableCrossStreamFwht: this.enableCrossStreamFwht,
            enableGlobalSentenceHorizon: this.enableGlobalSentenceHorizon,
            tileCodeDim: M,
            sphericalCodebookL1Target: targetL1,
            unblinded16SlotGpuSeamActive: true,
            twoPassNeuralDraftRefinementActive: true,
            gpuResidentSelfLearningGhilActive: true,
            zeroAtomic16x16TiledGemmGradActive: true,
            unfoldedGpuCodebookLookup: true,
            zeroStaticReadoutHighwayFromStep0: true,
            twoStageUntiedPlusBanachHybrid: true,
            parallelStreamsPerSide: P,
            streamDim: Ds,
            totalHiddenWidthPerSide: H,
            maxDynamicLoops: this.maxDynamicLoops,
            encDynamicLoops: this.encLoops,
            decDynamicLoops: this.decLoops,
            effectiveEncoderLayers: this.effectiveEncoderLayers,
            effectiveDecoderLayers: this.effectiveDecoderLayers,
            warpedButterflySeedsSynthesized: warpedSeeds.length,
            bandBpConvergedVars: 64,
            bandBpWallMs: bandBp.wallMs,
            structuralMetaPriorsCount: metaPriors.unaryPotentials.length,
            instantCnfUnitUnsatVerified: fastUnsatHit,
            autoInitWallMs: +(performance.now() - initT0).toFixed(2)
        };
    }

    _isFastUnitUnsatCNF(lowered) {
        if (lowered.triviallyUnsat) return true;
        const clauses = lowered.instance?.clauses;
        if (!clauses || clauses.length === 0) return false;
        const assign = new Int8Array((lowered.instance.numVars || 0) + 1);
        let changed = true;
        let passes = 0;
        while (changed && passes < 4) {
            changed = false;
            passes++;
            for (let i = 0; i < clauses.length; i++) {
                const cl = clauses[i];
                if (cl.length === 0) return true;
                let sat = false;
                let unassignedLit = 0;
                let unassignedCount = 0;
                for (let j = 0; j < cl.length; j++) {
                    const lit = cl[j];
                    const v = lit > 0 ? lit : -lit;
                    const val = assign[v];
                    if ((lit > 0 && val === 1) || (lit < 0 && val === -1)) {
                        sat = true;
                        break;
                    }
                    if (val === 0) {
                        unassignedLit = lit;
                        unassignedCount++;
                    }
                }
                if (sat) continue;
                if (unassignedCount === 0) return true;
                if (unassignedCount === 1) {
                    const uv = unassignedLit > 0 ? unassignedLit : -unassignedLit;
                    assign[uv] = unassignedLit > 0 ? 1 : -1;
                    changed = true;
                }
            }
        }
        return false;
    }

    _ensureMetalGpuArena(maxBatch = 12288, { maxResidentSteps = 360000 } = {}) {
        const dev = this.device;
        if (!dev) throw new Error('Dawn Metal WebGPU device required');

        const B = Math.max(12288, maxBatch | 0);
        const effResidentSteps = Math.max(1024, maxResidentSteps | 0);
        const VSrc = this.numSrcVocab;
        const V = this.numVocab;
        const H = this.hidDim;
        const P = this.numStreams;
        const Ds = this.streamDim;
        const DEnc = this.encCtxDim;
        const DDec = this.decCtxDim;
        const M = this.tileCodeDim;
        const SrcWSlots = this.srcWinSlots; // 16
        const DecWSlots = this.decWinSlots; // 6
        const MetaD = this.metaDim;
        const LSlots = this.maxDynamicLoops + 1;

        if (
            this._gpuArena &&
            this._gpuArena.maxBatch >= B &&
            this._gpuArena.maxResidentSteps >= effResidentSteps &&
            this._gpuArena.numSrcVocab === VSrc &&
            this._gpuArena.numVocab === V &&
            this._gpuArena.hidDim === H &&
            this._gpuArena.tieBilingualCodebook === this.effectiveTieCodebook &&
            this._gpuArena.preprojectCrossEnc === this.preprojectCrossEnc &&
            this._gpuArena.numUntiedLoopStages === this.numUntiedLoopStages &&
            this._gpuArena.enableCrossStreamFwht === this.enableCrossStreamFwht &&
            this._gpuArena.activeStreamsPerStep === this.activeStreamsPerStep &&
            this._gpuArena.optimizerMode === this.optimizerMode &&
            this._gpuArena.lossMode === this.lossMode &&
            this._gpuArena.enableInterLayerGain === this.enableInterLayerGain &&
            this._gpuArena.enableLearnedGoldenCursor === this.enableLearnedGoldenCursor &&
            this._gpuArena.maxGoldenSeqLen === this.maxGoldenSeqLen
        ) {
            return this._gpuArena;
        }
        if (this._gpuArena) {
            for (const buf of this._gpuArena.allBufs) buf.destroy();
            this._gpuArena = null;
        }

        const fwdMod = dev.createShaderModule({
            code: buildMultiLayerSeq2SeqEnergyWGSL({
                weightFormat: this.weightFormat,
                enableLearnedGoldenCursor: this.enableLearnedGoldenCursor,
                maxGoldenSeqLen: this.maxGoldenSeqLen
            })
        });
        const bwdMod = dev.createShaderModule({
            code: buildGpuTrainBackwardAndStepWGSL({
                weightFormat: this.weightFormat,
                exactLoopAdjoint: this.enableInLoopStreamNorm,
                optimizerMode: this.optimizerMode,
                useBoltzmannTopK16: this.useBoltzmannTopK16,
                enableInterLayerGain: this.enableInterLayerGain,
                enableLearnedGoldenCursor: this.enableLearnedGoldenCursor,
                maxGoldenSeqLen: this.maxGoldenSeqLen
            })
        });

        const pipeSeamRoute = dev.createComputePipeline({ layout: 'auto', compute: { module: fwdMod, entryPoint: 'kernel_intercoder_seam_route' } });
        const pipeAssembleCtx = dev.createComputePipeline({ layout: 'auto', compute: { module: fwdMod, entryPoint: 'kernel_assemble_ctx' } });
        const pipeRouteFarField = this.useLearnedFarFieldAttn
            ? dev.createComputePipeline({ layout: 'auto', compute: { module: fwdMod, entryPoint: 'kernel_route_far_field' } })
            : null;
        const pipeGoldenCursorRead = this.enableLearnedGoldenCursor
            ? dev.createComputePipeline({ layout: 'auto', compute: { module: fwdMod, entryPoint: 'kernel_golden_cursor_read' } })
            : null;
        const pipeRouteTopkStreams = this.isSparseStreamMoE
            ? dev.createComputePipeline({ layout: 'auto', compute: { module: fwdMod, entryPoint: 'kernel_route_topk_streams' } })
            : null;
        const pipeProjInGemm = dev.createComputePipeline({ layout: 'auto', compute: { module: fwdMod, entryPoint: 'kernel_proj_in_gemm_16x16' } });
        const pipeEncLoop = dev.createComputePipeline({ layout: 'auto', compute: { module: fwdMod, entryPoint: 'kernel_enc_loop_gemm_16x16' } });
        const pipeDecLoop = dev.createComputePipeline({ layout: 'auto', compute: { module: fwdMod, entryPoint: 'kernel_dec_loop_gemm_16x16' } });
        const pipePreprojCross = this.preprojectCrossEnc
            ? dev.createComputePipeline({ layout: 'auto', compute: { module: fwdMod, entryPoint: 'kernel_preproj_cross_gemm_16x16' } })
            : null;
        const pipeDecLoopPreproj = this.preprojectCrossEnc
            ? dev.createComputePipeline({ layout: 'auto', compute: { module: fwdMod, entryPoint: 'kernel_dec_loop_preproj_gemm_16x16' } })
            : null;
        const pipeFwhtStreamMix = this.enableCrossStreamFwht
            ? dev.createComputePipeline({ layout: 'auto', compute: { module: fwdMod, entryPoint: 'kernel_fwht_stream_mix' } })
            : null;
        const pipeTileProj = dev.createComputePipeline({ layout: 'auto', compute: { module: fwdMod, entryPoint: 'kernel_tile_proj_gemm_16x16' } });
        const pipeTileNorm = dev.createComputePipeline({ layout: 'auto', compute: { module: fwdMod, entryPoint: 'kernel_tile_norm' } });
        const pipeStreamStateNorm = this.enableInLoopStreamNorm
            ? dev.createComputePipeline({ layout: 'auto', compute: { module: fwdMod, entryPoint: 'kernel_stream_state_norm' } })
            : null;
        const pipeReadout = dev.createComputePipeline({ layout: 'auto', compute: { module: fwdMod, entryPoint: 'kernel_layer2_energies' } });

        const pipeRivals = dev.createComputePipeline({ layout: 'auto', compute: { module: bwdMod, entryPoint: 'kernel_find_rivals' } });
        const pipeSelectTopkDecode = dev.createComputePipeline({ layout: 'auto', compute: { module: bwdMod, entryPoint: 'kernel_select_topk_decode' } });
        const pipeBwdCodebook = dev.createComputePipeline({ layout: 'auto', compute: { module: bwdMod, entryPoint: 'kernel_bwd_codebook' } });
        const pipeInterLayerGain = this.enableInterLayerGain
            ? dev.createComputePipeline({ layout: 'auto', compute: { module: bwdMod, entryPoint: 'kernel_interlayer_sampled_gain' } })
            : null;
        const pipeBwdTileProjDx = dev.createComputePipeline({ layout: 'auto', compute: { module: bwdMod, entryPoint: 'kernel_bwd_tile_proj_dx_gemm_16x16' } });
        const pipeBwdLoopPrep = dev.createComputePipeline({ layout: 'auto', compute: { module: bwdMod, entryPoint: 'kernel_bwd_loop_prep' } });
        const pipeBwdDecLoopPrepPreproj = this.preprojectCrossEnc
            ? dev.createComputePipeline({ layout: 'auto', compute: { module: bwdMod, entryPoint: 'kernel_bwd_dec_loop_prep_preproj' } })
            : null;
        const pipeBwdDecLoopDx = dev.createComputePipeline({ layout: 'auto', compute: { module: bwdMod, entryPoint: 'kernel_bwd_dec_loop_dx_gemm_16x16' } });
        const pipeBwdDecSelfDx = this.preprojectCrossEnc
            ? dev.createComputePipeline({ layout: 'auto', compute: { module: bwdMod, entryPoint: 'kernel_bwd_dec_self_dx_gemm_16x16' } })
            : null;
        const pipeBwdCrossDx = this.preprojectCrossEnc
            ? dev.createComputePipeline({ layout: 'auto', compute: { module: bwdMod, entryPoint: 'kernel_bwd_cross_dx_gemm_16x16' } })
            : null;
        const pipeBwdFwhtStreamMix = this.enableCrossStreamFwht
            ? dev.createComputePipeline({ layout: 'auto', compute: { module: bwdMod, entryPoint: 'kernel_bwd_fwht_stream_mix' } })
            : null;
        const pipeBwdEncLoopDx = dev.createComputePipeline({ layout: 'auto', compute: { module: bwdMod, entryPoint: 'kernel_bwd_enc_loop_dx_gemm_16x16' } });
        const pipeBwdProjInPrep = dev.createComputePipeline({ layout: 'auto', compute: { module: bwdMod, entryPoint: 'kernel_bwd_proj_in_prep' } });
        const pipeBwdProjInDx = dev.createComputePipeline({ layout: 'auto', compute: { module: bwdMod, entryPoint: 'kernel_bwd_proj_in_dx_gemm_16x16' } });
        const pipeBwdRectDw = dev.createComputePipeline({ layout: 'auto', compute: { module: bwdMod, entryPoint: 'kernel_bwd_rect_dw_16x16' } });
        const pipeBwdStreamDw = dev.createComputePipeline({ layout: 'auto', compute: { module: bwdMod, entryPoint: 'kernel_bwd_stream_dw_16x16' } });
        const pipeBwdInputCodebook = dev.createComputePipeline({ layout: 'auto', compute: { module: bwdMod, entryPoint: 'kernel_bwd_input_codebook' } });
        const pipeBwdSeam = dev.createComputePipeline({ layout: 'auto', compute: { module: bwdMod, entryPoint: 'kernel_bwd_intercoder_seam' } });
        const pipeBwdFarFieldSlot = this.useLearnedFarFieldAttn
            ? dev.createComputePipeline({ layout: 'auto', compute: { module: bwdMod, entryPoint: 'kernel_bwd_far_field_slot' } })
            : null;
        const pipeBwdFarFieldDw = this.useLearnedFarFieldAttn
            ? dev.createComputePipeline({ layout: 'auto', compute: { module: bwdMod, entryPoint: 'kernel_bwd_far_field_dw' } })
            : null;
        const pipeBwdGoldenCursor = this.enableLearnedGoldenCursor
            ? dev.createComputePipeline({ layout: 'auto', compute: { module: bwdMod, entryPoint: 'kernel_bwd_golden_cursor' } })
            : null;
        const pipeStepCursorParams = this.enableLearnedGoldenCursor
            ? dev.createComputePipeline({ layout: 'auto', compute: { module: bwdMod, entryPoint: 'kernel_step_cursor_params' } })
            : null;
        const pipeStepWeights = dev.createComputePipeline({ layout: 'auto', compute: { module: bwdMod, entryPoint: 'kernel_step_packed_weights' } });
        const pipeStepBiases = dev.createComputePipeline({ layout: 'auto', compute: { module: bwdMod, entryPoint: 'kernel_step_biases' } });
        const pipeNormPackedRows = dev.createComputePipeline({ layout: 'auto', compute: { module: bwdMod, entryPoint: 'kernel_norm_packed_rows' } });

        let totalMetalBytes = 0;
        const allBufs = [];
        const mk = (bytes, usage) => {
            const aligned = Math.max(64, Math.ceil(bytes / 16) * 16);
            totalMetalBytes += aligned;
            const b = dev.createBuffer({ size: aligned, usage });
            allBufs.push(b);
            return b;
        };

        const S_RW = GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC;
        const S_DST = GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST;

        const defaultBatchCap = H > 40960 ? 256 : 1024;
        const computeBatchCap = Math.max(64, Math.min(1024, defaultBatchCap));
        const FFSlots = this.farFieldSlots; // 16 orthogonal 640d far-field codebook slots
        const GoldenSeqStride = this.goldenSeqStride; // maxGoldenSeqLen + 2
        const uniBuf = mk(1088, GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST);
        const srcWinIdsBuf = mk(computeBatchCap * SrcWSlots * 4, S_RW);  // [B * 16] packed descriptors!
        const seamWeightsBuf = mk(computeBatchCap * SrcWSlots * 4, S_RW);// [B * 16] GPU Inter-Coder Seam routing weights!
        const goldSeamSlotsBuf = mk(computeBatchCap * 4, S_RW);          // [B] gold aligned slot [0..15]
        const encMetaBuf = mk(computeBatchCap * MetaD * 4, S_RW);
        const decWinIdsBuf = mk(computeBatchCap * DecWSlots * 4, S_RW);  // [B * 6] causal + Pass-2 draft lookahead!
        const decMetaBuf = mk(computeBatchCap * MetaD * 4, S_RW);
        const encFarFieldIdsBuf = mk(computeBatchCap * FFSlots * 4, S_RW); // [B * 16] out-of-window source token IDs!
        const decFarFieldIdsBuf = mk(computeBatchCap * FFSlots * 4, S_RW); // [B * 16] distant target prefix token IDs!
        const srcSeqIdsBuf = this.enableLearnedGoldenCursor ? mk(computeBatchCap * GoldenSeqStride * 4, S_RW) : null;
        const decSeqIdsBuf = this.enableLearnedGoldenCursor ? mk(computeBatchCap * GoldenSeqStride * 4, S_RW) : null;
        const encCtxBuf = mk(computeBatchCap * DEnc * 4, S_RW);
        const decCtxBuf = mk(computeBatchCap * DDec * 4, S_RW);
        const dCtxCodeBuf = mk(computeBatchCap * M * 4, S_RW);
        const loopConvBuf = mk(64, S_RW);
        const loopConvReadBuf = mk(64, GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ);

        const tgtIdsBuf = mk(computeBatchCap * 4, S_RW);
        const smtRivalsBuf = mk(computeBatchCap * 4, S_RW);
        const stepSyntaxStateBuf = mk(computeBatchCap * 2 * 4, S_RW);    // [B * 2] u32 4-bank GHIL contexts!
        const vocabSyntaxBuf = mk(V * 4, S_RW);                          // [V] u32 syntax/morph descriptors!
        const ghilCircuitBankBuf = mk(576 * 4, S_RW);                    // [576] u32 GPU-resident 16-circuit LUT bank!
        const ghilViolationTelemetryBuf = mk(2064 * 4, S_RW);            // [2064] atomic<u32> live 4-bank gold/error profiler!
        const ghilTelemetryReadBuf = mk(2064 * 4, GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ);
        const draftCurrIdsBuf = mk(computeBatchCap * 4, S_RW);           // [B] Pass-1 draft IDs for Pass-2 critique!
        const decodeTopkOutBuf = mk(computeBatchCap * 24 * 4, S_RW);     // [B * 24] GPU Top-8 + raw Top-1 + Pass-2 energies!
        const decodeTopkReadBuf = mk(computeBatchCap * 24 * 4, GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ);

        const encStatesBuf = mk(LSlots * computeBatchCap * H * 4, S_RW);
        const decStatesBuf = mk(LSlots * computeBatchCap * H * 4, S_RW);
        const crossProjBuf = this.preprojectCrossEnc ? mk(computeBatchCap * H * 4, S_RW) : null;
        const dCrossSumBuf = this.preprojectCrossEnc ? mk(computeBatchCap * H * 4, S_RW) : null;
        const dAnchorBuf = this.enableInLoopStreamNorm ? mk(computeBatchCap * H * 4, S_RW) : null;
        const zHatTilesBuf = mk(computeBatchCap * M * 4, S_RW);
        const dZHatBuf = mk(computeBatchCap * M * 4, S_RW);
        const midGainSlotCount = Math.max(1, this.maxDynamicLoops - 1);
        const zHatMidBuf = this.enableInterLayerGain ? mk(computeBatchCap * M * 4, S_RW) : null;
        const dZHatMidBufs = this.enableInterLayerGain
            ? Array.from({ length: midGainSlotCount }, () => mk(computeBatchCap * M * 4, S_RW))
            : null;
        const midRivalsBuf = this.enableInterLayerGain ? mk(computeBatchCap * 8 * 4, S_RW) : null;
        const prevMarginBuf = this.enableInterLayerGain ? mk(computeBatchCap * 8 * 4, S_RW) : null;
        const gainStatsReadBuf = this.enableInterLayerGain ? mk(computeBatchCap * 8 * 4, GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ) : null;
        const dDeltaBuf = mk(computeBatchCap * H * 4, S_RW);             // [B * H] zero-atomic activation/delta scratch!
        const dDecBufA = mk(computeBatchCap * H * 4, S_RW);
        const dDecBufB = mk(computeBatchCap * H * 4, S_RW);
        const dEncBufA = mk(computeBatchCap * H * 4, S_RW);
        const dEncBufB = mk(computeBatchCap * H * 4, S_RW);
        const dummyStreamRwBuf = mk(64, S_RW);                           // Non-aliased dummy buffer when do_cross == 0!

        const energySlabVocab = Math.max(8192, V);
        const energiesBuf = mk(computeBatchCap * energySlabVocab * 4, S_RW);
        dev.queue.writeBuffer(energiesBuf, 0, new Int32Array(256));

        const residentSrcWinSlab = mk(effResidentSteps * SrcWSlots * 4, S_RW);
        const residentEncMetaSlab = mk(effResidentSteps * MetaD * 4, S_RW);
        const residentDecWinSlab = mk(effResidentSteps * DecWSlots * 4, S_RW);
        const residentDecMetaSlab = mk(effResidentSteps * MetaD * 4, S_RW);
        const residentEncFarFieldSlab = mk(effResidentSteps * FFSlots * 4, S_RW);
        const residentDecFarFieldSlab = mk(effResidentSteps * FFSlots * 4, S_RW);
        const residentSrcSeqSlab = this.enableLearnedGoldenCursor ? mk(effResidentSteps * GoldenSeqStride * 4, S_RW) : null;
        const residentDecSeqSlab = this.enableLearnedGoldenCursor ? mk(effResidentSteps * GoldenSeqStride * 4, S_RW) : null;
        const residentTgtSlab = mk(effResidentSteps * 4, S_RW);
        const residentSmtRivalSlab = mk(effResidentSteps * 4, S_RW);
        const residentStepSyntaxSlab = mk(effResidentSteps * 2 * 4, S_RW);
        const residentGoldSeamSlab = mk(effResidentSteps * 4, S_RW);

        const packShift = this.weightFormat === 'gloat8' ? 2 : (this.weightFormat === 'gloat32' ? 0 : 1);
        const encInPackedBytes = ((H * DEnc) >> packShift) * 4;
        const encInElemCount = H * DEnc;
        const decInPackedBytes = ((H * DDec) >> packShift) * 4;
        const decInElemCount = H * DDec;
        const loopPackedBytes = ((P * Ds * Ds) >> packShift) * 4;
        const loopElemCount = P * Ds * Ds;
        const tileProjPackedBytes = ((M * H) >> packShift) * 4;
        const tileProjElemCount = M * H;
        const seamWPackedBytes = (M >> packShift) * 4;
        const ffWElemCount = this.farFieldHeads * this.farFieldHeadDim * this.farFieldHeadDim;
        const ffWPackedBytes = (ffWElemCount >> packShift) * 4;
        const ffBiasLen = this.farFieldHeads * FFSlots;
        const ffCacheStride = M * 2 + ffBiasLen;
        const srcCodePackedBytes = ((VSrc * M) >> packShift) * 4;
        const srcCodeElemCount = VSrc * M;
        const codePackedBytes = ((V * M) >> packShift) * 4;
        const codeElemCount = V * M;

        const wEncInBuf = mk(encInPackedBytes, S_RW);
        const bEncInBuf = mk(H * 4, S_RW);
        const remWEncInBuf = mk(encInElemCount * 4, S_RW);
        const remBEncInBuf = mk(H * 4, S_RW);
        const gradWEncInBuf = mk(encInElemCount * 4, S_RW);
        const gradBEncInBuf = mk(H * 4, S_RW);

        const wEncStage1Buf = mk(loopPackedBytes, S_RW);
        const bEncStage1Buf = mk(H * 4, S_RW);
        const remWEncStage1Buf = mk(loopElemCount * 4, S_RW);
        const remBEncStage1Buf = mk(H * 4, S_RW);
        const gradWEncStage1Buf = mk(loopElemCount * 4, S_RW);
        const gradBEncStage1Buf = mk(H * 4, S_RW);

        const KLoop = this.numUntiedLoopStages;
        const wEncLoopBufs = [];
        const bEncLoopBufs = [];
        const remWEncLoopBufs = [];
        const remBEncLoopBufs = [];
        const gradWEncLoopBufs = [];
        const gradBEncLoopBufs = [];
        for (let k = 0; k < KLoop; k++) {
            wEncLoopBufs.push(mk(loopPackedBytes, S_RW));
            bEncLoopBufs.push(mk(H * 4, S_RW));
            remWEncLoopBufs.push(mk(loopElemCount * 4, S_RW));
            remBEncLoopBufs.push(mk(H * 4, S_RW));
            gradWEncLoopBufs.push(mk(loopElemCount * 4, S_RW));
            gradBEncLoopBufs.push(mk(H * 4, S_RW));
        }
        const wEncLoopBuf = wEncLoopBufs[0];
        const bEncLoopBuf = bEncLoopBufs[0];
        const remWEncLoopBuf = remWEncLoopBufs[0];
        const remBEncLoopBuf = remBEncLoopBufs[0];
        const gradWEncLoopBuf = gradWEncLoopBufs[0];
        const gradBEncLoopBuf = gradBEncLoopBufs[0];

        const wDecInBuf = mk(decInPackedBytes, S_RW);
        const bDecInBuf = mk(H * 4, S_RW);
        const remWDecInBuf = mk(decInElemCount * 4, S_RW);
        const remBDecInBuf = mk(H * 4, S_RW);
        const gradWDecInBuf = mk(decInElemCount * 4, S_RW);
        const gradBDecInBuf = mk(H * 4, S_RW);

        const wDecStage1Buf = mk(loopPackedBytes, S_RW);
        const wCrossStage1Buf = this.preprojectCrossEnc ? null : mk(loopPackedBytes, S_RW);
        const bDecStage1Buf = mk(H * 4, S_RW);
        const remWDecStage1Buf = mk(loopElemCount * 4, S_RW);
        const remWCrossStage1Buf = this.preprojectCrossEnc ? null : mk(loopElemCount * 4, S_RW);
        const remBDecStage1Buf = mk(H * 4, S_RW);
        const gradWDecStage1Buf = mk(loopElemCount * 4, S_RW);
        const gradWCrossStage1Buf = this.preprojectCrossEnc ? null : mk(loopElemCount * 4, S_RW);
        const gradBDecStage1Buf = mk(H * 4, S_RW);

        const wDecLoopBufs = [];
        const wCrossLoopBufs = [];
        const bDecLoopBufs = [];
        const remWDecLoopBufs = [];
        const remWCrossLoopBufs = [];
        const remBDecLoopBufs = [];
        const gradWDecLoopBufs = [];
        const gradWCrossLoopBufs = [];
        const gradBDecLoopBufs = [];
        for (let k = 0; k < KLoop; k++) {
            wDecLoopBufs.push(mk(loopPackedBytes, S_RW));
            bDecLoopBufs.push(mk(H * 4, S_RW));
            remWDecLoopBufs.push(mk(loopElemCount * 4, S_RW));
            remBDecLoopBufs.push(mk(H * 4, S_RW));
            gradWDecLoopBufs.push(mk(loopElemCount * 4, S_RW));
            gradBDecLoopBufs.push(mk(H * 4, S_RW));
            if (k === 0 || !this.preprojectCrossEnc) {
                wCrossLoopBufs.push(mk(loopPackedBytes, S_RW));
                remWCrossLoopBufs.push(mk(loopElemCount * 4, S_RW));
                gradWCrossLoopBufs.push(mk(loopElemCount * 4, S_RW));
            }
        }
        const wDecLoopBuf = wDecLoopBufs[0];
        const wCrossLoopBuf = wCrossLoopBufs[0];
        const bDecLoopBuf = bDecLoopBufs[0];
        const remWDecLoopBuf = remWDecLoopBufs[0];
        const remWCrossLoopBuf = remWCrossLoopBufs[0];
        const remBDecLoopBuf = remBDecLoopBufs[0];
        const gradWDecLoopBuf = gradWDecLoopBufs[0];
        const gradWCrossLoopBuf = gradWCrossLoopBufs[0];
        const gradBDecLoopBuf = gradBDecLoopBufs[0];

        const wTileProjBuf = mk(tileProjPackedBytes, S_RW);
        const bTileProjBuf = mk(M * 4, S_RW);
        const remWTileProjBuf = mk(tileProjElemCount * 4, S_RW);
        const remBTileProjBuf = mk(M * 4, S_RW);
        const gradWTileProjBuf = mk(tileProjElemCount * 4, S_RW);
        const gradBTileProjBuf = mk(M * 4, S_RW);

        // Inter-Coder Seam GPU Buffers (w_seam [640] + b_seam_struct [64])
        const wSeamBuf = mk(seamWPackedBytes, S_RW);
        const bSeamStructBuf = mk(64 * 4, S_RW);
        const remWSeamBuf = mk(M * 4, S_RW);
        const remBSeamBuf = mk(64 * 4, S_RW);
        const gradWSeamBuf = mk(M * 4, S_RW);
        const gradBSeamBuf = mk(64 * 4, S_RW);

        // Learned 8-Head Bilinear Q-K-V Far-Field Router Buffers (Enc + Dec, ZERO Walsh signs!)
        const wEncFarFieldBuf = this.useLearnedFarFieldAttn ? mk(ffWPackedBytes, S_RW) : null;
        const bEncFarFieldBuf = this.useLearnedFarFieldAttn ? mk(ffBiasLen * 4, S_RW) : null;
        const remWEncFarFieldBuf = this.useLearnedFarFieldAttn ? mk(ffWElemCount * 4, S_RW) : null;
        const remBEncFarFieldBuf = this.useLearnedFarFieldAttn ? mk(ffBiasLen * 4, S_RW) : null;
        const gradWEncFarFieldBuf = this.useLearnedFarFieldAttn ? mk(ffWElemCount * 4, S_RW) : null;
        const gradBEncFarFieldBuf = this.useLearnedFarFieldAttn ? mk(ffBiasLen * 4, S_RW) : null;
        const wDecFarFieldBuf = this.useLearnedFarFieldAttn ? mk(ffWPackedBytes, S_RW) : null;
        const bDecFarFieldBuf = this.useLearnedFarFieldAttn ? mk(ffBiasLen * 4, S_RW) : null;
        const remWDecFarFieldBuf = this.useLearnedFarFieldAttn ? mk(ffWElemCount * 4, S_RW) : null;
        const remBDecFarFieldBuf = this.useLearnedFarFieldAttn ? mk(ffBiasLen * 4, S_RW) : null;
        const gradWDecFarFieldBuf = this.useLearnedFarFieldAttn ? mk(ffWElemCount * 4, S_RW) : null;
        const gradBDecFarFieldBuf = this.useLearnedFarFieldAttn ? mk(ffBiasLen * 4, S_RW) : null;
        const encFfCacheBuf = this.useLearnedFarFieldAttn ? mk(computeBatchCap * ffCacheStride * 4, S_RW) : null;
        const decFfCacheBuf = this.useLearnedFarFieldAttn ? mk(computeBatchCap * ffCacheStride * 4, S_RW) : null;
        const ffDqBuf = this.useLearnedFarFieldAttn ? mk(computeBatchCap * M * 4, S_RW) : null;

        // Zero-QKV 24-Head Learned Golden Cursor Buffers (3,936 total int32 params = 26x smaller than Q-K-V!)
        const curParamLen = this.cursorParamLen;
        const curCacheStride = M + 96;
        const encCursorParamsBuf = this.enableLearnedGoldenCursor ? mk(curParamLen * 4, S_RW) : null;
        const decCursorParamsBuf = this.enableLearnedGoldenCursor ? mk(curParamLen * 4, S_RW) : null;
        const remEncCursorParamsBuf = this.enableLearnedGoldenCursor ? mk(curParamLen * 4, S_RW) : null;
        const remDecCursorParamsBuf = this.enableLearnedGoldenCursor ? mk(curParamLen * 4, S_RW) : null;
        const gradEncCursorParamsBuf = this.enableLearnedGoldenCursor ? mk(curParamLen * 4, S_RW) : null;
        const gradDecCursorParamsBuf = this.enableLearnedGoldenCursor ? mk(curParamLen * 4, S_RW) : null;
        const encCursorCacheBuf = this.enableLearnedGoldenCursor ? mk(computeBatchCap * curCacheStride * 4, S_RW) : null;
        const decCursorCacheBuf = this.enableLearnedGoldenCursor ? mk(computeBatchCap * curCacheStride * 4, S_RW) : null;
        const encCursorParamsReadBuf = this.enableLearnedGoldenCursor ? mk(curParamLen * 4, GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ) : null;
        const decCursorParamsReadBuf = this.enableLearnedGoldenCursor ? mk(curParamLen * 4, GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ) : null;

        const cTokBuf = mk(codePackedBytes, S_RW);
        const cTokSyncReadBuf = mk(codePackedBytes, GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ);
        const bOutBuf = mk(V * 4, S_RW);
        const remCTokBuf = mk(codeElemCount * 4, S_RW);
        const remBOutBuf = mk(V * 4, S_RW);
        const gradCTokBuf = mk(codeElemCount * 4, S_RW);
        const gradBOutBuf = mk(V * 4, S_RW);

        const cSrcBuf = this.effectiveTieCodebook ? cTokBuf : mk(srcCodePackedBytes, S_RW);
        const cSrcSyncReadBuf = this.effectiveTieCodebook ? cTokSyncReadBuf : mk(srcCodePackedBytes, GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ);
        const remCSrcBuf = this.effectiveTieCodebook ? remCTokBuf : mk(srcCodeElemCount * 4, S_RW);
        const gradCSrcBuf = this.effectiveTieCodebook ? gradCTokBuf : mk(srcCodeElemCount * 4, S_RW);

        const wFwhtEncBuf = this.enableCrossStreamFwht ? mk(H * 4, S_RW) : null;
        const remWFwhtEncBuf = this.enableCrossStreamFwht ? mk(H * 4, S_RW) : null;
        const gradWFwhtEncBuf = this.enableCrossStreamFwht ? mk(H * 4, S_RW) : null;
        const wFwhtDecBuf = this.enableCrossStreamFwht ? mk(H * 4, S_RW) : null;
        const remWFwhtDecBuf = this.enableCrossStreamFwht ? mk(H * 4, S_RW) : null;
        const gradWFwhtDecBuf = this.enableCrossStreamFwht ? mk(H * 4, S_RW) : null;

        const extraLoopParamSections = [];
        for (let k = 1; k < KLoop; k++) {
            const sNum = k + 1;
            extraLoopParamSections.push(
                { name: `wEncLoopStage${sNum}Packed`, dtype: 'uint32', length: loopPackedBytes >> 2, byteLength: loopPackedBytes, buf: wEncLoopBufs[k] },
                { name: `bEncLoopStage${sNum}`, dtype: 'int32', length: H, byteLength: H * 4, buf: bEncLoopBufs[k] },
                { name: `wDecLoopStage${sNum}Packed`, dtype: 'uint32', length: loopPackedBytes >> 2, byteLength: loopPackedBytes, buf: wDecLoopBufs[k] },
                { name: `bDecLoopStage${sNum}`, dtype: 'int32', length: H, byteLength: H * 4, buf: bDecLoopBufs[k] }
            );
            if (!this.preprojectCrossEnc) {
                extraLoopParamSections.push(
                    { name: `wCrossLoopStage${sNum}Packed`, dtype: 'uint32', length: loopPackedBytes >> 2, byteLength: loopPackedBytes, buf: wCrossLoopBufs[k] }
                );
            }
        }

        const paramSections = [
            { name: 'wEncInPacked', dtype: 'uint32', length: encInPackedBytes >> 2, byteLength: encInPackedBytes, buf: wEncInBuf },
            { name: 'bEncIn', dtype: 'int32', length: H, byteLength: H * 4, buf: bEncInBuf },
            { name: 'wEncStage1Packed', dtype: 'uint32', length: loopPackedBytes >> 2, byteLength: loopPackedBytes, buf: wEncStage1Buf },
            { name: 'bEncStage1', dtype: 'int32', length: H, byteLength: H * 4, buf: bEncStage1Buf },
            { name: 'wEncLoopPacked', dtype: 'uint32', length: loopPackedBytes >> 2, byteLength: loopPackedBytes, buf: wEncLoopBuf },
            { name: 'bEncLoop', dtype: 'int32', length: H, byteLength: H * 4, buf: bEncLoopBuf },
            { name: 'wDecInPacked', dtype: 'uint32', length: decInPackedBytes >> 2, byteLength: decInPackedBytes, buf: wDecInBuf },
            { name: 'bDecIn', dtype: 'int32', length: H, byteLength: H * 4, buf: bDecInBuf },
            { name: 'wDecStage1Packed', dtype: 'uint32', length: loopPackedBytes >> 2, byteLength: loopPackedBytes, buf: wDecStage1Buf },
            ...(!this.preprojectCrossEnc
                ? [{ name: 'wCrossStage1Packed', dtype: 'uint32', length: loopPackedBytes >> 2, byteLength: loopPackedBytes, buf: wCrossStage1Buf }]
                : []),
            { name: 'bDecStage1', dtype: 'int32', length: H, byteLength: H * 4, buf: bDecStage1Buf },
            { name: 'wDecLoopPacked', dtype: 'uint32', length: loopPackedBytes >> 2, byteLength: loopPackedBytes, buf: wDecLoopBuf },
            { name: 'wCrossLoopPacked', dtype: 'uint32', length: loopPackedBytes >> 2, byteLength: loopPackedBytes, buf: wCrossLoopBuf },
            { name: 'bDecLoop', dtype: 'int32', length: H, byteLength: H * 4, buf: bDecLoopBuf },
            ...extraLoopParamSections,
            ...(this.enableCrossStreamFwht
                ? [
                    { name: 'wFwhtEnc', dtype: 'int32', length: H, byteLength: H * 4, buf: wFwhtEncBuf },
                    { name: 'wFwhtDec', dtype: 'int32', length: H, byteLength: H * 4, buf: wFwhtDecBuf }
                ]
                : []),
            { name: 'wTileProjPacked', dtype: 'uint32', length: tileProjPackedBytes >> 2, byteLength: tileProjPackedBytes, buf: wTileProjBuf },
            { name: 'bTileProj', dtype: 'int32', length: M, byteLength: M * 4, buf: bTileProjBuf },
            ...(!this.enableLearnedGoldenCursor
                ? [
                    { name: 'wSeamPacked', dtype: 'uint32', length: seamWPackedBytes >> 2, byteLength: seamWPackedBytes, buf: wSeamBuf },
                    { name: 'bSeamStruct', dtype: 'int32', length: 64, byteLength: 64 * 4, buf: bSeamStructBuf }
                ]
                : [
                    { name: 'encCursorParams', dtype: 'int32', length: curParamLen, byteLength: curParamLen * 4, buf: encCursorParamsBuf },
                    { name: 'decCursorParams', dtype: 'int32', length: curParamLen, byteLength: curParamLen * 4, buf: decCursorParamsBuf }
                ]),
            ...(this.useLearnedFarFieldAttn
                ? [
                    { name: 'wEncFarFieldPacked', dtype: 'uint32', length: ffWPackedBytes >> 2, byteLength: ffWPackedBytes, buf: wEncFarFieldBuf },
                    { name: 'bEncFarField', dtype: 'int32', length: ffBiasLen, byteLength: ffBiasLen * 4, buf: bEncFarFieldBuf },
                    { name: 'wDecFarFieldPacked', dtype: 'uint32', length: ffWPackedBytes >> 2, byteLength: ffWPackedBytes, buf: wDecFarFieldBuf },
                    { name: 'bDecFarField', dtype: 'int32', length: ffBiasLen, byteLength: ffBiasLen * 4, buf: bDecFarFieldBuf }
                ]
                : []),
            ...(!this.effectiveTieCodebook
                ? [{ name: 'cSrcPacked', dtype: 'uint32', length: srcCodePackedBytes >> 2, byteLength: srcCodePackedBytes, buf: cSrcBuf }]
                : []),
            { name: 'cTokPacked', dtype: 'uint32', length: codePackedBytes >> 2, byteLength: codePackedBytes, buf: cTokBuf },
            { name: 'bOut', dtype: 'int32', length: V, byteLength: V * 4, buf: bOutBuf }
        ];
        let secOff = 0;
        for (const s of paramSections) {
            s.byteOffset = secOff;
            secOff += s.byteLength;
        }
        const totalCkptBytes = secOff;
        const ckptBestSlab = mk(totalCkptBytes, S_RW);
        const ckptReadBuf = mk(totalCkptBytes, GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ);

        const alphaBuf = mk((16 + PHI_PLUS_SUB252.length) * 4, S_DST);
        const statsBuf = mk(computeBatchCap * (this.useBoltzmannTopK16 ? 128 : 64), S_RW);
        const statsReadBuf = mk(computeBatchCap * 64, GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ);
        const maxDecodeBatch = 512;

        dev.queue.writeBuffer(wEncInBuf, 0, this.wEncInPacked);
        dev.queue.writeBuffer(bEncInBuf, 0, this.bEncIn);
        dev.queue.writeBuffer(wEncStage1Buf, 0, this.wEncStage1Packed);
        dev.queue.writeBuffer(bEncStage1Buf, 0, this.bEncStage1);
        for (let k = 0; k < KLoop; k++) {
            dev.queue.writeBuffer(wEncLoopBufs[k], 0, this.wEncLoopStages[k]);
            dev.queue.writeBuffer(bEncLoopBufs[k], 0, this.bEncLoopStages[k]);
        }

        dev.queue.writeBuffer(wDecInBuf, 0, this.wDecInPacked);
        dev.queue.writeBuffer(bDecInBuf, 0, this.bDecIn);
        dev.queue.writeBuffer(wDecStage1Buf, 0, this.wDecStage1Packed);
        if (!this.preprojectCrossEnc) {
            dev.queue.writeBuffer(wCrossStage1Buf, 0, this.wCrossStage1Packed);
        }
        dev.queue.writeBuffer(bDecStage1Buf, 0, this.bDecStage1);
        for (let k = 0; k < KLoop; k++) {
            dev.queue.writeBuffer(wDecLoopBufs[k], 0, this.wDecLoopStages[k]);
            dev.queue.writeBuffer(bDecLoopBufs[k], 0, this.bDecLoopStages[k]);
            if (k === 0 || !this.preprojectCrossEnc) {
                dev.queue.writeBuffer(wCrossLoopBufs[k], 0, this.wCrossLoopStages[k]);
            }
        }
        if (this.enableCrossStreamFwht) {
            dev.queue.writeBuffer(wFwhtEncBuf, 0, this.wFwhtEnc);
            dev.queue.writeBuffer(wFwhtDecBuf, 0, this.wFwhtDec);
        }

        dev.queue.writeBuffer(wTileProjBuf, 0, this.wTileProjPacked);
        dev.queue.writeBuffer(bTileProjBuf, 0, this.bTileProj);
        dev.queue.writeBuffer(wSeamBuf, 0, this.wSeamPacked);
        dev.queue.writeBuffer(bSeamStructBuf, 0, this.bSeamStruct);
        if (this.useLearnedFarFieldAttn) {
            dev.queue.writeBuffer(wEncFarFieldBuf, 0, this.wEncFarFieldPacked);
            dev.queue.writeBuffer(bEncFarFieldBuf, 0, this.bEncFarField);
            dev.queue.writeBuffer(wDecFarFieldBuf, 0, this.wDecFarFieldPacked);
            dev.queue.writeBuffer(bDecFarFieldBuf, 0, this.bDecFarField);
        }
        if (this.enableLearnedGoldenCursor) {
            dev.queue.writeBuffer(encCursorParamsBuf, 0, this.encCursorParams);
            dev.queue.writeBuffer(decCursorParamsBuf, 0, this.decCursorParams);
        }
        if (!this.effectiveTieCodebook) {
            dev.queue.writeBuffer(cSrcBuf, 0, this.cSrcPacked);
        }
        dev.queue.writeBuffer(cTokBuf, 0, this.cTokPacked);
        dev.queue.writeBuffer(bOutBuf, 0, this.bOut);
        dev.queue.writeBuffer(vocabSyntaxBuf, 0, this.vocabSyntaxU32);
        dev.queue.writeBuffer(ghilCircuitBankBuf, 0, this.tokenizer.syntaxIrController.exportGpuGhilCircuitBankU32());
        dev.queue.writeBuffer(ghilViolationTelemetryBuf, 0, new Uint32Array(2064));
        dev.queue.writeBuffer(smtRivalsBuf, 0, new Int32Array(computeBatchCap).fill(-1));
        dev.queue.writeBuffer(draftCurrIdsBuf, 0, new Int32Array(computeBatchCap).fill(-1));
        dev.queue.writeBuffer(goldSeamSlotsBuf, 0, new Int32Array(computeBatchCap).fill(-1));
        const initFFNeg = new Int32Array(computeBatchCap * FFSlots).fill(-1);
        dev.queue.writeBuffer(encFarFieldIdsBuf, 0, initFFNeg);
        dev.queue.writeBuffer(decFarFieldIdsBuf, 0, initFFNeg);

        const activeP = this.activeStreamsPerStep;
        const activeIdsBytes = Math.max(4, activeP * 4);
        totalMetalBytes += activeIdsBytes;
        const activeStreamIdsBuf = dev.createBuffer({ size: activeIdsBytes, usage: S_RW });
        allBufs.push(activeStreamIdsBuf);
        const streamUsageBuf = mk(P * 4, S_RW);
        const initActiveIds = new Uint32Array(activeP);
        for (let s = 0; s < activeP; s++) initActiveIds[s] = s;
        dev.queue.writeBuffer(activeStreamIdsBuf, 0, initActiveIds);
        dev.queue.writeBuffer(streamUsageBuf, 0, new Uint32Array(P));

        const alphaInit = new Int32Array(16 + PHI_PLUS_SUB252.length);
        alphaInit[0] = 0;
        alphaInit[1] = 0;
        alphaInit[2] = 0;
        alphaInit[3] = this.mlpDiv;
        alphaInit[4] = 0;
        alphaInit.set(PHI_PLUS_SUB252, 16);
        dev.queue.writeBuffer(alphaBuf, 0, alphaInit);

        // Forward BindGroups (Every pipeline strictly <= 8 storage buffers!)
        const bgSeamRoute = dev.createBindGroup({
            layout: pipeSeamRoute.getBindGroupLayout(0),
            entries: [
                { binding: 0, resource: { buffer: uniBuf } },
                { binding: 18, resource: { buffer: srcWinIdsBuf } },
                { binding: 19, resource: { buffer: cSrcBuf } },
                { binding: 22, resource: { buffer: decWinIdsBuf } },
                { binding: 23, resource: { buffer: cTokBuf } },
                { binding: 24, resource: { buffer: wSeamBuf } },
                { binding: 25, resource: { buffer: bSeamStructBuf } },
                { binding: 26, resource: { buffer: ghilCircuitBankBuf } },
                { binding: 27, resource: { buffer: seamWeightsBuf } }
            ]
        });
        const bgRouteTopkStreams = this.isSparseStreamMoE ? dev.createBindGroup({
            layout: pipeRouteTopkStreams.getBindGroupLayout(0),
            entries: [
                { binding: 0, resource: { buffer: uniBuf } },
                { binding: 4, resource: { buffer: encStatesBuf } },
                { binding: 33, resource: { buffer: activeStreamIdsBuf } },
                { binding: 34, resource: { buffer: streamUsageBuf } }
            ]
        }) : null;
        const bgEncAssemble = dev.createBindGroup({
            layout: pipeAssembleCtx.getBindGroupLayout(0),
            entries: [
                { binding: 0, resource: { buffer: uniBuf } },
                { binding: 1, resource: { buffer: encMetaBuf } },
                { binding: 18, resource: { buffer: srcWinIdsBuf } },
                { binding: 19, resource: { buffer: cSrcBuf } },
                { binding: 20, resource: { buffer: encCtxBuf } },
                { binding: 28, resource: { buffer: seamWeightsBuf } },
                { binding: 35, resource: { buffer: encFarFieldIdsBuf } }
            ]
        });
        const bgEncRouteFarField = this.useLearnedFarFieldAttn ? dev.createBindGroup({
            layout: pipeRouteFarField.getBindGroupLayout(0),
            entries: [
                { binding: 0, resource: { buffer: uniBuf } },
                { binding: 18, resource: { buffer: srcWinIdsBuf } },
                { binding: 19, resource: { buffer: cSrcBuf } },
                { binding: 20, resource: { buffer: encCtxBuf } },
                { binding: 28, resource: { buffer: seamWeightsBuf } },
                { binding: 35, resource: { buffer: encFarFieldIdsBuf } },
                { binding: 36, resource: { buffer: wEncFarFieldBuf } },
                { binding: 37, resource: { buffer: bEncFarFieldBuf } },
                { binding: 38, resource: { buffer: encFfCacheBuf } }
            ]
        }) : null;
        const bgDecRouteFarField = this.useLearnedFarFieldAttn ? dev.createBindGroup({
            layout: pipeRouteFarField.getBindGroupLayout(0),
            entries: [
                { binding: 0, resource: { buffer: uniBuf } },
                { binding: 18, resource: { buffer: decWinIdsBuf } },
                { binding: 19, resource: { buffer: cTokBuf } },
                { binding: 20, resource: { buffer: decCtxBuf } },
                { binding: 28, resource: { buffer: seamWeightsBuf } },
                { binding: 35, resource: { buffer: decFarFieldIdsBuf } },
                { binding: 36, resource: { buffer: wDecFarFieldBuf } },
                { binding: 37, resource: { buffer: bDecFarFieldBuf } },
                { binding: 38, resource: { buffer: decFfCacheBuf } }
            ]
        }) : null;
        const bgEncGoldenCursorRead = this.enableLearnedGoldenCursor ? dev.createBindGroup({
            layout: pipeGoldenCursorRead.getBindGroupLayout(0),
            entries: [
                { binding: 0, resource: { buffer: uniBuf } },
                { binding: 1, resource: { buffer: encMetaBuf } },
                { binding: 19, resource: { buffer: cSrcBuf } },
                { binding: 20, resource: { buffer: encCtxBuf } },
                { binding: 22, resource: { buffer: decWinIdsBuf } },
                { binding: 23, resource: { buffer: cTokBuf } },
                { binding: 39, resource: { buffer: srcSeqIdsBuf } },
                { binding: 40, resource: { buffer: encCursorParamsBuf } },
                { binding: 41, resource: { buffer: encCursorCacheBuf } }
            ]
        }) : null;
        const bgDecGoldenCursorRead = this.enableLearnedGoldenCursor ? dev.createBindGroup({
            layout: pipeGoldenCursorRead.getBindGroupLayout(0),
            entries: [
                { binding: 0, resource: { buffer: uniBuf } },
                { binding: 1, resource: { buffer: decMetaBuf } },
                { binding: 19, resource: { buffer: cTokBuf } },
                { binding: 20, resource: { buffer: decCtxBuf } },
                { binding: 22, resource: { buffer: decWinIdsBuf } },
                { binding: 23, resource: { buffer: cTokBuf } },
                { binding: 39, resource: { buffer: decSeqIdsBuf } },
                { binding: 40, resource: { buffer: decCursorParamsBuf } },
                { binding: 41, resource: { buffer: decCursorCacheBuf } }
            ]
        }) : null;
        const bgEncProjGemm = dev.createBindGroup({
            layout: pipeProjInGemm.getBindGroupLayout(0),
            entries: [
                { binding: 0, resource: { buffer: uniBuf } },
                { binding: 2, resource: { buffer: wEncInBuf } },
                { binding: 3, resource: { buffer: bEncInBuf } },
                { binding: 4, resource: { buffer: encStatesBuf } },
                { binding: 20, resource: { buffer: encCtxBuf } },
                { binding: 32, resource: { buffer: activeStreamIdsBuf } }
            ]
        });
        const bgEncStage1 = dev.createBindGroup({
            layout: pipeEncLoop.getBindGroupLayout(0),
            entries: [
                { binding: 0, resource: { buffer: uniBuf } },
                { binding: 4, resource: { buffer: encStatesBuf } },
                { binding: 5, resource: { buffer: wEncStage1Buf } },
                { binding: 6, resource: { buffer: bEncStage1Buf } },
                { binding: 21, resource: { buffer: loopConvBuf } },
                { binding: 32, resource: { buffer: activeStreamIdsBuf } }
            ]
        });
        const bgEncLoops = [];
        for (let k = 0; k < KLoop; k++) {
            bgEncLoops.push(dev.createBindGroup({
                layout: pipeEncLoop.getBindGroupLayout(0),
                entries: [
                    { binding: 0, resource: { buffer: uniBuf } },
                    { binding: 4, resource: { buffer: encStatesBuf } },
                    { binding: 5, resource: { buffer: wEncLoopBufs[k] } },
                    { binding: 6, resource: { buffer: bEncLoopBufs[k] } },
                    { binding: 21, resource: { buffer: loopConvBuf } },
                    { binding: 32, resource: { buffer: activeStreamIdsBuf } }
                ]
            }));
        }
        const bgEncLoop = bgEncLoops[0];
        const bgDecAssemble = dev.createBindGroup({
            layout: pipeAssembleCtx.getBindGroupLayout(0),
            entries: [
                { binding: 0, resource: { buffer: uniBuf } },
                { binding: 1, resource: { buffer: decMetaBuf } },
                { binding: 18, resource: { buffer: decWinIdsBuf } },
                { binding: 19, resource: { buffer: cTokBuf } },
                { binding: 20, resource: { buffer: decCtxBuf } },
                { binding: 28, resource: { buffer: seamWeightsBuf } },
                { binding: 35, resource: { buffer: decFarFieldIdsBuf } }
            ]
        });
        const bgDecProjGemm = dev.createBindGroup({
            layout: pipeProjInGemm.getBindGroupLayout(0),
            entries: [
                { binding: 0, resource: { buffer: uniBuf } },
                { binding: 2, resource: { buffer: wDecInBuf } },
                { binding: 3, resource: { buffer: bDecInBuf } },
                { binding: 4, resource: { buffer: decStatesBuf } },
                { binding: 20, resource: { buffer: decCtxBuf } },
                { binding: 32, resource: { buffer: activeStreamIdsBuf } }
            ]
        });
        const bgDecStage1 = this.preprojectCrossEnc ? null : dev.createBindGroup({
            layout: pipeDecLoop.getBindGroupLayout(0),
            entries: [
                { binding: 0, resource: { buffer: uniBuf } },
                { binding: 4, resource: { buffer: decStatesBuf } },
                { binding: 5, resource: { buffer: wDecStage1Buf } },
                { binding: 6, resource: { buffer: bDecStage1Buf } },
                { binding: 7, resource: { buffer: wCrossStage1Buf } },
                { binding: 8, resource: { buffer: encStatesBuf } },
                { binding: 21, resource: { buffer: loopConvBuf } },
                { binding: 32, resource: { buffer: activeStreamIdsBuf } }
            ]
        });
        const bgDecLoops = this.preprojectCrossEnc ? null : Array.from({ length: KLoop }, (_, k) => dev.createBindGroup({
            layout: pipeDecLoop.getBindGroupLayout(0),
            entries: [
                { binding: 0, resource: { buffer: uniBuf } },
                { binding: 4, resource: { buffer: decStatesBuf } },
                { binding: 5, resource: { buffer: wDecLoopBufs[k] } },
                { binding: 6, resource: { buffer: bDecLoopBufs[k] } },
                { binding: 7, resource: { buffer: wCrossLoopBufs[k] } },
                { binding: 8, resource: { buffer: encStatesBuf } },
                { binding: 21, resource: { buffer: loopConvBuf } },
                { binding: 32, resource: { buffer: activeStreamIdsBuf } }
            ]
        }));
        const bgDecLoop = bgDecLoops ? bgDecLoops[0] : null;
        const bgPreprojCross = this.preprojectCrossEnc ? dev.createBindGroup({
            layout: pipePreprojCross.getBindGroupLayout(0),
            entries: [
                { binding: 0, resource: { buffer: uniBuf } },
                { binding: 7, resource: { buffer: wCrossLoopBuf } },
                { binding: 8, resource: { buffer: encStatesBuf } },
                { binding: 29, resource: { buffer: crossProjBuf } },
                { binding: 32, resource: { buffer: activeStreamIdsBuf } }
            ]
        }) : null;
        const bgDecStage1Preproj = this.preprojectCrossEnc ? dev.createBindGroup({
            layout: pipeDecLoopPreproj.getBindGroupLayout(0),
            entries: [
                { binding: 0, resource: { buffer: uniBuf } },
                { binding: 4, resource: { buffer: decStatesBuf } },
                { binding: 5, resource: { buffer: wDecStage1Buf } },
                { binding: 6, resource: { buffer: bDecStage1Buf } },
                { binding: 8, resource: { buffer: encStatesBuf } },
                { binding: 21, resource: { buffer: loopConvBuf } },
                { binding: 30, resource: { buffer: crossProjBuf } },
                { binding: 32, resource: { buffer: activeStreamIdsBuf } }
            ]
        }) : null;
        const bgDecLoopPreprojs = this.preprojectCrossEnc ? Array.from({ length: KLoop }, (_, k) => dev.createBindGroup({
            layout: pipeDecLoopPreproj.getBindGroupLayout(0),
            entries: [
                { binding: 0, resource: { buffer: uniBuf } },
                { binding: 4, resource: { buffer: decStatesBuf } },
                { binding: 5, resource: { buffer: wDecLoopBufs[k] } },
                { binding: 6, resource: { buffer: bDecLoopBufs[k] } },
                { binding: 8, resource: { buffer: encStatesBuf } },
                { binding: 21, resource: { buffer: loopConvBuf } },
                { binding: 30, resource: { buffer: crossProjBuf } },
                { binding: 32, resource: { buffer: activeStreamIdsBuf } }
            ]
        })) : null;
        const bgDecLoopPreproj = bgDecLoopPreprojs ? bgDecLoopPreprojs[0] : null;
        const bgTileProj = dev.createBindGroup({
            layout: pipeTileProj.getBindGroupLayout(0),
            entries: [
                { binding: 0, resource: { buffer: uniBuf } },
                { binding: 4, resource: { buffer: decStatesBuf } },
                { binding: 8, resource: { buffer: encStatesBuf } },
                { binding: 9, resource: { buffer: wTileProjBuf } },
                { binding: 10, resource: { buffer: bTileProjBuf } },
                { binding: 11, resource: { buffer: zHatTilesBuf } },
                { binding: 32, resource: { buffer: activeStreamIdsBuf } }
            ]
        });
        const bgTileProjMid = this.enableInterLayerGain ? dev.createBindGroup({
            layout: pipeTileProj.getBindGroupLayout(0),
            entries: [
                { binding: 0, resource: { buffer: uniBuf } },
                { binding: 4, resource: { buffer: decStatesBuf } },
                { binding: 8, resource: { buffer: encStatesBuf } },
                { binding: 9, resource: { buffer: wTileProjBuf } },
                { binding: 10, resource: { buffer: bTileProjBuf } },
                { binding: 11, resource: { buffer: zHatMidBuf } },
                { binding: 32, resource: { buffer: activeStreamIdsBuf } }
            ]
        }) : null;
        const bgTileNorm = dev.createBindGroup({
            layout: pipeTileNorm.getBindGroupLayout(0),
            entries: [
                { binding: 0, resource: { buffer: uniBuf } },
                { binding: 11, resource: { buffer: zHatTilesBuf } }
            ]
        });
        const bgTileNormMid = this.enableInterLayerGain ? dev.createBindGroup({
            layout: pipeTileNorm.getBindGroupLayout(0),
            entries: [
                { binding: 0, resource: { buffer: uniBuf } },
                { binding: 11, resource: { buffer: zHatMidBuf } }
            ]
        }) : null;
        const bgStreamNormEnc = this.enableInLoopStreamNorm ? dev.createBindGroup({
            layout: pipeStreamStateNorm.getBindGroupLayout(0),
            entries: [
                { binding: 0, resource: { buffer: uniBuf } },
                { binding: 4, resource: { buffer: encStatesBuf } },
                { binding: 32, resource: { buffer: activeStreamIdsBuf } }
            ]
        }) : null;
        const bgStreamNormDec = this.enableInLoopStreamNorm ? dev.createBindGroup({
            layout: pipeStreamStateNorm.getBindGroupLayout(0),
            entries: [
                { binding: 0, resource: { buffer: uniBuf } },
                { binding: 4, resource: { buffer: decStatesBuf } },
                { binding: 32, resource: { buffer: activeStreamIdsBuf } }
            ]
        }) : null;
        const bgReadout = dev.createBindGroup({
            layout: pipeReadout.getBindGroupLayout(0),
            entries: [
                { binding: 0, resource: { buffer: uniBuf } },
                { binding: 11, resource: { buffer: zHatTilesBuf } },
                { binding: 14, resource: { buffer: cTokBuf } },
                { binding: 15, resource: { buffer: bOutBuf } },
                { binding: 16, resource: { buffer: alphaBuf } },
                { binding: 17, resource: { buffer: energiesBuf } }
            ]
        });

        // Backward + Fast GPU Decode BindGroups (Every pipeline strictly <= 10 storage buffers, 0 writable buffer aliasing!)
        const bgRivals = dev.createBindGroup({
            layout: pipeRivals.getBindGroupLayout(0),
            entries: [
                { binding: 0, resource: { buffer: uniBuf } },
                { binding: 1, resource: { buffer: energiesBuf } },
                { binding: 2, resource: { buffer: tgtIdsBuf } },
                { binding: 3, resource: { buffer: statsBuf } },
                { binding: 4, resource: { buffer: gradBOutBuf } },
                { binding: 27, resource: { buffer: smtRivalsBuf } },
                { binding: 32, resource: { buffer: vocabSyntaxBuf } },
                { binding: 33, resource: { buffer: stepSyntaxStateBuf } },
                { binding: 34, resource: { buffer: ghilCircuitBankBuf } },
                { binding: 35, resource: { buffer: ghilViolationTelemetryBuf } }
            ]
        });
        const bgSelectTopkDecode = dev.createBindGroup({
            layout: pipeSelectTopkDecode.getBindGroupLayout(0),
            entries: [
                { binding: 0, resource: { buffer: uniBuf } },
                { binding: 1, resource: { buffer: energiesBuf } },
                { binding: 32, resource: { buffer: vocabSyntaxBuf } },
                { binding: 33, resource: { buffer: stepSyntaxStateBuf } },
                { binding: 34, resource: { buffer: ghilCircuitBankBuf } },
                { binding: 36, resource: { buffer: draftCurrIdsBuf } },
                { binding: 37, resource: { buffer: decodeTopkOutBuf } }
            ]
        });
        const bgBwdCodebook = dev.createBindGroup({
            layout: pipeBwdCodebook.getBindGroupLayout(0),
            entries: [
                { binding: 0, resource: { buffer: uniBuf } },
                { binding: 2, resource: { buffer: tgtIdsBuf } },
                { binding: 3, resource: { buffer: statsBuf } },
                { binding: 5, resource: { buffer: zHatTilesBuf } },
                { binding: 6, resource: { buffer: cTokBuf } },
                { binding: 7, resource: { buffer: gradCTokBuf } },
                { binding: 8, resource: { buffer: dZHatBuf } }
            ]
        });
        const bgInterLayerGains = this.enableInterLayerGain ? dZHatMidBufs.map((dzBuf) => dev.createBindGroup({
            layout: pipeInterLayerGain.getBindGroupLayout(0),
            entries: [
                { binding: 0, resource: { buffer: uniBuf } },
                { binding: 2, resource: { buffer: tgtIdsBuf } },
                { binding: 3, resource: { buffer: statsBuf } },
                { binding: 5, resource: { buffer: zHatMidBuf } },
                { binding: 6, resource: { buffer: cTokBuf } },
                { binding: 8, resource: { buffer: dzBuf } },
                { binding: 60, resource: { buffer: bOutBuf } },
                { binding: 61, resource: { buffer: midRivalsBuf } },
                { binding: 62, resource: { buffer: prevMarginBuf } }
            ]
        })) : null;
        const bgBwdTileProjDx = dev.createBindGroup({
            layout: pipeBwdTileProjDx.getBindGroupLayout(0),
            entries: [
                { binding: 0, resource: { buffer: uniBuf } },
                { binding: 8, resource: { buffer: dZHatBuf } },
                { binding: 9, resource: { buffer: decStatesBuf } },
                { binding: 10, resource: { buffer: encStatesBuf } },
                { binding: 11, resource: { buffer: wTileProjBuf } },
                { binding: 12, resource: { buffer: dDeltaBuf } },
                { binding: 13, resource: { buffer: dDecBufA } },
                { binding: 14, resource: { buffer: dEncBufA } },
                { binding: 52, resource: { buffer: activeStreamIdsBuf } }
            ]
        });
        const mkBwdTileProjMidBG = (dzBuf, dDecTarget, dEncTarget) => dev.createBindGroup({
            layout: pipeBwdTileProjDx.getBindGroupLayout(0),
            entries: [
                { binding: 0, resource: { buffer: uniBuf } },
                { binding: 8, resource: { buffer: dzBuf } },
                { binding: 9, resource: { buffer: decStatesBuf } },
                { binding: 10, resource: { buffer: encStatesBuf } },
                { binding: 11, resource: { buffer: wTileProjBuf } },
                { binding: 12, resource: { buffer: dDeltaBuf } },
                { binding: 13, resource: { buffer: dDecTarget } },
                { binding: 14, resource: { buffer: dEncTarget } },
                { binding: 52, resource: { buffer: activeStreamIdsBuf } }
            ]
        });
        const bgBwdTileProjMidDecAs = this.enableInterLayerGain ? dZHatMidBufs.map((dzBuf) => mkBwdTileProjMidBG(dzBuf, dDecBufA, dEncBufA)) : null;
        const bgBwdTileProjMidDecBs = this.enableInterLayerGain ? dZHatMidBufs.map((dzBuf) => mkBwdTileProjMidBG(dzBuf, dDecBufB, dEncBufA)) : null;
        const bgBwdTileProjMidEncAs = this.enableInterLayerGain ? dZHatMidBufs.map((dzBuf) => mkBwdTileProjMidBG(dzBuf, dDecBufA, dEncBufA)) : null;
        const bgBwdTileProjMidEncBs = this.enableInterLayerGain ? dZHatMidBufs.map((dzBuf) => mkBwdTileProjMidBG(dzBuf, dDecBufA, dEncBufB)) : null;

        const mkRectDwBG = (dyBuf, xBuf, gradWBuf) => dev.createBindGroup({
            layout: pipeBwdRectDw.getBindGroupLayout(0),
            entries: [
                { binding: 0, resource: { buffer: uniBuf } },
                { binding: 38, resource: { buffer: dyBuf } },
                { binding: 39, resource: { buffer: xBuf } },
                { binding: 40, resource: { buffer: gradWBuf } },
                { binding: 52, resource: { buffer: activeStreamIdsBuf } }
            ]
        });
        const bgBwdTileProjDw = mkRectDwBG(dZHatBuf, dDeltaBuf, gradWTileProjBuf);
        const bgBwdDecInDw = mkRectDwBG(dDeltaBuf, decCtxBuf, gradWDecInBuf);
        const bgBwdEncInDw = mkRectDwBG(dDeltaBuf, encCtxBuf, gradWEncInBuf);

        const mkBwdLoopPrepBG = (dIn, statesBuf, gradB) => dev.createBindGroup({
            layout: pipeBwdLoopPrep.getBindGroupLayout(0),
            entries: [
                { binding: 0, resource: { buffer: uniBuf } },
                { binding: 4, resource: { buffer: gradB } },
                { binding: 9, resource: { buffer: statesBuf } },
                { binding: 12, resource: { buffer: dDeltaBuf } },
                { binding: 13, resource: { buffer: dIn } },
                { binding: 52, resource: { buffer: activeStreamIdsBuf } }
            ]
        });
        const bgBwdDecLoopPrepAs = this.preprojectCrossEnc ? null : Array.from({ length: KLoop }, (_, k) => mkBwdLoopPrepBG(dDecBufA, decStatesBuf, gradBDecLoopBufs[k]));
        const bgBwdDecLoopPrepBs = this.preprojectCrossEnc ? null : Array.from({ length: KLoop }, (_, k) => mkBwdLoopPrepBG(dDecBufB, decStatesBuf, gradBDecLoopBufs[k]));
        const bgBwdDecLoopPrepA = bgBwdDecLoopPrepAs ? bgBwdDecLoopPrepAs[0] : null;
        const bgBwdDecLoopPrepB = bgBwdDecLoopPrepBs ? bgBwdDecLoopPrepBs[0] : null;
        const bgBwdDecStage1PrepA = this.preprojectCrossEnc ? null : mkBwdLoopPrepBG(dDecBufA, decStatesBuf, gradBDecStage1Buf);
        const bgBwdDecStage1PrepB = this.preprojectCrossEnc ? null : mkBwdLoopPrepBG(dDecBufB, decStatesBuf, gradBDecStage1Buf);
        const mkBwdDecLoopPrepPreprojBG = (dIn, gradB) => dev.createBindGroup({
            layout: pipeBwdDecLoopPrepPreproj.getBindGroupLayout(0),
            entries: [
                { binding: 0, resource: { buffer: uniBuf } },
                { binding: 4, resource: { buffer: gradB } },
                { binding: 9, resource: { buffer: decStatesBuf } },
                { binding: 12, resource: { buffer: dDeltaBuf } },
                { binding: 13, resource: { buffer: dIn } },
                { binding: 48, resource: { buffer: dCrossSumBuf } },
                { binding: 52, resource: { buffer: activeStreamIdsBuf } }
            ]
        });
        const bgBwdDecLoopPrepPreprojAs = this.preprojectCrossEnc ? Array.from({ length: KLoop }, (_, k) => mkBwdDecLoopPrepPreprojBG(dDecBufA, gradBDecLoopBufs[k])) : null;
        const bgBwdDecLoopPrepPreprojBs = this.preprojectCrossEnc ? Array.from({ length: KLoop }, (_, k) => mkBwdDecLoopPrepPreprojBG(dDecBufB, gradBDecLoopBufs[k])) : null;
        const bgBwdDecLoopPrepPreprojA = bgBwdDecLoopPrepPreprojAs ? bgBwdDecLoopPrepPreprojAs[0] : null;
        const bgBwdDecLoopPrepPreprojB = bgBwdDecLoopPrepPreprojBs ? bgBwdDecLoopPrepPreprojBs[0] : null;
        const bgBwdDecStage1PrepPreprojA = this.preprojectCrossEnc ? mkBwdDecLoopPrepPreprojBG(dDecBufA, gradBDecStage1Buf) : null;
        const bgBwdDecStage1PrepPreprojB = this.preprojectCrossEnc ? mkBwdDecLoopPrepPreprojBG(dDecBufB, gradBDecStage1Buf) : null;
        const bgBwdEncLoopPrepAs = Array.from({ length: KLoop }, (_, k) => mkBwdLoopPrepBG(dEncBufA, encStatesBuf, gradBEncLoopBufs[k]));
        const bgBwdEncLoopPrepBs = Array.from({ length: KLoop }, (_, k) => mkBwdLoopPrepBG(dEncBufB, encStatesBuf, gradBEncLoopBufs[k]));
        const bgBwdEncLoopPrepA = bgBwdEncLoopPrepAs[0];
        const bgBwdEncLoopPrepB = bgBwdEncLoopPrepBs[0];
        const bgBwdEncStage1PrepA = mkBwdLoopPrepBG(dEncBufA, encStatesBuf, gradBEncStage1Buf);
        const bgBwdEncStage1PrepB = mkBwdLoopPrepBG(dEncBufB, encStatesBuf, gradBEncStage1Buf);

        const anchorBindEntry = this.enableInLoopStreamNorm ? [{ binding: 53, resource: { buffer: dAnchorBuf } }] : [];
        const mkBwdDecDxBG = (dIn, dOut, wSelf, wCross) => dev.createBindGroup({
            layout: pipeBwdDecLoopDx.getBindGroupLayout(0),
            entries: [
                { binding: 0, resource: { buffer: uniBuf } },
                { binding: 12, resource: { buffer: dDeltaBuf } },
                { binding: 13, resource: { buffer: dIn } },
                { binding: 14, resource: { buffer: dEncBufA } },
                { binding: 15, resource: { buffer: wSelf } },
                { binding: 16, resource: { buffer: wCross } },
                { binding: 17, resource: { buffer: dOut } },
                { binding: 52, resource: { buffer: activeStreamIdsBuf } },
                ...anchorBindEntry
            ]
        });
        const bgBwdDecLoopDxAtoBs = this.preprojectCrossEnc ? null : Array.from({ length: KLoop }, (_, k) => mkBwdDecDxBG(dDecBufA, dDecBufB, wDecLoopBufs[k], wCrossLoopBufs[k]));
        const bgBwdDecLoopDxBtoAs = this.preprojectCrossEnc ? null : Array.from({ length: KLoop }, (_, k) => mkBwdDecDxBG(dDecBufB, dDecBufA, wDecLoopBufs[k], wCrossLoopBufs[k]));
        const bgBwdDecLoopDxAtoB = bgBwdDecLoopDxAtoBs ? bgBwdDecLoopDxAtoBs[0] : null;
        const bgBwdDecLoopDxBtoA = bgBwdDecLoopDxBtoAs ? bgBwdDecLoopDxBtoAs[0] : null;
        const bgBwdDecStage1DxAtoB = this.preprojectCrossEnc ? null : mkBwdDecDxBG(dDecBufA, dDecBufB, wDecStage1Buf, wCrossStage1Buf);
        const bgBwdDecStage1DxBtoA = this.preprojectCrossEnc ? null : mkBwdDecDxBG(dDecBufB, dDecBufA, wDecStage1Buf, wCrossStage1Buf);

        const mkBwdDecSelfDxBG = (dIn, dOut, wSelf) => dev.createBindGroup({
            layout: pipeBwdDecSelfDx.getBindGroupLayout(0),
            entries: [
                { binding: 0, resource: { buffer: uniBuf } },
                { binding: 12, resource: { buffer: dDeltaBuf } },
                { binding: 13, resource: { buffer: dIn } },
                { binding: 14, resource: { buffer: dEncBufA } },
                { binding: 15, resource: { buffer: wSelf } },
                { binding: 17, resource: { buffer: dOut } },
                { binding: 52, resource: { buffer: activeStreamIdsBuf } },
                ...anchorBindEntry
            ]
        });
        const bgBwdDecLoopSelfDxAtoBs = this.preprojectCrossEnc ? Array.from({ length: KLoop }, (_, k) => mkBwdDecSelfDxBG(dDecBufA, dDecBufB, wDecLoopBufs[k])) : null;
        const bgBwdDecLoopSelfDxBtoAs = this.preprojectCrossEnc ? Array.from({ length: KLoop }, (_, k) => mkBwdDecSelfDxBG(dDecBufB, dDecBufA, wDecLoopBufs[k])) : null;
        const bgBwdDecLoopSelfDxAtoB = bgBwdDecLoopSelfDxAtoBs ? bgBwdDecLoopSelfDxAtoBs[0] : null;
        const bgBwdDecLoopSelfDxBtoA = bgBwdDecLoopSelfDxBtoAs ? bgBwdDecLoopSelfDxBtoAs[0] : null;
        const bgBwdDecStage1SelfDxAtoB = this.preprojectCrossEnc ? mkBwdDecSelfDxBG(dDecBufA, dDecBufB, wDecStage1Buf) : null;
        const bgBwdDecStage1SelfDxBtoA = this.preprojectCrossEnc ? mkBwdDecSelfDxBG(dDecBufB, dDecBufA, wDecStage1Buf) : null;
        const bgBwdCrossOnceDx = this.preprojectCrossEnc ? dev.createBindGroup({
            layout: pipeBwdCrossDx.getBindGroupLayout(0),
            entries: [
                { binding: 0, resource: { buffer: uniBuf } },
                { binding: 14, resource: { buffer: dEncBufA } },
                { binding: 16, resource: { buffer: wCrossLoopBuf } },
                { binding: 49, resource: { buffer: dCrossSumBuf } },
                { binding: 52, resource: { buffer: activeStreamIdsBuf } }
            ]
        }) : null;

        const mkBwdEncDxBG = (dIn, dOut, wSelf) => dev.createBindGroup({
            layout: pipeBwdEncLoopDx.getBindGroupLayout(0),
            entries: [
                { binding: 0, resource: { buffer: uniBuf } },
                { binding: 12, resource: { buffer: dDeltaBuf } },
                { binding: 14, resource: { buffer: dIn } },
                { binding: 15, resource: { buffer: wSelf } },
                { binding: 17, resource: { buffer: dOut } },
                { binding: 52, resource: { buffer: activeStreamIdsBuf } },
                ...anchorBindEntry
            ]
        });
        const bgBwdEncLoopDxAtoBs = Array.from({ length: KLoop }, (_, k) => mkBwdEncDxBG(dEncBufA, dEncBufB, wEncLoopBufs[k]));
        const bgBwdEncLoopDxBtoAs = Array.from({ length: KLoop }, (_, k) => mkBwdEncDxBG(dEncBufB, dEncBufA, wEncLoopBufs[k]));
        const bgBwdEncLoopDxAtoB = bgBwdEncLoopDxAtoBs[0];
        const bgBwdEncLoopDxBtoA = bgBwdEncLoopDxBtoAs[0];
        const bgBwdEncStage1DxAtoB = mkBwdEncDxBG(dEncBufA, dEncBufB, wEncStage1Buf);
        const bgBwdEncStage1DxBtoA = mkBwdEncDxBG(dEncBufB, dEncBufA, wEncStage1Buf);

        const mkStreamDwBG = (stateInBuf, encTopBuf, gradW1, gradW2, deltaBuf = dDeltaBuf) => dev.createBindGroup({
            layout: pipeBwdStreamDw.getBindGroupLayout(0),
            entries: [
                { binding: 0, resource: { buffer: uniBuf } },
                { binding: 9, resource: { buffer: stateInBuf } },
                { binding: 10, resource: { buffer: encTopBuf } },
                { binding: 12, resource: { buffer: deltaBuf } },
                { binding: 41, resource: { buffer: gradW1 } },
                { binding: 42, resource: { buffer: gradW2 } },
                { binding: 52, resource: { buffer: activeStreamIdsBuf } }
            ]
        });
        const bgBwdDecLoopDws = Array.from({ length: KLoop }, (_, k) => mkStreamDwBG(decStatesBuf, encStatesBuf, gradWDecLoopBufs[k], this.preprojectCrossEnc ? dummyStreamRwBuf : gradWCrossLoopBufs[k]));
        const bgBwdDecLoopDw = bgBwdDecLoopDws[0];
        const bgBwdDecStage1Dw = mkStreamDwBG(decStatesBuf, encStatesBuf, gradWDecStage1Buf, this.preprojectCrossEnc ? dummyStreamRwBuf : gradWCrossStage1Buf);
        const bgBwdCrossOnceDw = this.preprojectCrossEnc
            ? mkStreamDwBG(encStatesBuf, decStatesBuf, gradWCrossLoopBuf, dummyStreamRwBuf, dCrossSumBuf)
            : null;
        const bgBwdEncLoopDws = Array.from({ length: KLoop }, (_, k) => mkStreamDwBG(encStatesBuf, decStatesBuf, gradWEncLoopBufs[k], dummyStreamRwBuf));
        const bgBwdEncLoopDw = bgBwdEncLoopDws[0];
        const bgBwdEncStage1Dw = mkStreamDwBG(encStatesBuf, decStatesBuf, gradWEncStage1Buf, dummyStreamRwBuf);

        const mkBwdProjInPrepBG = (dZeroBuf, stateZeroBuf, gradBBuf) => dev.createBindGroup({
            layout: pipeBwdProjInPrep.getBindGroupLayout(0),
            entries: [
                { binding: 0, resource: { buffer: uniBuf } },
                { binding: 4, resource: { buffer: gradBBuf } },
                { binding: 9, resource: { buffer: stateZeroBuf } },
                { binding: 12, resource: { buffer: dDeltaBuf } },
                { binding: 17, resource: { buffer: dZeroBuf } },
                { binding: 52, resource: { buffer: activeStreamIdsBuf } }
            ]
        });
        const bgBwdDecInPrepA = mkBwdProjInPrepBG(dDecBufA, decStatesBuf, gradBDecInBuf);
        const bgBwdDecInPrepB = mkBwdProjInPrepBG(dDecBufB, decStatesBuf, gradBDecInBuf);
        const bgBwdEncInPrepA = mkBwdProjInPrepBG(dEncBufA, encStatesBuf, gradBEncInBuf);
        const bgBwdEncInPrepB = mkBwdProjInPrepBG(dEncBufB, encStatesBuf, gradBEncInBuf);

        const mkBwdProjDxGemmBG = (wInBuf) => dev.createBindGroup({
            layout: pipeBwdProjInDx.getBindGroupLayout(0),
            entries: [
                { binding: 0, resource: { buffer: uniBuf } },
                { binding: 12, resource: { buffer: dDeltaBuf } },
                { binding: 28, resource: { buffer: wInBuf } },
                { binding: 29, resource: { buffer: dCtxCodeBuf } },
                { binding: 52, resource: { buffer: activeStreamIdsBuf } }
            ]
        });
        const bgBwdDecInDxGemm = mkBwdProjDxGemmBG(wDecInBuf);
        const bgBwdEncInDxGemm = mkBwdProjDxGemmBG(wEncInBuf);

        const bgBwdDecInputCodebook = dev.createBindGroup({
            layout: pipeBwdInputCodebook.getBindGroupLayout(0),
            entries: [
                { binding: 0, resource: { buffer: uniBuf } },
                { binding: 29, resource: { buffer: dCtxCodeBuf } },
                { binding: 30, resource: { buffer: decWinIdsBuf } },
                { binding: 31, resource: { buffer: gradCTokBuf } },
                { binding: 43, resource: { buffer: seamWeightsBuf } }
            ]
        });
        const bgBwdEncInputCodebook = dev.createBindGroup({
            layout: pipeBwdInputCodebook.getBindGroupLayout(0),
            entries: [
                { binding: 0, resource: { buffer: uniBuf } },
                { binding: 29, resource: { buffer: dCtxCodeBuf } },
                { binding: 30, resource: { buffer: srcWinIdsBuf } },
                { binding: 31, resource: { buffer: gradCSrcBuf } },
                { binding: 43, resource: { buffer: seamWeightsBuf } }
            ]
        });
        const bgBwdSeam = dev.createBindGroup({
            layout: pipeBwdSeam.getBindGroupLayout(0),
            entries: [
                { binding: 0, resource: { buffer: uniBuf } },
                { binding: 4, resource: { buffer: gradBSeamBuf } },
                { binding: 6, resource: { buffer: cTokBuf } },
                { binding: 30, resource: { buffer: srcWinIdsBuf } },
                { binding: 43, resource: { buffer: seamWeightsBuf } },
                { binding: 44, resource: { buffer: decWinIdsBuf } },
                { binding: 45, resource: { buffer: cSrcBuf } },
                { binding: 46, resource: { buffer: goldSeamSlotsBuf } },
                { binding: 47, resource: { buffer: gradWSeamBuf } }
            ]
        });
        const bgBwdEncFarFieldSlot = this.useLearnedFarFieldAttn ? dev.createBindGroup({
            layout: pipeBwdFarFieldSlot.getBindGroupLayout(0),
            entries: [
                { binding: 0, resource: { buffer: uniBuf } },
                { binding: 4, resource: { buffer: gradBEncFarFieldBuf } },
                { binding: 29, resource: { buffer: dCtxCodeBuf } },
                { binding: 31, resource: { buffer: gradCSrcBuf } },
                { binding: 54, resource: { buffer: encFarFieldIdsBuf } },
                { binding: 55, resource: { buffer: cSrcBuf } },
                { binding: 56, resource: { buffer: encFfCacheBuf } },
                { binding: 57, resource: { buffer: ffDqBuf } }
            ]
        }) : null;
        const bgBwdDecFarFieldSlot = this.useLearnedFarFieldAttn ? dev.createBindGroup({
            layout: pipeBwdFarFieldSlot.getBindGroupLayout(0),
            entries: [
                { binding: 0, resource: { buffer: uniBuf } },
                { binding: 4, resource: { buffer: gradBDecFarFieldBuf } },
                { binding: 29, resource: { buffer: dCtxCodeBuf } },
                { binding: 31, resource: { buffer: gradCTokBuf } },
                { binding: 54, resource: { buffer: decFarFieldIdsBuf } },
                { binding: 55, resource: { buffer: cTokBuf } },
                { binding: 56, resource: { buffer: decFfCacheBuf } },
                { binding: 57, resource: { buffer: ffDqBuf } }
            ]
        }) : null;
        const bgBwdEncFarFieldDw = this.useLearnedFarFieldAttn ? dev.createBindGroup({
            layout: pipeBwdFarFieldDw.getBindGroupLayout(0),
            entries: [
                { binding: 0, resource: { buffer: uniBuf } },
                { binding: 56, resource: { buffer: encFfCacheBuf } },
                { binding: 58, resource: { buffer: ffDqBuf } },
                { binding: 59, resource: { buffer: gradWEncFarFieldBuf } }
            ]
        }) : null;
        const bgBwdDecFarFieldDw = this.useLearnedFarFieldAttn ? dev.createBindGroup({
            layout: pipeBwdFarFieldDw.getBindGroupLayout(0),
            entries: [
                { binding: 0, resource: { buffer: uniBuf } },
                { binding: 56, resource: { buffer: decFfCacheBuf } },
                { binding: 58, resource: { buffer: ffDqBuf } },
                { binding: 59, resource: { buffer: gradWDecFarFieldBuf } }
            ]
        }) : null;
        const bgBwdEncGoldenCursor = this.enableLearnedGoldenCursor ? dev.createBindGroup({
            layout: pipeBwdGoldenCursor.getBindGroupLayout(0),
            entries: [
                { binding: 0, resource: { buffer: uniBuf } },
                { binding: 6, resource: { buffer: cSrcBuf } },
                { binding: 31, resource: { buffer: gradCSrcBuf } },
                { binding: 63, resource: { buffer: dCtxCodeBuf } },
                { binding: 64, resource: { buffer: srcSeqIdsBuf } },
                { binding: 65, resource: { buffer: encCtxBuf } },
                { binding: 66, resource: { buffer: encCursorCacheBuf } },
                { binding: 67, resource: { buffer: gradEncCursorParamsBuf } }
            ]
        }) : null;
        const bgBwdDecGoldenCursor = this.enableLearnedGoldenCursor ? dev.createBindGroup({
            layout: pipeBwdGoldenCursor.getBindGroupLayout(0),
            entries: [
                { binding: 0, resource: { buffer: uniBuf } },
                { binding: 6, resource: { buffer: cTokBuf } },
                { binding: 31, resource: { buffer: gradCTokBuf } },
                { binding: 63, resource: { buffer: dCtxCodeBuf } },
                { binding: 64, resource: { buffer: decSeqIdsBuf } },
                { binding: 65, resource: { buffer: decCtxBuf } },
                { binding: 66, resource: { buffer: decCursorCacheBuf } },
                { binding: 67, resource: { buffer: gradDecCursorParamsBuf } }
            ]
        }) : null;

        const bgFwhtEnc = this.enableCrossStreamFwht ? dev.createBindGroup({
            layout: pipeFwhtStreamMix.getBindGroupLayout(0),
            entries: [
                { binding: 0, resource: { buffer: uniBuf } },
                { binding: 4, resource: { buffer: encStatesBuf } },
                { binding: 31, resource: { buffer: wFwhtEncBuf } },
                { binding: 32, resource: { buffer: activeStreamIdsBuf } }
            ]
        }) : null;
        const bgFwhtDec = this.enableCrossStreamFwht ? dev.createBindGroup({
            layout: pipeFwhtStreamMix.getBindGroupLayout(0),
            entries: [
                { binding: 0, resource: { buffer: uniBuf } },
                { binding: 4, resource: { buffer: decStatesBuf } },
                { binding: 31, resource: { buffer: wFwhtDecBuf } },
                { binding: 32, resource: { buffer: activeStreamIdsBuf } }
            ]
        }) : null;
        const mkBwdFwhtBG = (stateBuf, errBuf, wBuf, gradBuf) => dev.createBindGroup({
            layout: pipeBwdFwhtStreamMix.getBindGroupLayout(0),
            entries: [
                { binding: 0, resource: { buffer: uniBuf } },
                { binding: 9, resource: { buffer: stateBuf } },
                { binding: 17, resource: { buffer: errBuf } },
                { binding: 50, resource: { buffer: wBuf } },
                { binding: 51, resource: { buffer: gradBuf } },
                { binding: 52, resource: { buffer: activeStreamIdsBuf } }
            ]
        });
        const bgBwdFwhtEncA = this.enableCrossStreamFwht ? mkBwdFwhtBG(encStatesBuf, dEncBufA, wFwhtEncBuf, gradWFwhtEncBuf) : null;
        const bgBwdFwhtEncB = this.enableCrossStreamFwht ? mkBwdFwhtBG(encStatesBuf, dEncBufB, wFwhtEncBuf, gradWFwhtEncBuf) : null;
        const bgBwdFwhtDecA = this.enableCrossStreamFwht ? mkBwdFwhtBG(decStatesBuf, dDecBufA, wFwhtDecBuf, gradWFwhtDecBuf) : null;
        const bgBwdFwhtDecB = this.enableCrossStreamFwht ? mkBwdFwhtBG(decStatesBuf, dDecBufB, wFwhtDecBuf, gradWFwhtDecBuf) : null;

        const remBufSet = new Set();
        const bgStepEncCursorParams = this.enableLearnedGoldenCursor ? (() => {
            remBufSet.add(remEncCursorParamsBuf);
            return dev.createBindGroup({
                layout: pipeStepCursorParams.getBindGroupLayout(0),
                entries: [
                    { binding: 0, resource: { buffer: uniBuf } },
                    { binding: 67, resource: { buffer: gradEncCursorParamsBuf } },
                    { binding: 68, resource: { buffer: encCursorParamsBuf } },
                    { binding: 69, resource: { buffer: remEncCursorParamsBuf } }
                ]
            });
        })() : null;
        const bgStepDecCursorParams = this.enableLearnedGoldenCursor ? (() => {
            remBufSet.add(remDecCursorParamsBuf);
            return dev.createBindGroup({
                layout: pipeStepCursorParams.getBindGroupLayout(0),
                entries: [
                    { binding: 0, resource: { buffer: uniBuf } },
                    { binding: 67, resource: { buffer: gradDecCursorParamsBuf } },
                    { binding: 68, resource: { buffer: decCursorParamsBuf } },
                    { binding: 69, resource: { buffer: remDecCursorParamsBuf } }
                ]
            });
        })() : null;
        const mkStepWBG = (wBuf, remBuf, gradBuf) => {
            remBufSet.add(remBuf);
            return dev.createBindGroup({
                layout: pipeStepWeights.getBindGroupLayout(0),
                entries: [
                    { binding: 0, resource: { buffer: uniBuf } },
                    { binding: 22, resource: { buffer: wBuf } },
                    { binding: 23, resource: { buffer: remBuf } },
                    { binding: 24, resource: { buffer: gradBuf } }
                ]
            });
        };
        const mkStepBBG = (bBuf, remBuf, gradBuf) => {
            remBufSet.add(remBuf);
            return dev.createBindGroup({
                layout: pipeStepBiases.getBindGroupLayout(0),
                entries: [
                    { binding: 0, resource: { buffer: uniBuf } },
                    { binding: 4, resource: { buffer: gradBuf } },
                    { binding: 25, resource: { buffer: bBuf } },
                    { binding: 26, resource: { buffer: remBuf } }
                ]
            });
        };
        const mkNormRowBG = (wBuf) => (pipeNormPackedRows ? dev.createBindGroup({
            layout: pipeNormPackedRows.getBindGroupLayout(0),
            entries: [
                { binding: 0, resource: { buffer: uniBuf } },
                { binding: 22, resource: { buffer: wBuf } }
            ]
        }) : null);

        const normLoopRowJobs = [];
        if (pipeNormPackedRows) {
            normLoopRowJobs.push(
                { name: 'wEncStage1', rows: H, cols: Ds, isIn: false, bg: mkNormRowBG(wEncStage1Buf) },
                { name: 'wDecStage1', rows: H, cols: Ds, isIn: false, bg: mkNormRowBG(wDecStage1Buf) }
            );
            if (!this.preprojectCrossEnc && wCrossStage1Buf) {
                normLoopRowJobs.push({ name: 'wCrossStage1', rows: H, cols: Ds, isIn: false, bg: mkNormRowBG(wCrossStage1Buf) });
            }
            for (let k = 0; k < KLoop; k++) {
                normLoopRowJobs.push(
                    { name: `wEncLoop_${k}`, rows: H, cols: Ds, isIn: false, bg: mkNormRowBG(wEncLoopBufs[k]) },
                    { name: `wDecLoop_${k}`, rows: H, cols: Ds, isIn: false, bg: mkNormRowBG(wDecLoopBufs[k]) }
                );
                if (k === 0 || !this.preprojectCrossEnc) {
                    normLoopRowJobs.push({ name: `wCrossLoop_${k}`, rows: H, cols: Ds, isIn: false, bg: mkNormRowBG(wCrossLoopBufs[k]) });
                }
            }
            normLoopRowJobs.push(
                { name: 'wEncIn', rows: H, cols: DEnc, isIn: true, bg: mkNormRowBG(wEncInBuf) },
                { name: 'wDecIn', rows: H, cols: DDec, isIn: true, bg: mkNormRowBG(wDecInBuf) }
            );
        }

        const loopStageWeightJobs = [];
        const loopStageBiasJobs = [];
        for (let k = 0; k < KLoop; k++) {
            const isTail = (k === KLoop - 1);
            loopStageWeightJobs.push({
                mode: 1,
                loopSide: isTail ? 'dec_loop' : 'untied_stage',
                decStageIdx: k,
                pairs: loopPackedBytes >> 2,
                bg: mkStepWBG(wDecLoopBufs[k], remWDecLoopBufs[k], gradWDecLoopBufs[k])
            });
            loopStageBiasJobs.push({
                mode: 1,
                loopSide: isTail ? 'dec_loop' : 'untied_stage',
                decStageIdx: k,
                len: H,
                bg: mkStepBBG(bDecLoopBufs[k], remBDecLoopBufs[k], gradBDecLoopBufs[k])
            });
            if (k === 0 || !this.preprojectCrossEnc) {
                loopStageWeightJobs.push({
                    mode: 1,
                    loopSide: this.preprojectCrossEnc ? 'dec_cross_all' : (isTail ? 'dec_loop' : 'untied_stage'),
                    decStageIdx: this.preprojectCrossEnc ? -1 : k,
                    pairs: loopPackedBytes >> 2,
                    bg: mkStepWBG(wCrossLoopBufs[k], remWCrossLoopBufs[k], gradWCrossLoopBufs[k])
                });
            }
            loopStageWeightJobs.push({
                mode: 1,
                loopSide: isTail ? 'enc_loop' : 'untied_stage',
                encStageIdx: k,
                pairs: loopPackedBytes >> 2,
                bg: mkStepWBG(wEncLoopBufs[k], remWEncLoopBufs[k], gradWEncLoopBufs[k])
            });
            loopStageBiasJobs.push({
                mode: 1,
                loopSide: isTail ? 'enc_loop' : 'untied_stage',
                encStageIdx: k,
                len: H,
                bg: mkStepBBG(bEncLoopBufs[k], remBEncLoopBufs[k], gradBEncLoopBufs[k])
            });
        }

        const stepWeightJobs = [
            { mode: 0, loopSide: 'none', pairs: codePackedBytes >> 2, bg: mkStepWBG(cTokBuf, remCTokBuf, gradCTokBuf) },
            ...(!this.effectiveTieCodebook
                ? [{ mode: 0, loopSide: 'src_code', pairs: srcCodePackedBytes >> 2, bg: mkStepWBG(cSrcBuf, remCSrcBuf, gradCSrcBuf) }]
                : []),
            ...(!this.enableLearnedGoldenCursor
                ? [{ mode: 0, loopSide: 'seam', pairs: seamWPackedBytes >> 2, bg: mkStepWBG(wSeamBuf, remWSeamBuf, gradWSeamBuf) }]
                : []),
            ...(this.useLearnedFarFieldAttn
                ? [
                    { mode: 1, loopSide: 'seam', pairs: ffWPackedBytes >> 2, bg: mkStepWBG(wEncFarFieldBuf, remWEncFarFieldBuf, gradWEncFarFieldBuf) },
                    { mode: 1, loopSide: 'seam', pairs: ffWPackedBytes >> 2, bg: mkStepWBG(wDecFarFieldBuf, remWDecFarFieldBuf, gradWDecFarFieldBuf) }
                ]
                : []),
            { mode: 3, loopSide: 'tile_proj', pairs: tileProjPackedBytes >> 2, bg: mkStepWBG(wTileProjBuf, remWTileProjBuf, gradWTileProjBuf) },
            { mode: 1, loopSide: 'stage1', pairs: loopPackedBytes >> 2, bg: mkStepWBG(wDecStage1Buf, remWDecStage1Buf, gradWDecStage1Buf) },
            ...(!this.preprojectCrossEnc
                ? [{ mode: 1, loopSide: 'stage1', pairs: loopPackedBytes >> 2, bg: mkStepWBG(wCrossStage1Buf, remWCrossStage1Buf, gradWCrossStage1Buf) }]
                : []),
            { mode: 1, loopSide: 'stage1', pairs: loopPackedBytes >> 2, bg: mkStepWBG(wEncStage1Buf, remWEncStage1Buf, gradWEncStage1Buf) },
            ...loopStageWeightJobs,
            { mode: 2, loopSide: 'none', pairs: decInPackedBytes >> 2, bg: mkStepWBG(wDecInBuf, remWDecInBuf, gradWDecInBuf) },
            { mode: 2, loopSide: 'none', pairs: encInPackedBytes >> 2, bg: mkStepWBG(wEncInBuf, remWEncInBuf, gradWEncInBuf) }
        ];
        const stepBiasJobs = [
            { mode: 0, loopSide: 'none', len: V, bg: mkStepBBG(bOutBuf, remBOutBuf, gradBOutBuf) },
            ...(!this.enableLearnedGoldenCursor
                ? [{ mode: 3, loopSide: 'seam', len: 64, bg: mkStepBBG(bSeamStructBuf, remBSeamBuf, gradBSeamBuf) }]
                : []),
            ...(this.useLearnedFarFieldAttn
                ? [
                    { mode: 3, loopSide: 'seam', len: ffBiasLen, bg: mkStepBBG(bEncFarFieldBuf, remBEncFarFieldBuf, gradBEncFarFieldBuf) },
                    { mode: 3, loopSide: 'seam', len: ffBiasLen, bg: mkStepBBG(bDecFarFieldBuf, remBDecFarFieldBuf, gradBDecFarFieldBuf) }
                ]
                : []),
            ...(this.enableCrossStreamFwht
                ? [
                    { mode: 3, loopSide: 'fwht', len: H, bg: mkStepBBG(wFwhtDecBuf, remWFwhtDecBuf, gradWFwhtDecBuf) },
                    { mode: 3, loopSide: 'fwht', len: H, bg: mkStepBBG(wFwhtEncBuf, remWFwhtEncBuf, gradWFwhtEncBuf) }
                ]
                : []),
            { mode: 1, loopSide: 'tile_proj', len: M, bg: mkStepBBG(bTileProjBuf, remBTileProjBuf, gradBTileProjBuf) },
            { mode: 1, loopSide: 'stage1', len: H, bg: mkStepBBG(bDecStage1Buf, remBDecStage1Buf, gradBDecStage1Buf) },
            { mode: 1, loopSide: 'stage1', len: H, bg: mkStepBBG(bEncStage1Buf, remBEncStage1Buf, gradBEncStage1Buf) },
            ...loopStageBiasJobs,
            { mode: 2, loopSide: 'none', len: H, bg: mkStepBBG(bDecInBuf, remBDecInBuf, gradBDecInBuf) },
            { mode: 2, loopSide: 'none', len: H, bg: mkStepBBG(bEncInBuf, remBEncInBuf, gradBEncInBuf) }
        ];

        this._gpuArena = {
            maxBatch: B,
            computeBatchCap,
            maxDecodeBatch,
            maxResidentSteps: effResidentSteps,
            numSrcVocab: VSrc,
            numVocab: V,
            hidDim: H,
            tileCodeDim: M,
            tieBilingualCodebook: this.effectiveTieCodebook,
            preprojectCrossEnc: this.preprojectCrossEnc,
            numUntiedLoopStages: this.numUntiedLoopStages,
            enableCrossStreamFwht: this.enableCrossStreamFwht,
            enableInLoopStreamNorm: this.enableInLoopStreamNorm,
            enableQuantizedFarField640: this.enableQuantizedFarField640,
            farFieldMode: this.farFieldMode,
            useLearnedFarFieldAttn: this.useLearnedFarFieldAttn,
            optimizerMode: this.optimizerMode,
            lossMode: this.lossMode,
            enableInterLayerGain: this.enableInterLayerGain,
            enableLearnedGoldenCursor: this.enableLearnedGoldenCursor,
            maxGoldenSeqLen: this.maxGoldenSeqLen,
            goldenSeqStride: this.goldenSeqStride,
            cursorParamLen: curParamLen,
            activeStreamsPerStep: this.activeStreamsPerStep,
            isSparseStreamMoE: this.isSparseStreamMoE,
            srcCodePackedBytes,
            codePackedBytes,
            totalCkptBytes,
            paramSections,
            totalMetalBytes,
            totalArenaBytes: totalMetalBytes,
            totalMetalMB: +(totalMetalBytes / (1024 * 1024)).toFixed(2),
            pipeSeamRoute, pipeAssembleCtx, pipeRouteFarField, pipeGoldenCursorRead, pipeRouteTopkStreams, pipeProjInGemm, pipeEncLoop, pipeDecLoop,
            pipePreprojCross, pipeDecLoopPreproj, pipeFwhtStreamMix,
            pipeTileProj, pipeTileNorm, pipeStreamStateNorm, pipeReadout,
            pipeRivals, pipeSelectTopkDecode, pipeBwdCodebook, pipeInterLayerGain, pipeBwdTileProjDx,
            pipeBwdLoopPrep, pipeBwdDecLoopPrepPreproj, pipeBwdFwhtStreamMix,
            pipeBwdDecLoopDx, pipeBwdDecSelfDx, pipeBwdCrossDx,
            pipeBwdEncLoopDx, pipeBwdProjInPrep, pipeBwdProjInDx,
            pipeBwdRectDw, pipeBwdStreamDw, pipeBwdInputCodebook, pipeBwdSeam,
            pipeBwdFarFieldSlot, pipeBwdFarFieldDw, pipeBwdGoldenCursor, pipeStepCursorParams,
            pipeStepWeights, pipeStepBiases, pipeNormPackedRows,
            bgSeamRoute, bgRouteTopkStreams, bgEncAssemble, bgEncRouteFarField, bgEncGoldenCursorRead, bgEncProjGemm, bgEncStage1, bgEncLoop, bgEncLoops,
            bgDecAssemble, bgDecRouteFarField, bgDecGoldenCursorRead, bgDecProjGemm, bgDecStage1, bgDecLoop, bgDecLoops,
            bgPreprojCross, bgDecStage1Preproj, bgDecLoopPreproj, bgDecLoopPreprojs,
            bgFwhtEnc, bgFwhtDec, bgBwdFwhtEncA, bgBwdFwhtEncB, bgBwdFwhtDecA, bgBwdFwhtDecB,
            bgTileProj, bgTileProjMid, bgTileNorm, bgTileNormMid, bgStreamNormEnc, bgStreamNormDec, bgReadout,
            bgRivals, bgSelectTopkDecode, bgBwdCodebook, bgInterLayerGains, bgBwdTileProjDx,
            bgBwdTileProjMidDecAs, bgBwdTileProjMidDecBs, bgBwdTileProjMidEncAs, bgBwdTileProjMidEncBs,
            bgBwdTileProjDw, bgBwdDecInDw, bgBwdEncInDw,
            bgBwdDecLoopPrepA, bgBwdDecLoopPrepB, bgBwdDecLoopPrepAs, bgBwdDecLoopPrepBs, bgBwdDecStage1PrepA, bgBwdDecStage1PrepB,
            bgBwdDecLoopPrepPreprojA, bgBwdDecLoopPrepPreprojB, bgBwdDecLoopPrepPreprojAs, bgBwdDecLoopPrepPreprojBs, bgBwdDecStage1PrepPreprojA, bgBwdDecStage1PrepPreprojB,
            bgBwdEncLoopPrepA, bgBwdEncLoopPrepB, bgBwdEncLoopPrepAs, bgBwdEncLoopPrepBs, bgBwdEncStage1PrepA, bgBwdEncStage1PrepB,
            bgBwdDecLoopDxAtoB, bgBwdDecLoopDxBtoA, bgBwdDecLoopDxAtoBs, bgBwdDecLoopDxBtoAs, bgBwdDecStage1DxAtoB, bgBwdDecStage1DxBtoA,
            bgBwdDecLoopSelfDxAtoB, bgBwdDecLoopSelfDxBtoA, bgBwdDecLoopSelfDxAtoBs, bgBwdDecLoopSelfDxBtoAs, bgBwdDecStage1SelfDxAtoB, bgBwdDecStage1SelfDxBtoA,
            bgBwdCrossOnceDx, bgBwdCrossOnceDw,
            bgBwdEncLoopDxAtoB, bgBwdEncLoopDxBtoA, bgBwdEncLoopDxAtoBs, bgBwdEncLoopDxBtoAs, bgBwdEncStage1DxAtoB, bgBwdEncStage1DxBtoA,
            bgBwdDecLoopDw, bgBwdDecLoopDws, bgBwdDecStage1Dw, bgBwdEncLoopDw, bgBwdEncLoopDws, bgBwdEncStage1Dw,
            bgBwdDecInPrepA, bgBwdDecInPrepB, bgBwdDecInDxGemm, bgBwdDecInputCodebook,
            bgBwdEncInPrepA, bgBwdEncInPrepB, bgBwdEncInDxGemm, bgBwdEncInputCodebook,
            bgBwdSeam, bgBwdEncFarFieldSlot, bgBwdDecFarFieldSlot, bgBwdEncFarFieldDw, bgBwdDecFarFieldDw,
            bgBwdEncGoldenCursor, bgBwdDecGoldenCursor, bgStepEncCursorParams, bgStepDecCursorParams,
            stepWeightJobs, stepBiasJobs, normLoopRowJobs,
            remBufs: Array.from(remBufSet),
            uniBuf, srcWinIdsBuf, seamWeightsBuf, goldSeamSlotsBuf, activeStreamIdsBuf, streamUsageBuf,
            encMetaBuf, decWinIdsBuf, decMetaBuf, encFarFieldIdsBuf, decFarFieldIdsBuf, srcSeqIdsBuf, decSeqIdsBuf, encCtxBuf, decCtxBuf, dCtxCodeBuf,
            encFfCacheBuf, decFfCacheBuf, ffDqBuf,
            encCursorParamsBuf, decCursorParamsBuf, encCursorCacheBuf, decCursorCacheBuf, encCursorParamsReadBuf, decCursorParamsReadBuf,
            loopConvBuf, loopConvReadBuf,
            tgtIdsBuf, smtRivalsBuf, stepSyntaxStateBuf, vocabSyntaxBuf,
            ghilCircuitBankBuf, ghilViolationTelemetryBuf, ghilTelemetryReadBuf,
            draftCurrIdsBuf, decodeTopkOutBuf, decodeTopkReadBuf,
            encStatesBuf, decStatesBuf, crossProjBuf, dCrossSumBuf, dAnchorBuf,
            zHatTilesBuf, dZHatBuf, zHatMidBuf, dZHatMidBufs, midRivalsBuf, prevMarginBuf, gainStatsReadBuf,
            dDeltaBuf, dDecBufA, dDecBufB, dEncBufA, dEncBufB,
            energiesBuf,
            residentSrcWinSlab, residentEncMetaSlab, residentDecWinSlab, residentDecMetaSlab,
            residentEncFarFieldSlab, residentDecFarFieldSlab, residentSrcSeqSlab, residentDecSeqSlab,
            residentTgtSlab, residentSmtRivalSlab, residentStepSyntaxSlab, residentGoldSeamSlab,
            wEncInBuf, bEncInBuf, wEncStage1Buf, bEncStage1Buf, wEncLoopBuf, bEncLoopBuf, wEncLoopBufs, bEncLoopBufs,
            wDecInBuf, bDecInBuf, wDecStage1Buf, wCrossStage1Buf, bDecStage1Buf, wDecLoopBuf, wCrossLoopBuf, bDecLoopBuf, wDecLoopBufs, wCrossLoopBufs, bDecLoopBufs,
            wFwhtEncBuf, wFwhtDecBuf,
            wTileProjBuf, bTileProjBuf, wSeamBuf, bSeamStructBuf,
            wEncFarFieldBuf, bEncFarFieldBuf, wDecFarFieldBuf, bDecFarFieldBuf,
            cSrcBuf, cSrcSyncReadBuf, cTokBuf, cTokSyncReadBuf, bOutBuf,
            ckptBestSlab, ckptReadBuf, alphaBuf, statsBuf, statsReadBuf,
            allBufs
        };

        this._snapshotCurrentWeightsToBestGPU();
        this.wEncInPacked = null;
        this.wEncStage1Packed = null;
        this.wEncLoopPacked = null;
        this.wEncLoopStages = [];
        this.wDecInPacked = null;
        this.wDecStage1Packed = null;
        this.wCrossStage1Packed = null;
        this.wDecLoopPacked = null;
        this.wCrossLoopPacked = null;
        this.wDecLoopStages = [];
        this.wCrossLoopStages = [];
        this.wTileProjPacked = null;
        this.wSeamPacked = null;
        this.wEncFarFieldPacked = null;
        this.wDecFarFieldPacked = null;
        this.cSrcPacked = null;
        this.cTokPacked = null;
        return this._gpuArena;
    }

    _normalizeCodebookArrayAndWriteToGPU(hostI16, numRows, gpuBuf) {
        const M = this.tileCodeDim;
        if (!hostI16 || hostI16.length < numRows * M) return;
        const targetL1 = 24 * M;
        for (let r = 0; r < numRows; r++) {
            const base = r * M;
            let sum = 0;
            for (let m = 0; m < M; m++) sum += hostI16[base + m];
            const mean = Math.round(sum / M);
            let absSum = 0;
            for (let m = 0; m < M; m++) {
                const centered = hostI16[base + m] - mean;
                hostI16[base + m] = centered;
                absSum += Math.abs(centered);
            }
            if (absSum > 0) {
                for (let m = 0; m < M; m++) {
                    const sc = Math.round((hostI16[base + m] * targetL1) / absSum);
                    hostI16[base + m] = Math.max(-144, Math.min(144, sc));
                }
            }
        }
        const packed = this._packHostI16ToWeightWords(hostI16);
        if (gpuBuf && this.device) {
            this.device.queue.writeBuffer(gpuBuf, 0, packed);
        }
    }

    _normalizeHostCTokAndWriteToGPU() {
        this._normalizeCodebookArrayAndWriteToGPU(this.cTokHostI16, this.numVocab, this._gpuArena?.cTokBuf);
    }

    _normalizeHostCSrcAndWriteToGPU() {
        this._normalizeCodebookArrayAndWriteToGPU(this.cSrcHostI16, this.numSrcVocab, this._gpuArena?.cSrcBuf);
    }

    async _syncTiedTileCodebookGpuToHost({ normalizeRows = true } = {}) {
        const arena = this._gpuArena;
        const dev = this.device;
        if (!arena || !dev) return;
        const enc = dev.createCommandEncoder();
        enc.copyBufferToBuffer(arena.cTokBuf, 0, arena.cTokSyncReadBuf, 0, arena.codePackedBytes);
        if (!this.effectiveTieCodebook) {
            enc.copyBufferToBuffer(arena.cSrcBuf, 0, arena.cSrcSyncReadBuf, 0, arena.srcCodePackedBytes);
        }
        dev.queue.submit([enc.finish()]);

        if (this.effectiveTieCodebook) {
            await arena.cTokSyncReadBuf.mapAsync(GPUMapMode.READ, 0, arena.codePackedBytes);
            const tokWords = new Uint32Array(arena.cTokSyncReadBuf.getMappedRange(0, arena.codePackedBytes));
            this._unpackCTokWordsToHostI16(tokWords);
            this.cSrcHostI16 = this.cTokHostI16;
            arena.cTokSyncReadBuf.unmap();
            if (normalizeRows) {
                this._normalizeHostCTokAndWriteToGPU();
            }
            return;
        }

        await Promise.all([
            arena.cTokSyncReadBuf.mapAsync(GPUMapMode.READ, 0, arena.codePackedBytes),
            arena.cSrcSyncReadBuf.mapAsync(GPUMapMode.READ, 0, arena.srcCodePackedBytes)
        ]);
        const tokWords = new Uint32Array(arena.cTokSyncReadBuf.getMappedRange(0, arena.codePackedBytes));
        this._unpackCTokWordsToHostI16(tokWords);
        arena.cTokSyncReadBuf.unmap();

        const srcWords = new Uint32Array(arena.cSrcSyncReadBuf.getMappedRange(0, arena.srcCodePackedBytes));
        this._unpackCSrcWordsToHostI16(srcWords);
        arena.cSrcSyncReadBuf.unmap();

        if (normalizeRows) {
            this._normalizeHostCTokAndWriteToGPU();
            this._normalizeHostCSrcAndWriteToGPU();
        }
    }

    _packHostI16ToWeightWords(arr) {
        if (this.weightFormat === 'gloat8') {
            const packQ = this.g8.packQuadG8;
            const out = new Uint32Array(arr.length >> 2);
            for (let i = 0; i < out.length; i++) {
                const j = i * 4;
                out[i] = packQ(arr[j], arr[j + 1], arr[j + 2], arr[j + 3]);
            }
            return out;
        }
        if (this.weightFormat === 'gloat16') {
            const packP = this.g16.packPairG16;
            const out = new Uint32Array(arr.length >> 1);
            for (let i = 0; i < out.length; i++) {
                out[i] = packP(arr[i * 2], arr[i * 2 + 1]);
            }
            return out;
        }
        if (this.weightFormat === 'gloat32') {
            const packW = this.g32.packWordG32;
            const out = new Uint32Array(arr.length);
            for (let i = 0; i < arr.length; i++) out[i] = packW(arr[i]);
            return out;
        }
        const out = new Uint32Array(arr.length >> 1);
        for (let i = 0; i < out.length; i++) {
            out[i] = (((arr[i * 2] & 0xffff) | ((arr[i * 2 + 1] & 0xffff) << 16)) >>> 0);
        }
        return out;
    }

    _unpackWeightWordsToHostI16(u32Words, dst) {
        const elemsPerWord = this.weightFormat === 'gloat8' ? 4 : (this.weightFormat === 'gloat32' ? 1 : 2);
        const target = (dst && dst.length === u32Words.length * elemsPerWord)
            ? dst
            : new Int16Array(u32Words.length * elemsPerWord);
        if (this.weightFormat === 'gloat8') {
            const dec = this.g8.decodeToReal;
            for (let i = 0; i < u32Words.length; i++) {
                const w = u32Words[i];
                const j = i * 4;
                target[j] = dec(w);
                target[j + 1] = dec(w >>> 8);
                target[j + 2] = dec(w >>> 16);
                target[j + 3] = dec(w >>> 24);
            }
        } else if (this.weightFormat === 'gloat16') {
            const dec = this.g16.decodeToReal;
            for (let i = 0; i < u32Words.length; i++) {
                const w = u32Words[i];
                target[i * 2] = dec((w << 16) >> 16);
                target[i * 2 + 1] = dec(w >> 16);
            }
        } else if (this.weightFormat === 'gloat32') {
            const dec = this.g32.decodeToReal;
            for (let i = 0; i < u32Words.length; i++) {
                target[i] = dec(u32Words[i] | 0);
            }
        } else {
            for (let i = 0; i < u32Words.length; i++) {
                const w = u32Words[i];
                target[i * 2] = (w << 16) >> 16;
                target[i * 2 + 1] = w >> 16;
            }
        }
        return target;
    }

    _unpackCTokWordsToHostI16(u32Words) {
        this.cTokHostI16 = this._unpackWeightWordsToHostI16(u32Words, this.cTokHostI16);
        if (this.effectiveTieCodebook) this.cSrcHostI16 = this.cTokHostI16;
    }

    _unpackCSrcWordsToHostI16(u32Words) {
        this.cSrcHostI16 = this._unpackWeightWordsToHostI16(u32Words, this.cSrcHostI16);
    }

    async readDecodedParamSectionsFromGPU() {
        const arena = this._gpuArena;
        const dev = this.device;
        const enc = dev.createCommandEncoder();
        for (const s of arena.paramSections) {
            enc.copyBufferToBuffer(s.buf, 0, arena.ckptReadBuf, s.byteOffset, s.byteLength);
        }
        dev.queue.submit([enc.finish()]);
        await arena.ckptReadBuf.mapAsync(GPUMapMode.READ, 0, arena.totalCkptBytes);
        const sections = {};
        const qScale = this.g8 ? this.g8.qScale : (this.g16 ? this.g16.qScale : (this.g32 ? this.g32.qScale : 1));
        try {
            const full = new Uint8Array(arena.ckptReadBuf.getMappedRange(0, arena.totalCkptBytes));
            for (const s of arena.paramSections) {
                const sliceBuf = full.buffer.slice(full.byteOffset + s.byteOffset, full.byteOffset + s.byteOffset + s.byteLength);
                if (s.dtype === 'uint32') {
                    const u32 = new Uint32Array(sliceBuf);
                    if (this.weightFormat === 'gloat8') {
                        const lut = this.g8.lut256;
                        const dec = new Int32Array(u32.length * 4);
                        for (let i = 0; i < u32.length; i++) {
                            const w = u32[i]; const j = i * 4;
                            dec[j] = lut[w & 255];
                            dec[j + 1] = lut[(w >>> 8) & 255];
                            dec[j + 2] = lut[(w >>> 16) & 255];
                            dec[j + 3] = lut[(w >>> 24) & 255];
                        }
                        sections[s.name] = dec;
                    } else if (this.weightFormat === 'gloat16') {
                        const decQ6 = this.g16.decodeQ6;
                        const dec = new Int32Array(u32.length * 2);
                        for (let i = 0; i < u32.length; i++) {
                            const w = u32[i];
                            dec[i * 2] = decQ6((w << 16) >> 16);
                            dec[i * 2 + 1] = decQ6(w >> 16);
                        }
                        sections[s.name] = dec;
                    } else if (this.weightFormat === 'gloat32') {
                        const decQ12 = this.g32.decodeQ12;
                        const dec = new Int32Array(u32.length);
                        for (let i = 0; i < u32.length; i++) dec[i] = decQ12(u32[i] | 0);
                        sections[s.name] = dec;
                    } else {
                        const dec = new Int32Array(u32.length * 2);
                        for (let i = 0; i < u32.length; i++) {
                            const w = u32[i];
                            dec[i * 2] = (w << 16) >> 16;
                            dec[i * 2 + 1] = w >> 16;
                        }
                        sections[s.name] = dec;
                    }
                } else {
                    sections[s.name] = new Int32Array(sliceBuf);
                }
            }
        } finally {
            arena.ckptReadBuf.unmap();
        }
        return { weightFormat: this.weightFormat, qScale, sections };
    }

    writeEncodedParamSectionsToGPU(stateMap) {
        const arena = this._gpuArena;
        const dev = this.device;
        const map = stateMap.sections || stateMap;
        for (const s of arena.paramSections) {
            const arr = map[s.name];
            if (!arr) continue;
            if (s.dtype === 'uint32') {
                let packed;
                if (this.weightFormat === 'gloat8') {
                    const packQ = this.g8.packQuadG8Q;
                    packed = new Uint32Array(arr.length >> 2);
                    for (let i = 0; i < packed.length; i++) {
                        const j = i * 4;
                        packed[i] = packQ(arr[j], arr[j + 1], arr[j + 2], arr[j + 3]);
                    }
                } else if (this.weightFormat === 'gloat16') {
                    const packP = this.g16.packPairG16Q;
                    packed = new Uint32Array(arr.length >> 1);
                    for (let i = 0; i < packed.length; i++) {
                        packed[i] = packP(arr[i * 2], arr[i * 2 + 1]);
                    }
                } else if (this.weightFormat === 'gloat32') {
                    const packW = this.g32.packWordG32Q;
                    packed = new Uint32Array(arr.length);
                    for (let i = 0; i < arr.length; i++) packed[i] = packW(arr[i]);
                } else {
                    packed = new Uint32Array(arr.length >> 1);
                    for (let i = 0; i < packed.length; i++) {
                        packed[i] = (((arr[i * 2] & 0xffff) | ((arr[i * 2 + 1] & 0xffff) << 16)) >>> 0);
                    }
                }
                dev.queue.writeBuffer(s.buf, 0, packed);
                if (s.name === 'cTokPacked') this._unpackCTokWordsToHostI16(packed);
                if (s.name === 'cSrcPacked') this._unpackCSrcWordsToHostI16(packed);
            } else {
                dev.queue.writeBuffer(s.buf, 0, arr);
                if (s.name === 'bOut') this.bOut = new Int32Array(arr);
            }
        }
    }

    /**
     * Pure-integer per-stream Banach readout equilibrium guard on `wTileProjPacked` (Gloat16).
     * Because `kernel_tile_norm` L1-normalizes the cross-stream sum while backward `d_dec_buf = W_tp^T * d_z_hat`
     * scales linearly with each stream's `W_tp[:, p]` column norm, a single hot stream (e.g. DC Macro-4 band p%4==0)
     * can silently grow 10x hotter than other streams while the global mean looks small. Rescaling ONLY streams whose
     * per-stream Q6 mean exceeds `hiStreamMeanQ6` back to `targetStreamMeanQ6` keeps all streams balanced forever
     * while leaving healthy streams bit-for-bit untouched.
     */
    async normalizeTileProjPerStreamGPU({ hiStreamMeanQ6 = 22, targetStreamMeanQ6 = 14 } = {}) {
        const arena = this._gpuArena;
        const dev = this.device;
        if (!arena || !dev || this.weightFormat !== 'gloat16' || !this.g16) {
            return { scaledCount: 0, maxStreamQ6: 0, minStreamQ6: 0, rescaledStreams: [] };
        }
        const bytes = arena.wTileProjBuf.size;
        const st = dev.createBuffer({ size: bytes, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
        const enc = dev.createCommandEncoder();
        enc.copyBufferToBuffer(arena.wTileProjBuf, 0, st, 0, bytes);
        dev.queue.submit([enc.finish()]);
        await st.mapAsync(GPUMapMode.READ, 0, bytes);
        const u32 = new Uint32Array(st.getMappedRange(0, bytes).slice(0));
        st.unmap();
        st.destroy();

        const M = this.tileCodeDim;
        const P = this.numStreams;
        const Ds = this.streamDim;
        const rowU32 = (P * Ds) >> 1;
        const streamU32 = Ds >> 1;
        const decQ6 = this.g16.decodeQ6;
        const packP = this.g16.packPairG16Q;

        const streamMeans = new Array(P);
        const rescaledStreams = [];
        let maxStreamQ6 = 0;
        let minStreamQ6 = Infinity;

        for (let p = 0; p < P; p++) {
            const cStart = p * streamU32;
            const cEnd = cStart + streamU32;
            let sumAbs = 0;
            let cnt = 0;
            for (let m = 0; m < M; m += 4) {
                const rOff = m * rowU32;
                for (let c = cStart; c < cEnd; c += 2) {
                    const w = u32[rOff + c];
                    sumAbs += Math.abs(decQ6((w << 16) >> 16)) + Math.abs(decQ6(w >> 16));
                    cnt += 2;
                }
            }
            const meanQ6 = sumAbs / Math.max(1, cnt);
            streamMeans[p] = meanQ6;
            if (meanQ6 > maxStreamQ6) maxStreamQ6 = meanQ6;
            if (meanQ6 < minStreamQ6) minStreamQ6 = meanQ6;

            if (meanQ6 > hiStreamMeanQ6) {
                const scaleNum = Math.max(1, Math.round((targetStreamMeanQ6 / meanQ6) * 256));
                for (let m = 0; m < M; m++) {
                    const rOff = m * rowU32;
                    for (let c = cStart; c < cEnd; c++) {
                        const w = u32[rOff + c];
                        const a = Math.trunc((decQ6((w << 16) >> 16) * scaleNum) / 256);
                        const b = Math.trunc((decQ6(w >> 16) * scaleNum) / 256);
                        u32[rOff + c] = packP(a, b);
                    }
                }
                rescaledStreams.push({ stream: p, beforeQ6: +meanQ6.toFixed(2), afterQ6: +((meanQ6 * scaleNum) / 256).toFixed(2) });
            }
        }

        if (rescaledStreams.length > 0) {
            dev.queue.writeBuffer(arena.wTileProjBuf, 0, u32);
            await dev.queue.onSubmittedWorkDone();
        }
        return {
            scaledCount: rescaledStreams.length,
            maxStreamQ6: +maxStreamQ6.toFixed(2),
            minStreamQ6: +(minStreamQ6 === Infinity ? 0 : minStreamQ6).toFixed(2),
            rescaledStreams
        };
    }

    /**
     * Pure-integer GPU Per-Row Loop & Input Weight Spherical L1 Normalization (0 floats, 0 CPU readback!).
     * Dispatches `kernel_norm_packed_rows` across all encoder/decoder loop, stage1, cross, and input matrices
     * so hot loop learning rates can rotate row directions freely without ever crossing the `golden_act_i32`
     * saturation cliff (`meanAbs ~ 56` in Q6). Healthy rows (`row_l1 <= hi_l1`) remain bit-exact untouched.
     */
    normalizeLoopWeightRowsGPU({
        hiLoopMeanQ6 = 56,
        targetLoopMeanQ6 = 52,
        hiInMeanQ6 = 64,
        targetInMeanQ6 = 56,
        normalizeInputs = true
    } = {}) {
        const arena = this._gpuArena;
        const dev = this.device;
        if (!arena || !dev || !arena.pipeNormPackedRows || !Array.isArray(arena.normLoopRowJobs) || arena.normLoopRowJobs.length === 0) {
            return { normalizedMatrices: 0 };
        }
        const l1Scale = this.weightFormat === 'gloat16'
            ? 1
            : (this.weightFormat === 'gloat32'
                ? 4 // Q12 >> 4 = Q8 = 4x Q6!
                : (this.weightFormat === 'gloat8' ? ((this.g8 ? this.g8.qScale : 4) / 64) : (1 / 64)));
        const dispatchGroup = (jobs, hiMeanQ6, tgtMeanQ6) => {
            if (jobs.length === 0) return 0;
            const cols = jobs[0].cols;
            const hiL1 = Math.max(cols, Math.round(cols * hiMeanQ6 * l1Scale));
            const tgtL1 = Math.max(cols, Math.round(cols * tgtMeanQ6 * l1Scale));
            const uniWords = new Uint32Array(16 + 256);
            const uniI32 = new Int32Array(uniWords.buffer);
            uniWords[2] = cols;
            uniI32[8] = hiL1;
            uniI32[12] = tgtL1;
            if (this.g8) uniI32.set(this.g8.lut256, 16);
            dev.queue.writeBuffer(arena.uniBuf, 0, uniWords);
            const enc = dev.createCommandEncoder();
            const pass = enc.beginComputePass();
            pass.setPipeline(arena.pipeNormPackedRows);
            for (const job of jobs) {
                pass.setBindGroup(0, job.bg);
                this._dispatchWorkgroupCount(pass, job.rows);
            }
            pass.end();
            dev.queue.submit([enc.finish()]);
            return jobs.length;
        };

        const loopJobs = arena.normLoopRowJobs.filter((j) => !j.isIn);
        const inJobs = normalizeInputs ? arena.normLoopRowJobs.filter((j) => j.isIn) : [];
        let normalizedMatrices = dispatchGroup(loopJobs, hiLoopMeanQ6, targetLoopMeanQ6);
        if (inJobs.length > 0) {
            // Group input jobs by cols (usually encCtxDim === decCtxDim === 704, so 1 pass!)
            const byCols = new Map();
            for (const j of inJobs) {
                if (!byCols.has(j.cols)) byCols.set(j.cols, []);
                byCols.get(j.cols).push(j);
            }
            for (const grp of byCols.values()) {
                normalizedMatrices += dispatchGroup(grp, hiInMeanQ6, targetInMeanQ6);
            }
        }
        return { normalizedMatrices };
    }

    _snapshotCurrentWeightsToBestGPU() {
        const arena = this._gpuArena;
        const dev = this.device;
        if (!arena || !dev) return;
        const enc = dev.createCommandEncoder();
        for (const s of arena.paramSections) {
            enc.copyBufferToBuffer(s.buf, 0, arena.ckptBestSlab, s.byteOffset, s.byteLength);
        }
        dev.queue.submit([enc.finish()]);
    }

    _restoreBestWeightsToActiveGPU() {
        const arena = this._gpuArena;
        const dev = this.device;
        if (!arena || !dev) return;
        const enc = dev.createCommandEncoder();
        for (const s of arena.paramSections) {
            enc.copyBufferToBuffer(arena.ckptBestSlab, s.byteOffset, s.buf, 0, s.byteLength);
        }
        dev.queue.submit([enc.finish()]);
    }

    async saveWeightsToDisk(checkpointBasePath, extraMeta = {}) {
        const arena = this._gpuArena;
        const dev = this.device;
        const dir = path.dirname(checkpointBasePath);
        fs.mkdirSync(dir, { recursive: true });
        const binPath = `${checkpointBasePath}.weights.bin`;
        const metaPath = `${checkpointBasePath}.meta.json`;
        const tmpBin = `${binPath}.tmp`;

        const enc = dev.createCommandEncoder();
        for (const s of arena.paramSections) {
            enc.copyBufferToBuffer(s.buf, 0, arena.ckptReadBuf, s.byteOffset, s.byteLength);
        }
        dev.queue.submit([enc.finish()]);

        await arena.ckptReadBuf.mapAsync(GPUMapMode.READ, 0, arena.totalCkptBytes);
        const sectionsMeta = [];
        const hasher = crypto.createHash('sha256');
        const fd = fs.openSync(tmpBin, 'w');
        try {
            const fullView = new Uint8Array(arena.ckptReadBuf.getMappedRange(0, arena.totalCkptBytes));
            for (const s of arena.paramSections) {
                const slice = Buffer.from(fullView.buffer, fullView.byteOffset + s.byteOffset, s.byteLength);
                hasher.update(slice);
                fs.writeSync(fd, slice, 0, slice.length, s.byteOffset);
                sectionsMeta.push({
                    name: s.name,
                    dtype: s.dtype,
                    length: s.length,
                    byteOffset: s.byteOffset,
                    byteLength: s.byteLength
                });
                if (s.name === 'bOut') {
                    this.bOut = new Int32Array(fullView.buffer.slice(fullView.byteOffset + s.byteOffset, fullView.byteOffset + s.byteOffset + s.byteLength));
                } else if (s.name === 'cTokPacked') {
                    const cWords = new Uint32Array(fullView.buffer.slice(fullView.byteOffset + s.byteOffset, fullView.byteOffset + s.byteOffset + s.byteLength));
                    this._unpackCTokWordsToHostI16(cWords);
                } else if (s.name === 'cSrcPacked') {
                    const sWords = new Uint32Array(fullView.buffer.slice(fullView.byteOffset + s.byteOffset, fullView.byteOffset + s.byteOffset + s.byteLength));
                    this._unpackCSrcWordsToHostI16(sWords);
                }
            }
        } finally {
            fs.closeSync(fd);
            arena.ckptReadBuf.unmap();
        }

        const sha256 = hasher.digest('hex');
        fs.renameSync(tmpBin, binPath);

        const syn = this.tokenizer.syntaxIrController;
        const metaObj = {
            format: 'numerak-bilingual-unfolded640d-unblinded16-2pass-ghil-v6',
            savedAtISO: new Date().toISOString(),
            weightsBinaryFile: path.basename(binPath),
            weightsByteLength: arena.totalCkptBytes,
            weightsMB: +(arena.totalCkptBytes / (1024 * 1024)).toFixed(2),
            sha256,
            architecture: {
                numSrcVocab: this.numSrcVocab,
                numVocab: this.numVocab,
                tileCodeDim: this.tileCodeDim,
                srcWinSlots: this.srcWinSlots,
                decWinSlots: this.decWinSlots,
                encCtxDim: this.encCtxDim,
                decCtxDim: this.decCtxDim,
                parallelStreamsPerSide: this.numStreams,
                streamDim: this.streamDim,
                hidDim: this.hidDim,
                maxDynamicLoops: this.maxDynamicLoops,
                encLoops: this.encLoops,
                decLoops: this.decLoops,
                lastActualEncLoops: this.lastActualEncLoops,
                lastActualDecLoops: this.lastActualDecLoops,
                gHarmonicRung: this.gHarmonicRung,
                effectiveEncoderLayers: this.effectiveEncoderLayers,
                effectiveDecoderLayers: this.effectiveDecoderLayers,
                totalDenseParameters: this.totalDenseParameters,
                encoderDecoderParameters: this.encoderDecoderParameters,
                untiedStage1Parameters: this.untiedStage1Parameters,
                interCoderSeamParameters: this.interCoderSeamParameters,
                learnedGoldenCursorParameters: this.learnedGoldenCursorParameters,
                sourceCodebookParameters: this.sourceCodebookParameters,
                tiedCodebookParameters: this.tiedCodebookParameters,
                alphaDirect: [0, 0, 0],
                mlpDiv: this.mlpDiv,
                weightFormat: this.weightFormat,
                gloat8Profile: this.gloat8Profile,
                tieBilingualCodebook: this.effectiveTieCodebook,
                preprojectCrossEnc: this.preprojectCrossEnc,
                numUntiedLoopStages: this.numUntiedLoopStages,
                enableCrossStreamFwht: this.enableCrossStreamFwht,
                enableGlobalSentenceHorizon: this.enableGlobalSentenceHorizon,
                enableInLoopStreamNorm: this.enableInLoopStreamNorm,
                enableQuantizedFarField640: this.enableQuantizedFarField640,
                farFieldMode: this.farFieldMode,
                optimizerMode: this.optimizerMode,
                lossMode: this.lossMode,
                enableInterLayerGain: this.enableInterLayerGain,
                enableLearnedGoldenCursor: this.enableLearnedGoldenCursor,
                maxGoldenSeqLen: this.maxGoldenSeqLen,
                activeStreamsPerStep: this.activeStreamsPerStep,
                isSparseStreamMoE: this.isSparseStreamMoE
            },
            ghilDiffusedGenomes: {
                precedenceGenome: syn.precedenceGenome,
                articleGateGenome: syn.articleGateGenome,
                spanBracketGenome: syn.spanBracketGenome,
                clauseSealGenome: syn.clauseSealGenome,
                activeGhilCircuits: syn.activeGhilCircuits.map((c) => ({
                    ...c,
                    lut32: Array.from(c.lut32 || [])
                })),
                synthesizedVerilogRTL: syn.synthesizedVerilogRTL
            },
            sections: sectionsMeta,
            ...extraMeta
        };
        const tmpMeta = `${metaPath}.tmp`;
        fs.writeFileSync(tmpMeta, JSON.stringify(metaObj, null, 2), 'utf8');
        fs.renameSync(tmpMeta, metaPath);

        return {
            binPath,
            metaPath,
            weightsByteLength: arena.totalCkptBytes,
            weightsMB: metaObj.weightsMB,
            sha256
        };
    }

    isCheckpointCompatible(checkpointBasePath) {
        const binPath = `${checkpointBasePath}.weights.bin`;
        const metaPath = `${checkpointBasePath}.meta.json`;
        if (!fs.existsSync(binPath) || !fs.existsSync(metaPath)) return false;
        try {
            const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
            if (meta.format !== 'numerak-bilingual-unfolded640d-unblinded16-2pass-ghil-v6') return false;
            const a = meta.architecture || {};
            const ckptFfMode = a.farFieldMode || (a.enableQuantizedFarField640 ? 'walsh' : 'none');
            return (
                a.numSrcVocab === this.numSrcVocab &&
                a.numVocab === this.numVocab &&
                a.encCtxDim === this.encCtxDim &&
                a.decCtxDim === this.decCtxDim &&
                a.hidDim === this.hidDim &&
                a.tileCodeDim === this.tileCodeDim &&
                (a.weightFormat || 'i16') === this.weightFormat &&
                Boolean(a.tieBilingualCodebook) === this.effectiveTieCodebook &&
                Boolean(a.preprojectCrossEnc) === this.preprojectCrossEnc &&
                (a.numUntiedLoopStages || 1) === this.numUntiedLoopStages &&
                Boolean(a.enableCrossStreamFwht) === this.enableCrossStreamFwht &&
                Boolean(a.enableInLoopStreamNorm) === this.enableInLoopStreamNorm &&
                Boolean(a.enableQuantizedFarField640) === this.enableQuantizedFarField640 &&
                Boolean(a.enableLearnedGoldenCursor) === this.enableLearnedGoldenCursor &&
                ckptFfMode === this.farFieldMode
            );
        } catch {
            return false;
        }
    }

    loadWeightsFromDisk(checkpointBasePath) {
        const binPath = `${checkpointBasePath}.weights.bin`;
        const metaPath = `${checkpointBasePath}.meta.json`;
        const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
        const binBuf = fs.readFileSync(binPath);
        const actualSha = crypto.createHash('sha256').update(binBuf).digest('hex');
        if (actualSha !== meta.sha256) {
            throw new Error(`Weight checkpoint SHA-256 mismatch: expected ${meta.sha256}, got ${actualSha}`);
        }

        this.encLoops = Math.max(2, Math.min(this.maxDynamicLoops, meta.architecture.encLoops || this.encLoops));
        this.decLoops = Math.max(2, Math.min(this.maxDynamicLoops, meta.architecture.decLoops || this.decLoops));
        this.gHarmonicRung = Math.max(0, Math.min(55, meta.architecture.gHarmonicRung || 0));
        this.alphaDirect = new Int32Array([0, 0, 0]);
        this.mlpDiv = meta.architecture.mlpDiv;

        const arena = this._gpuArena;
        if (meta.ghilDiffusedGenomes && this.tokenizer?.syntaxIrController) {
            const syn = this.tokenizer.syntaxIrController;
            if (meta.ghilDiffusedGenomes.precedenceGenome) syn.precedenceGenome = meta.ghilDiffusedGenomes.precedenceGenome;
            if (meta.ghilDiffusedGenomes.articleGateGenome) syn.articleGateGenome = meta.ghilDiffusedGenomes.articleGateGenome;
            if (meta.ghilDiffusedGenomes.synthesizedVerilogRTL) syn.synthesizedVerilogRTL = meta.ghilDiffusedGenomes.synthesizedVerilogRTL;
            if (Array.isArray(meta.ghilDiffusedGenomes.activeGhilCircuits) && meta.ghilDiffusedGenomes.activeGhilCircuits.length >= 4) {
                syn.activeGhilCircuits = meta.ghilDiffusedGenomes.activeGhilCircuits.map((c) => ({
                    ...c,
                    lut32: new Uint32Array(c.lut32 || 32)
                }));
                syn.learnedEpochCircuits = syn.activeGhilCircuits.slice(4);
                if (syn.ghilCompileReport) {
                    syn.ghilCompileReport.numVerifiedGrammarCircuits = syn.activeGhilCircuits.length;
                    syn.ghilCompileReport.numSelfLearnedEpochCircuits = syn.learnedEpochCircuits.length;
                }
                if (arena && this.device) {
                    this.device.queue.writeBuffer(arena.ghilCircuitBankBuf, 0, syn.exportGpuGhilCircuitBankU32());
                }
            }
        }

        if (arena && this.device) {
            for (const sec of meta.sections) {
                const target = arena.paramSections.find((p) => p.name === sec.name);
                if (!target) throw new Error(`Unknown checkpoint section: ${sec.name}`);
                const slice = binBuf.subarray(sec.byteOffset, sec.byteOffset + sec.byteLength);
                this.device.queue.writeBuffer(target.buf, 0, slice);
                const ab = binBuf.buffer.slice(binBuf.byteOffset + sec.byteOffset, binBuf.byteOffset + sec.byteOffset + sec.byteLength);
                if (sec.name === 'bOut') {
                    this.bOut = new Int32Array(ab);
                } else if (sec.name === 'cTokPacked') {
                    this._unpackCTokWordsToHostI16(new Uint32Array(ab));
                } else if (sec.name === 'cSrcPacked') {
                    this._unpackCSrcWordsToHostI16(new Uint32Array(ab));
                }
            }
            this.device.queue.writeBuffer(
                arena.alphaBuf,
                0,
                new Int32Array([0, 0, 0, this.mlpDiv, 0])
            );
            if (Array.isArray(arena.remBufs) && arena.remBufs.length > 0) {
                const clrEnc = this.device.createCommandEncoder();
                for (const rb of arena.remBufs) {
                    if (rb) clrEnc.clearBuffer(rb);
                }
                this.device.queue.submit([clrEnc.finish()]);
            }
        }

        return {
            verifiedSha256: actualSha,
            weightsMB: meta.weightsMB,
            encLoops: this.encLoops,
            decLoops: this.decLoops,
            gHarmonicRung: this.gHarmonicRung,
            effectiveEncoderLayers: this.effectiveEncoderLayers,
            effectiveDecoderLayers: this.effectiveDecoderLayers,
            hidDim: this.hidDim,
            tileCodeDim: this.tileCodeDim
        };
    }

    _dispatch1D256(pass, totalThreads) {
        const wgTotal = Math.max(1, Math.ceil(totalThreads / 256));
        if (wgTotal <= 256) {
            pass.dispatchWorkgroups(wgTotal, 1, 1);
        } else {
            pass.dispatchWorkgroups(256, Math.ceil(wgTotal / 256), 1);
        }
    }

    _dispatchWorkgroupCount(pass, wgCount) {
        const w = Math.max(1, wgCount | 0);
        if (w <= 256) {
            pass.dispatchWorkgroups(w, 1, 1);
        } else {
            pass.dispatchWorkgroups(256, Math.ceil(w / 256), 1);
        }
    }

    _dispatchStreamBlocks(pass, B) {
        this._dispatchWorkgroupCount(pass, B * this.numStreams);
    }

    _dispatchLayer2Grid(pass, B, V) {
        pass.dispatchWorkgroups(Math.max(1, Math.ceil(V / 16)), Math.max(1, Math.ceil(B / 16)), 1);
    }

    _buildUniformWords(B, {
        curLoop = 0,
        encLoops = this.encLoops,
        decLoops = this.decLoops,
        lrCode = 120,
        lrLoop = 233,
        lrIn = 233,
        isDecSide = false,
        doCross = false,
        applyGhil = false,
        isFirstRev = false,
        recordTelemetry = false,
        normSlot0 = false,
        useFarField640 = false,
        accumMid = false,
        gHarmRung = this.gHarmonicRung,
        macroSlots = this.outputMacroSlots,
        modeBits = null
    } = {}) {
        const uniWords = new Uint32Array(16 + 256);
        const uniI32 = new Int32Array(uniWords.buffer);
        uniWords[0] = B;
        uniWords[1] = this.numVocab;
        uniWords[2] = this.encCtxDim;
        uniWords[3] = this.decCtxDim;
        uniWords[4] = this.hidDim;
        uniWords[5] = this.numStreams;
        uniWords[6] = this.streamDim;
        uniWords[7] = this.tileCodeDim;
        uniI32[8] = this.hingeMargin;
        uniI32[9] = lrCode;
        uniI32[10] = lrLoop;
        uniI32[11] = lrIn;
        uniI32[12] = this.mlpDiv;
        uniI32[13] = this.g8 ? this.g8.rungForCap(this.weightCapCode) : (this.g16 ? this.g16.rungForCap(this.weightCapCode) : (this.g32 ? this.g32.rungForCap(this.weightCapCode) : this.weightCapCode));
        uniI32[14] = this.g8 ? this.g8.rungForCap(this.weightCapLoop) : (this.g16 ? this.g16.rungForCap(this.weightCapLoop) : (this.g32 ? this.g32.rungForCap(this.weightCapLoop) : this.weightCapLoop));
        const accumMidBit = accumMid ? ((1 << 31) >>> 0) : 0;
        const ffBit = useFarField640 ? ((1 << 30) >>> 0) : 0;
        const slot0Bit = normSlot0 ? ((1 << 29) >>> 0) : 0;
        const physBit = (this.g8 && (this.g8.physScaleStep & 1)) ? (1 << 28) : 0;
        const qShiftBits = this.g8 ? (((this.g8.qShift & 3) << 26) >>> 0) : 0;
        const rungBits = ((Math.max(0, Math.min(55, gHarmRung | 0)) & 63) << 20) >>> 0;
        const telemBit = recordTelemetry ? (1 << 19) : 0;
        const sideBit = isDecSide ? (1 << 18) : 0;
        const ghilBit = (applyGhil || isFirstRev) ? (1 << 17) : 0;
        const crossBit = doCross ? (1 << 16) : 0;
        const macroBits = ((Math.max(1, Math.min(4, macroSlots | 0)) & 15) << 12) >>> 0;
        const hiFlags = (macroBits | crossBit | ghilBit | sideBit | telemBit | rungBits | qShiftBits | physBit | slot0Bit | ffBit | accumMidBit) >>> 0;
        uniWords[15] = modeBits !== null
            ? ((modeBits | hiFlags) >>> 0)
            : (((curLoop & 15) | ((encLoops & 15) << 4) | ((decLoops & 15) << 8) | hiFlags) >>> 0);
        if (this.g8) uniI32.set(this.g8.lut256, 16);
        else if (this.g16) uniI32.set(this.g16.mant256, 16);
        else if (this.g32) uniI32.set(this.g32.mant256, 16);
        return uniWords;
    }

    /**
     * Forward Pass With Unblinded 16-Slot GPU Inter-Coder Seam (or Zero-QKV Learned Golden Cursor) + 2-Stage Untied+Banach Exact-Halting Loops!
     */
    async _runForwardEncDecGPU(B, {
        encLoops = this.encLoops,
        decLoops = this.decLoops,
        useExactHalting = true,
        useMoeLoadBalance = false
    } = {}) {
        const arena = this._gpuArena;
        const dev = this.device;
        const H = this.hidDim;
        const M = this.tileCodeDim;
        const P = this.numStreams;
        const activeP = this.activeStreamsPerStep;
        const Ds = this.streamDim;
        const tilesB = Math.max(1, Math.ceil(B / 16));
        const tilesH = Math.max(1, Math.ceil(H / 16));
        const tilesDs = Math.max(1, Math.ceil(Ds / 16));
        const tilesActiveH = activeP * tilesDs;
        const tilesM = Math.max(1, Math.ceil(M / 16));
        const fwhtP = activeP >= 128 ? 128 : activeP >= 64 ? 64 : activeP >= 32 ? 32 : activeP >= 16 ? 16 : activeP >= 8 ? 8 : 4;
        const fwhtWgX = Math.max(1, Math.ceil(Ds / Math.floor(128 / fwhtP)));
        const maxEncL = Math.max(2, Math.min(this.maxDynamicLoops, encLoops | 0));
        const maxDecL = Math.max(2, Math.min(this.maxDynamicLoops, decLoops | 0));
        const zeroConv16 = new Uint32Array(16);
        dev.queue.writeBuffer(arena.loopConvBuf, 0, zeroConv16);

        // 0. Encoder Context Assembly (either Zero-QKV 16-Head Learned Golden Cursor OR Unblinded-16 Seam + Far-Field) + 16x16 GEMM Input Projection
        {
            const uni0 = this._buildUniformWords(B, {
                curLoop: 0,
                encLoops: maxEncL,
                decLoops: maxDecL,
                isDecSide: false,
                recordTelemetry: Boolean(useMoeLoadBalance),
                normSlot0: this.enableInLoopStreamNorm,
                useFarField640: this.enableQuantizedFarField640 && !this.useLearnedFarFieldAttn && !this.enableLearnedGoldenCursor
            });
            dev.queue.writeBuffer(arena.uniBuf, 0, uni0);
            const enc = dev.createCommandEncoder();
            const pass = enc.beginComputePass();
            if (this.enableLearnedGoldenCursor) {
                pass.setPipeline(arena.pipeGoldenCursorRead);
                pass.setBindGroup(0, arena.bgEncGoldenCursorRead);
                this._dispatchWorkgroupCount(pass, B);
            } else {
                pass.setPipeline(arena.pipeSeamRoute);
                pass.setBindGroup(0, arena.bgSeamRoute);
                this._dispatchWorkgroupCount(pass, B);

                pass.setPipeline(arena.pipeAssembleCtx);
                pass.setBindGroup(0, arena.bgEncAssemble);
                this._dispatchWorkgroupCount(pass, B);

                if (this.useLearnedFarFieldAttn) {
                    pass.setPipeline(arena.pipeRouteFarField);
                    pass.setBindGroup(0, arena.bgEncRouteFarField);
                    this._dispatchWorkgroupCount(pass, B);
                }
            }

            pass.setPipeline(arena.pipeProjInGemm);
            pass.setBindGroup(0, arena.bgEncProjGemm);
            pass.dispatchWorkgroups(tilesH, tilesB, 1);

            if (this.isSparseStreamMoE) {
                pass.setPipeline(arena.pipeRouteTopkStreams);
                pass.setBindGroup(0, arena.bgRouteTopkStreams);
                pass.dispatchWorkgroups(1, 1, 1);
            }
            if (this.enableInLoopStreamNorm) {
                pass.setPipeline(arena.pipeStreamStateNorm);
                pass.setBindGroup(0, arena.bgStreamNormEnc);
                pass.dispatchWorkgroups(activeP, B, 1);
            }
            pass.end();
            dev.queue.submit([enc.finish()]);
        }

        const KLoop = this.numUntiedLoopStages;
        let actualEncLoops = maxEncL;
        const encActiveTrace = [];
        for (let l = 0; l < maxEncL; l++) {
            const uniL = this._buildUniformWords(B, { curLoop: l, encLoops: maxEncL, decLoops: maxDecL, isDecSide: false });
            dev.queue.writeBuffer(arena.uniBuf, 0, uniL);
            const enc = dev.createCommandEncoder();
            const pass = enc.beginComputePass();
            pass.setPipeline(arena.pipeEncLoop);
            pass.setBindGroup(0, l === 0 ? arena.bgEncStage1 : arena.bgEncLoops[Math.min(l - 1, KLoop - 1)]);
            pass.dispatchWorkgroups(tilesDs, tilesB, activeP);
            if (this.enableCrossStreamFwht) {
                pass.setPipeline(arena.pipeFwhtStreamMix);
                pass.setBindGroup(0, arena.bgFwhtEnc);
                pass.dispatchWorkgroups(fwhtWgX, B, 1);
            }
            if (this.enableInLoopStreamNorm) {
                pass.setPipeline(arena.pipeStreamStateNorm);
                pass.setBindGroup(0, arena.bgStreamNormEnc);
                pass.dispatchWorkgroups(activeP, B, 1);
            }
            pass.end();
            const checkEncHalt = useExactHalting && l >= 2 && l + 1 < maxEncL;
            if (checkEncHalt) {
                enc.copyBufferToBuffer(arena.loopConvBuf, 0, arena.loopConvReadBuf, 0, 32);
            }
            dev.queue.submit([enc.finish()]);

            if (checkEncHalt) {
                await arena.loopConvReadBuf.mapAsync(GPUMapMode.READ, 0, 32);
                const counts = new Uint32Array(arena.loopConvReadBuf.getMappedRange(0, 32).slice(0));
                arena.loopConvReadBuf.unmap();
                const activeStreams = counts[l] >>> 0;
                if (activeStreams === 0) {
                    actualEncLoops = l + 1;
                    for (let el = 0; el < actualEncLoops; el++) encActiveTrace.push(counts[el] >>> 0);
                    break;
                }
            }
        }

        // 2. Decoder Context Assembly + 16x16 GEMM Input Projection (+ 1-Shot W_cross * enc_top Pre-Projection when enabled!)
        {
            const uni0 = this._buildUniformWords(B, {
                curLoop: 0,
                encLoops: actualEncLoops,
                decLoops: maxDecL,
                isDecSide: true,
                normSlot0: this.enableInLoopStreamNorm,
                useFarField640: this.enableQuantizedFarField640 && !this.useLearnedFarFieldAttn && !this.enableLearnedGoldenCursor
            });
            dev.queue.writeBuffer(arena.uniBuf, 0, uni0);
            const enc = dev.createCommandEncoder();
            const pass = enc.beginComputePass();
            if (this.enableLearnedGoldenCursor) {
                pass.setPipeline(arena.pipeGoldenCursorRead);
                pass.setBindGroup(0, arena.bgDecGoldenCursorRead);
                this._dispatchWorkgroupCount(pass, B);
            } else {
                pass.setPipeline(arena.pipeAssembleCtx);
                pass.setBindGroup(0, arena.bgDecAssemble);
                this._dispatchWorkgroupCount(pass, B);

                if (this.useLearnedFarFieldAttn) {
                    pass.setPipeline(arena.pipeRouteFarField);
                    pass.setBindGroup(0, arena.bgDecRouteFarField);
                    this._dispatchWorkgroupCount(pass, B);
                }
            }

            pass.setPipeline(arena.pipeProjInGemm);
            pass.setBindGroup(0, arena.bgDecProjGemm);
            pass.dispatchWorkgroups(tilesActiveH, tilesB, 1);

            if (this.enableInLoopStreamNorm) {
                pass.setPipeline(arena.pipeStreamStateNorm);
                pass.setBindGroup(0, arena.bgStreamNormDec);
                pass.dispatchWorkgroups(activeP, B, 1);
            }

            if (this.preprojectCrossEnc) {
                pass.setPipeline(arena.pipePreprojCross);
                pass.setBindGroup(0, arena.bgPreprojCross);
                pass.dispatchWorkgroups(tilesDs, tilesB, activeP);
            }
            pass.end();
            dev.queue.submit([enc.finish()]);
        }

        let actualDecLoops = maxDecL;
        const decActiveTrace = [];
        for (let l = 0; l < maxDecL; l++) {
            const uniL = this._buildUniformWords(B, { curLoop: l, encLoops: actualEncLoops, decLoops: maxDecL, isDecSide: true });
            dev.queue.writeBuffer(arena.uniBuf, 0, uniL);
            const enc = dev.createCommandEncoder();
            const pass = enc.beginComputePass();
            const decStageIdx = Math.min(Math.max(0, l - 1), KLoop - 1);
            if (this.preprojectCrossEnc) {
                pass.setPipeline(arena.pipeDecLoopPreproj);
                pass.setBindGroup(0, l === 0 ? arena.bgDecStage1Preproj : arena.bgDecLoopPreprojs[decStageIdx]);
            } else {
                pass.setPipeline(arena.pipeDecLoop);
                pass.setBindGroup(0, l === 0 ? arena.bgDecStage1 : arena.bgDecLoops[decStageIdx]);
            }
            pass.dispatchWorkgroups(tilesDs, tilesB, activeP);
            if (this.enableCrossStreamFwht) {
                pass.setPipeline(arena.pipeFwhtStreamMix);
                pass.setBindGroup(0, arena.bgFwhtDec);
                pass.dispatchWorkgroups(fwhtWgX, B, 1);
            }
            if (this.enableInLoopStreamNorm) {
                pass.setPipeline(arena.pipeStreamStateNorm);
                pass.setBindGroup(0, arena.bgStreamNormDec);
                pass.dispatchWorkgroups(activeP, B, 1);
            }
            pass.end();
            const checkDecHalt = useExactHalting && (l >= 2 || l === maxDecL - 1);
            if (checkDecHalt) {
                enc.copyBufferToBuffer(arena.loopConvBuf, 0, arena.loopConvReadBuf, 0, 64);
            }
            dev.queue.submit([enc.finish()]);

            if (checkDecHalt) {
                await arena.loopConvReadBuf.mapAsync(GPUMapMode.READ, 0, 64);
                const counts = new Uint32Array(arena.loopConvReadBuf.getMappedRange(0, 64).slice(0));
                arena.loopConvReadBuf.unmap();
                if (encActiveTrace.length < actualEncLoops) {
                    encActiveTrace.length = 0;
                    for (let el = 0; el < actualEncLoops; el++) encActiveTrace.push(counts[el] >>> 0);
                }
                const activeStreams = counts[8 + l] >>> 0;
                if ((activeStreams === 0 && l + 1 < maxDecL) || l === maxDecL - 1) {
                    if (activeStreams === 0 && l + 1 < maxDecL) {
                        actualDecLoops = l + 1;
                    }
                    decActiveTrace.length = 0;
                    for (let dl = 0; dl < actualDecLoops; dl++) decActiveTrace.push(counts[8 + dl] >>> 0);
                    if (activeStreams === 0 && l + 1 < maxDecL) {
                        break;
                    }
                }
            }
        }

        this.lastActualEncLoops = actualEncLoops;
        this.lastActualDecLoops = actualDecLoops;
        this.loopHaltingStats.batchesMeasured++;
        this.loopHaltingStats.sumActualEncLoops += actualEncLoops;
        this.loopHaltingStats.sumActualDecLoops += actualDecLoops;
        if (actualEncLoops < maxEncL) this.loopHaltingStats.encEarlyHalts++;
        if (actualDecLoops < maxDecL) this.loopHaltingStats.decEarlyHalts++;
        if (encActiveTrace.length > 0) this.loopHaltingStats.lastEncActiveStreamsByLoop = encActiveTrace;
        if (decActiveTrace.length > 0) this.loopHaltingStats.lastDecActiveStreamsByLoop = decActiveTrace;

        // 3. 16x16 Fused 4-Band Target-Tile GEMM Synthesizer + In-Place L1 Norm + Pure-Neural 640d Tied-Codebook Readout
        const macroSlots = this.outputMacroSlots;
        const BOut = B * macroSlots;
        if (macroSlots === 1) {
            const uniTop = this._buildUniformWords(B, { curLoop: 0, encLoops: actualEncLoops, decLoops: actualDecLoops, macroSlots: 1 });
            dev.queue.writeBuffer(arena.uniBuf, 0, uniTop);
            const enc = dev.createCommandEncoder();
            const pass = enc.beginComputePass();
            pass.setPipeline(arena.pipeTileProj);
            pass.setBindGroup(0, arena.bgTileProj);
            pass.dispatchWorkgroups(tilesM, tilesB, 1);

            pass.setPipeline(arena.pipeTileNorm);
            pass.setBindGroup(0, arena.bgTileNorm);
            this._dispatchWorkgroupCount(pass, B);

            pass.setPipeline(arena.pipeReadout);
            pass.setBindGroup(0, arena.bgReadout);
            this._dispatchLayer2Grid(pass, B, this.numVocab);
            pass.end();
            dev.queue.submit([enc.finish()]);
        } else {
            const uniTile = this._buildUniformWords(B, { curLoop: 0, encLoops: actualEncLoops, decLoops: actualDecLoops, macroSlots });
            dev.queue.writeBuffer(arena.uniBuf, 0, uniTile);
            const enc1 = dev.createCommandEncoder();
            const pass1 = enc1.beginComputePass();
            pass1.setPipeline(arena.pipeTileProj);
            pass1.setBindGroup(0, arena.bgTileProj);
            pass1.dispatchWorkgroups(tilesM, tilesB, 1);
            pass1.end();
            dev.queue.submit([enc1.finish()]);

            const uniRead = this._buildUniformWords(BOut, { curLoop: 0, encLoops: actualEncLoops, decLoops: actualDecLoops, macroSlots });
            dev.queue.writeBuffer(arena.uniBuf, 0, uniRead);
            const enc2 = dev.createCommandEncoder();
            const pass2 = enc2.beginComputePass();
            pass2.setPipeline(arena.pipeTileNorm);
            pass2.setBindGroup(0, arena.bgTileNorm);
            this._dispatchWorkgroupCount(pass2, BOut);

            pass2.setPipeline(arena.pipeReadout);
            pass2.setBindGroup(0, arena.bgReadout);
            this._dispatchLayer2Grid(pass2, BOut, this.numVocab);
            pass2.end();
            dev.queue.submit([enc2.finish()]);
        }

        return {
            actualEncLoops,
            actualDecLoops,
            encActiveTrace,
            decActiveTrace
        };
    }

    /**
     * Zero-Atomic 16x16 Shared-SRAM Tiled End-to-End BPTT + GPU-Resident GHIL Teacher + Inter-Coder Seam Update!
     */
    _runEndToEndBackwardAndStepGPU(B, {
        encLoops = this.lastActualEncLoops,
        decLoops = this.lastActualDecLoops,
        lrCode = 120,
        lrLoop = 233,
        lrIn = 233,
        boltzmannStepQuantum = this.boltzmannStepQuantum,
        skipStep = false,
        codeMult = 1,
        tileProjMult = 1
    } = {}) {
        const arena = this._gpuArena;
        const dev = this.device;
        const H = this.hidDim;
        const M = this.tileCodeDim;
        const P = this.numStreams;
        const activeP = this.activeStreamsPerStep;
        const Ds = this.streamDim;
        const CtxD = this.encCtxDim; // 704 (or 1344 with dedicated FarField640)
        const tilesB = Math.max(1, Math.ceil(B / 16));
        const tilesH = Math.max(1, Math.ceil(H / 16));       // 1,280
        const tilesM = Math.max(1, Math.ceil(M / 16));       // 40
        const tilesCtx = Math.max(1, Math.ceil(CtxD / 16));  // 44
        const tilesDs = Math.max(1, Math.ceil(Ds / 16));     // 40
        const tilesDs32 = Math.max(1, Math.ceil(Ds / 32));   // 20 (32x32 2x2-blocked stream DW!)
        const tilesActiveH = activeP * tilesDs;
        const groupsActiveH256 = Math.max(1, Math.ceil((activeP * Ds) / 256));
        const fwhtP = activeP >= 128 ? 128 : activeP >= 64 ? 64 : activeP >= 32 ? 32 : activeP >= 16 ? 16 : activeP >= 8 ? 8 : 4;
        const fwhtWgX = Math.max(1, Math.ceil(Ds / Math.floor(128 / fwhtP)));
        const macroSlots = this.outputMacroSlots;
        const BOut = B * macroSlots;

        // 1. Live GPU GHIL Rival Teacher + 4-Bank Telemetry -> Tied Codebook Grad -> 16x16 Tile-Proj DX + Zero-Atomic 16x16 Tile-Proj DW!
        if (macroSlots === 1) {
            const uniTop = this._buildUniformWords(B, {
                curLoop: 0,
                encLoops,
                decLoops,
                lrCode,
                lrLoop,
                lrIn,
                recordTelemetry: true,
                macroSlots: 1,
                modeBits: ((encLoops & 15) << 4) | ((decLoops & 15) << 8) // rect_kind == 0 for W_tile_proj!
            });
            dev.queue.writeBuffer(arena.uniBuf, 0, uniTop);
            const enc = dev.createCommandEncoder();
            const pass = enc.beginComputePass();
            pass.setPipeline(arena.pipeRivals);
            pass.setBindGroup(0, arena.bgRivals);
            pass.dispatchWorkgroups(Math.max(1, Math.ceil(B / 128)));

            pass.setPipeline(arena.pipeBwdCodebook);
            pass.setBindGroup(0, arena.bgBwdCodebook);
            this._dispatch1D256(pass, B * M);

            pass.setPipeline(arena.pipeBwdTileProjDx);
            pass.setBindGroup(0, arena.bgBwdTileProjDx);
            pass.dispatchWorkgroups(tilesActiveH, tilesB, 1);

            pass.setPipeline(arena.pipeBwdRectDw);
            pass.setBindGroup(0, arena.bgBwdTileProjDw);
            pass.dispatchWorkgroups(tilesActiveH, tilesM, 1);
            pass.end();
            dev.queue.submit([enc.finish()]);
        } else {
            // 1A: Rivals + Gibbs Snow Codebook Gradient across all B_out = B_macro * macroSlots slots!
            const uniOut = this._buildUniformWords(BOut, {
                curLoop: 0,
                encLoops,
                decLoops,
                lrCode,
                lrLoop,
                lrIn,
                recordTelemetry: true,
                macroSlots
            });
            dev.queue.writeBuffer(arena.uniBuf, 0, uniOut);
            const enc1 = dev.createCommandEncoder();
            const pass1 = enc1.beginComputePass();
            pass1.setPipeline(arena.pipeRivals);
            pass1.setBindGroup(0, arena.bgRivals);
            pass1.dispatchWorkgroups(Math.max(1, Math.ceil(BOut / 128)));

            pass1.setPipeline(arena.pipeBwdCodebook);
            pass1.setBindGroup(0, arena.bgBwdCodebook);
            this._dispatch1D256(pass1, BOut * M);
            pass1.end();
            dev.queue.submit([enc1.finish()]);

            // 1B: 4-Band Walsh-Hadamard Folded 16x16 Tile-Proj DX GEMM + 16x16 Tiled DW across B_macro settles!
            const uniTileBwd = this._buildUniformWords(B, {
                curLoop: 0,
                encLoops,
                decLoops,
                lrCode,
                lrLoop,
                lrIn,
                macroSlots,
                modeBits: ((encLoops & 15) << 4) | ((decLoops & 15) << 8) // rect_kind == 0 for W_tile_proj!
            });
            dev.queue.writeBuffer(arena.uniBuf, 0, uniTileBwd);
            const enc2 = dev.createCommandEncoder();
            const pass2 = enc2.beginComputePass();
            pass2.setPipeline(arena.pipeBwdTileProjDx);
            pass2.setBindGroup(0, arena.bgBwdTileProjDx);
            pass2.dispatchWorkgroups(tilesActiveH, tilesB, 1);

            pass2.setPipeline(arena.pipeBwdRectDw);
            pass2.setBindGroup(0, arena.bgBwdTileProjDw);
            pass2.dispatchWorkgroups(tilesActiveH, tilesM, 1);
            pass2.end();
            dev.queue.submit([enc2.finish()]);
        }

        // 1G. Inter-Layer Co-Evolving Sampled GAIN Sweep (l = 1 .. min(encLoops, decLoops) - 1, 0 extra weights!)
        const midCount = this.enableInterLayerGain
            ? Math.max(0, Math.min(encLoops, decLoops, (arena.dZHatMidBufs ? arena.dZHatMidBufs.length : 0) + 1) - 1)
            : 0;
        if (midCount > 0) {
            for (let s = 1; s <= midCount; s++) {
                if (macroSlots === 1) {
                    const uniMid = this._buildUniformWords(B, {
                        curLoop: s,
                        encLoops: s,
                        decLoops: s,
                        lrCode,
                        lrLoop,
                        lrIn,
                        macroSlots: 1
                    });
                    dev.queue.writeBuffer(arena.uniBuf, 0, uniMid);
                    const encM = dev.createCommandEncoder();
                    const passM = encM.beginComputePass();
                    passM.setPipeline(arena.pipeTileProj);
                    passM.setBindGroup(0, arena.bgTileProjMid);
                    passM.dispatchWorkgroups(tilesM, tilesB, 1);

                    passM.setPipeline(arena.pipeTileNorm);
                    passM.setBindGroup(0, arena.bgTileNormMid);
                    this._dispatchWorkgroupCount(passM, B);

                    passM.setPipeline(arena.pipeInterLayerGain);
                    passM.setBindGroup(0, arena.bgInterLayerGains[s - 1]);
                    this._dispatchWorkgroupCount(passM, B);
                    passM.end();
                    dev.queue.submit([encM.finish()]);
                } else {
                    const uniMidTile = this._buildUniformWords(B, {
                        curLoop: s,
                        encLoops: s,
                        decLoops: s,
                        lrCode,
                        lrLoop,
                        lrIn,
                        macroSlots
                    });
                    dev.queue.writeBuffer(arena.uniBuf, 0, uniMidTile);
                    const encM1 = dev.createCommandEncoder();
                    const passM1 = encM1.beginComputePass();
                    passM1.setPipeline(arena.pipeTileProj);
                    passM1.setBindGroup(0, arena.bgTileProjMid);
                    passM1.dispatchWorkgroups(tilesM, tilesB, 1);
                    passM1.end();
                    dev.queue.submit([encM1.finish()]);

                    const uniMidOut = this._buildUniformWords(BOut, {
                        curLoop: s,
                        encLoops: s,
                        decLoops: s,
                        lrCode,
                        lrLoop,
                        lrIn,
                        macroSlots
                    });
                    dev.queue.writeBuffer(arena.uniBuf, 0, uniMidOut);
                    const encM2 = dev.createCommandEncoder();
                    const passM2 = encM2.beginComputePass();
                    passM2.setPipeline(arena.pipeTileNorm);
                    passM2.setBindGroup(0, arena.bgTileNormMid);
                    this._dispatchWorkgroupCount(passM2, BOut);

                    passM2.setPipeline(arena.pipeInterLayerGain);
                    passM2.setBindGroup(0, arena.bgInterLayerGains[s - 1]);
                    this._dispatchWorkgroupCount(passM2, BOut);
                    passM2.end();
                    dev.queue.submit([encM2.finish()]);
                }
            }
        }

        // 2. Unroll Decoder Backward (1-Matrix Self-Only + 1-Shot Cross BPTT when preprojectCrossEnc is enabled!)
        const KLoop = this.numUntiedLoopStages;
        let decErrInA = true;
        for (let l = decLoops - 1; l >= 0; l--) {
            const decStageIdx = Math.min(Math.max(0, l - 1), KLoop - 1);
            const injectMid = midCount > 0 && l < midCount;
            const uniL = this._buildUniformWords(B, {
                curLoop: l,
                encLoops,
                decLoops,
                lrCode,
                lrLoop,
                lrIn,
                isDecSide: true,
                doCross: !this.preprojectCrossEnc,
                isFirstRev: (l === decLoops - 1),
                accumMid: injectMid
            });
            dev.queue.writeBuffer(arena.uniBuf, 0, uniL);
            const enc = dev.createCommandEncoder();
            const pass = enc.beginComputePass();
            if (injectMid) {
                pass.setPipeline(arena.pipeBwdTileProjDx);
                pass.setBindGroup(0, decErrInA ? arena.bgBwdTileProjMidDecAs[l] : arena.bgBwdTileProjMidDecBs[l]);
                pass.dispatchWorkgroups(tilesActiveH, tilesB, 1);
            }
            if (this.enableCrossStreamFwht) {
                pass.setPipeline(arena.pipeBwdFwhtStreamMix);
                pass.setBindGroup(0, decErrInA ? arena.bgBwdFwhtDecA : arena.bgBwdFwhtDecB);
                pass.dispatchWorkgroups(fwhtWgX, tilesB, 1);
            }
            if (this.preprojectCrossEnc) {
                pass.setPipeline(arena.pipeBwdDecLoopPrepPreproj);
                const bgDecPrep = l === 0
                    ? (decErrInA ? arena.bgBwdDecStage1PrepPreprojA : arena.bgBwdDecStage1PrepPreprojB)
                    : (decErrInA ? arena.bgBwdDecLoopPrepPreprojAs[decStageIdx] : arena.bgBwdDecLoopPrepPreprojBs[decStageIdx]);
                pass.setBindGroup(0, bgDecPrep);
                pass.dispatchWorkgroups(groupsActiveH256, 1, 1);

                pass.setPipeline(arena.pipeBwdDecSelfDx);
                const bgDecDx = l === 0
                    ? (decErrInA ? arena.bgBwdDecStage1SelfDxAtoB : arena.bgBwdDecStage1SelfDxBtoA)
                    : (decErrInA ? arena.bgBwdDecLoopSelfDxAtoBs[decStageIdx] : arena.bgBwdDecLoopSelfDxBtoAs[decStageIdx]);
                pass.setBindGroup(0, bgDecDx);
                pass.dispatchWorkgroups(tilesDs, tilesB, activeP);
            } else {
                pass.setPipeline(arena.pipeBwdLoopPrep);
                const bgDecPrep = l === 0
                    ? (decErrInA ? arena.bgBwdDecStage1PrepA : arena.bgBwdDecStage1PrepB)
                    : (decErrInA ? arena.bgBwdDecLoopPrepAs[decStageIdx] : arena.bgBwdDecLoopPrepBs[decStageIdx]);
                pass.setBindGroup(0, bgDecPrep);
                pass.dispatchWorkgroups(groupsActiveH256, 1, 1);

                pass.setPipeline(arena.pipeBwdDecLoopDx);
                const bgDecDx = l === 0
                    ? (decErrInA ? arena.bgBwdDecStage1DxAtoB : arena.bgBwdDecStage1DxBtoA)
                    : (decErrInA ? arena.bgBwdDecLoopDxAtoBs[decStageIdx] : arena.bgBwdDecLoopDxBtoAs[decStageIdx]);
                pass.setBindGroup(0, bgDecDx);
                pass.dispatchWorkgroups(tilesDs, tilesB, activeP);
            }

            pass.setPipeline(arena.pipeBwdStreamDw);
            pass.setBindGroup(0, l === 0 ? arena.bgBwdDecStage1Dw : arena.bgBwdDecLoopDws[decStageIdx]);
            pass.dispatchWorkgroups(tilesDs32, tilesDs32, activeP);
            pass.end();
            dev.queue.submit([enc.finish()]);
            decErrInA = !decErrInA;
        }

        // 2B. 1-Shot Exact Pre-Projected W_cross^T DX + W_cross DW over sum_l d_delta[l]!
        if (this.preprojectCrossEnc) {
            const uniCrossOnce = this._buildUniformWords(B, {
                curLoop: encLoops,
                encLoops,
                decLoops,
                lrCode,
                lrLoop,
                lrIn,
                isDecSide: true,
                doCross: false
            });
            dev.queue.writeBuffer(arena.uniBuf, 0, uniCrossOnce);
            const enc = dev.createCommandEncoder();
            const pass = enc.beginComputePass();
            pass.setPipeline(arena.pipeBwdCrossDx);
            pass.setBindGroup(0, arena.bgBwdCrossOnceDx);
            pass.dispatchWorkgroups(tilesDs, tilesB, activeP);

            pass.setPipeline(arena.pipeBwdStreamDw);
            pass.setBindGroup(0, arena.bgBwdCrossOnceDw);
            pass.dispatchWorkgroups(tilesDs32, tilesDs32, activeP);
            pass.end();
            dev.queue.submit([enc.finish()]);
        }

        // 3. Decoder Input Projection (Zero-Contention Prep + Zero-Atomic 16x16 W_dec_in^T DX GEMM + 16x16 DW + C_tok Scatter / Learned Golden Cursor Adjoint!)
        {
            const uniDecIn = this._buildUniformWords(B, {
                lrCode,
                lrLoop,
                lrIn,
                isDecSide: true,
                useFarField640: false,
                modeBits: 1 // rect_kind == 1 for W_in [H x ctx_dim]!
            });
            dev.queue.writeBuffer(arena.uniBuf, 0, uniDecIn);
            const enc = dev.createCommandEncoder();
            const pass = enc.beginComputePass();
            pass.setPipeline(arena.pipeBwdProjInPrep);
            pass.setBindGroup(0, decErrInA ? arena.bgBwdDecInPrepA : arena.bgBwdDecInPrepB);
            pass.dispatchWorkgroups(groupsActiveH256, 1, 1);

            pass.setPipeline(arena.pipeBwdProjInDx);
            pass.setBindGroup(0, arena.bgBwdDecInDxGemm);
            pass.dispatchWorkgroups(tilesM, tilesB, 1);

            pass.setPipeline(arena.pipeBwdRectDw);
            pass.setBindGroup(0, arena.bgBwdDecInDw);
            pass.dispatchWorkgroups(tilesCtx, tilesActiveH, 1);

            if (this.enableLearnedGoldenCursor) {
                pass.setPipeline(arena.pipeBwdGoldenCursor);
                pass.setBindGroup(0, arena.bgBwdDecGoldenCursor);
                this._dispatchWorkgroupCount(pass, B);
            } else {
                pass.setPipeline(arena.pipeBwdInputCodebook);
                pass.setBindGroup(0, arena.bgBwdDecInputCodebook);
                this._dispatch1D256(pass, B * M);
            }
            pass.end();
            dev.queue.submit([enc.finish()]);

            if (this.enableLearnedGoldenCursor) {
                const uniDecWide = this._buildUniformWords(B, {
                    lrCode,
                    lrLoop,
                    lrIn,
                    isDecSide: true,
                    useFarField640: true
                });
                dev.queue.writeBuffer(arena.uniBuf, 0, uniDecWide);
                const encW = dev.createCommandEncoder();
                const passW = encW.beginComputePass();
                passW.setPipeline(arena.pipeBwdProjInDx);
                passW.setBindGroup(0, arena.bgBwdDecInDxGemm);
                passW.dispatchWorkgroups(tilesM, tilesB, 1);

                passW.setPipeline(arena.pipeBwdGoldenCursor);
                passW.setBindGroup(0, arena.bgBwdDecGoldenCursor);
                this._dispatchWorkgroupCount(passW, B);
                passW.end();
                dev.queue.submit([encW.finish()]);
            } else if (this.useLearnedFarFieldAttn) {
                const tilesFfDh = Math.max(1, Math.ceil(this.farFieldHeadDim / 16));
                const uniDecFF = this._buildUniformWords(B, {
                    lrCode,
                    lrLoop,
                    lrIn,
                    isDecSide: true,
                    useFarField640: true
                });
                dev.queue.writeBuffer(arena.uniBuf, 0, uniDecFF);
                const encFF = dev.createCommandEncoder();
                const passFF = encFF.beginComputePass();
                passFF.setPipeline(arena.pipeBwdProjInDx);
                passFF.setBindGroup(0, arena.bgBwdDecInDxGemm);
                passFF.dispatchWorkgroups(tilesM, tilesB, 1);

                passFF.setPipeline(arena.pipeBwdFarFieldSlot);
                passFF.setBindGroup(0, arena.bgBwdDecFarFieldSlot);
                this._dispatchWorkgroupCount(passFF, B);

                passFF.setPipeline(arena.pipeBwdFarFieldDw);
                passFF.setBindGroup(0, arena.bgBwdDecFarFieldDw);
                passFF.dispatchWorkgroups(tilesFfDh, tilesFfDh, this.farFieldHeads);
                passFF.end();
                dev.queue.submit([encFF.finish()]);
            }
        }

        // 4. Unroll Encoder Backward (Zero-Contention Prep + 16x16 DX GEMM + 32x32 2x2-Blocked Stream DW!)
        let encErrInA = true;
        for (let l = encLoops - 1; l >= 0; l--) {
            const encStageIdx = Math.min(Math.max(0, l - 1), KLoop - 1);
            const injectMid = midCount > 0 && l < midCount;
            const uniL = this._buildUniformWords(B, {
                curLoop: l,
                encLoops,
                decLoops,
                lrCode,
                lrLoop,
                lrIn,
                isDecSide: false,
                doCross: false,
                isFirstRev: (l === encLoops - 1),
                accumMid: injectMid
            });
            dev.queue.writeBuffer(arena.uniBuf, 0, uniL);
            const enc = dev.createCommandEncoder();
            const pass = enc.beginComputePass();
            if (injectMid) {
                pass.setPipeline(arena.pipeBwdTileProjDx);
                pass.setBindGroup(0, encErrInA ? arena.bgBwdTileProjMidEncAs[l] : arena.bgBwdTileProjMidEncBs[l]);
                pass.dispatchWorkgroups(tilesActiveH, tilesB, 1);
            }
            if (this.enableCrossStreamFwht) {
                pass.setPipeline(arena.pipeBwdFwhtStreamMix);
                pass.setBindGroup(0, encErrInA ? arena.bgBwdFwhtEncA : arena.bgBwdFwhtEncB);
                pass.dispatchWorkgroups(fwhtWgX, tilesB, 1);
            }
            pass.setPipeline(arena.pipeBwdLoopPrep);
            const bgEncPrep = l === 0
                ? (encErrInA ? arena.bgBwdEncStage1PrepA : arena.bgBwdEncStage1PrepB)
                : (encErrInA ? arena.bgBwdEncLoopPrepAs[encStageIdx] : arena.bgBwdEncLoopPrepBs[encStageIdx]);
            pass.setBindGroup(0, bgEncPrep);
            pass.dispatchWorkgroups(groupsActiveH256, 1, 1);

            pass.setPipeline(arena.pipeBwdEncLoopDx);
            const bgEncDx = l === 0
                ? (encErrInA ? arena.bgBwdEncStage1DxAtoB : arena.bgBwdEncStage1DxBtoA)
                : (encErrInA ? arena.bgBwdEncLoopDxAtoBs[encStageIdx] : arena.bgBwdEncLoopDxBtoAs[encStageIdx]);
            pass.setBindGroup(0, bgEncDx);
            pass.dispatchWorkgroups(tilesDs, tilesB, activeP);

            pass.setPipeline(arena.pipeBwdStreamDw);
            pass.setBindGroup(0, l === 0 ? arena.bgBwdEncStage1Dw : arena.bgBwdEncLoopDws[encStageIdx]);
            pass.dispatchWorkgroups(tilesDs32, tilesDs32, activeP);
            pass.end();
            dev.queue.submit([enc.finish()]);
            encErrInA = !encErrInA;
        }

        // 5. Encoder Input Projection (Zero-Contention Prep + Zero-Atomic 16x16 W_enc_in^T DX GEMM + 16x16 DW + C_src Scatter / Learned Golden Cursor Adjoint!)
        {
            const uniEncIn = this._buildUniformWords(B, {
                lrCode,
                lrLoop,
                lrIn,
                isDecSide: false,
                useFarField640: false,
                modeBits: 1 // rect_kind == 1 for W_enc_in [H x ctx_dim]!
            });
            dev.queue.writeBuffer(arena.uniBuf, 0, uniEncIn);
            const enc = dev.createCommandEncoder();
            const pass = enc.beginComputePass();
            pass.setPipeline(arena.pipeBwdProjInPrep);
            pass.setBindGroup(0, encErrInA ? arena.bgBwdEncInPrepA : arena.bgBwdEncInPrepB);
            pass.dispatchWorkgroups(groupsActiveH256, 1, 1);

            pass.setPipeline(arena.pipeBwdProjInDx);
            pass.setBindGroup(0, arena.bgBwdEncInDxGemm);
            pass.dispatchWorkgroups(tilesM, tilesB, 1);

            pass.setPipeline(arena.pipeBwdRectDw);
            pass.setBindGroup(0, arena.bgBwdEncInDw);
            pass.dispatchWorkgroups(tilesCtx, tilesActiveH, 1);

            if (this.enableLearnedGoldenCursor) {
                pass.setPipeline(arena.pipeBwdGoldenCursor);
                pass.setBindGroup(0, arena.bgBwdEncGoldenCursor);
                this._dispatchWorkgroupCount(pass, B);
            } else {
                pass.setPipeline(arena.pipeBwdInputCodebook);
                pass.setBindGroup(0, arena.bgBwdEncInputCodebook);
                this._dispatch1D256(pass, B * M);

                pass.setPipeline(arena.pipeBwdSeam);
                pass.setBindGroup(0, arena.bgBwdSeam);
                pass.dispatchWorkgroups(Math.max(1, Math.ceil(B / 128)));
            }
            pass.end();
            dev.queue.submit([enc.finish()]);

            if (this.enableLearnedGoldenCursor) {
                const uniEncWide = this._buildUniformWords(B, {
                    lrCode,
                    lrLoop,
                    lrIn,
                    isDecSide: false,
                    useFarField640: true
                });
                dev.queue.writeBuffer(arena.uniBuf, 0, uniEncWide);
                const encW = dev.createCommandEncoder();
                const passW = encW.beginComputePass();
                passW.setPipeline(arena.pipeBwdProjInDx);
                passW.setBindGroup(0, arena.bgBwdEncInDxGemm);
                passW.dispatchWorkgroups(tilesM, tilesB, 1);

                passW.setPipeline(arena.pipeBwdGoldenCursor);
                passW.setBindGroup(0, arena.bgBwdEncGoldenCursor);
                this._dispatchWorkgroupCount(passW, B);
                passW.end();
                dev.queue.submit([encW.finish()]);
            } else if (this.useLearnedFarFieldAttn) {
                const tilesFfDh = Math.max(1, Math.ceil(this.farFieldHeadDim / 16));
                const uniEncFF = this._buildUniformWords(B, {
                    lrCode,
                    lrLoop,
                    lrIn,
                    isDecSide: false,
                    useFarField640: true
                });
                dev.queue.writeBuffer(arena.uniBuf, 0, uniEncFF);
                const encFF = dev.createCommandEncoder();
                const passFF = encFF.beginComputePass();
                passFF.setPipeline(arena.pipeBwdProjInDx);
                passFF.setBindGroup(0, arena.bgBwdEncInDxGemm);
                passFF.dispatchWorkgroups(tilesM, tilesB, 1);

                passFF.setPipeline(arena.pipeBwdFarFieldSlot);
                passFF.setBindGroup(0, arena.bgBwdEncFarFieldSlot);
                this._dispatchWorkgroupCount(passFF, B);

                passFF.setPipeline(arena.pipeBwdFarFieldDw);
                passFF.setBindGroup(0, arena.bgBwdEncFarFieldDw);
                passFF.dispatchWorkgroups(tilesFfDh, tilesFfDh, this.farFieldHeads);
                passFF.end();
                dev.queue.submit([encFF.finish()]);
            }
        }

        // 6. Apply Zero-Drift Euclidean Remainder + UGloat16 G-Harmonic Decay Updates Across ALL Weight Tensors & Bias Vectors!
        // Decoupled Step Quantum Invariant: linear Boltzmann readout W_tile_proj (mode 3) & codebooks (mode 0) use boltzmannStepQuantum (e.g. +-3),
        // while recurrent Banach loops (mode 1) and recurrent inputs W_in (mode 2) remain strictly clamped to +-1!
        const stageTailDecLoops = Math.max(1, decLoops - KLoop);
        const stageTailEncLoops = Math.max(1, encLoops - KLoop);
        const bStepQ = Math.max(1, Math.min(8, boltzmannStepQuantum | 0));
        const resolveLoopMult = (side, mode) => {
            if (side === 'tile_proj') return Math.max(1, Math.min(15, tileProjMult | 0));
            if (side === 'seam' || side === 'untied_stage' || side === 'fwht') return 1;
            if (mode === 0) return Math.max(1, Math.min(15, (side === 'src_code' ? 2 : 1) * (codeMult | 0)));
            if (mode === 2) return 2;
            if (side === 'dec_cross_all') return Math.max(1, decLoops);
            if (side === 'dec_loop') return stageTailDecLoops;
            if (side === 'enc_loop') return stageTailEncLoops;
            return 1;
        };
        if (skipStep) return;
        for (const job of arena.stepWeightJobs) {
            if (job.encStageIdx >= 0 && encLoops < job.encStageIdx + 2) continue;
            if (job.decStageIdx >= 0 && decLoops < job.decStageIdx + 2) continue;
            const loopMult = resolveLoopMult(job.loopSide, job.mode);
            const qBits = (job.mode === 0 || job.mode === 3) ? bStepQ : 1;
            const modeBits = ((qBits & 15) << 8) | ((Math.max(1, loopMult) & 15) << 4) | (job.mode & 3);
            const uniStep = this._buildUniformWords(B, { lrCode, lrLoop, lrIn, modeBits });
            dev.queue.writeBuffer(arena.uniBuf, 0, uniStep);
            const enc = dev.createCommandEncoder();
            const pass = enc.beginComputePass();
            pass.setPipeline(arena.pipeStepWeights);
            pass.setBindGroup(0, job.bg);
            this._dispatch1D256(pass, job.pairs);
            pass.end();
            dev.queue.submit([enc.finish()]);
        }
        for (const job of arena.stepBiasJobs) {
            if (job.encStageIdx >= 0 && encLoops < job.encStageIdx + 2) continue;
            if (job.decStageIdx >= 0 && decLoops < job.decStageIdx + 2) continue;
            const loopMult = resolveLoopMult(job.loopSide, job.mode);
            const qBits = job.mode === 0 ? bStepQ : 1;
            const modeBits = ((qBits & 15) << 8) | ((Math.max(1, loopMult) & 15) << 4) | (job.mode & 3);
            const uniStep = this._buildUniformWords(B, { lrCode, lrLoop, lrIn, modeBits });
            dev.queue.writeBuffer(arena.uniBuf, 0, uniStep);
            const enc = dev.createCommandEncoder();
            const pass = enc.beginComputePass();
            pass.setPipeline(arena.pipeStepBiases);
            pass.setBindGroup(0, job.bg);
            this._dispatch1D256(pass, job.len);
            pass.end();
            dev.queue.submit([enc.finish()]);
        }
        if (this.enableLearnedGoldenCursor) {
            const uniCurEnc = this._buildUniformWords(B, { lrCode, lrLoop, lrIn, isDecSide: false });
            dev.queue.writeBuffer(arena.uniBuf, 0, uniCurEnc);
            const encE = dev.createCommandEncoder();
            const passE = encE.beginComputePass();
            passE.setPipeline(arena.pipeStepCursorParams);
            passE.setBindGroup(0, arena.bgStepEncCursorParams);
            this._dispatch1D256(passE, arena.cursorParamLen);
            passE.end();
            dev.queue.submit([encE.finish()]);

            const uniCurDec = this._buildUniformWords(B, { lrCode, lrLoop, lrIn, isDecSide: true });
            dev.queue.writeBuffer(arena.uniBuf, 0, uniCurDec);
            const encD = dev.createCommandEncoder();
            const passD = encD.beginComputePass();
            passD.setPipeline(arena.pipeStepCursorParams);
            passD.setBindGroup(0, arena.bgStepDecCursorParams);
            this._dispatch1D256(passD, arena.cursorParamLen);
            passD.end();
            dev.queue.submit([encD.finish()]);
        }
    }

    /**
     * Read back per-layer sampled GAIN telemetry from the most recent backward step:
     * returns mean Layer-to-Layer GAIN delta_G_1/2/3 and intermediate sampled Top-1 at L1/L2/L3.
     */
    async readInterLayerGainStatsGPU(BOut) {
        const arena = this._gpuArena;
        if (!this.enableInterLayerGain || !arena || !arena.prevMarginBuf || !arena.gainStatsReadBuf) return null;
        const cnt = Math.max(1, Math.min(arena.computeBatchCap, BOut | 0));
        const byteLen = cnt * 8 * 4;
        const enc = this.device.createCommandEncoder();
        enc.copyBufferToBuffer(arena.prevMarginBuf, 0, arena.gainStatsReadBuf, 0, byteLen);
        this.device.queue.submit([enc.finish()]);
        await arena.gainStatsReadBuf.mapAsync(GPUMapMode.READ, 0, byteLen);
        const raw = new Int32Array(arena.gainStatsReadBuf.getMappedRange(0, byteLen).slice(0));
        arena.gainStatsReadBuf.unmap();
        let valid = 0;
        let g1 = 0, g2 = 0, g3 = 0, t1 = 0, t2 = 0, t3 = 0, mLast = 0;
        for (let b = 0; b < cnt; b++) {
            const off = b * 8;
            if (raw[off + 7] !== 1) continue;
            valid++;
            mLast += raw[off];
            g1 += raw[off + 1];
            g2 += raw[off + 2];
            g3 += raw[off + 3];
            t1 += raw[off + 4];
            t2 += raw[off + 5];
            t3 += raw[off + 6];
        }
        const d = Math.max(1, valid);
        return {
            validSlots: valid,
            meanMarginLast: +(mLast / d).toFixed(2),
            meanGainL1: +(g1 / d).toFixed(2),
            meanGainL2: +(g2 / d).toFixed(2),
            meanGainL3: +(g3 / d).toFixed(2),
            midTop1L1Pct: +((t1 / d) * 100).toFixed(2),
            midTop1L2Pct: +((t2 / d) * 100).toFixed(2),
            midTop1L3Pct: +((t3 / d) * 100).toFixed(2)
        };
    }

    /**
     * Read back GPU-learned Golden Cursor shifts (in tokens) and learned Fibonacci span lengths R_h (in tokens)
     * across all 16 Encoder & 16 Decoder heads (8 Near + 8 Wide).
     */
    async readLearnedGoldenCursorStatsGPU() {
        const arena = this._gpuArena;
        if (!this.enableLearnedGoldenCursor || !arena || !arena.encCursorParamsBuf || !arena.decCursorParamsBuf) return null;
        const len = arena.cursorParamLen;
        const bytes = len * 4;
        const enc = this.device.createCommandEncoder();
        enc.copyBufferToBuffer(arena.encCursorParamsBuf, 0, arena.encCursorParamsReadBuf, 0, bytes);
        enc.copyBufferToBuffer(arena.decCursorParamsBuf, 0, arena.decCursorParamsReadBuf, 0, bytes);
        this.device.queue.submit([enc.finish()]);
        await Promise.all([
            arena.encCursorParamsReadBuf.mapAsync(GPUMapMode.READ, 0, bytes),
            arena.decCursorParamsReadBuf.mapAsync(GPUMapMode.READ, 0, bytes)
        ]);
        const encP = new Int32Array(arena.encCursorParamsReadBuf.getMappedRange(0, bytes).slice(0));
        const decP = new Int32Array(arena.decCursorParamsReadBuf.getMappedRange(0, bytes).slice(0));
        arena.encCursorParamsReadBuf.unmap();
        arena.decCursorParamsReadBuf.unmap();

        const maxSeq = this.maxGoldenSeqLen;
        const spanTokensNear = (raw) => {
            const r = Math.max(0, Math.min(512, raw | 0));
            let sp = 256;
            if (r <= 128) sp = 256 + r * 2;
            else if (r <= 256) sp = 512 + (r - 128) * 4;
            else if (r <= 384) sp = 1024 + (r - 256) * 8;
            else sp = 2048 + (r - 384) * 16;
            return +(sp / 256).toFixed(2);
        };
        const spanTokensWide = (raw) => {
            const r = Math.max(0, Math.min(1024, raw | 0));
            let sp = 768;
            if (r <= 256) sp = 768 + r * 8;
            else if (r <= 512) sp = 2816 + (r - 256) * 21;
            else if (r <= 768) sp = 8192 + (r - 512) * 34;
            else sp = 16896 + (r - 768) * 78;
            return +(((Math.max(768, Math.trunc((sp * maxSeq) / 144))) / 256)).toFixed(2);
        };
        const summarizeSide = (arr) => {
            const dh = this.tileCodeDim >> 4;
            const wHalf = dh * 24;
            const bPosOff = wHalf * 2;
            const bLenOff = bPosOff + 24;
            let wPosL1 = 0;
            let wLenL1 = 0;
            for (let i = 0; i < wHalf; i++) {
                wPosL1 += Math.abs(arr[i]);
                wLenL1 += Math.abs(arr[wHalf + i]);
            }
            const shiftsTok = [];
            const spansTok = [];
            for (let h = 0; h < 24; h++) {
                shiftsTok.push(+((arr[bPosOff + h] / 16)).toFixed(2));
                spansTok.push(h < 16 ? spanTokensNear(arr[bLenOff + h]) : spanTokensWide(arr[bLenOff + h]));
            }
            const mean = (xs) => +(xs.reduce((a, b) => a + b, 0) / Math.max(1, xs.length)).toFixed(2);
            return {
                wPosMeanAbs: +(wPosL1 / Math.max(1, wHalf)).toFixed(3),
                wLenMeanAbs: +(wLenL1 / Math.max(1, wHalf)).toFixed(3),
                nearShiftsTok: shiftsTok.slice(0, 16),
                wideShiftsTok: shiftsTok.slice(16, 24),
                nearSpansTok: spansTok.slice(0, 16),
                wideSpansTok: spansTok.slice(16, 24),
                meanNearSpanTok: mean(spansTok.slice(0, 16)),
                meanWideSpanTok: mean(spansTok.slice(16, 24)),
                maxSpanTok: Math.max(...spansTok)
            };
        };
        return {
            maxGoldenSeqLen: this.maxGoldenSeqLen,
            enc: summarizeSide(encP),
            dec: summarizeSide(decP)
        };
    }

    /**
     * Builds the 2-word GPU Step Syntax State (st0, st1) feeding all 4 GPU GHIL Feature Banks:
     *   - Bank 0 (prev_morph4 x cand_morph4)
     *   - Bank 1 (src_focal_state4 x cand_morph4)
     *   - Bank 2 (span_clause_state4 x cand_delim_stutter_leak4)
     *   - Bank 3 (prev2_prev1_coarse4 x cand_aba_role4)
     */
    _packStepSyntaxStateWords(focalTile, openContentCount, prevTgtId, prev2TgtId, activeQuoteSpanId, activeParenSpanId) {
        const vInfo = this.vocabSyntaxU32;
        const p1Info = (vInfo && prevTgtId >= 0 && prevTgtId < vInfo.length) ? vInfo[prevTgtId] : 0;
        const p2Info = (vInfo && prev2TgtId >= 0 && prev2TgtId < vInfo.length) ? vInfo[prev2TgtId] : 0;
        const prevMorph4 = (p1Info >>> 12) & 15;
        const prev2Morph4 = (p2Info >>> 12) & 15;
        const prevRole = p1Info & 7;

        let bank1Ctx = 0;
        if (!focalTile || openContentCount <= 0) {
            bank1Ctx = 0;
        } else if (focalTile.isNum) {
            bank1Ctx = 1;
        } else if (focalTile.isEntityCopy) {
            bank1Ctx = 2;
        } else if (focalTile.isStructuralBracket) {
            bank1Ctx = 3;
        } else if (/^[.!?]+$/.test(focalTile.rawAtom || '')) {
            bank1Ctx = 4;
        } else if (/^[^\p{L}\p{N}]+$/u.test(focalTile.rawAtom || '')) {
            bank1Ctx = 5;
        } else {
            const sRole = Math.max(1, Math.min(5, focalTile.srcRole || 1));
            bank1Ctx = openContentCount > 1 ? (5 + sRole) : (11 + Math.min(4, sRole));
        }

        const curSpanOpen = (activeQuoteSpanId > 0 || activeParenSpanId > 0) ? 1 : 0;
        const focalQ = focalTile?.quoteSpanId || 0;
        const focalP = focalTile?.parenSpanId || 0;
        const needsBracketTrans = (focalQ !== activeQuoteSpanId || focalP !== activeParenSpanId) ? 1 : 0;
        const multiOpen = openContentCount > 1 ? 1 : 0;
        const prevIsFuncOrDet = (prevRole === 3 || prevRole === 4 || ((p1Info >>> 7) & 1) === 1) ? 1 : 0;
        const bank2Ctx = curSpanOpen | (needsBracketTrans << 1) | (multiOpen << 2) | (prevIsFuncOrDet << 3);

        const bank3Ctx = ((prev2Morph4 & 3) << 2) | (prevMorph4 & 3);
        const openClamp15 = Math.max(0, Math.min(15, openContentCount | 0));

        const st0 = (
            (bank1Ctx & 15) |
            ((bank2Ctx & 15) << 4) |
            ((bank3Ctx & 15) << 8) |
            ((prevMorph4 & 15) << 12) |
            ((openClamp15 & 15) << 16)
        ) >>> 0;
        const st1 = (
            (Math.max(0, prevTgtId | 0) & 0xffff) |
            ((Math.max(0, prev2TgtId | 0) & 0xffff) << 16)
        ) >>> 0;
        return [st0, st1];
    }

    /**
     * Unblinded 16-Slot Raw French Source Window + Dual-Mode Causal / Pass-2 Draft-Lookahead Decoder Window Writer!
     */
    _writeStepEncoderDecoderToFlat(
        encodedSrc,
        tgtHistory4,
        stepIdx,
        coveredMask,
        outSrcWinIds,
        srcWinOffset,
        outEncMetaFlat,
        encMetaOffset,
        outDecWinIds,
        decWinOffset,
        outDecMetaFlat,
        decMetaOffset,
        outStepSyntaxU32 = null,
        stepSyntaxOffset = 0,
        activeQuoteSpanId = 0,
        activeParenSpanId = 0,
        draftRightContext2 = null,
        fullTgtPrefixIds = null,
        fullTgtPrefixLen = 0,
        outEncFarFieldIds = null,
        encFarFieldOffset = 0,
        outDecFarFieldIds = null,
        decFarFieldOffset = 0
    ) {
        const srcTiles = encodedSrc.sourceTiles;
        const Lf = srcTiles.length;
        const SrcWSlots = this.srcWinSlots; // 16
        const DecWSlots = this.decWinSlots; // 6
        const MetaD = this.metaDim;
        const prevTgtId = tgtHistory4[0];
        const prev2Id = tgtHistory4[1];
        const prev3Id = tgtHistory4[2];
        const prev4Id = tgtHistory4[3];

        const openTiles = [];
        const morphAffixTiles = [];
        let coldWipedCount = 0;
        let firstUncoveredPos = -1;
        for (let i = 0; i < Lf; i++) {
            const st = srcTiles[i];
            if (st.isFissionAffix) {
                coldWipedCount++;
                morphAffixTiles.push(st);
            } else if (!st.openCoveragePort || coveredMask[i] === 1) {
                coldWipedCount++;
            } else {
                if (firstUncoveredPos < 0) firstUncoveredPos = i;
                openTiles.push({
                    pos: i,
                    rawAtom: st.rawAtom,
                    srcId: st.srcId,
                    srcRole: st.srcRole || 0,
                    inversionPropensityNib: st.inversionPropensityNib || 0,
                    isStructuralBracket: Boolean(st.isStructuralBracket),
                    isNum: st.isNum,
                    isEntityCopy: Boolean(st.isEntityCopy),
                    quoteSpanId: st.quoteSpanId || 0,
                    parenSpanId: st.parenSpanId || 0,
                    clauseId: st.clauseId || 0,
                    zeroShotAffinities: st.zeroShotAffinities || null,
                    baseLanes16: st.packet.tiles[0].lanes16,
                    allStrataTiles: st.packet.tiles,
                    activeManifoldDim: st.packet.activeManifoldDim || 21,
                    hadIdkPromotion: Boolean(st.packet.hadIdkPromotion)
                });
            }
        }

        const expectedSrcCenter = Lf > 0 ? Math.min(Lf - 1, Math.round((stepIdx * Lf) / Math.max(1, Lf + 1))) : 0;
        const fwdFromPrev = this.tokenizer.tgtBigramAffinities.get(prevTgtId);
        const synCtrl = this.tokenizer.syntaxIrController;
        let focalTile = null;
        let focalOpenIdx = -1;
        let bestFocalScore = -999999;
        if (this.enableLearnedGoldenCursor) {
            const purePos = Lf > 0 ? Math.min(Lf - 1, Math.max(0, stepIdx | 0)) : 0;
            for (let m = 0; m < openTiles.length; m++) {
                if (openTiles[m].pos >= purePos) {
                    focalTile = openTiles[m];
                    focalOpenIdx = m;
                    break;
                }
            }
            if (!focalTile && openTiles.length > 0) {
                focalOpenIdx = openTiles.length - 1;
                focalTile = openTiles[focalOpenIdx];
            }
        } else {
            for (let m = 0; m < openTiles.length; m++) {
                const ot = openTiles[m];
                const distPenalty = Math.abs(ot.pos - expectedSrcCenter) * 8;
                const spanContBonus =
                    (activeQuoteSpanId > 0 && ot.quoteSpanId === activeQuoteSpanId ? 42 : 0) +
                    (activeParenSpanId > 0 && ot.parenSpanId === activeParenSpanId ? 34 : 0);
                // GHIL Precedence Race Hint on raw un-swapped French [open Head_Noun, open Post_Modifier]:
                let ghilPrecedenceBonus = 0;
                if (m > 0 && openTiles[m - 1].pos === ot.pos - 1) {
                    const prevOt = openTiles[m - 1];
                    if (prevOt.srcRole === 1 && ot.srcRole === 2 && prevOt.quoteSpanId === ot.quoteSpanId) {
                        const drive = synCtrl.evalPrecedenceRaceCircuit(1, 2, ot.inversionPropensityNib || 0);
                        if (drive >= 8) ghilPrecedenceBonus = drive * 2;
                    }
                }
                let gramBonus = 0;
                if (fwdFromPrev) {
                    const affs = ot.zeroShotAffinities || this.tokenizer.srcToTgtAffinities.get(ot.srcId);
                    if (affs && affs.length > 0) {
                        gramBonus = (fwdFromPrev.get(affs[0].tgtId) || 0) * 2;
                    }
                }
                const sc = gramBonus + spanContBonus + ghilPrecedenceBonus - distPenalty;
                if (sc > bestFocalScore) {
                    bestFocalScore = sc;
                    focalTile = ot;
                    focalOpenIdx = m;
                }
            }
        }
        const nextOpenTile = (focalOpenIdx >= 0 && focalOpenIdx + 1 < openTiles.length)
            ? openTiles[focalOpenIdx + 1]
            : null;
        const focalCenterPos = focalTile ? focalTile.pos : (firstUncoveredPos >= 0 ? firstUncoveredPos : expectedSrcCenter);

        for (let j = 0; j < SrcWSlots; j++) outSrcWinIds[srcWinOffset + j] = -1;
        for (let j = 0; j < DecWSlots; j++) outDecWinIds[decWinOffset + j] = -1;
        for (let j = 0; j < MetaD; j++) {
            outEncMetaFlat[encMetaOffset + j] = 0;
            outDecMetaFlat[decMetaOffset + j] = 0;
        }

        // --- UNBLINDED 16-SLOT RAW FRENCH SOURCE WINDOW AROUND UNCOVERED FRONTIER ---
        // Center 16 contiguous raw French tiles around focalCenterPos (with 3-tile left context + 12-tile right horizon,
        // clamped cleanly to [0 .. Lf - 1]) so covered context AND open post-modifiers are 100% visible on GPU!
        const winStart = Math.max(0, Math.min(Math.max(0, Lf - SrcWSlots), focalCenterPos - 3));
        const winEnd = Math.min(Lf, winStart + SrcWSlots);
        const slotToRawPos = new Int16Array(SrcWSlots).fill(-1);
        for (let pIdx = winStart; pIdx < winEnd; pIdx++) {
            const s = pIdx - winStart;
            const tile = srcTiles[pIdx];
            const isOpen = (coveredMask[pIdx] === 0 && tile.openCoveragePort && !tile.isFissionAffix) ? 1 : 0;
            const roleS = (tile.srcRole ?? synCtrl.srcRoleTable[tile.srcId] ?? 0) & 7;
            const relClamped = Math.max(0, Math.min(31, (pIdx - focalCenterPos) + 16));
            const spanMatch =
                ((activeQuoteSpanId === 0 || tile.quoteSpanId === activeQuoteSpanId) &&
                 (activeParenSpanId === 0 || tile.parenSpanId === activeParenSpanId)) ? 1 : 0;
            const invNib = Math.max(0, Math.min(7, tile.inversionPropensityNib || 0));
            const srcId15 = Math.max(0, Math.min(32767, tile.srcId | 0));
            const packedDesc = (
                srcId15 |
                (isOpen << 15) |
                (roleS << 16) |
                (relClamped << 19) |
                (spanMatch << 24) |
                (invNib << 25)
            ) | 0;
            outSrcWinIds[srcWinOffset + s] = packedDesc;
            slotToRawPos[s] = pIdx;
            if (s < 10) {
                outEncMetaFlat[encMetaOffset + 32 + s] = (isOpen ? 28 : -18) + (roleS * 8 - 16);
            }
        }

        // Encoder Metadata [0..15]: Variable-Height Hot Strata + Fission Affix Residual (normalized to [-64, 64]!)
        let hotFocusLoad = 0;
        if (focalTile && focalTile.allStrataTiles && focalTile.allStrataTiles.length > 1) {
            const numStrata = focalTile.allStrataTiles.length;
            hotFocusLoad += (numStrata - 1) * 13 + (focalTile.hadIdkPromotion ? 21 : 0);
            for (let sIdx = 1; sIdx < numStrata; sIdx++) {
                const stLanes = focalTile.allStrataTiles[sIdx].lanes16;
                const gain = sIdx >= 3 ? 13 : 8;
                for (let j = 0; j < 16; j++) {
                    const rotJ = (j + sIdx * 5) & 15;
                    const centered16 = ((stLanes[j] | 0) - 32768) >> 9;
                    outEncMetaFlat[encMetaOffset + rotJ] = Math.max(-64, Math.min(64, outEncMetaFlat[encMetaOffset + rotJ] + Math.trunc((centered16 * gain) / 13)));
                }
            }
        }
        for (const mt of morphAffixTiles) {
            const mLanes = mt.packet?.tiles?.[0]?.lanes16;
            if (mLanes && Math.abs(mt.pos - focalCenterPos) <= 2) {
                for (let j = 0; j < 16; j++) {
                    const centered16 = ((mLanes[j] | 0) - 32768) >> 9;
                    outEncMetaFlat[encMetaOffset + j] = Math.max(-64, Math.min(64, outEncMetaFlat[encMetaOffset + j] + Math.trunc(centered16 / 3)));
                }
            }
        }

        // Encoder Metadata [16..31]: Open-Pool Uncovered Summary + Right-Frontier Cross-Lingual Anchor
        let nextRightAnchorTgtId = SEQ_SPECIAL_IDS.EOS;
        for (let m = 0; m < openTiles.length; m++) {
            const ot = openTiles[m];
            const isHot = ot.activeManifoldDim >= 144 || ot.hadIdkPromotion;
            const sheetGain = isHot ? 18 : ((m & 1) === 0 ? 13 : 8);
            if (ot.baseLanes16) {
                for (let j = 0; j < 16; j++) {
                    const centeredBase = ((ot.baseLanes16[j] | 0) - 32768) >> 9;
                    outEncMetaFlat[encMetaOffset + 16 + j] = Math.max(
                        -64,
                        Math.min(64, outEncMetaFlat[encMetaOffset + 16 + j] + Math.trunc(Math.imul(centeredBase, sheetGain) / Math.max(1, openTiles.length * 4)))
                    );
                }
            }
            if (nextRightAnchorTgtId === SEQ_SPECIAL_IDS.EOS && ot.pos > focalCenterPos) {
                if (ot.isNum) nextRightAnchorTgtId = SEQ_SPECIAL_IDS.NUM_COPY;
                else if (ot.isEntityCopy) nextRightAnchorTgtId = SEQ_SPECIAL_IDS.ENTITY_COPY;
                else {
                    const aff = ot.zeroShotAffinities || this.tokenizer.srcToTgtAffinities.get(ot.srcId);
                    if (aff && aff.length > 0 && aff[0].gainI32 >= 28) nextRightAnchorTgtId = aff[0].tgtId;
                }
            }
        }

        // Stage 3B: Infinite-Horizon Global Source Sentence 16-Bin Pure-Integer Walsh Waveform!
        // Gives out-of-window source tokens (pos < winStart || pos >= winEnd) 3x spectral weight so long sentences never clip at 16 tiles.
        if (this.enableGlobalSentenceHorizon && Lf > 0) {
            const srcWave = new Int32Array(16);
            let totalSrcW = 0;
            for (let pIdx = 0; pIdx < Lf; pIdx++) {
                const tile = srcTiles[pIdx];
                const outOfWin = (pIdx < winStart || pIdx >= winEnd);
                const w = outOfWin ? 3 : 1;
                totalSrcW += w;
                const phase = (pIdx + (coveredMask[pIdx] ? 16 : 0)) & 31;
                const lanes = tile.packet?.tiles?.[0]?.lanes16;
                const sid = tile.srcId | 0;
                const hSid = Math.imul(sid ^ 0x9e3779b1, 0x85ebca6b) | 0;
                for (let j = 0; j < 16; j++) {
                    let x = j & phase;
                    x ^= x >> 2;
                    x ^= x >> 1;
                    const wSign = (x & 1) ? -1 : 1;
                    const baseVal = lanes
                        ? (((lanes[j] | 0) - 32768) >> 9)
                        : ((((hSid >>> (j & 15)) & 1) ? 32 : -32));
                    srcWave[j] += wSign * baseVal * w;
                }
            }
            const hasOverflow = Lf > SrcWSlots;
            for (let j = 0; j < 16; j++) {
                const gVal = Math.max(-64, Math.min(64, Math.trunc(srcWave[j] / Math.max(1, totalSrcW))));
                const orig = outEncMetaFlat[encMetaOffset + 16 + j];
                outEncMetaFlat[encMetaOffset + 16 + j] = Math.max(
                    -64,
                    Math.min(64, hasOverflow ? ((orig * 2 + gVal * 2) >> 2) : ((orig * 3 + gVal) >> 2))
                );
            }
        }

        const srcCos = evalGoldenCosineWave4I32(focalCenterPos, Math.max(1, Lf) * 7);
        const remOpenCount = this.enableLearnedGoldenCursor ? Math.max(0, Lf - Math.max(0, stepIdx | 0)) : openTiles.length;
        const openRatioPct = Lf > 0 ? Math.round((remOpenCount * 100) / Lf) : 0;
        outEncMetaFlat[encMetaOffset + 42] = focalTile?.isNum ? 89 : (focalTile?.isEntityCopy ? 55 : -13);
        outEncMetaFlat[encMetaOffset + 43] = Math.min(89, hotFocusLoad * 2);
        outEncMetaFlat[encMetaOffset + 44] = openRatioPct - 50;
        outEncMetaFlat[encMetaOffset + 45] = activeQuoteSpanId > 0 ? 34 : -13;
        outEncMetaFlat[encMetaOffset + 46] = activeParenSpanId > 0 ? 34 : -13;
        outEncMetaFlat[encMetaOffset + 47] = Math.min(89, remOpenCount * 4);
        for (let j = 0; j < 4; j++) outEncMetaFlat[encMetaOffset + 48 + j] = srcCos[j];

        const neuralIrStep = synCtrl.computeStepNeuralSyntaxIR8({
            focalTile,
            nextOpenTile,
            openTiles,
            stepIdx,
            srcLen: Lf,
            hotFocusLoad,
            activeQuoteSpanId,
            activeParenSpanId
        });
        for (let j = 0; j < 8; j++) outEncMetaFlat[encMetaOffset + 52 + j] = neuralIrStep.ir[j];

        // --- DECODER 6-SLOT C_tok WINDOW: Pass-1 Causal OR Pass-2 Bidirectional English Draft Lookahead! ---
        const isPass2Draft = Array.isArray(draftRightContext2) && draftRightContext2.length >= 1;
        const rightSlot4 = isPass2Draft ? (draftRightContext2[0] ?? SEQ_SPECIAL_IDS.EOS) : nextRightAnchorTgtId;
        const rightSlot5 = isPass2Draft ? (draftRightContext2[1] ?? -1) : -1;

        outDecWinIds[decWinOffset] = prevTgtId;
        outDecWinIds[decWinOffset + 1] = prev2Id;
        outDecWinIds[decWinOffset + 2] = prev3Id;
        outDecWinIds[decWinOffset + 3] = prev4Id;
        outDecWinIds[decWinOffset + 4] = rightSlot4;
        outDecWinIds[decWinOffset + 5] = rightSlot5;

        for (let hIdx = 0; hIdx < 4; hIdx++) {
            const tid = tgtHistory4[hIdx];
            const tRole = synCtrl.tgtRoleTable[tid] ?? 0;
            outDecMetaFlat[decMetaOffset + hIdx * 2] = (tRole * 21) - 42;
            outDecMetaFlat[decMetaOffset + hIdx * 2 + 1] = synCtrl.tgtFunctionAnchorIds.has(tid) ? 42 : -13;
        }

        const settled = settleUnevenPhiSeamAttractorI32(outEncMetaFlat.subarray(encMetaOffset + 16, encMetaOffset + 32));
        for (let j = 0; j < 4; j++) outDecMetaFlat[decMetaOffset + 8 + j] = settled.spins[j] * 21;
        for (let j = 0; j < 8; j++) outDecMetaFlat[decMetaOffset + 12 + j] = neuralIrStep.ir[j];

        const decCos = evalGoldenCosineWave4I32(stepIdx, Math.max(1, Lf) * 7);
        const dispCos = evalGoldenCosineWave4I32(focalCenterPos - stepIdx, 63);
        for (let j = 0; j < 4; j++) outDecMetaFlat[decMetaOffset + 20 + j] = decCos[j];
        for (let j = 0; j < 4; j++) outDecMetaFlat[decMetaOffset + 24 + j] = dispCos[j];
        outDecMetaFlat[decMetaOffset + 28] = (prev3Id === prevTgtId && prevTgtId >= 6) ? -89 : 13;
        outDecMetaFlat[decMetaOffset + 29] = (prev4Id === prev2Id && prev2Id >= 6) ? -89 : 13;
        outDecMetaFlat[decMetaOffset + 30] = openRatioPct - 50;
        outDecMetaFlat[decMetaOffset + 31] = focalTile?.isNum ? 89 : (focalTile?.isEntityCopy ? 55 : (prevTgtId === SEQ_SPECIAL_IDS.BOS ? 34 : -13));
        for (let j = 0; j < 16; j++) {
            outDecMetaFlat[decMetaOffset + 32 + j] = outEncMetaFlat[encMetaOffset + 16 + j];
        }
        // Pass-2 Bidirectional Draft Lookahead Metadata [48..56]
        const rRole4 = rightSlot4 >= 0 ? (synCtrl.tgtRoleTable[rightSlot4] ?? 0) : 0;
        const rRole5 = rightSlot5 >= 0 ? (synCtrl.tgtRoleTable[rightSlot5] ?? 0) : 0;
        outDecMetaFlat[decMetaOffset + 48] = (rRole4 * 21) - 42;
        outDecMetaFlat[decMetaOffset + 49] = rightSlot4 >= 0 && synCtrl.tgtFunctionAnchorIds.has(rightSlot4) ? 42 : -13;
        outDecMetaFlat[decMetaOffset + 50] = rightSlot5 >= 0 ? ((rRole5 * 21) - 42) : 0;
        outDecMetaFlat[decMetaOffset + 51] = isPass2Draft ? 64 : -13;

        // Stage 3B: Infinite-Horizon Global Causal Target Prefix Walsh Waveform!
        // Folds all distant emitted prefix tokens [0 .. fullTgtPrefixLen - 5] beyond prev1..prev4 into
        // decMeta[32..47] (blended with global source wave) and the 4 dedicated horizon slots decMeta[60..63]!
        if (this.enableGlobalSentenceHorizon) {
            const prefLen = fullTgtPrefixIds ? Math.min(fullTgtPrefixIds.length, Math.max(0, fullTgtPrefixLen | 0)) : 0;
            const distCount = Math.max(0, prefLen - 4);
            if (distCount > 0) {
                const prefWave = new Int32Array(16);
                let prefTotalW = 0;
                for (let t = 0; t < distCount; t++) {
                    const tid = fullTgtPrefixIds[t] | 0;
                    if (tid <= 3) continue;
                    const tRole = synCtrl.tgtRoleTable[tid] ?? 0;
                    const age = distCount - 1 - t;
                    const w = age < 4 ? 4 : (age < 12 ? 2 : 1);
                    prefTotalW += w;
                    const h0 = Math.imul(tid ^ 0x9e3779b1, 0x85ebca6b) | 0;
                    const phase = t & 15;
                    for (let j = 0; j < 16; j++) {
                        let x = j & phase;
                        x ^= x >> 2;
                        x ^= x >> 1;
                        const wSign = (x & 1) ? -1 : 1;
                        const bit = ((h0 >>> (j & 15)) ^ ((tid + j * 5 + tRole * 3) & 1)) & 1;
                        prefWave[j] += wSign * (bit ? 32 : -32) * w;
                    }
                }
                const normP = new Int32Array(16);
                for (let j = 0; j < 16; j++) {
                    const pv = prefTotalW > 0 ? Math.max(-64, Math.min(64, Math.trunc(prefWave[j] / prefTotalW))) : 0;
                    normP[j] = pv;
                    const orig = outDecMetaFlat[decMetaOffset + 32 + j];
                    outDecMetaFlat[decMetaOffset + 32 + j] = Math.max(-64, Math.min(64, (orig * 2 + pv * 2) >> 2));
                }
                outDecMetaFlat[decMetaOffset + 60] = Math.max(-64, Math.min(89, (distCount * 6) - 34));
                outDecMetaFlat[decMetaOffset + 61] = Math.max(-64, Math.min(64, (normP[0] + normP[1] + normP[2] + normP[3]) >> 2));
                outDecMetaFlat[decMetaOffset + 62] = Math.max(-64, Math.min(64, (normP[4] + normP[5] + normP[6] + normP[7]) >> 2));
                outDecMetaFlat[decMetaOffset + 63] = Math.max(-64, Math.min(89, Math.max(0, Lf - SrcWSlots) * 5 - 34));
            } else {
                outDecMetaFlat[decMetaOffset + 60] = -34;
                outDecMetaFlat[decMetaOffset + 61] = 0;
                outDecMetaFlat[decMetaOffset + 62] = 0;
                outDecMetaFlat[decMetaOffset + 63] = Math.max(-64, Math.min(89, Math.max(0, Lf - SrcWSlots) * 5 - 34));
            }
        } else if (this.useLearnedFarFieldAttn) {
            const prefLen = fullTgtPrefixIds ? Math.min(fullTgtPrefixIds.length, Math.max(0, fullTgtPrefixLen | 0)) : 0;
            const distCount = Math.max(0, prefLen - 4);
            outDecMetaFlat[decMetaOffset + 60] = distCount > 0 ? Math.max(-64, Math.min(89, (distCount * 6) - 34)) : -34;
            outDecMetaFlat[decMetaOffset + 61] = 0;
            outDecMetaFlat[decMetaOffset + 62] = 0;
            outDecMetaFlat[decMetaOffset + 63] = Math.max(-64, Math.min(89, Math.max(0, Lf - SrcWSlots) * 5 - 34));
        }

        if (outEncFarFieldIds) {
            const FFSlots = this.farFieldSlots;
            for (let f = 0; f < FFSlots; f++) outEncFarFieldIds[encFarFieldOffset + f] = -1;
            const outPos = [];
            for (let p = 0; p < winStart; p++) outPos.push(p);
            for (let p = winEnd; p < Lf; p++) outPos.push(p);
            const nOut = outPos.length;
            if (nOut > 0) {
                if (nOut <= FFSlots) {
                    for (let f = 0; f < nOut; f++) {
                        outEncFarFieldIds[encFarFieldOffset + f] = srcTiles[outPos[f]].srcId | 0;
                    }
                } else {
                    for (let f = 0; f < FFSlots; f++) {
                        const pick = Math.floor((f * (nOut - 1)) / (FFSlots - 1));
                        outEncFarFieldIds[encFarFieldOffset + f] = srcTiles[outPos[pick]].srcId | 0;
                    }
                }
            }
        }
        if (outDecFarFieldIds) {
            const FFSlots = this.farFieldSlots;
            for (let f = 0; f < FFSlots; f++) outDecFarFieldIds[decFarFieldOffset + f] = -1;
            const prefLen = fullTgtPrefixIds ? Math.min(fullTgtPrefixIds.length, Math.max(0, fullTgtPrefixLen | 0)) : 0;
            const distCount = Math.max(0, prefLen - 4);
            if (distCount > 0) {
                const distIds = [];
                for (let t = 0; t < distCount; t++) {
                    const tid = fullTgtPrefixIds[t] | 0;
                    if (tid >= 4) distIds.push(tid);
                }
                const nDist = distIds.length;
                if (nDist > 0) {
                    if (nDist <= FFSlots) {
                        for (let f = 0; f < nDist; f++) {
                            outDecFarFieldIds[decFarFieldOffset + f] = distIds[f];
                        }
                    } else {
                        for (let f = 0; f < FFSlots; f++) {
                            const pick = Math.floor((f * (nDist - 1)) / (FFSlots - 1));
                            outDecFarFieldIds[decFarFieldOffset + f] = distIds[pick];
                        }
                    }
                }
            }
        }

        if (outStepSyntaxU32) {
            const [st0, st1] = this._packStepSyntaxStateWords(
                focalTile,
                openTiles.length,
                prevTgtId,
                prev2Id,
                activeQuoteSpanId,
                activeParenSpanId
            );
            outStepSyntaxU32[stepSyntaxOffset] = st0;
            outStepSyntaxU32[stepSyntaxOffset + 1] = st1;
        }

        return {
            openTiles,
            focalTile,
            nextOpenTile,
            focalCenterPos,
            winStart,
            slotToRawPos,
            focalSrcId: focalTile ? focalTile.srcId : SEQ_SPECIAL_IDS.UNK,
            coldWipedCount,
            totalSourceTiles: Lf
        };
    }

    /**
     * Pure GPU-Learned Golden Cursor sequence packer (ZERO CPU alignment/coverage heuristics!):
     * Writes full variable-length source token IDs [srcLen, stepPos, tok_0..tok_{L-1}] and
     * strictly causal target prefix token IDs [decLen, decLen-1, prev_0..prev_{L-1}] up to `maxGoldenSeqLen`.
     */
    _writeGoldenSeqStepToFlat(encSrc, prefixIds, prefixLen, stepPos, outSrcSeq, srcSeqOff, outDecSeq, decSeqOff) {
        const maxSeq = this.maxGoldenSeqLen;
        const srcTiles = encSrc.sourceTiles;
        const Lf = srcTiles.length;
        const srcStart = Lf > maxSeq ? Math.max(0, Math.min(Lf - maxSeq, (stepPos | 0) - (maxSeq >> 2))) : 0;
        const srcLen = Math.min(maxSeq, Lf - srcStart);
        outSrcSeq[srcSeqOff] = srcLen;
        outSrcSeq[srcSeqOff + 1] = Math.max(0, (stepPos | 0) - srcStart);
        for (let i = 0; i < srcLen; i++) {
            outSrcSeq[srcSeqOff + 2 + i] = srcTiles[srcStart + i].srcId | 0;
        }
        const effPrefLen = prefixIds ? Math.min(prefixIds.length, Math.max(0, prefixLen | 0)) : 0;
        const decStart = effPrefLen > maxSeq ? (effPrefLen - maxSeq) : 0;
        const decLen = effPrefLen - decStart;
        outDecSeq[decSeqOff] = decLen;
        outDecSeq[decSeqOff + 1] = Math.max(0, decLen - 1);
        for (let i = 0; i < decLen; i++) {
            outDecSeq[decSeqOff + 2 + i] = prefixIds[decStart + i] | 0;
        }
    }

    _packSplitDatasetFlat(pairs, maxSentences = pairs.length, { enableMaskedDraftTraining = false, outputMacroSlots = this.outputMacroSlots } = {}) {
        const macroSlots = (outputMacroSlots | 0) >= 4 ? 4 : 1;
        const cap = Math.min(pairs.length, maxSentences);
        const encCache = [];
        let totalMacroSteps = 0;
        let totalRealTokens = 0;

        for (let s = 0; s < cap; s++) {
            const encSrc = this.tokenizer.encodeSourceSentenceToTileStack(pairs[s].fr);
            if (encSrc.sourceTiles.length === 0) continue;
            const encTgt = this.tokenizer.encodeTargetIds(pairs[s].en, pairs[s].fr);
            const validIds = [];
            for (const tid of encTgt.ids) {
                if (tid !== SEQ_SPECIAL_IDS.UNK) validIds.push(tid);
            }
            if (validIds.length === 0) continue;
            totalRealTokens += validIds.length;
            totalMacroSteps += macroSlots === 1 ? validIds.length : Math.ceil(validIds.length / macroSlots);
            encCache.push({ encSrc, encTgt, validIds, sentIdx: s });
        }

        const totalOutputSlots = totalMacroSteps * macroSlots;
        const SrcWSlots = this.srcWinSlots; // 16
        const DecWSlots = this.decWinSlots; // 6
        const FFSlots = this.farFieldSlots; // 16
        const MetaD = this.metaDim;
        const SeqStride = this.goldenSeqStride;
        const flatSrcWinIds = new Int32Array(totalMacroSteps * SrcWSlots).fill(-1);
        const flatEncMeta = new Int32Array(totalMacroSteps * MetaD);
        const flatDecWinIds = new Int32Array(totalMacroSteps * DecWSlots).fill(-1);
        const flatDecMeta = new Int32Array(totalMacroSteps * MetaD);
        const flatEncFarFieldIds = new Int32Array(totalMacroSteps * FFSlots).fill(-1);
        const flatDecFarFieldIds = new Int32Array(totalMacroSteps * FFSlots).fill(-1);
        const flatSrcSeqIds = this.enableLearnedGoldenCursor ? new Int32Array(totalMacroSteps * SeqStride) : null;
        const flatDecSeqIds = this.enableLearnedGoldenCursor ? new Int32Array(totalMacroSteps * SeqStride) : null;
        const flatTargets = new Int32Array(totalOutputSlots);
        const flatSmtRivals = new Int32Array(totalOutputSlots).fill(-1);
        const flatStepSyntaxU32 = new Uint32Array(totalOutputSlots * 2);
        const flatGoldSeamSlots = new Int32Array(totalMacroSteps).fill(-1);

        let totalColdWiped = 0;
        let totalSourceChecked = 0;
        let smtCounterexamplesTagged = 0;
        let maskedDraftBidirectionalSteps = 0;
        let totalColdStubTargetSlots = 0;
        let cursor = 0;
        const synCtrl = this.tokenizer.syntaxIrController;

        for (const { encSrc, encTgt, validIds, sentIdx } of encCache) {
            const Lf = encSrc.sourceTiles.length;
            const covered = new Uint8Array(Lf);
            const tgtHistory4 = [SEQ_SPECIAL_IDS.BOS, SEQ_SPECIAL_IDS.BOS, SEQ_SPECIAL_IDS.BOS, SEQ_SPECIAL_IDS.BOS];
            let activeQuoteSpanId = 0;
            let activeParenSpanId = 0;

            if (macroSlots === 1) {
                for (let t = 0; t < encTgt.ids.length; t++) {
                    const targetId = encTgt.ids[t];
                    if (targetId !== SEQ_SPECIAL_IDS.UNK) {
                        let draftRight2 = null;
                        if (enableMaskedDraftTraining && ((sentIdx * 7 + t * 13) & 3) === 3) {
                            const r1 = (t + 1 < encTgt.ids.length && encTgt.ids[t + 1] !== SEQ_SPECIAL_IDS.UNK)
                                ? encTgt.ids[t + 1]
                                : SEQ_SPECIAL_IDS.EOS;
                            const r2 = (t + 2 < encTgt.ids.length && encTgt.ids[t + 2] !== SEQ_SPECIAL_IDS.UNK)
                                ? encTgt.ids[t + 2]
                                : -1;
                            draftRight2 = [r1, r2];
                            maskedDraftBidirectionalSteps++;
                        }

                        const st = this._writeStepEncoderDecoderToFlat(
                            encSrc,
                            tgtHistory4,
                            t,
                            covered,
                            flatSrcWinIds,
                            cursor * SrcWSlots,
                            flatEncMeta,
                            cursor * MetaD,
                            flatDecWinIds,
                            cursor * DecWSlots,
                            flatDecMeta,
                            cursor * MetaD,
                            flatStepSyntaxU32,
                            cursor * 2,
                            activeQuoteSpanId,
                            activeParenSpanId,
                            draftRight2,
                            encTgt.ids,
                            t,
                            flatEncFarFieldIds,
                            cursor * FFSlots,
                            flatDecFarFieldIds,
                            cursor * FFSlots
                        );
                        if (this.enableLearnedGoldenCursor) {
                            this._writeGoldenSeqStepToFlat(
                                encSrc, encTgt.ids, t, t,
                                flatSrcSeqIds, cursor * SeqStride,
                                flatDecSeqIds, cursor * SeqStride
                            );
                        }
                        flatTargets[cursor] = targetId;
                        const smtBadId = synCtrl.selectStructuralSmtCounterexampleRival({
                            focalTile: st.focalTile,
                            nextOpenTile: st.nextOpenTile,
                            openTiles: st.openTiles,
                            goldTgtId: targetId,
                            prevTgtId: tgtHistory4[0],
                            tokenizer: this.tokenizer
                        });
                        flatSmtRivals[cursor] = smtBadId;
                        if (smtBadId >= 6) smtCounterexamplesTagged++;
                        totalColdWiped += st.coldWipedCount;
                        totalSourceChecked += st.totalSourceTiles;

                        let closeIdx = -1;
                        let bestAffinity = -1;
                        let closedTile = null;
                        for (const ot of st.openTiles) {
                            if (targetId === SEQ_SPECIAL_IDS.NUM_COPY && ot.isNum) {
                                closeIdx = ot.pos;
                                closedTile = ot;
                                break;
                            }
                            if (targetId === SEQ_SPECIAL_IDS.ENTITY_COPY && ot.isEntityCopy) {
                                closeIdx = ot.pos;
                                closedTile = ot;
                                break;
                            }
                            const affs = ot.zeroShotAffinities || this.tokenizer.srcToTgtAffinities.get(ot.srcId) || [];
                            const hit = affs.find((a) => a.tgtId === targetId);
                            const score = hit ? hit.gainI32 : (ot.pos === st.focalTile?.pos ? 1 : -1);
                            if (score > bestAffinity) {
                                bestAffinity = score;
                                closeIdx = ot.pos;
                                closedTile = ot;
                            }
                        }
                        if (closeIdx >= 0) {
                            const relSlot = closeIdx - st.winStart;
                            if (relSlot >= 0 && relSlot < SrcWSlots) {
                                flatGoldSeamSlots[cursor] = relSlot;
                            }
                            covered[closeIdx] = 1;
                            activeQuoteSpanId = closedTile?.quoteSpanId || 0;
                            activeParenSpanId = closedTile?.parenSpanId || 0;
                        }
                        cursor++;
                    }
                    tgtHistory4[3] = tgtHistory4[2];
                    tgtHistory4[2] = tgtHistory4[1];
                    tgtHistory4[1] = tgtHistory4[0];
                    tgtHistory4[0] = targetId;
                }
            } else {
                // 4-Token Cold-Stubbed Output Macro-Tile Packing (~4x fewer Encoder+Decoder Banach settles!)
                for (let tBase = 0; tBase < validIds.length; tBase += macroSlots) {
                    let draftRight2 = null;
                    if (enableMaskedDraftTraining && ((sentIdx * 7 + tBase * 13) & 3) === 3) {
                        const r1 = (tBase + macroSlots < validIds.length) ? validIds[tBase + macroSlots] : SEQ_SPECIAL_IDS.EOS;
                        const r2 = (tBase + macroSlots + 1 < validIds.length) ? validIds[tBase + macroSlots + 1] : -1;
                        draftRight2 = [r1, r2];
                        maskedDraftBidirectionalSteps++;
                    }
                    const st = this._writeStepEncoderDecoderToFlat(
                        encSrc,
                        tgtHistory4,
                        tBase,
                        covered,
                        flatSrcWinIds,
                        cursor * SrcWSlots,
                        flatEncMeta,
                        cursor * MetaD,
                        flatDecWinIds,
                        cursor * DecWSlots,
                        flatDecMeta,
                        cursor * MetaD,
                        flatStepSyntaxU32,
                        cursor * macroSlots * 2,
                        activeQuoteSpanId,
                        activeParenSpanId,
                        draftRight2,
                        validIds,
                        tBase,
                        flatEncFarFieldIds,
                        cursor * FFSlots,
                        flatDecFarFieldIds,
                        cursor * FFSlots
                    );
                    if (this.enableLearnedGoldenCursor) {
                        this._writeGoldenSeqStepToFlat(
                            encSrc, validIds, tBase, tBase,
                            flatSrcSeqIds, cursor * SeqStride,
                            flatDecSeqIds, cursor * SeqStride
                        );
                    }
                    totalColdWiped += st.coldWipedCount;
                    totalSourceChecked += st.totalSourceTiles;

                    for (let ms = 0; ms < macroSlots; ms++) {
                        const outIdx = cursor * macroSlots + ms;
                        const tPos = tBase + ms;
                        if (tPos < validIds.length) {
                            const targetId = validIds[tPos];
                            flatTargets[outIdx] = targetId;
                            const [st0, st1] = this._packStepSyntaxStateWords(
                                st.focalTile,
                                Math.max(0, st.openTiles.length - ms),
                                tgtHistory4[0],
                                tgtHistory4[1],
                                activeQuoteSpanId,
                                activeParenSpanId
                            );
                            flatStepSyntaxU32[outIdx * 2] = st0;
                            flatStepSyntaxU32[outIdx * 2 + 1] = st1;

                            const smtBadId = synCtrl.selectStructuralSmtCounterexampleRival({
                                focalTile: st.focalTile,
                                nextOpenTile: st.nextOpenTile,
                                openTiles: st.openTiles,
                                goldTgtId: targetId,
                                prevTgtId: tgtHistory4[0],
                                tokenizer: this.tokenizer
                            });
                            flatSmtRivals[outIdx] = smtBadId;
                            if (smtBadId >= 6) smtCounterexamplesTagged++;

                            let closeIdx = -1;
                            let bestAffinity = -1;
                            let closedTile = null;
                            for (const ot of st.openTiles) {
                                if (covered[ot.pos]) continue;
                                if (targetId === SEQ_SPECIAL_IDS.NUM_COPY && ot.isNum) {
                                    closeIdx = ot.pos;
                                    closedTile = ot;
                                    break;
                                }
                                if (targetId === SEQ_SPECIAL_IDS.ENTITY_COPY && ot.isEntityCopy) {
                                    closeIdx = ot.pos;
                                    closedTile = ot;
                                    break;
                                }
                                const affs = ot.zeroShotAffinities || this.tokenizer.srcToTgtAffinities.get(ot.srcId) || [];
                                const hit = affs.find((a) => a.tgtId === targetId);
                                const score = hit ? hit.gainI32 : (ot.pos === st.focalTile?.pos ? 1 : -1);
                                if (score > bestAffinity) {
                                    bestAffinity = score;
                                    closeIdx = ot.pos;
                                    closedTile = ot;
                                }
                            }
                            if (closeIdx >= 0) {
                                if (flatGoldSeamSlots[cursor] < 0) {
                                    const relSlot = closeIdx - st.winStart;
                                    if (relSlot >= 0 && relSlot < SrcWSlots) {
                                        flatGoldSeamSlots[cursor] = relSlot;
                                    }
                                }
                                covered[closeIdx] = 1;
                                activeQuoteSpanId = closedTile?.quoteSpanId || 0;
                                activeParenSpanId = closedTile?.parenSpanId || 0;
                            }
                            tgtHistory4[3] = tgtHistory4[2];
                            tgtHistory4[2] = tgtHistory4[1];
                            tgtHistory4[1] = tgtHistory4[0];
                            tgtHistory4[0] = targetId;
                        } else {
                            // Dead post-EOS tail sub-slot explicitly clamped to orthogonal <COLD_STUB> (PAD = 0)!
                            flatTargets[outIdx] = SEQ_SPECIAL_IDS.PAD;
                            flatSmtRivals[outIdx] = -1;
                            flatStepSyntaxU32[outIdx * 2] = 0;
                            flatStepSyntaxU32[outIdx * 2 + 1] = 0;
                            totalColdStubTargetSlots++;
                        }
                    }
                    cursor++;
                }
            }
        }

        return {
            numSteps: cursor,
            numOutputSlots: cursor * macroSlots,
            numRealTokens: totalRealTokens,
            numColdStubTargetSlots: totalColdStubTargetSlots,
            outputMacroSlots: macroSlots,
            flatSrcWinIds,
            flatEncMeta,
            flatDecWinIds,
            flatDecMeta,
            flatEncFarFieldIds,
            flatDecFarFieldIds,
            ...(this.enableLearnedGoldenCursor ? { flatSrcSeqIds, flatDecSeqIds, goldenSeqStride: SeqStride } : {}),
            flatTargets,
            flatSmtRivals,
            flatStepSyntaxU32,
            flatGoldSeamSlots,
            smtCounterexamplesTagged,
            maskedDraftBidirectionalSteps,
            coldSourceTokensWipedPct: +((totalColdWiped / Math.max(1, totalSourceChecked)) * 100).toFixed(2)
        };
    }

    async evaluatePackedDatasetGPU(packed, { batchSize = 1024, encLoops = this.encLoops, decLoops = this.decLoops } = {}) {
        const arena = this._ensureMetalGpuArena();
        const macroSlots = packed.outputMacroSlots || this.outputMacroSlots || 1;
        const sliceCap = Math.max(1, Math.min(Math.floor(arena.computeBatchCap / macroSlots), Math.max(64, batchSize)));
        const dev = this.device;
        const N = packed.numSteps;
        const SrcWSlots = this.srcWinSlots;
        const DecWSlots = this.decWinSlots;
        const FFSlots = this.farFieldSlots;
        const MetaD = this.metaDim;
        const SeqStride = this.goldenSeqStride;
        const emptyRivals = new Int32Array(sliceCap * macroSlots).fill(-1);
        const emptySyntax = new Uint32Array(sliceCap * macroSlots * 2);
        const emptyFF = new Int32Array(sliceCap * FFSlots).fill(-1);
        const emptySeq = this.enableLearnedGoldenCursor ? new Int32Array(sliceCap * SeqStride) : null;

        let totalLoss = 0n;
        let top1 = 0;
        let top5 = 0;
        let marginUnsatCount = 0;
        let realEvaluated = 0;
        let coldStubEvaluated = 0;
        let coldStubTop1 = 0;
        let sumEncL = 0;
        let sumDecL = 0;
        let batchCnt = 0;

        for (let start = 0; start < N; start += sliceCap) {
            const B = Math.min(sliceCap, N - start);
            const BOut = B * macroSlots;
            const outStart = start * macroSlots;
            dev.queue.writeBuffer(arena.srcWinIdsBuf, 0, packed.flatSrcWinIds.subarray(start * SrcWSlots, (start + B) * SrcWSlots));
            dev.queue.writeBuffer(arena.encMetaBuf, 0, packed.flatEncMeta.subarray(start * MetaD, (start + B) * MetaD));
            dev.queue.writeBuffer(arena.decWinIdsBuf, 0, packed.flatDecWinIds.subarray(start * DecWSlots, (start + B) * DecWSlots));
            dev.queue.writeBuffer(arena.decMetaBuf, 0, packed.flatDecMeta.subarray(start * MetaD, (start + B) * MetaD));
            if (this.enableLearnedGoldenCursor) {
                dev.queue.writeBuffer(
                    arena.srcSeqIdsBuf,
                    0,
                    packed.flatSrcSeqIds ? packed.flatSrcSeqIds.subarray(start * SeqStride, (start + B) * SeqStride) : emptySeq.subarray(0, B * SeqStride)
                );
                dev.queue.writeBuffer(
                    arena.decSeqIdsBuf,
                    0,
                    packed.flatDecSeqIds ? packed.flatDecSeqIds.subarray(start * SeqStride, (start + B) * SeqStride) : emptySeq.subarray(0, B * SeqStride)
                );
            } else if (this.enableQuantizedFarField640) {
                dev.queue.writeBuffer(
                    arena.encFarFieldIdsBuf,
                    0,
                    packed.flatEncFarFieldIds ? packed.flatEncFarFieldIds.subarray(start * FFSlots, (start + B) * FFSlots) : emptyFF.subarray(0, B * FFSlots)
                );
                dev.queue.writeBuffer(
                    arena.decFarFieldIdsBuf,
                    0,
                    packed.flatDecFarFieldIds ? packed.flatDecFarFieldIds.subarray(start * FFSlots, (start + B) * FFSlots) : emptyFF.subarray(0, B * FFSlots)
                );
            }
            dev.queue.writeBuffer(arena.tgtIdsBuf, 0, packed.flatTargets.subarray(outStart, outStart + BOut));
            dev.queue.writeBuffer(
                arena.stepSyntaxStateBuf,
                0,
                packed.flatStepSyntaxU32 ? packed.flatStepSyntaxU32.subarray(outStart * 2, (outStart + BOut) * 2) : emptySyntax.subarray(0, BOut * 2)
            );
            dev.queue.writeBuffer(
                arena.smtRivalsBuf,
                0,
                packed.flatSmtRivals ? packed.flatSmtRivals.subarray(outStart, outStart + BOut) : emptyRivals.subarray(0, BOut)
            );

            const haltInfo = await this._runForwardEncDecGPU(B, { encLoops, decLoops, useExactHalting: true });
            sumEncL += haltInfo.actualEncLoops;
            sumDecL += haltInfo.actualDecLoops;
            batchCnt++;

            const uniTop = this._buildUniformWords(BOut, {
                encLoops: haltInfo.actualEncLoops,
                decLoops: haltInfo.actualDecLoops,
                recordTelemetry: false,
                macroSlots
            });
            dev.queue.writeBuffer(arena.uniBuf, 0, uniTop);
            const enc = dev.createCommandEncoder();
            const pass = enc.beginComputePass();
            pass.setPipeline(arena.pipeRivals);
            pass.setBindGroup(0, arena.bgRivals);
            pass.dispatchWorkgroups(Math.max(1, Math.ceil(BOut / 128)));
            pass.end();
            enc.copyBufferToBuffer(arena.statsBuf, 0, arena.statsReadBuf, 0, BOut * 64);
            dev.queue.submit([enc.finish()]);

            await arena.statsReadBuf.mapAsync(GPUMapMode.READ, 0, BOut * 64);
            const stats = new Int32Array(arena.statsReadBuf.getMappedRange(0, BOut * 64).slice(0));
            arena.statsReadBuf.unmap();

            for (let b = 0; b < BOut; b++) {
                const tgtId = packed.flatTargets[outStart + b];
                if (macroSlots > 1 && tgtId === SEQ_SPECIAL_IDS.PAD) {
                    coldStubEvaluated++;
                    coldStubTop1 += stats[b * 16 + 6];
                    continue;
                }
                realEvaluated++;
                const viol = stats[b * 16 + 4];
                if (viol > 0) totalLoss += BigInt(viol);
                else marginUnsatCount++;
                top1 += stats[b * 16 + 6];
                top5 += stats[b * 16 + 7];
            }
        }

        const denom = Math.max(1, realEvaluated);
        const avgEncLoops = +(sumEncL / Math.max(1, batchCnt)).toFixed(2);
        const avgDecLoops = +(sumDecL / Math.max(1, batchCnt)).toFixed(2);
        return {
            stepsEvaluated: realEvaluated,
            macroStepsEvaluated: N,
            outputMacroSlots: macroSlots,
            coldStubSlotsEvaluated: coldStubEvaluated,
            coldStubTop1AccPct: coldStubEvaluated > 0 ? +((coldStubTop1 / coldStubEvaluated) * 100).toFixed(2) : 100,
            maxLoopsCap: this.maxDynamicLoops,
            encLoops: avgEncLoops,
            decLoops: avgDecLoops,
            effectiveEncoderLayers: +(1 + avgEncLoops).toFixed(2),
            effectiveDecoderLayers: +(1 + avgDecLoops).toFixed(2),
            meanHingeLossSub252: Number(totalLoss / BigInt(denom)),
            top1AccPct: +((top1 / denom) * 100).toFixed(2),
            top5RecallPct: +((top5 / denom) * 100).toFixed(2),
            marginUnsatPct: +((marginUnsatCount / denom) * 100).toFixed(2),
            coldSourceTokensWipedPct: packed.coldSourceTokensWipedPct,
            metalArenaAllocatedMB: arena.totalMetalMB
        };
    }

    async evaluateTokenMetricsSplit(pairs, { maxSentences = pairs.length, batchSize = 1024 } = {}) {
        const packed = this._packSplitDatasetFlat(pairs, maxSentences, { enableMaskedDraftTraining: false });
        return this.evaluatePackedDatasetGPU(packed, { batchSize });
    }

    async _calibrateDynamicLoopDepthAndRangeGPU(packedValSub, computeBatch) {
        const arena = this._gpuArena;
        const minDiv = Math.round((384 * this.tileCodeDim) / 256);
        const maxDiv = Math.round((1024 * this.tileCodeDim) / 256);
        const clampDiv = (v) => Math.max(minDiv, Math.min(maxDiv, Math.round(v)));

        const curDiv = clampDiv(this.mlpDiv);
        const candDiv = clampDiv(curDiv * 0.92);
        const divCandidates = candDiv < curDiv ? [curDiv, candDiv] : [curDiv];

        let bestDiv = curDiv;
        let bestMetrics = null;
        let bestScore = -1e12;
        for (let ci = 0; ci < divCandidates.length; ci++) {
            const d = divCandidates[ci];
            this.device.queue.writeBuffer(arena.alphaBuf, 0, new Int32Array([0, 0, 0, d, 0]));
            const m = await this.evaluatePackedDatasetGPU(packedValSub, {
                batchSize: computeBatch,
                encLoops: this.maxDynamicLoops,
                decLoops: this.maxDynamicLoops
            });
            const changeHysteresis = ci === 0 ? 0 : 60;
            const sc = m.top1AccPct * 1000 + m.top5RecallPct * 250 + m.marginUnsatPct * 400 - changeHysteresis;
            if (sc > bestScore) {
                bestScore = sc;
                bestDiv = d;
                bestMetrics = m;
            }
        }

        const actions = [];
        if (bestDiv < this.mlpDiv) {
            actions.push(`BOOST_NEURAL_TILE_GAIN(tileDiv:${this.mlpDiv}->${bestDiv})`);
        }
        this.alphaDirect[0] = 0;
        this.alphaDirect[1] = 0;
        this.alphaDirect[2] = 0;
        this.mlpDiv = bestDiv;
        this.encLoops = this.maxDynamicLoops;
        this.decLoops = this.maxDynamicLoops;
        this.device.queue.writeBuffer(arena.alphaBuf, 0, new Int32Array([0, 0, 0, bestDiv, 0]));
        return { actions, bestMetrics };
    }

    async fitTrainAndValidate({
        trainPairs,
        extraTrainShards = [],
        validationPairs,
        showcasePairs = null,
        epochs = 8,
        minTrainDurationMinutes = 0,
        maxEpochsCap = 240,
        saveWeightsBasePath = null,
        resumeWeightsFromPath = null,
        logEpochProgress = true,
        microCalibrateEveryBatches = 20,
        maxTrainSentencesPerEpoch = 9600,
        maxValSentences = 1000,
        batchSize = 1024,
        arenaMacroBatch = 12288,
        lrDivCode = 377,
        lrDivLoop = 610,
        lrDivIn = 610
    }) {
        const trainRunStartT0 = performance.now();
        const minDurationMs = Math.max(0, Number(minTrainDurationMinutes || 0)) * 60 * 1000;
        if (this.tokenizer._packetCache) this.tokenizer._packetCache.clear();

        const rawCombined = extraTrainShards.length > 0
            ? [...trainPairs, ...extraTrainShards.flat()]
            : [...trainPairs];
        const allAvailableTrainPairs = [];
        if (rawCombined.length > 0) {
            const tot = rawCombined.length;
            let stride = Math.max(1, Math.round(tot * 0.61803398875));
            const gcd = (a, b) => {
                let x = a;
                let y = b;
                while (y !== 0) { const t = x % y; x = y; y = t; }
                return x;
            };
            while (tot > 1 && gcd(stride, tot) !== 1) stride = (stride + 1) % tot || 1;
            for (let i = 0; i < tot; i++) {
                allAvailableTrainPairs.push(rawCombined[(i * stride) % tot]);
            }
        }

        const tokStats = this.tokenizer.fitParallelCorpus(allAvailableTrainPairs);
        if (this.device) {
            await this.tokenizer.syntaxIrController.synthesizeDiffusedGhilGrammarCircuits(this.device);
        }
        if (this.tokenizer._packetCache) this.tokenizer._packetCache.clear();

        this._initWeights(1597);
        const arena = this._ensureMetalGpuArena(arenaMacroBatch);
        const computeBatch = Math.min(arena.computeBatchCap, Math.max(256, batchSize));
        const dev = this.device;

        let resumedFromDiskReport = null;
        const canResume = Boolean(
            resumeWeightsFromPath &&
            this.isCheckpointCompatible(resumeWeightsFromPath)
        );
        if (canResume) {
            resumedFromDiskReport = this.loadWeightsFromDisk(resumeWeightsFromPath);
        }
        this.alphaDirect[0] = 0;
        this.alphaDirect[1] = 0;
        this.alphaDirect[2] = 0;
        dev.queue.writeBuffer(arena.alphaBuf, 0, new Int32Array([0, 0, 0, this.mlpDiv, 0]));
        this.encLoops = this.maxDynamicLoops;
        this.decLoops = this.maxDynamicLoops;

        const sliceMixedTrainWindow = (epIdx) => {
            const tot = allAvailableTrainPairs.length;
            const take = Math.min(tot, maxTrainSentencesPerEpoch);
            const rotStart = ((epIdx - 1) * take) % Math.max(1, tot);
            const win = new Array(take);
            for (let s = 0; s < take; s++) {
                win[s] = allAvailableTrainPairs[(rotStart + s) % tot];
            }
            return win;
        };

        let packedTrain = this._packSplitDatasetFlat(sliceMixedTrainWindow(1), maxTrainSentencesPerEpoch, { enableMaskedDraftTraining: true });
        let packedVal = this._packSplitDatasetFlat(validationPairs, maxValSentences, { enableMaskedDraftTraining: false });
        let packedValProbe = this._packSplitDatasetFlat(validationPairs, Math.min(180, maxValSentences), { enableMaskedDraftTraining: false });

        const SrcWSlots = this.srcWinSlots;
        const DecWSlots = this.decWinSlots;
        const FFSlots = this.farFieldSlots;
        const MetaD = this.metaDim;
        const SeqStride = this.goldenSeqStride;
        const macroSlots = this.outputMacroSlots || 1;
        const maxMacroResident = Math.floor(arena.maxResidentSteps / macroSlots);
        const macroComputeBatch = Math.max(64, Math.min(Math.floor(arena.computeBatchCap / macroSlots), Math.floor(computeBatch / macroSlots)));
        let N = Math.min(packedTrain.numSteps, maxMacroResident);

        const uploadPackedTrainToMetal = (pk, countSteps) => {
            const countOut = countSteps * macroSlots;
            dev.queue.writeBuffer(arena.residentSrcWinSlab, 0, pk.flatSrcWinIds.subarray(0, countSteps * SrcWSlots));
            dev.queue.writeBuffer(arena.residentEncMetaSlab, 0, pk.flatEncMeta.subarray(0, countSteps * MetaD));
            dev.queue.writeBuffer(arena.residentDecWinSlab, 0, pk.flatDecWinIds.subarray(0, countSteps * DecWSlots));
            dev.queue.writeBuffer(arena.residentDecMetaSlab, 0, pk.flatDecMeta.subarray(0, countSteps * MetaD));
            if (this.enableLearnedGoldenCursor && pk.flatSrcSeqIds && pk.flatDecSeqIds) {
                dev.queue.writeBuffer(arena.residentSrcSeqSlab, 0, pk.flatSrcSeqIds.subarray(0, countSteps * SeqStride));
                dev.queue.writeBuffer(arena.residentDecSeqSlab, 0, pk.flatDecSeqIds.subarray(0, countSteps * SeqStride));
            } else if (this.enableQuantizedFarField640 && pk.flatEncFarFieldIds && pk.flatDecFarFieldIds) {
                dev.queue.writeBuffer(arena.residentEncFarFieldSlab, 0, pk.flatEncFarFieldIds.subarray(0, countSteps * FFSlots));
                dev.queue.writeBuffer(arena.residentDecFarFieldSlab, 0, pk.flatDecFarFieldIds.subarray(0, countSteps * FFSlots));
            }
            dev.queue.writeBuffer(arena.residentTgtSlab, 0, pk.flatTargets.subarray(0, countOut));
            dev.queue.writeBuffer(arena.residentSmtRivalSlab, 0, pk.flatSmtRivals.subarray(0, countOut));
            dev.queue.writeBuffer(arena.residentStepSyntaxSlab, 0, pk.flatStepSyntaxU32.subarray(0, countOut * 2));
            dev.queue.writeBuffer(arena.residentGoldSeamSlab, 0, pk.flatGoldSeamSlots.subarray(0, countSteps));
        };
        uploadPackedTrainToMetal(packedTrain, N);

        const valEpoch0 = await this.evaluatePackedDatasetGPU(packedVal, { batchSize: macroComputeBatch });
        valEpoch0.alphaDirect = [0, 0, 0];
        valEpoch0.pureNeuralZeroHighway = true;
        let bestValTop1 = valEpoch0.top1AccPct;
        let bestValHinge = valEpoch0.meanHingeLossSub252;
        let bestPureCompositeScore = valEpoch0.top1AccPct * 1000 + valEpoch0.top5RecallPct * 250 + valEpoch0.marginUnsatPct * 400;
        let bestLoopState = [0, 0, 0, this.mlpDiv, this.maxDynamicLoops, this.maxDynamicLoops];
        this._snapshotCurrentWeightsToBestGPU();
        let savedBestCheckpointReport = null;
        let savedLatestCheckpointReport = null;

        let ugCode = this._quantizeLrDivWithUGloatGHarmonic(lrDivCode, this.gHarmonicRung);
        let ugLoop = this._quantizeLrDivWithUGloatGHarmonic(lrDivLoop, this.gHarmonicRung);
        let ugIn = this._quantizeLrDivWithUGloatGHarmonic(lrDivIn, this.gHarmonicRung);
        let curLrCode = ugCode.lrDiv;
        let curLrLoop = ugLoop.lrDiv;
        let curLrIn = ugIn.lrDiv;
        const ugloatHarmonicDecayEvents = [];
        const learnedCircuitEvents = [];
        const epochInferenceShowcases = [];

        const calibrationEvents = [];
        const microTelemetryLogs = [];
        const encDecPct0 = +((this.encoderDecoderParameters / this.totalDenseParameters) * 100).toFixed(2);
        const codePct0 = +((100 - encDecPct0)).toFixed(2);

        const epochLogs = [{
            epoch: 0,
            split: canResume ? 'validation_resumed_weights' : 'validation_pretrain',
            resumedFromDisk: canResume,
            pureNeuralZeroHighway: true,
            alphaDirect: [0, 0, 0],
            ugloatGHarmonicState: {
                rung: this.gHarmonicRung,
                gHarmonicDenom: 89 + this.gHarmonicRung,
                uLrCodeHex: ugCode.uLrHex,
                uRecipCodeHex: ugCode.uRecipHex,
                lrDivs: [curLrCode, curLrLoop, curLrIn]
            },
            ...valEpoch0
        }];
        if (logEpochProgress) {
            console.log(
                `[Epoch 0 Unblinded-16 + 2-Pass + GPU-GHIL Pre-Train Val] params=${this.totalDenseParameters} (Enc+Dec+Seam=${this.encoderDecoderParameters} [${encDecPct0}%], Bilingual640dCodebooks=${this.tiedCodebookParameters} [${codePct0}%]) srcWin=${SrcWSlots} decWin=${DecWSlots} macroSlots=${macroSlots} streams=${this.numStreams}x${this.streamDim}d tile=${this.tileCodeDim}d actualLoops=(enc:${valEpoch0.encLoops},dec:${valEpoch0.decLoops}) alpha=[0,0,0] tileDiv=${this.mlpDiv} valTop1=${valEpoch0.top1AccPct}% valTop5=${valEpoch0.top5RecallPct}% valUNSAT=${valEpoch0.marginUnsatPct}% arena=${arena.totalMetalMB}MB`
            );
        }

        const showcaseSampleList = (Array.isArray(showcasePairs) && showcasePairs.length > 0
            ? showcasePairs
            : validationPairs
        ).slice(0, 3);

        const plannedEpochs = Math.max(1, epochs);
        let ep = 0;
        let globalBatchStep = 0;
        let totalSmtBackpropHits = 0;
        while (
            ep < plannedEpochs ||
            (minDurationMs > 0 && (performance.now() - trainRunStartT0) < minDurationMs && ep < maxEpochsCap)
        ) {
            ep++;
            const epT0 = performance.now();

            // Zero GPU 4-bank GHIL violation telemetry at the start of each epoch!
            dev.queue.writeBuffer(arena.ghilViolationTelemetryBuf, 0, new Uint32Array(2064));

            if (ep > 1) {
                await this._syncTiedTileCodebookGpuToHost();
                packedTrain = this._packSplitDatasetFlat(sliceMixedTrainWindow(ep), maxTrainSentencesPerEpoch, { enableMaskedDraftTraining: true });
                N = Math.min(packedTrain.numSteps, maxMacroResident);
                uploadPackedTrainToMetal(packedTrain, N);
            }

            let trainHinge = 0n;
            let trainSmtViolHits = 0;
            let trainTop1 = 0;
            let trainMarginUnsat = 0;
            let trainRealCount = 0;
            let epEncLoopsSum = 0;
            let epDecLoopsSum = 0;
            let epEncEarlyHaltBatches = 0;
            let epDecEarlyHaltBatches = 0;
            let winSteps = 0;
            let winTop1 = 0;
            let winUnsat = 0;
            let winSmtHits = 0;

            const numBatches = Math.max(1, Math.ceil(N / macroComputeBatch));
            const gcdInt = (a, b) => {
                let x = Math.abs(a | 0);
                let y = Math.abs(b | 0);
                while (y !== 0) {
                    const t = x % y;
                    x = y;
                    y = t;
                }
                return x;
            };
            let weylStride = Math.max(1, Math.round(numBatches * 0.61803398875));
            while (numBatches > 1 && (weylStride >= numBatches || gcdInt(weylStride, numBatches) !== 1)) {
                weylStride = (weylStride + 1) % numBatches;
                if (weylStride === 0) weylStride = 1;
            }
            const weylPhase = ((ep - 1) * 7) % numBatches;

            for (let bPerm = 0; bPerm < numBatches; bPerm++) {
                globalBatchStep++;
                const slotIdx = (bPerm * weylStride + weylPhase) % numBatches;
                const start = slotIdx * macroComputeBatch;
                const B = Math.min(macroComputeBatch, N - start);
                const outStart = start * macroSlots;
                const BOut = B * macroSlots;

                {
                    const sliceEnc = dev.createCommandEncoder();
                    sliceEnc.copyBufferToBuffer(arena.residentSrcWinSlab, start * SrcWSlots * 4, arena.srcWinIdsBuf, 0, B * SrcWSlots * 4);
                    sliceEnc.copyBufferToBuffer(arena.residentEncMetaSlab, start * MetaD * 4, arena.encMetaBuf, 0, B * MetaD * 4);
                    sliceEnc.copyBufferToBuffer(arena.residentDecWinSlab, start * DecWSlots * 4, arena.decWinIdsBuf, 0, B * DecWSlots * 4);
                    sliceEnc.copyBufferToBuffer(arena.residentDecMetaSlab, start * MetaD * 4, arena.decMetaBuf, 0, B * MetaD * 4);
                    if (this.enableLearnedGoldenCursor) {
                        sliceEnc.copyBufferToBuffer(arena.residentSrcSeqSlab, start * SeqStride * 4, arena.srcSeqIdsBuf, 0, B * SeqStride * 4);
                        sliceEnc.copyBufferToBuffer(arena.residentDecSeqSlab, start * SeqStride * 4, arena.decSeqIdsBuf, 0, B * SeqStride * 4);
                    } else if (this.enableQuantizedFarField640) {
                        sliceEnc.copyBufferToBuffer(arena.residentEncFarFieldSlab, start * FFSlots * 4, arena.encFarFieldIdsBuf, 0, B * FFSlots * 4);
                        sliceEnc.copyBufferToBuffer(arena.residentDecFarFieldSlab, start * FFSlots * 4, arena.decFarFieldIdsBuf, 0, B * FFSlots * 4);
                    }
                    sliceEnc.copyBufferToBuffer(arena.residentTgtSlab, outStart * 4, arena.tgtIdsBuf, 0, BOut * 4);
                    sliceEnc.copyBufferToBuffer(arena.residentSmtRivalSlab, outStart * 4, arena.smtRivalsBuf, 0, BOut * 4);
                    sliceEnc.copyBufferToBuffer(arena.residentStepSyntaxSlab, outStart * 2 * 4, arena.stepSyntaxStateBuf, 0, BOut * 2 * 4);
                    sliceEnc.copyBufferToBuffer(arena.residentGoldSeamSlab, start * 4, arena.goldSeamSlotsBuf, 0, B * 4);
                    dev.queue.submit([sliceEnc.finish()]);
                }

                const haltInfo = await this._runForwardEncDecGPU(B, {
                    encLoops: this.maxDynamicLoops,
                    decLoops: this.maxDynamicLoops,
                    useExactHalting: true,
                    useMoeLoadBalance: true
                });
                epEncLoopsSum += haltInfo.actualEncLoops;
                epDecLoopsSum += haltInfo.actualDecLoops;
                if (haltInfo.actualEncLoops < this.maxDynamicLoops) epEncEarlyHaltBatches++;
                if (haltInfo.actualDecLoops < this.maxDynamicLoops) epDecEarlyHaltBatches++;

                this._runEndToEndBackwardAndStepGPU(B, {
                    encLoops: haltInfo.actualEncLoops,
                    decLoops: haltInfo.actualDecLoops,
                    lrCode: curLrCode,
                    lrLoop: curLrLoop,
                    lrIn: curLrIn
                });

                {
                    const cpEnc = dev.createCommandEncoder();
                    cpEnc.copyBufferToBuffer(arena.statsBuf, 0, arena.statsReadBuf, 0, BOut * 64);
                    dev.queue.submit([cpEnc.finish()]);
                }
                await arena.statsReadBuf.mapAsync(GPUMapMode.READ, 0, BOut * 64);
                const stats = new Int32Array(arena.statsReadBuf.getMappedRange(0, BOut * 64).slice(0));
                arena.statsReadBuf.unmap();

                for (let b = 0; b < BOut; b++) {
                    if (macroSlots > 1 && packedTrain.flatTargets[outStart + b] === SEQ_SPECIAL_IDS.PAD) {
                        continue;
                    }
                    trainRealCount++;
                    const viol = stats[b * 16 + 4];
                    const smtViol = stats[b * 16 + 5];
                    const t1 = stats[b * 16 + 6];
                    if (viol === 0) {
                        trainMarginUnsat++;
                        winUnsat++;
                    } else {
                        trainHinge += BigInt(viol);
                    }
                    if (smtViol > 0) {
                        trainSmtViolHits++;
                        totalSmtBackpropHits++;
                        winSmtHits++;
                    }
                    trainTop1 += t1;
                    winTop1 += t1;
                    winSteps++;
                }

                if ((bPerm + 1) % 8 === 0 && (bPerm + 1) < numBatches) {
                    await this._syncTiedTileCodebookGpuToHost();
                }

                if (microCalibrateEveryBatches > 0 && (bPerm + 1) % microCalibrateEveryBatches === 0 && (bPerm + 1) < numBatches) {
                    const epProgress = ((ep - 1) + ((bPerm + 1) / numBatches)) / plannedEpochs;
                    const timeProgress = minDurationMs > 0 ? ((performance.now() - trainRunStartT0) / minDurationMs) : 0;
                    const progressRatio = Math.max(epProgress, timeProgress);

                    await this._syncTiedTileCodebookGpuToHost();
                    packedValProbe = this._packSplitDatasetFlat(validationPairs, Math.min(48, maxValSentences), { enableMaskedDraftTraining: false });
                    const { actions: microActions, bestMetrics: probeVal } =
                        await this._calibrateDynamicLoopDepthAndRangeGPU(packedValProbe, computeBatch);
                    if (microActions.length > 0) {
                        calibrationEvents.push({ epoch: ep, batch: bPerm + 1, actions: microActions });
                    }
                    if (probeVal.top1AccPct > bestValTop1 + 0.5) {
                        const midVal = await this.evaluatePackedDatasetGPU(packedVal, { batchSize: computeBatch });
                        const midScore = midVal.top1AccPct * 1000 + midVal.top5RecallPct * 250 + midVal.marginUnsatPct * 400;
                        if (midVal.top1AccPct > bestValTop1 || (midVal.top1AccPct === bestValTop1 && midScore > bestPureCompositeScore)) {
                            bestValTop1 = midVal.top1AccPct;
                            bestValHinge = midVal.meanHingeLossSub252;
                            bestPureCompositeScore = midScore;
                            bestLoopState = [0, 0, 0, this.mlpDiv, this.maxDynamicLoops, this.maxDynamicLoops];
                            this._snapshotCurrentWeightsToBestGPU();
                        }
                    }
                    const elMin = +((performance.now() - trainRunStartT0) / 60000).toFixed(2);
                    const microRow = {
                        epoch: ep,
                        batch: bPerm + 1,
                        numBatches,
                        elapsedMinutes: elMin,
                        progressRatio: +progressRatio.toFixed(3),
                        winTrainTop1Pct: +((winTop1 / Math.max(1, winSteps)) * 100).toFixed(2),
                        winTrainUnsatPct: +((winUnsat / Math.max(1, winSteps)) * 100).toFixed(2),
                        winSmtBackpropHits: winSmtHits,
                        probeValTop1Pct: probeVal.top1AccPct,
                        probeValTop5Pct: probeVal.top5RecallPct,
                        probeValUnsatPct: probeVal.marginUnsatPct,
                        alpha: [0, 0, 0],
                        staticHighwayDisabled: true,
                        tileDiv: this.mlpDiv,
                        maxLoopsCap: this.maxDynamicLoops,
                        actualLoops: [probeVal.encLoops, probeVal.decLoops],
                        gHarmonicRung: this.gHarmonicRung,
                        actions: microActions
                    };
                    microTelemetryLogs.push(microRow);
                    if (logEpochProgress) {
                        console.log(
                            `  [Micro-Step ep=${ep} batch=${bPerm + 1}/${numBatches} | ${elMin}m] winTrainTop1=${microRow.winTrainTop1Pct}% winUNSAT=${microRow.winTrainUnsatPct}% gpuGhilBwd=${winSmtHits} | probeValTop1=${probeVal.top1AccPct}% probeTop5=${probeVal.top5RecallPct}% probeUNSAT=${probeVal.marginUnsatPct}% | alpha=[0,0,0] tileDiv=${this.mlpDiv} actualLoops=(${probeVal.encLoops},${probeVal.decLoops})<=${this.maxDynamicLoops} ugRung=${this.gHarmonicRung}`
                        );
                    }
                    winSteps = 0;
                    winTop1 = 0;
                    winUnsat = 0;
                    winSmtHits = 0;
                }
            }

            // --- END-OF-EPOCH SELF-LEARNING GPU GHIL CIRCUIT DISCOVERY & FORMAL UNSAT DIFFUSION ---
            let epochNewCircuitReport = null;
            let gpuCircuitTriggerTotal = 0;
            {
                const tEnc = dev.createCommandEncoder();
                tEnc.copyBufferToBuffer(arena.ghilViolationTelemetryBuf, 0, arena.ghilTelemetryReadBuf, 0, 2064 * 4);
                dev.queue.submit([tEnc.finish()]);
                await arena.ghilTelemetryReadBuf.mapAsync(GPUMapMode.READ, 0, 2064 * 4);
                const telemetryU32 = new Uint32Array(arena.ghilTelemetryReadBuf.getMappedRange(0, 2064 * 4).slice(0));
                arena.ghilTelemetryReadBuf.unmap();
                for (let cid = 0; cid < 16; cid++) gpuCircuitTriggerTotal += telemetryU32[2048 + cid] >>> 0;

                const newCkt = await this.tokenizer.syntaxIrController.discoverAndSynthesizeEpochGhilCircuit(dev, telemetryU32, ep);
                if (newCkt) {
                    dev.queue.writeBuffer(arena.ghilCircuitBankBuf, 0, this.tokenizer.syntaxIrController.exportGpuGhilCircuitBankU32());
                    epochNewCircuitReport = {
                        epoch: ep,
                        cid: newCkt.cid,
                        name: newCkt.name,
                        coreName: newCkt.coreName,
                        featureBankId: newCkt.featureBankId,
                        featureBankName: newCkt.featureBankName,
                        activeCellsUsed: newCkt.activeCellsUsed,
                        qualifiedStake: newCkt.qualifiedStake,
                        roundTripBitExactParity: newCkt.roundTripBitExactParity,
                        penaltyGainI32: newCkt.penaltyGainI32,
                        totalEmpiricalViolationsTargeted: newCkt.totalEmpiricalViolationsTargeted,
                        coveredViolationCells: newCkt.coveredViolationCells,
                        compileWallMs: newCkt.compileWallMs
                    };
                    learnedCircuitEvents.push(epochNewCircuitReport);
                }
            }

            await this._syncTiedTileCodebookGpuToHost();
            packedVal = this._packSplitDatasetFlat(validationPairs, maxValSentences, { enableMaskedDraftTraining: false });
            packedValProbe = this._packSplitDatasetFlat(validationPairs, Math.min(180, maxValSentences), { enableMaskedDraftTraining: false });

            const { actions } = await this._calibrateDynamicLoopDepthAndRangeGPU(packedValProbe, computeBatch);
            if (epochNewCircuitReport) {
                actions.push(`SYNTH_GPU_GHIL_CIRCUIT(#${epochNewCircuitReport.cid}:${epochNewCircuitReport.name},stake:CONFIRMED_UNSAT,errs:${epochNewCircuitReport.totalEmpiricalViolationsTargeted})`);
            }
            const valMetrics = await this.evaluatePackedDatasetGPU(packedVal, { batchSize: computeBatch });

            const epMs = +(performance.now() - epT0).toFixed(1);
            const elapsedTotalMin = +((performance.now() - trainRunStartT0) / 60000).toFixed(2);
            const curCompositeScore = valMetrics.top1AccPct * 1000 + valMetrics.top5RecallPct * 250 + valMetrics.marginUnsatPct * 400;

            let isNewBest = false;
            if (
                valMetrics.top1AccPct > bestValTop1 ||
                (valMetrics.top1AccPct === bestValTop1 && curCompositeScore > bestPureCompositeScore)
            ) {
                isNewBest = true;
                bestPureCompositeScore = curCompositeScore;
            }

            if (!isNewBest && this.gHarmonicRung < 55) {
                this._restoreBestWeightsToActiveGPU();
                await this._syncTiedTileCodebookGpuToHost({ normalizeRows: false });
                const prevRung = this.gHarmonicRung;
                this.gHarmonicRung = Math.min(55, this.gHarmonicRung + 5);
                ugCode = this._quantizeLrDivWithUGloatGHarmonic(lrDivCode, this.gHarmonicRung);
                ugLoop = this._quantizeLrDivWithUGloatGHarmonic(lrDivLoop, this.gHarmonicRung);
                ugIn = this._quantizeLrDivWithUGloatGHarmonic(lrDivIn, this.gHarmonicRung);
                curLrCode = ugCode.lrDiv;
                curLrLoop = ugLoop.lrDiv;
                curLrIn = ugIn.lrDiv;
                const decayAct = `UGLOAT_GHARMONIC_PLATEAU_DECAY(rung:${prevRung}->${this.gHarmonicRung}, den:${89 + this.gHarmonicRung}, lrDivs:[${curLrCode},${curLrLoop},${curLrIn}])`;
                actions.push(decayAct);
                ugloatHarmonicDecayEvents.push({
                    epoch: ep,
                    prevRung,
                    newRung: this.gHarmonicRung,
                    gHarmonicDenom: 89 + this.gHarmonicRung,
                    qGoldenOctave: ugCode.qGoldenOctave,
                    uLrCodeHex: ugCode.uLrHex,
                    uRecipCodeHex: ugCode.uRecipHex,
                    lrDivs: [curLrCode, curLrLoop, curLrIn]
                });
            }
            if (actions.length > 0) {
                calibrationEvents.push({ epoch: ep, batch: numBatches, actions });
            }

            if (isNewBest) {
                bestValTop1 = valMetrics.top1AccPct;
                bestValHinge = valMetrics.meanHingeLossSub252;
                bestLoopState = [0, 0, 0, this.mlpDiv, this.maxDynamicLoops, this.maxDynamicLoops];
                this._snapshotCurrentWeightsToBestGPU();
            }

            if (saveWeightsBasePath) {
                if (isNewBest) {
                    savedBestCheckpointReport = await this.saveWeightsToDisk(`${saveWeightsBasePath}_best`, {
                        epoch: ep,
                        elapsedMinutes: elapsedTotalMin,
                        pureNeuralZeroHighway: true,
                        valTop1AccPct: valMetrics.top1AccPct,
                        valTop5RecallPct: valMetrics.top5RecallPct,
                        valMarginUnsatPct: valMetrics.marginUnsatPct
                    });
                }
                savedLatestCheckpointReport = await this.saveWeightsToDisk(`${saveWeightsBasePath}_latest`, {
                    epoch: ep,
                    elapsedMinutes: elapsedTotalMin,
                    pureNeuralZeroHighway: true,
                    valTop1AccPct: valMetrics.top1AccPct,
                    valMarginUnsatPct: valMetrics.marginUnsatPct
                });
            }

            // --- PER-EPOCH LIVE 2-PASS DRAFT + GPU-GHIL INFERENCE SHOWCASE ---
            let epochShowcaseSamples = [];
            if (showcaseSampleList.length > 0) {
                const frList = showcaseSampleList.map((p) => p.fr);
                const smt2Pass = await this.translateBatchWithFrontierSMT(frList, { enforceFrontierSmt: true });
                const raw1Pass = await this.translateBatchWithFrontierSMT(frList, { enforceFrontierSmt: false, enableSecondPassDraft: false });
                epochShowcaseSamples = showcaseSampleList.map((p, idx) => ({
                    fr: p.fr,
                    refEn: p.en,
                    pass1DraftEn: smt2Pass[idx].pass1Draft,
                    pass2JazzedEn: smt2Pass[idx].translation,
                    rawNeuralEn: raw1Pass[idx].translation,
                    pass2TokenRevisions: smt2Pass[idx].pass2TokenRevisions,
                    pass2NeuralSeamSwaps: smt2Pass[idx].pass2NeuralSeamSwaps,
                    gpuInterCoderSeamCrossings: smt2Pass[idx].gpuInterCoderSeamCrossings
                }));
                epochInferenceShowcases.push({ epoch: ep, elapsedMinutes: elapsedTotalMin, samples: epochShowcaseSamples });
            }

            const avgTrainEncLoops = +(epEncLoopsSum / Math.max(1, numBatches)).toFixed(2);
            const avgTrainDecLoops = +(epDecLoopsSum / Math.max(1, numBatches)).toFixed(2);
            const rowLog = {
                epoch: ep,
                elapsedMinutes: elapsedTotalMin,
                mixedCorpusWindow: true,
                pureNeuralZeroHighway: true,
                unblinded16SlotGpuSeam: true,
                twoPassNeuralDraftRefinement: true,
                twoStageUntiedPlusBanachHybrid: true,
                maxDynamicLoops: this.maxDynamicLoops,
                avgTrainEncLoops,
                avgTrainDecLoops,
                trainEncEarlyHaltBatches: epEncEarlyHaltBatches,
                trainDecEarlyHaltBatches: epDecEarlyHaltBatches,
                valAvgEncLoops: valMetrics.encLoops,
                valAvgDecLoops: valMetrics.decLoops,
                effectiveEncoderLayers: valMetrics.effectiveEncoderLayers,
                effectiveDecoderLayers: valMetrics.effectiveDecoderLayers,
                parallelStreamsPerSide: this.numStreams,
                streamDim: this.streamDim,
                tileCodeDim: this.tileCodeDim,
                totalDenseParameters: this.totalDenseParameters,
                encoderDecoderParameters: this.encoderDecoderParameters,
                untiedStage1Parameters: this.untiedStage1Parameters,
                interCoderSeamParameters: this.interCoderSeamParameters,
                sourceCodebookParameters: this.sourceCodebookParameters,
                tiedCodebookParameters: this.tiedCodebookParameters,
                activeGpuGhilCircuitsCount: this.tokenizer.syntaxIrController.activeGhilCircuits.length,
                gpuGhilTeacherTriggersInEpoch: gpuCircuitTriggerTotal,
                newlySynthesizedGhilCircuit: epochNewCircuitReport,
                gHarmonicRung: this.gHarmonicRung,
                gHarmonicDenom: 89 + this.gHarmonicRung,
                uLrCodeHex: ugCode.uLrHex,
                uRecipCodeHex: ugCode.uRecipHex,
                lrDivs: [curLrCode, curLrLoop, curLrIn],
                alphaDirect: [0, 0, 0],
                tileDiv: this.mlpDiv,
                epochWallMs: epMs,
                trainSteps: N,
                trainRealTokens: trainRealCount,
                outputMacroSlots: macroSlots,
                maskedDraftBidirectionalSteps: packedTrain.maskedDraftBidirectionalSteps,
                smtBackpropCounterexampleUpdates: trainSmtViolHits,
                hamiltonianCellsEvaluatedGPU: (N * macroSlots + packedVal.numSteps * macroSlots) * this.numVocab,
                trainMeanHingeSub252: Number(trainHinge / BigInt(Math.max(1, trainRealCount))),
                trainTop1AccPct: +((trainTop1 / Math.max(1, trainRealCount)) * 100).toFixed(2),
                trainMarginUnsatPct: +((trainMarginUnsat / Math.max(1, trainRealCount)) * 100).toFixed(2),
                valMeanHingeSub252: valMetrics.meanHingeLossSub252,
                valTop1AccPct: valMetrics.top1AccPct,
                valTop5RecallPct: valMetrics.top5RecallPct,
                valMarginUnsatPct: valMetrics.marginUnsatPct,
                valColdWipedPct: valMetrics.coldSourceTokensWipedPct,
                actions,
                metalArenaMB: arena.totalMetalMB
            };
            epochLogs.push(rowLog);
            if (logEpochProgress) {
                console.log(
                    `\n[Epoch ${ep} | ${elapsedTotalMin}m | ${(epMs / 1000).toFixed(1)}s] loops=(tr:${avgTrainEncLoops}/${avgTrainDecLoops},val:${valMetrics.encLoops}/${valMetrics.decLoops}) ugRung=${this.gHarmonicRung}(lrDivs:[${curLrCode},${curLrLoop},${curLrIn}]) tileDiv=${this.mlpDiv} alpha=[0,0,0] gpuCircuits=${rowLog.activeGpuGhilCircuitsCount}(trigs:${gpuCircuitTriggerTotal},bwd:${trainSmtViolHits}) | trainTop1=${rowLog.trainTop1AccPct}% | valTop1=${rowLog.valTop1AccPct}% (best=${bestValTop1}%) valTop5=${rowLog.valTop5RecallPct}% valUNSAT=${rowLog.valMarginUnsatPct}%`
                );
                if (epochNewCircuitReport) {
                    const topCellsStr = epochNewCircuitReport.coveredViolationCells
                        .slice(0, 4)
                        .map((c) => `(${c.ctxA}->${c.candB}:err=${c.errHits},gold=${c.goldHits})`)
                        .join(', ');
                    console.log(
                        `  [New Self-Learned GPU GHIL Circuit #${epochNewCircuitReport.cid}] ${epochNewCircuitReport.name} (core=${epochNewCircuitReport.coreName}, cells=${epochNewCircuitReport.activeCellsUsed}, stake=${epochNewCircuitReport.qualifiedStake ? 'CONFIRMED_UNSAT_100%' : 'PARTIAL'}, pen=+${epochNewCircuitReport.penaltyGainI32}, targetedErrs=${epochNewCircuitReport.totalEmpiricalViolationsTargeted}) hotTransitions=[${topCellsStr}]`
                    );
                }
                for (let sIdx = 0; sIdx < epochShowcaseSamples.length; sIdx++) {
                    const sc = epochShowcaseSamples[sIdx];
                    console.log(`  [Epoch ${ep} Sample #${sIdx + 1}] FR          : ${sc.fr}`);
                    console.log(`                     REF EN      : ${sc.refEn}`);
                    console.log(`                     PASS-1 DRAFT: ${sc.pass1DraftEn}`);
                    console.log(`                     PASS-2 JAZZ : ${sc.pass2JazzedEn} (rev=${sc.pass2TokenRevisions}, swaps=${sc.pass2NeuralSeamSwaps}, seamCross=${sc.gpuInterCoderSeamCrossings})`);
                    console.log(`                     RAW NEURAL  : ${sc.rawNeuralEn}`);
                }
            }
        }

        if (saveWeightsBasePath) {
            const totalMinutesFinal = +((performance.now() - trainRunStartT0) / 60000).toFixed(2);
            savedLatestCheckpointReport = await this.saveWeightsToDisk(`${saveWeightsBasePath}_latest`, {
                totalEpochsCompleted: ep,
                elapsedMinutes: totalMinutesFinal
            });
        }

        this.alphaDirect[0] = 0;
        this.alphaDirect[1] = 0;
        this.alphaDirect[2] = 0;
        this.mlpDiv = bestLoopState[3];
        this.encLoops = this.maxDynamicLoops;
        this.decLoops = this.maxDynamicLoops;
        dev.queue.writeBuffer(
            arena.alphaBuf,
            0,
            new Int32Array([0, 0, 0, bestLoopState[3], 0])
        );
        this._restoreBestWeightsToActiveGPU();
        await this._syncTiedTileCodebookGpuToHost();

        if (saveWeightsBasePath) {
            const totalMinutesFinal = +((performance.now() - trainRunStartT0) / 60000).toFixed(2);
            savedBestCheckpointReport = await this.saveWeightsToDisk(`${saveWeightsBasePath}_best`, {
                totalEpochsCompleted: ep,
                elapsedMinutes: totalMinutesFinal,
                pureNeuralZeroHighway: true,
                bestValidationTop1AccPct: bestValTop1,
                bestValidationHingeSub252: bestValHinge
            });
        }

        const hm = Math.max(1, this.loopHaltingStats.batchesMeasured);
        return {
            tokenizerStats: tokStats,
            ghilGrammarDiffusionReport: this.tokenizer.syntaxIrController.ghilCompileReport,
            synthesizedGrammarVerilogRTL: this.tokenizer.syntaxIrController.synthesizedVerilogRTL,
            learnedEpochCircuits: learnedCircuitEvents,
            epochInferenceShowcases,
            smtAutoInitReport: this.smtAutoInitReport,
            resumedFromDiskReport,
            savedWeightsReport: savedBestCheckpointReport || savedLatestCheckpointReport,
            savedLatestWeightsReport: savedLatestCheckpointReport,
            totalEpochsCompleted: ep,
            totalTrainWallMinutes: +((performance.now() - trainRunStartT0) / 60000).toFixed(2),
            totalDenseParameters: this.totalDenseParameters,
            encoderDecoderParameters: this.encoderDecoderParameters,
            untiedStage1Parameters: this.untiedStage1Parameters,
            interCoderSeamParameters: this.interCoderSeamParameters,
            sourceCodebookParameters: this.sourceCodebookParameters,
            tiedCodebookParameters: this.tiedCodebookParameters,
            encoderDecoderSharePct: +((this.encoderDecoderParameters / this.totalDenseParameters) * 100).toFixed(2),
            parallelStreamsPerSide: this.numStreams,
            streamDim: this.streamDim,
            hidDim: this.hidDim,
            tileCodeDim: this.tileCodeDim,
            srcWinSlots: this.srcWinSlots,
            decWinSlots: this.decWinSlots,
            unblinded16SlotGpuSeamActive: true,
            twoPassNeuralDraftRefinementActive: true,
            gpuResidentSelfLearningGhilActive: true,
            zeroAtomic16x16TiledGemmGradActive: true,
            maxDynamicLoops: this.maxDynamicLoops,
            encLoops: +(this.loopHaltingStats.sumActualEncLoops / hm).toFixed(2),
            decLoops: +(this.loopHaltingStats.sumActualDecLoops / hm).toFixed(2),
            twoStageUntiedPlusBanachHybrid: true,
            exactFixedPointLoopHaltingActive: true,
            loopHaltingTelemetry: {
                maxLoopsCap: this.maxDynamicLoops,
                batchesMeasured: this.loopHaltingStats.batchesMeasured,
                avgActualEncLoops: +(this.loopHaltingStats.sumActualEncLoops / hm).toFixed(2),
                avgActualDecLoops: +(this.loopHaltingStats.sumActualDecLoops / hm).toFixed(2),
                encEarlyHalts: this.loopHaltingStats.encEarlyHalts,
                decEarlyHalts: this.loopHaltingStats.decEarlyHalts,
                lastEncActiveStreamsByLoop: this.loopHaltingStats.lastEncActiveStreamsByLoop,
                lastDecActiveStreamsByLoop: this.loopHaltingStats.lastDecActiveStreamsByLoop
            },
            ugloatGHarmonicDecayActive: true,
            ugloatGHarmonicReport: {
                ugloatMode: this.ugloatHarmonicCfg.mode,
                ugloatWidthBits: this.ugloatHarmonicCfg.width,
                gHarmonicOffsetA: this.gHarmonicQuantizer.offsetA,
                gHarmonicRangeP: this.gHarmonicQuantizer.rangeP,
                lnPhiOctaveError: +this.gHarmonicQuantizer.lnPhiError.toExponential(3),
                finalRung: this.gHarmonicRung,
                finalGHarmonicDenom: 89 + this.gHarmonicRung,
                finalULrCodeHex: ugCode.uLrHex,
                finalURecipCodeHex: ugCode.uRecipHex,
                finalLrDivs: [curLrCode, curLrLoop, curLrIn],
                plateauDecayEvents: ugloatHarmonicDecayEvents
            },
            learnedSourceTileCodebookActive: true,
            unfolded256dGpuCodebooksActive: true,
            unfolded640dGpuCodebooksActive: this.tileCodeDim === 640,
            zeroStaticReadoutHighwayFromStep0: true,
            effectiveEncoderLayers: this.effectiveEncoderLayers,
            effectiveDecoderLayers: this.effectiveDecoderLayers,
            zeroLayerLocking: true,
            zeroFlatVocabReadoutWall: true,
            weightTiedInputOutputTileCodebook: true,
            endToEndBpttAllLayers: true,
            fullBatchWeightGradientsActive: true,
            staticHighwayZeroedAtEnd: true,
            smtInBackpropActive: true,
            top3MultiRivalHingeActive: true,
            uniformShardInterleavingActive: true,
            totalSmtBackpropHits,
            finalTileDiv: bestLoopState[3],
            metalArenaAllocatedMB: arena.totalMetalMB,
            totalTrainShardsStreamed: 1 + (extraTrainShards?.length || 0),
            totalUniqueTrainSentences: allAvailableTrainPairs.length,
            totalTrainStepsPerEpoch: N,
            totalValSteps: packedVal.numSteps,
            finalHighwayAlpha: bestLoopState,
            calibrationEvents,
            microOptimizationEvents: microTelemetryLogs,
            microTelemetryLogs,
            pretrainValidation: valEpoch0,
            bestValidationTop1AccPct: bestValTop1,
            epochLogs
        };
    }

    /**
     * Helper: Runs kernel_select_topk_decode on Dawn Metal and reads back compact 24-word (96-byte) rows!
     */
    async _selectTopKDecodeGPU(B, { applyGhil = true } = {}) {
        const arena = this._gpuArena;
        const dev = this.device;
        const uniDec = this._buildUniformWords(B, { applyGhil });
        dev.queue.writeBuffer(arena.uniBuf, 0, uniDec);
        const enc = dev.createCommandEncoder();
        const pass = enc.beginComputePass();
        pass.setPipeline(arena.pipeSelectTopkDecode);
        pass.setBindGroup(0, arena.bgSelectTopkDecode);
        pass.dispatchWorkgroups(Math.max(1, Math.ceil(B / 128)));
        pass.end();
        enc.copyBufferToBuffer(arena.decodeTopkOutBuf, 0, arena.decodeTopkReadBuf, 0, B * 24 * 4);
        dev.queue.submit([enc.finish()]);

        await arena.decodeTopkReadBuf.mapAsync(GPUMapMode.READ, 0, B * 24 * 4);
        const out = new Int32Array(arena.decodeTopkReadBuf.getMappedRange(0, B * 24 * 4).slice(0));
        arena.decodeTopkReadBuf.unmap();
        return out;
    }

    /**
     * 2-Pass Batched Dawn Metal GPU Translation ("Jazzing It Up" Over the English Draft + GPU-Resident GHIL Circuits!):
     *   - ZERO CPU pre-swapper crutch (enableCpuPreSwap = false!).
     *   - ZERO post-decode CPU solvePhraseWindowOrderingSMT permutation crutch!
     *   - Pass 1: Causal batched GPU decoding through the unblinded 16-slot GPU Inter-Coder Seam + GPU Top-8 GHIL filter.
     *   - Pass 2: Parallel batched GPU bidirectional forward pass over all draft token positions supplying concrete
     *     English right-hand draft lookahead [y_{t+1}^{(1)}, y_{t+2}^{(1)}] into decWinIds[4..5] to revise clunkers
     *     (pass2TokenRevisions) and perform neural+GHIL energy-lowering adjacent pair swaps (pass2NeuralSeamSwaps)!
     */
    async translateBatchWithFrontierSMT(frTexts, {
        maxLenRatio = 1.25,
        enforceFrontierSmt = true,
        enableSecondPassDraft = true
    } = {}) {
        const totalSents = frTexts.length;
        if (totalSents === 0) return [];
        const arena = this._ensureMetalGpuArena();
        const dev = this.device;
        const macroSlots = this.outputMacroSlots || 1;
        const chunkCap = Math.max(1, Math.min(arena.maxDecodeBatch, Math.floor(arena.computeBatchCap / macroSlots)));
        const SrcWSlots = this.srcWinSlots;
        const DecWSlots = this.decWinSlots;
        const MetaD = this.metaDim;
        const synCtrl = this.tokenizer.syntaxIrController;
        const leakSet = synCtrl.tgtUntranslatedLeakIds;
        const bracketSet = synCtrl.tgtQuoteAndBracketIds;
        const clauseTermSet = synCtrl.tgtClauseTerminalIds;
        const allResults = [];

        const renderSurfaceAtomsFromCoreDraft = (st, coreTokens) => {
            const outAtoms = [];
            let curQ = 0;
            let curP = 0;
            const closedQ = new Set();
            const closedP = new Set();
            let qEnf = 0;
            for (let t = 0; t < coreTokens.length; t++) {
                const tk = coreTokens[t];
                let nextQ = tk.quoteSpanId || 0;
                let nextP = tk.parenSpanId || 0;
                if (nextQ > 0 && closedQ.has(nextQ)) nextQ = 0;
                if (nextP > 0 && closedP.has(nextP)) nextP = 0;

                if (enforceFrontierSmt) {
                    if (curQ > 0 && synCtrl.evalSpanBracketTransitionCircuit(curQ, nextQ) !== 0) {
                        closedQ.add(curQ);
                        outAtoms.push('"');
                        curQ = 0;
                        qEnf++;
                    }
                    if (curP > 0 && synCtrl.evalSpanBracketTransitionCircuit(curP, nextP) !== 0) {
                        closedP.add(curP);
                        outAtoms.push(')');
                        curP = 0;
                        qEnf++;
                    }
                    if (nextP > 0 && synCtrl.evalSpanBracketTransitionCircuit(curP, nextP) !== 0) {
                        outAtoms.push('(');
                        curP = nextP;
                        qEnf++;
                    }
                    if (nextQ > 0 && synCtrl.evalSpanBracketTransitionCircuit(curQ, nextQ) !== 0) {
                        outAtoms.push('"');
                        curQ = nextQ;
                        qEnf++;
                    }
                }

                let surf = tk.fixedSurface || this.tokenizer.tgtCasedCanonical[tk.id] || this.tokenizer.tgtIdToTok[tk.id] || '';
                if (tk.id === SEQ_SPECIAL_IDS.NUM_COPY && outAtoms.length > 0 && /^\d{1,3}$/.test(outAtoms[outAtoms.length - 1]) && /^\d{3}/.test(surf)) {
                    outAtoms.push(',');
                }
                if (outAtoms.length === 0 && surf.length > 0) {
                    surf = surf[0].toUpperCase() + surf.slice(1);
                }
                outAtoms.push(surf);
            }
            if (enforceFrontierSmt) {
                if (curQ > 0) { outAtoms.push('"'); qEnf++; }
                if (curP > 0) { outAtoms.push(')'); qEnf++; }
                if (outAtoms.length > 0) {
                    const termPunct = st.encSrc.spanInfo?.terminalPunctAtom || '';
                    const lastAtom = outAtoms[outAtoms.length - 1];
                    if (termPunct) {
                        if (/^[.!?,;:]$/.test(lastAtom)) outAtoms[outAtoms.length - 1] = termPunct;
                        else outAtoms.push(termPunct);
                    }
                }
            }
            return { atoms: outAtoms, quoteParenEnforcements: qEnf };
        };

        for (let baseS = 0; baseS < totalSents; baseS += chunkCap) {
            const slice = frTexts.slice(baseS, baseS + chunkCap);
            const S = slice.length;
            const states = slice.map((txt) => {
                const encSrc = this.tokenizer.encodeSourceSentenceToTileStack(txt); // enableCpuPreSwap = false!
                const Lf = encSrc.sourceTiles.length;
                let openPortTotal = 0;
                for (let i = 0; i < Lf; i++) {
                    if (!encSrc.sourceTiles[i].isFissionAffix && encSrc.sourceTiles[i].openCoveragePort) {
                        openPortTotal++;
                    }
                }
                const targetBudget = Math.max(openPortTotal + 1, Math.ceil(openPortTotal * 1.15) + 1);
                return {
                    encSrc,
                    Lf,
                    initialOpenPortTiles: openPortTotal,
                    done: Lf === 0,
                    covered: new Uint8Array(Lf),
                    maxSteps: Math.max(2, Math.min(this.enableLearnedGoldenCursor ? this.maxGoldenSeqLen : 72, Math.min(Math.ceil(Lf * maxLenRatio) + 1, targetBudget))),
                    coreDraft: [], // [{ id, fixedSurface, quoteSpanId, parenSpanId, coveredBefore, stepIdx }]
                    activeQuoteSpanId: 0,
                    activeParenSpanId: 0,
                    recentNonStopIds: [],
                    numCursor: 0,
                    entCursor: 0,
                    tgtHistory4: [SEQ_SPECIAL_IDS.BOS, SEQ_SPECIAL_IDS.BOS, SEQ_SPECIAL_IDS.BOS, SEQ_SPECIAL_IDS.BOS],
                    smtRefutations: 0,
                    gpuInterCoderSeamCrossings: 0,
                    pass2TokenRevisions: 0,
                    pass2NeuralSeamSwaps: 0,
                    totalColdWiped: 0,
                    totalSourceChecked: 0,
                    lastStepMeta: null
                };
            });

            const globalMaxSteps = states.reduce((m, s) => Math.max(m, s.maxSteps), 0);
            const FFSlots = this.farFieldSlots;
            const SeqStride = this.goldenSeqStride;
            const stepSrcWinIds = new Int32Array(S * SrcWSlots).fill(-1);
            const stepEncMeta = new Int32Array(S * MetaD);
            const stepDecWinIds = new Int32Array(S * DecWSlots).fill(-1);
            const stepDecMeta = new Int32Array(S * MetaD);
            const stepEncFF = new Int32Array(S * FFSlots).fill(-1);
            const stepDecFF = new Int32Array(S * FFSlots).fill(-1);
            const stepSrcSeq = this.enableLearnedGoldenCursor ? new Int32Array(S * SeqStride) : null;
            const stepDecSeq = this.enableLearnedGoldenCursor ? new Int32Array(S * SeqStride) : null;
            const stepSyntaxU32 = new Uint32Array(S * macroSlots * 2);
            const negDraftIds = new Int32Array(S * macroSlots).fill(-1);

            // ================= PASS 1: CAUSAL GPU DRAFT GENERATION (1-Token OR 4-Token Cold-Stubbed Macro-Tiles!) =================
            for (let step = 0; step < globalMaxSteps; step += macroSlots) {
                const activeIndices = [];
                for (let i = 0; i < S; i++) {
                    const st = states[i];
                    if (!st.done && step < st.maxSteps) {
                        const slot = activeIndices.length;
                        const prefIds = st.coreDraft.length > 0 ? st.coreDraft.map((tk) => tk.id) : null;
                        st.lastStepMeta = this._writeStepEncoderDecoderToFlat(
                            st.encSrc,
                            st.tgtHistory4,
                            step,
                            st.covered,
                            stepSrcWinIds,
                            slot * SrcWSlots,
                            stepEncMeta,
                            slot * MetaD,
                            stepDecWinIds,
                            slot * DecWSlots,
                            stepDecMeta,
                            slot * MetaD,
                            stepSyntaxU32,
                            slot * macroSlots * 2,
                            st.activeQuoteSpanId,
                            st.activeParenSpanId,
                            null,
                            prefIds,
                            prefIds ? prefIds.length : 0,
                            stepEncFF,
                            slot * FFSlots,
                            stepDecFF,
                            slot * FFSlots
                        );
                        if (this.enableLearnedGoldenCursor) {
                            this._writeGoldenSeqStepToFlat(
                                st.encSrc, prefIds, prefIds ? prefIds.length : 0, step,
                                stepSrcSeq, slot * SeqStride,
                                stepDecSeq, slot * SeqStride
                            );
                        }
                        if (macroSlots > 1) {
                            const s0 = stepSyntaxU32[slot * macroSlots * 2];
                            const s1 = stepSyntaxU32[slot * macroSlots * 2 + 1];
                            for (let ms = 1; ms < macroSlots; ms++) {
                                stepSyntaxU32[(slot * macroSlots + ms) * 2] = s0;
                                stepSyntaxU32[(slot * macroSlots + ms) * 2 + 1] = s1;
                            }
                        }
                        st.totalColdWiped += st.lastStepMeta.coldWipedCount;
                        st.totalSourceChecked += st.lastStepMeta.totalSourceTiles;
                        activeIndices.push(i);
                    }
                }
                const B = activeIndices.length;
                if (B === 0) break;
                const BOut = B * macroSlots;

                dev.queue.writeBuffer(arena.srcWinIdsBuf, 0, stepSrcWinIds.subarray(0, B * SrcWSlots));
                dev.queue.writeBuffer(arena.encMetaBuf, 0, stepEncMeta.subarray(0, B * MetaD));
                dev.queue.writeBuffer(arena.decWinIdsBuf, 0, stepDecWinIds.subarray(0, B * DecWSlots));
                dev.queue.writeBuffer(arena.decMetaBuf, 0, stepDecMeta.subarray(0, B * MetaD));
                if (this.enableLearnedGoldenCursor) {
                    dev.queue.writeBuffer(arena.srcSeqIdsBuf, 0, stepSrcSeq.subarray(0, B * SeqStride));
                    dev.queue.writeBuffer(arena.decSeqIdsBuf, 0, stepDecSeq.subarray(0, B * SeqStride));
                } else if (this.enableQuantizedFarField640) {
                    dev.queue.writeBuffer(arena.encFarFieldIdsBuf, 0, stepEncFF.subarray(0, B * FFSlots));
                    dev.queue.writeBuffer(arena.decFarFieldIdsBuf, 0, stepDecFF.subarray(0, B * FFSlots));
                }
                dev.queue.writeBuffer(arena.stepSyntaxStateBuf, 0, stepSyntaxU32.subarray(0, BOut * 2));
                dev.queue.writeBuffer(arena.draftCurrIdsBuf, 0, negDraftIds.subarray(0, BOut));

                await this._runForwardEncDecGPU(B, {
                    encLoops: this.maxDynamicLoops,
                    decLoops: this.maxDynamicLoops,
                    useExactHalting: true
                });
                const topkWords = await this._selectTopKDecodeGPU(BOut, { applyGhil: enforceFrontierSmt });

                for (let slot = 0; slot < B; slot++) {
                    const st = states[activeIndices[slot]];
                    for (let ms = 0; ms < macroSlots; ms++) {
                        if (st.done || (step + ms) >= st.maxSteps) break;
                        const curStep = step + ms;
                        const prev = st.tgtHistory4[0];
                        const prevPrev = st.tgtHistory4[1];
                        const ob = (slot * macroSlots + ms) * 24;
                        st.smtRefutations += topkWords[ob + 19] | 0;

                        const totalNums = st.encSrc.numericQueue.length;
                        const totalEnts = st.encSrc.entityQueue.length;
                        const remainingNums = totalNums - st.numCursor;
                        const remainingEnts = totalEnts - st.entCursor;
                        const activeOpenTiles = macroSlots === 1
                            ? st.lastStepMeta.openTiles
                            : st.lastStepMeta.openTiles.filter((ot) => !st.covered[ot.pos]);
                        const openContentCount = activeOpenTiles.length;

                        if (enforceFrontierSmt && curStep > 0 && openContentCount === 0 && remainingNums === 0 && remainingEnts === 0) {
                            st.done = true;
                            break;
                        }

                        const mustForceRemainingNum =
                            remainingNums > 0 &&
                            (st.lastStepMeta.focalTile?.isNum || curStep >= Math.min(st.Lf, st.maxSteps) - remainingNums);
                        const mustForceEntity =
                            !mustForceRemainingNum && remainingEnts > 0 && Boolean(st.lastStepMeta.focalTile?.isEntityCopy);

                        if (!enforceFrontierSmt) {
                            let rawId = topkWords[ob + 16];
                            if (rawId <= 1 || rawId === SEQ_SPECIAL_IDS.UNK) {
                                rawId = SEQ_SPECIAL_IDS.EOS;
                                for (let k = 0; k < 8; k++) {
                                    const cid = topkWords[ob + k];
                                    if (cid >= 2 && cid !== SEQ_SPECIAL_IDS.UNK) {
                                        rawId = cid;
                                        break;
                                    }
                                }
                            }
                            if (rawId === SEQ_SPECIAL_IDS.EOS || rawId <= 1 || rawId === SEQ_SPECIAL_IDS.UNK) {
                                st.done = true;
                                break;
                            }
                            let fixedSurface = null;
                            if (rawId === SEQ_SPECIAL_IDS.NUM_COPY && st.numCursor < totalNums) {
                                fixedSurface = st.encSrc.numericQueue[st.numCursor++];
                            } else if (rawId === SEQ_SPECIAL_IDS.ENTITY_COPY && st.entCursor < totalEnts) {
                                fixedSurface = st.encSrc.entityQueue[st.entCursor++];
                            }
                            const covSnap = new Uint8Array(st.covered);
                            let rawClosePos = st.lastStepMeta.focalTile && !st.covered[st.lastStepMeta.focalTile.pos]
                                ? st.lastStepMeta.focalTile.pos
                                : -1;
                            let bestRawSc = -999999;
                            const rawFocPos = rawClosePos >= 0 ? rawClosePos : curStep;
                            for (const ot of activeOpenTiles) {
                                if (rawId === SEQ_SPECIAL_IDS.NUM_COPY && ot.isNum) { rawClosePos = ot.pos; break; }
                                if (rawId === SEQ_SPECIAL_IDS.ENTITY_COPY && ot.isEntityCopy) { rawClosePos = ot.pos; break; }
                                const affs = ot.zeroShotAffinities || this.tokenizer.srcToTgtAffinities.get(ot.srcId) || [];
                                const hit = affs.find((a) => a.tgtId === rawId);
                                const distPen = Math.abs(ot.pos - rawFocPos) * 8;
                                const sc = hit ? (hit.gainI32 - distPen) : (ot.pos === rawFocPos ? 1 : -1000 - distPen);
                                if (sc > bestRawSc) {
                                    bestRawSc = sc;
                                    rawClosePos = ot.pos;
                                }
                            }
                            if (rawClosePos >= 0) st.covered[rawClosePos] = 1;
                            st.coreDraft.push({
                                id: rawId,
                                fixedSurface,
                                quoteSpanId: 0,
                                parenSpanId: 0,
                                coveredBefore: covSnap,
                                stepIdx: curStep
                            });
                            st.tgtHistory4[3] = st.tgtHistory4[2];
                            st.tgtHistory4[2] = st.tgtHistory4[1];
                            st.tgtHistory4[1] = st.tgtHistory4[0];
                            st.tgtHistory4[0] = rawId;
                            continue;
                        }

                        const cands = [];
                        if (mustForceRemainingNum) {
                            cands.push({ id: SEQ_SPECIAL_IDS.NUM_COPY, e: topkWords[ob + 20] - 256 });
                        }
                        if (mustForceEntity) {
                            cands.push({ id: SEQ_SPECIAL_IDS.ENTITY_COPY, e: topkWords[ob + 21] - 200 });
                        }
                        for (let k = 0; k < 8; k++) {
                            const cid = topkWords[ob + k];
                            const ce = topkWords[ob + 8 + k];
                            if (cid >= 2 && !cands.some((x) => x.id === cid)) {
                                cands.push({ id: cid, e: ce });
                            }
                        }

                        const clauseSealReady = synCtrl.evalClauseTerminalSealCircuit(Math.max(0, openContentCount - 1), 7) > 0;
                        const minStepsBeforeEos = Math.max(1, Math.min(st.initialOpenPortTiles, Math.floor(st.initialOpenPortTiles * 0.78)));
                        const prevSurfaceLow = st.coreDraft.length > 0
                            ? (st.coreDraft[st.coreDraft.length - 1].fixedSurface ||
                               this.tokenizer.tgtCasedCanonical[st.coreDraft[st.coreDraft.length - 1].id] ||
                               this.tokenizer.tgtIdToTok[st.coreDraft[st.coreDraft.length - 1].id] || '').toLowerCase()
                            : '';
                        const tail7 = st.coreDraft.slice(-7).map((x) => x.id);
                        const seenBigrams14 = new Set();
                        const tail14 = st.coreDraft.slice(-14).map((x) => x.id);
                        for (let z = 0; z + 1 < tail14.length; z++) {
                            seenBigrams14.add(tail14[z] * 65536 + tail14[z + 1]);
                        }

                        let chosenId = SEQ_SPECIAL_IDS.EOS;
                        for (const cand of cands) {
                            if (cand.id <= 1 || cand.id === SEQ_SPECIAL_IDS.UNK) continue;
                            if (cand.id === SEQ_SPECIAL_IDS.NUM_COPY && remainingNums <= 0) { st.smtRefutations++; continue; }
                            if (cand.id === SEQ_SPECIAL_IDS.ENTITY_COPY && remainingEnts <= 0) { st.smtRefutations++; continue; }
                            if (mustForceRemainingNum && cand.id !== SEQ_SPECIAL_IDS.NUM_COPY) continue;
                            if (mustForceEntity && cand.id !== SEQ_SPECIAL_IDS.ENTITY_COPY) {
                                const nextEntLow = (st.entCursor < totalEnts ? st.encSrc.entityQueue[st.entCursor] : '').toLowerCase();
                                if (nextEntLow !== prevSurfaceLow) continue;
                            }
                            if (cand.id === SEQ_SPECIAL_IDS.EOS) {
                                const tooEarly =
                                    remainingNums > 0 ||
                                    remainingEnts > 0 ||
                                    curStep === 0 ||
                                    (openContentCount > Math.max(1, Math.floor(st.initialOpenPortTiles * 0.22)) && curStep < minStepsBeforeEos);
                                if (tooEarly) { st.smtRefutations++; continue; }
                                chosenId = SEQ_SPECIAL_IDS.EOS;
                                break;
                            }
                            if (bracketSet.has(cand.id) || leakSet.has(cand.id)) { st.smtRefutations++; continue; }
                            let candSurfLow = (this.tokenizer.tgtCasedCanonical[cand.id] || this.tokenizer.tgtIdToTok[cand.id] || '').toLowerCase();
                            if (cand.id === SEQ_SPECIAL_IDS.NUM_COPY && st.numCursor < totalNums) {
                                candSurfLow = st.encSrc.numericQueue[st.numCursor].toLowerCase();
                            } else if (cand.id === SEQ_SPECIAL_IDS.ENTITY_COPY && st.entCursor < totalEnts) {
                                candSurfLow = st.encSrc.entityQueue[st.entCursor].toLowerCase();
                            }
                            if (cand.id !== SEQ_SPECIAL_IDS.NUM_COPY && prevSurfaceLow && candSurfLow === prevSurfaceLow) {
                                st.smtRefutations++;
                                continue;
                            }
                            if (clauseTermSet.has(cand.id)) {
                                const srcTerm = st.encSrc.spanInfo?.terminalPunctAtom || '';
                                if (!clauseSealReady || curStep < minStepsBeforeEos || !srcTerm || candSurfLow !== srcTerm) {
                                    st.smtRefutations++;
                                    continue;
                                }
                            }
                            const isPunct = /^[^\p{L}\p{N}]+$/u.test(candSurfLow);
                            if (cand.id >= 6 && !isPunct) {
                                let cnt7 = 0;
                                for (const wid of tail7) if (wid === cand.id) cnt7++;
                                if (cnt7 >= 2 || (prev >= 6 && seenBigrams14.has(prev * 65536 + cand.id)) || st.recentNonStopIds.includes(cand.id)) {
                                    st.smtRefutations++;
                                    continue;
                                }
                                if (st.coreDraft.length >= 3 && cand.id === prevPrev && st.coreDraft[st.coreDraft.length - 3].id === prev) {
                                    st.smtRefutations++;
                                    continue;
                                }
                            }
                            chosenId = cand.id;
                            break;
                        }

                        if (chosenId === SEQ_SPECIAL_IDS.EOS && mustForceRemainingNum) {
                            chosenId = SEQ_SPECIAL_IDS.NUM_COPY;
                        }
                        if (chosenId === SEQ_SPECIAL_IDS.EOS || chosenId <= 1 || chosenId === SEQ_SPECIAL_IDS.UNK) {
                            st.done = true;
                            break;
                        }

                        const covBefore = new Uint8Array(st.covered);
                        const firstOpenPos = activeOpenTiles.length > 0 ? activeOpenTiles[0].pos : -1;
                        let closeIdx = -1;
                        let bestScore = -999999;
                        let alignedTile = null;
                        const focPosNow = st.lastStepMeta.focalTile ? st.lastStepMeta.focalTile.pos : curStep;
                        for (const ot of activeOpenTiles) {
                            if (chosenId === SEQ_SPECIAL_IDS.NUM_COPY && ot.isNum) {
                                closeIdx = ot.pos; alignedTile = ot; break;
                            }
                            if (chosenId === SEQ_SPECIAL_IDS.ENTITY_COPY && ot.isEntityCopy) {
                                closeIdx = ot.pos; alignedTile = ot; break;
                            }
                            const affs = ot.zeroShotAffinities || this.tokenizer.srcToTgtAffinities.get(ot.srcId) || [];
                            const hit = affs.find((a) => a.tgtId === chosenId);
                            const distPen = Math.abs(ot.pos - focPosNow) * 8;
                            const sc = hit ? (hit.gainI32 - distPen) : (ot.pos === focPosNow ? 1 : -1000 - distPen);
                            if (sc > bestScore) {
                                bestScore = sc;
                                closeIdx = ot.pos;
                                alignedTile = ot;
                            }
                        }
                        if (closeIdx > firstOpenPos && firstOpenPos >= 0) {
                            st.gpuInterCoderSeamCrossings++;
                        }
                        if (closeIdx >= 0) st.covered[closeIdx] = 1;

                        let fixedSurface = null;
                        if (chosenId === SEQ_SPECIAL_IDS.NUM_COPY && st.numCursor < totalNums) {
                            fixedSurface = st.encSrc.numericQueue[st.numCursor++];
                        } else if (chosenId === SEQ_SPECIAL_IDS.ENTITY_COPY && st.entCursor < totalEnts) {
                            fixedSurface = st.encSrc.entityQueue[st.entCursor++];
                        }

                        const qSpan = alignedTile ? (alignedTile.quoteSpanId || 0) : 0;
                        const pSpan = alignedTile ? (alignedTile.parenSpanId || 0) : 0;
                        st.activeQuoteSpanId = qSpan;
                        st.activeParenSpanId = pSpan;

                        st.coreDraft.push({
                            id: chosenId,
                            fixedSurface,
                            quoteSpanId: qSpan,
                            parenSpanId: pSpan,
                            coveredBefore: covBefore,
                            stepIdx: curStep
                        });
                        if (chosenId >= 32) {
                            st.recentNonStopIds.push(chosenId);
                            if (st.recentNonStopIds.length > 10) st.recentNonStopIds.shift();
                        }
                        st.tgtHistory4[3] = st.tgtHistory4[2];
                        st.tgtHistory4[2] = st.tgtHistory4[1];
                        st.tgtHistory4[1] = st.tgtHistory4[0];
                        st.tgtHistory4[0] = chosenId;
                    }
                }
            }

            const pass1Renders = states.map((st) => renderSurfaceAtomsFromCoreDraft(st, st.coreDraft));

            // ================= PASS 2: PARALLEL GPU BIDIRECTIONAL DRAFT REFINEMENT ("JAZZING IT UP") =================
            if (enableSecondPassDraft && macroSlots === 1) {
                const jobs = [];
                for (let sIdx = 0; sIdx < S; sIdx++) {
                    const st = states[sIdx];
                    const D = st.coreDraft.length;
                    for (let t = 0; t < D; t++) {
                        const tk = st.coreDraft[t];
                        if (tk.id < 6 || tk.fixedSurface) continue; // preserve exact NUM_COPY & ENTITY_COPY!
                        const h0 = t >= 1 ? st.coreDraft[t - 1].id : SEQ_SPECIAL_IDS.BOS;
                        const h1 = t >= 2 ? st.coreDraft[t - 2].id : SEQ_SPECIAL_IDS.BOS;
                        const h2 = t >= 3 ? st.coreDraft[t - 3].id : SEQ_SPECIAL_IDS.BOS;
                        const h3 = t >= 4 ? st.coreDraft[t - 4].id : SEQ_SPECIAL_IDS.BOS;
                        const r1 = t + 1 < D ? st.coreDraft[t + 1].id : SEQ_SPECIAL_IDS.EOS;
                        const r2 = t + 2 < D ? st.coreDraft[t + 2].id : -1;
                        jobs.push({
                            sIdx,
                            t,
                            currId: tk.id,
                            hist4: [h0, h1, h2, h3],
                            right2: [r1, r2],
                            cov: tk.coveredBefore,
                            qSpan: tk.quoteSpanId,
                            pSpan: tk.parenSpanId
                        });
                    }
                }

                const p2Cap = arena.computeBatchCap;
                const p2SrcWin = new Int32Array(p2Cap * SrcWSlots);
                const p2EncMeta = new Int32Array(p2Cap * MetaD);
                const p2DecWin = new Int32Array(p2Cap * DecWSlots);
                const p2DecMeta = new Int32Array(p2Cap * MetaD);
                const p2EncFF = new Int32Array(p2Cap * FFSlots).fill(-1);
                const p2DecFF = new Int32Array(p2Cap * FFSlots).fill(-1);
                const p2SrcSeq = this.enableLearnedGoldenCursor ? new Int32Array(p2Cap * SeqStride) : null;
                const p2DecSeq = this.enableLearnedGoldenCursor ? new Int32Array(p2Cap * SeqStride) : null;
                const p2Syntax = new Uint32Array(p2Cap * 2);
                const p2CurrIds = new Int32Array(p2Cap);
                const jobResults = new Array(jobs.length);

                for (let jStart = 0; jStart < jobs.length; jStart += p2Cap) {
                    const JB = Math.min(p2Cap, jobs.length - jStart);
                    p2SrcWin.fill(-1, 0, JB * SrcWSlots);
                    p2DecWin.fill(-1, 0, JB * DecWSlots);
                    p2EncFF.fill(-1, 0, JB * FFSlots);
                    p2DecFF.fill(-1, 0, JB * FFSlots);
                    for (let j = 0; j < JB; j++) {
                        const jb = jobs[jStart + j];
                        const st = states[jb.sIdx];
                        const p2PrefIds = st.coreDraft.length > 0 ? st.coreDraft.map((tk) => tk.id) : null;
                        this._writeStepEncoderDecoderToFlat(
                            st.encSrc,
                            jb.hist4,
                            jb.t,
                            jb.cov,
                            p2SrcWin,
                            j * SrcWSlots,
                            p2EncMeta,
                            j * MetaD,
                            p2DecWin,
                            j * DecWSlots,
                            p2DecMeta,
                            j * MetaD,
                            p2Syntax,
                            j * 2,
                            jb.qSpan,
                            jb.pSpan,
                            jb.right2,
                            p2PrefIds,
                            jb.t,
                            p2EncFF,
                            j * FFSlots,
                            p2DecFF,
                            j * FFSlots
                        );
                        if (this.enableLearnedGoldenCursor) {
                            this._writeGoldenSeqStepToFlat(
                                st.encSrc, p2PrefIds, jb.t, jb.t,
                                p2SrcSeq, j * SeqStride,
                                p2DecSeq, j * SeqStride
                            );
                        }
                        p2CurrIds[j] = jb.currId;
                    }

                    dev.queue.writeBuffer(arena.srcWinIdsBuf, 0, p2SrcWin.subarray(0, JB * SrcWSlots));
                    dev.queue.writeBuffer(arena.encMetaBuf, 0, p2EncMeta.subarray(0, JB * MetaD));
                    dev.queue.writeBuffer(arena.decWinIdsBuf, 0, p2DecWin.subarray(0, JB * DecWSlots));
                    dev.queue.writeBuffer(arena.decMetaBuf, 0, p2DecMeta.subarray(0, JB * MetaD));
                    if (this.enableLearnedGoldenCursor) {
                        dev.queue.writeBuffer(arena.srcSeqIdsBuf, 0, p2SrcSeq.subarray(0, JB * SeqStride));
                        dev.queue.writeBuffer(arena.decSeqIdsBuf, 0, p2DecSeq.subarray(0, JB * SeqStride));
                    } else if (this.enableQuantizedFarField640) {
                        dev.queue.writeBuffer(arena.encFarFieldIdsBuf, 0, p2EncFF.subarray(0, JB * FFSlots));
                        dev.queue.writeBuffer(arena.decFarFieldIdsBuf, 0, p2DecFF.subarray(0, JB * FFSlots));
                    }
                    dev.queue.writeBuffer(arena.stepSyntaxStateBuf, 0, p2Syntax.subarray(0, JB * 2));
                    dev.queue.writeBuffer(arena.draftCurrIdsBuf, 0, p2CurrIds.subarray(0, JB));

                    await this._runForwardEncDecGPU(JB, {
                        encLoops: this.maxDynamicLoops,
                        decLoops: this.maxDynamicLoops,
                        useExactHalting: true
                    });
                    const p2Out = await this._selectTopKDecodeGPU(JB, { applyGhil: enforceFrontierSmt });
                    for (let j = 0; j < JB; j++) {
                        const ob = j * 24;
                        const top8Ids = [];
                        const top8Es = [];
                        for (let k = 0; k < 8; k++) {
                            top8Ids.push(p2Out[ob + k]);
                            top8Es.push(p2Out[ob + 8 + k]);
                        }
                        jobResults[jStart + j] = {
                            top8Ids,
                            top8Es,
                            currEffE: p2Out[ob + 18]
                        };
                    }
                }

                // Group Pass-2 bidirectional GPU critiques per sentence:
                //   (A) Neural+GHIL Adjacent Pair-Swap when Pass-2 bidirectional energy favors (y_{t+1}, y_t) over (y_t, y_{t+1})!
                //   (B) Bidirectional Token Revision when a valid non-stuttering candidate lowers energy by >= 16!
                const bySent = new Map();
                for (let idx = 0; idx < jobs.length; idx++) {
                    const jb = jobs[idx];
                    if (!bySent.has(jb.sIdx)) bySent.set(jb.sIdx, new Map());
                    bySent.get(jb.sIdx).set(jb.t, jobResults[idx]);
                }

                for (const [sIdx, posMap] of bySent.entries()) {
                    const st = states[sIdx];
                    const draft = st.coreDraft;
                    const D = draft.length;
                    const touched = new Uint8Array(D);

                    // (A) Pass-2 Neural Bidirectional Pair-Swap Check
                    for (let t = 0; t + 1 < D; t++) {
                        if (touched[t] || touched[t + 1]) continue;
                        const tkA = draft[t];
                        const tkB = draft[t + 1];
                        if (tkA.id < 6 || tkB.id < 6 || tkA.fixedSurface || tkB.fixedSurface) continue;
                        if (tkA.quoteSpanId !== tkB.quoteSpanId || tkA.parenSpanId !== tkB.parenSpanId) continue;
                        const surfA = (this.tokenizer.tgtIdToTok[tkA.id] || '');
                        const surfB = (this.tokenizer.tgtIdToTok[tkB.id] || '');
                        if (/^[^\p{L}]+$/u.test(surfA) || /^[^\p{L}]+$/u.test(surfB)) continue;

                        const resA = posMap.get(t);
                        const resB = posMap.get(t + 1);
                        if (!resA || !resB) continue;

                        const idxBinA = resA.top8Ids.indexOf(tkB.id);
                        const idxAinB = resB.top8Ids.indexOf(tkA.id);
                        const eBA = idxBinA >= 0 ? resA.top8Es[idxBinA] : (resA.currEffE + 12);
                        const eAB = idxAinB >= 0 ? resB.top8Es[idxAinB] : (resB.currEffE + 12);
                        const roleA = synCtrl.tgtRoleTable[tkA.id] ?? 0;
                        const roleB = synCtrl.tgtRoleTable[tkB.id] ?? 0;
                        // GPU GHIL Precedence Race Circuit (cid=0) + Pass-2 Bidirectional Neural Energy Agreement!
                        const ghilSwapDrive = (roleA === 1 && roleB === 2) ? synCtrl.evalPrecedenceRaceCircuit(1, 2, 6) : 0;
                        const swapEnergyGain = (resA.currEffE + resB.currEffE) - (eBA + eAB) + (ghilSwapDrive >= 8 ? 14 : 0);

                        if (swapEnergyGain >= 10) {
                            const leftId = t > 0 ? draft[t - 1].id : -1;
                            const rightId = t + 2 < D ? draft[t + 2].id : -1;
                            if (tkB.id !== leftId && tkA.id !== rightId && tkA.id !== tkB.id) {
                                draft[t] = tkB;
                                draft[t + 1] = tkA;
                                touched[t] = 1;
                                touched[t + 1] = 1;
                                st.pass2NeuralSeamSwaps++;
                            }
                        }
                    }

                    // (B) Pass-2 Bidirectional Clunker Token Revision
                    for (let t = 0; t < D; t++) {
                        if (touched[t]) continue;
                        const tk = draft[t];
                        if (tk.id < 6 || tk.fixedSurface) continue;
                        const res = posMap.get(t);
                        if (!res) continue;
                        const leftId = t > 0 ? draft[t - 1].id : -1;
                        const rightId = t + 1 < D ? draft[t + 1].id : -1;

                        for (let k = 0; k < 4; k++) {
                            const candId = res.top8Ids[k];
                            const candE = res.top8Es[k];
                            if (candId < 6 || candId === tk.id) continue;
                            if (candE + 18 > res.currEffE) break;
                            if (enforceFrontierSmt && (bracketSet.has(candId) || leakSet.has(candId) || clauseTermSet.has(candId))) continue;
                            if (candId === leftId || candId === rightId) continue;
                            let dupCount = 0;
                            for (let u = Math.max(0, t - 5); u <= Math.min(D - 1, t + 5); u++) {
                                if (u !== t && draft[u].id === candId) dupCount++;
                            }
                            if (dupCount >= 1 && candId >= 32) continue;
                            draft[t] = { ...tk, id: candId };
                            touched[t] = 1;
                            st.pass2TokenRevisions++;
                            break;
                        }
                    }
                }
            }

            for (let sIdx = 0; sIdx < S; sIdx++) {
                const st = states[sIdx];
                const pass1Text = detokenizeSurfaceAtoms(pass1Renders[sIdx].atoms);
                const pass2Render = enableSecondPassDraft
                    ? renderSurfaceAtomsFromCoreDraft(st, st.coreDraft)
                    : pass1Renders[sIdx];
                const totalSeamActivity =
                    st.gpuInterCoderSeamCrossings +
                    st.pass2NeuralSeamSwaps +
                    st.pass2TokenRevisions;

                allResults.push({
                    translation: detokenizeSurfaceAtoms(pass2Render.atoms),
                    pass1Draft: pass1Text,
                    emittedAtoms: pass2Render.atoms,
                    smtRefutations: st.smtRefutations,
                    quoteParenSmtEnforcements: pass2Render.quoteParenEnforcements,
                    gpuInterCoderSeamCrossings: st.gpuInterCoderSeamCrossings,
                    pass2TokenRevisions: st.pass2TokenRevisions,
                    pass2NeuralSeamSwaps: st.pass2NeuralSeamSwaps,
                    bidirectionalSeamSwaps: totalSeamActivity,
                    multiSlotPhrasePermutations: st.pass2NeuralSeamSwaps,
                    absorbedDeterminerTiles: st.encSrc.absorbedDeterminerTiles || 0,
                    fissionSplits: st.encSrc.fissionSplitCount || 0,
                    numericLiteralsPreserved: st.numCursor === st.encSrc.numericQueue.length,
                    coldWipedRatioPct: +((st.totalColdWiped / Math.max(1, st.totalSourceChecked)) * 100).toFixed(2),
                    avgSourceManifoldDim: +(
                        st.encSrc.sourceTiles.reduce((a, t) => a + t.activeManifoldDim, 0) / Math.max(1, st.Lf)
                    ).toFixed(2)
                });
            }
        }

        return allResults;
    }

    async translateSentenceWithFrontierSMT(frText, opts = {}) {
        const res = await this.translateBatchWithFrontierSMT([frText], opts);
        return res[0];
    }

    async evaluateHeldOutTranslationTest(testPairs, { maxTestSentences = 500, batchSize = 1024 } = {}) {
        const slice = testPairs.slice(0, maxTestSentences);
        const refs = slice.map((p) => p.en);
        const frTexts = slice.map((p) => p.fr);

        const batchSmt = await this.translateBatchWithFrontierSMT(frTexts, { enforceFrontierSmt: true, enableSecondPassDraft: true });
        const batchUnc = await this.translateBatchWithFrontierSMT(frTexts, { enforceFrontierSmt: false, enableSecondPassDraft: false });

        const hypsSmt = batchSmt.map((r) => r.translation);
        const hypsPass1 = batchSmt.map((r) => r.pass1Draft);
        const hypsUnconstrained = batchUnc.map((r) => r.translation);

        let numSentencesWithNumbers = 0;
        let smtNumExactCount = 0;
        let unconstNumExactCount = 0;
        let totalSmtRefutations = 0;
        let totalBidirectionalSeamSwaps = 0;
        let totalGpuInterCoderSeamCrossings = 0;
        let totalPass2TokenRevisions = 0;
        let totalPass2NeuralSeamSwaps = 0;
        let totalAbsorbedDeterminers = 0;
        let totalHighDimTokenFissions = 0;
        let sumColdWipedPct = 0;
        let sumManifoldDim = 0;

        for (let i = 0; i < slice.length; i++) {
            const srcNums = segmentTextToSurfaceAtoms(slice[i].fr).filter(isNumericAtom).map(normalizeNumericAtom);
            totalSmtRefutations += batchSmt[i].smtRefutations;
            totalBidirectionalSeamSwaps += batchSmt[i].bidirectionalSeamSwaps || 0;
            totalGpuInterCoderSeamCrossings += batchSmt[i].gpuInterCoderSeamCrossings || 0;
            totalPass2TokenRevisions += batchSmt[i].pass2TokenRevisions || 0;
            totalPass2NeuralSeamSwaps += batchSmt[i].pass2NeuralSeamSwaps || 0;
            totalAbsorbedDeterminers += batchSmt[i].absorbedDeterminerTiles || 0;
            totalHighDimTokenFissions += batchSmt[i].fissionSplits || 0;
            sumColdWipedPct += batchSmt[i].coldWipedRatioPct;
            sumManifoldDim += batchSmt[i].avgSourceManifoldDim;

            if (srcNums.length > 0) {
                numSentencesWithNumbers++;
                const smtNums = segmentTextToSurfaceAtoms(hypsSmt[i]).filter(isNumericAtom).map(normalizeNumericAtom);
                const uncNums = segmentTextToSurfaceAtoms(hypsUnconstrained[i]).filter(isNumericAtom).map(normalizeNumericAtom);
                const checkAll = (outNums) => srcNums.every((n) => outNums.includes(n));
                if (checkAll(smtNums)) smtNumExactCount++;
                if (checkAll(uncNums)) unconstNumExactCount++;
            }
        }

        const tokenMetrics = await this.evaluateTokenMetricsSplit(slice, { maxSentences: maxTestSentences, batchSize });
        const bleuSmt = computeCorpusBleu4(refs, hypsSmt);
        const bleuPass1 = computeCorpusBleu4(refs, hypsPass1);
        const bleuUnc = computeCorpusBleu4(refs, hypsUnconstrained);
        const chrfSmt = computeCorpusChrF(refs, hypsSmt);
        const chrfPass1 = computeCorpusChrF(refs, hypsPass1);
        const chrfUnc = computeCorpusChrF(refs, hypsUnconstrained);

        return {
            testSentencesEvaluated: slice.length,
            tokenMetrics,
            withFrontierSMT: {
                bleu4: bleuSmt.bleu4,
                unigramPrecisionPct: bleuSmt.p1,
                chrF: chrfSmt,
                pass1DraftBleu4: bleuPass1.bleu4,
                pass1DraftChrF: chrfPass1,
                numericEntityPreservationPct: numSentencesWithNumbers > 0
                    ? +((smtNumExactCount / numSentencesWithNumbers) * 100).toFixed(2)
                    : 100,
                totalHallucinationsRefutedBySMT: totalSmtRefutations,
                totalGpuInterCoderSeamCrossings,
                totalPass2TokenRevisions,
                totalPass2NeuralSeamSwaps,
                totalBidirectionalSeamSwaps,
                totalMultiSlotPhrasePermutations: totalPass2NeuralSeamSwaps,
                totalAbsorbedDeterminers,
                totalHighDimTokenFissions
            },
            unconstrainedEnergyBaseline: {
                bleu4: bleuUnc.bleu4,
                unigramPrecisionPct: bleuUnc.p1,
                chrF: chrfUnc,
                numericEntityPreservationPct: numSentencesWithNumbers > 0
                    ? +((unconstNumExactCount / numSentencesWithNumbers) * 100).toFixed(2)
                    : 100
            },
            meanColdSourceWipedPct: +(sumColdWipedPct / Math.max(1, slice.length)).toFixed(2),
            meanSourceManifoldDim: +(sumManifoldDim / Math.max(1, slice.length)).toFixed(2),
            sampleTranslations: slice.slice(0, 6).map((p, idx) => ({
                fr: p.fr,
                refEn: p.en,
                ebtPass1DraftEn: hypsPass1[idx],
                ebtSmtEn: hypsSmt[idx],
                ebtRawEn: hypsUnconstrained[idx]
            }))
        };
    }

    /**
     * Fit shared source/target vocabularies for bidirectional bilingual training (FR<->EN).
     * When `bidirectional` is true, both FR->EN and EN->FR pairs are registered so one unified
     * pure-integer Gloat16/Gloat8 model translates both ways with identical weights.
     */
    fitBilingualParallelCorpus(pairs, { bidirectional = true } = {}) {
        const vocabPairs = bidirectional
            ? [...pairs, ...pairs.map((p) => ({ fr: p.en, en: p.fr }))]
            : pairs;
        return this.tokenizer.fitParallelCorpus(vocabPairs);
    }

    /**
     * Stamp orthogonal +/-89 language-direction and sequence-order signatures into the
     * unused metadata lanes encMeta[60..63] and decMeta[52..59] (zero WGSL change).
     *   langDir:  +1 = FR->EN, -1 = EN->FR
     *   seqOrder: +1 = L->R,   -1 = R->L
     */
    _stampDirectionMeta(encMeta, encOff, decMeta, decOff, langDir, seqOrder) {
        const ld = (langDir < 0 ? -1 : 1) * 89;
        const so = (seqOrder < 0 ? -1 : 1) * 89;
        encMeta[encOff + 60] = ld;
        encMeta[encOff + 61] = ld;
        encMeta[encOff + 62] = so;
        encMeta[encOff + 63] = so;
        decMeta[decOff + 52] = ld;
        decMeta[decOff + 53] = -ld;
        decMeta[decOff + 54] = ld;
        decMeta[decOff + 55] = ld;
        decMeta[decOff + 56] = so;
        decMeta[decOff + 57] = so;
        decMeta[decOff + 58] = -so;
        decMeta[decOff + 59] = so;
    }

    /**
     * Losslessly reverse an already-tokenized source tile stack (preserving proper-noun / numeric
     * copy tokenization from the forward surface sentence) and re-index tile positions 0..Lf-1.
     */
    _reverseEncodedSrc(encSrc) {
        const revTiles = [...encSrc.sourceTiles].reverse().map((t, i) => ({ ...t, pos: i }));
        return {
            ...encSrc,
            sourceTiles: revTiles,
            numericQueue: [...encSrc.numericQueue].reverse(),
            entityQueue: [...encSrc.entityQueue].reverse()
        };
    }

    /**
     * Reverse target token IDs for R->L decoding while keeping terminal EOS at the end.
     */
    _reverseValidIdsKeepEos(validIds) {
        const hasEos = validIds.length > 0 && validIds[validIds.length - 1] === SEQ_SPECIAL_IDS.EOS;
        const core = hasEos ? validIds.slice(0, -1) : validIds.slice();
        core.reverse();
        if (hasEos) core.push(SEQ_SPECIAL_IDS.EOS);
        return core;
    }

    /**
     * Close the best uncovered source tile matching `targetId` near `focalPos`.
     */
    _closeBestSourceTile(openTiles, covered, targetId, focalPos) {
        let closeIdx = -1;
        let bestScore = -999999;
        for (const ot of openTiles) {
            if (covered[ot.pos]) continue;
            if (targetId === SEQ_SPECIAL_IDS.NUM_COPY && ot.isNum) { closeIdx = ot.pos; break; }
            if (targetId === SEQ_SPECIAL_IDS.ENTITY_COPY && ot.isEntityCopy) { closeIdx = ot.pos; break; }
            const affs = ot.zeroShotAffinities || this.tokenizer.srcToTgtAffinities.get(ot.srcId) || [];
            const hit = affs.find((a) => a.tgtId === targetId);
            const distPen = Math.abs(ot.pos - focalPos) * 8;
            const sc = hit ? (hit.gainI32 - distPen) : (ot.pos === focalPos ? 1 : -1000 - distPen);
            if (sc > bestScore) { bestScore = sc; closeIdx = ot.pos; }
        }
        if (closeIdx >= 0) covered[closeIdx] = 1;
        return closeIdx;
    }

    /**
     * Render decoded target token IDs (in L->R or reversed R->L order) back into detokenized text,
     * substituting exact NUM_COPY and ENTITY_COPY queues from `encSrc`.
     */
    _renderDecodedIdsToText(ids, encSrc, isReversed = false) {
        const orderedIds = isReversed ? [...ids].reverse() : ids;
        const nums = isReversed ? [...encSrc.numericQueue].reverse() : encSrc.numericQueue;
        const ents = isReversed ? [...encSrc.entityQueue].reverse() : encSrc.entityQueue;
        let nc = 0;
        let ec = 0;
        const atoms = [];
        for (const id of orderedIds) {
            if (id <= 3) continue;
            let surf = null;
            if (id === SEQ_SPECIAL_IDS.NUM_COPY && nc < nums.length) surf = nums[nc++];
            else if (id === SEQ_SPECIAL_IDS.ENTITY_COPY && ec < ents.length) surf = ents[ec++];
            else surf = this.tokenizer.tgtCasedCanonical[id] || this.tokenizer.tgtIdToTok[id] || '';
            if (!surf) continue;
            if (atoms.length === 0 && surf.length > 0) surf = surf[0].toUpperCase() + surf.slice(1);
            atoms.push(surf);
        }
        return detokenizeSurfaceAtoms(atoms);
    }

    /**
     * Pack an arbitrary list of directional examples `[{ srcText, tgtText, langDir, seqOrder }]`
     * into flat Macro-M (M = 4 or 1) GPU buffers, optionally exposing 50% bidirectional masked-draft
     * right context `[y_{t+M}, y_{t+M+1}]` in `decWinIds[4..5]` for Pass-2 Gibbs refinement.
     */
    packDirectionalMacro4Dataset(examples, { enableMaskedDraft = true } = {}) {
        const M = this.outputMacroSlots;
        const SrcWSlots = this.srcWinSlots;
        const DecWSlots = this.decWinSlots;
        const FFSlots = this.farFieldSlots;
        const MetaD = this.metaDim;
        const SeqStride = this.goldenSeqStride;

        const encCache = [];
        let totalMacroSteps = 0;
        for (let idx = 0; idx < examples.length; idx++) {
            const ex = examples[idx];
            const baseEncSrc = this.tokenizer.encodeSourceSentenceToTileStack(ex.srcText);
            if (baseEncSrc.sourceTiles.length === 0) continue;
            const encTgt = this.tokenizer.encodeTargetIds(ex.tgtText, ex.srcText);
            const baseValidIds = encTgt.ids.filter((id) => id !== SEQ_SPECIAL_IDS.UNK);
            if (baseValidIds.length === 0) continue;

            const seqOrder = ex.seqOrder < 0 ? -1 : 1;
            const langDir = ex.langDir < 0 ? -1 : 1;
            const encSrc = seqOrder === -1 ? this._reverseEncodedSrc(baseEncSrc) : baseEncSrc;
            const validIds = seqOrder === -1 ? this._reverseValidIdsKeepEos(baseValidIds) : baseValidIds;
            totalMacroSteps += Math.ceil(validIds.length / M);
            encCache.push({ encSrc, validIds, langDir, seqOrder, exIdx: idx });
        }

        const totalOut = totalMacroSteps * M;
        const flatSrcWinIds = new Int32Array(totalMacroSteps * SrcWSlots).fill(-1);
        const flatEncMeta = new Int32Array(totalMacroSteps * MetaD);
        const flatDecWinIds = new Int32Array(totalMacroSteps * DecWSlots).fill(-1);
        const flatDecMeta = new Int32Array(totalMacroSteps * MetaD);
        const flatEncFarFieldIds = new Int32Array(totalMacroSteps * FFSlots).fill(-1);
        const flatDecFarFieldIds = new Int32Array(totalMacroSteps * FFSlots).fill(-1);
        const flatSrcSeqIds = this.enableLearnedGoldenCursor ? new Int32Array(totalMacroSteps * SeqStride) : null;
        const flatDecSeqIds = this.enableLearnedGoldenCursor ? new Int32Array(totalMacroSteps * SeqStride) : null;
        const flatTargets = new Int32Array(totalOut);
        const flatSmtRivals = new Int32Array(totalOut).fill(-1);
        const flatStepSyntaxU32 = new Uint32Array(totalOut * 2);
        const flatGoldSeamSlots = new Int32Array(totalMacroSteps).fill(-1);

        let cursor = 0;
        for (const { encSrc, validIds, langDir, seqOrder, exIdx } of encCache) {
            const Lf = encSrc.sourceTiles.length;
            const covered = new Uint8Array(Lf);
            const tgtHistory4 = [SEQ_SPECIAL_IDS.BOS, SEQ_SPECIAL_IDS.BOS, SEQ_SPECIAL_IDS.BOS, SEQ_SPECIAL_IDS.BOS];

            for (let tBase = 0; tBase < validIds.length; tBase += M) {
                let draftRight2 = null;
                const tileIndex = Math.floor(tBase / M);
                if (enableMaskedDraft && (((exIdx * 7 + tileIndex * 13) & 1) === 1)) {
                    const r1 = (tBase + M < validIds.length) ? validIds[tBase + M] : SEQ_SPECIAL_IDS.EOS;
                    const r2 = (tBase + M + 1 < validIds.length) ? validIds[tBase + M + 1] : -1;
                    draftRight2 = [r1, r2];
                }
                const st = this._writeStepEncoderDecoderToFlat(
                    encSrc, tgtHistory4, tBase, covered,
                    flatSrcWinIds, cursor * SrcWSlots,
                    flatEncMeta, cursor * MetaD,
                    flatDecWinIds, cursor * DecWSlots,
                    flatDecMeta, cursor * MetaD,
                    flatStepSyntaxU32, cursor * M * 2,
                    0, 0, draftRight2,
                    validIds, tBase,
                    flatEncFarFieldIds, cursor * FFSlots,
                    flatDecFarFieldIds, cursor * FFSlots
                );
                if (this.enableLearnedGoldenCursor) {
                    this._writeGoldenSeqStepToFlat(
                        encSrc, validIds, tBase, tBase,
                        flatSrcSeqIds, cursor * SeqStride,
                        flatDecSeqIds, cursor * SeqStride
                    );
                }
                this._stampDirectionMeta(flatEncMeta, cursor * MetaD, flatDecMeta, cursor * MetaD, langDir, seqOrder);

                for (let ms = 0; ms < M; ms++) {
                    const outIdx = cursor * M + ms;
                    const tPos = tBase + ms;
                    if (tPos < validIds.length) {
                        const targetId = validIds[tPos];
                        flatTargets[outIdx] = targetId;
                        if (!this.enableLearnedGoldenCursor) {
                            const closePos = this._closeBestSourceTile(st.openTiles, covered, targetId, st.focalCenterPos);
                            if (ms === 0 && closePos >= 0) {
                                const relSlot = closePos - st.winStart;
                                if (relSlot >= 0 && relSlot < SrcWSlots) flatGoldSeamSlots[cursor] = relSlot;
                            }
                        }
                        tgtHistory4[3] = tgtHistory4[2];
                        tgtHistory4[2] = tgtHistory4[1];
                        tgtHistory4[1] = tgtHistory4[0];
                        tgtHistory4[0] = targetId;
                    } else {
                        flatTargets[outIdx] = SEQ_SPECIAL_IDS.PAD;
                    }
                }
                cursor++;
            }
        }
        return {
            numSteps: cursor,
            numOutputSlots: cursor * M,
            flatSrcWinIds,
            flatEncMeta,
            flatDecWinIds,
            flatDecMeta,
            flatEncFarFieldIds,
            flatDecFarFieldIds,
            ...(this.enableLearnedGoldenCursor ? { flatSrcSeqIds, flatDecSeqIds, goldenSeqStride: SeqStride } : {}),
            flatTargets,
            flatSmtRivals,
            flatStepSyntaxU32,
            flatGoldSeamSlots
        };
    }

    /**
     * Convenience sentence-interleaved bidirectional packer:
     *   mode = '4way'           -> FR->EN (L->R, R->L) + EN->FR (L->R, R->L) interleaved per sentence
     *   mode = '2way_lr_rl'     -> FR->EN (L->R, R->L)
     *   mode = '2way_bilingual' -> FR->EN (L->R) + EN->FR (L->R)
     *   mode = '1way'           -> FR->EN (L->R)
     */
    packBidirectionalDataset(pairs, { mode = '4way', enableMaskedDraft = true } = {}) {
        const examples = [];
        for (const p of pairs) {
            if (mode === '1way') {
                examples.push({ srcText: p.fr, tgtText: p.en, langDir: 1, seqOrder: 1 });
            } else if (mode === '2way_lr_rl') {
                examples.push({ srcText: p.fr, tgtText: p.en, langDir: 1, seqOrder: 1 });
                examples.push({ srcText: p.fr, tgtText: p.en, langDir: 1, seqOrder: -1 });
            } else if (mode === '2way_bilingual') {
                examples.push({ srcText: p.fr, tgtText: p.en, langDir: 1, seqOrder: 1 });
                examples.push({ srcText: p.en, tgtText: p.fr, langDir: -1, seqOrder: 1 });
            } else {
                examples.push({ srcText: p.fr, tgtText: p.en, langDir: 1, seqOrder: 1 });
                examples.push({ srcText: p.fr, tgtText: p.en, langDir: 1, seqOrder: -1 });
                examples.push({ srcText: p.en, tgtText: p.fr, langDir: -1, seqOrder: 1 });
                examples.push({ srcText: p.en, tgtText: p.fr, langDir: -1, seqOrder: -1 });
            }
        }
        return this.packDirectionalMacro4Dataset(examples, { enableMaskedDraft });
    }

    /**
     * Pure-Neural GPU Beam-K Decoder (0% SMT, 0 floats!) for Macro-M tiles in any (langDir, seqOrder).
     * Automatically skips cold-stub PAD(0)/BOS(1)/UNK(3) so beams never truncate accidentally,
     * using length-normalized cumulative excess energy (alpha = 0.6) and chunking to `computeBatchCap`.
     */
    async beamDecodeMacro4GPU(srcTexts, {
        langDir = 1,
        seqOrder = 1,
        beamWidth = 4,
        encLoops = this.encLoops,
        decLoops = this.decLoops,
        useExactHalting = true
    } = {}) {
        const dev = this.device;
        const arena = this._gpuArena;
        if (!dev || !arena) throw new Error('GPU arena not initialized. Call init() and _ensureMetalGpuArena() first.');
        const M = this.outputMacroSlots;
        const SrcWSlots = this.srcWinSlots;
        const DecWSlots = this.decWinSlots;
        const FFSlots = this.farFieldSlots;
        const MetaD = this.metaDim;
        const SeqStride = this.goldenSeqStride;
        const S = srcTexts.length;
        const effBeam = Math.max(1, beamWidth | 0);
        const dirSign = langDir < 0 ? -1 : 1;
        const ordSign = seqOrder < 0 ? -1 : 1;

        const encSrcs = srcTexts.map((txt) => {
            const base = this.tokenizer.encodeSourceSentenceToTileStack(txt);
            return ordSign === -1 ? this._reverseEncodedSrc(base) : base;
        });

        const maxBeamCap = this.enableLearnedGoldenCursor ? this.maxGoldenSeqLen : 64;
        const sentBeams = encSrcs.map((encSrc) => {
            const Lf = encSrc.sourceTiles.length;
            const maxSteps = Math.max(4, Math.min(maxBeamCap, Math.ceil(Lf * 1.45) + 4));
            return {
                encSrc,
                maxSteps,
                beams: [{
                    ids: [],
                    covered: new Uint8Array(Lf),
                    tgtHistory4: [SEQ_SPECIAL_IDS.BOS, SEQ_SPECIAL_IDS.BOS, SEQ_SPECIAL_IDS.BOS, SEQ_SPECIAL_IDS.BOS],
                    cumExcess: 0,
                    done: Lf === 0
                }]
            };
        });

        const globalMaxSteps = sentBeams.reduce((mx, sb) => Math.max(mx, sb.maxSteps), 0);
        const chunkCap = Math.max(1, Math.floor((arena.computeBatchCap | 0) / M));
        const stepSrcWin = new Int32Array(chunkCap * SrcWSlots);
        const stepEncMeta = new Int32Array(chunkCap * MetaD);
        const stepDecWin = new Int32Array(chunkCap * DecWSlots);
        const stepDecMeta = new Int32Array(chunkCap * MetaD);
        const stepEncFF = new Int32Array(chunkCap * FFSlots).fill(-1);
        const stepDecFF = new Int32Array(chunkCap * FFSlots).fill(-1);
        const stepSrcSeq = this.enableLearnedGoldenCursor ? new Int32Array(chunkCap * SeqStride) : null;
        const stepDecSeq = this.enableLearnedGoldenCursor ? new Int32Array(chunkCap * SeqStride) : null;
        const stepSyn = new Uint32Array(chunkCap * M * 2);
        const negDraft = new Int32Array(chunkCap * M).fill(-1);

        for (let step = 0; step < globalMaxSteps; step += M) {
            const activeJobs = [];
            for (let s = 0; s < S; s++) {
                const sb = sentBeams[s];
                for (const bm of sb.beams) {
                    if (!bm.done && step < sb.maxSteps) {
                        activeJobs.push({ s, sb, bm, meta: null });
                    }
                }
            }
            const totalB = activeJobs.length;
            if (totalB === 0) break;

            const nextBeamsBySent = Array.from(
                { length: S },
                (_, s) => sentBeams[s].beams.filter((b) => b.done || step >= sentBeams[s].maxSteps)
            );

            for (let b0 = 0; b0 < totalB; b0 += chunkCap) {
                const B = Math.min(chunkCap, totalB - b0);
                const BOut = B * M;
                stepSrcWin.fill(-1, 0, B * SrcWSlots);
                stepEncMeta.fill(0, 0, B * MetaD);
                stepDecWin.fill(-1, 0, B * DecWSlots);
                stepDecMeta.fill(0, 0, B * MetaD);
                stepEncFF.fill(-1, 0, B * FFSlots);
                stepDecFF.fill(-1, 0, B * FFSlots);
                stepSyn.fill(0, 0, BOut * 2);

                for (let slot = 0; slot < B; slot++) {
                    const job = activeJobs[b0 + slot];
                    job.meta = this._writeStepEncoderDecoderToFlat(
                        job.sb.encSrc, job.bm.tgtHistory4, step, job.bm.covered,
                        stepSrcWin, slot * SrcWSlots,
                        stepEncMeta, slot * MetaD,
                        stepDecWin, slot * DecWSlots,
                        stepDecMeta, slot * MetaD,
                        stepSyn, slot * M * 2,
                        0, 0, null,
                        job.bm.ids, job.bm.ids.length,
                        stepEncFF, slot * FFSlots,
                        stepDecFF, slot * FFSlots
                    );
                    if (this.enableLearnedGoldenCursor) {
                        this._writeGoldenSeqStepToFlat(
                            job.sb.encSrc, job.bm.ids, job.bm.ids.length, step,
                            stepSrcSeq, slot * SeqStride,
                            stepDecSeq, slot * SeqStride
                        );
                    }
                    this._stampDirectionMeta(stepEncMeta, slot * MetaD, stepDecMeta, slot * MetaD, dirSign, ordSign);
                }

                dev.queue.writeBuffer(arena.srcWinIdsBuf, 0, stepSrcWin.subarray(0, B * SrcWSlots));
                dev.queue.writeBuffer(arena.encMetaBuf, 0, stepEncMeta.subarray(0, B * MetaD));
                dev.queue.writeBuffer(arena.decWinIdsBuf, 0, stepDecWin.subarray(0, B * DecWSlots));
                dev.queue.writeBuffer(arena.decMetaBuf, 0, stepDecMeta.subarray(0, B * MetaD));
                if (this.enableLearnedGoldenCursor) {
                    dev.queue.writeBuffer(arena.srcSeqIdsBuf, 0, stepSrcSeq.subarray(0, B * SeqStride));
                    dev.queue.writeBuffer(arena.decSeqIdsBuf, 0, stepDecSeq.subarray(0, B * SeqStride));
                } else if (this.enableQuantizedFarField640) {
                    dev.queue.writeBuffer(arena.encFarFieldIdsBuf, 0, stepEncFF.subarray(0, B * FFSlots));
                    dev.queue.writeBuffer(arena.decFarFieldIdsBuf, 0, stepDecFF.subarray(0, B * FFSlots));
                }
                dev.queue.writeBuffer(arena.stepSyntaxStateBuf, 0, stepSyn.subarray(0, BOut * 2));
                dev.queue.writeBuffer(arena.draftCurrIdsBuf, 0, negDraft.subarray(0, BOut));

                await this._runForwardEncDecGPU(B, { encLoops, decLoops, useExactHalting });
                const topkWords = await this._selectTopKDecodeGPU(BOut, { applyGhil: false });

                for (let slot = 0; slot < B; slot++) {
                    const { s, bm, meta } = activeJobs[b0 + slot];
                    let partials = [{
                        ids: bm.ids.slice(),
                        covered: new Uint8Array(bm.covered),
                        tgtHistory4: bm.tgtHistory4.slice(),
                        cumExcess: bm.cumExcess,
                        done: false
                    }];

                    for (let ms = 0; ms < M; ms++) {
                        const ob = (slot * M + ms) * 24;
                        const cands = [];
                        for (let k = 0; k < 8; k++) {
                            const cid = topkWords[ob + k];
                            const ce = topkWords[ob + 8 + k];
                            if (cid >= 2 && cid !== SEQ_SPECIAL_IDS.UNK) {
                                cands.push({ id: cid, e: ce });
                            }
                        }
                        if (cands.length === 0) cands.push({ id: SEQ_SPECIAL_IDS.EOS, e: topkWords[ob + 22] });
                        const bestE = cands[0].e;
                        const branchLimit = effBeam === 1 ? 1 : 2;

                        const nextPartials = [];
                        for (const pt of partials) {
                            if (pt.done) { nextPartials.push(pt); continue; }
                            for (let ci = 0; ci < Math.min(branchLimit, cands.length); ci++) {
                                const c = cands[ci];
                                if (ci > 0 && (c.e - bestE) > 220) break;
                                const excess = Math.max(0, c.e - bestE);
                                if (c.id === SEQ_SPECIAL_IDS.EOS) {
                                    if (pt.ids.length === 0 && ci + 1 < cands.length) continue;
                                    nextPartials.push({
                                        ids: pt.ids.slice(),
                                        covered: new Uint8Array(pt.covered),
                                        tgtHistory4: pt.tgtHistory4.slice(),
                                        cumExcess: pt.cumExcess + excess,
                                        done: true
                                    });
                                } else {
                                    const cov = new Uint8Array(pt.covered);
                                    if (!this.enableLearnedGoldenCursor) {
                                        this._closeBestSourceTile(meta.openTiles, cov, c.id, meta.focalCenterPos);
                                    }
                                    const h4 = [c.id, pt.tgtHistory4[0], pt.tgtHistory4[1], pt.tgtHistory4[2]];
                                    nextPartials.push({
                                        ids: [...pt.ids, c.id],
                                        covered: cov,
                                        tgtHistory4: h4,
                                        cumExcess: pt.cumExcess + excess,
                                        done: false
                                    });
                                }
                            }
                        }
                        nextPartials.sort((a, b) => a.cumExcess - b.cumExcess);
                        partials = nextPartials.slice(0, effBeam);
                    }
                    for (const pt of partials) nextBeamsBySent[s].push(pt);
                }
            }

            const normScore = (b) => b.cumExcess / Math.pow((5 + b.ids.length) / 6, 0.6);
            for (let s = 0; s < S; s++) {
                const seen = new Set();
                const uniq = [];
                nextBeamsBySent[s].sort((a, b) => normScore(a) - normScore(b));
                for (const b of nextBeamsBySent[s]) {
                    const key = b.ids.join(',');
                    if (seen.has(key)) continue;
                    seen.add(key);
                    uniq.push(b);
                    if (uniq.length >= effBeam) break;
                }
                sentBeams[s].beams = uniq;
            }
        }

        return sentBeams.map((sb) => ({
            encSrc: sb.encSrc,
            candidates: sb.beams.map((b) => ({
                ids: ordSign === -1 ? [...b.ids].reverse() : b.ids,
                rawIdsInMode: b.ids,
                text: this._renderDecodedIdsToText(b.ids, sb.encSrc, ordSign === -1),
                beamExcess: b.cumExcess
            }))
        }));
    }

    /**
     * Pass-2 Parallel Bidirectional Gibbs Refinement (0% SMT!):
     * Re-evaluates all Macro-M tiles of a Pass-1 draft conditioned simultaneously on left context
     * `[y_{t-1}..y_{t-4}]` AND right lookahead `[y_{t+M}, y_{t+M+1}]` in `decWinIds[4..5]`,
     * revising any token whose bidirectional energy improves by at least `editEnergyMargin`.
     */
    async refineDraftBidirectionalMacro4GPU(srcTexts, draftForwardIdLists, {
        langDir = 1,
        seqOrder = 1,
        encLoops = this.encLoops,
        decLoops = this.decLoops,
        useExactHalting = true,
        editEnergyMargin = 24
    } = {}) {
        const dev = this.device;
        const arena = this._gpuArena;
        if (!dev || !arena) throw new Error('GPU arena not initialized. Call init() and _ensureMetalGpuArena() first.');
        const M = this.outputMacroSlots;
        const SrcWSlots = this.srcWinSlots;
        const DecWSlots = this.decWinSlots;
        const MetaD = this.metaDim;
        const dirSign = langDir < 0 ? -1 : 1;
        const ordSign = seqOrder < 0 ? -1 : 1;

        const jobs = [];
        const perSentBase = [];
        const scratchSrc = new Int32Array(SrcWSlots);
        const scratchEM = new Int32Array(MetaD);
        const scratchDec = new Int32Array(DecWSlots);
        const scratchDM = new Int32Array(MetaD);

        for (let s = 0; s < srcTexts.length; s++) {
            const baseSrc = this.tokenizer.encodeSourceSentenceToTileStack(srcTexts[s]);
            const encSrc = ordSign === -1 ? this._reverseEncodedSrc(baseSrc) : baseSrc;
            const fwdIds = draftForwardIdLists[s] || [];
            const modeIds = ordSign === -1 ? [...fwdIds].reverse() : fwdIds.slice();
            const Lf = encSrc.sourceTiles.length;
            const covered = new Uint8Array(Lf);
            const hist4 = [SEQ_SPECIAL_IDS.BOS, SEQ_SPECIAL_IDS.BOS, SEQ_SPECIAL_IDS.BOS, SEQ_SPECIAL_IDS.BOS];
            const tileEntries = [];

            for (let tBase = 0; tBase < modeIds.length; tBase += M) {
                const r1 = (tBase + M < modeIds.length) ? modeIds[tBase + M] : SEQ_SPECIAL_IDS.EOS;
                const r2 = (tBase + M + 1 < modeIds.length) ? modeIds[tBase + M + 1] : -1;
                const slotIds = new Array(M);
                for (let ms = 0; ms < M; ms++) {
                    slotIds[ms] = (tBase + ms < modeIds.length) ? modeIds[tBase + ms] : SEQ_SPECIAL_IDS.EOS;
                }
                const jobIdx = jobs.length;
                jobs.push({
                    s,
                    tBase,
                    encSrc,
                    hist4: hist4.slice(),
                    covered: new Uint8Array(covered),
                    right2: [r1, r2],
                    slotIds,
                    prefixIds: modeIds
                });
                tileEntries.push(jobIdx);

                const st = this._writeStepEncoderDecoderToFlat(
                    encSrc, hist4, tBase, covered,
                    scratchSrc, 0, scratchEM, 0, scratchDec, 0, scratchDM, 0,
                    null, 0, 0, 0, [r1, r2],
                    modeIds, tBase
                );
                for (let ms = 0; ms < M && (tBase + ms) < modeIds.length; ms++) {
                    const tid = modeIds[tBase + ms];
                    this._closeBestSourceTile(st.openTiles, covered, tid, st.focalCenterPos);
                    hist4[3] = hist4[2]; hist4[2] = hist4[1]; hist4[1] = hist4[0]; hist4[0] = tid;
                }
            }
            perSentBase.push({ encSrc, modeIds, tileEntries });
        }

        const totalJobs = jobs.length;
        if (totalJobs === 0) {
            return draftForwardIdLists.map((ids) => ({ ids: ids || [], edits: 0, text: '' }));
        }

        const bestChoiceByJobSlot = new Int32Array(totalJobs * M).fill(-1);
        const chunkCap = Math.max(1, Math.min(256, Math.floor((arena.computeBatchCap | 0) / M)));
        const FFSlots = this.farFieldSlots;
        const SeqStride = this.goldenSeqStride;
        const pSrc = new Int32Array(chunkCap * SrcWSlots);
        const pEM = new Int32Array(chunkCap * MetaD);
        const pDec = new Int32Array(chunkCap * DecWSlots);
        const pDM = new Int32Array(chunkCap * MetaD);
        const pEncFF = new Int32Array(chunkCap * FFSlots).fill(-1);
        const pDecFF = new Int32Array(chunkCap * FFSlots).fill(-1);
        const pSrcSeq = this.enableLearnedGoldenCursor ? new Int32Array(chunkCap * SeqStride) : null;
        const pDecSeq = this.enableLearnedGoldenCursor ? new Int32Array(chunkCap * SeqStride) : null;
        const pSyn = new Uint32Array(chunkCap * M * 2);
        const pDraft = new Int32Array(chunkCap * M);

        for (let j0 = 0; j0 < totalJobs; j0 += chunkCap) {
            const B = Math.min(chunkCap, totalJobs - j0);
            const BOut = B * M;
            pSrc.fill(-1, 0, B * SrcWSlots);
            pEM.fill(0, 0, B * MetaD);
            pDec.fill(-1, 0, B * DecWSlots);
            pDM.fill(0, 0, B * MetaD);
            pEncFF.fill(-1, 0, B * FFSlots);
            pDecFF.fill(-1, 0, B * FFSlots);
            pSyn.fill(0, 0, BOut * 2);
            pDraft.fill(-1, 0, BOut);

            for (let j = 0; j < B; j++) {
                const jb = jobs[j0 + j];
                this._writeStepEncoderDecoderToFlat(
                    jb.encSrc, jb.hist4, jb.tBase, jb.covered,
                    pSrc, j * SrcWSlots, pEM, j * MetaD, pDec, j * DecWSlots, pDM, j * MetaD,
                    pSyn, j * M * 2, 0, 0, jb.right2,
                    jb.prefixIds, jb.tBase,
                    pEncFF, j * FFSlots, pDecFF, j * FFSlots
                );
                if (this.enableLearnedGoldenCursor) {
                    this._writeGoldenSeqStepToFlat(
                        jb.encSrc, jb.prefixIds, jb.tBase, jb.tBase,
                        pSrcSeq, j * SeqStride,
                        pDecSeq, j * SeqStride
                    );
                }
                this._stampDirectionMeta(pEM, j * MetaD, pDM, j * MetaD, dirSign, ordSign);
                for (let ms = 0; ms < M; ms++) pDraft[j * M + ms] = jb.slotIds[ms];
            }

            dev.queue.writeBuffer(arena.srcWinIdsBuf, 0, pSrc.subarray(0, B * SrcWSlots));
            dev.queue.writeBuffer(arena.encMetaBuf, 0, pEM.subarray(0, B * MetaD));
            dev.queue.writeBuffer(arena.decWinIdsBuf, 0, pDec.subarray(0, B * DecWSlots));
            dev.queue.writeBuffer(arena.decMetaBuf, 0, pDM.subarray(0, B * MetaD));
            if (this.enableLearnedGoldenCursor) {
                dev.queue.writeBuffer(arena.srcSeqIdsBuf, 0, pSrcSeq.subarray(0, B * SeqStride));
                dev.queue.writeBuffer(arena.decSeqIdsBuf, 0, pDecSeq.subarray(0, B * SeqStride));
            } else if (this.enableQuantizedFarField640) {
                dev.queue.writeBuffer(arena.encFarFieldIdsBuf, 0, pEncFF.subarray(0, B * FFSlots));
                dev.queue.writeBuffer(arena.decFarFieldIdsBuf, 0, pDecFF.subarray(0, B * FFSlots));
            }
            dev.queue.writeBuffer(arena.stepSyntaxStateBuf, 0, pSyn.subarray(0, BOut * 2));
            dev.queue.writeBuffer(arena.draftCurrIdsBuf, 0, pDraft.subarray(0, BOut));

            await this._runForwardEncDecGPU(B, { encLoops, decLoops, useExactHalting });
            const topk = await this._selectTopKDecodeGPU(BOut, { applyGhil: false });

            for (let j = 0; j < B; j++) {
                const jb = jobs[j0 + j];
                for (let ms = 0; ms < M; ms++) {
                    const ob = (j * M + ms) * 24;
                    const curE = topk[ob + 23];
                    let bestId = -1;
                    let bestE = 2147483647;
                    for (let k = 0; k < 8; k++) {
                        const cid = topk[ob + k];
                        const ce = topk[ob + 8 + k];
                        if (cid >= 4) { bestId = cid; bestE = ce; break; }
                    }
                    if (bestId >= 4 && bestId !== jb.slotIds[ms] && (bestE + editEnergyMargin) < curE) {
                        bestChoiceByJobSlot[(j0 + j) * M + ms] = bestId;
                    }
                }
            }
        }

        return perSentBase.map(({ encSrc, modeIds, tileEntries }) => {
            const revised = modeIds.slice();
            let edits = 0;
            for (const jIdx of tileEntries) {
                const jb = jobs[jIdx];
                for (let ms = 0; ms < M; ms++) {
                    const pos = jb.tBase + ms;
                    if (pos >= revised.length) break;
                    const rep = bestChoiceByJobSlot[jIdx * M + ms];
                    if (rep >= 4 && rep !== revised[pos]) {
                        revised[pos] = rep;
                        edits++;
                    }
                }
            }
            const fwdIds = ordSign === -1 ? [...revised].reverse() : revised;
            return {
                ids: fwdIds,
                edits,
                text: this._renderDecodedIdsToText(revised, encSrc, ordSign === -1)
            };
        });
    }

    /**
     * Exact Pure-Integer GPU Sequence Excess Energy Scorer for Bidirectional / Cycle Reranking.
     * Scores an arbitrary batch of `{ srcText, tgtText, langDir, seqOrder }` pairs in batched GPU
     * passes, returning mean clamped excess energy per token (0 = exact #1 attractor; lower is better).
     */
    async scoreSequenceBatchEnergyGPU(pairsToScore, {
        encLoops = this.encLoops,
        decLoops = this.decLoops,
        useExactHalting = true
    } = {}) {
        const dev = this.device;
        const arena = this._gpuArena;
        if (!dev || !arena) throw new Error('GPU arena not initialized. Call init() and _ensureMetalGpuArena() first.');
        const M = this.outputMacroSlots;
        const SrcWSlots = this.srcWinSlots;
        const DecWSlots = this.decWinSlots;
        const FFSlots = this.farFieldSlots;
        const MetaD = this.metaDim;
        const SeqStride = this.goldenSeqStride;

        const tileJobs = [];
        const pairSpans = [];
        const scratchSrc = new Int32Array(SrcWSlots);
        const scratchEM = new Int32Array(MetaD);
        const scratchDec = new Int32Array(DecWSlots);
        const scratchDM = new Int32Array(MetaD);

        for (let i = 0; i < pairsToScore.length; i++) {
            const { srcText, tgtText, langDir = 1, seqOrder = 1 } = pairsToScore[i];
            const dirSign = langDir < 0 ? -1 : 1;
            const ordSign = seqOrder < 0 ? -1 : 1;
            const baseSrc = this.tokenizer.encodeSourceSentenceToTileStack(srcText);
            const encTgt = this.tokenizer.encodeTargetIds(tgtText, srcText);
            const baseIds = encTgt.ids.filter((id) => id !== SEQ_SPECIAL_IDS.UNK);
            if (baseSrc.sourceTiles.length === 0 || baseIds.length === 0) {
                pairSpans.push({ startJob: tileJobs.length, count: 0, totalReal: 0 });
                continue;
            }
            const encSrc = ordSign === -1 ? this._reverseEncodedSrc(baseSrc) : baseSrc;
            const validIds = ordSign === -1 ? this._reverseValidIdsKeepEos(baseIds) : baseIds;
            const startJob = tileJobs.length;
            const Lf = encSrc.sourceTiles.length;
            const covered = new Uint8Array(Lf);
            const hist4 = [SEQ_SPECIAL_IDS.BOS, SEQ_SPECIAL_IDS.BOS, SEQ_SPECIAL_IDS.BOS, SEQ_SPECIAL_IDS.BOS];

            for (let tBase = 0; tBase < validIds.length; tBase += M) {
                const slotIds = new Array(M);
                for (let ms = 0; ms < M; ms++) {
                    slotIds[ms] = (tBase + ms < validIds.length) ? validIds[tBase + ms] : SEQ_SPECIAL_IDS.PAD;
                }
                tileJobs.push({
                    encSrc,
                    tBase,
                    hist4: hist4.slice(),
                    covered: new Uint8Array(covered),
                    slotIds,
                    langDir: dirSign,
                    seqOrder: ordSign,
                    prefixIds: validIds
                });
                const st = this._writeStepEncoderDecoderToFlat(
                    encSrc, hist4, tBase, covered,
                    scratchSrc, 0, scratchEM, 0, scratchDec, 0, scratchDM, 0,
                    null, 0, 0, 0, null,
                    validIds, tBase
                );
                for (let ms = 0; ms < M && (tBase + ms) < validIds.length; ms++) {
                    const tid = validIds[tBase + ms];
                    if (!this.enableLearnedGoldenCursor) {
                        this._closeBestSourceTile(st.openTiles, covered, tid, st.focalCenterPos);
                    }
                    hist4[3] = hist4[2]; hist4[2] = hist4[1]; hist4[1] = hist4[0]; hist4[0] = tid;
                }
            }
            pairSpans.push({ startJob, count: tileJobs.length - startJob, totalReal: validIds.length });
        }

        const perJobExcess = new Float64Array(tileJobs.length);
        const chunkCap = Math.max(1, Math.min(256, Math.floor((arena.computeBatchCap | 0) / M)));
        const pSrc = new Int32Array(chunkCap * SrcWSlots);
        const pEM = new Int32Array(chunkCap * MetaD);
        const pDec = new Int32Array(chunkCap * DecWSlots);
        const pDM = new Int32Array(chunkCap * MetaD);
        const pEncFF = new Int32Array(chunkCap * FFSlots).fill(-1);
        const pDecFF = new Int32Array(chunkCap * FFSlots).fill(-1);
        const pSrcSeq = this.enableLearnedGoldenCursor ? new Int32Array(chunkCap * SeqStride) : null;
        const pDecSeq = this.enableLearnedGoldenCursor ? new Int32Array(chunkCap * SeqStride) : null;
        const pSyn = new Uint32Array(chunkCap * M * 2);
        const pDraft = new Int32Array(chunkCap * M);

        for (let j0 = 0; j0 < tileJobs.length; j0 += chunkCap) {
            const B = Math.min(chunkCap, tileJobs.length - j0);
            const BOut = B * M;
            pSrc.fill(-1, 0, B * SrcWSlots);
            pEM.fill(0, 0, B * MetaD);
            pDec.fill(-1, 0, B * DecWSlots);
            pDM.fill(0, 0, B * MetaD);
            pEncFF.fill(-1, 0, B * FFSlots);
            pDecFF.fill(-1, 0, B * FFSlots);
            pSyn.fill(0, 0, BOut * 2);
            pDraft.fill(-1, 0, BOut);

            for (let j = 0; j < B; j++) {
                const jb = tileJobs[j0 + j];
                this._writeStepEncoderDecoderToFlat(
                    jb.encSrc, jb.hist4, jb.tBase, jb.covered,
                    pSrc, j * SrcWSlots, pEM, j * MetaD, pDec, j * DecWSlots, pDM, j * MetaD,
                    pSyn, j * M * 2, 0, 0, null,
                    jb.prefixIds, jb.tBase,
                    pEncFF, j * FFSlots, pDecFF, j * FFSlots
                );
                if (this.enableLearnedGoldenCursor) {
                    this._writeGoldenSeqStepToFlat(
                        jb.encSrc, jb.prefixIds, jb.tBase, jb.tBase,
                        pSrcSeq, j * SeqStride,
                        pDecSeq, j * SeqStride
                    );
                }
                this._stampDirectionMeta(pEM, j * MetaD, pDM, j * MetaD, jb.langDir, jb.seqOrder);
                for (let ms = 0; ms < M; ms++) pDraft[j * M + ms] = jb.slotIds[ms];
            }
            dev.queue.writeBuffer(arena.srcWinIdsBuf, 0, pSrc.subarray(0, B * SrcWSlots));
            dev.queue.writeBuffer(arena.encMetaBuf, 0, pEM.subarray(0, B * MetaD));
            dev.queue.writeBuffer(arena.decWinIdsBuf, 0, pDec.subarray(0, B * DecWSlots));
            dev.queue.writeBuffer(arena.decMetaBuf, 0, pDM.subarray(0, B * MetaD));
            if (this.enableLearnedGoldenCursor) {
                dev.queue.writeBuffer(arena.srcSeqIdsBuf, 0, pSrcSeq.subarray(0, B * SeqStride));
                dev.queue.writeBuffer(arena.decSeqIdsBuf, 0, pDecSeq.subarray(0, B * SeqStride));
            } else if (this.enableQuantizedFarField640) {
                dev.queue.writeBuffer(arena.encFarFieldIdsBuf, 0, pEncFF.subarray(0, B * FFSlots));
                dev.queue.writeBuffer(arena.decFarFieldIdsBuf, 0, pDecFF.subarray(0, B * FFSlots));
            }
            dev.queue.writeBuffer(arena.stepSyntaxStateBuf, 0, pSyn.subarray(0, BOut * 2));
            dev.queue.writeBuffer(arena.draftCurrIdsBuf, 0, pDraft.subarray(0, BOut));

            await this._runForwardEncDecGPU(B, { encLoops, decLoops, useExactHalting });
            const topk = await this._selectTopKDecodeGPU(BOut, { applyGhil: false });

            for (let j = 0; j < B; j++) {
                const jb = tileJobs[j0 + j];
                let tileEx = 0;
                for (let ms = 0; ms < M; ms++) {
                    const tid = jb.slotIds[ms];
                    if (tid === SEQ_SPECIAL_IDS.PAD) continue;
                    const ob = (j * M + ms) * 24;
                    const candE = topk[ob + 23];
                    const minE = topk[ob + 17];
                    tileEx += Math.min(2000, Math.max(0, candE - minE));
                }
                perJobExcess[j0 + j] = tileEx;
            }
        }

        return pairSpans.map((sp) => {
            if (sp.totalReal === 0) return 999999;
            let tot = 0;
            for (let k = 0; k < sp.count; k++) tot += perJobExcess[sp.startJob + k];
            return tot / sp.totalReal;
        });
    }

    /**
     * Full 4-Way Pure-Neural Bidirectional Translator (0% SMT, 0 floats!):
     * Translates `srcTexts` in `direction` ('fr->en' or 'en->fr') by pooling L->R Beam-K,
     * R->L Beam-K, and Pass-2 Macro-4 Gibbs drafts, then selecting the minimum joint energy
     * candidate under E_LR(y|x) + E_RL(y|x) + E_cycle(x|y).
     */
    async translateBidirectionalBatchGPU(srcTexts, {
        direction = 'fr->en',
        beamWidth = 4,
        useRL = true,
        useCycleRerank = true,
        usePass2Gibbs = true,
        encLoops = this.encLoops,
        decLoops = this.decLoops,
        useExactHalting = true
    } = {}) {
        const t0 = performance.now();
        const langDir = (direction === 'en->fr' || direction === -1) ? -1 : 1;

        const lrBeam = await this.beamDecodeMacro4GPU(srcTexts, {
            langDir, seqOrder: 1, beamWidth, encLoops, decLoops, useExactHalting
        });
        const rlBeam = useRL
            ? await this.beamDecodeMacro4GPU(srcTexts, {
                langDir, seqOrder: -1, beamWidth, encLoops, decLoops, useExactHalting
            })
            : null;

        const p2LR = usePass2Gibbs
            ? await this.refineDraftBidirectionalMacro4GPU(
                srcTexts,
                lrBeam.map((r) => r.candidates[0]?.ids || []),
                { langDir, seqOrder: 1, encLoops, decLoops, useExactHalting }
            )
            : null;
        const p2RL = (usePass2Gibbs && useRL)
            ? await this.refineDraftBidirectionalMacro4GPU(
                srcTexts,
                rlBeam.map((r) => r.candidates[0]?.ids || []),
                { langDir, seqOrder: -1, encLoops, decLoops, useExactHalting }
            )
            : null;

        const pools = [];
        const scoreJobs = [];
        for (let s = 0; s < srcTexts.length; s++) {
            const seen = new Set();
            const cands = [];
            const add = (text, srcTag) => {
                const clean = (text || '').trim();
                if (!clean || seen.has(clean)) return;
                seen.add(clean);
                cands.push({ text: clean, srcTag });
            };
            for (const c of lrBeam[s].candidates) add(c.text, 'LR');
            if (p2LR) add(p2LR[s].text, 'P2_LR');
            if (rlBeam) for (const c of rlBeam[s].candidates) add(c.text, 'RL');
            if (p2RL) add(p2RL[s].text, 'P2_RL');

            const baseIdx = scoreJobs.length;
            for (const c of cands) {
                scoreJobs.push({ srcText: srcTexts[s], tgtText: c.text, langDir, seqOrder: 1 });
                if (useRL) scoreJobs.push({ srcText: srcTexts[s], tgtText: c.text, langDir, seqOrder: -1 });
                if (useCycleRerank) scoreJobs.push({ srcText: c.text, tgtText: srcTexts[s], langDir: -langDir, seqOrder: 1 });
            }
            pools.push({ cands, baseIdx, stride: 1 + (useRL ? 1 : 0) + (useCycleRerank ? 1 : 0) });
        }

        const scores = await this.scoreSequenceBatchEnergyGPU(scoreJobs, { encLoops, decLoops, useExactHalting });
        const translations = [];
        const chosenSources = { LR: 0, P2_LR: 0, RL: 0, P2_RL: 0 };
        for (let s = 0; s < srcTexts.length; s++) {
            const { cands, baseIdx, stride } = pools[s];
            let bestText = lrBeam[s].candidates[0]?.text || '';
            let bestTag = 'LR';
            let bestScore = Infinity;
            for (let ci = 0; ci < cands.length; ci++) {
                const off = baseIdx + ci * stride;
                let total = scores[off];
                let k = 1;
                if (useRL) total += scores[off + k++];
                if (useCycleRerank) total += scores[off + k++];
                if (total < bestScore) {
                    bestScore = total;
                    bestText = cands[ci].text;
                    bestTag = cands[ci].srcTag;
                }
            }
            chosenSources[bestTag] = (chosenSources[bestTag] || 0) + 1;
            translations.push(bestText);
        }

        return {
            direction: langDir === 1 ? 'fr->en' : 'en->fr',
            translations,
            lrBest: lrBeam.map((r) => r.candidates[0]?.text || ''),
            rlBest: rlBeam ? rlBeam.map((r) => r.candidates[0]?.text || '') : null,
            pass2LR: p2LR ? p2LR.map((r) => r.text) : null,
            pass2RL: p2RL ? p2RL.map((r) => r.text) : null,
            chosenSources,
            wallMs: +(performance.now() - t0).toFixed(1)
        };
    }

    destroy() {
        if (this._gpuArena) {
            for (const buf of this._gpuArena.allBufs) buf.destroy();
            this._gpuArena = null;
        }
    }
}
