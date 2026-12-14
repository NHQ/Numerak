import{A as e,C as t,D as n,E as r,M as i,O as a,S as o,T as s,_ as c,a as l,b as u,c as d,d as f,f as p,g as m,h,i as g,j as _,k as v,l as y,m as b,n as x,o as S,p as C,r as w,s as T,t as E,u as D,v as O,w as ee,x as te,y as ne}from"./GoldenRandom-BUJL9AOY.js";import{A as k,C as A,D as j,E as M,F as N,I as P,L as F,M as I,N as L,O as R,P as z,R as B,S as V,T as H,_ as U,a as W,b as G,c as K,d as q,f as J,g as re,h as Y,i as X,j as ie,k as ae,l as oe,m as Z,n as se,o as ce,p as le,r as ue,s as Q,t as de,u as fe,v as pe,w as me,x as he,y as ge}from"./GoldenFHEMinimal-mb9a_Ci8.js";var $=`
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
`,_e=class{constructor(e){if(!e)throw TypeError(`GoldenFHEMinimalWebGPU requires a WebGPU GPUDevice`);this.device=e,this.module=e.createShaderModule({label:`GoldenFHEMinimalWGSL`,code:$}),this.pipeline=e.createComputePipeline({label:`GoldenFHEMinimalPipeline`,layout:`auto`,compute:{module:this.module,entryPoint:`main`}});let t=new Uint32Array(10),n=new Uint32Array(5*256),r=new Uint32Array(5*256);for(let e=0;e<5;e++)t[e]=K[e],t[5+e]=Q[e].nInv,n.set(Q[e].fwdTwiddles,e*256),r.set(Q[e].invTwiddles,e*256);this.metaBuf=e.createBuffer({size:t.byteLength,usage:GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_DST}),this.fwdTwBuf=e.createBuffer({size:n.byteLength,usage:GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_DST}),this.invTwBuf=e.createBuffer({size:r.byteLength,usage:GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_DST}),e.queue.writeBuffer(this.metaBuf,0,t),e.queue.writeBuffer(this.fwdTwBuf,0,n),e.queue.writeBuffer(this.invTwBuf,0,r)}async nttBatchGPU(e,t,n=5,{isInverse:r=!1}={}){let i=this.device,a=t*n,o=a*256*4,s=i.createBuffer({size:16,usage:GPUBufferUsage.UNIFORM|GPUBufferUsage.COPY_DST}),c=i.createBuffer({size:o,usage:GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_DST}),l=i.createBuffer({size:16,usage:GPUBufferUsage.STORAGE}),u=i.createBuffer({size:o,usage:GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_SRC}),d=i.createBuffer({size:o,usage:GPUBufferUsage.COPY_DST|GPUBufferUsage.MAP_READ});i.queue.writeBuffer(s,0,new Uint32Array([t,n,+!!r,0])),i.queue.writeBuffer(c,0,e);let f=i.createBindGroup({layout:this.pipeline.getBindGroupLayout(0),entries:[{binding:0,resource:{buffer:s}},{binding:1,resource:{buffer:this.metaBuf}},{binding:2,resource:{buffer:this.fwdTwBuf}},{binding:3,resource:{buffer:this.invTwBuf}},{binding:4,resource:{buffer:c}},{binding:5,resource:{buffer:l}},{binding:6,resource:{buffer:u}}]}),p=i.createCommandEncoder(),m=p.beginComputePass();m.setPipeline(this.pipeline),m.setBindGroup(0,f),m.dispatchWorkgroups(a),m.end(),p.copyBufferToBuffer(u,0,d,0,o),i.queue.submit([p.finish()]),await d.mapAsync(GPUMapMode.READ);let h=new Uint32Array(d.getMappedRange().slice(0));d.unmap();for(let e of[s,c,l,u,d])e.destroy();return h}async addOrSubGPU(e,t,n=!1){if((e.scale||1)!==(t.scale||1))throw RangeError(`Scale mismatch in GPU add/sub (${e.scale} vs ${t.scale})`);let r=this.device,i=4*256*4,a=e=>{let t=new Uint32Array(4*256);return t.set(e.a[0],0),t.set(e.a[1],256),t.set(e.b[0],2*256),t.set(e.b[1],3*256),t},o=r.createBuffer({size:16,usage:GPUBufferUsage.UNIFORM|GPUBufferUsage.COPY_DST}),s=r.createBuffer({size:i,usage:GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_DST}),c=r.createBuffer({size:i,usage:GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_DST}),l=r.createBuffer({size:i,usage:GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_SRC}),u=r.createBuffer({size:i,usage:GPUBufferUsage.COPY_DST|GPUBufferUsage.MAP_READ});r.queue.writeBuffer(o,0,new Uint32Array([2,2,3,+!!n])),r.queue.writeBuffer(s,0,a(e)),r.queue.writeBuffer(c,0,a(t));let d=r.createBindGroup({layout:this.pipeline.getBindGroupLayout(0),entries:[{binding:0,resource:{buffer:o}},{binding:1,resource:{buffer:this.metaBuf}},{binding:2,resource:{buffer:this.fwdTwBuf}},{binding:3,resource:{buffer:this.invTwBuf}},{binding:4,resource:{buffer:s}},{binding:5,resource:{buffer:c}},{binding:6,resource:{buffer:l}}]}),f=r.createCommandEncoder(),p=f.beginComputePass();p.setPipeline(this.pipeline),p.setBindGroup(0,d),p.dispatchWorkgroups(4),p.end(),f.copyBufferToBuffer(l,0,u,0,i),r.queue.submit([f.finish()]),await u.mapAsync(GPUMapMode.READ);let m=new Uint32Array(u.getMappedRange().slice(0));u.unmap();for(let e of[o,s,c,l,u])e.destroy();return Object.freeze({format:`numerak-min-fhe-ct-v1`,a:[m.slice(0,256),m.slice(256,2*256)],b:[m.slice(2*256,3*256),m.slice(3*256,4*256)],scale:e.scale||1,mulDepth:Math.max(e.mulDepth||0,t.mulDepth||0)})}async addGPU(e,t){return this.addOrSubGPU(e,t,!1)}async subGPU(e,t){return this.addOrSubGPU(e,t,!0)}async mulGPU(e,t,n){let r=this.device,i=z(e,t),a=i.byteLength,o=15*256*4,s=r.createBuffer({size:16,usage:GPUBufferUsage.UNIFORM|GPUBufferUsage.COPY_DST}),c=r.createBuffer({size:16,usage:GPUBufferUsage.UNIFORM|GPUBufferUsage.COPY_DST}),l=r.createBuffer({size:16,usage:GPUBufferUsage.UNIFORM|GPUBufferUsage.COPY_DST});r.queue.writeBuffer(s,0,new Uint32Array([4,5,0,0])),r.queue.writeBuffer(c,0,new Uint32Array([4,5,2,0])),r.queue.writeBuffer(l,0,new Uint32Array([3,5,1,0]));let u=r.createBuffer({size:a,usage:GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_DST}),d=r.createBuffer({size:a,usage:GPUBufferUsage.STORAGE}),f=r.createBuffer({size:o,usage:GPUBufferUsage.STORAGE}),p=r.createBuffer({size:o,usage:GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_SRC}),m=r.createBuffer({size:16,usage:GPUBufferUsage.STORAGE}),h=r.createBuffer({size:o,usage:GPUBufferUsage.COPY_DST|GPUBufferUsage.MAP_READ});r.queue.writeBuffer(u,0,i);let g=(e,t,n)=>r.createBindGroup({layout:this.pipeline.getBindGroupLayout(0),entries:[{binding:0,resource:{buffer:e}},{binding:1,resource:{buffer:this.metaBuf}},{binding:2,resource:{buffer:this.fwdTwBuf}},{binding:3,resource:{buffer:this.invTwBuf}},{binding:4,resource:{buffer:t}},{binding:5,resource:{buffer:m}},{binding:6,resource:{buffer:n}}]}),_=g(s,u,d),v=g(c,d,f),y=g(l,f,p),b=r.createCommandEncoder(),x=b.beginComputePass();x.setPipeline(this.pipeline),x.setBindGroup(0,_),x.dispatchWorkgroups(20),x.end();let S=b.beginComputePass();S.setPipeline(this.pipeline),S.setBindGroup(0,v),S.dispatchWorkgroups(5),S.end();let C=b.beginComputePass();C.setPipeline(this.pipeline),C.setBindGroup(0,y),C.dispatchWorkgroups(15),C.end(),b.copyBufferToBuffer(p,0,h,0,o),r.queue.submit([b.finish()]),await h.mapAsync(GPUMapMode.READ);let w=new Uint32Array(h.getMappedRange().slice(0));h.unmap();for(let e of[s,c,l,u,d,f,p,m,h])e.destroy();return H(w,n,(e.scale||1)*(t.scale||1),Math.max(e.mulDepth||0,t.mulDepth||0)+1)}async squareGPU(e,t){return this.mulGPU(e,e,t)}async evalPoly2GPU(e,[t=0,n=0,r=0],i){let a=e.scale||1,o=k(await this.squareGPU(e,i),Math.round(r));if(n!==0){let t=Object.freeze({...k(e,Math.round(n*a)),scale:a*a});o=await this.addGPU(o,t)}return t!==0&&(o=Z(o,t)),o}destroy(){for(let e of[this.metaBuf,this.fwdTwBuf,this.invTwBuf])e&&e.destroy();this.metaBuf=null,this.fwdTwBuf=null,this.invTwBuf=null}};Object.freeze({tier:`fhe-minimal`,backend:`hybrid`,includesDeepLearning:!1,includesHomomorphicEncryption:!0});var ve=Object.freeze({tier:`fhe-minimal`,backend:`webgpu`,includesDeepLearning:!1,includesHomomorphicEncryption:!0});export{ve as DISTRIBUTION_META,E as GOLDEN_ARX_IV,x as GOLDEN_MAC_PHI_MOD_L313,w as GOLDEN_MAC_PRIME_L313,g as GOLDEN_MAC_TAG_BYTES,l as GOLDEN_SPONGE_CAP_IV,S as GoldenCSPRNG,_e as GoldenFHEMinimalWebGPU,de as MIN_FHE_DELTA_BIG,se as MIN_FHE_GADGET_BASE,ue as MIN_FHE_GADGET_BITS,X as MIN_FHE_GADGET_DIGITS,W as MIN_FHE_HALF_Q_BIG,ce as MIN_FHE_N,Q as MIN_FHE_NTT_TABLES,K as MIN_FHE_PRIMES,oe as MIN_FHE_Q0,fe as MIN_FHE_Q1,q as MIN_FHE_Q_BIG,J as MIN_FHE_T,T as bigIntToFixedBytesLE,d as bytesLEToBigIntRange,y as bytesToUtf8,D as computeGoldenLucasMac,f as concatBytes,p as ctEqualBit,C as ctEqualBytes,b as ctSelectBytes,h as feedMacChunks,m as fillOsEntropyBytes,c as goldenAeadDecrypt,O as goldenAeadEncrypt,ne as goldenArx512Block,u as goldenArx512Permute,te as goldenArx512XorStream,o as goldenRandomBytes,t as goldenSpongeHash,ee as goldenSpongeKDF,s as goldenSpongeXof,le as minFheAdd,Z as minFheAddPlain,Y as minFheCreateReceipt,re as minFheDecryptScalar,U as minFheDecryptText,pe as minFheDecryptVector,ge as minFheDecryptVectorWithTelemetry,G as minFheDeserializeCiphertext,he as minFheEncryptScalar,V as minFheEncryptText,A as minFheEncryptVector,me as minFheEvalPoly2,H as minFheFinishTensorAndRelinFrom5,M as minFheHomomorphicShiftText,j as minFheKeygen,R as minFheMul,ae as minFheMulMod30,k as minFheMulPlainInt,ie as minFheNeg,I as minFheNttForward,L as minFheNttInverse,z as minFhePackTensorInputs5,N as minFheSerializeCiphertext,P as minFheSquare,F as minFheSub,B as minFheVerifyReceipt,r as modPowBig,n as readU32LE,a as readU64LE,v as toUint8Array,e as utf8ToBytes,_ as writeU32LE,i as writeU64LE};