// test_dl_gpu_megakernel.js

test.log("=== Testing GPU Deep Learning Megakernel Compilation ===");

try {
    const { NumerakGraph, Numerak } = await import('./numerak.js');
    
    // 1. Build the graph
    const graph = new NumerakGraph({ limbCount: 257, fpBits: 0, pbaType: 'ORDINAL_BASE_PHI' });
    
    const X = graph.input('X');
    const W = graph.input('W');
    const Y_linear = graph.pbaMatMul(X, W, 1, 4, 4);
    
    const Y_relu = graph.pbaReLU(Y_linear, 4);
    
    const Denom = graph.pbaAlgebraicSoftmax(Y_relu, 4);
    
    const AttentionOut = graph.pbaZeckendorfDiv(Y_relu, Denom, 4);

    test.log("Compiling Deep Learning Graph...");
    
    const dummy_data = new Uint32Array(257);
    // Initialize with some non-zero data just so it computes something
    dummy_data[0] = 1;
    dummy_data[1] = 2;
    dummy_data[2] = 3;
    
    try {
        const results = await Numerak.compute(runtime, graph, { X: dummy_data, W: dummy_data }, 1, AttentionOut.id);
        
        const engineCache = runtime.engineCache;
        if (engineCache) {
            const keys = Object.keys(engineCache);
            if (keys.length > 0) {
                const engine = engineCache[keys[0]];
                if (engine && engine.compiler) {
                    const megakernel_wgsl = engine.compiler.generateMegakernel();
                    test.pass("Successfully Compiled AST to WGSL Megakernel and executed pipeline without register limits error!");
                    test.log("\\n--- MEGAKERNEL SNIPPET ---");
                    test.log(megakernel_wgsl.substring(0, 500) + "... (truncated)");
                } else {
                    test.fail("Engine or compiler missing in cache.");
                }
            } else {
                test.fail("Engine cache is empty.");
            }
        } else {
            test.fail("No engine cache found.");
        }
    } catch (computeErr) {
        test.fail(`Graph execution failed: ${computeErr.message}`);
    }
} catch (e) {
    test.fail(`❌ Compilation Failed: ${e.message}`);
}
