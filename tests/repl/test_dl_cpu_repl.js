import { ReLU, AlgebraicSoftmax, Modulo } from '../../deep_learning/GoldenActivations.js';
import { GoldenSelfAttention } from '../../deep_learning/GoldenAttention.js';
import { GoldenDorf } from '../../engine/GoldenDorf.js';
import { GoldenAST } from '../../engine/CalculusParser.js';

function createDorf(r, sign = 1) {
    let ast = new GoldenAST();
    ast.set(1, r);
    return new GoldenDorf([ast], sign);
}

console.log("=== Testing Universal ReLU ===");
let floatInputs = [-5.5, 3.2, 0];
let bigIntInputs = [-10n, 15n, 0n];
let dorfInputs = [createDorf(4, -1), createDorf(5, 1)];

console.log("Floats:", ReLU(floatInputs));
console.log("BigInts:", ReLU(bigIntInputs));
console.log("Dorfs (neg): Roots length =", ReLU(dorfInputs)[0].getRoots().length);
console.log("Dorfs (pos): Value =", ReLU(dorfInputs)[1].getBigIntValue());

console.log("\n=== Testing AlgebraicSoftmax ===");
let smDorfInputs = [createDorf(3, 1), createDorf(4, 1)]; // values are F_3=2, F_4=3
let smResult = AlgebraicSoftmax(smDorfInputs);
console.log("Is Algebraic Fraction:", smResult.isAlgebraicFraction);
console.log("Denominator Value:", smResult.denominator.getBigIntValue()); // Should be 2+3=5

console.log("\n=== Testing GoldenSelfAttention Forward Pass ===");
let attention = new GoldenSelfAttention(2, 2, 'cpu');

// Overwrite weights with simple values for deterministic testing
for(let layer of [attention.wq, attention.wk, attention.wv]) {
    for (let i = 0; i < 2; i++) {
        for (let j = 0; j < 2; j++) {
            layer.weights[i][j] = createDorf(3, 1); // F_3 = 2
        }
        layer.biases[i] = createDorf(2, 1); // F_2 = 1
    }
}

let seq = [
    [createDorf(4, 1), createDorf(5, 1)], // Token 1
    [createDorf(3, 1), createDorf(4, 1)]  // Token 2
];

console.log("Input Sequence size:", seq.length, "tokens");
let output = attention.forward(seq);
console.log("Attention Forward Pass Complete. Num Tokens out:", output.length);
console.log("Token 0, Head 0 Output Value:", output[0][0].getBigIntValue());
