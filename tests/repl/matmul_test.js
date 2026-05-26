// matmul_test.js
// Prove dynamically threaded contiguous Matrix Multiplication on the GPU Megabuffer!

const two = afp.fromInt(2n);
const three = afp.fromInt(3n);
const four = afp.fromInt(4n);
const five = afp.fromInt(5n);

// A is 2x3 matrix
// [2, 3, 4]
// [5, 2, 3]
const matrixA = [
    two, three, four,
    five, two, three
];

// B is 3x2 matrix
// [4, 5]
// [2, 3]
// [3, 4]
const matrixB = [
    four, five,
    two, three,
    three, four
];

// We expect C to be 2x2:
// [2*4 + 3*2 + 4*3,  2*5 + 3*3 + 4*4] = [26, 35]
// [5*4 + 2*2 + 3*3,  5*5 + 2*3 + 3*4] = [33, 43]

console.log("Defining contiguous tensor arrays in the AST...");
const tensorA = builder.tensor(matrixA);
const tensorB = builder.tensor(matrixB);

console.log("Injecting dynamic MatMul WGSL kernel...");
const matMulNode = builder.matMul(tensorA, tensorB, 2, 3, 2);

console.log("Executing on GPU...");
const start = Date.now();
const gpu_result_buffer = await compute(matMulNode); // Returns a single Uint32Array representing the entire 2x2 contiguous output tensor
console.log(`Execution took ${Date.now() - start}ms`);

// The GPU result is a flat Uint32Array containing all 4 MWNs (4 * 8 = 32 limbs).
// We'll slice them out.
const limbs_per_mwn = 8;
const c_matrix = [];

for (let i = 0; i < 4; i++) {
    const offset = i * limbs_per_mwn;
    const mwn_limbs = gpu_result_buffer.slice(offset, offset + limbs_per_mwn);
    
    let v = 0n;
    for (let j = 0; j < mwn_limbs.length; j++) {
        v += BigInt(mwn_limbs[j]) << BigInt(j * 32);
    }
    
    const val = afp.toString(v);
    c_matrix.push(val);
}

console.log("\nGPU Result Matrix C:");
console.log(`[ ${c_matrix[0]}, ${c_matrix[1]} ]`);
console.log(`[ ${c_matrix[2]}, ${c_matrix[3]} ]`);

console.log("\nExpected Matrix C:");
console.log(`[ 26.0000000000, 35.0000000000 ]`);
console.log(`[ 33.0000000000, 43.0000000000 ]`);
