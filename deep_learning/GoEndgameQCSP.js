/**
 * GoEndgameQCSP: Pure-Integer 5x5 Go Engine, Graph Feature Extractor,
 * Provably GHI-Free Exact Adversarial QCSP Solver, and Head-to-Head Match Arena.
 *
 * Implements:
 *   1. Exact connected-component chain/liberty tracking, non-monotonic reversible captures,
 *      suicide legality, 64-bit Golden Zobrist positional Superko, and Tromp-Taylor area
 *      scoring (komi = 0.5 in strictly odd half-point integers).
 *   2. 16-feature D4-equivariant binary node feature extractor + orthogonal/diagonal graph
 *      topology builder for general Pure-Integer Graph Neural Networks (`GoldenGraphWebGPU`).
 *   3. Exact Adversarial Minimax / Alpha-Beta QCSP with capture-free GHI-safe transposition
 *      caching and GoldenCSP Fibonacci State-Word (`F_50 / F_25 / F_2`) per-intersection
 *      (26-move) soft prior move ordering across multiple plies.
 *   4. Full-game head-to-head 5x5 Go match evaluator (empty board to double-pass scoring)
 *      comparing standalone GNN policy, tactical heuristics, and fixed-node-budget QCSP agents.
 */

import { F_A, F_B, F_C, GoldenIntRNG } from './GoldenCSP.js';

export const BOARD_N = 5;
export const NUM_CELLS = BOARD_N * BOARD_N; // 25
export const PASS_MOVE = NUM_CELLS;         // 25
export const NUM_ACTIONS = NUM_CELLS + 1;   // 26 (0..24 intersections + 25 pass)
export const EMPTY = 0;
export const BLACK = 1;
export const WHITE = 2;

export const NEIGHBORS = Array.from({ length: NUM_CELLS }, (_, idx) => {
    const r = (idx / BOARD_N) | 0;
    const c = idx % BOARD_N;
    const list = [];
    if (r > 0) list.push(idx - BOARD_N);
    if (r + 1 < BOARD_N) list.push(idx + BOARD_N);
    if (c > 0) list.push(idx - 1);
    if (c + 1 < BOARD_N) list.push(idx + 1);
    return list;
});

export const DIAG_NEIGHBORS = Array.from({ length: NUM_CELLS }, (_, idx) => {
    const r = (idx / BOARD_N) | 0;
    const c = idx % BOARD_N;
    const list = [];
    if (r > 0 && c > 0) list.push(idx - BOARD_N - 1);
    if (r > 0 && c + 1 < BOARD_N) list.push(idx - BOARD_N + 1);
    if (r + 1 < BOARD_N && c > 0) list.push(idx + BOARD_N - 1);
    if (r + 1 < BOARD_N && c + 1 < BOARD_N) list.push(idx + BOARD_N + 1);
    return list;
});

export function buildGoGraphTopology() {
    const edgesType0 = [];
    const edgesType1 = [];
    for (let u = 0; u < NUM_CELLS; u++) {
        for (const v of NEIGHBORS[u]) edgesType0.push([u, v]);
        for (const v of DIAG_NEIGHBORS[u]) edgesType1.push([u, v]);
    }
    return { numNodes: NUM_CELLS, edgesType0, edgesType1 };
}

// 64-bit Golden Zobrist tables for exact positional Superko & transposition hashing
const ZOBRIST_RNG = new GoldenIntRNG(0x9E3779B9);
const ZOBRIST_TABLE = Array.from({ length: NUM_CELLS }, () => {
    const mk64 = () => (BigInt(ZOBRIST_RNG.nextU32()) << 32n) | BigInt(ZOBRIST_RNG.nextU32());
    return [0n, mk64(), mk64()];
});
const ZOBRIST_TURN = (BigInt(ZOBRIST_RNG.nextU32()) << 32n) | BigInt(ZOBRIST_RNG.nextU32());

export function computeBoardHash(board, toPlay) {
    let h = toPlay === BLACK ? ZOBRIST_TURN : 0n;
    for (let i = 0; i < NUM_CELLS; i++) {
        const v = board[i];
        if (v !== EMPTY) h ^= ZOBRIST_TABLE[i][v];
    }
    return h;
}

export function inspectChain(board, startIdx) {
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

export function playMoveReversible(board, move, player, historySet, koRef = null) {
    if (move === PASS_MOVE) {
        return { move: PASS_MOVE, player, opp: player === BLACK ? WHITE : BLACK, captured: [], nextHash: null };
    }
    if (move < 0 || move >= NUM_CELLS || board[move] !== EMPTY) return null;

    const opp = player === BLACK ? WHITE : BLACK;
    board[move] = player;

    const captured = [];
    const capSeen = new Uint8Array(NUM_CELLS);
    for (const nb of NEIGHBORS[move]) {
        if (board[nb] === opp && !capSeen[nb]) {
            const grp = inspectChain(board, nb);
            if (grp.liberties === 0) {
                for (const s of grp.stones) {
                    capSeen[s] = 1;
                    board[s] = EMPTY;
                    captured.push(s);
                }
            }
        }
    }

    const selfGrp = inspectChain(board, move);
    if (selfGrp.liberties === 0) {
        board[move] = EMPTY;
        for (const s of captured) board[s] = opp;
        return null;
    }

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

export function undoMoveReversible(board, undo, historySet) {
    if (!undo || undo.move === PASS_MOVE) return;
    if (historySet && undo.nextHash !== null) historySet.delete(undo.nextHash);
    board[undo.move] = EMPTY;
    for (const s of undo.captured) board[s] = undo.opp;
}

/**
 * Exact Tromp-Taylor area scoring in pure half-point integers:
 *   returns 2 * (blackArea - whiteArea) - 1  (komi = 0.5 -> strictly odd non-zero integer)
 */
export function scoreTrompTaylorHalfPts(board) {
    let blackArea = 0;
    let whiteArea = 0;
    const seenEmpty = new Uint8Array(NUM_CELLS);

    for (let i = 0; i < NUM_CELLS; i++) {
        if (board[i] === BLACK) { blackArea++; continue; }
        if (board[i] === WHITE) { whiteArea++; continue; }
        if (seenEmpty[i]) continue;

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
    return 2 * (blackArea - whiteArea) - 1;
}

export function flipBoardColors(board) {
    const out = new Uint8Array(NUM_CELLS);
    for (let i = 0; i < NUM_CELLS; i++) {
        out[i] = board[i] === BLACK ? WHITE : (board[i] === WHITE ? BLACK : EMPTY);
    }
    return out;
}

export function transformCoord(idx, sym) {
    if (idx === PASS_MOVE) return PASS_MOVE;
    let r = (idx / BOARD_N) | 0;
    let c = idx % BOARD_N;
    if (sym & 4) { const t = r; r = c; c = t; }
    if (sym & 1) r = BOARD_N - 1 - r;
    if (sym & 2) c = BOARD_N - 1 - c;
    return r * BOARD_N + c;
}

export function transformBoard(board, sym) {
    const out = new Uint8Array(NUM_CELLS);
    for (let i = 0; i < NUM_CELLS; i++) {
        out[transformCoord(i, sym)] = board[i];
    }
    return out;
}

export function canonicalBoardKey(board) {
    let best = null;
    for (let sym = 0; sym < 8; sym++) {
        const b = transformBoard(board, sym);
        let s = '';
        for (let i = 0; i < NUM_CELLS; i++) s += b[i];
        if (best === null || s < best) best = s;
    }
    return best;
}

/**
 * Extracts a 16-bit pure-integer feature bitmask per intersection (always Black-to-play)
 * plus legal-action bitmask for GoldenGraphWebGPU:
 *   bit  0: isBlack
 *   bit  1: isWhite
 *   bit  2: isEmpty
 *   bit  3: isBlack && libs == 1 (Atari)
 *   bit  4: isBlack && libs == 2
 *   bit  5: isBlack && libs >= 3
 *   bit  6: isWhite && libs == 1 (Capturable Atari)
 *   bit  7: isWhite && libs == 2
 *   bit  8: isWhite && libs >= 3
 *   bit  9: isEmpty && legalPlay (non-suicide, respects historySet if passed)
 *   bit 10: isEmpty && capturesWhite
 *   bit 11: isEmpty && savesBlackAtari
 *   bit 12: isEmpty && putsWhiteInAtari
 *   bit 13: isEmpty && isSelfAtari (leaves placed Black chain with 1 liberty without capturing)
 *   bit 14: isEmpty && ownEyeLike (all orthogonal neighbors are Black)
 *   bit 15: isEdgeOrCorner
 */
export function extractGoGraphSample(board, {
    bestMove = PASS_MOVE,
    scoreHalfPts = 0,
    historySet = null
} = {}) {
    const featMasks = new Uint32Array(NUM_CELLS);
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

    let legalMask = (1 << PASS_MOVE) >>> 0; // Pass is always legal
    const workBoard = new Uint8Array(board);

    for (let i = 0; i < NUM_CELLS; i++) {
        const r = (i / BOARD_N) | 0;
        const c = i % BOARD_N;
        let m = 0;
        if (r === 0 || r === BOARD_N - 1 || c === 0 || c === BOARD_N - 1) m |= (1 << 15);

        const v = board[i];
        if (v === BLACK) {
            m |= (1 << 0);
            if (cellLibs[i] === 1) m |= (1 << 3);
            else if (cellLibs[i] === 2) m |= (1 << 4);
            else m |= (1 << 5);
        } else if (v === WHITE) {
            m |= (1 << 1);
            if (cellLibs[i] === 1) m |= (1 << 6);
            else if (cellLibs[i] === 2) m |= (1 << 7);
            else m |= (1 << 8);
        } else {
            m |= (1 << 2);
            let capturesWhite = false;
            let savesBlackAtari = false;
            let putsWhiteAtari = false;
            let allBlackNbs = true;

            for (const nb of NEIGHBORS[i]) {
                const nv = board[nb];
                if (nv !== BLACK) allBlackNbs = false;
                if (nv === WHITE) {
                    if (cellLibs[nb] === 1) capturesWhite = true;
                    else if (cellLibs[nb] === 2) putsWhiteAtari = true;
                } else if (nv === BLACK) {
                    if (cellLibs[nb] === 1) savesBlackAtari = true;
                }
            }
            if (allBlackNbs) m |= (1 << 14);

            // Check exact legality and post-move liberty status
            const undo = playMoveReversible(workBoard, i, BLACK, historySet);
            if (undo) {
                m |= (1 << 9);
                legalMask = (legalMask | (1 << i)) >>> 0;
                if (undo.captured.length > 0 || capturesWhite) m |= (1 << 10);
                const placedGrp = inspectChain(workBoard, i);
                if (savesBlackAtari && placedGrp.liberties >= 2) m |= (1 << 11);
                if (putsWhiteAtari) m |= (1 << 12);
                if (undo.captured.length === 0 && placedGrp.liberties === 1) m |= (1 << 13);
                undoMoveReversible(workBoard, undo, historySet);
            }
        }
        featMasks[i] = m >>> 0;
    }

    // Signed integer value target scaled cleanly into [-512, +512]
    const valTarget = Math.max(-512, Math.min(512, scoreHalfPts * 28)) | 0;

    return {
        featMasks,
        legalMask,
        bestMove: bestMove >>> 0,
        valTarget,
        scoreHalfPts,
        blackWins: scoreHalfPts > 0
    };
}

/**
 * Encodes legal candidate moves into GoldenCSP Fibonacci State Words (F_50 Fixed occupied,
 * F_25 Sampled legal, F_2 inhibitory rays) using either blind order, tactical Go rules,
 * pure 26-move per-intersection Golden GNN logits, or neuro-symbolic GNN + tactical rays.
 */
export function buildGoMoveRaysFibonacci(board, player, mode = 'heuristic', moveLogits26 = null) {
    const opp = player === BLACK ? WHITE : BLACK;
    const words = new Array(NUM_ACTIONS);
    const legal = [];

    const useGnn = (mode === 'gnn_only' || mode === 'gnn_hybrid') && moveLogits26 && moveLogits26.length >= NUM_ACTIONS;
    let maxL = -2147483648;
    let minL = 2147483647;
    if (useGnn) {
        for (let m = 0; m < NUM_ACTIONS; m++) {
            if (m < NUM_CELLS && board[m] !== EMPTY) continue;
            const v = moveLogits26[m];
            if (v > maxL) maxL = v;
            if (v < minL) minL = v;
        }
    }
    const span = Math.max(1, maxL - minL);

    for (let m = 0; m < NUM_CELLS; m++) {
        if (board[m] !== EMPTY) {
            words[m] = F_A; // F_50 Fixed (occupied)
            continue;
        }
        let ray = 10;
        if (mode === 'blind') {
            ray = m;
        } else if (mode === 'gnn_only' && useGnn) {
            // Pure per-intersection GNN soft F_2 rays (zero hand-crafted Go heuristics)
            ray = Math.trunc(((maxL - moveLogits26[m]) * 64) / span);
        } else {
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
            else if (emptyNbs === 0 && ownNbs === NEIGHBORS[m].length) ray = 18;
            else if (emptyNbs <= 1 && ownNbs === 0) ray = 15;
            else ray = 8;

            if (mode === 'gnn_hybrid' && useGnn) {
                const gnnRay = Math.trunc(((maxL - moveLogits26[m]) * 24) / span);
                ray = ray + gnnRay;
            }
        }
        words[m] = F_B + BigInt(ray) * F_C;
        legal.push({ move: m, ray });
    }

    let passRay = mode === 'blind' ? PASS_MOVE : 14;
    if (mode === 'gnn_only' && useGnn) {
        passRay = Math.trunc(((maxL - moveLogits26[PASS_MOVE]) * 64) / span);
    } else if (mode === 'gnn_hybrid' && useGnn) {
        passRay = 12 + Math.trunc(((maxL - moveLogits26[PASS_MOVE]) * 24) / span);
    }
    words[PASS_MOVE] = F_B + BigInt(passRay) * F_C;
    legal.push({ move: PASS_MOVE, ray: passRay });

    legal.sort((a, b) => (a.ray - b.ray) || (a.move - b.move));
    return { words, orderedMoves: legal.map((x) => x.move) };
}

/**
 * Provably GHI-Free Exact Adversarial Go QCSP / Alpha-Beta Solver.
 * Caches only capture-free, Ko-untainted subtrees in the transposition table so positional
 * Superko history can never alias across move orderings.
 */
export function solveGoEndgameExact(initBoard, toPlay = BLACK, {
    maxDepth = 9,
    orderMode = 'heuristic',
    rootMoveLogits = null,
    replyMoveLogits = null,
    ply2MoveLogits = null,
    nodeLimit = 2000000,
    initialHistory = null,
    leafEvalFn = null
} = {}) {
    const board = new Uint8Array(initBoard);
    const rootHash = computeBoardHash(board, toPlay);
    const history = initialHistory ? new Set(initialHistory) : new Set([rootHash]);
    history.add(rootHash);
    const tt = new Map();
    let nodes = 0;
    let aborted = false;

    function alphabeta(player, depth, alpha, beta, prevPassed, ply, m0, m1) {
        nodes++;
        if (nodes > nodeLimit) {
            aborted = true;
            const sc = leafEvalFn ? leafEvalFn(board, player) : scoreTrompTaylorHalfPts(board);
            return { score: sc, bestMove: PASS_MOVE, koTainted: true, hadCapture: true };
        }
        if (depth === 0) {
            const sc = leafEvalFn ? leafEvalFn(board, player) : scoreTrompTaylorHalfPts(board);
            return { score: sc, bestMove: PASS_MOVE, koTainted: false, hadCapture: false };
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

        let logitsHere = null;
        let modeHere = orderMode;
        if (orderMode === 'gnn_hybrid' || orderMode === 'gnn_only') {
            if (ply === 0 && rootMoveLogits) {
                logitsHere = rootMoveLogits;
            } else if (ply === 1 && replyMoveLogits && replyMoveLogits.has(m0)) {
                logitsHere = replyMoveLogits.get(m0);
            } else if (ply === 2 && ply2MoveLogits && ply2MoveLogits.has(`${m0}_${m1}`)) {
                logitsHere = ply2MoveLogits.get(`${m0}_${m1}`);
            } else {
                modeHere = orderMode === 'gnn_only' ? 'blind' : 'heuristic';
            }
        }

        const { orderedMoves } = buildGoMoveRaysFibonacci(board, player, modeHere, logitsHere);
        const opp = player === BLACK ? WHITE : BLACK;
        const origAlpha = alpha;
        const origBeta = beta;
        let bestMove = PASS_MOVE;
        let bestScore = player === BLACK ? -999999 : 999999;
        let subtreeKoTainted = false;
        let subtreeHadCapture = false;

        for (const m of orderedMoves) {
            let val;
            const nextM0 = ply === 0 ? m : m0;
            const nextM1 = ply === 1 ? m : m1;

            if (m === PASS_MOVE) {
                if (prevPassed) {
                    val = scoreTrompTaylorHalfPts(board);
                } else {
                    const child = alphabeta(opp, depth - 1, alpha, beta, true, ply + 1, nextM0, nextM1);
                    val = child.score;
                    if (child.koTainted) subtreeKoTainted = true;
                    if (child.hadCapture) subtreeHadCapture = true;
                }
            } else {
                const koRef = { hit: false };
                const undo = playMoveReversible(board, m, player, history, koRef);
                if (!undo) {
                    if (koRef.hit) subtreeKoTainted = true;
                    continue;
                }
                if (undo.captured.length > 0) subtreeHadCapture = true;
                const child = alphabeta(opp, depth - 1, alpha, beta, false, ply + 1, nextM0, nextM1);
                val = child.score;
                if (child.koTainted) subtreeKoTainted = true;
                if (child.hadCapture) subtreeHadCapture = true;
                undoMoveReversible(board, undo, history);
            }

            if (aborted) break;

            if (player === BLACK) {
                if (val > bestScore) { bestScore = val; bestMove = m; }
                if (bestScore > alpha) alpha = bestScore;
            } else {
                if (val < bestScore) { bestScore = val; bestMove = m; }
                if (bestScore < beta) beta = bestScore;
            }
            if (alpha >= beta) break;
        }

        if (!aborted && !isRoot && !subtreeKoTainted && !subtreeHadCapture && tt.size < 160000) {
            let flag = 0;
            if (bestScore <= origAlpha) flag = 2;
            else if (bestScore >= origBeta) flag = 1;
            tt.set(plainKey, { score: bestScore, bestMove, flag });
        }
        return { score: bestScore, bestMove, koTainted: subtreeKoTainted, hadCapture: subtreeHadCapture };
    }

    const res = alphabeta(toPlay, maxDepth, -999999, 999999, false, 0, PASS_MOVE, PASS_MOVE);
    return {
        scoreHalfPts: res.score,
        blackWins: res.score > 0,
        bestMove: res.bestMove,
        nodes,
        aborted
    };
}

/**
 * Generates canonical-unique 5x5 Go tactical endgame positions solved to exact minimax truth.
 */
export function generateGoEndgameDataset(targetCount, {
    minEmpties = 6,
    maxEmpties = 7,
    seed = 2026,
    nodeLimit = 180000
} = {}) {
    const rng = new GoldenIntRNG(seed);
    const seenCanon = new Set();
    const records = [];
    let reversibleChecks = 0;
    let attempts = 0;

    while (records.length < targetCount && attempts < targetCount * 35) {
        attempts++;
        const board = new Uint8Array(NUM_CELLS);
        const history = new Set([computeBoardHash(board, BLACK)]);
        let player = BLACK;
        const targetPlies = 17 + rng.nextMod(6);

        for (let ply = 0; ply < targetPlies; ply++) {
            const empties = [];
            for (let i = 0; i < NUM_CELLS; i++) if (board[i] === EMPTY) empties.push(i);
            if (empties.length <= minEmpties) break;

            let chosen = PASS_MOVE;
            if (rng.nextMod(10) < 7) {
                const { orderedMoves } = buildGoMoveRaysFibonacci(board, player, 'heuristic');
                const pool = orderedMoves.filter((m) => m !== PASS_MOVE).slice(0, 5);
                for (let t = 0; t < pool.length; t++) {
                    const cand = pool[rng.nextMod(pool.length)];
                    const snap = new Uint8Array(board);
                    const undo = playMoveReversible(board, cand, player, history);
                    if (undo) {
                        if (undo.captured.length > 0 && reversibleChecks < 100) {
                            undoMoveReversible(board, undo, history);
                            for (let k = 0; k < NUM_CELLS; k++) {
                                if (board[k] !== snap[k]) throw new Error('Reversible capture undo mismatch');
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

        const normBoard = player === WHITE ? flipBoardColors(board) : board;
        const canon = canonicalBoardKey(normBoard);
        if (seenCanon.has(canon)) continue;
        seenCanon.add(canon);

        const exact = solveGoEndgameExact(normBoard, BLACK, {
            maxDepth: emptyCount + 2,
            orderMode: 'heuristic',
            nodeLimit
        });
        if (exact.aborted) continue;

        records.push({
            board: new Uint8Array(normBoard),
            emptyCount,
            scoreHalfPts: exact.scoreHalfPts,
            blackWins: exact.blackWins,
            bestMove: exact.bestMove,
            exactNodes: exact.nodes
        });
    }

    return { records, reversibleChecks };
}

/**
 * Plays a full 5x5 Go game from an optional opening board to double-pass (or maxPlies)
 * under exact captures, suicide, Superko, and Tromp-Taylor area scoring (komi = 0.5).
 * Both agents are async functions `(board, player, history) => Promise<move>`.
 */
export async function playFullGoMatch(blackAgent, whiteAgent, {
    initBoard = null,
    maxPlies = 60
} = {}) {
    const board = initBoard ? new Uint8Array(initBoard) : new Uint8Array(NUM_CELLS);
    const history = new Set([computeBoardHash(board, BLACK)]);
    let player = BLACK;
    let consecutivePasses = 0;
    let plies = 0;

    while (plies < maxPlies && consecutivePasses < 2) {
        const agent = player === BLACK ? blackAgent : whiteAgent;
        let move = await agent(new Uint8Array(board), player, new Set(history));
        if (move !== PASS_MOVE) {
            const undo = playMoveReversible(board, move, player, history);
            if (!undo) {
                move = PASS_MOVE; // Illegal suggestion falls back safely to pass
            }
        }
        if (move === PASS_MOVE) {
            consecutivePasses++;
        } else {
            consecutivePasses = 0;
        }
        player = player === BLACK ? WHITE : BLACK;
        plies++;
    }

    const scoreHalfPts = scoreTrompTaylorHalfPts(board);
    return {
        scoreHalfPts,
        blackWins: scoreHalfPts > 0,
        plies,
        finalBoard: board
    };
}
