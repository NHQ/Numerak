const repl = require('repl');
const http = require('http');

console.log("==================================================");
console.log(" Numerak Local REPL with WebGPU RPC Connected.");
console.log(" You can now require() Node modules and read files!");
console.log(" Example: const fs = require('fs')");
console.log("          await compute(builder.add(123n, 456n))");
console.log("==================================================\n");

// Dynamically import numerak.js into the Node environment
import('./numerak.js').then(({ NumerakGraph }) => {
    
    const r = repl.start({ prompt: 'numerak> ' });
    
    // Inject the local builder into the context
    r.context.builder = new NumerakGraph();
    
    // Inject the RPC compute function
    r.context.compute = async (tensorRef) => {
        return new Promise((resolve, reject) => {
            // Serialize Graph AST
            const payload = JSON.stringify({
                isNumerakRpc: true,
                async: true,
                runtime: "rpc",
                nodes: r.context.builder.nodes,
                constants: r.context.builder.constants,
                nodeCounter: r.context.builder.nodeCounter,
                finalOutputId: tensorRef.id
            }, (k, v) => typeof v === 'bigint' ? v.toString() + 'n' : v);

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
                    
                    const lines = data.split('\n');
                    for (const line of lines) {
                        if (line.includes('--- Final Report ---')) break;
                        if (line.trim() !== '') {
                            console.log(line);
                        }
                    }
                    resolve();
                });
            });

            req.on('error', e => {
                console.error("Failed to connect to browser. Is the socket server running?");
                resolve();
            });

            req.write(base64Payload);
            req.end();
        });
    };
}).catch(e => {
    console.error("Failed to start REPL. Could not load numerak.js locally:", e.message);
});
