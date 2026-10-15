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
    let second_non_negative = sequence[sequence.length - 2];
    console.log(`\nBeginning of the pseudo sequence (first non-negative N1):`);
    console.log(`${first_non_negative}`);
    console.log(`Actual N2:`);
    console.log(`${second_non_negative}`);
    
    // Attempt to generate N2 from N1 using glog/gexp upward
    console.log(`\nComputing a = lg(N1)...`);
    let n1_fp = N.int(first_non_negative).fp();
    let n1_lg = n1_fp.lg();
    let n1_lg_res = await n1_lg.compute();
    console.log(`a = lg(N1) = ${N.toString(n1_lg_res, 10, required_fpBits)}`);
    
    console.log(`\nComputing guess_N2 = gxp(a + 1)...`);
    let guess_n2_val = n1_lg.add(1n).gxp();
    let guess_n2_res = await guess_n2_val.compute();
    
    let guess_n2_str = N.toString(guess_n2_res, 10, required_fpBits);
    let g_parts = guess_n2_str.split('.');
    let guess_n2 = BigInt(g_parts[0]);
    if (g_parts.length > 1 && parseInt(g_parts[1][0]) >= 5) {
        guess_n2 += 1n; // Round up
    }
    
    console.log(`guess N2 (rounded) = ${guess_n2}`);
    if (guess_n2 === second_non_negative) {
        console.log(`MATCH! N2 generated from N1 matches the sequence exactly.`);
    } else {
        console.log(`MISMATCH! Difference: ${guess_n2 - second_non_negative}`);
    }
    
    // Now iterate upward using the sequence recurrence
    console.log("\n--- Regenerating Sequence Upward ---");
    let up_prev = first_non_negative;
    let up_curr = guess_n2;
    let up_len = 2;
    
    while (up_curr < X_val) {
        let up_next = up_prev + up_curr;
        up_prev = up_curr;
        up_curr = up_next;
        up_len++;
    }
    
    console.log(`Upward sequence reached X_val? ${up_curr === X_val}`);
    console.log(`Upward sequence length: ${up_len}`);
    if (up_curr !== X_val) {
        console.log(`Difference from X_val: ${up_curr - X_val}`);
    }
    process.exit(0);
}

setTimeout(() => {
    runTests().catch(err => {
        console.error("Test failed:", err);
        process.exit(1);
    });
}, 1000);
