/**
 * FheSchemaAndCodec.js — Typed Numerical Schemas, Auto-Chunked Data I/O, and Binary Wire Codecs.
 *
 * Bridges developer-facing typed values (`int`, `fixed`, `bool`, arbitrary-length `vec`, columnar `table`)
 * onto SIMD slot chunks and canonical binary wire frames (`EvalKeyBundle`, `InputPackage`, `ResultPackage`,
 * `ChunkFrame`, `ProgramBundle`) without exposing ring modulus or ciphertext internals.
 *
 * Strictly zero WGSL, zero evaluator code, and zero `node:*` imports.
 */

import { goldenSpongeHash } from '../GoldenRandom.js';
import {
  bytesToHex,
  hexToBytes,
  sdkSimdEncode,
  serializeCiphertext,
  deserializeCiphertext,
  sealPayload,
  openPayload
} from './FheClientCore.js';

// ============================================================================
// 1. Typed FHE Value Schema Builders (`FheType`)
// ============================================================================

export const FheType = Object.freeze({
  int({ signed = true } = {}) {
    return Object.freeze({ kind: 'scalar', elem: 'int', scale: 1, signed });
  },
  fixed({ scale = 100, signed = true } = {}) {
    if (!Number.isInteger(scale) || scale < 1) {
      throw new RangeError(`FheType.fixed scale must be a positive integer, got ${scale}`);
    }
    return Object.freeze({ kind: 'scalar', elem: 'fixed', scale, signed });
  },
  bool() {
    return Object.freeze({ kind: 'scalar', elem: 'bool', scale: 1, signed: false });
  },
  vec(elemType, length = null) {
    const base = elemType && elemType.kind === 'scalar' ? elemType : FheType.int();
    if (length !== null && (!Number.isInteger(length) || length < 1)) {
      throw new RangeError(`FheType.vec length must be a positive integer or null (streaming), got ${length}`);
    }
    return Object.freeze({
      kind: 'vec',
      elem: base.elem,
      scale: base.scale,
      signed: base.signed,
      length
    });
  },
  table(columnTypes, rowCount = null) {
    const cols = {};
    for (const [colName, colType] of Object.entries(columnTypes)) {
      const base = colType && colType.kind === 'scalar' ? colType : FheType.int();
      cols[colName] = Object.freeze({
        kind: 'vec',
        elem: base.elem,
        scale: base.scale,
        signed: base.signed,
        length: rowCount
      });
    }
    return Object.freeze({
      kind: 'table',
      columns: Object.freeze(cols),
      rowCount
    });
  }
});

// ============================================================================
// 2. Typed Quantization, Dequantization & Automatic Multi-Chunk Packing
// ============================================================================

export function quantizeValueModT(val, schema, tMod) {
  let raw;
  if (schema.elem === 'bool') {
    raw = val ? 1 : 0;
  } else if (schema.elem === 'fixed' || (schema.scale && schema.scale > 1)) {
    raw = Math.round(Number(val) * (schema.scale || 1));
  } else {
    raw = Math.round(Number(val));
  }
  const halfT = tMod >>> 1;
  if (schema.signed && (raw > halfT || raw < -halfT)) {
    throw new RangeError(`Quantized value ${raw} overflows signed plaintext modulus [-${halfT}, ${halfT}]`);
  }
  if (!schema.signed && (raw < 0 || raw >= tMod)) {
    throw new RangeError(`Quantized value ${raw} overflows unsigned plaintext modulus [0, ${tMod - 1}]`);
  }
  return ((raw % tMod) + tMod) % tMod;
}

export function dequantizeSlotFromT(slotVal, schema, tMod) {
  const u = ((slotVal % tMod) + tMod) % tMod;
  if (schema.elem === 'bool') {
    return u !== 0;
  }
  const halfT = tMod >>> 1;
  const signedVal = schema.signed !== false && u > halfT ? u - tMod : u;
  const scale = schema.scale || 1;
  return scale > 1 ? signedVal / scale : signedVal;
}

/**
 * Expands high-level typed inputs (including tables and arbitrary-length vectors)
 * into chunked SIMD slot maps: `Array<{ [wireInputName]: Uint32Array(ringN) }>`.
 */
export function packTypedInputsToSlotChunks(inputsSchema, plainValues, ringN, tMod) {
  // Determine total logical item length across all vector/table inputs
  let maxLen = 1;
  const flatInputs = {};

  for (const [name, schema] of Object.entries(inputsSchema)) {
    const v = plainValues[name];
    if (v === undefined) {
      throw new Error(`Missing required FHE input "${name}"`);
    }
    if (schema.kind === 'table') {
      for (const [colName, colSchema] of Object.entries(schema.columns)) {
        const colArr = Array.isArray(v)
          ? v.map((row) => row[colName])
          : v[colName];
        if (!colArr || typeof colArr.length !== 'number') {
          throw new TypeError(`Table input "${name}" missing column "${colName}"`);
        }
        if (colSchema.length !== null && colArr.length !== colSchema.length) {
          throw new RangeError(`Table "${name}.${colName}" expected ${colSchema.length} rows, got ${colArr.length}`);
        }
        maxLen = Math.max(maxLen, colArr.length);
        flatInputs[`${name}.${colName}`] = { schema: colSchema, data: colArr };
      }
    } else if (schema.kind === 'vec') {
      if (!v || typeof v.length !== 'number') {
        throw new TypeError(`Vector input "${name}" expects an Array or TypedArray`);
      }
      if (schema.length !== null && v.length !== schema.length) {
        throw new RangeError(`Vector input "${name}" expected length ${schema.length}, got ${v.length}`);
      }
      maxLen = Math.max(maxLen, v.length);
      flatInputs[name] = { schema, data: v };
    } else {
      flatInputs[name] = { schema, data: v };
    }
  }

  const chunkCount = Math.max(1, Math.ceil(maxLen / ringN));
  const chunks = [];

  for (let c = 0; c < chunkCount; c++) {
    const start = c * ringN;
    const slotMap = {};
    for (const [wireName, { schema, data }] of Object.entries(flatInputs)) {
      const slots = new Uint32Array(ringN);
      if (schema.kind === 'scalar') {
        const q = quantizeValueModT(data, schema, tMod);
        slots.fill(q);
      } else {
        const take = Math.min(ringN, Math.max(0, data.length - start));
        for (let i = 0; i < take; i++) {
          slots[i] = quantizeValueModT(data[start + i], schema, tMod);
        }
      }
      slotMap[wireName] = slots;
    }
    chunks.push(slotMap);
  }

  return { chunks, totalLength: maxLen, chunkCount };
}

/**
 * Encodes runtime host `plainParams` (public weights/tables/scalars) into per-chunk
 * encoded plaintext polynomials `Array<{ [paramName]: Uint32Array(ringN) }>`.
 */
export function encodePlainParamsToChunkPolys(plainSchema, plainParams, chunkCount, ringN, tMod) {
  const perChunk = Array.from({ length: chunkCount }, () => ({}));
  if (!plainSchema) return perChunk;

  for (const [name, schema] of Object.entries(plainSchema)) {
    const v = plainParams ? plainParams[name] : undefined;
    if (v === undefined) continue;
    for (let c = 0; c < chunkCount; c++) {
      const start = c * ringN;
      const slots = new Uint32Array(ringN);
      if (schema.kind === 'scalar') {
        slots.fill(quantizeValueModT(v, schema, tMod));
      } else {
        const take = Math.min(ringN, Math.max(0, v.length - start));
        for (let i = 0; i < take; i++) {
          slots[i] = quantizeValueModT(v[start + i], schema, tMod);
        }
      }
      perChunk[c][name] = sdkSimdEncode(slots, ringN, tMod);
    }
  }
  return perChunk;
}

/**
 * Reconstructs native JS/TypedArray values from decrypted SIMD output slot chunks
 * according to `outputsSchema` (handling `reduceChunks: 'sum'`, scalars, fixed-point scales, and vectors).
 */
export function unpackSlotChunksToTypedOutputs(outputsSchema, decryptedChunks, totalLength, ringN, tMod) {
  const out = {};
  for (const [name, schema] of Object.entries(outputsSchema)) {
    if (schema.kind === 'scalar' || schema.reduceChunks === 'sum') {
      // Reduced or scalar output lives in slot 0 of chunk 0
      const slots = decryptedChunks[0][name];
      out[name] = dequantizeSlotFromT(slots[0], schema, tMod);
    } else if (schema.kind === 'vec') {
      const targetLen = schema.length ?? totalLength;
      const arr = schema.elem === 'bool'
        ? new Array(targetLen)
        : (schema.scale > 1 ? new Float64Array(targetLen) : new Int32Array(targetLen));
      let off = 0;
      for (let c = 0; c < decryptedChunks.length && off < targetLen; c++) {
        const slots = decryptedChunks[c][name];
        const take = Math.min(ringN, targetLen - off);
        for (let i = 0; i < take; i++) {
          arr[off + i] = dequantizeSlotFromT(slots[i], schema, tMod);
        }
        off += take;
      }
      out[name] = arr;
    } else {
      const slots = decryptedChunks[0][name];
      out[name] = dequantizeSlotFromT(slots[0], schema, tMod);
    }
  }
  return out;
}

// ============================================================================
// 3. Canonical Binary Wire Codecs (EvalKeyBundle, Packages, Stream Frames)
// ============================================================================

const MAGIC_EVAL_KEYS = 0x314b464e; // 'NFK1'
const MAGIC_INPUT_PKG = 0x3149464e; // 'NFI1'
const MAGIC_RESULT_PKG = 0x3152464e; // 'NFR1'
const MAGIC_CHUNK_FRAME = 0x3143464e; // 'NFC1'

function writeU32(chunks, val) {
  const b = new Uint8Array(4);
  new DataView(b.buffer).setUint32(0, val >>> 0, true);
  chunks.push(b);
}

function writeBytesBlock(chunks, bytes) {
  writeU32(chunks, bytes.byteLength);
  chunks.push(bytes);
}

function writeStringBlock(chunks, str) {
  writeBytesBlock(chunks, new TextEncoder().encode(str));
}

function concatBytes(parts) {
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

class BinaryReader {
  constructor(bytes) {
    this.bytes = bytes;
    this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    this.pos = 0;
  }
  u32() {
    const v = this.view.getUint32(this.pos, true);
    this.pos += 4;
    return v;
  }
  bytesBlock() {
    const len = this.u32();
    const sl = this.bytes.slice(this.pos, this.pos + len);
    this.pos += len;
    return sl;
  }
  stringBlock() {
    return new TextDecoder().decode(this.bytesBlock());
  }
}

function packKskRns6Bytes(ksk) {
  const N = ksk.N;
  const flat = new Uint32Array(36 * N);
  for (let l = 0; l < 3; l++) {
    for (let d = 0; d < 6; d++) {
      flat.set(ksk.aHatRows[d][l], (l * 6 + d) * N);
      flat.set(ksk.bHatRows[d][l], (18 + l * 6 + d) * N);
    }
  }
  return new Uint8Array(flat.buffer, flat.byteOffset, flat.byteLength);
}

function unpackKskRns6Bytes(bytes, N, format, g = 0) {
  const aligned = new Uint32Array(36 * N);
  new Uint8Array(aligned.buffer).set(bytes.subarray(0, 36 * N * 4));
  const aHatRows = Array.from({ length: 6 }, () => new Array(3));
  const bHatRows = Array.from({ length: 6 }, () => new Array(3));
  for (let l = 0; l < 3; l++) {
    for (let d = 0; d < 6; d++) {
      aHatRows[d][l] = aligned.slice((l * 6 + d) * N, (l * 6 + d + 1) * N);
      bHatRows[d][l] = aligned.slice((18 + l * 6 + d) * N, (18 + l * 6 + d + 1) * N);
    }
  }
  return format === 'numerak-golden-he128-gsk-rns6-v1'
    ? Object.freeze({ format, N, g, digits: 6, aHatRows, bHatRows })
    : Object.freeze({ format, N, digits: 6, aHatRows, bHatRows });
}

export function serializeEvalKeyBundle(bundle) {
  const parts = [];
  writeU32(parts, MAGIC_EVAL_KEYS);
  writeU32(parts, bundle.ringN >>> 0);
  writeU32(parts, bundle.securityBits >>> 0);
  writeU32(parts, bundle.rlk6 ? 1 : 0);
  if (bundle.rlk6) {
    writeBytesBlock(parts, packKskRns6Bytes(bundle.rlk6));
  }
  const gEntries = bundle.galoisKeys instanceof Map
    ? Array.from(bundle.galoisKeys.entries())
    : Object.entries(bundle.galoisKeys || {}).map(([g, k]) => [Number(g), k]);
  writeU32(parts, gEntries.length);
  for (const [g, gsk] of gEntries) {
    writeU32(parts, g >>> 0);
    writeBytesBlock(parts, packKskRns6Bytes(gsk));
  }
  return concatBytes(parts);
}

export function deserializeEvalKeyBundle(bytes) {
  const r = new BinaryReader(bytes);
  const magic = r.u32();
  if (magic !== MAGIC_EVAL_KEYS) throw new Error(`Invalid EvalKeyBundle magic: 0x${magic.toString(16)}`);
  const ringN = r.u32();
  const securityBits = r.u32();
  const hasRlk = r.u32() !== 0;
  const rlk6 = hasRlk
    ? unpackKskRns6Bytes(r.bytesBlock(), ringN, 'numerak-golden-he128-rlk-rns6-v1')
    : null;
  const gCount = r.u32();
  const galoisKeys = new Map();
  for (let i = 0; i < gCount; i++) {
    const g = r.u32();
    const gsk = unpackKskRns6Bytes(r.bytesBlock(), ringN, 'numerak-golden-he128-gsk-rns6-v1', g);
    galoisKeys.set(g, gsk);
  }
  const fingerprint = bytesToHex(goldenSpongeHash(['numerak-eval-key-fp-v1', bytes], 16));
  return Object.freeze({
    format: 'numerak-fhe-eval-keys-v1',
    ringN,
    securityBits,
    rlk6,
    galoisKeys,
    fingerprint
  });
}

function serializeChunkList(parts, chunks) {
  writeU32(parts, chunks.length);
  for (const ctMap of chunks) {
    const names = Object.keys(ctMap).sort();
    writeU32(parts, names.length);
    for (const name of names) {
      writeStringBlock(parts, name);
      writeBytesBlock(parts, serializeCiphertext(ctMap[name]));
    }
  }
}

function deserializeChunkList(r) {
  const count = r.u32();
  const chunks = [];
  for (let c = 0; c < count; c++) {
    const nMap = r.u32();
    const ctMap = {};
    for (let i = 0; i < nMap; i++) {
      const name = r.stringBlock();
      ctMap[name] = deserializeCiphertext(r.bytesBlock());
    }
    chunks.push(ctMap);
  }
  return chunks;
}

export function serializeInputPackage(pkg, { sessionKey = null, aad = '' } = {}) {
  const parts = [];
  writeU32(parts, MAGIC_INPUT_PKG);
  writeBytesBlock(parts, pkg.programDigest32);
  writeU32(parts, pkg.totalLength >>> 0);
  serializeChunkList(parts, pkg.chunks);
  const raw = concatBytes(parts);
  if (sessionKey) {
    const env = sealPayload(sessionKey, raw, aad);
    const wrapped = [];
    writeU32(wrapped, 0x3145464e); // 'NFE1' AEAD wrapper
    writeU32(wrapped, env.securityBits);
    writeBytesBlock(wrapped, env.nonce24 || env.nonce12);
    writeBytesBlock(wrapped, env.tag);
    writeBytesBlock(wrapped, env.ciphertext);
    return concatBytes(wrapped);
  }
  return raw;
}

export function deserializeInputPackage(bytes, { sessionKey = null, aad = '' } = {}) {
  let raw = bytes;
  const view0 = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view0.getUint32(0, true) === 0x3145464e) {
    if (!sessionKey) throw new Error('Encrypted input package is AEAD-sealed; sessionKey required');
    const rEnv = new BinaryReader(bytes);
    rEnv.u32();
    const secBits = rEnv.u32();
    const nonce = rEnv.bytesBlock();
    const tag = rEnv.bytesBlock();
    const ciphertext = rEnv.bytesBlock();
    const envelope = secBits >= 256
      ? { format: 'numerak-golden-fhe-envelope-256pq-v2', securityBits: 256, nonce24: nonce, tag, ciphertext }
      : { format: 'numerak-golden-fhe-envelope-v1', securityBits: 128, nonce12: nonce, tag, ciphertext };
    raw = openPayload(sessionKey, envelope, aad);
  }
  const r = new BinaryReader(raw);
  const magic = r.u32();
  if (magic !== MAGIC_INPUT_PKG) throw new Error(`Invalid InputPackage magic: 0x${magic.toString(16)}`);
  const programDigest32 = r.bytesBlock();
  const totalLength = r.u32();
  const chunks = deserializeChunkList(r);
  return Object.freeze({
    format: 'numerak-fhe-input-pkg-v1',
    programDigest32,
    programDigestHex: bytesToHex(programDigest32),
    totalLength,
    chunkCount: chunks.length,
    chunks
  });
}

function serializeReceiptToParts(parts, receipt) {
  if (!receipt) {
    writeU32(parts, 0);
    return;
  }
  writeU32(parts, 1);
  writeStringBlock(parts, receipt.format);
  writeU32(parts, receipt.securityBits);
  writeStringBlock(parts, receipt.backend);
  writeU32(parts, receipt.mulDepth);
  writeU32(parts, receipt.waveCount);
  writeStringBlock(parts, receipt.kleeneStatus);
  writeU32(parts, receipt.inChunks);
  writeU32(parts, receipt.outChunks);
  writeBytesBlock(parts, receipt.nonce24 || receipt.nonce12);
  writeBytesBlock(parts, receipt.programDigest32);
  writeBytesBlock(parts, receipt.inputDigest);
  writeBytesBlock(parts, receipt.outputDigest);
  writeBytesBlock(parts, receipt.tag);
}

function deserializeReceiptFromReader(r) {
  if (r.u32() === 0) return null;
  const format = r.stringBlock();
  const securityBits = r.u32();
  const backend = r.stringBlock();
  const mulDepth = r.u32();
  const waveCount = r.u32();
  const kleeneStatus = r.stringBlock();
  const inChunks = r.u32();
  const outChunks = r.u32();
  const nonce = r.bytesBlock();
  const programDigest32 = r.bytesBlock();
  const inputDigest = r.bytesBlock();
  const outputDigest = r.bytesBlock();
  const tag = r.bytesBlock();
  const base = {
    format,
    securityBits,
    backend,
    mulDepth,
    waveCount,
    kleeneStatus,
    inChunks,
    outChunks,
    programDigest32,
    inputDigest,
    outputDigest,
    tag,
    tagBytes: tag.byteLength
  };
  if (format === 'numerak-sdk-receipt-256pq-v1') base.nonce24 = nonce;
  else base.nonce12 = nonce;
  return Object.freeze(base);
}

export function serializeResultPackage(res, { sessionKey = null, aad = '' } = {}) {
  const parts = [];
  writeU32(parts, MAGIC_RESULT_PKG);
  writeBytesBlock(parts, res.programDigest32);
  writeU32(parts, res.totalLength >>> 0);
  serializeChunkList(parts, res.chunks);
  serializeReceiptToParts(parts, res.receipt);
  const raw = concatBytes(parts);
  if (sessionKey) {
    const env = sealPayload(sessionKey, raw, aad);
    const wrapped = [];
    writeU32(wrapped, 0x3145464e);
    writeU32(wrapped, env.securityBits);
    writeBytesBlock(wrapped, env.nonce24 || env.nonce12);
    writeBytesBlock(wrapped, env.tag);
    writeBytesBlock(wrapped, env.ciphertext);
    return concatBytes(wrapped);
  }
  return raw;
}

export function deserializeResultPackage(bytes, { sessionKey = null, aad = '' } = {}) {
  let raw = bytes;
  const view0 = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view0.getUint32(0, true) === 0x3145464e) {
    if (!sessionKey) throw new Error('Encrypted result package is AEAD-sealed; sessionKey required');
    const rEnv = new BinaryReader(bytes);
    rEnv.u32();
    const secBits = rEnv.u32();
    const nonce = rEnv.bytesBlock();
    const tag = rEnv.bytesBlock();
    const ciphertext = rEnv.bytesBlock();
    const envelope = secBits >= 256
      ? { format: 'numerak-golden-fhe-envelope-256pq-v2', securityBits: 256, nonce24: nonce, tag, ciphertext }
      : { format: 'numerak-golden-fhe-envelope-v1', securityBits: 128, nonce12: nonce, tag, ciphertext };
    raw = openPayload(sessionKey, envelope, aad);
  }
  const r = new BinaryReader(raw);
  const magic = r.u32();
  if (magic !== MAGIC_RESULT_PKG) throw new Error(`Invalid ResultPackage magic: 0x${magic.toString(16)}`);
  const programDigest32 = r.bytesBlock();
  const totalLength = r.u32();
  const chunks = deserializeChunkList(r);
  const receipt = deserializeReceiptFromReader(r);
  return Object.freeze({
    format: 'numerak-fhe-result-v1',
    programDigest32,
    programDigestHex: bytesToHex(programDigest32),
    totalLength,
    chunkCount: chunks.length,
    chunks,
    receipt
  });
}

export function serializeChunkFrame(frame) {
  const parts = [];
  writeU32(parts, MAGIC_CHUNK_FRAME);
  writeBytesBlock(parts, frame.programDigest32);
  writeU32(parts, frame.chunkIndex >>> 0);
  writeU32(parts, frame.rowCount >>> 0);
  const names = Object.keys(frame.ctMap).sort();
  writeU32(parts, names.length);
  for (const name of names) {
    writeStringBlock(parts, name);
    writeBytesBlock(parts, serializeCiphertext(frame.ctMap[name]));
  }
  return concatBytes(parts);
}

export function deserializeChunkFrame(bytes) {
  const r = new BinaryReader(bytes);
  const magic = r.u32();
  if (magic !== MAGIC_CHUNK_FRAME) throw new Error(`Invalid ChunkFrame magic: 0x${magic.toString(16)}`);
  const programDigest32 = r.bytesBlock();
  const chunkIndex = r.u32();
  const rowCount = r.u32();
  const nMap = r.u32();
  const ctMap = {};
  for (let i = 0; i < nMap; i++) {
    const name = r.stringBlock();
    ctMap[name] = deserializeCiphertext(r.bytesBlock());
  }
  return Object.freeze({
    format: 'numerak-fhe-chunk-frame-v1',
    programDigest32,
    programDigestHex: bytesToHex(programDigest32),
    chunkIndex,
    rowCount,
    ctMap
  });
}

export function serializeProgramBundle(bundle) {
  const plainPolysJson = {};
  for (const [k, poly] of bundle.plan.plainPolys.entries()) {
    plainPolysJson[k] = Array.from(poly);
  }
  const obj = {
    format: 'numerak-fhe-program-bundle-v1',
    manifest: {
      ...bundle.manifest,
      programDigest32: undefined
    },
    plan: {
      ...bundle.plan,
      circuitDigest32: undefined,
      plainPolys: plainPolysJson
    }
  };
  return new TextEncoder().encode(JSON.stringify(obj));
}

export function deserializeProgramBundle(bytesOrStr) {
  const str = typeof bytesOrStr === 'string' ? bytesOrStr : new TextDecoder().decode(bytesOrStr);
  const obj = JSON.parse(str);
  if (obj.format !== 'numerak-fhe-program-bundle-v1') {
    throw new TypeError('Invalid serialized ProgramBundle format');
  }
  const programDigest32 = hexToBytes(obj.manifest.programDigestHex);
  const plainPolys = new Map();
  for (const [k, arr] of Object.entries(obj.plan.plainPolys || {})) {
    plainPolys.set(k, new Uint32Array(arr));
  }
  const manifest = Object.freeze({ ...obj.manifest, programDigest32 });
  const plan = Object.freeze({
    ...obj.plan,
    circuitDigest32: programDigest32,
    plainPolys
  });
  return Object.freeze({
    format: 'numerak-fhe-program-bundle-v1',
    manifest,
    plan
  });
}
