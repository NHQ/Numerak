# Engine Memory API

The Numerak engine utilizes a pre-allocated static `HEAP` buffer. Memory management is deterministic and mapped during compilation, preventing race conditions or allocation faults during execution.

---

## `async readHeap(targetIds)`
Once an execution pass is complete, `readHeap` pulls the raw 32-bit integer array from the GPU map back to the CPU.
- **Parameters**: 
  - `targetIds` (`Array<NodeID>`): An array of node IDs for which you want to retrieve the output data.
- **Returns**: A Javascript Object mapping `NodeID` to `MultiWordNumber` arrays (e.g. `{ 'Output1': [...], 'Output2': [...] }`).

---

## `writeHeap(data)`
(Internal) Streams data directly into the GPU Heap buffer prior to execution.
- **Parameters**: 
  - `data` (Uint32Array): The packed initialization buffer.
