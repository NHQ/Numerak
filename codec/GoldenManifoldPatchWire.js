import * as GoldenFibonacciEntropy from './GoldenFibonacciEntropy.js';
import {
  symDiv2584,
  applySequencyFilterFH16,
  M18,
} from '../engine/manifold_factory/GoldenSequencyFilter.js';
import {
  stepZeck12Crossover,
} from '../engine/manifold_factory/GoldenOctaveCrossover.js';
import {
  COS_Q16,
  cassiniResidues,
  quantizeCoupledCoeffs,
  applyTopologyAWalshCoupler,
  applyTopologyBHurwitzCoupler,
  applyGuardedBiquadOrFir,
  stepLtvLiouvilleWebsterSweep,
} from '../engine/manifold_factory/GoldenFormantResonator.js';

export const VOICE_WORDS = 140;
export const VOICE_VEC4_COUNT = 35;
export const VOICE_BYTES = 560;
export { M18 };
export const BIHARMONIC_ETA_NUM = 610;
export const TIER1_BASE_F11 = 89;
export const TIER1_MAX_DEPTH = 9;

export const FLAG_LOCK_W2_DORMANT = 1;
export const FLAG_TOPOLOGY_B_HURWITZ = 2;
export const FLAG_ENABLE_LTV_HORN = 4;
export const FLAG_FORCE_FIR_FALLBACK = 8;

export const CSP_PRIORITIES = Object.freeze({
  F50: 12586269025n,
  F25: 75025n,
  F2: 1n,
});

export const FIB_U64 = (() => {
  const f = new BigUint64Array(93);
  f[0] = 0n;
  f[1] = 1n;
  for (let i = 2; i < 93; i++) {
    f[i] = f[i - 1] + f[i - 2];
  }
  return f;
})();

// Exact self-dual symmetric Extended Golay-24 [24, 12, 8] parity matrix B (B^T = B, B^2 = I_12)
const QR11 = new Set([1, 3, 4, 5, 9]);

export const GOLAY_B = (() => {
  const b = new Uint16Array(12);
  for (let i = 0; i < 11; i++) {
    let row = 1; // col 11 -> bit 0
    for (let j = 0; j < 11; j++) {
      if (!QR11.has((i + j) % 11)) {
        row |= (1 << (11 - j));
      }
    }
    b[i] = row;
  }
  b[11] = 0xFFE; // cols 0..10 -> bits 11..1, col 11 -> 0
  return b;
})();

function popcount12(v) {
  let x = v & 0xFFF;
  let c = 0;
  while (x !== 0) {
    x &= (x - 1);
    c++;
  }
  return c;
}

function parity12(v) {
  const x = v & 0xFFF;
  let acc = 0;
  for (let i = 0; i < 12; i++) {
    if (((x >>> (11 - i)) & 1) !== 0) {
      acc ^= GOLAY_B[i];
    }
  }
  return acc & 0xFFF;
}

export function encodeGolay24(data12) {
  const d = data12 & 0xFFF;
  return (((d << 12) | parity12(d)) >>> 0);
}

export function decodeGolay24(codeword24) {
  const cw = codeword24 & 0xFFFFFF;
  const w_hi = (cw >>> 12) & 0xFFF;
  const w_lo = cw & 0xFFF;
  const s = (parity12(w_hi) ^ w_lo) & 0xFFF;

  let e_hi = 0;
  let e_lo = 0;
  let found = false;

  if (popcount12(s) <= 3) {
    e_hi = 0;
    e_lo = s;
    found = true;
  }

  if (!found) {
    for (let i = 0; i < 12; i++) {
      const t = (s ^ GOLAY_B[i]) & 0xFFF;
      if (popcount12(t) <= 2) {
        e_hi = 1 << (11 - i);
        e_lo = t;
        found = true;
        break;
      }
    }
  }

  if (!found) {
    const sB = parity12(s);
    if (popcount12(sB) <= 3) {
      e_hi = sB;
      e_lo = 0;
      found = true;
    } else {
      for (let i = 0; i < 12; i++) {
        const t = (sB ^ GOLAY_B[i]) & 0xFFF;
        if (popcount12(t) <= 2) {
          e_hi = t;
          e_lo = 1 << (11 - i);
          found = true;
          break;
        }
      }
    }
  }

  if (!found) {
    return {
      data12: w_hi,
      codeword24: cw >>> 0,
      errorsCorrected: 0,
      uncorrectable: true,
    };
  }

  const corrHi = (w_hi ^ e_hi) & 0xFFF;
  const corrLo = (w_lo ^ e_lo) & 0xFFF;
  const corrected = (((corrHi << 12) | corrLo) >>> 0);
  return {
    data12: corrHi,
    codeword24: corrected,
    errorsCorrected: popcount12(e_hi) + popcount12(e_lo),
    uncorrectable: false,
  };
}

export function packTier0Header({
  lockW1SyncOffset = 26,
  dormantEquilibrium = false,
  topologyB = false,
  ltvHorn = false,
  filterOrderK = 1,
} = {}) {
  const syncBits = (lockW1SyncOffset | 0) & 0x1F;
  const rawOrder = filterOrderK | 0;
  const clampedOrder = rawOrder < 1 ? 1 : (rawOrder > 4 ? 4 : rawOrder);
  const data12 = (
    syncBits |
    ((dormantEquilibrium ? 1 : 0) << 5) |
    ((topologyB ? 1 : 0) << 6) |
    ((ltvHorn ? 1 : 0) << 7) |
    (((clampedOrder - 1) & 0x3) << 8) |
    (0b10 << 10)
  ) & 0xFFF;
  return {
    data12,
    codeword24: encodeGolay24(data12),
  };
}

export function unpackTier0Header(codeword24) {
  const dec = decodeGolay24(codeword24);
  const d = dec.data12;
  return {
    lockW1SyncOffset: d & 0x1F,
    dormantEquilibrium: ((d >>> 5) & 1) !== 0,
    topologyB: ((d >>> 6) & 1) !== 0,
    ltvHorn: ((d >>> 7) & 1) !== 0,
    filterOrderK: ((d >>> 8) & 0x3) + 1,
    version: (d >>> 10) & 0x3,
    errorsCorrected: dec.errorsCorrected,
    uncorrectable: dec.uncorrectable,
  };
}

export function packU64ToVec2(valBigInt) {
  const v = BigInt(valBigInt);
  if (v < 0n || v > 0xFFFFFFFFFFFFFFFFn) {
    throw new RangeError(`packU64ToVec2 requires unsigned 64-bit BigInt, got ${v}`);
  }
  return {
    lo: Number(v & 0xFFFFFFFFn) >>> 0,
    hi: Number((v >> 32n) & 0xFFFFFFFFn) >>> 0,
  };
}

export function unpackVec2ToU64(lo, hi) {
  return (BigInt(hi >>> 0) << 32n) | BigInt(lo >>> 0);
}

export function divMod89Vec2(lo, hi) {
  const hiU = hi >>> 0;
  const loU = lo >>> 0;
  const qHi = Math.floor(hiU / 89) >>> 0;
  const rHi = (hiU - Math.imul(qHi, 89)) >>> 0;
  const t1 = ((rHi << 16) | (loU >>> 16)) >>> 0;
  const qMid = Math.floor(t1 / 89) >>> 0;
  const rMid = (t1 - Math.imul(qMid, 89)) >>> 0;
  const t0 = ((rMid << 16) | (loU & 0xFFFF)) >>> 0;
  const qLoPart = Math.floor(t0 / 89) >>> 0;
  const rem = (t0 - Math.imul(qLoPart, 89)) >>> 0;
  const qLo = ((qMid << 16) | qLoPart) >>> 0;
  return { qLo, qHi, rem };
}

export function encodeTier1TreeAddress(pathDigits, depth = pathDigits.length) {
  const d = depth | 0;
  if (d < 0 || d > TIER1_MAX_DEPTH) {
    throw new RangeError(`Tier-1 depth must be in [0, ${TIER1_MAX_DEPTH}], got ${d}`);
  }
  let addressU64 = 0n;
  let weight = 1n;
  const base = BigInt(TIER1_BASE_F11);
  for (let i = 0; i < d; i++) {
    const digit = (pathDigits[i] ?? 0) | 0;
    if (digit < 0 || digit >= TIER1_BASE_F11) {
      throw new RangeError(`Tier-1 digit out of range [0, 88]: ${digit}`);
    }
    addressU64 += BigInt(digit) * weight;
    weight *= base;
  }
  const { lo, hi } = packU64ToVec2(addressU64);
  return { addressU64, lo, hi, depth: d };
}

export function decodeTier1TreeAddress(lo, hi, depth = 9) {
  const d = Math.max(0, Math.min(TIER1_MAX_DEPTH, depth | 0));
  let curLo = lo >>> 0;
  let curHi = hi >>> 0;
  let foldedSymbol = 0;
  const pathDigits = new Array(d);
  for (let i = 0; i < d; i++) {
    const step = divMod89Vec2(curLo, curHi);
    pathDigits[i] = step.rem;
    foldedSymbol = ((Math.imul(foldedSymbol, 33) >>> 0) ^ (step.rem >>> 0)) >>> 0;
    curLo = step.qLo;
    curHi = step.qHi;
  }
  return {
    pathDigits,
    depth: d,
    addressU64: unpackVec2ToU64(lo, hi),
    foldedSymbol: foldedSymbol >>> 0,
  };
}

export function encodeZeckendorfU64Bits(valBigInt) {
  const v = BigInt(valBigInt);
  if (v <= 0n) {
    throw new RangeError(`encodeZeckendorfU64Bits requires positive BigInt >= 1n, got ${v}`);
  }
  let hi = 2;
  while (hi < 92 && FIB_U64[hi + 1] <= v) {
    hi++;
  }
  const len = hi - 1;
  const bits = new Array(len + 1);
  let rem = v;
  for (let k = hi; k >= 2; k--) {
    if (FIB_U64[k] <= rem) {
      bits[k - 2] = '1';
      rem -= FIB_U64[k];
    } else {
      bits[k - 2] = '0';
    }
  }
  bits[len] = '1';
  return bits.join('');
}

export function decodeZeckendorfU64Bits(bitString, startOffset = 0) {
  if (typeof bitString !== 'string') {
    throw new TypeError('decodeZeckendorfU64Bits requires a binary string');
  }
  let pos = startOffset | 0;
  let acc = 0n;
  let prevOne = false;
  let fibIdx = 2;
  while (pos < bitString.length) {
    const ch = bitString[pos++];
    if (ch === '1') {
      if (prevOne) {
        return { value: acc, nextOffset: pos };
      }
      if (fibIdx >= 93) {
        throw new RangeError('Zeckendorf codeword exceeds 64-bit Fibonacci table');
      }
      acc += FIB_U64[fibIdx];
      prevOne = true;
    } else if (ch === '0') {
      prevOne = false;
    } else {
      throw new SyntaxError(`Invalid bit '${ch}' in Zeckendorf bitstream at offset ${pos - 1}`);
    }
    fibIdx++;
  }
  throw new RangeError('Unterminated Zeckendorf codeword (missing 11 terminator)');
}

export function encodePatchWireFrame({
  header = {},
  tier1Path = [0],
  octaveLanes12 = new Int32Array(12),
} = {}) {
  const packedHeader = packTier0Header({
    ...header,
    lockW1SyncOffset: 26,
  });
  const golayHeader24 = packedHeader.codeword24;
  const headerBits = golayHeader24.toString(2).padStart(24, '0');
  const lockW1Sync = '11';

  const tier1 = encodeTier1TreeAddress(tier1Path, tier1Path.length);
  const tier1AddrBits = encodeZeckendorfU64Bits(tier1.addressU64 + 1n);
  const tier1DepthBits = encodeZeckendorfU64Bits(BigInt(tier1.depth + 1));

  const laneChunks = new Array(12);
  for (let i = 0; i < 12; i++) {
    const raw = (octaveLanes12 && i < octaveLanes12.length ? octaveLanes12[i] : 0) | 0;
    const zz = raw >= 0 ? (BigInt(raw) * 2n + 1n) : (BigInt(-raw) * 2n);
    laneChunks[i] = encodeZeckendorfU64Bits(zz);
  }

  const trailingSentinel = '11';
  const bitstream =
    headerBits +
    lockW1Sync +
    tier1AddrBits +
    tier1DepthBits +
    laneChunks.join('') +
    trailingSentinel;

  return {
    bitstream,
    golayHeader24,
    lockW1SyncOffset: 26,
    tier1Lo: tier1.lo,
    tier1Hi: tier1.hi,
    tier1Depth: tier1.depth,
    tier1AddressU64: tier1.addressU64,
  };
}

export function decodePatchWireFrame(bitstream) {
  if (typeof bitstream !== 'string' || bitstream.length < 28) {
    throw new RangeError('Patch-wire bitstream too short');
  }
  const rawHeaderBits = bitstream.slice(0, 24);
  const rawHeader24 = parseInt(rawHeaderBits, 2) >>> 0;
  const header = unpackTier0Header(rawHeader24);

  const lockW1SyncValid = bitstream.slice(24, 26) === '11';
  const addrDec = decodeZeckendorfU64Bits(bitstream, 26);
  const tier1AddressU64 = addrDec.value - 1n;
  const depthDec = decodeZeckendorfU64Bits(bitstream, addrDec.nextOffset);
  const tier1Depth = Number(depthDec.value - 1n);

  const { lo: tier1Lo, hi: tier1Hi } = packU64ToVec2(tier1AddressU64);
  const tier1Decoded = decodeTier1TreeAddress(tier1Lo, tier1Hi, tier1Depth);

  const octaveLanes12 = new Int32Array(12);
  let cursor = depthDec.nextOffset;
  for (let i = 0; i < 12; i++) {
    const laneDec = decodeZeckendorfU64Bits(bitstream, cursor);
    const zz = laneDec.value;
    octaveLanes12[i] = (zz & 1n) === 1n
      ? (Number((zz - 1n) >> 1n) | 0)
      : ((-Number(zz >> 1n)) | 0);
    cursor = laneDec.nextOffset;
  }

  const trailingSentinelValid = bitstream.slice(cursor, cursor + 2) === '11';

  return {
    header,
    golayHeader24: header.codeword24,
    lockW1SyncOffset: header.lockW1SyncOffset,
    lockW1SyncValid,
    trailingSentinelValid,
    tier1AddressU64,
    tier1Lo,
    tier1Hi,
    tier1Depth,
    pathDigits: tier1Decoded.pathDigits,
    tier1Path: tier1Decoded.pathDigits,
    foldedSymbol: tier1Decoded.foldedSymbol,
    octaveLanes12,
  };
}

export function inspectReadOnlyEntropyInterop() {
  const exportedKeys = Object.keys(GoldenFibonacciEntropy).sort();
  const hasStreamCodec =
    typeof GoldenFibonacciEntropy.encodeFibonacciStream === 'function' &&
    typeof GoldenFibonacciEntropy.decodeFibonacciStream === 'function';
  let roundTripOk = false;
  if (hasStreamCodec) {
    const sample = Int32Array.from([0, 1, -1, 13, -89]);
    const enc = GoldenFibonacciEntropy.encodeFibonacciStream(sample, { signed: true });
    const dec = GoldenFibonacciEntropy.decodeFibonacciStream(enc.words, sample.length, {
      signed: true,
      bitLength: enc.bitLength,
    });
    roundTripOk = dec.length === sample.length && dec.every((v, idx) => v === sample[idx]);
  }
  return {
    exportedKeys,
    hasStreamCodec,
    roundTripOk,
  };
}

export function stepBiharmonicReverbBus(state4, input4) {
  const s0 = state4[0] | 0;
  const s1 = state4[1] | 0;
  const s2 = state4[2] | 0;
  const s3 = state4[3] | 0;

  const n0 = (symDiv2584(Math.imul(BIHARMONIC_ETA_NUM, (Math.imul(2, s0) + s3 + s1) | 0)) + (input4[0] | 0)) | 0;
  const n1 = (symDiv2584(Math.imul(BIHARMONIC_ETA_NUM, (Math.imul(2, s1) + s0 + s2) | 0)) + (input4[1] | 0)) | 0;
  const n2 = (symDiv2584(Math.imul(BIHARMONIC_ETA_NUM, (Math.imul(2, s2) + s1 + s3) | 0)) + (input4[2] | 0)) | 0;
  const n3 = (symDiv2584(Math.imul(BIHARMONIC_ETA_NUM, (Math.imul(2, s3) + s2 + s0) | 0)) + (input4[3] | 0)) | 0;

  state4[0] = n0;
  state4[1] = n1;
  state4[2] = n2;
  state4[3] = n3;
  return state4;
}

export function allocateVoiceBatchBuffer(batchSize = 4) {
  const count = Math.max(1, batchSize | 0);
  const buffer = new ArrayBuffer(count * VOICE_BYTES);
  const u32 = new Uint32Array(buffer);
  const i32 = new Int32Array(buffer);
  return {
    buffer,
    u32,
    i32,
    batchSize: count,
    cspLanes: new Uint32Array(4),
  };
}

export function initVoiceStruct(u32View, voiceIdx, cfg = {}) {
  const vIdx = voiceIdx | 0;
  const base = vIdx * VOICE_WORDS;
  const i32View = new Int32Array(u32View.buffer, u32View.byteOffset, u32View.length);
  u32View.fill(0, base, base + VOICE_WORDS);

  const lockW1SyncOffset = (cfg.lockW1SyncOffset ?? 26) & 0x1F;
  const flags = (cfg.flags ?? 0) >>> 0;
  const rawOrder = (cfg.filterOrderK ?? 1) | 0;
  const filterOrderK = rawOrder < 1 ? 1 : (rawOrder > 4 ? 4 : rawOrder);
  const topologySelector = (
    cfg.topologySelector !== undefined
      ? (cfg.topologySelector | 0)
      : ((flags & FLAG_TOPOLOGY_B_HURWITZ) !== 0 ? 1 : 0)
  ) >>> 0;

  const golayHeader24 = (
    cfg.golayHeader24 !== undefined
      ? (cfg.golayHeader24 >>> 0)
      : packTier0Header({
          lockW1SyncOffset,
          dormantEquilibrium: (flags & FLAG_LOCK_W2_DORMANT) !== 0,
          topologyB: topologySelector !== 0,
          ltvHorn: (flags & FLAG_ENABLE_LTV_HORN) !== 0,
          filterOrderK,
        }).codeword24
  ) >>> 0;

  const batchIdx = (cfg.batchIdx ?? 0) >>> 0;
  const cassiniTick = ((((cfg.cassiniTick ?? 0) | 0) % 800800) + 800800) % 800800;
  const epoch = (cfg.epoch ?? 0) & 0xFFFF;
  const stepsPerDispatch = (cfg.stepsPerDispatch ?? 1) & 0xFF;

  let tier1Lo = (cfg.tier1Lo ?? 0) >>> 0;
  let tier1Hi = (cfg.tier1Hi ?? 0) >>> 0;
  let tier1Depth = (cfg.tier1Depth ?? 0) >>> 0;
  if (Array.isArray(cfg.tier1Path)) {
    const encT1 = encodeTier1TreeAddress(cfg.tier1Path, cfg.tier1Depth ?? cfg.tier1Path.length);
    tier1Lo = encT1.lo;
    tier1Hi = encT1.hi;
    tier1Depth = encT1.depth >>> 0;
  }

  u32View[base + 0] = golayHeader24;
  u32View[base + 1] = lockW1SyncOffset >>> 0;
  u32View[base + 2] = flags;
  u32View[base + 3] = vIdx >>> 0;
  u32View[base + 4] = batchIdx;
  u32View[base + 5] = cassiniTick >>> 0;
  u32View[base + 6] = (((epoch << 16) | (stepsPerDispatch << 8) | (filterOrderK & 0xFF)) >>> 0);
  i32View[base + 7] = (cfg.inputSample ?? 1024) | 0;
  u32View[base + 8] = tier1Lo;
  u32View[base + 9] = tier1Hi;
  u32View[base + 10] = tier1Depth;

  const residues = cassiniResidues(cassiniTick);
  for (let r = 0; r < 5; r++) {
    u32View[base + 11 + r] = residues[r] >>> 0;
  }

  const seqMask = cfg.seqMask;
  for (let s = 0; s < 16; s++) {
    i32View[base + 16 + s] = (seqMask && s < seqMask.length ? seqMask[s] : M18) | 0;
  }

  const radius = Math.max(0, Math.min(2583, cfg.radius !== undefined ? (cfg.radius | 0) : 2400));
  const phases = cfg.resonatorPhases ?? cfg.phases ?? [161, 323, 484, 646];
  const lut = cfg.cosQ16Lut ?? COS_Q16;
  for (let j = 0; j < 4; j++) {
    const rBase = base + 84 + j * 6;
    const ph = (phases && j < phases.length ? phases[j] : 161 * (j + 1)) | 0;
    const q = quantizeCoupledCoeffs(ph, radius, lut);
    i32View[rBase + 0] = 0;
    i32View[rBase + 1] = 0;
    i32View[rBase + 2] = q.c_q | 0;
    i32View[rBase + 3] = q.s_q | 0;
    i32View[rBase + 4] = 0;
    i32View[rBase + 5] = 0;
  }

  const bTaps = cfg.biquadTaps;
  i32View[base + 108] = (cfg.b0 !== undefined ? cfg.b0 : (bTaps ? bTaps[0] : M18)) | 0;
  i32View[base + 109] = (cfg.b1 !== undefined ? cfg.b1 : (bTaps ? bTaps[1] : 0)) | 0;
  i32View[base + 110] = (cfg.b2 !== undefined ? cfg.b2 : (bTaps ? bTaps[2] : 0)) | 0;
  u32View[base + 111] = topologySelector;
  i32View[base + 112] = (cfg.ruCos ?? 2238) | 0;
  i32View[base + 113] = (cfg.ruSin ?? 1292) | 0;
  i32View[base + 114] = (cfg.ltvAlpha ?? 0) | 0;
  i32View[base + 115] = (cfg.ltvDAlpha ?? 0) | 0;
  u32View[base + 116] = 0;
  i32View[base + 117] = 0;
  i32View[base + 118] = 0;
  i32View[base + 119] = radius;

  return base;
}

export function stepVoiceBatchCpu(
  voicesU32,
  batchSize,
  cspLanesU32,
  cosQ16Lut = COS_Q16,
  stepsPerDispatch = 1
) {
  const count = Math.max(0, batchSize | 0);
  const totalTicks = Math.max(1, stepsPerDispatch | 0);
  const i32View = new Int32Array(voicesU32.buffer, voicesU32.byteOffset, voicesU32.length);
  const seqInput = new Int32Array(16);
  const seqMask = new Int32Array(16);
  const remFwd = new Int32Array(16);
  const remInvTmp = new Int32Array(16);
  const posRails = new Int32Array(12);
  const negRails = new Int32Array(12);
  const remBufO = new Int32Array(12);
  const resX = new Int32Array(4);
  const reverbState = new Int32Array(4);
  const reverbIn = new Int32Array(4);

  for (let voiceIdx = 0; voiceIdx < count; voiceIdx++) {
    const base = voiceIdx * VOICE_WORDS;
    const voiceBit = (1 << (voiceIdx & 31)) >>> 0;

    for (let tickIter = 0; tickIter < totalTicks; tickIter++) {
      // Step 1: Lock W2 dormancy check
      const flags = voicesU32[base + 2] >>> 0;
      if ((flags & FLAG_LOCK_W2_DORMANT) !== 0) {
        voicesU32[base + 135] = (voicesU32[base + 135] + 1) >>> 0;
        continue;
      }

      // Step 2: Advance Cassini 800,800 clock w[5] and residues [47, 25, 13, 89, 233] into w[11..15]
      const nextTick = ((voicesU32[base + 5] + 1) % 800800) >>> 0;
      voicesU32[base + 5] = nextTick;
      voicesU32[base + 11] = (nextTick % 47) >>> 0;
      voicesU32[base + 12] = (nextTick % 25) >>> 0;
      voicesU32[base + 13] = (nextTick % 13) >>> 0;
      voicesU32[base + 14] = (nextTick % 89) >>> 0;
      voicesU32[base + 15] = (nextTick % 233) >>> 0;

      // Step 3: Tier-1 depth <= 9 vec2<u32> fold via divMod89Vec2 -> w[133]
      const rawDepth = voicesU32[base + 10] & 0xFFFF;
      const depth = rawDepth > TIER1_MAX_DEPTH ? TIER1_MAX_DEPTH : rawDepth;
      let curLo = voicesU32[base + 8] >>> 0;
      let curHi = voicesU32[base + 9] >>> 0;
      let foldedSym = 0;
      for (let d = 0; d < depth; d++) {
        const dm = divMod89Vec2(curLo, curHi);
        foldedSym = ((Math.imul(foldedSym, 33) >>> 0) ^ (dm.rem >>> 0)) >>> 0;
        curLo = dm.qLo;
        curHi = dm.qHi;
      }
      voicesU32[base + 133] = foldedSym;

      // Step 4: FH_16^(k) sequency filter -> u_filt = seqOut[0]
      seqInput[0] = i32View[base + 7] | 0;
      for (let o = 0; o < 12; o++) {
        seqInput[1 + o] = ((i32View[base + 48 + o] | 0) - (i32View[base + 60 + o] | 0)) | 0;
      }
      seqInput[13] = i32View[base + 84] | 0;
      seqInput[14] = i32View[base + 90] | 0;
      seqInput[15] = i32View[base + 96] | 0;

      for (let s = 0; s < 16; s++) {
        seqMask[s] = i32View[base + 16 + s] | 0;
        remFwd[s] = i32View[base + 32 + s] | 0;
        remInvTmp[s] = 0;
      }
      const rawOrder = voicesU32[base + 6] & 0xFF;
      const orderK = rawOrder < 1 ? 1 : (rawOrder > 4 ? 4 : rawOrder);
      const seqOut = applySequencyFilterFH16(seqInput, seqMask, remFwd, remInvTmp, orderK);
      for (let s = 0; s < 16; s++) {
        i32View[base + 32 + s] = remFwd[s] | 0;
      }
      const uFilt = seqOut[0] | 0;

      // Step 5: 12-octave Zeck_12 telescopic crossover updating w[48..83]
      for (let o = 0; o < 12; o++) {
        posRails[o] = i32View[base + 48 + o] | 0;
        negRails[o] = i32View[base + 60 + o] | 0;
        remBufO[o] = i32View[base + 72 + o] | 0;
      }
      const cross = stepZeck12Crossover(uFilt, posRails, negRails, remBufO);
      for (let o = 0; o < 12; o++) {
        i32View[base + 48 + o] = posRails[o] | 0;
        i32View[base + 60 + o] = negRails[o] | 0;
        i32View[base + 72 + o] = remBufO[o] | 0;
      }

      // Step 6: LTV Liouville-Webster horn sweep if FLAG_ENABLE_LTV_HORN set
      if ((flags & FLAG_ENABLE_LTV_HORN) !== 0) {
        const basePhase = ((Math.imul(nextTick, 3) >>> 0) % M18) | 0;
        const sw = stepLtvLiouvilleWebsterSweep(
          i32View[base + 114] | 0,
          i32View[base + 115] | 0,
          basePhase,
          i32View[base + 119] | 0,
          cosQ16Lut
        );
        i32View[base + 114] = sw.alpha | 0;
        i32View[base + 86] = sw.c_q | 0;
        i32View[base + 87] = sw.s_q | 0;
      }

      // Step 7: Step 4 Res_SS resonators j=0..3 at w[84 + j*6] driven by 3-band octave sums
      for (let j = 0; j < 4; j++) {
        const bandSum = (
          (cross.bands[j * 3] | 0) +
          (cross.bands[j * 3 + 1] | 0) +
          (cross.bands[j * 3 + 2] | 0)
        ) | 0;
        const rBase = base + 84 + j * 6;
        const xOld = i32View[rBase + 0] | 0;
        const yOld = i32View[rBase + 1] | 0;
        const c_q = i32View[rBase + 2] | 0;
        const s_q = i32View[rBase + 3] | 0;
        const xPrev1 = i32View[rBase + 4] | 0;
        const xNext = (symDiv2584((Math.imul(c_q, xOld) - Math.imul(s_q, yOld)) | 0) + bandSum) | 0;
        const yNext = symDiv2584((Math.imul(s_q, xOld) + Math.imul(c_q, yOld)) | 0);
        i32View[rBase + 0] = xNext;
        i32View[rBase + 1] = yNext;
        i32View[rBase + 4] = xOld;
        i32View[rBase + 5] = xPrev1;
        resX[j] = xNext;
      }

      // Step 8: Dual coupler (Topology A Walsh if w[111] === 0 else Topology B Hurwitz R_u)
      const coupled = voicesU32[base + 111] === 0
        ? applyTopologyAWalshCoupler(resX[0], resX[1], resX[2], resX[3])
        : applyTopologyBHurwitzCoupler(
            resX[0],
            resX[1],
            resX[2],
            resX[3],
            i32View[base + 112] | 0,
            i32View[base + 113] | 0
          );

      // Step 9: Guarded 2-zero biquad / deterministic 3-tap input-FIR fallback
      const uPrev1 = i32View[base + 117] | 0;
      const uPrev2 = i32View[base + 118] | 0;
      const bq = applyGuardedBiquadOrFir(
        coupled[0] | 0,
        i32View[base + 88] | 0,
        i32View[base + 89] | 0,
        uFilt,
        uPrev1,
        uPrev2,
        i32View[base + 108] | 0,
        i32View[base + 109] | 0,
        i32View[base + 110] | 0,
        i32View[base + 119] | 0,
        (flags & FLAG_FORCE_FIR_FALLBACK) !== 0
      );
      voicesU32[base + 116] = bq.guardFlags >>> 0;
      i32View[base + 118] = uPrev1;
      i32View[base + 117] = uFilt;

      // Step 10: Symmetrized biharmonic eta=610/2584 reverb bus -> w[124..127], w[128..131], w[132]
      reverbState[0] = i32View[base + 124] | 0;
      reverbState[1] = i32View[base + 125] | 0;
      reverbState[2] = i32View[base + 126] | 0;
      reverbState[3] = i32View[base + 127] | 0;
      reverbIn[0] = bq.output | 0;
      reverbIn[1] = coupled[1] | 0;
      reverbIn[2] = coupled[2] | 0;
      reverbIn[3] = coupled[3] | 0;
      stepBiharmonicReverbBus(reverbState, reverbIn);
      for (let k = 0; k < 4; k++) {
        i32View[base + 124 + k] = reverbState[k] | 0;
        i32View[base + 128 + k] = reverbState[k] | 0;
      }
      const sumReverb = (
        (reverbState[0] | 0) +
        (reverbState[1] | 0) +
        (reverbState[2] | 0) +
        (reverbState[3] | 0)
      ) | 0;
      const monoOut = (sumReverb >> 2) | 0;
      i32View[base + 132] = monoOut;

      // Step 11: 3-lane atomic GoldenCSP
      const absOut = monoOut < 0 ? ((-monoOut) | 0) : monoOut;
      const inc50 = absOut >= 610 ? 1 : 0;
      const inc25 = (absOut < 610 && absOut >= 89) ? 1 : 0;
      const inc2 = 1;
      voicesU32[base + 120] = (voicesU32[base + 120] + inc50) >>> 0;
      voicesU32[base + 121] = (voicesU32[base + 121] + inc25) >>> 0;
      voicesU32[base + 122] = (voicesU32[base + 122] + inc2) >>> 0;
      voicesU32[base + 123] = (voicesU32[base + 123] | voiceBit) >>> 0;
      if (cspLanesU32) {
        cspLanesU32[0] = (cspLanesU32[0] + inc50) >>> 0;
        cspLanesU32[1] = (cspLanesU32[1] + inc25) >>> 0;
        cspLanesU32[2] = (cspLanesU32[2] + inc2) >>> 0;
        cspLanesU32[3] = (cspLanesU32[3] | voiceBit) >>> 0;
      }

      // Step 12: FNV-1a 32-bit digest over w[0..133] -> w[134]
      let fnvHash = 2166136261 >>> 0;
      for (let wi = 0; wi <= 133; wi++) {
        fnvHash = Math.imul((fnvHash ^ (voicesU32[base + wi] >>> 0)) >>> 0, 16777619) >>> 0;
      }
      voicesU32[base + 134] = fnvHash;
    }
  }

  return { voicesU32, cspLanesU32 };
}
