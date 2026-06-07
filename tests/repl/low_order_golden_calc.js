// ============================================================================
// CONFIGURATION VARIABLES
// Change these values to test different precision bounds and inputs
// ============================================================================
const BIT_PRECISION = 128;   // Try 64, 128, 256
const FIB_G_INDEX   = 10;    // N value for G (F_10 = 55)
const TEST_N        = 5;     // Test calculating gExp(5)
// ============================================================================

async function runTest() {
    // afp, builder, N, and compute are provided by the REPL context

    
    // Constant for Log2(e) mapped to fixed point
    function floatToAfpBigInt(f) {
        const intPart = BigInt(Math.floor(f));
        let fracPart = f - Math.floor(f);
        let fracBin = "";
        for(let i=0; i<BIT_PRECISION; i++) {
            fracPart *= 2;
            if(fracPart >= 1) { fracBin += "1"; fracPart -= 1; }
            else { fracBin += "0"; }
        }
        return (intPart << BigInt(BIT_PRECISION)) | BigInt('0b' + fracBin);
    }
    const inv_ln2_fp = builder.tensor(floatToAfpBigInt(Math.LOG2E));

    console.log(`\n======================================================`);
    console.log(`  Low Order Golden Calc Test`);
    console.log(`  Precision: ${BIT_PRECISION} bits`);
    console.log(`  G Index: F_${FIB_G_INDEX}`);
    console.log(`  Test N: ${TEST_N}`);
    console.log(`======================================================\n`);

    // 1. Setup exact baseline calculations using JavaScript Number/BigInt
    const phi_exact = 1.618033988749895;
    const log2_phi_exact = Math.log2(phi_exact);
    
    function fib(n) {
        let a = 0, b = 1, temp;
        for (let i = 0; i < n; i++) { temp = a; a = b; b = temp + b; }
        return a;
    }
    
    const G_exact = fib(FIB_G_INDEX); // F_10 = 55
    const F_prev_exact = fib(FIB_G_INDEX - 1); // F_9 = 34
    const phi_approx = G_exact / F_prev_exact; // 55 / 34 = 1.617647...
    const log2_G_exact = Math.log2(G_exact);
    const log2_phi_approx = Math.log2(phi_approx);
    
    const C_exact = (log2_G_exact / log2_phi_approx) % 1;
    const gExp_N_exact = Math.pow(2, (TEST_N + C_exact) * log2_phi_approx);
    
    console.log(`--- [EXPECTED VALUES (JS Float64)] ---`);
    console.log(`  G (F_${FIB_G_INDEX})   = ${G_exact}`);
    console.log(`  Phi_approx = ${phi_approx.toFixed(8)}`);
    console.log(`  log2(G)    = ${log2_G_exact.toFixed(8)}`);
    console.log(`  log2(Phi)  = ${log2_phi_approx.toFixed(8)}`);
    console.log(`  C          = ${C_exact.toFixed(8)}`);
    console.log(`  gExp(${TEST_N})    = ${gExp_N_exact.toFixed(8)}\n`);

    // 2. Build GPU Graph Nodes
    const F_G_ast = builder.tensor(floatToAfpBigInt(G_exact));
    const F_prev_ast = builder.tensor(floatToAfpBigInt(F_prev_exact));
    
    // $\Phi = F_G / F_{G-1}$
    const phi_ast = builder.fpDivide(F_G_ast, F_prev_ast);
    const log2_phi_ast = builder.fpLog2(phi_ast, inv_ln2_fp);
    
    // log2(G)
    const log2_G_ast = builder.fpLog2(F_G_ast, inv_ln2_fp);
    
    // C = (log2(G) / log2_phi) % 1
    const logPhi_G_ast = builder.fpDivide(log2_G_ast, log2_phi_ast);

    // gExp(N) = 2^{((N + C) \cdot \log_2(\Phi))}
    const N_ast = builder.tensor(floatToAfpBigInt(TEST_N));
    
    // Wait for executions and extract BigInts
    async function evaluateNode(astNode) {
        // We'll run them sequentially so we don't build one monolithic shader
        return extractBigInt(await compute(astNode));
    }

    function extractBigInt(gpuOutput) {
        let arr = gpuOutput;
        if (Array.isArray(gpuOutput) && gpuOutput.length > 0 && typeof gpuOutput[0] === 'object') {
            const keys = Object.keys(gpuOutput[0]).filter(k => k !== 'job_id');
            arr = gpuOutput[0].results || gpuOutput[0][keys[0]];
        }
        if (typeof arr === 'bigint') return arr; 
        if (!Array.isArray(arr)) return 0n;
        
        let result = 0n;
        for (let i = 0; i < arr.length; i++) {
            result |= (BigInt(arr[i] >>> 0) << BigInt(i * 32));
        }
        return result;
    }

    const FP_MASK = (1n << BigInt(BIT_PRECISION)) - 1n;

    console.log(`--- [GPU EXECUTIONS] ---`);
    
    const phi_res = await evaluateNode(phi_ast);
    console.log(`[GPU] Phi_approx:   ${afp.toString(phi_res)}`);
    
    const log2_phi_res = await evaluateNode(log2_phi_ast);
    console.log(`[GPU] log2(Phi):    ${afp.toString(log2_phi_res)}`);
    
    const log2_G_res = await evaluateNode(log2_G_ast);
    console.log(`[GPU] log2(G):      ${afp.toString(log2_G_res)}`);

    const logPhi_G_res = await evaluateNode(logPhi_G_ast);
    const logPhi_G_string = afp.toString(logPhi_G_res);
    console.log(`[GPU] log2(G)/log2(Phi): ${logPhi_G_string}`);
    
    const C_bigint = logPhi_G_res & FP_MASK; 
    console.log(`[GPU] C (extracted): ${afp.toString(C_bigint)}`);

    // Complete gExp(N) calculation using intermediate extracted constants
    // By passing back constants, we keep the shader sizes tiny to bypass any supposed complexity limits
    const C_ast = builder.tensor(C_bigint);
    const log2_phi_const = builder.tensor(log2_phi_res);
    
    // exponent = (N + C) * log2(Phi)
    const N_plus_C = builder.add(N_ast, C_ast);
    const exp_ast = builder.fpMultiply(N_plus_C, log2_phi_const);
    const exp_res = await evaluateNode(exp_ast);
    console.log(`[GPU] Exponent:     ${afp.toString(exp_res)}`);
    
    const int_part = Number((exp_res >> BigInt(BIT_PRECISION)) & 0xFFFFFFFFn);
    const frac_part = exp_res & FP_MASK;
    
    // JS side 2^x reconstruction for the fractional part since WGSL fpPow2 isn't fully robust
    const frac_float = Number(frac_part) / Math.pow(2, BIT_PRECISION);
    const gExp_float = Math.pow(2, int_part) * Math.pow(2, frac_float);
    
    console.log(`\n--- [RESULTS] ---`);
    console.log(`  gExp(${TEST_N}) Expected: ${gExp_N_exact.toFixed(8)}`);
    console.log(`  gExp(${TEST_N}) GPU:      ${gExp_float.toFixed(8)}`);
    console.log(`  Delta:            ${Math.abs(gExp_N_exact - gExp_float)}`);
}

runTest().catch(err => console.error("Test failed:", err));
