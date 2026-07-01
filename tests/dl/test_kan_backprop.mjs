import { GoldenKANLayer } from '../../deep_learning/GoldenKANLayer.js';
import { LossAnalyzer } from '../../deep_learning/LossAnalyzer.js';
import { CalculusParser } from '../../engine/CalculusParser.js';
import { GoldenDorf } from '../../engine/GoldenDorf.js';

async function runTraining() {
    console.log("=== Golden KAN Structural Backpropagation ===");
    
    // Initialize KAN with 1 input and 1 output
    let kan = new GoldenKANLayer(1, 1);
    
    // Initialize edge shape Phi = F_3 (Value 2)
    kan.edges[0][0] = new GoldenDorf([CalculusParser.parseMatrix('3')]); 
    
    console.log(`Initial Edge Phi: F_${kan.edges[0][0].getRoots().join('+F_')}`);
    
    // Input X = F_8
    let X = new GoldenDorf([CalculusParser.parseMatrix('8')]);
    
    // Target T = F_12
    let T = new GoldenDorf([CalculusParser.parseMatrix('12')]);
    
    console.log(`Input X: F_8`);
    console.log(`Target T: F_12`);
    
    // Learning Rate = F_3 (Divide by 2 -> Rate of 0.5)
    let lrDorf = new GoldenDorf([CalculusParser.parseMatrix('3')]);
    console.log(`Learning Rate: 1/F_3 (0.5)`);
    
    for (let step = 1; step <= 5; step++) {
        console.log(`\n--- Epoch ${step} ---`);
        
        // 1. Forward Pass: Y = X * Phi
        let Y = kan.forward([X])[0];
        console.log(`Output Y: F_${Y.getRoots().join('+F_')}`);
        
        // 2. Compute Loss and Gradient
        let { loss, gradient, correction } = LossAnalyzer.calculateGradient(T, Y, X, lrDorf);
        
        console.log(`Loss (T - Y): F_${loss.getRoots().join('+F_')} (Sign: ${loss.sign})`);
        if (loss.getRoots().length === 0) {
            console.log("✅ Target reached! Training complete.");
            break;
        }
        
        console.log(`Gradient (Loss / X): F_${gradient.getRoots().join('+F_')} (Sign: ${gradient.sign})`);
        console.log(`Correction (Gradient / LR): F_${correction.getRoots().join('+F_')} (Sign: ${correction.sign})`);
        
        // 3. Mutate Shape (Fracture grammar if needed based on loss roots)
        kan.edges[0][0] = LossAnalyzer.mutateEdgeShape(kan.edges[0][0], loss);
        
        // 4. Apply Correction (Update Edge Phi): Phi = Phi + Correction
        kan.edges[0][0] = kan.edges[0][0].add(correction);
        
        console.log(`Updated Edge Phi: F_${kan.edges[0][0].getRoots().join('+F_')}`);
    }
}

runTraining().catch(console.error);
