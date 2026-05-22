// phaser_test.js - Orchestrates and monitors the phaser kernel using requestAnimationFrame.

(async () => {
    // Assume runtime is initialized globally and contains the 'phaser_kernel' pipeline.
    
    async function runPhaserTest(runtime) {
        const { log, device, pipelines } = runtime;
        const shader = pipelines['phaser_kernel'];
        if (!shader) throw new Error('phaser_kernel shader not found');
        console.log(device)

        log(`\n--- Initializing Phaser System on GPU ---`, 'info');

        // --- 1. Create and Initialize GPU State Buffers ---
        const phaserStateBuffer = device.createBuffer({
            size: 4 * 11,
            usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST,
        });
        const initialPhaserState = new Float32Array(11);
        initialPhaserState[2] = 100; // frequency_root
        initialPhaserState[3] = 50; // frequency_target
        device.queue.writeBuffer(phaserStateBuffer, 0, initialPhaserState);

        const gStateBuffer = device.createBuffer({ size: 4 * 4, usage: GPUBufferUsage.STORAGE, mappedAtCreation: true });
        new Uint32Array(gStateBuffer.getMappedRange()).set([0,0, 1,0]); gStateBuffer.unmap();

        const mStateBuffer = device.createBuffer({ size: 4 * 16, usage: GPUBufferUsage.STORAGE, mappedAtCreation: true });
        new Float32Array(mStateBuffer.getMappedRange()).set([1,0,0,0, 0,1,0,0, 0,0,1,0, 0,0,0,1]); mStateBuffer.unmap();

        // Uniform buffer for passing delta_time
        const timeUniformBuffer = device.createBuffer({ size: 4, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });

        // --- 2. Setup Bind Group ---
        const bindGroup = device.createBindGroup({
            layout: shader.getBindGroupLayout(0),
            entries: [
                { binding: 0, resource: { buffer: timeUniformBuffer } },
                { binding: 1, resource: { buffer: phaserStateBuffer } },
                { binding: 2, resource: { buffer: gStateBuffer } },
                { binding: 3, resource: { buffer: mStateBuffer } },
            ]
        });

        // --- 3. The Main Animation Loop ---
        let lastFrameTime = performance.now();
        let lastPollTime = performance.now();
        let lastToggleCount = 0;
        let stateCount = 0;
        async function frame() {
            const now = performance.now();
            const deltaTimeMs = now - lastFrameTime;
            lastFrameTime = now;
            
            // Convert delta time to nanoseconds for the shader
            const deltaTimeNs = Math.round(deltaTimeMs * 1_000_000);

            // Update the uniform buffer with the new delta time
            device.queue.writeBuffer(timeUniformBuffer, 0, new Uint32Array([deltaTimeNs]));

            // Dispatch the kernel to run for one "tick"
            const commandEncoder = device.createCommandEncoder();
            const pass = commandEncoder.beginComputePass();
            pass.setPipeline(shader);
            pass.setBindGroup(0, bindGroup);
            pass.dispatchWorkgroups(1);
            pass.end();
            device.queue.submit([commandEncoder.finish()]);

            // --- Polling Logic (less frequent than rendering) ---
            if (now - lastPollTime > 250) { // Poll every second
                // We must wait for the last submitted command to finish before reading
                await device.queue.onSubmittedWorkDone();

                const readbackBuffer = device.createBuffer({ size: phaserStateBuffer.size, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
                const readCmdEncoder = device.createCommandEncoder();
                readCmdEncoder.copyBufferToBuffer(phaserStateBuffer, 0, readbackBuffer, 0, phaserStateBuffer.size);
                device.queue.submit([readCmdEncoder.finish()]);
                await readbackBuffer.mapAsync(GPUMapMode.READ);
                
                const stateData = new Uint32Array(readbackBuffer.getMappedRange());
                const stateDataF32 = new Float32Array(stateData.buffer);

                const currentToggleCount = stateData[8];
                const freqTarget = stateDataF32[3];
                const togglesSinceLast = currentToggleCount - lastToggleCount;
                const actual_switch_freq = (togglesSinceLast / ((now - lastPollTime) / 1000.0)) / 2.0;
                log(`--- Poll @ t=${(now/1000).toFixed(2)}s ---`, 'header');
                log(`  Switch Freq (target/actual): ${freqTarget.toFixed(2)} Hz / <b>${actual_switch_freq.toFixed(2)} Hz</b>`);
                //log(`  Switch Toggles: ${currentToggleCount} \n State Counter: ${stateData[10]}`);
                log(`State Speed: ${stateData[10]-stateCount}`)
                log(`TogSinceLast: ${togglesSinceLast}`)
                lastPollTime = now;
                lastToggleCount = currentToggleCount;
                stateCount = stateData[10]

                readbackBuffer.unmap();
                readbackBuffer.destroy();
            }

            // Schedule the next frame
            requestAnimationFrame(frame);
        }

        // --- Start the process ---
        log("Starting persistent process via requestAnimationFrame loop...", 'info');
        requestAnimationFrame(frame);

        // Example of dynamically changing the frequency from the CPU
        setTimeout(() => {
            //log(`\n>>> CPU INTERJECTION: Increasing frequency target! <<<\n`, 'info');
            //device.queue.writeBuffer(phaserStateBuffer, 12, new Float32Array([.5]));
        }, 5000);

        setTimeout(() => {
            //log(`\n>>> CPU INTERJECTION: Decreasing frequency target! <<<\n`, 'info');
            //device.queue.writeBuffer(phaserStateBuffer, 12, new Float32Array([0.125]));
        }, 10000);
    }

    function startTests() {
        if (typeof runtime !== 'undefined' && runtime.device) {
            runtime.log('Runtime initialized. Starting the Phaser test...', 'info');
            return runPhaserTest(runtime);
        } else {
            console.log('Waiting for runtime to initialize...');
            setTimeout(startTests, 100);
        }
    }

    return startTests();
})();
