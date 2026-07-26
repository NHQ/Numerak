# Engine Runtime API

The `NumerakEngineV2` (or simply the Engine) manages the WebGPU device, Megakernel generation, payload execution, and GPU memory mapping.

---

## `async initEngine()`
A global initializer that acquires a `GPUDevice` adapter and validates required hardware limits.
- **Returns**: A Promise that resolves when the WebGPU adapter is ready.

---

## `new NumerakEngineV2(graph, options)`
Initializes the runtime engine, compiles the provided `NumerakGraph`, and uploads the Megakernel to the GPU.
- **Parameters**: 
  - `graph` (NumerakGraph): The pre-compiled computational graph.
  - `options` (Object): Configuration options.
    - `cachePipeline` (Boolean): Determines if the WGSL pipeline is cached for future executions of graphs with identical signatures.
