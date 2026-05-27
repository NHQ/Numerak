// tests/repl/batched_matmul_add_test.js
// Prove dynamically threaded contiguous Matrix Multiplication followed by a scalar addition across a large batch size!

const BATCH_SIZE = 100;
const LIMB_COUNT = 8;
const MATRIX_SIZE = 4; // 2x2 matrix

// Helper to convert number to BigInt fixed point
const one = afp.fromInt(1n);

console.log(`Generating Fuzz Data for BATCH_SIZE = ${BATCH_SIZE}...`);
const fuzzA = new Float64Array(BATCH_SIZE * MATRIX_SIZE * LIMB_COUNT); // Using Float64Array for compatibility with REPL harness
const fuzzB = new Float64Array(BATCH_SIZE * MATRIX_SIZE * LIMB_COUNT);

const groundTruthC = [];

for (let b = 0; b < BATCH_SIZE; b++) {
    const a0 = BigInt(Math.floor(Math.random() * 100));
    const a1 = BigInt(Math.floor(Math.random() * 100));
    const a2 = BigInt(Math.floor(Math.random() * 100));
    const a3 = BigInt(Math.floor(Math.random() * 100));

    const b0 = BigInt(Math.floor(Math.random() * 100));
    const b1 = BigInt(Math.floor(Math.random() * 100));
    const b2 = BigInt(Math.floor(Math.random() * 100));
    const b3 = BigInt(Math.floor(Math.random() * 100));

    // Matrix A:
    // [a0, a1]
    // [a2, a3]
    const mwnA = [afp.fromInt(a0), afp.fromInt(a1), afp.fromInt(a2), afp.fromInt(a3)];

    // Matrix B:
    // [b0, b1]
    // [b2, b3]
    const mwnB = [afp.fromInt(b0), afp.fromInt(b1), afp.fromInt(b2), afp.fromInt(b3)];

    // Write to flat buffers
    for (let i = 0; i < 4; i++) {
        for (let j = 0; j < LIMB_COUNT; j++) {
            fuzzA[b * MATRIX_SIZE * LIMB_COUNT + i * LIMB_COUNT + j] = Number((mwnA[i] >> BigInt(j * 32)) & 0xFFFFFFFFn);
            fuzzB[b * MATRIX_SIZE * LIMB_COUNT + i * LIMB_COUNT + j] = Number((mwnB[i] >> BigInt(j * 32)) & 0xFFFFFFFFn);
        }
    }

    // CPU Ground Truth: C = A * B + 1
    // [a0*b0 + a1*b2 + 1,  a0*b1 + a1*b3 + 1]
    // [a2*b0 + a3*b2 + 1,  a2*b1 + a3*b3 + 1]
    const c0 = a0 * b0 + a1 * b2 + 1n;
    const c1 = a0 * b1 + a1 * b3 + 1n;
    const c2 = a2 * b0 + a3 * b2 + 1n;
    const c3 = a2 * b1 + a3 * b3 + 1n;

    groundTruthC.push([afp.fromInt(c0), afp.fromInt(c1), afp.fromInt(c2), afp.fromInt(c3)]);
}

console.log("Defining Contiguous Tensor Variables...");
const tensorA = builder.input('input_matrix_A');
const tensorB = builder.input('input_matrix_B');

console.log("Injecting Multi-Dimensional Graph Sequence...");
const matMulNode = builder.matMul(tensorA, tensorB, 2, 2, 2);

// We add a scalar (1.0) to every element of the 2x2 output matrix (size=4)
const addNode = builder.matrixAddScalar(matMulNode, one, 4);

console.log(`Executing on GPU with BATCH_SIZE = ${BATCH_SIZE}...`);
const start = Date.now();
const gpu_results = await compute(addNode, {
    'input_matrix_A': fuzzA,
    'input_matrix_B': fuzzB
}, BATCH_SIZE);
console.log(`Execution took ${Date.now() - start}ms`);

console.log("Validating massive parallel execution...");

let allPassed = true;
for (let b = 0; b < BATCH_SIZE; b++) {
    // The GPU result for each batch item is a Float64Array of 32 elements (4 MWNs * 8 limbs)
    const resultMatrix = gpu_results[b].results;
    
    for (let m = 0; m < MATRIX_SIZE; m++) {
        const offset = m * LIMB_COUNT;
        const limbs = resultMatrix.slice(offset, offset + LIMB_COUNT);
        
        let v = 0n;
        for (let j = 0; j < limbs.length; j++) {
            v += BigInt(limbs[j]) << BigInt(j * 32);
        }
        const valStr = afp.toString(v);
        const truthStr = afp.toString(groundTruthC[b][m]);

        if (valStr !== truthStr) {
            console.error(`Validation Failed at Batch [${b}], Matrix Element [${m}]!`);
            console.error(`  Expected: ${truthStr}`);
            console.error(`  Got:      ${valStr}`);
            allPassed = false;
            break;
        }
    }
    if (!allPassed) break;
}

if (allPassed) {
    console.log(`[SUCCESS] All ${BATCH_SIZE} multi-dimensional matrix operations successfully matched CPU Ground Truth!`);
} else {
    console.error("[CRITICAL FAILURE] GPU results did not match expectations.");
}
