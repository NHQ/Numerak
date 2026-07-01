import { GoldenAST } from '../engine/CalculusParser.js';
import { GoldenDorf } from '../engine/GoldenDorf.js';

class ASTOptimizer {
    /**
     * Fractures the pure algebraic gradient polynomial into the Phi AST tree
     * by injecting roots at locations proportional to the spatial geometric error.
     */
    static fractureGradient(gradientDorf, currentPhi, spatialErrorVector) {
        let gradRoots = gradientDorf.getRoots();
        
        if (gradRoots.length === 0) {
            return currentPhi; // No correction needed
        }
        
        // If the gradient is negative (shrinking the curve), we must perform true 
        // algebraic Zeckendorf subtraction. This will collapse the Chained Factorials 
        // back into a Standard Dorf, which is necessary until the engine supports 
        // per-AST signed branches (Vectorized Nomials).
        if (gradientDorf.sign !== currentPhi.sign) {
            // Algebraic subtraction naturally fractures the polynomial via borrowing!
            return currentPhi.add(gradientDorf); 
        }

        // If positive, we can preserve the Chained Factorials and inject the gradient 
        // directly into the physical location where the curve failed!
        let newNomials = [...currentPhi.nomials];
        
        // Find the index of maximum spatial error
        let maxErrorIdx = 0;
        let maxErrorVal = 0;
        for (let i = 0; i < spatialErrorVector.length; i++) {
            if (Math.abs(spatialErrorVector[i]) > maxErrorVal) {
                maxErrorVal = Math.abs(spatialErrorVector[i]);
                maxErrorIdx = i;
            }
        }
        
        let numLeaves = currentPhi.toSequentialSteps().length;
        if (numLeaves > 0 && spatialErrorVector.length > 0) {
            let ratio = maxErrorIdx / spatialErrorVector.length;
            
            // Map the M-dimensional spatial error location to the N-dimensional AST array
            let spliceIdx = Math.floor(ratio * newNomials.length);
            
            // Splice the gradient ASTs at the precise geometric location!
            let gradAsts = gradRoots.map(r => {
                let ast = new GoldenAST();
                ast.set(1, r);
                return ast;
            });
            
            newNomials.splice(spliceIdx, 0, ...gradAsts);
        } else {
            for (let r of gradRoots) {
                let ast = new GoldenAST();
                ast.set(1, r);
                newNomials.push(ast);
            }
        }
        
        return new GoldenDorf(newNomials, currentPhi.sign);
    }
    
    /**
     * Anneals the geometric shape of the curve via a Zero-Sum AST Mutation.
     * When the algebraic error is 0, but the spatial error is high, this function
     * finds the index of maximum negative error (where Output > Target) and
     * fractures a leaf node (Fn -> Fn-1 + Fn-2) to push weight later into the curve.
     */
    static annealShape(currentPhi, spatialErrorVector) {
        let minErrorVal = 0;
        let minErrorIdx = -1;
        for (let i = 0; i < spatialErrorVector.length; i++) {
            if (spatialErrorVector[i] < minErrorVal) {
                minErrorVal = spatialErrorVector[i];
                minErrorIdx = i;
            }
        }
        
        if (minErrorIdx === -1) {
            return currentPhi; // No shape correction needed
        }
        
        let seq = currentPhi.toSequentialSteps();
        let numLeaves = seq.length;
        if (numLeaves === 0) return currentPhi;
        
        let ratio = minErrorIdx / spatialErrorVector.length;
        let targetLeafGlobalIdx = Math.floor(ratio * numLeaves);
        
        let targetN = seq[targetLeafGlobalIdx];
        if (targetN > 2) {
            // Zero-Sum Fracture! (Algebraically perfectly neutral)
            seq.splice(targetLeafGlobalIdx, 1, targetN - 1, targetN - 2);
        } else if (targetN === 2) {
            seq.splice(targetLeafGlobalIdx, 1, 1, 1);
        }
        
        let asts = seq.map(n => {
            let ast = new GoldenAST();
            ast.set(1, n);
            return ast;
        });
        
        return new GoldenDorf(asts, currentPhi.sign);
    }
}

export { ASTOptimizer };
