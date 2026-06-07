// opcode_megakernel_test.js

const { NumerakGraph, Numerak } = await import('./numerak.js?t=' + Date.now());

async function runOpcodeTest() {
    test.log("--- Starting Opcode Architecture Test ---");

    const builder = new NumerakGraph({ limbCount: 8, fpBits: 128 });

    // Integer operations test variables
    const A = builder.tensor(15n);
    const B = builder.tensor(4n);

    const add_res = builder.add(A, B);
    const sub_res = builder.subtract(A, B);
    const mul_res = builder.mul(A, B);

    // Fixed point operations test variables
    const C = builder.tensor(55n << 128n);
    const D = builder.tensor(34n << 128n);

    const fpDiv_res = builder.fpDivide(C, D);
    const fpMul_res = builder.fpMultiply(C, D);
    const fpSq_res = builder.fpSquare(D);

    // Extract BigInt from an 8-limb buffer
    const extract = (buf) => {
        let res = 0n;
        for (let i = 0; i < 8; i++) {
            res |= (BigInt(buf[i] >>> 0) << BigInt(i * 32));
        }
        return res;
    };

    const evaluate = async (tensorRef) => {
        const optimized = builder.optimize([tensorRef.id], { treeShake: true });
        const results = await Numerak.compute(runtime, optimized, {}, 1);
        const raw_buf = results[0].results || results[0][tensorRef.id];
        return { val: extract(raw_buf), buf: raw_buf };
    };

    try {
        test.log("Evaluating graph nodes...");
        const add_res_data = await evaluate(add_res);
        const sub_res_data = await evaluate(sub_res);
        const mul_res_data = await evaluate(mul_res);

        const fpDiv_res_data = await evaluate(fpDiv_res);
        const fpMul_res_data = await evaluate(fpMul_res);
        const fpSq_res_data = await evaluate(fpSq_res);

        const add_val = add_res_data.val;
        const sub_val = sub_res_data.val;
        const mul_val = mul_res_data.val;

        const fpDiv_val = fpDiv_res_data.val;
        const fpMul_val = fpMul_res_data.val;
        const fpSq_val = fpSq_res_data.val;

        // Verifications
        let passed = true;

        if (add_val !== 19n) { test.log(`[FAIL] Add expected 19, got ${add_val}`); passed = false; }
        if (sub_val !== 11n) { test.log(`[FAIL] Sub expected 11, got ${sub_val}`); passed = false; }
        if (mul_val !== 60n) { test.log(`[FAIL] Mul expected 60, got ${mul_val}`); passed = false; }

        // fpDivide: (55 * 2^256) / (34 * 2^128) = 1.617647... * 2^128
        // 55 / 34 = 1.61764705882
        const fpDiv_int = fpDiv_val >> 128n;
        test.log("fpDiv_val buffer: " + Array.from(fpDiv_res_data.buf).join(","));
        if (fpDiv_int !== 1n) { test.log(`[FAIL] fpDiv expected int part 1, got ${fpDiv_int}`); passed = false; }
        if ((fpDiv_val & ((1n << 128n) - 1n)) === 0n) { test.log(`[FAIL] fpDiv expected fractional part, got 0`); passed = false; }

        // fpMultiply: (55 * 34) * 2^128 = 1870 * 2^128
        if (fpMul_val !== (1870n << 128n)) { test.log(`[FAIL] fpMul expected 1870, got ${fpMul_val >> 128n}`); passed = false; }

        // fpSquare: (34 * 34) * 2^128 = 1156 * 2^128
        if (fpSq_val !== (1156n << 128n)) { test.log(`[FAIL] fpSq expected 1156, got ${fpSq_val >> 128n}`); passed = false; }

        if (passed) {
            test.pass("ALL Opcode Architecture tests PASSED! (Addition, Subtraction, Multiplication, FPDivide, FPMultiply, FPSquare)");
        } else {
            test.fail("Some Opcode Architecture tests FAILED! See logs.");
        }
    } catch (e) {
        test.fail("Opcode architecture test threw an error: " + e.message + "\n" + e.stack);
    }
}

await runOpcodeTest();
