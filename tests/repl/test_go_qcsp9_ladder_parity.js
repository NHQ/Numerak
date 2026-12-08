import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { getOrInitRuntime } from '../../runtime_init.js';
import {
    GoTiledQCSPWebGPU,
    DEFAULT_TILED_QCSP9_CONFIG,
    decodeQcspShapeTableFromCheckpoint,
    buildQcspCheckpoint
} from '../../deep_learning/GoTiledQCSPWebGPU.js';
import { GoBoardNxN, BLACK, WHITE } from '../../deep_learning/GoEngineNxN.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..', '..');

async function main() {
    // 1. Verify 100% backward compatibility with existing 5x5 checkpoint
    const ckpt5Path = path.join(ROOT, 'models', 'go', 'golden_go_qcsp_v1.json');
    let baseTable = new Int32Array(65536);
    let baseCfg = {};
    if (fs.existsSync(ckpt5Path)) {
        const raw5 = JSON.parse(fs.readFileSync(ckpt5Path, 'utf8'));
        const dec5 = decodeQcspShapeTableFromCheckpoint(raw5);
        const reb5 = buildQcspCheckpoint(dec5.shapeTable, raw5.config, raw5.meta);
        assert.equal(reb5.checksum, raw5.checksum, '5x5 checkpoint checksum must remain unchanged');
        assert.equal(reb5.architecture.tileSize, 5);
        baseTable = dec5.shapeTable;
        baseCfg = dec5.config;
        console.log('[PASS] 5x5 checkpoint checksum preserved:', reb5.checksum);
    }

    // 2. Initialize WebGPU & compile both 5x5 and 9x9 pipelines
    const rt = await getOrInitRuntime();
    const device = rt.device;
    const gpu9 = new GoTiledQCSPWebGPU(device, { ...baseCfg, ...DEFAULT_TILED_QCSP9_CONFIG }, baseTable);
    await gpu9.initPipelines();
    const cpu9 = gpu9.createCPUMirror();
    const gpu5 = new GoTiledQCSPWebGPU(device, { ...baseCfg }, baseTable);
    await gpu5.initPipelines();

    // Verify 9x9 checkpoint roundtrip
    const ckpt9 = await gpu9.exportCheckpoint({ generation: 1 });
    assert.equal(ckpt9.architecture.tileSize, 9);
    assert.equal(ckpt9.architecture.kind, 'tiled_9x9_adversarial_qcsp');
    const dec9 = decodeQcspShapeTableFromCheckpoint(ckpt9);
    assert.equal(dec9.config.tileSize, 9);
    console.log('[PASS] 9x9 checkpoint roundtrip verified:', ckpt9.checksum);

    // 3. 9x9 Tactical Boards: Working Ladder, Broken Ladder at (6,6), Broken Ladder at (7,6), Dead Self-Ladder
    const boards9 = [];
    {
        const b = new GoBoardNxN(9);
        b.cells[2 * 9 + 2] = WHITE;
        b.cells[1 * 9 + 2] = BLACK;
        b.cells[2 * 9 + 1] = BLACK;
        b.cells[3 * 9 + 1] = BLACK;
        b.toPlay = BLACK;
        boards9.push(b);
    }
    {
        const b = new GoBoardNxN(9);
        b.cells[2 * 9 + 2] = WHITE;
        b.cells[1 * 9 + 2] = BLACK;
        b.cells[2 * 9 + 1] = BLACK;
        b.cells[3 * 9 + 1] = BLACK;
        b.cells[6 * 9 + 6] = WHITE;
        b.toPlay = BLACK;
        boards9.push(b);
    }
    {
        const b = new GoBoardNxN(9);
        b.cells[2 * 9 + 2] = WHITE;
        b.cells[1 * 9 + 2] = BLACK;
        b.cells[2 * 9 + 1] = BLACK;
        b.cells[3 * 9 + 1] = BLACK;
        b.cells[7 * 9 + 6] = WHITE;
        b.toPlay = BLACK;
        boards9.push(b);
    }
    {
        const b = new GoBoardNxN(9);
        b.cells[2 * 9 + 2] = BLACK;
        b.cells[1 * 9 + 2] = WHITE;
        b.cells[2 * 9 + 1] = WHITE;
        b.cells[2 * 9 + 3] = WHITE;
        b.cells[3 * 9 + 1] = WHITE;
        b.toPlay = BLACK;
        boards9.push(b);
    }

    const gOut9 = await gpu9.evaluateBatch(boards9, { readAux: true, boardSize: 9 });
    const cOut9 = await cpu9.evaluateBatch(boards9, { readAux: true, boardSize: 9 });
    for (let i = 0; i < gOut9.polLogitsFlat.length; i++) {
        assert.equal(gOut9.polLogitsFlat[i], cOut9.polLogitsFlat[i], `9x9 polLogit mismatch at ${i}`);
    }
    for (let i = 0; i < gOut9.valPreds.length; i++) {
        assert.equal(gOut9.valPreds[i], cOut9.valPreds[i], `9x9 valPred mismatch at ${i}`);
    }
    for (let i = 0; i < gOut9.auxPredsFlat.length; i++) {
        assert.equal(gOut9.auxPredsFlat[i], cOut9.auxPredsFlat[i], `9x9 aux mismatch at ${i}`);
    }
    console.log('[PASS] Bit-exact 9x9 GPU vs CPU parity across', boards9.length, 'tactical boards');

    const mChase = 2 * 9 + 3;
    const pick9Work = await gpu9.selectBestMove(boards9[0]);
    const pick5Brk66 = await gpu5.selectBestMove(boards9[1]);
    const pick9Brk66 = await gpu9.selectBestMove(boards9[1]);
    const pick9Brk76 = await gpu9.selectBestMove(boards9[2]);
    const pick9Self = await gpu9.selectBestMove(boards9[3]);
    assert.equal(pick9Work.move, mChase, '9x9 must capture working ladder at (2,3)');
    assert.equal(pick5Brk66.move, mChase, '5x5 baseline falls for broken ladder at (2,3)');
    assert.notEqual(pick9Brk66.move, mChase, '9x9 must avoid broken ladder (breaker at 6,6)');
    assert.notEqual(pick9Brk76.move, mChase, '9x9 must avoid broken ladder (breaker at 7,6)');
    assert.notEqual(pick9Self.move, 3 * 9 + 2, '9x9 must avoid running out dead self-ladder at (3,2)');
    console.log('[PASS] 9x9 working ladder, broken ladder, and dead self-ladder discrimination verified');

    // 4. 19x19 Corner-to-Corner Joseki Ladder (breaker at opposite 4-4 hoshi (15,15))
    const b19Work = new GoBoardNxN(19);
    b19Work.cells[2 * 19 + 2] = WHITE;
    b19Work.cells[1 * 19 + 2] = BLACK;
    b19Work.cells[2 * 19 + 1] = BLACK;
    b19Work.cells[3 * 19 + 1] = BLACK;
    b19Work.toPlay = BLACK;

    const b19Broken = new GoBoardNxN(19);
    b19Broken.cells.set(b19Work.cells);
    b19Broken.cells[15 * 19 + 15] = WHITE;
    b19Broken.toPlay = BLACK;

    const gOut19 = await gpu9.evaluateBatch([b19Work, b19Broken], { readAux: true, boardSize: 19 });
    const cOut19 = await cpu9.evaluateBatch([b19Work, b19Broken], { readAux: true, boardSize: 19 });
    for (let i = 0; i < gOut19.polLogitsFlat.length; i++) {
        assert.equal(gOut19.polLogitsFlat[i], cOut19.polLogitsFlat[i], `19x19 polLogit mismatch at ${i}`);
    }
    const m19Chase = 2 * 19 + 3;
    const pick19Work = await gpu9.selectBestMove(b19Work);
    const pick19Broken = await gpu9.selectBestMove(b19Broken);
    assert.equal(pick19Work.move, m19Chase, '9x9+corridor must play working 19x19 ladder');
    assert.notEqual(pick19Broken.move, m19Chase, '9x9+corridor must avoid 19x19 ladder broken by (15,15)');
    console.log('[PASS] 19x19 GPU vs CPU parity and 26-ply corner-to-corner ladder breaker verified');

    gpu9.destroy();
    gpu5.destroy();
    process.exit(0);
}

main().catch((err) => {
    console.error(err);
    process.exit(1);
});
