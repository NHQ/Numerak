# Graph Core API

The `NumerakGraph` class is the high-level interface used to define the computational AST (Abstract Syntax Tree) that is eventually compiled into WebGPU instructions.

## `new NumerakGraph(options)`
Initializes a new computation graph.
- **`options`** (Object): Configuration options.
  - `limbCount` (Number, default `8`): The number of 32-bit integer limbs per Multi-Word Number.
  - `fpBits` (Number, default `128`): The number of fractional bits in the fixed-point representation.

---

## `tensor(array_of_bigints)`
Creates a static tensor initialized with the provided values.
- **Parameters**: 
  - `array_of_bigints` (`Array<BigInt>`): The values to initialize the tensor with.
- **Returns**: A node ID representing the tensor.

---

## `input(external_id)`
Registers a named external input tensor. The actual data will be provided during engine execution via the payload.
- **Parameters**: 
  - `external_id` (String): The named identifier (e.g., `'X'`).
- **Returns**: A node ID representing the input.

---

## `addNode(process, inputs, params = {})`
Manually adds a custom process node to the graph. This is primarily used internally by the API methods, but can be used to inject custom logic.
- **Parameters**:
  - `process` (Process Class): The process class to instantiate.
  - `inputs` (`Array<NodeID>`): The dependencies of this node.
  - `params` (Object): Configuration parameters for the process (e.g., shape).
- **Returns**: A node ID.

---

## `optimize(targetIds, options = {})`
Optimizes the graph structure leading to the specified target IDs by executing Dead Code Elimination (DCE) and Constant Folding.
- **Parameters**:
  - `targetIds` (`Array<NodeID>`): The final output nodes you intend to compute.
  - `options` (Object): Optimization configurations.
- **Returns**: An optimized Sub-Graph ready for compilation.
