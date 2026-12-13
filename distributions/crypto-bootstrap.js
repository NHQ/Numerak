/**
 * Numerak Distribution: `crypto-bootstrap` (Hybrid PQ KEMs, AEAD, Worker Pool & Transport Channel)
 *
 * Lightweight Post-Quantum Cryptography Bootstrap Build:
 *  - Sponge-Whitened Pure-Golden CSPRNG (`goldenRandomBytes`, `GoldenCSPRNG`)
 *  - `Golden-ARX-512` Stream Cipher, `Golden-Sponge-512` XOF/Hash/KDF, Lucas-$F_{L_{313}}$ AEAD
 *  - `Module-LWE` FO-CCA2 KEM (`MLWE_512`, `MLWE_768`, `MLWE_1024`), Module-SIS & Hensel MAC
 *  - `GoldenIntegerLadderKEM` FO-CCA2 KEM (`FAST_DEV`, `BALANCED`, `STANDARD_128`) + WebGPU batch KEM
 *  - `GoldenTransportChannel` full-duplex 1-way & mutual PQ transport + `GoldenStreamCipherWebGPU` + `GoldenAeadWebGPU`
 *  - `GoldenCryptoWorkerPool` isomorphic multi-core `SharedArrayBuffer` pool (graceful single-thread browser fallback)
 *
 * Strictly zero Homomorphic Encryption, zero `deep_learning/`, and zero static `node:*` imports.
 */
export const DISTRIBUTION_META = Object.freeze({
  tier: 'crypto-bootstrap',
  backend: 'hybrid',
  includesDeepLearning: false,
  includesHomomorphicEncryption: false
});

export * from '../crypto/GoldenRandom.js';
export * from '../crypto/GoldenRingLWEAndCommitments.js';
export * from '../crypto/GoldenIntegerLadderKEM.js';
export * from '../crypto/GoldenCryptoWorkerPool.js';
export {
  GoldenTransportChannel,
  GoldenStreamCipherWebGPU,
  GoldenAeadWebGPU,
  generateGoldenTransportKeyPair,
  initiateGoldenClientHandshake,
  acceptGoldenServerHandshake,
  completeGoldenClientMutualHandshake
} from '../crypto/GoldenTransportChannel.js';
export {
  GOLAY_CODE_LENGTH,
  GOLAY_MESSAGE_BITS,
  GOLAY_PARITY_ROWS,
  GOLAY_PARITY_COLS,
  encodeGolay24Word,
  computeGolay24Syndrome,
  decodeGolay24ConstTime
} from '../codec/GoldenGolay24.js';
