import{A as e,B as t,C as n,D as r,E as i,F as a,G as o,H as s,I as c,K as l,L as u,M as d,N as f,O as p,P as m,R as h,S as g,T as _,U as v,V as y,W as b,_ as x,a as S,b as C,c as w,d as T,f as E,g as ee,h as te,i as ne,j as re,k as ie,l as ae,m as D,n as O,o as k,p as A,r as j,s as M,t as N,u as P,v as F,w as I,x as L,y as R,z}from"./GoldenRandom-CCPRGnCI.js";import{A as B,B as V,C as H,D as U,E as W,F as G,H as K,I as q,L as J,M as Y,N as oe,O as se,P as ce,R as le,S as ue,T as de,U as fe,V as pe,_ as me,a as he,b as ge,c as X,d as _e,f as ve,g as ye,h as be,i as xe,j as Se,k as Ce,l as we,m as Z,n as Te,o as Ee,p as De,r as Oe,s as Q,t as ke,u as Ae,v as $,w as je,x as Me,y as Ne,z as Pe}from"./GoldenFHEMinimal-DWz3ILxv.js";var Fe=`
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
`,Ie=class{constructor(e){if(!e)throw TypeError(`GoldenFHEMinimalWebGPU requires a WebGPU GPUDevice`);this.device=e,this.module=e.createShaderModule({label:`GoldenFHEMinimalWGSL`,code:Fe}),this.pipeline=e.createComputePipeline({label:`GoldenFHEMinimalPipeline`,layout:`auto`,compute:{module:this.module,entryPoint:`main`}});let t=new Uint32Array(10),n=new Uint32Array(5*256),r=new Uint32Array(5*256);for(let e=0;e<5;e++)t[e]=X[e],t[5+e]=Q[e].nInv,n.set(Q[e].fwdTwiddles,e*256),r.set(Q[e].invTwiddles,e*256);this.metaBuf=e.createBuffer({size:t.byteLength,usage:GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_DST}),this.fwdTwBuf=e.createBuffer({size:n.byteLength,usage:GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_DST}),this.invTwBuf=e.createBuffer({size:r.byteLength,usage:GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_DST}),e.queue.writeBuffer(this.metaBuf,0,t),e.queue.writeBuffer(this.fwdTwBuf,0,n),e.queue.writeBuffer(this.invTwBuf,0,r)}async nttBatchGPU(e,t,n=5,{isInverse:r=!1}={}){let i=this.device,a=t*n,o=a*256*4,s=i.createBuffer({size:16,usage:GPUBufferUsage.UNIFORM|GPUBufferUsage.COPY_DST}),c=i.createBuffer({size:o,usage:GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_DST}),l=i.createBuffer({size:16,usage:GPUBufferUsage.STORAGE}),u=i.createBuffer({size:o,usage:GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_SRC}),d=i.createBuffer({size:o,usage:GPUBufferUsage.COPY_DST|GPUBufferUsage.MAP_READ});i.queue.writeBuffer(s,0,new Uint32Array([t,n,+!!r,0])),i.queue.writeBuffer(c,0,e);let f=i.createBindGroup({layout:this.pipeline.getBindGroupLayout(0),entries:[{binding:0,resource:{buffer:s}},{binding:1,resource:{buffer:this.metaBuf}},{binding:2,resource:{buffer:this.fwdTwBuf}},{binding:3,resource:{buffer:this.invTwBuf}},{binding:4,resource:{buffer:c}},{binding:5,resource:{buffer:l}},{binding:6,resource:{buffer:u}}]}),p=i.createCommandEncoder(),m=p.beginComputePass();m.setPipeline(this.pipeline),m.setBindGroup(0,f),m.dispatchWorkgroups(a),m.end(),p.copyBufferToBuffer(u,0,d,0,o),i.queue.submit([p.finish()]),await d.mapAsync(GPUMapMode.READ);let h=new Uint32Array(d.getMappedRange().slice(0));d.unmap();for(let e of[s,c,l,u,d])e.destroy();return h}async addOrSubGPU(e,t,n=!1){if((e.scale||1)!==(t.scale||1))throw RangeError(`Scale mismatch in GPU add/sub (${e.scale} vs ${t.scale})`);let r=this.device,i=4*256*4,a=e=>{let t=new Uint32Array(4*256);return t.set(e.a[0],0),t.set(e.a[1],256),t.set(e.b[0],2*256),t.set(e.b[1],3*256),t},o=r.createBuffer({size:16,usage:GPUBufferUsage.UNIFORM|GPUBufferUsage.COPY_DST}),s=r.createBuffer({size:i,usage:GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_DST}),c=r.createBuffer({size:i,usage:GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_DST}),l=r.createBuffer({size:i,usage:GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_SRC}),u=r.createBuffer({size:i,usage:GPUBufferUsage.COPY_DST|GPUBufferUsage.MAP_READ});r.queue.writeBuffer(o,0,new Uint32Array([2,2,3,+!!n])),r.queue.writeBuffer(s,0,a(e)),r.queue.writeBuffer(c,0,a(t));let d=r.createBindGroup({layout:this.pipeline.getBindGroupLayout(0),entries:[{binding:0,resource:{buffer:o}},{binding:1,resource:{buffer:this.metaBuf}},{binding:2,resource:{buffer:this.fwdTwBuf}},{binding:3,resource:{buffer:this.invTwBuf}},{binding:4,resource:{buffer:s}},{binding:5,resource:{buffer:c}},{binding:6,resource:{buffer:l}}]}),f=r.createCommandEncoder(),p=f.beginComputePass();p.setPipeline(this.pipeline),p.setBindGroup(0,d),p.dispatchWorkgroups(4),p.end(),f.copyBufferToBuffer(l,0,u,0,i),r.queue.submit([f.finish()]),await u.mapAsync(GPUMapMode.READ);let m=new Uint32Array(u.getMappedRange().slice(0));u.unmap();for(let e of[o,s,c,l,u])e.destroy();return Object.freeze({format:`numerak-min-fhe-ct-v1`,a:[m.slice(0,256),m.slice(256,2*256)],b:[m.slice(2*256,3*256),m.slice(3*256,4*256)],scale:e.scale||1,mulDepth:Math.max(e.mulDepth||0,t.mulDepth||0)})}async addGPU(e,t){return this.addOrSubGPU(e,t,!1)}async subGPU(e,t){return this.addOrSubGPU(e,t,!0)}async mulGPU(e,t,n){let r=this.device,i=q(e,t),a=i.byteLength,o=15*256*4,s=r.createBuffer({size:16,usage:GPUBufferUsage.UNIFORM|GPUBufferUsage.COPY_DST}),c=r.createBuffer({size:16,usage:GPUBufferUsage.UNIFORM|GPUBufferUsage.COPY_DST}),l=r.createBuffer({size:16,usage:GPUBufferUsage.UNIFORM|GPUBufferUsage.COPY_DST});r.queue.writeBuffer(s,0,new Uint32Array([4,5,0,0])),r.queue.writeBuffer(c,0,new Uint32Array([4,5,2,0])),r.queue.writeBuffer(l,0,new Uint32Array([3,5,1,0]));let u=r.createBuffer({size:a,usage:GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_DST}),d=r.createBuffer({size:a,usage:GPUBufferUsage.STORAGE}),f=r.createBuffer({size:o,usage:GPUBufferUsage.STORAGE}),p=r.createBuffer({size:o,usage:GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_SRC}),m=r.createBuffer({size:16,usage:GPUBufferUsage.STORAGE}),h=r.createBuffer({size:o,usage:GPUBufferUsage.COPY_DST|GPUBufferUsage.MAP_READ});r.queue.writeBuffer(u,0,i);let g=(e,t,n)=>r.createBindGroup({layout:this.pipeline.getBindGroupLayout(0),entries:[{binding:0,resource:{buffer:e}},{binding:1,resource:{buffer:this.metaBuf}},{binding:2,resource:{buffer:this.fwdTwBuf}},{binding:3,resource:{buffer:this.invTwBuf}},{binding:4,resource:{buffer:t}},{binding:5,resource:{buffer:m}},{binding:6,resource:{buffer:n}}]}),_=g(s,u,d),v=g(c,d,f),y=g(l,f,p),b=r.createCommandEncoder(),x=b.beginComputePass();x.setPipeline(this.pipeline),x.setBindGroup(0,_),x.dispatchWorkgroups(20),x.end();let S=b.beginComputePass();S.setPipeline(this.pipeline),S.setBindGroup(0,v),S.dispatchWorkgroups(5),S.end();let C=b.beginComputePass();C.setPipeline(this.pipeline),C.setBindGroup(0,y),C.dispatchWorkgroups(15),C.end(),b.copyBufferToBuffer(p,0,h,0,o),r.queue.submit([b.finish()]),await h.mapAsync(GPUMapMode.READ);let w=new Uint32Array(h.getMappedRange().slice(0));h.unmap();for(let e of[s,c,l,u,d,f,p,m,h])e.destroy();return U(w,n,(e.scale||1)*(t.scale||1),Math.max(e.mulDepth||0,t.mulDepth||0)+1)}async squareGPU(e,t){return this.mulGPU(e,e,t)}async evalPoly2GPU(e,[t=0,n=0,r=0],i){let a=e.scale||1,o=Y(await this.squareGPU(e,i),Math.round(r));if(n!==0){let t=Object.freeze({...Y(e,Math.round(n*a)),scale:a*a});o=await this.addGPU(o,t)}return t!==0&&(o=Z(o,t)),o}destroy(){for(let e of[this.metaBuf,this.fwdTwBuf,this.invTwBuf])e&&e.destroy();this.metaBuf=null,this.fwdTwBuf=null,this.invTwBuf=null}};Object.freeze({tier:`fhe-minimal`,backend:`hybrid`,includesDeepLearning:!1,includesHomomorphicEncryption:!0});var Le=Object.freeze({tier:`fhe-minimal`,backend:`webgpu`,includesDeepLearning:!1,includesHomomorphicEncryption:!0});export{N as CRYPTO_SECURITY_TIERS,Le as DISTRIBUTION_META,O as GOLDEN_ARX_IV,j as GOLDEN_MAC_L863_TAG_BYTES,ne as GOLDEN_MAC_PHI_MOD_L313,S as GOLDEN_MAC_PHI_MOD_L863,k as GOLDEN_MAC_PRIME_L313,M as GOLDEN_MAC_PRIME_L863,w as GOLDEN_MAC_TAG_BYTES,ae as GOLDEN_SPONGE_CAP_IV,P as GoldenCSPRNG,Ie as GoldenFHEMinimalWebGPU,ke as MIN_FHE_DELTA_BIG,Te as MIN_FHE_GADGET_BASE,Oe as MIN_FHE_GADGET_BITS,xe as MIN_FHE_GADGET_DIGITS,he as MIN_FHE_HALF_Q_BIG,Ee as MIN_FHE_N,Q as MIN_FHE_NTT_TABLES,X as MIN_FHE_PRIMES,we as MIN_FHE_Q0,Ae as MIN_FHE_Q1,_e as MIN_FHE_Q_BIG,ve as MIN_FHE_T,T as bigIntToFixedBytesLE,E as bytesLEToBigIntRange,A as bytesToUtf8,D as computeGoldenLucasMac,te as computeGoldenLucasMacL863,ee as concatBytes,x as ctEqualBit,F as ctEqualBytes,R as ctSelectBytes,C as feedMacChunks,L as fillOsEntropyBytes,g as goldenAead256PqDecrypt,n as goldenAead256PqEncrypt,I as goldenAeadDecrypt,_ as goldenAeadEncrypt,i as goldenArx1024Block,r as goldenArx1024Permute,p as goldenArx1024XorStream,ie as goldenArx512Block,e as goldenArx512Permute,re as goldenArx512XorStream,d as goldenRandomBytes,f as goldenSponge1024Hash,m as goldenSponge1024KDF,a as goldenSponge1024Xof,c as goldenSpongeHash,u as goldenSpongeKDF,h as goldenSpongeXof,De as minFheAdd,Z as minFheAddPlain,be as minFheCreateReceipt,ye as minFheDecryptScalar,me as minFheDecryptText,$ as minFheDecryptVector,Ne as minFheDecryptVectorWithTelemetry,ge as minFheDeserializeCiphertext,Me as minFheDeserializePublicKey,ue as minFheDeserializeRelinKey,H as minFheEncryptScalar,je as minFheEncryptText,de as minFheEncryptVector,W as minFheEvalPoly2,U as minFheFinishTensorAndRelinFrom5,se as minFheHomomorphicShiftText,Ce as minFheKeygen,B as minFheMul,Se as minFheMulMod30,Y as minFheMulPlainInt,oe as minFheNeg,ce as minFheNttForward,G as minFheNttInverse,q as minFhePackTensorInputs5,J as minFhePublicKeyFingerprint,le as minFheSerializeCiphertext,Pe as minFheSerializePublicKey,V as minFheSerializeRelinKey,pe as minFheSquare,K as minFheSub,fe as minFheVerifyReceipt,z as modPowBig,t as readU32LE,y as readU64LE,s as resolveCryptoSecurityTier,v as toUint8Array,b as utf8ToBytes,o as writeU32LE,l as writeU64LE};