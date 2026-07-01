import { GoldenDorf } from '../engine/GoldenDorf.js';
import { GoldenAST } from '../engine/CalculusParser.js';

export class MixedDomainAnalyzer {
    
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
        const LOG_PHI = Math.log(PHI);
        const LOG_PHI_SQRT5 = Math.log(Math.sqrt(5)) / LOG_PHI;
        
        let fullCurve = [0, ...curveGlog];
        
        for (let i = 1; i < fullCurve.length; i++) {
            let yA = fullCurve[i-1];
            let yB = fullCurve[i];
            
            let diffY = yB - yA;
            if (diffY <= 0) {
                segments.push(new GoldenDorf([]));
                continue; 
            }
            
            let term = Math.pow(PHI, diffY) - 1;
            if (term <= 0) {
                segments.push(new GoldenDorf([]));
                continue;
            }
            
            let n_float = yA + (Math.log(term) / LOG_PHI) + LOG_PHI_SQRT5;
            let n = Math.round(n_float);
            if (n < 2) n = 2; // Zeckendorf minimum
            
            let ast = new GoldenAST();
            ast.set(1, n);
            segments.push(new GoldenDorf([ast]));
        }
        
        return segments;
    }
    
    /**
     * Evaluates an array of output segment Dorfs into a cumulative Glog curve.
     * Operates purely in log space to prevent Astrolarge overflow!
     */
    static evaluateSegmentsToGlogCurve(segments) {
        let curve = [];
        let currentGlog = -Infinity; // log_phi(0) = -Infinity
        
        const PHI = 1.61803398875;
        const LOG_PHI = Math.log(PHI);
        const LOG_PHI_SQRT5 = Math.log(Math.sqrt(5)) / LOG_PHI;
        
        for (let i = 0; i < segments.length; i++) {
            let segmentDorf = segments[i];
            let roots = segmentDorf.getRoots();
            
            if (roots.length === 0) {
                curve.push(currentGlog === -Infinity ? 0 : currentGlog);
                continue;
            }
            
            // Extract the Glog magnitude of this discrete segment Dorf
            let maxRoot = Math.max(...roots);
            let rawSumScaled = 0;
            for (let r of roots) {
                rawSumScaled += Math.pow(PHI, r - maxRoot);
            }
            
            let vGlog = maxRoot + (Math.log(rawSumScaled) / LOG_PHI) - LOG_PHI_SQRT5;
            
            // Add segment to running total using log-space addition:
            // log(A + B) = max(logA, logB) + log(1 + phi^-|logA - logB|)
            if (currentGlog === -Infinity) {
                currentGlog = vGlog;
            } else {
                let maxG = Math.max(currentGlog, vGlog);
                let diff = -Math.abs(currentGlog - vGlog);
                currentGlog = maxG + (Math.log(1 + Math.pow(PHI, diff)) / LOG_PHI);
            }
            
            curve.push(currentGlog < 0 ? 0 : currentGlog);
        }
        
        return curve;
    }
}
