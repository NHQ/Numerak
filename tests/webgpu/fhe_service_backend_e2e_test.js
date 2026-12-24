/**
 * End-to-End Integration Test for the Standalone Numerak Blind FHE, ZK Verification,
 * Encrypted Content-Addressed Storage, and Live `curl` SDK Distribution Server.
 *
 * Run:
 *   node --test tests/webgpu/fhe_service_backend_e2e_test.js
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

import { startFheServiceServer } from '../../visualizer/fhe-service/server.js';
import { defineFheProgram, FheType } from '../../distributions/fhe-sdk.compiler.js';
import {
  createFheClient,
  serializeCiphertext,
  deserializeCiphertext
} from '../../distributions/fhe-sdk.client.js';
import {
  clientKeygen,
  clientSimdDecrypt
} from '../../crypto/sdk/FheClientCore.js';
import {
  clientPublicKeyFromSecret,
  deserializeThresholdPublicKey,
  serializeThresholdPublicKey
} from '../../distributions/fhe-sdk.threshold.js';
import {
  zkEncryptWithProof,
  serializeZkLatticeProof
} from '../../distributions/fhe-sdk.zk-lattice.js';
import {
  defineZkAirProgram,
  zkFriProve,
  serializeZkFriProof,
  fpAdd,
  fpMul,
  fpNorm
} from '../../distributions/fhe-sdk.zk-fri.js';
import { loadWasmCpuSimd } from '../../engine/NumerakCpuSimd.js';

const execFileAsync = promisify(execFile);

function u8ToB64(u8) {
  return Buffer.from(u8.buffer, u8.byteOffset, u8.byteLength).toString('base64');
}

function b64ToU8(b64) {
  return new Uint8Array(Buffer.from(b64, 'base64'));
}

async function apiJson(baseUrl, route, opts = {}) {
  const resp = await fetch(`${baseUrl}${route}`, {
    headers: { 'content-type': 'application/json', ...(opts.headers || {}) },
    ...opts
  });
  const data = await resp.json();
  return { status: resp.status, ok: resp.ok, data };
}

function buildRange8SolvencyAir() {
  return defineZkAirProgram('numerak-private-range8-sum-air-v1', {
    numCols: 4,
    maxConstraintDegree: 2,
    everyRowConstraints: [
      (cur, ops) => ops.mul(cur[0], ops.sub(cur[0], ops.const(1))),
      (cur, ops) => ops.sub(cur[3], ops.add(ops.mul(cur[1], cur[1]), cur[2]))
    ],
    transitionConstraints: [
      (cur, next, ops) => ops.sub(next[1], ops.add(ops.add(cur[1], cur[1]), cur[0])),
      (cur, next, ops) => ops.sub(next[2], cur[2])
    ],
    boundaryConstraints: (pub) => [
      { col: 1, row: 0, value: 0 },
      { col: 3, row: 8, value: pub.pubSum }
    ]
  });
}

let srv = null;
let baseUrl = '';
let wasmSimd = null;

test.before(async () => {
  srv = await startFheServiceServer({ port: 0, host: '127.0.0.1', quiet: true });
  baseUrl = srv.baseUrl;
  wasmSimd = await loadWasmCpuSimd();
});

test.after(async () => {
  if (srv) await srv.close();
});

test('1. Server self-bootstrap status, hardware substrate probe, and epoch rotation', async () => {
  const { status, data } = await apiJson(baseUrl, '/api/status');
  assert.equal(status, 200);
  assert.equal(data.service, 'numerak-fhe-zk-backend');
  assert.ok(data.hardware.availableBackends.includes('wasm-simd'));
  assert.ok(data.hardware.availableBackends.includes('js'));
  assert.equal(data.bootstrap.epochId, 1);
  assert.equal(data.bootstrap.shardQuorum, '3-of-5');
  assert.equal(data.bootstrap.pkProofAudit.length, 5);
  assert.ok(data.bootstrap.pkProofAudit.every((x) => x.verified === true));
  assert.ok(data.bootstrap.computeHostSecretKeyCustody.startsWith('ZERO'));
  assert.ok(data.programs.length >= 3);
  assert.ok(data.airCircuits.includes('numerak-private-range8-sum-air-v1'));
  assert.ok(data.sdk.fullCurl.includes('/sdk/download/numerak-fhe-sdk.tar.gz'));
  assert.ok(data.sdk.clientCurl.includes('/sdk/download/numerak-fhe-client.tar.gz'));

  const epoch1PkDigest = data.bootstrap.vaultPkDigestHex;
  const rot = await apiJson(baseUrl, '/api/bootstrap/reepoch', { method: 'POST', body: '{}' });
  assert.equal(rot.status, 200);
  assert.equal(rot.data.bootstrap.epochId, 2);
  assert.notEqual(rot.data.bootstrap.vaultPkDigestHex, epoch1PkDigest);
  assert.ok(rot.data.bootstrap.pkProofAudit.every((x) => x.verified === true));
});

test('2. Static portal assets, pure-math SVG whitepaper, security/speedup matrix, smart contract, and /sdk/* allowlist', async () => {
  const htmlResp = await fetch(`${baseUrl}/`);
  assert.equal(htmlResp.status, 200);
  assert.ok(htmlResp.headers.get('content-type').includes('text/html'));
  const html = await htmlResp.text();
  assert.ok(html.includes('Automatic Do-Everything Pipeline'));
  assert.ok(html.includes('Security Levels, FHE Modalities &amp; Speedups'));
  assert.ok(html.includes('134.6x'));
  assert.ok(html.includes('279.55 Mops/s'));
  assert.ok(html.includes('256-Bit+ Ultra PQ'));
  assert.equal(/\b(trustnet|peers?|frequency-band|hex_lattice|1200B|IPv6)\b/i.test(html), false);

  const cssResp = await fetch(`${baseUrl}/styles.css`);
  assert.equal(cssResp.status, 200);
  assert.ok(cssResp.headers.get('content-type').includes('text/css'));

  const appResp = await fetch(`${baseUrl}/app.js`);
  assert.equal(appResp.status, 200);
  assert.ok(appResp.headers.get('content-type').includes('application/javascript'));

  const wpRaw = await fetch(`${baseUrl}/whitepaper.md`);
  assert.equal(wpRaw.status, 200);
  const wpText = await wpRaw.text();
  assert.ok(wpText.length > 20000);
  assert.equal(
    /\b(numerak|webgpu|wgsl|simd|cpu|gpu|wasm|peer|peers|network|trustnet|committee|shamir|appendix)\b/i.test(wpText),
    false
  );

  const wpStatic = await apiJson(baseUrl, '/whitepaper.rendered.json');
  assert.equal(wpStatic.status, 200);
  assert.equal(wpStatic.data.mathEngine, 'mathjax-svg');
  assert.ok(wpStatic.data.renderedHtml.includes('<svg'));
  assert.equal(wpStatic.data.renderedHtml.includes('\\mathcal{R}'), false);

  const wpJson = await apiJson(baseUrl, '/api/whitepaper');
  assert.equal(wpJson.status, 200);
  assert.equal(wpJson.data.markdown.length, wpText.length);
  assert.equal(wpJson.data.mathEngine, 'mathjax-svg');
  assert.ok(wpJson.data.renderedHtml.includes('<svg'));
  assert.equal(wpJson.data.renderedHtml.includes('\\mathcal{R}'), false);

  const scJson = await apiJson(baseUrl, '/api/examples/smart-contract');
  assert.equal(scJson.status, 200);
  assert.ok(scJson.data.solidity.includes('contract ConfidentialSealedAuctionSettlement'));
  assert.equal(/\b(trustnet|peers?|committee)\b/i.test(scJson.data.solidity), false);

  // Every browser SDK ES module + WASM binary imported by public/app.js must return 200
  const requiredSdkPaths = [
    '/sdk/distributions/fhe-sdk.client.js',
    '/sdk/distributions/fhe-sdk.compiler.js',
    '/sdk/distributions/fhe-sdk.threshold.js',
    '/sdk/distributions/fhe-sdk.zk-lattice.js',
    '/sdk/distributions/fhe-sdk.zk-fri.js',
    '/sdk/crypto/sdk/FheClientCore.js',
    '/sdk/crypto/sdk/FheClient.js',
    '/sdk/crypto/sdk/FheSchemaAndCodec.js',
    '/sdk/crypto/GoldenRandom.js',
    '/sdk/engine/NumerakCpuSimd.js',
    '/sdk/native/numerak-cpu-simd/pkg/numerak_cpu_simd.wasm'
  ];
  for (const p of requiredSdkPaths) {
    const r = await fetch(`${baseUrl}${p}`);
    assert.equal(r.status, 200, `Expected 200 for ${p}`);
  }

  // Non-allowlisted host/server files must be blocked (404)
  for (const blocked of ['/sdk/crypto/sdk/FheHost.js', '/sdk/visualizer/fhe-service/server.js', '/sdk/../package.json']) {
    const r = await fetch(`${baseUrl}${blocked}`);
    assert.equal(r.status, 404, `Expected 404 for restricted path ${blocked}`);
  }
});

test('3. Live curl-downloadable SDK tar.gz archives unpack cleanly and run quickstart.mjs end-to-end', async () => {
  const { status, data: manifest } = await apiJson(baseUrl, '/sdk/manifest.json');
  assert.equal(status, 200);
  assert.equal(manifest.format, 'numerak-sdk-manifest-v1');

  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'numerak-sdk-test-'));
  try {
    for (const kind of ['client', 'full']) {
      const info = manifest.bundles[kind];
      const dl = await fetch(info.url);
      assert.equal(dl.status, 200);
      assert.equal(dl.headers.get('content-type'), 'application/gzip');
      assert.equal(dl.headers.get('x-numerak-sponge-digest'), info.spongeDigestHex);
      const buf = Buffer.from(await dl.arrayBuffer());
      assert.equal(buf.length, info.gzipBytes);

      const archivePath = path.join(tmpDir, info.filename);
      await fs.writeFile(archivePath, buf);
      await execFileAsync('tar', ['-xzf', archivePath, '-C', tmpDir]);
    }

    // Verify full unpacked tree and execute unpacked quickstart.mjs against our live server
    const unpackedFull = path.join(tmpDir, 'numerak-fhe-sdk');
    const solText = await fs.readFile(path.join(unpackedFull, 'examples/ConfidentialSealedAuction.sol'), 'utf8');
    assert.ok(solText.includes('ConfidentialSealedAuctionSettlement'));
    const wasmStat = await fs.stat(path.join(unpackedFull, 'native/numerak-cpu-simd/pkg/numerak_cpu_simd.wasm'));
    assert.ok(wasmStat.size > 100000);

    const { stdout } = await execFileAsync(
      process.execPath,
      [path.join(unpackedFull, 'examples/quickstart.mjs'), baseUrl],
      { cwd: unpackedFull }
    );
    assert.ok(stdout.includes('Verified F_P receipt & decrypted locally:'));
    assert.ok(stdout.includes('Transparent zk-fri STARK verified: true'));
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});

test('4. Full 8-stage client-to-server pipeline with 0-ULP cross-substrate parity and zero secret key transmission', async () => {
  const stResp = await apiJson(baseUrl, '/api/status');
  const vaultPk = deserializeThresholdPublicKey(b64ToU8(stResp.data.bootstrap.vaultPkBase64), {
    cpuSimd: wasmSimd
  });

  // Compile program AOT and create thin client strictly locally
  const auctionProg = defineFheProgram('confidential-sealed-auction-clearing-v1', {
    securityBits: 128,
    inputs: {
      bidPrice: FheType.vec(FheType.int(), 8),
      bidQty: FheType.vec(FheType.int(), 8),
      escrowBalance: FheType.vec(FheType.int(), 8)
    },
    plainParams: {
      clearingBonus: FheType.int(),
      protocolFeeDelta: FheType.int()
    },
    body: (_ctx, { bidPrice, bidQty, escrowBalance }, { clearingBonus, protocolFeeDelta }) => {
      const notional = bidPrice.mul(bidQty).addPlain(clearingBonus);
      const remainingEscrow = escrowBalance.sub(notional).addPlain(protocolFeeDelta);
      return { notional, remainingEscrow };
    }
  });

  const client = createFheClient(auctionProg.manifest, { cpuSimd: wasmSimd });
  const evalKeys = client.exportEvalKeys();
  const { receiptKey } = client.exportSessionKeys();
  const clientId = 'e2e-thin-client';

  const regProg = await apiJson(baseUrl, '/api/fhe/register-program', {
    method: 'POST',
    body: JSON.stringify({ programBundleBase64: u8ToB64(auctionProg.toBytes()) })
  });
  assert.equal(regProg.status, 200);

  const regClient = await apiJson(baseUrl, '/api/fhe/register-client', {
    method: 'POST',
    body: JSON.stringify({
      clientId,
      evalKeysBase64: u8ToB64(evalKeys.bytes),
      receiptKeyBase64: u8ToB64(receiptKey)
    })
  });
  assert.equal(regClient.status, 200);
  assert.equal(regClient.data.fingerprint, evalKeys.fingerprint);

  // Encrypted Storage Vault admission with zk-lattice proof
  const secretBids = [145, 210, 185, 320, 95, 275, 160, 240];
  const { ct: vaultCt, proof: encProof } = zkEncryptWithProof(vaultPk, secretBids, { cpuSimd: wasmSimd });
  const vaultCtBytes = serializeCiphertext(vaultCt);
  const encProofBytes = serializeZkLatticeProof(encProof);

  const putResp = await apiJson(baseUrl, '/api/storage/put', {
    method: 'POST',
    body: JSON.stringify({
      label: 'e2e-auction-vault',
      kind: 'vault-fhe-ciphertext',
      payloadBase64: u8ToB64(vaultCtBytes),
      zkLatticeProofBase64: u8ToB64(encProofBytes)
    })
  });
  assert.equal(putResp.status, 200);
  assert.equal(putResp.data.admitted, true);
  assert.equal(putResp.data.zkVerified, true);
  assert.equal(putResp.data.plaintextVisible, false);
  assert.ok(putResp.data.rnsLimbWords > 0);
  const vaultId = putResp.data.vaultId;

  // Standalone zk-lattice verification endpoint
  const zkLatVer = await apiJson(baseUrl, '/api/verify/zk-lattice', {
    method: 'POST',
    body: JSON.stringify({
      kind: 'rlwe-enc',
      ciphertextBase64: u8ToB64(vaultCtBytes),
      proofBase64: u8ToB64(encProofBytes)
    })
  });
  assert.equal(zkLatVer.status, 200);
  assert.equal(zkLatVer.data.verified, true);

  // Blind FHE execution across every available backend (verify 0-error & 0-ULP output parity)
  const bidPrice = [120, 95, 140, 80, 110, 105, 130, 90];
  const bidQty = [3, 5, 2, 4, 6, 3, 2, 5];
  const escrowBalance = [1000, 1000, 1000, 1000, 1000, 1000, 1000, 1000];
  const plainParams = { clearingBonus: 25, protocolFeeDelta: -15 };
  const encInputPkg = client.encrypt({ bidPrice, bidQty, escrowBalance });
  const encInputB64 = u8ToB64(encInputPkg.toBytes());

  const expectedNotional = bidPrice.map((p, i) => p * bidQty[i] + plainParams.clearingBonus);
  const expectedEscrow = expectedNotional.map((n, i) => escrowBalance[i] - n + plainParams.protocolFeeDelta);

  const backendsToTest = stResp.data.hardware.availableBackends;
  assert.ok(backendsToTest.length >= 2);
  let referenceNotionalBytes = null;

  for (const backend of backendsToTest) {
    const execResp = await apiJson(baseUrl, '/api/fhe/execute', {
      method: 'POST',
      body: JSON.stringify({
        programId: auctionProg.manifest.programDigestHex,
        clientId,
        inputPackageBase64: encInputB64,
        plainParams,
        backend
      })
    });
    assert.equal(execResp.status, 200);
    assert.equal(execResp.data.backend, backend);
    assert.ok(execResp.data.receiptTagHex.length > 0);
    assert.equal(execResp.data.receiptField, 'F_{L_313} (218-bit)');

    const resBytes = b64ToU8(execResp.data.resultPackageBase64);
    const dec = client.decrypt(resBytes, { inputPackage: encInputPkg });
    assert.equal(dec.verified, true);
    assert.deepEqual(Array.from(dec.values.notional.slice(0, 8)), expectedNotional);
    assert.deepEqual(Array.from(dec.values.remainingEscrow.slice(0, 8)), expectedEscrow);

    // Check 0-ULP output digest parity across substrates (outputDigest inside receipt is deterministic)
    const outDigestHex = Buffer.from(dec.receipt.outputDigest).toString('hex');
    if (referenceNotionalBytes === null) referenceNotionalBytes = outDigestHex;
    else assert.equal(outDigestHex, referenceNotionalBytes, `0-ULP parity failed on backend ${backend}`);
  }

  // 3-of-5 Auditable Enclave Recipient Key-Switch -> fresh client SK
  const targetSk = clientKeygen({ securityBits: 128, cpuSimd: wasmSimd });
  const targetPk = clientPublicKeyFromSecret(targetSk, { cpuSimd: wasmSimd });
  const refResp = await apiJson(baseUrl, '/api/enclave/reencrypt', {
    method: 'POST',
    body: JSON.stringify({
      vaultId,
      targetPublicKeyBase64: u8ToB64(serializeThresholdPublicKey(targetPk)),
      activeShardIds: [2, 4, 5]
    })
  });
  assert.equal(refResp.status, 200);
  assert.equal(refResp.data.ok, true);
  assert.equal(refResp.data.aborted, false);
  assert.ok(refResp.data.shardReports.every((p) => p.verified === true));

  const switchedCt = deserializeCiphertext(b64ToU8(refResp.data.refreshedCiphertextBase64));
  const decryptedVault = clientSimdDecrypt(targetSk, switchedCt, { cpuSimd: wasmSimd });
  assert.deepEqual(Array.from(decryptedVault.slice(0, 8)), secretBids);

  // Transparent PQ zk-fri STARK verification
  const air = buildRange8SolvencyAir();
  const x = 197;
  const y = 54321;
  const N = 64;
  const cBit = new Uint32Array(N);
  const cAcc = new Uint32Array(N);
  const cY = new Uint32Array(N);
  const cCheck = new Uint32Array(N);
  for (let i = 0; i < 8; i++) cBit[i] = (x >>> (7 - i)) & 1;
  for (let i = 0; i < N; i++) {
    cY[i] = y;
    if (i > 0) cAcc[i] = fpAdd(fpAdd(cAcc[i - 1], cAcc[i - 1]), cBit[i - 1]);
    cCheck[i] = fpAdd(fpMul(cAcc[i], cAcc[i]), cY[i]);
  }
  const pubSum = fpNorm(x * x + y);
  const friProof = zkFriProve(air, [cBit, cAcc, cY, cCheck], { pubSum }, {
    blowup: 16,
    numQueries: 40,
    zkBlind: true,
    cpuSimd: wasmSimd
  });
  const friResp = await apiJson(baseUrl, '/api/verify/zk-fri', {
    method: 'POST',
    body: JSON.stringify({
      airName: air.name,
      proofBase64: u8ToB64(serializeZkFriProof(friProof)),
      publicInputs: { pubSum }
    })
  });
  assert.equal(friResp.status, 200);
  assert.equal(friResp.data.verified, true);
  assert.ok(friResp.data.proofBytes > 0);

  // Vault get & delete lifecycle
  const getRes = await apiJson(baseUrl, `/api/storage/get/${vaultId}`);
  assert.equal(getRes.status, 200);
  assert.equal(getRes.data.object.vaultId, vaultId);

  const delRes = await apiJson(baseUrl, `/api/storage/delete/${vaultId}`, { method: 'DELETE' });
  assert.equal(delRes.status, 200);
  assert.equal(delRes.data.ok, true);

  const afterDel = await apiJson(baseUrl, `/api/storage/get/${vaultId}`);
  assert.equal(afterDel.status, 404);
});

test('5. All 4 adversarial fault-injection defenses reject cleanly', async () => {
  const stResp = await apiJson(baseUrl, '/api/status');
  const vaultPk = deserializeThresholdPublicKey(b64ToU8(stResp.data.bootstrap.vaultPkBase64), {
    cpuSimd: wasmSimd
  });

  // (A) Forged zk-lattice ciphertext rejected prior to vault storage
  const { ct, proof } = zkEncryptWithProof(vaultPk, [10, 20, 30, 40], { cpuSimd: wasmSimd });
  const badCtBytes = serializeCiphertext(ct);
  badCtBytes[64] ^= 0x04;
  const forgedPut = await apiJson(baseUrl, '/api/storage/put', {
    method: 'POST',
    body: JSON.stringify({
      label: 'forged-blob',
      payloadBase64: u8ToB64(badCtBytes),
      zkLatticeProofBase64: u8ToB64(serializeZkLatticeProof(proof))
    })
  });
  assert.equal(forgedPut.status, 400);
  assert.equal(forgedPut.data.admitted, false);
  assert.equal(forgedPut.data.zkVerified, false);

  // (B) Tampered blind FHE output rejected by client receipt check BEFORE decryption
  const prog = defineFheProgram('tamper-check-prog', {
    securityBits: 128,
    inputs: { a: FheType.vec(FheType.int(), 4) },
    body: (_ctx, { a }) => ({ out: a.mulConst(3).addConst(7) })
  });
  const client = createFheClient(prog.manifest, { cpuSimd: wasmSimd });
  await apiJson(baseUrl, '/api/fhe/register-program', {
    method: 'POST',
    body: JSON.stringify({ programBundleBase64: u8ToB64(prog.toBytes()) })
  });
  await apiJson(baseUrl, '/api/fhe/register-client', {
    method: 'POST',
    body: JSON.stringify({
      clientId: 'tamper-client',
      evalKeysBase64: u8ToB64(client.exportEvalKeys().bytes),
      receiptKeyBase64: u8ToB64(client.exportSessionKeys().receiptKey)
    })
  });
  const encIn = client.encrypt({ a: [1, 2, 3, 4] });
  const tamperBackends = stResp.data.hardware.availableBackends.includes('webgpu') ? ['auto', 'webgpu'] : ['auto'];
  for (const backend of tamperBackends) {
    const tamperedExec = await apiJson(baseUrl, '/api/fhe/execute', {
      method: 'POST',
      body: JSON.stringify({
        programId: prog.manifest.programDigestHex,
        clientId: 'tamper-client',
        inputPackageBase64: u8ToB64(encIn.toBytes()),
        backend,
        tamperResultForDemo: true
      })
    });
    assert.equal(tamperedExec.status, 200);
    assert.ok(tamperedExec.data.stats);
    assert.throws(
      () => client.decrypt(b64ToU8(tamperedExec.data.resultPackageBase64), { inputPackage: encIn }),
      /Execution receipt verification failed/
    );
  }

  // (C) Corrupted 3-of-5 enclave shard caught with identifiable abort before aggregation
  const goodCtBytes = serializeCiphertext(ct);
  const shardFaultResp = await apiJson(baseUrl, '/api/enclave/reencrypt', {
    method: 'POST',
    body: JSON.stringify({
      ciphertextBase64: u8ToB64(goodCtBytes),
      activeShardIds: [2, 4, 5],
      simulateShardFault: true
    })
  });
  assert.equal(shardFaultResp.status, 200);
  assert.equal(shardFaultResp.data.ok, false);
  assert.equal(shardFaultResp.data.aborted, true);
  assert.deepEqual(shardFaultResp.data.culpritShardIds, [4]);

  // (D) Forged zk-fri STARK public claim rejected by server verifier
  const air = buildRange8SolvencyAir();
  const x = 42;
  const y = 900;
  const N = 64;
  const cBit = new Uint32Array(N);
  const cAcc = new Uint32Array(N);
  const cY = new Uint32Array(N);
  const cCheck = new Uint32Array(N);
  for (let i = 0; i < 8; i++) cBit[i] = (x >>> (7 - i)) & 1;
  for (let i = 0; i < N; i++) {
    cY[i] = y;
    if (i > 0) cAcc[i] = fpAdd(fpAdd(cAcc[i - 1], cAcc[i - 1]), cBit[i - 1]);
    cCheck[i] = fpAdd(fpMul(cAcc[i], cAcc[i]), cY[i]);
  }
  const pubSum = fpNorm(x * x + y);
  const friProof = zkFriProve(air, [cBit, cAcc, cY, cCheck], { pubSum }, {
    blowup: 16,
    numQueries: 40,
    zkBlind: true,
    cpuSimd: wasmSimd
  });
  const forgedFri = await apiJson(baseUrl, '/api/verify/zk-fri', {
    method: 'POST',
    body: JSON.stringify({
      airName: air.name,
      proofBase64: u8ToB64(serializeZkFriProof(friProof)),
      publicInputs: { pubSum: (pubSum + 1) % 1073479681 }
    })
  });
  assert.equal(forgedFri.status, 200);
  assert.equal(forgedFri.data.verified, false);
});
