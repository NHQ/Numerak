import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import {
  GRAPHICS_WGSL_SCALARS,
  assertPositiveWgslContracts,
  assertPositiveToroidalManifoldSchema,
  assertPositiveJsModuleContracts
} from '../helpers/PositiveSyntaxGates.js';

import {
  PRESET_NAMES,
  CASSINI_MODULI,
  FIB_CARRIER_WEIGHT,
  FIB_FILAMENT_WEIGHT,
  SCENE_UNIFORMS_BYTES,
  NESTED_LAYER_GPU_BYTES,
  INSTANCE_XFORM_GPU_BYTES,
  computeOsculatingVerticalBound,
  computeNaivePoleVerticalBound,
  coExpandOuterTorusGlog,
  buildNestedPreset,
  verifyMatryoshkaInclusion,
  evalAspectWeights8,
  evalHarmonicDeltaAndPartials,
  evaluateLayerField,
  evaluateLayerFieldAndGrad,
  smaxBeta,
  smaxBetaGrad,
  evalPinchWallThickness,
  evalTissueParenchymaFieldAndGrad,
  solveFerrariIsoTorusQuartic,
  intersectLayerRayHalley,
  intersectNestedManifoldRayHalley,
  traceNestedRayCpu,
  renderNestedSceneCpu,
  packSceneBuffersGpu
} from '../../engine/manifold_torus/NestedEnclosingTorusEngine.js';

import {
  NMT5_MAGIC,
  crc16Ccitt,
  encodeNestedManifoldNmt5,
  decodeNestedManifoldNmt5,
  truncateNestedNmt5Layers,
  inspectNmt5WireTelemetry
} from '../../codec/NestedManifoldLayerWireCodec.js';

import {
  createDawnGpuContext,
  NestedEnclosingGpuRenderer,
  encodePngRgba,
  encodeApngRgba,
  composeWireComparePlate,
  computePsnrRgba,
  parseCliArgs,
  runStudioCli
} from '../../engine/manifold_torus/NestedEnclosingStudioCli.js';

const execFileAsync = promisify(execFile);

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const NUMERAK_ROOT = path.resolve(__dirname, '../..');
const ENGINE_PATH = path.join(NUMERAK_ROOT, 'engine/manifold_torus/NestedEnclosingTorusEngine.js');
const CODEC_PATH = path.join(NUMERAK_ROOT, 'codec/NestedManifoldLayerWireCodec.js');
const WGSL_PATH = path.join(NUMERAK_ROOT, 'engine/wgsl_libs/nested_enclosing_torus.wgsl');
const CLI_PATH = path.join(NUMERAK_ROOT, 'engine/manifold_torus/NestedEnclosingStudioCli.js');

const EXPECTED_PRESETS = ['stalk_pair', 'sprout_5', 'nested_coin', 'folding_shoot_13', 'branching_canopy_21'];
const K_SWEEP = [2, 5, 8, 13, 21, 34];
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

const cleanupResources = [];
const tempDirsToCleanup = [];

test.after(async () => {
  while (cleanupResources.length > 0) {
    const resource = cleanupResources.pop();
    if (!resource) continue;
    try {
      if (typeof resource.destroy === 'function') {
        await resource.destroy();
      }
    } catch {
      // Ignore already-destroyed GPU resources during teardown
    }
    try {
      if (resource.device && typeof resource.device.destroy === 'function') {
        await resource.device.destroy();
      }
    } catch {
      // Ignore already-destroyed device during teardown
    }
  }
  while (tempDirsToCleanup.length > 0) {
    const dir = tempDirsToCleanup.pop();
    try {
      fs.rmSync(dir, { recursive: true, force: true });
    } catch {
      // Best-effort temp cleanup
    }
  }
});

function createTempDir(prefix = 'numerak-n-') {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tempDirsToCleanup.push(dir);
  return dir;
}

function norm3(v) {
  const len = Math.hypot(v[0], v[1], v[2]);
  if (len < 1e-18) return [0, 0, 1];
  return [v[0] / len, v[1] / len, v[2] / len];
}

function quatNormalize(q) {
  const qx = q[0] ?? 0;
  const qy = q[1] ?? 0;
  const qz = q[2] ?? 0;
  const qw = q[3] ?? 1;
  const n = Math.hypot(qx, qy, qz, qw);
  if (n < 1e-15) return [0, 0, 0, 1];
  return [qx / n, qy / n, qz / n, qw / n];
}

function quatRotate(q, v) {
  const [qx, qy, qz, qw] = quatNormalize(q);
  const [vx, vy, vz] = v;
  const tx = 2 * (qy * vz - qz * vy);
  const ty = 2 * (qz * vx - qx * vz);
  const tz = 2 * (qx * vy - qy * vx);
  return [
    vx + qw * tx + (qy * tz - qz * ty),
    vy + qw * ty + (qz * tx - qx * tz),
    vz + qw * tz + (qx * ty - qy * tx)
  ];
}

function quatInvRotate(q, v) {
  const [qx, qy, qz, qw] = quatNormalize(q);
  return quatRotate([-qx, -qy, -qz, qw], v);
}

function getLayerGeom(layer) {
  const R = layer.majorR ?? layer.R;
  const r = layer.minorR ?? layer.r;
  const b = layer.minorB ?? layer.b ?? r;
  const deltaMax = layer.deltaMax ?? 0;
  const shellRole = layer.shellRole ?? layer.polarity ?? 0;
  const center = layer.center ?? [0, 0, 0];
  const rotorQuat = quatNormalize(layer.rotorQuat ?? layer.quat ?? layer.rotor ?? [0, 0, 0, 1]);
  return { R, r, b, deltaMax, shellRole, center, rotorQuat };
}

function makePartialLayer(template, { R, r, b }) {
  const copy = structuredClone(template);
  if ('majorR' in copy) copy.majorR = R;
  if ('R' in copy) copy.R = R;
  if ('minorR' in copy) copy.minorR = r;
  if ('r' in copy) copy.r = r;
  if ('minorB' in copy) copy.minorB = b;
  if ('b' in copy) copy.b = b;
  if ('deltaMax' in copy) copy.deltaMax = 0;
  if ('lucasAmp' in copy) copy.lucasAmp = 0;
  if ('pisanoAmp' in copy) copy.pisanoAmp = 0;
  if ('cassiniAmp' in copy) copy.cassiniAmp = 0;
  if ('harmonicAmp' in copy) copy.harmonicAmp = 0;
  if ('center' in copy) copy.center = [0, 0, 0];
  if ('rotorQuat' in copy) copy.rotorQuat = [0, 0, 0, 1];
  if ('quat' in copy) copy.quat = [0, 0, 0, 1];
  if ('rotor' in copy) copy.rotor = [0, 0, 0, 1];
  return copy;
}

function extractFieldAndGrad(res) {
  const value = res?.value ?? res?.f ?? res?.field;
  const grad = res?.grad ?? res?.gradient;
  return { value, grad };
}

function extractDelta(res) {
  if (typeof res === 'number') return res;
  if (Array.isArray(res) || ArrayBuffer.isView(res)) return res[0];
  return res?.delta ?? res?.value ?? 0;
}

function extractAspectWeights(res) {
  const arr = Array.isArray(res) || ArrayBuffer.isView(res) ? res : (res?.weights ?? res?.w);
  assert.ok(arr && arr.length === 8, `Expected 8 aspect weights, got ${arr?.length}`);
  return Array.from(arr);
}

function localToWorld(layer, localPt) {
  const { center, rotorQuat } = getLayerGeom(layer);
  const rotated = quatRotate(rotorQuat, localPt);
  return [
    center[0] + rotated[0],
    center[1] + rotated[1],
    center[2] + rotated[2]
  ];
}

function projectPointOntoLayerSurface(layer, theta, psi) {
  const { R, r, b } = getLayerGeom(layer);
  const delta = extractDelta(evalHarmonicDeltaAndPartials(layer, theta, psi));
  const rEff = Math.max(1e-5, r + delta);
  const local = [
    (R + rEff * Math.cos(psi)) * Math.cos(theta),
    (b / Math.max(1e-8, r)) * rEff * Math.sin(psi),
    (R + rEff * Math.cos(psi)) * Math.sin(theta)
  ];
  let p = localToWorld(layer, local);
  for (let iter = 0; iter < 6; iter++) {
    const { value: f, grad: g } = extractFieldAndGrad(evaluateLayerFieldAndGrad(layer, p));
    if (Math.abs(f) < 1e-9) break;
    const g2 = g[0] * g[0] + g[1] * g[1] + g[2] * g[2];
    if (g2 < 1e-18) break;
    const step = Math.max(-0.25 * r, Math.min(0.25 * r, f / g2));
    p = [p[0] - step * g[0], p[1] - step * g[1], p[2] - step * g[2]];
  }
  return p;
}

function assertStrictMatryoshkaInclusion(scene, label, nTheta = 12, nPsi = 12) {
  const verifierResult = verifyMatryoshkaInclusion(scene, nTheta * 2, nPsi * 2);
  if (typeof verifierResult === 'boolean') {
    assert.equal(verifierResult, true, `${label}: verifyMatryoshkaInclusion returned false`);
  } else {
    assert.ok(
      verifierResult && (verifierResult.ok === true || verifierResult.valid === true),
      `${label}: verifyMatryoshkaInclusion failed: ${JSON.stringify(verifierResult)}`
    );
  }

  const layers = scene.layers;
  assert.ok(Array.isArray(layers) && layers.length >= 2, `${label}: expected >= 2 layers`);

  for (let k = 0; k < layers.length - 1; k++) {
    const outer = layers[k];
    const inner = layers[k + 1];

    // All points on M_{k+1} must lie strictly inside Int(M_k): F_k(p) < 0
    for (let it = 0; it < nTheta; it++) {
      const theta = (2 * Math.PI * it) / nTheta;
      for (let ip = 0; ip < nPsi; ip++) {
        const psi = (2 * Math.PI * ip) / nPsi;
        const pSurf = projectPointOntoLayerSurface(inner, theta, psi);
        const fInner = evaluateLayerField(inner, pSurf);
        assert.ok(
          Math.abs(fInner) < 1e-5,
          `${label} layer ${k + 1}: projected surface residual ${fInner} >= 1e-5`
        );
        const fOuter = evaluateLayerField(outer, pSurf);
        assert.ok(
          fOuter < -1e-7,
          `${label} layer ${k}->${k + 1}: inclusion violated at theta=${theta.toFixed(3)}, psi=${psi.toFixed(3)}, F_${k}=${fOuter}`
        );
      }
    }

    // Strict proper containment Int(M_k) \ Int(M_{k+1}) != empty
    const pOuterSurf = projectPointOntoLayerSurface(outer, 0, Math.PI);
    const fInnerAtOuter = evaluateLayerField(inner, pOuterSurf);
    assert.ok(
      fInnerAtOuter > 1e-6,
      `${label} layer ${k}->${k + 1}: outer inner-equator not strictly outside M_${k + 1}: F_${k + 1}=${fInnerAtOuter}`
    );
    const { grad } = extractFieldAndGrad(evaluateLayerFieldAndGrad(outer, pOuterSurf));
    const gNorm = Math.hypot(grad[0], grad[1], grad[2]);
    const inwardStep = Math.min(0.0004, 0.25 * fInnerAtOuter);
    const pWitness = [
      pOuterSurf[0] - (inwardStep * grad[0]) / gNorm,
      pOuterSurf[1] - (inwardStep * grad[1]) / gNorm,
      pOuterSurf[2] - (inwardStep * grad[2]) / gNorm
    ];
    assert.ok(
      evaluateLayerField(outer, pWitness) < 0,
      `${label} layer ${k}: strict-inclusion witness not in Int(M_${k})`
    );
    assert.ok(
      evaluateLayerField(inner, pWitness) > 0,
      `${label} layer ${k}->${k + 1}: strict-inclusion witness not outside M_${k + 1}`
    );
  }
}

function makeDefaultCamera(scene, width, height, overrides = {}) {
  const { R, r, b, center } = getLayerGeom(scene.layers[0]);
  const extent = Math.max(R + r, b);
  const pos = overrides.pos ?? [center[0], center[1] + 0.55 * extent, center[2] + 2.75 * extent];
  const target = overrides.target ?? [center[0], center[1], center[2]];
  return {
    pos,
    target,
    lookAt: target,
    up: overrides.up ?? [0, 1, 0],
    fovDeg: overrides.fovDeg ?? 45,
    width,
    height
  };
}

function extractRgbaBuffer(res) {
  const buf = (res instanceof Uint8Array || res instanceof Uint8ClampedArray)
    ? res
    : (res?.rgba ?? res?.pixels ?? res?.data ?? res?.image ?? res?.buffer);
  assert.ok(buf && typeof buf.length === 'number', 'Render output missing RGBA pixel array');
  return buf instanceof Uint8Array ? buf : new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
}

function extractRayColor(res) {
  if (Array.isArray(res) || ArrayBuffer.isView(res)) {
    return [Number(res[0]), Number(res[1]), Number(res[2])];
  }
  const c = res?.color ?? res?.rgba ?? res?.rgb;
  if (c) {
    return [Number(c[0]), Number(c[1]), Number(c[2])];
  }
  return [Number(res?.r ?? 0), Number(res?.g ?? 0), Number(res?.b ?? 0)];
}

function maxRgbDiff(a, b) {
  const scale = (a[0] <= 1.0 && a[1] <= 1.0 && a[2] <= 1.0 && b[0] <= 1.0 && b[1] <= 1.0 && b[2] <= 1.0)
    ? 255
    : 1;
  return Math.max(
    Math.abs(a[0] - b[0]) * scale,
    Math.abs(a[1] - b[1]) * scale,
    Math.abs(a[2] - b[2]) * scale
  );
}

function extractBufferByteLength(candidate) {
  if (!candidate) return null;
  if (ArrayBuffer.isView(candidate) || candidate instanceof ArrayBuffer) {
    return candidate.byteLength;
  }
  return null;
}

function resolvePackedGpuViews(packed) {
  const keys = Object.keys(packed);
  let uniforms = null;
  let layers = null;
  let instances = null;

  const pick = (names) => {
    for (const name of names) {
      if (extractBufferByteLength(packed[name]) !== null) {
        return packed[name];
      }
    }
    return null;
  };

  uniforms = pick(['sceneUniforms', 'uniformBytes', 'uniformBuffer', 'uniformData', 'uniforms', 'sceneBytes', 'scene']);
  layers = pick(['nestedLayers', 'layerBytes', 'layersBuffer', 'layerBuffer', 'layerData', 'layers']);
  instances = pick(['instanceXforms', 'instanceBytes', 'instancesBuffer', 'instanceBuffer', 'instanceData', 'instances']);

  if (!uniforms || !layers || !instances) {
    for (const k of keys) {
      const len = extractBufferByteLength(packed[k]);
      if (len === null) continue;
      const lower = k.toLowerCase();
      if (!uniforms && (lower.includes('uniform') || lower.includes('scene'))) uniforms = packed[k];
      else if (!layers && lower.includes('layer')) layers = packed[k];
      else if (!instances && lower.includes('inst')) instances = packed[k];
    }
  }
  return { uniforms, layers, instances };
}

function toUint8Array(buf) {
  if (buf instanceof Uint8Array) return buf;
  if (buf instanceof ArrayBuffer) return new Uint8Array(buf);
  return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
}

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) !== 0 ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(bytes) {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    c = CRC32_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function parseAndVerifyPngBuffer(rawBuf, label = 'PNG') {
  const buf = Buffer.isBuffer(rawBuf)
    ? rawBuf
    : Buffer.from(rawBuf.buffer, rawBuf.byteOffset, rawBuf.byteLength);
  assert.ok(buf.length >= 33, `${label}: too short (${buf.length} bytes)`);
  assert.ok(buf.subarray(0, 8).equals(PNG_SIGNATURE), `${label}: invalid PNG signature`);

  let offset = 8;
  const chunks = [];
  while (offset < buf.length) {
    assert.ok(offset + 12 <= buf.length, `${label}: truncated chunk header at ${offset}`);
    const len = buf.readUInt32BE(offset);
    const type = buf.toString('ascii', offset + 4, offset + 8);
    assert.ok(offset + 12 + len <= buf.length, `${label}: truncated chunk ${type} payload at ${offset}`);
    const payload = buf.subarray(offset + 8, offset + 8 + len);
    const storedCrc = buf.readUInt32BE(offset + 8 + len);
    const computedCrc = crc32(buf.subarray(offset + 4, offset + 8 + len));
    assert.equal(storedCrc, computedCrc, `${label}: CRC32 mismatch on chunk ${type}`);
    chunks.push({ type, payload });
    offset += 12 + len;
    if (type === 'IEND') break;
  }

  assert.equal(offset, buf.length, `${label}: trailing bytes after IEND`);
  assert.ok(chunks.length >= 3, `${label}: missing mandatory chunks`);
  assert.equal(chunks[0].type, 'IHDR', `${label}: first chunk must be IHDR`);
  assert.equal(chunks[chunks.length - 1].type, 'IEND', `${label}: last chunk must be IEND`);

  const ihdr = chunks[0].payload;
  const width = ihdr.readUInt32BE(0);
  const height = ihdr.readUInt32BE(4);
  const chunkTypes = chunks.map((c) => c.type);
  const acTLChunk = chunks.find((c) => c.type === 'acTL');
  const acTLFrames = acTLChunk ? acTLChunk.payload.readUInt32BE(0) : 0;

  return { width, height, chunkTypes, chunks, acTLFrames, byteLength: buf.length };
}

function findPngFilesRecursive(dir) {
  const found = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      found.push(...findPngFilesRecursive(full));
    } else if (entry.isFile() && /\.(png|apng)$/i.test(entry.name)) {
      found.push(full);
    }
  }
  return found.sort();
}

function refCrc16Ccitt(bytes) {
  let crc = 0xffff;
  for (let i = 0; i < bytes.length; i++) {
    crc ^= bytes[i] << 8;
    for (let b = 0; b < 8; b++) {
      crc = (crc & 0x8000) !== 0 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
    }
  }
  return crc;
}

function computeImageEdgeHitMask(rgba, width, height) {
  const mask = new Uint8Array(width * height);
  const skyEndRow = Math.floor(height * 0.78);
  for (let y = 0; y < height; y++) {
    const refOff = y < skyEndRow ? y * width * 4 : (height - 1) * width * 4;
    const refR = rgba[refOff];
    const refG = rgba[refOff + 1];
    const refB = rgba[refOff + 2];
    for (let x = 0; x < width; x++) {
      const idx = y * width + x;
      const off = idx * 4;
      const diff =
        Math.abs(rgba[off] - refR) +
        Math.abs(rgba[off + 1] - refG) +
        Math.abs(rgba[off + 2] - refB);
      if (diff > 24) mask[idx] = 1;
    }
  }
  return mask;
}

test('Gate N1: Strict Matryoshka inclusion, Theorem 2.2 osculating vertical bound, and naive pole counterexample', () => {
  assert.deepEqual(Array.from(PRESET_NAMES), EXPECTED_PRESETS);

  for (const preset of PRESET_NAMES) {
    const scene = buildNestedPreset(preset);
    assertStrictMatryoshkaInclusion(scene, `preset:${preset}`, 12, 12);

    for (let k = 0; k < scene.layers.length - 1; k++) {
      const gCur = getLayerGeom(scene.layers[k]);
      const gNext = getLayerGeom(scene.layers[k + 1]);
      const bOsc = computeOsculatingVerticalBound(gCur.R, gCur.r, gCur.b, gNext.R, gNext.r, 0);
      assert.ok(gNext.r > 0 && gNext.b > 0, `${preset} layer ${k + 1} has non-positive minor radius`);
      assert.ok(
        gCur.R + gCur.r > gNext.R + gNext.r,
        `${preset} layer ${k}->${k + 1}: outer equatorial clearance non-positive`
      );
      assert.ok(
        gNext.b <= bOsc + 1e-12,
        `${preset} layer ${k}->${k + 1}: b_${k + 1}=${gNext.b} exceeds Theorem 2.2 bound ${bOsc}`
      );
    }
  }

  for (const K of K_SWEEP) {
    const scene = buildNestedPreset('folding_shoot_13', { layers: K });
    assert.equal(scene.layers.length, K, `Expected ${K} layers`);
    assertStrictMatryoshkaInclusion(scene, `K=${K}`, 10, 10);

    for (let k = 0; k < K - 1; k++) {
      const gCur = getLayerGeom(scene.layers[k]);
      const gNext = getLayerGeom(scene.layers[k + 1]);
      const bOsc = computeOsculatingVerticalBound(gCur.R, gCur.r, gCur.b, gNext.R, gNext.r, 0);
      assert.ok(
        gNext.b <= bOsc + 1e-12,
        `K=${K} layer ${k}->${k + 1}: b_${k + 1}=${gNext.b} > osculating bound ${bOsc}`
      );
    }
  }

  // Explicit counterexample proving computeNaivePoleVerticalBound protrudes for psi in (0, pi/3)
  const baseScene = buildNestedPreset('stalk_pair');
  const template = baseScene.layers[0];
  const R0 = 1.0;
  const r0 = 0.8;
  const b0 = 1.0;
  const R1 = 1.3;
  const epsSkinH = 0.004;
  const epsSkinV = 0.002;
  const r1 = R0 + r0 - R1 - epsSkinH; // R1 + r1 = R0 + r0 - eps_skin_h

  const bNaive = computeNaivePoleVerticalBound(R0, r0, b0, R1, epsSkinV);
  const bOsc = computeOsculatingVerticalBound(R0, r0, b0, R1, r1, epsSkinV);
  assert.ok(bNaive > bOsc, `Expected bNaive (${bNaive}) > bOsc (${bOsc})`);

  const partialM0 = makePartialLayer(template, { R: R0, r: r0, b: b0 });
  assert.ok(Math.abs(evaluateLayerField(partialM0, [R0 + r0, 0, 0])) < 1e-4);

  let naiveProtrusions = 0;
  for (const psi of [Math.PI / 12, Math.PI / 6, Math.PI / 4, (5 * Math.PI) / 18]) {
    assert.ok(psi > 0 && psi < Math.PI / 3);
    const pNaive = [R1 + r1 * Math.cos(psi), bNaive * Math.sin(psi), 0];
    const f0Naive = evaluateLayerField(partialM0, pNaive);
    if (f0Naive > 0) naiveProtrusions += 1;
  }
  assert.ok(
    naiveProtrusions >= 3,
    `Expected naive pole bound to protrude outside M_0 (F_0 > 0) for psi in (0, pi/3); got ${naiveProtrusions}`
  );

  for (let i = 0; i < 128; i++) {
    const psi = (2 * Math.PI * i) / 128;
    const pOsc = [R1 + r1 * Math.cos(psi), bOsc * Math.sin(psi), 0];
    const f0Osc = evaluateLayerField(partialM0, pOsc);
    assert.ok(
      f0Osc < 0,
      `Osculating vertical bound must keep F_0 < 0 everywhere on partial M_1; got F_0=${f0Osc} at psi=${psi}`
    );
  }
});

test('Gate N2: Positive nested toroidal schema, WGSL grammar, alternating polarity, 8-aspect unity, and harmonic bounds', () => {
  const engineSrc = fs.readFileSync(ENGINE_PATH, 'utf8');
  const wgslSrc = fs.readFileSync(WGSL_PATH, 'utf8');
  assertPositiveJsModuleContracts(engineSrc, {
    label: 'NestedEnclosingTorusEngine.js',
    requireHeadlessGlobalsOnly: true
  });
  assertPositiveWgslContracts(wgslSrc, {
    label: 'nested_enclosing_torus.wgsl',
    allowedScalarTypes: GRAPHICS_WGSL_SCALARS,
    expectedStructs: ['SceneUniforms', 'NestedLayerGpu', 'InstanceXformGpu']
  });

  assert.deepEqual(Array.from(CASSINI_MODULI), [47, 25, 13, 89, 233]);
  assert.ok(Math.abs(FIB_CARRIER_WEIGHT - 1597 / 2584) < 1e-12);
  assert.ok(Math.abs(FIB_FILAMENT_WEIGHT - 987 / 2584) < 1e-12);
  assert.ok(Math.abs(FIB_CARRIER_WEIGHT + FIB_FILAMENT_WEIGHT - 1.0) < 1e-12);

  for (const preset of PRESET_NAMES) {
    const scene = buildNestedPreset(preset);
    assertPositiveToroidalManifoldSchema(scene, { mode: 'nested', label: preset });
    const g0 = getLayerGeom(scene.layers[0]);
    const g1 = getLayerGeom(scene.layers[1]);
    const eps0 = g0.R - g0.r;
    const delta0 = g1.R - g0.R;
    const epsSkinH = (g0.R + g0.r) - (g1.R + g1.r);
    const inner1 = g1.R - g1.r;

    assert.ok(eps0 >= 0.008 - 1e-9 && eps0 <= 0.020 + 1e-9, `${preset}: eps_0=${eps0} outside [0.008, 0.020]`);
    assert.ok(delta0 > 0 && epsSkinH > 0, `${preset}: non-positive Delta_0 or eps_skin_h`);
    assert.ok(
      Math.abs(inner1 - (eps0 + 2 * delta0 + epsSkinH)) < 1e-8,
      `${preset}: R_1 - r_1 (${inner1}) != eps_0 + 2*Delta_0 + eps_skin_h`
    );
    assert.ok(inner1 > 4 * eps0, `${preset}: R_1 - r_1 (${inner1}) must be >> eps_0 (${eps0})`);

    // Solid parenchyma occupancy along rho in [eps_0, R_1 - r_1]
    for (const frac of [0.25, 0.5, 0.75]) {
      const rho = eps0 + frac * (inner1 - eps0);
      for (const theta of [0, Math.PI * 0.5, Math.PI, Math.PI * 1.5]) {
        const p = localToWorld(scene.layers[0], [rho * Math.cos(theta), 0, rho * Math.sin(theta)]);
        const f0 = evaluateLayerField(scene.layers[0], p);
        const f1 = evaluateLayerField(scene.layers[1], p);
        const { value: pField } = extractFieldAndGrad(evalTissueParenchymaFieldAndGrad(scene, p, 0));
        assert.ok(f0 < 0, `${preset}: stalk sample should satisfy F_0 < 0, got ${f0}`);
        assert.ok(f1 > 0, `${preset}: stalk sample should satisfy F_1 > 0, got ${f1}`);
        assert.ok(pField < 0, `${preset}: stalk parenchyma field must be solid (< 0), got ${pField}`);
      }
    }

    // Alternating Tissue / Elemental shell polarity across layers and packed GPU buffer
    const packed = packSceneBuffersGpu(scene, makeDefaultCamera(scene, 64, 64), [{}]);
    const { layers: gpuLayerBuf } = resolvePackedGpuViews(packed);
    assert.ok(gpuLayerBuf, `${preset}: missing packed layer buffer`);
    const gpuF32 = new Float32Array(
      gpuLayerBuf.buffer,
      gpuLayerBuf.byteOffset,
      gpuLayerBuf.byteLength / 4
    );
    for (let k = 0; k < scene.layers.length - 1; k++) {
      const roleA = scene.layers[k].shellRole ?? scene.layers[k].polarity;
      const roleB = scene.layers[k + 1].shellRole ?? scene.layers[k + 1].polarity;
      assert.notEqual(roleA, roleB, `${preset}: shellRole did not alternate at layer ${k}->${k + 1}`);
      const gpuRoleA = gpuF32[k * 24 + 11];
      const gpuRoleB = gpuF32[(k + 1) * 24 + 11];
      assert.notEqual(gpuRoleA, gpuRoleB, `${preset}: GPU shellRole did not alternate at layer ${k}->${k + 1}`);
    }

    // Bounded Lucas/Pisano/Cassini modulation on every layer
    let anyModulated = false;
    for (const layer of scene.layers) {
      const { deltaMax } = getLayerGeom(layer);
      for (let it = 0; it < 12; it++) {
        const theta = (2 * Math.PI * it) / 12;
        for (let ip = 0; ip < 12; ip++) {
          const psi = (2 * Math.PI * ip) / 12;
          const delta = extractDelta(evalHarmonicDeltaAndPartials(layer, theta, psi));
          assert.ok(Number.isFinite(delta));
          assert.ok(
            Math.abs(delta) <= deltaMax + 1e-12,
            `${preset}: |delta|=${Math.abs(delta)} exceeded deltaMax=${deltaMax}`
          );
          if (Math.abs(delta) > 1e-7) anyModulated = true;
        }
      }
    }
    assert.ok(anyModulated, `${preset}: expected non-zero bounded harmonic modulation`);
  }

  // 8-aspect partition of unity sum == 1 (< 1e-12)
  const seenDominantAspects = new Set();
  for (let it = 0; it < 16; it++) {
    const theta = (2 * Math.PI * it) / 16;
    for (let ip = 0; ip < 16; ip++) {
      const psi = (2 * Math.PI * ip) / 16;
      const weights = extractAspectWeights(evalAspectWeights8(theta, psi));
      let sum = 0;
      let bestIdx = 0;
      for (let a = 0; a < 8; a++) {
        assert.ok(Number.isFinite(weights[a]) && weights[a] >= -1e-15, `Negative/NaN aspect weight: ${weights[a]}`);
        sum += weights[a];
        if (weights[a] > weights[bestIdx]) bestIdx = a;
      }
      seenDominantAspects.add(bestIdx);
      assert.ok(Math.abs(sum - 1.0) < 1e-12, `8-aspect weights sum=${sum} deviates from 1.0`);
    }
  }
  assert.ok(seenDominantAspects.size >= 4, 'Expected multiple distinct dominant aspects across (theta, psi)');
});

test('Gate N3: O(1/K) harmonic decay, Ferrari quartic < 1e-6, safeguarded 3-step Halley < 1e-4 (>=1000 rays), and glog/gexp co-expansion', () => {
  // 1. O(1/K) harmonic amplitude & 2nd-derivative decay across K in [2..34]
  const h = 1e-3;
  const decayMetrics = [];
  for (const K of K_SWEEP) {
    const scene = buildNestedPreset('folding_shoot_13', { layers: K });
    let maxAmp = 0;
    let maxD2 = 0;
    for (const layer of scene.layers) {
      for (let it = 0; it < 16; it++) {
        const theta = (2 * Math.PI * it) / 16;
        for (let ip = 0; ip < 12; ip++) {
          const psi = (2 * Math.PI * ip) / 12;
          const d0 = extractDelta(evalHarmonicDeltaAndPartials(layer, theta, psi));
          const dtP = extractDelta(evalHarmonicDeltaAndPartials(layer, theta + h, psi));
          const dtM = extractDelta(evalHarmonicDeltaAndPartials(layer, theta - h, psi));
          const dpP = extractDelta(evalHarmonicDeltaAndPartials(layer, theta, psi + h));
          const dpM = extractDelta(evalHarmonicDeltaAndPartials(layer, theta, psi - h));
          const d2t = Math.abs(dtP - 2 * d0 + dtM) / (h * h);
          const d2p = Math.abs(dpP - 2 * d0 + dpM) / (h * h);
          maxAmp = Math.max(maxAmp, Math.abs(d0));
          maxD2 = Math.max(maxD2, d2t, d2p);
        }
      }
    }
    decayMetrics.push({ K, maxAmp, maxD2 });
  }

  for (let i = 1; i < decayMetrics.length; i++) {
    const prev = decayMetrics[i - 1];
    const cur = decayMetrics[i];
    assert.ok(
      cur.maxAmp <= prev.maxAmp + 1e-12,
      `Amplitude failed to decay from K=${prev.K} (${prev.maxAmp}) to K=${cur.K} (${cur.maxAmp})`
    );
    assert.ok(
      cur.maxD2 <= prev.maxD2 + 1e-9,
      `2nd derivative failed to decay from K=${prev.K} (${prev.maxD2}) to K=${cur.K} (${cur.maxD2})`
    );
  }
  const first = decayMetrics[0];
  const last = decayMetrics[decayMetrics.length - 1];
  assert.ok(last.maxAmp < first.maxAmp * 0.25, `Expected >=4x amplitude drop from K=2 to K=34: ${first.maxAmp} -> ${last.maxAmp}`);
  assert.ok(last.maxD2 < first.maxD2 * 0.25, `Expected >=4x 2nd-deriv drop from K=2 to K=34: ${first.maxD2} -> ${last.maxD2}`);
  const scaledAmps = decayMetrics.map((m) => m.K * m.maxAmp);
  assert.ok(
    Math.max(...scaledAmps) <= 4.0 * Math.min(...scaledAmps),
    `Expected O(1/K) scaling on K*maxAmp across [2..34], got ${scaledAmps.join(', ')}`
  );

  // 2. Ferrari quartic root residual < 1e-6
  let ferrariRootCount = 0;
  const torusParams = [
    { R: 1.0, r: 0.45 },
    { R: 0.65, r: 0.63 },
    { R: 1.4, r: 0.35 }
  ];
  for (const { R, r } of torusParams) {
    for (let i = 0; i < 40; i++) {
      const theta = (i * 2.399963229728653) % (2 * Math.PI);
      const psi = ((i * 0.618033988749895) % 1) * 2 * Math.PI;
      const targetPt = [
        (R + r * Math.cos(psi)) * Math.cos(theta),
        r * Math.sin(psi),
        (R + r * Math.cos(psi)) * Math.sin(theta)
      ];
      const ang = (i * 1.13) % (2 * Math.PI);
      const ro = [3.2 * Math.cos(ang), 1.4 * Math.sin(i * 0.7), 3.2 * Math.sin(ang)];
      const rd = norm3([targetPt[0] - ro[0], targetPt[1] - ro[1], targetPt[2] - ro[2]]);
      const rawRoots = solveFerrariIsoTorusQuartic(ro[0], ro[1], ro[2], rd[0], rd[1], rd[2], R, r);
      const roots = Array.isArray(rawRoots) ? rawRoots : (rawRoots?.roots ?? []);
      assert.ok(roots.length >= 1, `Ferrari quartic missed guaranteed intersection ray ${i}`);
      for (const t of roots) {
        if (!Number.isFinite(t)) continue;
        const px = ro[0] + t * rd[0];
        const py = ro[1] + t * rd[1];
        const pz = ro[2] + t * rd[2];
        const isoResidual = Math.abs(Math.hypot(Math.hypot(px, pz) - R, py) - r);
        assert.ok(isoResidual < 1e-6, `Ferrari quartic iso-torus residual ${isoResidual} >= 1e-6`);
        ferrariRootCount += 1;
      }
    }
  }
  assert.ok(ferrariRootCount >= 120, `Expected >= 120 verified Ferrari roots, got ${ferrariRootCount}`);

  // 3. Secant-seeded safeguarded 3-step Halley residual |F_k(o+t*d)| < 1e-4 across >= 1000 rays
  let halleyTotalRays = 0;
  let halleyHits = 0;
  for (let pIdx = 0; pIdx < PRESET_NAMES.length; pIdx++) {
    const preset = PRESET_NAMES[pIdx];
    const scene = buildNestedPreset(preset);
    const numLayers = scene.layers.length;
    const raysForPreset = 220;
    for (let i = 0; i < raysForPreset; i++) {
      const layerIdx = i % numLayers;
      const layer = scene.layers[layerIdx];
      const { center, R, r, b } = getLayerGeom(layer);
      const theta = ((i + pIdx * 37) * 2.399963229728653) % (2 * Math.PI);
      const psi = (((i + pIdx * 19) * 0.618033988749895) % 1) * 2 * Math.PI;
      const pSurf = projectPointOntoLayerSurface(layer, theta, psi);

      const viewTheta = theta + 0.35 * Math.sin(i * 0.9);
      const viewElev = 0.6 * Math.sin(i * 0.43);
      const radiusOut = 3.2 * Math.max(R + r, b, 1.0);
      const ro = [
        center[0] + radiusOut * Math.cos(viewElev) * Math.cos(viewTheta),
        center[1] + radiusOut * Math.sin(viewElev),
        center[2] + radiusOut * Math.cos(viewElev) * Math.sin(viewTheta)
      ];
      const rd = norm3([pSurf[0] - ro[0], pSurf[1] - ro[1], pSurf[2] - ro[2]]);
      halleyTotalRays += 1;

      const hit = intersectLayerRayHalley(layer, ro, rd);
      const tHit = typeof hit === 'number'
        ? hit
        : (hit && hit.hit !== false && Number.isFinite(hit.t) ? hit.t : null);
      if (tHit !== null && tHit > 0) {
        const pHit = [ro[0] + tHit * rd[0], ro[1] + tHit * rd[1], ro[2] + tHit * rd[2]];
        const fRes = Math.abs(evaluateLayerField(layer, pHit));
        assert.ok(
          fRes < 1e-4,
          `${preset} layer ${layerIdx} ray ${i}: Halley residual |F_k|=${fRes} >= 1e-4`
        );
        halleyHits += 1;
      }

      if (i < 25) {
        const multiRes = intersectNestedManifoldRayHalley(scene, ro, rd);
        const hitsList = Array.isArray(multiRes)
          ? multiRes
          : (multiRes && multiRes.hit !== false && Number.isFinite(multiRes.t) ? [multiRes] : []);
        for (const mh of hitsList) {
          if (!Number.isFinite(mh.t) || mh.t <= 0) continue;
          const mLayerIdx = mh.layerIndex ?? mh.layerIdx ?? mh.k ?? 0;
          const pMulti = [ro[0] + mh.t * rd[0], ro[1] + mh.t * rd[1], ro[2] + mh.t * rd[2]];
          const fMulti = Math.abs(evaluateLayerField(scene.layers[mLayerIdx], pMulti));
          assert.ok(fMulti < 1e-4, `${preset} manifold Halley residual |F_${mLayerIdx}|=${fMulti} >= 1e-4`);
        }
      }
    }
  }
  assert.ok(halleyTotalRays >= 1000, `Expected >= 1000 rays, tested ${halleyTotalRays}`);
  assert.ok(halleyHits >= 1000, `Expected >= 1000 verified Halley hits, got ${halleyHits}`);

  // 4. Strict monotonic glog/gexp co-expansion of M_0(t) across t in [0, 1]
  const tGrid = [0, 0.1, 0.25, 0.4, 0.55, 0.7, 0.85, 1.0];
  let prevR0 = -Infinity;
  let prevB0 = -Infinity;
  for (const t of tGrid) {
    const co = coExpandOuterTorusGlog(t);
    const R0 = co.majorR ?? co.R0 ?? co.R;
    const r0 = co.minorR ?? co.r0 ?? co.r;
    const b0 = co.minorB ?? co.b0 ?? co.b;
    const eps0 = co.eps0 ?? (R0 - r0);
    assert.ok(R0 > prevR0, `coExpandOuterTorusGlog R_0(${t})=${R0} not strictly > ${prevR0}`);
    assert.ok(b0 > prevB0, `coExpandOuterTorusGlog b_0(${t})=${b0} not strictly > ${prevB0}`);
    assert.ok(eps0 >= 0.008 - 1e-9 && eps0 <= 0.020 + 1e-9, `coExpandOuterTorusGlog eps_0(${t})=${eps0} out of [0.008, 0.020]`);
    prevR0 = R0;
    prevB0 = b0;
  }

  let prevPresetR0 = -Infinity;
  let prevPresetB0 = -Infinity;
  for (const t of [0, 0.25, 0.5, 0.75, 1.0]) {
    const sceneT = buildNestedPreset('folding_shoot_13', { growth: t });
    const g0 = getLayerGeom(sceneT.layers[0]);
    assert.ok(g0.R > prevPresetR0, `Preset growth=${t} R_0=${g0.R} did not strictly increase`);
    assert.ok(g0.b > prevPresetB0, `Preset growth=${t} b_0=${g0.b} did not strictly increase`);
    prevPresetR0 = g0.R;
    prevPresetB0 = g0.b;
  }
});

test('Gate N4: Pinch-Window identity, overflow-free smaxBeta, 100% outer invisibility, Fresnel diaphanous, and meridian cutaway', () => {
  // 1. Overflow-free smaxBeta at |a - b| = 1e6
  const s1 = smaxBeta(1e6, 0, 64);
  const s2 = smaxBeta(0, 1e6, 64);
  const s3 = smaxBeta(1e6, -1e6, 64);
  const s4 = smaxBeta(-1e6, 1e6, 64);
  const sEq = smaxBeta(42, 42, 64);
  for (const v of [s1, s2, s3, s4, sEq]) {
    assert.ok(Number.isFinite(v), `smaxBeta produced non-finite value: ${v}`);
  }
  assert.ok(Math.abs(s1 - 1e6) < 1e-9);
  assert.ok(Math.abs(s2 - 1e6) < 1e-9);
  assert.ok(Math.abs(s3 - 1e6) < 1e-9);
  assert.ok(Math.abs(s4 - 1e6) < 1e-9);
  assert.ok(Math.abs(sEq - (42 + Math.LN2 / 64)) < 1e-12);

  // 2. Exact Pinch-Window identity W_{2m}(x) = F_{2m+1}(x) - F_{2m}(x) (< 1e-12)
  //    AND 100% outer-equator + outer-cap W_{2m} < tauPinch across all 5 presets
  for (const preset of PRESET_NAMES) {
    const scene = buildNestedPreset(preset, { diaphanous: 'off' });
    const tauPinch = scene.tauPinch;
    assert.ok(Number.isFinite(tauPinch) && tauPinch > 0, `${preset}: missing positive tauPinch`);

    const pairCount = Math.floor(scene.layers.length / 2);
    for (let m = 0; m < pairCount; m++) {
      const outer = scene.layers[2 * m];
      const inner = scene.layers[2 * m + 1];
      const gO = getLayerGeom(outer);
      const gI = getLayerGeom(inner);

      for (let it = 0; it < 16; it++) {
        const theta = (2 * Math.PI * it) / 16;
        // Outer equator midpoint between M_{2m} and M_{2m+1}
        const rhoEq = 0.5 * ((gO.R + gO.r) + (gI.R + gI.r));
        const pEq = localToWorld(outer, [rhoEq * Math.cos(theta), 0, rhoEq * Math.sin(theta)]);
        const wEq = evalPinchWallThickness(scene, pEq, m);
        const fDiffEq = evaluateLayerField(inner, pEq) - evaluateLayerField(outer, pEq);
        assert.ok(Math.abs(wEq - fDiffEq) < 1e-12, `${preset} m=${m} eq: W_2m mismatch ${Math.abs(wEq - fDiffEq)}`);
        assert.ok(
          wEq < tauPinch,
          `${preset} m=${m} eq theta=${theta.toFixed(2)}: W_${2 * m}=${wEq} >= tauPinch=${tauPinch}`
        );

        // Outer top and bottom polar caps above/below R_{2m+1}
        const under = Math.max(0, gO.r * gO.r - (gI.R - gO.R) * (gI.R - gO.R));
        const yOuterAtRNext = (gO.b / gO.r) * Math.sqrt(under);
        const yCap = 0.5 * (yOuterAtRNext + gI.b);
        for (const sgn of [1, -1]) {
          const pCap = localToWorld(outer, [gI.R * Math.cos(theta), sgn * yCap, gI.R * Math.sin(theta)]);
          const wCap = evalPinchWallThickness(scene, pCap, m);
          const fDiffCap = evaluateLayerField(inner, pCap) - evaluateLayerField(outer, pCap);
          assert.ok(Math.abs(wCap - fDiffCap) < 1e-12, `${preset} m=${m} cap: W_2m mismatch`);
          assert.ok(
            wCap < tauPinch,
            `${preset} m=${m} cap sgn=${sgn} theta=${theta.toFixed(2)}: W_${2 * m}=${wCap} >= tauPinch=${tauPinch}`
          );
        }
      }
    }
  }

  // 3. Optical ray invisibility at outer equator & outer cap under diaphanous='off',
  //    plus distinct Fresnel membrane under diaphanous='on', plus meridian cutaway
  const shootOff = buildNestedPreset('folding_shoot_13', { diaphanous: 'off' });
  const shootOn = buildNestedPreset('folding_shoot_13', { diaphanous: 'on' });
  const g0 = getLayerGeom(shootOff.layers[0]);
  const g1 = getLayerGeom(shootOff.layers[1]);
  const c0 = g0.center;

  const rdHoriz = [0, 0, -1];
  const rayStartZ = c0[2] + 2.5 * Math.max(g0.R + g0.r, g0.b);

  // Outer-equator grazing ray passing solely through M_0..M_1 outer equatorial skin
  const xEq = c0[0] + 0.5 * ((g0.R + g0.r) + (g1.R + g1.r));
  const roEq = [xEq, c0[1], rayStartZ];
  const roMissEq = [c0[0] + g0.R + g0.r + 0.8, c0[1], rayStartZ];
  const colEqOff = extractRayColor(traceNestedRayCpu(shootOff, roEq, rdHoriz, { diaphanous: 'off' }));
  const colMissEq = extractRayColor(traceNestedRayCpu(shootOff, roMissEq, rdHoriz, { diaphanous: 'off' }));
  assert.ok(
    maxRgbDiff(colEqOff, colMissEq) <= 2.0,
    `Outer equator must be 100% transparent under diaphanous='off': diff=${maxRgbDiff(colEqOff, colMissEq)}`
  );

  // Outer-cap horizontal ray passing solely through M_0..M_1 outer top cap skin
  const yOuterAtR1 = (g0.b / g0.r) * Math.sqrt(Math.max(0, g0.r * g0.r - (g1.R - g0.R) * (g1.R - g0.R)));
  const yCapMid = c0[1] + 0.5 * (yOuterAtR1 + g1.b);
  const roCap = [c0[0] + g1.R, yCapMid, rayStartZ];
  const roMissCap = [c0[0] + g0.R + g0.r + 0.8, yCapMid, rayStartZ];
  const colCapOff = extractRayColor(traceNestedRayCpu(shootOff, roCap, rdHoriz, { diaphanous: 'off' }));
  const colMissCap = extractRayColor(traceNestedRayCpu(shootOff, roMissCap, rdHoriz, { diaphanous: 'off' }));
  assert.ok(
    maxRgbDiff(colCapOff, colMissCap) <= 2.0,
    `Outer cap must be 100% transparent under diaphanous='off': diff=${maxRgbDiff(colCapOff, colMissCap)}`
  );

  // Internal stalk ray must hit solid shaded stalk under diaphanous='off'
  const eps0 = g0.R - g0.r;
  const inner1 = g1.R - g1.r;
  const xStalk = c0[0] + 0.5 * (eps0 + inner1);
  const roStalk = [xStalk, c0[1], rayStartZ];
  const colStalkOff = extractRayColor(traceNestedRayCpu(shootOff, roStalk, rdHoriz, { diaphanous: 'off' }));
  assert.ok(
    maxRgbDiff(colStalkOff, colMissEq) > 12.0,
    `Internal stalk must be visibly shaded under diaphanous='off' (diff=${maxRgbDiff(colStalkOff, colMissEq)})`
  );

  // Under diaphanous='on', outer equator & cap Fresnel membranes must be visible
  const colEqOn = extractRayColor(traceNestedRayCpu(shootOn, roEq, rdHoriz, { diaphanous: 'on' }));
  const colCapOn = extractRayColor(traceNestedRayCpu(shootOn, roCap, rdHoriz, { diaphanous: 'on' }));
  assert.ok(
    maxRgbDiff(colEqOn, colMissEq) > 4.0 || maxRgbDiff(colCapOn, colMissCap) > 4.0,
    'Expected visible Fresnel membrane pixels at outer equator/cap under diaphanous="on"'
  );

  // Full-image comparison: diaphanous off vs on, and cutaway interior exposure
  const cam = makeDefaultCamera(shootOff, 48, 48);
  const imgOff = extractRgbaBuffer(renderNestedSceneCpu(shootOff, cam, { width: 48, height: 48, diaphanous: 'off' }));
  const imgOn = extractRgbaBuffer(renderNestedSceneCpu(shootOn, cam, { width: 48, height: 48, diaphanous: 'on' }));
  let diffOnOff = 0;
  for (let i = 0; i < imgOff.length; i += 4) {
    const d = Math.abs(imgOff[i] - imgOn[i]) + Math.abs(imgOff[i + 1] - imgOn[i + 1]) + Math.abs(imgOff[i + 2] - imgOn[i + 2]);
    if (d > 8) diffOnOff += 1;
  }
  assert.ok(diffOnOff >= 40, `Expected >= 40 distinct Fresnel membrane pixels between diaphanous off/on, got ${diffOnOff}`);

  // Meridian cutaway exposes interior layers compared to uncut diaphanous='on'
  const shootCut = buildNestedPreset('folding_shoot_13', {
    diaphanous: 'on',
    cutaway: true,
    cutawayMin: -0.35,
    cutawayMax: 2.15
  });
  const imgCut = extractRgbaBuffer(renderNestedSceneCpu(shootCut, cam, {
    width: 48,
    height: 48,
    diaphanous: 'on',
    cutaway: true,
    cutawayMin: -0.35,
    cutawayMax: 2.15
  }));
  let diffCut = 0;
  for (let i = 0; i < imgOn.length; i += 4) {
    const d = Math.abs(imgCut[i] - imgOn[i]) + Math.abs(imgCut[i + 1] - imgOn[i + 1]) + Math.abs(imgCut[i + 2] - imgOn[i + 2]);
    if (d > 8) diffCut += 1;
  }
  assert.ok(diffCut >= 25, `Expected meridian cutaway to alter >= 25 interior pixels, got ${diffCut}`);
});

test('Gate N5: Analytical gradients < 1e-4, 96B/96B/32B GPU structs, WGSL hygiene, Dawn WebGPU compile & CPU/GPU parity >= 26 dB', async () => {
  // 1. Analytical smaxBetaGrad, evaluateLayerFieldAndGrad, evalTissueParenchymaFieldAndGrad vs central differences
  const fdH = 1e-5;
  const smaxPairs = [
    [0.12, -0.05, 64],
    [0.01, 0.01, 64],
    [-0.4, 0.2, 48],
    [1e6, 0, 64],
    [0, 1e6, 64]
  ];
  for (const [a, b, beta] of smaxPairs) {
    const daFd = (smaxBeta(a + fdH, b, beta) - smaxBeta(a - fdH, b, beta)) / (2 * fdH);
    const dbFd = (smaxBeta(a, b + fdH, beta) - smaxBeta(a, b - fdH, beta)) / (2 * fdH);
    if (smaxBetaGrad.length >= 4) {
      const ga = [0.7, -0.3, 0.25];
      const gb = [-0.4, 0.8, 0.15];
      const gOutRaw = smaxBetaGrad(a, b, ga, gb, beta);
      const gOut = Array.isArray(gOutRaw) || ArrayBuffer.isView(gOutRaw)
        ? gOutRaw
        : (gOutRaw?.grad ?? gOutRaw?.gradient);
      const expected = [0, 1, 2].map((idx) => daFd * ga[idx] + dbFd * gb[idx]);
      const l2 = Math.hypot(gOut[0] - expected[0], gOut[1] - expected[1], gOut[2] - expected[2]);
      assert.ok(l2 < 1e-4, `smaxBetaGrad L2 error ${l2} >= 1e-4 for (${a}, ${b})`);
    } else {
      const res = smaxBetaGrad(a, b, beta);
      let wa;
      let wb;
      if (Array.isArray(res) || ArrayBuffer.isView(res)) {
        wa = res[0];
        wb = res[1];
      } else {
        wa = res?.wa ?? res?.da ?? res?.dA ?? res?.wA;
        wb = res?.wb ?? res?.db ?? res?.dB ?? res?.wB;
      }
      assert.ok(Math.hypot(wa - daFd, wb - dbFd) < 1e-4, `smaxBetaGrad error for (${a}, ${b})`);
      assert.ok(Math.abs(wa + wb - 1.0) < 1e-6);
    }
  }

  for (const preset of PRESET_NAMES) {
    const scene = buildNestedPreset(preset);
    for (let k = 0; k < scene.layers.length; k++) {
      const layer = scene.layers[k];
      const theta = 0.73 + k * 0.41;
      const psi = 0.85 + k * 0.29;
      const pSurf = projectPointOntoLayerSurface(layer, theta, psi);
      // Offset slightly off the exact surface while avoiding toroidal axis singularities
      const { value: fVal, grad } = extractFieldAndGrad(evaluateLayerFieldAndGrad(layer, pSurf));
      assert.ok(Number.isFinite(fVal));
      const fd = [0, 0, 0];
      for (let axis = 0; axis < 3; axis++) {
        const pP = [...pSurf];
        const pM = [...pSurf];
        pP[axis] += fdH;
        pM[axis] -= fdH;
        fd[axis] = (evaluateLayerField(layer, pP) - evaluateLayerField(layer, pM)) / (2 * fdH);
      }
      const errL2 = Math.hypot(grad[0] - fd[0], grad[1] - fd[1], grad[2] - fd[2]);
      assert.ok(
        errL2 < 1e-4,
        `${preset} layer ${k}: evaluateLayerFieldAndGrad L2 error ${errL2} >= 1e-4`
      );
    }

    // Verify evalTissueParenchymaFieldAndGrad analytical chain-rule gradient
    const g0 = getLayerGeom(scene.layers[0]);
    const g1 = getLayerGeom(scene.layers[1]);
    const rhoMid = 0.5 * ((g0.R - g0.r) + (g1.R - g1.r));
    const pStalk = localToWorld(scene.layers[0], [rhoMid * Math.cos(0.4), 0.02, rhoMid * Math.sin(0.4)]);
    const { grad: pGrad } = extractFieldAndGrad(evalTissueParenchymaFieldAndGrad(scene, pStalk, 0));
    const pFd = [0, 0, 0];
    for (let axis = 0; axis < 3; axis++) {
      const pP = [...pStalk];
      const pM = [...pStalk];
      pP[axis] += fdH;
      pM[axis] -= fdH;
      const vP = extractFieldAndGrad(evalTissueParenchymaFieldAndGrad(scene, pP, 0)).value;
      const vM = extractFieldAndGrad(evalTissueParenchymaFieldAndGrad(scene, pM, 0)).value;
      pFd[axis] = (vP - vM) / (2 * fdH);
    }
    const pErr = Math.hypot(pGrad[0] - pFd[0], pGrad[1] - pFd[1], pGrad[2] - pFd[2]);
    assert.ok(pErr < 1e-4, `${preset}: evalTissueParenchymaFieldAndGrad L2 error ${pErr} >= 1e-4`);
  }

  // 2. GPU struct byte sizes (96B / 96B / 32B) and layout checks
  assert.equal(SCENE_UNIFORMS_BYTES, 96);
  assert.equal(NESTED_LAYER_GPU_BYTES, 96);
  assert.equal(INSTANCE_XFORM_GPU_BYTES, 32);

  const scene13 = buildNestedPreset('folding_shoot_13', { diaphanous: 'on', cutaway: true });
  const cam64 = makeDefaultCamera(scene13, 64, 64);
  const instances4 = [
    { offset: [0, 0, 0], scale: 1, rotorQuat: [0, 0, 0, 1] },
    { offset: [2.2, 0, 0], scale: 0.85, rotorQuat: [0, 0, 0, 1] },
    { offset: [-2.2, 0, 0], scale: 0.85, rotorQuat: [0, 0, 0, 1] },
    { offset: [0, 0, -2.2], scale: 0.9, rotorQuat: [0, 0, 0, 1] }
  ];
  const packed = packSceneBuffersGpu(scene13, cam64, instances4, {
    width: 64,
    height: 64,
    diaphanous: 'on',
    cutaway: true
  });
  const views = resolvePackedGpuViews(packed);
  assert.ok(views.uniforms && views.layers && views.instances, 'Missing packed GPU buffer views');
  assert.equal(views.uniforms.byteLength, 96, 'SceneUniforms must be 96B');
  assert.equal(views.layers.byteLength, 96 * 13, 'NestedLayerGpu must be 96B * K');
  assert.equal(views.instances.byteLength, 32 * 4, 'InstanceXformGpu must be 32B * N');

  const u32Uniform = new Uint32Array(
    views.uniforms.buffer,
    views.uniforms.byteOffset,
    views.uniforms.byteLength / 4
  );
  assert.equal(u32Uniform[16], 64, 'SceneUniforms v4.x width mismatch');
  assert.equal(u32Uniform[17], 64, 'SceneUniforms v4.y height mismatch');
  assert.equal(u32Uniform[18], 13, 'SceneUniforms v4.z layerCount mismatch');
  assert.notEqual(u32Uniform[19] & 1, 0, 'SceneUniforms v4.w bit0 diaphanousOn mismatch');
  assert.notEqual(u32Uniform[19] & 2, 0, 'SceneUniforms v4.w bit1 cutawayOn mismatch');
  assert.equal(u32Uniform[19] >>> 8, 4, 'SceneUniforms v4.w instanceCount mismatch');

  // 3. WGSL reserved word hygiene
  const wgslSrc = fs.readFileSync(WGSL_PATH, 'utf8');
  const reservedMatch = wgslSrc.match(/\b(mod|target|sample|filter|smooth|linear|active|final)\b/);
  assert.equal(
    reservedMatch,
    null,
    `WGSL must have zero reserved words, found "${reservedMatch?.[0]}"`
  );
  assert.ok(wgslSrc.includes('struct SceneUniforms'), 'WGSL missing struct SceneUniforms');
  assert.ok(wgslSrc.includes('struct NestedLayerGpu'), 'WGSL missing struct NestedLayerGpu');
  assert.ok(wgslSrc.includes('struct InstanceXformGpu'), 'WGSL missing struct InstanceXformGpu');

  // 4. Dawn WebGPU compilation & CPU/GPU parity (PSNR >= 26 dB / consistent hit mask)
  const dawnCtx = await createDawnGpuContext();
  cleanupResources.push(dawnCtx);
  assert.ok(dawnCtx && dawnCtx.device, 'Failed to acquire Dawn WebGPU device');

  const shaderModule = dawnCtx.device.createShaderModule({ code: wgslSrc });
  if (typeof shaderModule.getCompilationInfo === 'function') {
    const info = await shaderModule.getCompilationInfo();
    const errors = (info?.messages || []).filter((m) => m.type === 'error');
    assert.equal(
      errors.length,
      0,
      `Dawn WGSL compilation errors:\n${errors.map((e) => `L${e.lineNum}:${e.linePos} ${e.message}`).join('\n')}`
    );
  }

  const renderer = new NestedEnclosingGpuRenderer({ wgslPath: WGSL_PATH });
  cleanupResources.push(renderer);
  if (typeof renderer.init === 'function') {
    await renderer.init();
  }
  assert.ok(renderer.device && renderer.backend !== 'cpu', 'Renderer must run on Dawn WebGPU backend');

  for (const mode of ['off', 'on']) {
    const sceneMode = buildNestedPreset('folding_shoot_13', { diaphanous: mode });
    const renderOpts = { width: 64, height: 64, diaphanous: mode };
    const cpuRgba = extractRgbaBuffer(renderNestedSceneCpu(sceneMode, cam64, renderOpts));
    const gpuRes = typeof renderer.render === 'function'
      ? await renderer.render(sceneMode, cam64, renderOpts)
      : await renderer.renderScene(sceneMode, cam64, renderOpts);
    const gpuRgba = extractRgbaBuffer(gpuRes);

    assert.equal(gpuRgba.length, 64 * 64 * 4);
    const psnr = computePsnrRgba(cpuRgba, gpuRgba);
    assert.ok(psnr >= 26.0, `CPU/GPU parity PSNR=${psnr.toFixed(2)} dB < 26 dB (diaphanous=${mode})`);

    const cpuMask = computeImageEdgeHitMask(cpuRgba, 64, 64);
    const gpuMask = computeImageEdgeHitMask(gpuRgba, 64, 64);
    let intersectCount = 0;
    let unionCount = 0;
    let agreeCount = 0;
    for (let i = 0; i < cpuMask.length; i++) {
      if (cpuMask[i] === gpuMask[i]) agreeCount += 1;
      if (cpuMask[i] && gpuMask[i]) intersectCount += 1;
      if (cpuMask[i] || gpuMask[i]) unionCount += 1;
    }
    const maskAgree = agreeCount / cpuMask.length;
    const maskIoU = unionCount > 0 ? intersectCount / unionCount : 1;
    assert.ok(maskAgree >= 0.90, `CPU/GPU hit mask agreement ${maskAgree.toFixed(3)} < 0.90`);
    assert.ok(maskIoU >= 0.75, `CPU/GPU hit mask IoU ${maskIoU.toFixed(3)} < 0.75`);
  }
});

test('Gate N6: NMT5 magic 0x4E4D5435, zero IEEE-float APIs, >= 2.5x compression, truncation Matryoshka preservation, PSNR >= 36 dB, and 100% 1-bit CRC16 rejection', () => {
  assert.equal(NMT5_MAGIC, 0x4E4D5435);

  const codecSrc = fs.readFileSync(CODEC_PATH, 'utf8');
  assertPositiveJsModuleContracts(codecSrc, {
    label: 'NestedManifoldLayerWireCodec.js',
    checkTypedArrays: true,
    checkRightShifts: true,
    requireHeadlessGlobalsOnly: true
  });

  // Verify compression >= 2.5x for K >= 13 and round-trip Matryoshka inclusion
  for (const K of [2, 5, 8, 13, 21, 34]) {
    const scene = buildNestedPreset('folding_shoot_13', { layers: K, diaphanous: 'on' });
    const encoded = toUint8Array(encodeNestedManifoldNmt5(scene));
    assert.equal(encoded[0], 0x4e);
    assert.equal(encoded[1], 0x4d);
    assert.equal(encoded[2], 0x54);
    assert.equal(encoded[3], 0x35);

    const payload = encoded.subarray(0, encoded.length - 2);
    const tailCrc = (encoded[encoded.length - 2] << 8) | encoded[encoded.length - 1];
    assert.equal(crc16Ccitt(payload), tailCrc, `K=${K}: CRC16-CCITT tail mismatch`);
    assert.equal(refCrc16Ccitt(payload), tailCrc, `K=${K}: CRC16-CCITT polynomial 0x1021 mismatch`);

    const rawFloat32Bytes = 96 * (K + 1);
    const ratio = rawFloat32Bytes / encoded.byteLength;
    if (K >= 13) {
      assert.ok(
        ratio >= 2.5,
        `K=${K}: NMT5 compression ratio ${ratio.toFixed(2)}x < 2.5x (${encoded.byteLength}B vs ${rawFloat32Bytes}B)`
      );
      const telemetry = inspectNmt5WireTelemetry(encoded, scene);
      assert.ok(telemetry, `K=${K}: missing telemetry from inspectNmt5WireTelemetry`);
    }

    const decoded = decodeNestedManifoldNmt5(encoded);
    assert.equal(decoded.layers.length, K, `K=${K}: decoded layer count mismatch`);
    assertStrictMatryoshkaInclusion(decoded, `NMT5-decoded K=${K}`, 8, 8);
  }

  // Prefix truncation preservation
  const scene21 = buildNestedPreset('branching_canopy_21');
  const enc21 = toUint8Array(encodeNestedManifoldNmt5(scene21));
  for (const targetK of [13, 8, 5, 2]) {
    const trunc = toUint8Array(truncateNestedNmt5Layers(enc21, targetK));
    assert.ok(trunc.byteLength < enc21.byteLength, `Truncated K=${targetK} should be smaller than K=21`);
    assert.equal(trunc[0], 0x4e);
    assert.equal(trunc[1], 0x4d);
    assert.equal(trunc[2], 0x54);
    assert.equal(trunc[3], 0x35);
    const tailCrc = (trunc[trunc.length - 2] << 8) | trunc[trunc.length - 1];
    assert.equal(crc16Ccitt(trunc.subarray(0, trunc.length - 2)), tailCrc);

    const decTrunc = decodeNestedManifoldNmt5(trunc);
    assert.equal(decTrunc.layers.length, targetK);
    assertStrictMatryoshkaInclusion(decTrunc, `NMT5-truncated 21->${targetK}`, 8, 8);
  }

  // Visual wire fidelity PSNR >= 36 dB
  for (const mode of ['off', 'on']) {
    const sceneOrig = buildNestedPreset('folding_shoot_13', { diaphanous: mode });
    const enc = toUint8Array(encodeNestedManifoldNmt5(sceneOrig));
    const sceneWire = decodeNestedManifoldNmt5(enc);
    const cam = makeDefaultCamera(sceneOrig, 64, 64);
    const origRgba = extractRgbaBuffer(renderNestedSceneCpu(sceneOrig, cam, { width: 64, height: 64, diaphanous: mode }));
    const wireRgba = extractRgbaBuffer(renderNestedSceneCpu(sceneWire, cam, { width: 64, height: 64, diaphanous: mode }));
    const psnr = computePsnrRgba(origRgba, wireRgba);
    assert.ok(psnr >= 36.0, `NMT5 compare-wire PSNR=${psnr.toFixed(2)} dB < 36 dB (diaphanous=${mode})`);
  }

  // 100% single-bit error rejection across all bit positions via CRC16-CCITT
  const scene13 = buildNestedPreset('folding_shoot_13');
  const enc13 = toUint8Array(encodeNestedManifoldNmt5(scene13));
  let totalFlips = 0;
  let rejectedFlips = 0;
  for (let byteIdx = 0; byteIdx < enc13.length; byteIdx++) {
    for (let bit = 0; bit < 8; bit++) {
      totalFlips += 1;
      const corrupted = enc13.slice();
      corrupted[byteIdx] ^= 1 << bit;
      let threw = false;
      try {
        decodeNestedManifoldNmt5(corrupted);
      } catch {
        threw = true;
      }
      if (threw) rejectedFlips += 1;
    }
  }
  assert.equal(
    rejectedFlips,
    totalFlips,
    `Expected 100% 1-bit error rejection (${rejectedFlips}/${totalFlips})`
  );
});

test('Gate N7: NestedEnclosingStudioCli.js programmatic & CLI execution, APNG orbit, 3WxH compare-wire, instances, fps-sweep & PNG CRC verification', async () => {
  // 1. Parser & media encoder unit verification
  const parsed = parseCliArgs([
    '--resolution', '96x64',
    '--layers', '13',
    '--growth', '0.8',
    '--preset', 'folding_shoot_13',
    '--diaphanous', 'both',
    '--cutaway',
    '--closeup',
    '--orbit', '6',
    '--compare-wire',
    '--instances', '4',
    '--fps-sweep',
    '--out-dir', '/tmp/nmt5_unit'
  ]);
  assert.ok(parsed && typeof parsed === 'object');

  const w = 16;
  const h = 12;
  const f0 = new Uint8Array(w * h * 4);
  const f1 = new Uint8Array(w * h * 4);
  for (let i = 0; i < w * h * 4; i += 4) {
    f0[i] = 40; f0[i + 1] = 180; f0[i + 2] = 90; f0[i + 3] = 255;
    f1[i] = 44; f1[i + 1] = 176; f1[i + 2] = 95; f1[i + 3] = 255;
  }
  const pngMeta = parseAndVerifyPngBuffer(encodePngRgba(f0, w, h), 'encodePngRgba');
  assert.equal(pngMeta.width, w);
  assert.equal(pngMeta.height, h);

  const apngMeta = parseAndVerifyPngBuffer(encodeApngRgba([f0, f1], w, h, 24), 'encodeApngRgba');
  assert.ok(apngMeta.chunkTypes.includes('acTL'), 'APNG missing acTL');
  assert.ok(apngMeta.chunkTypes.includes('fcTL'), 'APNG missing fcTL');
  assert.ok(apngMeta.chunkTypes.includes('fdAT'), 'APNG missing fdAT');
  assert.equal(apngMeta.acTLFrames, 2);

  const plate = composeWireComparePlate(f0, f1, w, h);
  assert.equal(plate.length, 3 * w * h * 4, 'compare-wire plate must be 3*W*H*4 bytes');
  assert.ok(computePsnrRgba(f0, f0) >= 99);

  // 2. Programmatic runStudioCli across all presets, diaphanous both, cutaway
  const dirPresets = createTempDir('numerak-n7-presets-');
  await runStudioCli([
    '--preset', 'all',
    '--resolution', '48x48',
    '--diaphanous', 'both',
    '--cutaway',
    '--out-dir', dirPresets
  ]);
  const presetPngs = findPngFilesRecursive(dirPresets);
  assert.ok(
    presetPngs.length >= 10,
    `Expected >= 10 PNGs (5 presets x 2 diaphanous modes), found ${presetPngs.length}`
  );
  for (const file of presetPngs) {
    const info = parseAndVerifyPngBuffer(fs.readFileSync(file), path.basename(file));
    assert.equal(info.width, 48);
    assert.equal(info.height, 48);
  }

  // 3. Programmatic runStudioCli for orbit APNG, 3WxH compare-wire, instances=4, fps-sweep
  const dirFeatures = createTempDir('numerak-n7-features-');
  const featureRes = await runStudioCli([
    '--preset', 'folding_shoot_13',
    '--resolution', '48x48',
    '--orbit', '4',
    '--compare-wire',
    '--instances', '4',
    '--fps-sweep',
    '--out-dir', dirFeatures
  ]);
  assert.ok(featureRes !== undefined || findPngFilesRecursive(dirFeatures).length >= 2);
  const featurePngs = findPngFilesRecursive(dirFeatures);
  assert.ok(featurePngs.length >= 2, `Expected orbit & compare-wire PNGs, found ${featurePngs.length}`);

  let foundApng = false;
  let foundComparePlate = false;
  for (const file of featurePngs) {
    const info = parseAndVerifyPngBuffer(fs.readFileSync(file), path.basename(file));
    if (info.chunkTypes.includes('acTL') && info.chunkTypes.includes('fcTL') && info.chunkTypes.includes('fdAT')) {
      foundApng = true;
      assert.ok(info.acTLFrames >= 4, `Expected >= 4 orbit frames in acTL, got ${info.acTLFrames}`);
    }
    if (info.width === 48 * 3 && info.height === 48) {
      foundComparePlate = true;
    }
  }
  assert.ok(foundApng, 'Gate N7: --orbit did not produce a valid APNG with acTL/fcTL/fdAT');
  assert.ok(foundComparePlate, 'Gate N7: --compare-wire did not produce a 3W x H PNG plate');

  // 4. Real child-process CLI execution verifying clean exit (0 open handles)
  const dirCli = createTempDir('numerak-n7-cli-');
  const cliArgs = [
    CLI_PATH,
    '--preset', 'sprout_5',
    '--resolution', '48x48',
    '--diaphanous', 'both',
    '--cutaway',
    '--orbit', '3',
    '--compare-wire',
    '--instances', '4',
    '--fps-sweep',
    '--out-dir', dirCli
  ];
  const { stdout, stderr } = await execFileAsync(process.execPath, cliArgs, {
    cwd: NUMERAK_ROOT,
    timeout: 15000,
    maxBuffer: 4 * 1024 * 1024
  });
  assert.ok(typeof stdout === 'string' && typeof stderr === 'string');

  const cliPngs = findPngFilesRecursive(dirCli);
  assert.ok(cliPngs.length >= 2, `Expected >= 2 CLI output PNGs, found ${cliPngs.length}`);
  let cliApngOk = false;
  let cliCompareOk = false;
  for (const file of cliPngs) {
    const info = parseAndVerifyPngBuffer(fs.readFileSync(file), path.basename(file));
    if (info.chunkTypes.includes('acTL') && info.chunkTypes.includes('fcTL') && info.chunkTypes.includes('fdAT')) {
      cliApngOk = true;
    }
    if (info.width === 48 * 3 && info.height === 48) {
      cliCompareOk = true;
    }
  }
  assert.ok(cliApngOk, 'CLI subprocess --orbit APNG missing acTL/fcTL/fdAT');
  assert.ok(cliCompareOk, 'CLI subprocess --compare-wire 3W x H PNG missing');
});
    
