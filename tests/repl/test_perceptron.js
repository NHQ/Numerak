const { CalculusParser } = require('../../engine/CalculusParser.js');
const { GoldenDorf } = require('../../engine/GoldenDorf.js');
const { GoldenPerceptron } = require('../../deep_learning/Perceptron.js');

function createDorf(n) {
    let ast = CalculusParser.parseMatrix(n.toString());
    return new GoldenDorf([ast]);
}

console.log("=== Golden Perceptron Initialization ===");
// Weight F_5, Bias F_4
let perceptron = new GoldenPerceptron("5", "4");

console.log(`Weights: F_${perceptron.weights.getRoots().join('+F_')}`);
console.log(`Bias: F_${perceptron.bias.getRoots().join('+F_')}`);

let inputX = createDorf(6); // Input X = F_6

console.log(`\nInput X: F_6`);
let predY = perceptron.forward(inputX);
console.log(`Forward Pass Prediction: F_${predY.getRoots().join(' + F_')}`);
// W*X = F_5 * F_6 = F_9 + F_5 + F_2
// + Bias F_4 = F_9 + F_5 + F_4 + F_2 = F_9 + F_6 + F_2

let targetY = createDorf(10); // Target = F_10

console.log(`Target Y: F_10`);

console.log("\n=== Training Step ===");
let result = perceptron.train(inputX, targetY);

console.log(`Calculated Error: ${result.errorSign < 0 ? '-' : ''}F_${result.errorRoots.join(' + F_')}`);
console.log(`New Bias: ${result.newBiasSign < 0 ? '-' : ''}F_${result.newBiasRoots.join(' + F_')}`);

console.log("\n=== Verification Forward Pass ===");
let newPredY = perceptron.forward(inputX);
console.log(`New Prediction: F_${newPredY.getRoots().join(' + F_')}`);

if (newPredY.getRoots().join(',') === targetY.getRoots().join(',')) {
    console.log("SUCCESS! Perceptron deterministically converged in ONE zero-shot algebraic backprop step!");
} else {
    console.log("FAILED to converge perfectly.");
}
