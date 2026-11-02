import { NumerakMathAPI } from '../../numerak.js';
import { NumerakEngineV2 } from '../../engine_v2.js';
import { GoldenDorf } from '../../engine/GoldenDorf.js';
import { processRegistry } from '../../engine/ProcessRegistry.js';
import { LucasDividePipelineProcess } from '../../engine/processes/LucasDividePipelineProcess.js';

processRegistry.register('lucas_divide_pipeline', LucasDividePipelineProcess);
processRegistry.register('LucasDividePipelineProcess', LucasDividePipelineProcess);

async function testMegakernelDivide() {
    let N = new NumerakMathAPI();
    const http = await import('http');
    
    // Bind the RPC compute function for this specific math instance
    N.computeOverride = async (tensorRef, dataInputs = {}, batchSize = 1) => {
        return new Promise((resolve, reject) => {
            const execGraph = N.builder.optimize([tensorRef.id], { treeShake: true });
            const payload = JSON.stringify({
                isNumerakRpc: true,
                async: true,
                runtime: "rpc",
                nodes: execGraph.nodes,
                constants: execGraph.constants,
                options: execGraph.options,
                nodeCounter: execGraph.nodeCounter,
                finalOutputId: tensorRef.id,
                dataInputs: dataInputs,
                batchSize: batchSize
            }, (k, v) => {
                if (typeof v === 'bigint') return v.toString() + 'n';
                if (v instanceof Float64Array || v instanceof Float32Array || v instanceof Uint32Array) {
                    return Array.from(v);
                }
                return v;
            });
            const base64Payload = Buffer.from(payload).toString('base64');
            const req = http.request({
                hostname: 'localhost', port: 8080, path: '/run', method: 'POST',
                headers: { 'Content-Type': 'text/plain', 'Content-Length': Buffer.byteLength(base64Payload) }
            }, res => {
                let data = '';
                res.on('data', chunk => {
                    let text = chunk.toString();
                    data += text;
                    console.log("[HTTP Chunk]", text);
                });
                res.on('end', () => {
                    try {
                        let parsedResult = undefined;
                        const lines = data.split('\n');
                        for (const line of lines) {
                            if (line.includes('GPU_RAW_BUFFER:')) {
                                let jsonStr = line.split('GPU_RAW_BUFFER:')[1].trim();
                                let arr = JSON.parse(jsonStr);
                                parsedResult = { data: new Uint32Array(arr) };
                            }
                        }
                        if (parsedResult) resolve(parsedResult);
                        else reject(new Error("No GPU_RAW_BUFFER in response:\n" + data));
                    } catch (e) {
                        reject(e);
                    }
                });
            });
            req.on('error', reject);
            req.write(base64Payload);
            req.end();
        });
    };
    
    // Dividend A: 260 = F_13(233) + F_8(21) + F_5(5) + F_2(1)
    // Divisor  B: 26  = F_8(21) + F_5(5)
    // Expected Q: 10  = F_6(8) + F_3(2)
    
    let a_roots = [13, 8, 5, 2];
    let b_roots = [8, 5];
    
    let max_bins = 1024;
    let limbCount = Math.ceil(max_bins / 32);
    
    let a_data = new Uint32Array(limbCount);
    for (let r of a_roots) {
        let word = Math.floor(r / 32);
        let bit = r % 32;
        a_data[word] |= (1 << bit);
    }
    
    let b_data = new Uint32Array(limbCount);
    for (let r of b_roots) {
        let word = Math.floor(r / 32);
        let bit = r % 32;
        b_data[word] |= (1 << bit);
    }

    let A_id = N.builder.input('input_A');
    let B_id = N.builder.input('input_B');
    
    let q_id = N.builder.lucasDivide(A_id, B_id, { maxBins: max_bins });
    
    try {
        console.log("Submitting Lucas Divide graph to GPU VM (260 / 26)...");
        let res = await N.computeOverride({ id: q_id.id }, { [A_id.id]: a_data, [B_id.id]: b_data }, 1);
        
        console.log("Raw GPU Buffer output (limbs 0..10):");
        console.log(res.data.slice(0, 10));

        // Decode roots from output buffer
        let outRoots = [];
        for (let w = 0; w < res.data.length; w++) {
            let word = res.data[w];
            if (word === 0) continue;
            for (let b = 0; b < 32; b++) {
                if ((word & (1 << b)) !== 0) {
                    outRoots.push(w * 32 + b);
                }
            }
        }
        outRoots.sort((a, b) => b - a);
        console.log("Decoded Quotient Roots:", outRoots);
        
        // Evaluate BigInt value using Fibonacci
        let fibs = [0n, 1n, 1n];
        for (let i = 3; i <= max_bins; i++) fibs.push(fibs[i-1] + fibs[i-2]);
        let totalVal = 0n;
        for (let r of outRoots) {
            if (r < fibs.length) totalVal += fibs[r];
        }
        console.log(`Evaluated Quotient Value: ${totalVal}n (Expected: 10n)`);
        
        if (totalVal === 10n) {
            console.log("SUCCESS: 260 / 26 = 10 perfectly matches on GPU!");
        } else {
            console.error(`FAILURE: Expected 10n, got ${totalVal}n`);
        }
    } catch(err) {
        console.error("Error executing Lucas Divide Megakernel:", err);
    }
}

testMegakernelDivide();
