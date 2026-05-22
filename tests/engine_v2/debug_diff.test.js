// Numerak/tests/engine_v2/debug_diff.test.js

(async () => {
    // Wait for the runtime and engine to be initialized by app.js
    while (!window.runtimeReady) {
        await new Promise(resolve => setTimeout(resolve, 100));
    }
    console.log("Debug Diff Test harness started.");

    const engine = window.engine;
    const compiler = engine.compiler;

    // --- 1. Define the simple graph we want to test ---
    const graph = [{
        id: 'test_passthrough',
        process: 'DebugPassthroughProcess',
        inputs: { input: 'external_input' }
    }];

    // --- 2. Define the EXACT WGSL we expect the compiler to produce ---
    const expected_wgsl = `const LIMB_COUNT: u32 = 8u;
struct MWN { limbs: array<u32, LIMB_COUNT> }



@group(0) @binding(0) var<storage, read> input: array<u32>;
@group(0) @binding(1) var<storage, read_write> output: array<u32>;

@compute @workgroup_size(1)
fn main() {

// --- Process: DebugPassthroughProcess ---

    let idx = local_invocation_id.x;
    output[idx] = input[idx];

workgroupBarrier();

}`;

    // --- 3. Temporarily override the compile method to get the WGSL ---
    let actual_wgsl = '';
    const original_compile = compiler.compile;
    compiler.compile = (graph_arg) => {
        // Call the original method to get the real object
        const result = original_compile.call(compiler, graph_arg);
        // Store the generated WGSL for our test
        actual_wgsl = result.wgsl;
        // Return the original object so nothing else breaks
        return result;
    };

    // --- 4. Run a dummy execution to trigger the compilation ---
    // We don't care about the result, only that the compiler runs.
    try {
        await engine.exec(graph, { external_input: new Uint32Array(8) }, 'test_passthrough');
    } catch (e) {
        // We expect this to fail on the GPU side, which is fine.
        // We only care about the WGSL string generated before the GPU error.
    }

    // --- 5. Restore the original compile method ---
    compiler.compile = original_compile;

    // --- 6. Compare the strings and report the diff ---
    // Normalize whitespace and line endings for a more robust comparison
    const normalize = (str) => str.replace(/\s+/g, ' ').trim();
    const normalized_expected = normalize(expected_wgsl);
    const normalized_actual = normalize(actual_wgsl);

    if (normalized_expected === normalized_actual) {
        console.log("--- DEBUG DIFF TEST PASSED ---");
        console.log("Compiler is generating the expected WGSL for a simple case.");
    } else {
        console.error("--- DEBUG DIFF TEST FAILED ---");
        console.error("Expected WGSL:");
        console.error(expected_wgsl);
        console.error("---------------------------------");
        console.error("Actual WGSL:");
        console.error(actual_wgsl);
        console.error("---------------------------------");
        throw new Error("Compiler output did not match expected output.");
    }

})();
