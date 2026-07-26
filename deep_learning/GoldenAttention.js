import { GoldenLayer } from './GoldenLayer.js';
import { GoldenDorf } from '../engine/GoldenDorf.js';
import { GoldenAST } from '../engine/CalculusParser.js';
import { ReLU, AlgebraicSoftmax } from './GoldenActivations.js';

export class GoldenSelfAttention {
    /**
     * @param {number} embedSize - D (dimension of token embedding)
     * @param {number} headSize - Dimension of Q, K, V
     * @param {string} backend - 'cpu' | 'webgpu'
     */
    constructor(embedSize, headSize, backend = 'cpu') {
        this.embedSize = embedSize;
        this.headSize = headSize;
        
        // Query, Key, Value projections
        this.wq = new GoldenLayer(embedSize, headSize, 4, false, backend);
        this.wk = new GoldenLayer(embedSize, headSize, 4, false, backend);
        this.wv = new GoldenLayer(embedSize, headSize, 4, false, backend);
    }
    
    /**
     * Forward pass for a sequence of tokens.
     * @param {GoldenDorf[][]} X_seq - Array of length L. Each element is an array of D GoldenDorfs.
     * @returns {GoldenDorf[][]} - Array of length L. Each element is an array of headSize GoldenDorfs.
     */
    forward(X_seq) {
        let L = X_seq.length;
        
        // 1. Generate Q, K, V for all tokens
        let Q = [];
        let K = [];
        let V = [];
        
        for (let i = 0; i < L; i++) {
            Q.push(this.wq.forward(X_seq[i]));
            K.push(this.wk.forward(X_seq[i]));
            V.push(this.wv.forward(X_seq[i]));
        }
        
        // 2. Compute Attention Scores and Output
        let Outputs = [];
        
        for (let i = 0; i < L; i++) {
            let q_i = Q[i]; // Array of headSize Dorfs
            
            let rawScores = [];
            
            // a) Compute Raw Scores = Q_i dot K_j
            for (let j = 0; j < L; j++) {
                let k_j = K[j];
                
                let scorePosRoots = [];
                let scoreNegRoots = [];
                
                for (let d = 0; d < this.headSize; d++) {
                    let termRoots = this._mulUnreducedRoots(q_i[d], k_j[d]);
                    let termSign = q_i[d].sign * k_j[d].sign;
                    if (termSign === 1) scorePosRoots.push(...termRoots);
                    else scoreNegRoots.push(...termRoots);
                }
                
                let posD = new GoldenDorf(GoldenDorf.reduceZeckendorf(scorePosRoots).map(r => this._createAst(r)), 1);
                let negD = new GoldenDorf(GoldenDorf.reduceZeckendorf(scoreNegRoots).map(r => this._createAst(r)), 1);
                let score_ij = posD.sub(negD);
                
                rawScores.push(score_ij);
            }
            
            // Apply universal ReLU masking (clamping negative scores to 0)
            let maskedScores = ReLU(rawScores);
            
            // Apply universal Algebraic Softmax
            let softmaxRes = AlgebraicSoftmax(maskedScores);
            
            // b) Apply Attention to Values
            let out_i = [];
            
            if (!softmaxRes.isAlgebraicFraction) {
                // If it was standard floats (fallback), we would do standard mult
                throw new Error("Attention currently only strictly implemented for exact Algebraic Fractions");
            }
            
            let scores = softmaxRes.numerators;
            let totalScore = softmaxRes.denominator;
            
            for (let d = 0; d < this.headSize; d++) {
                let weightedSumPos = [];
                let weightedSumNeg = [];
                
                for (let j = 0; j < L; j++) {
                    let score_ij = scores[j];
                    let v_jd = V[j][d];
                    
                    if (score_ij.getRoots().length === 0) continue;
                    
                    let termRoots = this._mulUnreducedRoots(score_ij, v_jd);
                    let termSign = score_ij.sign * v_jd.sign;
                    
                    if (termSign === 1) weightedSumPos.push(...termRoots);
                    else weightedSumNeg.push(...termRoots);
                }
                
                let wPos = new GoldenDorf(GoldenDorf.reduceZeckendorf(weightedSumPos).map(r => this._createAst(r)), 1);
                let wNeg = new GoldenDorf(GoldenDorf.reduceZeckendorf(weightedSumNeg).map(r => this._createAst(r)), 1);
                let wSum = wPos.sub(wNeg);
                
                // Final Algebraic Zeckendorf Division using the Softmax Denominator!
                if (totalScore.getRoots().length === 0) {
                    out_i.push(new GoldenDorf([]));
                } else {
                    let divSign = wSum.sign;
                    wSum.sign = 1; // force positive for div loop
                    let tsSign = totalScore.sign;
                    totalScore.sign = 1;
                    
                    let divResult = wSum.div(totalScore);
                    let quotient = divResult.quotient;
                    
                    // Restore signs
                    wSum.sign = divSign;
                    totalScore.sign = tsSign;
                    quotient.sign = divSign * tsSign;
                    
                    out_i.push(quotient);
                }
            }
            
            Outputs.push(out_i);
        }
        
        return Outputs;
    }
    
    _mulUnreducedRoots(dorfA, dorfB) {
        let rootsA = dorfA.getRoots();
        let rootsB = dorfB.getRoots();
        if (rootsA.length === 0 || rootsB.length === 0) return [];
        
        let valA = dorfA.getBigIntValue();
        let valB = dorfB.getBigIntValue();
        let prod = (valA * valB);
        if (prod < 0n) prod = -prod; 
        
        return GoldenDorf.factorIntegerToZeckendorf(prod);
    }
    
    _createAst(r) {
        let a = new GoldenAST();
        a.set(1, r);
        return a;
    }
}
