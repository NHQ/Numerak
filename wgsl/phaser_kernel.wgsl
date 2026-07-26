// phaser_kernel.wgsl - Performs ONE tick of the three-phase simulation.

// --- Structs (as before) ---
struct GState { g_n_minus_2: vec2<u32>, g_n_minus_1: vec2<u32> };
struct MState { matrix: mat4x4<f32> };
struct PhaserState {
    time_low: atomic<u32>, time_high: atomic<u32>,
    frequency_root: f32, frequency_target: f32, phase_offset: f32,
    current_switch_value: f32, last_switch_state: u32,
    switch_toggle_counter: atomic<u32>, program_0_counter: atomic<u32>,
    program_1_counter: atomic<u32>, super_state_counter: atomic<u32>,
};

// --- Uniforms ---
// We now need to pass in the time delta from the CPU.
@group(0) @binding(0) var<uniform> delta_time_ns: u32;

// --- Bindings ---
@group(0) @binding(1) var<storage, read_write> phaser_state: PhaserState;
@group(0) @binding(2) var<storage, read_write> g_state: GState;
@group(0) @binding(3) var<storage, read_write> m_state: MState;

const M_CONST = mat4x4<f32>(
    vec4<f32>(1.0, 0.0, 0.5, 0.0), vec4<f32>(0.0, 1.0, 0.0, 0.0),
    vec4<f32>(0.0, 0.5, 1.0, 0.0), vec4<f32>(0.0, 0.0, 0.0, 1.0)
);

fn sq(n: f32) -> f32 { return select(0.0, 1.0, fract(n) < 0.5); }
fn add64(a: vec2<u32>, b: vec2<u32>) -> vec2<u32> {
    let sum_low = a.x + b.x;
    let carry = select(0u, 1u, sum_low < a.x);
    let sum_high = a.y + b.y + carry;
    return vec2<u32>(sum_low, sum_high);
}

@compute @workgroup_size(1, 1, 1)
fn main() {
    // The infinite loop is removed. This shader now executes one "tick".

    // --- Timekeeping ---
    // The CPU provides the delta time since the last frame.
    let dt_ns = vec2<u32>(delta_time_ns, 0u);
    let old_time_low = atomicAdd(&phaser_state.time_low, dt_ns.x);
    let carry = select(0u, 1u, old_time_low + dt_ns.x < old_time_low);
    atomicAdd(&phaser_state.time_high, dt_ns.y + carry);

    // --- Three-Phase Switch Logic ---
    let time_high_f = f32(atomicLoad(&phaser_state.time_high));
    let time_low_f = f32(atomicLoad(&phaser_state.time_low));
    let t_seconds = (time_high_f * 4294967296.0 + time_low_f) / 1e9;
    let t = (t_seconds * phaser_state.frequency_target) + phaser_state.phase_offset;

    let new_switch_value = sq(t);

    // --- State Update and Program Execution ---
    let last_val = phaser_state.current_switch_value;
    if (new_switch_value != last_val) {
        phaser_state.current_switch_value = new_switch_value;
        let new_state = u32(round(new_switch_value));
        phaser_state.last_switch_state = new_state;
        atomicAdd(&phaser_state.switch_toggle_counter, 1u);
    }

    let program_to_run = phaser_state.last_switch_state;
    if (program_to_run == 0u) {
        let g_nm2 = g_state.g_n_minus_2;
        let g_nm1 = g_state.g_n_minus_1;
        let g_n = add64(g_nm2, g_nm1);
        g_state.g_n_minus_2 = g_nm1;
        g_state.g_n_minus_1 = g_n;
        atomicAdd(&phaser_state.program_0_counter, 1u);
    } else {
        m_state.matrix = m_state.matrix * M_CONST;
        atomicAdd(&phaser_state.program_1_counter, 1u);
    }
    atomicAdd(&phaser_state.super_state_counter, 1u);
}