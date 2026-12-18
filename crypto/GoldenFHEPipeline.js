import {
  goldenRandomBytes,
  goldenSpongeHash,
  goldenSpongeKDF,
  goldenSponge1024Hash,
  goldenSponge1024KDF,
  computeGoldenLucasMac,
  computeGoldenLucasMacL863,
  goldenAeadEncrypt,
  goldenAeadDecrypt,
  goldenAead256PqEncrypt,
  goldenAead256PqDecrypt,
  ctEqualBytes,
  GOLDEN_MAC_TAG_BYTES,
  GOLDEN_MAC_L863_TAG_BYTES
} from './GoldenRandom.js';
import {
  GOLDEN_HE_PROFILES,
  HE128_RING_N,
  HE256_RING_N,
  HE128_SIMD_T,
  HE256_SIMD_T,
  HE128_DIRTY_T,
  Q90_LIMBS,
  getSimdPlainModForN,
  he128Keygen,
  he128GenerateRelinKeyRns6,
  he128GenerateRelinKeyRns6Parallel,
  he128GenerateGaloisKeyRns6,
  he128GenerateGaloisKeyRns6Parallel,
  he128SimdGaloisElementForStep,
  he128SimdEncode40961,
  he128SimdDecode40961,
  he128SimdEncrypt,
  he128SimdDecrypt,
  he128EstimateNoiseBits,
  he128DirtyEncrypt,
  he128DirtyDecrypt,
  he128DirtyAdd,
  he128DirtySub,
  he128DirtyShiftPhiLazy,
  he128DirtyMaterialize,
  he128DirtyMul,
  he128EncryptK7Vector,
  he128DecryptK7Vector,
  GoldenRnsNttWebGPU
} from './GoldenHE128.js';
import {
  HE_Q,
  HE_TLOG,
  GLOAT_SUB_SCALE,
  heKeygen,
  heEncryptGloatVector,
  heDecryptGloatVector,
  heDecryptLweGloatPositive,
  extractLweFromRlwe,
  lweAdd,
  lweSub,
  lweDecryptLog,
  GOLDEN_PBS_LUTS,
  buildGoldenLutTestPoly,
  generateGoldenBootstrappingKeys,
  generateGoldenBootstrappingKeysParallel,
  heProgrammableBootstrapCPU,
  heGloatAddLwePositive,
  HE_GPU_OP_MUL,
  HE_GPU_OP_DIV,
  HE_GPU_OP_POW,
  GoldenHomomorphicWebGPU,
  GoldenBlindRotationWebGPU
} from './GoldenHomomorphicArithmetic.js';
import { GoldenCryptoWorkerPool } from './GoldenCryptoWorkerPool.js';

const performance = globalThis.performance ?? { now: () => Date.now() };

export const FHE_KLEENE3 = Object.freeze({
  SAFE: 'TRUE',
  TIGHT: 'UNKNOWN',
  OVERFLOW: 'FALSE'
});

const CT128_MAGIC = 0x47483138; // 'GH18'
const CT128_HEADER_BYTES = 16;
const SIMD_HALF_N = HE128_RING_N >>> 1; // 2048 default
const CHIRAL_SWAP_G = (HE128_RING_N << 1) - 1; // 8191 default

// ============================================================================
// 1. PURE-GOLDEN BINARY SERIALIZATION, AEAD ENVELOPES & LUCAS-PRIME RECEIPTS
// ============================================================================

/**
 * Serializes a post-quantum `N = 4096` (98,320 B) or `N = 8192` (196,624 B) `Q_90` ciphertext
 * into a deterministic binary Uint8Array.
 */
export function serializeHe128Ciphertext(ct) {
  const N = ct.N || HE128_RING_N;
  const out = new Uint8Array(CT128_HEADER_BYTES + 6 * N * 4);
  const view = new DataView(out.buffer, out.byteOffset, out.byteLength);
  view.setUint32(0, CT128_MAGIC, true);
  view.setUint32(4, N, true);
  view.setUint32(8, ct.tMod >>> 0, true);
  view.setUint32(12, 1, true); // version 1
  const words = new Uint32Array(out.buffer, out.byteOffset + CT128_HEADER_BYTES, 6 * N);
  for (let l = 0; l < 3; l++) {
    words.set(ct.a[l], l * N);
    words.set(ct.b[l], (3 + l) * N);
  }
  return out;
}

/**
 * Deserializes a post-quantum `N = 4096` or `N = 8192` `Q_90` ciphertext from binary wire format.
 */
export function deserializeHe128Ciphertext(bytes) {
  if (!(bytes instanceof Uint8Array) || bytes.byteLength < CT128_HEADER_BYTES) {
    throw new TypeError('Invalid serialized HE128 ciphertext buffer');
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const magic = view.getUint32(0, true);
  if (magic !== CT128_MAGIC) {
    throw new Error(`Invalid HE128 ciphertext magic: 0x${magic.toString(16)}`);
  }
  const N = view.getUint32(4, true);
  const tMod = view.getUint32(8, true);
  const expected = CT128_HEADER_BYTES + 6 * N * 4;
  if (bytes.byteLength !== expected) {
    throw new RangeError(`Expected ${expected} bytes for HE128 ciphertext, got ${bytes.byteLength}`);
  }
  const aligned = new Uint32Array(6 * N);
  new Uint8Array(aligned.buffer).set(bytes.subarray(CT128_HEADER_BYTES, expected));
  return {
    format: 'numerak-golden-he128-ct-v1',
    tMod,
    N,
    a: [aligned.slice(0, N), aligned.slice(N, 2 * N), aligned.slice(2 * N, 3 * N)],
    b: [aligned.slice(3 * N, 4 * N), aligned.slice(4 * N, 5 * N), aligned.slice(5 * N, 6 * N)]
  };
}

/**
 * Authenticates & encrypts a binary FHE payload using Pure-Golden AEAD:
 *  - 32-byte key (128-bit+ PQ): `Golden-ARX-512` + $\mathbb{F}_{L_{313}}$ MAC (28-byte tag)
 *  - 64-byte key (256-bit+ PQ): `Golden-ARX-1024` + $\mathbb{F}_{L_{863}}$ MAC (76-byte tag)
 */
export function sealFhePayload(sessionKey, payloadBytes, aad = new Uint8Array(0), nonce = null) {
  const aadBytes = typeof aad === 'string' ? new TextEncoder().encode(aad) : aad;
  if (sessionKey && sessionKey.length === 64) {
    const nonce24 = nonce || goldenRandomBytes(24);
    const { ciphertext, tag } = goldenAead256PqEncrypt(sessionKey, nonce24, payloadBytes, aadBytes);
    return Object.freeze({
      format: 'numerak-golden-fhe-envelope-256pq-v2',
      securityBits: 256,
      nonce24,
      ciphertext,
      tag,
      aadLen: aadBytes.length
    });
  }
  const nonce12 = nonce || goldenRandomBytes(12);
  const { ciphertext, tag } = goldenAeadEncrypt(sessionKey, nonce12, payloadBytes, aadBytes);
  return Object.freeze({
    format: 'numerak-golden-fhe-envelope-v1',
    securityBits: 128,
    nonce12,
    ciphertext,
    tag,
    aadLen: aadBytes.length
  });
}

/**
 * Verifies & decrypts a Pure-Golden AEAD FHE payload envelope (128-bit PQ or 256-bit PQ) in constant time.
 */
export function openFhePayload(sessionKey, envelope, aad = new Uint8Array(0)) {
  const aadBytes = typeof aad === 'string' ? new TextEncoder().encode(aad) : aad;
  if (envelope && envelope.format === 'numerak-golden-fhe-envelope-256pq-v2') {
    return goldenAead256PqDecrypt(sessionKey, envelope.nonce24, envelope.ciphertext, envelope.tag, aadBytes);
  }
  if (!envelope || envelope.format !== 'numerak-golden-fhe-envelope-v1') {
    throw new TypeError('openFhePayload expects an envelope from sealFhePayload');
  }
  return goldenAeadDecrypt(sessionKey, envelope.nonce12, envelope.ciphertext, envelope.tag, aadBytes);
}

function digestCiphertextMap(ctMap, highPq = false) {
  const names = Object.keys(ctMap).sort();
  const parts = [highPq ? 'numerak-fhe-ctmap-256pq-v2' : 'numerak-fhe-ctmap-v1', String(names.length)];
  for (const name of names) {
    parts.push(name);
    const val = ctMap[name];
    if (val && val.format === 'numerak-golden-he128-ct-v1') {
      parts.push(serializeHe128Ciphertext(val));
    } else if (val && val.ct && val.ct.format === 'numerak-golden-he128-ct-v1') {
      parts.push(serializeHe128Ciphertext(val.ct));
    } else if (val && val.format === 'numerak-golden-he-lwe-gloat-v1') {
      parts.push(new Uint8Array(val.lweLog.a.buffer, val.lweLog.a.byteOffset, val.lweLog.a.byteLength));
      parts.push(String(val.lweLog.b));
    } else if (val instanceof Uint8Array) {
      parts.push(val);
    } else {
      parts.push(JSON.stringify(val));
    }
  }
  return highPq ? goldenSponge1024Hash(parts, 64) : goldenSpongeHash(parts, 32);
}

function bytesToHex(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i++) s += bytes[i].toString(16).padStart(2, '0');
  return s;
}

/**
 * Computes a Pure-Golden Lucas-Prime Verifiable Execution Receipt:
 *  - 32-byte `receiptKey` (128-bit+ PQ): $\mathbb{F}_{L_{313}}$ 28-byte tag (`numerak-golden-fhe-receipt-v1`)
 *  - 64-byte `receiptKey` (256-bit+ PQ): $\mathbb{F}_{L_{863}}$ 76-byte tag (`numerak-golden-fhe-receipt-256pq-v2`)
 */
export function computeFheExecutionReceipt(receiptKey, {
  circuitDigest32,
  inputMap,
  outputMap,
  lane = 'MODE2_SIMD_128',
  securityProfile = 'MODE2_SIMD_128',
  mulDepth = 0,
  waveCount = 0,
  kleeneStatus = FHE_KLEENE3.SAFE
}) {
  const highPq = Boolean(receiptKey && receiptKey.length === 64);
  const metaJson = JSON.stringify({ lane, securityProfile, mulDepth, waveCount, kleeneStatus });
  const metaBytes = new TextEncoder().encode(metaJson);

  if (highPq) {
    const inputDigest64 = digestCiphertextMap(inputMap || {}, true);
    const outputDigest64 = digestCiphertextMap(outputMap || {}, true);
    const nonce24 = goldenRandomBytes(24);
    const transcript = new Uint8Array(circuitDigest32.length + 64 + 64 + metaBytes.length);
    transcript.set(circuitDigest32, 0);
    transcript.set(inputDigest64, circuitDigest32.length);
    transcript.set(outputDigest64, circuitDigest32.length + 64);
    transcript.set(metaBytes, circuitDigest32.length + 128);

    const otk160 = goldenSponge1024KDF(receiptKey, nonce24, 'numerak-fhe-lucas-l863-receipt-v2', 160);
    const tag76 = computeGoldenLucasMacL863(
      otk160,
      new TextEncoder().encode('numerak-fhe-receipt-aad-256pq-v2'),
      transcript
    );
    return Object.freeze({
      format: 'numerak-golden-fhe-receipt-256pq-v2',
      securityBits: 256,
      lane,
      securityProfile,
      mulDepth,
      waveCount,
      kleeneStatus,
      nonce24,
      circuitDigestHex: bytesToHex(circuitDigest32),
      inputDigestHex: bytesToHex(inputDigest64),
      outputDigestHex: bytesToHex(outputDigest64),
      circuitDigest32,
      inputDigest64,
      outputDigest64,
      lucasL863Tag76: tag76,
      tagBytes: GOLDEN_MAC_L863_TAG_BYTES
    });
  }

  const inputDigest32 = digestCiphertextMap(inputMap || {}, false);
  const outputDigest32 = digestCiphertextMap(outputMap || {}, false);
  const nonce12 = goldenRandomBytes(12);
  const transcript = new Uint8Array(32 + 32 + 32 + metaBytes.length);
  transcript.set(circuitDigest32, 0);
  transcript.set(inputDigest32, 32);
  transcript.set(outputDigest32, 64);
  transcript.set(metaBytes, 96);

  const otk64 = goldenSpongeKDF(receiptKey, nonce12, 'numerak-fhe-lucas-l313-receipt-v1', 64);
  const tag28 = computeGoldenLucasMac(otk64, new TextEncoder().encode('numerak-fhe-receipt-aad-v1'), transcript);

  return Object.freeze({
    format: 'numerak-golden-fhe-receipt-v1',
    securityBits: 128,
    lane,
    securityProfile,
    mulDepth,
    waveCount,
    kleeneStatus,
    nonce12,
    circuitDigestHex: bytesToHex(circuitDigest32),
    inputDigestHex: bytesToHex(inputDigest32),
    outputDigestHex: bytesToHex(outputDigest32),
    circuitDigest32,
    inputDigest32,
    outputDigest32,
    lucasL313Tag28: tag28,
    tagBytes: GOLDEN_MAC_TAG_BYTES
  });
}

/**
 * Verifies a Pure-Golden Lucas-Prime Execution Receipt (`L_{313}` or `L_{863}`) in constant time.
 */
export function verifyFheExecutionReceipt(receiptKey, receipt, { circuitDigest32, inputMap, outputMap }) {
  if (!receipt) return false;
  const metaJson = JSON.stringify({
    lane: receipt.lane,
    securityProfile: receipt.securityProfile,
    mulDepth: receipt.mulDepth,
    waveCount: receipt.waveCount,
    kleeneStatus: receipt.kleeneStatus
  });
  const metaBytes = new TextEncoder().encode(metaJson);

  if (receipt.format === 'numerak-golden-fhe-receipt-256pq-v2') {
    if (!receiptKey || receiptKey.length !== 64) return false;
    const actualInputDigest = digestCiphertextMap(inputMap || {}, true);
    const actualOutputDigest = digestCiphertextMap(outputMap || {}, true);
    if (!ctEqualBytes(circuitDigest32, receipt.circuitDigest32)) return false;
    if (!ctEqualBytes(actualInputDigest, receipt.inputDigest64)) return false;
    if (!ctEqualBytes(actualOutputDigest, receipt.outputDigest64)) return false;

    const transcript = new Uint8Array(circuitDigest32.length + 64 + 64 + metaBytes.length);
    transcript.set(circuitDigest32, 0);
    transcript.set(actualInputDigest, circuitDigest32.length);
    transcript.set(actualOutputDigest, circuitDigest32.length + 64);
    transcript.set(metaBytes, circuitDigest32.length + 128);

    const otk160 = goldenSponge1024KDF(receiptKey, receipt.nonce24, 'numerak-fhe-lucas-l863-receipt-v2', 160);
    const expectedTag = computeGoldenLucasMacL863(
      otk160,
      new TextEncoder().encode('numerak-fhe-receipt-aad-256pq-v2'),
      transcript
    );
    return ctEqualBytes(expectedTag, receipt.lucasL863Tag76);
  }

  if (receipt.format !== 'numerak-golden-fhe-receipt-v1') return false;
  const actualInputDigest = digestCiphertextMap(inputMap || {}, false);
  const actualOutputDigest = digestCiphertextMap(outputMap || {}, false);
  if (!ctEqualBytes(circuitDigest32, receipt.circuitDigest32)) return false;
  if (!ctEqualBytes(actualInputDigest, receipt.inputDigest32)) return false;
  if (!ctEqualBytes(actualOutputDigest, receipt.outputDigest32)) return false;

  const transcript = new Uint8Array(32 + 32 + 32 + metaBytes.length);
  transcript.set(circuitDigest32, 0);
  transcript.set(actualInputDigest, 32);
  transcript.set(actualOutputDigest, 64);
  transcript.set(metaBytes, 96);

  const otk64 = goldenSpongeKDF(receiptKey, receipt.nonce12, 'numerak-fhe-lucas-l313-receipt-v1', 64);
  const expectedTag = computeGoldenLucasMac(otk64, new TextEncoder().encode('numerak-fhe-receipt-aad-v1'), transcript);
  return ctEqualBytes(expectedTag, receipt.lucasL313Tag28);
}

// ============================================================================
// 2. HALEVI-SHOUP DIAGONAL ENCODING & POWER-OF-2 ROTATION DECOMPOSITION
// ============================================================================

/**
 * Signed Minimal-Weight Power-of-2 Rotation Decomposition:
 * Decomposes any SIMD row rotation `step` (mod 2048) into minimal signed power-of-2 steps:
 *  - If `s <= halfN / 2`: positive steps `+2^k`
 *  - If `s > halfN / 2`: negative steps `-2^k` (so `rotate(-1)` = 1 single Galois op instead of 11!)
 */
export function decomposeRotationStepsPow2(step, halfN = SIMD_HALF_N) {
  const s = ((step % halfN) + halfN) % halfN;
  if (s === 0) return [];
  const steps = [];
  if (s <= (halfN >>> 1)) {
    for (let bit = 1; bit < halfN; bit <<= 1) {
      if (s & bit) steps.push(bit);
    }
  } else {
    const neg = halfN - s;
    for (let bit = 1; bit < halfN; bit <<= 1) {
      if (neg & bit) steps.push(-bit);
    }
  }
  return steps;
}

export function encodeHaleviShoupDiagonals(
  weightMatrix,
  d = weightMatrix.length,
  tMod = null,
  { independentBlocks = true, ringN = HE128_RING_N } = {}
) {
  const halfN = ringN >>> 1;
  const t = tMod ?? getSimdPlainModForN(ringN);
  if ((halfN % d) !== 0) {
    throw new RangeError(`Halevi-Shoup dimension d=${d} must divide ${halfN}`);
  }
  if (!independentBlocks) {
    const diags = [];
    for (let k = 0; k < d; k++) {
      const slots = new Uint32Array(ringN);
      for (let j = 0; j < halfN; j++) {
        const r = j % d;
        const c = (r + k) % d;
        const w = ((weightMatrix[r][c] % t) + t) % t;
        slots[j] = w;
        slots[halfN + j] = w;
      }
      diags.push({ rotStep: k, poly: he128SimdEncode40961(slots, ringN, t) });
    }
    return diags;
  }

  const diags = [];
  {
    const slots = new Uint32Array(ringN);
    for (let j = 0; j < halfN; j++) {
      const r = j % d;
      const w = ((weightMatrix[r][r] % t) + t) % t;
      slots[j] = w;
      slots[halfN + j] = w;
    }
    diags.push({ rotStep: 0, poly: he128SimdEncode40961(slots, ringN, t) });
  }
  for (let k = 1; k < d; k++) {
    const upSlots = new Uint32Array(ringN);
    let anyUp = false;
    for (let j = 0; j < halfN; j++) {
      const r = j % d;
      if (r + k < d) {
        const w = ((weightMatrix[r][r + k] % t) + t) % t;
        if (w !== 0) anyUp = true;
        upSlots[j] = w;
        upSlots[halfN + j] = w;
      }
    }
    if (anyUp) diags.push({ rotStep: k, poly: he128SimdEncode40961(upSlots, ringN, t) });

    const loSlots = new Uint32Array(ringN);
    let anyLo = false;
    for (let j = 0; j < halfN; j++) {
      const r = j % d;
      if (r >= k) {
        const w = ((weightMatrix[r][r - k] % t) + t) % t;
        if (w !== 0) anyLo = true;
        loSlots[j] = w;
        loSlots[halfN + j] = w;
      }
    }
    if (anyLo) diags.push({ rotStep: -k, poly: he128SimdEncode40961(loSlots, ringN, t) });
  }
  return diags;
}

// ============================================================================
// 3. DECLARATIVE FHE DAG BUILDER & 5-PASS OPTIMIZING COMPILER
// ============================================================================

export class GoldenFHECircuitBuilder {
  constructor(name = 'golden_fhe_circuit', { ringN = null, securityBits = 128, tMod = null } = {}) {
    this.name = name;
    this.ringN = ringN ?? (securityBits >= 256 ? HE256_RING_N : HE128_RING_N);
    this.halfN = this.ringN >>> 1;
    this.tMod = tMod ?? getSimdPlainModForN(this.ringN);
    this._nodes = [];
    this._inputs = new Map();
    this._plainPolys = new Map();
    this._outputs = new Map();
  }

  _addNode(op, deps = [], params = {}) {
    const id = this._nodes.length;
    this._nodes.push({ id, op, deps: deps.slice(), params });
    return id;
  }

  input(name) {
    if (this._inputs.has(name)) return this._inputs.get(name);
    const id = this._addNode('input', [], { name });
    this._inputs.set(name, id);
    return id;
  }

  plainPoly(name, polyOrSlots, { encodeSimd = false } = {}) {
    const poly = encodeSimd ? he128SimdEncode40961(polyOrSlots, this.ringN, this.tMod) : polyOrSlots;
    this._plainPolys.set(name, poly);
    return name;
  }

  plainSimdScalar(name, scalar) {
    const t = this.tMod;
    const v = ((scalar % t) + t) % t;
    const slots = new Uint32Array(this.ringN).fill(v);
    return this.plainPoly(name, slots, { encodeSimd: true });
  }

  add(a, b) { return this._addNode('add', [a, b]); }
  sub(a, b) { return this._addNode('sub', [a, b]); }
  neg(a) { return this._addNode('neg', [a]); }
  addPlainConst(a, constScalar) { return this._addNode('addPlainConst', [a], { constScalar }); }
  subFromConst(constScalar, a) { return this._addNode('subFromConst', [a], { constScalar }); }
  mulPlainScalar(a, scalar) { return this._addNode('mulPlainScalar', [a], { scalar }); }
  addPlainPoly(a, plainName) { return this._addNode('addPlainPoly', [a], { plainName }); }
  mulPlain(a, plainName) { return this._addNode('mulPlain', [a], { plainName }); }
  mul(a, b) { return this._addNode('mul', [a, b]); }
  square(a) { return this._addNode('square', [a]); }

  rotate(a, step) {
    const s = ((step % this.halfN) + this.halfN) % this.halfN;
    if (s === 0) return a;
    return this._addNode('rotate', [a], { step: s });
  }

  chiralSwap(a) {
    return this._addNode('chiralSwap', [a]);
  }

  slotSum(a, span = this.halfN) {
    if (span < 1 || (span & (span - 1)) !== 0 || span > this.ringN) {
      throw new RangeError(`slotSum span must be a power of 2 in [1, ${this.ringN}], got ${span}`);
    }
    let cur = a;
    const rowSpan = Math.min(span, this.halfN);
    for (let step = 1; step < rowSpan; step <<= 1) {
      const rot = this.rotate(cur, step);
      cur = this.add(cur, rot);
    }
    if (span === this.ringN) {
      const sw = this.chiralSwap(cur);
      cur = this.add(cur, sw);
    }
    return cur;
  }

  dotProduct(a, b, span = this.halfN) {
    return this.slotSum(this.mul(a, b), span);
  }

  evalPoly(x, coeffs) {
    if (!Array.isArray(coeffs) || coeffs.length === 0) {
      throw new RangeError('evalPoly requires a non-empty coefficient array');
    }
    const deg = coeffs.length - 1;
    const powers = new Array(deg + 1).fill(-1);
    powers[1] = x;
    for (let p = 2; p <= deg; p++) {
      if ((p & 1) === 0) {
        powers[p] = this.square(powers[p >>> 1]);
      } else {
        const half = p >>> 1;
        powers[p] = this.mul(powers[half], powers[p - half]);
      }
    }

    let acc = -1;
    for (let p = 1; p <= deg; p++) {
      const c = ((coeffs[p] % this.tMod) + this.tMod) % this.tMod;
      if (c === 0) continue;
      const term = c === 1 ? powers[p] : this.mulPlainScalar(powers[p], c);
      acc = acc === -1 ? term : this.add(acc, term);
    }
    const c0 = ((coeffs[0] % this.tMod) + this.tMod) % this.tMod;
    if (acc === -1) {
      throw new RangeError('evalPoly requires at least one non-zero non-constant term');
    }
    if (c0 !== 0) {
      const pName = `__poly_c0_${this._nodes.length}_${c0}`;
      this.plainSimdScalar(pName, c0);
      acc = this.addPlainPoly(acc, pName);
    }
    return acc;
  }

  linearLayer(x, weightMatrix, biasVec = null, prefix = `lin_${this._nodes.length}`, { independentBlocks = true } = {}) {
    const d = weightMatrix.length;
    const diags = encodeHaleviShoupDiagonals(weightMatrix, d, this.tMod, { independentBlocks, ringN: this.ringN });
    let acc = -1;
    for (let idx = 0; idx < diags.length; idx++) {
      const { rotStep, poly } = diags[idx];
      const pName = `${prefix}_diag_${idx}`;
      this.plainPoly(pName, poly);
      const xRot = rotStep === 0 ? x : this.rotate(x, rotStep);
      const prod = this.mulPlain(xRot, pName);
      acc = acc === -1 ? prod : this.add(acc, prod);
    }
    if (biasVec) {
      const bSlots = new Uint32Array(this.ringN);
      for (let j = 0; j < this.halfN; j++) {
        const bv = ((biasVec[j % d] % this.tMod) + this.tMod) % this.tMod;
        bSlots[j] = bv;
        bSlots[this.halfN + j] = bv;
      }
      const bName = `${prefix}_bias`;
      this.plainPoly(bName, bSlots, { encodeSimd: true });
      acc = this.addPlainPoly(acc, bName);
    }
    return acc;
  }

  bPhiNegK7(hi, lo) {
    const oneName = '__simd_one';
    if (!this._plainPolys.has(oneName)) this.plainSimdScalar(oneName, 1);
    return {
      hi: this.addPlainPoly(this.neg(hi), oneName),
      lo: this.addPlainPoly(this.neg(lo), oneName)
    };
  }

  bPhiAndK7(aHi, aLo, bHi, bLo) {
    const oneName = '__simd_one';
    if (!this._plainPolys.has(oneName)) this.plainSimdScalar(oneName, 1);
    const p11 = this.mul(aHi, bHi);
    const pLo = this.mul(aLo, bLo);
    const twoP11 = this.add(p11, p11);
    const notAHi = this.addPlainPoly(this.neg(aHi), oneName);
    const eEq = this.add(this.sub(notAHi, bHi), twoP11);
    const xLt = this.sub(bHi, p11);
    const yLt = this.sub(aHi, p11);
    const tEq = this.mul(eEq, pLo);
    const tX = this.mul(xLt, aLo);
    const tY = this.mul(yLt, bLo);
    return {
      hi: p11,
      lo: this.add(this.add(tEq, tX), tY)
    };
  }

  kleene3ProjectK7(hi, lo) {
    const negOneName = '__simd_neg_one';
    if (!this._plainPolys.has(negOneName)) this.plainSimdScalar(negOneName, this.tMod - 1);
    return this.addPlainPoly(this.add(hi, lo), negOneName);
  }

  zeckendorfCheck11(ctBits) {
    return this.mul(ctBits, this.rotate(ctBits, 1));
  }

  output(name, ref) {
    this._outputs.set(name, ref);
    return this;
  }

  compile(opts = {}) {
    return compileGoldenFheCircuit(this, opts);
  }
}

export function compileGoldenFheCircuit(builder, { maxNoiseBudgetBits = null } = {}) {
  const ringN = builder.ringN || HE128_RING_N;
  const halfN = ringN >>> 1;
  const chiralSwapG = (ringN << 1) - 1;
  const effectiveBudgetBits = maxNoiseBudgetBits ?? (ringN > HE128_RING_N ? 70 : 72);
  const origNodes = builder._nodes;
  const origOutputs = new Map(builder._outputs);
  const plainPolys = new Map(builder._plainPolys);

  const stats = {
    originalNodes: origNodes.length,
    squaresStrengthReduced: 0,
    rotationsFused: 0,
    chiralPairsCancelled: 0,
    mulTreesBalanced: 0,
    cseEliminated: 0,
    dceEliminated: 0
  };

  let nodes = origNodes.map((n) => ({ id: n.id, op: n.op, deps: n.deps.slice(), params: { ...n.params } }));
  const remap = new Map();
  const resolve = (id) => {
    let cur = id;
    while (remap.has(cur)) cur = remap.get(cur);
    return cur;
  };

  // --- PASS 1: Algebraic & Dihedral Simplification ---
  for (let i = 0; i < nodes.length; i++) {
    const n = nodes[i];
    n.deps = n.deps.map(resolve);

    if (n.op === 'neg') {
      const child = nodes[n.deps[0]];
      if (child && child.op === 'neg') {
        remap.set(n.id, child.deps[0]);
        continue;
      }
    } else if (n.op === 'chiralSwap') {
      const child = nodes[n.deps[0]];
      if (child && child.op === 'chiralSwap') {
        remap.set(n.id, child.deps[0]);
        stats.chiralPairsCancelled++;
        continue;
      }
    } else if (n.op === 'rotate') {
      let step = ((n.params.step % halfN) + halfN) % halfN;
      let src = n.deps[0];
      const child = nodes[src];
      if (child && child.op === 'rotate') {
        step = (step + child.params.step) % halfN;
        src = child.deps[0];
        stats.rotationsFused++;
      }
      if (step === 0) {
        remap.set(n.id, src);
        continue;
      }
      n.deps = [src];
      n.params.step = step;
    } else if (n.op === 'mul') {
      if (n.deps[0] === n.deps[1]) {
        n.op = 'square';
        n.deps = [n.deps[0]];
        stats.squaresStrengthReduced++;
      } else if (n.deps[0] > n.deps[1]) {
        n.deps = [n.deps[1], n.deps[0]];
      }
    } else if (n.op === 'add') {
      if (n.deps[0] > n.deps[1]) {
        n.deps = [n.deps[1], n.deps[0]];
      }
    }
  }

  let outputs = new Map();
  for (const [k, v] of origOutputs.entries()) outputs.set(k, resolve(v));

  // --- PASS 2: Associative Multiplication-Tree Depth Balancing ---
  // Count consumer fanout so we only flatten single-use intermediate mul nodes
  const useCount = new Uint32Array(nodes.length);
  for (const n of nodes) {
    if (remap.has(n.id)) continue;
    for (const d of n.deps) useCount[d]++;
  }
  for (const outId of outputs.values()) useCount[outId]++;

  const mulDepthArr = new Int32Array(nodes.length);
  const computeMulDepths = (arr) => {
    const dArr = new Int32Array(arr.length);
    for (let i = 0; i < arr.length; i++) {
      const n = arr[i];
      if (!n || remap.has(n.id)) continue;
      let maxD = 0;
      for (const dep of n.deps) {
        if (dArr[dep] > maxD) maxD = dArr[dep];
      }
      dArr[i] = maxD + (n.op === 'mul' || n.op === 'square' ? 1 : 0);
    }
    return dArr;
  };
  mulDepthArr.set(computeMulDepths(nodes));

  // Collect multiplicative chain leaves for any mul root with skewed depth >= 2
  const collectMulLeaves = (nodeId, isRoot = false) => {
    const n = nodes[nodeId];
    if (!n || n.op !== 'mul' || (!isRoot && useCount[nodeId] > 1)) {
      return [nodeId];
    }
    return [...collectMulLeaves(n.deps[0], false), ...collectMulLeaves(n.deps[1], false)];
  };

  for (let i = 0; i < nodes.length; i++) {
    const n = nodes[i];
    if (remap.has(n.id) || n.op !== 'mul') continue;
    // Only balance roots of mul-chains (either outputs or non-mul consumers or multi-use)
    const leaves = collectMulLeaves(n.id, true);
    if (leaves.length < 3) continue;

    // Check if greedy min-depth Huffman pairing strictly reduces multiplicative depth!
    const heap = leaves.map((lid) => ({ id: lid, depth: mulDepthArr[lid] }));
    const simHeap = heap.map((x) => ({ ...x }));
    while (simHeap.length > 1) {
      simHeap.sort((a, b) => a.depth - b.depth || a.id - b.id);
      const a = simHeap.shift();
      const b = simHeap.shift();
      simHeap.push({ id: -1, depth: Math.max(a.depth, b.depth) + 1 });
    }
    const balancedDepth = simHeap[0].depth;
    if (balancedDepth < mulDepthArr[n.id]) {
      // Materialize balanced binary multiplication tree!
      const work = heap.slice();
      while (work.length > 2) {
        work.sort((a, b) => a.depth - b.depth || a.id - b.id);
        const a = work.shift();
        const b = work.shift();
        const newId = nodes.length;
        if (a.id === b.id) {
          nodes.push({ id: newId, op: 'square', deps: [a.id], params: {} });
          stats.squaresStrengthReduced++;
        } else {
          const [lo, hi] = a.id < b.id ? [a.id, b.id] : [b.id, a.id];
          nodes.push({ id: newId, op: 'mul', deps: [lo, hi], params: {} });
        }
        const nd = Math.max(a.depth, b.depth) + 1;
        work.push({ id: newId, depth: nd });
      }
      work.sort((a, b) => a.depth - b.depth || a.id - b.id);
      const a = work[0];
      const b = work[1];
      if (a.id === b.id) {
        n.op = 'square';
        n.deps = [a.id];
        stats.squaresStrengthReduced++;
      } else {
        n.op = 'mul';
        n.deps = a.id < b.id ? [a.id, b.id] : [b.id, a.id];
      }
      stats.mulTreesBalanced++;
      mulDepthArr[n.id] = balancedDepth;
    }
  }

  // --- PASS 3: Common Subexpression Elimination (CSE) & Dead-Code Elimination (DCE) ---
  // Topologically sort reachable nodes first (since Pass 2 may have appended helper nodes before root `n.id`)
  const visited = new Set();
  const topoIds = [];
  const dfs = (id) => {
    const rid = resolve(id);
    if (visited.has(rid)) return;
    visited.add(rid);
    const n = nodes[rid];
    for (const d of n.deps) dfs(d);
    topoIds.push(rid);
  };
  for (const outId of outputs.values()) dfs(outId);

  const cseTable = new Map();
  const cseRemap = new Map();
  const liveNodes = [];
  for (const oldId of topoIds) {
    const n = nodes[oldId];
    let deps = n.deps.map((d) => cseRemap.get(resolve(d)) ?? resolve(d));
    let op = n.op;
    if (op === 'mul' && deps[0] === deps[1]) {
      op = 'square';
      deps = [deps[0]];
      stats.squaresStrengthReduced++;
    } else if ((op === 'add' || op === 'mul') && deps[0] > deps[1]) {
      deps = [deps[1], deps[0]];
    }
    const key = `${op}|${deps.join(',')}|${JSON.stringify(n.params)}`;
    if (op !== 'input' && cseTable.has(key)) {
      cseRemap.set(oldId, cseTable.get(key));
      stats.cseEliminated++;
    } else {
      const newId = liveNodes.length;
      liveNodes.push({ id: newId, op, deps, params: { ...n.params } });
      cseTable.set(key, newId);
      cseRemap.set(oldId, newId);
    }
  }
  stats.dceEliminated = Math.max(0, origNodes.length - liveNodes.length - stats.cseEliminated);

  const cseOutputs = new Map();
  for (const [k, v] of outputs.entries()) cseOutputs.set(k, cseRemap.get(resolve(v)));

  // --- PASS 4: Power-of-2 Galois Rotation Expansion & Minimal Required Keys ---
  const expandedNodes = [];
  const expRemap = new Map();
  const requiredGaloisSet = new Set();
  let needsRelinKey = false;

  for (const n of liveNodes) {
    const deps = n.deps.map((d) => expRemap.get(d));
    if (n.op === 'mul' || n.op === 'square') needsRelinKey = true;

    if (n.op === 'rotate') {
      const pow2Steps = decomposeRotationStepsPow2(n.params.step, halfN);
      let cur = deps[0];
      for (const s of pow2Steps) {
        const g = he128SimdGaloisElementForStep(s, ringN);
        requiredGaloisSet.add(g);
        const nid = expandedNodes.length;
        expandedNodes.push({ id: nid, op: 'galois', deps: [cur], params: { g, step: s } });
        cur = nid;
      }
      expRemap.set(n.id, cur);
    } else if (n.op === 'chiralSwap') {
      requiredGaloisSet.add(chiralSwapG);
      const nid = expandedNodes.length;
      expandedNodes.push({ id: nid, op: 'galois', deps, params: { g: chiralSwapG, chiral: true } });
      expRemap.set(n.id, nid);
    } else {
      const nid = expandedNodes.length;
      expandedNodes.push({ id: nid, op: n.op, deps, params: { ...n.params } });
      expRemap.set(n.id, nid);
    }
  }

  const finalOutputs = {};
  for (const [k, v] of cseOutputs.entries()) finalOutputs[k] = expRemap.get(v);

  // --- PASS 5: ASAP Level Scheduling, GPU Wave Packing & Kleene-3 Static Noise Analysis ---
  const levels = new Int32Array(expandedNodes.length);
  const mulDepth = new Int32Array(expandedNodes.length);
  const noiseBits = new Float64Array(expandedNodes.length);
  let maxLevel = 0;
  let maxMulDepth = 0;
  let maxEstNoiseBits = 0;
  const mulNoiseStep = ringN > HE128_RING_N ? 23.5 : 21.0;

  for (let i = 0; i < expandedNodes.length; i++) {
    const n = expandedNodes[i];
    if (n.op === 'input') {
      levels[i] = 0;
      mulDepth[i] = 0;
      noiseBits[i] = 10.5;
      continue;
    }
    let lv = 0;
    let md = 0;
    let nb = 0;
    for (const d of n.deps) {
      if (levels[d] > lv) lv = levels[d];
      if (mulDepth[d] > md) md = mulDepth[d];
      if (noiseBits[d] > nb) nb = noiseBits[d];
    }
    levels[i] = lv + 1;
    if (levels[i] > maxLevel) maxLevel = levels[i];

    if (n.op === 'mul' || n.op === 'square') {
      mulDepth[i] = md + 1;
      noiseBits[i] = nb + mulNoiseStep;
    } else if (n.op === 'mulPlain') {
      mulDepth[i] = md;
      noiseBits[i] = nb + (ringN > HE128_RING_N ? 14.0 : 12.0);
    } else if (n.op === 'galois') {
      mulDepth[i] = md;
      noiseBits[i] = nb + 3.5;
    } else if (n.op === 'mulPlainScalar') {
      mulDepth[i] = md;
      noiseBits[i] = nb + Math.max(1, Math.log2(Math.abs(n.params.scalar || 1) + 1));
    } else {
      mulDepth[i] = md;
      noiseBits[i] = nb + 0.6;
    }
    if (mulDepth[i] > maxMulDepth) maxMulDepth = mulDepth[i];
    if (noiseBits[i] > maxEstNoiseBits) maxEstNoiseBits = noiseBits[i];
  }

  const waves = [];
  const LINEAR_OPS = new Set(['add', 'sub', 'neg', 'addPlainConst', 'subFromConst', 'mulPlainScalar', 'addPlainPoly']);
  for (let lv = 1; lv <= maxLevel; lv++) {
    const levelNodes = [];
    for (let i = 0; i < expandedNodes.length; i++) {
      if (levels[i] === lv) levelNodes.push(expandedNodes[i]);
    }
    const linear = [];
    const muls = [];
    const squares = [];
    const mulPlains = [];
    const galoisByG = new Map();

    for (const n of levelNodes) {
      if (LINEAR_OPS.has(n.op)) linear.push(n);
      else if (n.op === 'mul') muls.push(n);
      else if (n.op === 'square') squares.push(n);
      else if (n.op === 'mulPlain') mulPlains.push(n);
      else if (n.op === 'galois') {
        const g = n.params.g;
        if (!galoisByG.has(g)) galoisByG.set(g, []);
        galoisByG.get(g).push(n);
      }
    }
    if (linear.length) waves.push({ level: lv, kind: 'linearBatch', nodes: linear });
    if (mulPlains.length) waves.push({ level: lv, kind: 'mulPlainBatch', nodes: mulPlains });
    for (const [g, gNodes] of galoisByG.entries()) {
      waves.push({ level: lv, kind: 'galoisBatch', g, nodes: gNodes });
    }
    if (squares.length) waves.push({ level: lv, kind: 'squareBatch', nodes: squares });
    if (muls.length) waves.push({ level: lv, kind: 'mulBatch', nodes: muls });
  }

  const estRemainingBits = effectiveBudgetBits - maxEstNoiseBits;
  let kleeneStatus = FHE_KLEENE3.SAFE;
  if (estRemainingBits < 0) kleeneStatus = FHE_KLEENE3.OVERFLOW;
  else if (estRemainingBits < 12) kleeneStatus = FHE_KLEENE3.TIGHT;

  const inputNames = {};
  for (const n of expandedNodes) {
    if (n.op === 'input') inputNames[n.params.name] = n.id;
  }

  const irObj = {
    name: builder.name,
    tMod: builder.tMod,
    ...(ringN !== HE128_RING_N ? { ringN } : {}),
    nodes: expandedNodes.map((n) => [n.id, n.op, n.deps, n.params]),
    outputs: finalOutputs
  };
  const irCanonical = JSON.stringify(irObj);
  const circuitDigest32 = goldenSpongeHash(['numerak-fhe-circuit-v1', irCanonical], 32);

  return Object.freeze({
    format: 'numerak-golden-fhe-plan-v1',
    name: builder.name,
    ringN,
    tMod: builder.tMod,
    nodes: expandedNodes,
    inputSlots: inputNames,
    outputSlots: finalOutputs,
    plainPolys,
    waves,
    requiredGaloisElements: Array.from(requiredGaloisSet).sort((a, b) => a - b),
    needsRelinKey,
    totalArenaSlots: expandedNodes.length,
    maxMulDepth,
    maxLevel,
    estNoiseBits: maxEstNoiseBits,
    estRemainingBits,
    kleeneStatus,
    circuitDigest32,
    circuitDigestHex: bytesToHex(circuitDigest32),
    compilerStats: Object.freeze({
      ...stats,
      compiledNodes: expandedNodes.length,
      waveCount: waves.length
    })
  });
}

// ============================================================================
// 4. END-TO-END MULTI-LANE PURE-GOLDEN FHE RUNTIME (`GoldenFHEPipeline`)
// ============================================================================

const LINEAR_OP_CODE = Object.freeze({
  add: 0,
  sub: 1,
  neg: 2,
  addPlainConst: 3,
  subFromConst: 4,
  mulPlainScalar: 5,
  addPlainPoly: 6
});

export class GoldenFHEPipeline {
  constructor(device, {
    workerPool = null,
    numWorkers = null,
    ringN = null,
    securityBits = 128,
    tMod = null
  } = {}) {
    if (!device) throw new TypeError('GoldenFHEPipeline requires a WebGPU GPUDevice');
    this.device = device;
    this.ringN = ringN ?? (securityBits >= 256 ? HE256_RING_N : HE128_RING_N);
    this.securityBits = Math.max(securityBits, this.ringN >= HE256_RING_N ? 256 : 128);
    this.tMod = tMod ?? getSimdPlainModForN(this.ringN);
    this._ownsPool = !workerPool;
    this._numWorkers = numWorkers;
    this.workerPool = workerPool || null;
    this._useGpuKeygen = true;

    this.rnsGpu = new GoldenRnsNttWebGPU(device, { ringN: this.ringN });
    this.gloatGpu = new GoldenHomomorphicWebGPU(device);
    this.brGpu = new GoldenBlindRotationWebGPU(device);

    this._arena = null;
    this.sk128 = null;
    this.rlkRns6 = null;
    this.galoisKeys = new Map();

    this.skGloat = null;
    this.bsk = null;
    this._pbsLutCache = new Map();

    if (this.securityBits >= 192) {
      this.sessionKey = goldenSponge1024KDF(
        goldenRandomBytes(64),
        new TextEncoder().encode('numerak-golden-fhe-session-salt-256pq'),
        'numerak-golden-fhe-pipeline-256pq-v2',
        64
      );
      this.receiptKey = goldenSponge1024KDF(
        this.sessionKey,
        new TextEncoder().encode('receipt-256pq'),
        'numerak-golden-fhe-receipt-key-256pq-v2',
        64
      );
    } else {
      this.sessionKey = goldenSpongeKDF(
        goldenRandomBytes(32),
        new TextEncoder().encode('numerak-golden-fhe-session-salt'),
        'numerak-golden-fhe-pipeline-v1',
        32
      );
      this.receiptKey = goldenSpongeKDF(
        this.sessionKey,
        new TextEncoder().encode('receipt'),
        'numerak-golden-fhe-receipt-key-v1',
        32
      );
    }
    this.sessionKey32 = this.sessionKey;
    this.receiptKey32 = this.receiptKey;
  }

  _ensureWorkerPool() {
    if (!this.workerPool) {
      this.workerPool = new GoldenCryptoWorkerPool({ numWorkers: this._numWorkers });
      this._ownsPool = true;
    }
    return this.workerPool;
  }

  async setup({
    enableSimd128 = true,
    enablePbsGloat = false,
    useGpuKeygen = true,
    galoisElements = null,
    rotationSteps = [1, 2, 4, 8, 16],
    includeChiralSwap = true,
    gloatN = 256,
    pbsNLwe = 64,
    pbsNBr = 1024,
    pbsGadgetBits = 3,
    maxDiffSub252 = 2048
  } = {}) {
    const t0 = performance.now();
    this._useGpuKeygen = useGpuKeygen;
    const timings = {
      keygenBackend: useGpuKeygen ? 'gpu-vram' : 'cpu-workers',
      ringN: this.ringN,
      securityBits: this.securityBits
    };

    if (enableSimd128) {
      const t128 = performance.now();
      this.sk128 = he128Keygen({ N: this.ringN, securityBits: this.securityBits });

      const gSet = new Set(galoisElements || []);
      for (const s of rotationSteps) gSet.add(he128SimdGaloisElementForStep(s, this.ringN));
      if (includeChiralSwap) gSet.add((this.ringN << 1) - 1);
      const gList = Array.from(gSet);

      if (useGpuKeygen) {
        const res = await this.rnsGpu.generateKeyBundleRns6OnGPU(this.sk128, {
          generateRelin: true,
          galoisElements: gList
        });
        this.rlkRns6 = res.rlkMeta;
        this.galoisKeys.clear();
        for (const [g, meta] of res.galoisMetas.entries()) {
          this.galoisKeys.set(g, meta);
        }
        timings.galoisKeyCount = res.galoisMetas.size;
      } else {
        const pool = this._ensureWorkerPool();
        const [rlk, ...gsks] = await Promise.all([
          he128GenerateRelinKeyRns6Parallel(this.sk128, pool),
          ...gList.map((g) => he128GenerateGaloisKeyRns6Parallel(this.sk128, g, pool))
        ]);
        this.rlkRns6 = rlk;
        this.rnsGpu.uploadRelinKeyRns6(rlk);
        this.galoisKeys.clear();
        for (const gsk of gsks) {
          this.galoisKeys.set(gsk.g, gsk);
          this.rnsGpu.uploadGaloisKeyRns6(gsk);
        }
        timings.galoisKeyCount = gsks.length;
      }
      timings.setupSimd128Ms = performance.now() - t128;
    }

    if (enablePbsGloat) {
      const tPbs = performance.now();
      this.skGloat = heKeygen({ N: gloatN });
      if (useGpuKeygen) {
        const res = await this.brGpu.generateBootstrappingKeyOnGPU(this.skGloat, {
          nBr: pbsNBr,
          nLwe: pbsNLwe,
          maxDiffSub252,
          gadgetBits: pbsGadgetBits
        });
        this.bsk = res.bskMeta;
      } else {
        const pool = this._ensureWorkerPool();
        this.bsk = await generateGoldenBootstrappingKeysParallel(this.skGloat, pool, {
          nBr: pbsNBr,
          nLwe: pbsNLwe,
          maxDiffSub252,
          gadgetBits: pbsGadgetBits
        });
        this.brGpu.uploadBootstrappingKey(this.bsk);
      }
      this._pbsLutCache.clear();
      this._pbsLutCache.set('softplus', this.bsk.testPoly);
      this._pbsLutCache.set('identity', buildGoldenLutTestPoly(GOLDEN_PBS_LUTS.identity, { nBr: pbsNBr, maxDiffSub252 }));
      this._pbsLutCache.set('relu', buildGoldenLutTestPoly(GOLDEN_PBS_LUTS.relu, { nBr: pbsNBr, maxDiffSub252 }));
      this._pbsLutCache.set('abs', buildGoldenLutTestPoly(GOLDEN_PBS_LUTS.abs, { nBr: pbsNBr, maxDiffSub252 }));
      timings.setupPbsMs = performance.now() - tPbs;
      timings.pbsGadgetBits = pbsGadgetBits;
      timings.pbsGadgetDigits = this.bsk.gadgetDigits;
    }

    timings.totalSetupMs = performance.now() - t0;
    return timings;
  }

  async ensureKeysForPlan(plan) {
    if (!this.sk128) {
      await this.setup({
        enableSimd128: true,
        useGpuKeygen: this._useGpuKeygen,
        galoisElements: plan.requiredGaloisElements,
        rotationSteps: [],
        includeChiralSwap: false
      });
      return;
    }
    const missing = plan.requiredGaloisElements.filter((g) => !this.galoisKeys.has(g));
    if (missing.length === 0) return;
    if (this._useGpuKeygen) {
      const res = await this.rnsGpu.generateKeyBundleRns6OnGPU(this.sk128, {
        generateRelin: false,
        galoisElements: missing
      });
      for (const [g, meta] of res.galoisMetas.entries()) {
        this.galoisKeys.set(g, meta);
      }
    } else {
      const pool = this._ensureWorkerPool();
      const keys = await Promise.all(
        missing.map((g) => he128GenerateGaloisKeyRns6Parallel(this.sk128, g, pool))
      );
      for (const gsk of keys) {
        this.galoisKeys.set(gsk.g, gsk);
        this.rnsGpu.uploadGaloisKeyRns6(gsk);
      }
    }
  }

  _ensureArena(minSlots, tMod) {
    if (this._arena && this._arena.maxSlots >= minSlots && this._arena.tMod === tMod) {
      this._arena.resetSlots();
      return this._arena;
    }
    if (this._arena) this._arena.destroy();
    this._arena = this.rnsGpu.createArena(Math.max(64, minSlots), tMod);
    return this._arena;
  }

  sealCiphertextEnvelope(ct, aad = 'numerak-fhe-ct') {
    const raw = serializeHe128Ciphertext(ct);
    return sealFhePayload(this.sessionKey, raw, aad);
  }

  openCiphertextEnvelope(envelope, aad = 'numerak-fhe-ct') {
    const raw = openFhePayload(this.sessionKey, envelope, aad);
    return deserializeHe128Ciphertext(raw);
  }

  encryptSimdInputs(slotMap) {
    if (!this.sk128) throw new Error('Call setup({ enableSimd128: true }) first');
    const out = {};
    for (const [name, slots] of Object.entries(slotMap)) {
      out[name] = he128SimdEncrypt(this.sk128, slots, this.tMod);
    }
    return out;
  }

  decryptSimdOutputs(ctMap) {
    if (!this.sk128) throw new Error('Call setup({ enableSimd128: true }) first');
    const out = {};
    for (const [name, ct] of Object.entries(ctMap)) {
      out[name] = he128SimdDecrypt(this.sk128, ct);
    }
    return out;
  }

  inspectNoiseBudgets(ctMap) {
    if (!this.sk128) throw new Error('sk128 required to inspect exact noise budgets');
    const budgets = {};
    for (const [name, ct] of Object.entries(ctMap)) {
      budgets[name] = he128EstimateNoiseBits(this.sk128, ct, ct.tMod);
    }
    return budgets;
  }

  async executeCompiledSimd128(plan, encryptedInputs, {
    emitReceipt = true,
    allowTightBudget = true
  } = {}) {
    if (plan.kleeneStatus === FHE_KLEENE3.OVERFLOW && !allowTightBudget) {
      throw new Error(`Circuit "${plan.name}" exceeds Q_90 noise budget (estRemainingBits=${plan.estRemainingBits.toFixed(1)})`);
    }
    await this.ensureKeysForPlan(plan);

    const tTotal0 = performance.now();
    const arena = this._ensureArena(plan.totalArenaSlots, plan.tMod);

    for (const [name, slotId] of Object.entries(plan.inputSlots)) {
      const ct = encryptedInputs[name];
      if (!ct) throw new Error(`Missing encrypted input "${name}" for circuit "${plan.name}"`);
      arena.uploadCiphertext(ct, slotId);
    }

    const tGpu0 = performance.now();
    const opCounts = { linearWaves: 0, mulPlain: 0, galois: 0, square: 0, mul: 0 };

    for (const wave of plan.waves) {
      if (wave.kind === 'linearBatch') {
        opCounts.linearWaves++;
        const ops = wave.nodes.map((n) => ({
          op: LINEAR_OP_CODE[n.op],
          dst: n.id,
          srcA: n.deps[0],
          srcB: n.deps[1] ?? 0,
          constScalar: n.params.constScalar,
          scalar: n.params.scalar,
          plainPoly: n.op === 'addPlainPoly' ? plan.plainPolys.get(n.params.plainName) : null
        }));
        arena.linearBatch(ops);
      } else if (wave.kind === 'mulPlainBatch') {
        opCounts.mulPlain += wave.nodes.length;
        const items = wave.nodes.map((n) => [n.deps[0], plan.plainPolys.get(n.params.plainName), n.id]);
        arena.mulPlainBatchSlots(items);
      } else if (wave.kind === 'galoisBatch') {
        opCounts.galois += wave.nodes.length;
        const pairs = wave.nodes.map((n) => [n.deps[0], n.id]);
        arena.galoisBatchSlots(pairs, wave.g);
      } else if (wave.kind === 'squareBatch') {
        opCounts.square += wave.nodes.length;
        const pairs = wave.nodes.map((n) => [n.deps[0], n.id]);
        arena.squareBatchSlots(pairs);
      } else if (wave.kind === 'mulBatch') {
        opCounts.mul += wave.nodes.length;
        const pairs = wave.nodes.map((n) => [n.deps[0], n.deps[1], n.id]);
        arena.mulBatchSlots(pairs);
      }
    }

    await this.device.queue.onSubmittedWorkDone();
    const gpuComputeMs = performance.now() - tGpu0;

    const outputs = {};
    for (const [name, slotId] of Object.entries(plan.outputSlots)) {
      outputs[name] = await arena.downloadCiphertext(slotId, plan.tMod);
    }
    const totalMs = performance.now() - tTotal0;

    const laneTag = this.ringN >= HE256_RING_N ? 'MODE2_SIMD_256' : 'MODE2_SIMD_128';
    let receipt = null;
    if (emitReceipt) {
      receipt = computeFheExecutionReceipt(this.receiptKey, {
        circuitDigest32: plan.circuitDigest32,
        inputMap: encryptedInputs,
        outputMap: outputs,
        lane: laneTag,
        securityProfile: laneTag,
        mulDepth: plan.maxMulDepth,
        waveCount: plan.waves.length,
        kleeneStatus: plan.kleeneStatus
      });
    }

    return {
      outputs,
      stats: {
        gpuComputeMs,
        totalMs,
        waveCount: plan.waves.length,
        maxMulDepth: plan.maxMulDepth,
        kleeneStatus: plan.kleeneStatus,
        opCounts
      },
      receipt
    };
  }

  async executeDirtyGloat128(ops, encryptedInputs, { emitReceipt = true } = {}) {
    if (!this.rlkRns6) await this.setup({ enableSimd128: true, rotationSteps: [], includeChiralSwap: false });
    const t0 = performance.now();
    const regs = { ...encryptedInputs };
    let lazyShiftsFused = 0;
    let gpuMuls = 0;

    for (const step of ops) {
      if (step.op === 'shiftPhi') {
        const prev = regs[step.a];
        if (prev.lazyShift) lazyShiftsFused++;
        regs[step.out] = he128DirtyShiftPhiLazy(prev, step.m);
      } else if (step.op === 'add') {
        regs[step.out] = he128DirtyAdd(he128DirtyMaterialize(regs[step.a]), he128DirtyMaterialize(regs[step.b]));
      } else if (step.op === 'sub') {
        regs[step.out] = he128DirtySub(he128DirtyMaterialize(regs[step.a]), he128DirtyMaterialize(regs[step.b]));
      } else if (step.op === 'mul') {
        const aObj = regs[step.a];
        const bObj = regs[step.b];
        const res = await this.rnsGpu.bfvMulBatchResidentGPU([aObj], [bObj]);
        gpuMuls++;
        regs[step.out] = {
          ...res.results[0],
          bias: aObj.bias + bObj.bias,
          scaleQ: aObj.scaleQ * bObj.scaleQ,
          lazyShift: (aObj.lazyShift || 0) + (bObj.lazyShift || 0)
        };
      } else {
        throw new Error(`Unknown DirtyGloat-128 op: ${step.op}`);
      }
    }

    const outNames = ops.filter((s) => s.export).map((s) => s.out);
    if (outNames.length === 0 && ops.length > 0) outNames.push(ops[ops.length - 1].out);
    const outputs = {};
    for (const name of outNames) outputs[name] = he128DirtyMaterialize(regs[name]);

    const totalMs = performance.now() - t0;
    const laneTag = this.ringN >= HE256_RING_N ? 'MODE2_DIRTY_256' : 'MODE2_DIRTY_128';
    const circuitDigest32 = goldenSpongeHash(['numerak-fhe-dirty128-v1', JSON.stringify(ops)], 32);
    const receipt = emitReceipt ? computeFheExecutionReceipt(this.receiptKey, {
      circuitDigest32,
      inputMap: encryptedInputs,
      outputMap: outputs,
      lane: laneTag,
      securityProfile: laneTag,
      mulDepth: gpuMuls,
      waveCount: ops.length,
      kleeneStatus: gpuMuls <= 2 ? FHE_KLEENE3.SAFE : FHE_KLEENE3.TIGHT
    }) : null;

    return {
      outputs,
      stats: { totalMs, lazyShiftsFused, gpuMuls },
      receipt
    };
  }

  // ---- LANE C: UNLIMITED-DEPTH BOOTSTRAPPABLE GLOAT + ARBITRARY 1D PBS LUT PIPELINE ----

  /**
   * Executes an unlimited-depth encrypted pipeline combining:
   *  - Depth-0 GPU SIMD Gloat Mul / Div / Pow (`GoldenHomomorphicWebGPU`), AND
   *  - Unlimited-depth GPU TFHE Programmable Bootstrapping (`GoldenBlindRotationWebGPU`) across
   *    arbitrary consecutive layers: `addPositive`, `pbsLut('relu' | 'identity' | 'abs' | 'softplus' | fn)`,
   *    and `lweMulPlainScale` (depth-0 log-domain scaling!).
   */
  async executeBootstrappedGloatPipeline(stages, initialEncryptedLweList) {
    if (!this.bsk) await this.setup({ enableSimd128: false, enablePbsGloat: true });
    const t0 = performance.now();
    let cur = initialEncryptedLweList.slice();
    const B = cur.length;
    const stageStats = [];

    for (let s = 0; s < stages.length; s++) {
      const st = stages[s];
      const ts = performance.now();

      if (st.op === 'addPositive') {
        // Add encrypted LWE-Gloat vector `st.rhs` (or self if omitted) via GPU goldenSoftplus PBS!
        const rhs = st.rhs || cur;
        const r = await this.brGpu.addPositiveLweBatchGPU(cur, rhs);
        cur = r.results;
        stageStats.push({ stage: s, op: 'addPositive', ms: performance.now() - ts, gpuMs: r.gpuMs });
      } else if (st.op === 'pbsLut') {
        // Evaluate ANY 1D LUT (`relu`, `identity`, `abs`, `softplus`, or custom JS function!) on log-domain LWEs
        let testPoly;
        if (typeof st.lut === 'string') {
          testPoly = this._pbsLutCache.get(st.lut);
          if (!testPoly) throw new Error(`Unknown built-in PBS LUT "${st.lut}"`);
        } else if (typeof st.lut === 'function') {
          testPoly = buildGoldenLutTestPoly(st.lut, {
            nBr: this.bsk.nBr,
            maxDiffSub252: this.bsk.maxDiffSub252
          });
        } else if (st.lut instanceof Uint32Array) {
          testPoly = st.lut;
        } else {
          throw new TypeError('pbsLut stage requires lut name, function, or Uint32Array testPoly');
        }
        const lweLogs = cur.map((c) => c.lweLog);
        const r = await this.brGpu.programmableBootstrapBatchGPU(lweLogs, null, testPoly);
        cur = r.results.map((lweLog) => Object.freeze({
          format: 'numerak-golden-he-lwe-gloat-v1',
          n: lweLog.n,
          lweLog
        }));
        stageStats.push({ stage: s, op: 'pbsLut', lut: typeof st.lut === 'string' ? st.lut : 'custom', ms: performance.now() - ts, gpuMs: r.gpuMs });
      } else if (st.op === 'mulPositiveLwe') {
        // Depth-0 log-domain multiplication directly on LWE-Gloats: log(x * y) = log(x) + log(y)!
        const rhs = st.rhs || cur;
        cur = cur.map((c, i) => Object.freeze({
          format: 'numerak-golden-he-lwe-gloat-v1',
          n: c.n,
          lweLog: lweAdd(c.lweLog, rhs[i].lweLog)
        }));
        stageStats.push({ stage: s, op: 'mulPositiveLwe', ms: performance.now() - ts, gpuMs: 0 });
      } else if (st.op === 'divPositiveLwe') {
        // Depth-0 log-domain division directly on LWE-Gloats: log(x / y) = log(x) - log(y)!
        const rhs = st.rhs || cur;
        cur = cur.map((c, i) => Object.freeze({
          format: 'numerak-golden-he-lwe-gloat-v1',
          n: c.n,
          lweLog: lweSub(c.lweLog, rhs[i].lweLog)
        }));
        stageStats.push({ stage: s, op: 'divPositiveLwe', ms: performance.now() - ts, gpuMs: 0 });
      } else {
        throw new Error(`Unknown bootstrapped Gloat stage op: ${st.op}`);
      }
    }

    const totalMs = performance.now() - t0;
    return {
      results: cur,
      stats: {
        batchSize: B,
        numStages: stages.length,
        totalMs,
        stageStats
      }
    };
  }

  /**
   * Helper: encrypts a Float64Array of positive reals into LWE-Gloat ciphertexts ready for Lane C!
   */
  encryptPositiveLweBatch(values) {
    if (!this.skGloat) throw new Error('Call setup({ enablePbsGloat: true }) first');
    const N = this.skGloat.N;
    const out = [];
    for (let off = 0; off < values.length; off += N) {
      const chunk = new Float64Array(N).fill(1.0);
      const count = Math.min(N, values.length - off);
      for (let i = 0; i < count; i++) chunk[i] = values[off + i];
      const ct = heEncryptGloatVector(this.skGloat, chunk);
      for (let i = 0; i < count; i++) {
        out.push(Object.freeze({
          format: 'numerak-golden-he-lwe-gloat-v1',
          n: N,
          lweLog: extractLweFromRlwe(ct.ctLog, i)
        }));
      }
    }
    return out;
  }

  decryptPositiveLweBatch(lweList) {
    if (!this.skGloat) throw new Error('Call setup({ enablePbsGloat: true }) first');
    return lweList.map((c) => heDecryptLweGloatPositive(this.skGloat, c));
  }

  async destroy() {
    if (this._arena) {
      this._arena.destroy();
      this._arena = null;
    }
    this.rnsGpu.destroy();
    this.gloatGpu.destroy();
    this.brGpu.destroy();
    if (this._ownsPool && this.workerPool) {
      await this.workerPool.destroy();
    }
  }
}
