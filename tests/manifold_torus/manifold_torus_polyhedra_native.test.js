import { describe, it, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { performance } from 'node:perf_hooks';

import {
  WIRE_MODES,
  PHI,
  encodeManifoldWireFrame,
  decodeManifoldWireFrame
} from '../../codec/ManifoldTorusGloatWireCodec.js';

import {
  CHANNEL_LAYOUT,
  GOLDEN_CLIFFORD_A,
  GOLDEN_CLIFFORD_B,
  POLYHEDRAL_MODES,
  POLYHEDRAL_PRESET_NAMES,
  ALL_PRESET_NAMES,
  normalizePresetName,
  getPolyhedralModeInfo,
  evalShellFieldFk,
  evalNegativeSpaceField,
  evalAnalyticalJacobianNormal,
  createPresetChannels,
  createPolyhedralManifoldChannels,
  ManifoldTorusGeneralEngine
} from '../../engine/manifold_torus/ManifoldTorusGeneralEngine.js';

import {
  ManifoldTorusWebGPURenderer,
  encodePngRgba,
  composeGridPlate,
  composeWireComparisonPlate
} from '../../engine/manifold_torus/ManifoldTorusStudioCli.js';

const OUTPUT_DIR = new URL('./output_engine_cli/', import.meta.url);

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

function norm3(v) {
  const l = Math.hypot(v[0], v[1], v[2]) || 1.0;
  return [v[0] / l, v[1] / l, v[2] / l];
}

function checkJacobianFiniteDiff(channels, label, shellIdx = -1, minSamples = 6) {
  const h = 1e-6;
  let checked = 0;
  let maxErr = 0;
  for (let i = 1; i <= 40 && checked < 10; i++) {
    const x = (halton(i, 2) - 0.5) * 2.4;
    const y = (halton(i, 3) - 0.5) * 2.0;
    const z = (halton(i, 5) - 0.5) * 2.4;
    const evalFn = shellIdx >= 0
      ? (px, py, pz) => evalShellFieldFk(px, py, pz, channels, shellIdx)
      : (px, py, pz) => evalNegativeSpaceField(px, py, pz, channels);

    const ana = evalAnalyticalJacobianNormal(x, y, z, channels, shellIdx);
    if (ana.gradNorm <= 0.05) continue;

    const fx = (evalFn(x + h, y, z).value - evalFn(x - h, y, z).value) / (2 * h);
    const fy = (evalFn(x, y + h, z).value - evalFn(x, y - h, z).value) / (2 * h);
    const fz = (evalFn(x, y, z + h).value - evalFn(x, y, z - h).value) / (2 * h);
    const fnLen = Math.hypot(fx, fy, fz);
    if (fnLen <= 0.05) continue;

    const err = Math.hypot(
      ana.normal[0] - fx / fnLen,
      ana.normal[1] - fy / fnLen,
      ana.normal[2] - fz / fnLen
    );
    if (err > maxErr) maxErr = err;
    assert.ok(err < 1e-4, `${label}: Jacobian mismatch ${err.toExponential(3)} at (${x.toFixed(2)},${y.toFixed(2)},${z.toFixed(2)})`);
    checked++;
  }
  assert.ok(checked >= minSamples, `${label}: insufficient valid sample points (${checked})`);
  return maxErr;
}

describe('Native Manifold-Torus S^3 3D Polygons & Polyhedra Suite (Gates N1..N6)', () => {
  let renderer = null;

  async function getRenderer() {
    if (!renderer) {
      renderer = new ManifoldTorusWebGPURenderer();
      await renderer.init();
    }
    return renderer;
  }

  after(async () => {
    if (renderer) {
      await renderer.dispose();
      renderer = null;
    }
  });

  it('N1: Exact zero-curvature flat polygonal faces & theoretical face normals on S^3', () => {
    assert.equal(POLYHEDRAL_PRESET_NAMES.length, 12);
    assert.equal(ALL_PRESET_NAMES.length, 17);

    // 1. Cube: verify +X, +Y, +Z faces lie at exact inradius d = 0.78 with constant unit normals
    const cubeCh = createPresetChannels('poly_cube');
    const cubeD = cubeCh[CHANNEL_LAYOUT.CLIFFORD_B];
    const cubeFaceSamples = [
      { p: [cubeD, 0.0, 0.0], expectedN: [1, 0, 0] },
      { p: [cubeD, 0.25, -0.22], expectedN: [1, 0, 0] },
      { p: [-0.20, cubeD, 0.18], expectedN: [0, 1, 0] },
      { p: [0.15, -0.18, cubeD], expectedN: [0, 0, 1] }
    ];
    for (const s of cubeFaceSamples) {
      const f = evalShellFieldFk(s.p[0], s.p[1], s.p[2], cubeCh, 0);
      assert.ok(Math.abs(f.value) < 1e-3, `Cube flat face residual ${f.value} at ${s.p}`);
      const n = norm3(f.grad);
      const nErr = Math.hypot(n[0] - s.expectedN[0], n[1] - s.expectedN[1], n[2] - s.expectedN[2]);
      assert.ok(nErr < 1e-4, `Cube face normal error ${nErr} at ${s.p}`);
    }

    // 2. Golden Dodecahedron: verify face normal (0, CLIFFORD_B_PHI, CLIFFORD_A_PHI) is exact & flat
    const dodecCh = createPresetChannels('poly_golden_dodecahedron');
    const dodecD = dodecCh[CHANNEL_LAYOUT.CLIFFORD_B];
    const nDodec = [0.0, GOLDEN_CLIFFORD_B, GOLDEN_CLIFFORD_A];
    const tDodec1 = [1.0, 0.0, 0.0];
    for (const u of [-0.15, 0.0, 0.15]) {
      const px = dodecD * nDodec[0] + u * tDodec1[0];
      const py = dodecD * nDodec[1] + u * tDodec1[1];
      const pz = dodecD * nDodec[2] + u * tDodec1[2];
      const f = evalShellFieldFk(px, py, pz, dodecCh, 0);
      assert.ok(Math.abs(f.value) < 1e-3, `Golden dodecahedron face residual ${f.value}`);
      const n = norm3(f.grad);
      const nErr = Math.hypot(n[0] - nDodec[0], n[1] - nDodec[1], n[2] - nDodec[2]);
      assert.ok(nErr < 1e-4, `Golden dodecahedron normal drift ${nErr}`);
    }

    // 3. Kelvin Truncated Octahedron: verify square face at d and hexagonal face at (sqrt(3)/2)*d
    const kelvinCh = createPresetChannels('poly_kelvin_cell');
    const kelvinD = kelvinCh[CHANNEL_LAYOUT.CLIFFORD_B];
    const fSq = evalShellFieldFk(kelvinD, 0.0, 0.0, kelvinCh, 0);
    assert.ok(Math.abs(fSq.value) < 1e-3, `Kelvin square face residual ${fSq.value}`);
    const hexD = kelvinD * Math.sqrt(3.0) * 0.5;
    const invS3 = 1.0 / Math.sqrt(3.0);
    const fHex = evalShellFieldFk(hexD * invS3, hexD * invS3, hexD * invS3, kelvinCh, 0);
    assert.ok(Math.abs(fHex.value) < 1e-3, `Kelvin hex face residual ${fHex.value}`);
    const nHex = norm3(fHex.grad);
    assert.ok(Math.hypot(nHex[0] - invS3, nHex[1] - invS3, nHex[2] - invS3) < 1e-4);

    // 4. Regular Hexagonal Prism: verify 6 side faces at exact inradius d and flat top/bottom caps
    const hexCh = createPresetChannels('poly_hex_prism');
    const hexR = hexCh[CHANNEL_LAYOUT.CLIFFORD_B];
    const hexH = hexR * hexCh[CHANNEL_LAYOUT.CUSP_SHAVER_AMP];
    for (let j = 0; j < 6; j++) {
      const ang = (j * 2 * Math.PI) / 6;
      const nx = Math.cos(ang);
      const nz = Math.sin(ang);
      const fSide = evalShellFieldFk(hexR * nx, 0.12, hexR * nz, hexCh, 0);
      assert.ok(Math.abs(fSide.value) < 1e-3, `Hex prism side ${j} residual ${fSide.value}`);
      const n = norm3(fSide.grad);
      assert.ok(Math.hypot(n[0] - nx, n[1], n[2] - nz) < 1e-4);
    }
    const fCap = evalShellFieldFk(0.1, hexH, -0.1, hexCh, 0);
    assert.ok(Math.abs(fCap.value) < 1e-3, `Hex prism cap residual ${fCap.value}`);
    const nCap = norm3(fCap.grad);
    assert.ok(Math.hypot(nCap[0], nCap[1] - 1.0, nCap[2]) < 1e-4);
  });

  it('N2: Genuine concavity for Stella Octangula, Small Stellated Dodecahedron, Star Pentagram Prism & open Polygonal Torus', () => {
    // 1. Stella Octangula: 8 tips at 3*d along (+-1,+-1,+-1)/sqrt(3), concave valleys along axes at d*1.6
    const stellaCh = createPresetChannels('poly_stella_octangula');
    const dS = stellaCh[CHANNEL_LAYOUT.CLIFFORD_B]; // 0.48 -> tips at 1.44
    const invS3 = 1.0 / Math.sqrt(3.0);
    for (const sx of [-1, 1]) {
      for (const sy of [-1, 1]) {
        for (const sz of [-1, 1]) {
          // Point along star tip at r = 2.2 * dS must be strictly INSIDE
          const fTip = evalShellFieldFk(2.2 * dS * sx * invS3, 2.2 * dS * sy * invS3, 2.2 * dS * sz * invS3, stellaCh, 0);
          assert.ok(fTip.value < -0.05, `Stella Octangula tip (${sx},${sy},${sz}) should be inside, got ${fTip.value}`);
        }
      }
    }
    // Concave valley between (+1,+1,+1) and (+1,+1,-1) star spikes along face diagonal (1,1,0)/sqrt(2)
    // crosses the octahedron edge at r = sqrt(3/2)*dS (~1.225*dS), so r = 1.6*dS must be strictly OUTSIDE!
    const invS2 = Math.SQRT1_2;
    const fValley = evalShellFieldFk(1.6 * dS * invS2, 1.6 * dS * invS2, 0.0, stellaCh, 0);
    assert.ok(fValley.value > 0.05, `Stella Octangula concave valley should be outside, got ${fValley.value}`);

    // 2. Small Stellated Dodecahedron: all 12 golden star spikes extend to sqrt(5)*d (~2.236*d)
    const ssdCh = createPresetChannels('poly_stellated_dodecahedron');
    const dD = ssdCh[CHANNEL_LAYOUT.CLIFFORD_B]; // 0.56 -> tips at 1.252
    const dodecAxes = [
      [0, GOLDEN_CLIFFORD_B, GOLDEN_CLIFFORD_A],
      [0, -GOLDEN_CLIFFORD_B, GOLDEN_CLIFFORD_A],
      [GOLDEN_CLIFFORD_B, GOLDEN_CLIFFORD_A, 0],
      [-GOLDEN_CLIFFORD_B, GOLDEN_CLIFFORD_A, 0],
      [GOLDEN_CLIFFORD_A, 0, GOLDEN_CLIFFORD_B],
      [GOLDEN_CLIFFORD_A, 0, -GOLDEN_CLIFFORD_B]
    ];
    for (const ax of dodecAxes) {
      for (const sign of [-1, 1]) {
        const rProbe = 1.85 * dD;
        const fSpike = evalShellFieldFk(sign * rProbe * ax[0], sign * rProbe * ax[1], sign * rProbe * ax[2], ssdCh, 0);
        assert.ok(fSpike.value < -0.02, `Stellated dodecahedron spike must be inside at 1.85*d, got ${fSpike.value}`);
      }
    }
    // Concave notch between spikes along (1,1,1)/sqrt(3) at r = 1.65*dD must be strictly outside
    const fSsdNotch = evalShellFieldFk(1.65 * dD * invS3, 1.65 * dD * invS3, 1.65 * dD * invS3, ssdCh, 0);
    assert.ok(fSsdNotch.value > 0.05, `Stellated dodecahedron notch should be outside, got ${fSsdNotch.value}`);

    // 3. Star Pentagram Prism: 5 sharp tips inside, 5 concave notches outside
    const starCh = createPresetChannels('poly_star_pentagram_prism');
    const dStar = starCh[CHANNEL_LAYOUT.CLIFFORD_B];
    for (let j = 0; j < 5; j++) {
      const tipAng = (j * 2 * Math.PI) / 5;
      const valAng = tipAng + Math.PI / 5;
      const fTip = evalShellFieldFk(1.12 * dStar * Math.cos(tipAng), 0.0, 1.12 * dStar * Math.sin(tipAng), starCh, 0);
      const fNotch = evalShellFieldFk(0.75 * dStar * Math.cos(valAng), 0.0, 0.75 * dStar * Math.sin(valAng), starCh, 0);
      assert.ok(fTip.value < -0.02, `Star tip ${j} must be inside, got ${fTip.value}`);
      assert.ok(fNotch.value > 0.02, `Star notch ${j} must be outside (concave), got ${fNotch.value}`);
    }

    // 4. Faceted Hexagonal Polygonal Torus: open central hole + solid faceted ring + flat walls
    const torCh = createPresetChannels('poly_hex_torus');
    const rMaj = torCh[CHANNEL_LAYOUT.COLLAR_SEAM_RADIUS]; // 0.84
    const rMin = torCh[CHANNEL_LAYOUT.CLIFFORD_B]; // 0.30
    const fHole = evalShellFieldFk(0.0, 0.0, 0.0, torCh, 0);
    assert.ok(fHole.value > 0.25, `Polygonal torus center must be an open hole, got ${fHole.value}`);
    const fSpine = evalShellFieldFk(rMaj, 0.0, 0.0, torCh, 0);
    assert.ok(fSpine.value < -0.20, `Polygonal torus spine must be strictly inside, got ${fSpine.value}`);
    const fTopWall = evalShellFieldFk(rMaj, rMin, 0.0, torCh, 0);
    assert.ok(Math.abs(fTopWall.value) < 2e-3, `Polygonal torus flat top wall residual ${fTopWall.value}`);
  });

  it('N3: Exact analytical pullback Jacobian (< 1e-4) across ALL 12 polyhedra, H4 rotation, torus morph, twist & multi-shell', () => {
    for (const preset of POLYHEDRAL_PRESET_NAMES) {
      const ch = createPresetChannels(preset);
      assert.equal(normalizePresetName(preset), preset);
      assert.equal(getPolyhedralModeInfo(ch).isPolyhedral, true);
      checkJacobianFiniteDiff(ch, preset, 0);
    }

    // Hurwitz H4 4D conformal rotation on Golden Dodecahedron
    const h4Dodec = createPresetChannels('poly_golden_dodecahedron', { ALPHA4: 0.28, GAMMA4: -0.22 });
    checkJacobianFiniteDiff(h4Dodec, 'H4_rotated_dodecahedron', 0);

    // 50% Continuous Clifford Torus <-> Golden Icosahedron homotopy morph
    const morphIco = createPresetChannels('poly_golden_icosahedron', { PINCH_AMP: 0.5, ALPHA4: 0.16 });
    checkJacobianFiniteDiff(morphIco, 'morph_torus_icosahedron', 0);

    // Helically twisted 5-gon crystal prism
    const twistedPrism = createPolyhedralManifoldChannels({
      mode: POLYHEDRAL_MODES.NGON_PRISM,
      sides: 5,
      twist: 0.85,
      aspectHeight: 1.0,
      radius: 0.72,
      sharpness: 44
    });
    checkJacobianFiniteDiff(twistedPrism, 'twisted_pentagonal_prism', 0);

    // Mobius-twisted triangular-section pentagonal polygonal torus
    const mobiusTorus = createPolyhedralManifoldChannels({
      mode: POLYHEDRAL_MODES.POLYGONAL_TORUS,
      sides: 5,
      tubeSides: 3,
      twist: 1.0,
      majorRadius: 0.84,
      radius: 0.28,
      sharpness: 40
    });
    checkJacobianFiniteDiff(mobiusTorus, 'mobius_polygonal_torus', 0);

    // Multi-shell inter-manifold negative-space crystal shell (hollow Golden Dodecahedron)
    const hollowDodec = createPresetChannels('poly_golden_dodecahedron', {
      SHELL_COUNT: 3.0,
      SHELL_SPACING: 0.14,
      SMOOTH_K: 0.03
    });
    checkJacobianFiniteDiff(hollowDodec, 'hollow_3shell_dodecahedron', -1);

    // Harmonic-modulated Golden Dodecahedron (8-Aspect + Pisano + Cassini active simultaneously!)
    const harmonicDodec = createPresetChannels('poly_golden_dodecahedron', {
      ASPECT_2: 0.16,
      PISANO_0: 0.05,
      CASSINI_0: 0.03,
      ALPHA4: 0.12
    });
    checkJacobianFiniteDiff(harmonicDodec, 'harmonic_modulated_dodecahedron', 0);
  });

  it('N4: Pure-Gloat 84B wire round-trip & 3-step Halley CPU raytrace convergence across all 12 polyhedral presets', () => {
    for (const preset of POLYHEDRAL_PRESET_NAMES) {
      const ch = createPresetChannels(preset);
      const expectedMode = getPolyhedralModeInfo(ch).polyMode;

      const wire16 = encodeManifoldWireFrame(ch, WIRE_MODES.RAW_GLOAT16);
      const fib16 = encodeManifoldWireFrame(ch, WIRE_MODES.FIBONACCI_GLOAT16_DELTA);
      assert.equal(wire16.length, 84, `${preset}: RAW_GLOAT16 must be 84B`);
      assert.ok(fib16.length < 84, `${preset}: Fibonacci delta should compress below 84B, got ${fib16.length}B`);

      const dec = decodeManifoldWireFrame(fib16);
      const decInfo = getPolyhedralModeInfo(dec.channels);
      assert.equal(decInfo.isPolyhedral, true, `${preset}: lost polyhedral flag after wire round-trip`);
      assert.equal(decInfo.polyMode, expectedMode, `${preset}: polyMode drifted across wire codec`);

      const engine = new ManifoldTorusGeneralEngine(dec.channels);
      // Aim from 3/4 camera slightly off-center (so even hollow polygonal torus ring is hit cleanly!)
      const ro = [1.85, 1.15, 2.45];
      const aim = preset === 'poly_hex_torus' ? [0.84, 0.0, 0.0] : [0.0, 0.0, 0.0];
      const rd = [aim[0] - ro[0], aim[1] - ro[1], aim[2] - ro[2]];
      const hit = engine.traceRay(ro, rd);
      assert.equal(hit.hit, true, `CPU traceRay missed ${preset}`);
      assert.ok(Math.abs(hit.value) < 1e-4, `${preset}: Halley residual ${hit.value} >= 1e-4`);
      assert.ok(hit.steps <= 3, `${preset}: Halley took ${hit.steps} > 3 steps`);
    }
  });

  it('N5: Dawn Metal WebGPU rendering across all 12 native polyhedra, distinct silhouettes & >= 60 FPS burst', async () => {
    const gpuRenderer = await getRenderer();
    const cam34 = {
      pos: [2.15, 1.48, 2.75],
      target: [0.0, 0.0, 0.0],
      up: [0.0, 1.0, 0.0],
      fovDeg: 42,
      seamZ: PHI
    };

    const renderedPanels = [];
    for (const preset of POLYHEDRAL_PRESET_NAMES) {
      const res = await gpuRenderer.renderFrame({
        width: 128,
        height: 128,
        camera: cam34,
        instances: [{ pos: [0, 0, 0], scale: 1.0, channels: createPresetChannels(preset) }],
        diaphanousMode: 0,
        readback: true
      });
      assert.equal(res.rgba.length, 128 * 128 * 4);
      const uniqueCols = new Set();
      for (let i = 0; i < res.rgba.length; i += 16) {
        uniqueCols.add((res.rgba[i] << 16) | (res.rgba[i + 1] << 8) | res.rgba[i + 2]);
      }
      assert.ok(uniqueCols.size > 48, `${preset}: expected richly shaded facets, got only ${uniqueCols.size} distinct RGB colors`);
      renderedPanels.push({ preset, rgba: res.rgba });
    }

    // Verify all 12 polyhedra produce genuinely distinct rendered silhouettes/images
    for (let i = 0; i < renderedPanels.length; i++) {
      for (let j = i + 1; j < renderedPanels.length; j++) {
        let diffPixels = 0;
        const a = renderedPanels[i].rgba;
        const b = renderedPanels[j].rgba;
        for (let k = 0; k < a.length; k += 16) {
          if (Math.abs(a[k] - b[k]) + Math.abs(a[k + 1] - b[k + 1]) + Math.abs(a[k + 2] - b[k + 2]) > 18) {
            diffPixels++;
          }
        }
        assert.ok(
          diffPixels > 120,
          `Presets ${renderedPanels[i].preset} vs ${renderedPanels[j].preset} look too similar (${diffPixels} diff samples)`
        );
      }
    }

    // Multi-instance polyhedral Dawn Metal WebGPU throughput >= 60 FPS
    const polySquad = [
      'poly_golden_dodecahedron',
      'poly_kelvin_cell',
      'poly_stella_octangula',
      'poly_star_pentagram_prism',
      'poly_hex_torus'
    ].map((preset, idx) => {
      const ang = (idx / 5) * Math.PI * 2;
      return {
        pos: [Math.cos(ang) * 1.45, (idx - 2) * 0.22, Math.sin(ang) * 1.45],
        scale: 0.44,
        channels: createPresetChannels(preset)
      };
    });
    const sweepCam = { pos: [0.0, 1.3, 4.7], target: [0, 0, 0], up: [0, 1, 0], fovDeg: 45, seamZ: PHI };
    for (let w = 0; w < 2; w++) {
      await gpuRenderer.renderFrame({ width: 128, height: 128, camera: sweepCam, instances: polySquad, diaphanousMode: 0, readback: true });
    }
    const burst = 18;
    const t0 = performance.now();
    for (let f = 0; f < burst; f++) {
      await gpuRenderer.renderFrame({ width: 128, height: 128, camera: sweepCam, instances: polySquad, diaphanousMode: 0, readback: true });
    }
    const fps = burst / Math.max(1e-6, (performance.now() - t0) / 1000);
    assert.ok(fps >= 60, `Multi-instance polyhedral Dawn WebGPU achieved ${fps.toFixed(1)} FPS (< 60)`);
  });

  it('N6: Render 4x3 Native Polyhedra Showcase PNG & Diaphanous/Morph/H4 Strip PNG on Dawn Metal WebGPU', async () => {
    const gpuRenderer = await getRenderer();
    const outDirPath = OUTPUT_DIR.pathname;
    fs.mkdirSync(outDirPath, { recursive: true });

    const panelW = 256;
    const panelH = 256;
    const cam34 = {
      pos: [2.15, 1.52, 2.75],
      target: [0.0, 0.0, 0.0],
      up: [0.0, 1.0, 0.0],
      fovDeg: 40,
      seamZ: PHI
    };

    const gridPanels = [];
    for (const preset of POLYHEDRAL_PRESET_NAMES) {
      const frame = await gpuRenderer.renderFrame({
        width: panelW,
        height: panelH,
        camera: cam34,
        instances: [{ pos: [0, 0, 0], scale: 1.0, channels: createPresetChannels(preset) }],
        diaphanousMode: 0,
        readback: true
      });
      gridPanels.push(frame.rgba);
    }

    const gridPlate = composeGridPlate(gridPanels, panelW, panelH, 4, 4);
    const gridPng = encodePngRgba(gridPlate.rgba, gridPlate.width, gridPlate.height);
    const gridPath = path.join(outDirPath, 'native_s3_polyhedra_4x3_showcase.png');
    fs.writeFileSync(gridPath, gridPng);
    assert.ok(fs.existsSync(gridPath) && gridPng.length > 10000);

    // Strip 2: (1) Clifford Torus -> (2) 50% Morph -> (3) Diaphanous 3-shell Golden Dodecahedron
    //          -> (4) Mobius-twisted pentagonal polygonal torus (diaphanous + subtle H4 tilt)
    const stripConfigs = [
      { ch: createPresetChannels('poly_golden_dodecahedron', { PINCH_AMP: 0.001, COLLAR_SEAM_RADIUS: 0.95, CLIFFORD_B: 0.56 }), diaph: 0 },
      { ch: createPresetChannels('poly_golden_dodecahedron', { PINCH_AMP: 0.52, COLLAR_SEAM_RADIUS: 0.95, CLIFFORD_B: 0.72 }), diaph: 0 },
      { ch: createPresetChannels('poly_golden_dodecahedron', { SHELL_COUNT: 3.0, SHELL_SPACING: 0.14, CLIFFORD_B: 0.76 }), diaph: 1 },
      {
        ch: createPolyhedralManifoldChannels({
          mode: POLYHEDRAL_MODES.POLYGONAL_TORUS,
          sides: 5,
          tubeSides: 4,
          twist: 1.0,
          majorRadius: 0.72,
          radius: 0.24,
          sharpness: 46,
          shellCount: 3,
          shellSpacing: 0.09,
          alpha4: 0.10,
          gamma4: -0.08,
          albedo: [0.36, 0.88, 0.96]
        }),
        diaph: 1
      }
    ];
    const stripPanels = [];
    for (const cfg of stripConfigs) {
      const frame = await gpuRenderer.renderFrame({
        width: panelW,
        height: panelH,
        camera: cam34,
        instances: [{ pos: [0, 0, 0], scale: 1.0, channels: cfg.ch }],
        diaphanousMode: cfg.diaph,
        readback: true
      });
      stripPanels.push(frame.rgba);
    }
    const stripPlate = composeWireComparisonPlate(stripPanels, panelW, panelH, 4);
    const stripPng = encodePngRgba(stripPlate.rgba, stripPlate.width, stripPlate.height);
    const stripPath = path.join(outDirPath, 'native_s3_polyhedra_morph_and_diaphanous_strip.png');
    fs.writeFileSync(stripPath, stripPng);
    assert.ok(fs.existsSync(stripPath) && stripPng.length > 5000);
  });
});
