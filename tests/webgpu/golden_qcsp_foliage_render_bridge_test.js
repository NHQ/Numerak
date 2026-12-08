import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

import { runQCSPBotanicalRenderBridge } from '../../engine/manifold_torus/QCSPBotanicalRenderBridge.js';
import { assertPositiveJsModuleContracts } from '../helpers/PositiveSyntaxGates.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const TEST_OUT_DIR = path.resolve(__dirname, '../manifold_torus/output_qcsp_bridge');
const BRIDGE_PATH = path.resolve(__dirname, '../../engine/manifold_torus/QCSPBotanicalRenderBridge.js');

describe('Next Step #1: DSL -> GPU Neural+qCSP -> NMT6 Wire -> Dawn WebGPU Foliage & Genesis Render Bridge', () => {
  it('passes PositiveSyntaxGates contracts and renders qCSP-discovered morphogenetic foliage (clear & diaphanous) and genesis strip on Dawn WebGPU', async () => {
    assertPositiveJsModuleContracts(fs.readFileSync(BRIDGE_PATH, 'utf8'), {
      fileLabel: 'QCSPBotanicalRenderBridge.js'
    });
    const res = await runQCSPBotanicalRenderBridge({
      mode: 'morphogenetic',
      codecProfile: 'sub252_harmonic',
      channelsPerAxis: 16,
      stepsPerPhase: 6,
      wireWidth: 18,
      wirePBits: 10,
      enableNmt6RoundTrip: true,
      width: 256,
      height: 256,
      diaphanous: 'both',
      instances: 1,
      outDir: TEST_OUT_DIR
    });

    assert.equal(res.ok, true);
    assert.equal(res.backend, 'webgpu');
    assert.ok(res.confirmedPhases >= 4, `Expected >= 4 confirmed genesis phases, got ${res.confirmedPhases}`);
    assert.ok(res.bestConfirmedScore >= 85, `Expected confirmed morphogenesis score >= 85, got ${res.bestConfirmedScore}`);
    assert.ok(res.wire.bytes > 0 && res.wire.renderPsnrDb >= 36, `Expected NMT6 renderPsnrDb >= 36, got ${res.wire.renderPsnrDb}`);
    assert.equal(res.writtenFiles.length, 4);
    for (const f of res.writtenFiles) {
      assert.ok(fs.existsSync(f) && fs.statSync(f).size > 1000, `Missing or tiny rendered PNG: ${f}`);
    }
  });

  it('executes metamorphic T^2 trajectory render and measures quantization sweep effects', async () => {
    const hiQ = await runQCSPBotanicalRenderBridge({
      mode: 'metamorphic',
      channelsPerAxis: 16,
      stepsPerPhase: 5,
      wireWidth: 18,
      wirePBits: 10,
      enableNmt6RoundTrip: true,
      width: 192,
      height: 192,
      diaphanous: 'on',
      instances: 3,
      goldenAngleMult: 1.0
    });

    const lowQ = await runQCSPBotanicalRenderBridge({
      mode: 'metamorphic',
      channelsPerAxis: 12,
      stepsPerPhase: 5,
      wireWidth: 12,
      wirePBits: 5,
      enableNmt6RoundTrip: true,
      width: 192,
      height: 192,
      diaphanous: 'on',
      instances: 3,
      goldenAngleMult: 1.0
    });

    assert.equal(hiQ.confirmedPhases, hiQ.totalPhases);
    assert.ok(hiQ.wire.renderPsnrDb >= 30);
    assert.ok(lowQ.wire.bytes > 0);
  });
});
