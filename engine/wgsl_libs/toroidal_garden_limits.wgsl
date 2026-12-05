// Numerak Codebook III: Toroidal Garden Parametric Limits Compute Shader (WGSL 1.0)

struct GardenSceneUniforms {
  slot00: vec4<u32>, // x=width, y=height, z=gridSide, w=flags (bit0=enableHdr, bit1=showPlotBorders, bits8..15=qualitySteps, bits16..23=fogSteps)
  slot01: vec4<f32>, // xyz=camEye, w=tanHalfFovY
  slot02: vec4<f32>, // xyzw=camQuat
  slot03: vec4<f32>, // x=cellSize, y=gridHalfExtent, z=soilHorizonZ, w=plotBorderWidth
  slot04: vec4<f32>, // xyz=lightDir, w=exposure
  slot05: vec4<f32>, // xyz=canopyTint, w=globalTimeSec
  slot06: vec4<f32>, // xyz=subSoilTint, w=biolumGain
  slot07: vec4<f32>, // h4LeftQuat
  slot08: vec4<f32>, // h4RightQuat
  slot09: vec4<f32>, // xyz=camRight, w=basisValid (1.0 when populated)
  slot10: vec4<f32>, // xyz=camUp, w=1.0
  slot11: vec4<f32>, // xyz=camForward, w=1.0
  slot12: vec4<f32>,
  slot13: vec4<f32>,
  slot14: vec4<f32>,
  slot15: vec4<f32>,
};

struct PlantInstanceGpu {
  v0: vec4<f32>, // x=plotCenterX, y=plotCenterY, z=uMorph, w=phaseId
  v1: vec4<f32>, // x=outerRadius, y=discThickness, z=seedCoreRadius, w=energyDensity
  v2: vec4<f32>, // x=shootHeight, y=rootDepth, z=whorlCount, w=toroidMode
  v3: vec4<f32>, // x=goldenPhaseRad, y=spectralHueShift, z=toroidMajorR, w=toroidMinorR
};

@group(0) @binding(0) var<uniform> u: GardenSceneUniforms;
@group(0) @binding(1) var<storage, read_write> out_rgba8: array<u32>;
@group(0) @binding(2) var<storage, read_write> out_hdr: array<vec4<f32>>;
@group(0) @binding(3) var<storage, read> plants: array<PlantInstanceGpu>;

const PI: f32 = 3.14159265;
const TAU: f32 = 6.28318530;
const PHI: f32 = 1.61803399;
const GOLDEN_ANGLE: f32 = 2.39996323;

fn safe_inv(val: f32) -> f32 {
  let eps = 1e-7;
  let sgn = select(-1.0, 1.0, val >= 0.0);
  return 1.0 / select(val, sgn * eps, abs(val) < eps);
}

fn safe_sqrt(val: f32) -> f32 {
  return sqrt(max(val, 0.0));
}

fn safe_pow(base: f32, exponent: f32) -> f32 {
  if (exponent == 2.0) {
    return base * base;
  }
  return pow(max(base, 1e-6), exponent);
}

fn safe_atan2(y_val: f32, x_val: f32) -> f32 {
  let guard_x = x_val + select(0.0, 1e-7, abs(x_val) < 1e-7 && abs(y_val) < 1e-7);
  return atan2(y_val, guard_x);
}

fn safe_normalize(vec_val: vec3<f32>) -> vec3<f32> {
  let len_sq = dot(vec_val, vec_val);
  if (len_sq <= 1e-12) {
    return vec3<f32>(0.0, 0.0, 1.0);
  }
  return vec_val * inverseSqrt(len_sq);
}

fn smin(a_val: f32, b_val: f32, k_val: f32) -> f32 {
  let h_val = max(k_val - abs(a_val - b_val), 0.0) / max(k_val, 1e-5);
  return min(a_val, b_val) - h_val * h_val * k_val * 0.25;
}

fn rotate_vec_by_quat(vec_in: vec3<f32>, q_raw: vec4<f32>) -> vec3<f32> {
  let q_len_sq = dot(q_raw, q_raw);
  let q_unit = select(vec4<f32>(0.0, 0.0, 0.0, 1.0), q_raw * inverseSqrt(max(q_len_sq, 1e-12)), q_len_sq > 1e-12);
  let cross_q = 2.0 * cross(q_unit.xyz, vec_in);
  return vec_in + q_unit.w * cross_q + cross(q_unit.xyz, cross_q);
}

fn rotate_axis_angle(pt: vec3<f32>, axis_unit: vec3<f32>, angle_rad: f32) -> vec3<f32> {
  let c_ang = cos(angle_rad);
  let s_ang = sin(angle_rad);
  return pt * c_ang + cross(axis_unit, pt) * s_ang + axis_unit * dot(axis_unit, pt) * (1.0 - c_ang);
}

fn intersect_aabb(ro: vec3<f32>, rd: vec3<f32>, b_min: vec3<f32>, b_max: vec3<f32>) -> vec2<f32> {
  let inv_rd = vec3<f32>(safe_inv(rd.x), safe_inv(rd.y), safe_inv(rd.z));
  let t0 = (b_min - ro) * inv_rd;
  let t1 = (b_max - ro) * inv_rd;
  let t_small = min(t0, t1);
  let t_large = max(t0, t1);
  let t_enter = max(max(t_small.x, t_small.y), max(t_small.z, 0.0));
  let t_exit = min(min(t_large.x, t_large.y), t_large.z);
  return vec2<f32>(t_enter, t_exit);
}

fn sd_torus(q: vec3<f32>, major_r: f32, minor_r: f32) -> f32 {
  let radial_len = length(q.xy);
  return length(vec2<f32>(radial_len - major_r, q.z)) - minor_r;
}

fn torus_normal(q: vec3<f32>, major_r: f32) -> vec3<f32> {
  let r_xy = length(q.xy);
  let ring_dir = select(vec2<f32>(1.0, 0.0), q.xy / r_xy, r_xy > 1e-6);
  let ring_center = vec3<f32>(ring_dir.x * major_r, ring_dir.y * major_r, 0.0);
  return safe_normalize(q - ring_center);
}

fn eval_plant_sdf(local_p: vec3<f32>, pl: PlantInstanceGpu) -> vec2<f32> {
  let outer_r = max(pl.v1.x, 0.05);
  let half_thick = max(pl.v1.y, 0.028);
  let seed_r = max(pl.v1.z, 0.0);
  let shoot_h = pl.v2.x;
  let root_d = pl.v2.y;
  let whorl_n = clamp(i32(round(pl.v2.z)), 1i, 13i);
  let phase_rad = pl.v3.x;

  let r_xy = length(local_p.xy);
  let az = safe_atan2(local_p.y, local_p.x);

  // Phase 0/1 disc + stem collar
  let bevel = min(0.013, half_thick * 0.42);
  let d_disc_box = vec2<f32>(r_xy - max(outer_r - bevel, 0.01), abs(local_p.z) - max(half_thick - bevel, 0.006));
  var d_disc = min(max(d_disc_box.x, d_disc_box.y), 0.0) + length(max(d_disc_box, vec2<f32>(0.0))) - bevel;

  let coin_coeff = clamp((outer_r - 0.13) / 0.35, 0.0, 1.0);
  let r_norm = r_xy / max(outer_r, 0.08);
  let groove_wave = 0.006 * sin(28.0 * r_norm) * smoothstep(0.12, 0.86, r_norm) * (1.0 - smoothstep(0.88, 0.98, r_norm));
  let rim_bump = 0.011 * exp(-safe_pow((r_norm - 0.91) / 0.06, 2.0));
  d_disc = (d_disc + (groove_wave - rim_bump) * coin_coeff) * 0.86;

  var best_d = d_disc;
  var best_mat = 1.0;

  // Phase 1+ golden-ribbed central seed kernel
  if (seed_r > 0.005) {
    let p_ovoid = vec3<f32>(local_p.x, local_p.y, local_p.z * 0.84);
    let ovoid_len = max(length(p_ovoid), 1e-5);
    let polar_sin = clamp(length(local_p.xy) / ovoid_len, 0.0, 1.0);
    let rib_amp = 0.012 * clamp(seed_r / 0.12, 0.0, 1.0);
    let d_seed = (ovoid_len - seed_r - rib_amp * polar_sin * cos(8.0 * az)) * 0.78;
    let blended_core = smin(best_d, d_seed, 0.042);
    if (d_seed < best_d + 0.012) {
      best_mat = 2.0;
    }
    best_d = blended_core;
  }

  // Phases 2 & 3 shoots (z > 0): central stem + Fibonacci golden-angle razor blades
  if (shoot_h > 0.005) {
    let max_shoot_r = shoot_h * 0.85 + 0.28;
    if (local_p.z > -0.08 && local_p.z < shoot_h + 0.30 && r_xy < max_shoot_r) {
      let z_stem = clamp(local_p.z, 0.0, shoot_h * 0.88);
      let z_stem_norm = z_stem / max(shoot_h * 0.88, 0.01);
      let r_stem = mix(0.040, 0.011, z_stem_norm);
      let d_stem = length(local_p - vec3<f32>(0.0, 0.0, z_stem)) - r_stem;
      var d_shoots = d_stem;

      for (var k_idx: i32 = 0i; k_idx < whorl_n; k_idx = k_idx + 1i) {
        let k_f = f32(k_idx);
        let tier_t = (k_f + 0.5) / f32(whorl_n);
        let blade_h = shoot_h * mix(0.64, 1.04, tier_t);
        let arch_coeff = mix(0.60, 0.38, tier_t);
        let blade_az = k_f * GOLDEN_ANGLE + phase_rad;
        let dir_xy = vec2<f32>(cos(blade_az), sin(blade_az));
        let lat_xy = vec2<f32>(-dir_xy.y, dir_xy.x);

        let u_rad = dot(local_p.xy, dir_xy);
        let v_lat = dot(local_p.xy, lat_xy);
        let z_clamped = clamp(local_p.z, 0.0, blade_h);
        let z_norm = z_clamped / max(blade_h, 0.01);
        let r_blade = arch_coeff * blade_h * sin(1.35 * z_norm);

        let dx = u_rad - r_blade;
        let dz = local_p.z - z_clamped;
        let taper = sin(PI * safe_pow(z_norm, 0.72));
        let half_w = max(0.010, (0.044 + 0.032 * shoot_h) * taper);
        let half_t = max(0.005, 0.014 * taper);
        let lat_scaled = abs(v_lat) * (half_t / half_w);
        let d_diamond = max(abs(dx) * 0.86 + lat_scaled * 0.86, abs(dx)) - half_t;
        let d_blade = (length(vec2<f32>(max(d_diamond, 0.0), dz)) + min(d_diamond, 0.0)) * 0.56;
        d_shoots = min(d_shoots, d_blade);
      }

      if (d_shoots < best_d) {
        best_mat = 3.0;
      }
      best_d = smin(best_d, d_shoots, 0.025);
    } else {
      let d_bound_shoot = max(length(vec2<f32>(max(r_xy - max_shoot_r + 0.16, 0.0), max(local_p.z - shoot_h, 0.0))), -local_p.z - 0.04) + 0.06;
      best_d = min(best_d, d_bound_shoot);
    }
  }

  // Phases 2 & 3 roots (z < 0): central taproot + helical root tendrils
  if (root_d > 0.005) {
    let max_root_r = root_d * 0.72 + 0.26;
    if (local_p.z < 0.08 && local_p.z > -root_d - 0.28 && r_xy < max_root_r) {
      let z_tap = clamp(-local_p.z, 0.0, root_d);
      let z_tap_norm = z_tap / max(root_d, 0.01);
      let r_tap = mix(0.038, 0.008, safe_pow(z_tap_norm, 0.72));
      let tap_offset = vec2<f32>(0.024 * sin(5.5 * z_tap_norm), 0.024 * cos(4.5 * z_tap_norm)) * sin(PI * z_tap_norm);
      let d_tap = (length(local_p - vec3<f32>(tap_offset.x, tap_offset.y, -z_tap)) - r_tap) * 0.78;
      var d_roots = d_tap;

      let root_n = min(whorl_n, 8i);
      for (var r_idx: i32 = 0i; r_idx < root_n; r_idx = r_idx + 1i) {
        let r_f = f32(r_idx);
        let tier_r = (r_f + 0.5) / f32(root_n);
        let tendril_d = root_d * mix(0.66, 1.0, tier_r);
        let z_sub_raw = clamp(-local_p.z, 0.0, tendril_d);
        let z_sub = z_sub_raw / max(tendril_d, 0.01);
        let r_root = 0.36 * tendril_d * sin(1.25 * z_sub) * (1.0 - 0.3 * z_sub);
        let twist_sgn = select(-1.0, 1.0, (r_idx % 2i) == 0i);
        let az_root = r_f * GOLDEN_ANGLE + phase_rad + 1.05 + twist_sgn * 3.2 * z_sub;
        let root_xy = vec2<f32>(cos(az_root), sin(az_root)) * r_root;
        let tendril_thick = mix(0.025, 0.007, safe_pow(z_sub, 0.76));
        let d_tendril = (length(local_p - vec3<f32>(root_xy.x, root_xy.y, -z_sub_raw)) - tendril_thick) * 0.55;
        d_roots = min(d_roots, d_tendril);
      }

      if (d_roots < best_d) {
        best_mat = 4.0;
      }
      best_d = smin(best_d, d_roots, 0.022);
    } else {
      let d_bound_root = max(length(vec2<f32>(max(r_xy - max_root_r + 0.14, 0.0), max(-local_p.z - root_d, 0.0))), local_p.z - 0.04) + 0.06;
      best_d = min(best_d, d_bound_root);
    }
  }

  return vec2<f32>(best_d, best_mat);
}

fn eval_cut_torus(local_p: vec3<f32>, pl: PlantInstanceGpu) -> vec2<f32> {
  let major_r = max(pl.v3.z, 0.45);
  let minor_r = max(pl.v3.w, 0.24);
  let d_torus = sd_torus(local_p, major_r, minor_r);
  // Carve clean front cutaway wedge facing negative-Y camera while exposing central throat
  let d_wedge = max(local_p.y - 0.06, abs(local_p.x) - major_r * 0.88);
  let d_cut_torus = max(d_torus, -d_wedge);
  let is_cut_face = (-d_wedge) > (d_torus - 0.006);
  let mat_id = select(5.0, 6.0, is_cut_face);
  return vec2<f32>(d_cut_torus, mat_id);
}

fn villarceau_tilt_axis(phase_rad: f32) -> vec3<f32> {
  return safe_normalize(vec3<f32>(cos(phase_rad), sin(phase_rad), 0.0));
}

fn villarceau_tilt_angle(phase_rad: f32) -> f32 {
  return 0.55 + 0.38 * sin(phase_rad * PHI);
}

fn eval_villarceau_torus(local_p: vec3<f32>, pl: PlantInstanceGpu) -> vec2<f32> {
  let major_r = max(pl.v3.z, 0.45);
  let minor_r = max(pl.v3.w, 0.24);
  let tilt_axis = villarceau_tilt_axis(pl.v3.x);
  let tilt_ang = villarceau_tilt_angle(pl.v3.x);
  let q = rotate_axis_angle(local_p, tilt_axis, -tilt_ang);
  let d_torus = sd_torus(q, major_r, minor_r);
  return vec2<f32>(d_torus, 7.0);
}

fn eval_cell_solid_sdf(local_p: vec3<f32>, pl: PlantInstanceGpu, toroid_mode: u32) -> vec2<f32> {
  if (toroid_mode == 4u) {
    return eval_villarceau_torus(local_p, pl);
  }
  let plant_hit = eval_plant_sdf(local_p, pl);
  if (toroid_mode == 2u) {
    let cut_hit = eval_cut_torus(local_p, pl);
    if (cut_hit.x < plant_hit.x) {
      return cut_hit;
    }
  }
  return plant_hit;
}

fn calc_cell_normal(local_p: vec3<f32>, pl: PlantInstanceGpu, toroid_mode: u32) -> vec3<f32> {
  let eps = 0.0018;
  let k0 = vec3<f32>(1.0, -1.0, -1.0);
  let k1 = vec3<f32>(-1.0, -1.0, 1.0);
  let k2 = vec3<f32>(-1.0, 1.0, -1.0);
  let k3 = vec3<f32>(1.0, 1.0, 1.0);
  let d0 = eval_cell_solid_sdf(local_p + k0 * eps, pl, toroid_mode).x;
  let d1 = eval_cell_solid_sdf(local_p + k1 * eps, pl, toroid_mode).x;
  let d2 = eval_cell_solid_sdf(local_p + k2 * eps, pl, toroid_mode).x;
  let d3 = eval_cell_solid_sdf(local_p + k3 * eps, pl, toroid_mode).x;
  return safe_normalize(k0 * d0 + k1 * d1 + k2 * d2 + k3 * d3);
}

fn calc_local_shadow_ao(local_p: vec3<f32>, n_vec: vec3<f32>, light_dir: vec3<f32>, pl: PlantInstanceGpu, toroid_mode: u32) -> vec2<f32> {
  var ao_sum = 0.0;
  var ao_scale = 1.0;
  for (var ao_idx: i32 = 1i; ao_idx <= 3i; ao_idx = ao_idx + 1i) {
    let h_ao = 0.045 * f32(ao_idx);
    let d_ao = eval_cell_solid_sdf(local_p + n_vec * h_ao, pl, toroid_mode).x;
    ao_sum = ao_sum + (h_ao - d_ao) * ao_scale;
    ao_scale = ao_scale * 0.55;
  }
  let ao_val = clamp(1.0 - 2.2 * ao_sum, 0.25, 1.0);

  var sh_val = 1.0;
  var t_sh = 0.045;
  for (var sh_idx: i32 = 0i; sh_idx < 5i; sh_idx = sh_idx + 1i) {
    let d_sh = eval_cell_solid_sdf(local_p + light_dir * t_sh, pl, toroid_mode).x;
    sh_val = min(sh_val, clamp(6.0 * d_sh / t_sh, 0.0, 1.0));
    t_sh = t_sh + clamp(d_sh, 0.04, 0.14);
  }
  return vec2<f32>(ao_val, clamp(sh_val, 0.28, 1.0));
}

fn hue_shift_rgb(col: vec3<f32>, shift_norm: f32) -> vec3<f32> {
  let angle = shift_norm * 0.55;
  let k_axis = vec3<f32>(0.57735027, 0.57735027, 0.57735027);
  let rotated = rotate_axis_angle(col, k_axis, angle);
  return max(rotated, vec3<f32>(0.0));
}

fn shade_solid_surface(
  local_p: vec3<f32>,
  n_vec: vec3<f32>,
  ray_dir: vec3<f32>,
  light_dir: vec3<f32>,
  mat_id: f32,
  pl: PlantInstanceGpu,
  toroid_mode: u32,
) -> vec3<f32> {
  let view_dir = safe_normalize(-ray_dir);
  let half_vec = safe_normalize(light_dir + view_dir);
  let n_dot_l = max(dot(n_vec, light_dir), 0.0);
  let n_dot_v = max(dot(n_vec, view_dir), 0.0);
  let fresnel = safe_pow(1.0 - n_dot_v, 3.5);
  let ao_sh = calc_local_shadow_ao(local_p, n_vec, light_dir, pl, toroid_mode);
  let ao_val = ao_sh.x;
  let sh_val = ao_sh.y;

  let major_r = max(pl.v3.z, 0.45);
  let minor_r = max(pl.v3.w, 0.24);
  let outer_r = max(pl.v1.x, 0.05);
  let energy_d = max(pl.v1.w, 1.0);
  let hue_shift = pl.v3.y;

  var albedo = vec3<f32>(0.85, 0.72, 0.30);
  var spec_strength = 0.45;
  var spec_power = 28.0;
  var emissive = vec3<f32>(0.0);

  if (mat_id < 1.5) {
    // Phase 0 COIN: sculpted golden disc with concentric phi-grooves & emerald inlay
    let r_norm = clamp(length(local_p.xy) / outer_r, 0.0, 1.0);
    let az = safe_atan2(local_p.y, local_p.x);
    let groove = 0.5 + 0.5 * sin(28.0 * r_norm);
    let spiral = 0.5 + 0.5 * cos(13.0 * az + 21.0 * r_norm);
    let gold_col = vec3<f32>(1.04, 0.80, 0.22);
    let inlay_col = vec3<f32>(0.18, 0.72, 0.56);
    albedo = mix(inlay_col, gold_col, 0.35 + 0.65 * groove);
    albedo = mix(albedo, vec3<f32>(1.15, 0.92, 0.42), spiral * 0.22 + smoothstep(0.84, 0.98, r_norm) * 0.40);
    spec_strength = 0.85;
    spec_power = 48.0;
    emissive = vec3<f32>(0.12, 0.09, 0.02);
  } else if (mat_id < 2.5) {
    // Phase 1 SHRINKING_SEED: conserved golden energy density kernel
    let az = safe_atan2(local_p.y, local_p.x);
    let meridian = 0.5 + 0.5 * cos(8.0 * az);
    let energy_gain = clamp(log2(energy_d) * 0.26, 0.0, 1.65);
    let core_gold = vec3<f32>(1.12, 0.84, 0.24);
    let core_cyan = vec3<f32>(0.16, 0.92, 0.88);
    albedo = mix(core_cyan, core_gold, 0.35 + 0.65 * meridian);
    spec_strength = 0.78;
    spec_power = 40.0;
    emissive = mix(vec3<f32>(0.95, 0.62, 0.14), vec3<f32>(0.24, 0.98, 0.92), 1.0 - meridian) * (0.28 + 0.65 * energy_gain);
  } else if (mat_id < 3.5) {
    // Phases 2 & 3 Shoots: emerald-gold stem & razor blades
    let canopy_tint = max(u.slot05.xyz, vec3<f32>(0.08, 0.35, 0.18));
    let shoot_h = max(pl.v2.x, 0.15);
    let z_norm = clamp(local_p.z / shoot_h, 0.0, 1.0);
    let leaf_green = hue_shift_rgb(canopy_tint * vec3<f32>(0.82, 1.18, 0.86), hue_shift);
    let tip_gold = vec3<f32>(0.98, 0.84, 0.24);
    let stem_amber = vec3<f32>(0.76, 0.64, 0.22);
    let stem_mask = exp(-safe_pow(length(local_p.xy) / 0.045, 2.0));
    albedo = mix(leaf_green, tip_gold, smoothstep(0.45, 0.98, z_norm) * 0.65);
    albedo = mix(albedo, stem_amber, stem_mask * 0.65);
    spec_strength = 0.42;
    spec_power = 26.0;
    emissive = mix(vec3<f32>(0.04, 0.14, 0.06), vec3<f32>(0.26, 0.34, 0.08), smoothstep(0.65, 1.0, z_norm));
  } else if (mat_id < 4.5) {
    // Phases 2 & 3 Roots: warm crimson-amber with cyan-gold bioluminescent tips
    let sub_tint = max(u.slot06.xyz, vec3<f32>(0.40, 0.18, 0.08));
    let biolum_gain = clamp(u.slot06.w, 0.4, 2.5);
    let root_d = max(pl.v2.y, 0.15);
    let z_sub = clamp(-local_p.z / root_d, 0.0, 1.0);
    let warm_crimson = mix(vec3<f32>(0.94, 0.24, 0.14), sub_tint, 0.45);
    let tip_factor = smoothstep(0.48, 0.94, z_sub);
    let tip_cyan_gold = mix(vec3<f32>(0.14, 0.96, 0.98), vec3<f32>(1.04, 0.84, 0.22), 0.5 + 0.5 * sin(14.0 * z_sub + u.slot05.w));
    albedo = mix(warm_crimson, tip_cyan_gold, tip_factor * 0.82);
    spec_strength = 0.38;
    spec_power = 22.0;
    emissive = warm_crimson * 0.22 + tip_cyan_gold * tip_factor * 0.88 * biolum_gain;
  } else if (mat_id < 5.5) {
    // Mode 2 Cutaway Torus exterior hull
    let r_xy = length(local_p.xy);
    let theta = safe_atan2(local_p.y, local_p.x);
    let psi = safe_atan2(local_p.z, r_xy - major_r);
    let grid_line = max(smoothstep(0.92, 0.99, abs(cos(6.0 * theta))), smoothstep(0.92, 0.99, abs(cos(4.0 * psi))));
    albedo = mix(vec3<f32>(0.10, 0.16, 0.34), vec3<f32>(0.92, 0.72, 0.24), grid_line * 0.85);
    spec_strength = 0.65;
    spec_power = 42.0;
    emissive = vec3<f32>(0.12, 0.10, 0.04) * grid_line;
  } else if (mat_id < 6.5) {
    // Mode 2 Cutaway sliced cross-section face: vivid concentric phi-quantum rings
    let r_xy = length(local_p.xy);
    let minor_dist = length(vec2<f32>(r_xy - major_r, local_p.z));
    let ring_s = sin(34.0 * minor_dist);
    let ring_pos = 0.5 + 0.5 * ring_s;
    let ring_sharp = safe_pow(ring_pos, 0.72);
    let radial_band = clamp(minor_dist / max(minor_r, 0.05), 0.0, 1.0);
    let c_gold = vec3<f32>(1.08, 0.84, 0.20);
    let c_cyan = vec3<f32>(0.10, 0.94, 1.02);
    let c_crimson = vec3<f32>(0.98, 0.18, 0.42);
    let tri_mix = mix(mix(c_gold, c_cyan, smoothstep(0.15, 0.55, radial_band)), c_crimson, smoothstep(0.55, 0.95, radial_band));
    albedo = mix(vec3<f32>(0.08, 0.07, 0.12), tri_mix, ring_sharp);
    spec_strength = 0.52;
    spec_power = 34.0;
    emissive = tri_mix * ring_sharp * 0.62;
  } else {
    // Mode 4 VILLARCEAU_GEODESIC pure tilted torus
    let tilt_axis = villarceau_tilt_axis(pl.v3.x);
    let tilt_ang = villarceau_tilt_angle(pl.v3.x);
    let q = rotate_axis_angle(local_p, tilt_axis, -tilt_ang);
    let r_xy = length(q.xy);
    let theta = safe_atan2(q.y, q.x);
    let psi = safe_atan2(q.z, r_xy - major_r);

    // Naive phi-band contours
    let band_phase = fract((theta + 0.5 * psi) / TAU + 2.0);
    let naive_band = floor(band_phase * 13.0) / 13.0;
    let base_hull = mix(vec3<f32>(0.07, 0.12, 0.26), vec3<f32>(0.14, 0.30, 0.42), naive_band);

    // Dual Villarceau circles: (1,+1) cyan and (1,-1) magenta
    let v_plus = smoothstep(0.88, 0.985, abs(cos(2.0 * (theta + psi))));
    let v_minus = smoothstep(0.88, 0.985, abs(cos(2.0 * (theta - psi))));

    // Golden geodesic stripes approximating psi = PHI * theta seamlessly
    let g_stripe = smoothstep(0.86, 0.985, abs(cos(5.0 * psi - 8.0 * theta)));
    let g_fine = smoothstep(0.92, 0.99, abs(cos(13.0 * psi - 21.0 * theta)));

    let c_v_plus = vec3<f32>(0.14, 0.96, 1.05);
    let c_v_minus = vec3<f32>(1.02, 0.24, 0.72);
    let c_geo_gold = vec3<f32>(1.08, 0.86, 0.24);

    albedo = hue_shift_rgb(base_hull, hue_shift * 0.5);
    albedo = mix(albedo, c_v_plus, v_plus * 0.90);
    albedo = mix(albedo, c_v_minus, v_minus * 0.88);
    albedo = mix(albedo, c_geo_gold, max(g_stripe * 0.92, g_fine * 0.55));
    spec_strength = 0.62;
    spec_power = 44.0;
    emissive = c_v_plus * v_plus * 0.42 + c_v_minus * v_minus * 0.38 + c_geo_gold * g_stripe * 0.45;
  }

  let spec_term = spec_strength * safe_pow(max(dot(n_vec, half_vec), 0.0), spec_power) * sh_val;
  let rim_term = fresnel * vec3<f32>(0.42, 0.56, 0.74) * 0.45;
  let sky_ambient = vec3<f32>(0.18, 0.22, 0.30) * (0.55 + 0.45 * n_vec.z);
  let sun_diffuse = vec3<f32>(1.05, 0.98, 0.88) * n_dot_l * sh_val;

  return albedo * (sky_ambient * ao_val + sun_diffuse) + vec3<f32>(1.0, 0.96, 0.86) * spec_term + rim_term * ao_val + emissive;
}

fn shade_translucent_torus_shell(
  local_p: vec3<f32>,
  ray_dir: vec3<f32>,
  light_dir: vec3<f32>,
  pl: PlantInstanceGpu,
  is_front: bool,
) -> vec4<f32> {
  let major_r = max(pl.v3.z, 0.45);
  let n_raw = torus_normal(local_p, major_r);
  let view_dir = safe_normalize(-ray_dir);
  let face_n = select(-n_raw, n_raw, dot(n_raw, view_dir) >= 0.0);
  let ndv = clamp(abs(dot(n_raw, view_dir)), 0.0, 1.0);
  let fresnel = safe_pow(1.0 - ndv, 3.0);

  let r_xy = length(local_p.xy);
  let theta = safe_atan2(local_p.y, local_p.x);
  let psi = safe_atan2(local_p.z, r_xy - major_r);
  let poloidal_line = smoothstep(0.93, 0.992, abs(cos(6.0 * psi)));
  let toroidal_line = smoothstep(0.94, 0.994, abs(cos(10.0 * theta)));
  let grid_mask = max(poloidal_line, toroidal_line * 0.75);

  let half_vec = safe_normalize(light_dir + view_dir);
  let spec = safe_pow(max(dot(face_n, half_vec), 0.0), 48.0);
  let glass_col = mix(vec3<f32>(0.24, 0.78, 0.96), vec3<f32>(1.04, 0.84, 0.28), clamp(fresnel * 0.75 + grid_mask * 0.85, 0.0, 1.0));
  let shell_col = glass_col * (0.55 + 0.55 * fresnel) + vec3<f32>(1.05, 0.96, 0.76) * spec * 1.15 + vec3<f32>(1.0, 0.82, 0.26) * grid_mask * 0.65;

  let base_alpha = 0.34 + 0.42 * fresnel + grid_mask * 0.14;
  let final_alpha = clamp(select(base_alpha * 0.52, base_alpha, is_front), 0.12, 0.86);
  return vec4<f32>(shell_col, final_alpha);
}

fn eval_bell_splat_step(local_p: vec3<f32>, pl: PlantInstanceGpu) -> vec4<f32> {
  let major_r = max(pl.v3.z, 0.45);
  let minor_r = max(pl.v3.w, 0.24);
  let r_xy = length(local_p.xy);
  let r_tube = length(vec2<f32>(r_xy - major_r, local_p.z));
  let r_norm = clamp(r_tube / max(minor_r, 1e-4), 0.0, 1.0);
  let theta = safe_atan2(local_p.y, local_p.x);
  let psi = safe_atan2(local_p.z, r_xy - major_r);

  let k_bell = exp(-2.5 * r_norm) * (0.65 + 0.35 * cos(8.0 * theta + 1.6180339 * psi + u.slot05.w));
  let ring_mix = 0.5 + 0.5 * cos(5.0 * psi - 8.0 * theta + u.slot05.w * 0.6);

  let c_cyan = vec3<f32>(0.08, 0.88, 1.00);
  let c_magenta = vec3<f32>(0.96, 0.22, 0.78);
  let c_gold = vec3<f32>(1.02, 0.82, 0.24);
  let core_gold = safe_pow(1.0 - r_norm, 1.6) * 0.65;
  let splat_col = mix(mix(c_cyan, c_magenta, ring_mix), c_gold, core_gold);
  let biolum_gain = clamp(u.slot06.w, 0.4, 2.5);
  return vec4<f32>(splat_col, max(k_bell, 0.0) * biolum_gain);
}

fn shade_soil_horizon(
  soil_p: vec3<f32>,
  light_dir: vec3<f32>,
  grid_half: f32,
  cell_size: f32,
  grid_side: u32,
  plant_count: u32,
) -> vec4<f32> {
  let gx = clamp(i32(floor((soil_p.x + grid_half) / cell_size)), 0i, i32(grid_side) - 1i);
  let gy = clamp(i32(floor((soil_p.y + grid_half) / cell_size)), 0i, i32(grid_side) - 1i);
  let p_idx = min(u32(gy) * grid_side + u32(gx), plant_count - 1u);
  let pl = plants[p_idx];
  let cell_xy = soil_p.xy - pl.v0.xy;
  let half_cell = 0.5 * cell_size;

  let r_cell = length(cell_xy);
  let az = safe_atan2(cell_xy.y, cell_xy.x);
  let terrace = 0.5 + 0.5 * sin(r_cell * 16.0 + 0.55 * cos(4.0 * az));
  let phi_tick = exp(-safe_pow((fract(r_cell * 2.6180339) - 0.5) / 0.075, 2.0));

  let dark_mineral = vec3<f32>(0.07, 0.08, 0.12);
  let warm_ochre = vec3<f32>(0.26, 0.17, 0.10);
  var soil_col = mix(dark_mineral, warm_ochre, terrace * 0.68);
  soil_col = soil_col + vec3<f32>(0.72, 0.56, 0.24) * phi_tick * 0.34 * smoothstep(half_cell * 0.96, half_cell * 0.18, r_cell);

  let ao_r = max(pl.v1.x, 0.26);
  let ao_shadow = 1.0 - 0.42 * exp(-safe_pow(r_cell / max(ao_r * 1.20, 0.26), 2.0));
  let light_z = clamp(light_dir.z, 0.28, 1.0);
  soil_col = soil_col * ao_shadow * (0.62 + 0.52 * light_z);

  let edge_dist = min(half_cell - abs(cell_xy.x), half_cell - abs(cell_xy.y));
  let border_w = max(u.slot03.w, 0.02);
  let show_borders = (u.slot00.w & 2u) != 0u;
  let border_mask = select(0.0, 1.0 - smoothstep(border_w * 0.45, border_w * 1.45, edge_dist), show_borders);
  let border_gold = vec3<f32>(1.04, 0.82, 0.26);
  soil_col = mix(soil_col, border_gold, border_mask);

  let soil_alpha = mix(0.43, 0.88, border_mask);
  return vec4<f32>(soil_col, soil_alpha);
}

fn eval_background(ray_dir: vec3<f32>, light_dir: vec3<f32>) -> vec3<f32> {
  let elev = clamp(ray_dir.z * 0.5 + 0.5, 0.0, 1.0);
  let horizon = exp(-safe_pow(ray_dir.z / 0.24, 2.0));
  let sun_glow = safe_pow(max(dot(ray_dir, light_dir), 0.0), 6.0);

  let deep_indigo = vec3<f32>(0.045, 0.055, 0.135);
  let twilight_teal = vec3<f32>(0.065, 0.155, 0.215);
  let horizon_gold = vec3<f32>(0.220, 0.155, 0.085);

  var bg = mix(deep_indigo, twilight_teal, smoothstep(0.15, 0.85, elev));
  bg = mix(bg, horizon_gold, horizon * 0.62);
  bg = bg + vec3<f32>(0.18, 0.14, 0.07) * sun_glow;
  let shimmer = 0.014 * (0.5 + 0.5 * sin(ray_dir.x * 16.0 + ray_dir.y * 11.0));
  return bg + vec3<f32>(shimmer * 0.6, shimmer * 0.8, shimmer);
}

fn aces_filmic(x: vec3<f32>) -> vec3<f32> {
  let a = 2.51;
  let b = 0.03;
  let c = 2.43;
  let d = 0.59;
  let e = 0.14;
  return clamp((x * (a * x + b)) / (x * (c * x + d) + e), vec3<f32>(0.0), vec3<f32>(1.0));
}

@compute @workgroup_size(8, 8, 1)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
  let px = gid.x;
  let py = gid.y;
  if (px >= u.slot00.x || py >= u.slot00.y) {
    return;
  }

  let fw = max(f32(u.slot00.x), 1.0);
  let fh = max(f32(u.slot00.y), 1.0);
  let ndc_x = ((f32(px) + 0.5) / fw) * 2.0 - 1.0;
  let ndc_y = 1.0 - ((f32(py) + 0.5) / fh) * 2.0;
  let aspect = fw / fh;
  let tan_half_fov = max(u.slot01.w, 0.05);

  var ray_dir = vec3<f32>(0.0, 1.0, 0.0);
  if (u.slot09.w > 0.5) {
    ray_dir = safe_normalize(u.slot11.xyz + (ndc_x * aspect * tan_half_fov) * u.slot09.xyz + (ndc_y * tan_half_fov) * u.slot10.xyz);
  } else {
    let cam_local = safe_normalize(vec3<f32>(ndc_x * aspect * tan_half_fov, ndc_y * tan_half_fov, -1.0));
    ray_dir = safe_normalize(rotate_vec_by_quat(cam_local, u.slot02));
  }

  let ray_origin = u.slot01.xyz;
  let light_dir = safe_normalize(u.slot04.xyz);

  let grid_side = max(u.slot00.z, 1u);
  let cell_size = max(u.slot03.x, 0.25);
  let grid_half = max(u.slot03.y, 0.5 * f32(grid_side) * cell_size);
  let soil_z = u.slot03.z;
  let plant_count = max(arrayLength(&plants), 1u);

  let quality_steps = clamp((u.slot00.w >> 8u) & 255u, 32u, 200u);
  let fog_steps = clamp((u.slot00.w >> 16u) & 63u, 8u, 20u);

  let box_min = vec3<f32>(-grid_half - 0.15, -grid_half - 0.15, soil_z - 1.55);
  let box_max = vec3<f32>(grid_half + 0.15, grid_half + 0.15, soil_z + 1.55);
  let box_hit = intersect_aabb(ray_origin, ray_dir, box_min, box_max);
  let t_enter = box_hit.x;
  let t_exit = box_hit.y;

  // Analytical soil horizon plane intersection
  var has_valid_soil = false;
  var t_soil = 1e9;
  var soil_p = vec3<f32>(0.0);
  if (abs(ray_dir.z) > 1e-5) {
    let cand_t_soil = (soil_z - ray_origin.z) / ray_dir.z;
    if (cand_t_soil > 0.0) {
      let cand_p = ray_origin + ray_dir * cand_t_soil;
      if (abs(cand_p.x) <= grid_half && abs(cand_p.y) <= grid_half) {
        has_valid_soil = true;
        t_soil = cand_t_soil;
        soil_p = cand_p;
      }
    }
  }

  var accum_rgb = vec3<f32>(0.0);
  var transmittance = 1.0;
  var soil_composited = false;
  var hit_opaque = false;

  if (t_exit > t_enter && arrayLength(&plants) > 0u) {
    var t_ray = max(t_enter, 0.0);
    var t_prev = t_ray;
    var prev_torus_d = 1e6;
    var prev_plant_idx = 0xFFFFFFFFu;
    var torus_cross_count = 0u;

    for (var iter_idx: u32 = 0u; iter_idx < quality_steps; iter_idx = iter_idx + 1u) {
      if (t_ray > t_exit || transmittance < 0.01) {
        break;
      }

      let p = ray_origin + ray_dir * t_ray;
      let gx = clamp(i32(floor((p.x + grid_half) / cell_size)), 0i, i32(grid_side) - 1i);
      let gy = clamp(i32(floor((p.y + grid_half) / cell_size)), 0i, i32(grid_side) - 1i);
      let plant_idx = min(u32(gy) * grid_side + u32(gx), plant_count - 1u);
      let pl = plants[plant_idx];
      let local_p = vec3<f32>(p.x - pl.v0.x, p.y - pl.v0.y, p.z - soil_z);
      let toroid_mode = u32(clamp(pl.v2.w + 0.5, 0.0, 4.0));
      let major_r = max(pl.v3.z, 0.45);
      let minor_r = max(pl.v3.w, 0.24);

      if (!soil_composited && has_valid_soil && t_ray >= t_soil) {
        let soil_rgba = shade_soil_horizon(soil_p, light_dir, grid_half, cell_size, grid_side, plant_count);
        accum_rgb = accum_rgb + transmittance * soil_rgba.rgb * soil_rgba.a;
        transmittance = transmittance * (1.0 - soil_rgba.a);
        soil_composited = true;
      }

      var cur_torus_d = 1e6;
      if (toroid_mode == 1u || toroid_mode == 3u) {
        cur_torus_d = sd_torus(local_p, major_r, minor_r);
      }

      if (toroid_mode == 1u) {
        let crossed_front = prev_torus_d > 0.0 && cur_torus_d <= 0.0;
        let crossed_back = prev_torus_d <= 0.0 && cur_torus_d > 0.0;
        if (plant_idx == prev_plant_idx && torus_cross_count < 4u && (crossed_front || crossed_back)) {
          let denom = prev_torus_d - cur_torus_d;
          let frac_t = select(0.5, clamp(prev_torus_d / denom, 0.0, 1.0), abs(denom) > 1e-6);
          let t_cross = mix(t_prev, t_ray, frac_t);
          let cross_p = ray_origin + ray_dir * t_cross;
          let cross_local = vec3<f32>(cross_p.x - pl.v0.x, cross_p.y - pl.v0.y, cross_p.z - soil_z);
          let shell_rgba = shade_translucent_torus_shell(cross_local, ray_dir, light_dir, pl, crossed_front);
          accum_rgb = accum_rgb + transmittance * shell_rgba.rgb * shell_rgba.a;
          transmittance = transmittance * (1.0 - shell_rgba.a);
          torus_cross_count = torus_cross_count + 1u;
        }
      }

      let solid_res = eval_cell_solid_sdf(local_p, pl, toroid_mode);
      let d_solid = solid_res.x;
      if (d_solid < 0.0026) {
        let n_vec = calc_cell_normal(local_p, pl, toroid_mode);
        let surf_rgb = shade_solid_surface(local_p, n_vec, ray_dir, light_dir, solid_res.y, pl, toroid_mode);
        accum_rgb = accum_rgb + transmittance * surf_rgb;
        transmittance = 0.0;
        hit_opaque = true;
        break;
      }

      // Distance in XY to current square plot cell walls for O(1) plot crossing
      let half_cell = 0.5 * cell_size;
      var tx = 1e6;
      if (abs(ray_dir.x) > 1e-5) {
        let wall_x = select(-half_cell, half_cell, ray_dir.x > 0.0);
        let cand_tx = (wall_x - local_p.x) / ray_dir.x;
        if (cand_tx >= 0.0) {
          tx = cand_tx;
        }
      }
      var ty = 1e6;
      if (abs(ray_dir.y) > 1e-5) {
        let wall_y = select(-half_cell, half_cell, ray_dir.y > 0.0);
        let cand_ty = (wall_y - local_p.y) / ray_dir.y;
        if (cand_ty >= 0.0) {
          ty = cand_ty;
        }
      }
      let d_to_cell_wall = max(0.0, min(tx, ty));

      var d_step_sdf = d_solid;
      if (toroid_mode == 1u) {
        d_step_sdf = min(d_solid, max(abs(cur_torus_d) * 0.72, 0.014));
      } else if (toroid_mode == 3u) {
        if (cur_torus_d > 0.0) {
          d_step_sdf = min(d_solid, max(cur_torus_d * 1.15, 0.018));
        } else {
          let vol_slice = (2.3 * minor_r) / f32(fog_steps);
          d_step_sdf = min(d_solid, vol_slice / 0.72);
        }
      }

      var march_step = max(0.003, min(d_step_sdf * 0.72, d_to_cell_wall + 0.018));
      if (has_valid_soil && !soil_composited && t_ray < t_soil && (t_ray + march_step) > t_soil && d_step_sdf > 0.004) {
        march_step = max(0.001, (t_soil - t_ray) + 0.0005);
      }

      if (toroid_mode == 3u && cur_torus_d < 0.0 && d_solid > 0.045) {
        let splat_sample = eval_bell_splat_step(local_p, pl);
        let sigma = splat_sample.w * 1.35;
        let step_trans = exp(-sigma * 0.42 * march_step);
        accum_rgb = accum_rgb + transmittance * splat_sample.rgb * sigma * march_step * 1.40;
        transmittance = transmittance * step_trans;
      }

      t_prev = t_ray;
      t_ray = t_ray + march_step;
      prev_torus_d = cur_torus_d;
      prev_plant_idx = plant_idx;
    }
  }

  if (transmittance > 0.01) {
    if (!hit_opaque && !soil_composited && has_valid_soil) {
      let soil_rgba = shade_soil_horizon(soil_p, light_dir, grid_half, cell_size, grid_side, plant_count);
      accum_rgb = accum_rgb + transmittance * soil_rgba.rgb * soil_rgba.a;
      transmittance = transmittance * (1.0 - soil_rgba.a);
    }
    accum_rgb = accum_rgb + transmittance * eval_background(ray_dir, light_dir);
  }

  let exposure = max(u.slot04.w, 0.5);
  let hdr_rgb = max(accum_rgb, vec3<f32>(0.0));
  let mapped = aces_filmic(hdr_rgb * exposure);
  let srgb = pow(clamp(mapped, vec3<f32>(1e-6), vec3<f32>(1.0)), vec3<f32>(1.0 / 2.2));

  let pixel_idx = py * u.slot00.x + px;
  let r_u32 = u32(clamp(srgb.x * 255.0 + 0.5, 0.0, 255.0));
  let g_u32 = u32(clamp(srgb.y * 255.0 + 0.5, 0.0, 255.0));
  let b_u32 = u32(clamp(srgb.z * 255.0 + 0.5, 0.0, 255.0));
  if (pixel_idx < arrayLength(&out_rgba8)) {
    out_rgba8[pixel_idx] = r_u32 | (g_u32 << 8u) | (b_u32 << 16u) | (255u << 24u);
  }
  if ((u.slot00.w & 1u) != 0u && pixel_idx < arrayLength(&out_hdr)) {
    out_hdr[pixel_idx] = vec4<f32>(hdr_rgb, 1.0);
  }
}
    
