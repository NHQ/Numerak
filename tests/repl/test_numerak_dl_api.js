import assert from 'node:assert/strict';
import {
  NumerakMathAPI,
  GoldenBoltzmann,
  FIB_I32,
  fwhtFibonacciInt32,
  createGolayClassCodebook,
  computeWeightlessSelfAttention
} from '../../numerak.js';
import { loadGoldenMnist } from '../../data/mnist_golden.js';

console.log('======================================================================');
console.log('  NUMERAK MATH API: PURE-INTEGER DEEP LEARNING JS API SUITE');
console.log('======================================================================\n');

const math = new NumerakMathAPI();

// 1. Backend validation contract ('cpu' active; 'webgpu' reserved for MWN kernels)
assert.throws(
  () => math.goldenBoltzmann(64, 128, { backend: 'webgpu' }),
  /reserved for upcoming MWN WebGPU kernels/
);
assert.equal(new GoldenBoltzmann(64, 128, { backend: 'webgpu' }).backend, 'webgpu');
assert.throws(
  () => new GoldenBoltzmann(64, 128, { backend: 'quantum' }),
  /is not supported/
);
console.log('[PASS 1] Backend option validated (`cpu` & `webgpu` active on GoldenBoltzmann; invalid backend rejected).');

// 2. Golden Sigmoid & Golden-KAN Spline API
const sig0 = math.goldenSigmoid(0);
assert.equal(sig0.numer * 2, sig0.denom);
const kanVec = math.goldenKanSpline([0, 610, 1597, 2584]);
assert.equal(kanVec[0], 0);
assert.ok(kanVec[2] > kanVec[1] * 4);
assert.equal(kanVec[3], FIB_I32[16]);
const curve = math.goldenKanCurve();
assert.equal(curve.eval(2584), FIB_I32[16]);
const wSoft = math.goldenWindowSoftmax([500, 100, 20]);
assert.equal(wSoft[0], FIB_I32[9]);
console.log('[PASS 2] math.goldenSigmoid, math.goldenKanSpline, math.goldenKanCurve & math.goldenWindowSoftmax verified.');

// 3. Classical & Exact Integer Fibonacci-Hadamard API
const had4 = math.encodeHadamard(5, 16, { order: 4 });
assert.equal(had4.length, 16);
const spec4 = math.fibonacciHadamard(had4, 4);
// Exact involution norm: F_9^4 = 34^4 = 1,336,336 at slot 5, 0 everywhere else!
assert.equal(spec4[5], Math.pow(FIB_I32[9], 4));
assert.equal(spec4[3], 0);
const dec4 = math.decodeHadamard(had4, { order: 4, numClasses: 10 });
assert.equal(dec4.predictedClass, 4); // slot 5 -> class 4 (slotOffset = 1)
console.log('[PASS 3] math.encodeHadamard, math.fwht / math.fibonacciHadamard & math.decodeHadamard verified.');

// 4. Weightless Q=K=V=X Self-Attention Curvature API
const straightLine = new Uint8Array(784);
for (let x = 5; x <= 21; x++) straightLine[14 * 28 + x] = 1;
const curvLine = math.weightlessSelfAttention(straightLine, { activation: 'golden_softmax' });
assert.equal(curvLine.magMap[14 * 28 + 13], 0, 'Interior straight-line pixel must have exact 0 curvature');
assert.ok(curvLine.magMap[14 * 28 + 5] > 0, 'Endpoint must have positive curvature');
console.log('[PASS 4] math.weightlessSelfAttention / math.qkvCurvature verified.');

// 5. 24-Bit Dodecahedral Golay (24, 12, d=8) ECC API
const book = math.golayCodebook(10);
assert.ok(createGolayClassCodebook);
const bits7 = Uint8Array.from(book.encodeClass(7));
bits7[2] ^= 1;
bits7[11] ^= 1;
bits7[22] ^= 1; // 3 bit-flip errors!
const repaired = book.decodeBits(bits7);
assert.equal(repaired.ok, true);
assert.equal(repaired.classId, 7);
assert.equal(repaired.errorsCorrected, 3);
assert.equal(math.golaySyndrome(math.golayEncode(0x2a5)), 0);
console.log('[PASS 5] math.golayCodebook, math.golayEncode & math.golaySyndrome 3-bit repair verified.');

// 6. GoldenBoltzmann + Deconflicted Superpose + Unified Tandem Classifier API
const { classBatches, testBatches } = await loadGoldenMnist({
  perClass: 96,
  testPerClass: 20,
  strided: true
});

const b0 = math.goldenBoltzmann(784, 784, { seed: 101, resonantModes: 2 });
const b1 = math.goldenBoltzmann(784, 784, { seed: 202, resonantModes: 2 });
b0.trainOneShot(classBatches[0].slice(0, 12), { modesPerSample: 2 });
b1.trainOneShot(classBatches[1].slice(0, 12), { modesPerSample: 2 });
const master01 = math.boltzmannSuperpose([b0, b1], { deconflicted: true });
assert.equal(master01.hiddenSize, 784);
assert.ok(fwhtFibonacciInt32 && computeWeightlessSelfAttention);

const model = math.trainUnifiedClassifier(classBatches, {
  hiddenSize: 3136,
  deconflicted: true,
  qkvActivation: 'golden_softmax',
  fibHadamardOrder: 4,
  useKan: true
});
assert.equal(model.backend, 'cpu');

let hits = 0;
let total = 0;
for (let c = 0; c < 10; c++) {
  for (const img of testBatches[c]) {
    const out = math.inferUnifiedClassifier(model, img);
    if (out.predictedClass === c) hits++;
    total++;
  }
}
const acc = hits / total;
console.log(`[PASS 6] math.trainUnifiedClassifier & math.inferUnifiedClassifier (96/cls): ${hits}/${total} (${(acc * 100).toFixed(1)}%)`);
assert.ok(acc >= 0.87, `Expected >=87% accuracy on unseen test digits, got ${(acc * 100).toFixed(1)}%`);

console.log('\nALL NUMERAK DEEP LEARNING API TESTS PASSED!');
