const { NumerakGraph, Numerak } = await import('./numerak.js');
const { MultiWordNumber } = await import('./multi_word_number.js');

const LIMB_COUNT = 8;
const FP_BITS = 128;

try {
    const graph = new NumerakGraph({ limbCount: LIMB_COUNT, fpBits: FP_BITS });

    const rowsA = 2;
    const colsA = 4;
    const colsB = 4;

    const X = graph.input('X');
    const W = graph.input('W');
    const Q = graph.matMul(X, W, rowsA, colsA, colsB);

    const x_data = new Uint32Array(rowsA * colsA * LIMB_COUNT);
    const w_data = new Uint32Array(colsA * colsB * LIMB_COUNT);
    
    function createMWN(val) {
        const m = new Uint32Array(LIMB_COUNT);
        m[0] = Math.floor(val);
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

    const cpuX = fillTensor(x_data, rowsA, colsA, i => i + 1); 
    const cpuW = fillTensor(w_data, colsA, colsB, i => 2); 

    const ZERO_MWN = new MultiWordNumber(new Uint32Array(LIMB_COUNT));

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

    function cpuMatMul(A, B, rA, cA_rB, cB) {
        let out = [];
        for (let r = 0; r < rA; r++) {
            for (let c = 0; c < cB; c++) {
                let sum = ZERO_MWN.clone();
                for (let k = 0; k < cA_rB; k++) {
                    const a = A[r * cA_rB + k];
                    const b = B[k * cB + c];
                    const p = cpuFPMul(a, b, FP_BITS); 
                    sum = sum.add(p);
                }
                out.push(sum);
            }
        }
        return out;
    }

    const cpuOutput = cpuMatMul(cpuX, cpuW, rowsA, colsA, colsB);

    test.log("Executing GPU Megakernel...");
    
    async function getGPUTensor(nodeId) {
        const res = await Numerak.compute(runtime, graph, { 
            X: x_data, W: w_data
        }, 1, nodeId);
        
        return res[0].results; // Float32Array or Uint32Array depending on engine
    }

    const outputData = await getGPUTensor(Q.id);

    // Validate
    let errors = 0;
    for (let i = 0; i < cpuOutput.length; i++) {
        const gpuMWN = new MultiWordNumber(Array.from(outputData.slice(i * LIMB_COUNT, (i + 1) * LIMB_COUNT)));
        const cpuMWN = cpuOutput[i];
        
        const diff = gpuMWN.toBigInt() - cpuMWN.toBigInt();
        if (diff !== 0n) {
            test.fail(`Mismatch at index ${i}: CPU=${cpuMWN.toBigInt()}, GPU=${gpuMWN.toBigInt()}`);
            errors++;
            if (errors > 10) break;
        }
    }

    if (errors === 0) {
        test.log("✅ Validation Passed: GPU Output Matches CPU.");
        test.pass();
    }
} catch (e) {
    test.fail("❌ Test execution failed: " + e.stack);
}
