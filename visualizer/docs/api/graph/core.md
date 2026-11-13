# NumerakGraph Core & Execution Engine

`NumerakGraph` (`numerak.js`) is the low-level directed acyclic graph (DAG) compiler and WebGPU execution orchestrator underlying `NumerakMathAPI`. It manages GPU buffer allocation, WGSL shader module assembly, pipeline caching, and batch-parallel workgroup dispatch.

```javascript
import { NumerakGraph } from './numerak.js';

const graph = new NumerakGraph();
await graph.init();
```

---

## Lifecycle & Initialization

### `new NumerakGraph()`
Creates a new graph instance with an empty node list (`this.nodes = []`), node registry (`this.nodeMap = new Map()`), and pipeline cache (`this.pipelineCache = new Map()`).

### `await graph.init()`
Requests a WebGPU adapter and device (`navigator.gpu` in browser environments or `webgpu` Dawn bindings in Node.js) with elevated storage buffer limits (`maxStorageBuffersPerShaderStage`, `maxStorageBufferBindingSize`, `maxComputeWorkgroupStorageSize`).
* **Returns:** `Promise<void>`

---

## Memory Allocation & Input Node Builders

Every value node in `NumerakGraph` represents a batch of $N$ (`size`) Multi-Word Numbers (`MWN`), where each element occupies `64` 32-bit unsigned integers (`256 bytes`, `2048 bits`) in little-endian word order (`word[0]` is least significant, `word[63]` is most significant).

### `graph.input(data, size)`
Allocates an input node initialized with raw integer data.
* **Parameters:**
  * `data` (`Uint32Array | number[] | number | BigInt`): Initial register contents. Scalar numbers or `BigInt` values are automatically unpacked into 64-word `Uint32Array` slices.
  * `size` (`number`, default `1`): Batch count (number of 2048-bit elements).
* **Returns:** `Node` (`{ id, type: 'input', data, size }`)

### `graph.fpInput(value, size)`
Allocates a Q1024.1024 fixed-point input node where bit `1024` (`word[32]`, bit `0`) represents $2^0 = 1.0$.
* **Parameters:**
  * `value` (`number | string | BigInt | Array`): Scalar or batch array of decimal strings / numbers.
  * `size` (`number`, default `1`): Batch count.
* **Returns:** `Node`

---

## Compilation & Execution Pipeline

### `await graph.compute(outputNode)`
Compiles and dispatches all process nodes required to evaluate `outputNode`, then maps the resulting GPU storage buffer back to CPU memory.

1. **Buffer Allocation**: Allocates `GPUBuffer` instances (`STORAGE | COPY_SRC | COPY_DST`) for every `input` node and every intermediate/terminal `process` node.
2. **Process Initialization (`process.init(device)`)**: Lazily compiles each node's WGSL shader module (`mwn.wgsl`, `mwn_adic.wgsl`, `mwn_golden_multiply.wgsl`, etc.) and binds `GPUBindGroupLayout` descriptors.
3. **Command Encoding (`process.recordCommands(encoder, ...)`)**: Records compute pass dispatches in topological order. Batch-parallel processes dispatch $\lceil \text{size} / 64 \rceil$ workgroups of 64 threads (one thread per 2048-bit number), while intra-element parallel processes (such as `MWNAdicProcess` with `size === 1`) distribute work across up to 64 threads inside the workgroup.
4. **Readback**: Copies `outputNode`'s storage buffer to a `MAP_READ` staging buffer and resolves to a `Uint32Array` of length `64 * outputNode.size`.

* **Parameters:**
  * `outputNode` (`Node`): Target graph node to evaluate.
* **Returns:** `Promise<Uint32Array>`

```javascript
const graph = new NumerakGraph();
await graph.init();

const a = graph.input(100000000000000000000n, 1);
const b = graph.input(233n, 1);
const sumNode = graph.add(a, b, 1);

const resultWords = await graph.compute(sumNode);
console.log("Least significant word:", resultWords[0]);
```

---

## Graph Serialization & Distributed Partitioning

### `graph.serialize()`
Serializes the DAG topology (`nodes`, `op` types, dependencies, and raw `Uint32Array` input payloads) into a JSON string for cross-worker or distributed GPU execution.
* **Returns:** `string` (JSON)

### `NumerakGraph.deserialize(jsonString, device)` *(static)*
Reconstructs a runnable `NumerakGraph` instance from a serialized JSON payload.
* **Parameters:**
  * `jsonString` (`string`): Serialized graph JSON.
  * `device` (`GPUDevice`, optional): Existing WebGPU device to attach.
* **Returns:** `NumerakGraph`
