// Numerak/tests/engine_v2/stdlib_mwn.test.js
// Verifies the functionality of various multi-word number (MWN) functions from the standard library.

try {
    test.log('1. Awaiting runtime readiness...');
    const isReady = await window.runtimeReadyPromise;
    if (!isReady) {
        test.fail("Runtime initialization failed.");
        // No need to return, the test will naturally end.
    } else {
        test.pass('Runtime is ready.');

        const engine = new NumerakEngineV2(runtime);
        const processRegistry = window.processRegistry;
        const Process = window.Process;

        class MWN_CPU {
            constructor(v = 0n) { this.v = BigInt(v); }
            toLimbs() { const l = new Uint32Array(8); for (let i = 0; i < 8; i++) l[i] = Number((this.v >> BigInt(i * 32)) & 0xFFFFFFFFn); return l; }
            static fromLimbs(l) { let v = 0n; for (let i = 0; i < l.length; i++) v += BigInt(l[i]) << BigInt(i * 32); return new MWN_CPU(v); }
            toHex() { return '0x' + this.v.toString(16).padStart(64, '0'); }
        }

        const tests = {
            'mwn_add': { inputs: { a: new MWN_CPU(123), b: new MWN_CPU(456) }, expected: new MWN_CPU(579) },
            'mwn_subtract': { inputs: { a: new MWN_CPU(456), b: new MWN_CPU(123) }, expected: new MWN_CPU(333) }
        };

        test.log('2. Beginning test loop for MWN standard library functions...');
        for (const funcName in tests) {
            const testCase = tests[funcName];
            const processName = `Test_${funcName}`;
            test.log(`--- Sub-test: ${funcName} ---`);

            const DynamicProcessClass = class extends Process {
                constructor() {
                    super(processName);
                    this.inputNames = Object.keys(testCase.inputs);
                    this.libs = [`${funcName}.wgsl`];
                }
                getResources() {
                    const bindings = this.inputNames.map(name => ({ name, role: 'input', access: 'read', dataType: 'array<u32, 8>' }));
                    bindings.push({ name: 'result', role: 'output', access: 'read_write', dataType: 'array<u32, 8>' });
                    return { bindings, libs: this.libs };
                }
                getExecutionWGSL(resource_map) {
                    let body = '';
                    for (const name of this.inputNames) {
                        body += `var ${name}_mwn: MWN; for(var i=0u; i<8u; i=i+1u) { ${name}_mwn.limbs[i] = ${resource_map.get(name)}[i]; }\n`;
                    }
                    const inputVars = this.inputNames.map(name => `${name}_mwn`).join(', ');
                    body += `let res_mwn = ${funcName}(${inputVars});\n`;
                    body += `for(var i=0u; i<8u; i=i+1u) { ${resource_map.get('result')}[i] = res_mwn.limbs[i]; }`;
                    return body;
                }
            };

            processRegistry.register(processName, DynamicProcessClass);
            test.pass(`Registered dynamic process class '${processName}'`);

            const graph_inputs = {};
            const execution_inputs = {};
            for (const name in testCase.inputs) {
                graph_inputs[name] = name;
                execution_inputs[name] = testCase.inputs[name].toLimbs();
            }
            const graph = [{ id: 'test_node', process: processName, inputs: graph_inputs }];
            test.pass(`Graph and inputs prepared.`);

            const testPromise = new Promise((resolve, reject) => {
                const jobId = engine.exec(graph, execution_inputs, 'test_node');
                engine.on(jobId, (err, results) => {
                    if (err) return reject(new Error(`Engine execution failed: ${err.message}`));
                    resolve(results[0].result);
                });
            });

            const resultData = await testPromise;
            const gpuValue = MWN_CPU.fromLimbs(resultData);
            test.pass(`Execution complete. GPU result: ${gpuValue.toHex()}`);

            if (gpuValue.v === testCase.expected.v) {
                test.pass(`Verification successful for ${funcName}.`);
            } else {
                test.fail(`Verification FAILED for ${funcName}.`);
                test.error(`  Expected: ${testCase.expected.toHex()}`);
                test.error(`  Actual:   ${gpuValue.toHex()}`);
            }
        }
    }
} catch (e) {
    test.fail(`An unexpected error occurred in the test script: ${e.message}`);
}
