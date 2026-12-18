import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  WIRE_MODES,
  encodeManifoldWireFrame,
  decodeManifoldWireFrame
} from '../../codec/ManifoldTorusGloatWireCodec.js';

import {
  CHANNEL_LAYOUT,
  POLYHEDRAL_MODES,
  createPresetChannels,
  getPolyhedralModeInfo
} from '../../engine/manifold_torus/ManifoldTorusGeneralEngine.js';

import {
  BUILTIN_REGRESSION_TARGETS,
  parseObjMesh,
  buildRegressionTargetFromMesh,
  buildRegressionTargetFromVoxelMatrix,
  createBuiltinRegressionTarget,
  ManifoldTorusS3Regressor,
  rankBestPolyhedralArchetypes,
  interpolateManifoldChannels40
} from '../../engine/manifold_torus/ManifoldTorusS3Regressor.js';

import {
  computeRigidBodyInertia,
  bakeManifoldTorusToMesh,
  exportMeshToObj,
  exportMeshToGlb
} from '../../engine/manifold_torus/ManifoldTorusMeshBaker.js';

describe('40D S^3 Manifold Regression, Dual-Contouring Mesh Baker & GLB/OBJ Asset Suite', () => {
  it('R1: Voxel matrix regression converges monotonically on 3D voxel matrices while preserving S^3 style', () => {
    assert.equal(BUILTIN_REGRESSION_TARGETS.length, 6);

    const heartTarget = createBuiltinRegressionTarget('voxel_heart_pod', 20);
    assert.ok(heartTarget.surfacePoints.length >= 100);
    assert.ok(heartTarget.volumeProbes.length >= 100);

    const initCh = createPresetChannels('poly_golden_dodecahedron');
    const reg = new ManifoldTorusS3Regressor(heartTarget, initCh, {
      styleStrength: 0.22,
      allowMorph: false,
      allowH4: true,
      allowHarmonics: true,
      learningRate: 0.036
    });
    const before = reg.evaluateMetrics();
    const after = reg.run(45);

    assert.ok(after.bestLoss < before.loss * 0.65, `Expected clear loss drop: ${before.loss.toFixed(4)} -> ${after.bestLoss.toFixed(4)}`);
    assert.ok(after.iou >= 0.72, `Expected solid volumetric IoU >= 0.72, got ${(after.iou * 100).toFixed(1)}%`);

    // Verify regressed 40D vector stays strictly polyhedral and survives 84B Pure-Gloat wire round-trip
    const regCh = reg.getOutputChannels(true);
    assert.equal(getPolyhedralModeInfo(regCh).polyMode, POLYHEDRAL_MODES.GOLDEN_DODECAHEDRON);
    const wire16 = encodeManifoldWireFrame(regCh, WIRE_MODES.RAW_GLOAT16);
    const fib16 = encodeManifoldWireFrame(regCh, WIRE_MODES.FIBONACCI_GLOAT16_DELTA);
    assert.equal(wire16.length, 84);
    assert.ok(fib16.length < 160, `Expected compact Fibonacci Gloat16 stream (< 160B f32), got ${fib16.length}B`);
    const decodedWire = decodeManifoldWireFrame(wire16).channels;
    const decodedFib = decodeManifoldWireFrame(fib16).channels;
    assert.equal(getPolyhedralModeInfo(decodedWire).polyMode, POLYHEDRAL_MODES.GOLDEN_DODECAHEDRON);
    assert.equal(getPolyhedralModeInfo(decodedFib).polyMode, POLYHEDRAL_MODES.GOLDEN_DODECAHEDRON);
  });

  it('R2: Auto-archetype ranker identifies genus-1 Polygonal Torus for Ring Portal voxel matrix', () => {
    const ringTarget = createBuiltinRegressionTarget('voxel_ring_portal', 20);
    const ranked = rankBestPolyhedralArchetypes(ringTarget, {
      probeSteps: 14,
      styleStrength: 0.20,
      allowMorph: false,
      allowH4: true
    });
    assert.equal(ranked.length, 12);
    // Polygonal Torus (mode 12) must rank top-2 (typically #1) for a hollow ring portal!
    const top2Modes = ranked.slice(0, 2).map((r) => r.polyMode);
    assert.ok(
      top2Modes.includes(POLYHEDRAL_MODES.POLYGONAL_TORUS),
      `Expected POLYGONAL_TORUS in top 2 for ring portal, got top3=${ranked.slice(0, 3).map((r) => `${r.presetId}(${r.loss.toFixed(3)})`).join(', ')}`
    );
    assert.ok(ranked[0].iou >= 0.60, `Top archetype IoU too low: ${ranked[0].iou}`);
  });

  it('R3: Wavefront OBJ round-trip -> 40D regression -> 40D interpolation A <-> B', () => {
    // Bake a Kelvin cell to OBJ, scale asymmetrically, parse OBJ back, and regress a Cube into it!
    const kelvinCh = createPresetChannels('poly_kelvin_cell', { ASPECT_2: 0.25, ASPECT_3: -0.18 });
    const baked = bakeManifoldTorusToMesh(kelvinCh, { gridRes: 22 });
    const objText = exportMeshToObj(baked, { name: 'kelvin_asym' });
    const parsed = parseObjMesh(objText, 0.94);
    assert.ok(parsed.vertexCount >= 100);
    assert.ok(parsed.triangleCount >= 100);

    const meshTarget = buildRegressionTargetFromMesh(parsed, { surfaceCount: 140, volumeCount: 120 });
    const reg = new ManifoldTorusS3Regressor(meshTarget, createPresetChannels('poly_cube'), {
      styleStrength: 0.18,
      allowH4: true,
      allowHarmonics: true
    });
    const before = reg.evaluateMetrics();
    const after = reg.run(40);
    assert.ok(after.bestLoss < before.loss * 0.7, `OBJ regression failed to reduce loss: ${before.loss} -> ${after.bestLoss}`);
    assert.ok(after.iou >= 0.72, `OBJ regression IoU too low: ${after.iou}`);

    // Verify 40D interpolation between two regressed/preset assets
    const mid = interpolateManifoldChannels40(reg.getOutputChannels(true), kelvinCh, 0.5);
    assert.equal(mid.length, 40);
    assert.ok(Number.isFinite(mid[CHANNEL_LAYOUT.CLIFFORD_B]));

    // Also test direct nested 3D JS array [z][y][x] voxel input
    const gN = 14;
    const arr3D = Array.from({ length: gN }, (_, z) =>
      Array.from({ length: gN }, (_, y) =>
        Array.from({ length: gN }, (_, x) => {
          const rx = (x / (gN - 1)) * 2 - 1;
          const ry = (y / (gN - 1)) * 2 - 1;
          const rz = (z / (gN - 1)) * 2 - 1;
          return (rx * rx + ry * ry * 1.6 + rz * rz <= 0.45) ? 1 : 0;
        })
      )
    );
    const nestedTarget = buildRegressionTargetFromVoxelMatrix(arr3D, { name: 'oblate_voxel_array' });
    assert.ok(nestedTarget.surfacePoints.length >= 40);
    assert.equal(nestedTarget.meta.isSdf, false);
  });

  it('R4: Sharp-edge Dual-Contouring mesh baker produces watertight meshes & exact rigid-body inertia', () => {
    // Bake Cube (inradius d = 0.78 -> side = 1.56 -> exact Volume = 3.796416, exact Ixx = (2/3)*M*d^2)
    const cubeCh = createPresetChannels('poly_cube');
    const d = cubeCh[CHANNEL_LAYOUT.CLIFFORD_B]; // 0.78
    const bakedCube = bakeManifoldTorusToMesh(cubeCh, { gridRes: 32, sharpQef: true, density: 2.0 });

    assert.equal(bakedCube.watertight.isWatertight, true, `Baked cube must be watertight, openEdges=${bakedCube.watertight.openEdgeCount}`);
    assert.ok(bakedCube.triangleCount >= 400, `Expected rich triangulated surface, got ${bakedCube.triangleCount}`);
    assert.ok(bakedCube.surfaceRmse < 0.012, `QEF baked cube surface RMSE too high: ${bakedCube.surfaceRmse}`);

    const exactVol = 8 * d * d * d; // 3.796416
    const volRelErr = Math.abs(bakedCube.rigidBody.volume - exactVol) / exactVol;
    assert.ok(volRelErr < 0.035, `Cube baked volume ${bakedCube.rigidBody.volume.toFixed(4)} vs exact ${exactVol.toFixed(4)} (err ${(volRelErr * 100).toFixed(2)}%)`);

    const exactI = (2.0 / 3.0) * bakedCube.rigidBody.mass * d * d;
    for (const Iaxis of bakedCube.rigidBody.inertiaTensor.diagonal) {
      const iRelErr = Math.abs(Iaxis - exactI) / exactI;
      assert.ok(iRelErr < 0.05, `Cube inertia ${Iaxis.toFixed(4)} vs exact ${exactI.toFixed(4)} (err ${(iRelErr * 100).toFixed(2)}%)`);
    }

    // Verify exact analytical inertia on a synthetic exact unit cube (half-size = 1.0 -> V=8, I=16/3)
    const uPos = new Float32Array([
      -1, -1, -1,  1, -1, -1,  1,  1, -1, -1,  1, -1,
      -1, -1,  1,  1, -1,  1,  1,  1,  1, -1,  1,  1
    ]);
    const uIdx = new Uint32Array([
      0, 2, 1, 0, 3, 2,  4, 5, 6, 4, 6, 7,
      0, 1, 5, 0, 5, 4,  2, 3, 7, 2, 7, 6,
      0, 4, 7, 0, 7, 3,  1, 2, 6, 1, 6, 5
    ]);
    const exactUnitRb = computeRigidBodyInertia(uPos, uIdx, 1.0);
    assert.ok(Math.abs(exactUnitRb.volume - 8.0) < 1e-6);
    assert.ok(Math.abs(exactUnitRb.inertiaTensor.Ixx - 16.0 / 3.0) < 1e-5);
    assert.ok(Math.abs(exactUnitRb.inertiaTensor.Iyy - 16.0 / 3.0) < 1e-5);
    assert.ok(Math.abs(exactUnitRb.inertiaTensor.Izz - 16.0 / 3.0) < 1e-5);

    // Also bake a concave Stella Octangula AND a multi-shell hollow Golden Dodecahedron
    const bakedStella = bakeManifoldTorusToMesh(createPresetChannels('poly_stella_octangula'), { gridRes: 28 });
    assert.equal(bakedStella.watertight.isWatertight, true, 'Baked Stella Octangula must be watertight');
    assert.ok(bakedStella.rigidBody.volume > 0.5);

    const hollowDodec = bakeManifoldTorusToMesh(
      createPresetChannels('poly_golden_dodecahedron', { SHELL_COUNT: 3.0, SHELL_SPACING: 0.14 }),
      { gridRes: 28 }
    );
    assert.equal(hollowDodec.watertight.isWatertight, true, 'Baked 3-shell negative-space hollow dodecahedron must be watertight');
    assert.ok(hollowDodec.rigidBody.volume > 0.3);
  });

  it('R5: Binary glTF 2.0 (.GLB) and Wavefront (.OBJ) exporters emit spec-compliant assets with 40D DNA extras', () => {
    const dodecCh = createPresetChannels('poly_golden_dodecahedron');
    const baked = bakeManifoldTorusToMesh(dodecCh, { gridRes: 24 });

    const objText = exportMeshToObj(baked, { name: 'golden_dodecahedron' });
    assert.ok(objText.includes('o golden_dodecahedron'));
    assert.ok(objText.includes('\nv ') && objText.includes('\nvn ') && objText.includes('\nf '));

    const glb = exportMeshToGlb(baked, { name: 'golden_dodecahedron' });
    assert.ok(glb instanceof Uint8Array);
    assert.equal(glb.byteLength % 4, 0, 'GLB total byte length must be 4-byte aligned');
    const dv = new DataView(glb.buffer, glb.byteOffset, glb.byteLength);
    assert.equal(dv.getUint32(0, true), 0x46546C67, 'GLB magic must equal "glTF"');
    assert.equal(dv.getUint32(4, true), 2, 'GLB version must be 2');
    assert.equal(dv.getUint32(8, true), glb.byteLength, 'GLB header length must match buffer size');

    const jsonLen = dv.getUint32(12, true);
    assert.equal(dv.getUint32(16, true), 0x4E4F534A, 'Chunk 0 must be JSON');
    const jsonStr = new TextDecoder().decode(glb.subarray(20, 20 + jsonLen)).trim();
    const gltf = JSON.parse(jsonStr);
    assert.equal(gltf.asset.version, '2.0');
    assert.equal(gltf.accessors[0].count, baked.vertexCount);
    assert.equal(gltf.accessors[2].count, baked.indices.length);
    assert.equal(gltf.meshes[0].extras.numerakManifold40D.length, 40);

    const binOff = 20 + jsonLen;
    const binLen = dv.getUint32(binOff, true);
    assert.equal(dv.getUint32(binOff + 4, true), 0x004E4942, 'Chunk 1 must be BIN');
    assert.equal(binOff + 8 + binLen, glb.byteLength);
  });
});
