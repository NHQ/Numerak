import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash as nodeCreateHash } from 'node:crypto';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '../..');

/**
 * Recursively collects the static ESM import closure starting from `entryRelPath`
 * (ignoring dynamic `import(...)` expressions) and summarizes file counts, byte footprint,
 * and external `node:*` specifiers.
 */
function traceStaticImportGraph(entryRelPath) {
  const visited = new Set();
  const externalSpecs = new Set();
  let totalBytes = 0;

  const importRegex = /(?:^|\n)\s*(?:import|export)\s+(?:[^'"]*?\s+from\s+)?['"]([^'"]+)['"]/g;

  function walk(absFile) {
    const norm = path.normalize(absFile);
    if (visited.has(norm)) return;
    visited.add(norm);
    const src = fs.readFileSync(norm, 'utf8');
    totalBytes += Buffer.byteLength(src, 'utf8');

    // Strip block comments and single-line comments before matching static imports
    const stripped = src
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/^\s*\/\/.*$/gm, '');

    let m;
    importRegex.lastIndex = 0;
    while ((m = importRegex.exec(stripped)) !== null) {
      const spec = m[1];
      if (spec.startsWith('.')) {
        const resolved = path.resolve(path.dirname(norm), spec);
        walk(resolved);
      } else {
        externalSpecs.add(spec);
      }
    }
  }

  walk(path.resolve(ROOT_DIR, entryRelPath));
  const relFiles = Array.from(visited)
    .map((f) => path.relative(ROOT_DIR, f).replace(/\\/g, '/'))
    .sort();
  return {
    entry: entryRelPath,
    fileCount: relFiles.length,
    totalBytes,
    totalKB: Number((totalBytes / 1024).toFixed(1)),
    files: relFiles,
    externalSpecs: Array.from(externalSpecs).sort()
  };
}

function assertU32Equal(actual, expected, label) {
  assert.equal(actual.length, expected.length, `${label}: length mismatch (${actual.length} vs ${expected.length})`);
  for (let i = 0; i < actual.length; i++) {
    if ((actual[i] >>> 0) !== (expected[i] >>> 0)) {
      assert.fail(`${label}: limb mismatch at word ${i}: got ${actual[i] >>> 0}, expected ${expected[i] >>> 0}`);
    }
  }
}

test('Modular Distributions: Static Import Isolation, Footprint Audit & Subpath Exports', async () => {
  const fullGraph = traceStaticImportGraph('numerak.js');
  const coreHybrid = traceStaticImportGraph('distributions/core-math.js');
  const coreJs = traceStaticImportGraph('distributions/core-math.cpu.js');
  const coreGpu = traceStaticImportGraph('distributions/core-math.webgpu.js');
  const numTheory = traceStaticImportGraph('distributions/number-theory.js');
  const numTheoryJs = traceStaticImportGraph('distributions/number-theory.cpu.js');
  const cryptoBoot = traceStaticImportGraph('distributions/crypto-bootstrap.js');
  const cryptoBootJs = traceStaticImportGraph('distributions/crypto-bootstrap.cpu.js');
  const cryptoMinJs = traceStaticImportGraph('distributions/crypto-minimal.cpu.js');
  const cryptoMinGpu = traceStaticImportGraph('distributions/crypto-minimal.webgpu.js');
  const cryptoHe = traceStaticImportGraph('distributions/crypto-he.js');
  const cryptoHeJs = traceStaticImportGraph('distributions/crypto-he.cpu.js');
  const fheMinJs = traceStaticImportGraph('distributions/fhe-minimal.cpu.js');
  const fheMinGpu = traceStaticImportGraph('distributions/fhe-minimal.webgpu.js');
  const qcsp = traceStaticImportGraph('distributions/qcsp.js');
  const smt = traceStaticImportGraph('distributions/smt.js');
  const smtJs = traceStaticImportGraph('distributions/smt.cpu.js');
  const ghil = traceStaticImportGraph('distributions/ghil.js');
  const astBridges = traceStaticImportGraph('distributions/ast-bridges.js');

  console.log(
    `  [Footprint Audit] full=${fullGraph.fileCount} files (${fullGraph.totalKB} KB) | ` +
    `core-math/js=${coreJs.fileCount} files (${coreJs.totalKB} KB) | ` +
    `core-math/webgpu=${coreGpu.fileCount} files (${coreGpu.totalKB} KB) | ` +
    `crypto-minimal/js=${cryptoMinJs.fileCount} file (${cryptoMinJs.totalKB} KB) | ` +
    `fhe-minimal/js=${fheMinJs.fileCount} files (${fheMinJs.totalKB} KB) | ` +
    `number-theory=${numTheory.fileCount} files (${numTheory.totalKB} KB) | ` +
    `crypto-bootstrap=${cryptoBoot.fileCount} files (${cryptoBoot.totalKB} KB) | ` +
    `crypto-he=${cryptoHe.fileCount} files (${cryptoHe.totalKB} KB) | ` +
    `qcsp=${qcsp.fileCount} files (${qcsp.totalKB} KB) | ` +
    `smt=${smt.fileCount} files (${smt.totalKB} KB) | ` +
    `ghil=${ghil.fileCount} files (${ghil.totalKB} KB) | ` +
    `ast-bridges=${astBridges.fileCount} files (${astBridges.totalKB} KB)`
  );

  assert.equal(cryptoMinJs.fileCount, 2, 'crypto-minimal.cpu.js + GoldenRandom.js only');
  assert.ok(cryptoMinJs.totalKB < 45, `crypto-minimal/js under 45 KB (got ${cryptoMinJs.totalKB} KB)`);
  assert.equal(fheMinJs.fileCount, 3, 'fhe-minimal.cpu.js + GoldenRandom.js + GoldenFHEMinimal.js only');
  assert.ok(fheMinJs.totalKB < 78, `fhe-minimal/js under 78 KB (got ${fheMinJs.totalKB} KB)`);

  // 1. Zero deep_learning/* leakage in core-math, number-theory, crypto-bootstrap, crypto-he, minimal bootstraps
  for (const g of [
    coreHybrid, coreJs, coreGpu, numTheory, numTheoryJs,
    cryptoBoot, cryptoBootJs, cryptoMinJs, cryptoMinGpu,
    cryptoHe, cryptoHeJs, fheMinJs, fheMinGpu
  ]) {
    const dlFiles = g.files.filter((f) => f.startsWith('deep_learning/'));
    assert.deepEqual(dlFiles, [], `${g.entry} must load zero deep_learning/* files`);
    const nodeBuiltins = g.externalSpecs.filter((s) => s.startsWith('node:'));
    assert.deepEqual(nodeBuiltins, [], `${g.entry} must have zero static node:* imports`);
  }

  // 2. Zero crypto/* leakage in core-math & number-theory
  for (const g of [coreHybrid, coreJs, coreGpu, numTheory, numTheoryJs]) {
    const cryptoFiles = g.files.filter((f) => f.startsWith('crypto/'));
    assert.deepEqual(cryptoFiles, [], `${g.entry} must load zero crypto/* files`);
  }

  // 3. core-math/js must not pull the 201 KB WGSL bundle statically
  assert.equal(coreJs.files.includes('engine/wgsl_bundle.js'), false, 'core-math/js must not include wgsl_bundle.js');
  assert.equal(coreGpu.files.includes('engine/wgsl_bundle.js'), true, 'core-math/webgpu must pre-bundle wgsl_bundle.js');

  // 4. crypto-bootstrap must exclude all Homomorphic Encryption files
  for (const g of [cryptoBoot, cryptoBootJs]) {
    const heFiles = g.files.filter((f) =>
      f.includes('GoldenHomomorphicArithmetic') ||
      f.includes('GoldenSymbolicShiftHE') ||
      f.includes('GoldenHE128') ||
      f.includes('GoldenFHEPipeline')
    );
    assert.deepEqual(heFiles, [], `${g.entry} must exclude all HE/FHE engines`);
  }

  // 5. crypto-he must exclude KEMs and Transport Channel
  for (const g of [cryptoHe, cryptoHeJs]) {
    const kemFiles = g.files.filter((f) =>
      f.includes('GoldenRingLWEAndCommitments') ||
      f.includes('GoldenIntegerLadderKEM') ||
      f.includes('GoldenTransportChannel')
    );
    assert.deepEqual(kemFiles, [], `${g.entry} must exclude KEMs and Transport Channel`);
  }

  // 6. qcsp and smt must exclude Transformer/Vision/Go neural weights and static node:* imports
  const neuralFiles = qcsp.files.filter((f) =>
    f.includes('GoldenBoltzmann') ||
    f.includes('GoldenPisanoTransformerSSM') ||
    f.includes('GoldenCausalTransformer') ||
    f.includes('GoldenBidirectionalTransformer') ||
    f.includes('GoldenIdealFormVision') ||
    f.includes('GoTiledQCSPWebGPU')
  );
  assert.deepEqual(neuralFiles, [], 'qcsp must exclude neural network architectures');
  assert.deepEqual(qcsp.externalSpecs.filter((s) => s.startsWith('node:')), [], 'qcsp must have zero static node:* imports');

  for (const g of [smt, smtJs]) {
    const smtHeavyNeural = g.files.filter((f) =>
      f.includes('GoldenPisanoTransformerSSM') ||
      f.includes('GoldenCausalTransformer') ||
      f.includes('GoldenBidirectionalTransformer') ||
      f.includes('GoldenIdealFormVision') ||
      f.includes('GoTiledQCSPWebGPU')
    );
    assert.deepEqual(smtHeavyNeural, [], `${g.entry} must exclude Transformer/Vision/Go neural weights`);
    assert.deepEqual(g.externalSpecs.filter((s) => s.startsWith('node:')), [], `${g.entry} must have zero static node:* imports`);
  }

  assert.deepEqual(
    ghil.files.filter((f) => f.includes('GoldenIdealFormVision') || f.includes('GoTiledQCSPWebGPU')),
    [],
    'ghil must exclude Go and Vision engines'
  );
  assert.deepEqual(ghil.externalSpecs.filter((s) => s.startsWith('node:')), [], 'ghil must have zero static node:* imports');

  // 7. Dynamic import smoke check of every distribution module
  const mods = await Promise.all([
    import('../../distributions/core-math.js'),
    import('../../distributions/core-math.cpu.js'),
    import('../../distributions/core-math.webgpu.js'),
    import('../../distributions/number-theory.js'),
    import('../../distributions/number-theory.cpu.js'),
    import('../../distributions/crypto-bootstrap.js'),
    import('../../distributions/crypto-bootstrap.cpu.js'),
    import('../../distributions/crypto-he.js'),
    import('../../distributions/crypto-he.cpu.js'),
    import('../../distributions/qcsp.js'),
    import('../../distributions/qcsp.cpu.js'),
    import('../../distributions/smt.js'),
    import('../../distributions/smt.cpu.js'),
    import('../../distributions/ghil.js'),
    import('../../distributions/ast-bridges.js')
  ]);
  for (const mod of mods) {
    assert.ok(mod.DISTRIBUTION_META && typeof mod.DISTRIBUTION_META.tier === 'string');
  }
});

test('GoldenRandom: Sponge-Whitened OS CSPRNG, Large Chunking, Deterministic KATs & Forward-Secret Ratcheting', async () => {
  const {
    goldenRandomBytes,
    GoldenCSPRNG,
    fillOsEntropyBytes,
    ctEqualBytes
  } = await import('../../crypto/GoldenRandom.js');

  // 1. Live sponge-whitened OS draws must be distinct and statistically balanced
  const r1 = goldenRandomBytes(64);
  const r2 = goldenRandomBytes(64);
  assert.equal(r1.length, 64);
  assert.equal(ctEqualBytes(r1, r2), false, 'Independent OS-seeded draws must differ');

  const sample = goldenRandomBytes(4096);
  let ones = 0;
  for (let i = 0; i < sample.length; i++) {
    let v = sample[i];
    while (v) {
      ones += v & 1;
      v >>>= 1;
    }
  }
  const bitRatio = ones / (sample.length * 8);
  assert.ok(bitRatio > 0.46 && bitRatio < 0.54, `Expected ~0.50 bit density, got ${bitRatio.toFixed(4)}`);

  // 2. Multi-chunk (> 65,536 B Web Crypto ceiling) OS entropy draw
  const bigRaw = fillOsEntropyBytes(new Uint8Array(100000));
  assert.equal(bigRaw.length, 100000);
  let nonZeroTail = 0;
  for (let i = 99900; i < 100000; i++) if (bigRaw[i] !== 0) nonZeroTail++;
  assert.ok(nonZeroTail > 80, 'Chunked fillOsEntropyBytes must populate past 65,536-byte boundary');

  // 3. Explicit opt-in deterministicSeed reproducibility & domain separation
  const katA1 = goldenRandomBytes(48, { deterministicSeed: 1597n, domain: 'kat-domain-a' });
  const katA2 = goldenRandomBytes(48, { deterministicSeed: 1597n, domain: 'kat-domain-a' });
  const katB = goldenRandomBytes(48, { deterministicSeed: 1597n, domain: 'kat-domain-b' });
  assert.equal(ctEqualBytes(katA1, katA2), true, 'Deterministic KAT draws must match identically');
  assert.equal(ctEqualBytes(katA1, katB), false, 'Different domains must produce distinct streams');

  // 4. Forward-secret ratcheting GoldenCSPRNG
  const rng1 = new GoldenCSPRNG({ deterministicSeed: 'numerak-seed-v1' });
  const rng2 = new GoldenCSPRNG({ deterministicSeed: 'numerak-seed-v1' });
  const keySnapshotBefore = rng1._stateKey.slice();
  const s1 = rng1.nextBytes(80);
  const s2 = rng2.nextBytes(80);
  assert.equal(ctEqualBytes(s1, s2), true);
  assert.equal(ctEqualBytes(keySnapshotBefore, rng1._stateKey), false, 'State key must ratchet after draw');
  for (let i = 0; i < 64; i++) {
    const m = rng1.nextMod(89);
    assert.ok(m >= 0 && m < 89);
  }
  rng1.reseed('extra-domain-entropy');
  assert.equal(rng1.epoch, 1n);
});

test('Core-Math Parity: core-math/js (CpuGraphInterpreter) == WebGPU Megakernel (0-ULP Bit-Exact)', async () => {
  const coreGpu = await import('../../distributions/core-math.js');
  const coreCpu = await import('../../distributions/core-math.cpu.js');

  const gpuRuntime = await coreGpu.getOrInitRuntime();
  const cpuRuntime = coreCpu.createJsRuntime();
  assert.ok(gpuRuntime.device, 'Expected live WebGPU device for GPU-vs-CPU parity verification');
  assert.equal(cpuRuntime.device, null);

  // 1. Integer MWN + VM Control-Flow Loop + Square Identity S + Divide + Min/Max/MSB/LSB
  const buildIntGraph = () => {
    const g = new coreGpu.NumerakGraph({ limbCount: 8, fpBits: 128 });
    const a = g.input('a');
    const b = g.input('b');
    const sum = g.add(a, b);
    const sq = g.square(sum);
    const quot = g.div(sq, b);
    const sub = g.sub(quot, a);
    const mx = g.max(sub, b);
    const msb = g.msb(mx);
    const out = g.add(mx, msb);
    return { g, out };
  };

  const inA = new Uint32Array([0x89abcdef, 0x01234567, 0x00001597, 0, 0, 0, 0, 0]);
  const inB = new Uint32Array([0x00010946, 0x00000005, 0, 0, 0, 0, 0, 0]);

  const { g: gIntGpu, out: outIntGpu } = buildIntGraph();
  const { g: gIntCpu, out: outIntCpu } = buildIntGraph();
  const resIntGpu = await coreGpu.Numerak.compute(gpuRuntime, gIntGpu, { a: inA, b: inB }, 1, outIntGpu);
  const resIntCpu = await coreCpu.Numerak.compute(cpuRuntime, gIntCpu, { a: inA, b: inB }, 1, outIntCpu);
  assert.equal(resIntCpu.backend, 'cpu');
  assertU32Equal(resIntCpu[0].results, resIntGpu[0].results, 'Integer MWN Megakernel parity');

  // 2. Fixed-Point MWN (fpMultiply, fpDivide, fpSquare, fpExp2, fpLog2, fpRound, fpFloor, fpCeil)
  const fpShift = 128n;
  const toFpBig = (num) => BigInt(Math.round(num * 1024)) * (1n << (fpShift - 10n));
  const ln2FpBig = (6931471805599453n * (1n << fpShift)) / 10000000000000000n;
  const invLn2FpBig = (14426950408889634n * (1n << fpShift)) / 10000000000000000n;

  const buildFpGraph = () => {
    const g = new coreGpu.NumerakGraph({ limbCount: 8, fpBits: 128, autoScalePrecision: false });
    const x = g.registerConstant(toFpBig(2.75));
    const y = g.registerConstant(toFpBig(1.625));
    const ln2 = g.registerConstant(ln2FpBig);
    const invLn2 = g.registerConstant(invLn2FpBig);
    const prod = g.fpMultiply(x, y);      // 4.46875
    const divv = g.fpDivide(prod, y);     // 2.75
    const e2 = g.fpExp2(y, ln2);          // 2^1.625 via EXP2_LUT
    const l2 = g.fpLog2(e2, invLn2);      // repeated-squaring log2 -> ~1.625
    const sq = g.fpSquare(divv);          // 7.5625
    const fl = g.fpFloor(sq);             // 7.0
    const cl = g.fpCeil(l2);              // 2.0
    const rd = g.fpRound(e2);             // round(3.0844) = 3.0
    const acc1 = g.add(e2, l2);
    const acc2 = g.add(fl, cl);
    const acc3 = g.add(acc2, rd);
    const out = g.add(acc1, acc3);
    return { g, out };
  };

  const { g: gFpGpu, out: outFpGpu } = buildFpGraph();
  const { g: gFpCpu, out: outFpCpu } = buildFpGraph();
  const resFpGpu = await coreGpu.Numerak.compute(gpuRuntime, gFpGpu, {}, 1, outFpGpu);
  const resFpCpu = await coreCpu.Numerak.compute(cpuRuntime, gFpCpu, {}, 1, outFpCpu);
  assertU32Equal(resFpCpu[0].results, resFpGpu[0].results, 'Fixed-Point MWN (incl. exp2 & log2) 0-ULP parity');

  // 3. Fixed-Point Matrix Mul + Transpose + MatrixAddScalar parity
  const buildMatGraph = () => {
    const g = new coreGpu.NumerakGraph({ limbCount: 8, fpBits: 128, autoScalePrecision: false });
    const mA = g.tensor([1.5, 2.25, 0.5, 3.0, 0.75, 1.25].map(toFpBig)); // 2x3
    const mB = g.tensor([2.0, 1.0, 0.5, 1.5, 3.25, 0.25].map(toFpBig));  // 3x2
    const s = g.registerConstant(toFpBig(0.125));
    const mm = g.matMul(mA, mB, 2, 3, 2);                                 // 2x2
    const tr = g.transpose(mm, 2, 2);
    const out = g.matrixAddScalar(tr, s, 4);
    return { g, out };
  };

  const { g: gMatGpu, out: outMatGpu } = buildMatGraph();
  const { g: gMatCpu, out: outMatCpu } = buildMatGraph();
  const resMatGpu = await coreGpu.Numerak.compute(gpuRuntime, gMatGpu, {}, 1, outMatGpu);
  const resMatCpu = await coreCpu.Numerak.compute(cpuRuntime, gMatCpu, {}, 1, outMatCpu);
  assertU32Equal(resMatCpu[0].results, resMatGpu[0].results, 'Fixed-Point Matrix Mul/Transpose/AddScalar 0-ULP parity');

  // 4. High-Level NumerakMathAPI Parity (JS-only API vs WebGPU API) including Golden Multiply/Divide & Pisano Mod
  const apiGpu = new coreGpu.NumerakMathAPI(gpuRuntime);
  const apiCpu = coreCpu.createCoreMathJsAPI();

  const fibValGpu = await apiGpu.int(144n).add(89n).mul(233n).toBigInt();
  const fibValCpu = await apiCpu.int(144n).add(89n).mul(233n).toBigInt();
  assert.equal(fibValCpu, 233n * 233n);
  assert.equal(fibValCpu, fibValGpu);

  const gMulGpu = await apiGpu.mwnGoldenMultiply(55n, 18n).materialize().toBigInt();
  const gMulCpu = await apiCpu.mwnGoldenMultiply(55n, 18n).materialize().toBigInt();
  assert.equal(gMulCpu, gMulGpu, 'Golden/Lucas Butterfly Multiply parity');

  const gDivGpu = await apiGpu.mwnGoldenDivide(990n, 18n).toBigInt();
  const gDivCpu = await apiCpu.mwnGoldenDivide(990n, 18n).toBigInt();
  assert.equal(gDivCpu, 55n);
  assert.equal(gDivCpu, gDivGpu, 'Golden/Lucas Shift Divide parity');

  const pisGpu = await apiGpu.mwnPisanoMod(25n, 8).materialize().toBigInt();
  const pisCpu = await apiCpu.mwnPisanoMod(25n, 8).materialize().toBigInt();
  assert.equal(pisCpu, pisGpu, 'Pisano Reflection Mod parity');

  // 5. VM Control-Flow Iterative Loop + Persistent Stream Parity on NumerakEngineV2
  const engGpu = new coreGpu.NumerakEngineV2(gpuRuntime, { limbCount: 4, fpBits: 64 });
  const engCpu = new coreCpu.NumerakEngineV2(cpuRuntime, { limbCount: 4, fpBits: 64 });
  const loopNodes = [
    { id: 'init', op: 'OP_LOOP_INIT', reg: 0, count: 5 },
    { id: 'body', process: 'MWNAddProcess', inputs: ['acc', 'step'], outputs: 'acc' },
    { id: 'back', op: 'OP_LOOP_DEC_JNZ', reg: 0, target: 'body' },
    { id: 'ticks', op: 'OP_STORE_TICKS', out: 'tick_out' },
    { id: 'fin', process: 'MWNAddProcess', inputs: ['acc', 'tick_out'], outputs: 'out_val' }
  ];
  const loopInputs = {
    acc: new Uint32Array([10, 0, 0, 0]),
    step: new Uint32Array([7, 0, 0, 0])
  };
  const runEngine = (eng, nodes, inp) =>
    new Promise((resolve, reject) => {
      const jid = eng.exec(nodes, inp, 'out_val', 1, true);
      eng.on(jid, (err, res) => (err ? reject(err) : resolve(res)));
    });
  const loopResGpu = await runEngine(engGpu, loopNodes, loopInputs);
  const loopResCpu = await runEngine(engCpu, loopNodes, loopInputs);
  assertU32Equal(loopResCpu[0].results, loopResGpu[0].results, 'VM Control-Flow OP_LOOP_DEC_JNZ + OP_STORE_TICKS parity');

  // 6. GoldenGloatProcess Megakernel GPU == CPU Interpreter Parity
  const gloatCfg = coreGpu.createGloatConfig({ width: 16, pBits: 2, mode: 'uniform_glog' });
  const packedCfg = coreGpu.packGloatGpuConfig(gloatCfg);
  const gloatA = new Uint32Array([
    coreGpu.encodeGloat(1.61803398875, gloatCfg),
    coreGpu.encodeGloat(3.25, gloatCfg),
    coreGpu.encodeGloat(0.75, gloatCfg),
    coreGpu.encodeGloat(12.5, gloatCfg)
  ]);
  const gloatB = new Uint32Array([
    coreGpu.encodeGloat(2.0, gloatCfg),
    coreGpu.encodeGloat(1.25, gloatCfg),
    coreGpu.encodeGloat(4.5, gloatCfg),
    coreGpu.encodeGloat(0.5, gloatCfg)
  ]);
  const gloatNodes = [{
    id: 'g_add',
    process: 'GoldenGloatProcess',
    inputs: ['ga', 'gb'],
    outputs: 'gout',
    params: { elem_count: 4, op_code: coreGpu.GLOAT_GPU_OPCODES.ADD, packed_cfg: packedCfg }
  }];
  const gloatGpuRes = await new Promise((resolve, reject) => {
    const jid = engGpu.exec(gloatNodes, { ga: gloatA, gb: gloatB }, 'gout', 1, true);
    engGpu.on(jid, (err, r) => (err ? reject(err) : resolve(r)));
  });
  const gloatCpuRes = await new Promise((resolve, reject) => {
    const jid = engCpu.exec(gloatNodes, { ga: gloatA, gb: gloatB }, 'gout', 1, true);
    engCpu.on(jid, (err, r) => (err ? reject(err) : resolve(r)));
  });
  assertU32Equal(gloatCpuRes[0].results, gloatGpuRes[0].results, 'GoldenGloatProcess uniform_glog ADD parity');
});

test('Crypto Distributions & QCSP Distributions: Roundtrip + 100% Bit-Exact GPU==CPU Parity', async () => {
  const { getOrInitRuntime } = await import('../../runtime_init.js');
  const rt = await getOrInitRuntime();

  // 1. crypto-bootstrap/js + crypto-bootstrap WebGPU Stream Cipher parity
  const bootCpu = await import('../../distributions/crypto-bootstrap.cpu.js');
  const bootGpu = await import('../../distributions/crypto-bootstrap.js');

  const { publicKey: mlwePk, secretKey: mlweSk } = bootCpu.moduleLweKeygen('MLWE_768');
  const mlweBox = bootCpu.sealWithModuleLWE(mlwePk, 'pure-golden-mlwe-payload', { aad: 'ctx-1' });
  const mlweOpen = bootCpu.openWithModuleLWE(mlweSk, mlweBox, { aad: 'ctx-1' });
  assert.equal(new TextDecoder().decode(mlweOpen), 'pure-golden-mlwe-payload');

  const { publicKey: ilPk, secretKey: ilSk } = bootCpu.generateIntegerLadderKeyPair('FAST_DEV');
  const ilBox = bootCpu.sealIntegerLadder(ilPk, 'pure-golden-ladder-payload', { aad: 'ctx-2' });
  const ilOpen = bootCpu.openIntegerLadder(ilSk, ilBox, { aad: 'ctx-2' });
  assert.equal(new TextDecoder().decode(ilOpen), 'pure-golden-ladder-payload');

  const streamKey = bootCpu.goldenRandomBytes(32, { deterministicSeed: 89 });
  const streamNonce = bootCpu.goldenRandomBytes(12, { deterministicSeed: 144 });
  const streamPlain = bootCpu.goldenRandomBytes(4096, { deterministicSeed: 233 });
  const cpuCipher = bootCpu.goldenArx512XorStream(streamKey, streamNonce, 1, streamPlain);
  const gpuStream = new bootGpu.GoldenStreamCipherWebGPU(rt.device);
  const { output: gpuCipher } = await gpuStream.xorStreamGPU(streamKey, streamNonce, 1, streamPlain);
  assert.equal(bootCpu.ctEqualBytes(cpuCipher, gpuCipher), true, 'GoldenStreamCipherWebGPU == CPU parity');

  // 2. crypto-he/js + crypto-he WebGPU 4096-point 7-prime RNS NTT parity
  const heCpu = await import('../../distributions/crypto-he.cpu.js');
  const heGpu = await import('../../distributions/crypto-he.js');

  const he60Sk = heCpu.he60Keygen();
  const ctDirtyA = heCpu.heDirtyEncrypt(he60Sk, 3.5);
  const ctDirtyB = heCpu.heDirtyEncrypt(he60Sk, 2.25);
  const decDirty = heCpu.heDirtyDecrypt(he60Sk, heCpu.heDirtyAdd(ctDirtyA, ctDirtyB));
  assert.ok(Math.abs(decDirty - 5.75) < 0.05, `Expected ~5.75 from encrypted DirtyGloat add, got ${decDirty}`);

  const rnsGpu = new heGpu.GoldenRnsNttWebGPU(rt.device);
  const p0 = heCpu.RNS7_GOLDEN_PRIMES[0];
  const polyIn = new Uint32Array(4096);
  for (let i = 0; i < 4096; i++) polyIn[i] = (i * 1597 + 89) % p0;
  const cpuNtt = heCpu.he128NttForwardCPU(polyIn, 0);
  const packed7 = new Uint32Array(7 * 4096);
  for (let l = 0; l < 7; l++) {
    const pl = heCpu.RNS7_GOLDEN_PRIMES[l];
    for (let i = 0; i < 4096; i++) packed7[l * 4096 + i] = polyIn[i] % pl;
  }
  const { outFlat: gpuPackedOut } = await rnsGpu.nttBatchGPU(packed7, 1, 7, { isInverse: false });
  assertU32Equal(gpuPackedOut.subarray(0, 4096), cpuNtt, 'GoldenRnsNttWebGPU 4096-pt NTT == CPU parity');
  if (typeof rnsGpu.destroy === 'function') rnsGpu.destroy();

  // 3. qcsp/js + qcsp WebGPU DSL Bytecode VM & Isomorphic RFC 6234 SHA-256 Lingo Seal parity
  const qcspMod = await import('../../distributions/qcsp.js');
  const { sha256Hex } = await import('../../codec/GoldenGolay24.js');

  for (const probe of ['', 'abc', 'numerak-golden-solver-ir-v3:' + 'x'.repeat(200)]) {
    const expectedHex = nodeCreateHash('sha256').update(probe).digest('hex');
    assert.equal(sha256Hex(probe), expectedHex, 'Isomorphic sha256Hex must match RFC 6234 SHA-256');
  }

  const specSrc = `
    process ChiralParityCheck {
      axis x linear range(0, 7, 8)
      axis y linear range(0, 7, 8)
      let s = gexp(glog(x + 1) + glog(y + 1))
      invariant non_equal: x != y
      objective -(abs(s - 12))
    }
  `;
  const compiledSpec = qcspMod.parseGoldenProcessDSL(specSrc);
  const vmGpu = new qcspMod.GoldenDslBytecodeWebGPU(rt.device, compiledSpec);

  const batchAssignments = [
    new Int32Array([2, 3]),
    new Int32Array([3, 3]),
    new Int32Array([1, 5]),
    new Int32Array([7, 0])
  ];
  const cpuEval = vmGpu.evaluateCandidatesBatchCPU(batchAssignments);
  const gpuEval = await vmGpu.evaluateCandidatesBatchGPU(batchAssignments);
  assertU32Equal(gpuEval.rawWords, cpuEval.rawWords, 'QCSP Bytecode VM WebGPU == CPU 0-ULP rawWords parity');
  if (typeof vmGpu.destroy === 'function') vmGpu.destroy();

  const ir = qcspMod.createSolverIR({
    name: 'MiniXorSat',
    vars: [{ name: 'a', type: 'bool' }, { name: 'b', type: 'bool' }],
    constraints: [
      { kind: 'clause', lits: ['a', 'b'] },
      { kind: 'clause', lits: ['!a', '!b'] }
    ]
  });
  const irSolved = await qcspMod.solveGoldenIR(ir);
  assert.equal(irSolved.verdict, 'CONFIRMED');
  const sealed = qcspMod.sealResultToLingo(ir, irSolved);
  const verified = qcspMod.verifyLingoSeal(sealed.lingoText);
  assert.equal(verified.valid, true);
  assert.equal(verified.actual, nodeCreateHash('sha256').update(sealed.lingoText.slice(0, sealed.lingoText.lastIndexOf('\nΨCryptoSeal {'))).digest('hex'));
});

test('Downstream & Crypto Parity: GoldenAeadWebGPU, GoldenFHEPipeline, Number-Theory Semaev/secp256k1 & SMT Distributions', async () => {
  const { getOrInitRuntime } = await import('../../runtime_init.js');
  const rt = await getOrInitRuntime();

  // 1. crypto-bootstrap: GoldenAeadWebGPU 100% bit-exact (ciphertext, 28B Lucas-L313 tag) parity vs CPU
  const bootGpu = await import('../../distributions/crypto-bootstrap.js');
  const aeadKey = bootGpu.goldenRandomBytes(32, { deterministicSeed: 377 });
  const aeadNonce = bootGpu.goldenRandomBytes(12, { deterministicSeed: 610 });
  const aeadPlain = bootGpu.goldenRandomBytes(8237, { deterministicSeed: 987 });
  const aeadAad = new TextEncoder().encode('numerak-aead-gpu-parity-v1');
  const cpuAead = bootGpu.goldenAeadEncrypt(aeadKey, aeadNonce, aeadPlain, aeadAad);
  const gpuAeadEngine = new bootGpu.GoldenAeadWebGPU(rt.device);
  try {
    const gpuAead = await gpuAeadEngine.aeadEncryptGPU(aeadKey, aeadNonce, aeadPlain, aeadAad);
    assert.equal(bootGpu.ctEqualBytes(gpuAead.ciphertext, cpuAead.ciphertext), true, 'GoldenAeadWebGPU ciphertext == CPU');
    assert.equal(bootGpu.ctEqualBytes(gpuAead.tag, cpuAead.tag), true, 'GoldenAeadWebGPU 28B Lucas-L313 tag == CPU');
  } finally {
    gpuAeadEngine.destroy();
  }

  // 2. crypto-he: GoldenFHEPipeline GPU-VRAM keygen + 4096-lane SIMD poly circuit + Lucas-L313 receipt
  const heGpu = await import('../../distributions/crypto-he.js');
  const fhePipe = new heGpu.GoldenFHEPipeline(rt.device);
  try {
    await fhePipe.setup({ enableSimd128: true, enablePbsGloat: false, rotationSteps: [1] });
    const builder = new heGpu.GoldenFHECircuitBuilder('dist_fhe_poly');
    const xRef = builder.input('x');
    builder.output('y', builder.evalPoly(xRef, [7, 5, 3]));
    const plan = builder.compile();
    assert.equal(plan.kleeneStatus, heGpu.FHE_KLEENE3.SAFE);

    const xSlots = new Uint32Array(heGpu.HE128_RING_N);
    for (let i = 0; i < xSlots.length; i++) xSlots[i] = (i * 13 + 7) % 100;
    const encIn = fhePipe.encryptSimdInputs({ x: xSlots });
    const execRes = await fhePipe.executeCompiledSimd128(plan, encIn, { emitReceipt: true });
    const decOut = fhePipe.decryptSimdOutputs(execRes.outputs);
    for (let i = 0; i < 64; i++) {
      const expected = (3 * xSlots[i] * xSlots[i] + 5 * xSlots[i] + 7) % heGpu.HE128_SIMD_T;
      assert.equal(decOut.y[i], expected, `FHE SIMD poly slot ${i} parity`);
    }
    assert.equal(
      heGpu.verifyFheExecutionReceipt(fhePipe.receiptKey32, execRes.receipt, {
        circuitDigest32: plan.circuitDigest32,
        inputMap: encIn,
        outputMap: execRes.outputs
      }),
      true,
      'FHE Lucas-L313 execution receipt must verify'
    );
  } finally {
    await fhePipe.destroy();
  }

  // 3. number-theory/js: SECP256K1_PARAMS + Semaev S_3 polynomial identity
  const ntCpu = await import('../../distributions/number-theory.cpu.js');
  assert.equal(typeof ntCpu.SECP256K1_PARAMS.p, 'bigint');
  assert.equal(ntCpu.evalSemaevS3ModP(1n, 2n, 3n, 0n, 7n, 97n) >= 0n, true);
  assert.equal(typeof ntCpu.diagnoseOpsGapAtBitScale, 'function');

  // 4. smt: Compositional Tiled SMT Verilog verification + isomorphic SHA-256 / Lucas-L313 certificate
  const smtMod = await import('../../distributions/smt.js');
  const verilogRtl = `
    module SafeClamp4 (
      input [3:0] a,
      output [3:0] y
    );
      assign y = (a > 4'd10) ? 4'd10 : a;
      always @(*) begin
        assert(y <= 4'd10);
      end
    endmodule
  `;
  const smtRep = await smtMod.verifyVerilogOrYosysDesign(verilogRtl, {
    device: rt.device,
    mode: 'combinational'
  });
  assert.equal(smtRep.verdict, 'CONFIRMED');
  assert.equal(smtRep.status, 'UNSAT');
  assert.equal(smtMod.verifyLingoSeal(smtRep.certificate.lingoSeal.lingoText).valid, true);
});
