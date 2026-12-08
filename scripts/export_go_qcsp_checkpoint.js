#!/usr/bin/env node
/**
 * Exports the canonical pure-integer GPU Tiled 5x5 Adversarial Golden QCSP weights checkpoint
 * (`golden_go_qcsp_v1.json` + `.manifest.json`) with Golden-Angle 50/50 endgame imprinting and
 * mirrors it atomically to the repo and visualizer public model directories.
 *
 * Usage:
 *   node scripts/export_go_qcsp_checkpoint.js [--endgames 600] [--seed 1597]
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
    GoTiledQCSPCPUInference,
    DEFAULT_TILED_QCSP_CONFIG
} from '../deep_learning/GoTiledQCSPWebGPU.js';
import { GO_DIFFICULTY_PRESETS } from '../deep_learning/GoldenGoPlayer.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');

const TARGET_DIRS = [
    path.join(ROOT_DIR, 'models', 'go'),
    path.join(ROOT_DIR, 'visualizer', 'public', 'models', 'go'),
    path.join(ROOT_DIR, 'visualizer', 'docs', 'public', 'models', 'go'),
    path.join(ROOT_DIR, 'visualizer', 'react-apps', 'go-viz', 'public', 'models', 'go'),
    path.join(ROOT_DIR, 'visualizer', 'docs', 'public', 'examples', 'go-viz-app', 'models', 'go')
];

function atomicWrite(targetPath, content) {
    const tmp = `${targetPath}.tmp.${process.pid}`;
    fs.writeFileSync(tmp, content, 'utf8');
    fs.renameSync(tmp, targetPath);
}

function parseArgs(argv) {
    const cfg = { ...DEFAULT_TILED_QCSP_CONFIG };
    for (let i = 0; i < argv.length; i++) {
        const a = argv[i];
        if (a === '--endgames') cfg.imprintEndgames = Math.max(50, Number.parseInt(argv[++i], 10) || 600);
        else if (a === '--board') cfg.imprintBoardSize = Math.max(5, Number.parseInt(argv[++i], 10) || 9);
        else if (a === '--seed') cfg.imprintSeed = (Number.parseInt(argv[++i], 10) || 1597) >>> 0;
    }
    return cfg;
}

function main() {
    const cfg = parseArgs(process.argv.slice(2));
    const t0 = performance.now();
    const qcsp = new GoTiledQCSPCPUInference(cfg);
    const ckpt = qcsp.exportCheckpoint({
        difficultyPresets: GO_DIFFICULTY_PRESETS,
        imprintingSummary: {
            method: 'golden_angle_50_50_endgames_d4_relational_frequency',
            endgamesGenerated: qcsp.imprintStats.endgamesGenerated,
            imprintBoardSize: qcsp.imprintStats.boardSize,
            imprintedPatterns: qcsp.imprintStats.imprintedPatterns,
            imprintMs: qcsp.imprintStats.imprintMs
        }
    });

    const manifest = { ...ckpt, checkpointFile: 'golden_go_qcsp_v1.json' };
    delete manifest.weights;

    const ckptJson = JSON.stringify(ckpt);
    const manifestJson = JSON.stringify(manifest, null, 2);

    for (const dir of TARGET_DIRS) {
        fs.mkdirSync(dir, { recursive: true });
        atomicWrite(path.join(dir, 'golden_go_qcsp_v1.json'), ckptJson);
        atomicWrite(path.join(dir, 'golden_go_qcsp_v1.manifest.json'), manifestJson);
    }

    const kb = (Buffer.byteLength(ckptJson, 'utf8') / 1024).toFixed(1);
    const elapsedMs = (performance.now() - t0).toFixed(1);
    console.log(
        `Exported golden_go_qcsp_v1.json (${kb} KB, checksum=${ckpt.checksum}, ` +
        `${ckpt.weightStats.nonZeroWeights}/${ckpt.weightStats.totalWeights} imprinted D4 3x3 patterns, ` +
        `${ckpt.weightStats.sparsityPct}% sparse) to ${TARGET_DIRS.length} directories in ${elapsedMs} ms.`
    );
}

main();
