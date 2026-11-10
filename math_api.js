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
        const targetId = (tensorRef && typeof tensorRef === 'object' && tensorRef.id) ? tensorRef.id : tensorRef;
        const execGraph = targetId ? this.builder.optimize([targetId], { treeShake: true }) : this.builder;
        return await Numerak.compute(this.runtime, execGraph, dataInputs, batchSize, targetId);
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

    mwnPisanoMod(nInput, mBaseIndex = 5, options = {}) {
        const tensorN = nInput instanceof BaseTensor ? nInput : this.int(nInput);
        const isTransformed = Boolean(tensorN.isGMT || tensorN.isPBA || options.isGMT);
        const ordinalMode = options.ordinal_mode !== undefined ? Number(options.ordinal_mode) : (isTransformed ? 2 : 0);
        const outRef = this.builder.mwnPisanoMod(tensorN.ref, Number(mBaseIndex), {
            ordinal_mode: ordinalMode,
            ...options
        });
        const resTensor = new IntTensor(this, outRef, [1]);
        resTensor.isPBA = false;
        resTensor.defaultInputs = { ...(tensorN.defaultInputs || {}) };
        return resTensor;
    }

    mwnAdic(xInput, baseVal = 5, numDigits = 8, options = {}) {
        const tensorX = xInput instanceof BaseTensor ? xInput : this.int(xInput);
        const isTransformed = Boolean(tensorX.isGMT || tensorX.isPBA || options.isGMT);
        const ordinalMode = options.ordinal_mode !== undefined ? Number(options.ordinal_mode) : (isTransformed ? 2 : 0);
        const maxDigits = this.builder.options.limbCount || 8;
        const clampedDigits = Math.max(1, Math.min(Number(numDigits), maxDigits));
        const outRef = this.builder.mwnAdic(tensorX.ref, Number(baseVal), clampedDigits, {
            ordinal_mode: ordinalMode,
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
        if (!options.legacyGpu) {
            return this.pisanoMod(n_index, m_base_index).toString();
        }
        // Legacy multi-dispatch gExp path (retained when options.legacyGpu is true)
        let n = typeof n_index === 'bigint' ? n_index : BigInt(n_index);
        let m = typeof m_base_index === 'bigint' ? m_base_index : BigInt(m_base_index);

        if (m <= 2n) {
            let fibM = await this.fib(this.int(m)).compute().then(r => this._extractBigInt(r, true));
            if (fibM === 1n) return 0n;
            throw new Error("Base index for gmod must be >= 3");
        }

        if (n < 0n) {
            let absN = -n;
            let modulus = await this.fib(this.int(m)).compute().then(r => this._extractBigInt(r, true));
            if (modulus === 1n) return "0";

            let fAbsNModFmStr = await this.gmod(absN, m, options);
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

    // Closed-form Pisano period for F_k^D (Matijasevic's Lemma: pi(F_k^D) = pi(F_k) * F_k^(D-1))
    // and general fallback for arbitrary modulus m
    pisanoPeriod(m, fkBaseIndex = null, numDigits = 1) {
        if (fkBaseIndex !== null) {
            const k = BigInt(fkBaseIndex);
            const D = BigInt(numDigits);
            if (k <= 2n) return 1n;
            const fk = this._cpuFib(k);
            // Note: For k >= 4, pi(F_k) = 2k (even k) or 4k (odd k) gives a valid period multiple
            // (and for F_3=2 -> 3, F_5=5 -> 20 = 4*5).
            const piFk = k === 3n ? 3n : ((k & 1n) === 0n ? 2n * k : 4n * k);
            return piFk * (fk ** (D - 1n));
        }
        const mod = BigInt(m);
        if (mod <= 0n) return 0n;
        if (mod === 1n) return 1n;
        if (!this._pisanoCache) this._pisanoCache = new Map();
        if (this._pisanoCache.has(mod)) return this._pisanoCache.get(mod);

        let a = 0n, b = 1n, period = 0n;
        do {
            const next = (a + b) % mod;
            a = b;
            b = next;
            period++;
        } while (a !== 0n || b !== 1n);

        this._pisanoCache.set(mod, period);
        return period;
    }

    // Fast O(log n) modular Fibonacci F_n mod m via 2x2 matrix exponentiation (with closed-form shortcut if m = F_k)
    fibMod(n, m, fkBaseIndex = null) {
        const mod = BigInt(m);
        if (mod === 1n) return 0n;
        let idx = BigInt(n);
        if (fkBaseIndex !== null && mod === this._cpuFib(BigInt(fkBaseIndex))) {
            return this.pisanoMod(idx, BigInt(fkBaseIndex));
        }
        if (idx === 0n) return 0n;
        if (idx < 0n) {
            const absN = -idx;
            const r = this.fibMod(absN, mod);
            return (absN & 1n) === 1n ? r : (mod - r) % mod;
        }
        if (idx === 1n || idx === 2n) return 1n % mod;

        const matMul = (A, B) => [
            [(A[0][0] * B[0][0] + A[0][1] * B[1][0]) % mod, (A[0][0] * B[0][1] + A[0][1] * B[1][1]) % mod],
            [(A[1][0] * B[0][0] + A[1][1] * B[1][0]) % mod, (A[1][0] * B[0][1] + A[1][1] * B[1][1]) % mod]
        ];

        let res = [[1n, 0n], [0n, 1n]];
        let base = [[1n, 1n], [1n, 0n]];
        let k = idx;
        while (k > 0n) {
            if ((k & 1n) === 1n) res = matMul(res, base);
            base = matMul(base, base);
            k >>= 1n;
        }
        return res[0][1];
    }

    // Evaluates a Superpower G-Tower [a, x, y, z, ...] = F_{F_{F_{F_a + x} + y} + z} modulo M
    // (or [a] = F_a modulo M when length === 1).
    // If fkBaseIndex & numDigits are given (so M = F_k^D), uses Matijasevic's Lemma for the top-level Pisano period!
    gTowerMod(indices, m, fkBaseIndex = null, numDigits = 1) {
        const mod = BigInt(m);
        if (mod === 1n) return 0n;
        if (!indices || indices.length === 0) throw new Error("gTowerMod requires non-empty indices array");

        const isSingleFk = fkBaseIndex !== null && BigInt(numDigits) === 1n;
        if (indices.length === 1) {
            return this.fibMod(BigInt(indices[0]), mod, isSingleFk ? fkBaseIndex : null);
        }

        const pChain = [mod];
        let curMod = mod;
        const fkVal = fkBaseIndex !== null ? this._cpuFib(BigInt(fkBaseIndex)) : null;
        for (let i = 0; i < indices.length - 1; i++) {
            if (i === 0 && fkBaseIndex !== null) {
                curMod = this.pisanoPeriod(curMod, fkBaseIndex, numDigits);
            } else if (fkVal !== null && fkVal > 1n && curMod % fkVal === 0n) {
                // Factor curMod = coeff * fkVal^exp so we use Matijasevic's Lemma at every tower level!
                let exp = 0n;
                let rem = curMod;
                while (rem % fkVal === 0n) {
                    rem /= fkVal;
                    exp++;
                }
                const piFkPow = this.pisanoPeriod(fkVal ** exp, fkBaseIndex, exp);
                const piRem = this.pisanoPeriod(rem);
                curMod = (piRem * piFkPow) / this._gcdBigInt(piRem, piFkPow);
            } else {
                curMod = this.pisanoPeriod(curMod);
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

    _evalAdicOperand(op, mod, fkIdx, numDigits) {
        if (Array.isArray(op)) {
            return this.gTowerMod(op, mod, fkIdx, numDigits);
        } else if (op && typeof op === 'object' && op.tower) {
            return this.gTowerMod(op.tower, mod, fkIdx, numDigits);
        } else if (op && typeof op === 'object' && Array.isArray(op.zeckendorf)) {
            const isSingleFk = fkIdx !== null && BigInt(numDigits) === 1n;
            let sum = 0n;
            for (const item of op.zeckendorf) {
                const term = Array.isArray(item)
                    ? this.gTowerMod(item, mod, fkIdx, numDigits)
                    : this.fibMod(BigInt(item), mod, isSingleFk ? fkIdx : null);
                sum = (sum + term) % mod;
            }
            return sum;
        }
        return ((BigInt(op) % mod) + mod) % mod;
    }

    _adicDivide(numInput, denInput, base, fkIdx, numDigits) {
        const mod = base ** BigInt(numDigits);
        const denRes = this._evalAdicOperand(denInput, mod, fkIdx, numDigits);
        if (this._gcdBigInt(denRes, mod) === 1n) {
            const numRes = this._evalAdicOperand(numInput, mod, fkIdx, numDigits);
            return (numRes * this.modInverse(denRes, mod)) % mod;
        }

        // Valuation Lifting & Cancellation:
        // When base divides den (e.g. dividing F_n / F_m in base F_m where m | n),
        // lift precision to base^(numDigits + liftExtra), cancel gcd(den, liftedMod), and invert!
        const liftDigits = numDigits + 4;
        const liftedMod = base ** BigInt(liftDigits);
        const numLifted = this._evalAdicOperand(numInput, liftedMod, fkIdx, liftDigits);
        const denLifted = this._evalAdicOperand(denInput, liftedMod, fkIdx, liftDigits);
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
            residue = this._adicDivide(input.num, input.den, baseFk, k, numDigits);
        } else {
            residue = this._evalAdicOperand(input, mod, k, numDigits);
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
        if (input instanceof BaseTensor || options.asTensor) {
            return this.mwnAdic(input, Number(p), Number(numDigits), { ...options, k_base: 0 });
        }
        const mod = p ** BigInt(numDigits);

        // Check if p happens to be a Fibonacci number (e.g. p=2=F_3, p=3=F_4, p=5=F_5, p=13=F_7, p=89=F_11, p=233=F_13)
        const fibPrimeMap = new Map([[2n, 3n], [3n, 4n], [5n, 5n], [13n, 7n], [89n, 11n], [233n, 13n], [1597n, 17n], [28657n, 23n]]);
        const fkIdx = fibPrimeMap.get(p) || null;

        let residue = 0n;
        if (input && typeof input === 'object' && input.num !== undefined && input.den !== undefined) {
            residue = this._adicDivide(input.num, input.den, p, fkIdx, numDigits);
        } else {
            residue = this._evalAdicOperand(input, mod, fkIdx, numDigits);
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
    gTrimAndStream(nIndex, k_base_index = 13n, numSignificantDigits = 4) {
        const N = BigInt(nIndex);
        const k = BigInt(k_base_index);
        const D = Number(numSignificantDigits);
        const fk = this._cpuFib(k);

        // If k does not divide N, there are 0 trailing zeros -> standard gAdic starting at d_0
        if (N % k !== 0n) {
            const adic = this.gAdic([N], k, D);
            return {
                trimmedZeros: 0,
                startDigitIndex: 0,
                firstNonZeroDigit: adic.digits[0],
                significantDigits: adic.digits,
                base: fk
            };
        }

        // Factor q = N / k = F_k^(v-1) * u where gcd(u, F_k) = 1
        let q = N / k;
        let v = 1;
        let u = q;
        while (u > 0n && u % fk === 0n) {
            v++;
            u /= fk;
        }

        const mod = fk ** BigInt(D);
        const fkMinus1 = this._cpuFib(k - 1n);
        let sum = 0n;

        for (let r = 1; r <= D; r++) {
            const rBig = BigInt(r);
            // Compute binom(q - 1, r - 1) / r = prod_{j=1}^{r-1} (q - j) / r!
            let numProd = 1n;
            let denFact = 1n;
            for (let j = 1n; j < rBig; j++) {
                numProd = (numProd * (((q - j) % mod + mod) % mod)) % mod;
                denFact *= j;
            }
            denFact *= rBig;

            // Cancel any factors of fk between denFact and fk^(r-1)
            const g = this._gcdBigInt(denFact, fk ** BigInt(r - 1));
            const fkPowRed = (fk ** BigInt(r - 1)) / g;
            const denFactRed = denFact / g;
            const invDen = this.modInverse(denFactRed % mod, mod);

            const coeff = (((numProd * invDen) % mod) * (fkPowRed % mod)) % mod;
            const powFkMinus1 = this.modPow(fkMinus1, q - rBig, mod);
            const fr = this._cpuFib(rBig) % mod;

            const term = (((coeff * powFkMinus1) % mod) * fr) % mod;
            sum = (sum + term) % mod;
        }

        const trimmedResidue = ((u % mod) * sum) % mod;
        const significantDigits = [];
        let temp = trimmedResidue;
        for (let i = 0; i < D; i++) {
            significantDigits.push(temp % fk);
            temp /= fk;
        }

        return {
            trimmedZeros: v,
            startDigitIndex: v,
            firstNonZeroDigit: significantDigits[0],
            significantDigits,
            trimmedResidue,
            base: fk
        };
    }

    /**
     * Generator that analytically skips all `v` trailing zeros of F_N in base F_k
     * and streams the significant digits { position: v + i, digit } one by one!
     */
    *gStreamSignificantDigits(nIndex, k_base_index = 13n, maxDigits = 8) {
        for (let d = 1; d <= maxDigits; d++) {
            const res = this.gTrimAndStream(nIndex, k_base_index, d);
            yield {
                position: res.trimmedZeros + d - 1,
                trimmedZeros: res.trimmedZeros,
                digit: res.significantDigits[d - 1]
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
        // Evaluate at q = F_k^D where 2*v > D so all D digits are 100% locked into S_inf
        const res = this.gTrimAndStream(k * (fk ** BigInt(D)), k, D);
        return {
            k,
            base: fk,
            digits: res.significantDigits,
            residue: res.trimmedResidue
        };
    }

    /**
     * Analytically maps the 3 G-adic zones of F_N in base F_k (for N = k * u * F_k^(v-1)):
     *   - Zone 1 [0 .. v-1]      (length = v):   Trailing Zeros
     *   - Zone 2 [v .. 3v-1]     (length = 2*v): Frozen Universal Signature (u * S_inf)
     *   - Zone 3 [3v .. infinity]                Post-Signature Innovation Boundary
     * Also extracts the "Latest Addition to the Signature" (the pair of digits at [3v-2, 3v-1]
     * newly locked at step v) AND skips both the v zeros and 2v signature digits to compute
     * the post-signature innovation deviation at 3v in O(1)!
     */
    gAnalyzeBoundaries(nIndex, k_base_index = 13n) {
        const N = BigInt(nIndex);
        const k = BigInt(k_base_index);
        const fk = this._cpuFib(k);
        const v = this.gValuation(N, k);
        if (v === 0) {
            return {
                zeroBoundary: 0,
                signatureLength: 0,
                innovationBoundary: 0,
                latestSignatureAddition: [],
                postSignatureFirstDiff: null
            };
        }

        const q = N / k;
        const u = q / (fk ** BigInt(v - 1));
        const signatureLength = 2 * v;
        const innovationBoundary = 3 * v;

        // Latest addition to the signature at step v is the pair at offset [2v-2, 2v-1] of S_inf
        // (for small/medium v we can read it directly from S_inf; for huge v we also know the O(1) innovation diff!)
        let latestSignatureAddition = null;
        if (signatureLength <= 64) {
            const sig = this.gUniversalSignature(k, signatureLength).digits;
            latestSignatureAddition = [sig[signatureLength - 2], sig[signatureLength - 1]];
        }

        // O(1) Analytical Jump to the Innovation Boundary (index = 3v, skipping v zeros + 2v sig digits!):
        // From the Vieta-Chebyshev expansion: (S(q) - u * S_inf) / F_k^(2v) === (-1)^((q-1)/2) * (-5/24) * u^3 (mod F_k^2)
        const mod2 = fk * fk;
        const signParity = ((q - 1n) / 2n) % 2n === 0n ? 1n : -1n;
        const uMod = u % mod2;
        const u3 = (((uMod * uMod) % mod2) * uMod) % mod2;
        const inv24 = this.modInverse(24n % mod2, mod2);
        const rawDiff = (signParity * -5n * u3 * inv24) % mod2;
        const diffResidue = (rawDiff + mod2) % mod2;
        const postSignatureDeviationDigits = [diffResidue % fk, diffResidue / fk];

        return {
            zeroBoundary: v,                  // Where trailing zeros end & signature begins (index v)
            signatureLength,                  // Exact length of frozen signature = 2*v (twice the zero count!)
            innovationBoundary,               // Where frozen signature ends & new digits begin (index 3*v)
            latestSignatureAddition,          // The 2 new signature digits locked at [3v-2, 3v-1]
            postSignatureDeviationDigits      // O(1) deviation (S(q) - S_inf)/F_k^(2v) starting at index 3*v
        };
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
