// fp_exp2_test.js
// Calculate 2^1.5 using the dedicated GPU base-2 exponential shader.
// 2^1.5 = 2.8284271247...

// 1. Define inputs in Fixed-Point (128-bit precision)
// 1.5 * 2^128
const x_fp = 510423550381407695195061911147652317184n;

// ln(2) * 2^128 (calculated via python decimal to 50 decimals precision)
const ln2_fp = 235865763225513294137944142764154484399n;

// 2. Build the AST using the highly precise Taylor Series Macro
const exp_ast = builder.fpTaylorExp2(x_fp, 20); // 20 Taylor terms

// 3. Compute it on the GPU
console.log(`Calculating 2^1.5 natively on GPU using Taylor Series Macro (20 terms)...`);
const gpu_result = await compute(exp_ast);

// 4. Read back and verify
const result_readable = afp.toString(gpu_result);
console.log(`\nGPU Result: ${result_readable}`);
console.log(`Reference:  2.828427124746190...`);
