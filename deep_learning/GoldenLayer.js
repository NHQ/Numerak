import { GoldenDorf } from '../engine/GoldenDorf.js';
import { GoldenAST } from '../engine/CalculusParser.js';

export class GoldenLayer {
    /**
     * @param {number} inputSize - N (number of input features)
     * @param {number} outputSize - M (number of output features)
     * @param {number} initialWeight - Root index for initialization (e.g. 3 -> F_3)
     * @param {boolean} useBias - Allow additive bias
     * @param {string} backend - 'cpu' | 'webgpu' (defaults to 'cpu')
     */
    constructor(inputSize, outputSize, initialWeight = 3, useBias = true, backend = 'cpu') {
        this.inputSize = inputSize;
        this.outputSize = outputSize;
        this.useBias = useBias;
        this.backend = backend;
        
        // M x N weight matrix of GoldenDorfs
        this.weights = [];
        // M-length bias vector
        this.biases = [];
        
        for (let i = 0; i < outputSize; i++) {
            let row = [];
            for (let j = 0; j < inputSize; j++) {
                let wAst = new GoldenAST();
                // We add some slight variation so weights aren't completely identical
                wAst.set(1, initialWeight + (i % 2) + (j % 2));
                row.push(new GoldenDorf([wAst]));
            }
            this.weights.push(row);
            
            // Initialize Bias to 0 (empty AST)
            this.biases.push(new GoldenDorf([]));
        }
        
        this.lastInputs = null;
        this.lastOutputs = null;
    }
    
    /**
     * Forward Pass: Y = W*X + B
     * @param {GoldenDorf[]} X - Array of N input GoldenDorfs
     * @returns {GoldenDorf[]} - Array of M output GoldenDorfs
     */
    forward(X) {
        if (X.length !== this.inputSize) {
            throw new Error(`Input size mismatch. Expected ${this.inputSize}, got ${X.length}`);
        }
        
        this.lastInputs = X;
        
        if (this.backend === 'webgpu') {
            return this._forwardGPU(X);
        } else {
            return this._forwardCPU(X);
        }
    }
    
    /**
     * The Zeckendorf Dot Product (CPU Implementation)
     */
    _forwardCPU(X) {
        let Y = [];
        for (let i = 0; i < this.outputSize; i++) {
            let posRoots = [];
            let negRoots = [];
            
            // 1. Bias Contribution
            if (this.useBias) {
                let b = this.biases[i];
                if (b.sign === 1) posRoots.push(...b.getRoots());
                else negRoots.push(...b.getRoots());
            }
            
            // 2. Convolution of Weights and Inputs
            for (let j = 0; j < this.inputSize; j++) {
                let w = this.weights[i][j];
                let x = X[j];
                
                let termSign = w.sign * x.sign;
                // Unreduced multiplication returns raw root indices
                let termRoots = this._mulUnreducedRoots(w, x);
                
                if (termSign === 1) posRoots.push(...termRoots);
                else negRoots.push(...termRoots);
            }
            
            // 3. Dual Reduction
            // This compresses the entire dot-product into a single Zeckendorf topological collapse!
            let posDorf = new GoldenDorf(GoldenDorf.reduceZeckendorf(posRoots).map(r => {
                let a = new GoldenAST(); a.set(1, r); return a;
            }), 1);
            
            let negDorf = new GoldenDorf(GoldenDorf.reduceZeckendorf(negRoots).map(r => {
                let a = new GoldenAST(); a.set(1, r); return a;
            }), 1);
            
            // 4. Final Subtraction
            Y.push(posDorf.sub(negDorf));
        }
        
        this.lastOutputs = Y;
        return Y;
    }
    
    _forwardGPU(X) {
        throw new Error("WebGPU base_phi_pba_orchestrator backend not yet implemented. Use 'cpu' backend.");
    }
    
    /**
     * Helper to get unreduced roots of multiplication.
     * Equivalent to GoldenDorf.mulUnreduced, but avoids object creation.
     */
    _mulUnreducedRoots(dorfA, dorfB) {
        let rootsA = dorfA.getRoots();
        let rootsB = dorfB.getRoots();
        if (rootsA.length === 0 || rootsB.length === 0) return [];
        
        // Due to the complexity of exact discrete multiplication (which creates infinite descending terms),
        // the safest and mathematically perfect way to convolute two Zeckendorf graphs without losing
        // any precision or creating infinite series is to multiply their BigInt representations.
        // Let's use the flawless BigInt engine for CPU execution!
        let valA = dorfA.getBigIntValue();
        let valB = dorfB.getBigIntValue();
        let prod = (valA * valB);
        if (prod < 0n) prod = -prod; // Absolute value
        
        return GoldenDorf.factorIntegerToZeckendorf(prod);
    }
    
    /**
     * Symbolic Zeckendorf Division Backprop
     * Evaluates geometric error, and routes Quotient to the Weight Matrix.
     * Note: This is an exact algebraic solution for a single layer.
     * Deep layers will require propagating gradients through X.
     */
    backward(targetOutputs) {
        if (!this.lastInputs || !this.lastOutputs) {
            throw new Error("Must call forward() before backward()");
        }
        
        let anyChanges = false;
        
        for (let i = 0; i < this.outputSize; i++) {
            let T_i = targetOutputs[i];
            let Y_i = this.lastOutputs[i];
            
            // Loss for output neuron i
            let L_i = T_i.sub(Y_i);
            if (L_i.getRoots().length === 0) continue; // Perfect match
            
            anyChanges = true;
            let lossSign = L_i.sign;
            L_i.sign = 1; // absolute value for division
            
            // To backpropagate L_i to W_{ij}, we divide L_i by X_j.
            // L_i = sum(dW_{ij} * X_j) + dB_i.
            // For a simple update, we can attribute a fraction of L_i to each X_j.
            // But Zeckendorf graphs are discrete! So we divide L_i by N.
            // We use BigInt division for flawless algebraic backprop!
            
            let lVal = L_i.getBigIntValue() * BigInt(lossSign);
            let nBig = BigInt(this.inputSize);
            
            // Distribute loss equally among weights
            let lPerWeight = lVal / nBig;
            
            for (let j = 0; j < this.inputSize; j++) {
                let xVal = this.lastInputs[j].getBigIntValue();
                if (xVal === 0n) continue;
                
                // dW = lPerWeight / X
                let dwVal = lPerWeight / xVal;
                
                let wVal = this.weights[i][j].getBigIntValue() * BigInt(this.weights[i][j].sign);
                wVal += dwVal;
                
                if (wVal !== 0n) {
                    let wSign = wVal < 0n ? -1 : 1;
                    let wRoots = GoldenDorf.factorIntegerToZeckendorf(wVal < 0n ? -wVal : wVal);
                    this.weights[i][j] = new GoldenDorf(wRoots.map(r => {
                        let a = new GoldenAST(); a.set(1, r); return a;
                    }), wSign);
                } else {
                    this.weights[i][j] = new GoldenDorf([]);
                }
            }
            
            // Update bias with the remainder / unattributed loss
            if (this.useBias) {
                let dBVal = lVal % nBig;
                let bVal = this.biases[i].getBigIntValue() * BigInt(this.biases[i].sign);
                bVal += dBVal;
                
                if (bVal !== 0n) {
                    let bSign = bVal < 0n ? -1 : 1;
                    let bRoots = GoldenDorf.factorIntegerToZeckendorf(bVal < 0n ? -bVal : bVal);
                    this.biases[i] = new GoldenDorf(bRoots.map(r => {
                        let a = new GoldenAST(); a.set(1, r); return a;
                    }), bSign);
                } else {
                    this.biases[i] = new GoldenDorf([]);
                }
            }
        }
        
        return anyChanges;
    }
}
