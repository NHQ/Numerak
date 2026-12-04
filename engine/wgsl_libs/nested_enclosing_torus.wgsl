// Nested Enclosing Torus WebGPU Compute Shader (Codebook V)

struct SceneUniforms {
  camPosFov: vec4<f32>,
  camRightTau: vec4<f32>,
  camUpBeta: vec4<f32>,
  camFwdSigma: vec4<f32>,
  countsFlags: vec4<u32>,
  cutGrowthSoil: vec4<f32>,
};

struct NestedLayerGpu {
  centerMajorR: vec4<f32>,
  rotorQuat: vec4<f32>,
  radiiDeltaRole: vec4<f32>,
  aspectBiases: vec4<f32>,
  harmonicParams: vec4<f32>,
  tintMembrane: vec4<f32>,
};

struct InstanceXformGpu {
  offsetScale: vec4<f32>,
  instRotor: vec4<f32>,
};

@group(0) @binding(0) var<uniform> uScene: SceneUniforms;
@group(0) @binding(1) var<storage, read> uLayers: array<NestedLayerGpu>;
@group(0) @binding(2) var<storage, read> uInstances: array<InstanceXformGpu>;
@group(0) @binding(3) var<storage, read_write> outRgba: array<u32>;

const PI_VAL: f32 = 3.14159265359;
const TWO_PI_VAL: f32 = 6.28318530718;
const FIB_CARRIER_W: f32 = 1597.0 / 2584.0;
const FIB_FILAMENT_W: f32 = 987.0 / 2584.0;
const BIG_T: f32 = 1e9;
const MAX_MEMBRANE_HITS: u32 = 48u;

struct QuarticRoots {
  count: u32,
  r0: f32,
  r1: f32,
  r2: f32,
  r3: f32,
};

struct ParenchymaHit {
  hit: u32,
  tInst: f32,
  isCutFace: u32,
  normalInst: vec3<f32>,
};

fn safeNormalize(v: vec3<f32>) -> vec3<f32> {
  let n2 = dot(v, v);
  if (n2 < 1e-20) {
    return vec3<f32>(0.0, 1.0, 0.0);
  }
  return v * inverseSqrt(n2);
}

fn safeNormQuat(q: vec4<f32>) -> vec4<f32> {
  let n2 = dot(q, q);
  if (n2 < 1e-20) {
    return vec4<f32>(0.0, 0.0, 0.0, 1.0);
  }
  return q * inverseSqrt(n2);
}

fn rotateQuatFwd(qRaw: vec4<f32>, p: vec3<f32>) -> vec3<f32> {
  let q = safeNormQuat(qRaw);
  let v = q.xyz;
  let t = 2.0 * cross(v, p);
  return p + q.w * t + cross(v, t);
}

fn rotateQuatInv(qRaw: vec4<f32>, p: vec3<f32>) -> vec3<f32> {
  let q = safeNormQuat(qRaw);
  let v = q.xyz;
  let t = 2.0 * cross(v, p);
  return p - q.w * t + cross(v, t);
}

fn cbrtSafe(x: f32) -> f32 {
  if (abs(x) < 1e-24) {
    return 0.0;
  }
  return select(-pow(-x, 1.0 / 3.0), pow(x, 1.0 / 3.0), x >= 0.0);
}

fn tanhSafe(x: f32) -> f32 {
  if (x > 10.0) {
    return 1.0;
  }
  if (x < -10.0) {
    return -1.0;
  }
  let e2 = exp(-2.0 * abs(x));
  let t = (1.0 - e2) / (1.0 + e2);
  return select(-t, t, x >= 0.0);
}

fn log1pSafe(u: f32) -> f32 {
  if (u < 1e-4) {
    return u - 0.5 * u * u;
  }
  return log(1.0 + u);
}

fn hermite01(e0: f32, e1: f32, x: f32) -> f32 {
  let span = e1 - e0;
  let denom = select(span, 1e-6, abs(span) < 1e-6);
  let t = clamp((x - e0) / denom, 0.0, 1.0);
  return t * t * (3.0 - 2.0 * t);
}

fn smaxBeta(a: f32, b: f32, betaIn: f32) -> f32 {
  let beta = max(betaIn, 1e-4);
  let d = beta * abs(a - b);
  return max(a, b) + log1pSafe(exp(-d)) / beta;
}

fn smaxBetaWeights(a: f32, b: f32, betaIn: f32) -> vec2<f32> {
  let beta = max(betaIn, 1e-4);
  let d = beta * (a - b);
  var wa: f32 = 0.5;
  if (d >= 0.0) {
    wa = 1.0 / (1.0 + exp(-min(d, 40.0)));
  } else {
    let ed = exp(max(d, -40.0));
    wa = ed / (1.0 + ed);
  }
  return vec2<f32>(wa, 1.0 - wa);
}

fn wrap2Pi(a: f32) -> f32 {
  return a - TWO_PI_VAL * floor(a / TWO_PI_VAL);
}

fn isAngleInCutaway(theta: f32, cutMin: f32, cutMax: f32) -> bool {
  let rawSpan = cutMax - cutMin;
  if (abs(rawSpan) < 1e-6) {
    return false;
  }
  if (rawSpan >= TWO_PI_VAL - 1e-5) {
    return true;
  }
  let relTheta = wrap2Pi(theta - cutMin);
  let relMax = wrap2Pi(rawSpan);
  return relTheta <= relMax;
}

fn evalPisanoBevel(u: f32) -> vec2<f32> {
  let c = 0.999 * cos(u);
  let s = 0.999 * sin(u);
  let d2 = max(1.0 - c * c, 1e-8);
  let scale = 2.0 / PI_VAL;
  let val = scale * (acos(clamp(c, -0.99999, 0.99999)) - 0.5 * PI_VAL);
  let d1 = scale * s * inverseSqrt(d2);
  return vec2<f32>(val, d1);
}

fn evalAspectEnvelopeAndPartials(biases: vec4<f32>, theta: f32, psi: f32) -> vec3<f32> {
  let kKap: f32 = 5.0;
  let aAmp: f32 = 0.5;
  let sq2h: f32 = 0.70710678;
  let ct = cos(theta);
  let st = sin(theta);
  let cp = cos(psi);
  let sp = sin(psi);
  let wPlus = -sq2h * cp + sq2h * sp;
  let wMinus = -sq2h * cp - sq2h * sp;
  let dwPlusDp = sq2h * (sp + cp);
  let dwMinusDp = sq2h * (sp - cp);

  var s: array<f32, 8>;
  s[0] = kKap * cp + aAmp * ct;
  s[1] = kKap * cp - aAmp * ct;
  s[2] = kKap * sp;
  s[3] = -kKap * sp;
  s[4] = kKap * wPlus + aAmp * st;
  s[5] = kKap * wMinus - aAmp * st;
  s[6] = -kKap * cp + aAmp * ct;
  s[7] = -kKap * cp - aAmp * ct;

  var st1: array<f32, 8>;
  st1[0] = -aAmp * st;
  st1[1] = aAmp * st;
  st1[2] = 0.0;
  st1[3] = 0.0;
  st1[4] = aAmp * ct;
  st1[5] = -aAmp * ct;
  st1[6] = -aAmp * st;
  st1[7] = aAmp * st;

  var sp1: array<f32, 8>;
  sp1[0] = -kKap * sp;
  sp1[1] = -kKap * sp;
  sp1[2] = kKap * cp;
  sp1[3] = -kKap * cp;
  sp1[4] = kKap * dwPlusDp;
  sp1[5] = kKap * dwMinusDp;
  sp1[6] = kKap * sp;
  sp1[7] = kKap * sp;

  var bArr: array<f32, 8>;
  bArr[0] = biases.x;
  bArr[1] = biases.x;
  bArr[2] = biases.y;
  bArr[3] = biases.y;
  bArr[4] = biases.z;
  bArr[5] = biases.z;
  bArr[6] = biases.w;
  bArr[7] = biases.w;

  var maxS = s[0];
  for (var i: u32 = 1u; i < 8u; i = i + 1u) {
    maxS = max(maxS, s[i]);
  }

  var sumD: f32 = 0.0;
  var sumDt: f32 = 0.0;
  var sumDp: f32 = 0.0;
  var sumN: f32 = 0.0;
  var sumNt: f32 = 0.0;
  var sumNp: f32 = 0.0;

  for (var i: u32 = 0u; i < 8u; i = i + 1u) {
    let u = exp(s[i] - maxS);
    let b = bArr[i];
    let ut = u * st1[i];
    let up = u * sp1[i];
    sumD = sumD + u;
    sumDt = sumDt + ut;
    sumDp = sumDp + up;
    sumN = sumN + b * u;
    sumNt = sumNt + b * ut;
    sumNp = sumNp + b * up;
  }

  let invD = 1.0 / max(sumD, 1e-12);
  let g = sumN * invD;
  let gt = (sumNt - g * sumDt) * invD;
  let gp = (sumNp - g * sumDp) * invD;
  return vec3<f32>(g, gt, gp);
}

fn evalHarmonicDeltaAndPartials(layer: NestedLayerGpu, theta: f32, psi: f32) -> vec3<f32> {
  let deltaMax = max(layer.radiiDeltaRole.z, 0.0);
  if (deltaMax <= 1e-7) {
    return vec3<f32>(0.0, 0.0, 0.0);
  }
  let lucasAmp = layer.harmonicParams.x;
  let pisanoAmp = layer.harmonicParams.y;
  let cassiniAmp = layer.harmonicParams.z;
  let seed = layer.harmonicParams.w;

  var lMods: array<f32, 4>;
  lMods[0] = 1.0; lMods[1] = 3.0; lMods[2] = 7.0; lMods[3] = 47.0;
  var lFT: array<f32, 4>;
  lFT[0] = 1.0; lFT[1] = 3.0; lFT[2] = 7.0; lFT[3] = 5.0;
  var lFP: array<f32, 4>;
  lFP[0] = 1.0; lFP[1] = -1.0; lFP[2] = 2.0; lFP[3] = -3.0;
  let lucasNorm = 1.0 / (1.0 + 1.0 / 3.0 + 1.0 / 7.0 + 1.0 / 47.0);

  var lVal: f32 = 0.0;
  var lT: f32 = 0.0;
  var lP: f32 = 0.0;
  for (var j: u32 = 0u; j < 4u; j = j + 1u) {
    let lM = lMods[j];
    let w = lucasNorm / lM;
    let ft = lFT[j];
    let fp = lFP[j];
    let ph = TWO_PI_VAL * ((seed * lM) / 47.0);
    let arg = ft * theta + fp * psi + ph;
    let c = cos(arg);
    let s = sin(arg);
    lVal = lVal + w * c;
    lT = lT - w * ft * s;
    lP = lP - w * fp * s;
  }

  let invPhi: f32 = 0.61803398875;
  let pb1 = evalPisanoBevel(2.0 * theta + psi + seed * TWO_PI_VAL);
  let pb2 = evalPisanoBevel(3.0 * theta - 2.0 * psi - seed * TWO_PI_VAL * invPhi);
  let pVal = FIB_CARRIER_W * pb1.x + FIB_FILAMENT_W * pb2.x;
  let pT = FIB_CARRIER_W * (2.0 * pb1.y) + FIB_FILAMENT_W * (3.0 * pb2.y);
  let pP = FIB_CARRIER_W * pb1.y + FIB_FILAMENT_W * (-2.0 * pb2.y);

  var cMods: array<f32, 5>;
  cMods[0] = 47.0; cMods[1] = 25.0; cMods[2] = 13.0; cMods[3] = 89.0; cMods[4] = 233.0;
  var cFT: array<f32, 5>;
  cFT[0] = 2.0; cFT[1] = 3.0; cFT[2] = 5.0; cFT[3] = 8.0; cFT[4] = 4.0;
  var cFP: array<f32, 5>;
  cFP[0] = 1.0; cFP[1] = -2.0; cFP[2] = 1.0; cFP[3] = -3.0; cFP[4] = 2.0;
  let cassiniNorm = 1.0 / (1.0 / 47.0 + 1.0 / 25.0 + 1.0 / 13.0 + 1.0 / 89.0 + 1.0 / 233.0);

  var cVal: f32 = 0.0;
  var cT: f32 = 0.0;
  var cP: f32 = 0.0;
  for (var j: u32 = 0u; j < 5u; j = j + 1u) {
    let cM = cMods[j];
    let w = cassiniNorm / cM;
    let ft = cFT[j];
    let fp = cFP[j];
    let ph = TWO_PI_VAL * ((seed * cM) / 233.0);
    let arg = ft * theta + fp * psi + ph;
    let s = sin(arg);
    let c = cos(arg);
    cVal = cVal + w * s;
    cT = cT + w * ft * c;
    cP = cP + w * fp * c;
  }

  let uVal = FIB_CARRIER_W * (lucasAmp * lVal + pisanoAmp * pVal) + FIB_FILAMENT_W * (cassiniAmp * cVal);
  let uT = FIB_CARRIER_W * (lucasAmp * lT + pisanoAmp * pT) + FIB_FILAMENT_W * (cassiniAmp * cT);
  let uP = FIB_CARRIER_W * (lucasAmp * lP + pisanoAmp * pP) + FIB_FILAMENT_W * (cassiniAmp * cP);

  let asp = evalAspectEnvelopeAndPartials(layer.aspectBiases, theta, psi);
  let hVal = asp.x * uVal;
  let hT = asp.y * uVal + asp.x * uT;
  let hP = asp.z * uVal + asp.x * uP;

  let th = tanhSafe(hVal / deltaMax);
  let sech2 = 1.0 - th * th;
  return vec3<f32>(deltaMax * th, sech2 * hT, sech2 * hP);
}

fn evalLayerFieldOnly(layerIdx: u32, pInst: vec3<f32>) -> f32 {
  let layer = uLayers[layerIdx];
  let majorR = layer.centerMajorR.w;
  let minorR = layer.radiiDeltaRole.x;
  let minorB = max(layer.radiiDeltaRole.y, 1e-6);
  let u = rotateQuatInv(layer.rotorQuat, pInst - layer.centerMajorR.xyz);
  let rho = sqrt(u.x * u.x + u.z * u.z + 1e-12);
  let sb = minorR / minorB;
  let qr = rho - majorR;
  let qy = sb * u.y;
  let dist = sqrt(qr * qr + qy * qy + 1e-10);
  let xSafe = select(u.x, 1e-12, abs(u.x) < 1e-12 && abs(u.z) < 1e-12);
  let qrSafe = select(qr, 1e-12, abs(qr) < 1e-12 && abs(qy) < 1e-12);
  let theta = atan2(u.z, xSafe);
  let psi = atan2(qy, qrSafe);
  let hd = evalHarmonicDeltaAndPartials(layer, theta, psi);
  return dist - (minorR + hd.x);
}

fn evalLayerFieldAndGrad(layerIdx: u32, pInst: vec3<f32>) -> vec4<f32> {
  let layer = uLayers[layerIdx];
  let majorR = layer.centerMajorR.w;
  let minorR = layer.radiiDeltaRole.x;
  let minorB = max(layer.radiiDeltaRole.y, 1e-6);
  let u = rotateQuatInv(layer.rotorQuat, pInst - layer.centerMajorR.xyz);
  let rhoSq = u.x * u.x + u.z * u.z + 1e-12;
  let rho = sqrt(rhoSq);
  let invRho = 1.0 / rho;
  let invRhoSq = 1.0 / rhoSq;
  let sb = minorR / minorB;
  let qr = rho - majorR;
  let qy = sb * u.y;
  let dSq = qr * qr + qy * qy + 1e-10;
  let dist = sqrt(dSq);
  let invDist = 1.0 / dist;
  let invDSq = 1.0 / dSq;

  let xSafe = select(u.x, 1e-12, abs(u.x) < 1e-12 && abs(u.z) < 1e-12);
  let qrSafe = select(qr, 1e-12, abs(qr) < 1e-12 && abs(qy) < 1e-12);
  let theta = atan2(u.z, xSafe);
  let psi = atan2(qy, qrSafe);
  let hd = evalHarmonicDeltaAndPartials(layer, theta, psi);
  let fVal = dist - (minorR + hd.x);

  let dFdRho = qr * invDist + qy * invDSq * hd.z;
  let dFdUy = sb * (qy * invDist - qr * invDSq * hd.z);
  let dFdUx = dFdRho * u.x * invRho + hd.y * u.z * invRhoSq;
  let dFdUz = dFdRho * u.z * invRho - hd.y * u.x * invRhoSq;
  let gradInst = rotateQuatFwd(layer.rotorQuat, vec3<f32>(dFdUx, dFdUy, dFdUz));
  return vec4<f32>(gradInst.x, gradInst.y, gradInst.z, fVal);
}

fn evalTissueParenchymaOnly(k0: u32, k1: u32, pInst: vec3<f32>, tauPinch: f32, beta: f32) -> f32 {
  let f0 = evalLayerFieldOnly(k0, pInst);
  let f1 = evalLayerFieldOnly(k1, pInst);
  let s1 = smaxBeta(f0, -f1, beta);
  let s2 = tauPinch - (f1 - f0);
  return smaxBeta(s1, s2, beta);
}

fn evalTissueParenchymaAndGrad(k0: u32, k1: u32, pInst: vec3<f32>, tauPinch: f32, beta: f32) -> vec4<f32> {
  let fg0 = evalLayerFieldAndGrad(k0, pInst);
  let fg1 = evalLayerFieldAndGrad(k1, pInst);
  let f0 = fg0.w;
  let f1 = fg1.w;
  let g0 = fg0.xyz;
  let g1 = fg1.xyz;

  let s1 = smaxBeta(f0, -f1, beta);
  let w1 = smaxBetaWeights(f0, -f1, beta);
  let gs1 = w1.x * g0 - w1.y * g1;

  let s2 = tauPinch - (f1 - f0);
  let gs2 = g0 - g1;

  let pVal = smaxBeta(s1, s2, beta);
  let w2 = smaxBetaWeights(s1, s2, beta);
  let gp = w2.x * gs1 + w2.y * gs2;
  return vec4<f32>(gp.x, gp.y, gp.z, pVal);
}

fn evalIsoTorusScaled(oS: vec3<f32>, dS: vec3<f32>, majorR: f32, minorR: f32, s: f32) -> f32 {
  let u = oS + s * dS;
  let rho = sqrt(u.x * u.x + u.z * u.z + 1e-12);
  let qr = rho - majorR;
  return sqrt(qr * qr + u.y * u.y + 1e-10) - minorR;
}

fn solveFerrariIsoTorusQuartic(oS: vec3<f32>, dS: vec3<f32>, majorR: f32, minorR: f32) -> QuarticRoots {
  let sMid = -dot(oS, dS);
  let oShift = oS + sMid * dS;
  let o2 = dot(oShift, oShift);
  let r2 = majorR * majorR;
  let rr2 = minorR * minorR;
  let kVal = o2 + r2 - rr2;

  let axz = dS.x * dS.x + dS.z * dS.z;
  let bxz = oShift.x * dS.x + oShift.z * dS.z;
  let cxz = oShift.x * oShift.x + oShift.z * oShift.z;

  let p = 2.0 * kVal - 4.0 * r2 * axz;
  let q = -8.0 * r2 * bxz;
  let m0 = kVal * kVal - 4.0 * r2 * cxz;

  var roots: array<f32, 4>;
  var rCount: u32 = 0u;
  let qScale = 1.0 + abs(p) + abs(m0);

  if (abs(q) < 1e-5 * qScale) {
    let discB = p * p - 4.0 * m0;
    if (discB >= -1e-6) {
      let sdB = sqrt(max(discB, 0.0));
      let u1 = 0.5 * (-p - sdB);
      let u2 = 0.5 * (-p + sdB);
      if (u1 >= -1e-6) {
        let rt = sqrt(max(u1, 0.0));
        roots[rCount] = sMid - rt;
        rCount = rCount + 1u;
        if (rt > 1e-5) {
          roots[rCount] = sMid + rt;
          rCount = rCount + 1u;
        }
      }
      if (u2 >= -1e-6 && abs(u2 - u1) > 1e-6) {
        let rt = sqrt(max(u2, 0.0));
        roots[rCount] = sMid - rt;
        rCount = rCount + 1u;
        if (rt > 1e-5) {
          roots[rCount] = sMid + rt;
          rCount = rCount + 1u;
        }
      }
    }
  } else {
    let ac = -m0 - (p * p) / 12.0;
    let bc = (p * m0) / 3.0 - (p * p * p) / 108.0 - 0.125 * q * q;
    let discC = 0.25 * bc * bc + (ac * ac * ac) / 27.0;
    var z: f32 = 0.0;
    if (discC >= 0.0) {
      let sdC = sqrt(discC);
      z = cbrtSafe(-0.5 * bc + sdC) + cbrtSafe(-0.5 * bc - sdC);
    } else {
      let rc = sqrt(max(-ac / 3.0, 1e-12));
      let cosArg = clamp((-0.5 * bc) / max(rc * rc * rc, 1e-12), -1.0, 1.0);
      let angC = acos(cosArg);
      z = 2.0 * rc * cos(angC / 3.0);
    }
    var y = max(z + p / 6.0, 0.5 * p + 1e-6);
    for (var ni: u32 = 0u; ni < 2u; ni = ni + 1u) {
      let cy = ((y - 0.5 * p) * y - m0) * y + (0.5 * p * m0 - 0.125 * q * q);
      let dcy = (3.0 * y - p) * y - m0;
      if (abs(dcy) > 1e-12) {
        let yNext = y - cy / dcy;
        if (yNext > 0.5 * p) {
          y = yNext;
        }
      }
    }

    let alpha = sqrt(max(2.0 * y - p, 1e-12));
    let c1 = y + q / (2.0 * alpha);
    let c2 = y - q / (2.0 * alpha);

    let d1 = alpha * alpha - 4.0 * c1;
    if (d1 >= -1e-5) {
      let sd1 = sqrt(max(d1, 0.0));
      let s1 = 0.5 * (alpha + sd1);
      var s2 = 0.5 * (alpha - sd1);
      if (abs(s1) > 1e-8) {
        s2 = c1 / s1;
      }
      roots[rCount] = sMid + s1;
      rCount = rCount + 1u;
      if (abs(s1 - s2) > 1e-5) {
        roots[rCount] = sMid + s2;
        rCount = rCount + 1u;
      }
    }

    let d2 = alpha * alpha - 4.0 * c2;
    if (d2 >= -1e-5) {
      let sd2 = sqrt(max(d2, 0.0));
      let s1 = -0.5 * (alpha + sd2);
      var s2 = -0.5 * (alpha - sd2);
      if (abs(s1) > 1e-8) {
        s2 = c2 / s1;
      }
      roots[rCount] = sMid + s1;
      rCount = rCount + 1u;
      if (abs(s1 - s2) > 1e-5) {
        roots[rCount] = sMid + s2;
        rCount = rCount + 1u;
      }
    }
  }

  for (var i: u32 = 0u; i < rCount; i = i + 1u) {
    var sig = roots[i] - sMid;
    for (var pi: u32 = 0u; pi < 2u; pi = pi + 1u) {
      let poly = (((sig * sig + p) * sig + q) * sig) + m0;
      let dPoly = (4.0 * sig * sig + 2.0 * p) * sig + q;
      if (abs(dPoly) > 1e-8) {
        sig = sig - poly / dPoly;
      }
    }
    roots[i] = sMid + sig;
  }

  for (var i: u32 = 0u; i < rCount; i = i + 1u) {
    for (var j: u32 = i + 1u; j < rCount; j = j + 1u) {
      if (roots[j] < roots[i]) {
        let tmp = roots[i];
        roots[i] = roots[j];
        roots[j] = tmp;
      }
    }
  }

  var outRes: QuarticRoots;
  outRes.count = rCount;
  outRes.r0 = select(0.0, roots[0], rCount > 0u);
  outRes.r1 = select(0.0, roots[1], rCount > 1u);
  outRes.r2 = select(0.0, roots[2], rCount > 2u);
  outRes.r3 = select(0.0, roots[3], rCount > 3u);
  return outRes;
}

fn refineLayerHalley(
  layerIdx: u32,
  oInst: vec3<f32>,
  dInst: vec3<f32>,
  tLoIn: f32,
  tHiIn: f32,
  fLoIn: f32,
  fHiIn: f32
) -> f32 {
  var tLo = tLoIn;
  var tHi = tHiIn;
  var fLo = fLoIn;
  var fHi = fHiIn;
  var t = 0.5 * (tLo + tHi);
  if (abs(fHi - fLo) > 1e-12) {
    let tSec = tLo - fLo * (tHi - tLo) / (fHi - fLo);
    if (tSec > tLo && tSec < tHi) {
      t = tSec;
    }
  }
  let hStep = max(5e-4, 1e-3 * (tHi - tLo));
  for (var iterIdx: u32 = 0u; iterIdx < 3u; iterIdx = iterIdx + 1u) {
    let p = oInst + t * dInst;
    let fg = evalLayerFieldAndGrad(layerIdx, p);
    let f = fg.w;
    if (abs(f) < 1e-5) {
      return t;
    }
    if ((f > 0.0) == (fLo > 0.0)) {
      tLo = t;
      fLo = f;
    } else {
      tHi = t;
      fHi = f;
    }
    let fp = dot(fg.xyz, dInst);
    let gPlus = evalLayerFieldAndGrad(layerIdx, p + hStep * dInst).xyz;
    let gMinus = evalLayerFieldAndGrad(layerIdx, p - hStep * dInst).xyz;
    let fpp = (dot(gPlus, dInst) - dot(gMinus, dInst)) / (2.0 * hStep);
    let denom = 2.0 * fp * fp - f * fpp;
    var tNext = 0.5 * (tLo + tHi);
    if (abs(denom) > 1e-12) {
      let cand = t - (2.0 * f * fp) / denom;
      if (cand > tLo && cand < tHi) {
        tNext = cand;
      } else if (abs(fHi - fLo) > 1e-12) {
        let sec = tLo - fLo * (tHi - tLo) / (fHi - fLo);
        if (sec > tLo && sec < tHi) {
          tNext = sec;
        }
      }
    }
    t = tNext;
  }
  return t;
}

fn refineParenchymaHalley(
  k0: u32,
  k1: u32,
  oInst: vec3<f32>,
  dInst: vec3<f32>,
  tauPinch: f32,
  beta: f32,
  tLoIn: f32,
  tHiIn: f32,
  fLoIn: f32,
  fHiIn: f32
) -> f32 {
  var tLo = tLoIn;
  var tHi = tHiIn;
  var fLo = fLoIn;
  var fHi = fHiIn;
  var t = 0.5 * (tLo + tHi);
  if (abs(fHi - fLo) > 1e-12) {
    let tSec = tLo - fLo * (tHi - tLo) / (fHi - fLo);
    if (tSec > tLo && tSec < tHi) {
      t = tSec;
    }
  }
  let hStep = max(5e-4, 1e-3 * (tHi - tLo));
  for (var iterIdx: u32 = 0u; iterIdx < 3u; iterIdx = iterIdx + 1u) {
    let p = oInst + t * dInst;
    let fg = evalTissueParenchymaAndGrad(k0, k1, p, tauPinch, beta);
    let f = fg.w;
    if (abs(f) < 1e-5) {
      return t;
    }
    if ((f > 0.0) == (fLo > 0.0)) {
      tLo = t;
      fLo = f;
    } else {
      tHi = t;
      fHi = f;
    }
    let fp = dot(fg.xyz, dInst);
    let gPlus = evalTissueParenchymaAndGrad(k0, k1, p + hStep * dInst, tauPinch, beta).xyz;
    let gMinus = evalTissueParenchymaAndGrad(k0, k1, p - hStep * dInst, tauPinch, beta).xyz;
    let fpp = (dot(gPlus, dInst) - dot(gMinus, dInst)) / (2.0 * hStep);
    let denom = 2.0 * fp * fp - f * fpp;
    var tNext = 0.5 * (tLo + tHi);
    if (abs(denom) > 1e-12) {
      let cand = t - (2.0 * f * fp) / denom;
      if (cand > tLo && cand < tHi) {
        tNext = cand;
      } else if (abs(fHi - fLo) > 1e-12) {
        let sec = tLo - fLo * (tHi - tLo) / (fHi - fLo);
        if (sec > tLo && sec < tHi) {
          tNext = sec;
        }
      }
    }
    t = tNext;
  }
  return t;
}

fn evalMeridianTheta(layerIdx: u32, pInst: vec3<f32>) -> f32 {
  let layer = uLayers[layerIdx];
  let u = rotateQuatInv(layer.rotorQuat, pInst - layer.centerMajorR.xyz);
  let xSafe = select(u.x, 1e-12, abs(u.x) < 1e-12 && abs(u.z) < 1e-12);
  return atan2(u.z, xSafe);
}

fn checkWedgePlaneCrossing(
  o0: vec3<f32>,
  d0: vec3<f32>,
  ang: f32,
  tPrev: f32,
  tCurr: f32
) -> f32 {
  let ca = cos(ang);
  let sa = sin(ang);
  let nLoc = vec3<f32>(-sa, 0.0, ca);
  let denom = dot(nLoc, d0);
  if (abs(denom) < 1e-8) {
    return -1.0;
  }
  let tPlane = -dot(nLoc, o0) / denom;
  if (tPlane < tPrev - 1e-5 || tPlane > tCurr + 1e-5) {
    return -1.0;
  }
  let uPlane = o0 + tPlane * d0;
  let radialDot = uPlane.x * ca + uPlane.z * sa;
  if (radialDot <= 1e-6) {
    return -1.0;
  }
  return clamp(tPlane, tPrev, tCurr);
}

fn traceParenchymaPair(
  k0: u32,
  k1: u32,
  oInst: vec3<f32>,
  dInst: vec3<f32>,
  tMaxInst: f32,
  tauPinch: f32,
  beta: f32,
  cutawayOn: bool,
  cutMin: f32,
  cutMax: f32
) -> ParenchymaHit {
  var result: ParenchymaHit;
  result.hit = 0u;
  result.tInst = BIG_T;
  result.isCutFace = 0u;
  result.normalInst = vec3<f32>(0.0, 1.0, 0.0);

  let l0 = uLayers[k0];
  let majorR = l0.centerMajorR.w;
  let minorR = l0.radiiDeltaRole.x;
  let minorB = max(l0.radiiDeltaRole.y, 1e-6);
  let deltaMax = max(l0.radiiDeltaRole.z, 0.0);
  let rOuter = minorR + deltaMax + 1e-3;

  let oLoc = rotateQuatInv(l0.rotorQuat, oInst - l0.centerMajorR.xyz);
  let dLoc = rotateQuatInv(l0.rotorQuat, dInst);
  let sb = minorR / minorB;
  let oS = vec3<f32>(oLoc.x, sb * oLoc.y, oLoc.z);
  let dSRaw = vec3<f32>(dLoc.x, sb * dLoc.y, dLoc.z);
  let ls = length(dSRaw);
  if (ls < 1e-10) {
    return result;
  }
  let dS = dSRaw / ls;

  let rBound = majorR + rOuter;
  let bs = dot(oS, dS);
  let cs = dot(oS, oS) - rBound * rBound;
  let discS = bs * bs - cs;
  if (discS < 0.0) {
    return result;
  }
  let sdS = sqrt(discS);
  let sSphHi = -bs + sdS;
  let sSphLo = max(0.0, -bs - sdS);
  if (sSphHi <= 0.0 || sSphLo / ls >= tMaxInst) {
    return result;
  }

  let qOut = solveFerrariIsoTorusQuartic(oS, dS, majorR, rOuter);
  var rawRoots: array<f32, 4>;
  rawRoots[0] = qOut.r0;
  rawRoots[1] = qOut.r1;
  rawRoots[2] = qOut.r2;
  rawRoots[3] = qOut.r3;

  var pts: array<f32, 6>;
  pts[0] = 0.0;
  var pCount: u32 = 1u;
  for (var ri: u32 = 0u; ri < qOut.count; ri = ri + 1u) {
    let tRoot = rawRoots[ri] / ls;
    if (tRoot > 1e-5 && tRoot < tMaxInst) {
      pts[pCount] = tRoot;
      pCount = pCount + 1u;
    }
  }
  if (pCount == 1u) {
    let tMidCheck = 0.5 * min(tMaxInst, sSphHi / ls);
    if (evalIsoTorusScaled(oS, dS, majorR, rOuter, tMidCheck * ls) <= 1e-4) {
      pts[1] = min(tMaxInst, sSphHi / ls);
      pCount = 2u;
    } else {
      return result;
    }
  } else {
    let lastPt = pts[pCount - 1u];
    if (lastPt < tMaxInst) {
      let tailTest = 0.5 * (lastPt + min(tMaxInst, sSphHi / ls));
      if (evalIsoTorusScaled(oS, dS, majorR, rOuter, tailTest * ls) <= 1e-4) {
        pts[pCount] = min(tMaxInst, sSphHi / ls);
        pCount = pCount + 1u;
      }
    }
  }

  let baseLayer = uLayers[0u];
  let oBase = rotateQuatInv(baseLayer.rotorQuat, oInst - baseLayer.centerMajorR.xyz);
  let dBase = rotateQuatInv(baseLayer.rotorQuat, dInst);

  for (var si: u32 = 0u; si + 1u < pCount; si = si + 1u) {
    let ta = max(0.0, pts[si] - 1e-4);
    let tb = min(tMaxInst, pts[si + 1u] + 1e-4);
    if (tb <= ta + 1e-6) {
      continue;
    }
    let sMid = 0.5 * (ta + tb) * ls;
    if (evalIsoTorusScaled(oS, dS, majorR, rOuter, sMid) > 2e-4) {
      continue;
    }

    let stepCount = clamp(u32(ceil((tb - ta) * 48.0)), 20u, 64u);
    let dt = (tb - ta) / f32(stepCount);
    var tPrev = ta;
    var pPrev = evalTissueParenchymaOnly(k0, k1, oInst + tPrev * dInst, tauPinch, beta);
    var cutPrev = false;
    if (cutawayOn) {
      let uPrev = oBase + tPrev * dBase;
      let thPrev = atan2(uPrev.z, select(uPrev.x, 1e-12, abs(uPrev.x) < 1e-12 && abs(uPrev.z) < 1e-12));
      cutPrev = isAngleInCutaway(thPrev, cutMin, cutMax);
    }

    if (!cutPrev && pPrev <= 0.0) {
      let fgHit = evalTissueParenchymaAndGrad(k0, k1, oInst + tPrev * dInst, tauPinch, beta);
      result.hit = 1u;
      result.tInst = tPrev;
      result.isCutFace = 0u;
      result.normalInst = safeNormalize(fgHit.xyz);
      return result;
    }

    for (var m: u32 = 1u; m <= stepCount; m = m + 1u) {
      let tCurr = select(ta + f32(m) * dt, tb, m == stepCount);
      let posCurr = oInst + tCurr * dInst;
      let pCurr = evalTissueParenchymaOnly(k0, k1, posCurr, tauPinch, beta);
      var cutCurr = false;
      if (cutawayOn) {
        let uCurr = oBase + tCurr * dBase;
        let thCurr = atan2(uCurr.z, select(uCurr.x, 1e-12, abs(uCurr.x) < 1e-12 && abs(uCurr.z) < 1e-12));
        cutCurr = isAngleInCutaway(thCurr, cutMin, cutMax);
      }

      if (!cutPrev && !cutCurr) {
        if (pPrev > 0.0 && pCurr <= 0.0) {
          let tHit = refineParenchymaHalley(k0, k1, oInst, dInst, tauPinch, beta, tPrev, tCurr, pPrev, pCurr);
          let fgHit = evalTissueParenchymaAndGrad(k0, k1, oInst + tHit * dInst, tauPinch, beta);
          result.hit = 1u;
          result.tInst = tHit;
          result.isCutFace = 0u;
          result.normalInst = safeNormalize(fgHit.xyz);
          return result;
        }
      } else if (cutPrev != cutCurr) {
        let tMinP = checkWedgePlaneCrossing(oBase, dBase, cutMin, tPrev, tCurr);
        let tMaxP = checkWedgePlaneCrossing(oBase, dBase, cutMax, tPrev, tCurr);
        var tPlane: f32 = -1.0;
        var cutFaceAng: f32 = cutMin;
        var cutFaceSign: f32 = 1.0;
        if (tMinP >= 0.0 && (tMaxP < 0.0 || tMinP <= tMaxP)) {
          tPlane = tMinP;
          cutFaceAng = cutMin;
          cutFaceSign = 1.0;
        } else if (tMaxP >= 0.0) {
          tPlane = tMaxP;
          cutFaceAng = cutMax;
          cutFaceSign = -1.0;
        }

        if (tPlane >= 0.0) {
          let pAtPlane = evalTissueParenchymaOnly(k0, k1, oInst + tPlane * dInst, tauPinch, beta);
          if (cutPrev && !cutCurr) {
            if (pAtPlane <= 0.0) {
              let nLoc = vec3<f32>(-sin(cutFaceAng), 0.0, cos(cutFaceAng)) * cutFaceSign;
              result.hit = 1u;
              result.tInst = tPlane;
              result.isCutFace = 1u;
              result.normalInst = safeNormalize(rotateQuatFwd(baseLayer.rotorQuat, nLoc));
              return result;
            } else if (pCurr <= 0.0) {
              let tHit = refineParenchymaHalley(k0, k1, oInst, dInst, tauPinch, beta, tPlane, tCurr, pAtPlane, pCurr);
              let fgHit = evalTissueParenchymaAndGrad(k0, k1, oInst + tHit * dInst, tauPinch, beta);
              result.hit = 1u;
              result.tInst = tHit;
              result.isCutFace = 0u;
              result.normalInst = safeNormalize(fgHit.xyz);
              return result;
            }
          } else {
            if (pPrev > 0.0 && pAtPlane <= 0.0) {
              let tHit = refineParenchymaHalley(k0, k1, oInst, dInst, tauPinch, beta, tPrev, tPlane, pPrev, pAtPlane);
              let fgHit = evalTissueParenchymaAndGrad(k0, k1, oInst + tHit * dInst, tauPinch, beta);
              result.hit = 1u;
              result.tInst = tHit;
              result.isCutFace = 0u;
              result.normalInst = safeNormalize(fgHit.xyz);
              return result;
            }
          }
        }
      }

      tPrev = tCurr;
      pPrev = pCurr;
      cutPrev = cutCurr;
    }
  }
  return result;
}

fn traceUnpairedCoreLayer(
  kCore: u32,
  oInst: vec3<f32>,
  dInst: vec3<f32>,
  tMaxInst: f32,
  cutawayOn: bool,
  cutMin: f32,
  cutMax: f32
) -> ParenchymaHit {
  var result: ParenchymaHit;
  result.hit = 0u;
  result.tInst = BIG_T;
  result.isCutFace = 0u;
  result.normalInst = vec3<f32>(0.0, 1.0, 0.0);

  let layer = uLayers[kCore];
  let majorR = layer.centerMajorR.w;
  let minorR = layer.radiiDeltaRole.x;
  let minorB = max(layer.radiiDeltaRole.y, 1e-6);
  let deltaMax = max(layer.radiiDeltaRole.z, 0.0);
  let rOut = minorR + deltaMax + 1e-4;

  let oLoc = rotateQuatInv(layer.rotorQuat, oInst - layer.centerMajorR.xyz);
  let dLoc = rotateQuatInv(layer.rotorQuat, dInst);
  let sb = minorR / minorB;
  let oS = vec3<f32>(oLoc.x, sb * oLoc.y, oLoc.z);
  let dSRaw = vec3<f32>(dLoc.x, sb * dLoc.y, dLoc.z);
  let ls = length(dSRaw);
  if (ls < 1e-10) {
    return result;
  }
  let dS = dSRaw / ls;

  let rBound = majorR + rOut;
  let bs = dot(oS, dS);
  let cs = dot(oS, oS) - rBound * rBound;
  let discS = bs * bs - cs;
  if (discS < 0.0) {
    return result;
  }
  let sdS = sqrt(discS);
  let sSphHi = -bs + sdS;
  let sSphLo = max(0.0, -bs - sdS);
  if (sSphHi <= 0.0 || sSphLo / ls >= tMaxInst) {
    return result;
  }

  let qOut = solveFerrariIsoTorusQuartic(oS, dS, majorR, rOut);
  var outR: array<f32, 4>;
  outR[0] = qOut.r0; outR[1] = qOut.r1; outR[2] = qOut.r2; outR[3] = qOut.r3;

  var segPts: array<f32, 6>;
  segPts[0] = 0.0;
  var spCount: u32 = 1u;
  for (var ri: u32 = 0u; ri < qOut.count; ri = ri + 1u) {
    let tr = outR[ri] / ls;
    if (tr > 1e-5 && tr < tMaxInst) {
      segPts[spCount] = tr;
      spCount = spCount + 1u;
    }
  }
  let tCapCore = min(tMaxInst, sSphHi / ls);
  if (spCount == 1u) {
    let tMidCheck = 0.5 * tCapCore;
    if (evalIsoTorusScaled(oS, dS, majorR, rOut, tMidCheck * ls) <= 1e-4) {
      segPts[1] = tCapCore;
      spCount = 2u;
    } else {
      return result;
    }
  } else {
    let lastCorePt = segPts[spCount - 1u];
    if (lastCorePt + 1e-5 < tCapCore) {
      let tailCoreMid = 0.5 * (lastCorePt + tCapCore);
      if (evalIsoTorusScaled(oS, dS, majorR, rOut, tailCoreMid * ls) <= 1e-4) {
        segPts[spCount] = tCapCore;
        spCount = spCount + 1u;
      }
    }
  }

  for (var si: u32 = 0u; si + 1u < spCount; si = si + 1u) {
    let ta = max(1e-5, segPts[si] - 1e-4);
    let tb = min(tMaxInst, segPts[si + 1u] + 1e-4);
    if (tb <= ta + 1e-6) {
      continue;
    }
    if (evalIsoTorusScaled(oS, dS, majorR, rOut, 0.5 * (ta + tb) * ls) > 2e-4) {
      continue;
    }
    let scanSteps: u32 = 24u;
    let dScan = (tb - ta) / f32(scanSteps);
    var tPrev = ta;
    var fPrev = evalLayerFieldOnly(kCore, oInst + tPrev * dInst);
    for (var sc: u32 = 1u; sc <= scanSteps; sc = sc + 1u) {
      let tCurr = select(ta + f32(sc) * dScan, tb, sc == scanSteps);
      let fCurr = evalLayerFieldOnly(kCore, oInst + tCurr * dInst);
      if (fPrev * fCurr <= 0.0) {
        let tHit = refineLayerHalley(kCore, oInst, dInst, tPrev, tCurr, fPrev, fCurr);
        let pHit = oInst + tHit * dInst;
        var keepHit = true;
        if (cutawayOn) {
          let thHit = evalMeridianTheta(kCore, pHit);
          if (isAngleInCutaway(thHit, cutMin, cutMax)) {
            keepHit = false;
          }
        }
        if (keepHit) {
          let fgHit = evalLayerFieldAndGrad(kCore, pHit);
          result.hit = 1u;
          result.tInst = tHit;
          result.isCutFace = 0u;
          result.normalInst = safeNormalize(fgHit.xyz);
          return result;
        }
      }
      tPrev = tCurr;
      fPrev = fCurr;
    }
  }
  return result;
}

fn hash2D(x: f32, z: f32) -> f32 {
  let ix = u32(i32(floor(x)) + 32768);
  let iz = u32(i32(floor(z)) + 32768);
  var h = ix * 374761393u + iz * 668265263u;
  h = (h ^ (h >> 13u)) * 1274126177u;
  h = h ^ (h >> 16u);
  return f32(h & 65535u) / 65536.0;
}

fn shadeSkyBackdrop(rayDir: vec3<f32>, _growthTime: f32) -> vec3<f32> {
  let elev = clamp(rayDir.y * 0.5 + 0.5, 0.0, 1.0);
  let az = atan2(rayDir.z, select(rayDir.x, 1e-12, abs(rayDir.x) < 1e-12 && abs(rayDir.z) < 1e-12));
  let neb = 0.5 + 0.5 * sin(az * 2.0 + rayDir.y * 4.5);
  var r = 0.018 + 0.032 * neb * (1.0 - elev);
  var g = 0.022 + 0.028 * (1.0 - elev);
  var b = 0.055 + 0.075 * neb * (1.0 - 0.4 * elev);

  let sx = floor(az * 28.0);
  let sy = floor(rayDir.y * 28.0);
  let fx = az * 28.0 - sx - 0.5;
  let fy = rayDir.y * 28.0 - sy - 0.5;
  let h = hash2D(sx, sy);
  if (h > 0.94) {
    let u = (h - 0.94) / 0.06;
    let glow = exp(-(fx * fx + fy * fy) * 45.0) * u * u * 0.95;
    r = r + glow;
    g = g + glow * 0.96;
    b = b + glow * 1.1;
  }
  return vec3<f32>(r, g, b);
}

fn shadeSoilHorizon(pSoil: vec3<f32>, tSoil: f32, _rayDir: vec3<f32>, _growthTime: f32) -> vec3<f32> {
  let sx = pSoil.x;
  let sz = pSoil.z;
  let dist = length(vec2<f32>(sx, sz));
  let phiVal: f32 = 1.61803398875;
  let neb1 = 0.5 + 0.5 * sin(sx * 0.72 + cos(sz * 0.54) * 1.8);
  let neb2 = 0.5 + 0.5 * cos(sz * 0.85 - sin(sx * 0.61) * 1.5);
  let ring = 0.5 + 0.5 * cos(dist * PI_VAL * phiVal);

  var r = 0.035 + 0.055 * neb1 + 0.028 * neb2 * ring;
  var g = 0.032 + 0.042 * neb2 + 0.034 * neb1 * ring;
  var b = 0.075 + 0.115 * (0.6 * neb1 + 0.4 * neb2);

  let gx = floor(sx * 7.0);
  let gz = floor(sz * 7.0);
  let fx = sx * 7.0 - gx - 0.5;
  let fz = sz * 7.0 - gz - 0.5;
  let h = hash2D(gx, gz);
  if (h > 0.86) {
    let starDist2 = fx * fx + fz * fz;
    let sparkle = exp(-starDist2 * 38.0) * ((h - 0.86) / 0.14);
    r = r + sparkle * 0.95;
    g = g + sparkle * 0.88;
    b = b + sparkle * 1.05;
  }

  let horizonFade = exp(-tSoil * 0.022);
  let skyBg = vec3<f32>(0.024, 0.028, 0.068);
  return skyBg + (vec3<f32>(r, g, b) - skyBg) * horizonFade;
}

fn shadeParenchyma(
  _pInst: vec3<f32>,
  normalWorld: vec3<f32>,
  layerIdx: u32,
  isCutFace: u32,
  rayDirWorld: vec3<f32>,
  beerSigma: f32
) -> vec3<f32> {
  let layer = uLayers[layerIdx];
  let n = safeNormalize(normalWorld);
  let lightDir = safeNormalize(vec3<f32>(0.55, 0.76, 0.35));
  let viewDir = -rayDirWorld;

  let ndotl = dot(n, lightDir);
  let halfLambert = 0.5 * ndotl + 0.5;
  let diff = halfLambert * halfLambert * 0.85 + max(0.0, ndotl) * 0.25;
  let halfVec = safeNormalize(lightDir + viewDir);
  let spec = pow(max(0.0, dot(n, halfVec)), 28.0) * 0.28;
  let fres = pow(1.0 - abs(dot(n, viewDir)), 3.0) * 0.22;

  let base = layer.tintMembrane.rgb;
  let roleTint = select(1.0, 1.12, isCutFace != 0u);
  let beer = exp(-beerSigma * 0.06 * f32(layerIdx));

  return clamp(vec3<f32>(
    base.x * (0.18 + 0.88 * diff) * roleTint * beer + spec + fres * 0.45,
    base.y * (0.20 + 0.86 * diff) * roleTint * beer + spec + fres * 0.65,
    base.z * (0.22 + 0.84 * diff) * roleTint * beer + spec + fres * 0.90
  ), vec3<f32>(0.0, 0.0, 0.0), vec3<f32>(1.0, 1.0, 1.0));
}

fn shadeMembraneLayer(
  layerIdx: u32,
  pInst: vec3<f32>,
  instRotor: vec4<f32>,
  rayDirWorld: vec3<f32>,
  _growthTime: f32
) -> vec4<f32> {
  let layer = uLayers[layerIdx];
  let majorR = layer.centerMajorR.w;
  let minorR = layer.radiiDeltaRole.x;
  let minorB = max(layer.radiiDeltaRole.y, 1e-6);
  let u = rotateQuatInv(layer.rotorQuat, pInst - layer.centerMajorR.xyz);
  let rho = sqrt(u.x * u.x + u.z * u.z + 1e-12);
  let qr = rho - majorR;
  let qy = (minorR / minorB) * u.y;
  let xSafe = select(u.x, 1e-12, abs(u.x) < 1e-12 && abs(u.z) < 1e-12);
  let qrSafe = select(qr, 1e-12, abs(qr) < 1e-12 && abs(qy) < 1e-12);
  let theta = atan2(u.z, xSafe);
  let psi = atan2(qy, qrSafe);

  let fg = evalLayerFieldAndGrad(layerIdx, pInst);
  let nWorld = safeNormalize(rotateQuatFwd(instRotor, fg.xyz));
  let lightDir = safeNormalize(vec3<f32>(0.55, 0.76, 0.35));
  let viewDir = -rayDirWorld;

  let cosTheta = abs(dot(nWorld, viewDir));
  let oneMinusV = clamp(1.0 - cosTheta, 0.0, 1.0);
  let f2 = oneMinusV * oneMinusV;
  let schlick = 0.04 + 0.96 * (f2 * f2 * oneMinusV);
  let diff = 0.35 + 0.65 * abs(dot(nWorld, lightDir));

  let phase = f32(layerIdx) * 0.65 + (1.0 - cosTheta) * 3.8 + 0.35 * sin(theta * 2.0 + psi);
  let irid = 0.5 + 0.5 * cos(phase + vec3<f32>(0.0, 2.0943951, 4.1887902));

  let base = layer.tintMembrane.rgb;
  let col = clamp(base * (diff * 0.7) + irid * (0.25 + 0.85 * schlick), vec3<f32>(0.0, 0.0, 0.0), vec3<f32>(1.0, 1.0, 1.0));
  let alphaMem = clamp(layer.tintMembrane.w * (0.48 + 1.35 * schlick), 0.05, 0.92);
  return vec4<f32>(col, alphaMem);
}

@compute @workgroup_size(8, 8, 1)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
  let width = uScene.countsFlags.x;
  let height = uScene.countsFlags.y;
  if (gid.x >= width || gid.y >= height) {
    return;
  }

  let layerCount = uScene.countsFlags.z;
  let flags = uScene.countsFlags.w;
  let diaphanousOn = (flags & 1u) != 0u;
  let cutawayOn = (flags & 2u) != 0u;
  let instCount = max(1u, flags >> 8u);

  let camPos = uScene.camPosFov.xyz;
  let tanHalfFov = max(uScene.camPosFov.w, 1e-4);
  let camRight = uScene.camRightTau.xyz;
  let tauPinch = uScene.camRightTau.w;
  let camUp = uScene.camUpBeta.xyz;
  let beta = max(uScene.camUpBeta.w, 1e-4);
  let camFwd = uScene.camFwdSigma.xyz;
  let beerSigma = max(uScene.camFwdSigma.w, 0.0);

  let cutMin = uScene.cutGrowthSoil.x;
  let cutMax = uScene.cutGrowthSoil.y;
  let growthTime = uScene.cutGrowthSoil.z;
  let soilY = uScene.cutGrowthSoil.w;

  let wf = f32(width);
  let hf = f32(height);
  let aspect = wf / max(1.0, hf);
  let ndcX = (2.0 * (f32(gid.x) + 0.5) / wf - 1.0) * aspect * tanHalfFov;
  let ndcY = (1.0 - 2.0 * (f32(gid.y) + 0.5) / hf) * tanHalfFov;
  let rayDirWorld = safeNormalize(camFwd + ndcX * camRight + ndcY * camUp);

  var tSoilWorld: f32 = BIG_T;
  if (rayDirWorld.y < -1e-4 && camPos.y > soilY) {
    let tCand = (soilY - camPos.y) / rayDirWorld.y;
    if (tCand > 0.0 && tCand < 220.0) {
      tSoilWorld = tCand;
    }
  }

  var tSolidWorld: f32 = BIG_T;
  var solidLayerIdx: u32 = 0u;
  var solidIsCut: u32 = 0u;
  var solidPosInst: vec3<f32> = vec3<f32>(0.0, 0.0, 0.0);
  var solidNormalWorld: vec3<f32> = vec3<f32>(0.0, 1.0, 0.0);

  let pairCount = layerCount / 2u;
  for (var instIdx: u32 = 0u; instIdx < instCount; instIdx = instIdx + 1u) {
    let inst = uInstances[instIdx];
    let instScale = max(inst.offsetScale.w, 1e-6);
    let invScale = 1.0 / instScale;
    let oInst = rotateQuatInv(inst.instRotor, (camPos - inst.offsetScale.xyz) * invScale);
    let dInst = rotateQuatInv(inst.instRotor, rayDirWorld);

    for (var m: u32 = 0u; m < pairCount; m = m + 1u) {
      let tLimitInst = min(tSolidWorld, tSoilWorld) * invScale;
      let pHit = traceParenchymaPair(
        2u * m,
        2u * m + 1u,
        oInst,
        dInst,
        tLimitInst,
        tauPinch,
        beta,
        cutawayOn,
        cutMin,
        cutMax
      );
      if (pHit.hit != 0u) {
        let tHitW = pHit.tInst * instScale;
        if (tHitW < tSolidWorld && tHitW < tSoilWorld) {
          tSolidWorld = tHitW;
          solidLayerIdx = select(2u * m + 1u, 2u * m, pHit.isCutFace != 0u);
          solidIsCut = pHit.isCutFace;
          solidPosInst = oInst + pHit.tInst * dInst;
          solidNormalWorld = safeNormalize(rotateQuatFwd(inst.instRotor, pHit.normalInst));
        }
      }
    }

    // Odd innermost layer (SHELL_ROLE.ELEMENTAL) renders via diaphanous membrane pass
  }

  var bgRgb: vec3<f32>;
  if (tSolidWorld < tSoilWorld && tSolidWorld < BIG_T) {
    bgRgb = shadeParenchyma(solidPosInst, solidNormalWorld, solidLayerIdx, solidIsCut, rayDirWorld, beerSigma);
  } else if (tSoilWorld < BIG_T) {
    bgRgb = shadeSoilHorizon(camPos + tSoilWorld * rayDirWorld, tSoilWorld, rayDirWorld, growthTime);
  } else {
    bgRgb = shadeSkyBackdrop(rayDirWorld, growthTime);
  }

  var resultRgb: vec3<f32> = bgRgb;

  if (diaphanousOn && layerCount > 0u) {
    var hitT: array<f32, 48>;
    var hitPack: array<u32, 48>;
    var hitCount: u32 = 0u;
    let tCutoffWorld = min(tSolidWorld, tSoilWorld);

    for (var instIdx: u32 = 0u; instIdx < instCount; instIdx = instIdx + 1u) {
      let inst = uInstances[instIdx];
      let instScale = max(inst.offsetScale.w, 1e-6);
      let invScale = 1.0 / instScale;
      let oInst = rotateQuatInv(inst.instRotor, (camPos - inst.offsetScale.xyz) * invScale);
      let dInst = rotateQuatInv(inst.instRotor, rayDirWorld);
      let tCutoffInst = tCutoffWorld * invScale;
      let baseLayer = uLayers[0u];

      for (var k: u32 = 0u; k < layerCount; k = k + 1u) {
        let layer = uLayers[k];
        let majorR = layer.centerMajorR.w;
        let minorR = layer.radiiDeltaRole.x;
        let minorB = max(layer.radiiDeltaRole.y, 1e-6);
        let deltaMax = max(layer.radiiDeltaRole.z, 0.0);
        let rOut = minorR + deltaMax + 1e-4;

        let oLoc = rotateQuatInv(layer.rotorQuat, oInst - layer.centerMajorR.xyz);
        let dLoc = rotateQuatInv(layer.rotorQuat, dInst);
        let sb = minorR / minorB;
        let oS = vec3<f32>(oLoc.x, sb * oLoc.y, oLoc.z);
        let dSRaw = vec3<f32>(dLoc.x, sb * dLoc.y, dLoc.z);
        let ls = length(dSRaw);
        if (ls < 1e-10) {
          continue;
        }
        let dS = dSRaw / ls;

        let rBound = majorR + rOut;
        let bs = dot(oS, dS);
        let cs = dot(oS, oS) - rBound * rBound;
        let discS = bs * bs - cs;
        if (discS < 0.0) {
          continue;
        }
        let sdS = sqrt(discS);
        let sSphHi = -bs + sdS;
        let sSphLo = max(0.0, -bs - sdS);
        if (sSphHi <= 0.0 || sSphLo / ls >= tCutoffInst) {
          continue;
        }

        let qOut = solveFerrariIsoTorusQuartic(oS, dS, majorR, rOut);
        var outR: array<f32, 4>;
        outR[0] = qOut.r0;
        outR[1] = qOut.r1;
        outR[2] = qOut.r2;
        outR[3] = qOut.r3;

        var segPts: array<f32, 6>;
        segPts[0] = 0.0;
        var spCount: u32 = 1u;
        for (var ri: u32 = 0u; ri < qOut.count; ri = ri + 1u) {
          let tr = outR[ri] / ls;
          if (tr > 1e-5 && tr < tCutoffInst) {
            segPts[spCount] = tr;
            spCount = spCount + 1u;
          }
        }
        let tCapMem = min(tCutoffInst, sSphHi / ls);
        if (spCount == 1u) {
          let tMidCheck = 0.5 * tCapMem;
          if (evalIsoTorusScaled(oS, dS, majorR, rOut, tMidCheck * ls) <= 1e-4) {
            segPts[1] = tCapMem;
            spCount = 2u;
          } else {
            continue;
          }
        } else {
          let lastMemPt = segPts[spCount - 1u];
          if (lastMemPt + 1e-5 < tCapMem) {
            let tailMemMid = 0.5 * (lastMemPt + tCapMem);
            if (evalIsoTorusScaled(oS, dS, majorR, rOut, tailMemMid * ls) <= 1e-4) {
              segPts[spCount] = tCapMem;
              spCount = spCount + 1u;
            }
          }
        }

        let hasInner = minorR > deltaMax + 2e-4;
        var qIn: QuarticRoots;
        var inR: array<f32, 4>;
        let rIn = max(1e-4, minorR - deltaMax - 1e-4);
        if (hasInner) {
          qIn = solveFerrariIsoTorusQuartic(oS, dS, majorR, rIn);
          inR[0] = qIn.r0;
          inR[1] = qIn.r1;
          inR[2] = qIn.r2;
          inR[3] = qIn.r3;
        }

        let packVal = (instIdx << 16u) | k;

        for (var si: u32 = 0u; si + 1u < spCount; si = si + 1u) {
          let ta = max(1e-5, segPts[si] - 1e-4);
          let tb = min(tCutoffInst, segPts[si + 1u] + 1e-4);
          if (tb <= ta + 1e-6) {
            continue;
          }
          if (evalIsoTorusScaled(oS, dS, majorR, rOut, 0.5 * (ta + tb) * ls) > 2e-4) {
            continue;
          }

          var subPts: array<f32, 6>;
          subPts[0] = ta;
          var subCount: u32 = 1u;
          if (hasInner) {
            for (var ji: u32 = 0u; ji < qIn.count; ji = ji + 1u) {
              let tInR = inR[ji] / ls;
              if (tInR > ta + 1e-5 && tInR < tb - 1e-5) {
                subPts[subCount] = tInR;
                subCount = subCount + 1u;
              }
            }
          }
          subPts[subCount] = tb;
          subCount = subCount + 1u;

          for (var wi: u32 = 0u; wi + 1u < subCount; wi = wi + 1u) {
            let sa = max(1e-5, subPts[wi] - 1e-4);
            let sb2 = min(tCutoffInst, subPts[wi + 1u] + 1e-4);
            if (sb2 <= sa + 1e-6) {
              continue;
            }
            if (hasInner) {
              if (evalIsoTorusScaled(oS, dS, majorR, rIn, 0.5 * (sa + sb2) * ls) < -2e-4) {
                continue;
              }
            }

            let scanSteps: u32 = select(24u, 16u, hasInner);
            let dScan = (sb2 - sa) / f32(scanSteps);
            var tPrev = sa;
            var fPrev = evalLayerFieldOnly(k, oInst + tPrev * dInst);
            for (var sc: u32 = 1u; sc <= scanSteps; sc = sc + 1u) {
              let tCurr = select(sa + f32(sc) * dScan, sb2, sc == scanSteps);
              let fCurr = evalLayerFieldOnly(k, oInst + tCurr * dInst);
              if (fPrev * fCurr <= 0.0) {
                let tRootInst = refineLayerHalley(k, oInst, dInst, tPrev, tCurr, fPrev, fCurr);
                let pRootInst = oInst + tRootInst * dInst;
                var keepHit = true;
                if (cutawayOn) {
                  let uRoot = rotateQuatInv(baseLayer.rotorQuat, pRootInst - baseLayer.centerMajorR.xyz);
                  let thRoot = atan2(uRoot.z, select(uRoot.x, 1e-12, abs(uRoot.x) < 1e-12 && abs(uRoot.z) < 1e-12));
                  if (isAngleInCutaway(thRoot, cutMin, cutMax)) {
                    keepHit = false;
                  }
                }
                if (keepHit) {
                  let tRootWorld = tRootInst * instScale;
                  if (tRootWorld > 1e-5 && tRootWorld < tCutoffWorld) {
                    var dup = false;
                    for (var chk: u32 = 0u; chk < hitCount; chk = chk + 1u) {
                      if (hitPack[chk] == packVal && abs(hitT[chk] - tRootWorld) < 1e-3) {
                        dup = true;
                        break;
                      }
                    }
                    if (!dup && (hitCount < MAX_MEMBRANE_HITS || tRootWorld < hitT[MAX_MEMBRANE_HITS - 1u])) {
                      let limit = min(hitCount, MAX_MEMBRANE_HITS - 1u);
                      var insPos: u32 = limit;
                      while (insPos > 0u && hitT[insPos - 1u] > tRootWorld) {
                        hitT[insPos] = hitT[insPos - 1u];
                        hitPack[insPos] = hitPack[insPos - 1u];
                        insPos = insPos - 1u;
                      }
                      hitT[insPos] = tRootWorld;
                      hitPack[insPos] = packVal;
                      if (hitCount < MAX_MEMBRANE_HITS) {
                        hitCount = hitCount + 1u;
                      }
                    }
                  }
                }
              }
              tPrev = tCurr;
              fPrev = fCurr;
            }
          }
        }
      }
    }

    if (hitCount > 0u) {
      var accumRgb = vec3<f32>(0.0, 0.0, 0.0);
      var transmittance: f32 = 1.0;

      for (var hi: u32 = 0u; hi < hitCount; hi = hi + 1u) {
        let th = hitT[hi];
        if (th > tCutoffWorld + 1e-4) {
          break;
        }
        let packedId = hitPack[hi];
        let hInstIdx = packedId >> 16u;
        let hLayerIdx = packedId & 65535u;
        let hInst = uInstances[hInstIdx];
        let invScale = 1.0 / max(hInst.offsetScale.w, 1e-6);
        let pWorld = camPos + th * rayDirWorld;
        let pInst = rotateQuatInv(hInst.instRotor, (pWorld - hInst.offsetScale.xyz) * invScale);

        let shaded = shadeMembraneLayer(hLayerIdx, pInst, hInst.instRotor, rayDirWorld, growthTime);
        accumRgb = accumRgb + transmittance * shaded.w * shaded.rgb;
        transmittance = transmittance * (1.0 - shaded.w);
        if (transmittance < 0.01) {
          break;
        }
      }
      resultRgb = clamp(accumRgb + transmittance * bgRgb, vec3<f32>(0.0, 0.0, 0.0), vec3<f32>(1.0, 1.0, 1.0));
    }
  }

  let outClamped = clamp(resultRgb, vec3<f32>(0.0, 0.0, 0.0), vec3<f32>(1.0, 1.0, 1.0));
  let r8 = u32(clamp(outClamped.x * 255.0 + 0.5, 0.0, 255.0));
  let g8 = u32(clamp(outClamped.y * 255.0 + 0.5, 0.0, 255.0));
  let b8 = u32(clamp(outClamped.z * 255.0 + 0.5, 0.0, 255.0));
  let pixelIdx = gid.y * width + gid.x;
  outRgba[pixelIdx] = r8 | (g8 << 8u) | (b8 << 16u) | (255u << 24u);
}
    
