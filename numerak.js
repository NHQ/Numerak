// Numerak/numerak.js
/**
 * High-level Builder API for Numerak Engine V2
 */
import { NumerakEngineV2 } from './engine_v2.js';
import { processRegistry } from './engine/ProcessRegistry.js';
export { NumerakMathAPI } from './math_api.js';
import { MWNAddProcess } from './engine/processes/MWNAddProcess.js';
import { MWNMultiplyProcess } from './engine/processes/MWNMultiplyProcess.js';
import { MWNFPRoundProcess } from './engine/processes/MWNFPRoundProcess.js';
import { MWNFPCeilProcess } from './engine/processes/MWNFPCeilProcess.js';
import { MWNExpProcess } from './engine/processes/MWNExpProcess.js';
import { MWNFPMultiplyProcess } from './engine/processes/MWNFPMultiplyProcess.js';
import { MWNFPDivideProcess } from './engine/processes/MWNFPDivideProcess.js';
import { MWNFPExp2Process } from './engine/processes/MWNFPExp2Process.js';
import { MWNModMultiplyProcess } from './engine/processes/MWNModMultiplyProcess.js';
import { MWNModExpProcess } from './engine/processes/MWNModExpProcess.js';
import { MWNFPDynamicExpScaleProcess } from './engine/processes/MWNFPDynamicExpScaleProcess.js';
import { MWNMatMulProcess } from './engine/processes/MWNMatMulProcess.js';
import { MWNMatrixAddScalarProcess } from './engine/processes/MWNMatrixAddScalarProcess.js';

// Pre-register standard libraries
processRegistry.register('MWNAddProcess', MWNAddProcess);
processRegistry.register('MWNMultiplyProcess', MWNMultiplyProcess);
processRegistry.register('MWNFPRoundProcess', MWNFPRoundProcess);
processRegistry.register('MWNFPCeilProcess', MWNFPCeilProcess);
processRegistry.register('MWNExpProcess', MWNExpProcess);
processRegistry.register('MWNFPMultiplyProcess', MWNFPMultiplyProcess);
processRegistry.register('MWNFPDivideProcess', MWNFPDivideProcess);
processRegistry.register('MWNFPExp2Process', MWNFPExp2Process);
processRegistry.register('MWNModMultiplyProcess', MWNModMultiplyProcess);
processRegistry.register('MWNModExpProcess', MWNModExpProcess);
processRegistry.register('MWNFPDynamicExpScaleProcess', MWNFPDynamicExpScaleProcess);
processRegistry.register('MWNMatMulProcess', MWNMatMulProcess);
processRegistry.register('MWNMatrixAddScalarProcess', MWNMatrixAddScalarProcess);

export class TensorRef {
    constructor(id) {
        this.id = id;
    }
}

export class NumerakGraph {
    constructor(options = { limbCount: 8, fpBits: 128 }) {
        this.nodes = [];
        this.nodeCounter = 0;
        this.constants = {};
        this.options = options;
    }

    _generateNodeId(prefix) {
        return `${prefix}_${this.nodeCounter++}`;
    }

    _resolveId(tensor) {
        if (tensor instanceof TensorRef) return tensor.id;
        if (typeof tensor === 'string') return tensor;
        
        // Handle raw Numbers or BigInts as constants
        if (typeof tensor === 'number' || typeof tensor === 'bigint') {
            const id = `const_${this.nodeCounter++}`;
            this.constants[id] = BigInt(tensor);
            return id;
        }
        
        // Handle contiguous arrays of BigInts as a single constant tensor
        if (Array.isArray(tensor)) {
            const id = `const_tensor_${this.nodeCounter++}`;
            this.constants[id] = tensor.map(t => BigInt(t));
            return id;
        }
        throw new Error(`Invalid tensor input: ${typeof tensor}. Expected TensorRef, String, Number, or BigInt.`);
    }

    optimize(targetIds, options = {}) {
        if (!options.treeShake) return this;
        
        const requiredNodeIds = new Set();
        const requiredConstants = new Set();
        
        const getNodeByOutput = (outId) => {
            return this.nodes.find(n => {
                if (Array.isArray(n.outputs)) return n.outputs.includes(outId);
                if (typeof n.outputs === 'string') return n.outputs === outId;
                if (typeof n.outputs === 'object') return Object.values(n.outputs).includes(outId);
                return false;
            });
        };

        const trace = (targetId) => {
            if (this.constants[targetId]) {
                requiredConstants.add(targetId);
                return;
            }
            const node = getNodeByOutput(targetId);
            if (node) {
                if (requiredNodeIds.has(node.id)) return;
                requiredNodeIds.add(node.id);
                const inputs = Array.isArray(node.inputs) ? node.inputs : Object.values(node.inputs || {});
                for (const inputId of inputs) {
                    trace(inputId);
                }
            }
        };

        for (const targetId of targetIds) {
            trace(targetId);
        }

        const optimizedGraph = new NumerakGraph(this.options);
        optimizedGraph.nodes = this.nodes.filter(n => requiredNodeIds.has(n.id));
        
        for (const [k, v] of Object.entries(this.constants)) {
            if (requiredConstants.has(k)) {
                optimizedGraph.constants[k] = v;
            }
        }
        
        optimizedGraph.nodeCounter = this.nodeCounter;
        return optimizedGraph;
    }

    add(tensorA, tensorB) {
        const nodeId = this._generateNodeId('add');
        const idA = this._resolveId(tensorA);
        const idB = this._resolveId(tensorB);
        this.nodes.push({ id: nodeId, process: 'MWNAddProcess', inputs: [idA, idB], outputs: `${nodeId}_out` });
        return new TensorRef(`${nodeId}_out`);
    }

    mul(tensorA, tensorB) {
        const nodeId = this._generateNodeId('mul');
        const idA = this._resolveId(tensorA);
        const idB = this._resolveId(tensorB);
        this.nodes.push({ id: nodeId, process: 'MWNMultiplyProcess', inputs: [idA, idB], outputs: `${nodeId}_out` });
        return new TensorRef(`${nodeId}_out`);
    }

    fpRound(tensorA) {
        const nodeId = this._generateNodeId('fpRound');
        const idA = this._resolveId(tensorA);
        this.nodes.push({ id: nodeId, process: 'MWNFPRoundProcess', inputs: [idA], outputs: `${nodeId}_out` });
        return new TensorRef(`${nodeId}_out`);
    }

    fpCeil(tensorA) {
        const nodeId = this._generateNodeId('fpCeil');
        const idA = this._resolveId(tensorA);
        this.nodes.push({ id: nodeId, process: 'MWNFPCeilProcess', inputs: [idA], outputs: `${nodeId}_out` });
        return new TensorRef(`${nodeId}_out`);
    }

    exp(base, exponent) {
        const nodeId = this._generateNodeId('exp');
        const idA = this._resolveId(base);
        const idB = this._resolveId(exponent);
        this.nodes.push({ id: nodeId, process: 'MWNExpProcess', inputs: [idA, idB], outputs: `${nodeId}_out` });
        return new TensorRef(`${nodeId}_out`);
    }

    matMul(tensorA, tensorB, rowsA, colsA_rowsB, colsB) {
        const nodeId = this._generateNodeId('matMul');
        const idA = this._resolveId(tensorA);
        const idB = this._resolveId(tensorB);
        this.nodes.push({ 
            id: nodeId, 
            process: 'MWNMatMulProcess', 
            inputs: [idA, idB], 
            outputs: `${nodeId}_out`,
            params: { rowsA, colsA_rowsB, colsB }
        });
        return new TensorRef(`${nodeId}_out`);
    }

    matrixAddScalar(tensorMatrix, tensorScalar, size) {
        const nodeId = this._generateNodeId('matrixAddScalar');
        const idA = this._resolveId(tensorMatrix);
        const idB = this._resolveId(tensorScalar);
        this.nodes.push({ 
            id: nodeId, 
            process: 'MWNMatrixAddScalarProcess', 
            inputs: [idA, idB], 
            outputs: `${nodeId}_out`,
            params: { matrix_size: size, size: size } // Pass size for GraphCompiler and matrix_size for WGSL
        });
        return new TensorRef(`${nodeId}_out`);
    }

    fpMultiply(tensorA, tensorB) {
        const nodeId = this._generateNodeId('fpMultiply');
        const idA = this._resolveId(tensorA);
        const idB = this._resolveId(tensorB);
        this.nodes.push({ id: nodeId, process: 'MWNFPMultiplyProcess', inputs: [idA, idB], outputs: `${nodeId}_out` });
        return new TensorRef(`${nodeId}_out`);
    }

    fpDivide(tensorA, tensorB) {
        const nodeId = this._generateNodeId('fpDivide');
        const idA = this._resolveId(tensorA);
        const idB = this._resolveId(tensorB);
        this.nodes.push({ id: nodeId, process: 'MWNFPDivideProcess', inputs: [idA, idB], outputs: `${nodeId}_out` });
        return new TensorRef(`${nodeId}_out`);
    }

    fpExp2(tensorA, ln2Fp) {
        const nodeId = this._generateNodeId('fpExp2');
        const idA = this._resolveId(tensorA);
        const idB = this._resolveId(ln2Fp);
        this.nodes.push({ id: nodeId, process: 'MWNFPExp2Process', inputs: [idA, idB], outputs: `${nodeId}_out` });
        return new TensorRef(`${nodeId}_out`);
    }

    modMultiply(tensorA, tensorB, modulus) {
        const nodeId = this._generateNodeId('modMultiply');
        const idA = this._resolveId(tensorA);
        const idB = this._resolveId(tensorB);
        const idC = this._resolveId(modulus);
        this.nodes.push({ id: nodeId, process: 'MWNModMultiplyProcess', inputs: [idA, idB, idC], outputs: `${nodeId}_out` });
        return new TensorRef(`${nodeId}_out`);
    }

    modExp(base, exponent, modulus) {
        const nodeId = this._generateNodeId('modExp');
        const idA = this._resolveId(base);
        const idB = this._resolveId(exponent);
        const idC = this._resolveId(modulus);
        this.nodes.push({ id: nodeId, process: 'MWNModExpProcess', inputs: [idA, idB, idC], outputs: `${nodeId}_out` });
        return new TensorRef(`${nodeId}_out`);
    }

    fpDynamicExpScale(nVal, ratio, offset, ln2Fp) {
        const nodeId = this._generateNodeId('fpDynamicExpScale');
        const idA = this._resolveId(nVal);
        const idB = this._resolveId(ratio);
        const idC = this._resolveId(offset);
        const idD = this._resolveId(ln2Fp);
        this.nodes.push({ id: nodeId, process: 'MWNFPDynamicExpScaleProcess', inputs: [idA, idB, idC, idD], outputs: `${nodeId}_out` });
        return new TensorRef(`${nodeId}_out`);
    }

    // --- High-Level Orchestration Macros ---
    
    fpTaylorExp(x, terms = 15) {
        // e^x = 1 + x + x^2/2! + x^3/3! + ...
        // Requires AFP precision injected or defaults to 128-bit shift if not available via global
        const one_fp = 1n << 128n; // Assuming FP_BITS = 128
        let result = one_fp;
        let term = x;
        result = this.add(result, term);
        
        for (let i = 2; i <= terms; i++) {
            term = this.fpMultiply(term, x);
            const i_fp = BigInt(i) << 128n;
            term = this.fpDivide(term, i_fp);
            result = this.add(result, term);
        }
        return result;
    }

    fpTaylorExp2(x, terms = 15) {
        // 2^x = e^{x \ln(2)}
        const ln2_fp = 235865763225513294137944142764154484399n; // ln(2) * 2^128
        const x_ln2 = this.fpMultiply(x, ln2_fp);
        return this.fpTaylorExp(x_ln2, terms);
    }
    
    // Explicit macro to inject contiguous data structures
    tensor(array_of_bigints) {
        return new TensorRef(this._resolveId(array_of_bigints));
    }
    
    // Allows users to inject external data pointers (e.g. 'fuzz_a')
    input(external_id) {
        return new TensorRef(external_id);
    }
}

export class Numerak {
    static async compute(runtime, graph, dataInputs = {}, batchSize = 1) {
        const engineOptions = graph.options || { limbCount: 8, fpBits: 128 };
        const engine = new NumerakEngineV2(runtime, engineOptions);
        
        // --- SYNTACTIC SUGAR FOR CONSTANTS ---
        // Dynamically compile constants into engine-sized Uint32Arrays
        const finalInputs = { ...dataInputs };
        if (graph.constants) {
            for (const [id, value] of Object.entries(graph.constants)) {
                if (!finalInputs[id]) {
                    const limbCount = engine.compiler.options.limbCount;
                    if (Array.isArray(value)) {
                        const buffer = new Uint32Array(limbCount * value.length * batchSize);
                        for (let b = 0; b < batchSize; b++) {
                            for (let t = 0; t < value.length; t++) {
                                const val = value[t];
                                for (let i = 0; i < limbCount; i++) {
                                    buffer[(b * value.length * limbCount) + (t * limbCount) + i] = Number((val >> BigInt(i * 32)) & 0xFFFFFFFFn);
                                }
                            }
                        }
                        finalInputs[id] = buffer;
                    } else {
                        const buffer = new Uint32Array(limbCount * batchSize);
                        for (let b = 0; b < batchSize; b++) {
                            for (let i = 0; i < limbCount; i++) {
                                buffer[(b * limbCount) + i] = Number((value >> BigInt(i * 32)) & 0xFFFFFFFFn);
                            }
                        }
                        finalInputs[id] = buffer;
                    }
                }
            }
        }

        // Find the final output tensor ID (assuming it's the last node's output)
        const finalNode = graph.nodes[graph.nodes.length - 1];
        const finalOutputId = finalNode.outputs;
        
        return new Promise((resolve, reject) => {
            const jobId = engine.exec(graph.nodes, finalInputs, finalOutputId, batchSize);
            engine.on(jobId, (err, result) => {
                if (err) reject(err);
                else resolve(result);
            });
        });
    }
}

if (typeof window !== 'undefined') {
    window.NumerakGraph = NumerakGraph;
    window.Numerak = Numerak;
}
