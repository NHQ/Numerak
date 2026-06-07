import { NumerakGraph, Numerak, TensorRef } from './numerak.js';
import AstrolargeFixedPointAdapter from './afp.js';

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
    }

    setConstants(precisionOrLog2Phi, cFp = null) {
        if (typeof precisionOrLog2Phi === 'number') {
            this._deriveGoldenConstants(precisionOrLog2Phi);
        } else if (precisionOrLog2Phi && cFp) {
            this.goldenLog2Phi = precisionOrLog2Phi instanceof BaseTensor ? precisionOrLog2Phi : this.fp(precisionOrLog2Phi);
            this.goldenC = cFp instanceof BaseTensor ? cFp : this.fp(cFp);
        }
    }

    _deriveGoldenConstants(fpBits) {
        const adapter = new AstrolargeFixedPointAdapter({ precision: fpBits });
        
        // phi = (1 + sqrt(5)) / 2
        const sqrt5 = adapter.sqrt(adapter.fromInt(5n));
        const phi = (adapter.fromInt(1n) + sqrt5) >> 1n;
        const log2Phi = adapter.log2(phi);
        
        const log2_sqrt5 = adapter.log2(sqrt5);
        // C = 2 - log2(sqrt(5)) / log2(phi)
        // Wait, C_ultra_bigint = logPhi_G_res & FP_MASK in golden ladder
        const logPhi_sqrt5 = adapter.div(log2_sqrt5, log2Phi);
        const c_val = adapter.fromInt(2n) - logPhi_sqrt5;
        // Keep fractional part only
        const C_frac = c_val & ((1n << BigInt(fpBits)) - 1n);

        this.goldenLog2Phi = this.fp(log2Phi, {raw: true});
        this.goldenC = this.fp(C_frac, {raw: true});
    }

    _ensureGoldenConstants() {
        if (!this.goldenLog2Phi || !this.goldenC) {
            this._deriveGoldenConstants(this.builder.options.fpBits);
        }
    }

    fp(data, options = {}) {
        const shape = options.shape || null;
        const isRaw = options.raw === true;
        const fpBits = this.builder.options.fpBits;

        if (data instanceof TensorRef) return new FPTensor(this, data, shape || [1]);
        if (typeof data === 'string') return new FPTensor(this, this.builder.input(data), shape || [1]);
        
        const convertVal = (val) => {
            if (isRaw) return val;
            if (typeof val === 'bigint') return val << BigInt(fpBits);
            if (typeof val === 'number') {
                const intPart = BigInt(Math.floor(val));
                let fracPart = val - Math.floor(val);
                let fracBin = "";
                for(let i=0; i<fpBits; i++) {
                    fracPart *= 2;
                    if(fracPart >= 1) { fracBin += "1"; fracPart -= 1; }
                    else { fracBin += "0"; }
                }
                return (intPart << BigInt(fpBits)) | (fracBin ? BigInt('0b' + fracBin) : 0n);
            }
            return val;
        };

        const extracted = getShapeAndFlatten(data);
        const processedData = extracted.flatData.map(convertVal);
        
        const ref = this.builder.tensor(processedData);
        return new FPTensor(this, ref, shape || extracted.shape);
    }
    
    int(data, options = {}) {
        const shape = options.shape || null;
        if (data instanceof TensorRef) return new IntTensor(this, data, shape || [1]);
        if (typeof data === 'string') return new IntTensor(this, this.builder.input(data), shape || [1]);
        
        const extracted = getShapeAndFlatten(data);
        const ref = this.builder.tensor(extracted.flatData);
        return new IntTensor(this, ref, shape || extracted.shape);
    }

    async compute(tensorRef, dataInputs = {}, batchSize = 1) {
        if (this.computeOverride) {
            return await this.computeOverride(tensorRef, dataInputs, batchSize);
        }
        return await Numerak.compute(this.runtime, this.builder, dataInputs, batchSize);
    }
}

export class BaseTensor {
    constructor(api, ref, shape) {
        this.api = api;
        this.ref = ref;
        this.shape = shape;
        this.size = shape.reduce((a, b) => a * b, 1);
    }
    
    async compute(inputs = {}, batchSize = 1) {
        return this.api.compute(this.ref, inputs, batchSize);
    }
}

export class IntTensor extends BaseTensor {
    constructor(api, ref, shape) {
        super(api, ref, shape);
        this.type = 'INT';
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
        let otherTensor = other instanceof BaseTensor ? other : this.api.int(other);
        if (this.size !== otherTensor.size) throw new Error("Shape mismatch in IntTensor mul");
        return new IntTensor(this.api, this.api.builder.mul(this.ref, otherTensor.ref, this.size), this.shape);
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

    gLog() {
        this.api._ensureGoldenConstants();
        // Since gExp(N) = phi^(N + C)
        // gLog(V) = log_phi(V) - C = log2(V) / log2_phi - C
        // Wait, gLog is currently: this.log2(invLn2Fp).div(r).sub(c)
        // Actually, log2(V) / log2(phi) - C
        const log2_V = this.log2(this.api.fp(0n)); // ln2 is ignored now!
        const logPhi_V = log2_V.div(this.api.goldenLog2Phi);
        return logPhi_V.sub(this.api.goldenC);
    }

    gExp() {
        this.api._ensureGoldenConstants();
        let exponent = this.add(this.api.goldenC).mul(this.api.goldenLog2Phi);
        return exponent.exp2(this.api.fp(0n)); // pass dummy 0 for ln2 since exp2 ignores it
    }
}
