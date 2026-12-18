/**
 * Numerak Distribution: `fhe-minimal/js` (Bare-Minimal Pure-JS FHE Bootstrap for Mobile & Edge)
 *
 * Ultra-compact (`2` modules, `~47 KB` raw / `~8 KB` brotli, `0` bytes WGSL) Mobile Pure-JS FHE + Symmetric
 * Crypto bootstrap supporting:
 *  - Public-Key & Symmetric RLWE Encryption over 2-Limb 60-Bit Golden Proth RNS (`N = 256`, `T = 65537`)
 *  - Depth-0 `add`/`sub`/`scale` and Depth-1/Depth-2 `mul`/`square`/`evalPoly2`
 *  - Encrypted Bidirectional UTF-8 Chat + Homomorphic In-Transit Transforms
 *  - 28-byte Lucas-Prime `F_{L_313}` Verifiable FHE Execution Receipts + `GoldenRandom` AEAD
 */
export const DISTRIBUTION_META = Object.freeze({
  tier: 'fhe-minimal',
  backend: 'js',
  includesWgsl: false,
  includesDeepLearning: false,
  includesHomomorphicEncryption: true
});

export * from '../crypto/GoldenRandom.js';
export * from '../crypto/GoldenFHEMinimal.js';
