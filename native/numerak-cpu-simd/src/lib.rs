//! Numerak Pure-Integer `core::simd` CPU, Multi-Core & WASM `simd128` Accelerator.
//!
//! Single `#![no_std]` Rust core using `#![feature(portable_simd)]` with zero external crates:
//!  - `rns_ntt`: 30-bit Proth RNS Negacyclic NTT (`N = 256 / 4096 / 8192`) + 5-prime BFV tensor
//!  - `arx`: Parallel counter-mode Golden-ARX-512 / ARX-1024 streams + 218-bit `F_{L_313}` Poly-MAC
//!  - `gloat`: Pure-integer `Gloat16` (`uniform_glog`) & `Gloat8` (`swizzle_dyn` register LUT) ALU
//!  - `mwn`: SoA SIMD arbitrary-precision `LIMB_COUNT x u32` `add`, `mul`, and CIOS Montgomery `modMul`
//!  - `pool` (`std`): Zero-dependency persistent P-core thread pool
//!  - `napi_bridge` (`napi`): Zero-copy Node-API v8 `.node` native addon bindings

#![cfg_attr(not(feature = "std"), no_std)]
#![feature(portable_simd)]

pub mod arx;
pub mod fhe_full;
pub mod gloat;
pub mod mwn;
pub mod rns_ntt;
pub mod threshold;

#[cfg(feature = "std")]
pub mod pool;

#[cfg(feature = "napi")]
pub mod napi_bridge;

/// Compile-time optimal `u32` SIMD lane width for the target CPU architecture.
#[cfg(all(target_arch = "x86_64", target_feature = "avx2"))]
pub const DEFAULT_U32_LANES: usize = 8;

#[cfg(not(all(target_arch = "x86_64", target_feature = "avx2")))]
pub const DEFAULT_U32_LANES: usize = 4;

/// Cached `phi mod L_313` constant (precomputed lazily on `std`, on-demand on `no_std`).
#[cfg(feature = "std")]
pub fn cached_phi_mod_l313() -> [u64; 4] {
    use std::sync::OnceLock;
    static PHI_L313: OnceLock<[u64; 4]> = OnceLock::new();
    *PHI_L313.get_or_init(arx::golden_phi_mod_l313)
}

#[cfg(not(feature = "std"))]
pub fn cached_phi_mod_l313() -> [u64; 4] {
    // Exact little-endian u64 limbs of GOLDEN_MAC_PHI_MOD_L313 (computed once on first call)
    static mut CACHED: [u64; 4] = [0; 4];
    unsafe {
        if (CACHED[0] | CACHED[1] | CACHED[2] | CACHED[3]) == 0 {
            CACHED = arx::golden_phi_mod_l313();
        }
        CACHED
    }
}

// ============================================================================
// High-Level Multi-Core (`std`) / Single-Core (`no_std`) Dispatchers
// ============================================================================

/// Runs a batch of `he128`/`he256` forward negacyclic NTTs (`N = 4096` or `N = 8192`).
/// Each polynomial `k` uses prime `prime_indices[k]`. Dispatches across P-cores on `std`.
pub fn he_ntt_forward_batch(
    inputs: &[u32],
    outputs: &mut [u32],
    n: usize,
    prime_indices: &[u32],
) {
    let count = prime_indices.len();
    debug_assert!(inputs.len() >= count * n && outputs.len() >= count * n);

    #[cfg(feature = "std")]
    if count >= 2 && n >= 1024 {
        let in_ptr = inputs.as_ptr() as usize;
        let out_ptr = outputs.as_mut_ptr() as usize;
        pool::global_pool().parallel_for(count, |k| {
            let src = unsafe { core::slice::from_raw_parts((in_ptr as *const u32).add(k * n), n) };
            let dst = unsafe { core::slice::from_raw_parts_mut((out_ptr as *mut u32).add(k * n), n) };
            rns_ntt::he_ntt_forward_cached_simd::<DEFAULT_U32_LANES>(src, dst, n, prime_indices[k] as usize);
        });
        return;
    }

    for k in 0..count {
        rns_ntt::he_ntt_forward_cached_simd::<DEFAULT_U32_LANES>(
            &inputs[k * n..(k + 1) * n],
            &mut outputs[k * n..(k + 1) * n],
            n,
            prime_indices[k] as usize,
        );
    }
}

/// Runs a batch of `he128`/`he256` inverse negacyclic NTTs (`N = 4096` or `N = 8192`).
/// Dispatches across P-cores on `std`.
pub fn he_ntt_inverse_batch(
    inputs: &[u32],
    outputs: &mut [u32],
    n: usize,
    prime_indices: &[u32],
) {
    let count = prime_indices.len();
    debug_assert!(inputs.len() >= count * n && outputs.len() >= count * n);

    #[cfg(feature = "std")]
    if count >= 2 && n >= 1024 {
        let in_ptr = inputs.as_ptr() as usize;
        let out_ptr = outputs.as_mut_ptr() as usize;
        pool::global_pool().parallel_for(count, |k| {
            let src = unsafe { core::slice::from_raw_parts((in_ptr as *const u32).add(k * n), n) };
            let dst = unsafe { core::slice::from_raw_parts_mut((out_ptr as *mut u32).add(k * n), n) };
            rns_ntt::he_ntt_inverse_cached_simd::<DEFAULT_U32_LANES>(src, dst, n, prime_indices[k] as usize);
        });
        return;
    }

    for k in 0..count {
        rns_ntt::he_ntt_inverse_cached_simd::<DEFAULT_U32_LANES>(
            &inputs[k * n..(k + 1) * n],
            &mut outputs[k * n..(k + 1) * n],
            n,
            prime_indices[k] as usize,
        );
    }
}

/// Multi-core (`std`) + SIMD Golden-ARX-512 XOR stream cipher.
pub fn arx512_xor_stream_dispatch(
    key32: &[u8; 32],
    nonce12: &[u8; 12],
    initial_counter: u32,
    input: &[u8],
    output: &mut [u8],
) {
    #[cfg(feature = "std")]
    {
        let n = input.len().min(output.len());
        if n >= 65_536 {
            let threads = pool::global_pool().thread_count();
            if threads > 1 {
                // Partition along 256-byte (`4 * 64B`) SIMD chunk boundaries
                let blocks_per_chunk = ((n / 64 + threads - 1) / threads).max(4);
                let aligned_blocks = (blocks_per_chunk + 3) & !3usize;
                let chunk_bytes = aligned_blocks * 64;
                let num_chunks = (n + chunk_bytes - 1) / chunk_bytes;
                let in_ptr = input.as_ptr() as usize;
                let out_ptr = output.as_mut_ptr() as usize;
                pool::global_pool().parallel_for(num_chunks, |c| {
                    let start = c * chunk_bytes;
                    if start >= n {
                        return;
                    }
                    let len = (n - start).min(chunk_bytes);
                    let ctr = initial_counter.wrapping_add((start / 64) as u32);
                    let src = unsafe { core::slice::from_raw_parts((in_ptr as *const u8).add(start), len) };
                    let dst = unsafe { core::slice::from_raw_parts_mut((out_ptr as *mut u8).add(start), len) };
                    arx::golden_arx512_xor_stream_simd::<DEFAULT_U32_LANES>(key32, nonce12, ctr, src, dst);
                });
                return;
            }
        }
    }
    arx::golden_arx512_xor_stream_simd::<DEFAULT_U32_LANES>(key32, nonce12, initial_counter, input, output);
}

/// Multi-core (`std`) + SIMD Golden-ARX-1024 XOR stream cipher (256-bit PQ).
pub fn arx1024_xor_stream_dispatch(
    key64: &[u8; 64],
    nonce24: &[u8; 24],
    initial_counter: u32,
    input: &[u8],
    output: &mut [u8],
) {
    #[cfg(feature = "std")]
    {
        let n = input.len().min(output.len());
        if n >= 65_536 {
            let threads = pool::global_pool().thread_count();
            if threads > 1 {
                let blocks_per_chunk = ((n / 128 + threads - 1) / threads).max(4);
                let aligned_blocks = (blocks_per_chunk + 3) & !3usize;
                let chunk_bytes = aligned_blocks * 128;
                let num_chunks = (n + chunk_bytes - 1) / chunk_bytes;
                let in_ptr = input.as_ptr() as usize;
                let out_ptr = output.as_mut_ptr() as usize;
                pool::global_pool().parallel_for(num_chunks, |c| {
                    let start = c * chunk_bytes;
                    if start >= n {
                        return;
                    }
                    let len = (n - start).min(chunk_bytes);
                    let ctr = initial_counter.wrapping_add((start / 128) as u32);
                    let src = unsafe { core::slice::from_raw_parts((in_ptr as *const u8).add(start), len) };
                    let dst = unsafe { core::slice::from_raw_parts_mut((out_ptr as *mut u8).add(start), len) };
                    arx::golden_arx1024_xor_stream_simd::<DEFAULT_U32_LANES>(key64, nonce24, ctr, src, dst);
                });
                return;
            }
        }
    }
    arx::golden_arx1024_xor_stream_simd::<DEFAULT_U32_LANES>(key64, nonce24, initial_counter, input, output);
}

/// Multi-core (`std`) + SIMD Gloat16 multiplication dispatch.
pub fn gloat16_mul_dispatch(a: &[u16], b: &[u16], out: &mut [u16]) {
    #[cfg(feature = "std")]
    {
        let n = a.len().min(b.len()).min(out.len());
        if n >= 32_768 {
            let threads = pool::global_pool().thread_count();
            if threads > 1 {
                let chunk = (((n + threads - 1) / threads) + 7) & !7usize;
                let num_chunks = (n + chunk - 1) / chunk;
                let ap = a.as_ptr() as usize;
                let bp = b.as_ptr() as usize;
                let op = out.as_mut_ptr() as usize;
                pool::global_pool().parallel_for(num_chunks, |c| {
                    let start = c * chunk;
                    if start >= n {
                        return;
                    }
                    let len = (n - start).min(chunk);
                    let sa = unsafe { core::slice::from_raw_parts((ap as *const u16).add(start), len) };
                    let sb = unsafe { core::slice::from_raw_parts((bp as *const u16).add(start), len) };
                    let so = unsafe { core::slice::from_raw_parts_mut((op as *mut u16).add(start), len) };
                    gloat::gloat16_mul_slice_simd(sa, sb, so);
                });
                return;
            }
        }
    }
    gloat::gloat16_mul_slice_simd(a, b, out);
}

/// Multi-core (`std`) + SIMD MWN CIOS Montgomery modular multiplication dispatch.
pub fn mwn_mont_mul_cios_dispatch(
    a: &[u32],
    b: &[u32],
    modulus: &[u32],
    out: &mut [u32],
    limb_count: usize,
    batch_count: usize,
) {
    #[cfg(feature = "std")]
    if batch_count >= 128 {
        let threads = pool::global_pool().thread_count();
        if threads > 1 {
            let chunk = (((batch_count + threads - 1) / threads) + 3) & !3usize;
            let num_chunks = (batch_count + chunk - 1) / chunk;
            let ap = a.as_ptr() as usize;
            let bp = b.as_ptr() as usize;
            let op = out.as_mut_ptr() as usize;
            pool::global_pool().parallel_for(num_chunks, |c| {
                let start = c * chunk;
                if start >= batch_count {
                    return;
                }
                let count = (batch_count - start).min(chunk);
                let words = count * limb_count;
                let off = start * limb_count;
                let sa = unsafe { core::slice::from_raw_parts((ap as *const u32).add(off), words) };
                let sb = unsafe { core::slice::from_raw_parts((bp as *const u32).add(off), words) };
                let so = unsafe { core::slice::from_raw_parts_mut((op as *mut u32).add(off), words) };
                mwn::mwn_mont_mul_cios_batch_simd::<DEFAULT_U32_LANES>(sa, sb, modulus, so, limb_count, count);
            });
            return;
        }
    }
    mwn::mwn_mont_mul_cios_batch_simd::<DEFAULT_U32_LANES>(a, b, modulus, out, limb_count, batch_count);
}

// ============================================================================
// Zero-Overhead WASM `simd128` & C-ABI Linear-Memory Exports (0 bytes file BSS)
// ============================================================================

#[cfg(target_arch = "wasm32")]
#[repr(align(64))]
struct AlignedScratch([u8; 4 * 1024 * 1024]);

#[cfg(target_arch = "wasm32")]
static mut WASM_SCRATCH: AlignedScratch = AlignedScratch([0u8; 4 * 1024 * 1024]);

#[cfg(target_arch = "wasm32")]
#[no_mangle]
pub extern "C" fn wasm_scratch_ptr() -> *mut u8 {
    unsafe { core::ptr::addr_of_mut!(WASM_SCRATCH.0).cast::<u8>() }
}

#[cfg(target_arch = "wasm32")]
#[no_mangle]
pub extern "C" fn wasm_scratch_len() -> usize {
    4 * 1024 * 1024
}

#[no_mangle]
pub extern "C" fn numerak_simd_lanes_u32() -> u32 {
    DEFAULT_U32_LANES as u32
}

#[no_mangle]
pub extern "C" fn numerak_min_fhe_ntt_forward(poly_ptr: *mut u32, prime_idx: u32) {
    let poly = unsafe { &mut *(poly_ptr as *mut [u32; 256]) };
    rns_ntt::min_fhe_ntt_forward_inplace(poly, prime_idx as usize);
}

#[no_mangle]
pub extern "C" fn numerak_min_fhe_ntt_inverse(poly_ptr: *mut u32, prime_idx: u32) {
    let poly = unsafe { &mut *(poly_ptr as *mut [u32; 256]) };
    rns_ntt::min_fhe_ntt_inverse_inplace(poly, prime_idx as usize);
}

#[no_mangle]
pub extern "C" fn numerak_min_fhe_bfv_tensor5(in_ptr: *const u32, out_ptr: *mut u32) {
    let flat_in = unsafe { core::slice::from_raw_parts(in_ptr, 4 * 5 * 256) };
    let flat_out = unsafe { core::slice::from_raw_parts_mut(out_ptr, 3 * 5 * 256) };
    rns_ntt::min_fhe_bfv_tensor5_simd(flat_in, flat_out);
}

#[no_mangle]
pub extern "C" fn numerak_min_fhe_mul_full(
    ct_a_ptr: *const u32,
    ct_b_ptr: *const u32,
    rlk_ptr: *const u32,
    ct_out_ptr: *mut u32,
) {
    let ct_a = unsafe { core::slice::from_raw_parts(ct_a_ptr, 1024) };
    let ct_b = unsafe { core::slice::from_raw_parts(ct_b_ptr, 1024) };
    let rlk = unsafe { core::slice::from_raw_parts(rlk_ptr, 6144) };
    let ct_out = unsafe { core::slice::from_raw_parts_mut(ct_out_ptr, 1024) };
    fhe_full::min_fhe_mul_full_simd(ct_a, ct_b, rlk, ct_out);
}

#[no_mangle]
pub extern "C" fn numerak_he_bfv_mul_rns6_full(
    ct_a_ptr: *const u32,
    ct_b_ptr: *const u32,
    rlk6_ptr: *const u32,
    ct_out_ptr: *mut u32,
    n: u32,
    t_mod: u32,
) {
    let nu = n as usize;
    let ct_a = unsafe { core::slice::from_raw_parts(ct_a_ptr, 6 * nu) };
    let ct_b = unsafe { core::slice::from_raw_parts(ct_b_ptr, 6 * nu) };
    let rlk6 = unsafe { core::slice::from_raw_parts(rlk6_ptr, 36 * nu) };
    let ct_out = unsafe { core::slice::from_raw_parts_mut(ct_out_ptr, 6 * nu) };
    fhe_full::he_bfv_mul_rns6_full(ct_a, ct_b, rlk6, ct_out, nu, t_mod);
}

#[no_mangle]
pub extern "C" fn numerak_he_galois_rns6_full(
    ct_in_ptr: *const u32,
    gsk6_ptr: *const u32,
    ct_out_ptr: *mut u32,
    n: u32,
    g_elem: u32,
) {
    let nu = n as usize;
    let ct_in = unsafe { core::slice::from_raw_parts(ct_in_ptr, 6 * nu) };
    let gsk6 = unsafe { core::slice::from_raw_parts(gsk6_ptr, 36 * nu) };
    let ct_out = unsafe { core::slice::from_raw_parts_mut(ct_out_ptr, 6 * nu) };
    fhe_full::he_galois_rns6_full(ct_in, gsk6, ct_out, nu, g_elem);
}

#[no_mangle]
pub extern "C" fn numerak_he_ntt_forward_batch(
    in_ptr: *const u32,
    out_ptr: *mut u32,
    n: u32,
    prime_indices_ptr: *const u32,
    count: u32,
) {
    let n_u = n as usize;
    let cnt = count as usize;
    let inputs = unsafe { core::slice::from_raw_parts(in_ptr, cnt * n_u) };
    let outputs = unsafe { core::slice::from_raw_parts_mut(out_ptr, cnt * n_u) };
    let pidxs = unsafe { core::slice::from_raw_parts(prime_indices_ptr, cnt) };
    he_ntt_forward_batch(inputs, outputs, n_u, pidxs);
}

#[no_mangle]
pub extern "C" fn numerak_he_ntt_inverse_batch(
    in_ptr: *const u32,
    out_ptr: *mut u32,
    n: u32,
    prime_indices_ptr: *const u32,
    count: u32,
) {
    let n_u = n as usize;
    let cnt = count as usize;
    let inputs = unsafe { core::slice::from_raw_parts(in_ptr, cnt * n_u) };
    let outputs = unsafe { core::slice::from_raw_parts_mut(out_ptr, cnt * n_u) };
    let pidxs = unsafe { core::slice::from_raw_parts(prime_indices_ptr, cnt) };
    he_ntt_inverse_batch(inputs, outputs, n_u, pidxs);
}

#[no_mangle]
pub extern "C" fn numerak_arx512_xor_stream(
    key32_ptr: *const u8,
    nonce12_ptr: *const u8,
    counter: u32,
    in_ptr: *const u8,
    out_ptr: *mut u8,
    len: u32,
) {
    let key32 = unsafe { &*(key32_ptr as *const [u8; 32]) };
    let nonce12 = unsafe { &*(nonce12_ptr as *const [u8; 12]) };
    let inp = unsafe { core::slice::from_raw_parts(in_ptr, len as usize) };
    let out = unsafe { core::slice::from_raw_parts_mut(out_ptr, len as usize) };
    arx512_xor_stream_dispatch(key32, nonce12, counter, inp, out);
}

#[no_mangle]
pub extern "C" fn numerak_arx1024_xor_stream(
    key64_ptr: *const u8,
    nonce24_ptr: *const u8,
    counter: u32,
    in_ptr: *const u8,
    out_ptr: *mut u8,
    len: u32,
) {
    let key64 = unsafe { &*(key64_ptr as *const [u8; 64]) };
    let nonce24 = unsafe { &*(nonce24_ptr as *const [u8; 24]) };
    let inp = unsafe { core::slice::from_raw_parts(in_ptr, len as usize) };
    let out = unsafe { core::slice::from_raw_parts_mut(out_ptr, len as usize) };
    arx1024_xor_stream_dispatch(key64, nonce24, counter, inp, out);
}

#[no_mangle]
pub extern "C" fn numerak_lucas_mac_l313(
    otk_ptr: *const u8,
    otk_len: u32,
    aad_ptr: *const u8,
    aad_len: u32,
    ct_ptr: *const u8,
    ct_len: u32,
    out_tag28_ptr: *mut u8,
) {
    let otk = unsafe { core::slice::from_raw_parts(otk_ptr, otk_len as usize) };
    let aad = unsafe { core::slice::from_raw_parts(aad_ptr, aad_len as usize) };
    let ct = unsafe { core::slice::from_raw_parts(ct_ptr, ct_len as usize) };
    let phi = cached_phi_mod_l313();
    let tag = arx::compute_golden_lucas_mac_l313(otk, aad, ct, &phi);
    let out = unsafe { core::slice::from_raw_parts_mut(out_tag28_ptr, 28) };
    out.copy_from_slice(&tag);
}

#[no_mangle]
pub extern "C" fn numerak_gloat16_mul(a_ptr: *const u16, b_ptr: *const u16, out_ptr: *mut u16, len: u32) {
    let n = len as usize;
    let a = unsafe { core::slice::from_raw_parts(a_ptr, n) };
    let b = unsafe { core::slice::from_raw_parts(b_ptr, n) };
    let out = unsafe { core::slice::from_raw_parts_mut(out_ptr, n) };
    gloat16_mul_dispatch(a, b, out);
}

#[no_mangle]
pub extern "C" fn numerak_gloat16_div(a_ptr: *const u16, b_ptr: *const u16, out_ptr: *mut u16, len: u32) {
    let n = len as usize;
    let a = unsafe { core::slice::from_raw_parts(a_ptr, n) };
    let b = unsafe { core::slice::from_raw_parts(b_ptr, n) };
    let out = unsafe { core::slice::from_raw_parts_mut(out_ptr, n) };
    gloat::gloat16_div_slice_simd(a, b, out);
}

#[no_mangle]
pub extern "C" fn numerak_gloat16_sqrt(a_ptr: *const u16, out_ptr: *mut u16, len: u32) {
    let n = len as usize;
    let a = unsafe { core::slice::from_raw_parts(a_ptr, n) };
    let out = unsafe { core::slice::from_raw_parts_mut(out_ptr, n) };
    gloat::gloat16_sqrt_slice_simd(a, out);
}

#[no_mangle]
pub extern "C" fn numerak_gloat16_rsqrt(a_ptr: *const u16, out_ptr: *mut u16, len: u32) {
    let n = len as usize;
    let a = unsafe { core::slice::from_raw_parts(a_ptr, n) };
    let out = unsafe { core::slice::from_raw_parts_mut(out_ptr, n) };
    gloat::gloat16_rsqrt_slice_simd(a, out);
}

#[no_mangle]
pub extern "C" fn numerak_gloat16_add(
    a_ptr: *const u16,
    b_ptr: *const u16,
    out_ptr: *mut u16,
    len: u32,
    p_subrungs: u32,
    phi_plus_ptr: *const i32,
    phi_minus_ptr: *const i32,
    lut_len: u32,
) {
    let n = len as usize;
    let ll = lut_len as usize;
    let a = unsafe { core::slice::from_raw_parts(a_ptr, n) };
    let b = unsafe { core::slice::from_raw_parts(b_ptr, n) };
    let out = unsafe { core::slice::from_raw_parts_mut(out_ptr, n) };
    let pp = unsafe { core::slice::from_raw_parts(phi_plus_ptr, ll) };
    let pm = unsafe { core::slice::from_raw_parts(phi_minus_ptr, ll) };
    gloat::gloat16_add_uniform_slice_simd(a, b, out, p_subrungs, pp, pm);
}

#[no_mangle]
pub extern "C" fn numerak_gloat8_mul(a_ptr: *const u8, b_ptr: *const u8, out_ptr: *mut u8, len: u32) {
    let n = len as usize;
    let a = unsafe { core::slice::from_raw_parts(a_ptr, n) };
    let b = unsafe { core::slice::from_raw_parts(b_ptr, n) };
    let out = unsafe { core::slice::from_raw_parts_mut(out_ptr, n) };
    gloat::gloat8_mul_slice_simd(a, b, out);
}

#[no_mangle]
pub extern "C" fn numerak_gloat8_add_pos_swizzle(
    a_ptr: *const u8,
    b_ptr: *const u8,
    out_ptr: *mut u8,
    len: u32,
) {
    let n = len as usize;
    let a = unsafe { core::slice::from_raw_parts(a_ptr, n) };
    let b = unsafe { core::slice::from_raw_parts(b_ptr, n) };
    let out = unsafe { core::slice::from_raw_parts_mut(out_ptr, n) };
    gloat::gloat8_add_pos_swizzle_slice_simd(a, b, out);
}

#[no_mangle]
pub extern "C" fn numerak_mwn_add_batch(
    a_ptr: *const u32,
    b_ptr: *const u32,
    out_ptr: *mut u32,
    limb_count: u32,
    batch_count: u32,
) {
    let l = limb_count as usize;
    let cnt = batch_count as usize;
    let a = unsafe { core::slice::from_raw_parts(a_ptr, cnt * l) };
    let b = unsafe { core::slice::from_raw_parts(b_ptr, cnt * l) };
    let out = unsafe { core::slice::from_raw_parts_mut(out_ptr, cnt * l) };
    mwn::mwn_add_batch_simd::<DEFAULT_U32_LANES>(a, b, out, l, cnt);
}

#[no_mangle]
pub extern "C" fn numerak_mwn_mul_batch(
    a_ptr: *const u32,
    b_ptr: *const u32,
    out_ptr: *mut u32,
    limb_count: u32,
    batch_count: u32,
) {
    let l = limb_count as usize;
    let cnt = batch_count as usize;
    let a = unsafe { core::slice::from_raw_parts(a_ptr, cnt * l) };
    let b = unsafe { core::slice::from_raw_parts(b_ptr, cnt * l) };
    let out = unsafe { core::slice::from_raw_parts_mut(out_ptr, cnt * l * 2) };
    mwn::mwn_mul_batch_simd::<DEFAULT_U32_LANES>(a, b, out, l, cnt);
}

#[no_mangle]
pub extern "C" fn numerak_mwn_mont_mul_cios_batch(
    a_ptr: *const u32,
    b_ptr: *const u32,
    mod_ptr: *const u32,
    out_ptr: *mut u32,
    limb_count: u32,
    batch_count: u32,
) {
    let l = limb_count as usize;
    let cnt = batch_count as usize;
    let a = unsafe { core::slice::from_raw_parts(a_ptr, cnt * l) };
    let b = unsafe { core::slice::from_raw_parts(b_ptr, cnt * l) };
    let m = unsafe { core::slice::from_raw_parts(mod_ptr, l) };
    let out = unsafe { core::slice::from_raw_parts_mut(out_ptr, cnt * l) };
    mwn_mont_mul_cios_dispatch(a, b, m, out, l, cnt);
}

#[no_mangle]
pub extern "C" fn numerak_he_rns3_lagrange_scale_share(
    share_ptr: *const u32,
    lambda0: u32,
    lambda1: u32,
    lambda2: u32,
    out_ptr: *mut u32,
    n: u32,
) {
    let nu = n as usize;
    let share = unsafe { core::slice::from_raw_parts(share_ptr, 3 * nu) };
    let out = unsafe { core::slice::from_raw_parts_mut(out_ptr, 3 * nu) };
    threshold::he_rns3_lagrange_scale_share_simd(share, [lambda0, lambda1, lambda2], out, nu);
}

#[no_mangle]
pub extern "C" fn numerak_he_rns3_poly_mul_acc(
    a_ptr: *const u32,
    b_hat_ptr: *const u32,
    add_ptr: *const u32,
    has_add: u32,
    negate_prod: u32,
    out_ptr: *mut u32,
    n: u32,
) {
    let nu = n as usize;
    let a = unsafe { core::slice::from_raw_parts(a_ptr, 3 * nu) };
    let bh = unsafe { core::slice::from_raw_parts(b_hat_ptr, 3 * nu) };
    let add_opt = if has_add != 0 {
        Some(unsafe { core::slice::from_raw_parts(add_ptr, 3 * nu) })
    } else {
        None
    };
    let out = unsafe { core::slice::from_raw_parts_mut(out_ptr, 3 * nu) };
    threshold::he_rns3_poly_mul_acc_simd(a, bh, add_opt, negate_prod != 0, out, nu);
}

#[no_mangle]
pub extern "C" fn numerak_he_threshold_refresh_share(
    ct_a_ptr: *const u32,
    s_tilde_hat_ptr: *const u32,
    smudge_lo_ptr: *const u32,
    smudge_hi_ptr: *const i32,
    mask_r_ptr: *const i32,
    out_h_ptr: *mut u32,
    n: u32,
    t_mod: u32,
) {
    let nu = n as usize;
    let ct_a = unsafe { core::slice::from_raw_parts(ct_a_ptr, 3 * nu) };
    let s_hat = unsafe { core::slice::from_raw_parts(s_tilde_hat_ptr, 3 * nu) };
    let slo = unsafe { core::slice::from_raw_parts(smudge_lo_ptr, nu) };
    let shi = unsafe { core::slice::from_raw_parts(smudge_hi_ptr, nu) };
    let rm = unsafe { core::slice::from_raw_parts(mask_r_ptr, nu) };
    let out_h = unsafe { core::slice::from_raw_parts_mut(out_h_ptr, 3 * nu) };
    threshold::he_threshold_refresh_share_simd(ct_a, s_hat, slo, shi, rm, out_h, nu, t_mod);
}

#[no_mangle]
pub extern "C" fn numerak_he_threshold_aggregate_blinded_decode(
    ct_b_ptr: *const u32,
    share_h_ptr: *const u32,
    share_count: u32,
    out_m_ptr: *mut u32,
    n: u32,
    t_mod: u32,
) {
    let nu = n as usize;
    let sc = share_count as usize;
    let ct_b = unsafe { core::slice::from_raw_parts(ct_b_ptr, 3 * nu) };
    let shares = unsafe { core::slice::from_raw_parts(share_h_ptr, sc * 3 * nu) };
    let out_m = unsafe { core::slice::from_raw_parts_mut(out_m_ptr, nu) };
    threshold::he_threshold_aggregate_blinded_decode(ct_b, shares, sc, out_m, nu, t_mod);
}

#[no_mangle]
pub extern "C" fn numerak_wrap_relay_hop_arx512(
    next_band_lo: u32,
    next_band_hi: u32,
    route_tag_ptr: *const u8,
    inner_flags: u32,
    inner_ptr: *const u8,
    inner_len: u32,
    hop_key_ptr: *const u8,
    nonce12_ptr: *const u8,
    out_ptr: *mut u8,
    out_cap: u32,
) -> u32 {
    let next_band_id = (next_band_lo as u64) | ((next_band_hi as u64) << 32);
    let route_tag = unsafe { &*(route_tag_ptr as *const [u8; 8]) };
    let inner = unsafe { core::slice::from_raw_parts(inner_ptr, inner_len as usize) };
    let key = unsafe { &*(hop_key_ptr as *const [u8; 32]) };
    let nonce = unsafe { &*(nonce12_ptr as *const [u8; 12]) };
    let out = unsafe { core::slice::from_raw_parts_mut(out_ptr, out_cap as usize) };
    match threshold::wrap_relay_hop_arx512(next_band_id, route_tag, inner_flags, inner, key, nonce, out) {
        Ok(written) => written as u32,
        Err(_) => 0,
    }
}

#[no_mangle]
pub extern "C" fn numerak_peel_relay_hop_arx512(
    env_ptr: *const u8,
    env_len: u32,
    hop_key_ptr: *const u8,
    out_meta20_ptr: *mut u8,
    out_inner_ptr: *mut u8,
    out_inner_cap: u32,
) -> u32 {
    let env = unsafe { core::slice::from_raw_parts(env_ptr, env_len as usize) };
    let key = unsafe { &*(hop_key_ptr as *const [u8; 32]) };
    let meta20 = unsafe { core::slice::from_raw_parts_mut(out_meta20_ptr, 20) };
    let inner = unsafe { core::slice::from_raw_parts_mut(out_inner_ptr, out_inner_cap as usize) };
    match threshold::peel_relay_hop_arx512(env, key, inner) {
        Ok(peeled) => {
            meta20[0..8].copy_from_slice(&peeled.next_band_id.to_le_bytes());
            meta20[8..16].copy_from_slice(&peeled.next_lattice_route_tag);
            meta20[16..20].copy_from_slice(&peeled.inner_flags.to_le_bytes());
            (peeled.inner_len as u32) | 0x8000_0000
        }
        Err(_) => 0,
    }
}

#[cfg(not(feature = "std"))]
#[panic_handler]
fn panic_handler(_info: &core::panic::PanicInfo) -> ! {
    loop {}
}

#[cfg(all(test, feature = "std"))]
mod tests {
    use super::*;

    #[test]
    fn min_fhe_ntt_roundtrip_all_5_primes() {
        for prime_idx in 0..5 {
            let p = rns_ntt::MIN_FHE_PRIMES[prime_idx];
            let mut orig = [0u32; 256];
            for i in 0..256 {
                orig[i] = ((i as u32).wrapping_mul(233) + (prime_idx as u32) * 89 + 13) % p;
            }
            let mut work = orig;
            rns_ntt::min_fhe_ntt_forward_inplace(&mut work, prime_idx);
            rns_ntt::min_fhe_ntt_inverse_inplace(&mut work, prime_idx);
            assert_eq!(work, orig, "min_fhe inv(fwd) failed for prime {}", prime_idx);
        }
    }

    #[test]
    fn he_ntt_roundtrip_4096_and_8192_multicore() {
        for &n in &[4096usize, 8192usize] {
            let prime_indices = [0u32, 1, 2, 3, 4, 5, 6];
            let mut orig = vec![0u32; 7 * n];
            for l in 0..7 {
                let (p, _) = rns_ntt::he_prime_and_root(n, l);
                for i in 0..n {
                    orig[l * n + i] = ((i as u32).wrapping_mul(377) + (l as u32) * 144 + 21) % p;
                }
            }
            let mut fwd = vec![0u32; 7 * n];
            let mut back = vec![0u32; 7 * n];
            he_ntt_forward_batch(&orig, &mut fwd, n, &prime_indices);
            he_ntt_inverse_batch(&fwd, &mut back, n, &prime_indices);
            assert_eq!(back, orig, "he_ntt inv(fwd) failed for N={}", n);
        }
    }

    #[test]
    fn arx512_and_arx1024_roundtrip_and_phi_l313_identity() {
        let key32 = [0x5Au8; 32];
        let nonce12 = [0xA5u8; 12];
        let plain: Vec<u8> = (0..131_072).map(|i| (i * 37 + 11) as u8).collect();
        let mut ct = vec![0u8; plain.len()];
        let mut pt = vec![0u8; plain.len()];
        arx512_xor_stream_dispatch(&key32, &nonce12, 1, &plain, &mut ct);
        arx512_xor_stream_dispatch(&key32, &nonce12, 1, &ct, &mut pt);
        assert_eq!(pt, plain);

        let key64 = [0x3Cu8; 64];
        let nonce24 = [0xC3u8; 24];
        arx1024_xor_stream_dispatch(&key64, &nonce24, 1, &plain, &mut ct);
        arx1024_xor_stream_dispatch(&key64, &nonce24, 1, &ct, &mut pt);
        assert_eq!(pt, plain);

        // Verify phi^2 === phi + 1 (mod L_313)
        let phi = cached_phi_mod_l313();
        let phi_sq = arx::mul_mod_l313(&phi, &phi);
        let phi_p1 = arx::add_mod_l313(&phi, &[1, 0, 0, 0]);
        assert_eq!(phi_sq, phi_p1, "phi^2 must equal phi + 1 mod L_313");
    }

    #[test]
    fn gloat16_and_gloat8_simd_identities() {
        // Test Gloat16 exact identities: x * (1/x) == 1, sqrt(x)^2 == x, x * 0 == 0, x / 0 == NaR
        let vals: [u16; 8] = [0x4000, 0x4100, 0x4550, 0x3A20, 0xC100, 0x0000, 0x8000, 0x5234];
        let mut div_self = [0u16; 8];
        gloat::gloat16_div_slice_simd(&vals, &vals, &mut div_self);
        for i in 0..5 {
            assert_eq!(div_self[i], 0x4000, "x/x must equal +1.0 (0x4000) for finite non-zero lane {}", i);
        }
        assert_eq!(div_self[5], 0x8000); // 0 / 0 = NaR
        assert_eq!(div_self[6], 0x8000); // NaR / NaR = NaR
        assert_eq!(div_self[7], 0x4000);

        // Gloat8 swizzle_dyn: phi^0 + phi^0 = 2 ~ phi^1.44 (offset +6 rungs from 0x40 -> 0x46)
        let a8 = [0x40u8; 16];
        let mut out8 = [0u8; 16];
        gloat::gloat8_add_pos_swizzle_slice_simd(&a8, &a8, &mut out8);
        assert_eq!(out8, [0x46u8; 16]);
    }

    #[test]
    fn mwn_cios_montgomery_batch_exactness() {
        // Modulus = secp256k1 prime p = 2^256 - 2^32 - 977
        let mod_p: [u32; 8] = [
            0xFFFF_FC2F, 0xFFFF_FFFE, 0xFFFF_FFFF, 0xFFFF_FFFF,
            0xFFFF_FFFF, 0xFFFF_FFFF, 0xFFFF_FFFF, 0xFFFF_FFFF,
        ];
        // Multiply (1 * R mod p) by (a * R mod p) in Montgomery form -> should equal a * R mod p
        // R mod p = 2^32 + 977 = [977, 1, 0, 0, 0, 0, 0, 0]
        let r_mod_p: [u32; 8] = [977, 1, 0, 0, 0, 0, 0, 0];
        let batch = 16usize;
        let mut a = vec![0u32; batch * 8];
        let mut b = vec![0u32; batch * 8];
        for k in 0..batch {
            for l in 0..8 {
                a[k * 8 + l] = if l < 7 { (k as u32 + 3) * 1597 + l as u32 * 89 } else { 0x1234_5678 };
                b[k * 8 + l] = r_mod_p[l];
            }
        }
        let mut out = vec![0u32; batch * 8];
        mwn_mont_mul_cios_dispatch(&a, &b, &mod_p, &mut out, 8, batch);
        // MontMul(a, R mod p) = a * R * R^-1 = a mod p == a
        assert_eq!(out, a);
    }

    #[test]
    fn fhe_full_kernels_trivial_plaintext_identities() {
        // 1. min_fhe_mul_full_simd: zero-key noiseless BFV ciphertext (a = 0, b = delta * m)
        //    Product of mA = 7 and mB = -11 should scale back to delta * (-77) (mod Q) with zero relin needed.
        let q0 = rns_ntt::MIN_FHE_PRIMES[0] as u64;
        let q1 = rns_ntt::MIN_FHE_PRIMES[1] as u64;
        let q_tot = q0 * q1;
        let t = 65537u64;
        let delta = q_tot / t;
        let mut ct_a = [0u32; 1024];
        let mut ct_b = [0u32; 1024];
        let rlk = [0u32; 6144];
        let m_a: u64 = 7;
        let m_b: u64 = t - 11; // -11 mod t
        let dm_a = ((m_a as u128 * delta as u128) % q_tot as u128) as u64;
        let dm_b = ((m_b as u128 * delta as u128) % q_tot as u128) as u64;
        ct_a[512] = (dm_a % q0) as u32;
        ct_a[768] = (dm_a % q1) as u32;
        ct_b[512] = (dm_b % q0) as u32;
        ct_b[768] = (dm_b % q1) as u32;
        let mut ct_out = [0u32; 1024];
        fhe_full::min_fhe_mul_full_simd(&ct_a, &ct_b, &rlk, &mut ct_out);
        // Reconstruct b[0] mod Q and decrypt round(t * b / Q) mod t
        let r0 = ct_out[512];
        let r1 = ct_out[768];
        let inv01 = rns_ntt::pow_mod_u32((q0 % q1) as u32, (q1 - 2) as u32, q1 as u32);
        let diff = if r1 >= r0 { r1 - r0 } else { r1 + q1 as u32 - r0 };
        let u = rns_ntt::mul_mod_u32(diff, inv01, q1 as u32);
        let phase = (r0 as u128) + (u as u128) * (q0 as u128);
        let dec = ((phase * t as u128 + (q_tot as u128 / 2)) / q_tot as u128) % t as u128;
        assert_eq!(dec as u64, t - 77, "min_fhe_mul_full_simd noiseless 7 * (-11) failed");

        // 2. he_bfv_mul_rns6_full & he_galois_rns6_full at N = 4096 and N = 8192
        for &(n, t_mod) in &[(4096usize, 40961u32), (8192usize, 163841u32)] {
            let q90_0 = rns_ntt::RNS7_PRIMES_4096[0].0 as u128;
            let q90_1 = rns_ntt::RNS7_PRIMES_4096[1].0 as u128;
            let q90_2 = rns_ntt::RNS7_PRIMES_4096[2].0 as u128;
            let q90 = q90_0 * q90_1 * q90_2;
            let delta90 = (q90 + (t_mod as u128 / 2)) / t_mod as u128;
            let mut ha = vec![0u32; 6 * n];
            let mut hb = vec![0u32; 6 * n];
            let h_rlk = vec![0u32; 36 * n];
            let mut h_out = vec![0u32; 6 * n];
            // Put constant polynomials 13 and -19 into b[0] (a = 0)
            let val_a = (13u128 * delta90) % q90;
            let val_b = q90 - ((19u128 * delta90) % q90);
            ha[3 * n] = (val_a % q90_0) as u32;
            ha[4 * n] = (val_a % q90_1) as u32;
            ha[5 * n] = (val_a % q90_2) as u32;
            hb[3 * n] = (val_b % q90_0) as u32;
            hb[4 * n] = (val_b % q90_1) as u32;
            hb[5 * n] = (val_b % q90_2) as u32;

            fhe_full::he_bfv_mul_rns6_full(&ha, &hb, &h_rlk, &mut h_out, n, t_mod);
            // Reconstruct b[0] mod Q90 via 3-limb Garner CRT and verify exact BFV decryption == -247 mod t_mod
            let r0 = h_out[3 * n];
            let r1 = h_out[4 * n];
            let r2 = h_out[5 * n];
            let q0u = q90_0 as u32;
            let q1u = q90_1 as u32;
            let q2u = q90_2 as u32;
            let inv01 = rns_ntt::pow_mod_u32(q0u % q1u, q1u - 2, q1u);
            let inv02 = rns_ntt::pow_mod_u32(q0u % q2u, q2u - 2, q2u);
            let inv12 = rns_ntt::pow_mod_u32(q1u % q2u, q2u - 2, q2u);
            let d0 = r0;
            let d1 = rns_ntt::mul_mod_u32(if r1 >= d0 { r1 - d0 } else { r1 + q1u - d0 }, inv01, q1u);
            let t2 = rns_ntt::mul_mod_u32(
                if r2 >= (d0 % q2u) { r2 - (d0 % q2u) } else { r2 + q2u - (d0 % q2u) },
                inv02,
                q2u,
            );
            let d2 = rns_ntt::mul_mod_u32(
                if t2 >= (d1 % q2u) { t2 - (d1 % q2u) } else { t2 + q2u - (d1 % q2u) },
                inv12,
                q2u,
            );
            let phase = (d0 as u128) + (d1 as u128) * q90_0 + (d2 as u128) * (q90_0 * q90_1);
            let dec = ((phase * (t_mod as u128) + (q90 >> 1)) / q90) % (t_mod as u128);
            assert_eq!(dec as u32, t_mod - 247, "he_bfv_mul_rns6_full noiseless 13 * (-19) failed for N={}", n);

            // Galois rotation of X^1 with g = 5 maps coeff 1 -> coeff 5 (with a = 0 -> bRot exact)
            let mut ct_gal_in = vec![0u32; 6 * n];
            ct_gal_in[3 * n + 1] = 12345;
            ct_gal_in[4 * n + 1] = 23456;
            ct_gal_in[5 * n + 1] = 34567;
            let mut ct_gal_out = vec![0u32; 6 * n];
            fhe_full::he_galois_rns6_full(&ct_gal_in, &h_rlk, &mut ct_gal_out, n, 5);
            assert_eq!(ct_gal_out[3 * n + 5], 12345);
            assert_eq!(ct_gal_out[4 * n + 5], 23456);
            assert_eq!(ct_gal_out[5 * n + 5], 34567);
        }
    }

    #[test]
    fn pool_epoch_barrier_stress_test() {
        use std::sync::atomic::{AtomicUsize, Ordering};
        let p = pool::global_pool();
        let totals = [2usize, 6, 7, 12, 16, 18, 21, 28, 3, 1];
        for round in 0..2000usize {
            let total = totals[round % totals.len()];
            let hits: Vec<AtomicUsize> = (0..total).map(|_| AtomicUsize::new(0)).collect();
            p.parallel_for(total, |idx| {
                hits[idx].fetch_add(1, Ordering::Relaxed);
            });
            for (idx, h) in hits.iter().enumerate() {
                assert_eq!(h.load(Ordering::Relaxed), 1, "round {} idx {} missed or duplicated", round, idx);
            }
            // Periodically pause briefly so workers transition spin -> condvar sleep -> wake
            if round % 400 == 399 {
                std::thread::sleep(std::time::Duration::from_millis(2));
            }
        }
    }

    #[test]
    fn threshold_band_frame_and_relay_hop_roundtrip() {
        let header = threshold::BandFrameHeader {
            version_flags: threshold::BAND_FLAG_OPAQUE_RELAY | threshold::BAND_FLAG_SEALED,
            msg_kind: threshold::BAND_MSG_REFRESH_SHARE,
            band_id: 0x0011_2233_4455_6677,
            epoch_id: 42,
            session_id: 0xDEAD_BEEF_CAFE_BABE,
            frag_index: 3,
            frag_count: 12,
            payload_len: 0,
            hop_ttl: 5,
            role_hint: threshold::NODE_ROLE_COMMITTEE | threshold::NODE_ROLE_EPHEMERAL_ROUTER,
            lattice_route_tag: [1, 2, 3, 5, 8, 13, 21, 34],
        };
        let payload = b"opaque-threshold-refresh-share-fragment";
        let pad_seed = [0x5Au8; 32];
        let mut frame = [0u8; threshold::NUMERAK_BAND_FRAME_BYTES];
        threshold::encode_band_frame(&header, payload, &pad_seed, &mut frame).unwrap();
        assert_eq!(frame.len(), 1200);
        assert!(frame.len() <= threshold::NUMERAK_IPV6_UDP_SAFE_PAYLOAD);

        let (dec_hdr, dec_pay) = threshold::decode_band_frame(&frame).unwrap();
        assert_eq!(dec_hdr.band_id, header.band_id);
        assert_eq!(dec_hdr.epoch_id, header.epoch_id);
        assert_eq!(dec_hdr.session_id, header.session_id);
        assert_eq!(dec_hdr.frag_index, 3);
        assert_eq!(dec_hdr.frag_count, 12);
        assert_eq!(dec_hdr.lattice_route_tag, header.lattice_route_tag);
        assert_eq!(dec_pay, payload);

        // Onion relay hop wrap + peel + tamper rejection
        let hop_key = [0x33u8; 32];
        let nonce = [0x77u8; 12];
        let next_tag = [9, 8, 7, 6, 5, 4, 3, 2];
        let mut env = vec![0u8; 512];
        let written = threshold::wrap_relay_hop_arx512(
            987654321,
            &next_tag,
            0xA5,
            payload,
            &hop_key,
            &nonce,
            &mut env,
        )
        .unwrap();
        let mut peeled_inner = vec![0u8; 256];
        let peeled =
            threshold::peel_relay_hop_arx512(&env[..written], &hop_key, &mut peeled_inner).unwrap();
        assert_eq!(peeled.next_band_id, 987654321);
        assert_eq!(peeled.next_lattice_route_tag, next_tag);
        assert_eq!(peeled.inner_flags, 0xA5);
        assert_eq!(&peeled_inner[..peeled.inner_len], payload);

        // Single bit flip in envelope ciphertext must fail constant-time MAC check
        env[55] ^= 0x01;
        assert_eq!(
            threshold::peel_relay_hop_arx512(&env[..written], &hop_key, &mut peeled_inner),
            Err(threshold::ERR_AUTH_FAILED)
        );
    }

    #[test]
    fn threshold_shamir_3of5_refresh_and_blinded_decode_exact() {
        // Test exact 3-of-5 Shamir threshold refresh across both N = 4096 (128-bit) and N = 8192 (256-bit)
        for &(n, t_mod) in &[(4096usize, 40961u32), (8192usize, 163841u32)] {
            let delta = threshold::delta90_limbs_for_t(t_mod);
            let q = threshold::Q90_LIMBS;

            // Secret key S in {-1, 0, 1}
            let mut s_limbs = vec![0u32; 3 * n];
            for i in 0..n {
                let sv: i32 = match i % 5 {
                    0 => 1,
                    1 => -1,
                    _ => 0,
                };
                for l in 0..3 {
                    s_limbs[l * n + i] = if sv < 0 { (q[l] as i32 + sv) as u32 } else { sv as u32 };
                }
            }
            let mut s_hat = vec![0u32; 3 * n];
            let pidxs = [0u32, 1u32, 2u32];
            he_ntt_forward_batch(&s_limbs, &mut s_hat, n, &pidxs);

            // Split S into 5 Shamir shares of threshold t = 3 (degree-2 polynomial per coeff & limb)
            let mut shares = vec![vec![0u32; 3 * n]; 5];
            for l in 0..3 {
                let ql = q[l] as u64;
                for i in 0..n {
                    let c0 = s_limbs[l * n + i] as u64;
                    let c1 = (((i as u64) * 2654435761 + (l as u64) * 97 + 11) % ql) as u64;
                    let c2 = (((i as u64) * 1597334677 + (l as u64) * 53 + 29) % ql) as u64;
                    for peer_idx in 0..5usize {
                        let x = (peer_idx + 1) as u64;
                        let val = (c0 + c1 * x + c2 * x * x) % ql;
                        shares[peer_idx][l * n + i] = val as u32;
                    }
                }
            }

            // Build noisy ciphertext (a, b = a*S + e_old + Delta*m)
            let mut ct_a = vec![0u32; 3 * n];
            let mut msg = vec![0u32; n];
            let mut noise_plus_dm = vec![0u32; 3 * n];
            for i in 0..n {
                msg[i] = ((i as u32 * 37 + 19) % t_mod) as u32;
                let e_old: i64 = ((i as i64 % 2001) - 1000) * 1_000_000; // ~30-bit old circuit noise
                for l in 0..3 {
                    ct_a[l * n + i] = ((i as u32).wrapping_mul(1103515245).wrapping_add(12345 + l as u32 * 999)) % q[l];
                    let dm = rns_ntt::mul_mod_u32(msg[i], delta[l], q[l]);
                    let em = e_old.rem_euclid(q[l] as i64) as u32;
                    let mut v = dm + em;
                    if v >= q[l] { v -= q[l]; }
                    noise_plus_dm[l * n + i] = v;
                }
            }
            let mut ct_b = vec![0u32; 3 * n];
            threshold::he_rns3_poly_mul_acc_simd(&ct_a, &s_hat, Some(&noise_plus_dm), false, &mut ct_b, n);

            // Pick non-contiguous 3-of-5 active subset: peers {2, 4, 5}
            let active_ids = [2u32, 4u32, 5u32];
            let mut share_h_flat = vec![0u32; 3 * 3 * n];
            let mut sum_masks = vec![0i64; n];
            let half_t = (t_mod / 2) as i32;

            for (slot, &pid) in active_ids.iter().enumerate() {
                let lam = threshold::rns3_lagrange_coeffs(&active_ids, pid);
                let mut s_tilde = vec![0u32; 3 * n];
                threshold::he_rns3_lagrange_scale_share_simd(&shares[(pid - 1) as usize], lam, &mut s_tilde, n);
                let mut s_tilde_hat = vec![0u32; 3 * n];
                he_ntt_forward_batch(&s_tilde, &mut s_tilde_hat, n, &pidxs);

                // Generate 54-bit smudging noise + random centered masks r_j
                let mut smudge_lo = vec![0u32; n];
                let mut smudge_hi = vec![0i32; n];
                let mut mask_r = vec![0i32; n];
                for i in 0..n {
                    let raw = (((i as u64).wrapping_mul(6364136223846793005).wrapping_add(pid as u64 * 1442695040888963407)) >> 10) as i64;
                    let signed_e = raw - (1i64 << 53); // 54-bit signed smudging noise
                    smudge_lo[i] = (signed_e as u64 & 0xffff_ffff) as u32;
                    smudge_hi[i] = (signed_e >> 32) as i32;
                    let r_val = (((i as i32 * 131 + pid as i32 * 997) % (t_mod as i32)) - half_t) % half_t;
                    mask_r[i] = r_val;
                    sum_masks[i] += r_val as i64;
                }

                threshold::he_threshold_refresh_share_simd(
                    &ct_a,
                    &s_tilde_hat,
                    &smudge_lo,
                    &smudge_hi,
                    &mask_r,
                    &mut share_h_flat[slot * 3 * n..(slot + 1) * 3 * n],
                    n,
                    t_mod,
                );
            }

            let mut m_tilde = vec![0u32; n];
            threshold::he_threshold_aggregate_blinded_decode(
                &ct_b,
                &share_h_flat,
                active_ids.len(),
                &mut m_tilde,
                n,
                t_mod,
            );

            // Verify exact blinded recovery: (m_tilde + sum_j r_j) mod t == msg[i] for ALL N coefficients
            for i in 0..n {
                let recovered = (m_tilde[i] as i64 + sum_masks[i]).rem_euclid(t_mod as i64) as u32;
                assert_eq!(recovered, msg[i], "3-of-5 threshold refresh mismatch at N={} idx={}", n, i);
            }
        }
    }
}
