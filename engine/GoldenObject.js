import { GoldenDorf } from './GoldenDorf.js';
import { CalculusParser } from './CalculusParser.js';
import { compressStepsToAST, recoverDorfFromASTPacket } from '../codec/GoldenRecursiveASTCodec.js';
import { gValuation, lcaTreeMetric, diffuseSubductive } from './GoldenSubductiveDiffusionAndPlanner.js';
import { applyLucasBitmask } from './LucasDyadicTowerAndSRM.js';

const STATE = {
    ALGEBRAIC: 'ALGEBRAIC', // Contains a GoldenDorf
    GEOMETRIC: 'GEOMETRIC', // Contains an RLE Steps Array
    DEFERRED: 'DEFERRED'    // Contains { op, left, right }
};

class GoldenObject {
    constructor(data, state = STATE.ALGEBRAIC) {
        this.data = data;
        this.state = state;
    }

    static fromMatrix(matrixStr) {
        let ast = CalculusParser.parseMatrix(matrixStr);
        let dorf = new GoldenDorf([ast]);
        return new GoldenObject(dorf, STATE.ALGEBRAIC);
    }

    static fromDorf(dorf) {
        return new GoldenObject(dorf, STATE.ALGEBRAIC);
    }

    // --- Graph Builders (Deferred Execution) ---
    // These methods NEVER collapse factorizations. They build an AST Manifold.
    
    add(other) {
        return new GoldenObject({ op: 'ADD', left: this, right: other }, STATE.DEFERRED);
    }
    
    sub(other) {
        return new GoldenObject({ op: 'SUB', left: this, right: other }, STATE.DEFERRED);
    }
    
    mul(other) {
        return new GoldenObject({ op: 'MUL', left: this, right: other }, STATE.DEFERRED);
    }
    
    lucasMultiply(other, base = 7) {
        return new GoldenObject({ op: 'LUCAS_MUL', left: this, right: other, base }, STATE.DEFERRED);
    }

    lucasMul(other, base = 7) {
        return this.lucasMultiply(other, base);
    }

    goldenMul(other, base = 7) {
        return this.lucasMultiply(other, base);
    }

    gMul(other, base = 7) {
        return this.lucasMultiply(other, base);
    }
    
    lucasDivide(other) {
        return new GoldenObject({ op: 'LUCAS_DIV', left: this, right: other }, STATE.DEFERRED);
    }

    lucasDiv(other) {
        return this.lucasDivide(other);
    }

    goldenDiv(other) {
        return this.lucasDivide(other);
    }

    gDiv(other) {
        return this.lucasDivide(other);
    }
    
    div(other) {
        return new GoldenObject({ op: 'DIV', left: this, right: other }, STATE.DEFERRED);
    }
    
    zmod(other) {
        return new GoldenObject({ op: 'ZMOD', left: this, right: other }, STATE.DEFERRED);
    }

    // --- Dynamic Casting (Evaluation Interpreters) ---

    /**
     * Recursively evaluates the graph using Zeckendorf Algebraic reduction.
     * This forces factorizations to collapse into raw roots.
     * @returns {GoldenDorf}
     */
    compressToAST(options = {}) {
        const steps = this.toGeometric();
        return compressStepsToAST(steps, options);
    }

    gValuation(k = 5) {
        const roots = this.toAlgebraic().getRoots();
        let acc = 0n;
        let fPrev = 1n;
        let fCur = 1n;
        const maxR = roots.length > 0 ? Math.max(...roots) : 0;
        const fibMap = new Map([[1, 1n], [2, 1n]]);
        for (let i = 3; i <= maxR; i++) {
            const fNext = fPrev + fCur;
            fPrev = fCur;
            fCur = fNext;
            fibMap.set(i, fCur);
        }
        for (const r of roots) acc += fibMap.get(r) || 0n;
        return gValuation(acc, k);
    }

    ultrametricDistance(other, k = 5) {
        const toBig = (obj) => {
            const roots = obj.toAlgebraic().getRoots();
            let fPrev = 1n, fCur = 1n;
            const maxR = roots.length > 0 ? Math.max(...roots) : 0;
            const fibMap = new Map([[1, 1n], [2, 1n]]);
            for (let i = 3; i <= maxR; i++) {
                const fNext = fPrev + fCur;
                fPrev = fCur;
                fCur = fNext;
                fibMap.set(i, fCur);
            }
            return roots.reduce((s, r) => s + (fibMap.get(r) || 0n), 0n);
        };
        return lcaTreeMetric(toBig(this), toBig(other), k);
    }

    diffuseSubductive(steps = 3, options = {}) {
        return diffuseSubductive(this.toAlgebraic(), steps, options);
    }

    lucasBitmask() {
        const roots = this.toAlgebraic().getRoots();
        const mask = roots.reduce((m, r) => m | (1n << BigInt(r)), 0n);
        return { mask, value: applyLucasBitmask(mask) };
    }

    toAlgebraic() {
        if (this.state === STATE.ALGEBRAIC) return this.data;
        if (this.state === STATE.GEOMETRIC) {
            return recoverDorfFromASTPacket(compressStepsToAST(this.data));
        }

        // It's DEFERRED. Traverse and evaluate!
        let l = this.data.left.toAlgebraic();
        let r = this.data.right.toAlgebraic();

        switch (this.data.op) {
            case 'ADD': return l.add(r);
            case 'SUB': return l.sub(r);
            case 'MUL': return l.mul(r);
            case 'LUCAS_MUL': return l.lucasMultiply(r, this.data.base || 7);
            case 'LUCAS_DIV': return l.lucasDivide(r).quotient;
            case 'DIV': return l.div(r).quotient;
            case 'ZMOD': return l.zmod(r);
            default: throw new Error(`Unknown operator ${this.data.op}`);
        }
    }

    /**
     * Recursively evaluates the graph Geometrically into step waveforms.
     * Preserves factorizations as long as possible by evaluating in Step Space.
     * @returns {Array} Run-Length Encoded Steps
     */
    toGeometric() {
        if (this.state === STATE.GEOMETRIC) return this.data;
        if (this.state === STATE.ALGEBRAIC) return this.data.toSteps();

        // It's DEFERRED. Evaluate dynamically.
        let lSteps = this.data.left.toGeometric();
        let rSteps = this.data.right.toGeometric();

        if (this.data.op === 'ADD') {
            // Pure geometric waveform addition
            return GoldenDorf.mergeSteps(lSteps, rSteps);
        }

        // For operations that don't have pure geometric combinators yet (like convolution),
        // we must fallback to algebraic evaluation first, then unroll.
        let algebraicFallback = this.toAlgebraic();
        return algebraicFallback.toSteps();
    }

    /**
     * Computes Pisano Modulo via the GPU MathAPI.
     * Computes (this % other) by applying the distributive property over the polynomial roots.
     * Returns the raw BigInt result of the modulo operation.
     * @param {MathAPI} api 
     * @param {GoldenObject} other 
     */
    async computeGmod(api, other) {
        let lDorf = this.toAlgebraic();
        let rDorf = other.toAlgebraic();
        
        let m = BigInt(Math.max(...rDorf.getRoots()));
        
        let totalMod = 0n;
        // fib() returns a FPTensor which we extract
        let fibM = await api.fib(api.int(m)).compute().then(r => api._extractBigInt(r, true));
        
        if (fibM <= 1n) return 0n; // F_1 = F_2 = 1. mod 1 is always 0.

        for (let n of lDorf.getRoots()) {
            let res = await api.gmod(BigInt(n), m);
            totalMod = (totalMod + BigInt(res)) % fibM;
        }
        
        return totalMod;
    }
}

export { GoldenObject, STATE };
