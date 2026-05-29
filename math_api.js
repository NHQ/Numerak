// Numerak/math_api.js
import { NumerakGraph, Numerak, TensorRef } from './numerak.js';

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
    }

    fp(data, options = {}) {
        const shape = options.shape || null;
        if (data instanceof TensorRef) return new FPTensor(this, data, shape || [1]);
        if (typeof data === 'string') return new FPTensor(this, this.builder.input(data), shape || [1]);
        
        const extracted = getShapeAndFlatten(data);
        const ref = this.builder.tensor(extracted.flatData);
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
        return new IntTensor(this.api, this.api.builder.add(this.ref, otherTensor.ref), this.shape);
    }

    mul(other) {
        let otherTensor = other instanceof BaseTensor ? other : this.api.int(other);
        if (this.size !== otherTensor.size) throw new Error("Shape mismatch in IntTensor mul");
        return new IntTensor(this.api, this.api.builder.mul(this.ref, otherTensor.ref), this.shape);
    }

    modExp(exponent, modulus) {
        let expT = exponent instanceof BaseTensor ? exponent : this.api.int(exponent);
        let modT = modulus instanceof BaseTensor ? modulus : this.api.int(modulus);
        return new IntTensor(this.api, this.api.builder.modExp(this.ref, expT.ref, modT.ref), this.shape);
    }
}

export class FPTensor extends BaseTensor {
    constructor(api, ref, shape) {
        super(api, ref, shape);
        this.type = 'FP';
    }

    add(other) {
        let otherTensor = other instanceof BaseTensor ? other : this.api.fp(other);
        if (this.size > 1 && otherTensor.size === 1) {
            return new FPTensor(this.api, this.api.builder.matrixAddScalar(this.ref, otherTensor.ref, this.size), this.shape);
        }
        if (this.size !== otherTensor.size) throw new Error("Shape mismatch in FPTensor add");
        return new FPTensor(this.api, this.api.builder.add(this.ref, otherTensor.ref), this.shape);
    }

    mul(other) {
        let otherTensor = other instanceof BaseTensor ? other : this.api.fp(other);
        if (this.size !== otherTensor.size) throw new Error("Shape mismatch in FPTensor mul");
        return new FPTensor(this.api, this.api.builder.fpMultiply(this.ref, otherTensor.ref), this.shape);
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
    
    exp(exponent) {
        let otherTensor = exponent instanceof BaseTensor ? exponent : this.api.fp(exponent);
        return new FPTensor(this.api, this.api.builder.exp(this.ref, otherTensor.ref), this.shape);
    }

    exp2(ln2Fp) {
        let otherTensor = ln2Fp instanceof BaseTensor ? ln2Fp : this.api.fp(ln2Fp);
        return new FPTensor(this.api, this.api.builder.fpExp2(this.ref, otherTensor.ref), this.shape);
    }
}
