const { CalculusParser } = require('../../engine/CalculusParser.js');

const matrixString = `
11
7
, 5
`;

console.log("=== Parsing Dense Matrix ===");
let ast = CalculusParser.parseMatrix(matrixString);
console.log(ast.toMatrixString());

console.log("\n=== Explicit Matrix Format ===");
console.log(ast.toMatrixString(true));

console.log("\n=== Parsing Explicit Matrix ===");
const explicitInput = `
1: 11
2: 7
6: 5
`;
let astExplicit = CalculusParser.parseMatrix(explicitInput);
console.log("Dense output of parsed explicit matrix:");
console.log(astExplicit.toMatrixString());

console.log("\n=== Testing Validation Errors ===");
try {
    CalculusParser.parseMatrix(`1: 11\n2: 99`);
    console.log("FAIL: Expected error for 99 > 11");
} catch(e) {
    console.log("SUCCESS Caught:", e.message);
}

try {
    CalculusParser.parseMatrix(`1: 11\n2: 7\n3: 9`);
    console.log("FAIL: Expected error for right child != left + 1");
} catch(e) {
    console.log("SUCCESS Caught:", e.message);
}

try {
    CalculusParser.parseMatrix(`1: 11\n2: -7`);
    console.log("FAIL: Expected error for negative values");
} catch(e) {
    console.log("SUCCESS Caught:", e.message);
}
