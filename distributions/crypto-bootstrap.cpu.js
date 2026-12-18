/**
 * Numerak Distribution: `crypto-bootstrap/js` (Pure JS-Only PQ KEMs, AEAD, Worker Pool & Transport)
 *
 * Isomorphic Browser/Edge/Node PQ KEMs (`Module-LWE`, `Integer-Ladder`), `GoldenCSPRNG`,
 * `Golden-ARX-512` + `F_{L_313}` AEAD, `GoldenCryptoWorkerPool`, and `GoldenTransportChannel`
 * without WebGPU classes. Strictly zero Homomorphic Encryption, zero `deep_learning/`, and zero `node:crypto`.
 */
export const DISTRIBUTION_META = Object.freeze({
  tier: 'crypto-bootstrap',
  backend: 'js',
  includesDeepLearning: false,
  includesHomomorphicEncryption: false
});

export * from '../crypto/GoldenRandom.js';
export * from '../crypto/GoldenRingLWEAndCommitments.js';
export * from '../crypto/GoldenCryptoWorkerPool.js';
export {
  INTEGER_LADDER_PROFILES,
  extractZeckendorfBitsCPU,
  foVerifyBatchSlice,
  generateIntegerLadderKeyPair,
  exportIntegerLadderPublicKey,
  importIntegerLadderPublicKey,
  encapsulateIntegerLadder,
  decapsulateIntegerLadder,
  sealIntegerLadder,
  openIntegerLadder
} from '../crypto/GoldenIntegerLadderKEM.js';
export {
  GoldenTransportChannel,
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
