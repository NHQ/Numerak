/**
 * Bare-Minimal Crypto/FHE Bootstraps, Core CIOS/RNS7/Pooled-Readback Optimizations,
 * and Non-Redundant Crypto <-> Numerak Core Algebraic Cross-Verification Suite.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '../..');

function traceStaticFiles(relEntry) {
  const visited = new Set();
  const importRe = /(?:import|export)\s+(?:[^'"]*?\s+from\s+)?['"]([^'"]+)['"]/g;
  function walk(absFile) {
    const norm = path.normalize(absFile);
    if (visited.has(norm) || !fs.existsSync(norm)) return;
    visited.add(norm);
    const src = fs.readFileSync(norm, 'utf8');
    let m;
    importRe.lastIndex = 0;
    while ((m = importRe.exec(src)) !== null) {
      const spec = m[1];
      if (spec.startsWith('.')) {
        let target = path.resolve(path.dirname(norm), spec);
        if (!fs.existsSync(target) && fs.existsSync(`${target}.js`)) target = `${target}.js`;
        walk(target);
      }
    }
  }
  walk(path.resolve(REPO_ROOT, relEntry));
  const files = Array.from(visited)
    .filter((f) => path.normalize(f) !== path.resolve(REPO_ROOT, relEntry))
    .map((f) => path.relative(REPO_ROOT, f).replace(/\\/g, '/'))
    .sort();
  let bytes = 0;
  let hasWgslMarker = false;
  for (const f of files) {
    const txt = fs.readFileSync(path.resolve(REPO_ROOT, f), 'utf8');
    bytes += Buffer.byteLength(txt, 'utf8');
    if (txt.includes('@compute @workgroup_size')) hasWgslMarker = true;
  }
  return { files, fileCount: files.length, kb: Number((bytes / 1024).toFixed(1)), hasWgslMarker };
}

function assertU32Equal(a, b, label) {
  assert.equal(a.length, b.length, `${label}: length mismatch`);
  for (let i = 0; i < a.length; i++) {
    if ((a[i] >>> 0) !== (b[i] >>> 0)) {
      assert.fail(`${label}: mismatch at [${i}]: ${a[i] >>> 0} != ${b[i] >>> 0}`);
    }
  }
}

test('Bare-Minimal Crypto & FHE Bootstraps: Zero-WGSL Mobile JS Footprint & 0-ULP GPU==CPU Parity', async () => {
  const symJs = traceStaticFiles('distributions/crypto-minimal.cpu.js');
  const symGpu = traceStaticFiles('distributions/crypto-minimal.js');
  const fheJs = traceStaticFiles('distributions/fhe-minimal.cpu.js');
  const fheGpu = traceStaticFiles('distributions/fhe-minimal.js');

  console.log(
    `  [Bare-Minimal Bootstraps] crypto-minimal/js=${symJs.fileCount} file (${symJs.kb} KB, wgsl=${symJs.hasWgslMarker}) | ` +
    `crypto-minimal=${symGpu.fileCount} files (${symGpu.kb} KB) | ` +
    `fhe-minimal/js=${fheJs.fileCount} files (${fheJs.kb} KB, wgsl=${fheJs.hasWgslMarker}) | ` +
    `fhe-minimal=${fheGpu.fileCount} files (${fheGpu.kb} KB)`
  );

  assert.equal(symJs.fileCount, 1, 'crypto-minimal/js must pull only GoldenRandom.js');
  assert.equal(symJs.hasWgslMarker, false, 'crypto-minimal/js must embed zero WGSL shaders');
  assert.equal(fheJs.fileCount, 2, 'fhe-minimal/js must pull only GoldenRandom.js + GoldenFHEMinimal.js');
  assert.equal(fheJs.hasWgslMarker, false, 'fhe-minimal/js must embed zero WGSL shaders');

  const { getOrInitRuntime } = await import('../../runtime_init.js');
  const rt = await getOrInitRuntime();

  const fheCpuMod = await import('../../distributions/fhe-minimal.cpu.js');
  const fheGpuMod = await import('../../distributions/fhe-minimal.js');

  const keys = fheCpuMod.minFheKeygen();
  const gpuEngine = new fheGpuMod.GoldenFHEMinimalWebGPU(rt.device);
  try {
    // 1. 0-ULP 256-pt 5-prime NTT GPU==CPU parity
    const flat5 = new Uint32Array(5 * 256);
    for (let l = 0; l < 5; l++) {
      const p = fheCpuMod.MIN_FHE_PRIMES[l];
      for (let i = 0; i < 256; i++) flat5[l * 256 + i] = (i * 233 + l * 89 + 13) % p;
    }
    const gpuFwd = await gpuEngine.nttBatchGPU(flat5, 1, 5, { isInverse: false });
    for (let l = 0; l < 5; l++) {
      const cpuFwd = fheCpuMod.minFheNttForward(flat5.subarray(l * 256, (l + 1) * 256), l);
      assertU32Equal(gpuFwd.subarray(l * 256, (l + 1) * 256), cpuFwd, `minFhe fwd NTT prime ${l}`);
    }
    const gpuRound = await gpuEngine.nttBatchGPU(gpuFwd, 1, 5, { isInverse: true });
    assertU32Equal(gpuRound, flat5, 'minFhe inv(fwd(poly)) == poly 0-ULP');

    // 2. Public-key encryption (mobile pure-JS) -> Desktop WebGPU Homomorphic Calculator (add/sub/mul/evalPoly2) -> 0-ULP GPU==CPU ciphertext parity
    const ctX = fheCpuMod.minFheEncryptScalar(keys.publicKey, 42, { scale: 1 });
    const ctY = fheCpuMod.minFheEncryptScalar(keys.publicKey, -19, { scale: 1 });

    const cpuSum = fheCpuMod.minFheAdd(ctX, ctY);
    const gpuSum = await gpuEngine.addGPU(ctX, ctY);
    assertU32Equal(gpuSum.a[0], cpuSum.a[0], 'minFhe addGPU a[0] parity');
    assertU32Equal(gpuSum.b[1], cpuSum.b[1], 'minFhe addGPU b[1] parity');
    assert.equal(fheCpuMod.minFheDecryptScalar(keys.secretKey, gpuSum).value, 23);

    const cpuProd = fheCpuMod.minFheMul(ctX, ctY, keys.relinKey);
    const gpuProd = await gpuEngine.mulGPU(ctX, ctY, keys.relinKey);
    assertU32Equal(gpuProd.a[0], cpuProd.a[0], 'minFhe mulGPU a[0] 0-ULP parity');
    assertU32Equal(gpuProd.a[1], cpuProd.a[1], 'minFhe mulGPU a[1] 0-ULP parity');
    assertU32Equal(gpuProd.b[0], cpuProd.b[0], 'minFhe mulGPU b[0] 0-ULP parity');
    assertU32Equal(gpuProd.b[1], cpuProd.b[1], 'minFhe mulGPU b[1] 0-ULP parity');

    const decProd = fheCpuMod.minFheDecryptScalar(keys.secretKey, gpuProd);
    assert.equal(decProd.value, 42 * -19);
    assert.ok(decProd.noiseBudgetBits >= 10, `Expected >=10 bits noise margin after mul, got ${decProd.noiseBudgetBits}`);

    // Quadratic polynomial 3*x^2 - 5*x + 11 at x = 42 => 3*1764 - 210 + 11 = 5093
    const gpuPoly = await gpuEngine.evalPoly2GPU(ctX, [11, -5, 3], keys.relinKey);
    assert.equal(fheCpuMod.minFheDecryptScalar(keys.secretKey, gpuPoly).value, 5093);

    // Receipt + wire serialization roundtrip
    const wire = fheCpuMod.minFheSerializeCiphertext(gpuPoly);
    const unpacked = fheCpuMod.minFheDeserializeCiphertext(wire);
    assert.equal(fheCpuMod.minFheDecryptScalar(keys.secretKey, unpacked).value, 5093);
    const receipt = fheCpuMod.minFheCreateReceipt(keys.receiptKey32, 'evalPoly2(3x^2-5x+11)', [ctX], unpacked);
    assert.equal(fheCpuMod.minFheVerifyReceipt(keys.receiptKey32, receipt, [ctX], unpacked), true);

    // 3. FHE Bidirectional UTF-8 Chat + In-Transit Homomorphic Transform
    const msgCt = fheCpuMod.minFheEncryptText(keys.publicKey, 'Hello from Mobile Pure-JS FHE');
    const decMsg = fheCpuMod.minFheDecryptText(keys.secretKey, msgCt);
    assert.equal(decMsg.text, 'Hello from Mobile Pure-JS FHE');

    const shiftedCt = fheCpuMod.minFheHomomorphicShiftText(fheCpuMod.minFheEncryptText(keys.publicKey, 'ABC'), 1, 3);
    assert.equal(fheCpuMod.minFheDecryptText(keys.secretKey, shiftedCt).text, 'BCD');
  } finally {
    gpuEngine.destroy();
  }
});

test('Core Optimizations & Crypto <-> Numerak Core Algebraic Cross-Verification', async () => {
  const coreMod = await import('../../distributions/core-math.js');
  const symMod = await import('../../distributions/crypto-minimal.js');
  const heMod = await import('../../distributions/crypto-he.cpu.js');
  const ntMod = await import('../../distributions/number-theory.cpu.js');

  const gpuRt = await coreMod.getOrInitRuntime();
  const cpuRt = coreMod.createJsRuntime();

  // 1. Cross-verify Crypto 218-bit Lucas prime L_313 & 256-bit secp256k1 modular arithmetic
  //    against Core's upgraded CIOS Montgomery MWNModExpProcess & branchless MWNModMultiplyProcess
  const L313 = symMod.GOLDEN_MAC_PRIME_L313;
  const P_SECP = ntMod.SECP256K1_PARAMS.p;

  for (const [label, modP, baseVal, expVal] of [
    ['Lucas-L313 (218-bit)', L313, symMod.GOLDEN_MAC_PHI_MOD_L313, 313n],
    ['secp256k1 (256-bit full 8-limb)', P_SECP, (1n << 220n) + 159789n, (1n << 129n) + 4181n],
    ['Even modulus fallback (2^192)', 1n << 192n, 0x9e3779b97f4a7c15n, 377n]
  ]) {
    const apiGpu = new coreMod.NumerakMathAPI(gpuRt, { limbCount: 8, fpBits: 64 });
    const apiCpu = new coreMod.NumerakMathAPI(cpuRt, { limbCount: 8, fpBits: 64 });

    const prodGpu = await apiGpu.int(baseVal).modMul(expVal, modP).toBigInt();
    const prodCpu = await apiCpu.int(baseVal).modMul(expVal, modP).toBigInt();
    const expectedProd = ((baseVal % modP) * (expVal % modP)) % modP;
    assert.equal(prodGpu, expectedProd, `${label} Core GPU modMul`);
    assert.equal(prodCpu, expectedProd, `${label} Core CPU modMul`);

    const powGpu = await apiGpu.int(baseVal).modExp(expVal, modP).toBigInt();
    const powCpu = await apiCpu.int(baseVal).modExp(expVal, modP).toBigInt();
    const cryptoOraclePow = symMod.modPowBig(baseVal, expVal, modP);
    assert.equal(powGpu, cryptoOraclePow, `${label} Core CIOS Montgomery GPU modExp == Crypto modPowBig`);
    assert.equal(powCpu, cryptoOraclePow, `${label} Core CPU modExp == Crypto modPowBig`);
  }

  // Verify Golden root identity phi^2 === phi + 1 (mod L_313) directly inside Numerak Core Megakernel
  const apiL313 = new coreMod.NumerakMathAPI(gpuRt, { limbCount: 8, fpBits: 64 });
  const phiL313 = symMod.GOLDEN_MAC_PHI_MOD_L313;
  const phiSqCore = await apiL313.int(phiL313).modMul(phiL313, L313).toBigInt();
  assert.equal(phiSqCore, (phiL313 + 1n) % L313, 'Crypto F_{L_313} phi^2 === phi + 1 verified inside Core Megakernel');

  // 2. Cross-verify Crypto Mode 1 Homomorphic Signed-Gloat MUL/DIV against Core GloatTensor (GoldenGloatProcess)
  const heSk = heMod.heKeygen();
  const vecA = [-6.25, 1.6180339887, 3.5, -0.75];
  const vecB = [2.0, 2.6180339887, -1.25, -4.0];

  const ctA = heMod.heEncryptGloatVector(heSk, vecA);
  const ctB = heMod.heEncryptGloatVector(heSk, vecB);
  const heProd = heMod.heDecryptGloatVector(heSk, heMod.heGloatMul(ctA, ctB), 4).values;
  const heQuot = heMod.heDecryptGloatVector(heSk, heMod.heGloatDiv(ctA, ctB), 4).values;

  const coreGloatApi = new coreMod.NumerakMathAPI(gpuRt);
  const coreProd = await coreGloatApi.gloat(vecA).mul(coreGloatApi.gloat(vecB)).decode();
  const coreQuot = await coreGloatApi.gloat(vecA).div(coreGloatApi.gloat(vecB)).decode();

  for (let i = 0; i < 4; i++) {
    const relMul = Math.abs(heProd[i] - coreProd[i]) / Math.max(1e-9, Math.abs(coreProd[i]));
    const relDiv = Math.abs(heQuot[i] - coreQuot[i]) / Math.max(1e-9, Math.abs(coreQuot[i]));
    assert.ok(relMul < 0.01, `Crypto HE Gloat mul vs Core GloatTensor slot ${i}: ${heProd[i]} vs ${coreProd[i]}`);
    assert.ok(relDiv < 0.01, `Crypto HE Gloat div vs Core GloatTensor slot ${i}: ${heQuot[i]} vs ${coreQuot[i]}`);
  }

  // 3. Cross-verify Core Carry-Free 7-Prime RNS + Shoup30 + Garner CRT against Core 8-Limb MWN IntTensor
  const bigX = (1n << 65n) + 987654321012345n;
  const coeffs = [377n, 1597n, 28657n]; // 28657 * x^2 + 1597 * x + 377 (~145 bits, well within 209.8-bit M_7)
  const rnsPoly = coreMod.rns7EvalPoly(coreMod.rns7EncodeBigInt(bigX), coeffs);
  const rnsDecoded = coreMod.rns7DecodeBigInt(rnsPoly);
  const rnsLimbs = coreMod.rns7DecodeToMwnLimbs(rnsPoly, 8);

  const apiRnsCheck = new coreMod.NumerakMathAPI(gpuRt, { limbCount: 8, fpBits: 64 });
  const xT = apiRnsCheck.int(bigX);
  const corePolyVal = await xT.mul(xT).mul(28657n).add(xT.mul(1597n)).add(377n).toBigInt();
  assert.equal(rnsDecoded, corePolyVal, 'GoldenCoreRns7 carry-free 210-bit poly == Core 8-limb GPU Megakernel');

  const expectedLimbs = new Uint32Array(8);
  coreMod.writeMwnBig(expectedLimbs, 0, 8, corePolyVal);
  assertU32Equal(rnsLimbs, expectedLimbs, 'GoldenCoreRns7 Garner -> MWN u32 limbs 0-ULP parity');
});

test('Crypto & FHE Studio: ISO QR Generator, Zero-WGSL Mobile Vite Chunks & Blind Ciphertext Relay', async () => {
  const { generateQrMatrix, buildQrSvgPath } = await import(
    '../../visualizer/react-apps/crypto-fhe-viz/src/qrCodeSvg.js'
  );
  const { createCryptoBlindRelayPlugin } = await import(
    '../../visualizer/shared/cryptoBlindRelayMiddleware.js'
  );

  // 1. Verify ISO/IEC 18004 QR matrix invariants across short and full 180-char mobile bootstrap URLs
  for (const sampleUrl of [
    'http://192.168.1.42:5173/?role=mobile',
    'http://192.168.1.42:5173/examples/crypto-fhe-viz/?role=mobile&room=rm7f92k41a&mode=fhe-calc#seed=0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef'
  ]) {
    const qr = generateQrMatrix(sampleUrl);
    assert.equal(qr.size, 17 + 4 * qr.version, 'QR dimension 17 + 4*V');
    assert.equal(qr.modules.length, qr.size);
    assert.equal(qr.modules[0].length, qr.size);
    // Top-left, top-right, bottom-left 7x7 finder outer corners + centers must be dark (1)
    for (const [fr, fc] of [[0, 0], [0, qr.size - 7], [qr.size - 7, 0]]) {
      assert.equal(qr.modules[fr][fc], 1, 'finder corner (0,0)');
      assert.equal(qr.modules[fr + 6][fc + 6], 1, 'finder corner (6,6)');
      assert.equal(qr.modules[fr + 3][fc + 3], 1, 'finder center (3,3)');
      assert.equal(qr.modules[fr + 1][fc + 1], 0, 'finder inner ring (1,1)');
    }
    const svg = buildQrSvgPath(qr, 4);
    assert.equal(svg.viewSize, qr.size + 8);
    assert.ok(svg.pathData.startsWith('M') && svg.pathData.includes('h1v1h-1z'));
  }

  // 2. Verify Vite production assets keep Mobile Pure-JS chunks 100% WGSL-free while isolating WebGPU chunks
  const assetsDir = path.resolve(REPO_ROOT, 'visualizer/docs/public/examples/crypto-fhe-viz-app/assets');
  if (fs.existsSync(assetsDir)) {
    const assetFiles = fs.readdirSync(assetsDir).filter((f) => f.endsWith('.js'));
    const cpuChunks = assetFiles.filter(
      (f) =>
        f.startsWith('crypto-minimal.cpu-') ||
        f.startsWith('fhe-minimal.cpu-') ||
        f.startsWith('GoldenRandom-') ||
        f.startsWith('GoldenFHEMinimal-')
    );
    const gpuChunks = assetFiles.filter(
      (f) => f.startsWith('crypto-minimal.webgpu-') || f.startsWith('fhe-minimal.webgpu-')
    );
    assert.ok(cpuChunks.length >= 4, 'Expected dedicated Pure-JS minimal chunks in Vite build');
    assert.equal(gpuChunks.length, 2, 'Expected separate lazy WebGPU chunks for crypto-minimal and fhe-minimal');
    for (const f of cpuChunks) {
      const code = fs.readFileSync(path.join(assetsDir, f), 'utf8');
      assert.equal(code.includes('@compute'), false, `Mobile Pure-JS chunk ${f} must contain zero WGSL`);
    }
    for (const f of gpuChunks) {
      const code = fs.readFileSync(path.join(assetsDir, f), 'utf8');
      assert.equal(code.includes('@compute'), true, `Desktop WebGPU chunk ${f} must contain WGSL kernel`);
    }
  }

  // 3. Verify blind ciphertext relay plugin registers server middleware cleanly
  const relayPlugin = createCryptoBlindRelayPlugin();
  assert.equal(relayPlugin.name, 'numerak-crypto-blind-relay');
  let registeredFn = null;
  relayPlugin.configureServer({ middlewares: { use(fn) { registeredFn = fn; } } });
  assert.equal(typeof registeredFn, 'function');
});

