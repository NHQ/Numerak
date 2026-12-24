#!/usr/bin/env python3
"""
Standalone Standard `mod q` Matrix Evaluator for Diamond iO (`DMND0001`).

Auditable third-party reference evaluator:
  - Uses only standard Python stdlib + NumPy (`int64` / `uint64` integer arrays).
  - Zero secret keys, zero trapdoors, zero external cryptographic libraries.
  - Evaluates `Eval(Obf(P), x)` purely via `(A @ B) mod 2^124` integer matrix multiplication
    (exact 4 x 31-bit `int64` limbs so `4 * 31 = 124` with zero overflow), carry-propagated
    signed base-16 gadget decomposition in `[-8, +7]`, and integer rounding.
  - Verifies that authorized inputs emit short Post-Quantum `ISIS` lattice signatures
    satisfying `A_pub * z === h(x) (mod 65536)`, unauthorized inputs output the all-zero
    vector, and both wire-flip forgery and direct `E[z]` trapdoor extraction fail `K_G`
    unmasking.
"""

import os
import struct
import sys
import time
import numpy as np

Q_BITS = 124
LIMB_BITS = 31
LIMB_MASK = (1 << LIMB_BITS) - 1  # 4 * 31 = 124 exact bits


def u128_bytes_to_limbs(raw_bytes: bytes, shape) -> np.ndarray:
    """Unpacks little-endian 16-byte u128 values into exact 4 x 31-bit int64 limbs."""
    u64 = np.frombuffer(raw_bytes, dtype="<u8").reshape(*shape, 2)
    lo = u64[..., 0]
    hi = u64[..., 1]
    l0 = (lo & np.uint64(LIMB_MASK)).astype(np.int64)
    l1 = ((lo >> np.uint64(31)) & np.uint64(LIMB_MASK)).astype(np.int64)
    l2 = (((lo >> np.uint64(62)) | (hi << np.uint64(2))) & np.uint64(LIMB_MASK)).astype(np.int64)
    l3 = ((hi >> np.uint64(29)) & np.uint64(LIMB_MASK)).astype(np.int64)
    return np.stack([l0, l1, l2, l3], axis=0)


def normalize_limbs(limbs: np.ndarray) -> np.ndarray:
    """Exact carry propagation across 4 x 31-bit limbs modulo 2^124 (works for +/- int64)."""
    c0 = limbs[0] >> LIMB_BITS
    r0 = limbs[0] & LIMB_MASK
    t1 = limbs[1] + c0
    c1 = t1 >> LIMB_BITS
    r1 = t1 & LIMB_MASK
    t2 = limbs[2] + c1
    c2 = t2 >> LIMB_BITS
    r2 = t2 & LIMB_MASK
    r3 = (limbs[3] + c2) & LIMB_MASK
    return np.stack([r0, r1, r2, r3], axis=0)


def add_q(a: np.ndarray, b: np.ndarray) -> np.ndarray:
    return normalize_limbs(a + b)


def sub_q(a: np.ndarray, b: np.ndarray) -> np.ndarray:
    return normalize_limbs(a - b)


def matmul_q_small(a_limbs: np.ndarray, k_small: np.ndarray) -> np.ndarray:
    """Exact `(A @ K) mod 2^124` where `K` is a low-norm int64 matrix (|K| < 2^16)."""
    return normalize_limbs(np.matmul(a_limbs, k_small))


def decompose_u64_pair_signed_base16(lo: np.ndarray, hi: np.ndarray, ell: int) -> np.ndarray:
    """Zero-mean signed base-16 decomposition in [-8, +7] modulo 2^124 (carry-propagated)."""
    out = np.empty((*lo.shape, ell), dtype=np.int64)
    carry = np.zeros(lo.shape, dtype=np.int64)
    mask_f = np.uint64(0xF)
    for b in range(ell):
        bit_off = 4 * b
        if bit_off < 64:
            u_nib = ((lo >> np.uint64(bit_off)) & mask_f).astype(np.int64)
        else:
            u_nib = ((hi >> np.uint64(bit_off - 64)) & mask_f).astype(np.int64)
        nib = u_nib + carry
        ge8 = nib >= 8
        out[..., b] = np.where(ge8, nib - 16, nib)
        carry = ge8.astype(np.int64)
    return out


def gadget_decompose_base16(b_limbs: np.ndarray, d_s: int, ell: int) -> np.ndarray:
    """Standard signed base-16 gadget inverse G^{-1}(B) with entries in [-8, +7]."""
    m_b = d_s * ell
    u = b_limbs.astype(np.uint64)
    lo = u[0] | (u[1] << np.uint64(31)) | ((u[2] & np.uint64(0x3)) << np.uint64(62))
    hi = (u[2] >> np.uint64(2)) | (u[3] << np.uint64(29))
    digits = decompose_u64_pair_signed_base16(lo, hi, ell)  # (d_s, m_b, ell)
    return digits.transpose(0, 2, 1).reshape(m_b, m_b)


def limbs_to_py_ints(limbs: np.ndarray):
    """Converts a 1D vector of 4 x 31-bit limbs into exact Python integers in [0, 2^124)."""
    n = limbs.shape[1]
    res = []
    for i in range(n):
        val = (
            int(limbs[0, i])
            | (int(limbs[1, i]) << 31)
            | (int(limbs[2, i]) << 62)
            | (int(limbs[3, i]) << 93)
        )
        res.append(val)
    return res


class BggWire:
    __slots__ = ("b_mat", "c_vec", "val")

    def __init__(self, b_mat: np.ndarray, c_vec: np.ndarray, val: int):
        self.b_mat = b_mat  # (4, d_s, m_b)
        self.c_vec = c_vec  # (4, m_b)
        self.val = val


def bgg_add(a: BggWire, b: BggWire) -> BggWire:
    return BggWire(add_q(a.b_mat, b.b_mat), add_q(a.c_vec, b.c_vec), a.val + b.val)


def bgg_sub(a: BggWire, b: BggWire) -> BggWire:
    return BggWire(sub_q(a.b_mat, b.b_mat), sub_q(a.c_vec, b.c_vec), a.val - b.val)


def bgg_mul(a: BggWire, b: BggWire, d_s: int, ell: int) -> BggWire:
    g_inv = gadget_decompose_base16(a.b_mat, d_s, ell)
    b_out = matmul_q_small(b.b_mat, g_inv)
    c_out = matmul_q_small(b.c_vec, g_inv)
    if b.val == 1:
        c_out = add_q(c_out, a.c_vec)
    return BggWire(b_out, c_out, a.val * b.val)


def bgg_xor(a: BggWire, b: BggWire, d_s: int, ell: int) -> BggWire:
    ab = bgg_mul(a, b, d_s, ell)
    return bgg_sub(bgg_add(a, b), bgg_add(ab, ab))


def load_dio_artifact(path: str):
    with open(path, "rb") as f:
        header = f.read(64)
        magic = header[:8]
        if magic != b"DMND0001":
            raise ValueError(f"Unsupported .dio magic: {magic!r}")
        (
            l_bits, d_s, n_fhe, base_bits, ell, m_bar,
            t_plain, p_sig, k_sig, m_bar_sig, r_chal, u_smudge, w_out, _reserved
        ) = struct.unpack("<14I", header[8:64])

        w_msg = 1 + l_bits + n_fhe
        d_p = w_msg * d_s
        m_p = m_bar + d_p * ell
        m_b = d_s * ell
        num_active = 1 + r_chal + u_smudge + u_smudge

        a_pub = np.frombuffer(f.read(k_sig * w_out * 4), dtype="<u4").reshape(k_sig, w_out).astype(np.int64)
        omega_prom = np.frombuffer(f.read(w_out * (1 + u_smudge) * 4), dtype="<u4").reshape(w_out, 1 + u_smudge).astype(np.int64)

        e_ct_raw = np.frombuffer(f.read(w_out * num_active * n_fhe * 16), dtype="<u8").reshape(w_out, num_active, n_fhe, 2)
        p_0 = u128_bytes_to_limbs(f.read(m_p * 16), (m_p,))

        k_steps = []
        for _ in range(2 * l_bits):
            mat = np.frombuffer(f.read(m_p * m_p * 4), dtype="<i4").reshape(m_p, m_p).astype(np.int64)
            k_steps.append(mat)

        k_f = np.frombuffer(f.read(m_p * w_msg * m_b * 4), dtype="<i4").reshape(m_p, w_msg * m_b).astype(np.int64)
        b_full = u128_bytes_to_limbs(f.read(w_msg * d_s * m_b * 16), (w_msg, d_s, m_b))
        k_g = np.frombuffer(f.read(m_p * w_out * 4), dtype="<i4").reshape(m_p, w_out).astype(np.int64)

    return {
        "l_bits": l_bits, "d_s": d_s, "n_fhe": n_fhe, "base_bits": base_bits, "ell": ell,
        "m_bar": m_bar, "t_plain": t_plain, "p_sig": p_sig, "k_sig": k_sig,
        "m_bar_sig": m_bar_sig, "r_chal": r_chal, "u_smudge": u_smudge, "w_out": w_out,
        "w_msg": w_msg, "d_p": d_p, "m_p": m_p, "m_b": m_b, "num_active": num_active,
        "a_pub": a_pub, "omega_prom": omega_prom, "e_ct_raw": e_ct_raw,
        "p_0": p_0, "k_steps": k_steps, "k_f": k_f, "b_full": b_full, "k_g": k_g,
    }


def eval_diamond_io(obf: dict, x_bits, cheat_force_phi: bool = False):
    t0 = time.perf_counter()
    l_bits = obf["l_bits"]
    d_s = obf["d_s"]
    n_fhe = obf["n_fhe"]
    ell = obf["ell"]
    w_msg = obf["w_msg"]
    m_b = obf["m_b"]
    t_plain = obf["t_plain"]
    r_chal = obf["r_chal"]
    u_smudge = obf["u_smudge"]
    w_out = obf["w_out"]
    num_active = obf["num_active"]

    # Step 1: Pure mod-q input matrix walk p_L = p_0 @ K_{0, x[0]} @ ... @ K_{L-1, x[L-1]}
    p_cur = obf["p_0"]
    for i, bit in enumerate(x_bits):
        p_cur = matmul_q_small(p_cur, obf["k_steps"][2 * i + int(bit)])

    # Step 2: Bridge p_L @ K_f -> BGG+ wire encodings for [1, x_0..x_{L-1}, t_0..t_{n_fhe-1}]
    c_all = matmul_q_small(p_cur, obf["k_f"]).reshape(4, w_msg, m_b)
    wires = []
    for w in range(w_msg):
        val = 1 if w == 0 else (int(x_bits[w - 1]) if w <= l_bits else 0)
        wires.append(BggWire(obf["b_full"][:, w, :, :], c_all[:, w, :], val))

    one = wires[0]
    xw = wires[1 : 1 + l_bits]
    tw = wires[1 + l_bits : 1 + l_bits + n_fhe]

    # Step 3: Public nonlinear BGG+ circuit (trigger phi, challenge bits d[0..16], smudging psi[0..8])
    not_x = [bgg_sub(one, xw[i]) for i in range(l_bits)]
    x01 = bgg_mul(xw[0], xw[1], d_s, ell)
    x02 = bgg_mul(xw[0], xw[2], d_s, ell)
    x03 = bgg_mul(xw[0], xw[3], d_s, ell)
    x12 = bgg_mul(xw[1], xw[2], d_s, ell)
    x13 = bgg_mul(xw[1], xw[3], d_s, ell)
    x23 = bgg_mul(xw[2], xw[3], d_s, ell)

    xor01 = bgg_sub(bgg_add(xw[0], xw[1]), bgg_add(x01, x01))
    nand23 = bgg_sub(one, x23)
    phi = bgg_mul(xor01, nand23, d_s, ell)

    d_wires = [xw[0], xw[1], xw[2], xw[3]]
    for k in range(4):
        a_idx = (4 + k) % l_bits
        b_idx = (5 + k) % l_bits
        if a_idx == 0 and b_idx == 1:
            d_wires.append(xor01)
        else:
            d_wires.append(bgg_xor(xw[a_idx], xw[b_idx], d_s, ell))
    d14 = bgg_mul(not_x[0], not_x[l_bits - 1], d_s, ell)
    d15 = bgg_mul(xw[0], not_x[l_bits - 2], d_s, ell)
    d_wires.extend([x01, x02, x03, x12, x13, x23, d14, d15])

    psi_wires = [not_x[0], not_x[1], not_x[2], not_x[3], x01, x02, d14, d15]

    active = [one]
    for r in range(r_chal):
        active.append(bgg_mul(phi, d_wires[r], d_s, ell))
    for u in range(u_smudge):
        active.append(bgg_mul(phi, psi_wires[u], d_s, ell))
    for u in range(u_smudge):
        active.append(psi_wires[u])

    if cheat_force_phi:
        for a in range(1, 1 + r_chal + u_smudge):
            active[a].val = 1

    # Step 4: Multiply hidden FHE key encodings c_{t_j} by active wire encodings
    g_inv_bt = [gadget_decompose_base16(tw[j].b_mat, d_s, ell) for j in range(n_fhe)]
    last_start = (d_s - 1) * ell
    c_tw_last = np.empty((4, num_active * n_fhe * ell), dtype=np.int64)
    for a in range(num_active):
        wa = active[a]
        for j in range(n_fhe):
            prod = matmul_q_small(wa.c_vec, g_inv_bt[j])
            if wa.val == 1:
                prod = add_q(prod, tw[j].c_vec)
            slot = (a * n_fhe + j) * ell
            c_tw_last[:, slot : slot + ell] = prod[:, last_start : last_start + ell]

    # Step 5: Dot against zero-mean signed base-16 digits of public ciphertext matrix E[z]
    e_lo = obf["e_ct_raw"][..., 0]
    e_hi = obf["e_ct_raw"][..., 1]
    e_digits = decompose_u64_pair_signed_base16(e_lo, e_hi, ell)
    e_flat_t = e_digits.reshape(w_out, num_active * n_fhe * ell).T  # (num_active*n_fhe*ell, w_out)
    val_out_limbs = matmul_q_small(c_tw_last, e_flat_t)

    # Step 6: Terminal keyless unmasking via K_G, rounding mod T_plain, and PROM unmask H_2(x)
    u_mask_limbs = matmul_q_small(p_cur, obf["k_g"])
    raw_ints = limbs_to_py_ints(sub_q(val_out_limbs, u_mask_limbs))

    delta_shift = Q_BITS - (t_plain.bit_length() - 1)
    half_delta = 1 << (delta_shift - 1)
    q_mask = (1 << Q_BITS) - 1
    psi_bits = [w.val for w in psi_wires]
    d_bits = [w.val for w in d_wires]

    z_sig = []
    for o in range(w_out):
        shifted = (raw_ints[o] + half_delta) & q_mask
        slot_masked = (shifted >> delta_shift) % t_plain
        h2 = int(obf["omega_prom"][o, 0])
        for u in range(u_smudge):
            if psi_bits[u] == 1:
                h2 = (h2 + int(obf["omega_prom"][o, 1 + u])) % t_plain
        unmasked = (slot_masked - h2) % t_plain
        if unmasked >= t_plain // 2:
            unmasked -= t_plain
        z_sig.append(unmasked)

    # Public target hash h(x) = G_sig * d(x) mod 65536
    h_target = []
    for row in range(obf["k_sig"]):
        acc = 0
        for dig in range(8):
            acc = (acc + d_bits[row * 8 + dig] * (1 << (2 * dig))) % obf["p_sig"]
        h_target.append(acc)

    elapsed_ms = (time.perf_counter() - t0) * 1000.0
    return {
        "phi": phi.val,
        "h_target": h_target,
        "z_sig": z_sig,
        "elapsed_ms": elapsed_ms,
    }


def adversarial_direct_ciphertext_attack(obf: dict, probe_x) -> bool:
    """Attempts to directly decrypt secret trapdoor wire a=1 in E[z] using c_{1*t_j}."""
    l_bits = obf["l_bits"]
    d_s = obf["d_s"]
    n_fhe = obf["n_fhe"]
    ell = obf["ell"]
    w_msg = obf["w_msg"]
    m_b = obf["m_b"]
    t_plain = obf["t_plain"]
    m_bar_sig = obf["m_bar_sig"]
    w_out = obf["w_out"]

    p_cur = obf["p_0"]
    for i, bit in enumerate(probe_x):
        p_cur = matmul_q_small(p_cur, obf["k_steps"][2 * i + int(bit)])
    c_all = matmul_q_small(p_cur, obf["k_f"]).reshape(4, w_msg, m_b)
    c_one = c_all[:, 0, :]
    last_start = (d_s - 1) * ell

    c_one_t = np.empty((4, n_fhe * ell), dtype=np.int64)
    for j in range(n_fhe):
        w_idx = 1 + l_bits + j
        g_inv_bt = gadget_decompose_base16(obf["b_full"][:, w_idx, :, :], d_s, ell)
        prod = add_q(matmul_q_small(c_one, g_inv_bt), c_all[:, w_idx, :])
        c_one_t[:, j * ell : (j + 1) * ell] = prod[:, last_start : last_start + ell]

    # Isolate wire a = 1 (which encrypts -R_sig[:, 0] || [1, 0..0])
    e1_lo = obf["e_ct_raw"][:, 1, :, 0]
    e1_hi = obf["e_ct_raw"][:, 1, :, 1]
    e1_digits = decompose_u64_pair_signed_base16(e1_lo, e1_hi, ell)
    e1_flat_t = e1_digits.reshape(w_out, n_fhe * ell).T
    raw_limbs = matmul_q_small(c_one_t, e1_flat_t)
    u_mask_limbs = matmul_q_small(p_cur, obf["k_g"])

    raw_ints = limbs_to_py_ints(raw_limbs)
    unmasked_ints = limbs_to_py_ints(sub_q(raw_limbs, u_mask_limbs))

    delta_shift = Q_BITS - (t_plain.bit_length() - 1)
    half_delta = 1 << (delta_shift - 1)
    q_mask = (1 << Q_BITS) - 1

    def decode(vals):
        out = []
        for v in vals:
            slot = (((v + half_delta) & q_mask) >> delta_shift) % t_plain
            if slot >= t_plain // 2:
                slot -= t_plain
            out.append(slot)
        return out

    raw_dec = decode(raw_ints)
    unmasked_dec = decode(unmasked_ints)

    def looks_like_trapdoor(arr):
        return (
            all(abs(v) <= 1 for v in arr[:m_bar_sig])
            and arr[m_bar_sig] == 1
            and all(v == 0 for v in arr[m_bar_sig + 1 :])
        )

    raw_spread = max(abs(v) for v in raw_dec[m_bar_sig + 1 :])
    unmasked_spread = max(abs(v) for v in unmasked_dec[m_bar_sig + 1 :])
    return (
        not looks_like_trapdoor(raw_dec)
        and not looks_like_trapdoor(unmasked_dec)
        and raw_spread > 10
        and unmasked_spread > 10
    )


def verify_isis_signature(a_pub: np.ndarray, p_sig: int, t_plain: int, h_target, z_sig) -> bool:
    max_abs = max(abs(v) for v in z_sig)
    if max_abs == 0 or max_abs >= t_plain // 2:
        return False
    z_vec = np.array(z_sig, dtype=np.int64)
    prod = (a_pub @ z_vec) % p_sig
    return all(int(prod[r]) == h_target[r] for r in range(len(h_target)))


def main():
    script_dir = os.path.dirname(os.path.abspath(__file__))
    flat_dio = os.path.join(script_dir, "tier1_L6.dio")
    nested_dio = os.path.join(script_dir, "out", "tier1_L6.dio")
    default_dio = flat_dio if os.path.isfile(flat_dio) else (nested_dio if os.path.isfile(nested_dio) else flat_dio)
    dio_path = sys.argv[1] if len(sys.argv) >= 2 else default_dio
    display_path = os.path.relpath(dio_path)

    if not os.path.isfile(dio_path):
        print(f"Artifact not found: {display_path}")
        print("Usage: python3 eval_diamond_io.py [tier1_L6.dio]")
        sys.exit(1)

    t_load = time.perf_counter()
    obf = load_dio_artifact(dio_path)
    load_ms = (time.perf_counter() - t_load) * 1000.0
    size_mb = os.path.getsize(dio_path) / (1024.0 * 1024.0)

    print("=========================================================================")
    print(" Independent Zero-Dependency Standard `mod q` Matrix Evaluator (Python)")
    print("=========================================================================")
    print(f" Artifact : {display_path} ({size_mb:.2f} MB, loaded in {load_ms:.1f} ms)")
    print(
        f" Params   : L = {obf['l_bits']} bits, q = 2^124, T_plain = {obf['t_plain']}, "
        f"m_P = {obf['m_p']}, W_out = {obf['w_out']}"
    )

    total_inputs = 1 << obf["l_bits"]
    auth_ok = 0
    auth_total = 0
    reject_ok = 0
    reject_total = 0
    max_sig_norm = 0
    times = []
    first_unauth = None

    for mask in range(total_inputs):
        x_bits = [(mask >> b) & 1 for b in range(obf["l_bits"])]
        res = eval_diamond_io(obf, x_bits)
        times.append(res["elapsed_ms"])
        if res["phi"] == 1:
            auth_total += 1
            ok = verify_isis_signature(
                obf["a_pub"], obf["p_sig"], obf["t_plain"], res["h_target"], res["z_sig"]
            )
            if ok:
                auth_ok += 1
                norm = max(abs(v) for v in res["z_sig"])
                if norm > max_sig_norm:
                    max_sig_norm = norm
            if auth_total <= 3:
                print(
                    f" [AUTH   x={x_bits}] h={res['h_target']} | ||z||_inf={max(abs(v) for v in res['z_sig'])} "
                    f"| A_pub*z===h(x): {ok} ({res['elapsed_ms']:.1f} ms)"
                )
        else:
            reject_total += 1
            if first_unauth is None:
                first_unauth = x_bits
            ok = all(v == 0 for v in res["z_sig"])
            if ok:
                reject_ok += 1
            if reject_total <= 2:
                print(f" [REJECT x={x_bits}] refused_with_zeros: {ok} ({res['elapsed_ms']:.1f} ms)")

    # Adversarial check 1: force phi=1 on unauthorized input
    cheat_res = eval_diamond_io(obf, first_unauth, cheat_force_phi=True)
    cheat_defeated = not verify_isis_signature(
        obf["a_pub"], obf["p_sig"], obf["t_plain"], cheat_res["h_target"], cheat_res["z_sig"]
    )
    # Adversarial check 2: direct E[z] secret trapdoor extraction
    direct_ct_defeated = adversarial_direct_ciphertext_attack(obf, first_unauth)

    print("-------------------------------------------------------------------------")
    print(f" Independent Python Eval Results across all {total_inputs} inputs:")
    print(f"   Authorized PQ ISIS signatures verified     : {auth_ok}/{auth_total} (max ||z||_inf = {max_sig_norm} << 65536)")
    print(f"   Unauthorized inputs cleanly refused        : {reject_ok}/{reject_total}")
    print(f"   Adversarial wire-flip (x={first_unauth}) defeated : {cheat_defeated}")
    print(f"   Adversarial direct E[z] extraction defeated: {direct_ct_defeated}")
    print(f"   Average Python/NumPy Eval runtime          : {sum(times)/len(times):.1f} ms / input")
    print("=========================================================================")

    assert auth_ok == auth_total, "Authorized signature verification failed"
    assert reject_ok == reject_total, "Unauthorized refusal check failed"
    assert cheat_defeated, "Adversarial wire-flip tamper test failed"
    assert direct_ct_defeated, "Adversarial direct E[z] extraction test failed"


if __name__ == "__main__":
    main()
