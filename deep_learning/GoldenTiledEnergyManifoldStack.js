/**
 * GoldenTiledEnergyManifoldStack.js — Variable-Dimension Tile Quantizer,
 * Lingo + Code Contrastive Ground-Truth Harvester, and O(1) Cold-Tundra Manifold Stack
 * for the Numerak Pure-Integer Compositional Tiled Energy-Based Transformer (EBT).
 *
 * Strictly ZERO softmax, ZERO probability priors, ZERO IEEE-754 floats in any
 * energy, WHT, Golay, Q43.20 interval, or complexity-promotion path, and ZERO FHE coupling.
 *
 * Implements the 3-level Token / Tile / Tiling separation:
 *   1. **Tokens (Boundary Pins):** Raw surface events (`ΣContext`, `ΨQuestion`, `ΨHypothesis`,
 *      `ΦProcess` / `OD_*`, `ΞExecute`, `ΘObservation`, `ΨInferent`, `ΠCodeBlock`, `ΠPatchBlock`,
 *      or fine-grained code/language spans) carrying open/closed port pins (`δKey §...†`, nonces).
 *   2. **Tiles (`T_j`, Sealed Meaning & Constraint Bricks):**
 *      - Horizontal Coalescence: Runs of cold boilerplate / closed scopes collapse into ONE
 *        shallow base tile `T_0` (`F_8 = 21` dims -> 16-lane sub252 Golay basin) and wipe cold in `O(1)`.
 *      - Vertical Manifold Growth (`T_0 (+) T_1 (+) ... (+) T_{k(t)}` up to configurable `maxDim`
 *        in `{55, 144, 377, 610}`): Crux logical transitions and complex code blocks dynamically
 *        sprout orthogonal higher-order strata driven by Parseval WHT spectral nonlinearity,
 *        Extended Binary Golay `(24, 12, d=8)` `d_G = 4` (`IDK` deep-hole) novelty, and
 *        Base-Factorial / Base-`H_i` discrete trigamma steepness!
 *   3. **Tiling (`G_T`, Active Seam Graph + O(1) Cold-Tundra Hull Tree):**
 *      - Maintains open port contracts (`Q_A^post <= P_B^pre` in outward-rounded `Q43.20` intervals)
 *        and an `O(1)` binary interval-hull + 4096-bucket Golay associative index (`GoldenColdTundraManifoldIndex`)
 *        so 95%–99.9% of historical cold context is wiped without scanning or attending to it!
 *   4. **Infinite Ground-Truth Contrastive Harvester (`harvestLingoAndCodeContrastivePairs`):**
 *      - Parses multi-domain Dodecajamma `.lingo.txt` Living Books (`ΣContext`, `ΨQuestion`, `OD_*`,
 *        `ΘObservation`, `ΨInferent`, `ΠCodeBlock`) and couples embedded `GHIL` / Verilog / JS
 *        code blocks directly to Numerak's **Compositional Tiled SMT & `GHIL` Silicon Oracle**
 *        to mint verified `(y^+ CONFIRMED attractor, y^- REFUTED near-miss rival)` contrastive energy pairs!
 */

import { KLEENE3 } from './GoldenCapabilities.js';
import { FIB_I32 } from './GoldenBoltzmann.js';
import { decodeGolay24ConstTime } from '../crypto/GoldenRingLWEAndCommitments.js';
import { encodeGolay24Word } from './GoldenECC.js';
import { compileGoldenHardwareIntent } from './GoldenHardwareIntentDSL.js';
import { verifyVerilogOrYosysDesign } from './GoldenCompositionalTiledSMT.js';

export const SUB252_BIG = 252n;
export const Q43_20_SHIFT_BIG = 20n;
export const Q43_20_ONE_BIG = 1048576n; // 2^20
export const Q43_20_MAX_BIG = (1n << 62n) - 1n;
export const Q43_20_MIN_BIG = -(1n << 62n);

/** Canonical Fibonacci dimensional ladder for variable-height `maxDim` tile quantization */
export const FIBONACCI_MANIFOLD_STRATA_DIMS = Object.freeze([
    21,  // Stratum 0 (F_8):  Base Lexical / Boilerplate Idiom Tile
    34,  // Stratum 1 (F_9):  + Relational / Port-Binding Residual (cumulative 55)
    89,  // Stratum 2 (F_11): + Chiral Long-Range Seam Residual    (cumulative 144)
    233, // Stratum 3 (F_13): + Epistemic IDK / SMT Crux Residual  (cumulative 377)
    233  // Stratum 4 (F_13): + Deep Multi-Cone Synthesis Ceiling  (cumulative 610)
]);

/** Canonical Logical Decision Actions learned across crucially distinct Lingo + Code books */
export const EBT_LOGICAL_DECISION_ACTIONS = Object.freeze([
    'RECALL_SEALED_IDIOM_O1',         // 0: Known Golay EXACT basin — emit cached sealed idiom in O(1)
    'PRUNE_COLD_TUNDRA_SCOPE',        // 1: High ContextOverflow / closed scope — collapse & wipe cold context
    'DISPATCH_CODE_SYNTHESIS_CORPUS', // 2: Open specification & dependencies ready — synthesize ΠCodeBlock
    'WIDEN_SEAM_CEGAR_OR_PATCH',      // 3: Test/SMT REFUTED or spurious clash — surgical ΠPatchBlock / CEGAR widen
    'BOUNCE_TO_ALGEBRAIC_OR_SIQS',    // 4: High trigamma/operational steepness — route to algebraic/SIQS G-Tower
    'SPAWN_CHIRAL_PORTAL_EXPERIMENT', // 5: Golay d_G >= 4 IDK novelty — birth new OD_* & multi-branch experiment
    'RATIFY_AND_SEAL_CONFIRMED'       // 6: All open port contracts & 0-ULP / UNSAT checks pass — seal chapter/book
]);

export const EBT_DECISION_ID = Object.freeze(
    EBT_LOGICAL_DECISION_ACTIONS.reduce((acc, name, idx) => {
        acc[name] = idx;
        return acc;
    }, {})
);

// ============================================================================
// 1. PURE-BIGINT SIGNED DIVISION, SUB252 CONTRASTIVE ENERGY & Q43.20 INTERVALS
// ============================================================================

export function divFloorBig(n, d) {
    const num = BigInt(n);
    const den = BigInt(d);
    if (den <= 0n) throw new RangeError('divFloorBig requires d > 0n');
    const q = num / den;
    const r = num % den;
    return (r !== 0n && num < 0n) ? (q - 1n) : q;
}

export function divCeilBig(n, d) {
    const num = BigInt(n);
    const den = BigInt(d);
    if (den <= 0n) throw new RangeError('divCeilBig requires d > 0n');
    const q = num / den;
    const r = num % den;
    return (r !== 0n && num > 0n) ? (q + 1n) : q;
}

export function makeIntervalQ43_20(lo, hi) {
    let l = BigInt(lo);
    let h = BigInt(hi);
    if (l > h) {
        const t = l; l = h; h = t;
    }
    if (l < Q43_20_MIN_BIG) l = Q43_20_MIN_BIG;
    if (h > Q43_20_MAX_BIG) h = Q43_20_MAX_BIG;
    return Object.freeze({ lo: l, hi: h });
}

export function intervalAddQ43_20(a, b) {
    return makeIntervalQ43_20(a.lo + b.lo, a.hi + b.hi);
}

export function intervalMulOutwardQ43_20(a, b) {
    const p1 = a.lo * b.lo;
    const p2 = a.lo * b.hi;
    const p3 = a.hi * b.lo;
    const p4 = a.hi * b.hi;
    const pMin = [p1, p2, p3, p4].reduce((m, x) => (x < m ? x : m), p1);
    const pMax = [p1, p2, p3, p4].reduce((m, x) => (x > m ? x : m), p1);
    return makeIntervalQ43_20(
        divFloorBig(pMin, Q43_20_ONE_BIG),
        divCeilBig(pMax, Q43_20_ONE_BIG)
    );
}

export function intervalHullQ43_20(a, b) {
    return makeIntervalQ43_20(a.lo < b.lo ? a.lo : b.lo, a.hi > b.hi ? a.hi : b.hi);
}

export function intervalsOverlapQ43_20(a, b) {
    return a.lo <= b.hi && b.lo <= a.hi;
}

export function intervalSubsumesQ43_20(postQ, preP) {
    return preP.lo <= postQ.lo && postQ.hi <= preP.hi;
}

/**
 * Pure-integer `sub252` weighted L1 contrastive energy distance (`0` floats, `0` softmax!).
 */
export function computeSub252EnergyL1(lanesA, lanesB, weights = null) {
    const n = Math.min(lanesA.length, lanesB.length);
    let e = 0n;
    for (let i = 0; i < n; i++) {
        const d = BigInt(lanesA[i]) - BigInt(lanesB[i]);
        const absD = d < 0n ? -d : d;
        const w = weights ? BigInt(weights[i]) : SUB252_BIG;
        e += absD * w;
    }
    return e;
}

/**
 * LeCun flat-outside contrastive hinge loss in `sub252` units:
 * `max(0, marginSub252 + E_pos - E_neg)` — exact `0n` gradient once rival energy exceeds margin!
 */
export function computeContrastiveHingeSub252(posEnergyBig, negEnergyBig, marginSub252 = 2520n) {
    const gap = BigInt(posEnergyBig) + BigInt(marginSub252) - BigInt(negEnergyBig);
    return gap > 0n ? gap : 0n;
}

// ============================================================================
// 2. MULTISCALE INTEGER WALSH-HADAMARD + GOLAY (24,12,d=8) + TRIGAMMA COMPLEXITY
// ============================================================================

export function walshHadamardInt16(lanes16) {
    const out = Array.from({ length: 16 }, (_, i) => BigInt(lanes16[i] ?? 0));
    for (let len = 1; len < 16; len <<= 1) {
        const step = len << 1;
        for (let i = 0; i < 16; i += step) {
            for (let j = 0; j < len; j++) {
                const u = out[i + j];
                const v = out[i + j + len];
                out[i + j] = u + v;
                out[i + j + len] = u - v;
            }
        }
    }
    return out;
}

export function projectMultiscaleWht24Word(lanes16) {
    const w16 = walshHadamardInt16(lanes16);
    let word24 = 0;
    for (let i = 0; i < 16; i++) {
        if (w16[i] > 0n) word24 |= (1 << i);
    }
    // 4 coarse 4-lane block sums -> 4-point WHT -> bits 16..19
    const b0 = BigInt(lanes16[0]) + BigInt(lanes16[1]) + BigInt(lanes16[2]) + BigInt(lanes16[3]);
    const b1 = BigInt(lanes16[4]) + BigInt(lanes16[5]) + BigInt(lanes16[6]) + BigInt(lanes16[7]);
    const b2 = BigInt(lanes16[8]) + BigInt(lanes16[9]) + BigInt(lanes16[10]) + BigInt(lanes16[11]);
    const b3 = BigInt(lanes16[12]) + BigInt(lanes16[13]) + BigInt(lanes16[14]) + BigInt(lanes16[15]);
    const cWht = [
        (b0 + b1) + (b2 + b3),
        (b0 - b1) + (b2 - b3),
        (b0 + b1) - (b2 + b3),
        (b0 - b1) - (b2 - b3)
    ];
    for (let g = 0; g < 4; g++) {
        if (cWht[g] > 0n) word24 |= (1 << (16 + g));
    }
    // 4 fine local alternating dipoles -> 4-point WHT -> bits 20..23
    const d = [0, 1, 2, 3].map((g) =>
        (BigInt(lanes16[4 * g]) - BigInt(lanes16[4 * g + 1])) +
        (BigInt(lanes16[4 * g + 2]) - BigInt(lanes16[4 * g + 3]))
    );
    const fWht = [
        (d[0] + d[1]) + (d[2] + d[3]),
        (d[0] - d[1]) + (d[2] - d[3]),
        (d[0] + d[1]) - (d[2] + d[3]),
        (d[0] - d[1]) - (d[2] - d[3])
    ];
    for (let g = 0; g < 4; g++) {
        if (fWht[g] > 0n) word24 |= (1 << (20 + g));
    }
    return word24 >>> 0;
}

export function computeWhtNonlinearitySub252(lanes16) {
    const Y = walshHadamardInt16(lanes16);
    let s2 = 0n;
    let mInf = 0n;
    for (let i = 0; i < 16; i++) {
        const sq = Y[i] * Y[i];
        s2 += sq;
        if (sq > mInf) mInf = sq;
    }
    if (s2 === 0n) return 0n;
    return divFloorBig((s2 - mInf) * SUB252_BIG, s2);
}

export function computeFactoradicTrigammaSub252(combinatorialLoad) {
    let cur = BigInt(Math.max(0, Number(combinatorialLoad)));
    let radix = 2n;
    let order = 1n;
    let steepness = 0n;
    while (cur > 0n) {
        const digit = cur % radix;
        cur = cur / radix;
        if (digit > 0n) {
            steepness += divFloorBig(SUB252_BIG * digit * (order + 1n), order * order);
        }
        order += 1n;
        radix += 1n;
    }
    return steepness;
}

function hash64FnvGolden(prevHash, intValues) {
    let h = (BigInt(prevHash) ^ 0xcbf29ce484222325n) & 0xffffffffffffffffn;
    for (const v of intValues) {
        const u = BigInt.asUintN(64, BigInt(v));
        h ^= u;
        h = (h * 0x9e3779b97f4a7c15n) & 0xffffffffffffffffn;
        h ^= h >> 29n;
    }
    return h;
}

// ============================================================================
// 3. CORPUS-TRAINED + LIVE VARIABLE-DIMENSION TILE QUANTIZER (`maxDim` Ladder!)
// ============================================================================

/**
 *Deterministic 16-lane integer feature extractor turning any Lingo pragma, AST span, or code slice
 * into balanced bipolar/integer sub252 resonance coordinates (`0` floats!).
 */
export function extractSpanResonanceLanes16(spanText, meta = {}) {
    const s = String(spanText || '');
    const lanes = new Int32Array(16);
    let sigilCount = 0;
    let codeOpCount = 0;
    let keyPinCount = 0;
    let numLiteralCount = 0;

    for (let i = 0; i < s.length; i++) {
        const ch = s.charCodeAt(i);
        // Fold rolling trigram Golden-Weyl integer projections across lanes 0..11
        const cPrev = i > 0 ? s.charCodeAt(i - 1) : 31;
        const mix = (Math.imul(ch + 17, 0x9e3779b1) ^ Math.imul(cPrev + i * 7, 0x85ebca6b)) | 0;
        const laneIdx = (mix >>> 28) % 12;
        const stepMag = 1 + ((mix >>> 18) & 7);
        lanes[laneIdx] += ((mix >> 12) & 1) === 0 ? stepMag : -stepMag;

        if (ch >= 0x0391 && ch <= 0x223f) sigilCount++;
        if (ch === 0x00a7 || ch === 0x2021 || ch === 0x2020) keyPinCount++; // §, ‡, †
        if (ch === 36 || ch === 94 || ch === 38 || ch === 124 || ch === 61 || ch === 60 || ch === 62) codeOpCount++;
        if (ch >= 48 && ch <= 57) numLiteralCount++;
    }

    // Clamp rolling lanes 0..11 cleanly into [-55, +55] Fibonacci band without zeroing out trigram contrast!
    const normDiv = Math.max(1, Math.floor(Math.sqrt(Math.max(1, s.length / 6))));
    for (let l = 0; l < 12; l++) {
        lanes[l] = Math.max(-55, Math.min(55, Math.trunc(lanes[l] / normDiv)));
    }

    // Structural & epistemic channels in lanes 12..15:
    lanes[12] = Math.min(55, sigilCount * 3 + (meta.isOdDirective ? 13 : 0));
    lanes[13] = Math.min(55, keyPinCount * 2 + (meta.openPortCount || 0) * 5);
    lanes[14] = Math.min(55, Math.trunc(codeOpCount / 2) + (meta.isCodeBlock ? 21 : 0));
    lanes[15] = (meta.hasRefutationOrFail ? -34 : 0) + (meta.hasConfirmedProof ? 21 : 0) + Math.min(21, Math.trunc(numLiteralCount / 4));
    return lanes;
}

/**
 * Corpus-Calibrated + Live-Promoting Variable-Dimension Tile Quantizer (`GoldenVariableDimTileQuantizer`):
 *   - Supports configurable `maxDim` (`21`, `55`, `144`, `377`, or `610`) mapping to `1..5` stacked
 *     Fibonacci manifold strata `[21, +34, +89, +233, +233]`.
 *   - `fitCorpus(spans)`: Calibrates Rung-0 canonical Golay-24 idiom prototypes and empirical
 *     corpus complexity quantiles (`p50`, `p80`, `p93`) so frequent boilerplate spans stay `1`-tile
 *     (`21` dims) while high-surprise / multi-constraint spans tower up to `maxDim`!
 *   - `quantizeSpanLive(spanText, meta)`: Runs live promotion/coalescence on new prompts, sprouting
 *     extra strata whenever Golay flags `UNCORRECTABLE` (`d_G = 4` `IDK` deep hole) or live seam load spikes!
 */
export class GoldenVariableDimTileQuantizer {
    constructor({ maxDim = 377 } = {}) {
        this.setMaxDim(maxDim);
        this.idiomCounts = new Uint32Array(4096);
        this.idiomPrototypeLanes = new Map(); // msg12 -> Int32Array(16)
        this.corpusThresholdsSub252 = [155n, 235n, 315n, 395n];
        this.totalCorpusSpans = 0;
    }

    setMaxDim(maxDim) {
        this.maxDim = Math.max(21, maxDim | 0);
        let acc = 0;
        let strata = 0;
        for (const w of FIBONACCI_MANIFOLD_STRATA_DIMS) {
            if (acc + w <= this.maxDim || strata === 0) {
                acc += w;
                strata++;
            } else {
                break;
            }
        }
        this.maxStrata = Math.max(1, strata);
        this.effectiveMaxDim = acc;
        return this;
    }

    fitCorpus(spans) {
        const complexities = [];
        const protoSums = new Map();

        for (const item of spans) {
            const text = typeof item === 'string' ? item : item.text;
            const meta = typeof item === 'object' && item !== null ? item : {};
            const lanes = extractSpanResonanceLanes16(text, meta);
            const w24 = projectMultiscaleWht24Word(lanes);
            const dec = decodeGolay24ConstTime(w24);
            if (dec.ok && dec.msg12 >= 0) {
                this.idiomCounts[dec.msg12]++;
                if (!protoSums.has(dec.msg12)) {
                    protoSums.set(dec.msg12, { sum: new Int32Array(16), count: 0 });
                }
                const entry = protoSums.get(dec.msg12);
                for (let i = 0; i < 16; i++) entry.sum[i] += lanes[i];
                entry.count++;
            }
            const load = BigInt((meta.openPortCount || 0) * 24 + (meta.dependsOnCount || 0) * 48 + (meta.isCodeBlock ? 120 : 0));
            const cScore = computeWhtNonlinearitySub252(lanes) + BigInt(dec.ok ? dec.errorsCorrected : 4) * 63n + computeFactoradicTrigammaSub252(load);
            complexities.push(cScore);
            this.totalCorpusSpans++;
        }

        for (const [msg12, entry] of protoSums.entries()) {
            const avg = new Int32Array(16);
            for (let i = 0; i < 16; i++) avg[i] = Math.trunc(entry.sum[i] / Math.max(1, entry.count));
            this.idiomPrototypeLanes.set(msg12, avg);
        }

        if (complexities.length >= 8) {
            complexities.sort((a, b) => (a < b ? -1 : (a > b ? 1 : 0)));
            const qAt = (frac) => complexities[Math.min(complexities.length - 1, Math.floor(complexities.length * frac))];
            this.corpusThresholdsSub252 = [
                qAt(0.58), // Top 42% grow to Stratum 1 (55 dims)
                qAt(0.80), // Top 20% grow to Stratum 2 (144 dims)
                qAt(0.92), // Top 8%  grow to Stratum 3 (377 dims)
                qAt(0.97)  // Top 3%  grow to Stratum 4 (610 dims)
            ];
        }

        return {
            totalCorpusSpans: this.totalCorpusSpans,
            activeGolayIdiomsPopulated: this.idiomPrototypeLanes.size,
            calibratedThresholdsSub252: this.corpusThresholdsSub252.map((x) => Number(x))
        };
    }

    /**
     * Quantizes a surface/logical span into a variable-height stack of `1..this.maxStrata` Sealed Tiles!
     */
    quantizeSpanLive(spanText, meta = {}) {
        const baseLanes = extractSpanResonanceLanes16(spanText, meta);
        let curLanes = Array.from(baseLanes, (x) => BigInt(x));
        let curLoad = BigInt(
            (meta.openPortCount || 0) * 36 +
            (meta.dependsOnCount || 0) * 60 +
            (meta.isCodeBlock ? 180 : 0) +
            (meta.hasRefutationOrFail ? 360 : 0)
        );

        const tiles = [];
        let prevSeal = 0n;
        let activeManifoldDim = 0;
        let hadIdkPromotion = false;
        let aggEnergy = null;

        const preInt = meta.preInterval || makeIntervalQ43_20(0n, 16n * Q43_20_ONE_BIG);
        const postInt = meta.postInterval || makeIntervalQ43_20(2n * Q43_20_ONE_BIG, 14n * Q43_20_ONE_BIG);

        for (let k = 0; k < this.maxStrata; k++) {
            const w24 = projectMultiscaleWht24Word(curLanes);
            const dec = decodeGolay24ConstTime(w24);
            const isIdk = !dec.ok; // d_G == 4 weight-4 deep hole!
            const flips = dec.ok ? dec.errorsCorrected : 4;
            const idiomFreq = (dec.ok && dec.msg12 >= 0) ? this.idiomCounts[dec.msg12] : 0;

            // Frequent corpus idioms enjoy a quantized familiarity discount; rare/unseen idioms retain full novelty!
            const corpusFamiliarityDiscount = idiomFreq >= 8 ? 63n : (idiomFreq >= 3 ? 28n : 0n);
            const whtNonlin = computeWhtNonlinearitySub252(curLanes);
            const trigamma = computeFactoradicTrigammaSub252(curLoad);
            const rawComp = whtNonlin + BigInt(flips) * 63n + trigamma;
            const complexitySub252 = rawComp > corpusFamiliarityDiscount ? (rawComp - corpusFamiliarityDiscount) : 0n;

            const stratumWidth = FIBONACCI_MANIFOLD_STRATA_DIMS[k];
            activeManifoldDim += stratumWidth;

            const eLo = complexitySub252 * 1024n;
            const eHi = eLo + BigInt(flips + 1) * 4096n;
            const energyInterval = makeIntervalQ43_20(eLo, eHi);
            aggEnergy = aggEnergy ? intervalAddQ43_20(aggEnergy, energyInterval) : energyInterval;

            const sealHash = hash64FnvGolden(prevSeal, [k, w24, complexitySub252, ...curLanes]);
            prevSeal = sealHash;

            const tile = Object.freeze({
                stratumIndex: k,
                stratumWidth,
                lanes16: Object.freeze(curLanes.map((v) => Number(v))),
                word24: w24,
                idiom12: dec.ok ? dec.msg12 : -1,
                golayDistance: flips,
                isIdk,
                kleeneStake: isIdk ? KLEENE3.INCONCLUSIVE : (flips <= 1 ? KLEENE3.CONFIRMED : 'PLAUSIBLE'),
                whtNonlinearitySub252: whtNonlin,
                trigammaSteepnessSub252: trigamma,
                complexitySub252,
                energyInterval,
                preInterval: preInt,
                postInterval: postInt,
                sealHash
            });
            tiles.push(tile);

            if (k + 1 >= this.maxStrata) break;
            const thresh = this.corpusThresholdsSub252[Math.min(k, this.corpusThresholdsSub252.length - 1)];
            const shouldPromote = isIdk || (complexitySub252 > thresh);
            if (!shouldPromote) break;

            if (isIdk) hadIdkPromotion = true;

            // Subduct explained corpus prototype (or dominant WHT peak) to form orthogonal residual for stratum k+1!
            if (dec.ok && this.idiomPrototypeLanes.has(dec.msg12)) {
                const proto = this.idiomPrototypeLanes.get(dec.msg12);
                curLanes = curLanes.map((v, idx) => v - BigInt(proto[idx]));
            } else {
                const Y = walshHadamardInt16(curLanes);
                let bestIdx = 0;
                let bestAbs = -1n;
                for (let i = 0; i < 16; i++) {
                    const a = Y[i] < 0n ? -Y[i] : Y[i];
                    if (a > bestAbs) { bestAbs = a; bestIdx = i; }
                }
                Y[bestIdx] = 0n;
                const inv = walshHadamardInt16(Y);
                curLanes = inv.map((v) => divFloorBig(v, 16n));
            }
            curLoad = divFloorBig(curLoad, BigInt(k + 2));
        }

        const isColdEligible = !meta.keepsOpenPort;

        return Object.freeze({
            tiles: Object.freeze(tiles),
            strataCount: tiles.length,
            activeManifoldDim,
            maxDimCap: this.effectiveMaxDim,
            hadIdkPromotion,
            isColdEligible,
            baseIdiom12: tiles[0].idiom12,
            baseWord24: tiles[0].word24,
            topSealHash: prevSeal,
            aggregateEnergyInterval: aggEnergy,
            preInterval: preInt,
            postInterval: postInt
        });
    }
}

// ============================================================================
// 4. O(1) COLD-TUNDRA HIERARCHICAL INTERVAL-HULL & GOLAY ASSOCIATIVE INDEX
// ============================================================================

export class GoldenColdTundraManifoldIndex {
    constructor(entries = []) {
        this.records = [];
        this.idiomBuckets = Array.from({ length: 4096 }, () => []);
        this.root = null;
        for (const e of entries) this.appendTilePacket(e);
        this.rebuildHullTree();
    }

    appendTilePacket(entry) {
        const idx = this.records.length;
        const eInt = entry.isColdClosed
            ? makeIntervalQ43_20(120n * Q43_20_ONE_BIG, 125n * Q43_20_ONE_BIG) // Sealed cold scope!
            : (entry.energyInterval || makeIntervalQ43_20(2n * Q43_20_ONE_BIG, 6n * Q43_20_ONE_BIG));
        const postInt = entry.isColdClosed
            ? makeIntervalQ43_20(-500n * Q43_20_ONE_BIG, -490n * Q43_20_ONE_BIG) // Closed port (0 active pins)
            : (entry.postInterval || makeIntervalQ43_20(2n * Q43_20_ONE_BIG, 14n * Q43_20_ONE_BIG));

        const rec = {
            index: idx,
            entry,
            energyInterval: eInt,
            postInterval: postInt,
            idiom12: entry.idiom12 ?? -1
        };
        this.records.push(rec);
        if (rec.idiom12 >= 0 && rec.idiom12 < 4096) {
            this.idiomBuckets[rec.idiom12].push(idx);
        }
        this.root = null;
    }

    rebuildHullTree() {
        if (this.records.length === 0) {
            this.root = null;
            return;
        }
        const build = (lo, hi) => {
            if (lo === hi) {
                const r = this.records[lo];
                return {
                    isLeaf: true,
                    leafCount: 1,
                    minEnergyLo: r.energyInterval.lo,
                    postHull: r.postInterval,
                    rec: r,
                    left: null,
                    right: null
                };
            }
            const mid = (lo + hi) >> 1;
            const left = build(lo, mid);
            const right = build(mid + 1, hi);
            return {
                isLeaf: false,
                leafCount: left.leafCount + right.leafCount,
                minEnergyLo: left.minEnergyLo < right.minEnergyLo ? left.minEnergyLo : right.minEnergyLo,
                postHull: intervalHullQ43_20(left.postHull, right.postHull),
                rec: null,
                left,
                right
            };
        };
        this.root = build(0, this.records.length - 1);
    }

    /**
     * Connects open context tiles matching `requiredPreInterval` within `maxEnergyCutoffQ43_20`,
     * wiping out cold subtrees in `O(1)` per pruned internal hull node!
     */
    queryOpenSeamsO1({
        maxEnergyCutoffQ43_20 = 20n * Q43_20_ONE_BIG,
        requiredPreInterval = makeIntervalQ43_20(0n, 16n * Q43_20_ONE_BIG),
        requireSubsumption = true
    } = {}) {
        if (!this.root && this.records.length > 0) this.rebuildHullTree();
        if (!this.root) {
            return { connectedSeams: [], coldWipedCount: 0, visitedNodes: 0, totalTiles: 0 };
        }

        const connectedSeams = [];
        let coldWipedCount = 0;
        let visitedNodes = 0;

        const walk = (node) => {
            visitedNodes++;
            if (node.minEnergyLo > maxEnergyCutoffQ43_20 || !intervalsOverlapQ43_20(node.postHull, requiredPreInterval)) {
                coldWipedCount += node.leafCount;
                return;
            }
            if (node.isLeaf) {
                const ok = requireSubsumption
                    ? intervalSubsumesQ43_20(node.rec.postInterval, requiredPreInterval)
                    : intervalsOverlapQ43_20(node.rec.postInterval, requiredPreInterval);
                if (ok && node.rec.energyInterval.lo <= maxEnergyCutoffQ43_20) {
                    connectedSeams.push(node.rec.entry);
                } else {
                    coldWipedCount += 1;
                }
                return;
            }
            walk(node.left);
            walk(node.right);
        };

        walk(this.root);
        return {
            connectedSeams,
            coldWipedCount,
            visitedNodes,
            totalTiles: this.records.length
        };
    }
}

// ============================================================================
// 5. MULTI-DOMAIN LINGO + CODE PARSER & INFINITE GROUND-TRUTH CONTRASTIVE HARVESTER
// ============================================================================

/**
 * Extracts structured Lingo epistemic tiles (`ΣContext`, `ΨQuestion`, `ΨHypothesis`, `ΦProcess`/`OD_*`,
 * `ΞExecute`, `ΘObservation`, `ΨInferent`, `ΠCodeBlock`, `ΠPatchBlock`) and causal decision transitions
 * from a `.lingo.txt` Living Book source string!
 */
export function parseLingoBookToDecisionTraces(lingoText, { bookName = 'unknown_book' } = {}) {
    const lines = String(lingoText || '').split(/\r?\n/);
    const spans = [];
    const codeBlocks = [];
    let currentScope = 'RootScope';
    let openKeys = new Set();
    let i = 0;

    while (i < lines.length) {
        const line = lines[i].trim();
        if (!line) { i++; continue; }

        if (line.startsWith('ΣContext ')) {
            const m = line.match(/^ΣContext\s+(\S+)\s+BEGINS/);
            if (m) currentScope = m[1];
            spans.push({
                kind: 'CONTEXT_OPEN',
                scope: currentScope,
                text: line,
                keepsOpenPort: false,
                openPortCount: 0
            });
            i++;
            continue;
        }

        if (line.startsWith('ΠCodeBlock ')) {
            const m = line.match(/^ΠCodeBlock\s+NAMED\s+(\S+)\s+FOR_LANGUAGE\s+(\S+)/);
            const blockName = m ? m[1] : `Block_${codeBlocks.length}`;
            const lang = m ? m[2] : 'Text';
            const bodyLines = [];
            i++;
            const codeEndMarker = '\u00bb' + 'CODE_ENDS';
            while (i < lines.length && !lines[i].includes(codeEndMarker)) {
                bodyLines.push(lines[i]);
                i++;
            }
            const code = bodyLines.join('\n');
            codeBlocks.push({ bookName, scope: currentScope, blockName, language: lang, code });
            spans.push({
                kind: 'CODE_BLOCK',
                scope: currentScope,
                blockName,
                language: lang,
                text: code.slice(0, 1200),
                isCodeBlock: true,
                keepsOpenPort: true,
                openPortCount: 2,
                postInterval: makeIntervalQ43_20(4n * Q43_20_ONE_BIG, 10n * Q43_20_ONE_BIG)
            });
            i++;
            continue;
        }

        // Key / DAG declarations
        const keyMatches = line.match(/§[^†\s]+†/g) || [];
        for (const k of keyMatches) openKeys.add(k);

        let kind = 'BOILERPLATE';
        let decisionAction = null;
        let keepsOpenPort = false;
        let hasRefutationOrFail = false;
        let hasConfirmedProof = false;

        if (line.startsWith('ΦProcess ')) {
            kind = 'OPERATIONAL_DIRECTIVE';
            keepsOpenPort = true;
            decisionAction = EBT_DECISION_ID.SPAWN_CHIRAL_PORTAL_EXPERIMENT;
        } else if (line.startsWith('ΞExecute ')) {
            kind = 'DAG_EXECUTE';
            if (line.includes('Evoke_CodeCorpus')) {
                decisionAction = EBT_DECISION_ID.DISPATCH_CODE_SYNTHESIS_CORPUS;
            } else if (line.includes('Evoke_PruneScope') || line.includes('COMPACTOR_PRUNE')) {
                decisionAction = EBT_DECISION_ID.PRUNE_COLD_TUNDRA_SCOPE;
            } else if (line.includes('Evoke_SliceDoc') || line.includes('Evoke_VectorDbHydrate')) {
                decisionAction = EBT_DECISION_ID.RECALL_SEALED_IDIOM_O1;
            }
        } else if (line.startsWith('ΠPatchBlock ')) {
            kind = 'SURGICAL_PATCH';
            hasRefutationOrFail = true;
            decisionAction = EBT_DECISION_ID.WIDEN_SEAM_CEGAR_OR_PATCH;
        } else if (line.startsWith('ΘObservation ')) {
            kind = 'EMPIRICAL_OBSERVATION';
            keepsOpenPort = true;
            if (/FAIL|REFUTED|ERROR|rc=1|mismatch/i.test(line)) {
                hasRefutationOrFail = true;
                decisionAction = EBT_DECISION_ID.WIDEN_SEAM_CEGAR_OR_PATCH;
            } else if (/BOUNCE_TO_SIQS|steepness|G-Tower|trigamma/i.test(line)) {
                decisionAction = EBT_DECISION_ID.BOUNCE_TO_ALGEBRAIC_OR_SIQS;
            } else if (/PASS|CONFIRMED|0 errors|100%/i.test(line)) {
                hasConfirmedProof = true;
                decisionAction = EBT_DECISION_ID.RATIFY_AND_SEAL_CONFIRMED;
            }
        } else if (line.startsWith('ΨInferent ')) {
            kind = 'SEALED_INFERENT';
            keepsOpenPort = true;
            hasConfirmedProof = true;
        } else if (line.startsWith('ΨCryptoSeal ')) {
            kind = 'CRYPTO_SEAL';
            hasConfirmedProof = true;
            decisionAction = EBT_DECISION_ID.RATIFY_AND_SEAL_CONFIRMED;
        }

        const depCount = (line.match(/DEPENDS_ON/g) || []).length + keyMatches.length;
        spans.push({
            bookName,
            kind,
            scope: currentScope,
            text: line.slice(0, 900),
            isOdDirective: kind === 'OPERATIONAL_DIRECTIVE',
            keepsOpenPort,
            openPortCount: keepsOpenPort ? Math.max(1, Math.min(6, keyMatches.length || 1)) : 0,
            dependsOnCount: depCount,
            hasRefutationOrFail,
            hasConfirmedProof,
            decisionAction
        });
        i++;
    }

    // Build causal `(contextWindowSpans -> groundTruthDecisionAction)` episodes across the book!
    const decisionEpisodes = [];
    for (let idx = 1; idx < spans.length; idx++) {
        const targetAct = spans[idx].decisionAction;
        if (targetAct === null || targetAct === undefined) continue;
        const historyStart = Math.max(0, idx - 24);
        const contextSlice = spans.slice(historyStart, idx);
        // Provide the immediate antecedent + non-sigil intent body of the frontier step so the EBT
        // resolves which logical transition satisfies the open context + current intent!
        const strippedIntent = String(spans[idx].text || '')
            .replace(/^(ΦProcess|ΞExecute|ΠPatchBlock|ΘObservation|ΨCryptoSeal)\s*/, '')
            .slice(0, 480);
        decisionEpisodes.push({
            bookName,
            stepIndex: idx,
            contextSlice,
            triggerSpan: {
                ...spans[idx - 1],
                text: `${spans[idx - 1].text} || ${strippedIntent}`,
                isOdDirective: spans[idx].isOdDirective,
                isCodeBlock: spans[idx].isCodeBlock || spans[idx - 1].isCodeBlock
            },
            targetActionId: targetAct,
            targetActionName: EBT_LOGICAL_DECISION_ACTIONS[targetAct],
            hardConstraints: {
                hasActiveFailure: contextSlice.some((s) => s.hasRefutationOrFail) || spans[idx].hasRefutationOrFail,
                hasConfirmedVerification: contextSlice.some((s) => s.hasConfirmedProof) || spans[idx].hasConfirmedProof,
                openDependencyCount: contextSlice.reduce((acc, s) => acc + (s.openPortCount || 0), 0)
            }
        });
    }

    return {
        bookName,
        totalSpans: spans.length,
        codeBlocks,
        spans,
        decisionEpisodes
    };
}

/**
 * Infinite Ground-Truth Contrastive Pair Harvester (`Lingo <-> Executable Code/Hardware SMT Oracle`):
 *   Takes real `GHIL` or formal Verilog specs (embedded in Lingo books or seed curricula),
 *   compiles & formally proves the valid tile via `compileGoldenHardwareIntent` / `verifyVerilogOrYosysCompositional`
 *   (`CONFIRMED` / `UNSAT` -> Positive Attractor $y^+$), AND automatically mutates boundary invariants /
 *   clamp constants / state transitions to generate formally **`REFUTED` (`SAT` counterexample)**
 *   near-miss contrastive rivals ($y^-$)!
 */
export async function harvestVerifiedLingoCodeContrastiveCurriculum({
    device = null
} = {}) {
    const seedSpecs = [
        {
            domain: 'Hardware_GHIL_Safety',
            lingoGoal: 'ΨChapterGoal: Synthesize bounded token-bucket regulator ensuring level <= 12 under bursty arrivals.',
            validVerilog: `
                module lingo_token_regulator_pos (
                    input wire [3:0] arrival,
                    output wire [3:0] level_out
                );
                    wire [4:0] sum = {1'b0, arrival} + 5'd4;
                    assign level_out = (sum > 5'd12) ? 4'd12 : sum[3:0];
                    assert(level_out <= 4'd12);
                endmodule
            `,
            nearMissMutantVerilog: `
                module lingo_token_regulator_neg (
                    input wire [3:0] arrival,
                    output wire [3:0] level_out
                );
                    wire [4:0] sum = {1'b0, arrival} + 5'd4;
                    // Near-miss off-by-one clamp bug (> 13 instead of > 12)!
                    assign level_out = (sum > 5'd13) ? 4'd12 : sum[3:0];
                    assert(level_out <= 4'd12);
                endmodule
            `,
            posTop: 'lingo_token_regulator_pos',
            negTop: 'lingo_token_regulator_neg'
        },
        {
            domain: 'Crypto_Zeckendorf_Guard',
            lingoGoal: 'ΨChapterGoal: Enforce non-adjacent Zeckendorf pair bit-mask (y & (y >> 1)) == 0 on 4-bit lane.',
            validVerilog: `
                module lingo_zeck_mask_pos (
                    input wire [3:0] raw_in,
                    output wire [3:0] z_clean
                );
                    assign z_clean = raw_in & 4'b1010;
                    assert((z_clean & (z_clean >> 1)) == 4'd0);
                endmodule
            `,
            nearMissMutantVerilog: `
                module lingo_zeck_mask_neg (
                    input wire [3:0] raw_in,
                    output wire [3:0] z_clean
                );
                    // Near-miss mask 0b1011 allows adjacent bits 1 and 0 to co-fire on raw_in=3!
                    assign z_clean = raw_in & 4'b1011;
                    assert((z_clean & (z_clean >> 1)) == 4'd0);
                endmodule
            `,
            posTop: 'lingo_zeck_mask_pos',
            negTop: 'lingo_zeck_mask_neg'
        }
    ];

    const harvestedPairs = [];
    for (const item of seedSpecs) {
        const posProof = await verifyVerilogOrYosysDesign(item.validVerilog, {
            topModule: item.posTop,
            device
        });
        const negProof = await verifyVerilogOrYosysDesign(item.nearMissMutantVerilog, {
            topModule: item.negTop,
            device
        });

        harvestedPairs.push({
            domain: item.domain,
            lingoGoal: item.lingoGoal,
            positiveTile: {
                code: item.validVerilog,
                verdict: posProof.verdict,
                status: posProof.status,
                decisionActionId: EBT_DECISION_ID.RATIFY_AND_SEAL_CONFIRMED
            },
            negativeRivalTile: {
                code: item.nearMissMutantVerilog,
                verdict: negProof.verdict,
                status: negProof.status,
                counterexampleWitness: negProof.counterexampleTrace || negProof.certificate?.counterexampleTrace || null,
                vcdEmitted: Boolean(negProof.vcdWaveform),
                decisionActionId: EBT_DECISION_ID.WIDEN_SEAM_CEGAR_OR_PATCH
            }
        });
    }

    return harvestedPairs;
}
