import { NumerakMathAPI } from '../../numerak.js';
import AstrolargeFixedPointAdapter from '../../afp.js';
import * as http from 'http';

function F(n) {
    let a = 0n, b = 1n;
    for(let i = 0; i < n; i++) {
        let temp = a + b;
        a = b;
        b = temp;
    }
    return a;
}

function getPrecisionFor(val) {
    let bits = val.toString(2).length;
    let required_fpBits = Math.ceil(bits * 1.6180339887) * 2;
    let total_bits = bits + required_fpBits;
    let required_limbCount = Math.ceil(total_bits / 32) + 4;
    return { fpBits: required_fpBits, limbCount: required_limbCount, bits };
}

// Helper to bind the RPC for a specific Numerak instance
function bindRPC(N) {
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
                        if (parsedResult) resolve(parsedResult);
                        else if (data.includes('error') || data.includes('Error') || data.includes('FAIL')) reject(new Error("Server Error: " + data));
                        else resolve();
                    } catch (e) {
                        reject(new Error("RPC parsing error: " + e.message));
                    }
                });
            });
            req.on('error', reject);
            req.write(base64Payload);
            req.end();
        });
    };
}

async function runDynamicLadder() {
    console.log("=== Dynamic Precision Bidirectional Ladder Test ===");
    
    let X_val = 22112825529529666435281085255026230927612089502470015394413748319128822941402001986512729726569746599085900330031400051170742204560859276357953757185954298838958709229238491006703034124620545784566413664540684214361293017694020846391065875914794251435144458199n;
    
    let sequence = [];
    let current_val = X_val;
    let step = 0;
    
    while (current_val > 0n) {
        console.log(`\n--- Step ${step} ---`);
        let prec = getPrecisionFor(current_val);
        console.log(`Target: ${current_val}`);
        console.log(`Precision: fpBits = ${prec.fpBits}, limbCount = ${prec.limbCount}`);
        
        let N = new NumerakMathAPI(null, { limbCount: prec.limbCount, fpBits: prec.fpBits });
        
        let approx_bits = current_val.toString(2).length;
        let approx_a = approx_bits * 1.4404200904125566; 
        let G_guess = Math.floor(approx_a + 1.672); 
        let FG = F(G_guess);
        let FG1 = F(G_guess + 1);

        while (FG > current_val) {
            G_guess--;
            FG1 = FG;
            FG = F(G_guess);
        }
        while (FG1 <= current_val) {
            G_guess++;
            FG = FG1;
            FG1 = F(G_guess + 1);
        }
        let G_exact = BigInt(G_guess);
        
        const adapter = new AstrolargeFixedPointAdapter({ precision: prec.fpBits });
        adapter.setDefaultGoldenContext(FG1, FG, FG);

        N.setConstants(
            N.fp(adapter.LOG2_PHI_FIXED, { raw: true }), 
            N.fp(adapter.C_QBITS_OFFSET_FIXED, { raw: true })
        );
        bindRPC(N);
        
        // 1. Compute a = glog(current_val)
        let val_fp = N.int(current_val).fp();
        let a_node = val_fp.lg();
        let a_res = await a_node.compute();
        
        let a_str = N.toString(a_res, 10, prec.fpBits);
        
        console.log(`a = glog(Target) = ${a_str}`);
        console.log(`Highest G (Exact Zeckendorf Root): ${G_exact}`);
        
        // 2. Compute r = gexp(a - 1)
        let r_node = a_node.sub(1n).gxp();
        let r_res = await r_node.compute();
        
        let r_str = N.toString(r_res, 10, prec.fpBits);
        let r_parts = r_str.split('.');
        let r_val = BigInt(r_parts[0]);
        if (r_parts.length > 1 && parseInt(r_parts[1][0]) >= 5) r_val += 1n; // Rounding
        
        console.log(`r = gexp(a - 1) rounded = ${r_val}`);
        
        // 3. Test Reverse: r -> input
        // Compute reverse_target = gexp(glog(r) + 1)
        let r_fp = N.int(r_val).fp();
        let r_a_node = r_fp.lg();
        let rev_node = r_a_node.add(1n).gxp();
        let rev_res = await rev_node.compute();
        
        let rev_str = N.toString(rev_res, 10, prec.fpBits);
        let rev_parts = rev_str.split('.');
        let rev_val = BigInt(rev_parts[0]);
        if (rev_parts.length > 1 && parseInt(rev_parts[1][0]) >= 5) rev_val += 1n;
        
        console.log(`Reverse Test: gexp(glog(r) + 1) = ${rev_val}`);
        
        let diff = rev_val - current_val;
        if (diff > 1n || diff < -1n) {
            console.log(`[ALERT] Bidirectional test FAILED at step ${step}!`);
            console.log(`Difference: ${diff}`);
        } else {
            if (diff !== 0n) {
                console.log(`[SUCCESS] Bidirectional test passed at step ${step} (Difference: ${diff})`);
            } else {
                console.log(`[SUCCESS] Bidirectional test passed at step ${step}!`);
            }
        }
        
        sequence.push({
            step,
            val: current_val,
            r: r_val,
            a_str,
            G: G_exact,
            fpBits: prec.fpBits,
            limbCount: prec.limbCount,
            passed: (diff >= -1n && diff <= 1n)
        });
        
        // Prepare for next step using the user's pseudocode:
        // prev = r
        // r = gexp(glog(r)-1)
        current_val = r_val;
        step++;
        
        // Safety break if we hit zero or run too long
        if (current_val <= 0n) {
            console.log(`\n[HALT] Reached zero. Ladder complete.`);
            break;
        }
        if (step > 2000) {
            console.log(`\n[HALT] Exceeded 2000 steps for safety limit.`);
            break;
        }
    }
    
    console.log("\n--- Sequence Analysis ---");
    let failures = sequence.filter(s => !s.passed).length;
    console.log(`Total Steps Evaluated: ${sequence.length}`);
    console.log(`Total Bidirectional Failures: ${failures}`);
    
    console.log("\nDone.");
    process.exit(0);
}

setTimeout(() => {
    runDynamicLadder().catch(err => {
        console.error("Fatal Error:", err);
        process.exit(1);
    });
}, 1000);
