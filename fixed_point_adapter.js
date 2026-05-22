// This script assumes MultiWordNumber and LIMB_BITS are already loaded into the global scope.
class FixedPointAdapter {
    // ... (class implementation remains the same) ...
    constructor(fractionalLimbs, engine) {
        this.engine = engine;
        this.fractionalLimbs = fractionalLimbs;
        this.fractionalBits = this.fractionalLimbs * window.LIMB_BITS;
        this.ONE = new window.MultiWordNumber(1n).shiftLeft(BigInt(this.fractionalBits));
        this.TWO = new window.MultiWordNumber(2n).shiftLeft(BigInt(this.fractionalBits));
        this.HALF = new window.MultiWordNumber(1n).shiftLeft(BigInt(this.fractionalBits - 1));
        // Note: _precomputeRootsOf_2 is now async, but constructors cannot be.
        // This needs to be called externally after construction.
    }
    async _precomputeRootsOf_2(){
        this.PRECOMPUTED_ROOTS_OF_2 = [];
        let currentRoot = this.TWO;
        for (let i = 0; i < Number(this.fractionalBits); i++) {
            currentRoot = await this.sqrt(currentRoot);
            this.PRECOMPUTED_ROOTS_OF_2.push(currentRoot);
        }
    }
    async from(source) {
        if (typeof source === 'string' && source.includes('.')) {
            const [integerPart, fractionalPart] = source.split('.');
            const intMwn = new window.MultiWordNumber(integerPart);
            const fracMwn = new window.MultiWordNumber(fractionalPart);
            const tenPower = new window.MultiWordNumber(10n ** BigInt(fractionalPart.length));
            const scaledFrac = await this.div(fracMwn.mul(this.ONE), tenPower);
            const scaledInt = intMwn.shiftLeft(BigInt(this.fractionalBits));
            return scaledInt.add(scaledFrac).normalize();
        }
        const intMwn = new window.MultiWordNumber(source);
        return intMwn.shiftLeft(BigInt(this.fractionalBits));
    }
    add(a, b) { return a.add(b); }
    sub(a, b) { return a.sub(b); }
    mul(a, b) {
        const product = a.mul(b);
        return product.shiftRight(BigInt(this.fractionalBits));
    }
    async div(a, b) {
        if (this.engine) {
            const scaledA = a.shiftLeft(BigInt(this.fractionalBits));
            return await this.engine.divide(scaledA, b);
        }
        throw new Error("FixedPointAdapter requires a WebGPUEngine instance to perform division.");
    }
    async sqrt(mwn) {
        if (mwn.isZero()) return new window.MultiWordNumber(0n);
        const val = mwn.toBigInt();
        const approxLog2 = BigInt(val.toString(2).length);
        const approxSqrt = 1n << ((approxLog2 + BigInt(this.fractionalBits)) / 2n);
        let x = new window.MultiWordNumber(approxSqrt);
        for (let i = 0; i < 100; i++) {
            const prev_x = x;
            const t = await this.div(mwn, x);
            x = x.add(t).normalize().shiftRight(1n);
            if (x.compareTo(prev_x) === 0) break;
        }
        return x;
    }
    async log2(mwn) {
        if (mwn.isZero()) throw new Error("Log2 of zero.");
        const mwn_norm = mwn.normalize();
        const val = mwn_norm.toBigInt();
        const intPartVal = BigInt(val.toString(2).length) - 1n - BigInt(this.fractionalBits);
        let x_n = mwn.shiftRight(intPartVal);
        let fracPart = new window.MultiWordNumber(0n);
        const TWO = await this.from('2.0');
        for (let i = 0n; i < BigInt(this.fractionalBits); i++) {
            const x_n_sq = this.mul(x_n, x_n);
            if (x_n_sq.compareTo(TWO) >= 0) {
                const bit_val = new window.MultiWordNumber(1n).shiftLeft(BigInt(this.fractionalBits) - 1n - i);
                fracPart = fracPart.add(bit_val);
                x_n = await this.div(x_n_sq, TWO);
            } else {
                x_n = x_n_sq;
            }
        }
        const intPart = await this.from(intPartVal.toString());
        return intPart.add(fracPart).normalize();
    }
    async pow2(mwn) {
        const exp_val = mwn.normalize().toBigInt();
        const intPart = exp_val >> BigInt(this.fractionalBits);
        const fracPart = exp_val & ((1n << BigInt(this.fractionalBits)) - 1n);
        const intResult = new window.MultiWordNumber(1n).shiftLeft(BigInt(this.fractionalBits) + intPart);
        let fracResult = this.ONE.clone();
        for (let i = 0n; i < BigInt(this.fractionalBits); i++) {
            if (((fracPart >> (BigInt(this.fractionalBits) - 1n - i)) & 1n) === 1n) {
                fracResult = this.mul(fracResult, this.PRECOMPUTED_ROOTS_OF_2[Number(i)]);
            }
        }
        return this.mul(intResult, fracResult);
    }
    async pow(base, exp) {
        if (base.isZero()) return new window.MultiWordNumber(0n);
        const log2_base = await this.log2(base);
        const product = this.mul(log2_base, exp);
        return await this.pow2(product);
    }
    toBigInt(mwn) {
        const rounded = mwn.add(this.HALF);
        return rounded.normalize().toBigInt() >> this.fractionalBits;
    }
    toString(mwn) {
        const rounded = mwn.add(this.HALF);
        const val = rounded.normalize().toBigInt();
        const integerPart = (val >> this.fractionalBits).toString();
        const fractionalPart = val & ((1n << this.fractionalBits) - 1n);
        if (fractionalPart === 0n) return integerPart + ".0";
        let fracString = "";
        let tempFrac = fractionalPart;
        for(let i = 0; i < 18; i++) {
            tempFrac *= 10n;
            const digit = tempFrac >> this.fractionalBits;
            fracString += digit.toString();
            tempFrac &= ((1n << this.fractionalBits) - 1n);
        }
        return `${integerPart}.${fracString.replace(/0+$/, '') || '0'}`;
    }
}

window.FixedPointAdapter = FixedPointAdapter;