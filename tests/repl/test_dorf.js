const { CalculusParser } = require('../../engine/CalculusParser.js');
const { GoldenDorf } = require('../../engine/GoldenDorf.js');

// Helper to create a single-term Dorf from N
function createDorf(n) {
    let ast = CalculusParser.parseMatrix(n.toString());
    return new GoldenDorf([ast]);
}

console.log("=== Testing Zeckendorf Algebra ===");

let d15 = createDorf(15);
let d16 = createDorf(16);
let sum15_16 = d15.add(d16);
console.log(`F_15 + F_16 = F_${sum15_16.getRoots().join(' + F_')}`);
// Expected: F_17

let d13 = createDorf(13);
let d8 = createDorf(8);
let sum13_8 = d13.add(d8);
console.log(`F_13 + F_8 = F_${sum13_8.getRoots().join(' + F_')}`);
// Expected: F_13 + F_8

let d7 = createDorf(7);
let sum7_7 = d7.add(d7);
console.log(`F_7 + F_7 = F_${sum7_7.getRoots().join(' + F_')}`);
// Expected: F_8 + F_5

console.log("\n=== Testing Symbolic Convolution (Multiplication) ===");

let d5 = createDorf(5);
let d3 = createDorf(3);
let mul5_3 = d5.mul(d3);
console.log(`F_5 * F_3 = F_${mul5_3.getRoots().join(' + F_')}`);
// Expected: F_6 + F_3

let d8_mul = createDorf(8);
let d5_mul = createDorf(5);
let mul8_5 = d8_mul.mul(d5_mul);
console.log(`F_8 * F_5 = F_${mul8_5.getRoots().join(' + F_')}`);
// Expected: F_11 + F_7 + F_4

let mul6_4 = createDorf(6).mul(createDorf(4));
console.log(`F_6 * F_4 = F_${mul6_4.getRoots().join(' + F_')}`);
// Expected: F_8 + F_4
