# Numerak GPU Fuzz-Testing & Development Guide

This document outlines the architecture, methodology, and best practices for testing and developing custom WebGPU kernels within the Numerak engine.

## 1. The Core Architecture

Numerak is designed as a **dynamic, just-in-time (JIT) kernel synthesizer**. Instead of hand-writing monolithic WebGPU shaders for every possible mathematical operation, the engine stitches together modular pieces of logic at runtime.

The testing harness relies on four core pillars:

1. **The Engine (`engine_v2.js` & `GraphCompiler.js`)**
   Orchestrates memory (buffers) and dynamically compiles a unified WGSL kernel based on the requested standard libraries and user-defined compute nodes.
2. **The Standard Library (`engine/wgsl_libs/`)**
   A suite of highly optimized, fixed-width arbitrary precision (MWN - Multi-Word Number) mathematical operations (e.g., `mwn_add.wgsl`, `mwn_multiply.wgsl`).
3. **The Data Generator (`test_data_generator.js`)**
   A utility that generates massive, randomized batches of `MultiWordNumber` objects to serve as fuzz-testing input data.
4. **The CPU Validator (`multi_word_number.js`)**
   A JavaScript implementation of arbitrary precision mathematics powered by `BigInt`. This serves as the infallible "ground truth" to validate the GPU's output.

---

## 2. Writing a Robust Fuzz Test

The goal of a robust test is to mathematically prove a GPU kernel works by blasting it with thousands of randomized inputs and comparing the results against native CPU calculations.

*(Reference `tests/engine_v2/robust_mwn_test.js` for the complete implementation of this pattern.)*

### Step 1: Define the Process Node
Create a class that extends `Process`. This node acts as the entry point for your GPU logic.
*   **Declare Dependencies:** List the standard libraries your WGSL will use. The compiler will automatically fetch and inject them.
    ```javascript
    this.libs = ['mwn_add.wgsl', 'mwn_multiply.wgsl'];
    ```
*   **Define Bindings:** Specify your input and output memory layouts. Always use unbounded arrays (`array<u32>`) and mark them as `is_batched: true` so the engine allocates the correct memory size for mass parallelism.
    ```javascript
    getResources() {
        return {
            bindings: [
                { name: 'a_val', role: 'input', access: 'read', dataType: 'array<u32>', is_batched: true },
                { name: 'results', role: 'output', access: 'read_write', dataType: 'array<u32>', is_batched: true } 
            ],
            libs: this.libs
        };
    }
    ```

### Step 2: Write the Batched WGSL
When writing the execution string via `getExecutionWGSL()`, **you must account for parallel execution**. 
Every thread (job) reads from the same flat memory buffer. You must offset your reads and writes using the `job_id`:
```wgsl
let input_offset = job_id * LIMB_COUNT;
var a_mwn: MWN;
for (var i = 0u; i < LIMB_COUNT; i = i + 1u) {
    a_mwn.limbs[i] = ${resource_map.get('a_val')}[input_offset + i];
}
```

### Step 3: Format the Inputs
The WebGPU engine expects flat `Uint32Array` buffers. If your data generator gives you an array of `MultiWordNumber` objects, you must flatten them into a single contiguous array where each job's limbs are appended sequentially.

### Step 4: The Validation Loop
After the engine returns the result buffer, slice it into individual `LIMB_COUNT` arrays, reconstruct `MultiWordNumber` objects from them, and use `.compareTo()` against your CPU calculated answers.

> [!WARNING]  
> **The Overflow Boundary Rule**  
> The GPU standard library implements *fixed-width* arithmetic (e.g., if you add two 256-bit numbers and it overflows, it drops the final carry). However, the CPU `MultiWordNumber` class is dynamically sized; it will push an extra limb to preserve the carry. 
> **To validate correctly, you must truncate the CPU's overflow limb before comparing.**
> ```javascript
> if (cpu_result.limbs.length > LIMB_COUNT) {
>     cpu_result.limbs.length = LIMB_COUNT;
> }
> cpu_result.normalize();
> ```

---

## 3. How to Run Tests

Tests are executed within a headless browser environment orchestrated by a WebSocket server.

1.  **Start the WebSocket Server:**
    *(Ensure your server `node socket_server.js` is running and the browser client is connected.)*
2.  **Dispatch the Test Script:**
    Use `curl` to pipe your test script over WebSocket. Base64 encoding is used to safely transport the script over JSON.
    ```bash
    base64 -i Numerak/tests/engine_v2/robust_mwn_test.js | curl -s -d @- -X POST "http://[::1]:8080/run"
    ```
3.  **View Results:**
    The CLI will output the streaming `[LOG]`, `[SUCCESS]`, and `[ERROR]` messages emitted by your test's internal reporter.

---

## 4. Development Best Practices & Gotchas

*   **WGSL Reserved Keywords:** WGSL is incredibly strict. Do **not** use names like `target`, `matrix`, `vec`, or `color` for your storage buffer bindings. If a script mysteriously fails with `[Invalid ShaderModule]`, check your binding names.
*   **Struct Dependencies (`GraphCompiler.js`):** If you add a new library function that returns a custom type (like `DoubleMWN`), that `struct` must be explicitly defined globally at the top of the WGSL string inside `GraphCompiler._generateWGSL()`. The standard library files do *not* carry their own struct definitions.
*   **Dynamic Scaling (`DOUBLE_LIMB_COUNT`):** The Numerak Engine supports dynamic `LIMB_COUNT` sizing at runtime via configuration options (e.g., `new window.NumerakEngineV2(runtime, { limbCount: 16, fpBits: 256 })`). Standard libraries **must never** use hardcoded array bounds (like `array<u32, 16>`). For intermediate double-width calculations, always use the dynamically injected WGSL constant `const DOUBLE_LIMB_COUNT: u32 = LIMB_COUNT * 2u;` to parameterize your array sizes. All complex fixed-point and modular standard libraries (`mwn_fp_multiply`, `mwn_mod_exp`, etc.) have been updated to adhere to this standard.
*   **Module Caching:** If you update core CPU JS files (like `test_data_generator.js`), the browser environment may aggressively cache the old ES6 module. If you see impossible mathematical discrepancies during development, refresh the browser window connected to the WebSocket server.
