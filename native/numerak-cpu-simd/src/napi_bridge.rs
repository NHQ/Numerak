//! Zero-dependency Node-API v8 (N-API) zero-copy bridge (`numerak_cpu_simd.node`).
//!
//! Resolves standard `napi_*` C symbols directly from the hosting `node` executable at load time
//! (zero crates.io dependencies, zero `node-gyp`, direct TypedArray memory views into `core::simd`).

use core::ffi::{c_char, c_void};
use core::ptr;

use crate::{
    arx, arx1024_xor_stream_dispatch, arx512_xor_stream_dispatch, cached_phi_mod_l313, fhe_full,
    gloat, gloat16_mul_dispatch, he_ntt_forward_batch, he_ntt_inverse_batch, mwn,
    mwn_mont_mul_cios_dispatch, pool, rns_ntt, threshold, zk_fri, zk_lattice, DEFAULT_U32_LANES,
};

pub type NapiEnv = *mut c_void;
pub type NapiValue = *mut c_void;
pub type NapiCallbackInfo = *mut c_void;
type NapiStatus = i32;
type NapiCallback = unsafe extern "C" fn(NapiEnv, NapiCallbackInfo) -> NapiValue;

const NAPI_OK: NapiStatus = 0;
const NAPI_AUTO_LENGTH: usize = usize::MAX;

extern "C" {
    fn napi_create_function(
        env: NapiEnv,
        utf8name: *const c_char,
        length: usize,
        cb: NapiCallback,
        data: *mut c_void,
        result: *mut NapiValue,
    ) -> NapiStatus;
    fn napi_set_named_property(
        env: NapiEnv,
        object: NapiValue,
        utf8name: *const c_char,
        value: NapiValue,
    ) -> NapiStatus;
    fn napi_get_cb_info(
        env: NapiEnv,
        cbinfo: NapiCallbackInfo,
        argc: *mut usize,
        argv: *mut NapiValue,
        this_arg: *mut NapiValue,
        data: *mut *mut c_void,
    ) -> NapiStatus;
    fn napi_get_typedarray_info(
        env: NapiEnv,
        typedarray: NapiValue,
        ta_type: *mut i32,
        length: *mut usize,
        data: *mut *mut c_void,
        arraybuffer: *mut NapiValue,
        byte_offset: *mut usize,
    ) -> NapiStatus;
    fn napi_get_value_uint32(env: NapiEnv, value: NapiValue, result: *mut u32) -> NapiStatus;
    fn napi_create_uint32(env: NapiEnv, value: u32, result: *mut NapiValue) -> NapiStatus;
    fn napi_create_string_utf8(
        env: NapiEnv,
        str_ptr: *const c_char,
        length: usize,
        result: *mut NapiValue,
    ) -> NapiStatus;
    fn napi_create_object(env: NapiEnv, result: *mut NapiValue) -> NapiStatus;
    fn napi_get_undefined(env: NapiEnv, result: *mut NapiValue) -> NapiStatus;
    fn napi_throw_error(env: NapiEnv, code: *const c_char, msg: *const c_char) -> NapiStatus;
}

unsafe fn get_args<const K: usize>(env: NapiEnv, info: NapiCallbackInfo) -> Result<[NapiValue; K], ()> {
    let mut argc = K;
    let mut argv = [ptr::null_mut(); K];
    if napi_get_cb_info(env, info, &mut argc, argv.as_mut_ptr(), ptr::null_mut(), ptr::null_mut()) != NAPI_OK
        || argc < K
    {
        napi_throw_error(env, ptr::null(), b"Invalid argument count for numerak_cpu_simd native call\0".as_ptr().cast());
        return Err(());
    }
    Ok(argv)
}

unsafe fn get_u32(env: NapiEnv, val: NapiValue) -> Result<u32, ()> {
    let mut out = 0u32;
    if napi_get_value_uint32(env, val, &mut out) != NAPI_OK {
        napi_throw_error(env, ptr::null(), b"Expected u32 integer argument\0".as_ptr().cast());
        return Err(());
    }
    Ok(out)
}

unsafe fn get_ta_slice<'a, T>(env: NapiEnv, val: NapiValue) -> Result<&'a [T], ()> {
    let mut len = 0usize;
    let mut data: *mut c_void = ptr::null_mut();
    if napi_get_typedarray_info(
        env,
        val,
        ptr::null_mut(),
        &mut len,
        &mut data,
        ptr::null_mut(),
        ptr::null_mut(),
    ) != NAPI_OK
    {
        napi_throw_error(env, ptr::null(), b"Expected TypedArray argument\0".as_ptr().cast());
        return Err(());
    }
    if len == 0 {
        return Ok(&[]);
    }
    Ok(core::slice::from_raw_parts(data.cast::<T>(), len))
}

unsafe fn get_ta_slice_mut<'a, T>(env: NapiEnv, val: NapiValue) -> Result<&'a mut [T], ()> {
    let mut len = 0usize;
    let mut data: *mut c_void = ptr::null_mut();
    if napi_get_typedarray_info(
        env,
        val,
        ptr::null_mut(),
        &mut len,
        &mut data,
        ptr::null_mut(),
        ptr::null_mut(),
    ) != NAPI_OK
    {
        napi_throw_error(env, ptr::null(), b"Expected mutable TypedArray argument\0".as_ptr().cast());
        return Err(());
    }
    if len == 0 {
        return Ok(&mut []);
    }
    Ok(core::slice::from_raw_parts_mut(data.cast::<T>(), len))
}

unsafe fn undef(env: NapiEnv) -> NapiValue {
    let mut u = ptr::null_mut();
    napi_get_undefined(env, &mut u);
    u
}

unsafe extern "C" fn js_info(env: NapiEnv, _info: NapiCallbackInfo) -> NapiValue {
    let mut obj = ptr::null_mut();
    napi_create_object(env, &mut obj);

    let mut v_lanes = ptr::null_mut();
    napi_create_uint32(env, DEFAULT_U32_LANES as u32, &mut v_lanes);
    napi_set_named_property(env, obj, b"u32Lanes\0".as_ptr().cast(), v_lanes);

    let mut v_threads = ptr::null_mut();
    napi_create_uint32(env, pool::global_pool().thread_count() as u32, &mut v_threads);
    napi_set_named_property(env, obj, b"threads\0".as_ptr().cast(), v_threads);

    let arch = std::env::consts::ARCH;
    let mut v_arch = ptr::null_mut();
    napi_create_string_utf8(env, arch.as_ptr().cast(), arch.len(), &mut v_arch);
    napi_set_named_property(env, obj, b"arch\0".as_ptr().cast(), v_arch);

    let backend = "rust-core-simd-native";
    let mut v_be = ptr::null_mut();
    napi_create_string_utf8(env, backend.as_ptr().cast(), backend.len(), &mut v_be);
    napi_set_named_property(env, obj, b"backend\0".as_ptr().cast(), v_be);

    obj
}

unsafe extern "C" fn js_min_fhe_ntt_forward(env: NapiEnv, info: NapiCallbackInfo) -> NapiValue {
    if let Ok([poly_v, pidx_v]) = get_args::<2>(env, info) {
        if let (Ok(poly), Ok(pidx)) = (get_ta_slice_mut::<u32>(env, poly_v), get_u32(env, pidx_v)) {
            if poly.len() >= 256 && (pidx as usize) < 5 {
                let arr: &mut [u32; 256] = (&mut poly[..256]).try_into().unwrap();
                rns_ntt::min_fhe_ntt_forward_inplace(arr, pidx as usize);
            }
        }
    }
    undef(env)
}

unsafe extern "C" fn js_min_fhe_ntt_inverse(env: NapiEnv, info: NapiCallbackInfo) -> NapiValue {
    if let Ok([poly_v, pidx_v]) = get_args::<2>(env, info) {
        if let (Ok(poly), Ok(pidx)) = (get_ta_slice_mut::<u32>(env, poly_v), get_u32(env, pidx_v)) {
            if poly.len() >= 256 && (pidx as usize) < 5 {
                let arr: &mut [u32; 256] = (&mut poly[..256]).try_into().unwrap();
                rns_ntt::min_fhe_ntt_inverse_inplace(arr, pidx as usize);
            }
        }
    }
    undef(env)
}

unsafe extern "C" fn js_min_fhe_bfv_tensor5(env: NapiEnv, info: NapiCallbackInfo) -> NapiValue {
    if let Ok([in_v, out_v]) = get_args::<2>(env, info) {
        if let (Ok(inp), Ok(out)) = (get_ta_slice::<u32>(env, in_v), get_ta_slice_mut::<u32>(env, out_v)) {
            if inp.len() >= 4 * 5 * 256 && out.len() >= 3 * 5 * 256 {
                rns_ntt::min_fhe_bfv_tensor5_simd(inp, out);
            }
        }
    }
    undef(env)
}

unsafe extern "C" fn js_min_fhe_mul_full(env: NapiEnv, info: NapiCallbackInfo) -> NapiValue {
    if let Ok([a_v, b_v, rlk_v, out_v]) = get_args::<4>(env, info) {
        if let (Ok(ct_a), Ok(ct_b), Ok(rlk), Ok(out)) = (
            get_ta_slice::<u32>(env, a_v),
            get_ta_slice::<u32>(env, b_v),
            get_ta_slice::<u32>(env, rlk_v),
            get_ta_slice_mut::<u32>(env, out_v),
        ) {
            if ct_a.len() >= 1024 && ct_b.len() >= 1024 && rlk.len() >= 6144 && out.len() >= 1024 {
                fhe_full::min_fhe_mul_full_simd(ct_a, ct_b, rlk, out);
            }
        }
    }
    undef(env)
}

unsafe extern "C" fn js_he_bfv_mul_rns6_full(env: NapiEnv, info: NapiCallbackInfo) -> NapiValue {
    if let Ok([a_v, b_v, rlk_v, out_v, n_v, t_v]) = get_args::<6>(env, info) {
        if let (Ok(ct_a), Ok(ct_b), Ok(rlk6), Ok(out), Ok(n), Ok(t_mod)) = (
            get_ta_slice::<u32>(env, a_v),
            get_ta_slice::<u32>(env, b_v),
            get_ta_slice::<u32>(env, rlk_v),
            get_ta_slice_mut::<u32>(env, out_v),
            get_u32(env, n_v),
            get_u32(env, t_v),
        ) {
            let nu = n as usize;
            if (nu == 4096 || nu == 8192)
                && ct_a.len() >= 6 * nu
                && ct_b.len() >= 6 * nu
                && rlk6.len() >= 36 * nu
                && out.len() >= 6 * nu
            {
                fhe_full::he_bfv_mul_rns6_full(ct_a, ct_b, rlk6, out, nu, t_mod);
            }
        }
    }
    undef(env)
}

unsafe extern "C" fn js_he_galois_rns6_full(env: NapiEnv, info: NapiCallbackInfo) -> NapiValue {
    if let Ok([in_v, gsk_v, out_v, n_v, g_v]) = get_args::<5>(env, info) {
        if let (Ok(ct_in), Ok(gsk6), Ok(out), Ok(n), Ok(g_elem)) = (
            get_ta_slice::<u32>(env, in_v),
            get_ta_slice::<u32>(env, gsk_v),
            get_ta_slice_mut::<u32>(env, out_v),
            get_u32(env, n_v),
            get_u32(env, g_v),
        ) {
            let nu = n as usize;
            if (nu == 4096 || nu == 8192)
                && ct_in.len() >= 6 * nu
                && gsk6.len() >= 36 * nu
                && out.len() >= 6 * nu
            {
                fhe_full::he_galois_rns6_full(ct_in, gsk6, out, nu, g_elem);
            }
        }
    }
    undef(env)
}

unsafe extern "C" fn js_he_ntt_forward_batch(env: NapiEnv, info: NapiCallbackInfo) -> NapiValue {
    if let Ok([in_v, out_v, n_v, pidxs_v]) = get_args::<4>(env, info) {
        if let (Ok(inp), Ok(out), Ok(n), Ok(pidxs)) = (
            get_ta_slice::<u32>(env, in_v),
            get_ta_slice_mut::<u32>(env, out_v),
            get_u32(env, n_v),
            get_ta_slice::<u32>(env, pidxs_v),
        ) {
            he_ntt_forward_batch(inp, out, n as usize, pidxs);
        }
    }
    undef(env)
}

unsafe extern "C" fn js_he_ntt_inverse_batch(env: NapiEnv, info: NapiCallbackInfo) -> NapiValue {
    if let Ok([in_v, out_v, n_v, pidxs_v]) = get_args::<4>(env, info) {
        if let (Ok(inp), Ok(out), Ok(n), Ok(pidxs)) = (
            get_ta_slice::<u32>(env, in_v),
            get_ta_slice_mut::<u32>(env, out_v),
            get_u32(env, n_v),
            get_ta_slice::<u32>(env, pidxs_v),
        ) {
            he_ntt_inverse_batch(inp, out, n as usize, pidxs);
        }
    }
    undef(env)
}

unsafe extern "C" fn js_arx512_xor_stream(env: NapiEnv, info: NapiCallbackInfo) -> NapiValue {
    if let Ok([k_v, n_v, ctr_v, in_v, out_v]) = get_args::<5>(env, info) {
        if let (Ok(k), Ok(n), Ok(ctr), Ok(inp), Ok(out)) = (
            get_ta_slice::<u8>(env, k_v),
            get_ta_slice::<u8>(env, n_v),
            get_u32(env, ctr_v),
            get_ta_slice::<u8>(env, in_v),
            get_ta_slice_mut::<u8>(env, out_v),
        ) {
            if k.len() >= 32 && n.len() >= 12 {
                let k32: &[u8; 32] = (&k[..32]).try_into().unwrap();
                let n12: &[u8; 12] = (&n[..12]).try_into().unwrap();
                arx512_xor_stream_dispatch(k32, n12, ctr, inp, out);
            }
        }
    }
    undef(env)
}

unsafe extern "C" fn js_arx1024_xor_stream(env: NapiEnv, info: NapiCallbackInfo) -> NapiValue {
    if let Ok([k_v, n_v, ctr_v, in_v, out_v]) = get_args::<5>(env, info) {
        if let (Ok(k), Ok(n), Ok(ctr), Ok(inp), Ok(out)) = (
            get_ta_slice::<u8>(env, k_v),
            get_ta_slice::<u8>(env, n_v),
            get_u32(env, ctr_v),
            get_ta_slice::<u8>(env, in_v),
            get_ta_slice_mut::<u8>(env, out_v),
        ) {
            if k.len() >= 64 && n.len() >= 24 {
                let k64: &[u8; 64] = (&k[..64]).try_into().unwrap();
                let n24: &[u8; 24] = (&n[..24]).try_into().unwrap();
                arx1024_xor_stream_dispatch(k64, n24, ctr, inp, out);
            }
        }
    }
    undef(env)
}

unsafe extern "C" fn js_lucas_mac_l313(env: NapiEnv, info: NapiCallbackInfo) -> NapiValue {
    if let Ok([otk_v, aad_v, ct_v, out_v]) = get_args::<4>(env, info) {
        if let (Ok(otk), Ok(aad), Ok(ct), Ok(out)) = (
            get_ta_slice::<u8>(env, otk_v),
            get_ta_slice::<u8>(env, aad_v),
            get_ta_slice::<u8>(env, ct_v),
            get_ta_slice_mut::<u8>(env, out_v),
        ) {
            if otk.len() >= 56 && out.len() >= 28 {
                let phi = cached_phi_mod_l313();
                let tag = arx::compute_golden_lucas_mac_l313(otk, aad, ct, &phi);
                out[..28].copy_from_slice(&tag);
            }
        }
    }
    undef(env)
}

unsafe extern "C" fn js_gloat16_mul(env: NapiEnv, info: NapiCallbackInfo) -> NapiValue {
    if let Ok([a_v, b_v, out_v]) = get_args::<3>(env, info) {
        if let (Ok(a), Ok(b), Ok(out)) = (
            get_ta_slice::<u16>(env, a_v),
            get_ta_slice::<u16>(env, b_v),
            get_ta_slice_mut::<u16>(env, out_v),
        ) {
            gloat16_mul_dispatch(a, b, out);
        }
    }
    undef(env)
}

unsafe extern "C" fn js_gloat16_div(env: NapiEnv, info: NapiCallbackInfo) -> NapiValue {
    if let Ok([a_v, b_v, out_v]) = get_args::<3>(env, info) {
        if let (Ok(a), Ok(b), Ok(out)) = (
            get_ta_slice::<u16>(env, a_v),
            get_ta_slice::<u16>(env, b_v),
            get_ta_slice_mut::<u16>(env, out_v),
        ) {
            gloat::gloat16_div_slice_simd(a, b, out);
        }
    }
    undef(env)
}

unsafe extern "C" fn js_gloat16_sqrt(env: NapiEnv, info: NapiCallbackInfo) -> NapiValue {
    if let Ok([a_v, out_v]) = get_args::<2>(env, info) {
        if let (Ok(a), Ok(out)) = (get_ta_slice::<u16>(env, a_v), get_ta_slice_mut::<u16>(env, out_v)) {
            gloat::gloat16_sqrt_slice_simd(a, out);
        }
    }
    undef(env)
}

unsafe extern "C" fn js_gloat16_rsqrt(env: NapiEnv, info: NapiCallbackInfo) -> NapiValue {
    if let Ok([a_v, out_v]) = get_args::<2>(env, info) {
        if let (Ok(a), Ok(out)) = (get_ta_slice::<u16>(env, a_v), get_ta_slice_mut::<u16>(env, out_v)) {
            gloat::gloat16_rsqrt_slice_simd(a, out);
        }
    }
    undef(env)
}

unsafe extern "C" fn js_gloat16_add(env: NapiEnv, info: NapiCallbackInfo) -> NapiValue {
    if let Ok([a_v, b_v, out_v, p_v, pp_v, pm_v]) = get_args::<6>(env, info) {
        if let (Ok(a), Ok(b), Ok(out), Ok(p_sub), Ok(pp), Ok(pm)) = (
            get_ta_slice::<u16>(env, a_v),
            get_ta_slice::<u16>(env, b_v),
            get_ta_slice_mut::<u16>(env, out_v),
            get_u32(env, p_v),
            get_ta_slice::<i32>(env, pp_v),
            get_ta_slice::<i32>(env, pm_v),
        ) {
            gloat::gloat16_add_uniform_slice_simd(a, b, out, p_sub, pp, pm);
        }
    }
    undef(env)
}

unsafe extern "C" fn js_gloat8_mul(env: NapiEnv, info: NapiCallbackInfo) -> NapiValue {
    if let Ok([a_v, b_v, out_v]) = get_args::<3>(env, info) {
        if let (Ok(a), Ok(b), Ok(out)) = (
            get_ta_slice::<u8>(env, a_v),
            get_ta_slice::<u8>(env, b_v),
            get_ta_slice_mut::<u8>(env, out_v),
        ) {
            gloat::gloat8_mul_slice_simd(a, b, out);
        }
    }
    undef(env)
}

unsafe extern "C" fn js_gloat8_add_pos_swizzle(env: NapiEnv, info: NapiCallbackInfo) -> NapiValue {
    if let Ok([a_v, b_v, out_v]) = get_args::<3>(env, info) {
        if let (Ok(a), Ok(b), Ok(out)) = (
            get_ta_slice::<u8>(env, a_v),
            get_ta_slice::<u8>(env, b_v),
            get_ta_slice_mut::<u8>(env, out_v),
        ) {
            gloat::gloat8_add_pos_swizzle_slice_simd(a, b, out);
        }
    }
    undef(env)
}

unsafe extern "C" fn js_mwn_add_batch(env: NapiEnv, info: NapiCallbackInfo) -> NapiValue {
    if let Ok([a_v, b_v, out_v, l_v, cnt_v]) = get_args::<5>(env, info) {
        if let (Ok(a), Ok(b), Ok(out), Ok(l), Ok(cnt)) = (
            get_ta_slice::<u32>(env, a_v),
            get_ta_slice::<u32>(env, b_v),
            get_ta_slice_mut::<u32>(env, out_v),
            get_u32(env, l_v),
            get_u32(env, cnt_v),
        ) {
            mwn::mwn_add_batch_simd::<DEFAULT_U32_LANES>(a, b, out, l as usize, cnt as usize);
        }
    }
    undef(env)
}

unsafe extern "C" fn js_mwn_mul_batch(env: NapiEnv, info: NapiCallbackInfo) -> NapiValue {
    if let Ok([a_v, b_v, out_v, l_v, cnt_v]) = get_args::<5>(env, info) {
        if let (Ok(a), Ok(b), Ok(out), Ok(l), Ok(cnt)) = (
            get_ta_slice::<u32>(env, a_v),
            get_ta_slice::<u32>(env, b_v),
            get_ta_slice_mut::<u32>(env, out_v),
            get_u32(env, l_v),
            get_u32(env, cnt_v),
        ) {
            mwn::mwn_mul_batch_simd::<DEFAULT_U32_LANES>(a, b, out, l as usize, cnt as usize);
        }
    }
    undef(env)
}

unsafe extern "C" fn js_mwn_mont_mul_cios_batch(env: NapiEnv, info: NapiCallbackInfo) -> NapiValue {
    if let Ok([a_v, b_v, m_v, out_v, l_v, cnt_v]) = get_args::<6>(env, info) {
        if let (Ok(a), Ok(b), Ok(m), Ok(out), Ok(l), Ok(cnt)) = (
            get_ta_slice::<u32>(env, a_v),
            get_ta_slice::<u32>(env, b_v),
            get_ta_slice::<u32>(env, m_v),
            get_ta_slice_mut::<u32>(env, out_v),
            get_u32(env, l_v),
            get_u32(env, cnt_v),
        ) {
            mwn_mont_mul_cios_dispatch(a, b, m, out, l as usize, cnt as usize);
        }
    }
    undef(env)
}

unsafe extern "C" fn js_he_rns3_lagrange_scale_share(env: NapiEnv, info: NapiCallbackInfo) -> NapiValue {
    if let Ok([share_v, lam0_v, lam1_v, lam2_v, out_v, n_v]) = get_args::<6>(env, info) {
        if let (Ok(share), Ok(l0), Ok(l1), Ok(l2), Ok(out), Ok(n)) = (
            get_ta_slice::<u32>(env, share_v),
            get_u32(env, lam0_v),
            get_u32(env, lam1_v),
            get_u32(env, lam2_v),
            get_ta_slice_mut::<u32>(env, out_v),
            get_u32(env, n_v),
        ) {
            threshold::he_rns3_lagrange_scale_share_simd(share, [l0, l1, l2], out, n as usize);
        }
    }
    undef(env)
}

unsafe extern "C" fn js_he_rns3_poly_mul_acc(env: NapiEnv, info: NapiCallbackInfo) -> NapiValue {
    if let Ok([a_v, bh_v, add_v, has_add_v, neg_v, out_v, n_v]) = get_args::<7>(env, info) {
        if let (Ok(a), Ok(bh), Ok(has_add), Ok(neg), Ok(out), Ok(n)) = (
            get_ta_slice::<u32>(env, a_v),
            get_ta_slice::<u32>(env, bh_v),
            get_u32(env, has_add_v),
            get_u32(env, neg_v),
            get_ta_slice_mut::<u32>(env, out_v),
            get_u32(env, n_v),
        ) {
            let add_opt = if has_add != 0 {
                match get_ta_slice::<u32>(env, add_v) {
                    Ok(s) => Some(s),
                    Err(_) => return undef(env),
                }
            } else {
                None
            };
            threshold::he_rns3_poly_mul_acc_simd(a, bh, add_opt, neg != 0, out, n as usize);
        }
    }
    undef(env)
}

unsafe extern "C" fn js_he_threshold_refresh_share(env: NapiEnv, info: NapiCallbackInfo) -> NapiValue {
    if let Ok([ct_a_v, s_hat_v, slo_v, shi_v, rm_v, out_h_v, n_v, t_v]) = get_args::<8>(env, info) {
        if let (Ok(ct_a), Ok(s_hat), Ok(slo), Ok(shi), Ok(rm), Ok(out_h), Ok(n), Ok(t_mod)) = (
            get_ta_slice::<u32>(env, ct_a_v),
            get_ta_slice::<u32>(env, s_hat_v),
            get_ta_slice::<u32>(env, slo_v),
            get_ta_slice::<i32>(env, shi_v),
            get_ta_slice::<i32>(env, rm_v),
            get_ta_slice_mut::<u32>(env, out_h_v),
            get_u32(env, n_v),
            get_u32(env, t_v),
        ) {
            threshold::he_threshold_refresh_share_simd(
                ct_a,
                s_hat,
                slo,
                shi,
                rm,
                out_h,
                n as usize,
                t_mod,
            );
        }
    }
    undef(env)
}

unsafe extern "C" fn js_he_threshold_aggregate_blinded_decode(
    env: NapiEnv,
    info: NapiCallbackInfo,
) -> NapiValue {
    if let Ok([ct_b_v, shares_v, cnt_v, out_m_v, n_v, t_v]) = get_args::<6>(env, info) {
        if let (Ok(ct_b), Ok(shares), Ok(cnt), Ok(out_m), Ok(n), Ok(t_mod)) = (
            get_ta_slice::<u32>(env, ct_b_v),
            get_ta_slice::<u32>(env, shares_v),
            get_u32(env, cnt_v),
            get_ta_slice_mut::<u32>(env, out_m_v),
            get_u32(env, n_v),
            get_u32(env, t_v),
        ) {
            threshold::he_threshold_aggregate_blinded_decode(
                ct_b,
                shares,
                cnt as usize,
                out_m,
                n as usize,
                t_mod,
            );
        }
    }
    undef(env)
}

unsafe extern "C" fn js_wrap_relay_hop_arx512(env: NapiEnv, info: NapiCallbackInfo) -> NapiValue {
    if let Ok([band_lo_v, band_hi_v, tag_v, flags_v, inner_v, key_v, nonce_v, out_v]) =
        get_args::<8>(env, info)
    {
        if let (Ok(blo), Ok(bhi), Ok(tag), Ok(flags), Ok(inner), Ok(key), Ok(nonce), Ok(out)) = (
            get_u32(env, band_lo_v),
            get_u32(env, band_hi_v),
            get_ta_slice::<u8>(env, tag_v),
            get_u32(env, flags_v),
            get_ta_slice::<u8>(env, inner_v),
            get_ta_slice::<u8>(env, key_v),
            get_ta_slice::<u8>(env, nonce_v),
            get_ta_slice_mut::<u8>(env, out_v),
        ) {
            if tag.len() >= 8 && key.len() >= 32 && nonce.len() >= 12 {
                let next_band = (blo as u64) | ((bhi as u64) << 32);
                let tag8: [u8; 8] = tag[..8].try_into().unwrap();
                let key32: [u8; 32] = key[..32].try_into().unwrap();
                let nonce12: [u8; 12] = nonce[..12].try_into().unwrap();
                let written = threshold::wrap_relay_hop_arx512(
                    next_band, &tag8, flags, inner, &key32, &nonce12, out,
                )
                .unwrap_or(0) as u32;
                let mut res = ptr::null_mut();
                napi_create_uint32(env, written, &mut res);
                return res;
            }
        }
    }
    let mut zero = ptr::null_mut();
    napi_create_uint32(env, 0, &mut zero);
    zero
}

unsafe extern "C" fn js_peel_relay_hop_arx512(env: NapiEnv, info: NapiCallbackInfo) -> NapiValue {
    if let Ok([env_v, key_v, meta_v, out_inner_v]) = get_args::<4>(env, info) {
        if let (Ok(env_bytes), Ok(key), Ok(meta20), Ok(out_inner)) = (
            get_ta_slice::<u8>(env, env_v),
            get_ta_slice::<u8>(env, key_v),
            get_ta_slice_mut::<u8>(env, meta_v),
            get_ta_slice_mut::<u8>(env, out_inner_v),
        ) {
            if key.len() >= 32 && meta20.len() >= 20 {
                let key32: [u8; 32] = key[..32].try_into().unwrap();
                let code = match threshold::peel_relay_hop_arx512(env_bytes, &key32, out_inner) {
                    Ok(p) => {
                        meta20[0..8].copy_from_slice(&p.next_band_id.to_le_bytes());
                        meta20[8..16].copy_from_slice(&p.next_lattice_route_tag);
                        meta20[16..20].copy_from_slice(&p.inner_flags.to_le_bytes());
                        (p.inner_len as u32) | 0x8000_0000
                    }
                    Err(_) => 0,
                };
                let mut res = ptr::null_mut();
                napi_create_uint32(env, code, &mut res);
                return res;
            }
        }
    }
    let mut zero = ptr::null_mut();
    napi_create_uint32(env, 0, &mut zero);
    zero
}

unsafe extern "C" fn js_zk_sparse_ternary_mul_rns3(env: NapiEnv, info: NapiCallbackInfo) -> NapiValue {
    if let Ok([a_v, ci_v, cs_v, out_v, n_v]) = get_args::<5>(env, info) {
        if let (Ok(a), Ok(ci), Ok(cs), Ok(out), Ok(n)) = (
            get_ta_slice::<u32>(env, a_v),
            get_ta_slice::<u32>(env, ci_v),
            get_ta_slice::<i8>(env, cs_v),
            get_ta_slice_mut::<u32>(env, out_v),
            get_u32(env, n_v),
        ) {
            zk_lattice::sparse_ternary_mul_rns3(a, ci, cs, out, n as usize);
        }
    }
    undef(env)
}

unsafe extern "C" fn js_zk_sparse_ternary_mul_i64(env: NapiEnv, info: NapiCallbackInfo) -> NapiValue {
    if let Ok([alo_v, ahi_v, ci_v, cs_v, olo_v, ohi_v, n_v]) = get_args::<7>(env, info) {
        if let (Ok(alo), Ok(ahi), Ok(ci), Ok(cs), Ok(olo), Ok(ohi), Ok(n)) = (
            get_ta_slice::<u32>(env, alo_v),
            get_ta_slice::<i32>(env, ahi_v),
            get_ta_slice::<u32>(env, ci_v),
            get_ta_slice::<i8>(env, cs_v),
            get_ta_slice_mut::<u32>(env, olo_v),
            get_ta_slice_mut::<i32>(env, ohi_v),
            get_u32(env, n_v),
        ) {
            zk_lattice::sparse_ternary_mul_i64_split(alo, ahi, ci, cs, olo, ohi, n as usize);
        }
    }
    undef(env)
}

unsafe extern "C" fn js_zk_rns3_check_inf_norm_u90(env: NapiEnv, info: NapiCallbackInfo) -> NapiValue {
    if let Ok([limbs_v, b0_v, b1_v, b2_v, n_v]) = get_args::<5>(env, info) {
        if let (Ok(limbs), Ok(b0), Ok(b1), Ok(b2), Ok(n)) = (
            get_ta_slice::<u32>(env, limbs_v),
            get_u32(env, b0_v),
            get_u32(env, b1_v),
            get_u32(env, b2_v),
            get_u32(env, n_v),
        ) {
            let ok = zk_lattice::rns3_check_centered_inf_norm_u90(limbs, b0, b1, b2, n as usize);
            let mut res = ptr::null_mut();
            napi_create_uint32(env, ok, &mut res);
            return res;
        }
    }
    let mut zero = ptr::null_mut();
    napi_create_uint32(env, 0, &mut zero);
    zero
}

unsafe extern "C" fn js_zk_lattice_linear_verify_rns3(env: NapiEnv, info: NapiCallbackInfo) -> NapiValue {
    if let Ok([a_v, zh_v, ze_v, has_ze_v, ci_v, cs_v, t_v, neg_v, out_v, n_v]) =
        get_args::<10>(env, info)
    {
        if let (Ok(a), Ok(zh), Ok(has_ze), Ok(ci), Ok(cs), Ok(t), Ok(neg), Ok(out), Ok(n)) = (
            get_ta_slice::<u32>(env, a_v),
            get_ta_slice::<u32>(env, zh_v),
            get_u32(env, has_ze_v),
            get_ta_slice::<u32>(env, ci_v),
            get_ta_slice::<i8>(env, cs_v),
            get_ta_slice::<u32>(env, t_v),
            get_u32(env, neg_v),
            get_ta_slice_mut::<u32>(env, out_v),
            get_u32(env, n_v),
        ) {
            let ze_opt = if has_ze != 0 {
                match get_ta_slice::<u32>(env, ze_v) {
                    Ok(s) => Some(s),
                    Err(_) => return undef(env),
                }
            } else {
                None
            };
            zk_lattice::zk_lattice_linear_verify_rns3_simd(
                a,
                zh,
                ze_opt,
                ci,
                cs,
                t,
                neg != 0,
                out,
                n as usize,
            );
        }
    }
    undef(env)
}

unsafe extern "C" fn js_zk_fp_ntt_forward(env: NapiEnv, info: NapiCallbackInfo) -> NapiValue {
    if let Ok([a_v]) = get_args::<1>(env, info) {
        if let Ok(a) = get_ta_slice_mut::<u32>(env, a_v) {
            zk_fri::fp_ntt_forward_inplace(a);
        }
    }
    undef(env)
}

unsafe extern "C" fn js_zk_fp_ntt_inverse(env: NapiEnv, info: NapiCallbackInfo) -> NapiValue {
    if let Ok([a_v]) = get_args::<1>(env, info) {
        if let Ok(a) = get_ta_slice_mut::<u32>(env, a_v) {
            zk_fri::fp_ntt_inverse_inplace(a);
        }
    }
    undef(env)
}

unsafe extern "C" fn js_zk_fp_coset_eval_batch(env: NapiEnv, info: NapiCallbackInfo) -> NapiValue {
    if let Ok([c_v, out_v, pl_v, ll_v, nc_v, shift_v]) = get_args::<6>(env, info) {
        if let (Ok(c), Ok(out), Ok(pl), Ok(ll), Ok(nc), Ok(shift)) = (
            get_ta_slice::<u32>(env, c_v),
            get_ta_slice_mut::<u32>(env, out_v),
            get_u32(env, pl_v),
            get_u32(env, ll_v),
            get_u32(env, nc_v),
            get_u32(env, shift_v),
        ) {
            zk_fri::fp_coset_eval_polys_batch(c, out, pl as usize, ll as usize, nc as usize, shift);
        }
    }
    undef(env)
}

unsafe extern "C" fn js_zk_merkle_hash_u32_rows(env: NapiEnv, info: NapiCallbackInfo) -> NapiValue {
    if let Ok([r_v, rw_v, nr_v, out_v]) = get_args::<4>(env, info) {
        if let (Ok(r), Ok(rw), Ok(nr), Ok(out)) = (
            get_ta_slice::<u32>(env, r_v),
            get_u32(env, rw_v),
            get_u32(env, nr_v),
            get_ta_slice_mut::<u8>(env, out_v),
        ) {
            zk_fri::merkle_hash_u32_rows_sponge512(r, rw as usize, nr as usize, out);
        }
    }
    undef(env)
}

unsafe extern "C" fn js_zk_merkle_build_layer(env: NapiEnv, info: NapiCallbackInfo) -> NapiValue {
    if let Ok([ch_v, np_v, out_v]) = get_args::<3>(env, info) {
        if let (Ok(ch), Ok(np), Ok(out)) = (
            get_ta_slice::<u8>(env, ch_v),
            get_u32(env, np_v),
            get_ta_slice_mut::<u8>(env, out_v),
        ) {
            zk_fri::merkle_build_layer_sponge512(ch, np as usize, out);
        }
    }
    undef(env)
}

unsafe extern "C" fn js_zk_fri_fold_layer_fp4(env: NapiEnv, info: NapiCallbackInfo) -> NapiValue {
    if let Ok([ev_v, b0_v, b1_v, b2_v, b3_v, shift_v, ll_v, out_v]) = get_args::<8>(env, info) {
        if let (Ok(ev), Ok(b0), Ok(b1), Ok(b2), Ok(b3), Ok(shift), Ok(ll), Ok(out)) = (
            get_ta_slice::<u32>(env, ev_v),
            get_u32(env, b0_v),
            get_u32(env, b1_v),
            get_u32(env, b2_v),
            get_u32(env, b3_v),
            get_u32(env, shift_v),
            get_u32(env, ll_v),
            get_ta_slice_mut::<u32>(env, out_v),
        ) {
            zk_fri::fri_fold_layer_fp4(ev, zk_fri::Fp4([b0, b1, b2, b3]), shift, ll as usize, out);
        }
    }
    undef(env)
}

unsafe fn export_fn(env: NapiEnv, exports: NapiValue, name_nul: &'static [u8], cb: NapiCallback) {
    let mut f = ptr::null_mut();
    let cname = name_nul.as_ptr().cast::<c_char>();
    if napi_create_function(env, cname, NAPI_AUTO_LENGTH, cb, ptr::null_mut(), &mut f) == NAPI_OK {
        napi_set_named_property(env, exports, cname, f);
    }
}

#[no_mangle]
pub unsafe extern "C" fn napi_register_module_v1(env: NapiEnv, exports: NapiValue) -> NapiValue {
    export_fn(env, exports, b"info\0", js_info);
    export_fn(env, exports, b"minFheNttForward\0", js_min_fhe_ntt_forward);
    export_fn(env, exports, b"minFheNttInverse\0", js_min_fhe_ntt_inverse);
    export_fn(env, exports, b"minFheBfvTensor5\0", js_min_fhe_bfv_tensor5);
    export_fn(env, exports, b"minFheMulFull\0", js_min_fhe_mul_full);
    export_fn(env, exports, b"heBfvMulRns6Full\0", js_he_bfv_mul_rns6_full);
    export_fn(env, exports, b"heGaloisRns6Full\0", js_he_galois_rns6_full);
    export_fn(env, exports, b"heNttForwardBatch\0", js_he_ntt_forward_batch);
    export_fn(env, exports, b"heNttInverseBatch\0", js_he_ntt_inverse_batch);
    export_fn(env, exports, b"arx512XorStream\0", js_arx512_xor_stream);
    export_fn(env, exports, b"arx1024XorStream\0", js_arx1024_xor_stream);
    export_fn(env, exports, b"lucasMacL313\0", js_lucas_mac_l313);
    export_fn(env, exports, b"gloat16Mul\0", js_gloat16_mul);
    export_fn(env, exports, b"gloat16Div\0", js_gloat16_div);
    export_fn(env, exports, b"gloat16Sqrt\0", js_gloat16_sqrt);
    export_fn(env, exports, b"gloat16Rsqrt\0", js_gloat16_rsqrt);
    export_fn(env, exports, b"gloat16Add\0", js_gloat16_add);
    export_fn(env, exports, b"gloat8Mul\0", js_gloat8_mul);
    export_fn(env, exports, b"gloat8AddPosSwizzle\0", js_gloat8_add_pos_swizzle);
    export_fn(env, exports, b"mwnAddBatch\0", js_mwn_add_batch);
    export_fn(env, exports, b"mwnMulBatch\0", js_mwn_mul_batch);
    export_fn(env, exports, b"mwnMontMulCiosBatch\0", js_mwn_mont_mul_cios_batch);
    export_fn(env, exports, b"heRns3LagrangeScaleShare\0", js_he_rns3_lagrange_scale_share);
    export_fn(env, exports, b"heRns3PolyMulAcc\0", js_he_rns3_poly_mul_acc);
    export_fn(env, exports, b"heThresholdRefreshShare\0", js_he_threshold_refresh_share);
    export_fn(
        env,
        exports,
        b"heThresholdAggregateBlindedDecode\0",
        js_he_threshold_aggregate_blinded_decode,
    );
    export_fn(env, exports, b"wrapRelayHopArx512\0", js_wrap_relay_hop_arx512);
    export_fn(env, exports, b"peelRelayHopArx512\0", js_peel_relay_hop_arx512);
    export_fn(env, exports, b"zkSparseTernaryMulRns3\0", js_zk_sparse_ternary_mul_rns3);
    export_fn(env, exports, b"zkSparseTernaryMulI64\0", js_zk_sparse_ternary_mul_i64);
    export_fn(env, exports, b"zkRns3CheckInfNormU90\0", js_zk_rns3_check_inf_norm_u90);
    export_fn(env, exports, b"zkLatticeLinearVerifyRns3\0", js_zk_lattice_linear_verify_rns3);
    export_fn(env, exports, b"zkFpNttForward\0", js_zk_fp_ntt_forward);
    export_fn(env, exports, b"zkFpNttInverse\0", js_zk_fp_ntt_inverse);
    export_fn(env, exports, b"zkFpCosetEvalBatch\0", js_zk_fp_coset_eval_batch);
    export_fn(env, exports, b"zkMerkleHashU32Rows\0", js_zk_merkle_hash_u32_rows);
    export_fn(env, exports, b"zkMerkleBuildLayer\0", js_zk_merkle_build_layer);
    export_fn(env, exports, b"zkFriFoldLayerFp4\0", js_zk_fri_fold_layer_fp4);
    exports
}
