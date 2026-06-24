import { GoldenDorf } from '../engine/GoldenDorf.js';

export class LossAnalyzer {
    /**
     * Calculates the Structural Gradient and scaled correction.
     * In a Golden KAN: Y = X * Phi. 
     * dY/dPhi = X. 
     * Delta_Phi = (Target - Y) / X.
     * 
     * @param {GoldenDorf} target 
     * @param {GoldenDorf} output 
     * @param {GoldenDorf} input
     * @param {GoldenDorf} lrDorf - Symbolic Learning Rate (denominator)
     */
    static calculateGradient(target, output, input, lrDorf) {
        let loss = target.sub(output);
        
        if (loss.getRoots().length === 0) {
            return { loss, gradient: loss, correction: loss };
        }
        
        // Compute gradient via Symbolic Division
        // If loss is negative, we need to handle signed division or simply let subtraction handle it later.
        // For simplicity, we assume loss is positive, or we extract the sign.
        let lossSign = loss.sign;
        loss.sign = 1; // Temporarily make it positive for division
        
        let gradient = loss.div(input).quotient;
        gradient.sign = lossSign; // Restore sign
        loss.sign = lossSign;
        
        // Scale correction by Learning Rate: correction = gradient / LR
        let correction;
        if (lrDorf.getRoots().length > 0 && Math.max(...lrDorf.getRoots()) > 2) {
            correction = gradient.div(lrDorf).quotient;
            correction.sign = gradient.sign;
        } else {
            correction = gradient;
        }
        
        return { loss, gradient, correction };
    }
    
    /**
     * Mutates the edge shape grammar based on the loss frequency.
     * High frequency errors subduct (fracture) the lower branches to increase local resolution.
     * @param {GoldenDorf} edgeDorf
     * @param {GoldenDorf} lossDorf
     */
    static mutateEdgeShape(edgeDorf, lossDorf) {
        let lossRoots = lossDorf.getRoots();
        if (lossRoots.length === 0) return edgeDorf;
        
        let minLoss = Math.min(...lossRoots);
        
        // If the error contains high frequency components (roots < 10)
        if (minLoss < 10) {
            let smallestAst = null;
            let smallestRoot = Infinity;
            
            for (let ast of edgeDorf.nomials) {
                let rootN = ast.getImplicitN(1);
                if (rootN < smallestRoot) {
                    smallestRoot = rootN;
                    smallestAst = ast;
                }
            }
            
            if (smallestAst) {
                // Find a valid leaf to subduct
                let path = '';
                // Simple greedy descent to leftmost leaf
                while (smallestAst.getImplicitN(smallestAst.resolvePath(path + 'L')) !== null) {
                    if (smallestAst.get(smallestAst.resolvePath(path + 'L') * 2) === null) {
                        path += 'L';
                        break;
                    }
                    path += 'L';
                }
                smallestAst.subduct(path);
            }
        }
        return edgeDorf;
    }
}
