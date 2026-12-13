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

function buildGoldenLucasMacStripedL7WGSL() {
  // Opt #14 (ported from b29a75e GoldenMetaScalingEngine):
  // Fully codegen-unrolled scalar-GPR L = 7 CIOS Montgomery & carry-safe addMod7!
  // Zero runtime-indexed local `var array<u32, 7>` => 0% Metal stack/thread-local spill!
  const addLines = ['  var carry = 0u;'];
  for (let j = 0; j < 7; j++) {
    addLines.push(
      `  let s1_${j} = a[${j}u] + b[${j}u]; let c1_${j} = select(0u, 1u, s1_${j} < a[${j}u]);` +
        ` let s_${j} = s1_${j} + carry; let c2_${j} = select(0u, 1u, s_${j} < s1_${j}); carry = c1_${j} + c2_${j};`
    );
  }
  addLines.push('  var borrow = 0u;');
  for (let j = 0; j < 7; j++) {
    addLines.push(
      `  let d1_${j} = s_${j} - p[${j}u]; let b1_${j} = select(0u, 1u, s_${j} < p[${j}u]);` +
        ` let d_${j} = d1_${j} - borrow; let b2_${j} = select(0u, 1u, d1_${j} < borrow); borrow = b1_${j} + b2_${j};`
    );
  }
  // Exact carry-safe guard ported from b29a75e: handles full-width 224-bit moduli without wrap-around!
  addLines.push('  let take_diff = (carry != 0u) || (borrow == 0u);');
  addLines.push(
    `  return array<u32, 7>(${Array.from({ length: 7 }, (_, j) => `select(s_${j}, d_${j}, take_diff)`).join(', ')});`
  );

  const ciosLines = [
    '  var t0 = 0u; var t1 = 0u; var t2 = 0u; var t3 = 0u; var t4 = 0u; var t5 = 0u; var t6 = 0u;'
  ];
  for (let i = 0; i < 7; i++) {
    ciosLines.push(`  {`);
    ciosLines.push(`    let ai = a[${i}u]; var c = 0u;`);
    for (let j = 0; j < 7; j++) {
      ciosLines.push(`    { let r = mac32(ai, b[${j}u], t${j}, c); t${j} = r.x; c = r.y; }`);
    }
    ciosLines.push(`    let t7 = c;`);
    ciosLines.push(`    let m = t0 * p_inv32;`);
    ciosLines.push(`    c = mac32(m, p[0u], t0, 0u).y;`);
    for (let j = 1; j < 7; j++) {
      ciosLines.push(`    { let r = mac32(m, p[${j}u], t${j}, c); t${j - 1} = r.x; c = r.y; }`);
    }
    ciosLines.push(`    t6 = t7 + c;`);
    ciosLines.push(`  }`);
  }
  ciosLines.push('  var borrow = 0u;');
  for (let j = 0; j < 7; j++) {
    ciosLines.push(
      `  let d1_${j} = t${j} - p[${j}u]; let b1_${j} = select(0u, 1u, t${j} < p[${j}u]);` +
        ` let d_${j} = d1_${j} - borrow; let b2_${j} = select(0u, 1u, d1_${j} < borrow); borrow = b1_${j} + b2_${j};`
    );
  }
  ciosLines.push('  let take_diff = borrow == 0u;');
  ciosLines.push(
    `  return array<u32, 7>(${Array.from({ length: 7 }, (_, j) => `select(t${j}, d_${j}, take_diff)`).join(', ')});`
  );

  return /* wgsl */ `
struct MacUniforms {
  num_blocks: u32,     // floor(ct_bytes / 24) full 24-byte blocks
  num_stripes: u32,    // W parallel stripes (e.g., 1024 or 2048)
  p_inv32: u32,        // (-L_313)^-1 mod 2^32
  _pad: u32,
  p_limbs: array<vec4<u32>, 2>,  // L_313 in 7 u32 limbs [0..6]
  rw_mont: array<vec4<u32>, 2>,  // (r^W * 2^224) mod L_313 in 7 u32 limbs [0..6]
};

@group(0) @binding(0) var<uniform> uni: MacUniforms;
@group(0) @binding(1) var<storage, read> ct_words: array<u32>;
@group(0) @binding(2) var<storage, read_write> stripe_out: array<u32>;

fn mul32(a: u32, b: u32) -> vec2<u32> {
  let a0 = a & 0xffffu;
  let a1 = a >> 16u;
  let b0 = b & 0xffffu;
  let b1 = b >> 16u;
  let p00 = a0 * b0;
  let p01 = a0 * b1;
  let p10 = a1 * b0;
  let p11 = a1 * b1;
  let mid1 = (p00 >> 16u) + (p01 & 0xffffu) + (p10 & 0xffffu);
  let lo = (p00 & 0xffffu) | ((mid1 & 0xffffu) << 16u);
  let hi = p11 + (p01 >> 16u) + (p10 >> 16u) + (mid1 >> 16u);
  return vec2<u32>(lo, hi);
}

fn mac32(a: u32, b: u32, c: u32, d: u32) -> vec2<u32> {
  let p = mul32(a, b);
  let s1 = p.x + c;
  let c1 = select(0u, 1u, s1 < p.x);
  let s2 = s1 + d;
  let c2 = select(0u, 1u, s2 < s1);
  return vec2<u32>(s2, p.y + c1 + c2);
}

fn add_mod_p7(a: array<u32, 7>, b: array<u32, 7>, p: array<u32, 7>) -> array<u32, 7> {
${addLines.join('\n')}
}

// Opt #14: Zero-spill scalar-GPR unrolled L = 7 CIOS Montgomery mod 218-bit Lucas prime L_313
fn mont_mul7(a: array<u32, 7>, b: array<u32, 7>, p: array<u32, 7>, p_inv32: u32) -> array<u32, 7> {
${ciosLines.join('\n')}
}

@compute @workgroup_size(128)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
  let tid = gid.x;
  let W = uni.num_stripes;
  if (tid >= W) {
    return;
  }

  let p = array<u32, 7>(
    uni.p_limbs[0].x, uni.p_limbs[0].y, uni.p_limbs[0].z, uni.p_limbs[0].w,
    uni.p_limbs[1].x, uni.p_limbs[1].y, uni.p_limbs[1].z
  );
  let rw = array<u32, 7>(
    uni.rw_mont[0].x, uni.rw_mont[0].y, uni.rw_mont[0].z, uni.rw_mont[0].w,
    uni.rw_mont[1].x, uni.rw_mont[1].y, uni.rw_mont[1].z
  );
  let p_inv32 = uni.p_inv32;

  var acc = array<u32, 7>(0u, 0u, 0u, 0u, 0u, 0u, 0u);
  let M = uni.num_blocks;
  var k = tid;
  var first = true;

  // Standard Horner along stripe k = tid + j * W: acc = acc * r^W + B_k (mod L_313)
  while (k < M) {
    let w_off = k * 6u;
    let blk = array<u32, 7>(
      ct_words[w_off],
      ct_words[w_off + 1u],
      ct_words[w_off + 2u],
      ct_words[w_off + 3u],
      ct_words[w_off + 4u],
      ct_words[w_off + 5u],
      1u
    );
    if (first) {
      acc = blk;
      first = false;
    } else {
      acc = add_mod_p7(mont_mul7(acc, rw, p, p_inv32), blk, p);
    }
    k = k + W;
  }

  let out_base = tid * 7u;
  stripe_out[out_base] = acc[0u];
  stripe_out[out_base + 1u] = acc[1u];
  stripe_out[out_base + 2u] = acc[2u];
  stripe_out[out_base + 3u] = acc[3u];
  stripe_out[out_base + 4u] = acc[4u];
  stripe_out[out_base + 5u] = acc[5u];
  stripe_out[out_base + 6u] = acc[6u];
}
`;
}

// Precomputed L = 7 Montgomery constants for 218-bit Lucas prime L_313
const L313_LIMBS_U32 = (() => {
  const out = new Uint32Array(8);
  let v = GOLDEN_MAC_PRIME_L313;
  for (let i = 0; i < 7; i++) {
    out[i] = Number(v & 0xffffffffn) >>> 0;
    v >>= 32n;
  }
  return out;
})();

const L313_NEG_INV32 = (() => {
  const p0 = L313_LIMBS_U32[0];
  let inv = 1;
  for (let i = 0; i < 5; i++) {
    inv = Math.imul(inv, (2 - Math.imul(p0, inv)) | 0) >>> 0;
  }
  return (0 - inv) >>> 0;
})();

const L313_R_MOD_P = (1n << 224n) % GOLDEN_MAC_PRIME_L313;

function bigIntTo7LimbsU32(val, outArr, off) {
  let v = val;
  for (let i = 0; i < 7; i++) {
    outArr[off + i] = Number(v & 0xffffffffn) >>> 0;
    v >>= 32n;
  }
}

function limbs7ToBigInt(arr, off) {
  let v = 0n;
  for (let i = 6; i >= 0; i--) {
    v = (v << 32n) | BigInt(arr[off + i]);
  }
  return v;
}

/**
 * WebGPU Parallel Counter-Mode Golden-ARX-512 Stream Cipher Accelerator
 * with persistent buffer pooling and 2-slot async ping-pong streaming!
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
    this._slots = [null, null];
  }

  _ensureSlot(slotIdx, minByteLen) {
    const cap = Math.max(256, minByteLen);
    const cur = this._slots[slotIdx];
    if (cur && cur.cap >= cap) return cur;
    if (cur) {
      cur.uniBuf.destroy();
      cur.inBuf.destroy();
      cur.outBuf.destroy();
      cur.readBuf.destroy();
    }
    const dev = this.device;
    const uniBuf = dev.createBuffer({ size: 64, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    const inBuf = dev.createBuffer({ size: cap, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });
    const outBuf = dev.createBuffer({ size: cap, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC });
    const readBuf = dev.createBuffer({ size: cap, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
    const bindGroup = dev.createBindGroup({
      layout: this.pipeline.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: { buffer: uniBuf } },
        { binding: 1, resource: { buffer: inBuf } },
        { binding: 2, resource: { buffer: outBuf } }
      ]
    });
    const slot = { cap, uniBuf, inBuf, outBuf, readBuf, bindGroup };
    this._slots[slotIdx] = slot;
    return slot;
  }

  _encodeSlot(slot, key32, nonce12, initialCounter, inp) {
    const len = inp.length;
    const numWords = Math.ceil(len / 4);
    const paddedByteLen = numWords * 4;
    const numBlocks = Math.ceil(numWords / 16);

    const uniWords = new Uint32Array(16);
    uniWords[0] = numWords;
    uniWords[1] = initialCounter >>> 0;
    uniWords[2] = readU32LE(nonce12, 0);
    uniWords[3] = readU32LE(nonce12, 4);
    uniWords[4] = readU32LE(nonce12, 8);
    for (let i = 0; i < 8; i++) uniWords[8 + i] = readU32LE(key32, i * 4);

    const dev = this.device;
    dev.queue.writeBuffer(slot.uniBuf, 0, uniWords);
    if (len === paddedByteLen && (inp.byteOffset & 3) === 0) {
      dev.queue.writeBuffer(slot.inBuf, 0, inp);
    } else {
      const paddedIn = new Uint8Array(paddedByteLen);
      paddedIn.set(inp);
      dev.queue.writeBuffer(slot.inBuf, 0, paddedIn);
    }

    const enc = dev.createCommandEncoder();
    const pass = enc.beginComputePass();
    pass.setPipeline(this.pipeline);
    pass.setBindGroup(0, slot.bindGroup);
    pass.dispatchWorkgroups(Math.ceil(numBlocks / 128));
    pass.end();
    enc.copyBufferToBuffer(slot.outBuf, 0, slot.readBuf, 0, paddedByteLen);
    dev.queue.submit([enc.finish()]);
    return { len, paddedByteLen };
  }

  /**
   * Encrypts/decrypts `inputBytes` in parallel on WebGPU using Golden-ARX-512 CTR mode
   * with persistent pooled GPU buffers (zero per-call GPU allocation!).
   */
  async xorStreamGPU(key32, nonce12, initialCounter, inputBytes) {
    if (key32.length !== 32) throw new RangeError('Expected 32-byte key');
    if (nonce12.length !== 12) throw new RangeError('Expected 12-byte nonce');
    const inp = toUint8Array(inputBytes);
    const len = inp.length;
    if (len === 0) return { output: new Uint8Array(0), gpuMs: 0, totalMs: 0, throughputMBs: 0 };

    const tTotal0 = performance.now();
    const paddedByteLen = Math.ceil(len / 4) * 4;
    const slot = this._ensureSlot(0, paddedByteLen);

    const tGpu0 = performance.now();
    this._encodeSlot(slot, key32, nonce12, initialCounter, inp);
    await slot.readBuf.mapAsync(GPUMapMode.READ, 0, paddedByteLen);
    const rawOut = new Uint8Array(slot.readBuf.getMappedRange(0, paddedByteLen).slice(0, len));
    slot.readBuf.unmap();
    const gpuMs = performance.now() - tGpu0;

    const totalMs = performance.now() - tTotal0;
    return {
      output: rawOut,
      gpuMs,
      totalMs,
      throughputMBs: (len / (1024 * 1024)) / (gpuMs / 1000)
    };
  }

  /**
   * 2-Slot Async Ping-Pong Multi-Chunk Stream Encryption (overlaps GPU compute of wave w+1
   * with CPU readback & buffer copy of wave w!).
   */
  async xorChunksPingPongGPU(key32, nonce12, initialCounter, chunks) {
    if (!chunks.length) return { outputs: [], totalMs: 0, throughputMBs: 0 };
    let maxBytes = 0;
    let totalBytes = 0;
    const normChunks = chunks.map((c) => {
      const u = toUint8Array(c);
      maxBytes = Math.max(maxBytes, Math.ceil(u.length / 4) * 4);
      totalBytes += u.length;
      return u;
    });
    this._ensureSlot(0, maxBytes);
    this._ensureSlot(1, maxBytes);

    const t0 = performance.now();
    const outputs = new Array(normChunks.length);
    let ctr = initialCounter >>> 0;
    let inflight = null;

    for (let i = 0; i < normChunks.length; i++) {
      const sIdx = i & 1;
      const slot = this._slots[sIdx];
      const inp = normChunks[i];
      const meta = this._encodeSlot(slot, key32, nonce12, ctr, inp);
      ctr = (ctr + Math.ceil(inp.length / 64)) >>> 0;

      if (inflight) {
        await inflight.slot.readBuf.mapAsync(GPUMapMode.READ, 0, inflight.paddedByteLen);
        outputs[inflight.idx] = new Uint8Array(
          inflight.slot.readBuf.getMappedRange(0, inflight.paddedByteLen).slice(0, inflight.len)
        );
        inflight.slot.readBuf.unmap();
      }
      inflight = { idx: i, slot, ...meta };
    }
    if (inflight) {
      await inflight.slot.readBuf.mapAsync(GPUMapMode.READ, 0, inflight.paddedByteLen);
      outputs[inflight.idx] = new Uint8Array(
        inflight.slot.readBuf.getMappedRange(0, inflight.paddedByteLen).slice(0, inflight.len)
      );
      inflight.slot.readBuf.unmap();
    }

    const totalMs = performance.now() - t0;
    return {
      outputs,
      totalMs,
      throughputMBs: (totalBytes / (1024 * 1024)) / (totalMs / 1000)
    };
  }

  destroy() {
    for (let i = 0; i < this._slots.length; i++) {
      const s = this._slots[i];
      if (s) {
        s.uniBuf.destroy();
        s.inBuf.destroy();
        s.outBuf.destroy();
        s.readBuf.destroy();
        this._slots[i] = null;
      }
    }
  }
}

/**
 * WebGPU Fused Pure-Golden AEAD Accelerator (`Golden-ARX-512` CTR + `L = 7` CIOS Montgomery
 * 1024-Way Striped Horner Poly-MAC over the 218-bit Lucas prime field F_{L_313}).
 *
 * Produces 100% BIT-EXACT wire-compatible `(ciphertext, 28-byte tag)` matching CPU
 * `goldenAeadEncrypt` / `goldenAeadDecrypt`, executing BOTH bulk encryption and authentication
 * inside ONE single Metal command encoder over persistent 2-slot ping-pong pooled buffers!
 */
export class GoldenAeadWebGPU {
  constructor(device, { numStripes = 1024 } = {}) {
    if (!device) throw new TypeError('GoldenAeadWebGPU requires a WebGPU GPUDevice');
    this.device = device;
    this.numStripes = numStripes;

    this.streamPipeline = device.createComputePipeline({
      label: 'GoldenAeadArx512Pipeline',
      layout: 'auto',
      compute: {
        module: device.createShaderModule({ label: 'GoldenAeadArx512', code: buildGoldenArx512StreamWGSL() }),
        entryPoint: 'main'
      }
    });
    this.macPipeline = device.createComputePipeline({
      label: 'GoldenAeadLucasMacL7Pipeline',
      layout: 'auto',
      compute: {
        module: device.createShaderModule({ label: 'GoldenAeadLucasMacL7', code: buildGoldenLucasMacStripedL7WGSL() }),
        entryPoint: 'main'
      }
    });
    this._slots = [null, null];
  }

  _ensureSlot(slotIdx, minByteLen) {
    const cap = Math.max(256, minByteLen);
    const cur = this._slots[slotIdx];
    if (cur && cur.cap >= cap) return cur;
    if (cur) {
      for (const b of [
        cur.streamUniBuf, cur.macUniBuf, cur.inBuf, cur.outBuf,
        cur.readCtBuf, cur.macOutBuf, cur.readMacBuf
      ]) b.destroy();
    }
    const dev = this.device;
    const macBytes = this.numStripes * 7 * 4;
    const streamUniBuf = dev.createBuffer({ size: 64, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    const macUniBuf = dev.createBuffer({ size: 80, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    const inBuf = dev.createBuffer({ size: cap, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });
    const outBuf = dev.createBuffer({ size: cap, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC });
    const readCtBuf = dev.createBuffer({ size: cap, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
    const macOutBuf = dev.createBuffer({ size: macBytes, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC });
    const readMacBuf = dev.createBuffer({ size: macBytes, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });

    const streamBG = dev.createBindGroup({
      layout: this.streamPipeline.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: { buffer: streamUniBuf } },
        { binding: 1, resource: { buffer: inBuf } },
        { binding: 2, resource: { buffer: outBuf } }
      ]
    });
    const macEncBG = dev.createBindGroup({
      layout: this.macPipeline.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: { buffer: macUniBuf } },
        { binding: 1, resource: { buffer: outBuf } }, // Encrypt: MAC reads ciphertext from outBuf in VRAM!
        { binding: 2, resource: { buffer: macOutBuf } }
      ]
    });
    const macDecBG = dev.createBindGroup({
      layout: this.macPipeline.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: { buffer: macUniBuf } },
        { binding: 1, resource: { buffer: inBuf } }, // Decrypt: MAC reads ciphertext from inBuf in VRAM!
        { binding: 2, resource: { buffer: macOutBuf } }
      ]
    });

    const slot = {
      cap, macBytes,
      streamUniBuf, macUniBuf, inBuf, outBuf, readCtBuf, macOutBuf, readMacBuf,
      streamBG, macEncBG, macDecBG
    };
    this._slots[slotIdx] = slot;
    return slot;
  }

  _prepMacState(key32, nonce12, aadB, ctLen) {
    const otk64 = goldenArx512Block(key32, nonce12, 0);
    const r = (bytesLEToBigIntRange(otk64, 0, 28) % (GOLDEN_MAC_PRIME_L313 - 1n)) + 1n;
    const s = bytesLEToBigIntRange(otk64, 28, 28) % GOLDEN_MAC_PRIME_L313;
    const accAad = feedMacChunks(GOLDEN_MAC_PHI_MOD_L313, r, aadB);
    const numBlocks = Math.floor(ctLen / 24);
    const W = this.numStripes;
    const rW = modPowBig(r, BigInt(W), GOLDEN_MAC_PRIME_L313);
    const rWMont = (rW * L313_R_MOD_P) % GOLDEN_MAC_PRIME_L313;
    return { r, s, accAad, numBlocks, W, rWMont };
  }

  _foldStripesToTag(macState, stripeWords, ctBytes, aadLen) {
    const { r, s, accAad, numBlocks, W } = macState;
    const P = GOLDEN_MAC_PRIME_L313;
    const ctLen = ctBytes.length;

    let acc;
    if (numBlocks === 0) {
      acc = accAad;
    } else {
      const rem = numBlocks % W;
      let fold = 0n;
      for (let t = rem; t < W; t++) {
        const st = limbs7ToBigInt(stripeWords, t * 7);
        fold = (fold * r + st) % P;
      }
      for (let t = 0; t < rem; t++) {
        const st = limbs7ToBigInt(stripeWords, t * 7);
        fold = (fold * r + st) % P;
      }
      fold = (fold * r) % P;
      const rM = modPowBig(r, BigInt(numBlocks), P);
      acc = (accAad * rM + fold) % P;
    }

    // Feed trailing < 24 bytes (at most 1 block!)
    const fullEnd = numBlocks * 24;
    const tailLen = ctLen - fullEnd;
    if (tailLen > 0) {
      const tail = bytesLEToBigIntRange(ctBytes, fullEnd, tailLen) | (1n << BigInt(tailLen * 8));
      acc = ((acc + tail) * r) % P;
    }

    // Canonical final length + domain block
    const lenBlk =
      BigInt(aadLen) |
      (BigInt(ctLen) << 64n) |
      (0x474c444d41433101n << 128n) |
      (1n << 192n);
    acc = ((acc + lenBlk) * r) % P;
    const tagVal = (acc + s) % P;
    return bigIntToFixedBytesLE(tagVal, GOLDEN_MAC_TAG_BYTES);
  }

  _submitAeadSlot(slot, key32, nonce12, dataBytes, aadB, isDecrypt) {
    const len = dataBytes.length;
    const numWords = Math.ceil(len / 4);
    const paddedByteLen = Math.max(4, numWords * 4);
    const numBlocksArx = Math.ceil(numWords / 16);
    const macState = this._prepMacState(key32, nonce12, aadB, len);

    const streamUni = new Uint32Array(16);
    streamUni[0] = numWords;
    streamUni[1] = 1; // AEAD encryption starts at counter 1 (counter 0 is OTK)
    streamUni[2] = readU32LE(nonce12, 0);
    streamUni[3] = readU32LE(nonce12, 4);
    streamUni[4] = readU32LE(nonce12, 8);
    for (let i = 0; i < 8; i++) streamUni[8 + i] = readU32LE(key32, i * 4);

    const macUni = new Uint32Array(20);
    macUni[0] = macState.numBlocks;
    macUni[1] = macState.W;
    macUni[2] = L313_NEG_INV32;
    macUni[3] = 0;
    for (let i = 0; i < 7; i++) macUni[4 + i] = L313_LIMBS_U32[i];
    bigIntTo7LimbsU32(macState.rWMont, macUni, 12);

    const dev = this.device;
    dev.queue.writeBuffer(slot.streamUniBuf, 0, streamUni);
    dev.queue.writeBuffer(slot.macUniBuf, 0, macUni);
    if (len === paddedByteLen && (dataBytes.byteOffset & 3) === 0) {
      dev.queue.writeBuffer(slot.inBuf, 0, dataBytes);
    } else {
      const padded = new Uint8Array(paddedByteLen);
      padded.set(dataBytes);
      dev.queue.writeBuffer(slot.inBuf, 0, padded);
    }

    const enc = dev.createCommandEncoder();
    const pass = enc.beginComputePass();
    // Pass 1: Golden-ARX-512 CTR Stream
    pass.setPipeline(this.streamPipeline);
    pass.setBindGroup(0, slot.streamBG);
    pass.dispatchWorkgroups(Math.max(1, Math.ceil(numBlocksArx / 128)));
    // Pass 2: L=7 CIOS Montgomery Striped F_{L_313} Poly-MAC directly over VRAM ciphertext!
    if (macState.numBlocks > 0) {
      pass.setPipeline(this.macPipeline);
      pass.setBindGroup(0, isDecrypt ? slot.macDecBG : slot.macEncBG);
      pass.dispatchWorkgroups(Math.ceil(macState.W / 128));
    }
    pass.end();

    enc.copyBufferToBuffer(slot.outBuf, 0, slot.readCtBuf, 0, paddedByteLen);
    if (macState.numBlocks > 0) {
      enc.copyBufferToBuffer(slot.macOutBuf, 0, slot.readMacBuf, 0, slot.macBytes);
    }
    dev.queue.submit([enc.finish()]);
    return { len, paddedByteLen, macState, aadLen: aadB.length };
  }

  /**
   * Fused Pure-Golden AEAD Encryption on WebGPU (`Golden-ARX-512` CTR + `L = 7` CIOS Montgomery
   * Striped F_{L_313} Poly-MAC in ONE single Metal submit). 100% bit-exact with `goldenAeadEncrypt`!
   */
  async aeadEncryptGPU(key32, nonce12, plaintext, aad = new Uint8Array(0)) {
    const pt = toUint8Array(plaintext);
    const aadB = toUint8Array(aad);
    if (pt.length === 0) {
      const { ciphertext, tag } = goldenAeadEncrypt(key32, nonce12, pt, aadB);
      return { ciphertext, tag, gpuMs: 0, totalMs: 0, throughputMBs: 0 };
    }
    const tTotal0 = performance.now();
    const paddedByteLen = Math.ceil(pt.length / 4) * 4;
    const slot = this._ensureSlot(0, paddedByteLen);

    const tGpu0 = performance.now();
    const meta = this._submitAeadSlot(slot, key32, nonce12, pt, aadB, false);
    const maps = [slot.readCtBuf.mapAsync(GPUMapMode.READ, 0, paddedByteLen)];
    if (meta.macState.numBlocks > 0) maps.push(slot.readMacBuf.mapAsync(GPUMapMode.READ, 0, slot.macBytes));
    await Promise.all(maps);

    const ciphertext = new Uint8Array(slot.readCtBuf.getMappedRange(0, paddedByteLen).slice(0, pt.length));
    slot.readCtBuf.unmap();
    let stripeWords = null;
    if (meta.macState.numBlocks > 0) {
      stripeWords = new Uint32Array(slot.readMacBuf.getMappedRange(0, slot.macBytes).slice(0));
      slot.readMacBuf.unmap();
    }
    const gpuMs = performance.now() - tGpu0;

    const tag = this._foldStripesToTag(meta.macState, stripeWords, ciphertext, aadB.length);
    const totalMs = performance.now() - tTotal0;
    return {
      ciphertext,
      tag,
      gpuMs,
      totalMs,
      throughputMBs: (pt.length / (1024 * 1024)) / (totalMs / 1000)
    };
  }

  /**
   * Fused Pure-Golden AEAD Decryption on WebGPU with strict constant-time tag check
   * BEFORE releasing plaintext (zeroes buffer & throws on any MAC mismatch!).
   */
  async aeadDecryptGPU(key32, nonce12, ciphertext, tag, aad = new Uint8Array(0)) {
    const ct = toUint8Array(ciphertext);
    const tagB = toUint8Array(tag);
    const aadB = toUint8Array(aad);
    if (tagB.length !== GOLDEN_MAC_TAG_BYTES) {
      throw new Error('Golden AEAD authentication failed: invalid tag length');
    }
    if (ct.length === 0) return goldenAeadDecrypt(key32, nonce12, ct, tagB, aadB);

    const paddedByteLen = Math.ceil(ct.length / 4) * 4;
    const slot = this._ensureSlot(0, paddedByteLen);
    const meta = this._submitAeadSlot(slot, key32, nonce12, ct, aadB, true);

    const maps = [slot.readCtBuf.mapAsync(GPUMapMode.READ, 0, paddedByteLen)];
    if (meta.macState.numBlocks > 0) maps.push(slot.readMacBuf.mapAsync(GPUMapMode.READ, 0, slot.macBytes));
    await Promise.all(maps);

    const ptCandidate = new Uint8Array(slot.readCtBuf.getMappedRange(0, paddedByteLen).slice(0, ct.length));
    slot.readCtBuf.unmap();
    let stripeWords = null;
    if (meta.macState.numBlocks > 0) {
      stripeWords = new Uint32Array(slot.readMacBuf.getMappedRange(0, slot.macBytes).slice(0));
      slot.readMacBuf.unmap();
    }

    const expectedTag = this._foldStripesToTag(meta.macState, stripeWords, ct, aadB.length);
    if (!ctEqualBytes(expectedTag, tagB)) {
      ptCandidate.fill(0);
      throw new Error('Golden AEAD authentication failed: MAC mismatch');
    }
    return ptCandidate;
  }

  /**
   * 2-Slot Async Ping-Pong Full Pure-Golden AEAD Pipeline: overlaps GPU wave w+1
   * (Golden-ARX-512 + L=7 Striped Lucas MAC) with CPU readback & 1024-stripe fold of wave w!
   */
  async aeadEncryptFramesPingPongGPU(key32, frames) {
    if (!frames.length) return { frames: [], totalMs: 0, throughputMBs: 0 };
    let maxBytes = 0;
    let totalBytes = 0;
    const norm = frames.map((f) => {
      const pt = toUint8Array(f.plaintext);
      const aad = toUint8Array(f.aad || new Uint8Array(0));
      maxBytes = Math.max(maxBytes, Math.ceil(pt.length / 4) * 4);
      totalBytes += pt.length;
      return { nonce12: f.nonce12, pt, aad };
    });
    this._ensureSlot(0, maxBytes);
    this._ensureSlot(1, maxBytes);

    const t0 = performance.now();
    const out = new Array(norm.length);
    let inflight = null;

    const finishInflight = async (inf) => {
      const maps = [inf.slot.readCtBuf.mapAsync(GPUMapMode.READ, 0, inf.paddedByteLen)];
      if (inf.macState.numBlocks > 0) maps.push(inf.slot.readMacBuf.mapAsync(GPUMapMode.READ, 0, inf.slot.macBytes));
      await Promise.all(maps);
      const ciphertext = new Uint8Array(inf.slot.readCtBuf.getMappedRange(0, inf.paddedByteLen).slice(0, inf.len));
      inf.slot.readCtBuf.unmap();
      let stripeWords = null;
      if (inf.macState.numBlocks > 0) {
        stripeWords = new Uint32Array(inf.slot.readMacBuf.getMappedRange(0, inf.slot.macBytes).slice(0));
        inf.slot.readMacBuf.unmap();
      }
      const tag = this._foldStripesToTag(inf.macState, stripeWords, ciphertext, inf.aadLen);
      out[inf.idx] = { ciphertext, tag };
    };

    for (let i = 0; i < norm.length; i++) {
      const slot = this._slots[i & 1];
      const f = norm[i];
      const meta = this._submitAeadSlot(slot, key32, f.nonce12, f.pt, f.aad, false);
      if (inflight) await finishInflight(inflight);
      inflight = { idx: i, slot, ...meta };
    }
    if (inflight) await finishInflight(inflight);

    const totalMs = performance.now() - t0;
    return {
      frames: out,
      totalMs,
      throughputMBs: (totalBytes / (1024 * 1024)) / (totalMs / 1000)
    };
  }

  destroy() {
    for (let i = 0; i < this._slots.length; i++) {
      const s = this._slots[i];
      if (s) {
        for (const b of [
          s.streamUniBuf, s.macUniBuf, s.inBuf, s.outBuf,
          s.readCtBuf, s.macOutBuf, s.readMacBuf
        ]) b.destroy();
        this._slots[i] = null;
      }
    }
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
