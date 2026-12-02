import repl from 'node:repl';
import http from 'node:http';


console.log("==================================================");
console.log(" Numerak Local REPL (Standalone Node WebGPU).");
console.log(" You can now require() Node modules and run GPU");
console.log(" operations directly in Node without a server!");
console.log(" Example: await N.int(286n).gDiv(11n).toBigInt()");
console.log("==================================================\n");

// Dynamically import numerak.js into the Node environment
import('./numerak.js').then(async (numerakMod) => {
    const { NumerakGraph, Numerak, NumerakMathAPI, getOrInitRuntime } = numerakMod;
    const r = repl.start({ prompt: 'numerak> ' });
    r.context.Gloat = numerakMod;

    // Initialize standalone Node WebGPU runtime by default
    const useRpc = process.env.NUMERAK_PLATFORM === 'rpc';
    let activeRuntime = null;
    if (!useRpc) {
        activeRuntime = await getOrInitRuntime(null, { platform: 'node' });
    }

    // Inject the math API first, which creates its own builder
    r.context.math = new NumerakMathAPI(activeRuntime, { limbCount: 8, fpBits: 128 });
    r.context.N = r.context.math;
    r.context.builder = r.context.math.builder;

    // Inject AFP
    const afpModule = await import('./afp.js');
    const AstrolargeFixedPointAdapter = afpModule.default || afpModule.AstrolargeFixedPointAdapter;
    r.context.AstrolargeFixedPointAdapter = AstrolargeFixedPointAdapter;
    r.context.afp = new AstrolargeFixedPointAdapter({ precision: 128 });

    // Helper compute function that runs directly on standalone Node WebGPU (or RPC if NUMERAK_PLATFORM=rpc)
    r.context.compute = async (tensorRef, dataInputs = {}, batchSize = 1) => {
        const targetId = (tensorRef && typeof tensorRef === 'object' && tensorRef.id) ? tensorRef.id : tensorRef;
        const execGraph = r.context.math.builder.optimize([targetId], { treeShake: true });

        if (!useRpc) {
            return await Numerak.compute(activeRuntime, execGraph, dataInputs, batchSize, targetId);
        }

        return new Promise((resolve, reject) => {
            const payload = JSON.stringify({
                isNumerakRpc: true,
                async: true,
                runtime: "rpc",
                nodes: execGraph.nodes,
                constants: execGraph.constants,
                options: execGraph.options,
                nodeCounter: execGraph.nodeCounter,
                finalOutputId: targetId,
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
                    let parsedResult = undefined;
                    const lines = data.split('\n');
                    for (const line of lines) {
                        if (line.includes('--- Final Report ---')) break;
                        if (line.includes('GPU_RAW_BUFFER:')) {
                            const match = line.match(/GPU_RAW_BUFFER:(.*)/);
                            if (match) {
                                parsedResult = JSON.parse(match[1]);
                            }
                        }
                    }
                    resolve(parsedResult);
                });
            });

            req.on('error', reject);
            req.write(base64Payload);
            req.end();
        });
    };
}).catch(e => {
    console.error("Failed to start REPL:", e.message);
});

