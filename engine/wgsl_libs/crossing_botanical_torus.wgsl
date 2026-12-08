// Crossing Botanical Torus WebGPU Compute Raymarcher

struct SceneUniforms {
  camPosFov: vec4<f32>,
  camRightAspect: vec4<f32>,
  camUpMaxT: vec4<f32>,
  camFwdCut: vec4<f32>,
  dimsCounts: vec4<u32>,
  renderOpts: vec4<f32>,
};

struct OrganNodeGpu {
  centerA_R: vec4<f32>,
  quatA: vec4<f32>,
  radiiA: vec4<f32>,
  centerB_R: vec4<f32>,
  quatB: vec4<f32>,
  radiiB: vec4<f32>,
  sectorSpan: vec4<f32>,
  albedoRole: vec4<f32>,
};

struct InstanceXformGpu {
  offsetScale: vec4<f32>,
  rotorQuat: vec4<f32>,
};

struct SceneEval {
  dist: f32,
  nodeIdx: u32,
  instIdx: u32,
};

struct RayHit {
  found: bool,
  tHit: f32,
  pos: vec3<f32>,
  nodeIdx: u32,
  instIdx: u32,
};

struct SoilSegment {
  scatterRgb: vec3<f32>,
  trans: f32,
};

@group(0) @binding(0) var<uniform> uScene: SceneUniforms;
@group(0) @binding(1) var<storage, read> uNodes: array<OrganNodeGpu>;
@group(0) @binding(2) var<storage, read> uInstances: array<InstanceXformGpu>;
@group(0) @binding(3) var<storage, read_write> outPixels: array<u32>;

fn pcgHashU32(x: u32, y: u32, z: u32) -> u32 {
  var h: u32 = x * 0x9E3779B1u + y * 0x85EBCA77u + z * 0xC2B2AE3Du;
  h = h ^ (h >> 16u);
  h = h * 0x7FEB352Du;
  h = h ^ (h >> 15u);
  h = h * 0x846CA68Bu;
  return h ^ (h >> 16u);
}

fn smaxTau(a: f32, b: f32, tau: f32) -> f32 {
  let diff: f32 = abs(a - b);
  let width: f32 = abs(tau);
  let hi: f32 = max(diff, width);
  let lo: f32 = min(diff, width);
  var hyp: f32 = 0.0;
  if (hi > 1e-12) {
    let ratio: f32 = lo / hi;
    hyp = hi * sqrt(1.0 + ratio * ratio);
  }
  return 0.5 * (a + b + hyp);
}

fn normalizeQuat(q: vec4<f32>) -> vec4<f32> {
  let lenSq: f32 = dot(q, q);
  if (lenSq < 1e-12) {
    return vec4<f32>(0.0, 0.0, 0.0, 1.0);
  }
  return q * inverseSqrt(lenSq);
}

fn quatRotate(q: vec4<f32>, v: vec3<f32>) -> vec3<f32> {
  let t: vec3<f32> = 2.0 * cross(q.xyz, v);
  return v + q.w * t + cross(q.xyz, t);
}

fn quatRotateInv(q: vec4<f32>, v: vec3<f32>) -> vec3<f32> {
  let negAxis: vec3<f32> = -q.xyz;
  let t: vec3<f32> = 2.0 * cross(negAxis, v);
  return v + q.w * t + cross(negAxis, t);
}

fn cassiniHarmonicOrder(cassiniIdx: u32) -> f32 {
  let primes = array<u32, 5>(47u, 25u, 13u, 89u, 233u);
  let pVal: u32 = primes[cassiniIdx % 5u];
  return f32((pVal % 5u) + 2u);
}

fn evalTorusLocal(
  u: vec3<f32>,
  majorR: f32,
  minorR: f32,
  poloidalB: f32,
  torsionKappa: f32,
  cassiniAmp: f32,
  cassiniPhase: f32,
  nHarm: f32
) -> f32 {
  var wx: f32 = u.x;
  let wy: f32 = u.y;
  var wz: f32 = u.z;

  if (abs(torsionKappa) > 1e-7) {
    let ang: f32 = torsionKappa * u.y;
    let ca: f32 = cos(ang);
    let sa: f32 = sin(ang);
    let coilAmp: f32 = (0.072 * torsionKappa) / (1.0 + 0.55 * abs(torsionKappa));
    let coilFreq: f32 = 9.6;
    wx = u.x * ca - u.z * sa + coilAmp * (cos(coilFreq * u.y) - 1.0);
    wz = u.x * sa + u.z * ca + coilAmp * sin(coilFreq * u.y);
  }

  let rho: f32 = sqrt(wx * wx + wz * wz + 1e-12);
  var rEff: f32 = minorR;
  if (abs(cassiniAmp) > 1e-7) {
    let theta: f32 = atan2(wz, wx);
    rEff = max(1e-6, minorR * (1.0 + cassiniAmp * cos(nHarm * theta + cassiniPhase)));
  }

  let safeR: f32 = max(rEff, 1e-6);
  let safeB: f32 = max(poloidalB, 1e-6);
  let rScale: f32 = min(minorR, safeB);
  let xi: f32 = (rho - majorR) / safeR;
  let eta: f32 = wy / safeB;
  let qNorm: f32 = sqrt(xi * xi + eta * eta + 1e-12);
  return rScale * (qNorm - 1.0);
}

fn evalFourChamberField(fa: f32, fb: f32, chamberKind: i32, softTau: f32) -> f32 {
  if (chamberKind == 0) {
    return smaxTau(fa, fb, softTau);
  }
  if (chamberKind == 2) {
    return smaxTau(-fa, fb, softTau);
  }
  if (chamberKind == 3) {
    return smaxTau(-fa, -fb, softTau);
  }
  return smaxTau(fa, -fb, softTau);
}

struct NodeToriEval {
  fa: f32,
  fb: f32,
  uTwX: f32,
  uTwZ: f32,
  uNY: f32,
  uBX: f32,
  uBY: f32,
  uBZ: f32,
};

struct ManifoldEval {
  absDist: f32,
  signedDist: f32,
  nodeIdx: u32,
  instIdx: u32,
  shellType: u32,
  gridTerm: f32,
};

fn evalNodeTori(node: OrganNodeGpu, rootOrd: u32, p: vec3<f32>) -> NodeToriEval {
  let centerA: vec3<f32> = node.centerA_R.xyz;
  let majorRA: f32 = node.centerA_R.w;
  let qA: vec4<f32> = normalizeQuat(node.quatA);
  let minorRA: f32 = max(node.radiiA.x, 1e-6);
  let poloidalBA: f32 = max(node.radiiA.y, 1e-6);
  let torsionKappaA: f32 = node.radiiA.z;
  let omegaTwist: f32 = node.radiiA.w;

  let centerB: vec3<f32> = node.centerB_R.xyz;
  let majorRB: f32 = node.centerB_R.w;
  let qB: vec4<f32> = normalizeQuat(node.quatB);
  let minorRB: f32 = max(node.radiiB.x, 1e-6);
  let poloidalBB: f32 = max(node.radiiB.y, 1e-6);

  let packedInt: i32 = i32(floor(node.albedoRole.w + 1e-5));
  let roleId: u32 = u32(packedInt & 7);

  let uN: vec3<f32> = quatRotateInv(qA, p - centerA);
  var uTw: vec3<f32> = uN;
  var pTw: vec3<f32> = p;
  if (abs(omegaTwist) > 1e-7) {
    let tw: f32 = omegaTwist * uN.y;
    let cTw: f32 = cos(tw);
    let sTw: f32 = sin(tw);
    uTw = vec3<f32>(uN.x * cTw - uN.z * sTw, uN.y, uN.x * sTw + uN.z * cTw);
    pTw = centerA + quatRotate(qA, uTw);
  }

  let uB: vec3<f32> = quatRotateInv(qB, pTw - centerB);

  var cassiniAmp: f32 = 0.0;
  var cassiniPhase: f32 = 0.0;
  var nHarm: f32 = 4.0;
  if (roleId == 3u) {
    if (rootOrd == 0u) {
      cassiniAmp = 0.055;
      cassiniPhase = 0.2;
      nHarm = 4.0;
    } else {
      let rIdx: u32 = rootOrd - 1u;
      cassiniAmp = 0.065;
      cassiniPhase = f32(rIdx) * 0.7;
      nHarm = cassiniHarmonicOrder(rIdx);
    }
  }

  let fa: f32 = evalTorusLocal(uTw, majorRA, minorRA, poloidalBA, torsionKappaA, cassiniAmp, cassiniPhase, nHarm);
  let fb: f32 = evalTorusLocal(uB, majorRB, minorRB, poloidalBB, 0.0, 0.0, 0.0, 2.0);
  return NodeToriEval(fa, fb, uTw.x, uTw.z, uN.y, uB.x, uB.y, uB.z);
}

fn evalOrganNodeField(node: OrganNodeGpu, rootOrd: u32, p: vec3<f32>, collarY: f32) -> f32 {
  let chamberKind: i32 = i32(round(node.radiiB.z));
  let softTau: f32 = max(node.radiiB.w, 1e-4);

  let packedMeta: f32 = node.albedoRole.w;
  let packedInt: i32 = i32(floor(packedMeta + 1e-5));
  let taperWeight: f32 = clamp(packedMeta - f32(packedInt), 0.0, 0.95);
  let roleId: u32 = u32(packedInt & 7);
  let isSubRoot: bool = (packedInt & 16) != 0;
  let isAerial: bool = !isSubRoot && ((packedInt & 8) != 0);

  let tori: NodeToriEval = evalNodeTori(node, rootOrd, p);
  var fieldVal: f32 = evalFourChamberField(tori.fa, tori.fb, chamberKind, softTau);

  let spanMin: f32 = node.sectorSpan.z;
  let spanMax: f32 = node.sectorSpan.w;
  if (taperWeight > 1e-6) {
    let midY: f32 = 0.5 * (spanMin + spanMax);
    let halfSpan: f32 = max(0.5 * (spanMax - spanMin), 0.05);
    let sNorm: f32 = (tori.uNY - midY) / halfSpan;
    let s2: f32 = sNorm * sNorm;
    fieldVal = fieldVal + taperWeight * (0.035 * s2 + 0.02 * s2 * s2);
  }

  let sectorCenterRad: f32 = node.sectorSpan.x;
  let sectorHalfRad: f32 = node.sectorSpan.y;
  let rhoN: f32 = sqrt(tori.uTwX * tori.uTwX + tori.uTwZ * tori.uTwZ + 1e-12);
  let wAz: f32 = rhoN * cos(sectorHalfRad) - (tori.uTwX * cos(sectorCenterRad) + tori.uTwZ * sin(sectorCenterRad));
  let wAx: f32 = smaxTau(spanMin - tori.uNY, tori.uNY - spanMax, 0.015);

  fieldVal = smaxTau(smaxTau(fieldVal, wAz, 0.012), wAx, 0.012);

  let relY: f32 = p.y - collarY;
  if (isAerial) {
    fieldVal = smaxTau(fieldVal, -relY - 0.015, 0.01);
  } else if (isSubRoot) {
    fieldVal = smaxTau(fieldVal, relY - 0.015, 0.01);
  }

  return fieldVal;
}

fn evalManifoldShellNearest(pWorld: vec3<f32>) -> ManifoldEval {
  let nodeCount: u32 = uScene.dimsCounts.z;
  let instCount: u32 = max(uScene.dimsCounts.w, 1u);

  var bestAbs: f32 = 1e6;
  var bestSigned: f32 = 1e6;
  var bestNode: u32 = 0u;
  var bestInst: u32 = 0u;
  var bestType: u32 = 0u;
  var bestGrid: f32 = 0.0;

  for (var ii: u32 = 0u; ii < instCount; ii = ii + 1u) {
    var pInst: vec3<f32> = pWorld;
    var instScale: f32 = 1.0;
    if (uScene.dimsCounts.w > 0u) {
      let inst: InstanceXformGpu = uInstances[ii];
      instScale = max(inst.offsetScale.w, 1e-4);
      let qInst: vec4<f32> = normalizeQuat(inst.rotorQuat);
      pInst = quatRotateInv(qInst, (pWorld - inst.offsetScale.xyz) / instScale);
    }

    var rootOrd: u32 = 0u;
    for (var ni: u32 = 0u; ni < nodeCount; ni = ni + 1u) {
      let nd: OrganNodeGpu = uNodes[ni];
      let packedInt: i32 = i32(floor(nd.albedoRole.w + 1e-5));
      let roleId: u32 = u32(packedInt & 7);
      let curRootOrd: u32 = rootOrd;
      if (roleId == 3u) {
        rootOrd = rootOrd + 1u;
      }
      if (roleId == 6u && nd.centerA_R.w < 0.045) {
        continue;
      }

      let tori: NodeToriEval = evalNodeTori(nd, curRootOrd, pInst);
      let majorRA: f32 = nd.centerA_R.w;
      if (majorRA >= 0.045) {
        let absA: f32 = abs(tori.fa) * instScale;
        if (absA < bestAbs) {
          let thA: f32 = atan2(tori.uTwZ, tori.uTwX);
          let rhoA: f32 = sqrt(tori.uTwX * tori.uTwX + tori.uTwZ * tori.uTwZ + 1e-12);
          let phA: f32 = atan2(tori.uNY, rhoA - majorRA);
          bestAbs = absA;
          bestSigned = tori.fa * instScale;
          bestNode = ni;
          bestInst = ii;
          bestType = 0u;
          bestGrid = max(pow(abs(cos(6.0 * thA)), 26.0), pow(abs(cos(4.0 * phA)), 26.0));
        }
      }

      let majorRB: f32 = nd.centerB_R.w;
      if (majorRB >= 0.045) {
        let absB: f32 = abs(tori.fb) * instScale;
        if (absB < bestAbs) {
          let thB: f32 = atan2(tori.uBZ, tori.uBX);
          let rhoB: f32 = sqrt(tori.uBX * tori.uBX + tori.uBZ * tori.uBZ + 1e-12);
          let phB: f32 = atan2(tori.uBY, rhoB - majorRB);
          bestAbs = absB;
          bestSigned = tori.fb * instScale;
          bestNode = ni;
          bestInst = ii;
          bestType = 1u;
          bestGrid = max(pow(abs(cos(6.0 * thB)), 26.0), pow(abs(cos(4.0 * phB)), 26.0));
        }
      }
    }
  }

  return ManifoldEval(bestAbs, bestSigned, bestNode, bestInst, bestType, bestGrid);
}

fn evalSingleManifoldSigned(nodeIdx: u32, instIdx: u32, shellType: u32, pWorld: vec3<f32>) -> f32 {
  var pInst: vec3<f32> = pWorld;
  var instScale: f32 = 1.0;
  if (uScene.dimsCounts.w > 0u) {
    let inst: InstanceXformGpu = uInstances[instIdx];
    instScale = max(inst.offsetScale.w, 1e-4);
    let qInst: vec4<f32> = normalizeQuat(inst.rotorQuat);
    pInst = quatRotateInv(qInst, (pWorld - inst.offsetScale.xyz) / instScale);
  }
  var rootOrd: u32 = 0u;
  for (var ni: u32 = 0u; ni < nodeIdx; ni = ni + 1u) {
    let ndPre: OrganNodeGpu = uNodes[ni];
    let rPre: u32 = u32(i32(floor(ndPre.albedoRole.w + 1e-5)) & 7);
    if (rPre == 3u) {
      rootOrd = rootOrd + 1u;
    }
  }
  let nd: OrganNodeGpu = uNodes[nodeIdx];
  let tori: NodeToriEval = evalNodeTori(nd, rootOrd, pInst);
  let rawD: f32 = select(tori.fb, tori.fa, shellType == 0u);
  return rawD * instScale;
}

fn computeManifoldShellNormal(pWorld: vec3<f32>, nodeIdx: u32, instIdx: u32, shellType: u32) -> vec3<f32> {
  let eps: f32 = 0.0015;
  let dx: f32 = evalSingleManifoldSigned(nodeIdx, instIdx, shellType, pWorld + vec3<f32>(eps, 0.0, 0.0))
    - evalSingleManifoldSigned(nodeIdx, instIdx, shellType, pWorld - vec3<f32>(eps, 0.0, 0.0));
  let dy: f32 = evalSingleManifoldSigned(nodeIdx, instIdx, shellType, pWorld + vec3<f32>(0.0, eps, 0.0))
    - evalSingleManifoldSigned(nodeIdx, instIdx, shellType, pWorld - vec3<f32>(0.0, eps, 0.0));
  let dz: f32 = evalSingleManifoldSigned(nodeIdx, instIdx, shellType, pWorld + vec3<f32>(0.0, 0.0, eps))
    - evalSingleManifoldSigned(nodeIdx, instIdx, shellType, pWorld - vec3<f32>(0.0, 0.0, eps));
  let g: vec3<f32> = vec3<f32>(dx, dy, dz);
  let lenSq: f32 = dot(g, g);
  if (lenSq < 1e-18) {
    return vec3<f32>(0.0, 1.0, 0.0);
  }
  return g * inverseSqrt(lenSq);
}

fn shadeManifoldShell(rawNrm: vec3<f32>, rayDir: vec3<f32>, shellType: u32, gridTerm: f32, opBase: f32) -> vec4<f32> {
  let viewDir: vec3<f32> = -rayDir;
  let ndotvSigned: f32 = dot(rawNrm, viewDir);
  let nrm: vec3<f32> = rawNrm * select(1.0, -1.0, ndotvSigned < 0.0);
  let ndotv: f32 = clamp(abs(ndotvSigned), 0.0, 1.0);
  let fres: f32 = (1.0 - ndotv) * (1.0 - ndotv);
  let l1: vec3<f32> = vec3<f32>(0.483, 0.765, 0.426);
  let ndotl: f32 = max(0.0, dot(nrm, l1));

  let baseA: vec3<f32> = mix(vec3<f32>(0.12, 0.78, 0.92), vec3<f32>(0.68, 1.0, 0.98), 0.78 * gridTerm);
  let baseB: vec3<f32> = mix(vec3<f32>(0.96, 0.48, 0.22), vec3<f32>(1.0, 0.88, 0.52), 0.78 * gridTerm);
  let tint: vec3<f32> = select(baseB, baseA, shellType == 0u);
  let surfRgb: vec3<f32> = tint * (0.58 + 0.42 * ndotl) + vec3<f32>(0.26) * fres;
  let rawA: f32 = clamp(opBase * (0.08 + 0.92 * fres + 0.72 * gridTerm), 0.02, 0.58);
  let qA: f32 = round(rawA * 255.0) / 255.0;
  return vec4<f32>(surfRgb, qA);
}

fn evalSceneNearest(pWorld: vec3<f32>) -> SceneEval {
  let nodeCount: u32 = uScene.dimsCounts.z;
  let instCount: u32 = max(uScene.dimsCounts.w, 1u);
  let cutawayOn: bool = (i32(round(uScene.renderOpts.y)) & 1) != 0;
  let collarY: f32 = uScene.renderOpts.z;

  var negUnion: f32 = -1e6;
  var bestDist: f32 = 1e6;
  var bestNode: u32 = 0u;
  var bestInst: u32 = 0u;

  for (var ii: u32 = 0u; ii < instCount; ii = ii + 1u) {
    var pInst: vec3<f32> = pWorld;
    var instScale: f32 = 1.0;
    if (uScene.dimsCounts.w > 0u) {
      let inst: InstanceXformGpu = uInstances[ii];
      instScale = max(inst.offsetScale.w, 1e-4);
      let qInst: vec4<f32> = normalizeQuat(inst.rotorQuat);
      pInst = quatRotateInv(qInst, (pWorld - inst.offsetScale.xyz) / instScale);
    }

    var instNeg: f32 = -1e6;
    var rootOrd: u32 = 0u;
    for (var ni: u32 = 0u; ni < nodeCount; ni = ni + 1u) {
      let nd: OrganNodeGpu = uNodes[ni];
      let packedInt: i32 = i32(floor(nd.albedoRole.w + 1e-5));
      let roleId: u32 = u32(packedInt & 7);
      let dLocal: f32 = evalOrganNodeField(nd, rootOrd, pInst, collarY);
      if (roleId == 3u) {
        rootOrd = rootOrd + 1u;
      }
      let scaledNodeDist: f32 = dLocal * instScale;
      if (scaledNodeDist < bestDist) {
        bestDist = scaledNodeDist;
        bestNode = ni;
        bestInst = ii;
      }
      if (ni == 0u) {
        instNeg = -dLocal;
      } else {
        instNeg = smaxTau(instNeg, -dLocal, 0.010);
      }
    }

    var dInst: f32 = -instNeg * instScale;
    if (cutawayOn) {
      dInst = smaxTau(dInst, min(pInst.x, pInst.z) * instScale, 0.005);
    }
    if (ii == 0u) {
      negUnion = -dInst;
    } else {
      negUnion = smaxTau(negUnion, -dInst, 0.010);
    }
  }

  return SceneEval(-negUnion, bestNode, bestInst);
}

fn evalSceneDist(pWorld: vec3<f32>) -> f32 {
  return evalSceneNearest(pWorld).dist;
}

fn computeSceneNormal(pWorld: vec3<f32>) -> vec3<f32> {
  let eps: f32 = 0.001;
  let dx: f32 = evalSceneDist(pWorld + vec3<f32>(eps, 0.0, 0.0)) - evalSceneDist(pWorld - vec3<f32>(eps, 0.0, 0.0));
  let dy: f32 = evalSceneDist(pWorld + vec3<f32>(0.0, eps, 0.0)) - evalSceneDist(pWorld - vec3<f32>(0.0, eps, 0.0));
  let dz: f32 = evalSceneDist(pWorld + vec3<f32>(0.0, 0.0, eps)) - evalSceneDist(pWorld - vec3<f32>(0.0, 0.0, eps));
  let g: vec3<f32> = vec3<f32>(dx, dy, dz);
  let lenSq: f32 = dot(g, g);
  if (lenSq < 1e-18) {
    return vec3<f32>(0.0, 1.0, 0.0);
  }
  return g * inverseSqrt(lenSq);
}

fn evalSkyBackdrop(rayOrigin: vec3<f32>, rayDir: vec3<f32>, collarY: f32) -> vec3<f32> {
  let yFar: f32 = rayOrigin.y + rayDir.y * 3.5;
  var bgRgb: vec3<f32> = vec3<f32>(0.0, 0.0, 0.0);
  if (yFar >= collarY) {
    let tSky: f32 = clamp(0.35 + 1.15 * rayDir.y, 0.0, 1.0);
    bgRgb = vec3<f32>(0.06 + 0.05 * tSky, 0.09 + 0.07 * tSky, 0.13 + 0.09 * tSky);
  } else {
    let depth: f32 = clamp((collarY - yFar) * 0.8, 0.0, 1.0);
    let atten: f32 = 1.0 - 0.45 * depth;
    bgRgb = vec3<f32>(0.055 * atten, 0.042 * atten, 0.032 * atten);
  }
  let lineGlow: f32 = exp(-abs(yFar - collarY) * 42.0) * 0.35;
  return bgRgb * (1.0 - lineGlow) + vec3<f32>(0.72, 0.58, 0.28) * lineGlow;
}

fn applyRhizotronSoil(
  ro: vec3<f32>,
  rd: vec3<f32>,
  tStart: f32,
  tEnd: f32,
  collarY: f32,
  soilDensity: f32,
  baseRgb: vec3<f32>
) -> vec3<f32> {
  if (tEnd <= tStart + 1e-5) {
    return baseRgb;
  }
  var sub0: f32 = tStart;
  var sub1: f32 = tEnd;
  let y0: f32 = ro.y + rd.y * tStart;
  let y1: f32 = ro.y + rd.y * tEnd;
  if (y0 >= collarY && y1 >= collarY) {
    return baseRgb;
  }

  var crossedCollar: bool = false;
  if (abs(rd.y) > 1e-7) {
    let tCollar: f32 = (collarY - ro.y) / rd.y;
    if (tCollar >= tStart && tCollar <= tEnd) {
      let cx: f32 = ro.x + rd.x * tCollar;
      let cz: f32 = ro.z + rd.z * tCollar;
      if (abs(cx) < 1.55 && abs(cz) < 1.55) {
        crossedCollar = true;
      }
      if (y0 >= collarY) {
        sub0 = tCollar;
      } else {
        sub1 = tCollar;
      }
    }
  }

  let subDist: f32 = min(2.6, max(0.0, sub1 - sub0));
  if (subDist <= 1e-5) {
    return baseRgb;
  }

  let transSoil: f32 = exp(-soilDensity * subDist);
  var glintRgb: vec3<f32> = vec3<f32>(0.0, 0.0, 0.0);
  let dt: f32 = (sub1 - sub0) / 8.0;

  for (var sIdx: u32 = 0u; sIdx < 8u; sIdx = sIdx + 1u) {
    let ts: f32 = sub0 + (f32(sIdx) + 0.5) * dt;
    let sp: vec3<f32> = ro + rd * ts;
    if (abs(sp.x) < 1.45 && abs(sp.z) < 1.45 && sp.y > -1.25 && sp.y < collarY) {
      let gp: vec3<f32> = sp * 18.0;
      let cellF: vec3<f32> = floor(gp);
      let ix: u32 = bitcast<u32>(i32(cellF.x));
      let iy: u32 = bitcast<u32>(i32(cellF.y));
      let iz: u32 = bitcast<u32>(i32(cellF.z));
      let hVal: u32 = pcgHashU32(ix, iy, iz);
      if ((hVal & 255u) < 28u) {
        let jx: f32 = (f32((hVal >> 8u) & 255u) / 255.0) * 0.6 + 0.2;
        let jy: f32 = (f32((hVal >> 16u) & 255u) / 255.0) * 0.6 + 0.2;
        let jz: f32 = (f32((hVal >> 24u) & 255u) / 255.0) * 0.6 + 0.2;
        let dp: vec3<f32> = (gp - cellF) - vec3<f32>(jx, jy, jz);
        let r2: f32 = dot(dp, dp);
        let spark: f32 = exp(-r2 * 22.0) * 0.16 * exp(-soilDensity * min(2.6, ts - sub0));
        glintRgb = glintRgb + spark * vec3<f32>(0.92, 0.80, 0.56);
      }
    }
  }

  var resRgb: vec3<f32> = (1.0 - transSoil) * vec3<f32>(0.10, 0.075, 0.05) + glintRgb + transSoil * baseRgb;
  if (crossedCollar) {
    resRgb = resRgb * 0.86 + vec3<f32>(0.72, 0.58, 0.28) * 0.14;
  }
  return resRgb;
}

fn shadeOrganSurface(
  hitPos: vec3<f32>,
  rawNrm: vec3<f32>,
  rayDir: vec3<f32>,
  albedo: vec3<f32>,
  roleId: u32,
  collarY: f32
) -> vec4<f32> {
  let viewDir: vec3<f32> = -rayDir;
  let ndotvSigned: f32 = dot(rawNrm, viewDir);
  let flipSign: f32 = select(1.0, -1.0, ndotvSigned < 0.0);
  let nrm: vec3<f32> = rawNrm * flipSign;
  let ndotv: f32 = clamp(abs(ndotvSigned), 0.0, 1.0);

  let l1: vec3<f32> = vec3<f32>(0.483, 0.765, 0.426);
  let l2: vec3<f32> = vec3<f32>(-0.554, 0.352, 0.755);

  let ndotl1: f32 = max(0.0, dot(nrm, l1));
  let ndotl2: f32 = max(0.0, dot(nrm, l2));
  let wrapTerm: f32 = max(0.0, 0.5 * (dot(nrm, l1) + 1.0));
  let fresnel: f32 = (1.0 - ndotv) * (1.0 - ndotv);

  let halfVec: vec3<f32> = normalize(l1 + viewDir);
  let spec: f32 = pow(max(0.0, dot(nrm, halfVec)), 24.0) * 0.16;
  let rootBoost: f32 = select(1.0, 1.24, hitPos.y < collarY || roleId == 3u);
  let diff: f32 = (0.24 + 0.66 * ndotl1 + 0.22 * ndotl2 + 0.12 * wrapTerm) * rootBoost;

  let surfRgb: vec3<f32> = albedo * diff + vec3<f32>(0.14, 0.18, 0.14) * fresnel + vec3<f32>(spec);
  return vec4<f32>(surfRgb, ndotv);
}

fn intersectAabbSlab(ro: vec3<f32>, rd: vec3<f32>, tMax: f32) -> vec2<f32> {
  var bMin: vec3<f32> = vec3<f32>(-1.55, -1.25, -1.55);
  var bMax: vec3<f32> = vec3<f32>(1.55, 2.05, 1.55);
  let instCount: u32 = uScene.dimsCounts.w;
  if (instCount > 1u) {
    bMin = vec3<f32>(-4.5, -2.5, -4.5);
    bMax = vec3<f32>(4.5, 3.5, 4.5);
  } else if (instCount == 1u) {
    let inst0: InstanceXformGpu = uInstances[0u];
    if (abs(inst0.offsetScale.x) > 1e-6 || abs(inst0.offsetScale.y) > 1e-6 || abs(inst0.offsetScale.z) > 1e-6 || abs(inst0.offsetScale.w - 1.0) > 1e-6) {
      bMin = vec3<f32>(-4.5, -2.5, -4.5);
      bMax = vec3<f32>(4.5, 3.5, 4.5);
    }
  }

  var t0: f32 = 0.02;
  var t1: f32 = tMax;
  for (var axis: u32 = 0u; axis < 3u; axis = axis + 1u) {
    let dComp: f32 = rd[axis];
    let safeD: f32 = select(dComp, select(-1e-12, 1e-12, dComp >= 0.0), abs(dComp) < 1e-12);
    let invD: f32 = 1.0 / safeD;
    let tA: f32 = (bMin[axis] - ro[axis]) * invD;
    let tB: f32 = (bMax[axis] - ro[axis]) * invD;
    let tNear: f32 = min(tA, tB);
    let tFar: f32 = max(tA, tB);
    t0 = max(t0, tNear);
    t1 = min(t1, tFar);
    if (t0 > t1) {
      return vec2<f32>(1.0, -1.0);
    }
  }
  return vec2<f32>(t0, t1);
}

@compute @workgroup_size(8, 8, 1)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
  let width: u32 = uScene.dimsCounts.x;
  let height: u32 = uScene.dimsCounts.y;
  let nodeCount: u32 = uScene.dimsCounts.z;
  let px: u32 = gid.x;
  let py: u32 = gid.y;
  if (px >= width || py >= height) {
    return;
  }

  let camPos: vec3<f32> = uScene.camPosFov.xyz;
  let tanHalfFov: f32 = uScene.camPosFov.w;
  let camRight: vec3<f32> = uScene.camRightAspect.xyz;
  let aspect: f32 = uScene.camRightAspect.w;
  let camUp: vec3<f32> = uScene.camUpMaxT.xyz;
  let tMax: f32 = uScene.camUpMaxT.w;
  let camFwd: vec3<f32> = uScene.camFwdCut.xyz;

  let diaphFlag: f32 = uScene.renderOpts.x;
  let renderFlagsY: i32 = i32(round(uScene.renderOpts.y));
  let manifoldsOn: bool = (renderFlagsY & 2) != 0;
  let manifoldOpBase: f32 = select(0.24, clamp(uScene.camFwdCut.w, 0.06, 0.85), uScene.camFwdCut.w > 0.001);
  let collarY: f32 = uScene.renderOpts.z;
  let soilDensity: f32 = uScene.renderOpts.w;

  let ndcX: f32 = (((f32(px) + 0.5) / f32(width)) * 2.0 - 1.0) * aspect * tanHalfFov;
  let ndcY: f32 = (1.0 - ((f32(py) + 0.5) / f32(height)) * 2.0) * tanHalfFov;
  let rayDir: vec3<f32> = normalize(camFwd + ndcX * camRight + ndcY * camUp);

  let bgSky: vec3<f32> = evalSkyBackdrop(camPos, rayDir, collarY);
  let slab: vec2<f32> = intersectAabbSlab(camPos, rayDir, tMax);
  var outRgb: vec3<f32> = vec3<f32>(0.0, 0.0, 0.0);

  if (slab.x > slab.y || nodeCount == 0u) {
    outRgb = applyRhizotronSoil(camPos, rayDir, 0.0, tMax, collarY, soilDensity, bgSky);
  } else if (!manifoldsOn && diaphFlag < 0.5) {
    let hitEps: f32 = 0.0018;
    var tCur: f32 = slab.x;
    let tLimit: f32 = slab.y;
    var prevT: f32 = tCur;
    var prevD: f32 = 1.0;
    var hitFound: bool = false;
    var hitT: f32 = tLimit;

    for (var sStep: u32 = 0u; sStep < 92u; sStep = sStep + 1u) {
      if (tCur > tLimit) {
        break;
      }
      let posCur: vec3<f32> = camPos + rayDir * tCur;
      let evCur: SceneEval = evalSceneNearest(posCur);
      if (evCur.dist <= hitEps) {
        var aT: f32 = prevT;
        var bT: f32 = tCur;
        var fA: f32 = prevD;
        var fB: f32 = evCur.dist;
        for (var rStep: u32 = 0u; rStep < 2u; rStep = rStep + 1u) {
          let denom: f32 = fB - fA;
          var midT: f32 = 0.5 * (aT + bT);
          if (abs(denom) > 1e-9) {
            midT = clamp(aT - fA * ((bT - aT) / denom), aT, bT);
          }
          let mDist: f32 = evalSceneDist(camPos + rayDir * midT);
          if (mDist > 0.0) {
            aT = midT;
            fA = mDist;
          } else {
            bT = midT;
            fB = mDist;
          }
        }
        hitFound = true;
        hitT = 0.5 * (aT + bT);
        break;
      }
      prevT = tCur;
      prevD = evCur.dist;
      tCur = tCur + max(0.004, 0.72 * evCur.dist);
    }

    if (!hitFound) {
      outRgb = applyRhizotronSoil(camPos, rayDir, 0.0, tMax, collarY, soilDensity, bgSky);
    } else {
      let hitPos: vec3<f32> = camPos + rayDir * hitT;
      let lastEv: SceneEval = evalSceneNearest(hitPos);
      let ndHit: OrganNodeGpu = uNodes[lastEv.nodeIdx];
      let roleHit: u32 = u32(i32(floor(ndHit.albedoRole.w + 1e-5)) & 7);
      let nrm: vec3<f32> = computeSceneNormal(hitPos);
      let shaded: vec4<f32> = shadeOrganSurface(hitPos, nrm, rayDir, ndHit.albedoRole.xyz, roleHit, collarY);
      outRgb = applyRhizotronSoil(camPos, rayDir, 0.0, hitT, collarY, soilDensity, shaded.xyz);
    }
  } else if (!manifoldsOn) {
    let hitEps: f32 = 0.0018;
    var tCur: f32 = slab.x;
    let tLimit: f32 = slab.y;
    var hitCount: u32 = 0u;
    var hitTList: array<f32, 4>;
    var hitRgbList: array<vec3<f32>, 4>;
    var hitAlphaList: array<f32, 4>;

    for (var sStep: u32 = 0u; sStep < 92u; sStep = sStep + 1u) {
      if (tCur > tLimit || hitCount >= 4u) {
        break;
      }
      let posCur: vec3<f32> = camPos + rayDir * tCur;
      let evCur: SceneEval = evalSceneNearest(posCur);
      if (evCur.dist <= hitEps) {
        let ndHit: OrganNodeGpu = uNodes[evCur.nodeIdx];
        let roleHit: u32 = u32(i32(floor(ndHit.albedoRole.w + 1e-5)) & 7);
        let nrm: vec3<f32> = computeSceneNormal(posCur);
        let shaded: vec4<f32> = shadeOrganSurface(posCur, nrm, rayDir, ndHit.albedoRole.xyz, roleHit, collarY);
        let rimTerm: f32 = (1.0 - shaded.w) * (1.0 - shaded.w);
        let rawAlpha: f32 = clamp(0.28 + 0.52 * rimTerm, 0.15, 0.85);
        let uprobAlpha: f32 = round(rawAlpha * 255.0) / 255.0;

        hitTList[hitCount] = tCur;
        hitRgbList[hitCount] = shaded.xyz;
        hitAlphaList[hitCount] = uprobAlpha;
        hitCount = hitCount + 1u;

        tCur = tCur + 0.035;
        for (var esc: u32 = 0u; esc < 4u; esc = esc + 1u) {
          if (tCur > tLimit) {
            break;
          }
          let eDist: f32 = evalSceneDist(camPos + rayDir * tCur);
          if (eDist > 0.0025) {
            break;
          }
          tCur = tCur + 0.016;
        }
      } else {
        tCur = tCur + max(0.004, 0.72 * evCur.dist);
      }
    }

    var curRgb: vec3<f32> = bgSky;
    var prevSegEnd: f32 = tMax;
    for (var rev: u32 = 0u; rev < hitCount; rev = rev + 1u) {
      let kIdx: u32 = (hitCount - 1u) - rev;
      let hkT: f32 = hitTList[kIdx];
      let hkRgb: vec3<f32> = hitRgbList[kIdx];
      let hkAlpha: f32 = hitAlphaList[kIdx];
      curRgb = applyRhizotronSoil(camPos, rayDir, hkT, prevSegEnd, collarY, soilDensity, curRgb);
      curRgb = hkAlpha * hkRgb + (1.0 - hkAlpha) * curRgb;
      prevSegEnd = hkT;
    }
    outRgb = applyRhizotronSoil(camPos, rayDir, 0.0, prevSegEnd, collarY, soilDensity, curRgb);
  } else {
    let hitEps: f32 = 0.0018;
    let tLimit: f32 = slab.y;
    var pCount: u32 = 0u;
    var pTList: array<f32, 4>;
    var pRgbList: array<vec3<f32>, 4>;
    var pAlphaList: array<f32, 4>;

    if (diaphFlag < 0.5) {
      var tCur: f32 = slab.x;
      var prevT: f32 = tCur;
      var prevD: f32 = 1.0;
      for (var sStep: u32 = 0u; sStep < 92u; sStep = sStep + 1u) {
        if (tCur > tLimit) {
          break;
        }
        let posCur: vec3<f32> = camPos + rayDir * tCur;
        let evCur: SceneEval = evalSceneNearest(posCur);
        if (evCur.dist <= hitEps) {
          var aT: f32 = prevT;
          var bT: f32 = tCur;
          var fA: f32 = prevD;
          var fB: f32 = evCur.dist;
          for (var rStep: u32 = 0u; rStep < 2u; rStep = rStep + 1u) {
            let denom: f32 = fB - fA;
            var midT: f32 = 0.5 * (aT + bT);
            if (abs(denom) > 1e-9) {
              midT = clamp(aT - fA * ((bT - aT) / denom), aT, bT);
            }
            let mDist: f32 = evalSceneDist(camPos + rayDir * midT);
            if (mDist > 0.0) {
              aT = midT;
              fA = mDist;
            } else {
              bT = midT;
              fB = mDist;
            }
          }
          let hT: f32 = 0.5 * (aT + bT);
          let hitPos: vec3<f32> = camPos + rayDir * hT;
          let lastEv: SceneEval = evalSceneNearest(hitPos);
          let ndHit: OrganNodeGpu = uNodes[lastEv.nodeIdx];
          let roleHit: u32 = u32(i32(floor(ndHit.albedoRole.w + 1e-5)) & 7);
          let nrm: vec3<f32> = computeSceneNormal(hitPos);
          let shaded: vec4<f32> = shadeOrganSurface(hitPos, nrm, rayDir, ndHit.albedoRole.xyz, roleHit, collarY);
          pTList[0u] = hT;
          pRgbList[0u] = shaded.xyz;
          pAlphaList[0u] = 1.0;
          pCount = 1u;
          break;
        }
        prevT = tCur;
        prevD = evCur.dist;
        tCur = tCur + max(0.004, 0.72 * evCur.dist);
      }
    } else {
      var tCur: f32 = slab.x;
      for (var sStep: u32 = 0u; sStep < 92u; sStep = sStep + 1u) {
        if (tCur > tLimit || pCount >= 4u) {
          break;
        }
        let posCur: vec3<f32> = camPos + rayDir * tCur;
        let evCur: SceneEval = evalSceneNearest(posCur);
        if (evCur.dist <= hitEps) {
          let ndHit: OrganNodeGpu = uNodes[evCur.nodeIdx];
          let roleHit: u32 = u32(i32(floor(ndHit.albedoRole.w + 1e-5)) & 7);
          let nrm: vec3<f32> = computeSceneNormal(posCur);
          let shaded: vec4<f32> = shadeOrganSurface(posCur, nrm, rayDir, ndHit.albedoRole.xyz, roleHit, collarY);
          let rimTerm: f32 = (1.0 - shaded.w) * (1.0 - shaded.w);
          let rawAlpha: f32 = clamp(0.28 + 0.52 * rimTerm, 0.15, 0.85);
          pTList[pCount] = tCur;
          pRgbList[pCount] = shaded.xyz;
          pAlphaList[pCount] = round(rawAlpha * 255.0) / 255.0;
          pCount = pCount + 1u;
          tCur = tCur + 0.035;
          for (var esc: u32 = 0u; esc < 4u; esc = esc + 1u) {
            if (tCur > tLimit) {
              break;
            }
            if (evalSceneDist(camPos + rayDir * tCur) > 0.0025) {
              break;
            }
            tCur = tCur + 0.016;
          }
        } else {
          tCur = tCur + max(0.004, 0.72 * evCur.dist);
        }
      }
    }

    var mCount: u32 = 0u;
    var mTList: array<f32, 3>;
    var mRgbList: array<vec3<f32>, 3>;
    var mAlphaList: array<f32, 3>;
    let mMaxT: f32 = select(tLimit, pTList[0u], diaphFlag < 0.5 && pCount > 0u);
    var tM: f32 = slab.x;
    for (var mStep: u32 = 0u; mStep < 84u; mStep = mStep + 1u) {
      if (tM > mMaxT || mCount >= 3u) {
        break;
      }
      let mPos: vec3<f32> = camPos + rayDir * tM;
      let mEv: ManifoldEval = evalManifoldShellNearest(mPos);
      if (mEv.absDist <= 0.0055) {
        let mNrm: vec3<f32> = computeManifoldShellNormal(mPos, mEv.nodeIdx, mEv.instIdx, mEv.shellType);
        let mShaded: vec4<f32> = shadeManifoldShell(mNrm, rayDir, mEv.shellType, mEv.gridTerm, manifoldOpBase);
        mTList[mCount] = tM;
        mRgbList[mCount] = mShaded.xyz;
        mAlphaList[mCount] = mShaded.w;
        mCount = mCount + 1u;
        tM = tM + 0.06;
      } else {
        tM = tM + max(0.008, 0.65 * mEv.absDist);
      }
    }

    var curRgb: vec3<f32> = bgSky;
    var prevSegEnd: f32 = tMax;
    var pRem: u32 = pCount;
    var mRem: u32 = mCount;
    for (var kMerge: u32 = 0u; kMerge < 8u; kMerge = kMerge + 1u) {
      if (pRem == 0u && mRem == 0u) {
        break;
      }
      var pickPlant: bool = false;
      if (pRem > 0u && mRem == 0u) {
        pickPlant = true;
      } else if (pRem > 0u && mRem > 0u) {
        pickPlant = pTList[pRem - 1u] >= mTList[mRem - 1u];
      }
      if (pickPlant) {
        pRem = pRem - 1u;
        let hkT: f32 = pTList[pRem];
        curRgb = applyRhizotronSoil(camPos, rayDir, hkT, prevSegEnd, collarY, soilDensity, curRgb);
        curRgb = pAlphaList[pRem] * pRgbList[pRem] + (1.0 - pAlphaList[pRem]) * curRgb;
        prevSegEnd = hkT;
      } else {
        mRem = mRem - 1u;
        let mkT: f32 = mTList[mRem];
        curRgb = applyRhizotronSoil(camPos, rayDir, mkT, prevSegEnd, collarY, soilDensity, curRgb);
        curRgb = mAlphaList[mRem] * mRgbList[mRem] + (1.0 - mAlphaList[mRem]) * curRgb;
        prevSegEnd = mkT;
      }
    }
    outRgb = applyRhizotronSoil(camPos, rayDir, 0.0, prevSegEnd, collarY, soilDensity, curRgb);
  }

  let clampedRgb: vec3<f32> = clamp(outRgb, vec3<f32>(0.0), vec3<f32>(1.0));
  let gammaRgb: vec3<f32> = pow(clampedRgb, vec3<f32>(1.0 / 2.2));
  let r8: u32 = u32(round(gammaRgb.x * 255.0));
  let g8: u32 = u32(round(gammaRgb.y * 255.0));
  let b8: u32 = u32(round(gammaRgb.z * 255.0));
  outPixels[py * width + px] = r8 | (g8 << 8u) | (b8 << 16u) | (255u << 24u);
}
