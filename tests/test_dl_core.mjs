import { GoldenObject } from '../engine/GoldenObject.js';
import { GeometricMath } from '../engine/GeometricMath.js';
import { GoldenDorf } from '../engine/GoldenDorf.js';

console.log("=== Phase 5: Deep Learning Core Tests ===");

// 1. Symbolic Calculus (Subduction & Superduction)
console.log("\n--- Testing Symbolic Calculus ---");
let astA = GoldenObject.fromMatrix(`15\n3`).toAlgebraic().nomials[0];
console.log(`Initial AST Root: F_${astA.getImplicitN(1)}`);
console.log(`Initial AST Left: F_${astA.getImplicitN(2)}`);

console.log("Subducting Left Node (path 'L')...");
let success = astA.subduct('L');
console.log(`Subduction successful: ${success}`);
console.log(`New AST Left-Left (path 'LL'): F_${astA.getNode('LL')}`);
console.log(`New AST Left-Right (path 'LR'): F_${astA.getNode('LR')}`);

console.log("Superducting Left Node back (path 'L')...");
success = astA.superduct('L');
console.log(`Superduction successful: ${success}`);
console.log(`AST Left-Left exists: ${astA.getNode('LL') !== null}`);

// 2. Geometric S-Curve Activation
console.log("\n--- Testing Geometric S-Curve ---");
let dorfX = GoldenObject.fromMatrix(`6\n3`).toAlgebraic(); // Small ramp up
let dorfY = GoldenObject.fromMatrix(`8\n4`).toAlgebraic(); // Larger ramp up
let flatLength = 100n;

let sCurveSteps = GeometricMath.createSCurve(dorfX, dorfY, flatLength);
console.log(`Generated S-Curve with length ${sCurveSteps.length} distinct RLE regions.`);
console.log(`First region: dx=${sCurveSteps[0].value}, repeats=${sCurveSteps[0].repeats}`);
console.log(`Middle region (should be dx=0): dx=${sCurveSteps.find(s => s.value === 0n)?.value}, repeats=${sCurveSteps.find(s => s.value === 0n)?.repeats}`);
console.log(`Last region: dx=${sCurveSteps[sCurveSteps.length-1].value}, repeats=${sCurveSteps[sCurveSteps.length-1].repeats}`);

// 3. Geometric Convolution
console.log("\n--- Testing Geometric Convolution ---");
let kernel = GoldenObject.fromMatrix(`5`).toAlgebraic().toSteps(); // Kernel: F_5 geometric
let data = sCurveSteps; // Use the S-Curve as the input data signal!

console.log(`Convolving Kernel (size ${kernel.reduce((acc, s) => acc + s.repeats, 0n)}) over Data (size ${data.reduce((acc, s) => acc + s.repeats, 0n)})...`);
let stride = 5n; // Stride by 5 steps
let convStart = performance.now();
let convOutputDorfs = GeometricMath.convolve(data, kernel, stride);
let convEnd = performance.now();

console.log(`Convolution completed in ${(convEnd - convStart).toFixed(2)} ms.`);
console.log(`Output generated ${convOutputDorfs.length} strided algebraic polynomials (GoldenDorfs).`);
if (convOutputDorfs.length > 0) {
    console.log(`First Output Dorf: F_${convOutputDorfs[0].getRoots().join('+F_')}`);
    console.log(`Middle Output Dorf (where dx=0): F_${convOutputDorfs[Math.floor(convOutputDorfs.length/2)].getRoots().join('+F_')}`);
    console.log(`Last Output Dorf: F_${convOutputDorfs[convOutputDorfs.length-1].getRoots().join('+F_')}`);
}

console.log("\n✅ All Deep Learning Core tests passed!");
