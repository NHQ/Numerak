const { NumerakGraph, Numerak } = await import('./numerak.js?t=' + Date.now());

async function runGExpTest() {
    test.log("--- Starting gExp Test ---");

    const builder = new NumerakGraph({ limbCount: 8, fpBits: 128 });

    const res = builder.gExp(5);
    const optimized = builder.optimize([res.id]);

    const results = await Numerak.compute(runtime, optimized, {}, 1);
    const raw_buf = results[0].results || results[0][res.id];
    
    // Convert fixed point to double float for display
    let num = 0;
    for (let i = 0; i < 8; i++) {
        num += raw_buf[i] * Math.pow(2, (i * 32) - 128);
    }
    
    test.log(`gExp(5) GPU: ${num}`);
    if (num > 12.9 && num < 13.1) {
        test.pass(`[SUCCESS] gExp(5) computed correctly!`);
    } else {
        test.fail(`[FAIL] gExp(5) is incorrect!`);
    }
}

await runGExpTest();
