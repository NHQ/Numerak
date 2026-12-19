//! Standalone Native Multi-Core `core::simd` Benchmark for Numerak CPU Kernels.

use std::time::Instant;

use numerak_cpu_simd::{
    arx1024_xor_stream_dispatch, arx512_xor_stream_dispatch, fhe_full, gloat, gloat16_mul_dispatch,
    he_ntt_forward_batch, he_ntt_inverse_batch, mwn_mont_mul_cios_dispatch, pool, rns_ntt,
    DEFAULT_U32_LANES,
};

fn main() {
    let threads = pool::global_pool().thread_count();
    println!(
        "Numerak Pure-Integer core::simd Benchmark | arch={} | u32_lanes={} | p_core_threads={}",
        std::env::consts::ARCH,
        DEFAULT_U32_LANES,
        threads
    );

    // 1. GoldenFHEMinimal N=256 Full BFV Mul + 6-Digit Relin
    let mut min_a = [0u32; 1024];
    let mut min_b = [0u32; 1024];
    let mut min_rlk = [0u32; 6144];
    let mut min_out = [0u32; 1024];
    for i in 0..1024 {
        let p = rns_ntt::MIN_FHE_PRIMES[(i / 256) % 2];
        min_a[i] = ((i as u32) * 233 + 17) % p;
        min_b[i] = ((i as u32) * 377 + 29) % p;
    }
    for i in 0..6144 {
        let p = rns_ntt::MIN_FHE_PRIMES[(i / (6 * 256)) % 2];
        min_rlk[i] = ((i as u32) * 89 + 13) % p;
    }
    fhe_full::min_fhe_mul_full_simd(&min_a, &min_b, &min_rlk, &mut min_out);
    let iters_256 = 400;
    let t0 = Instant::now();
    for _ in 0..iters_256 {
        fhe_full::min_fhe_mul_full_simd(&min_a, &min_b, &min_rlk, &mut min_out);
    }
    std::hint::black_box(&min_out);
    let us_256 = t0.elapsed().as_secs_f64() * 1e6 / iters_256 as f64;
    println!("  minFhe N=256 Full BFV Mul + 6-Digit Relin (1-core SIMD): {:.2} us/ct ({:.3} ms)", us_256, us_256 / 1000.0);

    // 2. GoldenHE128 (N=4096) & GoldenHE256 (N=8192) Cached NTT + Full BFV Mul+Relin + Galois
    for &(n, t_mod) in &[(4096usize, 40961u32), (8192usize, 163841u32)] {
        let pidxs = [0u32, 1, 2, 3, 4, 5, 6];
        let mut inp = vec![0u32; 7 * n];
        for l in 0..7 {
            let (p, _) = rns_ntt::he_prime_and_root(n, l);
            for i in 0..n {
                inp[l * n + i] = ((i as u32).wrapping_mul(1597) + (l as u32) * 89 + 5) % p;
            }
        }
        let mut fwd = vec![0u32; 7 * n];
        let mut back = vec![0u32; 7 * n];
        he_ntt_forward_batch(&inp, &mut fwd, n, &pidxs);
        he_ntt_inverse_batch(&fwd, &mut back, n, &pidxs);
        assert_eq!(back, inp);

        let iters = 40;
        let t1 = Instant::now();
        for _ in 0..iters {
            he_ntt_forward_batch(&inp, &mut fwd, n, &pidxs);
        }
        let ms_fwd = t1.elapsed().as_secs_f64() * 1e3 / iters as f64;

        let mut ct_a = vec![0u32; 6 * n];
        let mut ct_b = vec![0u32; 6 * n];
        let mut rlk6 = vec![0u32; 36 * n];
        let mut ct_out = vec![0u32; 6 * n];
        for i in 0..(6 * n) {
            let (p, _) = rns_ntt::he_prime_and_root(n, (i / n) % 3);
            ct_a[i] = ((i as u32).wrapping_mul(377) + 11) % p;
            ct_b[i] = ((i as u32).wrapping_mul(610) + 23) % p;
        }
        for i in 0..(36 * n) {
            let (p, _) = rns_ntt::he_prime_and_root(n, ((i / n) % 18) / 6);
            rlk6[i] = ((i as u32).wrapping_mul(144) + 7) % p;
        }
        fhe_full::he_bfv_mul_rns6_full(&ct_a, &ct_b, &rlk6, &mut ct_out, n, t_mod);
        let mul_iters = 20;
        let tm = Instant::now();
        for _ in 0..mul_iters {
            fhe_full::he_bfv_mul_rns6_full(&ct_a, &ct_b, &rlk6, &mut ct_out, n, t_mod);
        }
        std::hint::black_box(&ct_out);
        let ms_mul = tm.elapsed().as_secs_f64() * 1e3 / mul_iters as f64;

        fhe_full::he_galois_rns6_full(&ct_a, &rlk6, &mut ct_out, n, 5);
        let tg = Instant::now();
        for _ in 0..mul_iters {
            fhe_full::he_galois_rns6_full(&ct_a, &rlk6, &mut ct_out, n, 5);
        }
        std::hint::black_box(&ct_out);
        let ms_gal = tg.elapsed().as_secs_f64() * 1e3 / mul_iters as f64;

        println!(
            "  HE N={} ({} P-cores): 7-Prime NTT={:.3} ms | Full BFV Mul+Relin={:.3} ms/ct | Galois Rotate={:.3} ms/ct",
            n, threads, ms_fwd, ms_mul, ms_gal
        );
    }

    // 3. Golden-ARX-512 & ARX-1024 Multi-Core SIMD Stream Throughput (16 MiB)
    let len_mb = 16 * 1024 * 1024;
    let src = vec![0x42u8; len_mb];
    let mut dst = vec![0u8; len_mb];
    let key32 = [0x11u8; 32];
    let nonce12 = [0x22u8; 12];
    let t_arx512 = Instant::now();
    arx512_xor_stream_dispatch(&key32, &nonce12, 1, &src, &mut dst);
    let dt_512 = t_arx512.elapsed().as_secs_f64();
    println!(
        "  Golden-ARX-512 Stream (16 MiB, {} P-cores): {:.2} ms ({:.2} GB/s)",
        threads,
        dt_512 * 1e3,
        (len_mb as f64 / 1e9) / dt_512
    );

    let key64 = [0x33u8; 64];
    let nonce24 = [0x44u8; 24];
    let t_arx1024 = Instant::now();
    arx1024_xor_stream_dispatch(&key64, &nonce24, 1, &src, &mut dst);
    let dt_1024 = t_arx1024.elapsed().as_secs_f64();
    println!(
        "  Golden-ARX-1024 256-PQ Stream (16 MiB, {} P-cores): {:.2} ms ({:.2} GB/s)",
        threads,
        dt_1024 * 1e3,
        (len_mb as f64 / 1e9) / dt_1024
    );

    // 4. Pure-Integer SIMD Gloat16 Mul & Gloat8 swizzle_dyn Add (4M elements)
    let n_g = 4_000_000usize;
    let ga: Vec<u16> = (0..n_g).map(|i| 0x3000u16.wrapping_add((i & 0x1FFF) as u16)).collect();
    let gb: Vec<u16> = (0..n_g).map(|i| 0x4100u16.wrapping_add(((i * 7) & 0x1FFF) as u16)).collect();
    let mut gout = vec![0u16; n_g];
    let t_gm = Instant::now();
    gloat16_mul_dispatch(&ga, &gb, &mut gout);
    std::hint::black_box(&gout);
    let dt_gm = t_gm.elapsed().as_secs_f64();
    println!(
        "  Gloat16 SIMD Mul (4M elems, {} P-cores, 0 floats): {:.2} ms ({:.2} Gops/s)",
        threads,
        dt_gm * 1e3,
        (n_g as f64 / 1e9) / dt_gm
    );

    let g8a: Vec<u8> = (0..n_g).map(|i| 0x20 + (i & 0x3F) as u8).collect();
    let g8b: Vec<u8> = (0..n_g).map(|i| 0x20 + ((i * 5) & 0x3F) as u8).collect();
    let mut g8out = vec![0u8; n_g];
    let t_g8 = Instant::now();
    gloat::gloat8_add_pos_swizzle_slice_simd(&g8a, &g8b, &mut g8out);
    std::hint::black_box(&g8out);
    let dt_g8 = t_g8.elapsed().as_secs_f64();
    println!(
        "  Gloat8 swizzle_dyn In-Register Add (4M elems, 1-core): {:.2} ms ({:.2} Gops/s)",
        dt_g8 * 1e3,
        (n_g as f64 / 1e9) / dt_g8
    );

    // 5. MWN 256-Bit (8-Limb) CIOS Montgomery Batch (100K ops)
    let mod_p: [u32; 8] = [
        0xFFFF_FC2F, 0xFFFF_FFFE, 0xFFFF_FFFF, 0xFFFF_FFFF,
        0xFFFF_FFFF, 0xFFFF_FFFF, 0xFFFF_FFFF, 0xFFFF_FFFF,
    ];
    let batch = 100_000usize;
    let ma: Vec<u32> = (0..batch * 8).map(|i| (i as u32).wrapping_mul(2654435761) & 0x7FFF_FFFF).collect();
    let mb: Vec<u32> = (0..batch * 8).map(|i| (i as u32).wrapping_mul(1597334677) & 0x7FFF_FFFF).collect();
    let mut mout = vec![0u32; batch * 8];
    let t_mwn = Instant::now();
    mwn_mont_mul_cios_dispatch(&ma, &mb, &mod_p, &mut mout, 8, batch);
    std::hint::black_box(&mout);
    let dt_mwn = t_mwn.elapsed().as_secs_f64();
    println!(
        "  MWN 256-bit (8-Limb) CIOS MontMul (100K batch, {} P-cores): {:.2} ms ({:.2} Mops/s)",
        threads,
        dt_mwn * 1e3,
        (batch as f64 / 1e6) / dt_mwn
    );
}
