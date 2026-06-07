// golden_calculus_test.js
// Tests gLog and gExp precision scaling against O(log N) Matrix Exponentiation

(async () => {
const target_n = 16;

// Golden Ratio constants (JavaScript 64-bit float precision baseline)
const phi = 1.618033988749895;
const log2_phi = Math.log2(phi); // 0.6942419136306174
const ln2 = Math.LN2; // 0.6931471805599453
const inv_ln2 = Math.LOG2E; // 1.4426950408889634

// Let's compute C using G = F_10 = 55
const G = 55;
const C = (Math.log2(G) / log2_phi) % 1; // Decimal part of log_Phi(G)

// Helper to convert JS float to AFP BigInt (128-bit precision as defined in repl.js)
function floatToAfpBigInt(f) {
    const intPart = BigInt(Math.floor(f));
    let fracPart = f - Math.floor(f);
    let fracBin = "";
    for(let i=0; i<128; i++) {
        fracPart *= 2;
        if(fracPart >= 1) { fracBin += "1"; fracPart -= 1; }
        else { fracBin += "0"; }
    }
    return (intPart << 128n) | BigInt('0b' + fracBin);
}

// We define our constants as FP tensors using BigInt conversion
const ln2_fp = N.fp(floatToAfpBigInt(ln2), {raw: true});
const inv_ln2_fp = N.fp(floatToAfpBigInt(inv_ln2), {raw: true});
const log2_phi_fp = N.fp(floatToAfpBigInt(log2_phi), {raw: true});
const c_fp = N.fp(floatToAfpBigInt(C), {raw: true});

const n_fp = N.fp(afp.fromInt(BigInt(target_n)), {raw: true});

console.log(`=== Numerak Level 4: Golden Calculus Scaling Benchmark ===`);
console.log(`Calculating gExp(${target_n}) ...`);
console.log(`C (Golden Decimal) = ${C}`);

function extractBigInt(gpuOutput) {
    let arr = gpuOutput;
    if (Array.isArray(gpuOutput) && gpuOutput.length > 0 && typeof gpuOutput[0] === 'object') {
        arr = gpuOutput[0].results || gpuOutput[0][Object.keys(gpuOutput[0])[0]];
    }
    if (typeof arr === 'bigint') return arr; // Already parsed by repl.js
    if (!Array.isArray(arr)) return 0n;
    
    let result = 0n;
    for (let i = 0; i < arr.length; i++) {
        result |= (BigInt(arr[i] >>> 0) << BigInt(i * 32));
    }
    // 2s complement if negative
    if ((arr[arr.length - 1] & 0x80000000) !== 0) {
        const totalBits = BigInt(arr.length * 32);
        const mask = (1n << totalBits) - 1n;
        result = -(((~result) & mask) + 1n);
    }
    return result;
}

async function computeWithRetry(tensorRef, retries = 5) {
    for (let i = 0; i < retries; i++) {
        const res = await tensorRef.compute();
        if (res !== undefined) return res;
        console.log(`[DEBUG] Server returned undefined (likely busy). Retrying in 1s...`);
        await new Promise(r => setTimeout(r, 1000));
    }
    throw new Error("Failed to compute after retries.");
}

async function globalComputeWithRetry(tensorRef, retries = 5) {
    for (let i = 0; i < retries; i++) {
        const res = await compute(tensorRef);
        if (res !== undefined) return res;
        console.log(`[DEBUG] Server returned undefined (likely busy). Retrying in 1s...`);
        await new Promise(r => setTimeout(r, 1000));
    }
    throw new Error("Failed to compute after retries.");
}

// 1. Compute gLog(N)
const glog_ast = c_fp.gLog(log2_phi_fp, c_fp, inv_ln2_fp); // Should equal 0 theoretically if testing inverse, let's just do n_fp
const glog_n_ast = n_fp.gLog(log2_phi_fp, c_fp, inv_ln2_fp);
const gpu_glog_res = await computeWithRetry(glog_n_ast);
console.log(`[DEBUG] gpu_glog_res:`, typeof gpu_glog_res === 'bigint' ? gpu_glog_res.toString() + 'n' : JSON.stringify(gpu_glog_res));
console.log(`[Golden Calculus] gLog(${target_n}) = ${afp.toString(extractBigInt(gpu_glog_res))}`);

// 2. Compute gExp(N)
const gexp_ast = n_fp.gExp(log2_phi_fp, c_fp, ln2_fp);
const gpu_result = await computeWithRetry(gexp_ast);
console.log(`[DEBUG] gpu_gexp_res:`, typeof gpu_result === 'bigint' ? gpu_result.toString() + 'n' : JSON.stringify(gpu_result));
const gexp_readable = afp.toString(extractBigInt(gpu_result));

console.log(`\n[Golden Calculus] gExp(${target_n}) = ${gexp_readable}`);

// 2. Compute F_N using Matrix Exponentiation
// M = [1 1]
//     [1 0]
function matMul(M1, M2) {
    return [
        builder.add(builder.fpMultiply(M1[0], M2[0]), builder.fpMultiply(M1[1], M2[2])),
        builder.add(builder.fpMultiply(M1[0], M2[1]), builder.fpMultiply(M1[1], M2[3])),
        builder.add(builder.fpMultiply(M1[2], M2[0]), builder.fpMultiply(M1[3], M2[2])),
        builder.add(builder.fpMultiply(M1[2], M2[1]), builder.fpMultiply(M1[3], M2[3]))
    ];
}

const one_fp = afp.fromInt(1n);
const zero_fp = afp.fromInt(0n);

let T = [ one_fp, one_fp, one_fp, zero_fp ];
let Result = [ one_fp, zero_fp, zero_fp, one_fp ];

let m = target_n + 10 - 8; // Adjust to match the ordinal offset from G=F_10
while (m > 0) {
    if (m % 2 === 1) Result = matMul(Result, T);
    if (m > 1) T = matMul(T, T);
    m = Math.floor(m / 2);
}

// Result[2] is F_N (adjusted for ordinal alignment)
const matrix_gpu_result = await globalComputeWithRetry(Result[2]);
console.log(`[DEBUG] matrix_gpu_result:`, typeof matrix_gpu_result === 'bigint' ? matrix_gpu_result.toString() + 'n' : JSON.stringify(matrix_gpu_result));
const matrix_readable = afp.toString(extractBigInt(matrix_gpu_result));

console.log(`[Matrix Exponent] F_N(baseline) = ${matrix_readable}`);

// Calculate delta
const delta = builder.subtract(gexp_ast.ref, Result[2]);
const delta_res = await globalComputeWithRetry(delta);
console.log(`[DEBUG] delta_res:`, typeof delta_res === 'bigint' ? delta_res.toString() + 'n' : JSON.stringify(delta_res));
let delta_bigint = extractBigInt(delta_res);
if (delta_bigint > (1n << 255n)) {
    delta_bigint = delta_bigint - (1n << 256n);
}
console.log(`\nDelta (Error): ${afp.toString(delta_bigint)}`);
})();
