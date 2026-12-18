import{A as e,B as t,C as n,D as r,E as i,F as a,G as o,H as s,I as c,K as l,L as u,M as d,N as f,O as p,P as m,R as h,S as g,T as _,U as v,V as y,W as b,_ as x,a as S,b as C,c as w,d as T,f as E,g as D,h as O,i as k,j as A,k as j,l as M,m as N,n as P,o as F,p as I,r as L,s as R,t as z,u as B,v as V,w as H,x as U,y as W,z as G}from"./GoldenRandom-CCPRGnCI.js";var K=globalThis.performance??{now:()=>Date.now()};function q(){return`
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
`}function J(){let e=[`  var carry = 0u;`];for(let t=0;t<7;t++)e.push(`  let s1_${t} = a[${t}u] + b[${t}u]; let c1_${t} = select(0u, 1u, s1_${t} < a[${t}u]); let s_${t} = s1_${t} + carry; let c2_${t} = select(0u, 1u, s_${t} < s1_${t}); carry = c1_${t} + c2_${t};`);e.push(`  var borrow = 0u;`);for(let t=0;t<7;t++)e.push(`  let d1_${t} = s_${t} - p[${t}u]; let b1_${t} = select(0u, 1u, s_${t} < p[${t}u]); let d_${t} = d1_${t} - borrow; let b2_${t} = select(0u, 1u, d1_${t} < borrow); borrow = b1_${t} + b2_${t};`);e.push(`  let take_diff = (carry != 0u) || (borrow == 0u);`),e.push(`  return array<u32, 7>(${Array.from({length:7},(e,t)=>`select(s_${t}, d_${t}, take_diff)`).join(`, `)});`);let t=[`  var t0 = 0u; var t1 = 0u; var t2 = 0u; var t3 = 0u; var t4 = 0u; var t5 = 0u; var t6 = 0u;`];for(let e=0;e<7;e++){t.push(`  {`),t.push(`    let ai = a[${e}u]; var c = 0u;`);for(let e=0;e<7;e++)t.push(`    { let r = mac32(ai, b[${e}u], t${e}, c); t${e} = r.x; c = r.y; }`);t.push(`    let t7 = c;`),t.push(`    let m = t0 * p_inv32;`),t.push(`    c = mac32(m, p[0u], t0, 0u).y;`);for(let e=1;e<7;e++)t.push(`    { let r = mac32(m, p[${e}u], t${e}, c); t${e-1} = r.x; c = r.y; }`);t.push(`    t6 = t7 + c;`),t.push(`  }`)}t.push(`  var borrow = 0u;`);for(let e=0;e<7;e++)t.push(`  let d1_${e} = t${e} - p[${e}u]; let b1_${e} = select(0u, 1u, t${e} < p[${e}u]); let d_${e} = d1_${e} - borrow; let b2_${e} = select(0u, 1u, d1_${e} < borrow); borrow = b1_${e} + b2_${e};`);return t.push(`  let take_diff = borrow == 0u;`),t.push(`  return array<u32, 7>(${Array.from({length:7},(e,t)=>`select(t${t}, d_${t}, take_diff)`).join(`, `)});`),`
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
${e.join(`
`)}
}

// Opt #14: Zero-spill scalar-GPR unrolled L = 7 CIOS Montgomery mod 218-bit Lucas prime L_313
fn mont_mul7(a: array<u32, 7>, b: array<u32, 7>, p: array<u32, 7>, p_inv32: u32) -> array<u32, 7> {
${t.join(`
`)}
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
`}var Y=(()=>{let e=new Uint32Array(8),t=F;for(let n=0;n<7;n++)e[n]=Number(t&4294967295n)>>>0,t>>=32n;return e})(),X=(()=>{let e=Y[0],t=1;for(let n=0;n<5;n++)t=Math.imul(t,2-Math.imul(e,t)|0)>>>0;return 0-t>>>0})(),Z=(1n<<224n)%F;function Q(e,t,n){let r=e;for(let e=0;e<7;e++)t[n+e]=Number(r&4294967295n)>>>0,r>>=32n}function $(e,t){let n=0n;for(let r=6;r>=0;r--)n=n<<32n|BigInt(e[t+r]);return n}var ee=class{constructor(e){if(!e)throw TypeError(`GoldenStreamCipherWebGPU requires a WebGPU GPUDevice`);this.device=e,this.module=e.createShaderModule({label:`GoldenArx512StreamCipher`,code:q()}),this.pipeline=e.createComputePipeline({label:`GoldenArx512StreamCipherPipeline`,layout:`auto`,compute:{module:this.module,entryPoint:`main`}}),this._slots=[null,null]}_ensureSlot(e,t){let n=Math.max(256,t),r=this._slots[e];if(r&&r.cap>=n)return r;r&&(r.uniBuf.destroy(),r.inBuf.destroy(),r.outBuf.destroy(),r.readBuf.destroy());let i=this.device,a=i.createBuffer({size:64,usage:GPUBufferUsage.UNIFORM|GPUBufferUsage.COPY_DST}),o=i.createBuffer({size:n,usage:GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_DST}),s=i.createBuffer({size:n,usage:GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_SRC}),c={cap:n,uniBuf:a,inBuf:o,outBuf:s,readBuf:i.createBuffer({size:n,usage:GPUBufferUsage.COPY_DST|GPUBufferUsage.MAP_READ}),bindGroup:i.createBindGroup({layout:this.pipeline.getBindGroupLayout(0),entries:[{binding:0,resource:{buffer:a}},{binding:1,resource:{buffer:o}},{binding:2,resource:{buffer:s}}]})};return this._slots[e]=c,c}_encodeSlot(e,n,r,i,a){let o=a.length,s=Math.ceil(o/4),c=s*4,l=Math.ceil(s/16),u=new Uint32Array(16);u[0]=s,u[1]=i>>>0,u[2]=t(r,0),u[3]=t(r,4),u[4]=t(r,8);for(let e=0;e<8;e++)u[8+e]=t(n,e*4);let d=this.device;if(d.queue.writeBuffer(e.uniBuf,0,u),o===c&&!(a.byteOffset&3))d.queue.writeBuffer(e.inBuf,0,a);else{let t=new Uint8Array(c);t.set(a),d.queue.writeBuffer(e.inBuf,0,t)}let f=d.createCommandEncoder(),p=f.beginComputePass();return p.setPipeline(this.pipeline),p.setBindGroup(0,e.bindGroup),p.dispatchWorkgroups(Math.ceil(l/128)),p.end(),f.copyBufferToBuffer(e.outBuf,0,e.readBuf,0,c),d.queue.submit([f.finish()]),{len:o,paddedByteLen:c}}async xorStreamGPU(e,t,n,r){if(e.length!==32)throw RangeError(`Expected 32-byte key`);if(t.length!==12)throw RangeError(`Expected 12-byte nonce`);let i=v(r),a=i.length;if(a===0)return{output:new Uint8Array,gpuMs:0,totalMs:0,throughputMBs:0};let o=K.now(),s=Math.ceil(a/4)*4,c=this._ensureSlot(0,s),l=K.now();this._encodeSlot(c,e,t,n,i),await c.readBuf.mapAsync(GPUMapMode.READ,0,s);let u=new Uint8Array(c.readBuf.getMappedRange(0,s).slice(0,a));c.readBuf.unmap();let d=K.now()-l;return{output:u,gpuMs:d,totalMs:K.now()-o,throughputMBs:a/(1024*1024)/(d/1e3)}}async xorChunksPingPongGPU(e,t,n,r){if(!r.length)return{outputs:[],totalMs:0,throughputMBs:0};let i=0,a=0,o=r.map(e=>{let t=v(e);return i=Math.max(i,Math.ceil(t.length/4)*4),a+=t.length,t});this._ensureSlot(0,i),this._ensureSlot(1,i);let s=K.now(),c=Array(o.length),l=n>>>0,u=null;for(let n=0;n<o.length;n++){let r=n&1,i=this._slots[r],a=o[n],s=this._encodeSlot(i,e,t,l,a);l=l+Math.ceil(a.length/64)>>>0,u&&(await u.slot.readBuf.mapAsync(GPUMapMode.READ,0,u.paddedByteLen),c[u.idx]=new Uint8Array(u.slot.readBuf.getMappedRange(0,u.paddedByteLen).slice(0,u.len)),u.slot.readBuf.unmap()),u={idx:n,slot:i,...s}}u&&(await u.slot.readBuf.mapAsync(GPUMapMode.READ,0,u.paddedByteLen),c[u.idx]=new Uint8Array(u.slot.readBuf.getMappedRange(0,u.paddedByteLen).slice(0,u.len)),u.slot.readBuf.unmap());let d=K.now()-s;return{outputs:c,totalMs:d,throughputMBs:a/(1024*1024)/(d/1e3)}}destroy(){for(let e=0;e<this._slots.length;e++){let t=this._slots[e];t&&(t.uniBuf.destroy(),t.inBuf.destroy(),t.outBuf.destroy(),t.readBuf.destroy(),this._slots[e]=null)}}},te=class{constructor(e,{numStripes:t=1024}={}){if(!e)throw TypeError(`GoldenAeadWebGPU requires a WebGPU GPUDevice`);this.device=e,this.numStripes=t,this.streamPipeline=e.createComputePipeline({label:`GoldenAeadArx512Pipeline`,layout:`auto`,compute:{module:e.createShaderModule({label:`GoldenAeadArx512`,code:q()}),entryPoint:`main`}}),this.macPipeline=e.createComputePipeline({label:`GoldenAeadLucasMacL7Pipeline`,layout:`auto`,compute:{module:e.createShaderModule({label:`GoldenAeadLucasMacL7`,code:J()}),entryPoint:`main`}}),this._slots=[null,null]}_ensureSlot(e,t){let n=Math.max(256,t),r=this._slots[e];if(r&&r.cap>=n)return r;if(r)for(let e of[r.streamUniBuf,r.macUniBuf,r.inBuf,r.outBuf,r.readCtBuf,r.macOutBuf,r.readMacBuf])e.destroy();let i=this.device,a=this.numStripes*7*4,o=i.createBuffer({size:64,usage:GPUBufferUsage.UNIFORM|GPUBufferUsage.COPY_DST}),s=i.createBuffer({size:80,usage:GPUBufferUsage.UNIFORM|GPUBufferUsage.COPY_DST}),c=i.createBuffer({size:n,usage:GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_DST}),l=i.createBuffer({size:n,usage:GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_SRC}),u=i.createBuffer({size:n,usage:GPUBufferUsage.COPY_DST|GPUBufferUsage.MAP_READ}),d=i.createBuffer({size:a,usage:GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_SRC}),f={cap:n,macBytes:a,streamUniBuf:o,macUniBuf:s,inBuf:c,outBuf:l,readCtBuf:u,macOutBuf:d,readMacBuf:i.createBuffer({size:a,usage:GPUBufferUsage.COPY_DST|GPUBufferUsage.MAP_READ}),streamBG:i.createBindGroup({layout:this.streamPipeline.getBindGroupLayout(0),entries:[{binding:0,resource:{buffer:o}},{binding:1,resource:{buffer:c}},{binding:2,resource:{buffer:l}}]}),macEncBG:i.createBindGroup({layout:this.macPipeline.getBindGroupLayout(0),entries:[{binding:0,resource:{buffer:s}},{binding:1,resource:{buffer:l}},{binding:2,resource:{buffer:d}}]}),macDecBG:i.createBindGroup({layout:this.macPipeline.getBindGroupLayout(0),entries:[{binding:0,resource:{buffer:s}},{binding:1,resource:{buffer:c}},{binding:2,resource:{buffer:d}}]})};return this._slots[e]=f,f}_prepMacState(e,t,n,r){let i=j(e,t,0),a=E(i,0,28)%(F-1n)+1n,o=E(i,28,28)%F,s=C(k,a,n),c=Math.floor(r/24),l=this.numStripes;return{r:a,s:o,accAad:s,numBlocks:c,W:l,rWMont:G(a,BigInt(l),F)*Z%F}}_foldStripesToTag(e,t,n,r){let{r:i,s:a,accAad:o,numBlocks:s,W:c}=e,l=F,u=n.length,d;if(s===0)d=o;else{let e=s%c,n=0n;for(let r=e;r<c;r++){let e=$(t,r*7);n=(n*i+e)%l}for(let r=0;r<e;r++){let e=$(t,r*7);n=(n*i+e)%l}n=n*i%l,d=(o*G(i,BigInt(s),l)+n)%l}let f=s*24,p=u-f;if(p>0){let e=E(n,f,p)|1n<<BigInt(p*8);d=(d+e)*i%l}let m=BigInt(r)|BigInt(u)<<64n|5137556373520986369n<<128n|1n<<192n;return d=(d+m)*i%l,T((d+a)%l,28)}_submitAeadSlot(e,n,r,i,a,o){let s=i.length,c=Math.ceil(s/4),l=Math.max(4,c*4),u=Math.ceil(c/16),d=this._prepMacState(n,r,a,s),f=new Uint32Array(16);f[0]=c,f[1]=1,f[2]=t(r,0),f[3]=t(r,4),f[4]=t(r,8);for(let e=0;e<8;e++)f[8+e]=t(n,e*4);let p=new Uint32Array(20);p[0]=d.numBlocks,p[1]=d.W,p[2]=X,p[3]=0;for(let e=0;e<7;e++)p[4+e]=Y[e];Q(d.rWMont,p,12);let m=this.device;if(m.queue.writeBuffer(e.streamUniBuf,0,f),m.queue.writeBuffer(e.macUniBuf,0,p),s===l&&!(i.byteOffset&3))m.queue.writeBuffer(e.inBuf,0,i);else{let t=new Uint8Array(l);t.set(i),m.queue.writeBuffer(e.inBuf,0,t)}let h=m.createCommandEncoder(),g=h.beginComputePass();return g.setPipeline(this.streamPipeline),g.setBindGroup(0,e.streamBG),g.dispatchWorkgroups(Math.max(1,Math.ceil(u/128))),d.numBlocks>0&&(g.setPipeline(this.macPipeline),g.setBindGroup(0,o?e.macDecBG:e.macEncBG),g.dispatchWorkgroups(Math.ceil(d.W/128))),g.end(),h.copyBufferToBuffer(e.outBuf,0,e.readCtBuf,0,l),d.numBlocks>0&&h.copyBufferToBuffer(e.macOutBuf,0,e.readMacBuf,0,e.macBytes),m.queue.submit([h.finish()]),{len:s,paddedByteLen:l,macState:d,aadLen:a.length}}async aeadEncryptGPU(e,t,n,r=new Uint8Array){let i=v(n),a=v(r);if(i.length===0){let{ciphertext:n,tag:r}=_(e,t,i,a);return{ciphertext:n,tag:r,gpuMs:0,totalMs:0,throughputMBs:0}}let o=K.now(),s=Math.ceil(i.length/4)*4,c=this._ensureSlot(0,s),l=K.now(),u=this._submitAeadSlot(c,e,t,i,a,!1),d=[c.readCtBuf.mapAsync(GPUMapMode.READ,0,s)];u.macState.numBlocks>0&&d.push(c.readMacBuf.mapAsync(GPUMapMode.READ,0,c.macBytes)),await Promise.all(d);let f=new Uint8Array(c.readCtBuf.getMappedRange(0,s).slice(0,i.length));c.readCtBuf.unmap();let p=null;u.macState.numBlocks>0&&(p=new Uint32Array(c.readMacBuf.getMappedRange(0,c.macBytes).slice(0)),c.readMacBuf.unmap());let m=K.now()-l,h=this._foldStripesToTag(u.macState,p,f,a.length),g=K.now()-o;return{ciphertext:f,tag:h,gpuMs:m,totalMs:g,throughputMBs:i.length/(1024*1024)/(g/1e3)}}async aeadDecryptGPU(e,t,n,r,i=new Uint8Array){let a=v(n),o=v(r),s=v(i);if(o.length!==28)throw Error(`Golden AEAD authentication failed: invalid tag length`);if(a.length===0)return H(e,t,a,o,s);let c=Math.ceil(a.length/4)*4,l=this._ensureSlot(0,c),u=this._submitAeadSlot(l,e,t,a,s,!0),d=[l.readCtBuf.mapAsync(GPUMapMode.READ,0,c)];u.macState.numBlocks>0&&d.push(l.readMacBuf.mapAsync(GPUMapMode.READ,0,l.macBytes)),await Promise.all(d);let f=new Uint8Array(l.readCtBuf.getMappedRange(0,c).slice(0,a.length));l.readCtBuf.unmap();let p=null;if(u.macState.numBlocks>0&&(p=new Uint32Array(l.readMacBuf.getMappedRange(0,l.macBytes).slice(0)),l.readMacBuf.unmap()),!V(this._foldStripesToTag(u.macState,p,a,s.length),o))throw f.fill(0),Error(`Golden AEAD authentication failed: MAC mismatch`);return f}async aeadEncryptFramesPingPongGPU(e,t){if(!t.length)return{frames:[],totalMs:0,throughputMBs:0};let n=0,r=0,i=t.map(e=>{let t=v(e.plaintext),i=v(e.aad||new Uint8Array);return n=Math.max(n,Math.ceil(t.length/4)*4),r+=t.length,{nonce12:e.nonce12,pt:t,aad:i}});this._ensureSlot(0,n),this._ensureSlot(1,n);let a=K.now(),o=Array(i.length),s=null,c=async e=>{let t=[e.slot.readCtBuf.mapAsync(GPUMapMode.READ,0,e.paddedByteLen)];e.macState.numBlocks>0&&t.push(e.slot.readMacBuf.mapAsync(GPUMapMode.READ,0,e.slot.macBytes)),await Promise.all(t);let n=new Uint8Array(e.slot.readCtBuf.getMappedRange(0,e.paddedByteLen).slice(0,e.len));e.slot.readCtBuf.unmap();let r=null;e.macState.numBlocks>0&&(r=new Uint32Array(e.slot.readMacBuf.getMappedRange(0,e.slot.macBytes).slice(0)),e.slot.readMacBuf.unmap());let i=this._foldStripesToTag(e.macState,r,n,e.aadLen);o[e.idx]={ciphertext:n,tag:i}};for(let t=0;t<i.length;t++){let n=this._slots[t&1],r=i[t],a=this._submitAeadSlot(n,e,r.nonce12,r.pt,r.aad,!1);s&&await c(s),s={idx:t,slot:n,...a}}s&&await c(s);let l=K.now()-a;return{frames:o,totalMs:l,throughputMBs:r/(1024*1024)/(l/1e3)}}destroy(){for(let e=0;e<this._slots.length;e++){let t=this._slots[e];if(t){for(let e of[t.streamUniBuf,t.macUniBuf,t.inBuf,t.outBuf,t.readCtBuf,t.macOutBuf,t.readMacBuf])e.destroy();this._slots[e]=null}}}};Object.freeze({tier:`crypto-minimal`,backend:`hybrid`,includesDeepLearning:!1,includesHomomorphicEncryption:!1});var ne=Object.freeze({tier:`crypto-minimal`,backend:`webgpu`,includesDeepLearning:!1,includesHomomorphicEncryption:!1});export{z as CRYPTO_SECURITY_TIERS,ne as DISTRIBUTION_META,P as GOLDEN_ARX_IV,L as GOLDEN_MAC_L863_TAG_BYTES,k as GOLDEN_MAC_PHI_MOD_L313,S as GOLDEN_MAC_PHI_MOD_L863,F as GOLDEN_MAC_PRIME_L313,R as GOLDEN_MAC_PRIME_L863,w as GOLDEN_MAC_TAG_BYTES,M as GOLDEN_SPONGE_CAP_IV,te as GoldenAeadWebGPU,B as GoldenCSPRNG,ee as GoldenStreamCipherWebGPU,T as bigIntToFixedBytesLE,E as bytesLEToBigIntRange,I as bytesToUtf8,N as computeGoldenLucasMac,O as computeGoldenLucasMacL863,D as concatBytes,x as ctEqualBit,V as ctEqualBytes,W as ctSelectBytes,C as feedMacChunks,U as fillOsEntropyBytes,g as goldenAead256PqDecrypt,n as goldenAead256PqEncrypt,H as goldenAeadDecrypt,_ as goldenAeadEncrypt,i as goldenArx1024Block,r as goldenArx1024Permute,p as goldenArx1024XorStream,j as goldenArx512Block,e as goldenArx512Permute,A as goldenArx512XorStream,d as goldenRandomBytes,f as goldenSponge1024Hash,m as goldenSponge1024KDF,a as goldenSponge1024Xof,c as goldenSpongeHash,u as goldenSpongeKDF,h as goldenSpongeXof,G as modPowBig,t as readU32LE,y as readU64LE,s as resolveCryptoSecurityTier,v as toUint8Array,b as utf8ToBytes,o as writeU32LE,l as writeU64LE};