/**
 * Defines the Universal Power Bin Array (PBA) Types for the GPU Orchestrator.
 */

export const PBAType = {
    /**
     * Classic Positional Bit Array.
     * Exponents are implicitly defined as 2^i.
     * Mutation rule: CSA Adder (2 * 2^i = 2^{i+1})
     */
    ORDINAL_BASE2: 'ORDINAL_BASE2',
    
    /**
     * Zeckendorf / Golden Algebra.
     * Exponents are implicitly defined as phi^i (Fibonacci numbers F_i).
     * Mutation rules: 
     * 1. 2*F_k = F_{k+1} + F_{k-2}
     * 2. F_k + F_{k+1} = F_{k+2}
     */
    ORDINAL_BASE_PHI: 'ORDINAL_BASE_PHI',
    
    /**
     * Non-ordinal custom graph topologies.
     * Exponents for each bin are provided explicitly via an external word buffer.
     */
    CUSTOM_TOPOLOGY: 'CUSTOM_TOPOLOGY',
    
    /**
     * Formulaic Pattern.
     * A single opcode prescribes the sequence of exponents algorithmically.
     * e.g., Pyramids of squares (2, 4, 16, 256), avoiding large buffer transfers.
     */
    FORMULAIC_PATTERN: 'FORMULAIC_PATTERN'
};

export class PBADescriptor {
    constructor(type, options = {}) {
        if (!Object.values(PBAType).includes(type)) {
            throw new Error(`Invalid PBA Type: ${type}`);
        }
        
        this.type = type;
        
        // Only required if type === CUSTOM_TOPOLOGY
        this.exponentBuffer = options.exponentBuffer || null;
        
        // Only required if type === FORMULAIC_PATTERN
        this.formulaOpcode = options.formulaOpcode || null;
    }
    
    getWGSLFlags() {
        return {
            IS_ORDINAL_BASE2: this.type === PBAType.ORDINAL_BASE2 ? 1 : 0,
            IS_ORDINAL_BASE_PHI: this.type === PBAType.ORDINAL_BASE_PHI ? 1 : 0,
            IS_CUSTOM_TOPOLOGY: this.type === PBAType.CUSTOM_TOPOLOGY ? 1 : 0,
            IS_FORMULAIC_PATTERN: this.type === PBAType.FORMULAIC_PATTERN ? 1 : 0,
            FORMULA_OPCODE: this.formulaOpcode || 0
        };
    }
}
