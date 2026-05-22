// Numerak/tests/engine_v2/bespoke_min_n_test.js
// This test calculates `target - ((root - 2n) * (root + 4n))` for a range of N values in parallel on the GPU,
// then finds the minimum result and the corresponding N on the CPU.

try {
    test.log('1. Awaiting runtime readiness...');
        const isReady = await window.runtimeReadyPromise;
        if (!isReady) {
            test.fail("Runtime initialization failed.");
            return; 
        }
        test.pass('Runtime is ready.');

        const engine = new NumerakEngineV2(runtime);
        const processRegistry = window.processRegistry;
        const Process = window.Process;

        // Helper class for CPU-side multi-word number manipulation.
        class MWN_CPU {
            constructor(v = 0n) { this.v = BigInt(v); }
            toLimbs() { const l = new Uint32Array(8); for (let i = 0; i < 8; i++) l[i] = Number((this.v >> BigInt(i * 32)) & 0xFFFFFFFFn); return l; }
            static fromLimbs(l) { let v = 0n; for (let i = 0; i < l.length; i++) v += BigInt(l[i]) << BigInt(i * 32); return new MWN_CPU(v); }
            toHex() { return '0x' + this.v.toString(16).padStart(64, '0'); }
        }

        // The custom process to perform the fan-out calculation on the GPU.
        const processName = 'FanoutNProcess';
        class FanoutNProcess extends Process {
            constructor() {
                super(processName);
                this.libs = ['mwn_add.wgsl', 'mwn_subtract.wgsl', 'mwn_double_multiply.wgsl', 'mwn_multiply.wgsl'];
            }
            getResources() {
                return {
                    bindings: [
                        { name: 'root', role: 'input', access: 'read', dataType: 'array<u32, 8>' },
                        { name: 'target_val', role: 'input', access: 'read', dataType: 'array<u32, 8>' },
                        { name: 'results', role: 'output', access: 'read_write', dataType: 'array<u32>', is_batched: true } // Batched array of MWNs
                    ],
                    libs: this.libs
                };
            }
            getExecutionWGSL(resource_map) {
                // This WGSL code will be executed by each thread in the batch.
                // The `job_id` corresponds to the value of N for this thread.
                return `
    // Load root and target from storage buffers into MWN structs.
    var root_mwn: MWN;
    var target_mwn: MWN;
    for (var i = 0u; i < LIMB_COUNT; i = i + 1u) {
        root_mwn.limbs[i] = ${resource_map.get('root')}[i];
        target_mwn.limbs[i] = ${resource_map.get('target_val')}[i];
    }

    // --- Core Calculation ---
    let n = u32(job_id);
    var two: MWN; two.limbs[0] = 2u;
    var four: MWN; four.limbs[0] = 4u;
    var n_mwn: MWN; n_mwn.limbs[0] = n;

    let term_2n = mwn_multiply(two, n_mwn);
    let term_4n = mwn_multiply(four, n_mwn);

    let root_minus_2n = mwn_subtract(root_mwn, term_2n);
    let root_plus_4n = mwn_add(root_mwn, term_4n);

    let product = mwn_multiply(root_minus_2n, root_plus_4n);
    let final_result = mwn_subtract(target_mwn, product);

    // Write the 8 limbs of the resulting MWN to the output buffer.
    let output_offset = job_id * LIMB_COUNT;
    for (var i = 0u; i < LIMB_COUNT; i = i + 1u) {
        ${resource_map.get('results')}[output_offset + i] = final_result.limbs[i];
    }
`;
            }
        }

        test.log('2. Setting up bespoke test...');
        processRegistry.register(processName, FanoutNProcess);
        test.pass(`Registered custom process '${processName}'`);

        const BATCH_SIZE = 64; // Calculate for N = 0 to 63 in parallel.
        const root = new MWN_CPU(10000n);
        const target = new MWN_CPU(50000000n);

        const graph = [{
            id: 'fanout',
            process: processName,
            inputs: { root: 'root_in', target_val: 'target_in' }
        }];
        
        const execution_inputs = {
            root_in: root.toLimbs(),
            target_in: target.toLimbs()
        };
        test.pass(`Inputs prepared: root=${root.v}, target=${target.v}, N=0..${BATCH_SIZE-1}`);

        test.log('3. Dispatching graph for execution...');
        const testPromise = new Promise((resolve, reject) => {
            const jobId = engine.exec(graph, execution_inputs, 'fanout', BATCH_SIZE);
            engine.on(jobId, (err, results) => {
                if (err) return reject(new Error(`Engine execution failed: ${err.message}`));
                // The result is a flat array of u32s. We need to parse it.
                resolve(results[0].results);
            });
        });

        const flatResultData = await testPromise;
        test.pass('Graph execution complete.');

        test.log('4. Finding minimum result on CPU...');
        let minResult = new MWN_CPU(2n**256n - 1n); // Max possible value
        let bestN = -1;

        for (let n = 0; n < BATCH_SIZE; n++) {
            const offset = n * 8;
            const resultLimbs = flatResultData.slice(offset, offset + 8);
            const resultMwn = MWN_CPU.fromLimbs(resultLimbs);

            // For this problem, we assume the "minimum" is the smallest positive result.
            // A more complex problem might need to handle negative numbers differently.
            if (resultMwn.v < minResult.v) {
                minResult = resultMwn;
                bestN = n;
            }
        }

        if (bestN !== -1) {
            test.pass('Minimum found successfully.');
            test.log(`Best N: ${bestN}`);
            test.log(`Minimum Result: ${minResult.v}`);
            test.log(`(Hex: ${minResult.toHex()})`);
        } else {
            test.fail('Could not determine a minimum result.');
        }

    } catch (e) {
        test.fail(`An unexpected error occurred in the test script: ${e.message}`);
    }
