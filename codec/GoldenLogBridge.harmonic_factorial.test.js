import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_GAMMA_PHI_RATIO,
  DEFAULT_INV_LN_PHI_RATIO,
  DEFAULT_STIRLING_PHI_RATIO,
  DEFAULT_LOG_PHI_2_RATIO,
  HIGH_PREC_LOG_PHI_2_RATIO,
  packBridgeRatioLimbsU32,
  glog,
  gexp,
  gLogByRatio,
  gExpByRatio,
  eLog,
  eExp,
  eLogAFP,
  eExpAFP,
  hLog,
  hExp,
  hLogAFP,
  hExpAFP,
  fLog,
  fExp,
  fLogInv,
  factLog,
  factExp,
  fBandJump,
  fLogAFP,
  fExpAFP,
  factLogAFP,
  factExpAFP,
  packEvenFibHarmonicChord,
  peelEvenFibHarmonicChord,
  deriveFibonacciHarmonicLnPhi,
  deriveBase2PhiRatios,
  integerGoldenOrdinalBigInt,
  integerNaturalLog,
  integerNaturalExp,
  integerHarmonicLog,
  integerHarmonicExp,
  integerFactorialLog,
  integerFactorialExp,
  integerBaseLog,
  WGSL_MWN_GLOG_ARITH,
  elogQ12JS,
  eexpQ12JS,
  hlogQ12JS,
  hexpQ12JS,
  flogQ12JS,
  fexpQ12JS,
  factLogQ12JS,
  CANONICAL_AFP_BRIDGE,
  PHI,
  LOG_PHI,
  CONSTANT_C,
  GLOAT16_REGULAR,
  GLOAT16_SUPER,
  GLOAT32_REGULAR,
  encodeGloat,
  decodeGloat,
  gloatGLog,
  gloatGExp,
  gloatELog,
  gloatEExp,
  gloatHLog,
  gloatHExp,
  gloatFLog,
  gloatFExp,
  NumerakMathAPI,
  GloatTensor,
  getOrInitRuntime
} from '../numerak.js';
import AstrolargeFixedPointAdapter from '../afp.js';

describe('GoldenLogBridge — Parameterized Harmonic, Factorial & Pure-Integer Logarithms', () => {
  it('exposes 968/807 as default gammaPhiRatio and packs multi-limb u32 ratios for WebGPU', () => {
    assert.deepEqual(DEFAULT_GAMMA_PHI_RATIO, [968, 807]);
    assert.deepEqual(DEFAULT_INV_LN_PHI_RATIO, [20465, 9848]);
    assert.deepEqual(DEFAULT_STIRLING_PHI_RATIO, [15659, 8200]);

    // Pack 10-bit default and an astrolarge 120-bit BigInt ratio into 4 x u32 MWN limbs
    const smallPacked = packBridgeRatioLimbsU32();
    assert.equal(smallPacked.numLimbs[0], 968);
    assert.equal(smallPacked.denLimbs[0], 807);

    const astroNum = 126531093769n * (1n << 68n) + 777n;
    const astroDen = 105486150605n * (1n << 68n) + 333n;
    const astroPacked = packBridgeRatioLimbsU32([astroNum, astroDen], 4);
    let recNum = 0n;
    let recDen = 0n;
    for (let i = 3; i >= 0; i--) {
      recNum = (recNum << 32n) | BigInt(astroPacked.numLimbs[i]);
      recDen = (recDen << 32n) | BigInt(astroPacked.denLimbs[i]);
    }
    assert.equal(recNum, astroNum);
    assert.equal(recDen, astroDen);
  });

  it('recovers 100% of integers N = 1..5000 via hExp(hLog(N)) with default 968/807 & custom BigInt ratios', () => {
    let runningH = 0;
    for (let N = 1; N <= 5000; N++) {
      runningH += 1 / N;
      const h = hLog(N);
      assert.ok(Math.abs(h - runningH) < 1e-13, `hLog(${N}) drift`);
      const nRecovered = Math.round(hExp(h));
      assert.equal(nRecovered, N, `default 968/807 failed at N=${N}`);
    }
    // Custom higher-order BigInt ratio override [112769n, 94013n] & object syntax from derived CF convergent
    const derivedCF = deriveFibonacciHarmonicLnPhi(15, 11);
    const highConv = derivedCF.invLnPhiConvergents[9];
    const nCustom = Math.round(
      hExp(hLog(25000), {
        gammaPhiRatio: [112769n, 94013n],
        invLnPhiRatio: { num: highConv.num, den: highConv.den }
      })
    );
    assert.equal(nCustom, 25000);
  });

  it('roundtrips astrolarge N (~10^80) exactly (diff === 0n) via hLogAFP and hExpAFP', () => {
    const nAstro = 10n ** 80n + 123456789012345678901234567890123456789n;
    const hObj = hLogAFP(nAstro, { precision: 640 });
    const invObj = hExpAFP(hObj, { refineSteps: 1 });
    assert.equal(invObj.roundedBigInt, nAstro);
  });

  it('jumps in O(1) to exact Factorial Band N = 404062 for astrolarge X = gExp(10,000,000) (~10^2,089,876)', () => {
    const jump = fBandJump({ goldenOrdinal: 10_000_000 });
    assert.equal(jump.bandN, 404062);
    assert.ok(jump.gLogBandStart < 10_000_000 && 10_000_000 < jump.gLogBandEnd);
    assert.ok(Math.abs(jump.subBandTheta - 0.4584273527) < 1e-7);

    // Also verify exact BigInt input 50! + 12345n lands in band 50
    let fact50 = 1n;
    for (let i = 2n; i <= 50n; i++) fact50 *= i;
    const jump50 = fBandJump(fact50 + 12345n);
    assert.equal(jump50.bandN, 50);
  });

  it('recovers exact all-bits BigInt 50! (65 digits) and 100! (158 digits) directly via fExpAFP', () => {
    let exact50 = 1n;
    for (let i = 2n; i <= 50n; i++) exact50 *= i;
    let exact100 = exact50;
    for (let i = 51n; i <= 100n; i++) exact100 *= i;

    assert.equal(fExpAFP(50), exact50);
    assert.equal(fExpAFP(100), exact100);
  });

  it('packs & greedily peels all 32,768 Even-Fibonacci chords + continuous sub-band to machine epsilon', () => {
    let maxSubErr = 0;
    for (let mask = 0; mask < (1 << 15); mask++) {
      const active = [];
      for (let b = 0; b < 15; b++) {
        if ((mask >> b) & 1) active.push(4 + 2 * b);
      }
      const trueUnit = (((mask * 2654435761) >>> 0) & 0xFFFF) / 65536;
      const { signal, subBandScale } = packEvenFibHarmonicChord(active, {
        maxChannels: 15,
        subBandUnit: trueUnit
      });
      const decoded = peelEvenFibHarmonicChord(signal, { maxChannels: 15 });
      assert.deepEqual(decoded.activeFibIndices, active);
      maxSubErr = Math.max(maxSubErr, Math.abs(decoded.residual - trueUnit * subBandScale));
    }
    assert.ok(maxSubErr < 1e-15, `expected machine-epsilon sub-band residual, got ${maxSubErr}`);
  });

  it('derives ln(phi) & 20465/9848 purely from Fibonacci harmonic reciprocals and computes pure-integer ln(X) & log_b(X)', () => {
    const derived = deriveFibonacciHarmonicLnPhi(16, 10);
    assert.ok(Math.abs(derived.approxLnPhi - Math.log((1 + Math.sqrt(5)) / 2)) < 1e-9);
    // Verify 20465 / 9848 appears directly in the Euclidean continued-fraction convergents of 1 / Lambda_16!
    const foundBridge = derived.invLnPhiConvergents.some(
      (c) => c.num === 20465n && c.den === 9848n
    );
    assert.equal(foundBridge, true, 'Expected 20465/9848 convergent from pure Fibonacci harmonic sum');

    // Pure-BigInt natural log ln(X) and base-b log_b(X) with zero floats (including 300-bit astrolarge BigInt!)
    for (const xVal of [2n, 10n, 1000n, (1n << 300n) + 987654321n]) {
      const lnRes = integerNaturalLog(xVal, { ampPowerBits: 10 });
      const exactLn = xVal > 10000n ? 300 * Math.LN2 : Math.log(Number(xVal));
      const relErr = Math.abs(lnRes.approxFloat - exactLn) / exactLn;
      assert.ok(relErr < 5e-4, `integerNaturalLog(${xVal}) relErr=${relErr}`);
    }

    const log2Res = integerBaseLog(1n << 250n, 2n, { ampPowerBits: 10 });
    assert.ok(Math.abs(log2Res.approxFloat - 250) < 0.05);
    const log10Res = integerBaseLog(10n ** 90n, 10n, { ampPowerBits: 10 });
    assert.ok(Math.abs(log10Res.approxFloat - 90) < 0.05);
  });

  it('derives Base-2 <-> Base-Phi Sturmian ratios (10698/7427 & 9148265/6351109) and matches glog/gexp to 53-bit precision', () => {
    assert.deepEqual(DEFAULT_LOG_PHI_2_RATIO, [10698, 7427]);
    assert.deepEqual(HIGH_PREC_LOG_PHI_2_RATIO, [9148265, 6351109]);

    // Zero-float bit-shift derivation I(2^(2K)) - I(2^K) recovers 10698 / 7427
    const shiftDerived = deriveBase2PhiRatios({ ampPowerBits: 15, maxConvergents: 12 });
    const has10698 = shiftDerived.convergents.some(
      (c) => c.logPhi2Ratio[0] === 10698n && c.logPhi2Ratio[1] === 7427n
    );
    assert.equal(has10698, true);

    // 128-bit convergent tower recovers 9148265 / 6351109 right before monster a_17 = 134
    const deepDerived = deriveBase2PhiRatios({ precisionBits: 128, maxConvergents: 19 });
    const has9148265 = deepDerived.convergents.some(
      (c) => c.logPhi2Ratio[0] === 9148265n && c.logPhi2Ratio[1] === 6351109n
    );
    assert.equal(has9148265, true);
    assert.equal(deepDerived.convergents[17].partialQuotient, 134);

    for (const x of [0.125, 1, 2, 10, 1597, 1e12]) {
      const gFast = gLogByRatio(x);
      const gTrue = glog(x);
      assert.ok(Math.abs(gFast - gTrue) < 1e-13, `gLogByRatio mismatch at x=${x}`);
      const xRec = gExpByRatio(gFast);
      assert.ok(Math.abs(xRec - x) / x < 1e-13, `gExpByRatio roundtrip mismatch at x=${x}`);
    }

    // AFP gLogByRatio / gExpByRatio skips setGoldenContext transcendental setup and roundtrips cleanly
    const afpFast = new AstrolargeFixedPointAdapter({ precision: 256 });
    const xFp = afpFast.fromInt(28657n);
    const gFp = afpFast.gLogByRatio(xFp);
    const recFp = afpFast.gExpByRatio(gFp);
    assert.equal(afpFast.toInt(recFp + (afpFast.ONE >> 1n)), 28657n);
  });

  it('provides Natural (base-e) eLog/eExp across Float64, arbitrary-precision AFP, and zero-float BigInt', () => {
    for (const x of [0.25, 1, Math.E, 10, 12345.678, 1e9]) {
      const y = eLog(x);
      assert.ok(Math.abs(y - Math.log(x)) < 5e-7, `20465/9848 eLog error at x=${x}`);
      assert.ok(Math.abs(eExp(y) - x) / x < 1e-13, `eExp(eLog(x)) exact pair inversion at x=${x}`);
    }
    assert.ok(Math.abs(eExp(1) - Math.E) / Math.E < 2e-8);

    // Arbitrary-precision AFP roundtrip on 200-bit integer (both exact context and explicit 20465/9848 ratio)
    const bigTarget = (1n << 200n) + 159728657n;
    const lnObj = eLogAFP(bigTarget, { precision: 448 });
    const expObj = eExpAFP(lnObj);
    assert.equal(expObj.roundedBigInt, bigTarget);

    const lnRatObj = eLogAFP(1000000n, { precision: 256, invLnPhiRatio: [20465n, 9848n] });
    const expRatObj = eExpAFP(lnRatObj, { invLnPhiRatio: [20465n, 9848n] });
    assert.equal(expRatObj.roundedBigInt, 1000000n);

    // Pure zero-float integerNaturalExp: e^1, e^5, and roundtrip with integerNaturalLog
    const e1 = integerNaturalExp(1n, 1n);
    const e1Float = Number(e1.fixedValue >> 32n) / 4294967296;
    assert.ok(Math.abs(e1Float - Math.E) / Math.E < 1e-6);

    const ln50 = integerNaturalLog(50n, { ampPowerBits: 11 });
    const rec50 = integerNaturalExp(ln50.rational[0], ln50.rational[1]);
    assert.equal(rec50.roundedBigInt, 50n);
  });

  it('provides zero-float integerHarmonicLog & integerHarmonicExp roundtrips and rational-bridge hLog', () => {
    for (const n of [1, 5, 32, 100, 1000]) {
      const hExact = hLog(n);
      const hRat = hLog(n, { useRationalBridge: true });
      assert.ok(Math.abs(hExact - hRat) < 1e-6);
      assert.equal(Math.round(hExp(hRat)), n);
    }

    // Exact zero-float rational harmonic numbers for N = 1..40 and asymptotic N = 250
    for (const n of [1n, 2n, 6n, 12n, 25n, 40n, 250n]) {
      const hInt = integerHarmonicLog(n);
      const rec = integerHarmonicExp(hInt.rational[0], hInt.rational[1]);
      assert.equal(rec.roundedBigInt, n, `zero-float harmonic roundtrip failed at N=${n}`);
    }
  });

  it('provides Factorial fLog/fExp, inverse pair factLog/factExp, factLogAFP, and zero-float integerFactorialLog/Exp', () => {
    // Exact integer & continuous roundtrips for factExp (fExp) and factLog (fLogInv)
    for (let n = 1; n <= 60; n++) {
      const g = fLog(n);
      assert.ok(Math.abs(fLogInv(g) - n) < 1e-11, `fLogInv failed at n=${n}`);
      if (n <= 18) {
        const fn = factExp(n);
        assert.ok(Math.abs(factLog(fn) - n) < 1e-11, `factLog(factExp(${n})) mismatch`);
      }
    }
    for (const x of [1.5, 3.25, 8.75, 25.4]) {
      const y = factExp(x);
      assert.ok(Math.abs(factLog(y) - x) < 1e-11, `continuous factLog(factExp(${x})) mismatch`);
      const yRat = factExp(x, { useRationalBridge: true });
      assert.ok(Math.abs(factLog(yRat, { useRationalBridge: true }) - x) < 1e-11);
    }

    // Arbitrary-precision AFP roundtrip on factExpAFP(50) and factExpAFP(100)
    const f50 = factExpAFP(50);
    const f100 = factExpAFP(100);
    assert.equal(factLogAFP(f50).roundedBigInt, 50n);
    assert.equal(factLogAFP(f100).roundedBigInt, 100n);

    // Zero-float pure-BigInt factorial exp & log
    const z30 = integerFactorialExp(30n);
    const zLog30 = integerFactorialLog(z30);
    assert.equal(zLog30.bandN, 30n);
    assert.equal(zLog30.exactMatch, true);
    assert.equal(integerFactorialLog(z30 + 999n).bandN, 30n);
  });

  it('executes Q12 WGSL kernels and NumerakMathAPI MWN WebGPU graphs with bit-exact parity across e, harmonic, and factorial', async () => {
    // Verify JS Q12 mirrors first
    assert.equal(hexpQ12JS(hlogQ12JS(1)), 1);
    assert.equal(hexpQ12JS(hlogQ12JS(2)), 2);
    assert.equal(hexpQ12JS(hlogQ12JS(5)), 5);
    assert.equal(hexpQ12JS(hlogQ12JS(20)), 20);
    assert.equal(fexpQ12JS(6), 720);
    assert.equal(factLogQ12JS(720), 6 << 12);
    assert.ok(Math.abs(eexpQ12JS(elogQ12JS(1000)) - 1000) <= 2);

    const rt = await getOrInitRuntime();
    const device = rt?.device;
    if (!device) return;

    // 1. Live WebGPU WGSL shader parity test for elog_q12, eexp_q12, hlog_q12, hexp_q12, flog_q12, fexp_q12, fact_log_q12
    const testInputs = new Uint32Array([1, 2, 5, 6, 10, 12, 25, 120, 720, 1000, 40320, 50000]);
    const count = testInputs.length;
    const wgsl = `
      ${WGSL_MWN_GLOG_ARITH}
      @group(0) @binding(0) var<storage, read> inp: array<u32>;
      @group(0) @binding(1) var<storage, read_write> out: array<i32>;

      @compute @workgroup_size(64)
      fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
          let i = gid.x;
          if (i >= ${count}u) { return; }
          let x = inp[i];
          let base = i * 7u;
          let el = elog_q12(x);
          out[base + 0u] = el;
          out[base + 1u] = i32(eexp_q12(el));
          let hl = hlog_q12(x);
          out[base + 2u] = hl;
          out[base + 3u] = i32(hexp_q12(hl));
          out[base + 4u] = flog_q12(min(x, 1000u));
          out[base + 5u] = i32(fexp_q12(min(x, 12u)));
          out[base + 6u] = fact_log_q12(x);
      }
    `;

    const mod = device.createShaderModule({ code: wgsl });
    const pipe = device.createComputePipeline({ layout: 'auto', compute: { module: mod, entryPoint: 'main' } });
    const inBuf = device.createBuffer({ size: testInputs.byteLength, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });
    const outBytes = count * 7 * 4;
    const outBuf = device.createBuffer({ size: outBytes, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC });
    const readBuf = device.createBuffer({ size: outBytes, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST });
    device.queue.writeBuffer(inBuf, 0, testInputs);

    const bg = device.createBindGroup({
      layout: pipe.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: { buffer: inBuf } },
        { binding: 1, resource: { buffer: outBuf } }
      ]
    });
    const enc = device.createCommandEncoder();
    const pass = enc.beginComputePass();
    pass.setPipeline(pipe);
    pass.setBindGroup(0, bg);
    pass.dispatchWorkgroups(1);
    pass.end();
    enc.copyBufferToBuffer(outBuf, 0, readBuf, 0, outBytes);
    device.queue.submit([enc.finish()]);
    await readBuf.mapAsync(GPUMapMode.READ);
    const gpuOut = new Int32Array(readBuf.getMappedRange().slice(0));
    readBuf.unmap();
    inBuf.destroy();
    outBuf.destroy();
    readBuf.destroy();

    for (let i = 0; i < count; i++) {
      const x = testInputs[i];
      const base = i * 7;
      const el = elogQ12JS(x);
      const hl = hlogQ12JS(x);
      assert.equal(gpuOut[base + 0], el, `WGSL elog_q12 parity at x=${x}`);
      assert.equal(gpuOut[base + 1], eexpQ12JS(el) | 0, `WGSL eexp_q12 parity at x=${x}`);
      assert.equal(gpuOut[base + 2], hl, `WGSL hlog_q12 parity at x=${x}`);
      assert.equal(gpuOut[base + 3], hexpQ12JS(hl) | 0, `WGSL hexp_q12 parity at x=${x}`);
      assert.equal(gpuOut[base + 4], flogQ12JS(Math.min(x, 1000)), `WGSL flog_q12 parity at x=${x}`);
      assert.equal(gpuOut[base + 5], fexpQ12JS(Math.min(x, 12)) | 0, `WGSL fexp_q12 parity at x=${x}`);
      assert.equal(gpuOut[base + 6], factLogQ12JS(x), `WGSL fact_log_q12 parity at x=${x}`);
    }

    // 2. NumerakMathAPI 128-bit MWN WebGPU eLog -> eExp and hLog -> hExp roundtrips
    const math = new NumerakMathAPI(rt, { limbCount: 8, fpBits: 128 });
    const eRoundRaw = await math.eExp(math.eLog(math.fp(42n))).round().compute();
    assert.equal(math._extractBigInt(eRoundRaw, true), 42n);

    const hRoundRaw = await math.hExp(math.hLog(math.fp(25n))).round().compute();
    assert.equal(math._extractBigInt(hRoundRaw, true), 25n);
  });

  it('anchors GoldenLogBridge on pure-Fibonacci CANONICAL_AFP_BRIDGE and runs native pure-integer Gloat log/exp pairs', () => {
    assert.equal(PHI, CANONICAL_AFP_BRIDGE.adapter.toFloat(CANONICAL_AFP_BRIDGE.phiFixed));
    assert.equal(LOG_PHI, CANONICAL_AFP_BRIDGE.adapter.toFloat(CANONICAL_AFP_BRIDGE.lnPhiFixed));
    assert.equal(CONSTANT_C, CANONICAL_AFP_BRIDGE.adapter.toFloat(CANONICAL_AFP_BRIDGE.cFixed));

    // Native pure-integer Gloat roundtrips on GLOAT16_REGULAR and GLOAT32_REGULAR
    for (const n of [2, 5, 13]) {
      const u16 = encodeGloat(n, GLOAT16_REGULAR);
      assert.equal(Math.round(decodeGloat(gloatGExp(gloatGLog(u16, GLOAT16_REGULAR), GLOAT16_REGULAR), GLOAT16_REGULAR)), n);
      assert.equal(Math.round(decodeGloat(gloatEExp(gloatELog(u16, GLOAT16_REGULAR), GLOAT16_REGULAR), GLOAT16_REGULAR)), n);
      assert.equal(Math.round(decodeGloat(gloatHExp(gloatHLog(u16, GLOAT16_REGULAR), GLOAT16_REGULAR), GLOAT16_REGULAR)), n);
    }

    const u34 = encodeGloat(34, GLOAT32_REGULAR);
    assert.equal(Math.round(decodeGloat(gloatHExp(gloatHLog(u34, GLOAT32_REGULAR), GLOAT32_REGULAR), GLOAT32_REGULAR)), 34);
    const u5 = encodeGloat(5, GLOAT32_REGULAR);
    const fExp5 = decodeGloat(gloatFExp(u5, GLOAT32_REGULAR), GLOAT32_REGULAR);
    assert.equal(Math.round(fExp5), 120);
  });

  it('fixes math_api.gZoneWindow(..., "zone3") and gAnalyzeBoundaries across even k, odd k, and even u for v > 36', () => {
    const api = new NumerakMathAPI();

    // Volume II concrete bug case: even k = 14 (F_14 = 377), u = 1, v = 40 (signatureLength = 80 > 72)
    // Must compute +5/24 - (25/192)*377^2 mod 377^4 -> [173, 298, 111, 253], NOT -5/24 -> [204, 78, 204, 78]
    const win14 = api.gZoneWindow({ u: 1n, v: 40 }, 14n, 4, 'zone3');
    assert.equal(win14.isAsymptoticDelta, true);
    assert.deepEqual(win14.digits, [173n, 298n, 111n, 253n]);

    const b14 = api.gAnalyzeBoundaries({ u: 1n, v: 60 }, 14n);
    assert.deepEqual(b14.postSignatureDeviationDigits, [173n, 298n]);

    // Odd k = 7 (F_7 = 13), u = 1, v = 40 -> (-1)^0 * (-5/24 - (25/192)*13^2) mod 13^4 = [9, 2, 0, 6]
    const win7 = api.gZoneWindow({ u: 1n, v: 40 }, 7n, 4, 'zone3');
    assert.deepEqual(win7.digits, [9n, 2n, 0n, 6n]);

    // Even u = 2 at k = 14 and k = 7, plus composite/special k = 5, 8, 10 across 6 digits vs direct _gTrimUV ground truth
    for (const [k, u, v] of [[14n, 2n, 40], [14n, 3n, 40], [7n, 2n, 40], [7n, 3n, 41], [8n, 1n, 40], [10n, 2n, 40], [5n, 1n, 40]]) {
      const fk = api._cpuFib(k);
      const s = api._gSignatureLength(k, fk, v);
      const D = 4;
      const ms = fk ** BigInt(s + D);
      const mD = fk ** BigInt(D);
      const cur = api._gTrimUV(k, fk, u, v, s + D).trimmedResidue;
      const inf = api._gTrimUV(k, fk, u, v + 30, s + D).trimmedResidue;
      const td = (((cur - inf + ms) % ms) / (fk ** BigInt(s))) % mD;
      const expected = [td % fk, (td / fk) % fk, (td / (fk * fk)) % fk, (td / (fk ** 3n)) % fk];
      const actual = api.gZoneWindow({ u, v }, k, D, 'zone3').digits;
      assert.deepEqual(actual, expected, `Zone-3 mismatch at k=${k}, u=${u}, v=${v}`);
    }
  });

  it('executes Sturmian Gloat opcodes, super_octave, GLOAT32, and chained GloatTensor graphs on WebGPU mwn_gloat.wgsl', async () => {
    const rt = await getOrInitRuntime(null, { platform: 'node' });
    const api = new NumerakMathAPI(rt, { limbCount: 8, fpBits: 128 });

    // 1. Chained GloatTensor megakernel: x -> hLog -> hExp, x -> eLog -> mul(2) -> eExp (x^2), and x -> fExp
    const xGloat16 = api.gloat([2, 5, 8, 13], GLOAT16_REGULAR);
    assert.ok(xGloat16 instanceof GloatTensor);
    const hRound = await xGloat16.hLog().hExp().decode();
    assert.deepEqual(Array.from(hRound, (v) => Math.round(v)), [2, 5, 8, 13]);

    const xGloat32 = api.gloat([2, 3, 5, 7], GLOAT32_REGULAR);
    const sqViaELog = await xGloat32.eLog().mul(2).eExp().decode();
    assert.deepEqual(Array.from(sqViaELog, (v) => Math.round(v)), [4, 9, 25, 49]);

    const gRound32 = await xGloat32.gLog().gExp().decode();
    assert.deepEqual(Array.from(gRound32, (v) => Math.round(v)), [2, 3, 5, 7]);

    const fact32 = await api.gloat([3, 5, 6, 7], GLOAT32_REGULAR).fExp().decode();
    assert.deepEqual(Array.from(fact32, (v) => Math.round(v)), [6, 120, 720, 5040]);

    // 2. Super-octave MUL & SUB on WebGPU mwn_gloat.wgsl + SWAR ugloat reciprocal
    const supProd = await api.gloat([3, 7, 11, 15], GLOAT16_SUPER)
      .mul([4, 5, 6, 3])
      .sub([2, 5, 6, 5])
      .decode();
    assert.deepEqual(Array.from(supProd, (v) => Math.round(v)), [10, 30, 60, 40]);

    const swarIn = new Uint32Array([0x12345678, 0x00ff807f]);
    const swarOut = await api.gloatExec(swarIn, null, { op: 'UGLOAT_SWAR_RECIP', config: GLOAT16_REGULAR });
    if (rt && rt.device) assert.equal(swarOut.backend, 'webgpu');
    assert.equal(swarOut.output[0], (~0x12345678) >>> 0);
    assert.equal(swarOut.output[1], (~0x00ff807f) >>> 0);
  });
});



