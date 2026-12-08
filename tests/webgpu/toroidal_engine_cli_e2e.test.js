import { describe, it, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';

import { assertPositiveJsModuleContracts } from '../helpers/PositiveSyntaxGates.js';

const execFileAsync = promisify(execFile);
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '../..');
const CLI_PATH = path.join(ROOT, 'engine/ToroidalEngineCli.js');
const OUT_DIR = path.resolve(__dirname, '../manifold_torus/output_engine_cli');

const PNG_SIG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

function assertPngOrApngFile(filePath, requireAnimated = false) {
  assert.ok(fs.existsSync(filePath), `Missing output graphic: ${filePath}`);
  const buf = fs.readFileSync(filePath);
  assert.ok(buf.length > 2000, `Expected non-trivial PNG/APNG size for ${filePath}, got ${buf.length}`);
  for (let i = 0; i < PNG_SIG.length; i++) {
    assert.equal(buf[i], PNG_SIG[i], `${filePath}: invalid PNG signature byte ${i}`);
  }
  const asciiScan = buf.subarray(0, Math.min(buf.length, 4096)).toString('latin1');
  if (requireAnimated) {
    assert.ok(asciiScan.includes('acTL') && asciiScan.includes('fcTL'),
      `${filePath}: expected APNG acTL and fcTL animation chunks`);
  }
}

describe('Parameterized Toroidal Engine CLI E2E (PNG + APNG Graphics)', () => {
  after(() => {
    // Keep rendered outputs inspected by caller/gallery under tests/manifold_torus/output_engine_cli
  });

  it('passes PositiveSyntaxGates contracts for ToroidalEngineCli.js', () => {
    const src = fs.readFileSync(CLI_PATH, 'utf8');
    assertPositiveJsModuleContracts(src, {
      label: 'ToroidalEngineCli.js',
      requireHeadlessGlobalsOnly: true
    });
  });

  it('spawns CLI process with parameters and produces seed-to-plant, 40D morphology, and learned attractor PNG/APNG graphics on Dawn WebGPU', async () => {
    fs.rmSync(OUT_DIR, { recursive: true, force: true });
    const { stdout } = await execFileAsync(
      process.execPath,
      [
        CLI_PATH,
        '--task', 'all',
        '--resolution', '224x224',
        '--steps', '6',
        '--channels', '16',
        '--wire-width', '18',
        '--wire-pbits', '10',
        '--diaphanous', 'both',
        '--fps', '4',
        '--seed', '1597',
        '--apng',
        '--out-dir', OUT_DIR
      ],
      { cwd: ROOT, maxBuffer: 8 * 1024 * 1024 }
    );

    const parsed = JSON.parse(stdout);
    assert.equal(parsed.ok, true);
    assert.equal(parsed.backend, 'webgpu');
    assert.equal(parsed.resolution, '224x224');

    // Verify PNG + APNG artifacts
    assertPngOrApngFile(path.join(OUT_DIR, 'seed_to_plant_growth_strip.png'), false);
    assertPngOrApngFile(path.join(OUT_DIR, 'seed_to_plant_growth.apng'), true);
    assertPngOrApngFile(path.join(OUT_DIR, 'morphologies_40d_grid.png'), false);
    assertPngOrApngFile(path.join(OUT_DIR, 'morphologies_40d_sweep.apng'), true);
    assertPngOrApngFile(path.join(OUT_DIR, 'learned_attractors_grid.png'), false);
    assertPngOrApngFile(path.join(OUT_DIR, 'learned_attractors.apng'), true);
    assertPngOrApngFile(path.join(OUT_DIR, 'qcsp_bridge_compare.png'), false);

    // Verify developmental growth node progression (cotyledon/seed -> full flowering tendrils)
    assert.equal(parsed.studies.seedToPlant.length, 6);
    assert.ok(parsed.studies.seedToPlant[5].nodeCount > parsed.studies.seedToPlant[0].nodeCount,
      `Expected mature nodeCount (${parsed.studies.seedToPlant[5].nodeCount}) > seed (${parsed.studies.seedToPlant[0].nodeCount})`);

    // Verify 40D phenotype sweeps produce distinct structural node counts
    assert.equal(parsed.studies.morph40d.length, 6);
    const morphCounts = new Set(parsed.studies.morph40d.map((m) => m.nodeCount));
    assert.ok(morphCounts.size >= 3, `Expected diverse 40D structures, got ${Array.from(morphCounts)}`);

    // Verify learned attractors converged cleanly with high PSNR wire parity
    assert.equal(parsed.studies.learnedAttractors.length, 4);
    for (const att of parsed.studies.learnedAttractors) {
      assert.ok(att.bestConfirmedScore > 50, `Expected confirmed score > 50 for ${att.label}`);
      assert.ok(att.psnrDb >= 36, `Expected wire PSNR >= 36 dB for ${att.label}, got ${att.psnrDb}`);
    }
  });
});
