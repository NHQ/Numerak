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
  modPowBig,
  bytesLEToBigIntRange,
  bigIntToFixedBytesLE,
  feedMacChunks,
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


export { GoldenStreamCipherWebGPU, GoldenAeadWebGPU } from './GoldenSymmetricWebGPU.js';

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
