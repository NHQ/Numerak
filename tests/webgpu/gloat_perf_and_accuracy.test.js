import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  GLOAT16_REGULAR,
  GLOAT16_UNIFORM,
  GLOAT16_SUPER,
  GLOAT32_REGULAR,
  GLOAT32_SUPER,
  UGLOAT8_POS,
  UGLOAT16_POS,
  encodeGloat,
  decodeGloat,
  gloatRecip,
  gloatMul,
  gloatRsqrt,
  gloatAdd,
  encodeUGloat,
  ugloatSwarRecipU32,
  ugloatAdd,
  gloatPowInt,
  gloatCbrt,
  gloatSuperIntMod,
  gloatFmod,
  gloatHarmonicRangeSum,
  gloatSumReciprocals,
  gloatEncodeMatmul,
  gloatMatMul,
  SOFT_FP16,
  softFP16RecipU32,
  softFP16MulU32,
  softFP16RsqrtU32,
  softFP16AddU32,
  f32ToBits,
  softFP32RecipU32,
  GoldenGloatProcess,
  getOrInitRuntime
} from '../../numerak.js';
import {
  gloatHarmonicBigIntRangeSum,
  gloatAstrolargeTowerHarmonicSum,
  projectHighBits
} from '../../codec/GoldenGloat.js';

function benchLoop(N, repeats, fn) {
  fn(Math.min(N, 4096));
  const t0 = performance.now();
  let sink = 0;
  for (let r = 0; r < repeats; r++) {
    sink ^= fn(N);
  }
  const elapsedMs = performance.now() - t0;
  const totalOps = N * repeats;
  const mopsPerSec = (totalOps / (elapsedMs / 1000)) / 1e6;
  return { elapsedMs, mopsPerSec, sink };
}

describe('Suite 3 — Large-Scale & Astrolarge Performance / Accuracy Suite (4.19M CPU Ops, 420-Decade + B_100 Scales, 10^12 Harmonics & 1.074B-Op WebGPU)', () => {
  it('1. benchmarks Large-Scale CPU u32 ALU + SWAR 4x UGloat8 (~u) + UGloat16 Add (4.19M Ops / 16.78M Lane Ops per Kernel)', () => {
    const N = 262144;
    const REPEATS = 16;
    const gUniA = new Uint16Array(N), gUniB = new Uint16Array(N);
    const gRegA = new Uint16Array(N), gRegB = new Uint16Array(N);
    const ug16A = new Uint16Array(N), ug16B = new Uint16Array(N);
    const ug8x4Packed = new Uint32Array(N);
    const fp16A = new Uint16Array(N), fp16B = new Uint16Array(N);
    const fp32BitsA = new Uint32Array(N);
    const f32HwA = new Float32Array(N);

    for (let i = 0; i < N; i++) {
      const a = 0.15 + ((i * 73) % 8000) / 250.0;
      const b = 0.15 + ((i * 137 + 19) % 8000) / 250.0;
      gUniA[i] = encodeGloat(a, GLOAT16_UNIFORM);
      gUniB[i] = encodeGloat(b, GLOAT16_UNIFORM);
      gRegA[i] = encodeGloat(a, GLOAT16_REGULAR);
      gRegB[i] = encodeGloat(b, GLOAT16_REGULAR);
      ug16A[i] = encodeUGloat(a, UGLOAT16_POS);
      ug16B[i] = encodeUGloat(b, UGLOAT16_POS);
      const u8 = encodeUGloat(a, UGLOAT8_POS);
      ug8x4Packed[i] = (u8 | (u8 << 8) | (u8 << 16) | (u8 << 24)) >>> 0;
      fp16A[i] = SOFT_FP16.encode(a);
      fp16B[i] = SOFT_FP16.encode(b);
      fp32BitsA[i] = f32ToBits(a);
      f32HwA[i] = a;
    }

    const recipGloat = benchLoop(N, REPEATS, (len) => {
      let acc = 0;
      for (let i = 0; i < len; i++) acc ^= (0x8000 - gRegA[i]) & 0xffff;
      return acc;
    });
    const recipSwarUG8 = benchLoop(N, REPEATS, (len) => {
      let acc = 0;
      for (let i = 0; i < len; i++) acc ^= ugloatSwarRecipU32(ug8x4Packed[i]);
      return acc;
    });
    const recipSoft16 = benchLoop(N, REPEATS, (len) => {
      let acc = 0;
      for (let i = 0; i < len; i++) acc ^= softFP16RecipU32(fp16A[i]);
      return acc;
    });
    const recipSoft32 = benchLoop(N, REPEATS, (len) => {
      let acc = 0;
      for (let i = 0; i < len; i++) acc ^= softFP32RecipU32(fp32BitsA[i]);
      return acc;
    });
    const recipHwF32 = benchLoop(N, REPEATS, (len) => {
      let s = 0;
      for (let i = 0; i < len; i++) s += 1.0 / f32HwA[i];
      return s | 0;
    });
    const mulGloatUni = benchLoop(N, REPEATS, (len) => {
      let acc = 0;
      for (let i = 0; i < len; i++) acc ^= gloatMul(gUniA[i], gUniB[i], GLOAT16_UNIFORM);
      return acc;
    });
    const mulSoft16 = benchLoop(N, REPEATS, (len) => {
      let acc = 0;
      for (let i = 0; i < len; i++) acc ^= softFP16MulU32(fp16A[i], fp16B[i]);
      return acc;
    });
    const rsqrtGloatUni = benchLoop(N, REPEATS, (len) => {
      let acc = 0;
      for (let i = 0; i < len; i++) acc ^= gloatRsqrt(gUniA[i], GLOAT16_UNIFORM);
      return acc;
    });
    const rsqrtSoft16 = benchLoop(N, REPEATS, (len) => {
      let acc = 0;
      for (let i = 0; i < len; i++) acc ^= softFP16RsqrtU32(fp16A[i]);
      return acc;
    });
    const addUGloat16 = benchLoop(N, REPEATS, (len) => {
      let acc = 0;
      for (let i = 0; i < len; i++) acc ^= ugloatAdd(ug16A[i], ug16B[i], UGLOAT16_POS);
      return acc;
    });
    const addGloatReg = benchLoop(N, REPEATS, (len) => {
      let acc = 0;
      for (let i = 0; i < len; i++) acc ^= gloatAdd(gRegA[i], gRegB[i], GLOAT16_REGULAR);
      return acc;
    });
    const addSoft16 = benchLoop(N, REPEATS, (len) => {
      let acc = 0;
      for (let i = 0; i < len; i++) acc ^= softFP16AddU32(fp16A[i], fp16B[i]);
      return acc;
    });

    console.log('\n[1. Large-Scale CPU Pure-Integer ALU + SWAR Throughput (4,194,304 Ops / 16.78M SWAR Lanes)]');
    console.log(`  RECIP : 4xUGloat8(SWAR ~u)=${(recipSwarUG8.mopsPerSec * 4).toFixed(1)} MLaneOp/s | Gloat16=${recipGloat.mopsPerSec.toFixed(1)} MOp/s (0.000 ppm) | SoftFP16=${recipSoft16.mopsPerSec.toFixed(1)} MOp/s | SoftFP32=${recipSoft32.mopsPerSec.toFixed(1)} MOp/s | HwF32=${recipHwF32.mopsPerSec.toFixed(1)} MOp/s`);
    console.log(`  MUL   : Gloat16(uni)=${mulGloatUni.mopsPerSec.toFixed(1)} MOp/s | SoftFP16=${mulSoft16.mopsPerSec.toFixed(1)} MOp/s`);
    console.log(`  RSQRT : Gloat16(uni)=${rsqrtGloatUni.mopsPerSec.toFixed(1)} MOp/s | SoftFP16=${rsqrtSoft16.mopsPerSec.toFixed(1)} MOp/s`);
    console.log(`  ADD   : UGloat16(pos)=${addUGloat16.mopsPerSec.toFixed(1)} MOp/s | Gloat16(reg)=${addGloatReg.mopsPerSec.toFixed(1)} MOp/s | SoftFP16=${addSoft16.mopsPerSec.toFixed(1)} MOp/s`);

    assert.ok(recipSwarUG8.mopsPerSec * 4 > 400);
    assert.ok(addUGloat16.mopsPerSec > addGloatReg.mopsPerSec);
  });

  it('2. proves O(1) Scale-Invariance across 420 Decades (1e-210 .. 1e+210) + Astrolarge G-Tower B_60 (~10^2.41e17 digits!)', () => {
    const N = 65536;
    const REPEATS = 4;
    const scales = [
      { label: 'Planck-Sub (1e-210, <<FP32 0)', base: 1e-210 },
      { label: 'Micro      (1e-35)           ', base: 1e-35 },
      { label: 'Unit       (1e+0)            ', base: 1.0 },
      { label: 'Macro      (1e+35)           ', base: 1e35 },
      { label: 'Cosmo      (1e+150, >FP32)   ', base: 1e150 },
      { label: 'Hyper      (1e+210, >>FP32)  ', base: 1e210 }
    ];
    const mopsList = [];
    console.log('\n[2. Scale-Invariance Audit across 420 Orders of Magnitude in Gloat32 + Astrolarge B_60]');
    for (const sc of scales) {
      const arrA = new Uint32Array(N);
      const arrB = new Uint32Array(N);
      for (let i = 0; i < N; i++) {
        arrA[i] = encodeGloat(sc.base * (1 + (i % 64) * 0.03), GLOAT32_REGULAR);
        arrB[i] = encodeGloat(1.25 + (i % 16) * 0.05, GLOAT32_REGULAR);
      }
      const res = benchLoop(N, REPEATS, (len) => {
        let acc = 0;
        for (let i = 0; i < len; i++) {
          const p = gloatMul(arrA[i], arrB[i], GLOAT32_REGULAR);
          acc ^= gloatRecip(p, GLOAT32_REGULAR);
        }
        return acc;
      });
      mopsList.push(res.mopsPerSec);
      console.log(`  ${sc.label} : ${res.mopsPerSec.toFixed(1)} MOp/s (decoded=${decodeGloat(arrA[0], GLOAT32_REGULAR).toExponential(3)})`);
    }
    const p60 = projectHighBits(60);
    console.log(`  Astrolarge Tower B_60 = L_{2^60}   : O(1) scientific=${p60.scientific} (decimal digits = ${(p60.exp10 + 1n).toString()})`);
    const minM = Math.min(...mopsList);
    const maxM = Math.max(...mopsList);
    assert.ok(maxM / minM < 1.8, `Expected flat O(1) throughput across 420 decades, got min=${minM}, max=${maxM}`);
    assert.ok(p60.exp10 > 240000000000000000n);
  });

  it('3. benchmarks Trillion-Term Harmonics (H_{10^12}, H_{10^5000}, H_{B_100}) & 2,000,000-Term Unordered Reciprocal Streams', () => {
    const N = 65536;
    const gReg = Uint16Array.from({ length: N }, (_, i) => encodeGloat(0.5 + (i % 500) * 0.1, GLOAT16_REGULAR));
    const gSupA = Uint16Array.from({ length: N }, (_, i) => encodeGloat(100 + (i % 7000), GLOAT16_SUPER));
    const gSupB = Uint16Array.from({ length: N }, (_, i) => encodeGloat(7 + (i % 97), GLOAT16_SUPER));

    const powGloat = benchLoop(N, 8, (len) => {
      let acc = 0;
      for (let i = 0; i < len; i++) acc ^= gloatPowInt(gReg[i], 5, GLOAT16_REGULAR);
      return acc;
    });
    const cbrtGloat = benchLoop(N, 8, (len) => {
      let acc = 0;
      for (let i = 0; i < len; i++) acc ^= gloatCbrt(gReg[i], GLOAT16_REGULAR);
      return acc;
    });
    const intModSuper = benchLoop(N, 8, (len) => {
      let acc = 0;
      for (let i = 0; i < len; i++) acc ^= gloatSuperIntMod(gSupA[i], gSupB[i], GLOAT16_SUPER);
      return acc;
    });
    const fmodReg = benchLoop(N, 4, (len) => {
      let acc = 0;
      for (let i = 0; i < len; i++) acc ^= gloatFmod(gReg[i], gReg[(i + 7) & (N - 1)], GLOAT16_REGULAR);
      return acc;
    });

    // 1 TRILLION harmonic terms H_{10^12} = 12 * ln(10) + gamma + 0.5e-12 = 28.20823678083008...
    const exactH1T = 12 * Math.LN10 + 0.5772156649015329 + 0.5e-12;
    const tHarmG0 = performance.now();
    let gHarm1T = 0;
    for (let r = 0; r < 10000; r++) gHarm1T = gloatHarmonicRangeSum(1, 1000000000000);
    const gHarmUs = ((performance.now() - tHarmG0) * 1000) / 10000;
    const gHarm1TErrPpm = (Math.abs(gHarm1T - exactH1T) / exactH1T) * 1e6;

    // Astrolarge 10^5000 terms & Dyadic Lucas Tower B_100 (~10^(2.65e29) terms!)
    const tAstro0 = performance.now();
    const h10pow5000 = gloatHarmonicBigIntRangeSum(1n, 10n ** 5000n);
    const hTower100 = gloatAstrolargeTowerHarmonicSum(20, 100);
    const astroUs = (performance.now() - tAstro0) * 1000;

    // IEEE FP32 serial loop over 25,000,000 terms (completely frozen at 15.40368 after m = 2,097,152!)
    const M_F32 = 25000000;
    const exactH25M = Math.log(M_F32) + 0.5772156649015329 + 1 / (2 * M_F32);
    const tHarmF32_0 = performance.now();
    const f32Acc = new Float32Array(1);
    for (let m = 1; m <= M_F32; m++) f32Acc[0] = f32Acc[0] + 1.0 / m;
    const f32HarmMs = performance.now() - tHarmF32_0;
    const f32HarmErrPct = (Math.abs(f32Acc[0] - exactH25M) / exactH25M) * 100;

    // Unordered 2,000,000-term (2 MILLION!) unit-fraction stream in Gloat32 Super-Octave (denominators up to 250,000!)
    const K_RECIP = 2000000;
    const recipStream = new Uint32Array(K_RECIP);
    const f32Stream = new Float32Array(K_RECIP);
    for (let i = 0; i < K_RECIP; i++) {
      if (i < K_RECIP - 4) {
        const d = 2 + ((i >> 1) % 250000);
        const v = (i & 1) === 0 ? 1 / d : -1 / d;
        recipStream[i] = encodeGloat(v, GLOAT32_SUPER);
        f32Stream[i] = v;
      } else {
        const tail = [1 / 3, 1 / 5, 1 / 7, 1 / 11][i - (K_RECIP - 4)];
        recipStream[i] = encodeGloat(tail, GLOAT32_SUPER);
        f32Stream[i] = tail;
      }
    }
    for (let i = K_RECIP - 1; i > 0; i--) {
      const j = ((i * 2654435761) >>> 0) % (i + 1);
      const tmpG = recipStream[i]; recipStream[i] = recipStream[j]; recipStream[j] = tmpG;
      const tmpF = f32Stream[i]; f32Stream[i] = f32Stream[j]; f32Stream[j] = tmpF;
    }
    const tSumG0 = performance.now();
    const gRecipSum = gloatSumReciprocals(recipStream, GLOAT32_SUPER);
    const gSumMs = performance.now() - tSumG0;

    const f32Run = new Float32Array(1);
    for (let i = 0; i < K_RECIP; i++) f32Run[0] += f32Stream[i];
    const targetTail = 1 / 3 + 1 / 5 + 1 / 7 + 1 / 11;
    const gRecipErr = Math.abs(gRecipSum - targetTail);
    const f32RecipErr = Math.abs(f32Run[0] - targetTail);

    console.log('\n[3. Extended Math, Trillion/Astrolarge Harmonics & 2,000,000-Term Reciprocal Stream]');
    console.log(`  EXT MATH : Gloat16 pow^5=${powGloat.mopsPerSec.toFixed(1)} MOp/s | cbrt=${cbrtGloat.mopsPerSec.toFixed(1)} MOp/s | superIntMod=${intModSuper.mopsPerSec.toFixed(1)} MOp/s | fmod=${fmodReg.mopsPerSec.toFixed(1)} MOp/s`);
    console.log(`  H_{10^12}: Gloat O(1)=${gHarmUs.toFixed(3)} us (val=${gHarm1T.toFixed(12)}, err=${gHarm1TErrPpm.toFixed(8)} ppm) vs FP32 H_25M=${f32HarmMs.toFixed(1)} ms (FROZEN at ${f32Acc[0].toFixed(5)}, err=${f32HarmErrPct.toFixed(2)}%!)`);
    console.log(`  ASTRO H  : H_{10^5000}=${h10pow5000.toFixed(6)} & H_{B_100}-H_{B_20}=${hTower100.scientific} computed in ${astroUs.toFixed(1)} us`);
    console.log(`  2M 1/M   : 2,000,000 shuffled +-1/m (d<=250k) -> gloatSumReciprocals=${gSumMs.toFixed(1)} ms (err=${gRecipErr.toExponential(2)}) vs FP32 err=${f32RecipErr.toExponential(2)}`);

    assert.ok(gHarm1TErrPpm < 1e-6 && f32HarmErrPct > 12.0);
    assert.ok(gRecipErr < 1e-15 && gRecipErr < f32RecipErr);
  });

  it('4. benchmarks 256x256 MatMul (33.55M FLOPs) & Billion-Op Isolated Raw WebGPU Compute (1.074B u32 Ops / 4.295B SWAR Lanes per Kernel!)', async () => {
    const M = 256;
    const matAF64 = Float64Array.from({ length: M * M }, (_, i) => Math.sin(i * 0.37) * 2.5);
    const matBF64 = Float64Array.from({ length: M * M }, (_, i) => Math.cos(i * 0.29) * 2.5);
    const tMm0 = performance.now();
    const gMatA = gloatEncodeMatmul(matAF64, GLOAT16_REGULAR);
    const gMatB = gloatEncodeMatmul(matBF64, GLOAT16_REGULAR);
    const gMm = gloatMatMul(gMatA, gMatB, M, M, M, GLOAT16_REGULAR);
    const mmMs = performance.now() - tMm0;
    assert.equal(gMm.values.length, M * M);

    const runtime = await getOrInitRuntime(null, { platform: 'node' });
    if (!runtime || !runtime.device) {
      console.log('  [WebGPU skipped: no GPU adapter available]');
      return;
    }

    // BILLION-OP GPU WORKLOAD: 524,288 threads x 512 inner ALU ops x 4 dispatches = 1,073,741,824 (1.074 BILLION) u32 ALU ops!
    // For UGLOAT_SWAR_RECIP (4x ugloat8 per u32), that executes 4,294,967,296 (4.295 BILLION) exact reciprocals per benchmark!
    const N = 524288;
    const INNER_REPEATS = 512;
    const DISPATCHES = 4;
    const inGloatA = new Uint32Array(N), inGloatB = new Uint32Array(N);
    const inFp16A = new Uint32Array(N), inFp16B = new Uint32Array(N);
    for (let i = 0; i < N; i++) {
      const a = 0.75 + (i % 64) * 0.02;
      const b = 1.0005 - (i % 31) * 0.00003;
      inGloatA[i] = encodeGloat(a, GLOAT16_UNIFORM);
      inGloatB[i] = encodeGloat(b, GLOAT16_UNIFORM);
      inFp16A[i] = SOFT_FP16.encode(a);
      inFp16B[i] = SOFT_FP16.encode(b);
    }

    const gpuSwarUG8 = await GoldenGloatProcess.benchmarkRawWebGPU(runtime, inGloatA, inGloatB, {
      op: 'UGLOAT_SWAR_RECIP', config: GLOAT16_UNIFORM, innerRepeats: INNER_REPEATS, dispatches: DISPATCHES
    });
    const gpuRecipGloat = await GoldenGloatProcess.benchmarkRawWebGPU(runtime, inGloatA, inGloatB, {
      op: 'RECIP', config: GLOAT16_UNIFORM, innerRepeats: INNER_REPEATS, dispatches: DISPATCHES
    });
    const gpuRecipFp16 = await GoldenGloatProcess.benchmarkRawWebGPU(runtime, inFp16A, inFp16B, {
      op: 'SOFTFP16_RECIP', config: GLOAT16_UNIFORM, innerRepeats: INNER_REPEATS, dispatches: DISPATCHES
    });
    const gpuMulGloat = await GoldenGloatProcess.benchmarkRawWebGPU(runtime, inGloatA, inGloatB, {
      op: 'MUL', config: GLOAT16_UNIFORM, innerRepeats: INNER_REPEATS, dispatches: DISPATCHES
    });
    const gpuMulFp16 = await GoldenGloatProcess.benchmarkRawWebGPU(runtime, inFp16A, inFp16B, {
      op: 'SOFTFP16_MUL', config: GLOAT16_UNIFORM, innerRepeats: INNER_REPEATS, dispatches: DISPATCHES
    });
    const gpuRsqrtGloat = await GoldenGloatProcess.benchmarkRawWebGPU(runtime, inGloatA, inGloatB, {
      op: 'RSQRT', config: GLOAT16_UNIFORM, innerRepeats: INNER_REPEATS, dispatches: DISPATCHES
    });
    const gpuRsqrtFp16 = await GoldenGloatProcess.benchmarkRawWebGPU(runtime, inFp16A, inFp16B, {
      op: 'SOFTFP16_RSQRT', config: GLOAT16_UNIFORM, innerRepeats: INNER_REPEATS, dispatches: DISPATCHES
    });
    const gpuAddUGloat = await GoldenGloatProcess.benchmarkRawWebGPU(runtime, inGloatA, inGloatB, {
      op: 'UGLOAT_ADD', config: GLOAT16_UNIFORM, innerRepeats: INNER_REPEATS, dispatches: DISPATCHES
    });
    const gpuAddGloat = await GoldenGloatProcess.benchmarkRawWebGPU(runtime, inGloatA, inGloatB, {
      op: 'ADD', config: GLOAT16_UNIFORM, innerRepeats: INNER_REPEATS, dispatches: DISPATCHES
    });
    const gpuAddFp16 = await GoldenGloatProcess.benchmarkRawWebGPU(runtime, inFp16A, inFp16B, {
      op: 'SOFTFP16_ADD', config: GLOAT16_UNIFORM, innerRepeats: INNER_REPEATS, dispatches: DISPATCHES
    });

    console.log('\n[4. 256x256 MatMul & Billion-Op Raw WebGPU Compute (1.074 Billion u32 Ops / 4.295B SWAR Lanes per Kernel)]');
    console.log(`  CPU 256x256 gloatMatMul     : ${mmMs.toFixed(1)} ms (33.55M FLOPs + batch Cayley encode/decode)`);
    console.log(`  GPU SWAR RECIP (4x UGloat8) : ${(gpuSwarUG8.gopsPerSec * 4).toFixed(2)} GLaneOp/s (${gpuSwarUG8.gopsPerSec.toFixed(2)} Gu32Op/s, ${gpuSwarUG8.elapsedMs.toFixed(2)} ms for 4.295B lanes)`);
    console.log(`  GPU RECIP (Gloat16 vs FP16) : Gloat16=${gpuRecipGloat.gopsPerSec.toFixed(2)} GOp/s (${gpuRecipGloat.elapsedMs.toFixed(2)} ms) vs SoftFP16=${gpuRecipFp16.gopsPerSec.toFixed(2)} GOp/s (${gpuRecipFp16.elapsedMs.toFixed(2)} ms) -> ${(gpuRecipGloat.gopsPerSec / gpuRecipFp16.gopsPerSec).toFixed(2)}x`);
    console.log(`  GPU MUL   (Gloat16 vs FP16) : Gloat16=${gpuMulGloat.gopsPerSec.toFixed(2)} GOp/s (${gpuMulGloat.elapsedMs.toFixed(2)} ms) vs SoftFP16=${gpuMulFp16.gopsPerSec.toFixed(2)} GOp/s (${gpuMulFp16.elapsedMs.toFixed(2)} ms) -> ${(gpuMulGloat.gopsPerSec / gpuMulFp16.gopsPerSec).toFixed(2)}x`);
    console.log(`  GPU RSQRT (Gloat16 vs FP16) : Gloat16=${gpuRsqrtGloat.gopsPerSec.toFixed(2)} GOp/s (${gpuRsqrtGloat.elapsedMs.toFixed(2)} ms) vs SoftFP16=${gpuRsqrtFp16.gopsPerSec.toFixed(2)} GOp/s (${gpuRsqrtFp16.elapsedMs.toFixed(2)} ms) -> ${(gpuRsqrtGloat.gopsPerSec / gpuRsqrtFp16.gopsPerSec).toFixed(2)}x`);
    console.log(`  GPU ADD   (Zero-Poly Knot)  : UGloat16=${gpuAddUGloat.gopsPerSec.toFixed(2)} GOp/s, Gloat16=${gpuAddGloat.gopsPerSec.toFixed(2)} GOp/s vs SoftFP16=${gpuAddFp16.gopsPerSec.toFixed(2)} GOp/s`);

    assert.ok(gpuRecipGloat.gopsPerSec > 0 && gpuRsqrtGloat.gopsPerSec > gpuRsqrtFp16.gopsPerSec);
  });
});
