import { GoldenDorf } from '../engine/GoldenDorf.js';
import { GoldenAST } from '../engine/CalculusParser.js';

export class GoldenLinear {
    /**
     * @param {number} numSegments - Resolution of the curve sequence
     * @param {number} initialWeight - Root index of the starting scalar weight (e.g., 3 -> F_3)
     * @param {boolean} useBias - Allow sub-X resolution via remainder bias B_i
     * @param {string} mode - 'lucas' (Lucas-shift gMul/gDiv) | 'zeckendorf' (classic div/mulUnreduced)
     */
    constructor(numSegments, initialWeight = 3, useBias = true, mode = 'lucas') {
        this.useBias = useBias;
        this.mode = mode;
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
        this.lastLosses = null;
    }
    
    /**
     * Executes the generative forward pass, mapping input magnitude to segment outputs:
     * Y_i = Phi_i * X + B_i
     */
    forward(X) {
        this.lastInput = X;
        this.lastOutputs = [];
        
        for (let i = 0; i < this.weights.length; i++) {
            let w = this.weights[i];
            let Y_w;
            if (w.getRoots().length === 0) {
                Y_w = new GoldenDorf([]);
            } else if (this.mode === 'lucas') {
                Y_w = X.lucasMultiply(w);
            } else {
                Y_w = X.mulUnreduced(w);
            }
            
            // Additive Bias
            if (this.useBias && this.biases[i].getRoots().length > 0) {
                let Y_i = Y_w.add(this.biases[i]);
                this.lastOutputs.push(Y_i);
            } else {
                this.lastOutputs.push(Y_w);
            }
        }
        
        return this.lastOutputs;
    }
    
    /**
     * Symbolic Zeckendorf / Lucas-Shift Division Backprop
     * Evaluates geometric error L_i = T_i - Y_i, and routes Quotient to Weight and Remainder to Bias.
     * Supports optional symbolic learning rate denominator lrDorf (F_k).
     */
    backward(targetSegments, lrDorf = null) {
        if (!this.lastInput || !this.lastOutputs) {
            throw new Error("Must call forward() before backward()");
        }
        
        let X = this.lastInput;
        let anyChanges = false;
        let totalLossRoots = 0;
        this.lastLosses = [];

        let lrValBig = 1n;
        if (lrDorf && lrDorf.getRoots().length > 0) {
            let v = lrDorf.getBigIntValue();
            if (v < 0n) v = -v;
            if (v > 1n) lrValBig = v;
        }
        
        for (let i = 0; i < this.weights.length; i++) {
            let T_i = targetSegments[i];
            let Y_i = this.lastOutputs[i];
            
            // 1. Calculate Exact Algebraic Error: L_i = T_i - Y_i
            let L_i = T_i.sub(Y_i);
            this.lastLosses.push(L_i);
            
            let numLossRoots = L_i.getRoots().length;
            totalLossRoots += numLossRoots;
            
            if (numLossRoots === 0) continue; // Perfect match
            
            let lossSign = L_i.sign;
            let absLoss = new GoldenDorf(L_i.nomials, 1);
            
            // 2. Exact Symbolic Division (Lucas-Shift or Classic Zeckendorf)
            let divResult = (this.mode === 'lucas')
                ? absLoss.lucasDivide(X)
                : absLoss.div(X);
            let gradW = divResult.quotient;
            let gradB = divResult.remainder;

            // Optional Symbolic Learning Rate Damping (Divide step by F_{lr})
            if (lrValBig > 1n) {
                if (gradW.getRoots().length > 0) {
                    let wVal = gradW.getBigIntValue();
                    let dampedW = wVal / lrValBig;
                    if (dampedW === 0n && wVal > 0n) dampedW = 1n; // Minimum 1-quantum step
                    gradW = GoldenDorf.fromBigInt(dampedW);
                }
                if (this.useBias && gradB.getRoots().length > 0) {
                    let bVal = gradB.getBigIntValue();
                    let dampedB = bVal / lrValBig;
                    if (dampedB === 0n && bVal > 0n) dampedB = 1n;
                    gradB = GoldenDorf.fromBigInt(dampedB);
                }
            }

            // If useBias is disabled and gradW is 0 (sub-carrier remainder only),
            // convergence has reached the carrier resolution limit.
            if (!this.useBias && gradW.getRoots().length === 0) {
                continue;
            }
            
            anyChanges = true;
            
            // 3. Update Weight
            if (gradW.getRoots().length > 0) {
                let newW = (lossSign === 1)
                    ? this.weights[i].add(gradW)
                    : this.weights[i].sub(gradW);
                
                if (newW.getRoots().length > 0) {
                    let reducedW = GoldenDorf.reduceZeckendorf(newW.getRoots());
                    newW = new GoldenDorf(reducedW.map(r => {
                        let a = new GoldenAST();
                        a.set(1, r);
                        return a;
                    }), newW.sign);
                } else {
                    newW = new GoldenDorf([]);
                }
                this.weights[i] = newW;
            }
            
            // 4. Update Bias
            if (this.useBias && gradB.getRoots().length > 0) {
                let newB = (lossSign === 1)
                    ? this.biases[i].add(gradB)
                    : this.biases[i].sub(gradB);
                
                if (newB.getRoots().length > 0) {
                    let reducedB = GoldenDorf.reduceZeckendorf(newB.getRoots());
                    newB = new GoldenDorf(reducedB.map(r => {
                        let a = new GoldenAST();
                        a.set(1, r);
                        return a;
                    }), newB.sign);
                } else {
                    newB = new GoldenDorf([]);
                }
                this.biases[i] = newB;
            }
        }
        
        // Recompute total remaining loss roots when bias is disabled and sub-carrier residuals remain
        if (!anyChanges) {
            totalLossRoots = 0;
        }
        
        return { anyChanges, totalLossRoots };
    }
}
