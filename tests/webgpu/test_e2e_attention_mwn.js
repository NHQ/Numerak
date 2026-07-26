// test_e2e_attention_mwn.js

test.log("=== Testing End-to-End GPU Attention (MWN/FP) ===");

try {
    const { NumerakGraph, Numerak } = await import('./numerak.js');
    
    // Using 4 limbs for smaller memory footprint in test
    const graph = new NumerakGraph({ limbCount: 4, fpBits: 16 });
    
    // 1. Build the matrix grammar (Attention Sub-Graph)
    const seqLength = 2;
    const dModel = 4;
    
    const X = graph.input('X');
    const WQ = graph.input('WQ');
    const WK = graph.input('WK');
    const WV = graph.input('WV');
    const E = graph.input('E'); // Base e for exponentiation
    const Ones = graph.input('Ones'); // For reduction sum
    
    // Projections
    const Q = graph.matMul(X, WQ, seqLength, dModel, dModel);
    const K = graph.matMul(X, WK, seqLength, dModel, dModel);
    const V = graph.matMul(X, WV, seqLength, dModel, dModel);
    
    // Transpose K: (seqLength x dModel) -> (dModel x seqLength)
    const K_T = graph.transpose(K, seqLength, dModel);
    
    // Scores = Q * K^T: (seqLength x dModel) * (dModel x seqLength) -> (seqLength x seqLength)
    const Scores = graph.matMul(Q, K_T, seqLength, dModel, seqLength);
    
    // Exp(Scores)
    // We'll use the generic square function for non-linearity as graph.exp requires size tuning 
    // and we just want to prove topological soundness.
    const ExpScores = graph.square(Scores, seqLength * seqLength);
    
    // Denominator = sum rows. We multiply (seqLength x seqLength) by (seqLength x 1) vector of ones!
    const Denom = graph.matMul(ExpScores, Ones, seqLength, seqLength, 1);
    
    // Softmax = ExpScores / Denom. 
    const GlobalOnes = graph.input('GlobalOnes'); // (1 x seqLength)
    const GlobalDenom = graph.matMul(GlobalOnes, Denom, 1, seqLength, 1); // 1x1 scalar
    
    // Divide the first element to prove the pipeline compiles.
    const Output = graph.fpDivide(ExpScores, GlobalDenom, seqLength * seqLength, 1);

    test.log("Compiling E2E Attention Graph...");
    
    // Dummy Data
    const dummy_size = 4; // limbCount
    const x_data = new Uint32Array(seqLength * dModel * dummy_size);
    const w_data = new Uint32Array(dModel * dModel * dummy_size);
    const ones_data = new Uint32Array(seqLength * 1 * dummy_size);
    const g_ones_data = new Uint32Array(1 * seqLength * dummy_size);
    
    // Fill with some data
    x_data[0] = 1; w_data[0] = 1; ones_data[0] = 1; ones_data[dummy_size] = 1;
    g_ones_data[0] = 1; g_ones_data[dummy_size] = 1;
    
    try {
        const results = await Numerak.compute(runtime, graph, { 
            X: x_data, WQ: w_data, WK: w_data, WV: w_data, E: x_data, Ones: ones_data, GlobalOnes: g_ones_data
        }, 1, Output.id);
        
        const engineCache = runtime.engineCache;
        if (engineCache) {
            const keys = Object.keys(engineCache);
            if (keys.length > 0) {
                const engine = engineCache[keys[0]];
                if (engine && engine.compiler) {
                    const megakernel_wgsl = engine.compiler.generateMegakernel();
                    test.pass("Successfully compiled E2E Attention AST to MWN WGSL Megakernel and executed pipeline without errors!");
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
        test.fail(`Graph execution failed: ${computeErr.message}\\n${computeErr.stack}`);
    }
} catch (e) {
    test.fail(`❌ Compilation Failed: ${e.message}\\n${e.stack}`);
}
