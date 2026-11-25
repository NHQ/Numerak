/**
 * Pure-Integer Golden Numerology WebGPU Raytracing Compute Shader
 *
 * ZERO floating-point (`f32`) operations inside the raytracing, intersection,
 * shadow, reflection, ocean waves, moon flames/smoke, volumetric fog,
 * 2x2 SSAA, or gLog/gExp shading pipeline.
 *
 * Coordinate basis:
 *   ONE = F_18 = 2584 (exact Fibonacci fixed-point unit)
 *   GLOG_SUB = 252 (exact multiple of 7: 36 * 7 sub-ordinal steps per Fibonacci band)
 *   All ray intersections, dot products, normals, integer square roots,
 *   3D Fresnel light orb, volumetric corona, 2-phase spiraling ocean waves,
 *   moon-base fire & smoke plume, rolling volumetric fog, and specular powers
 *   operate exclusively on signed i32 and unsigned u32.
 */

export const GOLDEN_RAYTRACE_COMPUTE_WGSL = /* wgsl */ `
struct Uniforms {
  width: u32,
  height: u32,
  cam_x: i32,
  cam_y: i32,
  cam_z: i32,
  cam_yaw_cos: i32,
  cam_yaw_sin: i32,
  cam_pitch_cos: i32,
  cam_pitch_sin: i32,
  light_x: i32,
  light_y: i32,
  light_z: i32,
  sat_x: i32,
  sat_y: i32,
  sat_z: i32,
  view_mode: u32,      // 0=Shaded, 1=gLog Depth, 2=Normals
  spec_power: u32,     // Fibonacci specular exponent (1..610)
  enable_refl: u32,    // 0 or 1
  band_res: u32,       // 1 or multiples of 7 up to 252 (phi^(1/R))
  ssaa_2x2: u32,       // 0=1 ray/px, 1=2x2 SSAA (4 rays/px)
  time_ticks: i32,     // Integer animation clock (~120 ticks/sec)
  enable_waves: u32,   // 0=checkerboard floor, 1=2-phase spiraling ocean
  enable_fire: u32,    // 0 or 1: slipstream-wafting flames around moon base
  enable_fog: u32,     // 0 or 1: rolling volumetric fog + thick wisps
  wave_mag: i32,       // Fixed-point wave magnitude multiplier (256 = 1.0x)
  _pad1: u32,
  _pad2: u32,
  _pad3: u32,
};

@group(0) @binding(0) var<uniform> u: Uniforms;
@group(0) @binding(1) var<storage, read_write> framebuffer: array<u32>;

// Exact Fibonacci table F_0 .. F_34 (F_18 = 2584 = ONE)
const FIB: array<u32, 35> = array<u32, 35>(
  0u, 1u, 1u, 2u, 3u, 5u, 8u, 13u, 21u, 34u,
  55u, 89u, 144u, 233u, 377u, 610u, 987u, 1597u, 2584u, 4181u,
  6765u, 10946u, 17711u, 28657u, 46368u, 75025u, 121393u, 196418u, 317811u, 514229u,
  832040u, 1346269u, 2178309u, 3524578u, 5702887u
);

const ONE: i32 = 2584;        // F_18
const ONE_U: u32 = 2584u;
const SAT_R: i32 = 610;       // F_15 (~0.236 * ONE = phi^-3, moon scale)
const LIGHT_R: i32 = 377;     // F_14 (~0.146 * ONE = phi^-4, 3D glowing light orb)
const MAX_DIST: i32 = 75025;  // F_25 (~29 world units)
const GLOG_SUB: u32 = 252u;   // 36 * 7 exact multiples-of-7 sub-band lattice
const GLOG_ONE: u32 = 4536u;  // 18 * 252 sub-ordinal steps for F_18

struct Vec3i {
  x: i32,
  y: i32,
  z: i32,
};

fn v_add(a: Vec3i, b: Vec3i) -> Vec3i { return Vec3i(a.x + b.x, a.y + b.y, a.z + b.z); }
fn v_sub(a: Vec3i, b: Vec3i) -> Vec3i { return Vec3i(a.x - b.x, a.y - b.y, a.z - b.z); }

// Exact overflow-safe integer fixed-point multiply: (a * b) / ONE
fn mul_fp(a: i32, b: i32) -> i32 {
  let q: i32 = a / ONE;
  let r: i32 = a - q * ONE;
  return q * b + (r * b) / ONE;
}

fn v_scale(a: Vec3i, s: i32) -> Vec3i {
  return Vec3i(mul_fp(a.x, s), mul_fp(a.y, s), mul_fp(a.z, s));
}

// Exact overflow-safe integer dot product: (a . b) / ONE
fn v_dot(a: Vec3i, b: Vec3i) -> i32 {
  let qx: i32 = a.x / ONE; let rx: i32 = a.x - qx * ONE;
  let qy: i32 = a.y / ONE; let ry: i32 = a.y - qy * ONE;
  let qz: i32 = a.z / ONE; let rz: i32 = a.z - qz * ONE;
  return qx * b.x + qy * b.y + qz * b.z + (rx * b.x + ry * b.y + rz * b.z) / ONE;
}

// Exact 32-bit integer square root (zero floats)
fn isqrt_u32(n: u32) -> u32 {
  var res: u32 = 0u;
  var bit: u32 = 1u << 30u;
  var rem: u32 = n;
  loop {
    if (bit <= rem) { break; }
    bit = bit >> 2u;
    if (bit == 0u) { return 0u; }
  }
  loop {
    if (bit == 0u) { break; }
    if (rem >= res + bit) {
      rem = rem - (res + bit);
      res = (res >> 1u) + bit;
    } else {
      res = res >> 1u;
    }
    bit = bit >> 2u;
  }
  return res;
}

fn v_len(v_in: Vec3i) -> i32 {
  let m: i32 = max(abs(v_in.x), max(abs(v_in.y), abs(v_in.z)));
  if (m > 26000) {
    let vs: Vec3i = Vec3i(v_in.x >> 3, v_in.y >> 3, v_in.z >> 3);
    return i32(isqrt_u32(u32(vs.x * vs.x + vs.y * vs.y + vs.z * vs.z))) << 3;
  }
  return i32(isqrt_u32(u32(v_in.x * v_in.x + v_in.y * v_in.y + v_in.z * v_in.z)));
}

// Normalize Vec3i to exact length ONE = F_18 = 2584 (pure integer, overflow-safe)
fn v_norm(v_in: Vec3i) -> Vec3i {
  var v: Vec3i = v_in;
  let m: i32 = max(abs(v.x), max(abs(v.y), abs(v.z)));
  if (m > 26000) {
    v = Vec3i(v.x >> 3, v.y >> 3, v.z >> 3);
  }
  let sq: u32 = u32(v.x * v.x + v.y * v.y + v.z * v.z);
  let len: i32 = i32(isqrt_u32(sq));
  if (len <= 0) { return Vec3i(0, ONE, 0); }
  return Vec3i((v.x * ONE) / len, (v.y * ONE) / len, (v.z * ONE) / len);
}

// Pure-integer C1 sine: phase in 0..1023 (1024 = 2*pi), returns -ONE..+ONE
fn isin_fp(a: i32) -> i32 {
  let p: i32 = a & 1023;
  let neg: bool = p >= 512;
  let t: i32 = select(p, p - 512, neg);
  // Parabolic C1 wave: max at t=256 -> (256 * 256 * ONE) / 65536 = ONE
  let v: i32 = (t * (512 - t) * ONE) >> 16;
  return select(v, -v, neg);
}

fn icos_fp(a: i32) -> i32 {
  return isin_fp(a + 256);
}

// Pure-integer atan2 returning 0..1023 (1024 = 2*pi)
fn iatan2_1024(y: i32, x: i32) -> i32 {
  let ax: i32 = abs(x);
  let ay: i32 = abs(y);
  let mx: i32 = max(ax, ay);
  if (mx == 0) { return 0; }
  let mn: i32 = min(ax, ay);
  let q: i32 = (mn * 128) / mx; // 0..128 for 0..pi/4
  var ang: i32 = select(256 - q, q, ax >= ay); // 0..256 for Q1
  if (x < 0) { ang = 512 - ang; }
  if (y < 0) { ang = 1024 - ang; }
  return ang & 1023;
}

// Pure-integer 3D lattice hash returning 0..255
fn hash3_u8(ix: i32, iy: i32, iz: i32) -> i32 {
  var h: u32 = (bitcast<u32>(ix) * 2654435761u) ^ (bitcast<u32>(iy) * 2246822519u) ^ (bitcast<u32>(iz) * 3266489917u);
  h = (h ^ (h >> 13u)) * 1274126177u;
  return i32((h ^ (h >> 16u)) & 255u);
}

// Smoothstep in 0..255 -> 0..255 (pure integer Hermite)
fn ismooth8(t: i32) -> i32 {
  return (t * t * (768 - 2 * t)) >> 16;
}

// Pure-integer 3D value noise (cell size = 256), returns 0..255
fn noise3_i(x: i32, y: i32, z: i32) -> i32 {
  let ix: i32 = x >> 8;
  let iy: i32 = y >> 8;
  let iz: i32 = z >> 8;
  let fx: i32 = ismooth8(x & 255);
  let fy: i32 = ismooth8(y & 255);
  let fz: i32 = ismooth8(z & 255);

  let c000: i32 = hash3_u8(ix, iy, iz);
  let c100: i32 = hash3_u8(ix + 1, iy, iz);
  let c010: i32 = hash3_u8(ix, iy + 1, iz);
  let c110: i32 = hash3_u8(ix + 1, iy + 1, iz);
  let c001: i32 = hash3_u8(ix, iy, iz + 1);
  let c101: i32 = hash3_u8(ix + 1, iy, iz + 1);
  let c011: i32 = hash3_u8(ix, iy + 1, iz + 1);
  let c111: i32 = hash3_u8(ix + 1, iy + 1, iz + 1);

  let x00: i32 = c000 + (((c100 - c000) * fx) >> 8);
  let x10: i32 = c010 + (((c110 - c010) * fx) >> 8);
  let x01: i32 = c001 + (((c101 - c001) * fx) >> 8);
  let x11: i32 = c011 + (((c111 - c011) * fx) >> 8);

  let y0: i32 = x00 + (((x10 - x00) * fy) >> 8);
  let y1: i32 = x01 + (((x11 - x01) * fy) >> 8);
  return y0 + (((y1 - y0) * fz) >> 8);
}

// 3-octave pure-integer turbulent FBM, returns 0..255
fn fbm3_i(x: i32, y: i32, z: i32) -> i32 {
  let n0: i32 = noise3_i(x, y, z);
  let n1: i32 = noise3_i(x * 2 + 137, y * 2 - 89, z * 2 + 233);
  let n2: i32 = noise3_i(x * 4 - 377, y * 4 + 144, z * 4 - 55);
  return (n0 * 4 + n1 * 2 + n2) / 7;
}

// Pure-integer Base-Phi gLog with parameterizable band resolution R in [1..252] (multiples of 7).
// R = 1 snaps to raw Fibonacci bands (ratio phi); higher R shrinks bands to phi^(1/R).
fn glog_q(val: u32) -> u32 {
  if (val == 0u) { return 0u; }
  var lo: u32 = 1u;
  var hi: u32 = 34u;
  for (var i: u32 = 0u; i < 6u; i = i + 1u) {
    let mid: u32 = (lo + hi) >> 1u;
    if (FIB[mid] <= val) {
      lo = mid;
    } else {
      hi = mid;
    }
  }
  let r: u32 = clamp(u.band_res, 1u, GLOG_SUB);
  if (r == 1u) {
    return lo * GLOG_SUB;
  }
  let base: u32 = FIB[lo];
  let span: u32 = max(1u, FIB[lo + 1u] - base);
  let sub_idx: u32 = min(r - 1u, ((val - base) * r) / span);
  let frac: u32 = (sub_idx * GLOG_SUB) / r;
  return lo * GLOG_SUB + frac;
}

// Pure-integer Base-Phi gExp (exact inverse of glog_q)
fn gexp_q(q: u32) -> u32 {
  let k: u32 = min(33u, q / GLOG_SUB);
  let frac: u32 = q - k * GLOG_SUB;
  let base: u32 = FIB[k];
  let span: u32 = FIB[k + 1u] - base;
  return base + (span * frac) / GLOG_SUB;
}

// Pure-integer Golden specular highlight: (ndh / ONE)^p via gLog -> mul -> gExp
fn golden_spec(ndh: i32, power: u32) -> i32 {
  if (ndh <= 0) { return 0; }
  let q: u32 = glog_q(u32(min(ndh, ONE)));
  let delta: u32 = select(0u, GLOG_ONE - q, q < GLOG_ONE);
  let scaled: u32 = delta * power;
  if (scaled >= GLOG_ONE) { return 0; }
  return i32(min(ONE_U, gexp_q(GLOG_ONE - scaled)));
}

struct Hit {
  t: i32,
  mat: u32, // 0=sky, 1=gold sphere, 2=sapphire sphere, 3=floor/ocean, 4=3D light orb
  pos: Vec3i,
  norm: Vec3i,
};

// Two-phase spiraling ocean tide normal + foam crest intensity around the golden sphere
struct OceanSample {
  norm: Vec3i,
  crest: i32, // 0..ONE
};

fn sample_ocean(px: i32, pz: i32) -> OceanSample {
  // Scale coordinates >> 3 before squaring so horizon rays never overflow i32
  let sx: i32 = px >> 3;
  let sz: i32 = pz >> 3;
  let r: i32 = i32(isqrt_u32(u32(sx * sx + sz * sz))) << 3;
  let r_safe: i32 = max(128, r);
  let theta: i32 = iatan2_1024(pz, px);
  let t: i32 = u.time_ticks;

  // Phase 1: primary 2-arm tide spiraling outward/around the golden sphere
  let ph1: i32 = (r * 3) / 14 - theta * 2 - t * 3;
  // Phase 2: counter-phase secondary spiral harmonic
  let ph2: i32 = (r * 5) / 16 + theta * 2 - t * 2;
  // Cross-swell chop
  let ph3: i32 = (px * 2 - pz) / 18 + t * 4;

  let c1: i32 = icos_fp(ph1);
  let c2: i32 = icos_fp(ph2);
  let s1: i32 = isin_fp(ph1);
  let s2: i32 = isin_fp(ph2);
  let c3: i32 = icos_fp(ph3);

  // Radial & tangential wave derivatives in integer fixed-point
  let dr: i32 = (c1 * 340 + c2 * 220) / ONE;
  let dt: i32 = ((-c1 * 260 + c2 * 190) / ONE) * ONE / max(ONE, r_safe);

  let rx: i32 = (px * ONE) / r_safe;
  let rz: i32 = (pz * ONE) / r_safe;
  // Tangential unit vector (-rz, rx)
  var dhx: i32 = (dr * rx - dt * rz) / ONE + (c3 * 130) / ONE;
  var dhz: i32 = (dr * rz + dt * rx) / ONE - (c3 * 65) / ONE;

  // Subtle integer FBM micro-chop
  let n_a: i32 = noise3_i(px / 4 + t * 6, 0, pz / 4 - t * 5) - 128;
  let n_b: i32 = noise3_i(px / 4 - t * 5 + 199, 64, pz / 4 + t * 6) - 128;
  dhx = dhx + n_a * 2;
  dhz = dhz + n_b * 2;

  // Dampen slope smoothly on far horizon and scale by wave_mag (256 = 1.0x)
  let mag: i32 = clamp(u.wave_mag, 32, 2400);
  let far_damp: i32 = clamp(ONE - r / 24, 520, ONE);
  dhx = clamp((((dhx * far_damp) / ONE) * mag) >> 8, -3200, 3200);
  dhz = clamp((((dhz * far_damp) / ONE) * mag) >> 8, -3200, 3200);

  // Wave crest height (0..ONE) scaled by wave_mag + ring foam near the sphere shoreline
  let h_sum: i32 = (((s1 * 5 + s2 * 3 + isin_fp(ph3) * 2) / 10) * mag) >> 8;
  var crest: i32 = clamp((h_sum + ONE) / 2, 0, ONE);
  let shore_dist: i32 = abs(r - (ONE + 260));
  if (shore_dist < 420) {
    let shore_ring: i32 = ((420 - shore_dist) * ONE) / 420;
    let foam_n: i32 = noise3_i(px / 3 - t * 7, 17, pz / 3 + t * 7);
    crest = clamp(crest + (shore_ring * foam_n) / 256, 0, ONE);
  }

  var out: OceanSample;
  out.norm = v_norm(Vec3i(-dhx, ONE, -dhz));
  out.crest = crest;
  return out;
}

// Cancellation-free integer ray-sphere intersection via perpendicular closest approach.
fn intersect_sphere(ro: Vec3i, rd: Vec3i, center: Vec3i, radius: i32) -> i32 {
  let oc: Vec3i = v_sub(ro, center);
  let b: i32 = v_dot(oc, rd);
  if (b > radius) { return MAX_DIST; }

  let closest: Vec3i = v_sub(oc, v_scale(rd, b));
  if (abs(closest.x) > radius || abs(closest.y) > radius || abs(closest.z) > radius) {
    return MAX_DIST;
  }
  let d2: i32 = closest.x * closest.x + closest.y * closest.y + closest.z * closest.z;
  let disc: i32 = radius * radius - d2;
  if (disc < 0) { return MAX_DIST; }

  let sq: i32 = i32(isqrt_u32(u32(disc)));
  let t1: i32 = -b - sq;
  if (t1 > 34) { return t1; } // F_9 = 34 epsilon
  let t2: i32 = -b + sq;
  if (t2 > 34) { return t2; }
  return MAX_DIST;
}

fn trace_scene(ro: Vec3i, rd: Vec3i, include_light_orb: bool) -> Hit {
  var hit: Hit;
  hit.t = MAX_DIST;
  hit.mat = 0u;
  hit.pos = Vec3i(0, 0, 0);
  hit.norm = Vec3i(0, ONE, 0);

  // Sphere 1: Primary Golden Sphere at (0, 0, 0), radius = ONE = F_18 = 2584
  let s1_c: Vec3i = Vec3i(0, 0, 0);
  let t1: i32 = intersect_sphere(ro, rd, s1_c, ONE);
  if (t1 < hit.t) {
    hit.t = t1;
    hit.mat = 1u;
    hit.pos = v_add(ro, v_scale(rd, t1));
    hit.norm = v_norm(v_sub(hit.pos, s1_c));
  }

  // Sphere 2: Orbiting Sapphire Moon, radius = F_15 = 610
  let s2_c: Vec3i = Vec3i(u.sat_x, u.sat_y, u.sat_z);
  let t2: i32 = intersect_sphere(ro, rd, s2_c, SAT_R);
  if (t2 < hit.t) {
    hit.t = t2;
    hit.mat = 2u;
    hit.pos = v_add(ro, v_scale(rd, t2));
    hit.norm = v_norm(v_sub(hit.pos, s2_c));
  }

  // Sphere 3: 3D Volumetric Emissive Light Orb
  if (include_light_orb) {
    let lc: Vec3i = Vec3i(u.light_x, u.light_y, u.light_z);
    let tl: i32 = intersect_sphere(ro, rd, lc, LIGHT_R);
    if (tl < hit.t) {
      hit.t = tl;
      hit.mat = 4u;
      hit.pos = v_add(ro, v_scale(rd, tl));
      hit.norm = v_norm(v_sub(hit.pos, lc));
    }
  }

  // Ground Plane / Spiraling Ocean: y = -ONE (-2584)
  if (rd.y < -13) {
    let tp: i32 = ((-ONE - ro.y) * ONE) / rd.y;
    if (tp > 34 && tp < hit.t) {
      hit.t = tp;
      hit.mat = 3u;
      hit.pos = v_add(ro, v_scale(rd, tp));
      if (u.enable_waves == 1u) {
        let os: OceanSample = sample_ocean(hit.pos.x, hit.pos.z);
        hit.norm = os.norm;
      } else {
        hit.norm = Vec3i(0, ONE, 0);
      }
    }
  }

  return hit;
}

fn is_in_shadow(p: Vec3i, l_dir: Vec3i, l_dist: i32) -> bool {
  let t1: i32 = intersect_sphere(p, l_dir, Vec3i(0, 0, 0), ONE);
  if (t1 < l_dist) { return true; }
  let t2: i32 = intersect_sphere(p, l_dir, Vec3i(u.sat_x, u.sat_y, u.sat_z), SAT_R);
  if (t2 < l_dist) { return true; }
  return false;
}

fn sky_color(rd: Vec3i) -> Vec3i {
  let t: i32 = clamp((rd.y + ONE) / 2, 0, ONE);
  let r: i32 = 10 + (t * 20) / ONE;
  let g: i32 = 15 + (t * 34) / ONE;
  let b: i32 = 28 + (t * 64) / ONE;
  return Vec3i(r, g, b);
}

fn shade_hit(hit: Hit, rd: Vec3i) -> Vec3i {
  if (hit.mat == 0u) {
    return sky_color(rd);
  }

  // 3D Fresnel-shaded incandescent light orb (white-gold core -> amber limb)
  if (hit.mat == 4u) {
    let ndv: i32 = clamp(-v_dot(hit.norm, rd), 0, ONE);
    let core: i32 = golden_spec(ndv, 2u);
    let r: i32 = 240 + (core * 15) / ONE;
    let g: i32 = 150 + (core * 102) / ONE;
    let b: i32 = 42 + (core * 198) / ONE;
    return Vec3i(clamp(r, 0, 255), clamp(g, 0, 255), clamp(b, 0, 255));
  }

  // Base albedo in 0..255 integer RGB
  var albedo: Vec3i = Vec3i(220, 220, 220);
  if (hit.mat == 1u) {
    albedo = Vec3i(242, 198, 78); // Golden sphere
  } else if (hit.mat == 2u) {
    albedo = Vec3i(88, 166, 255); // Sapphire moon
  } else if (u.enable_waves == 1u) {
    let os: OceanSample = sample_ocean(hit.pos.x, hit.pos.z);
    let c: i32 = os.crest;

    // Pure-integer Snell-like refraction downward through the wave normal onto sunken checkerboard seabed
    let refr_d: Vec3i = v_norm(v_sub(rd, v_scale(hit.norm, 680)));
    let water_depth: i32 = 1150; // ~0.44 * ONE below water surface
    let t_bed: i32 = (water_depth * ONE) / max(180, -refr_d.y);
    let bed_x: i32 = hit.pos.x + mul_fp(refr_d.x, t_bed);
    let bed_z: i32 = hit.pos.z + mul_fp(refr_d.z, t_bed);

    let gx: i32 = select(bed_x / ONE, (bed_x - ONE + 1) / ONE, bed_x < 0);
    let gz: i32 = select(bed_z / ONE, (bed_z - ONE + 1) / ONE, bed_z < 0);
    let chk: i32 = (gx + gz) & 1;
    var bed_r: i32 = select(152, 42, chk == 0);
    var bed_g: i32 = select(166, 54, chk == 0);
    var bed_b: i32 = select(182, 70, chk == 0);

    // Subtle caustic brightening under wave crests on the submerged checkerboard
    let caust: i32 = max(0, c - 1350) / 24;
    bed_r = clamp(bed_r + caust, 0, 255);
    bed_g = clamp(bed_g + caust + caust / 3, 0, 255);
    bed_b = clamp(bed_b + caust + caust / 2, 0, 255);

    // Teal water tint + depth-based translucency (clearer looking straight down, deeper at grazing angles)
    let wr: i32 = 14 + (c * 28) / ONE;
    let wg: i32 = 54 + (c * 88) / ONE;
    let wb: i32 = 88 + (c * 92) / ONE;
    let clarity: i32 = clamp(ONE - t_bed / 4, 520, 1820);
    let inv_cl: i32 = ONE - clarity;
    var ar: i32 = (bed_r * clarity + wr * inv_cl) / ONE;
    var ag: i32 = (bed_g * clarity + wg * inv_cl) / ONE;
    var ab: i32 = (bed_b * clarity + wb * inv_cl) / ONE;

    // White sea-foam highlights on spiral crests and shoreline ring
    if (c > 2020) {
      let fm: i32 = ((c - 2020) * ONE) / (ONE - 2020);
      ar = ar + ((236 - ar) * fm) / ONE;
      ag = ag + ((246 - ag) * fm) / ONE;
      ab = ab + ((252 - ab) * fm) / ONE;
    }
    albedo = Vec3i(ar, ag, ab);
  } else {
    let gx: i32 = select(hit.pos.x / ONE, (hit.pos.x - ONE + 1) / ONE, hit.pos.x < 0);
    let gz: i32 = select(hit.pos.z / ONE, (hit.pos.z - ONE + 1) / ONE, hit.pos.z < 0);
    let chk: i32 = (gx + gz) & 1;
    if (chk == 0) {
      albedo = Vec3i(38, 46, 60);
    } else {
      albedo = Vec3i(136, 148, 168);
    }
  }

  let l_vec: Vec3i = v_sub(Vec3i(u.light_x, u.light_y, u.light_z), hit.pos);
  let l_dist: i32 = v_len(l_vec);
  let l_dir: Vec3i = v_norm(l_vec);

  let bias: i32 = 55; // F_10 = 55 normal bias
  let shadow_pos: Vec3i = v_add(hit.pos, Vec3i((hit.norm.x * bias) / ONE, (hit.norm.y * bias) / ONE, (hit.norm.z * bias) / ONE));
  let shadowed: bool = is_in_shadow(shadow_pos, l_dir, max(0, l_dist - LIGHT_R));

  var diff: i32 = 0;
  var spec: i32 = 0;
  if (!shadowed) {
    diff = max(0, v_dot(hit.norm, l_dir));
    let h_vec: Vec3i = v_norm(v_sub(l_dir, rd));
    let ndh: i32 = max(0, v_dot(hit.norm, h_vec));
    spec = golden_spec(ndh, u.spec_power);

    // Golden gLog distance attenuation
    let q_d: u32 = glog_q(u32(max(ONE, l_dist)));
    let drop: u32 = select(0u, (q_d - GLOG_ONE) / 2u, q_d > GLOG_ONE);
    let atten: i32 = i32(gexp_q(select(0u, GLOG_ONE - drop, drop < GLOG_ONE)));
    diff = (diff * atten) / ONE;
    spec = (spec * atten) / ONE;
  }

  // Warm orange underglow cast onto the moon itself when flames are enabled
  var fire_r: i32 = 0;
  var fire_g: i32 = 0;
  var fire_b: i32 = 0;
  if (u.enable_fire == 1u && hit.mat == 2u) {
    let under: i32 = clamp(-hit.norm.y + 700, 0, ONE);
    fire_r = (under * 135) / ONE;
    fire_g = (under * 52) / ONE;
    fire_b = (under * 10) / ONE;
  }

  let hemi: i32 = 420 + ((hit.norm.y + ONE) * 120) / (2 * ONE);
  let total_l: i32 = hemi + (diff * 2400) / ONE;
  let r: i32 = (albedo.x * total_l) / ONE + (spec * 255) / ONE + fire_r;
  let g: i32 = (albedo.y * total_l) / ONE + (spec * 245) / ONE + fire_g;
  let b: i32 = (albedo.z * total_l) / ONE + (spec * 220) / ONE + fire_b;
  return Vec3i(clamp(r, 0, 255), clamp(g, 0, 255), clamp(b, 0, 255));
}

// Pure-integer volumetric flames wafting behind the moon along its orbital slipstream
fn composite_moon_fire(ro: Vec3i, rd: Vec3i, max_t: i32, base_col: Vec3i, jitter: i32) -> Vec3i {
  // Moon orbits clockwise in (x, z), so trailing slipstream direction is (-sat_z, 0, +sat_x).
  let trail_dir: Vec3i = v_norm(Vec3i(-u.sat_z, 0, u.sat_x));
  let side_dir: Vec3i = Vec3i(-trail_dir.z, 0, trail_dir.x);

  // Tight bounding sphere around the moon base and wafting flame tongues
  let plume_c: Vec3i = Vec3i(
    u.sat_x + (trail_dir.x * 360) / ONE,
    u.sat_y + 220,
    u.sat_z + (trail_dir.z * 360) / ONE
  );
  let plume_r: i32 = 1650;
  let oc: Vec3i = v_sub(ro, plume_c);
  let b: i32 = v_dot(oc, rd);
  if (b > plume_r) { return base_col; }

  let closest: Vec3i = v_sub(oc, v_scale(rd, b));
  if (abs(closest.x) > plume_r || abs(closest.y) > plume_r || abs(closest.z) > plume_r) {
    return base_col;
  }
  let d2: i32 = closest.x * closest.x + closest.y * closest.y + closest.z * closest.z;
  let disc: i32 = plume_r * plume_r - d2;
  if (disc <= 0) { return base_col; }

  let sq: i32 = i32(isqrt_u32(u32(disc)));
  let t_enter: i32 = max(64, -b - sq);
  let t_exit: i32 = min(max_t, -b + sq);
  if (t_enter >= t_exit) { return base_col; }

  let steps: i32 = 14;
  let dt: i32 = max(32, (t_exit - t_enter) / steps);
  let t_anim: i32 = u.time_ticks;

  var acc_r: i32 = 0;
  var acc_g: i32 = 0;
  var acc_b: i32 = 0;
  var trans: i32 = 256; // 256 = fully transparent

  for (var i: i32 = 0; i < 14; i = i + 1) {
    if (trans < 8) { break; }
    let t_cur: i32 = t_enter + i * dt + ((dt * jitter) >> 4);
    if (t_cur >= t_exit) { break; }
    let p: Vec3i = v_add(ro, v_scale(rd, t_cur));
    let rel: Vec3i = Vec3i(p.x - u.sat_x, p.y - u.sat_y, p.z - u.sat_z);

    let along: i32 = v_dot(rel, trail_dir);
    let cross: i32 = v_dot(rel, side_dir);
    let h: i32 = rel.y + SAT_R;
    if (h < -260 || h >= 1150 || along < -780 || along > 1700) { continue; }

    // Flames licking under/around the base of the moon and wafting backward into the slipstream
    let waft_center: i32 = max(0, (h + 100) * 5) / 9;
    let da: i32 = along - waft_center;
    let rad: i32 = i32(isqrt_u32(u32(da * da + cross * cross)));
    let n: i32 = fbm3_i(
      (along - t_anim * 16) / 4,
      (rel.y - t_anim * 34) / 4,
      cross / 4 + t_anim * 3
    );
    let max_r: i32 = select(900 - ((h - 200) * 520) / 950, 720 + ((h + 260) * 180) / 460, h < 200);
    let r_eff: i32 = rad - ((n - 128) * 3);
    if (r_eff < max_r) {
      let radial_fall: i32 = ((max_r - max(0, r_eff)) * 256) / max(1, max_r);
      let h_fall: i32 = select(((1150 - h) * 256) / 950, ((h + 260) * 256) / 460, h < 200);
      let temp: i32 = clamp((radial_fall * h_fall) / 256 + (n - 108), 0, 255);
      if (temp > 34) {
        let alpha: i32 = clamp((temp * 72) >> 8, 0, 115);
        let fr: i32 = clamp(temp * 2 + 45, 0, 255);
        let fg: i32 = clamp((temp - 55) * 2, 0, 245);
        let fb: i32 = clamp((temp - 155) * 3, 0, 210);
        let w: i32 = (trans * alpha) >> 8;
        acc_r = acc_r + ((fr * w) >> 8);
        acc_g = acc_g + ((fg * w) >> 8);
        acc_b = acc_b + ((fb * w) >> 8);
        trans = trans - ((trans * alpha) >> 9);
      }
    }
  }

  return Vec3i(
    clamp(acc_r + ((base_col.x * trans) >> 8), 0, 255),
    clamp(acc_g + ((base_col.y * trans) >> 8), 0, 255),
    clamp(acc_b + ((base_col.z * trans) >> 8), 0, 255)
  );
}

// Pure-integer volumetric rolling fog: general noise floor + thick billowing wisps
fn composite_rolling_fog(ro: Vec3i, rd: Vec3i, max_t: i32, base_col: Vec3i, jitter: i32) -> Vec3i {
  let fog_top: i32 = 3400; // ~1.3 * ONE
  let t_cap: i32 = min(max_t, 28000);
  var t_start: i32 = 256;
  var t_end: i32 = t_cap;

  // Clip ray segment to the fog slab y <= fog_top
  if (ro.y > fog_top) {
    if (rd.y >= -8) { return base_col; }
    t_start = max(t_start, ((fog_top - ro.y) * ONE) / rd.y);
  } else if (rd.y > 8) {
    t_end = min(t_end, ((fog_top - ro.y) * ONE) / rd.y);
  }
  if (t_start >= t_end) { return base_col; }

  let steps: i32 = 12;
  let dt: i32 = max(128, (t_end - t_start) / steps);
  let t_anim: i32 = u.time_ticks;

  var acc_r: i32 = 0;
  var acc_g: i32 = 0;
  var acc_b: i32 = 0;
  var trans: i32 = 256;

  for (var i: i32 = 0; i < 12; i = i + 1) {
    if (trans < 12) { break; }
    let t_cur: i32 = t_start + i * dt + ((dt * jitter) >> 4);
    if (t_cur >= t_end) { break; }
    let p: Vec3i = v_add(ro, v_scale(rd, t_cur));
    if (p.y < -ONE - 64 || p.y > fog_top) { continue; }

    // Vertical profile: denser near floor (-ONE), tapering smoothly to fog_top
    let h_frac: i32 = clamp(((fog_top - p.y) * 256) / (fog_top + ONE), 0, 256);
    let h_sq: i32 = (h_frac * h_frac) >> 8;

    // Rolling wisps: two cross-drifting 3D integer FBM layers
    let n1: i32 = fbm3_i(p.x / 10 - t_anim * 5, p.y / 8, p.z / 10 + t_anim * 3);
    let n2: i32 = noise3_i(p.x / 6 + t_anim * 4 + 512, p.y / 6, p.z / 6 - t_anim * 4);
    let wisp_raw: i32 = max(0, (n1 * 2 + n2) / 3 - 108);
    let wisp: i32 = (wisp_raw * wisp_raw) >> 7; // Carves distinct thick wisps

    // General mist noise floor + thick rolling wisps
    let floor_mist: i32 = (h_sq * (18 + n1 / 8)) >> 8;
    let wisp_dens: i32 = (h_frac * wisp) >> 8;
    let alpha: i32 = clamp(((floor_mist + wisp_dens) * dt) / 2600, 0, 88);
    if (alpha < 2) { continue; }

    // Warm golden in-scattering from the orbiting 3D light orb
    let lx: i32 = (u.light_x - p.x) >> 3;
    let ly: i32 = (u.light_y - p.y) >> 3;
    let lz: i32 = (u.light_z - p.z) >> 3;
    let ld2: i32 = max(1, lx * lx + ly * ly + lz * lz);
    let glow: i32 = clamp(900000 / ld2, 0, 110);

    let fr: i32 = clamp(124 + glow, 0, 255);
    let fg: i32 = clamp(142 + (glow * 3) / 4, 0, 255);
    let fb: i32 = clamp(170 + glow / 3, 0, 255);

    let w: i32 = (trans * alpha) >> 8;
    acc_r = acc_r + ((fr * w) >> 8);
    acc_g = acc_g + ((fg * w) >> 8);
    acc_b = acc_b + ((fb * w) >> 8);
    trans = trans - w;
  }

  return Vec3i(
    clamp(acc_r + ((base_col.x * trans) >> 8), 0, 255),
    clamp(acc_g + ((base_col.y * trans) >> 8), 0, 255),
    clamp(acc_b + ((base_col.z * trans) >> 8), 0, 255)
  );
}

fn eval_ray(ro: Vec3i, rd: Vec3i, jitter: i32) -> Vec3i {
  let hit: Hit = trace_scene(ro, rd, true);
  var color: Vec3i = Vec3i(0, 0, 0);

  if (u.view_mode == 1u) {
    if (hit.mat == 0u) {
      color = Vec3i(8, 12, 20);
    } else {
      let q: u32 = glog_q(u32(hit.t));
      let band: i32 = i32((q / GLOG_SUB) & 31u);
      let sub: i32 = i32(((q - u32(band) * GLOG_SUB) * 64u) / GLOG_SUB);
      color = Vec3i(
        clamp(255 - band * 8 - sub, 0, 255),
        clamp(40 + ((band * 29 + sub * 2) % 190), 0, 255),
        clamp(80 + band * 6 + sub, 0, 255)
      );
    }
    return color;
  }

  if (u.view_mode == 2u) {
    if (hit.mat == 0u) {
      return Vec3i(10, 14, 22);
    }
    return Vec3i(
      ((hit.norm.x + ONE) * 127) / ONE,
      ((hit.norm.y + ONE) * 127) / ONE,
      ((hit.norm.z + ONE) * 127) / ONE
    );
  }

  color = shade_hit(hit, rd);

  // 1-bounce mirror reflection ray (pure integer)
  if (u.enable_refl == 1u && (hit.mat == 1u || hit.mat == 2u || hit.mat == 3u)) {
    let nd: i32 = v_dot(rd, hit.norm);
    let refl_d: Vec3i = v_norm(v_sub(rd, v_scale(hit.norm, 2 * nd)));
    let refl_o: Vec3i = v_add(hit.pos, Vec3i((hit.norm.x * 55) / ONE, (hit.norm.y * 55) / ONE, (hit.norm.z * 55) / ONE));
    let rhit: Hit = trace_scene(refl_o, refl_d, true);
    let rcol: Vec3i = shade_hit(rhit, refl_d);
    var kr: i32 = select(377, 987, hit.mat != 3u); // F_16/F_18 for spheres, F_14/F_18 for floor
    if (hit.mat == 3u && u.enable_waves == 1u) {
      // Fresnel ocean reflectivity: stronger reflections at grazing wave angles
      let ndv_o: i32 = clamp(-nd, 0, ONE);
      kr = clamp(420 + ((ONE - ndv_o) * 1250) / ONE, 420, 1750);
    }
    let inv_kr: i32 = ONE - kr;
    color = Vec3i(
      (color.x * inv_kr + rcol.x * kr) / ONE,
      (color.y * inv_kr + rcol.y * kr) / ONE,
      (color.z * inv_kr + rcol.z * kr) / ONE
    );
  }

  // Soft 3D volumetric atmospheric corona around the light orb
  if (hit.mat != 4u) {
    let lt_vec: Vec3i = v_sub(Vec3i(u.light_x, u.light_y, u.light_z), ro);
    let lt_proj: i32 = v_dot(lt_vec, rd);
    if (lt_proj > 0 && lt_proj < hit.t) {
      let closest: Vec3i = v_sub(lt_vec, v_scale(rd, lt_proj));
      let d_perp: i32 = v_len(closest);
      if (d_perp < ONE) {
        let falloff: i32 = ((ONE - d_perp) * (ONE - d_perp)) / ONE;
        let glow: i32 = (falloff * falloff) / ONE;
        color = Vec3i(
          clamp(color.x + (glow * 255) / ONE, 0, 255),
          clamp(color.y + (glow * 200) / ONE, 0, 255),
          clamp(color.z + (glow * 110) / ONE, 0, 255)
        );
      }
    }
  }

  // Volumetric flames + rising smoke around the orbiting moon
  if (u.enable_fire == 1u) {
    color = composite_moon_fire(ro, rd, hit.t, color, jitter);
  }

  // Volumetric rolling fog + thick wisps
  if (u.enable_fog == 1u) {
    color = composite_rolling_fog(ro, rd, hit.t, color, jitter);
  }

  return color;
}

fn make_ray(px_q4: i32, py_q4: i32, w_i: i32, h_i: i32) -> Vec3i {
  let px: i32 = ((px_q4 - w_i * 2) * ONE) / (h_i * 2);
  let py: i32 = ((h_i * 2 - py_q4) * ONE) / (h_i * 2);
  let pz: i32 = -4181; // -F_19 focal length (~1.618 * F_18 = Golden FOV)

  let ry: i32 = (py * u.cam_pitch_cos - pz * u.cam_pitch_sin) / ONE;
  let rz1: i32 = (py * u.cam_pitch_sin + pz * u.cam_pitch_cos) / ONE;
  let rx: i32 = (px * u.cam_yaw_cos + rz1 * u.cam_yaw_sin) / ONE;
  let rz: i32 = (-px * u.cam_yaw_sin + rz1 * u.cam_yaw_cos) / ONE;
  return v_norm(Vec3i(rx, ry, rz));
}

fn pack_rgba8(c: Vec3i) -> u32 {
  let r: u32 = u32(clamp(c.x, 0, 255));
  let g: u32 = u32(clamp(c.y, 0, 255));
  let b: u32 = u32(clamp(c.z, 0, 255));
  return r | (g << 8u) | (b << 16u) | (255u << 24u);
}

@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
  if (gid.x >= u.width || gid.y >= u.height) { return; }

  let w_i: i32 = i32(u.width);
  let h_i: i32 = i32(u.height);
  let ro: Vec3i = Vec3i(u.cam_x, u.cam_y, u.cam_z);
  let gx4: i32 = i32(gid.x) * 4;
  let gy4: i32 = i32(gid.y) * 4;
  let jitter: i32 = i32(((gid.x * 73u) ^ (gid.y * 151u)) & 15u);

  var final_c: Vec3i = Vec3i(0, 0, 0);
  if (u.ssaa_2x2 == 1u) {
    let c0: Vec3i = eval_ray(ro, make_ray(gx4 + 1, gy4 + 1, w_i, h_i), jitter);
    let c1: Vec3i = eval_ray(ro, make_ray(gx4 + 3, gy4 + 1, w_i, h_i), (jitter + 5) & 15);
    let c2: Vec3i = eval_ray(ro, make_ray(gx4 + 1, gy4 + 3, w_i, h_i), (jitter + 10) & 15);
    let c3: Vec3i = eval_ray(ro, make_ray(gx4 + 3, gy4 + 3, w_i, h_i), (jitter + 13) & 15);
    final_c = Vec3i(
      (c0.x + c1.x + c2.x + c3.x) >> 2,
      (c0.y + c1.y + c2.y + c3.y) >> 2,
      (c0.z + c1.z + c2.z + c3.z) >> 2
    );
  } else {
    final_c = eval_ray(ro, make_ray(gx4 + 2, gy4 + 2, w_i, h_i), jitter);
  }

  let idx: u32 = gid.y * u.width + gid.x;
  framebuffer[idx] = pack_rgba8(final_c);
}
`;

export const FULLSCREEN_BLIT_WGSL = /* wgsl */ `
struct BlitUniforms {
  width: u32,
  height: u32,
};

@group(0) @binding(0) var<uniform> bu: BlitUniforms;
@group(0) @binding(1) var<storage, read> framebuffer: array<u32>;

struct VSOut {
  @builtin(position) pos: vec4<f32>,
  @location(0) uv: vec2<f32>,
};

@vertex
fn vs_main(@builtin(vertex_index) vid: u32) -> VSOut {
  var positions = array<vec2<f32>, 3>(
    vec2<f32>(-1.0, -3.0),
    vec2<f32>(-1.0,  1.0),
    vec2<f32>( 3.0,  1.0)
  );
  var out: VSOut;
  let p = positions[vid];
  out.pos = vec4<f32>(p, 0.0, 1.0);
  out.uv = vec2<f32>((p.x + 1.0) * 0.5, (1.0 - p.y) * 0.5);
  return out;
}

@fragment
fn fs_main(in: VSOut) -> @location(0) vec4<f32> {
  let x = min(bu.width - 1u, u32(in.uv.x * f32(bu.width)));
  let y = min(bu.height - 1u, u32(in.uv.y * f32(bu.height)));
  let packed = framebuffer[y * bu.width + x];
  let r = f32(packed & 255u) / 255.0;
  let g = f32((packed >> 8u) & 255u) / 255.0;
  let b = f32((packed >> 16u) & 255u) / 255.0;
  return vec4<f32>(r, g, b, 1.0);
}
`;
