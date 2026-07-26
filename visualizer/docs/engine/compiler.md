# Graph Compiler

The `GraphCompiler` (`GraphCompiler.js`) is responsible for translating the AST defined by `NumerakGraph` into the physical resources required by the GPU Megakernel.

## Compilation Steps

1. **Topological Sort**: Traverses the graph to resolve dependencies and establish the correct execution order.
2. **Heap Allocation**: Assigns static memory locations (`ext_id`) in the global `HEAP` array to each node based on the tensor size and arbitrary precision `limbCount`.
3. **Opcode Resolution**: Maps each `Process` class to a unique integer `opcode`.
4. **Instruction Packing**: Generates the unified `INSTRUCTIONS` Uint32Array buffer, packing the `opcode`, input pointers, output pointers, and process-specific dynamic parameters.
5. **Megakernel Generation**: Emits the final WGSL string by combining the static `wgsl_libs` and injecting the `switch(opcode)` logic for every registered process.
