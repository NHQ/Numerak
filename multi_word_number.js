// multi_word_number.js
const LIMB_BITS = 32;
const LIMB_BASE = 2 ** LIMB_BITS;

class MultiWordNumber {
    constructor(source, numLimbs = 4) {
        this.limbs = new Array(numLimbs).fill(0);
        if (source === undefined || source === null) {
            return;
        }

        if (source instanceof MultiWordNumber) {
            this.limbs = [...source.limbs];
            return;
        }
        
        if (Array.isArray(source) || ArrayBuffer.isView(source)) {
            const len = Math.min(source.length, this.limbs.length);
            for (let i = 0; i < len; i++) {
                this.limbs[i] = source[i];
            }
            return;
        }

        // Use BigInt ONLY for initial parsing of large number strings.
        let value = BigInt(source);
        let i = 0;
        while (value > 0n && i < numLimbs) {
            this.limbs[i] = Number(value & ((1n << BigInt(LIMB_BITS)) - 1n));
            value >>= BigInt(LIMB_BITS);
            i++;
        }
    }

    clone() { return new MultiWordNumber(this); }

    isZero() {
        return this.limbs.every(l => l === 0);
    }

    normalize() {
        // Trim leading zeros
        let lastNonZero = -1;
        for (let i = this.limbs.length - 1; i >= 0; i--) {
            if (this.limbs[i] !== 0) {
                lastNonZero = i;
                break;
            }
        }
        if (lastNonZero === -1) {
            this.limbs = [0];
        } else {
            this.limbs.length = lastNonZero + 1;
        }
        return this;
    }

    compareTo(other) {
        this.normalize();
        other.normalize();
        if (this.limbs.length > other.limbs.length) return 1;
        if (this.limbs.length < other.limbs.length) return -1;

        for (let i = this.limbs.length - 1; i >= 0; i--) {
            const a = this.limbs[i] || 0;
            const b = other.limbs[i] || 0;
            if (a > b) return 1;
            if (a < b) return -1;
        }
        return 0;
    }

    add(other) {
        const len = Math.max(this.limbs.length, other.limbs.length);
        const newMwn = new MultiWordNumber(undefined, len);
        let carry = 0;
        for (let i = 0; i < len; i++) {
            const a = this.limbs[i] || 0;
            const b = other.limbs[i] || 0;
            const sum = a + b + carry;
            newMwn.limbs[i] = sum % LIMB_BASE;
            carry = Math.floor(sum / LIMB_BASE);
        }
        if (carry > 0) {
            newMwn.limbs.push(carry);
        }
        return newMwn.normalize();
    }

    sub(other) {
        if (this.compareTo(other) < 0) {
            throw new Error("Subtraction result would be negative.");
        }
        const newMwn = this.clone();
        let borrow = 0;
        for (let i = 0; i < this.limbs.length; i++) {
            const a = this.limbs[i] || 0;
            const b = other.limbs[i] || 0;
            let diff = a - b - borrow;
            if (diff < 0) {
                diff += LIMB_BASE;
                borrow = 1;
            } else {
                borrow = 0;
            }
            newMwn.limbs[i] = diff;
        }
        return newMwn.normalize();
    }

    mul(other) {
        // This is a placeholder. CPU multiplication of 32-bit limbs is complex
        // in JS without BigInt due to the 53-bit precision limit on Number.
        // The srm_log2 function will use the GPU-accelerated multiply instead.
        const p = this.toBigInt() * other.toBigInt();
        return new MultiWordNumber(p.toString(), this.limbs.length + other.limbs.length);
    }

    div(divisor) {
        // CPU division is non-trivial to implement without BigInt.
        throw new Error("CPU division is not implemented. Use the GPU-based divide method in the engine.");
    }

    shiftRight(bits) {
        if (typeof bits !== 'number') {
            try { bits = Number(bits); } catch (e) { throw new Error("shiftRight bits must be a number."); }
        }
        if (bits === 0) return this.clone();
        if (bits < 0) throw new Error("Negative shift not supported");

        const result = new MultiWordNumber(undefined, this.limbs.length);
        const limbShift = Math.floor(bits / LIMB_BITS);
        const bitShift = bits % LIMB_BITS;

        if (limbShift >= this.limbs.length) {
            return result; // All limbs shifted out, result is zero.
        }

        if (bitShift === 0) {
            for (let i = 0; i < this.limbs.length - limbShift; i++) {
                result.limbs[i] = this.limbs[i + limbShift];
            }
        } else {
            const carryShift = LIMB_BITS - bitShift;
            for (let i = 0; i < this.limbs.length - limbShift; i++) {
                const highPart = this.limbs[i + limbShift] >>> bitShift;
                let lowPart = 0;
                if (i + limbShift + 1 < this.limbs.length) {
                    lowPart = (this.limbs[i + limbShift + 1] << carryShift);
                }
                result.limbs[i] = (highPart | lowPart) >>> 0;
            }
        }
        return result.normalize();
    }

    shiftLeft(bits) {
        if (typeof bits !== 'number') {
            try { bits = Number(bits); } catch (e) { throw new Error("shiftLeft bits must be a number."); }
        }
        if (bits === 0) return this.clone();
        if (bits < 0) throw new Error("Negative shift not supported");

        const limbShift = Math.floor(bits / LIMB_BITS);
        const bitShift = bits % LIMB_BITS;
        const newLimbs = new Array(this.limbs.length + limbShift).fill(0);

        if (bitShift === 0) {
            for (let i = 0; i < this.limbs.length; i++) {
                newLimbs[i + limbShift] = this.limbs[i];
            }
        } else {
            const carryShift = LIMB_BITS - bitShift;
            let carry = 0;
            for (let i = 0; i < this.limbs.length; i++) {
                const current = this.limbs[i];
                const newLimb = (current << bitShift) | carry;
                newLimbs[i + limbShift] = newLimb >>> 0;
                carry = current >>> carryShift;
            }
            if (carry > 0) {
                newLimbs.push(carry);
            }
        }
        
        const result = new MultiWordNumber(undefined, newLimbs.length);
        result.limbs = newLimbs;
        return result.normalize();
    }

    msb() {
        this.normalize();
        if (this.isZero()) return -1;
        const lastLimb = this.limbs[this.limbs.length - 1];
        const limb_msb = Math.floor(Math.log2(lastLimb));
        return ((this.limbs.length - 1) * LIMB_BITS) + limb_msb;
    }

    toBigInt() {
        let result = 0n;
        for (let i = this.limbs.length - 1; i >= 0; i--) {
            result = (result << BigInt(LIMB_BITS)) + BigInt(this.limbs[i]);
        }
        return result;
    }
    
    toString(fractionalLimbs = 0) {
        if (fractionalLimbs === 0) {
            return this.toBigInt().toString();
        }
        const fractionalBits = BigInt(fractionalLimbs * LIMB_BITS);
        const val = this.toBigInt();
        const integerPart = (val >> fractionalBits).toString();
        const fractionalPart = val & ((1n << fractionalBits) - 1n);

        if (fractionalPart === 0n) {
            return integerPart + ".0";
        }

        // Manual decimal conversion to avoid floating point issues
        let tempFrac = fractionalPart;
        let fracString = "";
        const ten = 10n;
        
        // We'll calculate a reasonable number of decimal places
        for(let i = 0; i < 18; i++) { 
            tempFrac *= ten;
            const digit = tempFrac >> fractionalBits;
            fracString += digit.toString();
            tempFrac &= ((1n << fractionalBits) - 1n);
            if (tempFrac === 0n) break; // Stop if there's no remainder
        }

        return `${integerPart}.${fracString.replace(/0+$/, '') || '0'}`;
    }

    toNumber(fractionalLimbs = 0) {
        const fractionalBits = fractionalLimbs * LIMB_BITS;
        const scale = 2.0 ** fractionalBits;
        
        let total = 0;
        const limb_base_val = 2.0 ** LIMB_BITS;

        // Use BigInt for conversion to avoid precision loss on large numbers,
        // as JS `Number` can only safely handle up to 53 bits.
        const bigIntVal = this.toBigInt();
        
        // This is still tricky. If the number is large, converting to Number loses precision.
        // We assume the numbers we are converting are within the safe range of JS Number.
        return Number(bigIntVal) / scale;
    }

    static fromNumber(number, totalLimbs = 4, fractionalLimbs = 0) {
        const mwn = new MultiWordNumber(undefined, totalLimbs);
        const fractionalBits = fractionalLimbs * LIMB_BITS;
        const scale_bigint = 1n << BigInt(fractionalBits);

        let totalValue;
        
        const numStr = number.toString();

        if (numStr.includes('e')) {
            // Scientific notation (e.g., "1.23e+30" or "1e-5")
            const [mantissa, exponent] = numStr.split('e');
            const [m_int, m_frac = ''] = mantissa.split('.');
            
            const exp_val = parseInt(exponent, 10);
            const m_frac_len = m_frac.length;
            const mantissa_int = BigInt(m_int + m_frac);
            const total_exp = BigInt(exp_val) - BigInt(m_frac_len);

            let num_val = mantissa_int;
            let den_val = 1n;

            if (total_exp > 0) {
                num_val *= 10n ** total_exp;
            } else if (total_exp < 0) {
                den_val *= 10n ** (-total_exp);
            }
            
            totalValue = (num_val * scale_bigint) / den_val;

        } else if (numStr.includes('.')) {
            // Standard decimal format string
            const parts = numStr.split('.');
            const integerPart = BigInt(parts[0]);
            
            let fracStr = parts[1];
            const CHUNK_SIZE = 18; 
            let fractionalPart = 0n;
            let currentScale = 1n;

            for (let i = 0; i < fracStr.length; i += CHUNK_SIZE) {
                const chunk = fracStr.substring(i, i + CHUNK_SIZE);
                const chunkBigInt = BigInt(chunk);
                const chunkScale = 10n ** BigInt(chunk.length);
                
                fractionalPart = (fractionalPart * chunkScale) + chunkBigInt;
                currentScale *= chunkScale;
            }
            
            const scaledFrac = (fractionalPart * scale_bigint) / currentScale;
            totalValue = (integerPart * scale_bigint) + scaledFrac;

        } else {
            // Integer format string (from Number, BigInt, or string)
            totalValue = BigInt(numStr) * scale_bigint;
        }

        let temp = totalValue;
        let i = 0;
        while (temp > 0n && i < totalLimbs) {
            mwn.limbs[i] = Number(temp & ((1n << BigInt(LIMB_BITS)) - 1n));
            temp >>= BigInt(LIMB_BITS);
            i++;
        }
        return mwn;
    }

    static powerOfTwo(k, numLimbs, fractionalLimbs = 0) {
        const totalBits = k + (fractionalLimbs * LIMB_BITS);
        const mwn = new MultiWordNumber(undefined, numLimbs);
        const limbIndex = Math.floor(totalBits / LIMB_BITS);
        const bitIndex = totalBits % LIMB_BITS;
        if (limbIndex < numLimbs) {
            mwn.limbs[limbIndex] = 1 << bitIndex;
        }
        return mwn;
    }
}

export { MultiWordNumber };
if (typeof window !== 'undefined') {
    window.LIMB_BITS = LIMB_BITS;
}
