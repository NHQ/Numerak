import { GoldenDorf } from '../../engine/GoldenDorf.js';
import { CalculusParser } from '../../engine/CalculusParser.js';
import { MixedDomainAnalyzer } from '../../deep_learning/MixedDomainAnalyzer.js';

console.log("=== Phase 7: Tanh Approximation via Mixed-Domain Backprop ===");

// 1. Generate Target Tanh Curve (Geometric)
let numSteps = 20; // Number of evaluation steps
let targetTanh = MixedDomainAnalyzer.generateGeometricTanh(numSteps, 2, 55); // Amplitude 500
console.log(`Generated Geometric Tanh Target (First 5 values): ${targetTanh.slice(0, 5).join(', ')} ...`);

// 2. Initialize our Input and Edge (Phi)
// We want to train the Edge Phi to shape the input into the Tanh curve.
// Let Input X be a steady ramp: F_6 (value 8)
let X = new GoldenDorf([CalculusParser.parseMatrix('6')]);

// Let Edge Phi start as a simple low-order polynomial: F_3 (value 2)
let Phi = new GoldenDorf([CalculusParser.parseMatrix('3')]);

// 3. Learning Rate (Denominator: F_2 = 1 -> Exact Correction)
let lrDorf = new GoldenDorf([CalculusParser.parseMatrix('2')]);

for (let epoch = 1; epoch <= 40; epoch++) {
    console.log(`\n--- Epoch ${epoch} ---`);
    
    // Forward Pass
    let Y = X.mul(Phi);
    console.log(`Output Y (Algebraic): F_${Y.getRoots().join('+F_')}`);
    
    // Evaluate Geometric Error
    let integerError = MixedDomainAnalyzer.calculateGeometricError(Y, targetTanh);
    console.log(`Net Geometric Error: ${integerError}`);
    
    if (integerError === 0) {
        console.log("Target curve reached perfectly!");
        break;
    }
    
    // Zeckendorf Transform (Project Error into Algebraic Domain)
    let L_alg = MixedDomainAnalyzer.zeckendorfTransform(integerError);
    console.log(`Projected Algebraic Loss (L_alg): F_${L_alg.getRoots().join('+F_')} (Sign: ${L_alg.sign})`);
    
    // Compute Gradient = L_alg / X
    let lossSign = L_alg.sign;
    L_alg.sign = 1; // Temporarily absolute for division
    let gradient = L_alg.div(X).quotient;
    gradient.sign = lossSign;
    console.log(`Gradient (L_alg / X): F_${gradient.getRoots().join('+F_')} (Sign: ${gradient.sign})`);
    
    // Apply Correction
    Phi = Phi.add(gradient);
    console.log(`Updated Edge Phi: F_${Phi.getRoots().join('+F_')} (Sign: ${Phi.sign})`);
}
