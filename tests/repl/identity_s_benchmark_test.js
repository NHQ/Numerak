const fs = require('fs');

(async () => {
    // Global variables `N`, `builder`, and `compute` are injected by repl.js

    console.log('\n======================================================');
    console.log('🚀 Numerak Level 3: Identity S Benchmark');
    console.log('======================================================\n');

    // We'll define a benchmark function
    const runBenchmark = async (name, tensor, batchSize) => {
        console.log(`\n--- Benchmarking: ${name} ---`);
        console.log(`Value: ${tensor.type === 'FP' ? 'Fixed Point' : 'Integer'}`);
        console.log(`Batch Size: ${batchSize} parallel squarings`);

        // Create AST nodes
        tensor.api.builder = builder;
        const classicNode = tensor.mul(tensor);
        tensor.api.builder = builder;
        const identityNode = tensor.square();

        // WARM-UP PASS (Compiles shaders and caches pipelines to eliminate order bias)
        await classicNode.compute({}, 1); 
        await identityNode.compute({}, 1);

        // ACTUAL BENCHMARK (Only measures execution + queue overhead)
        const identityStart = performance.now();
        const resultsI = await identityNode.compute({}, batchSize);
        const lastIdentityResult = resultsI[0] || resultsI;
        const identityEnd = performance.now();
        const identityTime = identityEnd - identityStart;        // 3. Verification
        /*
        const classicStart = performance.now();
        const resultsC = await classicNode.compute({}, batchSize);
        const lastClassicResult = resultsC[0] || resultsC;
        const classicEnd = performance.now();
        const classicTime = classicEnd - classicStart;
        */


        //console.log(`Classic Mul Time: ${classicTime.toFixed(2)}ms`);
        console.log(`Identity S Time:  ${identityTime.toFixed(2)}ms`);

//        const speedup = classicTime / identityTime;
        //console.log(`Speedup: ${speedup.toFixed(2)}x ${speedup > 1 ? '🚀' : '🐢'}`);
    };

    // Test 1: Small Integer
    const smallInt = N.int(12345n);
//    await runBenchmark('Small Integer (12345^2)', smallInt, 50000);

    // Test 2: Astrolarge Integer (128-bit)
    const largeVal = (1n << 80960n) + (1n << 64n) + 987654321n;
    const largeInt = N.int(largeVal);
    await runBenchmark('Astrolarge Integer (128-bit)', largeInt, 50000);

    // Test 3: Fixed Point (PI^2)
    // Mock 256-bit FP representation of PI for benchmarking purposes
    const piFPArray = [314159n, 0n, 0n, 0n, 3n, 0n, 0n, 0n];
    const piFP = N.fp(piFPArray, {raw: true});
//    await runBenchmark('Fixed Point (PI^2)', piFP, 50000);

    console.log('\n======================================================');
    console.log('Benchmark Complete.');
})();
