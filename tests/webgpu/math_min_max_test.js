try {
    test.log('Awaiting runtime readiness...');
    const isReady = await window.runtimeReadyPromise;
    if (!isReady) {
        test.fail("Runtime initialization failed.");
    } else {
        test.pass('Runtime is ready.');

        let math = new window.NumerakMathAPI(window.runtime, { limbCount: 8, fpBits: 128 });
        
        // Use the browser runtime's `Numerak` compute function
        math.computeOverride = async (tensorRef, dataInputs = {}, batchSize = 1) => {
            return await window.Numerak.compute(window.runtime, math.builder, dataInputs, batchSize, tensorRef.id);
        };

        const extract = (res) => {
            test.log("Nodes length before compute: " + math.builder.nodes.length);
            return math._extractBigInt(res[0].results, false);
        };

        test.log('--- Testing min() ---');
        const a = math.int(123456789n);
        const b = math.int(987654321n);
        const minVal = await a.min(b).compute().then(extract);
        if (minVal === 123456789n) test.pass("Min is correct"); else test.fail(`Min incorrect: ${minVal}`);
        
        test.log('--- Testing max() ---');
        const maxVal = await a.max(b).compute().then(extract);
        if (maxVal === 987654321n) test.pass("Max is correct"); else test.fail(`Max incorrect: ${maxVal}`);

        test.log('--- Testing msb() ---');
        const msbVal = await math.int(0b1001000n).msb().compute().then(extract);
        if (msbVal === 6n) test.pass("MSB is correct"); else test.fail(`MSB incorrect: ${msbVal}`);

        test.log('--- Testing lsb() ---');
        const lsbVal = await math.int(0b1001000n).lsb().compute().then(extract);
        if (lsbVal === 3n) test.pass("LSB is correct"); else test.fail(`LSB incorrect: ${lsbVal}`);

        test.log('--- Testing random generator constraints ---');
        const minLim = math.int(100n);
        const maxLim = math.int(200n);
        const randConstrained = await math.intRandom({ bits: 32, min: minLim, max: maxLim }).compute().then(extract);
        
        if (randConstrained >= 100n && randConstrained <= 200n) {
            test.pass('Random value clamped correctly: ' + randConstrained);
        } else {
            test.fail('Random value out of bounds: ' + randConstrained);
        }

        test.log('--- Testing fpRandom ---');
        const fpRandVal = await math.fpRandom(2, 62).compute();
        // Extract raw buffer to be formatted
        const fpRaw = res => math._extractBigInt(res[0].results, false);
        const rawFpVal = fpRaw(fpRandVal);
        const strVal = math.toString(rawFpVal, 10, 128);
        
        if (typeof rawFpVal === 'bigint') {
            test.pass('fpRandom generated correctly: ' + strVal);
        } else {
            test.fail('fpRandom failed to compute properly');
        }

    } catch (e) {
    test.fail(`An unexpected error occurred in the meta test script: ${e.message}\n${e.stack}`);
}
