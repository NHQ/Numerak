// log2_test.js
const { Numerak } = require('../../numerak.js');
const { WebGPUEngine } = require('../../engine.js');
const runtime = require('../../runtime.js');

const test = async () => {
    const engine = new WebGPUEngine(runtime);
    const numerak = new Numerak(engine);

    const input_val_str = "25.0";
    const expected_log2_fp = new runtime.MultiWordNumber(0x4a4d3c4e9b82026fn);

    const final_log2_fp = await numerak.log2(input_val_str);
    const success = final_log2_fp.compareTo(expected_log2_fp) === 0;

    runtime.log(`Final log2(25) FP value: 0x${final_log2_fp.toBigInt().toString(16)}`, 'info');
    runtime.log(`Expected FP value:      0x${expected_log2_fp.toBigInt().toString(16)}`, 'info');
    runtime.log(`Result: ${success ? 'PASS' : 'FAIL'}`, success ? 'success' : 'error');
};

test();