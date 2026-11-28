// Numerak WGSL Library - O(1) Asymmetric Local-Peak Zeckendorf Lateral Inhibition & KAN Gain
// Enforces non-adjacent hard-core lattice gas constraint h_j * h_{j+1} == 0 across all lanes
// with strict left-tiebreak asymmetry (p_j > p_{j-1} && p_j >= p_{j+1}).

fn mwn_kan_piecewise_gain(u_val: i32) -> i32 {
    if (u_val <= 0) { return 1; }
    if (u_val < 233) { return 1 + (u_val / 55); }
    if (u_val < 987) { return 5 + ((u_val - 233) / 89); }
    return 13 + ((u_val - 987) / 144);
}

fn zeckendorf_ecc_inhibit_lane(
    prob_ptr: u32,
    conn_ptr: u32,
    out_h_ptr: u32,
    out_gain_ptr: u32,
    lane_idx: u32,
    hidden_size: u32,
    gate_bits: u32
) {
    if (lane_idx >= hidden_size) { return; }
    let conn = HEAP[conn_ptr + lane_idx];
    let gate = bitcast<i32>(gate_bits);
    let pj = bitcast<i32>(HEAP[prob_ptr + lane_idx]);

    if (conn == 0u || pj < gate) {
        HEAP[out_h_ptr + lane_idx] = 0u;
        HEAP[out_gain_ptr + lane_idx] = 0u;
        return;
    }

    var beats_left: bool = true;
    if (lane_idx > 0u && HEAP[conn_ptr + lane_idx - 1u] != 0u) {
        let p_left = bitcast<i32>(HEAP[prob_ptr + lane_idx - 1u]);
        beats_left = (pj > p_left);
    }

    var beats_right: bool = true;
    if (lane_idx + 1u < hidden_size && HEAP[conn_ptr + lane_idx + 1u] != 0u) {
        let p_right = bitcast<i32>(HEAP[prob_ptr + lane_idx + 1u]);
        beats_right = (pj >= p_right);
    }

    if (beats_left && beats_right) {
        HEAP[out_h_ptr + lane_idx] = 1u;
        HEAP[out_gain_ptr + lane_idx] = bitcast<u32>(mwn_kan_piecewise_gain(pj));
    } else {
        HEAP[out_h_ptr + lane_idx] = 0u;
        HEAP[out_gain_ptr + lane_idx] = 0u;
    }
}
    
