import { GoldenDorf } from '../engine/GoldenDorf.js';
import { GoldenAST } from '../engine/CalculusParser.js';

export class GoldenLinear {
    /**
     * @param {number} numSegments - Resolution of the curve sequence
     * @param {number} initialWeight - Root index of the starting scalar weight (e.g., 3 -> F_3)
     * @param {boolean} useBias - Allow sub-X resolution
     */
    constructor(numSegments, initialWeight = 3, useBias = true) {
        this.useBias = useBias;
        this.weights = [];
        this.biases = [];
        
        for (let i = 0; i < numSegments; i++) {
            // Initialize Multiplier (must be >= F_2)
            let wAst = new GoldenAST();
            wAst.set(1, initialWeight);
            this.weights.push(new GoldenDorf([wAst]));
            
            // Initialize Bias (can be 0)
            this.biases.push(new GoldenDorf([]));
        }
        
        this.lastInput = null;
        this.lastOutputs = null;
    }
    
    /**
     * Executes the generative forward pass, mapping input magnitude to segment outputs.
     */
    forward(X) {
        this.lastInput = X;
        this.lastOutputs = [];
        
        for (let i = 0; i < this.weights.length; i++) {
            // Multiplicative Edge
            let Y_w = X.mulUnreduced(this.weights[i]);
            
            // Additive Bias
            if (this.useBias) {
                let Y_i = Y_w.add(this.biases[i]);
                this.lastOutputs.push(Y_i);
            } else {
                this.lastOutputs.push(Y_w);
            }
        }
        
        return this.lastOutputs;
    }
    
    /**
     * Symbolic Zeckendorf Division Backprop
     * Evaluates geometric error, and routes Quotient to the Weight and Remainder to the Bias.
     */
    backward(targetSegments) {
        if (!this.lastInput || !this.lastOutputs) {
            throw new Error("Must call forward() before backward()");
        }
        
        let X = this.lastInput;
        let anyChanges = false;
        let totalLossRoots = 0;
        
        for (let i = 0; i < this.weights.length; i++) {
            let T_i = targetSegments[i];
            let Y_i = this.lastOutputs[i];
            
            // 1. Calculate Absolute Error
            let L_i = T_i.sub(Y_i);
            
            let numLossRoots = L_i.getRoots().length;
            totalLossRoots += numLossRoots;
            
            if (numLossRoots === 0) continue; // Perfect match
            
            anyChanges = true;
            let lossSign = L_i.sign;
            L_i.sign = 1; // Treat magnitude as positive for division
            
            // 2. Exact Zeckendorf Division!
            let divResult = L_i.div(X);
            let gradW = divResult.quotient;
            let gradB = divResult.remainder;
            
            // 3. Update Weight
            let newW;
            if (lossSign === 1) newW = this.weights[i].add(gradW);
            else newW = this.weights[i].sub(gradW);
            
            // Prevent negative roots, but ALLOW Weight to evaluate to 0 or negative
            if (newW.getRoots().length > 0) {
                let reducedW = GoldenDorf.reduceZeckendorf(newW.getRoots());
                newW = new GoldenDorf(reducedW.map(r => {
                    let a = new GoldenAST();
                    a.set(1, r);
                    return a;
                }), newW.sign);
            } else {
                newW = new GoldenDorf([]); // Weight perfectly learns to be 0!
            }
            this.weights[i] = newW;
            
            // 4. Update Bias
            if (this.useBias) {
                let newB;
                if (lossSign === 1) newB = this.biases[i].add(gradB);
                else newB = this.biases[i].sub(gradB);
                
                if (newB.getRoots().length > 0) {
                    let reducedB = GoldenDorf.reduceZeckendorf(newB.getRoots());
                    newB = new GoldenDorf(reducedB.map(r => {
                        let a = new GoldenAST();
                        a.set(1, r);
                        return a;
                    }), newB.sign);
                } else {
                    newB = new GoldenDorf([]); // Bias can be 0
                }
                this.biases[i] = newB;
            }
        }
        
        return { anyChanges, totalLossRoots };
    }
}
