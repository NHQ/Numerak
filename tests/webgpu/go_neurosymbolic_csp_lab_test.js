/**
 * Numerak Full-Stack Neuro-Symbolic Go & Dynamic CSP Lab (Pure Test Experiment)
 *
 * Unites EVERY existing Numerak GPU & CSP pillar on real 5x5 Go tactical endgames
 * with ZERO changes to production engine code:
 *
 *   1. Exact 5x5 Go Engine: connected-component chain/liberty tracking, reversible captures
 *      (non-monotonic node reopening), suicide legality, positional Superko (64-bit Golden
 *      Zobrist hashing), Tromp-Taylor area scoring (komi = 0.5), and exact Alpha-Beta
 *      Minimax / QCSP ground-truth solver.
 *   2. Multi-Plane 28x28 Spatial Encoding (Plane 0 = Black + Black Liberties, Plane 1 =
 *      White + 1-Liberty Atari / Capture Targets) fed natively into ALL 4 pure-integer
 *      GoldenNeuralWebGPU families with 8-fold D4 symmetry augmentation (strictly leak-free
 *      canonical train/val/test split).
 *   3. Stage 2 — Penrose Architecture Shootout on 10-Class Tactical Go Value + Win/Loss:
 *        - deform_2d (4-Head SO(2) Pisano-RoPE) vs deform_2d (Legacy 1-Head Scalar KAN)
 *        - global_mlp (2L + Inter-KAN + 4H Pisano-RoPE)
 *        - tape_1d (overlapping 1D Dirty Dorf tape + learnable offsets)
 *        - unified_bm (1-Shot Sculpted Golden Boltzmann Pattern Memory)
 *        - Dual-Brain & Multi-Brain Golay-24 XNOR Superposition on GPU.
 *   4. Stage 3 — 10-Class Spatial Zone Move Policy (3x3 macro-zones + Pass) trained on GPU
 *      to emit pure-integer soft F_2 Fibonacci ray priors for Adversarial QCSP branching.
 *   5. Stage 4 — Adversarial QCSP Search Speedup & Section 2 wg_pc Pondering VM Benchmark:
 *        - Mode 1: Blind QCSP / Alpha-Beta (lexicographic move order)
 *        - Mode 2: Hand-Crafted Go Heuristic (capture / atari / liberty F_2 rays)
 *        - Mode 3: Neural-Prior QCSP (GPU Golay-24 policy soft F_2 rays, 100% exact)
 *        - Mode 4: Dual-ECC Adaptive Pondering Hybrid running real Section 2 NumerakEngineV2
 *          OP_JZ_SYNDROME_CLEAN on Metal WebGPU (E = 0 & high margin halts in 2 GPU ticks;
 *          ambiguous/disagreeing positions ponder & dispatch exact QCSP fallback).
 *
 * Usage:
 *   node tests/webgpu/go_neurosymbolic_csp_lab_test.js
 */

import assert from 'node:assert/strict';
import { getOrInitRuntime } from '../../runtime_init.js';
import {
  GoldenNeuralWebGPUEngine,
  DEFAULT_GPU_CONFIG
} from '../../deep_learning/GoldenNeuralWebGPU.js';
import { F_A, F_B, F_C, GoldenIntRNG } from '../../deep_learning/GoldenCSP.js';
import { NumerakEngineV2 } from '../../engine_v2.js';
import { processRegistry } from '../../engine/ProcessRegistry.js';
import { Process } from '../../engine/processes/Process.js';

// ============================================================================
// 1. EXACT PURE-INTEGER 5x5 GO ENGINE (REVERSIBLE CAPTURES + SUPERKO + QCSP)
// ============================================================================

const BOARD_N = 5;
const NUM_CELLS = BOARD_N * BOARD_N; // 25
const PASS_MOVE = NUM_CELLS;         // 25
const EMPTY = 0;
const BLACK = 1;
const WHITE = 2;

// Precomputed orthogonal neighbors for each of the 25 intersections
const NEIGHBORS = Array.from({ length: NUM_CELLS }, (_, idx) => {
  const r = (idx / BOARD_N) | 0;
  const c = idx % BOARD_N;
  const list = [];
  if (r > 0) list.push(idx - BOARD_N);
  if (r + 1 < BOARD_N) list.push(idx + BOARD_N);
  if (c > 0) list.push(idx - 1);
  if (c + 1 < BOARD_N) list.push(idx + 1);
  return list;
});

// Pure-integer 64-bit Golden Zobrist table for exact Superko & transposition hashing
const ZOBRIST_RNG = new GoldenIntRNG(0x9E3779B9);
const ZOBRIST_TABLE = Array.from({ length: NUM_CELLS }, () => {
  const mk64 = () => (BigInt(ZOBRIST_RNG.nextU32()) << 32n) | BigInt(ZOBRIST_RNG.nextU32());
  return [0n, mk64(), mk64()];
});
const ZOBRIST_TURN = (BigInt(ZOBRIST_RNG.nextU32()) << 32n) | BigInt(ZOBRIST_RNG.nextU32());

function computeBoardHash(board, toPlay) {
  let h = toPlay === BLACK ? ZOBRIST_TURN : 0n;
  for (let i = 0; i < NUM_CELLS; i++) {
    const v = board[i];
    if (v !== EMPTY) h ^= ZOBRIST_TABLE[i][v];
  }
  return h;
}

// Flood-fill a connected chain and count its exact unique liberties
function inspectChain(board, startIdx) {
  const color = board[startIdx];
  const stones = [startIdx];
  const visited = new Uint8Array(NUM_CELLS);
  const libSeen = new Uint8Array(NUM_CELLS);
  visited[startIdx] = 1;
  let liberties = 0;
  let head = 0;
  while (head < stones.length) {
    const cur = stones[head++];
    for (const nb of NEIGHBORS[cur]) {
      const v = board[nb];
      if (v === EMPTY) {
        if (!libSeen[nb]) {
          libSeen[nb] = 1;
          liberties++;
        }
      } else if (v === color && !visited[nb]) {
        visited[nb] = 1;
        stones.push(nb);
      }
    }
  }
  return { color, stones, liberties };
}

/**
 * Attempts a legal Go move with exact capture removal, suicide check, and positional Superko.
 * Returns an undo record (enabling exact reversible non-monotonic backtracking) or null if illegal.
 */
function playMoveReversible(board, move, player, historySet, koRef = null) {
  if (move === PASS_MOVE) {
    return { move: PASS_MOVE, player, captured: [], prevHash: null };
  }
  if (board[move] !== EMPTY) return null;

  const opp = player === BLACK ? WHITE : BLACK;
  board[move] = player;

  // 1. Check adjacent opponent chains for 0-liberty capture
  const captured = [];
  const capSeen = new Uint8Array(NUM_CELLS);
  for (const nb of NEIGHBORS[move]) {
    if (board[nb] === opp && !capSeen[nb]) {
      const grp = inspectChain(board, nb);
      if (grp.liberties === 0) {
        for (const s of grp.stones) {
          capSeen[s] = 1;
          board[s] = EMPTY; // Non-monotonic state reopening
          captured.push(s);
        }
      }
    }
  }

  // 2. Suicide check: placed group must have >= 1 liberty after captures
  const selfGrp = inspectChain(board, move);
  if (selfGrp.liberties === 0) {
    // Undo immediately
    board[move] = EMPTY;
    for (const s of captured) board[s] = opp;
    return null;
  }

  // 3. Positional Superko cycle constraint
  const nextHash = computeBoardHash(board, opp);
  if (historySet && historySet.has(nextHash)) {
    if (koRef) koRef.hit = true;
    board[move] = EMPTY;
    for (const s of captured) board[s] = opp;
    return null;
  }

  if (historySet) historySet.add(nextHash);
  return { move, player, opp, captured, nextHash };
}

function undoMoveReversible(board, undo, historySet) {
  if (!undo || undo.move === PASS_MOVE) return;
  if (historySet && undo.nextHash !== null) historySet.delete(undo.nextHash);
  board[undo.move] = EMPTY;
  for (const s of undo.captured) board[s] = undo.opp;
}

/**
 * Exact Tromp-Taylor area scoring (Black stones + Black-only enclosed empties minus
 * White stones + White-only enclosed empties). Returns integer `2 * (B - W) - 1`
 * (representing komi = 0.5 in pure integers: > 0 means Black wins, < 0 means White wins).
 */
function scoreTrompTaylorHalfPts(board) {
  let blackArea = 0;
  let whiteArea = 0;
  const seenEmpty = new Uint8Array(NUM_CELLS);

  for (let i = 0; i < NUM_CELLS; i++) {
    if (board[i] === BLACK) { blackArea++; continue; }
    if (board[i] === WHITE) { whiteArea++; continue; }
    if (seenEmpty[i]) continue;

    // Flood-fill empty region
    const region = [i];
    seenEmpty[i] = 1;
    let touchesBlack = false;
    let touchesWhite = false;
    let head = 0;
    while (head < region.length) {
      const cur = region[head++];
      for (const nb of NEIGHBORS[cur]) {
        const v = board[nb];
        if (v === EMPTY) {
          if (!seenEmpty[nb]) {
            seenEmpty[nb] = 1;
            region.push(nb);
          }
        } else if (v === BLACK) {
          touchesBlack = true;
        } else if (v === WHITE) {
          touchesWhite = true;
        }
      }
    }
    if (touchesBlack && !touchesWhite) blackArea += region.length;
    else if (touchesWhite && !touchesBlack) whiteArea += region.length;
  }
  return 2 * (blackArea - whiteArea) - 1; // komi = 0.5 -> strictly odd non-zero integer
}

// 8-fold Dihedral D4 board symmetry transform
function transformCoord(idx, sym) {
  let r = (idx / BOARD_N) | 0;
  let c = idx % BOARD_N;
  if (sym & 4) { const t = r; r = c; c = t; }
  if (sym & 1) r = BOARD_N - 1 - r;
  if (sym & 2) c = BOARD_N - 1 - c;
  return r * BOARD_N + c;
}

function transformBoard(board, sym) {
  const out = new Uint8Array(NUM_CELLS);
  for (let i = 0; i < NUM_CELLS; i++) {
    out[transformCoord(i, sym)] = board[i];
  }
  return out;
}

function canonicalBoardKey(board) {
  let best = null;
  for (let sym = 0; sym < 8; sym++) {
    const b = transformBoard(board, sym);
    let s = '';
    for (let i = 0; i < NUM_CELLS; i++) s += b[i];
    if (best === null || s < best) best = s;
  }
  return best;
}

// Map a board coordinate (0..24) or PASS_MOVE (25) onto 10 Golay-24 policy classes:
//   0..8 = 3x3 spatial macro-zones covering the 5x5 board, 9 = Pass
function moveToPolicyZone(move) {
  if (move === PASS_MOVE || move < 0 || move >= NUM_CELLS) return 9;
  const r = (move / BOARD_N) | 0;
  const c = move % BOARD_N;
  const zr = r <= 1 ? 0 : (r === 2 ? 1 : 2);
  const zc = c <= 1 ? 0 : (c === 2 ? 1 : 2);
  return zr * 3 + zc;
}

// ============================================================================
// 2. ADVERSARIAL DUAL-RAY FIBONACCI CSP MOVE ORDERING + EXACT ALPHA-BETA QCSP
// ============================================================================

/**
 * Encodes legal candidate moves into GoldenCSP Fibonacci State Words:
 *   - Occupied / illegal intersections clamped in F_50 Fixed band
 *   - Legal moves sit in F_25 Sampled band with F_2 inhibitory rays derived from
 *     either:
 *       'blind'     : lexicographic order (constant rays)
 *       'heuristic' : tactical capture / save-atari / avoid-self-atari F_2 rays
 *       'neural'    : soft F_2 ray prior from GPU Golay-24 policy alignments + tactical rays
 */
function buildMoveRaysFibonacci(board, player, mode = 'heuristic', neuralZoneAligns = null) {
  const opp = player === BLACK ? WHITE : BLACK;
  const words = new Array(NUM_CELLS + 1);
  const legal = [];

  const useNeural = (mode === 'neural' || mode === 'neural_only') && neuralZoneAligns;
  let maxAlign = -2147483648;
  let minAlign = 2147483647;
  if (useNeural) {
    for (let z = 0; z < 10; z++) {
      if (neuralZoneAligns[z] > maxAlign) maxAlign = neuralZoneAligns[z];
      if (neuralZoneAligns[z] < minAlign) minAlign = neuralZoneAligns[z];
    }
  }
  const alignSpan = Math.max(1, maxAlign - minAlign);

  for (let m = 0; m < NUM_CELLS; m++) {
    if (board[m] !== EMPTY) {
      words[m] = F_A; // F_50 Fixed (occupied)
      continue;
    }
    let ray = 10;
    if (mode === 'blind') {
      ray = m; // Deterministic lexicographic order
    } else if (mode === 'neural_only' && useNeural) {
      // Pure GPU neural policy soft F_2 ray prior (zero hand-crafted Go heuristics)
      const z = moveToPolicyZone(m);
      ray = Math.trunc(((maxAlign - neuralZoneAligns[z]) * 24) / alignSpan);
    } else {
      // Tactical CSP constraints: check if move captures opponent, saves own atari, or commits self-atari
      let capturesOpp = false;
      let putsOppAtari = false;
      let savesOwnAtari = false;
      let emptyNbs = 0;
      let ownNbs = 0;

      for (const nb of NEIGHBORS[m]) {
        const v = board[nb];
        if (v === EMPTY) {
          emptyNbs++;
        } else if (v === opp) {
          const g = inspectChain(board, nb);
          if (g.liberties === 1) capturesOpp = true;
          else if (g.liberties === 2) putsOppAtari = true;
        } else if (v === player) {
          ownNbs++;
          const g = inspectChain(board, nb);
          if (g.liberties === 1) savesOwnAtari = true;
        }
      }

      if (capturesOpp) ray = 0;
      else if (savesOwnAtari) ray = 2;
      else if (putsOppAtari) ray = 4;
      else if (emptyNbs === 0 && ownNbs === NEIGHBORS[m].length) ray = 18; // Avoid filling own true eye
      else if (emptyNbs <= 1 && ownNbs === 0) ray = 15; // Avoid immediate self-atari
      else ray = 8;

      if (mode === 'neural' && useNeural) {
        // Blend pure-integer neural soft F_2 ray prior with tactical constraints
        const z = moveToPolicyZone(m);
        const neuralRay = Math.trunc(((maxAlign - neuralZoneAligns[z]) * 12) / alignSpan);
        ray = ray + neuralRay;
      }
    }
    words[m] = F_B + BigInt(ray) * F_C;
    legal.push({ move: m, ray: Number(words[m] % F_B) });
  }

  // Pass move
  let passRay = mode === 'blind' ? PASS_MOVE : 14;
  if (mode === 'neural_only' && useNeural) {
    passRay = Math.trunc(((maxAlign - neuralZoneAligns[9]) * 24) / alignSpan);
  } else if (mode === 'neural' && useNeural) {
    const neuralPassRay = Math.trunc(((maxAlign - neuralZoneAligns[9]) * 12) / alignSpan);
    passRay = 12 + neuralPassRay;
  }
  words[PASS_MOVE] = F_B + BigInt(passRay) * F_C;
  legal.push({ move: PASS_MOVE, ray: passRay });

  legal.sort((a, b) => (a.ray - b.ray) || (a.move - b.move));
  return { words, orderedMoves: legal.map((x) => x.move) };
}

/**
 * Exact Adversarial Go QCSP / Alpha-Beta Solver with Reversible Captures, Superko,
 * and GHI-safe Transposition Table. Returns exact minimax half-point score (Black perspective),
 * optimal first move, and exact nodes visited.
 */
function solveGoEndgameExact(initBoard, toPlay = BLACK, {
  maxDepth = 9,
  orderMode = 'heuristic',
  rootNeuralAligns = null,
  replyNeuralAligns = null,
  nodeLimit = 1000000
} = {}) {
  const board = new Uint8Array(initBoard);
  const rootHash = computeBoardHash(board, toPlay);
  const history = new Set([rootHash]);
  const tt = new Map();
  let nodes = 0;
  let aborted = false;

  function alphabeta(player, depth, alpha, beta, prevPassed, ply, prevRootMove) {
    nodes++;
    if (nodes > nodeLimit) {
      aborted = true;
      return { score: scoreTrompTaylorHalfPts(board), bestMove: PASS_MOVE, koTainted: true, hadCapture: true };
    }
    if (depth === 0) {
      return { score: scoreTrompTaylorHalfPts(board), bestMove: PASS_MOVE, koTainted: false, hadCapture: false };
    }

    const h = computeBoardHash(board, player);
    const isRoot = ply === 0;
    const plainKey = `${h}_${depth}_${prevPassed ? 1 : 0}`;
    const cached = !isRoot ? tt.get(plainKey) : null;
    if (cached) {
      if (cached.flag === 0) return { score: cached.score, bestMove: cached.bestMove, koTainted: false, hadCapture: false };
      if (cached.flag === 1 && cached.score >= beta) return { score: cached.score, bestMove: cached.bestMove, koTainted: false, hadCapture: false };
      if (cached.flag === 2 && cached.score <= alpha) return { score: cached.score, bestMove: cached.bestMove, koTainted: false, hadCapture: false };
    }

    let alignsHere = null;
    let modeHere = orderMode;
    if (orderMode === 'neural') {
      if (ply === 0 && rootNeuralAligns) {
        modeHere = 'neural';
        alignsHere = rootNeuralAligns;
      } else if (ply === 1 && replyNeuralAligns && replyNeuralAligns.has(prevRootMove)) {
        modeHere = 'neural';
        alignsHere = replyNeuralAligns.get(prevRootMove);
      } else {
        modeHere = 'heuristic';
      }
    } else if (orderMode === 'neural_only') {
      if (ply === 0 && rootNeuralAligns) {
        modeHere = 'neural_only';
        alignsHere = rootNeuralAligns;
      } else if (ply === 1 && replyNeuralAligns && replyNeuralAligns.has(prevRootMove)) {
        modeHere = 'neural_only';
        alignsHere = replyNeuralAligns.get(prevRootMove);
      } else {
        modeHere = 'blind';
      }
    }

    const { orderedMoves } = buildMoveRaysFibonacci(board, player, modeHere, alignsHere);

    const opp = player === BLACK ? WHITE : BLACK;
    const origAlpha = alpha;
    const origBeta = beta;
    let bestMove = PASS_MOVE;
    let bestScore = player === BLACK ? -999999 : 999999;
    let subtreeKoTainted = false;
    let subtreeHadCapture = false;

    for (const m of orderedMoves) {
      let val;
      if (m === PASS_MOVE) {
        if (prevPassed) {
          val = scoreTrompTaylorHalfPts(board);
        } else {
          const child = alphabeta(opp, depth - 1, alpha, beta, true, ply + 1, ply === 0 ? m : prevRootMove);
          val = child.score;
          if (child.koTainted) subtreeKoTainted = true;
          if (child.hadCapture) subtreeHadCapture = true;
        }
      } else {
        const koRef = { hit: false };
        const undo = playMoveReversible(board, m, player, history, koRef);
        if (!undo) {
          if (koRef.hit) subtreeKoTainted = true;
          continue; // Illegal (suicide or Superko)
        }
        if (undo.captured.length > 0) subtreeHadCapture = true;
        const child = alphabeta(opp, depth - 1, alpha, beta, false, ply + 1, ply === 0 ? m : prevRootMove);
        val = child.score;
        if (child.koTainted) subtreeKoTainted = true;
        if (child.hadCapture) subtreeHadCapture = true;
        undoMoveReversible(board, undo, history);
      }

      if (aborted) break;

      if (player === BLACK) {
        if (val > bestScore) {
          bestScore = val;
          bestMove = m;
        }
        if (bestScore > alpha) alpha = bestScore;
      } else {
        if (val < bestScore) {
          bestScore = val;
          bestMove = m;
        }
        if (bestScore < beta) beta = bestScore;
      }
      if (alpha >= beta) break;
    }

    // Provably GHI-free under positional Superko: only capture-free, Ko-untainted subtrees
    // strictly increase stone count and therefore can never collide with any ancestor history.
    if (!aborted && !isRoot && !subtreeKoTainted && !subtreeHadCapture && tt.size < 160000) {
      let flag = 0;
      if (bestScore <= origAlpha) flag = 2;
      else if (bestScore >= origBeta) flag = 1;
      tt.set(plainKey, { score: bestScore, bestMove, flag });
    }
    return { score: bestScore, bestMove, koTainted: subtreeKoTainted, hadCapture: subtreeHadCapture };
  }

  const res = alphabeta(toPlay, maxDepth, -999999, 999999, false, 0, PASS_MOVE);
  return {
    scoreHalfPts: res.score,
    blackWins: res.score > 0,
    bestMove: res.bestMove,
    nodes,
    aborted
  };
}

// ============================================================================
// 3. 28x28 TWO-PLANE SPATIAL ENCODING FOR ALL 4 NUMERAK GPU ARCHITECTURES
// ============================================================================

/**
 * Encodes a 5x5 Go board onto 2 spatially registered 784-bit binary planes:
 *   - Plane 0 (`img`, 28x28): Black stones (4x4 core inside each 5x5 cell) +
 *                             Black-adjacent empty liberties (center pixel dot)
 *   - Plane 1 (`curv`, 4 x 14x14 channels, spatially aligned with `cx >> 1, cy >> 1`
 *     in `deform_2d` and read natively as 784 binary taps by `global_mlp`, `tape_1d`,
 *     and `unified_bm` with zero shader changes):
 *       ch 0 [0..195]   : White stones (2x2 core per 5x5 cell)
 *       ch 1 [196..391] : White stones in Atari (1 liberty -> capturable by Black)
 *       ch 2 [392..587] : Black stones in Atari (1 liberty -> threatened by White)
 *       ch 3 [588..783] : Tactical empty cells (adjacent to Atari or contested liberties)
 */
function encodeGoBoardPlanes28x28(board, label = 0) {
  const pBlack = new Uint8Array(784);
  const pTactical = new Uint8Array(784);

  // Precompute exact chain liberty counts per intersection
  const cellLibs = new Int32Array(NUM_CELLS);
  const visited = new Uint8Array(NUM_CELLS);
  for (let i = 0; i < NUM_CELLS; i++) {
    if (board[i] === EMPTY || visited[i]) continue;
    const grp = inspectChain(board, i);
    for (const s of grp.stones) {
      visited[s] = 1;
      cellLibs[s] = grp.liberties;
    }
  }

  const stamp14 = (ch, r, c) => {
    const y0 = 1 + r * 5;
    const x0 = 1 + c * 5;
    const y14 = (y0 + 1) >> 1; // r=0..4 -> 1, 3, 6, 8, 11 (non-overlapping 2x2 blocks)
    const x14 = (x0 + 1) >> 1;
    const base = ch * 196;
    for (let dy = 0; dy < 2; dy++) {
      for (let dx = 0; dx < 2; dx++) {
        pTactical[base + (y14 + dy) * 14 + (x14 + dx)] = 1;
      }
    }
  };

  for (let r = 0; r < BOARD_N; r++) {
    for (let c = 0; c < BOARD_N; c++) {
      const idx = r * BOARD_N + c;
      const v = board[idx];
      const y0 = 1 + r * 5;
      const x0 = 1 + c * 5;

      if (v === BLACK) {
        // 4x4 core on Plane 0 (28x28)
        for (let dy = 0; dy < 4; dy++) {
          for (let dx = 0; dx < 4; dx++) {
            pBlack[(y0 + dy) * 28 + (x0 + dx)] = 1;
          }
        }
        // Black group in Atari (1 liberty) -> Plane 1 ch 2
        if (cellLibs[idx] === 1) {
          stamp14(2, r, c);
        }
      } else if (v === WHITE) {
        // White stone -> Plane 1 ch 0
        stamp14(0, r, c);
        // White group in Atari (1 liberty -> immediate Black capture) -> Plane 1 ch 1
        if (cellLibs[idx] === 1) {
          stamp14(1, r, c);
        }
      } else {
        // Empty intersection: mark Black-adjacent liberty on Plane 0 and tactical hotspots on Plane 1 ch 3
        let adjBlack = false;
        let adjWhite = false;
        let adjAtari = false;
        for (const nb of NEIGHBORS[idx]) {
          if (board[nb] === BLACK) {
            adjBlack = true;
            if (cellLibs[nb] === 1) adjAtari = true;
          } else if (board[nb] === WHITE) {
            adjWhite = true;
            if (cellLibs[nb] === 1) adjAtari = true;
          }
        }
        if (adjBlack) pBlack[(y0 + 2) * 28 + (x0 + 2)] = 1;
        if (adjAtari || (adjBlack && adjWhite)) {
          stamp14(3, r, c);
        }
      }
    }
  }

  return {
    img: pBlack,
    curv: pTactical,
    aux: null,
    planes: [pBlack, pTactical],
    label
  };
}

// Map exact Tromp-Taylor half-point score (strictly odd integer) onto 10 symmetric classes:
//   0..4 = White wins (<= -17 .. -1), 5..9 = Black wins (+1 .. >= +17)
function scoreHalfPtsToClass10(halfPts) {
  if (halfPts < 0) {
    if (halfPts <= -17) return 0;
    if (halfPts <= -11) return 1;
    if (halfPts <= -7) return 2;
    if (halfPts <= -3) return 3;
    return 4; // -1
  }
  if (halfPts <= 1) return 5; // +1
  if (halfPts <= 5) return 6;
  if (halfPts <= 11) return 7;
  if (halfPts <= 17) return 8;
  return 9;
}

// ============================================================================
// 4. GENERATE LEAK-FREE 5x5 GO TACTICAL ENDGAME DATASET
// ============================================================================

function generateGoEndgamePositions(targetCount, { minEmpties = 6, maxEmpties = 7, seed = 2026 } = {}) {
  const rng = new GoldenIntRNG(seed);
  const seenCanon = new Set();
  const records = [];
  let reversibleChecks = 0;

  let attempts = 0;
  while (records.length < targetCount && attempts < targetCount * 40) {
    attempts++;
    const board = new Uint8Array(NUM_CELLS);
    const history = new Set([computeBoardHash(board, BLACK)]);
    let player = BLACK;
    const targetMoves = 18 + rng.nextMod(5); // 18..22 semi-tactical playout plies

    for (let ply = 0; ply < targetMoves; ply++) {
      const empties = [];
      for (let i = 0; i < NUM_CELLS; i++) if (board[i] === EMPTY) empties.push(i);
      if (empties.length <= minEmpties) break;

      // Semi-tactical playout: 70% choose tactical heuristic top-4 move, 30% random legal move
      let chosen = PASS_MOVE;
      if (rng.nextMod(10) < 7) {
        const { orderedMoves } = buildMoveRaysFibonacci(board, player, 'heuristic');
        const pool = orderedMoves.filter((m) => m !== PASS_MOVE).slice(0, 5);
        for (let t = 0; t < pool.length; t++) {
          const cand = pool[rng.nextMod(pool.length)];
          const snapBefore = new Uint8Array(board);
          const undo = playMoveReversible(board, cand, player, history);
          if (undo) {
            // Verify reversible capture undo on first 50 capture events
            if (undo.captured.length > 0 && reversibleChecks < 50) {
              undoMoveReversible(board, undo, history);
              for (let k = 0; k < NUM_CELLS; k++) {
                assert.equal(board[k], snapBefore[k], 'Reversible capture undo mismatch');
              }
              playMoveReversible(board, cand, player, history);
              reversibleChecks++;
            }
            chosen = cand;
            break;
          }
        }
      }
      if (chosen === PASS_MOVE) {
        for (let t = 0; t < 8; t++) {
          const cand = empties[rng.nextMod(empties.length)];
          const undo = playMoveReversible(board, cand, player, history);
          if (undo) { chosen = cand; break; }
        }
      }
      player = player === BLACK ? WHITE : BLACK;
    }

    let emptyCount = 0;
    for (let i = 0; i < NUM_CELLS; i++) if (board[i] === EMPTY) emptyCount++;
    if (emptyCount < minEmpties || emptyCount > maxEmpties) continue;

    // Normalize perspective so it is ALWAYS Black to play
    if (player === WHITE) {
      for (let i = 0; i < NUM_CELLS; i++) {
        if (board[i] === BLACK) board[i] = WHITE;
        else if (board[i] === WHITE) board[i] = BLACK;
      }
      player = BLACK;
    }

    const canon = canonicalBoardKey(board);
    if (seenCanon.has(canon)) continue;
    seenCanon.add(canon);

    // Solve to 100% exact minimax ground truth
    const exact = solveGoEndgameExact(board, BLACK, { maxDepth: emptyCount + 2, orderMode: 'heuristic', nodeLimit: 120000 });
    if (exact.aborted) continue;

    records.push({
      board: new Uint8Array(board),
      emptyCount,
      scoreHalfPts: exact.scoreHalfPts,
      blackWins: exact.blackWins,
      valClass10: scoreHalfPtsToClass10(exact.scoreHalfPts),
      bestMove: exact.bestMove,
      policyZone10: moveToPolicyZone(exact.bestMove),
      exactNodes: exact.nodes
    });
  }

  return { records, reversibleChecks };
}

function buildSplitsFromRecords(records, labelField, { trainBaseN, valN, testN }) {
  const trainBase = records.slice(0, trainBaseN);
  const valBase = records.slice(trainBaseN, trainBaseN + valN);
  const testBase = records.slice(trainBaseN + valN, trainBaseN + valN + testN);

  // 8-fold D4 dihedral augmentation strictly on training split (zero val/test leakage)
  const train = [];
  const classCounts = new Int32Array(10);
  for (const rec of trainBase) {
    for (let sym = 0; sym < 8; sym++) {
      const bSym = transformBoard(rec.board, sym);
      let lbl = rec[labelField];
      if (labelField === 'policyZone10' && rec.bestMove !== PASS_MOVE) {
        lbl = moveToPolicyZone(transformCoord(rec.bestMove, sym));
      }
      train.push(encodeGoBoardPlanes28x28(bSym, lbl));
      classCounts[lbl]++;
    }
  }

  // Ensure every class 0..9 has >= 2 examples so 10-class Golay-24 BM never encounters an empty specialist
  for (let c = 0; c < 10; c++) {
    if (classCounts[c] === 0) {
      // Find closest populated class sample as fallback anchor
      let donor = train[0];
      let bestDist = 99;
      for (const s of train) {
        const d = Math.abs(s.label - c);
        if (d < bestDist) { bestDist = d; donor = s; }
      }
      train.push({ ...donor, label: c });
      classCounts[c] = 1;
    }
  }

  const val = valBase.map((rec) => encodeGoBoardPlanes28x28(rec.board, rec[labelField]));
  const test = testBase.map((rec) => encodeGoBoardPlanes28x28(rec.board, rec[labelField]));
  return { train, val, test, testRecords: testBase, classCounts };
}

// Compute pure-integer class alignments from Golay-24 shotsFlat [N * 24]
function decodeShotsToClassScores(engine, shotsFlat, sampleIdx) {
  const base = sampleIdx * 24;
  const aligns = new Int32Array(10);
  const bits24 = new Uint8Array(24);
  for (let d = 0; d < 24; d++) bits24[d] = shotsFlat[base + d] >= 0 ? 1 : 0;
  const golay = engine.codebook.decodeBits(bits24);

  let bestC = 0;
  let bestA = -2147483648;
  let secondA = -2147483648;
  for (let c = 0; c < 10; c++) {
    const cb = engine.codebook.encodeClass(c);
    let al = 0;
    for (let d = 0; d < 24; d++) al += cb[d] === 1 ? shotsFlat[base + d] : -shotsFlat[base + d];
    aligns[c] = al;
    if (al > bestA) { secondA = bestA; bestA = al; bestC = c; }
    else if (al > secondA) { secondA = al; }
  }

  // Soft Black-Win vs White-Win aggregate score from classes 5..9 vs 0..4
  let maxB = -2147483648;
  let maxW = -2147483648;
  for (let c = 0; c < 5; c++) if (aligns[c] > maxW) maxW = aligns[c];
  for (let c = 5; c < 10; c++) if (aligns[c] > maxB) maxB = aligns[c];
  const predBlackWins = maxB >= maxW;
  const winMargin = Math.abs(maxB - maxW);

  return {
    aligns,
    bestC,
    margin: Math.max(0, bestA - secondA),
    predBlackWins,
    winMargin,
    eccValid: Boolean(golay.ok),
    eccClass: golay.classId,
    errorsCorrected: golay.errorsCorrected
  };
}

function summarizeValueEval(engine, evalRes, testRecords) {
  const N = testRecords.length;
  let winCorrect = 0;
  let exact10 = 0;
  let within1 = 0;
  let eccCov = 0;
  let eccWinCorrect = 0;
  for (let i = 0; i < N; i++) {
    const dec = decodeShotsToClassScores(engine, evalRes.shotsFlat, i);
    const rec = testRecords[i];
    if (dec.predBlackWins === rec.blackWins) winCorrect++;
    if (dec.bestC === rec.valClass10) exact10++;
    if (Math.abs(dec.bestC - rec.valClass10) <= 1) within1++;
    if (dec.eccValid && dec.eccClass >= 0) {
      eccCov++;
      if ((dec.eccClass >= 5) === rec.blackWins) eccWinCorrect++;
    }
  }
  return {
    winAcc: +((winCorrect * 100) / N).toFixed(2),
    exact10Acc: +((exact10 * 100) / N).toFixed(2),
    within1Acc: +((within1 * 100) / N).toFixed(2),
    eccCov: +((eccCov * 100) / N).toFixed(1),
    eccWinAcc: eccCov > 0 ? +((eccWinCorrect * 100) / eccCov).toFixed(2) : 0
  };
}

function summarizePolicyEval(engine, evalRes, testRecords) {
  const N = testRecords.length;
  let top1 = 0;
  let top3 = 0;
  const allAligns = [];
  for (let i = 0; i < N; i++) {
    const dec = decodeShotsToClassScores(engine, evalRes.shotsFlat, i);
    allAligns.push(dec.aligns);
    const trueZone = testRecords[i].policyZone10;
    const order = Array.from({ length: 10 }, (_, z) => z).sort((a, b) => dec.aligns[b] - dec.aligns[a]);
    if (order[0] === trueZone) top1++;
    if (order.slice(0, 3).includes(trueZone)) top3++;
  }
  return {
    top1Acc: +((top1 * 100) / N).toFixed(2),
    top3Acc: +((top3 * 100) / N).toFixed(2),
    allAligns
  };
}

// ============================================================================
// 5. SECTION 2 wg_pc PONDERING VM PROCESS FOR DUAL-ECC GO GATING
// ============================================================================

class GoPonderStepProcess extends Process {
  constructor() {
    super('GoPonderStepProcess');
    this.is_intra_op_parallel = true;
  }
  getResources() {
    return {
      bindings: [
        { name: 'depth_in', role: 'input', access: 'read', dataType: 'array<u32>', is_batched: true, size: 1 },
        { name: 'depth_out', role: 'output', access: 'read_write', dataType: 'array<u32>', is_batched: true, size: 1 }
      ],
      libs: []
    };
  }
  getExecutionWGSL(rm) {
    return `
    if (thread_idx == 0u) {
        let d = HEAP[${rm.get('depth_in')}];
        HEAP[${rm.get('depth_out')}] = d + 1u;
        for (var li = 1u; li < LIMB_COUNT; li = li + 1u) {
            HEAP[${rm.get('depth_out')} + li] = 0u;
        }
    }
    workgroupBarrier();
`;
  }
}

function packMWNBatch(values, limbCount = 4) {
  const out = new Uint32Array(values.length * limbCount);
  for (let j = 0; j < values.length; j++) {
    let v = BigInt(values[j]);
    for (let i = 0; i < limbCount; i++) {
      out[j * limbCount + i] = Number(v & 0xFFFFFFFFn);
      v >>= 32n;
    }
  }
  return out;
}

function unpackMWN(slice) {
  let v = 0n;
  for (let i = slice.length - 1; i >= 0; i--) v = (v << 32n) | BigInt(slice[i] >>> 0);
  return v;
}

// ============================================================================
// 6. MAIN 4-STAGE LIVE METAL WEBGPU EXPERIMENT
// ============================================================================

async function runLab() {
  console.log('=== Numerak Full-Stack Neuro-Symbolic 5x5 Go & Dynamic CSP Lab (Live WebGPU) ===');
  const runtime = await getOrInitRuntime();

  // ---------------------------------------------------------------------------
  // STAGE 1: Generate Leak-Free Exact 5x5 Go Tactical Endgames
  // ---------------------------------------------------------------------------
  const tGen = performance.now();
  const { records, reversibleChecks } = generateGoEndgamePositions(420, {
    minEmpties: 6,
    maxEmpties: 7,
    seed: 2026
  });
  const genMs = (performance.now() - tGen).toFixed(0);
  assert.ok(records.length >= 380, `Expected >= 380 unique Go endgames, got ${records.length}`);
  const blackWinRate = ((records.filter((r) => r.blackWins).length * 100) / records.length).toFixed(1);
  console.log(`[STAGE 1] Solved ${records.length} canonical-unique 5x5 Go endgames (6-7 empties) in ${genMs} ms | Black wins=${blackWinRate}% | Reversible capture undo verified=${reversibleChecks}x`);

  const valSplits = buildSplitsFromRecords(records, 'valClass10', { trainBaseN: 280, valN: 60, testN: 80 });
  const polSplits = buildSplitsFromRecords(records, 'policyZone10', { trainBaseN: 280, valN: 60, testN: 80 });
  console.log(`  Splits (D4 leak-free): Train=${valSplits.train.length} (280 x 8 sym) | Val=${valSplits.val.length} | Held-out Test=${valSplits.test.length}`);

  // ---------------------------------------------------------------------------
  // STAGE 2: Penrose Architecture Shootout on 10-Class Go Tactical Value
  //          (All 4 Engine Families + 4-Head Pisano-RoPE A/B + Golay-24 Fusion)
  // ---------------------------------------------------------------------------
  console.log('\n[STAGE 2] Penrose Architecture Shootout on 5x5 Go Tactical Value (Pure-Integer WebGPU):');
  const hostEngine = new GoldenNeuralWebGPUEngine(runtime.device);
  await hostEngine.initPipelines();

  const speciesConfigs = [
    {
      name: 'deform2d_c24_4H_RoPE',
      epochs: 12,
      cfg: {
        ...DEFAULT_GPU_CONFIG,
        arch: 'deform_2d', outputHeadMode: 'golay24', useCurvature: true,
        numLayers: 2, tokenChannels: 24, hiddenDim2: 256,
        enableKanQkv: true, kanBeforeDeform: true, kanBetweenLayers: true,
        kanMultiHeadRope: true, maxCenterDisp: 6,
        batchSize: 64, stepCapL1: 3, stepCapL2: 2,
        gradDivL1Ord: 15, gradDivL2Ord: 15, targetMarginOrd: 15,
        dirtySlots: 8, maxWeightOrd: 10, scheduleMode: 'fwht_hybrid', seed: 1597
      }
    },
    {
      name: 'deform2d_c24_1H_Legacy',
      epochs: 12,
      cfg: {
        ...DEFAULT_GPU_CONFIG,
        arch: 'deform_2d', outputHeadMode: 'golay24', useCurvature: true,
        numLayers: 2, tokenChannels: 24, hiddenDim2: 256,
        enableKanQkv: true, kanBeforeDeform: true, kanBetweenLayers: true,
        kanMultiHeadRope: false, maxCenterDisp: 6,
        batchSize: 64, stepCapL1: 3, stepCapL2: 2,
        gradDivL1Ord: 15, gradDivL2Ord: 15, targetMarginOrd: 15,
        dirtySlots: 8, maxWeightOrd: 10, scheduleMode: 'fwht_hybrid', seed: 1597
      }
    },
    {
      name: 'mlp2_384x256_4H_RoPE',
      epochs: 12,
      cfg: {
        ...DEFAULT_GPU_CONFIG,
        arch: 'global_mlp', outputHeadMode: 'golay24', useCurvature: true,
        numLayers: 2, hiddenDim: 384, hiddenDim2: 256,
        enableKanQkv: true, kanBetweenLayers: true, kanMultiHeadRope: true,
        batchSize: 64, stepCapL1: 3, stepCapL2: 2,
        gradDivL1Ord: 15, gradDivL2Ord: 15, targetMarginOrd: 15,
        dirtySlots: 8, maxWeightOrd: 10, scheduleMode: 'fwht_hybrid', seed: 1597
      }
    },
    {
      name: 'tape1d_384x256_offsets',
      epochs: 12,
      cfg: {
        ...DEFAULT_GPU_CONFIG,
        arch: 'tape_1d', outputHeadMode: 'golay24', useCurvature: true,
        numLayers: 2, hiddenDim: 384, hiddenDim2: 256,
        tapeStride: 392, learnOffsets: true, maxOffsetDisp: 16,
        enableKanQkv: true, kanBetweenLayers: true, kanMultiHeadRope: true,
        batchSize: 64, stepCapL1: 3, stepCapL2: 2,
        gradDivL1Ord: 15, gradDivL2Ord: 15, targetMarginOrd: 15,
        dirtySlots: 8, maxWeightOrd: 10, scheduleMode: 'fwht_hybrid', seed: 1597
      }
    },
    {
      name: 'sculpted_bm_3136',
      epochs: 8,
      cfg: {
        ...DEFAULT_GPU_CONFIG,
        arch: 'unified_bm', outputHeadMode: 'golay24', useCurvature: true,
        bmHiddenSize: 3136, bmTrainable: true, bmTrainKan: true, bmQuantumConserve: true,
        batchSize: 128, bmGradDivWOrd: 6, bmGradDivGainOrd: 9, bmMarginOrd: 15, seed: 1597
      }
    }
  ];

  const valRecords = records.slice(280, 340);
  const trainedModels = [];
  for (const spec of speciesConfigs) {
    const eng = new GoldenNeuralWebGPUEngine(runtime.device, {}, hostEngine);
    eng.setup(valSplits.train, valSplits.val, valSplits.test, spec.cfg);
    const t0 = performance.now();
    let bestValWin = -1;
    let bestSnap = null;
    for (let ep = 1; ep <= spec.epochs; ep++) {
      await eng.trainEpoch(ep, { totalEpochs: spec.epochs });
      const evVal = await eng.evaluate('val');
      const vSum = summarizeValueEval(eng, evVal, valRecords);
      if (vSum.winAcc >= bestValWin) {
        bestValWin = vSum.winAcc;
        if (bestSnap) bestSnap.destroy();
        bestSnap = await eng.withdrawStateToArena();
      }
    }
    await eng.insertStateFromArena(bestSnap, spec.cfg);
    const valEv = await eng.evaluate('val');
    const testEv = await eng.evaluate('test');
    const summary = summarizeValueEval(eng, testEv, valSplits.testRecords);
    const wallSec = ((performance.now() - t0) / 1000).toFixed(2);
    console.log(
      `  ${spec.name.padEnd(24)} | Win/Loss=${summary.winAcc.toFixed(1)}% (Val ${bestValWin.toFixed(1)}%) | ` +
      `±1-Bin=${summary.within1Acc.toFixed(1)}% | Exact10=${summary.exact10Acc.toFixed(1)}% | ` +
      `ECC-Win=${summary.eccWinAcc.toFixed(1)}% (${summary.eccCov}% cov) | ${wallSec} s`
    );
    trainedModels.push({ name: spec.name, arch: spec.cfg.arch, bestValWin, summary, valEv, testEv });
    bestSnap.destroy();
    eng.destroy();
  }

  // Strictly Val-ranked Multi-Family Ensemble (1 best per distinct neural family: deform_2d, global_mlp, tape_1d)
  const neuralByVal = trainedModels
    .filter((m) => m.arch !== 'unified_bm')
    .sort((a, b) => b.bestValWin - a.bestValWin);
  const bmModel = trainedModels.find((m) => m.arch === 'unified_bm');

  const ensMembers = [];
  const seenArch = new Set();
  for (const m of neuralByVal) {
    if (!seenArch.has(m.arch)) {
      seenArch.add(m.arch);
      ensMembers.push(m);
    }
  }
  const fibW = [1597, 987, 610]; // F_17, F_16, F_15 pure-integer Golden weights

  const combineShotsGolay = (splitKey, count) => {
    const out = new Int32Array(count * 24);
    for (let k = 0; k < ensMembers.length; k++) {
      const sh = ensMembers[k][splitKey].shotsFlat;
      const w = fibW[k] || 377;
      for (let s = 0; s < count; s++) {
        const base = s * 24;
        let maxA = 1;
        for (let d = 0; d < 24; d++) { const v = Math.abs(sh[base + d]); if (v > maxA) maxA = v; }
        let shift = 0;
        while ((maxA >> shift) > 65536) shift++;
        const denom = Math.max(1, maxA >> shift);
        for (let d = 0; d < 24; d++) {
          out[base + d] = (out[base + d] + Math.trunc(((sh[base + d] >> shift) * w) / denom)) | 0;
        }
      }
    }
    return out;
  };

  hostEngine.config.outputHeadMode = 'golay24';
  hostEngine.config.golayEccEnabled = true;

  const N_VAL = valSplits.val.length;
  const N_TEST = valSplits.test.length;
  const ensValShots = combineShotsGolay('valEv', N_VAL);
  const ensShots = combineShotsGolay('testEv', N_TEST);

  const ensSummary = summarizeValueEval(hostEngine, { shotsFlat: ensShots }, valSplits.testRecords);
  const dualValGpu = await hostEngine.fuseDualBrainGolayGPU(
    bmModel.valEv,
    { shotsFlat: ensValShots },
    valSplits.val,
    { bmWeightOrd: 15, mlpWeightOrd: 17, disagreeBoost: 2 }
  );
  const dualGpu = await hostEngine.fuseDualBrainGolayGPU(
    bmModel.testEv,
    { shotsFlat: ensShots },
    valSplits.test,
    { bmWeightOrd: 15, mlpWeightOrd: 17, disagreeBoost: 2 }
  );
  const dualSummary = summarizeValueEval(hostEngine, { shotsFlat: dualGpu.fusedShotsFlat }, valSplits.testRecords);
  console.log(
    `  ${'3-Family Neural Ens'.padEnd(24)} | Win/Loss=${ensSummary.winAcc.toFixed(1)}% | ±1-Bin=${ensSummary.within1Acc.toFixed(1)}% | ECC-Win=${ensSummary.eccWinAcc.toFixed(1)}% (${ensSummary.eccCov}% cov)`
  );
  console.log(
    `  ${'4-Family Dual-Brain'.padEnd(24)} | Win/Loss=${dualSummary.winAcc.toFixed(1)}% | ±1-Bin=${dualSummary.within1Acc.toFixed(1)}% | ECC-Win=${dualSummary.eccWinAcc.toFixed(1)}% (${dualSummary.eccCov}% cov)`
  );

  // Calibrate two OP_JZ_SYNDROME_CLEAN margin thresholds strictly on Validation split (zero Test leakage):
  //   - Conservative (100% Val precision on clean Dual-ECC positions -> compensates for Val checkpoint optimism)
  //   - High-Throughput (>= 94% Val precision on clean Dual-ECC positions)
  const valCleanMargins = [];
  for (let i = 0; i < N_VAL; i++) {
    const dEns = decodeShotsToClassScores(hostEngine, ensValShots, i);
    const dBm = decodeShotsToClassScores(hostEngine, bmModel.valEv.shotsFlat, i);
    const dFused = decodeShotsToClassScores(hostEngine, dualValGpu.fusedShotsFlat, i);
    const cleanEcc = dFused.eccValid && dEns.eccValid && (dEns.predBlackWins === dBm.predBlackWins);
    if (cleanEcc) {
      valCleanMargins.push({ margin: dEns.winMargin, ok: dFused.predBlackWins === valRecords[i].blackWins });
    }
  }
  valCleanMargins.sort((a, b) => b.margin - a.margin);
  let conservativeMinMargin = valCleanMargins.length > 0 ? valCleanMargins[0].margin : 12000;
  let throughputMinMargin = conservativeMinMargin;
  let runningOk = 0;
  for (let k = 0; k < valCleanMargins.length; k++) {
    if (valCleanMargins[k].ok) runningOk++;
    const prec = runningOk / (k + 1);
    if (runningOk === k + 1) {
      conservativeMinMargin = valCleanMargins[k].margin;
    }
    if (k + 1 >= 10 && prec >= 0.94) {
      throughputMinMargin = valCleanMargins[k].margin;
    }
  }

  // ---------------------------------------------------------------------------
  // STAGE 3: Train 10-Class Spatial Zone Move Policy Prior + 2-Ply GPU Batching
  // ---------------------------------------------------------------------------
  console.log('\n[STAGE 3] Training 10-Class Go Move-Ordering Policy (3x3 Spatial Zones + Pass):');
  const policyCfg = {
    ...DEFAULT_GPU_CONFIG,
    arch: 'global_mlp', outputHeadMode: 'golay24', useCurvature: true,
    numLayers: 2, hiddenDim: 384, hiddenDim2: 256,
    enableKanQkv: true, kanBetweenLayers: true, kanMultiHeadRope: true,
    batchSize: 64, stepCapL1: 3, stepCapL2: 2,
    gradDivL1Ord: 15, gradDivL2Ord: 15, targetMarginOrd: 15,
    dirtySlots: 8, maxWeightOrd: 10, scheduleMode: 'fwht_hybrid', seed: 2026
  };
  const polEng = new GoldenNeuralWebGPUEngine(runtime.device, {}, hostEngine);
  polEng.setup(polSplits.train, polSplits.val, polSplits.test, policyCfg);
  let bestPolValScore = -1;
  let bestPolSnap = null;
  for (let ep = 1; ep <= 14; ep++) {
    await polEng.trainEpoch(ep, { totalEpochs: 14 });
    const evVal = await polEng.evaluate('val');
    const vPol = summarizePolicyEval(polEng, evVal, valRecords);
    const combo = vPol.top1Acc * 2 + vPol.top3Acc;
    if (combo >= bestPolValScore) {
      bestPolValScore = combo;
      if (bestPolSnap) bestPolSnap.destroy();
      bestPolSnap = await polEng.withdrawStateToArena();
    }
  }
  await polEng.insertStateFromArena(bestPolSnap, policyCfg);
  bestPolSnap.destroy();

  const polTestEv = await polEng.evaluate('test');
  const polSummary = summarizePolicyEval(polEng, polTestEv, polSplits.testRecords);
  console.log(`  Policy Zone Hit Rate on ${N_TEST} unseen Go endgames: Top-1=${polSummary.top1Acc}% | Top-3=${polSummary.top3Acc}% (random Top-1=10.0%, Top-3=30.0%)`);

  // Batch-evaluate all depth-1 opponent reply states (color-flipped to Black-to-play) in ONE Metal GPU pass
  const replyPrepared = [];
  const replyMeta = [];
  for (let i = 0; i < N_TEST; i++) {
    const rec = valSplits.testRecords[i];
    const b = new Uint8Array(rec.board);
    const hist = new Set([computeBoardHash(b, BLACK)]);
    for (let m = 0; m <= PASS_MOVE; m++) {
      let undo = null;
      if (m !== PASS_MOVE) {
        undo = playMoveReversible(b, m, BLACK, hist);
        if (!undo) continue;
      }
      // Flip perspective so White-to-play becomes Black-to-play for symmetric policy net
      const flipped = new Uint8Array(NUM_CELLS);
      for (let c = 0; c < NUM_CELLS; c++) {
        flipped[c] = b[c] === BLACK ? WHITE : (b[c] === WHITE ? BLACK : EMPTY);
      }
      replyPrepared.push(encodeGoBoardPlanes28x28(flipped, 0));
      replyMeta.push({ posIdx: i, rootMove: m });
      if (undo) undoMoveReversible(b, undo, hist);
    }
  }
  const tReplyGpu = performance.now();
  polEng.swapDatasetTile(polSplits.train, replyPrepared, polSplits.test);
  const replyEv = await polEng.evaluate('val');
  const replyGpuMs = (performance.now() - tReplyGpu).toFixed(1);
  const replyAlignMaps = Array.from({ length: N_TEST }, () => new Map());
  for (let k = 0; k < replyMeta.length; k++) {
    const dec = decodeShotsToClassScores(polEng, replyEv.shotsFlat, k);
    replyAlignMaps[replyMeta[k].posIdx].set(replyMeta[k].rootMove, dec.aligns);
  }
  console.log(`  2-Ply Opponent-Reply GPU Batch: ${replyPrepared.length} color-flipped child boards evaluated in ${replyGpuMs} ms on Metal`);
  polEng.destroy();

  // ---------------------------------------------------------------------------
  // STAGE 4: Exact Adversarial QCSP Speedup + Section 2 wg_pc Pondering VM Hybrid
  // ---------------------------------------------------------------------------
  console.log('\n[STAGE 4] Adversarial Go QCSP Search Speedup & Section 2 wg_pc Pondering VM:');

  let nodesBlind = 0;
  let nodesNeuralOnly = 0;
  let nodesHeuristic = 0;
  let nodesNeuralExact = 0;
  let exactBlind = 0;
  let exactNeuralOnly = 0;
  let exactHeur = 0;
  let exactNeural = 0;
  const perPosNeuralNodes = new Int32Array(N_TEST);

  for (let i = 0; i < N_TEST; i++) {
    const rec = valSplits.testRecords[i];
    const maxD = rec.emptyCount + 2;
    const rBlind = solveGoEndgameExact(rec.board, BLACK, { maxDepth: maxD, orderMode: 'blind', nodeLimit: 2000000 });
    const rNeuralOnly = solveGoEndgameExact(rec.board, BLACK, {
      maxDepth: maxD,
      orderMode: 'neural_only',
      rootNeuralAligns: polSummary.allAligns[i],
      replyNeuralAligns: replyAlignMaps[i],
      nodeLimit: 2000000
    });
    const rHeur = solveGoEndgameExact(rec.board, BLACK, { maxDepth: maxD, orderMode: 'heuristic', nodeLimit: 2000000 });
    const rNeural = solveGoEndgameExact(rec.board, BLACK, {
      maxDepth: maxD,
      orderMode: 'neural',
      rootNeuralAligns: polSummary.allAligns[i],
      replyNeuralAligns: replyAlignMaps[i],
      nodeLimit: 2000000
    });

    assert.equal(rBlind.aborted, false, `Blind solver aborted on test position ${i}`);
    assert.equal(rNeuralOnly.aborted, false, `Neural-only solver aborted on test position ${i}`);
    assert.equal(rHeur.aborted, false, `Heuristic solver aborted on test position ${i}`);
    assert.equal(rNeural.aborted, false, `Neuro-symbolic solver aborted on test position ${i}`);

    nodesBlind += rBlind.nodes;
    nodesNeuralOnly += rNeuralOnly.nodes;
    nodesHeuristic += rHeur.nodes;
    nodesNeuralExact += rNeural.nodes;
    perPosNeuralNodes[i] = rNeural.nodes;

    if (rBlind.scoreHalfPts === rec.scoreHalfPts) exactBlind++;
    if (rNeuralOnly.scoreHalfPts === rec.scoreHalfPts) exactNeuralOnly++;
    if (rHeur.scoreHalfPts === rec.scoreHalfPts) exactHeur++;
    if (rNeural.scoreHalfPts === rec.scoreHalfPts) exactNeural++;
  }

  // Run Section 2 NumerakEngineV2 wg_pc Pondering VM (`OP_JZ_SYNDROME_CLEAN`) across all 80 held-out Go positions.
  // Both margin thresholds are calibrated strictly on the Validation split (zero Test leakage).
  processRegistry.register('GoPonderStepProcess', GoPonderStepProcess);
  const vmEngine = new NumerakEngineV2(runtime, { limbCount: 4, maxBins: 16, maxVmTicks: 512 });

  const synArr = new Array(N_TEST);
  const marArr = new Array(N_TEST);
  const dualPredWin = new Array(N_TEST);

  for (let i = 0; i < N_TEST; i++) {
    const dEns = decodeShotsToClassScores(hostEngine, ensShots, i);
    const dBm = decodeShotsToClassScores(hostEngine, bmModel.testEv.shotsFlat, i);
    const dFused = decodeShotsToClassScores(hostEngine, dualGpu.fusedShotsFlat, i);
    const agreeWin = dEns.predBlackWins === dBm.predBlackWins;
    const cleanEcc = dFused.eccValid && dEns.eccValid && agreeWin;
    synArr[i] = cleanEcc ? 0n : 1n;
    marArr[i] = BigInt(Math.max(0, dEns.winMargin));
    dualPredWin[i] = dFused.predBlackWins;
  }

  const runPonderingGate = async (minMargin) => {
    const ponderGraph = [
      { id: 'cap', op: 'OP_LOOP_INIT', reg: 0, count: 4 },
      {
        id: 'gate',
        op: 'OP_JZ_SYNDROME_CLEAN',
        syndromeVar: 'go_syndrome',
        marginVar: 'go_margin',
        minMargin,
        target: 'halt_fast',
        tickOut: 'vm_ticks'
      },
      { id: 'ponder_step', process: 'GoPonderStepProcess', inputs: ['ponder_depth'], outputs: ['ponder_depth'] },
      { id: 'loop_back', op: 'OP_LOOP_DEC_JNZ', reg: 0, target: 'gate' },
      { id: 'store_deep', op: 'OP_STORE_TICKS', out: 'vm_ticks' },
      { id: 'halt_fast', op: 'OP_HALT' }
    ];
    const vmInputs = {
      go_syndrome: packMWNBatch(synArr, 4),
      go_margin: packMWNBatch(marArr, 4),
      ponder_depth: packMWNBatch(new Array(N_TEST).fill(0n), 4),
      vm_ticks: packMWNBatch(new Array(N_TEST).fill(0n), 4)
    };
    const vmRes = await new Promise((resolve, reject) => {
      const jid = vmEngine.exec(ponderGraph, vmInputs, 'ponder_depth', N_TEST, true);
      vmEngine.on(jid, (err, res) => (err ? reject(err) : resolve({ jid, res })));
    });
    const cachedVm = vmEngine.jobCache.get(vmRes.jid);
    const tickInfo = vmRes.res.heapMap.get('vm_ticks');
    let fastHaltedCount = 0;
    let fastHaltedCorrect = 0;
    let fastHaltedTicksSum = 0;
    let escalatedCount = 0;
    let escalatedTicksSum = 0;
    let hybridWinCorrect = 0;
    let nodesHybrid = 0;

    for (let i = 0; i < N_TEST; i++) {
      const depth = Number(unpackMWN(vmRes.res[i].ponder_depth));
      const tickOff = i * cachedVm.totalHeapPerJob + tickInfo.heap_index * 4;
      const ticks = Number(unpackMWN(vmRes.res.fullHeap.slice(tickOff, tickOff + 4)));
      const rec = valSplits.testRecords[i];

      if (depth === 0) {
        fastHaltedCount++;
        fastHaltedTicksSum += ticks;
        if (dualPredWin[i] === rec.blackWins) {
          fastHaltedCorrect++;
          hybridWinCorrect++;
        }
      } else {
        escalatedCount++;
        escalatedTicksSum += ticks;
        nodesHybrid += perPosNeuralNodes[i];
        hybridWinCorrect++;
      }
    }
    return {
      minMargin,
      fastHaltedCount,
      fastPct: ((fastHaltedCount * 100) / N_TEST).toFixed(1),
      fastPrec: fastHaltedCount > 0 ? ((fastHaltedCorrect * 100) / fastHaltedCount).toFixed(1) : '0.0',
      fastTicks: (fastHaltedTicksSum / Math.max(1, fastHaltedCount)).toFixed(1),
      escalatedCount,
      escTicks: (escalatedTicksSum / Math.max(1, escalatedCount)).toFixed(1),
      hybridAcc: ((hybridWinCorrect * 100) / N_TEST).toFixed(2),
      nodesHybrid,
      hybridRed: (nodesBlind / Math.max(1, nodesHybrid)).toFixed(2)
    };
  };

  // Pure-integer 5/4 safety headroom above 100%-Val boundary to offset validation checkpoint optimism
  const strictMargin = Math.trunc((conservativeMinMargin * 5) / 4);
  const gateStrict = await runPonderingGate(strictMargin);
  const gateFast = await runPonderingGate(throughputMinMargin);

  const neuralOnlyRed = (nodesBlind / Math.max(1, nodesNeuralOnly)).toFixed(2);
  const heurRed = (nodesBlind / Math.max(1, nodesHeuristic)).toFixed(2);
  const neuralRed = (nodesBlind / Math.max(1, nodesNeuralExact)).toFixed(2);

  console.log(`  Mode 1 (Blind QCSP, 100% exact):                ${nodesBlind.toLocaleString().padStart(9)} nodes (1.00x baseline | exact=${exactBlind}/${N_TEST})`);
  console.log(`  Mode 2 (Pure 2-Ply GPU Neural Policy, exact):   ${nodesNeuralOnly.toLocaleString().padStart(9)} nodes (${neuralOnlyRed}x fewer nodes | exact=${exactNeuralOnly}/${N_TEST}, zero Go heuristics)`);
  console.log(`  Mode 3 (Tactical Heuristic F_2 Rays, exact):    ${nodesHeuristic.toLocaleString().padStart(9)} nodes (${heurRed}x fewer nodes | exact=${exactHeur}/${N_TEST})`);
  console.log(`  Mode 4 (Neuro-Symbolic 2-Ply F_2 Rays, exact):  ${nodesNeuralExact.toLocaleString().padStart(9)} nodes (${neuralRed}x fewer nodes | exact=${exactNeural}/${N_TEST})`);
  console.log(
    `  Mode 5a (wg_pc Strict 100%-Val Gate):           ${gateStrict.nodesHybrid.toLocaleString().padStart(9)} nodes (${gateStrict.hybridRed}x fewer nodes | ` +
    `Accuracy=${gateStrict.hybridAcc}% | Fast-halt=${gateStrict.fastHaltedCount}/${N_TEST} (${gateStrict.fastPct}%, ${gateStrict.fastPrec}% prec, minMargin=${gateStrict.minMargin}) @ ${gateStrict.fastTicks} ticks vs ${gateStrict.escTicks} ticks)`
  );
  console.log(
    `  Mode 5b (wg_pc Fast 94%-Val Gate):              ${gateFast.nodesHybrid.toLocaleString().padStart(9)} nodes (${gateFast.hybridRed}x fewer nodes | ` +
    `Accuracy=${gateFast.hybridAcc}% | Fast-halt=${gateFast.fastHaltedCount}/${N_TEST} (${gateFast.fastPct}%, ${gateFast.fastPrec}% prec, minMargin=${gateFast.minMargin}) @ ${gateFast.fastTicks} ticks vs ${gateFast.escTicks} ticks)`
  );

  assert.equal(exactBlind, N_TEST, 'Mode 1 Blind QCSP must match exact minimax');
  assert.equal(exactNeuralOnly, N_TEST, 'Mode 2 Pure Neural QCSP must preserve 100% exact minimax outcomes');
  assert.equal(exactHeur, N_TEST, 'Mode 3 Heuristic QCSP must preserve 100% exact minimax outcomes');
  assert.equal(exactNeural, N_TEST, 'Mode 4 Neuro-Symbolic QCSP must preserve 100% exact minimax outcomes');
  assert.ok(nodesNeuralOnly < nodesBlind, 'Expected Pure 2-Ply GPU Neural Policy to visit fewer nodes than Blind QCSP');
  assert.ok(nodesNeuralExact < nodesBlind, 'Expected Neuro-Symbolic QCSP to visit fewer nodes than Blind QCSP');
  assert.ok(gateStrict.fastHaltedCount > 0 && gateStrict.escalatedCount > 0, 'Expected adaptive split in Mode 5a');
  assert.ok(gateFast.fastHaltedCount > 0 && gateFast.escalatedCount > 0, 'Expected adaptive split in Mode 5b');
  assert.ok(Number(gateStrict.hybridAcc) >= 92, `Expected strict hybrid accuracy >= 92%, got ${gateStrict.hybridAcc}%`);
  assert.ok(Number(gateFast.hybridAcc) >= 88, `Expected fast hybrid accuracy >= 88%, got ${gateFast.hybridAcc}%`);

  hostEngine.destroy();
  console.log('\nALL 4 STAGES OF NUMERAK NEURO-SYMBOLIC GO & DYNAMIC CSP LAB COMPLETED SUCCESSFULLY.');
}

runLab().catch((err) => {
  console.error('Go Neuro-Symbolic CSP Lab Failed:', err);
  process.exit(1);
});
