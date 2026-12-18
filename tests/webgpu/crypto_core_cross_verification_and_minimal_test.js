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
    assert.ok(decProd.noiseBudgetBits >= 8, `Expected >=8 bits noise margin after mul, got ${decProd.noiseBudgetBits}`);

    // Quadratic polynomial 3*x^2 - 5*x + 11 at x = 42 => 3*1764 - 210 + 11 = 5093
    const gpuPoly = await gpuEngine.evalPoly2GPU(ctX, [11, -5, 3], keys.relinKey);
    assert.equal(fheCpuMod.minFheDecryptScalar(keys.secretKey, gpuPoly).value, 5093);

    // Receipt + wire serialization roundtrip
    const wire = fheCpuMod.minFheSerializeCiphertext(gpuPoly);
    const unpacked = fheCpuMod.minFheDeserializeCiphertext(wire);
    assert.equal(fheCpuMod.minFheDecryptScalar(keys.secretKey, unpacked).value, 5093);
    const receipt = fheCpuMod.minFheCreateReceipt(keys.receiptKey32, 'evalPoly2(3x^2-5x+11)', [ctX], unpacked);
    assert.equal(fheCpuMod.minFheVerifyReceipt(keys.receiptKey32, receipt, [ctX], unpacked), true);

    // 2b. Strict Asymmetric Blind-Host Wire Delegation (Client keeps secretKey strictly private; Host receives ONLY wire RelinKey + Ciphertexts)
    const clientKeys = fheCpuMod.minFheKeygen(); // fresh OS CSPRNG, distinct from any room seed
    const pkWire = fheCpuMod.minFheSerializePublicKey(clientKeys.publicKey);
    const rlkWire = fheCpuMod.minFheSerializeRelinKey(clientKeys.relinKey);
    const pkRound = fheCpuMod.minFheDeserializePublicKey(pkWire);
    const hostRelinKey = fheCpuMod.minFheDeserializeRelinKey(rlkWire);
    assert.equal(
      fheCpuMod.minFhePublicKeyFingerprint(pkRound),
      fheCpuMod.minFhePublicKeyFingerprint(clientKeys.publicKey),
      'Deserialized PublicKey fingerprint must match Client PublicKey'
    );
    const blindInWires = [
      fheCpuMod.minFheSerializeCiphertext(fheCpuMod.minFheEncryptScalar(pkRound, 27)),
      fheCpuMod.minFheSerializeCiphertext(fheCpuMod.minFheEncryptScalar(pkRound, -14))
    ];
    // Blind Host evaluates on WebGPU with secretKey = null
    const hostIn0 = fheCpuMod.minFheDeserializeCiphertext(blindInWires[0]);
    const hostIn1 = fheCpuMod.minFheDeserializeCiphertext(blindInWires[1]);
    const hostOutCt = await gpuEngine.mulGPU(hostIn0, hostIn1, hostRelinKey);
    const hostOutWire = fheCpuMod.minFheSerializeCiphertext(hostOutCt);
    const blindSpec = 'BFV_R_Q:mul_relin(ct0,ct1)';
    const hostReceipt = fheCpuMod.minFheCreateReceipt(keys.receiptKey32, blindSpec, blindInWires, hostOutWire);
    // Client verifies receipt and decrypts privately with clientKeys.secretKey
    assert.equal(fheCpuMod.minFheVerifyReceipt(keys.receiptKey32, hostReceipt, blindInWires, hostOutWire), true);
    const clientDec = fheCpuMod.minFheDecryptScalar(
      clientKeys.secretKey,
      fheCpuMod.minFheDeserializeCiphertext(hostOutWire)
    );
    assert.equal(clientDec.value, 27 * -14);
    assert.throws(
      () => fheCpuMod.minFheDecryptScalar(null, hostOutCt),
      /requires secretKey/,
      'Blind Host with secretKey = null must be unable to decrypt'
    );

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

test('Scale-Agile 192/256-Bit+ Post-Quantum Crypto Core & N=8192 WebGPU 0-ULP Parity', async () => {
  const bootMod = await import('../../distributions/crypto-bootstrap.js');
  const heMod = await import('../../distributions/crypto-he.js');
  const { getOrInitRuntime } = await import('../../runtime_init.js');
  const rt = await getOrInitRuntime();

  // 1. Unified Security Tier Registry + 256-Bit PQ Symmetric (Golden-ARX-1024 + Sponge-1024 + 600-bit F_{L_863} MAC)
  assert.equal(bootMod.resolveCryptoSecurityTier(128).securityBits, 128);
  assert.equal(bootMod.resolveCryptoSecurityTier(192).securityBits, 192);
  const tier256 = bootMod.resolveCryptoSecurityTier(256);
  assert.equal(tier256.securityBits, 256);
  assert.equal(tier256.symmetricKeyBytes, 64);
  assert.equal(tier256.macTagBytes, 76);

  const L863 = bootMod.GOLDEN_MAC_PRIME_L863;
  const phi863 = bootMod.GOLDEN_MAC_PHI_MOD_L863;
  assert.equal(L863.toString(2).length, 600, 'L_863 must be a 600-bit Lucas prime');
  assert.equal((phi863 * phi863) % L863, (phi863 + 1n) % L863, 'phi^2 === phi + 1 (mod L_863)');

  const key64 = bootMod.goldenRandomBytes(64);
  const nonce24 = bootMod.goldenRandomBytes(24);
  const msg = new TextEncoder().encode('256-Bit Post-Quantum Pure-Integer AEAD Payload');
  const aad = new TextEncoder().encode('aad-cnsa2-cat5');
  const sealed256 = bootMod.goldenAead256PqEncrypt(key64, nonce24, msg, aad);
  assert.equal(sealed256.tag.length, 76);
  const opened256 = bootMod.goldenAead256PqDecrypt(key64, nonce24, sealed256.ciphertext, sealed256.tag, aad);
  assert.equal(new TextDecoder().decode(opened256), '256-Bit Post-Quantum Pure-Integer AEAD Payload');

  const badTag = sealed256.tag.slice();
  badTag[37] ^= 0x80;
  assert.throws(
    () => bootMod.goldenAead256PqDecrypt(key64, nonce24, sealed256.ciphertext, badTag, aad),
    /authentication failed/i
  );

  // 2. Module-LWE Category-5+ Profiles (MLWE_1280 k=5 ~292b PQ & MLWE_1536 k=6 ~354b PQ) FO-CCA2 Roundtrip + Implicit Rejection
  for (const profileName of ['MLWE_1280', 'MLWE_1536']) {
    const kp = bootMod.moduleLweKeygen(profileName);
    const enc = bootMod.moduleLweEncapsulate(kp.publicKey, { sharedKeyBytes: 64 });
    assert.equal(enc.sharedSecret.length, 64);
    const dec = bootMod.moduleLweDecapsulate(kp.secretKey, enc.ciphertext, { sharedKeyBytes: 64 });
    assert.equal(bootMod.ctEqualBytes(enc.sharedSecret, dec), true, `${profileName} FO-CCA2 shared secret match`);

    const badBytes = enc.ciphertext.bytes.slice();
    badBytes[badBytes.length - 7] ^= 0x01;
    const tamperedCt = { ...enc.ciphertext, bytes: badBytes };
    const rej = bootMod.moduleLweDecapsulate(kp.secretKey, tamperedCt, { sharedKeyBytes: 64 });
    assert.equal(bootMod.ctEqualBytes(enc.sharedSecret, rej), false, `${profileName} FO implicit rejection`);
  }

  // 3. Sparse-Ladder Integer KEM HIGH_192 (p=36779, h=32) & ULTRA_256 (p=81563, h=42, 24-bit unbiased index rejection)
  for (const ladderProfile of ['HIGH_192', 'ULTRA_256']) {
    const lkp = bootMod.generateIntegerLadderKeyPair(ladderProfile);
    const pkWire = bootMod.exportIntegerLadderPublicKey(lkp.publicKey);
    const pkImp = bootMod.importIntegerLadderPublicKey(pkWire);
    const enc = bootMod.encapsulateIntegerLadder(pkImp, { sharedKeyBytes: 64 });
    assert.equal(enc.sharedSecret.length, 64);
    const dec = bootMod.decapsulateIntegerLadder(lkp.secretKey, enc.ciphertext, { sharedKeyBytes: 64 });
    assert.equal(bootMod.ctEqualBytes(enc.sharedSecret, dec), true, `IntegerLadder ${ladderProfile} FO-CCA2 roundtrip`);

    const badWire = enc.ciphertext.bytes.slice();
    badWire[badWire.length - 5] ^= 0x01;
    const rej = bootMod.decapsulateIntegerLadder(lkp.secretKey, { ...enc.ciphertext, bytes: badWire }, { sharedKeyBytes: 64 });
    assert.equal(bootMod.ctEqualBytes(enc.sharedSecret, rej), false, `IntegerLadder ${ladderProfile} FO implicit rejection`);
  }

  // 4. 256-Bit PQ Bidirectional Mutual Transport Channel ("GLD2" 512-bit keys, 24B nonces, 76B F_{L_863} tags + rekey)
  const serverId = bootMod.generateGoldenTransportKeyPair({ kem: 'MODULE_LWE', securityBits: 256 });
  const clientId = bootMod.generateGoldenTransportKeyPair({ kem: 'MODULE_LWE', securityBits: 256 });
  assert.equal(serverId.profile, 'MLWE_1280');

  const hsInit = bootMod.initiateGoldenClientHandshake(serverId.publicKey, {
    kem: 'MODULE_LWE',
    securityBits: 256,
    clientKeyPair: clientId
  });
  const hsSrv = bootMod.acceptGoldenServerHandshake(serverId, hsInit.clientHello, {
    trustedClientPublicKey: clientId.publicKey
  });
  const { session: clientChan } = bootMod.completeGoldenClientMutualHandshake(hsInit.pending, hsSrv.serverHello);
  const serverChan = hsSrv.session;
  assert.equal(clientChan.securityBits, 256);
  assert.equal(serverChan.securityBits, 256);

  const frame1 = clientChan.send('Category-5 GLD2 Mutual PQ Frame', 'hdr-256');
  assert.equal(new TextDecoder().decode(frame1.subarray(0, 4)), 'GLD2');
  assert.equal(serverChan.receiveText(frame1, 'hdr-256'), 'Category-5 GLD2 Mutual PQ Frame');

  clientChan.rekey();
  serverChan.rekey();
  const frame2 = serverChan.send('Post-Ratchet GLD2 Reply', 'hdr-256-r');
  assert.equal(clientChan.receiveText(frame2, 'hdr-256-r'), 'Post-Ratchet GLD2 Reply');

  // 5. 256-Bit+ PQ Dual-Representation FHE (N = 8192, Q_90 <= 114 HE-Std 256-bit PQ cap, 8,192 SIMD lanes mod 163841)
  //    with 0-ULP CPU == WebGPU (32 KiB L1-SRAM Radix-4 + Radix-2 RNS-7 NTT & Resident BFV) Parity
  for (const sh of [
    ...heMod.getHe128WgslShadersForAudit(4096),
    ...heMod.getHe128WgslShadersForAudit(8192)
  ]) {
    assert.equal(/\b(f32|f16|vec[234]<f32>|mat[234]x[234])\b/.test(sh.code), false, `${sh.name} must contain zero floats`);
  }

  const N8 = heMod.HE256_RING_N;
  assert.equal(N8, 8192);
  const primes8 = heMod.getRns7PrimesForN(N8);
  const rnsGpu8 = new heMod.GoldenRnsNttWebGPU(rt.device, { ringN: N8 });
  try {
    // 5a. 0-ULP 8192-point 7-prime forward & inverse NTT parity (CPU vs 32 KiB L1-SRAM WebGPU)
    const nttIn = new Uint32Array(7 * N8);
    for (let pi = 0; pi < 7; pi++) {
      const q = primes8[pi].q;
      for (let i = 0; i < N8; i++) nttIn[pi * N8 + i] = (i * 1597 + pi * 28657 + 89) % q;
    }
    const gpuFwd = await rnsGpu8.nttBatchGPU(nttIn, 1, 7, { isInverse: false });
    for (let pi = 0; pi < 7; pi++) {
      const cpuHat = heMod.he128NttForwardCPU(nttIn.subarray(pi * N8, (pi + 1) * N8), pi, N8);
      assertU32Equal(gpuFwd.outFlat.subarray(pi * N8, (pi + 1) * N8), cpuHat, `N=8192 fwd NTT prime ${pi} 0-ULP`);
    }
    const gpuInv = await rnsGpu8.nttBatchGPU(gpuFwd.outFlat, 1, 7, { isInverse: true });
    assertU32Equal(gpuInv.outFlat, nttIn, 'N=8192 inv(fwd(poly)) == poly 0-ULP across all 7 primes');

    // 5b. 0-ULP 8192-lane BFV Multiply & Galois Rotation parity (CPU RNS-6 vs WebGPU Resident)
    const sk256 = heMod.he256Keygen();
    assert.equal(sk256.profile, 'MODE2_SYMBOLIC_256');
    assert.equal(sk256.N, 8192);

    const rlk6 = heMod.he128GenerateRelinKeyRns6(sk256);
    const gStep1 = heMod.he128SimdGaloisElementForStep(1, N8);
    const gsk6 = heMod.he128GenerateGaloisKeyRns6(sk256, gStep1);

    const slotsA = new Uint32Array(N8);
    const slotsB = new Uint32Array(N8);
    for (let i = 0; i < N8; i++) {
      slotsA[i] = (i * 37 + 11) % heMod.HE256_SIMD_T;
      slotsB[i] = (i * 19 + 5) % heMod.HE256_SIMD_T;
    }
    const ctA = heMod.he128SimdEncrypt(sk256, slotsA);
    const ctB = heMod.he128SimdEncrypt(sk256, slotsB);

    const cpuMul = heMod.he128MulCPU(ctA, ctB, rlk6);
    const gpuMul = (await rnsGpu8.bfvMulBatchResidentGPU([ctA], [ctB], rlk6)).results[0];
    for (let l = 0; l < 3; l++) {
      assertU32Equal(gpuMul.a[l], cpuMul.a[l], `N=8192 BFV Mul limb a[${l}] 0-ULP CPU==WebGPU`);
      assertU32Equal(gpuMul.b[l], cpuMul.b[l], `N=8192 BFV Mul limb b[${l}] 0-ULP CPU==WebGPU`);
    }
    const decMul = heMod.he128SimdDecrypt(sk256, gpuMul);
    for (let i = 0; i < N8; i++) {
      assert.equal(decMul[i], (slotsA[i] * slotsB[i]) % heMod.HE256_SIMD_T);
    }

    const cpuRot = heMod.he128ApplyGalois(ctA, gsk6);
    const gpuRot = (await rnsGpu8.applyGaloisBatchResidentGPU([ctA], gsk6)).results[0];
    for (let l = 0; l < 3; l++) {
      assertU32Equal(gpuRot.a[l], cpuRot.a[l], `N=8192 Galois limb a[${l}] 0-ULP CPU==WebGPU`);
      assertU32Equal(gpuRot.b[l], cpuRot.b[l], `N=8192 Galois limb b[${l}] 0-ULP CPU==WebGPU`);
    }
  } finally {
    rnsGpu8.destroy();
  }

  // 5c. End-to-End 256-Bit PQ GoldenFHEPipeline (On-GPU N=8192 Keygen + 8,192-Lane Compiled DAG + L_863 Envelope & Receipt)
  const pipe256 = new heMod.GoldenFHEPipeline(rt.device, { securityBits: 256 });
  try {
    assert.equal(pipe256.ringN, 8192);
    assert.equal(pipe256.tMod, 163841);
    const setupStats = await pipe256.setup({ enableSimd128: true, rotationSteps: [1], includeChiralSwap: true });
    assert.equal(setupStats.securityBits, 256);

    const b = new heMod.GoldenFHECircuitBuilder('pq256_simd8192_dag', { securityBits: 256 });
    const x = b.input('x');
    const y = b.input('y');
    const out = b.add(b.mul(x, b.rotate(y, 1)), b.chiralSwap(x));
    b.output('z', out);
    const plan = b.compile();
    assert.equal(plan.ringN, 8192);

    const inX = new Uint32Array(8192);
    const inY = new Uint32Array(8192);
    for (let i = 0; i < 8192; i++) {
      inX[i] = (i * 13 + 7) % 163841;
      inY[i] = (i * 29 + 3) % 163841;
    }
    const encInputs = pipe256.encryptSimdInputs({ x: inX, y: inY });
    const envX = pipe256.sealCiphertextEnvelope(encInputs.x, 'ct-x-256');
    assert.equal(envX.format, 'numerak-golden-fhe-envelope-256pq-v2');
    assert.equal(envX.tag.length, 76);
    const openedCtX = pipe256.openCiphertextEnvelope(envX, 'ct-x-256');

    const exec = await pipe256.executeCompiledSimd128(plan, { x: openedCtX, y: encInputs.y });
    assert.equal(exec.receipt.format, 'numerak-golden-fhe-receipt-256pq-v2');
    assert.equal(exec.receipt.tagBytes, 76);
    assert.equal(
      heMod.verifyFheExecutionReceipt(pipe256.receiptKey, exec.receipt, {
        circuitDigest32: plan.circuitDigest32,
        inputMap: { x: openedCtX, y: encInputs.y },
        outputMap: exec.outputs
      }),
      true
    );

    const decZ = pipe256.decryptSimdOutputs(exec.outputs).z;
    for (let row = 0; row < 2; row++) {
      const base = row * 4096;
      const otherBase = (1 - row) * 4096;
      for (let j = 0; j < 4096; j++) {
        const yRot = inY[base + ((j + 1) % 4096)];
        const xSwap = inX[otherBase + j];
        const expected = (inX[base + j] * yRot + xSwap) % 163841;
        assert.equal(decZ[base + j], expected);
      }
    }
    console.log(
      `  [256-Bit+ PQ Crypto Core & N=8192 FHE] ARX-1024+L863(76B)=OK | MLWE_1280/1536=OK | ` +
      `Ladder(HIGH_192/ULTRA_256)=OK | GLD2=OK | N=8192 On-GPU Setup=${setupStats.setupSimd128Ms.toFixed(1)}ms, ` +
      `8192-Lane DAG GPU=${exec.stats.gpuComputeMs.toFixed(2)}ms (0-ULP CPU==WebGPU)`
    );
  } finally {
    await pipe256.destroy();
  }
});

