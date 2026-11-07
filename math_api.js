import { NumerakGraph, Numerak, TensorRef } from './numerak.js';
import AstrolargeFixedPointAdapter from './afp.js';
import { CalculusParser } from './engine/CalculusParser.js';
import { GoldenDorf } from './engine/GoldenDorf.js';
import { GoldenObject } from './engine/GoldenObject.js';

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
        this.goldenC = null;
        this.goldenPhi = null;
        this._goldenDiscriminant = null;
        this.goldenDelta = null;
        this.setGoldenContext(options.fpBits || 128);
    }

    setConstants(precisionOrLog2Phi, cFp = null) {
        if (typeof precisionOrLog2Phi === 'number') {
            this.setGoldenContext(precisionOrLog2Phi);
        } else if (precisionOrLog2Phi && cFp) {
            this.goldenLog2Phi = precisionOrLog2Phi instanceof BaseTensor ? precisionOrLog2Phi : this.fp(precisionOrLog2Phi);
            this.goldenC = cFp instanceof BaseTensor ? cFp : this.fp(cFp);
        }
    }

    setDefaultGoldenContext(gLarge = null, gSmall = null, gC = null) {
        return this.setGoldenContext(gLarge, gSmall, gC);
    }

    setGoldenContext(precisionOrGLarge = 128, gSmall = null, gC = null) {
        let fpBits = this.builder.options.fpBits || 128;
        let gLarge = null;
        if (typeof precisionOrGLarge === 'number') {
            fpBits = precisionOrGLarge;
            this.builder.options.fpBits = fpBits;
        } else if (typeof precisionOrGLarge === 'bigint') {
            gLarge = precisionOrGLarge;
        }

        const adapter = new AstrolargeFixedPointAdapter({ precision: fpBits });
        adapter.setGoldenContext(gLarge, gSmall, gC);

        this.goldenLog2Phi = this.fp(adapter.LOG2_PHI_FIXED, { raw: true });
        this.goldenC = this.fp(adapter.C_QBITS_OFFSET_FIXED, { raw: true });
        this.goldenPhi = this.fp(adapter.PHI_FIXED, { raw: true });
        this._goldenDiscriminant = this.fp(adapter.DELTA_FIXED, { raw: true });
        this.goldenDelta = this._goldenDiscriminant;

        // Synchronize with builder options for graph orchestration
        this.builder.options.goldenContext = {
            phi: adapter.PHI_FIXED,
            log2Phi: adapter.LOG2_PHI_FIXED,
            c: adapter.C_QBITS_OFFSET_FIXED,
            delta: adapter.DELTA_FIXED
        };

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

        if (data instanceof TensorRef) return new FPTensor(this, data, shape || [1]);
        if (typeof data === 'string') return new FPTensor(this, this.builder.input(data), shape || [1]);
        
        const convertVal = (val) => {
            let valObj = val;
            if (isRaw) return valObj;
            if (typeof valObj === 'bigint') valObj = valObj << BigInt(fpBits);
            else if (typeof valObj === 'number') {
                const intPart = BigInt(Math.floor(valObj));
                let fracPart = valObj - Math.floor(valObj);
                let fracBin = "";
                for(let i=0; i<fpBits; i++) {
                    fracPart *= 2;
                    if(fracPart >= 1) { fracBin += "1"; fracPart -= 1; }
                    else { fracBin += "0"; }
                }
                valObj = (intPart << BigInt(fpBits)) | (fracBin ? BigInt('0b' + fracBin) : 0n);
            }
            
            if (options.intBits !== undefined && options.fracBits !== undefined) {
                let maskBits = BigInt(options.intBits + options.fracBits);
                let mask = (1n << maskBits) - 1n;
                let pad = BigInt(fpBits - options.fracBits);
                valObj = ((valObj >> pad) & mask) << pad;
            }
            return valObj;
        };

        const extracted = getShapeAndFlatten(data);
        const processedData = extracted.flatData.map(convertVal);
        
        let ref;
        if (data instanceof TensorRef) {
            // Apply bounds via ast operations if requested, but not bit masking yet on GPU
            ref = data;
        } else {
            ref = this.builder.tensor(processedData);
        }
        return new FPTensor(this, ref, shape || extracted.shape);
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

        const ref = this.builder.tensor(processedData);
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
        return await Numerak.compute(this.runtime, this.builder, dataInputs, batchSize, tensorRef);
    }

    _extractBigInt(buffer, isFP, isPBA = false) {
        if (isPBA) {
            return this.decodePBA(buffer);
        }
        let val = 0n;
        let totalBits = BigInt(this.builder.options.limbCount * 32);
        
        if (typeof buffer === 'bigint') {
            val = buffer;
        } else {
            let arr = buffer;
            if (buffer && buffer.data) arr = buffer.data;
            else if (Array.isArray(buffer) && buffer.length > 0 && typeof buffer[0] === 'object') {
                arr = buffer[0].results || buffer[0][Object.keys(buffer[0])[0]] || buffer[0];
            }
            if (typeof arr === 'bigint') return arr;
            let limit = Math.min(arr.length, this.builder.options.limbCount);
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
            val >>= BigInt(this.builder.options.fpBits);
        }
        return val;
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
        let p1 = 1n, p2 = 1n, g = 1n;
        for (let a = 3n; a <= nBig; a++) {
            g = p1 + p2;
            p2 = p1;
            p1 = g;
        }
        return g;
    }

    // --- High-Level Golden Calculus Methods ---

    // Encodes a BigInt, number, roots array, or GoldenDorf/Object into packed PBA Uint32Array words
    encodePBA(val, maxBins = 1024) {
        const limbCount = Math.ceil(maxBins / 32);
        const data = new Uint32Array(limbCount);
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
        for (const r of roots) {
            const rootIdx = Number(r);
            if (rootIdx >= 0 && rootIdx < maxBins) {
                const word = Math.floor(rootIdx / 32);
                const bit = rootIdx % 32;
                data[word] |= (1 << bit);
            }
        }
        return data;
    }

    // Decodes packed PBA Uint32Array words back to an exact BigInt integer
    decodePBA(buffer, maxBins = 1024) {
        if (typeof buffer === 'bigint') return buffer;
        let arr = buffer;
        if (buffer && buffer.data) arr = buffer.data;
        else if (Array.isArray(buffer) && buffer.length > 0 && typeof buffer[0] === 'object') {
            arr = buffer[0].results || buffer[0][Object.keys(buffer[0])[0]] || buffer[0];
        }
        if (!arr || (!Array.isArray(arr) && !(arr instanceof Uint32Array))) return 0n;
        
        let roots = [];
        const limit = Math.min(arr.length, Math.ceil(maxBins / 32));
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

        const maxBins = options.maxBins || (this.builder.options.limbCount * 32) || 1024;
        const deltaScaled = options.delta_scaled !== undefined ? options.delta_scaled : this.goldenDiscriminant;

        const ref = this.builder.goldenMatrixTransform(inputTensor.ref, glogVal.ref, {
            maxBins,
            delta_scaled: deltaScaled,
            ...options
        });
        const tensor = new IntTensor(this, ref, inputTensor.shape);
        tensor.isGMT = true;
        tensor.maxBins = maxBins;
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

        const maxBins = options.maxBins || (this.builder.options.limbCount * 32) || 1024;
        const deltaScaled = options.delta_scaled !== undefined ? options.delta_scaled : this.goldenDiscriminant;

        const ref = this.builder.lucasMatrixTransform(inputTensor.ref, glogVal.ref, {
            maxBins,
            delta_scaled: deltaScaled,
            ...options
        });
        const tensor = new IntTensor(this, ref, inputTensor.shape);
        tensor.isLucas = true;
        tensor.maxBins = maxBins;
        return tensor;
    }

    lmt(b, options = {}) {
        return this.lucasMatrixTransform(b, options);
    }

    fmt(b, options = {}) {
        return this.lucasMatrixTransform(b, options);
    }

    bandedLucasMultiply(a, b, options = {}) {
        const maxBins = options.maxBins || (this.builder.options.limbCount * 32) || 1024;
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
        resTensor.isPBA = true;
        resTensor.maxBins = maxBins;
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

        const maxBins = options.maxBins || (this.builder.options.limbCount * 32) || 1024;
        const wordsPerBand = options.words_per_band || 1;
        const ordinalMode = options.ordinal_mode || 0;

        let tensorA = a instanceof BaseTensor ? a : this.int(a);
        let tensorB = b instanceof BaseTensor ? b : this.int(b);

        // If user calls A.gMul(B) without transforming, or only transformed one operand,
        // auto-transform only if options.autoTransform is true; otherwise keep GMT/FMT separate
        // when already transformed (`tensorA.isGMT`, `tensorB.isLucas`).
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
        resTensor.maxBins = maxBins;
        resTensor.defaultInputs = { ...(tensorA.defaultInputs || {}), ...(tensorB.defaultInputs || {}) };
        return resTensor;
    }

    goldenMulMWN(a, b, options = {}) {
        return this.mwnGoldenMultiply(a, b, options);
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

    async gmod(n_index, m_base_index) {
        // High level logic translated from goldenLogic.js
        let n = typeof n_index === 'bigint' ? n_index : BigInt(n_index);
        let m = typeof m_base_index === 'bigint' ? m_base_index : BigInt(m_base_index);
        
        if (m <= 2n) {
            let fibM = await this.fib(this.int(m)).compute().then(r => this._extractBigInt(r, true)); // fib() returns FPTensor
            if (fibM === 1n) return 0n;
            throw new Error("Base index for gmod must be >= 3");
        }
        
        if (n < 0n) {
            let absN = -n;
            let modulus = await this.fib(this.int(m)).compute().then(r => this._extractBigInt(r, true));
            if (modulus === 1n) return "0";
            
            let fAbsNModFmStr = await this.gmod(absN, m);
            let fAbsNModFm = BigInt(fAbsNModFmStr);
            return ((absN % 2n === 1n) ? fAbsNModFm : (modulus - fAbsNModFm + modulus) % modulus).toString();
        }
        
        let is_m_odd = m % 2n === 1n;
        let c = is_m_odd ? 4n : 2n;
        let p = m * c;
        
        let effective_n = n % p;
        let rank = effective_n / m;
        let i = effective_n % m;
        
        if (i === 0n) return "0";
        
        let fibM = await this.fib(this.int(m)).compute().then(r => this._extractBigInt(r, true));
        let fibI = await this.fib(this.int(i)).compute().then(r => this._extractBigInt(r, true));
        
        if (is_m_odd) {
            let fibM1 = await this.fib(this.int(m + 1n)).compute().then(r => this._extractBigInt(r, true));
            let F_m_plus_1_mod_F_m = fibM1 % fibM;
            
            let multiplier = 1n;
            if (rank === 1n) multiplier = F_m_plus_1_mod_F_m;
            else if (rank === 2n) multiplier = (F_m_plus_1_mod_F_m * F_m_plus_1_mod_F_m) % fibM;
            else if (rank === 3n) multiplier = (F_m_plus_1_mod_F_m * F_m_plus_1_mod_F_m * F_m_plus_1_mod_F_m) % fibM;
            
            return ((multiplier * fibI) % fibM).toString();
        } else {
            if (rank === 0n) return fibI.toString();
            else {
                let fibM_minus_1 = await this.fib(this.int(m - 1n)).compute().then(r => this._extractBigInt(r, true));
                return ((fibM_minus_1 * fibI) % fibM).toString();
            }
        }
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
}

export class IntTensor extends BaseTensor {
    constructor(api, ref, shape) {
        super(api, ref, shape);
        this.type = 'INT';
    }

    fp() {
        let shiftVal = 1n << BigInt(this.api.builder.options.fpBits);
        let shiftTensor = this.api.int(shiftVal);
        let shiftedRef = this.api.builder.mul(this.ref, shiftTensor.ref, this.size);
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

    async toBigInt(inputs = {}) {
        const res = await this.compute(inputs);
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
            return new FPTensor(this.api, this.api.builder.matrixAddScalar(this.ref, otherTensor.ref, this.size), this.shape);
        }
        if (this.size !== otherTensor.size) throw new Error("Shape mismatch in FPTensor add");
        return new FPTensor(this.api, this.api.builder.add(this.ref, otherTensor.ref, this.size), this.shape);
    }

    sub(other) {
        let otherTensor = other instanceof BaseTensor ? other : this.api.fp(other);
        if (this.size !== otherTensor.size) throw new Error("Shape mismatch in FPTensor sub");
        return new FPTensor(this.api, this.api.builder.subtract(this.ref, otherTensor.ref, this.size), this.shape);
    }
    
    fp() {
        return this;
    }

    mul(other) {
        let otherTensor = other instanceof BaseTensor ? other : this.api.fp(other);
        if (this.size !== otherTensor.size) throw new Error("Shape mismatch in FPTensor mul");
        const ref = this.api.builder.fpMultiply(this.ref, otherTensor.ref, this.size);
        return new FPTensor(this.api, ref, this.shape, this.fractionalBits);
    }
    
    square() {
        const ref = this.api.builder.fpSquare(this.ref, this.size);
        return new FPTensor(this.api, ref, this.shape, this.fractionalBits);
    }
    
    div(other) {
        let otherTensor = other instanceof BaseTensor ? other : this.api.fp(other);
        if (this.size !== otherTensor.size) throw new Error("Shape mismatch in FPTensor div");
        return new FPTensor(this.api, this.api.builder.fpDivide(this.ref, otherTensor.ref), this.shape);
    }

    matMul(other) {
        if (!(other instanceof FPTensor)) throw new Error("matMul operand must be an FPTensor");
        if (this.shape.length !== 2 || other.shape.length !== 2) throw new Error("matMul requires 2D tensors");
        if (this.shape[1] !== other.shape[0]) throw new Error(`Shape mismatch: ${this.shape} x ${other.shape}`);
        
        const rowsA = this.shape[0];
        const colsA_rowsB = this.shape[1];
        const colsB = other.shape[1];
        
        const ref = this.api.builder.matMul(this.ref, other.ref, rowsA, colsA_rowsB, colsB);
        return new FPTensor(this.api, ref, [rowsA, colsB]);
    }

    T() {
        if (this.shape.length !== 2) throw new Error("Transpose requires a 2D tensor");
        const ref = this.api.builder.transpose(this.ref, this.shape[0], this.shape[1]);
        return new FPTensor(this.api, ref, [this.shape[1], this.shape[0]]);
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
        return new FPTensor(this.api, this.api.builder.exp(this.ref, otherTensor.ref), this.shape);
    }

    exp2(ln2Fp) {
        let otherTensor = ln2Fp instanceof BaseTensor ? ln2Fp : this.api.fp(ln2Fp);
        return new FPTensor(this.api, this.api.builder.fpExp2(this.ref, otherTensor.ref), this.shape);
    }

    log2(invLn2Fp) {
        let otherTensor = invLn2Fp instanceof BaseTensor ? invLn2Fp : this.api.fp(invLn2Fp);
        return new FPTensor(this.api, this.api.builder.fpLog2(this.ref, otherTensor.ref), this.shape);
    }

    lg() {
        this.api._ensureGoldenConstants();
        const log2_V = this.log2(this.api.fp(0n)); // ln2 is ignored now!
        const logPhi_V = log2_V.div(this.api.goldenLog2Phi);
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

if (typeof window !== 'undefined') {
    window.NumerakMathAPI = NumerakMathAPI;
}
