// Numerak/tests/repl/test_golden_mul_api.js
// Tests the Golden Multiplication (Lucas-Shift) High-Level API

import { NumerakMathAPI } from '../../math_api.js';
import { GoldenDorf } from '../../engine/GoldenDorf.js';
import { GoldenObject } from '../../engine/GoldenObject.js';

async function runTests() {
    console.log("=== Golden Multiplication High-Level API Tests ===\n");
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

    // Mock RPC / GPU compute returns packed PBA for 260: roots [13, 8, 5, 2]
    N.computeOverride = async (tensorRef, dataInputs, batchSize) => {
        let maxBins = 1024;
        let limbCount = Math.ceil(maxBins / 32);
        let out = new Uint32Array(limbCount);
        // 260 = F_13 + F_8 + F_5 + F_2 = 233 + 21 + 5 + 1
        out[0] = (1 << 13) | (1 << 8) | (1 << 5) | (1 << 2);
        return out;
    };

    // 1. Legacy PBA Golden Multiply via pbaGoldenMul / legacyGMul / lucasMul
    let t1 = N.pbaGoldenMul(26n, 10n);
    assert(t1.isPBA === true, "N.pbaGoldenMul(26n, 10n) returns PBA-tagged IntTensor");
    assert(t1.defaultInputs !== undefined, "Default inputs populated for PBA multiplication");
    let res1 = await t1.toBigInt();
    assert(res1 === 260n, `t1.toBigInt() returns 260n (got ${res1})`);

    // 2. Aliases: lucasMul, lucasMultiply, legacyGMul
    let t2 = N.lucasMul(26n, 10n);
    let res2 = await t2.toBigInt();
    assert(res2 === 260n, `N.lucasMul() returns 260n (got ${res2})`);

    let t3 = N.legacyGMul(26n, 10n);
    let res3 = await t3.toBigInt();
    assert(res3 === 260n, `N.legacyGMul() returns 260n (got ${res3})`);

    // 3. New MWN Golden Multiply on goldenMul / gMul / gmul with A.gmt().gMul(B.fmt())
    let a = N.int(26n);
    let b = N.int(10n);
    let c = a.gmt().gMul(b.fmt());
    assert(c.isPBA === false, "a.gmt().gMul(b.fmt()) returns MWN IntTensor (isPBA === false)");
    let cLower = a.gmt().gmul(b.lmt());
    assert(cLower.isPBA === false, "a.gmt().gmul(b.lmt()) returns MWN IntTensor (isPBA === false)");

    // 4. IntTensor with BigInt argument: a.lucasMul(10n)
    let c2 = a.lucasMul(10n);
    let res5 = await c2.toBigInt();
    assert(res5 === 260n, `a.lucasMul(10n) returns 260n (got ${res5})`);

    // 5. Existing mul() is NOT overwritten
    let standardMul = a.mul(b);
    assert(standardMul.isPBA === false, "Existing a.mul(b) is preserved and not overwritten");

    // 6. GoldenDorf support
    let d1 = GoldenDorf.fromBigInt(26n);
    let d2 = GoldenDorf.fromBigInt(10n);
    let d3 = N.goldenMul(d1, d2);
    assert(d3 instanceof GoldenDorf, "N.goldenMul(dorf1, dorf2) returns GoldenDorf");
    assert(d3.getBigIntValue() === 260n, `GoldenDorf result is 260n (got ${d3.getBigIntValue()})`);
    assert(JSON.stringify(d3.getRoots()) === JSON.stringify([13, 8, 5, 2]), `GoldenDorf roots match [13, 8, 5, 2] (got ${JSON.stringify(d3.getRoots())})`);

    // Chaining on GoldenDorf
    let d4 = d1.goldenMul(d2);
    assert(d4.getBigIntValue() === 260n, `d1.goldenMul(d2) returns 260n (got ${d4.getBigIntValue()})`);

    // 7. GoldenObject support
    let g1 = GoldenObject.fromDorf(d1);
    let g2 = GoldenObject.fromDorf(d2);
    let g3 = N.goldenMul(g1, g2);
    assert(g3 instanceof GoldenObject, "N.goldenMul(g1, g2) returns GoldenObject");
    let g3Dorf = g3.toAlgebraic();
    assert(g3Dorf.getBigIntValue() === 260n, `GoldenObject evaluation returns 260n (got ${g3Dorf.getBigIntValue()})`);

    // Chaining on GoldenObject
    let g4 = g1.goldenMul(g2);
    assert(g4.toAlgebraic().getBigIntValue() === 260n, `g1.goldenMul(g2) returns 260n (got ${g4.toAlgebraic().getBigIntValue()})`);

    // 8. PBA words decoding
    let rawBuf = await t1.compute();
    let strVal = N.toString(rawBuf, 10, 0, true);
    assert(strVal === "260", `N.toString(rawBuf, 10, 0, true) returns "260" (got "${strVal}")`);

    console.log(`\nResults: ${passed} passed, ${failed} failed.`);
    if (failed > 0) process.exit(1);
}

runTests().catch(err => {
    console.error("Test error:", err);
    process.exit(1);
});
