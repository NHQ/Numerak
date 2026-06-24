import { GoldenDorf } from '../engine/GoldenDorf.js';
import { CalculusParser } from '../engine/CalculusParser.js';

export class GoldenKANLayer {
    constructor(inputSize, outputSize) {
        this.inputSize = inputSize;
        this.outputSize = outputSize;
        
        // edges[i][j] connects input i to output j
        // Each edge is a GoldenDorf (the 1D shape parameter)
        this.edges = [];
        for (let i = 0; i < inputSize; i++) {
            let row = [];
            for (let j = 0; j < outputSize; j++) {
                // Initialize edge shape to a simple curve F_4 (val 3)
                let ast = CalculusParser.parseMatrix('4');
                row.push(new GoldenDorf([ast]));
            }
            this.edges.push(row);
        }
    }
    
    /**
     * Forward pass.
     * @param {GoldenDorf[]} inputs - Array of input Dorfs
     * @returns {GoldenDorf[]} - Array of output Dorfs
     */
    forward(inputs) {
        if (inputs.length !== this.inputSize) throw new Error("Input size mismatch");
        
        let outputs = [];
        for (let j = 0; j < this.outputSize; j++) {
            let outJ = null;
            for (let i = 0; i < this.inputSize; i++) {
                let x = inputs[i];
                let phi = this.edges[i][j]; // Edge shape polynomial
                
                // Signal travels along edge and is convolved algebraically
                let edgeResult = x.mul(phi); 
                
                if (outJ === null) {
                    outJ = edgeResult;
                } else {
                    outJ = outJ.add(edgeResult);
                }
            }
            outputs.push(outJ);
        }
        return outputs;
    }
}
