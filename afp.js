// afp.js - AstrolargeFixedPointAdapter Backend for PowerBinArray

class AstrolargeFixedPointAdapter {
    constructor(options = {}) {
        this.precision = options.precision || 64; // Default to 64 bits of fractional precision
        this.ONE = 1n << BigInt(this.precision);
        this.TWO = 2n << BigInt(this.precision);
        
        // Golden Calculus context
        this.PHI_FIXED = null;
        this.LOG2_PHI_FIXED = null;
        this.C_QBITS_OFFSET_FIXED = null;
        this.LN_PHI_FIXED = this.div(this.fromInt(9848), this.fromInt(20465)); // Pre-calculated ln(phi)

        this._precomputeConstants();
    }

    _precomputeConstants() {
        // Precompute roots of 2 for fast pow2 implementation
        this.PRECOMPUTED_ROOTS_OF_2 = [];
        let current_root = this.TWO;
        for (let i = 0; i < this.precision; i++) {
            current_root = this.sqrt(current_root);
            this.PRECOMPUTED_ROOTS_OF_2.push(current_root);
        }
    }

    // --- Core Conversion and Utility Methods ---

    fromInt(n) { return BigInt(n) << BigInt(this.precision); }
    toInt(fp) { return fp >> BigInt(this.precision); }
    
    fromString(s) {
        // Basic string to fixed-point conversion
        return this.fromInt(BigInt(s));
    }

    toString(fp, base = 10) {
        if (base !== 10) throw new Error("toString for non-base10 not implemented in AFP.");
        const sign = fp < 0n ? "-" : "";
        const absVal = fp < 0n ? -fp : fp;
        const intPart = this.toInt(absVal);
        const fracPart = absVal & (this.ONE - 1n);
        
        let fracStr = "";
        let tempFrac = fracPart;
        for (let i = 0; i < 10; i++) { // 10 decimal places for preview
            tempFrac *= 10n;
            const digit = this.toInt(tempFrac);
            fracStr += digit;
            tempFrac -= this.fromInt(digit);
        }
        return `${sign}${intPart}.${fracStr}`;
    }

    // --- Fixed-Point Arithmetic ---

    add(a, b) { return a + b; }
    subtract(a, b) { return a - b; }

    multiply(a, b) {
        const product = a * b;
        // Add half for rounding before shifting
        const rounding = (product >= 0n) ? (this.ONE >> 1n) : -(this.ONE >> 1n);
        return (product + rounding) >> BigInt(this.precision);
    }

    div(a, b) {
        if (b === 0n) throw new Error("Division by zero.");
        // Scale up numerator for division
        const scaledA = a << BigInt(this.precision);
        const rounding = (scaledA >= 0n) ? (b >> 1n) : -(b >> 1n);
        return (scaledA + rounding) / b;
    }
    
    sqrt(n) {
        if (n < 0n) throw new Error("Cannot compute square root of a negative number.");
        if (n === 0n) return 0n;
        let x = n;
        let prev_x;
        // Use Newton's method
        for (let i = 0; i < 100; i++) {
            prev_x = x;
            x = (x + this.div(n, x)) >> 1n;
            if (x === prev_x) break;
        }
        return x;
    }

    log2(x) {
        if (x <= 0n) throw new Error("Log2 of non-positive number.");
        const integerPart = BigInt(x.toString(2).length - 1 - this.precision);
        let y = this.div(x, (1n << (integerPart + BigInt(this.precision)) ));
        
        let result = this.fromInt(integerPart);
        
        for(let i=0; i<this.precision; i++) {
            y = this.multiply(y, y);
            if (y >= this.TWO) {
                y = this.div(y, this.TWO);
                result += (this.ONE >> BigInt(i + 1));
            }
        }
        return result;
    }

    pow2(x) {
        const intPart = this.toInt(x);
        const fracPart = x & (this.ONE - 1n);
        
        let result = this.ONE << intPart;
        
        for (let i = 0; i < this.precision; i++) {
            if ((fracPart >> BigInt(this.precision - 1 - i)) & 1n) {
                result = this.multiply(result, this.PRECOMPUTED_ROOTS_OF_2[i]);
            }
        }
        return result;
    }

    pow(base, exp) {
        if (base < 0n) throw new Error("pow with negative base not supported yet.");
        const log2_base = this.log2(base);
        const product = this.multiply(log2_base, exp);
        return this.pow2(product);
    }

    // --- Golden Calculus Methods ---

    setDefaultGoldenContext(gLarge, gSmall, gC) {
        return this.setGoldenContext(gLarge, gSmall, gC);
    }

    setGoldenContext(gLarge = null, gSmall = null, gC = null) {
        if (gLarge && gSmall) {
            this.PHI_FIXED = this.div(this.fromInt(gLarge), this.fromInt(gSmall));
        } else {
            const sqrt5 = this.sqrt(this.fromInt(5n));
            this.PHI_FIXED = (this.fromInt(1n) + sqrt5) >> 1n;
        }
        this.LOG2_PHI_FIXED = this.log2(this.PHI_FIXED);
        this.INV_LOG2_PHI_FIXED = this.div(this.ONE, this.LOG2_PHI_FIXED);
        
        if (gC) {
            const gC_fp = this.fromInt(gC);
            const log2_gC = this.log2(gC_fp);
            const logPhi_gC = this.multiply(log2_gC, this.INV_LOG2_PHI_FIXED);
            this.C_QBITS_OFFSET_FIXED = logPhi_gC & (this.ONE - 1n); // Keep fractional part
        } else {
            const sqrt5 = this.sqrt(this.fromInt(5n));
            const log2_sqrt5 = this.log2(sqrt5);
            const logPhi_sqrt5 = this.multiply(log2_sqrt5, this.INV_LOG2_PHI_FIXED);
            const c_val = this.fromInt(2n) - logPhi_sqrt5;
            this.C_QBITS_OFFSET_FIXED = c_val & (this.ONE - 1n); // Keep fractional part
        }

        // Calculate delta precisely using gLog and gExp at the context's bit precision:
        // delta = gLog(gExp(N) + gExp(N-2)) - N
        const n_val = 10n;
        const n_fp = this.fromInt(n_val);
        const nm2_fp = this.fromInt(n_val - 2n);
        const expSum = this.add(this.gExp(n_fp), this.gExp(nm2_fp));
        this.DELTA_FIXED = this.subtract(this.gLog(expSum), n_fp);
        this.goldenDiscriminant = this.DELTA_FIXED;
        return this;
    }

    gLog(value_fp) {
        if (!this.PHI_FIXED) throw new Error("Golden context (Phi) not set.");
        const log2_V = this.log2(value_fp);
        const logPhi_V = this.multiply(log2_V, this.INV_LOG2_PHI_FIXED);
        return this.subtract(logPhi_V, this.C_QBITS_OFFSET_FIXED);
    }

    gExp(ordinal_fp) {
        if (!this.PHI_FIXED) throw new Error("Golden context (Phi) not set.");
        const effective_ordinal = this.add(ordinal_fp, this.C_QBITS_OFFSET_FIXED);
        return this.pow(this.PHI_FIXED, effective_ordinal);
    }
    
    exp_via_phi(N_fp) {
        if (!this.LN_PHI_FIXED) throw new Error("ln(phi) not set.");
        const exponent = this.div(N_fp, this.LN_PHI_FIXED);
        return this.pow(this.PHI_FIXED, exponent);
    }
}

export function deriveGoldenDiscriminant(fpBits = 128) {
    const adapter = new AstrolargeFixedPointAdapter({ precision: fpBits });
    adapter.setGoldenContext();
    return adapter.DELTA_FIXED;
}

AstrolargeFixedPointAdapter.deriveGoldenDiscriminant = deriveGoldenDiscriminant;

if (typeof window !== 'undefined') {
    window.AstrolargeFixedPointAdapter = AstrolargeFixedPointAdapter;
    window.deriveGoldenDiscriminant = deriveGoldenDiscriminant;
}

if (typeof module !== 'undefined' && module.exports) {
    module.exports = AstrolargeFixedPointAdapter;
    module.exports.deriveGoldenDiscriminant = deriveGoldenDiscriminant;
}

export default AstrolargeFixedPointAdapter;

