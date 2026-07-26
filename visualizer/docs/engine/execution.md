# Engine Execution API

---

## `async run(payload)`
Executes the compiled Megakernel on the GPU using the provided payload data.
- **Parameters**: 
  - `payload` (Object): A dictionary mapping input node IDs to their respective Multi-Word Number arrays (e.g., `{ 'X': [...], 'W': [...] }`).
- **Returns**: A Promise that resolves to the final state of the `HEAP` (the memory buffer) after execution completes.

---

## `dispatch(instructionBuffer, payloadBuffer)`
An internal low-level method invoked by `run()`. It orchestrates writing the input data and instruction pointers to the GPU via `device.queue.writeBuffer()` and immediately triggers a compute pass.

---

## `clearCache()`
Clears the `runtime.engineCache`. Useful if graph configurations have mutated heavily and standard compilation logic must be refreshed.
