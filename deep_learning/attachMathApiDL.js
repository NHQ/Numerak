import {
    FIB_I32,
    createGolayClassCodebook
} from '../codec/GoldenGolay24.js';
import { GoldenBoltzmann } from './GoldenBoltzmann.js';
import {
    fwhtInt32,
    fwhtFibonacciInt32,
    encodeHadamardSignature,
    encodeFibonacciHadamardWaveform,
    decodeHadamardSignature,
    buildMultiScaleReceptiveFields
} from './GoldenHadamard.js';
import {
    GOLDEN_KAN_KNOTS_X,
    GOLDEN_KAN_KNOTS_Y,
    OCTAVE_KAN_SPLINES_Y,
    evalGoldenKanSpline,
    goldenWindowSoftmax,
    peelZeckendorfKanStack,
    GoldenKanCurve
} from './GoldenKAN.js';
import {
    computeWeightlessSelfAttention
} from './GoldenSelfAttention.js';
import {
    F_C,
    F_B,
    F_A,
    packStateWord,
    extractFixed,
    extractSampled,
    extractRay,
    cellCollisionEnergy,
    evaluateBoardStateWords,
    induceBlindExclusionGraph,
    extractCliquesOfSize,
    boardRayKey,
    induceForbiddenRelations,
    compileProjectionOperator,
    solveGoldenStateWordCSP,
    solveMazeGoldenCooling,
    evaluateLogicLoopTrace,
    synthesizeLogicLoopModel
} from './GoldenCSP.js';

/**
 * Attaches Deep Learning, Hadamard, KAN, Weightless Self-Attention, and CSP convenience
 * methods onto `NumerakMathAPI.prototype` when imported via full `numerak.js`.
 *
 * Keeping these methods in `deep_learning/attachMathApiDL.js` ensures `core-math` and
 * `number-theory` distributions import `math_api.js` with zero `deep_learning/` edges.
 */
export function attachMathApiDL(NumerakMathAPI) {
    if (!NumerakMathAPI || NumerakMathAPI._dlAttached) return NumerakMathAPI;

    const dlMethods = {
        goldenBoltzmann(inputSize = 784, hiddenSize = 3136, options = {}) {
            const backend = this._resolveDLBackend(options, 'goldenBoltzmann');
            return new GoldenBoltzmann(inputSize, hiddenSize, { ...options, backend });
        },

        boltzmann(inputSize = 784, hiddenSize = 3136, options = {}) {
            return this.goldenBoltzmann(inputSize, hiddenSize, options);
        },

        boltzmannSuperpose(brains, options = {}) {
            this._resolveDLBackend(options, 'boltzmannSuperpose');
            const { deconflicted = true, trackGains = null, ...rest } = options;
            if (!deconflicted) {
                return GoldenBoltzmann.superpose(brains, trackGains);
            }
            return GoldenBoltzmann.superposeDeconflicted(brains, { trackGains, ...rest });
        },

        fwht(vec, options = {}) {
            this._resolveDLBackend(options, 'fwht');
            const { order = 1, inPlace = false } = options;
            const buf = (inPlace && vec instanceof Int32Array) ? vec : Int32Array.from(vec);
            return order <= 1 ? fwhtInt32(buf) : fwhtFibonacciInt32(buf, order);
        },

        fibonacciHadamard(vec, order = 2, options = {}) {
            return this.fwht(vec, { ...options, order });
        },

        encodeHadamard(slotIndex, length = 16, options = {}) {
            this._resolveDLBackend(options, 'encodeHadamard');
            const { order = 1, waveform = false } = options;
            if (order <= 1 && !waveform) {
                return encodeHadamardSignature(slotIndex, length);
            }
            return encodeFibonacciHadamardWaveform(slotIndex, length, Math.max(1, order));
        },

        decodeHadamard(reconstructed, options = {}) {
            this._resolveDLBackend(options, 'decodeHadamard');
            const { order = 1, numClasses = 10, slotOffset = 1, ternary = false } = options;
            if (order <= 1) {
                return decodeHadamardSignature(reconstructed, { numClasses, slotOffset, ternary });
            }
            const spec = Int32Array.from(reconstructed);
            fwhtFibonacciInt32(spec, order);
            const scores = new Int32Array(numClasses);
            let predictedClass = 0;
            let peakScore = -2147483648;
            for (let c = 0; c < numClasses; c++) {
                const s = spec[c + slotOffset];
                scores[c] = s;
                if (s > peakScore) {
                    peakScore = s;
                    predictedClass = c;
                }
            }
            return { predictedClass, peakScore, scores, spectrum: spec };
        },

        multiScaleReceptiveFields(dim = 28, options = {}) {
            this._resolveDLBackend(options, 'multiScaleReceptiveFields');
            return buildMultiScaleReceptiveFields(dim);
        },

        goldenKanSpline(u, knotsX = GOLDEN_KAN_KNOTS_X, knotsY = GOLDEN_KAN_KNOTS_Y, options = {}) {
            this._resolveDLBackend(options, 'goldenKanSpline');
            if (typeof u === 'number') {
                return evalGoldenKanSpline(u, knotsX, knotsY);
            }
            const out = new Int32Array(u.length);
            for (let i = 0; i < u.length; i++) {
                out[i] = evalGoldenKanSpline(u[i], knotsX, knotsY);
            }
            return out;
        },

        kanSpline(u, knotsX = GOLDEN_KAN_KNOTS_X, knotsY = GOLDEN_KAN_KNOTS_Y, options = {}) {
            return this.goldenKanSpline(u, knotsX, knotsY, options);
        },

        goldenKanCurve(knotsX = GOLDEN_KAN_KNOTS_X, knotsY = GOLDEN_KAN_KNOTS_Y, options = {}) {
            this._resolveDLBackend(options, 'goldenKanCurve');
            return new GoldenKanCurve(knotsX, knotsY);
        },

        goldenWindowSoftmax(mags, options = {}) {
            this._resolveDLBackend(options, 'goldenWindowSoftmax');
            return goldenWindowSoftmax(mags, options.gapScale);
        },

        peelKanChords(unifiedBM, primaryInput, options = {}) {
            this._resolveDLBackend(options, 'peelKanChords');
            return peelZeckendorfKanStack(unifiedBM, primaryInput, options);
        },

        weightlessSelfAttention(image, options = {}) {
            this._resolveDLBackend(options, 'weightlessSelfAttention');
            return computeWeightlessSelfAttention(image, options);
        },

        qkvCurvature(image, options = {}) {
            return this.weightlessSelfAttention(image, options);
        },

        _extractPooledCurvature(img, dim, activation) {
            const gridSize = dim * dim;
            const half = dim >> 1;
            const planeSize = half * half;
            const attn = computeWeightlessSelfAttention(img, { activation, passes: 1, dim });
            const pooled = new Uint8Array(planeSize * 4);
            if (attn.activeTokens <= 1) return pooled;
            let maxM = 0;
            for (let i = 0; i < gridSize; i++) {
                if (attn.magMap[i] > maxM) maxM = attn.magMap[i];
            }
            if (maxM <= 0) return pooled;
            const thresh = Math.max(1, ((maxM * FIB_I32[8]) / FIB_I32[11]) | 0);
            for (let y = 0; y < dim; y++) {
                const py = y >> 1;
                for (let x = 0; x < dim; x++) {
                    const idx = y * dim + x;
                    if (attn.magMap[idx] >= thresh) {
                        const pIdx = py * half + (x >> 1);
                        if (attn.dxMap[idx] >= 0) pooled[pIdx] = 1;
                        else pooled[planeSize + pIdx] = 1;
                        if (attn.dyMap[idx] >= 0) pooled[planeSize * 2 + pIdx] = 1;
                        else pooled[planeSize * 3 + pIdx] = 1;
                    }
                }
            }
            return pooled;
        },

        trainUnifiedClassifier(classBatches, options = {}) {
            const backend = this._resolveDLBackend(options, 'trainUnifiedClassifier');
            const numClasses = classBatches.length;
            if (numClasses < 1 || numClasses > 15) {
                throw new Error(`trainUnifiedClassifier supports 1..15 classes per 16-slot Hadamard window (got ${numClasses}).`);
            }

            const dim = options.dim ?? 28;
            const gridSize = dim * dim;
            const half = dim >> 1;
            const planeSize = half * half;
            const hiddenSize = options.hiddenSize ?? 3136;
            const deconflicted = options.deconflicted ?? true;
            const qkvActivation = options.qkvActivation ?? 'relu_cone';
            const hasCurv = qkvActivation !== 'none';
            const fibHadamardOrder = options.fibHadamardOrder ?? 4;
            const useKan = options.useKan ?? true;
            const kanPasses = options.kanPasses ?? 3;
            const quantumPos = options.quantumPos ?? FIB_I32[19];
            const inhibQuantum = options.inhibQuantum ?? FIB_I32[8];
            const seed = options.seed ?? 4000;

            const receptiveFields = buildMultiScaleReceptiveFields(dim);
            const numWins = receptiveFields.length;
            if (hiddenSize % numWins !== 0) {
                throw new Error(`hiddenSize (${hiddenSize}) must be divisible by ${numWins}.`);
            }
            const bankW = (hiddenSize / numWins) | 0;
            const codebook = createGolayClassCodebook(Math.max(10, numClasses));

            const curvRfIndices = receptiveFields.map((rf) => {
                const set = new Set();
                for (let p = 0; p < rf.length; p++) {
                    const idx = rf[p];
                    const py = ((idx / dim) | 0) >> 1;
                    const px = (idx % dim) >> 1;
                    for (let ch = 0; ch < 4; ch++) set.add(ch * planeSize + py * half + px);
                }
                return new Int32Array(Array.from(set).sort((a, b) => a - b));
            });

            const gcd = (a, b) => (b === 0 ? a : gcd(b, a % b));
            const coprimeStep = (mod) => {
                if (mod <= 1) return 1;
                for (let cand = FIB_I32[11]; cand >= 1; cand--) {
                    const s = cand % mod;
                    if (s > 0 && gcd(s, mod) === 1) return s;
                }
                return 1;
            };

            const tracks = new Array(numClasses);
            for (let c = 0; c < numClasses; c++) {
                const slice = classBatches[c] || [];
                const wave16 = encodeFibonacciHadamardWaveform(c + 1, 16, fibHadamardOrder);
                const waveScale = fibHadamardOrder <= 1 ? FIB_I32[10] : 1;
                const ecc24 = codebook.encodeClass(c);
                const curvList = hasCurv
                    ? slice.map((img) => this._extractPooledCurvature(img, dim, qkvActivation))
                    : null;

                const banks = new Array(numWins);
                for (let w = 0; w < numWins; w++) {
                    const rf = receptiveFields[w];
                    const cRf = curvRfIndices[w];
                    const wNegPx = Math.max(13, ((inhibQuantum * gridSize) / rf.length) | 0);
                    const wNegCurv = FIB_I32[6];
                    const cols = [];
                    let rngState = ((seed | 0) + c * FIB_I32[12] + w * 987) | 0;
                    const claimedLocal = new Uint8Array(bankW);

                    for (let b = 0; b < slice.length; b++) {
                        const img = slice[b];
                        let inkPx = 0;
                        for (let i = 0; i < rf.length; i++) if (img[rf[i]] > 0) inkPx++;
                        if (inkPx < 5) continue;

                        rngState = (rngState + 0x9E3779B9) | 0;
                        let z = rngState;
                        z = Math.imul(z ^ (z >>> 16), 0x85ebca6b);
                        let rawCol = (z >>> 0) % bankW;
                        for (let t = 0; t < bankW; t++) {
                            const cand = (rawCol + t * 89) % bankW;
                            if (!claimedLocal[cand]) {
                                rawCol = cand;
                                claimedLocal[cand] = 1;
                                break;
                            }
                        }

                        const patchW = new Int16Array(rf.length);
                        const wPosPx = (quantumPos / inkPx) | 0;
                        for (let i = 0; i < rf.length; i++) {
                            patchW[i] = img[rf[i]] > 0 ? wPosPx : -wNegPx;
                        }

                        let curvW = null;
                        if (hasCurv) {
                            const curv = curvList[b];
                            let inkCurv = 0;
                            for (let i = 0; i < cRf.length; i++) if (curv[cRf[i]] > 0) inkCurv++;
                            const wPosCurv = inkCurv >= 3 ? ((FIB_I32[17] / inkCurv) | 0) : 0;
                            curvW = new Int16Array(cRf.length);
                            for (let i = 0; i < cRf.length; i++) {
                                curvW[i] = curv[cRf[i]] > 0 ? wPosCurv : -wNegCurv;
                            }
                        }
                        cols.push({ rawCol, patchW, curvW });
                    }
                    banks[w] = { cols, wave16, waveScale, ecc24 };
                }
                tracks[c] = { classId: c, banks };
            }

            const compiledBanks = new Array(numWins);
            for (let w = 0; w < numWins; w++) {
                const rf = receptiveFields[w];
                const cRf = curvRfIndices[w];
                const pLen = rf.length;
                const cLen = cRf.length;
                const wNegPx = Math.max(13, ((inhibQuantum * gridSize) / pLen) | 0);
                const wNegCurv = FIB_I32[6];

                const accumPatch = new Int32Array(pLen * bankW);
                const accumCurv = hasCurv ? new Int32Array(cLen * bankW) : null;
                const accumWave = new Int32Array(16 * bankW);
                const accumEcc = new Int32Array(24 * bankW);
                const slotCount = new Int16Array(bankW);
                const slotOwner = new Int16Array(bankW).fill(-1);

                if (!deconflicted) {
                    for (let c = 0; c < numClasses; c++) {
                        const bank = tracks[c].banks[w];
                        for (const col of bank.cols) {
                            const jj = col.rawCol % bankW;
                            slotCount[jj] = 1;
                            slotOwner[jj] = slotOwner[jj] === -1 ? c : -2;
                            for (let i = 0; i < pLen; i++) accumPatch[i * bankW + jj] += col.patchW[i];
                            if (hasCurv && col.curvW) {
                                for (let i = 0; i < cLen; i++) accumCurv[i * bankW + jj] += col.curvW[i];
                            }
                            for (let t = 0; t < 16; t++) accumWave[t * bankW + jj] += bank.wave16[t] * bank.waveScale;
                            for (let e = 0; e < 24; e++) accumEcc[e * bankW + jj] += bank.ecc24[e] > 0 ? 55 : -55;
                        }
                    }
                } else {
                    const halfSlots = (bankW / 2) | 0;
                    const stepHalf = coprimeStep(halfSlots);
                    const interleaved = [];
                    let maxL = 0;
                    for (let c = 0; c < numClasses; c++) {
                        if (tracks[c].banks[w].cols.length > maxL) maxL = tracks[c].banks[w].cols.length;
                    }
                    for (let idx = 0; idx < maxL; idx++) {
                        for (let c = 0; c < numClasses; c++) {
                            const cols = tracks[c].banks[w].cols;
                            if (idx < cols.length) interleaved.push({ c, bank: tracks[c].banks[w], col: cols[idx] });
                        }
                    }

                    let occupied = 0;
                    for (let m = 0; m < interleaved.length; m++) {
                        const { c, bank, col } = interleaved[m];
                        let targetJ = -1;
                        if (occupied < halfSlots) {
                            let s = ((col.rawCol >> 1) + c * stepHalf) % halfSlots;
                            while (slotCount[s << 1] > 0) s = (s + stepHalf) % halfSlots;
                            targetJ = s << 1;
                            occupied++;
                            slotOwner[targetJ] = c;
                        } else if (occupied < bankW) {
                            let s = ((col.rawCol >> 1) + (c + 5) * stepHalf) % halfSlots;
                            let fallback = -1;
                            for (let pr = 0; pr < halfSlots; pr++) {
                                const oddJ = (s << 1) + 1;
                                if (oddJ < bankW && slotCount[oddJ] === 0) {
                                    if (fallback < 0) fallback = oddJ;
                                    const lCls = slotOwner[oddJ - 1];
                                    const rCls = oddJ + 1 < bankW ? slotOwner[oddJ + 1] : -1;
                                    if (lCls !== c && rCls !== c) {
                                        targetJ = oddJ;
                                        break;
                                    }
                                }
                                s = (s + stepHalf) % halfSlots;
                            }
                            if (targetJ < 0) targetJ = fallback;
                            occupied++;
                            slotOwner[targetJ] = c;
                        } else {
                            let bestDot = -2147483648;
                            targetJ = 0;
                            for (let jj = 0; jj < bankW; jj++) {
                                const cnt = slotCount[jj];
                                if (cnt === 0 || slotOwner[jj] !== c) continue;
                                let dot = 0;
                                for (let i = 0; i < pLen; i++) {
                                    dot += Math.imul(col.patchW[i], (accumPatch[i * bankW + jj] / cnt) | 0);
                                }
                                if (hasCurv && col.curvW) {
                                    for (let i = 0; i < cLen; i++) {
                                        dot += Math.imul(col.curvW[i], (accumCurv[i * bankW + jj] / cnt) | 0);
                                    }
                                }
                                if (dot > bestDot) {
                                    bestDot = dot;
                                    targetJ = jj;
                                }
                            }
                        }

                        slotCount[targetJ]++;
                        for (let i = 0; i < pLen; i++) accumPatch[i * bankW + targetJ] += col.patchW[i];
                        if (hasCurv && col.curvW) {
                            for (let i = 0; i < cLen; i++) accumCurv[i * bankW + targetJ] += col.curvW[i];
                        }
                        for (let t = 0; t < 16; t++) accumWave[t * bankW + targetJ] += bank.wave16[t] * bank.waveScale;
                        for (let e = 0; e < 24; e++) accumEcc[e * bankW + targetJ] += bank.ecc24[e] > 0 ? 55 : -55;
                    }

                    for (let jj = 0; jj < bankW; jj++) {
                        const cnt = slotCount[jj];
                        if (cnt <= 1) continue;

                        let posPx = 0;
                        for (let i = 0; i < pLen; i++) {
                            const avg = (accumPatch[i * bankW + jj] / cnt) | 0;
                            if (avg > 0) posPx += avg;
                        }
                        for (let i = 0; i < pLen; i++) {
                            const avg = (accumPatch[i * bankW + jj] / cnt) | 0;
                            accumPatch[i * bankW + jj] = (avg > 0 && posPx > 0)
                                ? Math.max(1, ((avg * quantumPos) / posPx) | 0)
                                : (avg < 0 ? Math.max(-wNegPx, avg) : -((wNegPx >> 1) || 1));
                        }

                        if (hasCurv) {
                            let posC = 0;
                            for (let i = 0; i < cLen; i++) {
                                const avg = (accumCurv[i * bankW + jj] / cnt) | 0;
                                if (avg > 0) posC += avg;
                            }
                            for (let i = 0; i < cLen; i++) {
                                const avg = (accumCurv[i * bankW + jj] / cnt) | 0;
                                accumCurv[i * bankW + jj] = (avg > 0 && posC > 0)
                                    ? Math.max(1, ((avg * FIB_I32[17]) / posC) | 0)
                                    : (avg < 0 ? Math.max(-wNegCurv, avg) : -((wNegCurv >> 1) || 1));
                            }
                        }

                        for (let t = 0; t < 16; t++) accumWave[t * bankW + jj] = (accumWave[t * bankW + jj] / cnt) | 0;
                        for (let e = 0; e < 24; e++) accumEcc[e * bankW + jj] = (accumEcc[e * bankW + jj] / cnt) | 0;
                    }
                }

                compiledBanks[w] = {
                    bankW,
                    slotPatch: accumPatch,
                    slotCurv: accumCurv,
                    slotWave: accumWave,
                    slotEcc: accumEcc,
                    slotCount,
                    slotOwner
                };
            }

            return {
                backend,
                numClasses,
                dim,
                hiddenSize,
                deconflicted,
                qkvActivation,
                fibHadamardOrder,
                useKan,
                kanPasses,
                codebook,
                receptiveFields,
                curvRfIndices,
                compiledBanks
            };
        },

        inferUnifiedClassifier(model, inputImage, options = {}) {
            this._resolveDLBackend({ backend: options.backend ?? model?.backend ?? 'cpu' }, 'inferUnifiedClassifier');
            const trackGains = options.trackGains ?? null;
            const {
                numClasses,
                dim,
                qkvActivation,
                fibHadamardOrder,
                useKan,
                kanPasses,
                codebook,
                receptiveFields,
                curvRfIndices,
                compiledBanks
            } = model;

            const hasCurv = qkvActivation !== 'none';
            const curvPooled = hasCurv ? this._extractPooledCurvature(inputImage, dim, qkvActivation) : null;
            const preShift = fibHadamardOrder >= 4 ? 7 : 0;
            const numWins = receptiveFields.length;
            const modesPerPass = kanPasses > 1 ? 3 : 7;

            const scores = new Int32Array(numClasses);
            const eccAccum = new Int32Array(24);
            let activeBanks = 0;

            for (let w = 0; w < numWins; w++) {
                const rf = receptiveFields[w];
                const cRf = curvRfIndices[w];
                const { bankW, slotPatch, slotCurv, slotWave, slotEcc, slotCount, slotOwner } = compiledBanks[w];

                const prob = new Int32Array(bankW);
                for (let i = 0; i < rf.length; i++) {
                    if (inputImage[rf[i]] > 0) {
                        const row = i * bankW;
                        for (let jj = 0; jj < bankW; jj++) prob[jj] = (prob[jj] + slotPatch[row + jj]) | 0;
                    }
                }
                if (hasCurv && slotCurv) {
                    for (let i = 0; i < cRf.length; i++) {
                        if (curvPooled[cRf[i]] > 0) {
                            const row = i * bankW;
                            for (let jj = 0; jj < bankW; jj++) prob[jj] = (prob[jj] + slotCurv[row + jj]) | 0;
                        }
                    }
                }

                const activeMask = new Uint8Array(bankW);
                let anyActive = false;
                for (let jj = 0; jj < bankW; jj++) {
                    if (slotCount[jj] > 0) {
                        const owner = slotOwner[jj];
                        const gain = (trackGains && owner >= 0) ? (trackGains[owner] | 0) : 1;
                        if (gain > 0) {
                            prob[jj] = Math.imul(prob[jj], gain);
                            activeMask[jj] = 1;
                            anyActive = true;
                        }
                    }
                }
                if (!anyActive) continue;

                const usedCols = new Uint8Array(bankW);
                const winSig = new Int32Array(16);
                let bankFired = false;

                for (let pass = 0; pass < kanPasses; pass++) {
                    let maxP = 0;
                    for (let jj = 0; jj < bankW; jj++) {
                        if (activeMask[jj] && !usedCols[jj] && prob[jj] > maxP) maxP = prob[jj];
                    }
                    if (maxP <= 0) break;
                    bankFired = true;

                    const gate = ((maxP * FIB_I32[11]) / FIB_I32[12]) | 0;
                    const cands = [];
                    for (let jj = 0; jj < bankW; jj++) {
                        if (activeMask[jj] && !usedCols[jj] && prob[jj] >= gate) cands.push(jj);
                    }
                    cands.sort((a, b) => prob[b] - prob[a]);

                    const blocked = new Uint8Array(bankW);
                    const knotsY = OCTAVE_KAN_SPLINES_Y[Math.min(pass, OCTAVE_KAN_SPLINES_Y.length - 1)];
                    let taken = 0;

                    for (let k = 0; k < cands.length && taken < modesPerPass; k++) {
                        const jj = cands[k];
                        if (!blocked[jj]) {
                            blocked[jj] = 1;
                            if (jj > 0) blocked[jj - 1] = 1;
                            if (jj + 1 < bankW) blocked[jj + 1] = 1;
                            usedCols[jj] = 1;
                            taken++;

                            let modeGain = 1;
                            if (useKan) {
                                const scaledU = hasCurv ? (((prob[jj] * FIB_I32[17]) / FIB_I32[18]) | 0) : prob[jj];
                                modeGain = Math.max(1, evalGoldenKanSpline(scaledU, GOLDEN_KAN_KNOTS_X, knotsY));
                            }
                            for (let t = 0; t < 16; t++) {
                                winSig[t] = (winSig[t] + Math.imul(slotWave[t * bankW + jj], modeGain)) | 0;
                            }
                            for (let e = 0; e < 24; e++) {
                                eccAccum[e] = (eccAccum[e] + Math.imul(slotEcc[e * bankW + jj], modeGain)) | 0;
                            }
                        }
                    }
                }

                if (!bankFired) continue;
                activeBanks++;

                const spec = new Int32Array(16);
                if (!useKan) {
                    for (let t = 0; t < 16; t++) spec[t] = winSig[t] > 0 ? 1 : -1;
                } else {
                    for (let t = 0; t < 16; t++) spec[t] = winSig[t] >> preShift;
                }
                if (fibHadamardOrder <= 1) fwhtInt32(spec);
                else fwhtFibonacciInt32(spec, fibHadamardOrder);

                const mags = new Int32Array(numClasses);
                for (let c = 0; c < numClasses; c++) mags[c] = spec[c + 1];
                const soft = goldenWindowSoftmax(mags);
                for (let c = 0; c < numClasses; c++) scores[c] = (scores[c] + soft[c]) | 0;
            }

            if (activeBanks === 0) {
                return {
                    predictedClass: -1,
                    goodEnough: false,
                    scores,
                    ecc: { ok: false, status: 'SILENT', errorsCorrected: -1, classId: -1 },
                    rawEccBits: new Uint8Array(24)
                };
            }

            const rawEccBits = Uint8Array.from(eccAccum, (v) => (v > 0 ? 1 : 0));
            const ecc = codebook.decodeBits(rawEccBits);

            let hadBest = -1;
            let hadPeak = 0;
            for (let c = 0; c < numClasses; c++) {
                const allowed = !trackGains || trackGains[c] > 0;
                if (allowed && scores[c] > hadPeak) {
                    hadPeak = scores[c];
                    hadBest = c;
                }
            }

            const eccAllowed = ecc.ok && ecc.classId < numClasses && (!trackGains || trackGains[ecc.classId] > 0);
            const goodEnough = eccAllowed && hadPeak > 0 && ecc.classId === hadBest;
            const predictedClass = eccAllowed ? ecc.classId : hadBest;

            return {
                predictedClass,
                goodEnough,
                scores,
                ecc,
                rawEccBits
            };
        },

        cspPackStateWord(fixed = 0, sampled = 0, ray = 0, options = {}) {
            this._resolveDLBackend(options, 'cspPackStateWord');
            return packStateWord(fixed, sampled, ray);
        },

        cspDecodeStateWord(word, options = {}) {
            this._resolveDLBackend(options, 'cspDecodeStateWord');
            const w = typeof word === 'bigint' ? word : BigInt(word);
            return {
                fixed: extractFixed(w),
                sampled: extractSampled(w),
                ray: extractRay(w),
                collision: cellCollisionEnergy(w),
                constants: { F_A, F_B, F_C }
            };
        },

        cspEvaluateStateWords(numNodes, numChannels, peers, fixedSlots, options = {}) {
            this._resolveDLBackend(options, 'cspEvaluateStateWords');
            return evaluateBoardStateWords(numNodes, numChannels, peers, fixedSlots);
        },

        cspInduceBlindGraph(numNodes, validSequences, options = {}) {
            this._resolveDLBackend(options, 'cspInduceBlindGraph');
            return induceBlindExclusionGraph(numNodes, validSequences);
        },

        cspExtractCliques(numNodes, peers, targetSize, options = {}) {
            this._resolveDLBackend(options, 'cspExtractCliques');
            return extractCliquesOfSize(numNodes, peers, targetSize);
        },

        cspInduceRelations(examples, options = {}) {
            this._resolveDLBackend(options, 'cspInduceRelations');
            const { minOpportunities = 12 } = options;
            return induceForbiddenRelations(examples, minOpportunities);
        },

        cspCompileProjection(numNodes, relKeyFn, forbiddenKeys, options = {}) {
            this._resolveDLBackend(options, 'cspCompileProjection');
            return compileProjectionOperator(numNodes, relKeyFn, forbiddenKeys);
        },

        cspBoardRayKey(r1, c1, r2, c2) {
            return boardRayKey(r1, c1, r2, c2);
        },

        cspSolve(problem, options = {}) {
            this._resolveDLBackend(options, 'cspSolve');
            return solveGoldenStateWordCSP(problem, options);
        },

        cspSolveMaze(gridArr, size, options = {}) {
            this._resolveDLBackend(options, 'cspSolveMaze');
            return solveMazeGoldenCooling(gridArr, size);
        },

        cspSynthesizeLogicLoop(task = 'adder', options = {}) {
            this._resolveDLBackend(options, 'cspSynthesizeLogicLoop');
            const { maxSolutions = 4 } = options;
            return synthesizeLogicLoopModel(task, maxSolutions);
        },

        cspEvaluateLogicLoop(pathway, A, B, options = {}) {
            this._resolveDLBackend(options, 'cspEvaluateLogicLoop');
            const { bitWidth = 8, task = 'adder' } = options;
            return evaluateLogicLoopTrace(pathway, A, B, bitWidth, task);
        }
    };

    Object.assign(NumerakMathAPI.prototype, dlMethods);
    NumerakMathAPI._dlAttached = true;
    return NumerakMathAPI;
}
