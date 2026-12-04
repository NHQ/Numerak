/**
 * CrossingBotanicalGloatWireCodec.js — Pure-Integer NMT6 (0x4E4D5436) Wire Codec
 * for Crossing Botanical Tori, Organ-DAG Topologies, and 34+6 Latent Payloads.
 *
 * Uses GoldenGloat logarithmic lattice words, packed 2-bit 4-chamber masks,
 * GoldenFibonacciEntropy '11'-sync bitstreams, and trailing CRC16-CCITT framing
 * exclusively via Uint8Array, Uint16Array, Uint32Array, Int32Array, and integer DataView methods.
 */

import { createGloatConfig } from './GoldenGloat.js';
import {
  zigzagEncode,
  zigzagDecode,
  encodeFibonacciStream,
  decodeFibonacciStream
} from './GoldenFibonacciEntropy.js';

export const NMT6_MAGIC = 0x4E4D5436;
const NMT6_VERSION = 6;

const FLAG_HAS_Z6 = 0x01;
const FLAG_HAS_CHANNELS40 = 0x02;
const FLAG_HAS_NODES = 0x04;
const FLAG_HAS_WEIGHTS = 0x08;
const FLAG_HAS_PRESET = 0x10;

const NODE_FLAG_HAS_TORUS_B = 0x01;
const NODE_FLAG_CUSTOM_ORIGIN = 0x02;
const NODE_FLAG_CUSTOM_QUAT = 0x04;
const NODE_FLAG_MOD_A = 0x08;
const NODE_FLAG_MOD_B = 0x10;
const NODE_FLAG_TWIST_TAPER = 0x20;
const NODE_FLAG_FLAT_MIRROR = 0x40;

const KNOWN_PRESETS = Object.freeze([
  'seedling_with_roots',
  'twisting_leaf_rosette',
  'peeling_branch_canopy',
  'flower_with_tendril',
  'full_botanical_specimen'
]);

const PHI = (1 + Math.sqrt(5)) * 0.5;
const LN_PHI = Math.log(PHI);
const INV_LN_PHI = 1 / LN_PHI;

const DEFAULT_GLOAT_CFG = (() => {
  const base = createGloatConfig({ width: 18, mode: 'uniform_glog', pBits: 10 });
  return Object.freeze({
    width: base?.width ?? 18,
    pBits: base?.pBits ?? 10,
    P: 1 << (base?.pBits ?? 10),
    mask: base?.mask ?? 0x3FFFF,
    half: base?.half ?? 0x20000,
    quarter: base?.quarter ?? 0x10000,
    maxPosOffset: base?.maxPosOffset ?? 0xFFFF
  });
})();

const CRC16_TABLE = (() => {
  const table = new Uint16Array(256);
  for (let i = 0; i < 256; i++) {
    let crc = (i << 8) & 0xFFFF;
    for (let b = 0; b < 8; b++) {
      if ((crc & 0x8000) !== 0) {
        crc = ((crc << 1) ^ 0x1021) & 0xFFFF;
      } else {
        crc = (crc << 1) & 0xFFFF;
      }
    }
    table[i] = crc;
  }
  return table;
})();

function toUint8Bytes(input) {
  if (input instanceof Uint8Array) return input;
  if (input instanceof ArrayBuffer) return new Uint8Array(input);
  if (ArrayBuffer.isView(input)) {
    return new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
  }
  if (Array.isArray(input)) return Uint8Array.from(input);
  throw new TypeError('Expected Uint8Array or ArrayBuffer byte sequence');
}

export function crc16Ccitt(bytes) {
  const buf = toUint8Bytes(bytes);
  let crc = 0xFFFF;
  for (let i = 0; i < buf.length; i++) {
    const idx = ((crc >>> 8) ^ buf[i]) & 0xFF;
    crc = ((crc << 8) ^ CRC16_TABLE[idx]) & 0xFFFF;
  }
  return crc >>> 0;
}

function quantizeGloatWord(value, cfg = DEFAULT_GLOAT_CFG, nonNegative = false) {
  const num = Number(value);
  if (!Number.isFinite(num) || Math.abs(num) < 1e-13) return 0;
  if (nonNegative && num <= 0) return 0;
  const neg = num < 0;
  const absVal = Math.abs(num);
  const rawK = Math.round(cfg.P * Math.log(absVal) * INV_LN_PHI);
  const clampedK = Math.max(-cfg.maxPosOffset, Math.min(cfg.maxPosOffset, rawK));
  const uPos = (cfg.quarter + clampedK) >>> 0;
  if (!neg) return uPos & cfg.mask;
  return ((-uPos) & cfg.mask) >>> 0;
}

function dequantizeGloatWord(word, cfg = DEFAULT_GLOAT_CFG) {
  const u = (word >>> 0) & cfg.mask;
  if (u === 0) return 0;
  if (u === cfg.half) return 0;
  const neg = u > cfg.half;
  const uPos = neg ? (((-u) & cfg.mask) >>> 0) : u;
  const k = (uPos | 0) - (cfg.quarter | 0);
  const mag = Math.exp((k / cfg.P) * LN_PHI);
  return neg ? -mag : mag;
}

function gloatWordToCenteredSym(word, cfg = DEFAULT_GLOAT_CFG) {
  const u = (word >>> 0) & cfg.mask;
  if (u === 0 || u === cfg.half) return 0;
  const neg = u > cfg.half;
  const uPos = neg ? (((-u) & cfg.mask) >>> 0) : u;
  const k = (uPos | 0) - (cfg.quarter | 0);
  const zz = zigzagEncode(k);
  return neg ? -(zz + 1) : (zz + 1);
}

function centeredSymToGloatWord(sym, cfg = DEFAULT_GLOAT_CFG) {
  const s = sym | 0;
  if (s === 0) return 0;
  const neg = s < 0;
  const zz = (neg ? -s : s) - 1;
  const k = zigzagDecode(zz);
  const clampedK = Math.max(-cfg.maxPosOffset, Math.min(cfg.maxPosOffset, k));
  const uPos = ((cfg.quarter | 0) + clampedK) >>> 0;
  return neg ? (((-uPos) & cfg.mask) >>> 0) : (uPos & cfg.mask);
}

function quantizeScalarSym(value, cfg = DEFAULT_GLOAT_CFG, nonNegative = false) {
  return gloatWordToCenteredSym(quantizeGloatWord(value, cfg, nonNegative), cfg);
}

function dequantizeScalarSym(sym, cfg = DEFAULT_GLOAT_CFG) {
  return dequantizeGloatWord(centeredSymToGloatWord(sym, cfg), cfg);
}

function encodeAsciiBytes(str) {
  const s = String(str ?? '');
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) {
    out[i] = s.charCodeAt(i) & 0x7F;
  }
  return out;
}

function decodeAsciiBytes(bytes, offset, length) {
  let out = '';
  for (let i = 0; i < length; i++) {
    out += String.fromCharCode(bytes[offset + i]);
  }
  return out;
}

function vectorsEqualApprox(a, b, tol = 1e-9) {
  if (!a || !b || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (Math.abs(Number(a[i] ?? 0) - Number(b[i] ?? 0)) > tol) return false;
  }
  return true;
}

function encodeNodeIdBlock(nodes) {
  const count = nodes.length;
  if (count === 0) return new Uint8Array(0);

  let allSequentialNumeric = true;
  let allNumeric = true;
  for (let i = 0; i < count; i++) {
    const id = nodes[i]?.id;
    if (typeof id !== 'number' || !Number.isInteger(id)) {
      allNumeric = false;
      allSequentialNumeric = false;
      break;
    }
    if (id !== i) allSequentialNumeric = false;
  }

  if (allSequentialNumeric) {
    const out = new Uint8Array(1);
    out[0] = 0;
    return out;
  }

  if (allNumeric) {
    const out = new Uint8Array(1 + count * 2);
    const dv = new DataView(out.buffer);
    dv.setUint8(0, 1);
    for (let i = 0; i < count; i++) {
      const clamped = Math.max(0, Math.min(0xFFFF, nodes[i].id | 0));
      dv.setUint16(1 + i * 2, clamped, false);
    }
    return out;
  }

  const byteChunks = [2];
  let prevStr = '';
  for (let i = 0; i < count; i++) {
    const curStr = String(nodes[i]?.id ?? `node_${i}`);
    let shared = 0;
    const maxShared = Math.min(15, prevStr.length, curStr.length);
    while (shared < maxShared && prevStr.charCodeAt(shared) === curStr.charCodeAt(shared)) {
      shared++;
    }
    const suffix = curStr.slice(shared, shared + 63);
    const suffixLen = Math.min(15, suffix.length);
    if (suffix.length <= 15) {
      byteChunks.push(((shared & 0x0F) << 4) | (suffixLen & 0x0F));
      for (let c = 0; c < suffixLen; c++) {
        byteChunks.push(suffix.charCodeAt(c) & 0x7F);
      }
    } else {
      byteChunks.push(0xFF);
      const clipped = curStr.slice(0, 127);
      byteChunks.push(clipped.length & 0x7F);
      for (let c = 0; c < clipped.length; c++) {
        byteChunks.push(clipped.charCodeAt(c) & 0x7F);
      }
    }
    prevStr = curStr;
  }
  return Uint8Array.from(byteChunks);
}

function decodeNodeIdBlock(buf, startOffset, nodeCount) {
  if (nodeCount === 0) return { ids: [], nextOffset: startOffset };
  if (startOffset >= buf.length) throw new Error('NMT6 truncated inside node ID section');
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const mode = dv.getUint8(startOffset);
  let pos = startOffset + 1;
  const ids = new Array(nodeCount);

  if (mode === 0) {
    for (let i = 0; i < nodeCount; i++) ids[i] = i;
    return { ids, nextOffset: pos };
  }

  if (mode === 1) {
    if (pos + nodeCount * 2 > buf.length) throw new Error('NMT6 truncated inside numeric ID table');
    for (let i = 0; i < nodeCount; i++) {
      ids[i] = dv.getUint16(pos, false);
      pos += 2;
    }
    return { ids, nextOffset: pos };
  }

  if (mode === 2) {
    let prevStr = '';
    for (let i = 0; i < nodeCount; i++) {
      if (pos >= buf.length) throw new Error('NMT6 truncated inside string ID table');
      const tag = dv.getUint8(pos++);
      if (tag === 0xFF) {
        if (pos >= buf.length) throw new Error('NMT6 truncated inside string ID length');
        const fullLen = dv.getUint8(pos++);
        if (pos + fullLen > buf.length) throw new Error('NMT6 truncated inside string ID payload');
        const cur = decodeAsciiBytes(buf, pos, fullLen);
        pos += fullLen;
        ids[i] = cur;
        prevStr = cur;
      } else {
        const shared = (tag >>> 4) & 0x0F;
        const suffixLen = tag & 0x0F;
        if (pos + suffixLen > buf.length) throw new Error('NMT6 truncated inside string ID suffix');
        const suffix = decodeAsciiBytes(buf, pos, suffixLen);
        pos += suffixLen;
        const cur = prevStr.slice(0, shared) + suffix;
        ids[i] = cur;
        prevStr = cur;
      }
    }
    return { ids, nextOffset: pos };
  }

  throw new Error(`Unsupported NMT6 node ID mode: ${mode}`);
}

function detectDagEdgeShape(dagEdges) {
  if (!Array.isArray(dagEdges) || dagEdges.length === 0) return 0;
  const first = dagEdges[0];
  if (Array.isArray(first)) return 2;
  if (first && typeof first === 'object' && 'from' in first && !('parentId' in first)) return 1;
  return 0;
}

function extractGeneratorWeights(rawWeights) {
  if (!rawWeights || typeof rawWeights !== 'object') return null;
  if (!rawWeights.W1 || !rawWeights.b1 || !rawWeights.W2 || !rawWeights.b2) return null;

  const w1Is2D = Array.isArray(rawWeights.W1[0]) || ArrayBuffer.isView(rawWeights.W1[0]);
  const w2Is2D = Array.isArray(rawWeights.W2[0]) || ArrayBuffer.isView(rawWeights.W2[0]);

  const flatW1 = [];
  let rows1 = 0;
  let cols1 = 0;
  if (w1Is2D) {
    rows1 = rawWeights.W1.length;
    cols1 = rows1 > 0 ? rawWeights.W1[0].length : 0;
    for (let r = 0; r < rows1; r++) {
      for (let c = 0; c < cols1; c++) flatW1.push(Number(rawWeights.W1[r][c] ?? 0));
    }
  } else {
    rows1 = rawWeights.W1.length;
    cols1 = 1;
    for (let i = 0; i < rows1; i++) flatW1.push(Number(rawWeights.W1[i] ?? 0));
  }

  const flatW2 = [];
  let rows2 = 0;
  let cols2 = 0;
  if (w2Is2D) {
    rows2 = rawWeights.W2.length;
    cols2 = rows2 > 0 ? rawWeights.W2[0].length : 0;
    for (let r = 0; r < rows2; r++) {
      for (let c = 0; c < cols2; c++) flatW2.push(Number(rawWeights.W2[r][c] ?? 0));
    }
  } else {
    rows2 = rawWeights.W2.length;
    cols2 = 1;
    for (let i = 0; i < rows2; i++) flatW2.push(Number(rawWeights.W2[i] ?? 0));
  }

  const b1 = Array.from(rawWeights.b1, (v) => Number(v ?? 0));
  const b2 = Array.from(rawWeights.b2, (v) => Number(v ?? 0));
  const hasScale = Boolean(rawWeights.sMin && rawWeights.deltaS);
  const sMin = hasScale ? Array.from(rawWeights.sMin, (v) => Number(v ?? 0)) : null;
  const deltaS = hasScale ? Array.from(rawWeights.deltaS, (v) => Number(v ?? 0)) : null;

  return {
    w1Is2D,
    w2Is2D,
    rows1,
    cols1,
    rows2,
    cols2,
    flatW1,
    b1,
    flatW2,
    b2,
    hasScale,
    sMin,
    deltaS
  };
}

function countGeneratorWeightScalars(rawWeights) {
  const gw = extractGeneratorWeights(rawWeights);
  if (!gw) return 0;
  let count = gw.flatW1.length + gw.b1.length + gw.flatW2.length + gw.b2.length;
  if (gw.hasScale) count += gw.sMin.length + gw.deltaS.length;
  return count;
}

export function encodeCrossingBotanicalNmt6(input = {}, opts = {}) {
  if (!input || typeof input !== 'object') {
    throw new TypeError('encodeCrossingBotanicalNmt6 expects a scene or payload object');
  }

  const cfg = opts.gloatConfig ? createGloatConfig(opts.gloatConfig) : DEFAULT_GLOAT_CFG;
  const gloatCfg = {
    width: cfg.width ?? DEFAULT_GLOAT_CFG.width,
    pBits: cfg.pBits ?? DEFAULT_GLOAT_CFG.pBits,
    P: 1 << (cfg.pBits ?? DEFAULT_GLOAT_CFG.pBits),
    mask: cfg.mask ?? DEFAULT_GLOAT_CFG.mask,
    half: cfg.half ?? DEFAULT_GLOAT_CFG.half,
    quarter: cfg.quarter ?? DEFAULT_GLOAT_CFG.quarter,
    maxPosOffset: cfg.maxPosOffset ?? DEFAULT_GLOAT_CFG.maxPosOffset
  };

  const z6Source = input.z6 != null ? Array.from(input.z6, (v) => Number(v ?? 0)) : [0, 0, 0, 0, 0, 0];
  while (z6Source.length < 6) z6Source.push(0);
  const hasZ6 = true;

  const hasChannels40 = input.channels40 != null && input.channels40.length > 0;
  const channels40Source = hasChannels40
    ? Array.from({ length: 40 }, (_, i) => Number(input.channels40[i] ?? 0))
    : null;

  const nodes = Array.isArray(input.nodes) ? input.nodes : [];
  const nodeCount = nodes.length;
  if (nodeCount > 0xFFFF) {
    throw new RangeError(`NMT6 supports at most 65535 nodes, got ${nodeCount}`);
  }
  const hasNodes = nodeCount > 0;

  const gw = extractGeneratorWeights(input.generatorWeights ?? input.generator ?? null);
  const hasWeights = gw !== null;

  const presetName = typeof input.presetName === 'string' && input.presetName.length > 0
    ? input.presetName
    : null;
  const hasPreset = presetName !== null;

  let flags = 0;
  if (hasZ6) flags |= FLAG_HAS_Z6;
  if (hasChannels40) flags |= FLAG_HAS_CHANNELS40;
  if (hasNodes) flags |= FLAG_HAS_NODES;
  if (hasWeights) flags |= FLAG_HAS_WEIGHTS;
  if (hasPreset) flags |= FLAG_HAS_PRESET;

  const chamberPackBytes = Math.ceil(nodeCount / 4);
  const packedChambers = new Uint8Array(chamberPackBytes);
  for (let i = 0; i < nodeCount; i++) {
    const cm = (Number(nodes[i]?.chamberMode ?? 1) | 0) & 0x03;
    packedChambers[i >>> 2] |= (cm << ((i & 3) * 2));
  }

  let presetBytes = new Uint8Array(0);
  if (hasPreset) {
    const knownIdx = KNOWN_PRESETS.indexOf(presetName);
    if (knownIdx >= 0) {
      presetBytes = Uint8Array.from([knownIdx + 1]);
    } else {
      const ascii = encodeAsciiBytes(presetName.slice(0, 250));
      presetBytes = new Uint8Array(2 + ascii.length);
      presetBytes[0] = 0xFF;
      presetBytes[1] = ascii.length;
      presetBytes.set(ascii, 2);
    }
  }

  const nodeIdBytes = hasNodes ? encodeNodeIdBlock(nodes) : new Uint8Array(0);

  const idToIndex = new Map();
  for (let i = 0; i < nodeCount; i++) {
    const nid = nodes[i]?.id ?? i;
    idToIndex.set(nid, i);
  }

  const tokens = [];
  tokens.push(detectDagEdgeShape(input.dagEdges));

  if (hasZ6) {
    for (let i = 0; i < 6; i++) {
      tokens.push(quantizeScalarSym(z6Source[i], gloatCfg, false));
    }
  }

  if (hasChannels40) {
    for (let i = 0; i < 40; i++) {
      tokens.push(quantizeScalarSym(channels40Source[i], gloatCfg, false));
    }
  }

  if (hasNodes) {
    const prevScalars = new Int32Array(12);
    for (let i = 0; i < nodeCount; i++) {
      const node = nodes[i] ?? {};
      const rawParent = node.parentId;
      let parentIndex = -1;
      if (rawParent !== null && rawParent !== undefined && rawParent !== -1) {
        if (idToIndex.has(rawParent)) {
          parentIndex = idToIndex.get(rawParent);
        } else if (typeof rawParent === 'number' && rawParent >= 0 && rawParent < nodeCount) {
          parentIndex = rawParent | 0;
        }
      }

      const role = Math.max(0, Number(node.role ?? 0) | 0);
      const collarRaw = Number(node.collarMode ?? 0);
      const collarCode = collarRaw < 0 ? -1 : (collarRaw > 0 ? 1 : 0);

      const hasTorusAObj = Boolean(node.torusA && typeof node.torusA === 'object');
      const hasTorusBObj = Boolean(node.torusB && typeof node.torusB === 'object');
      const tA = hasTorusAObj ? node.torusA : node;
      const tB = hasTorusBObj ? node.torusB : null;

      const centerA = tA.center ?? node.nodeOrigin ?? [0, 0, 0];
      const quatA = tA.rotorQuat ?? node.nodeQuat ?? [0, 0, 0, 1];
      const origin = node.nodeOrigin ?? centerA;
      const nQuat = node.nodeQuat ?? quatA;

      const customOrigin = Boolean(node.nodeOrigin && !vectorsEqualApprox(origin, centerA));
      const customQuat = Boolean(node.nodeQuat && !vectorsEqualApprox(nQuat, quatA));

      const kappaA = Number(tA.torsionKappa ?? node.torsionKappa ?? 0);
      const cassAmpA = Number(tA.cassiniAmp ?? 0);
      const cassPhaseA = Number(tA.cassiniPhase ?? 0);
      const cassModA = Math.round(Number(tA.cassiniModulus ?? 47));
      const hasModA = Math.abs(kappaA) > 1e-12 || Math.abs(cassAmpA) > 1e-12 || cassModA !== 47;

      const kappaB = hasTorusBObj ? Number(tB.torsionKappa ?? 0) : 0;
      const cassAmpB = hasTorusBObj ? Number(tB.cassiniAmp ?? 0) : 0;
      const cassPhaseB = hasTorusBObj ? Number(tB.cassiniPhase ?? 0) : 0;
      const cassModB = hasTorusBObj ? Math.round(Number(tB.cassiniModulus ?? 47)) : 47;
      const hasModB = hasTorusBObj && (Math.abs(kappaB) > 1e-12 || Math.abs(cassAmpB) > 1e-12 || cassModB !== 47);

      const omegaTwist = Number(node.omegaTwist ?? 0);
      const taperWeight = Number(node.taperWeight ?? 0);
      const hasTwistTaper = Math.abs(omegaTwist) > 1e-12 || Math.abs(taperWeight) > 1e-12;

      let nodeFlags = 0;
      if (hasTorusBObj) nodeFlags |= NODE_FLAG_HAS_TORUS_B;
      if (customOrigin) nodeFlags |= NODE_FLAG_CUSTOM_ORIGIN;
      if (customQuat) nodeFlags |= NODE_FLAG_CUSTOM_QUAT;
      if (hasModA) nodeFlags |= NODE_FLAG_MOD_A;
      if (hasModB) nodeFlags |= NODE_FLAG_MOD_B;
      if (hasTwistTaper) nodeFlags |= NODE_FLAG_TWIST_TAPER;
      if (!hasTorusAObj) nodeFlags |= NODE_FLAG_FLAT_MIRROR;

      tokens.push(parentIndex + 1);
      tokens.push(role);
      tokens.push(collarCode);
      tokens.push(nodeFlags);

      const cASyms = [
        quantizeScalarSym(centerA[0] ?? 0, gloatCfg),
        quantizeScalarSym(centerA[1] ?? 0, gloatCfg),
        quantizeScalarSym(centerA[2] ?? 0, gloatCfg)
      ];
      const qASyms = [
        quantizeScalarSym(quatA[0] ?? 0, gloatCfg),
        quantizeScalarSym(quatA[1] ?? 0, gloatCfg),
        quantizeScalarSym(quatA[2] ?? 0, gloatCfg),
        quantizeScalarSym(quatA[3] ?? 1, gloatCfg)
      ];
      tokens.push(cASyms[0], cASyms[1], cASyms[2]);
      tokens.push(qASyms[0], qASyms[1], qASyms[2], qASyms[3]);

      const majASym = quantizeScalarSym(tA.majorR ?? 0.3, gloatCfg);
      const minASym = quantizeScalarSym(tA.minorR ?? 0.1, gloatCfg);
      const polASym = quantizeScalarSym(tA.poloidalB ?? tA.minorR ?? 0.1, gloatCfg);
      tokens.push(majASym - prevScalars[0]);
      tokens.push(minASym - prevScalars[1]);
      tokens.push(polASym - prevScalars[2]);
      prevScalars[0] = majASym;
      prevScalars[1] = minASym;
      prevScalars[2] = polASym;

      if (hasModA) {
        tokens.push(quantizeScalarSym(kappaA, gloatCfg));
        tokens.push(quantizeScalarSym(cassAmpA, gloatCfg));
        tokens.push(quantizeScalarSym(cassPhaseA, gloatCfg));
        tokens.push(cassModA - 47);
      }

      if (hasTorusBObj) {
        const centerB = tB.center ?? centerA;
        const quatB = tB.rotorQuat ?? quatA;
        tokens.push(
          quantizeScalarSym(centerB[0] ?? 0, gloatCfg) - cASyms[0],
          quantizeScalarSym(centerB[1] ?? 0, gloatCfg) - cASyms[1],
          quantizeScalarSym(centerB[2] ?? 0, gloatCfg) - cASyms[2]
        );
        tokens.push(
          quantizeScalarSym(quatB[0] ?? 0, gloatCfg) - qASyms[0],
          quantizeScalarSym(quatB[1] ?? 0, gloatCfg) - qASyms[1],
          quantizeScalarSym(quatB[2] ?? 0, gloatCfg) - qASyms[2],
          quantizeScalarSym(quatB[3] ?? 1, gloatCfg) - qASyms[3]
        );
        tokens.push(quantizeScalarSym(tB.majorR ?? tA.majorR ?? 0.3, gloatCfg) - majASym);
        tokens.push(quantizeScalarSym(tB.minorR ?? tA.minorR ?? 0.1, gloatCfg) - minASym);
        tokens.push(quantizeScalarSym(tB.poloidalB ?? tB.minorR ?? 0.1, gloatCfg) - polASym);

        if (hasModB) {
          tokens.push(quantizeScalarSym(kappaB, gloatCfg));
          tokens.push(quantizeScalarSym(cassAmpB, gloatCfg));
          tokens.push(quantizeScalarSym(cassPhaseB, gloatCfg));
          tokens.push(cassModB - 47);
        }
      }

      if (customOrigin) {
        tokens.push(
          quantizeScalarSym(origin[0] ?? 0, gloatCfg) - cASyms[0],
          quantizeScalarSym(origin[1] ?? 0, gloatCfg) - cASyms[1],
          quantizeScalarSym(origin[2] ?? 0, gloatCfg) - cASyms[2]
        );
      }

      if (customQuat) {
        tokens.push(
          quantizeScalarSym(nQuat[0] ?? 0, gloatCfg) - qASyms[0],
          quantizeScalarSym(nQuat[1] ?? 0, gloatCfg) - qASyms[1],
          quantizeScalarSym(nQuat[2] ?? 0, gloatCfg) - qASyms[2],
          quantizeScalarSym(nQuat[3] ?? 1, gloatCfg) - qASyms[3]
        );
      }

      const tauSym = quantizeScalarSym(node.smoothTau ?? 0.015, gloatCfg);
      const secCenterSym = quantizeScalarSym(node.sectorCenterRad ?? 0, gloatCfg);
      const secHalfSym = quantizeScalarSym(node.sectorHalfRad ?? 0.55, gloatCfg);
      const spanMinSym = quantizeScalarSym(node.spanMin ?? -1, gloatCfg);
      const spanMaxSym = quantizeScalarSym(node.spanMax ?? 1, gloatCfg);
      const albedo = node.albedo ?? [0.35, 0.65, 0.28];
      const alb0Sym = quantizeScalarSym(albedo[0] ?? 0.35, gloatCfg);
      const alb1Sym = quantizeScalarSym(albedo[1] ?? 0.65, gloatCfg);
      const alb2Sym = quantizeScalarSym(albedo[2] ?? 0.28, gloatCfg);

      tokens.push(tauSym - prevScalars[3]);
      tokens.push(secCenterSym);
      tokens.push(secHalfSym - prevScalars[4]);
      tokens.push(spanMinSym - prevScalars[5]);
      tokens.push(spanMaxSym - prevScalars[6]);
      tokens.push(alb0Sym - prevScalars[7]);
      tokens.push(alb1Sym - prevScalars[8]);
      tokens.push(alb2Sym - prevScalars[9]);

      prevScalars[3] = tauSym;
      prevScalars[4] = secHalfSym;
      prevScalars[5] = spanMinSym;
      prevScalars[6] = spanMaxSym;
      prevScalars[7] = alb0Sym;
      prevScalars[8] = alb1Sym;
      prevScalars[9] = alb2Sym;

      if (hasTwistTaper) {
        tokens.push(quantizeScalarSym(omegaTwist, gloatCfg));
        tokens.push(quantizeScalarSym(taperWeight, gloatCfg));
      }
    }
  }

  if (hasWeights) {
    const shapeFlags = (gw.w1Is2D ? 1 : 0) | (gw.w2Is2D ? 2 : 0) | (gw.hasScale ? 4 : 0);
    tokens.push(shapeFlags, gw.rows1, gw.cols1, gw.rows2, gw.cols2, gw.b1.length, gw.b2.length);
    for (let i = 0; i < gw.flatW1.length; i++) {
      tokens.push(quantizeScalarSym(gw.flatW1[i], gloatCfg, true));
    }
    for (let i = 0; i < gw.b1.length; i++) {
      tokens.push(quantizeScalarSym(gw.b1[i], gloatCfg, false));
    }
    for (let i = 0; i < gw.flatW2.length; i++) {
      tokens.push(quantizeScalarSym(gw.flatW2[i], gloatCfg, true));
    }
    for (let i = 0; i < gw.b2.length; i++) {
      tokens.push(quantizeScalarSym(gw.b2[i], gloatCfg, false));
    }
    if (gw.hasScale) {
      tokens.push(gw.sMin.length);
      for (let i = 0; i < gw.sMin.length; i++) {
        tokens.push(quantizeScalarSym(gw.sMin[i], gloatCfg, false));
      }
      for (let i = 0; i < gw.deltaS.length; i++) {
        tokens.push(quantizeScalarSym(gw.deltaS[i], gloatCfg, true));
      }
    }
  }

  const fib = encodeFibonacciStream(tokens, { signed: true });
  const entropyByteCount = Math.ceil(fib.bitLength / 8);

  const totalLength =
    8 +
    packedChambers.length +
    presetBytes.length +
    nodeIdBytes.length +
    8 +
    entropyByteCount +
    2;

  const wire = new Uint8Array(totalLength);
  const dv = new DataView(wire.buffer);

  dv.setUint32(0, NMT6_MAGIC, false);
  dv.setUint8(4, NMT6_VERSION);
  dv.setUint8(5, flags);
  dv.setUint16(6, nodeCount, false);

  let offset = 8;
  wire.set(packedChambers, offset);
  offset += packedChambers.length;

  if (hasPreset) {
    wire.set(presetBytes, offset);
    offset += presetBytes.length;
  }

  if (hasNodes) {
    wire.set(nodeIdBytes, offset);
    offset += nodeIdBytes.length;
  }

  dv.setUint32(offset, fib.symbolCount >>> 0, false);
  dv.setUint32(offset + 4, fib.bitLength >>> 0, false);
  offset += 8;

  for (let b = 0; b < entropyByteCount; b++) {
    const word = fib.words[b >>> 2];
    wire[offset + b] = (word >>> ((b & 3) * 8)) & 0xFF;
  }
  offset += entropyByteCount;

  const crc = crc16Ccitt(wire.subarray(0, offset));
  dv.setUint16(offset, crc, false);

  return wire;
}

export function decodeCrossingBotanicalNmt6(wireBytes, opts = {}) {
  const buf = toUint8Bytes(wireBytes);
  if (buf.byteLength < 18) {
    throw new Error(`NMT6 frame too short: expected >= 18 bytes, got ${buf.byteLength}`);
  }

  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const magic = dv.getUint32(0, false);
  if (magic !== NMT6_MAGIC) {
    throw new Error(`Invalid NMT6 magic: expected 0x${NMT6_MAGIC.toString(16).toUpperCase()}, got 0x${magic.toString(16).toUpperCase()}`);
  }

  const expectedCrc = dv.getUint16(buf.byteLength - 2, false);
  const actualCrc = crc16Ccitt(buf.subarray(0, buf.byteLength - 2));
  if (actualCrc !== expectedCrc) {
    throw new Error(`NMT6 CRC16 mismatch: expected 0x${expectedCrc.toString(16).padStart(4, '0')}, computed 0x${actualCrc.toString(16).padStart(4, '0')}`);
  }

  const version = dv.getUint8(4);
  if (version !== NMT6_VERSION) {
    throw new Error(`Unsupported NMT6 version: expected ${NMT6_VERSION}, got ${version}`);
  }

  const cfg = opts.gloatConfig ? createGloatConfig(opts.gloatConfig) : DEFAULT_GLOAT_CFG;
  const gloatCfg = {
    width: cfg.width ?? DEFAULT_GLOAT_CFG.width,
    pBits: cfg.pBits ?? DEFAULT_GLOAT_CFG.pBits,
    P: 1 << (cfg.pBits ?? DEFAULT_GLOAT_CFG.pBits),
    mask: cfg.mask ?? DEFAULT_GLOAT_CFG.mask,
    half: cfg.half ?? DEFAULT_GLOAT_CFG.half,
    quarter: cfg.quarter ?? DEFAULT_GLOAT_CFG.quarter,
    maxPosOffset: cfg.maxPosOffset ?? DEFAULT_GLOAT_CFG.maxPosOffset
  };

  const flags = dv.getUint8(5);
  const nodeCount = dv.getUint16(6, false);
  const bodyLimit = buf.byteLength - 2;

  let offset = 8;
  const chamberPackBytes = Math.ceil(nodeCount / 4);
  if (offset + chamberPackBytes > bodyLimit) {
    throw new Error('NMT6 truncated inside chamber mask block');
  }
  const chamberMasks = new Uint8Array(nodeCount);
  for (let i = 0; i < nodeCount; i++) {
    chamberMasks[i] = (buf[offset + (i >>> 2)] >>> ((i & 3) * 2)) & 0x03;
  }
  offset += chamberPackBytes;

  let presetName = null;
  if ((flags & FLAG_HAS_PRESET) !== 0) {
    if (offset >= bodyLimit) throw new Error('NMT6 truncated inside preset section');
    const tag = dv.getUint8(offset++);
    if (tag >= 1 && tag <= KNOWN_PRESETS.length) {
      presetName = KNOWN_PRESETS[tag - 1];
    } else if (tag === 0xFF) {
      if (offset >= bodyLimit) throw new Error('NMT6 truncated inside preset length');
      const len = dv.getUint8(offset++);
      if (offset + len > bodyLimit) throw new Error('NMT6 truncated inside preset name');
      presetName = decodeAsciiBytes(buf, offset, len);
      offset += len;
    } else {
      throw new Error(`Invalid NMT6 preset tag: ${tag}`);
    }
  }

  let nodeIds = [];
  if ((flags & FLAG_HAS_NODES) !== 0) {
    const idDecoded = decodeNodeIdBlock(buf.subarray(0, bodyLimit), offset, nodeCount);
    nodeIds = idDecoded.ids;
    offset = idDecoded.nextOffset;
  }

  if (offset + 8 > bodyLimit) {
    throw new Error('NMT6 truncated before Fibonacci entropy header');
  }
  const symbolCount = dv.getUint32(offset, false);
  const bitLength = dv.getUint32(offset + 4, false);
  offset += 8;

  const entropyByteCount = Math.ceil(bitLength / 8);
  if (offset + entropyByteCount !== bodyLimit) {
    throw new Error(`NMT6 entropy payload length mismatch: expected ${entropyByteCount} bytes, remaining ${bodyLimit - offset}`);
  }

  const wordCount = Math.max(1, Math.ceil(bitLength / 32));
  const words = new Uint32Array(wordCount);
  for (let b = 0; b < entropyByteCount; b++) {
    words[b >>> 2] |= (buf[offset + b] << ((b & 3) * 8)) >>> 0;
  }

  const tokens = decodeFibonacciStream(words, symbolCount, { signed: true, bitLength });
  let cursor = 0;
  const nextToken = () => {
    if (cursor >= tokens.length) {
      throw new Error('NMT6 Fibonacci token stream underflow');
    }
    return tokens[cursor++];
  };

  const dagEdgeShape = nextToken();

  const z6 = [0, 0, 0, 0, 0, 0];
  if ((flags & FLAG_HAS_Z6) !== 0) {
    for (let i = 0; i < 6; i++) {
      z6[i] = dequantizeScalarSym(nextToken(), gloatCfg);
    }
  }

  const channels40 = new Array(40).fill(0);
  if ((flags & FLAG_HAS_CHANNELS40) !== 0) {
    for (let i = 0; i < 40; i++) {
      channels40[i] = dequantizeScalarSym(nextToken(), gloatCfg);
    }
  }

  const nodes = [];
  const dagEdges = [];

  if ((flags & FLAG_HAS_NODES) !== 0) {
    const prevScalars = new Int32Array(12);
    for (let i = 0; i < nodeCount; i++) {
      const parentPlus1 = nextToken();
      const parentIndex = parentPlus1 - 1;
      const role = nextToken();
      const collarMode = nextToken();
      const nodeFlags = nextToken();

      const cASyms = [nextToken(), nextToken(), nextToken()];
      const qASyms = [nextToken(), nextToken(), nextToken(), nextToken()];

      const majASym = prevScalars[0] + nextToken();
      const minASym = prevScalars[1] + nextToken();
      const polASym = prevScalars[2] + nextToken();
      prevScalars[0] = majASym;
      prevScalars[1] = minASym;
      prevScalars[2] = polASym;

      let kappaA = 0;
      let cassAmpA = 0;
      let cassPhaseA = 0;
      let cassModA = 47;
      if ((nodeFlags & NODE_FLAG_MOD_A) !== 0) {
        kappaA = dequantizeScalarSym(nextToken(), gloatCfg);
        cassAmpA = dequantizeScalarSym(nextToken(), gloatCfg);
        cassPhaseA = dequantizeScalarSym(nextToken(), gloatCfg);
        cassModA = 47 + nextToken();
      }

      const centerA = [
        dequantizeScalarSym(cASyms[0], gloatCfg),
        dequantizeScalarSym(cASyms[1], gloatCfg),
        dequantizeScalarSym(cASyms[2], gloatCfg)
      ];
      const quatA = [
        dequantizeScalarSym(qASyms[0], gloatCfg),
        dequantizeScalarSym(qASyms[1], gloatCfg),
        dequantizeScalarSym(qASyms[2], gloatCfg),
        dequantizeScalarSym(qASyms[3], gloatCfg)
      ];
      const majorRA = dequantizeScalarSym(majASym, gloatCfg);
      const minorRA = dequantizeScalarSym(minASym, gloatCfg);
      const poloidalBA = dequantizeScalarSym(polASym, gloatCfg);

      const torusA = {
        center: centerA,
        rotorQuat: quatA,
        majorR: majorRA,
        minorR: minorRA,
        poloidalB: poloidalBA,
        torsionKappa: kappaA,
        cassiniAmp: cassAmpA,
        cassiniPhase: cassPhaseA,
        cassiniModulus: cassModA
      };

      let torusB = null;
      if ((nodeFlags & NODE_FLAG_HAS_TORUS_B) !== 0) {
        const cBSyms = [
          cASyms[0] + nextToken(),
          cASyms[1] + nextToken(),
          cASyms[2] + nextToken()
        ];
        const qBSyms = [
          qASyms[0] + nextToken(),
          qASyms[1] + nextToken(),
          qASyms[2] + nextToken(),
          qASyms[3] + nextToken()
        ];
        const majBSym = majASym + nextToken();
        const minBSym = minASym + nextToken();
        const polBSym = polASym + nextToken();

        let kappaB = 0;
        let cassAmpB = 0;
        let cassPhaseB = 0;
        let cassModB = 47;
        if ((nodeFlags & NODE_FLAG_MOD_B) !== 0) {
          kappaB = dequantizeScalarSym(nextToken(), gloatCfg);
          cassAmpB = dequantizeScalarSym(nextToken(), gloatCfg);
          cassPhaseB = dequantizeScalarSym(nextToken(), gloatCfg);
          cassModB = 47 + nextToken();
        }

        torusB = {
          center: [
            dequantizeScalarSym(cBSyms[0], gloatCfg),
            dequantizeScalarSym(cBSyms[1], gloatCfg),
            dequantizeScalarSym(cBSyms[2], gloatCfg)
          ],
          rotorQuat: [
            dequantizeScalarSym(qBSyms[0], gloatCfg),
            dequantizeScalarSym(qBSyms[1], gloatCfg),
            dequantizeScalarSym(qBSyms[2], gloatCfg),
            dequantizeScalarSym(qBSyms[3], gloatCfg)
          ],
          majorR: dequantizeScalarSym(majBSym, gloatCfg),
          minorR: dequantizeScalarSym(minBSym, gloatCfg),
          poloidalB: dequantizeScalarSym(polBSym, gloatCfg),
          torsionKappa: kappaB,
          cassiniAmp: cassAmpB,
          cassiniPhase: cassPhaseB,
          cassiniModulus: cassModB
        };
      }

      let nodeOrigin = centerA.slice();
      if ((nodeFlags & NODE_FLAG_CUSTOM_ORIGIN) !== 0) {
        nodeOrigin = [
          dequantizeScalarSym(cASyms[0] + nextToken(), gloatCfg),
          dequantizeScalarSym(cASyms[1] + nextToken(), gloatCfg),
          dequantizeScalarSym(cASyms[2] + nextToken(), gloatCfg)
        ];
      }

      let nodeQuat = quatA.slice();
      if ((nodeFlags & NODE_FLAG_CUSTOM_QUAT) !== 0) {
        nodeQuat = [
          dequantizeScalarSym(qASyms[0] + nextToken(), gloatCfg),
          dequantizeScalarSym(qASyms[1] + nextToken(), gloatCfg),
          dequantizeScalarSym(qASyms[2] + nextToken(), gloatCfg),
          dequantizeScalarSym(qASyms[3] + nextToken(), gloatCfg)
        ];
      }

      const tauSym = prevScalars[3] + nextToken();
      const secCenterSym = nextToken();
      const secHalfSym = prevScalars[4] + nextToken();
      const spanMinSym = prevScalars[5] + nextToken();
      const spanMaxSym = prevScalars[6] + nextToken();
      const alb0Sym = prevScalars[7] + nextToken();
      const alb1Sym = prevScalars[8] + nextToken();
      const alb2Sym = prevScalars[9] + nextToken();

      prevScalars[3] = tauSym;
      prevScalars[4] = secHalfSym;
      prevScalars[5] = spanMinSym;
      prevScalars[6] = spanMaxSym;
      prevScalars[7] = alb0Sym;
      prevScalars[8] = alb1Sym;
      prevScalars[9] = alb2Sym;

      let omegaTwist = 0;
      let taperWeight = 0;
      if ((nodeFlags & NODE_FLAG_TWIST_TAPER) !== 0) {
        omegaTwist = dequantizeScalarSym(nextToken(), gloatCfg);
        taperWeight = dequantizeScalarSym(nextToken(), gloatCfg);
      }

      const id = nodeIds[i] ?? i;
      const parentId = parentIndex >= 0 && parentIndex < nodeIds.length ? nodeIds[parentIndex] : null;
      const chamberMode = chamberMasks[i];

      const reconstructed = {
        id,
        parentId,
        role,
        chamberMode,
        collarMode,
        smoothTau: dequantizeScalarSym(tauSym, gloatCfg),
        torusA,
        torusB,
        nodeOrigin,
        nodeQuat,
        omegaTwist,
        sectorCenterRad: dequantizeScalarSym(secCenterSym, gloatCfg),
        sectorHalfRad: dequantizeScalarSym(secHalfSym, gloatCfg),
        spanMin: dequantizeScalarSym(spanMinSym, gloatCfg),
        spanMax: dequantizeScalarSym(spanMaxSym, gloatCfg),
        taperWeight,
        albedo: [
          dequantizeScalarSym(alb0Sym, gloatCfg),
          dequantizeScalarSym(alb1Sym, gloatCfg),
          dequantizeScalarSym(alb2Sym, gloatCfg)
        ]
      };

      if ((nodeFlags & NODE_FLAG_FLAT_MIRROR) !== 0) {
        reconstructed.center = centerA.slice();
        reconstructed.rotorQuat = quatA.slice();
        reconstructed.majorR = majorRA;
        reconstructed.minorR = minorRA;
        reconstructed.poloidalB = poloidalBA;
        reconstructed.torsionKappa = kappaA;
      }

      nodes.push(reconstructed);

      if (parentIndex >= 0 && parentIndex < nodeCount) {
        if (dagEdgeShape === 2) {
          dagEdges.push([parentId, id]);
        } else if (dagEdgeShape === 1) {
          dagEdges.push({ from: parentId, to: id, parentIndex, childIndex: i, role });
        } else {
          dagEdges.push({ parentId, childId: id, parentIndex, childIndex: i, role });
        }
      }
    }
  }

  let generatorWeights = null;
  if ((flags & FLAG_HAS_WEIGHTS) !== 0) {
    const shapeFlags = nextToken();
    const rows1 = nextToken();
    const cols1 = nextToken();
    const rows2 = nextToken();
    const cols2 = nextToken();
    const b1Len = nextToken();
    const b2Len = nextToken();

    const w1Is2D = (shapeFlags & 1) !== 0;
    const w2Is2D = (shapeFlags & 2) !== 0;
    const hasScale = (shapeFlags & 4) !== 0;

    let W1;
    if (w1Is2D) {
      W1 = new Array(rows1);
      for (let r = 0; r < rows1; r++) {
        const row = new Array(cols1);
        for (let c = 0; c < cols1; c++) {
          row[c] = Math.max(0, dequantizeScalarSym(nextToken(), gloatCfg));
        }
        W1[r] = row;
      }
    } else {
      W1 = new Array(rows1);
      for (let i = 0; i < rows1; i++) {
        W1[i] = Math.max(0, dequantizeScalarSym(nextToken(), gloatCfg));
      }
    }

    const b1 = new Array(b1Len);
    for (let i = 0; i < b1Len; i++) {
      b1[i] = dequantizeScalarSym(nextToken(), gloatCfg);
    }

    let W2;
    if (w2Is2D) {
      W2 = new Array(rows2);
      for (let r = 0; r < rows2; r++) {
        const row = new Array(cols2);
        for (let c = 0; c < cols2; c++) {
          row[c] = Math.max(0, dequantizeScalarSym(nextToken(), gloatCfg));
        }
        W2[r] = row;
      }
    } else {
      W2 = new Array(rows2);
      for (let i = 0; i < rows2; i++) {
        W2[i] = Math.max(0, dequantizeScalarSym(nextToken(), gloatCfg));
      }
    }

    const b2 = new Array(b2Len);
    for (let i = 0; i < b2Len; i++) {
      b2[i] = dequantizeScalarSym(nextToken(), gloatCfg);
    }

    generatorWeights = { W1, b1, W2, b2 };
    if (hasScale) {
      const sLen = nextToken();
      const sMin = new Array(sLen);
      const deltaS = new Array(sLen);
      for (let i = 0; i < sLen; i++) {
        sMin[i] = dequantizeScalarSym(nextToken(), gloatCfg);
      }
      for (let i = 0; i < sLen; i++) {
        deltaS[i] = Math.max(0, dequantizeScalarSym(nextToken(), gloatCfg));
      }
      generatorWeights.sMin = sMin;
      generatorWeights.deltaS = deltaS;
    }
  }

  return {
    magic: NMT6_MAGIC,
    version: NMT6_VERSION,
    presetName,
    z6,
    channels40,
    chamberMasks,
    nodes,
    dagEdges,
    generatorWeights
  };
}

function accumulatePairError(stats, origVal, decVal) {
  const a = Number(origVal ?? 0);
  const b = Number(decVal ?? 0);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return;
  const diff = a - b;
  stats.sumSqErr += diff * diff;
  stats.count += 1;
  const absA = Math.abs(a);
  if (absA > stats.maxAbs) stats.maxAbs = absA;
}

function accumulateVecError(stats, origVec, decVec, len) {
  if (!origVec || !decVec) return;
  for (let i = 0; i < len; i++) {
    accumulatePairError(stats, origVec[i], decVec[i]);
  }
}

export function inspectNmt6WireTelemetry(sceneOrPayload, opts = {}) {
  const wire = encodeCrossingBotanicalNmt6(sceneOrPayload, opts);
  const decoded = decodeCrossingBotanicalNmt6(wire, opts);

  const origNodes = Array.isArray(sceneOrPayload?.nodes) ? sceneOrPayload.nodes : [];
  const weightCount = countGeneratorWeightScalars(
    sceneOrPayload?.generatorWeights ?? sceneOrPayload?.generator ?? null
  );
  const rawBytes = (6 + 40) * 8 + origNodes.length * 128 + weightCount * 8;
  const compressionRatio = rawBytes / Math.max(1, wire.byteLength);

  const stats = { sumSqErr: 0, count: 0, maxAbs: 0 };

  if (sceneOrPayload?.z6 != null) {
    accumulateVecError(stats, sceneOrPayload.z6, decoded.z6, 6);
  } else {
    accumulateVecError(stats, [0, 0, 0, 0, 0, 0], decoded.z6, 6);
  }

  if (sceneOrPayload?.channels40 != null) {
    accumulateVecError(stats, sceneOrPayload.channels40, decoded.channels40, 40);
  }

  let chamberMaskExact = decoded.chamberMasks.length === origNodes.length && decoded.nodes.length === origNodes.length;

  for (let i = 0; i < origNodes.length; i++) {
    const orig = origNodes[i] ?? {};
    const dec = decoded.nodes[i] ?? {};
    const expectedMask = (Number(orig.chamberMode ?? 1) | 0) & 0x03;
    const expectedRole = Math.max(0, Number(orig.role ?? 0) | 0);
    const expectedParent = (orig.parentId === undefined || orig.parentId === -1) ? null : orig.parentId;

    if (
      decoded.chamberMasks[i] !== expectedMask ||
      dec.chamberMode !== expectedMask ||
      dec.role !== expectedRole ||
      (dec.parentId ?? null) !== expectedParent
    ) {
      chamberMaskExact = false;
    }

    if (orig.torusA && typeof orig.torusA === 'object') {
      accumulateVecError(stats, orig.torusA.center, dec.torusA?.center, 3);
      accumulateVecError(stats, orig.torusA.rotorQuat, dec.torusA?.rotorQuat, 4);
      accumulatePairError(stats, orig.torusA.majorR, dec.torusA?.majorR);
      accumulatePairError(stats, orig.torusA.minorR, dec.torusA?.minorR);
      accumulatePairError(stats, orig.torusA.poloidalB, dec.torusA?.poloidalB);
      if (orig.torusA.torsionKappa !== undefined) {
        accumulatePairError(stats, orig.torusA.torsionKappa, dec.torusA?.torsionKappa);
      }
      if (orig.torusA.cassiniAmp !== undefined) {
        accumulatePairError(stats, orig.torusA.cassiniAmp, dec.torusA?.cassiniAmp);
      }
      if (orig.torusA.cassiniPhase !== undefined) {
        accumulatePairError(stats, orig.torusA.cassiniPhase, dec.torusA?.cassiniPhase);
      }
    } else {
      if (orig.center) accumulateVecError(stats, orig.center, dec.center ?? dec.torusA?.center, 3);
      if (orig.rotorQuat) accumulateVecError(stats, orig.rotorQuat, dec.rotorQuat ?? dec.torusA?.rotorQuat, 4);
      if (orig.majorR !== undefined) accumulatePairError(stats, orig.majorR, dec.majorR ?? dec.torusA?.majorR);
      if (orig.minorR !== undefined) accumulatePairError(stats, orig.minorR, dec.minorR ?? dec.torusA?.minorR);
      if (orig.poloidalB !== undefined) accumulatePairError(stats, orig.poloidalB, dec.poloidalB ?? dec.torusA?.poloidalB);
      if (orig.torsionKappa !== undefined) accumulatePairError(stats, orig.torsionKappa, dec.torsionKappa ?? dec.torusA?.torsionKappa);
    }

    if (orig.torusB && typeof orig.torusB === 'object') {
      accumulateVecError(stats, orig.torusB.center, dec.torusB?.center, 3);
      accumulateVecError(stats, orig.torusB.rotorQuat, dec.torusB?.rotorQuat, 4);
      accumulatePairError(stats, orig.torusB.majorR, dec.torusB?.majorR);
      accumulatePairError(stats, orig.torusB.minorR, dec.torusB?.minorR);
      accumulatePairError(stats, orig.torusB.poloidalB, dec.torusB?.poloidalB);
      if (orig.torusB.torsionKappa !== undefined) {
        accumulatePairError(stats, orig.torusB.torsionKappa, dec.torusB?.torsionKappa);
      }
      if (orig.torusB.cassiniAmp !== undefined) {
        accumulatePairError(stats, orig.torusB.cassiniAmp, dec.torusB?.cassiniAmp);
      }
      if (orig.torusB.cassiniPhase !== undefined) {
        accumulatePairError(stats, orig.torusB.cassiniPhase, dec.torusB?.cassiniPhase);
      }
    }

    if (orig.nodeOrigin) accumulateVecError(stats, orig.nodeOrigin, dec.nodeOrigin, 3);
    if (orig.nodeQuat) accumulateVecError(stats, orig.nodeQuat, dec.nodeQuat, 4);
    if (orig.smoothTau !== undefined) accumulatePairError(stats, orig.smoothTau, dec.smoothTau);
    if (orig.omegaTwist !== undefined) accumulatePairError(stats, orig.omegaTwist, dec.omegaTwist);
    if (orig.sectorCenterRad !== undefined) accumulatePairError(stats, orig.sectorCenterRad, dec.sectorCenterRad);
    if (orig.sectorHalfRad !== undefined) accumulatePairError(stats, orig.sectorHalfRad, dec.sectorHalfRad);
    if (orig.spanMin !== undefined) accumulatePairError(stats, orig.spanMin, dec.spanMin);
    if (orig.spanMax !== undefined) accumulatePairError(stats, orig.spanMax, dec.spanMax);
    if (orig.taperWeight !== undefined) accumulatePairError(stats, orig.taperWeight, dec.taperWeight);
    if (orig.albedo) accumulateVecError(stats, orig.albedo, dec.albedo, 3);
  }

  const origGw = extractGeneratorWeights(sceneOrPayload?.generatorWeights ?? sceneOrPayload?.generator ?? null);
  const decGw = extractGeneratorWeights(decoded.generatorWeights);
  if (origGw && decGw) {
    accumulateVecError(stats, origGw.flatW1, decGw.flatW1, origGw.flatW1.length);
    accumulateVecError(stats, origGw.b1, decGw.b1, origGw.b1.length);
    accumulateVecError(stats, origGw.flatW2, decGw.flatW2, origGw.flatW2.length);
    accumulateVecError(stats, origGw.b2, decGw.b2, origGw.b2.length);
    if (origGw.hasScale && decGw.hasScale) {
      accumulateVecError(stats, origGw.sMin, decGw.sMin, origGw.sMin.length);
      accumulateVecError(stats, origGw.deltaS, decGw.deltaS, origGw.deltaS.length);
    }
  }

  const mse = stats.count > 0 ? stats.sumSqErr / stats.count : 0;
  const peakSq = Math.max(stats.maxAbs * stats.maxAbs, 1.0);
  const roundTripPsnrDb = 10 * Math.log10(peakSq / Math.max(mse, 1e-12));

  const totalBits = wire.byteLength * 8;
  const bitPositions = [];
  if (totalBits <= 2048) {
    for (let b = 0; b < totalBits; b++) bitPositions.push(b);
  } else {
    const chosen = new Set();
    for (let b = 0; b < 64; b++) chosen.add(b);
    for (let b = Math.max(0, totalBits - 32); b < totalBits; b++) chosen.add(b);
    const sweepCount = 256;
    for (let s = 0; s < sweepCount; s++) {
      chosen.add(Math.floor((s * (totalBits - 1)) / (sweepCount - 1)));
    }
    for (const pos of chosen) bitPositions.push(pos);
  }

  const scratch = new Uint8Array(wire);
  let singleBitRejected = 0;
  for (let t = 0; t < bitPositions.length; t++) {
    const bitIdx = bitPositions[t];
    const byteIdx = bitIdx >>> 3;
    const mask = 1 << (bitIdx & 7);
    scratch[byteIdx] ^= mask;
    let rejected = false;
    try {
      decodeCrossingBotanicalNmt6(scratch, opts);
    } catch {
      rejected = true;
    }
    scratch[byteIdx] ^= mask;
    if (rejected) singleBitRejected += 1;
  }

  const singleBitTrials = bitPositions.length;
  const singleBitRejectionRate = singleBitTrials > 0 ? singleBitRejected / singleBitTrials : 1.0;

  return {
    magicValid: decoded.magic === NMT6_MAGIC,
    wireBytes: wire.byteLength,
    rawBytes,
    compressionRatio,
    roundTripPsnrDb,
    chamberMaskExact,
    singleBitTrials,
    singleBitRejected,
    singleBitRejectionRate,
    decoded
  };
}
