const { CalculusParser } = require('../../engine/CalculusParser.js');
const { GoldenDorf } = require('../../engine/GoldenDorf.js');
const { GoldenPerceptron } = require('../../deep_learning/Perceptron.js');

function create(n) {
    let ast = CalculusParser.parseMatrix(n.toString());
    return new GoldenDorf([ast]);
}

console.log("=== Golden Perceptron Initialization ===");
// Random garbage weights and bias
let perceptron = new GoldenPerceptron("1", "1");

console.log(`Weights: F_${perceptron.weights.getRoots().join('+F_')}`);
console.log(`Bias: F_${perceptron.bias.getRoots().join('+F_')}`);

let inputX = create(5); // Input X = F_5
let targetY = create(10); // Target Y = F_10

console.log(`\nInput X: F_5`);
let predY = perceptron.forward(inputX);
console.log(`Initial Forward Pass Prediction: F_${predY.getRoots().join(' + F_')}`);

console.log(`Target Y: F_10`);

console.log("\n=== Training Step (Weight + Bias via Division) ===");
let result = perceptron.train_weight(inputX, targetY);

console.log(`New Weight: F_${result.newWeightRoots.join(' + F_')}`);
console.log(`New Bias: F_${result.newBiasRoots.join(' + F_')}`);

console.log("\n=== Verification Forward Pass ===");
let newPredY = perceptron.forward(inputX);
console.log(`New Prediction: F_${newPredY.getRoots().join(' + F_')}`);

if (newPredY.getRoots().join(',') === targetY.getRoots().join(',')) {
    console.log("SUCCESS! Perceptron deterministically calculated EXACT Weight and Bias to converge perfectly!");
} else {
    console.log("FAILED to converge perfectly.");
}
