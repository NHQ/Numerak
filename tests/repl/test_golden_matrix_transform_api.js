// tests/repl/test_golden_matrix_transform_api.js
// Unit tests for the Golden Matrix Transform API and dynamic Golden Discriminant derivation.

import { NumerakMathAPI } from '../../math_api.js';
import AstrolargeFixedPointAdapter, { deriveGoldenDiscriminant } from '../../afp.js';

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

console.log("=== Golden Matrix Transform & Discriminant API Tests ===\n");

// 1. Dynamic Golden Discriminant Derivation
console.log("--- Test 1: Dynamic Discriminant Derivation (afp.js) ---");
const d64 = deriveGoldenDiscriminant(64);
const d128 = deriveGoldenDiscriminant(128);
const d256 = deriveGoldenDiscriminant(256);

const f64 = Number(d64) / Number(1n << 64n);
const f128 = Number(d128) / Number(1n << 128n);
const f256 = Number(d256) / Number(1n << 256n);

console.log(`d64 float:  ${f64.toFixed(14)}`);
console.log(`d128 float: ${f128.toFixed(14)}`);
console.log(`d256 float: ${f256.toFixed(14)}`);

assert(typeof d64 === 'bigint' && d64 > 0n, "deriveGoldenDiscriminant(64) returns positive BigInt");
assert(typeof d128 === 'bigint' && d128 > 0n, "deriveGoldenDiscriminant(128) returns positive BigInt");
assert(typeof d256 === 'bigint' && d256 > 0n, "deriveGoldenDiscriminant(256) returns positive BigInt");

// Theoretical value: log_phi(3 - phi) = ln(3 - 1.6180339887) / ln(1.6180339887)
const theoreticalDelta = Math.log(3 - (1 + Math.sqrt(5)) / 2) / Math.log((1 + Math.sqrt(5)) / 2);
console.log(`Theoretical Delta: ${theoreticalDelta.toFixed(14)}`);

assert(Math.abs(f128 - theoreticalDelta) < 0.001, `Derived delta ${f128.toFixed(10)} matches log_phi(3 - phi) ~ ${theoreticalDelta.toFixed(10)}`);
assert(Math.abs(f256 - theoreticalDelta) < 0.001, `256-bit derived delta matches theoretical constant`);

// 2. setGoldenContext on Adapter and NumerakMathAPI
console.log("\n--- Test 2: setGoldenContext and Stored Discriminant ---");
const afp = new AstrolargeFixedPointAdapter({ precision: 128 });
afp.setGoldenContext();
assert(afp.DELTA_FIXED !== undefined && afp.DELTA_FIXED > 0n, "afp.setGoldenContext() computes and stores DELTA_FIXED");
assert(afp.goldenDiscriminant === afp.DELTA_FIXED, "afp.goldenDiscriminant references DELTA_FIXED");

const N = new NumerakMathAPI(null, { limbCount: 8, fpBits: 128 });
assert(N.goldenDiscriminant !== undefined, "N.goldenDiscriminant is populated upon init");
assert(N.discriminant !== undefined, "N.discriminant getter is defined");
assert(N.delta !== undefined, "N.delta getter is defined");
assert(typeof N.setGoldenContext === 'function', "N.setGoldenContext is defined");

// Test switching precision with setGoldenContext
N.setGoldenContext(64);
assert(N.builder.options.fpBits === 64, "setGoldenContext(64) updates fpBits to 64");
assert(N.discriminant !== undefined, "Discriminant recomputed for 64-bit context");

N.setGoldenContext(128);
assert(N.builder.options.fpBits === 128, "setGoldenContext(128) updates fpBits to 128");

assert(typeof N.goldenMatrixTransform === 'function', "N.goldenMatrixTransform is a function");
assert(typeof N.gmt === 'function', "N.gmt is an alias for goldenMatrixTransform");

// 3. Graph Node Construction & Engine gLog Chaining
console.log("\n--- Test 3: Graph Construction for Golden Matrix Transform using Engine gLog ---");
const a = N.int(260n);
const gmtTensor = N.goldenMatrixTransform(a, { maxBins: 1024 });
assert(gmtTensor !== undefined, "N.goldenMatrixTransform(a) returns a Tensor");
assert(typeof a.goldenMatrixTransform === 'function', "a.goldenMatrixTransform() exists on BaseTensor");
assert(typeof a.gmt === 'function', "a.gmt() exists on BaseTensor");

// Verify that the graph contains the gLog nodes (fpLog2, fpDivide, subtract) feeding golden_matrix_transform
const nodes = N.builder.nodes;
const gmtNode = nodes.find(n => n.process === 'golden_matrix_transform');
assert(gmtNode !== undefined, "Graph contains golden_matrix_transform node");
assert(Array.isArray(gmtNode.inputs) && gmtNode.inputs.length === 2, "golden_matrix_transform node receives 2 inputs: [input_val, glog_val]");

const glogInputId = gmtNode.inputs[1];
const glogProducer = nodes.find(n => n.outputs === glogInputId);
assert(glogProducer !== undefined, `Graph contains producer node for gLog output: ${glogProducer?.process}`);
console.log(`gLog Producer process in graph: ${glogProducer?.process}`);

// 4. Verify Golden Multiplication and Division are both intact
console.log("\n--- Test 4: Verifying Golden Multiplication & Division APIs ---");
assert(typeof N.goldenMul === 'function', "N.goldenMul is defined");
assert(typeof N.goldenDiv === 'function', "N.goldenDiv is defined");
assert(typeof N.lucasMul === 'function', "N.lucasMul is defined");
assert(typeof N.lucasDiv === 'function', "N.lucasDiv is defined");

console.log(`\nResults: ${passed} passed, ${failed} failed.`);
if (failed > 0) process.exit(1);
