const repl = require('repl');
const http = require('http');

console.log("==================================================");
console.log(" Numerak Local REPL with WebGPU RPC Connected.");
console.log(" You can now require() Node modules and read files!");
console.log(" Example: const fs = require('fs')");
console.log("          await compute(builder.add(123n, 456n))");
console.log("==================================================\n");

// Dynamically import numerak.js into the Node environment
import('./numerak.js').then(async ({ NumerakGraph, NumerakMathAPI }) => {
    
    const r = repl.start({ prompt: 'numerak> ' });
    
    // Inject the math API first, which creates its own builder
    r.context.math = new NumerakMathAPI(null, { limbCount: 8, fpBits: 128 });
    
    // Alias the builder so direct builder access works
    r.context.builder = r.context.math.builder;
    
    // Inject AFP
    const afpModule = await import('./afp.js');
    const AstrolargeFixedPointAdapter = afpModule.default || afpModule.AstrolargeFixedPointAdapter;
    r.context.AstrolargeFixedPointAdapter = AstrolargeFixedPointAdapter;
    r.context.afp = new AstrolargeFixedPointAdapter({ precision: 128 });
    
    // Inject the RPC compute function
    r.context.math.computeOverride = async (tensorRef, dataInputs = {}, batchSize = 1) => r.context.compute(tensorRef, dataInputs, batchSize);
    r.context.compute = async (tensorRef, dataInputs = {}, batchSize = 1) => {
        return new Promise((resolve, reject) => {
            // Run Tree-Shaking Optimizer
            const execGraph = r.context.math.builder.optimize([tensorRef.id], { treeShake: true });
            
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
                    return Array.from(v); // Convert typed arrays to regular arrays for JSON serialization
                }
                return v;
            });
            require('fs').writeFileSync('debug_rpc_payload.json', payload);
            const base64Payload = Buffer.from(payload).toString('base64');

            const options = {
                hostname: 'localhost',
                port: 8080,
                path: '/run',
                method: 'POST',
                headers: {
                    'Content-Type': 'text/plain',
                    'Content-Length': Buffer.byteLength(base64Payload)
                }
            };

            const req = http.request(options, res => {
                let data = '';
                res.on('data', chunk => { data += chunk.toString(); });
                res.on('end', () => {
                    if (data.includes('Error:') || data.includes('busy') || data.includes('Waiting')) {
                        console.log("[SERVER MESSAGE]:", data.trim());
                        return resolve();
                    }
                    
                    let parsedResult = undefined;
                    const lines = data.split('\n');
                    for (const line of lines) {
                        if (line.includes('--- Final Report ---')) break;
                        if (line.trim() !== '' && !line.includes('GPU_RAW_BUFFER:')) {
                            console.log(line);
                        }
                        if (line.includes('GPU Result:')) {
                            const match = line.match(/GPU Result:\s*(-?[0-9]+)/);
                            if (match) {
                                parsedResult = BigInt(match[1]);
                            }
                        }
                        if (line.includes('GPU_RAW_BUFFER:')) {
                            const match = line.match(/GPU_RAW_BUFFER:(.*)/);
                            if (match) {
                                const arr = JSON.parse(match[1]);
                                const targetLimbCount = execGraph.options.limbCount || 8;
                                // If batch size is larger than 1 or returned data is an object array, return as is
                                if (batchSize > 1 || (arr.length > 0 && typeof arr[0] === 'object')) {
                                    parsedResult = arr;
                                } else if (arr.length === targetLimbCount) {
                                    // Backwards compatibility: Single MWN returns as BigInt
                                    let v = 0n;
                                    for (let i = 0; i < targetLimbCount; i++) v += BigInt(arr[i]) << BigInt(i * 32);
                                    parsedResult = v;
                                } else {
                                    parsedResult = arr;
                                }
                            }
                        }
                    }
                    resolve(parsedResult);
                });
            });

            req.on('error', (e) => {
                reject(e);
            });

            req.write(base64Payload);
            req.end();
        });
    };

    // Inject the high-level Math API with an RPC compute override
    r.context.N = new NumerakMathAPI(null, { limbCount: 8, fpBits: 128 }, r.context.compute);
    // Bind N's builder to the REPL's builder so they share AST nodes
    r.context.N.builder = r.context.builder;
    r.context.math.computeOverride = r.context.compute;

}).catch(e => {
    console.error("Failed to start REPL. Could not load numerak.js locally:", e.message);
});
