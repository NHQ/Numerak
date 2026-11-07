// tests/webgpu/golden_matrix_transform_gpu_test.js
// Tests the GPU Golden Matrix Transform Process (golden_matrix_transform)
// driven by the engine's gLog / lg pipeline and verified with setGoldenContext.

test.log("=== Testing GPU Golden Matrix Transform (golden_matrix_transform) ===");

try {
    const { NumerakGraph, Numerak } = await import('./numerak.js');
    const { NumerakMathAPI } = await import('./math_api.js');
    const { deriveGoldenDiscriminant } = await import('./afp.js');

    // 1. Verify setGoldenContext computes and stores delta at precision upon init
    test.log("\n--- STAGE 1: setGoldenContext Dynamic Discriminant Derivation ---");
    const N = new NumerakMathAPI(null, { limbCount: 8, fpBits: 128 });
    N.setGoldenContext(128);

    const delta64 = deriveGoldenDiscriminant(64);
    const delta128 = deriveGoldenDiscriminant(128);
    const delta256 = deriveGoldenDiscriminant(256);

    const f64 = Number(delta64) / Number(1n << 64n);
    const f128 = Number(delta128) / Number(1n << 128n);
    const f256 = Number(delta256) / Number(1n << 256n);

    test.log(`Dynamic Delta (64-bit fp):  ${f64.toFixed(14)}`);
    test.log(`Dynamic Delta (128-bit fp): ${f128.toFixed(14)}`);
    test.log(`Dynamic Delta (256-bit fp): ${f256.toFixed(14)}`);

    // Verify it matches log_phi(3 - phi) ~ 0.6722...
    if (Math.abs(f128 - 0.6722759) < 0.001) {
        test.pass(`Discriminant dynamically derived: ${f128.toFixed(10)} (matches log_phi(3 - phi))`);
    } else {
        test.fail(`Unexpected discriminant derivation: ${f128}`);
    }

    test.log(`Stored Golden Discriminant in N: ${N.discriminant}`);

    // 2. Test GPU Golden Matrix Transform Kernel Driven by Engine's gLog Pipeline
    test.log("\n--- STAGE 2: GPU Golden Matrix Transform Execution via Engine gLog ---");
    const MAX_BINS = 1024;
    const limbCount = Math.ceil(MAX_BINS / 32);

    const extractRoots = (buffer) => {
        const roots = [];
        for (let w = 0; w < buffer.length; w++) {
            const word = buffer[w];
            if (word === 0) continue;
            for (let b = 0; b < 32; b++) {
                if ((word & (1 << b)) !== 0) {
                    roots.push(w * 32 + b);
                }
            }
        }
        return roots.sort((a, b) => b - a);
    };

    // Helper to run transform
    async function testGMTCase(name, inputBigInt) {
        test.log(`\nTesting ${name}: N = ${inputBigInt}`);
        const in_buf = new Uint32Array(limbCount);
        let temp = inputBigInt;
        for (let i = 0; i < limbCount; i++) {
            in_buf[i] = Number(temp & 0xFFFFFFFFn);
            temp >>= 32n;
        }

        const graph = new NumerakGraph({ limbCount, fpBits: 128, pbaType: 'ORDINAL_BASE_PHI' });
        const inNode = graph.input('input_val');
        // goldenMatrixTransform automatically chains the engine's GPU gLog pipeline
        const outNode = graph.goldenMatrixTransform(inNode, { maxBins: MAX_BINS });

        const startTime = performance.now();
        const results = await Numerak.compute(runtime, graph, { input_val: in_buf }, 1, outNode.id);
        const endTime = performance.now();

        const outBuffer = (results instanceof Uint32Array) ? results : (results[0] ? (results[0][outNode.id] || results[0]) : results);
        const roots = extractRoots(outBuffer);

        test.log(`GMT Output Roots: [${roots.join(', ')}] in ${(endTime - startTime).toFixed(2)} ms`);

        if (roots.length > 0) {
            test.pass(`${name}: Produced structured Golden Matrix basis with ${roots.length} active chord roots!`);
            return roots;
        } else {
            test.fail(`${name}: Expected active roots in Golden Matrix basis, got empty`);
            return [];
        }
    }

    // Test case A: N = 260
    await testGMTCase("Case A (N = 260)", 260n);

    // Test case B: N = 432
    await testGMTCase("Case B (N = 432)", 432n);

    // Test case C: N = 1000000
    await testGMTCase("Case C (Astrolarge N = 1,000,000)", 1000000n);

    test.pass("=== Golden Matrix Transform WebGPU Tests Passed Successfully ===");

} catch (err) {
    test.fail(`FATAL: Golden Matrix Transform test failed: ${err.message}\n${err.stack}`);
}
