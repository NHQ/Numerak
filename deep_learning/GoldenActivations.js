import { GoldenDorf } from '../engine/GoldenDorf.js';
import { GoldenAST } from '../engine/CalculusParser.js';

function isGoldenDorf(obj) {
    return obj && typeof obj === 'object' && Array.isArray(obj.nomials) && typeof obj.sign === 'number';
}

/**
 * Universal ReLU Activation.
 * Works on standard arrays of numbers, BigInts, or GoldenDorfs.
 */
export function ReLU(X) {
    if (!Array.isArray(X)) X = [X];
    
    let Y = [];
    for (let i = 0; i < X.length; i++) {
        let x = X[i];
        if (isGoldenDorf(x)) {
            if (x.sign === -1) {
                Y.push(new GoldenDorf([]));
            } else {
                Y.push(x);
            }
        } else if (typeof x === 'bigint') {
            Y.push(x < 0n ? 0n : x);
        } else {
            Y.push(x < 0 ? 0 : x);
        }
    }
    return Y;
}

/**
 * Universal Softmax Activation.
 * For arrays of numbers/BigInts, computes the raw sum.
 * For arrays of GoldenDorfs, computes exact Algebraic Zeckendorf Division, but returns an array of fractions.
 * Wait, in Attention, Softmax is usually: e^x_i / sum(e^x_j).
 * Our algebraic softmax avoids exponents: x_i / sum(x_j).
 * Since Zeckendorf division yields integers and remainders, we actually want a structurally preserved fraction.
 * To do this universally, we return an object { numerators: X, denominator: sum(X) } for GoldenDorfs,
 * so the attention mechanism can multiply V by numerators and divide once at the end.
 * For standard floats, it just returns the computed softmax fractions.
 */
export function AlgebraicSoftmax(X) {
    if (!Array.isArray(X) || X.length === 0) return X;
    
    let isDorf = isGoldenDorf(X[0]);
    let isBigInt = typeof X[0] === 'bigint';
    
    if (isDorf) {
        // Collect all roots to sum them
        let posRoots = [];
        let negRoots = [];
        
        for (let x of X) {
            if (x.sign === 1) posRoots.push(...x.getRoots());
            else negRoots.push(...x.getRoots());
        }
        
        let posD = new GoldenDorf(GoldenDorf.reduceZeckendorf(posRoots).map(r => {
            let a = new GoldenAST(); a.set(1, r); return a;
        }), 1);
        let negD = new GoldenDorf(GoldenDorf.reduceZeckendorf(negRoots).map(r => {
            let a = new GoldenAST(); a.set(1, r); return a;
        }), 1);
        
        let totalScore = posD.sub(negD);
        
        // Return structured fractional representation
        return {
            numerators: X,
            denominator: totalScore,
            isAlgebraicFraction: true
        };
    } else if (isBigInt) {
        let sum = 0n;
        for (let x of X) sum += x;
        // BigInt division loses precision, return structured fraction
        return {
            numerators: X,
            denominator: sum,
            isAlgebraicFraction: true
        };
    } else {
        // Standard float Softmax
        let max = Math.max(...X);
        let exps = X.map(x => Math.exp(x - max));
        let sum = exps.reduce((a, b) => a + b, 0);
        return exps.map(e => e / sum);
    }
}

/**
 * Universal Modulo Activation
 */
export function Modulo(X, modulus) {
    if (!Array.isArray(X)) X = [X];
    
    let isDorf = isGoldenDorf(X[0]);
    let isBigInt = typeof X[0] === 'bigint';
    
    let Y = [];
    if (isDorf) {
        let modAst = new GoldenAST();
        modAst.set(1, modulus); // modulus is treated as root index F_k
        let M = new GoldenDorf([modAst]);
        for (let x of X) {
            Y.push(x.zmod(M));
        }
    } else if (isBigInt) {
        let m = BigInt(modulus);
        for (let x of X) Y.push(x % m);
    } else {
        for (let x of X) Y.push(x % modulus);
    }
    return Y;
}
