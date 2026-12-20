/**
 * End-to-End Verification Suite: Strictly-Separated Threshold FHE, 1-Round Interactive Refresh,
 * Proxy Key-Switch, Owner-Veto Hybrid, Tier 2/3 Blind Universal Tapes, and IPv6-MTU-Safe
 * Frequency-Band Ephemeral Router Primitives (`128-bit+` N=4096 & `256-bit+` PQ N=8192).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { loadNativeCpuSimd, loadWasmCpuSimd } from '../../engine/NumerakCpuSimd.js';
import { createFheHost } from '../../distributions/fhe-sdk.host.js';
import {
  clientKeygen,
  clientSimdDecrypt,
  sdkSimdGaloisElementForStep,
  SDK_RING_N_128,
  SDK_RING_N_256
} from '../../crypto/sdk/FheClientCore.js';
import {
  DISTRIBUTION_META as THRESHOLD_META,
  NUMERAK_IPV6_UDP_SAFE_PAYLOAD,
  NUMERAK_BAND_FRAME_BYTES,
  BAND_MSG_KIND,
  NODE_ROLE_HINTS,
  thresholdComputeLagrangeCoeffs,
  thresholdDealShamirShares,
  thresholdAssemblePeerSecretShare,
  thresholdCreateOwnerVetoShare,
  clientPublicKeyFromSecret,
  thresholdCombinePublicKey,
  thresholdPublicKeyEncrypt,
  thresholdGaloisKeyShare,
  thresholdCombineGaloisKey,
  thresholdRelinKeyRound1,
  thresholdRelinKeyAggregateRound1,
  thresholdRelinKeyRound2,
  thresholdRelinKeyCombine,
  thresholdRefreshShare,
  thresholdFinalizeRefresh,
  thresholdDecryptShare,
  thresholdCombineDecrypt,
  serializeThresholdPublicKey,
  deserializeThresholdPublicKey,
  serializeRefreshShare,
  deserializeRefreshShare,
  wrapEphemeralRelayHop,
  peelEphemeralRelayHop,
  createEphemeralBandMeshSimulator
} from '../../distributions/fhe-sdk.threshold.js';
import {
  DISTRIBUTION_META as TAPE_META,
  BLIND_OPC,
  buildThresholdEvalKeyBundle,
  compileUniversalBlindLayerTemplate,
  encryptBlindLayerTape,
  serializeBlindLayerTape,
  deserializeBlindLayerTape,
  executeBlindLayerTapeOnHost,
  compileUniversalBlindOpcodeAluTemplate,
  encryptBlindOpcodeTape,
  serializeBlindOpcodeTape,
  deserializeBlindOpcodeTape,
  executeBlindOpcodeTapeOnHost
} from '../../distributions/fhe-sdk.tape.js';
import { heProgrammableBootstrapCPU } from '../../crypto/GoldenHomomorphicArithmetic.js';
import { DISTRIBUTION_META as CRYPTO_BOOTSTRAP_META } from '../../distributions/crypto-bootstrap.js';

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const performance = globalThis.performance ?? { now: () => Date.now() };

function modPos(x, m) {
  const r = x % m;
  return r < 0 ? r + m : r;
}

function buildCommittee({
  peerIds,
  thresholdT,
  epochId = 1,
  securityBits = 128,
  includeOwnerVeto = false,
  cpuSimd = null
}) {
  const deals = peerIds.map((pid, idx) =>
    thresholdDealShamirShares({
      dealerId: pid,
      allPeerIds: peerIds,
      thresholdT,
      epochId,
      securityBits,
      seed32: new Uint8Array(32).fill(17 + idx * 13),
      cpuSimd
    })
  );

  const peerShares = new Map();
  for (const pid of peerIds) {
    const evals = deals.map((d) => d.evaluationsByPeer.get(pid));
    peerShares.set(
      pid,
      thresholdAssemblePeerSecretShare({
        peerId: pid,
        receivedEvaluations: evals,
        epochId,
        securityBits
      })
    );
  }

  const pkShares = deals.map((d) => d.pkShare);
  let ownerVeto = null;
  if (includeOwnerVeto) {
    ownerVeto = thresholdCreateOwnerVetoShare({
      epochId,
      securityBits,
      seed32: new Uint8Array(32).fill(211),
      cpuSimd
    });
    pkShares.push(ownerVeto.pkShare);
  }

  const networkPk = thresholdCombinePublicKey({
    epochId,
    pkShares,
    securityBits,
    cpuSimd
  });

  return { peerIds, thresholdT, epochId, securityBits, peerShares, ownerVeto, networkPk };
}

function buildCollectiveEvalKeys(committee, activePeerIds, galoisElems = [], cpuSimd = null) {
  const participants = activePeerIds.map((pid) => committee.peerShares.get(pid));
  if (committee.ownerVeto) participants.push(committee.ownerVeto.share);

  // 2-round collective RNS-6 RLK
  const r1Pairs = participants.map((ps, idx) =>
    thresholdRelinKeyRound1({
      peerShare: ps,
      activePeerIds,
      epochId: committee.epochId,
      seed32: new Uint8Array(32).fill(41 + idx * 7),
      cpuSimd
    })
  );
  const r1Agg = thresholdRelinKeyAggregateRound1({ r1Shares: r1Pairs.map((p) => p.publicShare) });
  const r2Shares = r1Pairs.map((p, idx) =>
    thresholdRelinKeyRound2({
      r1State: p.privateState,
      r1Agg,
      epochId: committee.epochId,
      seed32: new Uint8Array(32).fill(97 + idx * 7),
      cpuSimd
    })
  );
  const rlk6 = thresholdRelinKeyCombine({ epochId: committee.epochId, r2Shares, cpuSimd });

  // 1-round collective RNS-6 GSKs
  const galoisKeys = new Map();
  for (const g of galoisElems) {
    const gShares = participants.map((ps, idx) =>
      thresholdGaloisKeyShare({
        peerShare: ps,
        activePeerIds,
        g,
        epochId: committee.epochId,
        seed32: new Uint8Array(32).fill(131 + idx * 11),
        cpuSimd
      })
    );
    galoisKeys.set(g, thresholdCombineGaloisKey({ epochId: committee.epochId, g, gskShares: gShares, cpuSimd }));
  }

  return buildThresholdEvalKeyBundle({
    ringN: committee.networkPk.N,
    securityBits: committee.securityBits,
    rlk6,
    galoisKeys
  });
}

function runOneRoundThresholdRefresh(committee, activePeerIds, ct, targetPk, {
  includeOwner = Boolean(committee.ownerVeto),
  smudgeBits = 56,
  cpuSimd = null,
  seedOffset = 0
} = {}) {
  const participants = activePeerIds.map((pid) => committee.peerShares.get(pid));
  if (includeOwner && committee.ownerVeto) participants.push(committee.ownerVeto.share);

  const shares = participants.map((ps, idx) =>
    thresholdRefreshShare({
      ct,
      peerShare: ps,
      activePeerIds,
      targetPk,
      smudgeBits,
      seed32: new Uint8Array(32).fill((53 + seedOffset * 19 + idx * 11) & 0xff),
      cpuSimd
    })
  );
  return thresholdFinalizeRefresh({ ct, refreshShares: shares, cpuSimd });
}

function runThresholdDecrypt(committee, activePeerIds, ct, {
  includeOwner = Boolean(committee.ownerVeto),
  smudgeBits = 56,
  cpuSimd = null
} = {}) {
  const participants = activePeerIds.map((pid) => committee.peerShares.get(pid));
  if (includeOwner && committee.ownerVeto) participants.push(committee.ownerVeto.share);
  const shares = participants.map((ps, idx) =>
    thresholdDecryptShare({
      ct,
      peerShare: ps,
      activePeerIds,
      smudgeBits,
      seed32: new Uint8Array(32).fill(71 + idx * 9),
      cpuSimd
    })
  );
  return thresholdCombineDecrypt({ ct, decryptShares: shares, cpuSimd });
}

// ============================================================================
// TEST 1: Strict Separation From Existing Bootstrap Methods & Zero WGSL Audit
// ============================================================================

test('1. Strict separation: threshold/tape isolated from local PBS & KEM bootstrap, zero WGSL', async () => {
  assert.equal(THRESHOLD_META.bootstrapFamily, 'interactive-threshold-refresh');
  assert.equal(THRESHOLD_META.includesLocalPbsBootstrap, false);
  assert.equal(THRESHOLD_META.includesWgsl, false);
  assert.equal(TAPE_META.includesLocalPbsBootstrap, false);
  assert.equal(TAPE_META.includesWgsl, false);

  // Confirm existing local PBS bootstrap and KEM crypto-bootstrap are completely intact
  assert.equal(typeof heProgrammableBootstrapCPU, 'function');
  assert.equal(CRYPTO_BOOTSTRAP_META.tier, 'crypto-bootstrap');

  const files = [
    'crypto/sdk/FheThresholdPrimitives.js',
    'crypto/sdk/FheBlindTapePrimitives.js',
    'distributions/fhe-sdk.threshold.js',
    'distributions/fhe-sdk.tape.js'
  ];
  for (const rel of files) {
    const src = await fs.readFile(path.join(ROOT_DIR, rel), 'utf8');
    assert.ok(!/from\s+['"][^'"]*GoldenHomomorphicArithmetic/.test(src), `${rel} must not import local PBS`);
    assert.ok(!/from\s+['"][^'"]*GoldenHE128/.test(src), `${rel} must not import GoldenHE128 evaluator`);
    assert.ok(!src.includes('@compute @workgroup_size'), `${rel} must not embed WGSL`);
    assert.ok(!/from\s+['"]node:/.test(src), `${rel} must remain isomorphic with zero node:* imports`);
  }
});

// ============================================================================
// TEST 2: 3-Way 0-ULP Bit-Exact Parity (JS == WASM simd128 == Native Rust SIMD)
// ============================================================================

test('2. 3-way 0-ULP parity (JS == WASM simd128 == Native Rust) for refresh & onion relay hops', async () => {
  const nativeSimd = await loadNativeCpuSimd();
  const wasmSimd = await loadWasmCpuSimd();

  const committee = buildCommittee({
    peerIds: [1, 2, 3, 4, 5],
    thresholdT: 3,
    epochId: 7,
    securityBits: 128,
    cpuSimd: nativeSimd
  });
  const slots = new Uint32Array(SDK_RING_N_128);
  for (let i = 0; i < 16; i++) slots[i] = (i * 193 + 17) % 40961;
  const ct = thresholdPublicKeyEncrypt(committee.networkPk, slots, {
    seed32: new Uint8Array(32).fill(9),
    cpuSimd: nativeSimd
  });

  const activeIds = [1, 3, 5];
  const ps = committee.peerShares.get(3);
  const fixedSeed = new Uint8Array(32).fill(88);

  const shJs = thresholdRefreshShare({
    ct,
    peerShare: ps,
    activePeerIds: activeIds,
    targetPk: committee.networkPk,
    seed32: fixedSeed,
    cpuSimd: null
  });
  const shWasm = thresholdRefreshShare({
    ct,
    peerShare: ps,
    activePeerIds: activeIds,
    targetPk: committee.networkPk,
    seed32: fixedSeed,
    cpuSimd: wasmSimd
  });
  const shNative = thresholdRefreshShare({
    ct,
    peerShare: ps,
    activePeerIds: activeIds,
    targetPk: committee.networkPk,
    seed32: fixedSeed,
    cpuSimd: nativeSimd
  });

  // Exact 0-ULP limb-by-limb equality across JS, WASM simd128, and Native Rust SIMD
  for (let l = 0; l < 3; l++) {
    assert.deepEqual(shWasm.h[l], shJs.h[l], `WASM refresh share limb ${l} mismatch`);
    assert.deepEqual(shNative.h[l], shJs.h[l], `Native refresh share limb ${l} mismatch`);
    assert.deepEqual(shWasm.maskCt.a[l], shJs.maskCt.a[l], `WASM maskCt.a limb ${l} mismatch`);
    assert.deepEqual(shNative.maskCt.b[l], shJs.maskCt.b[l], `Native maskCt.b limb ${l} mismatch`);
  }

  // Exact 0-ULP byte-for-byte parity on ARX-512 + F_{L_313} ephemeral onion relay hop
  const hopKey = new Uint8Array(32).fill(0x42);
  const nonce = new Uint8Array(12).fill(0x24);
  const routeTag = new Uint8Array([1, 1, 2, 3, 5, 8, 13, 21]);
  const inner = new TextEncoder().encode('rust-ipv6-udp-frequency-band-dropin-check');

  const envJs = wrapEphemeralRelayHop({
    nextBandId: 40961n,
    nextLatticeRouteTag: routeTag,
    innerFlags: BAND_MSG_KIND.REFRESH_SHARE,
    innerPayload: inner,
    hopKey32: hopKey,
    nonce12: nonce,
    cpuSimd: null
  });
  const envWasm = wrapEphemeralRelayHop({
    nextBandId: 40961n,
    nextLatticeRouteTag: routeTag,
    innerFlags: BAND_MSG_KIND.REFRESH_SHARE,
    innerPayload: inner,
    hopKey32: hopKey,
    nonce12: nonce,
    cpuSimd: wasmSimd
  });
  const envNative = wrapEphemeralRelayHop({
    nextBandId: 40961n,
    nextLatticeRouteTag: routeTag,
    innerFlags: BAND_MSG_KIND.REFRESH_SHARE,
    innerPayload: inner,
    hopKey32: hopKey,
    nonce12: nonce,
    cpuSimd: nativeSimd
  });

  assert.deepEqual(envWasm, envJs, 'WASM onion relay envelope must match JS byte-for-byte');
  assert.deepEqual(envNative, envJs, 'Native Rust onion relay envelope must match JS byte-for-byte');

  // Cross-engine peel (wrapped in JS, peeled in Native Rust & WASM) + tamper rejection
  for (const [label, simd] of [['js', null], ['wasm', wasmSimd], ['native', nativeSimd]]) {
    const peeled = peelEphemeralRelayHop({ envelopeBytes: envJs, hopKey32: hopKey, cpuSimd: simd });
    assert.equal(peeled.nextBandId, 40961n, `${label} nextBandId mismatch`);
    assert.deepEqual(peeled.nextLatticeRouteTag, routeTag, `${label} routeTag mismatch`);
    assert.deepEqual(peeled.innerPayload, inner, `${label} innerPayload mismatch`);

    const tampered = new Uint8Array(envJs);
    tampered[52] ^= 0x80;
    assert.throws(
      () => peelEphemeralRelayHop({ envelopeBytes: tampered, hopKey32: hopKey, cpuSimd: simd }),
      `${label} must reject tampered onion hop envelope`
    );
  }
});

// ============================================================================
// TEST 3: 3-of-5 Shamir DKG + Collective Eval Keys + Blind Host + 1-Round Proxy Key-Switch
// ============================================================================

test('3. 3-of-5 Shamir DKG, collective rlk6/gsk6 on FheHost, <t security, and 1-round Proxy Key-Switch', async () => {
  const nativeSimd = await loadNativeCpuSimd();
  const committee = buildCommittee({
    peerIds: [1, 2, 3, 4, 5],
    thresholdT: 3,
    epochId: 11,
    securityBits: 128,
    cpuSimd: nativeSimd
  });

  // Round-trip network public key binary serialization
  const pkWire = serializeThresholdPublicKey(committee.networkPk);
  const netPk = deserializeThresholdPublicKey(pkWire, { cpuSimd: nativeSimd });

  // Verify subset {1, 3, 5} builds collective rlk6 + gsk6(rot 1) cleanly for FheHost
  const gRot1 = sdkSimdGaloisElementForStep(1, SDK_RING_N_128);
  const evalKeys = buildCollectiveEvalKeys(committee, [1, 3, 5], [gRot1], nativeSimd);

  const template = compileUniversalBlindLayerTemplate({ securityBits: 128 });
  const host = await createFheHost({ backend: 'native-simd' });
  const progId = host.registerProgram(template);
  host.registerClient('trustnet-epoch-11', evalKeys.toBytes());

  // Encrypt state & 1-layer blind parameters under the network ThresholdPublicKey (zero sk holder)
  const stateVals = [5, 11, 23, 7, 13, 19, 3, 29];
  const stateCt = thresholdPublicKeyEncrypt(netPk, stateVals, { cpuSimd: nativeSimd });
  const tape = encryptBlindLayerTape(
    netPk,
    [{ w0: 3, w1: 2, quad: 1, bias: 10 }],
    { cpuSimd: nativeSimd }
  );

  const execRes = await executeBlindLayerTapeOnHost({
    host,
    programId: progId,
    clientId: 'trustnet-epoch-11',
    initialStateCt: stateCt,
    tape
  });

  // A DIFFERENT 3-of-5 subset {2, 4, 5} proxy key-switches the depth-2 result directly into end client's key
  const clientSk = clientKeygen({ securityBits: 128, seed32: new Uint8Array(32).fill(155), cpuSimd: nativeSimd });
  const clientPk = clientPublicKeyFromSecret(clientSk, { cpuSimd: nativeSimd });

  const t0 = performance.now();
  const clientCt = runOneRoundThresholdRefresh(committee, [2, 4, 5], execRes.stateCt, clientPk, {
    cpuSimd: nativeSimd
  });
  const refreshMs = performance.now() - t0;

  // End client decrypts with its own private sk (trustnet never learned plaintext)
  const clientPlain = clientSimdDecrypt(clientSk, clientCt, { cpuSimd: nativeSimd });
  for (let i = 0; i < stateVals.length; i++) {
    const s = stateVals[i];
    const sNext = i + 1 < stateVals.length ? stateVals[i + 1] : 0;
    const expected = modPos(3 * s + 2 * sNext + s * s + 10, 40961);
    assert.equal(clientPlain[i], expected, `Proxy key-switch mismatch at slot ${i}`);
  }

  // Verify < t coalition ({2, 4}, only 2 peers) CANNOT recover plaintext
  const underQuorum = runThresholdDecrypt(committee, [2, 4], execRes.stateCt, { cpuSimd: nativeSimd });
  let matched = 0;
  for (let i = 0; i < stateVals.length; i++) {
    const s = stateVals[i];
    const sNext = i + 1 < stateVals.length ? stateVals[i + 1] : 0;
    const expected = modPos(3 * s + 2 * sNext + s * s + 10, 40961);
    if (underQuorum[i] === expected) matched++;
  }
  assert.ok(matched < stateVals.length, 'Coalition of < t peers must not decrypt threshold ciphertext');
  console.log(`   [PASS] 3-of-5 Proxy Key-Switch (3 peers, N=4096, Native SIMD): ${refreshMs.toFixed(2)} ms total`);
  host.destroy();
});

// ============================================================================
// TEST 4: Tier 2 Blind Universal Backend — 4 Chained Depth-2 Layers (Depth 8)
// ============================================================================

test('4. Tier 2 Blind Universal Backend: 2 distinct apps share 1 ProgramBundle digest, depth-8 via refresh', async () => {
  const nativeSimd = await loadNativeCpuSimd();
  const committee = buildCommittee({
    peerIds: [1, 2, 3],
    thresholdT: 2,
    epochId: 21,
    securityBits: 128,
    cpuSimd: nativeSimd
  });
  const gRot1 = sdkSimdGaloisElementForStep(1, SDK_RING_N_128);
  const evalKeys = buildCollectiveEvalKeys(committee, [1, 2], [gRot1], nativeSimd);

  const template = compileUniversalBlindLayerTemplate({ securityBits: 128 });
  const host = await createFheHost({ backend: 'native-simd' });
  const progId = host.registerProgram(template);
  host.registerClient('trustnet-tier2', evalKeys);

  // Two completely different 4-layer applications (total multiplicative depth = 8 > Q_90 depth-2 limit)
  const appALayers = [
    { w0: 2, w1: 0, quad: 1, bias: 3 },
    { w0: 1, w1: 1, quad: 0, bias: 5 },
    { w0: 3, w1: 0, quad: 1, bias: 1 },
    { w0: 1, w1: 0, quad: 0, bias: 7 }
  ];
  const appBLayers = [
    { w0: 1, w1: 2, quad: 0, bias: 4 },
    { w0: 2, w1: 0, quad: 1, bias: 2 },
    { w0: 1, w1: 0, quad: 0, bias: 9 } // Only 3 real layers, padded uniformly to 4
  ];

  const tapeA = encryptBlindLayerTape(committee.networkPk, appALayers, { padToLayers: 4, cpuSimd: nativeSimd });
  const tapeB = encryptBlindLayerTape(committee.networkPk, appBLayers, { padToLayers: 4, cpuSimd: nativeSimd });

  const wireA = serializeBlindLayerTape(tapeA);
  const wireB = serializeBlindLayerTape(tapeB);
  assert.equal(wireA.byteLength, wireB.byteLength, 'Padded blind layer tapes must have identical byte size');
  const loadedTapeA = deserializeBlindLayerTape(wireA);
  const loadedTapeB = deserializeBlindLayerTape(wireB);

  const initVals = [2, 3, 1, 4, 0, 5, 2, 1];
  const initCt = thresholdPublicKeyEncrypt(committee.networkPk, initVals, { cpuSimd: nativeSimd });

  // Reference evaluator for multi-layer affine-quadratic model mod 40961
  const evalRef = (layers, vals) => {
    let cur = new Array(SDK_RING_N_128).fill(0);
    for (let i = 0; i < vals.length; i++) cur[i] = modPos(vals[i], 40961);
    const halfN = SDK_RING_N_128 >>> 1;
    for (const lay of layers) {
      const next = new Array(SDK_RING_N_128).fill(0);
      for (let i = 0; i < SDK_RING_N_128; i++) {
        const rowBase = i < halfN ? 0 : halfN;
        const rotIdx = rowBase + (((i - rowBase) + 1) % halfN);
        const s = cur[i];
        const sRot = cur[rotIdx];
        next[i] = modPos(lay.w0 * s + lay.w1 * sRot + lay.quad * s * s + lay.bias, 40961);
      }
      cur = next;
    }
    return cur;
  };

  // Run App A on blind FheHost with 1-round threshold refresh between every layer (rotating committees)
  const subsets = [[1, 2], [2, 3], [1, 3]];
  const resA = await executeBlindLayerTapeOnHost({
    host,
    programId: progId,
    clientId: 'trustnet-tier2',
    initialStateCt: initCt,
    tape: loadedTapeA,
    refreshFn: (ct, stepIdx) =>
      runOneRoundThresholdRefresh(committee, subsets[stepIdx % subsets.length], ct, committee.networkPk, {
        cpuSimd: nativeSimd,
        seedOffset: stepIdx + 1
      })
  });
  assert.equal(resA.stepsExecuted, 4);
  assert.equal(resA.refreshCount, 3);

  const decA = runThresholdDecrypt(committee, [1, 3], resA.stateCt, { cpuSimd: nativeSimd });
  const refA = evalRef(appALayers, initVals);
  for (let i = 0; i < initVals.length; i++) {
    assert.equal(decA[i], refA[i], `Tier 2 App A depth-8 mismatch at slot ${i}`);
  }

  // Run App B on the EXACT SAME registered programId
  const resB = await executeBlindLayerTapeOnHost({
    host,
    programId: progId,
    clientId: 'trustnet-tier2',
    initialStateCt: initCt,
    tape: loadedTapeB,
    refreshFn: (ct, stepIdx) =>
      runOneRoundThresholdRefresh(committee, subsets[(stepIdx + 1) % subsets.length], ct, committee.networkPk, {
        cpuSimd: nativeSimd,
        seedOffset: stepIdx + 10
      })
  });
  const decB = runThresholdDecrypt(committee, [2, 3], resB.stateCt, { cpuSimd: nativeSimd });
  const refB = evalRef(appBLayers, initVals);
  for (let i = 0; i < initVals.length; i++) {
    assert.equal(decB[i], refB[i], `Tier 2 App B padded depth-8 mismatch at slot ${i}`);
  }
  console.log('   [PASS] Tier 2 Blind Universal Backend: 4 chained depth-2 layers (total depth 8) exact 0-error');
  host.destroy();
});

// ============================================================================
// TEST 5: Tier 3 Blind Universal Encrypted Opcode ALU (Hides Opcode Stream)
// ============================================================================

test('5. Tier 3 Blind Universal Encrypted Opcode ALU: 4-cycle hidden opcodes (depth 8) on blind FheHost', async () => {
  const nativeSimd = await loadNativeCpuSimd();
  const committee = buildCommittee({
    peerIds: [1, 2, 3],
    thresholdT: 2,
    epochId: 31,
    securityBits: 128,
    cpuSimd: nativeSimd
  });
  const evalKeys = buildCollectiveEvalKeys(committee, [1, 2], [], nativeSimd);

  const aluTemplate = compileUniversalBlindOpcodeAluTemplate({ securityBits: 128 });
  const host = await createFheHost({ backend: 'native-simd' });
  const aluProgId = host.registerProgram(aluTemplate);
  host.registerClient('trustnet-tier3', evalKeys);

  const prog1 = [
    { op: BLIND_OPC.MUL },            // a = a * b
    { op: BLIND_OPC.ADDI, imm: 7 },   // a = a + 7
    { op: BLIND_OPC.SUB },            // a = a - b
    { op: BLIND_OPC.MUL }             // a = a * b
  ];
  const prog2 = [
    { op: BLIND_OPC.ADD },            // a = a + b
    { op: BLIND_OPC.ADDI, imm: -3 },  // a = a - 3
    { op: BLIND_OPC.MUL }             // padded to 4 cycles with encrypted NOP (ADDI 0)
  ];

  const wire1 = serializeBlindOpcodeTape(
    encryptBlindOpcodeTape(committee.networkPk, prog1, { padToLength: 4, cpuSimd: nativeSimd })
  );
  const wire2 = serializeBlindOpcodeTape(
    encryptBlindOpcodeTape(committee.networkPk, prog2, { padToLength: 4, cpuSimd: nativeSimd })
  );
  assert.equal(wire1.byteLength, wire2.byteLength, 'Padded blind opcode tapes must be identical byte size');

  const regAVals = [3, 5, 7, 10, 2, 9];
  const regBVals = [4, 2, 3, 5, 6, 3];
  const regACt = thresholdPublicKeyEncrypt(committee.networkPk, regAVals, { cpuSimd: nativeSimd });
  const regBCt = thresholdPublicKeyEncrypt(committee.networkPk, regBVals, { cpuSimd: nativeSimd });

  const runAluRef = (insts, aArr, bArr) =>
    aArr.map((a0, i) => {
      let a = modPos(a0, 40961);
      const b = modPos(bArr[i], 40961);
      for (const inst of insts) {
        if (inst.op === BLIND_OPC.ADD) a = modPos(a + b, 40961);
        else if (inst.op === BLIND_OPC.SUB) a = modPos(a - b, 40961);
        else if (inst.op === BLIND_OPC.MUL) a = modPos(a * b, 40961);
        else if (inst.op === BLIND_OPC.ADDI) a = modPos(a + (inst.imm ?? 0), 40961);
      }
      return a;
    });

  for (const [label, wire, insts] of [['Prog1', wire1, prog1], ['Prog2', wire2, prog2]]) {
    const res = await executeBlindOpcodeTapeOnHost({
      host,
      programId: aluProgId,
      clientId: 'trustnet-tier3',
      regACt,
      regBCt,
      tape: deserializeBlindOpcodeTape(wire),
      refreshFn: (ct, cyc) =>
        runOneRoundThresholdRefresh(committee, cyc % 2 === 0 ? [1, 2] : [2, 3], ct, committee.networkPk, {
          cpuSimd: nativeSimd,
          seedOffset: cyc + 30
        })
    });
    assert.equal(res.cyclesExecuted, 4);
    assert.equal(res.refreshCount, 3);
    const dec = runThresholdDecrypt(committee, [1, 3], res.outCt, { cpuSimd: nativeSimd });
    const ref = runAluRef(insts, regAVals, regBVals);
    for (let i = 0; i < regAVals.length; i++) {
      assert.equal(dec[i], ref[i], `Tier 3 ${label} mismatch at slot ${i}`);
    }
  }
  console.log('   [PASS] Tier 3 Blind Encrypted Opcode ALU: 4-cycle hidden opcode streams exact 0-error');
  host.destroy();
});

// ============================================================================
// TEST 6: Owner-Veto Hybrid Mode (Even 100% Trustnet Collusion Cannot Decrypt)
// ============================================================================

test('6. Owner-Veto Hybrid mode: 100% trustnet collusion blocked without owner share; owner + 2/3 succeeds', async () => {
  const nativeSimd = await loadNativeCpuSimd();
  const committee = buildCommittee({
    peerIds: [1, 2, 3],
    thresholdT: 2,
    epochId: 41,
    securityBits: 128,
    includeOwnerVeto: true,
    cpuSimd: nativeSimd
  });

  const secretVals = [101, 202, 303, 404, 505, 606, 707, 808];
  const ct = thresholdPublicKeyEncrypt(committee.networkPk, secretVals, { cpuSimd: nativeSimd });

  // Attack: ALL 3 of 3 trustnet peers collude (100% of trustnet) WITHOUT owner veto share
  const colludedAttempt = runThresholdDecrypt(committee, [1, 2, 3], ct, {
    includeOwner: false,
    cpuSimd: nativeSimd
  });
  let leaked = 0;
  for (let i = 0; i < secretVals.length; i++) {
    if (colludedAttempt[i] === secretVals[i]) leaked++;
  }
  assert.ok(leaked < secretVals.length, '100% trustnet collusion must not decrypt without owner veto share');

  // Legitimate refresh + decrypt with Owner + any 2 of 3 trustnet peers ({1, 3})
  const refreshed = runOneRoundThresholdRefresh(committee, [1, 3], ct, committee.networkPk, {
    includeOwner: true,
    cpuSimd: nativeSimd
  });
  const dec = runThresholdDecrypt(committee, [2, 3], refreshed, {
    includeOwner: true,
    cpuSimd: nativeSimd
  });
  for (let i = 0; i < secretVals.length; i++) {
    assert.equal(dec[i], secretVals[i], `Owner-veto refresh+decrypt mismatch at slot ${i}`);
  }
  console.log('   [PASS] Owner-Veto Hybrid mode verified: 100% trustnet collusion blocked, owner+2/3 exact');
});

// ============================================================================
// TEST 7: IPv6-MTU-Safe 1200B Frequency-Band UDP Mesh + Ephemeral Routers (N=4096 & 256-bit N=8192)
// ============================================================================

test('7. IPv6 1200B Frequency-Band UDP Mesh + Dynamic Ephemeral Routers + 256-bit PQ N=8192 Refresh', async () => {
  const nativeSimd = await loadNativeCpuSimd();

  // Part A: Full 1-round threshold refresh routed over 1200B IPv6 UDP BandFrames with dynamic routers
  const committee128 = buildCommittee({
    peerIds: [1, 2, 3],
    thresholdT: 2,
    epochId: 51,
    securityBits: 128,
    cpuSimd: nativeSimd
  });
  const vals128 = [42, 1337, 9999, 12345, 7, 88];
  const ct128 = thresholdPublicKeyEncrypt(committee128.networkPk, vals128, { cpuSimd: nativeSimd });

  const mesh = createEphemeralBandMeshSimulator({ reorderUdp: true, cpuSimd: nativeSimd });
  const receivedShares = [];

  mesh.registerNode('cloud-host', {
    roles: NODE_ROLE_HINTS.COMPUTE,
    onDeliver: ({ header, payload }) => {
      if (header.msgKind === BAND_MSG_KIND.REFRESH_SHARE) {
        receivedShares.push(deserializeRefreshShare(payload));
      }
    }
  });
  mesh.registerNode('peer-A', { roles: NODE_ROLE_HINTS.COMMITTEE | NODE_ROLE_HINTS.EPHEMERAL_ROUTER });
  mesh.registerNode('peer-B', { roles: NODE_ROLE_HINTS.COMMITTEE | NODE_ROLE_HINTS.EPHEMERAL_ROUTER });

  const activeIds = [1, 3];
  const padSeed = new Uint8Array(32).fill(0xab);
  let framesSent = 0;

  // Peer 1 routes through ephemeral router [peer-A -> peer-B] -> cloud-host
  const sh1 = thresholdRefreshShare({
    ct: ct128,
    peerShare: committee128.peerShares.get(1),
    activePeerIds: activeIds,
    targetPk: committee128.networkPk,
    cpuSimd: nativeSimd
  });
  framesSent += mesh.sendPayloadViaEphemeralRouters({
    payload: serializeRefreshShare(sh1),
    msgKind: BAND_MSG_KIND.REFRESH_SHARE,
    destNodeId: 'cloud-host',
    routerNodeIds: ['peer-A', 'peer-B'],
    startBandId: 100n,
    epochId: 51n,
    sessionId: 1001n,
    padSeed32: padSeed
  });

  // Peer 3 routes through [peer-B -> peer-A] -> cloud-host on higher frequency band 200
  const sh3 = thresholdRefreshShare({
    ct: ct128,
    peerShare: committee128.peerShares.get(3),
    activePeerIds: activeIds,
    targetPk: committee128.networkPk,
    cpuSimd: nativeSimd
  });
  framesSent += mesh.sendPayloadViaEphemeralRouters({
    payload: serializeRefreshShare(sh3),
    msgKind: BAND_MSG_KIND.REFRESH_SHARE,
    destNodeId: 'cloud-host',
    routerNodeIds: ['peer-B', 'peer-A'],
    startBandId: 200n,
    epochId: 51n,
    sessionId: 2002n,
    padSeed32: padSeed
  });

  const stats = mesh.drainAllBands({ padSeed32: padSeed });
  assert.equal(receivedShares.length, 2, 'Cloud host must reassemble both multi-hop UDP refresh shares');
  assert.ok(stats.relayedFrameCount > 0, 'Ephemeral routers must relay multi-hop frames');

  // Verify every single UDP frame observed on every node was constant 1200B <= 1232B IPv6 MTU
  for (const nid of ['cloud-host', 'peer-A', 'peer-B']) {
    const sizes = Array.from(mesh.getNode(nid).observedFrameSizes);
    assert.deepEqual(sizes, [NUMERAK_BAND_FRAME_BYTES], `Node ${nid} observed non-uniform frame size`);
    assert.ok(NUMERAK_BAND_FRAME_BYTES <= NUMERAK_IPV6_UDP_SAFE_PAYLOAD);
  }

  // Finalize refreshed ciphertext on cloud host from reassembled UDP shares & verify exact decryption
  const refreshed128 = thresholdFinalizeRefresh({
    ct: ct128,
    refreshShares: receivedShares,
    cpuSimd: nativeSimd
  });
  const dec128 = runThresholdDecrypt(committee128, [2, 3], refreshed128, { cpuSimd: nativeSimd });
  for (let i = 0; i < vals128.length; i++) {
    assert.equal(dec128[i], vals128[i], `UDP mesh threshold refresh mismatch at slot ${i}`);
  }

  // Dynamic ephemeral router exit: peer-A turns OFF router mode mid-operation -> relay silently stops
  mesh.setNodeRoles('peer-A', NODE_ROLE_HINTS.COMMITTEE);
  assert.throws(
    () =>
      mesh.sendPayloadViaEphemeralRouters({
        payload: new Uint8Array([1, 2, 3, 4]),
        msgKind: BAND_MSG_KIND.REFRESH_SHARE,
        destNodeId: 'cloud-host',
        routerNodeIds: ['peer-A'],
        startBandId: 300n
      }),
    'Node that left EPHEMERAL_ROUTER mode must reject new relay routing'
  );

  // Part B: 256-bit+ PQ (N = 8192, t = 163841) 2-of-3 Threshold Refresh end-to-end
  const committee256 = buildCommittee({
    peerIds: [1, 2, 3],
    thresholdT: 2,
    epochId: 8192,
    securityBits: 256,
    cpuSimd: nativeSimd
  });
  assert.equal(committee256.networkPk.N, SDK_RING_N_256);
  const vals256 = [123456, 77777, 1, 163840, 40961, 8192];
  const ct256 = thresholdPublicKeyEncrypt(committee256.networkPk, vals256, { cpuSimd: nativeSimd });
  const t0 = performance.now();
  const ref256 = runOneRoundThresholdRefresh(committee256, [1, 3], ct256, committee256.networkPk, {
    cpuSimd: nativeSimd
  });
  const ms256 = performance.now() - t0;
  const dec256 = runThresholdDecrypt(committee256, [1, 2], ref256, { cpuSimd: nativeSimd });
  for (let i = 0; i < vals256.length; i++) {
    assert.equal(dec256[i], vals256[i], `256-bit PQ N=8192 refresh mismatch at slot ${i}`);
  }
  console.log(
    `   [PASS] IPv6 1200B UDP Band Mesh (${framesSent} entry frames, ${stats.relayedFrameCount} relayed) + 256-bit PQ N=8192 2-of-3 refresh: ${ms256.toFixed(2)} ms`
  );
});
