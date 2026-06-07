// tests/repl/nn_ops_test.js
// Tests the new Subtract and Transpose Neural Network Operations

const BATCH_SIZE = 1;
const shift = 128n;

// A = [10, 20]
//     [30, 40]
const matrixA = [
    [10n << shift, 20n << shift],
    [30n << shift, 40n << shift]
];

const A = N.fp(matrixA, {raw: true});

console.log(`Tensor A shape: [${A.shape}]`);

console.log("Transposing A...");
const A_T = A.T();
console.log(`Tensor A_T shape: [${A_T.shape}]`);

// A_T should be:
// [10, 30]
// [20, 40]

// B = [5, 10]
//     [10, 15]
const matrixB = [
    [5n << shift, 10n << shift],
    [10n << shift, 15n << shift]
];
const B = N.fp(matrixB, {raw: true});

console.log("Subtracting B from A_T...");
const C = A_T.sub(B);

// C should be:
// [5, 20]
// [10, 25]

console.log("Executing...");
const gpu_results = await C.compute({}, BATCH_SIZE);
console.log("GPU Results:", gpu_results);

if (!gpu_results || gpu_results.error) {
    throw new Error("GPU returned error: " + JSON.stringify(gpu_results));
}

const first_batch = gpu_results;
const expected = [5, 20, 10, 25];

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
    console.log(`[SUCCESS] Neural Network Transpose and Subtract ops validated!`);
} else {
    console.log(`[ERROR] GPU results did not match expectations.`);
}
