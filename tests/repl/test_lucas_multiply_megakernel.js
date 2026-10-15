import { NumerakMathAPI } from '../../numerak.js';
import { NumerakEngineV2 } from '../../engine_v2.js';
import { GoldenDorf } from '../../engine/GoldenDorf.js';
import { processRegistry } from '../../engine/ProcessRegistry.js';
import { LucasMultiplyPipelineProcess } from '../../engine/processes/LucasMultiplyPipelineProcess.js';

processRegistry.register('lucas_multiply_pipeline', LucasMultiplyPipelineProcess);

async function testMegakernel() {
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
    
    // A = F_8 + F_5 (21 + 5 = 26)
    // B = F_6 + F_3 (8 + 2 = 10)
    // A * B = 260.
    
    let a_roots = [8, 5];
    let b_roots = [6, 3];
    
    // Construct PBA words (32-bit blocks)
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
    // We use generic empty tensors so we don't accidentally treat them as a single large number
    let A_id = N.builder.input('input_A');
    let B_id = N.builder.input('input_B');
    
    let acc_id = N.builder.addNode('lucas_multiply_pipeline', [A_id, B_id], { maxBins: max_bins });
    
    try {
        let res = await N.computeOverride({ id: acc_id.id }, { [A_id.id]: a_data, [B_id.id]: b_data }, 1);
        
        console.log("Digits extracted:");
        console.log(res.data.slice(0, 10));
        /*
        let { GoldenAST } = await import('../../engine/CalculusParser.js');
        let dorf = new GoldenDorf(acc_roots.map(n => {
            let ast = new GoldenAST();
            ast.set(1, n);
            return ast;
        }));
        console.log("Integer value:", dorf.getBigIntValue());
        */
        
    } catch(err) {
        console.error("Error:", err);
    }
}

testMegakernel();
