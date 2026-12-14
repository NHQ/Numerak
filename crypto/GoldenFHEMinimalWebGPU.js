/**
 * GoldenFHEMinimalWebGPU.js — Bare-Minimal Pure-`u32` WebGPU Accelerator for `GoldenFHEMinimal`
 *
 * Zero floats in WGSL; 100% 0-ULP bit-exact parity with `GoldenFHEMinimal.js`:
 *  - Workgroup L1-SRAM `N = 256` 8-stage Negacyclic Forward & Inverse NTT (`128` threads/wg)
 *    across all 5 30-bit Golden-split Proth primes (`MIN_FHE_PRIMES`).
 *  - Fused GPU BFV 5-prime NTT Tensor (`(b1+a1*s)(b2+a2*s)`) + GPU Depth-0 `add`/`sub`
 *    producing bit-identical `u32` limb arrays matching `minFheNttForward`, `minFheAdd`,
 *    `minFheSub`, `minFheMul`, and `minFheEvalPoly2`.
 */

import {
  MIN_FHE_N,
  MIN_FHE_PRIMES,
  MIN_FHE_NTT_TABLES,
  minFheMulPlainInt,
  minFheAddPlain,
  minFhePackTensorInputs5,
  minFheFinishTensorAndRelinFrom5
} from './GoldenFHEMinimal.js';

const MIN_FHE_WGSL = /* wgsl */ `
struct Uni {
  num_polys: u32,
  num_primes: u32,
  mode: u32,        // 0 = fwd NTT, 1 = inv NTT, 2 = 5-prime BFV tensor in NTT space, 3 = poly2 add/sub
  sub_flag: u32,
};

@group(0) @binding(0) var<uniform> uni: Uni;
@group(0) @binding(1) var<storage, read> primes_meta: array<u32>; // [0..4]=p, [5..9]=nInv
@group(0) @binding(2) var<storage, read> fwd_twiddles: array<u32>; // 5 * 256
@group(0) @binding(3) var<storage, read> inv_twiddles: array<u32>; // 5 * 256
@group(0) @binding(4) var<storage, read> buf_a: array<u32>;
@group(0) @binding(5) var<storage, read> buf_b: array<u32>;
@group(0) @binding(6) var<storage, read_write> buf_out: array<u32>;

var<workgroup> wg_poly: array<u32, 256>;

fn mul32_u64(a: u32, b: u32) -> vec2<u32> {
  let a0 = a & 0xFFFFu;
  let a1 = a >> 16u;
  let b0 = b & 0xFFFFu;
  let b1 = b >> 16u;
  let p00 = a0 * b0;
  let p01 = a0 * b1;
  let p10 = a1 * b0;
  let p11 = a1 * b1;
  let mid = (p00 >> 16u) + (p01 & 0xFFFFu) + (p10 & 0xFFFFu);
  let lo = (p00 & 0xFFFFu) | ((mid & 0xFFFFu) << 16u);
  let hi = p11 + (p01 >> 16u) + (p10 >> 16u) + (mid >> 16u);
  return vec2<u32>(lo, hi);
}

// Exact (a * b) mod p for 30-bit prime p using exact 64-bit binary reduction (0 floats)
fn mul_mod_p30(a: u32, b: u32, p: u32) -> u32 {
  let prod = mul32_u64(a, b);
  var rem: u32 = 0u;
  // Reduce high 32 bits then low 32 bits cleanly in 2^16 chunks? Better: 8-bit / 4-step or 32+32 bit shift-reduce:
  // Since a < 2^30 and b < 2^30, prod < 2^60 -> hi < 2^28 < p!
  var acc: u32 = prod.y % p;
  for (var s: u32 = 0u; s < 32u; s = s + 1u) {
    let bit = (prod.x >> (31u - s)) & 1u;
    let dbl = (acc << 1u) | bit;
    acc = select(dbl, dbl - p, dbl >= p);
  }
  return acc;
}

@compute @workgroup_size(128)
fn main(
  @builtin(local_invocation_id) lid: vec3<u32>,
  @builtin(workgroup_id) wid: vec3<u32>
) {
  let tid = lid.x;
  let wg = wid.x;

  if (uni.mode == 0u) {
    // Mode 0: Forward 256-pt Negacyclic NTT in L1 Workgroup SRAM
    let total_wg = uni.num_polys * uni.num_primes;
    if (wg >= total_wg) { return; }
    let prime_idx = wg % uni.num_primes;
    let p = primes_meta[prime_idx];
    let tw_base = prime_idx * 256u;
    let base = wg * 256u;

    wg_poly[tid] = buf_a[base + tid];
    wg_poly[tid + 128u] = buf_a[base + tid + 128u];
    workgroupBarrier();

    var t: u32 = 256u;
    for (var stage: u32 = 0u; stage < 8u; stage = stage + 1u) {
      let m = 1u << stage;
      t = t >> 1u;
      let grp = tid / t;
      let off = tid % t;
      let j = grp * (2u * t) + off;
      let S = fwd_twiddles[tw_base + m + grp];
      let U = wg_poly[j];
      let V = mul_mod_p30(wg_poly[j + t], S, p);
      let s_uv = U + V;
      wg_poly[j] = select(s_uv, s_uv - p, s_uv >= p);
      wg_poly[j + t] = select(U + p - V, U - V, U >= V);
      workgroupBarrier();
    }

    buf_out[base + tid] = wg_poly[tid];
    buf_out[base + tid + 128u] = wg_poly[tid + 128u];
    return;
  }

  if (uni.mode == 1u) {
    // Mode 1: Inverse 256-pt Negacyclic NTT in L1 Workgroup SRAM
    let total_wg = uni.num_polys * uni.num_primes;
    if (wg >= total_wg) { return; }
    let prime_idx = wg % uni.num_primes;
    let p = primes_meta[prime_idx];
    let n_inv = primes_meta[5u + prime_idx];
    let tw_base = prime_idx * 256u;
    let base = wg * 256u;

    wg_poly[tid] = buf_a[base + tid];
    wg_poly[tid + 128u] = buf_a[base + tid + 128u];
    workgroupBarrier();

    var t: u32 = 1u;
    for (var stage: u32 = 0u; stage < 8u; stage = stage + 1u) {
      let m = 128u >> stage;
      let grp = tid / t;
      let off = tid % t;
      let j = grp * (2u * t) + off;
      let S = inv_twiddles[tw_base + m + grp];
      let U = wg_poly[j];
      let V = wg_poly[j + t];
      let s_uv = U + V;
      wg_poly[j] = select(s_uv, s_uv - p, s_uv >= p);
      let d_uv = select(U + p - V, U - V, U >= V);
      wg_poly[j + t] = mul_mod_p30(d_uv, S, p);
      t = t << 1u;
      workgroupBarrier();
    }

    buf_out[base + tid] = mul_mod_p30(wg_poly[tid], n_inv, p);
    buf_out[base + tid + 128u] = mul_mod_p30(wg_poly[tid + 128u], n_inv, p);
    return;
  }

  if (uni.mode == 2u) {
    // Mode 2: 5-Prime BFV Pointwise Tensor in NTT space (1 wg per prime l in 0..4)
    if (wg >= 5u) { return; }
    let l = wg;
    let p = primes_meta[l];
    for (var k: u32 = 0u; k < 2u; k = k + 1u) {
      let idx = tid + k * 128u;
      let a1 = buf_a[(0u * 5u + l) * 256u + idx];
      let b1 = buf_a[(1u * 5u + l) * 256u + idx];
      let a2 = buf_a[(2u * 5u + l) * 256u + idx];
      let b2 = buf_a[(3u * 5u + l) * 256u + idx];

      let c0 = mul_mod_p30(b1, b2, p);
      let cross = mul_mod_p30(a1, b2, p) + mul_mod_p30(b1, a2, p);
      let c1 = select(cross, cross - p, cross >= p);
      let c2 = mul_mod_p30(a1, a2, p);

      buf_out[(0u * 5u + l) * 256u + idx] = c0;
      buf_out[(1u * 5u + l) * 256u + idx] = c1;
      buf_out[(2u * 5u + l) * 256u + idx] = c2;
    }
    return;
  }

  if (uni.mode == 3u) {
    // Mode 3: 2-Limb Ciphertext Add/Sub (4 polys: a0, a1, b0, b1 -> 4 workgroups)
    if (wg >= 4u) { return; }
    let prime_idx = wg & 1u;
    let p = primes_meta[prime_idx];
    let base = wg * 256u;
    for (var k: u32 = 0u; k < 2u; k = k + 1u) {
      let i = tid + k * 128u;
      let u = buf_a[base + i];
      let v = buf_b[base + i];
      if (uni.sub_flag == 0u) {
        let s = u + v;
        buf_out[base + i] = select(s, s - p, s >= p);
      } else {
        buf_out[base + i] = select(u + p - v, u - v, u >= v);
      }
    }
  }
}
`;

export class GoldenFHEMinimalWebGPU {
  constructor(device) {
    if (!device) throw new TypeError('GoldenFHEMinimalWebGPU requires a WebGPU GPUDevice');
    this.device = device;
    this.module = device.createShaderModule({
      label: 'GoldenFHEMinimalWGSL',
      code: MIN_FHE_WGSL
    });
    this.pipeline = device.createComputePipeline({
      label: 'GoldenFHEMinimalPipeline',
      layout: 'auto',
      compute: { module: this.module, entryPoint: 'main' }
    });

    const meta = new Uint32Array(10);
    const fwdTw = new Uint32Array(5 * MIN_FHE_N);
    const invTw = new Uint32Array(5 * MIN_FHE_N);
    for (let l = 0; l < 5; l++) {
      meta[l] = MIN_FHE_PRIMES[l];
      meta[5 + l] = MIN_FHE_NTT_TABLES[l].nInv;
      fwdTw.set(MIN_FHE_NTT_TABLES[l].fwdTwiddles, l * MIN_FHE_N);
      invTw.set(MIN_FHE_NTT_TABLES[l].invTwiddles, l * MIN_FHE_N);
    }

    this.metaBuf = device.createBuffer({ size: meta.byteLength, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });
    this.fwdTwBuf = device.createBuffer({ size: fwdTw.byteLength, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });
    this.invTwBuf = device.createBuffer({ size: invTw.byteLength, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });
    device.queue.writeBuffer(this.metaBuf, 0, meta);
    device.queue.writeBuffer(this.fwdTwBuf, 0, fwdTw);
    device.queue.writeBuffer(this.invTwBuf, 0, invTw);
  }

  async nttBatchGPU(flatIn, numPolys, numPrimes = 5, { isInverse = false } = {}) {
    const dev = this.device;
    const totalWg = numPolys * numPrimes;
    const byteLen = totalWg * MIN_FHE_N * 4;

    const uniBuf = dev.createBuffer({ size: 16, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    const inBuf = dev.createBuffer({ size: byteLen, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });
    const dummyB = dev.createBuffer({ size: 16, usage: GPUBufferUsage.STORAGE });
    const outBuf = dev.createBuffer({ size: byteLen, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC });
    const readBuf = dev.createBuffer({ size: byteLen, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });

    dev.queue.writeBuffer(uniBuf, 0, new Uint32Array([numPolys, numPrimes, isInverse ? 1 : 0, 0]));
    dev.queue.writeBuffer(inBuf, 0, flatIn);

    const bg = dev.createBindGroup({
      layout: this.pipeline.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: { buffer: uniBuf } },
        { binding: 1, resource: { buffer: this.metaBuf } },
        { binding: 2, resource: { buffer: this.fwdTwBuf } },
        { binding: 3, resource: { buffer: this.invTwBuf } },
        { binding: 4, resource: { buffer: inBuf } },
        { binding: 5, resource: { buffer: dummyB } },
        { binding: 6, resource: { buffer: outBuf } }
      ]
    });

    const enc = dev.createCommandEncoder();
    const pass = enc.beginComputePass();
    pass.setPipeline(this.pipeline);
    pass.setBindGroup(0, bg);
    pass.dispatchWorkgroups(totalWg);
    pass.end();
    enc.copyBufferToBuffer(outBuf, 0, readBuf, 0, byteLen);
    dev.queue.submit([enc.finish()]);

    await readBuf.mapAsync(GPUMapMode.READ);
    const out = new Uint32Array(readBuf.getMappedRange().slice(0));
    readBuf.unmap();
    for (const b of [uniBuf, inBuf, dummyB, outBuf, readBuf]) b.destroy();
    return out;
  }

  async addOrSubGPU(ctA, ctB, isSub = false) {
    if ((ctA.scale || 1) !== (ctB.scale || 1)) {
      throw new RangeError(`Scale mismatch in GPU add/sub (${ctA.scale} vs ${ctB.scale})`);
    }
    const dev = this.device;
    const byteLen = 4 * MIN_FHE_N * 4;
    const pack = (ct) => {
      const f = new Uint32Array(4 * MIN_FHE_N);
      f.set(ct.a[0], 0);
      f.set(ct.a[1], MIN_FHE_N);
      f.set(ct.b[0], 2 * MIN_FHE_N);
      f.set(ct.b[1], 3 * MIN_FHE_N);
      return f;
    };

    const uniBuf = dev.createBuffer({ size: 16, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    const bufA = dev.createBuffer({ size: byteLen, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });
    const bufB = dev.createBuffer({ size: byteLen, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });
    const outBuf = dev.createBuffer({ size: byteLen, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC });
    const readBuf = dev.createBuffer({ size: byteLen, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });

    dev.queue.writeBuffer(uniBuf, 0, new Uint32Array([2, 2, 3, isSub ? 1 : 0]));
    dev.queue.writeBuffer(bufA, 0, pack(ctA));
    dev.queue.writeBuffer(bufB, 0, pack(ctB));

    const bg = dev.createBindGroup({
      layout: this.pipeline.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: { buffer: uniBuf } },
        { binding: 1, resource: { buffer: this.metaBuf } },
        { binding: 2, resource: { buffer: this.fwdTwBuf } },
        { binding: 3, resource: { buffer: this.invTwBuf } },
        { binding: 4, resource: { buffer: bufA } },
        { binding: 5, resource: { buffer: bufB } },
        { binding: 6, resource: { buffer: outBuf } }
      ]
    });

    const enc = dev.createCommandEncoder();
    const pass = enc.beginComputePass();
    pass.setPipeline(this.pipeline);
    pass.setBindGroup(0, bg);
    pass.dispatchWorkgroups(4);
    pass.end();
    enc.copyBufferToBuffer(outBuf, 0, readBuf, 0, byteLen);
    dev.queue.submit([enc.finish()]);

    await readBuf.mapAsync(GPUMapMode.READ);
    const words = new Uint32Array(readBuf.getMappedRange().slice(0));
    readBuf.unmap();
    for (const b of [uniBuf, bufA, bufB, outBuf, readBuf]) b.destroy();

    return Object.freeze({
      format: 'numerak-min-fhe-ct-v1',
      a: [words.slice(0, MIN_FHE_N), words.slice(MIN_FHE_N, 2 * MIN_FHE_N)],
      b: [words.slice(2 * MIN_FHE_N, 3 * MIN_FHE_N), words.slice(3 * MIN_FHE_N, 4 * MIN_FHE_N)],
      scale: ctA.scale || 1,
      mulDepth: Math.max(ctA.mulDepth || 0, ctB.mulDepth || 0)
    });
  }

  async addGPU(ctA, ctB) {
    return this.addOrSubGPU(ctA, ctB, false);
  }

  async subGPU(ctA, ctB) {
    return this.addOrSubGPU(ctA, ctB, true);
  }

  /**
   * Single-Command-Encoder Fused WebGPU 5-Prime BFV Tensor (`20` fwd NTTs -> `5` tensor wgs -> `15` inv NTTs)
   * + base-2^15 gadget relinearization, achieving 100% 0-ULP bit-exact parity with `minFheMul`!
   */
  async mulGPU(ctA, ctB, relinKey) {
    const dev = this.device;
    const flat4x5 = minFhePackTensorInputs5(ctA, ctB);
    const inBytes = flat4x5.byteLength;       // 4 * 5 * 256 * 4
    const outBytes = 3 * 5 * MIN_FHE_N * 4;   // 3 * 5 * 256 * 4

    const uFwd = dev.createBuffer({ size: 16, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    const uTen = dev.createBuffer({ size: 16, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    const uInv = dev.createBuffer({ size: 16, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    dev.queue.writeBuffer(uFwd, 0, new Uint32Array([4, 5, 0, 0]));
    dev.queue.writeBuffer(uTen, 0, new Uint32Array([4, 5, 2, 0]));
    dev.queue.writeBuffer(uInv, 0, new Uint32Array([3, 5, 1, 0]));

    const bIn = dev.createBuffer({ size: inBytes, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });
    const bHats = dev.createBuffer({ size: inBytes, usage: GPUBufferUsage.STORAGE });
    const bTenHats = dev.createBuffer({ size: outBytes, usage: GPUBufferUsage.STORAGE });
    const bConv = dev.createBuffer({ size: outBytes, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC });
    const dummyB = dev.createBuffer({ size: 16, usage: GPUBufferUsage.STORAGE });
    const readBuf = dev.createBuffer({ size: outBytes, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
    dev.queue.writeBuffer(bIn, 0, flat4x5);

    const mkBg = (uni, a, out) => dev.createBindGroup({
      layout: this.pipeline.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: { buffer: uni } },
        { binding: 1, resource: { buffer: this.metaBuf } },
        { binding: 2, resource: { buffer: this.fwdTwBuf } },
        { binding: 3, resource: { buffer: this.invTwBuf } },
        { binding: 4, resource: { buffer: a } },
        { binding: 5, resource: { buffer: dummyB } },
        { binding: 6, resource: { buffer: out } }
      ]
    });

    const bgFwd = mkBg(uFwd, bIn, bHats);
    const bgTen = mkBg(uTen, bHats, bTenHats);
    const bgInv = mkBg(uInv, bTenHats, bConv);

    const enc = dev.createCommandEncoder();
    const p1 = enc.beginComputePass();
    p1.setPipeline(this.pipeline);
    p1.setBindGroup(0, bgFwd);
    p1.dispatchWorkgroups(20);
    p1.end();

    const p2 = enc.beginComputePass();
    p2.setPipeline(this.pipeline);
    p2.setBindGroup(0, bgTen);
    p2.dispatchWorkgroups(5);
    p2.end();

    const p3 = enc.beginComputePass();
    p3.setPipeline(this.pipeline);
    p3.setBindGroup(0, bgInv);
    p3.dispatchWorkgroups(15);
    p3.end();

    enc.copyBufferToBuffer(bConv, 0, readBuf, 0, outBytes);
    dev.queue.submit([enc.finish()]);

    await readBuf.mapAsync(GPUMapMode.READ);
    const conv3x5 = new Uint32Array(readBuf.getMappedRange().slice(0));
    readBuf.unmap();
    for (const b of [uFwd, uTen, uInv, bIn, bHats, bTenHats, bConv, dummyB, readBuf]) b.destroy();

    const outScale = (ctA.scale || 1) * (ctB.scale || 1);
    const outDepth = Math.max(ctA.mulDepth || 0, ctB.mulDepth || 0) + 1;
    return minFheFinishTensorAndRelinFrom5(conv3x5, relinKey, outScale, outDepth);
  }

  async squareGPU(ctA, relinKey) {
    return this.mulGPU(ctA, ctA, relinKey);
  }

  async evalPoly2GPU(ctX, [c0 = 0, c1 = 0, c2 = 0], relinKey) {
    const s = ctX.scale || 1;
    const x2 = await this.squareGPU(ctX, relinKey);
    let acc = minFheMulPlainInt(x2, Math.round(c2));
    if (c1 !== 0) {
      const linAligned = Object.freeze({
        ...minFheMulPlainInt(ctX, Math.round(c1 * s)),
        scale: s * s
      });
      acc = await this.addGPU(acc, linAligned);
    }
    if (c0 !== 0) {
      acc = minFheAddPlain(acc, c0);
    }
    return acc;
  }

  destroy() {
    for (const b of [this.metaBuf, this.fwdTwBuf, this.invTwBuf]) {
      if (b) b.destroy();
    }
    this.metaBuf = null;
    this.fwdTwBuf = null;
    this.invTwBuf = null;
  }
}
