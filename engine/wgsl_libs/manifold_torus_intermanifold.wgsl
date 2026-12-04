// Manifold-Torus General Inter-Manifold & Diaphanous Raytracer (Dawn WebGPU Compute)
// Zero-primitive 40-channel Gloat-backed stereographic S^3 -> R^3 engine with
// Hurwitz H4 SO(4) rotor, C^infinity 8-Aspect partition of unity, 6 waveform families,
// 3-step safeguarded Halley root solver, exact analytical 3x3 pullback Jacobian normals,
// Theorem 1.1 projective NaR guard, Theorem 1.2 C^1 beta_invert collar horizon,
// and Proposition 1.3 UProb8 Beer-Lambert positive-manifold membrane compositing.

const PI: f32 = 3.1415926535897932;
const TWO_PI: f32 = 6.2831853071795865;
const TWO_OVER_PI: f32 = 0.6366197723675814;
const PHI: f32 = 1.6180339887498949;
const INV_PHI: f32 = 0.6180339887498949;
const INV_PHI2: f32 = 0.3819660112501051;
const CLIFFORD_A_PHI: f32 = 0.8506508083520399;
const CLIFFORD_B_PHI: f32 = 0.5257311121191336;
const SUBDUCTION_RATIO: f32 = 0.6180340557275542;
const SUBDUCTION_CAP: f32 = 0.5562306501547987;
const ASPECT_HALF_EPS2: f32 = 0.02;
const ASPECT_INV_NORM2: f32 = 0.4807692307692308;
const INTER_MANIFOLD_EPS: f32 = 0.008;
const LUCAS_W0: f32 = 0.017241379310344827;
const LUCAS_W1: f32 = 0.05172413793103448;
const LUCAS_W2: f32 = 0.1206896551724138;
const LUCAS_W3: f32 = 0.8103448275862069;
const MAX_INSTANCES: u32 = 256u;
const MAX_SHELLS: u32 = 5u;
const MAX_HITS: u32 = 8u;

struct SceneUniforms {
    camPosAndFov: vec4<f32>,
    camRightAndAspect: vec4<f32>,
    camUpAndTime: vec4<f32>,
    camFwdAndSeamZ: vec4<f32>,
    resAndFlags: vec4<u32>,
};

struct InstanceTransform {
    posAndScale: vec4<f32>,
    boundsAndMeta: vec4<f32>,
};

@group(0) @binding(0) var<uniform> scene: SceneUniforms;
@group(0) @binding(1) var<storage, read> transforms: array<InstanceTransform>;
@group(0) @binding(2) var<storage, read> channelsVec4: array<vec4<f32>>;
@group(0) @binding(3) var<storage, read_write> outPixels: array<u32>;

struct ShellState {
    val: f32,
    grad: vec3<f32>,
};

struct HitInterval {
    instIdx: u32,
    chIdx: u32,
    tEnter: f32,
    tExit: f32,
};

struct RotorRows {
    r0: vec4<f32>,
    r1: vec4<f32>,
    r2: vec4<f32>,
    r3: vec4<f32>,
};

fn safe_sqrt(x: f32) -> f32 {
    return sqrt(max(x, 0.0));
}

fn safe_atan2(y: f32, x: f32) -> f32 {
    let tiny = abs(x) < 1e-7 && abs(y) < 1e-7;
    let sx = select(x, 1e-7, tiny);
    return atan2(y, sx);
}

fn safe_tanh(x: f32) -> f32 {
    return tanh(clamp(x, -12.0, 12.0));
}

fn safe_asin(x: f32) -> f32 {
    return asin(clamp(x, -0.99995, 0.99995));
}

fn uprob8_quantize(t: f32) -> f32 {
    return round(clamp(t, 0.0, 1.0) * 255.0) / 255.0;
}

fn collar_band_val(u: f32) -> f32 {
    let cu = max(u, 1e-6);
    if (cu <= 1.0) {
        return pow(cu, INV_PHI2);
    }
    return PHI - INV_PHI * pow(cu, -INV_PHI);
}

fn build_hurwitz_rows(alpha4: f32, gamma4: f32) -> RotorRows {
    let ca = cos(alpha4);
    let sa = sin(alpha4);
    let cg = cos(gamma4);
    let sg = sin(gamma4);
    var rows: RotorRows;
    rows.r0 = vec4<f32>( ca * cg, -sa * sg, -ca * sg,  sa * cg);
    rows.r1 = vec4<f32>(-sa * sg,  ca * cg, -sa * cg,  ca * sg);
    rows.r2 = vec4<f32>( ca * sg,  sa * cg,  ca * cg,  sa * sg);
    rows.r3 = vec4<f32>(-sa * cg, -ca * sg,  sa * sg,  ca * cg);
    return rows;
}

fn apply_hurwitz_fwd(rows: RotorRows, q: vec4<f32>) -> vec4<f32> {
    return vec4<f32>(
        dot(rows.r0, q),
        dot(rows.r1, q),
        dot(rows.r2, q),
        dot(rows.r3, q)
    );
}

fn apply_hurwitz_trn(rows: RotorRows, g: vec4<f32>) -> vec4<f32> {
    return rows.r0 * g.x + rows.r1 * g.y + rows.r2 * g.z + rows.r3 * g.w;
}

fn get_shell_count(chBase: u32) -> u32 {
    let rawCount = channelsVec4[chBase].w;
    let rounded = i32(round(rawCount));
    return u32(clamp(rounded, 1, 5));
}

const HALF_PI: f32 = 1.5707963267948966;
const PSI_REG_EPS2: f32 = 0.0625;

fn get_shell_base_b(chBase: u32, shellIdx: u32, shellCount: u32) -> f32 {
    let rawB = channelsVec4[chBase].x;
    let baseB = select(CLIFFORD_B_PHI, rawB, rawB > 0.05);
    let spacing = channelsVec4[chBase + 1u].x;
    let centered = f32(shellIdx) - 0.5 * f32(shellCount - 1u);
    return clamp(baseB + centered * spacing, 0.12, 1.12);
}

fn get_torus_eta(c8z: f32) -> f32 {
    let v = select(HALF_PI, c8z, c8z > 0.0);
    return clamp(v, 0.16, HALF_PI);
}

fn eval_shell_val(p: vec3<f32>, chBase: u32, shellIdx: u32, shellCount: u32) -> f32 {
    let c0 = channelsVec4[chBase + 0u];
    let c1 = channelsVec4[chBase + 1u];
    let c2 = channelsVec4[chBase + 2u];
    let c3 = channelsVec4[chBase + 3u];
    let c4 = channelsVec4[chBase + 4u];
    let c5 = channelsVec4[chBase + 5u];
    let c6 = channelsVec4[chBase + 6u];
    let c7 = channelsVec4[chBase + 7u];
    let c8 = channelsVec4[chBase + 8u];

    let r2_3d = dot(p, p);
    let invLam = 0.5 * (1.0 + r2_3d);
    let lam = 1.0 / invLam;
    let q = vec4<f32>(lam * p, 1.0 - lam);

    let rows = build_hurwitz_rows(c0.y, c0.z);
    let qp = apply_hurwitz_fwd(rows, q);

    let r1Sq = qp.x * qp.x + qp.z * qp.z + 1e-12;
    let r1 = safe_sqrt(r1Sq);
    let r2Sq = qp.y * qp.y + qp.w * qp.w + 1e-12;
    let v1 = r1Sq / (r1Sq + PSI_REG_EPS2);
    let v2 = r2Sq / (r2Sq + PSI_REG_EPS2);
    let vReg = v1 * v2;
    let eta = get_torus_eta(c8.z);
    let dr1 = r1 - sin(eta);
    let dqw = qp.w + cos(eta);
    let r2 = safe_sqrt(dr1 * dr1 + qp.y * qp.y + dqw * dqw + 1e-8);
    let theta = safe_atan2(qp.z, qp.x);
    let psi = safe_atan2(qp.y, -qp.w);

    let hx = safe_sqrt(qp.x * qp.x + ASPECT_HALF_EPS2);
    let hy = safe_sqrt(qp.y * qp.y + ASPECT_HALF_EPS2);
    let hz = safe_sqrt(qp.z * qp.z + ASPECT_HALF_EPS2);
    let hw = safe_sqrt(qp.w * qp.w + ASPECT_HALF_EPS2);

    let w0 = 0.5 * (hx + qp.x) * (hx + qp.x) * ASPECT_INV_NORM2;
    let w1 = 0.5 * (hx - qp.x) * (hx - qp.x) * ASPECT_INV_NORM2;
    let w2 = 0.5 * (hy + qp.y) * (hy + qp.y) * ASPECT_INV_NORM2;
    let w3 = 0.5 * (hy - qp.y) * (hy - qp.y) * ASPECT_INV_NORM2;
    let w4 = 0.5 * (hz + qp.z) * (hz + qp.z) * ASPECT_INV_NORM2;
    let w5 = 0.5 * (hz - qp.z) * (hz - qp.z) * ASPECT_INV_NORM2;
    let w6 = 0.5 * (hw + qp.w) * (hw + qp.w) * ASPECT_INV_NORM2;
    let w7 = 0.5 * (hw - qp.w) * (hw - qp.w) * ASPECT_INV_NORM2;

    var baseRaw: f32 =
        w0 * c2.x + w1 * c2.y + w2 * c2.z + w3 * c2.w +
        w4 * c3.x + w5 * c3.y + w6 * c3.z + w7 * c3.w;
    let fhCos = c8.w * 0.08 * cos(2.0 * theta - psi);
    var oscRaw: f32 = (w0 - w1 + w2 - w3 - w4 + w5 - w6 + w7) * fhCos;

    // Pisano folded triangle ramps
    if (c4.x != 0.0) { oscRaw = oscRaw + c4.x * TWO_OVER_PI * safe_asin(0.96 * sin(2.0 * theta + 1.0 * psi)); }
    if (c4.y != 0.0) { oscRaw = oscRaw + c4.y * TWO_OVER_PI * safe_asin(0.96 * sin(3.0 * theta + 2.0 * psi)); }
    if (c4.z != 0.0) { oscRaw = oscRaw + c4.z * TWO_OVER_PI * safe_asin(0.96 * sin(5.0 * theta + 3.0 * psi)); }
    if (c4.w != 0.0) { oscRaw = oscRaw + c4.w * TWO_OVER_PI * safe_asin(0.96 * sin(8.0 * theta + 5.0 * psi)); }

    // Chebyshev odd harmonics
    oscRaw = oscRaw + c5.x * cos(3.0 * theta) + c5.y * cos(5.0 * psi);

    // Lucas dyadic tower carrier
    if (c5.z != 0.0) {
        let lph = c5.w;
        oscRaw = oscRaw + c5.z * (
            LUCAS_W0 * cos(theta + lph) +
            LUCAS_W1 * cos(2.0 * theta - psi + lph) +
            LUCAS_W2 * cos(4.0 * theta + 2.0 * psi + lph) +
            LUCAS_W3 * cos(3.0 * theta - 2.0 * psi + lph)
        );
    }

    // Azimuthal pinch + Golden-Bell cusp shaver
    if (c6.x != 0.0) {
        let np = max(1.0, round(abs(c6.y)));
        let cp = cos(np * theta);
        baseRaw = baseRaw + 0.5 * c6.x * cp * v1;
        oscRaw = oscRaw + 0.5 * c6.x * cp * cos(psi);
    }
    if (c6.z != 0.0) {
        let sharp = max(0.25, abs(c6.w));
        oscRaw = oscRaw + c6.z * exp(-0.5 * sharp * (1.0 - cos(psi + theta)));
    }

    // 5-Moduli Cassini warbles
    if (c7.x != 0.0) { oscRaw = oscRaw + c7.x * sin(2.0 * psi + 1.0 * theta + 1.2674568); }
    if (c7.y != 0.0) { oscRaw = oscRaw + c7.y * sin(3.0 * psi + 2.0 * theta + 0.6741792); }
    if (c7.z != 0.0) { oscRaw = oscRaw + c7.z * sin(5.0 * psi + 3.0 * theta + 0.3505732); }
    if (c7.w != 0.0) { oscRaw = oscRaw + c7.w * sin(8.0 * psi + 5.0 * theta + 2.4000778); }
    if (c8.x != 0.0) { oscRaw = oscRaw + c8.x * sin(13.0 * psi + 8.0 * theta + TWO_PI); }

    // Inter-shell braid
    if (c1.z != 0.0) {
        let turns = round(c1.w);
        let bph = turns * theta - psi + (f32(shellIdx) * TWO_PI) / f32(shellCount);
        oscRaw = oscRaw + c1.z * sin(bph);
    }
    let raw = baseRaw + vReg * oscRaw;

    let gain = select(1.0, c8.y, c8.y != 0.0);
    let delta = SUBDUCTION_CAP * safe_tanh((gain * raw) / SUBDUCTION_CAP);
    let bK = get_shell_base_b(chBase, shellIdx, shellCount);
    return invLam * (r2 - (bK + delta));
}

fn eval_shell_field(p: vec3<f32>, chBase: u32, shellIdx: u32, shellCount: u32) -> ShellState {
    let c0 = channelsVec4[chBase + 0u];
    let c1 = channelsVec4[chBase + 1u];
    let c2 = channelsVec4[chBase + 2u];
    let c3 = channelsVec4[chBase + 3u];
    let c4 = channelsVec4[chBase + 4u];
    let c5 = channelsVec4[chBase + 5u];
    let c6 = channelsVec4[chBase + 6u];
    let c7 = channelsVec4[chBase + 7u];
    let c8 = channelsVec4[chBase + 8u];

    let r2_3d = dot(p, p);
    let invLam = 0.5 * (1.0 + r2_3d);
    let lam = 1.0 / invLam;
    let q = vec4<f32>(lam * p, 1.0 - lam);

    let rows = build_hurwitz_rows(c0.y, c0.z);
    let qp = apply_hurwitz_fwd(rows, q);

    let r1Sq = qp.x * qp.x + qp.z * qp.z + 1e-12;
    let r1 = safe_sqrt(r1Sq);
    let r2Sq = qp.y * qp.y + qp.w * qp.w + 1e-12;
    let eta = get_torus_eta(c8.z);
    let dr1 = r1 - sin(eta);
    let dqw = qp.w + cos(eta);
    let dT = safe_sqrt(dr1 * dr1 + qp.y * qp.y + dqw * dqw + 1e-8);
    let theta = safe_atan2(qp.z, qp.x);
    let psi = safe_atan2(qp.y, -qp.w);

    let hx = safe_sqrt(qp.x * qp.x + ASPECT_HALF_EPS2);
    let hy = safe_sqrt(qp.y * qp.y + ASPECT_HALF_EPS2);
    let hz = safe_sqrt(qp.z * qp.z + ASPECT_HALF_EPS2);
    let hw = safe_sqrt(qp.w * qp.w + ASPECT_HALF_EPS2);

    let w0 = 0.5 * (hx + qp.x) * (hx + qp.x) * ASPECT_INV_NORM2;
    let w1 = 0.5 * (hx - qp.x) * (hx - qp.x) * ASPECT_INV_NORM2;
    let w2 = 0.5 * (hy + qp.y) * (hy + qp.y) * ASPECT_INV_NORM2;
    let w3 = 0.5 * (hy - qp.y) * (hy - qp.y) * ASPECT_INV_NORM2;
    let w4 = 0.5 * (hz + qp.z) * (hz + qp.z) * ASPECT_INV_NORM2;
    let w5 = 0.5 * (hz - qp.z) * (hz - qp.z) * ASPECT_INV_NORM2;
    let w6 = 0.5 * (hw + qp.w) * (hw + qp.w) * ASPECT_INV_NORM2;
    let w7 = 0.5 * (hw - qp.w) * (hw - qp.w) * ASPECT_INV_NORM2;

    let v1 = r1Sq / (r1Sq + PSI_REG_EPS2);
    let v2 = r2Sq / (r2Sq + PSI_REG_EPS2);
    let vReg = v1 * v2;
    let fhPhase = 2.0 * theta - psi;
    let fhCos = c8.w * 0.08 * cos(fhPhase);
    let fhSin = c8.w * 0.08 * sin(fhPhase);

    let k0 = c2.x + vReg * fhCos;
    let k1 = c2.y - vReg * fhCos;
    let k2 = c2.z + vReg * fhCos;
    let k3 = c2.w - vReg * fhCos;
    let k4 = c3.x - vReg * fhCos;
    let k5 = c3.y + vReg * fhCos;
    let k6 = c3.z - vReg * fhCos;
    let k7 = c3.w + vReg * fhCos;

    var baseRaw: f32 = w0 * c2.x + w1 * c2.y + w2 * c2.z + w3 * c2.w + w4 * c3.x + w5 * c3.y + w6 * c3.z + w7 * c3.w;
    var dBaseTheta: f32 = 0.0;
    var oscRaw: f32 = (w0 - w1 + w2 - w3 - w4 + w5 - w6 + w7) * fhCos;
    let fhWeightSum = (w0 - w1 + w2 - w3 - w4 + w5 - w6 + w7) * fhSin;
    var dOscTheta: f32 = -2.0 * fhWeightSum;
    var dOscPsi: f32 = fhWeightSum;

    if (c4.x != 0.0) {
        let ph = 2.0 * theta + 1.0 * psi;
        let s = 0.96 * sin(ph);
        let d = (c4.x * TWO_OVER_PI * 0.96 * cos(ph)) / safe_sqrt(max(1e-7, 1.0 - s * s));
        oscRaw = oscRaw + c4.x * TWO_OVER_PI * safe_asin(s);
        dOscTheta = dOscTheta + 2.0 * d;
        dOscPsi = dOscPsi + 1.0 * d;
    }
    if (c4.y != 0.0) {
        let ph = 3.0 * theta + 2.0 * psi;
        let s = 0.96 * sin(ph);
        let d = (c4.y * TWO_OVER_PI * 0.96 * cos(ph)) / safe_sqrt(max(1e-7, 1.0 - s * s));
        oscRaw = oscRaw + c4.y * TWO_OVER_PI * safe_asin(s);
        dOscTheta = dOscTheta + 3.0 * d;
        dOscPsi = dOscPsi + 2.0 * d;
    }
    if (c4.z != 0.0) {
        let ph = 5.0 * theta + 3.0 * psi;
        let s = 0.96 * sin(ph);
        let d = (c4.z * TWO_OVER_PI * 0.96 * cos(ph)) / safe_sqrt(max(1e-7, 1.0 - s * s));
        oscRaw = oscRaw + c4.z * TWO_OVER_PI * safe_asin(s);
        dOscTheta = dOscTheta + 5.0 * d;
        dOscPsi = dOscPsi + 3.0 * d;
    }
    if (c4.w != 0.0) {
        let ph = 8.0 * theta + 5.0 * psi;
        let s = 0.96 * sin(ph);
        let d = (c4.w * TWO_OVER_PI * 0.96 * cos(ph)) / safe_sqrt(max(1e-7, 1.0 - s * s));
        oscRaw = oscRaw + c4.w * TWO_OVER_PI * safe_asin(s);
        dOscTheta = dOscTheta + 8.0 * d;
        dOscPsi = dOscPsi + 5.0 * d;
    }

    if (c5.x != 0.0) {
        oscRaw = oscRaw + c5.x * cos(3.0 * theta);
        dOscTheta = dOscTheta - 3.0 * c5.x * sin(3.0 * theta);
    }
    if (c5.y != 0.0) {
        oscRaw = oscRaw + c5.y * cos(5.0 * psi);
        dOscPsi = dOscPsi - 5.0 * c5.y * sin(5.0 * psi);
    }

    if (c5.z != 0.0) {
        let lph = c5.w;
        let p0 = theta + lph;
        let p1 = 2.0 * theta - psi + lph;
        let p2 = 4.0 * theta + 2.0 * psi + lph;
        let p3 = 3.0 * theta - 2.0 * psi + lph;
        oscRaw = oscRaw + c5.z * (
            LUCAS_W0 * cos(p0) + LUCAS_W1 * cos(p1) +
            LUCAS_W2 * cos(p2) + LUCAS_W3 * cos(p3)
        );
        dOscTheta = dOscTheta + c5.z * (
            -LUCAS_W0 * sin(p0) - 2.0 * LUCAS_W1 * sin(p1) -
            4.0 * LUCAS_W2 * sin(p2) - 3.0 * LUCAS_W3 * sin(p3)
        );
        dOscPsi = dOscPsi + c5.z * (
            LUCAS_W1 * sin(p1) - 2.0 * LUCAS_W2 * sin(p2) + 2.0 * LUCAS_W3 * sin(p3)
        );
    }

    var pinchHalfCp: f32 = 0.0;
    if (c6.x != 0.0) {
        let np = max(1.0, round(abs(c6.y)));
        let cp = cos(np * theta);
        let sp = sin(np * theta);
        pinchHalfCp = 0.5 * c6.x * cp;
        baseRaw = baseRaw + pinchHalfCp * v1;
        dBaseTheta = dBaseTheta - 0.5 * c6.x * np * sp * v1;
        oscRaw = oscRaw + pinchHalfCp * cos(psi);
        dOscTheta = dOscTheta - 0.5 * c6.x * np * sp * cos(psi);
        dOscPsi = dOscPsi - pinchHalfCp * sin(psi);
    }

    if (c6.z != 0.0) {
        let sharp = max(0.25, abs(c6.w));
        let uSum = psi + theta;
        let bell = exp(-0.5 * sharp * (1.0 - cos(uSum)));
        oscRaw = oscRaw + c6.z * bell;
        let db = c6.z * bell * (-0.5 * sharp * sin(uSum));
        dOscTheta = dOscTheta + db;
        dOscPsi = dOscPsi + db;
    }

    if (c7.x != 0.0) {
        let ph = 2.0 * psi + 1.0 * theta + 1.2674568;
        let dc = c7.x * cos(ph);
        oscRaw = oscRaw + c7.x * sin(ph);
        dOscTheta = dOscTheta + 1.0 * dc;
        dOscPsi = dOscPsi + 2.0 * dc;
    }
    if (c7.y != 0.0) {
        let ph = 3.0 * psi + 2.0 * theta + 0.6741792;
        let dc = c7.y * cos(ph);
        oscRaw = oscRaw + c7.y * sin(ph);
        dOscTheta = dOscTheta + 2.0 * dc;
        dOscPsi = dOscPsi + 3.0 * dc;
    }
    if (c7.z != 0.0) {
        let ph = 5.0 * psi + 3.0 * theta + 0.3505732;
        let dc = c7.z * cos(ph);
        oscRaw = oscRaw + c7.z * sin(ph);
        dOscTheta = dOscTheta + 3.0 * dc;
        dOscPsi = dOscPsi + 5.0 * dc;
    }
    if (c7.w != 0.0) {
        let ph = 8.0 * psi + 5.0 * theta + 2.4000778;
        let dc = c7.w * cos(ph);
        oscRaw = oscRaw + c7.w * sin(ph);
        dOscTheta = dOscTheta + 5.0 * dc;
        dOscPsi = dOscPsi + 8.0 * dc;
    }
    if (c8.x != 0.0) {
        let ph = 13.0 * psi + 8.0 * theta + TWO_PI;
        let dc = c8.x * cos(ph);
        oscRaw = oscRaw + c8.x * sin(ph);
        dOscTheta = dOscTheta + 8.0 * dc;
        dOscPsi = dOscPsi + 13.0 * dc;
    }

    if (c1.z != 0.0) {
        let turns = round(c1.w);
        let bph = turns * theta - psi + (f32(shellIdx) * TWO_PI) / f32(shellCount);
        let db = c1.z * cos(bph);
        oscRaw = oscRaw + c1.z * sin(bph);
        dOscTheta = dOscTheta + turns * db;
        dOscPsi = dOscPsi - db;
    }

    let raw = baseRaw + vReg * oscRaw;
    let dTheta = dBaseTheta + vReg * dOscTheta;
    let dPsi = vReg * dOscPsi;
    let dv1 = PSI_REG_EPS2 / ((r1Sq + PSI_REG_EPS2) * (r1Sq + PSI_REG_EPS2));
    let dv2 = PSI_REG_EPS2 / ((r2Sq + PSI_REG_EPS2) * (r2Sq + PSI_REG_EPS2));

    let gain = select(1.0, c8.y, c8.y != 0.0);
    let tVal = safe_tanh((gain * raw) / SUBDUCTION_CAP);
    let delta = SUBDUCTION_CAP * tVal;
    let dScale = gain * (1.0 - tVal * tVal);

    let dDT = dScale * dTheta;
    let dDP = dScale * dPsi;
    let dDR1Sq = dScale * (pinchHalfCp + v2 * oscRaw) * dv1;
    let dDR2Sq = dScale * (v1 * oscRaw) * dv2;

    let dT_r1 = dr1 / (dT * r1);
    var gp = vec4<f32>(
        dT_r1 * qp.x - dDT * (-qp.z / r1Sq) - dDR1Sq * (2.0 * qp.x),
        qp.y / dT - dDP * (-qp.w / r2Sq) - dDR2Sq * (2.0 * qp.y),
        dT_r1 * qp.z - dDT * (qp.x / r1Sq) - dDR1Sq * (2.0 * qp.z),
        dqw / dT - dDP * (qp.y / r2Sq) - dDR2Sq * (2.0 * qp.w)
    );

    gp.x = gp.x - dScale * (k0 * (2.0 * w0 / hx) - k1 * (2.0 * w1 / hx));
    gp.y = gp.y - dScale * (k2 * (2.0 * w2 / hy) - k3 * (2.0 * w3 / hy));
    gp.z = gp.z - dScale * (k4 * (2.0 * w4 / hz) - k5 * (2.0 * w5 / hz));
    gp.w = gp.w - dScale * (k6 * (2.0 * w6 / hw) - k7 * (2.0 * w7 / hw));

    let gq = apply_hurwitz_trn(rows, gp);
    let lam2 = lam * lam;
    let corr = lam2 * (gq.w - dot(p, gq.xyz));
    let gradS = lam * gq.xyz + corr * p;

    let bK = get_shell_base_b(chBase, shellIdx, shellCount);
    let sVal = dT - (bK + delta);
    var outState: ShellState;
    outState.val = invLam * sVal;
    outState.grad = p * sVal + invLam * gradS;
    return outState;
}

fn eval_neg_val(p: vec3<f32>, chBase: u32, shellCount: u32) -> f32 {
    if (shellCount <= 1u) {
        return eval_shell_val(p, chBase, 0u, 1u);
    }
    let rawK = channelsVec4[chBase + 1u].y;
    let eps = clamp(select(INTER_MANIFOLD_EPS, rawK * 0.25, rawK > 0.0), 0.004, 0.04);
    let epsSq = eps * eps;

    let f0 = eval_shell_val(p, chBase, 0u, shellCount);
    let f1 = eval_shell_val(p, chBase, 1u, shellCount);
    let a0 = -f0;
    let d0 = a0 - f1;
    let p01 = 0.5 * (a0 + f1 + safe_sqrt(d0 * d0 + epsSq));
    if (shellCount < 4u) {
        return p01;
    }
    let f2 = eval_shell_val(p, chBase, 2u, shellCount);
    let f3 = eval_shell_val(p, chBase, 3u, shellCount);
    let a2 = -f2;
    let d2 = a2 - f3;
    let p23 = 0.5 * (a2 + f3 + safe_sqrt(d2 * d2 + epsSq));
    let dm = p01 - p23;
    return 0.5 * (p01 + p23 - safe_sqrt(dm * dm + epsSq));
}

fn eval_neg_field(p: vec3<f32>, chBase: u32, shellCount: u32) -> ShellState {
    if (shellCount <= 1u) {
        return eval_shell_field(p, chBase, 0u, 1u);
    }
    let rawK = channelsVec4[chBase + 1u].y;
    let eps = clamp(select(INTER_MANIFOLD_EPS, rawK * 0.25, rawK > 0.0), 0.004, 0.04);
    let epsSq = eps * eps;

    let s0 = eval_shell_field(p, chBase, 0u, shellCount);
    let s1 = eval_shell_field(p, chBase, 1u, shellCount);
    let a0 = -s0.val;
    let d0 = a0 - s1.val;
    let sq0 = max(safe_sqrt(d0 * d0 + epsSq), 1e-8);
    let p01Val = 0.5 * (a0 + s1.val + sq0);
    let wa0 = 0.5 * (1.0 + d0 / sq0);
    let wb0 = 1.0 - wa0;
    let p01Grad = (-wa0) * s0.grad + wb0 * s1.grad;

    var res: ShellState;
    if (shellCount < 4u) {
        res.val = p01Val;
        res.grad = p01Grad;
        return res;
    }
    let s2 = eval_shell_field(p, chBase, 2u, shellCount);
    let s3 = eval_shell_field(p, chBase, 3u, shellCount);
    let a2 = -s2.val;
    let d2 = a2 - s3.val;
    let sq2 = max(safe_sqrt(d2 * d2 + epsSq), 1e-8);
    let p23Val = 0.5 * (a2 + s3.val + sq2);
    let wa2 = 0.5 * (1.0 + d2 / sq2);
    let wb2 = 1.0 - wa2;
    let p23Grad = (-wa2) * s2.grad + wb2 * s3.grad;

    let dm = p01Val - p23Val;
    let sqm = max(safe_sqrt(dm * dm + epsSq), 1e-8);
    let wm0 = 0.5 * (1.0 - dm / sqm);
    let wm1 = 1.0 - wm0;
    res.val = 0.5 * (p01Val + p23Val - sqm);
    res.grad = wm0 * p01Grad + wm1 * p23Grad;
    return res;
}

fn solve_halley_shell(ro: vec3<f32>, rd: vec3<f32>, tLoIn: f32, tHiIn: f32, chBase: u32, shellIdx: u32, shellCount: u32) -> vec4<f32> {
    var lo = tLoIn;
    var hi = tHiIn;
    var t = 0.5 * (lo + hi);
    let fLo0 = eval_shell_val(ro + lo * rd, chBase, shellIdx, shellCount);
    var fLo = fLo0;

    for (var s: u32 = 0u; s < 3u; s = s + 1u) {
        let st = eval_shell_field(ro + t * rd, chBase, shellIdx, shellCount);
        let fp = dot(st.grad, rd);
        let h: f32 = 1e-3;
        let fpP = dot(eval_shell_field(ro + (t + h) * rd, chBase, shellIdx, shellCount).grad, rd);
        let fpM = dot(eval_shell_field(ro + (t - h) * rd, chBase, shellIdx, shellCount).grad, rd);
        let fpp = (fpP - fpM) / (2.0 * h);
        let denom = 2.0 * fp * fp - st.val * fpp;
        var dt: f32 = 0.0;
        if (abs(denom) > 1e-9) {
            dt = (2.0 * st.val * fp) / denom;
        } else if (abs(fp) > 1e-7) {
            dt = st.val / fp;
        }
        if (fLo * st.val <= 0.0) {
            hi = t;
        } else {
            lo = t;
            fLo = st.val;
        }
        let cand = t - dt;
        if (cand >= lo && cand <= hi) {
            t = cand;
        } else {
            t = 0.5 * (lo + hi);
        }
    }
    let lastSt = eval_shell_field(ro + t * rd, chBase, shellIdx, shellCount);
    let gLen = length(lastSt.grad);
    let n = select(vec3<f32>(0.0, 1.0, 0.0), lastSt.grad / gLen, gLen > 1e-8);
    return vec4<f32>(n, t);
}

fn solve_halley_neg(ro: vec3<f32>, rd: vec3<f32>, tLoIn: f32, tHiIn: f32, chBase: u32, shellCount: u32) -> vec4<f32> {
    if (shellCount <= 1u) {
        return solve_halley_shell(ro, rd, tLoIn, tHiIn, chBase, 0u, 1u);
    }
    var lo = tLoIn;
    var hi = tHiIn;
    var t = 0.5 * (lo + hi);
    var fLo = eval_neg_val(ro + lo * rd, chBase, shellCount);
    for (var s: u32 = 0u; s < 3u; s = s + 1u) {
        let st = eval_neg_field(ro + t * rd, chBase, shellCount);
        let fp = dot(st.grad, rd);
        let h: f32 = 1e-3;
        let fpP = dot(eval_neg_field(ro + (t + h) * rd, chBase, shellCount).grad, rd);
        let fpM = dot(eval_neg_field(ro + (t - h) * rd, chBase, shellCount).grad, rd);
        let fpp = (fpP - fpM) / (2.0 * h);
        let denom = 2.0 * fp * fp - st.val * fpp;
        var dt: f32 = 0.0;
        if (abs(denom) > 1e-9) {
            dt = (2.0 * st.val * fp) / denom;
        } else if (abs(fp) > 1e-7) {
            dt = st.val / fp;
        }
        if (fLo * st.val <= 0.0) {
            hi = t;
        } else {
            lo = t;
            fLo = st.val;
        }
        let cand = t - dt;
        if (cand >= lo && cand <= hi) {
            t = cand;
        } else {
            t = 0.5 * (lo + hi);
        }
    }
    let lastSt = eval_neg_field(ro + t * rd, chBase, shellCount);
    let gLen = length(lastSt.grad);
    let n = select(vec3<f32>(0.0, 1.0, 0.0), lastSt.grad / gLen, gLen > 1e-8);
    return vec4<f32>(n, t);
}

fn intersect_sphere(ro: vec3<f32>, rd: vec3<f32>, center: vec3<f32>, rad: f32) -> vec2<f32> {
    let oc = ro - center;
    let b = dot(oc, rd);
    let c = dot(oc, oc) - rad * rad;
    let disc = b * b - c;
    if (disc < 0.0) {
        return vec2<f32>(1.0, -1.0);
    }
    let s = safe_sqrt(disc);
    let t0 = max(0.001, -b - s);
    let t1 = -b + s;
    if (t1 <= t0) {
        return vec2<f32>(1.0, -1.0);
    }
    return vec2<f32>(t0, t1);
}

fn hash31_star(cell: vec3<f32>) -> f32 {
    let p = fract(cell * 0.1031);
    let q = p + dot(p, p.yzx + vec3<f32>(33.33));
    return fract((q.x + q.y) * q.z);
}

fn shade_membrane_tint(shellIdx: u32, fresnel: f32) -> vec3<f32> {
    var base = vec3<f32>(0.22, 0.90, 1.00);
    if (shellIdx == 1u) {
        base = vec3<f32>(1.00, 0.78, 0.24);
    } else if (shellIdx == 2u) {
        base = vec3<f32>(0.82, 0.36, 1.00);
    } else if (shellIdx >= 3u) {
        base = vec3<f32>(0.26, 0.98, 0.68);
    }
    return mix(base, vec3<f32>(0.96, 0.98, 1.00), 0.35 * fresnel);
}

fn shade_surface(posLocal: vec3<f32>, nIn: vec3<f32>, viewDir: vec3<f32>, chBase: u32, seamZ: f32, shellCount: u32) -> vec3<f32> {
    let n = select(-nIn, nIn, dot(nIn, viewDir) >= 0.0);
    let c8 = channelsVec4[chBase + 8u];
    let c9 = channelsVec4[chBase + 9u];
    var albedo = clamp(vec3<f32>(c9.y, c9.z, c9.w), vec3<f32>(0.08), vec3<f32>(0.98));

    // Smooth C^1 collar horizon modulation when FH16 coupling channel c8.w > 0.5
    let fh16Weight = clamp((c8.w - 0.5) * 2.5, 0.0, 1.0);
    if (fh16Weight > 0.0) {
        let horizonT = clamp(0.5 + 1.8 * posLocal.y, 0.0, 1.0);
        let rootCopper = vec3<f32>(0.68, 0.36, 0.14);
        let shootJade = vec3<f32>(0.18, 0.86, 0.44);
        let seamGold = vec3<f32>(0.94, 0.76, 0.28);
        let seamRing = exp(-abs(posLocal.y) * 9.0);
        let horizAlbedo = mix(mix(rootCopper, shootJade, horizonT), seamGold, 0.45 * seamRing);
        albedo = mix(albedo, horizAlbedo, fh16Weight);
    }

    let aoProbe = eval_neg_val(posLocal + 0.07 * n, chBase, shellCount);
    let ao = clamp(0.45 + 0.55 * clamp(aoProbe / 0.07, 0.0, 1.0), 0.35, 1.0);

    let lKey = normalize(vec3<f32>(0.58, 0.72, 0.38));
    let lFill = normalize(vec3<f32>(-0.65, 0.28, -0.70));
    let diffKey = max(0.0, dot(n, lKey));
    let diffFill = max(0.0, dot(n, lFill));
    let halfVec = normalize(lKey + viewDir);
    let spec = pow(max(0.0, dot(n, halfVec)), 40.0);
    let fresnel = pow(1.0 - clamp(dot(n, viewDir), 0.0, 1.0), 2.8);

    let rNorm = length(posLocal) / max(seamZ, 0.5);
    let collarTint = clamp((collar_band_val(rNorm) - 0.6) * 0.4, 0.0, 0.28);
    let tintedAlbedo = clamp(albedo + vec3<f32>(collarTint * 0.18, collarTint * 0.10, collarTint * 0.22), vec3<f32>(0.0), vec3<f32>(1.0));

    let rgb = tintedAlbedo * ((0.18 * ao) + 0.82 * diffKey + 0.28 * diffFill)
        + vec3<f32>(0.98, 0.95, 0.88) * (0.46 * spec)
        + vec3<f32>(0.48, 0.76, 1.00) * (0.34 * fresnel);
    return clamp(rgb, vec3<f32>(0.0), vec3<f32>(1.0));
}

fn eval_background(rd: vec3<f32>, seamZ: f32) -> vec3<f32> {
    let elev = clamp(0.5 * (rd.y + 1.0), 0.0, 1.0);
    let skyCol = mix(vec3<f32>(0.025, 0.038, 0.078), vec3<f32>(0.075, 0.115, 0.215), elev);
    let soilCol = mix(vec3<f32>(0.038, 0.024, 0.028), vec3<f32>(0.055, 0.042, 0.062), elev);
    let splitT = clamp(0.5 + 3.5 * rd.y, 0.0, 1.0);
    var bg = mix(soilCol, skyCol, splitT);

    // Horizon collar glow & pinpoint cosmic/mineral stars
    let seamGlow = exp(-abs(rd.y) * 14.0) * vec3<f32>(0.14, 0.11, 0.06);
    let cell = floor(rd * 130.0);
    let fracC = fract(rd * 130.0) - vec3<f32>(0.5);
    let h = hash31_star(cell);
    let star = select(0.0, 1.0, h > 0.990) * exp(-dot(fracC, fracC) * 24.0);
    let starTint = select(vec3<f32>(0.85, 0.65, 0.35), vec3<f32>(0.80, 0.90, 1.00), rd.y >= 0.0);
    bg = bg + seamGlow + star * starTint * (0.45 * INV_PHI * max(seamZ, 1.0));
    return clamp(bg, vec3<f32>(0.0), vec3<f32>(1.0));
}

@compute @workgroup_size(8, 8, 1)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
    let width = scene.resAndFlags.x;
    let height = scene.resAndFlags.y;
    if (gid.x >= width || gid.y >= height) {
        return;
    }

    let instCount = min(scene.resAndFlags.z, MAX_INSTANCES);
    let flags = scene.resAndFlags.w;
    let diaphanous = (flags & 1u) != 0u;

    let camPos = scene.camPosAndFov.xyz;
    let fovRad = scene.camPosAndFov.w;
    let camRight = scene.camRightAndAspect.xyz;
    let aspect = scene.camRightAndAspect.w;
    let camUp = scene.camUpAndTime.xyz;
    let camFwd = scene.camFwdAndSeamZ.xyz;
    let seamZ = scene.camFwdAndSeamZ.w;

    let uNdc = ((f32(gid.x) + 0.5) / f32(width)) * 2.0 - 1.0;
    let vNdc = 1.0 - ((f32(gid.y) + 0.5) / f32(height)) * 2.0;
    let halfH = tan(0.5 * fovRad);
    let rd = normalize(camFwd + camRight * (uNdc * aspect * halfH) + camUp * (vNdc * halfH));

    // Collect up to MAX_HITS bounding intervals sorted front-to-back
    var hits: array<HitInterval, 8>;
    var hitCount: u32 = 0u;
    for (var i: u32 = 0u; i < MAX_INSTANCES; i = i + 1u) {
        if (i >= instCount) { break; }
        let xf = transforms[i];
        let instScale = max(xf.posAndScale.w, 1e-4);
        let boundRad = max(xf.boundsAndMeta.x, 1.8) * instScale;
        let span = intersect_sphere(camPos, rd, xf.posAndScale.xyz, boundRad);
        if (span.x <= span.y) {
            var item: HitInterval;
            item.instIdx = i;
            item.chIdx = u32(max(0.0, round(xf.boundsAndMeta.y)));
            item.tEnter = span.x;
            item.tExit = span.y;

            if (hitCount < MAX_HITS) {
                var pos: u32 = hitCount;
                for (var j: u32 = 0u; j < MAX_HITS; j = j + 1u) {
                    if (pos == 0u || hits[pos - 1u].tEnter <= item.tEnter) { break; }
                    hits[pos] = hits[pos - 1u];
                    pos = pos - 1u;
                }
                hits[pos] = item;
                hitCount = hitCount + 1u;
            } else if (item.tEnter < hits[MAX_HITS - 1u].tEnter) {
                var pos: u32 = MAX_HITS - 1u;
                for (var j: u32 = 0u; j < MAX_HITS; j = j + 1u) {
                    if (pos == 0u || hits[pos - 1u].tEnter <= item.tEnter) { break; }
                    hits[pos] = hits[pos - 1u];
                    pos = pos - 1u;
                }
                hits[pos] = item;
            }
        }
    }

    let bgRgb = eval_background(rd, seamZ);
    var bestT: f32 = 1e9;
    var solidRgb = bgRgb;

    // 1. Always resolve the carved inter-manifold negative-space solid first
    for (var hIdx: u32 = 0u; hIdx < MAX_HITS; hIdx = hIdx + 1u) {
        if (hIdx >= hitCount) { break; }
        let span = hits[hIdx];
        if (span.tEnter >= bestT) { break; }
        let xf = transforms[span.instIdx];
        let invScale = 1.0 / max(xf.posAndScale.w, 1e-4);
        let localRo = (camPos - xf.posAndScale.xyz) * invScale;
        let chBase = span.chIdx * 10u;
        let shellCount = get_shell_count(chBase);

        let tStart = span.tEnter * invScale;
        let tEnd = min(span.tExit, bestT) * invScale;
        if (tEnd <= tStart) { continue; }
        let dt = (tEnd - tStart) / 40.0;
        var tPrev = tStart;
        var fPrev = eval_neg_val(localRo + tPrev * rd, chBase, shellCount);

        for (var stepIdx: u32 = 1u; stepIdx <= 40u; stepIdx = stepIdx + 1u) {
            let tCurr = tStart + f32(stepIdx) * dt;
            let fCurr = eval_neg_val(localRo + tCurr * rd, chBase, shellCount);
            if (fPrev * fCurr <= 0.0 || fCurr <= 0.0) {
                let solved = solve_halley_neg(localRo, rd, tPrev, tCurr, chBase, shellCount);
                let worldT = solved.w * xf.posAndScale.w;
                if (worldT < bestT) {
                    bestT = worldT;
                    let pLoc = localRo + solved.w * rd;
                    solidRgb = shade_surface(pLoc, solved.xyz, -rd, chBase, seamZ, shellCount);
                }
                break;
            }
            tPrev = tCurr;
            fPrev = fCurr;
        }
    }

    var outRgb = solidRgb;

    // 2. When diaphanousMode == 1, ALSO composite all active positive toroidal manifolds M_0..M_{N-1}
    //    front-to-back up to bestT as translucent UProb8 Beer-Lambert membranes around the solid
    if (diaphanous) {
        var accumRgb = vec3<f32>(0.0, 0.0, 0.0);
        var trans: f32 = 1.0;

        for (var hIdx: u32 = 0u; hIdx < MAX_HITS; hIdx = hIdx + 1u) {
            if (hIdx >= hitCount || trans < 0.02) { break; }
            let span = hits[hIdx];
            if (span.tEnter >= bestT - 1e-3) { break; }
            let xf = transforms[span.instIdx];
            let invScale = 1.0 / max(xf.posAndScale.w, 1e-4);
            let localRo = (camPos - xf.posAndScale.xyz) * invScale;
            let chBase = span.chIdx * 10u;
            let shellCount = get_shell_count(chBase);
            let baseTrans = uprob8_quantize(channelsVec4[chBase + 9u].x);
            let clampedBaseT = clamp(baseTrans, 0.58, 0.92);

            let tStart = span.tEnter * invScale;
            let tEnd = min(span.tExit, bestT - 1.5e-3) * invScale;
            if (tEnd <= tStart) { continue; }
            let dt = (tEnd - tStart) / 36.0;

            var prevVals: array<f32, 5>;
            for (var s: u32 = 0u; s < MAX_SHELLS; s = s + 1u) {
                if (s >= shellCount) { break; }
                prevVals[s] = eval_shell_val(localRo + tStart * rd, chBase, s, shellCount);
            }

            var tPrev = tStart;
            for (var stepIdx: u32 = 1u; stepIdx <= 36u; stepIdx = stepIdx + 1u) {
                if (trans < 0.02) { break; }
                let tCurr = tStart + f32(stepIdx) * dt;
                for (var s: u32 = 0u; s < MAX_SHELLS; s = s + 1u) {
                    if (s >= shellCount) { break; }
                    let fCurr = eval_shell_val(localRo + tCurr * rd, chBase, s, shellCount);
                    if (prevVals[s] * fCurr <= 0.0) {
                        let solved = solve_halley_shell(localRo, rd, tPrev, tCurr, chBase, s, shellCount);
                        let nDotV = clamp(abs(dot(solved.xyz, -rd)), 0.0, 1.0);
                        let fres = pow(1.0 - nDotV, 2.4);
                        let alphaMem = clamp((1.0 - clampedBaseT) * (0.24 + 1.35 * fres), 0.05, 0.62);
                        let effTrans = uprob8_quantize(1.0 - alphaMem);
                        let memLight = max(0.30, abs(dot(solved.xyz, normalize(vec3<f32>(0.58, 0.72, 0.38)))));
                        let memCol = shade_membrane_tint(s, fres) * (0.48 + 0.52 * memLight + 0.70 * fres);
                        accumRgb = accumRgb + trans * (1.0 - effTrans) * memCol;
                        trans = trans * effTrans;
                    }
                    prevVals[s] = fCurr;
                }
                tPrev = tCurr;
            }
        }
        outRgb = clamp(accumRgb + trans * solidRgb, vec3<f32>(0.0), vec3<f32>(1.0));
    }

    let rByte = u32(clamp(round(outRgb.x * 255.0), 0.0, 255.0));
    let gByte = u32(clamp(round(outRgb.y * 255.0), 0.0, 255.0));
    let bByte = u32(clamp(round(outRgb.z * 255.0), 0.0, 255.0));
    let pixIdx = gid.y * width + gid.x;
    outPixels[pixIdx] = rByte | (gByte << 8u) | (bByte << 16u) | (255u << 24u);
}
