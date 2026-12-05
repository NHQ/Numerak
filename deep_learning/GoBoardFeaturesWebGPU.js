/**
 * GoBoardFeaturesWebGPU: Pure-Integer Batched WebGPU Go Feature Extractor,
 * Tactical Move Scorer, and 2-Hop Bouzy / Exact Tromp-Taylor Evaluator (5x5 .. 19x19).
 *
 * Eliminates the single-threaded JS CPU bottleneck (`extractGoNxNGraphSample` +
 * `scoreTacticalMoves` + `evaluatePositionHalfPts`) by computing all 32 D4-equivariant
 * per-intersection feature bits, 12-word legality bitmasks, MoGo/Fuego tactical move
 * priors, and Bouzy/Tromp-Taylor positional scores across an entire batch of boards
 * in a single pure-integer workgroup-SRAM compute dispatch (zero floating-point math,
 * zero global-memory board clones, zero per-move BFS).
 */

import {
    EMPTY,
    BLACK,
    WHITE,
    transformNxNCoord,
    extractGoNxNGraphSample
} from './GoEngineNxN.js';

export const GO_GPU_BOARD_WORDS = 100; // 8 header u32s + 92 packed cell u32s (up to 368 cells)
export const GO_GPU_META_STRIDE = 12;  // [bouzyScore, emptyCnt, posMoves, ladderCnt, 8 x ladderCand]

const WGSL_GO_BOARD_FEATURES = /* wgsl */ `
struct Params {
    batch_size: u32,
    board_n: u32,
    num_cells: u32,
    num_actions: u32,
    _pad0: u32,
    _pad1: u32,
    _pad2: u32,
    _pad3: u32,
};

@group(0) @binding(0) var<uniform> P: Params;
@group(0) @binding(1) var<storage, read> boards_in: array<u32>;
@group(0) @binding(2) var<storage, read_write> feat_out: array<u32>;
@group(0) @binding(3) var<storage, read_write> legal_out: array<u32>;
@group(0) @binding(4) var<storage, read_write> tac_out: array<i32>;
@group(0) @binding(5) var<storage, read_write> meta_out: array<i32>;

const BOARD_WORDS: u32 = 100u;
const META_STRIDE: u32 = 12u;
const INVALID_IDX: u32 = 0xFFFFFFFFu;

var<workgroup> wg_cells: array<u32, 364>;
var<workgroup> wg_root: array<atomic<u32>, 364>;
var<workgroup> wg_size: array<atomic<u32>, 364>;
var<workgroup> wg_lib_cnt: array<atomic<u32>, 364>;
var<workgroup> wg_lib0: array<u32, 364>;
var<workgroup> wg_lib1: array<u32, 364>;
var<workgroup> wg_lib2: array<u32, 364>;
var<workgroup> wg_inf1: array<i32, 364>;
var<workgroup> wg_legal: array<atomic<u32>, 12>;
var<workgroup> wg_corner_occ: array<atomic<u32>, 4>;
var<workgroup> wg_changed: atomic<u32>;
var<workgroup> wg_flag_u: u32;
var<workgroup> wg_pos_moves: atomic<u32>;
var<workgroup> wg_black_pts: atomic<i32>;
var<workgroup> wg_white_pts: atomic<i32>;
var<workgroup> wg_empty_cnt: atomic<u32>;
var<workgroup> wg_ladder_cnt: atomic<u32>;

fn transform_coord(idx: u32, N: u32, sym: u32) -> u32 {
    var r = idx / N;
    var c = idx % N;
    if ((sym & 4u) != 0u) {
        let t = r;
        r = c;
        c = t;
    }
    if ((sym & 1u) != 0u) {
        r = N - 1u - r;
    }
    if ((sym & 2u) != 0u) {
        c = N - 1u - c;
    }
    return r * N + c;
}

fn add_unique_lib3(
    x: u32,
    u0: ptr<function, u32>,
    u1: ptr<function, u32>,
    u2: ptr<function, u32>,
    ucnt: ptr<function, u32>
) {
    let c = *ucnt;
    if (c >= 3u) { return; }
    if (c == 0u) {
        *u0 = x;
        *ucnt = 1u;
        return;
    }
    if (x == *u0) { return; }
    if (c == 1u) {
        *u1 = x;
        *ucnt = 2u;
        return;
    }
    if (x == *u1) { return; }
    *u2 = x;
    *ucnt = 3u;
}

fn is_in_roots4(rt: u32, r0: u32, r1: u32, r2: u32, r3: u32, cnt: u32) -> bool {
    if (cnt > 0u && rt == r0) { return true; }
    if (cnt > 1u && rt == r1) { return true; }
    if (cnt > 2u && rt == r2) { return true; }
    if (cnt > 3u && rt == r3) { return true; }
    return false;
}

@compute @workgroup_size(64)
fn extract_and_score_boards(
    @builtin(workgroup_id) wid: vec3<u32>,
    @builtin(local_invocation_id) lid: vec3<u32>
) {
    let b = wid.x;
    let tid = lid.x;
    if (b >= P.batch_size) { return; }

    let N = P.board_n;
    let num_cells = P.num_cells;
    let num_actions = P.num_actions;
    let base = b * BOARD_WORDS;
    let mb = b * META_STRIDE;

    let to_play = boards_in[base + 1u];
    let ko_raw = bitcast<i32>(boards_in[base + 2u]);
    let pm_raw = bitcast<i32>(boards_in[base + 3u]);
    let plies = boards_in[base + 4u];
    let consec_passes = boards_in[base + 5u];
    let komi_half_pts = bitcast<i32>(boards_in[base + 6u]);
    let sym = boards_in[base + 7u];

    let is_white_turn = (to_play == 2u);
    let ko_norm = select(-1, i32(transform_coord(u32(ko_raw), N, sym)), ko_raw >= 0 && ko_raw < i32(num_cells));
    let pm_norm = select(pm_raw, i32(transform_coord(u32(pm_raw), N, sym)), pm_raw >= 0 && pm_raw < i32(num_cells));
    let has_pm = (pm_norm >= 0 && pm_norm < i32(num_cells));
    let pm_r = select(-10, pm_norm / i32(N), has_pm);
    let pm_c = select(-10, pm_norm % i32(N), has_pm);

    let fuseki_limit = select(6u, 14u, N >= 19u);
    let check_fuseki = (N >= 9u) && (plies < fuseki_limit);
    let q_span = select(4u, 6u, N >= 19u);

    // Pass 0: Reset workgroup accumulators and unpack normalized board into SRAM
    if (tid == 0u) {
        atomicStore(&wg_changed, 0u);
        atomicStore(&wg_pos_moves, 0u);
        atomicStore(&wg_black_pts, 0);
        atomicStore(&wg_white_pts, 0);
        atomicStore(&wg_empty_cnt, 0u);
        atomicStore(&wg_ladder_cnt, 0u);
        wg_flag_u = 0u;
    }
    if (tid < 12u) {
        atomicStore(&wg_legal[tid], 0u);
    }
    if (tid < 4u) {
        atomicStore(&wg_corner_occ[tid], 0u);
    }
    for (var i: u32 = tid; i < num_cells; i += 64u) {
        let word = boards_in[base + 8u + (i >> 2u)];
        let raw_v = (word >> ((i & 3u) * 8u)) & 0xFFu;
        var norm_v = raw_v;
        if (is_white_turn && raw_v != 0u) {
            norm_v = select(1u, 2u, raw_v == 1u);
        }
        let dst = transform_coord(i, N, sym);
        wg_cells[dst] = norm_v;
        atomicStore(&wg_size[i], 0u);
        atomicStore(&wg_lib_cnt[i], 0u);
        wg_lib0[i] = INVALID_IDX;
        wg_lib1[i] = INVALID_IDX;
        wg_lib2[i] = INVALID_IDX;
    }
    workgroupBarrier();

    // Initialize chain roots & corner quadrant occupancy in normalized coordinates
    for (var i: u32 = tid; i < num_cells; i += 64u) {
        let v = wg_cells[i];
        atomicStore(&wg_root[i], select(INVALID_IDX, i, v != 0u));
        if (v != 0u && check_fuseki) {
            let r = i / N;
            let c = i % N;
            if (r < q_span && c < q_span) { atomicStore(&wg_corner_occ[0], 1u); }
            if (r < q_span && c >= N - q_span) { atomicStore(&wg_corner_occ[1], 1u); }
            if (r >= N - q_span && c < q_span) { atomicStore(&wg_corner_occ[2], 1u); }
            if (r >= N - q_span && c >= N - q_span) { atomicStore(&wg_corner_occ[3], 1u); }
        }
    }
    workgroupBarrier();

    // Pass 1: Parallel Shiloach-Vishkin union-find over same-color orthogonal edges (<= 9 iters)
    for (var iter: u32 = 0u; iter < 16u; iter++) {
        if (tid == 0u) {
            atomicStore(&wg_changed, 0u);
        }
        workgroupBarrier();

        for (var i: u32 = tid; i < num_cells; i += 64u) {
            let v = wg_cells[i];
            if (v == 0u) { continue; }
            let r = i / N;
            let c = i % N;
            if (c + 1u < N) {
                let nb = i + 1u;
                if (wg_cells[nb] == v) {
                    let ri = atomicLoad(&wg_root[i]);
                    let rn = atomicLoad(&wg_root[nb]);
                    if (ri != rn) {
                        let lo = min(ri, rn);
                        let hi = max(ri, rn);
                        let old = atomicMin(&wg_root[hi], lo);
                        if (lo < old) { atomicStore(&wg_changed, 1u); }
                    }
                }
            }
            if (r + 1u < N) {
                let nb = i + N;
                if (wg_cells[nb] == v) {
                    let ri = atomicLoad(&wg_root[i]);
                    let rn = atomicLoad(&wg_root[nb]);
                    if (ri != rn) {
                        let lo = min(ri, rn);
                        let hi = max(ri, rn);
                        let old = atomicMin(&wg_root[hi], lo);
                        if (lo < old) { atomicStore(&wg_changed, 1u); }
                    }
                }
            }
        }
        workgroupBarrier();

        for (var i: u32 = tid; i < num_cells; i += 64u) {
            if (wg_cells[i] == 0u) { continue; }
            var rt = atomicLoad(&wg_root[i]);
            var p = atomicLoad(&wg_root[rt]);
            if (p < rt) {
                while (p < rt) {
                    rt = p;
                    p = atomicLoad(&wg_root[rt]);
                }
                atomicStore(&wg_root[i], rt);
                atomicStore(&wg_changed, 1u);
            }
        }
        workgroupBarrier();

        if (tid == 0u) {
            wg_flag_u = atomicLoad(&wg_changed);
        }
        if (workgroupUniformLoad(&wg_flag_u) == 0u) {
            break;
        }
    }

    // Pass 2: Exact chain sizes & exact deduplicated distinct liberties (with exact first 3 coords)
    for (var i: u32 = tid; i < num_cells; i += 64u) {
        let v = wg_cells[i];
        if (v != 0u) {
            let rt = atomicLoad(&wg_root[i]);
            atomicAdd(&wg_size[rt], 1u);
        } else {
            let r = i / N;
            let c = i % N;
            var r0: u32 = INVALID_IDX;
            var r1: u32 = INVALID_IDX;
            var r2: u32 = INVALID_IDX;
            var r3: u32 = INVALID_IDX;
            var rcnt: u32 = 0u;

            if (r > 0u && wg_cells[i - N] != 0u) {
                let rt = atomicLoad(&wg_root[i - N]);
                r0 = rt;
                rcnt = 1u;
            }
            if (r + 1u < N && wg_cells[i + N] != 0u) {
                let rt = atomicLoad(&wg_root[i + N]);
                if (!is_in_roots4(rt, r0, r1, r2, r3, rcnt)) {
                    if (rcnt == 0u) { r0 = rt; } else { r1 = rt; }
                    rcnt += 1u;
                }
            }
            if (c > 0u && wg_cells[i - 1u] != 0u) {
                let rt = atomicLoad(&wg_root[i - 1u]);
                if (!is_in_roots4(rt, r0, r1, r2, r3, rcnt)) {
                    if (rcnt == 0u) { r0 = rt; } else if (rcnt == 1u) { r1 = rt; } else { r2 = rt; }
                    rcnt += 1u;
                }
            }
            if (c + 1u < N && wg_cells[i + 1u] != 0u) {
                let rt = atomicLoad(&wg_root[i + 1u]);
                if (!is_in_roots4(rt, r0, r1, r2, r3, rcnt)) {
                    if (rcnt == 0u) { r0 = rt; } else if (rcnt == 1u) { r1 = rt; } else if (rcnt == 2u) { r2 = rt; } else { r3 = rt; }
                    rcnt += 1u;
                }
            }

            for (var k: u32 = 0u; k < rcnt; k++) {
                var rt = r0;
                if (k == 1u) { rt = r1; }
                else if (k == 2u) { rt = r2; }
                else if (k == 3u) { rt = r3; }
                let slot = atomicAdd(&wg_lib_cnt[rt], 1u);
                if (slot == 0u) { wg_lib0[rt] = i; }
                else if (slot == 1u) { wg_lib1[rt] = i; }
                else if (slot == 2u) { wg_lib2[rt] = i; }
            }
        }
    }
    workgroupBarrier();

    // Pass 3: Zero-atomic gather 1-hop Bouzy influence (normalized POV) + stone points & empty count
    var loc_b_pts: i32 = 0;
    var loc_w_pts: i32 = 0;
    var loc_empty: u32 = 0u;

    for (var i: u32 = tid; i < num_cells; i += 64u) {
        let v = wg_cells[i];
        var inf1_val: i32 = 0;
        if (v == 0u) {
            loc_empty += 1u;
        } else {
            let rt = atomicLoad(&wg_root[i]);
            let l = atomicLoad(&wg_lib_cnt[rt]);
            let is_own = (v == 1u);
            let sign_n = select(-1, 1, is_own);
            let is_raw_black = select(is_own, !is_own, is_white_turn);
            if (l == 1u) {
                if (!is_own) {
                    if (is_raw_black) { loc_w_pts += 2; } else { loc_b_pts += 2; }
                    inf1_val -= sign_n * 8;
                }
            } else {
                let s_pts = select(2, 1, l == 2u && !is_own);
                if (is_raw_black) { loc_b_pts += s_pts; } else { loc_w_pts += s_pts; }
                inf1_val += sign_n * select(7, 12, l >= 3u);
            }
        }

        let r = i / N;
        let c = i % N;
        // Orthogonal 1-hop radiation gather
        if (r > 0u) {
            let nv = wg_cells[i - N];
            if (nv != 0u) {
                let nl = atomicLoad(&wg_lib_cnt[atomicLoad(&wg_root[i - N])]);
                if (nl >= 2u) { inf1_val += select(-1, 1, nv == 1u) * select(3, 5, nl >= 3u); }
            }
        }
        if (r + 1u < N) {
            let nv = wg_cells[i + N];
            if (nv != 0u) {
                let nl = atomicLoad(&wg_lib_cnt[atomicLoad(&wg_root[i + N])]);
                if (nl >= 2u) { inf1_val += select(-1, 1, nv == 1u) * select(3, 5, nl >= 3u); }
            }
        }
        if (c > 0u) {
            let nv = wg_cells[i - 1u];
            if (nv != 0u) {
                let nl = atomicLoad(&wg_lib_cnt[atomicLoad(&wg_root[i - 1u])]);
                if (nl >= 2u) { inf1_val += select(-1, 1, nv == 1u) * select(3, 5, nl >= 3u); }
            }
        }
        if (c + 1u < N) {
            let nv = wg_cells[i + 1u];
            if (nv != 0u) {
                let nl = atomicLoad(&wg_lib_cnt[atomicLoad(&wg_root[i + 1u])]);
                if (nl >= 2u) { inf1_val += select(-1, 1, nv == 1u) * select(3, 5, nl >= 3u); }
            }
        }
        // Diagonal 1-hop radiation gather
        if (r > 0u && c > 0u) {
            let nv = wg_cells[i - N - 1u];
            if (nv != 0u) {
                let nl = atomicLoad(&wg_lib_cnt[atomicLoad(&wg_root[i - N - 1u])]);
                if (nl >= 2u) { inf1_val += select(-1, 1, nv == 1u) * select(1, 2, nl >= 3u); }
            }
        }
        if (r > 0u && c + 1u < N) {
            let nv = wg_cells[i - N + 1u];
            if (nv != 0u) {
                let nl = atomicLoad(&wg_lib_cnt[atomicLoad(&wg_root[i - N + 1u])]);
                if (nl >= 2u) { inf1_val += select(-1, 1, nv == 1u) * select(1, 2, nl >= 3u); }
            }
        }
        if (r + 1u < N && c > 0u) {
            let nv = wg_cells[i + N - 1u];
            if (nv != 0u) {
                let nl = atomicLoad(&wg_lib_cnt[atomicLoad(&wg_root[i + N - 1u])]);
                if (nl >= 2u) { inf1_val += select(-1, 1, nv == 1u) * select(1, 2, nl >= 3u); }
            }
        }
        if (r + 1u < N && c + 1u < N) {
            let nv = wg_cells[i + N + 1u];
            if (nv != 0u) {
                let nl = atomicLoad(&wg_lib_cnt[atomicLoad(&wg_root[i + N + 1u])]);
                if (nl >= 2u) { inf1_val += select(-1, 1, nv == 1u) * select(1, 2, nl >= 3u); }
            }
        }
        wg_inf1[i] = inf1_val;
    }
    if (tid == 0u) {
        // Pass is always legal
        atomicOr(&wg_legal[num_cells >> 5u], 1u << (num_cells & 31u));
    }
    workgroupBarrier();

    // Pass 4: 2-hop Bouzy diffusion + 32-bit feature extraction + legality + tactical move scores
    var loc_pos_moves: u32 = 0u;
    let feat_base = b * num_cells;
    let tac_base = b * num_actions;

    for (var i: u32 = tid; i < num_cells; i += 64u) {
        let r = i / N;
        let c = i % N;
        let dr_e = min(r, N - 1u - r);
        let dc_e = min(c, N - 1u - c);
        let ed = min(dr_e, dc_e);
        let v = wg_cells[i];

        // 2-hop Bouzy diffusion (both normalized POV for features and raw Black-positive for score)
        let inf_i = wg_inf1[i];
        var f_norm: i32 = inf_i * 2;
        var f_raw: i32 = select(inf_i, -inf_i, is_white_turn) * 2;

        // Collect orthogonal neighbor stats simultaneously
        var orth_deg: u32 = 0u;
        var own_nbs: u32 = 0u;
        var opp_nbs: u32 = 0u;
        var empty_nbs: u32 = 0u;
        var adj_w_atari: bool = false;
        var adj_w_2lib: bool = false;
        var adj_b_atari: bool = false;
        var adj_b_threat: bool = false;
        var saves_atari_raw: u32 = 0u;
        var puts_opp_atari_raw: u32 = 0u;

        var own_r0: u32 = INVALID_IDX;
        var own_r1: u32 = INVALID_IDX;
        var own_r2: u32 = INVALID_IDX;
        var own_r3: u32 = INVALID_IDX;
        var own_rcnt: u32 = 0u;

        var cap_r0: u32 = INVALID_IDX;
        var cap_r1: u32 = INVALID_IDX;
        var cap_r2: u32 = INVALID_IDX;
        var cap_r3: u32 = INVALID_IDX;
        var cap_rcnt: u32 = 0u;

        var u0: u32 = INVALID_IDX;
        var u1: u32 = INVALID_IDX;
        var u2: u32 = INVALID_IDX;
        var u_cnt: u32 = 0u;

        var nb_list: array<u32, 4>;
        if (r > 0u) { nb_list[orth_deg] = i - N; orth_deg += 1u; }
        if (r + 1u < N) { nb_list[orth_deg] = i + N; orth_deg += 1u; }
        if (c > 0u) { nb_list[orth_deg] = i - 1u; orth_deg += 1u; }
        if (c + 1u < N) { nb_list[orth_deg] = i + 1u; orth_deg += 1u; }

        for (var k: u32 = 0u; k < orth_deg; k++) {
            let nb = nb_list[k];
            let nf = wg_inf1[nb];
            f_norm += (clamp(nf, -14, 14) >> 1u);
            let nf_r = select(nf, -nf, is_white_turn);
            f_raw += (clamp(nf_r, -14, 14) >> 1u);

            let nv = wg_cells[nb];
            if (nv == 0u) {
                empty_nbs += 1u;
                add_unique_lib3(nb, &u0, &u1, &u2, &u_cnt);
            } else if (nv == 1u) {
                own_nbs += 1u;
                let rt = atomicLoad(&wg_root[nb]);
                let nl = atomicLoad(&wg_lib_cnt[rt]);
                let nsz = atomicLoad(&wg_size[rt]);
                if (nl == 1u) {
                    adj_b_atari = true;
                    adj_b_threat = true;
                    saves_atari_raw += nsz;
                } else if (nl == 2u) {
                    adj_b_threat = true;
                }
                if (!is_in_roots4(rt, own_r0, own_r1, own_r2, own_r3, own_rcnt)) {
                    if (own_rcnt == 0u) { own_r0 = rt; }
                    else if (own_rcnt == 1u) { own_r1 = rt; }
                    else if (own_rcnt == 2u) { own_r2 = rt; }
                    else { own_r3 = rt; }
                    own_rcnt += 1u;
                }
            } else {
                opp_nbs += 1u;
                let rt = atomicLoad(&wg_root[nb]);
                let nl = atomicLoad(&wg_lib_cnt[rt]);
                let nsz = atomicLoad(&wg_size[rt]);
                if (nl == 1u) {
                    adj_w_atari = true;
                    add_unique_lib3(nb, &u0, &u1, &u2, &u_cnt);
                    if (!is_in_roots4(rt, cap_r0, cap_r1, cap_r2, cap_r3, cap_rcnt)) {
                        if (cap_rcnt == 0u) { cap_r0 = rt; }
                        else if (cap_rcnt == 1u) { cap_r1 = rt; }
                        else if (cap_rcnt == 2u) { cap_r2 = rt; }
                        else { cap_r3 = rt; }
                        cap_rcnt += 1u;
                    }
                } else if (nl == 2u) {
                    adj_w_2lib = true;
                    puts_opp_atari_raw += nsz;
                }
            }
        }

        if (v == 0u) {
            if (ed == 0u) {
                if (f_norm >= 8) { f_norm += 4; }
                else if (f_norm <= -8) { f_norm -= 4; }
                if (f_raw >= 8) { f_raw += 4; }
                else if (f_raw <= -8) { f_raw -= 4; }
            }
            if (f_raw >= 20) { loc_b_pts += 2; }
            else if (f_raw >= 10) { loc_b_pts += 1; }
            else if (f_raw <= -20) { loc_w_pts += 2; }
            else if (f_raw <= -10) { loc_w_pts += 1; }
        }

        var fm: u32 = 0u;
        if (ed == 0u) { fm |= (1u << 15u); }
        else if (ed == 1u) { fm |= (1u << 16u); }
        else if (ed == 2u) { fm |= (1u << 17u); }
        else { fm |= (1u << 18u); }

        if (has_pm) {
            let drp = abs(i32(r) - pm_r);
            let dcp = abs(i32(c) - pm_c);
            if (i32(i) == pm_norm) { fm |= (1u << 19u); }
            else if (drp + dcp == 1) { fm |= (1u << 20u); }
            else if (drp == 1 && dcp == 1) { fm |= (1u << 21u); }
        }

        if (own_nbs > 0u) { fm |= (1u << 22u); }
        if (opp_nbs > 0u) { fm |= (1u << 23u); }

        if (f_norm >= 10) { fm |= (1u << 28u); }
        else if (f_norm <= -10) { fm |= (1u << 29u); }
        else if (own_nbs > 0u || opp_nbs > 0u || f_norm != 0) { fm |= (1u << 30u); }

        var tsc: i32 = -1000000;

        if (v == 1u) {
            fm |= (1u << 0u);
            let l = atomicLoad(&wg_lib_cnt[atomicLoad(&wg_root[i])]);
            if (l == 1u) { fm |= (1u << 3u); }
            else if (l == 2u) { fm |= (1u << 4u); }
            else { fm |= (1u << 5u); }
        } else if (v == 2u) {
            fm |= (1u << 1u);
            let l = atomicLoad(&wg_lib_cnt[atomicLoad(&wg_root[i])]);
            if (l == 1u) { fm |= (1u << 6u); }
            else if (l == 2u) { fm |= (1u << 7u); }
            else { fm |= (1u << 8u); }
        } else {
            fm |= (1u << 2u);

            // Diagonal neighbor counts for true-eye & shape features
            var diag_deg: u32 = 0u;
            var own_diag: u32 = 0u;
            var opp_diag: u32 = 0u;
            if (r > 0u && c > 0u) {
                diag_deg += 1u;
                let dv = wg_cells[i - N - 1u];
                if (dv == 1u) { own_diag += 1u; } else if (dv == 2u) { opp_diag += 1u; }
            }
            if (r > 0u && c + 1u < N) {
                diag_deg += 1u;
                let dv = wg_cells[i - N + 1u];
                if (dv == 1u) { own_diag += 1u; } else if (dv == 2u) { opp_diag += 1u; }
            }
            if (r + 1u < N && c > 0u) {
                diag_deg += 1u;
                let dv = wg_cells[i + N - 1u];
                if (dv == 1u) { own_diag += 1u; } else if (dv == 2u) { opp_diag += 1u; }
            }
            if (r + 1u < N && c + 1u < N) {
                diag_deg += 1u;
                let dv = wg_cells[i + N + 1u];
                if (dv == 1u) { own_diag += 1u; } else if (dv == 2u) { opp_diag += 1u; }
            }

            let is_true_eye = (own_nbs == orth_deg) && select(opp_diag <= 1u, opp_diag == 0u, diag_deg < 4u);
            if (is_true_eye) { fm |= (1u << 14u); }

            var is_open_corner: bool = false;
            if (check_fuseki && (ed == 2u || ed == 3u) && own_nbs == 0u && opp_nbs == 0u) {
                let is_corner_pt = select(
                    (dr_e == 2u && dc_e == 2u) || (dr_e == 2u && dc_e == 3u) || (dr_e == 3u && dc_e == 2u),
                    (dr_e == 3u && dc_e == 3u) || (dr_e == 2u && dc_e == 3u) || (dr_e == 3u && dc_e == 2u),
                    N >= 19u
                );
                if (is_corner_pt) {
                    let q_idx = select(0u, 2u, r * 2u >= N) + select(0u, 1u, c * 2u >= N);
                    if (atomicLoad(&wg_corner_occ[q_idx]) == 0u) {
                        is_open_corner = true;
                        fm |= (1u << 31u);
                    }
                }
            }

            if (i32(i) != ko_norm) {
                // Exact cap_count and post_size from deduplicated adjacent chain roots
                var cap_count: u32 = 0u;
                var has_multi_cap: bool = false;
                for (var k: u32 = 0u; k < cap_rcnt; k++) {
                    var rt = cap_r0;
                    if (k == 1u) { rt = cap_r1; }
                    else if (k == 2u) { rt = cap_r2; }
                    else if (k == 3u) { rt = cap_r3; }
                    let sz = atomicLoad(&wg_size[rt]);
                    cap_count += sz;
                    if (sz >= 2u) { has_multi_cap = true; }
                }

                var post_size: u32 = 1u;
                for (var k: u32 = 0u; k < own_rcnt; k++) {
                    var rt = own_r0;
                    if (k == 1u) { rt = own_r1; }
                    else if (k == 2u) { rt = own_r2; }
                    else if (k == 3u) { rt = own_r3; }
                    post_size += atomicLoad(&wg_size[rt]);
                    let ol = atomicLoad(&wg_lib_cnt[rt]);
                    if (ol >= 4u) {
                        u_cnt = 3u;
                    } else if (u_cnt < 3u) {
                        let l0 = wg_lib0[rt];
                        if (l0 != INVALID_IDX && l0 != i) { add_unique_lib3(l0, &u0, &u1, &u2, &u_cnt); }
                        if (ol >= 2u) {
                            let l1 = wg_lib1[rt];
                            if (l1 != INVALID_IDX && l1 != i) { add_unique_lib3(l1, &u0, &u1, &u2, &u_cnt); }
                        }
                        if (ol >= 3u) {
                            let l2 = wg_lib2[rt];
                            if (l2 != INVALID_IDX && l2 != i) { add_unique_lib3(l2, &u0, &u1, &u2, &u_cnt); }
                        }
                    }
                }

                // Rare exact multi-stone capture shared-liberty check against merged own chains
                if (u_cnt < 3u && has_multi_cap && own_rcnt > 0u) {
                    for (var s: u32 = 0u; s < num_cells; s++) {
                        if (u_cnt >= 3u) { break; }
                        if (wg_cells[s] != 2u) { continue; }
                        let srt = atomicLoad(&wg_root[s]);
                        if (!is_in_roots4(srt, cap_r0, cap_r1, cap_r2, cap_r3, cap_rcnt)) { continue; }
                        let sr = s / N;
                        let sc_col = s % N;
                        var touches_own = false;
                        if (sr > 0u && wg_cells[s - N] == 1u && is_in_roots4(atomicLoad(&wg_root[s - N]), own_r0, own_r1, own_r2, own_r3, own_rcnt)) { touches_own = true; }
                        if (!touches_own && sr + 1u < N && wg_cells[s + N] == 1u && is_in_roots4(atomicLoad(&wg_root[s + N]), own_r0, own_r1, own_r2, own_r3, own_rcnt)) { touches_own = true; }
                        if (!touches_own && sc_col > 0u && wg_cells[s - 1u] == 1u && is_in_roots4(atomicLoad(&wg_root[s - 1u]), own_r0, own_r1, own_r2, own_r3, own_rcnt)) { touches_own = true; }
                        if (!touches_own && sc_col + 1u < N && wg_cells[s + 1u] == 1u && is_in_roots4(atomicLoad(&wg_root[s + 1u]), own_r0, own_r1, own_r2, own_r3, own_rcnt)) { touches_own = true; }
                        if (touches_own) {
                            add_unique_lib3(s, &u0, &u1, &u2, &u_cnt);
                        }
                    }
                }

                // Exact legality & post-move tactical features
                if (u_cnt >= 1u) {
                    fm |= (1u << 9u);
                    atomicOr(&wg_legal[i >> 5u], 1u << (i & 31u));
                    if (cap_count > 0u || adj_w_atari) { fm |= (1u << 10u); }
                    if (adj_b_atari && u_cnt >= 2u) { fm |= (1u << 11u); }
                    if (adj_w_2lib) { fm |= (1u << 12u); }
                    if (cap_count == 0u && u_cnt == 1u) { fm |= (1u << 13u); }
                    if (adj_w_2lib && adj_b_threat && u_cnt >= 2u) { fm |= (1u << 24u); }
                    if (cap_count >= 2u) { fm |= (1u << 25u); }
                    if ((own_nbs == 0u && own_diag >= 1u && empty_nbs >= 2u) || (own_nbs >= 2u && opp_nbs >= 1u && u_cnt >= 2u)) {
                        fm |= (1u << 26u);
                    }
                    if (opp_nbs >= 2u && u_cnt >= 2u) { fm |= (1u << 27u); }

                    // Exact MoGo/Fuego tactical move score (matches GoBoardNxN.scoreTacticalMoves)
                    if (!is_true_eye) {
                        var sc: i32 = 20;
                        if (cap_count > 0u) {
                            sc += 260 + min(400, i32(cap_count) * 90);
                        }
                        let saves_atari_size = select(0u, saves_atari_raw, u_cnt >= 2u);
                        if (saves_atari_size > 0u) {
                            sc += 200 + min(250, i32(saves_atari_size) * 60);
                        }
                        if (puts_opp_atari_raw > 0u && u_cnt >= 2u) {
                            sc += 110 + min(180, i32(puts_opp_atari_raw) * 35);
                        }
                        if (u_cnt == 1u && cap_count == 0u) {
                            sc -= select(140, 220, post_size >= 2u);
                        } else if (u_cnt == 2u && own_nbs > 0u && opp_nbs > 0u) {
                            sc += 18;
                        }

                        if (has_pm) {
                            let drp = abs(i32(r) - pm_r);
                            let dcp = abs(i32(c) - pm_c);
                            let cheb = max(drp, dcp);
                            let manh = drp + dcp;
                            if (manh == 1) { sc += 55; }
                            else if (cheb == 1) { sc += 42; }
                            else if (cheb == 2) { sc += 18; }
                        }

                        if (opp_nbs >= 2u && u_cnt >= 2u) { sc += 32; }
                        if (own_nbs == 0u && own_diag >= 1u && empty_nbs >= 2u) { sc += 14; }
                        if (own_nbs >= 2u && opp_nbs >= 1u && u_cnt >= 2u) { sc += 38; }

                        if (N >= 9u) {
                            if (ed == 0u) {
                                sc -= select(10, 45, opp_nbs == 0u && cap_count == 0u && saves_atari_size == 0u);
                            } else if (ed == 1u) {
                                if (plies < N * 2u && opp_nbs == 0u) { sc -= 12; }
                            } else if (ed == 2u) {
                                sc += 22;
                            } else if (ed == 3u) {
                                sc += select(12, 26, plies < N * 3u);
                            }
                            if (is_open_corner) {
                                sc += select(64, 92, N >= 19u);
                            }
                        }

                        if (empty_nbs == 0u && own_nbs == 0u && cap_count == 0u) {
                            sc -= 180;
                        }

                        // Record rare 14-ply ladder candidate (capCount == 0 && postLibs == 2 && adj own atari)
                        if (cap_count == 0u && u_cnt == 2u && adj_b_atari) {
                            let lslot = atomicAdd(&wg_ladder_cnt, 1u);
                            if (lslot < 8u) {
                                meta_out[mb + 4u + lslot] = i32((i & 0xFFFFu) | ((saves_atari_size & 0xFFFFu) << 16u));
                            }
                        }

                        tsc = sc;
                        if (sc > 10) { loc_pos_moves += 1u; }
                    }
                }
            }
        }

        feat_out[feat_base + i] = fm;
        tac_out[tac_base + i] = tsc;
    }

    if (loc_b_pts != 0) { atomicAdd(&wg_black_pts, loc_b_pts); }
    if (loc_w_pts != 0) { atomicAdd(&wg_white_pts, loc_w_pts); }
    if (loc_empty != 0u) { atomicAdd(&wg_empty_cnt, loc_empty); }
    if (loc_pos_moves != 0u) { atomicAdd(&wg_pos_moves, loc_pos_moves); }
    workgroupBarrier();

    if (tid < 12u) {
        legal_out[b * 12u + tid] = atomicLoad(&wg_legal[tid]);
    }
    if (tid == 0u) {
        let pos_cnt = atomicLoad(&wg_pos_moves);
        let emp_cnt = atomicLoad(&wg_empty_cnt);
        tac_out[tac_base + num_cells] = select(-60, 50, pos_cnt == 0u);
        meta_out[mb + 1u] = i32(emp_cnt);
        meta_out[mb + 2u] = i32(pos_cnt);
        meta_out[mb + 3u] = i32(atomicLoad(&wg_ladder_cnt));
        wg_flag_u = select(0u, 1u, consec_passes >= 2u || emp_cnt <= 2u * N);
    }

    // Pass 5: Exact Tromp-Taylor area fallback when consecutivePasses >= 2 or emptyCount <= 2*N
    if (workgroupUniformLoad(&wg_flag_u) == 0u) {
        if (tid == 0u) {
            meta_out[mb + 0u] = (atomicLoad(&wg_black_pts) - atomicLoad(&wg_white_pts)) - komi_half_pts;
        }
        return;
    }

    // Reuse wg_root (empty component roots), wg_size (empty component sizes), wg_lib_cnt (color touch mask)
    for (var i: u32 = tid; i < num_cells; i += 64u) {
        atomicStore(&wg_root[i], select(INVALID_IDX, i, wg_cells[i] == 0u));
        atomicStore(&wg_size[i], 0u);
        atomicStore(&wg_lib_cnt[i], 0u);
    }
    if (tid == 0u) {
        atomicStore(&wg_black_pts, 0);
        atomicStore(&wg_white_pts, 0);
    }
    workgroupBarrier();

    for (var iter: u32 = 0u; iter < 16u; iter++) {
        if (tid == 0u) { atomicStore(&wg_changed, 0u); }
        workgroupBarrier();
        for (var i: u32 = tid; i < num_cells; i += 64u) {
            if (wg_cells[i] != 0u) { continue; }
            let r = i / N;
            let c = i % N;
            if (c + 1u < N && wg_cells[i + 1u] == 0u) {
                let ri = atomicLoad(&wg_root[i]);
                let rn = atomicLoad(&wg_root[i + 1u]);
                if (ri != rn) {
                    let lo = min(ri, rn);
                    let hi = max(ri, rn);
                    let old = atomicMin(&wg_root[hi], lo);
                    if (lo < old) { atomicStore(&wg_changed, 1u); }
                }
            }
            if (r + 1u < N && wg_cells[i + N] == 0u) {
                let ri = atomicLoad(&wg_root[i]);
                let rn = atomicLoad(&wg_root[i + N]);
                if (ri != rn) {
                    let lo = min(ri, rn);
                    let hi = max(ri, rn);
                    let old = atomicMin(&wg_root[hi], lo);
                    if (lo < old) { atomicStore(&wg_changed, 1u); }
                }
            }
        }
        workgroupBarrier();
        for (var i: u32 = tid; i < num_cells; i += 64u) {
            if (wg_cells[i] != 0u) { continue; }
            var rt = atomicLoad(&wg_root[i]);
            var p = atomicLoad(&wg_root[rt]);
            if (p < rt) {
                while (p < rt) { rt = p; p = atomicLoad(&wg_root[rt]); }
                atomicStore(&wg_root[i], rt);
                atomicStore(&wg_changed, 1u);
            }
        }
        workgroupBarrier();
        if (tid == 0u) { wg_flag_u = atomicLoad(&wg_changed); }
        if (workgroupUniformLoad(&wg_flag_u) == 0u) { break; }
    }

    var loc_b_area: i32 = 0;
    var loc_w_area: i32 = 0;
    for (var i: u32 = tid; i < num_cells; i += 64u) {
        let v = wg_cells[i];
        if (v != 0u) {
            let is_raw_black = select(v == 1u, v == 2u, is_white_turn);
            if (is_raw_black) { loc_b_area += 1; } else { loc_w_area += 1; }
        } else {
            let rt = atomicLoad(&wg_root[i]);
            atomicAdd(&wg_size[rt], 1u);
            let r = i / N;
            let c = i % N;
            var touch: u32 = 0u;
            if (r > 0u && wg_cells[i - N] != 0u) {
                let is_b = select(wg_cells[i - N] == 1u, wg_cells[i - N] == 2u, is_white_turn);
                touch |= select(2u, 1u, is_b);
            }
            if (r + 1u < N && wg_cells[i + N] != 0u) {
                let is_b = select(wg_cells[i + N] == 1u, wg_cells[i + N] == 2u, is_white_turn);
                touch |= select(2u, 1u, is_b);
            }
            if (c > 0u && wg_cells[i - 1u] != 0u) {
                let is_b = select(wg_cells[i - 1u] == 1u, wg_cells[i - 1u] == 2u, is_white_turn);
                touch |= select(2u, 1u, is_b);
            }
            if (c + 1u < N && wg_cells[i + 1u] != 0u) {
                let is_b = select(wg_cells[i + 1u] == 1u, wg_cells[i + 1u] == 2u, is_white_turn);
                touch |= select(2u, 1u, is_b);
            }
            if (touch != 0u) {
                atomicOr(&wg_lib_cnt[rt], touch);
            }
        }
    }
    workgroupBarrier();

    for (var i: u32 = tid; i < num_cells; i += 64u) {
        if (wg_cells[i] == 0u && atomicLoad(&wg_root[i]) == i) {
            let touch = atomicLoad(&wg_lib_cnt[i]);
            let sz = i32(atomicLoad(&wg_size[i]));
            if (touch == 1u) { loc_b_area += sz; }
            else if (touch == 2u) { loc_w_area += sz; }
        }
    }
    if (loc_b_area != 0) { atomicAdd(&wg_black_pts, loc_b_area); }
    if (loc_w_area != 0) { atomicAdd(&wg_white_pts, loc_w_area); }
    workgroupBarrier();

    if (tid == 0u) {
        let ba = atomicLoad(&wg_black_pts);
        let wa = atomicLoad(&wg_white_pts);
        meta_out[mb + 0u] = 2 * (ba - wa) - komi_half_pts;
    }
}
`;

const ENGINE_CACHE = new WeakMap();

export class GoBoardFeaturesWebGPU {
    constructor(device, { maxBatchSize = 512, maxBoardN = 19 } = {}) {
        if (!device) throw new Error('GoBoardFeaturesWebGPU requires a valid WebGPU device');
        this.device = device;
        this.maxBoardN = Math.max(5, Math.min(19, maxBoardN | 0));
        this.maxCells = this.maxBoardN * this.maxBoardN;
        this.maxActions = this.maxCells + 1;
        this.capacityB = 0;

        this.module = device.createShaderModule({ code: WGSL_GO_BOARD_FEATURES });
        this.pipeline = device.createComputePipeline({
            layout: 'auto',
            compute: { module: this.module, entryPoint: 'extract_and_score_boards' }
        });

        this.paramsBuf = device.createBuffer({
            size: 32,
            usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST
        });
        this.paramsArr = new Uint32Array(8);

        this.boardsBuf = null;
        this.featBuf = null;
        this.legalBuf = null;
        this.tacBuf = null;
        this.metaBuf = null;

        this.readAllBuf = null;
        this.bindGroup = null;

        this._packScratch = null;
        this._ensureCapacity(Math.max(16, maxBatchSize | 0));
    }

    static getForDevice(device, options = {}) {
        if (!device) return null;
        let inst = ENGINE_CACHE.get(device);
        if (!inst) {
            inst = new GoBoardFeaturesWebGPU(device, options);
            ENGINE_CACHE.set(device, inst);
        }
        return inst;
    }

    _ensureCapacity(minBatch) {
        if (minBatch <= this.capacityB) return;
        const cap = Math.max(64, Math.ceil(minBatch / 64) * 64);
        this.destroyBuffersOnly();
        this.capacityB = cap;

        const dev = this.device;
        const boardsBytes = cap * GO_GPU_BOARD_WORDS * 4;
        const featBytes = cap * this.maxCells * 4;
        const legalBytes = cap * 12 * 4;
        const tacBytes = cap * this.maxActions * 4;
        const metaBytes = cap * GO_GPU_META_STRIDE * 4;
        const totalReadBytes = featBytes + legalBytes + tacBytes + metaBytes;

        this.boardsBuf = dev.createBuffer({ size: boardsBytes, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });
        this.featBuf = dev.createBuffer({ size: featBytes, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC });
        this.legalBuf = dev.createBuffer({ size: legalBytes, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC });
        this.tacBuf = dev.createBuffer({ size: tacBytes, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC });
        this.metaBuf = dev.createBuffer({ size: metaBytes, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC });

        this.readAllBuf = dev.createBuffer({ size: totalReadBytes, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST });

        this.bindGroup = dev.createBindGroup({
            layout: this.pipeline.getBindGroupLayout(0),
            entries: [
                { binding: 0, resource: { buffer: this.paramsBuf } },
                { binding: 1, resource: { buffer: this.boardsBuf } },
                { binding: 2, resource: { buffer: this.featBuf } },
                { binding: 3, resource: { buffer: this.legalBuf } },
                { binding: 4, resource: { buffer: this.tacBuf } },
                { binding: 5, resource: { buffer: this.metaBuf } }
            ]
        });

        this._packScratch = new Uint32Array(cap * GO_GPU_BOARD_WORDS);
    }

    destroyBuffersOnly() {
        const bufs = [
            this.boardsBuf, this.featBuf, this.legalBuf, this.tacBuf, this.metaBuf,
            this.readAllBuf
        ];
        for (const b of bufs) {
            if (b && typeof b.destroy === 'function') b.destroy();
        }
    }

    destroy() {
        this.destroyBuffersOnly();
        if (this.paramsBuf && typeof this.paramsBuf.destroy === 'function') this.paramsBuf.destroy();
        this.capacityB = 0;
    }

    /**
     * Batched GPU extraction of 32-bit node feature masks, 12-word legality bitmasks,
     * MoGo/Fuego tactical move scores, and exact 2-hop Bouzy / Tromp-Taylor scores.
     *
     * Accepts either:
     *   - Array<GoBoardNxN>, or
     *   - Array<{ board, sym?, historySet?, bestMove?, softMoves?, softWeights?, finalOwnershipBlack?, scoreHalfPts?, valTargetScoreHalfPts? }>
     *
     * Options:
     *   - refineLadders (default true): runs exact 14-ply ladder reader ONLY on the rare
     *     (0..2 per board) Atari-escape candidates flagged by the GPU kernel.
     *   - enforceSuperko (default true): verifies positional Superko ONLY on boards that
     *     supply a non-null `historySet` with prior captures.
     */
    async extractAndScoreBatch(items, { refineLadders = true, enforceSuperko = true } = {}) {
        const B = items.length;
        if (B === 0) {
            return { samples: [], tacScoresList: [], bouzyScores: new Int32Array(0), ladderChecks: 0 };
        }
        const firstBoard = items[0].board || items[0];
        const N = firstBoard.N;
        const numCells = N * N;
        const numActions = numCells + 1;
        this._ensureCapacity(B);

        const pack = this._packScratch;
        for (let b = 0; b < B; b++) {
            const it = items[b];
            const bd = it.board || it;
            if (bd.N !== N) {
                throw new Error(`GoBoardFeaturesWebGPU.extractAndScoreBatch: mixed board sizes (${N} vs ${bd.N})`);
            }
            const sym = (it.sym ?? 0) & 7;
            const base = b * GO_GPU_BOARD_WORDS;
            pack[base + 0] = N >>> 0;
            pack[base + 1] = bd.toPlay >>> 0;
            pack[base + 2] = bd.koPoint >>> 0;
            pack[base + 3] = bd.prevMove >>> 0;
            pack[base + 4] = bd.plies >>> 0;
            pack[base + 5] = bd.consecutivePasses >>> 0;
            pack[base + 6] = bd.komiHalfPts >>> 0;
            pack[base + 7] = sym >>> 0;

            const cells = bd.cells;
            const wordCount = (numCells + 3) >> 2;
            let idx = 0;
            for (let w = 0; w < wordCount; w++) {
                const c0 = cells[idx] || 0;
                const c1 = idx + 1 < numCells ? (cells[idx + 1] || 0) : 0;
                const c2 = idx + 2 < numCells ? (cells[idx + 2] || 0) : 0;
                const c3 = idx + 3 < numCells ? (cells[idx + 3] || 0) : 0;
                pack[base + 8 + w] = (c0 | (c1 << 8) | (c2 << 16) | (c3 << 24)) >>> 0;
                idx += 4;
            }
        }

        this.paramsArr[0] = B >>> 0;
        this.paramsArr[1] = N >>> 0;
        this.paramsArr[2] = numCells >>> 0;
        this.paramsArr[3] = numActions >>> 0;
        this.device.queue.writeBuffer(this.paramsBuf, 0, this.paramsArr);
        this.device.queue.writeBuffer(this.boardsBuf, 0, pack.subarray(0, B * GO_GPU_BOARD_WORDS));

        const featBytes = B * numCells * 4;
        const legalBytes = B * 12 * 4;
        const tacBytes = B * numActions * 4;
        const metaBytes = B * GO_GPU_META_STRIDE * 4;
        const offLegal = featBytes;
        const offTac = offLegal + legalBytes;
        const offMeta = offTac + tacBytes;
        const totalReadBytes = offMeta + metaBytes;

        const enc = this.device.createCommandEncoder();
        const pass = enc.beginComputePass();
        pass.setPipeline(this.pipeline);
        pass.setBindGroup(0, this.bindGroup);
        pass.dispatchWorkgroups(B, 1, 1);
        pass.end();

        enc.copyBufferToBuffer(this.featBuf, 0, this.readAllBuf, 0, featBytes);
        enc.copyBufferToBuffer(this.legalBuf, 0, this.readAllBuf, offLegal, legalBytes);
        enc.copyBufferToBuffer(this.tacBuf, 0, this.readAllBuf, offTac, tacBytes);
        enc.copyBufferToBuffer(this.metaBuf, 0, this.readAllBuf, offMeta, metaBytes);
        this.device.queue.submit([enc.finish()]);

        await this.readAllBuf.mapAsync(GPUMapMode.READ, 0, totalReadBytes);
        const rawCopy = this.readAllBuf.getMappedRange(0, totalReadBytes).slice(0);
        this.readAllBuf.unmap();

        const featAll = new Uint32Array(rawCopy, 0, B * numCells);
        const legalAll = new Uint32Array(rawCopy, offLegal, B * 12);
        const tacAll = new Int32Array(rawCopy, offTac, B * numActions);
        const metaAll = new Int32Array(rawCopy, offMeta, B * GO_GPU_META_STRIDE);

        const samples = new Array(B);
        const tacScoresList = new Array(B);
        const bouzyScores = new Int32Array(B);
        const valScale = N >= 19 ? 8 : (N >= 9 ? 14 : 28);
        let ladderChecks = 0;

        for (let b = 0; b < B; b++) {
            const it = items[b];
            const bd = it.board || it;
            const sym = (it.sym ?? 0) & 7;
            const historySet = it.historySet || null;
            const isWhiteTurn = bd.toPlay === WHITE;

            const mb = b * GO_GPU_META_STRIDE;
            bouzyScores[b] = metaAll[mb + 0];

            // Rare positional Superko exact verification (only on root boards with prior captures)
            if (enforceSuperko && historySet && historySet.size > 1 && (bd.blackCaptures > 0 || bd.whiteCaptures > 0)) {
                samples[b] = extractGoNxNGraphSample(bd, {
                    bestMove: it.bestMove ?? null,
                    softMoves: it.softMoves ?? null,
                    softWeights: it.softWeights ?? null,
                    finalOwnershipBlack: it.finalOwnershipBlack ?? null,
                    scoreHalfPts: it.scoreHalfPts ?? 0,
                    valTargetScoreHalfPts: it.valTargetScoreHalfPts ?? null,
                    historySet,
                    sym
                });
                tacScoresList[b] = bd.scoreTacticalMoves(historySet);
                continue;
            }

            const featMasks = featAll.subarray(b * numCells, (b + 1) * numCells);
            const legalWords = legalAll.subarray(b * 12, (b + 1) * 12);
            const tacScores = tacAll.subarray(b * numActions, (b + 1) * numActions);

            // Refine the rare (0..2 per board) 14-ply ladder candidates flagged by the GPU kernel
            if (refineLadders && sym === 0) {
                const ladderCnt = metaAll[mb + 3];
                if (ladderCnt > 8) {
                    // Overflow safeguard on synthetic pathological board
                    const exactTac = bd.scoreTacticalMoves(historySet);
                    tacScores.set(exactTac);
                } else if (ladderCnt > 0) {
                    let posMoves = metaAll[mb + 2];
                    for (let k = 0; k < ladderCnt; k++) {
                        const packed = metaAll[mb + 4 + k] >>> 0;
                        const cell = packed & 0xFFFF;
                        const savesSize = (packed >>> 16) & 0xFFFF;
                        const undo = bd.playMove(cell, null);
                        if (!undo) continue;
                        ladderChecks++;
                        const doomed = bd.isChainLadderCaptured(cell, 14);
                        bd.undoMove(undo, null);
                        if (doomed) {
                            const oldSc = tacScores[cell];
                            const delta = 360 + Math.min(250, savesSize * 60);
                            const newSc = oldSc - delta;
                            tacScores[cell] = newSc;
                            if (oldSc > 10 && newSc <= 10) posMoves--;
                        }
                    }
                    tacScores[numCells] = posMoves <= 0 ? 50 : -60;
                }
            }

            const bestMove = it.bestMove;
            const mappedMove = (bestMove !== null && bestMove !== undefined)
                ? transformNxNCoord(bestMove, N, sym)
                : 0xFFFFFFFF;
            let mappedSoftMoves = null;
            let mappedSoftWeights = null;
            if (Array.isArray(it.softMoves) && it.softMoves.length > 0 && Array.isArray(it.softWeights)) {
                mappedSoftMoves = it.softMoves.map((mv) => transformNxNCoord(mv, N, sym));
                mappedSoftWeights = it.softWeights.slice(0, mappedSoftMoves.length);
            }
            let auxTargets = null;
            if (it.finalOwnershipBlack && it.finalOwnershipBlack.length >= numCells) {
                auxTargets = new Int8Array(numCells);
                const flip = isWhiteTurn ? -1 : 1;
                for (let i = 0; i < numCells; i++) {
                    const v = Math.max(-127, Math.min(127, (it.finalOwnershipBlack[i] | 0) * flip));
                    auxTargets[transformNxNCoord(i, N, sym)] = v;
                }
            }
            const scoreHalfPts = it.scoreHalfPts ?? 0;
            const valTargetScoreHalfPts = it.valTargetScoreHalfPts ?? null;
            const povScore = isWhiteTurn ? -scoreHalfPts : scoreHalfPts;
            const rawTarget = valTargetScoreHalfPts !== null ? valTargetScoreHalfPts : scoreHalfPts;
            const povTarget = isWhiteTurn ? -rawTarget : rawTarget;
            const valTarget = Math.max(-512, Math.min(512, Math.trunc(povTarget * valScale))) | 0;

            samples[b] = {
                featMasks,
                legalWords,
                bestMove: mappedMove >>> 0,
                softMoves: mappedSoftMoves,
                softWeights: mappedSoftWeights,
                auxTargets,
                valTarget,
                scoreHalfPts: povScore,
                blackWins: povScore > 0
            };
            tacScoresList[b] = tacScores;
        }

        return { samples, tacScoresList, bouzyScores, ladderChecks };
    }
}
