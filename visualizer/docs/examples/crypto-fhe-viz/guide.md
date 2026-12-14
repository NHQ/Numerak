---
title: Pure-Golden Crypto & FHE Studio
---

# Pure-Golden Crypto & FHE Studio

<div style="margin: 12px 0 20px;">
  <a href="/examples/crypto-fhe-viz/" style="display: inline-block; padding: 8px 16px; border-radius: 8px; background: linear-gradient(135deg, #f2cc60 0%, #d29922 100%); color: #090d16; font-weight: 700; text-decoration: none;">
    Open Crypto &amp; FHE Studio &rarr;
  </a>
</div>

The **Pure-Golden Crypto & FHE Studio** (`visualizer/react-apps/crypto-fhe-viz/`) demonstrates Numerak's bare-minimal symmetric cryptography and Fully Homomorphic Encryption micro-bootstraps across desktop (live **Pure JS <-> WebGPU** toggle) and mobile (**zero-WGSL Pure JS** paired via QR code or direct URL).

## Bare-Minimal Micro-Bootstraps

1. **Symmetric AEAD Bootstrap (`numerak/crypto-minimal`):**
   - **Mobile / Pure JS (`numerak/crypto-minimal/js`):** Single file (`crypto/GoldenRandom.js`, `29.1 KB` raw source, `0 KB` WGSL). Implements Golden-Sponge256 key derivation, `GoldenStreamCipher`, and `GoldenAead` with 28-byte Lucas-$L_{313}$ polynomial MAC tags ($\varphi^2 \equiv \varphi + 1 \pmod{L_{313}}$).
   - **Desktop WebGPU (`numerak/crypto-minimal/webgpu`):** Two files (`59.0 KB` raw source). Adds `GoldenStreamCipherWebGPU` and `GoldenAeadWebGPU` with 0-ULP bit-exact parity against Pure JS.

2. **RLWE / BFV FHE Bootstrap (`numerak/fhe-minimal`):**
   - **Mobile / Pure JS (`numerak/fhe-minimal/js`):** Two files (`crypto/GoldenRandom.js` + `crypto/GoldenFHEMinimal.js`, `60.1 KB` raw source, `0 KB` WGSL). Implements 256-slot BFV RLWE over 5 Golden-split 30-bit Proth primes ($Q \approx 2^{150}$, $T = 65537$) using 2-limb 60-bit carry-free NTT arithmetic and 6-digit base-$1024$ gadget relinearization.
   - **Desktop WebGPU (`numerak/fhe-minimal/webgpu`):** Three files (`76.3 KB` raw source). Adds `GoldenFHEMinimalWebGPU` (`u32` L1-SRAM workgroup-shared 256-point 5-prime negacyclic NTT & BFV tensor multiplication) with bit-exact parity against Pure JS.

## Interactive Modes

- **Mode 1 — Symmetric Encrypted Chat:** Authenticated end-to-end encrypted messaging (`GoldenAead` + 224-bit $L_{313}$ tag) between Desktop (JS or WebGPU) and Mobile (Pure JS).
- **Mode 2 — FHE Bidirectional Chat:** 256-slot RLWE ciphertext messaging with optional blind homomorphic Caesar/offset transforms evaluated directly on encrypted ciphertexts in transit without access to the secret key.
- **Mode 3 — FHE Encrypted Compute Calculator:** Client encrypts inputs $(x, y)$ in Pure JS (`0 KB` WGSL); compute peer evaluates encrypted `+`, `-`, `*` (with 6-digit RLK relinearization), `x^2`, or degree-2 polynomial $c_2 x^2 + c_1 x + c_0$ on **Pure JS or WebGPU** and returns the result ciphertext accompanied by a 28-byte Lucas-$L_{313}$ receipt.

## Mobile QR Handoff & Zero-Knowledge Blind Relay

- Scanning the ISO/IEC 18004 SVG QR code opens `?role=mobile&room=<id>&mode=<mode>#seed=<hex64>` on a mobile browser.
- The 32-byte session seed lives strictly inside the URL `#seed=` hash fragment so key material is never sent in HTTP `GET` headers or logged by servers, while the Vite blind ciphertext relay (`/__numerak_crypto_relay__/room/<id>`) stores and forwards only opaque AEAD/RLWE ciphertexts.
- Mobile boots exclusively on Pure JS (`0 KB` WGSL) and includes an optional **Probe Mobile WebGPU** action that tests `navigator.gpu` safely and falls back cleanly when mobile WebGPU is unavailable on testing devices.
