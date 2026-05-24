// Numerak/tests/engine_v2/stdlib_mwn.test.js
// Verifies the new Numerak Builder API and Standard Library bindings.

try {
    test.log('1. Awaiting runtime readiness...');
    const isReady = await window.runtimeReadyPromise;
    if (!isReady) {
        test.fail("Runtime initialization failed.");
    } else {
        test.pass('Runtime is ready.');

        // We use the new Numerak API instead of raw Process building!
        const { NumerakGraph, Numerak } = await import('../../numerak.js');

        class MWN_CPU {
            constructor(v = 0n) { this.v = BigInt(v); }
            toLimbs() { const l = new Uint32Array(8); for (let i = 0; i < 8; i++) l[i] = Number((this.v >> BigInt(i * 32)) & 0xFFFFFFFFn); return l; }
            static fromLimbs(l) { let v = 0n; for (let i = 0; i < l.length; i++) v += BigInt(l[i]) << BigInt(i * 32); return new MWN_CPU(v); }
            toHex() { return '0x' + this.v.toString(16).padStart(64, '0'); }
        }

        test.log('2. Testing NumerakGraph Builder API...');
        const builder = new NumerakGraph();
        
        // Let's test a chain: (A + B) * C (mod M)
        const node_add = builder.add(builder.input('a'), builder.input('b'));
        const final_out = builder.modMultiply(node_add, builder.input('c'), builder.input('m'));

        test.pass(`Graph built successfully. Node count: ${builder.nodes.length}`);

        // Prepare Inputs
        const a_val = 123n;
        const b_val = 456n;
        const c_val = 10n;
        const m_val = 100n; // modulus

        const execution_inputs = {
            'a': new MWN_CPU(a_val).toLimbs(),
            'b': new MWN_CPU(b_val).toLimbs(),
            'c': new MWN_CPU(c_val).toLimbs(),
            'm': new MWN_CPU(m_val).toLimbs()
        };

        test.log('3. Executing Numerak.compute()...');
        const testPromise = Numerak.compute(window.runtime, builder, execution_inputs, 1);

        const results = await testPromise;
        const gpuResultArray = results[0][final_out.id];
        const gpuValue = MWN_CPU.fromLimbs(gpuResultArray);
        
        test.pass(`Execution complete. GPU result: ${gpuValue.v.toString()}`);

        // CPU Ground Truth: (123 + 456) * 10 % 100
        // 579 * 10 = 5790
        // 5790 % 100 = 90
        const expected_cpu = ((a_val + b_val) * c_val) % m_val;

        if (gpuValue.v === expected_cpu) {
            test.pass(`[MASSIVE SUCCESS] (A + B) * C (mod M) matched CPU exactly!`);
        } else {
            test.fail(`Verification FAILED.`);
            test.error(`  Expected: ${expected_cpu.toString()}`);
            test.error(`  Actual:   ${gpuValue.v.toString()}`);
        }
    }
} catch (e) {
    test.fail(`An unexpected error occurred in the test script: ${e.message}\n${e.stack}`);
}
