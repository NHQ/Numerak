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
   A utility that generates large, randomized batches of `MultiWordNumber` objects to serve as fuzz-testing input data.
4. **The CPU Validator (`multi_word_number.js`)**
   A JavaScript implementation of arbitrary precision mathematics powered by `BigInt`. This serves as the infallible "ground truth" to validate the GPU's output.

---

## 2. Writing a Robust Fuzz Test

The goal of a robust test is to mathematically prove a GPU kernel works by blasting it with thousands of randomized inputs and comparing the results against native CPU calculations.

*(Reference `tests/engine_v2/graph_chain_test.js` for the complete implementation of this pattern.)*

### Step 1: Use the NumerakGraph Builder API
Do **not** write bespoke `Process` wrapper classes inside your test files. Instead, use the high-level Builder API which automatically leverages the Standard Library.
```javascript
const { NumerakGraph, Numerak } = await import('../../numerak.js');
const builder = new NumerakGraph();

// Chain nodes together!
const sum_out = builder.add(builder.input('fuzz_a'), builder.input('fuzz_b'));
const final_out = builder.fpMultiply(sum_out, builder.input('fuzz_c'));

const graph = builder.nodes;
const finalOutputId = final_out.id;
```

### Step 2: Understanding Positional I/O Mapping (Under the Hood)
When the Builder API constructs the `graph`, it generates JSON objects using a strict positional array syntax. The Engine uses this array order to map external memory buffers (`fuzz_a`) to the Process's internal bindings (`input_0`, `input_1`).
```javascript
{
    id: 'fpMultiply_0',
    process: 'MWNFPMultiplyProcess',
    inputs: ['add_0_out', 'fuzz_c'], // Maps 'add_0_out' to input_0, 'fuzz_c' to input_1
    outputs: 'fpMultiply_0_out'      // Maps internal output_0 to 'fpMultiply_0_out'
}
```
*Note: Always use Arrays for `inputs` and Strings for `outputs`.*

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

Numerak supports several testing methodologies ranging from local Node.js REPLs to full browser-based WebGPU VMs.

### Method A: The Node.js REPL
For testing high-level mathematics, AST synthesis, or purely CPU-bound logic, you can use the Node.js REPL environment. 
- Example: `node tests/repl/api_new_methods_test.js`

### Method B: The Browser-Based WebGPU VM
Because WebGPU requires a browser context, Numerak tests are often executed within a live, non-headless browser VM connected to a local WebSocket server.

1. **Start the WebSocket Server:**
   Run `node socket_server.js` (or your equivalent server script). This spins up a local server on port `8080`.
2. **Open the VM Environment:**
   Navigate your actual browser to `http://localhost:8080/webgpu_test.html` (or the respective test HTML). Keep this window open; this is the live VM executing your commands.
3. **Dispatch the Test Script (Bash Pipeline):**
   Use `curl` to pipe your test script to the server, which forwards it to the open browser VM. Use `base64` to safely encode the payload. 
   You can also pipe the output through `grep` to filter for specific logs or success states:
   ```bash
   base64 -i Numerak/tests/engine_v2/robust_mwn_test.js | curl -s -d @- -X POST "http://localhost:8080/run" | grep -E "\[SUCCESS\]|\[ERROR\]"
   ```
4. **View Results:**
   The CLI (via the `curl` response) will stream the output directly from the browser VM.

---

## 4. Development Best Practices & Gotchas

*   **WGSL Reserved Keywords:** WGSL is incredibly strict. Do **not** use names like `target`, `matrix`, `vec`, or `color` for your storage buffer bindings. If a script mysteriously fails with `[Invalid ShaderModule]`, check your binding names.
*   **Struct Dependencies (`GraphCompiler.js`):** If you add a new library function that returns a custom type (like `DoubleMWN`), that `struct` must be explicitly defined globally at the top of the WGSL string inside `GraphCompiler._generateWGSL()`. The standard library files do *not* carry their own struct definitions.
*   **Dynamic Scaling (`DOUBLE_LIMB_COUNT`):** The Numerak Engine supports dynamic `LIMB_COUNT` sizing at runtime via configuration options (e.g., `new window.NumerakEngineV2(runtime, { limbCount: 16, fpBits: 256 })`). Standard libraries **must never** use hardcoded array bounds (like `array<u32, 16>`). For intermediate double-width calculations, always use the dynamically injected WGSL constant `const DOUBLE_LIMB_COUNT: u32 = LIMB_COUNT * 2u;` to parameterize your array sizes. All complex fixed-point and modular standard libraries (`mwn_fp_multiply`, `mwn_mod_exp`, etc.) have been updated to adhere to this standard.
*   **Module Caching:** If you update core CPU JS files (like `test_data_generator.js`), the browser environment may aggressively cache the old ES6 module. If you see impossible mathematical discrepancies during development, refresh the browser window connected to the WebSocket server.
