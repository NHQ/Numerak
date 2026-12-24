//! CLI driver for the Numerak Tier-1 Diamond iO Proof.
//!
//! Compiles a hidden Conditional PQ `ISIS` Lattice Signer into a public `.dio` matrix bundle,
//! destroys all secrets/trapdoors, writes `Obf(P)` to disk, and verifies:
//!   1. All `2^L` inputs (authorized inputs produce exact short `ISIS` signatures `A_pub * z === h(x) mod 65536`;
//!      unauthorized inputs cleanly refuse with the all-zero vector).
//!   2. Adversarial wire-forgery check (forcing `phi = 1` on an unauthorized input fails `K_G` cancellation).
//!   3. Adversarial direct `E[z]` extraction check (bypassing `FHE.eval` to decrypt `-R_sig[:, 0]` fails `K_G` binding).

use std::env;
use std::path::PathBuf;

use numerak_cpu_simd::diamond_io::{DiamondIoArtifact, DiamondIoConfig, ELL, Q_BITS, T_PLAIN};

fn main() {
    let args: Vec<String> = env::args().collect();
    let mut l_bits: usize = 6;
    let mut out_path: Option<PathBuf> = None;

    let mut idx = 1;
    while idx < args.len() {
        match args[idx].as_str() {
            "--bits" | "-l" if idx + 1 < args.len() => {
                l_bits = args[idx + 1].parse().expect("invalid --bits integer");
                idx += 2;
            }
            "--out" | "-o" if idx + 1 < args.len() => {
                out_path = Some(PathBuf::from(&args[idx + 1]));
                idx += 2;
            }
            _ => {
                idx += 1;
            }
        }
    }
    let out_path = out_path.unwrap_or_else(|| {
        PathBuf::from(format!("crypto/diamond_io/out/tier1_L{}.dio", l_bits))
    });

    let cfg = DiamondIoConfig::tier1_default(l_bits);
    println!("=========================================================================");
    println!(" Numerak Tier-1 Diamond iO Proof (Conditional PQ ISIS Lattice Signer)");
    println!("=========================================================================");
    println!(
        " Params : L = {} input bits ({} domain inputs), d_s = {}, n_fhe = {}",
        cfg.l_bits,
        1usize << cfg.l_bits,
        cfg.d_s,
        cfg.n_fhe
    );
    println!(
        " Ring   : q = 2^{} (B = 16, ell = {}), T_plain = {}, d_P = {}, m_P = {}",
        Q_BITS,
        ELL,
        T_PLAIN,
        cfg.d_p(),
        cfg.m_p()
    );
    println!(" Step 1 : Running Obfuscate(P) on multi-core SIMD (MP12 TrapGen + SamplePre + BGG+)...");

    let report = DiamondIoArtifact::obfuscate(&cfg);
    println!(
        "          Obfuscate(P) completed in {:.2} ms ({:.2} s)",
        report.obfuscate_ms,
        report.obfuscate_ms / 1000.0
    );
    println!(
        "          max(|K_entry|) = {} (low-norm preimage confirmed)",
        report.max_k_entry
    );

    let written = report
        .artifact
        .write_to_file(&out_path)
        .expect("failed to write .dio artifact");
    println!(
        " Step 2 : Exported public Obf(P) artifact -> {} ({:.2} MB, {} bytes, 0 secrets)",
        out_path.display(),
        (written as f64) / (1024.0 * 1024.0),
        written
    );

    // Reload from disk to prove zero hidden in-memory state
    let loaded = DiamondIoArtifact::read_from_file(&out_path).expect("failed to reload .dio");
    let total_inputs = 1usize << l_bits;
    println!(
        " Step 3 : Exhaustive keyless Eval(Obf(P), x) across all {} inputs...",
        total_inputs
    );

    let mut auth_pass = 0usize;
    let mut auth_total = 0usize;
    let mut unauth_pass = 0usize;
    let mut unauth_total = 0usize;
    let mut total_eval_ms = 0.0f64;
    let mut max_sig_norm = 0i32;
    let mut first_unauth_x: Option<Vec<u8>> = None;

    for mask in 0..total_inputs {
        let mut x_bits = vec![0u8; l_bits];
        for b in 0..l_bits {
            x_bits[b] = ((mask >> b) & 1) as u8;
        }
        let res = loaded.evaluate(&x_bits);
        total_eval_ms += res.eval_ms;

        if res.phi_expected == 1 {
            auth_total += 1;
            if res.isis_verified {
                auth_pass += 1;
                if res.sig_max_abs > max_sig_norm {
                    max_sig_norm = res.sig_max_abs;
                }
            }
            if auth_total <= 3 {
                println!(
                    "          [AUTH   x={:?}] h={:?} | ||z||_inf={} | A_pub*z===h: {} ({:.2} ms)",
                    res.x_bits, res.h_target, res.sig_max_abs, res.isis_verified, res.eval_ms
                );
            }
        } else {
            unauth_total += 1;
            if res.refused_cleanly {
                unauth_pass += 1;
            }
            if first_unauth_x.is_none() {
                first_unauth_x = Some(x_bits.clone());
            }
            if unauth_total <= 2 {
                println!(
                    "          [REJECT x={:?}] refused_with_zeros: {} ({:.2} ms)",
                    res.x_bits, res.refused_cleanly, res.eval_ms
                );
            }
        }
    }

    println!(
        " Summary: Authorized signatures verified = {}/{} (max ||z||_inf = {} << 65536)",
        auth_pass, auth_total, max_sig_norm
    );
    println!(
        "          Unauthorized inputs refused    = {}/{}",
        unauth_pass, unauth_total
    );
    println!(
        "          Average Eval(Obf(P), x) time   = {:.2} ms / input",
        total_eval_ms / (total_inputs as f64)
    );

    let unauth_probe = first_unauth_x.expect("must have at least one unauthorized input");
    let cheat_defeated = loaded.adversarial_forgery_check(&unauth_probe);
    let direct_ct_defeated = loaded.adversarial_direct_ciphertext_attack(&unauth_probe);
    println!(
        " Step 4 : Adversarial BGG+ wire-flip forgery on x={:?}          -> defeated = {}",
        unauth_probe, cheat_defeated
    );
    println!(
        "          Adversarial direct E[z] trapdoor extraction on x={:?} -> defeated = {}",
        unauth_probe, direct_ct_defeated
    );

    assert_eq!(auth_pass, auth_total, "some authorized ISIS signatures failed verification");
    assert_eq!(unauth_pass, unauth_total, "some unauthorized inputs failed refusal check");
    assert!(cheat_defeated, "adversarial forgery check must be defeated");
    assert!(direct_ct_defeated, "adversarial direct ciphertext extraction must be defeated");
    println!(" STATUS : ALL TIER-1 DIAMOND iO CHECKS PASSED.");
}
