import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { initWebGPU, runtime } from '../runtime_init.js';
import {
  GOLDEN_MAC_PRIME_L313,
  GOLDEN_MAC_PHI_MOD_L313,
  goldenArx512Permute,
  goldenArx512Block,
  goldenArx512XorStream,
  goldenSpongeXof,
  goldenSpongeHash,
  goldenSpongeKDF,
  goldenAeadEncrypt,
  goldenAeadDecrypt,
  generateGoldenTransportKeyPair,
  initiateGoldenClientHandshake,
  acceptGoldenServerHandshake,
  completeGoldenClientMutualHandshake,
  GoldenStreamCipherWebGPU,
  GoldenAeadWebGPU
} from './GoldenTransportChannel.js';

function popcount32(x) {
  let v = x >>> 0;
  v = v - ((v >>> 1) & 0x55555555);
  v = (v & 0x33333333) + ((v >>> 2) & 0x33333333);
  return (((v + (v >>> 4)) & 0x0f0f0f0f) * 0x01010101) >>> 24;
}

describe('GoldenTransportChannel: 100% Pure-Golden Bidirectional PQ Transport (Path 1)', () => {
  it('verifies Golden-ARX-512 strict avalanche, Golden-Sponge domain separation, and F_{L_313} Golden root identity', () => {
    // 1. Exact algebraic check: phi^2 - phi - 1 === 0 (mod L_313)
    const phi = GOLDEN_MAC_PHI_MOD_L313;
    const p = GOLDEN_MAC_PRIME_L313;
    assert.equal(p.toString(2).length, 218);
    assert.equal(((phi * phi - phi - 1n) % p + p) % p, 0n);

    // 2. Strict avalanche across all 512 single-bit flips of Golden-ARX-512
    const base = new Uint32Array(16);
    for (let i = 0; i < 16; i++) base[i] = Math.imul(i + 1, 0x9e3779b9) >>> 0;
    const baseOut = new Uint32Array(base);
    goldenArx512Permute(baseOut);

    let totalFlipped = 0;
    for (let bit = 0; bit < 512; bit++) {
      const s = new Uint32Array(base);
      s[bit >>> 5] ^= (1 << (bit & 31));
      goldenArx512Permute(s);
      let d = 0;
      for (let i = 0; i < 16; i++) d += popcount32((s[i] ^ baseOut[i]) >>> 0);
      totalFlipped += d;
    }
    const meanPct = (100 * totalFlipped) / (512 * 512);
    assert.ok(meanPct > 48.0 && meanPct < 52.0, `Expected ~50% avalanche, got ${meanPct.toFixed(2)}%`);

    // 3. Unrolled goldenArx512XorStream bit-exact parity with reference goldenArx512Block (aligned + unaligned + partial tail)
    const key = new Uint8Array(randomBytes(32));
    const nonce = new Uint8Array(randomBytes(12));
    const raw = new Uint8Array(randomBytes(500));
    const aligned = raw.subarray(0, 419);
    const unaligned = raw.subarray(3, 422);

    for (const sample of [aligned, unaligned]) {
      const fastOut = goldenArx512XorStream(key, nonce, 7, sample);
      const refOut = new Uint8Array(sample.length);
      for (let off = 0, ctr = 7; off < sample.length; off += 64, ctr++) {
        const ks = goldenArx512Block(key, nonce, ctr);
        for (let j = 0; j < 64 && off + j < sample.length; j++) {
          refOut[off + j] = sample[off + j] ^ ks[j];
        }
      }
      assert.deepEqual(fastOut, refOut);
    }

    // 4. Golden-Sponge-512 XOF vs Hash domain separation & KDF determinism
    const x1 = goldenSpongeXof('numerak-golden', 64);
    const h1 = goldenSpongeHash('numerak-golden', 64);
    assert.notDeepEqual(x1, h1);
    const k1 = goldenSpongeKDF('ikm', 'salt', 'info', 48);
    const k2 = goldenSpongeKDF('ikm', 'salt', 'info', 48);
    const k3 = goldenSpongeKDF('ikm', 'salt', 'info2', 48);
    assert.deepEqual(k1, k2);
    assert.notDeepEqual(k1, k3);
  });

  it('verifies Pure-Golden AEAD (Golden-ARX-512 + Lucas-Prime L_313 MAC) roundtrip & tamper rejection', () => {
    const key = new Uint8Array(randomBytes(32));
    const nonce = new Uint8Array(randomBytes(12));
    const aad = Buffer.from('hdr:stream:1');

    for (const size of [0, 1, 23, 24, 25, 63, 64, 65, 1029]) {
      const pt = new Uint8Array(randomBytes(size));
      const { ciphertext, tag } = goldenAeadEncrypt(key, nonce, pt, aad);
      assert.equal(tag.length, 28);
      assert.equal(ciphertext.length, size);
      const dec = goldenAeadDecrypt(key, nonce, ciphertext, tag, aad);
      assert.deepEqual(dec, pt);

      if (size > 0) {
        const badCt = new Uint8Array(ciphertext);
        badCt[size >>> 1] ^= 0x01;
        assert.throws(() => goldenAeadDecrypt(key, nonce, badCt, tag, aad));
      }
      const badTag = new Uint8Array(tag);
      badTag[10] ^= 0x80;
      assert.throws(() => goldenAeadDecrypt(key, nonce, ciphertext, badTag, aad));
      assert.throws(() => goldenAeadDecrypt(key, nonce, ciphertext, tag, Buffer.from('hdr:stream:2')));
    }
  });

  it('verifies 100% Pure-Golden Bidirectional Transport Channels (one-way & mutual) across INTEGER_LADDER & MODULE_LWE', () => {
    const configs = [
      { kem: 'INTEGER_LADDER', profile: 'FAST_DEV', mutual: false },
      { kem: 'INTEGER_LADDER', profile: 'STANDARD_128', mutual: false },
      { kem: 'INTEGER_LADDER', profile: 'FAST_DEV', mutual: true },
      { kem: 'MODULE_LWE', profile: 'MLWE_768', mutual: false },
      { kem: 'MODULE_LWE', profile: 'MLWE_768', mutual: true }
    ];

    for (const cfg of configs) {
      const serverKP = generateGoldenTransportKeyPair({ kem: cfg.kem, profile: cfg.profile });
      let clientSession;
      let serverSession;

      if (!cfg.mutual) {
        const init = initiateGoldenClientHandshake(serverKP.publicKey, {
          kem: cfg.kem,
          context: `ctx-${cfg.kem}-${cfg.profile}`
        });
        const acc = acceptGoldenServerHandshake(serverKP, init.clientHello, {
          context: `ctx-${cfg.kem}-${cfg.profile}`
        });
        clientSession = init.session;
        serverSession = acc.session;
      } else {
        const clientKP = generateGoldenTransportKeyPair({ kem: cfg.kem, profile: cfg.profile });
        const init = initiateGoldenClientHandshake(serverKP.publicKey, {
          kem: cfg.kem,
          clientKeyPair: clientKP,
          context: `ctx-mutual-${cfg.kem}`
        });
        const acc = acceptGoldenServerHandshake(serverKP, init.clientHello, {
          trustedClientPublicKey: clientKP.publicKey,
          context: `ctx-mutual-${cfg.kem}`
        });
        const fin = completeGoldenClientMutualHandshake(init.pending, acc.serverHello);
        clientSession = fin.session;
        serverSession = acc.session;

        // Untrusted client key must be rejected by server
        const rogueKP = generateGoldenTransportKeyPair({ kem: cfg.kem, profile: cfg.profile });
        assert.throws(() =>
          acceptGoldenServerHandshake(serverKP, init.clientHello, {
            trustedClientPublicKey: rogueKP.publicKey,
            context: `ctx-mutual-${cfg.kem}`
          })
        );
      }

      assert.deepEqual(clientSession.sessionId, serverSession.sessionId);

      // Interleaved full-duplex bidirectional traffic
      const c2s1 = clientSession.send('Client->Server #0: Pure Golden PQ channel online', 'aad-0');
      const s2c1 = serverSession.send('Server->Client #0: Bidirectional Golden ACK', 'aad-s0');
      const c2s2 = clientSession.send('Client->Server #1: Second frame', 'aad-1');

      assert.equal(Buffer.from(serverSession.receive(c2s1, 'aad-0')).toString('utf8'), 'Client->Server #0: Pure Golden PQ channel online');
      assert.equal(Buffer.from(clientSession.receive(s2c1, 'aad-s0')).toString('utf8'), 'Server->Client #0: Bidirectional Golden ACK');

      // Replay of c2s1 MUST be rejected!
      assert.throws(() => serverSession.receive(c2s1, 'aad-0'), /replay|out-of-order/);

      // Tampered ciphertext / wrong AAD on c2s2 MUST fail WITHOUT advancing seq counter!
      const badC2s2 = new Uint8Array(c2s2);
      badC2s2[badC2s2.length - 1] ^= 0x04;
      assert.throws(() => serverSession.receive(badC2s2, 'aad-1'), /MAC mismatch/);
      assert.throws(() => serverSession.receive(c2s2, 'wrong-aad'), /MAC mismatch/);

      // Legitimate c2s2 still succeeds after failed tamper probes!
      assert.equal(Buffer.from(serverSession.receive(c2s2, 'aad-1')).toString('utf8'), 'Client->Server #1: Second frame');

      // Forward-secret synchronized rekey (Epoch 0 -> Epoch 1)
      clientSession.rekey();
      serverSession.rekey();
      const postRekeyFrame = serverSession.send('Epoch-1 post-rekey payload', 'ep1');
      assert.equal(Buffer.from(clientSession.receive(postRekeyFrame, 'ep1')).toString('utf8'), 'Epoch-1 post-rekey payload');

      // Old epoch-0 frame must be rejected in epoch 1
      assert.throws(() => clientSession.receive(s2c1, 'aad-s0'), /epoch mismatch/);
    }
  });

  it('verifies GoldenStreamCipherWebGPU bit-exact GPU==CPU parity and benchmarks CPU AEAD & WebGPU stream throughput', async () => {
    const ok = await initWebGPU();
    assert.equal(ok, true, 'WebGPU failed to initialize');

    const payloadSize = 4 * 1024 * 1024; // 4 MiB
    const payload = new Uint8Array(payloadSize);
    for (let i = 0; i < payloadSize; i++) payload[i] = (i * 131 + 17) & 0xff;
    const key = new Uint8Array(randomBytes(32));
    const nonce = new Uint8Array(randomBytes(12));
    const aad = Buffer.from('benchmark-4MiB-frame');

    // Warmup + measure CPU Golden-ARX-512 stream
    goldenArx512XorStream(key, nonce, 1, payload.subarray(0, 65536));
    const tCpuStream0 = performance.now();
    const cpuCt = goldenArx512XorStream(key, nonce, 1, payload);
    const cpuStreamMs = performance.now() - tCpuStream0;
    const cpuStreamMBs = (payloadSize / (1024 * 1024)) / (cpuStreamMs / 1000);

    // Measure CPU full Pure-Golden AEAD (Golden-ARX-512 CTR + F_{L_313} Lucas-Prime MAC)
    const tAead0 = performance.now();
    const { ciphertext: aeadCt, tag: aeadTag } = goldenAeadEncrypt(key, nonce, payload, aad);
    const aeadEncMs = performance.now() - tAead0;
    const aeadMBs = (payloadSize / (1024 * 1024)) / (aeadEncMs / 1000);
    assert.deepEqual(aeadCt, cpuCt);
    const aeadDec = goldenAeadDecrypt(key, nonce, aeadCt, aeadTag, aad);
    assert.equal(aeadDec[0], payload[0]);
    assert.equal(aeadDec[payloadSize - 1], payload[payloadSize - 1]);

    // Measure WebGPU Golden-ARX-512 stream + verify 100% bit-exact parity across all 4 MiB + odd tail test
    const gpuCipher = new GoldenStreamCipherWebGPU(runtime.device);
    // Warmup dispatch
    await gpuCipher.xorStreamGPU(key, nonce, 1, payload.subarray(0, 1024));
    const gpuRes = await gpuCipher.xorStreamGPU(key, nonce, 1, payload);
    assert.equal(gpuRes.output.length, cpuCt.length);
    for (let i = 0; i < payloadSize; i++) {
      if (gpuRes.output[i] !== cpuCt[i]) {
        assert.fail(`GPU==CPU stream mismatch at byte ${i}: gpu=${gpuRes.output[i]} cpu=${cpuCt[i]}`);
      }
    }

    // Odd non-multiple-of-64 tail check on GPU
    const oddPt = new Uint8Array(randomBytes(137));
    const oddCpu = goldenArx512XorStream(key, nonce, 99, oddPt);
    const oddGpu = await gpuCipher.xorStreamGPU(key, nonce, 99, oddPt);
    assert.deepEqual(oddGpu.output, oddCpu);
    gpuCipher.destroy();

    console.log(
      `  [Path 1 Pure-Golden 4 MiB Benchmark] CPU Golden-ARX-512 stream=${cpuStreamMBs.toFixed(1)} MB/s (${cpuStreamMs.toFixed(2)}ms) | ` +
        `CPU Full AEAD (+L_313 MAC)=${aeadMBs.toFixed(1)} MB/s (${aeadEncMs.toFixed(2)}ms) | ` +
        `WebGPU Golden-ARX-512=${gpuRes.throughputMBs.toFixed(1)} MB/s (gpu=${gpuRes.gpuMs.toFixed(2)}ms, 100% bit-exact parity)`
    );
  });

  it('verifies Optimization #2 & #3: WebGPU L=7 CIOS Montgomery Striped F_{L_313} Poly-MAC AEAD & 2-Slot Async Ping-Pong (32 MiB)', async () => {
    const ok = await initWebGPU();
    assert.equal(ok, true, 'WebGPU failed to initialize');

    const key = new Uint8Array(randomBytes(32));
    const nonce = new Uint8Array(randomBytes(12));
    const gpuAead = new GoldenAeadWebGPU(runtime.device, { numStripes: 1024 });

    // 1. 100% BIT-EXACT GPU == CPU parity across ALL edge sizes (0B, <24B, exact 24B, <W blocks, exact W blocks, >W blocks, odd tails, empty & non-empty AAD)
    const edgeSizes = [0, 1, 23, 24, 25, 63, 64, 65, 24 * 1024 - 1, 24 * 1024, 24 * 1024 + 1, 24 * 1024 + 19, 24 * 2500 + 7];
    for (const sz of edgeSizes) {
      const pt = new Uint8Array(randomBytes(sz));
      const aad = sz % 2 === 0 ? Buffer.from(`edge-aad-${sz}`) : new Uint8Array(0);
      const cpuRes = goldenAeadEncrypt(key, nonce, pt, aad);
      const gpuRes = await gpuAead.aeadEncryptGPU(key, nonce, pt, aad);

      assert.deepEqual(gpuRes.ciphertext, cpuRes.ciphertext, `GPU==CPU AEAD ciphertext mismatch at size ${sz}`);
      assert.deepEqual(gpuRes.tag, cpuRes.tag, `GPU==CPU L_313 28B MAC tag mismatch at size ${sz}`);

      const decGpu = await gpuAead.aeadDecryptGPU(key, nonce, gpuRes.ciphertext, gpuRes.tag, aad);
      assert.deepEqual(decGpu, pt, `GPU AEAD decrypt mismatch at size ${sz}`);

      if (sz > 0) {
        const badCt = new Uint8Array(gpuRes.ciphertext);
        badCt[sz >>> 1] ^= 0x01;
        await assert.rejects(() => gpuAead.aeadDecryptGPU(key, nonce, badCt, gpuRes.tag, aad), /MAC mismatch/);
      }
      const badTag = new Uint8Array(gpuRes.tag);
      badTag[13] ^= 0x40;
      await assert.rejects(() => gpuAead.aeadDecryptGPU(key, nonce, gpuRes.ciphertext, badTag, aad), /MAC mismatch/);
    }

    // 2. Single 4 MiB Full Pure-Golden AEAD GPU vs CPU benchmark
    const chunkSize = 4 * 1024 * 1024; // 4 MiB
    const buf4 = new Uint8Array(chunkSize);
    for (let i = 0; i < chunkSize; i++) buf4[i] = (i * 131 + 17) & 0xff;
    const aad4 = Buffer.from('gpu-aead-4MiB');

    const tCpu0 = performance.now();
    const cpu4 = goldenAeadEncrypt(key, nonce, buf4, aad4);
    const cpu4Ms = performance.now() - tCpu0;
    const cpu4MBs = 4 / (cpu4Ms / 1000);

    // Warmup pool on 4 MiB, then time pooled single-frame GPU AEAD
    await gpuAead.aeadEncryptGPU(key, nonce, buf4, aad4);
    const gpu4 = await gpuAead.aeadEncryptGPU(key, nonce, buf4, aad4);
    assert.deepEqual(gpu4.tag, cpu4.tag);
    assert.equal(gpu4.ciphertext[0], cpu4.ciphertext[0]);
    assert.equal(gpu4.ciphertext[chunkSize - 1], cpu4.ciphertext[chunkSize - 1]);

    // 3. 2-Slot Async Ping-Pong over 8 x 4 MiB = 32 MiB (Full Pure-Golden AEAD + Stream-Only!)
    const frames = Array.from({ length: 8 }, (_, idx) => {
      const n = new Uint8Array(12);
      n[0] = idx + 1;
      n[11] = 0xa5;
      return { nonce12: n, plaintext: buf4, aad: Buffer.from(`frame-${idx}`) };
    });

    const ppAead = await gpuAead.aeadEncryptFramesPingPongGPU(key, frames);
    // Spot-verify frame 0 and frame 7 against CPU goldenAeadDecrypt (wire-compatible!)
    const dec0 = goldenAeadDecrypt(key, frames[0].nonce12, ppAead.frames[0].ciphertext, ppAead.frames[0].tag, frames[0].aad);
    const dec7 = goldenAeadDecrypt(key, frames[7].nonce12, ppAead.frames[7].ciphertext, ppAead.frames[7].tag, frames[7].aad);
    assert.equal(dec0[0], buf4[0]);
    assert.equal(dec7[chunkSize - 1], buf4[chunkSize - 1]);

    const gpuStream = new GoldenStreamCipherWebGPU(runtime.device);
    await gpuStream.xorStreamGPU(key, nonce, 1, buf4); // warmup
    const ppStream = await gpuStream.xorChunksPingPongGPU(key, nonce, 1, frames.map((f) => f.plaintext));
    assert.equal(ppStream.outputs[0][0], cpu4.ciphertext[0]);

    gpuStream.destroy();
    gpuAead.destroy();

    console.log(
      `  [Opt #2 & #3 WebGPU Fused AEAD (ARX-512 + L=7 CIOS F_{L_313} MAC)] ` +
        `4 MiB Full AEAD: CPU=${cpu4MBs.toFixed(1)} MB/s (${cpu4Ms.toFixed(1)}ms) -> GPU=${gpu4.throughputMBs.toFixed(1)} MB/s (${gpu4.totalMs.toFixed(2)}ms, ${(gpu4.throughputMBs / cpu4MBs).toFixed(1)}x speedup!) | ` +
        `32 MiB 2-Slot Ping-Pong: Full AEAD=${ppAead.throughputMBs.toFixed(1)} MB/s (${ppAead.totalMs.toFixed(1)}ms), Stream-Only=${ppStream.throughputMBs.toFixed(1)} MB/s (${ppStream.totalMs.toFixed(1)}ms)`
    );
  });
});
