import { NumerakGraph, Numerak, TensorRef } from './numerak.js';
import AstrolargeFixedPointAdapter from './afp.js';
import { CalculusParser } from './engine/CalculusParser.js';
import { GoldenDorf } from './engine/GoldenDorf.js';
import { GoldenObject } from './engine/GoldenObject.js';
import {
    FIB_I32,
    goldenSigmoidFraction,
    GoldenBoltzmann
} from './deep_learning/GoldenBoltzmann.js';
import {
    fwhtInt32,
    fwhtFibonacciInt32,
    encodeHadamardSignature,
    encodeFibonacciHadamardWaveform,
    decodeHadamardSignature,
    buildMultiScaleReceptiveFields,
    inferUnifiedHadamard,
    inferMultiReceptiveHadamard
} from './deep_learning/GoldenHadamard.js';
import {
    GOLDEN_KAN_KNOTS_X,
    GOLDEN_KAN_KNOTS_Y,
    OCTAVE_KAN_SPLINES_Y,
    evalGoldenKanSpline,
    goldenWindowSoftmax,
    peelZeckendorfKanStack,
    GoldenKanCurve
} from './deep_learning/GoldenKAN.js';
import {
    encodeGolay24Word,
    computeGolay24Syndrome,
    createGolayClassCodebook
} from './deep_learning/GoldenECC.js';
import {
    computeWeightlessSelfAttention
} from './deep_learning/GoldenSelfAttention.js';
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
} from './deep_learning/GoldenCSP.js';
import {
    quantx as codebookQuantx,
    quantxIndex as codebookQuantxIndex,
    dequantx as codebookDequantx,
    fastParabolicGLog,
    fastParabolicGExp,
    DEFAULT_GAMMA_PHI_RATIO,
    DEFAULT_INV_LN_PHI_RATIO,
    DEFAULT_STIRLING_PHI_RATIO,
    HIGH_PREC_LOG_PHI_2_RATIO,
    gLogByRatio,
    gExpByRatio,
    eLog as bridgeELog,
    eExp as bridgeEExp,
    hLog as bridgeHLog,
    hExp as bridgeHExp,
    fLog as bridgeFLog,
    fExp as bridgeFExp,
    factLog as bridgeFactLog,
    factExp as bridgeFactExp
} from './codec/GoldenLogBridge.js';
import { solveGAdicDixon as codebookSolveGAdicDixon } from './math/GAdicHenselDixonSolver.js';
import {
    computeDyadicLucas,
    deconvolveSRM as codebookDeconvolveSRM
} from './engine/LucasDyadicTowerAndSRM.js';
import {
    createGloatConfig,
    encodeGloat,
    decodeGloat,
    gloatNeg,
    gloatCmp,
    gloatRecip,
    gloatMul,
    gloatDiv,
    gloatSqrt,
    gloatRsqrt,
    gloatAdd,
    gloatSub,
    gloatGLog,
    gloatGExp,
    gloatELog,
    gloatEExp,
    gloatHLog,
    gloatHExp,
    gloatFLog,
    gloatFExp,
    gloatDot,
    gloatMatMul,
    gloatDecodeMatmul,
    gloatEncodeMatmul,
    DirtyGloatAccumulator,
    encodeBaseQuantumBand,
    decodeBaseQuantumBand,
    evalAnchorRelative,
    projectHighBits,
    projectLowBitsAndPrimes,
    projectAllBitsTower,
    encodeGGloatTower,
    decodeGGloatTower,
    goldenGaussianPhiPlus,
    goldenGaussianPhiMinus
} from './codec/GoldenGloat.js';
import { GoldenGloatProcess } from './engine/processes/GoldenGloatProcess.js';
import { NumerakEngineV2 } from './engine_v2.js';

function isNestedArray(arr) {
    return Array.isArray(arr) && Array.isArray(arr[0]);
}

function getShapeAndFlatten(data) {
    if (!Array.isArray(data)) {
        return { shape: [1], flatData: [data] };
    }
    if (!isNestedArray(data)) {
        return { shape: [data.length], flatData: data };
    }
    
    const shape = [];
    let current = data;
    while (Array.isArray(current)) {
        shape.push(current.length);
        current = current[0];
    }
    
    const flatData = data.flat(Infinity);
    return { shape, flatData };
}

export class NumerakMathAPI {
    constructor(runtime = null, options = { limbCount: 8, fpBits: 128 }, computeOverride = null) {
        this.runtime = runtime;
        this.builder = new NumerakGraph(options);
        this.computeOverride = computeOverride;
        this.goldenLog2Phi = null;
        this.goldenInvLog2Phi = null;
        this.goldenC = null;
        this.goldenPhi = null;
        this._goldenDiscriminant = null;
        this.goldenDelta = null;
        this.goldenLn2 = null;
        this.goldenLnPhi = null;
        this.goldenInvLnPhi = null;

        this.builder._onPrecisionRescaled = ({ fpBits }) => {
            for (const t of [
                this.goldenLog2Phi,
                this.goldenInvLog2Phi,
                this.goldenC,
                this.goldenPhi,
                this._goldenDiscriminant,
                this.goldenLn2,
                this.goldenLnPhi,
                this.goldenInvLnPhi
            ]) {
                if (t && typeof t === 'object' && 'fractionalBits' in t) {
                    t.fractionalBits = fpBits;
                }
            }
        };

        this.setGoldenContext(options.fpBits || 128);
    }

    rescalePrecision(spec = {}) {
        return this.builder.rescalePrecision(spec);
    }

    setConstants(precisionOrLog2Phi, cFp = null) {
        if (typeof precisionOrLog2Phi === 'number') {
            this.setGoldenContext(precisionOrLog2Phi);
        } else if (precisionOrLog2Phi && cFp) {
            this.goldenLog2Phi = precisionOrLog2Phi instanceof BaseTensor ? precisionOrLog2Phi : this.fp(precisionOrLog2Phi);
            this.goldenInvLog2Phi = null;
            this.goldenC = cFp instanceof BaseTensor ? cFp : this.fp(cFp);
        }
    }

    setDefaultGoldenContext(gLarge = null, gSmall = null, gC = null) {
        return this.setGoldenContext(gLarge, gSmall, gC);
    }

    setGoldenContext(precisionOrGLarge = 128, gSmall = null, gC = null) {
        const prevFpBits = this.builder.options.fpBits || 128;
        let fpBits = prevFpBits;
        let gLarge = null;
        if (typeof precisionOrGLarge === 'number') {
            fpBits = precisionOrGLarge;
            this.builder.options.fpBits = fpBits;
            // Ensure limbCount has room for fpBits + 32 bits of integer headroom
            const minLimbs = Math.ceil((fpBits + 32) / 32);
            if ((this.builder.options.limbCount || 8) < minLimbs) {
                this.builder.options.limbCount = Math.ceil(minLimbs / 4) * 4;
                this.builder.limbs_per_mwn = this.builder.options.limbCount;
            }
        } else if (typeof precisionOrGLarge === 'bigint') {
            gLarge = precisionOrGLarge;
        }

        const gArgs = { gLarge, gSmall, gC };
        this.builder.options.goldenArgs = gArgs;

        const adapter = new AstrolargeFixedPointAdapter({ precision: fpBits });
        adapter.setGoldenContext(gLarge, gSmall, gC);

        // Synchronize with builder options for graph orchestration BEFORE creating FP constant tensors
        this.builder.options.goldenContext = {
            phi: adapter.PHI_FIXED,
            log2Phi: adapter.LOG2_PHI_FIXED,
            invLog2Phi: adapter.INV_LOG2_PHI_FIXED,
            c: adapter.C_QBITS_OFFSET_FIXED,
            delta: adapter.DELTA_FIXED,
            ln2: adapter.LN2_FIXED,
            invLn2: adapter.INV_LN2_FIXED,
            lnPhi: adapter.LN_PHI_FIXED,
            invLnPhi: adapter.INV_LN_PHI_FIXED
        };

        // If existing constants were already registered at a different fpBits, rescale them in-place!
        if (fpBits !== prevFpBits) {
            for (const [id, oldVal] of Object.entries(this.builder.constants)) {
                const meta = this.builder.constantMeta[id];
                if (meta && meta.kind !== 'int') {
                    this.builder.constants[id] = this.builder._recomputeSingleConstant(oldVal, meta, fpBits, adapter);
                }
            }
        }

        this.goldenLog2Phi = this.fp(adapter.LOG2_PHI_FIXED, { raw: true, meta: { kind: 'golden', symbol: 'log2Phi', ...gArgs } });
        this.goldenInvLog2Phi = this.fp(adapter.INV_LOG2_PHI_FIXED, { raw: true, meta: { kind: 'golden', symbol: 'invLog2Phi', ...gArgs } });
        this.goldenC = this.fp(adapter.C_QBITS_OFFSET_FIXED, { raw: true, meta: { kind: 'golden', symbol: 'c', ...gArgs } });
        this.goldenPhi = this.fp(adapter.PHI_FIXED, { raw: true, meta: { kind: 'golden', symbol: 'phi', ...gArgs } });
        this._goldenDiscriminant = this.fp(adapter.DELTA_FIXED, { raw: true, meta: { kind: 'golden', symbol: 'delta', ...gArgs } });
        this.goldenDelta = this._goldenDiscriminant;
        this.goldenLn2 = this.fp(adapter.LN2_FIXED, { raw: true, meta: { kind: 'golden', symbol: 'ln2', ...gArgs } });
        this.goldenLnPhi = this.fp(adapter.LN_PHI_FIXED, { raw: true, meta: { kind: 'golden', symbol: 'lnPhi', ...gArgs } });
        this.goldenInvLnPhi = this.fp(adapter.INV_LN_PHI_FIXED, { raw: true, meta: { kind: 'golden', symbol: 'invLnPhi', ...gArgs } });

        return this;
    }

    _deriveGoldenConstants(fpBits) {
        return this.setGoldenContext(fpBits);
    }

    get goldenDiscriminant() {
        this._ensureGoldenConstants();
        return this._goldenDiscriminant;
    }

    get discriminant() {
        this._ensureGoldenConstants();
        return this._goldenDiscriminant;
    }

    get delta() {
        this._ensureGoldenConstants();
        return this._goldenDiscriminant;
    }

    get phi() {
        this._ensureGoldenConstants();
        return this.goldenPhi;
    }

    get C() {
        this._ensureGoldenConstants();
        return this.goldenC;
    }

    get ln2() {
        this._ensureGoldenConstants();
        return this.goldenLn2;
    }

    get lnPhi() {
        this._ensureGoldenConstants();
        return this.goldenLnPhi;
    }

    get zero() {
        return this.int(0n);
    }

    gLog(x) {
        const tensor = x instanceof BaseTensor ? x : this.int(x);
        return tensor.gLog();
    }

    gExp(x) {
        const tensor = x instanceof BaseTensor ? x : this.fp(x);
        return tensor.gExp();
    }

    lg(x) {
        const tensor = x instanceof BaseTensor ? x : this.int(x);
        return tensor.lg();
    }

    gxp(x) {
        const tensor = x instanceof BaseTensor ? x : this.fp(x);
        return tensor.gxp();
    }

    eLog(x, options = {}) {
        if (x instanceof BaseTensor) return x.fp().eLog(options.invLnPhiRatio);
        return bridgeELog(x, options);
    }

    eExp(y, options = {}) {
        if (y instanceof BaseTensor) return y.fp().eExp(options.invLnPhiRatio);
        return bridgeEExp(y, options);
    }

    hLog(x, options = {}) {
        if (x instanceof BaseTensor) return x.fp().hLog(options.gammaPhiRatio, options.invLnPhiRatio);
        return bridgeHLog(x, options);
    }

    hExp(h, options = {}) {
        if (h instanceof BaseTensor) return h.fp().hExp(options.gammaPhiRatio, options.invLnPhiRatio);
        return bridgeHExp(h, options);
    }

    fLog(n, options = {}) {
        if (n instanceof BaseTensor) return n.fp().fLog(options.invLnPhiRatio, options.stirlingPhiRatio);
        return bridgeFLog(n, options);
    }

    fExp(n, options = {}) {
        if (n instanceof BaseTensor) return n.fp().fExp(options.invLnPhiRatio, options.stirlingPhiRatio);
        return bridgeFExp(n, options);
    }

    factLog(x, options = {}) {
        return bridgeFactLog(x, options);
    }

    factExp(n, options = {}) {
        if (n instanceof BaseTensor) return n.fp().fExp(options.invLnPhiRatio, options.stirlingPhiRatio);
        return bridgeFactExp(n, options);
    }

    parseCalculus(matrixString) {
        return CalculusParser.parseMatrix(matrixString);
    }

    _ensureGoldenConstants() {
        if (!this.goldenLog2Phi || !this.goldenC || !this._goldenDiscriminant) {
            this.setGoldenContext(this.builder.options.fpBits || 128);
        }
    }

    fp(data, options = {}) {
        const shape = options.shape || null;
        const isRaw = options.raw === true;
        const fpBits = this.builder.options.fpBits;

        if (data instanceof TensorRef) return new FPTensor(this, data, shape || [1], fpBits);
        if (typeof data === 'string') return new FPTensor(this, this.builder.input(data), shape || [1], fpBits);
        
        const convertVal = (val) => {
            let valObj = val;
            if (isRaw) return BigInt(valObj);
            if (typeof valObj === 'bigint') valObj = valObj << BigInt(fpBits);
            else if (typeof valObj === 'number') {
                const intFloor = Math.floor(valObj);
                const intPart = BigInt(intFloor);
                let fracPart = valObj - intFloor;
                let fracBitsVal = 0n;
                for (let i = 0; i < fpBits; i++) {
                    fracPart *= 2;
                    fracBitsVal <<= 1n;
                    if (fracPart >= 1) {
                        fracBitsVal |= 1n;
                        fracPart -= 1;
                    }
                }
                valObj = (intPart << BigInt(fpBits)) + fracBitsVal;
            }
            
            if (options.intBits !== undefined && options.fracBits !== undefined) {
                let maskBits = BigInt(options.intBits + options.fracBits);
                let mask = (1n << maskBits) - 1n;
                let pad = BigInt(Math.max(0, fpBits - options.fracBits));
                valObj = ((valObj >> pad) & mask) << pad;
            }
            return valObj;
        };

        const extracted = getShapeAndFlatten(data);
        const processedData = extracted.flatData.map(convertVal);
        let meta = options.meta || null;
        if (!meta) {
            if (isRaw) {
                meta = {
                    kind: 'fp_raw',
                    baseFpBits: fpBits,
                    rawValues: extracted.flatData.length === 1 ? BigInt(extracted.flatData[0]) : extracted.flatData.map(v => BigInt(v))
                };
            } else if (
                options.intBits === undefined &&
                options.fracBits === undefined &&
                extracted.flatData.every(v => typeof v === 'bigint')
            ) {
                meta = extracted.flatData.length === 1
                    ? { kind: 'fp_int', intVal: extracted.flatData[0], isExplicitFpConst: true }
                    : { kind: 'fp_int', intVals: extracted.flatData.slice() };
            } else {
                meta = {
                    kind: 'fp_number',
                    numbers: extracted.flatData.slice(),
                    intBits: options.intBits,
                    fracBits: options.fracBits
                };
            }
        }
        
        let ref;
        if (data instanceof TensorRef) {
            // Apply bounds via ast operations if requested, but not bit masking yet on GPU
            ref = data;
        } else {
            ref = this.builder.tensor(processedData, meta);
        }
        return new FPTensor(this, ref, shape || extracted.shape, this.builder.options.fpBits);
    }
    
    int(data, options = {}) {
        const shape = options.shape || null;
        let bits = options.bits || null;
        let pad = options.pad || 0;

        if (data instanceof TensorRef) return new IntTensor(this, data, shape || [1]);
        if (typeof data === 'string') return new IntTensor(this, this.builder.input(data), shape || [1]);
        
        const extracted = getShapeAndFlatten(data);
        let processedData = extracted.flatData.map(val => {
            let v = typeof val === 'bigint' ? val : BigInt(val);
            if (bits !== null) {
                let mask = (1n << BigInt(bits)) - 1n;
                v &= mask;
            }
            if (pad > 0) {
                v <<= BigInt(pad);
            }
            return v;
        });

        const ref = this.builder.tensor(processedData, options.meta || { kind: 'int' });
        return new IntTensor(this, ref, shape || extracted.shape);
    }

    intRandom(options = {}) {
        let bits, pad = 0, minNode = null, maxNode = null;
        if (typeof options === 'number') {
            bits = options;
        } else {
            bits = options.bits || this.builder.options.limbCount * 32;
            pad = options.pad || 0;
            minNode = options.min;
            maxNode = options.max;
        }

        let randomBigInt = 0n;
        for (let i = 0n; i < BigInt(bits); i++) {
            let flip1, flip2;
            do {
                flip1 = Math.random() >= 0.5 ? 1n : 0n;
                flip2 = Math.random() >= 0.5 ? 1n : 0n;
            } while (flip1 === flip2);
            if (flip1 === 1n) randomBigInt |= (1n << i);
        }
        
        randomBigInt <<= BigInt(pad);
        let tensor = this.int(randomBigInt);
        if (minNode) tensor = tensor.max(minNode);
        if (maxNode) tensor = tensor.min(maxNode);
        return tensor;
    }

    fpRandom(intBits = 1, fracBits = null, minNode = null, maxNode = null) {
        if (fracBits === null) fracBits = this.builder.options.fpBits - intBits;
        let pad = this.builder.options.fpBits - fracBits;
        let bits = intBits + fracBits;
        
        let randomBigInt = 0n;
        for (let i = 0n; i < BigInt(bits); i++) {
            let flip1, flip2;
            do {
                flip1 = Math.random() >= 0.5 ? 1n : 0n;
                flip2 = Math.random() >= 0.5 ? 1n : 0n;
            } while (flip1 === flip2);
            if (flip1 === 1n) randomBigInt |= (1n << i);
        }
        
        randomBigInt <<= BigInt(pad);
        let tensor = this.fp(randomBigInt, {raw: true});
        if (minNode) tensor = tensor.max(minNode);
        if (maxNode) tensor = tensor.min(maxNode);
        return tensor;
    }

    async compute(tensorRef, dataInputs = {}, batchSize = 1) {
        if (this.computeOverride) {
            return await this.computeOverride(tensorRef, dataInputs, batchSize);
        }
        if (this.builder.options.autoScalePrecision !== false) {
            this.builder.autoScaleForExecution(dataInputs, batchSize);
        }
        const targetId = (tensorRef && typeof tensorRef === 'object' && tensorRef.id) ? tensorRef.id : tensorRef;
        const execGraph = targetId ? this.builder.optimize([targetId], { treeShake: true }) : this.builder;
        return await Numerak.compute(this.runtime, execGraph, dataInputs, batchSize, targetId);
    }

    _extractBigInt(buffer, isFP, isPBA = false) {
        const limbCount =
            (buffer && buffer.limbCount) ||
            (Array.isArray(buffer) && buffer[0]?.limbCount) ||
            this.builder.options.limbCount;
        const fpBits =
            (buffer && buffer.fpBits) ||
            (Array.isArray(buffer) && buffer[0]?.fpBits) ||
            this.builder.options.fpBits;
        if (isPBA) {
            return this.decodePBA(buffer, Math.max(1024, limbCount * 32));
        }
        let val = 0n;
        let totalBits = BigInt(limbCount * 32);
        
        if (typeof buffer === 'bigint') {
            val = buffer;
        } else {
            let arr = buffer;
            if (buffer && buffer.data) arr = buffer.data;
            else if (Array.isArray(buffer) && buffer.length > 0 && typeof buffer[0] === 'object') {
                arr = buffer[0].results || buffer[0][Object.keys(buffer[0])[0]] || buffer[0];
            }
            if (typeof arr === 'bigint') return arr;
            let limit = Math.min(arr.length, limbCount);
            for (let i = 0; i < limit; i++) {
                val |= BigInt(arr[i]) << BigInt(i * 32);
            }
            // If buffer was actually padded with negative sign extension, 
            // but we only read limit, we enforce the sign from the highest read limb.
        }
        
        let isNegative = (val & (1n << (totalBits - 1n))) !== 0n;
        if (isNegative) {
            val = val - (1n << totalBits);
        }
        
        if (isFP) {
            val >>= BigInt(fpBits);
        }
        return val;
    }

    decodeGoldenSpectrum(buffer) {
        if (typeof buffer === 'bigint') return buffer;
        let arr = buffer;
        if (buffer && buffer.data) arr = buffer.data;
        else if (Array.isArray(buffer) && buffer.length > 0 && typeof buffer[0] === 'object') {
            arr = buffer[0].results || buffer[0][Object.keys(buffer[0])[0]] || buffer[0];
        }
        if (typeof arr === 'bigint') return arr;
        const n = arr.length;
        let maxS = 0;
        for (let s = n - 1; s >= 1; s--) {
            if ((arr[s] | 0) !== 0) {
                maxS = s;
                break;
            }
        }
        if (maxS === 0) return 0n;
        let u = 0n;
        let v = 0n;
        for (let s = maxS; s >= 1; s--) {
            const w = BigInt(arr[s] | 0);
            const nextU = u + v + w;
            v = u;
            u = nextU;
        }
        return u;
    }

    toString(bufferOrTensor, base = 10, precisionBits = 0, isPBA = false) {
        let buffer = bufferOrTensor;
        if (bufferOrTensor instanceof BaseTensor) {
            throw new Error("toString requires raw buffer from compute(), not a Tensor. Call compute() first.");
        }
        let pbaMode = isPBA || (bufferOrTensor && bufferOrTensor.isPBA === true);
        let val = this._extractBigInt(buffer, false, pbaMode);
        
        let isNegative = val < 0n;
        if (isNegative) val = -val;

        if (precisionBits === 0) return (isNegative ? "-" : "") + val.toString(base);
        
        let shift = 1n << BigInt(precisionBits);
        let intPart = val / shift;
        let fracPart = val % shift;
        
        if (fracPart === 0n) return (isNegative ? "-" : "") + intPart.toString(base);
        
        let fracStr = "";
        let baseBig = BigInt(base);
        let maxFracDigits = 20; // limit fractional digits
        
        for (let i = 0; i < maxFracDigits; i++) {
            fracPart *= baseBig;
            let digit = fracPart / shift;
            fracStr += digit.toString(base);
            fracPart %= shift;
            if (fracPart === 0n) break;
        }
        
        return `${isNegative ? "-" : ""}${intPart.toString(base)}.${fracStr}`;
    }

    _cpuFib(n) {
        let nBig = typeof n === 'bigint' ? n : BigInt(n);
        if (nBig <= 0n) return 0n;
        if (nBig === 1n || nBig === 2n) return 1n;
        if (!this._fibCache) {
            this._fibCache = new Map([[0n, 0n], [1n, 1n], [2n, 1n], [3n, 2n], [4n, 3n], [5n, 5n]]);
        }
        const cached = this._fibCache.get(nBig);
        if (cached !== undefined) return cached;

        // O(log n) Fast Fibonacci Doubling: F_{2k} = F_k(2*F_{k+1} - F_k), F_{2k+1} = F_k^2 + F_{k+1}^2
        let topBit = 0n;
        let temp = nBig;
        while (temp > 1n) {
            temp >>= 1n;
            topBit += 1n;
        }
        let a = 0n;
        let b = 1n;
        for (let bit = topBit; bit >= 0n; bit--) {
            const c = a * ((b << 1n) - a);
            const d = a * a + b * b;
            if (((nBig >> bit) & 1n) === 0n) {
                a = c;
                b = d;
            } else {
                a = d;
                b = c + d;
            }
        }
        if (this._fibCache.size < 4096) {
            this._fibCache.set(nBig, a);
        }
        return a;
    }

    // --- High-Level Golden Calculus Methods ---

    // Encodes a BigInt, number, roots array, or GoldenDorf/Object into packed PBA Uint32Array words
    encodePBA(val, maxBins = null) {
        const baseBins = Math.max(1024, (this.builder.options.limbCount || 8) * 32);
        let roots = [];
        if (Array.isArray(val)) {
            roots = val;
        } else if (val instanceof GoldenDorf) {
            roots = val.getRoots();
        } else if (val && typeof val.toAlgebraic === 'function') {
            roots = val.toAlgebraic().getRoots();
        } else if (val instanceof BaseTensor) {
            if (val.isPBA && val.defaultInputs) {
                const firstVal = Object.values(val.defaultInputs)[0];
                if (firstVal instanceof Uint32Array) return firstVal;
            }
            const constVal = this.builder.constants[val.ref.id];
            if (constVal !== undefined) {
                const b = Array.isArray(constVal) ? constVal[0] : constVal;
                roots = GoldenDorf.factorIntegerToZeckendorf(BigInt(b));
            }
        } else if (typeof val === 'bigint' || typeof val === 'number') {
            roots = GoldenDorf.factorIntegerToZeckendorf(BigInt(val));
        }
        let highestRoot = 0;
        for (const r of roots) {
            const ri = Number(r);
            if (ri > highestRoot) highestRoot = ri;
        }
        const effMaxBins = maxBins !== null
            ? Math.max(maxBins, highestRoot + 1)
            : Math.max(baseBins, Math.ceil((highestRoot + 33) / 128) * 128);
        const limbCount = Math.ceil(effMaxBins / 32);
        const data = new Uint32Array(limbCount);
        for (const r of roots) {
            const rootIdx = Number(r);
            if (rootIdx >= 0 && rootIdx < effMaxBins) {
                const word = Math.floor(rootIdx / 32);
                const bit = rootIdx % 32;
                data[word] |= (1 << bit);
            }
        }
        return data;
    }

    // Decodes packed PBA Uint32Array words back to an exact BigInt integer
    decodePBA(buffer, maxBins = null) {
        if (typeof buffer === 'bigint') return buffer;
        let arr = buffer;
        if (buffer && buffer.data) arr = buffer.data;
        else if (Array.isArray(buffer) && buffer.length > 0 && typeof buffer[0] === 'object') {
            arr = buffer[0].results || buffer[0][Object.keys(buffer[0])[0]] || buffer[0];
        }
        if (!arr || (!Array.isArray(arr) && !(arr instanceof Uint32Array))) return 0n;
        
        const effMaxBins = maxBins !== null
            ? Math.max(maxBins, arr.length * 32)
            : Math.max(1024, (this.builder.options.limbCount || 8) * 32, arr.length * 32);
        let roots = [];
        const limit = Math.min(arr.length, Math.ceil(effMaxBins / 32));
        for (let w = 0; w < limit; w++) {
            const word = arr[w];
            if (word === 0) continue;
            for (let b = 0; b < 32; b++) {
                if ((word & (1 << b)) !== 0) {
                    roots.push(w * 32 + b);
                }
            }
        }
        return GoldenDorf.decodeZeckendorf(roots);
    }

    /**
     * Legacy PBA Golden Multiplication via Lucas-Shift sublogarithmic megakernel.
     * Operates in Zeckendorf PBA space.
     */
    pbaGoldenMul(a, b, options = {}) {
        // GoldenObject branch
        if (a instanceof GoldenObject || b instanceof GoldenObject) {
            let ga = a instanceof GoldenObject ? a : GoldenObject.fromDorf(GoldenDorf.fromBigInt(a));
            let gb = b instanceof GoldenObject ? b : GoldenObject.fromDorf(GoldenDorf.fromBigInt(b));
            return ga.goldenMul(gb, options.base || 7);
        }

        // GoldenDorf branch
        if (a instanceof GoldenDorf || b instanceof GoldenDorf) {
            let da = a instanceof GoldenDorf ? a : GoldenDorf.fromBigInt(a);
            let db = b instanceof GoldenDorf ? b : GoldenDorf.fromBigInt(b);
            return da.goldenMul(db, options.base || 7);
        }

        const maxBins = options.maxBins || (this.builder.options.limbCount * 32) || 1024;
        
        // If both are already PBA tensors directly in the graph
        if (a instanceof BaseTensor && a.isPBA && b instanceof BaseTensor && b.isPBA) {
            const outRef = this.builder.lucasMultiply(a.ref, b.ref, { maxBins, ...options });
            const tensor = new IntTensor(this, outRef, [1]);
            tensor.isPBA = true;
            tensor.maxBins = maxBins;
            tensor.defaultInputs = { ...(a.defaultInputs || {}), ...(b.defaultInputs || {}) };
            return tensor;
        }

        // Encode any number / BigInt / root-array / IntTensor to PBA
        const pbaA = this.encodePBA(a, maxBins);
        const pbaB = this.encodePBA(b, maxBins);

        const inputA = this.builder.input(this.builder._generateNodeId('pba_a'));
        const inputB = this.builder.input(this.builder._generateNodeId('pba_b'));
        const outRef = this.builder.lucasMultiply(inputA, inputB, { maxBins, ...options });

        const tensor = new IntTensor(this, outRef, [1]);
        tensor.isPBA = true;
        tensor.maxBins = maxBins;
        tensor.defaultInputs = {
            [inputA.id]: pbaA,
            [inputB.id]: pbaB
        };
        return tensor;
    }

    legacyGMul(a, b, options = {}) {
        return this.pbaGoldenMul(a, b, options);
    }

    lucasMul(a, b, options = {}) {
        return this.pbaGoldenMul(a, b, options);
    }

    lucasMultiply(a, b, options = {}) {
        return this.pbaGoldenMul(a, b, options);
    }

    goldenMul(a, b, options = {}) {
        return this.mwnGoldenMultiply(a, b, options);
    }

    gMul(a, b, options = {}) {
        return this.mwnGoldenMultiply(a, b, options);
    }

    gmul(a, b, options = {}) {
        return this.mwnGoldenMultiply(a, b, options);
    }

    /**
     * Legacy PBA Golden Division via Lucas-Shift sublogarithmic megakernel.
     * Operates like a normal division method for any number (BigInt, Integer,
     * Tensor, GoldenDorf, or GoldenObject), converting to Zeckendorf PBA space.
     */
    pbaGoldenDiv(a, b, options = {}) {
        // GoldenObject branch
        if (a instanceof GoldenObject || b instanceof GoldenObject) {
            let ga = a instanceof GoldenObject ? a : GoldenObject.fromDorf(GoldenDorf.fromBigInt(a));
            let gb = b instanceof GoldenObject ? b : GoldenObject.fromDorf(GoldenDorf.fromBigInt(b));
            return ga.goldenDiv(gb);
        }

        // GoldenDorf branch
        if (a instanceof GoldenDorf || b instanceof GoldenDorf) {
            let da = a instanceof GoldenDorf ? a : GoldenDorf.fromBigInt(a);
            let db = b instanceof GoldenDorf ? b : GoldenDorf.fromBigInt(b);
            let res = da.goldenDiv(db);
            return options.withRemainder ? res : res.quotient;
        }

        const maxBins = options.maxBins || (this.builder.options.limbCount * 32) || 1024;
        
        // If both are already PBA tensors directly in the graph
        if (a instanceof BaseTensor && a.isPBA && b instanceof BaseTensor && b.isPBA) {
            const outRef = this.builder.lucasDivide(a.ref, b.ref, { maxBins, ...options });
            const tensor = new IntTensor(this, outRef, [1]);
            tensor.isPBA = true;
            tensor.maxBins = maxBins;
            tensor.defaultInputs = { ...(a.defaultInputs || {}), ...(b.defaultInputs || {}) };
            return tensor;
        }

        // Encode any number / BigInt / root-array / IntTensor to PBA
        const pbaA = this.encodePBA(a, maxBins);
        const pbaB = this.encodePBA(b, maxBins);

        const inputA = this.builder.input(this.builder._generateNodeId('pba_a'));
        const inputB = this.builder.input(this.builder._generateNodeId('pba_b'));
        const outRef = this.builder.lucasDivide(inputA, inputB, { maxBins, ...options });

        const tensor = new IntTensor(this, outRef, [1]);
        tensor.isPBA = true;
        tensor.maxBins = maxBins;
        tensor.defaultInputs = {
            [inputA.id]: pbaA,
            [inputB.id]: pbaB
        };
        return tensor;
    }

    legacyGDiv(a, b, options = {}) {
        return this.pbaGoldenDiv(a, b, options);
    }

    lucasDiv(a, b, options = {}) {
        return this.pbaGoldenDiv(a, b, options);
    }

    lucasDivide(a, b, options = {}) {
        return this.pbaGoldenDiv(a, b, options);
    }

    goldenDiv(a, b, options = {}) {
        return this.mwnGoldenDivide(a, b, options);
    }

    gDiv(a, b, options = {}) {
        return this.mwnGoldenDivide(a, b, options);
    }

    gdiv(a, b, options = {}) {
        return this.mwnGoldenDivide(a, b, options);
    }

    div(a, b) {
        let ta = a instanceof BaseTensor ? a : this.int(a);
        let tb = b instanceof BaseTensor ? b : this.int(b);
        return ta.div(tb);
    }

    goldenMatrixTransform(a, options = {}) {
        this._ensureGoldenConstants();
        const inputTensor = a instanceof BaseTensor ? a : this.int(a);
        const a_fp = inputTensor.type === 'FP' ? inputTensor : inputTensor.fp();

        // USE GLOG! USE THE ENGINE!
        const glogVal = a_fp.lg();

        const maxBins = options.maxBins || Math.max(this.builder.options.maxBins || 0, (this.builder.options.limbCount * 32) || 1024);
        const deltaScaled = options.delta_scaled !== undefined ? options.delta_scaled : this.goldenDiscriminant;

        const ref = this.builder.goldenMatrixTransform(inputTensor.ref, glogVal.ref, {
            maxBins,
            delta_scaled: deltaScaled,
            ...options
        });
        const tensor = new IntTensor(this, ref, inputTensor.shape);
        tensor.isGMT = true;
        tensor.maxBins = Math.max(maxBins, this.builder.options.maxBins || 0, (this.builder.options.limbCount * 32) || 0);
        return tensor;
    }

    gmt(a, options = {}) {
        return this.goldenMatrixTransform(a, options);
    }

    lucasMatrixTransform(b, options = {}) {
        this._ensureGoldenConstants();
        const inputTensor = b instanceof BaseTensor ? b : this.int(b);
        const b_fp = inputTensor.type === 'FP' ? inputTensor : inputTensor.fp();

        // USE GLOG! USE THE ENGINE!
        const glogVal = b_fp.lg();

        const maxBins = options.maxBins || Math.max(this.builder.options.maxBins || 0, (this.builder.options.limbCount * 32) || 1024);
        const deltaScaled = options.delta_scaled !== undefined ? options.delta_scaled : this.goldenDiscriminant;

        const ref = this.builder.lucasMatrixTransform(inputTensor.ref, glogVal.ref, {
            maxBins,
            delta_scaled: deltaScaled,
            ...options
        });
        const tensor = new IntTensor(this, ref, inputTensor.shape);
        tensor.isLucas = true;
        tensor.maxBins = Math.max(maxBins, this.builder.options.maxBins || 0, (this.builder.options.limbCount * 32) || 0);
        return tensor;
    }

    lmt(b, options = {}) {
        return this.lucasMatrixTransform(b, options);
    }

    fmt(b, options = {}) {
        return this.lucasMatrixTransform(b, options);
    }

    bandedLucasMultiply(a, b, options = {}) {
        const maxBins = options.maxBins || Math.max(this.builder.options.maxBins || 0, (this.builder.options.limbCount * 32) || 1024);
        const wordsPerBand = options.words_per_band || 1;

        let tensorA = a instanceof BaseTensor ? a : this.int(a);
        let tensorB = b instanceof BaseTensor ? b : this.int(b);

        // If A is not already a PBA or matrix, transform A using GMT or PBA encoding
        let pbaA = tensorA;
        if (!tensorA.isPBA) {
            pbaA = this.goldenMatrixTransform(tensorA, { maxBins, ...options });
        }

        // If B is not already in Lucas basis, transform B using LMT
        let lucasB = tensorB;
        if (!tensorB.isLucas) {
            lucasB = this.lucasMatrixTransform(tensorB, { maxBins, ...options });
        }

        const outRef = this.builder.bandedLucasMultiply(pbaA.ref, lucasB.ref, {
            maxBins,
            words_per_band: wordsPerBand,
            isLucasB: true,
            ...options
        });

        const resTensor = new IntTensor(this, outRef, [1]);
        resTensor.isPBA = false;
        resTensor.isGoldenSpectrum = true;
        resTensor.maxBins = Math.max(maxBins, this.builder.options.maxBins || 0, (this.builder.options.limbCount * 32) || 0);
        resTensor.defaultInputs = { ...(pbaA.defaultInputs || {}), ...(lucasB.defaultInputs || {}) };
        return resTensor;
    }

    bandedMul(a, b, options = {}) {
        return this.bandedLucasMultiply(a, b, options);
    }

    mwnGoldenMultiply(a, b, options = {}) {
        if (a instanceof GoldenObject || b instanceof GoldenObject) {
            let ga = a instanceof GoldenObject ? a : GoldenObject.fromDorf(GoldenDorf.fromBigInt(a));
            let gb = b instanceof GoldenObject ? b : GoldenObject.fromDorf(GoldenDorf.fromBigInt(b));
            return ga.goldenMul(gb, options.base || 7);
        }

        if (a instanceof GoldenDorf || b instanceof GoldenDorf) {
            let da = a instanceof GoldenDorf ? a : GoldenDorf.fromBigInt(a);
            let db = b instanceof GoldenDorf ? b : GoldenDorf.fromBigInt(b);
            return da.goldenMul(db, options.base || 7);
        }

        const maxBins = options.maxBins || Math.max(this.builder.options.maxBins || 0, (this.builder.options.limbCount * 32) || 1024);
        const wordsPerBand = options.words_per_band || 1;
        const ordinalMode = options.ordinal_mode || 0;

        let tensorA = a instanceof BaseTensor ? a : this.int(a);
        let tensorB = b instanceof BaseTensor ? b : this.int(b);

        if (options.autoTransform) {
            if (!tensorA.isGMT && !tensorA.isPBA && ordinalMode === 0) {
                tensorA = this.goldenMatrixTransform(tensorA, { maxBins, ...options });
            }
            if (!tensorB.isLucas && ordinalMode === 0) {
                tensorB = this.lucasMatrixTransform(tensorB, { maxBins, ...options });
            }
        }

        const outRef = this.builder.mwnGoldenMultiply(tensorA.ref, tensorB.ref, {
            maxBins,
            words_per_band: wordsPerBand,
            ordinal_mode: ordinalMode,
            ...options
        });

        const resTensor = new IntTensor(this, outRef, [1]);
        resTensor.isPBA = false;
        resTensor.isGoldenSpectrum = true;
        resTensor.maxBins = Math.max(maxBins, this.builder.options.maxBins || 0, (this.builder.options.limbCount * 32) || 0);
        resTensor.defaultInputs = { ...(tensorA.defaultInputs || {}), ...(tensorB.defaultInputs || {}) };
        return resTensor;
    }

    goldenMulMWN(a, b, options = {}) {
        return this.mwnGoldenMultiply(a, b, options);
    }

    goldenMaterialize(a, options = {}) {
        const tensorA = a instanceof BaseTensor ? a : this.int(a);
        const maxBins = options.maxBins || Math.max(tensorA.maxBins || 0, this.builder.options.maxBins || 0, (this.builder.options.limbCount * 32) || 1024);
        const isBitpacked = Boolean((tensorA.isGMT || tensorA.isPBA) && !tensorA.isGoldenSpectrum) || Boolean(options.isBitpacked);
        const inputMode = options.input_mode !== undefined ? Number(options.input_mode) : (isBitpacked ? 1 : 0);

        const outRef = this.builder.goldenMaterialize(tensorA.ref, {
            maxBins,
            input_mode: inputMode,
            ...options
        });

        const resTensor = new IntTensor(this, outRef, [1]);
        resTensor.isPBA = false;
        resTensor.isGoldenSpectrum = false;
        resTensor.maxBins = Math.max(maxBins, this.builder.options.maxBins || 0, (this.builder.options.limbCount * 32) || 0);
        resTensor.defaultInputs = { ...(tensorA.defaultInputs || {}) };
        return resTensor;
    }

    gMaterialize(a, options = {}) {
        return this.goldenMaterialize(a, options);
    }

    materialize(a, options = {}) {
        return this.goldenMaterialize(a, options);
    }

    toMWN(a, options = {}) {
        return this.goldenMaterialize(a, options);
    }

    mwnGoldenDivide(a, b, options = {}) {
        if (a instanceof GoldenObject || b instanceof GoldenObject) {
            let ga = a instanceof GoldenObject ? a : GoldenObject.fromDorf(GoldenDorf.fromBigInt(a));
            let gb = b instanceof GoldenObject ? b : GoldenObject.fromDorf(GoldenDorf.fromBigInt(b));
            return ga.goldenDiv(gb);
        }

        if (a instanceof GoldenDorf || b instanceof GoldenDorf) {
            let da = a instanceof GoldenDorf ? a : GoldenDorf.fromBigInt(a);
            let db = b instanceof GoldenDorf ? b : GoldenDorf.fromBigInt(b);
            let res = da.goldenDiv(db);
            return options.withRemainder ? res : res.quotient;
        }

        const maxBins = options.maxBins || (this.builder.options.limbCount * 32) || 1024;
        let tensorA = a instanceof BaseTensor ? a : this.int(a);
        let tensorB = b instanceof BaseTensor ? b : this.int(b);

        // Automatically inspect whether A and B are already GMT/PBA transformed or raw MWNs:
        //   0: A is MWN, B is MWN (Direct SRAM load, zero Stage 1 Clenshaw!)
        //   1: Explicit sparse ordinal lists
        //   2: A is MWN, B is GMT/PBA ordinals (e.g. A.gDiv(B.gmt()))
        //   3: A is GMT/PBA ordinals, B is GMT/PBA ordinals (e.g. A.gmt().gDiv(B.gmt()))
        //   4: A is GMT/PBA ordinals, B is MWN (e.g. A.gmt().gDiv(B))
        const aIsTransformed = Boolean(tensorA.isGMT || tensorA.isPBA || options.isGMTA);
        const bIsTransformed = Boolean(tensorB.isGMT || tensorB.isPBA || tensorB.isLucas || options.isGMTB);

        let ordinalMode = options.ordinal_mode;
        if (ordinalMode === undefined) {
            if (!aIsTransformed && !bIsTransformed) {
                ordinalMode = 0;
            } else if (!aIsTransformed && bIsTransformed) {
                ordinalMode = 2;
            } else if (aIsTransformed && bIsTransformed) {
                ordinalMode = 3;
            } else {
                ordinalMode = 4;
            }
        }
        const returnRemainder = options.return_remainder || (options.withRemainder ? 1 : 0);

        const outRef = this.builder.mwnGoldenDivide(tensorA.ref, tensorB.ref, {
            maxBins,
            ordinal_mode: ordinalMode,
            return_remainder: returnRemainder,
            ...options
        });

        const resTensor = new IntTensor(this, outRef, [1]);
        resTensor.isPBA = false;
        resTensor.maxBins = maxBins;
        resTensor.defaultInputs = { ...(tensorA.defaultInputs || {}), ...(tensorB.defaultInputs || {}) };
        return resTensor;
    }

    goldenDivMWN(a, b, options = {}) {
        return this.mwnGoldenDivide(a, b, options);
    }
    
    // Evaluates Fibonacci(n) on the GPU using gExp
    // fib(n) = gExp(n - 2) because gExp(N) computes round(phi^(N+2) / sqrt(5))
    fib(nTensor) {
        let n = nTensor instanceof BaseTensor ? nTensor : this.int(nTensor);
        // Note: gExp takes FP tensor, so we cast to FP, subtract 2, and gExp it
        return n.fp().sub(this.fp(2n)).gExp();
    }

    async dorf(n, base = 'phi') {
        let sum = typeof n === 'bigint' || typeof n === 'number' ? BigInt(n) : await (n instanceof BaseTensor ? n : this.int(n)).compute().then(r => this._extractBigInt(r, n.type === 'FP'));
        let res = [];
        
        if (base === 'phi') {
            while (sum > 0n) {
                // g = floor(lg(sum)) + 2
                // fib(g) = gExp(g - 2) = gExp(floor(lg(sum)))
                let sumTensor = this.fp(sum);
                let gLogVal = sumTensor.gLog(); // This is floor(lg(sum))
                
                let gLogNum = await gLogVal.compute().then(r => this._extractBigInt(r, true)); // gLog now returns FPTensor
                let g = gLogNum + 2n;
                res.push(g);
                
                let fibGNum;
                if (g <= 1n) {
                    fibGNum = 1n;
                } else {
                    let fibG = sumTensor.gLog().gExp(); // gExp(floor(lg(sum)))
                    fibGNum = await fibG.compute().then(r => this._extractBigInt(r, true)); // gExp now returns FPTensor
                }
                
                if (fibGNum === 0n) {
                    // Prevent infinite loops if GPU evaluates to 0
                    fibGNum = sum;
                }
                sum -= fibGNum;
            }
        } else if (base === 2n || base === 2) {
            while (sum > 0n) {
                let sumTensor = this.fp(sum);
                // g = floor(log2(sum))
                let gLogVal = sumTensor.log2(this.fp(0n)).floor(); 
                let g = await gLogVal.compute().then(r => this._extractBigInt(r, true));
                res.push(g);
                
                let pow2G = gLogVal.exp2(this.fp(0n)).round();
                let pow2GNum = await pow2G.compute().then(r => this._extractBigInt(r, true));
                sum -= pow2GNum;
            }
        } else {
            throw new Error("dorf: arbitrary basis not yet fully implemented, use 'phi' or 2.");
        }
        return res.map(v => v.toString());
    }

    factor(n, a = 1n) {
        let nBig = BigInt(n);
        let aBig = BigInt(a);
        
        let factors = [
            this._cpuFib(aBig),
            this._cpuFib(aBig + 1n)
        ];
        
        let terms = [
            this._cpuFib(nBig - aBig - 1n),
            this._cpuFib(nBig - aBig)
        ];
        
        let summerands = [
            terms[0] * factors[0],
            terms[1] * factors[1]
        ];
        
        let fb = this._cpuFib(nBig);
        
        return { 
            factors: factors.map(x => this.int(x)), 
            terms: terms.map(x => this.int(x)), 
            summerands: summerands.map(x => this.int(x)), 
            fb: this.int(fb) 
        };
    }

    mwnPisanoMod(nInput, mBaseIndex = 5, options = {}) {
        const tensorN = nInput instanceof BaseTensor ? nInput : this.int(nInput);
        const isGoldenSpectrum = Boolean(tensorN.isGoldenSpectrum || options.isGoldenSpectrum);
        const isTransformed = Boolean((tensorN.isGMT || tensorN.isPBA) && !isGoldenSpectrum) || Boolean(options.isGMT);
        const ordinalMode = options.ordinal_mode !== undefined
            ? Number(options.ordinal_mode)
            : (isGoldenSpectrum ? 3 : (isTransformed ? 2 : 0));
        const limbCount = this.builder.options.limbCount || 8;
        const defaultBins = Math.max((limbCount * 32) || 1024, Number(mBaseIndex) + 2);
        const maxBins = options.maxBins || (tensorN.maxBins ? Math.max(tensorN.maxBins, defaultBins) : defaultBins);
        const outRef = this.builder.mwnPisanoMod(tensorN.ref, Number(mBaseIndex), {
            ordinal_mode: ordinalMode,
            maxBins,
            ...options
        });
        const resTensor = new IntTensor(this, outRef, [1]);
        resTensor.isPBA = false;
        resTensor.isGoldenSpectrum = true;
        resTensor.maxBins = maxBins;
        resTensor.defaultInputs = { ...(tensorN.defaultInputs || {}) };
        return resTensor;
    }

    mwnAdic(xInput, baseVal = 5, numDigits = 8, options = {}) {
        const tensorX = xInput instanceof BaseTensor ? xInput : this.int(xInput);
        const isGoldenSpectrum = Boolean(tensorX.isGoldenSpectrum || options.isGoldenSpectrum);
        const isTransformed = Boolean((tensorX.isGMT || tensorX.isPBA) && !isGoldenSpectrum) || Boolean(options.isGMT);
        const ordinalMode = options.ordinal_mode !== undefined
            ? Number(options.ordinal_mode)
            : (isGoldenSpectrum ? 3 : (isTransformed ? 2 : 0));
        const maxDigits = this.builder.options.limbCount || 8;
        const clampedDigits = Math.max(1, Math.min(Number(numDigits), maxDigits));
        const maxBins = options.maxBins || tensorX.maxBins || (maxDigits * 32) || 1024;
        const outRef = this.builder.mwnAdic(tensorX.ref, Number(baseVal), clampedDigits, {
            ordinal_mode: ordinalMode,
            maxBins,
            ...options
        });
        const resTensor = new IntTensor(this, outRef, [1]);
        resTensor.isPBA = false;
        resTensor.adicBase = BigInt(baseVal);
        resTensor.adicDigits = clampedDigits;
        resTensor.defaultInputs = { ...(tensorX.defaultInputs || {}) };
        return resTensor;
    }

    // Zero-multiplication closed-form F_n mod F_m using reflection/rank laws (or GPU MWNPisanoModProcess when passed a BaseTensor)
    pisanoMod(n_index, m_base_index, options = {}) {
        if (n_index instanceof BaseTensor || options.asTensor) {
            return this.mwnPisanoMod(n_index, m_base_index, options);
        }

        let n = typeof n_index === 'bigint' ? n_index : BigInt(n_index);
        let m = typeof m_base_index === 'bigint' ? m_base_index : BigInt(m_base_index);

        if (m <= 2n) {
            if (m === 1n || m === 2n) return 0n;
            throw new Error("Base index for pisanoMod must be >= 3");
        }

        if (n < 0n) {
            const absN = -n;
            const r = this.pisanoMod(absN, m);
            if (r === 0n || (absN & 1n) === 1n) return r;
            return this._cpuFib(m) - r;
        }

        const isOdd = (m & 1n) === 1n;
        const p = isOdd ? (m << 2n) : (m << 1n);
        const z = n % p;
        const i = z % m;

        if (i === 0n) return 0n;

        const rank = z / m;
        if (rank === 0n) return this._cpuFib(i);

        if (isOdd) {
            // Rank 0: +F_i
            // Rank 1: +F_{m-i} (odd i) or F_m - F_{m-i} (even i)
            // Rank 2: F_m - F_i
            // Rank 3: F_m - F_{m-i} (odd i) or +F_{m-i} (even i)
            if (rank === 2n) return this._cpuFib(m) - this._cpuFib(i);
            const j = m - i;
            const f_j = this._cpuFib(j);
            const isPos = (rank === 1n) ? ((i & 1n) === 1n) : ((i & 1n) === 0n);
            return isPos ? f_j : (this._cpuFib(m) - f_j);
        } else {
            // Even m, Rank 1: +F_j (odd j) or F_m - F_j (even j) where j = m - i
            const j = m - i;
            const f_j = this._cpuFib(j);
            return ((j & 1n) === 1n) ? f_j : (this._cpuFib(m) - f_j);
        }
    }

    gMod(n_index, m_base_index, options = {}) {
        return this.pisanoMod(n_index, m_base_index, options);
    }

    async gmod(n_index, m_base_index, options = {}) {
        if (n_index instanceof BaseTensor || options.asTensor) {
            return this.mwnPisanoMod(n_index, m_base_index, options);
        }
        if (options.gpu) {
            const val = await this.mwnPisanoMod(this.int(n_index), m_base_index, options).toBigInt();
            return val.toString();
        }
        return this.pisanoMod(n_index, m_base_index).toString();
    }

    // Fast bit-length helper for BigInt
    _bitLengthBigInt(n) {
        const x = n < 0n ? -n : n;
        if (x === 0n) return 0;
        return x.toString(2).length;
    }

    // Detects in O(log k) whether val === F_k for some k >= 3; returns BigInt k or null
    _detectFibonacciIndex(val) {
        const target = BigInt(val);
        if (target < 2n) return null;
        if (target === 2n) return 3n;
        if (target === 3n) return 4n;
        if (target === 5n) return 5n;

        const bits = this._bitLengthBigInt(target);
        // log2(F_k) = k * log2(phi) - log2(sqrt(5)) ≈ 0.6942419136 * k - 1.160964
        let lo = BigInt(Math.max(6, Math.floor((bits - 1) / 0.6943)));
        let hi = BigInt(Math.ceil((bits + 3) / 0.6942));
        while (lo <= hi) {
            const mid = (lo + hi) >> 1n;
            const fm = this._cpuFib(mid);
            if (fm === target) return mid;
            if (fm < target) lo = mid + 1n;
            else hi = mid - 1n;
        }
        return null;
    }

    // Deterministic / strong Miller-Rabin primality test for BigInt
    _isProbablePrime(n) {
        const num = BigInt(n);
        if (num < 2n) return false;
        const smallPrimes = [2n, 3n, 5n, 7n, 11n, 13n, 17n, 19n, 23n, 29n, 31n, 37n];
        for (const p of smallPrimes) {
            if (num === p) return true;
            if (num % p === 0n) return false;
        }
        let d = num - 1n;
        let s = 0n;
        while ((d & 1n) === 0n) {
            d >>= 1n;
            s++;
        }
        for (const a of smallPrimes) {
            if (a >= num) break;
            let x = this.modPow(a, d, num);
            if (x === 1n || x === num - 1n) continue;
            let composite = true;
            for (let r = 1n; r < s; r++) {
                x = (x * x) % num;
                if (x === num - 1n) {
                    composite = false;
                    break;
                }
            }
            if (composite) return false;
        }
        return true;
    }

    // Brent's cycle-finding Pollard-rho factorizer with bounded step budget
    _pollardRhoBrent(n, maxSteps = 500000) {
        if ((n & 1n) === 0n) return 2n;
        if (this._isProbablePrime(n)) return n;

        let totalSteps = 0;
        for (let c = 1n; c < 64n; c++) {
            let y = 2n;
            let r = 1n;
            let q = 1n;
            let g = 1n;
            let ys = 2n;
            let x = 2n;
            const m = 128n;

            while (g === 1n) {
                x = y;
                for (let i = 0n; i < r; i++) {
                    y = (y * y + c) % n;
                }
                let k = 0n;
                while (k < r && g === 1n) {
                    ys = y;
                    const lim = m < (r - k) ? m : (r - k);
                    for (let i = 0n; i < lim; i++) {
                        y = (y * y + c) % n;
                        const diff = x > y ? x - y : y - x;
                        q = (q * diff) % n;
                        totalSteps++;
                        if (totalSteps >= maxSteps) return null;
                    }
                    g = this._gcdBigInt(q, n);
                    k += m;
                }
                r <<= 1n;
            }
            if (g === n) {
                do {
                    ys = (ys * ys + c) % n;
                    const diff = x > ys ? x - ys : ys - x;
                    g = this._gcdBigInt(diff, n);
                    totalSteps++;
                    if (totalSteps >= maxSteps) return null;
                } while (g === 1n);
            }
            if (g > 1n && g < n) return g;
        }
        return null;
    }

    // Prime factorization of BigInt n -> Map<prime, exponent>
    _factorBigInt(n, maxRhoSteps = 500000) {
        let rem = BigInt(n);
        const factors = new Map();
        const addFactor = (p, e = 1n) => factors.set(p, (factors.get(p) || 0n) + e);

        if (rem <= 1n) return factors;

        let z = 0n;
        while ((rem & 1n) === 0n) {
            rem >>= 1n;
            z++;
        }
        if (z > 0n) addFactor(2n, z);

        for (let d = 3n; d <= 10000n && d * d <= rem; d += 2n) {
            if (rem % d === 0n) {
                let e = 0n;
                while (rem % d === 0n) {
                    rem /= d;
                    e++;
                }
                addFactor(d, e);
            }
        }
        if (rem === 1n) return factors;

        const stack = [rem];
        while (stack.length > 0) {
            const cur = stack.pop();
            if (cur === 1n) continue;
            if (this._isProbablePrime(cur)) {
                addFactor(cur, 1n);
                continue;
            }
            // Check exact square root before Pollard-rho
            const f = this._pollardRhoBrent(cur, maxRhoSteps);
            if (!f || f === cur) {
                throw new Error(`pisanoPeriod: integer factorization exceeded Pollard-rho step budget (${maxRhoSteps}) on ${this._bitLengthBigInt(cur)}-bit composite cofactor`);
            }
            stack.push(f);
            stack.push(cur / f);
        }
        return factors;
    }

    // Fast 3-multiply binary Fibonacci doubling: returns [F_n mod m, F_{n+1} mod m] for n >= 0
    _fibPairMod(n, m) {
        const mod = BigInt(m);
        if (mod === 1n) return [0n, 0n];
        const idx = BigInt(n);
        if (idx === 0n) return [0n, 1n % mod];

        let topBit = 0n;
        let temp = idx;
        while (temp > 1n) {
            temp >>= 1n;
            topBit += 1n;
        }
        let a = 0n;
        let b = 1n;
        for (let bit = topBit; bit >= 0n; bit--) {
            const twoBMinusA = ((b << 1n) - a % mod + mod) % mod;
            const c = (a * twoBMinusA) % mod;
            const d = (a * a + b * b) % mod;
            if (((idx >> bit) & 1n) === 0n) {
                a = c;
                b = d;
            } else {
                a = d;
                b = (c + d) % mod;
            }
        }
        return [a, b];
    }

    // Algebraic phi-Frobenius period multiple for prime p:
    // Rooted in Z[phi]/(p): Legendre(5/p) = +1 => phi in F_p^* => pi(p) | (p - 1);
    // Legendre(5/p) = -1 => phi in F_{p^2}^* with norm -1 => pi(p) | 2*(p + 1).
    _phiFrobeniusExponent(p) {
        if (p === 2n) return 3n;
        if (p === 3n) return 8n;
        if (p === 5n) return 20n;
        const r5 = p % 5n;
        return (r5 === 1n || r5 === 4n) ? (p - 1n) : (2n * (p + 1n));
    }

    // Exact minimal Pisano period pi(p) for prime p via phi-group order reduction
    _pisanoPeriodPrime(p, maxRhoSteps = 500000) {
        if (p === 2n) return 3n;
        if (p === 3n) return 8n;
        if (p === 5n) return 20n;
        if (!this._pisanoCache) this._pisanoCache = new Map();
        if (this._pisanoCache.has(p)) return this._pisanoCache.get(p);

        let order = this._phiFrobeniusExponent(p);
        const candFactors = this._factorBigInt(order, maxRhoSteps);
        for (const [q] of candFactors.entries()) {
            while (order % q === 0n) {
                const testOrder = order / q;
                const [f0, f1] = this._fibPairMod(testOrder, p);
                if (f0 === 0n && f1 === 1n) {
                    order = testOrder;
                } else {
                    break;
                }
            }
        }
        this._pisanoCache.set(p, order);
        return order;
    }

    // Exact Pisano period pi(m):
    // 1. Closed-form O(1) Matijasevic law when m = F_k^D (pi(F_k^D) = pi(F_k) * F_k^(D-1)).
    // 2. Dynamic O(log k) Fibonacci detection if m itself is a Fibonacci number F_k.
    // 3. Algebraic phi-rooted Legendre/Frobenius order reduction + Pollard-rho + Wall prime-power lifting.
    pisanoPeriod(m, fkBaseIndex = null, numDigits = 1, options = {}) {
        if (fkBaseIndex !== null) {
            const k = BigInt(fkBaseIndex);
            const D = BigInt(numDigits);
            if (k <= 2n) return 1n;
            const fk = this._cpuFib(k);
            // Exact minimal Pisano period for all k >= 3 (Fulton-Morris / Wall):
            // k = 3 -> 3; even k >= 4 -> 2k; odd k >= 5 -> 4k.
            const piFk = k === 3n ? 3n : ((k & 1n) === 0n ? 2n * k : 4n * k);
            return piFk * (fk ** (D - 1n));
        }
        const mod = BigInt(m);
        if (mod <= 0n) return 0n;
        if (mod === 1n) return 1n;
        if (!this._pisanoCache) this._pisanoCache = new Map();
        if (this._pisanoCache.has(mod)) return this._pisanoCache.get(mod);

        // Check if mod happens to be a Fibonacci number F_k
        const detectedFk = this._detectFibonacciIndex(mod);
        if (detectedFk !== null) {
            const period = detectedFk === 3n ? 3n : ((detectedFk & 1n) === 0n ? 2n * detectedFk : 4n * detectedFk);
            this._pisanoCache.set(mod, period);
            return period;
        }

        const maxRhoSteps = options.maxRhoSteps || 500000;
        const knownPrimeBase = options.knownPrimeBase ? BigInt(options.knownPrimeBase) : null;

        let rem = mod;
        let factorMap;
        if (knownPrimeBase !== null && knownPrimeBase > 1n && rem % knownPrimeBase === 0n && this._isProbablePrime(knownPrimeBase)) {
            let exp = 0n;
            while (rem % knownPrimeBase === 0n) {
                rem /= knownPrimeBase;
                exp++;
            }
            factorMap = rem > 1n ? this._factorBigInt(rem, maxRhoSteps) : new Map();
            factorMap.set(knownPrimeBase, (factorMap.get(knownPrimeBase) || 0n) + exp);
        } else {
            factorMap = this._factorBigInt(rem, maxRhoSteps);
        }

        let lcmPeriod = 1n;
        for (const [p, exp] of factorMap.entries()) {
            const piP = this._pisanoPeriodPrime(p, maxRhoSteps);
            let piPE = piP;
            if (exp > 1n) {
                // Wall's prime-power lifting with explicit Wall-Sun-Sun verification
                let pk = p;
                for (let level = 2n; level <= exp; level++) {
                    pk *= p;
                    const [f0, f1] = this._fibPairMod(piPE, pk);
                    if (f0 !== 0n || f1 !== 1n) {
                        piPE *= p;
                    }
                }
            }
            lcmPeriod = (lcmPeriod / this._gcdBigInt(lcmPeriod, piPE)) * piPE;
        }

        this._pisanoCache.set(mod, lcmPeriod);
        return lcmPeriod;
    }

    // Fast O(log n) modular Fibonacci F_n mod m via 3-multiply binary fast doubling (with closed-form pisanoMod shortcut if m = F_k)
    fibMod(n, m, fkBaseIndex = null) {
        const mod = BigInt(m);
        if (mod === 1n) return 0n;
        const idx = BigInt(n);
        if (fkBaseIndex !== null && mod === this._cpuFib(BigInt(fkBaseIndex))) {
            return this.pisanoMod(idx, BigInt(fkBaseIndex));
        }
        if (idx === 0n) return 0n;
        if (idx < 0n) {
            const absN = -idx;
            const [r] = this._fibPairMod(absN, mod);
            return (absN & 1n) === 1n ? r : (mod - r) % mod;
        }
        if (idx === 1n || idx === 2n) return 1n % mod;
        return this._fibPairMod(idx, mod)[0];
    }

    // Evaluates a Superpower G-Tower [a, x, y, z, ...] = F_{F_{F_{F_a + x} + y} + z} modulo M
    // (or [a] = F_a modulo M when length === 1).
    // Uses Matijasevic's Lemma when M = F_k^D, and phi-rooted Pisano reduction when M = p^D.
    gTowerMod(indices, m, fkBaseIndex = null, numDigits = 1, options = {}) {
        const mod = BigInt(m);
        if (mod === 1n) return 0n;
        if (!indices || indices.length === 0) throw new Error("gTowerMod requires non-empty indices array");

        const isSingleFk = fkBaseIndex !== null && BigInt(numDigits) === 1n;
        if (indices.length === 1) {
            return this.fibMod(BigInt(indices[0]), mod, isSingleFk ? fkBaseIndex : null);
        }

        const knownPrimeBase = options.knownPrimeBase ? BigInt(options.knownPrimeBase) : null;

        // Algebraic fast-path for 2-level towers [a, x] = F_{F_a + x} mod p^D on arbitrary primes p (even 2048+ bits):
        // T(p) * p^(D-1) is an exact period multiple in Z[phi]/(p^D) without needing to factor (p - 1) or 2*(p + 1)!
        if (
            indices.length === 2 &&
            fkBaseIndex === null &&
            knownPrimeBase !== null &&
            mod === (knownPrimeBase ** BigInt(numDigits)) &&
            this._isProbablePrime(knownPrimeBase)
        ) {
            const levelMod = this._phiFrobeniusExponent(knownPrimeBase) * (knownPrimeBase ** (BigInt(numDigits) - 1n));
            let expVal = this.fibMod(BigInt(indices[0]), levelMod);
            const offset = BigInt(indices[1]);
            expVal = ((expVal + offset) % levelMod + levelMod) % levelMod;
            return this.fibMod(expVal, mod);
        }

        const pChain = [mod];
        let curMod = mod;
        const fkVal = fkBaseIndex !== null ? this._cpuFib(BigInt(fkBaseIndex)) : null;
        for (let i = 0; i < indices.length - 1; i++) {
            if (i === 0 && fkBaseIndex !== null) {
                curMod = this.pisanoPeriod(curMod, fkBaseIndex, numDigits, options);
            } else if (fkVal !== null && fkVal > 1n && curMod % fkVal === 0n) {
                // Factor curMod = coeff * fkVal^exp so we use Matijasevic's Lemma at every tower level
                let exp = 0n;
                let rem = curMod;
                while (rem % fkVal === 0n) {
                    rem /= fkVal;
                    exp++;
                }
                const piFkPow = this.pisanoPeriod(fkVal ** exp, fkBaseIndex, exp, options);
                const piRem = this.pisanoPeriod(rem, null, 1, options);
                curMod = (piRem / this._gcdBigInt(piRem, piFkPow)) * piFkPow;
            } else {
                curMod = this.pisanoPeriod(curMod, null, 1, options);
            }
            pChain.push(curMod);
            if (curMod === 1n) break;
        }

        let currentVal = BigInt(indices[0]);
        for (let i = 1; i < indices.length; i++) {
            const offset = BigInt(indices[i]);
            const levelMod = pChain[Math.min(indices.length - i, pChain.length - 1)];
            currentVal = this.fibMod(currentVal, levelMod);
            currentVal = levelMod > 0n ? ((currentVal + offset) % levelMod + levelMod) % levelMod : (currentVal + offset);
        }

        return this.fibMod(currentVal, mod, isSingleFk ? fkBaseIndex : null);
    }

    // Extended Euclidean Modular Inverse: a^-1 mod m
    modInverse(a, m) {
        const m0 = BigInt(m);
        if (m0 === 1n) return 0n;
        let old_r = m0;
        let r = ((BigInt(a) % m0) + m0) % m0;
        let old_t = 0n;
        let t = 1n;
        while (r !== 0n) {
            const q = old_r / r;
            const next_r = old_r - q * r;
            old_r = r;
            r = next_r;
            const next_t = old_t - q * t;
            old_t = t;
            t = next_t;
        }
        if (old_r !== 1n) {
            throw new Error(`modInverse: ${a} and ${m} are not coprime (gcd = ${old_r})`);
        }
        return ((old_t % m0) + m0) % m0;
    }

    _gcdBigInt(a, b) {
        let x = a < 0n ? -a : a;
        let y = b < 0n ? -b : b;
        while (y !== 0n) {
            const t = x % y;
            x = y;
            y = t;
        }
        return x;
    }

    _evalAdicOperand(op, mod, fkIdx, numDigits, options = {}) {
        if (Array.isArray(op)) {
            return this.gTowerMod(op, mod, fkIdx, numDigits, options);
        } else if (op && typeof op === 'object' && op.tower) {
            return this.gTowerMod(op.tower, mod, fkIdx, numDigits, options);
        } else if (op && typeof op === 'object' && Array.isArray(op.zeckendorf)) {
            const isSingleFk = fkIdx !== null && BigInt(numDigits) === 1n;
            const dNum = Number(numDigits);
            const hasFkLaw = fkIdx !== null && BigInt(fkIdx) >= 3n;
            const piPeriod = (!isSingleFk && hasFkLaw)
                ? this.pisanoPeriod(mod, fkIdx, numDigits, options)
                : 0n;

            let sum = 0n;
            const posScalars = [];

            for (const item of op.zeckendorf) {
                if (Array.isArray(item)) {
                    sum = (sum + this.gTowerMod(item, mod, fkIdx, numDigits, options)) % mod;
                    continue;
                }
                const rawR = BigInt(item);
                if (rawR === 0n) continue;
                if (hasFkLaw && this.gValuation(rawR, fkIdx) >= dNum) {
                    continue;
                }
                if (isSingleFk) {
                    sum = (sum + this.pisanoMod(rawR, fkIdx)) % mod;
                    continue;
                }
                if (rawR < 0n) {
                    sum = (sum + this.fibMod(rawR, mod, null)) % mod;
                    continue;
                }
                const rRed = piPeriod > 0n ? (rawR % piPeriod) : rawR;
                if (rRed > 0n) {
                    posScalars.push(rRed);
                }
            }

            if (posScalars.length > 0) {
                posScalars.sort((a, b) => (a < b ? -1 : (a > b ? 1 : 0)));
                let curIdx = 0n;
                let f0 = 0n;
                let f1 = 1n % mod;
                for (let i = 0; i < posScalars.length; i++) {
                    const target = posScalars[i];
                    const delta = target - curIdx;
                    if (delta > 0n) {
                        if (delta <= 16n) {
                            const steps = Number(delta);
                            for (let s = 0; s < steps; s++) {
                                const f2 = (f0 + f1) % mod;
                                f0 = f1;
                                f1 = f2;
                            }
                        } else {
                            const [d0, d1] = this._fibPairMod(delta, mod);
                            const dm1 = (d1 - d0 + mod) % mod;
                            const nextF0 = (f0 * dm1 + f1 * d0) % mod;
                            const nextF1 = (f0 * d0 + f1 * d1) % mod;
                            f0 = nextF0;
                            f1 = nextF1;
                        }
                        curIdx = target;
                    }
                    sum = (sum + f0) % mod;
                }
            }
            return sum;
        }
        return ((BigInt(op) % mod) + mod) % mod;
    }

    _adicDivide(numInput, denInput, base, fkIdx, numDigits, options = {}) {
        const mod = base ** BigInt(numDigits);
        const denRes = this._evalAdicOperand(denInput, mod, fkIdx, numDigits, options);
        if (this._gcdBigInt(denRes, mod) === 1n) {
            const numRes = this._evalAdicOperand(numInput, mod, fkIdx, numDigits, options);
            return (numRes * this.modInverse(denRes, mod)) % mod;
        }

        // Valuation Lifting & Cancellation:
        // When base divides den (e.g. dividing F_n / F_m in base F_m where m | n),
        // lift precision to base^(numDigits + liftExtra), cancel gcd(den, liftedMod), and invert!
        const liftDigits = numDigits + 4;
        const liftedMod = base ** BigInt(liftDigits);
        const numLifted = this._evalAdicOperand(numInput, liftedMod, fkIdx, liftDigits, options);
        const denLifted = this._evalAdicOperand(denInput, liftedMod, fkIdx, liftDigits, options);
        const g = this._gcdBigInt(denLifted, liftedMod);
        if (g === liftedMod || numLifted % g !== 0n) {
            throw new Error(`Adic division failed: denominator valuation g=${g} does not divide numerator (${numLifted % g})`);
        }
        const numRed = numLifted / g;
        const denRed = denLifted / g;
        const modRed = liftedMod / g;
        const invDen = this.modInverse(denRed, modRed);
        return ((numRed * invDen) % modRed) % mod;
    }

    /**
     * Computes the G-adic (F_k-adic) expansion (digits [d_0, d_1, ..., d_{D-1}] in base F_k)
     * Supports:
     *   1. Superpower Tower array: N.gAdic([a, x, y, z], k, numDigits)
     *   2. Rational / Golden Tower fraction: N.gAdic({ num, den }, k, numDigits)
     *   3. Integer / BigInt: N.gAdic(val, k, numDigits)
     */
    gAdic(input, k_base_index = 5n, numDigits = 7, options = {}) {
        const k = BigInt(k_base_index);
        if (input instanceof BaseTensor || options.asTensor) {
            const baseFk = k <= 2n ? 1n : this._cpuFib(k);
            return this.mwnAdic(input, Number(baseFk), Number(numDigits), { ...options, k_base: Number(k) });
        }
        if (k <= 2n) return { base: 1n, digits: new Array(numDigits).fill(0n), residue: 0n, trailingZeros: numDigits };
        const baseFk = this._cpuFib(k);
        const mod = baseFk ** BigInt(numDigits);

        let residue = 0n;
        if (input && typeof input === 'object' && input.num !== undefined && input.den !== undefined) {
            residue = this._adicDivide(input.num, input.den, baseFk, k, numDigits, options);
        } else {
            residue = this._evalAdicOperand(input, mod, k, numDigits, options);
        }

        const digits = [];
        let temp = residue;
        let trailingZeros = 0;
        let countingZeros = true;
        for (let i = 0; i < numDigits; i++) {
            const d = temp % baseFk;
            digits.push(d);
            if (countingZeros) {
                if (d === 0n) trailingZeros++;
                else countingZeros = false;
            }
            temp /= baseFk;
        }
        return { base: baseFk, k, digits, residue, modulus: mod, trailingZeros };
    }

    /**
     * Computes the classical p-adic expansion (digits [d_0, d_1, ..., d_{D-1}] in prime base p)
     * Supports:
     *   1. Superpower Tower array: N.pAdic([a, x, y, z], p, numDigits)
     *   2. Rational / Golden Tower fraction: N.pAdic({ num, den }, p, numDigits)
     *   3. Integer / BigInt: N.pAdic(val, p, numDigits)
     *   4. GPU IntTensor: N.pAdic(tensor, p, numDigits) -> returns IntTensor via MWNAdicProcess
     */
    pAdic(input, p_base = 5n, numDigits = 7, options = {}) {
        const p = BigInt(p_base);
        if (p <= 1n) throw new Error("pAdic base p must be >= 2");
        const fkIdx = options.fkIdx !== undefined ? options.fkIdx : this._detectFibonacciIndex(p);
        if (input instanceof BaseTensor || options.asTensor) {
            const kBase = options.k_base !== undefined ? Number(options.k_base) : (fkIdx !== null ? Number(fkIdx) : 0);
            return this.mwnAdic(input, Number(p), Number(numDigits), { ...options, k_base: kBase });
        }
        const mod = p ** BigInt(numDigits);

        const evalOpts = fkIdx === null ? { ...options, knownPrimeBase: p } : options;

        let residue = 0n;
        if (input && typeof input === 'object' && input.num !== undefined && input.den !== undefined) {
            residue = this._adicDivide(input.num, input.den, p, fkIdx, numDigits, evalOpts);
        } else {
            residue = this._evalAdicOperand(input, mod, fkIdx, numDigits, evalOpts);
        }

        const digits = [];
        let temp = residue;
        let trailingZeros = 0;
        let countingZeros = true;
        for (let i = 0; i < numDigits; i++) {
            const d = temp % p;
            digits.push(d);
            if (countingZeros) {
                if (d === 0n) trailingZeros++;
                else countingZeros = false;
            }
            temp /= p;
        }
        return { base: p, digits, residue, modulus: mod, trailingZeros };
    }

    reconstructAdic(digits, base) {
        const b = BigInt(base);
        let val = 0n;
        let pow = 1n;
        for (const d of digits) {
            val += BigInt(d) * pow;
            pow *= b;
        }
        return val;
    }

    /**
     * Analytical O(1) Trailing-Zero Valuation v_{F_k}(F_N) (Lengyel & Halton-Matijasevic Theorem).
     * Computes the exact number of trailing zeros of F_N (or a pure Golden Tower [n, 0, 0, ...])
     * in base F_k WITHOUT computing F_N or any Pisano periods!
     *   - For k = 3 (F_3 = 2, Binary trailing zeros): uses Lengyel's Theorem:
     *       v_2(F_N) = 0 (if 3 !| N), 1 (if N === 3 mod 6), or 2 + v_2(N) (if 6 | N).
     *       For a pure tower of L levels starting at N (with 6 | N): v_2(T_L) = v_2(N) + 2*L.
     *   - For k >= 4 (Base F_k): uses Halton-Matijasevic Lifting-the-Exponent:
     *       v_{F_k}(F_N) = 0 (if k !| N), or 1 + v_{F_k}(N / k) (if k | N).
     */
    gValuation(nOrTower, k_base_index = 3n) {
        const k = BigInt(k_base_index);
        if (k < 3n) throw new Error("gValuation requires k_base_index >= 3");

        // Check if input is a pure tower [n, 0, 0, ...] of L levels
        if (Array.isArray(nOrTower) && nOrTower.length > 1 && nOrTower.slice(1).every(x => BigInt(x) === 0n)) {
            const L = nOrTower.length;
            const n0 = BigInt(nOrTower[0]);
            if (k === 3n && n0 % 6n === 0n) {
                let v2 = 0;
                let temp = n0 < 0n ? -n0 : n0;
                while (temp > 0n && (temp & 1n) === 0n) {
                    v2++;
                    temp >>= 1n;
                }
                return v2 + 2 * L;
            }
            // For general k: if gcd/period condition holds at level 1, each extra level adds +1
            const v1 = this.gValuation(n0, k);
            if (v1 > 0) {
                const piK = this.pisanoPeriod(k);
                const fk = this._cpuFib(k);
                // If F_{n0} is a multiple of k * F_k (i.e. pi(k) | n0 and k | n0), each subsequent F-application adds +1 trailing zero!
                if (n0 % piK === 0n) {
                    return v1 + (L - 1);
                }
            }
        }

        const rawN = Array.isArray(nOrTower) ? BigInt(nOrTower[0]) : BigInt(nOrTower);
        const N = rawN < 0n ? -rawN : rawN;
        if (N === 0n) return Infinity;

        if (k === 3n) {
            // Lengyel's Law for F_3 = 2 (Binary trailing zeros)
            if (N % 3n !== 0n) return 0;
            if (N % 6n === 3n) return 1;
            let v2 = 0;
            let temp = N;
            while ((temp & 1n) === 0n) {
                v2++;
                temp >>= 1n;
            }
            return 2 + v2;
        }

        // Halton-Matijasevic Law for base F_k (k >= 4)
        if (N % k !== 0n) return 0;
        const fk = this._cpuFib(k);
        let q = N / k;
        let v = 1;
        while (q > 0n && q % fk === 0n) {
            v++;
            q /= fk;
        }
        return v;
    }

    modPow(base, exp, mod) {
        const m = BigInt(mod);
        if (m === 1n) return 0n;
        let b = ((BigInt(base) % m) + m) % m;
        let e = BigInt(exp);
        let res = 1n;
        while (e > 0n) {
            if ((e & 1n) === 1n) res = (res * b) % m;
            b = (b * b) % m;
            e >>= 1n;
        }
        return res;
    }

    /**
     * Analytically trims ALL v trailing zeros of F_N in base F_k (even if v is millions of zeros!)
     * using the Golden Binomial Series:
     *   F_{q*k} / F_k^v = u * sum_{r=1}^D (1/r) * binom(q-1, r-1) * F_{k-1}^{q-r} * F_k^{r-1} * F_r (mod F_k^D)
     * and returns (or streams) the first `numSignificantDigits` non-zero least significant digits
     * starting right at digit position `v`!
     */
    /**
     * Parses either a concrete Fibonacci index `N` or a symbolic Golden Ladder descriptor `{ u, v }`
     * representing N = k * u * F_k^(v - 1) without materializing F_k^(v - 1).
     */
    _parseGoldenLadderSpec(nIndexOrSpec, k, fk) {
        if (nIndexOrSpec && typeof nIndexOrSpec === 'object' && nIndexOrSpec.v !== undefined) {
            let u = BigInt(nIndexOrSpec.u ?? 1n);
            let v = Number(nIndexOrSpec.v);
            if (u === 0n) return { isZero: true };
            if (u < 0n) u = -u;
            if (v <= 0) {
                return { isZero: false, divisibleByK: false, N: u };
            }
            while (u > 0n && u % fk === 0n) {
                v++;
                u /= fk;
            }
            return { isZero: false, divisibleByK: true, u, v };
        }
        const N = BigInt(nIndexOrSpec);
        if (N === 0n) return { isZero: true };
        const absN = N < 0n ? -N : N;
        if (absN % k !== 0n) {
            return { isZero: false, divisibleByK: false, N: absN };
        }
        let q = absN / k;
        let v = 1;
        let u = q;
        while (u > 0n && u % fk === 0n) {
            v++;
            u /= fk;
        }
        return { isZero: false, divisibleByK: true, u, v };
    }

    /**
     * Core O(D) Golden Binomial Series evaluator for F_{k * u * F_k^(v-1)} / F_k^(actualZeros) (mod F_k^D).
     * Works across ALL Fibonacci bases k >= 3 (prime or composite, including F_3=2 and F_4=3)
     * and arbitrarily large v (e.g. v = 10^6) without materializing F_k^v or F_N.
     */
    _gTrimUV(k, fk, u, v, D) {
        // For k = 3 (F_3 = 2), Lengyel's law gives an extra binary zero when q = u * 2^(v-1) is even (v >= 2):
        const extraShift = (k === 3n && v >= 2) ? 1 : 0;
        const actualZeros = v + extraShift;
        if (D <= 0) {
            return {
                trimmedZeros: actualZeros,
                startDigitIndex: actualZeros,
                firstNonZeroDigit: 0n,
                significantDigits: [],
                trimmedResidue: 0n,
                base: fk
            };
        }

        const workD = D + extraShift;
        const mod = fk ** BigInt(workD);
        const fkMinus1 = this._cpuFib(k - 1n);

        // Ensure (r - 1) - floor(log2(r)) >= workD so higher binomial terms vanish mod fk^workD:
        const R = workD + Math.max(10, Math.ceil(Math.log2(workD + 4)) + 4);
        const eulerPeriod = 4n * mod;

        let factR = 1n;
        for (let i = 1n; i <= BigInt(R); i++) factR *= i;
        const modFact = mod * factR;

        const powFkV = v >= 1 ? this.modPow(fk, BigInt(v - 1), modFact) : 1n;
        const qModFact = ((u % modFact) * powFkV) % modFact;
        const qExpMod = ((u % eulerPeriod) * this.modPow(fk, BigInt(v - 1), eulerPeriod)) % eulerPeriod;

        let sum = 0n;
        let factPrev = 1n; // (r - 1)!
        for (let r = 1; r <= R; r++) {
            const rBig = BigInt(r);
            if (r > 1) factPrev *= (rBig - 1n);

            // Exact integer binomial binom(qModFact - 1, r - 1) = prod_{j=1}^{r-1} (qModFact - j) / (r - 1)!
            let prod = 1n;
            for (let j = 1n; j < rBig; j++) {
                prod *= (qModFact - j);
            }
            const binomMod = (((prod / factPrev) % mod) + mod) % mod;

            // Cancel gcd(r, fk^(r-1)): since v_p(r) <= log2(r) <= r - 1 for all primes p >= 2 and r >= 1,
            // rRed = r / gcd(r, fk^(r-1)) is guaranteed coprime to fk!
            const fkPow = fk ** BigInt(r - 1);
            const g = this._gcdBigInt(rBig, fkPow);
            const fkPowRed = (fkPow / g) % mod;
            const rRed = rBig / g;
            const invRRed = this.modInverse(rRed % mod, mod);

            const exp = ((qExpMod - rBig) % eulerPeriod + eulerPeriod) % eulerPeriod;
            const powFkMinus1 = this.modPow(fkMinus1, exp, mod);
            const fr = this._cpuFib(rBig) % mod;

            const term = (((((((((u % mod) * binomMod) % mod) * fkPowRed) % mod) * invRRed) % mod) * powFkMinus1) % mod * fr) % mod;
            sum = (sum + term) % mod;
        }

        if (extraShift > 0) {
            sum /= (fk ** BigInt(extraShift));
        }
        const outMod = fk ** BigInt(D);
        const trimmedResidue = sum % outMod;
        const significantDigits = [];
        let temp = trimmedResidue;
        for (let i = 0; i < D; i++) {
            significantDigits.push(temp % fk);
            temp /= fk;
        }

        return {
            trimmedZeros: actualZeros,
            startDigitIndex: actualZeros,
            firstNonZeroDigit: significantDigits[0] ?? 0n,
            significantDigits,
            trimmedResidue,
            base: fk
        };
    }

    /**
     * Exact analytical signature length (Zone 2 width) for F_{k * u * F_k^(v-1)} in base F_k:
     *   - Generic gcd(F_k, 30) = 1 (e.g. k = 7, 11, 13, 17): 2*v
     *   - k = 5 (F_5 = 5, numerator factor 5 in -5/24):      2*v + 1
     *   - k = 3, or 3 | F_k, or 8 | F_k (24 cancels 1 digit): 2*v - 1 (for v >= 2; 1 for v = 1)
     */
    _gSignatureLength(k, fk, v) {
        if (v <= 0) return 0;
        if (k === 3n || fk % 3n === 0n || fk % 8n === 0n) {
            return Math.max(1, 2 * v - 1);
        }
        if (k === 5n) {
            return 2 * v + 1;
        }
        if (fk % 2n === 0n && v <= 2) {
            return v === 1 ? 1 : 2;
        }
        return 2 * v;
    }

    gTrimAndStream(nIndex, k_base_index = 13n, numSignificantDigits = 4) {
        const k = BigInt(k_base_index);
        const D = Number(numSignificantDigits);
        const fk = this._cpuFib(k);
        const parsed = this._parseGoldenLadderSpec(nIndex, k, fk);

        if (parsed.isZero) {
            return {
                trimmedZeros: D,
                startDigitIndex: 0,
                firstNonZeroDigit: 0n,
                significantDigits: new Array(D).fill(0n),
                trimmedResidue: 0n,
                base: fk
            };
        }

        // If k does not divide N, there are 0 trailing zeros -> standard gAdic starting at d_0
        if (!parsed.divisibleByK) {
            const adic = this.gAdic({ zeckendorf: [parsed.N] }, k, D);
            return {
                trimmedZeros: 0,
                startDigitIndex: 0,
                firstNonZeroDigit: adic.digits[0],
                significantDigits: adic.digits,
                trimmedResidue: adic.residue,
                base: fk
            };
        }

        return this._gTrimUV(k, fk, parsed.u, parsed.v, D);
    }

    /**
     * Generator that analytically skips all trailing zeros of F_N in base F_k
     * and streams the significant digits { position: trimmedZeros + i, digit }!
     */
    *gStreamSignificantDigits(nIndex, k_base_index = 13n, maxDigits = 8) {
        const res = this.gTrimAndStream(nIndex, k_base_index, maxDigits);
        for (let i = 0; i < maxDigits; i++) {
            yield {
                position: res.trimmedZeros + i,
                trimmedZeros: res.trimmedZeros,
                digit: res.significantDigits[i]
            };
        }
    }

    /**
     * Computes the Universal G-adic Signature S_inf in base F_k:
     *   S_inf = sum_{m=0}^{floor((D-1)/2)} ((2m-1)!!)^2 / (4^m * (2m+1)!) * 5^m * F_k^(2m) (mod F_k^D)
     * This is the universal asymptotic digit stream right after the trailing zeros as v -> infinity.
     */
    gUniversalSignature(k_base_index = 13n, numDigits = 8) {
        const k = BigInt(k_base_index);
        const D = Number(numDigits);
        const fk = this._cpuFib(k);
        // Evaluate symbolically at v = 2 * D + 6 (even v-1 so fk^(v-1) === 1 mod 4 for all odd fk!)
        const vInf = 2 * Math.max(4, D) + 5;
        const res = this._gTrimUV(k, fk, 1n, vInf, D);
        return {
            k,
            base: fk,
            digits: res.significantDigits,
            residue: res.trimmedResidue
        };
    }

    /**
     * Analytically maps the 3 G-adic zones of F_N in base F_k (for N = k * u * F_k^(v-1)):
     *   - Zone 1 [0 .. z1 - 1]         (length = z1):     Trailing Zeros
     *   - Zone 2 [z1 .. z1+sigLen - 1] (length = sigLen): Frozen Universal Signature
     *   - Zone 3 [z1+sigLen .. inf)                       Post-Signature Innovation Boundary
     */
    gAnalyzeBoundaries(nIndex, k_base_index = 13n) {
        const k = BigInt(k_base_index);
        const fk = this._cpuFib(k);
        const parsed = this._parseGoldenLadderSpec(nIndex, k, fk);
        if (parsed.isZero || !parsed.divisibleByK) {
            return {
                zeroBoundary: 0,
                signatureLength: 0,
                innovationBoundary: 0,
                latestSignatureAddition: [],
                postSignatureFirstDiff: null,
                postSignatureDeviationDigits: []
            };
        }

        const { u, v } = parsed;
        const extraShift = (k === 3n && v >= 2) ? 1 : 0;
        const zeroBoundary = v + extraShift;
        const signatureLength = this._gSignatureLength(k, fk, v);
        const innovationBoundary = zeroBoundary + signatureLength;

        let latestSignatureAddition = null;
        if (signatureLength >= 2 && signatureLength <= 64) {
            const sig = this._gTrimUV(k, fk, u, v + 200, signatureLength).significantDigits;
            latestSignatureAddition = [sig[signatureLength - 2], sig[signatureLength - 1]];
        } else if (signatureLength === 1) {
            const sig = this._gTrimUV(k, fk, u, v + 200, 1).significantDigits;
            latestSignatureAddition = [sig[0]];
        }

        // Closed-form Vieta-Chebyshev O(1) jump and universal exact asymptotic difference across all k >= 3 and u >= 1:
        const postSignatureDeviationDigits = this._gZone3AsymptoticDelta(k, fk, u, v, 2);

        return {
            zeroBoundary,
            signatureLength,
            innovationBoundary,
            latestSignatureAddition,
            postSignatureDeviationDigits
        };
    }

    /**
     * Exact post-signature Zone-3 asymptotic deviation digits of (F_N - F_{N_inf}) / F_k^(zeroBoundary + signatureLength) mod F_k^D:
     *  - When D <= 4 and gcd(F_k, 30) = 1: O(1) Vieta-Chebyshev 4-digit closed form:
     *      * k odd,  q odd : (-1)^((q-1)/2) * u^3 * (-5/24 - (25/192)*F_k^2)  (mod F_k^4)
     *      * k even, q odd :                  u^3 * (+5/24 - (25/192)*F_k^2)  (mod F_k^4)
     *      * all k,  q even: (-1)^(k*1_{4|q}) * (L_k/2) * u^3 * ((-1)^k*(5/24) - (25/96)*F_k^2) (mod F_k^4)
     *  - When D > 4 or gcd(F_k, 30) > 1: O(1)-in-v parity-matched Vieta-Chebyshev surrogate reduction v -> v_0.
     */
    _gZone3AsymptoticDelta(k, fk, u, v, D) {
        if (D <= 0) return [];
        const mD = fk ** BigInt(D);
        let posDelta;

        if (D <= 4 && this._gcdBigInt(fk, 30n) === 1n && (v > 4 || D <= 2)) {
            const m4 = fk ** 4n;
            const fkPowMod4 = ((v - 1) % 2 === 0) ? 1n : (fk % 4n);
            const qMod4 = ((u % 4n) * fkPowMod4) % 4n;
            const uMod4 = u % m4;
            const u3 = (((uMod4 * uMod4) % m4) * uMod4) % m4;
            const inv192 = this.modInverse(192n % m4, m4);
            let res4;

            if ((qMod4 & 1n) === 1n) {
                let poly;
                if ((k & 1n) === 0n) {
                    poly = 40n - 25n * fk * fk;
                } else {
                    const signParity = qMod4 === 1n ? 1n : -1n;
                    poly = signParity * (-40n - 25n * fk * fk);
                }
                res4 = ((((u3 * (poly % m4)) % m4) * inv192) % m4 + m4) % m4;
            } else {
                const lk = this._cpuFib(k - 1n) + this._cpuFib(k + 1n);
                const inv2 = this.modInverse(2n % m4, m4);
                const halfLk = ((lk % m4) * inv2) % m4;
                const signHalfQ = ((k & 1n) === 1n && qMod4 === 0n) ? -1n : 1n;
                const kSign = (k & 1n) === 0n ? 1n : -1n;
                const poly = kSign * 40n - 50n * fk * fk;
                res4 = ((((((signHalfQ * halfLk) % m4) * u3) % m4) * (poly % m4) % m4) * inv192 % m4 + m4) % m4;
            }
            posDelta = res4 % mD;
        } else {
            const vBase = Math.max(6, Math.ceil(D / 2) + 4);
            const v0 = v <= vBase + 1 ? v : (vBase + (Math.abs(v - vBase) % 2));
            const s0 = this._gSignatureLength(k, fk, v0);
            const span0 = s0 + D;
            const ms0 = fk ** BigInt(span0);
            const cur0 = this._gTrimUV(k, fk, u, v0, span0).trimmedResidue;
            const inf0 = this._gTrimUV(k, fk, u, v0 + 2 * D + 8, span0).trimmedResidue;
            posDelta = (((cur0 - inf0 + ms0) % ms0) / (fk ** BigInt(s0))) % mD;
        }

        const digits = [];
        let temp = posDelta;
        for (let i = 0; i < D; i++) {
            digits.push(temp % fk);
            temp /= fk;
        }
        return digits;
    }

    /**
     * Extracts a D-digit G-adic window of F_N in base F_k aligned to one of the 3 canonical zones:
     *   - 'raw'   (Zone 1 start, index 0):                    [d_0 .. d_{D-1}]
     *   - 'zone2' (Bypass Zone 1 zeros -> index z1):          [d_{z1} .. d_{z1 + D - 1}]
     *   - 'zone3' (Bypass Zone 1 + Zone 2 -> index z1+sig):   [d_{z3} .. d_{z3 + D - 1}]
     */
    gZoneWindow(nIndexOrSpec, k_base_index = 7n, numDigits = 16, zoneMode = 'raw') {
        const k = BigInt(k_base_index);
        const D = Number(numDigits);
        const fk = this._cpuFib(k);
        const parsed = this._parseGoldenLadderSpec(nIndexOrSpec, k, fk);

        if (parsed.isZero) {
            return {
                base: fk,
                k,
                digits: new Array(D).fill(0n),
                startDigitIndex: 0,
                zeroBoundary: D,
                signatureLength: 0,
                innovationBoundary: D,
                zoneMode,
                isAsymptoticDelta: false
            };
        }

        if (!parsed.divisibleByK) {
            const adic = this.gAdic({ zeckendorf: [parsed.N] }, k, D);
            return {
                base: fk,
                k,
                digits: adic.digits,
                startDigitIndex: 0,
                zeroBoundary: 0,
                signatureLength: 0,
                innovationBoundary: 0,
                zoneMode: 'raw',
                isAsymptoticDelta: false
            };
        }

        const { u, v } = parsed;
        const extraShift = (k === 3n && v >= 2) ? 1 : 0;
        const zeroBoundary = v + extraShift;
        const signatureLength = this._gSignatureLength(k, fk, v);
        const innovationBoundary = zeroBoundary + signatureLength;

        if (zoneMode === 'raw') {
            if (zeroBoundary >= D) {
                return {
                    base: fk,
                    k,
                    digits: new Array(D).fill(0n),
                    startDigitIndex: 0,
                    zeroBoundary,
                    signatureLength,
                    innovationBoundary,
                    zoneMode,
                    isAsymptoticDelta: false
                };
            }
            const rem = D - zeroBoundary;
            const trimmed = this._gTrimUV(k, fk, u, v, rem);
            const digits = [
                ...new Array(zeroBoundary).fill(0n),
                ...trimmed.significantDigits
            ];
            return {
                base: fk,
                k,
                digits,
                startDigitIndex: 0,
                zeroBoundary,
                signatureLength,
                innovationBoundary,
                zoneMode,
                isAsymptoticDelta: false
            };
        }

        if (zoneMode === 'zone2') {
            const trimmed = this._gTrimUV(k, fk, u, v, D);
            return {
                base: fk,
                k,
                digits: trimmed.significantDigits,
                startDigitIndex: zeroBoundary,
                zeroBoundary,
                signatureLength,
                innovationBoundary,
                zoneMode,
                isAsymptoticDelta: false
            };
        }

        // zoneMode === 'zone3': Jump past both zeroBoundary (Zone 1) and signatureLength (Zone 2)
        if (signatureLength <= 72) {
            const trimmed = this._gTrimUV(k, fk, u, v, signatureLength + D);
            return {
                base: fk,
                k,
                digits: trimmed.significantDigits.slice(signatureLength, signatureLength + D),
                startDigitIndex: innovationBoundary,
                zeroBoundary,
                signatureLength,
                innovationBoundary,
                zoneMode,
                isAsymptoticDelta: false
            };
        }

        // For extreme v > 36, compute exact closed-form Vieta-Chebyshev post-signature deviation stream modulo fk^D
        const digits = this._gZone3AsymptoticDelta(k, fk, u, v, D);
        return {
            base: fk,
            k,
            digits,
            startDigitIndex: innovationBoundary,
            zeroBoundary,
            signatureLength,
            innovationBoundary,
            zoneMode,
            isAsymptoticDelta: true
        };
    }

    // =========================================================================
    // Pure-Integer Deep Learning, Hadamard, KAN, Q=K=V & Golay ECC API
    // =========================================================================

    _resolveDLBackend(options = {}, opName = 'DeepLearning') {
        const backend = options?.backend ?? 'cpu';
        if (backend !== 'cpu') {
            throw new Error(
                `${opName}: backend '${backend}' is reserved for upcoming MWN WebGPU kernels; use backend: 'cpu'.`
            );
        }
        return backend;
    }

    /**
     * Instantiates a pure-integer `GoldenBoltzmann` associative memory (`Int32Array` synapses,
     * hard-core Zeckendorf `h[j]*h[j+1]=0` lateral inhibition).
     */
    goldenBoltzmann(inputSize = 784, hiddenSize = 3136, options = {}) {
        const backend = this._resolveDLBackend(options, 'goldenBoltzmann');
        return new GoldenBoltzmann(inputSize, hiddenSize, { ...options, backend });
    }

    boltzmann(inputSize = 784, hiddenSize = 3136, options = {}) {
        return this.goldenBoltzmann(inputSize, hiddenSize, options);
    }

    /**
     * Merges an array of `GoldenBoltzmann` specialist brains into a single `[V, H]` master brain.
     * Defaults to `deconflicted = true` (`GoldenBoltzmann.superposeDeconflicted` — Even Weyl Relocation +
     * Rival-Class Odd Packing + Quantum-Conserved Prototype Coalescing); pass `deconflicted: false` for
     * raw elementwise `GoldenBoltzmann.superpose`.
     */
    boltzmannSuperpose(brains, options = {}) {
        this._resolveDLBackend(options, 'boltzmannSuperpose');
        const { deconflicted = true, trackGains = null, ...rest } = options;
        if (!deconflicted) {
            return GoldenBoltzmann.superpose(brains, trackGains);
        }
        return GoldenBoltzmann.superposeDeconflicted(brains, { trackGains, ...rest });
    }

    /**
     * Pure-integer Fibonacci rational sigmoid `sigma_phi(k) = F_{20+k} / (F_20 + F_{20+k})`.
     */
    goldenSigmoid(actInt, scaleDiv = FIB_I32[13], options = {}) {
        this._resolveDLBackend(options, 'goldenSigmoid');
        return goldenSigmoidFraction(actInt, scaleDiv);
    }

    /**
     * Pure-integer Fast Walsh–Hadamard (`order = 1`, `[1, 1; 1, -1]`) or exact integer
     * Fibonacci–Hadamard (`order = k >= 2`, `[F_{k+1}, F_k; F_k, -F_{k+1}]`).
     * Returns a new `Int32Array` unless `options.inPlace === true`.
     */
    fwht(vec, options = {}) {
        this._resolveDLBackend(options, 'fwht');
        const { order = 1, inPlace = false } = options;
        const buf = (inPlace && vec instanceof Int32Array) ? vec : Int32Array.from(vec);
        return order <= 1 ? fwhtInt32(buf) : fwhtFibonacciInt32(buf, order);
    }

    fibonacciHadamard(vec, order = 2, options = {}) {
        return this.fwht(vec, { ...options, order });
    }

    /**
     * Generates a Hadamard or Fibonacci–Hadamard class code of power-of-2 `length`.
     * When `order === 1` (and `waveform !== true`), returns binary `{0, 1}` `Uint8Array`;
     * when `order >= 2` (or `waveform === true`), returns multi-level bipolar `Int32Array`.
     */
    encodeHadamard(slotIndex, length = 16, options = {}) {
        this._resolveDLBackend(options, 'encodeHadamard');
        const { order = 1, waveform = false } = options;
        if (order <= 1 && !waveform) {
            return encodeHadamardSignature(slotIndex, length);
        }
        return encodeFibonacciHadamardWaveform(slotIndex, length, Math.max(1, order));
    }

    /**
     * Decodes a reconstructed Hadamard vector via fast butterfly correlation.
     */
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
    }

    /**
     * Builds the 4 multi-scale 2D spatial receptive-field index arrays (`Horizontal`, `Vertical`,
     * `Center Fovea`, `Outer Periphery`) for a `dim x dim` grid.
     */
    multiScaleReceptiveFields(dim = 28, options = {}) {
        this._resolveDLBackend(options, 'multiScaleReceptiveFields');
        return buildMultiScaleReceptiveFields(dim);
    }

    /**
     * Evaluates the pure-integer 1D Fibonacci-knot Kolmogorov–Arnold spline `Phi_KAN(u)`
     * on either a scalar integer or an array / `Int32Array`.
     */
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
    }

    kanSpline(u, knotsX = GOLDEN_KAN_KNOTS_X, knotsY = GOLDEN_KAN_KNOTS_Y, options = {}) {
        return this.goldenKanSpline(u, knotsX, knotsY, options);
    }

    /**
     * Creates a stateful 1D `GoldenKanCurve` (`curve.eval(u)`, `curve.evalVector(vec)`).
     */
    goldenKanCurve(knotsX = GOLDEN_KAN_KNOTS_X, knotsY = GOLDEN_KAN_KNOTS_Y, options = {}) {
        this._resolveDLBackend(options, 'goldenKanCurve');
        return new GoldenKanCurve(knotsX, knotsY);
    }

    /**
     * Pure-integer Fibonacci rank-gap softmax (`F_9 / F_7 / F_5 / F_3`) over window magnitudes.
     */
    goldenWindowSoftmax(mags, options = {}) {
        this._resolveDLBackend(options, 'goldenWindowSoftmax');
        return goldenWindowSoftmax(mags, options.gapScale);
    }

    /**
     * Multi-pass disjoint Zeckendorf chord peeling (`peelZeckendorfKanStack`) from a single
     * `GoldenBoltzmann` matrix across `OCTAVE_KAN_SPLINES_Y`.
     */
    peelKanChords(unifiedBM, primaryInput, options = {}) {
        this._resolveDLBackend(options, 'peelKanChords');
        return peelZeckendorfKanStack(unifiedBM, primaryInput, options);
    }

    /**
     * Runs parameter-free 4D integer torus self-attention (`Q = K = V = X`), isolating exact
     * 2nd-derivative stroke curvature (`dxMap`, `dyMap`, `magMap`, `biharmonicMap`, `featureBits`).
     */
    weightlessSelfAttention(image, options = {}) {
        this._resolveDLBackend(options, 'weightlessSelfAttention');
        return computeWeightlessSelfAttention(image, options);
    }

    qkvCurvature(image, options = {}) {
        return this.weightlessSelfAttention(image, options);
    }

    /**
     * Constructs a balanced 24-bit Dodecahedral Extended Binary Golay `(24, 12, d=8)` codebook
     * with deterministic `<= 3`-bit error repair (`4,096`-entry syndrome LUT).
     */
    golayCodebook(numClasses = 10, options = {}) {
        this._resolveDLBackend(options, 'golayCodebook');
        return createGolayClassCodebook(numClasses);
    }

    golayEncode(msg12, options = {}) {
        this._resolveDLBackend(options, 'golayEncode');
        return encodeGolay24Word(msg12);
    }

    golaySyndrome(word24, options = {}) {
        this._resolveDLBackend(options, 'golaySyndrome');
        return computeGolay24Syndrome(word24);
    }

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
    }

    /**
     * Trains a complete Pure-Integer Unified Classifier in tandem:
     *   Deconflicted Fixed-Width Bus + Weightless `Q=K=V` Curvature + Multi-RF Fibonacci–Hadamard +
     *   Golden-KAN Outer Spline + 24-Bit Golay `(24, 12, d=8)` Error-Correcting Codebook.
     *
     * @param {Array<Array<Uint8Array|number[]>>} classBatches - Per-class arrays of binary `dim*dim` images
     * @param {object} [options]
     * @param {'cpu'|'webgpu'} [options.backend='cpu']
     * @param {number} [options.dim=28]
     * @param {number} [options.hiddenSize=3136] - Total hidden columns across the 4 spatial banks
     * @param {boolean} [options.deconflicted=true] - Use 3-tier Deconflicted + Quantum-Conserved Coalescing
     * @param {'golden_softmax'|'golden_sigmoid'|'relu_cone'|'kan_mexican_hat'|'none'} [options.qkvActivation='relu_cone']
     * @param {number} [options.fibHadamardOrder=4] - Exact integer Fibonacci–Hadamard order `k` (`1..4`)
     * @param {boolean} [options.useKan=true] - Enable super-linear Golden-KAN outer spline
     * @param {number} [options.kanPasses=3] - Disjoint Zeckendorf octave chord-peeling passes (`1..3`)
     * @param {number} [options.quantumPos=4181] - Conserved positive Fibonacci quantum (`F_19`)
     * @param {number} [options.inhibQuantum=21] - Base negative background inhibition (`F_8`)
     * @param {number} [options.seed=4000]
     */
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

        // 1. Imprint per-class specialist column tracks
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

        // 2. Merge into fixed-width `[V x hiddenSize]` bus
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
    }

    /**
     * Evaluates a trained Unified Classifier model (`from trainUnifiedClassifier`) on a binary image,
     * returning `{ predictedClass, goodEnough, scores, ecc, rawEccBits }`.
     */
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
    }

    // =========================================================================
    // Pure-Integer Golden State-Space Constraint Solver & Loop Synthesis API
    // =========================================================================

    /**
     * Packs `(fixed, sampled, ray)` into one factored Fibonacci state word:
     *   S = fixed * F_50 + sampled * F_25 + ray * F_2.
     */
    cspPackStateWord(fixed = 0, sampled = 0, ray = 0, options = {}) {
        this._resolveDLBackend(options, 'cspPackStateWord');
        return packStateWord(fixed, sampled, ray);
    }

    /**
     * Extracts `{ fixed, sampled, ray, collision, constants }` from a Golden state word.
     */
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
    }

    /**
     * Evaluates live Golden state words, cool candidate counts, and fixed-band
     * collision nodes for a board's clamped fixed slots.
     */
    cspEvaluateStateWords(numNodes, numChannels, peers, fixedSlots, options = {}) {
        this._resolveDLBackend(options, 'cspEvaluateStateWords');
        return evaluateBoardStateWords(numNodes, numChannels, peers, fixedSlots);
    }

    /**
     * Blind flat-token zero-co-occurrence inducer (zero geometric prior).
     * Returns `{ peers, totalEdges }`.
     */
    cspInduceBlindGraph(numNodes, validSequences, options = {}) {
        this._resolveDLBackend(options, 'cspInduceBlindGraph');
        return induceBlindExclusionGraph(numNodes, validSequences);
    }

    /**
     * Blindly extracts all exact cliques of size `targetSize` from an induced peer graph.
     */
    cspExtractCliques(numNodes, peers, targetSize, options = {}) {
        this._resolveDLBackend(options, 'cspExtractCliques');
        return extractCliquesOfSize(numNodes, peers, targetSize);
    }

    /**
     * Zero-backprop relational zero-co-occurrence inducer for cross-size transfer
     * (e.g. primitive integer ray directions via `boardRayKey` for N-Queens).
     */
    cspInduceRelations(examples, options = {}) {
        this._resolveDLBackend(options, 'cspInduceRelations');
        const { minOpportunities = 12 } = options;
        return induceForbiddenRelations(examples, minOpportunities);
    }

    /**
     * Compiles a set of induced forbidden relational keys into a sparse projection
     * operator `{ peers, totalEdges }` for any target problem size.
     */
    cspCompileProjection(numNodes, relKeyFn, forbiddenKeys, options = {}) {
        this._resolveDLBackend(options, 'cspCompileProjection');
        return compileProjectionOperator(numNodes, relKeyFn, forbiddenKeys);
    }

    /**
     * Helper returning the size-invariant primitive integer ray direction `(dr/g, dc/g)`
     * between two 2D board coordinates.
     */
    cspBoardRayKey(r1, c1, r2, c2) {
        return boardRayKey(r1, c1, r2, c2);
    }

    /**
     * Unified pure-integer Golden State-Word CSP solver (primal-dual equilibrium
     * cooling + primal-dual MRV + zero-allocation undo trail + Fibonacci restarts).
     */
    cspSolve(problem, options = {}) {
        this._resolveDLBackend(options, 'cspSolve');
        return solveGoldenStateWordCSP(problem, options);
    }

    /**
     * Grid Maze solver using Golden State-Word degree-2 dead-end cooling and
     * uniform +1 linear shortest-path wave resolution.
     */
    cspSolveMaze(gridArr, size, options = {}) {
        this._resolveDLBackend(options, 'cspSolveMaze');
        return solveMazeGoldenCooling(gridArr, size);
    }

    /**
     * Two-level Gate-Coloring + Loop State Board synthesizer discovering minimal
     * recurrent arithmetic tiles (`'adder' | 'subtractor' | 'comparator'`) with
     * zero 1-bit or carry/borrow supervision.
     */
    cspSynthesizeLogicLoop(task = 'adder', options = {}) {
        this._resolveDLBackend(options, 'cspSynthesizeLogicLoop');
        const { maxSolutions = 4 } = options;
        return synthesizeLogicLoopModel(task, maxSolutions);
    }

    /**
     * Executes a synthesized logic pathway across an arbitrary `bitWidth` loop
     * horizon (`8`, `16`, `32`, ...) and returns step-by-step Golden state words
     * and collision telemetry.
     */
    cspEvaluateLogicLoop(pathway, A, B, options = {}) {
        this._resolveDLBackend(options, 'cspEvaluateLogicLoop');
        const { bitWidth = 8, task = 'adder' } = options;
        return evaluateLogicLoopTrace(pathway, A, B, bitWidth, task);
    }

    quantx(n, p) {
        return codebookQuantx(n, p);
    }

    quantxIndex(n, p) {
        return codebookQuantxIndex(n, p);
    }

    dequantx(idx, p) {
        return codebookDequantx(idx, p);
    }

    fastGLog(x) {
        return fastParabolicGLog(x);
    }

    fastGExp(g) {
        return fastParabolicGExp(g);
    }

    solveGAdicDixon(A, b, options = {}) {
        return codebookSolveGAdicDixon(A, b, options);
    }

    dyadicLucas(nExp) {
        return computeDyadicLucas(nExp);
    }

    deconvolveSRM(series, strideK, options = {}) {
        return codebookDeconvolveSRM(series, strideK, options);
    }

    // --- Numerak Gloat (`iEEEEE`) Standard & Pure-Integer / WebGPU ALU API ---

    gloatConfig(options = {}) {
        return createGloatConfig(options);
    }

    gloatEncode(x, widthOrCfg = 16) {
        return encodeGloat(x, widthOrCfg);
    }

    gloatDecode(u, widthOrCfg = 16) {
        return decodeGloat(u, widthOrCfg);
    }

    gloatNeg(u, widthOrCfg = 16) {
        return gloatNeg(u, widthOrCfg);
    }

    gloatCmp(a, b, widthOrCfg = 16) {
        return gloatCmp(a, b, widthOrCfg);
    }

    gloatRecip(u, widthOrCfg = 16) {
        return gloatRecip(u, widthOrCfg);
    }

    gloatMul(a, b, widthOrCfg = 16) {
        return gloatMul(a, b, widthOrCfg);
    }

    gloatDiv(a, b, widthOrCfg = 16) {
        return gloatDiv(a, b, widthOrCfg);
    }

    gloatSqrt(u, widthOrCfg = 16) {
        return gloatSqrt(u, widthOrCfg);
    }

    gloatRsqrt(u, widthOrCfg = 16) {
        return gloatRsqrt(u, widthOrCfg);
    }

    gloatAdd(a, b, widthOrCfg = 16) {
        return gloatAdd(a, b, widthOrCfg);
    }

    gloatSub(a, b, widthOrCfg = 16) {
        return gloatSub(a, b, widthOrCfg);
    }

    gloatGLog(u, widthOrCfg = 16) {
        return gloatGLog(u, widthOrCfg);
    }

    gloatGExp(u, widthOrCfg = 16) {
        return gloatGExp(u, widthOrCfg);
    }

    gloatELog(u, widthOrCfg = 16) {
        return gloatELog(u, widthOrCfg);
    }

    gloatEExp(u, widthOrCfg = 16) {
        return gloatEExp(u, widthOrCfg);
    }

    gloatHLog(u, widthOrCfg = 16) {
        return gloatHLog(u, widthOrCfg);
    }

    gloatHExp(u, widthOrCfg = 16) {
        return gloatHExp(u, widthOrCfg);
    }

    gloatFLog(u, widthOrCfg = 16) {
        return gloatFLog(u, widthOrCfg);
    }

    gloatFExp(u, widthOrCfg = 16) {
        return gloatFExp(u, widthOrCfg);
    }

    gloat(data, widthOrCfg = 16, options = {}) {
        const cfg = typeof widthOrCfg === 'object' ? widthOrCfg : createGloatConfig(widthOrCfg);
        if (data instanceof GloatTensor) return data;
        const limbCount = this.builder.options.limbCount || 8;
        if (typeof data === 'string') {
            return new GloatTensor(this, this.builder.input(data), options.shape || [1], cfg, {});
        }
        let shape;
        let rawArr;
        if (data instanceof Uint32Array) {
            shape = options.shape || [data.length];
            rawArr = options.rawCodes !== false ? data : Uint32Array.from(data, (v) => encodeGloat(v, cfg));
        } else if (ArrayBuffer.isView(data)) {
            shape = options.shape || [data.length];
            rawArr = options.rawCodes ? Uint32Array.from(data) : gloatEncodeMatmul(data, cfg);
        } else {
            const extracted = getShapeAndFlatten(data);
            shape = options.shape || extracted.shape;
            rawArr = new Uint32Array(extracted.flatData.length);
            for (let i = 0; i < extracted.flatData.length; i++) {
                const v = extracted.flatData[i];
                rawArr[i] = options.rawCodes ? (Number(v) >>> 0) : encodeGloat(Number(v), cfg);
            }
        }
        const slots = Math.max(1, Math.ceil(rawArr.length / limbCount));
        const padded = new Uint32Array(slots * limbCount);
        padded.set(rawArr);
        const inName = this.builder._generateNodeId('gloat_in');
        const ref = this.builder.input(inName);
        return new GloatTensor(this, ref, shape, cfg, { [inName]: padded });
    }

    gloatDot(vecA, vecB, widthOrCfg = 16) {
        return gloatDot(vecA, vecB, widthOrCfg);
    }

    gloatMatMul(matA, matB, M, K, N, widthOrCfg = 16, options = {}) {
        return gloatMatMul(matA, matB, M, K, N, widthOrCfg, options);
    }

    gloatEncodeMatmul(values, widthOrCfg = 16) {
        return gloatEncodeMatmul(values, widthOrCfg);
    }

    gloatDecodeMatmul(codes, widthOrCfg = 16) {
        return gloatDecodeMatmul(codes, widthOrCfg);
    }

    dirtyGloatAccumulator(options = {}) {
        return new DirtyGloatAccumulator(options);
    }

    gloatBaseBandEncode(x, base = 10, p = null) {
        return encodeBaseQuantumBand(x, base, p);
    }

    gloatBaseBandDecode(band) {
        return decodeBaseQuantumBand(band);
    }

    gloatAnchorRelative(anchor, q) {
        return evalAnchorRelative(anchor, q);
    }

    gloatProjectHighBits(r) {
        return projectHighBits(r);
    }

    gloatProjectLowBits(r) {
        return projectLowBitsAndPrimes(r);
    }

    gloatProjectAllBits(r) {
        return projectAllBitsTower(r);
    }

    ggloatEncode(val, options = {}) {
        return encodeGGloatTower(val, options);
    }

    ggloatDecode(u, options = {}) {
        return decodeGGloatTower(u, options);
    }

    gloatGaussianPhiPlus(delta) {
        return goldenGaussianPhiPlus(delta);
    }

    gloatGaussianPhiMinus(delta) {
        return goldenGaussianPhiMinus(delta);
    }

    async gloatExec(inA, inB = null, options = {}) {
        let engine = options.engine || null;
        if (!engine && this.runtime && this.runtime.device) {
            engine = new NumerakEngineV2(this.runtime, this.builder.options);
        }
        return GoldenGloatProcess.execute(inA, inB, { ...options, engine });
    }
}

export class BaseTensor {
    constructor(api, ref, shape) {
        this.api = api;
        this.ref = ref;
        this.shape = shape;
        this.size = shape.reduce((a, b) => a * b, 1);
        this.defaultInputs = {};
        this.isPBA = false;
    }
    
    _coerce(other) {
        if (other instanceof BaseTensor) return other;
        return this.type === 'FP' ? this.api.fp(other) : this.api.int(other);
    }

    async compute(inputs = {}, batchSize = 1) {
        const mergedInputs = { ...(this.defaultInputs || {}), ...inputs };
        return this.api.compute(this.ref, mergedInputs, batchSize);
    }

    min(other) {
        let otherTensor = other instanceof BaseTensor ? other : (this.type === 'FP' ? this.api.fp(other) : this.api.int(other));
        const res = this.api.builder.min(this.ref, otherTensor.ref, this.size);
        return new this.constructor(this.api, res, this.shape);
    }

    max(other) {
        let otherTensor = other instanceof BaseTensor ? other : (this.type === 'FP' ? this.api.fp(other) : this.api.int(other));
        const res = this.api.builder.max(this.ref, otherTensor.ref, this.size);
        return new this.constructor(this.api, res, this.shape);
    }

    msb() {
        const res = this.api.builder.msb(this.ref, this.size);
        // Uses the JS prototype to lazily construct IntTensor without forward referencing
        const IntTensorClass = this.api.int(0n).constructor;
        return new IntTensorClass(this.api, res, this.shape);
    }

    lsb() {
        const res = this.api.builder.lsb(this.ref, this.size);
        const IntTensorClass = this.api.int(0n).constructor;
        return new IntTensorClass(this.api, res, this.shape);
    }

    goldenMatrixTransform(options = {}) {
        return this.api.goldenMatrixTransform(this, options);
    }

    gmt(options = {}) {
        return this.goldenMatrixTransform(options);
    }

    lucasMatrixTransform(options = {}) {
        return this.api.lucasMatrixTransform(this, options);
    }

    lmt(options = {}) {
        return this.lucasMatrixTransform(options);
    }

    fmt(options = {}) {
        return this.lucasMatrixTransform(options);
    }

    bandedLucasMultiply(other, options = {}) {
        return this.api.bandedLucasMultiply(this, other, options);
    }

    bandedMul(other, options = {}) {
        return this.bandedLucasMultiply(other, options);
    }

    mwnGoldenMultiply(other, options = {}) {
        return this.api.mwnGoldenMultiply(this, other, options);
    }

    goldenMulMWN(other, options = {}) {
        return this.mwnGoldenMultiply(other, options);
    }

    goldenMul(other, options = {}) {
        return this.mwnGoldenMultiply(other, options);
    }

    gMul(other, options = {}) {
        return this.mwnGoldenMultiply(other, options);
    }

    gmul(other, options = {}) {
        return this.mwnGoldenMultiply(other, options);
    }

    pbaGoldenMul(other, options = {}) {
        return this.api.pbaGoldenMul(this, other, options);
    }

    legacyGMul(other, options = {}) {
        return this.pbaGoldenMul(other, options);
    }

    mwnGoldenDivide(other, options = {}) {
        return this.api.mwnGoldenDivide(this, other, options);
    }

    goldenDivMWN(other, options = {}) {
        return this.mwnGoldenDivide(other, options);
    }

    goldenDiv(other, options = {}) {
        return this.mwnGoldenDivide(other, options);
    }

    gDiv(other, options = {}) {
        return this.mwnGoldenDivide(other, options);
    }

    gdiv(other, options = {}) {
        return this.mwnGoldenDivide(other, options);
    }

    pbaGoldenDiv(other, options = {}) {
        return this.api.pbaGoldenDiv(this, other, options);
    }

    legacyGDiv(other, options = {}) {
        return this.pbaGoldenDiv(other, options);
    }

    mwnAdic(baseVal = 5, numDigits = 8, options = {}) {
        return this.api.mwnAdic(this, baseVal, numDigits, options);
    }

    gAdic(kBaseIndex = 5, numDigits = 7, options = {}) {
        return this.api.gAdic(this, kBaseIndex, numDigits, options);
    }

    pAdic(pBase = 5, numDigits = 7, options = {}) {
        return this.api.pAdic(this, pBase, numDigits, options);
    }

    mwnPisanoMod(mBaseIndex = 5, options = {}) {
        return this.api.mwnPisanoMod(this, mBaseIndex, options);
    }

    pisanoMod(mBaseIndex = 5, options = {}) {
        return this.api.mwnPisanoMod(this, mBaseIndex, options);
    }

    gMod(mBaseIndex = 5, options = {}) {
        return this.api.mwnPisanoMod(this, mBaseIndex, options);
    }

    gmod(mBaseIndex = 5, options = {}) {
        return this.api.mwnPisanoMod(this, mBaseIndex, options);
    }

    goldenMaterialize(options = {}) {
        return this.api.goldenMaterialize(this, options);
    }

    gMaterialize(options = {}) {
        return this.api.goldenMaterialize(this, options);
    }

    materialize(options = {}) {
        return this.api.goldenMaterialize(this, options);
    }

    toMWN(options = {}) {
        return this.api.goldenMaterialize(this, options);
    }
}

export class IntTensor extends BaseTensor {
    constructor(api, ref, shape) {
        super(api, ref, shape);
        this.type = 'INT';
    }

    fp() {
        let shiftVal = 1n << BigInt(this.api.builder.options.fpBits);
        let shiftRef = this.api.builder.tensor(shiftVal, { kind: 'fp_int', intVal: 1n });
        let shiftedRef = this.api.builder.mul(this.ref, shiftRef, this.size);
        return new FPTensor(this.api, shiftedRef, this.shape, this.api.builder.options.fpBits);
    }

    add(other) {
        let otherTensor = other instanceof BaseTensor ? other : this.api.int(other);
        if (this.size > 1 && otherTensor.size === 1) {
            return new IntTensor(this.api, this.api.builder.matrixAddScalar(this.ref, otherTensor.ref, this.size), this.shape);
        }
        if (this.size !== otherTensor.size) throw new Error("Shape mismatch in IntTensor add");
        return new IntTensor(this.api, this.api.builder.add(this.ref, otherTensor.ref, this.size), this.shape);
    }

    sub(other) {
        let otherTensor = other instanceof BaseTensor ? other : this.api.int(other);
        if (this.size !== otherTensor.size) throw new Error("Shape mismatch in IntTensor sub");
        return new IntTensor(this.api, this.api.builder.subtract(this.ref, otherTensor.ref, this.size), this.shape);
    }

    mul(other) {
        let otherTensor = this._coerce(other);
        return new IntTensor(this.api, this.api.builder.mul(this.ref, otherTensor.ref, this.size), this.shape);
    }

    div(other) {
        let otherTensor = this._coerce(other);
        return new IntTensor(this.api, this.api.builder.div(this.ref, otherTensor.ref, this.size), this.shape);
    }

    lucasMultiply(other, options = {}) {
        return this.api.pbaGoldenMul(this, other, options);
    }

    lucasMul(other, options = {}) {
        return this.lucasMultiply(other, options);
    }

    pbaGoldenMul(other, options = {}) {
        return this.api.pbaGoldenMul(this, other, options);
    }

    legacyGMul(other, options = {}) {
        return this.pbaGoldenMul(other, options);
    }

    goldenMul(other, options = {}) {
        return this.api.mwnGoldenMultiply(this, other, options);
    }

    gMul(other, options = {}) {
        return this.api.mwnGoldenMultiply(this, other, options);
    }

    gmul(other, options = {}) {
        return this.api.mwnGoldenMultiply(this, other, options);
    }

    lucasDivide(other, options = {}) {
        return this.api.pbaGoldenDiv(this, other, options);
    }

    lucasDiv(other, options = {}) {
        return this.lucasDivide(other, options);
    }

    pbaGoldenDiv(other, options = {}) {
        return this.api.pbaGoldenDiv(this, other, options);
    }

    legacyGDiv(other, options = {}) {
        return this.pbaGoldenDiv(other, options);
    }

    goldenDiv(other, options = {}) {
        return this.api.mwnGoldenDivide(this, other, options);
    }

    gDiv(other, options = {}) {
        return this.api.mwnGoldenDivide(this, other, options);
    }

    gdiv(other, options = {}) {
        return this.api.mwnGoldenDivide(this, other, options);
    }

    async toDigits(numDigits = null, inputs = {}) {
        const res = await this.compute(inputs);
        let arr = res;
        if (res && res.data) arr = res.data;
        else if (Array.isArray(res) && res.length > 0 && typeof res[0] === 'object') {
            arr = res[0].results || res[0][Object.keys(res[0])[0]] || res[0];
        }
        const count = numDigits !== null ? Number(numDigits) : (this.adicDigits || this.api.builder.options.limbCount || 8);
        return Array.from(arr.slice(0, count), x => BigInt(x));
    }

    async toBigInt(inputs = {}) {
        if (this.adicBase) {
            const digits = await this.toDigits(this.adicDigits, inputs);
            return this.api.reconstructAdic(digits, this.adicBase);
        }
        const res = await this.compute(inputs);
        if (this.isGoldenSpectrum) {
            return this.api.decodeGoldenSpectrum(res);
        }
        return this.api._extractBigInt(res, false, this.isPBA);
    }

    square() {
        return new IntTensor(this.api, this.api.builder.square(this.ref, this.size), this.shape);
    }

    pow(exponent) {
        return new IntTensor(this.api, this.api.builder.pow(this.ref, exponent), this.shape);
    }

    modExp(exponent, modulus) {
        let expT = exponent instanceof BaseTensor ? exponent : this.api.int(exponent);
        let modT = modulus instanceof BaseTensor ? modulus : this.api.int(modulus);
        return new IntTensor(this.api, this.api.builder.modExp(this.ref, expT.ref, modT.ref), this.shape);
    }

    T() {
        if (this.shape.length !== 2) throw new Error("Transpose requires a 2D tensor");
        const ref = this.api.builder.transpose(this.ref, this.shape[0], this.shape[1]);
        return new IntTensor(this.api, ref, [this.shape[1], this.shape[0]]);
    }

    lg() {
        return this.fp().lg();
    }

    gxp() {
        return this.fp().gxp();
    }

    gLog() {
        return this.fp().gLog();
    }

    gExp() {
        return this.fp().gExp();
    }
}

export class FPTensor extends BaseTensor {
    constructor(api, ref, shape, fractionalBits = 64) {
        super(api, ref, shape);
        this.type = 'FP';
        this.fractionalBits = fractionalBits;
    }

    add(other) {
        let otherTensor = other instanceof BaseTensor ? other : this.api.fp(other);
        if (this.size > 1 && otherTensor.size === 1) {
            return new FPTensor(this.api, this.api.builder.matrixAddScalar(this.ref, otherTensor.ref, this.size), this.shape, this.api.builder.options.fpBits);
        }
        if (this.size !== otherTensor.size) throw new Error("Shape mismatch in FPTensor add");
        return new FPTensor(this.api, this.api.builder.add(this.ref, otherTensor.ref, this.size), this.shape, this.api.builder.options.fpBits);
    }

    sub(other) {
        let otherTensor = other instanceof BaseTensor ? other : this.api.fp(other);
        if (this.size !== otherTensor.size) throw new Error("Shape mismatch in FPTensor sub");
        return new FPTensor(this.api, this.api.builder.subtract(this.ref, otherTensor.ref, this.size), this.shape, this.api.builder.options.fpBits);
    }
    
    fp() {
        return this;
    }

    mul(other) {
        let otherTensor = other instanceof BaseTensor ? other : this.api.fp(other);
        if (this.size !== otherTensor.size) throw new Error("Shape mismatch in FPTensor mul");
        const ref = this.api.builder.fpMultiply(this.ref, otherTensor.ref, this.size);
        return new FPTensor(this.api, ref, this.shape, this.api.builder.options.fpBits);
    }
    
    square() {
        const ref = this.api.builder.fpSquare(this.ref, this.size);
        return new FPTensor(this.api, ref, this.shape, this.api.builder.options.fpBits);
    }
    
    div(other) {
        let otherTensor = other instanceof BaseTensor ? other : this.api.fp(other);
        if (this.size !== otherTensor.size) throw new Error("Shape mismatch in FPTensor div");
        return new FPTensor(this.api, this.api.builder.fpDivide(this.ref, otherTensor.ref), this.shape, this.api.builder.options.fpBits);
    }

    matMul(other) {
        if (!(other instanceof FPTensor)) throw new Error("matMul operand must be an FPTensor");
        if (this.shape.length !== 2 || other.shape.length !== 2) throw new Error("matMul requires 2D tensors");
        if (this.shape[1] !== other.shape[0]) throw new Error(`Shape mismatch: ${this.shape} x ${other.shape}`);
        
        const rowsA = this.shape[0];
        const colsA_rowsB = this.shape[1];
        const colsB = other.shape[1];
        
        const ref = this.api.builder.matMul(this.ref, other.ref, rowsA, colsA_rowsB, colsB);
        return new FPTensor(this.api, ref, [rowsA, colsB], this.api.builder.options.fpBits);
    }

    T() {
        if (this.shape.length !== 2) throw new Error("Transpose requires a 2D tensor");
        const ref = this.api.builder.transpose(this.ref, this.shape[0], this.shape[1]);
        return new FPTensor(this.api, ref, [this.shape[1], this.shape[0]], this.api.builder.options.fpBits);
    }
    
    round() {
        return new FPTensor(this.api, this.api.builder.fpRound(this.ref), this.shape, this.api.builder.options.fpBits);
    }
    
    floor() {
        return new FPTensor(this.api, this.api.builder.fpFloor(this.ref), this.shape, this.api.builder.options.fpBits);
    }
    
    ceil() {
        return new FPTensor(this.api, this.api.builder.fpCeil(this.ref), this.shape, this.api.builder.options.fpBits);
    }
    
    exp(exponent) {
        let otherTensor = exponent instanceof BaseTensor ? exponent : this.api.fp(exponent);
        return new FPTensor(this.api, this.api.builder.exp(this.ref, otherTensor.ref), this.shape, this.api.builder.options.fpBits);
    }

    exp2(ln2Fp) {
        let otherTensor = ln2Fp instanceof BaseTensor ? ln2Fp : this.api.fp(ln2Fp);
        return new FPTensor(this.api, this.api.builder.fpExp2(this.ref, otherTensor.ref), this.shape, this.api.builder.options.fpBits);
    }

    log2(invLn2Fp) {
        let otherTensor = invLn2Fp instanceof BaseTensor ? invLn2Fp : this.api.fp(invLn2Fp);
        return new FPTensor(this.api, this.api.builder.fpLog2(this.ref, otherTensor.ref), this.shape, this.api.builder.options.fpBits);
    }

    lg() {
        this.api._ensureGoldenConstants();
        const log2_V = this.log2(this.api.fp(0n)); // ln2 is ignored now!
        const logPhi_V = this.api.goldenInvLog2Phi
            ? log2_V.mul(this.api.goldenInvLog2Phi)
            : log2_V.div(this.api.goldenLog2Phi);
        return logPhi_V.sub(this.api.goldenC);
    }

    gxp() {
        this.api._ensureGoldenConstants();
        let exponent = this.add(this.api.goldenC).mul(this.api.goldenLog2Phi);
        return exponent.exp2(this.api.fp(0n)); // pass dummy 0 for ln2 since exp2 ignores it
    }

    gLog() {
        return this.lg().floor();
    }

    gExp() {
        return this.gxp().round();
    }

    _ratioFp(ratio, fallback) {
        const pair = ratio || fallback;
        const [n, d] = Array.isArray(pair) ? pair : [pair.num, pair.den];
        const fpBits = BigInt(this.api.builder.options.fpBits || 128);
        const num = BigInt(n);
        const den = BigInt(d);
        const raw = ((num << fpBits) + (den >> 1n)) / den;
        return this.api.fp(raw, { raw: true, meta: { kind: 'fp_ratio', num, den } });
    }

    eLog(invLnPhiRatio = DEFAULT_INV_LN_PHI_RATIO) {
        this.api._ensureGoldenConstants();
        const [invN, invD] = invLnPhiRatio || DEFAULT_INV_LN_PHI_RATIO;
        const lnPhiT = this._ratioFp([invD, invN], [9848, 20465]);
        return this.lg().add(this.api.goldenC).mul(lnPhiT);
    }

    eExp(invLnPhiRatio = DEFAULT_INV_LN_PHI_RATIO) {
        this.api._ensureGoldenConstants();
        const invLnPhiT = this._ratioFp(invLnPhiRatio, DEFAULT_INV_LN_PHI_RATIO);
        return this.mul(invLnPhiT).sub(this.api.goldenC).gxp();
    }

    hLog(gammaPhiRatio = DEFAULT_GAMMA_PHI_RATIO, invLnPhiRatio = DEFAULT_INV_LN_PHI_RATIO) {
        this.api._ensureGoldenConstants();
        const [gamN, gamD] = gammaPhiRatio || DEFAULT_GAMMA_PHI_RATIO;
        const [invN, invD] = invLnPhiRatio || DEFAULT_INV_LN_PHI_RATIO;
        const gammaT = this._ratioFp([BigInt(gamN) * BigInt(invD), BigInt(gamD) * BigInt(invN)], [968 * 9848, 807 * 20465]);
        const inv2N = this._ratioFp([1, 2], [1, 2]).div(this);
        const inv12N2 = this._ratioFp([1, 12], [1, 12]).div(this.mul(this));
        return this.eLog(invLnPhiRatio).add(gammaT).add(inv2N).sub(inv12N2);
    }

    hExp(gammaPhiRatio = DEFAULT_GAMMA_PHI_RATIO, invLnPhiRatio = DEFAULT_INV_LN_PHI_RATIO) {
        this.api._ensureGoldenConstants();
        const invLnPhiT = this._ratioFp(invLnPhiRatio, DEFAULT_INV_LN_PHI_RATIO);
        const gammaPhiT = this._ratioFp(gammaPhiRatio, DEFAULT_GAMMA_PHI_RATIO);
        const halfT = this._ratioFp([1, 2], [1, 2]);
        return this.mul(invLnPhiT).sub(gammaPhiT).sub(this.api.goldenC).gxp().sub(halfT);
    }

    fLog(invLnPhiRatio = DEFAULT_INV_LN_PHI_RATIO, stirlingPhiRatio = DEFAULT_STIRLING_PHI_RATIO) {
        this.api._ensureGoldenConstants();
        const [invN, invD] = invLnPhiRatio || DEFAULT_INV_LN_PHI_RATIO;
        const invLnPhiT = this._ratioFp(invLnPhiRatio, DEFAULT_INV_LN_PHI_RATIO);
        const stirlingPhiT = this._ratioFp(stirlingPhiRatio, DEFAULT_STIRLING_PHI_RATIO);
        const halfT = this._ratioFp([1, 2], [1, 2]);
        const bernPhiT = this._ratioFp([BigInt(invN), 12n * BigInt(invD)], [20465, 12 * 9848]).div(this);
        const logPhiN = this.lg().add(this.api.goldenC);
        return this.add(halfT).mul(logPhiN).sub(this.mul(invLnPhiT)).add(stirlingPhiT).add(bernPhiT).sub(this.api.goldenC);
    }

    fExp(invLnPhiRatio = DEFAULT_INV_LN_PHI_RATIO, stirlingPhiRatio = DEFAULT_STIRLING_PHI_RATIO) {
        return this.fLog(invLnPhiRatio, stirlingPhiRatio).gxp();
    }

    lucasMultiply(other, options = {}) {
        return this.api.pbaGoldenMul(this, other, options);
    }

    lucasMul(other, options = {}) {
        return this.lucasMultiply(other, options);
    }

    pbaGoldenMul(other, options = {}) {
        return this.api.pbaGoldenMul(this, other, options);
    }

    legacyGMul(other, options = {}) {
        return this.api.pbaGoldenMul(this, other, options);
    }

    goldenMul(other, options = {}) {
        return this.api.mwnGoldenMultiply(this, other, options);
    }

    gMul(other, options = {}) {
        return this.api.mwnGoldenMultiply(this, other, options);
    }

    gmul(other, options = {}) {
        return this.api.mwnGoldenMultiply(this, other, options);
    }

    lmt(options = {}) {
        return this.api.lucasMatrixTransform(this, options);
    }

    fmt(options = {}) {
        return this.api.lucasMatrixTransform(this, options);
    }

    lucasDivide(other, options = {}) {
        return this.api.pbaGoldenDiv(this, other, options);
    }

    lucasDiv(other, options = {}) {
        return this.lucasDivide(other, options);
    }

    pbaGoldenDiv(other, options = {}) {
        return this.api.pbaGoldenDiv(this, other, options);
    }

    legacyGDiv(other, options = {}) {
        return this.pbaGoldenDiv(other, options);
    }

    goldenDiv(other, options = {}) {
        return this.api.mwnGoldenDivide(this, other, options);
    }

    gDiv(other, options = {}) {
        return this.api.mwnGoldenDivide(this, other, options);
    }

    gdiv(other, options = {}) {
        return this.api.mwnGoldenDivide(this, other, options);
    }

    goldenMatrixTransform(options = {}) {
        return this.api.goldenMatrixTransform(this, options);
    }

    gmt(options = {}) {
        return this.goldenMatrixTransform(options);
    }

    async toBigInt(inputs = {}) {
        const res = await this.compute(inputs);
        return this.api._extractBigInt(res, true, this.isPBA);
    }
}

export class GloatTensor extends BaseTensor {
    constructor(api, ref, shape, cfg, defaultInputs = {}, cpuStep = null) {
        super(api, ref, shape);
        this.type = 'GLOAT';
        this.cfg = cfg;
        this.defaultInputs = { ...defaultInputs };
        this._cpuStep = cpuStep;
    }

    _coerceGloat(other) {
        if (other instanceof GloatTensor) return other;
        if (typeof other === 'number' || typeof other === 'bigint') {
            const filled = new Array(this.size).fill(Number(other));
            return this.api.gloat(filled, this.cfg, { shape: this.shape });
        }
        return this.api.gloat(other, this.cfg, { shape: this.shape });
    }

    _unaryOp(op) {
        const outRef = this.api.builder.goldenGloat(this.ref, this.ref, {
            elemCount: this.size,
            op,
            config: this.cfg
        });
        return new GloatTensor(
            this.api,
            outRef,
            this.shape,
            this.cfg,
            this.defaultInputs,
            { op, a: this, b: null }
        );
    }

    _binaryOp(op, other) {
        const rhs = this._coerceGloat(other);
        const outRef = this.api.builder.goldenGloat(this.ref, rhs.ref, {
            elemCount: this.size,
            op,
            config: this.cfg
        });
        return new GloatTensor(
            this.api,
            outRef,
            this.shape,
            this.cfg,
            { ...this.defaultInputs, ...rhs.defaultInputs },
            { op, a: this, b: rhs }
        );
    }

    recip() { return this._unaryOp('RECIP'); }
    neg() { return this._unaryOp('NEG'); }
    sqrt() { return this._unaryOp('SQRT'); }
    rsqrt() { return this._unaryOp('RSQRT'); }
    gLog() { return this._unaryOp('GLOG'); }
    lg() { return this._unaryOp('GLOG'); }
    gExp() { return this._unaryOp('GEXP'); }
    gxp() { return this._unaryOp('GEXP'); }
    eLog() { return this._unaryOp('ELOG'); }
    ln() { return this._unaryOp('ELOG'); }
    eExp() { return this._unaryOp('EEXP'); }
    exp() { return this._unaryOp('EEXP'); }
    hLog() { return this._unaryOp('HLOG'); }
    hExp() { return this._unaryOp('HEXP'); }
    fLog() { return this._unaryOp('FLOG'); }
    fExp() { return this._unaryOp('FEXP'); }

    cmp(other) { return this._binaryOp('CMP', other); }
    mul(other) { return this._binaryOp('MUL', other); }
    multiply(other) { return this._binaryOp('MUL', other); }
    div(other) { return this._binaryOp('DIV', other); }
    divide(other) { return this._binaryOp('DIV', other); }
    add(other) { return this._binaryOp('ADD', other); }
    sub(other) { return this._binaryOp('SUB', other); }
    subtract(other) { return this._binaryOp('SUB', other); }

    async _evalCpuCodes(mergedInputs) {
        if (!this._cpuStep) {
            const key = this.ref && this.ref.id ? this.ref.id : this.ref;
            const raw = mergedInputs[key];
            if (!raw) throw new Error(`Missing GloatTensor input buffer for '${key}'`);
            return Uint32Array.from(raw).subarray(0, this.size);
        }
        const aCodes = await this._cpuStep.a._evalCpuCodes(mergedInputs);
        const bCodes = this._cpuStep.b ? await this._cpuStep.b._evalCpuCodes(mergedInputs) : null;
        const res = await GoldenGloatProcess.execute(aCodes, bCodes, {
            op: this._cpuStep.op,
            config: this.cfg,
            engine: null
        });
        return res.output;
    }

    async compute(inputs = {}, batchSize = 1) {
        const mergedInputs = { ...(this.defaultInputs || {}), ...inputs };
        if (this.api.runtime && this.api.runtime.device) {
            const raw = await this.api.compute(this.ref, mergedInputs, batchSize);
            const targetId = this.ref && this.ref.id ? this.ref.id : this.ref;
            const limbCount = this.api.builder.options.limbCount || 8;
            if (raw && raw.fullHeap && raw.heapMap && raw.heapMap.has(targetId) && this.size > limbCount) {
                const idx = raw.heapMap.get(targetId).heap_index;
                return raw.fullHeap.slice(idx * limbCount, idx * limbCount + this.size);
            }
            let arr = raw;
            if (raw && raw.data) arr = raw.data;
            else if (Array.isArray(raw) && raw.length > 0 && typeof raw[0] === 'object') {
                arr = raw[0].results || raw[0][Object.keys(raw[0])[0]] || raw[0];
            }
            const u32 = arr instanceof Uint32Array ? arr : Uint32Array.from(arr);
            return u32.slice(0, this.size);
        }
        return this._evalCpuCodes(mergedInputs);
    }

    async decode(inputs = {}) {
        const codes = await this.compute(inputs, 1);
        return gloatDecodeMatmul(codes, this.cfg);
    }
}

if (typeof window !== 'undefined') {
    window.NumerakMathAPI = NumerakMathAPI;
    window.GloatTensor = GloatTensor;
}
