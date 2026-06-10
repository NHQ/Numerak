(async () => {
    try {
        const a = math.intRandom({ bits: 32 });
        const b = math.intRandom({ bits: 32 });
        const c = a.min(b);
        const d = a.max(b);
        const e = a.msb();
        const f = a.lsb();
        
        let aVal = await a.compute();
        let bVal = await b.compute();
        let cVal = await c.compute();
        let dVal = await d.compute();
        let eVal = await e.compute();
        let fVal = await f.compute();

        console.log("a.ref.id =", a.ref.id);
        console.log("raw aVal =", aVal);

        console.log("A = " + math._extractBigInt(aVal, false).toString());
        console.log("B = " + math._extractBigInt(bVal, false).toString());
        console.log("Min(A,B) = " + math._extractBigInt(cVal, false).toString());
        console.log("Max(A,B) = " + math._extractBigInt(dVal, false).toString());
        console.log("MSB(A) = " + math._extractBigInt(eVal, false).toString());
        console.log("LSB(A) = " + math._extractBigInt(fVal, false).toString());

        console.log("\n--- fpRandom ---");
        const fpRand = math.fpRandom(2, 62); // 2 int bits, 62 frac bits
        let fpVal = await fpRand.compute();
        console.log("fpRand raw =", fpVal);
        console.log("fpRand = " + math.toString(fpVal, 10, 128));
    } catch(err) {
        console.error(err);
    }
})();
