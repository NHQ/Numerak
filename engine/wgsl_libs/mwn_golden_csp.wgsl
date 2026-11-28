// Numerak Standard Library - General Domain-Agnostic Golden State-Word Pondering CSP
//
// Pure-integer WebGPU workgroup-parallel (256 threads/workgroup) constraint solver
// designed for Numerak's Section 2 wg_pc Pondering VM (OP_JZ_SYNDROME_CLEAN, OP_JNZ_HEAP).
//
// Supports ANY binary CSP with N <= 256 nodes, C <= 32 channels, arbitrary symmetric or
// asymmetric directed exclusion bitmasks (rule_masks), optional exact-cover cliques,
// unary domain masks, and optional pluggable soft F_2 ray priors from any external model.
//
// Assumes HEAP, LIMB_COUNT, and workgroup vars:
//   wg_csp_cool_cnt:  array<u32, 256>
//   wg_csp_cool_mask: array<u32, 256>
//   wg_csp_changed:   u32
//   wg_csp_contra:    u32
//   wg_csp_done_step: u32
//   wg_csp_steps:     u32
//   wg_csp_run_clq:   u32
// are declared in the megakernel scope.

const CSP_UNASSIGNED: u32 = 0xFFFFFFFFu;

// Spec header offsets (20 words)
const CSP_SPEC_N: u32              = 0u;
const CSP_SPEC_C: u32              = 1u;
const CSP_SPEC_E: u32              = 2u;
const CSP_SPEC_NUM_RULES: u32      = 3u;
const CSP_SPEC_NUM_CLIQUES: u32    = 4u;
const CSP_SPEC_CLIQUE_LEN: u32     = 5u;
const CSP_SPEC_HAS_PRIORS: u32     = 6u;
const CSP_SPEC_MARGIN_CAP: u32     = 7u;
const CSP_SPEC_STEPS_PER_TICK: u32 = 8u;
const CSP_SPEC_RNG_SEED: u32       = 9u;
const CSP_SPEC_FLAGS: u32          = 10u;
const CSP_SPEC_OFF_INIT: u32       = 11u;
const CSP_SPEC_OFF_UNARY: u32      = 12u;
const CSP_SPEC_OFF_EDGE_OFF: u32   = 13u;
const CSP_SPEC_OFF_EDGE_DST: u32   = 14u;
const CSP_SPEC_OFF_RULES: u32      = 15u;
const CSP_SPEC_OFF_CLQ_OFF: u32    = 16u;
const CSP_SPEC_OFF_CLQ_NODES: u32  = 17u;
const CSP_SPEC_OFF_PRIORS: u32     = 18u;

// State header offsets (16 words)
const CSP_ST_INIT: u32         = 0u;
const CSP_ST_RNG: u32          = 1u;
const CSP_ST_TRAIL_LEN: u32    = 2u;
const CSP_ST_FRAME_DEPTH: u32  = 3u;
const CSP_ST_PROBES: u32       = 4u;
const CSP_ST_SLICE_PROBES: u32 = 5u;
const CSP_ST_FIB_A: u32        = 6u;
const CSP_ST_FIB_B: u32        = 7u;
const CSP_ST_RESTARTS: u32     = 8u;
const CSP_ST_COOLED: u32       = 9u;
const CSP_ST_BEST_SOLVED: u32  = 10u;
const CSP_ST_BEST_MARGIN: u32  = 11u;
const CSP_ST_HALT_STATUS: u32  = 12u; // 0 = active, 1 = proven UNSAT, 2 = exhaustively optimal
const CSP_ST_ROOT_TRAIL: u32   = 13u;
const CSP_ST_LAST_ENERGY: u32  = 14u;
const CSP_ST_SOLUTIONS: u32    = 15u;

fn csp_write_scalar_mwn(dst_base: u32, val: u32) {
    HEAP[dst_base] = val;
    for (var li: u32 = 1u; li < LIMB_COUNT; li = li + 1u) {
        HEAP[dst_base + li] = 0u;
    }
}

fn csp_rng_next(state_base: u32) -> u32 {
    var x = HEAP[state_base + CSP_ST_RNG] + 0x9E3779B9u;
    HEAP[state_base + CSP_ST_RNG] = x;
    x = (x ^ (x >> 16u)) * 0x85EBCA6Bu;
    x = (x ^ (x >> 13u)) * 0xC2B2AE35u;
    return x ^ (x >> 16u);
}

// Compute dynamic array bases inside csp_state from N and C
fn csp_off_assigned() -> u32 { return 16u; }
fn csp_off_rays(N: u32) -> u32 { return 16u + N; }
fn csp_off_trail_node(N: u32, C: u32) -> u32 { return 16u + N + N * C; }
fn csp_off_trail_ch(N: u32, C: u32) -> u32 { return 16u + 2u * N + N * C; }
fn csp_off_frame_mark(N: u32, C: u32) -> u32 { return 16u + 3u * N + N * C; }
fn csp_off_frame_node(N: u32, C: u32) -> u32 { return 16u + 4u * N + N * C; }
fn csp_off_frame_tried(N: u32, C: u32) -> u32 { return 16u + 5u * N + N * C; }
fn csp_off_best_assigned(N: u32, C: u32) -> u32 { return 16u + 6u * N + N * C; }

// Push assignment (node = ch) onto undo trail and project exact hard F_2 inhibitory rays
// along all directed constraint edges using rule_masks. Returns false on immediate collision.
fn csp_push_slot(state_base: u32, spec_base: u32, N: u32, C: u32, node: u32, ch: u32) -> bool {
    let off_asg = csp_off_assigned();
    let off_ray = csp_off_rays(N);
    let cur = HEAP[state_base + off_asg + node];
    if (cur != CSP_UNASSIGNED) {
        return cur == ch;
    }
    if (HEAP[state_base + off_ray + node * C + ch] != 0u) {
        return false;
    }

    HEAP[state_base + off_asg + node] = ch;
    let t = HEAP[state_base + CSP_ST_TRAIL_LEN];
    HEAP[state_base + csp_off_trail_node(N, C) + t] = node;
    HEAP[state_base + csp_off_trail_ch(N, C) + t] = ch;
    HEAP[state_base + CSP_ST_TRAIL_LEN] = t + 1u;

    let off_e_off = HEAP[spec_base + CSP_SPEC_OFF_EDGE_OFF];
    let off_e_dst = HEAP[spec_base + CSP_SPEC_OFF_EDGE_DST];
    let off_rules = HEAP[spec_base + CSP_SPEC_OFF_RULES];

    let e_start = HEAP[spec_base + off_e_off + node];
    let e_end = HEAP[spec_base + off_e_off + node + 1u];
    for (var e: u32 = e_start; e < e_end; e = e + 1u) {
        let packed = HEAP[spec_base + off_e_dst + e];
        let dst = packed & 0xFFFFu;
        let rule_id = packed >> 16u;
        var ban = HEAP[spec_base + off_rules + rule_id * C + ch];
        let dst_ray_base = state_base + off_ray + dst * C;
        loop {
            if (ban == 0u) { break; }
            let cv = countTrailingZeros(ban);
            ban = ban & (ban - 1u);
            HEAP[dst_ray_base + cv] = HEAP[dst_ray_base + cv] + 1u;
        }
    }
    return true;
}

// Exact reversible undo of assignments and projected hard F_2 rays back to trail mark.
fn csp_undo_to(state_base: u32, spec_base: u32, N: u32, C: u32, mark: u32) {
    let off_asg = csp_off_assigned();
    let off_ray = csp_off_rays(N);
    let off_tn = csp_off_trail_node(N, C);
    let off_tc = csp_off_trail_ch(N, C);
    let off_e_off = HEAP[spec_base + CSP_SPEC_OFF_EDGE_OFF];
    let off_e_dst = HEAP[spec_base + CSP_SPEC_OFF_EDGE_DST];
    let off_rules = HEAP[spec_base + CSP_SPEC_OFF_RULES];

    var t = HEAP[state_base + CSP_ST_TRAIL_LEN];
    loop {
        if (t <= mark) { break; }
        t = t - 1u;
        let node = HEAP[state_base + off_tn + t];
        let ch = HEAP[state_base + off_tc + t];
        HEAP[state_base + off_asg + node] = CSP_UNASSIGNED;

        let e_start = HEAP[spec_base + off_e_off + node];
        let e_end = HEAP[spec_base + off_e_off + node + 1u];
        for (var e: u32 = e_start; e < e_end; e = e + 1u) {
            let packed = HEAP[spec_base + off_e_dst + e];
            let dst = packed & 0xFFFFu;
            let rule_id = packed >> 16u;
            var ban = HEAP[spec_base + off_rules + rule_id * C + ch];
            let dst_ray_base = state_base + off_ray + dst * C;
            loop {
                if (ban == 0u) { break; }
                let cv = countTrailingZeros(ban);
                ban = ban & (ban - 1u);
                HEAP[dst_ray_base + cv] = HEAP[dst_ray_base + cv] - 1u;
            }
        }
    }
    HEAP[state_base + CSP_ST_TRAIL_LEN] = t;
}

// Compute live cool-channel bitmask for a single node
fn csp_node_cool_mask(state_base: u32, N: u32, C: u32, node: u32) -> u32 {
    let ray_base = state_base + csp_off_rays(N) + node * C;
    var mask: u32 = 0u;
    for (var c: u32 = 0u; c < C; c = c + 1u) {
        if (HEAP[ray_base + c] == 0u) {
            mask = mask | (1u << c);
        }
    }
    return mask;
}

// Pick next channel from non-zero cand_mask using optional soft F_2 prior costs + Golden RNG.
fn csp_pick_channel(state_base: u32, spec_base: u32, C: u32, node: u32, cand_mask: u32) -> u32 {
    let has_priors = HEAP[spec_base + CSP_SPEC_HAS_PRIORS];
    let restarts = HEAP[state_base + CSP_ST_RESTARTS];
    let rnd = csp_rng_next(state_base);

    if (has_priors != 0u) {
        let off_priors = HEAP[spec_base + CSP_SPEC_OFF_PRIORS];
        let p_base = spec_base + off_priors + node * C;
        var best_cost: u32 = 0xFFFFFFFFu;
        var tie_mask: u32 = 0u;
        // On restarts > 0, apply tiny deterministic Golden jitter to diversify trajectories
        let jitter_mask = select(0u, 3u, restarts > 0u);
        var m = cand_mask;
        loop {
            if (m == 0u) { break; }
            let c = countTrailingZeros(m);
            m = m & (m - 1u);
            var cost = HEAP[p_base + c];
            if (jitter_mask != 0u) {
                let h = ((rnd ^ (c * 2654435761u)) >> 24u) & jitter_mask;
                cost = cost + h;
            }
            if (cost < best_cost) {
                best_cost = cost;
                tie_mask = 1u << c;
            } else if (cost == best_cost) {
                tie_mask = tie_mask | (1u << c);
            }
        }
        let tie_cnt = countOneBits(tie_mask);
        var pick = rnd % max(1u, tie_cnt);
        var tm = tie_mask;
        loop {
            let c = countTrailingZeros(tm);
            if (pick == 0u) { return c; }
            tm = tm & (tm - 1u);
            pick = pick - 1u;
        }
    }

    let cnt = countOneBits(cand_mask);
    var pick = rnd % max(1u, cnt);
    var m = cand_mask;
    loop {
        let c = countTrailingZeros(m);
        if (pick == 0u) { return c; }
        m = m & (m - 1u);
        pick = pick - 1u;
    }
}

// Compute solution quality margin (always >= 1 when solved) from optional soft F_2 priors.
fn csp_compute_solution_margin(state_base: u32, spec_base: u32, N: u32, C: u32) -> u32 {
    let has_priors = HEAP[spec_base + CSP_SPEC_HAS_PRIORS];
    let margin_cap = HEAP[spec_base + CSP_SPEC_MARGIN_CAP];
    if (has_priors == 0u) {
        return max(1u, margin_cap);
    }
    let off_asg = csp_off_assigned();
    let off_priors = HEAP[spec_base + CSP_SPEC_OFF_PRIORS];
    var total_cost: u32 = 0u;
    for (var i: u32 = 0u; i < N; i = i + 1u) {
        let ch = HEAP[state_base + off_asg + i];
        total_cost = total_cost + HEAP[spec_base + off_priors + i * C + ch];
    }
    if (margin_cap > total_cost) {
        return margin_cap - total_cost;
    }
    return 1u;
}

// Record an E = 0 solution into best_assigned if it improves best_margin.
fn csp_record_solution(state_base: u32, spec_base: u32, N: u32, C: u32) {
    let mar = csp_compute_solution_margin(state_base, spec_base, N, C);
    let prev_solved = HEAP[state_base + CSP_ST_BEST_SOLVED];
    let prev_mar = HEAP[state_base + CSP_ST_BEST_MARGIN];
    HEAP[state_base + CSP_ST_SOLUTIONS] = HEAP[state_base + CSP_ST_SOLUTIONS] + 1u;
    if (prev_solved == 0u || mar > prev_mar) {
        HEAP[state_base + CSP_ST_BEST_SOLVED] = 1u;
        HEAP[state_base + CSP_ST_BEST_MARGIN] = mar;
        let off_asg = csp_off_assigned();
        let off_best = csp_off_best_assigned(N, C);
        for (var i: u32 = 0u; i < N; i = i + 1u) {
            HEAP[state_base + off_best + i] = HEAP[state_base + off_asg + i];
        }
    }
}

// 256-thread parallel Primal-Dual Equilibrium Cooling (unit propagation + exact-cover cliques).
// Strictly workgroup-uniform around every workgroupBarrier().
fn csp_propagate_parallel(state_base: u32, spec_base: u32, thread_idx: u32) {
    let N = HEAP[spec_base + CSP_SPEC_N];
    let C = HEAP[spec_base + CSP_SPEC_C];
    let num_cliques = HEAP[spec_base + CSP_SPEC_NUM_CLIQUES];
    let off_asg = csp_off_assigned();
    let off_ray = csp_off_rays(N);

    if (thread_idx == 0u) {
        wg_csp_changed = 1u;
        wg_csp_contra = 0u;
    }
    workgroupBarrier();

    loop {
        let chg = workgroupUniformLoad(&wg_csp_changed);
        let contra = workgroupUniformLoad(&wg_csp_contra);
        if (chg == 0u || contra != 0u) { break; }

        // Phase A: 256-thread parallel primal cool-domain evaluation across all N nodes
        if (thread_idx < N) {
            if (HEAP[state_base + off_asg + thread_idx] == CSP_UNASSIGNED) {
                var mask: u32 = 0u;
                var cnt: u32 = 0u;
                let r_base = state_base + off_ray + thread_idx * C;
                for (var c: u32 = 0u; c < C; c = c + 1u) {
                    if (HEAP[r_base + c] == 0u) {
                        mask = mask | (1u << c);
                        cnt = cnt + 1u;
                    }
                }
                wg_csp_cool_cnt[thread_idx] = cnt;
                wg_csp_cool_mask[thread_idx] = mask;
            } else {
                wg_csp_cool_cnt[thread_idx] = 0xFFFFFFFFu; // Assigned sentinel
                wg_csp_cool_mask[thread_idx] = 0u;
            }
        }
        workgroupBarrier();

        // Thread 0 applies forced singletons and detects dead ends
        if (thread_idx == 0u) {
            var local_chg: u32 = 0u;
            var local_contra: u32 = 0u;
            var cooled_inc: u32 = 0u;
            for (var i: u32 = 0u; i < N; i = i + 1u) {
                let cnt = wg_csp_cool_cnt[i];
                if (cnt == 0u) {
                    local_contra = 1u;
                    break;
                }
                if (cnt == 1u) {
                    let forced_ch = countTrailingZeros(wg_csp_cool_mask[i]);
                    if (!csp_push_slot(state_base, spec_base, N, C, i, forced_ch)) {
                        local_contra = 1u;
                        break;
                    }
                    local_chg = 1u;
                    cooled_inc = cooled_inc + 1u;
                }
            }
            if (cooled_inc > 0u) {
                HEAP[state_base + CSP_ST_COOLED] = HEAP[state_base + CSP_ST_COOLED] + cooled_inc;
            }
            wg_csp_changed = local_chg;
            wg_csp_contra = local_contra;
            wg_csp_run_clq = select(0u, 1u, local_chg == 0u && local_contra == 0u && num_cliques > 0u);
        }
        workgroupBarrier();

        // Phase B: 256-thread parallel Dual Exact-Cover Clique Hidden-Single Cooling
        let do_clq = workgroupUniformLoad(&wg_csp_run_clq);
        if (do_clq != 0u) {
            let total_tasks = num_cliques * C;
            let off_clq_off = HEAP[spec_base + CSP_SPEC_OFF_CLQ_OFF];
            let off_clq_nodes = HEAP[spec_base + CSP_SPEC_OFF_CLQ_NODES];
            var my_event: u32 = 0u; // 0 = none, 0x40000000 = contra, 0x80000000 | (node<<8) | ch = forced

            for (var task: u32 = thread_idx; task < total_tasks; task = task + 256u) {
                if (my_event == 0x40000000u) { break; }
                let q = task / C;
                let ch = task % C;
                let c_start = HEAP[spec_base + off_clq_off + q];
                let c_end = HEAP[spec_base + off_clq_off + q + 1u];

                var already_fixed: bool = false;
                var cool_n: u32 = 0u;
                var only_node: u32 = 0u;
                for (var k: u32 = c_start; k < c_end; k = k + 1u) {
                    let u = HEAP[spec_base + off_clq_nodes + k];
                    let asg = HEAP[state_base + off_asg + u];
                    if (asg == ch) {
                        already_fixed = true;
                        break;
                    }
                    if (asg == CSP_UNASSIGNED && HEAP[state_base + off_ray + u * C + ch] == 0u) {
                        cool_n = cool_n + 1u;
                        only_node = u;
                        if (cool_n > 1u) { break; }
                    }
                }
                if (!already_fixed) {
                    if (cool_n == 0u) {
                        my_event = 0x40000000u;
                    } else if (cool_n == 1u && my_event == 0u) {
                        my_event = 0x80000000u | (only_node << 8u) | ch;
                    }
                }
            }
            // Store per-thread dual clique event; Phase A or post-loop pass refreshes cool masks cleanly
            wg_csp_cool_mask[thread_idx] = my_event;
            workgroupBarrier();

            if (thread_idx == 0u) {
                var clq_chg: u32 = 0u;
                var clq_contra: u32 = 0u;
                var clq_cooled: u32 = 0u;
                let scan_lim = min(256u, total_tasks);
                for (var t_i: u32 = 0u; t_i < scan_lim; t_i = t_i + 1u) {
                    let ev = wg_csp_cool_mask[t_i];
                    if (ev == 0x40000000u) {
                        clq_contra = 1u;
                        break;
                    }
                    if ((ev & 0x80000000u) != 0u) {
                        let f_node = (ev >> 8u) & 0xFFFFu;
                        let f_ch = ev & 0xFFu;
                        if (!csp_push_slot(state_base, spec_base, N, C, f_node, f_ch)) {
                            clq_contra = 1u;
                            break;
                        }
                        clq_chg = 1u;
                        clq_cooled = clq_cooled + 1u;
                    }
                }
                if (clq_cooled > 0u) {
                    HEAP[state_base + CSP_ST_COOLED] = HEAP[state_base + CSP_ST_COOLED] + clq_cooled;
                }
                wg_csp_changed = clq_chg;
                wg_csp_contra = clq_contra;
            }
            workgroupBarrier();
        }
    }

    // Refresh clean primal cool counts & masks in shared memory when not in contradiction
    let final_contra = workgroupUniformLoad(&wg_csp_contra);
    if (final_contra == 0u) {
        if (thread_idx < N) {
            if (HEAP[state_base + off_asg + thread_idx] == CSP_UNASSIGNED) {
                var mask: u32 = 0u;
                var cnt: u32 = 0u;
                let r_base = state_base + off_ray + thread_idx * C;
                for (var c: u32 = 0u; c < C; c = c + 1u) {
                    if (HEAP[r_base + c] == 0u) {
                        mask = mask | (1u << c);
                        cnt = cnt + 1u;
                    }
                }
                wg_csp_cool_cnt[thread_idx] = cnt;
                wg_csp_cool_mask[thread_idx] = mask;
            } else {
                wg_csp_cool_cnt[thread_idx] = 0xFFFFFFFFu;
                wg_csp_cool_mask[thread_idx] = 0u;
            }
        }
        workgroupBarrier();
    }
}

// Perform one iterative backtrack (or Fibonacci restart if slice budget exhausted).
// Returns true if a new branch was pushed, false if entire search space is exhausted.
fn csp_backtrack_or_restart(state_base: u32, spec_base: u32, N: u32, C: u32) -> bool {
    let slice_probes = HEAP[state_base + CSP_ST_SLICE_PROBES];
    let fib_b = HEAP[state_base + CSP_ST_FIB_B];
    var fd = HEAP[state_base + CSP_ST_FRAME_DEPTH];
    let best_solved = HEAP[state_base + CSP_ST_BEST_SOLVED];

    // Fibonacci restart only while searching for feasibility (not during exhaustive optimality tail)
    if (best_solved == 0u && fd > 0u && slice_probes >= fib_b) {
        let fib_a = HEAP[state_base + CSP_ST_FIB_A];
        let next_b = min(fib_a + fib_b, 200000u);
        HEAP[state_base + CSP_ST_FIB_A] = fib_b;
        HEAP[state_base + CSP_ST_FIB_B] = next_b;
        HEAP[state_base + CSP_ST_SLICE_PROBES] = 0u;
        HEAP[state_base + CSP_ST_RESTARTS] = HEAP[state_base + CSP_ST_RESTARTS] + 1u;
        let root_mark = HEAP[state_base + CSP_ST_ROOT_TRAIL];
        csp_undo_to(state_base, spec_base, N, C, root_mark);
        HEAP[state_base + CSP_ST_FRAME_DEPTH] = 0u;
        let _adv = csp_rng_next(state_base);
        return true;
    }

    let off_fm = csp_off_frame_mark(N, C);
    let off_fn = csp_off_frame_node(N, C);
    let off_ft = csp_off_frame_tried(N, C);

    loop {
        if (fd == 0u) {
            return false;
        }
        let top = fd - 1u;
        let mark = HEAP[state_base + off_fm + top];
        let node = HEAP[state_base + off_fn + top];
        let tried = HEAP[state_base + off_ft + top];
        csp_undo_to(state_base, spec_base, N, C, mark);

        let cool_m = csp_node_cool_mask(state_base, N, C, node);
        let rem_m = cool_m & (~tried);
        if (rem_m != 0u) {
            let next_ch = csp_pick_channel(state_base, spec_base, C, node, rem_m);
            HEAP[state_base + off_ft + top] = tried | (1u << next_ch);
            HEAP[state_base + CSP_ST_FRAME_DEPTH] = fd;
            let _ok = csp_push_slot(state_base, spec_base, N, C, node, next_ch);
            HEAP[state_base + CSP_ST_PROBES] = HEAP[state_base + CSP_ST_PROBES] + 1u;
            HEAP[state_base + CSP_ST_SLICE_PROBES] = HEAP[state_base + CSP_ST_SLICE_PROBES] + 1u;
            return true;
        }
        fd = fd - 1u;
    }
}

// ============================================================================
// ENTRYPOINT 1: GoldenCSPInitProcess (Root Clues + Root Equilibrium Cooling)
// ============================================================================
fn mwn_golden_csp_init(spec_base: u32, state_base: u32, syn_base: u32, mar_base: u32, unsat_base: u32, thread_idx: u32) {
    let N = HEAP[spec_base + CSP_SPEC_N];
    let C = HEAP[spec_base + CSP_SPEC_C];
    let off_unary = HEAP[spec_base + CSP_SPEC_OFF_UNARY];
    let off_init = HEAP[spec_base + CSP_SPEC_OFF_INIT];
    let off_asg = csp_off_assigned();
    let off_ray = csp_off_rays(N);
    let off_best = csp_off_best_assigned(N, C);

    // Parallel clear of state header, assigned[], best_assigned[], and ray_count[] from unary bans
    if (thread_idx < 16u) {
        HEAP[state_base + thread_idx] = 0u;
    }
    if (thread_idx < N) {
        HEAP[state_base + off_asg + thread_idx] = CSP_UNASSIGNED;
        HEAP[state_base + off_best + thread_idx] = CSP_UNASSIGNED;
    }
    let total_nc = N * C;
    for (var idx: u32 = thread_idx; idx < total_nc; idx = idx + 256u) {
        let u = idx / C;
        let c = idx % C;
        let ban = HEAP[spec_base + off_unary + u];
        HEAP[state_base + off_ray + idx] = select(0u, 1u, (ban & (1u << c)) != 0u);
    }
    workgroupBarrier();

    // Thread 0 initializes header & applies all initial clamped clues (F_50 Fixed band)
    if (thread_idx == 0u) {
        HEAP[state_base + CSP_ST_INIT] = 1u;
        HEAP[state_base + CSP_ST_RNG] = HEAP[spec_base + CSP_SPEC_RNG_SEED] ^ 0xA5A5A5A5u;
        HEAP[state_base + CSP_ST_FIB_A] = 55u;
        HEAP[state_base + CSP_ST_FIB_B] = 89u;
        var init_contra: u32 = 0u;
        for (var i: u32 = 0u; i < N; i = i + 1u) {
            let clue = HEAP[spec_base + off_init + i];
            if (clue != CSP_UNASSIGNED) {
                if (clue >= C || !csp_push_slot(state_base, spec_base, N, C, i, clue)) {
                    init_contra = 1u;
                    break;
                }
            }
        }
        wg_csp_contra = init_contra;
    }
    workgroupBarrier();

    let init_bad = workgroupUniformLoad(&wg_csp_contra);
    if (init_bad != 0u) {
        if (thread_idx == 0u) {
            HEAP[state_base + CSP_ST_HALT_STATUS] = 1u;
            HEAP[state_base + CSP_ST_LAST_ENERGY] = N;
            csp_write_scalar_mwn(syn_base, N);
            csp_write_scalar_mwn(mar_base, 0u);
            csp_write_scalar_mwn(unsat_base, 1u);
        }
        workgroupBarrier();
        return;
    }

    // Root parallel equilibrium cooling
    csp_propagate_parallel(state_base, spec_base, thread_idx);

    let root_contra = workgroupUniformLoad(&wg_csp_contra);
    if (thread_idx == 0u) {
        HEAP[state_base + CSP_ST_ROOT_TRAIL] = HEAP[state_base + CSP_ST_TRAIL_LEN];
        if (root_contra != 0u) {
            HEAP[state_base + CSP_ST_HALT_STATUS] = 1u;
            HEAP[state_base + CSP_ST_LAST_ENERGY] = N;
            csp_write_scalar_mwn(syn_base, N);
            csp_write_scalar_mwn(mar_base, 0u);
            csp_write_scalar_mwn(unsat_base, 1u);
        } else {
            var un_cnt: u32 = 0u;
            for (var i: u32 = 0u; i < N; i = i + 1u) {
                if (wg_csp_cool_cnt[i] != 0xFFFFFFFFu) {
                    un_cnt = un_cnt + 1u;
                }
            }
            HEAP[state_base + CSP_ST_LAST_ENERGY] = un_cnt;
            if (un_cnt == 0u) {
                csp_record_solution(state_base, spec_base, N, C);
                csp_write_scalar_mwn(syn_base, 0u);
                csp_write_scalar_mwn(mar_base, HEAP[state_base + CSP_ST_BEST_MARGIN]);
                csp_write_scalar_mwn(unsat_base, 0u);
            } else {
                csp_write_scalar_mwn(syn_base, un_cnt);
                csp_write_scalar_mwn(mar_base, 0u);
                csp_write_scalar_mwn(unsat_base, 0u);
            }
        }
    }
    workgroupBarrier();
}

// ============================================================================
// ENTRYPOINT 2: GoldenCSPPonderStepProcess (Adaptive Search & Quality Pondering)
// ============================================================================
fn mwn_golden_csp_step(spec_base: u32, state_base: u32, syn_base: u32, mar_base: u32, unsat_base: u32, thread_idx: u32) {
    let N = HEAP[spec_base + CSP_SPEC_N];
    let C = HEAP[spec_base + CSP_SPEC_C];

    if (thread_idx == 0u) {
        let spt = max(1u, HEAP[spec_base + CSP_SPEC_STEPS_PER_TICK]);
        wg_csp_steps = spt;
        wg_csp_done_step = select(0u, 1u, HEAP[state_base + CSP_ST_HALT_STATUS] != 0u);
    }
    workgroupBarrier();

    let steps = workgroupUniformLoad(&wg_csp_steps);
    for (var step_i: u32 = 0u; step_i < steps; step_i = step_i + 1u) {
        let already_done = workgroupUniformLoad(&wg_csp_done_step);
        if (already_done != 0u) { break; }

        // Propagate current live state in parallel
        csp_propagate_parallel(state_base, spec_base, thread_idx);

        let contra = workgroupUniformLoad(&wg_csp_contra);
        if (thread_idx == 0u) {
            if (contra != 0u) {
                // Dead end -> backtrack or Fibonacci restart
                let cont = csp_backtrack_or_restart(state_base, spec_base, N, C);
                if (!cont) {
                    let solved = HEAP[state_base + CSP_ST_BEST_SOLVED];
                    let halt_code = select(1u, 2u, solved != 0u);
                    HEAP[state_base + CSP_ST_HALT_STATUS] = halt_code;
                    csp_write_scalar_mwn(syn_base, select(N, 0u, solved != 0u));
                    csp_write_scalar_mwn(mar_base, HEAP[state_base + CSP_ST_BEST_MARGIN]);
                    csp_write_scalar_mwn(unsat_base, halt_code);
                    wg_csp_done_step = 1u;
                } else {
                    let solved = HEAP[state_base + CSP_ST_BEST_SOLVED];
                    csp_write_scalar_mwn(syn_base, select(N, 0u, solved != 0u));
                    csp_write_scalar_mwn(mar_base, HEAP[state_base + CSP_ST_BEST_MARGIN]);
                    csp_write_scalar_mwn(unsat_base, 0u);
                }
            } else {
                // Scan cool counts for unassigned count and MRV branch node
                var un_cnt: u32 = 0u;
                var mrv_node: u32 = 0u;
                var mrv_len: u32 = 0xFFFFFFFFu;
                var mrv_mask: u32 = 0u;
                for (var i: u32 = 0u; i < N; i = i + 1u) {
                    let cnt = wg_csp_cool_cnt[i];
                    if (cnt != 0xFFFFFFFFu) {
                        un_cnt = un_cnt + 1u;
                        if (cnt < mrv_len) {
                            mrv_len = cnt;
                            mrv_node = i;
                            mrv_mask = wg_csp_cool_mask[i];
                        }
                    }
                }

                if (un_cnt == 0u) {
                    // Exact E = 0 solution reached.
                    // If we arrived here right after a previous solution (quality-gated pondering continuing),
                    // record solution and force backtrack so next tick explores alternative solutions.
                    csp_record_solution(state_base, spec_base, N, C);
                    HEAP[state_base + CSP_ST_LAST_ENERGY] = 0u;
                    csp_write_scalar_mwn(syn_base, 0u);
                    csp_write_scalar_mwn(mar_base, HEAP[state_base + CSP_ST_BEST_MARGIN]);

                    // Prepare next search branch in case OP_JZ_SYNDROME_CLEAN demands higher margin
                    let cont = csp_backtrack_or_restart(state_base, spec_base, N, C);
                    if (!cont) {
                        HEAP[state_base + CSP_ST_HALT_STATUS] = 2u;
                        csp_write_scalar_mwn(unsat_base, 2u);
                    } else {
                        csp_write_scalar_mwn(unsat_base, 0u);
                    }
                    // Yield immediately back to VM so OP_JZ_SYNDROME_CLEAN can halt on this exact tick
                    wg_csp_done_step = 1u;
                } else if (mrv_len == 0u) {
                    // Dead end
                    let cont = csp_backtrack_or_restart(state_base, spec_base, N, C);
                    if (!cont) {
                        let solved = HEAP[state_base + CSP_ST_BEST_SOLVED];
                        let halt_code = select(1u, 2u, solved != 0u);
                        HEAP[state_base + CSP_ST_HALT_STATUS] = halt_code;
                        csp_write_scalar_mwn(syn_base, select(N, 0u, solved != 0u));
                        csp_write_scalar_mwn(mar_base, HEAP[state_base + CSP_ST_BEST_MARGIN]);
                        csp_write_scalar_mwn(unsat_base, halt_code);
                        wg_csp_done_step = 1u;
                    }
                } else {
                    // Branch on MRV node using soft F_2 prior + Golden RNG
                    let ch = csp_pick_channel(state_base, spec_base, C, mrv_node, mrv_mask);
                    let fd = HEAP[state_base + CSP_ST_FRAME_DEPTH];
                    HEAP[state_base + csp_off_frame_mark(N, C) + fd] = HEAP[state_base + CSP_ST_TRAIL_LEN];
                    HEAP[state_base + csp_off_frame_node(N, C) + fd] = mrv_node;
                    HEAP[state_base + csp_off_frame_tried(N, C) + fd] = 1u << ch;
                    HEAP[state_base + CSP_ST_FRAME_DEPTH] = fd + 1u;
                    let _ok = csp_push_slot(state_base, spec_base, N, C, mrv_node, ch);
                    HEAP[state_base + CSP_ST_PROBES] = HEAP[state_base + CSP_ST_PROBES] + 1u;
                    HEAP[state_base + CSP_ST_SLICE_PROBES] = HEAP[state_base + CSP_ST_SLICE_PROBES] + 1u;
                    HEAP[state_base + CSP_ST_LAST_ENERGY] = un_cnt;
                    let solved = HEAP[state_base + CSP_ST_BEST_SOLVED];
                    csp_write_scalar_mwn(syn_base, select(un_cnt, 0u, solved != 0u));
                    csp_write_scalar_mwn(mar_base, HEAP[state_base + CSP_ST_BEST_MARGIN]);
                    csp_write_scalar_mwn(unsat_base, 0u);
                }
            }
        }
        workgroupBarrier();
    }
}
