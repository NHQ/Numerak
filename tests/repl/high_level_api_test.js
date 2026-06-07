// tests/repl/high_level_api_test.js
// Test the new high-level Math API (NumerakMathAPI) chainable matrix syntax

const BATCH_SIZE = 10;

// Shift factor for AFP (128 bits)
const shift = 128n;

// A = [2, 3]
//     [4, 5]
const matrixA = [
    [2n << shift, 3n << shift],
    [4n << shift, 5n << shift]
];

// B = [1, 2]
//     [3, 4]
const matrixB = [
    [1n << shift, 2n << shift],
    [3n << shift, 4n << shift]
];

// C = A * B + 1
// Expected C:
// A * B = [2*1 + 3*3,  2*2 + 3*4] = [11, 16]
//         [4*1 + 5*3,  4*2 + 5*4] = [19, 28]
// + 1   = [12, 17]
//         [20, 29]

console.log("Defining Math API Tensors...");
const A = N.fp(matrixA, {raw: true});
const B = N.fp(matrixB, {raw: true});

console.log(`Tensor A shape: [${A.shape}]`);
console.log(`Tensor B shape: [${B.shape}]`);

console.log("Chaining MatMul and Scalar Add...");
const C = A.matMul(B).add(1n << shift);

console.log(`Tensor C shape: [${C.shape}]`);

console.log("Computing heavily batched graph...");
const start = Date.now();
const gpu_results = await C.compute({}, BATCH_SIZE);
console.log(`Execution took ${Date.now() - start}ms`);

// Validate first batch
const first_batch = gpu_results[0].results;
const expected = [12, 17, 20, 29];

let allPassed = true;
for (let i = 0; i < 4; i++) {
    const offset = i * 8;
    const mwn_limbs = first_batch.slice(offset, offset + 8);
    let v = 0n;
    for (let j = 0; j < 8; j++) v += BigInt(mwn_limbs[j]) << BigInt(j * 32);
    
    // Unshift to get integer value for comparison
    const val = Number(v >> shift);
    console.log(`C[${Math.floor(i/2)}][${i%2}] = ${val} (Expected: ${expected[i]})`);
    if (val !== expected[i]) {
        allPassed = false;
        console.error(`Validation Failed at index ${i}`);
    }
}

if (allPassed) {
    console.log(`[SUCCESS] Math API successfully chained matrix multiplication and scalar addition!`);
} else {
    console.log(`[ERROR] GPU results did not match expectations.`);
}
