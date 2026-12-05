// Toroidal Manifold Media Compute Shader — Dawn Metal WebGPU v0.6.2
// Standalone standard WGSL 1.0 (zero extensions, zero texture bindings)

const PHI: f32 = 1.61803398875;
const INV_PHI: f32 = 0.61803398875;
const PHI_INV2: f32 = 0.38196601125;
const LOG_PHI: f32 = 0.48121182506;
const PI: f32 = 3.14159265359;
const TAU: f32 = 6.28318530718;
const MAX_MARCH_DIST: f32 = 16.0;

struct ToroidalMediaUniforms {
  viewport_and_mode: vec4<u32>,            // Slot 00: width, height, frame_index, render_flags
  camera_pos_mantissa_and_fov: vec4<f32>,  // Slot 01: cam_x, cam_y, cam_z, tan_half_fov
  camera_phi_decade_origin: vec4<i32>,     // Slot 02: exp_x, exp_y, exp_z, scale_exp (-210..+210)
  camera_quat_xyzw: vec4<f32>,             // Slot 03: unit camera orientation quaternion
  h4_left_quat_xyzw: vec4<f32>,            // Slot 04: H4 left bi-rotation unit quaternion L
  h4_right_quat_xyzw: vec4<f32>,           // Slot 05: H4 right bi-rotation unit quaternion R
  torus_radii_and_collar: vec4<f32>,       // Slot 06: major_R, minor_r, soil_horizon_z, collar_pinch_strength
  h4_clifford_and_nar: vec4<f32>,          // Slot 07: r1_phi, r2_phi, nar_horizon_eps, shell_nesting_count
  bell_wave_params: vec4<f32>,             // Slot 08: omega, alpha, delta, time_phase
  swar_uprob8_and_ugloat8: vec4<u32>,      // Slot 09: packed_fog_uprob8, packed_aniso_ugloat8, resonant_mode_lock, imbuement_hexp_q16
  subterranean_fog_tint: vec4<f32>,        // Slot 10: r, g, b, bioluminescent_glint_gain
  canopy_and_core_tint: vec4<f32>,         // Slot 11: r, g, b, vibrating_core_emission
  light_dir_and_exposure: vec4<f32>,       // Slot 12: lx, ly, lz, tone_exposure
  z55_soil_lock_digest: vec4<u32>,         // Slot 13: 4 x u32 Z^55 soil lock digest
  harmonic_bank_mod: vec4<f32>,            // Slot 14: detune_k, detune_sign, phase_drift, blade_razor_sharpness
  telemetry_and_padding: vec4<f32>,        // Slot 15: frame_time_sec, orbit_angle_rad, aspect_blend_weight, reserved_zero
};

@group(0) @binding(0) var<uniform> u: ToroidalMediaUniforms;
@group(0) @binding(1) var<storage, read_write> out_rgba8: array<u32>;
@group(0) @binding(2) var<storage, read_write> out_hdr: array<vec4<f32>>;

struct SceneSample {
  dist: f32,
  theta: f32,
  psi: f32,
  mat_id: f32,
  bell: f32,
};

struct FogComposite {
  transmittance: vec3<f32>,
  inscatter: vec3<f32>,
  glints: vec3<f32>,
};

// -----------------------------------------------------------------------------
// Finite safety, fast Gloat16 1-shift rsqrt, and SWAR UProb8 / UGloat8 helpers
// -----------------------------------------------------------------------------

fn sanitize_finite(x: f32, fallback: f32) -> f32 {
  let bits: u32 = bitcast<u32>(x);
  let is_bad: bool = (bits & 0x7F800000u) == 0x7F800000u;
  return select(x, fallback, is_bad);
}

fn sanitize_finite_vec3(v: vec3<f32>, fallback: vec3<f32>) -> vec3<f32> {
  return vec3<f32>(
    sanitize_finite(v.x, fallback.x),
    sanitize_finite(v.y, fallback.y),
    sanitize_finite(v.z, fallback.z)
  );
}

fn safe_atan2(y: f32, x: f32) -> f32 {
  if (abs(x) < 1e-7 && abs(y) < 1e-7) {
    return 0.0;
  }
  return atan2(y, x);
}

fn gloat16_rsqrt_1shift(x: f32) -> f32 {
  let xs: f32 = max(x, 1e-12);
  let i: u32 = 0x5F3759DFu - (bitcast<u32>(xs) >> 1u);
  var y: f32 = bitcast<f32>(i);
  y = y * (1.5 - 0.5 * xs * y * y);
  y = y * (1.5 - 0.5 * xs * y * y);
  return y;
}

fn normalize_gloat(v: vec3<f32>) -> vec3<f32> {
  return gloat16_rsqrt_1shift(dot(v, v) + 1e-12) * v;
}

fn swar_uprob8_sat_add(a: u32, b: u32) -> u32 {
  let lo: u32 = (a & 0x7F7F7F7Fu) + (b & 0x7F7F7F7Fu);
  let hi_a: u32 = a & 0x80808080u;
  let hi_b: u32 = b & 0x80808080u;
  let lo_c: u32 = lo & 0x80808080u;
  let ovf: u32 = (hi_a & hi_b) | ((hi_a | hi_b) & lo_c);
  let sat: u32 = ovf | (ovf - (ovf >> 7u));
  return (lo ^ hi_a ^ hi_b) | sat;
}

fn unpack_uprob8_norm(word: u32) -> vec4<f32> {
  let inv255: f32 = 1.0 / 255.0;
  return vec4<f32>(
    f32(word & 0xFFu) * inv255,
    f32((word >> 8u) & 0xFFu) * inv255,
    f32((word >> 16u) & 0xFFu) * inv255,
    f32((word >> 24u) & 0xFFu) * inv255
  );
}

fn pack_uprob8_vec4(v: vec4<f32>) -> u32 {
  let scaled: vec4<f32> = clamp(v, vec4<f32>(0.0), vec4<f32>(1.0)) * 255.0 + vec4<f32>(0.5);
  let c0: u32 = u32(clamp(scaled.x, 0.0, 255.0));
  let c1: u32 = u32(clamp(scaled.y, 0.0, 255.0));
  let c2: u32 = u32(clamp(scaled.z, 0.0, 255.0));
  let c3: u32 = u32(clamp(scaled.w, 0.0, 255.0));
  return c0 | (c1 << 8u) | (c2 << 16u) | (c3 << 24u);
}

fn eval_aniso_inv_cov(packed_aniso_ugloat8: u32) -> vec4<f32> {
  let inv_cov_word: u32 = ~packed_aniso_ugloat8;
  let lanes: vec4<f32> = unpack_uprob8_norm(inv_cov_word);
  return mix(vec4<f32>(0.05), vec4<f32>(1.0), lanes);
}

fn eval_collar_c1(z_rel: f32) -> f32 {
  if (z_rel <= 0.0) {
    let t: f32 = clamp(1.0 + z_rel, 0.0, 1.0);
    return INV_PHI + t * PHI_INV2;
  }
  let t: f32 = clamp(z_rel, 0.0, 1.0);
  let denom: f32 = max(1.0 + (1.0 - t) * INV_PHI, 1e-6);
  return PHI / denom;
}

// -----------------------------------------------------------------------------
// Quaternion algebra (H4 bi-rotations and Z-up camera orientation)
// -----------------------------------------------------------------------------

fn safe_normalize_quat(q: vec4<f32>) -> vec4<f32> {
  let len_sq: f32 = dot(q, q);
  if (len_sq < 1e-10) {
    return vec4<f32>(0.0, 0.0, 0.0, 1.0);
  }
  return q * gloat16_rsqrt_1shift(len_sq);
}

fn quat_conj(q: vec4<f32>) -> vec4<f32> {
  return vec4<f32>(-q.x, -q.y, -q.z, q.w);
}

fn quat_mul(a: vec4<f32>, b: vec4<f32>) -> vec4<f32> {
  return vec4<f32>(
    a.w * b.x + a.x * b.w + a.y * b.z - a.z * b.y,
    a.w * b.y - a.x * b.z + a.y * b.w + a.z * b.x,
    a.w * b.z + a.x * b.y - a.y * b.x + a.z * b.w,
    a.w * b.w - a.x * b.x - a.y * b.y - a.z * b.z
  );
}

fn quat_rotate(q_in: vec4<f32>, v: vec3<f32>) -> vec3<f32> {
  let q: vec4<f32> = safe_normalize_quat(q_in);
  let t: vec3<f32> = 2.0 * cross(q.xyz, v);
  return v + q.w * t + cross(q.xyz, t);
}

// -----------------------------------------------------------------------------
// Analytical Quartic Torus Intersector (Ferrari resolvent cubic + 2 Halley steps)
// -----------------------------------------------------------------------------

fn cbrt_signed(x: f32) -> f32 {
  let ax: f32 = abs(x);
  if (ax < 1e-18) {
    return 0.0;
  }
  let mag: f32 = pow(ax, 1.0 / 3.0);
  return select(mag, -mag, x < 0.0);
}

fn solve_resolvent_cubic_pos(a2: f32, a1: f32, a0: f32) -> f32 {
  let p_c: f32 = a1 - (a2 * a2) * (1.0 / 3.0);
  let q_c: f32 = (2.0 * a2 * a2 * a2) * (1.0 / 27.0) - (a2 * a1) * (1.0 / 3.0) + a0;
  let disc: f32 = 0.25 * q_c * q_c + (p_c * p_c * p_c) * (1.0 / 27.0);

  var z: f32 = 0.0;
  if (disc >= 0.0) {
    let sq: f32 = sqrt(max(disc, 0.0));
    z = cbrt_signed(-0.5 * q_c + sq) + cbrt_signed(-0.5 * q_c - sq);
  } else {
    let neg_p3: f32 = max(-p_c * (1.0 / 3.0), 1e-12);
    let rad: f32 = sqrt(neg_p3);
    let cos_arg: f32 = clamp((-0.5 * q_c) / max(neg_p3 * rad, 1e-12), -1.0, 1.0);
    let ang: f32 = acos(cos_arg) * (1.0 / 3.0);
    z = 2.0 * rad * cos(ang);
  }

  var m: f32 = z - a2 * (1.0 / 3.0);
  for (var iter: u32 = 0u; iter < 2u; iter = iter + 1u) {
    let g: f32 = ((m + a2) * m + a1) * m + a0;
    let gp: f32 = (3.0 * m + 2.0 * a2) * m + a1;
    if (abs(gp) > 1e-9) {
      m = m - clamp(g / gp, -4.0, 4.0);
    }
  }
  return max(m, 1e-9);
}

fn halley_polish_quartic(s_init: f32, p: f32, q: f32, c: f32) -> f32 {
  var s: f32 = s_init;
  for (var iter: u32 = 0u; iter < 2u; iter = iter + 1u) {
    let s2: f32 = s * s;
    let fv: f32 = ((s2 + p) * s + q) * s + c;
    let fp: f32 = (4.0 * s2 + 2.0 * p) * s + q;
    let fpp: f32 = 12.0 * s2 + 2.0 * p;
    let denom: f32 = 2.0 * fp * fp - fv * fpp;
    if (abs(denom) > 1e-10) {
      s = s - clamp((2.0 * fv * fp) / denom, -0.5, 0.5);
    }
  }
  return s;
}

fn test_quartic_candidate(s_raw: f32, t0: f32, p: f32, q: f32, c: f32, cur_best: f32) -> f32 {
  let s: f32 = halley_polish_quartic(s_raw, p, q, c);
  let s2: f32 = s * s;
  let resid: f32 = abs(((s2 + p) * s + q) * s + c);
  let t_cand: f32 = t0 + s;
  if (resid < 0.08 && t_cand > 1e-3 && (cur_best < 0.0 || t_cand < cur_best)) {
    return t_cand;
  }
  return cur_best;
}

fn intersect_torus_quartic(ro: vec3<f32>, rd: vec3<f32>, major_r: f32, minor_r: f32) -> f32 {
  let r_bound: f32 = major_r + minor_r + 0.05;
  let b_s: f32 = dot(ro, rd);
  let c_s: f32 = dot(ro, ro) - r_bound * r_bound;
  if (c_s > 0.0 && b_s > 0.0) {
    return -1.0;
  }
  if (b_s * b_s - c_s < 0.0) {
    return -1.0;
  }

  // Shift origin along ray to closest approach so cubic term vanishes identically
  let t0: f32 = -b_s;
  let op: vec3<f32> = ro + rd * t0;

  let r2_major: f32 = major_r * major_r;
  let r2_minor: f32 = minor_r * minor_r;
  let k_val: f32 = dot(op, op) + r2_major - r2_minor;
  let dxy2: f32 = rd.x * rd.x + rd.y * rd.y;
  let oxy2: f32 = op.x * op.x + op.y * op.y;
  let odxy: f32 = op.x * rd.x + op.y * rd.y;

  let p: f32 = 2.0 * k_val - 4.0 * r2_major * dxy2;
  let q: f32 = -8.0 * r2_major * odxy;
  let c: f32 = k_val * k_val - 4.0 * r2_major * oxy2;

  var best_t: f32 = -1.0;

  if (abs(q) < 1e-6) {
    let disc_bi: f32 = p * p - 4.0 * c;
    if (disc_bi < 0.0) {
      return -1.0;
    }
    let sq_bi: f32 = sqrt(max(disc_bi, 0.0));
    let u_pos: f32 = 0.5 * (-p + sq_bi);
    let u_neg: f32 = 0.5 * (-p - sq_bi);
    if (u_pos >= 0.0) {
      let r_pos: f32 = sqrt(max(u_pos, 0.0));
      best_t = test_quartic_candidate(-r_pos, t0, p, q, c, best_t);
      best_t = test_quartic_candidate(r_pos, t0, p, q, c, best_t);
    }
    if (u_neg >= 0.0) {
      let r_neg: f32 = sqrt(max(u_neg, 0.0));
      best_t = test_quartic_candidate(-r_neg, t0, p, q, c, best_t);
      best_t = test_quartic_candidate(r_neg, t0, p, q, c, best_t);
    }
    return best_t;
  }

  let m: f32 = solve_resolvent_cubic_pos(2.0 * p, p * p - 4.0 * c, -q * q);
  let w: f32 = sqrt(max(m, 1e-12));
  let half_pm: f32 = 0.5 * (p + m);
  let q_over_2w: f32 = q / max(2.0 * w, 1e-6);

  let d1: f32 = m - 4.0 * (half_pm - q_over_2w);
  if (d1 >= 0.0) {
    let sq1: f32 = sqrt(max(d1, 0.0));
    best_t = test_quartic_candidate(0.5 * (-w - sq1), t0, p, q, c, best_t);
    best_t = test_quartic_candidate(0.5 * (-w + sq1), t0, p, q, c, best_t);
  }

  let d2: f32 = m - 4.0 * (half_pm + q_over_2w);
  if (d2 >= 0.0) {
    let sq2: f32 = sqrt(max(d2, 0.0));
    best_t = test_quartic_candidate(0.5 * (w - sq2), t0, p, q, c, best_t);
    best_t = test_quartic_candidate(0.5 * (w + sq2), t0, p, q, c, best_t);
  }

  return best_t;
}

fn torus_analytical_normal(p: vec3<f32>, major_r: f32) -> vec3<f32> {
  let r_xy: f32 = sqrt(max(p.x * p.x + p.y * p.y, 1e-12));
  let k: f32 = major_r / max(r_xy, 1e-6);
  return normalize_gloat(vec3<f32>(p.x * (1.0 - k), p.y * (1.0 - k), p.z));
}

// -----------------------------------------------------------------------------
// SDF Primitives & 4D Hurwitz H4 Clifford Stereographic Scene Map
// -----------------------------------------------------------------------------

fn smin(a: f32, b: f32, k: f32) -> f32 {
  let ks: f32 = max(k, 1e-4);
  let h: f32 = max(ks - abs(a - b), 0.0) / ks;
  return min(a, b) - h * h * ks * 0.25;
}

fn sd_torus_z(p: vec3<f32>, major_r: f32, minor_r: f32) -> f32 {
  let q: vec2<f32> = vec2<f32>(length(p.xy) - major_r, p.z);
  return length(q) - minor_r;
}

fn sd_torus_y(p: vec3<f32>, major_r: f32, minor_r: f32) -> f32 {
  let q: vec2<f32> = vec2<f32>(length(p.xz) - major_r, p.y);
  return length(q) - minor_r;
}

fn sd_capped_cylinder_z(p: vec3<f32>, rad: f32, half_h: f32) -> f32 {
  let d: vec2<f32> = abs(vec2<f32>(length(p.xy), p.z)) - vec2<f32>(rad, half_h);
  return min(max(d.x, d.y), 0.0) + length(max(d, vec2<f32>(0.0)));
}

fn map_scene(p: vec3<f32>) -> SceneSample {
  let flags: u32 = u.viewport_and_mode.w;
  let vibrating_core: bool = (flags & 2u) != 0u;
  let collar_on: bool = (flags & 4u) != 0u;
  let multi_torus_on: bool = (flags & 16u) != 0u;
  let stage: u32 = (flags >> 16u) & 0xFFu;

  let major_r: f32 = select(u.torus_radii_and_collar.x, 1.05, u.torus_radii_and_collar.x <= 0.05);
  let minor_r: f32 = select(u.torus_radii_and_collar.y, 0.24, u.torus_radii_and_collar.y <= 0.01);
  let soil_z: f32 = u.torus_radii_and_collar.z;
  let collar_strength: f32 = clamp(u.torus_radii_and_collar.w, 0.0, 2.0);

  let r1_phi: f32 = select(u.h4_clifford_and_nar.x, 0.85065080835, u.h4_clifford_and_nar.x <= 0.01);
  let r2_phi: f32 = select(u.h4_clifford_and_nar.y, 0.52573111212, u.h4_clifford_and_nar.y <= 0.01);
  let nar_eps: f32 = max(u.h4_clifford_and_nar.z, 1e-6);
  let shell_count: f32 = clamp(
    select(u.h4_clifford_and_nar.w, f32(stage + 1u), u.h4_clifford_and_nar.w < 0.5),
    1.0,
    13.0
  );

  let decade_phase: f32 = f32(clamp(u.camera_phi_decade_origin.w, -210i, 210i)) * 0.002;

  let left_q: vec4<f32> = safe_normalize_quat(u.h4_left_quat_xyzw);
    let right_q: vec4<f32> = safe_normalize_quat(u.h4_right_quat_xyzw);
    let rot3_pre: vec4<f32> = safe_normalize_quat(quat_mul(left_q, quat_conj(right_q)));
    let s_scale: f32 = clamp(major_r * 0.68, 0.55, 0.95);
    let p_lifted: vec3<f32> = quat_rotate(quat_conj(rot3_pre), p) / s_scale;
    let r2_p: f32 = dot(p_lifted, p_lifted);
    let inv_p1: f32 = 1.0 / max(r2_p + 1.0, 1e-6);
    let q_inv: vec4<f32> = vec4<f32>(2.0 * p_lifted, r2_p - 1.0) * inv_p1;
    let w_tilt_vec: vec3<f32> = clamp((left_q.xyz + right_q.xyz) * 0.20, vec3<f32>(-0.20), vec3<f32>(0.20));
    let q_tilt: vec4<f32> = safe_normalize_quat(vec4<f32>(w_tilt_vec, 1.0));
    let q0: vec4<f32> = quat_mul(q_tilt, q_inv);

  // Clifford angles on S^3
  let theta: f32 = safe_atan2(q0.y, q0.x);
  let psi: f32 = safe_atan2(q0.w, q0.z);

  // Conformal stereographic metric factor with projective NaR guard
  let nar_denom: f32 = max(abs(1.0 - q_inv.w), nar_eps);
  let conformal: f32 = min(0.5 * (r2_p + 1.0), 1.0 / nar_denom);

  // Ringing Golden-Bell standing wave modulated by harmonic parameter bank
  let z_rel: f32 = p.z - soil_z;
  let detune_k: f32 = max(u.harmonic_bank_mod.x, 1.0);
  let detune_sign: f32 = clamp(u.harmonic_bank_mod.y, -1.0, 1.0);
  let phase_drift: f32 = u.harmonic_bank_mod.z;
  let blade_sharp: f32 = clamp(u.harmonic_bank_mod.w, 0.0, 2.0);

  let omega_eff: f32 = u.bell_wave_params.x * (1.0 + detune_sign / detune_k);
  let alpha_eff: f32 = max(u.bell_wave_params.y, 0.0);
  let bell_env: f32 = exp(-clamp(alpha_eff * abs(z_rel), 0.0, 18.0));
  let bell_arg: f32 = omega_eff * (theta + PHI * psi) - u.bell_wave_params.z * u.bell_wave_params.w + phase_drift + decade_phase;
  let bell_wave: f32 = bell_env * cos(bell_arg);

  // C^1 beta_invert botanical collar weight across soil horizon
  let collar_w: f32 = eval_collar_c1(z_rel);
  var tube_r: f32 = clamp(minor_r * 0.62, 0.075, 0.24);
  if (collar_on) {
    let waist_pinch: f32 = 1.0 - 0.26 * clamp(collar_strength, 0.0, 1.2) * exp(-4.2 * z_rel * z_rel);
    tube_r = tube_r * waist_pinch * mix(1.0, clamp(collar_w, 0.6, 1.65), 0.28 * clamp(collar_strength, 0.0, 1.2));
  }

  let bell_amp: f32 = select(0.022, 0.036, vibrating_core || multi_torus_on);
  let rho_s3: f32 = length(vec2<f32>(length(q0.xy) - r1_phi, length(q0.zw) - r2_phi));

  // Base H4 Clifford torus distance on S^3 mapped via conformal factor
  var d_s3: f32 = rho_s3 - (tube_r + bell_amp * bell_wave);
  if (stage >= 2u && shell_count > 1.5) {
    let env_r: f32 = tube_r * (1.0 + 0.14 * log2(shell_count));
    let shell_freq: f32 = clamp(shell_count, 2.0, 13.0) * PI / max(env_r, 0.08);
    let nest_rib: f32 = cos(rho_s3 * shell_freq + 0.35 * bell_wave) * (0.28 * env_r / max(shell_count, 2.0));
    let spiral_flute: f32 = 0.016 * cos(min(shell_count, 8.0) * theta - 2.0 * psi + 0.5 * bell_wave);
    d_s3 = (rho_s3 - env_r) + nest_rib + spiral_flute;
  }

  var d_scene: f32 = d_s3 * conformal * s_scale;
  var mat_id: f32 = 0.0;

  let rot3: vec4<f32> = safe_normalize_quat(quat_mul(left_q, quat_conj(right_q)));
  let p_rot: vec3<f32> = quat_rotate(quat_conj(rot3), p);

  // Stage 0: Sleek flat H4 coin disc + smooth toroidal rim
  if (stage == 0u && !multi_torus_on) {
    let coin_r: f32 = clamp(major_r * 0.94, 0.85, 1.35);
    let coin_h: f32 = 0.075 + 0.012 * bell_wave;
    let groove: f32 = 0.008 * cos(12.0 * length(p_rot.xy) + decade_phase) * exp(-abs(p_rot.z) * 5.0);
    let d_disc: f32 = sd_capped_cylinder_z(p_rot, coin_r, coin_h) - 0.032 - groove;
    let d_rim: f32 = sd_torus_z(p_rot, coin_r + 0.04, 0.125 + 0.014 * bell_wave);
    let d_coin: f32 = smin(d_disc, d_rim, 0.08);
    d_scene = smin(d_coin, d_scene, 0.14);
    mat_id = 2.0;
  }

  // C^1 botanical collar blade taper & braided subterranean roots
  if (collar_on && blade_sharp > 0.2) {
    let sharp_t: f32 = clamp((blade_sharp - 0.2) / 0.8, 0.0, 1.0);
    // Supra-horizon razor botanical shoot blade arching upward from z_rel = 0
    let shoot_u: f32 = clamp(z_rel / 1.45, 0.0, 1.0);
    let arch_y: f32 = p.y - 0.16 * shoot_u * shoot_u;
    let blade_w: f32 = (0.58 * collar_w * sin(pow(max(shoot_u, 1e-6), 0.7) * PI) + 0.16 * (1.0 - shoot_u)) * (1.0 + 0.07 * bell_wave);
    let blade_t: f32 = mix(0.20, 0.042, sharp_t) * (1.0 - 0.55 * shoot_u) + 0.02;
    let bx: f32 = abs(p.x) - blade_w;
    let by: f32 = abs(arch_y) - blade_t;
    let bz: f32 = abs(z_rel - 0.72) - 0.74;
    let b_ext: vec3<f32> = max(vec3<f32>(bx, by, bz), vec3<f32>(0.0));
    let d_blade: f32 = length(b_ext) + min(max(bx, max(by, bz)), 0.0) - 0.025;

    // Sub-horizon golden helical root cluster descending below z_rel = 0
    let root_d: f32 = clamp(-z_rel, 0.0, 1.7);
    let twist_ang: f32 = root_d * 2.4 + 0.3 * bell_wave + decade_phase;
    let p_ang: f32 = safe_atan2(p.y, p.x) + twist_ang;
    let sector: f32 = TAU * 0.2;
    let folded_ang: f32 = p_ang - sector * floor((p_ang + 0.5 * sector) / sector);
    let r_cyl: f32 = length(p.xy);
    let root_spread: f32 = 0.20 + 0.48 * root_d * INV_PHI;
    let root_vec: vec2<f32> = vec2<f32>(r_cyl * cos(folded_ang) - root_spread, r_cyl * sin(folded_ang));
    let root_rad: f32 = clamp(0.11 * (1.0 - 0.42 * root_d) * collar_w, 0.032, 0.14);
    let d_root_raw: f32 = length(root_vec) - root_rad;
    let d_root_cap: f32 = max(d_root_raw, max(z_rel - 0.06, -z_rel - 1.68));

    let d_botanical: f32 = smin(d_blade, d_root_cap, 0.16);
    d_scene = smin(d_scene, d_botanical, 0.15);
    mat_id = 3.0;
  } else if (collar_on) {
    // Pure C^1 collar ring accent + subterranean root coils when collar active without razor blade
    let d_ring: f32 = sd_torus_z(vec3<f32>(p.x, p.y, z_rel), major_r * 0.68, 0.085 * collar_w);
    d_scene = smin(d_scene, d_ring, 0.14);
    mat_id = 3.0;
  }

  // Analytical 144/1600/2592 resonant multi-torus Fibonacci-nested shell field
  if (multi_torus_on) {
    let mode_u: u32 = u.swar_uprob8_and_ugloat8.z;
    let mode_harm: f32 = select(select(12.0, 16.0, mode_u == 1600u), 18.0, mode_u == 2592u);
    let azim: f32 = safe_atan2(p.y, p.x);
    let res_mod: f32 = 0.032 * sin(mode_harm * azim - u.bell_wave_params.z * u.bell_wave_params.w + decade_phase);

    let d_inner_phi: f32 = sd_torus_z(p_rot, major_r * INV_PHI, minor_r * 0.44) - 0.5 * res_mod;
    let d_cross_torus: f32 = sd_torus_y(p_rot, major_r * 0.88, minor_r * 0.34) + 0.5 * res_mod;
    let d_outer_ring: f32 = sd_torus_z(p, major_r * (1.0 + 0.45 * INV_PHI), minor_r * 0.26) - res_mod;

    let d_multi: f32 = smin(smin(d_inner_phi, d_cross_torus, 0.10), d_outer_ring, 0.12);
    d_scene = smin(d_scene, d_multi, 0.12);
    mat_id = 4.0;
  }

  return SceneSample(d_scene, theta, psi, mat_id, bell_wave);
}

fn calc_normal_tetra(p: vec3<f32>) -> vec3<f32> {
  let eps: f32 = 0.0016;
  let k0: vec3<f32> = vec3<f32>(1.0, -1.0, -1.0);
  let k1: vec3<f32> = vec3<f32>(-1.0, -1.0, 1.0);
  let k2: vec3<f32> = vec3<f32>(-1.0, 1.0, -1.0);
  let k3: vec3<f32> = vec3<f32>(1.0, 1.0, 1.0);
  let g: vec3<f32> =
    k0 * map_scene(p + k0 * eps).dist +
    k1 * map_scene(p + k1 * eps).dist +
    k2 * map_scene(p + k2 * eps).dist +
    k3 * map_scene(p + k3 * eps).dist;
  return normalize_gloat(g);
}

fn calc_ambient_occlusion(p: vec3<f32>, n: vec3<f32>) -> f32 {
  var occ: f32 = 0.0;
  var weight: f32 = 0.5;
  for (var i: u32 = 0u; i < 3u; i = i + 1u) {
    let h: f32 = 0.07 + 0.14 * f32(i);
    let d: f32 = map_scene(p + n * h).dist;
    occ = occ + max(h - d, 0.0) * weight;
    weight = weight * 0.55;
  }
  return clamp(1.0 - 1.65 * occ, 0.25, 1.0);
}

// -----------------------------------------------------------------------------
// Z^55 Deterministic Hash, Subterranean Nebula & UProb8 Volumetric Fog March
// -----------------------------------------------------------------------------

fn pcg_hash(v_in: u32) -> u32 {
  let state: u32 = v_in * 747796405u + 2891336453u;
  let shift: u32 = ((state >> 28u) + 4u) & 31u;
  let word: u32 = ((state >> shift) ^ state) * 277803737u;
  return (word >> 22u) ^ word;
}

fn hash_cell_z55(cell: vec3<f32>) -> vec4<f32> {
  let ix: u32 = bitcast<u32>(i32(clamp(cell.x, -100000.0, 100000.0)));
  let iy: u32 = bitcast<u32>(i32(clamp(cell.y, -100000.0, 100000.0)));
  let iz: u32 = bitcast<u32>(i32(clamp(cell.z, -100000.0, 100000.0)));

  let h0: u32 = pcg_hash(ix ^ u.z55_soil_lock_digest.x ^ (iy * 0x9E3779B1u));
  let h1: u32 = pcg_hash(h0 ^ iy ^ u.z55_soil_lock_digest.y ^ (iz * 0x85EBCA77u));
  let h2: u32 = pcg_hash(h1 ^ iz ^ u.z55_soil_lock_digest.z);
  let h3: u32 = pcg_hash(h2 ^ u.z55_soil_lock_digest.w ^ (ix * 0xC2B2AE3Du));

  let inv_u32: f32 = 1.0 / 4294967295.0;
  return vec4<f32>(
    f32(h0) * inv_u32,
    f32(h1) * inv_u32,
    f32(h2) * inv_u32,
    f32(h3) * inv_u32
  );
}

fn eval_gyroid_nebula(p: vec3<f32>, phase_vec: vec3<f32>) -> f32 {
  let q1: vec3<f32> = p * 1.45 + phase_vec;
  let g1: f32 = dot(sin(q1), cos(q1.yzx));
  let q2: vec3<f32> = p * 2.85 * INV_PHI - phase_vec * 1.3;
  let g2: f32 = dot(sin(q2), cos(q2.zxy));
  return clamp(0.48 + 0.24 * g1 + 0.16 * g2, 0.08, 1.0);
}

fn eval_canopy_sky(rd: vec3<f32>, light_dir: vec3<f32>, vibrating_core: bool, decade_phase: f32) -> vec3<f32> {
  let canopy_raw: vec3<f32> = u.canopy_and_core_tint.rgb;
  let has_canopy: bool = dot(canopy_raw, canopy_raw) > 1e-4;
  let canopy_tint: vec3<f32> = select(vec3<f32>(0.90, 0.78, 0.48), canopy_raw, has_canopy);

  if (vibrating_core) {
    let elev: f32 = clamp(0.5 + 0.5 * rd.z, 0.0, 1.0);
    let aurora_wave: f32 = 0.5 + 0.5 * sin(rd.x * 5.0 + rd.y * 4.0 * PHI + rd.z * 6.0 + u.bell_wave_params.w * 0.7 + decade_phase);
    let deep_space: vec3<f32> = vec3<f32>(0.025, 0.022, 0.055);
    let horizon_glow: vec3<f32> = canopy_tint * 0.24 + vec3<f32>(0.05, 0.09, 0.18);
    let band: f32 = exp(-abs(rd.z) * 3.4);
    let star_cell: vec4<f32> = hash_cell_z55(floor(rd * 26.0));
    let star_pt: f32 = smoothstep(0.92, 0.995, star_cell.w) * 0.75;
    return deep_space + horizon_glow * (band * 0.85 + 0.25 * aurora_wave * elev) + vec3<f32>(0.85, 0.90, 1.0) * star_pt;
  }

  let up_t: f32 = clamp(rd.z, 0.0, 1.0);
    let horizon_col: vec3<f32> = mix(vec3<f32>(0.78, 0.64, 0.40), canopy_tint * 0.92 + vec3<f32>(0.08), 0.55);
    let zenith_col: vec3<f32> = canopy_tint * 0.18 + vec3<f32>(0.03, 0.06, 0.14);
    let sky_grad: vec3<f32> = mix(horizon_col, zenith_col, pow(max(up_t, 1e-6), 0.48));

  let sun_dot: f32 = max(dot(rd, light_dir), 0.0);
  let sun_halo: vec3<f32> = vec3<f32>(1.45, 1.18, 0.78) * (0.36 * pow(max(sun_dot, 1e-6), 5.0) + 1.05 * pow(max(sun_dot, 1e-6), 42.0));

  let wisp_arg: vec3<f32> = rd * 4.2 + vec3<f32>(decade_phase, u.bell_wave_params.w * 0.15, -decade_phase);
  let wisp: f32 = 0.5 + 0.5 * sin(wisp_arg.x + cos(wisp_arg.y * PHI + wisp_arg.z));
  let canopy_dapple: vec3<f32> = canopy_tint * (0.14 * wisp * (0.35 + 0.65 * up_t));

  return sky_grad + sun_halo + canopy_dapple;
}

fn eval_subterranean_bg_plain(rd: vec3<f32>, decade_phase: f32) -> vec3<f32> {
  let sub_raw: vec3<f32> = u.subterranean_fog_tint.rgb;
  let has_sub: bool = dot(sub_raw, sub_raw) > 1e-4;
  let sub_tint: vec3<f32> = select(vec3<f32>(0.12, 0.10, 0.18), sub_raw, has_sub);
  let canopy_raw: vec3<f32> = u.canopy_and_core_tint.rgb;
  let down_t: f32 = clamp(-rd.z, 0.0, 1.0);
    let rim_col: vec3<f32> = sub_tint * 0.38 + vec3<f32>(0.025, 0.02, 0.035);
    let abyss_col: vec3<f32> = sub_tint * 0.08 + vec3<f32>(0.005, 0.007, 0.014);
    let ripple: f32 = 0.5 + 0.5 * cos(rd.x * 9.0 * PHI + rd.y * 6.0 - rd.z * 8.0 + decade_phase);
    return mix(rim_col, abyss_col, pow(max(down_t, 1e-6), 0.45)) + sub_tint * (0.08 * ripple);
}

fn march_subterranean_fog(
  ro: vec3<f32>,
  rd: vec3<f32>,
  scene_t: f32,
  soil_z: f32,
  decade_vec: vec3<f32>
) -> FogComposite {
  let z0: f32 = ro.z - soil_z;
  var t_start: f32 = 0.0;
  var t_end: f32 = 0.0;

  if (z0 < 0.0) {
    t_start = 0.0;
    if (rd.z > 1e-5) {
      let t_exit: f32 = -z0 / rd.z;
      t_end = min(scene_t, min(t_exit, 7.5));
    } else {
      t_end = min(scene_t, 7.5);
    }
  } else {
    if (rd.z < -1e-5) {
      let t_enter: f32 = -z0 / rd.z;
      if (t_enter < scene_t) {
        t_start = t_enter;
        t_end = min(scene_t, t_enter + 7.5);
      }
    }
  }

  if (t_end <= t_start + 1e-4) {
    return FogComposite(vec3<f32>(1.0), vec3<f32>(0.0), vec3<f32>(0.0));
  }

  let base_fog_word: u32 = select(
    u.swar_uprob8_and_ugloat8.x,
    0x18261A1Eu,
    u.swar_uprob8_and_ugloat8.x == 0u
  );
  let base_fog_lanes: vec4<f32> = unpack_uprob8_norm(base_fog_word);

  let sub_raw: vec3<f32> = u.subterranean_fog_tint.rgb;
  let has_sub: bool = dot(sub_raw, sub_raw) > 1e-4;
  let fog_tint: vec3<f32> = select(vec3<f32>(0.09, 0.14, 0.26), sub_raw, has_sub);
  let glint_gain: f32 = clamp(u.subterranean_fog_tint.w, 0.0, 4.0);

  let dt: f32 = (t_end - t_start) * (1.0 / 16.0);
  var od_uprob8_accum: u32 = 0u;
  var scatter_accum: vec3<f32> = vec3<f32>(0.0);
  var glint_accum: vec3<f32> = vec3<f32>(0.0);

  let time_p: f32 = u.bell_wave_params.w;

  for (var fog_step: u32 = 0u; fog_step < 16u; fog_step = fog_step + 1u) {
      let t_s: f32 = t_start + (f32(fog_step) + 0.5) * dt;
    let sp: vec3<f32> = ro + rd * t_s;
    let depth_below: f32 = max(soil_z - sp.z, 0.0);

    let neb: f32 = eval_gyroid_nebula(sp, decade_vec);
    let depth_factor: f32 = 0.55 + 0.72 * clamp(depth_below * 0.45, 0.0, 1.5);
    let step_od: vec4<f32> = base_fog_lanes * (0.28 + 0.85 * neb) * depth_factor * dt * 1.55;
    let step_uprob8: u32 = pack_uprob8_vec4(step_od);

    od_uprob8_accum = swar_uprob8_sat_add(od_uprob8_accum, step_uprob8);
    let tau_now: vec4<f32> = unpack_uprob8_norm(od_uprob8_accum) * 2.55;
    let trans_now: vec3<f32> = exp(-clamp(tau_now.xyz, vec3<f32>(0.0), vec3<f32>(10.0)));

    // Deep starry-nebulous subterranean filaments
        let nebula_col: vec3<f32> = mix(
          fog_tint * 0.12,
          fog_tint * 0.58 + vec3<f32>(0.015, 0.032, 0.065),
          neb
        );
    let scatter_w: vec3<f32> = step_od.xyz * (0.52 + 0.48 * tau_now.w);
    scatter_accum = scatter_accum + trans_now * nebula_col * scatter_w;

    // Bioluminescent Z^55-hashed root glints
    if (glint_gain > 0.01 && depth_below > 0.04) {
      let grid_p: vec3<f32> = sp * 2.35;
      let cell: vec3<f32> = floor(grid_p);
      let f_cell: vec3<f32> = fract(grid_p);
      let h: vec4<f32> = hash_cell_z55(cell);
      let anchor: vec3<f32> = vec3<f32>(0.18) + h.xyz * 0.64;
      let diff: vec3<f32> = f_cell - anchor;
      let d2: f32 = dot(diff, diff);
      let pulse: f32 = 0.65 + 0.35 * sin(time_p * 1.8 + h.w * TAU);
      let active_prob: f32 = smoothstep(0.42, 0.96, h.w) * smoothstep(0.28, 0.82, neb);
      let halo: f32 = exp(-clamp(d2 * 36.0, 0.0, 30.0)) * active_prob * pulse;
      let glint_col: vec3<f32> = mix(
        vec3<f32>(0.22, 0.96, 0.88),
        vec3<f32>(1.0, 0.78, 0.32),
        h.x
      );
      glint_accum = glint_accum + trans_now * glint_col * (halo * glint_gain * dt * 1.45);
    }
  }

  let tau_final: vec3<f32> = unpack_uprob8_norm(od_uprob8_accum).xyz * 2.55;
  let trans_final: vec3<f32> = exp(-clamp(tau_final, vec3<f32>(0.0), vec3<f32>(10.0)));
  return FogComposite(trans_final, scatter_accum, glint_accum);
}

// -----------------------------------------------------------------------------
// Surface Shading: Stretched-Skin vs Vibrating-Core
// -----------------------------------------------------------------------------

fn shade_surface(
  p: vec3<f32>,
  n: vec3<f32>,
  rd: vec3<f32>,
  light_dir: vec3<f32>,
  sample_info: SceneSample,
  vibrating_core: bool,
  collar_on: bool,
  decade_phase: f32
) -> vec3<f32> {
  let soil_z: f32 = u.torus_radii_and_collar.z;
  let z_rel: f32 = p.z - soil_z;
  let view_dir: vec3<f32> = normalize_gloat(-rd);
  let half_vec: vec3<f32> = normalize_gloat(light_dir + view_dir);

  let ndotl: f32 = max(dot(n, light_dir), 0.0);
  let ndotv: f32 = max(dot(n, view_dir), 0.0);
  let fresnel: f32 = pow(max(1.0 - ndotv, 1e-6), 4.0);
  let ao: f32 = calc_ambient_occlusion(p, n);

  // Single-cycle 4x UGloat8 anisotropic covariance inversion (~u)
  let inv_cov: vec4<f32> = eval_aniso_inv_cov(u.swar_uprob8_and_ugloat8.y);
  let ax: f32 = max(inv_cov.x * 0.42, 0.05);
  let ay: f32 = max(inv_cov.y * 0.42, 0.05);
  let aniso_twist: f32 = inv_cov.z * PI + 0.5 * sample_info.theta;
  let sheen_gain: f32 = 0.55 + 0.75 * inv_cov.w;

  let up_ref: vec3<f32> = select(vec3<f32>(0.0, 0.0, 1.0), vec3<f32>(1.0, 0.0, 0.0), abs(n.z) > 0.92);
  let t0: vec3<f32> = normalize_gloat(cross(up_ref, n));
  let b0: vec3<f32> = cross(n, t0);
  let ct: f32 = cos(aniso_twist);
  let st: f32 = sin(aniso_twist);
  let tang: vec3<f32> = t0 * ct + b0 * st;
  let bitang: vec3<f32> = -t0 * st + b0 * ct;

  let ndoth: f32 = max(dot(n, half_vec), 0.04);
  let tdoth: f32 = dot(tang, half_vec);
  let bdoth: f32 = dot(bitang, half_vec);
  let aniso_exp: f32 = -((tdoth * tdoth) / (ax * ax) + (bdoth * bdoth) / (ay * ay)) / (ndoth * ndoth);
  let aniso_spec: f32 = exp(clamp(aniso_exp, -40.0, 0.0)) / max(4.0 * PI * ax * ay, 0.08);

  if (vibrating_core) {
    let mode_u: u32 = max(u.swar_uprob8_and_ugloat8.z, 144u);
    let k_mode: f32 = clamp(sqrt(f32(mode_u)) * 0.5, 4.0, 24.0);
    let digest_mix: u32 = u.z55_soil_lock_digest.x ^ u.z55_soil_lock_digest.y ^ u.z55_soil_lock_digest.z;
    let digest_phase: f32 = f32(digest_mix & 0xFFFFu) * (TAU / 65535.0);

    let w1: f32 = sin(k_mode * sample_info.theta + k_mode * INV_PHI * sample_info.psi - u.bell_wave_params.z * u.bell_wave_params.w + digest_phase);
    let w2: f32 = cos(u.bell_wave_params.x * (sample_info.theta - PHI * sample_info.psi) + u.bell_wave_params.w * PHI + decade_phase);
    let plasma: f32 = clamp(0.5 + 0.5 * (0.62 * w1 + 0.38 * w2), 0.0, 1.0);
    let crest: f32 = pow(max(plasma, 1e-6), 2.0);

    let core_raw: vec3<f32> = u.canopy_and_core_tint.rgb;
    let core_tint: vec3<f32> = select(vec3<f32>(0.96, 0.34, 0.78), core_raw, dot(core_raw, core_raw) > 1e-4);
    let emit_gain: f32 = max(u.canopy_and_core_tint.w, 0.65);

    let accent_cyan: vec3<f32> = vec3<f32>(0.18, 0.90, 1.0);
    let accent_gold: vec3<f32> = vec3<f32>(1.0, 0.84, 0.28);
    let harmonic_col: vec3<f32> = mix(core_tint, mix(accent_cyan, accent_gold, crest), 0.55 * crest);

    let is_quartic_core: f32 = select(0.0, 1.0, sample_info.mat_id > 0.5 && sample_info.mat_id < 1.5);
    let core_boost: f32 = 1.0 + 0.45 * is_quartic_core;
    let rim_col: vec3<f32> = mix(core_tint, accent_cyan, 0.45) * (fresnel * (1.25 + 0.6 * emit_gain));
    let spec_col: vec3<f32> = vec3<f32>(1.0, 0.94, 0.86) * (aniso_spec * 0.45 * sheen_gain);

    return harmonic_col * (emit_gain * core_boost * (0.42 + 0.65 * crest + 0.45 * ndotl) * ao) + rim_col + spec_col;
  }

  // Stretched-Skin Shading: metallic/iridescent geodesic sheen + supra/sub-horizon tinting
  let canopy_raw: vec3<f32> = u.canopy_and_core_tint.rgb;
  let shoot_base: vec3<f32> = select(vec3<f32>(0.88, 0.72, 0.36), canopy_raw, dot(canopy_raw, canopy_raw) > 1e-4);
  let shoot_tint: vec3<f32> = mix(shoot_base, vec3<f32>(0.96, 0.82, 0.42), 0.25);

  let sub_raw: vec3<f32> = u.subterranean_fog_tint.rgb;
  let root_tint: vec3<f32> = mix(vec3<f32>(0.68, 0.17, 0.12), vec3<f32>(0.86, 0.46, 0.16), 0.38) + sub_raw * 0.22;

  let supra_blend: f32 = smoothstep(-0.18, 0.18, z_rel);
  let base_albedo: vec3<f32> = mix(root_tint, shoot_tint, supra_blend);

  // Iridescent Fresnel grazing sheen along (theta, psi) Clifford geodesics
  let geo_phase: f32 = 2.0 * sample_info.theta + 3.0 * sample_info.psi + 0.8 * sample_info.bell + decade_phase;
  let irid: vec3<f32> = vec3<f32>(
    0.55 + 0.45 * cos(geo_phase),
    0.55 + 0.45 * cos(geo_phase + 2.094395),
    0.55 + 0.45 * cos(geo_phase + 4.188790)
  );
  let geo_filigree: f32 = smoothstep(0.78, 0.98, abs(cos(4.0 * sample_info.theta + 4.0 * PHI * sample_info.psi)));

  let hemi_sky: vec3<f32> = mix(vec3<f32>(0.10, 0.08, 0.14), shoot_tint * 0.65 + vec3<f32>(0.22), 0.5 + 0.5 * n.z);
  let diff_light: vec3<f32> = base_albedo * (hemi_sky * 0.55 + vec3<f32>(1.15, 1.06, 0.92) * (0.18 + 0.82 * ndotl)) * ao;

  let spec_tint: vec3<f32> = mix(vec3<f32>(1.0, 0.94, 0.82), irid, 0.45);
  let spec_light: vec3<f32> = spec_tint * (aniso_spec * 0.55 * sheen_gain);
  let fresnel_sheen: vec3<f32> = mix(base_albedo, irid, 0.68) * (fresnel * (0.85 + 0.55 * sheen_gain));
  let filigree_emit: vec3<f32> = vec3<f32>(1.0, 0.84, 0.42) * (geo_filigree * 0.18);

  var seam_glow: vec3<f32> = vec3<f32>(0.0);
  if (collar_on) {
    let seam_band: f32 = exp(-clamp(z_rel * z_rel * 65.0, 0.0, 25.0));
    seam_glow = vec3<f32>(1.0, 0.86, 0.40) * (seam_band * 0.55);
  }

  return diff_light + spec_light + fresnel_sheen + filigree_emit + seam_glow;
}

// -----------------------------------------------------------------------------
// ACES Filmic Tone Mapping
// -----------------------------------------------------------------------------

fn aces_filmic(x: vec3<f32>) -> vec3<f32> {
  let xc: vec3<f32> = max(x, vec3<f32>(0.0));
  let num: vec3<f32> = xc * (2.51 * xc + vec3<f32>(0.03));
  let den: vec3<f32> = max(xc * (2.43 * xc + vec3<f32>(0.59)) + vec3<f32>(0.14), vec3<f32>(1e-6));
  return clamp(num / den, vec3<f32>(0.0), vec3<f32>(1.0));
}

// -----------------------------------------------------------------------------
// Main Compute Kernel
// -----------------------------------------------------------------------------

@compute @workgroup_size(8, 8, 1)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
  let w: u32 = u.viewport_and_mode.x;
  let h: u32 = u.viewport_and_mode.y;
  if (gid.x >= w || gid.y >= h) {
    return;
  }

  let flags: u32 = u.viewport_and_mode.w;
  let hdr_on: bool = (flags & 1u) != 0u;
  let vibrating_core: bool = (flags & 2u) != 0u;
  let collar_on: bool = (flags & 4u) != 0u;
  let soil_fog_on: bool = (flags & 8u) != 0u;
  let multi_torus_on: bool = (flags & 16u) != 0u;

  // Camera & 420-decade floating toroidal projection
  let fw: f32 = max(f32(w), 1.0);
  let fh: f32 = max(f32(h), 1.0);
  let ndc_x: f32 = (2.0 * (f32(gid.x) + 0.5) / fw) - 1.0;
  let ndc_y: f32 = 1.0 - (2.0 * (f32(gid.y) + 0.5) / fh);
  let aspect: f32 = fw / fh;

  let tan_half_fov: f32 = select(
    u.camera_pos_mantissa_and_fov.w,
    0.57735027,
    u.camera_pos_mantissa_and_fov.w <= 1e-4
  );

  let rd_local: vec3<f32> = normalize_gloat(vec3<f32>(ndc_x * aspect * tan_half_fov, ndc_y * tan_half_fov, -1.0));
  let rd: vec3<f32> = normalize_gloat(quat_rotate(u.camera_quat_xyzw, rd_local));

  // Co-located relative phi-decade frame (delta_e = clamp(0, -12, 12) = 0)
  // Bounded logarithmic micro-detail modulation for exponents in [-210, +210]
  let ro: vec3<f32> = sanitize_finite_vec3(u.camera_pos_mantissa_and_fov.xyz, vec3<f32>(0.0, -3.2, 0.5));
  let decade_scale_phase: f32 = f32(clamp(u.camera_phi_decade_origin.w, -210i, 210i)) * 0.002;
  let decade_vec_phase: vec3<f32> = vec3<f32>(
    f32(clamp(u.camera_phi_decade_origin.x, -210i, 210i)),
    f32(clamp(u.camera_phi_decade_origin.y, -210i, 210i)),
    f32(clamp(u.camera_phi_decade_origin.z, -210i, 210i))
  ) * 0.002;

  let light_raw: vec3<f32> = u.light_dir_and_exposure.xyz;
  let light_dir: vec3<f32> = normalize_gloat(
    select(vec3<f32>(0.55, -0.42, 0.72), light_raw, dot(light_raw, light_raw) > 1e-6)
  );
  let soil_z: f32 = u.torus_radii_and_collar.z;
  let major_r: f32 = select(u.torus_radii_and_collar.x, 1.05, u.torus_radii_and_collar.x <= 0.05);
  let minor_r: f32 = select(u.torus_radii_and_collar.y, 0.24, u.torus_radii_and_collar.y <= 0.01);

  // Analytical quartic primary torus hit (combined when multi_torus_on)
  var t_quartic: f32 = -1.0;
  let quartic_minor: f32 = max(minor_r * 0.72, 0.08);
  if (multi_torus_on) {
    t_quartic = intersect_torus_quartic(ro, rd, major_r, quartic_minor);
  }

  // Bounded 88-step sphere trace with bounding-sphere pruning and step clamping
  var t_march: f32 = 0.0;
  var t_limit: f32 = MAX_MARCH_DIST;
  if (t_quartic > 0.0 && t_quartic < t_limit) {
    t_limit = t_quartic;
  }

  let bs_r: f32 = 6.8;
  let bs_b: f32 = dot(ro, rd);
  let bs_c: f32 = dot(ro, ro) - bs_r * bs_r;
  let bs_h: f32 = bs_b * bs_b - bs_c;
  var trace_active: bool = bs_h >= 0.0;
  if (trace_active) {
    let bs_sq: f32 = sqrt(max(bs_h, 0.0));
    let bs_near: f32 = max(-bs_b - bs_sq, 0.0);
    let bs_far: f32 = -bs_b + bs_sq;
    if (bs_far < 0.0) {
      trace_active = false;
    } else {
      t_march = bs_near;
      t_limit = min(t_limit, bs_far);
    }
  }

  var hit_sdf: bool = false;
  var hit_sample: SceneSample = SceneSample(MAX_MARCH_DIST, 0.0, 0.0, 0.0, 0.0);

  if (trace_active) {
    for (var i: u32 = 0u; i < 88u; i = i + 1u) {
      if (t_march >= t_limit) {
        break;
      }
      let p_cur: vec3<f32> = ro + rd * t_march;
      let smp: SceneSample = map_scene(p_cur);
      let eps_hit: f32 = 0.0012 * (1.0 + 0.15 * t_march);
      if (smp.dist < eps_hit) {
        hit_sdf = true;
        hit_sample = smp;
        break;
      }
      let step_len: f32 = clamp(smp.dist * 0.68, 0.003, 0.55);
      t_march = t_march + step_len;
    }
  }

  var hit_any: bool = false;
  var hit_t: f32 = MAX_MARCH_DIST;
  var radiance: vec3<f32> = vec3<f32>(0.0);

  if (hit_sdf) {
    hit_any = true;
    hit_t = t_march;
    let p_hit: vec3<f32> = ro + rd * hit_t;
    let n_hit: vec3<f32> = calc_normal_tetra(p_hit);
    radiance = shade_surface(p_hit, n_hit, rd, light_dir, hit_sample, vibrating_core, collar_on, decade_scale_phase);
  } else if (t_quartic > 0.0) {
    hit_any = true;
    hit_t = t_quartic;
    let p_hit: vec3<f32> = ro + rd * hit_t;
    let n_hit: vec3<f32> = torus_analytical_normal(p_hit, major_r);
    let q_theta: f32 = safe_atan2(p_hit.y, p_hit.x);
    let q_psi: f32 = safe_atan2(p_hit.z, length(p_hit.xy) - major_r);
    let q_bell: f32 = cos(u.bell_wave_params.x * (q_theta + PHI * q_psi) - u.bell_wave_params.z * u.bell_wave_params.w);
    let q_sample: SceneSample = SceneSample(0.0, q_theta, q_psi, 1.0, q_bell);
    radiance = shade_surface(p_hit, n_hit, rd, light_dir, q_sample, vibrating_core, collar_on, decade_scale_phase);
  }

  // Background atmosphere: bright canopy sky above soil horizon vs subterranean background below
  if (!hit_any) {
    let sky_col: vec3<f32> = eval_canopy_sky(rd, light_dir, vibrating_core, decade_scale_phase);
    let sub_bg: vec3<f32> = eval_subterranean_bg_plain(rd, decade_scale_phase);
    if (vibrating_core) {
      radiance = sky_col;
    } else if (rd.z > 0.0) {
      let horizon_blend: f32 = smoothstep(0.0, 0.06, rd.z);
      radiance = mix(sub_bg * 0.65 + sky_col * 0.35, sky_col, horizon_blend);
    } else {
      radiance = sub_bg;
    }
  }

  // Subterranean 16-step UProb8 Beer-Lambert volumetric fog & Z^55 bioluminescent root glints
  if (soil_fog_on) {
    let fog: FogComposite = march_subterranean_fog(ro, rd, hit_t, soil_z, decade_vec_phase);
    radiance = radiance * fog.transmittance + fog.inscatter + fog.glints;

    // Subtle sunlit membrane glow when submerged beneath soil_z looking up toward canopy
    if (ro.z < soil_z && rd.z > 0.02 && !hit_any) {
      let canopy_raw: vec3<f32> = u.canopy_and_core_tint.rgb;
      let back_tint: vec3<f32> = select(vec3<f32>(0.85, 0.92, 0.60), canopy_raw, dot(canopy_raw, canopy_raw) > 1e-4);
      let up_glow: f32 = smoothstep(0.02, 0.55, rd.z);
      radiance = radiance + back_tint * (0.38 * up_glow) * fog.transmittance;
    }
  } else if (hit_any) {
    // Gentle distance aerial perspective when subterranean fog is off
    let dist_fade: f32 = 1.0 - exp(-clamp(hit_t * 0.045, 0.0, 4.0));
    let fog_ref: vec3<f32> = select(
      eval_subterranean_bg_plain(rd, decade_scale_phase),
      eval_canopy_sky(rd, light_dir, vibrating_core, decade_scale_phase),
      rd.z >= 0.0 || vibrating_core
    );
    radiance = mix(radiance, fog_ref, dist_fade * 0.35);
  }

  // Exposure, ACES filmic tone map, sRGB gamma, and finite-clamped output packing
  let exposure: f32 = select(u.light_dir_and_exposure.w, 1.15, u.light_dir_and_exposure.w <= 1e-4);
  let hdr_radiance: vec3<f32> = sanitize_finite_vec3(radiance * exposure, vec3<f32>(0.0));
  let mapped: vec3<f32> = aces_filmic(hdr_radiance);
  let inv_gamma: vec3<f32> = vec3<f32>(1.0 / 2.2);
  let srgb_raw: vec3<f32> = select(
    vec3<f32>(0.0),
    pow(max(mapped, vec3<f32>(1e-7)), inv_gamma),
    mapped > vec3<f32>(0.0)
  );
  let srgb: vec3<f32> = clamp(sanitize_finite_vec3(srgb_raw, vec3<f32>(0.0)), vec3<f32>(0.0), vec3<f32>(1.0));

  let r8: u32 = u32(clamp(srgb.x * 255.0 + 0.5, 0.0, 255.0));
  let g8: u32 = u32(clamp(srgb.y * 255.0 + 0.5, 0.0, 255.0));
  let b8: u32 = u32(clamp(srgb.z * 255.0 + 0.5, 0.0, 255.0));
  let packed_rgba: u32 = r8 | (g8 << 8u) | (b8 << 16u) | (255u << 24u);

  let idx: u32 = gid.y * w + gid.x;
  if (idx < arrayLength(&out_rgba8)) {
    out_rgba8[idx] = packed_rgba;
  }
  if (hdr_on && idx < arrayLength(&out_hdr)) {
    out_hdr[idx] = vec4<f32>(hdr_radiance, 1.0);
  }
}
    
