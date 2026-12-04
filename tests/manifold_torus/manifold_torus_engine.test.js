import { describe, it, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { performance } from 'node:perf_hooks';

import {
  PHI,
  INV_PHI,
  INV_PHI2,
  GLOAT16_NAR,
  GLOAT8_NAR,
  WIRE_MODES,
  crc16Ccitt,
  packLensHeader,
  unpackLensHeader,
  zigzagToPositiveInt,
  positiveIntToZigzag,
  projectiveReciprocalGloat,
  evalCollarBandValue,
  evalCollarSeamProfile,
  verifyCollarSeamC1,
  encodeUProb8Transmittance,
  decodeUProb8Transmittance,
  quantizeChannelsToGloat16,
  dequantizeChannelsFromGloat16,
  quantizeChannelsToGloat8,
  dequantizeChannelsFromGloat8,
  encodeManifoldWireFrame,
  decodeManifoldWireFrame,
  encodeMultiInstanceWirePacket,
  decodeMultiInstanceWirePacket,
  auditZeroFloat32WirePurity
} from '../../codec/ManifoldTorusGloatWireCodec.js';

import {
  CHANNEL_LAYOUT,
  HUYGENS_STEINER_BUDGET,
  LUCAS_11_CHECK,
  PRESET_NAMES,
  normalizePresetName,
  pullbackStereographicS3,
  projectStereographicR3,
  buildHurwitzH4Matrix,
  applyHurwitzH4Rotor,
  evalAspectPartitionOfUnity,
  evalWaveforms34,
  evalShellFieldFk,
  evalNegativeSpaceField,
  evalAnalyticalJacobianNormal,
  intersectBoundingQuarticTorus,
  solveRayHalley3Step,
  createPresetChannels,
  HarmonicParameterBank,
  ManifoldTorusGeneralEngine
} from '../../engine/manifold_torus/ManifoldTorusGeneralEngine.js';

import {
  ManifoldTorusWebGPURenderer,
  encodePngRgba,
  encodeApngRgbaFrames,
  composeWireComparisonPlate,
  parseStudioCliArgs,
  runStudioCli
} from '../../engine/manifold_torus/ManifoldTorusStudioCli.js';

const WGSL_PATH = new URL('../../engine/wgsl_libs/manifold_torus_intermanifold.wgsl', import.meta.url);

function halton(index, base) {
  let result = 0;
  let f = 1;
  let i = index;
  while (i > 0) {
    f /= base;
    result += f * (i % base);
    i = Math.floor(i / base);
  }
  return result;
}

function makeLcg(seed = 1337) {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(1664525, state) + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

function det4x4(m) {
  const a00 = m[0], a01 = m[1], a02 = m[2], a03 = m[3];
  const a10 = m[4], a11 = m[5], a12 = m[6], a13 = m[7];
  const a20 = m[8], a21 = m[9], a22 = m[10], a23 = m[11];
  const a30 = m[12], a31 = m[13], a32 = m[14], a33 = m[15];
  const b00 = a00 * a11 - a01 * a10;
  const b01 = a00 * a12 - a02 * a10;
  const b02 = a00 * a13 - a03 * a10;
  const b03 = a01 * a12 - a02 * a11;
  const b04 = a01 * a13 - a03 * a11;
  const b05 = a02 * a13 - a03 * a12;
  const b06 = a20 * a31 - a21 * a30;
  const b07 = a20 * a32 - a22 * a30;
  const b08 = a20 * a33 - a23 * a30;
  const b09 = a21 * a32 - a22 * a31;
  const b10 = a21 * a33 - a23 * a31;
  const b11 = a22 * a33 - a23 * a32;
  return b00 * b11 - b01 * b10 + b02 * b09 + b03 * b08 - b04 * b07 + b05 * b06;
}

describe('Book of Numerak Codebook IV — Manifold-Torus Engine & Wire Codec (Gates G1..G7)', () => {
  let sharedRenderer = null;

  async function getSharedRenderer() {
    if (!sharedRenderer) {
      sharedRenderer = new ManifoldTorusWebGPURenderer();
      await sharedRenderer.init();
    }
    return sharedRenderer;
  }

  after(async () => {
    if (sharedRenderer) {
      await sharedRenderer.dispose();
      sharedRenderer = null;
    }
  });

  it('G1: Stereographic S^3 pullback/projection and Hurwitz H4 SO(4) isoclinic orthogonality', () => {
    assert.equal(LUCAS_11_CHECK, 199);
    const rng = makeLcg(4242);
    for (let i = 0; i < 40; i++) {
      const x = (rng() - 0.5) * 6.0;
      const y = (rng() - 0.5) * 6.0;
      const z = (rng() - 0.5) * 6.0;
      const q = pullbackStereographicS3(x, y, z);
      const norm2 = q[0] * q[0] + q[1] * q[1] + q[2] * q[2] + q[3] * q[3];
      assert.ok(Math.abs(norm2 - 1.0) < 1e-12, `S^3 norm^2 drift: ${norm2}`);

      const pFromArr = projectStereographicR3(q);
      const pFromObj = projectStereographicR3({ qx: q[0], qy: q[1], qz: q[2], qw: q[3] });
      const pFromPos = projectStereographicR3(q[0], q[1], q[2], q[3]);
      for (let k = 0; k < 3; k++) {
        const ref = [x, y, z][k];
        assert.ok(Math.abs(pFromArr[k] - ref) < 1e-10);
        assert.ok(Math.abs(pFromObj[k] - ref) < 1e-10);
        assert.ok(Math.abs(pFromPos[k] - ref) < 1e-10);
      }

      const alpha4 = (rng() - 0.5) * Math.PI * 2;
      const gamma4 = (rng() - 0.5) * Math.PI * 2;
      const M = buildHurwitzH4Matrix(alpha4, gamma4);
      // Verify M^T M == I_4 and det(M) == +1
      for (let r = 0; r < 4; r++) {
        for (let c = 0; c < 4; c++) {
          let dot = 0;
          for (let k = 0; k < 4; k++) {
            dot += M[k * 4 + r] * M[k * 4 + c];
          }
          const expected = r === c ? 1.0 : 0.0;
          assert.ok(Math.abs(dot - expected) < 1e-12, `M^T M[${r},${c}] = ${dot}`);
        }
      }
      assert.ok(Math.abs(det4x4(M) - 1.0) < 1e-12, 'det(M) must be +1');

      const qp = applyHurwitzH4Rotor(q, alpha4, gamma4);
      const qpNorm2 = qp[0] * qp[0] + qp[1] * qp[1] + qp[2] * qp[2] + qp[3] * qp[3];
      assert.ok(Math.abs(qpNorm2 - 1.0) < 1e-12);
      const projRot = projectStereographicR3(qp);
      assert.ok(projRot.every((v) => Number.isFinite(v)));
    }
  });

  it('G2: Pure-Gloat 84B/44B wire invariants, Fibonacci 11-sync deltas, and CRC16 single-bit rejection', () => {
    // Zigzag bijection check: delta 0 -> 1 ('11')
    assert.equal(zigzagToPositiveInt(0), 1);
    assert.equal(positiveIntToZigzag(1), 0);
    for (let d = -200; d <= 200; d++) {
      assert.equal(positiveIntToZigzag(zigzagToPositiveInt(d)), d);
    }

    // Lens header enforcement (non-recursive pBits in 1..6)
    const lb = packLensHeader({ pBits: 3, alphaMode: 'super_octave', flags: 1 });
    const lu = unpackLensHeader(lb);
    assert.equal(lu.valid, true);
    assert.equal(lu.pBits, 3);
    assert.equal(lu.alphaMode, 'super_octave');
    assert.equal(lu.isRecursive, false);
    assert.throws(() => packLensHeader({ pBits: 2, alphaMode: 'recursive' }), /RECURSIVE_GTOWER_FORBIDDEN/);
    assert.throws(() => packLensHeader({ pBits: 0 }), RangeError);
    assert.throws(() => packLensHeader({ pBits: 7 }), RangeError);

    const ch = createPresetChannels('calibration_coin');
    const frame16 = encodeManifoldWireFrame(ch, WIRE_MODES.RAW_GLOAT16);
    const frame8 = encodeManifoldWireFrame(ch, WIRE_MODES.RAW_GLOAT8);
    const fib16 = encodeManifoldWireFrame(ch, WIRE_MODES.FIBONACCI_GLOAT16_DELTA);
    const fib8 = encodeManifoldWireFrame(ch, WIRE_MODES.FIBONACCI_GLOAT8_DELTA);

    assert.equal(frame16.length, 84, 'RAW_GLOAT16 must be exactly 84 bytes');
    assert.equal(frame8.length, 44, 'RAW_GLOAT8 must be exactly 44 bytes');
    assert.ok(fib16.length < 84, `Sparse Fibonacci Gloat16 should compress below 84B, got ${fib16.length}B`);
    assert.ok(fib8.length < 44, `Sparse Fibonacci Gloat8 should compress below 44B, got ${fib8.length}B`);

    const dec16 = decodeManifoldWireFrame(frame16);
    const decFib16 = decodeManifoldWireFrame(fib16);
    const dec8 = decodeManifoldWireFrame(frame8);
    const decFib8 = decodeManifoldWireFrame(fib8);
    assert.deepEqual(Array.from(decFib16.codewords), Array.from(dec16.codewords));
    assert.deepEqual(Array.from(decFib8.codewords), Array.from(dec8.codewords));

    // Single-bit corruption rejection across every single byte of 84B and 44B frames
    for (let i = 0; i < frame16.length; i++) {
      const corrupted = new Uint8Array(frame16);
      corrupted[i] ^= 1 << (i % 8);
      assert.throws(() => decodeManifoldWireFrame(corrupted), /CRC16_MISMATCH/);
    }
    for (let i = 0; i < frame8.length; i++) {
      const corrupted = new Uint8Array(frame8);
      corrupted[i] ^= 1 << (i % 8);
      assert.throws(() => decodeManifoldWireFrame(corrupted), /CRC16_MISMATCH/);
    }

    // Purity audit passes real frames and rejects 160-byte Float32 dumps
    const auditOk = auditZeroFloat32WirePurity(frame16);
    assert.equal(auditOk.ok, true);
    assert.equal(auditOk.pure, true);
    assert.equal(auditOk.crcValid, true);
    assert.equal(auditOk.sizeInvariantOk, true);

    const fakeFloat32 = new Uint8Array(new Float32Array(40).buffer);
    const auditBad = auditZeroFloat32WirePurity(fakeFloat32);
    assert.equal(auditBad.ok, false);
    assert.equal(auditBad.isFloat32Dump, true);
    assert.ok(auditBad.errors.includes('SUSPECTED_160B_FLOAT32_DUMP'));

    // Multi-instance batch wire packet
    const batch = encodeMultiInstanceWirePacket([
      { pos: [-1, 0, 0], scale: 0.8, channels: createPresetChannels('clifford_seed') },
      { pos: [1, 0.25, -0.5], scale: 1.1, channels: createPresetChannels('villarceau_shell') }
    ]);
    const decBatch = decodeMultiInstanceWirePacket(batch);
    assert.equal(decBatch.count, 2);
    assert.equal(decBatch.instances.length, 2);
    assert.ok(crc16Ccitt(batch.subarray(0, batch.length - 2)) === decBatch.crc16);
    const badBatch = new Uint8Array(batch);
    badBatch[7] ^= 0x04;
    assert.throws(() => decodeMultiInstanceWirePacket(badBatch), /CRC16_MISMATCH/);

    // Direct quantize/dequantize sanity
    const q16 = dequantizeChannelsFromGloat16(quantizeChannelsToGloat16(ch));
    const q8 = dequantizeChannelsFromGloat8(quantizeChannelsToGloat8(ch));
    assert.equal(q16.length, 40);
    assert.equal(q8.length, 40);
  });

  it('G3: Theorem 1.1 NaR guard, Theorem 1.2 C^1 beta_invert collar seam, Proposition 1.3 UProb8', () => {
    const recZero = projectiveReciprocalGloat(0);
    assert.equal(recZero.codeword, GLOAT16_NAR);
    assert.equal(recZero.isNaR, true);
    assert.ok(Number.isFinite(recZero.value));

    const recNaN = projectiveReciprocalGloat(NaN);
    assert.equal(recNaN.codeword, 0);
    assert.equal(recNaN.isNaR, false);
    assert.equal(recNaN.value, 0);

    const recTwo = projectiveReciprocalGloat(2.0);
    assert.equal(recTwo.isNaR, false);
    assert.ok(Math.abs(recTwo.value - 0.5) < 1e-2);

    // Theorem 1.2 collar seam continuity: value = 1.0, slope = INV_PHI2, horizon = PHI
    const seamCheck = verifyCollarSeamC1(1e-6);
    assert.equal(seamCheck.ok, true, `Collar C^1 check failed: ${JSON.stringify(seamCheck)}`);
    assert.ok(Math.abs(seamCheck.valueAtSeam - 1.0) < 1e-12);
    assert.ok(Math.abs(seamCheck.leftSlope - INV_PHI2) < 1e-4);
    assert.ok(Math.abs(seamCheck.rightSlope - INV_PHI2) < 1e-4);
    assert.ok(evalCollarBandValue(1e6) < PHI && evalCollarBandValue(1e6) > PHI - 0.01);
    const prof = evalCollarSeamProfile(2.5, 1.0);
    assert.equal(prof.isCollar, true);

    // Proposition 1.3 UProb8 transmittance monotonicity & exact round-trip
    assert.equal(encodeUProb8Transmittance(0.0), 0);
    assert.equal(encodeUProb8Transmittance(1.0), 255);
    let prev = -1;
    for (let u = 0; u < 256; u++) {
      const t = decodeUProb8Transmittance(u);
      assert.ok(t >= prev && t >= 0 && t <= 1);
      assert.equal(encodeUProb8Transmittance(t), u);
      prev = t;
    }
    assert.equal(GLOAT8_NAR, 0x80);
    assert.ok(Math.abs(PHI - 1.0 - INV_PHI) < 1e-12);
  });

  it('G4: 8-Aspect partition, 1597/2584 subduction cap, Ferrari quartic torus, and 3-step Halley', () => {
    const q = pullbackStereographicS3(0.45, -0.32, 0.78);
    const asp = evalAspectPartitionOfUnity(q);
    let sumW = 0;
    for (let i = 0; i < 8; i++) {
      assert.ok(asp.weights[i] > 0);
      sumW += asp.weights[i];
    }
    assert.ok(Math.abs(sumW - 1.0) < 1e-12);

    // Adversarial waveform amplitudes strictly bounded below 1597/2584 budget
    const advCh = createPresetChannels('roots_and_shoots', {
      ASPECT_0: 500,
      PISANO_0: -400,
      CASSINI_0: 300,
      BRAID_TWIST: 250
    });
    const wf = evalWaveforms34(0.7, -1.1, asp.weights, advCh, 0, 4);
    assert.ok(Number.isFinite(wf.delta) && Math.abs(wf.delta) < HUYGENS_STEINER_BUDGET);

    // Ferrari quartic torus intersection accuracy
    const R = 1.2;
    const r = 0.55;
    const ro = [0.0, 0.15, 3.5];
    const rd = [0.0, -0.04, -1.0];
    const hit = intersectBoundingQuarticTorus(ro, rd, R, r);
    assert.equal(hit.hit, true);
    assert.ok(hit.roots.length >= 2);
    const dLen = Math.hypot(rd[0], rd[1], rd[2]);
    for (const t of hit.roots) {
      const px = ro[0] + (t * rd[0]) / dLen;
      const py = ro[1] + (t * rd[1]) / dLen;
      const pz = ro[2] + (t * rd[2]) / dLen;
      const lhs = Math.pow(px * px + py * py + pz * pz + R * R - r * r, 2);
      const rhs = 4 * R * R * (px * px + pz * pz);
      assert.ok(Math.abs(lhs - rhs) < 1e-6, `Quartic residual ${Math.abs(lhs - rhs)}`);
    }

    // 3-step Halley root polish & CPU engine ray hit across all 5 canonical presets
    for (const preset of PRESET_NAMES) {
      assert.equal(normalizePresetName(preset), preset);
      const bank = new HarmonicParameterBank(preset);
      const engine = new ManifoldTorusGeneralEngine(bank);
      const trace = engine.traceRay([0.0, 0.35, 3.5], [0.0, -0.1, -1.0]);
      assert.equal(trace.hit, true, `CPU trace missed preset ${preset}`);
      assert.ok(Math.abs(trace.value) < 1e-4, `Halley residual too large for ${preset}: ${trace.value}`);
      assert.ok(trace.steps <= 3);

      // Direct solveRayHalley3Step sanity
      const dir = [0.0, -0.1 / Math.hypot(0.1, 1.0), -1.0 / Math.hypot(0.1, 1.0)];
      const direct = solveRayHalley3Step([0, 0.35, 3.5], dir, trace.t + 0.015, bank.channels, -1, trace.t - 0.1, trace.t + 0.1);
      assert.ok(Math.abs(direct.value) < 1e-4);
    }
  });

  it('G5: Analytical pullback Jacobian normal matches central finite differences to < 1e-4 across all presets', () => {
    const h = 1e-6;
    for (const preset of PRESET_NAMES) {
      const ch = createPresetChannels(preset);
      let checked = 0;
      for (let i = 1; i <= 25 && checked < 8; i++) {
        const x = (halton(i, 2) - 0.5) * 2.6;
        const y = (halton(i, 3) - 0.5) * 1.8;
        const z = (halton(i, 5) - 0.5) * 2.6;

        // Check both single-shell F_0 and composite negative-space field
        const anaShell = evalAnalyticalJacobianNormal(x, y, z, ch, 0);
        if (anaShell.gradNorm > 0.05) {
          const fx = (evalShellFieldFk(x + h, y, z, ch, 0).value - evalShellFieldFk(x - h, y, z, ch, 0).value) / (2 * h);
          const fy = (evalShellFieldFk(x, y + h, z, ch, 0).value - evalShellFieldFk(x, y - h, z, ch, 0).value) / (2 * h);
          const fz = (evalShellFieldFk(x, y, z + h, ch, 0).value - evalShellFieldFk(x, y, z - h, ch, 0).value) / (2 * h);
          const fnLen = Math.hypot(fx, fy, fz);
          const fdN = [fx / fnLen, fy / fnLen, fz / fnLen];
          const err = Math.hypot(
            anaShell.normal[0] - fdN[0],
            anaShell.normal[1] - fdN[1],
            anaShell.normal[2] - fdN[2]
          );
          assert.ok(err < 1e-4, `Preset ${preset} shell Jacobian error ${err} >= 1e-4`);
        }

        const anaNeg = evalAnalyticalJacobianNormal(x, y, z, ch);
        if (anaNeg.gradNorm > 0.05) {
          const fx = (evalNegativeSpaceField(x + h, y, z, ch).value - evalNegativeSpaceField(x - h, y, z, ch).value) / (2 * h);
          const fy = (evalNegativeSpaceField(x, y + h, z, ch).value - evalNegativeSpaceField(x, y - h, z, ch).value) / (2 * h);
          const fz = (evalNegativeSpaceField(x, y, z + h, ch).value - evalNegativeSpaceField(x, y, z - h, ch).value) / (2 * h);
          const fnLen = Math.hypot(fx, fy, fz);
          const fdN = [fx / fnLen, fy / fnLen, fz / fnLen];
          const err = Math.hypot(
            anaNeg.normal[0] - fdN[0],
            anaNeg.normal[1] - fdN[1],
            anaNeg.normal[2] - fdN[2]
          );
          assert.ok(err < 1e-4, `Preset ${preset} neg-field Jacobian error ${err} >= 1e-4`);
          checked++;
        }
      }
      assert.ok(checked >= 5, `Insufficient non-degenerate sample points for ${preset}`);
    }
  });

  it('G6: WGSL hygiene, 80B/32B buffer alignment, Dawn WebGPU compilation, PNG/APNG, and Studio CLI', async () => {
    const wgslText = fs.readFileSync(WGSL_PATH, 'utf8');
    const wgslNoComments = wgslText.replace(/\/\/.*$/gm, '');
    const forbidden = /\b(mod|target|sample|filter|smooth|linear|active|final)\b/;
    const match = wgslNoComments.match(forbidden);
    assert.equal(match, null, `Forbidden WGSL reserved token found: ${match?.[0]}`);

    const renderer = await getSharedRenderer();
    const uBuf = renderer.packSceneUniforms({ width: 128, height: 128, instanceCount: 1, diaphanousMode: 1 });
    assert.equal(uBuf.byteLength, 80, 'SceneUniforms must be exactly 80 bytes');
    const tBuf = renderer.packInstanceTransforms([{ pos: [0, 0, 0], scale: 1.0 }]);
    assert.equal(tBuf.byteLength, 32, 'InstanceTransform must be exactly 32 bytes');

    const opaque = await renderer.renderFrame({
      width: 128,
      height: 128,
      preset: 'clifford_seed',
      diaphanousMode: 0,
      readback: true
    });
    const diaphanous = await renderer.renderFrame({
      width: 128,
      height: 128,
      preset: 'villarceau_shell',
      diaphanousMode: 1,
      readback: true
    });
    assert.equal(opaque.rgba.length, 128 * 128 * 4);
    assert.equal(diaphanous.rgba.length, 128 * 128 * 4);

    // Verify rendered frames have rich pixel variance (not blank/black)
    const uniqueColors = new Set();
    for (let i = 0; i < diaphanous.rgba.length; i += 16) {
      uniqueColors.add((diaphanous.rgba[i] << 16) | (diaphanous.rgba[i + 1] << 8) | diaphanous.rgba[i + 2]);
    }
    assert.ok(uniqueColors.size > 32, `Expected rich shaded output, got only ${uniqueColors.size} distinct colors`);

    // Verify PNG, APNG, and wire comparison plate encoding
    const pngBuf = encodePngRgba(opaque.rgba, 128, 128);
    assert.equal(pngBuf[0], 0x89);
    assert.equal(pngBuf.subarray(1, 4).toString('ascii'), 'PNG');

    const apngBuf = encodeApngRgbaFrames([opaque.rgba, diaphanous.rgba], 128, 128, 1, 24);
    assert.ok(apngBuf.includes(Buffer.from('acTL', 'ascii')));
    assert.ok(apngBuf.includes(Buffer.from('fcTL', 'ascii')));
    assert.ok(apngBuf.includes(Buffer.from('fdAT', 'ascii')));

    const plate = composeWireComparisonPlate([opaque.rgba, diaphanous.rgba], 128, 128);
    assert.equal(plate.width, 128 * 2 + 2);
    assert.equal(plate.height, 128);

    // CLI args & end-to-end headless Studio CLI invocation into temp directory
    const parsed = parseStudioCliArgs(['--preset', 'roots', '--width', '96', '--height', '96', '--diaphanous']);
    assert.equal(parsed.preset, 'roots_and_shoots');
    assert.equal(parsed.diaphanousMode, 1);

    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'numerak_torus_cli_test_'));
    try {
      const outPng = path.join(tmpDir, 'seed.png');
      const summary = await runStudioCli([
        '--preset', 'clifford_seed',
        '--width', '96',
        '--height', '96',
        '--out', outPng
      ]);
      assert.equal(summary.ok, true);
      assert.ok(fs.existsSync(outPng));
      assert.ok(fs.statSync(outPng).size > 200);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('G7: Multi-instance headless Dawn WebGPU diaphanous throughput >= 60 FPS', async () => {
    const renderer = await getSharedRenderer();
    const multiInstances = PRESET_NAMES.map((preset, idx) => {
      const angle = (idx / PRESET_NAMES.length) * Math.PI * 2;
      const wire = encodeManifoldWireFrame(createPresetChannels(preset), WIRE_MODES.FIBONACCI_GLOAT16_DELTA);
      const dec = decodeManifoldWireFrame(wire);
      return {
        pos: [Math.cos(angle) * 1.45, (idx - 2) * 0.25, Math.sin(angle) * 1.45],
        scale: 0.42,
        channels: dec.channels
      };
    });
    const sweepCamera = {
      pos: [0.0, 1.1, 4.6],
      target: [0.0, 0.0, 0.0],
      up: [0.0, 1.0, 0.0],
      fovDeg: 46,
      seamZ: PHI
    };

    // Warmup GPU pipeline & buffers
    for (let w = 0; w < 3; w++) {
      await renderer.renderFrame({
        width: 128,
        height: 128,
        camera: sweepCamera,
        instances: multiInstances,
        diaphanousMode: 1,
        timeSec: w * 0.05,
        readback: true
      });
    }

    const burstFrames = 24;
    const tStart = performance.now();
    for (let f = 0; f < burstFrames; f++) {
      const res = await renderer.renderFrame({
        width: 128,
        height: 128,
        camera: sweepCamera,
        instances: multiInstances,
        diaphanousMode: 1,
        timeSec: 1.0 + f * 0.02,
        readback: true
      });
      assert.equal(res.rgba.length, 128 * 128 * 4);
    }
    const elapsedSec = Math.max(1e-6, (performance.now() - tStart) / 1000);
    const measuredFps = burstFrames / elapsedSec;
    assert.ok(
      measuredFps >= 60,
      `Multi-instance Dawn Metal WebGPU FPS sweep achieved ${measuredFps.toFixed(1)} FPS (< 60)`
    );
  });
});
