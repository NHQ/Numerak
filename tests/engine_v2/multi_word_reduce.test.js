// Test code for multi-word streaming reduction.
// This script assumes 'window.runtime' is fully initialized and available.

const WORD_SIZE = 4;

(async () => {
    try {
        window.runtime.log("Starting Multi-Word Streaming Reduction Test...");

        // The runtime is pre-initialized by app.js and the test harness.
        if (!window.runtime || !window.runtime.device) {
            throw new Error("GPU device not found in pre-initialized runtime.");
        }
        
        const engine = new window.NumerakEngineV2(window.runtime);
        const reducer = engine.create_streaming_reducer(window.MultiWordPipelinedReduceProcess, 'mwn_reduce');
        window.runtime.log("Inspecting reducer object...");
        console.log(reducer);

        // Two numbers that will add up to 2^32
        const inputData = new Uint32Array([0xFFFFFFFF, 1]); 
        window.runtime.log(`Input data: ${inputData}`);

        await reducer.process(inputData);
        window.runtime.log("Processing complete.");

        const resultBuffer = reducer.getBuffer('data_buffer');
        const resultData = new Uint32Array(await reducer.readBuffer(resultBuffer));
        window.runtime.log(`Result data: ${resultData}`);

        const count = await reducer.getBufferCount('data_count');
        window.runtime.log(`Result count: ${count}`);

        if (count !== 1) {
            throw new Error(`Test Failed: Expected count to be 1, but got ${count}`);
        }

        // The result should be a single multi-word number representing 2^32
        const expectedResult = new Uint32Array(WORD_SIZE);
        expectedResult[0] = 0; // Lower 32 bits
        expectedResult[1] = 1; // Upper 32 bits (the carry)
        
        let match = true;
        // Check only the relevant part of the result buffer
        for (let i = 0; i < WORD_SIZE; i++) {
            if (resultData[i] !== expectedResult[i]) {
                window.runtime.log(`Mismatch at index ${i}: Expected ${expectedResult[i]}, got ${resultData[i]}`, 'error');
                match = false;
            }
        }

        if (match) {
            window.runtime.log("Test Passed: Multi-word addition and reduction successful!", 'success');
        } else {
            throw new Error("Test Failed: Result data does not match expected data.");
        }

    } catch (e) {
        const log_func = window.runtime ? window.runtime.log : console.error;
        log_func(`An error occurred during the test: ${e.message}`, 'error');
        log_func(e.stack, 'error');
    }
})();