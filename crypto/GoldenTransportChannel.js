import {
  GOLDEN_ARX_IV,
  GOLDEN_MAC_PRIME_L313,
  GOLDEN_MAC_TAG_BYTES,
  GOLDEN_MAC_PHI_MOD_L313,
  GOLDEN_MAC_PRIME_L863,
  GOLDEN_MAC_L863_TAG_BYTES,
  GOLDEN_MAC_PHI_MOD_L863,
  CRYPTO_SECURITY_TIERS,
  resolveCryptoSecurityTier,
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
  goldenArx1024Permute,
  goldenArx1024Block,
  goldenArx1024XorStream,
  goldenSponge1024Xof,
  goldenSponge1024Hash,
  goldenSponge1024KDF,
  computeGoldenLucasMacL863,
  goldenAead256PqEncrypt,
  goldenAead256PqDecrypt,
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
  GOLDEN_MAC_PRIME_L863,
  GOLDEN_MAC_L863_TAG_BYTES,
  GOLDEN_MAC_PHI_MOD_L863,
  CRYPTO_SECURITY_TIERS,
  resolveCryptoSecurityTier,
  ctEqualBytes,
  goldenArx512Permute,
  goldenArx512Block,
  goldenArx512XorStream,
  goldenSpongeXof,
  goldenSpongeHash,
  goldenSpongeKDF,
  computeGoldenLucasMac,
  goldenArx1024Permute,
  goldenArx1024Block,
  goldenArx1024XorStream,
  goldenSponge1024Xof,
  goldenSponge1024Hash,
  goldenSponge1024KDF,
  computeGoldenLucasMacL863,
  goldenAead256PqEncrypt,
  goldenAead256PqDecrypt,
  goldenAeadEncrypt,
  goldenAeadDecrypt,
  goldenRandomBytes,
  GoldenCSPRNG
};


export { GoldenStreamCipherWebGPU, GoldenAeadWebGPU } from './GoldenSymmetricWebGPU.js';

// ============================================================================
// 6. BIDIRECTIONAL PURE-GOLDEN CLIENT-SERVER TRANSPORT CHANNEL (128 / 192 / 256-BIT PQ)
// ============================================================================

const HIGH_PQ_PROFILES = new Set(['MLWE_1280', 'MLWE_1536', 'HIGH_192', 'ULTRA_256']);

function is256PqSymmetricTier(profile, securityBits) {
  if (securityBits !== null && securityBits !== undefined) {
    return Number(securityBits) >= 192;
  }
  return HIGH_PQ_PROFILES.has(profile);
}

function kemKeygenPureGolden(kem, profile, securityBits = 128) {
  const tier = resolveCryptoSecurityTier(securityBits);
  const xof = tier.securityBits >= 192 ? goldenSponge1024Xof : goldenSpongeXof;
  if (kem === 'INTEGER_LADDER') {
    const p = profile || tier.integerLadderProfile;
    return generateIntegerLadderKeyPair(p, { xof });
  }
  if (kem === 'MODULE_LWE') {
    const p = profile || tier.moduleLweProfile;
    return moduleLweKeygen(p, { xof });
  }
  throw new RangeError(`Unsupported Golden Transport KEM '${kem}'. Use 'INTEGER_LADDER' or 'MODULE_LWE'.`);
}

function kemEncapsulatePureGolden(kem, publicKey, securityBits = null) {
  const highPq = is256PqSymmetricTier(publicKey.profile, securityBits);
  const xof = highPq ? goldenSponge1024Xof : goldenSpongeXof;
  const sharedKeyBytes = highPq ? 64 : 32;
  if (kem === 'INTEGER_LADDER') {
    return encapsulateIntegerLadder(publicKey, { xof, sharedKeyBytes });
  }
  if (kem === 'MODULE_LWE') {
    return moduleLweEncapsulate(publicKey, { xof, sharedKeyBytes });
  }
  throw new RangeError(`Unsupported Golden Transport KEM '${kem}'`);
}

function kemDecapsulatePureGolden(kem, secretKey, ciphertext, securityBits = null) {
  const highPq = is256PqSymmetricTier(secretKey.profile, securityBits);
  const xof = highPq ? goldenSponge1024Xof : goldenSpongeXof;
  const sharedKeyBytes = highPq ? 64 : 32;
  if (kem === 'INTEGER_LADDER') {
    return decapsulateIntegerLadder(secretKey, ciphertext, { xof, sharedKeyBytes });
  }
  if (kem === 'MODULE_LWE') {
    return moduleLweDecapsulate(secretKey, ciphertext, { xof, sharedKeyBytes });
  }
  throw new RangeError(`Unsupported Golden Transport KEM '${kem}'`);
}

function deriveDirectionalSessionMaterial(ikmParts, transcriptHash, use256Pq = false) {
  const ikm = concatBytes(ikmParts);
  if (use256Pq) {
    // 64B C2S key + 64B S2C key + 16B C2S salt + 16B S2C salt + 64B rekeySecret + 64B sessionId = 288B
    const material = goldenSponge1024KDF(
      ikm,
      transcriptHash,
      'numerak-golden-transport-v2-256pq-keys',
      64 + 64 + 16 + 16 + 64 + 64
    );
    return {
      keyC2S: material.slice(0, 64),
      keyS2C: material.slice(64, 128),
      saltC2S: material.slice(128, 144),
      saltS2C: material.slice(144, 160),
      rekeySecret: material.slice(160, 224),
      sessionId: material.slice(224, 288)
    };
  }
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

function buildFrameNonce(saltBytes, seqBigInt) {
  const nonce = new Uint8Array(saltBytes.length + 8);
  nonce.set(saltBytes, 0);
  writeU64LE(nonce, saltBytes.length, seqBigInt);
  return nonce;
}

/**
 * Generates a pure-Golden post-quantum static identity keypair for a transport client or server.
 * Supports agile `securityBits` (`128` default, `192`, or `256` CNSA-2.0 post-quantum tier).
 */
export function generateGoldenTransportKeyPair({ kem = 'INTEGER_LADDER', profile = null, securityBits = 128 } = {}) {
  const { publicKey, secretKey } = kemKeygenPureGolden(kem, profile, securityBits);
  return Object.freeze({
    kem,
    profile: publicKey.profile,
    securityBits: is256PqSymmetricTier(publicKey.profile, securityBits) ? Math.max(192, securityBits) : 128,
    publicKey,
    secretKey
  });
}

/**
 * Full-duplex authenticated encrypted Golden transport session.
 * Maintains independent directional keys (256-bit `"GLD1"` or 512-bit `"GLD2"` 256-PQ tier),
 * monotonic 64-bit sequence numbers, AAD binding, and forward-secret `rekey()`.
 */
export class GoldenTransportChannel {
  constructor({ role, kem, profile, mutual, sessionId, sendKey, recvKey, sendSalt, recvSalt, rekeySecret, use256Pq = false }) {
    this.role = role; // 'client' | 'server'
    this.kem = kem;
    this.profile = profile;
    this.mutual = Boolean(mutual);
    this.use256Pq = Boolean(use256Pq);
    this.securityBits = this.use256Pq ? 256 : 128;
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
   * Wire format: `magic(4)="GLD1"|"GLD2" | epoch(u32) | seq(u64) | tag(28|76) | ciphertext(...)`.
   */
  send(plaintext, aad = new Uint8Array(0)) {
    const pt = toUint8Array(plaintext);
    const aadB = toUint8Array(aad);
    const seq = this.sendSeq;
    this.sendSeq += 1n;

    const header = new Uint8Array(16);
    header[0] = 0x47; header[1] = 0x4c; header[2] = 0x44;
    header[3] = this.use256Pq ? 0x32 : 0x31; // "GLD2" (256-PQ) or "GLD1" (128-PQ)
    writeU32LE(header, 4, this.epoch);
    writeU64LE(header, 8, seq);

    const boundAad = new Uint8Array(this.sessionId.length + header.length + aadB.length);
    boundAad.set(this.sessionId, 0);
    boundAad.set(header, this.sessionId.length);
    boundAad.set(aadB, this.sessionId.length + header.length);

    const nonce = buildFrameNonce(this._sendSalt, seq);
    const { ciphertext, tag } = this.use256Pq
      ? goldenAead256PqEncrypt(this._sendKey, nonce, pt, boundAad)
      : goldenAeadEncrypt(this._sendKey, nonce, pt, boundAad);

    const tagBytes = this.use256Pq ? GOLDEN_MAC_L863_TAG_BYTES : GOLDEN_MAC_TAG_BYTES;
    const frame = new Uint8Array(16 + tagBytes + ciphertext.length);
    frame.set(header, 0);
    frame.set(tag, 16);
    frame.set(ciphertext, 16 + tagBytes);
    return frame;
  }

  receive(frameBytes, aad = new Uint8Array(0)) {
    const frame = toUint8Array(frameBytes);
    const tagBytes = this.use256Pq ? GOLDEN_MAC_L863_TAG_BYTES : GOLDEN_MAC_TAG_BYTES;
    const expectedMagic3 = this.use256Pq ? 0x32 : 0x31;
    const minLen = 16 + tagBytes;
    if (frame.length < minLen) {
      throw new Error('GoldenTransportChannel: truncated frame');
    }
    if (frame[0] !== 0x47 || frame[1] !== 0x4c || frame[2] !== 0x44 || frame[3] !== expectedMagic3) {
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
    const tag = frame.subarray(16, 16 + tagBytes);
    const ciphertext = frame.subarray(16 + tagBytes);
    const aadB = toUint8Array(aad);

    const boundAad = new Uint8Array(this.sessionId.length + header.length + aadB.length);
    boundAad.set(this.sessionId, 0);
    boundAad.set(header, this.sessionId.length);
    boundAad.set(aadB, this.sessionId.length + header.length);

    const nonce = buildFrameNonce(this._recvSalt, seq);
    const plaintext = this.use256Pq
      ? goldenAead256PqDecrypt(this._recvKey, nonce, ciphertext, tag, boundAad)
      : goldenAeadDecrypt(this._recvKey, nonce, ciphertext, tag, boundAad);

    this.expectedRecvSeq += 1n;
    return plaintext;
  }

  receiveText(frameBytes, aad = new Uint8Array(0)) {
    return new TextDecoder().decode(this.receive(frameBytes, aad));
  }

  /**
   * Forward-secret ratcheting rekey: replaces directional keys and resets sequence counters
   * for the next epoch using `goldenSpongeKDF` or `goldenSponge1024KDF`.
   */
  rekey() {
    const nextEpoch = this.epoch + 1;
    const epBytes = new Uint8Array(4);
    writeU32LE(epBytes, 0, nextEpoch);
    let keyC2S, keyS2C, saltC2S, saltS2C;
    if (this.use256Pq) {
      const derived = goldenSponge1024KDF(
        this._rekeySecret,
        this.sessionId,
        concatBytes(['numerak-golden-rekey-v2-256pq:', epBytes]),
        64 + 64 + 16 + 16 + 64
      );
      keyC2S = derived.slice(0, 64);
      keyS2C = derived.slice(64, 128);
      saltC2S = derived.slice(128, 144);
      saltS2C = derived.slice(144, 160);
      this._rekeySecret = derived.slice(160, 224);
    } else {
      const derived = goldenSpongeKDF(
        this._rekeySecret,
        this.sessionId,
        concatBytes(['numerak-golden-rekey-v1:', epBytes]),
        32 + 32 + 4 + 4 + 32
      );
      keyC2S = derived.slice(0, 32);
      keyS2C = derived.slice(32, 64);
      saltC2S = derived.slice(64, 68);
      saltS2C = derived.slice(68, 72);
      this._rekeySecret = derived.slice(72, 104);
    }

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
  { kem = 'INTEGER_LADDER', clientKeyPair = null, context = 'numerak-transport', securityBits = null } = {}
) {
  const use256Pq = is256PqSymmetricTier(serverPublicKey.profile, securityBits);
  const nonceBytes = use256Pq ? 64 : 32;
  const hashFn = use256Pq ? goldenSponge1024Hash : goldenSpongeHash;
  const clientNonce = goldenRandomBytes(nonceBytes);
  const ctxBytes = toUint8Array(context);
  const { sharedSecret: ssServer, ciphertext: ctServer } = kemEncapsulatePureGolden(kem, serverPublicKey, securityBits);

  if (!clientKeyPair) {
    const transcriptHash = hashFn([
      use256Pq ? 'numerak-golden-hs-1way-v2-256pq' : 'numerak-golden-hs-1way-v1',
      kem,
      serverPublicKey.profile,
      ctxBytes,
      serverPublicKey.pkHash,
      clientNonce,
      ctServer.bytes
    ], nonceBytes);

    const mat = deriveDirectionalSessionMaterial([ssServer], transcriptHash, use256Pq);
    const session = new GoldenTransportChannel({
      role: 'client',
      kem,
      profile: serverPublicKey.profile,
      mutual: false,
      use256Pq,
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
        use256Pq,
        clientNonce,
        ctServer
      }),
      session
    };
  }

  if (clientKeyPair.kem !== kem || clientKeyPair.profile !== serverPublicKey.profile) {
    throw new TypeError('Mutual handshake requires clientKeyPair matching server KEM and profile');
  }
  const clientHello = Object.freeze({
    format: 'numerak-golden-client-hello-v1',
    mode: 'mutual',
    kem,
    profile: serverPublicKey.profile,
    use256Pq,
    clientNonce,
    ctServer,
    clientPublicKey: clientKeyPair.publicKey
  });

  const pending = Object.freeze({
    kem,
    profile: serverPublicKey.profile,
    use256Pq,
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

  const use256Pq = Boolean(clientHello.use256Pq) || is256PqSymmetricTier(serverKeyPair.profile, null);
  const nonceBytes = use256Pq ? 64 : 32;
  const hashFn = use256Pq ? goldenSponge1024Hash : goldenSpongeHash;
  const secHint = use256Pq ? 256 : 128;
  const ctxBytes = toUint8Array(context);
  const ssServer = kemDecapsulatePureGolden(kem, serverKeyPair.secretKey, ctServer, secHint);

  if (mode === 'one-way') {
    const transcriptHash = hashFn([
      use256Pq ? 'numerak-golden-hs-1way-v2-256pq' : 'numerak-golden-hs-1way-v1',
      kem,
      serverKeyPair.profile,
      ctxBytes,
      serverKeyPair.publicKey.pkHash,
      clientNonce,
      ctServer.bytes
    ], nonceBytes);

    const mat = deriveDirectionalSessionMaterial([ssServer], transcriptHash, use256Pq);
    const session = new GoldenTransportChannel({
      role: 'server',
      kem,
      profile: serverKeyPair.profile,
      mutual: false,
      use256Pq,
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

    const serverNonce = goldenRandomBytes(nonceBytes);
    const { sharedSecret: ssClient, ciphertext: ctClient } = kemEncapsulatePureGolden(kem, clientPk, secHint);

    const transcriptHash = hashFn([
      use256Pq ? 'numerak-golden-hs-mutual-v2-256pq' : 'numerak-golden-hs-mutual-v1',
      kem,
      serverKeyPair.profile,
      ctxBytes,
      serverKeyPair.publicKey.pkHash,
      clientPk.pkHash,
      clientNonce,
      serverNonce,
      ctServer.bytes,
      ctClient.bytes
    ], nonceBytes);

    const mat = deriveDirectionalSessionMaterial([ssServer, ssClient], transcriptHash, use256Pq);
    const serverAuthMac = hashFn([
      use256Pq ? 'numerak-golden-server-confirm-v2-256pq' : 'numerak-golden-server-confirm-v1',
      mat.sessionId,
      transcriptHash
    ], nonceBytes);

    const session = new GoldenTransportChannel({
      role: 'server',
      kem,
      profile: serverKeyPair.profile,
      mutual: true,
      use256Pq,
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
        use256Pq,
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
 */
export function completeGoldenClientMutualHandshake(pending, serverHello) {
  if (!serverHello || serverHello.format !== 'numerak-golden-server-hello-v1') {
    throw new TypeError('completeGoldenClientMutualHandshake expects a valid numerak-golden-server-hello-v1');
  }
  const { kem, profile, use256Pq, serverPublicKey, clientKeyPair, clientNonce, ctServer, ssServer, ctxBytes } = pending;
  const nonceBytes = use256Pq ? 64 : 32;
  const hashFn = use256Pq ? goldenSponge1024Hash : goldenSpongeHash;
  const secHint = use256Pq ? 256 : 128;
  const ssClient = kemDecapsulatePureGolden(kem, clientKeyPair.secretKey, serverHello.ctClient, secHint);

  const transcriptHash = hashFn([
    use256Pq ? 'numerak-golden-hs-mutual-v2-256pq' : 'numerak-golden-hs-mutual-v1',
    kem,
    profile,
    ctxBytes,
    serverPublicKey.pkHash,
    clientKeyPair.publicKey.pkHash,
    clientNonce,
    serverHello.serverNonce,
    ctServer.bytes,
    serverHello.ctClient.bytes
  ], nonceBytes);

  const mat = deriveDirectionalSessionMaterial([ssServer, ssClient], transcriptHash, use256Pq);
  const expectedMac = hashFn([
    use256Pq ? 'numerak-golden-server-confirm-v2-256pq' : 'numerak-golden-server-confirm-v1',
    mat.sessionId,
    transcriptHash
  ], nonceBytes);

  if (!ctEqualBytes(expectedMac, serverHello.serverAuthMac)) {
    throw new Error('Mutual handshake failed: server authentication MAC mismatch');
  }

  return {
    session: new GoldenTransportChannel({
      role: 'client',
      kem,
      profile,
      mutual: true,
      use256Pq,
      sessionId: mat.sessionId,
      sendKey: mat.keyC2S,
      recvKey: mat.keyS2C,
      sendSalt: mat.saltC2S,
      recvSalt: mat.saltS2C,
      rekeySecret: mat.rekeySecret
    })
  };
}
