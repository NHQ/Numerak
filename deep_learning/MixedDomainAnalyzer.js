import { GoldenDorf } from '../engine/GoldenDorf.js';
import { GoldenAST } from '../engine/CalculusParser.js';

export class MixedDomainAnalyzer {
    /**
     * Quantizes a continuous floating-point array into signed canonical GoldenDorf objects.
     * @param {number[]} floatArray - Input continuous samples
     * @param {number} scaleFactor - Quantization amplitude multiplier
     * @returns {GoldenDorf[]}
     */
    static analogToGolden(floatArray, scaleFactor = 1) {
        return floatArray.map(v => {
            const scaled = Math.round(v * scaleFactor);
            if (scaled === 0) return new GoldenDorf([]);
            const sign = scaled < 0 ? -1 : 1;
            const absVal = BigInt(Math.abs(scaled));
            const roots = GoldenDorf.factorIntegerToZeckendorf(absVal);
            const nomials = roots.map(r => {
                const ast = new GoldenAST();
                ast.set(1, r);
                return ast;
            });
            return new GoldenDorf(nomials, sign);
        });
    }

    /**
     * Reconstructs continuous floating-point values from an array of GoldenDorfs.
     * @param {GoldenDorf[]} dorfArray - Array of GoldenDorf segments
     * @param {number} scaleFactor - Normalization divisor (default 1)
     * @returns {number[]}
     */
    static goldenToAnalog(dorfArray, scaleFactor = 1) {
        return dorfArray.map(d => {
            if (!d || d.getRoots().length === 0) return 0;
            // getBigIntValue() already incorporates d.sign
            return Number(d.getBigIntValue()) / scaleFactor;
        });
    }

    /**
     * Aggregates the frequency of every Fibonacci root index F_k across an array of GoldenDorfs.
     * @param {GoldenDorf[]} dorfArray - Array of GoldenDorfs
     * @returns {Object<number, number>}
     */
    static extractSpectralDensity(dorfArray) {
        const density = {};
        if (!dorfArray) return density;
        for (const d of dorfArray) {
            if (!d) continue;
            for (const r of d.getRoots()) {
                density[r] = (density[r] || 0) + 1;
            }
        }
        return density;
    }

    /**
     * Generates a scaled Geometric Tanh Target curve entirely in Glog space.
     * Evaluates Math.tanh from -2.5 to +2.5, normalized to [0, 1].
     * Returns an array of Glog coordinates: log_phi(y).
     * @param {number} ordinalAmplitude - The G-Ordinal Basis (e.g. 30 means F_30).
     */
    static generateGeometricTanhGlog(numSteps, frequency, ordinalAmplitude) {
        let curveGlog = [];
        
        let tMin = Math.tanh(-2.5 * frequency);
        let tMax = Math.tanh(2.5 * frequency);
        
        for (let i = 0; i < numSteps; i++) {
            let x = ((i / (numSteps - 1)) * 5.0 - 2.5) * frequency;
            let t = Math.tanh(x);
            let shape = (t - tMin) / (tMax - tMin);
            
            let glogY = shape * ordinalAmplitude;
            curveGlog.push(glogY);
        }
        return curveGlog;
    }

    /**
     * Generates a Sine Wave Target curve entirely in Glog space.
     * Evaluates Math.sin from 0 to pi, normalized to [0, 1].
     * @param {number} ordinalAmplitude - The G-Ordinal Basis.
     */
    static generateSineWaveGlog(numSteps, frequency, ordinalAmplitude) {
        let curveGlog = [];
        
        for (let i = 0; i < numSteps; i++) {
            let x = (i / (numSteps - 1)) * Math.PI * frequency;
            let shape = Math.sin(x);
            
            let glogY = shape * ordinalAmplitude;
            curveGlog.push(glogY);
        }
        return curveGlog;
    }

    /**
     * Generates a random polynomial sequence of segments (ascending and descending).
     */
    static generateRandomPolynomialSegments(numSteps) {
        let segments = [];
        let currentN = 5; 
        for (let i = 0; i < numSteps; i++) {
            // Ascending and descending factorization
            let step = Math.floor(Math.random() * 5) - 2; // -2 to +2
            currentN += step;
            if (currentN < 2) currentN = 2; // Keep it valid
            
            let ast = new GoldenAST();
            ast.set(1, currentN);
            segments.push(new GoldenDorf([ast]));
        }
        return segments;
    }

    /**
     * Converts a Glog curve into an array of discrete Target Segment Dorfs.
     */
    static generateTargetSegmentsFromGlog(curveGlog) {
        let segments = [];
        const PHI = 1.61803398875;
        
        let fullCurve = [0, ...curveGlog];
        
        // Target Curve natively exists as a monotonically generated smooth integer sequence
        let prevLinear = 1n; // Glog 0 is linear 1
        
        for (let i = 1; i < fullCurve.length; i++) {
            let targetY = fullCurve[i];
            
            // To prevent large amplitudes from exceeding standard precision, we use BigInt
            // Note: max targetY is usually ~50. Phi^50 is well within standard limits.
            let linearFloat = targetY === -Infinity ? 0 : Math.pow(PHI, targetY);
            let currLinear = BigInt(Math.round(linearFloat));
            
            let diff = currLinear - prevLinear;
            
            if (diff === 0n) {
                segments.push(new GoldenDorf([]));
            } else {
                let sign = diff < 0n ? -1 : 1;
                let absDiff = diff < 0n ? -diff : diff;
                
                let roots = GoldenDorf.factorIntegerToZeckendorf(absDiff);
                let asts = roots.map(r => {
                    let ast = new GoldenAST();
                    ast.set(1, r);
                    return ast;
                });
                
                let dorf = new GoldenDorf(asts, sign);
                segments.push(dorf);
            }
            
            prevLinear = currLinear;
        }
        
        return segments;
    }
    
    /**
     * Evaluates an array of output segment Dorfs into a cumulative Glog curve.
     * Operates using exact BigInt math to prevent limit cycles and floating-point drift!
     */
    static evaluateSegmentsToGlogCurve(segments) {
        let curve = [];
        let currentLinear = 1n; // Starts at 1 linearly (Glog 0)
        
        const PHI = 1.61803398875;
        const LOG_PHI = Math.log(PHI);
        
        for (let i = 0; i < segments.length; i++) {
            let segmentDorf = segments[i];
            
            // Extract the exact BigInt integer value of this discrete segment Dorf
            let segVal = segmentDorf.getBigIntValue();
            
            currentLinear += segVal;
            
            if (currentLinear <= 0n) {
                curve.push(0); // Clamps mathematically true negative values
            } else {
                // Convert BigInt to Glog: log_phi(currentLinear)
                // Javascript Number() effortlessly handles converting BigInts up to 10^308
                // into IEEE floats, preserving the magnitude flawlessly for the Math.log!
                let linearFloat = Number(currentLinear);
                let glog = Math.log(linearFloat) / LOG_PHI;
                curve.push(glog < 0 ? 0 : glog);
            }
        }
        
        return curve;
    }
}
