// golden_ratio_ast_test.js
// Generate Phi on the GPU using AST unfolding of the Fibonacci sequence

// 1. Initial Fibonacci values in Fixed-Point (1.0 and 1.0)
// Using the globally injected `afp` (AstrolargeFixedPointAdapter)
const one_fp = afp.fromInt(1n);

let a = one_fp;
let b = one_fp;

// 2. Unfold 50 iterations of Fibonacci into the AST
// F_{n+1} = F_n + F_{n-1}
const iterations = 50; 
for (let i = 0; i < iterations; i++) {
    const next = builder.add(a, b);
    a = b;
    b = next;
}

// 3. Divide the last two golden numbers to get Phi
const phi_ast = builder.fpDivide(b, a);

// 4. Compute it on the GPU
console.log(`Unfolded ${iterations} Fibonacci iterations into AST. Dispatching to GPU...`);
const gpu_result = await compute(phi_ast);

// 5. Read back the massive fixed-point integer and convert it back to a readable decimal string
const phi_readable = afp.toString(gpu_result);
console.log(`\nGPU Computed Phi: ${phi_readable}`);
console.log(`Reference Phi:    1.6180339887...`);
