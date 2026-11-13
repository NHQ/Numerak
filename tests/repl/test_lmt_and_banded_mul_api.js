// tests/repl/test_lmt_and_banded_mul_api.js
// Unit tests for the Lucas Matrix Transform (LMT) and Banded Lucas Multiply Graph API.

import { NumerakMathAPI } from '../../math_api.js';
import { processRegistry } from '../../engine/ProcessRegistry.js';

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

console.log("=== Lucas Matrix Transform & Banded Multiply Graph API Tests ===\n");

// 1. Process Registrations in processRegistry
console.log("--- Test 1: Process Registrations ---");
assert(processRegistry.get('lucas_matrix_transform') !== undefined, "lucas_matrix_transform is registered");
assert(processRegistry.get('LucasMatrixTransformProcess') !== undefined, "LucasMatrixTransformProcess is registered");
assert(processRegistry.get('banded_lucas_multiply') !== undefined, "banded_lucas_multiply is registered");
assert(processRegistry.get('BandedLucasMultiplyProcess') !== undefined, "BandedLucasMultiplyProcess is registered");

// 2. NumerakMathAPI & Graph Construction for LMT
console.log("\n--- Test 2: Lucas Matrix Transform (LMT) Graph Building ---");
const N = new NumerakMathAPI(null, { limbCount: 8, fpBits: 128 });

const b = N.int(55n);
const lmtRes = N.lucasMatrixTransform(b);
assert(lmtRes !== undefined, "N.lucasMatrixTransform returns a tensor");
assert(lmtRes.isLucas === true, "Returned tensor is flagged with isLucas = true");

const lmtNode = N.builder.nodes.find(n => n.process === 'lucas_matrix_transform');
assert(lmtNode !== undefined, "Graph contains a 'lucas_matrix_transform' node");
assert(lmtNode.inputs.length === 2, "LMT node consumes [input_val, glog_val]");
assert(lmtNode.params.maxBins === 256, `maxBins is dynamically inferred as 256 (got ${lmtNode.params.maxBins})`);
assert(lmtNode.params.delta_scaled !== undefined, "LMT node receives delta_scaled uniform");
assert(lmtNode.params.fp_limbs === 4, `fp_limbs correctly set to 4 (got ${lmtNode.params.fp_limbs})`);

// 3. Tensor method delegation (b.lmt())
console.log("\n--- Test 3: Tensor Method Delegation ---");
const N2 = new NumerakMathAPI(null, { limbCount: 8, fpBits: 128 });
const b2 = N2.int(123n);
assert(typeof b2.lmt === 'function', "b2.lmt is defined on IntTensor");
assert(typeof b2.lucasMatrixTransform === 'function', "b2.lucasMatrixTransform is defined on IntTensor");

const lmtRes2 = b2.lmt();
assert(lmtRes2.isLucas === true, "b2.lmt() returns an isLucas tensor");
const lmtNode2 = N2.builder.nodes.find(n => n.process === 'lucas_matrix_transform');
assert(lmtNode2 !== undefined, "Graph contains LMT node from b2.lmt()");

// 4. Banded Lucas Multiply Graph Building
console.log("\n--- Test 4: Banded Lucas Multiply Graph Building ---");
const N3 = new NumerakMathAPI(null, { limbCount: 8, fpBits: 128 });
const a3 = N3.int(89n);
const b3 = N3.int(55n);

const mulRes = N3.bandedLucasMultiply(a3, b3);
assert(mulRes !== undefined, "N3.bandedLucasMultiply returns a tensor");
assert(mulRes.isGoldenSpectrum === true, "Result tensor is flagged as Golden Spectrum");

const mulNode = N3.builder.nodes.find(n => n.process === 'banded_lucas_multiply');
assert(mulNode !== undefined, "Graph contains 'banded_lucas_multiply' node");
assert(mulNode.inputs.length === 2, "Multiply node has 2 inputs [input_a, input_b_lucas]");
assert(mulNode.params.words_per_band === 1, "Default words_per_band is inferred as 1 (32 bins/band)");

// Check that B was automatically routed through LMT
const lmtNode3 = N3.builder.nodes.find(n => n.process === 'lucas_matrix_transform');
assert(lmtNode3 !== undefined, "B was automatically routed through LMT before Banded Multiply");
assert(mulNode.inputs[1] === lmtNode3.outputs, "Banded Multiply input_b connects to LMT output");

// 5. Banded Lucas Multiply with Custom words_per_band & Tensor Method
console.log("\n--- Test 5: Tensor Method a.bandedMul(b) with Custom Band Width ---");
const N4 = new NumerakMathAPI(null, { limbCount: 16, fpBits: 128 });
const a4 = N4.int(144n);
const b4 = N4.int(89n);

assert(typeof a4.bandedMul === 'function', "a4.bandedMul is defined");
assert(typeof a4.bandedLucasMultiply === 'function', "a4.bandedLucasMultiply is defined");

const mulRes4 = a4.bandedMul(b4, { words_per_band: 2 });
const mulNode4 = N4.builder.nodes.find(n => n.process === 'banded_lucas_multiply');
assert(mulNode4 !== undefined, "Graph contains custom banded multiply node");
assert(mulNode4.params.words_per_band === 2, "words_per_band correctly configured as 2 (64 bins/band)");
assert(mulNode4.params.maxBins === 512, `maxBins correctly set to 512 (got ${mulNode4.params.maxBins})`);

// 6. Pure Golden Multiply Registration & Graph Building
console.log("\n--- Test 6: Pure Golden Multiply (mwn_golden_multiply) & Standalone Materialize ---");
assert(processRegistry.get('mwn_golden_multiply') !== undefined, "mwn_golden_multiply is registered");
assert(processRegistry.get('MWNGoldenMultiplyProcess') !== undefined, "MWNGoldenMultiplyProcess is registered");
assert(processRegistry.get('golden_materialize') !== undefined, "golden_materialize is registered");
assert(processRegistry.get('GoldenMaterializeProcess') !== undefined, "GoldenMaterializeProcess is registered");

const N5 = new NumerakMathAPI(null, { limbCount: 16, fpBits: 128 });
const a5 = N5.int(233n);
const b5 = N5.int(144n);

assert(typeof a5.mwnGoldenMultiply === 'function', "a5.mwnGoldenMultiply is defined");
assert(typeof a5.goldenMulMWN === 'function', "a5.goldenMulMWN is defined");
assert(typeof a5.materialize === 'function', "a5.materialize is defined");

const mgRes = a5.goldenMulMWN(b5, { ordinal_mode: 1 });
assert(mgRes.isPBA === false && mgRes.isGoldenSpectrum === true, "Result tensor is Golden Spectrum (isPBA === false, isGoldenSpectrum === true)");
const mgNode = N5.builder.nodes.find(n => n.process === 'mwn_golden_multiply');
assert(mgNode !== undefined, "Graph contains 'mwn_golden_multiply' node");
assert(mgNode.params.ordinal_mode === 1, "ordinal_mode correctly configured as 1");
assert(mgNode.params.maxBins === 512, `maxBins correctly set to 512 (got ${mgNode.params.maxBins})`);

const matRes = mgRes.materialize();
assert(matRes.isGoldenSpectrum === false && matRes.isPBA === false, "materialize() returns Base-2^32 MWN tensor");
const matNode = N5.builder.nodes.find(n => n.process === 'golden_materialize');
assert(matNode !== undefined, "Graph contains standalone 'golden_materialize' node");
assert(matNode.inputs[0] === mgNode.outputs, "golden_materialize connects directly to mwn_golden_multiply output");

// 7. Composable API: A.gmt().gMul(B.fmt()) and A.gmt().gMul(B.fmt()).materialize()
console.log("\n--- Test 7: Composable A.gmt().gMul(B.fmt()) & Legacy PBA Aliases ---");
const N6 = new NumerakMathAPI(null, { limbCount: 8, fpBits: 128 });
const A6 = N6.int(144n);
const B6 = N6.int(89n);

assert(typeof A6.gmul === 'function', "A6.gmul is defined");
assert(typeof A6.gMul === 'function', "A6.gMul is defined");
assert(typeof B6.fmt === 'function', "B6.fmt is defined");
assert(typeof A6.pbaGoldenMul === 'function', "A6.pbaGoldenMul is defined");
assert(typeof A6.legacyGMul === 'function', "A6.legacyGMul is defined");

const gmtA = A6.gmt();
const fmtB = B6.fmt();
const composedRes = gmtA.gMul(fmtB);
assert(composedRes.isPBA === false && composedRes.isGoldenSpectrum === true, "A.gmt().gMul(B.fmt()) returns Golden Spectrum tensor");

const mwnMulNode = N6.builder.nodes.find(n => n.process === 'mwn_golden_multiply');
const gmtNode = N6.builder.nodes.find(n => n.process === 'golden_matrix_transform');
const lmtNode6 = N6.builder.nodes.find(n => n.process === 'lucas_matrix_transform');
assert(mwnMulNode !== undefined, "mwn_golden_multiply node created by gMul");
assert(mwnMulNode.inputs[0] === gmtNode.outputs, "gMul input A connects directly to A.gmt() output");
assert(mwnMulNode.inputs[1] === lmtNode6.outputs, "gMul input B connects directly to B.fmt() output");

const pbaLegacy = A6.pbaGoldenMul(B6);
assert(pbaLegacy.isPBA === true, "A.pbaGoldenMul(B) preserves old PBA Golden Multiply");

// 8. PBA-Free MWN Golden Divide (gDiv / gdiv) & Standard MWN Divide (div)
console.log("\n--- Test 8: PBA-Free MWN Golden Divide (A.gDiv(B.gmt())) & Legacy PBA Div ---");
assert(processRegistry.get('mwn_golden_divide') !== undefined, "mwn_golden_divide is registered");
assert(processRegistry.get('MWNGoldenDivideProcess') !== undefined, "MWNGoldenDivideProcess is registered");
assert(processRegistry.get('MWNDivideProcess') !== undefined, "MWNDivideProcess is registered");

const N7 = new NumerakMathAPI(null, { limbCount: 8, fpBits: 128 });
const A7 = N7.int(286n);
const B7 = N7.int(11n);

assert(typeof A7.gDiv === 'function', "A7.gDiv is defined");
assert(typeof A7.gdiv === 'function', "A7.gdiv is defined");
assert(typeof A7.pbaGoldenDiv === 'function', "A7.pbaGoldenDiv is defined");
assert(typeof A7.legacyGDiv === 'function', "A7.legacyGDiv is defined");
assert(typeof A7.div === 'function', "A7.div is defined on IntTensor");

const gdivDirect = A7.gDiv(B7);
const gdivDirectNode = N7.builder.nodes.find(n => n.outputs === gdivDirect.ref.id);
assert(gdivDirect.isPBA === false, "A.gDiv(B) returns MWN tensor (isPBA === false)");
assert(gdivDirectNode.params.ordinal_mode === 0, "A.gDiv(B) (both raw MWN) sets ordinal_mode === 0");
assert(gdivDirectNode.inputs[0] === A7.ref.id && gdivDirectNode.inputs[1] === B7.ref.id, "A.gDiv(B) connects directly to raw MWN inputs A and B");

const gmtB7 = B7.gmt();
const gdivRes = A7.gDiv(gmtB7);
assert(gdivRes.isPBA === false, "A.gDiv(B.gmt()) returns MWN tensor (isPBA === false)");
const gdivNode = N7.builder.nodes.find(n => n.outputs === gdivRes.ref.id);
const gmtNode7 = N7.builder.nodes.find(n => n.outputs === gmtB7.ref.id);
assert(gdivNode !== undefined, "mwn_golden_divide node created by gDiv");
assert(gdivNode.params.ordinal_mode === 2, "A.gDiv(B.gmt()) (A MWN, B GMT) sets ordinal_mode === 2");
assert(gdivNode.inputs[0] === A7.ref.id, "gDiv input A connects directly to MWN dividend A");
assert(gdivNode.inputs[1] === gmtNode7.outputs, "gDiv input B connects directly to B.gmt() output");

const gmtA7 = A7.gmt();
const gdivBothGMT = gmtA7.gDiv(gmtB7);
const gdivBothNode = N7.builder.nodes.find(n => n.outputs === gdivBothGMT.ref.id);
assert(gdivBothNode.params.ordinal_mode === 3, "A.gmt().gDiv(B.gmt()) (both GMT) sets ordinal_mode === 3");

const gdivAGMT = gmtA7.gDiv(B7);
const gdivAGMTNode = N7.builder.nodes.find(n => n.outputs === gdivAGMT.ref.id);
assert(gdivAGMTNode.params.ordinal_mode === 4, "A.gmt().gDiv(B) (A GMT, B MWN) sets ordinal_mode === 4");

const pbaDivLegacy = A7.pbaGoldenDiv(B7);
assert(pbaDivLegacy.isPBA === true, "A.pbaGoldenDiv(B) preserves old PBA Golden Divide");

// =========================================================================
// 9. Standalone Node WebGPU Execution (No Server)
// =========================================================================
console.log("\n--- Test 9: Standalone Node WebGPU Execution (No Server) ---");
const N8 = new NumerakMathAPI(null, { limbCount: 8, fpBits: 128 });
const a8 = N8.int(286n);
const b8 = N8.int(11n);

const sumVal = await a8.add(b8).toBigInt();
assert(sumVal === 297n, `Standalone WebGPU a8.add(b8).toBigInt() === 297n (got ${sumVal})`);

const mulVal = await a8.mul(b8).toBigInt();
assert(mulVal === 3146n, `Standalone WebGPU a8.mul(b8).toBigInt() === 3146n (got ${mulVal})`);

const divVal = await a8.div(b8).toBigInt();
assert(divVal === 26n, `Standalone WebGPU a8.div(b8).toBigInt() === 26n (got ${divVal})`);

const gDivDirectVal = await a8.gDiv(b8).toBigInt();
assert(gDivDirectVal === 26n, `Standalone WebGPU a8.gDiv(b8).toBigInt() === 26n (got ${gDivDirectVal})`);

// Composable A.gmt().gMul(B.fmt()) & A.gDiv(B.gmt()) on GPU
const x8 = N8.int(5n);
const y8 = N8.int(5n);
const gMulVal = await x8.gmt().gMul(y8.fmt()).toBigInt();
assert(gMulVal === 25n, `Standalone WebGPU x8.gmt().gMul(y8.fmt()).toBigInt() === 25n (got ${gMulVal})`);

const z8 = N8.int(36n);
const gDivGmtVal = await z8.gDiv(x8.gmt()).toBigInt();
assert(gDivGmtVal === 7n, `Standalone WebGPU z8.gDiv(x8.gmt()).toBigInt() === 7n (got ${gDivGmtVal})`);

console.log(`\n========================================`);
console.log(`Summary: ${passed} passed, ${failed} failed`);
console.log(`========================================\n`);

process.exit(failed > 0 ? 1 : 0);

