const fs = require('fs');

(async () => {
    // Global variables `N`, `builder`, and `compute` are injected by repl.js

    console.log('\n======================================================');
    console.log('🚀 Numerak Level 3: Power Sun (A^P) Benchmark');
    console.log('======================================================\n');

    const runBenchmark = async (name, tensor, exponent, batchSize) => {
        console.log(`\n--- Benchmarking: ${name} (Exponent: ${exponent}) ---`);
        console.log(`Batch Size: ${batchSize} parallel operations`);

        // WARM-UP PASS (Compiles shaders and caches pipelines to eliminate order bias)
        tensor.api.builder = builder;
        let classicNode = tensor;
        for (let i = 1; i < exponent; i++) {
            classicNode = classicNode.mul(tensor);
        }
        await classicNode.compute({}, 1); 
        
        tensor.api.builder = builder;
        const powerSunNode = tensor.pow(exponent);
        await powerSunNode.compute({}, 1);

        // ACTUAL BENCHMARK (Only measures execution + queue overhead)
        const classicStart = performance.now();
        const resultsC = await classicNode.compute({}, batchSize);
        const lastClassicResult = resultsC[0] || resultsC;
        const classicEnd = performance.now();
        const classicTime = classicEnd - classicStart;

        const powerSunStart = performance.now();
        const resultsP = await powerSunNode.compute({}, batchSize);
        const lastPowerSunResult = resultsP[0] || resultsP;
        const powerSunEnd = performance.now();
        const powerSunTime = powerSunEnd - powerSunStart;

        // 3. Verification
        let match = true;
        if (!lastClassicResult || !lastPowerSunResult) {
            match = false;
        } else {
            for (let i = 0; i < lastClassicResult.length; i++) {
                if (lastClassicResult[i] !== lastPowerSunResult[i]) {
                    match = false;
                    break;
                }
            }
        }

        console.log(`Verification: ${match ? '✅ MATCH' : '❌ MISMATCH'}`);
        if (!match) {
            console.log(`Expected (Repeated Mul):`, lastClassicResult);
            console.log(`Actual (Power Sun A^P):`, lastPowerSunResult);
        }

        console.log(`Repeated Mul Time: ${classicTime.toFixed(2)}ms`);
        console.log(`Power Sun Time:    ${powerSunTime.toFixed(2)}ms`);

        const speedup = classicTime / powerSunTime;
        console.log(`Speedup: ${speedup.toFixed(2)}x ${speedup > 1 ? '🚀' : '🐢'}`);
    };

    // Test 1: Small Integer Cubed (N=4, P=3)
    const smallInt = N.int(12345n);
    await runBenchmark('Small Integer Cubed (12345^3)', smallInt, 7n, 50000);

    // Test 2: Astrolarge Integer Cubed (P=32)
    // 80,000-bit number (Astrolarge scale)
    const largeVal = (1n << 80000n) + (1n << 64n) + 987654321n;
    const largeInt = N.int(largeVal);
    await runBenchmark('Astrolarge Integer Cubed', largeInt, 32n, 100);

    console.log('\n======================================================');
    console.log('Benchmark Complete.');
})();
