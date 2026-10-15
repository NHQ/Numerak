async function runTests() {
    console.log("=== Astrolarge Pseudo Golden Sequence Test ===");
    
    // Set an arbitrary Astrolarge X_val (e.g., 2048-bit number)
    // i set this 800+ bit RSA key
    let X_val = 22112825529529666435281085255026230927612089502470015394413748319128822941402001986512729726569746599085900330031400051170742204560859276357953757185954298838958709229238491006703034124620545784566413664540684214361293017694020846391065875914794251435144458199n

    
    // Calculate required precision: log2(X_val) * Phi
    let bits = X_val.toString(2).length;
    let required_fpBits = Math.ceil(bits * 1.6180339887) * 2;
    
    // Total bits = integer bits + fractional bits
    let total_bits = bits + required_fpBits;
    // We add some buffer limbs to ensure no overflow during shifting
    let required_limbCount = Math.ceil(total_bits / 32) + 4; 
    
    console.log(`\nInput X length = ${bits} bits`);
    console.log(`Setting Dynamic Engine Precision: fpBits = ${required_fpBits}, limbCount = ${required_limbCount}`);
    
    const { NumerakMathAPI } = await import('file:///Users/masresha/Downloads/dodecajamma/Numerak/numerak.js');
    const http = require('http');
    
    // Initialize custom math engine with dynamically calculated precision
    let N = new NumerakMathAPI(null, { limbCount: required_limbCount, fpBits: required_fpBits });
    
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
                res.on('data', chunk => data += chunk.toString());
                res.on('end', () => {
                    try {
                        let parsedResult = undefined;
                        const lines = data.split('\n');
                        for (const line of lines) {
                            if (line.includes('GPU_RAW_BUFFER:')) {
                                const arrStr = line.replace('GPU_RAW_BUFFER:', '').trim();
                                parsedResult = JSON.parse(arrStr);
                                break;
                            }
                        }
                        if (parsedResult) {
                            resolve(parsedResult);
                        } else if (data.includes('error') || data.includes('Error') || data.includes('FAIL')) {
                            reject(new Error("Server Error: " + data));
                        } else {
                            resolve();
                        }
                    } catch (e) {
                        reject(new Error("RPC parsing error on data: " + data));
                    }
                });
            });
            req.on('error', reject);
            req.write(base64Payload);
            req.end();
        });
    };
    
    console.log(`\nComputing a = lg(X)...`);
    let x_fp = N.int(X_val).fp();
    let a_float_val = x_fp.lg();
    let a_float_res = await a_float_val.compute();
    console.log(`a (exact float) = lg(X) = ${N.toString(a_float_res, 10, required_fpBits)}`);
    
    console.log(`\nComputing b = gxp(a - 1)...`);
    let b_float_val = a_float_val.sub(1n).gxp();//.add(1n);;
    let b_float_res = await b_float_val.compute();
    
    let b_str_full = N.toString(b_float_res, 10, required_fpBits);
    let parts = b_str_full.split('.');
    let b = BigInt(parts[0]);
    if (parts.length > 1 && parseInt(parts[1][0]) >= 5) {
        b += 1n; // Round up
    }
    
    console.log(`b (rounded) = ${b}`);
    console.log(`b (parts) = ${parts}`);
    
    let sequence = [];
    let prev = X_val;
    let curr = b;
    sequence.push(prev);
    sequence.push(curr);
    
    console.log("\n--- Generating Sequence ---");
    while (true) {
        let next = prev - curr;
        if (next < 0n) {
            console.log(`Subtraction went negative. Sequence halted at length ${sequence.length}.`);
            break;
        }
        sequence.push(next);
        prev = curr;
        curr = next;
    }
    
    let first_non_negative = sequence[sequence.length - 1];
    console.log(`\nBeginning of the pseudo sequence (first non-negative):`);
    console.log(`${first_non_negative}`);
    
    console.log("\n--- Modulo X over sequence values ---");
    for (let i = 0; i < Math.max(5, sequence.length); i++) {
        let seq_val = sequence[i];
        if (seq_val > 0n) {
            let mod = X_val % seq_val;
            console.log(`X % ${seq_val} = ${mod}`);
        }
    }

    
    console.log("\nDone.");
    process.exit(0);
}

setTimeout(() => {
    runTests().catch(err => {
        console.error("Test failed:", err);
        process.exit(1);
    });
}, 1000);
