// Removed top level import, will load dynamically inside runBenchmark

async function dorfToBigInt(dorf, api) {
    let sum = 0n;
    for (let r of dorf.getRoots()) {
        let fibR = await api.fib(api.int(BigInt(r))).compute().then(res => api._extractBigInt(res, true));
        sum += fibR;
    }
    return sum;
}

async function runBenchmark() {
    const { GoldenObject } = await import('./engine/GoldenObject.js');
    console.log("=== Benchmarking Symbolic zmod vs GPU gmod ===");
    
    // Create large ASTs
    let A = GoldenObject.fromMatrix(`130\n70`); // F_130 + F_70
    let B = GoldenObject.fromMatrix(`20`);      // Modulo F_20
    
    console.log(`Polynomial A: F_130 + F_70`);
    console.log(`Modulo B: F_20`);
    
    // 1. Symbolic Zeckendorf CPU Modulo (zmod)
    console.log("\nRunning Symbolic zmod (Structural AST math)...");
    let startZ = performance.now();
    let zmodDorf = A.zmod(B).toAlgebraic(); // Evaluate deferred
    let endZ = performance.now();
    let zmodTime = endZ - startZ;
    
    console.log(`zmod Completed in ${zmodTime.toFixed(2)} ms.`);
    console.log(`zmod Result: F_${zmodDorf.getRoots().join('+F_')}`);
    
    // 2. GPU Pisano Modulo (gmod via MathAPI)
    console.log("\nRunning GPU gmod (Pisano/gExp via MathAPI)...");
    let startG = performance.now();
    let gmodRaw = await A.computeGmod(N, B);
    let endG = performance.now();
    let gmodTime = endG - startG;
    
    console.log(`gmod Completed in ${gmodTime.toFixed(2)} ms.`);
    
    // Validation
    console.log("\nValidating Equivalence...");
    let zmodRaw = await dorfToBigInt(zmodDorf, N);
    
    console.log(`zmod Value: ${zmodRaw}`);
    console.log(`gmod Value: ${gmodRaw}`);
    
    if (zmodRaw === gmodRaw) {
        console.log(`\n✅ SUCCESS! Both methods yield the exact same modulus.`);
        if (zmodTime < gmodTime) {
            let diff = (gmodTime / zmodTime).toFixed(2);
            console.log(`zmod (Structural CPU) was ${diff}x faster than gmod (GPU Pisano).`);
        } else {
            let diff = (zmodTime / gmodTime).toFixed(2);
            console.log(`gmod (GPU Pisano) was ${diff}x faster than zmod (Structural CPU).`);
        }
    } else {
        console.log(`\n❌ FAILED. Values do not match.`);
        // Note: zmod may represent a negative value if subtraction wasn't fully checked, 
        // but modulus must be positive.
        let fibB = await N.fib(N.int(20n)).compute().then(r => N._extractBigInt(r, true));
        let positiveZmodRaw = ((zmodRaw % fibB) + fibB) % fibB;
        if (positiveZmodRaw === gmodRaw) {
             console.log(`Wait! Modulo equivalence holds. zmod just returned the negative remainder polynomial. Both are mathematically valid.`);
        }
    }
}

// In the repl environment, runBenchmark can be called directly
if (typeof N !== 'undefined') {
    runBenchmark().catch(console.error);
} else {
    console.log("This test must be run in the repl environment: node repl.js < tests/repl/benchmark_mod.js");
}
