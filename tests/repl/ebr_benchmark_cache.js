/**
 * Local Disk Cache & Loader for EBR / GRAM Public Benchmarks:
 *  - sapientinc/sudoku-extreme (Sudoku-Lite: first 2,048+ test puzzles, incl. rating 60+ hardest)
 *  - sapientinc/maze-30x30-hard-1k (1,000 test mazes)
 *  - brozonoyer/gram-graph-coloring (test parquet / JSON)
 *  - GRAM N-Queens 8x8 & 10x10 deterministic splits (per EBR Appendix A.1)
 *
 * Files are cached under `tests/data/ebr_benchmarks/` and reused on subsequent runs.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const CACHE_DIR = path.resolve(__dirname, '../data/ebr_benchmarks');

const URLS = {
  sudokuTest: 'https://huggingface.co/datasets/sapientinc/sudoku-extreme/resolve/main/test.csv',
  mazeTest: 'https://huggingface.co/datasets/sapientinc/maze-30x30-hard-1k/resolve/main/test.csv',
  graphColoringTest:
    'https://huggingface.co/datasets/brozonoyer/gram-graph-coloring/resolve/main/data/test-00000-of-00001.parquet',
};

function ensureCacheDir() {
  if (!fs.existsSync(CACHE_DIR)) {
    fs.mkdirSync(CACHE_DIR, { recursive: true });
  }
}

async function fetchToCache(filename, url, rangeHeader = null) {
  ensureCacheDir();
  const targetPath = path.join(CACHE_DIR, filename);
  if (fs.existsSync(targetPath) && fs.statSync(targetPath).size > 0) {
    return targetPath;
  }

  const headers = rangeHeader ? { Range: rangeHeader } : {};
  const res = await fetch(url, { headers, redirect: 'follow' });
  if (!res.ok && res.status !== 206) {
    throw new Error(`Failed to fetch ${url}: HTTP ${res.status} ${res.statusText}`);
  }
  const buf = Buffer.from(await res.arrayBuffer());

  // For ranged CSV slices, trim any partial final line cleanly
  if (rangeHeader && filename.endsWith('.csv')) {
    const lastNl = buf.lastIndexOf(0x0a);
    fs.writeFileSync(targetPath, lastNl > 0 ? buf.subarray(0, lastNl + 1) : buf);
  } else {
    fs.writeFileSync(targetPath, buf);
  }
  return targetPath;
}

/**
 * Downloads and caches Sudoku-Extreme (first ~600 KB = ~3,000+ test puzzles,
 * covering EBR's 2,048-puzzle Sudoku-Lite split), Maze-Hard 30x30 (all 1,000),
 * and GRAM Graph Coloring test parquet.
 */
export async function ensureBenchmarksCached() {
  const sudokuPath = await fetchToCache(
    'sudoku_extreme_test_lite.csv',
    URLS.sudokuTest,
    'bytes=0-599999'
  );
  const mazePath = await fetchToCache('maze_30x30_hard_test.csv', URLS.mazeTest);
  const gcParquetPath = await fetchToCache(
    'gram_graph_coloring_test.parquet',
    URLS.graphColoringTest
  );
  return { sudokuPath, mazePath, gcParquetPath };
}

export function loadSudokuExtremeLite(limit = 2048) {
  const filePath = path.join(CACHE_DIR, 'sudoku_extreme_test_lite.csv');
  if (!fs.existsSync(filePath)) {
    throw new Error(`Missing cached file: ${filePath}. Run ensureBenchmarksCached() first.`);
  }
  const lines = fs.readFileSync(filePath, 'utf8').split(/\r?\n/);
  const rows = [];
  for (let i = 1; i < lines.length && rows.length < limit; i++) {
    const line = lines[i].trim();
    if (!line) continue;
    const parts = line.split(',');
    if (parts.length < 4) continue;
    const [source, question, answer, ratingStr] = parts;
    if (question.length !== 81 || answer.length !== 81) continue;
    const grid = new Int32Array(81);
    const sol = new Int32Array(81);
    let clues = 0;
    for (let k = 0; k < 81; k++) {
      const q = question[k];
      grid[k] = q === '.' || q === '0' ? 0 : q.charCodeAt(0) - 48;
      if (grid[k] > 0) clues++;
      sol[k] = answer.charCodeAt(0 + k) - 48;
    }
    rows.push({
      source,
      question,
      answer,
      grid,
      sol,
      clues,
      rating: Number(ratingStr) || 0,
    });
  }
  return rows;
}

export function loadMazeHard30x30(limit = 1000) {
  const filePath = path.join(CACHE_DIR, 'maze_30x30_hard_test.csv');
  if (!fs.existsSync(filePath)) {
    throw new Error(`Missing cached file: ${filePath}. Run ensureBenchmarksCached() first.`);
  }
  const lines = fs.readFileSync(filePath, 'utf8').split(/\r?\n/);
  const rows = [];
  for (let i = 1; i < lines.length && rows.length < limit; i++) {
    const line = lines[i].trim();
    if (!line) continue;
    const parts = line.split(',');
    if (parts.length < 3) continue;
    const [source, question, answer] = parts;
    if (question.length !== 900 || answer.length !== 900) continue;
    rows.push({ source, question, answer });
  }
  return rows;
}

export function loadGraphColoringJson() {
  const jsonPath = path.join(CACHE_DIR, 'gram_graph_coloring_test.json');
  if (!fs.existsSync(jsonPath)) return null;
  return JSON.parse(fs.readFileSync(jsonPath, 'utf8'));
}

// CLI entry: `node tests/repl/ebr_benchmark_cache.js`
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const paths = await ensureBenchmarksCached();
  const sud = loadSudokuExtremeLite(2048);
  const mazes = loadMazeHard30x30(1000);
  console.log('Cached EBR benchmarks:');
  console.log(`  Sudoku-Extreme Lite: ${sud.length} puzzles -> ${paths.sudokuPath}`);
  console.log(`  Maze-30x30-Hard:     ${mazes.length} mazes   -> ${paths.mazePath}`);
  console.log(`  Graph Coloring:      ${fs.statSync(paths.gcParquetPath).size} bytes -> ${paths.gcParquetPath}`);
}
