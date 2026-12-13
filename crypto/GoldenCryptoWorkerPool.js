const _os = globalThis.process?.getBuiltinModule?.('node:os') ?? null;
const _Worker = globalThis.process?.getBuiltinModule?.('node:worker_threads')?.Worker ?? null;
const performance = globalThis.performance ?? { now: () => Date.now() };

/**
 * GoldenCryptoWorkerPool — Persistent Multi-Core `worker_threads` + `SharedArrayBuffer` Pool
 * for Pure-Golden Cryptography (modeled on `math/GoldenHarmonicVerifyWorker.js`).
 *
 * Accelerates CPU-bound cryptographic stages across all physical CPU cores with zero-copy
 * `SharedArrayBuffer` key sharing and transferable output buffers, and transparently degrades
 * to in-process execution on browser/Edge hosts without `node:worker_threads`:
 *  - `verifyKemFoBatch`: parallel IND-CCA2 FO re-encryption for `GoldenIntegerLadderKEMWebGPU`
 *  - `generateHe128KeyRows`: parallel 128-bit+ PQ RLK / RLK-RNS6 / Galois Key generation
 *  - `aeadEncryptFramesParallel`: parallel multi-core CPU Pure-Golden AEAD for no-GPU servers
 */
export class GoldenCryptoWorkerPool {
  constructor({ numWorkers = null } = {}) {
    const hwThreads = _os
      ? (typeof _os.availableParallelism === 'function' ? _os.availableParallelism() : _os.cpus().length)
      : (globalThis.navigator?.hardwareConcurrency || 1);
    this._hasNodeWorkers = Boolean(_Worker);
    this.numWorkers = this._hasNodeWorkers
      ? Math.max(1, numWorkers ?? Math.min(8, Math.max(2, hwThreads)))
      : 1;
    this._workerUrl = new URL('./GoldenCryptoWorker.js', import.meta.url);
    this._workers = [];
    this._pending = new Map();
    this._nextJobId = 1;
    this._rrCursor = 0;
    this._destroyed = false;

    if (this._hasNodeWorkers) {
      for (let i = 0; i < this.numWorkers; i++) {
        const w = new _Worker(this._workerUrl);
        w.on('message', (msg) => {
          const entry = this._pending.get(msg.jobId);
          if (!entry) return;
          this._pending.delete(msg.jobId);
          if (msg.type === 'ok') entry.resolve(msg);
          else entry.reject(new Error(msg.error || 'GoldenCryptoWorker error'));
        });
        w.on('error', (err) => {
          for (const [id, entry] of this._pending.entries()) {
            if (entry.workerIdx === i) {
              this._pending.delete(id);
              entry.reject(err);
            }
          }
        });
        this._workers.push(w);
      }
    }
  }

  _nextWorkerIdx() {
    const idx = this._rrCursor;
    this._rrCursor = (this._rrCursor + 1) % this.numWorkers;
    return idx;
  }

  async _execInProcessFallback(payload) {
    if (payload.type === 'kem_fo_verify_slice') {
      const [{ foVerifyBatchSlice }, { goldenSpongeXof }] = await Promise.all([
        import('./GoldenIntegerLadderKEM.js'),
        import('./GoldenRandom.js')
      ]);
      const xof = payload.xofKind === 'golden' ? goldenSpongeXof : undefined;
      const sharedSecrets = foVerifyBatchSlice(
        payload.profileName,
        payload.publicKey,
        payload.zBytes,
        payload.mPrimes,
        payload.ctBytesList,
        xof
      );
      const flat = new Uint8Array(sharedSecrets.length * 32);
      for (let i = 0; i < sharedSecrets.length; i++) flat.set(sharedSecrets[i], i * 32);
      return { type: 'ok', flat };
    }
    if (payload.type === 'he128_keygen_rows') {
      const { he128EncryptKeygenRowCPU } = await import('./GoldenHE128.js');
      const { kind, N, sHatSAB, targetLimbsSAB, digitIndices } = payload;
      const sHatFlat = new Uint32Array(sHatSAB);
      const targetFlat = new Uint32Array(targetLimbsSAB);
      const sHat = [sHatFlat.subarray(0, N), sHatFlat.subarray(N, 2 * N), sHatFlat.subarray(2 * N, 3 * N)];
      const targetLimbs = [targetFlat.subarray(0, N), targetFlat.subarray(N, 2 * N), targetFlat.subarray(2 * N, 3 * N)];
      const outA = new Uint32Array(digitIndices.length * 3 * N);
      const outB = new Uint32Array(digitIndices.length * 3 * N);
      for (let r = 0; r < digitIndices.length; r++) {
        const row = he128EncryptKeygenRowCPU(kind, N, sHat, targetLimbs, digitIndices[r]);
        for (let l = 0; l < 3; l++) {
          outA.set(row.aHat[l], (r * 3 + l) * N);
          outB.set(row.bHat[l], (r * 3 + l) * N);
        }
      }
      return { type: 'ok', digitIndices, outA, outB };
    }
    if (payload.type === 'bsk_rgsw_slice') {
      const { heRgswEncryptBitNTT, computeBalancedGadgetDigits } = await import('./GoldenHomomorphicArithmetic.js');
      const { N, sHatSAB, gadgetBits, indices, bits } = payload;
      const skBrView = { N, sHat: new Uint32Array(sHatSAB) };
      const digits = computeBalancedGadgetDigits(gadgetBits);
      const outFlat = new Uint32Array(indices.length * digits * 4 * N);
      for (let k = 0; k < indices.length; k++) {
        const rg = heRgswEncryptBitNTT(skBrView, bits[k], gadgetBits);
        for (let l = 0; l < digits; l++) {
          const base = (k * digits + l) * 4 * N;
          outFlat.set(rg.rowAHatA[l], base);
          outFlat.set(rg.rowAHatB[l], base + N);
          outFlat.set(rg.rowBHatA[l], base + 2 * N);
          outFlat.set(rg.rowBHatB[l], base + 3 * N);
        }
      }
      return { type: 'ok', indices, digits, outFlat };
    }
    if (payload.type === 'aead_encrypt_slice') {
      const { goldenAeadEncrypt } = await import('./GoldenRandom.js');
      const { key32, ptSAB, frames } = payload;
      const sharedPt = ptSAB ? new Uint8Array(ptSAB) : null;
      const results = frames.map((f) => {
        const pt = sharedPt ? sharedPt.subarray(f.ptOff, f.ptOff + f.ptLen) : f.plaintext;
        const { ciphertext, tag } = goldenAeadEncrypt(key32, f.nonce12, pt, f.aad);
        return { idx: f.idx, ciphertext, tag };
      });
      return { type: 'ok', results };
    }
    throw new Error(`Unknown job type: ${payload.type}`);
  }

  _dispatch(workerIdx, payload, transferList = []) {
    if (this._destroyed) throw new Error('GoldenCryptoWorkerPool has been destroyed');
    if (!this._hasNodeWorkers) {
      return this._execInProcessFallback(payload);
    }
    const jobId = this._nextJobId++;
    return new Promise((resolve, reject) => {
      this._pending.set(jobId, { resolve, reject, workerIdx });
      this._workers[workerIdx].postMessage({ ...payload, jobId }, transferList);
    });
  }

  /**
   * Parallel IND-CCA2 Fujisaki-Okamoto deterministic re-encryption verification across all workers.
   */
  async verifyKemFoBatch(profileName, publicKey, zBytes, mPrimes, ctBytesList, xofKind = 'shake256') {
    const B = mPrimes.length;
    const W = Math.min(this.numWorkers, B);
    const pkWire = {
      rho: publicKey.rho,
      hBytes: publicKey.hBytes,
      pkHash: publicKey.pkHash
    };

    const jobs = [];
    const sliceRanges = [];
    const baseChunk = Math.floor(B / W);
    const extra = B % W;
    let cursor = 0;
    for (let w = 0; w < W; w++) {
      const len = baseChunk + (w < extra ? 1 : 0);
      const start = cursor;
      const end = start + len;
      cursor = end;
      sliceRanges.push([start, end]);
      jobs.push(
        this._dispatch(this._nextWorkerIdx(), {
          type: 'kem_fo_verify_slice',
          profileName,
          publicKey: pkWire,
          zBytes,
          mPrimes: mPrimes.slice(start, end),
          ctBytesList: ctBytesList.slice(start, end),
          xofKind
        })
      );
    }

    const responses = await Promise.all(jobs);
    const sharedSecrets = new Array(B);
    for (let w = 0; w < W; w++) {
      const [start, end] = sliceRanges[w];
      const flat = responses[w].flat;
      for (let i = 0; i < end - start; i++) {
        sharedSecrets[start + i] = flat.slice(i * 32, (i + 1) * 32);
      }
    }
    return sharedSecrets;
  }

  /**
   * Parallel 128-bit+ PQ HE key-switching gadget row generation using zero-copy `SharedArrayBuffer`
   * key state (`sHat` and `targetLimbs`).
   */
  async generateHe128KeyRows(kind, N, sHat, targetLimbs, numDigits) {
    const sHatSAB = new SharedArrayBuffer(3 * N * 4);
    const targetLimbsSAB = new SharedArrayBuffer(3 * N * 4);
    const sHatView = new Uint32Array(sHatSAB);
    const targetView = new Uint32Array(targetLimbsSAB);
    for (let l = 0; l < 3; l++) {
      sHatView.set(sHat[l], l * N);
      targetView.set(targetLimbs[l], l * N);
    }

    const W = Math.min(this.numWorkers, numDigits);
    const buckets = Array.from({ length: W }, () => []);
    for (let d = 0; d < numDigits; d++) buckets[d % W].push(d);

    const jobs = buckets.map((digitIndices) =>
      this._dispatch(this._nextWorkerIdx(), {
        type: 'he128_keygen_rows',
        kind,
        N,
        sHatSAB,
        targetLimbsSAB,
        digitIndices
      })
    );

    const responses = await Promise.all(jobs);
    const aHatRows = Array.from({ length: numDigits }, () => new Array(3));
    const bHatRows = Array.from({ length: numDigits }, () => new Array(3));
    for (const resp of responses) {
      const { digitIndices, outA, outB } = resp;
      for (let r = 0; r < digitIndices.length; r++) {
        const d = digitIndices[r];
        for (let l = 0; l < 3; l++) {
          const off = (r * 3 + l) * N;
          aHatRows[d][l] = outA.slice(off, off + N);
          bHatRows[d][l] = outB.slice(off, off + N);
        }
      }
    }
    return { aHatRows, bHatRows };
  }

  /**
   * Parallel multi-core TFHE Bootstrapping Key (RGSW) generation using zero-copy `SharedArrayBuffer`
   * for `sHatBr` and contiguous transferable RGSW output slices.
   */
  async generateBootstrappingRgswRows(sHatBr, sLwe, gadgetBits = 2) {
    const N = sHatBr.length;
    const nLwe = sLwe.length;
    const sHatSAB = new SharedArrayBuffer(N * 4);
    new Uint32Array(sHatSAB).set(sHatBr);

    const W = Math.min(this.numWorkers, nLwe);
    const idxBuckets = Array.from({ length: W }, () => []);
    const bitBuckets = Array.from({ length: W }, () => []);
    for (let i = 0; i < nLwe; i++) {
      const b = i % W;
      idxBuckets[b].push(i);
      bitBuckets[b].push(sLwe[i] ? 1 : 0);
    }

    const jobs = idxBuckets.map((indices, b) =>
      this._dispatch(this._nextWorkerIdx(), {
        type: 'bsk_rgsw_slice',
        N,
        sHatSAB,
        gadgetBits,
        indices,
        bits: bitBuckets[b]
      })
    );

    const responses = await Promise.all(jobs);
    const bskRgsw = new Array(nLwe);
    for (const resp of responses) {
      const { indices, digits, outFlat } = resp;
      for (let k = 0; k < indices.length; k++) {
        const idx = indices[k];
        const rowAHatA = new Array(digits);
        const rowAHatB = new Array(digits);
        const rowBHatA = new Array(digits);
        const rowBHatB = new Array(digits);
        for (let l = 0; l < digits; l++) {
          const base = (k * digits + l) * 4 * N;
          rowAHatA[l] = outFlat.slice(base, base + N);
          rowAHatB[l] = outFlat.slice(base + N, base + 2 * N);
          rowBHatA[l] = outFlat.slice(base + 2 * N, base + 3 * N);
          rowBHatB[l] = outFlat.slice(base + 3 * N, base + 4 * N);
        }
        bskRgsw[idx] = { rowAHatA, rowAHatB, rowBHatA, rowBHatB, N, gadgetBits, digits };
      }
    }
    return bskRgsw;
  }

  /**
   * Parallel multi-core CPU Pure-Golden AEAD encryption across `frames`
   * (`[{ nonce12, plaintext, aad }]`) using zero-copy `SharedArrayBuffer` input packing.
   */
  async aeadEncryptFramesParallel(key32, frames) {
    const total = frames.length;
    if (total === 0) return { frames: [], totalMs: 0, throughputMBs: 0 };
    const t0 = performance.now();
    const W = Math.min(this.numWorkers, total);
    let totalBytes = 0;
    for (let i = 0; i < total; i++) totalBytes += frames[i].plaintext.length;

    const ptSAB = new SharedArrayBuffer(Math.max(1, totalBytes));
    const ptShared = new Uint8Array(ptSAB);
    const buckets = Array.from({ length: W }, () => []);
    let off = 0;
    for (let i = 0; i < total; i++) {
      const f = frames[i];
      ptShared.set(f.plaintext, off);
      buckets[i % W].push({
        idx: i,
        nonce12: f.nonce12,
        ptOff: off,
        ptLen: f.plaintext.length,
        aad: f.aad || new Uint8Array(0)
      });
      off += f.plaintext.length;
    }

    const jobs = buckets.map((slice) =>
      this._dispatch(this._nextWorkerIdx(), { type: 'aead_encrypt_slice', key32, ptSAB, frames: slice })
    );
    const responses = await Promise.all(jobs);
    const out = new Array(total);
    for (const resp of responses) {
      for (const item of resp.results) {
        out[item.idx] = { ciphertext: item.ciphertext, tag: item.tag };
      }
    }
    const totalMs = performance.now() - t0;
    return {
      frames: out,
      totalMs,
      throughputMBs: (totalBytes / (1024 * 1024)) / (totalMs / 1000)
    };
  }

  async destroy() {
    if (this._destroyed) return;
    this._destroyed = true;
    await Promise.all(this._workers.map((w) => w.terminate()));
    this._workers = [];
    this._pending.clear();
  }
}
