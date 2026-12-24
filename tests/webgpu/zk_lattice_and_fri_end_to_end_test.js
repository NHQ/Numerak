/**
 * End-to-End Verification Suite: Post-Quantum Lattice-Native ZK (`zk-lattice`) &
 * Transparent Post-Quantum FRI-AIR ZK-STARK (`zk-fri`) Primitives.
 *
 * Verifies:
 *  - Strict separation from local PBS, KEM bootstrap, WGSL, and node:* imports
 *  - 3-way 0-ULP bit-exact parity (`JS == WASM simd128 == Native Multi-Core Rust core::simd`)
 *  - Verifiable Feldman-RLWE Shamir DKG (catches Byzantine dealers)
 *  - Rejection-sampled well-formed RLWE encryption ZK proofs
 *  - Byzantine-secure 4-equation 1-round Threshold Refresh & Proxy Key-Switch proofs (identifiable abort)
 *  - Complete transparent ZK FRI-AIR proofs (quadratic state transition + bit-decomposed range proof)
 *  - Adversarial forgery rejection & 1200-byte IPv6 UDP BandFrame multi-hop ephemeral router transport
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { loadNativeCpuSimd, loadWasmCpuSimd } from '../../engine/NumerakCpuSimd.js';
import {
  clientKeygen,
  clientSimdDecrypt,
  SDK_RING_N_128
} from '../../crypto/sdk/FheClientCore.js';
import {
  NUMERAK_IPV6_UDP_SAFE_PAYLOAD,
  NUMERAK_BAND_FRAME_BYTES,
  BAND_MSG_KIND,
  NODE_ROLE_HINTS,
  deriveThresholdCrs,
  thresholdCombinePublicKey,
  clientPublicKeyFromSecret,
  thresholdFinalizeRefresh,
  createEphemeralBandMeshSimulator
} from '../../distributions/fhe-sdk.threshold.js';
import {
  DISTRIBUTION_META as ZK_LAT_META,
  deriveSparseTernaryChallenge,
  zkSparseTernaryMulRns3,
  zkCheckCenteredInfNormRns3,
  zkLinearVerifyRns3,
  zkDealVerifiableShamirShares,
  zkVerifyShamirEvaluation,
  zkAssembleVerifiablePeerShare,
  zkVerifyPkShare,
  zkEncryptWithProof,
  zkVerifyRlweEncryption,
  zkCreateAuditableRefreshShare,
  zkVerifyThresholdRefreshShare,
  serializeZkLatticeProof,
  deserializeZkLatticeProof
} from '../../distributions/fhe-sdk.zk-lattice.js';
import {
  DISTRIBUTION_META as ZK_FRI_META,
  ZK_FRI_P,
  ZK_FRI_GEN,
  fpAdd,
  fpMul,
  fpNorm,
  zkFpNttForward,
  zkFpNttInverse,
  zkFpCosetEvalBatch,
  zkBuildMerkleTreeFromRows,
  zkFriFoldLayerFp4,
  defineZkAirProgram,
  zkFriProve,
  zkFriVerify,
  serializeZkFriProof,
  deserializeZkFriProof
} from '../../distributions/fhe-sdk.zk-fri.js';

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const performance = globalThis.performance ?? { now: () => Date.now() };

// ============================================================================
// TEST 1: Strict Separation & Zero-WGSL Isolation Audit
// ============================================================================

test('1. Strict separation: zk-lattice and zk-fri are PQ, zero-trusted-setup, zero-WGSL, zero-PBS', async () => {
  assert.equal(ZK_LAT_META.postQuantum, true);
  assert.equal(ZK_LAT_META.trustedSetup, false);
  assert.equal(ZK_LAT_META.includesLocalPbsBootstrap, false);
  assert.equal(ZK_LAT_META.includesWgsl, false);

  assert.equal(ZK_FRI_META.postQuantum, true);
  assert.equal(ZK_FRI_META.trustedSetup, false);
  assert.equal(ZK_FRI_META.includesLocalPbsBootstrap, false);
  assert.equal(ZK_FRI_META.includesWgsl, false);

  const files = [
    'crypto/sdk/ZkLatticePrimitives.js',
    'crypto/sdk/ZkFriPrimitives.js',
    'distributions/fhe-sdk.zk-lattice.js',
    'distributions/fhe-sdk.zk-fri.js'
  ];
  for (const rel of files) {
    const src = await fs.readFile(path.join(ROOT_DIR, rel), 'utf8');
    assert.ok(!/from\s+['"][^'"]*GoldenHomomorphicArithmetic/.test(src), `${rel} must not import local PBS`);
    assert.ok(!/from\s+['"][^'"]*GoldenHE128/.test(src), `${rel} must not import GoldenHE128`);
    assert.ok(!src.includes('@compute @workgroup_size'), `${rel} must not embed WGSL`);
    assert.ok(!/from\s+['"]node:/.test(src), `${rel} must remain isomorphic with zero node:* imports`);
  }
});

// ============================================================================
// TEST 2: zk-lattice 3-Way 0-ULP Parity (JS == WASM simd128 == Native Rust)
// ============================================================================

test('2. zk-lattice 3-way 0-ULP parity (JS == WASM simd128 == Native Rust)', async () => {
  const nativeSimd = await loadNativeCpuSimd();
  const wasmSimd = await loadWasmCpuSimd();
  const N = SDK_RING_N_128;

  const crs = deriveThresholdCrs({ epochId: 99, N, cpuSimd: nativeSimd });
  const target = deriveThresholdCrs({ epochId: 100, N, cpuSimd: nativeSimd }).aLimbs;
  const ze = [new Uint32Array(N).fill(17), new Uint32Array(N).fill(17), new Uint32Array(N).fill(17)];
  const chal = deriveSparseTernaryChallenge(new Uint8Array(32).fill(0x55), N, 36);

  const mulJs = zkSparseTernaryMulRns3(crs.aLimbs, chal.cIdx, chal.cSgn, N, null);
  const mulWasm = zkSparseTernaryMulRns3(crs.aLimbs, chal.cIdx, chal.cSgn, N, wasmSimd);
  const mulNat = zkSparseTernaryMulRns3(crs.aLimbs, chal.cIdx, chal.cSgn, N, nativeSimd);

  const wJs = zkLinearVerifyRns3(crs.aLimbs, crs.aHat, ze, chal.cIdx, chal.cSgn, target, false, N, null);
  const wWasm = zkLinearVerifyRns3(crs.aLimbs, crs.aHat, ze, chal.cIdx, chal.cSgn, target, false, N, wasmSimd);
  const wNat = zkLinearVerifyRns3(crs.aLimbs, crs.aHat, ze, chal.cIdx, chal.cSgn, target, false, N, nativeSimd);

  for (let l = 0; l < 3; l++) {
    assert.deepEqual(mulWasm[l], mulJs[l], `WASM sparse ternary mul limb ${l} mismatch`);
    assert.deepEqual(mulNat[l], mulJs[l], `Native sparse ternary mul limb ${l} mismatch`);
    assert.deepEqual(wWasm[l], wJs[l], `WASM linear verify limb ${l} mismatch`);
    assert.deepEqual(wNat[l], wJs[l], `Native linear verify limb ${l} mismatch`);
  }

  // Exact infinity-norm check parity across all 3 backends
  for (const simd of [null, wasmSimd, nativeSimd]) {
    assert.equal(zkCheckCenteredInfNormRns3(ze, 17n, N, simd), true);
    assert.equal(zkCheckCenteredInfNormRns3(ze, 16n, N, simd), false);
  }
});

// ============================================================================
// TEST 3: Phase 1A — Verifiable Feldman-RLWE Shamir DKG & Byzantine Dealer Catch
// ============================================================================

test('3. Phase 1A: Verifiable Feldman-RLWE 3-of-5 Shamir DKG catches Byzantine dealers & verifies pkShare ZK', async () => {
  const nativeSimd = await loadNativeCpuSimd();
  const peerIds = [1, 2, 3, 4, 5];
  const epochId = 77;
  const pkCrs = deriveThresholdCrs({ epochId, securityBits: 128, cpuSimd: nativeSimd });

  const deals = peerIds.map((pid, idx) =>
    zkDealVerifiableShamirShares({
      dealerId: pid,
      allPeerIds: peerIds,
      thresholdT: 3,
      epochId,
      securityBits: 128,
      seed32: new Uint8Array(32).fill(11 + idx * 17),
      cpuSimd: nativeSimd
    })
  );

  // Verify every dealer's pkShare ZK proof (including binary wire roundtrip)
  for (const deal of deals) {
    const wire = serializeZkLatticeProof(deal.pkShareProof);
    const decoded = deserializeZkLatticeProof(wire);
    assert.equal(
      zkVerifyPkShare({ aCrs: pkCrs.aLimbs, pkShareB: deal.pkShare.b, proof: decoded, cpuSimd: nativeSimd }),
      true,
      `Honest dealer ${deal.dealerId} pkShare ZK proof failed`
    );
  }

  // Tamper 1 coefficient of dealer 2's Shamir evaluation addressed to peer 4 -> must catch immediately
  const poisonedEval = deals[1].evaluationsByPeer.get(4);
  const badLimbs = [
    new Uint32Array(poisonedEval.limbs[0]),
    new Uint32Array(poisonedEval.limbs[1]),
    new Uint32Array(poisonedEval.limbs[2])
  ];
  badLimbs[0][13] = (badLimbs[0][13] + 1) % 1073479681;
  assert.equal(
    zkVerifyShamirEvaluation({
      evaluation: { ...poisonedEval, limbs: badLimbs },
      coeffCommitments: deals[1].coeffCommitments,
      epochId,
      cpuSimd: nativeSimd
    }),
    false,
    'Byzantine dealer sending 1-coeff poisoned Shamir evaluation must be rejected'
  );

  // Honest assembly for peer 4 succeeds cleanly
  const allCommitments = deals.map((d) => d.coeffCommitments);
  const peer4Share = zkAssembleVerifiablePeerShare({
    peerId: 4,
    receivedEvaluations: deals.map((d) => d.evaluationsByPeer.get(4)),
    allDealerCommitments: allCommitments,
    epochId,
    cpuSimd: nativeSimd
  });
  assert.equal(peer4Share.peerId, 4);
  assert.equal(peer4Share.publicCommitment.peerId, 4);
});

// ============================================================================
// TEST 4: Phase 1B — Well-Formed RLWE Public-Key Encryption ZK Proof
// ============================================================================

test('4. Phase 1B: Well-formed RLWE public-key encryption ZK proof (honest pass + forgery reject)', async () => {
  const nativeSimd = await loadNativeCpuSimd();
  const peerIds = [1, 2, 3];
  const deals = peerIds.map((pid, idx) =>
    zkDealVerifiableShamirShares({
      dealerId: pid,
      allPeerIds: peerIds,
      thresholdT: 2,
      epochId: 88,
      seed32: new Uint8Array(32).fill(31 + idx * 19),
      cpuSimd: nativeSimd
    })
  );
  const netPk = thresholdCombinePublicKey({
    epochId: 88,
    pkShares: deals.map((d) => d.pkShare),
    cpuSimd: nativeSimd
  });

  const t0 = performance.now();
  const { ct, proof } = zkEncryptWithProof(netPk, [12, 34, 56, 78, 90, 123], {
    seed32: new Uint8Array(32).fill(99),
    cpuSimd: nativeSimd
  });
  const proveMs = performance.now() - t0;

  const wire = serializeZkLatticeProof(proof);
  const decoded = deserializeZkLatticeProof(wire);

  const t1 = performance.now();
  const ok = zkVerifyRlweEncryption({ pk: netPk, ct, proof: decoded, cpuSimd: nativeSimd });
  const verifyMs = performance.now() - t1;
  assert.equal(ok, true, 'Honest RLWE encryption ZK proof must verify');

  // Forgery 1: tamper ciphertext ct.b by +1
  const badB = [new Uint32Array(ct.b[0]), new Uint32Array(ct.b[1]), new Uint32Array(ct.b[2])];
  badB[0][0] = (badB[0][0] + 1) % 1073479681;
  assert.equal(
    zkVerifyRlweEncryption({ pk: netPk, ct: { ...ct, b: badB }, proof: decoded, cpuSimd: nativeSimd }),
    false,
    'Tampered ciphertext must fail RLWE encryption ZK verification'
  );

  // Forgery 2: tamper proof response zU
  const badZU = [new Uint32Array(decoded.zU[0]), new Uint32Array(decoded.zU[1]), new Uint32Array(decoded.zU[2])];
  badZU[0][5] = (badZU[0][5] + 7) % 1073479681;
  assert.equal(
    zkVerifyRlweEncryption({ pk: netPk, ct, proof: { ...decoded, zU: badZU }, cpuSimd: nativeSimd }),
    false,
    'Tampered zU response must fail RLWE encryption ZK verification'
  );

  console.log(
    `   [PASS] zk-lattice RLWE Enc ZK: prove=${proveMs.toFixed(2)} ms (${proof.attempts} att) | verify=${verifyMs.toFixed(2)} ms | wire=${(wire.byteLength / 1024).toFixed(1)} KB`
  );
});

// ============================================================================
// TEST 5: Phase 1C — Byzantine-Secure 1-Round Threshold Refresh & Proxy Key-Switch
// ============================================================================

test('5. Phase 1C: Byzantine-secure 4-equation Threshold Refresh ZK catches cheaters before aggregation', async () => {
  const nativeSimd = await loadNativeCpuSimd();
  const peerIds = [1, 2, 3, 4, 5];
  const epochId = 101;
  const deals = peerIds.map((pid, idx) =>
    zkDealVerifiableShamirShares({
      dealerId: pid,
      allPeerIds: peerIds,
      thresholdT: 3,
      epochId,
      seed32: new Uint8Array(32).fill(61 + idx * 13),
      cpuSimd: nativeSimd
    })
  );
  const allCommitments = deals.map((d) => d.coeffCommitments);
  const peerShares = new Map();
  for (const pid of peerIds) {
    peerShares.set(
      pid,
      zkAssembleVerifiablePeerShare({
        peerId: pid,
        receivedEvaluations: deals.map((d) => d.evaluationsByPeer.get(pid)),
        allDealerCommitments: allCommitments,
        epochId,
        cpuSimd: nativeSimd
      })
    );
  }
  const netPk = thresholdCombinePublicKey({
    epochId,
    pkShares: deals.map((d) => d.pkShare),
    cpuSimd: nativeSimd
  });

  // Encrypt message under netPk and proxy key-switch to end client's clientPk via subset {2, 4, 5}
  const vals = [77, 155, 311, 622, 1244, 2488, 4976, 9952];
  const { ct } = zkEncryptWithProof(netPk, vals, { cpuSimd: nativeSimd });
  const clientSk = clientKeygen({ securityBits: 128, seed32: new Uint8Array(32).fill(222), cpuSimd: nativeSimd });
  const clientPk = clientPublicKeyFromSecret(clientSk, { cpuSimd: nativeSimd });

  const activeIds = [2, 4, 5];
  const bundles = [];
  let totalProveMs = 0;
  let totalVerifyMs = 0;

  for (const pid of activeIds) {
    const ps = peerShares.get(pid);
    const t0 = performance.now();
    const aud = zkCreateAuditableRefreshShare({
      ct,
      verifiablePeerShare: ps,
      activePeerIds: activeIds,
      targetPk: clientPk,
      smudgeBits: 54,
      seed32: new Uint8Array(32).fill(140 + pid * 7),
      cpuSimd: nativeSimd
    });
    totalProveMs += performance.now() - t0;

    const wire = serializeZkLatticeProof(aud.proof);
    const decodedProof = deserializeZkLatticeProof(wire);

    const t1 = performance.now();
    const ok = zkVerifyThresholdRefreshShare({
      ct,
      refreshShare: aud.refreshShare,
      peerCommitment: ps.publicCommitment,
      activePeerIds: activeIds,
      targetPk: clientPk,
      proof: decodedProof,
      cpuSimd: nativeSimd
    });
    totalVerifyMs += performance.now() - t1;
    assert.equal(ok, true, `Honest peer ${pid} refresh ZK proof failed`);
    bundles.push({ aud, decodedProof, ps });
  }

  // Byzantine Attack 1: peer 4 poisons 1 coefficient of h_j -> caught immediately
  const victim = bundles[1];
  const badH = [
    new Uint32Array(victim.aud.refreshShare.h[0]),
    new Uint32Array(victim.aud.refreshShare.h[1]),
    new Uint32Array(victim.aud.refreshShare.h[2])
  ];
  badH[0][42] = (badH[0][42] + 1) % 1073479681;
  assert.equal(
    zkVerifyThresholdRefreshShare({
      ct,
      refreshShare: { ...victim.aud.refreshShare, h: badH },
      peerCommitment: victim.ps.publicCommitment,
      activePeerIds: activeIds,
      targetPk: clientPk,
      proof: victim.decodedProof,
      cpuSimd: nativeSimd
    }),
    false,
    'Byzantine peer poisoning h_j must be caught before aggregation'
  );

  // Byzantine Attack 2: peer 4 swaps maskCt with another peer's maskCt (mismatched mask r_j)
  assert.equal(
    zkVerifyThresholdRefreshShare({
      ct,
      refreshShare: { ...victim.aud.refreshShare, maskCt: bundles[0].aud.refreshShare.maskCt },
      peerCommitment: victim.ps.publicCommitment,
      activePeerIds: activeIds,
      targetPk: clientPk,
      proof: victim.decodedProof,
      cpuSimd: nativeSimd
    }),
    false,
    'Byzantine peer swapping maskCt must be caught before aggregation'
  );

  // Byzantine Attack 3: wrong peer commitment V_k (key-share mismatch)
  assert.equal(
    zkVerifyThresholdRefreshShare({
      ct,
      refreshShare: victim.aud.refreshShare,
      peerCommitment: { ...bundles[0].ps.publicCommitment, peerId: victim.ps.peerId },
      activePeerIds: activeIds,
      targetPk: clientPk,
      proof: victim.decodedProof,
      cpuSimd: nativeSimd
    }),
    false,
    'Mismatched share commitment V_j must be rejected'
  );

  // Aggregate ONLY verified shares -> end client decrypts exact values
  const clientCt = thresholdFinalizeRefresh({
    ct,
    refreshShares: bundles.map((b) => b.aud.refreshShare),
    cpuSimd: nativeSimd
  });
  const dec = clientSimdDecrypt(clientSk, clientCt, { cpuSimd: nativeSimd });
  for (let i = 0; i < vals.length; i++) {
    assert.equal(dec[i], vals[i], `Byzantine-verified Proxy Key-Switch mismatch at slot ${i}`);
  }
  console.log(
    `   [PASS] Byzantine 3-of-5 Refresh ZK (4-eq): prove=${(totalProveMs / 3).toFixed(2)} ms/peer | verify=${(totalVerifyMs / 3).toFixed(2)} ms/peer`
  );
});

// ============================================================================
// TEST 6: zk-fri 3-Way 0-ULP Parity (JS == WASM simd128 == Native Rust)
// ============================================================================

test('6. zk-fri 3-way 0-ULP parity (JS == WASM simd128 == Native Rust) on NTT, LDE, Merkle & FRI Fold', async () => {
  const nativeSimd = await loadNativeCpuSimd();
  const wasmSimd = await loadWasmCpuSimd();

  // 1. Cyclic F_p NTT + Coset LDE parity
  const polyLen = 128;
  const ldeLen = 1024;
  const cols = [new Uint32Array(polyLen), new Uint32Array(polyLen)];
  for (let i = 0; i < polyLen; i++) {
    cols[0][i] = (i * 2654435 + 17) % ZK_FRI_P;
    cols[1][i] = (i * 1597334 + 91) % ZK_FRI_P;
  }
  const nttJs = zkFpNttForward(cols[0], null);
  const nttWasm = zkFpNttForward(cols[0], wasmSimd);
  const nttNat = zkFpNttForward(cols[0], nativeSimd);
  assert.deepEqual(nttWasm, nttJs);
  assert.deepEqual(nttNat, nttJs);
  assert.deepEqual(zkFpNttInverse(nttNat, nativeSimd), cols[0]);

  const ldeJs = zkFpCosetEvalBatch(cols, polyLen, ldeLen, ZK_FRI_GEN, null);
  const ldeWasm = zkFpCosetEvalBatch(cols, polyLen, ldeLen, ZK_FRI_GEN, wasmSimd);
  const ldeNat = zkFpCosetEvalBatch(cols, polyLen, ldeLen, ZK_FRI_GEN, nativeSimd);
  assert.deepEqual(ldeWasm[0], ldeJs[0]);
  assert.deepEqual(ldeNat[1], ldeJs[1]);

  // 2. Golden-Sponge-512 Merkle tree root parity
  const rowsFlat = new Uint32Array(ldeLen * 2);
  for (let i = 0; i < ldeLen; i++) {
    rowsFlat[i * 2] = ldeJs[0][i];
    rowsFlat[i * 2 + 1] = ldeJs[1][i];
  }
  const mJs = zkBuildMerkleTreeFromRows(rowsFlat, 2, ldeLen, null);
  const mWasm = zkBuildMerkleTreeFromRows(rowsFlat, 2, ldeLen, wasmSimd);
  const mNat = zkBuildMerkleTreeFromRows(rowsFlat, 2, ldeLen, nativeSimd);
  assert.deepEqual(mWasm.root, mJs.root, 'WASM Golden-Sponge-512 Merkle root mismatch');
  assert.deepEqual(mNat.root, mJs.root, 'Native Rust Golden-Sponge-512 Merkle root mismatch');

  // 3. FRI layer folding over F_{p^4} parity
  const evals = new Uint32Array(ldeLen * 4);
  for (let i = 0; i < evals.length; i++) evals[i] = (i * 9973 + 5) % ZK_FRI_P;
  const beta = [12345, 67890, 111213, 141516];
  const fJs = zkFriFoldLayerFp4(evals, beta, ZK_FRI_GEN, ldeLen, null);
  const fWasm = zkFriFoldLayerFp4(evals, beta, ZK_FRI_GEN, ldeLen, wasmSimd);
  const fNat = zkFriFoldLayerFp4(evals, beta, ZK_FRI_GEN, ldeLen, nativeSimd);
  assert.deepEqual(fWasm, fJs, 'WASM FRI fold mismatch');
  assert.deepEqual(fNat, fJs, 'Native Rust FRI fold mismatch');
});

// ============================================================================
// TEST 7: Phase 2 — Transparent Zero-Knowledge FRI-AIR Proofs (2 Circuits + Forgery Reject)
// ============================================================================

test('7. Phase 2: Transparent ZK FRI-AIR proofs (quadratic trace + private 8-bit range proof + forgery checks)', async () => {
  const nativeSimd = await loadNativeCpuSimd();

  // --- Circuit A: Private Quadratic State Transition (N=128, blowup=16, 40 queries = 120-bit soundness) ---
  // a_{i+1} = b_i,  b_{i+1} = a_i + b_i^2 + 3 (mod q_0); public output = b_{127} (secret initial (a_0, b_0))
  const quadAir = defineZkAirProgram('numerak-quad-state-air-v1', {
    numCols: 2,
    maxConstraintDegree: 2,
    transitionConstraints: [
      (cur, next, ops) => ops.sub(next[0], cur[1]),
      (cur, next, ops) => ops.sub(next[1], ops.add(ops.add(cur[0], ops.mul(cur[1], cur[1])), ops.const(3)))
    ],
    boundaryConstraints: (pub) => [{ col: 1, row: pub.lastRow, value: pub.finalB }]
  });

  const N1 = 128;
  const colA = new Uint32Array(N1);
  const colB = new Uint32Array(N1);
  colA[0] = 42; // Secret witness seed a_0
  colB[0] = 17; // Secret witness seed b_0
  for (let i = 0; i < N1 - 1; i++) {
    colA[i + 1] = colB[i];
    colB[i + 1] = fpAdd(fpAdd(colA[i], fpMul(colB[i], colB[i])), 3);
  }
  const pub1 = { lastRow: N1 - 1, finalB: colB[N1 - 1] };

  const t0 = performance.now();
  const proof1 = zkFriProve(quadAir, [colA, colB], pub1, {
    blowup: 16,
    numQueries: 40,
    zkBlind: true,
    seed32: new Uint8Array(32).fill(7),
    cpuSimd: nativeSimd
  });
  const proveMs = performance.now() - t0;
  const wire1 = serializeZkFriProof(proof1);
  const decProof1 = deserializeZkFriProof(wire1);

  const t1 = performance.now();
  const verified1 = zkFriVerify(quadAir, decProof1, pub1);
  const verifyMs = performance.now() - t1;
  assert.equal(verified1, true, 'Honest 128-row quadratic ZK FRI-AIR proof must verify');

  // Verify ZK blinding randomizes traceRoot across two proofs of the exact same witness
  const proof1b = zkFriProve(quadAir, [colA, colB], pub1, {
    blowup: 16,
    numQueries: 40,
    zkBlind: true,
    seed32: new Uint8Array(32).fill(8),
    cpuSimd: nativeSimd
  });
  assert.notDeepEqual(proof1b.traceRoot, proof1.traceRoot, 'ZK blinding must randomize trace commitment');
  assert.equal(zkFriVerify(quadAir, proof1b, pub1), true);

  // Forgery Check 1: wrong public output
  assert.equal(zkFriVerify(quadAir, decProof1, { lastRow: N1 - 1, finalB: (pub1.finalB + 1) % ZK_FRI_P }), false);
  // Forgery Check 2: tampered OOD evaluation
  const badOod = decProof1.oodTraceCur.map((e, i) => (i === 0 ? [(e[0] + 1) % ZK_FRI_P, e[1], e[2], e[3]] : e));
  assert.equal(zkFriVerify(quadAir, { ...decProof1, oodTraceCur: badOod }, pub1), false);
  // Forgery Check 3: tampered trace query leaf
  const badQ = decProof1.queries.map((q, i) => {
    if (i !== 0) return q;
    const tr = new Uint32Array(q.traceRow);
    tr[0] = (tr[0] + 1) % ZK_FRI_P;
    return { ...q, traceRow: tr };
  });
  assert.equal(zkFriVerify(quadAir, { ...decProof1, queries: badQ }, pub1), false);
  // Forgery Check 4: tampered FRI layer folded sibling
  const badFriQ = decProof1.queries.map((q, i) => {
    if (i !== 0) return q;
    const ops = q.friOpenings.map((op, r) => {
      if (r !== 0) return op;
      const pr = new Uint32Array(op.pairRow);
      pr[0] = (pr[0] + 1) % ZK_FRI_P;
      return { ...op, pairRow: pr };
    });
    return { ...q, friOpenings: ops };
  });
  assert.equal(zkFriVerify(quadAir, { ...decProof1, queries: badFriQ }, pub1), false);
  // Forgery Check 5: violated witness transition row rejected at prove time
  const badColB = new Uint32Array(colB);
  badColB[5] = (badColB[5] + 1) % ZK_FRI_P;
  assert.throws(
    () => zkFriProve(quadAir, [colA, badColB], pub1, { blowup: 16, numQueries: 40, cpuSimd: nativeSimd }),
    /AIR constraint violated/
  );

  // --- Circuit B: Private 8-Bit Range-Checked Arithmetic Claim (x in [0, 255], x^2 + y = pubSum) ---
  // Columns: [0: bit b_i in {0,1}, 1: acc_i (binary reconstruction), 2: secret y (const), 3: running check]
  // Row 0..7 shifts 8 bits into acc_8 = x; every row checks b_i * (b_i - 1) == 0 and y_{i+1} == y_i;
  // Row 8 pins acc_8^2 + y_8 == pubSum via col 3 = acc_i^2 + y_i
  const rangeAir = defineZkAirProgram('numerak-private-range8-sum-air-v1', {
    numCols: 4,
    maxConstraintDegree: 2,
    everyRowConstraints: [
      // b_i * (b_i - 1) == 0 on ALL rows
      (cur, ops) => ops.mul(cur[0], ops.sub(cur[0], ops.const(1))),
      // col[3] == acc_i^2 + y_i on ALL rows
      (cur, ops) => ops.sub(cur[3], ops.add(ops.mul(cur[1], cur[1]), cur[2]))
    ],
    transitionConstraints: [
      // acc_{i+1} = 2 * acc_i + b_i
      (cur, next, ops) => ops.sub(next[1], ops.add(ops.add(cur[1], cur[1]), cur[0])),
      // y_{i+1} = y_i
      (cur, next, ops) => ops.sub(next[2], cur[2])
    ],
    boundaryConstraints: (pub) => [
      { col: 1, row: 0, value: 0 },           // acc_0 = 0
      { col: 3, row: 8, value: pub.pubSum }   // x^2 + y == pubSum after 8 bits (guarantees x in [0, 255])
    ]
  });

  const N2 = 64;
  const secretX = 197; // 0b11000101 in [0, 255]
  const secretY = 54321;
  const cBit = new Uint32Array(N2);
  const cAcc = new Uint32Array(N2);
  const cY = new Uint32Array(N2);
  const cCheck = new Uint32Array(N2);
  for (let i = 0; i < 8; i++) cBit[i] = (secretX >>> (7 - i)) & 1;
  for (let i = 0; i < N2; i++) {
    cY[i] = secretY;
    if (i > 0) cAcc[i] = fpAdd(fpAdd(cAcc[i - 1], cAcc[i - 1]), cBit[i - 1]);
    cCheck[i] = fpAdd(fpMul(cAcc[i], cAcc[i]), cY[i]);
  }
  assert.equal(cAcc[8], secretX);
  const pubRange = { pubSum: fpNorm(secretX * secretX + secretY) };
  const rangeProof = zkFriProve(rangeAir, [cBit, cAcc, cY, cCheck], pubRange, {
    blowup: 16,
    numQueries: 40,
    zkBlind: true,
    cpuSimd: nativeSimd
  });
  assert.equal(zkFriVerify(rangeAir, rangeProof, pubRange), true, 'Private 8-bit range-checked arithmetic proof must verify');

  console.log(
    `   [PASS] zk-fri STARK (N=128, B=16, 40q, 120-bit F_p4): prove=${proveMs.toFixed(2)} ms | verify=${verifyMs.toFixed(2)} ms | proof=${(wire1.byteLength / 1024).toFixed(1)} KB`
  );
});

// ============================================================================
// TEST 8: End-to-End Transport of BOTH zk-lattice & zk-fri Proofs Over 1200B IPv6 UDP BandFrames
// ============================================================================

test('8. Drop-in IPv6 1200B UDP BandFrame multi-hop ephemeral router transport for zk-lattice & zk-fri proofs', async () => {
  const nativeSimd = await loadNativeCpuSimd();

  // Build compact zk-lattice PK-share proof + zk-fri STARK proof
  const deals = [1, 2, 3].map((pid, i) =>
    zkDealVerifiableShamirShares({
      dealerId: pid,
      allPeerIds: [1, 2, 3],
      thresholdT: 2,
      epochId: 303,
      seed32: new Uint8Array(32).fill(5 + i * 29),
      cpuSimd: nativeSimd
    })
  );
  const pkCrs = deriveThresholdCrs({ epochId: 303, cpuSimd: nativeSimd });
  const latWire = serializeZkLatticeProof(deals[0].pkShareProof);

  const simpleAir = defineZkAirProgram('numerak-band-mesh-air-v1', {
    numCols: 2,
    maxConstraintDegree: 2,
    transitionConstraints: [
      (cur, next, ops) => ops.sub(next[0], ops.add(cur[0], cur[1])),
      (cur, next, ops) => ops.sub(next[1], ops.add(cur[1], ops.const(1)))
    ],
    boundaryConstraints: (pub) => [
      { col: 0, row: 0, value: pub.start },
      { col: 0, row: pub.lastRow, value: pub.end }
    ]
  });
  const N = 64;
  const s0 = new Uint32Array(N);
  const s1 = new Uint32Array(N);
  s0[0] = 10;
  s1[0] = 1;
  for (let i = 0; i < N - 1; i++) {
    s0[i + 1] = fpAdd(s0[i], s1[i]);
    s1[i + 1] = fpAdd(s1[i], 1);
  }
  const pubAir = { start: 10, lastRow: N - 1, end: s0[N - 1] };
  const friWire = serializeZkFriProof(
    zkFriProve(simpleAir, [s0, s1], pubAir, { blowup: 16, numQueries: 32, cpuSimd: nativeSimd })
  );

  // Route BOTH proofs across 2-hop ephemeral onion routers in fixed 1200B IPv6 UDP BandFrames
  const mesh = createEphemeralBandMeshSimulator({ reorderUdp: true, cpuSimd: nativeSimd });
  let recvLatBytes = null;
  let recvFriBytes = null;

  mesh.registerNode('verifier-node', {
    roles: NODE_ROLE_HINTS.COMPUTE,
    onDeliver: ({ header, payload }) => {
      if (header.msgKind === BAND_MSG_KIND.ZK_LATTICE_PROOF) recvLatBytes = payload;
      if (header.msgKind === BAND_MSG_KIND.ZK_FRI_PROOF) recvFriBytes = payload;
    }
  });
  mesh.registerNode('router-hex-1', { roles: NODE_ROLE_HINTS.EPHEMERAL_ROUTER });
  mesh.registerNode('router-hex-2', { roles: NODE_ROLE_HINTS.EPHEMERAL_ROUTER });

  const padSeed = new Uint8Array(32).fill(0xcd);
  const fLat = mesh.sendPayloadViaEphemeralRouters({
    payload: latWire,
    msgKind: BAND_MSG_KIND.ZK_LATTICE_PROOF,
    destNodeId: 'verifier-node',
    routerNodeIds: ['router-hex-1', 'router-hex-2'],
    startBandId: 500n,
    epochId: 303n,
    sessionId: 9001n,
    padSeed32: padSeed
  });
  const fFri = mesh.sendPayloadViaEphemeralRouters({
    payload: friWire,
    msgKind: BAND_MSG_KIND.ZK_FRI_PROOF,
    destNodeId: 'verifier-node',
    routerNodeIds: ['router-hex-2', 'router-hex-1'],
    startBandId: 600n,
    epochId: 303n,
    sessionId: 9002n,
    padSeed32: padSeed
  });

  mesh.drainAllBands({ padSeed32: padSeed });
  assert.ok(recvLatBytes && recvFriBytes, 'Verifier node must reassemble both ZK proof streams');

  for (const nid of ['verifier-node', 'router-hex-1', 'router-hex-2']) {
    const sizes = Array.from(mesh.getNode(nid).observedFrameSizes);
    assert.deepEqual(sizes, [NUMERAK_BAND_FRAME_BYTES]);
    assert.ok(NUMERAK_BAND_FRAME_BYTES <= NUMERAK_IPV6_UDP_SAFE_PAYLOAD);
  }

  assert.equal(
    zkVerifyPkShare({
      aCrs: pkCrs.aLimbs,
      pkShareB: deals[0].pkShare.b,
      proof: deserializeZkLatticeProof(recvLatBytes),
      cpuSimd: nativeSimd
    }),
    true
  );
  assert.equal(zkFriVerify(simpleAir, deserializeZkFriProof(recvFriBytes), pubAir), true);
  console.log(
    `   [PASS] IPv6 1200B UDP Mesh ZK Delivery: zk-lattice (${fLat} frames) & zk-fri (${fFri} frames) verified after 2-hop onion routing`
  );
});
