/**
 * bootstrapRuntime.js — Hardware-Adaptive Blind Compute Engine, Isolated Enclave Self-Bootstrap,
 * Encrypted Content-Addressed Storage Vault, and ZK Verification Oracle.
 *
 * Strictly enforces role separation:
 *  - Every `FheHost` instance holds ZERO secret keys and ZERO decryption logic.
 *  - The isolated 3-of-5 key-shard enclave lives inside a private closure exposing only verifiable
 *    1-round auditable depth refresh and recipient key-switching (`zk-lattice` 4-equation guard).
 *  - Automatically detects and supports any combination of Native Multi-Core SIMD, WebGPU GPU,
 *    Universal `no_std` WASM `simd128`, and Pure-JS reference substrates (`0-ULP` bit-exact).
 */

import os from 'node:os';
import { goldenSpongeHash } from '../../crypto/GoldenRandom.js';
import { loadNativeCpuSimd, loadWasmCpuSimd } from '../../engine/NumerakCpuSimd.js';
import { createFheHost } from '../../distributions/fhe-sdk.host.js';
import { defineFheProgram, FheType } from '../../distributions/fhe-sdk.compiler.js';
import {
  SDK_RING_N_128,
  sdkSimdGaloisElementForStep,
  serializeCiphertext,
  deserializeCiphertext,
  bytesToHex
} from '../../crypto/sdk/FheClientCore.js';
import {
  deserializeProgramBundle,
  deserializeEvalKeyBundle,
  serializeResultPackage
} from '../../crypto/sdk/FheSchemaAndCodec.js';
import {
  deriveThresholdCrs,
  thresholdCombinePublicKey,
  thresholdGaloisKeyShare,
  thresholdCombineGaloisKey,
  thresholdRelinKeyRound1,
  thresholdRelinKeyAggregateRound1,
  thresholdRelinKeyRound2,
  thresholdRelinKeyCombine,
  thresholdFinalizeRefresh,
  serializeThresholdPublicKey,
  deserializeThresholdPublicKey
} from '../../distributions/fhe-sdk.threshold.js';
import {
  buildThresholdEvalKeyBundle,
  compileUniversalBlindLayerTemplate,
  compileUniversalBlindOpcodeAluTemplate
} from '../../distributions/fhe-sdk.tape.js';
import {
  zkDealVerifiableShamirShares,
  zkAssembleVerifiablePeerShare,
  zkVerifyPkShare,
  zkVerifyRlweEncryption,
  zkCreateAuditableRefreshShare,
  zkVerifyThresholdRefreshShare,
  serializeZkLatticeProof,
  deserializeZkLatticeProof
} from '../../distributions/fhe-sdk.zk-lattice.js';
import {
  defineZkAirProgram,
  zkFriVerify,
  deserializeZkFriProof
} from '../../distributions/fhe-sdk.zk-fri.js';

const performance = globalThis.performance ?? { now: () => Date.now() };

function b64ToU8(b64) {
  return new Uint8Array(Buffer.from(b64, 'base64'));
}

function u8ToB64(u8) {
  return Buffer.from(u8.buffer, u8.byteOffset, u8.byteLength).toString('base64');
}

function hexPreview(u8, maxBytes = 24) {
  const sl = u8.subarray(0, Math.min(maxBytes, u8.byteLength));
  return bytesToHex(sl) + (u8.byteLength > maxBytes ? '...' : '');
}

/**
 * Built-in standard AIR circuit registry for public server-side `zk-fri` STARK verification.
 */
export function createStandardAirRegistry() {
  const map = new Map();

  // Circuit 1: Private 8-bit Range-Checked Confidential Settlement Balance (x in [0, 255], x^2 + y = pubSum)
  map.set(
    'numerak-private-range8-sum-air-v1',
    defineZkAirProgram('numerak-private-range8-sum-air-v1', {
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
    })
  );

  // Circuit 2: 128-Step Private Quadratic State Transition
  map.set(
    'numerak-quad-state-air-v1',
    defineZkAirProgram('numerak-quad-state-air-v1', {
      numCols: 2,
      maxConstraintDegree: 2,
      transitionConstraints: [
        (cur, next, ops) => ops.sub(next[0], cur[1]),
        (cur, next, ops) => ops.sub(next[1], ops.add(ops.add(cur[0], ops.mul(cur[1], cur[1])), ops.const(3)))
      ],
      boundaryConstraints: (pub) => [{ col: 1, row: pub.lastRow, value: pub.finalB }]
    })
  );

  return map;
}

let cachedWebGpuProbe = null;

function ensureWebGpuBitflagGlobals(extraGlobals = null) {
  if (extraGlobals) {
    Object.assign(globalThis, extraGlobals);
  }
  globalThis.GPUBufferUsage ??= Object.freeze({
    MAP_READ: 0x0001,
    MAP_WRITE: 0x0002,
    COPY_SRC: 0x0004,
    COPY_DST: 0x0008,
    INDEX: 0x0010,
    VERTEX: 0x0020,
    UNIFORM: 0x0040,
    STORAGE: 0x0080,
    INDIRECT: 0x0100,
    QUERY_RESOLVE: 0x0200
  });
  globalThis.GPUMapMode ??= Object.freeze({ READ: 0x0001, WRITE: 0x0002 });
  globalThis.GPUShaderStage ??= Object.freeze({ VERTEX: 0x1, FRAGMENT: 0x2, COMPUTE: 0x4 });
}

async function probeWebGpuSingleton() {
  if (cachedWebGpuProbe) return cachedWebGpuProbe;
  const mod = await import('webgpu');
  ensureWebGpuBitflagGlobals(mod.globals || mod.default?.globals || null);
  const gpu = mod.create([]);
  const adapter = await gpu.requestAdapter({ powerPreference: 'high-performance' });
  if (!adapter) {
    return null;
  }
  const requiredLimits = {};
  if (adapter.limits) {
    if (adapter.limits.maxComputeWorkgroupStorageSize) {
      requiredLimits.maxComputeWorkgroupStorageSize = adapter.limits.maxComputeWorkgroupStorageSize;
    }
    if (adapter.limits.maxStorageBuffersPerShaderStage) {
      requiredLimits.maxStorageBuffersPerShaderStage = adapter.limits.maxStorageBuffersPerShaderStage;
    }
    const SAFE_2GB = 2147483648;
    if (adapter.limits.maxBufferSize) {
      requiredLimits.maxBufferSize = Math.min(adapter.limits.maxBufferSize, SAFE_2GB);
    }
    if (adapter.limits.maxStorageBufferBindingSize) {
      const maxBuf = requiredLimits.maxBufferSize || adapter.limits.maxBufferSize || SAFE_2GB;
      const wantStorage = Math.min(adapter.limits.maxStorageBufferBindingSize, maxBuf, SAFE_2GB);
      requiredLimits.maxStorageBufferBindingSize = Math.floor(wantStorage / 4) * 4;
    }
  }
  const device = await adapter.requestDevice({ requiredLimits });
  const info = adapter.info || { vendor: 'webgpu', architecture: 'simt' };
  cachedWebGpuProbe = {
    gpu,
    adapter,
    device,
    info: {
      backend: 'webgpu-simt-l1-sram',
      vendor: info.vendor || 'gpu',
      architecture: info.architecture || 'simt',
      device: info.device || 'adapter'
    }
  };
  return cachedWebGpuProbe;
}

/**
 * Probes every available hardware compute substrate without crashing on headless CPU-only hosts.
 */
async function probeHardwareSubstrates() {
  const substrates = {
    'native-simd': { available: false, handle: null, info: null, error: null },
    'wasm-simd': { available: false, handle: null, info: null, error: null },
    webgpu: { available: false, gpu: null, adapter: null, device: null, info: null, error: null },
    js: { available: true, handle: null, info: { backend: 'pure-js-reference', threads: 1, u32Lanes: 1 }, error: null }
  };

  try {
    const nat = await loadNativeCpuSimd();
    substrates['native-simd'] = { available: true, handle: nat, info: nat.info(), error: null };
  } catch (err) {
    substrates['native-simd'].error = err.message;
  }

  try {
    const wasm = await loadWasmCpuSimd();
    substrates['wasm-simd'] = { available: true, handle: wasm, info: wasm.info(), error: null };
  } catch (err) {
    substrates['wasm-simd'].error = err.message;
  }

  if (process.env.NUMERAK_DISABLE_WEBGPU !== '1') {
    try {
      const wgpu = await probeWebGpuSingleton();
      if (wgpu) {
        substrates.webgpu = {
          available: true,
          gpu: wgpu.gpu,
          adapter: wgpu.adapter,
          device: wgpu.device,
          info: wgpu.info,
          error: null
        };
      } else {
        substrates.webgpu.error = 'No WebGPU adapter exposed in this runtime';
      }
    } catch (err) {
      substrates.webgpu.error = err.message;
    }
  } else {
    substrates.webgpu.error = 'Disabled via NUMERAK_DISABLE_WEBGPU=1';
  }

  const activeBackend = substrates['native-simd'].available
    ? 'native-simd'
    : substrates.webgpu.available
      ? 'webgpu'
      : substrates['wasm-simd'].available
        ? 'wasm-simd'
        : 'js';

  const bestCpuSimd = substrates['native-simd'].handle || substrates['wasm-simd'].handle || null;

  return {
    arch: process.arch,
    platform: process.platform,
    cpuCount: os.cpus().length,
    nodeVersion: process.version,
    activeBackend,
    bestCpuSimd,
    substrates
  };
}

/**
 * Bootstraps the complete standalone FHE compute, verification, and encrypted storage runtime.
 */
export async function createBootstrappedServiceRuntime() {
  const hw = await probeHardwareSubstrates();
  const hostsByBackend = new Map();

  for (const name of ['native-simd', 'wasm-simd', 'webgpu', 'js']) {
    if (!hw.substrates[name].available) continue;
    const host = await createFheHost({
      backend: name,
      device: name === 'webgpu' ? hw.substrates.webgpu.device : null
    });
    hostsByBackend.set(name, host);
  }

  const registeredPrograms = new Map();
  const registeredClients = new Map();
  const vault = new Map();
  const airRegistry = createStandardAirRegistry();
  const auditEvents = [];

  function pushAudit(event) {
    auditEvents.unshift({ id: `ev-${Date.now().toString(36)}-${auditEvents.length + 1}`, ts: new Date().toISOString(), ...event });
    if (auditEvents.length > 64) auditEvents.length = 64;
  }

  function registerProgramAcrossHosts(bundle) {
    const pid = bundle.manifest.programDigestHex;
    for (const host of hostsByBackend.values()) {
      host.registerProgram(bundle);
    }
    registeredPrograms.set(pid, {
      programId: pid,
      name: bundle.manifest.name,
      securityBits: bundle.manifest.securityBits,
      ringN: bundle.manifest.ringN,
      tMod: bundle.manifest.tMod,
      maxMulDepth: bundle.manifest.maxMulDepth,
      kleeneStatus: bundle.manifest.kleeneStatus,
      requiredGaloisElements: bundle.manifest.requiredGaloisElements,
      needsRelinKey: bundle.manifest.needsRelinKey,
      bundle
    });
    return pid;
  }

  function registerClientAcrossHosts(clientId, evalKeysOrBytes, { receiptKey = null, sessionKey = null } = {}) {
    let fp = null;
    for (const host of hostsByBackend.values()) {
      fp = host.registerClient(clientId, evalKeysOrBytes, { receiptKey, sessionKey });
    }
    const keysObj = evalKeysOrBytes instanceof Uint8Array
      ? deserializeEvalKeyBundle(evalKeysOrBytes)
      : evalKeysOrBytes;
    registeredClients.set(clientId, {
      clientId,
      fingerprint: fp,
      ringN: keysObj.ringN,
      securityBits: keysObj.securityBits,
      hasRelinKey: Boolean(keysObj.rlk6),
      galoisKeyCount: keysObj.galoisKeys ? keysObj.galoisKeys.size : 0,
      hasReceiptKey: Boolean(receiptKey),
      registeredAt: new Date().toISOString()
    });
    return fp;
  }

  // Register standard universal Tier 2/3 blind templates + Confidential Auction Smart Contract circuit
  const tier2Template = compileUniversalBlindLayerTemplate({ securityBits: 128 });
  const tier3Template = compileUniversalBlindOpcodeAluTemplate({ securityBits: 128 });
  const auctionClearingProgram = defineFheProgram('confidential-sealed-auction-clearing-v1', {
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
      // Encrypted settlement notional = bidPrice * bidQty + clearingBonus
      // Encrypted remaining escrow = escrowBalance - notional + protocolFeeDelta
      const notional = bidPrice.mul(bidQty).addPlain(clearingBonus);
      const remainingEscrow = escrowBalance.sub(notional).addPlain(protocolFeeDelta);
      return { notional, remainingEscrow };
    }
  });

  registerProgramAcrossHosts(tier2Template);
  registerProgramAcrossHosts(tier3Template);
  registerProgramAcrossHosts(auctionClearingProgram);

  // Isolated 3-of-5 Verifiable RLWE Key-Shard Enclave (secret shards stay strictly inside closure)
  let enclaveState = null;

  function runSelfBootstrap(epochId = 1) {
    const t0 = performance.now();
    const simd = hw.bestCpuSimd;
    const shardIds = [1, 2, 3, 4, 5];
    const quorumT = 3;
    const pkCrs = deriveThresholdCrs({ epochId, securityBits: 128, cpuSimd: simd });

    const deals = shardIds.map((sid, idx) =>
      zkDealVerifiableShamirShares({
        dealerId: sid,
        allPeerIds: shardIds,
        thresholdT: quorumT,
        epochId,
        securityBits: 128,
        seed32: goldenSpongeHash(['enclave-boot-shard', String(epochId), String(sid), String(idx)], 32),
        cpuSimd: simd
      })
    );

    const pkProofAudit = deals.map((deal) => {
      const vt0 = performance.now();
      const verified = zkVerifyPkShare({
        aCrs: pkCrs.aLimbs,
        pkShareB: deal.pkShare.b,
        proof: deal.pkShareProof,
        cpuSimd: simd
      });
      return {
        shardId: deal.dealerId,
        verified,
        attempts: deal.pkShareProof.attempts,
        verifyMs: Number((performance.now() - vt0).toFixed(2))
      };
    });

    if (!pkProofAudit.every((x) => x.verified)) {
      throw new Error('Enclave self-bootstrap aborted: RLWE shard ZK proof verification failed');
    }

    const allCommitments = deals.map((d) => d.coeffCommitments);
    const enclaveShards = new Map();
    for (const sid of shardIds) {
      enclaveShards.set(
        sid,
        zkAssembleVerifiablePeerShare({
          peerId: sid,
          receivedEvaluations: deals.map((d) => d.evaluationsByPeer.get(sid)),
          allDealerCommitments: allCommitments,
          epochId,
          securityBits: 128,
          cpuSimd: simd
        })
      );
    }

    const vaultPk = thresholdCombinePublicKey({
      epochId,
      pkShares: deals.map((d) => d.pkShare),
      securityBits: 128,
      cpuSimd: simd
    });
    const vaultPkBytes = serializeThresholdPublicKey(vaultPk);
    const vaultPkDigestHex = bytesToHex(goldenSpongeHash(['vault-pk-v1', vaultPkBytes], 16));

    // Synthesize public RNS-6 RLK + RNS-6 GSK for rotation step 1 via active enclave shards {1, 3, 5}
    const initActive = [1, 3, 5];
    const initShards = initActive.map((sid) => enclaveShards.get(sid));
    const r1Pairs = initShards.map((ps, idx) =>
      thresholdRelinKeyRound1({
        peerShare: ps,
        activePeerIds: initActive,
        epochId,
        seed32: goldenSpongeHash(['boot-rlk-r1', String(epochId), String(idx)], 32),
        cpuSimd: simd
      })
    );
    const r1Agg = thresholdRelinKeyAggregateRound1({ r1Shares: r1Pairs.map((p) => p.publicShare) });
    const r2Shares = r1Pairs.map((p, idx) =>
      thresholdRelinKeyRound2({
        r1State: p.privateState,
        r1Agg,
        epochId,
        seed32: goldenSpongeHash(['boot-rlk-r2', String(epochId), String(idx)], 32),
        cpuSimd: simd
      })
    );
    const rlk6 = thresholdRelinKeyCombine({ epochId, r2Shares, cpuSimd: simd });

    const gRot1 = sdkSimdGaloisElementForStep(1, SDK_RING_N_128);
    const gShares = initShards.map((ps, idx) =>
      thresholdGaloisKeyShare({
        peerShare: ps,
        activePeerIds: initActive,
        g: gRot1,
        epochId,
        seed32: goldenSpongeHash(['boot-gsk1', String(epochId), String(idx)], 32),
        cpuSimd: simd
      })
    );
    const gskRot1 = thresholdCombineGaloisKey({ epochId, g: gRot1, gskShares: gShares, cpuSimd: simd });

    const enclaveEvalKeys = buildThresholdEvalKeyBundle({
      ringN: SDK_RING_N_128,
      securityBits: 128,
      rlk6,
      galoisKeys: new Map([[gRot1, gskRot1]])
    });

    const enclaveClientId = `enclave-epoch-${epochId}`;
    registerClientAcrossHosts(enclaveClientId, enclaveEvalKeys);

    const bootstrapMs = Number((performance.now() - t0).toFixed(2));
    enclaveState = {
      epochId,
      mode: 'isolated-verifiable-3of5-shard-enclave',
      quorumT,
      shardCount: shardIds.length,
      shardIds,
      enclaveShards, // isolated strictly inside closure
      vaultPk,
      vaultPkBytes,
      vaultPkDigestHex,
      enclaveClientId,
      evalKeyFingerprint: enclaveEvalKeys.fingerprint,
      pkProofAudit,
      bootstrapMs,
      bootstrappedAt: new Date().toISOString()
    };

    pushAudit({
      kind: 'bootstrap',
      summary: `Self-bootstrapped isolated 3-of-5 RLWE shard enclave epoch ${epochId} in ${bootstrapMs} ms (5/5 shard ZK proofs verified)`
    });

    return getBootstrapPublicSummary();
  }

  function getBootstrapPublicSummary() {
    return {
      epochId: enclaveState.epochId,
      mode: enclaveState.mode,
      shardQuorum: `${enclaveState.quorumT}-of-${enclaveState.shardCount}`,
      ringN: enclaveState.vaultPk.N,
      tMod: enclaveState.vaultPk.tMod,
      securityBits: enclaveState.vaultPk.securityBits,
      vaultPkDigestHex: enclaveState.vaultPkDigestHex,
      vaultPkBase64: u8ToB64(enclaveState.vaultPkBytes),
      enclaveClientId: enclaveState.enclaveClientId,
      evalKeyFingerprint: enclaveState.evalKeyFingerprint,
      computeHostSecretKeyCustody: 'ZERO (blind evaluator holds only public eval keys)',
      pkProofAudit: enclaveState.pkProofAudit,
      bootstrapMs: enclaveState.bootstrapMs,
      bootstrappedAt: enclaveState.bootstrappedAt
    };
  }

  function selectHost(requestedBackend = 'auto') {
    const chosen = requestedBackend && requestedBackend !== 'auto'
      ? requestedBackend
      : hw.activeBackend;
    const host = hostsByBackend.get(chosen);
    if (!host) {
      throw new Error(`Requested compute backend "${chosen}" is unavailable on this host`);
    }
    return { backend: chosen, host };
  }

  // Execute initial self-bootstrap immediately on startup
  runSelfBootstrap(1);

  return Object.freeze({
    getStatus() {
      return {
        service: 'numerak-fhe-zk-backend',
        version: '1.0.0',
        hardware: {
          arch: hw.arch,
          platform: hw.platform,
          cpuCount: hw.cpuCount,
          nodeVersion: hw.nodeVersion,
          activeBackend: hw.activeBackend,
          availableBackends: Array.from(hostsByBackend.keys()),
          substrates: {
            'native-simd': { available: hw.substrates['native-simd'].available, info: hw.substrates['native-simd'].info, error: hw.substrates['native-simd'].error },
            'wasm-simd': { available: hw.substrates['wasm-simd'].available, info: hw.substrates['wasm-simd'].info, error: hw.substrates['wasm-simd'].error },
            webgpu: { available: hw.substrates.webgpu.available, info: hw.substrates.webgpu.info, error: hw.substrates.webgpu.error },
            js: { available: true, info: hw.substrates.js.info, error: null }
          }
        },
        bootstrap: getBootstrapPublicSummary(),
        programs: Array.from(registeredPrograms.values()).map((p) => ({
          programId: p.programId,
          name: p.name,
          securityBits: p.securityBits,
          ringN: p.ringN,
          tMod: p.tMod,
          maxMulDepth: p.maxMulDepth,
          kleeneStatus: p.kleeneStatus,
          needsRelinKey: p.needsRelinKey,
          requiredGaloisCount: p.requiredGaloisElements.length
        })),
        clientsCount: registeredClients.size,
        vaultCount: vault.size,
        airCircuits: Array.from(airRegistry.keys()),
        recentAudit: auditEvents.slice(0, 12)
      };
    },

    reBootstrap(nextEpochId = null) {
      const targetEpoch = nextEpochId ?? (enclaveState.epochId + 1);
      return runSelfBootstrap(targetEpoch);
    },

    getBuiltInAuctionProgramBytesBase64() {
      return u8ToB64(auctionClearingProgram.toBytes());
    },

    registerProgramFromBase64(programBundleBase64) {
      const bytes = b64ToU8(programBundleBase64);
      const bundle = deserializeProgramBundle(bytes);
      const programId = registerProgramAcrossHosts(bundle);
      pushAudit({
        kind: 'program',
        summary: `Registered FHE program "${bundle.manifest.name}" (depth=${bundle.manifest.maxMulDepth}, status=${bundle.manifest.kleeneStatus})`
      });
      return {
        programId,
        name: bundle.manifest.name,
        maxMulDepth: bundle.manifest.maxMulDepth,
        kleeneStatus: bundle.manifest.kleeneStatus,
        ringN: bundle.manifest.ringN,
        securityBits: bundle.manifest.securityBits
      };
    },

    registerClientFromBase64({ clientId, evalKeysBase64, receiptKeyBase64 = null, sessionKeyBase64 = null }) {
      const evalBytes = b64ToU8(evalKeysBase64);
      const receiptKey = receiptKeyBase64 ? b64ToU8(receiptKeyBase64) : null;
      const sessionKey = sessionKeyBase64 ? b64ToU8(sessionKeyBase64) : null;
      const fingerprint = registerClientAcrossHosts(clientId, evalBytes, { receiptKey, sessionKey });
      pushAudit({
        kind: 'client',
        summary: `Registered blind client "${clientId}" (evalKeyFp=${fingerprint.slice(0, 16)}..., skCustody=CLIENT_ONLY)`
      });
      return { clientId, fingerprint, record: registeredClients.get(clientId) };
    },

    async executeBlindFhe({
      programId,
      clientId,
      inputPackageBase64,
      plainParams = {},
      backend = 'auto',
      seal = false,
      aad = '',
      tamperResultForDemo = false
    }) {
      const { backend: chosen, host } = selectHost(backend);
      const inBytes = b64ToU8(inputPackageBase64);
      const res = await host.execute(programId, clientId, inBytes, {
        plainParams,
        seal,
        aad,
        emitReceipt: true
      });

      let wireBytes;
      if (tamperResultForDemo && res.chunks.length > 0) {
        // Tamper 1 ciphertext coefficient while preserving framing & original receipt tag
        const clonedChunks = res.chunks.map((ctMap, cIdx) => {
          if (cIdx !== 0) return ctMap;
          const outMap = { ...ctMap };
          const firstKey = Object.keys(outMap)[0];
          if (firstKey) {
            const orig = outMap[firstKey];
            const badB0 = new Uint32Array(orig.b[0]);
            badB0[5] = (badB0[5] + 1) % 1073479681;
            outMap[firstKey] = {
              ...orig,
              b: [badB0, orig.b[1], orig.b[2]]
            };
          }
          return outMap;
        });
        wireBytes = serializeResultPackage({ ...res, chunks: clonedChunks }, {
          sessionKey: null,
          aad
        });
      } else {
        wireBytes = res.toBytes({ seal, aad });
      }

      pushAudit({
        kind: 'fhe-compute',
        summary: `Blind FHE eval (${chosen}) on client="${clientId}" in ${res.stats.computeMs.toFixed(2)} ms (depth=${res.stats.maxMulDepth}${tamperResultForDemo ? ', FAULT_INJECTED' : ''})`
      });

      const receiptField = res.receipt
        ? (res.receipt.securityBits >= 256 ? 'F_{L_863} (600-bit)' : 'F_{L_313} (218-bit)')
        : null;

      return {
        backend: chosen,
        programId,
        clientId,
        stats: res.stats,
        receiptTagHex: res.receipt ? bytesToHex(res.receipt.tag) : null,
        receiptField,
        resultBytesLength: wireBytes.byteLength,
        tamperInjected: Boolean(tamperResultForDemo),
        resultPackageBase64: u8ToB64(wireBytes)
      };
    },

    /**
     * Encrypted Content-Addressed Storage Service (strictly opaque ciphertexts + optional zk-lattice admission check).
     */
    vaultPut({
      label = 'opaque-ciphertext',
      kind = 'fhe-ciphertext',
      payloadBase64,
      zkLatticeProofBase64 = null,
      publicKeyBase64 = null,
      metadata = {}
    }) {
      const payload = b64ToU8(payloadBase64);
      let zkVerified = null;
      let zkVerifyMs = null;

      if (zkLatticeProofBase64) {
        const t0 = performance.now();
        const proof = deserializeZkLatticeProof(b64ToU8(zkLatticeProofBase64));
        const ct = deserializeCiphertext(payload);
        const pk = publicKeyBase64
          ? deserializeThresholdPublicKey(b64ToU8(publicKeyBase64), { cpuSimd: hw.bestCpuSimd })
          : enclaveState.vaultPk;
        zkVerified = zkVerifyRlweEncryption({ pk, ct, proof, cpuSimd: hw.bestCpuSimd });
        zkVerifyMs = Number((performance.now() - t0).toFixed(2));
        if (!zkVerified) {
          pushAudit({
            kind: 'vault-reject',
            summary: `Rejected encrypted vault admission "${label}": zk-lattice well-formed RLWE proof INVALID (${zkVerifyMs} ms)`
          });
          return {
            admitted: false,
            error: 'zk-lattice RLWE well-formedness admission check failed',
            zkVerified: false,
            zkVerifyMs
          };
        }
      }

      const vaultId = bytesToHex(goldenSpongeHash(['vault-obj-v1', payload], 16));
      const record = {
        vaultId,
        label,
        kind,
        byteLength: payload.byteLength,
        rnsLimbWords: Math.ceil(payload.byteLength / 4),
        zkVerified,
        zkVerifyMs,
        plaintextVisible: false,
        previewHex: hexPreview(payload, 24),
        metadata,
        createdAt: new Date().toISOString(),
        payload,
        zkProofBytes: zkLatticeProofBase64 ? b64ToU8(zkLatticeProofBase64) : null
      };
      vault.set(vaultId, record);

      pushAudit({
        kind: 'vault-put',
        summary: `Stored opaque blob "${label}" (${payload.byteLength} B, id=${vaultId.slice(0, 12)}..., zkAdmission=${zkVerified === true ? 'VERIFIED' : 'UNCHECKED'})`
      });

      return {
        admitted: true,
        vaultId,
        label: record.label,
        kind: record.kind,
        byteLength: record.byteLength,
        rnsLimbWords: record.rnsLimbWords,
        zkVerified: record.zkVerified,
        zkVerifyMs: record.zkVerifyMs,
        plaintextVisible: false,
        previewHex: record.previewHex,
        createdAt: record.createdAt
      };
    },

    vaultList() {
      return Array.from(vault.values())
        .map((r) => ({
          vaultId: r.vaultId,
          label: r.label,
          kind: r.kind,
          byteLength: r.byteLength,
          rnsLimbWords: r.rnsLimbWords,
          zkVerified: r.zkVerified,
          zkVerifyMs: r.zkVerifyMs,
          plaintextVisible: false,
          previewHex: r.previewHex,
          metadata: r.metadata,
          createdAt: r.createdAt
        }))
        .reverse();
    },

    vaultGet(vaultId) {
      const r = vault.get(vaultId);
      if (!r) return null;
      return {
        vaultId: r.vaultId,
        label: r.label,
        kind: r.kind,
        byteLength: r.byteLength,
        rnsLimbWords: r.rnsLimbWords,
        zkVerified: r.zkVerified,
        zkVerifyMs: r.zkVerifyMs,
        plaintextVisible: false,
        previewHex: r.previewHex,
        metadata: r.metadata,
        createdAt: r.createdAt,
        payloadBase64: u8ToB64(r.payload),
        zkProofBase64: r.zkProofBytes ? u8ToB64(r.zkProofBytes) : null
      };
    },

    vaultDelete(vaultId) {
      return vault.delete(vaultId);
    },

    /**
     * Isolated 3-of-5 Enclave Auditable 1-Round Depth Refresh / Recipient Re-Encryption Oracle
     * with 4-equation `zk-lattice` shard verification prior to aggregation.
     */
    runAuditableThresholdRefresh({
      ciphertextBase64 = null,
      vaultId = null,
      targetPublicKeyBase64 = null,
      activeShardIds = null,
      activePeerIds = null,
      simulateShardFault = false,
      simulateByzantineFault = false
    }) {
      const simd = hw.bestCpuSimd;
      const chosenShards = activeShardIds || activePeerIds || [2, 4, 5];
      const injectFault = Boolean(simulateShardFault || simulateByzantineFault);
      const rawCtBytes = ciphertextBase64
        ? b64ToU8(ciphertextBase64)
        : (vaultId && vault.has(vaultId) ? vault.get(vaultId).payload : null);
      if (!rawCtBytes) throw new Error('Supply either ciphertextBase64 or a valid vaultId');

      const ct = deserializeCiphertext(rawCtBytes);
      const targetPk = targetPublicKeyBase64
        ? deserializeThresholdPublicKey(b64ToU8(targetPublicKeyBase64), { cpuSimd: simd })
        : enclaveState.vaultPk;
      const mode = targetPublicKeyBase64 ? 'recipient-key-switch' : 'enclave-depth-refresh';

      const t0 = performance.now();
      const shardReports = [];
      const verifiedShares = [];

      for (let idx = 0; idx < chosenShards.length; idx++) {
        const sid = chosenShards[idx];
        const ps = enclaveState.enclaveShards.get(sid);
        if (!ps) throw new Error(`Unknown enclave shardId ${sid}`);

        const pt0 = performance.now();
        const aud = zkCreateAuditableRefreshShare({
          ct,
          verifiablePeerShare: ps,
          activePeerIds: chosenShards,
          targetPk,
          smudgeBits: 54,
          seed32: goldenSpongeHash(['enclave-ref', String(Date.now()), String(sid)], 32),
          cpuSimd: simd
        });
        const proveMs = Number((performance.now() - pt0).toFixed(2));

        let candidateShare = aud.refreshShare;
        let faulted = false;
        if (injectFault && idx === 1) {
          // Simulate corrupted enclave shard poisoning 1 coefficient of h_j
          const badH = [
            new Uint32Array(candidateShare.h[0]),
            new Uint32Array(candidateShare.h[1]),
            new Uint32Array(candidateShare.h[2])
          ];
          badH[0][17] = (badH[0][17] + 1) % 1073479681;
          candidateShare = { ...candidateShare, h: badH };
          faulted = true;
        }

        const vt0 = performance.now();
        const verified = zkVerifyThresholdRefreshShare({
          ct,
          refreshShare: candidateShare,
          peerCommitment: ps.publicCommitment,
          activePeerIds: chosenShards,
          targetPk,
          proof: aud.proof,
          cpuSimd: simd
        });
        const verifyMs = Number((performance.now() - vt0).toFixed(2));
        const proofBytes = serializeZkLatticeProof(aud.proof).byteLength;

        shardReports.push({
          shardId: sid,
          verified,
          faulted,
          attempts: aud.proof.attempts,
          proveMs,
          verifyMs,
          proofBytes
        });

        if (verified) {
          verifiedShares.push(candidateShare);
        }
      }

      if (verifiedShares.length < enclaveState.quorumT) {
        const culprits = shardReports.filter((r) => !r.verified).map((r) => r.shardId);
        pushAudit({
          kind: 'shard-abort',
          summary: `Identifiable abort in 3-of-5 enclave re-encryption: rejected corrupted shard(s) [${culprits.join(', ')}] BEFORE aggregation`
        });
        return {
          ok: false,
          aborted: true,
          mode,
          culpritShardIds: culprits,
          reason: `Identifiable abort: enclave shard(s) [${culprits.join(', ')}] failed 4-equation zk-lattice verification prior to aggregation`,
          shardReports,
          totalMs: Number((performance.now() - t0).toFixed(2))
        };
      }

      const refreshedCt = thresholdFinalizeRefresh({
        ct,
        refreshShares: verifiedShares,
        cpuSimd: simd
      });
      const outBytes = serializeCiphertext(refreshedCt);
      const totalMs = Number((performance.now() - t0).toFixed(2));

      pushAudit({
        kind: 'enclave-reencrypt',
        summary: `Completed 3-of-5 auditable ${mode} (${chosenShards.length}/${chosenShards.length} 4-eq zk-lattice shard proofs verified) in ${totalMs} ms`
      });

      return {
        ok: true,
        aborted: false,
        mode,
        activeShardIds: chosenShards,
        shardReports,
        totalMs,
        refreshedCiphertextBase64: u8ToB64(outBytes),
        refreshedByteLength: outBytes.byteLength
      };
    },

    verifyZkLatticeEndpoint({ kind = 'rlwe-enc', ciphertextBase64, proofBase64, publicKeyBase64 = null }) {
      const t0 = performance.now();
      const proof = deserializeZkLatticeProof(b64ToU8(proofBase64));
      let verified = false;
      if (kind === 'rlwe-enc' || proof.format === 'numerak-zk-rlwe-enc-proof-v1') {
        const ct = deserializeCiphertext(b64ToU8(ciphertextBase64));
        const pk = publicKeyBase64
          ? deserializeThresholdPublicKey(b64ToU8(publicKeyBase64), { cpuSimd: hw.bestCpuSimd })
          : enclaveState.vaultPk;
        verified = zkVerifyRlweEncryption({ pk, ct, proof, cpuSimd: hw.bestCpuSimd });
      }
      const verifyMs = Number((performance.now() - t0).toFixed(2));
      pushAudit({
        kind: 'zk-lattice-verify',
        summary: `Verified zk-lattice (${proof.format}): ${verified ? 'VALID' : 'INVALID'} in ${verifyMs} ms`
      });
      return {
        verified,
        format: proof.format,
        ringN: proof.N,
        tau: proof.tau,
        verifyMs
      };
    },

    verifyZkFriEndpoint({ airName, proofBase64, publicInputs = {} }) {
      const air = airRegistry.get(airName);
      if (!air) {
        throw new Error(`Unknown registered AIR circuit "${airName}"`);
      }
      const proofBytes = b64ToU8(proofBase64);
      const proof = deserializeZkFriProof(proofBytes);
      const t0 = performance.now();
      const verified = zkFriVerify(air, proof, publicInputs);
      const verifyMs = Number((performance.now() - t0).toFixed(2));
      const proofDigestHex = bytesToHex(goldenSpongeHash(['zk-fri-proof-v1', proofBytes], 32));

      pushAudit({
        kind: 'zk-fri-verify',
        summary: `Verified transparent zk-fri STARK (${airName}, ${proof.numQueries}q, ${(proofBytes.byteLength / 1024).toFixed(1)} KB): ${verified ? 'VALID' : 'INVALID'} in ${verifyMs} ms`
      });

      return {
        verified,
        airName,
        traceLen: proof.traceLen,
        blowup: proof.blowup,
        numQueries: proof.numQueries,
        proofBytes: proofBytes.byteLength,
        traceRootHex: bytesToHex(proof.traceRoot),
        quotRootHex: bytesToHex(proof.quotRoot),
        proofDigestHex,
        verifyMs
      };
    },

    destroy() {
      for (const host of hostsByBackend.values()) host.destroy();
    }
  });
}
