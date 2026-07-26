# Writing Processes

To add a new mathematical node to the GPU engine, you must create a `Process` class.

## The Process Class

Every process (e.g., `MWNTransposeProcess`) must implement two core methods:

### `getResources(options)`
Defines the required bindings (pointers to inputs/outputs), dynamic uniforms (shape parameters), required static WGSL libraries, and working registers.

```javascript
    getResources(options) {
        return {
            bindings: [
                { name: 'A', type: 'input', size: 'arg_rows * arg_cols' },
                { name: 'Output', type: 'output', size: 'arg_rows * arg_cols' }
            ],
            uniforms: [
                { name: 'arg_rows', dataType: 'u32' },
                { name: 'arg_cols', dataType: 'u32' }
            ],
            libs: []
        };
    }
```

### `getExecutionWGSL(resources)`
Returns the raw WGSL string that will be injected into the Megakernel switch statement.

```javascript
    getExecutionWGSL(resources) {
        return `
    let rows = INSTRUCTIONS[op_ptr + 3u];
    let cols = INSTRUCTIONS[op_ptr + 4u];
    
    // Iterate and write to HEAP[${resources.get('Output')} + index]
`;
    }
```

**Crucial Note:** You must dynamically read parameters directly from `INSTRUCTIONS[op_ptr + offset]`. Hardcoding values during Javascript compilation will cause the process to fail when the graph utilizes varying tensor shapes.
