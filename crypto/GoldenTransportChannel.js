import {
  GOLDEN_ARX_IV,
  GOLDEN_MAC_PRIME_L313,
  GOLDEN_MAC_TAG_BYTES,
  GOLDEN_MAC_PHI_MOD_L313,
  toUint8Array,
  concatBytes,
  readU32LE,
  writeU32LE,
  writeU64LE,
  readU64LE,
  ctEqualBytes,
  goldenArx512Permute,
  goldenArx512Block,
  goldenArx512XorStream,
  goldenSpongeXof,
  goldenSpongeHash,
  goldenSpongeKDF,
  computeGoldenLucasMac,
  goldenAeadEncrypt,
  goldenAeadDecrypt,
  goldenRandomBytes,
  GoldenCSPRNG
} from './GoldenRandom.js';
import {
  generateIntegerLadderKeyPair,
  encapsulateIntegerLadder,
  decapsulateIntegerLadder
} from './GoldenIntegerLadderKEM.js';
import {
  moduleLweKeygen,
  moduleLweEncapsulate,
  moduleLweDecapsulate
} from './GoldenRingLWEAndCommitments.js';

export {
  GOLDEN_ARX_IV,
  GOLDEN_MAC_PRIME_L313,
  GOLDEN_MAC_TAG_BYTES,
  GOLDEN_MAC_PHI_MOD_L313,
  ctEqualBytes,
  goldenArx512Permute,
  goldenArx512Block,
  goldenArx512XorStream,
  goldenSpongeXof,
  goldenSpongeHash,
  goldenSpongeKDF,
  computeGoldenLucasMac,
  goldenAeadEncrypt,
  goldenAeadDecrypt,
  goldenRandomBytes,
  GoldenCSPRNG
};

// ============================================================================
// 5. WEBGPU PARALLEL COUNTER-MODE STREAM ACCELERATOR (`GoldenStreamCipherWebGPU`)
// ============================================================================

function buildGoldenArx512StreamWGSL() {
  return /* wgsl */ `
struct StreamUniforms {
  num_words: u32,
  initial_counter: u32,
  n0: u32,
  n1: u32,
  n2: u32,
  _pad0: u32,
  _pad1: u32,
  _pad2: u32,
  key: array<vec4<u32>, 2>,
};

@group(0) @binding(0) var<uniform> uni: StreamUniforms;
@group(0) @binding(1) var<storage, read> in_words: array<u32>;
@group(0) @binding(2) var<storage, read_write> out_words: array<u32>;

fn rotl32(v: u32, s: u32) -> u32 {
  return (v << s) | (v >> (32u - s));
}

@compute @workgroup_size(128)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
  let blk = gid.x;
  let base_w = blk * 16u;
  if (base_w >= uni.num_words) {
    return;
  }

  let iv0: u32 = 0x9e3779b9u;
  let iv1: u32 = 0x61c88647u;
  let iv2: u32 = 0x3c6ef372u;
  let iv3: u32 = 0x7b30b2bbu;

  let k0 = uni.key[0].x;
  let k1 = uni.key[0].y;
  let k2 = uni.key[0].z;
  let k3 = uni.key[0].w;
  let k4 = uni.key[1].x;
  let k5 = uni.key[1].y;
  let k6 = uni.key[1].z;
  let k7 = uni.key[1].w;

  let ctr = uni.initial_counter + blk;
  let n0 = uni.n0;
  let n1 = uni.n1;
  let n2 = uni.n2;

  var x0 = iv0; var x1 = iv1; var x2 = iv2; var x3 = iv3;
  var x4 = k0;  var x5 = k1;  var x6 = k2;  var x7 = k3;
  var x8 = k4;  var x9 = k5;  var x10 = k6; var x11 = k7;
  var x12 = ctr; var x13 = n0; var x14 = n1; var x15 = n2;

  for (var r: u32 = 0u; r < 10u; r = r + 1u) {
    x0 = x0 ^ ((r + 1u) * 0x9e3779b9u);
    x15 = x15 ^ ((r + 1u) * 0x61c88647u);

    // Column quarter-rounds (Fibonacci rotations: 13, 8, 21, 5)
    x0 = x0 + x4;  x12 = rotl32(x12 ^ x0, 13u); x8 = x8 + x12;  x4 = rotl32(x4 ^ x8, 8u);
    x0 = x0 + x4;  x12 = rotl32(x12 ^ x0, 21u); x8 = x8 + x12;  x4 = rotl32(x4 ^ x8, 5u);

    x1 = x1 + x5;  x13 = rotl32(x13 ^ x1, 13u); x9 = x9 + x13;  x5 = rotl32(x5 ^ x9, 8u);
    x1 = x1 + x5;  x13 = rotl32(x13 ^ x1, 21u); x9 = x9 + x13;  x5 = rotl32(x5 ^ x9, 5u);

    x2 = x2 + x6;  x14 = rotl32(x14 ^ x2, 13u); x10 = x10 + x14; x6 = rotl32(x6 ^ x10, 8u);
    x2 = x2 + x6;  x14 = rotl32(x14 ^ x2, 21u); x10 = x10 + x14; x6 = rotl32(x6 ^ x10, 5u);

    x3 = x3 + x7;  x15 = rotl32(x15 ^ x3, 13u); x11 = x11 + x15; x7 = rotl32(x7 ^ x11, 8u);
    x3 = x3 + x7;  x15 = rotl32(x15 ^ x3, 21u); x11 = x11 + x15; x7 = rotl32(x7 ^ x11, 5u);

    // Diagonal quarter-rounds
    x0 = x0 + x5;  x15 = rotl32(x15 ^ x0, 13u); x10 = x10 + x15; x5 = rotl32(x5 ^ x10, 8u);
    x0 = x0 + x5;  x15 = rotl32(x15 ^ x0, 21u); x10 = x10 + x15; x5 = rotl32(x5 ^ x10, 5u);

    x1 = x1 + x6;  x12 = rotl32(x12 ^ x1, 13u); x11 = x11 + x12; x6 = rotl32(x6 ^ x11, 8u);
    x1 = x1 + x6;  x12 = rotl32(x12 ^ x1, 21u); x11 = x11 + x12; x6 = rotl32(x6 ^ x11, 5u);

    x2 = x2 + x7;  x13 = rotl32(x13 ^ x2, 13u); x8 = x8 + x13;  x7 = rotl32(x7 ^ x8, 8u);
    x2 = x2 + x7;  x13 = rotl32(x13 ^ x2, 21u); x8 = x8 + x13;  x7 = rotl32(x7 ^ x8, 5u);

    x3 = x3 + x4;  x14 = rotl32(x14 ^ x3, 13u); x9 = x9 + x14;  x4 = rotl32(x4 ^ x9, 8u);
    x3 = x3 + x4;  x14 = rotl32(x14 ^ x3, 21u); x9 = x9 + x14;  x4 = rotl32(x4 ^ x9, 5u);
  }

  var ks = array<u32, 16>(
    x0 + iv0, x1 + iv1, x2 + iv2, x3 + iv3,
    x4 + k0,  x5 + k1,  x6 + k2,  x7 + k3,
    x8 + k4,  x9 + k5,  x10 + k6, x11 + k7,
    x12 + ctr, x13 + n0, x14 + n1, x15 + n2
  );

  for (var i: u32 = 0u; i < 16u; i = i + 1u) {
    let idx = base_w + i;
    if (idx < uni.num_words) {
      out_words[idx] = in_words[idx] ^ ks[i];
    }
  }
}
`;
}

/**
 * WebGPU Parallel Counter-Mode Golden-ARX-512 Stream Cipher Accelerator.
 * Pure-u32 WGSL kernel producing 100% bit-exact parity with `goldenArx512XorStream`.
 */
export class GoldenStreamCipherWebGPU {
  constructor(device) {
    if (!device) throw new TypeError('GoldenStreamCipherWebGPU requires a WebGPU GPUDevice');
    this.device = device;
    this.module = device.createShaderModule({
      label: 'GoldenArx512StreamCipher',
      code: buildGoldenArx512StreamWGSL()
    });
    this.pipeline = device.createComputePipeline({
      label: 'GoldenArx512StreamCipherPipeline',
      layout: 'auto',
      compute: { module: this.module, entryPoint: 'main' }
    });
  }

  /**
   * Encrypts/decrypts `inputBytes` in parallel on WebGPU using Golden-ARX-512 CTR mode.
   * Returns `{ output: Uint8Array, gpuMs, totalMs, throughputMBs }`.
   */
  async xorStreamGPU(key32, nonce12, initialCounter, inputBytes) {
    if (key32.length !== 32) throw new RangeError('Expected 32-byte key');
    if (nonce12.length !== 12) throw new RangeError('Expected 12-byte nonce');
    const inp = toUint8Array(inputBytes);
    const len = inp.length;
    if (len === 0) return { output: new Uint8Array(0), gpuMs: 0, totalMs: 0, throughputMBs: 0 };

    const tTotal0 = performance.now();
    const numWords = Math.ceil(len / 4);
    const paddedByteLen = numWords * 4;
    const numBlocks = Math.ceil(numWords / 16);

    const paddedIn = new Uint8Array(paddedByteLen);
    paddedIn.set(inp);

    const uniWords = new Uint32Array(16);
    uniWords[0] = numWords;
    uniWords[1] = initialCounter >>> 0;
    uniWords[2] = readU32LE(nonce12, 0);
    uniWords[3] = readU32LE(nonce12, 4);
    uniWords[4] = readU32LE(nonce12, 8);
    for (let i = 0; i < 8; i++) uniWords[8 + i] = readU32LE(key32, i * 4);

    const dev = this.device;
    const uniBuf = dev.createBuffer({ size: uniWords.byteLength, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    const inBuf = dev.createBuffer({ size: Math.max(16, paddedByteLen), usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });
    const outBuf = dev.createBuffer({ size: Math.max(16, paddedByteLen), usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC });
    const readBuf = dev.createBuffer({ size: Math.max(16, paddedByteLen), usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });

    dev.queue.writeBuffer(uniBuf, 0, uniWords);
    dev.queue.writeBuffer(inBuf, 0, paddedIn);

    const bindGroup = dev.createBindGroup({
      layout: this.pipeline.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: { buffer: uniBuf } },
        { binding: 1, resource: { buffer: inBuf } },
        { binding: 2, resource: { buffer: outBuf } }
      ]
    });

    const tGpu0 = performance.now();
    const enc = dev.createCommandEncoder();
    const pass = enc.beginComputePass();
    pass.setPipeline(this.pipeline);
    pass.setBindGroup(0, bindGroup);
    pass.dispatchWorkgroups(Math.ceil(numBlocks / 128));
    pass.end();
    enc.copyBufferToBuffer(outBuf, 0, readBuf, 0, paddedByteLen);
    dev.queue.submit([enc.finish()]);

    await readBuf.mapAsync(GPUMapMode.READ);
    const rawOut = new Uint8Array(readBuf.getMappedRange().slice(0, len));
    readBuf.unmap();
    const gpuMs = performance.now() - tGpu0;

    for (const b of [uniBuf, inBuf, outBuf, readBuf]) b.destroy();

    const totalMs = performance.now() - tTotal0;
    return {
      output: rawOut,
      gpuMs,
      totalMs,
      throughputMBs: (len / (1024 * 1024)) / (gpuMs / 1000)
    };
  }
}

// ============================================================================
// 6. BIDIRECTIONAL PURE-GOLDEN CLIENT-SERVER TRANSPORT CHANNEL
// ============================================================================

function kemKeygenPureGolden(kem, profile) {
  if (kem === 'INTEGER_LADDER') {
    const p = profile || 'STANDARD_128';
    return generateIntegerLadderKeyPair(p, { xof: goldenSpongeXof });
  }
  if (kem === 'MODULE_LWE') {
    const p = profile || 'MLWE_768';
    return moduleLweKeygen(p, { xof: goldenSpongeXof });
  }
  throw new RangeError(`Unsupported Golden Transport KEM '${kem}'. Use 'INTEGER_LADDER' or 'MODULE_LWE'.`);
}

function kemEncapsulatePureGolden(kem, publicKey) {
  if (kem === 'INTEGER_LADDER') {
    return encapsulateIntegerLadder(publicKey, { xof: goldenSpongeXof });
  }
  if (kem === 'MODULE_LWE') {
    return moduleLweEncapsulate(publicKey, { xof: goldenSpongeXof });
  }
  throw new RangeError(`Unsupported Golden Transport KEM '${kem}'`);
}

function kemDecapsulatePureGolden(kem, secretKey, ciphertext) {
  if (kem === 'INTEGER_LADDER') {
    return decapsulateIntegerLadder(secretKey, ciphertext, { xof: goldenSpongeXof });
  }
  if (kem === 'MODULE_LWE') {
    return moduleLweDecapsulate(secretKey, ciphertext, { xof: goldenSpongeXof });
  }
  throw new RangeError(`Unsupported Golden Transport KEM '${kem}'`);
}

function deriveDirectionalSessionMaterial(ikmParts, transcriptHash) {
  const ikm = concatBytes(ikmParts);
  const material = goldenSpongeKDF(
    ikm,
    transcriptHash,
    'numerak-golden-transport-v1-keys',
    32 + 32 + 4 + 4 + 32 + 32
  );
  return {
    keyC2S: material.slice(0, 32),
    keyS2C: material.slice(32, 64),
    saltC2S: material.slice(64, 68),
    saltS2C: material.slice(68, 72),
    rekeySecret: material.slice(72, 104),
    sessionId: material.slice(104, 136)
  };
}

function buildFrameNonce(salt4, seqBigInt) {
  const nonce = new Uint8Array(12);
  nonce.set(salt4, 0);
  writeU64LE(nonce, 4, seqBigInt);
  return nonce;
}

/**
 * Generates a pure-Golden post-quantum static identity keypair for a transport client or server.
 * All internal XOF/FO hashing uses `goldenSpongeXof` (zero SHA-2/SHA-3/SHAKE).
 */
export function generateGoldenTransportKeyPair({ kem = 'INTEGER_LADDER', profile = null } = {}) {
  const { publicKey, secretKey } = kemKeygenPureGolden(kem, profile);
  return Object.freeze({
    kem,
    profile: publicKey.profile,
    publicKey,
    secretKey
  });
}

/**
 * Full-duplex authenticated encrypted Golden transport session.
 * Maintains independent directional keys, monotonic 64-bit sequence numbers (strict replay
 * & reorder protection), AAD binding, and forward-secret `rekey()`.
 */
export class GoldenTransportChannel {
  constructor({ role, kem, profile, mutual, sessionId, sendKey, recvKey, sendSalt, recvSalt, rekeySecret }) {
    this.role = role; // 'client' | 'server'
    this.kem = kem;
    this.profile = profile;
    this.mutual = Boolean(mutual);
    this.sessionId = sessionId;
    this._sendKey = sendKey;
    this._recvKey = recvKey;
    this._sendSalt = sendSalt;
    this._recvSalt = recvSalt;
    this._rekeySecret = rekeySecret;
    this.sendSeq = 0n;
    this.expectedRecvSeq = 0n;
    this.epoch = 0;
  }

  /**
   * Encrypts and authenticates a frame with monotonic sequence number + bound AAD.
   * Wire format: `magic(4)="GLD1" | epoch(u32) | seq(u64) | tag(28) | ciphertext(...)`.
   */
  send(plaintext, aad = new Uint8Array(0)) {
    const pt = toUint8Array(plaintext);
    const aadB = toUint8Array(aad);
    const seq = this.sendSeq;
    this.sendSeq += 1n;

    const header = new Uint8Array(16);
    header[0] = 0x47; header[1] = 0x4c; header[2] = 0x44; header[3] = 0x31; // "GLD1"
    writeU32LE(header, 4, this.epoch);
    writeU64LE(header, 8, seq);

    const boundAad = new Uint8Array(this.sessionId.length + header.length + aadB.length);
    boundAad.set(this.sessionId, 0);
    boundAad.set(header, this.sessionId.length);
    boundAad.set(aadB, this.sessionId.length + header.length);

    const nonce = buildFrameNonce(this._sendSalt, seq);
    const { ciphertext, tag } = goldenAeadEncrypt(this._sendKey, nonce, pt, boundAad);

    const frame = new Uint8Array(16 + GOLDEN_MAC_TAG_BYTES + ciphertext.length);
    frame.set(header, 0);
    frame.set(tag, 16);
    frame.set(ciphertext, 16 + GOLDEN_MAC_TAG_BYTES);
    return frame;
  }

  /**
   * Verifies header, epoch, strict monotonic sequence number, and Lucas-prime L_313 MAC
   * in constant time before returning decrypted plaintext. Rejects replays, reordering,
   * tampered ciphertexts, tampered tags, and mismatched AAD.
   */
  receive(frameBytes, aad = new Uint8Array(0)) {
    const frame = toUint8Array(frameBytes);
    const minLen = 16 + GOLDEN_MAC_TAG_BYTES;
    if (frame.length < minLen) {
      throw new Error('GoldenTransportChannel: truncated frame');
    }
    if (frame[0] !== 0x47 || frame[1] !== 0x4c || frame[2] !== 0x44 || frame[3] !== 0x31) {
      throw new Error('GoldenTransportChannel: invalid frame magic');
    }

    const epoch = readU32LE(frame, 4);
    const seq = readU64LE(frame, 8);
    if (epoch !== this.epoch) {
      throw new Error(`GoldenTransportChannel: epoch mismatch (expected ${this.epoch}, got ${epoch})`);
    }
    if (seq !== this.expectedRecvSeq) {
      throw new Error(`GoldenTransportChannel: replay or out-of-order frame (expected seq=${this.expectedRecvSeq}, got ${seq})`);
    }

    const header = frame.subarray(0, 16);
    const tag = frame.subarray(16, 16 + GOLDEN_MAC_TAG_BYTES);
    const ciphertext = frame.subarray(16 + GOLDEN_MAC_TAG_BYTES);
    const aadB = toUint8Array(aad);

    const boundAad = new Uint8Array(this.sessionId.length + header.length + aadB.length);
    boundAad.set(this.sessionId, 0);
    boundAad.set(header, this.sessionId.length);
    boundAad.set(aadB, this.sessionId.length + header.length);

    const nonce = buildFrameNonce(this._recvSalt, seq);
    const plaintext = goldenAeadDecrypt(this._recvKey, nonce, ciphertext, tag, boundAad);

    // Only advance sequence counter AFTER authentication succeeds!
    this.expectedRecvSeq += 1n;
    return plaintext;
  }

  /**
   * Forward-secret ratcheting rekey: replaces directional keys and resets sequence counters
   * for the next epoch using `goldenSpongeKDF` (both peers call `rekey()` synchronously).
   */
  rekey() {
    const nextEpoch = this.epoch + 1;
    const epBytes = new Uint8Array(4);
    writeU32LE(epBytes, 0, nextEpoch);
    const derived = goldenSpongeKDF(
      this._rekeySecret,
      this.sessionId,
      concatBytes(['numerak-golden-rekey-v1:', epBytes]),
      32 + 32 + 4 + 4 + 32
    );
    const keyC2S = derived.slice(0, 32);
    const keyS2C = derived.slice(32, 64);
    const saltC2S = derived.slice(64, 68);
    const saltS2C = derived.slice(68, 72);
    this._rekeySecret = derived.slice(72, 104);

    if (this.role === 'client') {
      this._sendKey = keyC2S;
      this._recvKey = keyS2C;
      this._sendSalt = saltC2S;
      this._recvSalt = saltS2C;
    } else {
      this._sendKey = keyS2C;
      this._recvKey = keyC2S;
      this._sendSalt = saltS2C;
      this._recvSalt = saltC2S;
    }
    this.epoch = nextEpoch;
    this.sendSeq = 0n;
    this.expectedRecvSeq = 0n;
  }
}

/**
 * Initiates a Pure-Golden Post-Quantum Bidirectional Transport handshake from the Client.
 *
 * - **One-way mode** (`clientKeyPair = null`): completes in 1 message (0-RTT client send
 *   immediately available after sending `clientHello`, full-duplex once server accepts).
 *   Returns `{ clientHello, session }`.
 * - **Mutual mode** (`clientKeyPair` provided): client sends `clientHello`, server responds
 *   with `serverHello` encapsulating to client's public key, and client calls
 *   `completeGoldenClientMutualHandshake(pending, serverHello)` to obtain the mutually
 *   authenticated bidirectional `session`.
 */
export function initiateGoldenClientHandshake(
  serverPublicKey,
  { kem = 'INTEGER_LADDER', clientKeyPair = null, context = 'numerak-transport' } = {}
) {
  const clientNonce = goldenRandomBytes(32);
  const ctxBytes = toUint8Array(context);
  const { sharedSecret: ssServer, ciphertext: ctServer } = kemEncapsulatePureGolden(kem, serverPublicKey);

  if (!clientKeyPair) {
    // 1-way server-authenticated bidirectional handshake
    const transcriptHash = goldenSpongeHash([
      'numerak-golden-hs-1way-v1',
      kem,
      serverPublicKey.profile,
      ctxBytes,
      serverPublicKey.pkHash,
      clientNonce,
      ctServer.bytes
    ], 32);

    const mat = deriveDirectionalSessionMaterial([ssServer], transcriptHash);
    const session = new GoldenTransportChannel({
      role: 'client',
      kem,
      profile: serverPublicKey.profile,
      mutual: false,
      sessionId: mat.sessionId,
      sendKey: mat.keyC2S,
      recvKey: mat.keyS2C,
      sendSalt: mat.saltC2S,
      recvSalt: mat.saltS2C,
      rekeySecret: mat.rekeySecret
    });

    return {
      clientHello: Object.freeze({
        format: 'numerak-golden-client-hello-v1',
        mode: 'one-way',
        kem,
        profile: serverPublicKey.profile,
        clientNonce,
        ctServer
      }),
      session
    };
  }

  // Mutual authentication handshake (client also presents its static KEM keypair)
  if (clientKeyPair.kem !== kem || clientKeyPair.profile !== serverPublicKey.profile) {
    throw new TypeError('Mutual handshake requires clientKeyPair matching server KEM and profile');
  }
  const clientHello = Object.freeze({
    format: 'numerak-golden-client-hello-v1',
    mode: 'mutual',
    kem,
    profile: serverPublicKey.profile,
    clientNonce,
    ctServer,
    clientPublicKey: clientKeyPair.publicKey
  });

  const pending = Object.freeze({
    kem,
    profile: serverPublicKey.profile,
    serverPublicKey,
    clientKeyPair,
    clientNonce,
    ctServer,
    ssServer,
    ctxBytes
  });

  return { clientHello, pending };
}

/**
 * Accepts a `clientHello` on the Server.
 * - In `'one-way'` mode: returns `{ session }` immediately (ready for bidirectional traffic).
 * - In `'mutual'` mode: encapsulates a second independent secret to `trustedClientPublicKey`
 *   (or `clientHello.clientPublicKey`) and returns `{ serverHello, session }`.
 */
export function acceptGoldenServerHandshake(
  serverKeyPair,
  clientHello,
  { trustedClientPublicKey = null, context = 'numerak-transport' } = {}
) {
  if (!clientHello || clientHello.format !== 'numerak-golden-client-hello-v1') {
    throw new TypeError('acceptGoldenServerHandshake expects a valid numerak-golden-client-hello-v1');
  }
  const { kem, mode, clientNonce, ctServer } = clientHello;
  if (serverKeyPair.kem !== kem || serverKeyPair.profile !== clientHello.profile) {
    throw new TypeError('Server keypair KEM/profile does not match clientHello');
  }

  const ctxBytes = toUint8Array(context);
  const ssServer = kemDecapsulatePureGolden(kem, serverKeyPair.secretKey, ctServer);

  if (mode === 'one-way') {
    const transcriptHash = goldenSpongeHash([
      'numerak-golden-hs-1way-v1',
      kem,
      serverKeyPair.profile,
      ctxBytes,
      serverKeyPair.publicKey.pkHash,
      clientNonce,
      ctServer.bytes
    ], 32);

    const mat = deriveDirectionalSessionMaterial([ssServer], transcriptHash);
    const session = new GoldenTransportChannel({
      role: 'server',
      kem,
      profile: serverKeyPair.profile,
      mutual: false,
      sessionId: mat.sessionId,
      sendKey: mat.keyS2C,
      recvKey: mat.keyC2S,
      sendSalt: mat.saltS2C,
      recvSalt: mat.saltC2S,
      rekeySecret: mat.rekeySecret
    });
    return { session };
  }

  if (mode === 'mutual') {
    const clientPk = trustedClientPublicKey || clientHello.clientPublicKey;
    if (!clientPk) {
      throw new Error('Mutual handshake requires clientPublicKey');
    }
    if (trustedClientPublicKey && clientHello.clientPublicKey) {
      if (!ctEqualBytes(trustedClientPublicKey.pkHash, clientHello.clientPublicKey.pkHash)) {
        throw new Error('Mutual handshake rejected: untrusted client public key');
      }
    }

    const serverNonce = goldenRandomBytes(32);
    const { sharedSecret: ssClient, ciphertext: ctClient } = kemEncapsulatePureGolden(kem, clientPk);

    const transcriptHash = goldenSpongeHash([
      'numerak-golden-hs-mutual-v1',
      kem,
      serverKeyPair.profile,
      ctxBytes,
      serverKeyPair.publicKey.pkHash,
      clientPk.pkHash,
      clientNonce,
      serverNonce,
      ctServer.bytes,
      ctClient.bytes
    ], 32);

    const mat = deriveDirectionalSessionMaterial([ssServer, ssClient], transcriptHash);
    const serverAuthMac = goldenSpongeHash([
      'numerak-golden-server-confirm-v1',
      mat.sessionId,
      transcriptHash
    ], 32);

    const session = new GoldenTransportChannel({
      role: 'server',
      kem,
      profile: serverKeyPair.profile,
      mutual: true,
      sessionId: mat.sessionId,
      sendKey: mat.keyS2C,
      recvKey: mat.keyC2S,
      sendSalt: mat.saltS2C,
      recvSalt: mat.saltC2S,
      rekeySecret: mat.rekeySecret
    });

    return {
      serverHello: Object.freeze({
        format: 'numerak-golden-server-hello-v1',
        kem,
        profile: serverKeyPair.profile,
        serverNonce,
        ctClient,
        serverAuthMac
      }),
      session
    };
  }

  throw new RangeError(`Unknown handshake mode '${mode}'`);
}

/**
 * Completes a mutual Pure-Golden Post-Quantum handshake on the Client using `serverHello`.
 * Verifies server confirmation MAC in constant time before activating the bidirectional session.
 */
export function completeGoldenClientMutualHandshake(pending, serverHello) {
  if (!serverHello || serverHello.format !== 'numerak-golden-server-hello-v1') {
    throw new TypeError('completeGoldenClientMutualHandshake expects a valid numerak-golden-server-hello-v1');
  }
  const { kem, profile, serverPublicKey, clientKeyPair, clientNonce, ctServer, ssServer, ctxBytes } = pending;
  const ssClient = kemDecapsulatePureGolden(kem, clientKeyPair.secretKey, serverHello.ctClient);

  const transcriptHash = goldenSpongeHash([
    'numerak-golden-hs-mutual-v1',
    kem,
    profile,
    ctxBytes,
    serverPublicKey.pkHash,
    clientKeyPair.publicKey.pkHash,
    clientNonce,
    serverHello.serverNonce,
    ctServer.bytes,
    serverHello.ctClient.bytes
  ], 32);

  const mat = deriveDirectionalSessionMaterial([ssServer, ssClient], transcriptHash);
  const expectedMac = goldenSpongeHash([
    'numerak-golden-server-confirm-v1',
    mat.sessionId,
    transcriptHash
  ], 32);

  if (!ctEqualBytes(expectedMac, serverHello.serverAuthMac)) {
    throw new Error('Mutual handshake failed: server authentication MAC mismatch');
  }

  return {
    session: new GoldenTransportChannel({
      role: 'client',
      kem,
      profile,
      mutual: true,
      sessionId: mat.sessionId,
      sendKey: mat.keyC2S,
      recvKey: mat.keyS2C,
      sendSalt: mat.saltC2S,
      recvSalt: mat.saltS2C,
      rekeySecret: mat.rekeySecret
    })
  };
}
