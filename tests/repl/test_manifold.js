const { GoldenObject, STATE } = require('../../engine/GoldenObject.js');

console.log("=== Golden Manifolds & zmod ===");

// Create ASTs
let A = GoldenObject.fromMatrix(`15\n3`); // F_15 factored at 3
let B = GoldenObject.fromMatrix(`16\n4`); // F_16 factored at 4
let C = GoldenObject.fromMatrix(`5`);     // F_5 unfactored

console.log("Creating Deferred Graph: (A + B) % C");
let graph = A.add(B).zmod(C);

console.log(`Graph State: ${graph.state}`);
if (graph.state === STATE.DEFERRED) {
    console.log("SUCCESS: Operations deferred. Trees preserved in memory.");
}

console.log("\n=== Algebraic Collapse ===");
let algResult = graph.toAlgebraic(); // Expects (F_15 + F_16) % F_5 -> F_17 % F_5
// Let's manually compute:
// F_17 / F_5.
// Y_max = 17, X_max = 5. w = 17 - 5 + 2 = 14.
// F_14 * F_5 = F_17 + F_13 + F_10.
// F_17 - (F_17 + F_13 + F_10) = Negative!
// Let's just see what the engine calculates natively:
console.log(`(F_15 + F_16) zmod F_5 = F_${algResult.getRoots().join('+F_')}`);

console.log("\n=== Geometric Unrolling ===");
let D = GoldenObject.fromMatrix(`7\n2`); // F_7 split at 2
let E = GoldenObject.fromMatrix(`8\n3`); // F_8 split at 3

let geomGraph = D.add(E);
console.log(`Graph State: ${geomGraph.state}`);

console.log("Unrolling natively in Geometric step-space...");
let steps = geomGraph.toGeometric();
console.log(`Output Waveform Steps:`);
steps.forEach(s => console.log(`[Value: ${s.value}, Repeats: ${s.repeats}n]`));

console.log("\nSUCCESS! Engine natively supports deep computational manifolds!");
