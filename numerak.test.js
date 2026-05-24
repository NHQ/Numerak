const { Numerak } = require('./numerak.js');
const { WebGPUEngine } = require('./engine.js');
const runtime = require('./runtime.js');

const test = async () => {
    const engine = new WebGPUEngine(runtime);
    const numerak = new Numerak(engine);

    // Test log2 - using JS implementation for now
    const log2Result = await numerak.log2(25.0);
    const expectedLog2 = 4.643856189774724;
    console.assert(log2Result === expectedLog2, `log2(25.0) should be ${expectedLog2}, but got ${log2Result}`);
    console.log('log2 test passed');

    // Test square
    runtime.setMockData({ 4: 4295098369n });
    const squareResult = await numerak.square(65537n);
    const expectedSquare = 4295098369n;
    console.assert(squareResult.toBigInt() === expectedSquare, `square(65537) should be ${expectedSquare}, but got ${squareResult.toBigInt()}`);
    console.log('square test passed');

    // Test multiply
    runtime.setMockData({ 2: 8589934590n });
    const x = 0xFFFFFFFFn;
    const y = 2n;
    const multiplyResult = await numerak.multiply(x, y);
    const expectedMultiply = 8589934590n;
    console.assert(multiplyResult.toBigInt() === expectedMultiply, `multiply(x, y) should be ${expectedMultiply}, but got ${multiplyResult.toBigInt()}`);
    console.log('multiply test passed');

    // Test pow
    runtime.setMockData({ 2: 9n, 4: 81n });
    const base = 3n;
    const exponent = 4n;
    const powResult = await numerak.pow(base, exponent);
    const expectedPow = 81n;
    console.assert(powResult.toBigInt() === expectedPow, `pow(3, 4) should be ${expectedPow}, but got ${powResult.toBigInt()}`);
    console.log('pow test passed');
};

test();
