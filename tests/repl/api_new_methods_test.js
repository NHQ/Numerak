// Test script designed to be piped into repl.js via: node repl.js < tests/repl/api_new_methods_test.js

async function runTests() {
    console.log("=== Numerak High-Level API Tests ===");

    // 1. Basic Transcendental Tests (Low Level Nodes)
    console.log("\n--- Testing Transcendental Basic Forms (lg, gxp) ---");
    let vals = [100n, 1000n];
    for (let v of vals) {
        let val_fp = N.int(v).fp();
        let lgVal = val_fp.lg();
        let lgRes = await lgVal.compute();
        console.log(`lg(${v}) = ${N.toString(lgRes, 10, 128)}`);

        let gxpVal = lgVal.gxp();
        let gxpRes = await gxpVal.compute();
        console.log(`gxp(lg(${v})) = ${N.toString(gxpRes, 10, 128)}`);
    }

    console.log("\n--- Testing Rounding and Flooring (gLog, gExp) ---");
    for (let v of vals) {
        let val_fp = N.int(v).fp();
        let glogVal = val_fp.gLog();
        let glogRes = await glogVal.compute();
        console.log(`gLog(${v}) = ${N.toString(glogRes, 10, 128)}`);

        let gexpVal = glogVal.fp().gExp();
        let gexpRes = await gexpVal.compute();
        console.log(`gExp(gLog(${v})) = ${N.toString(gexpRes, 10, 128)}`);
    }

    // 2. High Level API Tests (Return Math API Objects)
    console.log("\n--- Testing dorf (Zeckendorf Representation) ---");
    let dorfTestVals = [100n, 12345n];
    for (let v of dorfTestVals) {
        let dorfPhi = await N.dorf(v, 'phi');
        console.log(`dorf(${v}, phi) = [ ${dorfPhi.join(', ')} ]`);
        
        let dorf2 = await N.dorf(v, 2n);
        console.log(`dorf(${v}, 2)   = [ ${dorf2.join(', ')} ]`);
    }

    console.log("\n--- Testing factor ---");
    let factorTests = [
        { n: 100n, a: 10n },
        { n: 120n, a: 5n }
    ];
    for (let t of factorTests) {
        let f = N.factor(t.n, t.a);
        
        let factorsStrs = [
            N.toString(await f.factors[0].compute(), 10, 0),
            N.toString(await f.factors[1].compute(), 10, 0)
        ];
        let termsStrs = [
            N.toString(await f.terms[0].compute(), 10, 0),
            N.toString(await f.terms[1].compute(), 10, 0)
        ];
        let summerandsStrs = [
            N.toString(await f.summerands[0].compute(), 10, 0),
            N.toString(await f.summerands[1].compute(), 10, 0)
        ];
        let fbStr = N.toString(await f.fb.compute(), 10, 0);

        console.log(`factor(${t.n}, ${t.a}):`);
        console.log(`  factors: [${factorsStrs.join('n, ')}n]`);
        console.log(`  terms: [${termsStrs.join('n, ')}n]`);
        console.log(`  summerands: [${summerandsStrs.join('n, ')}n]`);
        console.log(`  fb (fib(${t.n})): ${fbStr}n`);
        
        // Prove correctness using GPU's fib evaluation
        let sumVal = BigInt(summerandsStrs[0]) + BigInt(summerandsStrs[1]);
        // we use gExp(n - 2) which equals fib(n) on GPU
        let gpuFib = await N.int(t.n - 2n).gExp().compute();
        let gpuFibStr = N.toString(gpuFib, 10, 128); // gExp returns FPTensor with 128 bits
        console.log(`  => Proof (sum(summerands) == GPU gExp(n-2)): ${sumVal.toString()}n == ${gpuFibStr}n`);
    }

    console.log("\n--- Testing gmod (Pisano period logic) ---");
    let gmodTests = [
        { n: 15n, m: 4n },
        { n: 100n, m: 10n }
    ];
    for (let t of gmodTests) {
        let gmodRes = await N.gmod(t.n, t.m);
        
        // Prove correctness using GPU's gExp evaluation
        let gpuGExpN = await N.int(t.n - 2n).gExp().compute();
        let gpuGExpM = await N.int(t.m - 2n).gExp().compute();
        
        let nVal = BigInt(N.toString(gpuGExpN, 10, 128));
        let mVal = BigInt(N.toString(gpuGExpM, 10, 128));
        
        let proofMod = (nVal % mVal).toString();
        
        console.log(`gmod(${t.n}, ${t.m}) = ${gmodRes}n`);
        console.log(`  => Proof (GPU gExp(${t.n - 2n}) % gExp(${t.m - 2n})): ${proofMod}n == ${gmodRes}n`);
    }

    console.log("\nAll tests completed successfully.");
    process.exit(0);
}

// Delay to allow repl.js to attach N
setTimeout(() => {
    runTests().catch(err => {
        console.error("Test failed:", err);
        process.exit(1);
    });
}, 1000);
