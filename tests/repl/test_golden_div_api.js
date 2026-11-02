// Numerak/tests/repl/test_golden_div_api.js
// Tests the Golden Division (Lucas-Shift Butterfly) High-Level API

import { NumerakMathAPI } from '../../math_api.js';
import { GoldenDorf } from '../../engine/GoldenDorf.js';
import { GoldenObject } from '../../engine/GoldenObject.js';

async function runTests() {
    console.log("=== Golden Division (Lucas-Shift) High-Level API Tests ===\n");
    let passed = 0;
    let failed = 0;

    function assert(condition, desc) {
        if (condition) {
            console.log(`[PASS] ${desc}`);
            passed++;
        } else {
            console.error(`[FAIL] ${desc}`);
            failed++;
        }
    }

    const N = new NumerakMathAPI();

    // Mock RPC / GPU compute returns packed PBA for quotient 10: roots [6, 3] (8 + 2 = 10)
    N.computeOverride = async (tensorRef, dataInputs, batchSize) => {
        let maxBins = 1024;
        let limbCount = Math.ceil(maxBins / 32);
        let out = new Uint32Array(limbCount);
        // 10 = F_6 + F_3 = 8 + 2
        out[0] = (1 << 6) | (1 << 3);
        return out;
    };

    // 1. Direct API call with BigInts
    let t1 = N.goldenDiv(260n, 26n);
    assert(t1.isPBA === true, "N.goldenDiv(260n, 26n) returns PBA-tagged IntTensor");
    assert(t1.defaultInputs !== undefined, "Default inputs populated for PBA division");
    let res1 = await t1.toBigInt();
    assert(res1 === 10n, `t1.toBigInt() returns 10n (got ${res1})`);

    // 2. Aliases: lucasDiv, lucasDivide, gDiv
    let t2 = N.lucasDiv(260n, 26n);
    let res2 = await t2.toBigInt();
    assert(res2 === 10n, `N.lucasDiv() returns 10n (got ${res2})`);

    let t3 = N.gDiv(260n, 26n);
    let res3 = await t3.toBigInt();
    assert(res3 === 10n, `N.gDiv() returns 10n (got ${res3})`);

    let t3b = N.lucasDivide(260n, 26n);
    let res3b = await t3b.toBigInt();
    assert(res3b === 10n, `N.lucasDivide() returns 10n (got ${res3b})`);

    // 3. IntTensor chaining: a.goldenDiv(b)
    let a = N.int(260n);
    let b = N.int(26n);
    let c = a.goldenDiv(b);
    assert(c.isPBA === true, "a.goldenDiv(b) on IntTensor returns PBA-tagged IntTensor");
    let res4 = await c.toBigInt();
    assert(res4 === 10n, `c.toBigInt() returns 10n (got ${res4})`);

    // 4. IntTensor with BigInt argument: a.lucasDiv(26n)
    let c2 = a.lucasDiv(26n);
    let res5 = await c2.toBigInt();
    assert(res5 === 10n, `a.lucasDiv(26n) returns 10n (got ${res5})`);

    // 5. Existing FP div() is preserved and not overwritten
    let fpA = N.fp(260);
    let fpB = N.fp(26);
    let standardDiv = fpA.div(fpB);
    assert(standardDiv.isPBA === false, "Existing fpA.div(fpB) is preserved and not overwritten");

    // 6. Direct GoldenDorf Lucas-Shift Butterfly Division
    let testPairs = [
        [260n, 26n],
        [265n, 26n],
        [1000n, 13n],
        [123456n, 789n],
        [7n, 7n],
        [6n, 7n],
        [1n, 1n],
        [99999999n, 12345n]
    ];

    for (let [num, den] of testPairs) {
        let numD = GoldenDorf.fromBigInt(num);
        let denD = GoldenDorf.fromBigInt(den);
        let { quotient, remainder } = numD.lucasDivide(denD);
        let qVal = quotient.getBigIntValue();
        let rVal = remainder.getBigIntValue();
        let expQ = num / den;
        let expR = num % den;
        assert(qVal === expQ && rVal === expR, `GoldenDorf.lucasDivide(${num}, ${den}) -> Q=${qVal} (exp ${expQ}), R=${rVal} (exp ${expR})`);
    }

    // Chaining on GoldenDorf
    let d1 = GoldenDorf.fromBigInt(260n);
    let d2 = GoldenDorf.fromBigInt(26n);
    let d3 = N.goldenDiv(d1, d2);
    assert(d3 instanceof GoldenDorf, "N.goldenDiv(dorf1, dorf2) returns GoldenDorf (quotient)");
    assert(d3.getBigIntValue() === 10n, `GoldenDorf quotient is 10n (got ${d3.getBigIntValue()})`);

    let dWithRem = N.goldenDiv(d1, d2, { withRemainder: true });
    assert(dWithRem.quotient.getBigIntValue() === 10n && dWithRem.remainder.getBigIntValue() === 0n, "withRemainder: true returns { quotient, remainder }");

    let d4 = d1.goldenDiv(d2);
    assert(d4.quotient.getBigIntValue() === 10n, `d1.goldenDiv(d2) returns quotient 10n`);

    // 7. GoldenObject support
    let g1 = GoldenObject.fromDorf(d1);
    let g2 = GoldenObject.fromDorf(d2);
    let g3 = N.goldenDiv(g1, g2);
    assert(g3 instanceof GoldenObject, "N.goldenDiv(g1, g2) returns GoldenObject");
    let g3Dorf = g3.toAlgebraic();
    assert(g3Dorf.getBigIntValue() === 10n, `GoldenObject evaluation returns 10n (got ${g3Dorf.getBigIntValue()})`);

    let g4 = g1.goldenDiv(g2);
    assert(g4.toAlgebraic().getBigIntValue() === 10n, `g1.goldenDiv(g2) returns 10n (got ${g4.toAlgebraic().getBigIntValue()})`);

    // 8. PBA words decoding
    let rawBuf = await t1.compute();
    let strVal = N.toString(rawBuf, 10, 0, true);
    assert(strVal === "10", `N.toString(rawBuf, 10, 0, true) returns "10" (got "${strVal}")`);

    console.log(`\nResults: ${passed} passed, ${failed} failed.`);
    if (failed > 0) process.exit(1);
}

runTests().catch(err => {
    console.error("Test error:", err);
    process.exit(1);
});
