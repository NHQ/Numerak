// pba-graph.js
// This file requires PowerBinArray from nova.js to be loaded first.

/**
 * PBAGraph allows for building a chain of PowerBinArray operations
 * without immediate execution. The chain of operations is stored as a graph
 * (currently a simple list) and can be executed at a later time with exec().
 *
 * This creates a separation between defining a computation and running it,
 * which opens the door for future optimizations like JIT compilation,
 * graph simplification, or compiling the entire chain to a single GPU kernel.
 */
class PBAGraph {
    /**
     * @param {number|string|bigint|PowerBinArray} source The initial value for the computation graph.
     */
    constructor(source) {
        // The initial value to start the computation chain.
        this._initialValue = source instanceof PowerBinArray ? source.clone() : source;
        // The graph is a list of operations to be performed in sequence.
        this._graph = [];
    }

    /**
     * Executes the stored graph of operations sequentially.
     * @param {object} [options] Options for execution, including the backend adapter.
     * @param {PowerBinArrayJSAdapter|PowerBinArrayWebGPUAdapter} [options.backend] The computational backend.
     * @returns {PowerBinArray|object} The final result of the computation. If the last operation
     * was a `divide` without a chained operation, it returns the {quotient, remainder} object.
     */
    exec(options = {}) {
        // Start with a new PowerBinArray instance from the initial value.
        let result = new PowerBinArray(this._initialValue, options);

        // Sequentially apply each operation in the graph.
        for (const op of this._graph) {
            // Convert any PBAGraph arguments into regular PowerBinArray instances.
            const args = op.args.map(arg => arg instanceof PBAGraph ? arg.exec(options) : arg);
            
            // Call the corresponding method on the current result.
            const method = result[op.method];
            if (typeof method !== 'function') {
                throw new Error(`Invalid method in graph: ${op.method}`);
            }
            
            const opResult = method.apply(result, args);

            // Handle the output of the 'divide' method specifically.
            if (op.method === 'divide') {
                // If an output ('quotient' or 'remainder') is specified (either by implicit
                // chaining or an explicit .quotient()/.remainder() call), use that part.
                // Otherwise, the result is the entire division object.
                if (op.output === 'quotient') {
                    result = opResult.quotient;
                } else if (op.output === 'remainder') {
                    result = opResult.remainder;
                } else {
                    result = opResult;
                }
            } else {
                result = opResult;
            }
        }

        return result;
    }
}

// List of PowerBinArray methods that should be wrapped by PBAGraph.
const CHAINABLE_METHODS = [
    'add',
    'subtract',
    'multiply',
    'divide',
    'mod',
    'pow',
    'modPow',
    'shiftLeft',
    'shiftRight',
    'abs'
];

// Dynamically add the chainable methods to the PBAGraph prototype.
CHAINABLE_METHODS.forEach(methodName => {
    PBAGraph.prototype[methodName] = function(...args) {
        // If the previous operation was a division, and the user is chaining
        // another command, we implicitly assume they want to continue with the quotient.
        const lastOp = this._graph.length > 0 ? this._graph[this._graph.length - 1] : null;
        if (lastOp && lastOp.method === 'divide' && !lastOp.hasOwnProperty('output')) {
            lastOp.output = 'quotient';
        }
        
        this._graph.push({ method: methodName, args });
        return this; // Return the graph instance to allow chaining.
    };
});

// Add explicit methods for selecting division output, allowing for chains like:
// new PBAGraph(100).divide(7).remainder().add(1)
PBAGraph.prototype.quotient = function() {
    const lastOp = this._graph[this._graph.length - 1];
    if (!lastOp || lastOp.method !== 'divide') {
        throw new Error(".quotient() must be called immediately after .divide()");
    }
    // Explicitly set the desired output for the preceding 'divide' operation.
    lastOp.output = 'quotient';
    return this;
};

PBAGraph.prototype.remainder = function() {
    const lastOp = this._graph[this._graph.length - 1];
    if (!lastOp || lastOp.method !== 'divide') {
        throw new Error(".remainder() must be called immediately after .divide()");
    }
    // Explicitly set the desired output for the preceding 'divide' operation.
    lastOp.output = 'remainder';
    return this;
};