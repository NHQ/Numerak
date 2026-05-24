class Numerak {
    constructor(engine) {
        this.engine = engine;
    }

    async log2(input, num_limbs = 4, fractional_limbs = 2) {
        return this.engine.log2(input, num_limbs, fractional_limbs);
    }

    async srm_log2(input, num_limbs = 4, fractional_limbs = 2) {
        return this.engine.srm_log2(input, num_limbs, fractional_limbs);
    }

    async pow(base, exp) {
        return this.engine.pow(base, exp);
    }

    async multiply(x, y) {
        return this.engine.multiply(x, y);
    }

    async square(n) {
        return this.engine.square(n);
    }
}

window.Numerak = Numerak;
