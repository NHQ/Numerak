/**
 * Numerak Distribution: `crypto-minimal/js` (Bare-Minimal Pure-JS Symmetric Crypto Bootstrap)
 *
 * Ultra-compact (`1` module, `~29 KB` raw / `~4.8 KB` brotli, `0` bytes WGSL) Mobile & Edge bootstrap:
 *  - Sponge-Whitened OS CSPRNG (`goldenRandomBytes`, `GoldenCSPRNG`)
 *  - `Golden-ARX-512` Stream Cipher (`goldenArx512XorStream`)
 *  - `Golden-Sponge-512` Hash / XOF / KDF (`goldenSpongeHash`, `goldenSpongeXof`, `goldenSpongeKDF`)
 *  - Pure-Golden AEAD (`goldenAeadEncrypt`, `goldenAeadDecrypt`) with 218-bit Lucas-Prime `F_{L_313}` MAC
 */
export const DISTRIBUTION_META = Object.freeze({
  tier: 'crypto-minimal',
  backend: 'js',
  includesWgsl: false,
  includesDeepLearning: false,
  includesHomomorphicEncryption: false
});

export * from '../crypto/GoldenRandom.js';
