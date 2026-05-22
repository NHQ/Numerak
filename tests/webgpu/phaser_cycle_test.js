// phaser_relaunch_test.js - Orchestrates the persistent phaser via re-launching.

(async () => {
    // Assume runtime is initialized globally and contains the 'phaser_tick_kernel' pipeline.
    
    async function runPhaserRelaunchTest(runtime) {
        const { log, device, pipelines } = runtime;
        const shader = pipelines['phase_cycle'];
        if (!shader) throw new Error('phaser_tick_kernel shader not found');

        log(`\n--- Initializing Persistent GPGPU Phaser System ---`, 'info');

        // --- 1. Create and Initialize GPU State Buffers ---
        const phaserStateBuffer = device.createBuffer({ size: 4 * 11, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST });
        const initialPhaserState = new Float32Array(11);
        initialPhaserState[2] = 6.0; // frequency_root
        initialPhaserState[3] = 6.0; // frequency_target
        device.queue.writeBuffer(phaserStateBuffer, 0, initialPhaserState);

        const gStateBuffer = device.createBuffer({ size: 4 * 4, usage: GPUBufferUsage.STORAGE, mappedAtCreation: true });
        new Uint32Array(gStateBuffer.getMappedRange()).set([0,0, 1,0]); gStateBuffer.unmap();

        const mStateBuffer = device.createBuffer({ size: 4 * 16, usage: GPUBufferUsage.STORAGE, mappedAtCreation: true });
        new Float32Array(mStateBuffer.getMappedRange()).set([1,0,0,0, 0,1,0,0, 0,0,1,0, 0,0,0,1]); mStateBuffer.unmap();

        // ** THE FIX: Uniform buffer now holds a struct of two u32s **
        const uniformBuffer = device.createBuffer({ size: 8, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });

        // --- 2. Setup a single, reusable Bind Group (Now with 4 entries) ---
        const bindGroup = device.createBindGroup({
            layout: shader.getBindGroupLayout(0),
            entries: [
                { binding: 0, resource: { buffer: uniformBuffer } }, // The single uniform buffer
                { binding: 1, resource: { buffer: phaserStateBuffer } },
                { binding: 2, resource: { buffer: gStateBuffer } },
                { binding: 3, resource: { buffer: mStateBuffer } },
            ]
        });

        // --- 3. The Main Orchestration Loop ---
        let isRunning = true;
        let lastPollTime = performance.now();
        let lastToggleCount = 0;

        async function computeCycle() {
            if (!isRunning) return;

            const ticks_per_batch = 500000;
            const simulated_dt_ns = 16667;
            
            // ** THE FIX: Write both uniforms into the single buffer **
            device.queue.writeBuffer(uniformBuffer, 0, new Uint32Array([simulated_dt_ns, ticks_per_batch]));

            const commandEncoder = device.createCommandEncoder();
            const pass = commandEncoder.beginComputePass();
            pass.setPipeline(shader);
            pass.setBindGroup(0, bindGroup);
            pass.dispatchWorkgroups(1);
            pass.end();
            device.queue.submit([commandEncoder.finish()]);

            await device.queue.onSubmittedWorkDone();

            const now = performance.now();
            if (now - lastPollTime > 1000) {
                // ... (polling logic remains the same) ...
                const stateData = new Uint32Array(await runtime.readback(phaserStateBuffer));
                const stateDataF32 = new Float32Array(stateData.buffer);
                const currentToggleCount = stateData[8];
                const freqTarget = stateDataF32[3];
                const togglesSinceLast = currentToggleCount - lastToggleCount;
                const actual_switch_freq = (togglesSinceLast / ((now - lastPollTime) / 1000.0)) / 2.0;
                log(`--- Poll @ t=${(now/1000).toFixed(2)}s ---`, 'header');
                log(`  Switch Freq (target/actual): ${freqTarget.toFixed(2)} Hz / <b>${actual_switch_freq.toFixed(2)} Hz</b>`);
                log(`  Super State Counter: ${stateData[10]}`);
                lastPollTime = now;
                lastToggleCount = currentToggleCount;
            }

            setTimeout(computeCycle, 0);
        }

        log("Starting persistent GPGPU process via re-launching loop...", 'info');
        computeCycle();

        setTimeout(() => {
            log(`\n>>> CPU INTERJECTION: Increasing frequency target! <<<\n`, 'info');
            device.queue.writeBuffer(phaserStateBuffer, 12, new Float32Array([20.0]));
        }, 5000);
    }

    function startTests() {
        if (typeof runtime !== 'undefined' && runtime.device) {
            runtime.log('Runtime initialized. Starting the Phaser Re-launch test...', 'info');
            return runPhaserRelaunchTest(runtime);
        } else {
            console.log('Waiting for runtime to initialize...');
            setTimeout(startTests, 100);
        }
    }

    return startTests();
})();
