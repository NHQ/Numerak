import { GoldenAST } from './CalculusParser.js';
import { GoldenDorf } from './GoldenDorf.js';

export class GeometricMath {
    /**
     * Creates an S-Curve geometrically by flattening the derivative (dx=0) for a given length
     * between two factored Dorf states.
     * @param {GoldenDorf} dorfX - The left side polynomial (low to high order usually)
     * @param {GoldenDorf} dorfY - The right side polynomial (high to low order usually)
     * @param {bigint} flatLength - The length of the dx=0 flat region
     */
    static createSCurve(dorfX, dorfY, flatLength) {
        let xSteps = dorfX.toSteps();
        let ySteps = dorfY.toSteps();
        
        let curve = [...xSteps];
        if (flatLength > 0n) {
            curve.push({ value: 0, repeats: flatLength });
        }
        curve.push(...ySteps);
        
        return GeometricMath.compressSteps(curve);
    }
    
    static compressSteps(steps) {
        let clean = [];
        for (let step of steps) {
            if (clean.length > 0 && clean[clean.length-1].value === step.value) {
                clean[clean.length-1].repeats += step.repeats;
            } else if (step.repeats > 0n) {
                clean.push({ value: step.value, repeats: step.repeats });
            }
        }
        return clean;
    }

    /**
     * Convolves a small kernel geometric array over a large data geometric array.
     * Both data and kernel are arrays of { value: Number(index), repeats: bigint }
     * The result of each window dot-product is a GoldenDorf (algebraic sum of indices).
     * Returns an array of GoldenDorfs (one for each stride).
     */
    static convolve(dataSteps, kernelSteps, stride = 1n) {
        let kFlat = [];
        for (let s of kernelSteps) {
            for (let i = 0n; i < s.repeats; i++) {
                kFlat.push(s.value);
            }
        }
        
        let kLen = BigInt(kFlat.length);
        if (kLen === 0n) return [];
        
        let resultDorfs = [];
        let totalDataLength = dataSteps.reduce((acc, s) => acc + s.repeats, 0n);
        let w = 0n;
        
        while (w <= totalDataLength - kLen) {
            let windowRoots = [];
            
            let tempW = w;
            let acc = 0n;
            let dIdx = 0;
            
            while(dIdx < dataSteps.length && acc + dataSteps[dIdx].repeats <= tempW) {
                acc += dataSteps[dIdx].repeats;
                dIdx++;
            }
            let dOff = tempW - acc;
            
            for (let i = 0; i < kLen; i++) {
                let dataVal = dataSteps[dIdx].value;
                let kernelVal = kFlat[i];
                
                if (dataVal !== 0 && kernelVal !== 0) {
                    let a = Math.max(Number(dataVal), Number(kernelVal));
                    let b = Math.min(Number(dataVal), Number(kernelVal));
                    let productRoots = GoldenDorf.mulIndices(a, b);
                    windowRoots.push(...productRoots);
                }
                
                dOff++;
                if (dOff >= dataSteps[dIdx].repeats) {
                    dIdx++;
                    dOff = 0n;
                }
            }
            
            let reducedRoots = GoldenDorf.reduceZeckendorf(windowRoots);
            let asts = reducedRoots.map(n => {
                let ast = new GoldenAST();
                ast.set(1, n);
                return ast;
            });
            resultDorfs.push(new GoldenDorf(asts));
            w += stride;
        }
        
        return resultDorfs;
    }
}
