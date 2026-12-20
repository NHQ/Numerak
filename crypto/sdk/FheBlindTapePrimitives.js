/**
 * FheBlindTapePrimitives.js — Tier 2 (Blind Encrypted Parameters on Uniform Template) &
 * Tier 3 (Blind Universal Encrypted Opcode ALU) Primitives for Homomorphic Backend Deployment.
 *
 * Composes strictly on top of `FheCompiler.js`, `FheHost.js`, and `FheThresholdPrimitives.js`
 * without modifying any existing single-party bootstrapping or thin-client modules:
 *  - Every deployed application registers the EXACT SAME uniform `ProgramBundle` digest on
 *    untrusted rented cloud compute (`FheHost`) or blind trustnet peers.
 *  - Application logic (weights, slot-mixing bands, quadratic activations, biases, and even
 *    per-cycle ALU opcodes + immediates) is installed strictly as opaque ciphertexts ("tapes").
 *  - Pluggable `refreshFn(ct, stepIdx)` callback invokes 1-round trustnet threshold refresh
 *    between layers/cycles for unbounded sequential depth over canonical 3-limb `Q_90`.
 *
 * Strictly zero WGSL, zero `GoldenHE128.js`, zero `GoldenHomomorphicArithmetic.js`, zero `node:*`.
 */

import { goldenSpongeHash } from '../GoldenRandom.js';
import {
  SDK_RING_N_128,
  getSdkRingN,
  getSdkSimdPlainMod,
  clientSimdEncrypt,
  serializeCiphertext,
  deserializeCiphertext,
  bytesToHex
} from './FheClientCore.js';
import { FheType, serializeEvalKeyBundle } from './FheSchemaAndCodec.js';
import { defineFheProgram } from './FheCompiler.js';
import { thresholdPublicKeyEncrypt } from './FheThresholdPrimitives.js';

export const BLIND_OPC = Object.freeze({
  ADD: 'ADD',
  SUB: 'SUB',
  MUL: 'MUL',
  ADDI: 'ADDI'
});

const TAPE_LAYER_MAGIC = 0x31544c42;  // 'BLT1'
const TAPE_OPCODE_MAGIC = 0x314f4c42; // 'BLO1'

// ============================================================================
// 1. Threshold Eval-Key Packaging for Unmodified `FheHost.registerClient`
// ============================================================================

/**
 * Packages collective threshold `rlk6` and `galoisKeys` into a canonical `numerak-fhe-eval-keys-v1`
 * bundle accepted directly by `FheHost.registerClient(...)` across all 4 backends.
 */
export function buildThresholdEvalKeyBundle({
  ringN = SDK_RING_N_128,
  securityBits = null,
  rlk6 = null,
  galoisKeys = new Map()
}) {
  const secBits = securityBits ?? (ringN > SDK_RING_N_128 ? 256 : 128);
  const gMap = galoisKeys instanceof Map
    ? new Map(galoisKeys.entries())
    : new Map(Object.entries(galoisKeys || {}).map(([g, k]) => [Number(g), k]));

  const raw = {
    format: 'numerak-fhe-eval-keys-v1',
    ringN,
    securityBits: secBits,
    rlk6,
    galoisKeys: gMap
  };
  const wireBytes = serializeEvalKeyBundle(raw);
  const fingerprint = bytesToHex(goldenSpongeHash(['numerak-eval-key-fp-v1', wireBytes], 16));
  const bundle = Object.freeze({
    ...raw,
    fingerprint,
    toBytes: () => new Uint8Array(wireBytes)
  });
  return bundle;
}

// ============================================================================
// 2. Helpers: Uniform Slot Packing & Key-Agnostic Encryption (Threshold PK or SK)
// ============================================================================

function toUniformSlotsModT(valOrArr, N, tMod) {
  const slots = new Uint32Array(N);
  const norm = (v) => {
    const r = Math.round(Number(v)) % tMod;
    return r < 0 ? r + tMod : r;
  };
  if (typeof valOrArr === 'number') {
    slots.fill(norm(valOrArr));
  } else if (valOrArr && typeof valOrArr.length === 'number') {
    const len = Math.min(N, valOrArr.length);
    for (let i = 0; i < len; i++) slots[i] = norm(valOrArr[i]);
  }
  return slots;
}

function encryptSlotsAuto(pkOrSk, slots, { tMod, cpuSimd = null } = {}) {
  if (pkOrSk && pkOrSk.format === 'numerak-threshold-pk-v1') {
    return thresholdPublicKeyEncrypt(pkOrSk, slots, { tMod, cpuSimd });
  }
  if (pkOrSk && pkOrSk.format === 'numerak-golden-he128-sk-v1') {
    return clientSimdEncrypt(pkOrSk, slots, { tMod, cpuSimd });
  }
  throw new TypeError('encryptSlotsAuto expects a ThresholdPublicKey or single-client secret key');
}

function writeU32(parts, v) {
  const b = new Uint8Array(4);
  new DataView(b.buffer).setUint32(0, v >>> 0, true);
  parts.push(b);
}

function concatParts(parts) {
  let total = 0;
  for (const p of parts) total += p.byteLength;
  const out = new Uint8Array(total);
  let off = 0;
  for (const p of parts) {
    out.set(p, off);
    off += p.byteLength;
  }
  return out;
}

// ============================================================================
// 3. Tier 2: Uniform Blind Affine + Slot-Mixing + Quadratic Layer Template
// ============================================================================

/**
 * Compiles the standardized, application-agnostic Tier 2 Universal Blind Layer template:
 *   `next = w0 * state + w1 * rot(state, 1) + quad * state^2 + bias` (`maxMulDepth = 2`).
 *
 * Every deployed Tier 2 application shares the exact same `ProgramBundle` digest on `FheHost`.
 */
export function compileUniversalBlindLayerTemplate({ securityBits = 128 } = {}) {
  const N = getSdkRingN(securityBits);
  const vecT = FheType.vec(FheType.int(), N);
  return defineFheProgram(`numerak-universal-blind-layer-v1-${securityBits}`, {
    securityBits,
    inputs: {
      state: vecT,
      w0: vecT,
      w1: vecT,
      quad: vecT,
      bias: vecT
    },
    body: (_ctx, { state, w0, w1, quad, bias }) => {
      const lin0 = w0.mul(state);
      const lin1 = w1.mul(state.rotate(1));
      const sq = quad.mul(state.square());
      return { next: lin0.add(lin1).add(sq).add(bias) };
    }
  });
}

/**
 * Encrypts a multi-layer Tier 2 blind backend specification into an opaque `BlindLayerTape`.
 * Optionally pads to `padToLayers` (with identity layers `w0=1, w1=0, quad=0, bias=0`) to
 * hide true depth from the untrusted host.
 */
export function encryptBlindLayerTape(pkOrSk, layers, {
  padToLayers = null,
  securityBits = null,
  N = null,
  cpuSimd = null
} = {}) {
  const ringN = N ?? pkOrSk.N ?? getSdkRingN(securityBits ?? 128);
  const tMod = pkOrSk.tMod || getSdkSimdPlainMod(ringN);
  const targetLen = padToLayers ? Math.max(padToLayers, layers.length) : layers.length;
  const encLayers = new Array(targetLen);

  for (let i = 0; i < targetLen; i++) {
    const spec = i < layers.length
      ? layers[i]
      : { w0: 1, w1: 0, quad: 0, bias: 0 }; // Identity padding layer
    encLayers[i] = Object.freeze({
      w0: encryptSlotsAuto(pkOrSk, toUniformSlotsModT(spec.w0 ?? 0, ringN, tMod), { tMod, cpuSimd }),
      w1: encryptSlotsAuto(pkOrSk, toUniformSlotsModT(spec.w1 ?? 0, ringN, tMod), { tMod, cpuSimd }),
      quad: encryptSlotsAuto(pkOrSk, toUniformSlotsModT(spec.quad ?? 0, ringN, tMod), { tMod, cpuSimd }),
      bias: encryptSlotsAuto(pkOrSk, toUniformSlotsModT(spec.bias ?? 0, ringN, tMod), { tMod, cpuSimd })
    });
  }

  return Object.freeze({
    format: 'numerak-blind-layer-tape-v1',
    ringN,
    tMod,
    securityBits: ringN > SDK_RING_N_128 ? 256 : 128,
    layerCount: targetLen,
    layers: Object.freeze(encLayers)
  });
}

export function serializeBlindLayerTape(tape) {
  const parts = [];
  writeU32(parts, TAPE_LAYER_MAGIC);
  writeU32(parts, tape.ringN);
  writeU32(parts, tape.tMod);
  writeU32(parts, tape.layers.length);
  for (const lay of tape.layers) {
    for (const k of ['w0', 'w1', 'quad', 'bias']) {
      const b = serializeCiphertext(lay[k]);
      writeU32(parts, b.length);
      parts.push(b);
    }
  }
  return concatParts(parts);
}

export function deserializeBlindLayerTape(bytes) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  if (dv.getUint32(0, true) !== TAPE_LAYER_MAGIC) throw new Error('Invalid BlindLayerTape magic');
  const ringN = dv.getUint32(4, true);
  const tMod = dv.getUint32(8, true);
  const count = dv.getUint32(12, true);
  let pos = 16;
  const layers = new Array(count);
  for (let i = 0; i < count; i++) {
    const lay = {};
    for (const k of ['w0', 'w1', 'quad', 'bias']) {
      const len = dv.getUint32(pos, true);
      pos += 4;
      lay[k] = deserializeCiphertext(b.subarray(pos, pos + len));
      pos += len;
    }
    layers[i] = Object.freeze(lay);
  }
  return Object.freeze({
    format: 'numerak-blind-layer-tape-v1',
    ringN,
    tMod,
    securityBits: ringN > SDK_RING_N_128 ? 256 : 128,
    layerCount: count,
    layers: Object.freeze(layers)
  });
}

/**
 * Executes a multi-layer Tier 2 `BlindLayerTape` on an untrusted `FheHost`, invoking optional
 * `refreshFn(ct, layerIdx)` between layers to reset ciphertext noise back to depth 0.
 */
export async function executeBlindLayerTapeOnHost({
  host,
  programId,
  clientId,
  initialStateCt,
  tape,
  refreshFn = null,
  refreshEvery = 1,
  emitReceipt = false,
  onStep = null
}) {
  let stateCt = initialStateCt;
  const receipts = [];
  let refreshCount = 0;

  for (let i = 0; i < tape.layers.length; i++) {
    const lay = tape.layers[i];
    const res = await host.execute(
      programId,
      clientId,
      {
        programDigestHex: programId,
        totalLength: tape.ringN,
        chunks: [{ state: stateCt, w0: lay.w0, w1: lay.w1, quad: lay.quad, bias: lay.bias }]
      },
      { emitReceipt }
    );
    stateCt = res.chunks[0].next;
    if (res.receipt) receipts.push(res.receipt);
    if (onStep) await onStep({ step: i, stats: res.stats, refreshed: false });

    const moreSteps = i + 1 < tape.layers.length;
    if (refreshFn && moreSteps && ((i + 1) % refreshEvery === 0)) {
      stateCt = await refreshFn(stateCt, i);
      refreshCount++;
      if (onStep) await onStep({ step: i, stats: res.stats, refreshed: true });
    }
  }

  return Object.freeze({
    stateCt,
    stepsExecuted: tape.layers.length,
    refreshCount,
    receipts
  });
}

// ============================================================================
// 4. Tier 3: Universal Blind Encrypted Opcode ALU Template (Hides Instruction Stream)
// ============================================================================

/**
 * Compiles the standardized, application-agnostic Tier 3 Universal Encrypted ALU template:
 *   `y = selAdd*(a+b) + selSub*(a-b) + selMul*(a*b) + selAddI*(a+imm)` (`maxMulDepth = 2`).
 *
 * Every instruction cycle evaluates the identical circuit on `FheHost`, hiding which opcode ran
 * and hiding the immediate operand `imm`.
 */
export function compileUniversalBlindOpcodeAluTemplate({ securityBits = 128 } = {}) {
  const N = getSdkRingN(securityBits);
  const vecT = FheType.vec(FheType.int(), N);
  return defineFheProgram(`numerak-universal-blind-alu-v1-${securityBits}`, {
    securityBits,
    inputs: {
      regA: vecT,
      regB: vecT,
      imm: vecT,
      selAdd: vecT,
      selSub: vecT,
      selMul: vecT,
      selAddI: vecT
    },
    body: (_ctx, { regA, regB, imm, selAdd, selSub, selMul, selAddI }) => {
      const tAdd = selAdd.mul(regA.add(regB));
      const tSub = selSub.mul(regA.sub(regB));
      const tMul = selMul.mul(regA.mul(regB));
      const tImm = selAddI.mul(regA.add(imm));
      return { out: tAdd.add(tSub).add(tMul).add(tImm) };
    }
  });
}

/**
 * Encrypts a sequence of ALU instructions `[{ op: 'ADD'|'SUB'|'MUL'|'ADDI', imm? }]` into an
 * indistinguishable `BlindOpcodeTape` (optionally padded to `padToLength` with `ADDI 0` NOPs).
 */
export function encryptBlindOpcodeTape(pkOrSk, instructions, {
  padToLength = null,
  securityBits = null,
  N = null,
  cpuSimd = null
} = {}) {
  const ringN = N ?? pkOrSk.N ?? getSdkRingN(securityBits ?? 128);
  const tMod = pkOrSk.tMod || getSdkSimdPlainMod(ringN);
  const targetLen = padToLength ? Math.max(padToLength, instructions.length) : instructions.length;
  const encCycles = new Array(targetLen);

  for (let i = 0; i < targetLen; i++) {
    const inst = i < instructions.length ? instructions[i] : { op: BLIND_OPC.ADDI, imm: 0 };
    const op = inst.op;
    if (op !== BLIND_OPC.ADD && op !== BLIND_OPC.SUB && op !== BLIND_OPC.MUL && op !== BLIND_OPC.ADDI) {
      throw new RangeError(`Unsupported blind opcode "${op}"`);
    }
    encCycles[i] = Object.freeze({
      selAdd: encryptSlotsAuto(pkOrSk, toUniformSlotsModT(op === BLIND_OPC.ADD ? 1 : 0, ringN, tMod), { tMod, cpuSimd }),
      selSub: encryptSlotsAuto(pkOrSk, toUniformSlotsModT(op === BLIND_OPC.SUB ? 1 : 0, ringN, tMod), { tMod, cpuSimd }),
      selMul: encryptSlotsAuto(pkOrSk, toUniformSlotsModT(op === BLIND_OPC.MUL ? 1 : 0, ringN, tMod), { tMod, cpuSimd }),
      selAddI: encryptSlotsAuto(pkOrSk, toUniformSlotsModT(op === BLIND_OPC.ADDI ? 1 : 0, ringN, tMod), { tMod, cpuSimd }),
      imm: encryptSlotsAuto(pkOrSk, toUniformSlotsModT(inst.imm ?? 0, ringN, tMod), { tMod, cpuSimd })
    });
  }

  return Object.freeze({
    format: 'numerak-blind-opcode-tape-v1',
    ringN,
    tMod,
    securityBits: ringN > SDK_RING_N_128 ? 256 : 128,
    cycleCount: targetLen,
    cycles: Object.freeze(encCycles)
  });
}

export function serializeBlindOpcodeTape(tape) {
  const parts = [];
  writeU32(parts, TAPE_OPCODE_MAGIC);
  writeU32(parts, tape.ringN);
  writeU32(parts, tape.tMod);
  writeU32(parts, tape.cycles.length);
  for (const cyc of tape.cycles) {
    for (const k of ['selAdd', 'selSub', 'selMul', 'selAddI', 'imm']) {
      const b = serializeCiphertext(cyc[k]);
      writeU32(parts, b.length);
      parts.push(b);
    }
  }
  return concatParts(parts);
}

export function deserializeBlindOpcodeTape(bytes) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  if (dv.getUint32(0, true) !== TAPE_OPCODE_MAGIC) throw new Error('Invalid BlindOpcodeTape magic');
  const ringN = dv.getUint32(4, true);
  const tMod = dv.getUint32(8, true);
  const count = dv.getUint32(12, true);
  let pos = 16;
  const cycles = new Array(count);
  for (let i = 0; i < count; i++) {
    const cyc = {};
    for (const k of ['selAdd', 'selSub', 'selMul', 'selAddI', 'imm']) {
      const len = dv.getUint32(pos, true);
      pos += 4;
      cyc[k] = deserializeCiphertext(b.subarray(pos, pos + len));
      pos += len;
    }
    cycles[i] = Object.freeze(cyc);
  }
  return Object.freeze({
    format: 'numerak-blind-opcode-tape-v1',
    ringN,
    tMod,
    securityBits: ringN > SDK_RING_N_128 ? 256 : 128,
    cycleCount: count,
    cycles: Object.freeze(cycles)
  });
}

/**
 * Executes a multi-cycle Tier 3 `BlindOpcodeTape` on an untrusted `FheHost` (accumulating into
 * `regA` across cycles with `regB` held as second operand register), refreshing `regA` via
 * `refreshFn(ct, cycleIdx)` between cycles for unbounded encrypted program length.
 */
export async function executeBlindOpcodeTapeOnHost({
  host,
  programId,
  clientId,
  regACt,
  regBCt,
  tape,
  refreshFn = null,
  emitReceipt = false,
  onCycle = null
}) {
  let accCt = regACt;
  const receipts = [];
  let refreshCount = 0;

  for (let i = 0; i < tape.cycles.length; i++) {
    const cyc = tape.cycles[i];
    const res = await host.execute(
      programId,
      clientId,
      {
        programDigestHex: programId,
        totalLength: tape.ringN,
        chunks: [{
          regA: accCt,
          regB: regBCt,
          imm: cyc.imm,
          selAdd: cyc.selAdd,
          selSub: cyc.selSub,
          selMul: cyc.selMul,
          selAddI: cyc.selAddI
        }]
      },
      { emitReceipt }
    );
    accCt = res.chunks[0].out;
    if (res.receipt) receipts.push(res.receipt);
    if (onCycle) await onCycle({ cycle: i, stats: res.stats, refreshed: false });

    const moreCycles = i + 1 < tape.cycles.length;
    if (refreshFn && moreCycles) {
      accCt = await refreshFn(accCt, i);
      refreshCount++;
      if (onCycle) await onCycle({ cycle: i, stats: res.stats, refreshed: true });
    }
  }

  return Object.freeze({
    outCt: accCt,
    cyclesExecuted: tape.cycles.length,
    refreshCount,
    receipts
  });
}
