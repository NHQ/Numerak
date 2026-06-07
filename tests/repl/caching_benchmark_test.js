// tests/repl/caching_benchmark_test.js
// Tests the AST hashing and pipeline caching performance

const ITERATIONS = 100;
const BATCH_SIZE = 50;

// Setup initial math API objects
const matrixA = [
    [10n << 128n, 20n << 128n],
    [30n << 128n, 40n << 128n]
];

console.log(`Starting Caching Benchmark: ${ITERATIONS} iterations of Graph Execution...`);

async function runBenchmark() {
    let total_time = 0;
    
    // We will run the exact same AST structure multiple times
    for(let i = 0; i < ITERATIONS; i++) {
        // Change the input data slightly to prove we are doing new math
        // But the structure of the graph is identical
        const dynamicB = [
            [BigInt(i) << 128n, 2n << 128n],
            [3n << 128n, 4n << 128n]
        ];
        
        // Define AST
        const A = N.fp(matrixA, {raw: true});
        const B = N.fp(dynamicB, {raw: true});
        const C = A.matMul(B).add(5n << 128n);
        
        const start = Date.now();
        // Since BATCH_SIZE and structure is identical, iterations 1-99 should hit the cache!
        const gpu_results = await C.compute({}, BATCH_SIZE);
        const elapsed = Date.now() - start;
        
        total_time += elapsed;
        
        if (i === 0) {
            console.log(`Iteration 0 (Cache Miss): ${elapsed}ms`);
        } else if (i === 1) {
            console.log(`Iteration 1 (Cache Hit):  ${elapsed}ms`);
        } else if (i === ITERATIONS - 1) {
            console.log(`Iteration ${ITERATIONS-1} (Cache Hit): ${elapsed}ms`);
        }
    }
    
    console.log(`\n[SUCCESS] Benchmark Complete!`);
    console.log(`Total execution time for ${ITERATIONS} runs: ${total_time}ms`);
    console.log(`Average time per run: ${total_time / ITERATIONS}ms`);
}

await runBenchmark();
