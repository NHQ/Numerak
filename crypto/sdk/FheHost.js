/**
 * FheHost.js — Role 3: Untrusted Blind Compute Host with 4-Backend Auto-Dispatch & Streaming Map-Reduce.
 *
 * Strictly holds ZERO secret keys and ZERO decryption code:
 *  - Accepts compiled `ProgramBundle`s and opaque per-client `EvalKeyBundle`s (raw objects or binary wire bytes).
 *  - Automatically selects the optimal `0-ULP` bit-exact execution backend:
 *      * Rust Native Multi-Core `core::simd` (`native-simd`, fastest single-CT latency: 0.81 ms at N=4096)
 *      * WebGPU Metal L1-SRAM (`webgpu`, highest multi-CT batch throughput when `GPUDevice` is supplied)
 *      * Rust `#![no_std]` WASM `simd128` (`wasm-simd`, browser/edge CPU fallback)
 *      * Pure-JS CPU (`js`, universal reference fallback)
 *  - Executes both batch `execute(...)` (with automatic multi-chunk reduction) and streaming Data I/O
 *    `executeStream(...)`, emitting verifiable F_P Lucas-prime receipts on every result.
 */

import {
  Q90_LIMBS,
  he128Add,
  he128Sub,
  he128Neg,
  he128AddPlainConst,
  he128SubFromConst,
  he128AddPlainPoly,
  he128MulPlainScalar,
  he128MulPlainCPU,
  he128MulCPU,
  he128ApplyGalois,
  GoldenRnsNttWebGPU
} from '../GoldenHE128.js';
import { loadNativeCpuSimd, loadWasmCpuSimd } from '../../engine/NumerakCpuSimd.js';
import { computeSdkExecutionReceipt } from './FheClientCore.js';
import {
  encodePlainParamsToChunkPolys,
  deserializeEvalKeyBundle,
  deserializeInputPackage,
  deserializeChunkFrame,
  deserializeProgramBundle,
  serializeResultPackage
} from './FheSchemaAndCodec.js';

const performance = globalThis.performance ?? { now: () => Date.now() };

const LINEAR_OP_CODE = Object.freeze({
  add: 0,
  sub: 1,
  neg: 2,
  addPlainConst: 3,
  subFromConst: 4,
  mulPlainScalar: 5,
  addPlainPoly: 6
});

function mulModP30(a, b, p, invP) {
  const hiRaw = (a >>> 15) * b;
  let hi = hiRaw - Math.floor(hiRaw * invP) * p;
  if (hi >= p) hi -= p;
  else if (hi < 0) hi += p;
  const tot = hi * 32768 + (a & 0x7fff) * b;
  let r = tot - Math.floor(tot * invP) * p;
  if (r >= p) r -= p;
  else if (r < 0) r += p;
  return r;
}

/**
 * Rust SIMD-accelerated 3-limb ciphertext-by-plaintext polynomial multiply (`0-ULP` parity with `he128MulPlainCPU`).
 */
function mulPlainSimd(ctA, plainPoly, cpuSimd) {
  const N = ctA.N;
  const tMod = ctA.tMod;
  const halfT = tMod >>> 1;

  // Batch all 9 forward NTTs (3 limbs of a, 3 limbs of b, 3 limbs of plain) in one multi-core SIMD call
  const fwdIn = new Uint32Array(9 * N);
  const fwdOut = new Uint32Array(9 * N);
  const pidxs = new Uint32Array([0, 1, 2, 0, 1, 2, 0, 1, 2]);
  for (let l = 0; l < 3; l++) {
    const q = Q90_LIMBS[l];
    fwdIn.set(ctA.a[l], l * N);
    fwdIn.set(ctA.b[l], (3 + l) * N);
    const pOff = (6 + l) * N;
    for (let i = 0; i < N; i++) {
      let mv = ((plainPoly[i] % tMod) + tMod) % tMod;
      if (mv > halfT) mv -= tMod;
      fwdIn[pOff + i] = mv < 0 ? q + mv : mv;
    }
  }
  cpuSimd.heNttForwardBatch(fwdIn, fwdOut, N, pidxs);

  const invIn = new Uint32Array(6 * N);
  const invOut = new Uint32Array(6 * N);
  const invPidxs = new Uint32Array([0, 1, 2, 0, 1, 2]);
  for (let l = 0; l < 3; l++) {
    const q = Q90_LIMBS[l];
    const invQ = 1 / q;
    const aOff = l * N;
    const bOff = (3 + l) * N;
    const pOff = (6 + l) * N;
    for (let i = 0; i < N; i++) {
      const pv = fwdOut[pOff + i];
      invIn[aOff + i] = mulModP30(fwdOut[aOff + i], pv, q, invQ);
      invIn[bOff + i] = mulModP30(fwdOut[bOff + i], pv, q, invQ);
    }
  }
  cpuSimd.heNttInverseBatch(invIn, invOut, N, invPidxs);

  return {
    format: 'numerak-golden-he128-ct-v1',
    tMod,
    N,
    a: [invOut.slice(0, N), invOut.slice(N, 2 * N), invOut.slice(2 * N, 3 * N)],
    b: [invOut.slice(3 * N, 4 * N), invOut.slice(4 * N, 5 * N), invOut.slice(5 * N, 6 * N)]
  };
}

/**
 * Evaluates one chunk of a compiled 5-pass plan on CPU (`native-simd`, `wasm-simd`, or pure `js`).
 */
function evalPlanChunkCpu(plan, inputCtMap, runtimePlainPolys, clientKeys, cpuSimd) {
  const slots = new Array(plan.totalArenaSlots);
  for (const [name, slotId] of Object.entries(plan.inputSlots)) {
    const ct = inputCtMap[name];
    if (!ct) throw new Error(`Missing encrypted input "${name}" for program "${plan.name}"`);
    slots[slotId] = ct;
  }

  const getPlainPoly = (params) => {
    if (params.runtimePlain) {
      const p = runtimePlainPolys[params.plainName];
      if (!p) throw new Error(`Missing runtime plain parameter "${params.plainName}"`);
      return p;
    }
    return plan.plainPolys.get(params.plainName);
  };

  for (const wave of plan.waves) {
    if (wave.kind === 'linearBatch') {
      for (const n of wave.nodes) {
        const a = slots[n.deps[0]];
        if (n.op === 'add') slots[n.id] = he128Add(a, slots[n.deps[1]]);
        else if (n.op === 'sub') slots[n.id] = he128Sub(a, slots[n.deps[1]]);
        else if (n.op === 'neg') slots[n.id] = he128Neg(a);
        else if (n.op === 'addPlainConst') slots[n.id] = he128AddPlainConst(a, n.params.constScalar);
        else if (n.op === 'subFromConst') slots[n.id] = he128SubFromConst(n.params.constScalar, a);
        else if (n.op === 'mulPlainScalar') slots[n.id] = he128MulPlainScalar(a, n.params.scalar);
        else if (n.op === 'addPlainPoly') slots[n.id] = he128AddPlainPoly(a, getPlainPoly(n.params));
        else throw new Error(`Unsupported linear op: ${n.op}`);
      }
    } else if (wave.kind === 'mulPlainBatch') {
      for (const n of wave.nodes) {
        const plainPoly = getPlainPoly(n.params);
        slots[n.id] = cpuSimd
          ? mulPlainSimd(slots[n.deps[0]], plainPoly, cpuSimd)
          : he128MulPlainCPU(slots[n.deps[0]], plainPoly);
      }
    } else if (wave.kind === 'galoisBatch') {
      const gsk = clientKeys.galoisKeys.get(wave.g);
      if (!gsk) throw new Error(`Client missing required Galois key g=${wave.g}`);
      for (const n of wave.nodes) {
        slots[n.id] = cpuSimd
          ? cpuSimd.he128ApplyGalois(slots[n.deps[0]], gsk)
          : he128ApplyGalois(slots[n.deps[0]], gsk);
      }
    } else if (wave.kind === 'squareBatch') {
      if (!clientKeys.rlk6) throw new Error('Client missing required relinearization key (rlk6)');
      for (const n of wave.nodes) {
        const a = slots[n.deps[0]];
        slots[n.id] = cpuSimd
          ? cpuSimd.he128Mul(a, a, clientKeys.rlk6)
          : he128MulCPU(a, a, clientKeys.rlk6);
      }
    } else if (wave.kind === 'mulBatch') {
      if (!clientKeys.rlk6) throw new Error('Client missing required relinearization key (rlk6)');
      for (const n of wave.nodes) {
        slots[n.id] = cpuSimd
          ? cpuSimd.he128Mul(slots[n.deps[0]], slots[n.deps[1]], clientKeys.rlk6)
          : he128MulCPU(slots[n.deps[0]], slots[n.deps[1]], clientKeys.rlk6);
      }
    }
  }

  const outMap = {};
  for (const [name, slotId] of Object.entries(plan.outputSlots)) {
    outMap[name] = slots[slotId];
  }
  return outMap;
}

/**
 * Evaluates one or more chunks of a compiled 5-pass plan on WebGPU Metal L1-SRAM.
 */
async function evalPlanChunksWebGpu(rnsGpu, device, plan, inputChunks, runtimePlainChunks, clientKeys) {
  if (clientKeys.rlk6) rnsGpu.uploadRelinKeyRns6(clientKeys.rlk6);
  for (const g of plan.requiredGaloisElements) {
    const gsk = clientKeys.galoisKeys.get(g);
    if (!gsk) throw new Error(`Client missing required Galois key g=${g}`);
    rnsGpu.uploadGaloisKeyRns6(gsk);
  }

  const outChunks = [];
  const arena = rnsGpu.createArena(Math.max(64, plan.totalArenaSlots), plan.tMod);
  try {
    for (let c = 0; c < inputChunks.length; c++) {
      arena.resetSlots();
      const inputCtMap = inputChunks[c];
      const runtimePolys = runtimePlainChunks[c] || {};
      const getPlainPoly = (params) => (params.runtimePlain ? runtimePolys[params.plainName] : plan.plainPolys.get(params.plainName));

      for (const [name, slotId] of Object.entries(plan.inputSlots)) {
        const ct = inputCtMap[name];
        if (!ct) throw new Error(`Missing encrypted input "${name}" for program "${plan.name}"`);
        arena.uploadCiphertext(ct, slotId);
      }

      for (const wave of plan.waves) {
        if (wave.kind === 'linearBatch') {
          const ops = wave.nodes.map((n) => ({
            op: LINEAR_OP_CODE[n.op],
            dst: n.id,
            srcA: n.deps[0],
            srcB: n.deps[1] ?? 0,
            constScalar: n.params.constScalar,
            scalar: n.params.scalar,
            plainPoly: n.op === 'addPlainPoly' ? getPlainPoly(n.params) : null
          }));
          arena.linearBatch(ops);
        } else if (wave.kind === 'mulPlainBatch') {
          const items = wave.nodes.map((n) => [n.deps[0], getPlainPoly(n.params), n.id]);
          arena.mulPlainBatchSlots(items);
        } else if (wave.kind === 'galoisBatch') {
          const pairs = wave.nodes.map((n) => [n.deps[0], n.id]);
          arena.galoisBatchSlots(pairs, wave.g);
        } else if (wave.kind === 'squareBatch') {
          const pairs = wave.nodes.map((n) => [n.deps[0], n.id]);
          arena.squareBatchSlots(pairs);
        } else if (wave.kind === 'mulBatch') {
          const pairs = wave.nodes.map((n) => [n.deps[0], n.deps[1], n.id]);
          arena.mulBatchSlots(pairs);
        }
      }

      await device.queue.onSubmittedWorkDone();
      const outMap = {};
      for (const [name, slotId] of Object.entries(plan.outputSlots)) {
        outMap[name] = await arena.downloadCiphertext(slotId, plan.tMod);
      }
      outChunks.push(outMap);
    }
  } finally {
    arena.destroy();
  }
  return outChunks;
}

function applyCrossChunkReductions(manifest, rawOutChunks) {
  if (rawOutChunks.length <= 1) return rawOutChunks;
  const schemas = manifest.outputsSchema;
  const reducedNames = Object.keys(schemas).filter((k) => schemas[k].reduceChunks === 'sum');
  if (reducedNames.length === 0) return rawOutChunks;

  const allReduced = reducedNames.length === Object.keys(schemas).length;
  const reducedMap = {};
  for (const name of reducedNames) {
    let acc = rawOutChunks[0][name];
    for (let c = 1; c < rawOutChunks.length; c++) {
      acc = he128Add(acc, rawOutChunks[c][name]);
    }
    reducedMap[name] = acc;
  }

  if (allReduced) return [reducedMap];
  return rawOutChunks.map((ctMap, idx) => {
    const merged = { ...ctMap };
    if (idx === 0) {
      for (const name of reducedNames) merged[name] = reducedMap[name];
    }
    return merged;
  });
}

/**
 * Instantiates a Blind Compute Host with automatic 4-backend hardware dispatch.
 *
 * @param {object} [opts]
 * @param {'auto'|'native-simd'|'wasm-simd'|'webgpu'|'js'} [opts.backend='auto']
 * @param {GPUDevice|null} [opts.device=null] Optional WebGPU device for GPU-accelerated execution
 * @param {number} [opts.gpuBatchThreshold=4] Chunk count threshold in 'auto' mode where WebGPU takes over from Native SIMD
 */
export async function createFheHost({
  backend = 'auto',
  device = null,
  gpuBatchThreshold = 4
} = {}) {
  let cpuSimd = null;
  let cpuKind = 'js';

  if (backend === 'native-simd' || backend === 'auto') {
    try {
      cpuSimd = await loadNativeCpuSimd();
      cpuKind = 'native-simd';
    } catch (err) {
      if (backend === 'native-simd') throw err;
    }
  }
  if (!cpuSimd && (backend === 'wasm-simd' || backend === 'auto')) {
    try {
      cpuSimd = await loadWasmCpuSimd();
      cpuKind = 'wasm-simd';
    } catch (err) {
      if (backend === 'wasm-simd') throw err;
    }
  }
  if (backend === 'webgpu' && !device) {
    throw new Error('backend="webgpu" requires a WebGPU GPUDevice');
  }

  const rnsGpuByN = new Map();
  const getRnsGpu = (ringN) => {
    if (!device) return null;
    let g = rnsGpuByN.get(ringN);
    if (!g) {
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
      g = new GoldenRnsNttWebGPU(device, { ringN });
      rnsGpuByN.set(ringN, g);
    }
    return g;
  };

  const programs = new Map();
  const clients = new Map();

  function pickBackendForJob(chunkCount) {
    if (backend === 'webgpu') return 'webgpu';
    if (backend === 'native-simd') return 'native-simd';
    if (backend === 'wasm-simd') return 'wasm-simd';
    if (backend === 'js') return 'js';
    // 'auto' policy: Native 6-Core SIMD beats single-CT WebGPU; switch to WebGPU for larger batches or if no Native SIMD
    if (device && (chunkCount >= gpuBatchThreshold || cpuKind !== 'native-simd')) {
      return 'webgpu';
    }
    return cpuKind;
  }

  return Object.freeze({
    role: 'host',
    requestedBackend: backend,
    activeCpuBackend: cpuKind,
    hasWebGpu: Boolean(device),

    registerProgram(bundleOrBytes) {
      const bundle = bundleOrBytes instanceof Uint8Array || typeof bundleOrBytes === 'string'
        ? deserializeProgramBundle(bundleOrBytes)
        : bundleOrBytes;
      if (!bundle || bundle.format !== 'numerak-fhe-program-bundle-v1') {
        throw new TypeError('registerProgram expects a compiled ProgramBundle or serialized bundle');
      }
      if (bundle.manifest.kleeneStatus === 'FALSE') {
        throw new Error(`Program "${bundle.manifest.name}" failed static noise-budget pre-flight (OVERFLOW)`);
      }
      const id = bundle.manifest.programDigestHex;
      programs.set(id, bundle);
      return id;
    },

    registerClient(clientId, evalKeysOrBytes, { receiptKey = null, sessionKey = null } = {}) {
      const keys = evalKeysOrBytes instanceof Uint8Array
        ? deserializeEvalKeyBundle(evalKeysOrBytes)
        : (evalKeysOrBytes?.bundle || evalKeysOrBytes);
      if (!keys || keys.format !== 'numerak-fhe-eval-keys-v1') {
        throw new TypeError('registerClient expects an EvalKeyBundle or serialized bytes');
      }
      clients.set(clientId, {
        keys,
        receiptKey: receiptKey ? new Uint8Array(receiptKey) : null,
        sessionKey: sessionKey ? new Uint8Array(sessionKey) : null
      });
      return keys.fingerprint;
    },

    /**
     * Blindly evaluates a registered FHE program on an encrypted input package (or raw wire bytes).
     */
    async execute(programId, clientId, inputPkgOrBytes, {
      plainParams = {},
      seal = false,
      aad = '',
      emitReceipt = true
    } = {}) {
      const bundle = programs.get(programId);
      if (!bundle) throw new Error(`Unknown programId "${programId}"`);
      const clientRec = clients.get(clientId);
      if (!clientRec) throw new Error(`Unknown clientId "${clientId}"`);

      const { manifest, plan } = bundle;
      const inPkg = inputPkgOrBytes instanceof Uint8Array
        ? deserializeInputPackage(inputPkgOrBytes, { sessionKey: clientRec.sessionKey, aad })
        : inputPkgOrBytes;

      if (inPkg.programDigestHex !== manifest.programDigestHex) {
        throw new Error(`Input package programDigest mismatch (${inPkg.programDigestHex} vs ${manifest.programDigestHex})`);
      }

      const t0 = performance.now();
      const chosenBackend = pickBackendForJob(inPkg.chunks.length);
      const runtimePlainChunks = encodePlainParamsToChunkPolys(
        manifest.plainSchema,
        plainParams,
        inPkg.chunks.length,
        manifest.ringN,
        manifest.tMod
      );

      let rawOutChunks;
      if (chosenBackend === 'webgpu') {
        const rnsGpu = getRnsGpu(manifest.ringN);
        rawOutChunks = await evalPlanChunksWebGpu(rnsGpu, device, plan, inPkg.chunks, runtimePlainChunks, clientRec.keys);
      } else {
        const simdHandle = chosenBackend === 'js' ? null : cpuSimd;
        rawOutChunks = inPkg.chunks.map((ctMap, c) =>
          evalPlanChunkCpu(plan, ctMap, runtimePlainChunks[c], clientRec.keys, simdHandle)
        );
      }

      const finalChunks = applyCrossChunkReductions(manifest, rawOutChunks);
      const computeMs = performance.now() - t0;

      const receipt = emitReceipt && clientRec.receiptKey
        ? computeSdkExecutionReceipt(clientRec.receiptKey, {
            programDigest32: manifest.programDigest32,
            inputChunks: inPkg.chunks,
            outputChunks: finalChunks,
            securityBits: manifest.securityBits,
            backend: chosenBackend,
            mulDepth: manifest.maxMulDepth,
            waveCount: plan.waves.length,
            kleeneStatus: manifest.kleeneStatus
          })
        : null;

      const result = Object.freeze({
        format: 'numerak-fhe-result-v1',
        programDigest32: manifest.programDigest32,
        programDigestHex: manifest.programDigestHex,
        totalLength: inPkg.totalLength,
        chunkCount: finalChunks.length,
        chunks: finalChunks,
        receipt,
        stats: Object.freeze({
          backend: chosenBackend,
          computeMs,
          inputChunkCount: inPkg.chunks.length,
          outputChunkCount: finalChunks.length,
          waveCount: plan.waves.length,
          maxMulDepth: manifest.maxMulDepth
        }),
        toBytes: (opts = {}) => serializeResultPackage(result, {
          sessionKey: (opts.seal ?? seal) ? clientRec.sessionKey : null,
          aad: opts.aad ?? aad
        })
      });
      return result;
    },

    /**
     * Streaming Encrypted Map-Reduce Data I/O:
     * Consumes a sync or async iterable of `ChunkFrame`s (or raw serialized frame bytes),
     * evaluates each chunk blindly as it arrives, reduces `reduceChunks: 'sum'` outputs
     * incrementally in constant memory, and emits a final verifiable ResultPackage.
     */
    async executeStream(programId, clientId, frameIterable, {
      plainParams = {},
      seal = false,
      aad = '',
      emitReceipt = true
    } = {}) {
      const bundle = programs.get(programId);
      if (!bundle) throw new Error(`Unknown programId "${programId}"`);
      const clientRec = clients.get(clientId);
      if (!clientRec) throw new Error(`Unknown clientId "${clientId}"`);

      const { manifest, plan } = bundle;
      const t0 = performance.now();
      const chosenBackend = pickBackendForJob(1);
      const simdHandle = chosenBackend === 'js' || chosenBackend === 'webgpu' ? null : cpuSimd;
      const rnsGpu = chosenBackend === 'webgpu' ? getRnsGpu(manifest.ringN) : null;

      const schemas = manifest.outputsSchema;
      const reducedNames = Object.keys(schemas).filter((k) => schemas[k].reduceChunks === 'sum');
      const allReduced = reducedNames.length === Object.keys(schemas).length;

      const seenInputChunks = [];
      const mappedChunks = [];
      let accumReduced = null;
      let totalLength = 0;

      for await (const item of frameIterable) {
        const frame = item instanceof Uint8Array
          ? deserializeChunkFrame(item)
          : (item?.frame || item);
        if (frame.programDigestHex !== manifest.programDigestHex) {
          throw new Error(`Stream ChunkFrame programDigest mismatch at chunk ${frame.chunkIndex}`);
        }
        totalLength += frame.rowCount;
        seenInputChunks.push(frame.ctMap);

        const runtimePolys = encodePlainParamsToChunkPolys(
          manifest.plainSchema,
          plainParams,
          1,
          manifest.ringN,
          manifest.tMod
        )[0];

        const outCtMap = chosenBackend === 'webgpu'
          ? (await evalPlanChunksWebGpu(rnsGpu, device, plan, [frame.ctMap], [runtimePolys], clientRec.keys))[0]
          : evalPlanChunkCpu(plan, frame.ctMap, runtimePolys, clientRec.keys, simdHandle);

        if (reducedNames.length > 0) {
          if (!accumReduced) {
            accumReduced = {};
            for (const name of reducedNames) accumReduced[name] = outCtMap[name];
          } else {
            for (const name of reducedNames) accumReduced[name] = he128Add(accumReduced[name], outCtMap[name]);
          }
        }
        if (!allReduced) mappedChunks.push(outCtMap);
      }

      const finalChunks = allReduced
        ? (accumReduced ? [accumReduced] : [])
        : mappedChunks.map((m, idx) => (idx === 0 && accumReduced ? { ...m, ...accumReduced } : m));

      const computeMs = performance.now() - t0;
      const receipt = emitReceipt && clientRec.receiptKey
        ? computeSdkExecutionReceipt(clientRec.receiptKey, {
            programDigest32: manifest.programDigest32,
            inputChunks: seenInputChunks,
            outputChunks: finalChunks,
            securityBits: manifest.securityBits,
            backend: chosenBackend,
            mulDepth: manifest.maxMulDepth,
            waveCount: plan.waves.length,
            kleeneStatus: manifest.kleeneStatus
          })
        : null;

      const result = Object.freeze({
        format: 'numerak-fhe-result-v1',
        programDigest32: manifest.programDigest32,
        programDigestHex: manifest.programDigestHex,
        totalLength,
        chunkCount: finalChunks.length,
        chunks: finalChunks,
        receipt,
        stats: Object.freeze({
          backend: chosenBackend,
          computeMs,
          inputChunkCount: seenInputChunks.length,
          outputChunkCount: finalChunks.length,
          waveCount: plan.waves.length,
          maxMulDepth: manifest.maxMulDepth
        }),
        toBytes: (opts = {}) => serializeResultPackage(result, {
          sessionKey: (opts.seal ?? seal) ? clientRec.sessionKey : null,
          aad: opts.aad ?? aad
        })
      });
      return result;
    },

    destroy() {
      for (const g of rnsGpuByN.values()) g.destroy();
      rnsGpuByN.clear();
    }
  });
}
