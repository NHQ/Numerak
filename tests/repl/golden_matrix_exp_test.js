// golden_matrix_exp_test.js
// Generate Phi on the GPU using O(log N) Matrix Exponentiation by Squaring

const one_fp = afp.fromInt(1n);
const zero_fp = afp.fromInt(0n);

// Helper function to multiply two 2x2 matrices in the AST using Fixed-Point Math
function matMul(M1, M2) {
    // M = [0 1]
    //     [2 3]
    return [
        builder.add(builder.fpMultiply(M1[0], M2[0]), builder.fpMultiply(M1[1], M2[2])),
        builder.add(builder.fpMultiply(M1[0], M2[1]), builder.fpMultiply(M1[1], M2[3])),
        builder.add(builder.fpMultiply(M1[2], M2[0]), builder.fpMultiply(M1[3], M2[2])),
        builder.add(builder.fpMultiply(M1[2], M2[1]), builder.fpMultiply(M1[3], M2[3]))
    ];
}

// Initial Transformation Matrix for Fibonacci
// [1 1]
// [1 0]
let T = [
    one_fp, one_fp,
    one_fp, zero_fp
];

// Identity Matrix
let Result = [
    one_fp, zero_fp,
    zero_fp, one_fp
];

const target_n = 50;
let n = target_n;

console.log(`Unfolding Matrix Exponentiation (n=${target_n}) into AST...`);
// Exponentiation by squaring (O(log N) depth instead of O(N))
while (n > 0) {
    if (n % 2 === 1) {
        Result = matMul(Result, T);
    }
    // We don't need to square T on the final iteration
    if (n > 1) {
        T = matMul(T, T);
    }
    n = Math.floor(n / 2);
}

// Result[0] is F_{n+1}, Result[2] is F_n
// Divide them to get Phi
const phi_ast = builder.fpDivide(Result[0], Result[2]);

console.log(`Successfully built AST. Dispatching to GPU Megakernel...`);
const gpu_result = await compute(phi_ast);

const phi_readable = afp.toString(gpu_result);
console.log(`\nGPU Computed Phi: ${phi_readable}`);
console.log(`Reference Phi:    1.6180339887...`);
