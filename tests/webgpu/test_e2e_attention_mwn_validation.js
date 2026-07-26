// test_e2e_attention_mwn_validation.js
// Ground-truths the GPU E2E Attention graph against CPU native MultiWordNumber arithmetic.

test.log("=== Mathematical Validation of E2E GPU Attention (MWN/FP) ===");

try {
    const { NumerakGraph, Numerak } = await import('./numerak.js');
    const { MultiWordNumber } = await import('./multi_word_number.js');

    const LIMB_COUNT = 4;
    const FP_BITS = 16;
    const seqLength = 2;
    const dModel = 4;

    const graph = new NumerakGraph({ limbCount: LIMB_COUNT, fpBits: FP_BITS });

    // --- 1. GPU Graph Architecture ---
    const X = graph.input('X');
    const WQ = graph.input('WQ');
    const WK = graph.input('WK');
    const WV = graph.input('WV');
    const Ones = graph.input('Ones'); 

    const Q = graph.matMul(X, WQ, seqLength, dModel, dModel);
    const K = graph.matMul(X, WK, seqLength, dModel, dModel);
    const V = graph.matMul(X, WV, seqLength, dModel, dModel);
    
    const K_T = graph.transpose(K, seqLength, dModel);
    const Scores = graph.matMul(Q, K_T, seqLength, dModel, seqLength);
    
    // We used square for exp surrogate
    const ExpScores = graph.square(Scores, seqLength * seqLength);
    
    const Denom = graph.matMul(ExpScores, Ones, seqLength, seqLength, 1);
    const GlobalOnes = graph.input('GlobalOnes'); 
    const GlobalDenom = graph.matMul(GlobalOnes, Denom, 1, seqLength, 1);
    
    const Output = graph.fpDivide(ExpScores, GlobalDenom, seqLength * seqLength, 1);

    // --- 2. Data Generation ---
    // Generate distinct values so it's not just a trivial array of 1s
    const x_data = new Uint32Array(seqLength * dModel * LIMB_COUNT);
    const wq_data = new Uint32Array(dModel * dModel * LIMB_COUNT);
    const wk_data = new Uint32Array(dModel * dModel * LIMB_COUNT);
    const wv_data = new Uint32Array(dModel * dModel * LIMB_COUNT);
    const ones_data = new Uint32Array(seqLength * 1 * LIMB_COUNT);
    const g_ones_data = new Uint32Array(1 * seqLength * LIMB_COUNT);
    
    const ZERO_MWN = new MultiWordNumber(new Uint32Array(LIMB_COUNT));

    function createMWN(val) {
        const m = new Uint32Array(LIMB_COUNT);
        m[0] = Math.floor(val * (1 << FP_BITS));
        return new MultiWordNumber(m);
    }
    
    function fillTensor(data, rows, cols, valGen) {
        let mwns = [];
        for (let i = 0; i < rows * cols; i++) {
            const m = createMWN(valGen(i));
            data.set(m.limbs, i * LIMB_COUNT);
            mwns.push(m);
        }
        return mwns;
    }

    const cpuX = fillTensor(x_data, seqLength, dModel, i => (i+1)*0.1); 
    const cpuWQ = fillTensor(wq_data, dModel, dModel, i => 0.5); 
    const cpuWK = fillTensor(wk_data, dModel, dModel, i => 0.5); 
    const cpuWV = fillTensor(wv_data, dModel, dModel, i => 0.5); 
    
    // Copy the filled data back to the flat arrays so the GPU uses the EXACT same data
    for (let i = 0; i < seqLength * dModel; i++) {
        const m = createMWN((i+1)*0.1);
        x_data.set(m.limbs, i * LIMB_COUNT);
    }
    for (let i = 0; i < dModel * dModel; i++) {
        const m = createMWN(0.5);
        wq_data.set(m.limbs, i * LIMB_COUNT);
        wk_data.set(m.limbs, i * LIMB_COUNT);
        wv_data.set(m.limbs, i * LIMB_COUNT);
    }
    const cpuOnes = fillTensor(ones_data, seqLength, 1, i => 1.0); 
    const cpuGOnes = fillTensor(g_ones_data, 1, seqLength, i => 1.0);

    // --- 3. CPU Ground Truthing ---
    function bigIntToMWN(res) {
        const limbs = new Uint32Array(LIMB_COUNT);
        let temp = res < 0n ? -res : res;
        for (let i = 0; i < LIMB_COUNT; i++) {
            limbs[i] = Number(temp & 0xFFFFFFFFn);
            temp >>= 32n;
        }
        return new MultiWordNumber(limbs);
    }

    function cpuFPMul(aMWN, bMWN, fpBits) {
        const a = aMWN.toBigInt();
        const b = bMWN.toBigInt();
        const res = (a * b) >> BigInt(fpBits);
        return bigIntToMWN(res);
    }

    function cpuMatMul(A, B, rowsA, colsA_rowsB, colsB) {
        let out = [];
        for (let r = 0; r < rowsA; r++) {
            for (let c = 0; c < colsB; c++) {
                let sum = ZERO_MWN.clone();
                for (let k = 0; k < colsA_rowsB; k++) {
                    const a = A[r * colsA_rowsB + k];
                    const b = B[k * colsB + c];
                    const p = cpuFPMul(a, b, FP_BITS); 
                    sum = sum.add(p);
                }
                out.push(sum);
            }
        }
        return out;
    }

    function cpuTranspose(A, rows, cols) {
        let out = new Array(rows * cols);
        for (let r = 0; r < rows; r++) {
            for (let c = 0; c < cols; c++) {
                out[c * rows + r] = A[r * cols + c];
            }
        }
        return out;
    }

    const cpuQ = cpuMatMul(cpuX, cpuWQ, seqLength, dModel, dModel);
    const cpuK = cpuMatMul(cpuX, cpuWK, seqLength, dModel, dModel);
    const cpuK_T = cpuTranspose(cpuK, seqLength, dModel);
    const cpuScores = cpuMatMul(cpuQ, cpuK_T, seqLength, dModel, seqLength);
    const cpuExpScores = cpuScores.map(s => cpuFPMul(s, s, FP_BITS));
    const cpuDenom = cpuMatMul(cpuExpScores, cpuOnes, seqLength, seqLength, 1);
    const cpuGlobalDenom = cpuMatMul(cpuGOnes, cpuDenom, 1, seqLength, 1);
    
    function cpuFPDivide(aMWN, bMWN, fpBits) {
        const a = aMWN.toBigInt();
        const b = bMWN.toBigInt();
        if (b === 0n) throw new Error("Division by zero in CPU ground truth");
        // FP division: (a << fpBits) / b
        const res = (a << BigInt(fpBits)) / b;
        
        // Convert BigInt back to MWN
        const limbs = new Uint32Array(LIMB_COUNT);
        let temp = res < 0n ? -res : res;
        for (let i = 0; i < LIMB_COUNT; i++) {
            limbs[i] = Number(temp & 0xFFFFFFFFn);
            temp >>= 32n;
        }
        return new MultiWordNumber(limbs);
    }

    const cpuOutput = cpuExpScores.map(s => cpuFPDivide(s, cpuGlobalDenom[0], FP_BITS));

    test.log("Executing GPU Megakernel...");
    
    // --- 4. GPU Execution & Assertion ---
    async function getGPUTensor(nodeId) {
        const res = await Numerak.compute(runtime, graph, { 
            X: x_data, WQ: wq_data, WK: wk_data, WV: wv_data, Ones: ones_data, GlobalOnes: g_ones_data
        }, 1, nodeId);
        
        const instructionsStr = Array.from(res.instructions).join(', ');
        return res[0].results;
    }

    function bufferToMWNArray(buffer, numElements) {
        const out = [];
        for (let i = 0; i < numElements; i++) {
            const limbs = buffer.slice(i * LIMB_COUNT, (i + 1) * LIMB_COUNT);
            out.push(new MultiWordNumber(limbs));
        }
        return out;
    }

    const gpuQ = bufferToMWNArray(await getGPUTensor(Q.id), seqLength * dModel);
    const gpuK = bufferToMWNArray(await getGPUTensor(K.id), seqLength * dModel);
    const gpuK_T = bufferToMWNArray(await getGPUTensor(K_T.id), dModel * seqLength);
    const gpuScores = bufferToMWNArray(await getGPUTensor(Scores.id), seqLength * seqLength);
    const gpuExpScores = bufferToMWNArray(await getGPUTensor(ExpScores.id), seqLength * seqLength);
    const gpuGlobalDenom = bufferToMWNArray(await getGPUTensor(GlobalDenom.id), 1);
    const gpuOutput = bufferToMWNArray(await getGPUTensor(Output.id), seqLength * seqLength);

    function compareTensors(name, cpuT, gpuT) {
        const errors = [];
        for (let i = 0; i < cpuT.length; i++) {
            if (cpuT[i].compareTo(gpuT[i]) !== 0) {
                errors.push(`Mismatch in ${name}[${i}]: CPU=${cpuT[i].toString()}, GPU=${gpuT[i].toString()}`);
            }
        }
        return errors.length > 0 ? errors.join('\n') : null;
    }

    const errors = [];
    errors.push(compareTensors('Q', cpuQ, gpuQ));
    errors.push(compareTensors('K', cpuK, gpuK));
    errors.push(compareTensors('K_T', cpuK_T, gpuK_T));
    errors.push(compareTensors('Scores', cpuScores, gpuScores));
    errors.push(compareTensors('ExpScores', cpuExpScores, gpuExpScores));
    errors.push(compareTensors('GlobalDenom', cpuGlobalDenom, gpuGlobalDenom));
    errors.push(compareTensors('Output', cpuOutput, gpuOutput));
    
    const actualErrors = errors.filter(e => e !== null);
    if (actualErrors.length > 0) {
        test.fail(`Validation Failed:\n${actualErrors.join('\n')}`);
    } else {
        test.pass(`[SUCCESS] Mathematical Validation Passed! Evaluated ${seqLength*seqLength} E2E Attention Fixed-Point Tensors on GPU & CPU.`);
    }

} catch (e) {
    test.fail(`❌ Validation Failed: ${e.message}\\n${e.stack}`);
}
